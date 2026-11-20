#!/usr/bin/env bash
# Quran LMS — database + uploads backup
#   sudo bash deploy/scripts/backup.sh
#
# Cron (daily 3am):
#   0 3 * * * root /usr/bin/bash /var/www/quran-lms/deploy/scripts/backup.sh >> /var/log/quran-lms-backup.log 2>&1
#
# Retention: last 14 daily backups.
set -euo pipefail

APP_DIR="/var/www/quran-lms"
ENV_FILE="$APP_DIR/server/.env"
BACKUP_DIR="/var/backups/quran-lms"
KEEP_DAYS=14
STAMP="$(date +%F-%H%M)"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

env_val() {
  grep -E "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2- || true
}

DB_HOST="$(env_val DB_HOST)"; DB_HOST="${DB_HOST:-127.0.0.1}"
DB_USER="$(env_val DB_USER)"
DB_PASS="$(env_val DB_PASS)"
DB_NAME="$(env_val DB_NAME)"; DB_NAME="${DB_NAME:-quran_lms}"

CNF="$(mktemp)"
chmod 600 "$CNF"
cat > "$CNF" <<CNFEOF
[client]
host=${DB_HOST}
user=${DB_USER}
password=${DB_PASS}
CNFEOF

echo "==> DB dump"
mysqldump --defaults-extra-file="$CNF" --single-transaction --quick "$DB_NAME" \
  | gzip -9 > "$BACKUP_DIR/db-$STAMP.sql.gz"
rm -f "$CNF"

echo "==> Uploads archive"
mkdir -p "$APP_DIR/server/uploads"
UPLOADS_TAR_ARGS=(uploads)
if [[ "${BACKUP_VIDEOS:-0}" != "1" ]]; then
  # Class recordings can be very large — skipped by default (set BACKUP_VIDEOS=1 to include them)
  UPLOADS_TAR_ARGS+=(--exclude=uploads/recordings)
fi
tar czf "$BACKUP_DIR/uploads-$STAMP.tar.gz" -C "$APP_DIR/server" "${UPLOADS_TAR_ARGS[@]}"

echo "==> Retention ($KEEP_DAYS days)"
find "$BACKUP_DIR" -type f -mtime +"$KEEP_DAYS" -delete

ls -lh "$BACKUP_DIR" | tail -n 6
echo "Backup complete: $STAMP"
