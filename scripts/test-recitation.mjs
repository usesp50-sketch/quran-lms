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

const admin = await login("admin@quran.test", "admin123");
const teacher = await login("teacher@quran.test", "teacher123");
const otherTeacher = await login("ayesha@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
};

// Demo data attaches the Quran page to the seeded daily class. That class drops
// out of "next class" once its time has passed, so find any class that really
// has a page instead of trusting the dashboard order.
const classList = await call("/classes", { token: teacher });
let classId = null;
for (const c of classList.data.classes || []) {
  const p = await call(`/recitation/classes/${c.id}/pages`, { token: teacher });
  if (p.status === 200 && (p.data.pages || []).length >= 1) {
    classId = c.id;
    break;
  }
}
if (!classId) throw new Error("No demo class with an attached recitation page found. Run seed-demo.mjs.");

const pages = await call(`/recitation/classes/${classId}/pages`, { token: teacher });
check("teacher sees attached page", pages.status === 200 && pages.data.pages.length >= 1, JSON.stringify(pages.data.pages?.[0]));

const page = await call(`/recitation/classes/${classId}/pages/1`, { token: student });
check(
  "student opens page with lines",
  page.status === 200 && page.data.page.lines.length >= 5 && String(page.data.page.image_data).startsWith("data:image/"),
  `lines=${page.data.page?.lines?.length}`
);

const outsider = await call(`/recitation/classes/${classId}/pages`, { token: otherTeacher });
check("other teacher is blocked", outsider.status === 403);

const studentUpload = await call(`/recitation/classes/${classId}/pages`, {
  token: student,
  method: "POST",
  body: { page_no: 2, image_data: "data:image/png;base64,iVBORw0KGgo=", width: 10, height: 10, lines: [] },
});
check("student cannot attach a page", studentUpload.status === 403);

const tinyPng =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const attach = await call(`/recitation/classes/${classId}/pages`, {
  token: teacher,
  method: "POST",
  body: {
    page_no: 2,
    image_data: tinyPng,
    width: 120,
    height: 160,
    lines: [{ i: 0, text: "بسم الله الرحمن الرحيم", x: 0.1, y: 0.2, w: 0.8, h: 0.08 }],
  },
});
check("teacher attaches a page", attach.status === 201 && attach.data.line_count === 1, JSON.stringify(attach.data));

const badImage = await call(`/recitation/classes/${classId}/pages`, {
  token: teacher,
  method: "POST",
  body: { page_no: 3, image_data: "javascript:alert(1)", width: 10, height: 10, lines: [] },
});
check("unsafe image rejected", badImage.status === 400);

const started = await call(`/recitation/classes/${classId}/live`, {
  token: student,
  method: "POST",
  body: { page_no: 1, line_index: 0, expected_index: 1, status: "matched", transcript: "بسم الله الرحمن الرحيم" },
});
check("student publishes recitation state", started.status === 201 && started.data.state.line_index === 0, JSON.stringify(started.data.state));

const wrong = await call(`/recitation/classes/${classId}/live`, {
  token: student,
  method: "POST",
  body: {
    page_no: 1,
    line_index: 5,
    expected_index: 2,
    status: "wrong_line",
    transcript: "اهدنا الصراط المستقيم",
    heard_text: "اهدنا الصراط المستقيم",
    kind: "wrong_line",
  },
});
check("wrong line is stored", wrong.status === 201 && wrong.data.state.status === "wrong_line");

const teacherView = await call(`/recitation/classes/${classId}/live`, { token: teacher });
check(
  "teacher sees live line and alert",
  teacherView.status === 200 &&
    teacherView.data.state.line_index === 5 &&
    teacherView.data.events.some((e) => e.kind === "wrong_line"),
  `events=${teacherView.data.events.length}`
);

const adminView = await call(`/recitation/classes/${classId}/live`, { token: admin });
check("admin can watch silently", adminView.status === 200 && adminView.data.state.line_index === 5);

const outsiderLive = await call(`/recitation/classes/${classId}/live`, { token: otherTeacher });
check("other teacher cannot watch", outsiderLive.status === 403);

const removed = await call(`/recitation/classes/${classId}/pages/2`, { token: teacher, method: "DELETE" });
check("teacher removes extra page", removed.status === 200);

const studentDelete = await call(`/recitation/classes/${classId}/pages/1`, { token: student, method: "DELETE" });
check("student cannot remove page", studentDelete.status === 403);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exit(1);
