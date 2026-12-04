import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import { addressSchema, couponSchema } from '../src/lib/validations.js';

const baseAddress = { fullName: 'Test Customer', line1: '1 Main Road', city: 'Delhi', state: 'Delhi', pincode: '110001' };
test('new addresses require a non-empty recipient name', () => {
  assert.equal(addressSchema.safeParse(baseAddress).success, true);
  assert.equal(addressSchema.safeParse({ ...baseAddress, fullName: '  ' }).success, false);
  assert.equal(addressSchema.safeParse({ ...baseAddress, fullName: undefined }).success, false);
});

test('coupon limits are optional positive integers', () => {
  const base = { code: 'TEST', type: 'flat', value: 10 };
  assert.equal(couponSchema.safeParse({ ...base, usageLimit: 2, perCustomerLimit: 1 }).success, true);
  assert.equal(couponSchema.safeParse({ ...base, usageLimit: null, perCustomerLimit: null }).success, true);
  assert.equal(couponSchema.safeParse({ ...base, usageLimit: 0 }).success, false);
  assert.equal(couponSchema.safeParse({ ...base, perCustomerLimit: 1.5 }).success, false);
});

const mocks = {
  '@/lib/route-handler': `export const routeHandler = ({handler}) => (request, context) => handler({request, params: context.params}); export const ApiResponse = { success: body => Response.json(body), error: (message, status) => Response.json({error:message},{status}) };`,
  '@/services/review.service': `export const reviewService = { updateReview: async (id, body) => { globalThis.__reviewUpdate = {id, body}; return body; } };`,
};
const compiled = await build({ entryPoints: ['src/app/api/admin/reviews/[id]/route.js'], bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', alias: { '@': path.resolve('src') }, plugins: [{ name: 'review-fixtures', setup(builder) { builder.onResolve({ filter: /^@\/(lib\/route-handler|services\/review\.service)$/ }, ({path: name}) => ({path: name, namespace:'fixture'})); builder.onLoad({filter:/.*/,namespace:'fixture'}, ({path: name}) => ({contents:mocks[name],loader:'js'})); } }] });
const loaded = { exports: {} };
new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(createRequire(import.meta.url), loaded, loaded.exports);
test('admin can edit an existing review with the refined schema', async () => {
  const body = {productId:'00000000-0000-4000-8000-000000000001',userName:'Customer',rating:4,comment:'Updated',mediaUrls:[],isHidden:false};
  const response = await loaded.exports.PUT(new Request('http://localhost/', {method:'PUT',body:JSON.stringify(body)}), {params:{id:'review-1'}});
  assert.equal(response.status, 200);
  assert.equal(globalThis.__reviewUpdate.body.comment, 'Updated');
  assert.equal(globalThis.__reviewUpdate.body.isHidden, false);
  delete globalThis.__reviewUpdate;
});

const awbMocks = {
  'next/server': 'export const NextResponse = {json: (body, init) => Response.json(body, init)};',
  'drizzle-orm': 'export const eq = (...args) => args;',
  '@/lib/db/schema': 'export const orders = {id:"id"}; export const orderStatusHistory = {};',
  '@/lib/auth': 'export const requireAdmin = async () => ({id:"admin"});',
  '@/lib/db': `export const db = {
    update() { throw new Error('Update must use the transaction'); },
    transaction: async (fn) => fn({
      select: () => ({from() {return this}, where() {return this}, for: async () => [globalThis.__awbOrder]}),
      update: () => ({set(patch) {globalThis.__awbPatch = patch; return this}, where() {return this}, returning: async () => [{...globalThis.__awbOrder, ...globalThis.__awbPatch}]}),
      insert: () => ({values: async (row) => {globalThis.__awbHistory = row}}),
    })
  };`,
};
const awbBundle = await build({ entryPoints: ['src/app/api/admin/orders/[id]/manual-awb/route.js'], bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: 'awb-fixtures', setup(builder) { builder.onResolve({filter:/^(next\/server|drizzle-orm|@\/lib\/(db(?:\/schema)?|auth))$/}, ({path:name}) => ({path:name,namespace:'fixture'})); builder.onLoad({filter:/.*/,namespace:'fixture'}, ({path:name}) => ({contents:awbMocks[name],loader:'js'})); } }] });
const awbModule = { exports: {} };
new Function('require', 'module', 'exports', awbBundle.outputFiles[0].text)(createRequire(import.meta.url), awbModule, awbModule.exports);
const awbRequest = (awbNumber) => new Request('http://localhost/', {method:'POST',body:JSON.stringify({awbNumber})});
test('manual Delhivery AWB preserves the confirmed order status', async () => {
  globalThis.__awbOrder = {id:'order-1',status:'confirmed',paymentMethod:'razorpay',paymentStatus:'paid',awbNumber:null};
  const response = await awbModule.exports.POST(awbRequest('12345678'), {params:Promise.resolve({id:'order-1'})});
  assert.equal(response.status, 200);
  assert.equal(globalThis.__awbPatch.status, undefined);
  assert.equal(globalThis.__awbPatch.awbNumber, '12345678');
  assert.equal(globalThis.__awbHistory.status, 'confirmed');
});
test('manual AWB does not ship an unpaid online order', async () => {
  globalThis.__awbOrder = {id:'order-1',status:'confirmed',paymentMethod:'razorpay',paymentStatus:'pending',awbNumber:null};
  assert.equal((await awbModule.exports.POST(awbRequest('12345678'), {params:Promise.resolve({id:'order-1'})})).status, 409);
});
test('saving an AWB does not change a packed order status', async () => {
  globalThis.__awbOrder = {id:'order-1',status:'packed',paymentMethod:'cod',paymentStatus:'pending',awbNumber:null};
  const response = await awbModule.exports.POST(awbRequest('12345678'), {params:Promise.resolve({id:'order-1'})});
  assert.equal(response.status, 200);
  assert.equal(globalThis.__awbPatch.status, undefined);
  assert.equal(globalThis.__awbHistory.status, 'packed');
});

