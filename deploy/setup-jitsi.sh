#!/usr/bin/env bash
# Installs the official docker-jitsi-meet stack on port 8000, behind Caddy.
# Usage: bash deploy/setup-jitsi.sh meet.example.com
set -euo pipefail

DOMAIN="${1:?usage: setup-jitsi.sh meet.example.com}"
DIR=/opt/jitsi

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }

if [ ! -d "$DIR/.git" ]; then
  say "Cloning docker-jitsi-meet"
  mkdir -p "$DIR"
  git clone --depth 1 https://github.com/jitsi/docker-jitsi-meet.git "$DIR"
fi

cd "$DIR"

if [ ! -f .env ]; then
  cp env.example .env
  ./gen-passwords.sh
fi

# Replace both "KEY=value" and "#KEY=value" forms.
set_var() {
  local key="$1" value="$2"
  if grep -qE "^#?${key}=" .env; then
    sed -i "s|^#\?${key}=.*|${key}=${value}|" .env
  else
    printf '\n%s=%s\n' "$key" "$value" >> .env
  fi
}

say "Configuring Jitsi for ${DOMAIN}"
set_var CONFIG "/root/.jitsi-meet-cfg"
set_var HTTP_PORT "8000"
set_var HTTPS_PORT "8443"
set_var PUBLIC_URL "https://${DOMAIN}"
set_var ENABLE_LETSENCRYPT "0"
set_var ENABLE_HTTP_REDIRECT "0"
set_var ENABLE_XMPP_WEBSOCKET "1"
set_var JVB_PORT "10000"
set_var TZ "UTC"

# JVB must advertise the public IP, otherwise media never connects.
PUBLIC_IP="$(curl -fsS https://api.ipify.org || true)"
if [ -n "$PUBLIC_IP" ]; then
  set_var DOCKER_HOST_ADDRESS "$PUBLIC_IP"
  say "Public IP for JVB: ${PUBLIC_IP}"
else
  echo "WARNING: could not detect public IP — set DOCKER_HOST_ADDRESS in $DIR/.env" >&2
fi

mkdir -p /root/.jitsi-meet-cfg/{web/letsencrypt,transcripts,prosody/config,prosody/prosody-plugins-custom,jicofo,jvb,jigasi,jibri}

say "Starting Jitsi"
docker compose up -d

say "Jitsi is up on 127.0.0.1:8000 (proxied by Caddy)"
echo "Logs: docker compose -f $DIR/docker-compose.yml logs -f web"
