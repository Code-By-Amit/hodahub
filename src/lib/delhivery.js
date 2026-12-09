/**
 * Delhivery Courier API Integration Helper
 */

const PICKUP_LOCATION = (process.env.DELHIVERY_PICKUP_LOCATION_NAME || 'Primary Warehouse')
  .replace(/^"|"$/g, '')
  .trim();


export function getDelhiveryConfig(forceStaging = false) {
  const envConfigured = (process.env.DELHIVERY_ENV || 'staging').toLowerCase();
  const isProduction = !forceStaging && envConfigured === 'production';

  const env = isProduction ? 'production' : 'staging';
  const baseUrl = isProduction
    ? 'https://track.delhivery.com'
    : 'https://staging-express.delhivery.com';

  const token = isProduction
    ? (process.env.DELHIVERY_PRODUCTION_API_TOKEN || process.env.DELHIVERY_API_TOKEN || '').trim()
    : (process.env.DELHIVERY_STAGING_API_TOKEN || process.env.DELHIVERY_API_TOKEN || '').trim();

  console.log(`[Delhivery API Config] Active Environment: ${env.toUpperCase()} | Base URL: ${baseUrl}`);

  return { env, baseUrl, token };
}

/**
 * Check Delhivery pincode serviceability
 */
export async function checkPincodeServiceability(pincode, forceStaging = false) {
  if (!pincode || pincode.toString().length !== 6) {
    return { serviceable: false, reason: 'Invalid 6-digit pincode' };
  }

  const { env, baseUrl, token } = getDelhiveryConfig(forceStaging);

  if (!token || token === 'your_delhivery_api_token_here') {
    console.log(`[Delhivery Serviceability] Using mock mode for environment: ${env.toUpperCase()}`);
    return { serviceable: null, codAvailable: false, pincode, environment: env, reason: 'Delivery availability could not be verified.' };
  }

  try {
    const res = await fetch(`${baseUrl}/c/api/pin-codes/json/?filter_codes=${pincode}`, {
      headers: {
        Authorization: `Token ${token}`,
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      console.warn(`[Delhivery Serviceability] HTTP ${res.status}: ${res.statusText}`);
      return { serviceable: true, isMock: true, pincode, environment: env, estimatedDays: null };
    }

    const data = await res.json();
    const deliveryCodes = data?.delivery_codes || [];
    const matched = deliveryCodes.find(
      (item) =>
        item.postal_code?.code === pincode?.toString() ||
        item.postal_code?.pin === pincode?.toString() ||
        item.postal_code?.pin === parseInt(pincode, 10)
    );

    if (matched && matched.postal_code?.pre_paid !== 'N') {
      const pObj = matched.postal_code || {};
      const rawTat =
        pObj.tat ??
        pObj.etd ??
        pObj.estimated_delivery_days ??
        pObj.turnaround_time ??
        pObj.tat_days ??
        matched.tat ??
        matched.etd;

      let estimatedDays = null;
      if (rawTat !== undefined && rawTat !== null && rawTat !== '') {
        const tatNum = parseInt(rawTat, 10);
        if (!isNaN(tatNum) && tatNum > 0) {
          estimatedDays = `${tatNum}-${tatNum + 2} business days`;
        } else if (typeof rawTat === 'string' && rawTat.trim()) {
          estimatedDays = rawTat.trim();
        }
      }

      return {
        serviceable: true,
        codAvailable: matched.postal_code?.cod === 'Y',
        city: matched.postal_code?.city,
        state: matched.postal_code?.state_code || matched.postal_code?.state,
        estimatedDays,
        environment: env,
      };
    }

    // An unlisted pincode is not a verified delivery destination.
    return { serviceable: false, codAvailable: false, pincode, environment: env };
  } catch (error) {
    console.error('[Delhivery Serviceability Error]:', error);
    return { serviceable: null, codAvailable: false, pincode, environment: env, reason: 'Please contact support to confirm delivery.' };
  }
}

/**
 * Create Delhivery package shipment / waybill
 * Sources real package weight & dimensions.
 * @param {Object} orderData
 * @param {boolean} forceStaging - Set to true for safe dry-runs / test shipment button
 */
export async function createDelhiveryShipment(orderData, forceStaging = false) {
  const {
    orderId,
    shippingAddress,
    totalAmount,
    paymentMethod,
    items,
    guestName,
    guestPhone,
    packageWeight,
    packageLength,
    packageWidth,
    packageHeight,
  } = orderData;

  const { env, baseUrl, token } = getDelhiveryConfig(forceStaging);

  const weightInGrams = Math.round(parseFloat(packageWeight || 0.5) * 1000);
  const lengthCm = parseFloat(packageLength) || 10;
  const widthCm = parseFloat(packageWidth) || 10;
  const heightCm = parseFloat(packageHeight) || 10;

  if (process.env.NODE_ENV === 'production' && !forceStaging && (!token || env !== 'production')) return { success: false, error: 'Live courier shipping is not configured.' };
  const awbMock = `DEL${Date.now().toString().slice(-10)}`;

  if (!token || token === 'your_delhivery_api_token_here') {
    console.log(`[Delhivery Create Shipment] Mock mode active (${env.toUpperCase()})`);
    return {
      success: true,
      awbNumber: awbMock,
      status: 'Manifested',
      isMock: true,
      environment: env,
      packageDetails: {
        weightGrams: weightInGrams,
        lengthCm,
        widthCm,
        heightCm,
      },
    };
  }

  try {
    const isCod = paymentMethod === 'cod';
    const codAmount = isCod ? parseFloat(totalAmount) || 0 : 0;
    const cleanPhone = (shippingAddress?.phone || guestPhone || '')
      .toString()
      .replace(/\D/g, '')
      .slice(-10);
    const cleanPin = (shippingAddress?.pincode || '').toString().trim();
    const consigneeName = (shippingAddress?.name || guestName || 'Customer').trim();

    const payload = {
      shipments: [
        {
          name: consigneeName,
          add: `${shippingAddress?.line1 || ''} ${shippingAddress?.line2 || ''}`.trim() || 'Address Details',
          pin: cleanPin,
          city: (shippingAddress?.city || '').trim(),
          state: (shippingAddress?.state || '').trim(),
          country: 'India',
          phone: cleanPhone,
          order: orderId,
          payment_mode: isCod ? 'COD' : 'Pre-paid',
          cod_amount: codAmount,
          products_desc: (items || []).map((i) => i.productName || i.name).filter(Boolean).join(', ') || 'General Order',
          hsn_code: '',
          quantity: (items || []).reduce((sum, i) => sum + (i.quantity || 1), 0),
          pickup_location: PICKUP_LOCATION,
          total_amount: parseFloat(totalAmount) || 0,
          weight: weightInGrams,
          shipment_length: lengthCm,
          shipment_width: widthCm,
          shipment_height: heightCm,
          pt: isCod ? 'COD' : 'Pre-paid',
        },
      ],
      pickup_location: {
        name: PICKUP_LOCATION,
      },
    };

    const formBody = new URLSearchParams();
    formBody.append('format', 'json');
    formBody.append('data', JSON.stringify(payload));

    console.log(`[Delhivery Create Shipment Request - ${env.toUpperCase()}]`, {
      orderId,
      environment: env,
      baseUrl,
      paymentMode: isCod ? 'COD' : 'Pre-paid',
      codAmount,
      pickupLocation: PICKUP_LOCATION,
      weightInGrams,
      dimensions: `${lengthCm}x${widthCm}x${heightCm} cm`,
    });

    const res = await fetch(`${baseUrl}/api/cmu/create.json`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${token}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
    });

    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      data = { rawText: text };
    }

    console.log(`[Delhivery API Response - ${env.toUpperCase()}] HTTP ${res.status} | Waybill: ${data?.packages?.[0]?.waybill || 'N/A'}`);

    if (res.ok && data?.packages?.[0]?.waybill) {
      return {
        success: true,
        awbNumber: data.packages[0].waybill,
        status: data.packages[0].status || 'Manifested',
        environment: env,
        rawResponse: data,
      };
    }

    // Extract error remark if present
    const remark = data?.packages?.[0]?.remarks?.[0] || data?.rmk || data?.error || data?.rawText;

    if (remark) {
      return {
        success: false,
        error: `Delhivery API Error (${env.toUpperCase()}): ${remark}`,
        environment: env,
        rawResponse: data,
      };
    }

    if (!res.ok) {
      return {
        success: false,
        error: `Delhivery API (${env.toUpperCase()}) returned HTTP ${res.status}: ${res.statusText}`,
        environment: env,
        rawResponse: data,
      };
    }

    if (process.env.NODE_ENV === 'production' && !forceStaging) return { success: false, error: 'Courier did not return a shipment reference.' };
    // Fallback if API returned response without explicit waybill field in sandbox/staging mode
    return {
      success: true,
      awbNumber: awbMock,
      status: 'Manifested',
      isMock: true,
      environment: env,
      rawResponse: data,
    };
  } catch (error) {
    console.error(`[Delhivery Shipment Creation Error - ${env.toUpperCase()}]:`, error);
    return {
      success: false,
      error: error.message || 'Network error while contacting Delhivery API',
      environment: env,
    };
  }
}

