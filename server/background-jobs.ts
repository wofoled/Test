import { storage } from "./storage";
import { broadcastServerStatus } from "./websocket";
import { log } from "./vite";
import { reminderService } from "./services/ReminderService";
import { backupService, metricsAggregationService } from "./services";
import { telegramService } from "./services/TelegramService";
import { getTelegramConfig } from "./utils/telegram-config";
import cron from "node-cron";

// Allow override via env (useful when agent metricsInterval > 5 min)
const OFFLINE_TIMEOUT = parseInt(process.env.OFFLINE_TIMEOUT_MS || "", 10) || 5 * 60 * 1000;
const CHECK_INTERVAL = 30 * 1000; // 30 seconds in milliseconds
const CLEANUP_INTERVAL = 15 * 60 * 1000; // 15 minutes in milliseconds
const METRICS_RETENTION_DAYS = parseInt(process.env.METRICS_RETENTION_DAYS || "30", 10);
const ALERT_HISTORY_RETENTION_DAYS = parseInt(process.env.ALERT_HISTORY_RETENTION_DAYS || "90", 10);
const AUDIT_LOGS_RETENTION_DAYS = parseInt(process.env.AUDIT_LOGS_RETENTION_DAYS || "180", 10);
const BACKUP_INTERVAL = process.env.BACKUP_INTERVAL || "0 2 * * *"; // Default: every day at 02:00

let intervalHandle: NodeJS.Timeout | null = null;
let cleanupIntervalHandle: NodeJS.Timeout | null = null;
let backupCronTask: ReturnType<typeof cron.schedule> | null = null;
let metricsAggregationCronTask: ReturnType<typeof cron.schedule> | null = null;

export interface BackgroundJobsStatus {
  running: boolean;
  offlineCheckRunning: boolean;
  cleanupRunning: boolean;
  backupScheduled: boolean;
  reminderServiceRunning: boolean;
  metricsAggregationScheduled: boolean;
}

export function getBackgroundJobsStatus(): BackgroundJobsStatus {
  return {
    running: intervalHandle !== null || cleanupIntervalHandle !== null,
    offlineCheckRunning: intervalHandle !== null,
    cleanupRunning: cleanupIntervalHandle !== null,
    backupScheduled: backupCronTask !== null,
    reminderServiceRunning: reminderService.isRunning(),
    metricsAggregationScheduled: metricsAggregationCronTask !== null,
  };
}

export async function checkOfflineServers(): Promise<void> {
  try {
    const servers = await storage.getServers();
    const now = Date.now();

    for (const server of servers) {
      // Only check servers that are currently online
      if (server.status === "online") {
        // If lastSeen is null/undefined OR if it's older than timeout, mark as offline
        if (!server.lastSeen || now - server.lastSeen.getTime() > OFFLINE_TIMEOUT) {
          await storage.updateServerStatus(server.id, "offline", server.lastSeen);
          broadcastServerStatus(server.id, "offline");
          
          if (!server.lastSeen) {
            log(`Server ${server.name} (${server.id}) marked as offline - no lastSeen timestamp`);
          } else {
            const timeSinceLastSeen = now - server.lastSeen.getTime();
            log(`Server ${server.name} (${server.id}) marked as offline - last seen ${Math.round(timeSinceLastSeen / 1000)}s ago`);
          }
        }
      }
    }
  } catch (error) {
    log(`Error checking offline servers: ${error}`);
  }
}

