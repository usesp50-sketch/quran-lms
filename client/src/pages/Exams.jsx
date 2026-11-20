import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

const typeLabel = { written: "Written", viva: "Viva", tilawat: "Tilawat" };
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-GB") : "—");

export default function Exams() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [exams, setExams] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const d = await api("/exams");
      setExams(d.exams || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function remove(ex) {
    if (!window.confirm(`Delete "${ex.title}" exam?`)) return;
    try {
      await api(`/exams/${ex.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const isManager = user.role === "admin" || user.role === "teacher";

  return (
    <>
      <div className="page-actions">
        <h2>Exams &amp; results</h2>
        {isManager && (
          <Link className="btn" to="/exams/new">
            + New exam
          </Link>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      {loading ? (
        <div className="card muted">Loading exams...</div>
      ) : exams.length === 0 ? (
        <div className="card muted">
          {isManager
            ? "No exams yet. Create an exam, then enter students' marks."
            : "No exam results yet."}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Exam</th>
                <th>Course</th>
                <th>Date</th>
                <th>Type</th>
                <th>Total</th>
                {isManager ? <th>Results</th> : <th>Result</th>}
                <th />
              </tr>
            </thead>
            <tbody>
              {exams.map((ex) => {
                const graded = ex.marks !== undefined && ex.marks !== null;
                return (
                  <tr key={ex.id}>
                    <td>
                      <b>{ex.title}</b>
                    </td>
                    <td>{ex.course_title}</td>
                    <td className="small">{fmtDate(ex.exam_date)}</td>
                    <td>
                      <span className="badge">{typeLabel[ex.type] || ex.type}</span>
                    </td>
                    <td>{ex.total_marks}</td>
                    {isManager ? (
                      <td>
                        <span className="badge">
                          {ex.results_count || 0}/{ex.students_count || 0} graded
                        </span>
                      </td>
                    ) : (
                      <td>
                        {graded ? (
                          <span className="badge st-active">
                            {Number(ex.marks)}/{ex.total_marks} · {ex.grade}
                          </span>
                        ) : (
                          <span className="badge st-pending">awaited</span>
                        )}
                      </td>
                    )}
                    <td className="actions">
                      <button className="small" onClick={() => navigate(`/exams/${ex.id}`)}>
                        {isManager ? "Results" : "View"}
                      </button>
                      {isManager && (
                        <>
                          <Link className="btn light small" to={`/exams/${ex.id}/edit`}>
                            Edit
                          </Link>
                          <button className="small danger" onClick={() => remove(ex)}>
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
