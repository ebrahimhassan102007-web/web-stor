import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * Guards against reintroducing known-vulnerable transitive build tooling
 * (GHSA-67mh-4wv8-2f99: esbuild <= 0.24.2 dev-server cross-origin reads),
 * which `npm audit fix --force` tried to "solve" by downgrading drizzle-kit
 * to 0.18.1. The real fix is the scoped override + a lockfile that actually
 * resolves every esbuild copy to >= 0.25.0.
 */

type LockPackage = {
  version?: string;
  dependencies?: Record<string, string>;
};

function readLock(path: string): Record<string, LockPackage> {
  return (JSON.parse(readFileSync(path, "utf8")) as { packages: Record<string, LockPackage> })
    .packages;
}

function assertEsbuildFloor(packages: Record<string, LockPackage>, label: string): void {
  const found: string[] = [];
  for (const [path, entry] of Object.entries(packages)) {
    if (!/(^|\/)node_modules\/esbuild$/.test(path) || !entry.version) continue;
    found.push(entry.version);
    const [major = 0, minor = 0] = entry.version.split(".").map(Number);
    const patched = major > 0 || minor >= 25;
    assert.equal(
      patched,
      true,
      `${label} resolves vulnerable esbuild@${entry.version} at ${path} (GHSA-67mh-4wv8-2f99 requires >= 0.25.0)`,
    );
  }
  if (label === "root") {
    assert.ok(found.length >= 1, "root lockfile must pin at least one esbuild copy");
  }
}

test("root lockfile contains zero vulnerable esbuild copies (GHSA-67mh-4wv8-2f99)", () => {
  const packages = readLock("package-lock.json");
  assertEsbuildFloor(packages, "root");
  assert.equal(
    packages["node_modules/@esbuild-kit/core-utils/node_modules/esbuild"],
    undefined,
    "the nested esbuild@0.18.20 copy under @esbuild-kit/core-utils must stay removed",
  );
});

test("package.json keeps the scoped esbuild override without downgrading drizzle-kit", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    devDependencies: Record<string, string>;
    overrides?: Record<string, Record<string, string>>;
  };
  const overridden = pkg.overrides?.["@esbuild-kit/core-utils"]?.esbuild;
  assert.ok(overridden, "scoped override for @esbuild-kit/core-utils → esbuild is required");
  const [major = 0, minor = 0] = overridden.replace(/^[\^~>=\s]+/, "").split(".").map(Number);
  assert.ok(major > 0 || minor >= 25, `override must target patched esbuild, got ${overridden}`);
  assert.equal(
    pkg.overrides?.["@esbuild-kit/core-utils"]?.["."],
    undefined,
    "do not override the parent @esbuild-kit/core-utils package itself",
  );
  const [drizzleMajor = 0, drizzleMinor = 0] = (pkg.devDependencies["drizzle-kit"] ?? "0.0.0")
    .replace(/^[\^~]/, "")
    .split(".")
    .map(Number);
  assert.ok(
    drizzleMajor > 0 || drizzleMinor >= 31,
    "drizzle-kit must stay on >= 0.31.x, never downgraded to 0.18.x",
  );
});

test("ops console lockfile has no vulnerable esbuild copies", () => {
  assertEsbuildFloor(readLock("apps/e-vora-ops/package-lock.json"), "ops");
});

test("CI blocks moderate+ vulnerabilities in both root and ops console and smoke-tests ops headers", () => {
  const workflow = readFileSync(".github/workflows/quality.yml", "utf8");
  const audits = workflow.match(/npm audit --audit-level=(\w+)/g) ?? [];
  assert.ok(audits.length >= 2, "CI must audit both the storefront and the isolated ops console");
  for (const audit of audits) {
    assert.equal(audit, "npm audit --audit-level=moderate", "moderate+ findings must fail CI");
  }
  assert.ok(workflow.includes("ops-console:"), "CI must build and smoke-test apps/e-vora-ops");
  assert.ok(workflow.includes("apps/e-vora-ops/package-lock.json"), "npm cache must track ops lockfile");
});
