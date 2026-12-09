import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();

// Chat is for teachers and students only. Admins have no view of any conversation.
router.use(requireAuth, requireRole("teacher", "student"));

const parseId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const cleanText = (value, max = 4000) => String(value ?? "").trim().slice(0, max);

async function memberOf(conversationId, userId) {
  const [rows] = await pool.query(
    "SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1",
    [conversationId, userId]
  );
  return rows[0] || null;
}

async function teachesStudent(teacherId, studentId) {
  const [rows] = await pool.query(
    `SELECT 1 FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     WHERE c.teacher_id = ? AND e.student_id = ? AND e.status = 'active'
     LIMIT 1`,
    [teacherId, studentId]
  );
  return rows.length > 0;
}

async function isStudentOfTeacher(teacherId, studentId) {
  return teachesStudent(teacherId, studentId);
}

async function conversationPayload(id, userId) {
  const [rows] = await pool.query(
    `SELECT c.id, c.type, c.title, c.created_by, c.created_at,
            cm.role AS my_role,
            (SELECT COUNT(*) FROM conversation_members x WHERE x.conversation_id = c.id) AS member_count,
            (SELECT u.name FROM conversation_members om
              JOIN users u ON u.id = om.user_id
              WHERE om.conversation_id = c.id AND om.user_id <> ? LIMIT 1) AS peer_name,
            (SELECT u.role FROM conversation_members om
              JOIN users u ON u.id = om.user_id
              WHERE om.conversation_id = c.id AND om.user_id <> ? LIMIT 1) AS peer_role
     FROM conversations c
     JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
     WHERE c.id = ? LIMIT 1`,
    [userId, userId, userId, id]
  );
  return rows[0] || null;
}

// Conversations for the signed-in teacher or student.
router.get("/conversations", async (req, res, next) => {
  try {
    const userId = req.user.id;
    const [rows] = await pool.query(
      `SELECT c.id, c.type, c.title, c.created_at,
              cm.role AS my_role,
              (SELECT COUNT(*) FROM conversation_members x WHERE x.conversation_id = c.id) AS member_count,
              (SELECT m.body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
              (SELECT m.attachment_name FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_attachment,
              (SELECT m.created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_at,
              (SELECT m.sender_id FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_sender_id,
              (SELECT COUNT(*) FROM messages m
                WHERE m.conversation_id = c.id AND (m.sender_id IS NULL OR m.sender_id <> ?)
                  AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)) AS unread,
              (SELECT u.name FROM conversation_members om
                JOIN users u ON u.id = om.user_id
                WHERE om.conversation_id = c.id AND om.user_id <> ? LIMIT 1) AS peer_name,
              (SELECT u.role FROM conversation_members om
                JOIN users u ON u.id = om.user_id
                WHERE om.conversation_id = c.id AND om.user_id <> ? LIMIT 1) AS peer_role
       FROM conversation_members cm
       JOIN conversations c ON c.id = cm.conversation_id
       WHERE cm.user_id = ?
       ORDER BY COALESCE(
         (SELECT m.created_at FROM messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1),
         c.created_at
       ) DESC
       LIMIT 100`,
      [userId, userId, userId, userId]
    );
    res.json({ conversations: rows });
  } catch (e) {
    next(e);
  }
});

// People this user is allowed to message.
router.get("/contacts", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    const sql =
      role === "teacher"
        ? `SELECT DISTINCT u.id, u.name, u.email, u.role
           FROM users u
           JOIN enrollments e ON e.student_id = u.id AND e.status = 'active'
           JOIN courses c ON c.id = e.course_id AND c.teacher_id = ?
           WHERE u.status = 'active' AND u.role = 'student'
           ORDER BY u.name`
        : `SELECT DISTINCT u.id, u.name, u.email, u.role
           FROM users u
           JOIN courses c ON c.teacher_id = u.id
           JOIN enrollments e ON e.course_id = c.id AND e.student_id = ? AND e.status = 'active'
           WHERE u.status = 'active' AND u.role = 'teacher'
           ORDER BY u.name`;
    const [rows] = await pool.query(sql, [id]);
    res.json({ contacts: rows });
  } catch (e) {
    next(e);
  }
});

