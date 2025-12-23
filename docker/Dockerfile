# Simplified Dockerfile - all project files mounted from host
FROM node:20-alpine

WORKDIR /app

# Install only required system packages
RUN apk add --no-cache postgresql-client wget su-exec

# Copy and setup entrypoint
COPY docker/docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# Expose port 4500
EXPOSE 4500

# Set environment variables
ENV NODE_ENV=production
ENV PORT=4500

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:4500/health || exit 1

# Use entrypoint script
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
