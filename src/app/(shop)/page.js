import { db } from '@/lib/db';
import { products } from '@/lib/db/schema';
import { desc, eq, and, gt } from 'drizzle-orm';
import { unstable_cache } from 'next/cache';
import { categoryService } from '@/services/category.service';
import { getBestSellerProducts } from '@/lib/best-sellers';
import { brandService } from '@/services/brand.service';
import { logServerError } from '@/lib/error-handler';
import CategoryQuickNav from '@/components/storefront/CategoryQuickNav';
import BannerCarousel from '@/components/storefront/BannerCarousel';
import ShopByBrand from '@/components/storefront/ShopByBrand';
import TrustBadges from '@/components/storefront/TrustBadges';
import NewArrivals from '@/components/storefront/NewArrivals';
import BestSellers from '@/components/storefront/BestSellers';
import FlashSale from '@/components/storefront/FlashSale';
import HappyCustomers from '@/components/storefront/HappyCustomers';

export const metadata = {
  title: "HodaHub — Official Online Store",
  description: 'Shop quality products delivered directly to your doorstep. Free shipping on eligible orders.',
};

export const revalidate = 60;

const getHomepageProducts = unstable_cache(
  async () => {
    const availableCondition = and(
      eq(products.isActive, true),
      eq(products.showOnHome, true),
      eq(products.isOutOfStock, false),
      gt(products.stock, 0)
    );

    const [newArrivals, bestSellers] = await Promise.all([
      db
        .select({
          id: products.id,
          name: products.name,
          slug: products.slug,
          description: products.description,
          price: products.price,
          discountPrice: products.discountPrice,
          images: products.images,
          ratingAvg: products.ratingAvg,
          reviewCount: products.reviewCount,
          stock: products.stock,
          isOutOfStock: products.isOutOfStock,
          codAvailable: products.codAvailable,
          createdAt: products.createdAt,
        })
        .from(products)
        .where(availableCondition)
        .orderBy(desc(products.createdAt), desc(products.id))
        .limit(10),
      getBestSellerProducts(10),
    ]);
    return { newArrivals, bestSellers };
  },
  ['homepage-products'],
  { revalidate: 60 }
);

async function getHomepageData() {
  try {
    const [tree, { newArrivals, bestSellers }, brandRes] = await Promise.all([
      categoryService.getPublicTree(),
      getHomepageProducts(),
      brandService.getBrands({ homeOnly: true }).catch(() => ({ brands: [] })),
    ]);

    return {
      categories: tree.allCategories.slice(0, 12).map(({ id, name, slug, imageUrl }) => ({ id, name, slug, imageUrl })),
      newArrivals,
      bestSellers,
      brands: brandRes?.brands || [],
    };
  } catch (error) {
    logServerError('Homepage (Server Component)', error);
    return { categories: [], newArrivals: [], bestSellers: [], brands: [] };
  }
}

export default async function HomePage() {
  const { categories: cats, newArrivals, bestSellers, brands } = await getHomepageData();

  return (
    <>
      <CategoryQuickNav categories={cats} />
      <BannerCarousel />
      <NewArrivals products={newArrivals} />
      <BestSellers products={bestSellers} />
      <ShopByBrand brands={brands} />
      <HappyCustomers />
      <FlashSale />
      <div className="border-t border-warm-200 mt-8">
        <TrustBadges />
      </div>
    </>
  );
}