router.get("/conversations/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid conversation." });
    const me = await memberOf(id, req.user.id);
    if (!me) return res.status(404).json({ error: "Conversation not found." });
    const conversation = await conversationPayload(id, req.user.id);
    const [members] = await pool.query(
      `SELECT u.id, u.name, u.email, u.role, cm.role AS member_role
       FROM conversation_members cm JOIN users u ON u.id = cm.user_id
       WHERE cm.conversation_id = ? ORDER BY cm.role = 'admin' DESC, u.name`,
      [id]
    );
    res.json({ conversation, members, my_role: me.role });
  } catch (e) {
    next(e);
  }
});

// Create a direct chat or (teacher only) a group.
router.post("/conversations", async (req, res, next) => {
  try {
    const { id: userId, role } = req.user;
    const type = req.body?.type === "direct" ? "direct" : "group";

    if (type === "direct") {
      const otherId = parseId(req.body?.user_id);
      if (!otherId || otherId === userId) return res.status(400).json({ error: "Choose a valid person." });
      const [[other]] = await pool.query("SELECT id, role, status FROM users WHERE id = ? LIMIT 1", [otherId]);
      if (!other || other.status !== "active") return res.status(404).json({ error: "Person not found." });

      if (role === "teacher") {
        if (other.role !== "student" || !(await teachesStudent(userId, otherId)))
          return res.status(403).json({ error: "You can only message students assigned to you." });
      } else {
        if (other.role !== "teacher") return res.status(403).json({ error: "Students can only message their teacher." });
        if (!(await teachesStudent(otherId, userId)))
          return res.status(403).json({ error: "You can only message a teacher of your course." });
      }

      const [existing] = await pool.query(
        `SELECT c.id FROM conversations c
         JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
         JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
         WHERE c.type = 'direct' LIMIT 1`,
        [userId, otherId]
      );
      if (existing.length) return res.json({ id: existing[0].id, existing: true });

      const [created] = await pool.query(
        "INSERT INTO conversations (type, title, created_by) VALUES ('direct', NULL, ?)",
        [userId]
      );
      await pool.query(
        "INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member'), (?, ?, 'member')",
        [created.insertId, userId, created.insertId, otherId]
      );
      return res.status(201).json({ id: created.insertId, existing: false });
    }

    // Group creation is teacher-only.
    if (role !== "teacher") return res.status(403).json({ error: "Only a teacher can create a group." });
    const title = cleanText(req.body?.title, 80);
    if (title.length < 2) return res.status(400).json({ error: "Give the group a name." });
    const memberIds = [...new Set((Array.isArray(req.body?.member_ids) ? req.body.member_ids : []).map(parseId).filter(Boolean))];

    for (const studentId of memberIds) {
      if (!(await isStudentOfTeacher(userId, studentId)))
        return res.status(403).json({ error: "You can only add your own students to a group." });
    }

    const [created] = await pool.query(
      "INSERT INTO conversations (type, title, created_by) VALUES ('group', ?, ?)",
      [title, userId]
    );
    await pool.query(
      "INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'admin')",
      [created.insertId, userId]
    );
    for (const studentId of memberIds) {
      await pool.query(
        "INSERT IGNORE INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')",
        [created.insertId, studentId]
      );
    }
    res.status(201).json({ id: created.insertId });
  } catch (e) {
    next(e);
  }
});

router.patch("/conversations/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid conversation." });
    const me = await memberOf(id, req.user.id);
    if (!me) return res.status(404).json({ error: "Conversation not found." });
    if (me.role !== "admin") return res.status(403).json({ error: "Only the group admin can rename it." });
    const title = cleanText(req.body?.title, 80);
    if (title.length < 2) return res.status(400).json({ error: "Give the group a name." });
    await pool.query("UPDATE conversations SET title = ? WHERE id = ? AND type = 'group'", [title, id]);
    res.json({ message: "Group renamed." });
  } catch (e) {
    next(e);
  }
});

