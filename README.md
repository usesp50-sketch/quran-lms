# Quran Academy LMS

A production-ready online Quran academy platform: live Jitsi classes with automatic MP4 recording, teacher-assigned daily class slots that ring and remind both sides, reschedule requests and extensions, teacher-led chat groups, live recitation with line highlighting, quizzes and exams, tilawat audio submissions, and enrollment approval.

Live HTTPS demo: **https://quran-lms-live.vercel.app**

## Stack

- **Client:** React 18 + Vite + React Router
- **Server:** Node.js + Express + JWT auth (also runs as a Vercel serverless function)
- **Database:** MySQL-compatible (TiDB Cloud Serverless on Vercel; local MySQL/XAMPP for development)
- **Media storage:** Vercel Blob direct uploads on Vercel; local disk + ffmpeg on VPS/local
- **Live classes:** Jitsi External API. `meet.jit.si` has disabled embedded meetings, so the safe public fallback is `meet.element.io`; a self-hosted `meet.<domain>` is the production target.
- **Cost:** Free tiers only on Vercel path (Vercel Hobby + TiDB Cloud Starter + Vercel Blob). No paid SDKs or APIs.

## Deploy to Vercel (recommended for a shareable demo)

Full step-by-step guide: **[`VERCEL.md`](VERCEL.md)**.

1. Push this folder to a GitHub repository.
2. Import the repo in Vercel (framework: Vite, root directory: repository root).
3. Add these environment variables in Vercel:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `mysql://user:password@host:4000/dbname?ssl=1` (TiDB Cloud) |
   | `JWT_SECRET` | Long random string (`openssl rand -hex 32`) |
   | `UPLOAD_DRIVER` | `vercel-blob` |
   | `BLOB_READ_WRITE_TOKEN` | Created by `vercel blob store connect --add-rw-token` |
   | `BLOB_STORE_ID` | Added automatically by Vercel |
   | `BLOB_WEBHOOK_PUBLIC_KEY` | Added automatically by Vercel |
   | `JITSI_DOMAIN` | `meet.element.io` (public fallback) or your self-hosted domain |
   | `NODE_ENV` | `production` |
   | `CLIENT_ORIGIN` | Your Vercel domain (optional) |
   | `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First admin credentials (8+ char password) |

4. Run the database setup once from your machine:

   ```bash
   cd server
   DATABASE_URL="..." NODE_ENV=production npm run setup
   ```

5. Deploy. One URL serves both the React app and the `/api` endpoints.

**Why direct Blob uploads?** Vercel functions have a request body limit and a read-only filesystem, so large recordings cannot pass through the function. The browser uploads media directly to Vercel Blob with a short-lived client token from `POST /api/uploads/sign`; the API function only stores the metadata.

## Local / VPS setup

1. Start MySQL (XAMPP control panel or a local MySQL server).
2. Install and initialise the server:

   ```bash
   cd server
   npm install
   copy .env.local.example .env
   npm run setup
   ```

3. Install the client:

   ```bash
   cd ../client
   npm install
   ```

4. Run both (separate terminals), or use the single-server production mode:

   ```bash
   cd server && npm run dev      # API on http://localhost:5000
   cd client && npm run dev      # App on http://localhost:5173
   ```

   Single origin: build the client (`cd client && npm run build`) and start the API with `SERVE_CLIENT=1`. The Express server then serves both the app and API on port 5000.

## Demo accounts (local development only)

| Role | Email | Password |
|---|---|---|
| Admin | admin@quran.test | admin123 |
| Teacher | teacher@quran.test | teacher123 |
| Student | student@quran.test | student123 |
| Pending (approval demo) | pending@quran.test | pending123 |

Demo class: `http://localhost:5000/classes/43` (in single-server mode).

## API

### Auth & approval

- `POST /api/auth/register` — registration (status = pending)
- `POST /api/auth/login` — JWT
- `GET /api/auth/me`
- `GET /api/dashboard` — role-based stats
- `GET /api/admin/users?status=pending`
- `PATCH /api/admin/users/:id/status`
- `GET /api/health`
- `GET /api/config` — Jitsi domain + active upload driver

### Courses, lessons, enrollment

