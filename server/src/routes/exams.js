import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const normalizeDate = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

const TYPES = ["written", "viva", "tilawat"];

export function gradeFor(percentage) {
  if (percentage >= 90) return "A+";
  if (percentage >= 80) return "A";
  if (percentage >= 70) return "B";
  if (percentage >= 60) return "C";
  if (percentage >= 50) return "D";
  return "F";
}

async function loadCourse(id) {
  const [rows] = await pool.query("SELECT id, title, teacher_id FROM courses WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

async function loadExam(id) {
  const [rows] = await pool.query(
    `SELECT e.*, c.title AS course_title, c.teacher_id
     FROM exams e JOIN courses c ON c.id = e.course_id
     WHERE e.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const canManage = (exam, user) =>
  user.role === "admin" || (user.role === "teacher" && exam.teacher_id === user.id);

async function isEnrolled(studentId, courseId) {
  const [rows] = await pool.query(
    "SELECT id FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1",
    [studentId, courseId]
  );
  return rows.length > 0;
}

// list exams (role scoped)
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    let sql;
    const params = [];

    if (role === "student") {
      sql = `SELECT e.id, e.title, e.exam_date, e.total_marks, e.type,
                    e.course_id, c.title AS course_title,
                    r.marks, r.grade, r.remarks, r.graded_at
             FROM exams e
             JOIN courses c ON c.id = e.course_id
             JOIN enrollments en ON en.course_id = e.course_id AND en.student_id = ? AND en.status = 'active'
             LEFT JOIN exam_results r ON r.exam_id = e.id AND r.student_id = ?
             ORDER BY e.exam_date IS NULL, e.exam_date DESC, e.created_at DESC
             LIMIT 200`;
      params.push(id, id);
    } else if (role === "teacher") {
      sql = `SELECT e.id, e.title, e.exam_date, e.total_marks, e.type,
                    e.course_id, c.title AS course_title,
                    (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id) AS results_count,
                    (SELECT COUNT(*) FROM enrollments en WHERE en.course_id = e.course_id AND en.status = 'active') AS students_count
             FROM exams e
             JOIN courses c ON c.id = e.course_id
             WHERE c.teacher_id = ?
             ORDER BY e.exam_date IS NULL, e.exam_date DESC, e.created_at DESC
             LIMIT 200`;
      params.push(id);
    } else {
      sql = `SELECT e.id, e.title, e.exam_date, e.total_marks, e.type,
                    e.course_id, c.title AS course_title,
                    (SELECT COUNT(*) FROM exam_results r WHERE r.exam_id = e.id) AS results_count,
                    (SELECT COUNT(*) FROM enrollments en WHERE en.course_id = e.course_id AND en.status = 'active') AS students_count
             FROM exams e
             JOIN courses c ON c.id = e.course_id
             ORDER BY e.created_at DESC
             LIMIT 200`;
    }

    const [rows] = await pool.query(sql, params);
    res.json({ exams: rows });
  } catch (e) {
    next(e);
  }
});

// create exam
router.post("/", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const courseId = parseId(req.body.course_id);
    if (!courseId) return res.status(400).json({ error: "Please select a course." });

    const course = await loadCourse(courseId);
    if (!course) return res.status(404).json({ error: "Course not found." });
    if (req.user.role === "teacher" && course.teacher_id !== req.user.id)
      return res.status(403).json({ error: "You can only create exams for your own courses." });

    const title = String(req.body.title || "").trim();
    if (title.length < 3)
      return res.status(400).json({ error: "Exam title must be at least 3 characters." });

    const totalMarks = Number(req.body.total_marks ?? 100);
    if (!Number.isInteger(totalMarks) || totalMarks < 1 || totalMarks > 1000)
      return res.status(400).json({ error: "Total marks must be between 1 and 1000." });

    const type = TYPES.includes(req.body.type) ? req.body.type : "written";

    if (req.body.exam_date !== undefined && req.body.exam_date !== null && req.body.exam_date !== "") {
      if (!normalizeDate(req.body.exam_date))
        return res.status(400).json({ error: "Enter the exam date in YYYY-MM-DD format." });
    }

    const [result] = await pool.query(
      "INSERT INTO exams (course_id, title, exam_date, total_marks, type) VALUES (?, ?, ?, ?, ?)",
      [courseId, title, normalizeDate(req.body.exam_date), totalMarks, type]
    );

    res.status(201).json({ id: result.insertId, message: "Exam created." });
  } catch (e) {
    next(e);
  }
});

// exam detail with result sheet
router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exam." });

    const exam = await loadExam(id);
    if (!exam) return res.status(404).json({ error: "Exam not found." });

    const manager = canManage(exam, req.user);
    const enrolled = req.user.role === "student" ? await isEnrolled(req.user.id, exam.course_id) : false;

    if (!manager && !enrolled)
      return res.status(403).json({ error: "This exam is not available to your account." });

    let results = null;
    let result = null;

    if (manager) {
      const [rows] = await pool.query(
        `SELECT u.id AS student_id, u.name, u.email,
                r.marks, r.grade, r.remarks, r.graded_at
         FROM enrollments en
         JOIN users u ON u.id = en.student_id
         LEFT JOIN exam_results r ON r.exam_id = ? AND r.student_id = u.id
         WHERE en.course_id = ? AND en.status = 'active'
         ORDER BY r.marks IS NULL, r.marks DESC, u.name`,
        [id, exam.course_id]
      );
      results = rows;
    } else {
      const [rows] = await pool.query(
        "SELECT marks, grade, remarks, graded_at FROM exam_results WHERE exam_id = ? AND student_id = ? LIMIT 1",
        [id, req.user.id]
      );
      result = rows[0] || null;
    }

    res.json({
      exam: {
        id: exam.id,
        course_id: exam.course_id,
        course_title: exam.course_title,
        title: exam.title,
        exam_date: exam.exam_date,
        total_marks: exam.total_marks,
        type: exam.type,
        created_at: exam.created_at,
      },
      canManage: manager,
      results,
      result,
    });
  } catch (e) {
    next(e);
  }
});

// update exam
router.put("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exam." });

    const exam = await loadExam(id);
    if (!exam) return res.status(404).json({ error: "Exam not found." });
    if (!canManage(exam, req.user))
      return res.status(403).json({ error: "You can only edit your own exams." });

    const title = String(req.body.title ?? exam.title).trim();
    if (title.length < 3)
      return res.status(400).json({ error: "Exam title must be at least 3 characters." });

    const totalMarks =
      req.body.total_marks === undefined ? exam.total_marks : Number(req.body.total_marks);
    if (!Number.isInteger(totalMarks) || totalMarks < 1 || totalMarks > 1000)
      return res.status(400).json({ error: "Total marks must be between 1 and 1000." });

    const type = TYPES.includes(req.body.type) ? req.body.type : exam.type;

    let examDate = exam.exam_date;
    if (req.body.exam_date !== undefined) {
      if (req.body.exam_date !== null && req.body.exam_date !== "" && !normalizeDate(req.body.exam_date))
        return res.status(400).json({ error: "Enter the exam date in YYYY-MM-DD format." });
      examDate = normalizeDate(req.body.exam_date);
    }

    await pool.query(
      "UPDATE exams SET title = ?, exam_date = ?, total_marks = ?, type = ? WHERE id = ?",
      [title, examDate, totalMarks, type, id]
    );

    res.json({ message: "Exam updated." });
  } catch (e) {
    next(e);
  }
});

// delete exam
router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid exam." });

    const exam = await loadExam(id);
    if (!exam) return res.status(404).json({ error: "Exam not found." });
    if (!canManage(exam, req.user))
      return res.status(403).json({ error: "You can only delete your own exams." });

    await pool.query("DELETE FROM exams WHERE id = ?", [id]);
    res.json({ message: "Exam deleted." });
  } catch (e) {
    next(e);
  }
});

// save / update one student's result
router.patch("/:id/results/:studentId", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const studentId = parseId(req.params.studentId);
    if (!id || !studentId) return res.status(400).json({ error: "Invalid request." });

    const exam = await loadExam(id);
    if (!exam) return res.status(404).json({ error: "Exam not found." });
    if (!canManage(exam, req.user)) return res.status(403).json({ error: "Not allowed." });

    if (!(await isEnrolled(studentId, exam.course_id)))
      return res.status(400).json({ error: "This student is not enrolled in the course." });

    const marks = Number(req.body.marks);
    if (!Number.isFinite(marks) || marks < 0 || marks > exam.total_marks)
      return res.status(400).json({ error: `Enter marks between 0 and ${exam.total_marks}.` });

    const percentage = Math.round((marks / exam.total_marks) * 10000) / 100;
    const grade = String(req.body.grade || "").trim().slice(0, 5) || gradeFor(percentage);

    await pool.query(
      `INSERT INTO exam_results (exam_id, student_id, marks, grade, remarks, graded_by, graded_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE marks = VALUES(marks), grade = VALUES(grade),
                               remarks = VALUES(remarks), graded_by = VALUES(graded_by),
                               graded_at = NOW()`,
      [
        id,
        studentId,
        marks,
        grade,
        String(req.body.remarks || "").trim() || null,
        req.user.id,
      ]
    );

    res.json({ message: "Result saved.", grade, percentage });
  } catch (e) {
    next(e);
  }
});

export default router;
