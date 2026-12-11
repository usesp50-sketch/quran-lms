import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { del } from "@vercel/blob";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { UPLOAD_DRIVER, maybeUpload, isRemoteUrl } from "../media.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const FILE_KIND = {
  pdf: { maxBytes: 50 * 1024 * 1024, label: "PDF" },
  image: { maxBytes: 10 * 1024 * 1024, label: "image" },
  video: { maxBytes: 1024 * 1024 * 1024, label: "video" },
};

const MIME_KIND = {
  "application/pdf": "pdf",
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/gif": "image",
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
  "video/x-matroska": "video",
  "video/ogg": "video",
};

const EXT_MIME = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".ogv": "video/ogg",
};

function fileKind(mime, name) {
  const clean = String(mime || "").split(";")[0].trim().toLowerCase();
  if (MIME_KIND[clean]) return { kind: MIME_KIND[clean], mime: clean };
  const ext = path.extname(String(name || "")).toLowerCase();
  const guessed = EXT_MIME[ext];
  return guessed ? { kind: MIME_KIND[guessed], mime: guessed } : null;
}

const LESSON_DIR = fileURLToPath(new URL("../../uploads/lessons/", import.meta.url));
if (UPLOAD_DRIVER === "local") fs.mkdirSync(LESSON_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, LESSON_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".bin";
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext.slice(0, 8)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 1024 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!fileKind(file.mimetype, file.originalname))
      return cb(new Error("Only PDF, image or video files are allowed."));
    cb(null, true);
  },
});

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

// ---------- Lesson files (PDF notes, images, uploaded video) ----------
const fileJson = (row) => ({
  id: row.id,
  lesson_id: row.lesson_id,
  kind: row.kind,
  title: row.title,
  file_name: row.file_name,
  file_url: row.file_url,
  mime_type: row.mime_type,
  file_size: row.file_size,
  created_at: row.created_at,
});

async function removeStoredFile(row) {
  if (!row) return;
  if (isRemoteUrl(row.file_url)) {
    if (UPLOAD_DRIVER === "vercel-blob" && process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        await del(row.file_url, { token: process.env.BLOB_READ_WRITE_TOKEN });
      } catch {
        // Keep the lesson usable even if the remote delete fails.
      }
    }
    return;
  }
  if (String(row.file_url).startsWith("/api/uploads/lessons/")) {
    const full = path.join(LESSON_DIR, path.basename(String(row.file_url)));
    await fs.promises.unlink(full).catch(() => {});
  }
}

router.get("/:id/files", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid lesson." });
    const lesson = await loadLesson(id);
    if (!lesson) return res.status(404).json({ error: "Lesson not found." });

    if (!canManage(lesson, req.user)) {
      if (req.user.role !== "student")
        return res.status(403).json({ error: "This lesson is not available to your account." });
      const [[enrolled]] = await pool.query(
        "SELECT 1 FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1",
        [req.user.id, lesson.course_id]
      );
      if (!enrolled) return res.status(403).json({ error: "This lesson is not available to your account." });
    }

    const [rows] = await pool.query(
      "SELECT * FROM lesson_files WHERE lesson_id = ? ORDER BY id LIMIT 50",
      [id]
    );
    res.json({ files: rows.map(fileJson) });
  } catch (e) {
    next(e);
  }
});

router.post(
  "/:id/files",
  maybeUpload(upload.single("file")),
  async (req, res, next) => {
    const id = parseId(req.params.id);
    try {
      if (!id) return res.status(400).json({ error: "Invalid lesson." });
      const lesson = await loadLesson(id);
      if (!lesson) return res.status(404).json({ error: "Lesson not found." });
      if (!canManage(lesson, req.user))
        return res.status(403).json({ error: "You can only add files to lessons of your own courses." });

      let kind = ["pdf", "image", "video"].includes(req.body?.kind) ? req.body.kind : null;
      let fileName = "";
      let fileUrl = "";
      let fileSize = 0;
      let storageKey = null;
      let mime = "";

      if (UPLOAD_DRIVER === "local") {
        const file = req.file;
        if (!file) return res.status(400).json({ error: "Choose a PDF, image or video file." });
        const info = fileKind(file.mimetype, file.originalname);
        if (!info) return res.status(400).json({ error: "Only PDF, image or video files are allowed." });
        kind = info.kind;
        mime = info.mime;
        fileName = file.originalname || "lesson-file";
        fileUrl = `/api/uploads/lessons/${file.filename}`;
        fileSize = file.size;
        storageKey = file.filename;
      } else {
        fileUrl = String(req.body?.file_url || "").trim();
        fileName = String(req.body?.file_name || "lesson-file").trim().slice(0, 255);
        fileSize = Number(req.body?.file_size || 0);
        storageKey = String(req.body?.storage_key || req.body?.public_id || "").trim().slice(0, 255);
        mime = String(req.body?.mime_type || "").split(";")[0].trim().toLowerCase();
        const info = fileKind(mime, fileName);
        if (info) kind = kind || info.kind;
        if (info) mime = info.mime;
        if (!isRemoteUrl(fileUrl))
          return res.status(400).json({ error: "The file upload was not completed. Try again." });
        if (!/^https:\/\//i.test(fileUrl))
          return res.status(400).json({ error: "The file must be uploaded over HTTPS." });
      }

      if (!kind) return res.status(400).json({ error: "Choose a PDF, image or video file." });
      if (fileSize > FILE_KIND[kind].maxBytes)
        return res.status(400).json({ error: `This ${FILE_KIND[kind].label} is too large.` });
      if (!mime) mime = kind === "pdf" ? "application/pdf" : kind === "image" ? "image/jpeg" : "video/mp4";

      const title = String(req.body?.title || fileName || "Lesson file").trim().slice(0, 160) || "Lesson file";

      const [result] = await pool.query(
        `INSERT INTO lesson_files
           (lesson_id, kind, title, file_name, file_url, mime_type, file_size, storage_key, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, kind, title, fileName, fileUrl, mime, fileSize, storageKey, req.user.id]
      );

      const [[created]] = await pool.query("SELECT * FROM lesson_files WHERE id = ? LIMIT 1", [
        result.insertId,
      ]);
      res.status(201).json({ message: "Lesson file added.", file: fileJson(created) });
    } catch (e) {
      if (req.file?.path && UPLOAD_DRIVER === "local") await fs.promises.unlink(req.file.path).catch(() => {});
      next(e);
    }
  }
);

router.delete("/:id/files/:fileId", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const fileId = parseId(req.params.fileId);
    if (!id || !fileId) return res.status(400).json({ error: "Invalid file." });
    const lesson = await loadLesson(id);
    if (!lesson) return res.status(404).json({ error: "Lesson not found." });
    if (!canManage(lesson, req.user))
      return res.status(403).json({ error: "You can only remove files from lessons of your own courses." });

    const [[row]] = await pool.query(
      "SELECT * FROM lesson_files WHERE id = ? AND lesson_id = ? LIMIT 1",
      [fileId, id]
    );
    if (!row) return res.status(404).json({ error: "File not found." });

    await pool.query("DELETE FROM lesson_files WHERE id = ?", [fileId]);
    await removeStoredFile(row);
    res.json({ message: "Lesson file removed." });
  } catch (e) {
    next(e);
  }
});

export default router;
