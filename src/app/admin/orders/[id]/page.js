'use client';
import { CustomSelectField } from '@/components/ui/CustomSelect';


import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useToast } from '@/components/ui/Toast';
import Modal from '@/components/ui/Modal';
import { Package, Phone } from 'lucide-react';
import { FiArrowLeft, FiCheck, FiX, FiExternalLink } from 'react-icons/fi';
import { formatCurrency } from '@/lib/utils';
import { ordersApi } from '@/lib/apiClient/orders.api';
import { canTransitionOrder } from '@/lib/order-rules';

const statusOptions = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
const paymentStatusOptions = ['pending', 'paid', 'failed', 'refunded'];
const statusColors = {
  pending: 'bg-yellow-100 text-yellow-700',
  confirmed: 'bg-blue-100 text-blue-700',
  packed: 'bg-indigo-100 text-indigo-700',
  shipped: 'bg-purple-100 text-purple-700',
  delivered: 'bg-green-100 text-green-700',
  cancelled: 'bg-red-100 text-red-700',
};

export default function AdminOrderDetailPage() {
  const { id } = useParams();
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [history, setHistory] = useState([]);
  const [address, setAddress] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [loading, setLoading] = useState(true);

  // Status updates state
  const [newStatus, setNewStatus] = useState('');
  const [newPaymentStatus, setNewPaymentStatus] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [updating, setUpdating] = useState(false);

  const [trackingInfo, setTrackingInfo] = useState(null);

  // Manual AWB State
  const [showManualAwbModal, setShowManualAwbModal] = useState(false);
  const [manualAwbNumber, setManualAwbNumber] = useState('');
  const [savingManualAwb, setSavingManualAwb] = useState(false);

  useEffect(() => {
    fetchOrder();
  }, [id]);

  async function fetchOrder() {
    try {
      const data = await ordersApi.getAdminById(id);
      if (data?.order) {
        setOrder(data.order);
        setItems(data.items || []);
        setHistory(data.history || []);
        setAddress(data.address);
        setCustomer(data.customer);
        setNewStatus(data.order.status);
        setNewPaymentStatus(data.order.paymentStatus || 'pending');

        if (data.order?.awbNumber) {
          fetchTracking(id);
        }
      }
    } catch { }
    setLoading(false);
  }

  async function fetchTracking(orderId) {
    try {
      const data = await ordersApi.getTracking(orderId);
      if (data) {
        setTrackingInfo(data);
      }
    } catch { }
  }

  // Handle Save Manual AWB Tracking Number
  async function handleSaveManualAwb(e) {
    if (e) e.preventDefault();
    if (!manualAwbNumber.trim()) {
      toast.error('Please enter a valid tracking/AWB number');
      return;
    }
    setSavingManualAwb(true);
    try {
      await ordersApi.manualAwb(id, { awbNumber: manualAwbNumber.trim() });
      toast.success('Tracking number saved! Order marked as shipped.');
      setShowManualAwbModal(false);
      setManualAwbNumber('');
      fetchOrder();
    } catch (err) {
      toast.error(err.message || 'Failed to save tracking number');
    }
    setSavingManualAwb(false);
  }

  async function handleAdminAction(actionType, extraData = {}) {
    setUpdating(true);
    try {
      const data = await ordersApi.takeAction(id, {
        action: actionType,
        reason: actionReason,
        ...extraData,
      });
      toast.success(data?.message || 'Action executed successfully');
      setActionReason('');
      fetchOrder();
    } catch (err) {
      toast.error(err.message || 'Failed to execute action');
    }
    setUpdating(false);
  }

  async function createGuestTrackingLink() {
    try {
      const data = await ordersApi.createGuestTrackingLink(id);
      setOrder((previous) => ({ ...previous, accessCode: data.accessCode }));
      toast.success('Private tracking link created');
    } catch (err) {
      toast.error(err.message || 'Unable to create tracking link');
    }
  }

  if (loading) return <div className="h-40 shimmer rounded-md" />;
  if (!order) return <p className="text-warm-500 text-[11px]">Order not found</p>;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Link href="/admin/orders" className="p-1.5 hover:bg-warm-100 rounded-md">
            <FiArrowLeft className="w-4 h-4 text-warm-600" />
          </Link>
          <h1 className="text-base font-bold text-warm-900">Order #{order.id.slice(0, 8)}</h1>
          <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full capitalize ${statusColors[order.status] || 'bg-warm-100 text-warm-700'}`}>
            {order.status}
          </span>
          <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-brand-50 text-brand-700 uppercase">
            Payment: {order.paymentStatus}
          </span>
        </div>
      </div>

      {/* Return Request Banner */}
      {order.returnStatus === 'requested' && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md mb-4">
          <h3 className="font-bold text-amber-900 text-[12px] mb-1">Exchange requested by customer</h3>
          {order.returnEvidenceUrl && <a href={order.returnEvidenceUrl} target="_blank" rel="noopener noreferrer" className="mb-2 block text-sm underline">View unboxing evidence</a>}
          <p className="text-[11px] text-amber-700 mb-2">Reason: {order.returnReason || 'No reason provided'}</p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleAdminAction('approve_return')}
              disabled={updating}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white text-[11px] font-bold rounded-md hover:bg-green-700 transition-colors disabled:opacity-50"
            >
              <FiCheck className="w-3.5 h-3.5" /> Approve exchange request
            </button>
            <button
              onClick={() => handleAdminAction('reject_return')}
              disabled={updating}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white text-[11px] font-bold rounded-md hover:bg-red-700 transition-colors disabled:opacity-50"
            >
              <FiX className="w-3.5 h-3.5" /> Reject Return
            </button>
          </div>
        </div>
      )}

      {order.status !== 'cancelled' && (
        <section className="p-4 bg-white border border-warm-200 rounded-md mb-4 space-y-3">
          <h3 className="font-bold text-warm-900 text-[13px]">Shipment tracking</h3>
          {order.awbNumber ? <p className="text-sm">AWB: <strong>{order.awbNumber}</strong> · {trackingInfo?.courierStatus || order.courierStatus || 'Awaiting courier update'}</p> : <p className="text-sm text-warm-600">Enter the AWB assigned by Delhivery after confirming the order.</p>}
          {!order.awbNumber && <button type="button" onClick={() => setShowManualAwbModal(true)} className="px-3 py-2 bg-warm-900 text-white rounded text-xs font-bold">Enter AWB manually</button>}
          {!order.userId && order.accessCode && <div className="space-y-1"><p className="text-xs text-warm-600">Share this private tracking link with the guest customer:</p><input readOnly aria-label="Guest tracking link" className="w-full border border-warm-200 rounded px-2 py-2 text-xs" value={typeof window === 'undefined' ? '' : window.location.origin + '/orders/' + order.id + '?accessCode=' + encodeURIComponent(order.accessCode)} /></div>}
          {!order.userId && order.accessCode && <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(window.location.origin + '/orders/' + order.id + '?accessCode=' + encodeURIComponent(order.accessCode)); toast.success('Tracking link copied'); } catch { toast.error('Please copy the link from the field above'); } }} className="px-3 py-2 border rounded text-xs font-bold">Copy tracking link</button>}
          {!order.userId && !order.accessCode && <button type="button" onClick={createGuestTrackingLink} className="px-3 py-2 border rounded text-xs font-bold">Create guest tracking link</button>}
        </section>
      )}

      {/* Cancellation Banner */}
      {order.status === 'cancelled' && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-[11px] mb-4">
          <p className="font-bold">Order Cancelled</p>
          {order.cancelReason && <p className="text-[10px] mt-0.5">Reason: {order.cancelReason}</p>}
        </div>
      )}

      {/* COD Payment Collection Banner */}
      {order.paymentMethod?.toLowerCase() === 'cod' && order.paymentStatus !== 'paid' && order.status !== 'cancelled' && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-emerald-900 text-[12px] flex items-center gap-1.5">
              💵 Cash on Delivery (COD) Order — Payment Pending
            </h3>
            <p className="text-[11px] text-emerald-700 mt-0.5">
              Total collection amount: <span className="font-bold">{formatCurrency(order.totalAmount)}</span>. Mark as paid once cash is collected upon delivery.
            </p>
          </div>
          <button
            onClick={() => handleAdminAction('update_payment_status', { paymentStatus: 'paid' })}
            disabled={updating}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-md transition-colors shrink-0 shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <FiCheck className="w-3.5 h-3.5" /> Mark COD Payment as Paid
          </button>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {/* Items */}
        <div className="p-3.5 bg-white rounded-md border border-warm-100">
          <h2 className="font-semibold text-warm-900 text-[13px] mb-3">Items</h2>
          <div className="space-y-2.5">
            {items.map((item) => (
              <div key={item.id} className="flex gap-2.5">
                <div className="w-10 h-10 rounded-md bg-warm-50 shrink-0 relative overflow-hidden">
                  {(() => {
                    const rawSrc = item.productImage || (Array.isArray(item.productImages) ? item.productImages[0] : null);
                    const validSrc = typeof rawSrc === 'string' && rawSrc.trim() !== '' ? rawSrc : null;
                    return validSrc ? (
                      <Image src={validSrc} alt="" fill className="object-cover" sizes="40px" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-warm-400"><Package className="w-4 h-4" /></div>
                    );
                  })()}
                </div>
                <div className="flex-1">
                  <p className="text-[11px] font-medium text-warm-900">{item.productName || item.name || 'Product'}</p>

                  {/* Add-ons rendering */}
                  {Array.isArray(item.addons) && item.addons.length > 0 && (
                    <div className="mt-0.5 flex flex-wrap gap-1">
                      {item.addons.map((addon) => {
                        const aQty = addon.quantity || 1;
                        const aPrice = Number(addon.priceAtPurchase || 0);
                        return (
                          <div key={addon.id} className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-brand-50 text-brand-800 rounded text-[9px] font-semibold border border-brand-200">
                            {addon.imageUrl && typeof addon.imageUrl === 'string' && addon.imageUrl.trim() !== '' && (
                              <img src={addon.imageUrl} alt="" className="w-3.5 h-3.5 rounded object-cover border border-brand-300 shrink-0" />
                            )}
                            <span>+ {addon.name} × {aQty} ({aPrice === 0 ? 'Free' : formatCurrency(aPrice * aQty)})</span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <p className="text-[10px] text-warm-500 mt-0.5">
                    Qty: {item.quantity} × {formatCurrency(item.priceAtPurchase)}
                  </p>
                  {item.productLink && (
                    <a
                      href={item.productLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 mt-1 bg-amber-500/10 hover:bg-amber-500/20 text-amber-900 border border-amber-400/50 rounded-md text-[10px] font-bold transition-all shadow-2xs group"
                      title="Open supplier / source product page to fulfill this item"
                    >
                      <FiExternalLink className="w-3.5 h-3.5 text-amber-700 group-hover:scale-110 transition-transform" />
                      <span>Supplier Link</span>
                      <span className="text-amber-700 font-mono">↗</span>
                    </a>
                  )}
                </div>
                <p className="text-[11px] font-semibold text-warm-900">
                  {formatCurrency(item.quantity * Number(item.priceAtPurchase))}
                </p>
              </div>
            ))}
          </div>

          <div className="border-t border-warm-100 mt-3 pt-2.5 space-y-1 text-[10px] text-warm-600">
            <div className="flex justify-between">
              <span>Payment Method</span>
              <span className="font-bold uppercase text-warm-900">{order.paymentMethod}</span>
            </div>
            {Number(order.shippingCharge) > 0 && (
              <div className="flex justify-between">
                <span>Shipping Fee</span>
                <span>{formatCurrency(order.shippingCharge)}</span>
              </div>
            )}
            {Number(order.discountAmount) > 0 && (
              <div className="flex justify-between text-green-600">
                <span>Discount ({order.couponCode})</span>
                <span>-{formatCurrency(order.discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-[11px] font-bold text-warm-900 border-t border-warm-100 pt-1.5">
              <span>Total Amount</span>
              <span>{formatCurrency(order.totalAmount)}</span>
            </div>
            {order.paymentMethod === 'cod' && Number(order.codAdvanceAmount) > 0 && (
              <div className="pt-2 border-t border-dashed border-warm-200 space-y-1">
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Advance Paid Online</span>
                  <span>{formatCurrency(order.codAdvanceAmount)}</span>
                </div>
                <div className="flex justify-between text-amber-800 font-bold">
                  <span>Cash Due on Delivery</span>
                  <span>{formatCurrency(Math.max(0, Number(order.totalAmount) - Number(order.codAdvanceAmount)))}</span>
                </div>
                {order.codAdvancePaymentId && (
                  <p className="text-[9px] text-warm-400 font-mono mt-0.5">
                    Advance Payment ID: {order.codAdvancePaymentId}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Action Controls + Details */}
        <div className="space-y-4">
          {/* Status Updates */}
          <div className="p-3.5 bg-white rounded-md border border-warm-100">
            <h2 className="font-semibold text-warm-900 text-[13px] mb-3">Manage Order Status</h2>

            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-semibold text-warm-600 uppercase mb-1">Order Status</label>
                <div className="flex gap-1.5">
                  <CustomSelectField
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 border border-warm-200 rounded-md text-[11px] outline-none bg-white capitalize"
                  >
                    {statusOptions.map((s) => (
                      <option key={s} value={s} disabled={!canTransitionOrder(order.status, s) || (s === 'shipped' && !order.awbNumber)}>
                        {s}
                      </option>
                    ))}
                  </CustomSelectField>
                  <button
                    onClick={() => handleAdminAction('update_status', { status: newStatus })}
                    disabled={updating}
                    className="px-3 py-1.5 bg-brand-500 text-white text-[10px] font-bold rounded-md hover:bg-brand-600 disabled:opacity-50"
                  >
                    Save Status
                  </button>
                </div>
                <p className="mt-1 text-[10px] text-warm-500">Follow the next status in sequence. Enter the Delhivery AWB to mark a confirmed order as shipped.</p>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-600 uppercase mb-1">Payment Status</label>
                <div className="flex gap-1.5">
                  <CustomSelectField
                    value={newPaymentStatus}
                    onChange={(e) => setNewPaymentStatus(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 border border-warm-200 rounded-md text-[11px] outline-none bg-white capitalize"
                  >
                    {paymentStatusOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </CustomSelectField>
                  <button
                    onClick={() => handleAdminAction('update_payment_status', { paymentStatus: newPaymentStatus })}
                    disabled={updating}
                    className="px-3 py-1.5 bg-warm-900 text-white text-[10px] font-bold rounded-md hover:bg-warm-800 disabled:opacity-50"
                  >
                    Save Payment
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-600 uppercase mb-1">Action Note / Reason</label>
                <input
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Optional note sent in email"
                  className="w-full px-2.5 py-1.5 border border-warm-200 rounded-md text-[11px] outline-none focus:border-brand-400"
                />
              </div>
            </div>
          </div>

          {/* Customer Details */}
          {customer && (
            <div className="p-3.5 bg-white rounded-md border border-warm-100 space-y-1">
              <h2 className="font-semibold text-warm-900 text-[13px] mb-1.5 flex items-center justify-between">
                <span>Customer Contact Details</span>
                {customer.phone && (
                  <a
                    href={`tel:${customer.phone}`}
                    className="inline-flex items-center gap-1 text-[10px] text-brand-600 font-bold hover:underline"
                  >
                    <Phone className="w-3 h-3" />
                    Call Customer
                  </a>
                )}
              </h2>
              <p className="text-[11px] font-bold text-warm-900">{customer.name}</p>
              <p className="text-[11px] text-warm-600">
                Email: <a href={`mailto:${customer.email}`} className="text-brand-600 hover:underline">{customer.email}</a>
              </p>
              {customer.phone ? (
                <p className="text-[11px] text-warm-700">Phone: <span className="font-mono font-semibold">{customer.phone}</span></p>
              ) : (
                <p className="text-[10px] text-warm-400">Phone: Not provided in profile</p>
              )}
            </div>
          )}

          {/* Delivery Address */}
          {address && (
            <div className="p-3.5 bg-white rounded-md border border-warm-100">
              <h2 className="font-semibold text-warm-900 text-[13px] mb-1.5">Delivery Address</h2>
              {(address.name || address.fullName) && <p className="text-[11px] font-bold text-warm-900">{address.name || address.fullName}</p>}
              <p className="text-[11px] text-warm-700">{address.line1}{address.line2 ? `, ${address.line2}` : ''}</p>
              <p className="text-[11px] text-warm-500">
                {address.city}, {address.state} — {address.pincode}
              </p>
              {address.phone && <p className="text-[10px] text-warm-400 mt-0.5">Phone: {address.phone}</p>}
            </div>
          )}

          {/* Timeline */}
          {history.length > 0 && (
            <div className="p-3.5 bg-white rounded-md border border-warm-100">
              <h2 className="font-semibold text-warm-900 text-[13px] mb-3">Timeline</h2>
              <div className="space-y-2.5">
                {history.map((h) => (
                  <div key={h.id} className="flex gap-2.5">
                    <div className="w-2 h-2 rounded-full bg-brand-500 mt-1 shrink-0" />
                    <div>
                      <p className="text-[11px] font-medium text-warm-900 capitalize">{h.status}</p>
                      {h.note && <p className="text-[10px] text-warm-500">{h.note}</p>}
                      <p className="text-[10px] text-warm-400">{new Date(h.changedAt).toLocaleString()}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>


      {/* Manual AWB Entry Modal */}
      <Modal
        isOpen={showManualAwbModal}
        onClose={() => setShowManualAwbModal(false)}
        title="Enter Tracking / AWB Number Manually"
      >
        <form onSubmit={handleSaveManualAwb} className="space-y-3 text-[11px]">
          <p className="text-warm-600">
            Enter the AWB created in Delhivery. Saving it marks the confirmed order as shipped.
          </p>
          <div>
            <label className="block text-[10px] font-bold text-warm-700 uppercase mb-1">
              AWB / Waybill Number *
            </label>
            <input
              type="text"
              value={manualAwbNumber}
              onChange={(e) => setManualAwbNumber(e.target.value)}
              placeholder="e.g. 123456789012"
              className="w-full px-3 py-2 border border-warm-200 rounded text-[11px] font-mono outline-none focus:border-warm-900"
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowManualAwbModal(false)}
              className="px-3 py-1.5 border border-warm-200 text-warm-700 text-[11px] font-semibold rounded hover:bg-warm-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingManualAwb}
              className="px-3.5 py-1.5 bg-warm-900 text-white text-[11px] font-bold rounded hover:bg-warm-800 disabled:opacity-50"
            >
              {savingManualAwb ? 'Saving...' : 'Save & Mark Shipped'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
