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
  if (r.status !== 200) throw new Error(`login failed ${email}`);
  return { token: r.data.token, user: r.data.user };
}

const admin = await login("admin@quran.test", "admin123");
const teacher = await login("teacher@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");

// Remove stale test data from earlier failed runs
const existingRecs = await call("/recordings", { token: teacher.token });
for (const r of existingRecs.data.recordings || []) {
  if (/^Smoke Recording|^Smoke Rec/.test(r.title)) {
    await call(`/recordings/${r.id}`, { method: "DELETE", token: teacher.token });
  }
}
const existingCourses = await call("/courses", { token: teacher.token });
for (const c of existingCourses.data.courses || []) {
  if (/^Smoke Recording Other Course/.test(c.title)) {
    await call(`/courses/${c.id}`, { method: "DELETE", token: teacher.token });
  }
}

const courses = await call("/courses", { token: teacher.token });
const course = courses.data.courses.find(
  (c) => c.teacher_id === teacher.user.id && !/^Smoke /.test(c.title)
);
check("teacher has a course", Boolean(course));

const classes = await call("/classes", { token: teacher.token });
let cls = (classes.data.classes || []).find((c) => c.course_id === course.id);
let createdClassId = null;
if (!cls) {
  // demo class kisi test ne delete kar di ho to apna bana lein
  const made = await call("/classes", {
    method: "POST",
    token: teacher.token,
    body: {
      course_id: course.id,
      title: "Smoke Recording Class",
      type: "batch",
      scheduled_at: "2026-12-29T10:00",
      duration_min: 40,
    },
  });
  cls = made.data.id ? { id: made.data.id } : null;
  createdClassId = made.data.id ?? null;
}
check("teacher has a class", Boolean(cls));

// create with watch url
const created = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    class_id: cls?.id ?? null,
    title: "Smoke Recording 1",
    youtube_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    duration_min: 35,
  },
});
check("teacher adds recording", created.status === 201, JSON.stringify(created.data));
const recId = created.data.id;

// duplicate create via youtu.be short link
const shortLink = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Smoke Recording 2",
    youtube_url: "https://youtu.be/abcdefghijk",
  },
});
check("youtu.be link accepted", shortLink.status === 201, JSON.stringify(shortLink.data));

const shortsLink = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Smoke Recording 3",
    youtube_url: "https://www.youtube.com/shorts/zzzzzzzzzzz",
  },
});
check("shorts link accepted", shortsLink.status === 201, JSON.stringify(shortsLink.data));

// validation
const badUrl = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "Bad Link", youtube_url: "https://vimeo.com/12345" },
});
check("non-youtube link -> 400", badUrl.status === 400);

const shortTitle = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "ab", youtube_url: "https://youtu.be/abcdefghijk" },
});
check("short title -> 400", shortTitle.status === 400);

const noCourse = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: { title: "No Course", youtube_url: "https://youtu.be/abcdefghijk" },
});
check("missing course -> 400", noCourse.status === 400);

// class from another course
const otherCourse = await call("/courses", {
  method: "POST",
  token: teacher.token,
  body: { title: "Smoke Recording Other Course" },
});
const otherClass = await call("/classes", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: otherCourse.data.id,
    title: "Smoke Rec Other Class",
    type: "batch",
    scheduled_at: "2026-12-30T10:00",
    duration_min: 40,
  },
});
const crossClass = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    class_id: otherClass.data.id,
    title: "Cross Class Rec",
    youtube_url: "https://youtu.be/abcdefghijk",
  },
});
check("class of another course -> 400", crossClass.status === 400);

// student views
const studentList = await call("/recordings", { token: student.token });
check("student sees recordings of enrolled course", studentList.data.recordings.some((r) => r.id === recId));
const listed = studentList.data.recordings.find((r) => r.id === recId);
check("list includes youtube_id", listed?.youtube_id === "dQw4w9WgXcQ", listed?.youtube_id);
check("list includes course title", listed?.course_title === course.title);

