const BASE = process.env.SMOKE_BASE || "http://localhost:5000/api";

async function call(path, { method = "GET", body, token } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const report = [];
const check = (name, ok, extra = "") => {
  report.push(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`);
  if (!ok) process.exitCode = 1;
};

const health = await call("/health");
check("health", health.status === 200 && health.data.ok);

const bad = await call("/auth/login", { method: "POST", body: { email: "admin@quran.test", password: "wrong" } });
check("login wrong password -> 401", bad.status === 401);

const admin = await call("/auth/login", {
  method: "POST",
  body: { email: "admin@quran.test", password: "admin123" },
});
check("admin login", admin.status === 200 && !!admin.data.token);
const adminToken = admin.data.token;

const teacher = await call("/auth/login", {
  method: "POST",
  body: { email: "teacher@quran.test", password: "teacher123" },
});
check("teacher login", teacher.status === 200);

const student = await call("/auth/login", {
  method: "POST",
  body: { email: "student@quran.test", password: "student123" },
});
check("student login", student.status === 200);

const email = `test${Date.now()}@quran.test`;
const reg = await call("/auth/register", {
  method: "POST",
  body: { name: "Test Student", email, password: "test123", role: "student" },
});
check("register", reg.status === 201);

const dup = await call("/auth/register", {
  method: "POST",
  body: { name: "Test Student", email, password: "test123" },
});
check("duplicate email -> 409", dup.status === 409);

const weak = await call("/auth/register", {
  method: "POST",
  body: { name: "X", email: "x@y.z", password: "123" },
});
check("weak input -> 400", weak.status === 400);

const pendingBefore = await call("/auth/login", {
  method: "POST",
  body: { email, password: "test123" },
});
check("new user cannot login before approval", pendingBefore.status === 403);

const list = await call("/admin/users?status=pending", { token: adminToken });
check("admin pending list", list.status === 200 && Array.isArray(list.data.users));
const target = list.data.users.find((u) => u.email === email);
check("new user appears in pending list", !!target);

const noAuth = await call("/admin/users");
check("admin route without token -> 401", noAuth.status === 401);

const studentOnAdmin = await call("/admin/users", { token: student.data.token });
check("student on admin route -> 403", studentOnAdmin.status === 403);

const approve = await call(`/admin/users/${target.id}/status`, {
  method: "PATCH",
  token: adminToken,
  body: { status: "active" },
});
check("admin approves user", approve.status === 200);

const afterApprove = await call("/auth/login", {
  method: "POST",
  body: { email, password: "test123" },
});
check("approved user can login", afterApprove.status === 200);

const me = await call("/auth/me", { token: afterApprove.data.token });
check("me endpoint", me.status === 200 && me.data.user.email === email);

const self = await call(`/admin/users/${admin.data.user.id}/status`, {
  method: "PATCH",
  token: adminToken,
  body: { status: "rejected" },
});
check("admin cannot change own status -> 400", self.status === 400);

const dashAdmin = await call("/dashboard", { token: adminToken });
check("admin dashboard", dashAdmin.status === 200 && dashAdmin.data.role === "admin");

const dashTeacher = await call("/dashboard", { token: teacher.data.token });
check(
  "teacher dashboard",
  dashTeacher.status === 200 && dashTeacher.data.stats.myCourses >= 1,
  JSON.stringify(dashTeacher.data.stats || {})
);

const dashStudent = await call("/dashboard", { token: student.data.token });
check("student dashboard", dashStudent.status === 200 && dashStudent.data.role === "student");

console.log(report.join("\n"));

// cleanup test accounts
try {
  const { default: mysql } = await import("mysql2/promise");
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASS || "",
    database: process.env.DB_NAME || "quran_lms",
  });
  await conn.query("DELETE FROM users WHERE email LIKE 'test%@quran.test'");
  await conn.end();
  console.log("Cleanup: test accounts removed.");
} catch (e) {
  console.log("Cleanup skipped:", e.message);
}
