import { Router } from "express";
import crypto from "node:crypto";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const JITSI_DOMAIN = process.env.JITSI_DOMAIN || "meet.jit.si";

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
            u.name AS teacher_name
     FROM classes cl
     LEFT JOIN courses c ON c.id = cl.course_id
     LEFT JOIN users u ON u.id = cl.teacher_id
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
    let sql;
    const params = [];

    if (role === "student") {
      sql = `SELECT cl.id, cl.title, cl.type, cl.scheduled_at, cl.duration_min, cl.room_name, cl.status,
                    cl.course_id, c.title AS course_title, u.name AS teacher_name,
                    a.status AS attendance_status, a.joined_at,
                    (NOW() BETWEEN cl.scheduled_at AND DATE_ADD(cl.scheduled_at, INTERVAL cl.duration_min MINUTE)) AS is_live
             FROM classes cl
             JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
             LEFT JOIN courses c ON c.id = cl.course_id
             LEFT JOIN users u ON u.id = cl.teacher_id
             LEFT JOIN attendance a ON a.class_id = cl.id AND a.student_id = ?
             WHERE cl.status <> 'cancelled'
             ORDER BY cl.scheduled_at DESC
             LIMIT 200`;
      params.push(id, id);
    } else {
      const scope = role === "teacher" ? "WHERE cl.teacher_id = ?" : "";
      if (scope) params.push(id);
      sql = `SELECT cl.id, cl.title, cl.type, cl.scheduled_at, cl.duration_min, cl.room_name, cl.status,
                    cl.course_id, c.title AS course_title, u.name AS teacher_name,
                    (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = cl.course_id AND e.status = 'active') AS enrolled_count,
                    (SELECT COUNT(*) FROM attendance a WHERE a.class_id = cl.id AND a.status = 'present') AS present_count,
                    (NOW() BETWEEN cl.scheduled_at AND DATE_ADD(cl.scheduled_at, INTERVAL cl.duration_min MINUTE)) AS is_live
             FROM classes cl
             LEFT JOIN courses c ON c.id = cl.course_id
             LEFT JOIN users u ON u.id = cl.teacher_id
             ${scope}
             ORDER BY cl.scheduled_at DESC
             LIMIT 200`;
    }

    const [rows] = await pool.query(sql, params);
    res.json({ classes: rows, jitsiDomain: JITSI_DOMAIN });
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
    const duration = Number(req.body.duration_min ?? 40);

    if (title.length < 3)
      return res.status(400).json({ error: "Class title must be at least 3 characters." });
    if (!scheduledAt)
      return res.status(400).json({ error: "Please select a valid date and time." });
    if (!Number.isInteger(duration) || duration < 10 || duration > 240)
      return res.status(400).json({ error: "Duration must be between 10 and 240 minutes." });

    const roomName = `quran-${crypto.randomBytes(5).toString("hex")}`;

    const [result] = await pool.query(
      `INSERT INTO classes (course_id, teacher_id, title, type, scheduled_at, duration_min, room_name)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [courseId, course.teacher_id, title, type, scheduledAt, duration, roomName]
    );

    res.status(201).json({ id: result.insertId, room_name: roomName, message: "Class scheduled." });
  } catch (e) {
    next(e);
  }
});

// class detail
router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid class." });

    const cls = await loadClass(id);
    if (!cls) return res.status(404).json({ error: "Class not found." });

    const manager = isManager(cls, req.user);
    const enrolled = await isEnrolled(req.user.id, cls.course_id);

    if (!manager && !enrolled)
      return res.status(403).json({ error: "This class is not available to your account." });

    const windowOk = await inJoinWindow(id);
    const canJoin = cls.status !== "cancelled" && (manager || (enrolled && windowOk));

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
      enrolled,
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
router.put("/:id", async (req, res, next) => {  try {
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
    const duration =
      req.body.duration_min === undefined ? cls.duration_min : Number(req.body.duration_min);
    const status = ["scheduled", "live", "ended", "cancelled"].includes(req.body.status)
      ? req.body.status
      : cls.status;

    if (title.length < 3)
      return res.status(400).json({ error: "Class title must be at least 3 characters." });
    if (!scheduledAt) return res.status(400).json({ error: "Please select a valid date and time." });
    if (!Number.isInteger(duration) || duration < 10 || duration > 240)
      return res.status(400).json({ error: "Duration must be between 10 and 240 minutes." });

    await pool.query(
      "UPDATE classes SET title = ?, type = ?, scheduled_at = ?, duration_min = ?, status = ? WHERE id = ?",
      [title, type, scheduledAt, duration, status, id]
    );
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

    const status = String(req.body.status || "");
    if (!["scheduled", "live", "ended", "cancelled"].includes(status))
      return res.status(400).json({ error: "Invalid status." });

    await pool.query("UPDATE classes SET status = ? WHERE id = ?", [status, id]);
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

    if (!(await isEnrolled(req.user.id, cls.course_id)))
      return res.status(403).json({ error: "You are not enrolled in this course." });

    if (!(await inJoinWindow(id)))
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
       ORDER BY u.name`,
      [id, cls.course_id]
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
