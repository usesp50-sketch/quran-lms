import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import authRoutes from "./routes/auth.js";
import adminRoutes from "./routes/admin.js";
import dashboardRoutes from "./routes/dashboard.js";
import courseRoutes from "./routes/courses.js";
import lessonRoutes from "./routes/lessons.js";
import enrollmentRoutes from "./routes/enrollments.js";
import classRoutes from "./routes/classes.js";
import classAssignmentRoutes from "./routes/class-assignments.js";
import recordingRoutes from "./routes/recordings.js";
import quizRoutes from "./routes/quizzes.js";
import assignmentRoutes from "./routes/assignments.js";
import examRoutes from "./routes/exams.js";
import teacherRoutes from "./routes/teachers.js";
import chatRoutes from "./routes/chat.js";
import recitationRoutes from "./routes/recitation.js";
import materialRoutes from "./routes/materials.js";
import uploadRoutes from "./routes/uploads.js";
import homeworkRoutes from "./routes/homework.js";
import safetyRoutes from "./routes/safety.js";
import { pool } from "./db.js";
import { UPLOAD_DRIVER } from "./media.js";
import { JITSI_DOMAIN, JITSI_ORIGINS, warnAboutFallback } from "./lib/jitsi.js";

const app = express();
warnAboutFallback();

const jitsiList = JITSI_ORIGINS.map((o) => `"${o}"`).join(" ");
const PERMISSIONS_POLICY = [
  `camera=(self ${jitsiList})`,
  `microphone=(self ${jitsiList})`,
  `display-capture=(self ${jitsiList})`,
  `fullscreen=(self ${jitsiList})`,
].join(", ");

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  // Jitsi runs on a separate origin; camera/microphone/screen capture must be allowed for it.
  res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
  next();
});

const allowedOrigin =
  process.env.CLIENT_ORIGIN ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:5173");

// The React bundle also runs inside the Electron and Android shells, whose
// origins are not http(s) websites. Allow those known local origins in addition
// to the configured website origin.
const allowedOrigins = new Set([
  allowedOrigin,
  "http://localhost:5173",
  "http://localhost:5055",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5055",
  "app://local",
  "https://localhost",
  "capacitor://localhost",
]);

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin/non-browser requests (curl, health checks) send no Origin.
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: false,
  })
);
app.use(express.json({ limit: "4mb" }));

app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, db: "connected" });
  } catch {
    res.status(500).json({ ok: false, db: "error" });
  }
});

app.get("/api/config", (req, res) => {
  res.json({
    jitsi_domain: JITSI_DOMAIN,
    upload_driver: UPLOAD_DRIVER,
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/lessons", lessonRoutes);
app.use("/api/enrollments", enrollmentRoutes);
app.use("/api/classes", classRoutes);
app.use("/api/class-assignments", classAssignmentRoutes);
app.use("/api/recordings", recordingRoutes);
app.use("/api/quizzes", quizRoutes);
app.use("/api/assignments", assignmentRoutes);
app.use("/api/exams", examRoutes);
app.use("/api/teachers", teacherRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/recitation", recitationRoutes);
app.use("/api/materials", materialRoutes);
app.use("/api/homework", homeworkRoutes);
app.use("/api/safety", safetyRoutes);
app.use("/api/uploads", uploadRoutes);

// Unknown API route -> JSON 404 (never the SPA shell).
app.use("/api", (req, res) => res.status(404).json({ error: "Route not found." }));

// Local/VPS production: serve the built React app from the same origin.
// On Vercel, static files are served by Vercel itself, never by the function.
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.VERCEL_URL);
const SERVE_CLIENT =
  !IS_VERCEL &&
  (process.env.SERVE_CLIENT === "1" ||
    (process.env.SERVE_CLIENT !== "0" && process.env.NODE_ENV === "production"));
if (SERVE_CLIENT) {
  const CLIENT_DIR = fileURLToPath(new URL("../../client/dist/", import.meta.url));
  const indexHtml = path.join(CLIENT_DIR, "index.html");
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(CLIENT_DIR, { index: false, maxAge: "1h" }));
    app.get("*", (req, res) => res.sendFile(indexHtml));
    console.log("[web] serving client from", CLIENT_DIR);
  } else {
    console.warn("[web] client/dist not found — run `npm run build` in client/ first.");
  }
}

app.use((req, res) => res.status(404).json({ error: "Route not found." }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.name === "MulterError") {
    const isVideo = err.field === "video";
    const isAudio = err.field === "audio";
    const msg =
      err.code === "LIMIT_FILE_SIZE"
        ? isVideo
          ? "Video must be smaller than 1 GB."
          : isAudio
            ? "Audio file must be smaller than 25 MB."
            : "File must be smaller than 1 GB."
        : "Upload failed.";
    return res.status(400).json({ error: msg });
  }
  if (err?.message && /(audio|video|media) files? (are )?allowed/i.test(err.message))
    return res.status(400).json({ error: err.message });
  if (err?.message && /PDF, image or video/i.test(err.message))
    return res.status(400).json({ error: err.message });
  if (err?.message && /PDF files? (are )?allowed/i.test(err.message))
    return res.status(400).json({ error: err.message });
  console.error("[api error]", err);
  res.status(500).json({ error: "Server error. Please try again." });
});

export default app;
