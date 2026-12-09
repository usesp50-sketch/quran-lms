import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import { dbConfig } from "./db.js";

const dbName = dbConfig.database;
if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
  throw new Error(`Invalid DB_NAME "${dbName}" — only letters, numbers, and underscores are allowed.`);
}

const isProd = process.env.NODE_ENV === "production";
const seedDemo = process.env.SEED_DEMO === "1" || !isProd;

const conn = await mysql.createConnection({
  host: dbConfig.host,
  port: dbConfig.port,
  user: dbConfig.user,
  password: dbConfig.password,
  ssl: dbConfig.ssl,
  timezone: "Z",
  multipleStatements: true,
});

// DB exists on a provisioned server (granted to the app user); create it locally if missing.
try {
  await conn.query("USE ??", [dbName]);
} catch (e) {
  if (e?.code !== "ER_BAD_DB_ERROR") throw e;
  await conn.query(
    "CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    [dbName]
  );
  await conn.query("USE ??", [dbName]);
  console.log("Created database:", dbName);
}

// Skip CREATE DATABASE / USE lines in schema.sql — the database is already selected
const schemaPath = path.join(import.meta.dirname, "..", "sql", "schema.sql");
const schema = fs
  .readFileSync(schemaPath, "utf8")
  .split(/\r?\n/)
  .filter((line) => !/^\s*CREATE DATABASE /i.test(line) && !/^\s*USE /i.test(line))
  .join("\n");

await conn.query(schema);
console.log("Schema ready:", dbName);

// ---- lightweight in-place migrations (existing databases) ----
async function ensureRecordingColumns() {
  const [cols] = await conn.query(
    `SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'recordings'`,
    [dbName]
  );
  const have = new Map(cols.map((c) => [c.COLUMN_NAME, c.IS_NULLABLE]));

  if (!have.has("source"))
    await conn.query(
      "ALTER TABLE recordings ADD COLUMN source ENUM('youtube','upload') NOT NULL DEFAULT 'youtube'"
    );
  if (!have.has("file_url"))
    await conn.query("ALTER TABLE recordings ADD COLUMN file_url VARCHAR(500) NULL");
  if (!have.has("file_size"))
    await conn.query("ALTER TABLE recordings ADD COLUMN file_size BIGINT NULL");
  if (!have.has("mime_type"))
    await conn.query("ALTER TABLE recordings ADD COLUMN mime_type VARCHAR(100) NULL");
  if (!have.has("public_id"))
    await conn.query("ALTER TABLE recordings ADD COLUMN public_id VARCHAR(255) NULL");
  if (have.get("youtube_url") === "NO")
    await conn.query("ALTER TABLE recordings MODIFY youtube_url VARCHAR(500) NULL");
}

async function ensureSubmissionColumns() {
  const [cols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'submissions'`,
    [dbName]
  );
  const have = new Set(cols.map((c) => c.COLUMN_NAME));
  if (!have.has("public_id"))
    await conn.query("ALTER TABLE submissions ADD COLUMN public_id VARCHAR(255) NULL");
}

async function ensureClassAssignmentColumns() {
  const [classCols] = await conn.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes'`,
    [dbName]
  );
  const haveClass = new Set(classCols.map((c) => c.COLUMN_NAME));
  if (!haveClass.has("assignment_id"))
    await conn.query("ALTER TABLE classes ADD COLUMN assignment_id INT NULL AFTER teacher_id");
  if (!haveClass.has("student_id"))
    await conn.query("ALTER TABLE classes ADD COLUMN student_id INT NULL AFTER assignment_id");
  if (!haveClass.has("occurrence_date"))
    await conn.query("ALTER TABLE classes ADD COLUMN occurrence_date DATE NULL AFTER student_id");

  const [classIdx] = await conn.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'classes'`,
    [dbName]
  );
  const haveClassIdx = new Set(classIdx.map((r) => r.INDEX_NAME));
  if (!haveClassIdx.has("uq_assignment_occurrence"))
    await conn.query("ALTER TABLE classes ADD UNIQUE KEY uq_assignment_occurrence (assignment_id, occurrence_date)");
  if (!haveClassIdx.has("idx_class_student"))
    await conn.query("ALTER TABLE classes ADD KEY idx_class_student (student_id)");

  const [msgCols] = await conn.query(
    `SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages'`,
    [dbName]
  );
  const haveMsg = new Map(msgCols.map((c) => [c.COLUMN_NAME, c.IS_NULLABLE]));
  if (haveMsg.get("sender_id") === "NO")
    await conn.query("ALTER TABLE messages MODIFY sender_id INT NULL");
  if (!haveMsg.has("kind"))
    await conn.query("ALTER TABLE messages ADD COLUMN kind ENUM('message','class_reminder') NOT NULL DEFAULT 'message'");
  if (!haveMsg.has("class_id"))
    await conn.query("ALTER TABLE messages ADD COLUMN class_id INT NULL AFTER kind");

  const [msgIdx] = await conn.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages'`,
    [dbName]
  );
  const haveMsgIdx = new Set(msgIdx.map((r) => r.INDEX_NAME));
  if (!haveMsgIdx.has("uq_class_reminder"))
    await conn.query("ALTER TABLE messages ADD UNIQUE KEY uq_class_reminder (class_id, kind)");
  if (!haveMsgIdx.has("idx_msg_class"))
    await conn.query("ALTER TABLE messages ADD KEY idx_msg_class (class_id)");

  // Existing installs need the new relationships too, otherwise deleting a
  // class would leave orphaned reminder messages behind.
  await conn.query(
    "DELETE m FROM messages m LEFT JOIN classes cl ON cl.id = m.class_id WHERE m.class_id IS NOT NULL AND cl.id IS NULL"
  );
  const fkFor = async (table) => {
    const [rows] = await conn.query(
      `SELECT CONSTRAINT_NAME, COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL`,
      [dbName, table]
    );
    return new Set(rows.map((r) => r.COLUMN_NAME));
  };

  const classFks = await fkFor("classes");
  if (!classFks.has("assignment_id"))
    await conn.query(
      "ALTER TABLE classes ADD CONSTRAINT fk_class_assignment FOREIGN KEY (assignment_id) REFERENCES class_assignments(id) ON DELETE SET NULL"
    );
  if (!classFks.has("student_id"))
    await conn.query(
      "ALTER TABLE classes ADD CONSTRAINT fk_class_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE"
    );

  const msgFks = await fkFor("messages");
  if (!msgFks.has("class_id"))
    await conn.query(
      "ALTER TABLE messages ADD CONSTRAINT fk_msg_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE"
    );
}

