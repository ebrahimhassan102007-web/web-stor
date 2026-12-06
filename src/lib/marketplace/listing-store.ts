import { and, asc, count, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import {
  marketplaceAuditEvents,
  marketplaceInquiries,
  marketplaceListingEvents,
  marketplaceListingImages,
  marketplaceListings,
  sellerMarketplaces,
  sellerProfiles,
  type MarketplaceListing,
  type MarketplaceListingEvent,
  type SellerMarketplace,
} from "../db/schema";
import {
  MARKETPLACE_SLUGS,
  marketplaces,
  type AdvertiserRole,
  type ListingStatus,
  type MarketplaceSlug,
} from "../marketplaces";
import { MAX_LISTING_IMAGES } from "./listing-images";
import {
  LISTINGS_PAGE_SIZE,
  andAll,
  buildSearchPredicates,
  filterableSelectFields,
  listingOrderBy,
  notEqualId,
  publicVisibilityPredicate,
  type FacetDimension,
  type ParsedListingSearch,
} from "./listing-search";
import type { ListingInquiryInput, ValidatedListingInput } from "./listing-validation";
import type { SellerStoreDatabase } from "./seller-store";

/**
 * National classifieds data access.
 *
 * Same anti-BOLA contract as `seller-store.ts`: no `server-only` singleton,
 * `sellerId` comes ONLY from the authenticated session, and every seller-scoped
 * read/write carries `AND seller_id = $sellerId` in SQL.
 *
 * Moderation invariant: any seller content/photo mutation increments
 * `revision` and moves `pending`/`published` back to `draft`. Only the owner
 * CLI (`moderateMarketplaceListing`) can set `published` + `approved_revision`.
 */

export type ListingRow = MarketplaceListing;
export type ListingEventRow = MarketplaceListingEvent;

export type ListingImageMeta = {
  id: string;
  position: number;
  width: number;
  height: number;
  byteSize: number;
};

export type PublicSellerSummary = {
  storeName: string;
  storeSlug: string;
  approvedAt: Date | null;
};

export type PublicListingSummary = {
  id: string;
  marketplaceSlug: MarketplaceSlug;
  category: string;
  title: string;
  priceType: string;
  priceEgp: number;
  pricePeriod: string;
  governorate: string;
  city: string;
  area: string;
  advertiserRole: AdvertiserRole;
  attributes: Record<string, unknown>;
  publishedAt: Date | null;
  coverImageId: string | null;
  imageCount: number;
  seller: PublicSellerSummary;
};

/** Cheap, non-throwing probe so un-migrated environments degrade gracefully (never 500). */
export async function isMarketplaceStorageReady(
  database: Pick<SellerStoreDatabase, "execute">,
): Promise<boolean> {
  try {
    const result = await database.execute<{ ready: boolean }>(
      sql`SELECT to_regclass('public.marketplace_listings') IS NOT NULL AS ready`,
    );
    const rows = (result as unknown as { rows?: Array<{ ready: boolean }> }).rows ??
      (Array.isArray(result) ? (result as Array<{ ready: boolean }>) : []);
    return rows[0]?.ready === true;
  } catch {
    return false;
  }
}

export async function listSellerHubs(
  database: SellerStoreDatabase,
  sellerId: string,
): Promise<SellerMarketplace[]> {
  return database
    .select()
    .from(sellerMarketplaces)
    .where(eq(sellerMarketplaces.sellerId, sellerId))
    .orderBy(asc(sellerMarketplaces.marketplaceSlug));
}

export async function findSellerHub(
  database: SellerStoreDatabase,
  sellerId: string,
  slug: MarketplaceSlug,
): Promise<SellerMarketplace | undefined> {
  const [row] = await database
    .select()
    .from(sellerMarketplaces)
    .where(
      and(eq(sellerMarketplaces.sellerId, sellerId), eq(sellerMarketplaces.marketplaceSlug, slug)),
    )
    .limit(1);
  return row;
}

/** Backfill default `gaming` membership when a seller predates 0012 (idempotent). */
export async function ensureSellerHubsBackfilled(
  database: SellerStoreDatabase,
  sellerId: string,
): Promise<SellerMarketplace[]> {
  const existing = await listSellerHubs(database, sellerId);
  if (existing.length > 0) return existing;
  await database
    .insert(sellerMarketplaces)
    .values({ sellerId, marketplaceSlug: "gaming", advertiserRole: "seller" })
    .onConflictDoNothing();
  return listSellerHubs(database, sellerId);
}

export async function replaceSellerHubs(
  database: SellerStoreDatabase,
  input: {
    sellerId: string;
    actorId: string;
    marketplaces: MarketplaceSlug[];
    advertiserRole: AdvertiserRole;
    now?: Date;
  },
): Promise<{ ok: true; hubs: SellerMarketplace[] } | { ok: false; error: "HUB_HAS_LISTINGS" | "EMPTY_SELECTION" }> {
  const desired = [...new Set(input.marketplaces)].filter((s) =>
    (MARKETPLACE_SLUGS as readonly string[]).includes(s),
  );
  if (desired.length === 0) return { ok: false, error: "EMPTY_SELECTION" };
  const now = input.now ?? new Date();

  return database.transaction(async (tx) => {
    const current = await listSellerHubs(tx, input.sellerId);
    const removed = current
      .map((h) => h.marketplaceSlug)
      .filter((s): s is MarketplaceSlug => !desired.includes(s));
    if (removed.length > 0) {
      const [active] = await tx
        .select({ id: marketplaceListings.id })
        .from(marketplaceListings)
        .where(
          and(
            eq(marketplaceListings.sellerId, input.sellerId),
            inArray(marketplaceListings.marketplaceSlug, removed),
            ne(marketplaceListings.status, "archived"),
          ),
        )
        .limit(1);
      if (active) return { ok: false as const, error: "HUB_HAS_LISTINGS" as const };
      await tx
        .delete(sellerMarketplaces)
        .where(
          and(
            eq(sellerMarketplaces.sellerId, input.sellerId),
            inArray(sellerMarketplaces.marketplaceSlug, removed),
          ),
        );
    }

    for (const slug of desired) {
      await tx
        .insert(sellerMarketplaces)
        .values({
          sellerId: input.sellerId,
          marketplaceSlug: slug,
          advertiserRole: input.advertiserRole,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [sellerMarketplaces.sellerId, sellerMarketplaces.marketplaceSlug],
          set: { advertiserRole: input.advertiserRole },
        });
    }

    await tx.insert(marketplaceAuditEvents).values({
      actorId: input.actorId,
      actorRole: "seller",
      action: "seller_hubs_updated",
      targetType: "seller",
      targetId: input.sellerId,
      metadata: { hubs: desired.join(","), role: input.advertiserRole },
      createdAt: now,
    });

    return { ok: true as const, hubs: await listSellerHubs(tx, input.sellerId) };
  });
}

async function lockOwnedListing(
  database: SellerStoreDatabase,
  sellerId: string,
  listingId: string,
): Promise<ListingRow | undefined> {
  const [row] = await database
    .select()
    .from(marketplaceListings)
    .where(and(eq(marketplaceListings.id, listingId), eq(marketplaceListings.sellerId, sellerId)))
    .limit(1)
    .for("update");
  return row;
}

async function appendEvent(
  database: SellerStoreDatabase,
  input: {
    listingId: string;
    actorId: string | null;
    actorRole: "seller" | "owner" | "system";
    action: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    reason?: string;
    now: Date;
  },
): Promise<void> {
  await database.insert(marketplaceListingEvents).values({
    listingId: input.listingId,
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: input.action,
    fromStatus: input.fromStatus ?? null,
    toStatus: input.toStatus ?? null,
    reason: input.reason ?? "",
    createdAt: input.now,
  });
}

async function appendAudit(
  database: SellerStoreDatabase,
  input: {
    actorId: string | null;
    actorRole: "seller" | "owner";
    action: string;
    listingId: string;
    metadata?: Record<string, string | number | boolean | null>;
    requestId?: string | null;
    now: Date;
  },
): Promise<void> {
  await database.insert(marketplaceAuditEvents).values({
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: input.action,
    targetType: "marketplace_listing",
    targetId: input.listingId,
    metadata: input.metadata ?? {},
    requestId: input.requestId ?? null,
    createdAt: input.now,
  });
}

async function isSellerApproved(database: SellerStoreDatabase, sellerId: string): Promise<boolean> {
  const [row] = await database
    .select({ status: sellerProfiles.status })
    .from(sellerProfiles)
    .where(and(eq(sellerProfiles.id, sellerId), eq(sellerProfiles.isPlatform, false)))
    .limit(1);
  return row?.status === "approved";
}

function listingValues(data: ValidatedListingInput) {
  return {
    marketplaceSlug: data.marketplaceSlug,
    category: data.category,
    title: data.title,
    description: data.description,
    priceType: data.priceType,
    priceEgp: data.priceEgp,
    pricePeriod: data.pricePeriod,
    governorate: data.governorate,
    city: data.city,
    area: data.area,
    advertiserRole: data.advertiserRole,
    contactMethod: data.contactMethod,
    contactPhone: data.contactPhone,
    attributes: data.attributes,
  };
}

export type ListingMutationError =
  | "NOT_FOUND"
  | "ARCHIVED"
  | "HUB_NOT_SELECTED"
  | "SELLER_NOT_APPROVED"
  | "IMAGE_REQUIRED"
  | "IMAGE_LIMIT_REACHED"
  | "INVALID_STATE"
  | "REASON_REQUIRED";

export async function createMarketplaceListing(
  database: SellerStoreDatabase,
  input: {
    sellerId: string;
    actorId: string;
    data: ValidatedListingInput;
    now?: Date;
  },
): Promise<{ ok: true; listing: ListingRow } | { ok: false; error: ListingMutationError }> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    if (!(await isSellerApproved(tx, input.sellerId))) {
      return { ok: false as const, error: "SELLER_NOT_APPROVED" as const };
    }
    const hub = await findSellerHub(tx, input.sellerId, input.data.marketplaceSlug);
    if (!hub) return { ok: false as const, error: "HUB_NOT_SELECTED" as const };

    const [created] = await tx
      .insert(marketplaceListings)
      .values({
        ...listingValues(input.data),
        sellerId: input.sellerId,
        status: "draft",
        revision: 1,
        approvedRevision: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!created) return { ok: false as const, error: "INVALID_STATE" as const };

    await appendEvent(tx, {
      listingId: created.id,
      actorId: input.actorId,
      actorRole: "seller",
      action: "created",
      toStatus: "draft",
      now,
    });
    await appendAudit(tx, {
      actorId: input.actorId,
      actorRole: "seller",
      action: "marketplace_listing_created",
      listingId: created.id,
      metadata: { hub: created.marketplaceSlug, status: "draft" },
      now,
    });
    return { ok: true as const, listing: created };
  });
}

