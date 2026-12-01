/**
 * Runs `npm run verify:deployment` immediately before `npm run build` when a
 * deployment opts in with `VERIFY_DEPLOYMENT=1`.
 *
 * Why a hook and not a custom build command: Vercel applies a project's Build
 * Command to dashboard and Git-triggered deployments, but a deployment created
 * through the API runs the framework default (`npm run build`), so a build
 * command is not a reliable place for a safety check. npm always runs
 * `prebuild` before `build`, whichever path started it.
 *
 * Why the flag: the check needs a reachable, seeded database. Continuous
 * integration, a contributor's laptop and any project that has not opted in
 * must keep building without one, so the default is a no-op.
 *
 *   VERIFY_DEPLOYMENT=1 npm run build    # probe, then build; fails loudly
 *   npm run build                        # unchanged
 */
import { spawnSync } from "node:child_process";

if (process.env.VERIFY_DEPLOYMENT !== "1") {
  process.exit(0);
}

const result = spawnSync(
  process.execPath,
  ["--conditions=react-server", "--import", "tsx", "scripts/verify-deployment.ts"],
  { stdio: "inherit" },
);

if (result.error) {
  console.error(`prebuild: unable to run the deployment probe (${result.error.name})`);
  process.exit(1);
}

process.exit(result.status ?? 1);
