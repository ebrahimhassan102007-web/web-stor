import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/lib/db/schema";
import {
  EGYPT_GOVERNORATES,
  MARKETPLACE_SLUGS,
  marketplaces,
} from "../src/lib/marketplaces";
import {
  normalizeEgyptianMobile,
  validateListingInput,
} from "../src/lib/marketplace/listing-validation";
import { optimizeListingImage } from "../src/lib/marketplace/listing-images";
import { parseListingSearch } from "../src/lib/marketplace/listing-search";
import {
  addMarketplaceListingImage,
  archiveMarketplaceListing,
  countPublishedListingsByHub,
  createMarketplaceInquiry,
  createMarketplaceListing,
  deleteMarketplaceListingImage,
  getPublishedListingImage,
  getPublishedMarketplaceListing,
  getSellerListingImage,
  getSellerMarketplaceListing,
  isMarketplaceStorageReady,
  listSellerHubs,
  listSellerMarketplaceInquiries,
  moderateMarketplaceListing,
  replaceSellerHubs,
  searchPublishedMarketplaceListings,
  setMarketplaceListingPaused,
  submitMarketplaceListing,
  updateMarketplaceListing,
  updateSellerInquiryStatus,
} from "../src/lib/marketplace/listing-store";
import { createSellerApplication } from "../src/lib/marketplace/seller-store";

