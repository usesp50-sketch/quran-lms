import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, uploadRecording } from "../api";

const MAX_VIDEO = 1024 * 1024 * 1024;
const fmtSize = (bytes) => {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
};

export default function RecordingForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [courses, setCourses] = useState([]);
  const [classes, setClasses] = useState([]);
  const [lessons, setLessons] = useState([]);
  const [form, setForm] = useState({
    course_id: "",
    class_id: "",
    lesson_id: "",
    title: "",
    youtube_url: "",
    duration_min: "",
  });
  const [mode, setMode] = useState("youtube");
  const [current, setCurrent] = useState(null);
  const [videoFile, setVideoFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadLessons(courseId) {
    if (!courseId) return setLessons([]);
    try {
      const d = await api(`/courses/${courseId}`);
      setLessons(d.lessons || []);
    } catch {
      setLessons([]);
    }
  }

  useEffect(() => {
    async function init() {
      try {
        const [courseData, classData] = await Promise.all([api("/courses"), api("/classes")]);
        setCourses(courseData.courses);
        setClasses(classData.classes || []);

        if (editing) {
          const rec = await api(`/recordings/${id}`);
          const r = rec.recording;
          setCurrent(r);
          setMode(r.source === "upload" ? "upload" : "youtube");
          setForm({
            course_id: String(r.course_id || ""),
            class_id: String(r.class_id || ""),
            lesson_id: String(r.lesson_id || ""),
            title: r.title,
            youtube_url: r.youtube_url || "",
            duration_min: r.duration_min || "",
          });
          await loadLessons(r.course_id);
        } else {
          const courseId = params.get("course_id") || "";
          setForm((f) => ({
            ...f,
            course_id: courseId,
            class_id: params.get("class_id") || "",
          }));
          if (courseId) await loadLessons(courseId);
        }
      } catch (e) {
        setError(e.message);
      }
    }
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, editing]);

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function onCourseChange(e) {
    const courseId = e.target.value;
    setForm({ ...form, course_id: courseId, class_id: "", lesson_id: "" });
    await loadLessons(courseId);
  }

  function onFileChange(e) {
    setError("");
    const file = e.target.files?.[0] || null;
    if (file && file.size > MAX_VIDEO) {
      setError("The video is larger than 1 GB. Make a shorter clip or upload it to YouTube as unlisted and paste the link.");
      e.target.value = "";
      setVideoFile(null);
      return;
    }
    setVideoFile(file);
  }

  async function onSubmit(e) {
    e.preventDefault();
    setError("");

    if (!editing && mode === "upload" && !videoFile) {
      setError("Please select a video file (or choose YouTube link mode).");
      return;
    }

    setBusy(true);
    setProgress(0);
    try {
      if (editing) {
        const body = {
          title: form.title,
          duration_min: form.duration_min ? Number(form.duration_min) : null,
        };
        if (mode === "youtube" && form.youtube_url) body.youtube_url = form.youtube_url;
        await api(`/recordings/${id}`, { method: "PUT", body });
      } else if (mode === "upload") {
        const meta = {
          course_id: form.course_id,
          class_id: form.class_id || "",
          lesson_id: form.lesson_id || "",
          title: form.title,
          duration_min: form.duration_min || "",
        };
        await uploadRecording(videoFile, meta, setProgress);
      } else {
        await api("/recordings", {
          method: "POST",
          body: {
            course_id: Number(form.course_id),
            class_id: form.class_id ? Number(form.class_id) : null,
            lesson_id: form.lesson_id ? Number(form.lesson_id) : null,
            title: form.title,
            youtube_url: form.youtube_url,
            duration_min: form.duration_min ? Number(form.duration_min) : null,
          },
        });
      }
      navigate("/recordings");
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const courseClasses = classes.filter((c) => String(c.course_id) === String(form.course_id));
  const isUploadedCurrent = editing && current?.source === "upload";

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit recording" : "Add recording"}</h2>
        <Link className="btn light" to="/recordings">
          Back
        </Link>
      </div>

      {error && <div className="alert">{error}</div>}

      <form className="form-grid" onSubmit={onSubmit}>
        <label>Course</label>
        <select value={form.course_id} onChange={onCourseChange} required disabled={editing}>
          <option value="">Select course</option>
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>

        <label>Class (optional)</label>
        <select value={form.class_id} onChange={update("class_id")} disabled={editing || !form.course_id}>
          <option value="">No class</option>
          {courseClasses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>

        <label>Lesson (optional)</label>
        <select value={form.lesson_id} onChange={update("lesson_id")} disabled={editing || !form.course_id}>
          <option value="">No lesson</option>
          {lessons.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title}
            </option>
          ))}
        </select>

        <label>Title</label>
        <input value={form.title} onChange={update("title")} required minLength={3} placeholder="Lesson 4 — recording" />

        {!editing && (
          <>
            <label>Recording source</label>
            <div className="seg">
              <button
                type="button"
                className={mode === "youtube" ? "active" : ""}
                onClick={() => setMode("youtube")}
              >
                YouTube link (unlisted)
              </button>
              <button
                type="button"
                className={mode === "upload" ? "active" : ""}
                onClick={() => setMode("upload")}
              >
                Video upload
              </button>
            </div>
          </>
        )}

        {mode === "youtube" && (
          <>
            <label>YouTube link (unlisted)</label>
            <input
              value={form.youtube_url}
              onChange={update("youtube_url")}
              required={!editing}
              placeholder="https://youtu.be/xxxxxxxxxxx"
            />
            <p className="muted small" style={{ margin: 0 }}>
              Keep the video <b>Unlisted</b> on YouTube — only people with the link can watch it.
            </p>
          </>
        )}

        {mode === "upload" && !editing && (
          <>
            <label>Video file (max 1 GB — webm / mp4 / mov / mkv)</label>
            <input type="file" accept="video/webm,video/mp4,video/quicktime,video/x-matroska,video/ogg" onChange={onFileChange} />
            {videoFile && (
              <p className="muted small" style={{ margin: 0 }}>
                Selected: <b>{videoFile.name}</b> · {fmtSize(videoFile.size)}
              </p>
            )}
          </>
        )}

        {isUploadedCurrent && (
          <p className="muted small" style={{ margin: 0 }}>
            This recording is uploaded to the server ({fmtSize(Number(current.file_size || 0))}). To replace the video,
            delete it and add a new one.{" "}
            <a className="link" href={current.file_url} target="_blank" rel="noreferrer">
              View current video
            </a>
          </p>
        )}

        <label>Duration (minutes, optional)</label>
        <input
          type="number"
          min={1}
          max={600}
          value={form.duration_min}
          onChange={update("duration_min")}
          placeholder="40"
        />

        {busy && mode === "upload" && !editing && (
          <div className="progress">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
            <span>{progress}%</span>
          </div>
        )}

        <button disabled={busy}>
          {busy ? (mode === "upload" && !editing ? `Uploading ${progress}%...` : "Saving...") : editing ? "Save changes" : "Add recording"}
        </button>
      </form>
    </div>
  );
}
