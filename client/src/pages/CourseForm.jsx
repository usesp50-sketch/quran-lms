import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

export default function CourseForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    title: "",
    description: "",
    level: "beginner",
    teacher_id: "",
  });
  const [teachers, setTeachers] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user.role === "admin") {
      api("/courses/teachers")
        .then((d) => setTeachers(d.teachers))
        .catch(() => {});
    }

    if (editing) {
      api(`/courses/${id}`)
        .then((d) => {
          if (!d.canManage) {
            setError("You can only edit your own courses.");
            return;
          }
          setForm({
            title: d.course.title,
            description: d.course.description || "",
            level: d.course.level,
            teacher_id: d.course.teacher_id || "",
          });
        })
        .catch((e) => setError(e.message));
    }
  }, [id, editing, user.role]);

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = {
        title: form.title,
        description: form.description,
        level: form.level,
      };
      if (user.role === "admin") body.teacher_id = form.teacher_id || null;

      if (editing) {
        await api(`/courses/${id}`, { method: "PUT", body });
        navigate(`/courses/${id}`);
      } else {
        const res = await api("/courses", { method: "POST", body });
        navigate(`/courses/${res.id}`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit course" : "New course"}</h2>
        <Link className="btn light" to={editing ? `/courses/${id}` : "/courses"}>
          Back
        </Link>
      </div>

      {error && <div className="alert">{error}</div>}

      <form className="form-grid" onSubmit={onSubmit}>
        <label>Course title</label>
        <input value={form.title} onChange={update("title")} required minLength={3} placeholder="Nazira Quran — Level 1" />

        <label>Description</label>
        <textarea
          rows={4}
          value={form.description}
          onChange={update("description")}
          placeholder="Course goal, target level, etc."
        />

        <label>Level</label>
        <select value={form.level} onChange={update("level")}>
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>

        {user.role === "admin" && (
          <>
            <label>Teacher</label>
            <select value={form.teacher_id} onChange={update("teacher_id")}>
              <option value="">No teacher</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </>
        )}

        <button disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : "Create course"}</button>
      </form>
    </div>
  );
}