const byClass = await call(`/recordings?class_id=${cls.id}`, { token: student.token });
check("class_id filter returns recording", byClass.data.recordings.some((r) => r.id === recId));

const byCourse = await call(`/recordings?course_id=${course.id}`, { token: student.token });
check("course_id filter returns recording", byCourse.data.recordings.some((r) => r.id === recId));

const badFilter = await call("/recordings?class_id=abc", { token: student.token });
check("invalid filter -> 400", badFilter.status === 400);

const detail = await call(`/recordings/${recId}`, { token: student.token });
check("student detail", detail.status === 200 && detail.data.recording.youtube_id === "dQw4w9WgXcQ");
check("student cannot manage", detail.data.canManage === false);

const studentCreate = await call("/recordings", {
  method: "POST",
  token: student.token,
  body: { course_id: course.id, title: "Student Rec", youtube_url: "https://youtu.be/abcdefghijk" },
});
check("student cannot create -> 403", studentCreate.status === 403);

const studentEdit = await call(`/recordings/${recId}`, {
  method: "PUT",
  token: student.token,
  body: { title: "Hacked title" },
});
check("student cannot edit -> 403", studentEdit.status === 403);

const studentDelete = await call(`/recordings/${recId}`, { method: "DELETE", token: student.token });
check("student cannot delete -> 403", studentDelete.status === 403);

// recording on course student is not enrolled in
const adminRec = await call("/recordings", {
  method: "POST",
  token: admin.token,
  body: {
    course_id: otherCourse.data.id,
    title: "Admin Other Course Rec",
    youtube_url: "https://www.youtube.com/embed/qqqqqqqqqqq",
  },
});
check("admin adds recording on other course", adminRec.status === 201, JSON.stringify(adminRec.data));

const studentList2 = await call("/recordings", { token: student.token });
check(
  "student does not see un-enrolled course recording",
  !studentList2.data.recordings.some((r) => r.id === adminRec.data.id)
);

const blockedDetail = await call(`/recordings/${adminRec.data.id}`, { token: student.token });
check("student cannot open un-enrolled recording -> 403", blockedDetail.status === 403);

const adminDetail = await call(`/recordings/${adminRec.data.id}`, { token: admin.token });
check("admin can open any recording", adminDetail.status === 200 && adminDetail.data.canManage === true);

// edit
const edit = await call(`/recordings/${recId}`, {
  method: "PUT",
  token: teacher.token,
  body: { title: "Smoke Recording 1 (edited)", youtube_url: "https://youtu.be/11111111111" },
});
check("teacher edits recording", edit.status === 200);

const afterEdit = await call(`/recordings/${recId}`, { token: teacher.token });
check("edit persisted title", afterEdit.data.recording.title === "Smoke Recording 1 (edited)");
check("edit persisted youtube id", afterEdit.data.recording.youtube_id === "11111111111");

const editBadUrl = await call(`/recordings/${recId}`, {
  method: "PUT",
  token: teacher.token,
  body: { youtube_url: "not-a-link" },
});
check("edit invalid url -> 400", editBadUrl.status === 400);

// auth
const noAuth = await call("/recordings");
check("no token -> 401", noAuth.status === 401);

// delete
const del = await call(`/recordings/${recId}`, { method: "DELETE", token: teacher.token });
check("teacher deletes recording", del.status === 200);
const gone = await call(`/recordings/${recId}`, { token: teacher.token });
check("deleted recording -> 404", gone.status === 404);

// cleanup
await call(`/recordings/${shortLink.data.id}`, { method: "DELETE", token: teacher.token });
await call(`/recordings/${shortsLink.data.id}`, { method: "DELETE", token: teacher.token });
await call(`/recordings/${adminRec.data.id}`, { method: "DELETE", token: admin.token });
await call(`/classes/${otherClass.data.id}`, { method: "DELETE", token: teacher.token });
if (createdClassId) await call(`/classes/${createdClassId}`, { method: "DELETE", token: teacher.token });
await call(`/courses/${otherCourse.data.id}`, { method: "DELETE", token: teacher.token });

console.log(report.join("\n"));
