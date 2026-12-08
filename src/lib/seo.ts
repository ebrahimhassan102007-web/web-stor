import type { Metadata, MetadataRoute } from "next";

/**
 * SEO helpers deliberately depend on the explicit canonical origin. Never
 * derive canonical URLs from an untrusted Host/forwarded-host header.
 */
export type SeoEnvironment = Readonly<{
  APP_ORIGIN?: string;
  NODE_ENV?: string;
}>;

export const MAX_SITEMAP_URLS = 50_000;

/** Public, indexable storefront pages only. Private and noindex routes stay out. */
export const PUBLIC_SITEMAP_PATHS = [
  "/",
  "/products",
  "/offers",
  "/about",
  "/faq",
  "/contact",
  "/policies/privacy",
  "/policies/terms",
  "/policies/delivery-refunds",
  "/markets",
] as const;

export function getSiteOrigin(env: SeoEnvironment = process.env): string | null {
  const configured = env.APP_ORIGIN?.trim();
  if (!configured) return null;

  try {
    const url = new URL(configured);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password ||
      (url.pathname !== "/" && url.pathname !== "") ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    if (
      env.NODE_ENV === "production" &&
      url.protocol !== "https:" &&
      url.hostname.toLowerCase() !== "localhost"
    ) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

/** Return an absolute URL only for a local path and a configured trusted origin. */
export function absoluteSiteUrl(
  path: string,
  env: SeoEnvironment = process.env,
): string | null {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    return null;
  }

  const origin = getSiteOrigin(env);
  if (!origin) return null;

  try {
    const url = new URL(path, origin);
    return url.origin === origin ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Omit canonical metadata rather than guess an origin when configuration is absent. */
export function canonicalMetadata(
  path: string,
  env: SeoEnvironment = process.env,
): Partial<Pick<Metadata, "alternates">> {
  const canonical = absoluteSiteUrl(path, env);
  return canonical ? { alternates: { canonical } } : {};
}

/**
 * Build a bounded sitemap of canonical public URLs. The 50,000-entry cap is
 * the protocol limit; a larger catalogue should be split into multiple files.
 */
export function buildPublicSitemap(input: {
  productSlugs: readonly string[];
  marketSlugs: readonly string[];
  env?: SeoEnvironment;
}): MetadataRoute.Sitemap {
  const marketPaths = [...new Set(input.marketSlugs)]
    .filter((slug) => /^[a-z0-9-]{1,128}$/i.test(slug))
    .map((slug) => `/markets/${encodeURIComponent(slug)}`);
  const productCapacity = Math.max(
    0,
    MAX_SITEMAP_URLS - PUBLIC_SITEMAP_PATHS.length - marketPaths.length,
  );
  const productPaths = [...new Set(input.productSlugs)]
    .filter((slug) => /^[a-z0-9-]{1,128}$/i.test(slug))
    .slice(0, productCapacity)
    .map((slug) => `/products/${encodeURIComponent(slug)}`);
  const paths = [
    ...PUBLIC_SITEMAP_PATHS,
    ...marketPaths,
    ...productPaths,
  ].slice(0, MAX_SITEMAP_URLS);
  const origin = getSiteOrigin(input.env);
  if (!origin) return [];

  return paths.map((path) => ({
    url: new URL(path, origin).toString(),
  }));
}

export function buildWebsiteStructuredData(siteUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "E-Vora",
    url: siteUrl,
    inLanguage: ["ar", "en"],
  };
}

export function buildProductStructuredData(input: {
  name: string;
  description: string;
  category: string;
  url?: string | null;
  imageUrl?: string | null;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    description: input.description,
    category: input.category,
    ...(input.url ? { url: input.url } : {}),
    ...(input.imageUrl ? { image: input.imageUrl } : {}),
  };
}

export function buildBreadcrumbStructuredData(
  items: readonly { name: string; url: string }[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/** Escape script-breaking HTML characters before embedding JSON-LD in HTML. */
export function serializeJsonLd(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new TypeError("JSON-LD value must be serializable");
  }

  return serialized.replace(/[<>&\u2028\u2029]/g, (character) => {
    switch (character) {
      case "<":
        return "\\u003c";
      case ">":
        return "\\u003e";
      case "&":
        return "\\u0026";
      case "\u2028":
        return "\\u2028";
      default:
        return "\\u2029";
    }
  });
}