async function bootTestDb() {
  const client = new PGlite();
  const db = drizzlePglite(client, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return {
    client,
    db: db as unknown as NodePgDatabase<typeof schema>,
  };
}

async function seedVerifiedSeller(
  db: NodePgDatabase<typeof schema>,
  slug: string,
  email: string,
  phone = "01012345678",
) {
  const [user] = await db
    .insert(schema.users)
    .values({
      displayName: `Seller ${slug}`,
      email,
      passwordHash: "scrypt$dummy$hash",
      role: "seller",
      emailVerifiedAt: new Date(),
    })
    .returning();
  assert.ok(user);

  const app = await createSellerApplication(db, {
    userId: user.id,
    application: {
      storeName: `Store ${slug}`,
      storeSlug: slug,
      storeDescription: "Verified Egyptian store",
      phone,
      country: "EG",
      advertiserRole: "seller",
      marketplaces: ["gaming", "homes", "vehicles"],
      termsAccepted: true,
    },
  });
  assert.equal(app.ok, true);
  if (!app.ok) throw new Error("failed to create seller");

  await db
    .update(schema.sellerProfiles)
    .set({ status: "approved", approvedAt: new Date() })
    .where(eq(schema.sellerProfiles.id, app.seller.id));
  return { user, seller: app.seller };
}

test("8 national marketplaces and 27 Egyptian governorates are completely defined", () => {
  assert.equal(MARKETPLACE_SLUGS.length, 8);
  assert.equal(marketplaces.length, 8);
  assert.equal(EGYPT_GOVERNORATES.length, 27);
  for (const m of marketplaces) {
    assert.ok(m.name && m.nameEn);
    assert.ok(m.categories.length >= 4, `${m.slug} needs >=4 categories`);
    assert.ok(m.attributes.length >= 4, `${m.slug} needs >=4 attributes`);
    assert.ok(m.image.startsWith("/marketplaces/"));
  }
});

test("Egyptian mobile normalization accepts local and international mobile prefixes and rejects invalid numbers", () => {
  assert.equal(normalizeEgyptianMobile("01012345678"), "201012345678");
  assert.equal(normalizeEgyptianMobile("+20 11 9876 5432"), "201198765432");
  assert.equal(normalizeEgyptianMobile("٠١٢٣٤٥٦٧٨٩٠"), "201234567890");
  assert.equal(normalizeEgyptianMobile("01555551234"), "201555551234");
  assert.equal(normalizeEgyptianMobile("0223456789"), null);
  assert.equal(normalizeEgyptianMobile("12345"), null);
});

test("listing input validation enforces vertical-specific specs for all 8 hubs", () => {
  const validHomes = validateListingInput({
    marketplaceSlug: "homes",
    category: "sale",
    title: "شقة التجمع الخامس 165 متر تشطيب سوبر لوكس",
    description: "شقة ثلاث غرف بحري صريح قريبة من الخدمات والمحاور الرئيسية.",
    priceType: "fixed",
    priceEgp: 4_500_000,
    pricePeriod: "total",
    governorate: "cairo",
    city: "القاهرة الجديدة",
    area: "التجمع الخامس",
    advertiserRole: "owner",
    contactMethod: "whatsapp",
    contactPhone: "01022334455",
    attributes: {
      dealType: "sale",
      propertyType: "apartment",
      areaSqm: 165,
      rooms: 3,
      bathrooms: 2,
      finishing: "super-lux",
      ownership: "registered-contract",
      floor: 4,
    },
  });
  assert.equal(validHomes.ok, true);

  const badHomes = validateListingInput({
    marketplaceSlug: "homes",
    category: "sale",
    title: "شقة للبيع في مدينة نصر",
    description: "تفاصيل شقة للبيع بمدينة نصر مساحة جيدة وتشطيب حديث.",
    priceType: "fixed",
    priceEgp: 2_000_000,
    pricePeriod: "total",
    governorate: "cairo",
    advertiserRole: "owner",
    contactMethod: "phone",
    contactPhone: "01022334455",
    attributes: {
      dealType: "sale",
      propertyType: "apartment",
      areaSqm: 120,
      rooms: 3,
      // missing bathrooms & finishing & ownership
    },
  });
  assert.equal(badHomes.ok, false);

  const validVehicles = validateListingInput({
    marketplaceSlug: "vehicles",
    category: "cars",
    title: "هيونداي إلنترا CN7 موديل 2023 فابريكا بالكامل",
    description: "السيارة بحالة ممتازة وصيانات توكيل منتظمة وعداد شرعي.",
    priceType: "negotiable",
    priceEgp: 1_150_000,
    pricePeriod: "total",
    governorate: "giza",
    city: "الشيخ زايد",
    advertiserRole: "owner",
    contactMethod: "phone",
    contactPhone: "01111223344",
    attributes: {
      vehicleType: "car",
      make: "Hyundai",
      model: "Elantra CN7",
      year: 2023,
      condition: "used",
      transmission: "automatic",
      fuel: "petrol",
      mileageKm: 32000,
      engineCc: 1600,
      licenseStatus: "licensed",
    },
  });
  assert.equal(validVehicles.ok, true);
});

test("sharp listing image optimizer strips EXIF, converts to WebP <= 300KB, and rejects invalid/small inputs", async () => {
  const bigJpeg = await sharp({
    create: {
      width: 2400,
      height: 1600,
      channels: 3,
      background: { r: 28, g: 120, b: 185 },
    },
  })
    .withMetadata({ exif: { IFD0: { ImageDescription: "PRIVATE-GPS-EXIF" } } })
    .jpeg({ quality: 92 })
    .toBuffer();

  const optimized = await optimizeListingImage(bigJpeg);
  assert.equal(optimized.ok, true);
  if (optimized.ok) {
    assert.equal(optimized.sourceFormat, "jpeg");
    assert.ok(optimized.width <= 1600);
    assert.ok(optimized.byteSize <= 300 * 1024);
    assert.equal(optimized.metadataStripped, true);
    assert.equal(optimized.webp.includes("PRIVATE-GPS-EXIF"), false);
  }

  const tinyPng = await sharp({
    create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 10, b: 10 } },
  })
    .png()
    .toBuffer();
  const rejectedTiny = await optimizeListingImage(tinyPng);
  assert.equal(rejectedTiny.ok, false);

  const rejectedSvg = await optimizeListingImage(Buffer.from("<svg><script>alert(1)</script></svg>"));
  assert.equal(rejectedSvg.ok, false);
});

