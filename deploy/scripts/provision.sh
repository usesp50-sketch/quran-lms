#!/usr/bin/env bash
# ============================================================
# Quran LMS — fresh Ubuntu VPS provisioning (app server only)
# ============================================================
# Tested target: Ubuntu 22.04 / 24.04 LTS, root access.
#
# Usage (code already cloned to /var/www/quran-lms):
#   sudo bash deploy/scripts/provision.sh lms.example.com
#
# This script performs:
#   1. Node 20, MySQL, Nginx, Certbot, UFW install
#   2. qlms system user + app dirs + uploads
#   3. MySQL database + user (random password)
#   4. server/.env generate (JWT secret random)
#   5. npm ci + client build + DB schema + first admin
#   6. systemd service install + start
#   7. UFW ports (22, 80, 443; 10000/udp separately for Jitsi)
#
# After this: Nginx site + HTTPS (see README), then Jitsi (deploy/jitsi).
# ============================================================

set -euo pipefail

DOMAIN="${1:-}"
APP_DIR="/var/www/quran-lms"

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash $0 lms.example.com" >&2
  exit 1
fi

if [[ -z "$DOMAIN" || "$DOMAIN" == "lms.example.com" ]]; then
  read -r -p "Enter your domain (e.g. lms.example.com): " DOMAIN
fi
if [[ -z "$DOMAIN" ]]; then
  echo "A domain is required." >&2
  exit 1
fi

if [[ ! -f "$APP_DIR/server/package.json" ]]; then
  echo "No code found in $APP_DIR. Clone the repository first." >&2
  exit 1
fi

echo "==> [1/7] System packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg git ufw nginx mysql-server certbot python3-certbot-nginx

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]]; then
  echo "==> [1/7] Node.js 20 install"
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi

echo "==> [2/7] Service user + directories"
id -u qlms >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin qlms
mkdir -p "$APP_DIR/server/uploads"
chown -R qlms:qlms "$APP_DIR"
chmod 750 "$APP_DIR/server/uploads"

echo "==> [3/7] MySQL database + user"
DB_NAME="quran_lms"
DB_USER="quran_lms"
ENV_FILE="$APP_DIR/server/.env"
DB_PASS=""

if [[ -f "$ENV_FILE" ]]; then
  DB_PASS="$(grep -E '^DB_PASS=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)"
fi
[[ -n "$DB_PASS" ]] || DB_PASS="$(openssl rand -hex 16)"

mysql -u root <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASS}';
ALTER USER '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL

echo "==> [4/7] server/.env"
JWT_SECRET="$(openssl rand -hex 32)"
ADMIN_EMAIL="admin@${DOMAIN}"
ADMIN_PASSWORD="$(openssl rand -base64 12 | tr -d '/+=' | cut -c1-14)"

if [[ -f "$ENV_FILE" ]]; then
  _admin_email="$(grep -E '^ADMIN_EMAIL=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)"
  _admin_pass="$(grep -E '^ADMIN_PASSWORD=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)"
  [[ -n "$_admin_email" ]] && ADMIN_EMAIL="$_admin_email"
  [[ -n "$_admin_pass" ]] && ADMIN_PASSWORD="$_admin_pass"
fi

if [[ -f "$ENV_FILE" ]]; then
  echo "    .env already exists - not overwritten."
else
  cat > "$ENV_FILE" <<ENV
PORT=5000
NODE_ENV=production
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=${DB_USER}
DB_PASS=${DB_PASS}
DB_NAME=${DB_NAME}
JWT_SECRET=${JWT_SECRET}
CLIENT_ORIGIN=https://${DOMAIN}
JITSI_DOMAIN=meet.${DOMAIN#*.}
ADMIN_NAME=Academy Admin
ADMIN_EMAIL=${ADMIN_EMAIL}
ADMIN_PASSWORD=${ADMIN_PASSWORD}
SEED_DEMO=0
SERVE_CLIENT=0
ENV
  chown qlms:qlms "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

echo "==> [5/7] Install + build + schema"
cd "$APP_DIR/server"
sudo -u qlms npm ci --omit=dev
sudo -u qlms npm run setup

cd "$APP_DIR/client"
sudo -u qlms npm ci
sudo -u qlms npm run build

echo "==> [6/7] systemd service"
cp "$APP_DIR/deploy/systemd/quran-lms.service" /etc/systemd/system/quran-lms.service
systemctl daemon-reload
systemctl enable --now quran-lms
sleep 2
systemctl --no-pager --lines=15 status quran-lms || true

echo "==> [7/7] Firewall"
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 10000/udp
ufw allow 3478/tcp
ufw allow 3478/udp
ufw allow 5349/tcp
ufw allow 5349/udp
ufw --force enable

cat <<DONE

============================================================
DONE — app server ready
============================================================
Domain        : ${DOMAIN}
Admin login   : ${ADMIN_EMAIL}
Admin password: ${ADMIN_PASSWORD}
                (also stored in server/.env - remove it from the file after login)

API health    : curl http://127.0.0.1:5000/api/health
Logs          : journalctl -u quran-lms -f

Next step (Nginx + HTTPS):
  sudo systemctl stop nginx
  sudo mkdir -p /var/www/certbot
  sudo certbot certonly --standalone -d ${DOMAIN} --agree-tos -m admin@${DOMAIN} --non-interactive
  sudo cp ${APP_DIR}/deploy/nginx/quran-lms.conf /etc/nginx/sites-available/quran-lms.conf
  sudo sed -i "s/lms.example.com/${DOMAIN}/g" /etc/nginx/sites-available/quran-lms.conf
  sudo ln -sf /etc/nginx/sites-available/quran-lms.conf /etc/nginx/sites-enabled/quran-lms.conf
  sudo rm -f /etc/nginx/sites-enabled/default
  sudo nginx -t && sudo systemctl start nginx

Then Jitsi: deploy/jitsi/README.md
============================================================
DONE
