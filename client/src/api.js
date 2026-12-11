import { put as putBlob } from "@vercel/blob/client";

const TOKEN_KEY = "qlms_token";
const USER_KEY = "qlms_user";
const SERVER_KEY = "qlms_server_url";

export const getToken = () => localStorage.getItem(TOKEN_KEY);

// ---------------------------------------------------------------------------
// Server address
// The web build is served by the same Express server, so a relative "/api"
// works. Native shells (Electron, Android) load the bundle from a local origin
// and therefore need an absolute academy server address, chosen at first run.
// ---------------------------------------------------------------------------

export function normalizeServerBase(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a full address, for example https://app.example.com");
  }
  if (!["http:", "https:"].includes(url.protocol))
    throw new Error("The server address must start with http:// or https://");
  return `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\/api$/, "")}`;
}

export function getServerBase() {
  const stored = localStorage.getItem(SERVER_KEY);
  if (stored !== null) return stored;
  return normalizeServerBase(import.meta.env.VITE_API_BASE || "");
}

export function setServerBase(value) {
  const base = normalizeServerBase(value);
  if (base) localStorage.setItem(SERVER_KEY, base);
  else localStorage.removeItem(SERVER_KEY);
  configPromise = null;
  return base;
}

export function clearServerBase() {
  localStorage.removeItem(SERVER_KEY);
  configPromise = null;
}

export function isNativeShell() {
  return Boolean(
    (typeof window !== "undefined" &&
      (window.qlmsDesktop?.isDesktop || window.Capacitor?.isNativePlatform?.())) ||
      import.meta.env.VITE_NATIVE_SHELL === "1"
  );
}

export function apiUrl(path) {
  return `${getServerBase()}/api${path}`;
}

export async function checkServer(value) {
  const base = normalizeServerBase(value);
  let res;
  try {
    res = await fetch(`${base}/api/health`, { headers: { accept: "application/json" } });
  } catch {
    throw new Error("Could not reach that server. Check the address and your internet connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok !== true)
    throw new Error("That address responded, but it is not a Quran Academy server.");
  return { base, data };
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function cachedUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

const NETWORK_ERROR = "Unable to connect to the server. Please check your connection.";

let configPromise = null;
export function getConfig() {
  if (!configPromise) {
    configPromise = api("/config").catch(() => ({
      upload_driver: "local",
      jitsi_domain: "meet.jit.si",
    }));
  }
  return configPromise;
}

export async function api(path, { method = "GET", body } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(NETWORK_ERROR);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export async function apiUpload(path, formData) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(apiUrl(path), { method: "POST", headers, body: formData });
  } catch {
    throw new Error(NETWORK_ERROR);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Upload failed.");
  return data;
}

// Same as apiUpload, but reports 0-100 progress (large video files).
export function apiUploadProgress(path, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl(path));

    const token = getToken();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && typeof onProgress === "function") {
        onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
      }
    };

    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      reject(new Error(data.error || "Upload failed."));
    };

    xhr.onerror = () => reject(new Error(NETWORK_ERROR));
    xhr.send(formData);
  });
}

function directCloudinaryUpload(file, kind, onProgress) {
  const name = file.name || (kind === "audio" ? "tilawat.m4a" : "recording.mp4");
  return api("/uploads/sign", { method: "POST", body: { kind, filename: name } }).then((sign) => {
    const form = new FormData();
    form.append("file", file, name);
    form.append("api_key", sign.api_key);
    form.append("timestamp", String(sign.timestamp));
    form.append("folder", sign.folder);
    form.append("public_id", sign.public_id);
    form.append("signature", sign.signature);

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", sign.upload_url);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && typeof onProgress === "function") {
          onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
        }
      };
      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = {};
        }
        if (xhr.status < 200 || xhr.status >= 300)
          return reject(new Error(data?.error?.message || "Media upload failed."));
        resolve({
          public_id: data.public_id || sign.public_id,
          file_url: data.secure_url || sign.delivery_url,
          delivery_url: sign.delivery_url,
          file_name: name,
          file_size: file.size || data.bytes || 0,
          file_ext: name.includes(".") ? name.split(".").pop().toLowerCase() : kind === "audio" ? "m4a" : "mp4",
          mime_type: file.type || (kind === "audio" ? "audio/mp4" : "video/mp4"),
        });
      };
      xhr.onerror = () => reject(new Error("Media upload failed. Please check your connection."));
      xhr.send(form);
    });
  });
}

function directBlobUpload(file, kind, onProgress) {
  const name = file.name || (kind === "audio" ? "tilawat.m4a" : "recording.mp4");
  const rawType = file.type || (kind === "audio" ? "audio/mp4" : "video/mp4");
  const contentType = rawType.split(";")[0].trim().toLowerCase();

  return api("/uploads/sign", { method: "POST", body: { kind, filename: name } }).then((sign) =>
    putBlob(sign.pathname, file, {
      access: "public",
      token: sign.token,
      contentType,
      multipart: (file.size || 0) > 4 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => {
        if (typeof onProgress === "function") onProgress(Math.min(100, Math.round(percentage)));
      },
    }).then((blob) => ({
      public_id: blob.pathname,
      file_url: blob.url,
      delivery_url: blob.url,
      file_name: name,
      file_size: file.size || blob.size || 0,
      file_ext: name.includes(".") ? name.split(".").pop().toLowerCase() : kind === "audio" ? "m4a" : "mp4",
      mime_type: contentType,
    }))
  );
}

