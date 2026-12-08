/**
 * Retired legacy entry point.
 *
 * This file previously contained an unguarded registration/cart/checkout writer
 * and disabled PostgreSQL certificate verification. It is intentionally kept as
 * a failing shim so old manual invocations cannot silently create data. The
 * production postbuild hook is GET-only (`production-read-smoke.ts`); isolated
 * CI writes use `npm run test:write-smoke` and the strict local-test gate.
 */
console.error(
  "Legacy postbuild smoke is disabled; use the GET-only postbuild hook or the isolated CI write-smoke command.",
);
process.exitCode = 1;
