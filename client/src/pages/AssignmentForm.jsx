import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";

export default function AssignmentForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();

  const [courses, setCourses] = useState([]);
  const [form, setForm] = useState({
    course_id: "",
    title: "",
    description: "",
    due_date: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/courses")
      .then((d) => setCourses(d.courses || []))
      .catch((e) => setError(e.message));

    if (editing) {
      api(`/assignments/${id}`)
        .then((d) => {
          const a = d.assignment;
          setForm({
            course_id: String(a.course_id || ""),
            title: a.title,
            description: a.description || "",
            due_date: a.due_date ? String(a.due_date).slice(0, 10) : "",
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
        description: form.description,
        due_date: form.due_date || null,
      };
      if (editing) {
        await api(`/assignments/${id}`, { method: "PUT", body });
        navigate(`/assignments/${id}`);
      } else {
        const res = await api("/assignments", { method: "POST", body });
        navigate(`/assignments/${res.id}`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit assignment" : "New tilawat assignment"}</h2>
        <Link className="btn light" to="/assignments">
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
          placeholder="Surah Al-Ikhlas tilawat"
        />

        <label>Instructions</label>
        <textarea
          rows={4}
          value={form.description}
          onChange={update("description")}
          placeholder="Which surah, how many verses, how should it be recorded..."
        />

        <label>Due date (optional)</label>
        <input type="date" value={form.due_date} onChange={update("due_date")} />

        <button disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : "Create assignment"}</button>
      </form>
    </div>
  );
}
