import { useEffect, useState } from "react";
import { api } from "../api";

const TABS = [
  ["pending", "Pending"],
  ["active", "Active"],
  ["rejected", "Rejected"],
];

export default function Enrollments() {
  const [tab, setTab] = useState("pending");
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  async function load(status) {
    setError("");
    try {
      const data = await api(`/enrollments${status ? `?status=${status}` : ""}`);
      setRows(data.enrollments);
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load(tab);
  }, [tab]);

  async function setStatus(id, status) {
    setBusyId(id);
    setError("");
    try {
      await api(`/enrollments/${id}/status`, { method: "PATCH", body: { status } });
      await load(tab);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="tabs">
        {TABS.map(([value, label]) => (
          <button key={label} className={tab === value ? "tab active" : "tab"} onClick={() => setTab(value)}>
            {label}
          </button>
        ))}
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Course</th>
              <th>Teacher</th>
              <th>Requested</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No enrollments found.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <b>{r.student_name}</b>
                  <div className="muted small">{r.student_email}</div>
                </td>
                <td>{r.course_title}</td>
                <td className="muted">{r.teacher_name || "—"}</td>
                <td className="muted small">{new Date(r.created_at).toLocaleDateString("en-GB")}</td>
                <td>
                  <span className={`badge st-${r.status}`}>{r.status}</span>
                </td>
                <td className="actions">
                  {r.status !== "active" && (
                    <button className="small ok" disabled={busyId === r.id} onClick={() => setStatus(r.id, "active")}>
                      Approve
                    </button>
                  )}
                  {r.status !== "rejected" && (
                    <button className="small danger" disabled={busyId === r.id} onClick={() => setStatus(r.id, "rejected")}>
                      Reject
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
