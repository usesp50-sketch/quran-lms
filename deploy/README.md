# Quran LMS — VPS Deployment

Production setup: **Ubuntu 22.04/24.04 + Node 20 + MySQL + Nginx + HTTPS + self-hosted Jitsi**. Everything is free/open-source — you only pay for the VPS (and optionally a domain).

```
Browser ──HTTPS──> Nginx (lms.example.com)
                     ├── /            -> client/dist (React build)
                     └── /api/*       -> Node :5000 -> MySQL
Class room iframe ──HTTPS──> Nginx (meet.example.com) -> Jitsi web :8000 -> JVB (UDP 10000)
```

> For a one-URL serverless deployment with no VPS, see **[`VERCEL.md`](../VERCEL.md)** instead.

## 0. Requirements

| Item | Minimum | Recommended |
|---|---|---|
| VPS | 2 vCPU / 4 GB RAM / 40 GB SSD | 4 vCPU / 8 GB RAM / 80 GB |
| OS | Ubuntu 22.04 LTS | Ubuntu 24.04 LTS |
| Domain | 1 domain | 1 domain + `meet` subdomain |
| Bandwidth | 1 TB/month | 2 TB/month |

- **Without self-hosted Jitsi** (meet.jit.si demo): a 2 GB RAM VPS works, but meetings are limited to 95 minutes.
- **Self-hosted Jitsi:** 4 GB minimum. One JVB handles ~30–60 concurrent HD participants, which is plenty for 1-teacher/1–2-student rooms.
- Ports: `22/tcp`, `80/tcp`, `443/tcp`, `10000/udp` (JVB), optionally `3478/tcp+udp`, `5349/tcp+udp` (coturn).

DNS (A records → VPS IP):

```
lms.example.com    A   <VPS_IP>
meet.example.com   A   <VPS_IP>
```

Verify with `dig +short lms.example.com` and `dig +short meet.example.com`.

## 1. Upload the code

```bash
sudo mkdir -p /var/www
cd /var/www
sudo git clone <YOUR_REPO_URL> quran-lms
# or: rsync -av --exclude node_modules --exclude client/dist ./quran-lms/ root@VPS:/var/www/quran-lms/
```

## 2. Provision (Node, MySQL, env, build, systemd, firewall)

```bash
cd /var/www/quran-lms
sudo bash deploy/scripts/provision.sh lms.example.com
```

This installs packages, creates the `qlms` user and MySQL database/user (with a random password), writes `server/.env`, builds the client, applies the schema, creates the first admin, starts `quran-lms.service`, and opens UFW ports.

**Write down the admin email/password printed in the output.** `ADMIN_PASSWORD` is also stored in `server/.env`; remove that line after the first login.

Check:

```bash
curl http://127.0.0.1:5000/api/health     # {"ok":true,"db":"connected"}
journalctl -u quran-lms -f
```

## 3. Nginx + HTTPS

Obtain the certificate first (Certbot standalone requires port 80 to be free):

```bash
sudo systemctl stop nginx
sudo mkdir -p /var/www/certbot
sudo certbot certonly --standalone -d lms.example.com \
  --agree-tos -m admin@example.com --non-interactive
```

Install the site (replace the example domain with your own):

```bash
sudo cp /var/www/quran-lms/deploy/nginx/quran-lms.conf /etc/nginx/sites-available/quran-lms.conf
sudo sed -i "s/lms.example.com/your-domain.example.com/g" /etc/nginx/sites-available/quran-lms.conf
sudo ln -sf /etc/nginx/sites-available/quran-lms.conf /etc/nginx/sites-enabled/quran-lms.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl start nginx
```

The certificate path must match `/etc/letsencrypt/live/<domain>/`. Auto-renewal runs via the certbot timer: `sudo certbot renew --dry-run`.

Test: `https://lms.example.com` → login page; log in as admin.

## 4. Self-hosted Jitsi (removes the public meeting limit)

> **Quick option (no setup):** set `JITSI_DOMAIN=meet.jit.si` in `server/.env` — free public Jitsi that allows iframe embedding (95-minute meeting limit). Self-hosting is still the best production choice.

```bash
cd /var/www/quran-lms
sudo bash deploy/jitsi/setup.sh meet.example.com
```

Then add Nginx + a certificate for Jitsi (stop Nginx for the standalone cert):

```bash
sudo systemctl stop nginx
sudo certbot certonly --standalone -d meet.example.com \
  --agree-tos -m admin@example.com --non-interactive
sudo cp /var/www/quran-lms/deploy/nginx/jitsi.conf /etc/nginx/sites-available/jitsi.conf
sudo sed -i "s/meet.example.com/meet.your-domain.example.com/g" /etc/nginx/sites-available/jitsi.conf
sudo ln -sf /etc/nginx/sites-available/jitsi.conf /etc/nginx/sites-enabled/jitsi.conf
sudo nginx -t && sudo systemctl start nginx
```

