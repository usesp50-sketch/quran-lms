# Requirements Checklist

Last verified: 13 December 2026
Live app: **https://quran-lms-live.vercel.app**

Legend: `[x]` complete and verified, `[~]` works but has a known limitation, `[ ]` not started.

## 1. Product and interface

- [x] All user-facing UI, API errors and documentation are in English.
- [x] No emojis. Editorial academic style: paper background, forest green and antique gold, serif display headings, flat hairline cards, small radii.
- [x] Works on desktop and mobile browsers; bottom navigation on small screens.
- [x] Teacher, student, admin and pending-user flows are separate and role-scoped.
- [x] Public HTTPS app deployed on Vercel at the live URL above.

## 2. Classes

- [x] Every class is exactly 30 minutes. The API rejects any other base duration.
- [x] Teacher assigns each student a fixed daily time (recurring class assignment).
- [x] Daily class occurrences are generated from the fixed UTC time-of-day; history is kept when an assignment is stopped.
- [x] The class rings on both sides at the start time (in-app alarm and full-screen call prompt).
- [x] A reminder message is posted in the teacher-student direct chat when the class is generated.
- [x] Manual "start class" was removed. The teacher opens the room; the class stays Pending until it is ended.
- [x] Ending the class marks it Completed. Students cannot end or reopen a class.
- [x] Missed daily classes are shown as Missed in history without breaking the schedule.
- [x] Daily streak counts only days with a completed class. No rewards or points.
- [x] Student reschedule requests, teacher accept/decline, default 4-hour cutoff.
- [x] Teacher-only Extend: prompt shortly before the end, then +5 / +10 / +15 minutes.
- [x] Extra time is stored in `duration_min`; the class page shows base time plus extra time.
- [x] Automatic recording starts with the class when the teacher joins from the ring, and is saved before the meeting closes on End.
- [x] If the browser blocks screen capture, the recorder card offers a one-click fallback and never blocks the class.
- [x] Teacher attendance: present / absent / late, with a compact attendance sheet.
- [x] Admin can silently join and watch any class without notifying the teacher or student.

## 3. Messages

- [x] App-style Messages surface: full height between top bar and bottom navigation, no card inside a page.
- [x] Teacher has both **New chat** and **New group** actions.
- [x] Only teachers create groups; the creating teacher is group admin.
- [x] Students cannot create groups and cannot direct-message other students.
- [x] A teacher can direct-message their own students.
- [x] Admins have no view of private chats or groups.
- [x] In-app links are allowed in messages; unsafe protocols are rejected.
- [x] Unread counts, read state, group members, rename/add/remove and delete.
- [x] Class reminder messages appear in the relevant teacher-student direct chat.

## 4. Quran recitation

- [x] Teacher attaches a text-based Quran PDF page to a class.
- [x] The page is rendered to an image and text line boxes are stored for highlighting.
- [x] Student speech is transcribed in the browser (Chrome/Edge speech recognition).
- [x] The heard line is highlighted green, the expected line is marked, and a wrong line turns red.
- [x] Teacher sees the same page live with a wrong-line alert and the recent alert list.
- [x] Admin can watch the recitation state silently.
- [x] Highlighting is line-level: the tracked line box turns green when it matches the expected line, and red when the student reads a different line. Individual words inside the line are not highlighted separately.
- [~] Scanned/image-only PDFs cannot be line-highlighted because they have no text layer. These now use the Class PDF viewer instead; the recitation dialog explains this.

## 5. Lesson materials

- [x] Teachers and admins can attach files to any lesson: PDF notes, images and videos.
- [x] PDF limit 50 MB, image limit 10 MB, video limit 1 GB; other file types are rejected.
- [x] Enrolled students see and open the lesson files; students cannot upload or delete them.
- [x] Teachers can remove a lesson file; the stored copy is deleted as well.
- [x] Files are removed automatically when the lesson or course is deleted.
- [x] Works with both the hosted Vercel Blob driver and local disk storage.

## 6. Class teaching PDF

- [x] Teacher uploads a PDF to a class: Quran page, lesson book, worksheet or any teaching PDF up to 50 MB.
- [x] Upload works with the hosted Vercel Blob driver and with the local disk driver.
- [x] Teacher opens the PDF full screen, with previous/next page and page number controls.
- [x] Teacher's current page is shared with the class; students see "Teacher is on page N" and open the same page.
- [x] Students already viewing the PDF follow the teacher's page automatically.
- [x] Students cannot upload, replace or delete a class PDF and cannot change the shared page.
- [x] Teacher can remove a class PDF; the stored file is deleted as well.
- [x] Class PDF is separate from the recitation page check, so a scanned book still displays normally.
- [~] Uploaded PDFs are stored in Vercel Blob as unguessable public URLs (the list itself is login and class scoped). A private blob store can replace this later if required.

## 7. PDF homework and marking

