import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { UPLOAD_DRIVER, maybeUpload, resolveMedia, isRemoteUrl } from "../media.js";
import { destroyAsset } from "../cloudinary.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const UPLOAD_DIR = fileURLToPath(new URL("../../uploads/", import.meta.url));
if (UPLOAD_DRIVER === "local") fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MIME = /^(audio\/|video\/webm$|video\/mp4$)/i;

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase().slice(0, 10) || ".webm";
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME.test(file.mimetype || ""))
      return cb(new Error("Only audio files are allowed (webm / mp3 / ogg / wav / m4a)."));
    cb(null, true);
  },
});

async function loadCourse(id) {
  const [rows] = await pool.query("SELECT id, title, teacher_id FROM courses WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

async function loadAssignment(id) {
  const [rows] = await pool.query(
    `SELECT a.*, c.title AS course_title, c.teacher_id
     FROM assignments a JOIN courses c ON c.id = a.course_id
     WHERE a.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const canManage = (assignment, user) =>
  user.role === "admin" || (user.role === "teacher" && assignment.teacher_id === user.id);

async function isEnrolled(studentId, courseId) {
  const [rows] = await pool.query(
    "SELECT id FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1",
    [studentId, courseId]
  );
  return rows.length > 0;
}

function normalizeDate(value) {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

async function removeSubmissionFile(row) {
  if (!row?.file_path) return;
  if (row.public_id) return destroyAsset(row.public_id, row.file_path);
  if (isRemoteUrl(row.file_path)) return;
  const full = path.join(UPLOAD_DIR, path.basename(row.file_path));
  await fs.promises.unlink(full).catch(() => {});
}

// List assignments (role-scoped).
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    let sql;
    const params = [];

    if (role === "student") {
      sql = `SELECT a.id, a.title, a.description, a.due_date, a.created_at,
                    a.course_id, c.title AS course_title,
                    s.id AS submission_id, s.marks, s.feedback, s.graded_at, s.file_path
             FROM assignments a
             JOIN courses c ON c.id = a.course_id
             JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = ? AND e.status = 'active'
             LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
             ORDER BY a.due_date IS NULL, a.due_date, a.created_at DESC
             LIMIT 200`;
      params.push(id, id);
    } else if (role === "teacher") {
      sql = `SELECT a.id, a.title, a.description, a.due_date, a.created_at,
                    a.course_id, c.title AS course_title,
                    (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id) AS submissions_count,
                    (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id AND s.marks IS NOT NULL) AS graded_count
             FROM assignments a
             JOIN courses c ON c.id = a.course_id
             WHERE c.teacher_id = ?
             ORDER BY a.due_date IS NULL, a.due_date, a.created_at DESC
             LIMIT 200`;
      params.push(id);
    } else {
      sql = `SELECT a.id, a.title, a.description, a.due_date, a.created_at,
                    a.course_id, c.title AS course_title,
                    (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id) AS submissions_count,
                    (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id AND s.marks IS NOT NULL) AS graded_count
             FROM assignments a
             JOIN courses c ON c.id = a.course_id
             ORDER BY a.created_at DESC
             LIMIT 200`;
    }

    const [rows] = await pool.query(sql, params);
    res.json({ assignments: rows });
  } catch (e) {
    next(e);
  }
});

// Create assignment.
router.post("/", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const courseId = parseId(req.body.course_id);
    if (!courseId) return res.status(400).json({ error: "Please select a course." });

    const course = await loadCourse(courseId);
    if (!course) return res.status(404).json({ error: "Course not found." });
    if (req.user.role === "teacher" && course.teacher_id !== req.user.id)
      return res.status(403).json({ error: "You can only create assignments for your own courses." });

    const title = String(req.body.title || "").trim();
    if (title.length < 3)
      return res.status(400).json({ error: "Title must be at least 3 characters." });

    if (req.body.due_date !== undefined && req.body.due_date !== null && req.body.due_date !== "") {
      if (!normalizeDate(req.body.due_date))
        return res.status(400).json({ error: "Enter the due date in YYYY-MM-DD format." });
    }

    const [result] = await pool.query(
      "INSERT INTO assignments (course_id, title, description, due_date) VALUES (?, ?, ?, ?)",
      [
        courseId,
        title,
        String(req.body.description || "").trim() || null,
        normalizeDate(req.body.due_date),
      ]
    );

    res.status(201).json({ id: result.insertId, message: "Assignment created." });
  } catch (e) {
    next(e);
  }
});

// Assignment detail.
router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid assignment." });

    const assignment = await loadAssignment(id);
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });

    const manager = canManage(assignment, req.user);
    const enrolled = req.user.role === "student" ? await isEnrolled(req.user.id, assignment.course_id) : false;

    if (!manager && !enrolled)
      return res.status(403).json({ error: "This assignment is not available to your account." });

    let submission = null;
    let submissions = null;

    if (manager) {
      const [rows] = await pool.query(
        `SELECT u.id AS student_id, u.name, u.email,
                s.id AS submission_id, s.type, s.text_answer, s.file_path,
                s.marks, s.feedback, s.submitted_at, s.graded_at
         FROM enrollments e
         JOIN users u ON u.id = e.student_id
         LEFT JOIN submissions s ON s.assignment_id = ? AND s.student_id = u.id
         WHERE e.course_id = ? AND e.status = 'active'
         ORDER BY s.submitted_at IS NULL, u.name`,
        [id, assignment.course_id]
      );
      submissions = rows;
    } else {
      const [rows] = await pool.query(
        "SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ? LIMIT 1",
        [id, req.user.id]
      );
      submission = rows[0] || null;
    }

    res.json({
      assignment: {
        id: assignment.id,
        course_id: assignment.course_id,
        course_title: assignment.course_title,
        title: assignment.title,
        description: assignment.description,
        due_date: assignment.due_date,
        created_at: assignment.created_at,
      },
      canManage: manager,
      submission,
      submissions,
    });
  } catch (e) {
    next(e);
  }
});

// Update assignment.
router.put("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid assignment." });

    const assignment = await loadAssignment(id);
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });
    if (!canManage(assignment, req.user))
      return res.status(403).json({ error: "You can only edit your own assignments." });

    const title = String(req.body.title ?? assignment.title).trim();
    if (title.length < 3)
      return res.status(400).json({ error: "Title must be at least 3 characters." });

    let dueDate = assignment.due_date;
    if (req.body.due_date !== undefined) {
      if (req.body.due_date !== null && req.body.due_date !== "" && !normalizeDate(req.body.due_date))
        return res.status(400).json({ error: "Enter the due date in YYYY-MM-DD format." });
      dueDate = normalizeDate(req.body.due_date);
    }

    await pool.query("UPDATE assignments SET title = ?, description = ?, due_date = ? WHERE id = ?", [
      title,
      req.body.description === undefined
        ? assignment.description
        : String(req.body.description || "").trim() || null,
      dueDate,
      id,
    ]);

    res.json({ message: "Assignment updated." });
  } catch (e) {
    next(e);
  }
});

// Delete assignment.
router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid assignment." });

    const assignment = await loadAssignment(id);
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });
    if (!canManage(assignment, req.user))
      return res.status(403).json({ error: "You can only delete your own assignments." });

    const [files] = await pool.query(
      "SELECT file_path, public_id FROM submissions WHERE assignment_id = ?",
      [id]
    );
    await pool.query("DELETE FROM assignments WHERE id = ?", [id]);

    for (const f of files) await removeSubmissionFile(f);

    res.json({ message: "Assignment deleted." });
  } catch (e) {
    next(e);
  }
});

// Student submits tilawat audio (or a text answer).
router.post(
  "/:id/submissions",
  requireRole("student"),
  maybeUpload(upload.single("audio")),
  async (req, res, next) => {
    try {
      const id = parseId(req.params.id);
      if (!id) return res.status(400).json({ error: "Invalid assignment." });

      const assignment = await loadAssignment(id);
      if (!assignment) return res.status(404).json({ error: "Assignment not found." });

      if (!(await isEnrolled(req.user.id, assignment.course_id)))
        return res.status(403).json({ error: "You are not enrolled in this course." });

      const media = resolveMedia(req, { field: "audio", kind: "audio" });
      if (!media && !String(req.body.text_answer || "").trim())
        return res.status(400).json({ error: "Record audio, upload a file, or write an answer." });

      const [existingRows] = await pool.query(
        "SELECT * FROM submissions WHERE assignment_id = ? AND student_id = ? LIMIT 1",
        [id, req.user.id]
      );
      const existing = existingRows.find((s) => s.marks !== null && s.marks !== undefined);

      if (existing) {
        if (media?.source === "local") await fs.promises.unlink(media.path).catch(() => {});
        return res.status(409).json({ error: "This submission has already been graded and cannot be resubmitted." });
      }

      const type = media ? "audio" : "text";
      const textAnswer = String(req.body.text_answer || "").trim() || null;
      const filePath = media
        ? media.source === "cloudinary"
          ? media.url
          : media.name
        : null;
      const publicId = media?.publicId || null;

      if (existingRows.length) {
        const old = existingRows[0];
        await pool.query(
          `UPDATE submissions SET type = ?, text_answer = ?, file_path = ?, public_id = ?,
             submitted_at = NOW(), marks = NULL, feedback = NULL, graded_by = NULL, graded_at = NULL
           WHERE id = ?`,
          [type, textAnswer, filePath, publicId, old.id]
        );
        if (media) await removeSubmissionFile(old);
        return res.json({ id: old.id, message: "Submission updated." });
      }

      const [result] = await pool.query(
        "INSERT INTO submissions (assignment_id, student_id, type, text_answer, file_path, public_id) VALUES (?, ?, ?, ?, ?, ?)",
        [id, req.user.id, type, textAnswer, filePath, publicId]
      );

      res.status(201).json({ id: result.insertId, message: "Tilawat submitted." });
    } catch (e) {
      const media = resolveMedia(req, { field: "audio", kind: "audio" });
      if (media?.source === "local") await fs.promises.unlink(media.path).catch(() => {});
      next(e);
    }
  }
);

// Manager grades a submission.
router.patch("/:id/submissions/:sid/grade", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const sid = parseId(req.params.sid);
    if (!id || !sid) return res.status(400).json({ error: "Invalid request." });

    const assignment = await loadAssignment(id);
    if (!assignment) return res.status(404).json({ error: "Assignment not found." });
    if (!canManage(assignment, req.user)) return res.status(403).json({ error: "Not allowed." });

    const [rows] = await pool.query(
      "SELECT * FROM submissions WHERE id = ? AND assignment_id = ? LIMIT 1",
      [sid, id]
    );
    if (!rows.length) return res.status(404).json({ error: "Submission not found." });

    const marks = Number(req.body.marks);
    if (!Number.isFinite(marks) || marks < 0 || marks > 100)
      return res.status(400).json({ error: "Enter marks between 0 and 100." });

    await pool.query(
      "UPDATE submissions SET marks = ?, feedback = ?, graded_by = ?, graded_at = NOW() WHERE id = ?",
      [marks, String(req.body.feedback || "").trim() || null, req.user.id, sid]
    );

    res.json({ message: "Marks saved." });
  } catch (e) {
    next(e);
  }
});

export default router;