await ensureRecordingColumns();
await ensureSubmissionColumns();
await ensureClassAssignmentColumns();

const accounts = seedDemo
  ? [
      { name: "Academy Admin", email: "admin@quran.test", password: "admin123", role: "admin", status: "active" },
      { name: "Demo Teacher", email: "teacher@quran.test", password: "teacher123", role: "teacher", status: "active" },
      { name: "Demo Student", email: "student@quran.test", password: "student123", role: "student", status: "active" },
      { name: "Pending Student", email: "pending@quran.test", password: "pending123", role: "student", status: "pending" },
    ]
  : (() => {
      const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
      const password = String(process.env.ADMIN_PASSWORD || "");
      const name = String(process.env.ADMIN_NAME || "Academy Admin").trim();
      if (!email || password.length < 8) {
        console.warn(
          "Production bootstrap: set ADMIN_EMAIL and ADMIN_PASSWORD (8+ chars) in .env — no admin account was created."
        );
        return [];
      }
      return [{ name, email, password, role: "admin", status: "active" }];
    })();

for (const a of accounts) {
  const [rows] = await conn.query("SELECT id FROM users WHERE email = ? LIMIT 1", [a.email]);
  if (rows.length) continue;
  const hash = await bcrypt.hash(a.password, 10);
  await conn.query(
    "INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)",
    [a.name, a.email, hash, a.role, a.status]
  );
  console.log("Seeded account:", a.email, `(${a.role}, ${a.status})`);
}

await conn.query("USE ??", [dbName]);

if (seedDemo) {
  const [teachers] = await conn.query(
    "SELECT id FROM users WHERE email = 'teacher@quran.test' LIMIT 1"
  );
  const teacherId = teachers[0]?.id;

  const [courseRows] = await conn.query("SELECT id FROM courses LIMIT 1");
  if (!courseRows.length && teacherId) {
    const [course] = await conn.query(
      "INSERT INTO courses (title, description, teacher_id, level) VALUES (?, ?, ?, 'beginner')",
      [
        "Nazira Quran (Demo)",
        "Learn to recite the Quran with correct pronunciation. Demo course.",
        teacherId,
      ]
    );
    const courseId = course.insertId;

    await conn.query(
      "INSERT INTO lessons (course_id, title, content, sort_order) VALUES (?, ?, ?, 1), (?, ?, ?, 2)",
      [
        courseId,
        "Lesson 1 — Arabic letters",
        "Recognition and pronunciation of single letters.",
        courseId,
        "Lesson 2 — Diacritics",
        "Practice of fatha, kasra, and damma.",
      ]
    );

    await conn.query(
      `INSERT INTO classes (course_id, teacher_id, title, type, scheduled_at, duration_min, room_name)
       VALUES (?, ?, ?, 'batch', DATE_ADD(NOW(), INTERVAL 1 DAY), 30, ?)`,
      [courseId, teacherId, "Nazira — Demo Class", "demo-nazira-1"]
    );

    console.log("Seeded demo course, lessons and class.");
  } else if (teacherId && courseRows.length) {
    // Smoke tests delete the demo class — recreate it for the demo experience
    const [demoCourse] = await conn.query(
      "SELECT id FROM courses WHERE title = 'Nazira Quran (Demo)' AND teacher_id = ? LIMIT 1",
      [teacherId]
    );
    if (demoCourse.length) {
      const [cls] = await conn.query("SELECT id FROM classes WHERE course_id = ? LIMIT 1", [
        demoCourse[0].id,
      ]);
      if (!cls.length) {
        await conn.query(
          `INSERT INTO classes (course_id, teacher_id, title, type, scheduled_at, duration_min, room_name)
           VALUES (?, ?, ?, 'batch', DATE_ADD(NOW(), INTERVAL 1 DAY), 30, ?)`,
          [demoCourse[0].id, teacherId, "Nazira — Demo Class", "demo-nazira-1"]
        );
        console.log("Demo class restored.");
      }
    }
  }
} else {
  console.log("Production mode: demo data skipped (only the admin account is seeded).");
}

await conn.end();
console.log("Setup complete.");
