import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { buildStreak, dayKey } from "../lib/streak.js";

const router = Router();
router.use(requireAuth, requireRole("teacher", "admin"));

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function studentDayKeys(studentId, teacherId = null) {
  const params = [studentId];
  let scope = "";
  if (teacherId) {
    scope = " AND cl.teacher_id = ?";
    params.push(teacherId);
  }
  const [rows] = await pool.query(
    `SELECT DATE(cl.scheduled_at) AS d
     FROM classes cl
     JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
     WHERE cl.status = 'ended' AND (cl.student_id IS NULL OR cl.student_id = ?)${scope}
     GROUP BY DATE(cl.scheduled_at)
     ORDER BY d DESC
     LIMIT 400`,
    [studentId, studentId, ...params.slice(1)]
  );
  return rows.map((r) => dayKey(r.d));
}

async function teacherCanSeeStudent(teacherId, studentId) {
  const [rows] = await pool.query(
    `SELECT 1
     FROM enrollments e
     JOIN courses c ON c.id = e.course_id
     WHERE e.student_id = ? AND e.status = 'active' AND c.teacher_id = ?
     LIMIT 1`,
    [studentId, teacherId]
  );
  return rows.length > 0;
}

// GET /api/teachers/students - only the students assigned to this teacher.
router.get("/students", async (req, res, next) => {
  try {
    const isAdmin = req.user.role === "admin";
    const teacherId = req.user.id;

    const listSql = isAdmin
      ? `SELECT u.id, u.name, u.email, u.phone, u.status, u.created_at,
                COUNT(DISTINCT e.course_id) AS course_count,
                GROUP_CONCAT(DISTINCT e.course_id) AS course_ids,
                GROUP_CONCAT(DISTINCT c.title ORDER BY c.title SEPARATOR ' · ') AS courses
         FROM users u
         JOIN enrollments e ON e.student_id = u.id AND e.status = 'active'
         JOIN courses c ON c.id = e.course_id
         WHERE u.role = 'student' AND u.status = 'active'
         GROUP BY u.id, u.name, u.email, u.phone, u.status, u.created_at
         ORDER BY u.name`
      : `SELECT u.id, u.name, u.email, u.phone, u.status, u.created_at,
                COUNT(DISTINCT e.course_id) AS course_count,
                GROUP_CONCAT(DISTINCT e.course_id) AS course_ids,
                GROUP_CONCAT(DISTINCT c.title ORDER BY c.title SEPARATOR ' · ') AS courses
         FROM users u
         JOIN enrollments e ON e.student_id = u.id AND e.status = 'active'
         JOIN courses c ON c.id = e.course_id
         WHERE u.role = 'student' AND u.status = 'active' AND c.teacher_id = ?
         GROUP BY u.id, u.name, u.email, u.phone, u.status, u.created_at
         ORDER BY u.name`;

    const [students] = await pool.query(listSql, isAdmin ? [] : [teacherId]);
    if (!students.length) return res.json({ students: [] });

    const scopeSql = isAdmin ? "" : " AND c.teacher_id = ?";
    const scopeParams = isAdmin ? [] : [teacherId];

    const [pendingHomework] = await pool.query(
      `SELECT e.student_id, COUNT(DISTINCT a.id) AS pending
       FROM assignments a
       JOIN courses c ON c.id = a.course_id
       JOIN enrollments e ON e.course_id = a.course_id AND e.status = 'active'
       LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = e.student_id
       WHERE s.id IS NULL${scopeSql}
       GROUP BY e.student_id`,
      scopeParams
    );

    const [completed] = await pool.query(
      `SELECT e.student_id, COUNT(DISTINCT cl.id) AS done
       FROM classes cl
       JOIN courses c ON c.id = cl.course_id
       JOIN enrollments e ON e.course_id = cl.course_id AND e.status = 'active'
       WHERE cl.status = 'ended' AND (cl.student_id IS NULL OR cl.student_id = e.student_id)${scopeSql}
       GROUP BY e.student_id`,
      scopeParams
    );

    const [dayRows] = await pool.query(
      `SELECT e.student_id, DATE(cl.scheduled_at) AS d
       FROM classes cl
       JOIN courses c ON c.id = cl.course_id
       JOIN enrollments e ON e.course_id = cl.course_id AND e.status = 'active'
       WHERE cl.status = 'ended' AND (cl.student_id IS NULL OR cl.student_id = e.student_id)${scopeSql}
       GROUP BY e.student_id, DATE(cl.scheduled_at)
       ORDER BY d DESC`,
      scopeParams
    );

    const pendingMap = new Map(pendingHomework.map((r) => [r.student_id, Number(r.pending)]));
    const doneMap = new Map(completed.map((r) => [r.student_id, Number(r.done)]));
    const daysMap = new Map();
    for (const row of dayRows) {
      const key = row.student_id;
      if (!daysMap.has(key)) daysMap.set(key, []);
      daysMap.get(key).push(dayKey(row.d));
    }

    res.json({
      students: students.map((s) => {
        const streak = buildStreak(daysMap.get(s.id) || []);
        return {
          ...s,
          course_count: Number(s.course_count),
          pending_homework: pendingMap.get(s.id) || 0,
          completed_classes: doneMap.get(s.id) || 0,
          streak: streak.current,
          streak_days: streak.days,
        };
      }),
    });
  } catch (e) {
    next(e);
  }
});

