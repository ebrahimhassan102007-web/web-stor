"use client";

import { useState } from "react";
import { csrfFetch } from "@/lib/security/csrf-client";
import { HONEYPOT_FIELD } from "@/lib/security/honeypot";
import { useI18n } from "@/components/locale-provider";

type InquiryResponse = { ok?: boolean; error?: string };

export function ListingInquiryForm({
  listingId,
  listingTitle,
}: {
  listingId: string;
  listingTitle: string;
}) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [senderName, setSenderName] = useState("");
  const [contactValue, setContactValue] = useState("");
  const [preferredContact, setPreferredContact] = useState<"phone" | "whatsapp" | "email">("whatsapp");
  const [message, setMessage] = useState(
    ar ? `مرحبًا، أرغب في الاستفسار عن: ${listingTitle}` : `Hi, I'm interested in: ${listingTitle}`,
  );
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await csrfFetch("/api/marketplaces/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId,
          senderName,
          contactValue,
          preferredContact,
          message,
          [HONEYPOT_FIELD]: trap,
        }),
      });
      const body = (await res.json().catch(() => null)) as InquiryResponse | null;
      if (!res.ok || !body?.ok) {
        if (body?.error === "SELF_INQUIRY") {
          setError(ar ? "لا يمكنك إرسال استفسار لإعلانك الخاص." : "You cannot send an inquiry on your own listing.");
        } else if (body?.error === "RATE_LIMITED") {
          setError(ar ? "تم تجاوز حد الإرسال المؤقت. حاول لاحقًا." : "Too many inquiries right now. Try again later.");
        } else {
          setError(
            ar
              ? "تحقق من كتابة اسمك ووسيلة تواصل صحيحة (موبايل مصري أو بريد) ورسالة لا تقل عن 10 أحرف."
              : "Check your name, valid Egyptian mobile/email, and a message of at least 10 characters.",
          );
        }
        setBusy(false);
        return;
      }
      setDone(true);
    } catch {
      setError(ar ? "تعذر إرسال الرسالة. حاول مجددًا." : "Could not send inquiry. Please try again.");
    }
    setBusy(false);
  }

  if (done) {
    return (
      <div
        role="status"
        className="rounded-xl border border-success/35 bg-success/10 p-4 text-sm font-bold text-success"
      >
        {ar
          ? "تم إرسال رسالتك إلى المعلن داخل لوحة البائع بنجاح."
          : "Your inquiry was sent to the advertiser's seller inbox."}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      {/* Anti-bot honeypot: visually hidden, left empty by real visitors. */}
      <div aria-hidden="true" className="hidden">
        <label htmlFor="inq-website">Website</label>
        <input
          id="inq-website"
          name={HONEYPOT_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={trap}
          onChange={(e) => setTrap(e.target.value)}
        />
      </div>

      <div>
        <label htmlFor="inq-name" className="mb-1 block text-xs font-bold">
          {ar ? "الاسم" : "Your name"}
        </label>
        <input
          id="inq-name"
          type="text"
          required
          minLength={2}
          maxLength={120}
          value={senderName}
          onChange={(e) => setSenderName(e.target.value)}
          className="input-dark"
          placeholder={ar ? "مثال: أحمد محمود" : "e.g. Ahmed Mahmoud"}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="inq-contact" className="mb-1 block text-xs font-bold">
            {ar ? "موبايلك أو بريدك للتواصل" : "Your mobile or email"}
          </label>
          <input
            id="inq-contact"
            type="text"
            required
            maxLength={160}
            value={contactValue}
            onChange={(e) => setContactValue(e.target.value)}
            dir="ltr"
            className="input-dark"
            placeholder="010xxxxxxxx / name@example.com"
          />
        </div>
        <div>
          <label htmlFor="inq-pref" className="mb-1 block text-xs font-bold">
            {ar ? "تفضيل الرد" : "Preferred reply"}
          </label>
          <select
            id="inq-pref"
            value={preferredContact}
            onChange={(e) => setPreferredContact(e.target.value as "phone" | "whatsapp" | "email")}
            className="input-dark"
          >
            <option value="whatsapp">{ar ? "واتساب" : "WhatsApp"}</option>
            <option value="phone">{ar ? "اتصال هاتفي" : "Phone call"}</option>
            <option value="email">{ar ? "بريد إلكتروني" : "Email"}</option>
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="inq-message" className="mb-1 block text-xs font-bold">
          {ar ? "رسالتك للمعلن" : "Message to advertiser"}
        </label>
        <textarea
          id="inq-message"
          required
          minLength={10}
          maxLength={2000}
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="input-dark min-h-24 py-2.5"
        />
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-primary/35 bg-primary/10 px-3 py-2 text-xs font-bold text-primary">
          {error}
        </p>
      )}

      <button type="submit" disabled={busy} className="btn-primary w-full py-3">
        {busy
          ? ar
            ? "جاري الإرسال..."
            : "Sending..."
          : ar
            ? "إرسال طلب / استفسار للمعلن"
            : "Send inquiry to advertiser"}
      </button>
    </form>
  );
}
