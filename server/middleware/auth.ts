import type { Request, Response, NextFunction } from "express";
import { UnauthorizedError } from "../errors";

declare module 'express-session' {
  interface SessionData {
    userId: string;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    throw new UnauthorizedError();
  }
  next();
}
