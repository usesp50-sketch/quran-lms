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
const otherStudent = await login("fatima@quran.test", "student123");

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
};

const contacts = await call("/chat/contacts", { token: teacher });
check("teacher contacts", contacts.status === 200 && contacts.data.contacts.length >= 4, `count=${contacts.data.contacts?.length}`);

const studentContacts = await call("/chat/contacts", { token: student });
check(
  "student contacts are teachers only",
  studentContacts.status === 200 && studentContacts.data.contacts.every((c) => c.role === "teacher"),
  JSON.stringify(studentContacts.data.contacts?.map((c) => c.role))
);

const adminChat = await call("/chat/conversations", { token: admin });
check("admin has no chat access", adminChat.status === 403);

const demoId = contacts.data.contacts.find((c) => c.email === "student@quran.test")?.id;
const fatimaId = contacts.data.contacts.find((c) => c.email === "fatima@quran.test")?.id;

const group = await call("/chat/conversations", {
  token: teacher,
  method: "POST",
  body: { type: "group", title: "Chat smoke group", member_ids: [demoId, fatimaId] },
});
check("teacher creates group", group.status === 201 && group.data.id > 0, JSON.stringify(group.data));
const groupId = group.data.id;

const studentGroup = await call("/chat/conversations", {
  token: student,
  method: "POST",
  body: { type: "group", title: "Student group", member_ids: [] },
});
check("student cannot create group", studentGroup.status === 403);

const sent = await call(`/chat/conversations/${groupId}/messages`, {
  token: teacher,
  method: "POST",
  body: { body: "Assalam-o-Alaikum, this is a test message." },
});
check("teacher sends message", sent.status === 201 && sent.data.message?.body.includes("test message"));

const studentList = await call("/chat/conversations", { token: student });
const seen = studentList.data.conversations?.find((c) => c.id === groupId);
check("student sees group and unread", studentList.status === 200 && Boolean(seen) && seen.unread >= 1, JSON.stringify(seen && { unread: seen.unread, title: seen.title }));

const studentMsgs = await call(`/chat/conversations/${groupId}/messages`, { token: student });
check("student reads messages", studentMsgs.status === 200 && studentMsgs.data.messages.length >= 1);

const reply = await call(`/chat/conversations/${groupId}/messages`, {
  token: student,
  method: "POST",
  body: { body: "Wa alaikum assalam." },
});
check("student replies", reply.status === 201);

const studentToStudent = await call("/chat/conversations", {
  token: student,
  method: "POST",
  body: { type: "direct", user_id: fatimaId },
});
check("student cannot DM another student", studentToStudent.status === 403);

const direct = await call("/chat/conversations", {
  token: teacher,
  method: "POST",
  body: { type: "direct", user_id: demoId },
});
check("teacher starts direct chat", (direct.status === 200 || direct.status === 201) && direct.data.id > 0);

const rename = await call(`/chat/conversations/${groupId}`, {
  token: teacher,
  method: "PATCH",
  body: { title: "Renamed smoke group" },
});
check("group admin renames group", rename.status === 200);

const studentRename = await call(`/chat/conversations/${groupId}`, {
  token: student,
  method: "PATCH",
  body: { title: "Nope" },
});
check("student cannot rename group", studentRename.status === 403);

const add = await call(`/chat/conversations/${groupId}/members`, {
  token: teacher,
  method: "POST",
  body: { user_id: contacts.data.contacts.find((c) => c.email === "hamza@quran.test")?.id },
});
check("group admin adds a student", add.status === 201);

const remove = await call(`/chat/conversations/${groupId}/members/${fatimaId}`, {
  token: teacher,
  method: "DELETE",
});
check("group admin removes a member", remove.status === 200);

const link = await call(`/chat/conversations/${groupId}/messages`, {
  token: teacher,
  method: "POST",
  body: { body: "Class link", attachment_url: "/classes/1", attachment_name: "Open class" },
});
check("message with in-app link", link.status === 201 && link.data.message.attachment_url === "/classes/1");

const badLink = await call(`/chat/conversations/${groupId}/messages`, {
  token: teacher,
  method: "POST",
  body: { body: "bad", attachment_url: "javascript:alert(1)" },
});
check("unsafe links rejected", badLink.status === 400);

const outsider = await call(`/chat/conversations/${groupId}/messages`, { token: otherStudent });
check("non-member cannot read group", outsider.status === 404 || outsider.status === 403);

const del = await call(`/chat/conversations/${groupId}`, { token: teacher, method: "DELETE" });
check("group admin deletes group", del.status === 200);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exit(1);
