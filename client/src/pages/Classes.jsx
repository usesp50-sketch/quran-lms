import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const fmt = (d) =>
  toUtcDate(d).toLocaleString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const isUpcoming = (c) =>
  ["scheduled", "live"].includes(c.status) && toUtcDate(c.scheduled_at).getTime() + c.duration_min * 60000 >= Date.now();

export default function Classes() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [classes, setClasses] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const data = await api("/classes");
      setClasses(data.classes);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function remove(c) {
    if (!window.confirm(`Delete "${c.title}" class?`)) return;
    try {
      await api(`/classes/${c.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const canManage = user.role === "admin" || user.role === "teacher";
  const upcoming = classes.filter(isUpcoming);
  const past = classes.filter((c) => !isUpcoming(c));

  function renderTable(rows) {
    return (
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Class</th>
              <th>Course</th>
              {user.role !== "teacher" && <th>Teacher</th>}
              <th>Schedule</th>
              <th>Type</th>
              <th>Status</th>
              {user.role === "student" && <th>Attendance</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td>
                  <b>{c.title}</b>
                  {c.is_live ? <span className="live">LIVE</span> : null}
                  <div className="muted small">{c.duration_min} min · {c.room_name}</div>
                </td>
                <td>{c.course_title || "—"}</td>
                {user.role !== "teacher" && <td>{c.teacher_name || "—"}</td>}
                <td className="small">{fmt(c.scheduled_at)}</td>
                <td>
                  <span className="badge">{c.type === "one_on_one" ? "1-on-1" : "Batch"}</span>
                </td>
                <td>
                  <span className={`badge st-${c.status === "ended" ? "rejected" : c.status === "cancelled" ? "rejected" : c.status === "live" ? "active" : "pending"}`}>
                    {c.status}
                  </span>
                  {canManage && c.present_count !== undefined && (
                    <div className="muted small">
                      {c.present_count}/{c.enrolled_count} present
                    </div>
                  )}
                </td>
                {user.role === "student" && (
                  <td>
                    {c.attendance_status ? (
                      <span className={`badge ${c.attendance_status === "present" ? "st-active" : "st-pending"}`}>
                        {c.attendance_status}
                      </span>
                    ) : (
                      <span className="muted small">—</span>
                    )}
                  </td>
                )}
                <td className="actions">
                  <button className="small" onClick={() => navigate(`/classes/${c.id}`)}>
                    Join
                  </button>
                  {canManage && (
                    <>
                      <Link className="btn light small" to={`/classes/${c.id}/edit`}>
                        Edit
                      </Link>
                      <button className="small danger" onClick={() => remove(c)}>
                        Delete
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="muted">
                  No classes yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <>
      <div className="page-actions">
        <h2>Classes</h2>
        {canManage && <Link className="btn" to="/classes/new">+ New class</Link>}
      </div>

      {error && <div className="alert">{error}</div>}

      {loading ? (
        <div className="card muted">Loading classes...</div>
      ) : (
        <>
          <div className="section">
            <div className="section-head">
              <h3>Upcoming & live</h3>
            </div>
            {renderTable(upcoming)}
          </div>
          <div className="section">
            <div className="section-head">
              <h3>Past</h3>
            </div>
            {renderTable(past)}
          </div>
        </>
      )}
    </>
  );
}
