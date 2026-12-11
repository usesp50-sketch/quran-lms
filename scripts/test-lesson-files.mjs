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

function makePdf() {
  const content = "BT /F1 16 Tf 72 760 Td (Lesson notes) Tj ET";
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

const admin = await login("admin@quran.test", "admin123");
const teacher = await login("teacher@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
};

const courses = (await call("/courses", { token: teacher })).data.courses || [];
let lessonId = null;
let courseId = null;
for (const course of courses) {
  const detail = await call(`/courses/${course.id}`, { token: teacher });
  const lesson = (detail.data.lessons || [])[0];
  if (lesson) {
    lessonId = lesson.id;
    courseId = course.id;
    break;
  }
}
if (!lessonId) throw new Error("Teacher has no lesson. Run seed-demo.mjs.");

const list0 = await call(`/lessons/${lessonId}/files`, { token: teacher });
check("teacher lists lesson files", list0.status === 200 && Array.isArray(list0.data.files));

const form = new FormData();
form.append("file", new Blob([makePdf()], { type: "application/pdf" }), "lesson-notes.pdf");
form.append("kind", "pdf");
form.append("title", "Lesson notes PDF");
const create = await fetch(`${BASE}/lessons/${lessonId}/files`, {
  method: "POST",
  headers: { authorization: `Bearer ${teacher}` },
  body: form,
});
const created = await create.json().catch(() => ({}));
check(
  "teacher uploads a PDF to a lesson",
  create.status === 201 && created.file?.kind === "pdf" && created.file?.mime_type === "application/pdf",
  JSON.stringify(created.file || created)
);
const fileId = created.file?.id;

const list1 = await call(`/lessons/${lessonId}/files`, { token: teacher });
check(
  "uploaded file appears in the lesson",
  list1.status === 200 && (list1.data.files || []).some((f) => f.id === fileId)
);

const adminList = await call(`/lessons/${lessonId}/files`, { token: admin });
check("admin can view lesson files", adminList.status === 200);

const studentCourse = (await call("/courses", { token: student })).data.courses || [];
const enrolledCourse = studentCourse.find((c) => c.enrollment_status === "active");
if (enrolledCourse) {
  const studentDetail = await call(`/courses/${enrolledCourse.id}`, { token: student });
  const studentLesson = (studentDetail.data.lessons || [])[0];
  if (studentLesson) {
    const studentList = await call(`/lessons/${studentLesson.id}/files`, { token: student });
    check("enrolled student can list lesson files", studentList.status === 200);
  } else {
    check("enrolled student can list lesson files", false, "no lesson in enrolled course");
  }
} else {
  check("enrolled student can list lesson files", false, "student has no enrolled course");
}

const studentUpload = await fetch(`${BASE}/lessons/${lessonId}/files`, {
  method: "POST",
  headers: { authorization: `Bearer ${student}` },
  body: (() => {
    const f = new FormData();
    f.append("file", new Blob([makePdf()], { type: "application/pdf" }), "bad.pdf");
    f.append("kind", "pdf");
    return f;
  })(),
});
check("student cannot upload a lesson file", studentUpload.status === 403);

const badKind = await fetch(`${BASE}/lessons/${lessonId}/files`, {
  method: "POST",
  headers: { authorization: `Bearer ${teacher}` },
  body: (() => {
    const f = new FormData();
    f.append("file", new Blob(["hello"], { type: "text/plain" }), "notes.txt");
    f.append("title", "Bad file");
    return f;
  })(),
});
check("non PDF/image/video file rejected", badKind.status === 400);

// Small PNG (1x1) to confirm image kind detection
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const imageForm = new FormData();
imageForm.append("file", new Blob([png], { type: "image/png" }), "diagram.png");
imageForm.append("kind", "image");
imageForm.append("title", "Lesson diagram");
const imageUpload = await fetch(`${BASE}/lessons/${lessonId}/files`, {
  method: "POST",
  headers: { authorization: `Bearer ${teacher}` },
  body: imageForm,
});
const imageData = await imageUpload.json().catch(() => ({}));
check(
  "teacher uploads an image",
  imageUpload.status === 201 && imageData.file?.kind === "image" && imageData.file?.mime_type === "image/png",
  JSON.stringify(imageData.file || imageData)
);
if (imageData.file?.id)
  await call(`/lessons/${lessonId}/files/${imageData.file.id}`, { token: teacher, method: "DELETE" });

const remove = await call(`/lessons/${lessonId}/files/${fileId}`, { token: teacher, method: "DELETE" });
check("teacher removes the lesson file", remove.status === 200);

const list2 = await call(`/lessons/${lessonId}/files`, { token: teacher });
check(
  "deleted file is gone",
  list2.status === 200 && !(list2.data.files || []).some((f) => f.id === fileId)
);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed) process.exit(1);
