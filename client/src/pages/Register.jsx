import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import Icon from "../components/Icon";

export default function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    role: "student",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api("/auth/register", { method: "POST", body: form });
      navigate("/pending");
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
        <h2>Create account</h2>
        <p className="muted">Login access after admin approval</p>

        {error && <div className="alert">{error}</div>}

        <form onSubmit={onSubmit}>
          <label>Full name</label>
          <input value={form.name} onChange={update("name")} required minLength={3} placeholder="Abdullah Khan" />
          <label>Email</label>
          <input type="email" value={form.email} onChange={update("email")} required placeholder="you@example.com" />
          <label>Phone (optional)</label>
          <input value={form.phone} onChange={update("phone")} placeholder="03xx-xxxxxxx" />
          <label>Password</label>
          <input type="password" value={form.password} onChange={update("password")} required minLength={6} placeholder="••••••••" />
          <label>I am a</label>
          <select value={form.role} onChange={update("role")}>
            <option value="student">Student</option>
            <option value="teacher">Teacher</option>
          </select>
          <button disabled={busy}>{busy ? "Sending..." : "Register"}</button>
        </form>

        <p className="switch">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
