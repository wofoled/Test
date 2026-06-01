/**
 * TriggerEvaluationService — isolated trigger state and evaluation logic.
 *
 * By keeping all trigger-related Maps and the evaluation function here,
 * this module can be independently unit-tested without spinning up an
 * Express server or database (just provide mock storage / broadcast fns).
 */

import { sql } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { broadcastTriggerAlert } from "../websocket";
import { monitoringService } from "../services";
import { telegramService } from "./TelegramService";
import { getTelegramConfig } from "../utils/telegram-config";

// ─── Constants ────────────────────────────────────────────────────────────────

export const COOLDOWN_DURATION = 5 * 60 * 1000; // 5 minutes
export const MAP_CLEANUP_INTERVAL = 60 * 60 * 1000; // 1 hour

// ─── State Maps ───────────────────────────────────────────────────────────────

/**
 * SINGLE-INSTANCE LIMITATION WARNING:
 * These Maps store trigger state in-memory and are NOT shared across
 * multiple server instances.
 *
 * - triggerCooldowns: Tracks last alert time per trigger (prevents alert spam)
 * - triggerConditionMet: Tracks when a condition first became true
 * - activeAlerts: Tracks active alerts waiting for recovery notification
 * - evaluationQueues: Prevents race conditions for same-server evaluations
 *
 * On startup, triggerCooldowns and activeAlerts are rebuilt from the DB
 * (see initializeTriggerState). triggerConditionMet is intentionally ephemeral
 * (losing it resets duration tracking, not a critical safety issue).
 */
export const triggerCooldowns = new Map<string, number>();    // triggerId -> lastAlertTime (ms)
export const triggerConditionMet = new Map<string, number>(); // triggerId -> firstMetTime (ms)
export const activeAlerts = new Map<string, string>();        // triggerId -> alertId
export const evaluationQueues = new Map<string, Promise<void>>();

// ─── Periodic cleanup ─────────────────────────────────────────────────────────

setInterval(async () => {
  const now = Date.now();
  const oneHourAgo = now - MAP_CLEANUP_INTERVAL;
  let cooldownsCleaned = 0;
  let conditionMetCleaned = 0;
  let activeAlertsCleaned = 0;

  for (const [triggerId, timestamp] of Array.from(triggerCooldowns.entries())) {
    if (timestamp < oneHourAgo) {
      triggerCooldowns.delete(triggerId);
      cooldownsCleaned++;
    }
  }

  for (const [triggerId, timestamp] of Array.from(triggerConditionMet.entries())) {
    if (timestamp < oneHourAgo) {
      triggerConditionMet.delete(triggerId);
      conditionMetCleaned++;
    }
  }

  try {
    const oneHourAgoDate = new Date(oneHourAgo);
    const resolvedAlertIds = new Set<string>();
    const activeAlertIds = Array.from(activeAlerts.values());

    if (activeAlertIds.length > 0) {
      const alerts = await db.execute(
        sql`SELECT id FROM alert_history
            WHERE id = ANY(${activeAlertIds})
            AND resolved_at IS NOT NULL
            AND resolved_at < ${oneHourAgoDate}`
      );
      for (const row of alerts.rows) {
        resolvedAlertIds.add((row as any).id);
      }
      for (const [triggerId, alertId] of Array.from(activeAlerts.entries())) {
        if (resolvedAlertIds.has(alertId)) {
          activeAlerts.delete(triggerId);
          activeAlertsCleaned++;
        }
      }
    }
  } catch (error) {
    console.error("[TriggerEvaluation] Error cleaning activeAlerts:", error);
  }

  console.log(
    `[TriggerEvaluation] Maps cleaned - ` +
    `Cooldowns: ${cooldownsCleaned} deleted (${triggerCooldowns.size} remaining), ` +
    `ConditionMet: ${conditionMetCleaned} deleted (${triggerConditionMet.size} remaining), ` +
    `ActiveAlerts: ${activeAlertsCleaned} deleted (${activeAlerts.size} remaining), ` +
    `EvaluationQueues: ${evaluationQueues.size} active`
  );
}, MAP_CLEANUP_INTERVAL);

// ─── Startup state recovery ───────────────────────────────────────────────────

/**
 * Rebuild triggerCooldowns and activeAlerts from the database after restart.
 * Prevents duplicate alerts and missing recovery notifications across restarts.
 */
export async function initializeTriggerState(): Promise<void> {
  try {
    const allServers = await storage.getServers();
    for (const server of allServers) {
      const triggers = await storage.getTriggers(server.id);
      for (const trigger of triggers) {
        if (trigger.lastAlertSent) {
          const lastAlertMs = new Date(trigger.lastAlertSent).getTime();
          triggerCooldowns.set(trigger.id, lastAlertMs);
        }
      }
      const unresolved = await storage.getUnresolvedAlerts(server.id);
      for (const alert of unresolved) {
        if (alert.triggerId && !activeAlerts.has(alert.triggerId)) {
          activeAlerts.set(alert.triggerId, alert.id);
        }
      }
    }
    console.log(
      `[TriggerEvaluation] State rebuilt: ${triggerCooldowns.size} cooldowns, ${activeAlerts.size} active alerts`
    );
  } catch (err) {
    console.error("[TriggerEvaluation] Failed to rebuild state:", err);
  }
}

