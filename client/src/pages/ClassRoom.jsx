import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { api, getToken } from "../api";
import { useAuth } from "../auth";
import ClassRecorder from "../components/ClassRecorder";
import ClassMaterialPanel from "../components/ClassMaterialPanel";
import Icon from "../components/Icon";
import JitsiRoom from "../components/JitsiRoom";
import RecitationPanel from "../components/RecitationPanel";
import SafetyMonitor from "../components/SafetyMonitor";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const fmt = (d) =>
  toUtcDate(d).toLocaleString("en-GB", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function roomUrl(domain, room, name) {
  const hash = [
    `userInfo.displayName="${encodeURIComponent(name)}"`,
    "config.prejoinPageEnabled=false",
    "config.disableDeepLinking=true",
    "config.startWithAudioMuted=false",
    "config.startWithVideoMuted=false",
    "interfaceConfig.SHOW_JITSI_WATERMARK=false",
    "interfaceConfig.MOBILE_APP_PROMO=false",
  ].join("&");
  return `https://${domain}/${room}#${hash}`;
}

export default function ClassRoom() {
  const { id } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [attendance, setAttendance] = useState([]);
  const [attLoaded, setAttLoaded] = useState(false);
  const [recordings, setRecordings] = useState([]);
  const [busyStudent, setBusyStudent] = useState(null);
  const [meeting, setMeeting] = useState("loading"); // loading | live | left
  const [roomKey, setRoomKey] = useState(0);
  const [ending, setEnding] = useState(false);
  const [theater, setTheater] = useState(false);
  const [deviceTest, setDeviceTest] = useState(null); // null | "testing" | {ok,...}
  const [reschedule, setReschedule] = useState(null);
  const [extendPrompt, setExtendPrompt] = useState(false);
  const [extending, setExtending] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [tab, setTab] = useState("pdf");
  const [recPhase, setRecPhase] = useState("idle");
  const joinedRef = useRef(false);
  const recorderRef = useRef(null);
  const extendAskedRef = useRef(false);
  const autoRecTriedRef = useRef(false);

  async function load() {
    try {
      const d = await api(`/classes/${id}`);
      setData(d);
      if (d.class && (user.role === "admin" || (user.role === "teacher" && d.class.teacher_id === user.id))) {
        const a = await api(`/classes/${id}/attendance`);
        setAttendance(a.attendance);
        setAttLoaded(true);
      }
      if (d.class) {
        const r = await api(`/recordings?class_id=${id}`);
        setRecordings(r.recordings || []);
        api(`/classes/${id}/reschedule`)
          .then((x) => setReschedule(x.request))
          .catch(() => {});
      }
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    setTab("pdf");
    setConfirmEnd(false);
    extendAskedRef.current = false;
    autoRecTriedRef.current = false;
    setExtendPrompt(false);
  }, [id]);

  // Check every 20s whether the class ended (students leave when the teacher ends it)
  useEffect(() => {
    const timer = setInterval(() => {
      load();
    }, 20000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // student auto-marks attendance once when joining
  useEffect(() => {
    if (!data || user.role !== "student") return;
    if (!data.inWindow || data.attendance || joinedRef.current) return;
    joinedRef.current = true;
    (async () => {
      setJoining(true);
      try {
        await api(`/classes/${id}/join`, { method: "POST" });
        await load();
      } catch (e) {
        setError(e.message);
      } finally {
        setJoining(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // Teacher: one minute before the end, offer "End class" or "Extend".
  useEffect(() => {
    const cls = data?.class;
    if (!cls) return undefined;
    const isClassTeacher = user.role === "teacher" && cls.teacher_id === user.id;
    if (!isClassTeacher || ["ended", "cancelled"].includes(cls.status) || extendAskedRef.current) return undefined;

    const endMs = toUtcDate(cls.scheduled_at).getTime() + cls.duration_min * 60000;
    const tick = () => {
      const now = Date.now();
      if (now >= endMs - 60000 && now <= endMs + 120000) {
        extendAskedRef.current = true;
        setExtendPrompt(true);
      }
    };
    tick();
    const timer = setInterval(tick, 5000);
    return () => clearInterval(timer);
  }, [data, user.role, user.id]);

  // Recording starts automatically when the teacher joins from the class ring
  // (the click keeps browser activation). If the browser blocks screen share,
  // the recorder card still offers a one-click start and never blocks the class.
  useEffect(() => {
    const cls = data?.class;
    if (!cls || user.role !== "teacher" || cls.teacher_id !== user.id || autoRecTriedRef.current) return undefined;
    if (["ended", "cancelled"].includes(cls.status)) return undefined;
    const startMs = toUtcDate(cls.scheduled_at).getTime();
    const now = Date.now();
    if (now < startMs - 30 * 60000 || now > startMs + cls.duration_min * 60000) return undefined;
    if (!navigator.userActivation?.isActive) return undefined;
    autoRecTriedRef.current = true;
    const timer = setTimeout(() => {
      try {
        recorderRef.current?.start?.();
      } catch {
        // The recorder card shows the fallback.
      }
    }, 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, user.role, user.id]);

  async function mark(studentId, status) {
    setBusyStudent(studentId);
    try {
      await api(`/classes/${id}/attendance/${studentId}`, { method: "PATCH", body: { status } });
      const a = await api(`/classes/${id}/attendance`);
      setAttendance(a.attendance);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyStudent(null);
    }
  }

  if (error && !data) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading class...</div>;

  const c = data.class;
  const isManager = user.role === "admin" || (user.role === "teacher" && c.teacher_id === user.id);
  const isClassTeacher = user.role === "teacher" && c.teacher_id === user.id;
  const ended = c.status === "ended";
  const canSeeRoom =
    data.jitsiDomain && c.room_name && (isManager || data.attendance || data.canJoin);
  const showFrame = canSeeRoom && !ended;
  const tabs = [
    ["pdf", "Class PDF"],
    ["recitation", "Recitation"],
    ...(isClassTeacher ? [["recording", "Recording"]] : []),
    ["info", "Info"],
  ];

  async function onJitsiJoined() {
    setMeeting("live");
    if (isManager && c.status === "scheduled") {
      try {
        await api(`/classes/${c.id}/status`, { method: "PATCH", body: { status: "live" } });
        await load();
      } catch {
        // A failed status update must not interrupt the class
      }
    }
  }

  async function endClass() {
    setConfirmEnd(false);
    setEnding(true);
    setExtendPrompt(false);
    extendAskedRef.current = true;
    // Stop first and wait for the recorder to finalise its file so the full
    // class is captured before the meeting closes. Never wait forever.
    try {
      await Promise.race([
        Promise.resolve(recorderRef.current?.stop?.()).catch(() => false),
        new Promise((resolve) => setTimeout(resolve, 15000)),
      ]);
    } catch {
      // A recorder problem must never block ending the class.
    }
    try {
      await api(`/classes/${c.id}/status`, { method: "PATCH", body: { status: "ended" } });
      setMeeting("left");
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setEnding(false);
    }
  }

  async function reopenClass() {
    setEnding(true);
    try {
      await api(`/classes/${c.id}/status`, { method: "PATCH", body: { status: "live" } });
      setMeeting("loading");
      setRoomKey((k) => k + 1);
      extendAskedRef.current = false;
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setEnding(false);
    }
  }

  async function extendClass(minutes) {
    setExtending(true);
    try {
      await api(`/classes/${c.id}/extend`, { method: "POST", body: { minutes } });
      setExtendPrompt(false);
      extendAskedRef.current = false;
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setExtending(false);
    }
  }

  function rejoin() {
    setMeeting("loading");
    setRoomKey((k) => k + 1);
  }

  async function testDevices() {
    setDeviceTest("testing");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      const audio = stream.getAudioTracks().length;
      const video = stream.getVideoTracks().length;
      const names = [...stream.getAudioTracks(), ...stream.getVideoTracks()].map((t) => t.label);
      stream.getTracks().forEach((t) => t.stop());
      setDeviceTest({ ok: true, audio, video, names });
    } catch (e) {
      let micOnly = false;
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        micOnly = s.getAudioTracks().length > 0;
        s.getTracks().forEach((t) => t.stop());
      } catch {
        // No microphone either
      }
      setDeviceTest({ ok: false, micOnly, name: e.name, message: e.message });
    }
  }

  return (
    <>
      <div className="page-actions class-head">
        <div className="class-head-main">
          <h2>{c.title}</h2>
          <div className="class-meta">
            <span className={`status-pill ${c.status === "live" ? "live" : c.status === "ended" ? "completed" : "pending"}`}>
              {c.status === "live" ? "Live" : c.status === "ended" ? "Completed" : "Pending"}
            </span>
            <span>{c.course_title}</span>
            <span className="class-meta-dot" aria-hidden="true" />
            <span>{fmt(c.scheduled_at)}</span>
            <span className="class-meta-dot" aria-hidden="true" />
            <span>
              {c.duration_min} min
              {c.duration_min > 30 ? ` (incl. ${c.duration_min - 30} extra)` : ""}
            </span>
          </div>
        </div>
        <div className="btn-row class-head-actions">
          {isClassTeacher && recPhase === "recording" && (
            <button type="button" className="rec-pill" onClick={() => setTab("recording")}>
              <i /> Recording
            </button>
          )}
          {showFrame && (
            <button className="btn light small" onClick={() => setTheater((t) => !t)}>
              {theater ? "Smaller view" : "Bigger view"}
            </button>
          )}
          {isManager && showFrame && (
            <button className="danger small" disabled={ending} onClick={() => setConfirmEnd(true)}>
              {ending ? "Ending..." : "End class"}
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

      {user.role === "student" && (
        <SafetyMonitor classId={c.id} active={c.status === "live" && Boolean(data.attendance)} />
      )}

      {confirmEnd && (
        <div className="card">
          <h3>End this class?</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            The recording is saved first, then the meeting closes and students see “class completed”.
          </p>
          <div className="btn-row">
            <button className="danger" disabled={ending} onClick={endClass}>
              {ending ? "Saving recording..." : "Yes, end class"}
            </button>
            <button className="btn light" disabled={ending} onClick={() => setConfirmEnd(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {joining && <div className="card muted">Marking attendance...</div>}

      {!canSeeRoom && (
        <div className="card lock">
          <h3>Room cannot be opened</h3>
          <p className="muted">
            {user.role === "student"
              ? "You can join from 30 minutes before the class until 30 minutes after it ends."
              : "The class was cancelled or the room is unavailable."}
          </p>
        </div>
      )}

      {canSeeRoom && (
        <div className={`class-room${theater ? " theater" : ""}`}>
          <div className="room-frame">
            {ended ? (
              <div className="room-state">
                <span className="room-state-icon">
                  <Icon name="checkCircle" size={28} strokeWidth={1.6} />
                </span>
                <h3>Class completed</h3>
                <p className="muted small">
                  Recordings and attendance are under the tabs below.
                </p>
                <div className="btn-row">
                  {isManager && (
                    <button className="btn light small" disabled={ending} onClick={reopenClass}>
                      {ending ? "Opening..." : "Reopen class"}
                    </button>
                  )}
                  <Link className="btn light small" to="/classes">
                    Classes
                  </Link>
                </div>
              </div>
            ) : meeting === "left" ? (
              <div className="room-state">
                <span className="room-state-icon">
                  <Icon name="logout" size={26} strokeWidth={1.6} />
                </span>
                <h3>You left the meeting</h3>
                <p className="muted small">The class is still running.</p>
                <div className="btn-row">
                  <button className="btn small" onClick={rejoin}>
                    Join again
                  </button>
                  {isManager && (
                    <button className="small danger" disabled={ending} onClick={() => setConfirmEnd(true)}>
                      {ending ? "Ending..." : "End class"}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <JitsiRoom
                key={roomKey}
                domain={data.jitsiDomain}
                roomName={c.room_name}
                displayName={user.name}
                onJoined={onJitsiJoined}
                onLeft={() => setMeeting("left")}
                onRecord={() => recorderRef.current?.toggle()}
              />
            )}
          </div>

          <div className="class-tabs" role="tablist" aria-label="Class sections">
            {tabs.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                className={`class-tab${tab === value ? " active" : ""}`}
                onClick={() => setTab(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className={`class-tab-panel${tab === "pdf" ? "" : " tab-hidden"}`} role="tabpanel">
            <ClassMaterialPanel classId={c.id} user={user} isManager={isManager} />
          </div>

          <div className={`class-tab-panel${tab === "recitation" ? "" : " tab-hidden"}`} role="tabpanel">
            <RecitationPanel classId={c.id} user={user} isManager={isManager} />
          </div>

          {isClassTeacher && (
            <div className={`class-tab-panel${tab === "recording" ? "" : " tab-hidden"}`} role="tabpanel">
              <ClassRecorder
                ref={recorderRef}
                cls={c}
                onPhase={setRecPhase}
                onSaved={async () => {
                  try {
                    const r = await api(`/recordings?class_id=${id}`);
                    setRecordings(r.recordings || []);
                  } catch {
                    // Keep the saved recording even if refreshing the list fails
                  }
                }}
              />
            </div>
          )}

          <div className={`class-tab-panel${tab === "info" ? "" : " tab-hidden"}`} role="tabpanel">
            <div className="info-stack">

                <div className="card">
                  <h3>Class details</h3>
                  <div className="kv">
                    <span>Course</span>
                    <b>{c.course_title}</b>
                  </div>
                  <div className="kv">
                    <span>Teacher</span>
                    <b>{c.teacher_name}</b>
                  </div>
                  {c.student_id && data.class.student_name && (
                    <div className="kv">
                      <span>Student</span>
                      <b>{data.class.student_name}</b>
                    </div>
                  )}
                  <div className="kv">
                    <span>Time</span>
                    <b className="small">{fmt(c.scheduled_at)}</b>
                  </div>
                  <div className="kv">
                    <span>Duration</span>
                    <b>
                      {c.duration_min} min
                      {c.duration_min > 30 ? ` (incl. ${c.duration_min - 30} extra)` : ""}
                    </b>
                  </div>
                  <div className="kv">
                    <span>Room</span>
                    <b className="small">{c.room_name}</b>
                  </div>
                  {showFrame && (
                    <div className="btn-row" style={{ marginTop: 14 }}>
                      <a
                        className="btn light small"
                        href={roomUrl(data.jitsiDomain, c.room_name, user.name)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open call in a new tab
                      </a>
                    </div>
                  )}
                </div>

                {isManager && (
                  <div className="card">
                    <h3>Attendance</h3>
                    {!attLoaded ? (
                      <p className="muted small">Loading attendance...</p>
                    ) : attendance.length === 0 ? (
                      <p className="muted small">No enrolled students.</p>
                    ) : (
                      <div className="att-list">
                        {attendance.map((s) => (
                          <div className="att-row" key={s.student_id}>
                            <div>
                              <b>{s.name}</b>
                              <div className="muted small">
                                {s.status === "not_marked" ? "not marked" : s.status}
                              </div>
                            </div>
                            <div className="btn-row">
                              <button
                                className="small ok"
                                disabled={busyStudent === s.student_id}
                                onClick={() => mark(s.student_id, "present")}
                              >
                                P
                              </button>
                              <button
                                className="small danger"
                                disabled={busyStudent === s.student_id}
                                onClick={() => mark(s.student_id, "absent")}
                              >
                                A
                              </button>
                              <button
                                className="small light"
                                disabled={busyStudent === s.student_id}
                                onClick={() => mark(s.student_id, "late")}
                              >
                                L
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {user.role === "student" && (
                  <div className="card">
                    <h3>Your attendance</h3>
                    {data.attendance ? (
                      <>
                        <span className={`badge st-${data.attendance.status === "present" ? "active" : "pending"}`}>
                          {data.attendance.status}
                        </span>
                        <p className="muted small">
                          Marked: {new Date(data.attendance.joined_at).toLocaleTimeString("en-GB")}
                        </p>
                      </>
                    ) : (
                      <p className="muted small">Not marked yet. Join during the class.</p>
                    )}
                  </div>
                )}

                <div className="card">
                  <div className="section-head">
                    <h3>Recordings</h3>
                    {isManager && (
                      <Link
                        className="btn light small"
                        to={`/recordings/new?course_id=${c.course_id}&class_id=${c.id}`}
                      >
                        + Add
                      </Link>
                    )}
                  </div>
                  {recordings.length === 0 ? (
                    <p className="muted small" style={{ margin: 0 }}>
                      No recordings for this class yet.
                    </p>
                  ) : (
                    <div className="rec-mini">
                      {recordings.map((r) => (
                        <div key={r.id} className="rec-mini-row">
                          <a
                            className="rec-mini-thumb"
                            href={r.watch_url || r.youtube_url || "#"}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {r.youtube_id ? (
                              <img src={`https://img.youtube.com/vi/${r.youtube_id}/mqdefault.jpg`} alt="" loading="lazy" />
                            ) : (
                              <span className="rec-mini-ph">
                                <Icon name="play" size={15} />
                              </span>
                            )}
                          </a>
                          <div className="rec-mini-info">
                            <a href={r.watch_url || r.youtube_url || "#"} target="_blank" rel="noreferrer">
                              <b>{r.title}</b>
                            </a>
                            <span className="muted small">
                              {r.source === "upload" ? `MP4${r.is_audio ? " audio" : ""} · ` : "YouTube · "}
                              {r.duration_min
                                ? `${r.duration_min} min`
                                : new Date(r.created_at).toLocaleDateString("en-GB")}
                            </span>
                          </div>
                          {r.source === "upload" && r.id && (
                            <a
                              className="btn light small"
                              href={`/api/recordings/${r.id}/download?token=${encodeURIComponent(getToken() || "")}`}
                              download
                              title="Download MP4"
                            >
                              <Icon name="download" size={14} />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {reschedule && (
                  <div className="card">
                    <h3>Reschedule request</h3>
                    <p className="muted small" style={{ marginTop: 0 }}>
                      {reschedule.status === "pending"
                        ? "Waiting for your teacher to accept."
                        : `Your teacher marked this request as ${reschedule.status}.`}
                      <br />
                      Requested time: <b>{fmt(reschedule.requested_time)}</b>
                    </p>
                    <span
                      className={`status-pill ${
                        reschedule.status === "accepted"
                          ? "completed"
                          : reschedule.status === "pending"
                            ? "pending"
                            : "cancelled"
                      }`}
                    >
                      {reschedule.status}
                    </span>
                  </div>
                )}

                <div className="card">
                  <h3>Camera and mic</h3>
                  <p className="muted small" style={{ marginTop: 0 }}>
                    Use this test if your camera or microphone does not work after joining.
                  </p>
                  {deviceTest === "testing" && <p className="muted small">Checking devices…</p>}
                  {deviceTest && deviceTest !== "testing" && (
                    <div className={`alert ${deviceTest.ok ? "okbox" : ""}`} style={{ marginTop: 0 }}>
                      {deviceTest.ok ? (
                        <>
                          <b>Camera and mic ready</b>
                          <div className="muted small">
                            {deviceTest.audio} mic · {deviceTest.video} camera
                          </div>
                        </>
                      ) : (
                        <>
                          <b>Device problem:</b> {deviceTest.name}
                          <div className="muted small">
                            {deviceTest.micOnly
                              ? "The mic works but no camera was found. Keep the camera off in the call."
                              : "Allow camera and microphone from the lock icon in the address bar, then try again."}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                  <button className="btn light small" onClick={testDevices} disabled={deviceTest === "testing"}>
                    Test camera and mic
                  </button>
                </div>

                {["meet.jit.si", "meet.element.io"].includes(data.jitsiDomain) && (
                  <p className="muted small" style={{ margin: 0 }}>
                    This class runs on a public Jitsi server. Self-hosted Jitsi is the production setup.
                  </p>
                )}
              </div>
            </div>
        </div>
      )}

      {extendPrompt && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <motion.div
            className="extend-card"
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <h3>Class time is almost over</h3>
            <p className="muted small">
              The 30 minutes are nearly finished. End the class now, or give your student extra time.
              Any extra time is recorded with the class.
            </p>
            <div className="btn-row">
              <button className="danger" disabled={extending} onClick={() => { setExtendPrompt(false); setConfirmEnd(true); }}>
                {ending ? "Ending…" : "End class"}
              </button>
              <button className="light" disabled={extending} onClick={() => setExtendPrompt(false)}>
                Not now
              </button>
            </div>
            <div className="extend-grid">
              {[5, 10, 15].map((m) => (
                <button key={m} disabled={extending} onClick={() => extendClass(m)}>
                  +{m} min
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </>
  );
}
