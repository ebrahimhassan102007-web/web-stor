/**
 * Runtime smoke test, executed against the *built* app inside the build
 * container — the same code, environment and credentials the deployment will
 * use, reached over real HTTP.
 *
 * Why it exists: `READY` only proves artifacts were produced. Every storefront
 * page is dynamic, so a database that answers at build time but not at request
 * time still deploys green and then serves 500s. `deployment-verification`
 * proves the data path before the build; this proves the request path after it:
 * pages render, the catalogue query runs, a session can be created, a cart can
 * be written, and checkout answers deliberately instead of crashing.
 *
 * Opt-in (`SMOKE_DEPLOYMENT=1`), prints statuses and error codes only.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { hashPassword } from "../src/lib/security/auth-core";
import { getDbClient, securityGrowthFailures, type SecurityFootprint, type SmokeDb } from "./smoke-db";
import { checkCheckoutPolicy } from "./smoke-database-guard";
import { auditDepartmentLinks } from "./smoke-departments";
import { auditPageLinksAndImages, auditResponsiveCss } from "./smoke-links-images";

const require = createRequire(import.meta.url);

const PORT = Number(process.env.SMOKE_PORT ?? 4311);
const BASE = `http://127.0.0.1:${PORT}`;
const ORIGIN = process.env.APP_ORIGIN ?? BASE;

/** Minimal cookie jar: the app sets session, cart and CSRF cookies. */
const jar = new Map<string, string>();

/**
 * Cart ids this run created, read from its own `evora_cart` cookies (format
 * `<uuid>.<signature>`). Carts are anonymous, so cleanup can only find them
 * through the cookies the run itself received.
 */
const seenCartIds = new Set<string>();

function rememberCartId(value: string): void {
  const id = value.split(".")[0] ?? "";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) seenCartIds.add(id.toLowerCase());
}

function rememberCookies(response: Response) {
  const raw = response.headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const [pair = ""] = line.split(";");
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (name === "evora_cart" && value !== "") rememberCartId(value);
    if (value === "" || /expires=Thu, 01 Jan 1970/i.test(line)) jar.delete(name);
    else jar.set(name, value);
  }
}

function cookieHeader(): string {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

type Result = { status: number; payload: Record<string, unknown> | null; text: string };

async function request(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    csrf?: string;
    extraCookies?: string;
    extraHeaders?: Record<string, string>;
  } = {},
): Promise<Result> {
  const headers: Record<string, string> = {
    origin: ORIGIN,
    accept: "text/html,application/json",
    ...options.extraHeaders,
  };
  const cookies = [cookieHeader(), options.extraCookies].filter(Boolean).join("; ");
  if (cookies) headers.cookie = cookies;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.csrf) headers["x-csrf-token"] = options.csrf;

  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    redirect: "manual",
  });
  rememberCookies(response);

  const text = await response.text();
  let payload: Record<string, unknown> | null = null;
  if ((response.headers.get("content-type") ?? "").includes("application/json")) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  }
  return { status: response.status, payload, text };
}

/** A short, secret-free description of a response. */
function describe(result: Result): string {
  const error = result.payload?.error;
  if (typeof error === "string") return error.slice(0, 120);
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code.slice(0, 60);
  }
  return `status ${result.status}`;
}

async function waitForServer(): Promise<boolean> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      // 5xx means the server is listening but unhealthy: report, do not retry.
      if (response.status === 200 || response.status >= 500) return true;
    } catch {
      /* not listening yet */
    }
    await delay(750);
  }
  return false;
}

