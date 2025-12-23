export function validateEnvironment() {
  const errors: string[] = [];

  if (process.env.NODE_ENV === "production") {
    if (!process.env.DATABASE_URL) {
      errors.push("DATABASE_URL is required in production");
    }

    if (!process.env.SESSION_SECRET) {
      errors.push("SESSION_SECRET is required in production");
    }

    if (!process.env.ENCRYPTION_KEY) {
      errors.push("ENCRYPTION_KEY is required in production");
    }

    if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length < 32) {
      errors.push("SESSION_SECRET must be at least 32 characters long");
    }

    if (process.env.ENCRYPTION_KEY && process.env.ENCRYPTION_KEY.length < 32) {
      errors.push("ENCRYPTION_KEY must be at least 32 characters long");
    }
  }

  if (errors.length > 0) {
    console.error("\n❌ Environment validation failed:");
    errors.forEach(error => console.error(`  - ${error}`));
    console.error("\nGenerate secure keys with:");
    console.error('  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"\n');
    process.exit(1);
  }
}
