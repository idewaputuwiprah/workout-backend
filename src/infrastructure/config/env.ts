export interface EnvConfig {
  databaseUrl: string | undefined;
}

export function readEnv(): EnvConfig {
  const databaseUrl = process.env.DATABASE_URL?.trim() || undefined;
  const vercelEnv = process.env.VERCEL_ENV?.trim() || undefined;

  if (vercelEnv === "production" && !databaseUrl) {
    throw new Error("DATABASE_URL is required when VERCEL_ENV=production");
  }

  return { databaseUrl };
}