/**
 * Edit own listing. Any edit bumps `revision` and moves `pending`/`published`/
 * `rejected`/`paused` back to `draft` so unreviewed changes can never go live.
 */
export async function updateMarketplaceListing(
  database: SellerStoreDatabase,
  input: {
    sellerId: string;
    actorId: string;
    listingId: string;
    data: ValidatedListingInput;
    now?: Date;
  },
): Promise<{ ok: true; listing: ListingRow; wasLive: boolean } | { ok: false; error: ListingMutationError }> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const existing = await lockOwnedListing(tx, input.sellerId, input.listingId);
    if (!existing) return { ok: false as const, error: "NOT_FOUND" as const };
    if (existing.status === "archived") return { ok: false as const, error: "ARCHIVED" as const };

    if (existing.marketplaceSlug !== input.data.marketplaceSlug) {
      const hub = await findSellerHub(tx, input.sellerId, input.data.marketplaceSlug);
      if (!hub) return { ok: false as const, error: "HUB_NOT_SELECTED" as const };
    }

    const wasLive = existing.status === "published" || existing.status === "pending";
    const [updated] = await tx
      .update(marketplaceListings)
      .set({
        ...listingValues(input.data),
        status: "draft",
        moderationReason: "",
        reviewedAt: null,
        reviewedBy: null,
        revision: existing.revision + 1,
        updatedAt: now,
      })
      .where(and(eq(marketplaceListings.id, existing.id), eq(marketplaceListings.sellerId, input.sellerId)))
      .returning();
    if (!updated) return { ok: false as const, error: "NOT_FOUND" as const };

    await appendEvent(tx, {
      listingId: existing.id,
      actorId: input.actorId,
      actorRole: "seller",
      action: "updated",
      fromStatus: existing.status,
      toStatus: "draft",
      now,
    });
    await appendAudit(tx, {
      actorId: input.actorId,
      actorRole: "seller",
      action: "marketplace_listing_updated",
      listingId: existing.id,
      metadata: { from: existing.status, revision: updated.revision },
      now,
    });
    return { ok: true as const, listing: updated, wasLive };
  });
}

