import { useState } from "react";
import { Link } from "react-router-dom";
import { checkServer, getServerBase, setServerBase } from "../api";
import Icon from "../components/Icon";

export default function Connect({ embedded = false }) {
  const [value, setValue] = useState(getServerBase());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { base } = await checkServer(value);
      setServerBase(base);
      if (embedded) {
        setBusy(false);
      } else {
        window.location.replace("/");
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const card = (
    <div className="auth-card connect-card">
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

      <h2>{embedded ? "Academy server" : "Connect your academy"}</h2>
      <p className="muted">
        Enter the address of your academy server. This is the same address you open in a browser.
      </p>

      {error && <div className="alert">{error}</div>}

      <form onSubmit={onSubmit}>
        <label>Server address</label>
        <input
          type="url"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://app.your-academy.com"
          required
          autoFocus
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <p className="muted small connect-hint">
          Example: <code>https://app.your-academy.com</code> or, while testing on the same computer,{" "}
          <code>http://localhost:5055</code>.
        </p>
        <button disabled={busy}>{busy ? "Checking server..." : "Save and continue"}</button>
      </form>

      {embedded ? (
        <p className="switch">
          <Link to="/more">Back to the app</Link>
        </p>
      ) : (
        <p className="switch muted small">
          The address is remembered on this device. Your teacher or academy administrator can give it to
          you.
        </p>
      )}
    </div>
  );

  if (embedded) return <div className="connect-embedded">{card}</div>;
  return <div className="auth connect-page">{card}</div>;
}
