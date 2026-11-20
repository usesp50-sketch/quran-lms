import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const parseJson = (value, fallback) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
};

async function loadCourse(id) {
  const [rows] = await pool.query("SELECT id, title, teacher_id FROM courses WHERE id = ? LIMIT 1", [id]);
  return rows[0] || null;
}

async function loadQuiz(id) {
  const [rows] = await pool.query(
    `SELECT q.*, c.title AS course_title, c.teacher_id
     FROM quizzes q JOIN courses c ON c.id = q.course_id
     WHERE q.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

const canManage = (quiz, user) =>
  user.role === "admin" || (user.role === "teacher" && quiz.teacher_id === user.id);

async function isEnrolled(studentId, courseId) {
  const [rows] = await pool.query(
    "SELECT id FROM enrollments WHERE student_id = ? AND course_id = ? AND status = 'active' LIMIT 1",
    [studentId, courseId]
  );
  return rows.length > 0;
}

async function loadAttempt(quizId, studentId) {
  const [rows] = await pool.query(
    "SELECT * FROM quiz_attempts WHERE quiz_id = ? AND student_id = ? ORDER BY id DESC LIMIT 1",
    [quizId, studentId]
  );
  return rows[0] || null;
}

function cleanOptions(options) {
  if (!Array.isArray(options)) return null;
  const list = options.map((o) => String(o ?? "").trim());
  if (list.length < 2 || list.length > 6) return null;
  if (list.some((o) => o.length === 0 || o.length > 300)) return null;
  return list;
}

// list quizzes (role scoped)
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    let sql;
    const params = [];

    if (role === "student") {
      sql = `SELECT q.id, q.title, q.description, q.time_limit_min, q.passing_score,
                    q.is_published, q.course_id, q.created_at,
                    c.title AS course_title,
                    (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS questions_count,
                    a.id AS attempt_id, a.score, a.submitted_at
             FROM quizzes q
             JOIN courses c ON c.id = q.course_id
             JOIN enrollments e ON e.course_id = q.course_id AND e.student_id = ? AND e.status = 'active'
             LEFT JOIN quiz_attempts a ON a.quiz_id = q.id AND a.student_id = ?
             WHERE q.is_published = 1
             ORDER BY q.created_at DESC
             LIMIT 200`;
      params.push(id, id);
    } else if (role === "teacher") {
      sql = `SELECT q.id, q.title, q.description, q.time_limit_min, q.passing_score,
                    q.is_published, q.course_id, q.created_at,
                    c.title AS course_title,
                    (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS questions_count,
                    (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.submitted_at IS NOT NULL) AS attempts_count
             FROM quizzes q
             JOIN courses c ON c.id = q.course_id
             WHERE c.teacher_id = ?
             ORDER BY q.created_at DESC
             LIMIT 200`;
      params.push(id);
    } else {
      sql = `SELECT q.id, q.title, q.description, q.time_limit_min, q.passing_score,
                    q.is_published, q.course_id, q.created_at,
                    c.title AS course_title,
                    (SELECT COUNT(*) FROM quiz_questions qq WHERE qq.quiz_id = q.id) AS questions_count,
                    (SELECT COUNT(*) FROM quiz_attempts a WHERE a.quiz_id = q.id AND a.submitted_at IS NOT NULL) AS attempts_count
             FROM quizzes q
             JOIN courses c ON c.id = q.course_id
             ORDER BY q.created_at DESC
             LIMIT 200`;
    }

    const [rows] = await pool.query(sql, params);
    res.json({ quizzes: rows });
  } catch (e) {
    next(e);
  }
});

// create quiz
router.post("/", requireRole("admin", "teacher"), async (req, res, next) => {
  try {
    const courseId = parseId(req.body.course_id);
    if (!courseId) return res.status(400).json({ error: "Please select a course." });

    const course = await loadCourse(courseId);
    if (!course) return res.status(404).json({ error: "Course not found." });
    if (req.user.role === "teacher" && course.teacher_id !== req.user.id)
      return res.status(403).json({ error: "You can only create quizzes for your own courses." });

    const title = String(req.body.title || "").trim();
    if (title.length < 3)
      return res.status(400).json({ error: "Quiz title must be at least 3 characters." });

    const timeLimit = Number(req.body.time_limit_min ?? 0);
    if (!Number.isInteger(timeLimit) || timeLimit < 0 || timeLimit > 180)
      return res.status(400).json({ error: "Time limit must be between 0 and 180 minutes." });

    const passing = Number(req.body.passing_score ?? 50);
    if (!Number.isInteger(passing) || passing < 0 || passing > 100)
      return res.status(400).json({ error: "Passing score must be between 0 and 100." });

    const [result] = await pool.query(
      `INSERT INTO quizzes (course_id, title, description, time_limit_min, passing_score, is_published)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        courseId,
        title,
        String(req.body.description || "").trim() || null,
        timeLimit,
        passing,
        req.body.is_published ? 1 : 0,
      ]
    );

    res.status(201).json({ id: result.insertId, message: "Quiz created." });
  } catch (e) {
    next(e);
  }
});

