#!/usr/bin/env bash
# Quran LMS — update deployment (run from anywhere as root)
#   sudo bash /var/www/quran-lms/deploy/scripts/deploy.sh
#
# Assumes code is updated (git pull) at /var/www/quran-lms.
set -euo pipefail

APP_DIR="/var/www/quran-lms"

echo "==> Pull latest code"
if [[ -d "$APP_DIR/.git" ]]; then
  git -C "$APP_DIR" -c safe.directory="$APP_DIR" pull --ff-only
else
  echo "    No .git directory found - code was copied manually; skipping pull."
fi

echo "==> Server deps"
cd "$APP_DIR/server"
sudo -u qlms npm ci --omit=dev

echo "==> Database schema (safe: CREATE TABLE IF NOT EXISTS only)"
sudo -u qlms npm run setup

echo "==> Client build"
cd "$APP_DIR/client"
sudo -u qlms npm ci
sudo -u qlms npm run build

echo "==> Restart API"
systemctl restart quran-lms
sleep 2
systemctl --no-pager --lines=10 status quran-lms || true

echo "==> Health check"
curl -fsS http://127.0.0.1:5000/api/health && echo

echo "==> Reload Nginx"
nginx -t && systemctl reload nginx

echo "Deploy complete."
