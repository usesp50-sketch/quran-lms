import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
const LEVELS = ["beginner", "intermediate", "advanced"];

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function getCourse(id) {
  const [rows] = await pool.query(
    `SELECT c.*, u.name AS teacher_name
     FROM courses c LEFT JOIN users u ON u.id = c.teacher_id
     WHERE c.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const canManage = (course, user) =>
  user.role === "admin" || (user.role === "teacher" && course.teacher_id === user.id);

router.use(requireAuth);

// active teachers list (for admin course form)
router.get("/teachers", requireRole("admin"), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, name FROM users WHERE role = 'teacher' AND status = 'active' ORDER BY name"
    );
    res.json({ teachers: rows });
  } catch (e) {
    next(e);
  }
});

// role-based course list
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    let sql;
    const params = [];

    if (role === "student") {
      sql = `SELECT c.id, c.title, c.description, c.level, c.teacher_id, c.created_at,
                    u.name AS teacher_name,
                    (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons_count,
                    e2.status AS enrollment_status, e2.id AS enrollment_id
             FROM courses c
             LEFT JOIN users u ON u.id = c.teacher_id
             LEFT JOIN enrollments e2 ON e2.course_id = c.id AND e2.student_id = ?
             WHERE c.is_active = 1
             ORDER BY c.created_at DESC`;
      params.push(id);
    } else if (role === "teacher") {
      sql = `SELECT c.id, c.title, c.description, c.level, c.teacher_id, c.created_at,
                    u.name AS teacher_name,
                    (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons_count,
                    (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'active') AS students_count
             FROM courses c
             LEFT JOIN users u ON u.id = c.teacher_id
             WHERE c.teacher_id = ?
             ORDER BY c.created_at DESC`;
      params.push(id);
    } else {
      sql = `SELECT c.id, c.title, c.description, c.level, c.is_active, c.teacher_id, c.created_at,
                    u.name AS teacher_name,
                    (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons_count,
                    (SELECT COUNT(*) FROM enrollments e WHERE e.course_id = c.id AND e.status = 'active') AS students_count
             FROM courses c
             LEFT JOIN users u ON u.id = c.teacher_id
             ORDER BY c.created_at DESC`;
    }

    const [rows] = await pool.query(sql, params);
    res.json({ courses: rows });
  } catch (e) {
    next(e);
  }
});

// course detail (+ lessons if allowed)
router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid course." });

    const course = await getCourse(id);
    if (!course) return res.status(404).json({ error: "Course not found." });

    const manage = canManage(course, req.user);
    let enrolled = false;
    let enrollment = null;

    if (req.user.role === "student") {
      const [rows] = await pool.query(
        "SELECT id, status FROM enrollments WHERE student_id = ? AND course_id = ? LIMIT 1",
        [req.user.id, id]
      );
      enrollment = rows[0] || null;
      enrolled = enrollment?.status === "active";
    }

    let lessons = [];
    if (manage || enrolled) {
      const [rows] = await pool.query(
        "SELECT id, title, content, video_url, sort_order FROM lessons WHERE course_id = ? ORDER BY sort_order, id",
        [id]
      );
      lessons = rows;
    }

    res.json({ course, lessons, canManage: manage, enrolled, enrollment });
  } catch (e) {
    next(e);
  }
});

// create course
router.post("/", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const title = String(req.body.title || "").trim();
    const description = String(req.body.description || "").trim() || null;
    const level = LEVELS.includes(req.body.level) ? req.body.level : "beginner";

    if (title.length < 3)
      return res.status(400).json({ error: "Title must be at least 3 characters." });

    let teacherId = null;
    if (req.user.role === "teacher") {
      teacherId = req.user.id;
    } else if (req.body.teacher_id) {
      teacherId = parseId(req.body.teacher_id);
      if (!teacherId) return res.status(400).json({ error: "Invalid teacher." });
      const [t] = await pool.query(
        "SELECT id FROM users WHERE id = ? AND role = 'teacher' AND status = 'active'",
        [teacherId]
      );
      if (!t.length) return res.status(400).json({ error: "Selected teacher is not available." });
    }

    const [result] = await pool.query(
      "INSERT INTO courses (title, description, level, teacher_id) VALUES (?, ?, ?, ?)",
      [title, description, level, teacherId]
    );
    res.status(201).json({ id: result.insertId, message: "Course created." });
  } catch (e) {
    next(e);
  }
});

// update course
router.put("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid course." });

    const course = await getCourse(id);
    if (!course) return res.status(404).json({ error: "Course not found." });
    if (!canManage(course, req.user))
      return res.status(403).json({ error: "You can only edit your own courses." });

    const title = String(req.body.title ?? course.title).trim();
    const description =
      req.body.description === undefined
        ? course.description
        : String(req.body.description).trim() || null;
    const level = LEVELS.includes(req.body.level) ? req.body.level : course.level;

    if (title.length < 3)
      return res.status(400).json({ error: "Title must be at least 3 characters." });

    let teacherId = course.teacher_id;
    if (req.user.role === "admin" && req.body.teacher_id !== undefined) {
      teacherId = parseId(req.body.teacher_id);
      if (teacherId) {
        const [t] = await pool.query(
          "SELECT id FROM users WHERE id = ? AND role = 'teacher' AND status = 'active'",
          [teacherId]
        );
        if (!t.length) return res.status(400).json({ error: "Selected teacher is not available." });
      }
    }

    await pool.query(
      "UPDATE courses SET title = ?, description = ?, level = ?, teacher_id = ? WHERE id = ?",
      [title, description, level, teacherId, id]
    );
    res.json({ message: "Course updated." });
  } catch (e) {
    next(e);
  }
});

// delete course
router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid course." });

    const course = await getCourse(id);
    if (!course) return res.status(404).json({ error: "Course not found." });
    if (!canManage(course, req.user))
      return res.status(403).json({ error: "You can only delete your own courses." });

    await pool.query("DELETE FROM courses WHERE id = ?", [id]);
    res.json({ message: "Course deleted." });
  } catch (e) {
    next(e);
  }
});

// add lesson
router.post("/:id/lessons", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid course." });

    const course = await getCourse(id);
    if (!course) return res.status(404).json({ error: "Course not found." });
    if (!canManage(course, req.user))
      return res.status(403).json({ error: "You can only add lessons to your own courses." });

    const title = String(req.body.title || "").trim();
    const content = String(req.body.content || "").trim() || null;
    const videoUrl = String(req.body.video_url || "").trim() || null;
    const sortOrder = Number.isInteger(Number(req.body.sort_order))
      ? Number(req.body.sort_order)
      : 0;

    if (title.length < 3)
      return res.status(400).json({ error: "Lesson title must be at least 3 characters." });

    const [result] = await pool.query(
      "INSERT INTO lessons (course_id, title, content, video_url, sort_order) VALUES (?, ?, ?, ?, ?)",
      [id, title, content, videoUrl, sortOrder]
    );
    res.status(201).json({ id: result.insertId, message: "Lesson added." });
  } catch (e) {
    next(e);
  }
});

export default router;