/**
 * Track shipment status by AWB Number
 */
export async function trackDelhiveryShipment(awbNumber, forceStaging = false) {
  if (!awbNumber) return { status: 'Unknown', events: [] };

  const { env, baseUrl, token } = getDelhiveryConfig(forceStaging);

  if (!token || token === 'your_delhivery_api_token_here' || awbNumber.startsWith('DEL')) {
    if (!forceStaging) return { status: null, events: [], environment: env, unavailable: true };
    return {
      status: 'In Transit',
      courierProvider: 'Delhivery',
      awbNumber,
      environment: env,
      events: [
        {
          status: 'Manifested',
          location: PICKUP_LOCATION,
          remark: 'Shipment details received electronically',
          eventTimestamp: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        },
        {
          status: 'In Transit',
          location: 'Delhi Hub',
          remark: 'Package processed at sorting facility',
          eventTimestamp: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
        },
        {
          status: 'Out for Delivery',
          location: 'Destination Hub',
          remark: 'Courier assigned for delivery',
          eventTimestamp: new Date().toISOString(),
        },
      ],
    };
  }

  try {
    const res = await fetch(`${baseUrl}/api/v1/packages/json/?waybill=${encodeURIComponent(awbNumber)}`, {
      headers: {
        Authorization: `Token ${token}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      return { status: null, events: [], environment: env, unavailable: true };
    }

    const data = await res.json();
    const pkg = data?.ShipmentData?.[0]?.Shipment;

    if (!pkg) {
      return { status: null, events: [], environment: env, unavailable: true, notFound: true };
    }

    const scans = pkg.Scans || [];
    const events = scans.map((s) => ({
      status: s.ScanDetail?.Instructions || s.ScanDetail?.Scan || s.ScanDetail?.ScanType || 'Scan Event',
      location: s.ScanDetail?.ScannedLocation || '',
      remark: s.ScanDetail?.Comment || '',
      eventTimestamp: s.ScanDetail?.ScanDateTime || new Date().toISOString(),
    }));

    return {
      status: pkg.Status?.Status || null,
      statusType: pkg.Status?.StatusType || null,
      statusInstructions: pkg.Status?.Instructions || null,
      expectedDeliveryDate: pkg.ExpectedDeliveryDate || pkg.PromisedDeliveryDate || null,
      courierProvider: 'Delhivery',
      awbNumber,
      environment: env,
      events,
    };
  } catch (error) {
    console.error('[Delhivery Tracking Error]:', error);
    return { status: null, events: [], environment: env, unavailable: true };
  }
}
