const BASE = process.env.SMOKE_BASE || "http://localhost:5000/api";

async function call(path, { method = "GET", body, token, form } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: form ? form : body ? JSON.stringify(body) : undefined,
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

const courses = await call("/courses", { token: teacher.token });
const course = courses.data.courses.find((c) => c.teacher_id === teacher.user.id);
check("teacher has a course", Boolean(course));

/* ---------------- QUIZZES ---------------- */

const quiz = await call("/quizzes", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Smoke Quiz 1",
    description: "Demo quiz",
    time_limit_min: 15,
    passing_score: 50,
  },
});
check("teacher creates quiz", quiz.status === 201, JSON.stringify(quiz.data));
const quizId = quiz.data.id;

const studentQuizCreate = await call("/quizzes", {
  method: "POST",
  token: student.token,
  body: { course_id: course.id, title: "Student Quiz" },
});
check("student cannot create quiz -> 403", studentQuizCreate.status === 403);

const shortTitle = await call("/quizzes", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "ab" },
});
check("quiz short title -> 400", shortTitle.status === 400);

const badTime = await call("/quizzes", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "Bad Time Quiz", time_limit_min: 999 },
});
check("quiz invalid time limit -> 400", badTime.status === 400);

const badPassing = await call("/quizzes", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "Bad Passing Quiz", passing_score: 150 },
});
check("quiz invalid passing score -> 400", badPassing.status === 400);

// unpublished quiz hidden from student
const studentListDraft = await call("/quizzes", { token: student.token });
check(
  "draft quiz hidden from student",
  !studentListDraft.data.quizzes.some((q) => q.id === quizId)
);

const q1 = await call(`/quizzes/${quizId}/questions`, {
  method: "POST",
  token: teacher.token,
  body: {
    question: "How many letters are in the Arabic alphabet?",
    options: ["28", "29", "30", "27"],
    correct_index: 1,
    marks: 2,
  },
});
check("teacher adds question 1", q1.status === 201, JSON.stringify(q1.data));

const q2 = await call(`/quizzes/${quizId}/questions`, {
  method: "POST",
  token: teacher.token,
  body: {
    question: "Which is the longest surah in the Quran?",
    options: ["Al-Fatiha", "Al-Baqarah", "Yaseen"],
    correct_index: 1,
    marks: 2,
  },
});
check("teacher adds question 2", q2.status === 201);

const badOptions = await call(`/quizzes/${quizId}/questions`, {
  method: "POST",
  token: teacher.token,
  body: { question: "Bad options?", options: ["only"], correct_index: 0, marks: 1 },
});
check("quiz question with 1 option -> 400", badOptions.status === 400);

const emptyOption = await call(`/quizzes/${quizId}/questions`, {
  method: "POST",
  token: teacher.token,
  body: { question: "Empty option?", options: ["A", "  "], correct_index: 0, marks: 1 },
});
check("quiz question with empty option -> 400", emptyOption.status === 400);

const badCorrect = await call(`/quizzes/${quizId}/questions`, {
  method: "POST",
  token: teacher.token,
  body: { question: "Bad index?", options: ["A", "B"], correct_index: 5, marks: 1 },
});
check("quiz question invalid correct index -> 400", badCorrect.status === 400);

const studentQuestion = await call(`/quizzes/${quizId}/questions`, {
  method: "POST",
  token: student.token,
  body: { question: "Student question?", options: ["A", "B"], correct_index: 0, marks: 1 },
});
check("student cannot add question -> 403", studentQuestion.status === 403);

// publish
const publish = await call(`/quizzes/${quizId}`, {
  method: "PUT",
  token: teacher.token,
  body: { is_published: true },
});
check("teacher publishes quiz", publish.status === 200);

const studentList = await call("/quizzes", { token: student.token });
const studQuiz = studentList.data.quizzes.find((q) => q.id === quizId);
check("student sees published quiz", Boolean(studQuiz));
check("student list shows question count", studQuiz?.questions_count === 2);

const studentDetail = await call(`/quizzes/${quizId}`, { token: student.token });
check("student detail status 200", studentDetail.status === 200);
check("student questions hide correct answer", studentDetail.data.questions.every((q) => q.correct_index === undefined));
check("student detail has no attempts report", studentDetail.data.attempts === undefined);
check("student attempt is null before", studentDetail.data.attempt === null);

