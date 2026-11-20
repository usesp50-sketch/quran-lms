import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const { id, role } = req.user;

    const count = async (sql, params = []) => {
      const [r] = await pool.query(sql, params);
      return Number(r[0]?.c ?? 0);
    };

    if (role === "admin") {
      const [students, teachers, pendingUsers, upcoming] = await Promise.all([
        count("SELECT COUNT(*) c FROM users WHERE role = 'student' AND status = 'active'"),
        count("SELECT COUNT(*) c FROM users WHERE role = 'teacher' AND status = 'active'"),
        count("SELECT COUNT(*) c FROM users WHERE status = 'pending'"),
        count("SELECT COUNT(*) c FROM classes WHERE status = 'scheduled' AND scheduled_at >= NOW()"),
      ]);
      const [courses] = await pool.query("SELECT COUNT(*) c FROM courses WHERE is_active = 1");
      const [upcomingList] = await pool.query(
        `SELECT cl.id, cl.title, cl.scheduled_at, cl.duration_min, cl.room_name, cl.type,
                c.title AS course_title, u.name AS teacher_name
         FROM classes cl
         LEFT JOIN courses c ON c.id = cl.course_id
         LEFT JOIN users u ON u.id = cl.teacher_id
         WHERE cl.status = 'scheduled' AND cl.scheduled_at >= NOW()
         ORDER BY cl.scheduled_at ASC LIMIT 5`
      );
      return res.json({
        role,
        stats: {
          courses: Number(courses[0].c),
          students,
          teachers,
          pendingUsers,
          upcomingClasses: upcoming,
        },
        upcoming: upcomingList,
      });
    }

    if (role === "teacher") {
      const [myCourses, myStudents, todayClasses] = await Promise.all([
        count("SELECT COUNT(*) c FROM courses WHERE teacher_id = ?", [id]),
        count(
          "SELECT COUNT(DISTINCT e.student_id) c FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ? AND e.status = 'active'",
          [id]
        ),
        count(
          "SELECT COUNT(*) c FROM classes WHERE teacher_id = ? AND DATE(scheduled_at) = CURDATE() AND status IN ('scheduled','live')",
          [id]
        ),
      ]);
      const [upcoming] = await pool.query(
        `SELECT cl.id, cl.title, cl.scheduled_at, cl.duration_min, cl.room_name, cl.type, c.title AS course_title
         FROM classes cl LEFT JOIN courses c ON c.id = cl.course_id
         WHERE cl.teacher_id = ? AND cl.status = 'scheduled' AND cl.scheduled_at >= NOW()
         ORDER BY cl.scheduled_at ASC LIMIT 5`,
        [id]
      );
      return res.json({
        role,
        stats: { myCourses, myStudents, todayClasses },
        upcoming,
      });
    }

    // student
    const [myCourses, pendingAssignments, todayClasses] = await Promise.all([
      count("SELECT COUNT(*) c FROM enrollments WHERE student_id = ? AND status = 'active'", [id]),
      count(
        `SELECT COUNT(*) c FROM assignments a
         JOIN enrollments e ON e.course_id = a.course_id AND e.student_id = ? AND e.status = 'active'
         LEFT JOIN submissions s ON s.assignment_id = a.id AND s.student_id = ?
         WHERE s.id IS NULL`,
        [id, id]
      ),
      count(
        `SELECT COUNT(*) c FROM classes cl
         JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
         WHERE DATE(cl.scheduled_at) = CURDATE() AND cl.status IN ('scheduled','live')`,
        [id]
      ),
    ]);
    const [upcoming] = await pool.query(
      `SELECT cl.id, cl.title, cl.scheduled_at, cl.duration_min, cl.room_name, cl.type,
              c.title AS course_title, u.name AS teacher_name
       FROM classes cl
       LEFT JOIN courses c ON c.id = cl.course_id
       LEFT JOIN users u ON u.id = cl.teacher_id
       JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
       WHERE cl.status = 'scheduled' AND cl.scheduled_at >= NOW()
       ORDER BY cl.scheduled_at ASC LIMIT 5`,
      [id]
    );
    res.json({
      role,
      stats: { myCourses, pendingAssignments, todayClasses },
      upcoming,
    });
  } catch (e) {
    next(e);
  }
});

export default router;
