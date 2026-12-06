import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icon";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const fmtTime = (d) =>
  toUtcDate(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const fmtDay = (d) => toUtcDate(d).toLocaleDateString("en-GB", { day: "2-digit" });
const fmtMonth = (d) =>
  toUtcDate(d).toLocaleDateString("en-GB", { month: "short" }).toUpperCase();
const fmtFull = (d) =>
  toUtcDate(d).toLocaleString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const statusClass = (status) =>
  status === "live" ? "live" : status === "ended" ? "completed" : status === "cancelled" ? "cancelled" : "pending";
const statusLabel = (status) =>
  status === "live" ? "Live" : status === "ended" ? "Completed" : status === "cancelled" ? "Cancelled" : "Pending";

const hoursUntil = (d) => (toUtcDate(d).getTime() - Date.now()) / 3600000;

function toLocalInput(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function ClassCard({ c, user, canManage, cutoffHours, onDelete, onReschedule }) {
  const pending = ["scheduled", "live"].includes(c.status);
  const waiting = c.reschedule_status === "pending";
  const canAsk =
    user.role === "student" &&
    c.status === "scheduled" &&
    !waiting &&
    hoursUntil(c.scheduled_at) >= cutoffHours;
  return (
    <div className="class-card">
      <div className="class-date">
        <b>{fmtDay(c.scheduled_at)}</b>
        <small>{fmtMonth(c.scheduled_at)}</small>
      </div>

      <div className="class-body">
        <div className="title">
          {c.title} <span className={`status-pill ${statusClass(c.status)}`}>{statusLabel(c.status)}</span>
          {waiting && <span className="status-pill pending">Reschedule pending</span>}
          {c.reschedule_status === "accepted" && <span className="status-pill completed">Rescheduled</span>}
        </div>
        <div className="meta">
          <span>{c.course_title || "Quran class"}</span>
          <span>·</span>
          <span>{fmtFull(c.scheduled_at)}</span>
          <span>·</span>
          <span>{c.duration_min} min</span>
          {user.role !== "teacher" && c.teacher_name && (
            <>
              <span>·</span>
              <span>{c.teacher_name}</span>
            </>
          )}
          {canManage && c.enrolled_count !== undefined && (
            <>
              <span>·</span>
              <span>
                {c.present_count}/{c.enrolled_count} present
              </span>
            </>
          )}
          {user.role === "student" && c.attendance_status && (
            <>
              <span>·</span>
              <span>{c.attendance_status.replace("_", " ")}</span>
            </>
          )}
        </div>
      </div>

      <div className="class-actions">
        <Link className={`btn small${c.status === "live" ? "" : " light"}`} to={`/classes/${c.id}`}>
          {c.status === "live" ? "Join now" : "Open"}
        </Link>
        {canAsk && (
          <button className="small light" onClick={() => onReschedule(c)}>
            Reschedule
          </button>
        )}
        {canManage && pending && (
          <Link className="btn light small" to={`/classes/${c.id}/edit`}>
            Edit
          </Link>
        )}
        {canManage && (
          <button className="small danger" onClick={() => onDelete(c)}>
            Delete
          </button>
        )}
      </div>
    </div>
  );
}

export default function Classes() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [classes, setClasses] = useState([]);
  const [requests, setRequests] = useState([]);
  const [cutoffHours, setCutoffHours] = useState(4);
  const [tab, setTab] = useState("pending");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rescheduleFor, setRescheduleFor] = useState(null);
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");

  const canManage = user.role === "admin" || user.role === "teacher";

  async function load() {
    try {
      const data = await api("/classes");
      setClasses(data.classes || []);
      if (data.cutoffHours) setCutoffHours(data.cutoffHours);
      if (canManage) {
        const r = await api("/classes/reschedule/requests");
        setRequests(r.requests || []);
        if (r.cutoffHours) setCutoffHours(r.cutoffHours);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function remove(c) {
    if (!window.confirm(`Delete "${c.title}" class?`)) return;
    try {
      await api(`/classes/${c.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  function openReschedule(c) {
    setRescheduleFor(c);
    setReason("");
    setNewTime(toLocalInput(toUtcDate(c.scheduled_at).getTime() + 24 * 3600000));
  }

  async function submitReschedule(e) {
    e.preventDefault();
    if (!rescheduleFor || !newTime) return;
    setBusy(true);
    setError("");
    try {
      await api(`/classes/${rescheduleFor.id}/reschedule`, {
        method: "POST",
        body: {
          requested_time: new Date(newTime).toISOString().slice(0, 19).replace("T", " "),
          reason,
        },
      });
      setRescheduleFor(null);
      setNotice("Reschedule request sent. Your teacher will accept or reject it.");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function decide(request, status) {
    setBusy(true);
    try {
      await api(`/classes/reschedule/${request.id}`, {
        method: "PATCH",
        body: { status },
      });
      setNotice(status === "accepted" ? "Class rescheduled." : "Request rejected.");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const pending = useMemo(
    () =>
      classes
        .filter((c) => ["scheduled", "live"].includes(c.status))
        .sort((a, b) => toUtcDate(a.scheduled_at) - toUtcDate(b.scheduled_at)),
    [classes]
  );
  const done = useMemo(
    () =>
      classes
        .filter((c) => !["scheduled", "live"].includes(c.status))
        .sort((a, b) => toUtcDate(b.scheduled_at) - toUtcDate(a.scheduled_at)),
    [classes]
  );
  const rows = tab === "pending" ? pending : tab === "done" ? done : [...pending, ...done];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Classes</h2>
          <p>Every class is 30 minutes. Join on time — you will get a ring and a reminder.</p>
        </div>
        {canManage && (
          <Link className="btn" to="/classes/new">
            + Schedule class
          </Link>
        )}
      </div>

      {error && <div className="alert">{error}</div>}
      {notice && <div className="alert info">{notice}</div>}

      {canManage && requests.length > 0 && (
        <section className="section-card" style={{ marginBottom: 16 }}>
          <div className="section-head">
            <h3>Reschedule requests</h3>
            <span className="badge st-pending">{requests.length} waiting</span>
          </div>
          <div className="data-list">
            {requests.map((r) => (
              <div className="data-row" key={r.id}>
                <div className="main">
                  <b>{r.student_name}</b>
                  <small>
                    {r.class_title} · now {fmtFull(r.class_time)} → wants {fmtFull(r.requested_time)}
                  </small>
                  {r.reason && <small>“{r.reason}”</small>}
                </div>
                <div className="btn-row">
                  <button className="small" disabled={busy} onClick={() => decide(r, "accepted")}>
                    Accept
                  </button>
                  <button className="small light" disabled={busy} onClick={() => decide(r, "rejected")}>
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="seg-tabs" style={{ marginBottom: 16 }}>
        <button className={tab === "pending" ? "active" : ""} onClick={() => setTab("pending")}>
          Pending {pending.length ? `· ${pending.length}` : ""}
        </button>
        <button className={tab === "done" ? "active" : ""} onClick={() => setTab("done")}>
          Completed
        </button>
        <button className={tab === "all" ? "active" : ""} onClick={() => setTab("all")}>
          All
        </button>
      </div>

      {loading ? (
        <div className="card muted">Loading classes…</div>
      ) : rows.length === 0 ? (
        <div className="section-card empty">
          <span className="empty-ic">
            <Icon name="calendar" size={34} />
          </span>
          {tab === "done" ? "No completed classes yet." : "No classes here yet."}
          {canManage && (
            <div style={{ marginTop: 14 }}>
              <Link className="btn" to="/classes/new">
                Schedule the first class
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="class-list">
          {rows.map((c) => (
            <ClassCard
              key={c.id}
              c={c}
              user={user}
              canManage={canManage}
              cutoffHours={cutoffHours}
              onDelete={remove}
              onReschedule={openReschedule}
            />
          ))}
        </div>
      )}

      {rescheduleFor && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3>Request a reschedule</h3>
            <p>
              {rescheduleFor.title} · currently {fmtFull(rescheduleFor.scheduled_at)}. Your teacher must
              accept. Requests close {cutoffHours} hours before the class.
            </p>
            <form className="form-grid" onSubmit={submitReschedule}>
              <label>New date &amp; time</label>
              <input
                type="datetime-local"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                required
              />
              <label>Reason (optional)</label>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. school exam"
                maxLength={255}
              />
              <div className="btn-row" style={{ marginTop: 16 }}>
                <button disabled={busy}>{busy ? "Sending…" : "Send request"}</button>
                <button type="button" className="light" onClick={() => setRescheduleFor(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
