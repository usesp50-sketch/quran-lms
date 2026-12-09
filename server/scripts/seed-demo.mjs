import "dotenv/config";
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import { dbConfig } from "../src/db.js";

const DEMO_DOMAIN = "@quran.test";

const ACCOUNTS = [
  { name: "Academy Admin", email: `admin${DEMO_DOMAIN}`, password: "admin123", role: "admin", status: "active", phone: null },
  { name: "Demo Teacher", email: `teacher${DEMO_DOMAIN}`, password: "teacher123", role: "teacher", status: "active", phone: "+92 300 1110001" },
  { name: "Ayesha Rahman", email: `ayesha${DEMO_DOMAIN}`, password: "teacher123", role: "teacher", status: "active", phone: "+92 300 1110002" },
  { name: "Demo Student", email: `student${DEMO_DOMAIN}`, password: "student123", role: "student", status: "active", phone: "+92 300 2220001" },
  { name: "Fatima Noor", email: `fatima${DEMO_DOMAIN}`, password: "student123", role: "student", status: "active", phone: "+92 300 2220002" },
  { name: "Hamza Ali", email: `hamza${DEMO_DOMAIN}`, password: "student123", role: "student", status: "active", phone: "+92 300 2220003" },
  { name: "Zainab Iqbal", email: `zainab${DEMO_DOMAIN}`, password: "student123", role: "student", status: "active", phone: "+92 300 2220004" },
  { name: "Yusuf Ahmed", email: `yusuf${DEMO_DOMAIN}`, password: "student123", role: "student", status: "active", phone: "+92 300 2220005" },
  { name: "Maryam Khan", email: `maryam${DEMO_DOMAIN}`, password: "student123", role: "student", status: "active", phone: "+92 300 2220006" },
  { name: "Pending Student", email: `pending${DEMO_DOMAIN}`, password: "pending123", role: "student", status: "pending", phone: null },
];

const sqlDate = (d) => d.toISOString().slice(0, 19).replace("T", " ");
const daysAgo = (n) => new Date(Date.now() - n * 86400000);
const hoursFromNow = (n) => new Date(Date.now() + n * 3600000);

const conn = await mysql.createConnection({
  host: dbConfig.host,
  port: dbConfig.port,
  user: dbConfig.user,
  password: dbConfig.password,
  database: dbConfig.database,
  ssl: dbConfig.ssl,
  timezone: "Z",
  multipleStatements: true,
});

console.log("Connected to", dbConfig.database);