- `GET /api/courses` — role-scoped list
- `GET /api/courses/:id` — detail; lessons visible to owner teacher/admin/enrolled student only
- `POST /api/courses` — admin + teacher
- `PUT /api/courses/:id`, `DELETE /api/courses/:id` — admin or course teacher
- `GET /api/courses/teachers` — admin only
- `POST /api/courses/:id/lessons`, `PUT /api/lessons/:id`, `DELETE /api/lessons/:id`
- `GET /api/lessons/:id/files` — PDF notes, images and videos attached to a lesson
- `POST /api/lessons/:id/files` — course teacher/admin uploads a PDF (50 MB), image (10 MB) or video (1 GB); removed automatically with the lesson
- `DELETE /api/lessons/:id/files/:fileId` — remove the file and its stored copy
- `GET /api/enrollments?status=` — role-scoped
- `POST /api/enrollments` — student request (pending)
- `PATCH /api/enrollments/:id/status` — admin or course teacher approves/rejects
- `DELETE /api/enrollments/:id`

### Daily class assignments

- `GET /api/class-assignments` — role-scoped fixed daily slots (teachers see their own, students their own, admins all)
- `POST /api/class-assignments` — teacher assigns one student, one owned course, and a fixed daily time. The pair is unique; assigning a previously stopped slot restarts it.
- `PUT /api/class-assignments/:id` — teacher edits the title or time. Future rooms move to the new time; a room that already started keeps its attendance and recording.
- `DELETE /api/class-assignments/:id` — stops the slot. Future rooms are removed, past classes and recordings are kept.

The server stores the time-of-day in UTC and materialises today's and tomorrow's `classes` row on every scheduler tick (startup + once a minute). The slot stays fixed every day until the teacher edits or stops it. No manual "start class" step exists.

### Live classes & attendance

- `GET /api/classes` — role-scoped, includes attendance for students
- `POST /api/classes` — legacy one-off batch/admin schedule hook (Jitsi room auto-generated); the teacher UI uses daily assignments instead
- `GET /api/classes/:id` — detail + `canJoin` + join window
- `PUT /api/classes/:id`, `DELETE /api/classes/:id`
- `PATCH /api/classes/:id/status` — `scheduled` / `live` / `ended` / `cancelled`, manager only
- `POST /api/classes/:id/join` — student join (30 min before start to 30 min after end)
- `GET /api/classes/:id/attendance` — manager only
- `PATCH /api/classes/:id/attendance/:studentId` — present / absent / late / left_early

Class room behaviour:

- Jitsi is embedded with the **external API** (not a plain iframe) — the class automatically becomes `live` when the teacher joins.
- **Camera/mic:** both the production Express server and Vite dev server send `Permissions-Policy` allowing `camera`, `microphone`, and `display-capture` for the Jitsi origin. The **Test mic & camera** button diagnoses device issues.
- **Fixed 30-minute classes:** every class is exactly 30 minutes. The API rejects any other `duration_min`, and only `/extend` may add time.
- **Automatic room:** the assigned slot creates the class room itself. It stays `scheduled` (pending) until the teacher opens it; missing a class never marks it completed, and overdue rooms move to history as **Missed**.
- **Reminder + ring:** about 20 minutes before the class, one system message with a **Join class** link appears in the teacher–student direct chat. At the start time, the in-app ring and browser notification fire for both teacher and student.
- **Automatic recording attempt:** when the teacher opens the room, the recorder tries to start immediately using the click that opened the page. Browsers still ask for screen share and microphone; if that is blocked, the recorder card offers **Share screen & record**, **Audio only**, or **Record in a new tab** without blocking the class.
- **Extend:** 30 seconds before the end, the teacher sees an End / Extend popup. Extending adds 5, 10, or 15 minutes and records the extra time in `duration_min`. Students cannot extend.
- **Reschedule:** a student can request a new time until the configurable cutoff (default 4 hours before start); the teacher accepts or declines. The teacher can also reschedule directly.
- **End class** saves the recording first, then closes the meeting and shows a branded ended panel instead of Jitsi's "left meeting" ads screen.
- When a teacher ends a class, students' pages update automatically within ~20 seconds.
- **Admin silent watch:** admins can open any class or recitation without notifying the teacher or students.

> Jitsi note: `meet.jit.si` now redirects rooms to a members-only sign-in and disables the embedded API, so it cannot run inside the LMS. The server falls back to `meet.element.io`, which still allows embedding. Public servers that set a `frame-ancestors` CSP (for example `meet.ffmuc.net`) cannot be embedded. Self-hosting `meet.<domain>` is the production path (`deploy/jitsi/`).


### Recordings

