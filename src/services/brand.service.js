import { db } from '@/lib/db';
import { brands } from '@/lib/db/schema';
import { sql } from 'drizzle-orm';
import { categoryService } from './category.service';
import { AppError } from '@/lib/errors';
import { buildBrandCatalog } from '@/lib/brand-order';
import { cacheCatalogRead } from '@/lib/catalog-cache';

const registeredBrands = cacheCatalogRead(() => db.select({
  id: brands.id,
  name: brands.name,
  slug: brands.slug,
  logoUrl: brands.logoUrl,
  sortOrder: brands.sortOrder,
}).from(brands));

// Keep raw labels separate for legacy aliases. Rank before grouping so the best
// available cover still wins when a brand spans several labels or categories.
async function loadCatalog(homeOnly) {
  const [{ rows }, registered] = await Promise.all([
    db.execute(sql`
      WITH ranked AS (
        SELECT brand_id, brand, category_id, NULLIF(images[1], '') AS image,
          row_number() OVER (
            ORDER BY is_best_seller DESC, units_sold DESC, rating_avg DESC, created_at DESC, id DESC
          ) AS position
        FROM products
        WHERE is_active AND NOT is_out_of_stock AND stock > 0
          AND (brand_id IS NOT NULL OR NULLIF(btrim(brand), '') IS NOT NULL)
          ${homeOnly ? sql`AND show_on_home` : sql.empty()}
      )
      SELECT brand_id AS "brandRelId", brand AS "brandText", category_id AS "categoryId",
        count(*)::int AS "productCount",
        (array_agg(image ORDER BY position) FILTER (WHERE image IS NOT NULL))[1] AS image
      FROM ranked
      GROUP BY brand_id, brand, category_id
      ORDER BY min(position) FILTER (WHERE image IS NOT NULL), min(position)
    `),
    registeredBrands(),
  ]);
  const brandsList = buildBrandCatalog(rows, registered);
  const slugToBrandMap = new Map(brandsList.map((brand) => [brand.slug, brand]));
  return { rows, registered, brandsList, slugToBrandMap };
}

const fullCatalog = cacheCatalogRead(() => loadCatalog(false));
const homeCatalog = cacheCatalogRead(() => loadCatalog(true));

