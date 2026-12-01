import path from "node:path";

export const UPLOAD_DRIVER = ["cloudinary", "vercel-blob"].includes(process.env.UPLOAD_DRIVER)
  ? process.env.UPLOAD_DRIVER
  : "local";

// On Vercel the filesystem is read-only. Multer and local directories must never be touched.
export function maybeUpload(middleware) {
  return (req, res, next) => {
    if (UPLOAD_DRIVER !== "local") return next();
    middleware(req, res, (err) => (err ? next(err) : next()));
  };
}

export function makeLocalDir(url) {
  return new URL(url, import.meta.url);
}

/**
 * Normalise an incoming upload from either driver into one shape:
 * { source, url, name, mime, size, ext, path? }
 */
export function resolveMedia(req, { field = "video", kind = "video" } = {}) {
  if (UPLOAD_DRIVER !== "local") {
    const publicId = String(req.body?.public_id || "").trim();
    const url = String(req.body?.file_url || "").trim();
    if (!publicId && !url) return null;
    const ext = String(req.body?.file_ext || "").replace(/^\./, "").toLowerCase();
    return {
      source: UPLOAD_DRIVER,
      publicId,
      url,
      name: String(req.body?.file_name || "upload"),
      mime: String(req.body?.mime_type || (kind === "audio" ? "audio/mp4" : "video/mp4")),
      size: Number(req.body?.file_size || 0),
      ext: ext || (kind === "audio" ? "m4a" : "mp4"),
    };
  }

  const file = req.file;
  if (!file) return null;
  const ext = (file.lmsExt || path.extname(file.originalname || "")).replace(/^\./, "").toLowerCase();
  return {
    source: "local",
    path: file.path,
    name: file.filename,
    mime: file.mimetype,
    size: file.size,
    ext: ext || "webm",
  };
}

export const isRemoteUrl = (value) => /^https?:\/\//i.test(String(value || ""));
