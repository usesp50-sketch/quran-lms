#!/usr/bin/env bash
# ============================================================
# Self-hosted Jitsi Meet for Quran LMS (docker-jitsi-meet)
# ============================================================
# Usage:
#   sudo bash deploy/jitsi/setup.sh meet.example.com [PUBLIC_IP]
#
# - Install Docker if needed
# - Latest stable docker-jitsi-meet -> /opt/jitsi
# - Passwords generate, .env configure
# - Web container on 127.0.0.1:8000 (host Nginx provides HTTPS)
# - JVB on UDP 10000 (must be open in the firewall)
#
# After this:
#   1. deploy/nginx/jitsi.conf install + certbot (README)
#   2. server/.env me JITSI_DOMAIN=meet.example.com
#   3. sudo systemctl restart quran-lms
# ============================================================

set -euo pipefail

DOMAIN="${1:-}"
PUBLIC_IP="${2:-}"
JITSI_DIR="/opt/jitsi"

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash $0 meet.example.com" >&2
  exit 1
fi

if [[ -z "$DOMAIN" ]]; then
  echo "Usage: sudo bash $0 meet.example.com [PUBLIC_IP]" >&2
  exit 1
fi

if [[ -z "$PUBLIC_IP" ]]; then
  PUBLIC_IP="$(curl -4 -fsS --max-time 10 https://ifconfig.me || true)"
fi
if [[ -z "$PUBLIC_IP" ]]; then
  echo "Could not detect the public IP - pass it as the second argument: $0 $DOMAIN 203.0.113.10" >&2
  exit 1
fi

echo "==> Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
if ! docker compose version >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y docker-compose-plugin
fi

echo "==> docker-jitsi-meet (latest stable)"
if [[ ! -d "$JITSI_DIR" ]]; then
  TAG="$( { curl -fsSL --max-time 20 https://api.github.com/repos/jitsi/docker-jitsi-meet/releases/latest || true; } \
    | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n1)"
  TAG="${TAG:-stable-10078-1}"
  echo "    release: $TAG"
  curl -fsSL "https://github.com/jitsi/docker-jitsi-meet/archive/refs/tags/${TAG}.tar.gz" \
    | tar xz -C /opt
  ln -sfn "/opt/docker-jitsi-meet-${TAG}" "$JITSI_DIR"
fi

cd "$JITSI_DIR"
if [[ ! -f .env ]]; then
  cp env.example .env
  ./gen-passwords.sh
fi

set_env() {
  local key="$1" val="$2"
  if grep -qE "^#?${key}=" .env; then
    sed -i "s|^#\?${key}=.*|${key}=${val}|" .env
  else
    echo "${key}=${val}" >> .env
  fi
}

echo "==> Configure .env"
set_env CONFIG "$JITSI_DIR/.jitsi-meet-cfg"
set_env HTTP_PORT 8000
set_env HTTPS_PORT 8443
set_env PUBLIC_URL "https://${DOMAIN}"
set_env DOCKER_HOST_ADDRESS "$PUBLIC_IP"
set_env ENABLE_LETSENCRYPT 0
set_env ENABLE_HTTP_REDIRECT 0
set_env ENABLE_XMPP_WEBSOCKET 1
set_env ENABLE_COLIBRI_WEBSOCKET 1
set_env JVB_PORT 10000
set_env TZ "Asia/Karachi"

mkdir -p "$JITSI_DIR/.jitsi-meet-cfg"/{web,transcripts,prosody/config,prosody/prosody-plugins-custom,jicofo,jvb,jigasi,jibri}

echo "==> Start stack"
docker compose up -d

echo "==> Fix prosody ownership"
chown -R 101:101 "$JITSI_DIR/.jitsi-meet-cfg/prosody" || true

cat <<DONE

============================================================
Jitsi stack started
============================================================
Public URL : https://${DOMAIN}
Web (local): http://127.0.0.1:8000
JVB UDP    : ${PUBLIC_IP}:10000/udp

Containers : docker compose -f ${JITSI_DIR}/docker-compose.yml ps
Logs       : docker compose -f ${JITSI_DIR}/docker-compose.yml logs -f web

Ab:
  1) Nginx + HTTPS: deploy/nginx/jitsi.conf (README steps)
  2) server/.env -> JITSI_DOMAIN=${DOMAIN}
     sudo systemctl restart quran-lms
  3) Test: https://${DOMAIN}/test  (Jitsi welcome page)
  4) VPS firewall: UDP 10000, TCP 443 already open
============================================================
DONE
