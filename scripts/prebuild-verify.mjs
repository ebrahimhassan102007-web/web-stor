/**
 * Runs deployment probes immediately before `npm run build`.
 *
 * Why a hook and not a custom build command: Vercel applies a project's Build
 * Command to dashboard and Git-triggered deployments, but a deployment created
 * through the API runs the framework default (`npm run build`), so a build
 * command is not a reliable place for a safety check. npm always runs
 * `prebuild` before `build`, whichever path started it.
 *
 * Why flags: the checks need a reachable, seeded database. Continuous
 * integration, a contributor's laptop and any project that has not opted in must
 * keep building without one, so the default is a no-op.
 *
 *   VERIFY_DEPLOYMENT=1 npm run build        # probe, then build; fails loudly
 *   DISCOVER_DATABASE_HOST=1 npm run build   # report which endpoint serves the DB
 *   npm run build                            # unchanged
 */
import { spawnSync } from "node:child_process";

const tsx = (script) =>
  spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", script], {
    stdio: "inherit",
  });

// Diagnostics are informational: they report every endpoint's outcome and must
// not hide the verdict that follows.
if (process.env.DISCOVER_DATABASE_HOST === "1") {
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    console.error("prebuild: database endpoint discovery is disabled on Vercel deployments");
    process.exit(1);
  }
  tsx("scripts/discover-database-host.ts");
}

if (process.env.VERIFY_DEPLOYMENT !== "1") {
  process.exit(0);
}

const result = tsx("scripts/verify-deployment.ts");

if (result.error) {
  console.error(`prebuild: unable to run the deployment probe (${result.error.name})`);
  process.exit(1);
}

process.exit(result.status ?? 1);