async function bumpRevisionForPhotoChange(
  tx: SellerStoreDatabase,
  existing: ListingRow,
  actorId: string,
  actionDetail: string,
  now: Date,
): Promise<ListingRow> {
  const nextStatus: ListingStatus =
    existing.status === "published" || existing.status === "pending" ? "draft" : existing.status;
  const [updated] = await tx
    .update(marketplaceListings)
    .set({
      revision: existing.revision + 1,
      status: nextStatus,
      moderationReason: nextStatus === "draft" ? "" : existing.moderationReason,
      reviewedAt: nextStatus === "draft" ? null : existing.reviewedAt,
      updatedAt: now,
    })
    .where(eq(marketplaceListings.id, existing.id))
    .returning();
  if (!updated) throw new Error("listing vanished during photo update");

  await appendEvent(tx, {
    listingId: existing.id,
    actorId,
    actorRole: "seller",
    action: "photo_changed",
    fromStatus: existing.status,
    toStatus: nextStatus,
    reason: actionDetail,
    now,
  });
  await appendAudit(tx, {
    actorId,
    actorRole: "seller",
    action: "marketplace_listing_photo_changed",
    listingId: existing.id,
    metadata: { change: actionDetail, from: existing.status, to: nextStatus, revision: updated.revision },
    now,
  });
  return updated;
}

export async function addMarketplaceListingImage(
  database: SellerStoreDatabase,
  input: {
    sellerId: string;
    actorId: string;
    listingId: string;
    image: { webp: Buffer; width: number; height: number; byteSize: number };
    now?: Date;
  },
): Promise<
  | { ok: true; image: ListingImageMeta; listing: ListingRow; imageCount: number }
  | { ok: false; error: ListingMutationError }
> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    // Locking the parent listing row serializes concurrent uploads so two
    // parallel requests can never pick the same `position` or exceed 6 photos.
    const existing = await lockOwnedListing(tx, input.sellerId, input.listingId);
    if (!existing) return { ok: false as const, error: "NOT_FOUND" as const };
    if (existing.status === "archived") return { ok: false as const, error: "ARCHIVED" as const };

    const positions = await tx
      .select({ position: marketplaceListingImages.position })
      .from(marketplaceListingImages)
      .where(eq(marketplaceListingImages.listingId, existing.id))
      .orderBy(asc(marketplaceListingImages.position));
    if (positions.length >= MAX_LISTING_IMAGES) {
      return { ok: false as const, error: "IMAGE_LIMIT_REACHED" as const };
    }
    const used = new Set(positions.map((p) => p.position));
    let position = 0;
    while (used.has(position)) position += 1;

    const [inserted] = await tx
      .insert(marketplaceListingImages)
      .values({
        listingId: existing.id,
        position,
        imageWebp: input.image.webp,
        width: input.image.width,
        height: input.image.height,
        byteSize: input.image.byteSize,
        createdAt: now,
      })
      .returning({
        id: marketplaceListingImages.id,
        position: marketplaceListingImages.position,
        width: marketplaceListingImages.width,
        height: marketplaceListingImages.height,
        byteSize: marketplaceListingImages.byteSize,
      });
    if (!inserted) return { ok: false as const, error: "INVALID_STATE" as const };

    const listing = await bumpRevisionForPhotoChange(tx, existing, input.actorId, "added", now);
    return {
      ok: true as const,
      image: inserted,
      listing,
      imageCount: positions.length + 1,
    };
  });
}

