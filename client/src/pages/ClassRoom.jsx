import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { api, getToken } from "../api";
import { useAuth } from "../auth";
import ClassRecorder from "../components/ClassRecorder";
import Icon from "../components/Icon";
import JitsiRoom from "../components/JitsiRoom";
import RecitationPanel from "../components/RecitationPanel";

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
  const [startingClass, setStartingClass] = useState(false);
  const [roomStarted, setRoomStarted] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const joinedRef = useRef(false);
  const recorderRef = useRef(null);
  const recorderCardRef = useRef(null);
  const extendAskedRef = useRef(false);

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
    setRoomStarted(false);
    setStartingClass(false);
    setConfirmEnd(false);
    extendAskedRef.current = false;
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
  const classTeacher = user.role === "teacher" && c.teacher_id === user.id;
  const ended = c.status === "ended";
  const showStartGate = classTeacher && c.status === "scheduled" && !roomStarted;
  const canSeeRoom =
    data.jitsiDomain && c.room_name && (isManager || data.attendance || data.canJoin);
  const showFrame = canSeeRoom && !ended;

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

  async function startClassAndRecord() {
    setError("");
    setStartingClass(true);
    try {
      const started = recorderRef.current ? await recorderRef.current.start() : false;
      if (!started) {
        setError(
          "Recording did not start. Allow screen share and microphone, or choose “Join without recording” if you cannot record today."
        );
        return;
      }
      setRoomStarted(true);
    } finally {
      setStartingClass(false);
    }
  }

  function joinWithoutRecording() {
    setError("");
    setRoomStarted(true);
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
      <div className="page-actions">
        <div>
          <div className="btn-row">
            <span className={`status-pill ${c.status === "live" ? "live" : c.status === "ended" ? "completed" : "pending"}`}>
              {c.status === "live" ? "Live" : c.status === "ended" ? "Completed" : "Pending"}
            </span>
            <span className="badge">{c.type === "one_on_one" ? "1-on-1" : "Batch"}</span>
          </div>
          <h2 style={{ marginTop: 8 }}>{c.title}</h2>
          <div className="muted">
            {c.course_title} · {fmt(c.scheduled_at)} · {c.duration_min} min
            {c.duration_min > 30 ? ` (30 + ${c.duration_min - 30} extra)` : ""}
          </div>
        </div>
        <div className="btn-row">
          {theater && isManager && (
            <button
              className="btn light"
              onClick={() => recorderCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              <Icon name="circle" size={11} style={{ verticalAlign: "0", marginRight: 4 }} />
              Recorder
            </button>
          )}
          {showFrame && (
            <button className="btn light" onClick={() => setTheater((t) => !t)}>
              {theater ? (
                <>
                  <Icon name="minimize" size={15} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                  Smaller view
                </>
              ) : (
                <>
                  <Icon name="maximize" size={15} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                  Bigger view
                </>
              )}
            </button>
          )}
          {showFrame && (
            <a
              className="btn light"
              href={roomUrl(data.jitsiDomain, c.room_name, user.name)}
              target="_blank"
              rel="noreferrer"
            >
              Open in new tab
            </a>
          )}
          <Link className="btn light" to="/classes">
            Back
          </Link>
          {isManager && showFrame && (
            <button className="danger" disabled={ending} onClick={() => setConfirmEnd(true)}>
              {ending ? "Ending..." : (
                <>
                  <Icon name="square" size={11} style={{ verticalAlign: "0", marginRight: 5 }} />
                  End class
                </>
              )}
            </button>
          )}
          {isManager && (
            <Link className="btn light" to={`/classes/${c.id}/edit`}>
              Edit
            </Link>
          )}
        </div>
      </div>

      {error && <div className="alert">{error}</div>}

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
            {showStartGate ? (
              <div className="room-state">
                <span className="room-state-icon">
                  <Icon name="monitor" size={28} strokeWidth={1.6} />
                </span>
                <h3>Start class and recording</h3>
                <p className="muted small">
                  This class is recorded from the start and saved automatically when you end it. Chrome will ask you
                  to choose a screen or tab, so tick <b>Share system audio</b> and allow the microphone.
                </p>
                <div className="btn-row">
                  <button className="btn" disabled={startingClass} onClick={startClassAndRecord}>
                    {startingClass ? "Starting…" : "Start class & record"}
                  </button>
                  <button className="btn light" disabled={startingClass} onClick={joinWithoutRecording}>
                    Join without recording
                  </button>
                </div>
                <p className="muted small" style={{ marginBottom: 0 }}>
                  Recording is required for the academy archive. If the browser blocks screen sharing, use “Record in a
                  new tab” from the recorder card after joining.
                </p>
              </div>
            ) : ended ? (
              <div className="room-state">
                <span className="room-state-icon">
                  <Icon name="checkCircle" size={28} strokeWidth={1.6} />
                </span>
                <h3>Class completed</h3>
                <p className="muted small">
                  This class is complete. You can view the recording and attendance below.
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
                  {isManager && (
                    <Link
                      className="btn light small"
                      to={`/recordings/new?course_id=${c.course_id}&class_id=${c.id}`}
                    >
                      + Add recording
                    </Link>
                  )}
                </div>
              </div>
            ) : meeting === "left" ? (
              <div className="room-state">
                <span className="room-state-icon">
                  <Icon name="logout" size={26} strokeWidth={1.6} />
                </span>
                <h3>You left the meeting</h3>
                <p className="muted small">
                  You left the call. Join again — the class is still running.
                </p>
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

          <div className="room-side">
            {isManager && (
              <div ref={recorderCardRef}>
                <ClassRecorder
                  ref={recorderRef}
                  cls={c}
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

            <RecitationPanel classId={c.id} user={user} isManager={isManager} />

            <div className="card">
              <h3>Class info</h3>
              <div className="kv">
                <span>Course</span>
                <b>{c.course_title}</b>
              </div>
              <div className="kv">
                <span>Teacher</span>
                <b>{c.teacher_name}</b>
              </div>
              <div className="kv">
                <span>Room</span>
                <b className="small">{c.room_name}</b>
              </div>
              <div className="kv">
                <span>Duration</span>
                <b>
                  {c.duration_min} min
                  {c.duration_min > 30 ? ` (incl. ${c.duration_min - 30} extra)` : ""}
                </b>
              </div>
              <div className="kv">
                <span>Server</span>
                <b className="small">{data.jitsiDomain}</b>
              </div>
            </div>

            <div className="card">
              <h3>Camera / Mic</h3>
              {!deviceTest && (
                <p className="muted small" style={{ marginTop: 0 }}>
                  If the mic/camera do not work after joining, test them here first. In the browser address bar, click the lock
                  icon → Camera/Microphone → <b>Allow</b>, then reload the page.
                </p>
              )}
              {deviceTest === "testing" && <p className="muted small">Checking devices…</p>}
              {deviceTest && deviceTest !== "testing" && (
                <div className={`alert ${deviceTest.ok ? "okbox" : ""}`} style={{ marginTop: 0 }}>
                  {deviceTest.ok ? (
                    <>
                      <b>Mic and camera ready</b>
                      <div className="muted small">
                        {deviceTest.audio} mic · {deviceTest.video} camera
                        {deviceTest.names?.length ? ` — ${deviceTest.names.join(", ")}` : ""}
                      </div>
                    </>
                  ) : (
                    <>
                      <b>Device problem:</b> {deviceTest.name}
                      <div className="muted small">
                        {deviceTest.micOnly
                          ? "The mic works but no camera was found. If your laptop has no built-in camera, keep the camera off in Jitsi and use the mic only."
                          : "The browser blocked permission. Click the lock icon in the address bar → Camera/Microphone → Allow, or check Windows Settings → Privacy → Camera/Microphone."}
                      </div>
                    </>
                  )}
                </div>
              )}
              <button className="btn light small" onClick={testDevices} disabled={deviceTest === "testing"}>
                Test mic &amp; camera
              </button>
            </div>

            {["meet.jit.si", "meet.element.io"].includes(data.jitsiDomain) && (
              <div className="alert" style={{ marginTop: 0 }}>
                <b>Note:</b> this is a public fallback server. Self-host Jitsi on your own domain for permanent,
                unbranded classes with no meeting limit.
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
                <p className="muted small">No recordings for this class yet.</p>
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

            {isManager && (
              <div className="card">
                <h3>Attendance</h3>
                {!attLoaded ? (
                  <p className="muted small">Loading attendance...</p>
                ) : attendance.length === 0 ? (
                  <p className="muted small">No enrolled students.</p>
                ) : null}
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
              </div>
            )}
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
