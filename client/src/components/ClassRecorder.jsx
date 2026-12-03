import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { uploadRecording } from "../api";

const MAX_BYTES = 1024 * 1024 * 1024;

// Chromium is the only engine that can capture a browser tab (and its audio).
// Firefox and Safari can share a screen or window, but never a tab.
function browserInfo() {
  if (typeof navigator === "undefined") return { engine: "other", label: "Unknown browser" };
  const ua = navigator.userAgent || "";
  const ver = (re) => (ua.match(re) || [])[1] || "";
  if (/Edg\//.test(ua)) return { engine: "chromium", label: `Edge ${ver(/Edg\/(\d+)/)}` };
  if (/OPR\//.test(ua)) return { engine: "chromium", label: `Opera ${ver(/OPR\/(\d+)/)}` };
  if (/Firefox\//.test(ua)) return { engine: "firefox", label: `Firefox ${ver(/Firefox\/(\d+)/)}` };
  if (/Chrome\//.test(ua)) return { engine: "chromium", label: `Chrome ${ver(/Chrome\/(\d+)/)}` };
  if (/Safari\//.test(ua)) return { engine: "safari", label: `Safari ${ver(/Version\/(\d+)/)}` };
  return { engine: "other", label: "Unknown browser" };
}

const { engine: BROWSER, label: BROWSER_LABEL } = browserInfo();
const CAN_SHARE_TAB = BROWSER === "chromium";

// Prefer MP4 (Chrome 126+ MediaRecorder supports it).
// Otherwise record WebM; the server converts it to MP4 with ffmpeg.
function pickMime(audioOnly) {
  if (typeof MediaRecorder === "undefined") return "";
  const options = audioOnly
    ? ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"]
    : [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4;codecs=avc1,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ];
  return options.find((t) => MediaRecorder.isTypeSupported(t)) || "";
}

const pad = (n) => String(n).padStart(2, "0");
const clock = (s) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
const humanSize = (b) =>
  b >= 1024 * 1024 * 1024
    ? `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`
    : b >= 1024 * 1024
      ? `${(b / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(b / 1024))} KB`;

function friendlyError(e) {
  switch (e?.name) {
    case "NotAllowedError":
      return "Permission was cancelled (or blocked by the browser). Click Start again and choose Allow.";
    case "NotFoundError":
      return "No screen or microphone was found. Check your devices or try Audio-only mode.";
    case "NotReadableError":
      return "Device is busy — another app (Zoom/Meet/recorder) may be using it. Close it and try again.";
    case "AbortError":
      return "Capture was interrupted. Click Start again.";
    default:
      return e?.message || "Could not start recording.";
  }
}

const ClassRecorder = forwardRef(function ClassRecorder({ cls, onSaved, standalone = false }, ref) {
  const [phase, setPhase] = useState("idle"); // idle | recording | upload | done
  const [mode, setMode] = useState("screen"); // screen | tab | audio
  const [seconds, setSeconds] = useState(0);
  const [progress, setProgress] = useState(0);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState(null);
  const [downloadUrl, setDownloadUrl] = useState("");
  const [sizeBytes, setSizeBytes] = useState(0);
  const [hasTabAudio, setHasTabAudio] = useState(true);

  const recorderRef = useRef(null);
  const streamsRef = useRef([]);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const secondsRef = useRef(0);
  const sizeRef = useRef(0);
  const audioCtxRef = useRef(null);
  const mimeRef = useRef("");
  const audioOnlyRef = useRef(false);
  const previewRef = useRef(null);

  function cleanupTracks() {
    for (const stream of streamsRef.current) {
      stream.getTracks().forEach((t) => t.stop());
    }
    streamsRef.current = [];
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (previewRef.current) previewRef.current.srcObject = null;
  }

  useEffect(() => {
    return () => {
      cleanupTracks();
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloadUrl]);

  useEffect(() => {
    function warn(e) {
      if (phase === "recording" || phase === "upload") {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  useImperativeHandle(ref, () => ({
    start: () => {
      if (phase === "recording" || phase === "upload") return;
      start("screen");
    },
    startAudio: () => {
      if (phase === "recording" || phase === "upload") return;
      start("audio");
    },
    toggle: () => {
      if (recorderRef.current?.state === "recording") stop();
      else start("screen");
    },
    isRecording: () => recorderRef.current?.state === "recording",
  }));

  async function start(nextMode = "screen") {
    setError("");
    setSavedId(null);
    setProgress(0);
    setConverting(false);
    setSeconds(0);
    secondsRef.current = 0;
    sizeRef.current = 0;
    setSizeBytes(0);
    setMode(nextMode);
    chunksRef.current = [];
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
      setDownloadUrl("");
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Recording is not supported in this browser. Use Chrome or Edge on desktop.");
      return;
    }
    const needsDisplay = nextMode === "screen" || nextMode === "tab";
    if (needsDisplay && !navigator.mediaDevices.getDisplayMedia) {
      setError("Screen recording is not supported in this browser. Use Chrome or Edge on desktop.");
      return;
    }
    if (nextMode === "tab" && !CAN_SHARE_TAB) {
      setError("This browser cannot share a tab. Use Chrome or Edge, or press Share screen instead.");
      return;
    }

    const audioOnly = nextMode === "audio";
    const mime = pickMime(audioOnly);
    if (!mime) {
      setError("MediaRecorder is not supported in this browser. Use Chrome or Edge on desktop.");
      return;
    }
    mimeRef.current = mime;
    audioOnlyRef.current = audioOnly;

    try {
      let recordStream;
      const streams = [];
      setHasTabAudio(true);

      if (audioOnly) {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        streams.push(mic);
        recordStream = new MediaStream(mic.getAudioTracks());
        setHasTabAudio(false);
      } else {
        const display = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 30 },
          audio: true,
          // Chromium: keep the current tab in the list, and pin it when the
          // teacher explicitly chose "Share this tab" (one click, no searching).
          selfBrowserSurface: "include",
          surfaceSwitching: "include",
          systemAudio: "include",
          monitorTypeSurfaces: "include",
          preferCurrentTab: nextMode === "tab",
        });
        streams.push(display);

        let mic = null;
        try {
          mic = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          streams.push(mic);
        } catch {
          // Microphone is optional — screen/tab audio is captured by default
        }

        const videoTracks = display.getVideoTracks();
        const screenAudio = display.getAudioTracks();
        const micAudio = mic ? mic.getAudioTracks() : [];
        setHasTabAudio(screenAudio.length > 0);

        if (screenAudio.length && micAudio.length) {
          // Mix screen audio and microphone audio
          const ctx = new AudioContext();
          audioCtxRef.current = ctx;
          const dest = ctx.createMediaStreamDestination();
          ctx.createMediaStreamSource(new MediaStream([screenAudio[0]])).connect(dest);
          ctx.createMediaStreamSource(new MediaStream([micAudio[0]])).connect(dest);
          recordStream = new MediaStream([...videoTracks, ...dest.stream.getAudioTracks()]);
        } else {
          recordStream = new MediaStream([...videoTracks, ...screenAudio, ...micAudio]);
        }

        if (previewRef.current) {
          previewRef.current.srcObject = new MediaStream([...videoTracks, ...micAudio]);
        }
      }

      streamsRef.current = streams;

      const recorder = new MediaRecorder(recordStream, {
        mimeType: mime,
        ...(audioOnly ? { audioBitsPerSecond: 128_000 } : { videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 }),
      });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
          sizeRef.current += e.data.size;
          setSizeBytes(sizeRef.current);
        }
      };
      recorder.onstop = () => {
        cleanupTracks();
        finishRecording();
      };

      recordStream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      });

      recorderRef.current = recorder;
      recorder.start(1000);
      setPhase("recording");

      timerRef.current = setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
      }, 1000);
    } catch (e) {
      cleanupTracks();
      setPhase("idle");
      setError(friendlyError(e));
    }
  }

  async function finishRecording() {
    const audioOnly = audioOnlyRef.current;
    const fallbackType = audioOnly ? "audio/webm" : "video/webm";
    const blob = new Blob(chunksRef.current, { type: mimeRef.current || fallbackType });
    chunksRef.current = [];
    if (!blob.size) {
      setPhase("idle");
      setError(
        "Recording is empty. Try again and make sure “Share audio” (or “Share system audio”) is ticked in the picker."
      );
      return;
    }

    const url = URL.createObjectURL(blob);
    setDownloadUrl(url);
    setSizeBytes(blob.size);

    if (blob.size > MAX_BYTES) {
      setPhase("done");
      setError(
        "Recording is larger than 1 GB and cannot be uploaded. Download it below, then add it as an unlisted YouTube link."
      );
      return;
    }

    await upload(blob);
  }

  async function upload(blob) {
    const minutes = Math.max(1, Math.round(secondsRef.current / 60));
    const title = `${cls.title} — ${new Date().toLocaleDateString("en-GB")}`;
    const mp4 = blob.type.includes("mp4");
    const ext = mp4 ? (audioOnlyRef.current ? "m4a" : "mp4") : "webm";

    const file = new File([blob], `class-recording.${ext}`, {
      type: blob.type || (audioOnlyRef.current ? "audio/mp4" : "video/mp4"),
    });
    const meta = {
      course_id: String(cls.course_id),
      class_id: String(cls.id),
      title,
      duration_min: String(minutes),
      kind: audioOnlyRef.current ? "audio" : "recording",
    };

    setPhase("upload");
    setProgress(0);
    setConverting(false);
    try {
      const res = await uploadRecording(file, meta, (p) => {
        setProgress(p);
        if (p >= 100) setConverting(true);
      });
      setSavedId(res.id);
      setConverting(false);
      setPhase("done");
      onSaved?.();
    } catch (e) {
      setConverting(false);
      setPhase("done");
      setError(`${e.message} — download the recording below, then add it as a YouTube link.`);
    }
  }

  function stop() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  const recording = phase === "recording";
  const savedMp4 = (mimeRef.current || "").includes("mp4");

  return (
    <div className="card recorder">
      <div className="recorder-head">
        <h3>Class recording</h3>
        {recording && (
          <span className="rec-live">
            <i /> REC {clock(seconds)} · {mode === "audio" ? "AUDIO" : mode === "tab" ? "TAB" : "SCREEN"} ·{" "}
            {humanSize(sizeBytes)}
          </span>
        )}
      </div>

      <p className="muted small" style={{ marginTop: 0 }}>
        The full class (your voice + students' voices + screen) is recorded and saved as MP4 on the Recordings page.
        Students can watch and download it later.
      </p>

      {phase === "idle" && (
        <>
          <p className="muted small" style={{ marginTop: 0 }}>
            {standalone ? (
              <>
                Press <b>Share screen</b>, then pick your <b>class tab</b> (it is listed now because this recorder is a
                separate tab). Tick <b>Share tab audio</b>, then allow the microphone.
              </>
            ) : (
              <>
                Press <b>Share screen</b>, pick <b>Entire screen</b>, then tick <b>Share system audio</b> at the bottom
                of the picker, and allow the microphone. This captures your voice and the students' voices.
              </>
            )}
          </p>
          <div className="recorder-actions">
            <button className="btn-record" onClick={() => start("screen")}>
              🖥 Share screen &amp; record
            </button>
            {CAN_SHARE_TAB && !standalone && (
              <button className="btn light small" onClick={() => start("tab")}>
                ⧉ Share this tab
              </button>
            )}
            <button className="btn light small" onClick={() => start("audio")}>
              🎙 Audio only
            </button>
          </div>
          <span className="muted small">
            Detected: {BROWSER_LABEL} · tab sharing {CAN_SHARE_TAB ? "available" : "not available"}
            {CAN_SHARE_TAB
              ? ". If this tab is missing from the list, take it out of a collapsed tab group or move it to the same window."
              : ". Use Chrome or Edge to capture tab audio."}
          </span>
        </>
      )}

      {error && <div className="alert">{error}</div>}

      {!hasTabAudio && recording && mode !== "audio" && (
        <div className="alert" style={{ marginTop: 0 }}>
          No class audio detected — students' voices are not being recorded. Stop now, press{" "}
          <b>Share screen</b> again, choose <b>Entire screen</b> and tick <b>“Share system audio”</b> at the bottom of
          the picker.
        </div>
      )}

      <video
        ref={previewRef}
        className="rec-preview"
        muted
        autoPlay
        playsInline
        style={{ display: recording && mode !== "audio" ? "block" : "none" }}
      />

      {recording && (
        <div className="recorder-actions">
          <button className="danger" onClick={stop}>
            ⏹ Stop &amp; save
          </button>
          <span className="muted small">
            You can also stop from the browser's “Stop sharing” bar — the recording saves automatically.
          </span>
        </div>
      )}

      {phase === "upload" && (
        <div className="progress">
          <div className="progress-bar" style={{ width: `${progress}%` }} />
          <span>
            {converting ? "Saving as MP4…" : `${progress}% uploading`}
            {savedMp4 ? "" : " (webm → mp4 convert)"}
          </span>
        </div>
      )}

      {phase === "done" && (
        <div className="recorder-done">
          {savedId ? (
            <div className="alert" style={{ background: "#e8f6ec", color: "#1f7a4d", margin: 0 }}>
              Recording saved as MP4 — find it on the Recordings page.
            </div>
          ) : null}
          {downloadUrl && (
            <a className="btn light small" href={downloadUrl} download={`class-${cls.id}-${Date.now()}.${savedMp4 ? "mp4" : "webm"}`}>
              Download local copy ({humanSize(sizeBytes)})
            </a>
          )}
          <button className="small light" onClick={() => start("screen")}>
            Record again
          </button>
        </div>
      )}
    </div>
  );
});

export default ClassRecorder;