export async function deleteMarketplaceListingImage(
  database: SellerStoreDatabase,
  input: {
    sellerId: string;
    actorId: string;
    listingId: string;
    imageId: string;
    now?: Date;
  },
): Promise<{ ok: true; listing: ListingRow; imageCount: number } | { ok: false; error: ListingMutationError }> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const existing = await lockOwnedListing(tx, input.sellerId, input.listingId);
    if (!existing) return { ok: false as const, error: "NOT_FOUND" as const };
    if (existing.status === "archived") return { ok: false as const, error: "ARCHIVED" as const };

    const deleted = await tx
      .delete(marketplaceListingImages)
      .where(
        and(
          eq(marketplaceListingImages.id, input.imageId),
          eq(marketplaceListingImages.listingId, existing.id),
        ),
      )
      .returning({ id: marketplaceListingImages.id });
    if (deleted.length === 0) return { ok: false as const, error: "NOT_FOUND" as const };

    // Re-pack positions 0..n-1 in ascending order. Slots 0..i-1 are already
    // settled when processing row i, so whenever `row.position > i` the target
    // slot `i` is guaranteed free — no CHECK violation or unique collision.
    const remaining = await tx
      .select({
        id: marketplaceListingImages.id,
        position: marketplaceListingImages.position,
      })
      .from(marketplaceListingImages)
      .where(eq(marketplaceListingImages.listingId, existing.id))
      .orderBy(asc(marketplaceListingImages.position), asc(marketplaceListingImages.createdAt));
    for (let i = 0; i < remaining.length; i += 1) {
      const row = remaining[i];
      if (row && row.position !== i) {
        await tx
          .update(marketplaceListingImages)
          .set({ position: i })
          .where(eq(marketplaceListingImages.id, row.id));
      }
    }

    const listing = await bumpRevisionForPhotoChange(tx, existing, input.actorId, "removed", now);
    return { ok: true as const, listing, imageCount: remaining.length };
  });
}

export async function submitMarketplaceListing(
  database: SellerStoreDatabase,
  input: { sellerId: string; actorId: string; listingId: string; now?: Date },
): Promise<{ ok: true; listing: ListingRow } | { ok: false; error: ListingMutationError }> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const existing = await lockOwnedListing(tx, input.sellerId, input.listingId);
    if (!existing) return { ok: false as const, error: "NOT_FOUND" as const };
    if (existing.status === "archived") return { ok: false as const, error: "ARCHIVED" as const };
    if (existing.status === "pending" || existing.status === "published") {
      return { ok: false as const, error: "INVALID_STATE" as const };
    }
    if (!(await isSellerApproved(tx, input.sellerId))) {
      return { ok: false as const, error: "SELLER_NOT_APPROVED" as const };
    }
    const [img] = await tx
      .select({ count: count() })
      .from(marketplaceListingImages)
      .where(eq(marketplaceListingImages.listingId, existing.id));
    if ((img?.count ?? 0) < 1) return { ok: false as const, error: "IMAGE_REQUIRED" as const };

    const [updated] = await tx
      .update(marketplaceListings)
      .set({
        status: "pending",
        submittedAt: now,
        moderationReason: "",
        updatedAt: now,
      })
      .where(eq(marketplaceListings.id, existing.id))
      .returning();
    if (!updated) return { ok: false as const, error: "NOT_FOUND" as const };

    await appendEvent(tx, {
      listingId: existing.id,
      actorId: input.actorId,
      actorRole: "seller",
      action: "submitted",
      fromStatus: existing.status,
      toStatus: "pending",
      now,
    });
    await appendAudit(tx, {
      actorId: input.actorId,
      actorRole: "seller",
      action: "marketplace_listing_submitted",
      listingId: existing.id,
      metadata: { hub: existing.marketplaceSlug, revision: existing.revision },
      now,
    });
    return { ok: true as const, listing: updated };
  });
}

/**
 * Pause / resume own listing. Pausing never requires re-approval; resuming an
 * unmodified, already-approved revision returns directly to `published`,
 * whereas a modified revision goes back to `pending` for owner review.
 */
