import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';
import { createTrackingToken, canAccessTrackingLink } from '../src/lib/tracking-access.js';
import { canAccessOrder } from '../src/lib/order-access.js';

const orderId = '00000000-0000-4000-8000-000000000001';
const secret = 'a'.repeat(48);
const token = createTrackingToken(secret, orderId);

test('tracking tokens are order-specific and do not grant full order access', () => {
  assert.equal(canAccessTrackingLink(secret, orderId, token), true);
  assert.equal(canAccessTrackingLink(secret, '00000000-0000-4000-8000-000000000002', token), false);
  assert.equal(canAccessTrackingLink(secret, orderId, secret), false);
  assert.equal(canAccessTrackingLink(secret, orderId, 'z'.repeat(64)), false);
  assert.equal(canAccessOrder(null, {userId:'registered-user',accessCode:secret}, token), false);
  assert.equal(canAccessOrder(null, {userId:null,accessCode:secret}, token), false);
  assert.equal(canAccessOrder(null, {userId:null,accessCode:secret}, secret), true);
});


const mocks = {
  'next/server': 'export const NextResponse={json:(body,init)=>Response.json(body,init)};',
  'drizzle-orm': 'export const eq=(...args)=>args;export const asc=(x)=>x;',
  '@/lib/db/schema': 'export const orders={id:"id",accessCode:"accessCode",status:"status",awbNumber:"awbNumber",courierStatus:"courierStatus"};export const shipmentTrackingEvents={status:"status",eventTimestamp:"time",orderId:"orderId"};',
  '@/lib/db': 'export const db={select:()=>({from(){return this},where(){return this},limit:async()=>[globalThis.__sharedTrackingOrder],orderBy:async()=>[]})};',
  '@/lib/delhivery': 'export const trackDelhiveryShipment=async (awb)=>{globalThis.__sharedTrackedAwb=awb;return {status:"In Transit",events:[{status:"Moving",location:"Delhi",eventTimestamp:"2026-01-01T00:00:00Z",remark:"private remark"}]}};',
  '@/lib/rateLimit': 'export const checkRateLimit=async()=>({success:true});export const getClientIP=()=>"fixture";',
  '@/lib/sync-courier-order': 'export const syncCourierOrder=async (order)=>order.status;',
};
const compiled=await build({entryPoints:['src/app/api/tracking/[id]/route.js'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',alias:{'@':path.resolve('src')},plugins:[{name:'shared-tracking-fixtures',setup(b){b.onResolve({filter:/^(next\/server|drizzle-orm|@\/lib\/(db(?:\/schema)?|delhivery|rateLimit|sync-courier-order))$/},({path:name})=>({path:name,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},({path:name})=>({contents:mocks[name],loader:'js'}));}}]});
const loaded={exports:{}};
new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),loaded,loaded.exports);
const request=(code)=>new Request(`http://localhost/api/tracking/${orderId}?accessCode=${code}`);
test('other couriers use manual status without calling Delhivery', async () => {
  globalThis.__sharedTrackingOrder={id:orderId,accessCode:secret,status:'shipped',awbNumber:'12345678',courierProvider:'Blue Dart'};
  globalThis.__sharedTrackedAwb=null;
  const result=await loaded.exports.GET(request(token),{params:Promise.resolve({id:orderId})});
  const data=await result.json();
  assert.equal(result.status,200);
  assert.equal(data.manual,true);
  assert.equal(data.courierProvider,'Blue Dart');
  assert.equal(globalThis.__sharedTrackedAwb,null);
});
test('shared tracking accepts guest and registered links and returns only shipment details', async () => {
  for (const userId of [null,'registered-user']) {
    globalThis.__sharedTrackingOrder={id:orderId,userId,accessCode:secret,status:'confirmed',awbNumber:'12345678',courierStatus:null,guestEmail:'secret@example.com',shippingAddress:{line1:'private'}};
    globalThis.__sharedTrackedAwb=null;
    const bad=await loaded.exports.GET(request('0'.repeat(64)),{params:Promise.resolve({id:orderId})});
    assert.equal(bad.status,404);
    assert.equal(globalThis.__sharedTrackedAwb,null);
    const result=await loaded.exports.GET(request(token),{params:Promise.resolve({id:orderId})});
    assert.equal(result.status,200);
    const data=await result.json();
    assert.equal(globalThis.__sharedTrackedAwb,'12345678');
    assert.equal(data.courierStatus,'In Transit');
    assert.equal(data.events[0].remark,undefined);
    assert.equal(data.guestEmail,undefined);
    assert.equal(data.shippingAddress,undefined);
    assert.equal(data.accessCode,undefined);
  }
});
test('tracking shows only the outstanding COD amount, subtracting collected advance', async () => {
  globalThis.__sharedTrackingOrder={id:orderId,accessCode:secret,status:'confirmed',awbNumber:'12345678',courierProvider:'delhivery',paymentMethod:'cod',paymentStatus:'pending',totalAmount:'1000',codAdvanceAmount:'100',codAdvancePaidAt:new Date()};
  const context={params:Promise.resolve({id:orderId})};
  const result=await loaded.exports.GET(request(token),context);
  assert.equal((await result.json()).codDue,900);
  globalThis.__sharedTrackingOrder.paymentStatus='paid';
  const paid=await loaded.exports.GET(request(token),context);
  assert.equal((await paid.json()).codDue,null);
});

const adminMocks = {
  'next/server':'export const NextResponse={json:(body,init)=>Response.json(body,init)};',
  'drizzle-orm':'export const eq=(...args)=>args;export const sql=(strings,...values)=>values;',
  '@/lib/db/schema':'export const orders={id:"id",accessCode:"accessCode"};',
  '@/lib/auth':'export const requireAdmin=async()=>{if(!globalThis.__isTrackingAdmin)throw new Error("Forbidden");};',
  '@/lib/db':`export const db={update:()=>({set(patch){globalThis.__trackingPatch=patch;return this},where(){return this},returning:async()=>globalThis.__adminTrackingOrder?[{id:globalThis.__adminTrackingOrder.id,accessCode:globalThis.__adminTrackingOrder.accessCode||globalThis.__trackingPatch.accessCode[1]}]:[]})};`,
};
const adminCompiled=await build({entryPoints:['src/app/api/admin/orders/[id]/tracking-link/route.js'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',alias:{'@':path.resolve('src')},plugins:[{name:'admin-tracking-fixtures',setup(b){b.onResolve({filter:/^(next\/server|drizzle-orm|@\/lib\/(db(?:\/schema)?|auth))$/},({path:name})=>({path:name,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},({path:name})=>({contents:adminMocks[name],loader:'js'}));}}]});
const adminLoaded={exports:{}};
new Function('require','module','exports',adminCompiled.outputFiles[0].text)(createRequire(import.meta.url),adminLoaded,adminLoaded.exports);
test('only an admin can create tracking links for both guest and registered orders',async()=>{
  const context={params:Promise.resolve({id:orderId})};
  globalThis.__isTrackingAdmin=false;
  assert.equal((await adminLoaded.exports.POST(new Request('http://localhost/',{method:'POST'}),context)).status,403);
  globalThis.__isTrackingAdmin=true;
  for(const userId of [null,'registered-user']){
    globalThis.__adminTrackingOrder={id:orderId,userId,accessCode:null};
    const response=await adminLoaded.exports.POST(new Request('http://localhost/',{method:'POST'}),context);
    assert.equal(response.status,200);
    const data=await response.json();
    assert.match(data.accessCode,/^[a-f0-9]{48}$/);
    assert.equal(canAccessTrackingLink(data.accessCode,orderId,data.trackingCode),true);
    assert.notEqual(data.accessCode,data.trackingCode);
  }
  globalThis.__adminTrackingOrder=null;
  assert.equal((await adminLoaded.exports.POST(new Request('http://localhost/',{method:'POST'}),context)).status,404);
});
