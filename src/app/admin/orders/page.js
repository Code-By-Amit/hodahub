'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Pagination from '@/components/ui/Pagination';
import CustomSelect from '@/components/ui/CustomSelect';
import { formatCurrency } from '@/lib/utils';
import { MessageCircle, Phone, Plus, Search, Truck } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import useAdminOrders from '@/hooks/useAdminOrders';
import { ordersApi } from '@/lib/apiClient/orders.api';
import { buildTrackingWhatsAppMessage } from '@/lib/tracking-whatsapp';

const statusColors = {
  pending: 'bg-amber-100 text-amber-800',
  confirmed: 'bg-blue-100 text-blue-800',
  packed: 'bg-indigo-100 text-indigo-800',
  shipped: 'bg-purple-100 text-purple-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-rose-100 text-rose-800',
};

const statusOptions = [
  { value: '', label: 'All Statuses' },
  { value: 'payment_pending', label: 'Payment Pending' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'packed', label: 'Packed' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

const sourceOptions = [
  { value: '', label: 'All Sources' },
  { value: 'website', label: 'Website Orders' },
  { value: 'manual', label: 'WhatsApp / Manual' },
];

function openWhatsAppChat(phone, message) {
  const digits = String(phone || '').replace(/\D/g, '').slice(-10);
  const fullDigits = digits.length === 10 ? `91${digits}` : digits;
  const base = fullDigits ? `https://wa.me/${fullDigits}` : 'https://wa.me/';
  window.open(`${base}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer');
}

export default function AdminOrdersPage() {
  const router = useRouter();
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sharingOrderId, setSharingOrderId] = useState(null);

  const {
    orders,
    pagination,
    isLoading: loading,
    markPaid,
    isMarkingPaid,
    markingPaidId,
    refetch,
  } = useAdminOrders({
    page,
    limit: 20,
    status: statusFilter,
    source: sourceFilter,
    search: searchQuery,
  });

  async function handleMarkPaid(e, orderId) {
    e.stopPropagation();
    try {
      await markPaid(orderId);
    } catch {}
  }

  async function handleQuickWhatsAppShare(e, order) {
    e.stopPropagation();
    setSharingOrderId(order.id);
    try {
      let trackingCode = order.trackingCode;
      if (!trackingCode) {
        const res = await ordersApi.createTrackingLink(order.id);
        trackingCode = res?.trackingCode;
        refetch();
      }
      if (!trackingCode) {
        toast.error('Could not create tracking link for this order.');
        return;
      }

      let liveTracking = null;
      if (order.awbNumber && (!order.courierProvider || order.courierProvider.toLowerCase() === 'delhivery')) {
        try {
          liveTracking = await ordersApi.trackByAwb(order.awbNumber);
        } catch {}
      }

      const trackingUrl = `${window.location.origin}/track-order/${order.id}?accessCode=${encodeURIComponent(trackingCode)}`;
      const { message } = buildTrackingWhatsAppMessage({
        order,
        customerName: order.userName || order.guestName || 'Valued Customer',
        trackingUrl,
        trackingInfo: liveTracking,
      });

      const phone = order.userPhone || order.guestPhone || '';
      openWhatsAppChat(phone, message);
    } catch (err) {
      toast.error(err?.message || 'Unable to prepare WhatsApp tracking update');
    } finally {
      setSharingOrderId(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-base font-bold text-warm-900 tracking-tight">Orders</h1>
          <p className="text-[11px] text-warm-500">
            Manage website & WhatsApp/manual orders, AWBs, and customer tracking updates
          </p>
        </div>

        <Link
          href="/admin/orders/new"
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-warm-900 text-white text-[11px] font-bold rounded-md hover:bg-warm-800 transition-colors shadow-xs"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Create Manual Order</span>
        </Link>
      </div>

      {/* Filters Row */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-warm-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setSearchQuery(searchInput.trim());
                setPage(1);
              }
            }}
            placeholder="Search order ID, AWB, customer name, or phone..."
            className="w-full pl-8 pr-16 py-1.5 bg-white border border-warm-200 rounded-md text-[11px] text-warm-900 outline-none focus:border-brand-500"
          />
          {searchInput !== searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery(searchInput.trim());
                setPage(1);
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-0.5 bg-warm-900 text-white rounded text-[10px] font-semibold"
            >
              Find
            </button>
          )}
        </div>

        <div className="w-40">
          <CustomSelect
            options={sourceOptions}
            value={sourceFilter}
            onChange={(val) => {
              setSourceFilter(val);
              setPage(1);
            }}
            placeholder="All Sources"
          />
        </div>

        <div className="w-40">
          <CustomSelect
            options={statusOptions}
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val);
              setPage(1);
            }}
            placeholder="All Statuses"
          />
        </div>
      </div>

      <div className="bg-white rounded-md border border-warm-200 shadow-xs overflow-x-auto">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="bg-warm-50/70 border-b border-warm-200 text-warm-600 text-[10px] uppercase tracking-wider font-semibold">
              <th className="px-3 py-2.5 text-left">Order ID / AWB</th>
              <th className="px-3 py-2.5 text-left">Customer</th>
              <th className="px-3 py-2.5 text-left">Amount</th>
              <th className="px-3 py-2.5 text-left">Status</th>
              <th className="px-3 py-2.5 text-left">Date</th>
              <th className="px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-warm-100">
            {loading && orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-warm-400 text-[11px]">
                  Loading orders...
                </td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-warm-400 text-[11px]">
                  No orders found.
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr
                  key={o.id}
                  onClick={() => router.push(`/admin/orders/${o.id}`)}
                  className="hover:bg-warm-50/50 transition-colors cursor-pointer"
                >
                  <td className="px-3 py-2.5 font-mono text-[10px] text-warm-900 font-medium">
                    <div className="flex flex-col gap-0.5">
                      <span>#{o.id.slice(0, 8)}</span>
                      {o.awbNumber && (
                        <span className="inline-flex items-center gap-1 text-[9px] text-warm-600 bg-warm-100 px-1.5 py-0.5 rounded w-fit">
                          <Truck className="w-2.5 h-2.5 text-brand-600" />
                          {o.awbNumber}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-warm-900 font-medium text-[11px]">
                          {o.userName || o.guestName || 'Guest Customer'}
                        </p>
                        {o.isManual ? (
                          <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-emerald-100 text-emerald-800 uppercase">
                            {o.orderSource || 'WhatsApp'}
                          </span>
                        ) : !o.userName ? (
                          <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-purple-100 text-purple-800 uppercase">
                            Guest
                          </span>
                        ) : null}
                      </div>
                      {(o.userEmail || o.guestEmail) && (
                        <p className="text-warm-400 text-[10px]">{o.userEmail || o.guestEmail}</p>
                      )}
                      {(o.userPhone || o.guestPhone) && (
                        <p className="flex items-center gap-1 text-warm-500 text-[10px] font-mono">
                          <Phone className="w-2.5 h-2.5 shrink-0" />
                          <span>{o.userPhone || o.guestPhone}</span>
                        </p>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-bold text-warm-900">
                    {formatCurrency(o.totalAmount)}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-col gap-1 items-start">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded-full capitalize ${
                          statusColors[o.status] || 'bg-warm-100 text-warm-600'
                        }`}
                      >
                        {o.status}
                      </span>
                      {o.courierStatus && (
                        <span className="text-[9px] font-semibold text-brand-700">
                          {o.courierStatus}
                        </span>
                      )}
                      {o.paymentStatus === 'pending' ? (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-amber-100 text-amber-900 uppercase border border-amber-300">
                          Pending ({o.paymentMethod === 'cod' ? 'COD' : 'UPI'})
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-emerald-100 text-emerald-800 uppercase border border-emerald-300">
                          Paid ({o.paymentLabel || o.paymentMethod || 'Online'})
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-warm-500 text-[10px]">
                    {new Date(o.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      {o.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={sharingOrderId === o.id}
                          onClick={(e) => handleQuickWhatsAppShare(e, o)}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-[#25D366] hover:bg-[#20bd5a] text-white text-[9px] font-bold rounded transition-colors disabled:opacity-60 cursor-pointer"
                          title="Send live tracking status update on WhatsApp"
                        >
                          <MessageCircle className="w-3 h-3" />
                          <span>{sharingOrderId === o.id ? '...' : 'Share Track'}</span>
                        </button>
                      )}
                      {(o.paymentMethod?.toLowerCase() === 'cod' || o.isManual) &&
                        o.paymentStatus !== 'paid' &&
                        o.status !== 'cancelled' && (
                          <button
                            disabled={isMarkingPaid && markingPaidId === o.id}
                            onClick={(e) => handleMarkPaid(e, o.id)}
                            className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[9px] font-bold rounded transition-colors disabled:opacity-60 cursor-pointer"
                            title="Mark Payment as Paid"
                          >
                            {isMarkingPaid && markingPaidId === o.id ? 'Updating...' : 'Mark Paid'}
                          </button>
                        )}
                      <span className="text-warm-900 font-semibold text-[10px] hover:underline ml-1">
                        Details →
                      </span>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {pagination.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between">
          <p className="text-[11px] text-warm-500">
            Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total orders)
          </p>
          <Pagination
            currentPage={pagination.page}
            totalPages={pagination.totalPages}
            onPageChange={(p) => setPage(p)}
          />
        </div>
      )}
    </div>
  );
}
