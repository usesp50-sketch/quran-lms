import crypto from "node:crypto";
import { del } from "@vercel/blob";

const UPLOAD_DRIVER = process.env.UPLOAD_DRIVER;
const CLOUD = process.env.CLOUDINARY_CLOUD_NAME;
const KEY = process.env.CLOUDINARY_API_KEY;
const SECRET = process.env.CLOUDINARY_API_SECRET;

export const CLOUDINARY_READY = Boolean(CLOUD && KEY && SECRET);

function signParams(params) {
  const query = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return crypto.createHash("sha1").update(query + SECRET).digest("hex");
}

export function cloudinaryUrl(publicId, { audio = false, filename = null } = {}) {
  const transformation = audio ? "f_m4a" : "f_mp4";
  const attachment = filename ? `,fl_attachment:${encodeURIComponent(filename)}` : "";
  const ext = audio ? "m4a" : "mp4";
  return `https://res.cloudinary.com/${CLOUD}/video/upload/${transformation}${attachment}/${publicId}.${ext}`;
}

export function signDirectUpload({ kind = "recording", filename = "upload" }) {
  if (!CLOUDINARY_READY) throw new Error("Cloudinary is not configured.");
  const folder = `quran-lms/${kind === "audio" ? "audio" : "recordings"}`;
  const safeName = String(filename || "upload")
    .replace(/[^\w.\- ]+/g, "")
    .slice(0, 60);
  const publicId = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${safeName.replace(/\.[^.]+$/, "")}`;
  const timestamp = Math.floor(Date.now() / 1000);
  return {
    cloud_name: CLOUD,
    api_key: KEY,
    timestamp,
    folder,
    public_id: publicId,
    signature: signParams({ folder, public_id: publicId, timestamp }),
    upload_url: `https://api.cloudinary.com/v1_1/${CLOUD}/video/upload`,
    resource_type: "video",
    delivery_url: cloudinaryUrl(publicId, { audio: kind === "audio" }),
  };
}

export function attachmentUrl(url, filename) {
  const clean = String(url || "").split("?")[0];
  const safe = String(filename || "download").replace(/[^\w\s.-]/g, "").replace(/\s+/g, " ").slice(0, 80);
  if (/blob\.vercel-storage\.com/i.test(clean)) return `${clean}?download=1`;
  return clean.replace("/video/upload/", `/video/upload/fl_attachment:${encodeURIComponent(safe)}/`);
}

export async function destroyAsset(publicId, fileUrl = null) {
  if (UPLOAD_DRIVER === "vercel-blob") {
    const target = String(fileUrl || publicId || "").trim();
    if (!target) return;
    try {
      await del(target);
    } catch {
      // Deleting the DB record must still succeed if Blob storage is unavailable.
    }
    return;
  }
  if (!publicId || !CLOUDINARY_READY) return;
  const timestamp = Math.floor(Date.now() / 1000);
  const form = new FormData();
  form.append("public_id", publicId);
  form.append("timestamp", String(timestamp));
  form.append("api_key", KEY);
  form.append("signature", signParams({ public_id: publicId, timestamp }));
  try {
    await fetch(`https://api.cloudinary.com/v1_1/${CLOUD}/video/destroy`, { method: "POST", body: form });
  } catch {
    // Deleting the DB record must still succeed if Cloudinary is unavailable.
  }
}
