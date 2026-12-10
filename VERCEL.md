# Deploy to Vercel

This guide deploys the whole app — React client + Express API — to a single HTTPS Vercel URL.

Live demo: **https://quran-lms-live.vercel.app**

## Free-tier stack

- **Vercel Hobby** — frontend + serverless API function
- **TiDB Cloud Starter** — MySQL-compatible database
- **Vercel Blob** — direct browser uploads for recordings and tilawat audio

An older Cloudinary driver is still in the code for self-hosted/VPS setups, but the hosted demo uses Vercel Blob.

## Why the app needs a small adaptation on Vercel

Vercel serverless functions have a request body limit and a read-only filesystem, so the local `multer` + `ffmpeg-static` upload path cannot run there. The repository includes a driver layer:

- `UPLOAD_DRIVER=local` (default) — local disk + ffmpeg, used for development/VPS
- `UPLOAD_DRIVER=vercel-blob` — browser uploads directly to Vercel Blob using short-lived client tokens from `POST /api/uploads/sign`
- `UPLOAD_DRIVER=cloudinary` — legacy remote driver (optional; requires Cloudinary credentials)

With Vercel Blob, the API function only stores metadata. The browser uploads video/audio directly to the Blob store, and download links redirect to the public Blob URL with `?download=1`.

## 1. Prerequisites

Create free accounts on:

