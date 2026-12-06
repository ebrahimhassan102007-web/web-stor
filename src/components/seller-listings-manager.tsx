"use client";

import { useState } from "react";
import Link from "next/link";
import { csrfFetch } from "@/lib/security/csrf-client";
import { useI18n } from "@/components/locale-provider";
import {
  ADVERTISER_ROLE_OPTIONS,
  CONTACT_METHOD_OPTIONS,
  EGYPT_GOVERNORATES,
  NATIONWIDE_OPTION,
  PRICE_TYPE_OPTIONS,
  getMarketplace,
  marketplaces,
  type AdvertiserRole,
  type ContactMethod,
  type ListingStatus,
  type MarketplaceSlug,
  type PriceType,
} from "@/lib/marketplaces";
import {
  advertiserRoleLabel,
  formatListingDate,
  formatListingPrice,
  formatLocation,
  listingStatusLabel,
} from "@/lib/marketplace/listing-presentation";
import type { ListingImageMeta } from "@/lib/marketplace/listing-store";

export type SellerHubSelectionView = {
  marketplaceSlug: MarketplaceSlug;
  advertiserRole: AdvertiserRole;
};

export type SellerListingItem = {
  id: string;
  marketplaceSlug: MarketplaceSlug;
  category: string;
  title: string;
  description: string;
  priceType: PriceType;
  priceEgp: number;
  pricePeriod: string;
  governorate: string;
  city: string;
  area: string;
  advertiserRole: AdvertiserRole;
  contactMethod: ContactMethod;
  contactPhone: string;
  attributes: Record<string, unknown>;
  status: ListingStatus;
  moderationReason: string;
  updatedAtIso: string;
  images: ListingImageMeta[];
};

export type SellerInquiryView = {
  id: string;
  listingId: string;
  listingTitle: string;
  senderName: string;
  contactValue: string;
  preferredContact: string;
  message: string;
  status: "new" | "read" | "closed";
  createdAtIso: string;
};

type ApiOk<T> = { ok: true } & T;
type ApiErr = { ok: false; error?: string; detail?: string };

function buildDefaultsForHub(slug: MarketplaceSlug, role: AdvertiserRole, phone: string) {
  const market = getMarketplace(slug) ?? marketplaces[0];
  const attrs: Record<string, string | number | boolean> = {};
  for (const field of market.attributes) {
    if (field.type === "select" && field.options?.[0] && field.required) {
      attrs[field.key] = field.options[0].value;
    } else if (field.type === "boolean") {
      attrs[field.key] = false;
    }
  }
  return {
    marketplaceSlug: market.slug,
    category: market.categories[0]?.value ?? "",
    title: "",
    description: "",
    priceType: "fixed" as PriceType,
    priceEgp: "",
    pricePeriod: market.pricePeriods[0]?.value ?? "total",
    governorate: market.allowNationwideLocation ? "all" : "cairo",
    city: "",
    area: "",
    advertiserRole: role,
    contactMethod: "whatsapp" as ContactMethod,
    contactPhone: phone,
    attributes: attrs,
  };
}

