"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/locale-provider";
import { csrfFetch } from "@/lib/security/csrf-client";

/**
 * Customer actions for one transfer request: submit the wallet transaction
 * reference (evidence only — never a verification) and cancel while the
 * request is still pre-review. Both endpoints are owner-scoped and the
 * server's state machine decides what is allowed.
 */
export function WalletTransferActions({
  orderNumber,
  status,
  hasReference,
}: {
  orderNumber: string;
  status: string;
  hasReference: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const canSubmitReference =
    !hasReference && (status === "pending" || status === "awaiting_verification");
  const canCancel = status === "pending" || status === "awaiting_verification";

  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState<"reference" | "cancel" | null>(null);
  const [message, setMessage] = useState<
    { kind: "ok" | "error"; text: string } | null
  >(null);

  async function submitReference(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setMessage(null);
    setBusy("reference");
    try {
      const response = await csrfFetch(
        `/api/wallet/transfers/${orderNumber}/reference`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reference }),
        },
      );
      const body = (await response.json().catch(() => null)) as
        | { ok: boolean; error?: string }
        | null;
      if (!response.ok || !body?.ok) {
        setMessage({
          kind: "error",
          text:
            body?.error === "RATE_LIMITED"
              ? t.transfer.errorRateLimited
              : body?.error === "INVALID_INPUT"
                ? t.transfer.errorInvalidInput
                : t.transfer.errorNetwork,
        });
        return;
      }
      setMessage({ kind: "ok", text: t.transfer.referenceSubmitted });
      setReference("");
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: t.transfer.errorNetwork });
    } finally {
      setBusy(null);
    }
  }

  async function cancelRequest() {
    if (busy) return;
    if (!window.confirm(t.transfer.cancel)) return;
    setMessage(null);
    setBusy("cancel");
    try {
      const response = await csrfFetch(
        `/api/wallet/transfers/${orderNumber}/cancel`,
        { method: "POST", headers: { "Content-Type": "application/json" } },
      );
      const body = (await response.json().catch(() => null)) as
        | { ok: boolean; error?: string }
        | null;
      if (!response.ok || !body?.ok) {
        setMessage({
          kind: "error",
          text:
            body?.error === "INVALID_TRANSFER_STATE"
              ? t.transfer.errorActiveExists
              : body?.error === "RATE_LIMITED"
                ? t.transfer.errorRateLimited
                : t.transfer.errorNetwork,
        });
        return;
      }
      setMessage({ kind: "ok", text: t.transfer.cancelled });
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: t.transfer.errorNetwork });
    } finally {
      setBusy(null);
    }
  }

  if (!canSubmitReference && !canCancel) return null;

  return (
    <div className="mp-card p-4 space-y-4 sm:p-5">
      {canSubmitReference ? (
        <form onSubmit={submitReference} data-testid="reference-form" className="space-y-3">
          <div>
            <h2 className="text-sm font-extrabold sm:text-base">
              {t.transfer.referenceTitle}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
              {t.transfer.referenceHint}
            </p>
          </div>
          <label htmlFor="payment-reference" className="sr-only">
            {t.transfer.referenceTitle}
          </label>
          <input
            id="payment-reference"
            data-testid="reference-input"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder={t.transfer.referencePlaceholder}
            minLength={4}
            maxLength={128}
            pattern="[A-Za-z0-9][A-Za-z0-9 .:/_-]*"
            required
            autoComplete="off"
            className="input-dark min-h-12 w-full"
            dir="ltr"
          />
          <button
            type="submit"
            data-testid="reference-submit"
            disabled={busy !== null}
            className="btn-primary min-h-11 w-full px-4 py-2.5 text-sm disabled:opacity-60"
          >
            {busy === "reference" ? t.transfer.submitting : t.transfer.referenceSubmit}
          </button>
        </form>
      ) : null}

      {canCancel ? (
        <button
          type="button"
          data-testid="transfer-cancel"
          onClick={cancelRequest}
          disabled={busy !== null}
          className="btn-secondary min-h-11 w-full px-4 py-2.5 text-sm disabled:opacity-60"
        >
          {busy === "cancel" ? t.transfer.submitting : t.transfer.cancel}
        </button>
      ) : null}

      {message ? (
        <p
          role="status"
          data-testid="transfer-action-message"
          className={`text-xs font-bold sm:text-sm ${
            message.kind === "ok" ? "text-success" : "text-red-400"
          }`}
        >
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
