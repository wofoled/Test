import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs/promises";
import fsSync from "fs";
import AdmZip from "adm-zip";
import rateLimit from "express-rate-limit";
import { sql } from "drizzle-orm";
import { z } from "zod";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { encryptPassword } from "./crypto";
import { storage } from "./storage";
import { db } from "./db";
import { loginSchema, insertNoteSchema, updateNoteSchema, insertCategorySchema, updateCategorySchema, insertSiteSchema, updateSiteSchema, insertSiteCategorySchema, updateSiteCategorySchema, insertFileSchema, updateFileSchema, insertFileCategorySchema, updateFileCategorySchema, insertServerSchema, updateServerSchema, insertMetricSchema, insertTriggerSchema, updateTriggerSchema, insertDashboardWidgetSchema, updateDashboardWidgetSchema, insertServerGroupSchema, updateServerGroupSchema, insertServerTagSchema, insertReminderSchema, updateReminderSchema, topProblematicQuerySchema, heatmapQuerySchema, agentRegisterSchema, insertScriptSchema, updateScriptSchema } from "@shared/schema";
import { broadcastMetrics, broadcastServerStatus, broadcastTriggerAlert, sendCommandToAgent, isAgentConnected, getAgentConnectionStatus, setEvaluateTriggersAsync } from "./websocket";
import { authService, monitoringService, auditService } from "./services";
import { telegramService } from "./services/TelegramService";
import { requireAuth, asyncHandler, errorHandler, auditMiddleware } from "./middleware";
import { NotFoundError, ValidationError } from "./errors";
import { sanitizeHtml } from "./utils/sanitize";
import { runMetricsAggregation } from "./background-jobs";
import { getTelegramConfig } from "./utils/telegram-config";

// Get reliable project root path that works in both development (tsx) and production (esbuild bundle)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// In dev: server/ -> ../ = project root
// In prod: dist/ -> ../ = project root
let PROJECT_ROOT = path.resolve(__dirname, "..");

// Fallback to process.cwd() if __dirname resolution fails (esbuild edge case in Docker)
if (!fsSync.existsSync(path.join(PROJECT_ROOT, "install-agent.sh")) && 
    !fsSync.existsSync(path.join(PROJECT_ROOT, "monitoring_agent.py"))) {
  PROJECT_ROOT = process.cwd();
}

// Log project root on startup for debugging
console.log(`[Routes] __filename: ${__filename}`);
console.log(`[Routes] __dirname: ${__dirname}`);
console.log(`[Routes] PROJECT_ROOT: ${PROJECT_ROOT}`);
console.log(`[Routes] install-agent.sh exists: ${fsSync.existsSync(path.join(PROJECT_ROOT, "install-agent.sh"))}`);
console.log(`[Routes] monitoring_agent.py exists: ${fsSync.existsSync(path.join(PROJECT_ROOT, "monitoring_agent.py"))}`);

const COOLDOWN_DURATION = 5 * 60 * 1000; // 5 minutes in milliseconds
const MAP_CLEANUP_INTERVAL = 60 * 60 * 1000; // 1 hour cleanup interval

/**
 * SINGLE-INSTANCE LIMITATION WARNING:
 * 
 * These Maps store trigger state in-memory and are NOT shared across multiple server instances.
 * This means:
 * - triggerCooldowns: Tracks last alert time per trigger (prevents alert spam)
 * - triggerConditionMet: Tracks when a condition first became true (for duration-based alerts)
 * - activeAlerts: Tracks active alerts waiting for recovery (for recovery notifications)
 * - evaluationQueues: Prevents race conditions when evaluating triggers
 * 
 * MULTI-INSTANCE DEPLOYMENT CONSIDERATIONS:
 * If running multiple server instances (e.g., behind a load balancer), these Maps will be
 * separate per instance, which can cause:
 * - Duplicate alerts from different instances
 * - Inconsistent cooldown behavior
 * - Recovery notifications not firing if alert was from a different instance
 * 
 * For multi-instance deployments, consider using:
 * - Redis for shared state across instances
 * - Database-backed trigger state tracking (see optional enhancement below)
 * - Sticky sessions to ensure the same server handles metrics from the same monitoring agent
 */
const triggerCooldowns = new Map<string, number>(); // triggerId -> lastAlertTime
const triggerConditionMet = new Map<string, number>(); // triggerId -> firstMetTime
const activeAlerts = new Map<string, string>(); // triggerId -> alertId (for recovery notifications)

// Queue to prevent race conditions when evaluating triggers for the same server
// Auto-cleaned on completion (see evaluateTriggersAsync function below - lines 381-385)
const evaluationQueues = new Map<string, Promise<void>>();

/**
 * Periodic cleanup of in-memory Maps to prevent unbounded growth.
 * Runs every hour to remove stale entries.
 */
setInterval(async () => {
  const now = Date.now();
  const oneHourAgo = now - MAP_CLEANUP_INTERVAL;
  let cooldownsCleaned = 0;
  let conditionMetCleaned = 0;
  let activeAlertsCleaned = 0;
  
  // Cleanup triggerCooldowns (entries older than 1 hour)
  for (const [triggerId, timestamp] of Array.from(triggerCooldowns.entries())) {
    if (timestamp < oneHourAgo) {
      triggerCooldowns.delete(triggerId);
      cooldownsCleaned++;
    }
  }
  
  // Cleanup triggerConditionMet (entries older than 1 hour)
  for (const [triggerId, timestamp] of Array.from(triggerConditionMet.entries())) {
    if (timestamp < oneHourAgo) {
      triggerConditionMet.delete(triggerId);
      conditionMetCleaned++;
    }
  }
  
  // Cleanup activeAlerts (alerts that were resolved more than 1 hour ago)
  // Query database to find which alerts have been resolved
  try {
    const resolvedAlertIds = new Set<string>();
    const oneHourAgoDate = new Date(oneHourAgo);
    
    // Get all alert IDs from activeAlerts Map
    const activeAlertIds = Array.from(activeAlerts.values());
    
    if (activeAlertIds.length > 0) {
      // Query database for alerts that have been resolved more than 1 hour ago
      const alerts = await db.execute(
        sql`SELECT id FROM alert_history 
            WHERE id = ANY(${activeAlertIds}) 
            AND resolved_at IS NOT NULL 
            AND resolved_at < ${oneHourAgoDate}`
      );
      
      // Collect resolved alert IDs
      for (const row of alerts.rows) {
        resolvedAlertIds.add((row as any).id);
      }
      
      // Remove resolved alerts from activeAlerts Map
      for (const [triggerId, alertId] of Array.from(activeAlerts.entries())) {
        if (resolvedAlertIds.has(alertId)) {
          activeAlerts.delete(triggerId);
          activeAlertsCleaned++;
        }
      }
    }
  } catch (error) {
    console.error("[Cleanup] Error cleaning activeAlerts:", error);
  }
  
  console.log(
    `[Cleanup] Maps cleaned - ` +
    `Cooldowns: ${cooldownsCleaned} deleted (${triggerCooldowns.size} remaining), ` +
    `ConditionMet: ${conditionMetCleaned} deleted (${triggerConditionMet.size} remaining), ` +
    `ActiveAlerts: ${activeAlertsCleaned} deleted (${activeAlerts.size} remaining), ` +
    `EvaluationQueues: ${evaluationQueues.size} active`
  );
}, MAP_CLEANUP_INTERVAL);

const metricsLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120, // 120 requests per minute per IP (2 req/sec avg)
  message: "Too many metrics submissions, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts per 15 minutes
  message: "Too many login attempts, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // Don't count successful logins
});

const fileUploadLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 uploads per minute per IP
  message: "Too many file uploads, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

// Global rate limiter for all API endpoints (except those with specific limiters)
const globalApiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute per IP
  message: "Too many requests, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // Skip for endpoints that have their own specific rate limiters
    if (req.path === '/api/auth/login' || req.path === '/api/metrics') return true;
    if (req.path === '/api/files' && req.method === 'POST') return true; // POST has fileUploadLimiter
    return false;
  },
});

// Rate limiter for agent endpoints (version check and download)
const agentLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 requests per minute per IP
  message: "Too many agent requests, please try again later",
  standardHeaders: true,
  legacyHeaders: false,
});

const uploadsDir = path.join(process.cwd(), "uploads");

// Helper function to determine file category from MIME type
function determineAutoCategory(mimeType: string): string {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType.includes("text") || mimeType.includes("document") || mimeType.includes("pdf")) return "text";
  if (mimeType.includes("zip") || mimeType.includes("rar") || mimeType.includes("compressed")) return "archive";
  return "other";
}

