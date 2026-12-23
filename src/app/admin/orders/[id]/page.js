'use client';
import { CustomSelectField } from '@/components/ui/CustomSelect';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import Image from '@/components/ui/StoreImage';
import { useToast } from '@/components/ui/Toast';
import Modal from '@/components/ui/Modal';
import { Copy, MessageCircle, Package, Phone, Plus, RefreshCw, Truck } from 'lucide-react';
import { FiArrowLeft, FiCheck, FiX, FiExternalLink } from 'react-icons/fi';
import { formatCurrency } from '@/lib/utils';
import { ordersApi } from '@/lib/apiClient/orders.api';
import { canTransitionOrder } from '@/lib/order-rules';
import { buildTrackingWhatsAppMessage } from '@/lib/tracking-whatsapp';

const statusOptions = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled'];
const paymentStatusOptions = ['pending', 'paid', 'failed', 'refunded'];
const buttonBase = 'inline-flex h-[40px] min-h-[40px] shrink-0 items-center justify-center gap-[6px] whitespace-nowrap rounded-[8px] px-[12px] text-[11px] font-bold leading-[16px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-50';
const primaryButton = `${buttonBase} bg-warm-900 text-white hover:bg-warm-800`;
const statusButton = `${buttonBase} bg-brand-500 text-white hover:bg-brand-600`;
const secondaryButton = `${buttonBase} border border-warm-200 bg-white text-warm-700 hover:bg-warm-50`;
const whatsappButton = `${buttonBase} bg-[#25D366] text-white hover:bg-[#20bd5a]`;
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
  const [refreshingTracking, setRefreshingTracking] = useState(false);

  // WhatsApp Message Studio state
  const [customWaMessage, setCustomWaMessage] = useState(null);
  const [preparingWaShare, setPreparingWaShare] = useState(false);

  // Manual AWB State
  const [showManualAwbModal, setShowManualAwbModal] = useState(false);
  const [manualAwbNumber, setManualAwbNumber] = useState('');
  const [courierChoice, setCourierChoice] = useState('delhivery');
  const [otherCourier, setOtherCourier] = useState('');
  const [savingManualAwb, setSavingManualAwb] = useState(false);
  const [manualTrackingStatus, setManualTrackingStatus] = useState('Manifested');

  useEffect(() => {
    fetchOrder();
  }, [id]);

  async function fetchOrder() {
    try {
      const data = await ordersApi.getAdminById(id);
      if (data?.order) {
        setOrder({ ...data.order, trackingCode: data.trackingCode });
        setItems(data.items || []);
        setHistory(data.history || []);
        setAddress(data.address);
        setCustomer(data.customer);
        setNewStatus(data.order.status);
        setNewPaymentStatus(data.order.paymentStatus || 'pending');
        setManualTrackingStatus(data.order.courierStatus || 'Manifested');

        if (data.order?.awbNumber) {
          fetchTracking(id);
        }
      }
    } catch {}
    setLoading(false);
  }

  async function fetchTracking(orderId, showToastOnSuccess = false) {
    setRefreshingTracking(true);
    try {
      const data = await ordersApi.getTracking(orderId);
      if (data) {
        setTrackingInfo(data);
        if (data.orderStatus && order && data.orderStatus !== order.status) {
          setOrder((prev) => (prev ? { ...prev, status: data.orderStatus, courierStatus: data.courierStatus || prev.courierStatus } : prev));
        } else if (data.courierStatus) {
          setOrder((prev) => (prev ? { ...prev, courierStatus: data.courierStatus } : prev));
        }
        if (showToastOnSuccess) {
          toast.success(`Live status refreshed: ${data.courierStatus || data.orderStatus || 'Updated'}`);
        }
      }
    } catch {
      if (showToastOnSuccess) toast.error('Unable to refresh live tracking right now');
    } finally {
      setRefreshingTracking(false);
    }
  }

  // Handle Save Manual AWB Tracking Number
  async function handleSaveManualAwb(e) {
    if (e) e.preventDefault();
    if (!manualAwbNumber.trim()) {
      toast.error('Please enter a valid tracking/AWB number');
      return;
    }
    if (courierChoice === 'other' && !otherCourier.trim()) {
      toast.error('Please enter the courier name');
      return;
    }
    setSavingManualAwb(true);
    try {
      await ordersApi.manualAwb(id, {
        awbNumber: manualAwbNumber.trim(),
        courierProvider: courierChoice === 'delhivery' ? 'delhivery' : otherCourier.trim(),
      });
      toast.success('AWB number saved.');
      setShowManualAwbModal(false);
      setManualAwbNumber('');
      setCustomWaMessage(null);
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
      setCustomWaMessage(null);
      fetchOrder();
    } catch (err) {
      toast.error(err.message || 'Failed to execute action');
    }
    setUpdating(false);
  }

  async function saveManualTracking() {
    setUpdating(true);
    try {
      await ordersApi.updateManualTracking(id, { status: manualTrackingStatus });
      toast.success('Tracking status updated.');
      setCustomWaMessage(null);
      await fetchOrder();
    } catch (err) {
      toast.error(err.message || 'Failed to update tracking status');
    }
    setUpdating(false);
  }

  async function createTrackingLink() {
    try {
      const data = await ordersApi.createTrackingLink(id);
      setOrder((previous) => ({ ...previous, trackingCode: data.trackingCode }));
      toast.success('Private tracking link created');
      return data.trackingCode;
    } catch (err) {
      toast.error(err.message || 'Unable to create tracking link');
      return null;
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const trackingLinkUrl = order?.trackingCode && origin
    ? `${origin}/track-order/${order.id}?accessCode=${encodeURIComponent(order.trackingCode)}`
    : '';

  const generatedTemplate = useMemo(() => {
    if (!order) return { stage: 'pending', stageLabel: 'Processing', message: '' };
    return buildTrackingWhatsAppMessage({
      order,
      customerName: customer?.name || address?.name || order.guestName || 'Valued Customer',
      items,
      trackingUrl: trackingLinkUrl,
      trackingInfo,
    });
  }, [order, customer, address, items, trackingLinkUrl, trackingInfo]);

  const activeWhatsAppMessage = customWaMessage !== null ? customWaMessage : generatedTemplate.message;

  async function handleShareOnWhatsApp() {
    if (!order) return;
    setPreparingWaShare(true);
    try {
      let currentTrackingUrl = trackingLinkUrl;
      let latestTrackingInfo = trackingInfo;

      if (!currentTrackingUrl) {
        const code = await createTrackingLink();
        if (code && origin) {
          currentTrackingUrl = `${origin}/track-order/${order.id}?accessCode=${encodeURIComponent(code)}`;
        }
      }

      if (order.awbNumber && (!order.courierProvider || order.courierProvider.toLowerCase() === 'delhivery')) {
        try {
          const fresh = await ordersApi.getTracking(order.id);
          if (fresh) {
            latestTrackingInfo = fresh;
            setTrackingInfo(fresh);
          }
        } catch {}
      }

      const finalMessage =
        customWaMessage !== null && trackingLinkUrl
          ? customWaMessage
          : buildTrackingWhatsAppMessage({
              order,
              customerName: customer?.name || address?.name || order.guestName || 'Valued Customer',
              items,
              trackingUrl: currentTrackingUrl,
              trackingInfo: latestTrackingInfo,
            }).message;

      const rawPhone = customer?.phone || address?.phone || order.guestPhone || '';
      const digits = String(rawPhone).replace(/\D/g, '').slice(-10);
      const fullPhone = digits.length === 10 ? `91${digits}` : digits;
      const baseWa = fullPhone ? `https://wa.me/${fullPhone}` : 'https://wa.me/';
      window.open(`${baseWa}?text=${encodeURIComponent(finalMessage)}`, '_blank', 'noopener,noreferrer');
    } finally {
      setPreparingWaShare(false);
    }
  }

  if (loading) return <div className="h-40 shimmer rounded-md" />;
  if (!order) return <p className="text-warm-500 text-[11px]">Order not found</p>;

  const isManualOrder = Boolean(order.shippingAddress?.isManual);
  const manualSource = order.shippingAddress?.source;

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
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
          {isManualOrder && (
            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 uppercase">
              {manualSource || 'WhatsApp'} Manual Order
            </span>
          )}
        </div>
      </div>

      {/* Manual Order Notes Banner */}
      {order.shippingAddress?.notes && (
        <div className="p-3 bg-warm-100/70 border border-warm-200 rounded-md text-[11px] text-warm-800 mb-4">
          <span className="font-bold">Order Note:</span> {order.shippingAddress.notes}
        </div>
      )}

      {/* Return Request Banner */}
      {order.returnStatus === 'requested' && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-md mb-4">
          <h3 className="font-bold text-amber-900 text-[12px] mb-1">Exchange requested by customer</h3>
          {order.returnEvidenceUrl && (
            <a href={order.returnEvidenceUrl} target="_blank" rel="noopener noreferrer" className="mb-2 block text-sm underline">
              View unboxing evidence
            </a>
          )}
          <p className="text-[11px] text-amber-700 mb-2">Reason: {order.returnReason || 'No reason provided'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleAdminAction('approve_return')}
              disabled={updating}
              className={`${buttonBase} bg-green-600 text-white hover:bg-green-700`}
            >
              <FiCheck className="w-3.5 h-3.5" /> Approve exchange request
            </button>
            <button
              onClick={() => handleAdminAction('reject_return')}
              disabled={updating}
              className={`${buttonBase} bg-red-600 text-white hover:bg-red-700`}
            >
              <FiX className="w-3.5 h-3.5" /> Reject Return
            </button>
          </div>
        </div>
      )}

      {order.status !== 'cancelled' && (
        <section aria-labelledby="shipment-tracking-heading" className="mb-4 rounded-lg border border-warm-200 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600">
                <Truck className="h-[16px] w-[16px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 id="shipment-tracking-heading" className="text-[13px] font-bold text-warm-900">
                  Shipment tracking
                </h3>
                <p className="mt-0.5 text-[11px] text-warm-500">
                  {order.awbNumber ? (order.courierProvider || 'Delhivery') : 'Add courier details'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {order.awbNumber && (
                <button
                  type="button"
                  onClick={() => fetchTracking(id, true)}
                  disabled={refreshingTracking}
                  className={secondaryButton}
                >
                  <RefreshCw className={`h-[14px] w-[14px] ${refreshingTracking ? 'animate-spin' : ''}`} />
                  <span>{refreshingTracking ? 'Syncing...' : 'Refresh Live Status'}</span>
                </button>
              )}
              {!order.awbNumber && (
                <button type="button" onClick={() => setShowManualAwbModal(true)} className={primaryButton}>
                  <Plus className="h-[14px] w-[14px]" aria-hidden="true" /> Add AWB
                </button>
              )}
            </div>
          </div>

          {order.awbNumber && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-warm-50 px-3 py-2 text-[11px]">
              <p className="min-w-0 text-warm-600">
                AWB <strong className="ml-1 break-all font-mono text-warm-900">{order.awbNumber}</strong>
              </p>
              <p className="text-warm-600">
                Status{' '}
                <span className="ml-1 font-semibold text-warm-900">
                  {trackingInfo?.courierStatus || order.courierStatus || 'Awaiting courier update'}
                </span>
              </p>
            </div>
          )}

          {order.awbNumber && order.courierProvider && order.courierProvider.toLowerCase() !== 'delhivery' && order.status !== 'delivered' && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <CustomSelectField
                aria-label="Manual courier status"
                value={manualTrackingStatus}
                onChange={(e) => setManualTrackingStatus(e.target.value)}
                containerClassName="flex-[1_1_160px]"
              >
                <option value="Manifested">Manifested</option>
                <option value="Picked up">Picked up</option>
                <option value="In transit">In transit</option>
                <option value="Out for delivery">Out for delivery</option>
                <option value="Delivered">Delivered</option>
              </CustomSelectField>
              <button type="button" onClick={saveManualTracking} disabled={updating} className={primaryButton}>
                Save tracking status
              </button>
            </div>
          )}

          {order.trackingCode && (
            <div className="mt-4 border-t border-warm-100 pt-4">
              <label htmlFor="customer-tracking-link" className="block text-[11px] font-semibold text-warm-700">
                Customer tracking link
              </label>
              <p className="mt-1 text-[11px] text-warm-500">Share this private link with the customer.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  id="customer-tracking-link"
                  readOnly
                  aria-label="Customer tracking link"
                  className="min-w-0 flex-[1_1_160px] rounded-lg border border-warm-200 bg-warm-50 px-3 py-2 text-sm text-warm-700"
                  value={trackingLinkUrl}
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(trackingLinkUrl);
                      toast.success('Tracking link copied');
                    } catch {
                      toast.error('Please copy the link from the field above');
                    }
                  }}
                  className={secondaryButton}
                >
                  <Copy className="h-[14px] w-[14px]" aria-hidden="true" /> Copy link
                </button>
              </div>
            </div>
          )}

          {!order.trackingCode && (
            <div className="mt-4 border-t border-warm-100 pt-4">
              <p className="text-[11px] text-warm-600">Create a private tracking link for the customer.</p>
              <button type="button" onClick={createTrackingLink} className={`${secondaryButton} mt-2`}>
                Create tracking link
              </button>
            </div>
          )}

          {/* WhatsApp Live Status Message Template Studio */}
          <div className="mt-4 border-t border-warm-100 pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-warm-900">WhatsApp Live Update Message</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                  Template: {generatedTemplate.stageLabel}
                </span>
              </div>
              {customWaMessage !== null && (
                <button
                  type="button"
                  onClick={() => setCustomWaMessage(null)}
                  className="text-[10px] font-semibold text-brand-600 hover:underline cursor-pointer"
                >
                  Reset to auto template
                </button>
              )}
            </div>

            <textarea
              rows={8}
              value={activeWhatsAppMessage}
              onChange={(e) => setCustomWaMessage(e.target.value)}
              aria-label="WhatsApp message preview"
              className="w-full rounded-lg border border-warm-200 bg-warm-50/60 p-3 text-xs font-sans text-warm-800 leading-relaxed outline-none focus:border-brand-500"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleShareOnWhatsApp}
                disabled={preparingWaShare}
                className={whatsappButton}
              >
                <MessageCircle className="h-[15px] w-[15px]" />
                <span>{preparingWaShare ? 'Preparing...' : 'Send on WhatsApp'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(activeWhatsAppMessage);
                    toast.success('WhatsApp message template copied!');
                  } catch {
                    toast.error('Please copy from the message box above');
                  }
                }}
                className={secondaryButton}
              >
                <Copy className="h-[14px] w-[14px]" />
                <span>Copy Message</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Cancellation Banner */}
      {order.status === 'cancelled' && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-[11px] mb-4">
          <p className="font-bold">Order Cancelled</p>
          {order.cancelReason && <p className="text-[10px] mt-0.5">Reason: {order.cancelReason}</p>}
        </div>
      )}

      {/* Payment Collection Banner (COD or Manual Unpaid UPI) */}
      {(order.paymentMethod?.toLowerCase() === 'cod' || isManualOrder) &&
        order.paymentStatus !== 'paid' &&
        order.status !== 'cancelled' && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-md mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-emerald-900 text-[12px] flex items-center gap-1.5">
                {order.paymentMethod?.toLowerCase() === 'cod'
                  ? '💵 Cash on Delivery (COD) Order — Payment Pending'
                  : '📲 Manual Order — Payment Pending'}
              </h3>
              <p className="text-[11px] text-emerald-700 mt-0.5">
                Collection amount:{' '}
                <span className="font-bold">
                  {formatCurrency(
                    order.paymentMethod?.toLowerCase() === 'cod' && Number(order.codAdvanceAmount) > 0
                      ? Math.max(0, Number(order.totalAmount) - Number(order.codAdvanceAmount))
                      : order.totalAmount
                  )}
                </span>
                . Mark as paid once collected.
              </p>
            </div>
            <button
              onClick={() => handleAdminAction('update_payment_status', { paymentStatus: 'paid' })}
              disabled={updating}
              className={`${buttonBase} bg-emerald-600 text-white hover:bg-emerald-700`}
            >
              <FiCheck className="w-3.5 h-3.5" /> Mark Payment as Paid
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
                      <div className="w-full h-full flex items-center justify-center text-warm-400">
                        <Package className="w-4 h-4" />
                      </div>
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
              <span className="font-bold uppercase text-warm-900">
                {order.shippingAddress?.paymentLabel || order.paymentMethod}
              </span>
            </div>
            {Number(order.shippingCharge) > 0 && (
              <div className="flex justify-between">
                <span>Shipping Fee</span>
                <span>{formatCurrency(order.shippingCharge)}</span>
              </div>
            )}
            {Number(order.discountAmount) > 0 && (
              <div className="flex justify-between text-green-600">
                <span>Discount ({order.couponCode || 'Manual'})</span>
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
                  <span>Advance Paid</span>
                  <span>{formatCurrency(order.codAdvanceAmount)}</span>
                </div>
                <div className="flex justify-between text-amber-800 font-bold">
                  <span>Cash Due on Delivery</span>
                  <span>{formatCurrency(Math.max(0, Number(order.totalAmount) - Number(order.codAdvanceAmount)))}</span>
                </div>
                {order.codAdvancePaymentId && (
                  <p className="text-[9px] text-warm-400 font-mono mt-0.5">
                    Advance Ref: {order.codAdvancePaymentId}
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
                <label htmlFor="order-status" className="block text-[10px] font-semibold text-warm-600 uppercase mb-1">
                  Order Status
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <CustomSelectField
                    id="order-status"
                    aria-label="Order status"
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    containerClassName="flex-[1_1_160px]"
                    className="capitalize"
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
                    className={`${statusButton} w-[112px]`}
                  >
                    Save Status
                  </button>
                </div>
                <p className="mt-1 text-[10px] text-warm-500">Add an AWB before marking the order shipped.</p>
              </div>

              <div>
                <label htmlFor="payment-status" className="block text-[10px] font-semibold text-warm-600 uppercase mb-1">
                  Payment Status
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <CustomSelectField
                    id="payment-status"
                    aria-label="Payment status"
                    value={newPaymentStatus}
                    onChange={(e) => setNewPaymentStatus(e.target.value)}
                    containerClassName="flex-[1_1_160px]"
                    className="capitalize"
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
                    className={`${primaryButton} w-[112px]`}
                  >
                    Save Payment
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="action-reason" className="block text-[10px] font-semibold text-warm-600 uppercase mb-1">
                  Action Note / Reason
                </label>
                <input
                  id="action-reason"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Optional note sent in email"
                  className="w-full rounded-lg border border-warm-200 bg-white px-3 text-sm text-warm-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15"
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
              {customer.email && (
                <p className="text-[11px] text-warm-600">
                  Email:{' '}
                  <a href={`mailto:${customer.email}`} className="text-brand-600 hover:underline">
                    {customer.email}
                  </a>
                </p>
              )}
              {customer.phone ? (
                <p className="text-[11px] text-warm-700">
                  Phone: <span className="font-mono font-semibold">{customer.phone}</span>
                </p>
              ) : (
                <p className="text-[10px] text-warm-400">Phone: Not provided in profile</p>
              )}
            </div>
          )}

          {/* Delivery Address */}
          {address && (
            <div className="p-3.5 bg-white rounded-md border border-warm-100">
              <h2 className="font-semibold text-warm-900 text-[13px] mb-1.5">Delivery Address</h2>
              {(address.name || address.fullName) && (
                <p className="text-[11px] font-bold text-warm-900">{address.name || address.fullName}</p>
              )}
              <p className="text-[11px] text-warm-700">
                {address.line1}
                {address.line2 ? `, ${address.line2}` : ''}
              </p>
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
        title="Add courier tracking"
        size="sm"
      >
        <form onSubmit={handleSaveManualAwb} className="space-y-4">
          <div>
            <label htmlFor="courier-choice" className="block text-[10px] font-bold text-warm-700 uppercase mb-1">
              Courier *
            </label>
            <CustomSelectField id="courier-choice" value={courierChoice} onChange={(e) => setCourierChoice(e.target.value)}>
              <option value="delhivery">Delhivery (live tracking)</option>
              <option value="other">Other courier (manual status)</option>
            </CustomSelectField>
          </div>
          {courierChoice === 'other' && (
            <div>
              <label htmlFor="other-courier" className="block text-[10px] font-bold text-warm-700 uppercase mb-1">
                Courier name *
              </label>
              <input
                id="other-courier"
                value={otherCourier}
                onChange={(e) => setOtherCourier(e.target.value)}
                maxLength={50}
                required
                className="w-full rounded-md border border-warm-200 px-3 text-sm"
                placeholder="e.g. Blue Dart"
              />
            </div>
          )}
          <div>
            <label htmlFor="manual-awb" className="block text-[10px] font-bold text-warm-700 uppercase mb-1">
              AWB / Waybill Number *
            </label>
            <input
              type="text"
              id="manual-awb"
              value={manualAwbNumber}
              onChange={(e) => setManualAwbNumber(e.target.value)}
              placeholder="e.g. 123456789012"
              className="w-full rounded-md border border-warm-200 px-3 py-2.5 font-mono text-sm text-warm-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15"
              required
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowManualAwbModal(false)} className={secondaryButton}>
              Cancel
            </button>
            <button type="submit" disabled={savingManualAwb} className={primaryButton}>
              {savingManualAwb ? 'Saving...' : 'Save AWB'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
