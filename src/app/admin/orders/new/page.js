'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, MapPin, Package, Plus, Search, ShoppingBag, Trash2, Truck, User } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import PhoneInput from '@/components/ui/PhoneInput';
import CustomSelect from '@/components/ui/CustomSelect';
import { lookupPincode } from '@/lib/pincode';
import { formatCurrency } from '@/lib/utils';
import { productsApi } from '@/lib/apiClient/products.api';
import { ordersApi } from '@/lib/apiClient/orders.api';

const sourceOptions = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'phone', label: 'Phone Call' },
  { value: 'manual', label: 'Walk-in / Direct' },
];

const paymentOptions = [
  { value: 'cod', label: 'Cash on Delivery (COD)' },
  { value: 'prepaid_paid', label: 'Prepaid (Already Paid via UPI / Bank)' },
  { value: 'prepaid_pending', label: 'Prepaid (Awaiting Payment)' },
];

const initialStatusOptions = [
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'pending', label: 'Pending' },
  { value: 'packed', label: 'Packed' },
  { value: 'shipped', label: 'Shipped (Requires AWB)' },
];

const courierOptions = [
  { value: 'delhivery', label: 'Delhivery (Live Tracking)' },
  { value: 'other', label: 'Other Courier' },
];

export default function AdminNewManualOrderPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [submitting, setSubmitting] = useState(false);

  // Order Metadata
  const [orderSource, setOrderSource] = useState('whatsapp');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  // Shipping Address
  const [pincode, setPincode] = useState('');
  const [pincodeLoading, setPincodeLoading] = useState(false);
  const [pincodeNote, setPincodeNote] = useState('');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');

  // Catalog Picker
  const [productSearch, setProductSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchingProducts, setSearchingProducts] = useState(false);

  // Order Items
  const [items, setItems] = useState([]);
  const [deductStock, setDeductStock] = useState(true);

  // Pricing & Payment
  const [shippingCharge, setShippingCharge] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [paymentType, setPaymentType] = useState('cod');
  const [codAdvanceAmount, setCodAdvanceAmount] = useState('0');
  const [paymentRef, setPaymentRef] = useState('');

  // Fulfillment & AWB
  const [initialStatus, setInitialStatus] = useState('confirmed');
  const [addAwbNow, setAddAwbNow] = useState(false);
  const [courierChoice, setCourierChoice] = useState('delhivery');
  const [otherCourierName, setOtherCourierName] = useState('');
  const [awbNumber, setAwbNumber] = useState('');
  const [notes, setNotes] = useState('');

  // Debounced Product Search
  useEffect(() => {
    const q = productSearch.trim();
    const timer = setTimeout(async () => {
      setSearchingProducts(true);
      try {
        const res = await productsApi.getAdmin({
          search: q,
          limit: 8,
          active: 'true',
        });
        setSearchResults(res?.products || []);
      } catch {
        setSearchResults([]);
      } finally {
        setSearchingProducts(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [productSearch]);

  // Automatic Pincode Lookup
  useEffect(() => {
    const cleanPin = pincode.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      setPincodeNote('');
      return;
    }

    let cancelled = false;
    setPincodeLoading(true);
    lookupPincode(cleanPin)
      .then((res) => {
        if (cancelled) return;
        if (res?.city || res?.state) {
          if (res.city) setCity(res.city);
          if (res.state) setState(res.state);
          setPincodeNote(`Detected: ${res.city}, ${res.state}`);
        } else {
          setPincodeNote('Enter city & state manually');
        }
      })
      .finally(() => {
        if (!cancelled) setPincodeLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pincode]);

  function addCatalogProduct(prod) {
    const existingIndex = items.findIndex((it) => it.productId === prod.id);
    if (existingIndex >= 0) {
      setItems((prev) =>
        prev.map((it, idx) =>
          idx === existingIndex ? { ...it, quantity: Number(it.quantity) + 1 } : it
        )
      );
      toast.success(`Increased quantity for ${prod.name}`);
      return;
    }

    const effectivePrice = Number(prod.discountPrice || prod.price || 0);
    setItems((prev) => [
      ...prev,
      {
        key: prod.id,
        productId: prod.id,
        productName: prod.name,
        productImage: Array.isArray(prod.images) && prod.images[0] ? prod.images[0] : '',
        priceAtPurchase: String(effectivePrice),
        quantity: '1',
        availableStock: prod.stock,
      },
    ]);
  }

  function addCustomItem() {
    setItems((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}`,
        productId: null,
        productName: '',
        productImage: '',
        priceAtPurchase: '0',
        quantity: '1',
        availableStock: null,
      },
    ]);
  }

  function updateItem(key, field, value) {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, [field]: value } : it)));
  }

  function removeItem(key) {
    setItems((prev) => prev.filter((it) => it.key !== key));
  }

  const subtotal = items.reduce(
    (sum, it) => sum + (parseFloat(it.priceAtPurchase) || 0) * (parseInt(it.quantity, 10) || 0),
    0
  );
  const shippingNum = parseFloat(shippingCharge) || 0;
  const discountNum = parseFloat(discountAmount) || 0;
  const totalAmount = Math.max(0, subtotal + shippingNum - discountNum);
  const advanceNum = paymentType === 'cod' ? Math.min(totalAmount, parseFloat(codAdvanceAmount) || 0) : 0;
  const codRemaining = paymentType === 'cod' ? Math.max(0, totalAmount - advanceNum) : 0;

  async function handleSubmit(e) {
    e.preventDefault();

    if (items.length === 0) {
      toast.error('Please add at least one product or custom item.');
      return;
    }

    if (initialStatus === 'shipped' && (!addAwbNow || !awbNumber.trim())) {
      toast.error('Please enter an AWB tracking number if status is Shipped.');
      return;
    }

    if (addAwbNow && courierChoice === 'other' && !otherCourierName.trim()) {
      toast.error('Please enter the courier name.');
      return;
    }

    const payload = {
      orderSource,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: customerEmail.trim() || null,
      shippingAddress: {
        line1: line1.trim(),
        line2: line2.trim() || null,
        city: city.trim(),
        state: state.trim(),
        pincode: pincode.trim(),
      },
      items: items.map((it) => ({
        productId: it.productId || null,
        productName: it.productName.trim(),
        productImage: it.productImage || '',
        quantity: parseInt(it.quantity, 10) || 1,
        priceAtPurchase: parseFloat(it.priceAtPurchase) || 0,
      })),
      shippingCharge: shippingNum,
      discountAmount: discountNum,
      paymentType,
      codAdvanceAmount: advanceNum,
      paymentRef: paymentRef.trim() || null,
      initialStatus,
      courierProvider: addAwbNow
        ? courierChoice === 'delhivery'
          ? 'delhivery'
          : otherCourierName.trim()
        : null,
      awbNumber: addAwbNow ? awbNumber.trim() : null,
      deductStock,
      notes: notes.trim() || null,
    };

    setSubmitting(true);
    try {
      const res = await ordersApi.createManual(payload);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'products'] });
      toast.success('Manual order created! Tracking link is ready to share.');
      router.push(`/admin/orders/${res.order.id}`);
    } catch (err) {
      toast.error(err?.message || 'Failed to create manual order');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <Link href="/admin/orders" className="p-1.5 hover:bg-warm-100 rounded-md">
            <ArrowLeft className="w-4 h-4 text-warm-600" />
          </Link>
          <div>
            <h1 className="text-base font-bold text-warm-900">Create Manual / WhatsApp Order</h1>
            <p className="text-[11px] text-warm-500">
              Record WhatsApp, Instagram, or phone orders cleanly and generate a customer tracking link
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid lg:grid-cols-3 gap-5">
        {/* Left 2 Columns */}
        <div className="lg:col-span-2 space-y-5">
          {/* Card 1: Order Source & Customer */}
          <section className="bg-white rounded-lg border border-warm-200 p-4 shadow-xs space-y-4">
            <h2 className="text-[13px] font-bold text-warm-900 flex items-center gap-2 border-b border-warm-100 pb-2">
              <User className="w-4 h-4 text-brand-600" />
              Customer & Source Details
            </h2>

            <div>
              <label className="block text-[10px] font-bold text-warm-600 uppercase mb-1.5">
                Order Source
              </label>
              <div className="flex flex-wrap gap-2">
                {sourceOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setOrderSource(opt.value)}
                    className={`px-3 py-1.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                      orderSource === opt.value
                        ? 'bg-warm-900 text-white border-warm-900'
                        : 'bg-white text-warm-700 border-warm-200 hover:bg-warm-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Customer Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Rahul Verma"
                  className="w-full px-3 py-2 border border-warm-200 rounded-md text-xs text-warm-900 outline-none focus:border-brand-500"
                />
              </div>

              <div>
                <PhoneInput
                  label="WhatsApp / Mobile Number *"
                  value={customerPhone}
                  onChange={(val) => setCustomerPhone(val)}
                  required
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Email Address (Optional)
                </label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="Optional — leave blank if customer ordered via WhatsApp only"
                  className="w-full px-3 py-2 border border-warm-200 rounded-md text-xs text-warm-900 outline-none focus:border-brand-500"
                />
              </div>
            </div>
          </section>

          {/* Card 2: Shipping Address */}
          <section className="bg-white rounded-lg border border-warm-200 p-4 shadow-xs space-y-3">
            <h2 className="text-[13px] font-bold text-warm-900 flex items-center gap-2 border-b border-warm-100 pb-2">
              <MapPin className="w-4 h-4 text-brand-600" />
              Delivery Address
            </h2>

            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Pincode (6 digits) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))}
                  placeholder="110001"
                  className="w-full px-3 py-2 border border-warm-200 rounded-md text-xs font-mono text-warm-900 outline-none focus:border-brand-500"
                />
                {pincodeLoading && (
                  <p className="text-[9px] text-brand-600 mt-1">Checking pincode...</p>
                )}
                {!pincodeLoading && pincodeNote && (
                  <p className="text-[9px] text-emerald-700 mt-1">{pincodeNote}</p>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">City *</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="w-full px-3 py-2 border border-warm-200 rounded-md text-xs text-warm-900 outline-none focus:border-brand-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">State *</label>
                <input
                  type="text"
                  required
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="State"
                  className="w-full px-3 py-2 border border-warm-200 rounded-md text-xs text-warm-900 outline-none focus:border-brand-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                Address Line 1 (House / Flat / Street) *
              </label>
              <input
                type="text"
                required
                value={line1}
                onChange={(e) => setLine1(e.target.value)}
                placeholder="Flat 302, Green Park Residency"
                className="w-full px-3 py-2 border border-warm-200 rounded-md text-xs text-warm-900 outline-none focus:border-brand-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                Landmark / Area (Optional)
              </label>
              <input
                type="text"
                value={line2}
                onChange={(e) => setLine2(e.target.value)}
                placeholder="Near Metro Gate 2"
                className="w-full px-3 py-2 border border-warm-200 rounded-md text-xs text-warm-900 outline-none focus:border-brand-500"
              />
            </div>
          </section>

          {/* Card 3: Order Items Selection */}
          <section className="bg-white rounded-lg border border-warm-200 p-4 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warm-100 pb-2">
              <h2 className="text-[13px] font-bold text-warm-900 flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-brand-600" />
                Select Products / Items
              </h2>
              <button
                type="button"
                onClick={addCustomItem}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-warm-200 hover:bg-warm-50 rounded text-[11px] font-semibold text-warm-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Custom Item
              </button>
            </div>

            {/* Search Catalog Products */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-warm-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Search watches/products from HodaHub catalog to add..."
                  className="w-full pl-9 pr-3 py-2 border border-warm-200 rounded-md text-xs outline-none focus:border-brand-500 bg-warm-50/40"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {searchingProducts ? (
                  <p className="text-[11px] text-warm-400 col-span-2 py-2 text-center">Searching products...</p>
                ) : searchResults.length === 0 ? (
                  <p className="text-[11px] text-warm-400 col-span-2 py-2 text-center">No catalog products matched.</p>
                ) : (
                  searchResults.map((p) => {
                    const price = Number(p.discountPrice || p.price || 0);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addCatalogProduct(p)}
                        className="flex items-center gap-2.5 p-2 rounded-md border border-warm-200 hover:border-brand-500 hover:bg-brand-50/30 text-left transition-colors cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded bg-warm-100 overflow-hidden shrink-0 flex items-center justify-center">
                          {p.images?.[0] ? (
                            <img src={p.images[0]} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-4 h-4 text-warm-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-semibold text-warm-900 truncate">{p.name}</p>
                          <div className="flex items-center gap-2 text-[10px]">
                            <span className="font-bold text-warm-900">{formatCurrency(price)}</span>
                            <span className={p.stock > 0 ? 'text-emerald-700' : 'text-red-600'}>
                              Stock: {p.stock}
                            </span>
                          </div>
                        </div>
                        <Plus className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Selected Order Items List */}
            {items.length > 0 && (
              <div className="border-t border-warm-100 pt-3 space-y-2.5">
                <p className="text-[10px] font-bold text-warm-600 uppercase">Order Line Items ({items.length})</p>
                {items.map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 p-2.5 rounded-md bg-warm-50 border border-warm-200"
                  >
                    <div className="flex-1 min-w-[160px]">
                      {item.productId ? (
                        <p className="text-xs font-semibold text-warm-900">{item.productName}</p>
                      ) : (
                        <input
                          type="text"
                          required
                          value={item.productName}
                          onChange={(e) => updateItem(item.key, 'productName', e.target.value)}
                          placeholder="Custom watch / item name *"
                          className="w-full px-2.5 py-1.5 bg-white border border-warm-200 rounded text-xs"
                        />
                      )}
                      {item.availableStock !== null && (
                        <span className="text-[9px] text-warm-500">Catalog Stock: {item.availableStock}</span>
                      )}
                    </div>

                    <div className="w-24">
                      <label className="block text-[9px] text-warm-500">Unit Price (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        value={item.priceAtPurchase}
                        onChange={(e) => updateItem(item.key, 'priceAtPurchase', e.target.value)}
                        className="w-full px-2 py-1 bg-white border border-warm-200 rounded text-xs font-mono"
                      />
                    </div>

                    <div className="w-16">
                      <label className="block text-[9px] text-warm-500">Qty</label>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        required
                        value={item.quantity}
                        onChange={(e) => updateItem(item.key, 'quantity', e.target.value)}
                        className="w-full px-2 py-1 bg-white border border-warm-200 rounded text-xs font-mono"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => removeItem(item.key)}
                      className="p-1.5 text-warm-400 hover:text-red-600 rounded cursor-pointer"
                      title="Remove item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                <label className="flex items-center gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deductStock}
                    onChange={(e) => setDeductStock(e.target.checked)}
                    className="w-3.5 h-3.5 accent-warm-900"
                  />
                  <span className="text-[11px] font-medium text-warm-700">
                    Deduct ordered quantity from product stock automatically
                  </span>
                </label>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Payment, Shipment, Summary */}
        <div className="space-y-5">
          {/* Payment & Status */}
          <section className="bg-white rounded-lg border border-warm-200 p-4 shadow-xs space-y-3">
            <h2 className="text-[13px] font-bold text-warm-900 border-b border-warm-100 pb-2">
              Payment & Pricing
            </h2>

            <div>
              <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                Payment Mode
              </label>
              <CustomSelect
                options={paymentOptions}
                value={paymentType}
                onChange={(val) => setPaymentType(val)}
              />
            </div>

            {paymentType === 'cod' && (
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  Advance Paid via UPI (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={codAdvanceAmount}
                  onChange={(e) => setCodAdvanceAmount(e.target.value)}
                  className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs font-mono"
                />
                <p className="text-[9px] text-warm-500 mt-0.5">
                  Leave 0 for full COD, or enter partial token advance received on WhatsApp.
                </p>
              </div>
            )}

            {(paymentType === 'prepaid_paid' || Number(codAdvanceAmount) > 0) && (
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                  UPI / Payment Reference (Optional)
                </label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="e.g. UPI Ref / GPay ID"
                  className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">Shipping (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={shippingCharge}
                  onChange={(e) => setShippingCharge(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-warm-200 rounded-md text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-warm-700 mb-1">Discount (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-warm-200 rounded-md text-xs font-mono"
                />
              </div>
            </div>

            <div className="border-t border-warm-100 pt-2.5 space-y-1 text-xs">
              <div className="flex justify-between text-warm-600">
                <span>Subtotal</span>
                <span>{formatCurrency(subtotal)}</span>
              </div>
              {shippingNum > 0 && (
                <div className="flex justify-between text-warm-600">
                  <span>Shipping</span>
                  <span>+{formatCurrency(shippingNum)}</span>
                </div>
              )}
              {discountNum > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span>-{formatCurrency(discountNum)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-warm-900 text-sm border-t border-warm-100 pt-1.5">
                <span>Final Total</span>
                <span>{formatCurrency(totalAmount)}</span>
              </div>
              {paymentType === 'cod' && (
                <div className="flex justify-between text-[11px] font-semibold text-amber-800 pt-0.5">
                  <span>COD Cash to Collect</span>
                  <span>{formatCurrency(codRemaining)}</span>
                </div>
              )}
            </div>
          </section>

          {/* Shipment & Status */}
          <section className="bg-white rounded-lg border border-warm-200 p-4 shadow-xs space-y-3">
            <h2 className="text-[13px] font-bold text-warm-900 flex items-center gap-1.5 border-b border-warm-100 pb-2">
              <Truck className="w-4 h-4 text-brand-600" />
              Fulfillment & Tracking
            </h2>

            <div>
              <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                Initial Order Status
              </label>
              <CustomSelect
                options={initialStatusOptions}
                value={initialStatus}
                onChange={(val) => {
                  setInitialStatus(val);
                  if (val === 'shipped') setAddAwbNow(true);
                }}
              />
            </div>

            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={addAwbNow}
                onChange={(e) => setAddAwbNow(e.target.checked)}
                className="w-3.5 h-3.5 accent-warm-900"
              />
              <span className="text-[11px] font-semibold text-warm-800">
                Enter Delhivery / Courier AWB Number now
              </span>
            </label>

            {addAwbNow && (
              <div className="space-y-2.5 pt-1 bg-warm-50 p-3 rounded-md border border-warm-200">
                <div>
                  <label className="block text-[10px] font-semibold text-warm-700 mb-1">Courier</label>
                  <CustomSelect
                    options={courierOptions}
                    value={courierChoice}
                    onChange={(val) => setCourierChoice(val)}
                  />
                </div>
                {courierChoice === 'other' && (
                  <div>
                    <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                      Courier Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={otherCourierName}
                      onChange={(e) => setOtherCourierName(e.target.value)}
                      placeholder="e.g. Blue Dart, DTDC"
                      className="w-full px-2.5 py-1.5 bg-white border border-warm-200 rounded text-xs"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                    AWB / Tracking Number *
                  </label>
                  <input
                    type="text"
                    required={addAwbNow}
                    value={awbNumber}
                    onChange={(e) => setAwbNumber(e.target.value)}
                    placeholder="e.g. 64872710000092"
                    className="w-full px-2.5 py-1.5 bg-white border border-warm-200 rounded text-xs font-mono"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-semibold text-warm-700 mb-1">
                Order Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Customer asked for gift box / morning delivery"
                className="w-full px-3 py-1.5 border border-warm-200 rounded-md text-xs resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-warm-900 hover:bg-warm-800 text-white rounded-md text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{submitting ? 'Creating Order...' : 'Create Order & Get Tracking Link'}</span>
            </button>
          </section>
        </div>
      </form>
    </div>
  );
}
