import type { NextConfig } from "next";

/**
 * Hardened security headers (S-06). The Content-Security-Policy itself is
 * emitted per-request with a nonce from `src/proxy.ts` (S-05) and must not
 * be duplicated here (browsers intersect multiple CSP headers).
 */
const isProd = process.env.NODE_ENV === "production";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=(), interest-cohort=()",
  },
  // HSTS without `preload` (S-27). Preload is a one-way browser-list commitment
  // that also covers every subdomain; it stays off until each host is verified.
  ...(isProd
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // S-27 JavaScript hardening. Source maps are never published to the browser:
  // production stack traces stay server-side, and the client bundle carries no
  // `sourceMappingURL` comment or `.map` file. Error and warning output is kept
  // for operations; every other console call is removed from production bundles.
  productionBrowserSourceMaps: false,
  compiler: isProd ? { removeConsole: { exclude: ["error", "warn"] } } : {},
  allowedDevOrigins: ["*.e2b.app", "127.0.0.1"],
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
