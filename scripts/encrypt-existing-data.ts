/**
 * Operator job for S-27 personal-data encryption.
 *
 * It converts legacy plaintext rows, re-seals values after a key rotation, and
 * reindexes email blind indexes after a blind-index key rotation. It prints
 * only counts and never prints a value, key or address.
 *
 *   npm run encrypt:data -- --seal --dry-run          # count, write nothing
 *   npm run encrypt:data -- --seal                    # convert legacy rows
 *   npm run encrypt:data -- --reseal                  # after FIELD_ENCRYPTION_KEY rotation
 *   npm run encrypt:data -- --reindex                 # after FIELD_BLIND_INDEX_KEY rotation
 *
 * Run it first against a restored, disposable copy. Production and remote
 * targets need the same explicit opt-ins as the migration runner.
 */
import "dotenv/config";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../src/lib/db/schema";
import { resolveDatabaseUrl } from "../src/lib/db/config";
import { resolveFieldKeyring } from "../src/lib/security/field-crypto";
import {
  reindexUserEmails,
  resealAllToActiveKey,
  sealAllLegacyData,
  type FieldDatabase,
  type JobReport,
} from "../src/lib/security/field-backfill";

const FLAGS = new Set(["--seal", "--reseal", "--reindex", "--dry-run"]);

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || host === "::1") return true;
  const octets = host.split(".");
  return (
    octets.length === 4 &&
    octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255) &&
    Number(octets[0]) === 127
  );
}

function batchSizeFromArgs(args: string[]): number {
  const raw = args.find((arg) => arg.startsWith("--batch-size="))?.slice("--batch-size=".length);
  if (raw === undefined) return 200;
  const size = Number(raw);
  if (!Number.isInteger(size) || size < 1 || size > 5000) throw new Error("--batch-size must be 1-5000");
  return size;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  for (const arg of args) {
    if (!FLAGS.has(arg) && !arg.startsWith("--batch-size=")) throw new Error(`Unknown option: ${arg}`);
  }
  const selected = ["--seal", "--reseal", "--reindex"].filter((flag) => args.includes(flag));
  if (selected.length !== 1) throw new Error("Choose exactly one of --seal, --reseal or --reindex");
  const dryRun = args.includes("--dry-run");

  const databaseUrl = resolveDatabaseUrl();
  const host = new URL(databaseUrl).hostname;
  if (!isLoopbackHost(host) && process.env.ALLOW_REMOTE_MIGRATION !== "YES") {
    throw new Error("Refusing a remote target. Set ALLOW_REMOTE_MIGRATION=YES only for the intended, restored copy.");
  }
  if (process.env.NODE_ENV === "production" && !dryRun) {
    if (process.env.ALLOW_PRODUCTION_MIGRATION !== "YES" || process.env.CONFIRM_PRODUCTION_BACKUP !== "YES") {
      throw new Error(
        "Production data conversion requires ALLOW_PRODUCTION_MIGRATION=YES and CONFIRM_PRODUCTION_BACKUP=YES after a verified backup and a restore rehearsal.",
      );
    }
  }

  // Fails with variable names only when the keys are missing or malformed.
  resolveFieldKeyring(process.env);

  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  const database = drizzle(pool, { schema }) as unknown as FieldDatabase;
  const options = { dryRun, batchSize: batchSizeFromArgs(args) };
  try {
    let reports: JobReport[];
    if (args.includes("--seal")) reports = await sealAllLegacyData(database, options);
    else if (args.includes("--reseal")) reports = await resealAllToActiveKey(database, options);
    else reports = [await reindexUserEmails(database, options)];

    for (const report of reports) {
      console.log(`[encrypt-data] ${report.job}: pending=${report.pending} changed=${report.changed}`);
    }
    console.log(dryRun ? "[encrypt-data] dry run complete; nothing was written." : "[encrypt-data] complete.");
  } finally {
    await pool.end();
  }
}

function safeDriverCode(error: unknown): string {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" && /^[A-Za-z0-9._-]{1,32}$/.test(code) ? code : "";
}

main().catch((error: unknown) => {
  // Name only: driver messages can embed bound parameters.
  console.error(
    "[encrypt-data] failed:",
    error instanceof Error ? error.name : "UnknownError",
    safeDriverCode(error),
  );
  process.exitCode = 1;
});
