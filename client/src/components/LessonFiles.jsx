import { useEffect, useRef, useState } from "react";
import { api, uploadLessonFile } from "../api";
import Icon from "./Icon";

const KIND_LABEL = { pdf: "PDF", image: "Image", video: "Video" };

function fileSize(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function LessonFiles({ lessonId, canManage }) {
  const [files, setFiles] = useState(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState(null);
  const inputRef = useRef(null);

  async function load() {
    try {
      const data = await api(`/lessons/${lessonId}/files`);
      setFiles(data.files || []);
    } catch (e) {
      setError(e.message);
      setFiles([]);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  function choose(event) {
    const file = event.target.files?.[0] || null;
    setPicked(file);
    setProgress(0);
    if (file) setTitle(file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 160));
  }

  async function submit(event) {
    event.preventDefault();
    if (!picked) return;
    setUploading(true);
    setError("");
    try {
      await uploadLessonFile(lessonId, picked, { title: title.trim() || picked.name }, setProgress);
      setOpen(false);
      setPicked(null);
      setTitle("");
      setProgress(0);
      if (inputRef.current) inputRef.current.value = "";
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function remove(file) {
    if (!window.confirm(`Remove "${file.title}" from this lesson?`)) return;
    setError("");
    try {
      await api(`/lessons/${lessonId}/files/${file.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <div className="lesson-files">
      {files === null ? (
        <p className="muted small" style={{ margin: 0 }}>
          Loading files…
        </p>
      ) : files.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {canManage
            ? "No files yet. Add PDF notes, an image or a video for this lesson."
            : "No files for this lesson yet."}
        </p>
      ) : (
        <div className="material-list">
          {files.map((file) => (
            <div className="material-row" key={file.id}>
              <span className="material-icon">
                <Icon name={file.kind === "video" ? "playSquare" : file.kind === "image" ? "folder" : "book"} size={15} />
              </span>
              <span className="material-info">
                <b>{file.title}</b>
                <span className="muted small">
                  {KIND_LABEL[file.kind] || "File"}
                  {file.file_size ? ` · ${fileSize(file.file_size)}` : ""}
                </span>
              </span>
              <div className="btn-row">
                <a
                  className="btn small light"
                  href={file.file_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {file.kind === "video" ? "Play" : "Open"}
                </a>
                {canManage && (
                  <button className="small danger" type="button" onClick={() => remove(file)}>
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <div className="alert" style={{ marginTop: 8 }}>{error}</div>}

      {canManage && !open && (
        <button className="small light" type="button" onClick={() => setOpen(true)}>
          <Icon name="plus" size={14} /> Add PDF, image or video
        </button>
      )}

      {canManage && open && (
        <form className="lesson-file-form" onSubmit={submit}>
          <label>File</label>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
            onChange={choose}
          />
          <label>Title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
            placeholder="Lesson notes"
          />
          {uploading && <progress value={progress} max={100} style={{ width: "100%" }} />}
          <div className="btn-row">
            <button className="small" disabled={!picked || uploading}>
              {uploading ? `Uploading… ${progress}%` : "Upload file"}
            </button>
            <button
              className="small light"
              type="button"
              disabled={uploading}
              onClick={() => {
                setOpen(false);
                setPicked(null);
                setTitle("");
                setError("");
                if (inputRef.current) inputRef.current.value = "";
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
