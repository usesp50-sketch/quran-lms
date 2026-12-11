import { Router } from "express";
import express from "express";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { CLOUDINARY_READY, signDirectUpload } from "../cloudinary.js";
import { UPLOAD_DRIVER } from "../media.js";

const router = Router();
const UPLOAD_DIR = fileURLToPath(new URL("../../uploads/", import.meta.url));

// Local/VPS: serve uploaded files. On Vercel the filesystem is read-only,
// so neither the directory nor the static middleware is created.
if (UPLOAD_DRIVER === "local") {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  router.use(express.static(UPLOAD_DIR, { maxAge: "1h", fallthrough: true }));
}

const KINDS = {
  recording: {
    folder: "recordings",
    extension: ".mp4",
    maxBytes: 1024 * 1024 * 1024,
    contentTypes: ["video/mp4", "video/webm", "video/quicktime", "video/x-matroska", "video/ogg"],
  },
  audio: {
    folder: "audio",
    extension: ".m4a",
    maxBytes: 1024 * 1024 * 1024,
    contentTypes: ["audio/mp4", "audio/webm", "audio/mpeg", "audio/ogg", "audio/wav"],
  },
  pdf: {
    folder: "materials",
    extension: ".pdf",
    maxBytes: 50 * 1024 * 1024,
    contentTypes: ["application/pdf"],
  },
  lesson_pdf: {
    folder: "lessons/pdf",
    extension: ".pdf",
    maxBytes: 50 * 1024 * 1024,
    contentTypes: ["application/pdf"],
  },
  image: {
    folder: "lessons/images",
    extension: ".jpg",
    maxBytes: 10 * 1024 * 1024,
    contentTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"],
  },
  video: {
    folder: "lessons/videos",
    extension: ".mp4",
    maxBytes: 1024 * 1024 * 1024,
    contentTypes: ["video/mp4", "video/webm", "video/quicktime", "video/x-matroska", "video/ogg"],
  },
};

// Vercel: the browser uploads directly to the configured remote store using short-lived credentials.
router.post("/sign", requireAuth, requireRole("admin", "teacher", "student"), async (req, res) => {
  const kind = Object.hasOwn(KINDS, req.body?.kind) ? req.body.kind : "recording";
  const spec = KINDS[kind];
  try {
    if (UPLOAD_DRIVER === "vercel-blob") {
      const token = process.env.BLOB_READ_WRITE_TOKEN;
      if (!token) return res.status(503).json({ error: "Media storage is not configured on this server." });

      const safeName = String(req.body?.filename || "upload")
        .replace(/[^\w.\- ]+/g, "")
        .slice(0, 60);
      const extension = safeName.match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase() || spec.extension;
      const stem = safeName.replace(/\.[a-z0-9]+$/i, "") || "upload";
      const pathname = `quran-lms/${spec.folder}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${stem}${extension}`;

      const clientToken = await generateClientTokenFromReadWriteToken({
        token,
        pathname,
        maximumSizeInBytes: spec.maxBytes,
        allowedContentTypes: spec.contentTypes,
        validUntil: Date.now() + 60 * 60 * 1000,
      });

      return res.json({ driver: "vercel-blob", pathname, token: clientToken });
    }

    if (!CLOUDINARY_READY)
      return res.status(503).json({ error: "Media storage is not configured on this server." });
    if (!["recording", "audio"].includes(kind))
      return res.status(503).json({ error: "This upload type needs Vercel Blob or local storage." });
    res.json(signDirectUpload({ kind, filename: req.body?.filename }));
  } catch (e) {
    res.status(500).json({ error: e.message || "Could not create upload credentials." });
  }
});

export default router;
