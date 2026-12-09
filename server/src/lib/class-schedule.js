import { pool } from "../db.js";

// The app stores everything in UTC. A daily assignment keeps a fixed UTC time
// of day; the browser shows it in the person's local time and sends the
// timezone so reminder messages can print a friendly local clock time.
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

function formatInZone(date, timezone) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone || "UTC",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(date);
  }
}

async function ensureDirectConversation(teacherId, studentId) {
  const [existing] = await pool.query(
    `SELECT c.id FROM conversations c
     JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
     JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
     WHERE c.type = 'direct' LIMIT 1`,
    [teacherId, studentId]
  );
  if (existing.length) return existing[0].id;

  const [created] = await pool.query(
    "INSERT INTO conversations (type, title, created_by) VALUES ('direct', NULL, ?)",
    [teacherId]
  );
  await pool.query(
    "INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member'), (?, ?, 'member')",
    [created.insertId, teacherId, created.insertId, studentId]
  );
  return created.insertId;
}

// Create today's and tomorrow's class rooms for every active daily assignment.
// INSERT IGNORE plus the (assignment_id, occurrence_date) key makes this safe
// to call on every request and every scheduler tick.
export async function materializeAssignments({ daysAhead = 1 } = {}) {
  const [assignments] = await pool.query(
    `SELECT a.id, a.teacher_id, a.student_id, a.course_id, a.title, a.start_time,
            a.duration_min, a.timezone
     FROM class_assignments a
     WHERE a.is_active = 1`
  );
  if (!assignments.length) return 0;

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let created = 0;

  for (const a of assignments) {
    const startTime = String(a.start_time).slice(0, 8);
    for (let offset = 0; offset <= daysAhead; offset += 1) {
      const date = new Date(today.getTime() + offset * 86400000);
      const occurrence = dayKey(date);
      const scheduledAt = `${occurrence} ${startTime}`;
      const startMs = Date.parse(`${occurrence}T${startTime}Z`);
      // Never create a stale room for a slot that already finished today.
      if (offset === 0 && now.getTime() > startMs + (a.duration_min || 30) * 60000) continue;
      const room = `quran-a${a.id}-${occurrence.replace(/-/g, "")}`;
      const [result] = await pool.query(
        `INSERT IGNORE INTO classes
           (course_id, teacher_id, assignment_id, student_id, occurrence_date, title,
            type, scheduled_at, duration_min, room_name, status)
         VALUES (?, ?, ?, ?, ?, ?, 'one_on_one', ?, ?, ?, ?)`,
        [
          a.course_id,
          a.teacher_id,
          a.id,
          a.student_id,
          occurrence,
          a.title,
          scheduledAt,
          a.duration_min || 30,
          room,
          "scheduled",
        ]
      );
      created += result.affectedRows || 0;
    }
  }
  return created;
}

// A daily class stays pending until the teacher actually opens the room and
// ends it. The room becomes joinable at its time; it is never marked live or
// completed by a background timer, so a missed class is not counted as done.
export async function syncClassReminders() {
  const [rows] = await pool.query(
    `SELECT cl.id, cl.title, cl.scheduled_at, cl.teacher_id, cl.student_id,
            a.timezone, c.title AS course_title
     FROM classes cl
     JOIN class_assignments a ON a.id = cl.assignment_id
     LEFT JOIN courses c ON c.id = cl.course_id
     LEFT JOIN messages m ON m.class_id = cl.id AND m.kind = 'class_reminder'
     WHERE cl.assignment_id IS NOT NULL
       AND cl.student_id IS NOT NULL
       AND cl.status IN ('scheduled', 'live')
       AND m.id IS NULL
       AND NOW() BETWEEN DATE_SUB(cl.scheduled_at, INTERVAL 20 MINUTE)
                     AND DATE_ADD(cl.scheduled_at, INTERVAL 10 MINUTE)`
  );

  for (const row of rows) {
    try {
      const conversationId = await ensureDirectConversation(row.teacher_id, row.student_id);
      const start = new Date(row.scheduled_at);
      const time = formatInZone(start, row.timezone);
      const body = `Daily class reminder — ${row.title} starts at ${time} (${row.timezone}). Open Classes and join from the class room.`;
      await pool.query(
        `INSERT IGNORE INTO messages
           (conversation_id, sender_id, kind, class_id, body, attachment_url, attachment_name, attachment_type)
         VALUES (?, NULL, 'class_reminder', ?, ?, ?, 'Join class', 'link')`,
        [conversationId, row.id, body, `/classes/${row.id}`]
      );
    } catch (e) {
      console.error("[class reminder]", row.id, e.message);
    }
  }
}

export async function tickClassSchedule() {
  await materializeAssignments();
  await syncClassReminders();
}
