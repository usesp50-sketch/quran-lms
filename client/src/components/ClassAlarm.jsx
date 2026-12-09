import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "./Icon";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const dismissedKey = (id) => `qlms_rung_${id}`;

function playRing() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  const ctx = new AudioCtx();
  const beep = (start, freq) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.25, start + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.6);
  };
  const ringOnce = () => {
    const t = ctx.currentTime;
    beep(t, 740);
    beep(t + 0.28, 880);
    beep(t + 0.56, 740);
  };
  ringOnce();
  const timer = setInterval(ringOnce, 2400);
  return () => {
    clearInterval(timer);
    ctx.close().catch(() => {});
  };
}

export default function ClassAlarm() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [active, setActive] = useState(null);
  const stopRingRef = useRef(null);

  const canRing = user && user.role !== "admin";

  useEffect(() => {
    if (!canRing) return undefined;
    let cancelled = false;

    async function tick() {
      try {
        const data = await api("/classes");
        if (cancelled) return;
        const now = Date.now();
        const starting = (data.classes || []).find((c) => {
          if (!["scheduled", "live"].includes(c.status)) return false;
          const start = toUtcDate(c.scheduled_at).getTime();
          const end = start + (Number(c.duration_min) || 30) * 60000;
          const inWindow = now >= start - 15000 && now <= Math.min(end, start + 5 * 60000);
          return inWindow && !sessionStorage.getItem(dismissedKey(c.id));
        });
        setActive((prev) => {
          if (prev) return prev;
          return starting || null;
        });
      } catch {
        // Offline or logged out — try again on the next tick.
      }
    }

    tick();
    const timer = setInterval(tick, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [canRing]);

  useEffect(() => {
    if (!active) {
      stopRingRef.current?.();
      stopRingRef.current = null;
      return undefined;
    }

    stopRingRef.current = playRing();

    if ("Notification" in window) {
      if (Notification.permission === "granted") {
        try {
          new Notification("Daily class time", {
            body: `${active.title} is starting now.`,
            tag: `qlms-class-${active.id}`,
          });
        } catch {
          // Notifications are a bonus; the in-app alarm still works.
        }
      } else if (Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
    }

    return () => {
      stopRingRef.current?.();
      stopRingRef.current = null;
    };
  }, [active]);

  function dismiss() {
    if (active) sessionStorage.setItem(dismissedKey(active.id), "1");
    stopRingRef.current?.();
    setActive(null);
  }

  function join() {
    if (!active) return;
    const id = active.id;
    dismiss();
    navigate(`/classes/${id}`);
  }

  if (!active) return null;

  const start = toUtcDate(active.scheduled_at);
  const time = start.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

  return (
    <div className="alarm-overlay" role="alertdialog" aria-label="Class is starting">
      <motion.div
        className="alarm-card"
        initial={{ opacity: 0, scale: 0.94, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 180, damping: 20 }}
      >
        <div className="alarm-ring">
          <Icon name="bell" size={52} strokeWidth={1.4} />
        </div>
        <small>Daily class time</small>
        <h2>{active.title}</h2>
        <p>
          {active.course_title || "Quran class"} · {time} · 30 minutes
        </p>
        <div className="alarm-actions">
          <button className="btn join" onClick={join}>
            Join class now
          </button>
          <button className="btn dismiss" onClick={dismiss}>
            Remind me later
          </button>
        </div>
      </motion.div>
    </div>
  );
}
