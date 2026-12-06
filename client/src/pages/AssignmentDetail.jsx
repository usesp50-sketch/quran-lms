import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, uploadSubmission } from "../api";
import Icon from "../components/Icon";

const fileUrl = (name) =>
  !name ? "" : /^https?:\/\//i.test(name) ? name : `/api/uploads/${name}`;

function audioNameFromBlob(blob) {
  const type = blob.type || "audio/webm";
  if (type.includes("mp4")) return "tilawat.m4a";
  if (type.includes("ogg")) return "tilawat.ogg";
  if (type.includes("mpeg")) return "tilawat.mp3";
  if (type.includes("wav")) return "tilawat.wav";
  return "tilawat.webm";
}

function GradeRow({ assignmentId, row, onSaved }) {
  const [marks, setMarks] = useState(row.marks ?? "");
  const [feedback, setFeedback] = useState(row.feedback ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api(`/assignments/${assignmentId}/submissions/${row.submission_id}/grade`, {
        method: "PATCH",
        body: { marks: Number(marks), feedback },
      });
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card grade-row">
      <div className="grade-head">
        <div>
          <b>{row.name}</b>
          <div className="muted small">{row.email}</div>
        </div>
        {row.submission_id ? (
          row.marks !== null && row.marks !== undefined ? (
            <span className="badge st-active">graded: {Number(row.marks)}/100</span>
          ) : (
            <span className="badge st-pending">awaiting grade</span>
          )
        ) : (
          <span className="badge st-rejected">not submitted</span>
        )}
      </div>

      {row.submission_id ? (
        <>
          <div className="audio-box">
            <audio controls preload="none" src={fileUrl(row.file_path)} />
            {row.text_answer && <p className="muted small">Note: {row.text_answer}</p>}
            <p className="muted small">
              Submitted {new Date(row.submitted_at).toLocaleString("en-GB")}
            </p>
          </div>

          {error && <div className="alert">{error}</div>}

          <div className="grade-inputs">
            <label>
              Marks (0-100)
              <input
                type="number"
                min={0}
                max={100}
                value={marks}
                onChange={(e) => setMarks(e.target.value)}
              />
            </label>
            <label className="grow">
              Feedback
              <input
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Makharij, tajweed, improvement..."
              />
            </label>
            <button
              className="small"
              disabled={busy || marks === "" || Number(marks) < 0 || Number(marks) > 100}
              onClick={save}
            >
              {busy ? "Saving..." : row.marks !== null && row.marks !== undefined ? "Update" : "Grade"}
            </button>
          </div>
        </>
      ) : (
        <p className="muted small">The student has not submitted a tilawat yet.</p>
      )}
    </div>
  );
}

