# Live demo

- URL: **https://quran-lms-live.vercel.app**
- Health: `GET https://quran-lms-live.vercel.app/api/health`
- Config: `GET https://quran-lms-live.vercel.app/api/config`
- Jitsi domain: `meet.element.io` (public fallback)
- Media driver: `vercel-blob`

## Demo accounts

The database was seeded with the standard demo accounts:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@quran.test` | `admin123` |
| Teacher | `teacher@quran.test` | `teacher123` |
| Student | `student@quran.test` | `student123` |
| Pending student | `pending@quran.test` | `pending123` |

The production admin account is the configured `ADMIN_EMAIL` and is not published here.

## Demo data

- Courses: `Nazira Quran (Demo)`, `Hifz (Demo)`, `Tajweed (Demo)`
- Daily assignments: 5 for `teacher@quran.test`, 2 for `student@quran.test`
- Classes: 19 teacher occurrences, 13 student occurrences (pending, completed, missed)
- Messages: one direct chat and one group chat are pre-created
- Recordings: empty until a teacher/admin uploads or records one

## HTTPS

The Vercel URL is HTTPS, so browsers allow camera, microphone, and screen capture for live classes and recording. `meet.jit.si` no longer allows embedded meetings, so the respected fallback is `meet.element.io`; public servers that set a `frame-ancestors` CSP (for example `meet.ffmuc.net`) cannot be embedded.
