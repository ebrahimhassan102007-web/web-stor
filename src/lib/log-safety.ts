/**
 * Log-safe error fingerprinting (S-15).
 *
 * Driver errors from Drizzle/pg embed the rendered SQL and its bound
 * parameters, which routinely contain customer emails, cart ids and order
 * references. Persisting the raw object therefore leaks personal data into log
 * storage. Only the error class name and a short driver/`Error` code are safe
 * and are all that triage actually needs.
 *
 * This module is deliberately dependency-free so it can be unit tested without
 * the server-only runtime.
 */
export type LogSafeError = { name: string; code?: string };

export function safeErrorForLog(err: unknown): LogSafeError {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    return {
      name: err.name,
      ...(typeof code === "string" && /^[A-Za-z0-9._-]{1,32}$/.test(code)
        ? { code }
        : {}),
    };
  }
  return { name: typeof err };
}

/**
 * Redact personal and sealed data from free text before it reaches a log line
 * (S-27). Matches email addresses, sealed `ef1:` envelopes, and long hex or
 * base64url runs that look like key material. Use it when a message must
 * include a caller-supplied string at all; prefer logging constant labels.
 */
export function redactSensitive(text: string): string {
  return text
    .replace(/ef1:[A-Za-z0-9._-]{1,64}:[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]{22}/g, "[sealed]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b[a-fA-F0-9]{48,}\b/g, "[hex]")
    .replace(/\b[A-Za-z0-9_-]{43,}\b/g, "[token]");
}