const teacherDetail = await call(`/quizzes/${quizId}`, { token: teacher.token });
check("teacher sees correct answers", teacherDetail.data.questions[0]?.correct_index === 1);
check("teacher detail has attempts list", Array.isArray(teacherDetail.data.attempts));

const notEnrolledTake = await call(`/quizzes/${quizId}`, { token: admin.token });
check("admin can view quiz", notEnrolledTake.status === 200 && notEnrolledTake.data.canManage === true);

// attempt: q1 correct (1), q2 wrong (0)
const attempt = await call(`/quizzes/${quizId}/attempt`, {
  method: "POST",
  token: student.token,
  body: { answers: { [q1.data.id]: 1, [q2.data.id]: 0 } },
});
check("student attempt auto-graded", attempt.status === 201, JSON.stringify(attempt.data).slice(0, 160));
check("score is 50%", Number(attempt.data.score) === 50, String(attempt.data.score));
check("obtained 2 of 4", attempt.data.obtained === 2 && attempt.data.total === 4);
check("passed at 50% threshold", attempt.data.passed === true);
check("result reveals correct index after submit", attempt.data.results[0].correct_index === 1);
check("wrong answer marked incorrect", attempt.data.results[1].correct === false);

const dupAttempt = await call(`/quizzes/${quizId}/attempt`, {
  method: "POST",
  token: student.token,
  body: { answers: { [q1.data.id]: 1, [q2.data.id]: 1 } },
});
check("second attempt -> 409", dupAttempt.status === 409);

const afterAttempt = await call(`/quizzes/${quizId}`, { token: student.token });
check("student detail shows own attempt", Number(afterAttempt.data.attempt?.score) === 50);

const studentReport = await call(`/quizzes/${quizId}/attempts`, { token: student.token });
check("student cannot see attempts report -> 403", studentReport.status === 403);

const report1 = await call(`/quizzes/${quizId}/attempts`, { token: teacher.token });
const row = report1.data.attempts.find((a) => a.student_id === student.user.id);
check("teacher report has student", Boolean(row));
check("teacher report score 50 + passed", Number(row?.score) === 50 && row?.passed === true);

// invalid answers
const badAnswer = await call(`/quizzes/${quizId}/attempt`, {
  method: "POST",
  token: student.token,
  body: { answers: { [q1.data.id]: 1 } },
});
check("duplicate check precedes invalid answer", badAnswer.status === 409);

// question edit/delete validation
const editQ = await call(`/quizzes/${quizId}/questions/${q2.data.id}`, {
  method: "PUT",
  token: teacher.token,
  body: { question: "Which is the longest surah in the Quran?", marks: 3 },
});
check("teacher edits question", editQ.status === 200);

const badEditQ = await call(`/quizzes/${quizId}/questions/${q2.data.id}`, {
  method: "PUT",
  token: teacher.token,
  body: { correct_index: 9 },
});
check("question edit invalid correct index -> 400", badEditQ.status === 400);

const q3 = await call(`/quizzes/${quizId}/questions`, {
  method: "POST",
  token: teacher.token,
  body: { question: "Temporary question?", options: ["A", "B"], correct_index: 0, marks: 1 },
});
const delQ = await call(`/quizzes/${quizId}/questions/${q3.data.id}`, {
  method: "DELETE",
  token: teacher.token,
});
check("teacher deletes question", delQ.status === 200);

// un-enrolled student isolation
const otherCourse = await call("/courses", {
  method: "POST",
  token: admin.token,
  body: { title: "Smoke Quiz Other Course" },
});
const otherQuiz = await call("/quizzes", {
  method: "POST",
  token: admin.token,
  body: { course_id: otherCourse.data.id, title: "Other Course Quiz", is_published: true },
});
const otherQ = await call(`/quizzes/${otherQuiz.data.id}/questions`, {
  method: "POST",
  token: admin.token,
  body: { question: "Other quiz question?", options: ["A", "B"], correct_index: 0, marks: 1 },
});
const studentList2 = await call("/quizzes", { token: student.token });
check(
  "student does not see un-enrolled quiz",
  !studentList2.data.quizzes.some((q) => q.id === otherQuiz.data.id)
);
const blockedDetail = await call(`/quizzes/${otherQuiz.data.id}`, { token: student.token });
check("student cannot view un-enrolled quiz -> 403", blockedDetail.status === 403);
const blockedAttempt = await call(`/quizzes/${otherQuiz.data.id}/attempt`, {
  method: "POST",
  token: student.token,
  body: { answers: { [otherQ.data.id]: 0 } },
});
check("student cannot attempt un-enrolled quiz -> 403", blockedAttempt.status === 403);

