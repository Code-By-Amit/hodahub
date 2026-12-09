'use client';

const stages = ['Order placed', 'Picked up', 'In transit', 'Out for delivery', 'Delivered'];

function statusStage(value) {
  const status = String(value || '').trim().toLowerCase();
  if (/return|rto|undelivered|cancel|fail/.test(status)) return -1;
  if (status === 'delivered' || status === 'dl') return 4;
  if (/out for delivery/.test(status)) return 3;
  if (/in[ -]transit|dispatched|on the way/.test(status)) return 2;
  if (/picked[ -]?up|shipment picked/.test(status)) return 1;
  return -1;
}

export default function ShipmentTimeline({ tracking, orderStatus }) {
  const events = Array.isArray(tracking?.events) ? tracking.events : [];
  const explicitStatus = tracking?.courierStatus || '';
  const exception = String(tracking?.statusType || '').toUpperCase() === 'RT' || /return|rto|undelivered|cancel|fail/i.test(explicitStatus);
  let current = exception ? 0 : Math.max(0, statusStage(explicitStatus), statusStage(tracking?.statusInstructions));
  if (!exception) for (const event of events) current = Math.max(current, statusStage(event.status));
  if (tracking?.manual || !explicitStatus) {
    if (orderStatus === 'shipped') current = Math.max(current, 2);
    if (orderStatus === 'delivered') current = 4;
  }
  const eta = tracking?.expectedDeliveryDate && Date.parse(tracking.expectedDeliveryDate);
  return <div className="space-y-4">
    {tracking?.courierProvider && <p className="text-xs text-warm-500">Courier: <span className="font-semibold text-warm-800 capitalize">{tracking.courierProvider}</span></p>}
    {tracking?.codDue != null && <p className="text-xs text-warm-600">Cash on delivery: <strong>₹{Number(tracking.codDue).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong></p>}
    {eta && current < 4 && !exception && <p className="rounded-md bg-green-50 px-3 py-2 text-sm font-semibold text-green-800">Expected delivery: {new Date(eta).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>}
    {explicitStatus && <p className="text-xs text-warm-600">{String(tracking?.statusType || '').toUpperCase() === 'RT' ? 'Return shipment: ' : exception ? 'Courier update: ' : 'Current status: '}<strong>{explicitStatus}</strong></p>}
    {tracking?.unavailable && <p className="text-xs text-amber-700">Live courier updates are temporarily unavailable. Please try again later.</p>}
    {tracking?.manual && <p className="text-xs text-warm-500">Updates are entered by the store.</p>}
    <ol aria-label="Shipment progress" className="space-y-0">{stages.map((label, index) => <li key={label} className="flex gap-3"><div className="flex w-3 flex-col items-center"><span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${index <= current ? 'bg-green-600' : 'bg-warm-200'}`} />{index < stages.length - 1 && <span className={`min-h-6 w-px flex-1 ${index < current ? 'bg-green-500' : 'bg-warm-200'}`} />}</div><p className={`pb-4 text-xs ${index <= current ? 'font-semibold text-warm-900' : 'text-warm-400'}`}>{label}</p></li>)}</ol>
    {events.length > 0 && <details className="border-t border-warm-100 pt-3 text-xs"><summary className="cursor-pointer font-semibold text-brand-600">View courier scan details</summary><ol className="mt-3 space-y-3">{events.map((event, index) => <li key={`${event.eventTimestamp}-${index}`}><p className="font-semibold text-warm-800">{event.status}</p>{event.location && <p className="mt-0.5 text-warm-500">{event.location}</p>}{event.eventTimestamp && !Number.isNaN(Date.parse(event.eventTimestamp)) && <time className="text-warm-400">{new Date(event.eventTimestamp).toLocaleString('en-IN')}</time>}</li>)}</ol></details>}
  </div>;
}
