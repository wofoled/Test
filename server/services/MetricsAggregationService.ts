import type { IStorage } from "../storage";
import type { Metric, InsertAggregatedMetric } from "@shared/schema";

export class MetricsAggregationService {
  constructor(private storage: IStorage) {}

  private calculateAvg(values: number[]): number {
    if (values.length === 0) return 0;
    const sum = values.reduce((a, b) => a + b, 0);
    return sum / values.length;
  }

  private calculateMin(values: number[]): number {
    if (values.length === 0) return 0;
    return Math.min(...values);
  }

  private calculateMax(values: number[]): number {
    if (values.length === 0) return 0;
    return Math.max(...values);
  }

  async aggregateHourly(serverId: string, hourStart: Date): Promise<void> {
    const hourEnd = new Date(hourStart.getTime() + 60 * 60 * 1000);

    const existing = await this.storage.getAggregatedMetrics(serverId, "hourly", hourStart, hourEnd);
    if (existing.length > 0) {
      return;
    }

    const rawMetrics = await this.storage.getMetricsByDateRange(serverId, hourStart, hourEnd);
    
    if (rawMetrics.length === 0) {
      return;
    }

    const cpuValues = rawMetrics.map(m => m.cpuUsage);
    const ramValues = rawMetrics.map(m => m.ramUsed);
    const diskValues = rawMetrics.map(m => m.diskUsed);
    const networkRxValues = rawMetrics.map(m => m.networkRx);
    const networkTxValues = rawMetrics.map(m => m.networkTx);

    const aggregatedMetric: InsertAggregatedMetric = {
      serverId,
      periodType: "hourly",
      periodStart: hourStart,
      periodEnd: hourEnd,
      cpuAvg: this.calculateAvg(cpuValues),
      cpuMin: this.calculateMin(cpuValues),
      cpuMax: this.calculateMax(cpuValues),
      ramAvg: Math.round(this.calculateAvg(ramValues)),
      ramMin: Math.round(this.calculateMin(ramValues)),
      ramMax: Math.round(this.calculateMax(ramValues)),
      diskAvg: Math.round(this.calculateAvg(diskValues)),
      diskMin: Math.round(this.calculateMin(diskValues)),
      diskMax: Math.round(this.calculateMax(diskValues)),
      networkRxTotal: Math.round(networkRxValues.reduce((a, b) => a + b, 0)),
      networkTxTotal: Math.round(networkTxValues.reduce((a, b) => a + b, 0)),
      sampleCount: rawMetrics.length,
    };

    await this.storage.createAggregatedMetric(aggregatedMetric);
    
    const deletedCount = await this.storage.deleteMetricsByDateRange(serverId, hourStart, hourEnd);
    console.log(`Aggregated ${rawMetrics.length} metrics into hourly for server ${serverId}, deleted ${deletedCount} raw metrics`);
  }

  async aggregateDaily(serverId: string, dayStart: Date): Promise<void> {
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const existingDaily = await this.storage.getAggregatedMetrics(serverId, "daily", dayStart, dayEnd);
    if (existingDaily.length > 0) {
      return;
    }

    const hourlyAggregates = await this.storage.getAggregatedMetrics(serverId, "hourly", dayStart, dayEnd);
    
    if (hourlyAggregates.length === 0) {
      return;
    }

    const cpuAvgValues = hourlyAggregates.map(m => m.cpuAvg);
    const cpuMinValues = hourlyAggregates.map(m => m.cpuMin);
    const cpuMaxValues = hourlyAggregates.map(m => m.cpuMax);
    
    const ramAvgValues = hourlyAggregates.map(m => m.ramAvg);
    const ramMinValues = hourlyAggregates.map(m => m.ramMin);
    const ramMaxValues = hourlyAggregates.map(m => m.ramMax);
    
    const diskAvgValues = hourlyAggregates.map(m => m.diskAvg);
    const diskMinValues = hourlyAggregates.map(m => m.diskMin);
    const diskMaxValues = hourlyAggregates.map(m => m.diskMax);
    
    const networkRxTotalValues = hourlyAggregates.map(m => m.networkRxTotal);
    const networkTxTotalValues = hourlyAggregates.map(m => m.networkTxTotal);
    
    const totalSamples = hourlyAggregates.reduce((sum, m) => sum + m.sampleCount, 0);

    const aggregatedMetric: InsertAggregatedMetric = {
      serverId,
      periodType: "daily",
      periodStart: dayStart,
      periodEnd: dayEnd,
      cpuAvg: this.calculateAvg(cpuAvgValues),
      cpuMin: this.calculateMin(cpuMinValues),
      cpuMax: this.calculateMax(cpuMaxValues),
      ramAvg: Math.round(this.calculateAvg(ramAvgValues)),
      ramMin: Math.round(this.calculateMin(ramMinValues)),
      ramMax: Math.round(this.calculateMax(ramMaxValues)),
      diskAvg: Math.round(this.calculateAvg(diskAvgValues)),
      diskMin: Math.round(this.calculateMin(diskMinValues)),
      diskMax: Math.round(this.calculateMax(diskMaxValues)),
      networkRxTotal: Math.round(networkRxTotalValues.reduce((a, b) => a + b, 0)),
      networkTxTotal: Math.round(networkTxTotalValues.reduce((a, b) => a + b, 0)),
      sampleCount: totalSamples,
    };

    await this.storage.createAggregatedMetric(aggregatedMetric);
    console.log(`Aggregated ${hourlyAggregates.length} hourly metrics into daily for server ${serverId}`);
  }

  async aggregateOldMetrics(serverId: string): Promise<void> {
    const now = new Date();
    
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const CONCURRENCY = 5;

    const hourSlots: Date[] = [];
    for (let hour = new Date(thirtyDaysAgo); hour < oneDayAgo; hour = new Date(hour.getTime() + 60 * 60 * 1000)) {
      const hourStart = new Date(hour);
      hourStart.setMinutes(0, 0, 0);
      hourSlots.push(hourStart);
    }

    for (let i = 0; i < hourSlots.length; i += CONCURRENCY) {
      const batch = hourSlots.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(hourStart =>
        this.aggregateHourly(serverId, hourStart).catch(error =>
          console.error(`Error aggregating hourly metrics for server ${serverId} at ${hourStart.toISOString()}:`, error)
        )
      ));
    }

    const daySlots: Date[] = [];
    for (let day = new Date(thirtyDaysAgo); day < oneDayAgo; day = new Date(day.getTime() + 24 * 60 * 60 * 1000)) {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      daySlots.push(dayStart);
    }

    for (let i = 0; i < daySlots.length; i += CONCURRENCY) {
      const batch = daySlots.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(dayStart =>
        this.aggregateDaily(serverId, dayStart).catch(error =>
          console.error(`Error aggregating daily metrics for server ${serverId} on ${dayStart.toISOString()}:`, error)
        )
      ));
    }
  }

  async aggregateAllServers(): Promise<void> {
    const servers = await this.storage.getServers();
    console.log(`Starting metrics aggregation for ${servers.length} servers...`);
    
    for (const server of servers) {
      try {
        await this.aggregateOldMetrics(server.id);
      } catch (error) {
        console.error(`Error aggregating metrics for server ${server.id}:`, error);
      }
    }
    
    console.log("Metrics aggregation completed for all servers");
  }
}
