import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * The storefront ships as E-Vora and nothing else.
 *
 * A brand name can leak in through a scaffolded README, a copied footer line,
 * a metadata string or a hostname in a fixture — none of which a page-level
 * smoke test necessarily catches. This walks the repository instead, so the
 * rule is enforced at review time rather than remembered at release time.
 *
 * Two deliberate exclusions:
 *  - `docs/` holds dated engineering records that quote real git branch names;
 *    rewriting them would falsify history and the branch names are not part of
 *    the product.
 *  - build/VCS output (`node_modules`, `.next`, `.git`, …) is not source.
 *
 * The needle is spelled in two parts on purpose: a guard file that contains the
 * word it forbids cannot scan itself.
 */

const cwd = process.cwd();
const FORBIDDEN = ["ar", "ena"].join("");
/** The project's previous name, in every spelling it was written in. */
const LEGACY = new RegExp(["we", "b[ _-]?stor"].join(""), "i");

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".vercel",
  ".turbo",
  "coverage",
  "dist",
  "build",
  "out",
  "docs",
  "test-results",
  "playwright-report",
]);

const SKIP_FILES = new Set(["package-lock.json", "tsconfig.tsbuildinfo"]);

function isBinary(file: string): boolean {
  const slice = readFileSync(file).subarray(0, 8192);
  return slice.includes(0);
}

function walk(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry) || SKIP_FILES.has(entry)) continue;
    const full = path.join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) walk(full, found);
    else if (stats.isFile() && stats.size < 4_000_000 && !isBinary(full)) found.push(full);
  }
  return found;
}

test("no file in the shipped source names a foreign platform brand", () => {
  const offenders: string[] = [];

  for (const file of walk(cwd)) {
    const text = readFileSync(file, "utf8");
    if (text.toLowerCase().includes(FORBIDDEN)) {
      const firstHit = text.toLowerCase().indexOf(FORBIDDEN);
      const line = text.slice(0, firstHit).split("\n").length;
      offenders.push(`${path.relative(cwd, file)}:${line}`);
    }
  }

  assert.deepEqual(offenders, [], `brand name found in:\n${offenders.join("\n")}`);
});

test("no file in the shipped source carries the previous brand name", () => {
  const offenders: string[] = [];

  for (const file of walk(cwd)) {
    const text = readFileSync(file, "utf8");
    const hit = LEGACY.exec(text);
    if (hit) {
      const line = text.slice(0, hit.index).split("\n").length;
      offenders.push(`${path.relative(cwd, file)}:${line}`);
    }
  }

  assert.deepEqual(offenders, [], `previous brand name found in:\n${offenders.join("\n")}`);
});

test("the brand that does ship is E-Vora, everywhere it is declared", () => {
  const layout = readFileSync(path.join(cwd, "src/app/layout.tsx"), "utf8");
  assert.match(layout, /applicationName: "E-Vora"/);
  assert.match(layout, /siteName: "E-Vora"/);
  assert.match(layout, /template: "%s · E-Vora"/);

  const manifest = readFileSync(path.join(cwd, "src/app/manifest.ts"), "utf8");
  assert.match(manifest, /name: "E-Vora"/);
  assert.match(manifest, /short_name: "E-Vora"/);
});

test("the runtime smoke keeps its own branding assertion", () => {
  const smoke = readFileSync(path.join(cwd, "scripts/smoke-runtime.ts"), "utf8");
  assert.match(smoke, /results\["branding"\]/, "the smoke must report a branding result");
  assert.match(smoke, /foreign brand name/, "the smoke must fail a deployment that leaks a brand name");
  assert.match(
    smoke,
    /results\["legacy brand"\]/,
    "the smoke must report whether the previous name is still rendered",
  );
});
