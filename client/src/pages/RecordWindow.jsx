import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import ClassRecorder from "../components/ClassRecorder";

// Recording runs in its own tab on purpose: Chrome hides the tab that opened
// the sharing picker, so the class tab is only listed when the picker is
// opened from a different tab.
export default function RecordWindow() {
  const { id } = useParams();
  const [cls, setCls] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const d = await api(`/classes/${id}`);
        if (!d?.class) throw new Error("Class not found.");
        setCls(d.class);
        document.title = `Recorder — ${d.class.title}`;
      } catch (e) {
        setError(e.message);
      }
    })();
  }, [id]);

  if (error) {
    return (
      <div className="record-window">
        <div className="alert">{error}</div>
        <Link className="btn light small" to={`/classes/${id}`}>
          Back to class
        </Link>
      </div>
    );
  }

  if (!cls) return <div className="record-window muted">Loading recorder...</div>;

  return (
    <div className="record-window">
      <header className="record-window-head">
        <div>
          <div className="record-window-brand">QURAN ACADEMY</div>
          <h1>Class recorder</h1>
          <p className="muted small">{cls.title}</p>
        </div>
        <Link className="btn light small" to={`/classes/${id}`}>
          Back to class
        </Link>
      </header>

      <div className="alert info">
        <b>1.</b> Press <b>Share screen</b> &nbsp; <b>2.</b> Pick the tab titled <b>Quran Academy</b> &nbsp;{" "}
        <b>3.</b> Tick <b>Share tab audio</b> &nbsp; <b>4.</b> Allow the microphone. <br />
        Or pick <b>Entire screen</b> and tick <b>Share system audio</b>.
      </div>

      <ClassRecorder cls={cls} standalone />
    </div>
  );
}
