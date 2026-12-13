import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { normalizeWord, recordSafetyAlerts } from "../safety.js";

const router = Router();
router.use(requireAuth);

const parseId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const cleanText = (value, max = 2000) => String(value ?? "").trim().slice(0, max);

async function classAccess(user, classId) {
  const [[cls]] = await pool.query(
    "SELECT id, teacher_id, course_id, title, status FROM classes WHERE id = ? LIMIT 1",
    [classId]
  );
  if (!cls) return { cls: null, allowed: false };
  if (user.role === "admin") return { cls, allowed: true };
  if (user.role === "teacher") return { cls, allowed: cls.teacher_id === user.id };
  const [[enrolled]] = await pool.query(
    `SELECT 1 FROM enrollments
     WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1`,
    [user.id, cls.course_id]
  );
  return { cls, allowed: Boolean(enrolled) };
}

// ---------- Admin-managed blocked word list ----------
router.get("/words", requireRole("admin"), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT w.id, w.word, w.created_at, u.name AS created_by_name
       FROM blocked_words w
       LEFT JOIN users u ON u.id = w.created_by
       ORDER BY w.word`
    );
    res.json({ words: rows });
  } catch (e) {
    next(e);
  }
});

router.post("/words", requireRole("admin"), async (req, res, next) => {
  try {
    const word = cleanText(req.body?.word, 80).replace(/\s+/g, " ");
    const normalized = normalizeWord(word);
    if (normalized.length < 2)
      return res.status(400).json({ error: "Enter the word or phrase to flag (at least 2 letters)." });

    const [[exists]] = await pool.query("SELECT id FROM blocked_words WHERE normalized = ? LIMIT 1", [
      normalized,
    ]);
    if (exists) return res.status(409).json({ error: "This word is already on the list." });

    const [result] = await pool.query(
      "INSERT INTO blocked_words (word, normalized, created_by) VALUES (?, ?, ?)",
      [word, normalized, req.user.id]
    );
    const [[created]] = await pool.query(
      `SELECT w.id, w.word, w.created_at, u.name AS created_by_name
       FROM blocked_words w LEFT JOIN users u ON u.id = w.created_by
       WHERE w.id = ? LIMIT 1`,
      [result.insertId]
    );
    res.status(201).json({ message: "Word added to the safety list.", word: created });
  } catch (e) {
    next(e);
  }
});

router.delete("/words/:id", requireRole("admin"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid word." });
    const [result] = await pool.query("DELETE FROM blocked_words WHERE id = ?", [id]);
    if (!result.affectedRows) return res.status(404).json({ error: "Word not found." });
    res.json({ message: "Word removed from the safety list." });
  } catch (e) {
    next(e);
  }
});

// ---------- Live transcript check ----------
// The student's browser sends short text chunks while the class microphone is
// monitored. Only a match is stored; full transcripts are not kept here.
router.post("/classes/:classId/transcript", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { cls, allowed } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const text = cleanText(req.body?.text);
    if (text.length < 2) return res.json({ flagged: [] });

    if (req.user.role !== "student") return res.json({ flagged: [] });
    // Monitoring is bound to the live class: nothing is checked or stored
    // before the teacher starts the class or after the class ends.
    if (cls.status !== "live") return res.json({ flagged: [], active: false });
    const flagged = await recordSafetyAlerts(pool, {
      classId,
      studentId: req.user.id,
      teacherId: cls.teacher_id,
      text,
      language: cleanText(req.body?.language, 20),
      source: "monitor",
    });

    res.status(201).json({ flagged });
  } catch (e) {
    next(e);
  }
});

// ---------- Admin alerts ----------
router.get("/alerts", requireRole("admin"), async (req, res, next) => {
  try {
    const status = req.query.status === "new" ? "new" : req.query.status === "read" ? "read" : null;
    const [rows] = await pool.query(
      `SELECT a.id, a.class_id, a.student_id, a.teacher_id, a.matched_word, a.snippet,
              a.language, a.source, a.status, a.created_at,
              c.title AS class_title, c.scheduled_at, c.course_id,
              s.name AS student_name, s.email AS student_email,
              t.name AS teacher_name, co.title AS course_title
       FROM safety_alerts a
       JOIN classes c ON c.id = a.class_id
       LEFT JOIN users s ON s.id = a.student_id
       LEFT JOIN users t ON t.id = a.teacher_id
       LEFT JOIN courses co ON co.id = c.course_id
       ${status ? "WHERE a.status = ?" : ""}
       ORDER BY a.id DESC
       LIMIT 100`,
      status ? [status] : []
    );
    res.json({ alerts: rows });
  } catch (e) {
    next(e);
  }
});

router.get("/summary", requireRole("admin"), async (req, res, next) => {
  try {
    const [[row]] = await pool.query(
      `SELECT SUM(status = 'new') AS unread,
              SUM(created_at > (NOW() - INTERVAL 24 HOUR)) AS last24
       FROM safety_alerts`
    );
    res.json({ unread: Number(row?.unread || 0), last24: Number(row?.last24 || 0) });
  } catch (e) {
    next(e);
  }
});

router.patch("/alerts/:id", requireRole("admin"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid alert." });
    await pool.query("UPDATE safety_alerts SET status = 'read' WHERE id = ?", [id]);
    res.json({ message: "Alert marked as read." });
  } catch (e) {
    next(e);
  }
});

router.post("/alerts/read-all", requireRole("admin"), async (req, res, next) => {
  try {
    await pool.query("UPDATE safety_alerts SET status = 'read' WHERE status = 'new'");
    res.json({ message: "All alerts marked as read." });
  } catch (e) {
    next(e);
  }
});

export default router;