export async function setMarketplaceListingPaused(
  database: SellerStoreDatabase,
  input: {
    sellerId: string;
    actorId: string;
    listingId: string;
    pause: boolean;
    now?: Date;
  },
): Promise<{ ok: true; listing: ListingRow } | { ok: false; error: ListingMutationError }> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const existing = await lockOwnedListing(tx, input.sellerId, input.listingId);
    if (!existing) return { ok: false as const, error: "NOT_FOUND" as const };

    if (input.pause) {
      if (existing.status === "archived") return { ok: false as const, error: "ARCHIVED" as const };
      if (existing.status === "paused") return { ok: true as const, listing: existing };
      const [updated] = await tx
        .update(marketplaceListings)
        .set({ status: "paused", updatedAt: now })
        .where(eq(marketplaceListings.id, existing.id))
        .returning();
      if (!updated) return { ok: false as const, error: "NOT_FOUND" as const };
      await appendEvent(tx, {
        listingId: existing.id,
        actorId: input.actorId,
        actorRole: "seller",
        action: "paused",
        fromStatus: existing.status,
        toStatus: "paused",
        now,
      });
      await appendAudit(tx, {
        actorId: input.actorId,
        actorRole: "seller",
        action: "marketplace_listing_paused",
        listingId: existing.id,
        metadata: { from: existing.status },
        now,
      });
      return { ok: true as const, listing: updated };
    }

    if (existing.status !== "paused") return { ok: false as const, error: "INVALID_STATE" as const };
    if (!(await isSellerApproved(tx, input.sellerId))) {
      return { ok: false as const, error: "SELLER_NOT_APPROVED" as const };
    }
    const [img] = await tx
      .select({ count: count() })
      .from(marketplaceListingImages)
      .where(eq(marketplaceListingImages.listingId, existing.id));
    if ((img?.count ?? 0) < 1) return { ok: false as const, error: "IMAGE_REQUIRED" as const };

    const unchangedApproved =
      existing.approvedRevision > 0 && existing.approvedRevision === existing.revision;
    const toStatus: ListingStatus = unchangedApproved ? "published" : "pending";
    const [updated] = await tx
      .update(marketplaceListings)
      .set({
        status: toStatus,
        submittedAt: toStatus === "pending" ? now : existing.submittedAt,
        updatedAt: now,
      })
      .where(eq(marketplaceListings.id, existing.id))
      .returning();
    if (!updated) return { ok: false as const, error: "NOT_FOUND" as const };

    await appendEvent(tx, {
      listingId: existing.id,
      actorId: input.actorId,
      actorRole: "seller",
      action: "resumed",
      fromStatus: "paused",
      toStatus,
      now,
    });
    await appendAudit(tx, {
      actorId: input.actorId,
      actorRole: "seller",
      action: "marketplace_listing_resumed",
      listingId: existing.id,
      metadata: { to: toStatus, revision: existing.revision },
      now,
    });
    return { ok: true as const, listing: updated };
  });
}

/** Soft-delete own listing and scrub photos, inquiries and public phone. */
export async function archiveMarketplaceListing(
  database: SellerStoreDatabase,
  input: { sellerId: string; actorId: string; listingId: string; now?: Date },
): Promise<{ ok: true; listing: ListingRow } | { ok: false; error: ListingMutationError }> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const existing = await lockOwnedListing(tx, input.sellerId, input.listingId);
    if (!existing || existing.status === "archived") {
      return { ok: false as const, error: "NOT_FOUND" as const };
    }
    const [updated] = await tx
      .update(marketplaceListings)
      .set({
        status: "archived",
        archivedAt: now,
        contactMethod: "platform-inbox",
        contactPhone: "",
        updatedAt: now,
      })
      .where(and(eq(marketplaceListings.id, existing.id), eq(marketplaceListings.sellerId, input.sellerId)))
      .returning();
    if (!updated) return { ok: false as const, error: "NOT_FOUND" as const };

    await tx.delete(marketplaceListingImages).where(eq(marketplaceListingImages.listingId, existing.id));
    await tx.delete(marketplaceInquiries).where(eq(marketplaceInquiries.listingId, existing.id));

    await appendEvent(tx, {
      listingId: existing.id,
      actorId: input.actorId,
      actorRole: "seller",
      action: "archived",
      fromStatus: existing.status,
      toStatus: "archived",
      now,
    });
    await appendAudit(tx, {
      actorId: input.actorId,
      actorRole: "seller",
      action: "marketplace_listing_archived",
      listingId: existing.id,
      metadata: { from: existing.status },
      now,
    });
    return { ok: true as const, listing: updated };
  });
}

/**
 * OWNER-ONLY moderation (`npm run ops -- listings approve|reject`).
 * Never called from any seller API route. Locks the listing row, re-checks the
 * seller is still approved and a photo exists on approve, and stamps
 * `approved_revision = revision` atomically with the audit trail.
 */
export async function moderateMarketplaceListing(
  database: SellerStoreDatabase,
  input: {
    actorId: string | null;
    listingId: string;
    decision: "approve" | "reject";
    reason?: string;
    requestId?: string | null;
    now?: Date;
  },
): Promise<{ ok: true; listing: ListingRow } | { ok: false; error: ListingMutationError }> {
  const now = input.now ?? new Date();
  const reason = (input.reason ?? "").trim();
  if (input.decision === "reject" && (reason.length < 3 || reason.length > 512)) {
    return { ok: false, error: "REASON_REQUIRED" };
  }
  const note = reason.slice(0, 512);

  return database.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(marketplaceListings)
      .where(eq(marketplaceListings.id, input.listingId))
      .limit(1)
      .for("update");
    if (!existing) return { ok: false as const, error: "NOT_FOUND" as const };
    if (existing.status !== "pending") return { ok: false as const, error: "INVALID_STATE" as const };

    if (input.decision === "approve") {
      if (!(await isSellerApproved(tx, existing.sellerId))) {
        return { ok: false as const, error: "SELLER_NOT_APPROVED" as const };
      }
      const [img] = await tx
        .select({ count: count() })
        .from(marketplaceListingImages)
        .where(eq(marketplaceListingImages.listingId, existing.id));
      if ((img?.count ?? 0) < 1) return { ok: false as const, error: "IMAGE_REQUIRED" as const };

      const [updated] = await tx
        .update(marketplaceListings)
        .set({
          status: "published",
          approvedRevision: existing.revision,
          publishedAt: existing.publishedAt ?? now,
          reviewedAt: now,
          reviewedBy: input.actorId,
          moderationReason: "",
          updatedAt: now,
        })
        .where(eq(marketplaceListings.id, existing.id))
        .returning();
      if (!updated) return { ok: false as const, error: "NOT_FOUND" as const };

      await appendEvent(tx, {
        listingId: existing.id,
        actorId: input.actorId,
        actorRole: "owner",
        action: "approved",
        fromStatus: "pending",
        toStatus: "published",
        reason: note,
        now,
      });
      await appendAudit(tx, {
        actorId: input.actorId,
        actorRole: "owner",
        action: "marketplace_listing_approved",
        listingId: existing.id,
        metadata: { hub: existing.marketplaceSlug, revision: existing.revision, sellerId: existing.sellerId },
        requestId: input.requestId,
        now,
      });
      return { ok: true as const, listing: updated };
    }

    const [updated] = await tx
      .update(marketplaceListings)
      .set({
        status: "rejected",
        moderationReason: note,
        reviewedAt: now,
        reviewedBy: input.actorId,
        updatedAt: now,
      })
      .where(eq(marketplaceListings.id, existing.id))
      .returning();
    if (!updated) return { ok: false as const, error: "NOT_FOUND" as const };

    await appendEvent(tx, {
      listingId: existing.id,
      actorId: input.actorId,
      actorRole: "owner",
      action: "rejected",
      fromStatus: "pending",
      toStatus: "rejected",
      reason: note,
      now,
    });
    await appendAudit(tx, {
      actorId: input.actorId,
      actorRole: "owner",
      action: "marketplace_listing_rejected",
      listingId: existing.id,
      metadata: { hub: existing.marketplaceSlug, revision: existing.revision, reason: note },
      requestId: input.requestId,
      now,
    });
    return { ok: true as const, listing: updated };
  });
}

