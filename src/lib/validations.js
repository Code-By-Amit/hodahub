import { z } from 'zod';

const phoneRegex = /^(?:\+?91|0)?[6-9][0-9]{9}$/;
const phoneValidation = z
  .string()
  .refine((val) => !val || phoneRegex.test(val), {
    message: 'Must be a valid 10-digit Indian mobile number (e.g. 9876543210)',
  })
  .optional()
  .nullable();

export function getZodErrorMessage(error, fallback = 'Invalid request data') {
  if (!error) return fallback;
  const issues = error.issues || error.errors;
  return issues?.[0]?.message || fallback;
}

// --- Auth Validations ---
export const signupSchema = z.object({
  name: z.string().max(255).optional().nullable(),
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  phone: phoneValidation,
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const verifyOtpSchema = z.object({
  email: z.string().email('Invalid email address'),
  otp: z.string().length(6, 'OTP must be 6 digits'),
});

export const resendOtpSchema = z.object({
  email: z.string().email('Invalid email address'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address'),
});

export const resetPasswordSchema = z.object({
  email: z.string().email('Invalid email address'),
  otp: z.string().length(6, 'OTP must be 6 digits'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
});

// --- Profile & Address ---
export const updateProfileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(255).optional().nullable(),
  phone: phoneValidation,
  avatarUrl: z.string().url().optional().nullable().or(z.literal('')),
});

export const addressSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(255),
  label: z.string().max(100).optional().nullable(),
  line1: z.string().min(1, 'Address line 1 is required'),
  line2: z.string().optional().nullable(),
  city: z.string().min(1, 'City is required'),
  state: z.string().min(1, 'State is required'),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be a 6-digit number'),
  phone: phoneValidation,
});

// --- Products & Categories ---
export const productSchema = z.object({
  name: z.string().min(1, 'Product name is required').max(500),
  slug: z.string().min(1, 'Slug is required').max(500),
  description: z.string().optional().nullable(),
  brand: z
    .string()
    .trim()
    .max(60, 'Brand name cannot exceed 60 characters')
    .optional()
    .nullable()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : null)),
  price: z.coerce.number().positive('Price must be greater than 0'),
  discountPrice: z.coerce.number().positive('Discount price must be greater than 0').optional().nullable(),
  categoryId: z.string().uuid('Category selection is required'),
  brandId: z.string().uuid('Invalid brand ID').optional().nullable(),
  stock: z.coerce.number().int('Stock must be an integer').min(0, 'Stock cannot be negative'),
  isOutOfStock: z.boolean().default(false),
  images: z.array(z.string().url()).default([]),
  specifications: z
    .array(
      z.object({
        label: z.string().optional().default(''),
        value: z.string().optional().default(''),
      })
    )
    .optional()
    .default([]),
  productLink: z
    .string()
    .trim()
    .optional()
    .nullable()
    .or(z.literal(''))
    .transform((val) => {
      if (!val || val.trim().length === 0) return null;
      let trimmed = val.trim();
      if (!/^https?:\/\//i.test(trimmed)) {
        trimmed = `https://${trimmed}`;
      }
      return trimmed;
    })
    .refine(
      (val) => {
        if (val === null || val === undefined) return true;
        try {
          new URL(val);
          return true;
        } catch {
          return false;
        }
      },
      { message: 'Please enter a valid URL' }
    ),
  isActive: z.boolean().default(true),
  showOnHome: z.boolean().default(true),
  codAvailable: z.boolean().default(true),
  isBestSeller: z.boolean().default(false),
  addonIds: z.array(z.string().uuid()).optional().default([]),
  addonLinks: z
    .array(
      z.object({
        addonId: z.string().uuid('Invalid add-on ID'),
        priceOverride: z.coerce.number().min(0).optional().nullable(),
        isFreeOverride: z.boolean().optional().nullable(),
      })
    )
    .optional(),
});

export const productStatusToggleSchema = z.object({
  isActive: z.boolean().optional(),
  showOnHome: z.boolean().optional(),
  isOutOfStock: z.boolean().optional(),
});

export const productAddonSchema = z.object({
  name: z.string().min(1, 'Add-on name is required').max(255),
  price: z.coerce.number().min(0, 'Price cannot be negative').default(0),
  isFree: z.boolean().default(false),
  imageUrl: z.string().url().optional().nullable().or(z.literal('')),
  isActive: z.boolean().default(true),
});

