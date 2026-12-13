import { useEffect, useState } from "react";
import { api } from "../api";
import Icon from "../components/Icon";

const fmt = (value) => {
  if (!value) return "";
  const date = new Date(String(value).endsWith("Z") ? value : `${String(value).replace(" ", "T")}Z`);
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function Safety() {
  const [words, setWords] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [status, setStatus] = useState("all");
  const [word, setWord] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadWords() {
    const d = await api("/safety/words");
    setWords(d.words || []);
  }

  async function loadAlerts(mode = status) {
    const suffix = mode === "all" ? "" : `?status=${mode}`;
    const d = await api(`/safety/alerts${suffix}`);
    setAlerts(d.alerts || []);
  }

  useEffect(() => {
    loadWords().catch((e) => setError(e.message));
    loadAlerts().catch((e) => setError(e.message));
    const timer = setInterval(() => loadAlerts().catch(() => {}), 20000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  async function addWord(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/safety/words", { method: "POST", body: { word } });
      setWord("");
      setNotice("Word added to the safety list.");
      await loadWords();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeWord(row) {
    if (!window.confirm(`Remove "${row.word}" from the safety list?`)) return;
    setError("");
    try {
      await api(`/safety/words/${row.id}`, { method: "DELETE" });
      await loadWords();
    } catch (e) {
      setError(e.message);
    }
  }

  async function markRead(row) {
    try {
      await api(`/safety/alerts/${row.id}`, { method: "PATCH", body: { status: "read" } });
      await loadAlerts();
    } catch (e) {
      setError(e.message);
    }
  }

  async function markAll() {
    setError("");
    try {
      await api("/safety/alerts/read-all", { method: "POST" });
      setNotice("All alerts marked as read.");
      await loadAlerts();
    } catch (e) {
      setError(e.message);
    }
  }

  const unread = alerts.filter((a) => a.status === "new").length;

  return (
    <>
      <div className="page-actions">
        <div>
          <h2>Class safety</h2>
          <p className="muted" style={{ margin: 0 }}>
            Words and phrases that must not be used in class. When a student's monitored speech matches one, an
            alert is saved with the class, student and sentence.
          </p>
        </div>
        {unread > 0 && (
          <button className="btn light" onClick={markAll}>
            Mark all read ({unread})
          </button>
        )}
      </div>

      {error && <div className="alert">{error}</div>}
      {notice && <div className="alert info">{notice}</div>}

      <div className="safety-grid">
        <div className="card">
          <div className="section-head">
            <h3>Flagged words ({words.length})</h3>
          </div>
          <form className="safety-word-form" onSubmit={addWord}>
            <input
              value={word}
              maxLength={80}
              onChange={(e) => setWord(e.target.value)}
              placeholder="Word or short phrase"
              required
              minLength={2}
            />
            <button disabled={busy || word.trim().length < 2}>Add word</button>
          </form>
          <p className="muted small">
            The list is checked against live class speech in English, Urdu and Arabic. Matching ignores
            capitalisation, accents and punctuation.
          </p>
          {words.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              No words added yet.
            </p>
          ) : (
            <div className="safety-word-list">
              {words.map((w) => (
                <div className="safety-word" key={w.id}>
                  <span>{w.word}</span>
                  <button
                    type="button"
                    className="btn light small"
                    title="Remove word"
                    onClick={() => removeWord(w)}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="section-head">
            <h3>Alerts</h3>
            <div className="segmented">
              {[
                ["all", "All"],
                ["new", "New"],
                ["read", "Read"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={status === value ? "active" : ""}
                  onClick={() => setStatus(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {alerts.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              No alerts in this view.
            </p>
          ) : (
            <div className="safety-alert-list">
              {alerts.map((a) => (
                <div className={`safety-alert${a.status === "new" ? " new" : ""}`} key={a.id}>
                  <div className="safety-alert-head">
                    <div>
                      <b className="text-danger">{a.matched_word}</b>
                      <div className="muted small">
                        {a.student_name || "Student"} · {a.class_title} · {fmt(a.created_at)}
                      </div>
                    </div>
                    <span className={`pill ${a.status === "new" ? "" : "green"}`}>{a.status}</span>
                  </div>
                  {a.snippet && <p className="safety-snippet">“{a.snippet}”</p>}
                  <div className="safety-alert-foot">
                    <span className="muted small">
                      {a.teacher_name ? `Teacher: ${a.teacher_name}` : ""}
                      {a.course_title ? ` · ${a.course_title}` : ""}
                      {a.source === "recitation" ? " · recitation" : " · class mic"}
                    </span>
                    {a.status === "new" && (
                      <button className="small light" onClick={() => markRead(a)}>
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
