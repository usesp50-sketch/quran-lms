const BASE = process.env.BASE || "http://localhost:5055/api";

async function call(path, { token, method = "GET", body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function login(email, password) {
  const r = await call("/auth/login", { method: "POST", body: { email, password } });
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data.token;
}

const admin = await login("usesp50@gmail.com", "mccEHImZpbD3tZAD");
const teacher = await login("teacher@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
};

for (const [role, token] of [
  ["admin", admin],
  ["teacher", teacher],
  ["student", student],
]) {
  const d = await call("/dashboard", { token });
  check(
    `${role} dashboard`,
    d.status === 200 && d.data.role === role && d.data.stats,
    JSON.stringify({ next: d.data.nextClass?.id, streak: d.data.streak?.current, stats: d.data.stats })
  );
}

const classes = await call("/classes", { token: teacher });
check(
  "classes list + cutoffHours",
  classes.status === 200 && Array.isArray(classes.data.classes) && classes.data.cutoffHours >= 4,
  `count=${classes.data.classes?.length} cutoff=${classes.data.cutoffHours}`
);

const students = await call("/teachers/students", { token: teacher });
check(
  "teacher students",
  students.status === 200 && Array.isArray(students.data.students),
  `count=${students.data.students?.length}`
);

if (students.data.students?.length) {
  const sid = students.data.students[0].id;
  const profile = await call(`/teachers/students/${sid}`, { token: teacher });
  check(
    "teacher student profile",
    profile.status === 200 && profile.data.student?.id === sid && profile.data.streak,
    `courses=${profile.data.courses?.length} classes=${profile.data.classes?.length}`
  );

  const forbidden = await call(`/teachers/students/${sid}`, { token: student });
  check("student cannot open teacher student profile", forbidden.status === 403);
}

const reqs = await call("/classes/reschedule/requests", { token: teacher });
check("reschedule requests", reqs.status === 200 && Array.isArray(reqs.data.requests));

const fees = await call("/fees", { token: admin });
check("fees API removed", fees.status === 404);

const courses = await call("/courses", { token: teacher });
const courseId = courses.data.courses?.[0]?.id;
if (courseId) {
  const rejected = await call("/classes", {
    token: teacher,
    method: "POST",
    body: {
      course_id: courseId,
      title: "Phase 1 duration check",
      type: "batch",
      scheduled_at: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 19).replace("T", " "),
      duration_min: 55,
    },
  });
  check("non-30-minute class rejected", rejected.status === 400, JSON.stringify(rejected.data));

  const created = await call("/classes", {
    token: teacher,
    method: "POST",
    body: {
      course_id: courseId,
      title: "Phase 1 duration check",
      type: "batch",
      scheduled_at: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 19).replace("T", " "),
    },
  });
  check("create class is 30 minutes", created.status === 201 && created.data.duration_min === 30, JSON.stringify(created.data));
  if (created.data.id) {
    const detail = await call(`/classes/${created.data.id}`, { token: teacher });
    check("stored duration is 30", detail.data.class?.duration_min === 30);
    const ext = await call(`/classes/${created.data.id}/extend`, {
      token: teacher,
      method: "POST",
      body: { minutes: 10 },
    });
    check("extend adds 10 minutes", ext.status === 200 && ext.data.duration_min === 40, JSON.stringify(ext.data));
    const badExt = await call(`/classes/${created.data.id}/extend`, {
      token: teacher,
      method: "POST",
      body: { minutes: 7 },
    });
    check("extend rejects 7 minutes", badExt.status === 400);
    const back = await call(`/classes/${created.data.id}`, { token: teacher });
    if (back.data.class?.status === "scheduled" || back.data.class?.status === "live") {
      await call(`/classes/${created.data.id}/status`, { token: teacher, method: "PATCH", body: { status: "ended" } });
    }
    await call(`/classes/${created.data.id}`, { token: teacher, method: "DELETE" });
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exit(1);
