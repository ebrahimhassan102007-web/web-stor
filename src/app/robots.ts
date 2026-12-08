import type { MetadataRoute } from "next";
import { absoluteSiteUrl } from "@/lib/seo";

// Resolve APP_ORIGIN at request time so environment-specific sitemap hosts do not go stale.
export const dynamic = "force-dynamic";

/** Public catalogue is crawlable; account/admin/API surfaces are not. */
export default function robots(): MetadataRoute.Robots {
  const sitemap = absoluteSiteUrl("/sitemap.xml");

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/products", "/offers", "/markets", "/about", "/faq", "/contact", "/policies"],
        disallow: ["/account", "/admin", "/api", "/checkout", "/cart", "/login"],
      },
    ],
    ...(sitemap ? { sitemap } : {}),
  };
}
