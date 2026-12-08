import assert from "node:assert/strict";
import test from "node:test";
import {
  auditPageLinksAndImages,
  auditResponsiveCss,
  extractImageUrls,
  extractStylesheetHrefs,
} from "../scripts/smoke-links-images";

const APP_ORIGIN = "https://preview.example";

test("link/image audit collects internal GET routes and local images without flagging valid markup", () => {
  const html = `<!doctype html><html lang="ar" dir="rtl"><body>
    <a href="/products">Catalogue</a>
    <a href="/products?category=gift-cards&amp;sort=popular">Gift cards</a>
    <a href="https://preview.example/faq#shipping">FAQ</a>
    <a href="https://t.me/example" target="_blank" rel="noopener noreferrer">Support ↗</a>
    <a href="mailto:support@example.com">Email</a>
    <a href="#reviews">Reviews</a>
    <div id="reviews"><img src="/products/pubg.svg" alt="PUBG" loading="lazy"></div>
    <img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="">
    <script src="/_next/static/chunks/main.js"></script>
  </body></html>`;

  const audit = auditPageLinksAndImages({ page: "/products/[slug]", html, appOrigin: APP_ORIGIN });
  assert.deepEqual(audit.issues, []);
  assert.equal(audit.anchorCount, 6);
  assert.equal(audit.imageCount, 2);
  assert.deepEqual(
    [...audit.internalPaths].sort(),
    ["/faq", "/products", "/products?category=gift-cards&sort=popular"],
  );
  assert.deepEqual(audit.localImages, ["/products/pubg.svg"]);
});

test("link/image audit flags placeholders, dead in-page anchors, unsafe schemes and missing noopener", () => {
  const html = `<html><body>
    <a>no href</a>
    <a href="#">placeholder</a>
    <a href="">empty</a>
    <a href="javascript:void(0)">unsafe</a>
    <a href="#missing-section">jump</a>
    <a href="https://external.example" target="_blank">external</a>
  </body></html>`;

  const audit = auditPageLinksAndImages({ page: "/", html, appOrigin: APP_ORIGIN });
  assert.equal(audit.issues.length, 6, audit.issues.join("\n"));
  assert.ok(audit.issues.some((issue) => issue.includes("without href")));
  assert.ok(audit.issues.some((issue) => issue.includes('placeholder href="#"')));
  assert.ok(audit.issues.some((issue) => issue.includes("unsafe href scheme")));
  assert.ok(audit.issues.some((issue) => issue.includes("#missing-section")));
  assert.ok(audit.issues.some((issue) => issue.includes('rel="noopener"')));
});

test("link/image audit rejects external images blocked by production CSP and missing alt/src", () => {
  const html = `<html><body>
    <img src="https://images.example.invalid/a.png">
    <img alt="No source">
    <picture><source srcset="https://cdn.example.invalid/a.webp 1x, /local.webp 2x"></picture>
  </body></html>`;

  const audit = auditPageLinksAndImages({ page: "/", html, appOrigin: APP_ORIGIN });
  assert.ok(audit.issues.some((issue) => issue.includes("blocked by CSP (images.example.invalid)")));
  assert.ok(audit.issues.some((issue) => issue.includes("blocked by CSP (cdn.example.invalid)")));
  assert.ok(audit.issues.some((issue) => issue.includes("missing alt attribute")));
  assert.ok(audit.issues.some((issue) => issue.includes("<img> without src/srcset")));
  assert.deepEqual(audit.localImages, ["/local.webp"]);
});

test("link/image audit skips api, next internals and sign-out endpoints from GET crawling", () => {
  const html = `<html><body>
    <a href="/api/auth/session">api</a>
    <a href="/_next/static/x.css">asset</a>
    <a href="/logout">sign out</a>
    <a href="/account">account</a>
  </body></html>`;
  const audit = auditPageLinksAndImages({ page: "/", html, appOrigin: APP_ORIGIN });
  assert.deepEqual(audit.internalPaths, ["/account"]);
});

test("link/image audit ignores minified RSC/bootstrap scripts, styles, templates and comments", () => {
  const html = `<html><head><style>.x::before { content: "<a>"; }</style></head><body>
    <a href="/products">Catalogue</a>
    <!-- <a>commented out</a> -->
    <template><a>template only</a></template>
    <script>for(var b=0;b<a.length;b+=2){} 2300>a&&2E3<a?2300-a:0; self.__next_f.push(["<img>"])</script>
  </body></html>`;
  const audit = auditPageLinksAndImages({ page: "/", html, appOrigin: APP_ORIGIN });
  assert.deepEqual(audit.issues, []);
  assert.equal(audit.anchorCount, 1);
  assert.equal(audit.imageCount, 0);
  assert.deepEqual(audit.internalPaths, ["/products"]);
});

test("stylesheet extraction collects every local CSS chunk regardless of attribute order", () => {
  const html = `<html><head>
    <link rel="stylesheet" href="/_next/static/chunks/base.css">
    <link href="/_next/static/chunks/app.css?v=2" precedence="next" rel="stylesheet">
    <link rel="preload" as="style" href="/_next/static/chunks/preloaded.css">
    <link rel="stylesheet" href="https://cdn.example.invalid/external.css">
    <link rel="stylesheet" href="//cdn.example.invalid/protocol-relative.css">
    <link rel="stylesheet" href="/_next/static/chunks/base.css">
  </head><body></body></html>`;

  assert.deepEqual(extractStylesheetHrefs(html), [
    "/_next/static/chunks/base.css",
    "/_next/static/chunks/app.css?v=2",
  ]);
});

test("extractImageUrls parses src and srcset descriptors", () => {
  assert.deepEqual(extractImageUrls("/a.svg", "/a-1x.png 1x, /a-2x.png 2x"), [
    "/a.svg",
    "/a-1x.png",
    "/a-2x.png",
  ]);
  assert.deepEqual(extractImageUrls(null, null), []);
});

test("responsive CSS audit requires mobile + desktop breakpoints, overflow guard and reduced motion", () => {
  const good = `
    html, body { overflow-x: clip; }
    @media (max-width: 640px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (min-width: 1024px) { .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
    @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; } }
  `;
  assert.deepEqual(auditResponsiveCss(good), { ok: true, issues: [] });

  const externalFont = auditResponsiveCss(`${good}\n@import url("https://fonts.example.invalid/x.css");`);
  assert.equal(externalFont.ok, false);
  assert.ok(externalFont.issues.some((issue) => issue.includes("external @import")));

  const desktopOnly = auditResponsiveCss(`
    @media (min-width: 1024px) { .grid { display: grid; } }
  `);
  assert.equal(desktopOnly.ok, false);
  assert.equal(desktopOnly.issues.length, 3);
});
