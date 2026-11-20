import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

export default function Quizzes() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);

  async function load() {
    try {
      const d = await api("/quizzes");
      setQuizzes(d.quizzes || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function togglePublish(q) {
    setBusy(q.id);
    try {
      await api(`/quizzes/${q.id}`, { method: "PUT", body: { is_published: !q.is_published } });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function remove(q) {
    if (!window.confirm(`Delete "${q.title}" quiz?`)) return;
    try {
      await api(`/quizzes/${q.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const isManager = user.role === "admin" || user.role === "teacher";

  if (loading) return <div className="card muted">Loading quizzes...</div>;

  return (
    <>
      <div className="page-actions">
        <h2>Quizzes</h2>
        {isManager && (
          <Link className="btn" to="/quizzes/new">
            + New quiz
          </Link>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      {quizzes.length === 0 ? (
        <div className="card muted">
          {isManager
            ? "No quizzes yet. Create a quiz, then add questions."
            : "No quizzes available."}
        </div>
      ) : (
        <div className="quiz-grid">
          {quizzes.map((q) => {
            const attempted = q.attempt_id !== undefined && q.attempt_id !== null;
            const passed = attempted && Number(q.score) >= q.passing_score;
            return (
              <div className="card quiz-card" key={q.id}>
                <div className="quiz-head">
                  <span className={`badge ${q.is_published ? "st-active" : "st-pending"}`}>
                    {q.is_published ? "published" : "draft"}
                  </span>
                  {attempted && (
                    <span className={`badge ${passed ? "st-active" : "st-rejected"}`}>
                      {passed ? "PASS" : "FAIL"}
                    </span>
                  )}
                </div>
                <h3>{q.title}</h3>
                <div className="muted small">{q.course_title}</div>
                {q.description && <p className="muted small quiz-desc">{q.description}</p>}

                <div className="quiz-meta">
                  <span>{q.questions_count} questions</span>
                  <span>{q.time_limit_min > 0 ? `${q.time_limit_min} min` : "No time limit"}</span>
                  <span>Pass: {q.passing_score}%</span>
                </div>

                {attempted ? (
                  <div className="quiz-score">
                    <b>{Number(q.score)}%</b>
                    <span className="muted small">
                      {new Date(q.submitted_at).toLocaleDateString("en-GB")}
                    </span>
                  </div>
                ) : (
                  isManager && (
                    <div className="muted small">
                      {q.attempts_count || 0} attempt{q.attempts_count === 1 ? "" : "s"}
                    </div>
                  )
                )}

                <div className="card-actions">
                  <button className="small" onClick={() => navigate(`/quizzes/${q.id}`)}>
                    {isManager ? "Manage" : attempted ? "View result" : "Start quiz"}
                  </button>
                  {isManager && (
                    <>
                      <Link className="btn light small" to={`/quizzes/${q.id}/edit`}>
                        Edit
                      </Link>
                      <button
                        className="small light"
                        disabled={busy === q.id}
                        onClick={() => togglePublish(q)}
                      >
                        {q.is_published ? "Unpublish" : "Publish"}
                      </button>
                      <button className="small danger" onClick={() => remove(q)}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