// cleanup quiz side
await call(`/quizzes/${otherQuiz.data.id}`, { method: "DELETE", token: admin.token });

/* ---------------- ASSIGNMENTS / TILAWAT ---------------- */

const assignment = await call("/assignments", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Smoke Tilawat 1",
    description: "Recite Surah Al-Fatiha",
    due_date: "2026-12-15",
  },
});
check("teacher creates assignment", assignment.status === 201, JSON.stringify(assignment.data));
const assignmentId = assignment.data.id;

const studentAssignCreate = await call("/assignments", {
  method: "POST",
  token: student.token,
  body: { course_id: course.id, title: "Student Assignment" },
});
check("student cannot create assignment -> 403", studentAssignCreate.status === 403);

const shortAssign = await call("/assignments", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "ab" },
});
check("assignment short title -> 400", shortAssign.status === 400);

const badDue = await call("/assignments", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "Bad Due", due_date: "15-12-2026" },
});
check("assignment invalid due date -> 400", badDue.status === 400);

const studentAssignList = await call("/assignments", { token: student.token });
const listedAssignment = studentAssignList.data.assignments.find((a) => a.id === assignmentId);
check("student sees assignment", Boolean(listedAssignment));
check("student assignment has no submission yet", listedAssignment?.submission_id === null);

const studentAssignDetail = await call(`/assignments/${assignmentId}`, { token: student.token });
check("student assignment detail", studentAssignDetail.status === 200 && studentAssignDetail.data.submission === null);
check("student detail hides other submissions", studentAssignDetail.data.submissions === null);

const teacherAssignDetail = await call(`/assignments/${assignmentId}`, { token: teacher.token });
check("teacher sees submission sheet", teacherAssignDetail.status === 200 && teacherAssignDetail.data.submissions.length >= 1);
check("unenrolled rows start blank", teacherAssignDetail.data.submissions[0].submission_id === null);

// student uploads fake webm audio
const form = new FormData();
form.append("audio", new Blob([Buffer.from("fake-webm-audio")], { type: "audio/webm" }), "tilawat.webm");
form.append("text_answer", "Surah Al-Fatiha");
const submitted = await call(`/assignments/${assignmentId}/submissions`, {
  method: "POST",
  token: student.token,
  form,
});
check("student submits audio", submitted.status === 201, JSON.stringify(submitted.data));

const afterSubmit = await call(`/assignments/${assignmentId}`, { token: student.token });
const sub = afterSubmit.data.submission;
check("student sees own submission", sub?.type === "audio" && Boolean(sub?.file_path));
check("submission has no marks yet", sub?.marks === null);

const audioRes = sub?.file_path ? await fetch(`${BASE}/uploads/${sub.file_path}`) : { status: 0 };
const audioBody = audioRes.text ? await audioRes.text() : "";
check("uploaded audio is served", audioRes.status === 200 && audioBody === "fake-webm-audio");

// replace before grading
const form2 = new FormData();
form2.append("audio", new Blob([Buffer.from("fake-webm-audio-v2")], { type: "audio/webm" }), "tilawat2.webm");
const replaced = await call(`/assignments/${assignmentId}/submissions`, {
  method: "POST",
  token: student.token,
  form: form2,
});
check("student can replace before grading", replaced.status === 200);
const afterReplace = await call(`/assignments/${assignmentId}`, { token: student.token });
const sub2 = afterReplace.data.submission;
check("replacement changed file", sub2?.file_path !== sub?.file_path);
const oldAudio = sub?.file_path ? await fetch(`${BASE}/uploads/${sub.file_path}`) : { status: 404 };
check("old audio removed", oldAudio.status === 404);

