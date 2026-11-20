import { useEffect, useState } from "react";
import { api } from "../api";

const TABS = [
  ["pending", "Pending"],
  ["active", "Active"],
  ["rejected", "Rejected"],
  ["", "All"],
];

export default function AdminUsers() {
  const [tab, setTab] = useState("pending");
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  async function load(status) {
    setError("");
    try {
      const q = status ? `?status=${status}` : "";
      const data = await api(`/admin/users${q}`);
      setUsers(data.users);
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
      await api(`/admin/users/${id}/status`, { method: "PATCH", body: { status } });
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
          <button
            key={label}
            className={tab === value ? "tab active" : "tab"}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Registered</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No users found.
                </td>
              </tr>
            )}
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <b>{u.name}</b>
                  {u.phone && <div className="muted small">{u.phone}</div>}
                </td>
                <td>{u.email}</td>
                <td>
                  <span className={`badge role-${u.role}`}>{u.role}</span>
                </td>
                <td>
                  <span className={`badge st-${u.status}`}>{u.status}</span>
                </td>
                <td className="muted small">
                  {new Date(u.created_at).toLocaleDateString("en-GB")}
                </td>
                <td className="actions">
                  {u.status !== "active" && (
                    <button
                      className="small ok"
                      disabled={busyId === u.id}
                      onClick={() => setStatus(u.id, "active")}
                    >
                      Approve
                    </button>
                  )}
                  {u.status !== "rejected" && (
                    <button
                      className="small danger"
                      disabled={busyId === u.id}
                      onClick={() => setStatus(u.id, "rejected")}
                    >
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