// ─── Core evaluation ──────────────────────────────────────────────────────────

async function evaluateTriggersInternal(serverId: string, metric: any, server: any): Promise<void> {
  try {
    const triggers = await storage.getTriggers(serverId);
    const enabledTriggers = triggers.filter(t => t.enabled);
    const now = Date.now();

    for (const trigger of enabledTriggers) {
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
          case ">":  conditionMet = currentValue > trigger.threshold; break;
          case ">=": conditionMet = currentValue >= trigger.threshold; break;
          case "<":  conditionMet = currentValue < trigger.threshold; break;
          case "<=": conditionMet = currentValue <= trigger.threshold; break;
          case "=":  conditionMet = currentValue === trigger.threshold; break;
        }
      }

      if (conditionMet) {
        const lastAlertTime = triggerCooldowns.get(trigger.id) || 0;
        const timeSinceLastAlert = now - lastAlertTime;
        const firstMetTime = triggerConditionMet.get(trigger.id);

        const shouldSendEscalation =
          trigger.escalationInterval && trigger.escalationInterval > 0 &&
          trigger.lastAlertSent &&
          (now - new Date(trigger.lastAlertSent).getTime()) >= (trigger.escalationInterval * 60 * 1000);

        if (!firstMetTime) {
          // Always start duration timer when condition first becomes true.
          // Cooldown only blocks the alert from being sent, not the tracking.
          triggerConditionMet.set(trigger.id, now);
        } else {
          const durationMs = trigger.duration * 60 * 1000;
          const conditionDuration = now - firstMetTime;

          if ((conditionDuration >= durationMs || shouldSendEscalation) && timeSinceLastAlert >= COOLDOWN_DURATION) {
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

              activeAlerts.set(trigger.id, alert.id);

              broadcastTriggerAlert(serverId, { trigger, currentValue, server });

              if (trigger.telegramEnabled) {
                console.log(`[TriggerEvaluation] Telegram alert for "${trigger.name}"...`);
                try {
                  const telegramConfig = getTelegramConfig();
                  if (telegramConfig) {
                    const message = telegramService.formatAlertMessage(
                      server.name, trigger.name, trigger.metricType, trigger.threshold, currentValue
                    );
                    const success = await telegramService.sendMessageWithRetry(
                      telegramConfig.botToken, telegramConfig.chatId, message
                    );
                    console.log(`[TriggerEvaluation] Telegram alert sent: ${success ? "OK" : "FAILED"}`);
                  } else {
                    console.warn("[TriggerEvaluation] Telegram config not found!");
                  }
                } catch (error) {
                  console.error("[TriggerEvaluation] Telegram alert error:", error);
                }
              }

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

        const activeAlertId = activeAlerts.get(trigger.id);
        if (activeAlertId && trigger.recoveryNotification) {
          try {
            await storage.updateAlertHistory(activeAlertId, { resolvedAt: new Date() });

            if (trigger.telegramEnabled) {
              console.log(`[TriggerEvaluation] Telegram recovery for "${trigger.name}"...`);
              try {
                const telegramConfig = getTelegramConfig();
                if (telegramConfig) {
                  const message = telegramService.formatRecoveryMessage(
                    server.name, trigger.name, trigger.metricType, trigger.threshold, currentValue
                  );
                  const success = await telegramService.sendMessageWithRetry(
                    telegramConfig.botToken, telegramConfig.chatId, message
                  );
                  console.log(`[TriggerEvaluation] Telegram recovery sent: ${success ? "OK" : "FAILED"}`);
                } else {
                  console.warn("[TriggerEvaluation] Telegram config not found for recovery!");
                }
              } catch (error) {
                console.error("[TriggerEvaluation] Telegram recovery error:", error);
              }
            }

            activeAlerts.delete(trigger.id);
          } catch (error) {
            console.error("[TriggerEvaluation] Recovery processing error:", error);
          }
        }
      }
    }
  } catch (error) {
    console.error("[TriggerEvaluation] Error evaluating triggers:", error);
  }
}

// ─── Queue-based public API ───────────────────────────────────────────────────

/**
 * Enqueue a trigger evaluation for a server.
 * Uses a per-server Promise chain to prevent concurrent evaluations
 * from the same server producing race conditions.
 */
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

// ─── Test helpers ─────────────────────────────────────────────────────────────

/** Reset all state — useful in unit tests. */
export function clearTriggerState(): void {
  triggerCooldowns.clear();
  triggerConditionMet.clear();
  activeAlerts.clear();
  evaluationQueues.clear();
}
