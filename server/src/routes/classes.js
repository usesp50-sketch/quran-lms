import { Router } from "express";
import crypto from "node:crypto";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { JITSI_DOMAIN } from "../lib/jitsi.js";
import { tickClassSchedule } from "../lib/class-schedule.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

// Every class is exactly 30 minutes. Teachers may add 5/10/15 minutes with "Extend".
const CLASS_MINUTES = 30;
const MAX_EXTEND_MINUTES = 60;
const RESCHEDULE_CUTOFF_HOURS = Number(process.env.RESCHEDULE_CUTOFF_HOURS || 4);

const STATUS_ALIASES = {
  pending: "scheduled",
  scheduled: "scheduled",
  live: "live",
  completed: "ended",
  ended: "ended",
  cancelled: "cancelled",
};
const normalizeStatus = (value) => STATUS_ALIASES[String(value || "").toLowerCase()] || null;

function normalizeDate(value) {
  if (value instanceof Date) {
    const pad = (n) => String(n).padStart(2, "0");
    return (
      `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ` +
      `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
    );
  }
  const s = String(value || "").trim().replace("T", " ");
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) return null;
  return s.length === 16 ? `${s}:00` : s;
}

async function loadClass(id) {
  const [rows] = await pool.query(
    `SELECT cl.*, c.title AS course_title, c.teacher_id AS course_teacher_id,
            u.name AS teacher_name, s.name AS student_name
     FROM classes cl
     LEFT JOIN courses c ON c.id = cl.course_id
     LEFT JOIN users u ON u.id = cl.teacher_id
     LEFT JOIN users s ON s.id = cl.student_id
     WHERE cl.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const isManager = (cls, user) =>
  user.role === "admin" || (user.role === "teacher" && cls.teacher_id === user.id);

async function isEnrolled(studentId, courseId) {
  if (!courseId) return false;
  const [rows] = await pool.query(
    "SELECT id FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1",
    [studentId, courseId]
  );
  return rows.length > 0;
}

async function inJoinWindow(classId) {
  const [rows] = await pool.query(
    `SELECT (NOW() BETWEEN DATE_SUB(scheduled_at, INTERVAL 30 MINUTE)
            AND DATE_ADD(scheduled_at, INTERVAL duration_min + 30 MINUTE)) AS ok
     FROM classes WHERE id = ?`,
    [classId]
  );
  return Boolean(rows[0]?.ok);
}

// list classes (role scoped)
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    // Create today's daily-class rooms and reminders before listing.
    await tickClassSchedule();
    let sql;
    const params = [];

    if (role === "student") {
      sql = `SELECT cl.id, cl.title, cl.type, cl.scheduled_at, cl.duration_min, cl.room_name, cl.status,
                    cl.course_id, cl.assignment_id, cl.student_id,
                    c.title AS course_title, u.name AS teacher_name,
                    a.status AS attendance_status, a.joined_at,
                    (SELECT r.status FROM class_reschedule_requests r
                      WHERE r.class_id = cl.id AND r.student_id = ? ORDER BY r.id DESC LIMIT 1) AS reschedule_status,
                    (NOW() BETWEEN cl.scheduled_at AND DATE_ADD(cl.scheduled_at, INTERVAL cl.duration_min MINUTE)) AS is_live
             FROM classes cl
             JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
             LEFT JOIN courses c ON c.id = cl.course_id
             LEFT JOIN users u ON u.id = cl.teacher_id
             LEFT JOIN attendance a ON a.class_id = cl.id AND a.student_id = ?
             WHERE cl.status <> 'cancelled'
               AND (cl.student_id IS NULL OR cl.student_id = ?)
             ORDER BY cl.scheduled_at DESC
             LIMIT 200`;
      params.push(id, id, id, id);
    } else {
      const scope = role === "teacher" ? "WHERE cl.teacher_id = ?" : "";
      if (scope) params.push(id);
      sql = `SELECT cl.id, cl.title, cl.type, cl.scheduled_at, cl.duration_min, cl.room_name, cl.status,
                    cl.course_id, cl.assignment_id, cl.student_id,
                    c.title AS course_title, u.name AS teacher_name, s.name AS student_name,
                    (SELECT COUNT(*) FROM enrollments e
                      WHERE e.course_id = cl.course_id AND e.status = 'active'
                        AND (cl.student_id IS NULL OR e.student_id = cl.student_id)) AS enrolled_count,
                    (SELECT COUNT(*) FROM attendance a WHERE a.class_id = cl.id AND a.status = 'present') AS present_count,
                    (NOW() BETWEEN cl.scheduled_at AND DATE_ADD(cl.scheduled_at, INTERVAL cl.duration_min MINUTE)) AS is_live
             FROM classes cl
             LEFT JOIN courses c ON c.id = cl.course_id
             LEFT JOIN users u ON u.id = cl.teacher_id
             LEFT JOIN users s ON s.id = cl.student_id
             ${scope}
             ORDER BY cl.scheduled_at DESC
             LIMIT 200`;
    }

    const [rows] = await pool.query(sql, params);
    res.json({ classes: rows, jitsiDomain: JITSI_DOMAIN, cutoffHours: RESCHEDULE_CUTOFF_HOURS });
  } catch (e) {
    next(e);
  }
});