router.post("/conversations/:id/members", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid conversation." });
    const me = await memberOf(id, req.user.id);
    if (!me) return res.status(404).json({ error: "Conversation not found." });
    if (me.role !== "admin") return res.status(403).json({ error: "Only the group admin can add members." });
    const studentId = parseId(req.body?.user_id);
    if (!studentId) return res.status(400).json({ error: "Choose a student." });
    if (!(await isStudentOfTeacher(req.user.id, studentId)))
      return res.status(403).json({ error: "You can only add your own students." });
    await pool.query(
      "INSERT IGNORE INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, 'member')",
      [id, studentId]
    );
    res.status(201).json({ message: "Member added." });
  } catch (e) {
    next(e);
  }
});

router.delete("/conversations/:id/members/:userId", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const memberId = parseId(req.params.userId);
    if (!id || !memberId) return res.status(400).json({ error: "Invalid request." });
    const me = await memberOf(id, req.user.id);
    if (!me) return res.status(404).json({ error: "Conversation not found." });
    if (me.role !== "admin") return res.status(403).json({ error: "Only the group admin can remove members." });
    if (memberId === req.user.id) return res.status(400).json({ error: "You cannot remove yourself." });
    await pool.query("DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?", [id, memberId]);
    res.json({ message: "Member removed." });
  } catch (e) {
    next(e);
  }
});

router.delete("/conversations/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid conversation." });
    const me = await memberOf(id, req.user.id);
    if (!me) return res.status(404).json({ error: "Conversation not found." });
    if (me.role !== "admin") return res.status(403).json({ error: "Only the group admin can delete it." });
    await pool.query("DELETE FROM conversations WHERE id = ? AND type = 'group'", [id]);
    res.json({ message: "Group deleted." });
  } catch (e) {
    next(e);
  }
});

router.get("/conversations/:id/messages", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid conversation." });
    if (!(await memberOf(id, req.user.id))) return res.status(404).json({ error: "Conversation not found." });

    const [rows] = await pool.query(
      `SELECT m.id, m.body, m.kind, m.class_id, m.attachment_url, m.attachment_name, m.attachment_type,
              m.created_at, m.sender_id, u.name AS sender_name, u.role AS sender_role
       FROM messages m LEFT JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.id DESC LIMIT 150`,
      [id]
    );
    rows.reverse();

    await pool.query(
      "UPDATE conversation_members SET last_read_at = NOW() WHERE conversation_id = ? AND user_id = ?",
      [id, req.user.id]
    );
    res.json({ messages: rows });
  } catch (e) {
    next(e);
  }
});

router.post("/conversations/:id/messages", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid conversation." });
    if (!(await memberOf(id, req.user.id))) return res.status(404).json({ error: "Conversation not found." });

    const body = cleanText(req.body?.body, 4000);
    const attachmentUrl = cleanText(req.body?.attachment_url, 500);
    const attachmentName = cleanText(req.body?.attachment_name, 160);
    if (!body && !attachmentUrl)
      return res.status(400).json({ error: "Write a message or add a link." });
    if (attachmentUrl && !/^(https?:\/\/|\/)/i.test(attachmentUrl))
      return res.status(400).json({ error: "Links must start with http:// or https://." });

    const [created] = await pool.query(
      `INSERT INTO messages (conversation_id, sender_id, body, attachment_url, attachment_name, attachment_type)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.user.id,
        body || null,
        attachmentUrl || null,
        attachmentName || null,
        attachmentUrl ? "link" : null,
      ]
    );
    const [[message]] = await pool.query(
      `SELECT m.id, m.body, m.attachment_url, m.attachment_name, m.attachment_type,
              m.created_at, m.sender_id, u.name AS sender_name, u.role AS sender_role
       FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`,
      [created.insertId]
    );
    await pool.query(
      "UPDATE conversation_members SET last_read_at = NOW() WHERE conversation_id = ? AND user_id = ?",
      [id, req.user.id]
    );
    res.status(201).json({ message });
  } catch (e) {
    next(e);
  }
});

export default router;
