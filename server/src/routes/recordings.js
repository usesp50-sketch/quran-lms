import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import jwt from "jsonwebtoken";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { UPLOAD_DRIVER, maybeUpload, resolveMedia, isRemoteUrl } from "../media.js";
import { attachmentUrl, destroyAsset } from "../cloudinary.js";

const router = Router();

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const VIDEO_DIR = fileURLToPath(new URL("../../uploads/recordings/", import.meta.url));
if (UPLOAD_DRIVER === "local") fs.mkdirSync(VIDEO_DIR, { recursive: true });

const VIDEO_MIME = /^(video|audio)\/(webm|mp4|quicktime|x-matroska|ogg|mpeg)$/i;
const VIDEO_MAX_BYTES = 1024 * 1024 * 1024; // 1 GB

const EXT_BY_MIME = {
  "video/webm": ".webm",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/x-matroska": ".mkv",
  "video/ogg": ".ogv",
  "audio/webm": ".webm",
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/ogg": ".ogg",
};

const MIME_BY_EXT = {
  ".webm": "video/webm",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".ogv": "video/ogg",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
};

// Busboy (multer) reports text/plain when a MIME type contains an unquoted comma.
// Chrome sends "video/mp4;codecs=avc1.42E01E,mp4a.40.2" — the filename extension
// is the reliable source in that case.
function mediaInfo(file) {
  const ext = path.extname(file.originalname || "").toLowerCase().slice(0, 10);
  const parsed = String(file.mimetype || "").split(";")[0].trim().toLowerCase();
  const mimeOk = VIDEO_MIME.test(parsed);
  const mime = mimeOk ? parsed : MIME_BY_EXT[ext];
  if (!mime) return null;
  return {
    mime,
    ext: mimeOk ? EXT_BY_MIME[mime] || ext || ".webm" : ext || EXT_BY_MIME[mime] || ".webm",
  };
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, VIDEO_DIR),
  filename: (req, file, cb) => {
    const ext = file.lmsExt || mediaInfo(file)?.ext || ".webm";
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: VIDEO_MAX_BYTES },
  fileFilter: (req, file, cb) => {
    const info = mediaInfo(file);
    if (!info) return cb(new Error("Only video/audio files are allowed (mp4 / webm / mov / mkv)."));
    file.mimetype = info.mime;
    file.lmsExt = info.ext;
    cb(null, true);
  },
});

// Accepts watch / youtu.be / embed / shorts links and returns the 11-char video id.
export function youtubeId(url) {
  const m = String(url || "")
    .trim()
    .match(
      /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
    );
  return m ? m[1] : null;
}