export const categorySchema = z.object({
  name: z.string().min(1, 'Category name is required').max(255),
  slug: z.string().min(1, 'Slug is required').max(255),
  imageUrl: z.string().url('Please enter a valid image URL').optional().nullable().or(z.literal('')),
  parentIds: z.array(z.string().uuid()).max(10, 'A category cannot have more than 10 parent categories').optional().default([]),
  sortOrder: z.coerce.number().int().default(0).optional(),
});

export const brandSchema = z.object({
  name: z.string().min(1, 'Brand name is required').max(255),
  slug: z.string().min(1, 'Slug is required').max(255),
  logoUrl: z.string().url().optional().nullable().or(z.literal('')),
  sortOrder: z.coerce.number().int('Display order must be a whole number').min(0).max(9999).default(0),
});

export const couponSchema = z.object({
  code: z.string().min(1, 'Coupon code is required').max(50),
  type: z.enum(['flat', 'percent']),
  value: z.coerce.number().positive('Value must be greater than 0'),
  usageLimit: z.number().int().positive().nullable().optional(),
  perCustomerLimit: z.number().int().positive().nullable().optional(),
  minOrderAmount: z.coerce.number().min(0, 'Minimum order amount cannot be negative').default(0),
  expiresAt: z.string().optional().nullable(),
  isActive: z.boolean().default(true),
}).refine((coupon) => coupon.type !== 'percent' || coupon.value <= 100, { path: ['value'], message: 'Percentage discount cannot exceed 100' });

// --- Reviews ---
export const reviewSchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional().nullable(),
    comment: z.string().max(2000).optional().nullable(),
    imageUrl: z.string().url().optional().nullable().or(z.literal('')),
    mediaUrls: z.array(z.string().url()).max(5, 'Maximum 5 media attachments allowed').optional().default([]),
  })
  .refine(
    (data) => (data.rating && data.rating >= 1 && data.rating <= 5) || (data.comment && data.comment.trim().length > 0),
    { message: 'Please provide either a star rating or a review comment.' }
  );

export const adminReviewSchema = z
  .object({
    productId: z.string().uuid('Invalid product ID'),
    userName: z.string().min(1, 'Author display name is required').max(255),
    rating: z.number().int().min(1).max(5).optional().nullable(),
    comment: z.string().max(2000).optional().nullable(),
    mediaUrls: z.array(z.string().url()).max(5, 'Maximum 5 media attachments allowed').optional().default([]),
  })
  .refine(
    (data) => (data.rating && data.rating >= 1 && data.rating <= 5) || (data.comment && data.comment.trim().length > 0),
    { message: 'Please provide either a star rating or a review comment.' }
  );

// --- Orders & Checkout ---
export const orderItemInputSchema = z.object({
  productId: z.string().uuid('Invalid product ID'),
  quantity: z.number().int().positive('Quantity must be at least 1'),
  selectedAddonId: z.string().uuid('Invalid add-on ID').optional().nullable(),
  selectedAddon: z
    .object({
      addonId: z.string().uuid('Invalid add-on ID'),
      quantity: z.number().int().positive().default(1),
    })
    .optional()
    .nullable(),
  selectedAddonIds: z.array(z.string().uuid()).optional(),
  selectedAddons: z
    .array(
      z.object({
        addonId: z.string().uuid('Invalid add-on ID'),
        quantity: z.number().int().positive().default(1),
      })
    )
    .optional(),
});

export const createOrderSchema = z.object({
  items: z.array(orderItemInputSchema).min(1, 'Cart cannot be empty').max(100, 'Maximum 100 cart lines'),
  checkoutKey: z.string().uuid().optional(),
  expectedTotal: z.number().finite().nonnegative().optional(),
  addressId: z.string().uuid('Invalid address ID').optional().nullable(),
  paymentMethod: z.enum(['razorpay', 'cod']).default('razorpay'),
  couponCode: z.string().max(50).optional().nullable(),
  isGuest: z.boolean().optional(),
  guestName: z.string().max(255).optional().nullable(),
  guestEmail: z.string().email('Invalid email address').optional().nullable(),
  guestPhone: phoneValidation,
  shippingAddress: z
    .object({
      name: z.string().trim().min(1).max(255).optional(),
      line1: z.string().min(1, 'Address line 1 is required'),
      line2: z.string().optional().nullable(),
      city: z.string().min(1, 'City is required'),
      state: z.string().min(1, 'State is required'),
      pincode: z.string().regex(/^\d{6}$/, 'Pincode must be a 6-digit number'),
      phone: phoneValidation,
    })
    .optional()
    .nullable(),
  tracking: z.object({
    consent: z.literal('granted').optional(),
    fbp: z.string().max(200).optional(),
    fbc: z.string().max(300).optional(),
    sourceUrl: z.string().url().max(500).optional(),
  }).optional().nullable(),
});

