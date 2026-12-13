import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import Icon from "./Icon";
import { createRecognition, isSpeechSupported } from "../lib/recitation";

const LANGS = [
  { value: "en-US", label: "English" },
  { value: "ur-PK", label: "Urdu" },
  { value: "ar-SA", label: "Arabic" },
];

/**
 * Student-side class safety monitor. It listens to the microphone while the
 * class is open and sends short transcript chunks to the server, where the
 * admin's flagged words are checked. Only matches are stored; the full
 * transcript is not kept by this feature.
 */
export default function SafetyMonitor({ classId, user }) {
  const [lang, setLang] = useState(
    () => (typeof navigator !== "undefined" && navigator.language?.startsWith("ur") ? "ur-PK" : "en-US")
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [lastFlag, setLastFlag] = useState("");
  const [supported] = useState(() => isSpeechSupported());
  const recognitionRef = useRef(null);
  const listeningRef = useRef(false);
  const restartRef = useRef(null);
  const langRef = useRef(lang);
  const sentRef = useRef(0);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    return () => {
      listeningRef.current = false;
      clearTimeout(restartRef.current);
      try {
        recognitionRef.current?.abort();
      } catch {
        // already stopped
      }
    };
  }, []);

  async function report(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length < 2) return;
    try {
      const d = await api(`/safety/classes/${classId}/transcript`, {
        method: "POST",
        body: { text: clean, language: langRef.current },
      });
      if (d.flagged?.length) setLastFlag(d.flagged.join(", "));
    } catch {
      // A safety check must never interrupt the class.
    }
  }

  function start() {
    setError("");
    setLastFlag("");
    if (!supported) {
      setError("Safety monitoring needs Chrome or Edge with speech recognition.");
      return;
    }
    if (listeningRef.current) return;

    const recognition = createRecognition(langRef.current);
    if (!recognition) return;
    recognitionRef.current = recognition;
    sentRef.current = 0;
    listeningRef.current = true;
    setListening(true);

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result.isFinal) continue;
        if (i < sentRef.current) continue;
        sentRef.current = i + 1;
        report(result[0]?.transcript);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        listeningRef.current = false;
        setListening(false);
        setError("Microphone permission was blocked. Allow the microphone to use safety monitoring.");
      } else if (event.error === "network") {
        setError("Safety monitoring lost the network connection.");
      }
    };

    recognition.onend = () => {
      if (!listeningRef.current) return;
      restartRef.current = setTimeout(() => {
        if (!listeningRef.current) return;
        try {
          // A new recognition session starts its result list at zero again.
          sentRef.current = 0;
          recognition.lang = langRef.current;
          recognition.start();
        } catch {
          // start() throws if already running; ignore
        }
      }, 400);
    };

    try {
      recognition.start();
    } catch {
      listeningRef.current = false;
      setListening(false);
      setError("Could not start the microphone. Close other apps using it and try again.");
    }
  }

  function stop() {
    listeningRef.current = false;
    clearTimeout(restartRef.current);
    setListening(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // already stopped
    }
  }

  if (user.role !== "student") return null;

  return (
    <div className="card safety-card">
      <div className="section-head">
        <h3>Class safety</h3>
        {listening && <span className="badge st-active">on</span>}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Keeps the class respectful. The microphone is checked against the academy's word list; only a match is
        reported to the admin with the class and student details.
      </p>

      {!listening && (
        <div className="safety-start">
          <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={listening}>
            {LANGS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
          <button className="small" onClick={start} disabled={!supported}>
            <Icon name="mic" size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
            Start safety monitor
          </button>
        </div>
      )}

      {listening && (
        <div className="btn-row">
          <button className="small danger" onClick={stop}>
            Stop monitor
          </button>
          <span className="muted small">Listening in {LANGS.find((l) => l.value === lang)?.label}</span>
        </div>
      )}

      {lastFlag && (
        <div className="recitation-alert">
          <Icon name="alert" size={15} />
          <span>Flagged word detected and reported: {lastFlag}</span>
        </div>
      )}
      {error && <div className="alert" style={{ marginTop: 8 }}>{error}</div>}
    </div>
  );
}
