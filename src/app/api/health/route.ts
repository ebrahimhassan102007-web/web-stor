import type { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { jsonOk } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Deployment health probe.
 *
 * Answers one question that Vercel's own deployment status cannot: can this
 * deployment *actually* reach its database and serve a page? A READY
 * deployment whose DATABASE_URL points at a deleted or unreachable server
 * still shows "Ready" in the dashboard while every page returns 500.
 *
 * The response is deliberately information-free: no host, database name,
 * user, connection string, driver message, stack trace or secret — only a
 * boolean per dependency plus a coarse error class that is safe to publish
 * (`ENOTFOUND`, `ECONNREFUSED`, `28P01`, …). Operators read the detail from
 * the function logs, never from this endpoint.
 */
export async function GET(_req: NextRequest) {
  const startedAt = Date.now();
  let database: "ok" | "unavailable" = "ok";
  let code: string | null = null;

  try {
    await db.execute(sql`select 1`);
  } catch (error) {
    database = "unavailable";
    const candidate = (error as { code?: unknown }).code;
    code = typeof candidate === "string" ? candidate.slice(0, 8) : "ERROR";
    console.error("[health] database check failed", code);
  }

  return jsonOk(
    {
      service: "evora",
      database,
      code,
      latencyMs: Date.now() - startedAt,
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown",
    },
    { status: database === "ok" ? 200 : 503 },
  );
}
