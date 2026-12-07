import type { MetadataRoute } from "next";
import { MARKETS } from "@/lib/markets";

const PUBLIC_PATHS = [
  "/",
  "/products",
  "/offers",
  "/about",
  "/faq",
  "/contact",
  "/support-bot",
  "/policies/privacy",
  "/policies/terms",
  "/policies/delivery-refunds",
  "/markets",
] as const;

/** Only genuinely public pages — never account/admin/checkout paths. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = process.env.APP_ORIGIN?.trim().replace(/\/$/, "");
  const marketPaths = MARKETS.map((market) => `/markets/${market.slug}`);
  return [...PUBLIC_PATHS, ...marketPaths].map((path) => ({
    url: origin ? `${origin}${path}` : path,
  }));
}
