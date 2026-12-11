import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import LessonFiles from "../components/LessonFiles";

const emptyLesson = { title: "", content: "", video_url: "", sort_order: 0 };

export default function CourseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(emptyLesson);
  const [editId, setEditId] = useState(null);
  const [editForm, setEditForm] = useState(emptyLesson);

  async function load() {
    try {
      setData(await api(`/courses/${id}`));
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function enroll() {
    setBusy(true);
    setError("");
    try {
      await api("/enrollments", { method: "POST", body: { course_id: Number(id) } });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addLesson(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/courses/${id}/lessons`, { method: "POST", body: form });
      setForm(emptyLesson);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(lesson) {
    setEditId(lesson.id);
    setEditForm({
      title: lesson.title,
      content: lesson.content || "",
      video_url: lesson.video_url || "",
      sort_order: lesson.sort_order || 0,
    });
  }

  async function saveEdit(lessonId) {
    setBusy(true);
    setError("");
    try {
      await api(`/lessons/${lessonId}`, { method: "PUT", body: editForm });
      setEditId(null);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteLesson(lesson) {
    if (!window.confirm(`Delete lesson "${lesson.title}"?`)) return;
    setError("");
    try {
      await api(`/lessons/${lesson.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  async function removeCourse() {
    if (!window.confirm("Delete the whole course? This cannot be undone.")) return;
    try {
      await api(`/courses/${id}`, { method: "DELETE" });
      navigate("/courses");
    } catch (err) {
      setError(err.message);
    }
  }

  if (error && !data) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading course...</div>;

  const { course, lessons, canManage, enrolled, enrollment } = data;

  return (
    <>
      <div className="page-actions">
        <div>
          <span className={`badge lvl-${course.level}`}>{course.level}</span>
          <h2 style={{ marginTop: 8 }}>{course.title}</h2>
          <div className="muted">Teacher: {course.teacher_name || "Not assigned"}</div>
        </div>
        <div className="btn-row">
          {canManage && (
            <>
              <Link className="btn light" to={`/courses/${course.id}/edit`}>
                Edit course
              </Link>
              <button className="danger" onClick={removeCourse}>
                Delete
              </button>
            </>
          )}
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="card">
        <p className="muted" style={{ whiteSpace: "pre-wrap", margin: 0 }}>
          {course.description || "No description."}
        </p>
      </div>

      {user.role === "student" && !enrolled && (
        <div className="card lock">
          <h3>
            {enrollment?.status === "pending"
              ? "Enrollment pending approval"
              : enrollment?.status === "rejected"
              ? "Enrollment rejected"
              : "Lessons locked"}
          </h3>
          <p className="muted">
            {enrollment?.status === "pending"
              ? "Lessons will appear here once the admin approves your enrollment."
              : enrollment?.status === "rejected"
              ? "You can send another request."
              : "Enroll in this course to view its lessons."}
          </p>
          {enrollment?.status !== "pending" && (
            <button className="gold" disabled={busy} onClick={enroll}>
              {enrollment?.status === "rejected" ? "Request again" : "Enroll now"}
            </button>
          )}
        </div>
      )}

      {(canManage || enrolled) && (
        <div className="section">
          <div className="section-head">
            <h2>Lessons ({lessons.length})</h2>
          </div>

          {lessons.length === 0 && <div className="card muted">No lessons yet.</div>}

          <div className="lesson-list">
            {lessons.map((l) => (
              <div className="lesson-card" key={l.id}>
                {editId === l.id ? (
                  <div className="lesson-edit">
                    <input
                      value={editForm.title}
                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                      placeholder="Lesson title"
                    />
                    <textarea
                      rows={3}
                      value={editForm.content}
                      onChange={(e) => setEditForm({ ...editForm, content: e.target.value })}
                      placeholder="Content"
                    />
                    <input
                      value={editForm.video_url}
                      onChange={(e) => setEditForm({ ...editForm, video_url: e.target.value })}
                      placeholder="Video URL (optional)"
                    />
                    <div className="btn-row">
                      <button className="small" disabled={busy} onClick={() => saveEdit(l.id)}>
                        Save
                      </button>
                      <button className="small light" onClick={() => setEditId(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="lesson-head">
                      <b>
                        {l.sort_order ? `${l.sort_order}. ` : ""}
                        {l.title}
                      </b>
                      {canManage && (
                        <div className="btn-row">
                          <button className="small light" onClick={() => startEdit(l)}>
                            Edit
                          </button>
                          <button className="small danger" onClick={() => deleteLesson(l)}>
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                    {l.content && <p className="muted lesson-content">{l.content}</p>}
                    {l.video_url && (
                      <a className="btn light small" href={l.video_url} target="_blank" rel="noreferrer">
                        Watch video
                      </a>
                    )}
                    <LessonFiles lessonId={l.id} canManage={canManage} />
                  </>
                )}
              </div>
            ))}
          </div>

          {canManage && (
            <form className="card form-grid" onSubmit={addLesson}>
              <h3>Add lesson</h3>
              <label>Title</label>
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
                minLength={3}
                placeholder="Lesson 3 — Madd"
              />
              <label>Content</label>
              <textarea
                rows={3}
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder="Lesson text / notes"
              />
              <label>Video URL (optional)</label>
              <input
                value={form.video_url}
                onChange={(e) => setForm({ ...form, video_url: e.target.value })}
                placeholder="https://youtu.be/..."
              />
              <label>Order</label>
              <input
                type="number"
                min={0}
                value={form.sort_order}
                onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })}
              />
              <button disabled={busy}>{busy ? "Saving..." : "Add lesson"}</button>
            </form>
          )}
        </div>
      )}
    </>
  );
}
