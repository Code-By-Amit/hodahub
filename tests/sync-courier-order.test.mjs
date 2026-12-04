import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'esbuild';

const mocks = {
  'drizzle-orm': 'export const eq=(...args)=>args;export const and=(...args)=>args;',
  '@/lib/db/schema': 'export const orders={id:"id",status:"status",awbNumber:"awb"};export const orderStatusHistory={};',
  '@/lib/db': `export const db={transaction:async(fn)=>fn({update:()=>({set(patch){globalThis.__syncPatch=patch;return this},where(){return this},returning:async()=>globalThis.__syncMatched?[{status:globalThis.__syncPatch.status}]:[]}),insert:()=>({values:async(row)=>{globalThis.__syncHistory=row}})})};`,
};
const compiled=await build({entryPoints:['src/lib/sync-courier-order.js'],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',alias:{'@':path.resolve('src')},plugins:[{name:'sync-fixtures',setup(b){b.onResolve({filter:/^(drizzle-orm|@\/lib\/db(?:\/schema)?)$/},({path:name})=>({path:name,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},({path:name})=>({contents:mocks[name],loader:'js'}));}}]});
const loaded={exports:{}};
new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),loaded,loaded.exports);
const base={id:'order-1',status:'confirmed',awbNumber:'12345678',courierProvider:'delhivery',paymentMethod:'cod',paymentStatus:'pending'};
test('real forward scan updates order and records history atomically',async()=>{
  globalThis.__syncMatched=true;globalThis.__syncPatch=null;globalThis.__syncHistory=null;
  assert.equal(await loaded.exports.syncCourierOrder(base,{status:'In Transit',statusType:'UD'}),'shipped');
  assert.equal(globalThis.__syncPatch.status,'shipped');
  assert.equal(globalThis.__syncHistory.status,'shipped');
});
test('return scans, other couriers, unpaid online orders and concurrent changes cannot advance an order',async()=>{
  for(const [order,tracking] of [[base,{status:'Delivered',statusType:'RT'}],[{...base,courierProvider:'Other'},{status:'Delivered'}],[{...base,paymentMethod:'razorpay',paymentStatus:'pending'},{status:'Delivered'}]]) {
    globalThis.__syncPatch=null;
    assert.equal(await loaded.exports.syncCourierOrder(order,tracking),'confirmed');
    assert.equal(globalThis.__syncPatch,null);
  }
  globalThis.__syncMatched=false;globalThis.__syncHistory=null;
  assert.equal(await loaded.exports.syncCourierOrder(base,{status:'In Transit',statusType:'UD'}),'confirmed');
  assert.equal(globalThis.__syncHistory,null);
});
