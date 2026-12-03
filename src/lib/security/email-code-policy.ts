/**
 * Email verification code policy (S-01).
 *
 * The constants live in their own dependency-free module so domain logic that
 * must run outside a React Server Component — the registration claim, which is
 * proved on PGlite in the test suite — can read them without pulling in the
 * `server-only` delivery module.
 */
/** A six-digit code is valid for ten minutes. */
export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
/** One code per address per minute, enforced by a persistent row lock. */
export const EMAIL_RESEND_COOLDOWN_MS = 60 * 1000;
/** Five wrong digits lock the code until a fresh one is issued. */
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