/* ------------------------------------------------------------------ */
/* Seller reads (always scoped by sellerId)                            */
/* ------------------------------------------------------------------ */

export type SellerListingSummary = {
  listing: ListingRow;
  imageCount: number;
  coverImageId: string | null;
  newInquiries: number;
};

export async function listSellerMarketplaceListings(
  database: SellerStoreDatabase,
  sellerId: string,
): Promise<SellerListingSummary[]> {
  const rows = await database
    .select({
      listing: marketplaceListings,
      imageCount: sql<number>`(SELECT count(*)::int FROM ${marketplaceListingImages} i WHERE i.listing_id = ${marketplaceListings.id})`,
      coverImageId: sql<string | null>`(SELECT i.id FROM ${marketplaceListingImages} i WHERE i.listing_id = ${marketplaceListings.id} ORDER BY i.position ASC LIMIT 1)`,
      newInquiries: sql<number>`(SELECT count(*)::int FROM ${marketplaceInquiries} q WHERE q.listing_id = ${marketplaceListings.id} AND q.status = 'new')`,
    })
    .from(marketplaceListings)
    .where(and(eq(marketplaceListings.sellerId, sellerId), ne(marketplaceListings.status, "archived")))
    .orderBy(desc(marketplaceListings.updatedAt), desc(marketplaceListings.id));
  return rows;
}

export async function listListingImageMeta(
  database: SellerStoreDatabase,
  listingId: string,
): Promise<ListingImageMeta[]> {
  return database
    .select({
      id: marketplaceListingImages.id,
      position: marketplaceListingImages.position,
      width: marketplaceListingImages.width,
      height: marketplaceListingImages.height,
      byteSize: marketplaceListingImages.byteSize,
    })
    .from(marketplaceListingImages)
    .where(eq(marketplaceListingImages.listingId, listingId))
    .orderBy(asc(marketplaceListingImages.position));
}

export async function getSellerMarketplaceListing(
  database: SellerStoreDatabase,
  sellerId: string,
  listingId: string,
): Promise<ListingRow | undefined> {
  const [row] = await database
    .select()
    .from(marketplaceListings)
    .where(and(eq(marketplaceListings.id, listingId), eq(marketplaceListings.sellerId, sellerId)))
    .limit(1);
  return row;
}

/* ------------------------------------------------------------------ */
/* Public reads (published + current revision + approved seller only)  */
/* ------------------------------------------------------------------ */

export type PublicListingDetail = PublicListingSummary & {
  description: string;
  contactMethod: "platform-inbox" | "phone" | "whatsapp";
  contactPhone: string;
  images: ListingImageMeta[];
};

function toSummary(row: {
  listing: ListingRow;
  storeName: string;
  storeSlug: string;
  approvedAt: Date | null;
  coverImageId: string | null;
  imageCount: number;
}): PublicListingSummary {
  const l = row.listing;
  return {
    id: l.id,
    marketplaceSlug: l.marketplaceSlug as MarketplaceSlug,
    category: l.category,
    title: l.title,
    priceType: l.priceType,
    priceEgp: l.priceEgp,
    pricePeriod: l.pricePeriod,
    governorate: l.governorate,
    city: l.city,
    area: l.area,
    advertiserRole: l.advertiserRole as AdvertiserRole,
    attributes: l.attributes ?? {},
    publishedAt: l.publishedAt,
    coverImageId: row.coverImageId,
    imageCount: Number(row.imageCount ?? 0),
    seller: {
      storeName: row.storeName,
      storeSlug: row.storeSlug,
      approvedAt: row.approvedAt,
    },
  };
}

const publicSelection = {
  listing: marketplaceListings,
  storeName: sellerProfiles.storeName,
  storeSlug: sellerProfiles.storeSlug,
  approvedAt: sellerProfiles.approvedAt,
  coverImageId: sql<string | null>`(SELECT i.id FROM ${marketplaceListingImages} i WHERE i.listing_id = ${marketplaceListings.id} ORDER BY i.position ASC LIMIT 1)`,
  imageCount: sql<number>`(SELECT count(*)::int FROM ${marketplaceListingImages} i WHERE i.listing_id = ${marketplaceListings.id})`,
};