export const cancelOrderSchema = z.object({
  reason: z.string().min(3, 'Please provide a reason for cancellation').max(1000),
});

export const returnOrderSchema = z.object({
  reason: z.string().min(3, 'Please provide a reason for return').max(1000),
  evidenceUrl: z.string().url('Provide a shareable link to the unboxing video').max(2048).refine((value) => value.startsWith('https://'), 'Use a secure HTTPS video link'),
});

export const adminOrderActionSchema = z.object({
  action: z.enum(['approve_cancel', 'reject_cancel', 'approve_return', 'reject_return', 'update_status', 'update_payment_status']),
  status: z.enum(['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled']).optional(),
  paymentStatus: z.enum(['pending', 'paid', 'failed', 'refunded']).optional(),
  reason: z.string().optional(),
});

export const packOrderSchema = z.object({
  packageWeight: z.coerce.number().positive('Package weight must be greater than 0 kg'),
  packageLength: z.coerce.number().positive('Package length must be greater than 0 cm'),
  packageWidth: z.coerce.number().positive('Package width must be greater than 0 cm'),
  packageHeight: z.coerce.number().positive('Package height must be greater than 0 cm'),
});

// --- Store Settings & Contact ---
export const storeSettingsSchema = z.object({
  storeName: z.string().min(1).max(255).default('HodaHub'),
  contactEmail: z.string().email().optional().nullable().or(z.literal('')),
  contactPhone: phoneValidation,
  whatsappNumber: phoneValidation,
  address: z.string().max(1000).optional().nullable().or(z.literal('')),
  businessHours: z.string().max(255).optional().nullable().or(z.literal('')),
  instagramUrl: z.string().url().optional().nullable().or(z.literal('')),
  facebookUrl: z.string().url().optional().nullable().or(z.literal('')),
  twitterUrl: z.string().url().optional().nullable().or(z.literal('')),
  youtubeUrl: z.string().url().optional().nullable().or(z.literal('')),
  codEnabled: z.boolean().default(true),
  shippingFee: z.coerce.number().min(0).default(0),
  minFreeShipping: z.coerce.number().min(0).default(50),
  codAdvanceAmount: z.coerce.number().min(0).default(99),
  orderExpirationMinutes: z.coerce.number().int().min(1).max(1440).default(15),
  maxOtpRequestsPerDay: z.coerce.number().int().min(1).max(50).default(4),
  otpResendCooldownSeconds: z.coerce.number().int().min(5).max(600).default(45),
});

export const contactSchema = z.object({
  name: z.string().min(2, 'Name is required').max(255),
  email: z.string().email('Invalid email address'),
  subject: z.string().min(2, 'Subject is required').max(255),
  message: z.string().min(5, 'Message must be at least 5 characters').max(5000),
});

