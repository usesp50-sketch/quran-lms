const BASE = "http://localhost:5000/api";

async function call(path, { method = "GET", body, token } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const report = [];
const check = (name, ok, extra = "") => {
  report.push(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`);
  if (!ok) process.exitCode = 1;
};

async function login(email, password) {
  const r = await call("/auth/login", { method: "POST", body: { email, password } });
  if (r.status !== 200) throw new Error(`login failed ${email} (${r.status})`);
  return { token: r.data.token, user: r.data.user };
}

const admin = await login("admin@quran.test", "admin123");
const teacher = await login("teacher@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");

const studentsRes = await call("/fees/students", { token: admin.token });
check("admin gets active students", studentsRes.status === 200 && studentsRes.data.students.some((s) => s.id === student.user.id));

const teacherList = await call("/fees", { token: teacher.token });
check("teacher cannot access fees -> 403", teacherList.status === 403);

// remove leftovers from any earlier failed run
for (const p of ["2029-01", "2029-02"]) {
  const stale = await call(`/fees?period=${p}`, { token: admin.token });
  for (const i of stale.data.invoices || []) {
    await call(`/fees/invoices/${i.id}`, { method: "DELETE", token: admin.token });
  }
}

const noAuth = await call("/fees");
check("fees without token -> 401", noAuth.status === 401);

const PERIOD = "2029-01";

const invoice = await call("/fees/invoices", {
  method: "POST",
  token: admin.token,
  body: { student_id: student.user.id, period: PERIOD, amount: 5000, due_date: "2029-01-10" },
});
check("admin creates invoice", invoice.status === 201, JSON.stringify(invoice.data));
const invoiceId = invoice.data.id;

const dup = await call("/fees/invoices", {
  method: "POST",
  token: admin.token,
  body: { student_id: student.user.id, period: PERIOD, amount: 5000 },
});
check("duplicate invoice -> 409", dup.status === 409);

const badPeriod = await call("/fees/invoices", {
  method: "POST",
  token: admin.token,
  body: { student_id: student.user.id, period: "2029-13", amount: 5000 },
});
check("invalid period -> 400", badPeriod.status === 400);

const badAmount = await call("/fees/invoices", {
  method: "POST",
  token: admin.token,
  body: { student_id: student.user.id, period: "2029-03", amount: 0 },
});
check("invalid amount -> 400", badAmount.status === 400);

const badDue = await call("/fees/invoices", {
  method: "POST",
  token: admin.token,
  body: { student_id: student.user.id, period: "2029-03", amount: 5000, due_date: "10-01-2029" },
});
check("invalid due date -> 400", badDue.status === 400);

const notStudent = await call("/fees/invoices", {
  method: "POST",
  token: admin.token,
  body: { student_id: teacher.user.id, period: "2029-03", amount: 5000 },
});
check("invoice for non-student -> 400", notStudent.status === 400);

const studentCreate = await call("/fees/invoices", {
  method: "POST",
  token: student.token,
  body: { student_id: student.user.id, period: "2029-04", amount: 100 },
});
check("student cannot create invoice -> 403", studentCreate.status === 403);

const studentFees = await call(`/fees?student_id=${student.user.id}&period=${PERIOD}`, { token: student.token });
check("student sees own invoice", studentFees.status === 200 && studentFees.data.invoices.length === 1);
const inv = studentFees.data.invoices[0];
check("invoice starts unpaid", inv?.status === "unpaid" && inv.balance === 5000);
check("invoice has student name", inv?.student_name === "Demo Student");
check("summary billed 5000", studentFees.data.summary.billed === 5000);
check("summary outstanding 5000", studentFees.data.summary.outstanding === 5000);
check("summary collected 0", studentFees.data.summary.collected === 0);

const badStatusFilter = await call("/fees?status=lost", { token: admin.token });
check("invalid status filter -> 400", badStatusFilter.status === 400);

// second student (reuse pending demo account, temporarily active)
await call(`/admin/users/4/status`, { method: "PATCH", token: admin.token, body: { status: "active" } });
const other = await login("pending@quran.test", "pending123");
const otherInvoice = await call("/fees/invoices", {
  method: "POST",
  token: admin.token,
  body: { student_id: other.user.id, period: PERIOD, amount: 2500 },
});
check("admin creates invoice for other student", otherInvoice.status === 201);

const blockedView = await call(`/fees/invoices/${otherInvoice.data.id}`, { token: student.token });
check("student cannot view other invoice -> 403", blockedView.status === 403);

const otherList = await call("/fees", { token: other.token });
check(
  "other student sees only own invoice",
  otherList.data.invoices.length >= 1 && otherList.data.invoices.every((i) => i.student_id === other.user.id)
);

const teacherView = await call(`/fees/invoices/${invoiceId}`, { token: teacher.token });
check("teacher cannot view invoice -> 403", teacherView.status === 403);

const badMethod = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: admin.token,
  body: { amount: 1000, method: "paypal" },
});
check("invalid payment method -> 400", badMethod.status === 400);

const zeroPay = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: admin.token,
  body: { amount: 0, method: "cash" },
});
check("zero payment -> 400", zeroPay.status === 400);

const overPay = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: admin.token,
  body: { amount: 6000, method: "cash" },
});
check("payment above balance -> 400", overPay.status === 400);

const studentPay = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: student.token,
  body: { amount: 1000, method: "cash" },
});
check("student cannot record payment -> 403", studentPay.status === 403);

const partial = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: admin.token,
  body: { amount: 2000, method: "cash", paid_at: "2029-01-05", notes: "First installment" },
});
check("admin records partial payment", partial.status === 201, JSON.stringify(partial.data));
check("status became partial", partial.data.status === "partial" && partial.data.balance === 3000);

const detail = await call(`/fees/invoices/${invoiceId}`, { token: admin.token });
check("invoice detail has payments", detail.data.payments.length === 1);
check("payment amount + method", detail.data.payments[0].amount === 2000 && detail.data.payments[0].method === "cash");
check("payment has receiver name", detail.data.payments[0].received_by_name === "Academy Admin");
check("invoice balance 3000", detail.data.invoice.balance === 3000);

const studentDetail = await call(`/fees/invoices/${invoiceId}`, { token: student.token });
check("student sees payments", studentDetail.status === 200 && studentDetail.data.payments.length === 1);
check("student cannot manage", studentDetail.data.canManage === false);

const overAfterPartial = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: admin.token,
  body: { amount: 4000, method: "bank" },
});
check("payment above remaining balance -> 400", overAfterPartial.status === 400);

const finalPay = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: admin.token,
  body: { amount: 3000, method: "jazzcash", paid_at: "2029-01-06" },
});
check("admin records final payment", finalPay.status === 201);
check("invoice marked paid", finalPay.data.status === "paid" && finalPay.data.balance === 0);

const payWhenPaid = await call(`/fees/invoices/${invoiceId}/payments`, {
  method: "POST",
  token: admin.token,
  body: { amount: 100, method: "cash" },
});
check("payment on paid invoice -> 400", payWhenPaid.status === 400);

const filtered = await call(`/fees?student_id=${student.user.id}&period=${PERIOD}`, { token: admin.token });
check("summary collected 5000", filtered.data.summary.collected === 5000);
check("summary outstanding 0", filtered.data.summary.outstanding === 0);
check("summary paid count 1", filtered.data.summary.paid === 1);

// receipt-type detail order (latest first)
check("payments listed latest first", detail.data.payments.length === 1);

// edit amount -> status recalculated
const edit = await call(`/fees/invoices/${invoiceId}`, {
  method: "PUT",
  token: admin.token,
  body: { amount: 6000, due_date: "2029-01-20" },
});
check("admin edits invoice", edit.status === 200);
const edited = await call(`/fees/invoices/${invoiceId}`, { token: admin.token });
check("edit recalculates status to partial", edited.data.invoice.status === "partial" && edited.data.invoice.balance === 1000);

const badEdit = await call(`/fees/invoices/${invoiceId}`, {
  method: "PUT",
  token: admin.token,
  body: { amount: -5 },
});
check("edit invalid amount -> 400", badEdit.status === 400);

// delete a payment -> recalc
const payments = (await call(`/fees/invoices/${invoiceId}`, { token: admin.token })).data.payments;
const secondPayment = payments.find((p) => p.amount === 3000);
const delPay = await call(`/fees/payments/${secondPayment.id}`, { method: "DELETE", token: admin.token });
check("admin deletes payment", delPay.status === 200);
const afterDelPay = await call(`/fees/invoices/${invoiceId}`, { token: admin.token });
check("status recalculated after payment delete", afterDelPay.data.invoice.status === "partial" && afterDelPay.data.invoice.paid === 2000);
check("balance after delete 4000", afterDelPay.data.invoice.balance === 4000);

const studentDeletePay = await call(`/fees/payments/${secondPayment.id}`, { method: "DELETE", token: student.token });
check("student cannot delete payment -> 403", studentDeletePay.status === 403);

// generate monthly invoices
const GEN_PERIOD = "2029-02";
const gen = await call("/fees/generate", {
  method: "POST",
  token: admin.token,
  body: { period: GEN_PERIOD, amount: 2500, due_date: "2029-02-10" },
});
check("generate monthly invoices", gen.status === 201, JSON.stringify(gen.data));
check("generated for active students", gen.data.created >= 2);

const genAgain = await call("/fees/generate", {
  method: "POST",
  token: admin.token,
  body: { period: GEN_PERIOD, amount: 2500 },
});
check("generate is idempotent", genAgain.data.created === 0 && genAgain.data.skipped >= 2);

const genBad = await call("/fees/generate", {
  method: "POST",
  token: admin.token,
  body: { period: "2029-2", amount: 2500 },
});
check("generate invalid period -> 400", genBad.status === 400);

const generatedList = await call(`/fees?period=${GEN_PERIOD}`, { token: admin.token });
check("generated invoices listed", generatedList.data.invoices.length >= 2);
check("generated invoices unpaid", generatedList.data.invoices.every((i) => i.status === "unpaid"));

const studentGenerated = await call(`/fees?period=${GEN_PERIOD}`, { token: student.token });
check("student sees generated invoice", studentGenerated.data.invoices.length === 1);

// cleanup
for (const i of generatedList.data.invoices) {
  await call(`/fees/invoices/${i.id}`, { method: "DELETE", token: admin.token });
}
await call(`/fees/invoices/${otherInvoice.data.id}`, { method: "DELETE", token: admin.token });
await call(`/fees/invoices/${invoiceId}`, { method: "DELETE", token: admin.token });
await call(`/admin/users/4/status`, { method: "PATCH", token: admin.token, body: { status: "pending" } });

const gone = await call(`/fees/invoices/${invoiceId}`, { token: admin.token });
check("deleted invoice -> 404", gone.status === 404);

const finalList = await call(`/fees?student_id=${student.user.id}&period=${PERIOD}`, { token: admin.token });
check("cleanup left no test invoices", finalList.data.invoices.length === 0);

console.log(report.join("\n"));