- [x] Teacher marks the class PDF in the viewer: gold highlighter and green pen, with Undo and Clear.
- [x] Marks are stored per PDF page in normalised coordinates, so they line up on desktop and mobile.
- [x] Teacher presses **Assign as homework** from the marked page, chooses students, pages, instructions and an optional due date.
- [x] Students open the same PDF with the teacher's marks visible, then press **Mark as done** to submit.
- [x] Teacher sees submitted work, records marks out of 100 and writes feedback; students see the review.
- [x] Homework list and detail pages work for teacher, student and admin; only the class teacher or admin can grade or delete.
- [x] Existing Tilawat (audio recitation) homework remains separate and unchanged.

## 8. Class safety and abusive words

- [x] Admin manages the blocked word and phrase list; teachers and students cannot read or change it.
- [x] Matching ignores capitalisation, accents, Arabic diacritics and punctuation, and works for English, Urdu and Arabic.
- [x] The safety monitor is invisible: students and teachers see no card or setting. It starts by itself when the class becomes live and stops when the class ends.
- [x] The server only accepts monitored speech while the class status is live, so nothing is checked or stored before or after the class.
- [x] Recitation transcripts are checked by the same list as a second path while the class is live.
- [x] A match saves an alert with class, student, teacher, word, sentence excerpt, language and time, and ignores repeats of the same word within two minutes.
- [x] Admin sees alerts on the Class safety page and an unread badge in the top bar and navigation, refreshed every 20 seconds.
- [x] Admin can mark one alert or all alerts as read. Full class transcripts are not stored by this feature.

## 9. Fees and payments

- [x] Fees/payment screens removed from the interface.
- [x] Fees/payment API routes removed; requests return 404.
- [x] Existing payment data is hidden in the database, not deleted.

## 10. Security and access

- [x] JWT authentication on API routes; role checks on every management action.
- [x] Students only see their own enrolled courses, classes, recordings and correct class student.
- [x] Teachers only manage their own courses, classes, students and groups.
- [x] Admin-only user approval and management.
- [x] Class and recitation access re-checked on the server, not only hidden in the UI.
- [x] Direct chat restricted to teacher-student pairs; admin has no chat access.
- [x] File and link inputs validated; image/audio/video MIME and size limits enforced.
- [x] HTTPS on the hosted app; camera/microphone permissions limited to the app and Jitsi origins.
- [~] Production hardening still depends on a client-owned VPS, self-hosted Jitsi and rotating secrets.

## 11. Hosting and delivery

- [x] Permanent public HTTPS link: **https://quran-lms-live.vercel.app**
- [x] Health, config, login and new build verified after deployment.
- [x] Database, JWT, Blob, Jitsi and admin environment variables configured on Vercel.
- [x] Source pushed to GitHub (`usesp50-sketch/quran-lms`).
- [ ] Client-owned VPS and domain.
- [ ] Self-hosted Jitsi on `meet.<domain>` (currently public `meet.element.io` fallback).
- [ ] Native Windows EXE (Electron) build and signing.
- [ ] Native macOS DMG build and notarization (needs macOS/Apple account).
- [ ] Android APK build and signing.
- [ ] iPhone/iOS build (deferred as agreed).
- [x] Nothing is published to app stores; native files will be delivered manually when that phase starts.

## Verification snapshot

- Build: `vite build` passes (about 522 kB JS, 66 kB CSS, PDF worker split out).
- Tests: phase1 14/14, chat 19/19, recitation 13/13, class PDF 11/11, lesson files 10/10, PDF homework 20/20, class safety 20/20, smoke core 20, smoke p1 24, p2 36, p3 31, p4 94, recordings 37.
- Browser checks: admin adds and removes a safety word; teacher opens a class PDF, turns on marking, and assigns it as homework; student opens the same PDF with page controls and submits; the student class room shows the class tabs and no safety controls.
- Browser checks also confirm that speech outside a live class is ignored and that starting the class enables checks.
- Live checks: `/api/health` returns `{"ok":true,"db":"connected"}`, Jitsi `meet.element.io`, upload driver `vercel-blob`.
- Live browser checks: teacher uploads a PDF to Vercel Blob, opens it, shares the page; student sees the shared page and follows page changes.
- Live lesson check: teacher uploads a lesson PDF to Vercel Blob, the enrolled student opens it, and the teacher removes it.
- Live homework check: teacher uploads a class PDF to Vercel Blob, draws a highlight, assigns it, the student opens the same marked page, and both records are deleted afterwards.
- Live safety check: admin adds and removes a word from the Class safety page; teacher and student requests to the word list return 403.

## Known gaps

1. Self-hosted Jitsi is not deployed yet; the app currently uses the public `meet.element.io` fallback. This is the main item before calling the platform production-ready.
2. Native desktop and Android shells exist in the repository but builds and signing are the last phase, after the client approves the web app.
3. Class PDFs and recordings use Vercel Blob public URLs. Access is controlled by the app, but a private store or signed URLs would be stronger for a paid production deployment.
4. Browser speech recognition needs Chrome or Edge and an internet connection; native shells may need a dedicated speech-to-text service.
