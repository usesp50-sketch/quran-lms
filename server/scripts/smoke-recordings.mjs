const BASE = process.env.SMOKE_BASE || "http://localhost:5000/api";
const ROOT = process.env.SMOKE_ROOT || process.env.SMOKE_BASE?.replace(/\/api$/, "") || "http://localhost:5000";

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

async function uploadVideo(token, fields, { name = "test.webm", type = "video/webm", bytes = 2048 } = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) fd.append(k, String(v));
  }
  fd.append("video", new Blob([new Uint8Array(bytes)], { type }), name);

  const res = await fetch(BASE + "/recordings/upload", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: fd,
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

// cleanup leftovers from failed earlier runs
const stale = await call("/recordings", { token: admin.token });
for (const r of stale.data.recordings || []) {
  if (r.source === "upload" && /^SMOKE /.test(r.title)) {
    await call(`/recordings/${r.id}`, { method: "DELETE", token: admin.token });
  }
}

const courses = await call("/courses", { token: teacher.token });
const course = (courses.data.courses || [])[0];
check("teacher has a course", !!course, course?.title);

const classes = await call("/classes", { token: teacher.token });
const cls = (classes.data.classes || []).find((c) => c.course_id === course?.id);

const TITLE = "SMOKE class recording";

const up = await uploadVideo(teacher.token, {
  course_id: course.id,
  class_id: cls?.id,
  title: TITLE,
  duration_min: 3,
});
check("teacher uploads video", up.status === 201, JSON.stringify(up.data));
check("upload returns file url", !!up.data.file_url);
const recId = up.data.id;

const list = await call("/recordings", { token: teacher.token });
const rec = (list.data.recordings || []).find((r) => r.id === recId);
check("uploaded recording listed", !!rec);
check("source is upload", rec?.source === "upload");
check("no youtube id for upload", rec?.youtube_id === null);
check("watch url is file url", rec?.watch_url === rec?.file_url);
check("file size recorded", Number(rec?.file_size) > 0);
check("mime type recorded", /^video\//.test(rec?.mime_type || ""));
check("file ext exposed", ["mp4", "webm", "mov", "mkv"].includes(rec?.file_ext));
check("duration recorded", rec?.duration_min === 3);

const file = await fetch(ROOT + up.data.file_url);
check("video file is downloadable", file.status === 200);
check("video content type", (file.headers.get("content-type") || "").includes("video"));
const buffer = await file.arrayBuffer();
check("video file bytes intact", buffer.byteLength === 2048);

const download = await fetch(`${BASE}/recordings/${recId}/download?token=${teacher.token}`);
check("download endpoint works", download.status === 200);
check(
  "download is attachment",
  (download.headers.get("content-disposition") || "").includes("attachment")
);

// audio-only class record (mic) is accepted and flagged as audio
const audioUp = await uploadVideo(
  teacher.token,
  { course_id: course.id, title: "SMOKE audio class record" },
  { name: "audio.webm", type: "audio/webm", bytes: 1024 }
);
check("audio-only class record accepted", audioUp.status === 201, JSON.stringify(audioUp.data));
if (audioUp.data.id) {
  const audioDetail = await call(`/recordings/${audioUp.data.id}`, { token: teacher.token });
  check("audio recording flagged", audioDetail.data.recording?.is_audio === true);
  await call(`/recordings/${audioUp.data.id}`, { method: "DELETE", token: teacher.token });
}

const studentList = await call("/recordings", { token: student.token });
check("enrolled student sees uploaded recording", (studentList.data.recordings || []).some((r) => r.id === recId));

const studentUp = await uploadVideo(student.token, {
  course_id: course.id,
  title: "SMOKE student upload",
});
check("student cannot upload video -> 403", studentUp.status === 403);

const badType = await uploadVideo(
  teacher.token,
  { course_id: course.id, title: "SMOKE bad type" },
  { name: "bad.txt", type: "text/plain" }
);
check("non-video mime rejected -> 400", badType.status === 400);

const noFile = await call("/recordings/upload", { method: "POST", token: teacher.token });
check("upload without file -> 400", noFile.status === 400);

const noCourse = await uploadVideo(teacher.token, { title: "SMOKE no course" });
check("upload without course -> 400", noCourse.status === 400);

const studentDetail = await call(`/recordings/${recId}`, { token: student.token });
check("student can open recording detail", studentDetail.status === 200);
check("student cannot manage", studentDetail.data.canManage === false);

const studentDelete = await call(`/recordings/${recId}`, { method: "DELETE", token: student.token });
check("student cannot delete uploaded video -> 403", studentDelete.status === 403);

const edit = await call(`/recordings/${recId}`, {
  method: "PUT",
  token: teacher.token,
  body: { title: "SMOKE class recording (edited)", duration_min: 4 },
});
check("teacher edits upload without youtube link", edit.status === 200, JSON.stringify(edit.data));

const detail = await call(`/recordings/${recId}`, { token: teacher.token });
check("edit saved title", detail.data.recording.title === "SMOKE class recording (edited)");
check("edit saved duration", detail.data.recording.duration_min === 4);

// youtube recordings still work
const yt = await call("/recordings", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "SMOKE youtube recording",
    youtube_url: "https://youtu.be/aaaaaaaaaaa",
  },
});
check("youtube recording still works", yt.status === 201, JSON.stringify(yt.data));
const ytId = yt.data.id;

const ytDetail = await call(`/recordings/${ytId}`, { token: teacher.token });
check("youtube source kept", ytDetail.data.recording.source === "youtube");
check("youtube id parsed", ytDetail.data.recording.youtube_id === "aaaaaaaaaaa");

// delete uploaded recording -> DB row + file gone
const del = await call(`/recordings/${recId}`, { method: "DELETE", token: teacher.token });
check("teacher deletes uploaded recording", del.status === 200);

const gone = await call(`/recordings/${recId}`, { token: teacher.token });
check("deleted recording -> 404", gone.status === 404);

const fileGone = await fetch(ROOT + up.data.file_url);
check("video file removed from disk", fileGone.status === 404);

await call(`/recordings/${ytId}`, { method: "DELETE", token: admin.token });

const finalList = await call("/recordings", { token: admin.token });
check(
  "cleanup left no smoke recordings",
  !(finalList.data.recordings || []).some((r) => /^SMOKE /.test(r.title))
);

console.log(report.join("\n"));
