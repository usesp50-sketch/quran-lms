import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

export default function QuizForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const navigate = useNavigate();

  const [courses, setCourses] = useState([]);
  const [form, setForm] = useState({
    course_id: "",
    title: "",
    description: "",
    time_limit_min: 0,
    passing_score: 50,
    is_published: false,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/courses")
      .then((d) => setCourses(d.courses || []))
      .catch((e) => setError(e.message));

    if (editing) {
      api(`/quizzes/${id}`)
        .then((d) => {
          const q = d.quiz;
          setForm({
            course_id: String(q.course_id || ""),
            title: q.title,
            description: q.description || "",
            time_limit_min: q.time_limit_min,
            passing_score: q.passing_score,
            is_published: Boolean(q.is_published),
          });
        })
        .catch((e) => setError(e.message));
    }
  }, [id, editing]);

  const update = (key) => (e) =>
    setForm({ ...form, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = {
        course_id: Number(form.course_id),
        title: form.title,
        description: form.description,
        time_limit_min: Number(form.time_limit_min),
        passing_score: Number(form.passing_score),
        is_published: form.is_published,
      };
      if (editing) {
        await api(`/quizzes/${id}`, { method: "PUT", body });
        navigate(`/quizzes/${id}`);
      } else {
        const res = await api("/quizzes", { method: "POST", body });
        navigate(`/quizzes/${res.id}`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit quiz" : "New quiz"}</h2>
        <Link className="btn light" to="/quizzes">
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
          placeholder="Surah Al-Fatiha quiz"
        />

        <label>Description</label>
        <textarea
          rows={3}
          value={form.description}
          onChange={update("description")}
          placeholder="Instructions / what will be covered"
        />

        <label>Time limit (minutes, 0 = no limit)</label>
        <input
          type="number"
          min={0}
          max={180}
          value={form.time_limit_min}
          onChange={update("time_limit_min")}
        />

        <label>Passing score (%)</label>
        <input
          type="number"
          min={0}
          max={100}
          value={form.passing_score}
          onChange={update("passing_score")}
        />

        <label className="check-row">
          <input type="checkbox" checked={form.is_published} onChange={update("is_published")} />
          Publish (visible to students)
        </label>

        <button disabled={busy}>
          {busy ? "Saving..." : editing ? "Save changes" : "Create quiz"}
        </button>
      </form>

      {!editing && (
        <p className="muted small" style={{ marginTop: 12 }}>
          After creating the quiz, you can add questions on the next page.
        </p>
      )}

      {editing && user.role === "teacher" && (
        <p className="muted small" style={{ marginTop: 12 }}>
          Go to the quiz detail page to add or edit questions.
        </p>
      )}
    </div>
  );
}
