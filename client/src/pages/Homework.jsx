import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";

const fmtDate = (value) => {
  if (!value) return "";
  const date = new Date(String(value).endsWith("Z") ? value : `${String(value).replace(" ", "T")}Z`);
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const statusLabel = (h, isStudent) => {
  if (isStudent) {
    if (h.student_status === "reviewed") return "Reviewed";
    if (h.student_status === "submitted") return "Submitted";
    return "Pending";
  }
  if (!h.assigned_count) return "No students";
  return `${h.submitted_count || 0}/${h.assigned_count} submitted`;
};

export default function Homework() {
  const { user } = useAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const isStudent = user.role === "student";

  useEffect(() => {
    let cancelled = false;
    api("/homework")
      .then((d) => {
        if (!cancelled) setList(d.homework || []);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message);
          setList([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="page-actions">
        <div>
          <h2>Homework</h2>
          <p className="muted" style={{ margin: 0 }}>
            {isStudent
              ? "PDF homework from your teacher. Open the marked page, then mark it as done."
              : "PDF homework you assigned. Open the class PDF in a class room and press Assign as homework to create one."}
          </p>
        </div>
        {!isStudent && (
          <Link className="btn light" to="/classes">
            Open a class PDF
          </Link>
        )}
      </div>

      {error && <div className="alert">{error}</div>}
      {list === null && <div className="card muted">Loading homework...</div>}
      {list && list.length === 0 && (
        <div className="card muted">
          {isStudent
            ? "No homework assigned to you yet."
            : "No PDF homework yet. Open any class PDF and use Assign as homework."}
        </div>
      )}

      {list && list.length > 0 && (
        <div className="hw-list">
          {list.map((h) => {
            const label = statusLabel(h, isStudent);
            const reviewed = isStudent && h.student_status === "reviewed";
            return (
              <Link className="hw-card" key={h.id} to={`/homework/${h.id}`}>
                <div className="hw-card-main">
                  <div className="hw-card-top">
                    <span className={`pill ${reviewed ? "green" : h.student_status === "submitted" ? "" : ""}`}>
                      {label}
                    </span>
                    {h.due_at && <span className="muted small">Due {fmtDate(h.due_at)}</span>}
                  </div>
                  <b>{h.title}</b>
                  <span className="muted small">
                    {h.course_title}
                    {h.class_title ? ` · ${h.class_title}` : ""}
                    {h.pages ? ` · Pages ${h.pages}` : ""}
                  </span>
                  {!isStudent && (
                    <span className="muted small">
                      {h.teacher_name}
                      {h.assigned_count ? ` · ${h.assigned_count} student${h.assigned_count === 1 ? "" : "s"}` : ""}
                    </span>
                  )}
                  {isStudent && h.marks !== null && h.marks !== undefined && (
                    <span className="muted small">Marks: {h.marks}/100</span>
                  )}
                </div>
                <span className="hw-card-arrow">Open</span>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
