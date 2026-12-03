#!/usr/bin/env bash
# One-shot installer for the LMS on a fresh Ubuntu 22.04/24.04 VPS.
# Run as root from the repository root:  bash deploy/install.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ENV_FILE="$ROOT/deploy/.env"

say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root (sudo bash deploy/install.sh)." >&2
  exit 1
fi

say "Installing Docker (if missing)"
if ! command -v docker >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y ca-certificates curl git openssl ufw
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || { echo "docker compose plugin missing"; exit 1; }

say "Collecting configuration"
if [ ! -f "$ENV_FILE" ]; then
  cp "$ROOT/deploy/.env.example" "$ENV_FILE"
fi

ask() { # ask VAR "prompt" "default"
  local var="$1" prompt="$2" def="${3:-}" cur
  cur="$(grep -E "^${var}=" "$ENV_FILE" | head -1 | cut -d= -f2- || true)"
  if [ -n "$cur" ]; then echo "  $var=$cur"; return; fi
  local value=""
  if [ -n "$def" ]; then
    read -r -p "  $prompt [$def]: " value
    value="${value:-$def}"
  else
    while [ -z "$value" ]; do read -r -p "  $prompt: " value; done
  fi
  sed -i "s|^${var}=.*|${var}=$(esc "$value")|" "$ENV_FILE"
}

esc() { printf '%s' "$1" | sed -e 's/[\\/&|]/\\&/g'; }

ask APP_DOMAIN "LMS domain (e.g. lms.example.com)"
ask JITSI_DOMAIN "Jitsi domain (e.g. meet.example.com)"
ask ADMIN_EMAIL "Admin email"
ask ADMIN_PASSWORD "Admin password (8+ chars)"
ask ADMIN_NAME "Admin name" "Academy Admin"

set_secret() { # set_secret VAR
  local var="$1"
  if grep -qE "^${var}=.+$" "$ENV_FILE"; then return; fi
  local val; val="$(openssl rand -hex 24)"
  sed -i "s|^${var}=.*|${var}=${val}|" "$ENV_FILE"
}
set_secret JWT_SECRET
set_secret DB_ROOT_PASSWORD

say "Building and starting the LMS"
docker compose --env-file "$ENV_FILE" up -d --build db app caddy

say "Waiting for MySQL"
for i in $(seq 1 60); do
  if docker compose --env-file "$ENV_FILE" exec -T db mysqladmin ping -h127.0.0.1 -uroot -p"$(grep -E '^DB_ROOT_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)" --silent >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

say "Creating schema and admin account"
docker compose --env-file "$ENV_FILE" exec -T app node server/src/setup-db.js

say "Opening firewall ports"
ufw allow 22/tcp   >/dev/null 2>&1 || true
ufw allow 80/tcp   >/dev/null 2>&1 || true
ufw allow 443/tcp  >/dev/null 2>&1 || true
ufw allow 10000/udp >/dev/null 2>&1 || true
ufw --force enable >/dev/null 2>&1 || true

say "Installing self-hosted Jitsi"
bash "$ROOT/deploy/setup-jitsi.sh" "$(grep -E '^JITSI_DOMAIN=' "$ENV_FILE" | cut -d= -f2-)"

say "Done"
cat <<EOF

LMS      : https://$(grep -E '^APP_DOMAIN=' "$ENV_FILE" | cut -d= -f2-)
Jitsi    : https://$(grep -E '^JITSI_DOMAIN=' "$ENV_FILE" | cut -d= -f2-)
Admin    : $(grep -E '^ADMIN_EMAIL=' "$ENV_FILE" | cut -d= -f2-)

DNS must already point both hostnames at this server's public IP.
Check status with:  docker compose ps && docker compose -f /opt/jitsi/docker-compose.yml ps
EOF
