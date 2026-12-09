import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

const pad = (n) => String(n).padStart(2, "0");

function utcTimeToLocal(time) {
  const [h, m] = String(time || "00:00:00").split(":").map(Number);
  const d = new Date();
  d.setUTCHours(h || 0, m || 0, 0, 0);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localTimeToStartAt(time) {
  const [h, m] = String(time || "00:00").split(":").map(Number);
  const d = new Date();
  d.setHours(h || 0, m || 0, 0, 0);
  return d.toISOString().slice(0, 19).replace("T", " ");
}

export default function ClassAssignmentForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const navigate = useNavigate();

  const [courses, setCourses] = useState([]);
  const [students, setStudents] = useState([]);
  const [form, setForm] = useState({
    student_id: "",
    course_id: "",
    title: "",
    time: "17:00",
  });
  const [locking, setLocking] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api("/courses"), api("/teachers/students")])
      .then(([courseData, studentData]) => {
        setCourses(courseData.courses || []);
        setStudents(studentData.students || []);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!editing) return;
    api("/class-assignments")
      .then((d) => {
        const a = (d.assignments || []).find((x) => String(x.id) === String(id));
        if (!a) throw new Error("Daily class not found.");
        setForm({
          student_id: String(a.student_id),
          course_id: String(a.course_id),
          title: a.title,
          time: utcTimeToLocal(a.start_time),
        });
        setLocking(true);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLocking(false));
  }, [editing, id]);

  const courseIdsForStudent = useMemo(() => {
    const student = students.find((s) => String(s.id) === String(form.student_id));
    if (!student?.course_ids) return new Set();
    return new Set(
      String(student.course_ids)
        .split(",")
        .map((v) => Number(v))
        .filter(Boolean)
    );
  }, [students, form.student_id]);

  const availableCourses = useMemo(() => {
    if (editing) return courses;
    if (!form.student_id) return courses;
    return courses.filter((c) => courseIdsForStudent.has(Number(c.id)));
  }, [courses, courseIdsForStudent, editing, form.student_id]);

  function update(key) {
    return (e) => {
      const value = e.target.value;
      setForm((prev) => {
        const next = { ...prev, [key]: value };
        if (key === "student_id") {
          const student = students.find((s) => String(s.id) === String(value));
          const ids = new Set(
            String(student?.course_ids || "")
              .split(",")
              .map((v) => Number(v))
              .filter(Boolean)
          );
          if (!ids.has(Number(next.course_id))) next.course_id = "";
        }
        if (key === "course_id") {
          const course = courses.find((c) => String(c.id) === String(value));
          if (course && !next.title.trim()) next.title = `${course.title} — Daily Class`;
        }
        return next;
      });
    };
  }

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = {
        student_id: Number(form.student_id),
        course_id: Number(form.course_id),
        title: form.title,
        start_at: localTimeToStartAt(form.time),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      };
      if (editing) await api(`/class-assignments/${id}`, { method: "PUT", body });
      else await api("/class-assignments", { method: "POST", body });
      navigate("/classes");
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit daily class" : "Assign a daily class"}</h2>
      </div>

      {error && <div className="alert">{error}</div>}

      {user.role !== "teacher" ? (
        <div className="alert">Only a teacher can assign a daily class.</div>
      ) : (
        <form className="form-grid" onSubmit={onSubmit}>
          <label>Student</label>
          <select
            value={form.student_id}
            onChange={update("student_id")}
            required
            disabled={editing || locking}
          >
            <option value="">Select student</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} — {s.email}
              </option>
            ))}
          </select>

          <label>Course</label>
          <select
            value={form.course_id}
            onChange={update("course_id")}
            required
            disabled={editing || locking || !availableCourses.length}
          >
            <option value="">Select course</option>
            {availableCourses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          {!editing && form.student_id && availableCourses.length === 0 && (
            <div className="alert">
              This student is not enrolled in any of your active courses. Approve the enrollment first.
            </div>
          )}

          <label>Class title</label>
          <input
            value={form.title}
            onChange={update("title")}
            required
            minLength={3}
            placeholder="Nazira — Daily Recitation"
          />

          <label>Daily start time (your local time)</label>
          <input type="time" value={form.time} onChange={update("time")} required />

          <div className="alert info" style={{ marginTop: 10 }}>
            <b>The same time every day.</b> The server creates that day&apos;s class room automatically, rings both
            teacher and student at the start, and sends a reminder in Messages. Every class is 30 minutes; the teacher
            can add 5, 10 or 15 minutes from the class screen. Nothing needs to be started manually.
          </div>

          <button disabled={busy || locking || !form.student_id || !form.course_id || !form.title.trim()}>
            {busy ? "Saving…" : editing ? "Save changes" : "Assign daily class"}
          </button>
        </form>
      )}
    </div>
  );
}