- `GET /api/recordings` — role-scoped, filters `?course_id=`, `?class_id=`, `?lesson_id=`
- `GET /api/recordings/:id` — detail + `canManage`
- `POST /api/recordings` — add a YouTube link (watch / youtu.be / shorts / embed / live)
- `POST /api/recordings/upload` — video/audio upload (multipart `video` locally; direct Blob upload on Vercel)
- `GET /api/recordings/:id/download?token=<jwt>` — video download with a clean filename
- `PUT /api/recordings/:id`, `DELETE /api/recordings/:id`
- Response fields: `source` (`youtube` | `upload`), `file_url`, `file_ext`, `mime_type`, `file_size`, `is_audio`, `watch_url`

On Vercel, the recorder requests MP4 first and falls back to WebM; Vercel Blob preserves the uploaded format and serves it with `?download=1`. On local/VPS, Chrome/Edge record `video/mp4` directly; older browsers produce WebM that ffmpeg converts to MP4 (`TRANSCODE_MP4=0` disables conversion). If conversion fails, the original file is kept so no recording is lost.

**Class recording:** the recording starts automatically when the teacher opens a daily class room (the browser still asks for screen share and microphone) and stops automatically when the teacher ends the class. If automatic start is blocked, the recorder card has one-click fallbacks. Screen/tab + tab audio + mic are captured, the file uploads, and an MP4 appears on the Recordings page with a Download button. The current tab is included in the picker (`selfBrowserSurface: "include"`); tick **Share system audio** to capture students' voices.


### Quizzes, exams, tilawat

Quizzes (MCQ, auto-graded):

- `GET /api/quizzes`, `GET /api/quizzes/:id`
- `POST /api/quizzes`, `PUT /api/quizzes/:id`, `DELETE /api/quizzes/:id`
- `POST /api/quizzes/:id/questions`, `PUT /api/quizzes/:id/questions/:qid`, `DELETE /api/quizzes/:id/questions/:qid`
- `POST /api/quizzes/:id/attempt` — auto-grade (percentage, pass/fail, per-question result), one attempt per student
- `GET /api/quizzes/:id/attempts` — manager report

Tilawat assignments:

- `GET /api/assignments`, `GET /api/assignments/:id`
- `POST /api/assignments`, `PUT /api/assignments/:id`, `DELETE /api/assignments/:id`
- `POST /api/assignments/:id/submissions` — audio (max 25 MB) or text answer; replaceable before grading
- `PATCH /api/assignments/:id/submissions/:sid/grade` — marks (0-100) + feedback

Exams (manual results):

- `GET /api/exams`, `GET /api/exams/:id`
- `POST /api/exams`, `PUT /api/exams/:id`, `DELETE /api/exams/:id`
- `PATCH /api/exams/:id/results/:studentId` — marks + optional grade + remarks; grade auto-assigned when blank (A+ / A / B / C / D / F)

### Chat and groups

- `GET /api/chat/groups` — groups the user belongs to
- `POST /api/chat/groups` — teacher only; the creating teacher is group admin
- `POST /api/chat/groups/:id/members` — group admin adds their own students
- `GET /api/chat/groups/:id/messages`, `POST /api/chat/groups/:id/messages`
- Teacher can direct-message any student enrolled in their courses; students cannot DM other students and cannot create groups
- Admins have no chat or group visibility by design

### Recitation

- `GET /api/recitation/pages`, `GET /api/recitation/pages/:pageNo` — page image plus normalized line boxes
- `GET /api/recitation/classes/:classId/live`, `POST /api/recitation/classes/:classId/live` — shared live state for the teacher and student
- The browser transcribes Arabic with `SpeechRecognition` (Chrome/Edge), matches the heard words to the expected line, and highlights the current Quran page line
- Wrong-line detection raises a visible alert only; it never stops the student
- Admins can watch the live state silently

### Class teaching PDF

- `GET /api/materials/classes/:classId` — PDFs attached to a class
- `POST /api/materials/classes/:classId` — class teacher/admin uploads a PDF (50 MB limit); local driver uses multipart, hosted uses Vercel Blob
- `GET|POST /api/materials/classes/:classId/live` — shared page state; the teacher changes it, students follow
- `DELETE /api/materials/:id` — remove the PDF and its stored file
- `GET /api/materials/:id/marks` — teacher's highlights and pen notes for every marked page
- `PUT /api/materials/:id/marks` — class teacher/admin saves the marks for one page
- Students can open class PDFs but cannot upload, delete, change the shared page, or change the marks
- Scanned PDFs work here; the recitation checker needs a text layer for line highlighting

### PDF homework

