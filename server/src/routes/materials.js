import { Router } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";
import { del } from "@vercel/blob";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { UPLOAD_DRIVER, maybeUpload, isRemoteUrl } from "../media.js";

const router = Router();

const parseId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const PDF_MAX_BYTES = 50 * 1024 * 1024; // 50 MB

const MATERIAL_DIR = fileURLToPath(new URL("../../uploads/materials/", import.meta.url));
if (UPLOAD_DRIVER === "local") fs.mkdirSync(MATERIAL_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, MATERIAL_DIR),
  filename: (req, file, cb) =>
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.pdf`),
});

const upload = multer({
  storage,
  limits: { fileSize: PDF_MAX_BYTES },
  fileFilter: (req, file, cb) => {
    const name = String(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").split(";")[0].trim().toLowerCase();
    const looksPdf = mime === "application/pdf" || name.endsWith(".pdf");
    if (!looksPdf) return cb(new Error("Only PDF files are allowed."));
    file.mimetype = "application/pdf";
    cb(null, true);
  },
});

router.use(requireAuth, requireRole("admin", "teacher", "student"));

async function classAccess(user, classId) {
  const [[cls]] = await pool.query(
    "SELECT id, teacher_id, course_id, title FROM classes WHERE id = ? LIMIT 1",
    [classId]
  );
  if (!cls) return { cls: null, allowed: false, manager: false };
  if (user.role === "admin") return { cls, allowed: true, manager: true };
  if (user.role === "teacher") {
    const manager = cls.teacher_id === user.id;
    return { cls, allowed: manager, manager };
  }
  const [[enrolled]] = await pool.query(
    `SELECT 1 FROM enrollments
     WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1`,
    [user.id, cls.course_id]
  );
  return { cls, allowed: Boolean(enrolled), manager: false };
}

const cleanTitle = (value) => String(value ?? "").trim().slice(0, 160);
const cleanPage = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 5000) : null;
};

async function loadMaterial(id) {
  const [[row]] = await pool.query(
    `SELECT m.*, u.name AS created_by_name
     FROM class_materials m
     LEFT JOIN users u ON u.id = m.created_by
     WHERE m.id = ? LIMIT 1`,
    [id]
  );
  return row || null;
}

function materialJson(row) {
  return {
    id: row.id,
    class_id: row.class_id,
    title: row.title,
    file_name: row.file_name,
    file_url: row.file_url,
    mime_type: row.mime_type,
    file_size: row.file_size,
    page_count: row.page_count,
    created_at: row.created_at,
    created_by_name: row.created_by_name,
  };
}

async function removeStoredFile(row) {
  if (!row) return;
  if (isRemoteUrl(row.file_url)) {
    if (UPLOAD_DRIVER === "vercel-blob" && process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        await del(row.file_url, { token: process.env.BLOB_READ_WRITE_TOKEN });
      } catch {
        // An orphaned blob is better than a failed delete request.
      }
    }
    return;
  }
  if (String(row.file_url).startsWith("/api/uploads/materials/")) {
    const full = path.join(MATERIAL_DIR, path.basename(String(row.file_url)));
    await fs.promises.unlink(full).catch(() => {});
  }
}

// List the PDFs attached to a class.
router.get("/classes/:classId", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { allowed } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const [rows] = await pool.query(
      `SELECT m.*, u.name AS created_by_name
       FROM class_materials m
       LEFT JOIN users u ON u.id = m.created_by
       WHERE m.class_id = ?
       ORDER BY m.id DESC
       LIMIT 50`,
      [classId]
    );
    res.json({ materials: rows.map(materialJson) });
  } catch (e) {
    next(e);
  }
});

// Attach a PDF. Remote drivers upload directly from the browser; local uses multipart.
router.post(
  "/classes/:classId",
  maybeUpload(upload.single("file")),
  async (req, res, next) => {
    const classId = parseId(req.params.classId);
    try {
      if (!classId) return res.status(400).json({ error: "Invalid class." });
      const { allowed, manager } = await classAccess(req.user, classId);
      if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });
      if (!manager) return res.status(403).json({ error: "Only the class teacher can upload a PDF." });

      const title = cleanTitle(req.body?.title) || "Class PDF";
      if (title.length < 2) return res.status(400).json({ error: "Enter a title for this PDF." });

      const pageCount = cleanPage(req.body?.page_count);
      let fileName = "";
      let fileUrl = "";
      let fileSize = 0;
      let storageKey = null;

      if (UPLOAD_DRIVER === "local") {
        const file = req.file;
        if (!file) return res.status(400).json({ error: "Choose a PDF file." });
        fileName = file.originalname || "class.pdf";
        fileUrl = `/api/uploads/materials/${file.filename}`;
        fileSize = file.size;
        storageKey = file.filename;
      } else {
        fileUrl = String(req.body?.file_url || "").trim();
        fileName = String(req.body?.file_name || "class.pdf").trim().slice(0, 255);
        fileSize = Number(req.body?.file_size || 0);
        storageKey = String(req.body?.storage_key || req.body?.public_id || "").trim().slice(0, 255);
        if (!isRemoteUrl(fileUrl))
          return res.status(400).json({ error: "The PDF upload was not completed. Try again." });
        if (!/^https:\/\//i.test(fileUrl))
          return res.status(400).json({ error: "The PDF must be uploaded over HTTPS." });
        if (fileSize > PDF_MAX_BYTES)
          return res.status(400).json({ error: "The PDF must be smaller than 50 MB." });
      }

      const [result] = await pool.query(
        `INSERT INTO class_materials
           (class_id, title, file_name, file_url, mime_type, file_size, storage_key, page_count, created_by)
         VALUES (?, ?, ?, ?, 'application/pdf', ?, ?, ?, ?)`,
        [classId, title, fileName, fileUrl, fileSize, storageKey, pageCount, req.user.id]
      );

      const created = await loadMaterial(result.insertId);
      res.status(201).json({ message: "PDF attached.", material: materialJson(created) });
    } catch (e) {
      if (req.file?.path && UPLOAD_DRIVER === "local") await fs.promises.unlink(req.file.path).catch(() => {});
      next(e);
    }
  }
);

// Shared page state so students follow the teacher's page.
router.get("/classes/:classId/live", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { allowed } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const [[state]] = await pool.query(
      `SELECT s.class_id, s.material_id, s.page_no, s.updated_at, s.updated_by,
              u.name AS updated_by_name, m.title AS material_title, m.page_count
       FROM class_material_state s
       LEFT JOIN users u ON u.id = s.updated_by
       LEFT JOIN class_materials m ON m.id = s.material_id
       WHERE s.class_id = ? LIMIT 1`,
      [classId]
    );
    res.json({ state: state || null });
  } catch (e) {
    next(e);
  }
});

router.post("/classes/:classId/live", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { allowed, manager } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });
    if (!manager) return res.status(403).json({ error: "Only the class teacher can change the shared page." });

    const pageNo = cleanPage(req.body?.page_no) || 1;
    const materialId = parseId(req.body?.material_id);

    if (materialId) {
      const [[owned]] = await pool.query(
        "SELECT id FROM class_materials WHERE id = ? AND class_id = ? LIMIT 1",
        [materialId, classId]
      );
      if (!owned) return res.status(400).json({ error: "This PDF does not belong to the class." });
    }

    await pool.query(
      `INSERT INTO class_material_state (class_id, material_id, page_no, updated_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE material_id = VALUES(material_id), page_no = VALUES(page_no),
         updated_by = VALUES(updated_by)`,
      [classId, materialId, pageNo, req.user.id]
    );

    const [[state]] = await pool.query(
      `SELECT s.class_id, s.material_id, s.page_no, s.updated_at, s.updated_by,
              u.name AS updated_by_name, m.title AS material_title, m.page_count
       FROM class_material_state s
       LEFT JOIN users u ON u.id = s.updated_by
       LEFT JOIN class_materials m ON m.id = s.material_id
       WHERE s.class_id = ? LIMIT 1`,
      [classId]
    );
    res.status(201).json({ state });
  } catch (e) {
    next(e);
  }
});

// ---------- Teacher marks drawn on a PDF page (also shown in homework) ----------
const cleanUnit = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
};

function cleanMarks(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 200).map((mark) => {
    const type = mark?.type === "pen" ? "pen" : "highlight";
    const color = /^#[0-9a-f]{3,8}$/i.test(String(mark?.color || "")) ? mark.color : "#d9a441";
    if (type === "pen") {
      const points = Array.isArray(mark?.points)
        ? mark.points.slice(0, 500).map((p) => ({ x: cleanUnit(p?.x), y: cleanUnit(p?.y) }))
        : [];
      return { type, color, points };
    }
    return {
      type: "highlight",
      color,
      x: cleanUnit(mark?.x),
      y: cleanUnit(mark?.y),
      w: cleanUnit(mark?.w) || 0.05,
      h: cleanUnit(mark?.h) || 0.03,
    };
  });
}

router.get("/:id/marks", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid PDF." });
    const material = await loadMaterial(id);
    if (!material) return res.status(404).json({ error: "PDF not found." });
    const { allowed } = await classAccess(req.user, material.class_id);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const [rows] = await pool.query(
      `SELECT page_no, marks, updated_at FROM class_material_marks
       WHERE material_id = ? ORDER BY page_no`,
      [id]
    );
    res.json({
      pages: rows.map((r) => ({
        page_no: r.page_no,
        marks: typeof r.marks === "string" ? JSON.parse(r.marks) : r.marks,
        updated_at: r.updated_at,
      })),
    });
  } catch (e) {
    next(e);
  }
});

router.put("/:id/marks", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const pageNo = cleanPage(req.body?.page_no);
    if (!id || !pageNo) return res.status(400).json({ error: "Invalid page." });
    const material = await loadMaterial(id);
    if (!material) return res.status(404).json({ error: "PDF not found." });
    const { allowed, manager } = await classAccess(req.user, material.class_id);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });
    if (!manager) return res.status(403).json({ error: "Only the class teacher can mark the PDF." });

    const marks = cleanMarks(req.body?.marks);
    if (!marks.length) {
      await pool.query("DELETE FROM class_material_marks WHERE material_id = ? AND page_no = ?", [
        id,
        pageNo,
      ]);
      return res.json({ message: "Marks cleared.", page_no: pageNo, marks: [] });
    }

    await pool.query(
      `INSERT INTO class_material_marks (material_id, page_no, marks, updated_by)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE marks = VALUES(marks), updated_by = VALUES(updated_by)`,
      [id, pageNo, JSON.stringify(marks), req.user.id]
    );
    res.json({ message: "Marks saved.", page_no: pageNo, marks });
  } catch (e) {
    next(e);
  }
});

router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid PDF." });
    const material = await loadMaterial(id);
    if (!material) return res.status(404).json({ error: "PDF not found." });

    const { allowed, manager } = await classAccess(req.user, material.class_id);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });
    if (!manager) return res.status(403).json({ error: "Only the class teacher can remove a PDF." });

    await pool.query("DELETE FROM class_materials WHERE id = ?", [id]);
    await removeStoredFile(material);
    res.json({ message: "PDF removed." });
  } catch (e) {
    next(e);
  }
});

export default router;
