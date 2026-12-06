import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import OpsHome from "../apps/e-vora-ops/app/page";
import {
  DEPARTMENTS,
  OPS_SECTIONS,
  auditConsoleHtml,
  departmentAnchor,
} from "../apps/e-vora-ops/lib/console";

function renderOpsDocument(): string {
  return `<html lang="ar" dir="rtl"><body>${renderToStaticMarkup(createElement(OpsHome))}</body></html>`;
}

test("ops console renders every sidebar, stat and task link to a real section/department anchor", () => {
  const html = renderOpsDocument();
  const audit = auditConsoleHtml(html);

  assert.equal(audit.ok, true, JSON.stringify(audit));
  assert.equal(audit.anchorsWithoutHref, 0);
  assert.deepEqual(audit.missingTargets, []);
  assert.deepEqual(audit.missingRequiredIds, []);
  assert.deepEqual(audit.externalAssetUrls, []);
  assert.equal(audit.rtlArabic, true);
  // 6 sidebar links + 4 stat cards + 4 task → department links.
  assert.equal(audit.anchorCount, OPS_SECTIONS.length + 4 + 4);
  assert.equal(DEPARTMENTS.length, 12);
  for (const section of OPS_SECTIONS) {
    assert.ok(html.includes(`href="#${section.id}"`), `sidebar links to #${section.id}`);
    assert.ok(html.includes(`id="${section.id}"`), `section #${section.id} exists`);
  }
  for (const department of DEPARTMENTS) {
    assert.ok(html.includes(`id="${departmentAnchor(department.slug)}"`));
  }
});

test("ops console audit fails on dead anchors, anchors without href, external assets or missing RTL", () => {
  const base = renderOpsDocument();

  const deadAnchor = auditConsoleHtml(base.replace("</body>", '<a href="#nowhere">dead</a></body>'));
  assert.equal(deadAnchor.ok, false);
  assert.deepEqual(deadAnchor.missingTargets, ["#nowhere"]);

  const noHref = auditConsoleHtml(base.replace("</body>", "<a>not a link</a></body>"));
  assert.equal(noHref.ok, false);
  assert.equal(noHref.anchorsWithoutHref, 1);

  const externalFont = auditConsoleHtml(
    base.replace("<body>", '<head><link rel="stylesheet" href="https://fonts.example.invalid/x.css"></head><body>'),
  );
  assert.equal(externalFont.ok, false);
  assert.deepEqual(externalFont.externalAssetUrls, ["https://fonts.example.invalid/x.css"]);

  const externalImage = auditConsoleHtml(
    base.replace("</body>", '<img srcset="https://cdn.example.invalid/a.png 1x, /local.png 2x" alt=""></body>'),
  );
  assert.equal(externalImage.ok, false);
  assert.deepEqual(externalImage.externalAssetUrls, ["https://cdn.example.invalid/a.png"]);

  const ltr = auditConsoleHtml(base.replace('dir="rtl"', 'dir="ltr"'));
  assert.equal(ltr.ok, false);
  assert.equal(ltr.rtlArabic, false);

  const missingSection = auditConsoleHtml(base.replace('id="approvals"', 'id="approvals-renamed"'));
  assert.equal(missingSection.ok, false);
  assert.deepEqual(missingSection.missingTargets, ["#approvals"]);
  assert.deepEqual(missingSection.missingRequiredIds, ["approvals"]);
});