// quiz detail
router.get("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid quiz." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });

    const manager = canManage(quiz, req.user);
    const enrolled = req.user.role === "student" ? await isEnrolled(req.user.id, quiz.course_id) : false;

    if (!manager && !enrolled)
      return res.status(403).json({ error: "This quiz is not available to your account." });

    const ownAttempt = req.user.role === "student" ? await loadAttempt(id, req.user.id) : null;

    const [questions] = await pool.query(
      "SELECT id, question, options, correct_index, marks FROM quiz_questions WHERE quiz_id = ? ORDER BY id",
      [id]
    );

    const revealAnswers = manager || Boolean(ownAttempt);

    const safeQuestions = questions.map((q) => {
      const base = {
        id: q.id,
        question: q.question,
        options: parseJson(q.options, []),
        marks: q.marks,
      };
      return revealAnswers ? { ...base, correct_index: q.correct_index } : base;
    });

    let attempt = null;
    if (ownAttempt) {
      attempt = {
        ...ownAttempt,
        answers: parseJson(ownAttempt.answers, {}),
      };
    }

    const payload = {
      quiz: {
        id: quiz.id,
        course_id: quiz.course_id,
        course_title: quiz.course_title,
        title: quiz.title,
        description: quiz.description,
        time_limit_min: quiz.time_limit_min,
        passing_score: quiz.passing_score,
        is_published: quiz.is_published,
        created_at: quiz.created_at,
      },
      questions: safeQuestions,
      canManage: manager,
      attempt,
    };

    if (manager) {
      const [attempts] = await pool.query(
        `SELECT a.id, a.student_id, u.name, u.email, a.score, a.started_at, a.submitted_at
         FROM quiz_attempts a JOIN users u ON u.id = a.student_id
         WHERE a.quiz_id = ? AND a.submitted_at IS NOT NULL
         ORDER BY a.score DESC, u.name`,
        [id]
      );
      payload.attempts = attempts;
    }

    res.json(payload);
  } catch (e) {
    next(e);
  }
});

// update quiz
router.put("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid quiz." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });
    if (!canManage(quiz, req.user))
      return res.status(403).json({ error: "You can only edit your own quizzes." });

    const title = String(req.body.title ?? quiz.title).trim();
    if (title.length < 3)
      return res.status(400).json({ error: "Quiz title must be at least 3 characters." });

    const timeLimit =
      req.body.time_limit_min === undefined ? quiz.time_limit_min : Number(req.body.time_limit_min);
    if (!Number.isInteger(timeLimit) || timeLimit < 0 || timeLimit > 180)
      return res.status(400).json({ error: "Time limit must be between 0 and 180 minutes." });

    const passing =
      req.body.passing_score === undefined ? quiz.passing_score : Number(req.body.passing_score);
    if (!Number.isInteger(passing) || passing < 0 || passing > 100)
      return res.status(400).json({ error: "Passing score must be between 0 and 100." });

    const published =
      req.body.is_published === undefined ? quiz.is_published : req.body.is_published ? 1 : 0;

    await pool.query(
      `UPDATE quizzes SET title = ?, description = ?, time_limit_min = ?, passing_score = ?, is_published = ?
       WHERE id = ?`,
      [
        title,
        req.body.description === undefined
          ? quiz.description
          : String(req.body.description || "").trim() || null,
        timeLimit,
        passing,
        published,
        id,
      ]
    );

    res.json({ message: "Quiz updated." });
  } catch (e) {
    next(e);
  }
});

