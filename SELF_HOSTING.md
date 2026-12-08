# Self-hosting the Quran Academy LMS

One VPS runs everything: the React site, the API, MySQL, HTTPS, and your own Jitsi.
No Vercel, no public-server branding, no meeting cap.

## What you need

| Thing | Spec |
|---|---|
| Server | Ubuntu 22.04 / 24.04, 4 vCPU, 8 GB RAM, 80 GB SSD (Hetzner CX32 or better) |
| Domain | e.g. `yourbrand.com` |
| DNS | two records pointing at the server IP |
| Ports | 22/tcp, 80/tcp, 443/tcp, **10000/udp** |

## 1. Point DNS at the server

| Type | Name | Value |
|---|---|---|
| A | `lms` | your server IPv4 |
| A | `meet` | your server IPv4 |

If you use Cloudflare, set **both** records to **DNS only (grey cloud)** — the proxy
breaks Jitsi's UDP media.

## 2. Install

```bash
ssh root@YOUR_SERVER_IP
apt-get update && apt-get install -y git
git clone https://github.com/usesp50-sketch/quran-lms.git /opt/quran-lms
cd /opt/quran-lms
bash deploy/install.sh
```

The installer asks for:

- `APP_DOMAIN` — `lms.yourbrand.com`
- `JITSI_DOMAIN` — `meet.yourbrand.com`
- admin email / password / name

It then generates all secrets, starts MySQL + the app + Caddy, creates the schema,
and installs self-hosted Jitsi behind Caddy.

## 3. Check it

```bash
docker compose ps
curl -s https://lms.yourbrand.com/api/health      # {"ok":true,"db":"connected"}
curl -s https://lms.yourbrand.com/api/config      # jitsi_domain = meet.yourbrand.com
docker compose -f /opt/jitsi/docker-compose.yml ps
```

Open `https://lms.yourbrand.com`, log in as the admin, create a class, join it.
The logo, time limit, and branding are now yours.

## What changed vs Vercel

| | Vercel | Self-hosted |
|---|---|---|
| Site + API | Vercel functions | Express container |
| Database | TiDB Cloud | MySQL container (volume `db_data`) |
| Recordings | Vercel Blob | `server/uploads` volume |
| Live class | `meet.element.io` fallback | `meet.yourbrand.com` |
| Class length | fixed 30 minutes | fixed 30 minutes (extendable) |
| Branding | Jitsi's | yours |
| Cost | free/Pro, per-GB egress | ~€7–13/month flat |

No code changes are involved: `JITSI_DOMAIN` and `UPLOAD_DRIVER` are environment
variables, and the API serves the built client when `SERVE_CLIENT=1`.

## Moving existing data (optional)

Fresh install gives you an empty database plus your admin account. To bring the
current data over:

```bash
# on your machine, with the TiDB connection string
mysqldump --single-transaction --set-gtid-purged=OFF \
  -h HOST -P 4000 -u USER -p quran_lms --ssl-mode=REQUIRED > dump.sql

# copy it to the server, then
docker compose exec -T db mysql -uroot -p"$DB_ROOT_PASSWORD" quran_lms < dump.sql
```

Existing recordings stay on Vercel Blob and keep working through their stored
URLs. New recordings are written to the server disk. To move old files, download
each one and re-upload it through the class page.

## Daily operations

```bash
cd /opt/quran-lms
docker compose logs -f app          # app logs
docker compose --env-file deploy/.env up -d --build   # after git pull
docker compose restart app
```

Backups:

```bash
docker compose exec -T db mysqldump -uroot -p"$DB_ROOT_PASSWORD" quran_lms > backup-$(date +%F).sql
docker run --rm -v quran-lms_uploads:/data -v "$PWD":/backup alpine tar czf /backup/uploads-$(date +%F).tar.gz -C /data .
```

Put both in a cron job and copy them off the server.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Jitsi joins but no audio/video | `DOCKER_HOST_ADDRESS` in `/opt/jitsi/.env` must be the public IP; port **10000/udp** must be open at the provider firewall too |
| Caddy 502 on the Jitsi domain | `docker compose -f /opt/jitsi/docker-compose.yml ps` — the web container must listen on host port 8000 |
| Caddy certificate fails | DNS not propagated, or port 80 blocked |
| Browser blocks camera/mic | HTTPS must work on both domains; check the lock icon |
| Login does nothing | The app is same-origin now — hard refresh once (Ctrl+F5) after the first deploy |
