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

async function login(email, password) {
  const r = await call("/auth/login", { method: "POST", body: { email, password } });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status}`);
  return r.data.token;
}

const admin = await login("admin@quran.test", "admin123");
const teacher = await login("teacher@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");
const teacherMe = await call("/auth/me", { token: teacher });
const teacherId = teacherMe.data.user.id;

// teacher creates course
const create = await call("/courses", {
  method: "POST",
  token: teacher,
  body: { title: "Smoke Course", description: "Test course", level: "beginner" },
});
check("teacher creates course", create.status === 201, JSON.stringify(create.data));
const courseId = create.data.id;

const studentCreate = await call("/courses", {
  method: "POST",
  token: student,
  body: { title: "Nope", description: "" },
});
check("student cannot create course -> 403", studentCreate.status === 403);

const badTitle = await call("/courses", {
  method: "POST",
  token: teacher,
  body: { title: "ab" },
});
check("short title rejected -> 400", badTitle.status === 400);

// teacher adds lesson
const lesson = await call(`/courses/${courseId}/lessons`, {
  method: "POST",
  token: teacher,
  body: { title: "Smoke Lesson 1", content: "Content here", video_url: "", sort_order: 1 },
});
check("teacher adds lesson", lesson.status === 201);
const lessonId = lesson.data.id;

const studentLesson = await call(`/courses/${courseId}/lessons`, {
  method: "POST",
  token: student,
  body: { title: "Hack lesson" },
});
check("student cannot add lesson -> 403", studentLesson.status === 403);

// student sees course but no lessons before enrollment
let detail = await call(`/courses/${courseId}`, { token: student });
check(
  "student before enroll: lessons hidden",
  detail.status === 200 && detail.data.lessons.length === 0 && detail.data.enrolled === false
);

// student enrolls -> pending
const enroll = await call("/enrollments", {
  method: "POST",
  token: student,
  body: { course_id: courseId },
});
check("student enrollment request", enroll.status === 201);

const enrollAgain = await call("/enrollments", {
  method: "POST",
  token: student,
  body: { course_id: courseId },
});
check("duplicate pending enrollment -> 409", enrollAgain.status === 409);

detail = await call(`/courses/${courseId}`, { token: student });
check(
  "student while pending: lessons still hidden",
  detail.data.lessons.length === 0 && detail.data.enrollment?.status === "pending"
);

const list = await call("/courses", { token: student });
const inList = list.data.courses.find((c) => c.id === courseId);
check("course list shows pending status", inList?.enrollment_status === "pending");

// teacher sees pending request for own course
const teacherPending = await call("/enrollments?status=pending", { token: teacher });
const req = teacherPending.data.enrollments.find((e) => e.course_id === courseId);
check("teacher sees pending enrollment", Boolean(req));
const enrollmentId = req.id;

// student cannot approve
const studentApprove = await call(`/enrollments/${enrollmentId}/status`, {
  method: "PATCH",
  token: student,
  body: { status: "active" },
});
check("student cannot approve enrollment -> 403", studentApprove.status === 403);

// admin approves
const approve = await call(`/enrollments/${enrollmentId}/status`, {
  method: "PATCH",
  token: admin,
  body: { status: "active" },
});
check("admin approves enrollment", approve.status === 200);

detail = await call(`/courses/${courseId}`, { token: student });
check(
  "student after approval: lessons visible",
  detail.data.lessons.length === 1 && detail.data.enrolled === true,
  JSON.stringify(detail.data.lessons?.map((l) => l.title))
);

// teacher edits lesson
const upd = await call(`/lessons/${lessonId}`, {
  method: "PUT",
  token: teacher,
  body: { title: "Smoke Lesson 1 (edited)" },
});
check("teacher edits lesson", upd.status === 200);

detail = await call(`/courses/${courseId}`, { token: student });
check("student sees edited lesson", detail.data.lessons[0]?.title.includes("edited"));

// other teacher/admin course protection
const adminCourse = await call("/courses", {
  method: "POST",
  token: admin,
  body: { title: "Admin Only Course", description: "no teacher yet" },
});
check("admin creates course without teacher", adminCourse.status === 201);

const teacherEditOther = await call(`/courses/${adminCourse.data.id}`, {
  method: "PUT",
  token: teacher,
  body: { title: "Hijacked" },
});
check("teacher cannot edit unowned course -> 403", teacherEditOther.status === 403);

const teacherSeeOther = await call(`/courses/${adminCourse.data.id}`, { token: teacher });
check("teacher cannot see unowned course lessons", teacherSeeOther.data.lessons.length === 0);

// teacher list only own courses
const teacherList = await call("/courses", { token: teacher });
check(
  "teacher list is own courses only",
  teacherId && teacherList.data.courses.every((c) => c.teacher_id === teacherId),
  JSON.stringify(teacherList.data.courses.map((c) => c.id))
);

// admin can manage any course
const adminEdit = await call(`/courses/${courseId}`, {
  method: "PUT",
  token: admin,
  body: { title: "Smoke Course (admin edit)", level: "intermediate" },
});
check("admin edits any course", adminEdit.status === 200);

// cleanup
const del = await call(`/courses/${courseId}`, { method: "DELETE", token: teacher });
check("teacher deletes own course", del.status === 200);

const gone = await call(`/courses/${courseId}`, { token: admin });
check("deleted course -> 404", gone.status === 404);

const delAdminCourse = await call(`/courses/${adminCourse.data.id}`, {
  method: "DELETE",
  token: admin,
});
check("admin deletes admin course", delAdminCourse.status === 200);

console.log(report.join("\n"));
