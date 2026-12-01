import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const toLocalInput = (d) => {
  const date = toUtcDate(d);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export default function ClassForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const navigate = useNavigate();

  const [courses, setCourses] = useState([]);
  const [form, setForm] = useState({
    course_id: "",
    title: "",
    type: "batch",
    scheduled_at: "",
    duration_min: 40,
    status: "scheduled",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/courses")
      .then((d) => {
        const list = user.role === "admin" ? d.courses.filter((c) => c.teacher_id) : d.courses;
        setCourses(list);
      })
      .catch((e) => setError(e.message));

    if (editing) {
      api(`/classes/${id}`)
        .then((d) => {
          const c = d.class;
          setForm({
            course_id: c.course_id || "",
            title: c.title,
            type: c.type,
            scheduled_at: toLocalInput(c.scheduled_at),
            duration_min: c.duration_min,
            status: c.status,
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
        course_id: Number(form.course_id),
        title: form.title,
        type: form.type,
        scheduled_at: form.scheduled_at
          ? new Date(form.scheduled_at).toISOString().slice(0, 19).replace("T", " ")
          : form.scheduled_at,
        duration_min: Number(form.duration_min),
        status: form.status,
      };
      if (editing) {
        await api(`/classes/${id}`, { method: "PUT", body });
        navigate("/classes");
      } else {
        const res = await api("/classes", { method: "POST", body });
        navigate(`/classes/${res.id}`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit class" : "Schedule class"}</h2>
        <Link className="btn light" to="/classes">
          Back
        </Link>
      </div>

      {error && <div className="alert">{error}</div>}

      {courses.length === 0 && !editing && (
        <div className="alert">
          A class requires a course with an assigned teacher. Create a course or assign a teacher first.
        </div>
      )}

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

        <label>Class title</label>
        <input value={form.title} onChange={update("title")} required minLength={3} placeholder="Nazira — Lesson 4" />

        <label>Type</label>
        <select value={form.type} onChange={update("type")}>
          <option value="batch">Batch</option>
          <option value="one_on_one">One-on-one</option>
        </select>

        <label>Date &amp; time</label>
        <input type="datetime-local" value={form.scheduled_at} onChange={update("scheduled_at")} required />

        <label>Duration (minutes)</label>
        <input
          type="number"
          min={10}
          max={240}
          value={form.duration_min}
          onChange={update("duration_min")}
          required
        />

        {editing && (
          <>
            <label>Status</label>
            <select value={form.status} onChange={update("status")}>
              <option value="scheduled">Scheduled</option>
              <option value="live">Live</option>
              <option value="ended">Ended</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </>
        )}

        <button disabled={busy || (!editing && courses.length === 0)}>
          {busy ? "Saving..." : editing ? "Save changes" : "Schedule class"}
        </button>
      </form>
    </div>
  );
}
