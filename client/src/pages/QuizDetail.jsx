import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";

const LETTERS = ["A", "B", "C", "D", "E", "F"];

function OptionReview({ text, index, chosen, correct }) {
  const isChosen = chosen === index;
  const isCorrect = correct === index;
  let cls = "quiz-option review";
  if (isCorrect) cls += " correct";
  else if (isChosen) cls += " wrong";
  return (
    <div className={cls}>
      <span className="letter">{LETTERS[index]}</span>
      <span>{text}</span>
      {isCorrect && <span className="tag">correct</span>}
      {isChosen && !isCorrect && <span className="tag bad">your answer</span>}
    </div>
  );
}

export default function QuizDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [answers, setAnswers] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [busy, setBusy] = useState(false);

  // add-question form (manager)
  const [newQ, setNewQ] = useState({
    question: "",
    options: ["", "", "", ""],
    correct_index: 0,
    marks: 1,
  });

  async function load() {
    try {
      const d = await api(`/quizzes/${id}`);
      setData(d);
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error && !data) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading quiz...</div>;

  const { quiz, questions, canManage, attempt } = data;

  async function togglePublish() {
    setBusy(true);
    try {
      await api(`/quizzes/${id}`, { method: "PUT", body: { is_published: !quiz.is_published } });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addQuestion(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const options = newQ.options.map((o) => o.trim()).filter(Boolean);
      await api(`/quizzes/${id}/questions`, {
        method: "POST",
        body: {
          question: newQ.question,
          options,
          correct_index: Number(newQ.correct_index),
          marks: Number(newQ.marks),
        },
      });
      setNewQ({ question: "", options: ["", "", "", ""], correct_index: 0, marks: 1 });
      await load();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeQuestion(qid) {
    if (!window.confirm("Delete this question?")) return;
    try {
      await api(`/quizzes/${id}/questions/${qid}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function submitQuiz(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await api(`/quizzes/${id}/attempt`, {
        method: "POST",
        body: { answers },
      });
      setResult({ ...res, answers, submitted_at: new Date().toISOString() });
      await load();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSubmitting(false);
    }
  }

  const review = result || (attempt ? { ...attempt, results: null } : null);

  return (
    <>
      <div className="page-actions">
        <div>
          <div className="btn-row">
            <span className={`badge ${quiz.is_published ? "st-active" : "st-pending"}`}>
              {quiz.is_published ? "published" : "draft"}
            </span>
            {attempt && (
              <span
                className={`badge ${
                  Number(attempt.score) >= quiz.passing_score ? "st-active" : "st-rejected"
                }`}
              >
                {Number(attempt.score) >= quiz.passing_score ? "PASS" : "FAIL"}
              </span>
            )}
          </div>
          <h2 style={{ marginTop: 8 }}>{quiz.title}</h2>
          <div className="muted">
            {quiz.course_title} · {questions.length} questions ·{" "}
            {quiz.time_limit_min > 0 ? `${quiz.time_limit_min} min` : "no time limit"} · pass{" "}
            {quiz.passing_score}%
          </div>
        </div>
        <div className="btn-row">
          <Link className="btn light" to="/quizzes">
            Back
          </Link>
          {canManage && (
            <>
              <Link className="btn light" to={`/quizzes/${id}/edit`}>
                Edit
              </Link>
              <button className="small light" disabled={busy} onClick={togglePublish}>
                {quiz.is_published ? "Unpublish" : "Publish"}
              </button>
            </>
          )}
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

      {quiz.description && <div className="card muted">{quiz.description}</div>}

      {!canManage && review && (
        <div className="card result-card">
          <h3>Result</h3>
          <div className="result-score">
            <b>{Number(review.score)}%</b>
            <span className={`badge ${Number(review.score) >= quiz.passing_score ? "st-active" : "st-rejected"}`}>
              {Number(review.score) >= quiz.passing_score ? "PASSED" : "FAILED"}
            </span>
          </div>
          {review.submitted_at && (
            <p className="muted small">
              Submitted {new Date(review.submitted_at).toLocaleString("en-GB")}
            </p>
          )}
          <p className="muted small">
            The correct answer is highlighted in green under each question.
          </p>
        </div>
      )}

      {canManage && (
        <div className="section">
          <div className="section-head">
            <h3>Questions ({questions.length})</h3>
          </div>
          {questions.length === 0 ? (
            <div className="card muted">No questions yet — add one with the form below.</div>
          ) : (
            <div className="q-list">
              {questions.map((q, qi) => (
                <div className="card q-block" key={q.id}>
                  <div className="q-head">
                    <b>
                      {qi + 1}. {q.question}
                    </b>
                    <div className="btn-row">
                      <span className="badge">{q.marks} mark{q.marks > 1 ? "s" : ""}</span>
                      <button className="small danger" onClick={() => removeQuestion(q.id)}>
                        Delete
                      </button>
                    </div>
                  </div>
                  <div className="q-options">
                    {q.options.map((opt, i) => (
                      <div className={`quiz-option static ${i === q.correct_index ? "correct" : ""}`} key={i}>
                        <span className="letter">{LETTERS[i]}</span>
                        <span>{opt}</span>
                        {i === q.correct_index && <span className="tag">correct</span>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <form className="card q-add" onSubmit={addQuestion}>
            <h3>Add question</h3>
            <label>Question</label>
            <input
              value={newQ.question}
              onChange={(e) => setNewQ({ ...newQ, question: e.target.value })}
              required
              minLength={3}
              placeholder="How many verses are in Surah Al-Fatiha?"
            />
            <label>Options (minimum 2, maximum 6)</label>
            <div className="opt-inputs">
              {newQ.options.map((opt, i) => (
                <div className="opt-input" key={i}>
                  <span className="letter">{LETTERS[i]}</span>
                  <input
                    value={opt}
                    onChange={(e) => {
                      const options = [...newQ.options];
                      options[i] = e.target.value;
                      setNewQ({ ...newQ, options });
                    }}
                    placeholder={`Option ${LETTERS[i]}`}
                  />
                </div>
              ))}
            </div>
            <div className="btn-row" style={{ marginTop: 8 }}>
              {newQ.options.length < 6 && (
                <button
                  type="button"
                  className="small light"
                  onClick={() => setNewQ({ ...newQ, options: [...newQ.options, ""] })}
                >
                  + Option
                </button>
              )}
              {newQ.options.length > 2 && (
                <button
                  type="button"
                  className="small light"
                  onClick={() =>
                    setNewQ({
                      ...newQ,
                      options: newQ.options.slice(0, -1),
                      correct_index: Math.min(newQ.correct_index, newQ.options.length - 2),
                    })
                  }
                >
                  − Option
                </button>
              )}
            </div>

            <label>Sahi option</label>
            <select
              value={newQ.correct_index}
              onChange={(e) => setNewQ({ ...newQ, correct_index: Number(e.target.value) })}
            >
              {newQ.options.map((opt, i) => (
                <option key={i} value={i}>
                  {LETTERS[i]} {opt ? `— ${opt}` : ""}
                </option>
              ))}
            </select>

            <label>Marks</label>
            <input
              type="number"
              min={1}
              max={10}
              value={newQ.marks}
              onChange={(e) => setNewQ({ ...newQ, marks: e.target.value })}
            />

            <button disabled={busy}>{busy ? "Adding..." : "Add question"}</button>
          </form>
        </div>
      )}

      {canManage && (
        <div className="section">
          <div className="section-head">
            <h3>Student attempts</h3>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Score</th>
                  <th>Result</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {(data.attempts || []).map((a) => (
                  <tr key={a.id}>
                    <td>
                      <b>{a.name}</b>
                      <div className="muted small">{a.email}</div>
                    </td>
                    <td>{Number(a.score)}%</td>
                    <td>
                      {Number(a.score) >= quiz.passing_score ? (
                        <span className="badge st-active">pass</span>
                      ) : (
                        <span className="badge st-rejected">fail</span>
                      )}
                    </td>
                    <td className="small">{new Date(a.submitted_at).toLocaleString("en-GB")}</td>
                  </tr>
                ))}
                {(data.attempts || []).length === 0 && (
                  <tr>
                    <td colSpan={4} className="muted">
                      No student has attempted this quiz yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!canManage && (
        <div className="section">
          {!attempt ? (
            <form onSubmit={submitQuiz}>
              <div className="q-list">
                {questions.map((q, qi) => (
                  <div className="card q-block" key={q.id}>
                    <div className="q-head">
                      <b>
                        {qi + 1}. {q.question}
                      </b>
                      <span className="badge">{q.marks} mark{q.marks > 1 ? "s" : ""}</span>
                    </div>
                    <div className="q-options">
                      {q.options.map((opt, i) => (
                        <label
                          className={`quiz-option ${answers[q.id] === i ? "selected" : ""}`}
                          key={i}
                        >
                          <input
                            type="radio"
                            name={`q-${q.id}`}
                            checked={answers[q.id] === i}
                            onChange={() => setAnswers({ ...answers, [q.id]: i })}
                          />
                          <span className="letter">{LETTERS[i]}</span>
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                {questions.length === 0 && (
                  <div className="card muted">This quiz has no questions yet.</div>
                )}
              </div>

              {questions.length > 0 && (
                <div className="card submit-bar">
                  <span className="muted small">
                    {Object.keys(answers).length}/{questions.length} answered
                  </span>
                  <button
                    disabled={
                      submitting || Object.keys(answers).length !== questions.length
                    }
                  >
                    {submitting ? "Checking..." : "Submit quiz"}
                  </button>
                </div>
              )}
            </form>
          ) : (
            <div className="q-list">
              {questions.map((q, qi) => {
                const chosen = review.answers?.[q.id] ?? null;
                return (
                  <div className="card q-block" key={q.id}>
                    <div className="q-head">
                      <b>
                        {qi + 1}. {q.question}
                      </b>
                      <span className="badge">{q.marks} mark{q.marks > 1 ? "s" : ""}</span>
                    </div>
                    <div className="q-options">
                      {q.options.map((opt, i) => (
                        <OptionReview
                          key={i}
                          text={opt}
                          index={i}
                          chosen={chosen}
                          correct={q.correct_index}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
              <div className="btn-row">
                <button onClick={() => navigate("/quizzes")}>Back to quizzes</button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
