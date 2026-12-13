import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import HomeworkPdf from "../components/HomeworkPdf";

const fmtDate = (value) => {
  if (!value) return "No due date";
  const date = new Date(String(value).endsWith("Z") ? value : `${String(value).replace(" ", "T")}Z`);
  return date.toLocaleString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const firstPage = (pages) => {
  const n = Number(String(pages || "").match(/\d+/)?.[0]);
  return Number.isInteger(n) && n > 0 ? n : 1;
};

function GradeRow({ homeworkId, row, onSaved }) {
  const [marks, setMarks] = useState(row.marks === null || row.marks === undefined ? "" : String(row.marks));
  const [feedback, setFeedback] = useState(row.feedback || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api(`/homework/${homeworkId}/students/${row.student_id}`, {
        method: "PATCH",
        body: { marks: marks === "" ? null : Number(marks), feedback },
      });
      onSaved();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="hw-sub-row">
      <div className="hw-sub-head">
        <div>
          <b>{row.name}</b>
          <div className="muted small">
            {row.status === "reviewed"
              ? `Reviewed${row.reviewed_at ? ` · ${fmtDate(row.reviewed_at)}` : ""}`
              : row.status === "submitted"
                ? `Submitted${row.submitted_at ? ` · ${fmtDate(row.submitted_at)}` : ""}`
                : "Not submitted"}
          </div>
        </div>
        <span className={`pill ${row.status === "reviewed" ? "green" : ""}`}>{row.status}</span>
      </div>
      <div className="hw-grade-row">
        <label>
          Marks
          <input
            type="number"
            min={0}
            max={100}
            value={marks}
            onChange={(e) => setMarks(e.target.value)}
            placeholder="0-100"
          />
        </label>
        <label className="hw-feedback">
          Feedback
          <input
            value={feedback}
            maxLength={2000}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Good recitation; repeat page 3."
          />
        </label>
        <button className="small" disabled={busy} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {error && <div className="alert">{error}</div>}
    </div>
  );
}

export default function HomeworkDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      setData(await api(`/homework/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function submit() {
    if (!window.confirm("Mark this homework as done? Your teacher will review it.")) return;
    setBusy(true);
    setError("");
    try {
      await api(`/homework/${id}/submit`, { method: "POST" });
      setNotice("Homework submitted. Your teacher will review it.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this homework? Student submissions will be removed.")) return;
    setBusy(true);
    try {
      await api(`/homework/${id}`, { method: "DELETE" });
      navigate("/homework");
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  if (error && !data) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading homework...</div>;

  const h = data.homework;
  const isStudent = user.role === "student";
  const manager = user.role === "admin" || user.role === "teacher";
  const material = h.material_id
    ? { id: h.material_id, file_url: h.material_url, title: h.material_title, page_count: h.material_pages }
    : null;

  return (
    <>
      <div className="page-actions">
        <div>
          <h2>{h.title}</h2>
          <div className="muted">
            {h.course_title}
            {h.class_title ? ` · ${h.class_title}` : ""} · {h.teacher_name}
          </div>
        </div>
        <div className="btn-row">
          <Link className="btn light" to="/homework">
            Back
          </Link>
          {manager && (
            <button className="danger" disabled={busy} onClick={remove}>
              Delete
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert">{error}</div>}
      {notice && <div className="alert info">{notice}</div>}

      <div className="card hw-meta-card">
        <div className="kv">
          <span>Pages</span>
          <b>{h.pages || "Not specified"}</b>
        </div>
        <div className="kv">
          <span>Due</span>
          <b>{fmtDate(h.due_at)}</b>
        </div>
        {isStudent && (
          <div className="kv">
            <span>Status</span>
            <b>{data.submission?.status || "assigned"}</b>
          </div>
        )}
        {h.instructions && <p className="hw-instructions">{h.instructions}</p>}
      </div>

      {isStudent && (
        <div className="card">
          {data.submission?.status === "reviewed" ? (
            <>
              <h3>Teacher review</h3>
              <p className="muted small" style={{ marginTop: 0 }}>
                Marks: <b>{data.submission.marks ?? "—"}</b>
                {data.submission.feedback ? ` · ${data.submission.feedback}` : ""}
              </p>
            </>
          ) : data.submission?.status === "submitted" ? (
            <p className="muted small" style={{ margin: 0 }}>
              Submitted. Waiting for your teacher to review it.
            </p>
          ) : (
            <>
              <h3>Finished your homework?</h3>
              <p className="muted small" style={{ marginTop: 0 }}>
                Read the assigned pages and complete the work in your copy. Then mark it as done.
              </p>
              <button disabled={busy} onClick={submit}>
                {busy ? "Submitting…" : "Mark as done"}
              </button>
            </>
          )}
        </div>
      )}

      <div className="card hw-pdf-card">
        <div className="section-head">
          <h3>{h.material_title || "Homework PDF"}</h3>
          {material && <span className="muted small">Teacher's marks are shown on the page.</span>}
        </div>
        {material ? (
          <HomeworkPdf material={material} initialPage={firstPage(h.pages)} pages={h.pages} />
        ) : (
          <p className="muted small" style={{ margin: 0 }}>
            No PDF attached. Follow the instructions above.
          </p>
        )}
      </div>

      {manager && (
        <div className="card">
          <div className="section-head">
            <h3>Students ({(data.students || []).length})</h3>
          </div>
          {(data.students || []).length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              No students assigned.
            </p>
          ) : (
            <div className="hw-sub-list">
              {data.students.map((row) => (
                <GradeRow key={row.student_id} homeworkId={h.id} row={row} onSaved={load} />
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
