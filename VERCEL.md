# Deploy to Vercel

This guide deploys the whole app — React client + Express API — to a single Vercel URL. All dependencies are free-tier:

- **Vercel Hobby** — frontend + serverless API function
- **TiDB Cloud Starter** — MySQL-compatible database (25 GiB storage free)
- **Cloudinary Free** — direct video/audio uploads and MP4/M4A delivery

## Why the app needs a small adaptation on Vercel

Vercel serverless functions have a 4.5 MB request body limit and a read-only filesystem, so the local `multer` + `ffmpeg-static` upload path cannot run there. This repository already includes the dual-driver layer:

- `UPLOAD_DRIVER=local` (default) — local disk + ffmpeg, used for development/VPS
- `UPLOAD_DRIVER=cloudinary` — browser uploads directly to Cloudinary using short-lived signed parameters from `POST /api/uploads/sign`

Cloudinary also handles MP4/M4A conversion through delivery transformations, so no `ffmpeg` binary is needed on Vercel.

## 1. Prerequisites

Create free accounts on:

1. [Vercel](https://vercel.com/signup)
2. [TiDB Cloud](https://tidbcloud.com/) — create a **Serverless (Starter)** cluster
3. [Cloudinary](https://cloudinary.com/users/register/free) — note the cloud name, API key, and API secret

## 2. TiDB Cloud setup

1. Create a Serverless cluster in any region.
2. Create a database named `quran_lms`.
3. Create a SQL user with a strong password and grant read/write/DDL permissions on that database.
4. In **Connect**, choose the MySQL protocol and copy the connection string. It looks like:

   ```
   mysql://<user>:<password>@<host>:4000/quran_lms?ssl=1
   ```

   URL-encode special characters in the password (for example `@` → `%40`).

## 3. Cloudinary setup

From the Cloudinary dashboard, copy:

- Cloud name
- API key
- API secret

No upload presets are needed — uploads are signed server-side.

## 4. Prepare the repository

```bash
git init
git add .
git commit -m "Quran LMS – production ready"
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

The repository root contains `vercel.json`, `api/index.js`, and a root `package.json`. Keep all three.

## 5. Import into Vercel

1. Vercel → **Add New… → Project** → import your GitHub repo.
2. Framework Preset: **Vite**.
3. Root Directory: leave as the repository root.
4. Build Command and Output Directory are already set in `vercel.json` (`npm run build` → `client/dist`).
5. Add the environment variables below before deploying.

### Environment variables

| Variable | Example | Notes |
|---|---|---|
| `DATABASE_URL` | `mysql://user:pass@host:4000/quran_lms?ssl=1` | From TiDB Cloud. `?ssl=1` is required. |
| `JWT_SECRET` | `8f3c…` (64 hex chars) | Generate with `openssl rand -hex 32` |
| `CLOUDINARY_CLOUD_NAME` | `my-cloud` | Cloudinary dashboard |
| `CLOUDINARY_API_KEY` | `123456789012345` | Cloudinary dashboard |
| `CLOUDINARY_API_SECRET` | `…` | Cloudinary dashboard |
| `UPLOAD_DRIVER` | `cloudinary` | Required for Vercel |
| `JITSI_DOMAIN` | `meet.jit.si` | Or your self-hosted domain |
| `NODE_ENV` | `production` | Required — enables strict JWT secret check |
| `CLIENT_ORIGIN` | `https://<project>.vercel.app` | Optional; used for CORS |
| `ADMIN_EMAIL` | `admin@example.com` | Used only by the one-time setup command |
| `ADMIN_PASSWORD` | `12+ chars` | Used only by the one-time setup command |

Apply them to **Production** (and Preview if you want preview deployments to work too).

## 6. Initialise the database (one time)

Run this locally, with the same `DATABASE_URL`:

```bash
cd server
npm install
set DATABASE_URL=mysql://user:pass@host:4000/quran_lms?ssl=1
set NODE_ENV=production
set ADMIN_EMAIL=admin@example.com
set ADMIN_PASSWORD=a-strong-password
npm run setup
```

On PowerShell use `$env:DATABASE_URL="..."`. On macOS/Linux use `DATABASE_URL="..." npm run setup`.

This creates all tables, applies migrations, and creates the admin account. Demo accounts and demo courses are skipped in production.

## 7. Deploy

Click **Deploy** in Vercel. After the build finishes:

1. Open the Vercel URL — the login page should load.
2. Log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
3. Create a course and assign a teacher, then create a class.
4. Join the class and check camera/mic permission prompts (the URL is HTTPS, so browsers allow them).
5. Record a short class clip, stop it, and confirm it appears on the Recordings page as MP4 with a working Download button.

Verify the API directly:

```
GET https://<project>.vercel.app/api/health   → {"ok":true,"db":"connected"}
GET https://<project>.vercel.app/api/config   → {"jitsi_domain":"...","upload_driver":"cloudinary"}
```

## 8. Notes and limits

- **Uploads:** recordings and tilawat audio go straight from the browser to Cloudinary. The API function only stores metadata, so the 4.5 MB function limit is never hit.
- **MP4:** Cloudinary's `f_mp4` / `f_m4a` delivery transformations handle conversion. Download links redirect to a Cloudinary URL with `fl_attachment`.
- **Jitsi:** use `meet.jit.si` (95-minute limit, embedding allowed). Public servers that set a `frame-ancestors` CSP (for example `meet.ffmuc.net`) cannot be embedded in the LMS. Self-host Jitsi (`deploy/jitsi/`) for an unbranded, unlimited production setup.
- **Database:** TiDB Cloud Starter scales to zero when idle. If a preview deployment is unused for a while, the first request may take a moment to wake the cluster.
- **Function timeout:** 60 seconds is configured. All media work happens client-side or in Cloudinary, so this is sufficient.
- **Security:** never commit `.env`, Cloudinary secrets, or demo admin passwords. Rotate `JWT_SECRET` if it is ever exposed.

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| `/api/health` returns `db: error` | Check `DATABASE_URL`, TLS flag, and that the TiDB user can connect from Vercel IPs (allow 0.0.0.0/0 in TiDB allowlist). |
| Login says "Session expired" immediately | `JWT_SECRET` differs between deployments, or it is missing in production. Set the same value everywhere. |
| Upload fails with "Media storage is not configured" | Cloudinary variables are missing, or `UPLOAD_DRIVER` is not `cloudinary`. |
| Cloudinary 401/403 on upload | Signature mismatch — make sure the browser sends exactly `file`, `api_key`, `timestamp`, `folder`, `public_id`, `signature`. |
| SPA route shows 404 on refresh | `vercel.json` rewrites must be present; redploy after adding them. |
| Camera/mic blocked | The site must be HTTPS (Vercel is), and the Jitsi origin must be allowed by `Permissions-Policy` (already configured). |
| Blank page after login | Check the browser console; usually a stale build. Redeploy after `npm run build`. |
