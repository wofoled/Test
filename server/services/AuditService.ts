import type { Request } from "express";
import type { IStorage } from "../storage";
import type { InsertAuditLog, AuditLog } from "@shared/schema";

export class AuditService {
  constructor(private storage: IStorage) {}

  async logAction(
    userId: string,
    action: string,
    entity: string,
    entityId: string | null,
    changes: any,
    req: Request
  ): Promise<AuditLog> {
    const ip = this.extractIP(req);
    const userAgent = req.headers["user-agent"] || undefined;

    const auditLog: InsertAuditLog = {
      userId,
      action,
      entity,
      entityId: entityId || undefined,
      changes: changes ? JSON.stringify(changes) : undefined,
      ip: ip || undefined,
      userAgent,
    };

    return await this.storage.createAuditLog(auditLog);
  }

  private extractIP(req: Request): string | null {
    const forwardedFor = req.headers["x-forwarded-for"];
    
    if (forwardedFor) {
      if (typeof forwardedFor === "string") {
        return forwardedFor.split(",")[0].trim();
      }
      return forwardedFor[0];
    }

    return req.ip || null;
  }

  async getAuditLogs(filters?: {
    userId?: string;
    entity?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLog[]> {
    return await this.storage.getAuditLogs(filters);
  }
}
