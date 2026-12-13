import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { recordSafetyAlerts } from "../safety.js";

const router = Router();

router.use(requireAuth, requireRole("admin", "teacher", "student"));

const parseId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const cleanText = (value, max = 2000) => String(value ?? "").trim().slice(0, max);

async function classAccess(user, classId) {
  const [[cls]] = await pool.query(
    "SELECT id, teacher_id, course_id, title, status FROM classes WHERE id = ? LIMIT 1",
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

function cleanLines(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 120).map((line, index) => {
    const num = (v) => Math.min(1, Math.max(0, Number(v) || 0));
    return {
      i: Number.isInteger(line?.i) ? line.i : index,
      text: cleanText(line?.text, 400),
      x: num(line?.x),
      y: num(line?.y),
      w: num(line?.w),
      h: num(line?.h),
    };
  });
}

// Attached Quran pages for a class. The list omits the image to keep it light.
router.get("/classes/:classId/pages", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { allowed } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const [rows] = await pool.query(
      `SELECT page_no, width, height, created_at,
              JSON_LENGTH(line_boxes) AS line_count
       FROM class_pages WHERE class_id = ? ORDER BY page_no`,
      [classId]
    );
    res.json({ pages: rows });
  } catch (e) {
    next(e);
  }
});

router.get("/classes/:classId/pages/:pageNo", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    const pageNo = parseId(req.params.pageNo);
    if (!classId || !pageNo) return res.status(400).json({ error: "Invalid page." });
    const { allowed } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const [[page]] = await pool.query(
      `SELECT page_no, image_data, width, height, line_boxes, created_at
       FROM class_pages WHERE class_id = ? AND page_no = ? LIMIT 1`,
      [classId, pageNo]
    );
    if (!page) return res.status(404).json({ error: "Page not found." });
    page.lines = typeof page.line_boxes === "string" ? JSON.parse(page.line_boxes) : page.line_boxes;
    delete page.line_boxes;
    res.json({ page });
  } catch (e) {
    next(e);
  }
});

// Attach a page. The client renders the PDF page to an image and extracts the
// line boxes, so no PDF parsing is needed on the server.
router.post("/classes/:classId/pages", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { allowed, manager } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });
    if (!manager) return res.status(403).json({ error: "Only the class teacher can attach a page." });

    const pageNo = parseId(req.body?.page_no);
    if (!pageNo || pageNo > 604)
      return res.status(400).json({ error: "Enter a Quran page number between 1 and 604." });

    const image = String(req.body?.image_data || "");
    if (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(image))
      return res.status(400).json({ error: "The page image is missing or not valid." });
    if (image.length > 3.5 * 1024 * 1024)
      return res.status(400).json({ error: "The page image is too large. Try a lower quality render." });

    const width = parseId(req.body?.width);
    const height = parseId(req.body?.height);
    if (!width || !height || width > 6000 || height > 8000)
      return res.status(400).json({ error: "The page size is not valid." });

    const lines = cleanLines(req.body?.lines);
    if (!lines.length) return res.status(400).json({ error: "No text lines were found on this page." });

    await pool.query(
      `INSERT INTO class_pages (class_id, page_no, image_data, width, height, line_boxes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE image_data = VALUES(image_data), width = VALUES(width),
         height = VALUES(height), line_boxes = VALUES(line_boxes), created_by = VALUES(created_by)`,
      [classId, pageNo, image, width, height, JSON.stringify(lines), req.user.id]
    );
    res.status(201).json({ message: `Page ${pageNo} attached.`, page_no: pageNo, line_count: lines.length });
  } catch (e) {
    next(e);
  }
});

router.delete("/classes/:classId/pages/:pageNo", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    const pageNo = parseId(req.params.pageNo);
    if (!classId || !pageNo) return res.status(400).json({ error: "Invalid page." });
    const { allowed, manager } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });
    if (!manager) return res.status(403).json({ error: "Only the class teacher can remove a page." });

    await pool.query("DELETE FROM class_pages WHERE class_id = ? AND page_no = ?", [classId, pageNo]);
    res.json({ message: "Page removed." });
  } catch (e) {
    next(e);
  }
});

