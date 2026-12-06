import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, getToken } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icon";

const fmtSize = (bytes) => {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${Math.round(b / (1024 * 1024))} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
};

export default function Recordings() {
  const { user } = useAuth();
  const [recordings, setRecordings] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const data = await api("/recordings");
      setRecordings(data.recordings);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function remove(r) {
    if (!window.confirm(`Delete "${r.title}" recording?`)) return;
    try {
      await api(`/recordings/${r.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const canManage = user.role === "admin" || user.role === "teacher";

  return (
    <>
      <div className="page-actions">
        <div>
          <h2>Recordings</h2>
          <div className="muted small">Class replay — students can watch it later.</div>
        </div>
        {canManage && (
          <Link className="btn" to="/recordings/new">
            + Add recording
          </Link>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      {canManage && (
        <div className="card rec-help">
          <b>Two ways to add a recording:</b>
          <ul>
            <li>
              <b>Record in a live class</b> — click the record button in the class toolbar (or the
              side panel's “Start recording”). The full class appears here as <b>MP4</b> and can be downloaded.
            </li>
            <li>
              <b>YouTube unlisted link</b> — upload the video to YouTube as unlisted, then paste the link into
              "+ Add recording".
            </li>
          </ul>
          <span className="muted small">Students can only view recordings for courses they are enrolled in.</span>
        </div>
      )}

      {loading ? (
        <div className="card muted">Loading recordings...</div>
      ) : recordings.length === 0 ? (
        <div className="card muted">No recordings yet.</div>
      ) : (
        <div className="rec-grid">
          {recordings.map((r) => {
            const watch = r.watch_url || r.youtube_url || r.file_url;
            return (
              <div className="rec-card" key={r.id}>
                <a
                  className="thumb"
                  href={watch || "#"}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Watch ${r.title}`}
                >
                  {r.youtube_id ? (
                    <img
                      src={`https://img.youtube.com/vi/${r.youtube_id}/mqdefault.jpg`}
                      alt=""
                      loading="lazy"
                    />
                  ) : r.source === "upload" && r.file_url && !r.is_audio ? (
                    <>
                      <video
                        className="rec-thumb-video"
                        src={`${r.file_url}#t=0.5`}
                        preload="metadata"
                        muted
                        playsInline
                      />
                      <span className="rec-play rec-play-overlay">
                        <Icon name="play" size={34} />
                        <small>{r.file_ext ? r.file_ext.toUpperCase() : "MP4"}</small>
                      </span>
                    </>
                  ) : (
                    <span className="rec-play">
                      <Icon name="play" size={30} />
                      <small>{r.source === "upload" ? "Recorded audio" : "No preview"}</small>
                    </span>
                  )}
                </a>
                <div className="rec-body">
                  <div className="rec-title-row">
                    <b>{r.title}</b>
                    <span className={`badge ${r.source === "upload" ? "role-teacher" : "role-student"}`}>
                      {r.source === "upload"
                        ? `MP4${r.is_audio ? " audio" : ""}`
                        : "YouTube"}
                    </span>
                  </div>
                  <div className="muted small">
                    {r.course_title}
                    {r.class_title ? ` · ${r.class_title}` : ""}
                    {r.lesson_title ? ` · ${r.lesson_title}` : ""}
                  </div>
                  <div className="rec-meta">
                    <span>
                      {new Date(r.created_at).toLocaleDateString("en-GB")}
                      {r.duration_min ? ` · ${r.duration_min} min` : ""}
                      {r.file_size ? ` · ${fmtSize(r.file_size)}` : ""}
                    </span>
                    <span className="muted small">{r.created_by_name || ""}</span>
                  </div>
                  <div className="card-actions">
                    {watch ? (
                      <a className="btn small" href={watch} target="_blank" rel="noreferrer">
                        {r.source === "upload" ? "Play" : "Watch"}
                      </a>
                    ) : (
                      <span className="muted small">Video unavailable</span>
                    )}
                    {r.source === "upload" && (
                      <a
                        className="btn light small"
                        href={`/api/recordings/${r.id}/download?token=${encodeURIComponent(getToken() || "")}`}
                        download
                        title={`Download ${r.file_ext ? r.file_ext.toUpperCase() : "video"}`}
                      >
                        <Icon name="download" size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                        Download
                      </a>
                    )}
                    {canManage && (
                      <>
                        <Link className="btn light small" to={`/recordings/${r.id}/edit`}>
                          Edit
                        </Link>
                        <button className="small danger" onClick={() => remove(r)}>
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