const teacherDetail2 = await call(`/assignments/${assignmentId}`, { token: teacher.token });
const sheetRow = teacherDetail2.data.submissions.find((s) => s.student_id === student.user.id);
check("teacher sheet shows submission", Boolean(sheetRow?.submission_id));
const submissionId = sheetRow.submission_id;

const gradeBad = await call(`/assignments/${assignmentId}/submissions/${submissionId}/grade`, {
  method: "PATCH",
  token: teacher.token,
  body: { marks: 150 },
});
check("grade invalid marks -> 400", gradeBad.status === 400);

const studentGrade = await call(`/assignments/${assignmentId}/submissions/${submissionId}/grade`, {
  method: "PATCH",
  token: student.token,
  body: { marks: 80 },
});
check("student cannot grade -> 403", studentGrade.status === 403);

const grade = await call(`/assignments/${assignmentId}/submissions/${submissionId}/grade`, {
  method: "PATCH",
  token: teacher.token,
  body: { marks: 88, feedback: "Pronunciation is good; pay attention to madd." },
});
check("teacher grades submission", grade.status === 200);

const gradedView = await call(`/assignments/${assignmentId}`, { token: student.token });
check("student sees marks + feedback", Number(gradedView.data.submission.marks) === 88 && Boolean(gradedView.data.submission.feedback));

const form3 = new FormData();
form3.append("audio", new Blob([Buffer.from("fake-webm-audio-v3")], { type: "audio/webm" }), "tilawat3.webm");
const resubmit = await call(`/assignments/${assignmentId}/submissions`, {
  method: "POST",
  token: student.token,
  form: form3,
});
check("resubmit after grading -> 409", resubmit.status === 409);

// un-enrolled isolation
const otherAssignment = await call("/assignments", {
  method: "POST",
  token: admin.token,
  body: { course_id: otherCourse.data.id, title: "Other Course Assignment" },
});

const blockedAssignDetail = await call(`/assignments/${otherAssignment.data.id}`, { token: student.token });
check("student cannot view un-enrolled assignment -> 403", blockedAssignDetail.status === 403);

const blockedSubmit = await call(`/assignments/${otherAssignment.data.id}/submissions`, {
  method: "POST",
  token: student.token,
  form: (() => {
    const f = new FormData();
    f.append("text_answer", "hello");
    return f;
  })(),
});
check("student cannot submit to un-enrolled assignment -> 403", blockedSubmit.status === 403);

// no file + no text
const emptySubmit = await call(`/assignments/${assignmentId}/submissions`, {
  method: "POST",
  token: student.token,
  form: new FormData(),
});
check("empty submission -> 400", emptySubmit.status === 400);

/* ---------------- EXAMS & RESULTS ---------------- */

const exam = await call("/exams", {
  method: "POST",
  token: teacher.token,
  body: {
    course_id: course.id,
    title: "Smoke Exam 1",
    exam_date: "2026-12-20",
    total_marks: 50,
    type: "tilawat",
  },
});
check("teacher creates exam", exam.status === 201, JSON.stringify(exam.data));
const examId = exam.data.id;

const studentExamCreate = await call("/exams", {
  method: "POST",
  token: student.token,
  body: { course_id: course.id, title: "Student Exam" },
});
check("student cannot create exam -> 403", studentExamCreate.status === 403);

const shortExam = await call("/exams", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "ab" },
});
check("exam short title -> 400", shortExam.status === 400);

const badTotal = await call("/exams", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "Bad Total Exam", total_marks: 0 },
});
check("exam invalid total marks -> 400", badTotal.status === 400);

const badExamDate = await call("/exams", {
  method: "POST",
  token: teacher.token,
  body: { course_id: course.id, title: "Bad Date Exam", exam_date: "20-12-2026" },
});
check("exam invalid date -> 400", badExamDate.status === 400);

const studentExamList = await call("/exams", { token: student.token });
const listedExam = studentExamList.data.exams.find((x) => x.id === examId);
check("student sees exam", Boolean(listedExam));
check("student exam result empty", listedExam?.marks === null);

const studentExamDetail = await call(`/exams/${examId}`, { token: student.token });
check("student exam detail", studentExamDetail.status === 200 && studentExamDetail.data.result === null);
check("student detail hides result sheet", studentExamDetail.data.results === null);