Tell the app about the new domain:

```bash
sudo nano /var/www/quran-lms/server/.env
# JITSI_DOMAIN=meet.your-domain.example.com
sudo systemctl restart quran-lms
```

Test:

1. `https://meet.example.com/test` → Jitsi welcome page should open.
2. LMS → Classes → Join → run a call for 5+ minutes (no disconnect).
3. Join the same room from two devices/browsers and check audio/video.

> Firewall: `sudo ufw allow 10000/udp` (provision.sh already does this). Cloud providers (AWS/Azure/Oracle) also require **UDP 10000** in the security group, otherwise video will not arrive.
>
> `DOCKER_HOST_ADDRESS` must be the public IP (setup.sh auto-detects it). Behind NAT, run `setup.sh meet.example.com <PUBLIC_IP>`.

## 5. Verification checklist

- [ ] `https://lms.example.com` loads; HTTP → HTTPS redirect works
- [ ] Admin login with the printed password
- [ ] Student registers → admin approves → student logs in
- [ ] Create a course + class → Join → Jitsi room opens (no time limit with self-hosted Jitsi)
- [ ] Tilawat audio upload (up to 25 MB) → play + grade
- [ ] In class, click **Start recording** (screen + tab audio) → video appears on Recordings
- [ ] Large video upload (100 MB+) → progress bar completes
- [ ] Fee invoice → payment → printable receipt
- [ ] `curl https://lms.example.com/api/health` → `{"ok":true,...}`
- [ ] Join a class over mobile data (UDP/NAT test)

## 6. Updates

```bash
cd /var/www/quran-lms
sudo git pull
sudo bash deploy/scripts/deploy.sh
```

`deploy.sh` = server dependencies → schema (safe) → client build → restart → health check → Nginx reload.

## 7. Backups (important)

```bash
sudo bash deploy/scripts/backup.sh
sudo crontab -e
# 0 3 * * * /usr/bin/bash /var/www/quran-lms/deploy/scripts/backup.sh >> /var/log/quran-lms-backup.log 2>&1
```

Backups go to `/var/backups/quran-lms/` (DB dump + tilawat uploads), with 14-day retention. Class recordings (`uploads/recordings/`) are skipped by default to save disk space. To include them:

```bash
# 0 3 * * * BACKUP_VIDEOS=1 /usr/bin/bash /var/www/quran-lms/deploy/scripts/backup.sh >> /var/log/quran-lms-backup.log 2>&1
```

Videos up to 1 GB are stored in `server/uploads/recordings/`. If VPS disk is tight, ask teachers to use the YouTube unlisted link mode. Nginx already sets `client_max_body_size 1100m` and `proxy_request_buffering off` for the upload endpoint. Off-site copies (free): `rclone` to Google Drive / Backblaze B2 free tier, or `scp` to another machine.

Restore:

```bash
gunzip < /var/backups/quran-lms/db-YYYY-MM-DD-HHMM.sql.gz | sudo mysql quran_lms
sudo tar xzf /var/backups/quran-lms/uploads-YYYY-MM-DD-HHMM.tar.gz -C /var/www/quran-lms/server
sudo systemctl restart quran-lms
```

## 8. Security notes

- `server/.env` permissions `600`, owned by the `qlms` user.
- `JWT_SECRET` is a random 64-hex string (generated by provision.sh).
- Login throttle: 10 failed attempts / 15 minutes per IP+email (in-memory).
- Demo accounts are not seeded in production (`SEED_DEMO=0`); only the admin is created.
- Remove `ADMIN_PASSWORD` from `.env` after the first setup.
- Never keep demo passwords (`admin123`, etc.) in production.
- Jitsi rooms are open (no lobby password) — room names are unique and not guessable. You can add `ENABLE_AUTH=1` + JWT (JaaS-style), but then the LMS must issue JWTs (future enhancement).

## 9. Troubleshooting

| Problem | Fix |
|---|---|
| `502 Bad Gateway` | `systemctl status quran-lms`; check `.env` DB credentials; `journalctl -u quran-lms -n 50` |
| Blank page after login | Stale client build: `cd client && npm run build` |
| Upload 413 | Raise Nginx `client_max_body_size` and reload |
| No Jitsi video | Open UDP `10000` in firewall/security group; check `DOCKER_HOST_ADDRESS`; `docker compose logs jvb` |
| Jitsi page 502 | `docker compose -f /opt/jitsi/docker-compose.yml ps`; is the web container on port 8000? |
| MySQL connection refused | `systemctl status mysql`; check grants for `quran_lms`@`127.0.0.1` |
| SPA route 404 | Nginx is missing `try_files $uri /index.html` |

## 10. Cheat sheet

```bash
systemctl status quran-lms
journalctl -u quran-lms -f
docker compose -f /opt/jitsi/docker-compose.yml ps
docker compose -f /opt/jitsi/docker-compose.yml logs -f web jvb
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```
