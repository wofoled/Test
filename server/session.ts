import session from "express-session";
import createMemoryStore from "memorystore";
import connectPgSimple from "connect-pg-simple";
import pg from "pg";

const MemoryStore = createMemoryStore(session);
const PgSession = connectPgSimple(session);

function createSessionStore() {
  if (process.env.DATABASE_URL) {
    console.log('[Session] Using PostgreSQL session store');
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
    });
    
    return new PgSession({
      pool,
      tableName: 'sessions',
      createTableIfMissing: true,
    });
  }
  
  console.log('[Session] Using in-memory session store (development only)');
  return new MemoryStore({
    checkPeriod: 86400000, // 24 hours
  });
}

export const sessionStore = createSessionStore();

export const sessionConfig: session.SessionOptions = {
  secret: process.env.SESSION_SECRET || (process.env.NODE_ENV === "production" ? (() => {
    throw new Error("SESSION_SECRET environment variable is required in production");
  })() : "dev-secret-change-for-production"),
  resave: false,
  saveUninitialized: false,
  store: sessionStore,
  cookie: {
    httpOnly: true,
    // Используйте secure только если явно указано USE_SECURE_COOKIES=true
    // Это важно при работе за reverse proxy (nginx) без HTTPS на backend
    secure: process.env.USE_SECURE_COOKIES === "true",
    // lax более совместим с reverse proxy, чем strict
    sameSite: process.env.NODE_ENV === "production" ? "lax" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    domain: process.env.COOKIE_DOMAIN,
  },
};