// --- Happy Customers (Customer Screenshot Gallery) ---
const customerImageExtension = /^https?:\/\/[^\s]+\.(jpe?g|png|webp)([?#][^\s]*)?$/i;

const customerImageUrl = z
  .string()
  .trim()
  .min(1, 'Screenshot image is required')
  .max(2048, 'Image URL is too long')
  .refine((val) => customerImageExtension.test(val), {
    message: 'Only JPEG, PNG, or WebP images are supported',
  });

const customerCaption = z.string().trim().max(500, 'Caption cannot exceed 500 characters').optional().nullable().or(z.literal(''));

const customerSortOrder = z.coerce.number().int('Display order must be a whole number').min(0).max(9999);

export const happyCustomerSchema = z.object({
  imageUrl: customerImageUrl,
  caption: customerCaption,
  isActive: z.boolean().default(true),
  sortOrder: customerSortOrder.default(0),
});

// Partial updates (publish toggle, reorder) must never fall back to the create defaults.
export const happyCustomerUpdateSchema = z.object({
  imageUrl: customerImageUrl.optional(),
  caption: customerCaption,
  isActive: z.boolean().optional(),
  sortOrder: customerSortOrder.optional(),
});

// --- Brands ---
export const brandQuerySchema = z.object({
  q: z.string().max(100).optional(),
  page: z.string().optional(),
  limit: z.string().optional(),
  category: z.string().optional(),
  search: z.string().optional(),
});

export const brandParamSchema = z.object({
  slug: z.string().min(1, 'Slug is required'),
});

export const brandDetailQuerySchema = z.object({
  category: z.string().trim().max(100).optional(),
  view: z.enum(['all']).optional(),
  page: z.string().optional(),
  limit: z.string().optional(),
});

// --- Manual / WhatsApp Admin Order Creation ---
export const manualAdminOrderItemSchema = z.object({
  productId: z.string().uuid('Invalid product ID').optional().nullable(),
  productName: z.string().trim().min(1, 'Product name is required').max(500),
  productImage: z.string().url().optional().nullable().or(z.literal('')),
  quantity: z.coerce.number().int().positive('Quantity must be at least 1').max(500),
  priceAtPurchase: z.coerce.number().min(0, 'Unit price cannot be negative'),
});

export const manualAdminOrderSchema = z
  .object({
    orderSource: z.enum(['whatsapp', 'instagram', 'phone', 'manual']).default('whatsapp'),
    customerName: z.string().trim().min(1, 'Customer name is required').max(255),
    customerPhone: z
      .string()
      .trim()
      .refine((val) => /^(?:\+?91|0)?[6-9][0-9]{9}$/.test(val.replace(/[\s-]/g, '')), {
        message: 'Enter a valid 10-digit Indian mobile number',
      }),
    customerEmail: z.string().trim().email('Invalid email address').optional().nullable().or(z.literal('')),
    shippingAddress: z.object({
      line1: z.string().trim().min(1, 'Address line 1 is required').max(500),
      line2: z.string().trim().max(500).optional().nullable().or(z.literal('')),
      city: z.string().trim().min(1, 'City is required').max(100),
      state: z.string().trim().min(1, 'State is required').max(100),
      pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be a 6-digit number'),
    }),
    items: z.array(manualAdminOrderItemSchema).min(1, 'Add at least one item').max(50),
    shippingCharge: z.coerce.number().min(0, 'Shipping fee cannot be negative').default(0),
    discountAmount: z.coerce.number().min(0, 'Discount cannot be negative').default(0),
    paymentType: z.enum(['cod', 'prepaid_paid', 'prepaid_pending']).default('cod'),
    codAdvanceAmount: z.coerce.number().min(0).default(0),
    paymentRef: z.string().trim().max(255).optional().nullable().or(z.literal('')),
    initialStatus: z.enum(['pending', 'confirmed', 'packed', 'shipped']).default('confirmed'),
    courierProvider: z.string().trim().max(50).optional().nullable().or(z.literal('')),
    awbNumber: z
      .string()
      .trim()
      .max(100)
      .refine((val) => !val || /^[a-zA-Z0-9-]+$/.test(val), {
        message: 'AWB must contain only letters, numbers, or hyphens',
      })
      .optional()
      .nullable()
      .or(z.literal('')),
    deductStock: z.boolean().default(true),
    notes: z.string().trim().max(1000).optional().nullable().or(z.literal('')),
  })
  .refine(
    (data) => data.initialStatus !== 'shipped' || Boolean(data.awbNumber && data.awbNumber.trim()),
    {
      path: ['awbNumber'],
      message: 'AWB number is required if initial status is Shipped',
    }
  );

// --- Tracker Page Product Showcase Settings ---
export const trackerShowcaseSchema = z.object({
  isEnabled: z.boolean().default(true),
  mode: z.enum(['auto', 'manual', 'hybrid']).default('hybrid'),
  autoStrategy: z.enum(['smart_mix', 'best_sellers', 'most_ordered', 'latest', 'random_top']).default('smart_mix'),
  badgeText: z.string().trim().min(1, 'Badge text is required').max(120),
  heading: z.string().trim().min(1, 'Heading is required').max(255),
  subheading: z.string().trim().max(500).optional().default(''),
  ctaLabel: z.string().trim().max(80).optional().default('Visit Full Store'),
  ctaUrl: z
    .string()
    .trim()
    .max(255)
    .refine((val) => !val || val.startsWith('/') || val.startsWith('https://'), {
      message: 'CTA URL must start with / or https://',
    })
    .optional()
    .default('/products'),
  categoryId: z.string().uuid('Invalid category ID').optional().nullable().or(z.literal('')),
  maxItems: z.coerce.number().int().min(2).max(20).default(8),
  manualProductIds: z.array(z.string().uuid('Invalid product ID')).max(24).default([]),
});



