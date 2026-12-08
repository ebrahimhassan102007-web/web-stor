import { defineConfig } from "drizzle-kit";
import { resolveDatabaseConnectionConfig } from "./src/lib/db/config";

// Schema generation does not need a database. Commands that do connect must
// explicitly select a PostgreSQL URL (and DATABASE_CA_CERT for non-loopback
// hosts); there is no PGlite or other fallback.
const selectedUrl =
  process.env.DRIZZLE_KIT_DATABASE_URL ?? process.env.DATABASE_URL;

function buildDbCredentials() {
  if (!selectedUrl) {
    return { url: "" };
  }
  const connectionConfig = resolveDatabaseConnectionConfig({
    DATABASE_URL: selectedUrl,
    DATABASE_CA_CERT: process.env.DATABASE_CA_CERT,
  });
  const parsed = new URL(connectionConfig.connectionString);
  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ""),
    port: parsed.port ? Number(parsed.port) : 5432,
    ...(parsed.username ? { user: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password
      ? { password: decodeURIComponent(parsed.password) }
      : {}),
    database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
    ssl: connectionConfig.ssl,
  };
}

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: buildDbCredentials(),
  strict: true,
  verbose: true,
});