// Uploads a class recording and creates the database record in either driver mode.
export async function uploadRecording(file, meta, onProgress) {
  const kind =
    meta?.kind === "audio" || String(file?.type || "").toLowerCase().startsWith("audio/")
      ? "audio"
      : "recording";
  const config = await getConfig();
  if (config.upload_driver === "cloudinary" || config.upload_driver === "vercel-blob") {
    const media =
      config.upload_driver === "cloudinary"
        ? await directCloudinaryUpload(file, kind, onProgress)
        : await directBlobUpload(file, kind, onProgress);
    onProgress?.(100);
    return api("/recordings/upload", {
      method: "POST",
      body: {
        ...meta,
        public_id: media.public_id,
        file_url: media.delivery_url || media.file_url,
        file_name: media.file_name,
        file_size: media.file_size,
        file_ext: media.file_ext,
        mime_type: media.mime_type,
      },
    });
  }

  const form = new FormData();
  form.append("video", file, file.name || "recording.mp4");
  for (const [key, value] of Object.entries(meta || {})) {
    if (value !== undefined && value !== null && value !== "") form.append(key, value);
  }
  return apiUploadProgress("/recordings/upload", form, onProgress);
}

// Uploads a teaching PDF for a class in either driver mode.
export async function uploadMaterial(classId, file, meta, onProgress) {
  const title = meta?.title || file.name || "Class PDF";
  const pageCount = Number(meta?.page_count) || null;
  const config = await getConfig();

  if (config.upload_driver === "vercel-blob") {
    const sign = await api("/uploads/sign", {
      method: "POST",
      body: { kind: "pdf", filename: file.name || "class.pdf" },
    });
    const blob = await putBlob(sign.pathname, file, {
      access: "public",
      token: sign.token,
      contentType: "application/pdf",
      multipart: (file.size || 0) > 4 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => {
        if (typeof onProgress === "function") onProgress(Math.min(100, Math.round(percentage)));
      },
    });
    onProgress?.(100);
    return api(`/materials/classes/${classId}`, {
      method: "POST",
      body: {
        title,
        page_count: pageCount,
        file_name: file.name || "class.pdf",
        file_url: blob.url,
        file_size: file.size || blob.size || 0,
        storage_key: blob.pathname,
      },
    });
  }

  if (config.upload_driver === "cloudinary") {
    throw new Error("PDF upload is not configured for this storage driver.");
  }

  const form = new FormData();
  form.append("file", file, file.name || "class.pdf");
  form.append("title", title);
  if (pageCount) form.append("page_count", String(pageCount));
  return apiUploadProgress(`/materials/classes/${classId}`, form, onProgress);
}

// Uploads a lesson file (PDF notes, image or video) in either driver mode.
export async function uploadLessonFile(lessonId, file, meta, onProgress) {
  const title = meta?.title || file.name || "Lesson file";
  const kind = meta?.kind || (file.type?.startsWith("image/") ? "image" : file.type?.startsWith("video/") ? "video" : "pdf");
  const config = await getConfig();

  if (config.upload_driver === "vercel-blob") {
    const sign = await api("/uploads/sign", {
      method: "POST",
      body: { kind: kind === "pdf" ? "lesson_pdf" : kind, filename: file.name || `lesson.${kind === "pdf" ? "pdf" : kind === "image" ? "jpg" : "mp4"}` },
    });
    const blob = await putBlob(sign.pathname, file, {
      access: "public",
      token: sign.token,
      contentType: file.type || undefined,
      multipart: (file.size || 0) > 4 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => {
        if (typeof onProgress === "function") onProgress(Math.min(100, Math.round(percentage)));
      },
    });
    onProgress?.(100);
    return api(`/lessons/${lessonId}/files`, {
      method: "POST",
      body: {
        kind,
        title,
        file_name: file.name || "lesson-file",
        file_url: blob.url,
        file_size: file.size || blob.size || 0,
        storage_key: blob.pathname,
        mime_type: file.type || (kind === "pdf" ? "application/pdf" : kind === "image" ? "image/jpeg" : "video/mp4"),
      },
    });
  }

  if (config.upload_driver === "cloudinary") {
    throw new Error("Lesson files need Vercel Blob or local storage.");
  }

  const form = new FormData();
  form.append("file", file, file.name || "lesson-file");
  form.append("kind", kind);
  form.append("title", title);
  return apiUploadProgress(`/lessons/${lessonId}/files`, form, onProgress);
}

// Uploads a tilawat submission in either driver mode.
export async function uploadSubmission(assignmentId, file, meta, onProgress) {
  const config = await getConfig();
  if (config.upload_driver === "cloudinary" || config.upload_driver === "vercel-blob") {
    const payload = { ...(meta || {}) };
    if (file) {
      const media =
        config.upload_driver === "cloudinary"
          ? await directCloudinaryUpload(file, "audio", onProgress)
          : await directBlobUpload(file, "audio", onProgress);
      onProgress?.(100);
      Object.assign(payload, {
        public_id: media.public_id,
        file_url: media.delivery_url || media.file_url,
        file_name: media.file_name,
        file_size: media.file_size,
        file_ext: media.file_ext,
        mime_type: media.mime_type,
      });
    }
    return api(`/assignments/${assignmentId}/submissions`, { method: "POST", body: payload });
  }

  const form = new FormData();
  if (file) form.append("audio", file, file.name || "tilawat.webm");
  for (const [key, value] of Object.entries(meta || {})) {
    if (value !== undefined && value !== null && value !== "") form.append(key, value);
  }
  return apiUpload(`/assignments/${assignmentId}/submissions`, form);
}
