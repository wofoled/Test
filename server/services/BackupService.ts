import { exec } from "child_process";
import { existsSync, chmodSync } from "fs";
import path from "path";
import type { IStorage } from "../storage";
import type { InsertAuditLog } from "@shared/schema";

export interface BackupResult {
  success: boolean;
  message: string;
  artifacts?: string[];
}

export class BackupService {
  private scriptPath: string;
  private timeoutMs: number = 5 * 60 * 1000; // 5 minutes

  constructor(private storage: IStorage) {
    this.scriptPath = path.join(process.cwd(), "server", "scripts", "backup.sh");
  }

  async runBackupJob(): Promise<BackupResult> {
    try {
      // Check if backup script exists
      if (!existsSync(this.scriptPath)) {
        const errorMsg = `Backup script not found at ${this.scriptPath}`;
        await this.logBackupAction("error", { error: errorMsg });
        return {
          success: false,
          message: errorMsg,
        };
      }

      // Ensure script is executable
      try {
        chmodSync(this.scriptPath, 0o755);
      } catch (err) {
        console.warn(`Warning: Could not set execute permissions on backup script: ${err}`);
      }

      // Run the backup script
      const result = await this.executeBackupScript();

      // Log the result
      await this.logBackupAction(result.success ? "success" : "error", {
        message: result.message,
        artifacts: result.artifacts,
      });

      return result;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      await this.logBackupAction("error", { error: errorMsg });
      return {
        success: false,
        message: `Backup failed: ${errorMsg}`,
      };
    }
  }

  private executeBackupScript(): Promise<BackupResult> {
    return new Promise((resolve, reject) => {
      // Try bash first, fall back to sh
      const command = `bash "${this.scriptPath}" 2>/dev/null || sh "${this.scriptPath}"`;
      
      const childProcess = exec(command, {
        env: { ...process.env },
        timeout: this.timeoutMs,
        shell: '/bin/sh',
      }, (error, stdout, stderr) => {
        if (error && error.code !== 0) {
          // For shell scripts that exit with non-zero code
          resolve({
            success: false,
            message: stderr.trim() || `Backup script failed: ${error.message}`,
          });
          return;
        }

        // Parse artifacts from stdout — only lines that look like absolute file paths
        const artifacts = stdout
          .split("\n")
          .filter((line) => {
            const trimmed = line.trim();
            return trimmed.length > 0 && trimmed.startsWith('/');
          });

        resolve({
          success: true,
          message: stdout.trim() || "Backup completed successfully",
          artifacts: artifacts.length > 0 ? artifacts : undefined,
        });
      });

      // Handle timeout
      childProcess.on("error", (err: Error) => {
        reject(err);
      });
    });
  }

  private async logBackupAction(action: string, changes: any): Promise<void> {
    try {
      // Create audit log for backup action
      // Using system user ID since this is a background job
      const auditLog: InsertAuditLog = {
        userId: "system",
        action,
        entity: "backup",
        entityId: undefined,
        changes: JSON.stringify(changes),
        ip: undefined,
        userAgent: "BackgroundJob",
      };

      await this.storage.createAuditLog(auditLog);
    } catch (error) {
      // Silently fail audit logging to not break backup process
      console.error("Failed to log backup action:", error);
    }
  }
}
