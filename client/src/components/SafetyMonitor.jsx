import { useEffect, useRef } from "react";
import { api } from "../api";
import { createRecognition, isSpeechSupported, isRecitationActive, onRecitationActive } from "../lib/recitation";

// The monitor is invisible to students and teachers. It starts by itself while
// the class is live and stops when the class ends. Sessions rotate through the
// three languages so English, Urdu and Arabic speech is all checked.
const LANGS = ["ur-PK", "en-US", "ar-SA"];
const ROTATE_MS = 45000;
const RETRY_MS = 12000;

/**
 * Headless class safety monitor. The browser microphone is checked against the
 * admin's word list by the server; only matches are stored, never the full
 * transcript. Nothing is rendered and nothing is reported to the teacher.
 */
export default function SafetyMonitor({ classId, active }) {
  const activeRef = useRef(false);
  const listeningRef = useRef(false);
  const langIndexRef = useRef(0);
  const sentRef = useRef(0);
  const recognitionRef = useRef(null);
  const restartRef = useRef(null);
  const retryRef = useRef(null);
  const rotateRef = useRef(null);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      listeningRef.current = false;
      clearTimeout(restartRef.current);
      clearInterval(retryRef.current);
      clearInterval(rotateRef.current);
      try {
        recognitionRef.current?.abort();
      } catch {
        // already stopped
      }
    };
  }, []);

  async function report(text, language) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length < 2 || !activeRef.current) return;
    try {
      await api(`/safety/classes/${classId}/transcript`, {
        method: "POST",
        body: { text: clean, language },
      });
    } catch {
      // A safety check must never interrupt the class.
    }
  }

  function startRecognition() {
    if (!activeRef.current || listeningRef.current) return;
    if (isRecitationActive()) return;
    if (!isSpeechSupported()) return;
    clearTimeout(restartRef.current);
    const language = LANGS[langIndexRef.current % LANGS.length];
    const recognition = createRecognition(language);
    if (!recognition) return;

    recognitionRef.current = recognition;
    listeningRef.current = true;
    sentRef.current = 0;

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result.isFinal || i < sentRef.current) continue;
        sentRef.current = i + 1;
        report(result[0]?.transcript, language);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        // Permission is not granted yet. The retry timer will start again once
        // the student joins the call and allows the microphone.
        listeningRef.current = false;
      }
    };

    recognition.onend = () => {
      if (!listeningRef.current) return;
      // Next session uses the next language so all three are covered.
      langIndexRef.current += 1;
      restartRef.current = setTimeout(() => {
        if (!activeRef.current) return;
        listeningRef.current = false;
        startRecognition();
      }, 400);
    };

    try {
      recognition.start();
    } catch {
      listeningRef.current = false;
    }
  }

  function stopRecognition() {
    listeningRef.current = false;
    clearTimeout(restartRef.current);
    try {
      recognitionRef.current?.abort();
    } catch {
      // already stopped
    }
  }

  useEffect(() => {
    activeRef.current = Boolean(active);
    const offRecitation = onRecitationActive((on) => {
      if (on) stopRecognition();
      else if (activeRef.current) startRecognition();
    });

    if (!active) {
      stopRecognition();
      return () => offRecitation();
    }

    startRecognition();
    retryRef.current = setInterval(() => {
      if (!activeRef.current) return;
      if (!listeningRef.current) startRecognition();
    }, RETRY_MS);
    rotateRef.current = setInterval(() => {
      if (!activeRef.current) return;
      try {
        recognitionRef.current?.abort();
      } catch {
        // onend restarts with the next language
      }
    }, ROTATE_MS);

    return () => {
      offRecitation();
      clearInterval(retryRef.current);
      clearInterval(rotateRef.current);
      stopRecognition();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, classId]);

  return null;
}