// create class
router.post("/", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const courseId = parseId(req.body.course_id);
    if (!courseId) return res.status(400).json({ error: "Please select a course." });

    const [courses] = await pool.query(
      "SELECT id, teacher_id FROM courses WHERE id = ? LIMIT 1",
      [courseId]
    );
    const course = courses[0];
    if (!course) return res.status(404).json({ error: "Course not found." });

    if (req.user.role === "teacher" && course.teacher_id !== req.user.id)
      return res.status(403).json({ error: "You can only create classes for your own courses." });

    if (!course.teacher_id)
      return res.status(400).json({ error: "No teacher is assigned to this course. Assign a teacher first." });

    const title = String(req.body.title || "").trim();
    const type = req.body.type === "one_on_one" ? "one_on_one" : "batch";
    const scheduledAt = normalizeDate(req.body.scheduled_at);

    if (title.length < 3)
      return res.status(400).json({ error: "Class title must be at least 3 characters." });
    if (!scheduledAt)
      return res.status(400).json({ error: "Please select a valid date and time." });

    // Every class is fixed at 30 minutes. Extra time is only added by the
    // teacher's Extend action during the live class.
    if (req.body.duration_min !== undefined && Number(req.body.duration_min) !== CLASS_MINUTES)
      return res.status(400).json({ error: "Every class is 30 minutes. Extra time can only be added during class." });

    const roomName = `quran-${crypto.randomBytes(5).toString("hex")}`;

    const [result] = await pool.query(
      `INSERT INTO classes (course_id, teacher_id, title, type, scheduled_at, duration_min, room_name)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [courseId, course.teacher_id, title, type, scheduledAt, CLASS_MINUTES, roomName]
    );

    res.status(201).json({
      id: result.insertId,
      room_name: roomName,
      duration_min: CLASS_MINUTES,
      message: "Class scheduled for 30 minutes.",
    });
  } catch (e) {
    next(e);
  }
});

// ---------- reschedule requests (student asks, teacher accepts) ----------

// pending requests for a teacher/admin
router.get("/reschedule/requests", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const scope = req.user.role === "teacher" ? "AND cl.teacher_id = ?" : "";
    const params = req.user.role === "teacher" ? [req.user.id] : [];
    const [rows] = await pool.query(
      `SELECT r.id, r.class_id, r.student_id, r.requested_time, r.reason, r.status, r.created_at,
              cl.title AS class_title, cl.scheduled_at AS class_time, cl.duration_min,
              c.title AS course_title, u.name AS student_name
       FROM class_reschedule_requests r
       JOIN classes cl ON cl.id = r.class_id
       LEFT JOIN courses c ON c.id = cl.course_id
       JOIN users u ON u.id = r.student_id
       WHERE r.status = 'pending' ${scope}
       ORDER BY r.created_at ASC
       LIMIT 100`,
      params
    );
    res.json({ requests: rows, cutoffHours: RESCHEDULE_CUTOFF_HOURS });
  } catch (e) {
    next(e);
  }
});

// teacher accepts or rejects a request
router.patch("/reschedule/:requestId", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const requestId = parseId(req.params.requestId);
    const decision = String(req.body.status || "").toLowerCase();
    if (!requestId) return res.status(400).json({ error: "Invalid request." });
    if (!["accepted", "rejected"].includes(decision))
      return res.status(400).json({ error: "Choose accepted or rejected." });

    const [rows] = await pool.query(
      `SELECT r.id, r.class_id, r.student_id, r.requested_time, r.status, cl.teacher_id
       FROM class_reschedule_requests r
       JOIN classes cl ON cl.id = r.class_id
       WHERE r.id = ? LIMIT 1`,
      [requestId]
    );
    const row = rows[0];
    if (!row) return res.status(404).json({ error: "Request not found." });
    if (req.user.role !== "admin" && row.teacher_id !== req.user.id)
      return res.status(403).json({ error: "This request is not for your class." });
    if (row.status !== "pending")
      return res.status(409).json({ error: "This request has already been handled." });

    if (decision === "accepted") {
      await pool.query("UPDATE classes SET scheduled_at = ? WHERE id = ?", [
        row.requested_time,
        row.class_id,
      ]);
      // The old reminder now shows the wrong time; regenerate it near the new one.
      await pool.query("DELETE FROM messages WHERE class_id = ? AND kind = 'class_reminder'", [row.class_id]);
      await pool.query(
        "UPDATE class_reschedule_requests SET status = 'cancelled', decided_at = NOW(), decided_by = ? WHERE class_id = ? AND status = 'pending' AND id <> ?",
        [req.user.id, row.class_id, requestId]
      );
    }

    await pool.query(
      "UPDATE class_reschedule_requests SET status = ?, decided_at = NOW(), decided_by = ? WHERE id = ?",
      [decision, req.user.id, requestId]
    );

    res.json({
      message: decision === "accepted" ? "Class rescheduled." : "Reschedule request rejected.",
      status: decision,
    });
  } catch (e) {
    next(e);
  }
});

// ---------- extend a running class (teacher only) ----------
router.post("/:id/extend", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });
    if (req.user.role !== "teacher")
      return res.status(403).json({ error: "Only the teacher can extend a class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (!isManager(cls, req.user)) return res.status(403).json({ error: "Not your class." });
    if (["ended", "cancelled"].includes(cls.status))
      return res.status(400).json({ error: "This class is already closed." });

    const minutes = Number(req.body.minutes);
    if (![5, 10, 15].includes(minutes))
      return res.status(400).json({ error: "Extend by 5, 10 or 15 minutes." });

    const extra = Math.min(minutes, MAX_EXTEND_MINUTES);
    const duration = cls.duration_min + extra;

    await pool.query("UPDATE classes SET duration_min = ?, status = IF(status = 'scheduled', 'live', status) WHERE id = ?", [
      duration,
      id,
    ]);

    res.json({
      message: `Class extended by ${minutes} minutes.`,
      duration_min: duration,
      extended_min: duration - CLASS_MINUTES,
    });
  } catch (e) {
    next(e);
  }
});

// ---------- student asks to reschedule ----------
router.post("/:id/reschedule", async (req, res, next) => {
  try {
    if (req.user.role !== "student")
      return res.status(403).json({ error: "Only a student can request a reschedule." });

    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (cls.status !== "scheduled")
      return res.status(400).json({ error: "Only a pending class can be rescheduled." });
    if (!(await isEnrolled(req.user.id, cls.course_id)))
      return res.status(403).json({ error: "You are not enrolled in this class." });

    const hoursLeft = (new Date(cls.scheduled_at).getTime() - Date.now()) / 3600000;
    if (hoursLeft < RESCHEDULE_CUTOFF_HOURS)
      return res.status(400).json({
        error: `A reschedule must be requested at least ${RESCHEDULE_CUTOFF_HOURS} hours before the class starts.`,
      });

    const requestedTime = normalizeDate(req.body.requested_time);
    if (!requestedTime) return res.status(400).json({ error: "Choose a valid new date and time." });
    if (new Date(requestedTime).getTime() <= Date.now())
      return res.status(400).json({ error: "The new time must be in the future." });

    const [existing] = await pool.query(
      "SELECT id FROM class_reschedule_requests WHERE class_id = ? AND student_id = ? AND status = 'pending' LIMIT 1",
      [id, req.user.id]
    );
    if (existing.length)
      return res.status(409).json({ error: "You already have a pending request for this class." });

    const reason = String(req.body.reason || "").trim().slice(0, 255) || null;
    await pool.query(
      `INSERT INTO class_reschedule_requests (class_id, student_id, requested_time, reason)
       VALUES (?, ?, ?, ?)`,
      [id, req.user.id, requestedTime, reason]
    );

    res.status(201).json({ message: "Reschedule request sent to your teacher." });
  } catch (e) {
    next(e);
  }
});

// latest reschedule request for one class
router.get("/:id/reschedule", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });

    const manager = isManager(cls, req.user);
    const enrolled = await isEnrolled(req.user.id, cls.course_id);
    if (!manager && !enrolled) return res.status(403).json({ error: "Not allowed." });

    const params = manager ? [id] : [id, req.user.id];
    const [rows] = await pool.query(
      `SELECT r.id, r.requested_time, r.reason, r.status, r.created_at, r.decided_at,
              u.name AS student_name
       FROM class_reschedule_requests r
       JOIN users u ON u.id = r.student_id
       WHERE r.class_id = ?${manager ? "" : " AND r.student_id = ?"}
       ORDER BY r.created_at DESC LIMIT 1`,
      params
    );

    res.json({ request: rows[0] || null, cutoffHours: RESCHEDULE_CUTOFF_HOURS });
  } catch (e) {
    next(e);
  }
});

// class detail
router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    await tickClassSchedule();
    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });

    const manager = isManager(cls, req.user);
    const assigned = cls.student_id === req.user.id;
    const enrolled =
      req.user.role === "student"
        ? cls.student_id
          ? assigned
          : await isEnrolled(req.user.id, cls.course_id)
        : await isEnrolled(req.user.id, cls.course_id);

    if (!manager && !assigned && !enrolled)
      return res.status(403).json({ error: "This class is not available to your account." });

    const windowOk = await inJoinWindow(id);
    // A class the teacher has already started is joinable even if it began
    // ahead of the scheduled time.
    const canJoin =
      cls.status !== "cancelled" && (manager || ((assigned || enrolled) && (windowOk || cls.status === "live")));

    let attendance = null;
    if (req.user.role === "student") {
      const [rows] = await pool.query(
        "SELECT status, joined_at FROM attendance WHERE class_id = ? AND student_id = ? LIMIT 1",
        [id, req.user.id]
      );
      attendance = rows[0] || null;
    }

    res.json({
      class: cls,
      enrolled: assigned || enrolled,
      canJoin,
      inWindow: windowOk,
      attendance,
      jitsiDomain: JITSI_DOMAIN,
    });
  } catch (e) {
    next(e);
  }
});

// update class
router.put("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (!isManager(cls, req.user))
      return res.status(403).json({ error: "You can only edit your own classes." });

    const title = String(req.body.title ?? cls.title).trim();
    const type = ["one_on_one", "batch"].includes(req.body.type) ? req.body.type : cls.type;
    const scheduledAt =
      req.body.scheduled_at === undefined ? cls.scheduled_at : normalizeDate(req.body.scheduled_at);
    // Classes are 30 minutes. Extra time only comes from the teacher's Extend action.
    const duration = cls.status === "scheduled" ? CLASS_MINUTES : cls.duration_min;
    if (req.body.duration_min !== undefined && Number(req.body.duration_min) !== duration)
      return res.status(400).json({ error: "Class length can only be changed with the Extend action during class." });
    const requestedStatus = req.body.status === undefined ? null : normalizeStatus(req.body.status);
    if (req.body.status !== undefined && !requestedStatus)
      return res.status(400).json({ error: "Invalid status." });
    const status = requestedStatus || cls.status;

    if (title.length < 3)
      return res.status(400).json({ error: "Class title must be at least 3 characters." });
    if (!scheduledAt) return res.status(400).json({ error: "Please select a valid date and time." });

    await pool.query(
      "UPDATE classes SET title = ?, type = ?, scheduled_at = ?, duration_min = ?, status = ? WHERE id = ?",
      [title, type, scheduledAt, duration, status, id]
    );
    if (String(scheduledAt) !== String(cls.scheduled_at)) {
      // A moved class needs a fresh reminder with the new time.
      await pool.query("DELETE FROM messages WHERE class_id = ? AND kind = 'class_reminder'", [id]);
    }
    res.json({ message: "Class updated." });
  } catch (e) {
    next(e);
  }
});

// lightweight status change (start / end class)
router.patch("/:id/status", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (!isManager(cls, req.user))
      return res.status(403).json({ error: "You can only change the status of your own classes." });

    const status = normalizeStatus(req.body.status);
    if (!status) return res.status(400).json({ error: "Invalid status." });

    await pool.query("UPDATE classes SET status = ? WHERE id = ?", [status, id]);

    // Completing a class records the day for the streak and closes attendance for absentees.
    if (status === "ended" && cls.course_id) {
      await pool.query(
        `INSERT INTO attendance (class_id, student_id, status)
         SELECT ?, e.student_id, 'absent'
         FROM enrollments e
         WHERE e.course_id = ? AND e.status = 'active'
           AND (? IS NULL OR e.student_id = ?)
         ON DUPLICATE KEY UPDATE status = status`,
        [id, cls.course_id, cls.student_id, cls.student_id]
      );
    }

    res.json({ message: `Class ${status}.`, status });
  } catch (e) {
    next(e);
  }
});

// delete class
router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (!isManager(cls, req.user))
      return res.status(403).json({ error: "You can only delete your own classes." });

    await pool.query("DELETE FROM classes WHERE id = ?", [id]);
    res.json({ message: "Class deleted." });
  } catch (e) {
    next(e);
  }
});

// student joins -> marks attendance + returns room
router.post("/:id/join", async (req, res, next) => {
  try {
    if (req.user.role !== "student")
      return res.status(403).json({ error: "Join is only available to students." });

    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (cls.status === "cancelled")
      return res.status(400).json({ error: "This class has been cancelled." });

    if (!(cls.student_id === req.user.id) && !(await isEnrolled(req.user.id, cls.course_id)))
      return res.status(403).json({ error: "You are not enrolled in this course." });

    if (cls.status !== "live" && !(await inJoinWindow(id)))
      return res.status(400).json({ error: "The class is not live yet. You can join from 30 minutes before it starts." });

    await pool.query(
      `INSERT INTO attendance (class_id, student_id, status, joined_at)
       VALUES (?, ?, 'present', NOW())
       ON DUPLICATE KEY UPDATE status = 'present', joined_at = NOW()`,
      [id, req.user.id]
    );

    res.json({
      message: "Attendance marked present.",
      room: { domain: JITSI_DOMAIN, name: cls.room_name },
    });
  } catch (e) {
    next(e);
  }
});

// attendance sheet (manager only)
router.get("/:id/attendance", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (!isManager(cls, req.user))
      return res.status(403).json({ error: "Not allowed." });

    const [rows] = await pool.query(
      `SELECT u.id AS student_id, u.name, u.email,
              a.status, a.joined_at
       FROM enrollments e
       JOIN users u ON u.id = e.student_id
       LEFT JOIN attendance a ON a.class_id = ? AND a.student_id = u.id
       WHERE e.course_id = ? AND e.status = 'active'
         AND (? IS NULL OR u.id = ?)
       ORDER BY u.name`,
      [id, cls.course_id, cls.student_id, cls.student_id]
    );

    res.json({
      attendance: rows.map((r) => ({ ...r, status: r.status || "not_marked" })),
    });
  } catch (e) {
    next(e);
  }
});

// manager marks a student's attendance
router.patch("/:id/attendance/:studentId", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const studentId = parseId(req.params.studentId);
    if (!id || !studentId) return res.status(400).json({ error: "Invalid request." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (!isManager(cls, req.user)) return res.status(403).json({ error: "Not allowed." });

    const status = String(req.body.status || "");
    if (!["present", "absent", "late", "left_early"].includes(status))
      return res.status(400).json({ error: "Invalid status." });

    if (!(await isEnrolled(studentId, cls.course_id)))
      return res.status(400).json({ error: "This student is not enrolled in the course." });

    await pool.query(
      `INSERT INTO attendance (class_id, student_id, status, joined_at)
       VALUES (?, ?, ?, IF(? = 'present', NOW(), NULL))
       ON DUPLICATE KEY UPDATE status = VALUES(status)`,
      [id, studentId, status, status]
    );

    res.json({ message: `Attendance ${status}.` });
  } catch (e) {
    next(e);
  }
});

export default router;
