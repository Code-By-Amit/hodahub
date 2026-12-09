import { db } from '@/lib/db';
import {
  trackerShowcaseSettings,
  products,
  categories,
  brands,
  orders,
  orderItems,
} from '@/lib/db/schema';
import { eq, and, gt, inArray, ne, or, desc, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { categoryService } from './category.service';
import {
  DEFAULT_TRACKER_SHOWCASE,
  selectAutoProducts,
  mergeShowcaseProducts,
} from '@/lib/tracker-showcase';

function isMissingRelationError(err) {
  let curr = err;
  for (let i = 0; i < 4 && curr; i++) {
    if (curr.code === '42P01' || String(curr.message || '').includes('does not exist')) {
      return true;
    }
    curr = curr.cause;
  }
  return false;
}

function normalizeConfig(row) {
  if (!row) return { ...DEFAULT_TRACKER_SHOWCASE };
  return {
    id: row.id,
    isEnabled: row.isEnabled ?? true,
    mode: ['auto', 'manual', 'hybrid'].includes(row.mode) ? row.mode : 'hybrid',
    autoStrategy: ['smart_mix', 'best_sellers', 'most_ordered', 'latest', 'random_top'].includes(row.autoStrategy)
      ? row.autoStrategy
      : 'smart_mix',
    badgeText: row.badgeText || DEFAULT_TRACKER_SHOWCASE.badgeText,
    heading: row.heading || DEFAULT_TRACKER_SHOWCASE.heading,
    subheading: row.subheading ?? DEFAULT_TRACKER_SHOWCASE.subheading,
    ctaLabel: row.ctaLabel ?? DEFAULT_TRACKER_SHOWCASE.ctaLabel,
    ctaUrl: row.ctaUrl || DEFAULT_TRACKER_SHOWCASE.ctaUrl,
    categoryId: row.categoryId || null,
    maxItems: Math.max(2, Math.min(20, Number(row.maxItems || 8))),
    manualProductIds: Array.isArray(row.manualProductIds) ? row.manualProductIds : [],
    updatedAt: row.updatedAt || null,
  };
}

function serializeShowcaseProduct(p) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    price: p.price,
    discountPrice: p.discountPrice,
    images: p.images,
    ratingAvg: p.ratingAvg,
    reviewCount: p.reviewCount,
    stock: p.stock,
    isOutOfStock: p.isOutOfStock,
    isActive: p.isActive,
    isBestSeller: p.isBestSeller,
    unitsSold: p.unitsSold,
    totalSales: p.totalSales || 0,
    codAvailable: p.codAvailable,
    categoryId: p.categoryId,
    categoryName: p.categoryName,
    categorySlug: p.categorySlug,
    brand: p.brand || p.brandName || null,
    brandName: p.brandName || p.brand || null,
    createdAt: p.createdAt,
  };
}

