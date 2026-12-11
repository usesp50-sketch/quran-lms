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

// Minimal one-page text PDF, enough for the upload and page count checks.
function makePdf() {
  const content = "BT /F1 16 Tf 72 760 Td (Bismillah al-Rahman al-Rahim) Tj ET";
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

const teacherClasses = (await call("/classes", { token: teacher })).data.classes || [];
const studentClasses = (await call("/classes", { token: student })).data.classes || [];
const classId = teacherClasses.find((c) => c.status !== "ended")?.id || teacherClasses[0]?.id;
const studentClassId = studentClasses.find((c) => c.status !== "ended")?.id || studentClasses[0]?.id;
if (!classId || !studentClassId) throw new Error("Demo classes missing. Run seed-demo.mjs.");

const list0 = await call(`/materials/classes/${classId}`, { token: teacher });
check("teacher lists class PDFs", list0.status === 200 && Array.isArray(list0.data.materials));

const form = new FormData();
form.append("file", new Blob([makePdf()], { type: "application/pdf" }), "test-page.pdf");
form.append("title", "Test class PDF");
form.append("page_count", "1");
const create = await fetch(`${BASE}/materials/classes/${classId}`, {
  method: "POST",
  headers: { authorization: `Bearer ${teacher}` },
  body: form,
});
const created = await create.json().catch(() => ({}));
check(
  "teacher uploads a PDF",
  create.status === 201 && created.material?.mime_type === "application/pdf",
  JSON.stringify(created.material || created)
);
const materialId = created.material?.id;

const list1 = await call(`/materials/classes/${classId}`, { token: teacher });
check(
  "uploaded PDF appears in the list",
  list1.status === 200 && (list1.data.materials || []).some((m) => m.id === materialId)
);

const adminList = await call(`/materials/classes/${classId}`, { token: admin });
check("admin can view the class PDF", adminList.status === 200 && (adminList.data.materials || []).length >= 1);

const studentList = await call(`/materials/classes/${studentClassId}`, { token: student });
check("student can list PDFs for an enrolled class", studentList.status === 200);

const livePost = await call(`/materials/classes/${classId}/live`, {
  token: teacher,
  method: "POST",
  body: { material_id: materialId, page_no: 1 },
});
check("teacher shares a page", livePost.status === 201 && livePost.data.state?.page_no === 1);

const liveGet = await call(`/materials/classes/${classId}/live`, { token: student });
check("student sees the shared page", liveGet.status === 200 && liveGet.data.state?.material_id === materialId);

const studentCreate = await call(`/materials/classes/${classId}`, {
  token: student,
  method: "POST",
  body: { title: "Nope", file_url: "https://example.com/x.pdf" },
});
check("student cannot upload a class PDF", studentCreate.status === 403);

const studentLive = await call(`/materials/classes/${classId}/live`, {
  token: student,
  method: "POST",
  body: { material_id: materialId, page_no: 2 },
});
check("student cannot change the shared page", studentLive.status === 403);

const remove = await call(`/materials/${materialId}`, { token: teacher, method: "DELETE" });
check("teacher removes the PDF", remove.status === 200);

const list2 = await call(`/materials/classes/${classId}`, { token: teacher });
check(
  "deleted PDF is gone",
  list2.status === 200 && !(list2.data.materials || []).some((m) => m.id === materialId)
);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed) process.exit(1);