// Helper function to sanitize filename
function sanitizeFilename(filename: string): string {
  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

const multerStorage = multer.diskStorage({
  destination: async (req, file, cb) => {
    try {
      const autoCategory = determineAutoCategory(file.mimetype);
      const now = new Date();
      const yearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const dir = path.join(uploadsDir, autoCategory, yearMonth);
      
      await fs.mkdir(dir, { recursive: true });
      cb(null, dir);
    } catch (error) {
      cb(error as Error, uploadsDir);
    }
  },
  filename: (req, file, cb) => {
    const uuid = crypto.randomUUID();
    const ext = path.extname(file.originalname);
    const basename = path.basename(file.originalname, ext);
    const sanitized = sanitizeFilename(basename);
    cb(null, `${uuid}-${sanitized}${ext}`);
  },
});

const upload = multer({ storage: multerStorage });

async function evaluateTriggersInternal(serverId: string, metric: any, server: any): Promise<void> {
  try {
    const triggers = await storage.getTriggers(serverId);
    const enabledTriggers = triggers.filter(t => t.enabled);
    const now = Date.now();

    for (const trigger of enabledTriggers) {
      // Skip if trigger is snoozed
      if (trigger.snoozedUntil && new Date(trigger.snoozedUntil).getTime() > now) {
        triggerConditionMet.delete(trigger.id);
        continue;
      }

      let conditionMet = false;
      let currentValue = 0;

      switch (trigger.metricType) {
        case "cpu":
          currentValue = metric.cpuUsage;
          break;
        case "ram":
          currentValue = metric.ramTotal > 0 
            ? Math.round((metric.ramUsed / metric.ramTotal) * 100)
            : 0;
          break;
        case "disk":
          currentValue = metric.diskTotal > 0
            ? Math.round((metric.diskUsed / metric.diskTotal) * 100)
            : 0;
          break;
        case "network_rx":
          currentValue = Math.round((metric.networkRx || 0) / (1024 * 1024));
          break;
        case "network_tx":
          currentValue = Math.round((metric.networkTx || 0) / (1024 * 1024));
          break;
        case "disk_io_read":
          currentValue = Math.round((metric.diskReadBytes || 0) / (1024 * 1024));
          break;
        case "disk_io_write":
          currentValue = Math.round((metric.diskWriteBytes || 0) / (1024 * 1024));
          break;
        case "process":
          if (trigger.processName && metric.processMetrics) {
            const process = metric.processMetrics.find((p: any) => p.name === trigger.processName);
            if (process) {
              conditionMet = process.status === "stopped";
              currentValue = process.status === "stopped" ? 0 : 1;
            }
          }
          break;
        case "docker":
          if (trigger.dockerContainerId && metric.processMetrics && Array.isArray(metric.processMetrics)) {
            const dockerContainer = (metric.processMetrics as any[]).find(
              (proc: any) => proc.name === trigger.dockerContainerId || proc.id === trigger.dockerContainerId
            );
            currentValue = (dockerContainer && dockerContainer.status === 'running') ? 1 : 0;
          }
          break;
      }

      if (trigger.metricType !== "process") {
        switch (trigger.condition) {
          case ">":
            conditionMet = currentValue > trigger.threshold;
            break;
          case ">=":
            conditionMet = currentValue >= trigger.threshold;
            break;
          case "<":
            conditionMet = currentValue < trigger.threshold;
            break;
          case "<=":
            conditionMet = currentValue <= trigger.threshold;
            break;
          case "=":
            conditionMet = currentValue === trigger.threshold;
            break;
        }
      }

      if (conditionMet) {
        const lastAlertTime = triggerCooldowns.get(trigger.id) || 0;
        const timeSinceLastAlert = now - lastAlertTime;
        const firstMetTime = triggerConditionMet.get(trigger.id);
        
        // Check if we should send alert based on escalation
        const shouldSendEscalation = trigger.escalationInterval && trigger.escalationInterval > 0 && 
          trigger.lastAlertSent && 
          (now - new Date(trigger.lastAlertSent).getTime()) >= (trigger.escalationInterval * 60 * 1000);
        
        if (!firstMetTime) {
          if (timeSinceLastAlert >= COOLDOWN_DURATION) {
            triggerConditionMet.set(trigger.id, now);
          }
        } else {
          const durationMs = trigger.duration * 60 * 1000;
          const conditionDuration = now - firstMetTime;
          
          if (conditionDuration >= durationMs || shouldSendEscalation) {
            // Check schedule before sending alert
            const isWithinSchedule = monitoringService.isWithinSchedule(trigger.schedule || null, new Date());
            
            if (isWithinSchedule) {
              const alert = await storage.createAlertHistory({
                serverId,
                triggerId: trigger.id,
                triggerName: trigger.name,
                metricType: trigger.metricType,
                condition: trigger.condition,
                threshold: trigger.threshold,
                currentValue,
              });
              
              // Track active alert for recovery notification
              activeAlerts.set(trigger.id, alert.id);
              
              broadcastTriggerAlert(serverId, {
                trigger,
                currentValue,
                server,
              });
              
              // Send Telegram notification if enabled
              if (trigger.telegramEnabled) {
                console.log(`[Trigger] Telegram enabled for trigger "${trigger.name}", attempting to send notification...`);
                try {
                  const telegramConfig = getTelegramConfig();
                  console.log("[Trigger] Telegram config:", telegramConfig ? "found" : "NOT FOUND");
                  
                  if (telegramConfig) {
                    console.log("[Trigger] Telegram bot token length:", telegramConfig.botToken?.length || 0);
                    console.log("[Trigger] Telegram chat ID:", telegramConfig.chatId);
                    
                    const message = telegramService.formatAlertMessage(
                      server.name,
                      trigger.name,
                      trigger.metricType,
                      trigger.threshold,
                      currentValue
                    );
                    
                    console.log("[Trigger] Sending Telegram alert message...");
                    const success = await telegramService.sendMessageWithRetry(
                      telegramConfig.botToken,
                      telegramConfig.chatId,
                      message
                    );
                    console.log("[Trigger] Telegram send result:", success ? "SUCCESS" : "FAILED");
                  } else {
                    console.warn("[Trigger] Telegram config not found! Check TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID env variables");
                  }
                } catch (error) {
                  console.error("[Telegram] Failed to send alert notification:", error);
                }
              } else {
                console.log(`[Trigger] Telegram disabled for trigger "${trigger.name}"`);
              }
              
              // Update lastAlertSent timestamp
              await storage.updateTrigger(trigger.id, { lastAlertSent: new Date() });
              
              triggerCooldowns.set(trigger.id, now);
              if (!shouldSendEscalation) {
                triggerConditionMet.delete(trigger.id);
              }
            }
          }
        }
      } else {
        triggerConditionMet.delete(trigger.id);
        
        // Recovery notification logic
        const activeAlertId = activeAlerts.get(trigger.id);
        if (activeAlertId && trigger.recoveryNotification) {
          try {
            // Update alert with resolvedAt
            await storage.updateAlertHistory(activeAlertId, { resolvedAt: new Date() });
            
            // Send recovery notification via Telegram if enabled
            if (trigger.telegramEnabled) {
              console.log(`[Trigger] Sending recovery notification for trigger "${trigger.name}"...`);
              try {
                const telegramConfig = getTelegramConfig();
                console.log("[Trigger] Recovery - Telegram config:", telegramConfig ? "found" : "NOT FOUND");
                
                if (telegramConfig) {
                  const message = telegramService.formatRecoveryMessage(
                    server.name,
                    trigger.name,
                    trigger.metricType,
                    trigger.threshold,
                    currentValue
                  );
                  
                  const success = await telegramService.sendMessageWithRetry(
                    telegramConfig.botToken,
                    telegramConfig.chatId,
                    message
                  );
                  console.log("[Trigger] Recovery Telegram send result:", success ? "SUCCESS" : "FAILED");
                } else {
                  console.warn("[Trigger] Recovery - Telegram config not found!");
                }
              } catch (error) {
                console.error("[Telegram] Failed to send recovery notification:", error);
              }
            }
            
            // Remove from active alerts
            activeAlerts.delete(trigger.id);
          } catch (error) {
            console.error("[Recovery] Failed to process recovery notification:", error);
          }
        }
      }
    }
  } catch (error) {
    console.error("Error evaluating triggers:", error);
  }
}

// Queue-based wrapper to prevent race conditions
export function evaluateTriggersAsync(serverId: string, metric: any, server: any): void {
  const currentQueue = evaluationQueues.get(serverId) || Promise.resolve();
  
  const nextQueue = currentQueue.then(() => evaluateTriggersInternal(serverId, metric, server));
  
  evaluationQueues.set(serverId, nextQueue);
  
  nextQueue.finally(() => {
    if (evaluationQueues.get(serverId) === nextQueue) {
      evaluationQueues.delete(serverId);
    }
  });
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Log Telegram configuration status at startup
  const telegramConfig = getTelegramConfig();
  if (telegramConfig) {
    console.log("[Telegram] Configuration found at startup:");
    console.log("[Telegram]   Bot token length:", telegramConfig.botToken?.length || 0);
    console.log("[Telegram]   Chat ID:", telegramConfig.chatId);
    console.log("[Telegram]   Enabled:", telegramConfig.enabled);
  } else {
    console.warn("[Telegram] No configuration found! Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID env variables to enable Telegram notifications.");
  }

  // Set up WebSocket trigger evaluation callback
  setEvaluateTriggersAsync(evaluateTriggersAsync);

  // Apply global rate limiter to all API routes
  app.use('/api', globalApiLimiter);

  // Apply audit middleware to log all API changes
  app.use('/api', auditMiddleware);

  // Health check endpoints
  app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.get("/health/live", (req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.get("/health/ready", async (req, res) => {
    try {
      if (process.env.DATABASE_URL) {
        await db.execute(sql`SELECT 1`);
      }
      res.status(200).json({ 
        status: "ok",
        database: process.env.DATABASE_URL ? "connected" : "not configured"
      });
    } catch (error) {
      res.status(503).json({ 
        status: "error",
        database: "disconnected",
        message: error instanceof Error ? error.message : "Database connection failed"
      });
    }
  });

  app.get("/health/background-jobs", async (req, res) => {
    try {
      const { getBackgroundJobsStatus } = await import("./background-jobs");
      const status = getBackgroundJobsStatus();
      const allRunning = status.running && status.offlineCheckRunning && 
                         status.cleanupRunning && status.backupScheduled;
      
      res.status(allRunning ? 200 : 503).json({
        status: allRunning ? "ok" : "degraded",
        jobs: status
      });
    } catch (error) {
      res.status(500).json({ 
        status: "error",
        message: error instanceof Error ? error.message : "Failed to get background jobs status"
      });
    }
  });

  // Agent auto-update endpoints
  app.get("/api/agent/version", agentLimiter, async (req, res) => {
    try {
      const agentFilePath = path.join(PROJECT_ROOT, "monitoring_agent.py");
      
      // Check if file exists
      try {
        await fs.access(agentFilePath);
      } catch (error) {
        console.error("[Agent Version] monitoring_agent.py file not found at:", agentFilePath);
        return res.status(404).json({ message: "Agent file not found" });
      }

      // Read and parse version from file
      const fileContent = await fs.readFile(agentFilePath, "utf-8");
      const versionMatch = fileContent.match(/AGENT_VERSION\s*=\s*["']([^"']+)["']/);
      
      if (!versionMatch) {
        console.error("[Agent Version] AGENT_VERSION constant not found in monitoring_agent.py");
        return res.status(500).json({ message: "Version information not found" });
      }

      // Calculate SHA256 checksum
      const crypto = await import("crypto");
      const fileBuffer = await fs.readFile(agentFilePath);
      const checksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

      const version = versionMatch[1];
      res.json({ 
        version,
        checksum,
        size: fileBuffer.length,
        updatedAt: (await fs.stat(agentFilePath)).mtime.toISOString()
      });
    } catch (error) {
      console.error("[Agent Version] Failed to get agent version:", error);
      res.status(500).json({ message: "Failed to get agent version" });
    }
  });

  app.get("/api/agent/download", agentLimiter, async (req, res) => {
    try {
      const agentFilePath = path.join(PROJECT_ROOT, "monitoring_agent.py");
      
      // Check if file exists
      try {
        await fs.access(agentFilePath);
      } catch (error) {
        console.error("[Agent Download] monitoring_agent.py file not found at:", agentFilePath);
        return res.status(404).json({ message: "Agent file not found" });
      }

      // Set headers for file download
      res.setHeader("Content-Type", "text/x-python");
      res.setHeader("Content-Disposition", 'attachment; filename="monitoring_agent.py"');
      
      // Send file
      res.download(agentFilePath, "monitoring_agent.py", (error) => {
        if (error) {
          console.error("[Agent Download] Failed to download agent file:", error);
          if (!res.headersSent) {
            res.status(500).json({ message: "Failed to download agent file" });
          }
        }
      });
    } catch (error) {
      console.error("[Agent Download] Error downloading agent file:", error);
      if (!res.headersSent) {
        res.status(500).json({ message: "Failed to download agent file" });
      }
    }
  });

  // Endpoint для установочного скрипта агента
  const serveInstallScript = async (req: any, res: any) => {
    try {
      const installScriptPath = path.join(PROJECT_ROOT, "install-agent.sh");
      console.log("[Agent Install] Attempting to serve from:", installScriptPath);
      
      try {
        await fs.access(installScriptPath);
      } catch (error) {
        console.error("[Agent Install] File access failed at:", installScriptPath);
        console.error("[Agent Install] Error:", error instanceof Error ? error.message : error);
        return res.status(404).json({ message: "Install script not found" });
      }

      // Set proper headers for shell script
      res.setHeader("Content-Type", "application/x-sh");
      res.setHeader("Content-Disposition", 'attachment; filename="install-agent.sh"');
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.setHeader("Access-Control-Allow-Origin", "*");
      
      // Use sendFile for more reliable file serving
      console.log("[Agent Install] Serving file with sendFile:", installScriptPath);
      res.sendFile(installScriptPath);
    } catch (error) {
      console.error("[Agent Install] Error serving install script:", error instanceof Error ? error.message : error);
      console.error("[Agent Install] Full error:", error);
      if (!res.headersSent) {
        res.status(500).json({ message: "Failed to serve install script" });
      }
    }
  };

  // Два endpoint для установочного скрипта (для совместимости)
  // No rate limiting - these are critical for agent installation
  app.get("/agent/install.sh", serveInstallScript);
  app.get("/install-agent.sh", serveInstallScript);

  app.get("/agent/monitoring_agent.py", async (req, res) => {
    try {
      const agentFilePath = path.join(PROJECT_ROOT, "monitoring_agent.py");
      
      try {
        await fs.access(agentFilePath);
      } catch (error) {
        console.error("[Agent Script] monitoring_agent.py file not found at:", agentFilePath);
        return res.status(404).json({ message: "Agent script not found" });
      }

      res.setHeader("Content-Type", "text/x-python");
      res.setHeader("Content-Disposition", 'attachment; filename="monitoring_agent.py"');
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.setHeader("Access-Control-Allow-Origin", "*");
      
      console.log("[Agent Script] Serving file with sendFile:", agentFilePath);
      res.sendFile(agentFilePath);
    } catch (error) {
      console.error("[Agent Script] Error serving agent script:", error instanceof Error ? error.message : error);
      if (!res.headersSent) {
        res.status(500).json({ message: "Failed to serve agent script" });
      }
    }
  });

  app.get("/agent/version", agentLimiter, async (req, res) => {
    try {
      const agentFilePath = path.join(PROJECT_ROOT, "monitoring_agent.py");
      
      try {
        await fs.access(agentFilePath);
      } catch (error) {
        console.error("[Agent Version] monitoring_agent.py file not found at:", agentFilePath);
        return res.status(404).json({ message: "Agent file not found" });
      }

      const fileContent = await fs.readFile(agentFilePath, "utf-8");
      const versionMatch = fileContent.match(/AGENT_VERSION\s*=\s*["']([^"']+)["']/);
      
      if (!versionMatch) {
        return res.status(500).json({ message: "Version information not found" });
      }

      // Calculate SHA256 checksum
      const crypto = await import("crypto");
      const fileBuffer = await fs.readFile(agentFilePath);
      const checksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

      const version = versionMatch[1];
      const hubUrl = process.env.HUB_URL || `${req.protocol}://${req.get('host')}`;
      
      res.json({ 
        version,
        checksum,
        size: fileBuffer.length,
        download_url: `${hubUrl}/agent/monitoring_agent.py`,
        updatedAt: (await fs.stat(agentFilePath)).mtime.toISOString()
      });
    } catch (error) {
      console.error("[Agent Version] Failed to get agent version:", error);
      res.status(500).json({ message: "Failed to get agent version" });
    }
  });

  app.post("/api/agent/register", agentLimiter, async (req, res) => {
    try {
      const apiKey = req.headers["x-api-key"] as string;
      
      if (!apiKey) {
        console.error("[Agent Register] Missing API key in request");
        return res.status(401).json({ message: "Missing API key" });
      }

      console.log(`[Agent Register] Received registration request with API key: ${apiKey.substring(0, 10)}...`);

      const validatedData = agentRegisterSchema.parse(req.body);

      const server = await storage.getServerByApiKey(apiKey);
      
      if (!server) {
        console.error(`[Agent Register] Invalid API key: ${apiKey.substring(0, 10)}...`);
        return res.status(401).json({ message: "Invalid API key" });
      }

      console.log(`[Agent Register] Registering agent for server: ${server.name} (${server.id})`);
      console.log(`[Agent Register] Hostname: ${validatedData.hostname}, Internal IP: ${validatedData.internalIp || 'N/A'}, External IP: ${validatedData.externalIp || 'N/A'}`);

      await storage.updateServerMetadata(server.id, {
        hostname: validatedData.hostname,
        internalIp: validatedData.internalIp,
        externalIp: validatedData.externalIp,
        osInfo: validatedData.osInfo,
        cpuCores: validatedData.cpuCores,
        ramTotal: validatedData.ramTotal,
        diskTotal: validatedData.diskTotal,
        architecture: validatedData.architecture,
        agentVersion: validatedData.agentVersion,
      });

      await storage.updateServerStatus(server.id, "online", new Date());
      
      broadcastServerStatus(server.id, "online");

      console.log(`[Agent Register] Registration successful for server: ${server.name} (${server.id})`);

      res.json({
        success: true,
        serverId: server.id,
        config: {
          metricsInterval: 30,
        }
      });
    } catch (error) {
      console.error("[Agent Register] Failed to register agent:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid registration data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to register agent" });
    }
  });

  app.get("/api/servers/:id/agent-status", requireAuth, async (req, res) => {
    try {
      const server = await storage.getServer(req.params.id);
      
      if (!server) {
        return res.status(404).json({ message: "Server not found" });
      }

      const isConnected = getAgentConnectionStatus(server.id);
      const lastSeenDate = server.lastSeen ? new Date(server.lastSeen) : null;
      const now = new Date();
      
      let lastSeenAgo = null;
      if (lastSeenDate) {
        const diff = now.getTime() - lastSeenDate.getTime();
        const seconds = Math.floor(diff / 1000);
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);
        const days = Math.floor(hours / 24);
        
        if (days > 0) {
          lastSeenAgo = `${days} day${days > 1 ? 's' : ''} ago`;
        } else if (hours > 0) {
          lastSeenAgo = `${hours} hour${hours > 1 ? 's' : ''} ago`;
        } else if (minutes > 0) {
          lastSeenAgo = `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
        } else {
          lastSeenAgo = `${seconds} second${seconds !== 1 ? 's' : ''} ago`;
        }
      }

      res.json({
        serverId: server.id,
        serverName: server.name,
        status: server.status,
        lastSeen: server.lastSeen,
        lastSeenAgo,
        wsConnected: isConnected,
        hasApiKey: !!server.apiKey,
        hostname: server.hostname || null,
        internalIp: server.internalIp || null,
        externalIp: server.externalIp || null,
        osInfo: server.osInfo || null,
        agentVersion: server.agentVersion || null,
        diagnostics: {
          registrationComplete: !!(server.hostname && server.osInfo),
          ipsDetected: !!(server.internalIp || server.externalIp),
          recentActivity: lastSeenDate ? (now.getTime() - lastSeenDate.getTime() < 5 * 60 * 1000) : false,
        }
      });
    } catch (error) {
      console.error("[Agent Status] Failed to get agent status:", error);
      res.status(500).json({ message: "Failed to get agent status" });
    }
  });

  app.get("/api/servers/:id/agent/version", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "agent.get_version",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId
      });
    } catch (error) {
      console.error("Failed to get agent version:", error);
      res.status(500).json({ message: "Failed to get agent version" });
    }
  });

  app.post("/api/servers/:id/agent/check-update", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "agent.check_update",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId
      });
    } catch (error) {
      console.error("Failed to check agent update:", error);
      res.status(500).json({ message: "Failed to check agent update" });
    }
  });

  app.post("/api/servers/:id/agent/force-update", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "agent.force_update",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId
      });
    } catch (error) {
      console.error("Failed to force agent update:", error);
      res.status(500).json({ message: "Failed to force agent update" });
    }
  });

  app.get("/api/servers/:id/agent/update-status", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "agent.get_update_status",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId
      });
    } catch (error) {
      console.error("Failed to get agent update status:", error);
      res.status(500).json({ message: "Failed to get agent update status" });
    }
  });

  app.post("/api/agent/update-result", agentLimiter, async (req, res) => {
    try {
      const apiKey = req.headers["x-api-key"] as string;
      
      if (!apiKey) {
        return res.status(401).json({ message: "API key is required" });
      }

      const server = await storage.getServerByApiKey(apiKey);
      
      if (!server) {
        return res.status(404).json({ message: "Server not found" });
      }

      const { success, version, error } = req.body;

      if (success) {
        console.log(`[UPDATE] Agent ${server.name} successfully updated to ${version}`);
        await storage.clearPendingUpdate(server.id);
      } else {
        console.error(`[UPDATE] Agent ${server.name} failed to update: ${error}`);
        await storage.clearPendingUpdate(server.id);
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Failed to process update result:", error);
      res.status(500).json({ message: "Failed to process update result" });
    }
  });

  app.post("/api/servers/:id/trigger-update", requireAuth, async (req, res) => {
    try {
      const { version } = req.body;
      const serverId = req.params.id;
      
      const latestVersion = version || process.env.AGENT_VERSION || "1.6.0";
      
      await storage.triggerAgentUpdate(serverId, latestVersion);
      
      res.json({ 
        success: true,
        message: `Update to version ${latestVersion} triggered`,
        version: latestVersion
      });
    } catch (error) {
      console.error("Failed to trigger update:", error);
      res.status(500).json({ message: "Failed to trigger update" });
    }
  });

  app.post("/api/auth/login", loginLimiter, async (req, res) => {
    try {
      const validatedData = loginSchema.parse(req.body);
      const masterPassword = process.env.MASTER_PASSWORD;
      
      console.log('[AUTH] Master password from env:', masterPassword ? 'SET' : 'NOT SET');
      console.log('[AUTH] Received password:', validatedData.password);

      if (!masterPassword || validatedData.password !== masterPassword) {
        return res.status(401).json({ message: "Invalid credentials" });
      }

      req.session.userId = "admin";
      req.session.save((err) => {
        if (err) {
          return res.status(500).json({ message: "Session save error" });
        }
        res.json({ success: true, message: "Authenticated successfully", userId: "admin" });
      });
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid login data", error });
      }
      res.status(500).json({ message: "Login failed" });
    }
  });

  app.post("/api/auth/logout", async (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ message: "Logout failed" });
      }
      res.json({ success: true, message: "Logged out successfully" });
    });
  });

  app.get("/api/auth/session", async (req, res) => {
    if (req.session.userId) {
      res.json({ authenticated: true, userId: req.session.userId });
    } else {
      res.json({ authenticated: false });
    }
  });

  app.get("/api/notes", requireAuth, async (req, res) => {
    try {
      const notes = await storage.getNotes();
      res.json(notes);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch notes" });
    }
  });

  app.get("/api/notes/:id", requireAuth, async (req, res) => {
    try {
      const note = await storage.getNote(req.params.id);
      if (!note) {
        return res.status(404).json({ message: "Note not found" });
      }
      res.json(note);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch note" });
    }
  });

  app.post("/api/notes", requireAuth, async (req, res) => {
    try {
      console.log("Creating note with data:", JSON.stringify(req.body));
      
      // Sanitize content before validation to prevent XSS attacks
      if (req.body.content) {
        req.body.content = sanitizeHtml(req.body.content);
      }
      
      const validatedData = insertNoteSchema.parse(req.body);
      const note = await storage.createNote(validatedData);
      res.status(201).json(note);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        console.error("Validation error:", error);
        return res.status(400).json({ message: "Invalid note data", error });
      }
      console.error("Failed to create note:", error);
      res.status(500).json({ message: "Failed to create note" });
    }
  });

  app.patch("/api/notes/:id", requireAuth, async (req, res) => {
    try {
      // Sanitize content before validation to prevent XSS attacks
      if (req.body.content) {
        req.body.content = sanitizeHtml(req.body.content);
      }
      
      const validatedData = updateNoteSchema.parse(req.body);
      const note = await storage.updateNote(req.params.id, validatedData);
      if (!note) {
        return res.status(404).json({ message: "Note not found" });
      }
      res.json(note);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid note data" });
      }
      res.status(500).json({ message: "Failed to update note" });
    }
  });

  app.delete("/api/notes/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteNote(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Note not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete note" });
    }
  });

  app.post("/api/notes/:id/priority", requireAuth, async (req, res) => {
    try {
      const { level } = req.body;
      if (typeof level !== "number" || level < 0 || level > 3) {
        return res.status(400).json({ message: "Invalid priority level" });
      }
      const note = await storage.setPriorityLevel(req.params.id, level);
      if (!note) {
        return res.status(404).json({ message: "Note not found" });
      }
      res.json(note);
    } catch (error) {
      res.status(500).json({ message: "Failed to set priority level" });
    }
  });

  app.post("/api/notes/:id/move", requireAuth, async (req, res) => {
    try {
      const { categoryId, order } = req.body;
      if (typeof order !== "number") {
        return res.status(400).json({ message: "Invalid order" });
      }
      const note = await storage.moveNote(req.params.id, categoryId || null, order);
      if (!note) {
        return res.status(404).json({ message: "Note not found" });
      }
      res.json(note);
    } catch (error) {
      res.status(500).json({ message: "Failed to move note" });
    }
  });

  app.get("/api/categories", requireAuth, async (req, res) => {
    try {
      const categories = await storage.getCategories();
      res.json(categories);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch categories" });
    }
  });

  app.get("/api/categories/:id", requireAuth, async (req, res) => {
    try {
      const category = await storage.getCategory(req.params.id);
      if (!category) {
        return res.status(404).json({ message: "Category not found" });
      }
      res.json(category);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch category" });
    }
  });

  app.post("/api/categories", requireAuth, async (req, res) => {
    try {
      const validatedData = insertCategorySchema.parse(req.body);
      const category = await storage.createCategory(validatedData);
      res.status(201).json(category);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid category data", error });
      }
      res.status(500).json({ message: "Failed to create category" });
    }
  });

  app.patch("/api/categories/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateCategorySchema.parse(req.body);
      const category = await storage.updateCategory(req.params.id, validatedData);
      if (!category) {
        return res.status(404).json({ message: "Category not found" });
      }
      res.json(category);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid category data" });
      }
      res.status(500).json({ message: "Failed to update category" });
    }
  });

  app.delete("/api/categories/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteCategory(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Category not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete category" });
    }
  });

  app.get("/api/sites", requireAuth, async (req, res) => {
    try {
      const sites = await storage.getSites();
      res.json(sites);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch sites" });
    }
  });

  app.get("/api/sites/:id", requireAuth, async (req, res) => {
    try {
      const site = await storage.getSite(req.params.id);
      if (!site) {
        return res.status(404).json({ message: "Site not found" });
      }
      res.json(site);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch site" });
    }
  });

  app.post("/api/sites", requireAuth, async (req, res) => {
    try {
      const validatedData = insertSiteSchema.parse(req.body);
      if (validatedData.password && process.env.ENCRYPTION_KEY) {
        validatedData.password = encryptPassword(validatedData.password);
      }
      const site = await storage.createSite(validatedData);
      res.status(201).json(site);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid site data", error });
      }
      res.status(500).json({ message: "Failed to create site" });
    }
  });

  app.patch("/api/sites/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateSiteSchema.parse(req.body);
      if (validatedData.password && process.env.ENCRYPTION_KEY) {
        validatedData.password = encryptPassword(validatedData.password);
      }
      const site = await storage.updateSite(req.params.id, validatedData);
      if (!site) {
        return res.status(404).json({ message: "Site not found" });
      }
      res.json(site);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid site data" });
      }
      res.status(500).json({ message: "Failed to update site" });
    }
  });

  app.delete("/api/sites/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteSite(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Site not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete site" });
    }
  });

  app.get("/api/site-categories", requireAuth, async (req, res) => {
    try {
      const categories = await storage.getSiteCategories();
      res.json(categories);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch site categories" });
    }
  });

  app.get("/api/site-categories/:id", requireAuth, async (req, res) => {
    try {
      const category = await storage.getSiteCategory(req.params.id);
      if (!category) {
        return res.status(404).json({ message: "Site category not found" });
      }
      res.json(category);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch site category" });
    }
  });

  app.post("/api/site-categories", requireAuth, async (req, res) => {
    try {
      const validatedData = insertSiteCategorySchema.parse(req.body);
      const category = await storage.createSiteCategory(validatedData);
      res.status(201).json(category);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid site category data", error });
      }
      res.status(500).json({ message: "Failed to create site category" });
    }
  });

  app.patch("/api/site-categories/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateSiteCategorySchema.parse(req.body);
      const category = await storage.updateSiteCategory(req.params.id, validatedData);
      if (!category) {
        return res.status(404).json({ message: "Site category not found" });
      }
      res.json(category);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid site category data" });
      }
      res.status(500).json({ message: "Failed to update site category" });
    }
  });

  app.delete("/api/site-categories/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteSiteCategory(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Site category not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete site category" });
    }
  });

  app.get("/api/files", requireAuth, async (req, res) => {
    try {
      const { categoryId, autoCategory } = req.query;
      const files = await storage.getFiles(
        categoryId as string | null | undefined,
        autoCategory as string | null | undefined
      );
      res.json(files);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch files" });
    }
  });

  app.get("/api/files/:id", requireAuth, async (req, res) => {
    try {
      const file = await storage.getFile(req.params.id);
      if (!file) {
        return res.status(404).json({ message: "File not found" });
      }
      res.json(file);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch file" });
    }
  });


  app.get("/api/files/:id/archive-contents", requireAuth, async (req, res) => {
    try {
      const file = await storage.getFile(req.params.id);
      if (!file) {
        return res.status(404).json({ message: "File not found" });
      }

      if (file.autoCategory !== "archive") {
        return res.status(400).json({ message: "File is not an archive" });
      }

      if (file.type.includes("rar") || file.name.toLowerCase().endsWith(".rar")) {
        return res.status(400).json({ 
          message: "RAR archives are not supported. Please use ZIP format or extract and reupload files.",
          unsupported: true 
        });
      }

      const zip = new AdmZip(path.resolve(file.filePath));
      const zipEntries = zip.getEntries();

      const contents = zipEntries.map((entry: any) => ({
        name: entry.entryName,
        size: entry.header.size,
        compressedSize: entry.header.compressedSize,
        isDirectory: entry.isDirectory,
        date: entry.header.time,
      }));

      res.json(contents);
    } catch (error) {
      console.error("Archive contents error:", error);
      res.status(500).json({ message: "Failed to read archive contents" });
    }
  });

  app.get("/api/files/:id/text-content", requireAuth, async (req, res) => {
    try {
      const file = await storage.getFile(req.params.id);
      if (!file) {
        return res.status(404).json({ message: "File not found" });
      }

      if (file.autoCategory !== "text") {
        return res.status(400).json({ message: "File is not a text file" });
      }

      const content = fsSync.readFileSync(path.resolve(file.filePath), "utf-8");
      res.json({ content });
    } catch (error) {
      console.error("Text content error:", error);
      res.status(500).json({ message: "Failed to read text content" });
    }
  });

  app.put("/api/files/:id/text-content", requireAuth, async (req, res) => {
    try {
      const file = await storage.getFile(req.params.id);
      if (!file) {
        return res.status(404).json({ message: "File not found" });
      }

      if (file.autoCategory !== "text") {
        return res.status(400).json({ message: "File is not a text file" });
      }

      const { content } = req.body;
      if (typeof content !== "string") {
        return res.status(400).json({ message: "Content must be a string" });
      }

      fsSync.writeFileSync(path.resolve(file.filePath), content, "utf-8");
      res.json({ success: true });
    } catch (error) {
      console.error("Text content update error:", error);
      res.status(500).json({ message: "Failed to update text content" });
    }
  });

  app.post("/api/files", fileUploadLimiter, upload.single("file"), requireAuth, async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      const fileData = {
        name: req.file.originalname,
        size: req.file.size,
        type: req.file.mimetype,
        filePath: req.file.path,
        autoCategory: determineAutoCategory(req.file.mimetype),
        categoryId: req.body.categoryId || null,
      };

      const file = await storage.createFile(fileData);
      res.status(201).json(file);
    } catch (error) {
      console.error("File upload error:", error);
      res.status(500).json({ message: "Failed to upload file" });
    }
  });

  app.patch("/api/files/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateFileSchema.parse(req.body);
      const file = await storage.updateFile(req.params.id, validatedData);
      if (!file) {
        return res.status(404).json({ message: "File not found" });
      }
      res.json(file);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid file data" });
      }
      res.status(500).json({ message: "Failed to update file" });
    }
  });

  app.delete("/api/files/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteFile(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "File not found" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("File delete error:", error);
      res.status(500).json({ message: "Failed to delete file" });
    }
  });

  app.get("/api/files/:id/download", async (req, res) => {
    try {
      const file = await storage.getFile(req.params.id);
      
      if (!file) {
        return res.status(404).json({ message: "File not found" });
      }
      
      // Проверяем публичность ПЕРЕД проверкой авторизации
      // Если файл публичный - сразу отдаём, иначе требуем авторизацию
      if (file.isPublic) {
        // Публичный файл - отдаём без проверки авторизации
        const filePath = path.resolve(file.filePath);
        
        if (!fsSync.existsSync(filePath)) {
          return res.status(404).json({ message: "File not found on disk" });
        }
        
        res.setHeader("Content-Type", file.type);
        res.setHeader("Content-Disposition", `attachment; filename="${file.name}"`);
        return res.sendFile(filePath);
      }
      
      // Приватный файл - проверяем авторизацию
      // Возвращаем 404 для неавторизованных, чтобы избежать ID enumeration
      if (!(req as any).session || !(req as any).session.userId) {
        return res.status(404).json({ message: "File not found" });
      }
      
      const filePath = path.resolve(file.filePath);
      
      if (!fsSync.existsSync(filePath)) {
        return res.status(404).json({ message: "File not found on disk" });
      }
      
      res.setHeader("Content-Type", file.type);
      res.setHeader("Content-Disposition", `attachment; filename="${file.name}"`);
      res.sendFile(filePath);
    } catch (error) {
      console.error("File download error:", error);
      res.status(500).json({ message: "Failed to download file" });
    }
  });

  app.get("/api/file-categories", requireAuth, async (req, res) => {
    try {
      const categories = await storage.getFileCategories();
      res.json(categories);
    } catch (error) {
      console.error("[GET /api/file-categories] Error:", error);
      res.status(500).json({ message: "Failed to fetch file categories" });
    }
  });

  app.get("/api/file-categories/:id", requireAuth, async (req, res) => {
    try {
      const category = await storage.getFileCategory(req.params.id);
      if (!category) {
        return res.status(404).json({ message: "File category not found" });
      }
      res.json(category);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch file category" });
    }
  });

  app.post("/api/file-categories", requireAuth, async (req, res) => {
    try {
      const validatedData = insertFileCategorySchema.parse(req.body);
      const dataToStore: any = { ...validatedData };
      if (dataToStore.password && dataToStore.password.trim()) {
        const trimmedPassword = dataToStore.password.trim();
        dataToStore.password = await bcrypt.hash(trimmedPassword, 10);
      } else {
        delete dataToStore.password;
      }
      const category = await storage.createFileCategory(dataToStore);
      res.status(201).json(category);
    } catch (error) {
      console.error("[POST /api/file-categories] Error:", error);
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid file category data", error });
      }
      res.status(500).json({ message: "Failed to create file category" });
    }
  });

  app.patch("/api/file-categories/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateFileCategorySchema.parse(req.body);
      const dataToStore: any = { ...validatedData };
      if (dataToStore.password && dataToStore.password.trim()) {
        const trimmedPassword = dataToStore.password.trim();
        dataToStore.password = await bcrypt.hash(trimmedPassword, 10);
      } else if (dataToStore.password !== undefined) {
        delete dataToStore.password;
      }
      const category = await storage.updateFileCategory(req.params.id, dataToStore);
      if (!category) {
        return res.status(404).json({ message: "File category not found" });
      }
      res.json(category);
    } catch (error) {
      console.error("[PATCH /api/file-categories/:id] Error:", error);
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid file category data" });
      }
      res.status(500).json({ message: "Failed to update file category" });
    }
  });

  app.post("/api/file-categories/:id/verify-password", requireAuth, async (req, res) => {
    try {
      const { password } = req.body;
      if (!password) {
        return res.status(400).json({ message: "Password required" });
      }
      
      const category = await storage.getFileCategory(req.params.id);
      if (!category) {
        return res.status(404).json({ message: "File category not found" });
      }
      
      if (!category.password || category.password.trim() === '') {
        return res.json({ valid: true });
      }
      
      // Ensure password hash is valid
      if (typeof category.password !== 'string' || category.password.length < 20) {
        return res.json({ valid: false });
      }
      
      try {
        const isValid = await bcrypt.compare(password, category.password);
        res.json({ valid: isValid });
      } catch (bcryptError) {
        console.error(`Bcrypt error for category ${req.params.id}:`, bcryptError);
        res.json({ valid: false });
      }
    } catch (error) {
      console.error(`[verify-password] Error:`, error);
      res.status(500).json({ message: "Failed to verify password" });
    }
  });

  app.delete("/api/file-categories/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteFileCategory(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "File category not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete file category" });
    }
  });

  app.get("/api/servers", requireAuth, async (req, res) => {
    try {
      // Optimized: fetch servers and latest metrics with minimal queries (1-2 instead of N+1)
      const servers = await storage.getServers();
      
      // Fetch all latest metrics in a single query
      const serverIds = servers.map(s => s.id);
      const latestMetricsMap = await storage.getLatestMetricsForServers(serverIds);
      
      // Merge metrics with servers
      const serversWithMetrics = servers.map(server => ({
        ...server,
        latestMetric: latestMetricsMap.get(server.id) || null,
      }));
      
      res.json(serversWithMetrics);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch servers" });
    }
  });

  app.get("/api/servers/:id", requireAuth, async (req, res) => {
    try {
      const server = await storage.getServer(req.params.id);
      if (!server) {
        return res.status(404).json({ message: "Server not found" });
      }
      res.json(server);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch server" });
    }
  });

  app.post("/api/servers", requireAuth, async (req, res) => {
    try {
      const validatedData = insertServerSchema.parse(req.body);
      const server = await storage.createServer(validatedData);
      res.status(201).json(server);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid server data", error });
      }
      res.status(500).json({ message: "Failed to create server" });
    }
  });

  app.patch("/api/servers/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateServerSchema.parse(req.body);
      const server = await storage.updateServer(req.params.id, validatedData);
      if (!server) {
        return res.status(404).json({ message: "Server not found" });
      }
      res.json(server);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid server data" });
      }
      res.status(500).json({ message: "Failed to update server" });
    }
  });

  app.delete("/api/servers/:id", requireAuth, async (req, res) => {
    try {
      // Clear any pending trigger evaluations for this server (#33)
      evaluationQueues.delete(req.params.id);
      const deleted = await storage.deleteServer(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Server not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete server" });
    }
  });

  app.post("/api/servers/:id/regenerate-key", requireAuth, async (req, res) => {
    try {
      const server = await storage.regenerateApiKey(req.params.id);
      if (!server) {
        return res.status(404).json({ message: "Server not found" });
      }
      res.json(server);
    } catch (error) {
      res.status(500).json({ message: "Failed to regenerate API key" });
    }
  });

  app.get("/api/server-groups", requireAuth, async (req, res) => {
    try {
      const groups = await storage.getServerGroups();
      res.json(groups);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch server groups" });
    }
  });

  app.post("/api/server-groups", requireAuth, async (req, res) => {
    try {
      const validatedData = insertServerGroupSchema.parse(req.body);
      const group = await storage.createServerGroup(validatedData);
      res.status(201).json(group);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid server group data", error });
      }
      res.status(500).json({ message: "Failed to create server group" });
    }
  });

  app.patch("/api/server-groups/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateServerGroupSchema.parse(req.body);
      const group = await storage.updateServerGroup(req.params.id, validatedData);
      if (!group) {
        return res.status(404).json({ message: "Server group not found" });
      }
      res.json(group);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid server group data" });
      }
      res.status(500).json({ message: "Failed to update server group" });
    }
  });

  app.delete("/api/server-groups/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteServerGroup(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Server group not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete server group" });
    }
  });

  app.post("/api/server-groups/:id/apply-triggers", requireAuth, async (req, res) => {
    try {
      const { sourceServerId } = req.body;
      if (!sourceServerId || typeof sourceServerId !== 'string') {
        return res.status(400).json({ message: "sourceServerId is required" });
      }

      const targetGroupId = req.params.id;
      
      const sourceServer = await storage.getServer(sourceServerId);
      if (!sourceServer) {
        return res.status(404).json({ message: "Source server not found" });
      }

      const targetGroup = await storage.getServerGroup(targetGroupId);
      if (!targetGroup) {
        return res.status(404).json({ message: "Target group not found" });
      }

      await storage.copyTriggersToGroup(sourceServerId, targetGroupId);
      res.json({ success: true, message: "Triggers copied successfully to all servers in the group" });
    } catch (error) {
      if (error instanceof Error) {
        return res.status(400).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to apply triggers to group" });
    }
  });

  app.get("/api/servers/:id/tags", requireAuth, async (req, res) => {
    try {
      const tags = await storage.getServerTags(req.params.id);
      res.json(tags);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch server tags" });
    }
  });

  app.get("/api/servers/:id/uptime", requireAuth, async (req, res) => {
    try {
      const period = (req.query.period as string) || "7d";
      const validPeriods = ["7d", "30d"];
      
      if (!validPeriods.includes(period)) {
        return res.status(400).json({ message: "Invalid period. Must be one of: 7d, 30d" });
      }
      
      const uptime = await storage.getServerUptime(req.params.id, period);
      res.json(uptime);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch server uptime" });
    }
  });

  app.get("/api/servers/:id/extended-analytics", requireAuth, async (req, res) => {
    try {
      const period = (req.query.period as string) || "24h";
      const validPeriods = ["1h", "6h", "24h", "7d", "30d"];
      
      if (!validPeriods.includes(period)) {
        return res.status(400).json({ message: "Invalid period. Must be one of: 1h, 6h, 24h, 7d, 30d" });
      }
      
      const analytics = await storage.getExtendedAnalytics(req.params.id, period);
      res.json(analytics);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch extended analytics" });
    }
  });

  app.get("/api/analytics/top-problematic", requireAuth, async (req, res) => {
    try {
      const validatedParams = topProblematicQuerySchema.parse(req.query);
      const topServers = await storage.getTopProblematicServers(
        validatedParams.limit,
        validatedParams.period
      );
      res.json(topServers);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Invalid query parameters", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to fetch top problematic servers" });
    }
  });

  app.get("/api/tags", requireAuth, async (req, res) => {
    try {
      const tags = await storage.getAllTags();
      res.json(tags);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch tags" });
    }
  });

  app.get("/api/server-tags", requireAuth, async (req, res) => {
    try {
      const serverTags = await storage.getAllServerTags();
      res.json(serverTags);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch server tags" });
    }
  });

  app.post("/api/servers/:id/tags", requireAuth, async (req, res) => {
    try {
      const validatedData = insertServerTagSchema.parse({
        serverId: req.params.id,
        tag: req.body.tag,
      });
      const tag = await storage.createServerTag(validatedData);
      res.status(201).json(tag);
    } catch (error) {
      if (error instanceof Error && error.message === "Tag already exists for this server") {
        return res.status(409).json({ message: error.message });
      }
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid tag data", error });
      }
      res.status(500).json({ message: "Failed to create tag" });
    }
  });

  app.delete("/api/server-tags/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteServerTag(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Tag not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete tag" });
    }
  });

  app.post("/api/metrics", metricsLimiter, async (req, res) => {
    try {
      const apiKey = req.headers['x-api-key'] as string;
      if (!apiKey) {
        return res.status(401).json({ message: "API key required" });
      }

      const server = await storage.getServerByApiKey(apiKey);
      if (!server) {
        return res.status(401).json({ message: "Invalid API key" });
      }

      const validatedData = insertMetricSchema.parse(req.body);
      
      const metric = await storage.createMetric(server.id, validatedData);

      await storage.updateServerStatus(server.id, "online", new Date());

      broadcastMetrics(server.id, metric);
      broadcastServerStatus(server.id, "online");

      res.status(201).json(metric);

      setImmediate(async () => {
        await evaluateTriggersAsync(server.id, metric, server);
      });
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid metrics data", error });
      }
      console.error("Failed to create metric:", error);
      res.status(500).json({ message: "Failed to create metric" });
    }
  });

  app.get("/api/metrics", requireAuth, async (req, res) => {
    try {
      const querySchema = z.object({
        serverIds: z.string().transform(val => val.split(',')).or(z.array(z.string())),
        start: z.string().optional().transform(val => val ? new Date(parseInt(val)) : undefined),
        end: z.string().optional().transform(val => val ? new Date(parseInt(val)) : undefined),
        timeRange: z.enum(['1h', '6h', '24h', '7d', '30d']).optional(),
      });

      const validated = querySchema.parse(req.query);
      let { serverIds, start, end, timeRange } = validated;

      if (timeRange && !start && !end) {
        const now = new Date();
        end = now;
        
        switch (timeRange) {
          case '1h':
            start = new Date(now.getTime() - 60 * 60 * 1000);
            break;
          case '6h':
            start = new Date(now.getTime() - 6 * 60 * 60 * 1000);
            break;
          case '24h':
            start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
            break;
          case '7d':
            start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            break;
          case '30d':
            start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
            break;
        }
      }

      const metrics = await storage.getMetricsMultiServer(serverIds, start, end);
      res.json(metrics);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid query parameters", error });
      }
      res.status(500).json({ message: "Failed to fetch metrics" });
    }
  });

  app.get("/api/metrics/:serverId", requireAuth, async (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 1000);
      const offset = parseInt(req.query.offset as string) || 0;
      const metrics = await storage.getMetrics(req.params.serverId, limit, offset);
      res.json(metrics);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch metrics" });
    }
  });

  app.get("/api/metrics/aggregates/:serverId", requireAuth, async (req, res) => {
    try {
      const period = (req.query.period as string) || "1h";
      const validPeriods = ["1h", "6h", "24h", "7d", "30d"];
      
      if (!validPeriods.includes(period)) {
        return res.status(400).json({ message: "Invalid period. Must be one of: 1h, 6h, 24h, 7d, 30d" });
      }
      
      const aggregates = await storage.getMetricsAggregates(req.params.serverId, period);
      res.json(aggregates);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch metrics aggregates" });
    }
  });

  app.get("/api/metrics/heatmap/:serverId", requireAuth, async (req, res) => {
    try {
      const validated = heatmapQuerySchema.parse(req.query);
      const { metric, days } = validated;

      const now = new Date();
      const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      const endDate = now;

      const buckets = await storage.getHeatmapMetrics(req.params.serverId, metric, startDate, endDate);
      
      res.json({
        serverId: req.params.serverId,
        metric,
        buckets,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid query parameters", error });
      }
      res.status(500).json({ message: "Failed to fetch heatmap metrics" });
    }
  });

  app.get("/api/triggers/:serverId", requireAuth, async (req, res) => {
    try {
      const triggers = await storage.getTriggers(req.params.serverId);
      res.json(triggers);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch triggers" });
    }
  });

  app.post("/api/triggers", requireAuth, async (req, res) => {
    try {
      const validatedData = insertTriggerSchema.parse(req.body);
      const trigger = await storage.createTrigger(validatedData);
      res.status(201).json(trigger);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid trigger data", error });
      }
      res.status(500).json({ message: "Failed to create trigger" });
    }
  });

  app.patch("/api/triggers/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateTriggerSchema.parse(req.body);
      
      const existingTrigger = await storage.getTrigger(req.params.id);
      if (!existingTrigger) {
        return res.status(404).json({ message: "Trigger not found" });
      }
      
      const finalMetricType = validatedData.metricType ?? existingTrigger.metricType;
      if (finalMetricType === "process") {
        if ("processName" in validatedData) {
          if (!validatedData.processName || validatedData.processName.trim().length === 0) {
            return res.status(400).json({ 
              message: "Process name is required for process triggers" 
            });
          }
        } else if (!existingTrigger.processName || existingTrigger.processName.trim().length === 0) {
          return res.status(400).json({ 
            message: "Process name is required for process triggers" 
          });
        }
      }
      
      const trigger = await storage.updateTrigger(req.params.id, validatedData);
      if (!trigger) {
        return res.status(404).json({ message: "Trigger not found" });
      }
      res.json(trigger);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid trigger data" });
      }
      res.status(500).json({ message: "Failed to update trigger" });
    }
  });

  app.delete("/api/triggers/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteTrigger(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Trigger not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete trigger" });
    }
  });

  app.post("/api/triggers/:id/snooze", requireAuth, async (req, res) => {
    try {
      const { duration } = req.body;
      
      if (!duration || ![15, 30, 60, 120].includes(duration)) {
        return res.status(400).json({ message: "Invalid duration. Must be 15, 30, 60, or 120 minutes" });
      }

      const trigger = await storage.getTrigger(req.params.id);
      if (!trigger) {
        return res.status(404).json({ message: "Trigger not found" });
      }

      const now = new Date();
      const snoozedUntil = new Date(now.getTime() + duration * 60 * 1000);

      const updatedTrigger = await storage.updateTrigger(req.params.id, { snoozedUntil });
      res.json(updatedTrigger);
    } catch (error) {
      res.status(500).json({ message: "Failed to snooze trigger" });
    }
  });

  app.get("/api/alerts/:serverId", requireAuth, async (req, res) => {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 100;
      const alerts = await storage.getAlertHistory(req.params.serverId, limit);
      res.json(alerts);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch alert history" });
    }
  });

  app.get("/api/dashboard/widgets", requireAuth, async (req, res) => {
    try {
      const userId = (req as any).session?.userId || "admin";
      const widgets = await storage.getDashboardWidgets(userId);
      res.json(widgets);
    } catch (error) {
      res.status(500).json({ message: "Failed to fetch dashboard widgets" });
    }
  });

  app.post("/api/dashboard/widgets", requireAuth, async (req, res) => {
    try {
      const userId = (req as any).session?.userId || "admin";
      const validatedData = insertDashboardWidgetSchema.parse({
        ...req.body,
        userId,
      });
      const widget = await storage.createDashboardWidget(validatedData);
      res.status(201).json(widget);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid widget data", error });
      }
      res.status(500).json({ message: "Failed to create widget" });
    }
  });

  app.patch("/api/dashboard/widgets/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateDashboardWidgetSchema.parse(req.body);
      const widget = await storage.updateDashboardWidget(req.params.id, validatedData);
      if (!widget) {
        return res.status(404).json({ message: "Widget not found" });
      }
      res.json(widget);
    } catch (error) {
      if (error instanceof Error && error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid widget data" });
      }
      res.status(500).json({ message: "Failed to update widget" });
    }
  });

  app.delete("/api/dashboard/widgets/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteDashboardWidget(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Widget not found" });
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to delete widget" });
    }
  });

  app.post("/api/dashboard/widgets/reorder", requireAuth, async (req, res) => {
    try {
      const { widgets } = req.body;
      if (!Array.isArray(widgets)) {
        return res.status(400).json({ message: "Invalid reorder data" });
      }
      await storage.reorderDashboardWidgets(widgets);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ message: "Failed to reorder widgets" });
    }
  });

  /**
   * Enhanced Telegram Webhook Validation with HMAC Signature
   * 
   * Security Improvements:
   * 1. Timestamp validation prevents replay attacks - requests older than 5 minutes are rejected
   * 2. HMAC-SHA256 signature verification ensures request authenticity and integrity
   * 3. Signature includes timestamp + request body, preventing tampering
   * 
   * Backward Compatibility:
   * - Falls back to simple secret token validation if new headers are missing
   * - Logs deprecation warning when using legacy validation
   * 
   * @param req - Express request object
   * @param webhookSecret - Secret key for HMAC generation
   * @returns Object with validation result and error details
   */
  function validateTelegramWebhook(
    req: Request,
    webhookSecret: string
  ): { valid: boolean; error?: string; reason?: string; usingLegacy?: boolean } {
    const timestamp = req.headers["x-telegram-timestamp"] as string | undefined;
    const receivedSignature = req.headers["x-telegram-bot-api-secret-token"] as string | undefined;

    // Check if new enhanced validation headers are present
    if (timestamp && receivedSignature) {
      // 1. Validate timestamp to prevent replay attacks (reject requests older than 5 minutes)
      const requestTime = parseInt(timestamp, 10);
      if (isNaN(requestTime)) {
        return {
          valid: false,
          error: "Invalid timestamp format",
          reason: "Timestamp must be a valid Unix timestamp in milliseconds",
        };
      }

      const now = Date.now();
      const timeDiff = now - requestTime;
      const maxAge = 5 * 60 * 1000; // 5 minutes in milliseconds

      if (timeDiff > maxAge) {
        return {
          valid: false,
          error: "Timestamp expired",
          reason: `Request is ${Math.floor(timeDiff / 1000)}s old (max 300s allowed)`,
        };
      }

      if (timeDiff < 0) {
        return {
          valid: false,
          error: "Timestamp in future",
          reason: "Request timestamp is in the future - possible clock skew",
        };
      }

      // 2. Validate HMAC signature
      // Include timestamp and request body in HMAC calculation for tamper protection
      const bodyString = JSON.stringify(req.body);
      const dataToSign = `${timestamp}:${bodyString}`;
      
      const expectedSignature = crypto
        .createHmac("sha256", webhookSecret)
        .update(dataToSign)
        .digest("hex");

      // Constant-time comparison to prevent timing attacks
      const signaturesMatch = crypto.timingSafeEqual(
        Buffer.from(receivedSignature),
        Buffer.from(expectedSignature)
      );

      if (!signaturesMatch) {
        return {
          valid: false,
          error: "Invalid HMAC signature",
          reason: "Signature verification failed - request may be tampered",
        };
      }

      // Both timestamp and signature are valid
      return { valid: true };
    }

    // Backward compatibility: Fall back to legacy simple secret token validation
    // This is deprecated and should be replaced with HMAC validation
    if (receivedSignature) {
      console.warn(
        "[Telegram Webhook] DEPRECATED: Using legacy simple secret validation. " +
        "Please update webhook to include X-Telegram-Timestamp header for enhanced security."
      );

      if (receivedSignature === webhookSecret) {
        return { valid: true, usingLegacy: true };
      }

      return {
        valid: false,
        error: "Invalid secret token",
        reason: "Legacy secret token does not match (consider upgrading to HMAC validation)",
      };
    }

    // No authentication headers present
    return {
      valid: false,
      error: "Missing authentication headers",
      reason: "X-Telegram-Bot-Api-Secret-Token header is required",
    };
  }

  // Test Telegram notification endpoint
  app.post("/api/telegram/test", requireAuth, async (req, res) => {
    try {
      console.log("[Telegram Test] Test notification requested");
      const telegramConfig = getTelegramConfig();
      
      if (!telegramConfig) {
        console.error("[Telegram Test] Configuration not found");
        console.error("[Telegram Test] TELEGRAM_BOT_TOKEN set:", !!process.env.TELEGRAM_BOT_TOKEN);
        console.error("[Telegram Test] TELEGRAM_CHAT_ID set:", !!process.env.TELEGRAM_CHAT_ID);
        return res.status(400).json({ 
          success: false, 
          error: "config_missing",
          message: "Telegram не настроен. Проверьте переменные окружения TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID",
          details: {
            botTokenSet: !!process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN.trim() !== "",
            chatIdSet: !!process.env.TELEGRAM_CHAT_ID && process.env.TELEGRAM_CHAT_ID.trim() !== ""
          }
        });
      }

      console.log("[Telegram Test] Config found, validating token first...");
      console.log("[Telegram Test] Bot token length:", telegramConfig.botToken?.length || 0);
      console.log("[Telegram Test] Chat ID:", telegramConfig.chatId);

      const tokenValidation = await telegramService.validateToken(telegramConfig.botToken);
      if (!tokenValidation.valid) {
        console.error("[Telegram Test] Token validation failed:", tokenValidation.error);
        return res.status(400).json({
          success: false,
          error: "invalid_token",
          message: `Токен бота недействителен: ${tokenValidation.error}`,
          details: {
            botTokenLength: telegramConfig.botToken?.length || 0
          }
        });
      }

      console.log("[Telegram Test] Token valid, bot username:", tokenValidation.botUsername);
      console.log("[Telegram Test] Sending test message...");

      const testMessage = `🔔 <b>Тестовое уведомление</b>\n\nЭто тестовое сообщение от мониторинга.\nЕсли вы видите это сообщение, Telegram уведомления работают корректно!\n\nБот: @${tokenValidation.botUsername}\nВремя: ${new Date().toLocaleString("ru-RU")}`;
      
      const success = await telegramService.sendMessage(
        telegramConfig.botToken,
        telegramConfig.chatId,
        testMessage
      );

      if (success) {
        console.log("[Telegram Test] Test message sent successfully");
        res.json({ 
          success: true, 
          message: "Тестовое сообщение отправлено успешно",
          botUsername: tokenValidation.botUsername
        });
      } else {
        console.error("[Telegram Test] Failed to send test message");
        res.status(400).json({ 
          success: false,
          error: "send_failed", 
          message: "Не удалось отправить сообщение. Возможные причины:\n1. Неверный Chat ID\n2. Бот не добавлен в чат\n3. Пользователь не начал диалог с ботом (нужно отправить /start)",
          details: {
            botUsername: tokenValidation.botUsername,
            chatId: telegramConfig.chatId
          }
        });
      }
    } catch (error) {
      console.error("[Telegram Test] Error:", error);
      res.status(500).json({ 
        success: false,
        error: "internal_error",
        message: "Ошибка при отправке тестового сообщения: " + (error instanceof Error ? error.message : "Unknown error")
      });
    }
  });

  // Get Telegram configuration status
  app.get("/api/telegram/status", requireAuth, async (req, res) => {
    try {
      const telegramConfig = getTelegramConfig();
      
      if (!telegramConfig) {
        return res.json({ 
          configured: false,
          message: "Telegram не настроен. Установите TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID.",
          details: {
            botTokenSet: !!process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN.trim() !== "",
            chatIdSet: !!process.env.TELEGRAM_CHAT_ID && process.env.TELEGRAM_CHAT_ID.trim() !== ""
          }
        });
      }

      const tokenValidation = await telegramService.validateToken(telegramConfig.botToken);
      
      res.json({
        configured: true,
        enabled: telegramConfig.enabled,
        chatId: telegramConfig.chatId,
        botTokenConfigured: !!telegramConfig.botToken && telegramConfig.botToken.length > 0,
        botTokenValid: tokenValidation.valid,
        botUsername: tokenValidation.botUsername || null,
        tokenError: tokenValidation.error || null
      });
    } catch (error) {
      console.error("[Telegram Status] Error:", error);
      res.status(500).json({ configured: false, message: "Ошибка при проверке конфигурации" });
    }
  });

  app.post("/api/telegram/webhook", async (req, res) => {
    try {
      const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

      if (!webhookSecret) {
        console.error("[Telegram Webhook] TELEGRAM_WEBHOOK_SECRET not configured");
        return res.status(500).json({ message: "Webhook not configured" });
      }

      // Use enhanced validation with HMAC signature and timestamp
      const validationResult = validateTelegramWebhook(req, webhookSecret);

      if (!validationResult.valid) {
        await auditService.logAction(
          "system",
          "TELEGRAM_WEBHOOK_FAILED",
          "telegram",
          null,
          {
            error: validationResult.error,
            reason: validationResult.reason,
            ip: req.ip || "unknown",
            timestamp: req.headers["x-telegram-timestamp"] || "missing",
          },
          req
        );

        console.warn(
          `[Telegram Webhook] Validation failed from IP ${req.ip || "unknown"}: ` +
          `${validationResult.error} - ${validationResult.reason}`
        );

        return res.status(403).json({ 
          message: "Forbidden",
          error: validationResult.error,
          details: validationResult.reason,
        });
      }

      // Log if using legacy validation (for monitoring purposes)
      if (validationResult.usingLegacy) {
        console.warn(
          `[Telegram Webhook] Accepted request using LEGACY validation from IP ${req.ip || "unknown"}. ` +
          "Please upgrade to HMAC validation for better security."
        );
      }

      console.log("[Telegram Webhook] Received valid webhook update:", JSON.stringify(req.body, null, 2));
      
      res.status(200).json({ ok: true });
    } catch (error) {
      console.error("[Telegram Webhook] Error processing webhook:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get("/api/reminders", requireAuth, async (req, res) => {
    try {
      const userId = (req as any).session?.userId || "admin";
      const reminders = await storage.getReminders(userId);
      res.json(reminders);
    } catch (error) {
      console.error("Failed to get reminders:", error);
      res.status(500).json({ message: "Failed to get reminders" });
    }
  });

  app.get("/api/reminders/:id", requireAuth, async (req, res) => {
    try {
      const reminder = await storage.getReminder(req.params.id);
      if (!reminder) {
        return res.status(404).json({ message: "Reminder not found" });
      }
      res.json(reminder);
    } catch (error) {
      console.error("Failed to get reminder:", error);
      res.status(500).json({ message: "Failed to get reminder" });
    }
  });

  app.post("/api/reminders", requireAuth, async (req, res) => {
    try {
      const userId = (req as any).session?.userId || "admin";
      const validatedData = insertReminderSchema.parse({
        ...req.body,
        userId,
      });
      const reminder = await storage.createReminder(validatedData);
      res.status(201).json(reminder);
    } catch (error: any) {
      console.error("Failed to create reminder:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid reminder data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to create reminder" });
    }
  });

  app.patch("/api/reminders/:id", requireAuth, async (req, res) => {
    try {
      const validatedData = updateReminderSchema.parse(req.body);
      const reminder = await storage.updateReminder(req.params.id, validatedData);
      if (!reminder) {
        return res.status(404).json({ message: "Reminder not found" });
      }
      res.json(reminder);
    } catch (error: any) {
      console.error("Failed to update reminder:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid reminder data", errors: error.errors });
      }
      res.status(500).json({ message: "Failed to update reminder" });
    }
  });

  app.delete("/api/reminders/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteReminder(req.params.id);
      if (!deleted) {
        return res.status(404).json({ message: "Reminder not found" });
      }
      res.status(204).send();
    } catch (error) {
      console.error("Failed to delete reminder:", error);
      res.status(500).json({ message: "Failed to delete reminder" });
    }
  });

  app.post("/api/reminders/:id/snooze", requireAuth, async (req, res) => {
    try {
      const snoozeSchema = z.object({
        minutes: z.number().int().min(1).max(1440).default(10),
      });
      
      const validatedData = snoozeSchema.parse(req.body);

      const { reminderService } = await import("./services/ReminderService");
      const newTriggerDate = await reminderService.snoozeReminder(req.params.id, validatedData.minutes);
      
      res.json({ 
        success: true, 
        message: `Reminder snoozed for ${validatedData.minutes} minutes`,
        newTriggerDate 
      });
    } catch (error: any) {
      console.error("Failed to snooze reminder:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ message: "Invalid snooze duration. Must be between 1 and 1440 minutes (24 hours)", errors: error.errors });
      }
      if (error.message?.includes("not found")) {
        return res.status(404).json({ message: "Reminder not found" });
      }
      res.status(500).json({ message: "Failed to snooze reminder" });
    }
  });

  app.get("/api/audit-logs", requireAuth, async (req, res) => {
    try {
      const entity = req.query.entity as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;

      const filters = {
        entity,
        limit,
        offset,
      };

      const logs = await auditService.getAuditLogs(filters);
      res.json(logs);
    } catch (error) {
      console.error("Failed to fetch audit logs:", error);
      res.status(500).json({ message: "Failed to fetch audit logs" });
    }
  });

  app.post("/api/servers/:id/command", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { action, params } = req.body;

      if (!action) {
        return res.status(400).json({ message: "Action is required" });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action,
        params: params || {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to send command:", error);
      res.status(500).json({ message: "Failed to send command" });
    }
  });

  app.get("/api/servers/:id/docker/containers", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "docker.list_containers",
        params: { all: true },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get containers:", error);
      res.status(500).json({ message: "Failed to get containers" });
    }
  });

  app.post("/api/servers/:id/docker/container/:containerId", requireAuth, async (req, res) => {
    try {
      const { id: serverId, containerId } = req.params;
      const { action, params = {} } = req.body;

      if (!action) {
        return res.status(400).json({ 
          message: "Action is required in request body",
          error: "MISSING_ACTION"
        });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: `docker.${action}`,
        params: { containerId, ...params },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to execute Docker command:", error);
      res.status(500).json({ message: "Failed to execute Docker command" });
    }
  });

  app.post("/api/servers/:id/docker/:containerId/:action", requireAuth, async (req, res) => {
    try {
      const { id: serverId, containerId, action } = req.params;
      const params = req.body || {};

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: `docker.${action}`,
        params: { containerId, ...params },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to execute Docker command:", error);
      res.status(500).json({ message: "Failed to execute Docker command" });
    }
  });

  app.get("/api/servers/:id/docker/images", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "docker.list_images",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get Docker images:", error);
      res.status(500).json({ message: "Failed to get Docker images" });
    }
  });

  app.post("/api/servers/:id/docker/images/pull", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { image, tag } = req.body;

      if (!image) {
        return res.status(400).json({ message: "Image name is required" });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "docker.pull_image",
        params: { image, tag: tag || "latest" },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to pull Docker image:", error);
      res.status(500).json({ message: "Failed to pull Docker image" });
    }
  });

  app.delete("/api/servers/:id/docker/images/:imageId", requireAuth, async (req, res) => {
    try {
      const { id: serverId, imageId } = req.params;
      const { force } = req.body || {};

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "docker.remove_image",
        params: { imageId: decodeURIComponent(imageId), force: !!force },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to remove Docker image:", error);
      res.status(500).json({ message: "Failed to remove Docker image" });
    }
  });

  app.post("/api/servers/:id/docker/prune", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { images, containers, volumes } = req.body || {};

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "docker.prune",
        params: { 
          images: images !== false, 
          containers: containers !== false, 
          volumes: !!volumes 
        },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to prune Docker resources:", error);
      res.status(500).json({ message: "Failed to prune Docker resources" });
    }
  });

  app.get("/api/servers/:id/services", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "service.list",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get services:", error);
      res.status(500).json({ message: "Failed to get services" });
    }
  });

  app.post("/api/servers/:id/service/:serviceName/:action", requireAuth, async (req, res) => {
    try {
      const { id: serverId, serviceName, action } = req.params;

      const ALLOWED_SERVICE_ACTIONS = new Set(["start", "stop", "restart", "status", "enable", "disable"]);
      if (!ALLOWED_SERVICE_ACTIONS.has(action)) {
        return res.status(400).json({ message: `Invalid service action: ${action}` });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: `service.${action}`,
        params: { name: serviceName },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to execute service command:", error);
      res.status(500).json({ message: "Failed to execute service command" });
    }
  });

  app.get("/api/servers/:id/cron", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "cron.list",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get cron jobs:", error);
      res.status(500).json({ message: "Failed to get cron jobs" });
    }
  });

  app.post("/api/servers/:id/cron/add", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { schedule, command, comment } = req.body;

      if (!schedule || !command) {
        return res.status(400).json({ message: "Schedule and command are required" });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const cmd = {
        type: "command",
        commandId,
        action: "cron.add",
        params: { schedule, command, comment },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, cmd);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to add cron job:", error);
      res.status(500).json({ message: "Failed to add cron job" });
    }
  });

  app.delete("/api/servers/:id/cron/:jobId", requireAuth, async (req, res) => {
    try {
      const { id: serverId, jobId } = req.params;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "cron.delete",
        params: { jobId },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to delete cron job:", error);
      res.status(500).json({ message: "Failed to delete cron job" });
    }
  });

  // Edit cron job
  app.put("/api/servers/:id/cron/:jobId", requireAuth, async (req, res) => {
    try {
      const { id: serverId, jobId } = req.params;
      const { schedule, command, comment } = req.body;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const cmd = {
        type: "command",
        commandId,
        action: "cron.edit",
        params: { jobId, schedule, command, comment },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, cmd);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to edit cron job:", error);
      res.status(500).json({ message: "Failed to edit cron job" });
    }
  });

  // Enable cron job
  app.post("/api/servers/:id/cron/:jobId/enable", requireAuth, async (req, res) => {
    try {
      const { id: serverId, jobId } = req.params;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "cron.enable",
        params: { jobId },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to enable cron job:", error);
      res.status(500).json({ message: "Failed to enable cron job" });
    }
  });

  // Disable cron job
  app.post("/api/servers/:id/cron/:jobId/disable", requireAuth, async (req, res) => {
    try {
      const { id: serverId, jobId } = req.params;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "cron.disable",
        params: { jobId },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to disable cron job:", error);
      res.status(500).json({ message: "Failed to disable cron job" });
    }
  });

  // Run cron job immediately
  app.post("/api/servers/:id/cron/:jobId/run", requireAuth, async (req, res) => {
    try {
      const { id: serverId, jobId } = req.params;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "cron.run_now",
        params: { jobId },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to run cron job:", error);
      res.status(500).json({ message: "Failed to run cron job" });
    }
  });

  app.post("/api/servers/:id/system/:action", requireAuth, async (req, res) => {
    try {
      const { id: serverId, action } = req.params;
      const params = req.body || {};

      const ALLOWED_SYSTEM_ACTIONS = new Set(["reboot", "shutdown", "update", "info"]);
      if (!ALLOWED_SYSTEM_ACTIONS.has(action)) {
        return res.status(400).json({ message: `Invalid system action: ${action}` });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: `system.${action}`,
        params,
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to execute system command:", error);
      res.status(500).json({ message: "Failed to execute system command" });
    }
  });

  app.get("/api/servers/:id/processes", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const sortBy = req.query.sortBy as string || 'cpu';
      const sortOrder = req.query.sortOrder as string || 'desc';
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 0;
      const search = req.query.search as string || '';
      const statusFilter = req.query.statusFilter as string || 'all';

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "process.list",
        params: { sortBy, sortOrder, limit, search, statusFilter },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get processes:", error);
      res.status(500).json({ message: "Failed to get processes" });
    }
  });

  app.post("/api/servers/:id/process/kill", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { pid, signal = "TERM" } = req.body;

      if (!pid) {
        return res.status(400).json({ message: "PID is required" });
      }

      const pidNum = parseInt(pid, 10);
      if (!Number.isInteger(pidNum) || pidNum <= 0) {
        return res.status(400).json({ message: "PID must be a positive integer" });
      }

      const ALLOWED_SIGNALS = new Set(["TERM", "KILL", "HUP", "INT", "QUIT", "USR1", "USR2"]);
      if (!ALLOWED_SIGNALS.has(signal)) {
        return res.status(400).json({ message: `Invalid signal: ${signal}` });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "process.kill",
        params: { pid: pidNum, signal },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Kill command sent to agent"
      });
    } catch (error) {
      console.error("Failed to kill process:", error);
      res.status(500).json({ message: "Failed to kill process" });
    }
  });

  app.get("/api/servers/:id/ports", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "network.list_ports",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get ports:", error);
      res.status(500).json({ message: "Failed to get ports" });
    }
  });

  app.get("/api/servers/:id/connections", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "network.list_connections",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get connections:", error);
      res.status(500).json({ message: "Failed to get connections" });
    }
  });

  app.get("/api/servers/:id/logs", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const source = req.query.source as string || 'syslog';
      const level = req.query.level as string | undefined;
      const search = req.query.search as string | undefined;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "logs.read",
        params: { source, level, search, limit },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to read logs:", error);
      res.status(500).json({ message: "Failed to read logs" });
    }
  });

  app.get("/api/servers/:id/backups", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "backup.list",
        params: {},
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to get backup status:", error);
      res.status(500).json({ message: "Failed to get backup status" });
    }
  });

  app.get("/api/servers/:id/files", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const path = req.query.path as string || '/';

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "file.list",
        params: { path },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to list files:", error);
      res.status(500).json({ message: "Failed to list files" });
    }
  });

  app.post("/api/servers/:id/files/read", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { path, lines } = req.body;

      if (!path) {
        return res.status(400).json({ message: "File path is required" });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "file.read",
        params: { path, lines },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to read file:", error);
      res.status(500).json({ message: "Failed to read file" });
    }
  });

  app.post("/api/servers/:id/files/write", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { path, content } = req.body;

      if (!path || content === undefined) {
        return res.status(400).json({ message: "File path and content are required" });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const command = {
        type: "command",
        commandId,
        action: "file.write",
        params: { path, content },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, command);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to write file:", error);
      res.status(500).json({ message: "Failed to write file" });
    }
  });

  app.post("/api/servers/:id/shell/execute", requireAuth, async (req, res) => {
    try {
      const serverId = req.params.id;
      const { command, timeout } = req.body;

      if (!command) {
        return res.status(400).json({ message: "Command is required" });
      }

      if (!isAgentConnected(serverId)) {
        return res.status(503).json({ 
          message: "Agent is not connected",
          error: "AGENT_OFFLINE"
        });
      }

      const commandId = crypto.randomUUID();
      const cmd = {
        type: "command",
        commandId,
        action: "shell.execute",
        params: { command, timeout: timeout || 30 },
        timestamp: new Date().toISOString()
      };

      const sent = sendCommandToAgent(serverId, cmd);
      
      if (!sent) {
        return res.status(503).json({ 
          message: "Failed to send command to agent",
          error: "SEND_FAILED"
        });
      }

      res.json({ 
        success: true,
        commandId,
        message: "Command sent to agent"
      });
    } catch (error) {
      console.error("Failed to execute shell command:", error);
      res.status(500).json({ message: "Failed to execute shell command" });
    }
  });

  // Scripts endpoints
  
  // Public script download endpoint - MUST be defined BEFORE /:id route
  // to prevent Express from matching "UUID.sh" as ":id" parameter
  app.get("/api/scripts/:id.sh", asyncHandler(async (req, res) => {
    try {
      const scriptId = req.params.id;
      console.log(`[Scripts] Fetching public script: ${scriptId}`);
      
      let script;
      try {
        script = await storage.getScript(scriptId);
      } catch (dbError) {
        console.error(`[Scripts] Database error fetching script ${scriptId}:`, dbError);
        res.status(503).send("#!/bin/bash\necho 'Error: Database connection failed'\nexit 1");
        return;
      }
      
      if (!script) {
        console.log(`[Scripts] Script not found: ${scriptId}`);
        res.status(404).send("#!/bin/bash\necho 'Error: Script not found'\nexit 1");
        return;
      }
      
      if (!script.isPublic) {
        console.log(`[Scripts] Script is not public: ${scriptId}`);
        res.status(403).send("#!/bin/bash\necho 'Error: Script is not public'\nexit 1");
        return;
      }
      
      console.log(`[Scripts] Serving public script: ${script.name} (${scriptId})`);
      
      // Encode filename properly for HTTP headers (RFC 5987)
      // Fallback filename with ASCII-safe characters, and UTF-8 encoded version for modern clients
      const asciiFilename = script.name.replace(/[^\x20-\x7E]/g, '_') + '.sh';
      
      res.setHeader("Content-Type", "text/x-shellscript");
      res.setHeader("Content-Disposition", `inline; filename="${asciiFilename}"; filename*=UTF-8''${encodeURIComponent(`${script.name}.sh`)}`);
      res.send(script.content);
    } catch (error) {
      console.error("[Scripts] Failed to fetch script:", error instanceof Error ? error.message : String(error));
      if (error instanceof Error) {
        console.error("[Scripts] Error stack:", error.stack);
      }
      res.status(500).send("#!/bin/bash\necho 'Error: Failed to load script'\nexit 1");
    }
  }));

  app.get("/api/scripts", requireAuth, asyncHandler(async (req, res) => {
    const scripts = await storage.getScripts();
    res.json(scripts);
  }));

  app.post("/api/scripts", requireAuth, asyncHandler(async (req, res) => {
    const validatedData = insertScriptSchema.parse(req.body);
    const script = await storage.createScript(validatedData);
    res.status(201).json(script);
  }));

  app.get("/api/scripts/:id", requireAuth, asyncHandler(async (req, res) => {
    const script = await storage.getScript(req.params.id);
    if (!script) {
      throw new NotFoundError("Script not found");
    }
    res.json(script);
  }));

  app.patch("/api/scripts/:id", requireAuth, asyncHandler(async (req, res) => {
    const validatedData = updateScriptSchema.parse(req.body);
    const script = await storage.updateScript(req.params.id, validatedData);
    if (!script) {
      throw new NotFoundError("Script not found");
    }
    res.json(script);
  }));

  app.delete("/api/scripts/:id", requireAuth, asyncHandler(async (req, res) => {
    await storage.deleteScript(req.params.id);
    res.json({ success: true });
  }));

  app.post("/api/admin/run-aggregation", requireAuth, asyncHandler(async (req, res) => {
    await runMetricsAggregation();
    res.json({ success: true, message: "Metrics aggregation completed successfully" });
  }));

  app.use(errorHandler);

  const httpServer = createServer(app);

  return httpServer;
}
