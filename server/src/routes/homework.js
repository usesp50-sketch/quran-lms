import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const parseId = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const cleanText = (value, max = 2000) => String(value ?? "").trim().slice(0, max);

const toSqlDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 19).replace("T", " ");
};

async function loadClass(classId) {
  const [[cls]] = await pool.query(
    `SELECT c.id, c.teacher_id, c.course_id, c.title, c.student_id, c.scheduled_at,
            co.title AS course_title, u.name AS teacher_name
     FROM classes c
     LEFT JOIN courses co ON co.id = c.course_id
     LEFT JOIN users u ON u.id = c.teacher_id
     WHERE c.id = ? LIMIT 1`,
    [classId]
  );
  return cls || null;
}

const isClassManager = (cls, user) =>
  user.role === "admin" || (user.role === "teacher" && cls.teacher_id === user.id);

async function enrolledStudents(cls) {
  const [rows] = await pool.query(
    `SELECT u.id, u.name, u.email
     FROM enrollments e
     JOIN users u ON u.id = e.student_id
     WHERE e.course_id = ? AND e.status = 'active'
       AND (? IS NULL OR u.id = ?)
     ORDER BY u.name`,
    [cls.course_id, cls.student_id, cls.student_id]
  );
  return rows;
}

const homeworkJson = (row) => ({
  id: row.id,
  class_id: row.class_id,
  course_id: row.course_id,
  material_id: row.material_id,
  title: row.title,
  instructions: row.instructions,
  pages: row.pages,
  due_at: row.due_at,
  created_at: row.created_at,
  class_title: row.class_title,
  course_title: row.course_title,
  teacher_name: row.teacher_name,
  material_title: row.material_title,
  material_url: row.material_url,
  material_pages: row.material_pages,
  student_status: row.student_status ?? null,
  marks: row.marks ?? null,
  feedback: row.feedback ?? null,
  submitted_at: row.submitted_at ?? null,
  assigned_count: Number(row.assigned_count || 0),
  submitted_count: Number(row.submitted_count || 0),
});

const SELECT_HOMEWORK = `
  SELECT h.*, c.title AS class_title, co.title AS course_title, t.name AS teacher_name,
         m.title AS material_title, m.file_url AS material_url, m.page_count AS material_pages
  FROM homework h
  LEFT JOIN classes c ON c.id = h.class_id
  LEFT JOIN courses co ON co.id = h.course_id
  LEFT JOIN users t ON t.id = h.teacher_id
  LEFT JOIN class_materials m ON m.id = h.material_id
`;

// List homework for the signed-in account.
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    let sql;
    const params = [];

    if (role === "student") {
      sql = `${SELECT_HOMEWORK}
             JOIN homework_students hs ON hs.homework_id = h.id AND hs.student_id = ?
             ORDER BY h.id DESC LIMIT 100`;
      params.push(id);
    } else if (role === "teacher") {
      sql = `${SELECT_HOMEWORK}
             WHERE h.teacher_id = ?
             ORDER BY h.id DESC LIMIT 100`;
      params.push(id);
    } else {
      sql = `${SELECT_HOMEWORK} ORDER BY h.id DESC LIMIT 100`;
    }

    const [rows] = await pool.query(sql, params);
    const list = [];
    for (const row of rows) {
      const item = homeworkJson(row);
      if (role === "student") {
        const [[own]] = await pool.query(
          "SELECT status, marks, feedback, submitted_at FROM homework_students WHERE homework_id = ? AND student_id = ? LIMIT 1",
          [row.id, id]
        );
        item.student_status = own?.status || null;
        item.marks = own?.marks ?? null;
        item.feedback = own?.feedback ?? null;
        item.submitted_at = own?.submitted_at ?? null;
      } else {
        const [[counts]] = await pool.query(
          `SELECT COUNT(*) AS assigned_count,
                  SUM(status IN ('submitted','reviewed')) AS submitted_count
           FROM homework_students WHERE homework_id = ?`,
          [row.id]
        );
        item.assigned_count = counts?.assigned_count || 0;
        item.submitted_count = counts?.submitted_count || 0;
      }
      list.push(item);
    }
    res.json({ homework: list });
  } catch (e) {
    next(e);
  }
});

