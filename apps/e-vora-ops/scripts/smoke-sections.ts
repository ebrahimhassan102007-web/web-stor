/**
 * Runtime smoke for the isolated E-VORA AI operations console.
 *
 * Opt-in (`SMOKE_DEPLOYMENT=1`), mirroring the storefront's postbuild smoke.
 * Requires no database, secrets or network beyond loopback: starts the built
 * `next start` server, fetches `/` and every local static asset it references,
 * and audits every in-page section/department link. Prints statuses only.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { auditConsoleHtml } from "../lib/console";

const require = createRequire(import.meta.url);
const PORT = Number(process.env.SMOKE_OPS_PORT ?? 4321);
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForServer(deadlineMs = 60_000): Promise<boolean> {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/`);
      if (response.status > 0) return true;
    } catch {
      /* not listening yet */
    }
    await delay(400);
  }
  return false;
}

async function main(): Promise<number> {
  if (process.env.SMOKE_DEPLOYMENT !== "1") {
    console.log("ops-smoke skipped (set SMOKE_DEPLOYMENT=1 to run it)");
    return 0;
  }

  const startedAt = Date.now();
  const failures: string[] = [];
  const results: Record<string, unknown> = {};

  const server = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(PORT)],
    { env: { ...process.env, NODE_ENV: "production" }, stdio: "ignore" },
  );

  try {
    if (!(await waitForServer())) {
      failures.push("server did not start");
      throw new Error("no server");
    }

    const response = await fetch(`${BASE}/`, { redirect: "manual" });
    results["/"] = response.status;
    if (response.status !== 200) failures.push(`/ -> ${response.status}`);

    // Security headers must be emitted by the running production server.
    const expectedHeaders: Record<string, string> = {
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-resource-policy": "same-origin",
      "x-permitted-cross-domain-policies": "none",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow",
    };
    const headerIssues: string[] = [];
    for (const [name, expected] of Object.entries(expectedHeaders)) {
      if (response.headers.get(name) !== expected) headerIssues.push(name);
    }
    if (!response.headers.get("strict-transport-security")?.includes("max-age=63072000")) {
      headerIssues.push("strict-transport-security");
    }
    if (!response.headers.get("permissions-policy")?.includes("camera=()")) {
      headerIssues.push("permissions-policy");
    }
    const csp = response.headers.get("content-security-policy") ?? "";
    for (const directive of [
      "default-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "upgrade-insecure-requests",
    ]) {
      if (!csp.includes(directive)) headerIssues.push(`csp:${directive.split(" ")[0]}`);
    }
    if (csp.includes("'unsafe-eval'") || /connect-src[^;]*\swss?:/.test(csp)) {
      headerIssues.push("csp:prod-relaxation");
    }
    if (response.headers.get("x-powered-by")) headerIssues.push("x-powered-by");
    results["security headers"] = headerIssues.length === 0 ? "ok" : headerIssues.join(",");
    if (headerIssues.length > 0) {
      failures.push(`missing or weak security headers: ${headerIssues.join(",")}`);
    }

    const html = await response.text();

    const audit = auditConsoleHtml(html);
    results["anchors"] = audit.anchorCount;
    results["missing anchor targets"] =
      audit.missingTargets.length === 0 ? "none" : audit.missingTargets.join(",");
    results["anchors without href"] = audit.anchorsWithoutHref;
    results["missing required ids"] =
      audit.missingRequiredIds.length === 0 ? "none" : audit.missingRequiredIds.join(",");
    results["external assets"] =
      audit.externalAssetUrls.length === 0 ? "none" : audit.externalAssetUrls.length;
    results["rtl arabic"] = audit.rtlArabic ? "ok" : "missing";

    if (!audit.rtlArabic) failures.push("document is not rendered as lang=ar dir=rtl");
    if (audit.anchorsWithoutHref > 0) failures.push(`${audit.anchorsWithoutHref} anchor(s) missing href`);
    if (audit.missingTargets.length > 0) {
      failures.push(`unresolved section links: ${audit.missingTargets.join(",")}`);
    }
    if (audit.missingRequiredIds.length > 0) {
      failures.push(`missing section/department ids: ${audit.missingRequiredIds.join(",")}`);
    }
    if (audit.externalAssetUrls.length > 0) {
      failures.push(`${audit.externalAssetUrls.length} external asset URL(s) rendered`);
    }

    const assetPaths = new Set<string>();
    for (const match of html.matchAll(/\s(?:src|href)="(\/_next\/static\/[^"]+)"/g)) {
      if (match[1]) assetPaths.add(match[1]);
    }
    let checkedAssets = 0;
    for (const assetPath of assetPaths) {
      const asset = await fetch(`${BASE}${assetPath}`);
      checkedAssets += 1;
      if (asset.status !== 200) {
        failures.push(`${assetPath.split("?")[0]} -> ${asset.status}`);
        continue;
      }
      if (assetPath.endsWith(".css")) {
        const css = await asset.text();
        if (/@import\s|https?:\/\//i.test(css)) {
          failures.push("served stylesheet references an external URL or @import");
        }
      }
    }
    results["static assets"] = `${checkedAssets} checked`;

    const providersHealth = await fetch(`${BASE}/api/health/providers`);
    results["/api/health/providers"] = providersHealth.status;
    if (providersHealth.status !== 200) {
      failures.push(`/api/health/providers -> ${providersHealth.status}`);
    } else {
      const data = (await providersHealth.json()) as {
        paidFallbackEnabled?: boolean;
        blockedProviders?: string[];
      };
      if (data.paidFallbackEnabled !== false || !data.blockedProviders?.includes("claude")) {
        failures.push("/api/health/providers failed free-only policy check");
      }
    }

    const opsState = await fetch(`${BASE}/api/ops/state`);
    results["/api/ops/state"] = opsState.status;
    if (opsState.status !== 200) {
      failures.push(`/api/ops/state -> ${opsState.status}`);
    }

    const employeePage = await fetch(`${BASE}/employee`);
    results["/employee"] = employeePage.status;
    if (employeePage.status !== 200) {
      failures.push(`/employee -> ${employeePage.status}`);
    }
  } catch {
    /* failures already recorded */
  } finally {
    server.kill("SIGKILL");
  }

  const report = { ok: failures.length === 0, results, failures, ms: Date.now() - startedAt };
  console.log(`ops-smoke ${JSON.stringify(report)}`);
  return report.ok ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "UnknownError";
    console.log(`ops-smoke ${JSON.stringify({ ok: false, error: name })}`);
    process.exit(1);
  });
