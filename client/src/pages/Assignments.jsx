import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-GB") : "—");

export default function Assignments() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [assignments, setAssignments] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const d = await api("/assignments");
      setAssignments(d.assignments || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function remove(a) {
    if (!window.confirm(`Delete "${a.title}" assignment?`)) return;
    try {
      await api(`/assignments/${a.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const isManager = user.role === "admin" || user.role === "teacher";

  return (
    <>
      <div className="page-actions">
        <h2>Tilawat assignments</h2>
        {isManager && (
          <Link className="btn" to="/assignments/new">
            + New assignment
          </Link>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      {loading ? (
        <div className="card muted">Loading assignments...</div>
      ) : assignments.length === 0 ? (
        <div className="card muted">
          {isManager
            ? "No assignments yet. Create a tilawat assignment for your students."
            : "No assignments yet."}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Assignment</th>
                <th>Course</th>
                <th>Due</th>
                {isManager ? <th>Submitted</th> : <th>Status</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {assignments.map((a) => {
                const submitted = a.submission_id !== undefined && a.submission_id !== null;
                const graded = a.marks !== undefined && a.marks !== null;
                return (
                  <tr key={a.id}>
                    <td>
                      <b>{a.title}</b>
                      {a.description && (
                        <div className="muted small truncate">{a.description}</div>
                      )}
                    </td>
                    <td>{a.course_title}</td>
                    <td className="small">{fmtDate(a.due_date)}</td>
                    {isManager ? (
                      <td>
                        <span className="badge">
                          {a.graded_count || 0}/{a.submissions_count || 0} graded
                        </span>
                      </td>
                    ) : (
                      <td>
                        {graded ? (
                          <span className="badge st-active">{Number(a.marks)}/100</span>
                        ) : submitted ? (
                          <span className="badge st-pending">submitted</span>
                        ) : (
                          <span className="badge st-rejected">not submitted</span>
                        )}
                      </td>
                    )}
                    <td className="actions">
                      <button className="small" onClick={() => navigate(`/assignments/${a.id}`)}>
                        {isManager ? "Review" : graded ? "View" : submitted ? "View / replace" : "Submit"}
                      </button>
                      {isManager && (
                        <>
                          <Link className="btn light small" to={`/assignments/${a.id}/edit`}>
                            Edit
                          </Link>
                          <button className="small danger" onClick={() => remove(a)}>
                            Delete
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
