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
