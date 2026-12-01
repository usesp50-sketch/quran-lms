import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const fmt = (d) =>
  toUtcDate(d).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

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
  if (!data) return <div className="card muted">Loading dashboard...</div>;

  const cards =
    user.role === "admin"
      ? [
          ["Students", data.stats.students],
          ["Teachers", data.stats.teachers],
          ["Courses", data.stats.courses],
          ["Pending approvals", data.stats.pendingUsers],
        ]
      : user.role === "teacher"
      ? [
          ["My courses", data.stats.myCourses],
          ["My students", data.stats.myStudents],
          ["Today's classes", data.stats.todayClasses],
        ]
      : [
          ["My courses", data.stats.myCourses],
          ["Pending assignments", data.stats.pendingAssignments],
          ["Today's classes", data.stats.todayClasses],
        ];

  return (
    <>
      <div className={`grid cols-${cards.length}`}>
        {cards.map(([label, value]) => (
          <div className="card stat-card" key={label}>
            <div className="muted">{label}</div>
            <div className="stat">{value}</div>
          </div>
        ))}
      </div>

      {data.upcoming && (
        <div className="section">
          <div className="section-head">
            <h2>Upcoming classes</h2>
            <Link className="btn light small" to="/classes">
              View all
            </Link>
          </div>
          {data.upcoming.length === 0 ? (
            <div className="card muted">No upcoming classes.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Course</th>
                    {user.role !== "teacher" && <th>Teacher</th>}
                    <th>Time</th>
                    <th>Type</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.upcoming.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <b>{c.title}</b>
                        <div className="muted small">Room: {c.room_name}</div>
                      </td>
                      <td>{c.course_title || "—"}</td>
                      {user.role !== "teacher" && <td>{c.teacher_name || "—"}</td>}
                      <td>{fmt(c.scheduled_at)}</td>
                      <td>
                        <span className="badge">{c.type === "one_on_one" ? "1-on-1" : "Batch"}</span>
                      </td>
                      <td>
                        <Link className="btn small" to={`/classes/${c.id}`}>
                          Join
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}