async function main(): Promise<number> {
  if (process.env.SMOKE_DEPLOYMENT !== "1") {
    console.log("runtime-smoke skipped (set SMOKE_DEPLOYMENT=1 to run it)");
    return 0;
  }

  const startedAt = Date.now();
  const results: Record<string, unknown> = {};
  const failures: string[] = [];
  const smokeEmail = `smoke+${randomBytes(4).toString("hex")}@evora.test`;
  const smokePassword = `Smoke-${randomBytes(12).toString("hex")}`;

  // Refuse before any socket is opened: checkout must be disabled, because a
  // demo checkout would write orders and wallet rows that cleanup cannot remove.
  const policy = checkCheckoutPolicy({ CHECKOUT_MODE: process.env.CHECKOUT_MODE });
  if (policy) {
    console.log(`runtime-smoke ${JSON.stringify({ ok: false, failures: [policy.reason] })}`);
    return 1;
  }

  const connected = await getDbClient();
  if (!connected.ok) {
    console.log(`runtime-smoke ${JSON.stringify({ ok: false, failures: [connected.reason] })}`);
    return 1;
  }
  const db: SmokeDb = connected.db;
  let smokeUserId: string | null = null;
  // Taken before any request, so the run can prove it left no threat/ban rows.
  const securityBefore: SecurityFootprint | null = await db.securityFootprint();

  const server = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "-p", String(PORT)],
    { env: { ...process.env, NODE_ENV: "production" }, stdio: "ignore" },
  );

  try {
    if (!(await waitForServer())) {
      failures.push("server did not start");
      throw new Error("no server");
    }

    // Read the live departments first so the filtered-catalogue sweep exercises
    // a department this database actually carries (never a hardcoded slug).
    const liveDepartmentSlugs = await db.listDepartmentSlugs();
    const primaryDepartment = liveDepartmentSlugs[0];
    const categorySweepPath = primaryDepartment
      ? `/products?category=${encodeURIComponent(primaryDepartment)}&sort=popular`
      : "/products?sort=popular";

    const bodies: string[] = [];
    const auditedPages: { label: string; html: string }[] = [];
    for (const path of [
      "/",
      "/products",
      categorySweepPath,
      "/offers",
      "/login",
      "/register",
      "/cart",
      "/checkout",
      "/faq",
    ]) {
      const result = await request(path);
      const key = path.split("?")[0] ?? path;
      results[key] = result.status;
      bodies.push(result.text);
      if (result.status === 200) auditedPages.push({ label: key, html: result.text });
      if (result.status >= 400) failures.push(`${key} -> ${result.status} (${describe(result)})`);
    }

    // The catalogue offers its own search box (same `q` filter as the header)
    // and must not label a review-count sort as sales volume.
    const catalogue = bodies[1] ?? "";
    const hasCatalogueSearch = catalogue.includes('id="catalog-search"');
    results["catalogue search"] = hasCatalogueSearch ? "ok" : "missing";
    if (!hasCatalogueSearch) failures.push("/products rendered no search field");
    if (/best sellers/i.test(catalogue)) failures.push("/products still claims best sellers from review counts");

    // Phone layout contract: product sections are swipe rails (one scroller
    // each), the catalogue is a two-up grid, and the header carries a single
    // user entry point plus a reachable theme switch.
    const home = bodies[0] ?? "";
    const railCount = (home.match(/class="rail-track/g) ?? []).length;
    const snapItems = (home.match(/snap-start/g) ?? []).length;
    results["mobile rails"] = `${railCount} rail(s) / ${snapItems} item(s)`;
    if (railCount < 3) failures.push(`homepage rendered only ${railCount} swipe rails`);
    if (snapItems < 8) failures.push(`homepage rails rendered only ${snapItems} items`);
    if (!/grid-cols-2/.test(catalogue)) failures.push("/products is not a two-up grid");
    const hasThemeToggle = home.includes('data-testid="theme-toggle"');
    results["mobile header"] = `theme:${hasThemeToggle ? "ok" : "missing"}`;
    if (!hasThemeToggle) failures.push("header rendered no theme toggle");
    // One user entry per viewport: the drawer owns /account on phones, so the
    // header link must be hidden below lg rather than duplicated.
    if (!/data-testid="header-account"[^>]{0,400}?\btap hidden\b/.test(home)) {
      failures.push("header account control is not hidden on phones");
    }
    // Cart stays reachable at every width.
    if (!home.includes('data-testid="header-cart"')) failures.push("header lost the cart link");

    // Both themes are server-rendered from a cookie: assert each one actually
    // comes back with its own `data-theme`, and that the header renders the
    // tokenised chrome rather than a hardcoded colour.
    const light = await request("/", { extraCookies: "evora_theme=light" });
    const dark = await request("/", { extraCookies: "evora_theme=dark" });
    const lightOk = light.status === 200 && light.text.includes('data-theme="light"');
    const darkOk = dark.status === 200 && dark.text.includes('data-theme="dark"');
    results["theme light/dark"] = `${lightOk ? "light" : "light:FAIL"}/${darkOk ? "dark" : "dark:FAIL"}`;
    if (!lightOk) failures.push("light theme did not render data-theme=light");
    if (!darkOk) failures.push("dark theme did not render data-theme=dark");
    const headerChrome = dark.text.includes("mp-header-top") && dark.text.includes("mp-search-shell");
    results["header chrome"] = headerChrome ? "ok" : "missing";
    if (!headerChrome) failures.push("header chrome did not render");

    // Motion: the hero ships staged (not as one fading block) and the served
    // stylesheet really contains the motion layer and its reduced-motion exit.
    const stagedHero = (home.match(/class="hero-step/g) ?? []).length;
    const cssHref = home.match(/href="(\/_next\/static\/[^"]+\.css)"/)?.[1];
    const cssFile = cssHref ? await request(cssHref) : null;
    const cssText = cssFile?.text ?? "";
    const motionCss =
      cssText.includes("evora-hero-in") && /prefers-reduced-motion:\s*reduce/.test(cssText);
    results["motion"] = `${stagedHero} staged steps / css:${motionCss ? "ok" : "missing"}`;
    if (stagedHero < 5) failures.push(`hero staged only ${stagedHero} elements`);
    if (!motionCss) failures.push("motion layer is missing from the served stylesheet");

    // Branding: the storefront ships as E-Vora and nothing else — no foreign
    // platform name, and no trace of the name the project used to carry. The
    // check reads the rendered HTML in both languages, so a leftover footer
    // line, metadata string, alert or toast fails the deployment instead of
    // shipping quietly. Needles are spelled in parts so this guard file stays
    // clean for `tests/brand-clean.test.ts`. Absolute URLs are stripped before
    // the legacy check: the deployment hostname is an internal identifier we
    // deliberately do not rename.
    const foreignBrand = ["ar", "ena"].join("");
    const legacyBrand = new RegExp(["we", "b[ _-]?stor"].join(""), "i");
    const brandOffenders = new Set<string>();
    const legacyOffenders = new Set<string>();
    for (const route of ["/", "/login", "/faq"]) {
      for (const locale of ["ar", "en"]) {
        const page = await request(route, { extraCookies: `evora_locale=${locale}` });
        const label = `${route} (${locale})`;
        const html = page.text.toLowerCase();
        if (page.status !== 200) {
          brandOffenders.add(`${label} -> ${page.status}`);
          continue;
        }
        if (html.includes(foreignBrand)) brandOffenders.add(label);
        if (!html.includes("e-vora")) brandOffenders.add(`${label} lost the E-Vora brand`);

        const visibleText = page.text.replace(/https?:\/\/[^\s"'<>\\]+/g, "");
        if (legacyBrand.test(visibleText)) legacyOffenders.add(label);

        const title = page.text.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "";
        if (legacyBrand.test(title)) legacyOffenders.add(`${label} <title>`);

        // Recorded, not guessed: only fails when the tag is present and wrong.
        const siteName = page.text.match(/og:site_name[^>]*content="([^"]*)"/i)?.[1];
        if (siteName && !/^e-?vora$/i.test(siteName.trim())) {
          brandOffenders.add(`${label} og:site_name=${siteName}`);
        }
      }
    }

    const manifestRes = await request("/manifest.webmanifest");
    const manifestText = manifestRes.text.replace(/\s+/g, "");
    const manifestBrandOk =
      manifestRes.status === 200 &&
      manifestText.includes('"name":"E-Vora"') &&
      manifestText.includes('"short_name":"E-Vora"') &&
      !legacyBrand.test(manifestText);
    if (!manifestBrandOk) brandOffenders.add("manifest.webmanifest");

    results["branding"] = brandOffenders.size === 0 ? "e-vora only" : [...brandOffenders].join(", ");
    results["legacy brand"] = legacyOffenders.size === 0 ? "absent" : [...legacyOffenders].join(", ");
    if (brandOffenders.size > 0) {
      failures.push(`foreign brand name or missing E-Vora brand: ${[...brandOffenders].join(", ")}`);
    }
    if (legacyOffenders.size > 0) {
      failures.push(`legacy brand name still rendered: ${[...legacyOffenders].join(", ")}`);
    }

    // Locale: the store opens in Arabic/RTL for a first visit even when the
    // browser asks for English, and a stored choice survives every direction.
    const noChoice = await request("/", {
      extraHeaders: { "accept-language": "en-US,en;q=0.9" },
    });
    const storedEn = await request("/", {
      extraCookies: "evora_locale=en",
      extraHeaders: { "accept-language": "ar-EG,ar;q=0.9" },
    });
    const storedAr = await request("/", {
      extraCookies: "evora_locale=ar",
      extraHeaders: { "accept-language": "en-US" },
    });
    const defaultsToArabic =
      noChoice.status === 200 &&
      noChoice.text.includes('lang="ar"') &&
      noChoice.text.includes('dir="rtl"');
    const storedEnglish =
      storedEn.status === 200 &&
      storedEn.text.includes('lang="en"') &&
      storedEn.text.includes('dir="ltr"');
    const storedArabic =
      storedAr.status === 200 &&
      storedAr.text.includes('lang="ar"') &&
      storedAr.text.includes('dir="rtl"');
    results["locale first visit (en browser)"] = defaultsToArabic ? "ar/rtl" : "FAIL";
    results["locale stored choice"] = `${storedEnglish ? "en/ltr" : "en:FAIL"}/${storedArabic ? "ar/rtl" : "ar:FAIL"}`;
    if (!defaultsToArabic) failures.push("first visit did not render Arabic (RTL)");
    if (!storedEnglish) failures.push("stored English choice did not render LTR");
    if (!storedArabic) failures.push("stored Arabic choice did not render RTL");

    // Every storefront route must render correctly in both directions.
    for (const route of ["/products", "/offers", "/cart", "/checkout", "/login", "/register", "/faq"]) {
      const arabic = await request(route, { extraCookies: "evora_locale=ar" });
      const english = await request(route, { extraCookies: "evora_locale=en" });
      const arabicOk =
        arabic.status === 200 && arabic.text.includes('lang="ar"') && arabic.text.includes('dir="rtl"');
      const englishOk =
        english.status === 200 && english.text.includes('lang="en"') && english.text.includes('dir="ltr"');
      results[`${route} ar/en`] = `${arabicOk ? "ar" : "ar:FAIL"}/${englishOk ? "en" : "en:FAIL"}`;
      if (!arabicOk) failures.push(`${route} did not render Arabic (RTL)`);
      if (!englishOk) failures.push(`${route} did not render English (LTR)`);
      bodies.push(arabic.text, english.text);
      if (arabicOk) auditedPages.push({ label: `${route} (ar)`, html: arabic.text });
      if (englishOk) auditedPages.push({ label: `${route} (en)`, html: english.text });
    }
    bodies.push(noChoice.text, storedEn.text, storedAr.text);
    if (storedEnglish) auditedPages.push({ label: "/ (en)", html: storedEn.text });

    // A link to a department that does not exist renders an empty catalogue,
    // which is worse than a 404 — the rail, drawer and footer (in both locales)
    // must only point at live departments, and every live department must be
    // reachable from the homepage and answer 200 over HTTP. The live set comes
    // from the same `categories` source the storefront reads, never a static
    // slug denylist or a hardcoded minimum department count.
    const departmentAudit = auditDepartmentLinks({
      homeHtml: home,
      sweptHtmls: bodies,
      liveSlugs: liveDepartmentSlugs,
    });
    const brokenDepartmentLinks = [
      ...departmentAudit.deadLinks,
      ...departmentAudit.invalidLinks,
    ];
    results["dead department links"] =
      brokenDepartmentLinks.length === 0 ? "none" : brokenDepartmentLinks.join(",");
    results["department links"] =
      departmentAudit.liveSlugs.length > 0
        ? `${departmentAudit.homeLinks.length}/${departmentAudit.liveSlugs.length} live`
        : "unavailable";
    if (departmentAudit.liveSlugs.length === 0) {
      failures.push("live department list unavailable");
    }
    if (departmentAudit.deadLinks.length > 0) {
      failures.push(`dead department links: ${departmentAudit.deadLinks.join(",")}`);
    }
    if (departmentAudit.invalidLinks.length > 0) {
      failures.push(`invalid department links: ${departmentAudit.invalidLinks.join(",")}`);
    }
    if (departmentAudit.unlinkedLive.length > 0) {
      failures.push(
        `live departments missing from home: ${departmentAudit.unlinkedLive.join(",")}`,
      );
    }
    for (const slug of departmentAudit.liveSlugs) {
      const departmentPage = await request(`/products?category=${encodeURIComponent(slug)}`);
      if (departmentPage.status !== 200) {
        failures.push(`/products?category=${slug} -> ${departmentPage.status}`);
      }
    }

    const health = await request("/api/health");
    const healthData = (health.payload?.data ?? {}) as { database?: string };
    results["/api/health"] = healthData.database ?? health.status;
    if (health.status !== 200 || healthData.database !== "ok") {
      failures.push(`/api/health -> ${health.status} (${describe(health)})`);
    }

    const omnibox = await request("/api/catalog/omnibox?q=key");
    const products = ((omnibox.payload?.data ?? {}) as { products?: { slug?: string; id?: string }[] })
      .products ?? [];
    results["/api/catalog/omnibox"] = `${omnibox.status}/${products.length} product(s)`;
    if (omnibox.status !== 200 || products.length === 0) {
      failures.push(`catalogue query -> ${omnibox.status} (${describe(omnibox)})`);
    }

    const slug = products[0]?.slug;
    let pageProductId: string | null = null;
    if (slug) {
      const detail = await request(`/products/${slug}`);
      results["/products/[slug]"] = detail.status;
      if (detail.status >= 400) failures.push(`product detail -> ${detail.status}`);

      // The buy box is the only place the shopper can act: if it stops
      // rendering, the page still returns 200 while nothing can be bought.
      if (!/rail-track/.test(detail.text)) failures.push("product page lost its related rail");
      // The first-visit default is Arabic, so accept either localized label.
      const hasBreadcrumb = /aria-label="(?:Breadcrumb|مسار التنقل)"/.test(detail.text);
      const hasAddToCart = /add[- ]?to[- ]?cart/i.test(detail.text);
      const hasBuyNow = /buy[- ]?now/i.test(detail.text);
      results["pdp buy box"] = `breadcrumb:${hasBreadcrumb ? "ok" : "no"} cart:${hasAddToCart ? "ok" : "no"} buy:${hasBuyNow ? "ok" : "no"}`;
      if (!hasBreadcrumb) failures.push("product page rendered no breadcrumb");
      if (!hasAddToCart) failures.push("product page rendered no add-to-cart action");
      if (!hasBuyNow) failures.push("product page rendered no buy-now action");
      // The card hands its id to the client component; read it the same way the
      // browser receives it instead of trusting a test-only shortcut.
      pageProductId = detail.text.match(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      )?.[0] ?? null;
      if (detail.status === 200) {
        auditedPages.push({ label: "/products/[slug]", html: detail.text });
      }
    }

    // Every rendered link and image on desktop and phone share the same DOM:
    // audit all collected AR/EN pages, then verify every internal destination
    // and local artwork URL over real HTTP against the running production build.
    const internalPaths = new Set<string>();
    const localImages = new Set<string>();
    let auditedAnchors = 0;
    let auditedImages = 0;
    const mediaIssues: string[] = [];
    for (const entry of auditedPages) {
      const audit = auditPageLinksAndImages({
        page: entry.label,
        html: entry.html,
        appOrigin: ORIGIN,
      });
      auditedAnchors += audit.anchorCount;
      auditedImages += audit.imageCount;
      for (const path of audit.internalPaths) internalPaths.add(path);
      for (const image of audit.localImages) localImages.add(image);
      mediaIssues.push(...audit.issues);
    }

    let brokenLinks = 0;
    for (const path of internalPaths) {
      const linked = await request(path);
      if (linked.status === 404 || linked.status === 410 || linked.status >= 500) {
        brokenLinks += 1;
        mediaIssues.push(`${path.slice(0, 100)} -> ${linked.status}`);
      }
    }

    let brokenImages = 0;
    for (const image of localImages) {
      const asset = await fetch(`${BASE}${image}`, { redirect: "manual" });
      const contentType = asset.headers.get("content-type") ?? "";
      await asset.arrayBuffer();
      if (asset.status !== 200 || (!contentType.startsWith("image/") && !image.startsWith("/_next/image"))) {
        brokenImages += 1;
        mediaIssues.push(`image ${image.slice(0, 80)} -> ${asset.status}`);
      }
    }

    const responsive = auditResponsiveCss(cssText);
    mediaIssues.push(...responsive.issues);
    results["links audited"] = `${auditedAnchors} anchor(s) / ${internalPaths.size} unique route(s)`;
    results["images audited"] = `${auditedImages} tag(s) / ${localImages.size} local asset(s)`;
    results["broken links / images"] =
      brokenLinks + brokenImages === 0 ? "none" : `${brokenLinks}/${brokenImages}`;
    results["responsive css"] = responsive.ok ? "mobile+desktop ok" : "FAIL";
    if (mediaIssues.length > 0) {
      failures.push(`link/image/responsive audit: ${mediaIssues.slice(0, 8).join("; ")}`);
    }

    // A verified account, created the way the app hashes passwords, so the
    // sign-in path can be exercised without an email delivery provider.
    const seeded = await db.seedVerifiedUser(smokeEmail, await hashPassword(smokePassword));
    results["seed verified user"] = seeded.ok;
    if (seeded.ok) smokeUserId = seeded.userId;
    else failures.push(seeded.reason);

    const csrf = await request("/api/auth/csrf");
    const token = typeof csrf.payload?.token === "string" ? csrf.payload.token : undefined;
    results["/api/auth/csrf"] = csrf.status;
    if (csrf.status !== 200 || !token) failures.push(`/api/auth/csrf -> ${csrf.status}`);

    const login = await request("/api/auth/email/login", {
      method: "POST",
      csrf: token,
      body: { email: smokeEmail, password: smokePassword },
    });
    results["POST /api/auth/email/login"] = login.status;
    if (login.status >= 400) failures.push(`sign-in -> ${login.status} (${describe(login)})`);

    const session = await request("/api/auth/session");
    const authenticated = ((session.payload?.data ?? {}) as { authenticated?: boolean }).authenticated;
    results["/api/auth/session"] = authenticated ?? session.status;
    if (authenticated !== true) failures.push("session not authenticated after sign-in");

    let productId: string | null = pageProductId;
    let productInputType: string | null = productId
      ? await db.productInputTypeById(productId)
      : null;
    let source = "product page";
    if (!productId) {
      const lookup = await db.firstProductId();
      productId = lookup.id;
      productInputType = lookup.inputType ?? null;
      source = lookup.id ? "database" : `database (${lookup.error ?? "unknown"})`;
    }
    results["product id source"] = productId ? source : `none: ${source}`;
    if (!productId) {
      failures.push(`no product id available for the cart test (${source})`);
    } else {
      // Some departments (top-ups, regional cards, activation keys) require a
      // delivery target; supply a synthetic smoke-only value matching the
      // server-owned input type so seeded catalogues exercise the cart too.
      const syntheticTarget =
        productInputType === "player-id"
          ? "123456789"
          : productInputType === "region"
            ? "global"
            : productInputType === "activation-email"
              ? smokeEmail
              : undefined;
      const add = await request("/api/cart/items", {
        method: "POST",
        csrf: token,
        body:
          syntheticTarget === undefined
            ? { productId, quantity: 1 }
            : { productId, quantity: 1, inputValue: syntheticTarget },
      });
      results["POST /api/cart/items"] = add.status;
      if (add.status >= 400) failures.push(`cart add -> ${add.status} (${describe(add)})`);

      const cart = await request("/api/cart");
      const items = ((cart.payload?.data ?? {}) as { items?: unknown[] }).items ?? [];
      results["/api/cart"] = `${cart.status}/${items.length} item(s)`;
      if (cart.status !== 200 || items.length < 1) failures.push("cart did not hold the added item");

      const checkout = await request("/api/checkout", { method: "POST", csrf: token, body: {} });
      const code = describe(checkout);
      results["POST /api/checkout"] = `${checkout.status} ${code}`;
      // With CHECKOUT_MODE=disabled the only correct answer is the deliberate
      // refusal. Any success would mean an order was created.
      if (checkout.status < 300) failures.push("checkout succeeded although CHECKOUT_MODE=disabled");
      else if (code !== "CHECKOUT_DISABLED") failures.push(`checkout -> ${checkout.status} (${code})`);
    }
  } catch (error) {
    // Name only: the message can echo a URL or a payload.
    failures.push(`smoke run aborted: ${error instanceof Error ? error.name : "Error"}`);
  } finally {
    server.kill("SIGKILL");
    const cleaned = await db.cleanup(smokeUserId, [...seenCartIds]);
    if (!cleaned.ok) failures.push(cleaned.reason);
    results["cleanup"] = cleaned.ok ? "removed" : "FAILED";
    // Counted after the server is stopped, so every request the run made is included.
    const securityAfter: SecurityFootprint | null = await db.securityFootprint();
    const securityFailures = securityGrowthFailures(securityBefore, securityAfter);
    failures.push(...securityFailures);
    results["security rows"] = securityFailures.length === 0 ? "unchanged" : "CHANGED";
    await db.close();
  }

  const report = { ok: failures.length === 0, results, failures, ms: Date.now() - startedAt };
  console.log(`runtime-smoke ${JSON.stringify(report)}`);
  return report.ok ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "UnknownError";
    console.log(`runtime-smoke ${JSON.stringify({ ok: false, error: name })}`);
    process.exit(1);
  });