// Shared live recitation state. The student's device writes it; the teacher
// and admin read it without any notification to the student.
router.get("/classes/:classId/live", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { allowed } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const [[state]] = await pool.query(
      `SELECT r.class_id, r.page_no, r.line_index, r.expected_index, r.status, r.transcript,
              r.updated_at, r.updated_by, u.name AS updated_by_name
       FROM class_recitation r
       LEFT JOIN users u ON u.id = r.updated_by
       WHERE r.class_id = ? LIMIT 1`,
      [classId]
    );
    const [events] = await pool.query(
      `SELECT e.id, e.page_no, e.line_index, e.expected_index, e.heard_text, e.kind, e.created_at,
              u.name AS student_name
       FROM recitation_events e
       LEFT JOIN users u ON u.id = e.student_id
       WHERE e.class_id = ?
       ORDER BY e.id DESC LIMIT 20`,
      [classId]
    );
    res.json({ state: state || null, events });
  } catch (e) {
    next(e);
  }
});

router.post("/classes/:classId/live", async (req, res, next) => {
  try {
    const classId = parseId(req.params.classId);
    if (!classId) return res.status(400).json({ error: "Invalid class." });
    const { cls, allowed } = await classAccess(req.user, classId);
    if (!allowed) return res.status(403).json({ error: "You are not allowed to open this class." });

    const allowedStatus = ["idle", "listening", "matched", "wrong_line", "paused"];
    const status = allowedStatus.includes(req.body?.status) ? req.body.status : "listening";
    const pageNo = parseId(req.body?.page_no);
    const lineIndex = Number.isInteger(req.body?.line_index) ? req.body.line_index : null;
    const expectedIndex = Number.isInteger(req.body?.expected_index) ? req.body.expected_index : null;
    const transcript = cleanText(req.body?.transcript, 2000);
    const kind = req.body?.kind === "wrong_line" ? "wrong_line" : "matched";

    await pool.query(
      `INSERT INTO class_recitation
         (class_id, page_no, line_index, expected_index, status, transcript, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE page_no = VALUES(page_no), line_index = VALUES(line_index),
         expected_index = VALUES(expected_index), status = VALUES(status),
         transcript = VALUES(transcript), updated_by = VALUES(updated_by)`,
      [classId, pageNo, lineIndex, expectedIndex, status, transcript, req.user.id]
    );

    if (kind === "wrong_line" && pageNo && lineIndex !== null) {
      await pool.query(
        `INSERT INTO recitation_events
           (class_id, student_id, page_no, line_index, expected_index, heard_text, kind)
         VALUES (?, ?, ?, ?, ?, ?, 'wrong_line')`,
        [
          classId,
          req.user.role === "student" ? req.user.id : null,
          pageNo,
          lineIndex,
          expectedIndex,
          cleanText(req.body?.heard_text, 255),
        ]
      );
    }

    // The same microphone transcript is checked against the admin safety list,
    // but only while the class is live.
    if (req.user.role === "student" && transcript.length > 1 && cls?.status === "live") {
      await recordSafetyAlerts(pool, {
        classId,
        studentId: req.user.id,
        teacherId: cls?.teacher_id,
        text: transcript,
        language: "ar",
        source: "recitation",
      }).catch(() => {});
    }

    const [[state]] = await pool.query(
      `SELECT r.class_id, r.page_no, r.line_index, r.expected_index, r.status, r.transcript,
              r.updated_at, r.updated_by, u.name AS updated_by_name
       FROM class_recitation r
       LEFT JOIN users u ON u.id = r.updated_by
       WHERE r.class_id = ? LIMIT 1`,
      [classId]
    );
    res.status(201).json({ state });
  } catch (e) {
    next(e);
  }
});

export default router;
