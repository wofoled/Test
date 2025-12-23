#!/bin/sh

# Exit on error
set -e

echo "🚀 Starting Personal Productivity Hub..."

# Validate required environment variables
echo "🔍 Validating environment variables..."
if [ -z "$MASTER_PASSWORD" ]; then
  echo "❌ MASTER_PASSWORD is not set!"
  exit 1
fi

if [ -z "$SESSION_SECRET" ]; then
  echo "❌ SESSION_SECRET is not set!"
  exit 1
fi

if [ -z "$ENCRYPTION_KEY" ]; then
  echo "❌ ENCRYPTION_KEY is not set!"
  exit 1
fi

if [ -z "$CSRF_SECRET" ]; then
  echo "❌ CSRF_SECRET is not set!"
  exit 1
fi

if [ -z "$DATABASE_URL" ]; then
  echo "❌ DATABASE_URL is not set!"
  exit 1
fi

echo "✅ All required environment variables are set!"

# Wait for PostgreSQL to be ready
echo "⏳ Waiting for PostgreSQL to be ready..."

MAX_RETRIES=30
RETRY_COUNT=0

until pg_isready -h postgres -U ${POSTGRES_USER:-productivity} -d ${POSTGRES_DB:-productivity_hub} > /dev/null 2>&1; do
  RETRY_COUNT=$((RETRY_COUNT + 1))
  
  if [ $RETRY_COUNT -ge $MAX_RETRIES ]; then
    echo "❌ PostgreSQL did not become ready in time"
    exit 1
  fi
  
  echo "⏳ PostgreSQL is unavailable - waiting (attempt $RETRY_COUNT/$MAX_RETRIES)..."
  sleep 2
done

echo "✅ PostgreSQL is ready!"

# Change ownership of mounted directories to nodejs user
echo "🔧 Setting up permissions..."
chown -R nodejs:nodejs /app/uploads /app/backups /app/logs 2>/dev/null || true

# Set read permissions for agent files so nodejs user can serve them
chmod 644 /app/install-agent.sh /app/monitoring_agent.py /app/agent.sh 2>/dev/null || true
chmod a+r /app/install-agent.sh /app/monitoring_agent.py /app/agent.sh 2>/dev/null || true
chown nodejs:nodejs /app/install-agent.sh /app/monitoring_agent.py /app/agent.sh 2>/dev/null || true

# Database schema will be initialized automatically by the application
echo "ℹ️  Database schema will be initialized automatically on startup"

# Switch to nodejs user and start the application
echo "🚀 Starting application server..."
exec su-exec nodejs node dist/index.js
