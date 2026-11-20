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
  if (r.status !== 200) throw new Error(`login failed ${email}`);
  return { token: r.data.token, user: r.data.user };
}

const localDT = (date) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
};

const admin = await login("admin@quran.test", "admin123");
const teacher = await login("teacher@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");

const courses = await call("/courses", { token: teacher.token });
const course = courses.data.courses.find((c) => c.teacher_id === teacher.user.id);
check("teacher has a course", Boolean(course));

// class scheduled 5 minutes ago (inside join window)
const nowClass = await call("/classes", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Smoke Live Class",
    type: "batch",
    scheduled_at: localDT(new Date(Date.now() - 5 * 60000)),
    duration_min: 40,
  },
});
check("teacher schedules class", nowClass.status === 201, JSON.stringify(nowClass.data));
const classId = nowClass.data.id;

const studentList = await call("/classes", { token: student.token });
const inList = studentList.data.classes.find((c) => c.id === classId);
check("student sees class of enrolled course", Boolean(inList));
check(
  "student list includes jitsi domain",
  typeof studentList.data.jitsiDomain === "string" && studentList.data.jitsiDomain.includes(".")
);

const detail = await call(`/classes/${classId}`, { token: student.token });
check("student detail canJoin", detail.data.canJoin === true && detail.data.inWindow === true);
check("student detail hides attendance list", detail.data.attendance === null);

const join = await call(`/classes/${classId}/join`, { method: "POST", token: student.token });
check("student joins and attendance marked", join.status === 200 && join.data.room.name === nowClass.data.room_name);

const afterJoin = await call(`/classes/${classId}`, { token: student.token });
check("student detail shows present", afterJoin.data.attendance?.status === "present");

const joinAgain = await call(`/classes/${classId}/join`, { method: "POST", token: student.token });
check("join twice is idempotent", joinAgain.status === 200);

const sheet = await call(`/classes/${classId}/attendance`, { token: teacher.token });
check("teacher sees attendance sheet", sheet.status === 200 && sheet.data.attendance.length >= 1);
const row = sheet.data.attendance.find((a) => a.student_id === student.user.id);
check("sheet shows present", row?.status === "present");

const markAbsent = await call(`/classes/${classId}/attendance/${student.user.id}`, {
  method: "PATCH",
  token: teacher.token,
  body: { status: "absent" },
});
check("teacher marks absent", markAbsent.status === 200);

const sheet2 = await call(`/classes/${classId}/attendance`, { token: teacher.token });
check("sheet reflects absent", sheet2.data.attendance.find((a) => a.student_id === student.user.id)?.status === "absent");

const studentMark = await call(`/classes/${classId}/attendance/${student.user.id}`, {
  method: "PATCH",
  token: student.token,
  body: { status: "present" },
});
check("student cannot mark attendance -> 403", studentMark.status === 403);

const adminView = await call(`/classes/${classId}`, { token: admin.token });
check("admin can view any class", adminView.status === 200 && adminView.data.canJoin === true);

// future class outside join window
const futureClass = await call("/classes", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Smoke Future Class",
    type: "one_on_one",
    scheduled_at: localDT(new Date(Date.now() + 2 * 24 * 3600 * 1000)),
    duration_min: 30,
  },
});
check("teacher schedules future class", futureClass.status === 201);

const futureJoin = await call(`/classes/${futureClass.data.id}/join`, { method: "POST", token: student.token });
check("join outside window -> 400", futureJoin.status === 400);

const futureDetail = await call(`/classes/${futureClass.data.id}`, { token: student.token });
check("future class: canJoin false", futureDetail.data.canJoin === false);

// class for course student is not enrolled in
const otherCourse = await call("/courses", {
  method: "POST",
  token: teacher.token,
  body: { title: "Smoke Other Course", level: "beginner" },
});
const otherClass = await call("/classes", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: otherCourse.data.id,
    title: "Not Enrolled Class",
    type: "batch",
    scheduled_at: localDT(new Date(Date.now() - 2 * 60000)),
    duration_min: 40,
  },
});
check("teacher schedules class for other course", otherClass.status === 201);

