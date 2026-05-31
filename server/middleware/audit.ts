import type { Request, Response, NextFunction } from "express";
import { auditService } from "../services";

interface AuthRequest extends Request {
  user?: {
    id: string;
    username: string;
  };
}

export const auditMiddleware = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const method = req.method;

  if (!["POST", "PATCH", "DELETE", "PUT"].includes(method)) {
    return next();
  }

  if (!req.user) {
    return next();
  }

  const originalJson = res.json.bind(res);

  res.json = function (body: any) {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      const path = req.path;
      const entity = extractEntityFromPath(path);
      const action = `${method} ${path}`;
      const entityId = extractEntityId(path, body);
      const MAX_AUDIT_BODY_SIZE = 10 * 1024; // 10 KB
      const rawChangesStr = JSON.stringify(req.body);
      const changes = rawChangesStr.length > MAX_AUDIT_BODY_SIZE
        ? `[body too large: ${rawChangesStr.length} bytes, omitted]`
        : req.body;

      auditService
        .logAction(req.user!.id, action, entity, entityId, changes, req)
        .catch((err) => {
          console.error("Failed to log audit:", err);
        });
    }

    return originalJson(body);
  };

  next();
};

function extractEntityFromPath(path: string): string {
  const match = path.match(/\/api\/([^\/]+)/);
  if (match) {
    return match[1];
  }
  return "unknown";
}

function extractEntityId(path: string, responseBody: any): string | null {
  const match = path.match(/\/api\/[^\/]+\/([^\/\?]+)/);
  if (match && match[1]) {
    return match[1];
  }

  if (responseBody && typeof responseBody === "object") {
    if (responseBody.id) {
      return responseBody.id;
    }
    if (Array.isArray(responseBody) && responseBody.length > 0 && responseBody[0].id) {
      return responseBody[0].id;
    }
  }

  return null;
}
