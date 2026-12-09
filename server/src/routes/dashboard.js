import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { buildStreak, dayKey } from "../lib/streak.js";
import { tickClassSchedule } from "../lib/class-schedule.js";

const router = Router();

const count = async (sql, params = []) => {
  const [r] = await pool.query(sql, params);
  return Number(r[0]?.c ?? 0);
};

const UPCOMING_SELECT = `SELECT cl.id, cl.title, cl.scheduled_at, cl.duration_min, cl.room_name, cl.type, cl.status,
       cl.course_id, cl.assignment_id, cl.student_id, c.title AS course_title, u.name AS teacher_name
FROM classes cl
LEFT JOIN courses c ON c.id = cl.course_id
LEFT JOIN users u ON u.id = cl.teacher_id`;

// Upcoming = starts in the next 24h, or is live right now (and not closed).
const UPCOMING_WHERE = `cl.status IN ('scheduled','live')
  AND cl.scheduled_at <= DATE_ADD(NOW(), INTERVAL 24 HOUR)
  AND DATE_ADD(cl.scheduled_at, INTERVAL cl.duration_min MINUTE) >= DATE_SUB(NOW(), INTERVAL 10 MINUTE)`;

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const { id, role } = req.user;
    await tickClassSchedule();

    if (role === "admin") {
      const [students, teachers, pendingUsers, courses, activeNow] = await Promise.all([
        count("SELECT COUNT(*) c FROM users WHERE role = 'student' AND status = 'active'"),
        count("SELECT COUNT(*) c FROM users WHERE role = 'teacher' AND status = 'active'"),
        count("SELECT COUNT(*) c FROM users WHERE status = 'pending'"),
        count("SELECT COUNT(*) c FROM courses WHERE is_active = 1"),
        count("SELECT COUNT(*) c FROM classes WHERE status = 'live'"),
      ]);
      const [upcoming] = await pool.query(
        `${UPCOMING_SELECT} WHERE ${UPCOMING_WHERE} ORDER BY cl.scheduled_at ASC LIMIT 8`
      );
      return res.json({
        role,
        stats: { courses, students, teachers, pendingUsers, activeNow },
        upcoming,
        nextClass: upcoming[0] || null,
        streak: null,
      });
    }

    if (role === "teacher") {
      const [myCourses, myStudents, pendingReschedules] = await Promise.all([
        count("SELECT COUNT(*) c FROM courses WHERE teacher_id = ?", [id]),
        count(
          "SELECT COUNT(DISTINCT e.student_id) c FROM enrollments e JOIN courses c ON c.id = e.course_id WHERE c.teacher_id = ? AND e.status = 'active'",
          [id]
        ),
        count(
          `SELECT COUNT(*) c FROM class_reschedule_requests r
           JOIN classes cl ON cl.id = r.class_id
           WHERE cl.teacher_id = ? AND r.status = 'pending'`,
          [id]
        ),
      ]);

      const [upcoming] = await pool.query(
        `${UPCOMING_SELECT} WHERE cl.teacher_id = ? AND ${UPCOMING_WHERE} ORDER BY cl.scheduled_at ASC LIMIT 8`,
        [id]
      );

      const [dayRows] = await pool.query(
        `SELECT DATE(scheduled_at) AS d FROM classes
         WHERE teacher_id = ? AND status = 'ended'
         GROUP BY DATE(scheduled_at) ORDER BY d DESC LIMIT 400`,
        [id]
      );

      const completedToday = await count(
        "SELECT COUNT(*) c FROM classes WHERE teacher_id = ? AND status = 'ended' AND DATE(scheduled_at) = CURDATE()",
        [id]
      );

      return res.json({
        role,
        stats: {
          myCourses,
          myStudents,
          pendingReschedules,
          completedToday,
          todayClasses: upcoming.length,
        },
        upcoming,
        nextClass: upcoming[0] || null,
        streak: buildStreak(dayRows.map((r) => dayKey(r.d))),
      });
    }

    // student
    const [myCourses, pendingAssignments, completedClasses] = await Promise.all([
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
         WHERE cl.status = 'ended' AND (cl.student_id IS NULL OR cl.student_id = ?)`,
        [id, id]
      ),
    ]);

    const [upcoming] = await pool.query(
      `${UPCOMING_SELECT}
       JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
       WHERE ${UPCOMING_WHERE}
         AND (cl.student_id IS NULL OR cl.student_id = ?)
       ORDER BY cl.scheduled_at ASC LIMIT 8`,
      [id, id]
    );

    const [dayRows] = await pool.query(
      `SELECT DATE(cl.scheduled_at) AS d
       FROM classes cl
       JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
       WHERE cl.status = 'ended' AND (cl.student_id IS NULL OR cl.student_id = ?)
       GROUP BY DATE(cl.scheduled_at) ORDER BY d DESC LIMIT 400`,
      [id, id]
    );

    const [[attendance]] = await pool.query(
      `SELECT COUNT(*) AS total, SUM(a.status IN ('present','late')) AS present
       FROM classes cl
       JOIN enrollments e ON e.course_id = cl.course_id AND e.student_id = ? AND e.status = 'active'
       LEFT JOIN attendance a ON a.class_id = cl.id AND a.student_id = ?
       WHERE cl.status = 'ended' AND (cl.student_id IS NULL OR cl.student_id = ?)`,
      [id, id, id]
    );

    const streak = buildStreak(dayRows.map((r) => dayKey(r.d)));
    const total = Number(attendance?.total || 0);
    const present = Number(attendance?.present || 0);

    return res.json({
      role,
      stats: {
        myCourses,
        pendingAssignments,
        completedClasses,
        attendanceRate: total ? Math.round((present / total) * 100) : null,
        todayClasses: upcoming.length,
      },
      upcoming,
      nextClass: upcoming[0] || null,
      streak,
    });
  } catch (e) {
    next(e);
  }
});

export default router;
