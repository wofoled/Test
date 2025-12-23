import { createWriteStream } from 'fs';
import { join } from 'path';
import { mkdir } from 'fs/promises';

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

interface LogEntry {
  timestamp: string;
  level: string;
  message: string;
  context?: any;
}

class Logger {
  private level: LogLevel;
  private logStream?: ReturnType<typeof createWriteStream>;

  constructor() {
    const levelStr = process.env.LOG_LEVEL || 'INFO';
    this.level = LogLevel[levelStr as keyof typeof LogLevel] || LogLevel.INFO;

    if (process.env.NODE_ENV === 'production' && process.env.LOG_DIR) {
      this.initializeLogStream();
    }
  }

  private async initializeLogStream() {
    try {
      const logDir = process.env.LOG_DIR || join(process.cwd(), 'logs');
      await mkdir(logDir, { recursive: true });
      const logFile = join(logDir, `app-${new Date().toISOString().split('T')[0]}.log`);
      this.logStream = createWriteStream(logFile, { flags: 'a' });
    } catch (error) {
      console.error('[Logger] Failed to initialize log stream:', error);
    }
  }

  private log(level: LogLevel, message: string, context?: any): void {
    if (level < this.level) return;

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level: LogLevel[level],
      message,
      ...(context && { context }),
    };

    const logLine = JSON.stringify(entry);

    if (this.logStream) {
      this.logStream.write(logLine + '\n');
    } else {
      console.log(logLine);
    }
  }

  debug(message: string, context?: any): void {
    this.log(LogLevel.DEBUG, message, context);
  }

  info(message: string, context?: any): void {
    this.log(LogLevel.INFO, message, context);
  }

  warn(message: string, context?: any): void {
    this.log(LogLevel.WARN, message, context);
  }

  error(message: string, context?: any): void {
    this.log(LogLevel.ERROR, message, context);
  }

  close(): void {
    if (this.logStream) {
      this.logStream.end();
    }
  }
}

export const logger = new Logger();
