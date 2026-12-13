import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const BASE = process.env.BASE || "http://localhost:5058/api";
const TEST_WORD = "contempt testword";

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

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
};

const admin = await login("admin@quran.test", "admin123");
const teacher = await login("teacher@quran.test", "teacher123");
const student = await login("student@quran.test", "student123");

const studentClasses = (await call("/classes", { token: student })).data.classes || [];
const classId = studentClasses.find((c) => c.status !== "ended")?.id || studentClasses[0]?.id;
if (!classId) throw new Error("Demo class missing. Run seed-demo.mjs.");

// Start clean: remove any leftover copy of the test word.
const existing = await call("/safety/words", { token: admin });
for (const row of existing.data.words || []) {
  if (row.word.toLowerCase() === TEST_WORD) {
    await call(`/safety/words/${row.id}`, { token: admin, method: "DELETE" });
  }
}

const teacherAdd = await call("/safety/words", {
  token: teacher,
  method: "POST",
  body: { word: TEST_WORD },
});
check("only the admin can change the word list", teacherAdd.status === 403);

const add = await call("/safety/words", {
  token: admin,
  method: "POST",
  body: { word: TEST_WORD },
});
const wordId = add.data.word?.id;
check("admin adds a blocked word", add.status === 201 && Boolean(wordId));

const dup = await call("/safety/words", {
  token: admin,
  method: "POST",
  body: { word: `  ${TEST_WORD.toUpperCase()}  ` },
});
check("duplicate words are rejected", dup.status === 409);

const short = await call("/safety/words", { token: admin, method: "POST", body: { word: "a" } });
check("too-short words are rejected", short.status === 400);

const words = await call("/safety/words", { token: admin });
check("admin lists the blocked words", words.status === 200 && (words.data.words || []).some((w) => w.id === wordId));

const studentWords = await call("/safety/words", { token: student });
check("students cannot read the word list", studentWords.status === 403);

// Monitoring only runs while the class is live.
const originalStatus = studentClasses.find((c) => c.id === classId)?.status || "scheduled";
if (originalStatus !== "live") {
  const outside = await call(`/safety/classes/${classId}/transcript`, {
    token: student,
    method: "POST",
    body: { text: "This sentence has contempt testword inside it.", language: "en-US" },
  });
  check(
    "speech outside a live class is ignored",
    outside.status === 200 && (outside.data.flagged || []).length === 0
  );
  const started = await call(`/classes/${classId}/status`, {
    token: teacher,
    method: "PATCH",
    body: { status: "live" },
  });
  check("teacher starts the class for the monitor", started.status === 200);
}

const hit = await call(`/safety/classes/${classId}/transcript`, {
  token: student,
  method: "POST",
  body: { text: "This sentence has contempt testword inside it.", language: "en-US" },
});
check(
  "a blocked word in speech is flagged",
  hit.status === 201 && (hit.data.flagged || []).some((w) => w.toLowerCase() === TEST_WORD),
  JSON.stringify(hit.data)
);

const repeat = await call(`/safety/classes/${classId}/transcript`, {
  token: student,
  method: "POST",
  body: { text: "contempt testword again right away", language: "en-US" },
});
check("the same word is not alerted twice in two minutes", repeat.status === 201 && (repeat.data.flagged || []).length === 0);

const clean = await call(`/safety/classes/${classId}/transcript`, {
  token: student,
  method: "POST",
  body: { text: "The lesson today was about patience and respect.", language: "en-US" },
});
check("clean speech creates no alert", clean.status === 201 && (clean.data.flagged || []).length === 0);

const alerts = await call("/safety/alerts?status=new", { token: admin });
const alert = (alerts.data.alerts || []).find((a) => a.matched_word?.toLowerCase() === TEST_WORD);
check(
  "admin sees who said it, in which class",
  alerts.status === 200 && alert && Boolean(alert.student_name) && Boolean(alert.class_title) && Boolean(alert.snippet),
  alert ? `${alert.student_name} · ${alert.class_title}` : "missing"
);

const teacherAlerts = await call("/safety/alerts", { token: teacher });
check("teachers cannot read the safety alerts", teacherAlerts.status === 403);

const summary = await call("/safety/summary", { token: admin });
check("admin summary counts unread alerts", summary.status === 200 && summary.data.unread >= 1);

if (alert) {
  const read = await call(`/safety/alerts/${alert.id}`, { token: admin, method: "PATCH" });
  check("admin marks an alert as read", read.status === 200);
  const after = await call("/safety/alerts?status=read", { token: admin });
  check("read alert moves out of the new list", (after.data.alerts || []).some((a) => a.id === alert.id));
}

const readAll = await call("/safety/alerts/read-all", { token: admin, method: "POST" });
check("admin can mark every alert as read", readAll.status === 200);

const deleteWord = await call(`/safety/words/${wordId}`, { token: admin, method: "DELETE" });
check("admin removes a blocked word", deleteWord.status === 200);

const afterDelete = await call(`/safety/classes/${classId}/transcript`, {
  token: student,
  method: "POST",
  body: { text: "contempt testword is allowed again", language: "en-US" },
});
check("removed word no longer raises an alert", (afterDelete.data.flagged || []).length === 0);

if (originalStatus !== "live") {
  const restored = await call(`/classes/${classId}/status`, {
    token: teacher,
    method: "PATCH",
    body: { status: originalStatus },
  });
  check("class status restored after the test", restored.status === 200);
}

// Remove the alerts this test created so they do not appear on the live admin screen.
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../server");
try {
  const envFile = fs.readFileSync(path.join(serverDir, ".env"), "utf8");
  const url = envFile.match(/^DATABASE_URL=(.+)$/m)?.[1]?.trim();
  if (url) {
    const require = createRequire(path.join(serverDir, "package.json"));
    const mysql = require("mysql2/promise");
    const parsed = new URL(url);
    const conn = await mysql.createConnection({
      host: parsed.hostname,
      port: Number(parsed.port || 3306),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
      ssl: parsed.searchParams.get("ssl") === "0" ? undefined : {},
    });
    const [del] = await conn.query(
      "DELETE FROM safety_alerts WHERE class_id = ? AND LOWER(matched_word) = ?",
      [classId, TEST_WORD]
    );
    await conn.end();
    console.log(`\nCleanup: removed ${del.affectedRows} test alert(s).`);
  }
} catch (e) {
  console.log(`\nCleanup skipped: ${e.message}`);
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (failed) process.exit(1);
