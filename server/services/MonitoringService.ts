import type { IStorage } from "../storage";
import type { Server, InsertServer, UpdateServer, Metric, InsertMetric, Trigger, InsertTrigger, UpdateTrigger, AlertHistory } from "@shared/schema";

export class MonitoringService {
  constructor(private storage: IStorage) {}

  isWithinSchedule(schedule: string | null, now: Date = new Date()): boolean {
    if (!schedule) return true;

    try {
      const scheduleObj = JSON.parse(schedule);
      const currentDay = now.getDay(); // 0 = Sunday, 1 = Monday, etc.
      const currentHour = now.getHours();
      const currentMinute = now.getMinutes();
      const currentTime = currentHour * 60 + currentMinute;

      // Convert day from JavaScript format (0=Sunday) to our format (0=Monday)
      const dayOfWeek = currentDay === 0 ? 6 : currentDay - 1;

      switch (scheduleObj.type) {
        case "always":
          return true;

        case "working":
          if (!scheduleObj.days?.includes(dayOfWeek)) return false;
          const workStart = 9 * 60; // 09:00
          const workEnd = 18 * 60; // 18:00
          return currentTime >= workStart && currentTime < workEnd;

        case "night":
          if (!scheduleObj.days?.includes(dayOfWeek)) return false;
          const nightStart = 22 * 60; // 22:00
          const nightEnd = 6 * 60; // 06:00
          return currentTime >= nightStart || currentTime < nightEnd;

        case "weekend":
          return scheduleObj.days?.includes(dayOfWeek) || false;

        case "custom":
          if (!scheduleObj.days?.includes(dayOfWeek)) return false;
          if (!scheduleObj.start || !scheduleObj.end) return true;
          
          // Validate time format (HH:MM or H:MM)
          const timeRegex = /^([0-1]?[0-9]|2[0-3]):([0-5][0-9])$/;
          if (!timeRegex.test(scheduleObj.start) || !timeRegex.test(scheduleObj.end)) {
            console.error("[MonitoringService] Invalid time format in schedule:", { start: scheduleObj.start, end: scheduleObj.end });
            return true; // Skip invalid schedule, allow trigger to fire
          }
          
          const [startHour, startMin] = scheduleObj.start.split(':').map(Number);
          const [endHour, endMin] = scheduleObj.end.split(':').map(Number);
          const startTime = startHour * 60 + startMin;
          const endTime = endHour * 60 + endMin;

          if (startTime < endTime) {
            return currentTime >= startTime && currentTime < endTime;
          } else {
            return currentTime >= startTime || currentTime < endTime;
          }

        default:
          return true;
      }
    } catch (error) {
      console.error("[MonitoringService] Error parsing schedule:", error);
      return true;
    }
  }

  async getServers(): Promise<Server[]> {
    return this.storage.getServers();
  }

  async getServer(id: string): Promise<Server | undefined> {
    return this.storage.getServer(id);
  }

  async getServerByApiKey(apiKey: string): Promise<Server | undefined> {
    return this.storage.getServerByApiKey(apiKey);
  }

  async createServer(insertServer: InsertServer): Promise<Server> {
    return this.storage.createServer(insertServer);
  }

  async updateServer(id: string, updateServer: UpdateServer): Promise<Server | undefined> {
    return this.storage.updateServer(id, updateServer);
  }

  async deleteServer(id: string): Promise<boolean> {
    return this.storage.deleteServer(id);
  }

  async regenerateApiKey(serverId: string): Promise<Server | undefined> {
    return this.storage.regenerateApiKey(serverId);
  }

  async updateServerStatus(serverId: string, status: "online" | "offline", lastSeen?: Date): Promise<Server | undefined> {
    return this.storage.updateServerStatus(serverId, status, lastSeen ?? null);
  }

  async getMetrics(serverId: string, limit?: number): Promise<Metric[]> {
    return this.storage.getMetrics(serverId, limit);
  }

  async createMetric(serverId: string, insertMetric: InsertMetric): Promise<Metric> {
    return this.storage.createMetric(serverId, insertMetric);
  }

  async deleteOldMetrics(serverId: string, keepCount: number): Promise<number> {
    return this.storage.deleteOldMetrics(serverId, keepCount);
  }

  async getTriggers(serverId: string): Promise<Trigger[]> {
    return this.storage.getTriggers(serverId);
  }

  async getTrigger(id: string): Promise<Trigger | undefined> {
    return this.storage.getTrigger(id);
  }

  async createTrigger(insertTrigger: InsertTrigger): Promise<Trigger> {
    return this.storage.createTrigger(insertTrigger);
  }

  async updateTrigger(id: string, updateTrigger: UpdateTrigger): Promise<Trigger | undefined> {
    return this.storage.updateTrigger(id, updateTrigger);
  }

  async deleteTrigger(id: string): Promise<boolean> {
    return this.storage.deleteTrigger(id);
  }

  async getAlertHistory(serverId: string, limit?: number): Promise<AlertHistory[]> {
    return this.storage.getAlertHistory(serverId, limit);
  }

  async createAlertHistory(alert: any): Promise<AlertHistory> {
    return this.storage.createAlertHistory(alert);
  }

  private checkDockerContainerStatus(metric: Metric, containerId: string | null | undefined): number {
    if (!containerId) return 0;
    
    // Check in processMetrics for docker container status
    if (metric.processMetrics && Array.isArray(metric.processMetrics)) {
      const container = (metric.processMetrics as any[]).find(
        (proc: any) => proc.name === containerId || proc.pid?.toString() === containerId
      );
      if (container) {
        // Return 1 if running, 0 if not found or stopped
        return container.status === 'running' ? 1 : 0;
      }
    }
    
    // Fallback: check docker containers count (basic check)
    // If docker containers are running, return 1, otherwise 0
    return metric.dockerContainersRunning > 0 ? 1 : 0;
  }

  async evaluateTriggers(serverId: string, metric: Metric, server: Server, triggerCooldowns: Map<string, number>, triggerConditionMet: Map<string, number>): Promise<{ shouldAlert: boolean; trigger?: Trigger; currentValue?: number }[]> {
    const triggers = await this.getTriggers(serverId);
    const enabledTriggers = triggers.filter(t => t.enabled);
    const now = Date.now();
    const results = [];

    for (const trigger of enabledTriggers) {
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
        case "docker":
          currentValue = this.checkDockerContainerStatus(metric, trigger.dockerContainerId);
          break;
      }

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
        case "==":
          conditionMet = currentValue === trigger.threshold;
          break;
      }

      if (conditionMet) {
        const lastMetTime = triggerConditionMet.get(trigger.id) || 0;
        
        if (lastMetTime === 0) {
          triggerConditionMet.set(trigger.id, now);
        } else {
          const elapsedMs = now - lastMetTime;
          const requiredMs = trigger.duration * 1000;

          if (elapsedMs >= requiredMs) {
            const lastCooldown = triggerCooldowns.get(trigger.id) || 0;
            const cooldownMs = 5 * 60 * 1000;

            if (now - lastCooldown >= cooldownMs) {
              results.push({
                shouldAlert: true,
                trigger,
                currentValue,
              });
            }
          }
        }
      } else {
        triggerConditionMet.delete(trigger.id);
      }
    }

    return results;
  }
}
