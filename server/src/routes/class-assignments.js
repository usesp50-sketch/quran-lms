import { Router } from "express";
import crypto from "node:crypto";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  materializeAssignments,
  syncClassReminders,
} from "../lib/class-schedule.js";

const router = Router();
router.use(requireAuth);

const parseId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const CLASS_MINUTES = 30;

function normalizeStartAt(value) {
  if (!value) return null;
  const s = String(value).trim().replace("T", " ");
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) return null;
  return s.length === 16 ? `${s}:00` : s;
}

function validTimezone(value) {
  const tz = String(value || "UTC").trim().slice(0, 64) || "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return "UTC";
  }
}

const BASE_SELECT = `SELECT a.id, a.teacher_id, a.student_id, a.course_id, a.title,
       a.start_time, a.timezone, a.duration_min, a.room_name, a.is_active,
       a.created_at, a.updated_at,
       c.title AS course_title,
       t.name AS teacher_name,
       s.name AS student_name, s.email AS student_email,
       (SELECT cl.id FROM classes cl
         WHERE cl.assignment_id = a.id AND cl.status IN ('scheduled','live')
           AND cl.scheduled_at >= DATE_SUB(NOW(), INTERVAL cl.duration_min MINUTE)
         ORDER BY cl.scheduled_at ASC LIMIT 1) AS next_class_id,
       (SELECT cl.scheduled_at FROM classes cl
         WHERE cl.assignment_id = a.id AND cl.status IN ('scheduled','live')
           AND cl.scheduled_at >= DATE_SUB(NOW(), INTERVAL cl.duration_min MINUTE)
         ORDER BY cl.scheduled_at ASC LIMIT 1) AS next_class_at
FROM class_assignments a
JOIN courses c ON c.id = a.course_id
JOIN users t ON t.id = a.teacher_id
JOIN users s ON s.id = a.student_id`;

// The teacher's fixed daily assignments (student sees only their own).
router.get("/", async (req, res, next) => {
  try {
    await materializeAssignments();

    let where = "";
    let params = [];
    if (req.user.role === "teacher") {
      where = "WHERE a.teacher_id = ?";
      params = [req.user.id];
    } else if (req.user.role === "student") {
      where = "WHERE a.student_id = ?";
      params = [req.user.id];
    }

    const [assignments] = await pool.query(
      `${BASE_SELECT} ${where} ORDER BY a.is_active DESC, a.start_time, a.id`,
      params
    );
    res.json({ assignments });
  } catch (e) {
    next(e);
  }
});