// delete quiz
router.delete("/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid quiz." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });
    if (!canManage(quiz, req.user))
      return res.status(403).json({ error: "You can only delete your own quizzes." });

    await pool.query("DELETE FROM quizzes WHERE id = ?", [id]);
    res.json({ message: "Quiz deleted." });
  } catch (e) {
    next(e);
  }
});

// add question
router.post("/:id/questions", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid quiz." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });
    if (!canManage(quiz, req.user)) return res.status(403).json({ error: "Not allowed." });

    const question = String(req.body.question || "").trim();
    if (question.length < 3)
      return res.status(400).json({ error: "Question must be at least 3 characters." });

    const options = cleanOptions(req.body.options);
    if (!options) return res.status(400).json({ error: "Provide 2 to 6 options (no empty options)." });

    const correctIndex = Number(req.body.correct_index);
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length)
      return res.status(400).json({ error: "Please select the correct option." });

    const marks = Number(req.body.marks ?? 1);
    if (!Number.isInteger(marks) || marks < 1 || marks > 10)
      return res.status(400).json({ error: "Marks must be between 1 and 10." });

    const [result] = await pool.query(
      "INSERT INTO quiz_questions (quiz_id, question, options, correct_index, marks) VALUES (?, ?, ?, ?, ?)",
      [id, question, JSON.stringify(options), correctIndex, marks]
    );

    res.status(201).json({ id: result.insertId, message: "Question added." });
  } catch (e) {
    next(e);
  }
});

// update question
router.put("/:id/questions/:qid", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const qid = parseId(req.params.qid);
    if (!id || !qid) return res.status(400).json({ error: "Invalid request." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });
    if (!canManage(quiz, req.user)) return res.status(403).json({ error: "Not allowed." });

    const [rows] = await pool.query(
      "SELECT * FROM quiz_questions WHERE id = ? AND quiz_id = ? LIMIT 1",
      [qid, id]
    );
    const existing = rows[0];
    if (!existing) return res.status(404).json({ error: "Question not found." });

    const question = String(req.body.question ?? existing.question).trim();
    if (question.length < 3)
      return res.status(400).json({ error: "Question must be at least 3 characters." });

    const options =
      req.body.options === undefined ? parseJson(existing.options, []) : cleanOptions(req.body.options);
    if (!options) return res.status(400).json({ error: "Provide 2 to 6 options (no empty options)." });

    const correctIndex =
      req.body.correct_index === undefined ? existing.correct_index : Number(req.body.correct_index);
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length)
      return res.status(400).json({ error: "Please select the correct option." });

    const marks = req.body.marks === undefined ? existing.marks : Number(req.body.marks);
    if (!Number.isInteger(marks) || marks < 1 || marks > 10)
      return res.status(400).json({ error: "Marks must be between 1 and 10." });

    await pool.query(
      "UPDATE quiz_questions SET question = ?, options = ?, correct_index = ?, marks = ? WHERE id = ?",
      [question, JSON.stringify(options), correctIndex, marks, qid]
    );

    res.json({ message: "Question updated." });
  } catch (e) {
    next(e);
  }
});

