import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icon";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

export default function Students() {
  const { user } = useAuth();
  const [students, setStudents] = useState([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api("/teachers/students")
      .then((d) => setStudents(d.students || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.courses || "").toLowerCase().includes(q)
    );
  }, [students, query]);

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{user.role === "admin" ? "Students" : "My students"}</h2>
          <p>
            {user.role === "admin"
              ? "Every active student and their full profile."
              : "Only the students assigned to you. Open a profile to see courses, homework, exams and streak."}
          </p>
        </div>
        <span className="role-chip">{students.length} students</span>
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="section-card" style={{ marginBottom: 16 }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, email or course…"
          style={{
            width: "100%",
            padding: "12px 14px",
            border: "1px solid var(--line)",
            borderRadius: 14,
            font: "inherit",
            background: "#f8faf8",
          }}
        />
      </div>

      {loading ? (
        <div className="card muted">Loading students…</div>
      ) : filtered.length === 0 ? (
        <div className="section-card empty">
          <span className="empty-ic">
            <Icon name="users" size={34} />
          </span>
          {students.length === 0
            ? "No students are assigned to you yet. An admin approves enrollments."
            : "No student matches your search."}
        </div>
      ) : (
        <div className="student-grid">
          {filtered.map((s) => (
            <Link className="student-card" to={`/students/${s.id}`} key={s.id}>
              <div className="avatar">{initials(s.name)}</div>
              <div className="info">
                <b>{s.name}</b>
                <div className="mail">{s.email}</div>
                <div className="chips">
                  <span className="mini-chip">
                    <Icon name="flame" size={12} style={{ verticalAlign: "-2px", marginRight: 3 }} />
                    {s.streak} day streak
                  </span>
                  <span className="mini-chip">{s.course_count} course{s.course_count === 1 ? "" : "s"}</span>
                  {s.pending_homework > 0 && (
                    <span className="mini-chip">
                      <Icon name="mic" size={12} style={{ verticalAlign: "-2px", marginRight: 3 }} />
                      {s.pending_homework} pending
                    </span>
                  )}
                </div>
                {s.courses && (
                  <div className="muted small" style={{ marginTop: 6 }}>
                    {s.courses}
                  </div>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
