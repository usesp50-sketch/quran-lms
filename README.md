# Quran Academy LMS

A production-ready online Quran academy platform: live Jitsi classes, MP4 class recordings, quizzes and exams, tilawat audio submissions, enrollment approval, and manual fee records.

Live HTTPS demo: **https://quran-lms-chi.vercel.app**

## Stack

- **Client:** React 18 + Vite + React Router
- **Server:** Node.js + Express + JWT auth (also runs as a Vercel serverless function)
- **Database:** MySQL-compatible (TiDB Cloud Serverless on Vercel; local MySQL/XAMPP for development)
- **Media storage:** Vercel Blob direct uploads on Vercel; local disk + ffmpeg on VPS/local
- **Live classes:** Jitsi External API. Default `meet.jit.si` (free public server, 95-minute limit, iframe embedding allowed). Self-hosted `meet.<domain>` recommended for production.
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
   | `JITSI_DOMAIN` | `meet.jit.si` or your self-hosted domain |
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
- `GET /api/enrollments?status=` — role-scoped
- `POST /api/enrollments` — student request (pending)
- `PATCH /api/enrollments/:id/status` — admin or course teacher approves/rejects
- `DELETE /api/enrollments/:id`

### Live classes & attendance

- `GET /api/classes` — role-scoped, includes attendance for students
- `POST /api/classes` — schedule (Jitsi room auto-generated)
- `GET /api/classes/:id` — detail + `canJoin` + join window
- `PUT /api/classes/:id`, `DELETE /api/classes/:id`
- `PATCH /api/classes/:id/status` — `scheduled` / `live` / `ended` / `cancelled`, manager only
- `POST /api/classes/:id/join` — student join (30 min before start to 30 min after end)
- `GET /api/classes/:id/attendance` — manager only
- `PATCH /api/classes/:id/attendance/:studentId` — present / absent / late / left_early

Class room behaviour:

- Jitsi is embedded with the **external API** (not a plain iframe) — the class automatically becomes `live` when the teacher joins.
- **Camera/mic:** both the production Express server and Vite dev server send `Permissions-Policy` allowing `camera`, `microphone`, and `display-capture` for the Jitsi origin. The **Test mic & camera** button diagnoses device issues.
- **Record button inside the meeting:** a red ● custom toolbar button next to mic/video (`customToolbarButtons`, `toolbarButtonClicked`). The side panel also offers **Start recording** and **Record audio only**.
- **End class** (teacher/admin) immediately closes the meeting and shows a branded ended panel instead of Jitsi's "left meeting" ads screen, with **Reopen class** and a recordings link.
- **Join again** panel after leaving, instead of Jitsi's ad-heavy screen.
- **Bigger view** makes the meeting full width so the toolbar does not get squeezed on small screens.
- When a teacher ends a class, students' pages update automatically within ~20 seconds.

> Jitsi note: the default `JITSI_DOMAIN=meet.jit.si` allows iframe embedding from any HTTPS origin and limits meetings to 95 minutes. Other free public servers such as `meet.ffmuc.net` block third-party embedding with a `frame-ancestors` CSP, so they will not work inside the LMS. Self-hosting `meet.<domain>` is the recommended production path (`deploy/jitsi/`).

### Recordings

- `GET /api/recordings` — role-scoped, filters `?course_id=`, `?class_id=`, `?lesson_id=`
- `GET /api/recordings/:id` — detail + `canManage`
- `POST /api/recordings` — add a YouTube link (watch / youtu.be / shorts / embed / live)
- `POST /api/recordings/upload` — video/audio upload (multipart `video` locally; direct Blob upload on Vercel)
- `GET /api/recordings/:id/download?token=<jwt>` — video download with a clean filename
- `PUT /api/recordings/:id`, `DELETE /api/recordings/:id`
- Response fields: `source` (`youtube` | `upload`), `file_url`, `file_ext`, `mime_type`, `file_size`, `is_audio`, `watch_url`

On Vercel, the recorder requests MP4 first and falls back to WebM; Vercel Blob preserves the uploaded format and serves it with `?download=1`. On local/VPS, Chrome/Edge record `video/mp4` directly; older browsers produce WebM that ffmpeg converts to MP4 (`TRANSCODE_MP4=0` disables conversion). If conversion fails, the original file is kept so no recording is lost.

**Class recording:** click the red ● button in the Jitsi toolbar or **Start recording** in the side panel (screen/tab + tab audio + mic). Stopping uploads automatically and adds an MP4 to the Recordings page with a Download button. The current tab is included in the picker (`selfBrowserSurface: "include"`); tick **Share tab audio** to capture students' voices. If screen sharing fails, use **Record audio only**.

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

### Fees (manual records)

- `GET /api/fees` — admin: all invoices; student: own. Filters `?student_id=`, `?status=`, `?period=YYYY-MM`; includes billed/collected/outstanding summary. Teachers get 403.
- `GET /api/fees/students` — active students for the invoice form
- `POST /api/fees/invoices` — manual invoice (student + month + amount + due date)
- `GET /api/fees/invoices/:id`, `PUT /api/fees/invoices/:id`, `DELETE /api/fees/invoices/:id`
- `POST /api/fees/invoices/:id/payments` — cash / bank / JazzCash / Easypaisa / other; status auto-updates unpaid → partial → paid
- `DELETE /api/fees/payments/:id` — correction, recalculates status
- `POST /api/fees/generate` — monthly invoices for all active students (idempotent)
- UI: fee summary, invoice form, monthly generation, invoice detail, payment form, printable receipt

## Tests

```bash
cd server
node scripts/smoke.mjs              # auth/roles (20 checks)
node scripts/smoke-p1.mjs           # courses/lessons/enrollment (24 checks)
node scripts/smoke-p2.mjs           # classes/attendance/status (36 checks)
node scripts/smoke-p3.mjs           # recordings YouTube (31 checks)
node scripts/smoke-recordings.mjs   # hosted recording upload (36 checks)
node scripts/smoke-p4.mjs           # quizzes/tilawat/exams (94 checks)
node scripts/smoke-p5.mjs           # fees/invoices/payments (57 checks)
```

Total: **298 checks**. All scripts run against demo data and clean up their own test records.

## Project phases

- P0 foundation — auth, roles, approval, dashboard ✅
- P1 courses, lessons, enrollment approval ✅
- P2 live classes (Jitsi external API, start/end class) + attendance ✅
- P3 recordings (YouTube unlisted) ✅
- P3b hosted video upload + in-class screen recorder ✅
- P4 quizzes (auto-grade), exams/results, tilawat audio submissions ✅
- P5 fees (manual records) ✅
- P6 VPS deployment (Nginx + HTTPS + systemd + self-hosted Jitsi) ✅
- P7 Vercel serverless deployment (TiDB Cloud + Vercel Blob) ✅

## Deployment guides

- [`VERCEL.md`](VERCEL.md) — one-URL Vercel demo/production deploy (recommended)
- [`deploy/README.md`](deploy/README.md) — VPS with Nginx, HTTPS, systemd, backups
- [`deploy/jitsi/README.md`](deploy/jitsi/README.md) — self-hosted Jitsi
