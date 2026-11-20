import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";

function ResultRow({ examId, exam, row, onSaved }) {
  const [marks, setMarks] = useState(row.marks ?? "");
  const [grade, setGrade] = useState(row.grade ?? "");
  const [remarks, setRemarks] = useState(row.remarks ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api(`/exams/${examId}/results/${row.student_id}`, {
        method: "PATCH",
        body: { marks: Number(marks), grade, remarks },
      });
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const graded = row.marks !== null && row.marks !== undefined;

  return (
    <div className="card grade-row">
      <div className="grade-head">
        <div>
          <b>{row.name}</b>
          <div className="muted small">{row.email}</div>
        </div>
        {graded ? (
          <span className="badge st-active">
            {Number(row.marks)}/{exam.total_marks} · {row.grade}
          </span>
        ) : (
          <span className="badge st-pending">not graded</span>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="grade-inputs">
        <label>
          Marks (0-{exam.total_marks})
          <input
            type="number"
            min={0}
            max={exam.total_marks}
            value={marks}
            onChange={(e) => setMarks(e.target.value)}
          />
        </label>
        <label>
          Grade (optional)
          <input
            value={grade}
            onChange={(e) => setGrade(e.target.value)}
            placeholder="auto"
            maxLength={5}
            style={{ width: 90 }}
          />
        </label>
        <label className="grow">
          Remarks
          <input
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Tajweed, makharij, improvement..."
          />
        </label>
        <button
          className="small"
          disabled={busy || marks === "" || Number(marks) < 0 || Number(marks) > exam.total_marks}
          onClick={save}
        >
          {busy ? "Saving..." : graded ? "Update" : "Save result"}
        </button>
      </div>
    </div>
  );
}

export default function ExamDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      const d = await api(`/exams/${id}`);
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
  if (!data) return <div className="card muted">Loading exam...</div>;

  const e = data.exam;
  const result = data.result;
  const percentage =
    result && result.marks !== null && result.marks !== undefined
      ? Math.round((Number(result.marks) / e.total_marks) * 10000) / 100
      : null;

  return (
    <>
      <div className="page-actions">
        <div>
          <span className="badge">{e.type}</span>
          <h2 style={{ marginTop: 8 }}>{e.title}</h2>
          <div className="muted">
            {e.course_title} · total {e.total_marks} marks
            {e.exam_date ? ` · ${new Date(e.exam_date).toLocaleDateString("en-GB")}` : ""}
          </div>
        </div>
        <div className="btn-row">
          <Link className="btn light" to="/exams">
            Back
          </Link>
          {data.canManage && (
            <Link className="btn light" to={`/exams/${e.id}/edit`}>
              Edit
            </Link>
          )}
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

      {data.canManage && (
        <div className="section">
          <div className="section-head">
            <h3>Result sheet ({(data.results || []).length} students)</h3>
          </div>
          <div className="grade-list">
            {(data.results || []).map((row) => (
              <ResultRow key={row.student_id} examId={e.id} exam={e} row={row} onSaved={load} />
            ))}
            {(data.results || []).length === 0 && (
              <div className="card muted">No enrolled students in this course.</div>
            )}
          </div>
        </div>
      )}

      {!data.canManage && (
        <div className="card">
          <h3>Your result</h3>
          {percentage === null ? (
            <p className="muted">No result has been entered yet. Wait for your teacher to update it.</p>
          ) : (
            <>
              <div className="result-score">
                <b>
                  {Number(result.marks)}/{e.total_marks}
                </b>
                <span className="badge st-active">{result.grade}</span>
                <span className="muted">{percentage}%</span>
              </div>
              {result.remarks && (
                <div className="feedback-box">
                  <div className="kv">
                    <span>Remarks</span>
                    <b>{result.remarks}</b>
                  </div>
                </div>
              )}
              {result.graded_at && (
                <p className="muted small">
                  Updated {new Date(result.graded_at).toLocaleString("en-GB")}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