export const trackerShowcaseService = {
  async getSettings() {
    try {
      const [row] = await db.select().from(trackerShowcaseSettings).limit(1);
      return { ...normalizeConfig(row), needsMigration: false };
    } catch (error) {
      if (isMissingRelationError(error)) {
        return { ...DEFAULT_TRACKER_SHOWCASE, needsMigration: true };
      }
      throw error;
    }
  },

  async updateSettings(data) {
    const payload = {
      isEnabled: Boolean(data.isEnabled),
      mode: data.mode,
      autoStrategy: data.autoStrategy,
      badgeText: data.badgeText,
      heading: data.heading,
      subheading: data.subheading || '',
      ctaLabel: data.ctaLabel || 'Explore Full Store',
      ctaUrl: data.ctaUrl || '/products',
      categoryId: data.categoryId || null,
      maxItems: Number(data.maxItems || 8),
      manualProductIds: Array.from(new Set((data.manualProductIds || []).filter(Boolean))),
      updatedAt: new Date(),
    };

    try {
      const [existing] = await db
        .select({ id: trackerShowcaseSettings.id })
        .from(trackerShowcaseSettings)
        .limit(1);

      let saved;
      if (existing) {
        [saved] = await db
          .update(trackerShowcaseSettings)
          .set(payload)
          .where(eq(trackerShowcaseSettings.id, existing.id))
          .returning();
      } else {
        [saved] = await db
          .insert(trackerShowcaseSettings)
          .values(payload)
          .returning();
      }

      try {
        revalidatePath('/track-order', 'layout');
      } catch {}

      return normalizeConfig(saved);
    } catch (error) {
      if (isMissingRelationError(error)) {
        const err = new Error('Tracking page table is not migrated yet. Please run database migration first.');
        err.status = 503;
        throw err;
      }
      throw error;
    }
  },

  async fetchManualProducts(manualProductIds = [], { includeUnavailable = false } = {}) {
    if (!Array.isArray(manualProductIds) || manualProductIds.length === 0) {
      return [];
    }

    const conditions = [inArray(products.id, manualProductIds)];
    if (!includeUnavailable) {
      conditions.push(
        eq(products.isActive, true),
        eq(products.isOutOfStock, false),
        gt(products.stock, 0)
      );
    }

    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        price: products.price,
        discountPrice: products.discountPrice,
        images: products.images,
        ratingAvg: products.ratingAvg,
        reviewCount: products.reviewCount,
        stock: products.stock,
        isOutOfStock: products.isOutOfStock,
        isActive: products.isActive,
        isBestSeller: products.isBestSeller,
        unitsSold: products.unitsSold,
        codAvailable: products.codAvailable,
        categoryId: products.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        brand: products.brand,
        brandName: brands.name,
        createdAt: products.createdAt,
      })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .leftJoin(brands, eq(products.brandId, brands.id))
      .where(and(...conditions));

    const byId = new Map(rows.map((r) => [r.id, serializeShowcaseProduct(r)]));
    return manualProductIds.map((id) => byId.get(id)).filter(Boolean);
  },

  async fetchAutoCandidates({ categoryId = null, poolLimit = 36 } = {}) {
    const conditions = [
      eq(products.isActive, true),
      eq(products.isOutOfStock, false),
      gt(products.stock, 0),
    ];

    if (categoryId) {
      try {
        const descendantIds = await categoryService.getDescendantCategoryIds(categoryId);
        if (descendantIds.length > 0) {
          conditions.push(inArray(products.categoryId, descendantIds));
        }
      } catch {
        conditions.push(eq(products.categoryId, categoryId));
      }
    }

    const validSalesSubquery = db
      .select({
        productId: orderItems.productId,
        totalSales: sql`COALESCE(SUM(${orderItems.quantity}), 0)::int`.as('total_sales'),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(
        and(
          ne(orders.status, 'cancelled'),
          ne(orders.paymentStatus, 'failed'),
          ne(orders.paymentStatus, 'refunded'),
          or(
            eq(orders.paymentStatus, 'paid'),
            inArray(orders.status, ['confirmed', 'packed', 'shipped', 'delivered'])
          )
        )
      )
      .groupBy(orderItems.productId)
      .as('valid_sales');

    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        price: products.price,
        discountPrice: products.discountPrice,
        images: products.images,
        ratingAvg: products.ratingAvg,
        reviewCount: products.reviewCount,
        stock: products.stock,
        isOutOfStock: products.isOutOfStock,
        isActive: products.isActive,
        isBestSeller: products.isBestSeller,
        unitsSold: products.unitsSold,
        totalSales: sql`COALESCE(${validSalesSubquery.totalSales}, 0)::int`.as('total_sales'),
        codAvailable: products.codAvailable,
        categoryId: products.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        brand: products.brand,
        brandName: brands.name,
        createdAt: products.createdAt,
      })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .leftJoin(brands, eq(products.brandId, brands.id))
      .leftJoin(validSalesSubquery, eq(products.id, validSalesSubquery.productId))
      .where(and(...conditions))
      .orderBy(
        desc(products.isBestSeller),
        desc(sql`GREATEST(${products.unitsSold}, COALESCE(${validSalesSubquery.totalSales}, 0))`),
        desc(products.createdAt)
      )
      .limit(poolLimit);

    return rows.map(serializeShowcaseProduct);
  },

  async getPublicShowcase() {
    const config = await this.getSettings();
    if (!config.isEnabled) {
      return { config, products: [] };
    }

    const [manualProducts, autoCandidates] = await Promise.all([
      config.mode === 'auto'
        ? Promise.resolve([])
        : this.fetchManualProducts(config.manualProductIds),
      config.mode === 'manual'
        ? Promise.resolve([])
        : this.fetchAutoCandidates({
            categoryId: config.categoryId,
            poolLimit: Math.max(config.maxItems * 4, 32),
          }),
    ]);

    const autoProducts = selectAutoProducts(
      autoCandidates,
      config.autoStrategy,
      config.maxItems
    );

    const combined = mergeShowcaseProducts({
      mode: config.mode,
      maxItems: config.maxItems,
      manualProducts,
      autoProducts,
    });

    return {
      config: {
        isEnabled: config.isEnabled,
        mode: config.mode,
        badgeText: config.badgeText,
        heading: config.heading,
        subheading: config.subheading,
        ctaLabel: config.ctaLabel,
        ctaUrl: config.ctaUrl,
      },
      products: combined,
    };
  },

  async getAdminShowcase() {
    const config = await this.getSettings();
    const [manualProducts, autoCandidates] = await Promise.all([
      this.fetchManualProducts(config.manualProductIds, { includeUnavailable: true }),
      this.fetchAutoCandidates({
        categoryId: config.categoryId,
        poolLimit: Math.max(config.maxItems * 4, 32),
      }),
    ]);

    const activeManual = manualProducts.filter(
      (p) => p.isActive && !p.isOutOfStock && p.stock > 0
    );
    const autoProducts = selectAutoProducts(
      autoCandidates,
      config.autoStrategy,
      config.maxItems
    );
    const previewProducts = config.isEnabled
      ? mergeShowcaseProducts({
          mode: config.mode,
          maxItems: config.maxItems,
          manualProducts: activeManual,
          autoProducts,
        })
      : [];

    return {
      config,
      manualProducts,
      autoProducts,
      previewProducts,
      needsMigration: config.needsMigration,
    };
  },
};

export default trackerShowcaseService;
