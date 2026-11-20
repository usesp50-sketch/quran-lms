import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function loadLesson(id) {
  const [rows] = await pool.query(
    `SELECT l.*, c.teacher_id
     FROM lessons l JOIN courses c ON c.id = l.course_id
     WHERE l.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const canManage = (lesson, user) =>
  user.role === "admin" || (user.role === "teacher" && lesson.teacher_id === user.id);

router.put("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid lesson." });

    const lesson = await loadLesson(id);
    if (!lesson) return res.status(404).json({ error: "Lesson not found." });
    if (!canManage(lesson, req.user))
      return res.status(403).json({ error: "You can only edit lessons of your own courses." });

    const title = String(req.body.title ?? lesson.title).trim();
    const content =
      req.body.content === undefined ? lesson.content : String(req.body.content).trim() || null;
    const videoUrl =
      req.body.video_url === undefined
        ? lesson.video_url
        : String(req.body.video_url).trim() || null;
    const sortOrder =
      req.body.sort_order === undefined ? lesson.sort_order : Number(req.body.sort_order) || 0;

    if (title.length < 3)
      return res.status(400).json({ error: "Lesson title must be at least 3 characters." });

    await pool.query(
      "UPDATE lessons SET title = ?, content = ?, video_url = ?, sort_order = ? WHERE id = ?",
      [title, content, videoUrl, sortOrder, id]
    );
    res.json({ message: "Lesson updated." });
  } catch (e) {
    next(e);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid lesson." });

    const lesson = await loadLesson(id);
    if (!lesson) return res.status(404).json({ error: "Lesson not found." });
    if (!canManage(lesson, req.user))
      return res.status(403).json({ error: "You can only delete lessons of your own courses." });

    await pool.query("DELETE FROM lessons WHERE id = ?", [id]);
    res.json({ message: "Lesson deleted." });
  } catch (e) {
    next(e);
  }
});

export default router;
