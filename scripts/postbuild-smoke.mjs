/**
 * Post-build runtime smoke test.
 *
 * `READY` says the build produced artifacts. It says nothing about whether the
 * server answers: every storefront page is dynamic, so a database that is
 * unreachable *at request time* still produces a green deployment whose every
 * URL returns 500. `deployment-verification` (prebuild) proves the data path;
 * this proves the HTTP surface — it boots the built app in the same container,
 * with the same environment and credentials, and exercises the pages and the
 * auth/cart/checkout API the way a browser would.
 *
 * Print discipline: paths, status codes and error codes only. Response bodies
 * are never echoed in full, and no environment value is logged.
 *
 *   SMOKE_DEPLOYMENT=1 npm run build     # opt-in, runs after `next build`
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(import.meta.url);

const PORT = Number(process.env.SMOKE_PORT ?? 4311);
const BASE = `http://127.0.0.1:${PORT}`;
const ORIGIN = process.env.APP_ORIGIN ?? BASE;
const startedAt = Date.now();

/** Minimal cookie jar: the app sets session, cart and CSRF cookies. */
const jar = new Map();

function rememberCookies(response) {
  const raw = response.headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const [pair] = line.split(";");
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (value === "" || /expires=Thu, 01 Jan 1970/i.test(line)) jar.delete(name);
    else jar.set(name, value);
  }
}

function cookieHeader() {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function request(path, { method = "GET", body, csrf } = {}) {
  const headers = { origin: ORIGIN, accept: "text/html,application/json" };
  const cookies = cookieHeader();
  if (cookies) headers.cookie = cookies;
  if (body !== undefined) headers["content-type"] = "application/json";
  if (csrf) headers["x-csrf-token"] = csrf;

  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  rememberCookies(response);

  const type = response.headers.get("content-type") ?? "";
  let payload = null;
  const text = await response.text();
  if (type.includes("application/json")) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  return { status: response.status, payload, length: text.length, text };
}

/** A short, secret-free description of a failure. */
function describe(result) {
  if (!result.payload) return `status ${result.status}`;
  const error = result.payload.error ?? result.payload.code ?? result.payload.message;
  if (typeof error === "string") return error.slice(0, 120);
  if (error && typeof error === "object" && typeof error.code === "string") {
    return error.code.slice(0, 60);
  }
  return result.payload.ok === false ? "ok:false" : `status ${result.status}`;
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.status === 200) return true;
      // A 503 means the server is up but unhealthy: that is a real failure and
      // is reported by the health check below, not retried into a timeout.
      if (response.status >= 500) return true;
    } catch {
      /* not listening yet */
    }
    await delay(750);
  }
  return false;
}

async function main() {
  if (process.env.SMOKE_DEPLOYMENT !== "1") {
    console.log("runtime-smoke skipped (set SMOKE_DEPLOYMENT=1 to run it)");
    return 0;
  }

  const server = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "-p", String(PORT)],
    { env: { ...process.env, NODE_ENV: "production" }, stdio: "ignore" },
  );

  const results = {};
  const failures = [];

  try {
    if (!(await waitForServer())) {
      console.log(
        `runtime-smoke ${JSON.stringify({ ok: false, failures: ["server did not start"], ms: Date.now() - startedAt })}`,
      );
      return 1;
    }

    const pages = [
      "/",
      "/products",
      "/products?category=security&sort=popular",
      "/offers",
      "/login",
      "/cart",
      "/checkout",
      "/faq",
    ];
    for (const path of pages) {
      const result = await request(path);
      const key = path === "/" ? "/" : path.split("?")[0];
      results[key] = result.status;
      if (result.status >= 400) failures.push(`${key} -> ${result.status} (${describe(result)})`);
    }

    const health = await request("/api/health");
    results["/api/health"] = health.payload?.data?.database ?? health.status;
    if (health.status !== 200 || health.payload?.data?.database !== "ok") {
      failures.push(`/api/health -> ${health.status} (${describe(health)})`);
    }

    // A real product, read over the API the storefront itself uses.
    const omnibox = await request("/api/catalog/omnibox?q=key");
    const slug = omnibox.payload?.data?.products?.[0]?.slug;
    results["/api/catalog/omnibox"] = omnibox.status;
    if (omnibox.status !== 200) failures.push(`/api/catalog/omnibox -> ${omnibox.status}`);

    if (typeof slug === "string") {
      const detail = await request(`/products/${slug}`);
      results["/products/[slug]"] = detail.status;
      if (detail.status >= 400) failures.push(`/products/${slug} -> ${detail.status}`);
    } else {
      failures.push("catalogue returned no product to open");
    }

    // Mutations need both a CSRF token and a cookie carrying it.
    const csrf = await request("/api/auth/csrf");
    const token = csrf.payload?.token;
    results["/api/auth/csrf"] = csrf.status;
    if (csrf.status !== 200 || typeof token !== "string") {
      failures.push(`/api/auth/csrf -> ${csrf.status}`);
    }

    const email = `smoke+${randomBytes(4).toString("hex")}@evora.test`;
    const password = `Smoke-${randomBytes(12).toString("hex")}`;
    const register = await request("/api/auth/email/register", {
      method: "POST",
      csrf: token,
      body: { displayName: "Smoke Test", email, password, accountType: "customer" },
    });
    results["POST /api/auth/email/register"] = register.payload?.ok ?? register.status;
    if (register.status >= 500 || register.status === 403) {
      failures.push(`register -> ${register.status} (${describe(register)})`);
    }

    const session = await request("/api/auth/session");
    results["/api/auth/session"] = session.payload?.data?.authenticated ?? session.status;
    if (session.payload?.data?.authenticated !== true) {
      failures.push(`session not authenticated after register (${describe(session)})`);
    }

    // The cart API takes an id, so read one the same way the page does.
    const productId = await firstProductId();
    if (!productId) {
      failures.push("no product id available for the cart test");
    } else {
      const add = await request("/api/cart/items", {
        method: "POST",
        csrf: token,
        body: { productId, quantity: 1 },
      });
      results["POST /api/cart/items"] = add.status;
      if (add.status >= 400) failures.push(`cart add -> ${add.status} (${describe(add)})`);

      const cart = await request("/api/cart");
      const items = cart.payload?.data?.items?.length ?? 0;
      results["/api/cart"] = `${cart.status}/${items} item(s)`;
      if (cart.status !== 200 || items < 1) failures.push(`cart did not hold the added item`);

      const checkout = await request("/api/checkout", { method: "POST", csrf: token, body: {} });
      results["POST /api/checkout"] = checkout.status;
      // A validation rejection is the correct answer to an empty payload; only
      // a server error means checkout is broken.
      if (checkout.status >= 500) failures.push(`checkout -> ${checkout.status} (${describe(checkout)})`);
    }
  } finally {
    server.kill("SIGKILL");
  }

  const report = {
    ok: failures.length === 0,
    results,
    failures,
    ms: Date.now() - startedAt,
  };
  console.log(`runtime-smoke ${JSON.stringify(report)}`);
  return report.ok ? 0 : 1;
}

/** One published product id, read straight from the database. */
async function firstProductId() {
  try {
    const pg = await import("pg");
    const Client = pg.Client ?? pg.default?.Client;
    if (!Client) return null;
    const client = new Client({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    await client.connect();
    const { rows } = await client.query(
      "select id from products where is_active order by created_at desc limit 1",
    );
    await client.end();
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.log(`runtime-smoke ${JSON.stringify({ ok: false, error: String(error?.name ?? "error") })}`);
    process.exit(1);
  });
