import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { dateLabel, money, monthLabel } from "../format";

const statusClass = { paid: "st-active", partial: "st-pending", unpaid: "st-rejected" };

export default function Fees() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState({ invoices: [], summary: {} });
  const [status, setStatus] = useState("");
  const [period, setPeriod] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const isAdmin = user.role === "admin";

  async function load() {
    try {
      const qs = new URLSearchParams();
      if (status) qs.set("status", status);
      if (period) qs.set("period", period);
      const d = await api(`/fees${qs.toString() ? `?${qs}` : ""}`);
      setData({ invoices: d.invoices || [], summary: d.summary || {} });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, period]);

  async function remove(inv) {
    if (!window.confirm(`Delete ${inv.student_name}'s ${monthLabel(inv.period)} invoice?`)) return;
    try {
      await api(`/fees/invoices/${inv.id}`, { method: "DELETE" });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const invoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data.invoices;
    return data.invoices.filter(
      (i) =>
        i.student_name?.toLowerCase().includes(q) ||
        i.student_email?.toLowerCase().includes(q) ||
        i.period?.includes(q)
    );
  }, [data.invoices, query]);

  const s = data.summary;

  return (
    <>
      <div className="page-actions">
        <div>
          <h2>Fees</h2>
          <div className="muted small">
            {isAdmin ? "Manual invoices, payments, and receipts." : "Your monthly fees and receipts."}
          </div>
        </div>
        {isAdmin && (
          <div className="btn-row">
            <Link className="btn light" to="/fees/generate">
              Generate monthly
            </Link>
            <Link className="btn" to="/fees/new">
              + New invoice
            </Link>
          </div>
        )}
      </div>

      {error && <div className="alert">{error}</div>}

      <div className="cards fees-summary">
        <div className="card stat-card">
          <div className="muted small">Billed</div>
          <div className="stat money">{money(s.billed)}</div>
          <div className="muted small">{s.count || 0} invoices</div>
        </div>
        <div className="card stat-card">
          <div className="muted small">Collected</div>
          <div className="stat money" style={{ color: "#1f7a4d" }}>{money(s.collected)}</div>
          <div className="muted small">{s.paid || 0} paid</div>
        </div>
        <div className="card stat-card">
          <div className="muted small">Outstanding</div>
          <div className="stat money" style={{ color: "#a83232" }}>{money(s.outstanding)}</div>
          <div className="muted small">
            {s.unpaid || 0} unpaid · {s.partial || 0} partial
          </div>
        </div>
        <div className="card stat-card">
          <div className="muted small">Recovery</div>
          <div className="stat">
            {s.billed > 0 ? Math.round((Number(s.collected) / Number(s.billed)) * 100) : 0}%
          </div>
          <div className="muted small">collected vs billed</div>
        </div>
      </div>

      <div className="fees-filters">
        <input
          placeholder={isAdmin ? "Search student / period..." : "Search period..."}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="unpaid">Unpaid</option>
          <option value="partial">Partial</option>
          <option value="paid">Paid</option>
        </select>
        <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        {(status || period) && (
          <button className="small light" onClick={() => { setStatus(""); setPeriod(""); }}>
            Clear
          </button>
        )}
      </div>

      {loading ? (
        <div className="card muted">Loading fees...</div>
      ) : invoices.length === 0 ? (
        <div className="card muted">
          {isAdmin
            ? "No invoices found. Start with '+ New invoice' or 'Generate monthly'."
            : "No fee records yet."}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {isAdmin && <th>Student</th>}
                <th>Month</th>
                <th>Amount</th>
                <th>Paid</th>
                <th>Balance</th>
                <th>Due</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  {isAdmin && (
                    <td>
                      <b>{inv.student_name}</b>
                      <div className="muted small">{inv.student_email}</div>
                    </td>
                  )}
                  <td>{monthLabel(inv.period)}</td>
                  <td className="money">{money(inv.amount)}</td>
                  <td className="money">{money(inv.paid)}</td>
                  <td className="money">{money(inv.balance)}</td>
                  <td className="small">{dateLabel(inv.due_date)}</td>
                  <td>
                    <span className={`badge ${statusClass[inv.status] || ""}`}>{inv.status}</span>
                  </td>
                  <td className="actions">
                    <button className="small" onClick={() => navigate(`/fees/${inv.id}`)}>
                      View
                    </button>
                    {isAdmin && (
                      <button className="small danger" onClick={() => remove(inv)}>
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <p className="muted small" style={{ marginTop: 12 }}>
          Tip: use "Generate monthly" to create invoices for all active students in one click.
        </p>
      )}
    </>
  );
}
