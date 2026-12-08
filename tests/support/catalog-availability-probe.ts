import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../../src/lib/db/schema";
import { migrateDatabase } from "../../src/lib/db/migrations";

async function main() {
  const client = new PGlite();
  await migrateDatabase({ client: client as never });
  const db = drizzle(client, { schema });

  (globalThis as { __evoraDb?: unknown }).__evoraDb = db;
  process.env.DATABASE_URL = "postgres://pglite:pglite@127.0.0.1:5432/pglite_test";

  const catalog = await import("../../src/lib/catalog");
  const cartLib = await import("../../src/lib/cart");

  try {
    const [category] = await db
      .insert(schema.categories)
      .values({ slug: "ai-tools", name: "AI Tools", nameAr: "أدوات الذكاء الاصطناعي" })
      .returning();

    const sellerUsers = await db
      .insert(schema.users)
      .values([
        { email: "approved-probe@example.invalid", displayName: "Approved" },
        { email: "suspended-probe@example.invalid", displayName: "Suspended" },
      ])
      .returning({ id: schema.users.id, email: schema.users.email });

    const userByEmail = (email: string) =>
      sellerUsers.find((u) => u.email === email)!.id;

    const [approvedSeller] = await db
      .insert(schema.sellerProfiles)
      .values({
        userId: userByEmail("approved-probe@example.invalid"),
        storeName: "Approved Store",
        storeSlug: "approved-probe",
        phone: "+20 100 000 0000",
        country: "EG",
        status: "approved",
        termsAcceptedAt: new Date(),
      })
      .returning();

    const [suspendedSeller] = await db
      .insert(schema.sellerProfiles)
      .values({
        userId: userByEmail("suspended-probe@example.invalid"),
        storeName: "Suspended Store",
        storeSlug: "suspended-probe",
        phone: "+20 100 000 0000",
        country: "EG",
        status: "suspended",
        termsAcceptedAt: new Date(),
      })
      .returning();

    const [unpublishedShowcase, suspendedShowcase, approvedLive] = await db
      .insert(schema.products)
      .values([
        {
          slug: "chatgpt-pro-1mo",
          name: "ChatGPT Pro Unpublished",
          description: "Unpublished showcase slug",
          priceCents: 2000,
          categoryId: category!.id,
          stock: 5,
          featured: true,
          sellerId: null,
          isActive: false,
        },
        {
          slug: "gemini-pro-1mo",
          name: "Gemini Pro Suspended Seller",
          description: "Suspended seller showcase slug",
          priceCents: 2000,
          categoryId: category!.id,
          stock: 5,
          featured: true,
          sellerId: suspendedSeller!.id,
          isActive: true,
        },
        {
          slug: "approved-live-item",
          name: "Approved Live Item",
          description: "Visible item",
          priceCents: 1500,
          categoryId: category!.id,
          stock: 4,
          featured: true,
          sellerId: approvedSeller!.id,
          isActive: true,
        },
      ])
      .returning();

    const [cart] = await db.insert(schema.carts).values({}).returning();
    await db.insert(schema.cartItems).values([
      { cartId: cart!.id, productId: unpublishedShowcase!.id, quantity: 1 },
      { cartId: cart!.id, productId: suspendedShowcase!.id, quantity: 1 },
      { cartId: cart!.id, productId: approvedLive!.id, quantity: 2 },
    ]);

    const bySlugUnpublished = await catalog.getProductBySlug("chatgpt-pro-1mo");
    const bySlugSuspended = await catalog.getProductBySlug("gemini-pro-1mo");
    const bySlugApproved = await catalog.getProductBySlug("approved-live-item");
    const featured = await catalog.getFeaturedProducts(20);
    const filtered = await catalog.getFilteredProducts({});
    const omnibox = await catalog.getOmniboxIndex();
    const publicSlugs = await catalog.getPublicProductSlugs(100);
    const categoriesWithCounts = await catalog.getCategoriesWithCounts();
    const related = await catalog.getRelatedProducts(category!.id, approvedLive!.id, 10);
    const cartSummary = await cartLib.getCartSummary(cart!.id);

    console.log(
      JSON.stringify({
        bySlugUnpublished: Boolean(bySlugUnpublished),
        bySlugSuspended: Boolean(bySlugSuspended),
        bySlugApprovedSlug: bySlugApproved?.product.slug ?? null,
        featuredSlugs: featured.map((p) => p.slug),
        filteredSlugs: filtered.rows.map((r) => r.product.slug),
        omniboxSlugs: omnibox.products.map((p) => p.slug),
        publicSlugs,
        aiToolsCount:
          categoriesWithCounts.find((c) => c.slug === "ai-tools")?.productCount ?? -1,
        relatedSlugs: related.map((r) => r.slug),
        cartStocks: Object.fromEntries(
          cartSummary.items.map((item) => [item.slug, item.stock]),
        ),
      }),
    );
  } finally {
    await client.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
