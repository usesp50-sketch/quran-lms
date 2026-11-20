# Self-hosted Jitsi

Embedding `meet.jit.si` is fine for a demo — meetings are limited to 95 minutes. Running your own Jitsi gives you **no time limit** and unlimited free minutes (only VPS bandwidth matters).

## Setup (one command)

```bash
cd /var/www/quran-lms
sudo bash deploy/jitsi/setup.sh meet.example.com
```

The script:

- Installs Docker if needed
- Deploys the latest stable `docker-jitsi-meet` to `/opt/jitsi`
- Generates random passwords (`gen-passwords.sh`)
- Configures `.env`: `PUBLIC_URL`, `DOCKER_HOST_ADDRESS`, `HTTP_PORT=8000`, websockets enabled
- Runs `docker compose up -d`
- Exposes the web container on `127.0.0.1:8000` behind host Nginx for HTTPS (ports 80/443 shared with the app)

`DOCKER_HOST_ADDRESS` is auto-detected. If the VPS is behind NAT, pass the public IP manually:

```bash
sudo bash deploy/jitsi/setup.sh meet.example.com 203.0.113.10
```

## Nginx + certificate

Use `deploy/nginx/jitsi.conf` (steps in `deploy/README.md`). Remember to stop Nginx while Certbot runs in standalone mode.

## Connect the app

```bash
sudo nano /var/www/quran-lms/server/.env
# JITSI_DOMAIN=meet.example.com      (hostname only, no https://)
sudo systemctl restart quran-lms
```

The class page will now show `meet.example.com` as the server, and new classes automatically use it for rooms.

## Firewall

| Port | Purpose |
|---|---|
| 443/tcp | HTTPS (Nginx) |
| 10000/udp | JVB media (video/audio) — **most important** |
| 3478/tcp+udp, 5349/tcp+udp | coturn (optional, for restrictive networks) |

Open UDP 10000 in your cloud provider's security group too. If UDP is blocked, video will not arrive (audio sometimes still works).

## Verify

```bash
cd /opt/jitsi
docker compose ps
docker compose logs -f --tail=50 web jvb
curl -I https://meet.example.com/test
```

Join `https://meet.example.com/test` from two devices and check audio/video. Then join an LMS class and confirm that audio and video work in the embedded meeting.

## Update Jitsi

```bash
cd /opt
# extract the new release tarball and switch the symlink
sudo ./jitsi/gen-passwords.sh   # only if .env is new
sudo docker compose -f /opt/jitsi/docker-compose.yml pull
sudo docker compose -f /opt/jitsi/docker-compose.yml up -d
```

## Tuning (many small rooms)

- One JVB handles ~30–60 concurrent HD participants. 4 vCPU / 8 GB is enough for 1-teacher/1–2-student rooms.
- To increase JVB memory, set `JVB_OPTS` / `VIDEOBRIDGE_MAX_MEMORY` on the `jvb` service in `docker-compose.yml` (default ~1–2 GB).
- Keep `ENABLE_SIMULCAST=1` (default) — helpful for students on low bandwidth.
- Recordings are handled in the LMS (hosted upload or YouTube unlisted), so Jitsi recording/Jibri is not needed and RAM is saved.

## Security

Rooms are open by default (no password). Options:

1. Keep room names unguessable — the LMS already generates unique names.
2. Enable `ENABLE_AUTH=1` + JWT (JaaS-style) — this requires the LMS to issue JWTs (future enhancement).
3. Enable `ENABLE_LOBBY=1` so a moderator must approve each join.

## Troubleshooting

| Problem | Fix |
|---|---|
| 502 on `meet` | `docker compose ps`; is the web container up on port 8000? |
| Call connects but black screen | UDP 10000 is blocked (firewall/security group) |
| "Connection failed" in the LMS iframe | Wrong `JITSI_DOMAIN`, missing HTTPS certificate, or Nginx websocket headers |
| JVB crash / OOM | Not enough VPS RAM; lower JVB memory limit or upgrade |
| Prosody permission error | `sudo chown -R 101:101 /opt/jitsi/.jitsi-meet-cfg/prosody` |