// GET /api/teachers/students/:id - full profile page for one student.
router.get("/students/:id", async (req, res, next) => {
  try {
    const studentId = parseId(req.params.id);
    if (!studentId) return res.status(400).json({ error: "Invalid student." });

    if (req.user.role === "teacher" && !(await teacherCanSeeStudent(req.user.id, studentId))) {
      return res.status(403).json({ error: "This student is not assigned to you." });
    }

    const [userRows] = await pool.query(
      "SELECT id, name, email, phone, role, status, created_at FROM users WHERE id = ? AND role = 'student' LIMIT 1",
      [studentId]
    );
    const student = userRows[0];
    if (!student) return res.status(404).json({ error: "Student not found." });

    const isAdmin = req.user.role === "admin";
    const teacherId = req.user.id;
    const scope = isAdmin ? "" : " AND c.teacher_id = ?";
    const scopeParams = isAdmin ? [] : [teacherId];

    const [courses] = await pool.query(
      `SELECT c.id, c.title, c.level, c.description, u.name AS teacher_name,
              e.status AS enrollment_status, e.created_at AS enrolled_at
       FROM enrollments e
       JOIN courses c ON c.id = e.course_id
       LEFT JOIN users u ON u.id = c.teacher_id
       WHERE e.student_id = ?${scope}
       ORDER BY c.title`,
      [studentId, ...scopeParams]
    );

    const [classes] = await pool.query(
      `SELECT cl.id, cl.title, cl.scheduled_at, cl.duration_min, cl.status, cl.type,
              c.title AS course_title, u.name AS teacher_name, a.status AS attendance_status
       FROM classes cl
       JOIN courses c ON c.id = cl.course_id
       LEFT JOIN users u ON u.id = cl.teacher_id
       JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
       LEFT JOIN attendance a ON a.class_id = cl.id AND a.student_id = ?
       WHERE cl.status <> 'cancelled' AND (cl.student_id IS NULL OR cl.student_id = ?)${scope}
       ORDER BY cl.scheduled_at DESC
       LIMIT 30`,
      [studentId, studentId, studentId, ...scopeParams]
    );

    const [assignments] = await pool.query(
      `SELECT a.id, a.title, a.description, a.due_date, c.title AS course_title,
              s.id AS submission_id, s.marks, s.feedback, s.submitted_at
       FROM assignments a
       JOIN courses c ON c.id = a.course_id
       JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = ? AND e.status = 'active'
       LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
       WHERE 1 = 1${scope}
       ORDER BY a.due_date IS NULL, a.due_date DESC, a.id DESC
       LIMIT 50`,
      [studentId, studentId, ...scopeParams]
    );

    const [exams] = await pool.query(
      `SELECT ex.id, ex.title, ex.exam_date, ex.total_marks, ex.type, c.title AS course_title,
              r.marks, r.grade, r.remarks
       FROM exams ex
       JOIN courses c ON c.id = ex.course_id
       JOIN enrollments e ON e.course_id = ex.course_id AND e.student_id = ? AND e.status = 'active'
       LEFT JOIN exam_results r ON r.exam_id = ex.id AND r.student_id = ?
       WHERE 1 = 1${scope}
       ORDER BY ex.exam_date DESC, ex.id DESC
       LIMIT 50`,
      [studentId, studentId, ...scopeParams]
    );

    const [[attendanceRow]] = await pool.query(
      `SELECT COUNT(*) AS total,
              SUM(a.status = 'present') AS present,
              SUM(a.status = 'late') AS late,
              SUM(a.status = 'absent') AS absent
       FROM classes cl
       JOIN courses c ON c.id = cl.course_id
       JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
       LEFT JOIN attendance a ON a.class_id = cl.id AND a.student_id = ?
       WHERE cl.status = 'ended' AND (cl.student_id IS NULL OR cl.student_id = ?)${scope}`,
      [studentId, studentId, studentId, ...scopeParams]
    );

    const dayKeys = await studentDayKeys(studentId, isAdmin ? null : teacherId);

    res.json({
      student,
      courses,
      classes,
      assignments,
      exams,
      streak: buildStreak(dayKeys, 14),
      attendance: {
        total: Number(attendanceRow?.total || 0),
        present: Number(attendanceRow?.present || 0),
        late: Number(attendanceRow?.late || 0),
        absent: Number(attendanceRow?.absent || 0),
      },
      pendingHomework: assignments.filter((a) => !a.submission_id).length,
    });
  } catch (e) {
    next(e);
  }
});

export default router;