export async function getPublishedMarketplaceListing(
  database: SellerStoreDatabase,
  listingId: string,
  expectedHub?: MarketplaceSlug,
): Promise<PublicListingDetail | null> {
  const conditions = [
    eq(marketplaceListings.id, listingId),
    publicVisibilityPredicate(),
    ...(expectedHub ? [eq(marketplaceListings.marketplaceSlug, expectedHub)] : []),
  ];
  const [row] = await database
    .select(publicSelection)
    .from(marketplaceListings)
    .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
    .where(andAll(conditions))
    .limit(1);
  if (!row) return null;

  const images = await listListingImageMeta(database, listingId);
  const base = toSummary(row);
  const l = row.listing;
  return {
    ...base,
    description: l.description,
    contactMethod: l.contactMethod as PublicListingDetail["contactMethod"],
    // Defense in depth: never expose a stored phone unless the advertiser
    // explicitly chose phone or WhatsApp contact on this published revision.
    contactPhone: l.contactMethod === "platform-inbox" ? "" : l.contactPhone,
    images,
  };
}

export type FacetCount = { value: string; count: number };

export type ListingSearchResult = {
  rows: PublicListingSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categoryFacets: FacetCount[];
  governorateFacets: FacetCount[];
  attributeFacets: Record<string, FacetCount[]>;
};

async function countByDimension(
  database: SellerStoreDatabase,
  search: ParsedListingSearch,
  dimension: FacetDimension,
  column: SQL,
): Promise<FacetCount[]> {
  const predicates = buildSearchPredicates(search, dimension);
  const rows = await database
    .select({ value: sql<string>`${column}`, count: sql<number>`count(*)::int` })
    .from(marketplaceListings)
    .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
    .where(andAll(predicates))
    .groupBy(sql`1`)
    .orderBy(desc(sql`count(*)`), sql`1 ASC`)
    .limit(60);
  return rows.map((r) => ({ value: r.value, count: Number(r.count) }));
}

