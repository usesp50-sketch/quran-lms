import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

export default function Courses() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [courses, setCourses] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const data = await api("/courses");
      setCourses(data.courses);
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function enroll(course) {
    setError("");
    setBusy(true);
    try {
      await api("/enrollments", { method: "POST", body: { course_id: course.id } });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(course) {
    if (!window.confirm(`Delete "${course.title}"? Its lessons will also be deleted.`)) return;
    setError("");
    try {
      await api(`/courses/${course.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const canCreate = user.role === "admin" || user.role === "teacher";

  return (
    <>
      <div className="page-actions">
        <h2>{user.role === "student" ? "All courses" : user.role === "teacher" ? "My courses" : "All courses"}</h2>
        {canCreate && (
          <button onClick={() => navigate("/courses/new")}>+ New course</button>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      {courses.length === 0 ? (
        <div className="card muted">
          {user.role === "teacher"
            ? "No courses yet. Create your first course."
            : "No courses available."}
        </div>
      ) : (
        <div className="cards">
          {courses.map((c) => (
            <div className="card course-card" key={c.id}>
              <div className="card-top">
                <span className={`badge lvl-${c.level}`}>{c.level}</span>
                {c.is_active === 0 && <span className="badge">inactive</span>}
              </div>
              <h3>
                <Link to={`/courses/${c.id}`}>{c.title}</Link>
              </h3>
              <p className="muted clamp">{c.description || "No description"}</p>

              <div className="meta">
                <span>Teacher: {c.teacher_name || "Not assigned"}</span>
                <span>
                  {c.lessons_count} lessons
                  {c.students_count !== undefined ? ` · ${c.students_count} students` : ""}
                </span>
              </div>

              <div className="card-actions">
                {user.role === "student" ? (
                  c.enrollment_status === "active" ? (
                    <Link className="btn" to={`/courses/${c.id}`}>
                      Open course
                    </Link>
                  ) : c.enrollment_status === "pending" ? (
                    <span className="chip pending">Pending approval</span>
                  ) : (
                    <button className="gold" disabled={busy} onClick={() => enroll(c)}>
                      {c.enrollment_status === "rejected" ? "Request again" : "Enroll"}
                    </button>
                  )
                ) : (
                  <>
                    <Link className="btn" to={`/courses/${c.id}`}>
                      Open
                    </Link>
                    <Link className="btn light" to={`/courses/${c.id}/edit`}>
                      Edit
                    </Link>
                    <button className="danger small" onClick={() => remove(c)}>
                      Delete
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
