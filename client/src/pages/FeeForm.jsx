import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";

export default function FeeForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();

  const [students, setStudents] = useState([]);
  const [form, setForm] = useState({
    student_id: "",
    period: new Date().toISOString().slice(0, 7),
    amount: "",
    due_date: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/fees/students")
      .then((d) => setStudents(d.students || []))
      .catch((e) => setError(e.message));

    if (editing) {
      api(`/fees/invoices/${id}`)
        .then((d) => {
          const inv = d.invoice;
          setForm({
            student_id: String(inv.student_id),
            period: inv.period,
            amount: inv.amount,
            due_date: inv.due_date ? String(inv.due_date).slice(0, 10) : "",
          });
        })
        .catch((e) => setError(e.message));
    }
  }, [id, editing]);

  const update = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = {
        student_id: Number(form.student_id),
        period: form.period,
        amount: Number(form.amount),
        due_date: form.due_date || null,
      };
      if (editing) {
        await api(`/fees/invoices/${id}`, { method: "PUT", body });
        navigate(`/fees/${id}`);
      } else {
        const res = await api("/fees/invoices", { method: "POST", body });
        navigate(`/fees/${res.id}`);
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="card form-card">
      <div className="page-actions">
        <h2>{editing ? "Edit invoice" : "New invoice"}</h2>
        <Link className="btn light" to={editing ? `/fees/${id}` : "/fees"}>
          Back
        </Link>
      </div>

      {error && <div className="alert">{error}</div>}

      <form className="form-grid" onSubmit={onSubmit}>
        <label>Student</label>
        <select value={form.student_id} onChange={update("student_id")} required disabled={editing}>
          <option value="">Select student</option>
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.email}
            </option>
          ))}
        </select>

        <label>Month</label>
        <input type="month" value={form.period} onChange={update("period")} required disabled={editing} />

        <label>Amount (Rs)</label>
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

        <button disabled={busy || students.length === 0}>
          {busy ? "Saving..." : editing ? "Save changes" : "Create invoice"}
        </button>
      </form>

      {!editing && students.length === 0 && (
        <div className="alert" style={{ marginTop: 12 }}>
          No active students found. Approve students first.
        </div>
      )}
    </div>
  );
}
