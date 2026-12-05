import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "Q";

export default function Profile() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <div className="profile-card">
      <section className="section-card" style={{ marginBottom: 16 }}>
        <div className="profile-head">
          <div className="avatar big">{initials(user.name)}</div>
          <div>
            <h2>{user.name}</h2>
            <p>{user.email}</p>
            <div className="detail-meta">
              <span className="pill green">{user.role}</span>
              <span className="pill">Active</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section-card" style={{ marginBottom: 16 }}>
        <div className="kv-grid">
          <div className="kv-box">
            <small>Account</small>
            <b style={{ fontSize: 14 }}>{user.email}</b>
          </div>
          <div className="kv-box">
            <small>Role</small>
            <b style={{ fontSize: 14, textTransform: "capitalize" }}>{user.role}</b>
          </div>
          <div className="kv-box">
            <small>App version</small>
            <b style={{ fontSize: 14 }}>1.0.0</b>
          </div>
        </div>
      </section>

      <section className="section-card">
        <h3 style={{ marginTop: 0 }}>This device</h3>
        <p className="muted small">
          You are signed in to the Quran Academy app. Signing out removes your session from this device
          only — your classes, homework and streak stay safe on the academy server.
        </p>
        <button className="danger" onClick={handleLogout}>
          Sign out
        </button>
      </section>
    </div>
  );
}
