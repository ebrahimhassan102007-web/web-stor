/**
 * Pure link, image and responsive-CSS audit for rendered storefront HTML.
 *
 * Used by `smoke-runtime.ts` against the production build (AR and EN) and by
 * unit tests without a browser or network. Enforces the storefront's real
 * production constraints:
 *   - CSP `img-src 'self' data: blob:` blocks external images in production.
 *   - Every `<a>` has a non-empty, non-placeholder `href`; in-page `#id`
 *     targets exist on the page; `target="_blank"` carries `noopener`.
 *   - Every `<img>` has an `alt` attribute and a non-empty local/data source.
 *   - The served stylesheet keeps mobile (`max-width`) and desktop
 *     (`min-width`) layouts, horizontal-overflow containment on phones, a
 *     reduced-motion exit, and zero external `@import`/`url(http…)` fetches.
 */

export type PageLinkImageAudit = {
  /** Unique same-origin paths (with query) to verify over HTTP. */
  internalPaths: string[];
  /** Unique same-origin image URLs to verify over HTTP. */
  localImages: string[];
  anchorCount: number;
  imageCount: number;
  issues: string[];
};

const SKIP_SCHEMES = /^(?:mailto|tel|sms):/i;
const UNSAFE_SCHEMES = /^(?:javascript|vbscript|data):/i;
const SKIP_PATHS = /^\/(?:api|_next|_vercel)(?:\/|$)/;

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function readAttrs(tag: string): Record<string, string | null> {
  const attrs: Record<string, string | null> = {};
  const pattern = /([:\w-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  // Skip the tag name itself.
  const body = tag.replace(/^<[a-zA-Z][\w-]*/, "");
  for (const match of body.matchAll(pattern)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    const raw = match[3] ?? match[4] ?? match[5];
    attrs[name] = raw === undefined ? null : decodeEntities(raw);
  }
  return attrs;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normaliseInternalPath(
  raw: string,
  appOrigin?: string,
): { path: string | null; fragment: string | null; external: boolean } {
  const hashIndex = raw.indexOf("#");
  const beforeHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
  const fragment = hashIndex >= 0 ? safeDecode(raw.slice(hashIndex + 1)) : null;

  if (beforeHash === "") return { path: null, fragment, external: false };
  if (beforeHash.startsWith("//")) return { path: null, fragment: null, external: true };

  if (/^https?:\/\//i.test(beforeHash)) {
    if (!appOrigin) return { path: null, fragment: null, external: true };
    try {
      const url = new URL(beforeHash);
      if (url.origin !== new URL(appOrigin).origin) {
        return { path: null, fragment: null, external: true };
      }
      return { path: `${url.pathname}${url.search}`, fragment, external: false };
    } catch {
      return { path: null, fragment: null, external: true };
    }
  }

  if (!beforeHash.startsWith("/")) return { path: null, fragment, external: false };
  return { path: beforeHash, fragment, external: false };
}

function hasId(html: string, id: string): boolean {
  if (id === "") return true;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\sid=(?:"${escaped}"|'${escaped}')(?:[\\s>])`).test(html);
}

/**
 * Strip non-DOM payloads (inline RSC/bootstrap scripts, styles, templates and
 * comments) so minified JS such as `2E3<a?` is never mistaken for an `<a>` tag.
 */
export function stripNonMarkup(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<template\b[\s\S]*?<\/template>/gi, "");
}

/** Extract every same-origin stylesheet used by a rendered document. */
export function extractStylesheetHrefs(html: string): string[] {
  const hrefs = new Set<string>();
  for (const match of stripNonMarkup(html).matchAll(/<link(?=[\s/>])[^>]*>/gi)) {
    const attrs = readAttrs(match[0]);
    const rel = attrs.rel?.toLowerCase().split(/\s+/) ?? [];
    const rawHref = attrs.href?.trim();
    if (!rel.includes("stylesheet") || !rawHref || !rawHref.startsWith("/") || rawHref.startsWith("//")) {
      continue;
    }

    try {
      const url = new URL(rawHref, "https://evora.invalid");
      if (url.origin === "https://evora.invalid" && url.pathname.toLowerCase().endsWith(".css")) {
        hrefs.add(`${url.pathname}${url.search}`);
      }
    } catch {
      /* Ignore malformed stylesheet hrefs; the caller fails if none remain. */
    }
  }
  return [...hrefs];
}

export function extractImageUrls(src: string | null, srcset: string | null): string[] {
  const urls: string[] = [];
  if (src && src.trim() !== "") urls.push(src.trim());
  if (srcset) {
    for (const candidate of srcset.split(",")) {
      const url = candidate.trim().split(/\s+/)[0];
      if (url) urls.push(url);
    }
  }
  return urls;
}

export function auditPageLinksAndImages({
  page,
  html,
  appOrigin,
}: {
  /** Label used in issue messages (e.g. `/products (ar)`). */
  page: string;
  html: string;
  appOrigin?: string;
}): PageLinkImageAudit {
  const internalPaths = new Set<string>();
  const localImages = new Set<string>();
  const issues: string[] = [];
  let anchorCount = 0;
  let imageCount = 0;
  const dom = stripNonMarkup(html);

  for (const match of dom.matchAll(/<a(?=[\s/>])[^>]*>/gi)) {
    const tag = match[0];
    const attrs = readAttrs(tag);
    const rawHref = attrs.href;
    if (rawHref === undefined || rawHref === null) {
      issues.push(`${page}: <a> without href`);
      continue;
    }
    anchorCount += 1;
    const href = rawHref.trim();
    if (href === "" || href === "#") {
      issues.push(`${page}: placeholder href="${href || "(empty)"}"`);
      continue;
    }
    if (UNSAFE_SCHEMES.test(href)) {
      issues.push(`${page}: unsafe href scheme`);
      continue;
    }
    if (SKIP_SCHEMES.test(href)) continue;

    if (attrs.target?.toLowerCase() === "_blank") {
      const relTokens = (attrs.rel ?? "").toLowerCase().split(/\s+/);
      if (!relTokens.includes("noopener")) {
        issues.push(`${page}: target="_blank" link missing rel="noopener"`);
      }
    }

    const { path, fragment, external } = normaliseInternalPath(href, appOrigin);
    if (external) continue;

    // In-page (or absolute same-page) fragments must resolve to a real id.
    if (fragment !== null && (path === null || path === page.split(" ")[0])) {
      if (fragment === "" || !hasId(dom, fragment)) {
        issues.push(`${page}: unresolved in-page anchor #${fragment}`);
      }
    }

    if (path !== null && !SKIP_PATHS.test(path)) {
      // Only safe GET-able document routes: exclude action-style endpoints.
      if (!/\/(?:logout|signout|sign-out)(?:[/?#]|$)/i.test(path)) {
        internalPaths.add(path);
      }
    }
  }

  for (const match of dom.matchAll(/<(?:img|source)(?=[\s/>])[^>]*>/gi)) {
    const tag = match[0];
    const attrs = readAttrs(tag);
    const isImg = /^<img(?=[\s/>])/i.test(tag);
    if (isImg) {
      imageCount += 1;
      if (attrs.alt === undefined) issues.push(`${page}: <img> missing alt attribute`);
    }
    const urls = extractImageUrls(attrs.src ?? null, attrs.srcset ?? null);
    if (urls.length === 0) {
      issues.push(`${page}: <${isImg ? "img" : "source"}> without src/srcset`);
      continue;
    }
    for (const url of urls) {
      if (/^(?:data:image\/|blob:)/i.test(url)) continue;
      if (/^https?:\/\//i.test(url) || url.startsWith("//")) {
        // Production CSP is `img-src 'self' data: blob:` — remote images break.
        let host = "external";
        try {
          host = new URL(url.startsWith("//") ? `https:${url}` : url).hostname;
        } catch {
          /* keep generic host */
        }
        issues.push(`${page}: external image blocked by CSP (${host})`);
        continue;
      }
      if (url.startsWith("/")) localImages.add(url);
    }
  }

  return {
    internalPaths: [...internalPaths],
    localImages: [...localImages],
    anchorCount,
    imageCount,
    issues,
  };
}

export type ResponsiveCssAudit = {
  ok: boolean;
  issues: string[];
};

export function auditResponsiveCss(css: string): ResponsiveCssAudit {
  const issues: string[] = [];
  if (!/@media[^{}]*max-width\s*:/i.test(css)) {
    issues.push("stylesheet has no mobile (max-width) breakpoints");
  }
  if (!/@media[^{}]*min-width\s*:/i.test(css)) {
    issues.push("stylesheet has no desktop (min-width) breakpoints");
  }
  if (!/@media[^{}]*prefers-reduced-motion\s*:\s*reduce/i.test(css)) {
    issues.push("stylesheet has no prefers-reduced-motion exit");
  }
  if (!/overflow-x\s*:\s*(?:clip|hidden)/.test(css)) {
    issues.push("stylesheet has no horizontal overflow guard");
  }
  if (/@import\s/i.test(css) || /url\(\s*['"]?https?:\/\//i.test(css)) {
    issues.push("stylesheet references an external @import or url(http…)");
  }
  return { ok: issues.length === 0, issues };
}
