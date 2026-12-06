import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import Icon from "../components/Icon";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate("/");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="app-logo">
            <Icon name="moon" size={22} strokeWidth={1.6} />
          </div>
          <div>
            <div className="app-brand-name">
              Quran<span>.</span>
            </div>
            <div className="app-brand-sub" style={{ color: "#7c8f87" }}>
              Academy App
            </div>
          </div>
        </div>
        <h2>Welcome back</h2>
        <p className="muted">Sign in to your academy app</p>

        {error && <div className="alert">{error}</div>}

        <form onSubmit={onSubmit}>
          <label>Email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            required
            autoFocus
          />
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            required
          />
          <button disabled={busy}>{busy ? "Signing in..." : "Sign In"}</button>
        </form>

        <p className="switch">
          New account? <Link to="/register">Register</Link>
        </p>

        <div className="demo">
          <b>Demo accounts</b>
          <div>Admin — admin@quran.test / admin123</div>
          <div>Teacher — teacher@quran.test / teacher123</div>
          <div>Student — student@quran.test / student123</div>
        </div>
      </div>
    </div>
  );
}