export async function cleanupOldMetrics(): Promise<void> {
  try {
    log("Starting metrics cleanup...");
    const servers = await storage.getServers();
    let totalDeleted = 0;
    
    const now = Date.now();
    const cutoffDate = new Date(now - METRICS_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    for (const server of servers) {
      const deleted = await storage.deleteMetricsByDate(server.id, cutoffDate);
      if (deleted > 0) {
        log(`Cleaned up ${deleted} old metrics for server ${server.name} (${server.id})`);
        totalDeleted += deleted;
      }
    }

    log(`Metrics cleanup completed - total ${totalDeleted} metrics deleted across ${servers.length} servers (retention: ${METRICS_RETENTION_DAYS} days, cutoff date: ${cutoffDate.toISOString()})`);
  } catch (error) {
    log(`Error during metrics cleanup: ${error}`);
  }
}

export async function cleanupOldRecords(): Promise<void> {
  try {
    log("Starting old records cleanup...");
    const now = Date.now();
    
    // Clean up alert history
    const alertCutoffDate = new Date(now - ALERT_HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const deletedAlerts = await storage.deleteAlertHistoryByDate(alertCutoffDate);
    if (deletedAlerts > 0) {
      log(`Cleaned up ${deletedAlerts} old alert history records (retention: ${ALERT_HISTORY_RETENTION_DAYS} days, cutoff: ${alertCutoffDate.toISOString()})`);
    }
    
    // Clean up audit logs
    const auditCutoffDate = new Date(now - AUDIT_LOGS_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const deletedAuditLogs = await storage.deleteAuditLogsByDate(auditCutoffDate);
    if (deletedAuditLogs > 0) {
      log(`Cleaned up ${deletedAuditLogs} old audit logs (retention: ${AUDIT_LOGS_RETENTION_DAYS} days, cutoff: ${auditCutoffDate.toISOString()})`);
    }
    
    log(`Old records cleanup completed - ${deletedAlerts} alerts + ${deletedAuditLogs} audit logs deleted`);
  } catch (error) {
    log(`Error during old records cleanup: ${error}`);
  }
}

export async function runBackupJob(): Promise<void> {
  try {
    log("Starting backup job...");
    const result = await backupService.runBackupJob();
    
    if (result.success) {
      if (!result.artifacts || result.artifacts.length === 0) {
        log(`Backup completed but returned no artifacts — treat result with caution`);
      } else {
        log(`Backup completed successfully: ${result.message}`);
        log(`Backup artifacts: ${result.artifacts.join(", ")}`);
      }
      
      // Send Telegram notification
      try {
        const telegramConfig = getTelegramConfig();
        
        if (telegramConfig) {
          const message = telegramService.formatBackupMessage(
            true,
            result.message,
            result.artifacts
          );
          
          await telegramService.sendMessageWithRetry(
            telegramConfig.botToken,
            telegramConfig.chatId,
            message
          );
        }
      } catch (error) {
        log(`Failed to send Telegram notification for successful backup: ${error}`);
      }
    } else {
      log(`Backup failed: ${result.message}`);
      
      // Send Telegram notification об ошибке
      try {
        const telegramConfig = getTelegramConfig();
        
        if (telegramConfig) {
          const message = telegramService.formatBackupMessage(
            false,
            result.message
          );
          
          await telegramService.sendMessageWithRetry(
            telegramConfig.botToken,
            telegramConfig.chatId,
            message
          );
        }
      } catch (error) {
        log(`Failed to send Telegram notification for failed backup: ${error}`);
      }
    }
  } catch (error) {
    log(`Error running backup job: ${error}`);
  }
}

export async function runMetricsAggregation(): Promise<void> {
  try {
    log("Starting metrics aggregation job...");
    await metricsAggregationService.aggregateAllServers();
    log("Metrics aggregation job completed successfully");
  } catch (error) {
    log(`Error running metrics aggregation job: ${error}`);
  }
}

export function scheduleMetricsAggregation(): void {
  if (metricsAggregationCronTask) {
    log("Metrics aggregation job already scheduled, skipping duplicate schedule");
    return;
  }

  try {
    metricsAggregationCronTask = cron.schedule("0 3 * * *", runMetricsAggregation);
    log("Metrics aggregation scheduled to run daily at 03:00");
  } catch (error) {
    log(`Error scheduling metrics aggregation: ${error}`);
  }
}

export function scheduleBackup(): void {
  // Guard against duplicate scheduling
  if (backupCronTask) {
    log("Backup job already scheduled, skipping duplicate schedule");
    return;
  }

  try {
    // Validate cron expression
    if (!cron.validate(BACKUP_INTERVAL)) {
      log(`Invalid backup interval: ${BACKUP_INTERVAL}, using default schedule`);
      backupCronTask = cron.schedule("0 2 * * *", runBackupJob);
    } else {
      backupCronTask = cron.schedule(BACKUP_INTERVAL, runBackupJob);
      log(`Backup scheduled with interval: ${BACKUP_INTERVAL}`);
    }
  } catch (error) {
    log(`Error scheduling backup: ${error}`);
  }
}

export function startBackgroundJobs(): void {
  log("Starting background jobs...");
  
  // Clear any existing intervals to prevent duplication
  if (intervalHandle) {
    clearInterval(intervalHandle);
  }
  if (cleanupIntervalHandle) {
    clearInterval(cleanupIntervalHandle);
  }
  if (backupCronTask) {
    backupCronTask.stop();
    backupCronTask = null;
  }
  if (metricsAggregationCronTask) {
    metricsAggregationCronTask.stop();
    metricsAggregationCronTask = null;
  }
  
  // Run immediately on startup
  checkOfflineServers().catch(err => log(`Error in initial checkOfflineServers: ${err}`));
  cleanupOldMetrics().catch(err => log(`Error in initial cleanupOldMetrics: ${err}`));
  cleanupOldRecords().catch(err => log(`Error in initial cleanupOldRecords: ${err}`));
  
  // Run metrics aggregation on startup (async, don't block)
  runMetricsAggregation().catch(err => {
    log(`Error running initial metrics aggregation: ${err}`);
  });
  
  // Start reminder service
  reminderService.start();
  
  // Schedule backup job
  scheduleBackup();
  
  // Schedule metrics aggregation job
  scheduleMetricsAggregation();
  
  // Then run every 30 seconds for offline check
  intervalHandle = setInterval(checkOfflineServers, CHECK_INTERVAL);
  
  // Run cleanup every 15 minutes
  cleanupIntervalHandle = setInterval(() => {
    cleanupOldMetrics();
    cleanupOldRecords();
  }, CLEANUP_INTERVAL);
  
  log(`Background jobs started - checking offline servers every ${CHECK_INTERVAL / 1000}s, cleaning up old records every ${CLEANUP_INTERVAL / 1000 / 60} minutes`);
}

export function stopBackgroundJobs(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
  if (cleanupIntervalHandle) {
    clearInterval(cleanupIntervalHandle);
    cleanupIntervalHandle = null;
  }
  if (backupCronTask) {
    backupCronTask.stop();
    backupCronTask = null;
  }
  if (metricsAggregationCronTask) {
    metricsAggregationCronTask.stop();
    metricsAggregationCronTask = null;
  }
  log("Background jobs stopped");
}
