import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import { buildTrackingWhatsAppMessage, normalizeTrackingStage } from '../src/lib/tracking-whatsapp.js';
import { mergeShowcaseProducts, selectAutoProducts } from '../src/lib/tracker-showcase.js';
import { manualAdminOrderSchema, trackerShowcaseSchema } from '../src/lib/validations.js';

test('WhatsApp tracking templates tailor copy to live shipment stage and COD due', () => {
  const baseOrder = {
    id: '11111111-2222-4333-8444-555555555555',
    guestName: 'Amit Verma',
    status: 'shipped',
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    totalAmount: '1499.00',
    codAdvanceAmount: '99.00',
    codAdvancePaidAt: new Date().toISOString(),
    courierProvider: 'Delhivery',
    awbNumber: '64872710000092',
  };
  const trackingUrl = 'https://hodahub.in/track-order/11111111?accessCode=abc';
  const items = [{ productName: 'Omega Seamaster Watch', quantity: 1 }];

  // Out for Delivery
  const ofd = buildTrackingWhatsAppMessage({
    order: baseOrder,
    items,
    trackingUrl,
    trackingInfo: { courierStatus: 'Out for delivery', expectedDeliveryDate: '2026-12-12T10:00:00Z' },
  });
  assert.equal(ofd.stage, 'out_for_delivery');
  assert.match(ofd.message, /Out for Delivery/);
  assert.match(ofd.message, /64872710000092/);
  assert.match(ofd.message, /1,400\.00/);
  assert.match(ofd.message, /https:\/\/hodahub\.in\/track-order/);

  // Shipped / In Transit
  const inTransit = buildTrackingWhatsAppMessage({
    order: baseOrder,
    items,
    trackingUrl,
    trackingInfo: { courierStatus: 'In Transit' },
  });
  assert.equal(inTransit.stage, 'shipped');
  assert.match(inTransit.message, /Order Shipped & In Transit/);

  // Delivered
  const delivered = buildTrackingWhatsAppMessage({
    order: { ...baseOrder, status: 'delivered', paymentStatus: 'paid' },
    items,
    trackingUrl,
    trackingInfo: { courierStatus: 'Delivered' },
  });
  assert.equal(delivered.stage, 'delivered');
  assert.match(delivered.message, /Order Delivered/);
  assert.match(delivered.message, /Paid/);

  // Return-to-Origin scan must never produce a Delivered template
  assert.equal(
    normalizeTrackingStage({
      orderStatus: 'shipped',
      courierStatus: 'Delivered',
      statusType: 'RT',
    }),
    'exception'
  );
});

test('Tracker showcase algorithm selects, ranks, and merges manual + automatic watches without duplicates', () => {
  const candidates = [
    { id: 'w1', name: 'Omega Best', isBestSeller: true, unitsSold: 20, totalSales: 25, price: 2000, discountPrice: 1500, ratingAvg: '4.9', createdAt: '2026-10-01' },
    { id: 'w2', name: 'Rolex Latest', isBestSeller: false, unitsSold: 2, totalSales: 2, price: 3000, discountPrice: null, ratingAvg: '4.5', createdAt: '2026-12-08' },
    { id: 'w3', name: 'Rado Popular', isBestSeller: false, unitsSold: 40, totalSales: 40, price: 2500, discountPrice: 2000, ratingAvg: '4.8', createdAt: '2026-11-01' },
    { id: 'w4', name: 'Casio Casual', isBestSeller: false, unitsSold: 5, totalSales: 5, price: 1000, discountPrice: null, ratingAvg: '4.0', createdAt: '2026-11-15' },
  ];

  const latest = selectAutoProducts(candidates, 'latest', 2);
  assert.equal(latest[0].id, 'w2');

  const mostOrdered = selectAutoProducts(candidates, 'most_ordered', 2);
  assert.equal(mostOrdered[0].id, 'w3');
  assert.equal(mostOrdered[1].id, 'w1');

  const bestSellers = selectAutoProducts(candidates, 'best_sellers', 2);
  assert.equal(bestSellers[0].id, 'w1');

  // Hybrid prioritizes manual list first and deduplicates overlapping auto picks
  const hybrid = mergeShowcaseProducts({
    mode: 'hybrid',
    maxItems: 3,
    manualProducts: [candidates[3], candidates[0]],
    autoProducts: [candidates[0], candidates[2], candidates[1]],
  });
  assert.deepEqual(
    hybrid.map((p) => p.id),
    ['w4', 'w1', 'w3']
  );

  // Manual ignores auto
  const manualOnly = mergeShowcaseProducts({
    mode: 'manual',
    maxItems: 5,
    manualProducts: [candidates[3]],
    autoProducts: candidates,
  });
  assert.deepEqual(
    manualOnly.map((p) => p.id),
    ['w4']
  );
});

