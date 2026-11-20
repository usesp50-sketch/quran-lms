import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { dateLabel, money, monthLabel } from "../format";

const METHOD_LABEL = {
  cash: "Cash",
  bank: "Bank transfer",
  jazzcash: "JazzCash",
  easypaisa: "Easypaisa",
  other: "Other",
};

const statusClass = { paid: "st-active", partial: "st-pending", unpaid: "st-rejected" };

export default function FeeDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    amount: "",
    method: "cash",
    paid_at: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const d = await api(`/fees/invoices/${id}`);
      setData(d);
      setForm((f) => ({ ...f, amount: String(d.invoice.balance) }));
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function addPayment(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api(`/fees/invoices/${id}/payments`, {
        method: "POST",
        body: {
          amount: Number(form.amount),
          method: form.method,
          paid_at: form.paid_at || null,
          notes: form.notes,
        },
      });
      setForm((f) => ({ ...f, amount: "", notes: "" }));
      await load();
    } catch (e2) {
      setError(e2.message);
    } finally {
      setBusy(false);
    }
  }

  async function removePayment(p) {
    if (!window.confirm(`Delete the ${money(p.amount)} payment?`)) return;
    try {
      await api(`/fees/payments/${p.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  if (error && !data) return <div className="alert">{error}</div>;
  if (!data) return <div className="card muted">Loading invoice...</div>;

  const inv = data.invoice;

  return (
    <div className="receipt-page">
      <div className="page-actions no-print">
        <div>
          <span className={`badge ${statusClass[inv.status] || ""}`}>{inv.status}</span>
          <h2 style={{ marginTop: 8 }}>Invoice #{String(inv.id).padStart(4, "0")}</h2>
          <div className="muted">
            {inv.student_name} · {monthLabel(inv.period)}
          </div>
        </div>
        <div className="btn-row">
          <button className="light" onClick={() => window.print()}>
            Print receipt
          </button>
          <Link className="btn light" to="/fees">
            Back
          </Link>
          {data.canManage && (
            <Link className="btn light" to={`/fees/${inv.id}/edit`}>
              Edit
            </Link>
          )}
        </div>
      </div>

      {error && <div className="alert no-print">{error}</div>}

      <div className="card receipt">
        <div className="receipt-head">
          <div>
            <div className="eyebrow">QURAN ACADEMY</div>
            <h3>Fee Receipt</h3>
          </div>
          <div className="muted small">
            Invoice #{String(inv.id).padStart(4, "0")}
            <br />
            {dateLabel(inv.created_at)}
          </div>
        </div>

        <div className="kv">
          <span>Student</span>
          <b>{inv.student_name}</b>
        </div>
        <div className="kv">
          <span>Email</span>
          <b className="small">{inv.student_email}</b>
        </div>
        <div className="kv">
          <span>Month</span>
          <b>{monthLabel(inv.period)}</b>
        </div>
        <div className="kv">
          <span>Due date</span>
          <b>{dateLabel(inv.due_date)}</b>
        </div>
        <div className="kv">
          <span>Invoice amount</span>
          <b className="money">{money(inv.amount)}</b>
        </div>
        <div className="kv">
          <span>Paid</span>
          <b className="money" style={{ color: "#1f7a4d" }}>{money(inv.paid)}</b>
        </div>
        <div className="kv">
          <span>Balance</span>
          <b className="money" style={{ color: inv.balance > 0 ? "#a83232" : "#1f7a4d" }}>
            {money(inv.balance)}
          </b>
        </div>

        {data.payments.length > 0 && (
          <>
            <h4 style={{ marginTop: 18, marginBottom: 6 }}>Payments</h4>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Amount</th>
                    <th>Method</th>
                    <th>Received by</th>
                    <th>Notes</th>
                    {data.canManage && <th className="no-print" />}
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="small">{dateLabel(p.paid_at)}</td>
                      <td className="money">{money(p.amount)}</td>
                      <td>{METHOD_LABEL[p.method] || p.method}</td>
                      <td className="small">{p.received_by_name || "—"}</td>
                      <td className="small">{p.notes || "—"}</td>
                      {data.canManage && (
                        <td className="actions no-print">
                          <button className="small danger" onClick={() => removePayment(p)}>
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <p className="muted small" style={{ marginTop: 14 }}>
          This is a computer-generated receipt. The payment was recorded manually.
        </p>
      </div>

      {data.canManage && inv.balance > 0 && (
        <form className="card no-print" onSubmit={addPayment} style={{ marginTop: 16 }}>
          <h3>Record payment</h3>
          <div className="form-grid">
            <label>Amount (max {money(inv.balance)})</label>
            <input
              type="number"
              min={0.01}
              max={inv.balance}
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              required
            />

            <label>Method</label>
            <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
              <option value="cash">Cash</option>
              <option value="bank">Bank transfer</option>
              <option value="jazzcash">JazzCash</option>
              <option value="easypaisa">Easypaisa</option>
              <option value="other">Other</option>
            </select>

            <label>Paid date</label>
            <input
              type="date"
              value={form.paid_at}
              onChange={(e) => setForm({ ...form, paid_at: e.target.value })}
              required
            />

            <label>Notes (optional)</label>
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Receipt no, remarks..."
            />

            <button disabled={busy || !form.amount || Number(form.amount) <= 0}>
              {busy ? "Saving..." : "Record payment"}
            </button>
          </div>
        </form>
      )}

      {data.canManage && inv.balance <= 0 && (
        <div className="card no-print" style={{ marginTop: 16 }}>
          <b>This invoice is fully paid.</b>
          <p className="muted small" style={{ margin: "6px 0 0" }}>
            To correct it, delete a payment and then record a new one.
          </p>
        </div>
      )}
    </div>
  );
}
