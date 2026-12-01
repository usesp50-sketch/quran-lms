import { Router } from "express";
import { pool } from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const parseId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const METHODS = ["cash", "bank", "jazzcash", "easypaisa", "other"];

const money = (v) => Math.round(Number(v || 0) * 100) / 100;

const normalizePeriod = (value) => {
  const s = String(value || "").trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : null;
};

const normalizeDate = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const s = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

const today = () => new Date().toISOString().slice(0, 10);

async function loadInvoice(id) {
  const [rows] = await pool.query(
    `SELECT i.*, u.name AS student_name, u.email AS student_email,
            (SELECT COALESCE(SUM(p.amount), 0) FROM fee_payments p WHERE p.invoice_id = i.id) AS paid
     FROM fee_invoices i JOIN users u ON u.id = i.student_id
     WHERE i.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

async function recalcInvoice(invoiceId) {
  const [rows] = await pool.query(
    `SELECT i.amount, COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id = i.id), 0) AS paid
     FROM fee_invoices i WHERE i.id = ?`,
    [invoiceId]
  );
  if (!rows.length) return;
  const amount = money(rows[0].amount);
  const paid = money(rows[0].paid);
  const status = paid <= 0 ? "unpaid" : paid + 0.009 < amount ? "partial" : "paid";
  await pool.query("UPDATE fee_invoices SET status = ? WHERE id = ?", [status, invoiceId]);
}

const canView = (invoice, user) =>
  user.role === "admin" || (user.role === "student" && invoice.student_id === user.id);

const summarize = (rows) => {
  const summary = { billed: 0, collected: 0, outstanding: 0, count: rows.length, unpaid: 0, partial: 0, paid: 0 };
  for (const r of rows) {
    const amount = money(r.amount);
    const paid = money(r.paid);
    summary.billed += amount;
    summary.collected += paid;
    summary.outstanding += Math.max(0, amount - paid);
    summary[r.status] = (summary[r.status] || 0) + 1;
  }
  summary.billed = money(summary.billed);
  summary.collected = money(summary.collected);
  summary.outstanding = money(summary.outstanding);
  return summary;
};

// list invoices (admin: all, student: own) + summary
router.get("/", async (req, res, next) => {
  try {
    const { id, role } = req.user;
    if (role === "teacher") return res.status(403).json({ error: "Fees are only available to admins and students." });

    const where = [];
    const params = [];

    if (role === "student") {
      where.push("i.student_id = ?");
      params.push(id);
    } else if (req.query.student_id !== undefined && req.query.student_id !== "") {
      const studentId = parseId(req.query.student_id);
      if (!studentId) return res.status(400).json({ error: "Invalid student filter." });
      where.push("i.student_id = ?");
      params.push(studentId);
    }

    if (req.query.status !== undefined && req.query.status !== "") {
      if (!["unpaid", "partial", "paid"].includes(req.query.status))
        return res.status(400).json({ error: "Invalid status filter." });
      where.push("i.status = ?");
      params.push(req.query.status);
    }

    if (req.query.period !== undefined && req.query.period !== "") {
      const period = normalizePeriod(req.query.period);
      if (!period) return res.status(400).json({ error: "Enter the period in YYYY-MM format." });
      where.push("i.period = ?");
      params.push(period);
    }

    const [rows] = await pool.query(
      `SELECT i.id, i.student_id, i.period, i.amount, i.due_date, i.status, i.created_at,
              u.name AS student_name, u.email AS student_email,
              COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id = i.id), 0) AS paid
       FROM fee_invoices i JOIN users u ON u.id = i.student_id
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY i.period DESC, u.name
       LIMIT 500`,
      params
    );

    const invoices = rows.map((r) => {
      const amount = money(r.amount);
      const paid = money(r.paid);
      return { ...r, amount, paid, balance: money(Math.max(0, amount - paid)) };
    });

    res.json({ invoices, summary: summarize(invoices) });
  } catch (e) {
    next(e);
  }
});

// active students for invoice form (admin)
router.get("/students", requireRole("admin"), async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      "SELECT id, name, email FROM users WHERE role = 'student' AND status = 'active' ORDER BY name"
    );
    res.json({ students: rows });
  } catch (e) {
    next(e);
  }
});

// generate monthly invoices for all active students (admin)
router.post("/generate", requireRole("admin"), async (req, res, next) => {
  try {
    const period = normalizePeriod(req.body.period);
    if (!period) return res.status(400).json({ error: "Enter the period in YYYY-MM format." });

    const amount = money(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      return res.status(400).json({ error: "Amount must be greater than 0." });

    const dueDate = normalizeDate(req.body.due_date);
    if (req.body.due_date && !dueDate)
      return res.status(400).json({ error: "Enter the due date in YYYY-MM-DD format." });

    const [students] = await pool.query(
      "SELECT id FROM users WHERE role = 'student' AND status = 'active'"
    );
    if (students.length === 0) return res.json({ created: 0, skipped: 0 });

    let created = 0;
    let skipped = 0;
    for (const s of students) {
      const [existing] = await pool.query(
        "SELECT id FROM fee_invoices WHERE student_id = ? AND period = ? LIMIT 1",
        [s.id, period]
      );
      if (existing.length) {
        skipped += 1;
        continue;
      }

      try {
        const [result] = await pool.query(
          `INSERT INTO fee_invoices (student_id, period, amount, due_date, status)
           VALUES (?, ?, ?, ?, 'unpaid')`,
          [s.id, period, amount, dueDate]
        );
        if (result.insertId) created += 1;
        else skipped += 1;
      } catch (e) {
        if (e?.code === "ER_DUP_ENTRY") skipped += 1;
        else throw e;
      }
    }

    res.status(201).json({ created, skipped, message: `Created ${created} invoice(s); ${skipped} already existed.` });
  } catch (e) {
    next(e);
  }
});

// create invoice (admin)
router.post("/invoices", requireRole("admin"), async (req, res, next) => {
  try {
    const studentId = parseId(req.body.student_id);
    if (!studentId) return res.status(400).json({ error: "Please select a student." });

    const [students] = await pool.query(
      "SELECT id FROM users WHERE id = ? AND role = 'student' AND status = 'active' LIMIT 1",
      [studentId]
    );
    if (!students.length) return res.status(400).json({ error: "This is not an active student." });

    const period = normalizePeriod(req.body.period);
    if (!period) return res.status(400).json({ error: "Enter the period in YYYY-MM format." });

    const amount = money(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      return res.status(400).json({ error: "Amount must be greater than 0." });

    const dueDate = normalizeDate(req.body.due_date);
    if (req.body.due_date && !dueDate)
      return res.status(400).json({ error: "Enter the due date in YYYY-MM-DD format." });

    const [result] = await pool.query(
      "INSERT INTO fee_invoices (student_id, period, amount, due_date, status) VALUES (?, ?, ?, ?, 'unpaid')",
      [studentId, period, amount, dueDate]
    );

    res.status(201).json({ id: result.insertId, message: "Invoice created." });
  } catch (e) {
    if (e?.code === "ER_DUP_ENTRY")
      return res.status(409).json({ error: "This student already has an invoice for this month." });
    next(e);
  }
});

// invoice detail + payments (admin or owning student)
router.get("/invoices/:id", async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid invoice." });

    const invoice = await loadInvoice(id);
    if (!invoice) return res.status(404).json({ error: "Invoice not found." });
    if (!canView(invoice, req.user))
      return res.status(403).json({ error: "This invoice is not available to your account." });

    const [payments] = await pool.query(
      `SELECT p.id, p.amount, p.method, p.paid_at, p.notes, p.created_at, u.name AS received_by_name
       FROM fee_payments p LEFT JOIN users u ON u.id = p.received_by
       WHERE p.invoice_id = ? ORDER BY p.paid_at DESC, p.id DESC`,
      [id]
    );

    const amount = money(invoice.amount);
    const paid = money(invoice.paid);

    res.json({
      invoice: {
        id: invoice.id,
        student_id: invoice.student_id,
        student_name: invoice.student_name,
        student_email: invoice.student_email,
        period: invoice.period,
        amount,
        due_date: invoice.due_date,
        status: invoice.status,
        created_at: invoice.created_at,
        paid,
        balance: money(Math.max(0, amount - paid)),
      },
      payments: payments.map((p) => ({ ...p, amount: money(p.amount) })),
      canManage: req.user.role === "admin",
    });
  } catch (e) {
    next(e);
  }
});

// edit invoice (admin)
router.put("/invoices/:id", requireRole("admin"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid invoice." });

    const invoice = await loadInvoice(id);
    if (!invoice) return res.status(404).json({ error: "Invoice not found." });

    const amount = req.body.amount === undefined ? money(invoice.amount) : money(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      return res.status(400).json({ error: "Amount must be greater than 0." });

    let dueDate = invoice.due_date;
    if (req.body.due_date !== undefined) {
      if (req.body.due_date !== null && req.body.due_date !== "" && !normalizeDate(req.body.due_date))
        return res.status(400).json({ error: "Enter the due date in YYYY-MM-DD format." });
      dueDate = normalizeDate(req.body.due_date);
    }

    await pool.query("UPDATE fee_invoices SET amount = ?, due_date = ? WHERE id = ?", [amount, dueDate, id]);
    await recalcInvoice(id);

    res.json({ message: "Invoice updated." });
  } catch (e) {
    next(e);
  }
});

// delete invoice (admin)
router.delete("/invoices/:id", requireRole("admin"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid invoice." });

    const invoice = await loadInvoice(id);
    if (!invoice) return res.status(404).json({ error: "Invoice not found." });

    await pool.query("DELETE FROM fee_invoices WHERE id = ?", [id]);
    res.json({ message: "Invoice deleted." });
  } catch (e) {
    next(e);
  }
});

// record payment (admin)
router.post("/invoices/:id/payments", requireRole("admin"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid invoice." });

    const invoice = await loadInvoice(id);
    if (!invoice) return res.status(404).json({ error: "Invoice not found." });

    const amount = money(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      return res.status(400).json({ error: "Payment amount must be greater than 0." });

    const balance = money(money(invoice.amount) - money(invoice.paid));
    if (balance <= 0) return res.status(400).json({ error: "This invoice is already paid." });
    if (amount - 0.009 > balance)
      return res.status(400).json({ error: `The balance is only ${balance}. You cannot record a larger payment.` });

    const method = METHODS.includes(req.body.method) ? req.body.method : null;
    if (!method) return res.status(400).json({ error: "Please select a payment method." });

    let paidAt = req.body.paid_at === undefined || req.body.paid_at === "" ? today() : normalizeDate(req.body.paid_at);
    if (!paidAt) return res.status(400).json({ error: "Enter the paid date in YYYY-MM-DD format." });

    const notes = String(req.body.notes || "").trim().slice(0, 255) || null;

    const [result] = await pool.query(
      `INSERT INTO fee_payments (invoice_id, amount, method, paid_at, received_by, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, amount, method, paidAt, req.user.id, notes]
    );

    await recalcInvoice(id);
    const updated = await loadInvoice(id);

    res.status(201).json({
      id: result.insertId,
      message: "Payment recorded.",
      status: updated.status,
      balance: money(Math.max(0, money(updated.amount) - money(updated.paid))),
    });
  } catch (e) {
    next(e);
  }
});

// delete a payment (admin correction)
router.delete("/payments/:id", requireRole("admin"), async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid payment." });

    const [rows] = await pool.query("SELECT id, invoice_id FROM fee_payments WHERE id = ? LIMIT 1", [id]);
    if (!rows.length) return res.status(404).json({ error: "Payment not found." });

    await pool.query("DELETE FROM fee_payments WHERE id = ?", [id]);
    await recalcInvoice(rows[0].invoice_id);

    res.json({ message: "Payment deleted." });
  } catch (e) {
    next(e);
  }
});

export default router;