export async function searchPublishedMarketplaceListings(
  database: SellerStoreDatabase,
  search: ParsedListingSearch,
): Promise<ListingSearchResult> {
  const predicates = buildSearchPredicates(search);
  const where = andAll(predicates);
  const pageSize = LISTINGS_PAGE_SIZE;

  const [totalRow] = await database
    .select({ total: sql<number>`count(*)::int` })
    .from(marketplaceListings)
    .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
    .where(where);
  const total = Number(totalRow?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(search.page, totalPages);

  const selectFields = filterableSelectFields(search.hub).slice(0, 5);
  const [rows, categoryFacets, governorateFacets, ...attrFacetLists] = await Promise.all([
    total === 0
      ? Promise.resolve([])
      : database
          .select(publicSelection)
          .from(marketplaceListings)
          .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
          .where(where)
          .orderBy(...listingOrderBy(search.sort))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
    countByDimension(database, search, "category", sql`${marketplaceListings.category}`),
    countByDimension(database, search, "governorate", sql`${marketplaceListings.governorate}`),
    ...selectFields.map((field) =>
      countByDimension(
        database,
        search,
        `attr:${field.key}`,
        sql`${marketplaceListings.attributes}->>${field.key}`,
      ),
    ),
  ]);

  const attributeFacets: Record<string, FacetCount[]> = {};
  selectFields.forEach((field, index) => {
    attributeFacets[field.key] = attrFacetLists[index] ?? [];
  });

  return {
    rows: rows.map(toSummary),
    total,
    page,
    pageSize,
    totalPages,
    categoryFacets,
    governorateFacets,
    attributeFacets,
  };
}

export async function countPublishedListingsByHub(
  database: SellerStoreDatabase,
): Promise<Record<MarketplaceSlug, number>> {
  const result = Object.fromEntries(marketplaces.map((m) => [m.slug, 0])) as Record<
    MarketplaceSlug,
    number
  >;
  const rows = await database
    .select({
      hub: marketplaceListings.marketplaceSlug,
      count: sql<number>`count(*)::int`,
    })
    .from(marketplaceListings)
    .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
    .where(publicVisibilityPredicate())
    .groupBy(marketplaceListings.marketplaceSlug);
  for (const row of rows) {
    if (row.hub in result) result[row.hub as MarketplaceSlug] = Number(row.count);
  }
  return result;
}

export async function listRelatedPublishedListings(
  database: SellerStoreDatabase,
  input: { hub: MarketplaceSlug; category: string; excludeId: string; limit?: number },
): Promise<PublicListingSummary[]> {
  const rows = await database
    .select(publicSelection)
    .from(marketplaceListings)
    .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
    .where(
      andAll([
        eq(marketplaceListings.marketplaceSlug, input.hub),
        eq(marketplaceListings.category, input.category),
        notEqualId(input.excludeId),
        publicVisibilityPredicate(),
      ]),
    )
    .orderBy(...listingOrderBy("newest"))
    .limit(Math.min(8, Math.max(1, input.limit ?? 4)));
  return rows.map(toSummary);
}

/* ------------------------------------------------------------------ */
/* Image reads (public only for live listings; owner preview for seller) */
/* ------------------------------------------------------------------ */

export type StoredImagePayload = {
  id: string;
  webp: Buffer;
  width: number;
  height: number;
  revision: number;
};

export async function getPublishedListingImage(
  database: SellerStoreDatabase,
  imageId: string,
): Promise<StoredImagePayload | null> {
  const [row] = await database
    .select({
      id: marketplaceListingImages.id,
      webp: marketplaceListingImages.imageWebp,
      width: marketplaceListingImages.width,
      height: marketplaceListingImages.height,
      revision: marketplaceListings.revision,
    })
    .from(marketplaceListingImages)
    .innerJoin(marketplaceListings, eq(marketplaceListingImages.listingId, marketplaceListings.id))
    .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
    .where(and(eq(marketplaceListingImages.id, imageId), publicVisibilityPredicate()))
    .limit(1);
  return row ?? null;
}

export async function getSellerListingImage(
  database: SellerStoreDatabase,
  sellerId: string,
  imageId: string,
): Promise<StoredImagePayload | null> {
  const [row] = await database
    .select({
      id: marketplaceListingImages.id,
      webp: marketplaceListingImages.imageWebp,
      width: marketplaceListingImages.width,
      height: marketplaceListingImages.height,
      revision: marketplaceListings.revision,
    })
    .from(marketplaceListingImages)
    .innerJoin(marketplaceListings, eq(marketplaceListingImages.listingId, marketplaceListings.id))
    .where(
      and(
        eq(marketplaceListingImages.id, imageId),
        eq(marketplaceListings.sellerId, sellerId),
        ne(marketplaceListings.status, "archived"),
      ),
    )
    .limit(1);
  return row ?? null;
}

/* ------------------------------------------------------------------ */
/* Buyer inquiries (written publicly; readable ONLY by owning seller)  */
/* ------------------------------------------------------------------ */

export async function createMarketplaceInquiry(
  database: SellerStoreDatabase,
  input: {
    listingId: string;
    buyerUserId: string | null;
    data: ListingInquiryInput;
    now?: Date;
  },
): Promise<{ ok: true; inquiryId: string } | { ok: false; error: "NOT_FOUND" | "SELF_INQUIRY" }> {
  const now = input.now ?? new Date();
  return database.transaction(async (tx) => {
    const [listing] = await tx
      .select({ sellerId: marketplaceListings.sellerId })
      .from(marketplaceListings)
      .innerJoin(sellerProfiles, eq(marketplaceListings.sellerId, sellerProfiles.id))
      .where(and(eq(marketplaceListings.id, input.listingId), publicVisibilityPredicate()))
      .limit(1);
    if (!listing) return { ok: false as const, error: "NOT_FOUND" as const };
    if (input.buyerUserId) {
      const [own] = await tx
        .select({ id: sellerProfiles.id })
        .from(sellerProfiles)
        .where(
          and(eq(sellerProfiles.userId, input.buyerUserId), eq(sellerProfiles.id, listing.sellerId)),
        )
        .limit(1);
      if (own) return { ok: false as const, error: "SELF_INQUIRY" as const };
    }

    const [created] = await tx
      .insert(marketplaceInquiries)
      .values({
        listingId: input.listingId,
        buyerUserId: input.buyerUserId,
        senderName: input.data.senderName,
        contactValue: input.data.contactValue,
        preferredContact: input.data.preferredContact,
        message: input.data.message,
        status: "new",
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: marketplaceInquiries.id });
    if (!created) return { ok: false as const, error: "NOT_FOUND" as const };
    return { ok: true as const, inquiryId: created.id };
  });
}

export type SellerInquiryView = {
  id: string;
  listingId: string;
  listingTitle: string;
  senderName: string;
  contactValue: string;
  preferredContact: string;
  message: string;
  status: "new" | "read" | "closed";
  createdAt: Date;
};

export async function listSellerMarketplaceInquiries(
  database: SellerStoreDatabase,
  sellerId: string,
  listingId?: string,
): Promise<SellerInquiryView[]> {
  const conditions = [
    eq(marketplaceListings.sellerId, sellerId),
    ne(marketplaceListings.status, "archived"),
    ...(listingId ? [eq(marketplaceInquiries.listingId, listingId)] : []),
  ];
  return database
    .select({
      id: marketplaceInquiries.id,
      listingId: marketplaceInquiries.listingId,
      listingTitle: marketplaceListings.title,
      senderName: marketplaceInquiries.senderName,
      contactValue: marketplaceInquiries.contactValue,
      preferredContact: marketplaceInquiries.preferredContact,
      message: marketplaceInquiries.message,
      status: marketplaceInquiries.status,
      createdAt: marketplaceInquiries.createdAt,
    })
    .from(marketplaceInquiries)
    .innerJoin(marketplaceListings, eq(marketplaceInquiries.listingId, marketplaceListings.id))
    .where(andAll(conditions))
    .orderBy(desc(marketplaceInquiries.createdAt))
    .limit(200);
}

export async function updateSellerInquiryStatus(
  database: SellerStoreDatabase,
  input: {
    sellerId: string;
    inquiryId: string;
    status: "new" | "read" | "closed";
    now?: Date;
  },
): Promise<boolean> {
  const now = input.now ?? new Date();
  const updated = await database
    .update(marketplaceInquiries)
    .set({ status: input.status, updatedAt: now })
    .where(
      and(
        eq(marketplaceInquiries.id, input.inquiryId),
        inArray(
          marketplaceInquiries.listingId,
          database
            .select({ id: marketplaceListings.id })
            .from(marketplaceListings)
            .where(
              and(
                eq(marketplaceListings.sellerId, input.sellerId),
                ne(marketplaceListings.status, "archived"),
              ),
            ),
        ),
      ),
    )
    .returning({ id: marketplaceInquiries.id });
  return updated.length > 0;
}