export function SellerListingsManager({
  storageReady,
  canPublish,
  defaultPhone,
  defaultRole,
  initialHub,
  initialSelectedHubs,
  initialListings,
  initialInquiries,
}: {
  storageReady: boolean;
  canPublish: boolean;
  defaultPhone: string;
  defaultRole: AdvertiserRole;
  initialHub?: MarketplaceSlug;
  initialSelectedHubs: SellerHubSelectionView[];
  initialListings: SellerListingItem[];
  initialInquiries: SellerInquiryView[];
}) {
  const { locale } = useI18n();
  const ar = locale === "ar";

  const [selectedHubs, setSelectedHubs] = useState<SellerHubSelectionView[]>(initialSelectedHubs);
  const [hubRole, setHubRole] = useState<AdvertiserRole>(
    initialSelectedHubs[0]?.advertiserRole ?? defaultRole,
  );
  const [hubChecks, setHubChecks] = useState<MarketplaceSlug[]>(
    initialSelectedHubs.map((h) => h.marketplaceSlug),
  );
  const [hubsBusy, setHubsBusy] = useState(false);
  const [hubsMessage, setHubsMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const startingHub = initialHub ?? initialSelectedHubs[0]?.marketplaceSlug ?? "gaming";
  const [listings, setListings] = useState<SellerListingItem[]>(initialListings);
  const [inquiries, setInquiries] = useState<SellerInquiryView[]>(initialInquiries);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() => buildDefaultsForHub(startingHub, defaultRole, defaultPhone));
  const [formBusy, setFormBusy] = useState(false);
  const [formMessage, setFormMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const activeMarket = getMarketplace(form.marketplaceSlug) ?? marketplaces[0];
  const governorateChoices = activeMarket.allowNationwideLocation
    ? [NATIONWIDE_OPTION, ...EGYPT_GOVERNORATES]
    : EGYPT_GOVERNORATES;

  function toggleHub(slug: MarketplaceSlug) {
    setHubChecks((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug],
    );
  }

  async function saveHubs(event: React.FormEvent) {
    event.preventDefault();
    if (hubsBusy) return;
    if (hubChecks.length === 0) {
      setHubsMessage({
        tone: "err",
        text: ar ? "اختر متجرًا واحدًا على الأقل." : "Select at least one marketplace.",
      });
      return;
    }
    setHubsBusy(true);
    setHubsMessage(null);
    try {
      const res = await csrfFetch("/api/seller/marketplaces", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketplaces: hubChecks,
          advertiserRole: hubRole,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | ApiOk<{ hubs: SellerHubSelectionView[] }>
        | ApiErr
        | null;
      if (!res.ok || !data?.ok) {
        setHubsMessage({
          tone: "err",
          text: ar ? "تعذر حفظ المتاجر المختارة." : "Could not save marketplace selection.",
        });
      } else {
        setSelectedHubs(data.hubs);
        setHubsMessage({
          tone: "ok",
          text: ar ? "تم حفظ متاجرك المتخصصة بنجاح." : "Saved your specialist marketplaces.",
        });
      }
    } catch {
      setHubsMessage({ tone: "err", text: ar ? "خطأ في الاتصال." : "Network error." });
    }
    setHubsBusy(false);
  }

  function handleHubChange(nextSlug: MarketplaceSlug) {
    const next = buildDefaultsForHub(nextSlug, form.advertiserRole, form.contactPhone || defaultPhone);
    setForm(next);
  }

  function startEdit(item: SellerListingItem) {
    setEditingId(item.id);
    setForm({
      marketplaceSlug: item.marketplaceSlug,
      category: item.category,
      title: item.title,
      description: item.description,
      priceType: item.priceType,
      priceEgp: item.priceEgp > 0 ? String(item.priceEgp) : "",
      pricePeriod: item.pricePeriod,
      governorate: item.governorate,
      city: item.city,
      area: item.area,
      advertiserRole: item.advertiserRole,
      contactMethod: item.contactMethod,
      contactPhone: item.contactPhone,
      attributes: { ...(item.attributes as Record<string, string | number | boolean>) },
    });
    setFormMessage(null);
    document.getElementById("new-listing")?.scrollIntoView({ behavior: "smooth" });
  }

  function resetForm() {
    setEditingId(null);
    setForm(buildDefaultsForHub(startingHub, hubRole, defaultPhone));
    setFormMessage(null);
  }

  async function submitListingForm(event: React.FormEvent) {
    event.preventDefault();
    if (formBusy) return;
    setFormBusy(true);
    setFormMessage(null);

    const payload = {
      marketplaceSlug: form.marketplaceSlug,
      category: form.category,
      title: form.title,
      description: form.description,
      priceType: form.priceType,
      priceEgp: form.priceType === "on-request" ? 0 : Number(form.priceEgp || 0),
      pricePeriod: form.pricePeriod,
      governorate: form.governorate,
      city: form.city,
      area: form.area,
      advertiserRole: form.advertiserRole,
      contactMethod: form.contactMethod,
      contactPhone: form.contactPhone,
      attributes: form.attributes,
    };

    try {
      const url = editingId ? `/api/seller/listings/${editingId}` : "/api/seller/listings";
      const method = editingId ? "PATCH" : "POST";
      const res = await csrfFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as
        | ApiOk<{ listing: { id: string; status: ListingStatus }; reapprovalRequired?: boolean }>
        | ApiErr
        | null;

      if (!res.ok || !data?.ok) {
        const msg =
          data && !data.ok && data.error === "INVALID_PHONE"
            ? ar
              ? "أدخل رقم موبايل مصري صحيح (مثال: 01012345678)."
              : "Enter a valid Egyptian mobile number (e.g. 01012345678)."
            : data && !data.ok && data.error === "HUB_NOT_SELECTED"
              ? ar
                ? "فعّل هذا المتجر أولًا في قسم متاجرك بالأعلى."
                : "Enable this hub in your marketplace list above first."
              : data && !data.ok && data.detail
                ? data.detail
                : ar
                  ? "راجع الحقول المطلوبة (العنوان، الوصف، السعر، المواصفات، المحافظة)."
                  : "Check required fields (title, description, price, specs, location).";
        setFormMessage({ tone: "err", text: msg });
        setFormBusy(false);
        return;
      }

      const savedId = data.listing.id;
      const nowIso = new Date().toISOString();
      const updatedItem: SellerListingItem = {
        id: savedId,
        marketplaceSlug: form.marketplaceSlug,
        category: form.category,
        title: form.title,
        description: form.description,
        priceType: form.priceType,
        priceEgp: form.priceType === "on-request" ? 0 : Number(form.priceEgp || 0),
        pricePeriod: form.pricePeriod,
        governorate: form.governorate,
        city: form.city,
        area: form.area,
        advertiserRole: form.advertiserRole,
        contactMethod: form.contactMethod,
        contactPhone: form.contactPhone,
        attributes: form.attributes,
        status: data.listing.status,
        moderationReason: "",
        updatedAtIso: nowIso,
        images: editingId ? listings.find((l) => l.id === editingId)?.images ?? [] : [],
      };

      if (editingId) {
        setListings((prev) => prev.map((row) => (row.id === editingId ? updatedItem : row)));
        setFormMessage({
          tone: "ok",
          text: data.reapprovalRequired
            ? ar
              ? "تم حفظ التعديلات وسحب الإعلان إلى مسودة — ارفع الصور إن لزم ثم أرسله للمراجعة."
              : "Changes saved and live listing moved back to draft for re-review."
            : ar
              ? "تم تحديث المسودة. يمكنك رفع الصور ثم إرسالها للمراجعة."
              : "Draft updated. Upload photos then submit for review.",
        });
      } else {
        setListings((prev) => [updatedItem, ...prev]);
        setEditingId(savedId);
        setFormMessage({
          tone: "ok",
          text: ar
            ? "تم إنشاء المسودة! ارفع صورة واحدة على الأقل لهذا الإعلان ثم اضغط «إرسال للمراجعة»."
            : "Draft created! Upload at least 1 photo below, then click Submit for review.",
        });
      }
    } catch {
      setFormMessage({ tone: "err", text: ar ? "خطأ في الشبكة." : "Network error." });
    }
    setFormBusy(false);
  }

  async function uploadPhoto(listingId: string, file: File) {
    setActionBusyId(listingId);
    setFormMessage(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await csrfFetch(`/api/seller/listings/${listingId}/images`, {
        method: "POST",
        body: fd,
      });
      const data = (await res.json().catch(() => null)) as
        | ApiOk<{
            image: ListingImageMeta;
            listingStatus: ListingStatus;
          }>
        | ApiErr
        | null;
      if (!res.ok || !data?.ok) {
        const errCode = data && !data.ok ? data.error : "";
        setFormMessage({
          tone: "err",
          text:
            errCode === "TOO_MANY_IMAGES"
              ? ar
                ? "الحد الأقصى 6 صور لكل إعلان."
                : "Maximum 6 photos per listing."
              : errCode === "FILE_TOO_LARGE"
                ? ar
                  ? "الحد الأقصى لحجم الصورة الواحدة 5 ميجابايت."
                  : "Max single photo size is 5 MB."
                : errCode === "UNSUPPORTED_IMAGE"
                  ? ar
                    ? "صيغة غير مدعومة أو أبعاد الصورة صغيرة جدًا (استخدم JPG/PNG/WebP بعرض 128px فأكثر)."
                    : "Unsupported format or tiny dimensions (use JPG/PNG/WebP >=128px)."
                  : ar
                    ? "تعذر رفع الصورة."
                    : "Photo upload failed.",
        });
      } else {
        setListings((prev) =>
          prev.map((row) =>
            row.id === listingId
              ? {
                  ...row,
                  status: data.listingStatus,
                  images: [...row.images, data.image],
                }
              : row,
          ),
        );
      }
    } catch {
      setFormMessage({ tone: "err", text: ar ? "تعذر رفع الصورة." : "Photo upload failed." });
    }
    setActionBusyId(null);
  }

  async function removePhoto(listingId: string, imageId: string) {
    setActionBusyId(listingId);
    try {
      const res = await csrfFetch(`/api/seller/listings/${listingId}/images/${imageId}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as
        | ApiOk<{ listingStatus?: ListingStatus }>
        | ApiErr
        | null;
      if (res.ok && data?.ok) {
        setListings((prev) =>
          prev.map((row) =>
            row.id === listingId
              ? {
                  ...row,
                  status: data.listingStatus ?? row.status,
                  images: row.images.filter((img) => img.id !== imageId),
                }
              : row,
          ),
        );
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function submitForReview(listingId: string) {
    setActionBusyId(listingId);
    setFormMessage(null);
    try {
      const res = await csrfFetch(`/api/seller/listings/${listingId}/submit`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => null)) as
        | ApiOk<{ id: string; status: ListingStatus }>
        | ApiErr
        | null;
      if (!res.ok || !data?.ok) {
        const code = data && !data.ok ? data.error : "";
        setFormMessage({
          tone: "err",
          text:
            code === "IMAGE_REQUIRED"
              ? ar
                ? "يجب رفع صورة حقيقية واحدة على الأقل قبل الإرسال للمراجعة."
                : "Upload at least 1 real photo before submitting for review."
              : code === "SELLER_NOT_READY"
                ? ar
                  ? "استكمل خطوات جاهزية البائع (البريد + 2FA + الاعتماد) أولًا."
                  : "Complete seller gates (email + 2FA + approval) first."
                : ar
                  ? "تعذر إرسال الإعلان للمراجعة."
                  : "Could not submit listing for review.",
        });
      } else {
        setListings((prev) =>
          prev.map((r) => (r.id === listingId ? { ...r, status: data.status } : r)),
        );
        setFormMessage({
          tone: "ok",
          text: ar
            ? "تم إرسال الإعلان للمراجعة! سيظهر للعملاء فور موافقة الإدارة."
            : "Submitted for review! It will go live once approved.",
        });
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function togglePause(listingId: string, action: "pause" | "resume") {
    setActionBusyId(listingId);
    try {
      const res = await csrfFetch(`/api/seller/listings/${listingId}/pause`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json().catch(() => null)) as
        | ApiOk<{ id: string; status: ListingStatus }>
        | ApiErr
        | null;
      if (res.ok && data?.ok) {
        setListings((prev) =>
          prev.map((r) => (r.id === listingId ? { ...r, status: data.status } : r)),
        );
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function archiveListing(listingId: string) {
    setActionBusyId(listingId);
    try {
      const res = await csrfFetch(`/api/seller/listings/${listingId}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as ApiOk<{ status: string }> | null;
      if (res.ok && data?.ok) {
        setListings((prev) =>
          prev.map((r) => (r.id === listingId ? { ...r, status: "archived" } : r)),
        );
      }
    } finally {
      setActionBusyId(null);
    }
  }

  async function updateInquiryStatus(inquiryId: string, status: SellerInquiryView["status"]) {
    const res = await csrfFetch("/api/seller/inquiries", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inquiryId, status }),
    });
    if (res.ok) {
      setInquiries((prev) => prev.map((q) => (q.id === inquiryId ? { ...q, status } : q)));
    }
  }

  if (!storageReady) {
    return (
      <section className="mp-card border-amber-500/35 bg-amber-500/[0.08] p-5 text-sm">
        <h2 className="font-black text-foreground">
          {ar ? "إدارة المتاجر المتخصصة الثمانية" : "Specialist Marketplace Hubs"}
        </h2>
        <p className="mt-1.5 text-xs text-muted">
          {ar
            ? "جداول الإعلانات جاهزة في ملف الترحيل 0012 ولم تُطبَّق على قاعدة البيانات الحالية بعد."
            : "Marketplace listing storage (migration 0012) is ready and awaiting DB migration on this environment."}
        </p>
      </section>
    );
  }

  const visibleListings = listings.filter((item) => item.status !== "archived");

  return (
    <div className="space-y-6">
      {/* 1) Hub Selection & Role */}
      <section id="hubs" className="mp-card scroll-mt-28 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
          <div>
            <p className="eyebrow">{ar ? "الخطوة 1" : "Step 1"}</p>
            <h2 className="text-lg font-black">
              {ar ? "المتاجر المتخصصة التي تبيع فيها" : "Your specialist marketplaces"}
            </h2>
            <p className="text-xs text-muted">
              {ar
                ? "اختر متجرًا واحدًا أو أكثر وصفة المعلن الخاصة بك (بائع / مالك / وسيط)."
                : "Select one or more specialist hubs and your default advertiser role."}
            </p>
          </div>
          <span className="badge-champagne">
            {selectedHubs.length} / {marketplaces.length}
          </span>
        </div>

        <form onSubmit={saveHubs} className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {marketplaces.map((m) => {
              const checked = hubChecks.includes(m.slug);
              return (
                <label
                  key={m.slug}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs transition ${
                    checked
                      ? "border-primary bg-primary/[0.06]"
                      : "border-edge bg-raised/40 hover:border-primary/40"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleHub(m.slug)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block font-extrabold text-foreground">
                      {ar ? m.name : m.nameEn}
                    </strong>
                    <span className="text-[0.7rem] text-muted">
                      {ar ? m.eyebrow : m.eyebrowEn}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-[200px]">
              <label htmlFor="seller-hub-role" className="mb-1 block text-xs font-bold">
                {ar ? "صفتك الافتراضية" : "Default advertiser role"}
              </label>
              <select
                id="seller-hub-role"
                value={hubRole}
                onChange={(e) => setHubRole(e.target.value as AdvertiserRole)}
                className="input-dark text-xs"
              >
                {ADVERTISER_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt[locale]}
                  </option>
                ))}
              </select>
            </div>

            <button type="submit" disabled={hubsBusy} className="btn-secondary px-5 py-2.5 text-xs font-extrabold">
              {hubsBusy ? (ar ? "جاري الحفظ..." : "Saving...") : ar ? "حفظ المتاجر" : "Save hubs"}
            </button>
          </div>

          {hubsMessage && (
            <p
              role="status"
              className={`rounded-lg px-3 py-2 text-xs font-bold ${
                hubsMessage.tone === "ok"
                  ? "border border-success/35 bg-success/10 text-success"
                  : "border border-primary/35 bg-primary/10 text-primary"
              }`}
            >
              {hubsMessage.text}
            </p>
          )}
        </form>
      </section>

      {/* 2) Create / Edit Listing Form */}
      <section id="new-listing" className="mp-card scroll-mt-28 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
          <div>
            <p className="eyebrow">{ar ? "الخطوة 2" : "Step 2"}</p>
            <h2 className="text-lg font-black">
              {editingId
                ? ar
                  ? "تعديل الإعلان"
                  : "Edit listing"
                : ar
                  ? "إضافة إعلان جديد في المتاجر المتخصصة"
                  : "Create a new specialist listing"}
            </h2>
            <p className="text-xs text-muted">
              {ar
                ? "يحفظ الإعلان كمسودة أولًا، ثم ترفع صوره الحقيقية وتضغط إرسال للمراجعة. تعديل إعلان منشور يعيده للمراجعة تلقائيًا."
                : "Listings save as draft first, then upload real photos and submit for review. Editing a live listing returns it to draft for re-approval."}
            </p>
          </div>
          {editingId && (
            <button type="button" onClick={resetForm} className="btn-secondary px-3 py-1.5 text-xs">
              {ar ? "+ إعلان جديد" : "+ New listing"}
            </button>
          )}
        </div>

        <form onSubmit={submitListingForm} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="listing-hub" className="mb-1 block text-xs font-bold">
                {ar ? "المتجر المتخصص" : "Marketplace hub"}
              </label>
              <select
                id="listing-hub"
                value={form.marketplaceSlug}
                disabled={Boolean(editingId)}
                onChange={(e) => handleHubChange(e.target.value as MarketplaceSlug)}
                className="input-dark text-xs"
              >
                {marketplaces.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {ar ? m.name : m.nameEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="listing-cat" className="mb-1 block text-xs font-bold">
                {ar ? "التصنيف" : "Category"}
              </label>
              <select
                id="listing-cat"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="input-dark text-xs"
                required
              >
                {activeMarket.categories.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c[locale]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="listing-role" className="mb-1 block text-xs font-bold">
                {ar ? "صفة المعلن" : "Advertiser role"}
              </label>
              <select
                id="listing-role"
                value={form.advertiserRole}
                onChange={(e) =>
                  setForm((f) => ({ ...f, advertiserRole: e.target.value as AdvertiserRole }))
                }
                className="input-dark text-xs"
              >
                {ADVERTISER_ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r[locale]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="listing-title" className="mb-1 block text-xs font-bold">
              {ar ? "عنوان الإعلان (6 – 140 حرف)" : "Listing title (6–140 chars)"}
            </label>
            <input
              id="listing-title"
              type="text"
              required
              minLength={6}
              maxLength={140}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="input-dark text-sm"
              placeholder={ar ? "اكتب عنوانًا واضحًا يظهر في البحث..." : "Clear descriptive title..."}
            />
          </div>

          <div>
            <label htmlFor="listing-desc" className="mb-1 block text-xs font-bold">
              {ar ? "الوصف الكامل (20 – 4000 حرف)" : "Full description (20–4000 chars)"}
            </label>
            <textarea
              id="listing-desc"
              required
              minLength={20}
              maxLength={4000}
              rows={4}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              className="input-dark min-h-24 py-2 text-sm"
              placeholder={
                ar
                  ? "اشرح المواصفات والحالة وطريقة المعاينة أو التسليم بدقة..."
                  : "Describe condition, specifications, inspection or delivery..."
              }
            />
          </div>

          {/* Pricing + Egyptian location */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="listing-pricetype" className="mb-1 block text-xs font-bold">
                {ar ? "نوع السعر" : "Price type"}
              </label>
              <select
                id="listing-pricetype"
                value={form.priceType}
                onChange={(e) =>
                  setForm((f) => ({ ...f, priceType: e.target.value as PriceType }))
                }
                className="input-dark text-xs"
              >
                {PRICE_TYPE_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p[locale]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="listing-price" className="mb-1 block text-xs font-bold">
                {ar ? "السعر (جنيه مصري)" : "Price (EGP)"}
              </label>
              <input
                id="listing-price"
                type="number"
                min={form.priceType === "on-request" ? 0 : 1}
                disabled={form.priceType === "on-request"}
                value={form.priceType === "on-request" ? "0" : form.priceEgp}
                onChange={(e) => setForm((f) => ({ ...f, priceEgp: e.target.value }))}
                className="input-dark text-xs"
              />
            </div>

            <div>
              <label htmlFor="listing-period" className="mb-1 block text-xs font-bold">
                {ar ? "فترة التسعير" : "Price unit"}
              </label>
              <select
                id="listing-period"
                value={form.pricePeriod}
                onChange={(e) => setForm((f) => ({ ...f, pricePeriod: e.target.value }))}
                className="input-dark text-xs"
              >
                {activeMarket.pricePeriods.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p[locale]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="listing-gov" className="mb-1 block text-xs font-bold">
                {ar ? "المحافظة" : "Governorate"}
              </label>
              <select
                id="listing-gov"
                value={form.governorate}
                onChange={(e) => setForm((f) => ({ ...f, governorate: e.target.value }))}
                className="input-dark text-xs"
              >
                {governorateChoices.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g[locale]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="listing-city" className="mb-1 block text-xs font-bold">
                {ar ? "المدينة / المركز" : "City"}
              </label>
              <input
                id="listing-city"
                type="text"
                maxLength={80}
                value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                className="input-dark text-xs"
                placeholder={ar ? "مثال: التجمع الخامس" : "e.g. New Cairo"}
              />
            </div>
            <div>
              <label htmlFor="listing-area" className="mb-1 block text-xs font-bold">
                {ar ? "الحي / المنطقة" : "Area / district"}
              </label>
              <input
                id="listing-area"
                type="text"
                maxLength={80}
                value={form.area}
                onChange={(e) => setForm((f) => ({ ...f, area: e.target.value }))}
                className="input-dark text-xs"
              />
            </div>
          </div>

          {/* Contact */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="listing-contact-method" className="mb-1 block text-xs font-bold">
                {ar ? "طريقة التواصل المسموحة" : "Allowed contact channel"}
              </label>
              <select
                id="listing-contact-method"
                value={form.contactMethod}
                onChange={(e) =>
                  setForm((f) => ({ ...f, contactMethod: e.target.value as ContactMethod }))
                }
                className="input-dark text-xs"
              >
                {CONTACT_METHOD_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c[locale]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="listing-phone" className="mb-1 block text-xs font-bold">
                {ar ? "رقم موبايل مصري للتواصل" : "Egyptian mobile number"}
              </label>
              <input
                id="listing-phone"
                type="tel"
                dir="ltr"
                required={form.contactMethod !== "platform-inbox"}
                value={form.contactPhone}
                onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))}
                placeholder="01012345678"
                className="input-dark text-xs"
              />
            </div>
          </div>

          {/* Vertical-specific attributes */}
          <div className="rounded-xl border border-edge bg-raised/40 p-4 space-y-3">
            <p className="text-xs font-black text-foreground">
              {ar
                ? `مواصفات ${activeMarket.name} (تؤثر في فلاتر البحث)`
                : `${activeMarket.nameEn} specs (used in buyer filters)`}
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {activeMarket.attributes.map((field) => {
                const val = form.attributes[field.key];
                if (field.type === "select" && field.options) {
                  return (
                    <div key={field.key}>
                      <label htmlFor={`spec-${field.key}`} className="mb-1 block text-xs font-bold">
                        {field[locale]} {field.required ? "*" : ""}
                      </label>
                      <select
                        id={`spec-${field.key}`}
                        required={field.required}
                        value={typeof val === "string" ? val : ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            attributes: { ...f.attributes, [field.key]: e.target.value },
                          }))
                        }
                        className="input-dark text-xs"
                      >
                        {!field.required && <option value="">{ar ? "غير محدد" : "Not specified"}</option>}
                        {field.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt[locale]}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }
                if (field.type === "boolean") {
                  return (
                    <label
                      key={field.key}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-edge bg-card px-3 py-2 text-xs font-bold"
                    >
                      <input
                        type="checkbox"
                        checked={val === true}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            attributes: { ...f.attributes, [field.key]: e.target.checked },
                          }))
                        }
                      />
                      <span>{field[locale]}</span>
                    </label>
                  );
                }
                if (field.type === "int") {
                  return (
                    <div key={field.key}>
                      <label htmlFor={`spec-${field.key}`} className="mb-1 block text-xs font-bold">
                        {field[locale]} {field.required ? "*" : ""}
                      </label>
                      <input
                        id={`spec-${field.key}`}
                        type="number"
                        required={field.required}
                        min={field.min}
                        max={field.max}
                        value={typeof val === "number" || typeof val === "string" ? val : ""}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setForm((f) => {
                            const next = { ...f.attributes };
                            if (raw === "") delete next[field.key];
                            else next[field.key] = Number(raw);
                            return { ...f, attributes: next };
                          });
                        }}
                        className="input-dark text-xs"
                      />
                    </div>
                  );
                }
                return (
                  <div key={field.key}>
                    <label htmlFor={`spec-${field.key}`} className="mb-1 block text-xs font-bold">
                      {field[locale]} {field.required ? "*" : ""}
                    </label>
                    <input
                      id={`spec-${field.key}`}
                      type="text"
                      required={field.required}
                      maxLength={field.maxLength}
                      value={typeof val === "string" ? val : ""}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          attributes: { ...f.attributes, [field.key]: e.target.value },
                        }))
                      }
                      className="input-dark text-xs"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {formMessage && (
            <p
              role="status"
              className={`rounded-lg px-3.5 py-2.5 text-xs font-bold ${
                formMessage.tone === "ok"
                  ? "border border-success/35 bg-success/10 text-success"
                  : "border border-primary/35 bg-primary/10 text-primary"
              }`}
            >
              {formMessage.text}
            </p>
          )}

          <button type="submit" disabled={formBusy} className="btn-primary px-6 py-3 text-sm font-extrabold">
            {formBusy
              ? ar
                ? "جاري الحفظ..."
                : "Saving..."
              : editingId
                ? ar
                  ? "حفظ التعديلات"
                  : "Save changes"
                : ar
                  ? "حفظ الإعلان كمسودة"
                  : "Save listing draft"}
          </button>
        </form>
      </section>

      {/* 3) Seller Listings + Photo Management + Workflow Controls */}
      <section className="mp-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge pb-3">
          <div>
            <h2 className="text-lg font-black">
              {ar ? `إعلاناتك (${visibleListings.length})` : `Your listings (${visibleListings.length})`}
            </h2>
            <p className="text-xs text-muted">
              {ar
                ? "ارفع حتى 6 صور (JPG/PNG/WebP — تُضغط وتُزال بيانات EXIF تلقائيًا) ثم أرسل الإعلان للمراجعة."
                : "Upload up to 6 real photos (auto-compressed WebP, EXIF stripped) then submit for review."}
            </p>
          </div>
          {!canPublish && (
            <span className="badge-champagne">
              {ar ? "أكمل جاهزية البائع قبل الإرسال" : "Complete seller gates before submitting"}
            </span>
          )}
        </div>

        {visibleListings.length === 0 ? (
          <p className="rounded-xl border border-dashed border-edge p-6 text-center text-xs text-muted">
            {ar
              ? "لم تنشئ أي إعلان في المتاجر المتخصصة بعد. استخدم النموذج أعلاه للبدء."
              : "No specialist listings yet. Use the form above to create your first draft."}
          </p>
        ) : (
          <div className="space-y-4">
            {visibleListings.map((item) => {
              const market = getMarketplace(item.marketplaceSlug);
              const busy = actionBusyId === item.id;
              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-edge bg-raised/35 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className="rounded-full px-2.5 py-0.5 font-extrabold text-white"
                          style={{ backgroundColor: market?.accent ?? "var(--primary)" }}
                        >
                          {ar ? market?.name : market?.nameEn}
                        </span>
                        <span
                          className={
                            item.status === "published"
                              ? "badge-green"
                              : item.status === "rejected"
                                ? "rounded-full bg-primary/15 px-2.5 py-0.5 font-bold text-primary"
                                : "badge-neutral"
                          }
                        >
                          {listingStatusLabel(item.status, locale)}
                        </span>
                        <span className="text-muted">
                          {advertiserRoleLabel(item.advertiserRole, locale)} ·{" "}
                          {formatListingDate(item.updatedAtIso, locale)}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-base font-black text-foreground">{item.title}</h3>
                      <p className="mt-0.5 text-xs text-muted">
                        <strong className="text-foreground">{formatListingPrice(item, locale)}</strong> ·{" "}
                        {formatLocation(item, locale)}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {item.status === "published" && (
                        <Link
                          href={`/marketplaces/${item.marketplaceSlug}/listings/${item.id}`}
                          className="btn-secondary px-3 py-1.5 text-xs"
                        >
                          {ar ? "معاينة الإعلان" : "View live"}
                        </Link>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startEdit(item)}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        {ar ? "تعديل" : "Edit"}
                      </button>
                      {(item.status === "draft" || item.status === "rejected") && (
                        <button
                          type="button"
                          disabled={busy || !canPublish || item.images.length === 0}
                          onClick={() => submitForReview(item.id)}
                          className="btn-primary px-3 py-1.5 text-xs"
                        >
                          {ar ? "إرسال للمراجعة" : "Submit for review"}
                        </button>
                      )}
                      {item.status === "published" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => togglePause(item.id, "pause")}
                          className="btn-secondary px-3 py-1.5 text-xs"
                        >
                          {ar ? "إيقاف مؤقت" : "Pause"}
                        </button>
                      )}
                      {item.status === "paused" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => togglePause(item.id, "resume")}
                          className="btn-primary px-3 py-1.5 text-xs"
                        >
                          {ar ? "استئناف النشر" : "Resume"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => archiveListing(item.id)}
                        className="rounded-lg border border-primary/35 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/10"
                      >
                        {ar ? "أرشفة" : "Delete"}
                      </button>
                    </div>
                  </div>

                  {item.status === "rejected" && item.moderationReason && (
                    <div className="rounded-lg border border-primary/35 bg-primary/10 px-3 py-2 text-xs text-primary">
                      <strong>{ar ? "سبب الرفض:" : "Rejection note:"}</strong> {item.moderationReason}
                    </div>
                  )}

                  {/* Photo Upload & Thumbnails */}
                  <div className="flex flex-wrap items-center gap-3 border-t border-edge pt-3">
                    {item.images.map((img) => (
                      <div
                        key={img.id}
                        className="relative h-16 w-16 overflow-hidden rounded-lg border border-edge bg-card"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/seller/listings/${item.id}/images/${img.id}`}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => removePhoto(item.id, img.id)}
                          aria-label={ar ? "حذف الصورة" : "Remove photo"}
                          className="absolute top-0.5 rounded-full bg-black/75 px-1.5 text-[0.65rem] font-bold text-white ltr:right-0.5 rtl:left-0.5"
                        >
                          ×
                        </button>
                      </div>
                    ))}

                    {item.images.length < 6 && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-primary/50 bg-card px-3 py-2 text-xs font-bold text-primary hover:bg-primary/5">
                        <span>{ar ? "+ رفع صورة" : "+ Upload photo"}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          disabled={busy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) void uploadPhoto(item.id, f);
                          }}
                        />
                      </label>
                    )}

                    {item.images.length === 0 && (
                      <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                        {ar
                          ? "ارفع صورة واحدة على الأقل لتتمكن من الإرسال للمراجعة."
                          : "Upload at least 1 photo before submitting."}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4) Customer Inquiries Inbox */}
      <section className="mp-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-edge pb-3">
          <div>
            <h2 className="text-lg font-black">
              {ar
                ? `استفسارات العملاء الواردة (${inquiries.length})`
                : `Incoming customer inquiries (${inquiries.length})`}
            </h2>
            <p className="text-xs text-muted">
              {ar
                ? "الرسائل المرسلة من صفحات إعلاناتك — خاصة بك وحدك."
                : "Messages submitted from your listing pages — visible only to you."}
            </p>
          </div>
        </div>

        {inquiries.length === 0 ? (
          <p className="text-xs text-muted">
            {ar ? "لا توجد استفسارات واردة بعد." : "No customer inquiries yet."}
          </p>
        ) : (
          <div className="space-y-3">
            {inquiries.map((inq) => (
              <div
                key={inq.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-edge bg-raised/35 p-3.5 text-xs"
              >
                <div className="space-y-1">
                  <p className="font-black text-foreground">
                    {inq.senderName} · <span dir="ltr">{inq.contactValue}</span> ({inq.preferredContact})
                  </p>
                  <p className="text-[0.72rem] text-muted">{inq.listingTitle}</p>
                  <p className="text-foreground/90">{inq.message}</p>
                </div>
                <select
                  value={inq.status}
                  aria-label={ar ? "حالة الاستفسار" : "Inquiry status"}
                  onChange={(e) =>
                    void updateInquiryStatus(inq.id, e.target.value as SellerInquiryView["status"])
                  }
                  className="input-dark w-auto py-1 text-xs"
                >
                  <option value="new">{ar ? "جديد" : "New"}</option>
                  <option value="read">{ar ? "مقروء" : "Read"}</option>
                  <option value="closed">{ar ? "مغلق / تم الرد" : "Closed"}</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