const manualMocks = {
  ...awbMocks,
  '@/lib/db/schema': 'export const orders={id:"id"};export const orderStatusHistory={};export const shipmentTrackingEvents={};',
};
const manualBundle = await build({entryPoints:['src/app/api/admin/orders/[id]/manual-tracking/route.js'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'manual-tracking-fixtures',setup(builder){builder.onResolve({filter:/^(next\/server|drizzle-orm|@\/lib\/(db(?:\/schema)?|auth))$/},({path:name})=>({path:name,namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},({path:name})=>({contents:manualMocks[name],loader:'js'}));}}]});
const manualModule={exports:{}};
new Function('require','module','exports',manualBundle.outputFiles[0].text)(createRequire(import.meta.url),manualModule,manualModule.exports);
test('other couriers advance manually and reject backwards updates',async()=>{
  globalThis.__awbOrder={id:'order-1',status:'confirmed',paymentMethod:'cod',paymentStatus:'pending',awbNumber:'12345678',courierProvider:'Blue Dart',courierStatus:'Manifested'};
  const request=(status)=>new Request('http://localhost/',{method:'POST',body:JSON.stringify({status})});
  const context={params:Promise.resolve({id:'order-1'})};
  assert.equal((await manualModule.exports.POST(request('Out for delivery'),context)).status,200);
  assert.equal(globalThis.__awbPatch.status,'shipped');
  assert.equal(globalThis.__awbPatch.courierStatus,'Out for delivery');
  globalThis.__awbOrder={...globalThis.__awbOrder,status:'shipped',courierStatus:'Out for delivery'};
  assert.equal((await manualModule.exports.POST(request('In transit'),context)).status,409);
  globalThis.__awbOrder.courierProvider='delhivery';
  assert.equal((await manualModule.exports.POST(request('Delivered'),context)).status,409);
});

