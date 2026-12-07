import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * The storefront ships as E-Vora and nothing else.
 *
 * Scan the working tree rather than only the Git index: a newly added README,
 * source file, fixture, or config must be checked before it is staged. Dated
 * engineering records and generated output are deliberately outside the
 * shipped-source contract.
 *
 * The two root-level audit reports below are known, user-owned, untracked
 * workspace artifacts. They are not shipped by the application and are kept
 * out of the scan without weakening coverage for other untracked files.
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
const SKIP_WORKSPACE_FILES = new Set([
  ".market-preview-proof.png",
  "E-VORA-FULL-AUDIT-AND-LAUNCH-REPORT.md",
  "preview-browser-qa-audit-29db5d0.md",
]);

function isBinary(file: string): boolean {
  const slice = readFileSync(file).subarray(0, 8192);
  return slice.includes(0);
}

function walk(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry) || SKIP_FILES.has(entry)) continue;
    const full = path.join(dir, entry);
    const relative = path.relative(cwd, full).split(path.sep).join("/");
    if (SKIP_WORKSPACE_FILES.has(relative)) continue;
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