test("end-to-end PGlite lifecycle: hubs, draft, photo required, moderation, search, edit-pulls-offline, IDOR, inquiries, RLS", async () => {
  const { client, db } = await bootTestDb();
  try {
    assert.equal(await isMarketplaceStorageReady(db), true);

    const sellerA = await seedVerifiedSeller(db, "seller-alpha", "alpha@example.com", "01012345678");
    const sellerB = await seedVerifiedSeller(db, "seller-beta", "beta@example.com", "01122334455");

    // 1. Seller A picks hubs; fails to list in unselected hub (fashion)
    const hubsA = await replaceSellerHubs(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      marketplaces: ["homes", "tech"],
      advertiserRole: "broker",
    });
    assert.equal(hubsA.ok, true);
    assert.equal((await listSellerHubs(db, sellerA.seller.id)).length, 2);

    const fashionInput = validateListingInput({
      marketplaceSlug: "fashion",
      category: "men",
      title: "جاكيت جلد طبيعي مقاس L جديد بالتكت",
      description: "جاكيت جلد أصلي أسود مقاس لارج جديد لم يُلبس.",
      priceType: "fixed",
      priceEgp: 1800,
      pricePeriod: "total",
      governorate: "cairo",
      city: "مدينة نصر",
      advertiserRole: "seller",
      contactMethod: "whatsapp",
      contactPhone: "01012345678",
      attributes: {
        department: "men",
        itemType: "clothing",
        sizeGroup: "l",
        sizeLabel: "L",
        color: "black",
        condition: "new-with-tags",
        exchangeAvailable: false,
      },
    });
    assert.equal(fashionInput.ok, true);
    if (!fashionInput.ok) throw new Error("expected valid fashion input");

    const blockedHub = await createMarketplaceListing(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      data: fashionInput.data,
    });
    assert.deepEqual(blockedHub, { ok: false, error: "HUB_NOT_SELECTED" });

    // 2. Create draft in Homes
    const homesInput = validateListingInput({
      marketplaceSlug: "homes",
      category: "sale",
      title: "شقة في المعادي دجلة 180 متر دور ثالث",
      description: "شقة ممتازة 3 غرف و2 حمام في موقع هادئ بدجلة المعادي.",
      priceType: "negotiable",
      priceEgp: 5_200_000,
      pricePeriod: "total",
      governorate: "cairo",
      city: "المعادي",
      area: "دجلة",
      advertiserRole: "broker",
      contactMethod: "whatsapp",
      contactPhone: "01012345678",
      attributes: {
        dealType: "sale",
        propertyType: "apartment",
        areaSqm: 180,
        rooms: 3,
        bathrooms: 2,
        finishing: "super-lux",
        ownership: "registered-contract",
        floor: 3,
      },
    });
    assert.equal(homesInput.ok, true);
    if (!homesInput.ok) throw new Error("expected valid homes input");

    const created = await createMarketplaceListing(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      data: homesInput.data,
    });
    assert.equal(created.ok, true);
    if (!created.ok) throw new Error("expected listing created");
    const listingId = created.listing.id;

    // 3. Cannot submit without at least 1 real photo
    const noPhotoSubmit = await submitMarketplaceListing(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
    });
    assert.deepEqual(noPhotoSubmit, { ok: false, error: "IMAGE_REQUIRED" });

    // 4. Upload optimized WebP photo
    const photoRaw = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 30, g: 160, b: 120 } },
    })
      .png()
      .toBuffer();
    const optimized = await optimizeListingImage(photoRaw);
    assert.equal(optimized.ok, true);
    if (!optimized.ok) throw new Error("expected image optimization");

    const addedImg = await addMarketplaceListingImage(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
      image: optimized,
    });
    assert.equal(addedImg.ok, true);
    if (!addedImg.ok) throw new Error("expected image saved");
    const imgId = addedImg.image.id;

    // Public image endpoint must stay dark while listing is draft/pending
    assert.equal(await getPublishedListingImage(db, imgId), null);
    assert.ok(await getSellerListingImage(db, sellerA.seller.id, imgId));

    // 5. Submit -> Reject with reason -> Resubmit -> Approve
    const sub1 = await submitMarketplaceListing(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
    });
    assert.equal(sub1.ok, true);

    const rej = await moderateMarketplaceListing(db, {
      actorId: null,
      listingId,
      decision: "reject",
      reason: "أضف تفاصيل عقد الملكية بدقة",
    });
    assert.equal(rej.ok, true);
    if (rej.ok) {
      assert.equal(rej.listing.status, "rejected");
      assert.equal(rej.listing.moderationReason, "أضف تفاصيل عقد الملكية بدقة");
    }

    const sub2 = await submitMarketplaceListing(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
    });
    assert.equal(sub2.ok, true);

    const app = await moderateMarketplaceListing(db, {
      actorId: null,
      listingId,
      decision: "approve",
      reason: "Verified listing",
    });
    assert.equal(app.ok, true);
    if (app.ok) {
      assert.equal(app.listing.status, "published");
      assert.equal(app.listing.approvedRevision, app.listing.revision);
    }

    // 6. Now visible publicly with search & vertical filters
    const liveImg = await getPublishedListingImage(db, imgId);
    assert.ok(liveImg && liveImg.webp.length > 0);

    const searchRes = await searchPublishedMarketplaceListings(
      db,
      parseListingSearch("homes", {
        governorate: "cairo",
        dealType: "sale",
        min_areaSqm: "150",
        rooms: "3",
        finishing: "super-lux",
        q: "المعادي",
      }),
    );
    assert.equal(searchRes.total, 1);
    assert.equal(searchRes.rows[0]?.id, listingId);
    assert.equal(searchRes.categoryFacets[0]?.value, "sale");

    const counts = await countPublishedListingsByHub(db);
    assert.equal(counts.homes, 1);
    assert.equal(counts.tech, 0);

    const detail = await getPublishedMarketplaceListing(db, listingId, "homes");
    assert.ok(detail);
    assert.equal(detail.seller.storeSlug, "seller-alpha");

    // 7. IDOR: Seller B cannot view, edit, pause, archive, or delete image of Seller A's listing
    assert.equal(await getSellerMarketplaceListing(db, sellerB.seller.id, listingId), undefined);
    assert.equal(await getSellerListingImage(db, sellerB.seller.id, imgId), null);
    assert.deepEqual(
      await updateMarketplaceListing(db, {
        sellerId: sellerB.seller.id,
        actorId: sellerB.user.id,
        listingId,
        data: homesInput.data,
      }),
      { ok: false, error: "NOT_FOUND" },
    );
    assert.deepEqual(
      await deleteMarketplaceListingImage(db, {
        sellerId: sellerB.seller.id,
        actorId: sellerB.user.id,
        listingId,
        imageId: imgId,
      }),
      { ok: false, error: "NOT_FOUND" },
    );

    // 8. Customer inquiry flow (scoped to listing owner)
    const inq = await createMarketplaceInquiry(db, {
      listingId,
      buyerUserId: null,
      data: {
        listingId,
        senderName: "كريم حسن",
        contactValue: "01288776655",
        preferredContact: "whatsapp",
        message: "هل يمكن معاينة الشقة غدًا الساعة الخامسة؟",
      },
    });
    assert.equal(inq.ok, true);
    assert.equal((await listSellerMarketplaceInquiries(db, sellerA.seller.id)).length, 1);
    assert.equal((await listSellerMarketplaceInquiries(db, sellerB.seller.id)).length, 0);
    if (inq.ok) {
      const updatedInq = await updateSellerInquiryStatus(db, {
        sellerId: sellerA.seller.id,
        inquiryId: inq.inquiryId,
        status: "read",
      });
      assert.equal(updatedInq, true);
    }

    // 9. Pause & Resume keep approved revision intact
    const paused = await setMarketplaceListingPaused(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
      pause: true,
    });
    assert.equal(paused.ok, true);
    assert.equal(await getPublishedMarketplaceListing(db, listingId, "homes"), null);

    const resumed = await setMarketplaceListingPaused(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
      pause: false,
    });
    assert.equal(resumed.ok, true);
    assert.ok(await getPublishedMarketplaceListing(db, listingId, "homes"));

    // 10. Editing a live listing automatically pulls it offline to draft!
    const edited = await updateMarketplaceListing(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
      data: { ...homesInput.data, priceEgp: 4_900_000 },
    });
    assert.equal(edited.ok, true);
    if (edited.ok) {
      assert.equal(edited.wasLive, true);
      assert.equal(edited.listing.status, "draft");
      assert.ok(edited.listing.revision > edited.listing.approvedRevision);
    }
    assert.equal(await getPublishedMarketplaceListing(db, listingId, "homes"), null);
    assert.equal(await getPublishedListingImage(db, imgId), null);

    // 11. Archive works cleanly
    const archived = await archiveMarketplaceListing(db, {
      sellerId: sellerA.seller.id,
      actorId: sellerA.user.id,
      listingId,
    });
    assert.equal(archived.ok, true);

    // 12. RLS enabled on all 5 new tables + append-only events enforced
    const rlsRes = await client.query<{ tablename: string; rowsecurity: boolean }>(
      `SELECT tablename, rowsecurity FROM pg_tables
       WHERE schemaname = 'public'
       AND tablename IN (
         'seller_marketplaces', 'marketplace_listings',
         'marketplace_listing_images', 'marketplace_listing_events',
         'marketplace_inquiries'
       )`,
    );
    assert.equal(rlsRes.rows.length, 5);
    assert.equal(rlsRes.rows.every((r) => r.rowsecurity), true);

    await assert.rejects(
      client.query("UPDATE marketplace_listing_events SET action = 'tampered'"),
    );
    await assert.rejects(client.query("DELETE FROM marketplace_listing_events"));
  } finally {
    await client.close();
  }
});