async function loadCourse(id) {
  const [rows] = await pool.query("SELECT id, title, teacher_id FROM courses WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

const canManage = (course, user) =>
  user.role === "admin" || (user.role === "teacher" && course.teacher_id === user.id);

async function loadRecording(id) {
  const [rows] = await pool.query(
    `SELECT r.*, c.teacher_id
     FROM recordings r LEFT JOIN courses c ON c.id = r.course_id
     WHERE r.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

// Shared validation for YouTube-link and uploaded-video recordings.
async function resolveMeta(user, body) {
  const courseId = parseId(body.course_id);
  if (!courseId) return { status: 400, error: "Please select a course." };

  const course = await loadCourse(courseId);
  if (!course) return { status: 404, error: "Course not found." };
  if (!canManage(course, user))
    return { status: 403, error: "You can only add recordings for your own courses." };

  const title = String(body.title || "").trim();
  if (title.length < 3) return { status: 400, error: "Title must be at least 3 characters." };

  let classId = parseId(body.class_id);
  let lessonId = parseId(body.lesson_id);

  if (classId) {
    const [rows] = await pool.query(
      "SELECT id FROM classes WHERE id = ? AND course_id = ? LIMIT 1",
      [classId, courseId]
    );
    if (!rows.length) return { status: 400, error: "This class does not belong to the selected course." };
  } else {
    classId = null;
  }

  if (lessonId) {
    const [rows] = await pool.query(
      "SELECT id FROM lessons WHERE id = ? AND course_id = ? LIMIT 1",
      [lessonId, courseId]
    );
    if (!rows.length) return { status: 400, error: "This lesson does not belong to the selected course." };
  } else {
    lessonId = null;
  }

  const duration = Number(body.duration_min);
  const durationMin = Number.isInteger(duration) && duration > 0 ? Math.min(duration, 600) : null;

  return { courseId, classId, lessonId, title, durationMin };
}

const deleteUploadedFile = async (rec) => {
  if (!rec || rec.source !== "upload") return;
  if (rec.public_id) return destroyAsset(rec.public_id, rec.file_url);
  if (!rec.file_url || !String(rec.file_url).startsWith("/api/uploads/recordings/")) return;
  const full = path.join(VIDEO_DIR, path.basename(String(rec.file_url)));
  await fs.promises.unlink(full).catch(() => {});
};

// ---------- MP4 conversion (local driver only; Cloudinary converts on delivery) ----------
let ffmpegPathCache;
async function getFfmpegPath() {
  if (ffmpegPathCache !== undefined) return ffmpegPathCache;
  try {
    const mod = await import("ffmpeg-static");
    ffmpegPathCache = mod.default || null;
  } catch {
    ffmpegPathCache = null;
  }
  return ffmpegPathCache;
}

function runFfmpeg(bin, args, timeoutMs = 20 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args);
    let err = "";
    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // already exited
      }
      reject(new Error("ffmpeg timeout"));
    }, timeoutMs);

    proc.stderr.on("data", (d) => {
      if (err.length < 4000) err += d.toString();
    });
    proc.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      reject(new Error(`ffmpeg exit ${code}: ${err.slice(-300)}`));
    });
  });
}

async function ensureMp4(filePath, mimetype) {
  if (/mp4/i.test(mimetype || "") || /\.(mp4|m4a)$/i.test(filePath)) return null;
  if (process.env.TRANSCODE_MP4 === "0") return null;

  const bin = await getFfmpegPath();
  if (!bin) return null;

  const audioOnly = /^audio\//i.test(mimetype || "");
  const output = filePath.replace(/\.[^.]+$/, "") + (audioOnly ? ".m4a" : ".mp4");
  const codecArgs = audioOnly
    ? ["-vn", "-c:a", "aac", "-b:a", "128k"]
    : [
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "28",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
      ];

  await runFfmpeg(bin, ["-y", "-hide_banner", "-loglevel", "error", "-i", filePath, ...codecArgs, output]);
  const stat = await fs.promises.stat(output);
  if (!stat.size) throw new Error("Converted file is empty.");
  await fs.promises.unlink(filePath).catch(() => {});
  return output;
}

// Download accepts an auth header or ?token= so a plain <a download> link works.
router.get("/:id/download", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid recording." });

    const raw = (req.headers.authorization || "").startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : String(req.query.token || "");

    let user;
    try {
      user = jwt.verify(raw, JWT_SECRET);
    } catch {
      return res.status(401).json({ error: "Login required." });
    }

    const rec = await loadRecording(id);
    if (!rec) return res.status(404).json({ error: "Recording not found." });

    const course = await loadCourse(rec.course_id);
    const manager = course ? canManage(course, user) : false;

    let enrolled = false;
    if (user.role === "student") {
      const [rows] = await pool.query(
        "SELECT id FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1",
        [user.id, rec.course_id]
      );
      enrolled = rows.length > 0;
    }

    if (!manager && !enrolled)
      return res.status(403).json({ error: "This recording is not available to your account." });

    if (rec.source !== "upload" || !rec.file_url) {
      if (rec.youtube_url) return res.redirect(rec.youtube_url);
      return res.status(404).json({ error: "Video file missing." });
    }

    const base =
      String(rec.title || `recording-${id}`)
        .replace(/[^\w\s.-]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80) || `recording-${id}`;

    if (isRemoteUrl(rec.file_url)) return res.redirect(attachmentUrl(rec.file_url, base));

    const name = path.basename(rec.file_url);
    const full = path.join(VIDEO_DIR, name);
    if (!fs.existsSync(full)) return res.status(404).json({ error: "Video file missing." });

    res.download(full, `${base}${path.extname(name) || ".mp4"}`);
  } catch (e) {
    next(e);
  }
});

router.use(requireAuth);

// List recordings (role-scoped, optional filters).
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    const where = [];
    const params = [];

    if (role === "student") {
      where.push(
        "EXISTS (SELECT 1 FROM enrollments e WHERE e.course_id = r.course_id AND e.student_id = ? AND e.status = 'active')"
      );
      params.push(id);
    } else if (role === "teacher") {
      where.push("c.teacher_id = ?");
      params.push(id);
    }

    for (const [key, col] of [
      ["course_id", "r.course_id"],
      ["class_id", "r.class_id"],
      ["lesson_id", "r.lesson_id"],
    ]) {
      if (req.query[key] !== undefined && req.query[key] !== "") {
        const value = parseId(req.query[key]);
        if (!value) return res.status(400).json({ error: "Invalid filter." });
        where.push(`${col} = ?`);
        params.push(value);
      }
    }

    const [rows] = await pool.query(
      `SELECT r.id, r.title, r.youtube_url, r.source, r.file_url, r.file_size, r.mime_type,
              r.duration_min, r.created_at, r.course_id, r.class_id, r.lesson_id,
              c.title AS course_title, cl.title AS class_title, l.title AS lesson_title,
              u.name AS created_by_name
       FROM recordings r
       LEFT JOIN courses c ON c.id = r.course_id
       LEFT JOIN classes cl ON cl.id = r.class_id
       LEFT JOIN lessons l ON l.id = r.lesson_id
       LEFT JOIN users u ON u.id = r.created_by
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY r.created_at DESC
       LIMIT 300`,
      params
    );

    res.json({
      recordings: rows.map((r) => ({
        ...r,
        youtube_id: r.youtube_url ? youtubeId(r.youtube_url) : null,
        watch_url: r.file_url || r.youtube_url,
        file_ext: r.file_url ? path.extname(r.file_url).slice(1).toLowerCase() : null,
        is_audio: /^audio\//i.test(r.mime_type || ""),
      })),
    });
  } catch (e) {
    next(e);
  }
});

// Create a recording from a YouTube link.
router.post("/", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const meta = await resolveMeta(req.user, req.body);
    if (meta.error) return res.status(meta.status).json({ error: meta.error });

    if (!youtubeId(req.body.youtube_url))
      return res.status(400).json({ error: "Please enter a valid YouTube link (watch / youtu.be / shorts)." });

    const [result] = await pool.query(
      `INSERT INTO recordings (class_id, course_id, lesson_id, title, youtube_url, source, duration_min, created_by)
       VALUES (?, ?, ?, ?, ?, 'youtube', ?, ?)`,
      [
        meta.classId,
        meta.courseId,
        meta.lessonId,
        meta.title,
        String(req.body.youtube_url).trim(),
        meta.durationMin,
        req.user.id,
      ]
    );

    res.status(201).json({ id: result.insertId, message: "Recording added." });
  } catch (e) {
    next(e);
  }
});

// Create a recording from an uploaded video (class screen recording or phone/laptop video).
router.post(
  "/upload",
  requireRole("admin", "teacher"),
  maybeUpload(upload.single("video")),
  async (req, res, next) => {
    try {
      const media = resolveMedia(req, { field: "video", kind: "video" });
      if (!media) return res.status(400).json({ error: "Please select a video file." });

      const meta = await resolveMeta(req.user, req.body);
      if (meta.error) {
        if (media.source === "local") await fs.promises.unlink(media.path).catch(() => {});
        return res.status(meta.status).json({ error: meta.error });
      }

      let fileUrl = media.url;
      let finalMime = media.mime;
      let finalSize = media.size;
      let publicId = media.publicId || null;

      if (media.source === "local") {
        // webm / mov / mkv become MP4 on the server for reliable downloads.
        let finalPath = media.path;
        try {
          const converted = await ensureMp4(finalPath, finalMime);
          if (converted) {
            finalPath = converted;
            finalMime = /\.m4a$/i.test(converted) ? "audio/mp4" : "video/mp4";
            finalSize = (await fs.promises.stat(converted)).size;
          }
        } catch (e) {
          // If conversion fails, keep the original so the recording is never lost.
          console.warn("[recordings] MP4 conversion failed:", e.message);
        }
        fileUrl = `/api/uploads/recordings/${path.basename(finalPath)}`;
      }

      const [result] = await pool.query(
        `INSERT INTO recordings
           (class_id, course_id, lesson_id, title, youtube_url, source, file_url, file_size, mime_type, duration_min, created_by, public_id)
         VALUES (?, ?, ?, ?, NULL, 'upload', ?, ?, ?, ?, ?, ?)`,
        [
          meta.classId,
          meta.courseId,
          meta.lessonId,
          meta.title,
          fileUrl,
          finalSize,
          finalMime,
          meta.durationMin,
          req.user.id,
          publicId,
        ]
      );

      res.status(201).json({
        id: result.insertId,
        file_url: fileUrl,
        file_ext: media.ext || "mp4",
        message: "Recording saved as MP4.",
      });
    } catch (e) {
      const media = resolveMedia(req, { field: "video", kind: "video" });
      if (media?.source === "local") await fs.promises.unlink(media.path).catch(() => {});
      next(e);
    }
  }
);

// Single recording.
router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid recording." });

    const rec = await loadRecording(id);
    if (!rec) return res.status(404).json({ error: "Recording not found." });

    const course = await loadCourse(rec.course_id);
    const manager = course ? canManage(course, req.user) : false;

    let enrolled = false;
    if (req.user.role === "student") {
      const [rows] = await pool.query(
        "SELECT id FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1",
        [req.user.id, rec.course_id]
      );
      enrolled = rows.length > 0;
    }

    if (!manager && !enrolled)
      return res.status(403).json({ error: "This recording is not available to your account." });

    res.json({
      recording: {
        ...rec,
        youtube_id: rec.youtube_url ? youtubeId(rec.youtube_url) : null,
        watch_url: rec.file_url || rec.youtube_url,
        file_ext: rec.file_url ? path.extname(rec.file_url).slice(1).toLowerCase() : null,
        is_audio: /^audio\//i.test(rec.mime_type || ""),
      },
      canManage: manager,
    });
  } catch (e) {
    next(e);
  }
});

// Update recording (title / duration / YouTube link).
router.put("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid recording." });

    const rec = await loadRecording(id);
    if (!rec) return res.status(404).json({ error: "Recording not found." });

    const course = await loadCourse(rec.course_id);
    if (!course || !canManage(course, req.user))
      return res.status(403).json({ error: "You can only edit recordings for your own courses." });

    const title = String(req.body.title ?? rec.title).trim();
    if (title.length < 3)
      return res.status(400).json({ error: "Title must be at least 3 characters." });

    let url = rec.youtube_url;
    if (req.body.youtube_url !== undefined && req.body.youtube_url !== null && req.body.youtube_url !== "") {
      if (!youtubeId(req.body.youtube_url))
        return res.status(400).json({ error: "Please enter a valid YouTube link." });
      url = String(req.body.youtube_url).trim();
    }

    const duration =
      req.body.duration_min === undefined || req.body.duration_min === null || req.body.duration_min === ""
        ? rec.duration_min
        : Number(req.body.duration_min);
    const durationMin = Number.isInteger(duration) && duration > 0 ? Math.min(duration, 600) : null;

    await pool.query("UPDATE recordings SET title = ?, youtube_url = ?, duration_min = ? WHERE id = ?", [
      title,
      rec.source === "upload" ? rec.youtube_url : url,
      durationMin,
      id,
    ]);
    res.json({ message: "Recording updated." });
  } catch (e) {
    next(e);
  }
});

// Delete a recording (and its hosted media asset).
router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid recording." });

    const rec = await loadRecording(id);
    if (!rec) return res.status(404).json({ error: "Recording not found." });

    const course = await loadCourse(rec.course_id);
    if (!course || !canManage(course, req.user))
      return res.status(403).json({ error: "You can only delete recordings for your own courses." });

    await pool.query("DELETE FROM recordings WHERE id = ?", [id]);
    await deleteUploadedFile(rec);

    res.json({ message: "Recording deleted." });
  } catch (e) {
    next(e);
  }
});

export default router;
