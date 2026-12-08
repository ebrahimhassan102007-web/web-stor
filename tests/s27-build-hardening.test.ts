/**
 * S-27 build hardening guarantees.
 *
 * - next.config.ts: no browser source maps, console stripping in production,
 *   HSTS without `preload`.
 * - Client isolation: no "use client" module imports a `server-only` module.
 * - Built output (when `.next` exists): no `.map` files, no `sourceMappingURL`
 *   comments, no server secret names or key-derivation primitives in client
 *   chunks. Skipped when no build is present, so a clean CI run before build
 *   is unaffected; `npm run build` followed by `npm test` exercises it.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative, resolve, dirname } from "node:path";
import { test } from "node:test";

const ROOT = resolve(import.meta.dirname, "..");
const SRC = join(ROOT, "src");

function walk(dir: string, predicate: (path: string) => boolean, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, predicate, out);
    else if (predicate(full)) out.push(full);
  }
  return out;
}

const SOURCE = (path: string) => /\.(ts|tsx|mts)$/.test(path) && !path.endsWith(".d.ts");

test("S-27 next.config: production source maps off, console stripped, HSTS without preload", async () => {
  // Production-only settings depend on NODE_ENV at import time, so evaluate the
  // real config in a child process that runs as a production build would.
  const probe = `
    const mod = await import(${JSON.stringify(join(ROOT, "next.config.ts"))});
    const config = typeof mod.default?.headers === "function" ? mod.default : mod.default.default;
    const headers = await config.headers();
    process.stdout.write(JSON.stringify({
      productionBrowserSourceMaps: config.productionBrowserSourceMaps,
      compiler: config.compiler,
      headers: headers.flatMap((entry) => entry.headers),
    }));
  `;
  const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", probe], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const result = JSON.parse(output) as {
    productionBrowserSourceMaps: unknown;
    compiler: unknown;
    headers: Array<{ key: string; value: string }>;
  };
  assert.equal(result.productionBrowserSourceMaps, false);
  assert.deepEqual(result.compiler, { removeConsole: { exclude: ["error", "warn"] } });

  const all = result.headers;
  const hsts = all.find((header) => header.key === "Strict-Transport-Security");
  assert.ok(hsts, "HSTS header is set in production");
  assert.match(hsts.value, /max-age=\d+/);
  assert.doesNotMatch(hsts.value, /preload/i, "HSTS preload is not enabled until each host is verified");
});

test("S-27 client isolation: no \"use client\" module imports a server-only module", () => {
  const files = walk(SRC, SOURCE);
  const clientFiles = files.filter((file) => /^\s*(['"])use client\1/m.test(readFileSync(file, "utf8").slice(0, 400)));
  // Type-only imports are erased at compile time and never reach the client.
  const importPattern = /^(?!\s*import\s+type\b)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/gm;

  const resolveImport = (from: string, spec: string): string | null => {
    let base: string | null = null;
    if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
    else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
    if (!base) return null;
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
  };

  const violations: string[] = [];
  const seen = new Set<string>();
  const visit = (file: string, chain: string[]) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    if (/^\s*import\s+["']server-only["']/m.test(text)) {
      violations.push([...chain, relative(ROOT, file)].join(" -> "));
      return;
    }
    for (const match of text.matchAll(importPattern)) {
      const target = resolveImport(file, match[1]!);
      if (target && target.startsWith(SRC)) visit(target, [...chain, relative(ROOT, file)]);
    }
  };
  for (const file of clientFiles) {
    seen.clear();
    visit(file, []);
  }
  assert.deepEqual(violations, [], `client modules must not reach server-only code: ${violations.join("; ")}`);
  assert.ok(clientFiles.length > 0, "client component discovery works");
});

const BUILD_DIR = join(ROOT, ".next", "static");
const hasBuild = existsSync(BUILD_DIR);

test("S-27 built output: no public source maps", { skip: !hasBuild && "no .next build present" }, () => {
  const maps = walk(BUILD_DIR, (path) => path.endsWith(".map"));
  assert.deepEqual(maps.map((path) => relative(ROOT, path)), []);
  const withComment = walk(BUILD_DIR, (path) => /\.(js|css)$/.test(path)).filter((path) =>
    readFileSync(path, "utf8").includes("sourceMappingURL"),
  );
  assert.deepEqual(withComment.map((path) => relative(ROOT, path)), []);
});

test("S-27 built output: no key material, secret names, or server-only markers in client chunks", { skip: !hasBuild && "no .next build present" }, () => {
  const FORBIDDEN = [
    "VAULT_MASTER_KEY",
    "DATABASE_URL",
    "SESSION_SECRET",
    "AUTH_SECRET",
    "FIELD_ENCRYPTION",
    "BLIND_INDEX",
    "TOTP_ENCRYPTION_KEY",
    "FULFILLMENT_ENCRYPTION_KEY",
    "WALLET_TOPUP_WEBHOOK_SECRET",
    "createCipheriv",
    "createDecipheriv",
    "evora-field-development",
    "server-only",
  ];
  const chunks = walk(BUILD_DIR, (path) => /\.js$/.test(path));
  assert.ok(chunks.length > 0, "client chunks exist");
  const hits: string[] = [];
  for (const chunk of chunks) {
    const text = readFileSync(chunk, "utf8");
    for (const needle of FORBIDDEN) {
      if (text.includes(needle)) hits.push(`${relative(ROOT, chunk)} contains ${needle}`);
    }
  }
  assert.deepEqual(hits, []);
});