const blockedDetail = await call(`/classes/${otherClass.data.id}`, { token: student.token });
check("non-enrolled student cannot view class -> 403", blockedDetail.status === 403);

const blockedJoin = await call(`/classes/${otherClass.data.id}/join`, { method: "POST", token: student.token });
check("non-enrolled student cannot join -> 403", blockedJoin.status === 403);

// admin course without teacher -> class creation blocked
const noTeacherCourse = await call("/courses", {
  method: "POST",
  token: admin.token,
  body: { title: "No Teacher Course" },
});
const noTeacherClass = await call("/classes", {
  method: "POST",
  token: admin.token,
  body: {
    course_id: noTeacherCourse.data.id,
    title: "Impossible Class",
    scheduled_at: localDT(new Date(Date.now() + 3600 * 1000)),
  },
});
check("class without course teacher -> 400", noTeacherClass.status === 400);

const badDuration = await call("/classes", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Bad Duration",
    scheduled_at: localDT(new Date()),
    duration_min: 5,
  },
});
check("invalid duration -> 400", badDuration.status === 400);

// role scoping
const teacherList = await call("/classes", { token: teacher.token });
check("teacher list contains own class", teacherList.data.classes.some((c) => c.id === classId));

const studentList2 = await call("/classes", { token: student.token });
check(
  "student does not see un-enrolled class",
  !studentList2.data.classes.some((c) => c.id === otherClass.data.id)
);

const adminList = await call("/classes", { token: admin.token });
check("admin list includes all", adminList.data.classes.some((c) => c.id === classId));

// start / end class (lightweight status endpoint)
const setLive = await call(`/classes/${classId}/status`, {
  method: "PATCH",
  token: teacher.token,
  body: { status: "live" },
});
check("teacher starts class -> live", setLive.status === 200, JSON.stringify(setLive.data));

const liveDetail = await call(`/classes/${classId}`, { token: teacher.token });
check("class status is live", liveDetail.data.class.status === "live");

const studentStatus = await call(`/classes/${classId}/status`, {
  method: "PATCH",
  token: student.token,
  body: { status: "ended" },
});
check("student cannot change class status -> 403", studentStatus.status === 403);

const badStatus = await call(`/classes/${classId}/status`, {
  method: "PATCH",
  token: teacher.token,
  body: { status: "nope" },
});
check("invalid class status -> 400", badStatus.status === 400);

const setEnded = await call(`/classes/${classId}/status`, {
  method: "PATCH",
  token: teacher.token,
  body: { status: "ended" },
});
check("teacher ends class -> ended", setEnded.status === 200 && setEnded.data.status === "ended");

// edit + delete
const edit = await call(`/classes/${classId}`, {
  method: "PUT",
  token: teacher.token,
  body: { title: "Smoke Live Class (edited)", status: "ended" },
});
check("teacher edits class", edit.status === 200);

const partialEdit = await call(`/classes/${classId}`, {
  method: "PUT",
  token: teacher.token,
  body: { title: "Smoke partial class" },
});
check("partial class update (title only)", partialEdit.status === 200, JSON.stringify(partialEdit.data));

const teacherDelete = await call(`/classes/${classId}`, { method: "DELETE", token: teacher.token });
check("teacher deletes class", teacherDelete.status === 200);

const gone = await call(`/classes/${classId}`, { token: admin.token });
check("deleted class -> 404", gone.status === 404);

// cleanup
await call(`/classes/${futureClass.data.id}`, { method: "DELETE", token: teacher.token });
await call(`/classes/${otherClass.data.id}`, { method: "DELETE", token: teacher.token });
await call(`/courses/${otherCourse.data.id}`, { method: "DELETE", token: teacher.token });
await call(`/courses/${noTeacherCourse.data.id}`, { method: "DELETE", token: admin.token });

console.log(report.join("\n"));
