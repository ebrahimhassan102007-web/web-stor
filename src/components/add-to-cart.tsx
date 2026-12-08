"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { csrfFetch } from "@/lib/security/csrf-client";
import { REGION_CODES, type RegionCode } from "@/lib/i18n/dictionary";
import { validateFulfillmentTarget } from "@/lib/validation";
import { useCart } from "./cart-provider";
import { useI18n } from "./locale-provider";

export function AddToCart({
  productId,
  stock,
  inputType = "none",
  compact = false,
  showBuyNow = false,
}: {
  productId: number;
  stock: number;
  /** "player-id" shows an account-id field, "region" a region picker. */
  inputType?: string;
  compact?: boolean;
  /** Shows a safe "Buy Now" button that adds to cart and navigates to /checkout. */
  showBuyNow?: boolean;
}) {
  const router = useRouter();
  const { refresh } = useCart();
  const { t } = useI18n();
  const [quantity, setQuantity] = useState(1);
  const [playerId, setPlayerId] = useState("");
  const [activationEmail, setActivationEmail] = useState("");
  const [region, setRegion] = useState<RegionCode>("global");
  const [state, setState] = useState<"idle" | "busy" | "added" | "error">("idle");
  const [message, setMessage] = useState("");

  const inStock = stock > 0;
  const maxQty = Math.min(stock, 99);

  const inputValue =
    inputType === "player-id"
      ? playerId.trim() || undefined
      : inputType === "region"
        ? region
        : inputType === "activation-email"
          ? activationEmail.trim() || undefined
          : undefined;

  async function add(goCheckout = false) {
    if (!inStock || state === "busy") return;
    setMessage("");
    if (inputType === "player-id" && !playerId.trim()) {
      setState("error");
      setMessage(t.add.playerIdRequired);
      return;
    }
    const target = validateFulfillmentTarget(inputType, inputValue);
    if (!target.ok) {
      setState("error");
      setMessage(t.add.targetInvalid);
      return;
    }
    setState("busy");
    try {
      const res = await csrfFetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId,
          quantity,
          inputValue: target.value ?? undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.ok) {
        await refresh();
        if (goCheckout) {
          router.push("/checkout");
          return;
        }
        setState("added");
        setTimeout(() => setState("idle"), 1800);
      } else {
        setState("error");
        setMessage(
          body?.error === "OUT_OF_STOCK"
            ? t.add.outOfStock
            : body?.error === "INVALID_FULFILLMENT_TARGET"
              ? t.add.targetInvalid
              : body?.error === "RATE_LIMITED"
                ? t.add.errRateLimited
                : t.add.errAdd,
        );
        setTimeout(() => setState("idle"), 2500);
      }
    } catch {
      setState("error");
      setMessage(t.add.errNetwork);
      setTimeout(() => setState("idle"), 2500);
    }
  }

  return (
    <div className={compact ? "" : "space-y-3.5"}>
      {!compact && inStock && inputType === "player-id" && (
        <div>
          <label htmlFor={`player-id-${productId}`} className="mb-1 block text-xs font-bold">
            🎮 {t.product.playerIdLabel}
          </label>
          <input
            id={`player-id-${productId}`}
            type="text"
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            maxLength={64}
            required
            aria-invalid={state === "error" && !playerId.trim()}
            value={playerId}
            onChange={(e) => {
              setPlayerId(e.target.value);
              if (state === "error") {
                setState("idle");
                setMessage("");
              }
            }}
            placeholder={t.product.playerIdPlaceholder}
            className="input-dark"
          />
          <p className="mt-1 text-[0.7rem] text-muted">{t.product.playerIdHint}</p>
        </div>
      )}

      {!compact && inStock && inputType === "activation-email" && (
        <div>
          <label htmlFor={`activation-email-${productId}`} className="mb-1 block text-xs font-bold">
            ✉️ {t.product.activationEmailLabel}
          </label>
          <input
            id={`activation-email-${productId}`}
            type="email"
            dir="ltr"
            autoComplete="email"
            maxLength={254}
            required
            aria-invalid={state === "error"}
            value={activationEmail}
            onChange={(e) => {
              setActivationEmail(e.target.value);
              if (state === "error") {
                setState("idle");
                setMessage("");
              }
            }}
            placeholder={t.product.activationEmailPlaceholder}
            className="input-dark"
          />
          <p className="mt-1 text-[0.7rem] text-muted">{t.product.activationEmailHint}</p>
        </div>
      )}

      {!compact && inStock && inputType === "region" && (
        <div>
          <label htmlFor={`region-${productId}`} className="mb-1 block text-xs font-bold">
            🌐 {t.product.regionLabel}
          </label>
          <select
            id={`region-${productId}`}
            value={region}
            onChange={(e) => setRegion(e.target.value as RegionCode)}
            className="input-dark cursor-pointer"
          >
            {REGION_CODES.map((code) => (
              <option key={code} value={code}>
                {t.regions[code]}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[0.7rem] text-muted">{t.product.regionHint}</p>
        </div>
      )}

      {!compact && inStock && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-muted">{t.mp.pdp.quantityLabel}</span>
          <div className="inline-flex items-center overflow-hidden rounded-lg border border-edge bg-raised">
            <button
              type="button"
              aria-label={t.add.decrease}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="h-9 w-9 text-base font-bold text-muted transition duration-[var(--dur-press)] hover:bg-hover hover:text-foreground active:scale-95 disabled:opacity-40"
              disabled={quantity <= 1}
            >
              −
            </button>
            <span className="w-9 text-center text-sm font-bold tabular-nums">{quantity}</span>
            <button
              type="button"
              aria-label={t.add.increase}
              onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
              className="h-9 w-9 text-base font-bold text-muted transition duration-[var(--dur-press)] hover:bg-hover hover:text-foreground active:scale-95 disabled:opacity-40"
              disabled={quantity >= maxQty}
            >
              +
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {/* Announces the add-to-cart state to screen readers; the visible label
            alone changes silently. Errors keep their own role="alert" below. */}
        <span role="status" aria-live="polite" className="sr-only">
          {state === "busy" ? t.add.adding : state === "added" ? t.add.added : ""}
        </span>
        <button
          type="button"
          onClick={() => void add(false)}
          disabled={!inStock || state === "busy"}
          className={`btn-primary relative w-full ${compact ? "px-3.5 py-2 text-xs" : "min-h-11 py-2.5 text-sm"} ${
            state === "added" ? "add-success" : ""
          }`}
        >
          {state === "busy" && <span className="btn-spinner" aria-hidden="true" />}
          {state === "busy"
            ? t.add.adding
            : state === "added"
              ? t.add.added
              : inStock
                ? t.add.addToCart
                : t.add.outOfStock}
          {state === "added" && (
            <span className="add-fly" aria-hidden="true">
              +{quantity}
            </span>
          )}
        </button>

        {!compact && showBuyNow && inStock && (
          <button
            type="button"
            onClick={() => void add(true)}
            disabled={state === "busy"}
            className="btn-buy min-h-11 w-full py-2.5 text-sm"
          >
            ⚡ {t.mp.pdp.buyNow}
          </button>
        )}
      </div>

      {state === "error" && message && (
        <p role="alert" className="text-xs font-semibold text-primary">
          {message}
        </p>
      )}
    </div>
  );
}

export const AddToCartButton = AddToCart;
