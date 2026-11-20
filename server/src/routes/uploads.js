import { Router } from "express";
import express from "express";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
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

// Vercel: the browser uploads directly to Cloudinary using these short-lived signed parameters.
router.post("/sign", requireAuth, requireRole("admin", "teacher", "student"), (req, res) => {
  if (!CLOUDINARY_READY)
    return res.status(503).json({ error: "Media storage is not configured on this server." });
  try {
    const kind = req.body?.kind === "audio" ? "audio" : "recording";
    res.json(signDirectUpload({ kind, filename: req.body?.filename }));
  } catch (e) {
    res.status(500).json({ error: e.message || "Could not create upload credentials." });
  }
});

export default router;
