import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import Icon from "../components/Icon";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const fmt = (d) =>
  toUtcDate(d).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const fmtDate = (d) =>
  d
    ? toUtcDate(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

const statusClass = (status) =>
  status === "live" ? "live" : status === "ended" ? "completed" : status === "cancelled" ? "cancelled" : "pending";
const statusLabel = (status) =>
  status === "live" ? "Live" : status === "ended" ? "Completed" : status === "cancelled" ? "Cancelled" : "Pending";

export default function StudentProfile() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/teachers/students/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading student profile…</div>;

  const { student, courses, classes, assignments, exams, streak, attendance, pendingHomework } = data;
  const attendanceRate = attendance.total ? Math.round((attendance.present / attendance.total) * 100) : null;

  return (
    <>
      <div className="page-head">
        <Link className="btn light small" to="/students">
          <Icon name="arrowLeft" size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
          All students
        </Link>
      </div>

      <section className="section-card" style={{ marginBottom: 16 }}>
        <div className="detail-hero">
          <div className="avatar big">{initials(student.name)}</div>
          <div style={{ minWidth: 0 }}>
            <h2>{student.name}</h2>
            <div className="muted small">
              {student.email}
              {student.phone ? ` · ${student.phone}` : ""}
            </div>
            <div className="detail-meta">
              <span className="pill green">
                <Icon name="flame" size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                {streak.current} day streak
              </span>
              <span className="pill">Best: {streak.best} days</span>
              <span className="pill">Joined {fmtDate(student.created_at)}</span>
              <span className="pill">{student.status}</span>
            </div>
          </div>
        </div>
      </section>

      <div className="kv-grid" style={{ marginBottom: 16 }}>
        <div className="kv-box">
          <small>Classes completed</small>
          <b>{attendance.total}</b>
        </div>
        <div className="kv-box">
          <small>Attendance</small>
          <b>{attendanceRate === null ? "—" : `${attendanceRate}%`}</b>
        </div>
        <div className="kv-box">
          <small>Homework pending</small>
          <b>{pendingHomework}</b>
        </div>
        <div className="kv-box">
          <small>Courses</small>
          <b>{courses.length}</b>
        </div>
      </div>

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
        <section className="section-card">
          <div className="section-head">
            <h3>Courses</h3>
          </div>
          {courses.length === 0 ? (
            <div className="muted small">No active courses.</div>
          ) : (
            <div className="data-list">
              {courses.map((c) => (
                <div className="data-row" key={c.id}>
                  <div className="main">
                    <b>{c.title}</b>
                    <small>
                      {c.teacher_name || "No teacher"} · {c.level}
                    </small>
                  </div>
                  <Link className="btn light small" to={`/courses/${c.id}`}>
                    Open
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="section-card">
          <div className="section-head">
            <h3>Homework</h3>
            <span className="badge st-pending">{pendingHomework} pending</span>
          </div>
          {assignments.length === 0 ? (
            <div className="muted small">No homework yet.</div>
          ) : (
            <div className="data-list">
              {assignments.slice(0, 8).map((a) => (
                <div className="data-row" key={a.id}>
                  <div className="main">
                    <b>{a.title}</b>
                    <small>
                      {a.course_title} · due {fmtDate(a.due_date)}
                    </small>
                  </div>
                  <span className={`pill ${a.submission_id ? "green" : ""}`}>
                    {a.submission_id ? (a.marks !== null ? `${a.marks} marks` : "Submitted") : "Pending"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="section-card">
          <div className="section-head">
            <h3>Exams</h3>
          </div>
          {exams.length === 0 ? (
            <div className="muted small">No exams yet.</div>
          ) : (
            <div className="data-list">
              {exams.slice(0, 8).map((e) => (
                <div className="data-row" key={e.id}>
                  <div className="main">
                    <b>{e.title}</b>
                    <small>
                      {e.course_title} · {fmtDate(e.exam_date)} · {e.type}
                    </small>
                  </div>
                  <span className={`pill ${e.marks !== null ? "green" : ""}`}>
                    {e.marks !== null ? `${e.marks}/${e.total_marks}` : "Not graded"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="section-card">
          <div className="section-head">
            <h3>Recent classes</h3>
          </div>
          {classes.length === 0 ? (
            <div className="muted small">No classes yet.</div>
          ) : (
            <div className="data-list">
              {classes.slice(0, 8).map((c) => (
                <div className="data-row" key={c.id}>
                  <div className="main">
                    <b>{c.title}</b>
                    <small>
                      {fmt(c.scheduled_at)} · {c.duration_min} min · {c.course_title}
                    </small>
                  </div>
                  <div className="btn-row">
                    <span className={`status-pill ${statusClass(c.status)}`}>{statusLabel(c.status)}</span>
                    {c.attendance_status && <span className="pill">{c.attendance_status.replace("_", " ")}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