// delete question
router.delete("/:id/questions/:qid", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    const qid = parseId(req.params.qid);
    if (!id || !qid) return res.status(400).json({ error: "Invalid request." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });
    if (!canManage(quiz, req.user)) return res.status(403).json({ error: "Not allowed." });

    const [result] = await pool.query("DELETE FROM quiz_questions WHERE id = ? AND quiz_id = ?", [qid, id]);
    if (result.affectedRows === 0) return res.status(404).json({ error: "Question not found." });

    res.json({ message: "Question deleted." });
  } catch (e) {
    next(e);
  }
});

// student submits attempt -> auto grade
router.post("/:id/attempt", requireRole("student"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid quiz." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });
    if (!quiz.is_published)
      return res.status(400).json({ error: "This quiz is not published yet." });

    if (!(await isEnrolled(req.user.id, quiz.course_id)))
      return res.status(403).json({ error: "You are not enrolled in this course." });

    const existing = await loadAttempt(id, req.user.id);
    if (existing) return res.status(409).json({ error: "You have already attempted this quiz." });

    const [questions] = await pool.query(
      "SELECT id, correct_index, marks, options FROM quiz_questions WHERE quiz_id = ? ORDER BY id",
      [id]
    );
    if (questions.length === 0)
      return res.status(400).json({ error: "This quiz has no questions." });

    const answers = req.body.answers;
    if (!answers || typeof answers !== "object" || Array.isArray(answers))
      return res.status(400).json({ error: "Answers object bhejein (question id -> option index)." });

    let obtained = 0;
    let total = 0;
    const results = [];
    const stored = {};

    for (const q of questions) {
      const optionCount = parseJson(q.options, []).length;
      const raw = answers[q.id];
      const chosen =
        raw === null || raw === undefined || raw === "" ? null : Number(raw);

      if (chosen !== null && (!Number.isInteger(chosen) || chosen < 0 || chosen >= optionCount))
        return res.status(400).json({ error: "Invalid option selected." });

      const correct = chosen !== null && chosen === q.correct_index;
      const earned = correct ? q.marks : 0;
      obtained += earned;
      total += q.marks;
      stored[q.id] = chosen;
      results.push({
        question_id: q.id,
        chosen,
        correct_index: q.correct_index,
        correct,
        marks: q.marks,
        earned,
      });
    }

    const percentage = total > 0 ? Math.round((obtained / total) * 10000) / 100 : 0;
    const passed = percentage >= quiz.passing_score;

    const [result] = await pool.query(
      `INSERT INTO quiz_attempts (quiz_id, student_id, score, answers, started_at, submitted_at)
       VALUES (?, ?, ?, ?, NOW(), NOW())`,
      [id, req.user.id, percentage, JSON.stringify(stored)]
    );

    res.status(201).json({
      attempt_id: result.insertId,
      score: percentage,
      obtained,
      total,
      passed,
      results,
      message: passed ? "Congratulations! You passed." : "Keep practicing to pass next time.",
    });
  } catch (e) {
    if (e?.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ error: "You have already attempted this quiz." });
    }
    next(e);
  }
});

// teacher report
router.get("/:id/attempts", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid quiz." });

    const quiz = await loadQuiz(id);
    if (!quiz) return res.status(404).json({ error: "Quiz not found." });
    if (!canManage(quiz, req.user)) return res.status(403).json({ error: "Not allowed." });

    const [students] = await pool.query(
      `SELECT u.id AS student_id, u.name, u.email,
              a.id AS attempt_id, a.score, a.submitted_at
       FROM enrollments e
       JOIN users u ON u.id = e.student_id
       LEFT JOIN quiz_attempts a ON a.quiz_id = ? AND a.student_id = u.id AND a.submitted_at IS NOT NULL
       WHERE e.course_id = ? AND e.status = 'active'
       ORDER BY a.score DESC, u.name`,
      [id, quiz.course_id]
    );

    res.json({
      passing_score: quiz.passing_score,
      attempts: students.map((s) => ({
        ...s,
        passed: s.score === null ? null : Number(s.score) >= quiz.passing_score,
      })),
    });
  } catch (e) {
    next(e);
  }
});

export default router;
