import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

export default function FeesGenerate() {
  const [form, setForm] = useState({
    period: new Date().toISOString().slice(0, 7),
    amount: "",
    due_date: "",
  });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setResult(null);
    setBusy(true);
    try {
      const d = await api("/fees/generate", {
        method: "POST",
        body: {
          period: form.period,
          amount: Number(form.amount),
          due_date: form.due_date || null,
        },
      });
      setResult(d);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>Generate monthly invoices</h2>
        <Link className="btn light" to="/fees">
          Back
        </Link>
      </div>

      <p className="muted small">
        An invoice will be created for all <b>active students</b> for one month. If a student already has an
        invoice for that month, it will be skipped (no duplicates).
      </p>

      {error && <div className="alert">{error}</div>}

      {result && (
        <div className="alert" style={{ background: "#e8f6ec", color: "#1f7a4d" }}>
          {result.message} <Link to="/fees">View fees list →</Link>
        </div>
      )}

      <form className="form-grid" onSubmit={onSubmit}>
        <label>Month</label>
        <input type="month" value={form.period} onChange={update("period")} required />

        <label>Amount per student (Rs)</label>
        <input
          type="number"
          min={1}
          step="0.01"
          value={form.amount}
          onChange={update("amount")}
          required
          placeholder="3500"
        />

        <label>Due date (optional)</label>
        <input type="date" value={form.due_date} onChange={update("due_date")} />

        <button disabled={busy}>{busy ? "Generating..." : "Generate invoices"}</button>
      </form>
    </div>
  );
}
