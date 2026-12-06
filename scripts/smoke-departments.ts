/**
 * Pure department-link audit for the runtime smoke test.
 *
 * The homepage, header rail/drawer and footer all derive their department
 * links from `getCategoriesWithCounts()`, which reads every row of the
 * `categories` table and falls back to `SEED_CATEGORIES` when that table is
 * empty. A hardcoded slug denylist or minimum link count goes stale as soon
 * as the catalogue changes (and previously rejected the official seed
 * departments as "dead"). Instead:
 *   - every `/products?category=…` link on any swept page must name a live
 *     department with a valid slug, and
 *   - every live department must be reachable from the homepage.
 */

/** `categories.slug` is varchar(64); keep parity with `slugSchema`'s alphabet. */
const DEPARTMENT_SLUG_PATTERN = /^[a-z0-9-]+$/i;

export function isDepartmentSlug(value: string): boolean {
  return value.length > 0 && value.length <= 64 && DEPARTMENT_SLUG_PATTERN.test(value);
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/**
 * Collect every department slug linked from `/products` in server-rendered
 * HTML, regardless of query-parameter order (`?category=x` or
 * `?sort=popular&amp;category=x`), HTML-escaped ampersands or digits in slugs.
 */
export function extractDepartmentLinks(html: string): Set<string> {
  const slugs = new Set<string>();
  const hrefPattern = /href="([^"]*\/products\?[^"]*)"/g;
  for (const match of html.matchAll(hrefPattern)) {
    const rawHref = match[1];
    if (!rawHref) continue;
    const decodedHref = decodeHtmlEntities(rawHref);
    const queryIndex = decodedHref.indexOf("?");
    if (queryIndex < 0) continue;
    const query = decodedHref.slice(queryIndex + 1).split("#")[0] ?? "";
    for (const pair of query.split("&")) {
      const eqIndex = pair.indexOf("=");
      if (eqIndex <= 0 || pair.slice(0, eqIndex) !== "category") continue;
      let value = pair.slice(eqIndex + 1);
      try {
        value = decodeURIComponent(value);
      } catch {
        // Keep malformed escapes as-is so they fail the audit below.
      }
      slugs.add(value);
    }
  }
  return slugs;
}

export type DepartmentAudit = {
  ok: boolean;
  liveSlugs: string[];
  homeLinks: string[];
  deadLinks: string[];
  invalidLinks: string[];
  unlinkedLive: string[];
};

export function auditDepartmentLinks(input: {
  homeHtml: string;
  sweptHtmls: readonly string[];
  liveSlugs: readonly string[];
}): DepartmentAudit {
  const live = new Set(input.liveSlugs.filter(isDepartmentSlug));
  const homeSet = extractDepartmentLinks(input.homeHtml);
  const allLinks = new Set<string>();
  for (const html of input.sweptHtmls) {
    for (const slug of extractDepartmentLinks(html)) allLinks.add(slug);
  }

  const invalidLinks = [...allLinks].filter((slug) => !isDepartmentSlug(slug)).sort();
  const deadLinks = [...allLinks]
    .filter((slug) => isDepartmentSlug(slug) && !live.has(slug))
    .sort();
  const unlinkedLive = [...live].filter((slug) => !homeSet.has(slug)).sort();

  return {
    ok:
      live.size > 0 &&
      invalidLinks.length === 0 &&
      deadLinks.length === 0 &&
      unlinkedLive.length === 0,
    liveSlugs: [...live].sort(),
    homeLinks: [...homeSet].sort(),
    deadLinks,
    invalidLinks,
    unlinkedLive,
  };
}