test('Manual WhatsApp order & tracker showcase schemas validate required rules cleanly', () => {
  const validOrder = {
    orderSource: 'whatsapp',
    customerName: 'Suresh Raina',
    customerPhone: '9876543210',
    customerEmail: '',
    shippingAddress: {
      line1: '21 Park Street',
      city: 'Delhi',
      state: 'Delhi',
      pincode: '110001',
    },
    items: [
      { productId: null, productName: 'Custom Chrono Watch', quantity: 1, priceAtPurchase: 1999 },
    ],
    paymentType: 'cod',
    codAdvanceAmount: 99,
    initialStatus: 'shipped',
    awbNumber: '64872710000092',
    deductStock: true,
  };
  assert.equal(manualAdminOrderSchema.safeParse(validOrder).success, true);

  // Initial status shipped without AWB must fail
  assert.equal(
    manualAdminOrderSchema.safeParse({ ...validOrder, awbNumber: '' }).success,
    false
  );

  // Showcase URL check rejects unsafe schemes
  assert.equal(
    trackerShowcaseSchema.safeParse({
      isEnabled: true,
      mode: 'hybrid',
      autoStrategy: 'smart_mix',
      badgeText: 'VIP DROP',
      heading: 'Shop Watches',
      ctaUrl: 'javascript:alert(1)',
    }).success,
    false
  );
  assert.equal(
    trackerShowcaseSchema.safeParse({
      isEnabled: true,
      mode: 'hybrid',
      autoStrategy: 'smart_mix',
      badgeText: 'VIP DROP',
      heading: 'Shop Watches',
      ctaUrl: '/products?sort=best-sellers',
    }).success,
    true
  );
});

const awbMocks = {
  'next/server': 'export const NextResponse={json:(body,init)=>Response.json(body,init)};',
  'drizzle-orm': 'export const eq=(...args)=>args;export const asc=(x)=>x;',
  '@/lib/db/schema':
    'export const orders={id:"id",status:"status",awbNumber:"awbNumber",courierStatus:"courierStatus",courierProvider:"courierProvider",paymentMethod:"paymentMethod",paymentStatus:"paymentStatus",deliveredAt:"deliveredAt"};export const shipmentTrackingEvents={status:"status",location:"location",eventTimestamp:"eventTimestamp",orderId:"orderId"};',
  '@/lib/db':
    'export const db={select:()=>({from(){return this},where(){return this},limit:async()=>globalThis.__awbDbOrder?[globalThis.__awbDbOrder]:[],orderBy:async()=>globalThis.__awbManualEvents||[]})};',
  '@/lib/delhivery':
    'export const trackDelhiveryShipment=async(awb)=>{globalThis.__awbTracked=awb;return globalThis.__delhiveryMock||{status:"In Transit",statusType:"UD",statusInstructions:"Package in transit",expectedDeliveryDate:"2026-12-15",events:[{status:"In Transit",location:"Delhi Hub",remark:"internal note",eventTimestamp:"2026-12-10T10:00:00Z"}]};};',
  '@/lib/rateLimit': 'export const checkRateLimit=async()=>({success:true});export const getClientIP=()=>"test-ip";',
  '@/lib/sync-courier-order': 'export const syncCourierOrder=async(order)=>order.status;',
};

const awbCompiled = await build({
  entryPoints: ['src/app/api/tracking/awb/route.js'],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  alias: { '@': path.resolve('src') },
  plugins: [
    {
      name: 'awb-tracking-fixtures',
      setup(b) {
        b.onResolve(
          { filter: /^(next\/server|drizzle-orm|@\/lib\/(db(?:\/schema)?|delhivery|rateLimit|sync-courier-order))$/ },
          ({ path: name }) => ({ path: name, namespace: 'fixture' })
        );
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path: name }) => ({
          contents: awbMocks[name],
          loader: 'js',
        }));
      },
    },
  ],
});

const awbLoaded = { exports: {} };
new Function('require', 'module', 'exports', awbCompiled.outputFiles[0].text)(
  createRequire(import.meta.url),
  awbLoaded,
  awbLoaded.exports
);

test('Public AWB lookup tracks direct Delhivery AWBs (even outside DB) and strips PII/remarks', async () => {
  // 1. Invalid short input rejected
  const bad = await awbLoaded.exports.GET(new Request('http://localhost/api/tracking/awb?awb=12'));
  assert.equal(bad.status, 400);

  // 2. Direct Delhivery AWB not present in HodaHub DB still tracks live
  globalThis.__awbDbOrder = null;
  globalThis.__delhiveryMock = null;
  globalThis.__awbTracked = null;
  const directRes = await awbLoaded.exports.GET(
    new Request('http://localhost/api/tracking/awb?awb=64872710000092')
  );
  assert.equal(directRes.status, 200);
  const directData = await directRes.json();
  assert.equal(globalThis.__awbTracked, '64872710000092');
  assert.equal(directData.courierProvider, 'Delhivery');
  assert.equal(directData.courierStatus, 'In Transit');
  assert.equal(directData.events[0].remark, undefined);
  assert.equal(directData.guestEmail, undefined);
  assert.equal(directData.shippingAddress, undefined);

  // 3. Not found in DB and not found in Delhivery returns 404 cleanly
  globalThis.__delhiveryMock = { status: null, events: [], unavailable: true, notFound: true };
  const missingRes = await awbLoaded.exports.GET(
    new Request('http://localhost/api/tracking/awb?awb=999999999999')
  );
  assert.equal(missingRes.status, 404);

  // 4. Manual non-Delhivery order in DB uses local timeline without hitting Delhivery
  globalThis.__awbDbOrder = {
    id: 'ord-1',
    status: 'shipped',
    awbNumber: 'BD123456',
    courierProvider: 'Blue Dart',
    courierStatus: 'Out for delivery',
  };
  globalThis.__awbManualEvents = [{ status: 'Out for delivery', location: 'Mumbai', eventTimestamp: '2026-12-10T08:00:00Z' }];
  globalThis.__awbTracked = null;
  const manualRes = await awbLoaded.exports.GET(
    new Request('http://localhost/api/tracking/awb?awb=BD123456')
  );
  assert.equal(manualRes.status, 200);
  const manualData = await manualRes.json();
  assert.equal(globalThis.__awbTracked, null);
  assert.equal(manualData.manual, true);
  assert.equal(manualData.courierProvider, 'Blue Dart');
});
