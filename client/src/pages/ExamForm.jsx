import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";

export default function ExamForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();

  const [courses, setCourses] = useState([]);
  const [form, setForm] = useState({
    course_id: "",
    title: "",
    exam_date: "",
    total_marks: 100,
    type: "written",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/courses")
      .then((d) => setCourses(d.courses || []))
      .catch((e) => setError(e.message));

    if (editing) {
      api(`/exams/${id}`)
        .then((d) => {
          const ex = d.exam;
          setForm({
            course_id: String(ex.course_id || ""),
            title: ex.title,
            exam_date: ex.exam_date ? String(ex.exam_date).slice(0, 10) : "",
            total_marks: ex.total_marks,
            type: ex.type,
          });
        })
        .catch((e) => setError(e.message));
    }
  }, [id, editing]);

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = {
        course_id: Number(form.course_id),
        title: form.title,
        exam_date: form.exam_date || null,
        total_marks: Number(form.total_marks),
        type: form.type,
      };
      if (editing) {
        await api(`/exams/${id}`, { method: "PUT", body });
        navigate(`/exams/${id}`);
      } else {
        const res = await api("/exams", { method: "POST", body });
        navigate(`/exams/${res.id}`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit exam" : "New exam"}</h2>
        <Link className="btn light" to="/exams">
          Back
        </Link>
      </div>

      {error && <div className="alert">{error}</div>}

      <form className="form-grid" onSubmit={onSubmit}>
        <label>Course</label>
        <select value={form.course_id} onChange={update("course_id")} required disabled={editing}>
          <option value="">Select course</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>

        <label>Title</label>
        <input
          value={form.title}
          onChange={update("title")}
          required
          minLength={3}
          placeholder="Monthly test — Nazira"
        />

        <label>Exam date (optional)</label>
        <input type="date" value={form.exam_date} onChange={update("exam_date")} />

        <label>Total marks</label>
        <input
          type="number"
          min={1}
          max={1000}
          value={form.total_marks}
          onChange={update("total_marks")}
          required
        />

        <label>Type</label>
        <select value={form.type} onChange={update("type")}>
          <option value="written">Written</option>
          <option value="viva">Viva (oral)</option>
          <option value="tilawat">Tilawat</option>
        </select>

        <button disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : "Create exam"}</button>
      </form>
    </div>
  );
}
