import { storage } from "../storage";
import { AuthService } from "./AuthService";
import { NotesService } from "./NotesService";
import { MonitoringService } from "./MonitoringService";
import { AuditService } from "./AuditService";
import { BackupService } from "./BackupService";
import { MetricsAggregationService } from "./MetricsAggregationService";

export const authService = new AuthService(storage);
export const notesService = new NotesService(storage);
export const monitoringService = new MonitoringService(storage);
export const auditService = new AuditService(storage);
export const backupService = new BackupService(storage);
export const metricsAggregationService = new MetricsAggregationService(storage);

export { AuthService, NotesService, MonitoringService, AuditService, BackupService, MetricsAggregationService };