- `GET /api/homework` — role-scoped: own homework for a student, assigned homework for a teacher, all for an admin
- `POST /api/homework` — class teacher/admin assigns a class PDF, selected pages, instructions, optional due date and selected students (default: the whole class)
- `GET /api/homework/:id` — detail plus the student submission or, for the teacher, every student row
- `POST /api/homework/:id/submit` — student marks the homework as done
- `PATCH /api/homework/:id/students/:studentId` — teacher records marks (0–100) and feedback
- `DELETE /api/homework/:id` — class teacher/admin deletes the homework and its student rows
- Marks drawn on the class PDF stay on the page, so the student opens the same marked page and sees the teacher's highlights and notes

### Class safety

- `GET|POST /api/safety/words`, `DELETE /api/safety/words/:id` — admin-only blocked word and phrase list
- `POST /api/safety/classes/:classId/transcript` — the student's browser sends short speech chunks automatically while the class is live; matching is whole-word, case/accent/diacritic-insensitive. Requests are ignored unless the class status is `live`
- `GET /api/safety/alerts?status=`, `GET /api/safety/summary` — admin-only alert feed and unread count
- `PATCH /api/safety/alerts/:id`, `POST /api/safety/alerts/read-all` — mark alerts as read
- A match stores class, student, teacher, word, sentence excerpt, language and time; the same word is not repeated within two minutes, and full transcripts are not stored
- Recitation transcripts are also checked against the same list

## Tests

Start the API with the local upload driver for the upload checks (the production
`vercel-blob` driver uploads directly from the browser, so those scripts need a
local-driver instance):

```bash
cd server
set PORT=5058
set UPLOAD_DRIVER=local
node src/index.js

set SMOKE_BASE=http://localhost:5058/api
node scripts/smoke.mjs              # auth/roles (20 checks)
node scripts/smoke-p1.mjs           # courses/lessons/enrollment (24 checks)
node scripts/smoke-p2.mjs           # classes/attendance/status/extend (36 checks)
node scripts/smoke-p3.mjs           # recordings YouTube (31 checks)
node scripts/smoke-recordings.mjs   # hosted recording upload (36 checks)
node scripts/smoke-p4.mjs           # quizzes/tilawat/exams (94 checks)
```

Root-level feature checks (chat, recitation, phase 1):

```bash
set BASE=http://localhost:5058/api
node scripts/test-phase1.mjs        # 14 checks
node scripts/test-chat.mjs          # 19 checks
node scripts/test-recitation.mjs    # 13 checks
node scripts/test-materials.mjs     # 11 checks (class PDF upload + shared page)
node scripts/test-lesson-files.mjs  # 10 checks (lesson PDF/image/video attachments)
node scripts/test-homework.mjs      # 20 checks (PDF marks, homework assign/submit/grade)
node scripts/test-safety.mjs         # 20 checks (blocked words, live-class alerts, admin feed)
```

`test-safety.mjs` removes the alerts it created at the end, so the live admin
screen stays clean.

All scripts run against demo data and clean up their own test records.

## Project phases

- P0 foundation — auth, roles, approval, dashboard ✅
- P1 courses, lessons, enrollment approval ✅
- P2 daily class assignments (fixed slot, automatic room, ring + chat reminder), Jitsi live classes, reschedule, extend + attendance ✅
- P3 recordings (YouTube unlisted + automatic in-class recording) ✅
- P4 quizzes (auto-grade), exams/results, tilawat audio submissions ✅
- P5 teacher-led chat groups and live recitation ✅
- P5.1 class teaching PDF upload + shared page viewer ✅
- P5.2 lesson attachments (PDF notes, images, video) ✅
- P5.3 PDF marking + PDF homework (assign marked page, submit, grade) ✅
- P5.4 class safety (admin word list, transcript alerts, unread notifications) ✅
- P6 VPS deployment (Nginx + HTTPS + systemd + self-hosted Jitsi) ✅
- P7 Vercel serverless deployment (TiDB Cloud + Vercel Blob) ✅
- Native desktop/Android shells — built, deferred until the web app is signed off

## Deployment guides

- [`REQUIREMENTS_CHECKLIST.md`](REQUIREMENTS_CHECKLIST.md) — requirement-by-requirement status
- [`VERCEL.md`](VERCEL.md) — one-URL Vercel demo/production deploy (recommended)
- [`deploy/README.md`](deploy/README.md) — VPS with Nginx, HTTPS, systemd, backups
- [`deploy/jitsi/README.md`](deploy/jitsi/README.md) — self-hosted Jitsi