1. [Vercel](https://vercel.com/signup)
2. [TiDB Cloud](https://tidbcloud.com/) — create a **Serverless Starter** cluster

Vercel Blob is enabled inside the Vercel project, so no separate provider account is needed.

## 2. TiDB Cloud setup

1. Create a Serverless Starter cluster in any region.
2. Open **Connect**, generate a password, and copy the MySQL connection details.
3. The connection string must include TLS:

   ```
   mysql://<user>:<password>@<host>:4000/quran_lms?ssl=1
   ```

   URL-encode special characters in the password (for example `@` → `%40`).
4. Allow connections from Vercel's IPs. For a demo, TiDB's public endpoint can be opened to `0.0.0.0/0`; restrict it later if the project becomes private.

## 3. Vercel Blob setup

The Blob store can be created once from the CLI:

```bash
npx vercel blob store add quran-lms-media
npx vercel blob store connect quran-lms-media --add-rw-token
```

This adds `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID`, and `BLOB_WEBHOOK_PUBLIC_KEY` to the linked Vercel project.

## 4. Prepare the repository

The repository root contains `vercel.json`, `api/index.js`, and a root `package.json`. Keep all three.

`vercel.json` builds the client with `npm run build` and serves `client/dist`. The Express app is exposed through `api/index.js`.

## 5. Import into Vercel

1. Vercel → **Add New… → Project** → import the GitHub repo.
2. Framework Preset: **Vite**.
3. Root Directory: leave as the repository root.
4. Build Command and Output Directory are already set in `vercel.json`.
5. Add the environment variables below before deploying.

### Environment variables

| Variable | Example | Notes |
|---|---|---|
| `DATABASE_URL` | `mysql://user:pass@host:4000/quran_lms?ssl=1` | From TiDB Cloud. `?ssl=1` is required. |
| `JWT_SECRET` | 64 hex chars | Generate with `openssl rand -hex 32`. Must match between deployments. |
| `UPLOAD_DRIVER` | `vercel-blob` | Required for the hosted app. |
| `BLOB_READ_WRITE_TOKEN` | from `vercel blob store connect` | Server-side token used to sign client uploads and delete blobs. |
| `BLOB_STORE_ID` | `store_…` | Added automatically by Vercel. |
| `BLOB_WEBHOOK_PUBLIC_KEY` | public key | Added automatically by Vercel. |
| `JITSI_DOMAIN` | `meet.element.io` | Public fallback until your own `meet.<domain>` exists. |
| `NODE_ENV` | `production` | Required — enables strict JWT secret check. |
| `CLIENT_ORIGIN` | `https://<project>.vercel.app` | Optional; used for CORS. |
| `ADMIN_EMAIL` | `admin@example.com` | Used only by the one-time setup command. |
| `ADMIN_PASSWORD` | `12+ chars` | Used only by the one-time setup command. |

Apply them to **Production** (and Preview/Development if those deployments should work too).

Legacy Cloudinary variables (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) are only needed when `UPLOAD_DRIVER=cloudinary`.

## 6. Initialise the database (one time)

Run this locally with the same `DATABASE_URL`:

```bash
cd server
npm install
DATABASE_URL="mysql://user:pass@host:4000/quran_lms?ssl=1" NODE_ENV=production npm run setup
```

On Windows Command Prompt use `set DATABASE_URL=...` and `set NODE_ENV=production` on separate lines. On PowerShell use `$env:DATABASE_URL="..."`.

This creates all tables, applies migrations, and creates the admin account from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

For a public demo, set `SEED_DEMO=1` for the first run to also create demo courses, a class, and the demo accounts. Remove it afterwards for a private production database.

## 7. Deploy

Click **Deploy** in Vercel, or run:

```bash
npx vercel@latest --prod
```

After the build finishes:

1. Open `https://<project>.vercel.app` — the login page should load.
2. Log in with the configured admin account, or a seeded demo account.
3. Create a course and assign a teacher, then create a class.
4. Join the class and check camera/mic permission prompts (the URL is HTTPS, so browsers allow them).
5. Record a short class clip, stop it, and confirm it appears on the Recordings page with a working Download button.

Verify the API directly:

```
GET https://<project>.vercel.app/api/health   → {"ok":true,"db":"connected"}
GET https://<project>.vercel.app/api/config   → {"jitsi_domain":"meet.element.io","upload_driver":"vercel-blob"}
```

## 8. Notes and limits

- **Uploads:** recordings and tilawat audio go straight from the browser to Vercel Blob. The API function only stores metadata, so large files never hit the function body limit.
- **Download:** `/api/recordings/:id/download` checks enrollment/role, then redirects to the Blob URL with `?download=1`.
- **Video format:** Chrome/Edge record `video/mp4` directly. The recorder requests MP4 first and falls back to WebM; the Blob driver preserves the uploaded format.
- **Jitsi:** `meet.jit.si` now sends rooms to a members-only sign-in and disables the external/iframe API, so the server falls back to `meet.element.io` (embedding allowed). Public servers that set a `frame-ancestors` CSP (for example `meet.ffmuc.net`) cannot be embedded in the LMS. Self-host Jitsi (`deploy/jitsi/`) for an unbranded, unlimited production setup.
- **Database:** TiDB Cloud Starter scales to zero when idle. The first request after inactivity may take a moment to wake the cluster.
- **Function timeout:** 60 seconds is configured. Media transfer happens directly between the browser and Blob storage.
- **Security:** never commit `.env`, blob tokens, or production admin passwords. Rotate `JWT_SECRET` if it is ever exposed.

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| `/api/health` returns `db: error` | Check `DATABASE_URL`, the `?ssl=1` flag, and the TiDB public endpoint allowlist. |
| Login says "Session expired" immediately | `JWT_SECRET` differs between deployments, or it is missing in production. Set the same value everywhere. |
| Upload fails with "Media storage is not configured" | `BLOB_READ_WRITE_TOKEN` is missing, or `UPLOAD_DRIVER` is not `vercel-blob`. |
| Blob upload says the client token expired | The token's `validUntil` must be a JavaScript millisecond timestamp (`Date.now() + 3600000`). |
| Blob upload says content type is not allowed | Send the file's real MIME type; allowed types are video/mp4, video/webm, video/quicktime, video/x-matroska, video/ogg and common audio formats. |
| SPA route shows 404 on refresh | `vercel.json` rewrites must be present; redeploy after adding them. |
| Camera/mic blocked | The site must be HTTPS (Vercel is), and the Jitsi origin must be allowed by `Permissions-Policy` (already configured). |
| Blank page after login | Check the browser console; usually a stale build. Redeploy after `npm run build`. |