// Teacher/admin assigns PDF homework to students of the class.
router.post("/", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const classId = parseId(req.body?.class_id);
    if (!classId) return res.status(400).json({ error: "Choose the class for this homework." });
    const cls = await loadClass(classId);
    if (!cls) return res.status(404).json({ error: "Class not found." });
    if (!isClassManager(cls, req.user))
      return res.status(403).json({ error: "You can only assign homework in your own class." });

    const materialId = parseId(req.body?.material_id);
    let material = null;
    if (materialId) {
      const [[row]] = await pool.query(
        "SELECT id, title FROM class_materials WHERE id = ? AND class_id = ? LIMIT 1",
        [materialId, classId]
      );
      if (!row) return res.status(400).json({ error: "This PDF does not belong to the class." });
      material = row;
    }

    const title = cleanText(req.body?.title, 160);
    if (title.length < 3) return res.status(400).json({ error: "Homework title must be at least 3 characters." });
    const instructions = cleanText(req.body?.instructions, 2000) || null;
    const pages = cleanText(req.body?.pages, 120) || null;
    const dueAt = toSqlDate(req.body?.due_at);
    if (req.body?.due_at && !dueAt) return res.status(400).json({ error: "The due date is not valid." });

    const eligible = await enrolledStudents(cls);
    const allowedIds = new Set(eligible.map((s) => s.id));
    let studentIds = Array.isArray(req.body?.student_ids)
      ? req.body.student_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    studentIds = [...new Set(studentIds)];
    if (!studentIds.length) studentIds = [...allowedIds];
    if (!studentIds.length) return res.status(400).json({ error: "This class has no enrolled students." });
    if (studentIds.some((sid) => !allowedIds.has(sid)))
      return res.status(400).json({ error: "One of the selected students is not in this class." });

    const [result] = await pool.query(
      `INSERT INTO homework (class_id, course_id, material_id, teacher_id, title, instructions, pages, due_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [classId, cls.course_id, materialId, req.user.id, title, instructions, pages, dueAt]
    );
    const homeworkId = result.insertId;

    for (const studentId of studentIds) {
      await pool.query(
        "INSERT INTO homework_students (homework_id, student_id) VALUES (?, ?)",
        [homeworkId, studentId]
      );
    }

    const [[created]] = await pool.query(`${SELECT_HOMEWORK} WHERE h.id = ? LIMIT 1`, [homeworkId]);
    res.status(201).json({
      message: `Homework assigned to ${studentIds.length} student${studentIds.length === 1 ? "" : "s"}.`,
      homework: homeworkJson(created),
    });
  } catch (e) {
    next(e);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid homework." });
    const [[row]] = await pool.query(`${SELECT_HOMEWORK} WHERE h.id = ? LIMIT 1`, [id]);
    if (!row) return res.status(404).json({ error: "Homework not found." });

    const cls = await loadClass(row.class_id);
    const manager = cls && isClassManager(cls, req.user);
    let own = null;

    if (req.user.role === "student") {
      const [[mine]] = await pool.query(
        `SELECT status, marks, feedback, submitted_at, reviewed_at
         FROM homework_students WHERE homework_id = ? AND student_id = ? LIMIT 1`,
        [id, req.user.id]
      );
      if (!mine) return res.status(403).json({ error: "This homework is not assigned to you." });
      own = mine;
    } else if (!manager && req.user.role !== "admin") {
      return res.status(403).json({ error: "This homework is not available to your account." });
    }

    let students = [];
    if (manager || req.user.role === "admin") {
      const [rows] = await pool.query(
        `SELECT hs.student_id, hs.status, hs.marks, hs.feedback, hs.submitted_at, hs.reviewed_at,
                u.name, u.email
         FROM homework_students hs
         JOIN users u ON u.id = hs.student_id
         WHERE hs.homework_id = ?
         ORDER BY u.name`,
        [id]
      );
      students = rows;
    }

    res.json({ homework: homeworkJson(row), submission: own, students });
  } catch (e) {
    next(e);
  }
});

// Student marks the homework as done.
router.post("/:id/submit", requireRole("student"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid homework." });
    const [[row]] = await pool.query(
      "SELECT status FROM homework_students WHERE homework_id = ? AND student_id = ? LIMIT 1",
      [id, req.user.id]
    );
    if (!row) return res.status(403).json({ error: "This homework is not assigned to you." });
    if (row.status === "reviewed")
      return res.status(400).json({ error: "Your teacher has already reviewed this homework." });

    await pool.query(
      `UPDATE homework_students
       SET status = 'submitted', submitted_at = NOW()
       WHERE homework_id = ? AND student_id = ?`,
      [id, req.user.id]
    );
    res.json({ message: "Homework marked as submitted." });
  } catch (e) {
    next(e);
  }
});

// Teacher records marks and feedback.
router.patch("/:id/students/:studentId", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const studentId = parseId(req.params.studentId);
    if (!id || !studentId) return res.status(400).json({ error: "Invalid request." });

    const [[hw]] = await pool.query("SELECT class_id FROM homework WHERE id = ? LIMIT 1", [id]);
    if (!hw) return res.status(404).json({ error: "Homework not found." });
    const cls = await loadClass(hw.class_id);
    if (!cls || !isClassManager(cls, req.user))
      return res.status(403).json({ error: "You can only grade your own class homework." });

    const marksRaw = req.body?.marks;
    const marks =
      marksRaw === "" || marksRaw === null || marksRaw === undefined ? null : Number(marksRaw);
    if (marks !== null && (!Number.isFinite(marks) || marks < 0 || marks > 100))
      return res.status(400).json({ error: "Marks must be between 0 and 100." });
    const feedback = cleanText(req.body?.feedback, 2000) || null;

    const [result] = await pool.query(
      `UPDATE homework_students
       SET status = 'reviewed', marks = ?, feedback = ?, reviewed_at = NOW()
       WHERE homework_id = ? AND student_id = ?`,
      [marks === null ? null : Math.round(marks), feedback, id, studentId]
    );
    if (!result.affectedRows) return res.status(404).json({ error: "Student not found in this homework." });
    res.json({ message: "Homework reviewed." });
  } catch (e) {
    next(e);
  }
});

router.delete("/:id", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid homework." });
    const [[hw]] = await pool.query("SELECT class_id FROM homework WHERE id = ? LIMIT 1", [id]);
    if (!hw) return res.status(404).json({ error: "Homework not found." });
    const cls = await loadClass(hw.class_id);
    if (!cls || !isClassManager(cls, req.user))
      return res.status(403).json({ error: "You can only delete your own class homework." });
    await pool.query("DELETE FROM homework WHERE id = ?", [id]);
    res.json({ message: "Homework deleted." });
  } catch (e) {
    next(e);
  }
});

export default router;
