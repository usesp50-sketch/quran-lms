const BASE = process.env.BASE || "http://localhost:5058/api";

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
  return r.data;
}

// Minimal one-page text PDF so the upload path and page count are real.
function makePdf() {
  const content = "BT /F1 16 Tf 72 760 Td (Surah al-Fatihah practice page) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
};

const adminLogin = await login("admin@quran.test", "admin123");
const teacherLogin = await login("teacher@quran.test", "teacher123");
const studentLogin = await login("student@quran.test", "student123");
const admin = adminLogin.token;
const teacher = teacherLogin.token;
const student = studentLogin.token;

const teacherClasses = (await call("/classes", { token: teacher })).data.classes || [];
// Pick a class the demo student belongs to, so "assigned to the class" really
// reaches this student.
const classId =
  (teacherClasses.find((c) => c.student_id === studentLogin.user.id && c.status !== "ended") ||
    teacherClasses.find((c) => c.student_id === studentLogin.user.id) ||
    teacherClasses.find((c) => c.status !== "ended") ||
    teacherClasses[0])?.id;
if (!classId) throw new Error("Demo class missing. Run seed-demo.mjs.");

// Upload a teaching PDF to mark and assign.
const form = new FormData();
form.append("file", new Blob([makePdf()], { type: "application/pdf" }), "homework-test.pdf");
form.append("title", "Homework test PDF");
form.append("page_count", "1");
const uploadRes = await fetch(`${BASE}/materials/classes/${classId}`, {
  method: "POST",
  headers: { authorization: `Bearer ${teacher}` },
  body: form,
});
const uploaded = await uploadRes.json().catch(() => ({}));
const materialId = uploaded.material?.id;
check("teacher uploads the class PDF", uploadRes.status === 201 && Boolean(materialId));

const marks = [
  { type: "highlight", color: "#d9a441", x: 0.12, y: 0.2, w: 0.6, h: 0.05 },
  { type: "pen", color: "#215c4a", points: [{ x: 0.2, y: 0.4 }, { x: 0.3, y: 0.45 }] },
];

const saveMarks = await call(`/materials/${materialId}/marks`, {
  token: teacher,
  method: "PUT",
  body: { page_no: 1, marks },
});
check("teacher saves highlights and pen marks", saveMarks.status === 200 && saveMarks.data.marks?.length === 2);

const studentMarks = await call(`/materials/${materialId}/marks`, { token: student });
check(
  "student sees the teacher's marks on the page",
  studentMarks.status === 200 && studentMarks.data.pages?.[0]?.marks?.length === 2
);

const studentSave = await call(`/materials/${materialId}/marks`, {
  token: student,
  method: "PUT",
  body: { page_no: 1, marks },
});
check("student cannot change the teacher's marks", studentSave.status === 403);

const noTitle = await call("/homework", {
  token: teacher,
  method: "POST",
  body: { class_id: classId, material_id: materialId, title: "x" },
});
check("homework needs a real title", noTitle.status === 400);

const due = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const create = await call("/homework", {
  token: teacher,
  method: "POST",
  body: {
    class_id: classId,
    material_id: materialId,
    title: "Homework test - page 1",
    pages: "1",
    instructions: "Read page 1 and submit.",
    due_at: due,
  },
});
const homeworkId = create.data.homework?.id;
check(
  "teacher assigns PDF homework to the class",
  create.status === 201 && Boolean(homeworkId),
  JSON.stringify(create.data.message || create.data.error || "")
);

const assignedDetail = await call(`/homework/${homeworkId}`, { token: teacher });
check(
  "the demo student is on the assigned list",
  (assignedDetail.data.students || []).some((s) => s.student_id === studentLogin.user.id)
);

const studentList = await call("/homework", { token: student });
check(
  "student sees the assigned homework",
  studentList.status === 200 && (studentList.data.homework || []).some((h) => h.id === homeworkId)
);

const detail = await call(`/homework/${homeworkId}`, { token: student });
check(
  "student detail carries the marked PDF and page",
  detail.status === 200 && detail.data.homework?.material_id === materialId && detail.data.homework?.pages === "1"
);

const studentCreate = await call("/homework", {
  token: student,
  method: "POST",
  body: { class_id: classId, title: "Nope" },
});
check("student cannot create homework", studentCreate.status === 403);

const submit = await call(`/homework/${homeworkId}/submit`, { token: student, method: "POST" });
check("student submits the homework", submit.status === 200);

const studentGrade = await call(`/homework/${homeworkId}/students/1`, {
  token: student,
  method: "PATCH",
  body: { marks: 100 },
});
check("student cannot grade homework", studentGrade.status === 403);

const grading = await call(`/homework/${homeworkId}`, { token: teacher });
const own = (grading.data.students || []).find((s) => s.status === "submitted");
check("teacher sees the submission", grading.status === 200 && Boolean(own));

if (own) {
  const grade = await call(`/homework/${homeworkId}/students/${own.student_id}`, {
    token: teacher,
    method: "PATCH",
    body: { marks: 88, feedback: "Well read." },
  });
  check("teacher grades and leaves feedback", grade.status === 200);

  const reviewed = await call(`/homework/${homeworkId}`, { token: teacher });
  const row = (reviewed.data.students || []).find((s) => s.student_id === own.student_id);
  check(
    "grade and feedback are stored",
    row?.status === "reviewed" && row?.marks === 88 && row?.feedback === "Well read."
  );

  const studentAfter = await call(`/homework/${homeworkId}`, { token: student });
  check(
    "student sees marks and feedback",
    studentAfter.data.submission?.status === "reviewed" &&
      studentAfter.data.submission?.marks === 88 &&
      studentAfter.data.submission?.feedback === "Well read."
  );
}

const autoAssign = await call("/homework", {
  token: teacher,
  method: "POST",
  body: { class_id: classId, material_id: materialId, title: "Homework test - whole class" },
});
check("assigning without a student list covers the class", autoAssign.status === 201);
const autoId = autoAssign.data.homework?.id;

if (autoId) await call(`/homework/${autoId}`, { token: teacher, method: "DELETE" });

const otherTeacher = await call(`/homework/${homeworkId}`, { token: admin });
check("admin can open homework", otherTeacher.status === 200);

const del = await call(`/homework/${homeworkId}`, { token: teacher, method: "DELETE" });
check("teacher deletes the homework", del.status === 200);

const gone = await call(`/homework/${homeworkId}`, { token: teacher });
check("deleted homework is gone", gone.status === 404);

await call(`/materials/${materialId}`, { token: teacher, method: "DELETE" });

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed) process.exit(1);