export const brandService = {
  getRegisteredBrands: registeredBrands,
  /**
   * Escape regex helper
   */
  escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  },

  /**
   * GET paginated and filtered brands list
   */
  async getBrands({ q = '', page, limit, category, homeOnly = false } = {}) {
    const catalog = await (homeOnly && !category ? homeCatalog() : fullCatalog());
    let filtered = catalog.brandsList;
    if (category) {
      const { allCategories } = await categoryService.getPublicTree();
      const cat = allCategories.find((entry) => entry.slug === category || entry.id === category);
      if (!cat) {
        return { brands: [], pagination: { page: 1, limit: 0, total: 0, totalPages: 1 } };
      }
      const ids = new Set(await categoryService.getDescendantCategoryIds(cat.id));
      filtered = buildBrandCatalog(catalog.rows.filter((row) => ids.has(row.categoryId)), catalog.registered);
    }

    if (q && q.trim()) {
      const sanitized = q.trim().slice(0, 100);
      const re = new RegExp(this.escapeRegex(sanitized), 'i');
      filtered = filtered.filter((b) => re.test(b.name));
    }

    // If neither page nor limit is explicitly specified, return all items
    if (category || (page === undefined && limit === undefined)) {
      return {
        brands: [...filtered],
        pagination: {
          page: 1,
          limit: filtered.length,
          total: filtered.length,
          totalPages: 1,
        },
      };
    }

    const parsedPage = Number.isSafeInteger(Number(page)) && Number(page) > 0 ? Number(page) : 1;
    const parsedLimit = Number.isSafeInteger(Number(limit)) && Number(limit) > 0 ? Math.min(48, Number(limit)) : 24;
    const total = filtered.length;
    const totalPages = Math.ceil(total / parsedLimit) || 1;

    const offset = (parsedPage - 1) * parsedLimit;
    const paginatedBrands = filtered.slice(offset, offset + parsedLimit);

    return {
      brands: paginatedBrands,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages,
      },
    };
  },

  /**
   * GET single brand detail by slug
   */
  async getBrandBySlug(slug) {
    if (!slug) throw AppError.badRequest('Slug is required');
    const { slugToBrandMap } = await fullCatalog();
    const brand = slugToBrandMap.get(slug);
    if (!brand) {
      throw AppError.notFound('Brand not found');
    }
    return brand;
  },

  /**
   * GET brand categories hierarchy with descendant rollup and image fallback
   */
  async getBrandCategoryHierarchy({ slug, categorySlug = null }) {
    if (!slug) throw AppError.badRequest('Slug is required');
    const [catalog, tree, allRelations] = await Promise.all([
      fullCatalog(),
      categoryService.getPublicTree(),
      categoryService.getCategoryRelations(),
    ]);
    const brand = catalog.slugToBrandMap.get(slug);
    if (!brand) throw AppError.notFound('Brand not found');
    const cleanCategorySlug = typeof categorySlug === 'string' ? categorySlug.trim().slice(0, 100) : null;
    const brandIds = new Set(catalog.registered.filter((entry) => entry.name === brand.name).map((entry) => entry.id));
    const brandProducts = catalog.rows.filter((row) =>
      brandIds.has(row.brandRelId) || brand.aliases.includes(row.brandText?.trim())
    );
    const { allCategories, rootCategories } = tree;

    // Precalculate descendant set for all categories
    // and count matching brand products (each product counted once per category)
    const categoryDataMap = new Map();
    for (const cat of allCategories) {
      const descendantIds = new Set(await categoryService.getDescendantCategoryIds(cat.id));
      const matching = brandProducts.filter((p) => descendantIds.has(p.categoryId));
      const count = matching.reduce((total, row) => total + row.productCount, 0);
      const firstImage = matching.find((row) => row.image)?.image;

      categoryDataMap.set(cat.id, {
        id: cat.id,
        _id: cat.id,
        name: cat.name,
        slug: cat.slug,
        imageUrl: cat.imageUrl || firstImage || null,
        productCount: count,
      });
    }

    // Determine how many root categories have active products for this brand
    const activeRoots = rootCategories
      .map((r) => categoryDataMap.get(r.id))
      .filter((c) => c && c.productCount > 0);

    const isSingleCategory = activeRoots.length === 1;

    let selectedCategory = null;
    let categoriesList = [];
    let breadcrumbs = [];

    if (!cleanCategorySlug) {
      // Landing page: candidate categories are the root categories with active products
      categoriesList = activeRoots.sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name));
      breadcrumbs = [
        { label: 'Brands', href: '/brands' },
        { label: brand.name },
      ];
    } else {
      // Category level: find category by exact slug (or uuid if slug matches id)
      const foundCat = allCategories.find((c) => c.slug === cleanCategorySlug || c.id === cleanCategorySlug);

      if (foundCat && categoryDataMap.get(foundCat.id)?.productCount > 0) {
        selectedCategory = categoryDataMap.get(foundCat.id);

        // Child categories containing this brand's products
        const childRelations = allRelations.filter((r) => r.parentId === foundCat.id);
        const childCategoryIds = childRelations.map((r) => r.categoryId);
        categoriesList = childCategoryIds
          .map((cid) => categoryDataMap.get(cid))
          .filter((c) => c && c.productCount > 0)
          .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name));

        // Breadcrumbs for selected category
        const { getPrimaryBreadcrumbs } = await import('@/lib/category-tree');
        const rawPath = getPrimaryBreadcrumbs(foundCat.id, allCategories, allRelations);
        breadcrumbs = [
          { label: 'Brands', href: '/brands' },
          { label: brand.name, href: `/brands/${brand.slug}` },
          ...rawPath.slice(0, -1).map((c) => ({
            label: c.name,
            href: `/brands/${brand.slug}?category=${c.slug}`,
          })),
          { label: selectedCategory.name },
        ];
      } else {
        selectedCategory = null;
        categoriesList = [];
        breadcrumbs = [
          { label: 'Brands', href: '/brands' },
          { label: brand.name, href: `/brands/${brand.slug}` },
        ];
      }
    }

    return {
      brand,
      categories: categoriesList,
      selectedCategory,
      breadcrumbs,
      isSingleCategory,
    };
  },

  /**
   * Invalidate brand cache
   */
  invalidateCache() {
    registeredBrands.clear();
    fullCatalog.clear();
    homeCatalog.clear();
  },
};

export default brandService;