test("ops console CSS keeps mobile navigation reachable, local-only fonts and reduced motion", () => {
  const css = readFileSync("apps/e-vora-ops/app/globals.css", "utf8");

  assert.equal(/@import\s/i.test(css), false, "no render-blocking external @import");
  assert.equal(/url\(\s*['"]?https?:\/\//i.test(css), false, "no external font/image URLs");
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  const mobileBlock = css.match(/@media\s*\(max-width:\s*700px\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(mobileBlock.length > 0, "mobile media query exists");
  assert.doesNotMatch(mobileBlock, /\.nav[^{}]*\{[^}]*display:\s*none/, "mobile must not hide nav links");
  assert.match(mobileBlock, /\.side-nav\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(mobileBlock, /\.sidebar \.nav\s*\{[^}]*min-height:\s*44px/);
  assert.match(mobileBlock, /overflow-x:\s*clip/);
  assert.match(css, /\.shell\s*\{[^}]*minmax\(0,\s*1fr\)/);
});

test("ops console lockfile exists and matches package.json so Vercel npm ci succeeds", () => {
  const pkg = JSON.parse(readFileSync("apps/e-vora-ops/package.json", "utf8")) as {
    name: string;
    version: string;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    scripts: Record<string, string>;
  };
  const lock = JSON.parse(readFileSync("apps/e-vora-ops/package-lock.json", "utf8")) as {
    name: string;
    lockfileVersion: number;
    packages: Record<string, {
      name?: string;
      version?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    }>;
  };

  assert.equal(lock.name, pkg.name);
  assert.equal(lock.lockfileVersion, 3);
  const rootEntry = lock.packages[""];
  assert.ok(rootEntry);
  assert.deepEqual(rootEntry.dependencies, pkg.dependencies);
  assert.deepEqual(rootEntry.devDependencies, pkg.devDependencies);
  for (const name of Object.keys(pkg.dependencies)) {
    assert.ok(lock.packages[`node_modules/${name}`], `lockfile pins ${name}`);
  }
  assert.equal(pkg.dependencies.next, "16.4.6");
  assert.equal(pkg.scripts.postbuild, "npm run smoke");
});

test("ops console emits locked-down CSP and browser security headers without weakening prod scripts", async () => {
  const { securityHeaders } = await import("../apps/e-vora-ops/next.config");
  const headers = new Map(securityHeaders.map((h) => [h.key.toLowerCase(), h.value]));

  const csp = headers.get("content-security-policy") ?? "";
  for (const directive of [
    "default-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ]) {
    assert.ok(csp.includes(directive), `CSP must include ${directive}`);
  }
  assert.equal(/https?:\/\//.test(csp), false, "CSP must not allow any external origin");
  assert.equal(headers.get("x-frame-options"), "DENY");
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("cross-origin-opener-policy"), "same-origin");
  assert.equal(headers.get("cross-origin-resource-policy"), "same-origin");
  assert.equal(headers.get("referrer-policy"), "no-referrer");
  assert.equal(headers.get("x-robots-tag"), "noindex, nofollow");
  assert.ok(headers.get("permissions-policy")?.includes("camera=()"));

  const source = readFileSync("apps/e-vora-ops/next.config.ts", "utf8");
  assert.ok(source.includes('isProd ? "" : " \'unsafe-eval\'"'), "unsafe-eval must be dev-only");
  assert.ok(source.includes("Strict-Transport-Security"), "HSTS must be emitted in production");
  assert.ok(source.includes("poweredByHeader: false"), "X-Powered-By must stay disabled");
});

test("ops console pins its own bundler/tracing root and nested build output stays out of git, TS and ESLint", () => {
  const nextConfig = readFileSync("apps/e-vora-ops/next.config.ts", "utf8");
  assert.match(nextConfig, /turbopack:\s*\{\s*root:\s*appRoot/);
  assert.match(nextConfig, /outputFileTracingRoot:\s*appRoot/);

  const gitignore = readFileSync(".gitignore", "utf8");
  assert.match(gitignore, /^node_modules\/$/m, "node_modules must be ignored at any depth");
  assert.match(gitignore, /^\.next\/$/m, ".next must be ignored at any depth");
  assert.doesNotMatch(gitignore, /^\/node_modules$/m);
  assert.doesNotMatch(gitignore, /^\/\.next\/$/m);

  const tsconfig = JSON.parse(readFileSync("tsconfig.json", "utf8")) as {
    include: string[];
    exclude: string[];
  };
  assert.ok(tsconfig.exclude.includes("apps/*/.next"));
  assert.ok(tsconfig.exclude.includes("**/node_modules"));
  assert.ok(tsconfig.include.includes(".next/types/**/*.ts"), "storefront route types stay included");

  const eslintConfig = readFileSync("eslint.config.mjs", "utf8");
  assert.ok(eslintConfig.includes('"apps/*/.next/**"'));
  assert.ok(eslintConfig.includes('"**/node_modules/**"'));
});