router.post("/", requireRole("teacher"), async (req, res, next) => {
  try {
    const courseId = parseId(req.body.course_id);
    const studentId = parseId(req.body.student_id);
    const startAt = normalizeStartAt(req.body.start_at);
    if (!courseId) return res.status(400).json({ error: "Please select a course." });
    if (!studentId) return res.status(400).json({ error: "Please select a student." });
    if (!startAt) return res.status(400).json({ error: "Please choose a valid class time." });

    const [courses] = await pool.query(
      "SELECT id, title, teacher_id FROM courses WHERE id = ? LIMIT 1",
      [courseId]
    );
    const course = courses[0];
    if (!course) return res.status(404).json({ error: "Course not found." });
    if (course.teacher_id !== req.user.id)
      return res.status(403).json({ error: "You can only assign your own courses." });

    const [students] = await pool.query(
      `SELECT u.id, u.name FROM users u
       JOIN enrollments e ON e.student_id = u.id AND e.course_id = ? AND e.status = 'active'
       WHERE u.id = ? AND u.role = 'student' AND u.status = 'active' LIMIT 1`,
      [courseId, studentId]
    );
    if (!students.length)
      return res.status(400).json({ error: "Enroll this student in the course before assigning a daily class." });

    const title = String(req.body.title || "").trim() || `${course.title} — Daily Class`;
    if (title.length < 3) return res.status(400).json({ error: "Class title must be at least 3 characters." });
    if (req.body.duration_min !== undefined && Number(req.body.duration_min) !== CLASS_MINUTES)
      return res.status(400).json({ error: "Every class is 30 minutes." });

    const roomName = `quran-a-${crypto.randomBytes(5).toString("hex")}`;
    const startTime = startAt.slice(11, 19);
    const timezone = validTimezone(req.body.timezone);

    // A stopped assignment keeps its history. Assigning the same student and
    // course again simply restarts that slot instead of failing forever.
    const [existing] = await pool.query(
      "SELECT id, is_active FROM class_assignments WHERE teacher_id = ? AND student_id = ? AND course_id = ? LIMIT 1",
      [req.user.id, studentId, courseId]
    );
    if (existing[0] && !existing[0].is_active) {
      await pool.query(
        `UPDATE class_assignments
         SET title = ?, start_time = ?, timezone = ?, duration_min = ?, is_active = 1
         WHERE id = ?`,
        [title, startTime, timezone, CLASS_MINUTES, existing[0].id]
      );
      await materializeAssignments();
      await syncClassReminders();
      const [restarted] = await pool.query(`${BASE_SELECT} WHERE a.id = ? LIMIT 1`, [existing[0].id]);
      return res.status(201).json({
        assignment: restarted[0],
        message: "Daily class restarted. It will ring again at the fixed time every day.",
      });
    }

    const [result] = await pool.query(
      `INSERT INTO class_assignments
         (teacher_id, student_id, course_id, title, start_time, timezone, duration_min, room_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, studentId, courseId, title, startTime, timezone, CLASS_MINUTES, roomName]
    );

    await materializeAssignments();
    await syncClassReminders();

    const [rows] = await pool.query(
      `${BASE_SELECT} WHERE a.id = ? LIMIT 1`,
      [result.insertId]
    );
    res.status(201).json({
      assignment: rows[0],
      message: "Daily class assigned. It will ring for both of you at the same time every day.",
    });
  } catch (e) {
    if (e?.code === "ER_DUP_ENTRY")
      return res.status(409).json({ error: "This student already has a daily class for this course." });
    next(e);
  }
});

router.put("/:id", requireRole("teacher"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid assignment." });

    const [rows] = await pool.query("SELECT * FROM class_assignments WHERE id = ? LIMIT 1", [id]);
    const assignment = rows[0];
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });
    if (assignment.teacher_id !== req.user.id)
      return res.status(403).json({ error: "This assignment is not yours." });

    const title = String(req.body.title ?? assignment.title).trim();
    if (title.length < 3) return res.status(400).json({ error: "Class title must be at least 3 characters." });

    const startAt = req.body.start_at === undefined ? null : normalizeStartAt(req.body.start_at);
    if (req.body.start_at !== undefined && !startAt)
      return res.status(400).json({ error: "Please choose a valid class time." });

    const startTime = startAt ? startAt.slice(11, 19) : String(assignment.start_time).slice(0, 8);
    const timezone = req.body.timezone === undefined ? assignment.timezone : validTimezone(req.body.timezone);

    await pool.query(
      "UPDATE class_assignments SET title = ?, start_time = ?, timezone = ? WHERE id = ?",
      [title, startTime, timezone, id]
    );

    // Future rooms are rebuilt at the new time. A class that already started is
    // left alone so its attendance and recording stay intact.
    await pool.query(
      "DELETE FROM classes WHERE assignment_id = ? AND status = 'scheduled' AND scheduled_at > NOW()",
      [id]
    );
    await materializeAssignments();
    await syncClassReminders();

    const [updated] = await pool.query(`${BASE_SELECT} WHERE a.id = ? LIMIT 1`, [id]);
    res.json({ assignment: updated[0], message: "Daily class updated." });
  } catch (e) {
    next(e);
  }
});

router.delete("/:id", requireRole("teacher"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid assignment." });

    const [rows] = await pool.query("SELECT * FROM class_assignments WHERE id = ? LIMIT 1", [id]);
    const assignment = rows[0];
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });
    if (assignment.teacher_id !== req.user.id)
      return res.status(403).json({ error: "This assignment is not yours." });

    await pool.query("UPDATE class_assignments SET is_active = 0 WHERE id = ?", [id]);
    await pool.query(
      "DELETE FROM classes WHERE assignment_id = ? AND status = 'scheduled' AND scheduled_at > NOW()",
      [id]
    );

    res.json({ message: "Daily class stopped. Past classes and recordings are kept." });
  } catch (e) {
    next(e);
  }
});

export default router;
