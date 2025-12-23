import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import session from "express-session";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { setupWebSocket, setStorage } from "./websocket";
import { sessionConfig } from "./session";
import { startBackgroundJobs, stopBackgroundJobs } from "./background-jobs";
import { validateEnvironment } from "./env-validation";
import { storage } from "./storage";
import { ensureDatabaseSchema } from "./db-init";

validateEnvironment();

const app = express();

// Trust proxy for secure cookies behind reverse proxy (nginx, etc.)
app.set("trust proxy", 1);

// CSP можно отключить через DISABLE_CSP=true для работы за reverse proxy
const cspEnabled = process.env.NODE_ENV === "production" && 
                   process.env.DISABLE_CSP !== "true";

if (cspEnabled) {
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],  // unsafe-inline для Vite chunks
        styleSrc: [
          "'self'", 
          "'unsafe-inline'", // Required for Tailwind CSS
          "https://fonts.googleapis.com"
        ],
        fontSrc: [
          "'self'",
          "https://fonts.googleapis.com",
          "https://fonts.gstatic.com"
        ],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: [
          "'self'",
          "ws:", // WebSocket for development fallback
          "wss:", // Secure WebSocket for production
        ],
        frameSrc: ["'none'"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    strictTransportSecurity: {
      maxAge: 31536000, // 1 year in seconds
      includeSubDomains: true,
      preload: true,
    },
    frameguard: {
      action: 'deny', // X-Frame-Options: DENY
    },
    xContentTypeOptions: true, // X-Content-Type-Options: nosniff
    xssFilter: true,
    referrerPolicy: {
      policy: 'strict-origin-when-cross-origin',
    },
  }));
} else {
  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  }));
}

if (process.env.NODE_ENV === "production") {
  app.use(compression());
}

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: false, limit: '10mb' }));
app.use(cookieParser());

app.use(session(sessionConfig));

// Add user to request from session for audit logging
app.use((req, res, next) => {
  if (req.session?.userId) {
    (req as any).user = {
      id: req.session.userId,
      username: 'admin' // Single-user system
    };
  }
  next();
});

// Skip WebSocket upgrade requests EARLY - before any other processing
app.use((req, res, next) => {
  if (req.headers.upgrade === 'websocket' || req.path.startsWith('/ws')) {
    log(`[Middleware] Skipping for WebSocket: ${req.path}`);
    return next();
  }
  next();
});

// Request logging middleware (production-safe: no response body logging)
app.use((req, res, next) => {
  const start = Date.now();
  
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (req.path.startsWith("/api")) {
      const logLine = `${req.method} ${req.path} ${res.statusCode} in ${duration}ms`;
      log(logLine);
    }
  });

  next();
});

(async () => {
  // Инициализация базы данных если используется PostgreSQL
  if (process.env.DATABASE_URL) {
    await ensureDatabaseSchema(process.env.DATABASE_URL);
  }

  const server = await registerRoutes(app);

  setStorage(storage);
  setupWebSocket(server);
  startBackgroundJobs();

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    
    if (status >= 500) {
      log(`Server error: ${message}`);
      if (err.stack) {
        log(err.stack);
      }
    }
  });

  // Skip WebSocket upgrade requests GLOBALLY - before any static handlers
  app.use((req, res, next) => {
    if (req.headers.upgrade === 'websocket' || req.path.startsWith('/ws')) {
      log(`[Middleware] Skipping static handler for WebSocket: ${req.path}`);
      return next();
    }
    next();
  });

  // Add caching headers for static assets in production
  if (app.get("env") !== "development") {
    app.use((req, res, next) => {
      if (req.path.match(/\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
        // Cache static assets for 1 year
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (req.path === '/' || req.path.endsWith('.html')) {
        // No cache for HTML files
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, async () => {
    log(`serving on port ${port}`);
    
    // importantly only setup vite in development and after
    // the server has started listening so HMR can detect the correct port
    if (app.get("env") === "development") {
      await setupVite(app, server);
      log(`Vite dev server initialized with HMR on port ${port}`);
    }
  });

  // Graceful shutdown handling
  const shutdown = async (signal: string) => {
    log(`${signal} received, shutting down gracefully...`);
    
    stopBackgroundJobs();
    
    server.close(() => {
      log("HTTP server closed");
      process.exit(0);
    });
    
    setTimeout(() => {
      log("Forcefully shutting down");
      process.exit(1);
    }, 10000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
})();
