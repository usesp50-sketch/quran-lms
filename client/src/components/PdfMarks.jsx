import { useRef, useState } from "react";

const clamp = (v) => Math.min(1, Math.max(0, v));

function MarkShape({ mark }) {
  if (!mark) return null;
  if (mark.type === "pen") {
    if (!Array.isArray(mark.points) || mark.points.length < 1) return null;
    const d = mark.points.map((p, i) => `${i ? "L" : "M"} ${p.x} ${p.y}`).join(" ");
    return (
      <path
        d={d}
        fill="none"
        stroke={mark.color || "#215c4a"}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    );
  }
  return (
    <rect
      x={mark.x}
      y={mark.y}
      width={mark.w}
      height={mark.h}
      fill={mark.color || "#d9a441"}
      fillOpacity={0.32}
      stroke={mark.color || "#d9a441"}
      strokeWidth={1}
      vectorEffect="non-scaling-stroke"
    />
  );
}

export function MarksOverlay({ marks }) {
  if (!Array.isArray(marks) || marks.length === 0) return null;
  return (
    <svg className="pdf-marks" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {marks.map((mark, i) => (
        <MarkShape key={i} mark={mark} />
      ))}
    </svg>
  );
}

/**
 * Interactive mark canvas. Coordinates are normalised 0..1 so marks line up
 * with the same page at every screen size. onChange receives the full list
 * after each completed stroke; the parent saves it.
 */
export function MarkEditor({ marks, tool, onChange }) {
  const [draft, setDraft] = useState(null);
  const startRef = useRef(null);
  const [active, setActive] = useState(false);

  function point(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / Math.max(1, rect.width)),
      y: clamp((event.clientY - rect.top) / Math.max(1, rect.height)),
    };
  }

  function down(event) {
    if (event.button !== undefined && event.button !== 0) return;
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Some devices reject capture; drawing still works without it.
    }
    const p = point(event);
    startRef.current = p;
    setActive(true);
    setDraft(
      tool === "pen"
        ? { type: "pen", color: "#215c4a", points: [p] }
        : { type: "highlight", color: "#d9a441", x: p.x, y: p.y, w: 0.001, h: 0.001 }
    );
  }

  function move(event) {
    if (!active || !startRef.current) return;
    const p = point(event);
    if (tool === "pen") {
      setDraft((current) =>
        current ? { ...current, points: [...current.points, p] } : current
      );
    } else {
      const start = startRef.current;
      setDraft({
        type: "highlight",
        color: "#d9a441",
        x: Math.min(start.x, p.x),
        y: Math.min(start.y, p.y),
        w: Math.max(0.005, Math.abs(p.x - start.x)),
        h: Math.max(0.005, Math.abs(p.y - start.y)),
      });
    }
  }

  function up() {
    if (!active) return;
    setActive(false);
    startRef.current = null;
    setDraft((current) => {
      if (!current) return null;
      if (current.type === "pen" && current.points.length < 2) return null;
      if (current.type === "highlight" && (current.w < 0.01 || current.h < 0.005)) return null;
      onChange([...(Array.isArray(marks) ? marks : []), current]);
      return null;
    });
  }

  return (
    <div
      className="pdf-mark-layer"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={up}
    >
      <svg viewBox="0 0 1 1" preserveAspectRatio="none">
        {(marks || []).map((mark, i) => (
          <MarkShape key={i} mark={mark} />
        ))}
        {draft && <MarkShape mark={draft} />}
      </svg>
    </div>
  );
}
