import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icon";
import { AnimatedNumber, Item, Stagger } from "../components/Motion";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const fmtTime = (d) =>
  toUtcDate(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const fmtDay = (d) => toUtcDate(d).toLocaleDateString("en-GB", { day: "2-digit" });

const fmtMonth = (d) =>
  toUtcDate(d).toLocaleDateString("en-GB", { month: "short" }).toUpperCase();

const fmtFull = (d) =>
  toUtcDate(d).toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "long" });

const statusClass = (status) =>
  status === "live" ? "live" : status === "ended" ? "completed" : status === "cancelled" ? "cancelled" : "pending";

const statusLabel = (status) =>
  status === "live" ? "Live" : status === "ended" ? "Completed" : status === "cancelled" ? "Cancelled" : "Pending";

function Countdown({ start, duration = 30 }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const startMs = toUtcDate(start).getTime();
  const endMs = startMs + duration * 60000;
  if (now >= startMs && now <= endMs) return <b>Live now</b>;
  if (now > endMs) return <b>Finished</b>;

  const diff = Math.max(0, startMs - now);
  const hours = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  if (hours > 24) {
    const days = Math.floor(hours / 24);
    return (
      <b>
        in {days} day{days > 1 ? "s" : ""}
      </b>
    );
  }
  return (
    <b>
      in {hours > 0 ? `${hours}h ` : ""}
      {String(mins).padStart(2, "0")}m {String(secs).padStart(2, "0")}s
    </b>
  );
}

