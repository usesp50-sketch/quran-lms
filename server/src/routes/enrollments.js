import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function loadEnrollment(id) {
  const [rows] = await pool.query(
    `SELECT e.*, c.teacher_id, c.title AS course_title, u.name AS student_name
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     JOIN users u ON u.id = e.student_id
     WHERE e.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const canReview = (enrollment, user) =>
  user.role === "admin" ||
  (user.role === "teacher" && enrollment.teacher_id === user.id);

// list enrollments (role scoped)
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    const allowedStatus = ["pending", "active", "rejected"];
    const status = allowedStatus.includes(req.query.status) ? req.query.status : null;

    const where = [];
    const params = [];

    if (role === "student") {
      where.push("e.student_id = ?");
      params.push(id);
    } else if (role === "teacher") {
      where.push("c.teacher_id = ?");
      params.push(id);
    }
    if (status) {
      where.push("e.status = ?");
      params.push(status);
    }

    const [rows] = await pool.query(
      `SELECT e.id, e.status, e.created_at,
              c.id AS course_id, c.title AS course_title,
              u.id AS student_id, u.name AS student_name, u.email AS student_email,
              t.name AS teacher_name
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       JOIN users u ON u.id = e.student_id
       LEFT JOIN users t ON t.id = c.teacher_id
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY e.created_at DESC`,
      params
    );
    res.json({ enrollments: rows });
  } catch (e) {
    next(e);
  }
});

// student requests enrollment
router.post("/", async (req, res, next) => {
  try {
    if (req.user.role !== "student")
      return res.status(403).json({ error: "Only students can enroll." });

    const courseId = parseId(req.body.course_id);
    if (!courseId) return res.status(400).json({ error: "Invalid course." });

    const [courses] = await pool.query(
      "SELECT id FROM courses WHERE id = ? AND is_active = 1 LIMIT 1",
      [courseId]
    );
    if (!courses.length) return res.status(404).json({ error: "Course not found." });

    const [existing] = await pool.query(
      "SELECT id, status FROM enrollments WHERE student_id = ? AND course_id = ? LIMIT 1",
      [req.user.id, courseId]
    );

    if (existing.length) {
      if (existing[0].status === "rejected") {
        await pool.query("UPDATE enrollments SET status = 'pending' WHERE id = ?", [
          existing[0].id,
        ]);
        return res.json({ message: "Enrollment request sent again. Waiting for approval." });
      }
      return res.status(409).json({
        error:
          existing[0].status === "active"
            ? "You are already enrolled in this course."
            : "Your enrollment request is already pending.",
      });
    }

    await pool.query("INSERT INTO enrollments (student_id, course_id, status) VALUES (?, ?, 'pending')", [
      req.user.id,
      courseId,
    ]);
    res.status(201).json({ message: "Enrollment request sent. Waiting for approval." });
  } catch (e) {
    next(e);
  }
});

// approve / reject
router.patch("/:id/status", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid enrollment." });

    const enrollment = await loadEnrollment(id);
    if (!enrollment) return res.status(404).json({ error: "Enrollment not found." });
    if (!canReview(enrollment, req.user))
      return res.status(403).json({ error: "You can only review enrollments of your own courses." });

    const status = String(req.body.status || "");
    if (!["active", "rejected"].includes(status))
      return res.status(400).json({ error: "Invalid status." });

    await pool.query("UPDATE enrollments SET status = ? WHERE id = ?", [status, id]);
    res.json({ message: `Enrollment ${status}.` });
  } catch (e) {
    next(e);
  }
});

// cancel / remove
router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid enrollment." });

    const enrollment = await loadEnrollment(id);
    if (!enrollment) return res.status(404).json({ error: "Enrollment not found." });

    const isOwner = req.user.role === "student" && enrollment.student_id === req.user.id;
    if (!isOwner && !canReview(enrollment, req.user))
      return res.status(403).json({ error: "Not allowed." });

    await pool.query("DELETE FROM enrollments WHERE id = ?", [id]);
    res.json({ message: "Enrollment removed." });
  } catch (e) {
    next(e);
  }
});

export default router;
