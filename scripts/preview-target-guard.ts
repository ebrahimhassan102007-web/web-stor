/**
 * Isolation check for the Preview migration workflow.
 *
 * Before any schema change runs, the workflow proves that the secret it holds
 * points at the expected Preview database: the expected host (set as a
 * non-secret environment variable), the expected database name, the direct
 * (non-pooled) endpoint, and no production markers. Only a boolean and short
 * reason codes are printed. The URL, host, user and password are never printed.
 */
import { pathToFileURL } from "node:url";

export type PreviewTargetResult = { ok: true } | { ok: false; reasons: string[] };

const PRODUCTION_MARKERS = /prod|production|main|live/i;

export function checkPreviewTarget(
  connectionString: string | undefined,
  expectedHost: string | undefined,
  expectedDatabase: string | undefined,
): PreviewTargetResult {
  const reasons: string[] = [];
  if (!connectionString) reasons.push("secret-missing");
  if (!expectedHost) reasons.push("expected-host-missing");
  if (!expectedDatabase) reasons.push("expected-database-missing");
  if (reasons.length > 0) return { ok: false, reasons };

  let url: URL;
  try {
    url = new URL(connectionString!);
  } catch {
    return { ok: false, reasons: ["secret-not-a-url"] };
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) reasons.push("not-postgres-scheme");
  if (url.hostname.toLowerCase() !== expectedHost!.trim().toLowerCase()) reasons.push("host-mismatch");
  if (url.hostname.includes("-pooler")) reasons.push("pooled-endpoint");
  if (decodeURIComponent(url.pathname.replace(/^\//, "")) !== expectedDatabase!.trim()) {
    reasons.push("database-mismatch");
  }
  if (PRODUCTION_MARKERS.test(url.hostname) || PRODUCTION_MARKERS.test(url.pathname)) {
    reasons.push("production-marker");
  }
  if (reasons.length > 0) return { ok: false, reasons };
  return { ok: true };
}

// CLI: exits 0 only when the target is the expected Preview database.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const result = checkPreviewTarget(
    process.env.DATABASE_URL,
    process.env.EXPECTED_PREVIEW_HOST,
    process.env.EXPECTED_PREVIEW_DATABASE,
  );
  console.log(`preview-target ${JSON.stringify(result.ok ? { ok: true } : { ok: false, reasons: result.reasons })}`);
  process.exit(result.ok ? 0 : 1);
}