export default function AssignmentDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [blob, setBlob] = useState(null);
  const [preview, setPreview] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const mediaRef = useRef(null);
  const chunksRef = useRef([]);
  const previewRef = useRef("");

  async function load() {
    try {
      const d = await api(`/assignments/${id}`);
      setData(d);
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
    return () => {
      if (mediaRef.current?.stream) {
        mediaRef.current.stream.getTracks().forEach((t) => t.stop());
      }
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function setPreviewUrl(url) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = url;
    setPreview(url);
  }

  async function startRecording() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Recording is not supported in this browser. Upload a file instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(
        (t) => MediaRecorder.isTypeSupported?.(t)
      );
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const out = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setBlob(out);
        setPreviewUrl(URL.createObjectURL(out));
        stream.getTracks().forEach((t) => t.stop());
        mediaRef.current = null;
        setRecording(false);
      };
      mediaRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError("Microphone permission was denied. Allow it in your browser or upload a file.");
      setRecording(false);
    }
  }

  function stopRecording() {
    if (mediaRef.current && mediaRef.current.state !== "inactive") mediaRef.current.stop();
  }

  function onFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^audio\//.test(file.type) && !/^video\/(webm|mp4)$/.test(file.type)) {
      setError("Please select an audio file.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError("File must be smaller than 25 MB.");
      return;
    }
    setError("");
    setBlob(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function submit(e) {
    e.preventDefault();
    if (!blob) {
      setError("Record audio or upload a file first.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const file = new File([blob], blob.name || audioNameFromBlob(blob), {
        type: blob.type || "audio/webm",
      });
      await uploadSubmission(id, file, { text_answer: note.trim() });
      setBlob(null);
      setPreviewUrl("");
      setNote("");
      await load();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (error && !data) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading assignment...</div>;

  const a = data.assignment;
  const sub = data.submission;
  const graded = sub && sub.marks !== null && sub.marks !== undefined;

  return (
    <>
      <div className="page-actions">
        <div>
          <h2>{a.title}</h2>
          <div className="muted">
            {a.course_title}
            {a.due_date ? ` · due ${new Date(a.due_date).toLocaleDateString("en-GB")}` : ""}
          </div>
        </div>
        <div className="btn-row">
          <Link className="btn light" to="/assignments">
            Back
          </Link>
          {data.canManage && (
            <Link className="btn light" to={`/assignments/${a.id}/edit`}>
              Edit
            </Link>
          )}
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

      {a.description && <div className="card muted">{a.description}</div>}

      {!data.canManage && sub && (
        <div className="card">
          <div className="section-head">
            <h3>Your submission</h3>
            {graded ? (
              <span className="badge st-active">{Number(sub.marks)}/100</span>
            ) : (
              <span className="badge st-pending">waiting for grading</span>
            )}
          </div>
          <div className="audio-box">
            <audio controls preload="none" src={fileUrl(sub.file_path)} />
            {sub.text_answer && <p className="muted small">Note: {sub.text_answer}</p>}
            <p className="muted small">
              Submitted {new Date(sub.submitted_at).toLocaleString("en-GB")}
            </p>
          </div>
          {graded && (
            <div className="feedback-box">
              <div className="kv">
                <span>Marks</span>
                <b>{Number(sub.marks)}/100</b>
              </div>
              <div className="kv">
                <span>Teacher feedback</span>
                <b>{sub.feedback || "—"}</b>
              </div>
              {sub.graded_at && (
                <p className="muted small">
                  Graded {new Date(sub.graded_at).toLocaleString("en-GB")}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {!data.canManage && !graded && (
        <form className="card record-card" onSubmit={submit}>
          <h3>{sub ? "Replace your tilawat" : "Record your tilawat"}</h3>
          <p className="muted small">
            Record directly from your browser (microphone permission required) or upload an audio file.
            Max 25 MB.
          </p>

          <div className="btn-row">
            {!recording ? (
              <button type="button" className="ok" onClick={startRecording}>
                <Icon name="circle" size={11} style={{ verticalAlign: "0", marginRight: 5 }} />
                Record
              </button>
            ) : (
              <button type="button" className="danger" onClick={stopRecording}>
                <Icon name="square" size={11} style={{ verticalAlign: "0", marginRight: 5 }} />
                Stop recording
              </button>
            )}
            {recording && <span className="badge st-rejected">recording...</span>}
            <label className="btn light small file-btn">
              Upload file
              <input type="file" accept="audio/*" onChange={onFile} hidden />
            </label>
          </div>

          {preview && (
            <div className="audio-box" style={{ marginTop: 12 }}>
              <audio controls src={preview} />
            </div>
          )}

          <label>Note (optional)</label>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Which surah and verses, and how many times to recite"
          />

          <button disabled={submitting || !blob}>
            {submitting ? "Uploading..." : sub ? "Replace submission" : "Submit tilawat"}
          </button>
        </form>
      )}

      {data.canManage && (
        <div className="section">
          <div className="section-head">
            <h3>Submissions ({(data.submissions || []).length})</h3>
          </div>
          <div className="grade-list">
            {(data.submissions || []).map((row) => (
              <GradeRow
                key={row.student_id}
                assignmentId={a.id}
                row={row}
                onSaved={load}
              />
            ))}
            {(data.submissions || []).length === 0 && (
              <div className="card muted">No enrolled students in this course.</div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