const statusMocks = {
  ...awbMocks,
  '@/lib/db/schema': 'export const orders = {id:"id"}; export const orderStatusHistory = {}; export const users = {};',
  '@/lib/email': 'export const sendOrderStatusEmail = async () => ({success:true});',
  '@/lib/order-lifecycle': 'export const cancelOrderAtomic = async () => null;',
  '@/lib/zod-utils': 'export const formatZodErrorResponse = () => ({error:"invalid"});',
};
const statusBundle = await build({ entryPoints: ['src/app/api/admin/orders/[id]/action/route.js'], bundle: true, write: false, platform: 'node', format: 'cjs', packages:'external', alias:{'@':path.resolve('src')}, plugins: [{ name: 'status-fixtures', setup(builder) { builder.onResolve({filter:/^(next\/server|drizzle-orm|@\/lib\/(db(?:\/schema)?|auth|email|order-lifecycle|zod-utils))$/}, ({path:name}) => ({path:name,namespace:'fixture'})); builder.onLoad({filter:/.*/,namespace:'fixture'}, ({path:name}) => ({contents:statusMocks[name],loader:'js'})); } }] });
const statusModule = {exports:{}};
new Function('require', 'module', 'exports', statusBundle.outputFiles[0].text)(createRequire(import.meta.url), statusModule, statusModule.exports);
test('a confirmed order can move to packed without package dimensions', async () => {
  globalThis.__awbOrder = {id:'order-1',status:'confirmed',paymentMethod:'cod',paymentStatus:'pending',userId:null,guestEmail:null};
  const request = new Request('http://localhost/', {method:'POST',body:JSON.stringify({action:'update_status',status:'packed'})});
  const response = await statusModule.exports.POST(request, {params:Promise.resolve({id:'order-1'})});
  assert.equal(response.status, 200);
  assert.equal(globalThis.__awbPatch.status, 'packed');
});
test('shipping a confirmed order requires an AWB and an explicit status update', async () => {
  const request = () => new Request('http://localhost/', {method:'POST',body:JSON.stringify({action:'update_status',status:'shipped'})});
  const params = {params:Promise.resolve({id:'order-1'})};
  globalThis.__awbOrder = {id:'order-1',status:'confirmed',paymentMethod:'cod',paymentStatus:'pending',userId:null,guestEmail:null,awbNumber:null};
  assert.equal((await statusModule.exports.POST(request(), params)).status, 409);
  globalThis.__awbOrder.awbNumber = '12345678';
  assert.equal((await statusModule.exports.POST(request(), params)).status, 200);
  assert.equal(globalThis.__awbPatch.status, 'shipped');
});

const trackingMocks = {
  'next/server': 'export const NextResponse = {json: (body, init) => Response.json(body, init)};',
  'drizzle-orm': 'export const eq=(...args)=>args; export const asc=(x)=>x;',
  '@/lib/db/schema': 'export const orders={id:"id"}; export const shipmentTrackingEvents={orderId:"orderId",eventTimestamp:"eventTimestamp"};',
  '@/lib/auth': 'export const getAuthUser = async () => null;',
  '@/lib/order-access': 'export const canAccessOrder = (user, order, code) => code === order.accessCode;',
  '@/lib/delhivery': 'export const trackDelhiveryShipment = async (awb) => {globalThis.__trackedAwb=awb; return {status:"In Transit",events:[]};};',
  '@/lib/sync-courier-order': 'export const syncCourierOrder=async (order)=>order.status;',
  '@/lib/db': `export const db={select:()=>({from(table){this.table=table;return this},where(){return this},limit:async()=>[globalThis.__trackingOrder],orderBy:async()=>[]}), update:()=>({set(){return this},where:async()=>{}})};`,
};
const trackingBundle = await build({entryPoints:['src/app/api/orders/[id]/tracking/route.js'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'tracking-fixtures',setup(builder){builder.onResolve({filter:/^(next\/server|drizzle-orm|@\/lib\/(db(?:\/schema)?|auth|order-access|delhivery|sync-courier-order))$/},({path:name})=>({path:name,namespace:'fixture'}));builder.onLoad({filter:/.*/,namespace:'fixture'},({path:name})=>({contents:trackingMocks[name],loader:'js'}));}}]});
const trackingModule={exports:{}};
new Function('require','module','exports',trackingBundle.outputFiles[0].text)(createRequire(import.meta.url),trackingModule,trackingModule.exports);
test('guest tracking requires the private code and uses the recorded Delhivery AWB', async () => {
  globalThis.__trackingOrder={id:'order-1',accessCode:'private-code',awbNumber:'12345678',courierStatus:null};
  globalThis.__trackedAwb=null;
  const params={params:Promise.resolve({id:'order-1'})};
  assert.equal((await trackingModule.exports.GET(new Request('http://localhost/?accessCode=wrong'),params)).status,404);
  assert.equal(globalThis.__trackedAwb,null);
  const response=await trackingModule.exports.GET(new Request('http://localhost/?accessCode=private-code'),params);
  assert.equal(response.status,200);
  assert.equal(globalThis.__trackedAwb,'12345678');
  assert.equal((await response.json()).courierStatus,'In Transit');
});
