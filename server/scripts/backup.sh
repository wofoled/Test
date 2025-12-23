#!/bin/bash

# Backup script for database and uploads
# Outputs created file paths to stdout
# Errors to stderr

set -e
set -o pipefail
set -u

# Check if DATABASE_URL is set
if [ -z "${DATABASE_URL:-}" ]; then
  echo "DB backup skipped (memory storage)"
  exit 0
fi

# Configuration
RETENTION_DAYS=${BACKUP_RETENTION_DAYS:-1}  # Keep only 1 backup by default

# Create backup directory with date
BACKUP_DATE=$(date +%Y-%m-%d)
BACKUP_DIR="backups/${BACKUP_DATE}"
mkdir -p "$BACKUP_DIR"

# Timestamp for filenames
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# Extract database connection info from DATABASE_URL
# Format: postgresql://user:password@host:port/dbname
DB_FILE="${BACKUP_DIR}/db-${TIMESTAMP}.sql.gz"

# Run pg_dump and compress
echo "Starting database backup..." >&2
if pg_dump "$DATABASE_URL" | gzip > "$DB_FILE"; then
  echo "$DB_FILE"
else
  echo "Database backup failed" >&2
  exit 1
fi

# Optional: Backup uploads directory if it exists
UPLOADS_DIR="uploads"
if [ -d "$UPLOADS_DIR" ] && [ "$(ls -A $UPLOADS_DIR 2>/dev/null)" ]; then
  UPLOADS_FILE="${BACKUP_DIR}/uploads-${TIMESTAMP}.tar.gz"
  echo "Starting uploads backup..." >&2
  if tar -czf "$UPLOADS_FILE" "$UPLOADS_DIR"; then
    echo "$UPLOADS_FILE"
  else
    echo "Warning: Uploads backup failed" >&2
  fi
fi

# Clean up old backups
echo "Cleaning up backups older than ${RETENTION_DAYS} days..." >&2
if [ -d "backups" ]; then
  find backups -type d -name "20*" -mtime +${RETENTION_DAYS} -exec rm -rf {} + 2>/dev/null || true
  REMAINING_BACKUPS=$(find backups -type d -name "20*" 2>/dev/null | wc -l)
  echo "Cleanup completed. ${REMAINING_BACKUPS} backup(s) remaining" >&2
fi

echo "Backup completed successfully" >&2
exit 0