await conn.beginTransaction();
try {
  // ---------- remove previous demo data only ----------
  const [oldUsers] = await conn.query(
    "SELECT id, role FROM users WHERE email LIKE ?",
    [`%${DEMO_DOMAIN}`]
  );
  const ids = oldUsers.map((u) => u.id);
  if (ids.length) {
    const [oldCourses] = await conn.query("SELECT id FROM courses WHERE teacher_id IN (?)", [ids]);
    const courseIds = oldCourses.map((c) => c.id);
    const [oldClasses] = await conn.query(
      courseIds.length
        ? "SELECT id FROM classes WHERE teacher_id IN (?) OR course_id IN (?)"
        : "SELECT id FROM classes WHERE teacher_id IN (?)",
      courseIds.length ? [ids, courseIds] : [ids]
    );
    const classIds = oldClasses.map((c) => c.id);

    await conn.query("DELETE FROM fee_payments WHERE invoice_id IN (SELECT id FROM fee_invoices WHERE student_id IN (?))", [ids]);
    await conn.query("DELETE FROM fee_invoices WHERE student_id IN (?)", [ids]);
    await conn.query("DELETE FROM class_assignments WHERE teacher_id IN (?) OR student_id IN (?)", [ids, ids]);
    await conn.query("DELETE FROM submissions WHERE student_id IN (?)", [ids]);
    await conn.query("DELETE FROM attendance WHERE student_id IN (?)", [ids]);
    await conn.query("DELETE FROM class_reschedule_requests WHERE student_id IN (?)", [ids]);
    await conn.query("DELETE FROM quiz_attempts WHERE student_id IN (?)", [ids]);
    await conn.query("DELETE FROM exam_results WHERE student_id IN (?)", [ids]);
    if (classIds.length) {
      await conn.query("DELETE FROM recordings WHERE class_id IN (?)", [classIds]);
    }
    await conn.query("DELETE FROM recordings WHERE created_by IN (?)", [ids]);
    if (classIds.length) {
      await conn.query("DELETE FROM classes WHERE id IN (?)", [classIds]);
    }
    await conn.query("DELETE FROM classes WHERE teacher_id IN (?)", [ids]);
    if (courseIds.length) {
      await conn.query("DELETE FROM lessons WHERE course_id IN (?)", [courseIds]);
      await conn.query("DELETE FROM assignments WHERE course_id IN (?)", [courseIds]);
      await conn.query("DELETE FROM quizzes WHERE course_id IN (?)", [courseIds]);
      await conn.query("DELETE FROM exams WHERE course_id IN (?)", [courseIds]);
      await conn.query("DELETE FROM enrollments WHERE course_id IN (?)", [courseIds]);
      await conn.query("DELETE FROM courses WHERE id IN (?)", [courseIds]);
    }
    await conn.query("DELETE FROM enrollments WHERE student_id IN (?)", [ids]);
    await conn.query("DELETE FROM users WHERE id IN (?)", [ids]);
    console.log(`Removed ${ids.length} old demo accounts and their records.`);
  }

  // ---------- accounts ----------
  for (const a of ACCOUNTS) {
    const hash = await bcrypt.hash(a.password, 10);
    await conn.query(
      `INSERT INTO users (name, email, phone, password_hash, role, status)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), phone = VALUES(phone),
         password_hash = VALUES(password_hash), role = VALUES(role), status = VALUES(status)`,
      [a.name, a.email, a.phone, hash, a.role, a.status]
    );
  }

  const [userRows] = await conn.query("SELECT id, email, role FROM users WHERE email LIKE ?", [`%${DEMO_DOMAIN}`]);
  const userId = Object.fromEntries(userRows.map((u) => [u.email, u.id]));
  const teacher1 = userId[`teacher${DEMO_DOMAIN}`];
  const teacher2 = userId[`ayesha${DEMO_DOMAIN}`];
  const demo = userId[`student${DEMO_DOMAIN}`];
  const fatima = userId[`fatima${DEMO_DOMAIN}`];
  const hamza = userId[`hamza${DEMO_DOMAIN}`];
  const zainab = userId[`zainab${DEMO_DOMAIN}`];
  const yusuf = userId[`yusuf${DEMO_DOMAIN}`];
  const maryam = userId[`maryam${DEMO_DOMAIN}`];

  // ---------- courses ----------
  const courses = [
    ["Nazira Foundation", "Quran reading from the basics with correct pronunciation and daily practice.", teacher1, "beginner"],
    ["Hifz Program", "Structured memorisation with daily revision and teacher listening sessions.", teacher2, "intermediate"],
    ["Tajweed Essentials", "Rules of tajweed applied to short surahs, with recitation correction.", teacher1, "advanced"],
  ];
  const courseIds = [];
  for (const [title, description, teacher, level] of courses) {
    const [r] = await conn.query(
      "INSERT INTO courses (title, description, teacher_id, level, is_active) VALUES (?, ?, ?, ?, 1)",
      [title, description, teacher, level]
    );
    courseIds.push(r.insertId);
  }
  const [nazira, hifz, tajweed] = courseIds;

  const lessons = [
    [nazira, "Arabic letters and makharij", "Introduction to the Arabic alphabet and where each letter is pronounced.", 1],
    [nazira, "Harakat and short vowels", "Fatha, kasra, damma and sukoon with reading drills.", 2],
    [nazira, "Joined letters and words", "Reading two and three letter joined words with fluency.", 3],
    [hifz, "Surah Al-Fatiha", "Word by word memorisation and revision.", 1],
    [hifz, "Surah Al-Ikhlas", "Memorisation with correct tajweed.", 2],
    [tajweed, "Noon and meem rules", "Idgham, iqlab, ikhfa and izhar with examples.", 1],
    [tajweed, "Madd rules", "Natural and secondary madd applied to short surahs.", 2],
  ];
  for (const [course, title, content, order] of lessons) {
    await conn.query(
      "INSERT INTO lessons (course_id, title, content, sort_order) VALUES (?, ?, ?, ?)",
      [course, title, content, order]
    );
  }

  // ---------- enrollments ----------
  const enroll = async (student, course, status = "active") =>
    conn.query("INSERT INTO enrollments (student_id, course_id, status) VALUES (?, ?, ?)", [student, course, status]);
  await enroll(demo, nazira);
  await enroll(demo, tajweed);
  await enroll(fatima, nazira);
  await enroll(fatima, hifz);
  await enroll(hamza, nazira);
  await enroll(zainab, hifz);
  await enroll(yusuf, tajweed);
  await enroll(maryam, nazira, "pending");

  // ---------- past classes (streak + attendance) ----------
  const attendanceFor = [demo, fatima, hamza];
  for (let d = 7; d >= 0; d -= 1) {
    const when = new Date(daysAgo(d));
    if (d === 0) when.setUTCHours(0, 5, 0, 0);
    else when.setUTCHours(15, 0, 0, 0);
    const [cls] = await conn.query(
      `INSERT INTO classes (course_id, teacher_id, title, type, scheduled_at, duration_min, room_name, status)
       VALUES (?, ?, ?, 'batch', ?, 30, ?, 'ended')`,
      [nazira, teacher1, d === 0 ? "Nazira — Daily Recitation" : "Nazira — Evening Halaqah", sqlDate(when), `demo-nazira-${d}`]
    );
    for (const student of attendanceFor) {
      const status = d === 2 && student === hamza ? "absent" : d === 4 && student === fatima ? "late" : "present";
      await conn.query(
        "INSERT INTO attendance (class_id, student_id, status, joined_at) VALUES (?, ?, ?, ?)",
        [cls.insertId, student, status, status === "absent" ? null : sqlDate(when)]
      );
    }
  }

  // A few completed classes for the second teacher's students.
  for (let d = 3; d >= 0; d -= 1) {
    const when = new Date(daysAgo(d).getTime() - 5 * 3600000);
    const [cls] = await conn.query(
      `INSERT INTO classes (course_id, teacher_id, title, type, scheduled_at, duration_min, room_name, status)
       VALUES (?, ?, ?, 'batch', ?, 30, ?, 'ended')`,
      [hifz, teacher2, "Hifz — Revision Circle", sqlDate(when), `demo-hifz-${d}`]
    );
    for (const student of [fatima, zainab]) {
      await conn.query(
        "INSERT INTO attendance (class_id, student_id, status, joined_at) VALUES (?, ?, 'present', ?)",
        [cls.insertId, student, sqlDate(when)]
      );
    }
  }

  // ---------- fixed daily class assignments ----------
  // Each active student gets a course and a fixed daily time. The server
  // materialises the same slot every day; nothing is started manually.
  const addDailyAssignment = async (teacher, student, course, title, when, type = "one_on_one") => {
    const startTime = sqlDate(when).slice(11, 19);
    const occurrence = sqlDate(when).slice(0, 10);
    const room = `demo-daily-${Date.now()}-${Math.floor(Math.random() * 9999)}`;
    const [a] = await conn.query(
      `INSERT INTO class_assignments
         (teacher_id, student_id, course_id, title, start_time, timezone, duration_min, room_name)
       VALUES (?, ?, ?, ?, ?, 'Asia/Karachi', 30, ?)`,
      [teacher, student, course, title, startTime, room]
    );
    const [cl] = await conn.query(
      `INSERT INTO classes
         (course_id, teacher_id, assignment_id, student_id, occurrence_date, title, type,
          scheduled_at, duration_min, room_name, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 30, ?, 'scheduled')`,
      [course, teacher, a.insertId, student, occurrence, title, type, sqlDate(when), `${room}-${occurrence.replace(/-/g, "")}`]
    );
    return { assignmentId: a.insertId, classId: cl.insertId };
  };

  const nextDemoStart = new Date(Date.now() + 10 * 60000);
  const nextDemo = (
    await addDailyAssignment(
      teacher1,
      demo,
      nazira,
      "Nazira — Daily Recitation",
      nextDemoStart,
      "one_on_one"
    )
  ).classId;

  await addDailyAssignment(teacher1, demo, tajweed, "Tajweed — Daily Practice", hoursFromNow(26));
  await addDailyAssignment(teacher1, fatima, nazira, "Nazira — Daily Recitation", hoursFromNow(27));
  await addDailyAssignment(teacher2, fatima, hifz, "Hifz — Daily Revision", hoursFromNow(28));
  await addDailyAssignment(teacher1, hamza, nazira, "Nazira — Daily Recitation", hoursFromNow(29));
  await addDailyAssignment(teacher2, zainab, hifz, "Hifz — Daily Revision", hoursFromNow(30));
  await addDailyAssignment(teacher1, yusuf, tajweed, "Tajweed — Daily Practice", hoursFromNow(31));

  // A legacy one-off class is kept for the reschedule-request demo.
  const addUpcoming = async (course, teacher, title, when, type = "batch") => {
    const [r] = await conn.query(
      `INSERT INTO classes (course_id, teacher_id, title, type, scheduled_at, duration_min, room_name, status)
       VALUES (?, ?, ?, ?, ?, 30, ?, 'scheduled')`,
      [course, teacher, title, type, sqlDate(when), `demo-up-${Date.now()}-${Math.floor(Math.random() * 9999)}`]
    );
    return r.insertId;
  };
  const rescheduleTarget = await addUpcoming(nazira, teacher1, "Nazira — Weekly Assessment", hoursFromNow(50));

  // ---------- reschedule request ----------
  await conn.query(
    `INSERT INTO class_reschedule_requests (class_id, student_id, requested_time, reason, status)
     VALUES (?, ?, ?, ?, 'pending')`,
    [rescheduleTarget, demo, sqlDate(hoursFromNow(74)), "Family commitment, requesting the next day."]
  );

  // ---------- assignments and submissions ----------
  const [a1] = await conn.query(
    "INSERT INTO assignments (course_id, title, description, due_date) VALUES (?, ?, ?, ?)",
    [nazira, "Surah Al-Fatiha recitation", "Record your recitation of Surah Al-Fatiha with clear makharij.", sqlDate(hoursFromNow(72)).slice(0, 10)]
  );
  const [a2] = await conn.query(
    "INSERT INTO assignments (course_id, title, description, due_date) VALUES (?, ?, ?, ?)",
    [nazira, "Makharij practice", "Practise letters from the throat and lips. Submit a short note on what you practised.", sqlDate(daysAgo(2)).slice(0, 10)]
  );
  await conn.query(
    "INSERT INTO assignments (course_id, title, description, due_date) VALUES (?, ?, ?, ?)",
    [tajweed, "Tajweed rules worksheet", "Write the four noon and meem rules with one example each.", sqlDate(hoursFromNow(120)).slice(0, 10)]
  );
  await conn.query(
    `INSERT INTO submissions (assignment_id, student_id, type, text_answer, marks, feedback, graded_by, graded_at)
     VALUES (?, ?, 'text', ?, 9, ?, ?, ?)`,
    [
      a2.insertId,
      demo,
      "Practised qaf, kaf, haa and khaa daily for fifteen minutes.",
      "Good effort. Keep working on the throat letters.",
      teacher1,
      sqlDate(daysAgo(1)),
    ]
  );

  // ---------- quiz and attempt ----------
  const [quiz] = await conn.query(
    "INSERT INTO quizzes (course_id, title, description, time_limit_min, passing_score, is_published) VALUES (?, ?, ?, 10, 50, 1)",
    [nazira, "Nazira basics", "A short check on letters, harakat and reading order."]
  );
  const questions = [
    ["How many letters are in the Arabic alphabet?", ["26", "28", "30", "32"], 1],
    ["Which harakah gives the short 'a' sound?", ["Fatha", "Kasra", "Damma", "Sukoon"], 0],
    ["What does a sukoon indicate?", ["A long vowel", "A doubled letter", "No vowel sound", "A pause"], 2],
  ];
  for (const [question, options, correct] of questions) {
    await conn.query(
      "INSERT INTO quiz_questions (quiz_id, question, options, correct_index, marks) VALUES (?, ?, ?, ?, 1)",
      [quiz.insertId, question, JSON.stringify(options), correct]
    );
  }
  await conn.query(
    "INSERT INTO quiz_attempts (quiz_id, student_id, score, answers, started_at, submitted_at) VALUES (?, ?, 66.67, ?, ?, ?)",
    [quiz.insertId, demo, JSON.stringify({ 0: 1, 1: 0, 2: 3 }), sqlDate(daysAgo(2)), sqlDate(daysAgo(2))]
  );

  // ---------- exam and result ----------
  const [exam] = await conn.query(
    "INSERT INTO exams (course_id, title, exam_date, total_marks, type) VALUES (?, ?, ?, 100, 'tilawat')",
    [nazira, "Monthly Tilawat Assessment", sqlDate(daysAgo(5)).slice(0, 10)]
  );
  await conn.query(
    `INSERT INTO exam_results (exam_id, student_id, marks, grade, remarks, graded_by, graded_at)
     VALUES (?, ?, 88, 'A', ?, ?, ?)`,
    [exam.insertId, demo, "Fluent reading. Work on the letters of madd.", teacher1, sqlDate(daysAgo(4))]
  );

  // ---------- in-app chat ----------
  const addConversation = async (type, title, creator, members) => {
    const [conv] = await conn.query(
      "INSERT INTO conversations (type, title, created_by) VALUES (?, ?, ?)",
      [type, title, creator]
    );
    for (const [memberId, role] of members) {
      await conn.query(
        "INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, ?)",
        [conv.insertId, memberId, role]
      );
    }
    return conv.insertId;
  };

  const addMessage = async (conversationId, senderId, body, minutesAgo) => {
    await conn.query(
      "INSERT INTO messages (conversation_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)",
      [conversationId, senderId, body, sqlDate(new Date(Date.now() - minutesAgo * 60000))]
    );
  };

  const naziraGroup = await addConversation("group", "Nazira — Evening Batch", teacher1, [
    [teacher1, "admin"],
    [demo, "member"],
    [fatima, "member"],
    [hamza, "member"],
  ]);
  await addMessage(naziraGroup, teacher1, "Assalam-o-Alaikum. Tomorrow we start from lesson three. Please revise the joined letters tonight.", 260);
  await addMessage(naziraGroup, demo, "Wa alaikum assalam. I will revise after Maghrib, InshaAllah.", 240);
  await addMessage(naziraGroup, fatima, "I have a question about the letter haa. I will ask in class.", 210);
  await addMessage(naziraGroup, teacher1, "Of course. Bring the question to class and we will practise it together.", 195);
  await addMessage(naziraGroup, teacher1, "The recording of today's class is now available in Recordings.", 40);

  const directChat = await addConversation("direct", null, teacher1, [
    [teacher1, "member"],
    [demo, "member"],
  ]);
  await addMessage(directChat, teacher1, "Your tilawat has improved a lot this week. Keep the daily fifteen minutes of practice.", 180);
  await addMessage(directChat, demo, "JazakAllah khair. I will keep practising the throat letters.", 160);

  const hifzGroup = await addConversation("group", "Hifz Revision Circle", teacher2, [
    [teacher2, "admin"],
    [fatima, "member"],
    [zainab, "member"],
  ]);
  await addMessage(hifzGroup, teacher2, "This week's target is Surah Al-Ikhlas with correct madd. We will listen to each of you on Sunday.", 300);
  await addMessage(hifzGroup, zainab, "Understood. I have memorised the first three verses.", 280);

  // ---------- demo Quran page for recitation checking ----------
  const demoLines = [
    "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ",
    "الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ",
    "الرَّحْمَٰنِ الرَّحِيمِ",
    "مَالِكِ يَوْمِ الدِّينِ",
    "إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ",
    "اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ",
    "صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ",
    "غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ",
    "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ",
    "الم",
    "ذَٰلِكَ الْكِتَابُ لَا رَيْبَ فِيهِ هُدًى لِّلْمُتَّقِينَ",
    "الَّذِينَ يُؤْمِنُونَ بِالْغَيْبِ وَيُقِيمُونَ الصَّلَاةَ",
  ];
  const pageWidth = 900;
  const pageHeight = 1250;
  const lineTop = (index) => 128 + index * 88;
  const lineBoxes = demoLines.map((text, index) => {
    const y = lineTop(index);
    return {
      i: index,
      text,
      x: 0.06,
      y: (y - 44) / pageHeight,
      w: 0.88,
      h: 58 / pageHeight,
    };
  });
  const svgLines = demoLines
    .map((text, index) => {
      const y = lineTop(index);
      return `<text x="846" y="${y}" text-anchor="end" font-family="Traditional Arabic, Scheherazade New, Amiri, serif" font-size="36" fill="#1d2a24">${text}</text>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pageWidth}" height="${pageHeight}" viewBox="0 0 ${pageWidth} ${pageHeight}"><rect width="100%" height="100%" fill="#fffdf7"/><rect x="24" y="24" width="${pageWidth - 48}" height="${pageHeight - 48}" fill="none" stroke="#d8cfba" stroke-width="2"/><text x="846" y="82" text-anchor="end" font-family="Georgia, serif" font-size="20" fill="#8a7b58">سورة الفاتحة</text>${svgLines}</svg>`;
  const pageImage = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
  await conn.query(
    `INSERT INTO class_pages (class_id, page_no, image_data, width, height, line_boxes, created_by)
     VALUES (?, 1, ?, ?, ?, ?, ?)`,
    [nextDemo, pageImage, pageWidth, pageHeight, JSON.stringify(lineBoxes), teacher1]
  );

  await conn.commit();
  console.log("Fresh demo data seeded.");
  console.log(`Course IDs: nazira=${nazira}, hifz=${hifz}, tajweed=${tajweed}`);
  console.log(`Next demo class: ${nextDemo}`);
} catch (error) {
  await conn.rollback();
  console.error("Seed failed:", error);
  process.exitCode = 1;
} finally {
  await conn.end();
}