function ClassRow({ c, showTeacher }) {
  return (
    <div className="class-card">
      <div className="class-date">
        <b>{fmtDay(c.scheduled_at)}</b>
        <small>{fmtMonth(c.scheduled_at)}</small>
      </div>
      <div className="class-body">
        <div className="title">{c.title}</div>
        <div className="meta">
          <span>{c.course_title || "Quran class"}</span>
          <span>·</span>
          <span>{fmtTime(c.scheduled_at)}</span>
          <span>·</span>
          <span>{c.duration_min} min</span>
          {showTeacher && c.teacher_name && (
            <>
              <span>·</span>
              <span>{c.teacher_name}</span>
            </>
          )}
        </div>
      </div>
      <div className="class-actions">
        <span className={`status-pill ${statusClass(c.status)}`}>{statusLabel(c.status)}</span>
        <Link className="btn small" to={`/classes/${c.id}`}>
          {c.status === "live" ? "Join now" : "Open"}
        </Link>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/dashboard")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading your academy…</div>;

  const first = String(user.name || "").split(" ")[0];
  const next = data.nextClass;
  const streak = data.streak;

  const stats =
    user.role === "admin"
      ? [
          ["Students", data.stats.students, "active learners"],
          ["Teachers", data.stats.teachers, "on the team"],
          ["Courses", data.stats.courses, "published"],
          ["Live now", data.stats.activeNow, "classes running"],
          ["Approvals", data.stats.pendingUsers, "waiting"],
        ]
      : user.role === "teacher"
        ? [
            ["My students", data.stats.myStudents, "assigned to you"],
            ["My courses", data.stats.myCourses, "active"],
            ["Requests", data.stats.pendingReschedules, "reschedule"],
            ["Completed", data.stats.completedToday, "classes today"],
          ]
        : [
            ["My courses", data.stats.myCourses, "enrolled"],
            ["Homework", data.stats.pendingAssignments, "pending"],
            ["Classes done", data.stats.completedClasses, "so far"],
            [
              "Attendance",
              data.stats.attendanceRate === null ? "—" : `${data.stats.attendanceRate}%`,
              "overall",
            ],
          ];

  const quick =
    user.role === "admin"
      ? [
          ["/admin/users", "sliders", "Users", "Approve and manage accounts"],
          ["/students", "users", "Students", "Every student profile"],
          ["/admin/enrollments", "folder", "Enrollments", "Course requests"],
          ["/courses", "book", "Courses", "Curriculum"],
        ]
      : user.role === "teacher"
        ? [
            ["/students", "users", "My students", "Profiles and progress"],
            ["/classes/new", "plus", "Assign class", "Fixed daily slot"],
            ["/admin/enrollments", "folder", "Enrollments", "Approve requests"],
            ["/recordings", "playSquare", "Recordings", "Saved classes"],
          ]
        : [
            ["/classes", "video", "Classes", "Join your next class"],
            ["/assignments", "mic", "Tilawat", "Record recitation"],
            ["/quizzes", "chart", "Quizzes", "Practice and score"],
            ["/recordings", "playSquare", "Recordings", "Watch again"],
          ];

  return (
    <Stagger style={{ display: "grid", gap: 18 }}>
      <Item as="section" className="hero">
        <div className="hero-copy">
          <div className="hero-eyebrow">
            {user.role === "admin" ? "Academy control" : user.role === "teacher" ? "Teaching desk" : "Your learning"}
          </div>
          <h2>{user.role === "admin" ? "Everything at a glance" : `${first}, ready for today?`}</h2>
          <p>
            {next
              ? `Your next class is ${next.title} at ${fmtTime(next.scheduled_at)}.`
              : user.role === "teacher"
                ? "No class in the next 24 hours. Assign a daily class or review your students."
                : "No class in the next 24 hours. Keep your streak going with homework and tilawat."}
          </p>
          <div className="hero-actions">
            {next ? (
              <Link className="btn on-dark" to={`/classes/${next.id}`}>
                {next.status === "live" ? "Join live class" : "Open next class"}
              </Link>
            ) : (
              <Link className="btn on-dark" to={user.role === "student" ? "/classes" : "/classes/new"}>
                {user.role === "student" ? "Browse classes" : "Assign a class"}
              </Link>
            )}
            <Link
              className="btn ghost-dark"
              to={user.role === "student" ? "/assignments" : "/students"}
            >
              {user.role === "student" ? "Record tilawat" : "Open students"}
            </Link>
          </div>
        </div>

        <div className="hero-side">
          {next ? (
            <>
              <small>Next class</small>
              <b>{fmtTime(next.scheduled_at)}</b>
              <div className="sub">
                <Countdown start={next.scheduled_at} duration={next.duration_min} />
              </div>
              <div className="sub" style={{ marginTop: 6 }}>
                {fmtFull(next.scheduled_at)}
              </div>
            </>
          ) : (
            <>
              <small>Today</small>
              <b>All clear</b>
              <div className="sub">No class scheduled in the next 24 hours.</div>
            </>
          )}
        </div>
      </Item>

      {streak && (
        <Item as="section" className="section-card streak-card">
          <div className="streak-flame">
            <Icon name="checkCircle" size={24} strokeWidth={1.7} />
          </div>
          <div className="streak-info">
            <b>{streak.current} day streak</b>
            <div className="muted small">
              {streak.todayPending
                ? "Today is still pending — finish a class to keep the streak."
                : "Today is complete. Well done."}
            </div>
          </div>
          <div className="streak-days">
            {streak.days.map((d) => (
              <div
                key={d.date}
                className={`streak-day${d.done ? " done" : ""}${d.today ? " today" : ""}`}
              >
                <div className="dot">
                  {d.done ? <Icon name="check" size={14} strokeWidth={2.6} /> : null}
                </div>
                <small>{d.today ? "Today" : d.weekday}</small>
              </div>
            ))}
          </div>
        </Item>
      )}

      <Stagger className="stat-row" delay={0.08}>
        {stats.map(([label, value, hint], i) => (
          <Item className={`stat-tile${i === 0 ? " accent" : ""}`} key={label}>
            <span className="k">{label}</span>
            <AnimatedNumber value={value} />
            <span className="hint">{hint}</span>
          </Item>
        ))}
      </Stagger>

      <Item as="section" className="section-card">
        <div className="section-head">
          <h3>Next 24 hours</h3>
          <Link className="section-link" to="/classes">
            All classes →
          </Link>
        </div>
        {data.upcoming?.length ? (
          <div className="class-list">
            {data.upcoming.map((c) => (
              <ClassRow key={c.id} c={c} showTeacher={user.role !== "teacher"} />
            ))}
          </div>
        ) : (
          <div className="empty">
            <span className="empty-ic">
              <Icon name="moon" size={34} />
            </span>
            No classes in the next 24 hours.
          </div>
        )}
      </Item>

      <Item as="section">
        <div className="section-head">
          <h3>Quick actions</h3>
        </div>
        <div className="more-grid">
          {quick.map(([to, icon, title, sub]) => (
            <Link className="more-tile" to={to} key={to}>
              <span className="ico">
                <Icon name={icon} size={20} />
              </span>
              <b>{title}</b>
              <small>{sub}</small>
            </Link>
          ))}
        </div>
      </Item>
    </Stagger>
  );
}