const teacherExamDetail = await call(`/exams/${examId}`, { token: teacher.token });
check("teacher sees result sheet", teacherExamDetail.status === 200 && teacherExamDetail.data.results.length >= 1);
check("exam defaults type tilawat", teacherExamDetail.data.exam.type === "tilawat");

const studentExamGrade = await call(`/exams/${examId}/results/${student.user.id}`, {
  method: "PATCH",
  token: student.token,
  body: { marks: 40 },
});
check("student cannot save result -> 403", studentExamGrade.status === 403);

const overMarks = await call(`/exams/${examId}/results/${student.user.id}`, {
  method: "PATCH",
  token: teacher.token,
  body: { marks: 51 },
});
check("exam marks above total -> 400", overMarks.status === 400);

const saveResult = await call(`/exams/${examId}/results/${student.user.id}`, {
  method: "PATCH",
  token: teacher.token,
  body: { marks: 45, remarks: "Recitation was excellent." },
});
check("teacher saves result", saveResult.status === 200, JSON.stringify(saveResult.data));
check("auto grade A+ at 90%", saveResult.data.grade === "A+");

const resultView = await call(`/exams/${examId}`, { token: student.token });
check("student sees marks + grade", Number(resultView.data.result.marks) === 45 && resultView.data.result.grade === "A+");
check("student sees remarks", resultView.data.result.remarks === "Recitation was excellent.");

const updateResult = await call(`/exams/${examId}/results/${student.user.id}`, {
  method: "PATCH",
  token: teacher.token,
  body: { marks: 25, grade: "B+" },
});
check("teacher updates result", updateResult.status === 200 && updateResult.data.grade === "B+");

const updatedView = await call(`/exams/${examId}`, { token: student.token });
check("updated marks visible", Number(updatedView.data.result.marks) === 25);

const examEdit = await call(`/exams/${examId}`, {
  method: "PUT",
  token: teacher.token,
  body: { title: "Smoke Exam 1 (edited)", total_marks: 100 },
});
check("teacher edits exam", examEdit.status === 200);
const editedExam = await call(`/exams/${examId}`, { token: teacher.token });
check("exam edit persisted", editedExam.data.exam.title === "Smoke Exam 1 (edited)" && editedExam.data.exam.total_marks === 100);

// un-enrolled isolation
const otherExam = await call("/exams", {
  method: "POST",
  token: admin.token,
  body: { course_id: otherCourse.data.id, title: "Other Course Exam" },
});
const studentExamList2 = await call("/exams", { token: student.token });
check("student does not see un-enrolled exam", !studentExamList2.data.exams.some((x) => x.id === otherExam.data.id));
const blockedExam = await call(`/exams/${otherExam.data.id}`, { token: student.token });
check("student cannot view un-enrolled exam -> 403", blockedExam.status === 403);

const notEnrolledResult = await call(`/exams/${otherExam.data.id}/results/${student.user.id}`, {
  method: "PATCH",
  token: admin.token,
  body: { marks: 10 },
});
check("result for non-enrolled student -> 400", notEnrolledResult.status === 400);

await call(`/exams/${otherExam.data.id}`, { method: "DELETE", token: admin.token });

// cleanup
await call(`/exams/${examId}`, { method: "DELETE", token: teacher.token });
const examGone = await call(`/exams/${examId}`, { token: teacher.token });
check("deleted exam -> 404", examGone.status === 404);

await call(`/assignments/${assignmentId}`, { method: "DELETE", token: teacher.token });const assignmentGone = await call(`/assignments/${assignmentId}`, { token: teacher.token });
check("deleted assignment -> 404", assignmentGone.status === 404);
const audioGone = await fetch(`${BASE}/uploads/${sub2.file_path}`);
check("assignment delete removes audio file", audioGone.status === 404);

await call(`/assignments/${otherAssignment.data.id}`, { method: "DELETE", token: admin.token });
await call(`/courses/${otherCourse.data.id}`, { method: "DELETE", token: admin.token });

await call(`/quizzes/${quizId}`, { method: "DELETE", token: teacher.token });
const quizGone = await call(`/quizzes/${quizId}`, { token: teacher.token });
check("deleted quiz -> 404", quizGone.status === 404);

console.log(report.join("\n"));
