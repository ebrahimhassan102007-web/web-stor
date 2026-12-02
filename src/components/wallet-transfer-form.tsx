"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/locale-provider";
import { fill } from "@/lib/i18n/dictionary";
import { formatCents } from "@/lib/money";
import { csrfFetch } from "@/lib/security/csrf-client";
import { HoneypotField } from "@/components/honeypot-field";
import { HONEYPOT_FIELD } from "@/lib/security/honeypot";
import { WALLET_DESTINATIONS, WALLET_SOURCES } from "@/lib/wallet-transfer/wallets";
import { transferWalletLabel } from "@/lib/wallet-transfer/status-labels";

type Quote = {
  feeMinor: number;
  totalMinor: number;
  minAmountMinor: number;
  maxAmountMinor: number;
};

type CreatedOrder = {
  orderNumber: string;
  status: string;
};

/**
 * Create-form for a wallet transfer request.
 *
 * Everything security-critical happens on the server: the fee and total
 * shown here come from the server quote (and are recomputed again on
 * creation), the status/owner/order number are server values, and the
 * `Idempotency-Key` header makes an accidental double-submit return the
 * original order instead of a second one.
 */
export function WalletTransferForm() {
  const { t, locale } = useI18n();
  const router = useRouter();

  const [source, setSource] = useState<string>("vodafone_cash");
  const [destination, setDestination] = useState<string>("instapay");
  const [amount, setAmount] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteState, setQuoteState] = useState<"idle" | "loading" | "ready" | "invalid">("idle");
  const [submitting, setSubmitting] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedOrder | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const routerRefresh = router.refresh;

  // Server quote — debounced so typing does not hammer the endpoint. All
  // state updates live inside the timer callback (never sync in the effect
  // body) to avoid cascading renders.
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const minor = Math.round(Number.parseFloat(amount) * 100);
      if (!Number.isFinite(minor) || minor < 100) {
        setQuote(null);
        setQuoteState("idle");
        return;
      }
      setQuoteState("loading");
      try {
        const url = `/api/wallet/transfers/quote?source=${encodeURIComponent(source)}&destination=${encodeURIComponent(destination)}&amountMinor=${minor}`;
        const response = await fetch(url, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as
          | {
              ok: boolean;
              data?: Quote;
              error?: string;
            }
          | null;
        if (!response.ok || !body?.ok || !body.data) {
          setQuote(null);
          setQuoteState(response.status === 400 ? "invalid" : "idle");
          return;
        }
        setQuote(body.data);
        setQuoteState("ready");
      } catch {
        if (!controller.signal.aborted) {
          setQuote(null);
          setQuoteState("idle");
        }
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [source, destination, amount]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || created) return;
    setErrorKey(null);

    const minor = Math.round(Number.parseFloat(amount) * 100);
    if (!Number.isFinite(minor) || minor < 100) {
      setErrorKey("errorInvalidInput");
      return;
    }
    // First attempt pins the key; a retry after a network blip replays the
    // same request server-side instead of creating a second order.
    idempotencyKeyRef.current ??=
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;

    setSubmitting(true);
    try {
      const response = await csrfFetch("/api/wallet/transfers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          source,
          destination,
          amountMinor: minor,
          [HONEYPOT_FIELD]: honeypot,
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | { ok: boolean; error?: string; data?: { order?: CreatedOrder } }
        | null;
      if (!response.ok || !body?.ok || !body.data?.order) {
        const code = body?.error ?? "";
        if (code === "ACTIVE_TRANSFER_EXISTS") setErrorKey("errorActiveExists");
        else if (code === "RATE_LIMITED") setErrorKey("errorRateLimited");
        else if (code === "AMOUNT_OUT_OF_RANGE" || code === "ROUTE_UNAVAILABLE")
          setErrorKey("errorInvalidInput");
        else setErrorKey("errorNetwork");
        return;
      }
      setCreated(body.data.order);
      idempotencyKeyRef.current = null;
      routerRefresh();
    } catch {
      setErrorKey("errorNetwork");
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <div
        role="status"
        data-testid="transfer-success"
        className="mp-card border-success/30 bg-success/[0.06] p-5 space-y-2"
      >
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="text-lg">
            ✓
          </span>
          <h2 className="text-sm font-extrabold sm:text-base">{t.transfer.successTitle}</h2>
        </div>
        <p className="text-sm font-bold" dir="ltr">
          {fill(t.transfer.successOrder, { number: created.orderNumber })}
        </p>
        <p>
          <span className="badge-champagne">
            {created.status === "under_review"
              ? t.transfer.statusUnderReview
              : t.transfer.statusPending}
          </span>
        </p>
        <p className="text-xs leading-relaxed text-muted sm:text-sm">
          {t.transfer.statusMessage}
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <a
            href={`/account/wallet/transfers/${created.orderNumber}`}
            className="btn-primary px-4 py-2 text-xs"
          >
            {t.transfer.activeOpen}
          </a>
          <a href="/account/wallet" className="btn-secondary px-4 py-2 text-xs">
            {t.transfer.backToWallet}
          </a>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={submit}
      data-testid="transfer-form"
      className="mp-card p-4 space-y-4 sm:p-5"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="transfer-source"
            className="mb-1.5 block text-xs font-bold text-muted sm:text-sm"
          >
            {t.transfer.fromLabel}
          </label>
          <select
            id="transfer-source"
            data-testid="transfer-source"
            value={source}
            onChange={(event) => setSource(event.target.value)}
            className="input-dark min-h-12 w-full"
          >
            {WALLET_SOURCES.map((wallet) => (
              <option key={wallet} value={wallet}>
                {transferWalletLabel(t, wallet)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            htmlFor="transfer-destination"
            className="mb-1.5 block text-xs font-bold text-muted sm:text-sm"
          >
            {t.transfer.toLabel}
          </label>
          <select
            id="transfer-destination"
            data-testid="transfer-destination"
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            className="input-dark min-h-12 w-full"
          >
            {WALLET_DESTINATIONS.map((wallet) => (
              <option key={wallet} value={wallet}>
                {transferWalletLabel(t, wallet)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label
          htmlFor="transfer-amount"
          className="mb-1.5 block text-xs font-bold text-muted sm:text-sm"
        >
          {t.transfer.amountLabel}
        </label>
        <input
          id="transfer-amount"
          data-testid="transfer-amount"
          type="number"
          inputMode="decimal"
          min={quote ? quote.minAmountMinor / 100 : 50}
          max={quote ? quote.maxAmountMinor / 100 : undefined}
          step="0.01"
          placeholder={t.transfer.amountPlaceholder}
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          required
          className="input-dark min-h-12 w-full"
        />
        {quoteState === "invalid" && amount ? (
          <p className="mt-1.5 text-[0.7rem] text-muted sm:text-xs">
            {t.transfer.quoteUnavailable}
          </p>
        ) : null}
      </div>

      {/* Server-owned numbers: shown from the quote, recomputed on create. */}
      <dl className="grid gap-2 rounded-lg border border-edge bg-raised/50 p-3 text-xs sm:text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-muted">{t.transfer.feeLabel}</dt>
          <dd data-testid="transfer-fee" className="font-extrabold tabular-nums">
            {quoteState === "loading"
              ? t.transfer.quoteLoading
              : quote
                ? formatCents(quote.feeMinor, locale)
                : "—"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-edge pt-2">
          <dt className="font-bold">{t.transfer.totalLabel}</dt>
          <dd data-testid="transfer-total" className="font-black tabular-nums">
            {quoteState === "loading"
              ? t.transfer.quoteLoading
              : quote
                ? formatCents(quote.totalMinor, locale)
                : "—"}
          </dd>
        </div>
      </dl>
      <p className="-mt-2 text-[0.68rem] text-muted">{t.transfer.feeNote}</p>

      {errorKey ? (
        <p role="alert" data-testid="transfer-error" className="text-xs font-bold text-red-400 sm:text-sm">
          {t.transfer[errorKey as keyof typeof t.transfer] as string}
        </p>
      ) : null}

      <div className="relative">
        <HoneypotField value={honeypot} onChange={setHoneypot} />
        <button
          type="submit"
          data-testid="transfer-submit"
          disabled={submitting}
          className="btn-primary min-h-12 w-full px-4 py-3 text-sm disabled:opacity-60"
        >
          {submitting ? t.transfer.submitting : t.transfer.submit}
        </button>
      </div>
    </form>
  );
}
