import dotenv from 'dotenv';
import { MongoClient, type Db, ObjectId } from 'mongodb';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import {
  emitAccountSuspended,
  emitAccountActivated,
  emitPaymentApproved,
  emitPaymentRejected,
  emitSubscriptionActivated,
  emitSubscriptionUpdated,
  emitSubscriptionExpired,
  emitUserSuspended,
  emitUserActivated,
  emitUserUpdated,
} from './socket.ts';
import { cache } from './cache.ts';

dotenv.config({ override: true });

const RAW_MONGODB_URI = process.env.MONGODB_URI || '';

export function parseMongoConfig(rawUri: string, defaultDb = 'poset'): { uri: string; dbName: string } {
  let uri = (rawUri || '').trim();
  if (!uri) return { uri: '', dbName: defaultDb };

  let dbName = process.env.MONGODB_DB_NAME || defaultDb;

  // Handle format: mongodb+srv://...net/?appName=Cluster0/shopdb
  if (uri.includes('/?appName=') && uri.includes('/')) {
    const parts = uri.split('/?');
    if (parts.length === 2 && parts[1].includes('/')) {
      const sub = parts[1].split('/');
      const query = sub[0];
      const specifiedDb = sub.slice(1).join('/');
      if (specifiedDb) {
        dbName = specifiedDb;
        uri = `${parts[0]}/${specifiedDb}?${query}`;
      }
    }
  } else {
    try {
      const proto = uri.startsWith('mongodb+srv://') ? 'mongodb+srv://' : 'mongodb://';
      const dummy = uri.replace(proto, 'http://');
      const parsed = new URL(dummy);
      const pathDb = parsed.pathname.replace(/^\//, '').trim();
      if (pathDb) {
        dbName = pathDb;
      }
    } catch {}
  }

  return { uri, dbName };
}

const { uri: MONGODB_URI, dbName: DB_NAME } = parseMongoConfig(RAW_MONGODB_URI);

export function buildIdQuery(id: string | any) {
  if (!id) return { _id: id };
  const strId = id.toString();
  if (ObjectId.isValid(strId) && strId.length === 24) {
    try {
      const objId = new ObjectId(strId);
      return { $or: [{ _id: strId }, { _id: objId }] };
    } catch {
      return { _id: strId };
    }
  }
  return { _id: strId };
}

export function buildStoreQuery(storeId: string | any) {
  if (!storeId) return { storeId };
  const strId = storeId.toString();
  if (ObjectId.isValid(strId) && strId.length === 24) {
    try {
      const objId = new ObjectId(strId);
      return { $or: [{ storeId: strId }, { storeId: objId }] };
    } catch {
      return { storeId: strId };
    }
  }
  return { storeId: strId };
}

export function escapeRegex(text: string): string {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

export function normalizeBdPhone(raw?: string): string {
  const cleaned = (raw || '').trim().replace(/[\s\-()]/g, '');
  if (!cleaned || cleaned.toUpperCase() === 'N/A') return '';
  if (cleaned.startsWith('+8801') && cleaned.length === 14) {
    return '0' + cleaned.slice(4);
  }
  if (cleaned.startsWith('8801') && cleaned.length === 13) {
    return '0' + cleaned.slice(3);
  }
  return cleaned;
}

export function normalizeDoc<T>(doc: any): T {
  if (!doc) return doc;
  const normalized = { ...doc };
  if (doc._id) {
    normalized._id = doc._id.toString();
    normalized.id = doc._id.toString();
  }
  if (doc.storeId) {
    normalized.storeId = doc.storeId.toString();
  }
  if (doc.ownerId) {
    normalized.ownerId = doc.ownerId.toString();
  }
  if (doc.createdAt instanceof Date) {
    normalized.createdAt = doc.createdAt.toISOString();
  }
  if (doc.updatedAt instanceof Date) {
    normalized.updatedAt = doc.updatedAt.toISOString();
  }
  if (doc.timestamp instanceof Date) {
    normalized.timestamp = doc.timestamp.toISOString();
  }
  return normalized as T;
}

export interface StoreSubscription {
  status: 'active' | 'trial' | 'expired' | 'suspended' | 'pending' | 'cancelled';
  plan: 'Free' | 'Standard' | string;
  planId?: string;
  subscriptionStatus?: 'active' | 'expired' | 'suspended' | 'pending' | 'cancelled';
  startDate: string;
  expiryDate: string;
  endDate?: string;
  billingCycle: '14_days' | 'monthly' | 'yearly';
  amount: number;
  staffLimit?: number;
  productLimit?: number;
  customerLimit?: number;
  monthlySalesLimit?: number;
  retentionDays?: number;
  features?: string[];
  lastPaymentId?: string;
  paymentStatus?: 'pending' | 'approved' | 'rejected' | 'free';
  transactionReference?: string;
  customLimits?: boolean;
  createdAt?: string;
  updatedAt?: string;
  downgradedAt?: string;
  downgradedFrom?: string;
  expiryWarningSentFor?: string;
}

export interface StoreDoc {
  _id: string;
  id?: string;
  ownerId: string;
  name: string;
  branch: string;
  tagline: string;
  phone: string;
  address: string;
  currency: string;
  timezone?: string;
  taxRate: number;
  receiptFooter: string;
  printerSize: '80mm' | '58mm' | 'A4';
  storeType: 'grocery' | 'fashion' | 'electronics' | 'pharmacy' | 'restaurant' | 'general' | string;
  status: 'active' | 'suspended';
  suspendReason?: string;
  suspendedAt?: string;
  subscription: StoreSubscription;
  features?: Record<string, boolean>;
  createdAt?: string;
  updatedAt?: string;
  __v?: number;
}

export type UserRole = 'SuperAdmin' | 'Admin' | 'Owner' | 'Manager' | 'Cashier' | string;

export interface UserDoc {
  _id: string;
  id?: string;
  storeId: string;
  name: string;
  email: string;
  passwordHash?: string;
  password?: string;
  pinHash?: string;
  pin?: string;
  role: UserRole;
  permissions: string[];
  phone?: string;
  altPhone?: string;
  nid?: string;
  address?: string;
  extraInfo?: string;
  status: 'active' | 'suspended' | 'inactive';
  createdAt: string;
  lastLogin?: string;
  __v?: number;
}

export interface CategoryDoc {
  _id: string;
  storeId: string;
  name: string;
  createdAt: string;
}

export interface ProductDoc {
  _id: string;
  storeId: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  storeType: 'grocery' | 'fashion' | 'electronics' | 'all';
  costPrice: number;
  price: number;
  stock: number;
  lowStockThreshold: number;
  unit: string;
  iconType: string;
  color: string;
  isArchived?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SaleAdjustmentReturnedItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  refundAmount: number;
  costRecovered?: number;
}

export interface SaleAdjustmentExchangeItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  costPrice?: number;
}

export interface SaleAdjustmentRecord {
  id: string;
  type: 'full_refund' | 'partial_refund' | 'exchange';
  createdAt: string;
  cashierName: string;
  note?: string;
  returnedItems: SaleAdjustmentReturnedItem[];
  returnSubtotal: number;
  returnAmount: number;
  taxReversed?: number;
  discountReversed?: number;
  costRecovered?: number;
  profitReversed?: number;
  dueReversed?: number;
  becameFullyRefunded?: boolean;
  exchangeItems?: SaleAdjustmentExchangeItem[];
  exchangeSubtotal?: number;
  netDifference?: number;
  settlementMethod?: 'Cash' | 'bKash' | 'Nagad' | 'Card' | 'Due';
  exchangeSaleId?: string;
  exchangeInvoiceNo?: string;
}

export interface SaleDoc {
  _id: string;
  storeId: string;
  invoiceNo: string;
  createdAt: string;
  items: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
    costPrice?: number;
    returnedQuantity?: number;
  }>;
  subtotal: number;
  discountType: 'percentage' | 'flat';
  discountValue: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  paymentMethod: 'Cash' | 'bKash' | 'Nagad' | 'Card' | 'Due';
  amountReceived?: number;
  changeGiven?: number;
  cashierId?: string;
  cashierName: string;
  customerName?: string;
  customerPhone?: string;
  status: 'completed' | 'partially_refunded' | 'refunded' | 'cancelled';
  refundedTotal?: number;
  exchangeFromInvoiceNo?: string;
  exchangeCreditAmount?: number;
  refundRecords?: SaleAdjustmentRecord[];
  offlineId?: string;
}

export interface CustomerTransactionDoc {
  _id: string;
  customerId: string;
  storeId: string;
  type: 'due' | 'payment';
  amount: number;
  balanceAfter: number;
  date: string;
  note?: string;
  invoiceNo?: string;
  paymentMethod?: string;
  receivedBy?: string;
  offlineOpId?: string;
}

export interface CustomerDoc {
  _id: string;
  storeId: string;
  name: string;
  phone: string;
  address?: string;
  totalDue: number;
  totalPaid: number;
  isArchived?: boolean;
  createdAt: string;
  updatedAt?: string;
  lastTransactionDate?: string;
  offlineOpId?: string;
  transactions?: CustomerTransactionDoc[];
}

export interface AuditLogDoc {
  _id: string;
  storeId: string;
  adminId?: string;
  action: string;
  targetStoreId?: string;
  targetUserId?: string;
  previousValue?: any;
  newValue?: any;
  userId?: string;
  userName?: string;
  details?: string;
  timestamp: string;
}

export interface PlanDoc {
  _id: string;
  name: string;
  price: number;
  billingPeriod: string;
  status: 'active' | 'inactive';
  staffLimit: number;
  productLimit: number;
  customerLimit?: number;
  monthlySalesLimit?: number;
  retentionDays?: number;
  popular?: boolean;
  features: string[];
  featureFlags?: Record<string, boolean>;
  createdAt?: string;
  updatedAt?: string;
}

export interface PaymentDoc {
  _id: string;
  storeId: string;
  storeName: string;
  ownerName: string;
  ownerPhone?: string;
  senderPhone?: string;
  planId?: string;
  planName?: string;
  plan?: string;
  billingCycle?: string;
  transactionId: string;
  transactionReference?: string;
  gatewayProvider?: string;
  gatewaySessionId?: string;
  verificationStatus?: 'unverified' | 'pending_review' | 'verified' | 'failed';
  verifiedAt?: string;
  durationMonths?: number;
  amount: number;
  method: 'bKash' | 'Nagad' | 'Rocket' | 'Upay' | 'Bank' | 'Card' | 'Gateway' | string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  approvedAt?: string;
  approvedBy?: string;
  notes?: string;
}

export interface SalesSummaryDoc {
  _id: string;
  storeId: string;
  periodType: 'daily' | 'monthly' | 'yearly';
  periodKey: string;
  totalRevenue: number;
  totalProfit: number;
  totalCost: number;
  totalTax: number;
  totalDiscount: number;
  totalTransactions: number;
  totalItemsSold: number;
  paymentBreakdown: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

export interface SummaryAppliedEventDoc {
  _id: string;
  storeId: string;
  saleId: string;
  eventType: 'completed' | 'refunded';
  periodKeys: {
    daily: string;
    monthly: string;
    yearly: string;
  };
  amount: number;
  profit: number;
  cost: number;
  tax: number;
  discount: number;
  itemsSold: number;
  transactionsDelta?: number;
  paymentMethod: string;
  appliedAt: string;
}

export interface RetentionLogDoc {
  _id: string;
  storeId: string;
  executedAt: string;
  planId: string;
  retentionDays: number;
  cutoffDate: string;
  verifiedCount: number;
  deletedCount: number;
  status: 'completed' | 'aborted' | 'skipped';
  error?: string;
  auditSummary?: {
    expiringRevenue: number;
    expiringProfit: number;
    expiringTransactions: number;
    periodKeysVerified: string[];
  };
}

export interface SupportMessage {
  id: string;
  sender: string;
  senderRole: string;
  text: string;
  timestamp: string;
}

export interface SupportTicketDoc {
  _id: string;
  storeId: string;
  storeName: string;
  ownerName: string;
  ownerEmail: string;
  subject: string;
  priority: 'high' | 'medium' | 'low';
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
  updatedAt: string;
  messages: SupportMessage[];
}

export interface AccountRequestDoc {
  _id: string;
  shopName: string;
  ownerName: string;
  ownerPhone: string;
  storeType: string;
  preferredPlan: 'free' | 'standard';
  note?: string;
  status: 'pending' | 'contacted' | 'approved' | 'rejected';
  adminNote?: string;
  createdStoreId?: string;
  createdOwnerId?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  visitorSessionId?: string;
  sourceHost?: string;
  utmSource?: string;
  utmCampaign?: string;
  deviceType?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LandingVisitorAction {
  type: string;
  label?: string;
  timestamp: string;
  at?: string;
}

export interface LandingVisitorDoc {
  _id: string;
  visitorId: string;
  sessionId: string;
  visitCount: number;
  isReturning: boolean;
  landingPath: string;
  referrer: string;
  referrerHost: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  deviceType: 'mobile' | 'tablet' | 'desktop';
  os: string;
  browser: string;
  userAgent: string;
  screenResolution?: string;
  language?: string;
  timezone?: string;
  ipAddress: string;
  country?: string;
  city?: string;
  maxScrollPercent: number;
  durationSeconds: number;
  selectedPlanInterest?: 'free' | 'standard';
  clickedWhatsapp: boolean;
  clickedCall: boolean;
  clickedLogin: boolean;
  convertedRequestId?: string;
  convertedShopName?: string;
  convertedPhone?: string;
  actions: LandingVisitorAction[];
  firstSeenAt: string;
  lastActiveAt: string;
}

export interface AdminNoticeDoc {
  _id: string;
  id?: string;
  targetStoreId: string; // 'all', 'segment:*', or specific storeId
  targetStoreIds?: string[];
  targetSegment?: string;
  targetStoreName: string;
  title: string;
  message: string;
  priority: 'info' | 'warning' | 'urgent';
  senderId: string;
  senderName: string;
  readByStores?: Record<string, string>; // { [storeId]: ISO readAt }
  isRead?: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface FeatureDefinition {
  key: string;
  type: 'page' | 'feature';
  title: string;
  titleBn: string;
  description: string;
  category: 'core_page' | 'pos_hardware' | 'sales_pricing' | 'administration';
  icon: string;
  defaultValue: boolean;
}

export const SYSTEM_FEATURE_DEFINITIONS: FeatureDefinition[] = [
  {
    key: 'page_dashboard',
    type: 'page',
    title: 'Dashboard Screen',
    titleBn: 'ড্যাশবোর্ড স্ক্রিন',
    description: 'Analytics, revenue graphs, top selling products and store overview',
    category: 'core_page',
    icon: 'LayoutDashboard',
    defaultValue: true,
  },
  {
    key: 'page_pos',
    type: 'page',
    title: 'POS Terminal Screen',
    titleBn: 'পজ টার্মিনাল স্ক্রিন',
    description: 'Instant checkout, cart calculation, barcode scanning and cash register',
    category: 'core_page',
    icon: 'ShoppingBag',
    defaultValue: true,
  },
  {
    key: 'page_products',
    type: 'page',
    title: 'Products & Inventory Screen',
    titleBn: 'প্রোডাক্ট ও স্টক স্ক্রিন',
    description: 'Product catalog, stock levels, buying/selling price and categorization',
    category: 'core_page',
    icon: 'Package',
    defaultValue: true,
  },
  {
    key: 'page_sales',
    type: 'page',
    title: 'Sales History & Invoices Screen',
    titleBn: 'বিক্রয় হিসাব স্ক্রিন',
    description: 'Past sales ledger, transaction search, receipt re-print and refund records',
    category: 'core_page',
    icon: 'Receipt',
    defaultValue: true,
  },
  {
    key: 'page_settings',
    type: 'page',
    title: 'Settings & Administration Screen',
    titleBn: 'সেটিংস ও অ্যাডমিন স্ক্রিন',
    description: 'Shop profile, thermal printer setup, subscription plan and staff authority',
    category: 'core_page',
    icon: 'Settings',
    defaultValue: true,
  },
  {
    key: 'feat_barcode_scanner',
    type: 'feature',
    title: 'Barcode & QR Scanner',
    titleBn: 'বারকোড ও কিউআর স্ক্যানার',
    description: 'Camera barcode scanner and hardware scanner barcode auto-lookup',
    category: 'pos_hardware',
    icon: 'ScanLine',
    defaultValue: true,
  },
  {
    key: 'feat_receipt_print',
    type: 'feature',
    title: 'Customer Receipt Printing',
    titleBn: 'কাস্টমার রিসিট প্রিন্টিং',
    description: '80mm / 58mm POS thermal receipt generation and print popup modal',
    category: 'pos_hardware',
    icon: 'Printer',
    defaultValue: true,
  },
  {
    key: 'feat_discounts',
    type: 'feature',
    title: 'Discounts & Custom Offers',
    titleBn: 'ডিসকাউন্ট ও স্পেশাল অফার',
    description: 'Apply percentage or flat discount on items or whole cart at checkout',
    category: 'sales_pricing',
    icon: 'Percent',
    defaultValue: true,
  },
  {
    key: 'feat_stock_adjust',
    type: 'feature',
    title: 'Quick Stock Adjustment',
    titleBn: 'দ্রুত স্টক অ্যাডজাস্টমেন্ট',
    description: 'Allow owner/staff to increase or decrease stock count directly from catalog',
    category: 'sales_pricing',
    icon: 'ArrowUpDown',
    defaultValue: true,
  },
  {
    key: 'feat_staff_management',
    type: 'feature',
    title: 'Staff Management & RBAC',
    titleBn: 'স্টাফ ও ক্যাশিয়ার ম্যানেজমেন্ট',
    description: 'Create cashier/manager accounts, assign PIN codes and granular permissions',
    category: 'administration',
    icon: 'Users',
    defaultValue: true,
  },
  {
    key: 'feat_tax_calculation',
    type: 'feature',
    title: 'VAT & Tax Auto-Calculation',
    titleBn: 'ভ্যাট ও ট্যাক্স ক্যালকুলেশন',
    description: 'Calculate configurable government VAT/Tax on checkout total',
    category: 'sales_pricing',
    icon: 'Calculator',
    defaultValue: true,
  },
  {
    key: 'feat_multi_payment',
    type: 'feature',
    title: 'Multi-Payment Methods (bKash/Nagad/Card)',
    titleBn: 'ডিজিটাল পেমেন্ট মেথড',
    description: 'Allow digital payment methods at checkout in addition to physical cash',
    category: 'sales_pricing',
    icon: 'CreditCard',
    defaultValue: true,
  },
  {
    key: 'feat_online_payment',
    type: 'feature',
    title: 'Online Subscription Renewal',
    titleBn: 'অনলাইন সাবস্ক্রিপশন নবায়ন',
    description: 'Allow shop owner to submit subscription renewal payments with TrxID',
    category: 'administration',
    icon: 'Zap',
    defaultValue: true,
  },
  {
    key: 'feat_store_profile_edit',
    type: 'feature',
    title: 'Store Profile Modification',
    titleBn: 'দোকানের তথ্য পরিবর্তন',
    description: 'Allow changing shop name, branch, phone number and receipt footer',
    category: 'administration',
    icon: 'Store',
    defaultValue: true,
  },
];

export interface PlatformSettingsDoc {
  _id: string;
  name: string;
  email: string;
  platformName: string;
  supportEmail: string;
  supportPhone?: string;
  currency: string;
  defaultTaxRate: number;
  allowSelfRegistration: boolean;
  maintenanceMode: boolean;
  sessionTimeoutMinutes: number;
  defaultFeatures?: Record<string, boolean>;
  updatedAt: string;
}

let mongoClient: MongoClient | null = null;
let nativeDb: Db | null = null;
let isUsingRemoteMongo = false;
let dbConnected = false;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'mongodb.json');

interface LocalDatabaseState {
  stores: StoreDoc[];
  users: UserDoc[];
  categories: CategoryDoc[];
  products: ProductDoc[];
  sales: SaleDoc[];
  sales_summaries: SalesSummaryDoc[];
  summary_applied_events: SummaryAppliedEventDoc[];
  retention_logs: RetentionLogDoc[];
  customers: CustomerDoc[];
  audit_logs: AuditLogDoc[];
  plans: PlanDoc[];
  payments: PaymentDoc[];
  support_tickets: SupportTicketDoc[];
  account_requests: AccountRequestDoc[];
  landing_visitors: LandingVisitorDoc[];
  admin_notices: AdminNoticeDoc[];
  settings: PlatformSettingsDoc;
  counters?: Record<string, number>;
}

let localDb: LocalDatabaseState = {
  stores: [],
  users: [],
  categories: [],
  products: [],
  sales: [],
  sales_summaries: [],
  summary_applied_events: [],
  retention_logs: [],
  customers: [],
  audit_logs: [],
  plans: [],
  payments: [],
  support_tickets: [],
  account_requests: [],
  landing_visitors: [],
  admin_notices: [],
  counters: {},
  settings: {
    _id: 'platform_settings_default',
    name: 'Super Admin',
    email: 'admin@shoppos.com',
    platformName: 'ShopPOS SaaS Cloud',
    supportEmail: 'zumooflex.official@gmail.com',
    supportPhone: '01915647290',
    currency: '৳',
    defaultTaxRate: 0,
    allowSelfRegistration: true,
    maintenanceMode: false,
    sessionTimeoutMinutes: 60,
    updatedAt: new Date().toISOString(),
  },
};

export function getDbContext() {
  return {
    nativeDb,
    isUsingRemoteMongo,
    localDb,
    saveLocalDb,
  };
}

export async function closeDatabase() {
  if (mongoClient) {
    await mongoClient.close().catch(() => {});
    mongoClient = null;
    nativeDb = null;
    dbConnected = false;
  }
}

export interface PartialSaleRefundHookDelta {
  recordId: string;
  revenueReversed: number;
  profitReversed: number;
  costRecovered: number;
  taxReversed: number;
  discountReversed: number;
  itemsReturned: number;
  becameFullyRefunded: boolean;
}

export interface SaleLifecycleHooks {
  onSaleCompleted?: (sale: SaleDoc) => Promise<void>;
  onSaleRefunded?: (sale: SaleDoc) => Promise<void>;
  onPartialSaleRefunded?: (sale: SaleDoc, delta: PartialSaleRefundHookDelta) => Promise<void>;
}

export const saleLifecycleHooks: SaleLifecycleHooks = {};

export function registerSaleLifecycleHooks(hooks: SaleLifecycleHooks) {
  saleLifecycleHooks.onSaleCompleted = hooks.onSaleCompleted;
  saleLifecycleHooks.onSaleRefunded = hooks.onSaleRefunded;
  saleLifecycleHooks.onPartialSaleRefunded = hooks.onPartialSaleRefunded;
}

export async function seedInitialData() {
  const salt = await bcrypt.genSalt(10);
  const adminPasswordHash = await bcrypt.hash(process.env.ADMIN_BOOTSTRAP_PASSWORD || 'admin123', salt);
  const adminPinHash = await bcrypt.hash(process.env.ADMIN_BOOTSTRAP_PIN || '1234', salt);
  const saadPasswordHash = await bcrypt.hash(process.env.SAAD_BOOTSTRAP_PASSWORD || 'saad1289', salt);
  const saadPinHash = await bcrypt.hash(process.env.SAAD_BOOTSTRAP_PIN || '1289', salt);

  // Initial Super Admins
  const initialStores: StoreDoc[] = [];
  const initialUsers: UserDoc[] = [
    {
      _id: 'usr_admin',
      storeId: '',
      name: 'Super Admin',
      phone: '01700000000',
      email: 'admin@shoppos.com',
      passwordHash: adminPasswordHash,
      pinHash: adminPinHash,
      role: 'SuperAdmin',
      permissions: [
        'pos.checkout',
        'pos.discount',
        'products.create',
        'products.edit',
        'products.delete',
        'products.stock',
        'sales.view',
        'sales.refund',
        'staff.manage',
        'settings.update',
        'stores.switch',
      ],
      status: 'active',
      createdAt: new Date().toISOString(),
    },
    {
      _id: 'usr_admin_saad',
      storeId: '',
      name: 'Super Admin (Saad)',
      phone: '01915647290',
      email: 'saad1289@shoppos.com',
      passwordHash: saadPasswordHash,
      pinHash: saadPinHash,
      role: 'SuperAdmin',
      permissions: [
        'pos.checkout',
        'pos.discount',
        'products.create',
        'products.edit',
        'products.delete',
        'products.stock',
        'sales.view',
        'sales.refund',
        'staff.manage',
        'settings.update',
        'stores.switch',
      ],
      status: 'active',
      createdAt: new Date().toISOString(),
    },
  ];

  const initialCategories: CategoryDoc[] = [];
  const initialProducts: ProductDoc[] = [];
  const initialSales: SaleDoc[] = [];
  const initialAuditLogs: AuditLogDoc[] = [];
  const initialPayments: PaymentDoc[] = [];
  const initialSupportTickets: SupportTicketDoc[] = [];
  const initialPlans: PlanDoc[] = [
    {
      _id: 'plan_free',
      name: 'Free',
      price: 0,
      billingPeriod: 'month',
      status: 'active',
      staffLimit: 10,
      productLimit: 120,
      customerLimit: 30,
      monthlySalesLimit: 360,
      retentionDays: 60,
      popular: false,
      features: [
        'Full POS Register',
        'Maximum 120 Products & Inventory',
        'Maximum 360 Sales Transactions per month',
        '60 Days Detailed Sales History',
        'Long-term Sales Summary',
        'Maximum 30 Customers (Due & Khata)',
        'Receipt Printing',
      ],
      featureFlags: {
        pos_register: true,
        receipt_printing: true,
        long_term_summary: true,
        barcode_printing: false,
        profit_analytics: false,
        priority_support: false,
      },
      createdAt: '2026-06-01T00:00:00.000Z',
    },
    {
      _id: 'plan_standard',
      name: 'Standard',
      price: 399,
      billingPeriod: 'month',
      status: 'active',
      staffLimit: 15,
      productLimit: 500,
      customerLimit: 300,
      monthlySalesLimit: -1,
      retentionDays: 150,
      popular: true,
      features: [
        'Full POS Register',
        'Maximum 500 Products & Inventory',
        'Unlimited Sales Transactions',
        '150 Days Detailed Sales History',
        'Long-term Sales Summary',
        'Maximum 300 Customers (Due & Khata)',
        'Receipt Printing',
        'Barcode Printing',
        'Profit Analytics',
        'Priority Support',
      ],
      featureFlags: {
        pos_register: true,
        receipt_printing: true,
        long_term_summary: true,
        barcode_printing: true,
        profit_analytics: true,
        priority_support: true,
      },
      createdAt: '2026-06-01T00:00:00.000Z',
    },
  ];

  const initialSettings: PlatformSettingsDoc = {
    _id: 'platform_settings_default',
    name: 'Super Admin',
    email: 'admin@shoppos.com',
    platformName: 'ShopPOS SaaS Cloud',
    supportEmail: 'zumooflex.official@gmail.com',
    supportPhone: '01915647290',
    currency: '৳',
    defaultTaxRate: 0,
    allowSelfRegistration: true,
    maintenanceMode: false,
    sessionTimeoutMinutes: 60,
    updatedAt: new Date().toISOString(),
  };

  return {
    initialStores,
    initialUsers,
    initialCategories,
    initialProducts,
    initialSales,
    initialAuditLogs,
    initialPlans,
    initialPayments,
    initialSupportTickets,
    initialSettings,
  };
}

function saveLocalDb() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(localDb, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist local MongoDB state:', err);
  }
}

async function loadLocalDb(initialData: Awaited<ReturnType<typeof seedInitialData>>) {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const content = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      localDb = {
        stores: Array.isArray(parsed.stores) ? parsed.stores : initialData.initialStores,
        users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : initialData.initialUsers,
        categories: Array.isArray(parsed.categories) ? parsed.categories : initialData.initialCategories,
        products: Array.isArray(parsed.products) ? parsed.products : initialData.initialProducts,
        sales: Array.isArray(parsed.sales) ? parsed.sales : initialData.initialSales,
        sales_summaries: Array.isArray(parsed.sales_summaries) ? parsed.sales_summaries : [],
        summary_applied_events: Array.isArray(parsed.summary_applied_events) ? parsed.summary_applied_events : [],
        retention_logs: Array.isArray(parsed.retention_logs) ? parsed.retention_logs : [],
        customers: Array.isArray(parsed.customers) ? parsed.customers : [],
        audit_logs: Array.isArray(parsed.audit_logs) ? parsed.audit_logs : initialData.initialAuditLogs,
        plans: Array.isArray(parsed.plans) && parsed.plans.length > 0 ? parsed.plans : initialData.initialPlans,
        payments: Array.isArray(parsed.payments) ? parsed.payments : initialData.initialPayments,
        support_tickets: Array.isArray(parsed.support_tickets) ? parsed.support_tickets : initialData.initialSupportTickets,
        account_requests: Array.isArray(parsed.account_requests) ? parsed.account_requests : [],
        landing_visitors: Array.isArray(parsed.landing_visitors) ? parsed.landing_visitors : [],
        admin_notices: Array.isArray(parsed.admin_notices) ? parsed.admin_notices : [],
        settings: parsed.settings || initialData.initialSettings,
        counters: parsed.counters && typeof parsed.counters === 'object' ? parsed.counters : {},
      };
      return;
    }
  } catch (err) {
    console.warn('Could not read existing local MongoDB file:', err);
  }

  localDb = {
    stores: initialData.initialStores,
    users: initialData.initialUsers,
    categories: initialData.initialCategories,
    products: initialData.initialProducts,
    sales: initialData.initialSales,
    sales_summaries: [],
    summary_applied_events: [],
    retention_logs: [],
    customers: [],
    audit_logs: initialData.initialAuditLogs,
    plans: initialData.initialPlans,
    payments: initialData.initialPayments,
    support_tickets: initialData.initialSupportTickets,
    account_requests: [],
    landing_visitors: [],
    admin_notices: [],
    settings: initialData.initialSettings,
    counters: {},
  };
  saveLocalDb();
}

export async function resetDatabaseToCleanSeed() {
  const initialData = await seedInitialData();
  localDb = {
    stores: initialData.initialStores,
    users: initialData.initialUsers,
    categories: initialData.initialCategories,
    products: initialData.initialProducts,
    sales: initialData.initialSales,
    sales_summaries: [],
    summary_applied_events: [],
    retention_logs: [],
    customers: [],
    audit_logs: initialData.initialAuditLogs,
    plans: initialData.initialPlans,
    payments: initialData.initialPayments,
    support_tickets: initialData.initialSupportTickets,
    account_requests: [],
    landing_visitors: [],
    admin_notices: [],
    settings: initialData.initialSettings,
    counters: {},
  };
  saveLocalDb();
  cache.clear();
  return localDb;
}

function isPlaceholderMongoUri(uri: string): boolean {
  const lower = (uri || '').toLowerCase();
  if (!lower) return true;
  return (
    lower.includes('<password>') ||
    lower.includes('<username>') ||
    lower.includes('username:password') ||
    lower.includes('@cluster0.mongodb.net') ||
    lower.includes('your-') ||
    lower.includes('example.com')
  );
}

export async function initDatabase() {
  const initialData = await seedInitialData();

  if (MONGODB_URI && MONGODB_URI.startsWith('mongodb') && !isPlaceholderMongoUri(MONGODB_URI)) {
    try {
      console.log(`[MongoDB] Attempting connection to MongoDB URI...`);
      mongoClient = new MongoClient(MONGODB_URI, {
        serverSelectionTimeoutMS: 4000,
        connectTimeoutMS: 5000,
        maxPoolSize: 15,
        minPoolSize: 1,
        maxIdleTimeMS: 30000,
        compressors: ['zlib'],
      });
      await mongoClient.connect();
      nativeDb = mongoClient.db(DB_NAME);
      isUsingRemoteMongo = true;
      dbConnected = true;
      console.log(`[MongoDB] Connected successfully to remote MongoDB database: ${DB_NAME}`);
      try {
        await Promise.allSettled([
          nativeDb.collection('audit_logs').createIndex({ timestamp: -1 }),
          nativeDb.collection('audit_logs').createIndex({ storeId: 1, timestamp: -1 }),
          nativeDb.collection('users').createIndex({ email: 1 }, { unique: true, sparse: true }),
          nativeDb.collection('users').createIndex({ storeId: 1, role: 1 }),
          nativeDb.collection('users').createIndex({ storeId: 1, status: 1 }),
          nativeDb.collection('stores').createIndex({ ownerId: 1 }),
          nativeDb.collection('categories').createIndex({ storeId: 1 }),
          nativeDb.collection('products').createIndex({ storeId: 1, barcode: 1 }),
          nativeDb.collection('products').createIndex({ storeId: 1, isArchived: 1 }),
          nativeDb.collection('sales').createIndex({ storeId: 1, createdAt: -1 }),
          nativeDb.collection('sales').createIndex({ storeId: 1, status: 1, createdAt: -1 }),
          nativeDb.collection('sales').createIndex({ storeId: 1, offlineId: 1 }),
          nativeDb.collection('customers').createIndex({ storeId: 1, phone: 1 }),
          nativeDb.collection('customers').createIndex({ storeId: 1, isArchived: 1 }),
          nativeDb.collection('payments').createIndex({ storeId: 1, submittedAt: -1 }),
          nativeDb.collection('payments').createIndex({ status: 1, submittedAt: -1 }),
          nativeDb.collection('support_tickets').createIndex({ storeId: 1, updatedAt: -1 }),
          nativeDb.collection('support_tickets').createIndex({ status: 1, updatedAt: -1 }),
          nativeDb.collection('admin_notices').createIndex({ createdAt: -1 }),
          nativeDb.collection('sales_summaries').createIndex({ storeId: 1, periodType: 1, periodKey: 1 }, { unique: true }),
          nativeDb.collection('summary_applied_events').createIndex({ storeId: 1, saleId: 1, eventType: 1 }),
          nativeDb.collection('retention_logs').createIndex({ storeId: 1, executedAt: -1 }),
          nativeDb.collection('account_requests').createIndex({ status: 1, createdAt: -1 }),
          nativeDb.collection('account_requests').createIndex({ ownerPhone: 1, status: 1 }),
          nativeDb.collection('landing_visitors').createIndex({ sessionId: 1 }),
          nativeDb.collection('landing_visitors').createIndex({ visitorId: 1 }),
          nativeDb.collection('landing_visitors').createIndex({ lastActiveAt: -1 }),
        ]);
      } catch {
        // Ignore index creation error
      }

      // Check if remote users collection is empty, and auto-seed initial data
      try {
        const usersCount = await nativeDb.collection('users').countDocuments();
        if (usersCount === 0) {
          console.log(`[MongoDB] Database "${DB_NAME}" is empty. Auto-seeding initial SuperAdmin and plans...`);
          await nativeDb.collection('users').insertMany(initialData.initialUsers as any);
          if (initialData.initialPlans.length > 0) {
            await nativeDb.collection('plans').insertMany(initialData.initialPlans as any);
          }
          await nativeDb.collection('settings').insertOne(initialData.initialSettings as any);
          console.log(`[MongoDB] Auto-seed complete.`);
        }
      } catch {
        // Ignore auto-seed check error
      }

      await AuditRepo.purgeOlderThanDays(90).catch(() => {});
      return;
    } catch {
      if (mongoClient) {
        await mongoClient.close().catch(() => {});
        mongoClient = null;
      }
      nativeDb = null;
      console.log(`[MongoDB] Remote database unavailable in this environment. Using local multi-tenant storage.`);
    }
  }

  await loadLocalDb(initialData);
  isUsingRemoteMongo = false;
  dbConnected = true;
  console.log(`[MongoDB] Running on multi-tenant MongoDB document storage (data/mongodb.json).`);

  await AuditRepo.purgeOlderThanDays(90).catch(() => {});
}

export function getDbStatus(storeId?: string) {
  const cacheStats = cache.getStats();
  return {
    mode: (isUsingRemoteMongo ? 'remote-mongodb' : 'embedded-mongodb') as 'remote-mongodb' | 'embedded-mongodb',
    connected: dbConnected,
    database: DB_NAME,
    storeId: storeId || 'all',
    collections: {
      stores: localDb.stores.length,
      users: storeId ? localDb.users.filter((u) => u.storeId === storeId).length : localDb.users.length,
      categories: storeId ? localDb.categories.filter((c) => c.storeId === storeId).length : localDb.categories.length,
      products: storeId ? localDb.products.filter((p) => p.storeId === storeId).length : localDb.products.length,
      sales: storeId ? localDb.sales.filter((s) => s.storeId === storeId).length : localDb.sales.length,
      payments: (localDb.payments || []).length,
      plans: (localDb.plans || []).length,
      support_tickets: (localDb.support_tickets || []).length,
      account_requests: (localDb.account_requests || []).length,
    },
    cache: cacheStats,
    optimizations: [
      'Single-Flight Query Deduplication (Zero Cache Stampede)',
      'In-Memory L1 Cache with Scoped Event-Driven Invalidation',
      'Zlib Wire Compression & Lean Connection Pool',
      'Projected Queries & Compound MongoDB Indexes (IXSCAN)',
      'Atomic Bulk Stock Updates & Fast Invoice Counters',
    ],
  };
}

export const StoreRepo = {
  async getStore(storeId: string): Promise<StoreDoc | null> {
    if (!storeId) return null;
    return cache.getOrSet(`store:${storeId}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('stores').findOne(buildIdQuery(storeId));
        return normalizeDoc<StoreDoc>(doc);
      }
      const local = localDb.stores.find((s) => s._id === storeId || (s as any).id === storeId) || null;
      return normalizeDoc<StoreDoc>(local);
    }, 120000);
  },

  async updateStore(
    storeId: string,
    updates: Partial<StoreDoc>,
    options?: { skipStatusEmit?: boolean }
  ): Promise<StoreDoc | null> {
    const oldStore = await StoreRepo.getStore(storeId);
    const { _id: _, ownerId: __, ...safeUpdates } = updates as any;
    const updatedAt = new Date().toISOString();
    let updatedStore: StoreDoc | null = null;

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('stores').updateOne(buildIdQuery(storeId), { $set: { ...safeUpdates, updatedAt } });
      const freshDoc = await nativeDb.collection<any>('stores').findOne(buildIdQuery(storeId));
      updatedStore = normalizeDoc<StoreDoc>(freshDoc);
    } else {
      const idx = localDb.stores.findIndex((s) => s._id === storeId || (s as any).id === storeId);
      if (idx !== -1) {
        localDb.stores[idx] = { ...localDb.stores[idx], ...safeUpdates, updatedAt };
        saveLocalDb();
        updatedStore = normalizeDoc<StoreDoc>(localDb.stores[idx]);
      }
    }

    cache.invalidateStores(storeId);

    if (updatedStore) {
      if (!options?.skipStatusEmit && safeUpdates.status && safeUpdates.status !== oldStore?.status) {
        if (safeUpdates.status === 'suspended') {
          emitAccountSuspended(
            storeId,
            safeUpdates.suspendReason || 'Your account has been suspended. Please contact support.'
          );
        } else if (safeUpdates.status === 'active') {
          emitAccountActivated(storeId);
        }
      }

      if (safeUpdates.subscription && !options?.skipStatusEmit) {
        const sub = safeUpdates.subscription as StoreSubscription;
        if (sub.paymentStatus === 'approved' && oldStore?.subscription?.paymentStatus !== 'approved') {
          emitPaymentApproved(storeId, sub.lastPaymentId || `pay_${Date.now()}`, sub);
        } else if (sub.status === 'expired' && oldStore?.subscription?.status !== 'expired') {
          emitSubscriptionExpired(storeId);
        } else {
          emitSubscriptionUpdated(storeId, sub);
        }
      }
    }

    return updatedStore;
  },

  async suspendStore(storeId: string, reason?: string, adminUser?: { id: string; name: string }): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    const cleanReason =
      (typeof reason === 'string' ? reason.trim() : '') ||
      'Your account has been suspended by the administrator.';
    const suspendedAt = new Date().toISOString();

    const currentSub = store.subscription || {
      status: 'active' as const,
      plan: 'Free',
      planId: 'plan_free',
      startDate: suspendedAt,
      expiryDate: new Date(Date.now() + 3650 * 86400000).toISOString(),
      billingCycle: 'monthly' as const,
      amount: 0,
      productLimit: 120,
      customerLimit: 30,
      monthlySalesLimit: 360,
      retentionDays: 60,
    };

    const updated = await StoreRepo.updateStore(
      storeId,
      {
        status: 'suspended',
        suspendReason: cleanReason,
        suspendedAt,
        subscription: { ...currentSub, status: 'suspended', subscriptionStatus: 'suspended' },
      },
      { skipStatusEmit: true }
    );

    await AuditRepo.log({
      storeId,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: 'SHOP_SUSPENDED',
      targetStoreId: storeId,
      previousValue: { status: store.status },
      newValue: { status: 'suspended', reason: cleanReason },
      details: `Admin suspended store "${store.name}" (${storeId})`,
    });

    cache.invalidateStores(storeId);
    emitAccountSuspended(storeId, cleanReason);
    return updated;
  },

  async activateStore(storeId: string, adminUser?: { id: string; name: string }): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const currentSub: StoreSubscription = store.subscription || {
      status: 'active' as const,
      plan: 'Free',
      planId: 'plan_free',
      startDate: nowIso,
      expiryDate: new Date(nowMs + 3650 * 86400000).toISOString(),
      billingCycle: 'monthly' as const,
      amount: 0,
      productLimit: 120,
      customerLimit: 30,
      monthlySalesLimit: 360,
      retentionDays: 60,
    };

    const isStandard =
      (currentSub.plan || '').toLowerCase() === 'standard' ||
      currentSub.planId === 'plan_standard';
    const expiryMs = currentSub.expiryDate ? new Date(currentSub.expiryDate).getTime() : 0;
    const isExpiredStandard = isStandard && expiryMs > 0 && expiryMs <= nowMs;

    let restoredSub: StoreSubscription;
    if (isExpiredStandard) {
      restoredSub = {
        ...currentSub,
        plan: 'Free',
        planId: 'plan_free',
        status: 'active',
        subscriptionStatus: 'expired',
        amount: 0,
        customLimits: false,
        productLimit: 120,
        customerLimit: 30,
        monthlySalesLimit: 360,
        retentionDays: 60,
        staffLimit: 10,
        paymentStatus: 'free',
        downgradedAt: nowIso,
        downgradedFrom: currentSub.plan || 'Standard',
        updatedAt: nowIso,
      };
    } else if (currentSub.subscriptionStatus === 'pending') {
      restoredSub = {
        ...currentSub,
        status: 'pending',
        subscriptionStatus: 'pending',
        updatedAt: nowIso,
      };
    } else if (currentSub.subscriptionStatus === 'expired' || currentSub.subscriptionStatus === 'cancelled') {
      const isFree = (currentSub.plan || 'Free').toLowerCase() === 'free';
      restoredSub = {
        ...currentSub,
        status: isFree ? 'active' : currentSub.subscriptionStatus,
        subscriptionStatus: currentSub.subscriptionStatus,
        updatedAt: nowIso,
      };
    } else {
      restoredSub = {
        ...currentSub,
        status: 'active',
        subscriptionStatus: 'active',
        updatedAt: nowIso,
      };
    }

    const updated = await StoreRepo.updateStore(
      storeId,
      {
        status: 'active',
        suspendReason: '',
        suspendedAt: '',
        subscription: restoredSub,
      },
      { skipStatusEmit: true }
    );

    await AuditRepo.log({
      storeId,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: 'SHOP_ACTIVATED',
      targetStoreId: storeId,
      previousValue: { status: store.status },
      newValue: { status: 'active' },
      details: `Admin activated store "${store.name}" (${storeId})`,
    });

    cache.invalidateStores(storeId);
    emitAccountActivated(storeId);
    return updated;
  },

  async changeSubscriptionStatus(
    storeId: string,
    status: 'active' | 'pending' | 'expired' | 'cancelled',
    adminUser?: { id: string; name: string }
  ): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    const now = new Date();
    const nowIso = now.toISOString();
    const currentSub = store.subscription || {
      plan: 'Free',
      planId: 'plan_free',
      startDate: nowIso,
      expiryDate: new Date(Date.now() + 3650 * 86400000).toISOString(),
      billingCycle: 'monthly' as const,
      amount: 0,
      status: 'active' as const,
    };

    let updatedSub: StoreSubscription = {
      ...currentSub,
      status,
      subscriptionStatus: status,
      updatedAt: nowIso,
    };

    if (status === 'active') {
      const isStandard = (currentSub.plan || '').toLowerCase() === 'standard' || currentSub.planId === 'plan_standard';
      const currentExpiryMs = currentSub.expiryDate ? new Date(currentSub.expiryDate).getTime() : 0;
      const ensuredExpiry =
        isStandard && currentExpiryMs <= now.getTime()
          ? new Date(now.getTime() + 30 * 86400000).toISOString()
          : currentSub.expiryDate || new Date(now.getTime() + (isStandard ? 30 : 3650) * 86400000).toISOString();
      updatedSub = {
        ...updatedSub,
        status: 'active',
        subscriptionStatus: 'active',
        expiryDate: ensuredExpiry,
        endDate: ensuredExpiry,
        paymentStatus: isStandard ? 'approved' : currentSub.paymentStatus || 'free',
        downgradedAt: undefined,
        downgradedFrom: undefined,
      };
    } else if (status === 'pending') {
      updatedSub = {
        ...updatedSub,
        status: 'pending',
        subscriptionStatus: 'pending',
        paymentStatus: 'pending',
      };
    } else if (status === 'expired' || status === 'cancelled') {
      const pastIso = new Date(now.getTime() - 1000).toISOString();
      updatedSub = {
        ...updatedSub,
        plan: 'Free',
        planId: 'plan_free',
        status: 'active',
        subscriptionStatus: status,
        amount: 0,
        customLimits: false,
        productLimit: 120,
        customerLimit: 30,
        monthlySalesLimit: 360,
        retentionDays: 60,
        staffLimit: 10,
        expiryDate: pastIso,
        endDate: pastIso,
        paymentStatus: 'free',
        downgradedAt: nowIso,
        downgradedFrom: currentSub.plan || 'Standard',
        updatedAt: nowIso,
      };
    }

    const storeUpdates: Partial<StoreDoc> = { subscription: updatedSub };
    if (status === 'active' && store.status === 'suspended') {
      storeUpdates.status = 'active';
      storeUpdates.suspendReason = '';
      storeUpdates.suspendedAt = '';
    }

    const updated = await StoreRepo.updateStore(storeId, storeUpdates);

    await AuditRepo.log({
      storeId,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: 'SUBSCRIPTION_STATUS_CHANGED',
      targetStoreId: storeId,
      previousValue: { status: currentSub.subscriptionStatus || currentSub.status, plan: currentSub.plan },
      newValue: { status, plan: updatedSub.plan, expiryDate: updatedSub.expiryDate },
      details: `Admin changed subscription status for "${store.name}" to "${status}" (plan: ${updatedSub.plan})`,
    });

    cache.invalidateStores(storeId);
    if (status === 'active') {
      emitAccountActivated(storeId);
      emitSubscriptionActivated(storeId, updatedSub);
    } else if (status === 'expired' || status === 'cancelled') {
      emitSubscriptionExpired(storeId);
    } else {
      emitSubscriptionUpdated(storeId, updatedSub);
    }
    return updated;
  },

  async approvePayment(storeId: string, paymentId?: string, months = 1, transactionReference?: string): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    if (paymentId && store.subscription?.lastPaymentId === paymentId) {
      return store;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const payId = paymentId || `pay_${Date.now()}`;
    const normalizedMonths = Math.max(1, Math.min(24, Math.floor(Number(months) || 1)));
    const days = normalizedMonths === 12 ? 365 : normalizedMonths * 30;
    const discounts: Record<number, number> = { 1: 0, 3: 100, 6: 300, 12: 700 };
    const authoritativeAmount = Math.max(0, 399 * normalizedMonths - (discounts[normalizedMonths] || 0));

    const existingEnd = store.subscription?.expiryDate ? new Date(store.subscription.expiryDate).getTime() : 0;
    const isCurrentlyStandard = (store.subscription?.plan || '').toLowerCase() === 'standard' && existingEnd > now.getTime();
    const baseMs = isCurrentlyStandard ? existingEnd : now.getTime();
    const newExpiry = new Date(baseMs + days * 86400000).toISOString();

    const newSub: StoreSubscription = {
      plan: 'Standard',
      planId: 'plan_standard',
      status: 'active',
      subscriptionStatus: 'active',
      startDate: isCurrentlyStandard && store.subscription?.startDate ? store.subscription.startDate : nowIso,
      endDate: newExpiry,
      expiryDate: newExpiry,
      billingCycle: normalizedMonths >= 12 ? 'yearly' : 'monthly',
      amount: authoritativeAmount,
      customLimits: false,
      staffLimit: 15,
      productLimit: 500,
      customerLimit: 300,
      monthlySalesLimit: -1,
      retentionDays: 150,
      lastPaymentId: payId,
      transactionReference: transactionReference || payId,
      paymentStatus: 'approved',
      downgradedAt: undefined,
      downgradedFrom: undefined,
      expiryWarningSentFor: undefined,
      createdAt: store.subscription?.createdAt || store.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const updated = await StoreRepo.updateStore(storeId, {
      status: 'active',
      suspendReason: '',
      suspendedAt: '',
      subscription: newSub,
    });
    cache.invalidateStores(storeId);
    emitPaymentApproved(storeId, payId, newSub);
    return updated;
  },

  async expireSubscription(storeId: string): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    const nowIso = new Date().toISOString();
    const expiredSub: StoreSubscription = {
      ...(store.subscription || {
        plan: 'Free',
        startDate: nowIso,
        billingCycle: 'monthly',
        amount: 0,
      }),
      plan: 'Free',
      planId: 'plan_free',
      status: 'active',
      subscriptionStatus: 'expired',
      amount: 0,
      customLimits: false,
      staffLimit: 10,
      productLimit: 120,
      customerLimit: 30,
      monthlySalesLimit: 360,
      retentionDays: 60,
      expiryDate: new Date(Date.now() - 86400000).toISOString(),
      endDate: new Date(Date.now() - 86400000).toISOString(),
      paymentStatus: 'free',
      downgradedAt: nowIso,
      downgradedFrom: store.subscription?.plan || 'Standard',
      updatedAt: nowIso,
    };

    const updated = await StoreRepo.updateStore(storeId, { subscription: expiredSub });
    cache.invalidateStores(storeId);
    emitSubscriptionExpired(storeId);
    return updated;
  },

  async extendSubscription(storeId: string, days = 30, adminUser?: { id: string; name: string }): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const isCurrentlyStandard =
      (store.subscription?.plan || '').toLowerCase() === 'standard' || store.subscription?.planId === 'plan_standard';
    const currentExpiry = store.subscription?.expiryDate ? new Date(store.subscription.expiryDate).getTime() : 0;
    const baseTime = isCurrentlyStandard && currentExpiry > now ? currentExpiry : now;
    const newExpiry = new Date(baseTime + days * 86400000).toISOString();

    const keepCustom = Boolean(store.subscription?.customLimits);
    const updatedSub: StoreSubscription = {
      ...(store.subscription || {
        plan: 'Standard',
        planId: 'plan_standard',
        startDate: nowIso,
        billingCycle: 'monthly',
        amount: 399,
      }),
      plan: 'Standard',
      planId: 'plan_standard',
      status: 'active',
      subscriptionStatus: 'active',
      startDate: isCurrentlyStandard && store.subscription?.startDate ? store.subscription.startDate : nowIso,
      amount: store.subscription?.billingCycle === 'yearly' ? 399 * 12 : 399,
      staffLimit: keepCustom && store.subscription?.staffLimit !== undefined ? store.subscription.staffLimit : 15,
      productLimit: keepCustom && store.subscription?.productLimit !== undefined ? store.subscription.productLimit : 500,
      customerLimit: keepCustom && store.subscription?.customerLimit !== undefined ? store.subscription.customerLimit : 300,
      monthlySalesLimit: keepCustom && store.subscription?.monthlySalesLimit !== undefined ? store.subscription.monthlySalesLimit : -1,
      retentionDays: keepCustom && store.subscription?.retentionDays !== undefined ? store.subscription.retentionDays : 150,
      endDate: newExpiry,
      expiryDate: newExpiry,
      paymentStatus: 'approved',
      downgradedAt: undefined,
      downgradedFrom: undefined,
      updatedAt: nowIso,
    };

    const updated = await StoreRepo.updateStore(storeId, {
      status: 'active',
      suspendReason: '',
      suspendedAt: '',
      subscription: updatedSub,
    });

    await AuditRepo.log({
      storeId,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: 'SUBSCRIPTION_EXTENDED',
      targetStoreId: storeId,
      newValue: { expiryDate: newExpiry, days, plan: 'Standard' },
      details: `Admin extended Standard subscription by ${days} days for store "${store.name}"`,
    });

    cache.invalidateStores(storeId);
    emitAccountActivated(storeId);
    emitSubscriptionUpdated(storeId, updatedSub);
    return updated;
  },

  async deleteStore(storeId: string): Promise<boolean> {
    cache.invalidateStores(storeId);
    cache.invalidatePayments();
    cache.invalidateUsers(storeId);
    cache.invalidateProducts(storeId);
    cache.invalidateCategories(storeId);
    cache.del(`sales:${storeId}`);
    cache.del(`store:${storeId}`);
    cache.del(`store:details:${storeId}`);

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('stores').deleteOne(buildIdQuery(storeId));
      await nativeDb.collection<any>('users').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('products').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('categories').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('sales').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('customers').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('sales_summaries').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('summary_applied_events').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('retention_logs').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('payments').deleteMany(buildStoreQuery(storeId));
      await nativeDb.collection<any>('support_tickets').deleteMany(buildStoreQuery(storeId));
      return true;
    }

    const before = localDb.stores.length;
    localDb.stores = localDb.stores.filter((s) => !(s._id === storeId || (s as any).id === storeId));
    localDb.users = (localDb.users || []).filter((u) => u.storeId !== storeId);
    localDb.products = (localDb.products || []).filter((p) => p.storeId !== storeId);
    localDb.categories = (localDb.categories || []).filter((c) => c.storeId !== storeId);
    localDb.sales = (localDb.sales || []).filter((s) => s.storeId !== storeId);
    localDb.customers = (localDb.customers || []).filter((c) => c.storeId !== storeId);
    localDb.sales_summaries = (localDb.sales_summaries || []).filter((ss) => ss.storeId !== storeId);
    localDb.summary_applied_events = (localDb.summary_applied_events || []).filter((se) => se.storeId !== storeId);
    localDb.retention_logs = (localDb.retention_logs || []).filter((rl) => rl.storeId !== storeId);
    localDb.payments = (localDb.payments || []).filter((pay) => pay.storeId !== storeId);
    localDb.support_tickets = (localDb.support_tickets || []).filter((st) => st.storeId !== storeId);
    saveLocalDb();
    return localDb.stores.length < before;
  },

  async getAllStores(): Promise<StoreDoc[]> {
    return cache.getOrSet('admin:stores:all', async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb.collection<any>('stores').find({}).toArray();
        return docs.map((d: any) => normalizeDoc<StoreDoc>(d));
      }
      return localDb.stores.map((s) => normalizeDoc<StoreDoc>(s));
    }, 120000);
  },

  async getAdminUsageCountsByStore(): Promise<Record<string, { productsCount: number; monthlySalesCount: number; staffCount: number }>> {
    const result: Record<string, { productsCount: number; monthlySalesCount: number; staffCount: number }> = {};
    const ensure = (sid: string) => {
      if (!result[sid]) {
        result[sid] = { productsCount: 0, monthlySalesCount: 0, staffCount: 0 };
      }
      return result[sid];
    };

    const dhakaMonthKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
    })
      .format(new Date())
      .slice(0, 7);

    // Build conservative lower-bound ISO prefix (minus 1 day to account for UTC+6 rollover)
    const [yr, mo] = dhakaMonthKey.split('-').map(Number);
    const monthStartUtc = new Date(Date.UTC(yr, (mo || 1) - 1, 1) - 6 * 3600000).toISOString();

    if (isUsingRemoteMongo && nativeDb) {
      const [prodAgg, userAgg, recentSales] = await Promise.all([
        nativeDb
          .collection<any>('products')
          .aggregate([
            { $match: { isArchived: { $ne: true } } },
            { $group: { _id: '$storeId', count: { $sum: 1 } } },
          ])
          .toArray(),
        nativeDb
          .collection<any>('users')
          .aggregate([
            { $group: { _id: '$storeId', count: { $sum: 1 } } },
          ])
          .toArray(),
        nativeDb
          .collection<any>('sales')
          .find(
            {
              createdAt: { $gte: monthStartUtc },
              status: { $in: ['completed', 'partially_refunded'] },
            },
            { projection: { storeId: 1, createdAt: 1 } }
          )
          .toArray(),
      ]);

      for (const row of prodAgg) {
        if (row?._id) ensure(String(row._id)).productsCount = Number(row.count) || 0;
      }
      for (const row of userAgg) {
        if (row?._id) ensure(String(row._id)).staffCount = Number(row.count) || 0;
      }
      for (const sale of recentSales) {
        if (!sale?.storeId || !sale?.createdAt) continue;
        try {
          const saleMonthKey = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Dhaka',
            year: 'numeric',
            month: '2-digit',
          })
            .format(new Date(sale.createdAt))
            .slice(0, 7);
          if (saleMonthKey === dhakaMonthKey) {
            ensure(String(sale.storeId)).monthlySalesCount += 1;
          }
        } catch {}
      }
      return result;
    }

    for (const p of localDb.products || []) {
      if (p?.storeId && !p.isArchived) {
        ensure(String(p.storeId)).productsCount += 1;
      }
    }
    for (const u of localDb.users || []) {
      if (u?.storeId) {
        ensure(String(u.storeId)).staffCount += 1;
      }
    }
    for (const s of localDb.sales || []) {
      if (!s?.storeId || (s.status !== 'completed' && s.status !== 'partially_refunded')) continue;
      if (!s.createdAt) continue;
      try {
        const saleMonthKey = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Dhaka',
          year: 'numeric',
          month: '2-digit',
        })
          .format(new Date(s.createdAt))
          .slice(0, 7);
        if (saleMonthKey === dhakaMonthKey) {
          ensure(String(s.storeId)).monthlySalesCount += 1;
        }
      } catch {}
    }

    return result;
  },

  async getStoreWithDetails(storeId: string): Promise<any> {
    return cache.getOrSet(`store:details:${storeId}`, async () => {
      const store = await StoreRepo.getStore(storeId);
      if (!store) return null;

      const allUsers = await UsersRepo.getAll(storeId);
      const owner = (await UsersRepo.findById(store.ownerId)) || allUsers.find((u) => u.role === 'Owner' || u.role === 'SuperAdmin') || null;
      const staff = allUsers.filter((u) => u._id !== owner?._id);
      const payments = await PaymentsRepo.getAll({ storeId });
      const recentActivity = await AuditRepo.getRecent(storeId, 20);
      const sales = await SalesRepo.getAll(storeId);
      const products = await ProductsRepo.getAll(storeId);
      const customers = await CustomersRepo.getAll(storeId);

      const totalSales = sales.reduce(
        (sum, s) =>
          sum +
          (s.status !== 'refunded' && s.status !== 'cancelled'
            ? Math.max(0, (s.total || 0) - (Number(s.refundedTotal) || 0))
            : 0),
        0
      );
      const tz = store.timezone || 'Asia/Dhaka';
      const nowMonthKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
      })
        .format(new Date())
        .slice(0, 7);
      const monthlySalesCount = sales.filter((s) => {
        if (s.status !== 'completed' && s.status !== 'partially_refunded') return false;
        try {
          const k = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
          })
            .format(new Date(s.createdAt))
            .slice(0, 7);
          return k === nowMonthKey;
        } catch {
          return false;
        }
      }).length;

      return {
        store,
        owner,
        staff,
        payments,
        recentActivity,
        metrics: {
          totalSales30Days: totalSales,
          totalOrders: sales.length,
          monthlySalesCount,
          staffCount: allUsers.length,
          totalCustomers: customers.filter((c) => !c.isArchived).length,
          totalProducts: products.filter((p) => !p.isArchived).length,
        },
      };
    }, 45000);
  },

  async changePlan(
    storeId: string,
    planName: string,
    planId?: string,
    adminUser?: { id: string; name: string },
    options?: { durationDays?: number; billingCycle?: 'monthly' | 'yearly' }
  ): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    const allPlans = await PlansRepo.getAll();
    const matchedPlan = allPlans.find(
      (p) =>
        (planId && p._id === planId) ||
        p.name.toLowerCase() === (planName || '').trim().toLowerCase()
    );

    const normalizedName = (planName || matchedPlan?.name || 'Free').toLowerCase();
    const isFree = normalizedName === 'free' || planId === 'plan_free';
    const isStandard = !isFree;
    const targetPlanName = matchedPlan?.name || (isStandard ? 'Standard' : 'Free');
    const targetPlanId = isStandard ? 'plan_standard' : 'plan_free';
    const basePrice = matchedPlan ? Number(matchedPlan.price) || 0 : isStandard ? 399 : 0;
    const billingCycle: 'monthly' | 'yearly' =
      options?.billingCycle ||
      (matchedPlan?.billingPeriod?.toLowerCase().includes('year') ? 'yearly' : 'monthly');
    const durationDays =
      options?.durationDays && Number(options.durationDays) > 0
        ? Number(options.durationDays)
        : billingCycle === 'yearly'
        ? 365
        : 30;
    const amount = isStandard
      ? billingCycle === 'yearly' && basePrice === 399
        ? 399 * 12
        : basePrice
      : 0;
    const nowIso = new Date().toISOString();

    const currentSub = store.subscription || {
      status: 'active' as const,
      startDate: nowIso,
      expiryDate: new Date(Date.now() + (isStandard ? durationDays : 3650) * 86400000).toISOString(),
      billingCycle: 'monthly' as const,
      amount,
    };

    const nextExpiry = isStandard
      ? new Date(Date.now() + durationDays * 86400000).toISOString()
      : new Date(Date.now() + 3650 * 86400000).toISOString();

    const updatedSub: StoreSubscription = {
      ...currentSub,
      plan: targetPlanName,
      planId: targetPlanId,
      billingCycle,
      amount,
      status: 'active',
      subscriptionStatus: 'active',
      startDate: nowIso,
      staffLimit: matchedPlan?.staffLimit ?? (isStandard ? 15 : 10),
      productLimit: matchedPlan?.productLimit ?? (isStandard ? 500 : 120),
      customerLimit: isStandard ? 300 : 30,
      monthlySalesLimit: isStandard ? -1 : 360,
      retentionDays: isStandard ? 150 : 60,
      customLimits: false,
      expiryDate: nextExpiry,
      endDate: nextExpiry,
      paymentStatus: isStandard ? 'approved' : 'free',
      downgradedAt: undefined,
      downgradedFrom: undefined,
      updatedAt: nowIso,
    };

    const updated = await StoreRepo.updateStore(storeId, {
      status: 'active',
      suspendReason: '',
      suspendedAt: '',
      subscription: updatedSub,
    });

    await AuditRepo.log({
      storeId,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: 'PLAN_CHANGED',
      targetStoreId: storeId,
      previousValue: { plan: currentSub.plan, expiryDate: currentSub.expiryDate },
      newValue: { plan: targetPlanName, durationDays, expiryDate: nextExpiry },
      details: `Admin changed subscription plan for "${store.name}" to "${targetPlanName}" (${durationDays}d)`,
    });

    cache.invalidateStores(storeId);
    emitAccountActivated(storeId);
    emitSubscriptionActivated(storeId, updatedSub);
    emitSubscriptionUpdated(storeId, updatedSub);
    return updated;
  },

  async updateSubscriptionControl(
    storeId: string,
    payload: {
      plan?: string;
      subscriptionStatus?: 'active' | 'pending' | 'expired' | 'cancelled';
      billingCycle?: 'monthly' | 'yearly';
      expiryDate?: string;
      amount?: number;
      productLimit?: number;
      customerLimit?: number;
      monthlySalesLimit?: number;
      staffLimit?: number;
      retentionDays?: number;
      resetLimitsToPlan?: boolean;
    },
    adminUser?: { id: string; name: string }
  ): Promise<StoreDoc | null> {
    const store = await StoreRepo.getStore(storeId);
    if (!store) return null;

    const now = new Date();
    const nowIso = now.toISOString();
    const currentSub: StoreSubscription = store.subscription || {
      plan: 'Free',
      planId: 'plan_free',
      status: 'active',
      subscriptionStatus: 'active',
      startDate: nowIso,
      expiryDate: new Date(now.getTime() + 3650 * 86400000).toISOString(),
      billingCycle: 'monthly',
      amount: 0,
      productLimit: 120,
      customerLimit: 30,
      monthlySalesLimit: 360,
      retentionDays: 60,
      staffLimit: 10,
    };

    const targetPlan = payload.plan || currentSub.plan || 'Free';
    const isFree = targetPlan.toLowerCase() === 'free';
    const defaults = isFree
      ? { products: 120, customers: 30, monthlySales: 360, retentionDays: 60, staff: 10, amount: 0, planId: 'plan_free' }
      : { products: 500, customers: 300, monthlySales: -1, retentionDays: 150, staff: 15, amount: 399, planId: 'plan_standard' };

    let nextExpiry = currentSub.expiryDate;
    if (payload.expiryDate) {
      const parsed = new Date(payload.expiryDate);
      if (!isNaN(parsed.getTime())) {
        // Set to end of day in UTC/local if date-only string provided
        if (/^\d{4}-\d{2}-\d{2}$/.test(payload.expiryDate.trim())) {
          parsed.setUTCHours(23, 59, 59, 999);
        }
        nextExpiry = parsed.toISOString();
      }
    }

    const nextSubStatus = payload.subscriptionStatus || currentSub.subscriptionStatus || (currentSub.status === 'trial' ? 'active' : (currentSub.status as any)) || 'active';

    const hasLimitEdits =
      payload.productLimit !== undefined ||
      payload.customerLimit !== undefined ||
      payload.monthlySalesLimit !== undefined ||
      payload.staffLimit !== undefined ||
      payload.retentionDays !== undefined;

    const nextCustomLimits = payload.resetLimitsToPlan
      ? false
      : hasLimitEdits
      ? true
      : Boolean(currentSub.customLimits);

    const updatedSub: StoreSubscription = {
      ...currentSub,
      plan: targetPlan,
      planId: defaults.planId,
      billingCycle: payload.billingCycle || currentSub.billingCycle || 'monthly',
      amount: payload.amount !== undefined ? Number(payload.amount) : isFree ? 0 : currentSub.amount || defaults.amount,
      status: nextSubStatus === 'expired' || nextSubStatus === 'cancelled' ? (isFree ? 'active' : nextSubStatus) : nextSubStatus,
      subscriptionStatus: nextSubStatus,
      expiryDate: nextExpiry,
      endDate: nextExpiry,
      customLimits: nextCustomLimits,
      productLimit: payload.resetLimitsToPlan
        ? defaults.products
        : payload.productLimit !== undefined
        ? Number(payload.productLimit)
        : currentSub.productLimit ?? defaults.products,
      customerLimit: payload.resetLimitsToPlan
        ? defaults.customers
        : payload.customerLimit !== undefined
        ? Number(payload.customerLimit)
        : currentSub.customerLimit ?? defaults.customers,
      monthlySalesLimit: payload.resetLimitsToPlan
        ? defaults.monthlySales
        : payload.monthlySalesLimit !== undefined
        ? Number(payload.monthlySalesLimit)
        : currentSub.monthlySalesLimit ?? defaults.monthlySales,
      staffLimit: payload.resetLimitsToPlan
        ? defaults.staff
        : payload.staffLimit !== undefined
        ? Number(payload.staffLimit)
        : currentSub.staffLimit ?? defaults.staff,
      retentionDays: payload.resetLimitsToPlan
        ? defaults.retentionDays
        : payload.retentionDays !== undefined
        ? Number(payload.retentionDays)
        : currentSub.retentionDays ?? defaults.retentionDays,
      paymentStatus: isFree ? 'free' : nextSubStatus === 'pending' ? 'pending' : 'approved',
      downgradedAt: nextSubStatus === 'active' ? undefined : currentSub.downgradedAt,
      downgradedFrom: nextSubStatus === 'active' ? undefined : currentSub.downgradedFrom,
      updatedAt: nowIso,
    };

    const storeUpdates: Partial<StoreDoc> = { subscription: updatedSub };
    if (payload.subscriptionStatus === 'active' && store.status === 'suspended') {
      storeUpdates.status = 'active';
      storeUpdates.suspendReason = '';
      storeUpdates.suspendedAt = '';
    }

    const updated = await StoreRepo.updateStore(storeId, storeUpdates);

    await AuditRepo.log({
      storeId,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: 'SUBSCRIPTION_CONTROL_UPDATED',
      targetStoreId: storeId,
      previousValue: currentSub,
      newValue: updatedSub,
      details: `Admin updated subscription control for "${store.name}" (${updatedSub.plan}, expiry ${updatedSub.expiryDate})`,
    });

    cache.invalidateStores(storeId);
    emitSubscriptionUpdated(storeId, updatedSub);
    return updated;
  },

  async createStoreWithAdmin(payload: {
    name: string;
    branch?: string;
    storeType: 'grocery' | 'fashion' | 'electronics' | 'pharmacy' | 'restaurant' | 'general';
    phone: string;
    address?: string;
    tagline?: string;
    currency?: string;
    timezone?: string;
    taxRate?: number;
    receiptFooter?: string;
    printerSize?: '80mm' | '58mm';
    ownerName: string;
    ownerEmail?: string;
    ownerPhone?: string;
    ownerPassword?: string;
    pin?: string;
    plan?: string;
    billingCycle?: 'monthly' | 'yearly';
    seedProducts?: boolean;
  }): Promise<{ store: StoreDoc; owner: UserDoc }> {
    const randSuffix = Math.floor(Math.random() * 1000);
    const storeId = `store_${Date.now()}_${randSuffix}`;
    const ownerId = `usr_${Date.now()}_${randSuffix}`;
    const salt = await bcrypt.genSalt(10);
    const rawPass = (payload.ownerPassword && payload.ownerPassword.trim()) ? payload.ownerPassword.trim() : '123456';
    const rawPin = (payload.pin && payload.pin.trim()) ? payload.pin.trim() : '1234';
    const passwordHash = await bcrypt.hash(rawPass, salt);
    const pinHash = await bcrypt.hash(rawPin, salt);

    const rawPlan = (payload.plan || 'Free').toLowerCase();
    const isStandard = rawPlan.includes('standard') || rawPlan.includes('pro');
    const planName = isStandard ? 'Standard' : 'Free';
    const planId = isStandard ? 'plan_standard' : 'plan_free';
    const billingCycle = payload.billingCycle || 'monthly';
    const stType = payload.storeType || 'grocery';
    let defaultAmount = isStandard ? 399 : 0;
    if (billingCycle === 'yearly' && isStandard) defaultAmount = defaultAmount * 12;
    const durationDays = isStandard ? (billingCycle === 'yearly' ? 365 : 30) : 3650;
    const nowIso = new Date().toISOString();

    const newStore: StoreDoc = {
      _id: storeId,
      ownerId,
      name: payload.name.trim(),
      branch: (payload.branch || 'Main Branch').trim(),
      tagline: (payload.tagline || 'Retail POS Store').trim(),
      phone: payload.phone.trim(),
      address: (payload.address || 'Dhaka, Bangladesh').trim(),
      currency: payload.currency || '৳',
      timezone: payload.timezone || 'Asia/Dhaka',
      taxRate: payload.taxRate !== undefined ? payload.taxRate : (stType === 'grocery' ? 0 : 5),
      receiptFooter: payload.receiptFooter || `Thank you for shopping with ${payload.name.trim()}! Please visit again.`,
      printerSize: payload.printerSize || '80mm',
      storeType: stType,
      status: 'active',
      subscription: {
        status: 'active',
        subscriptionStatus: 'active',
        plan: planName,
        planId,
        startDate: nowIso,
        expiryDate: new Date(Date.now() + durationDays * 86400000).toISOString(),
        billingCycle,
        amount: defaultAmount,
        paymentStatus: isStandard ? 'approved' : 'free',
        staffLimit: isStandard ? 15 : 10,
        productLimit: isStandard ? 500 : 120,
        customerLimit: isStandard ? 300 : 30,
        monthlySalesLimit: isStandard ? -1 : 360,
        retentionDays: isStandard ? 150 : 60,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const ownerPhoneNum = (payload.ownerPhone || payload.phone).trim();
    const finalOwnerEmail = (payload.ownerEmail && payload.ownerEmail.trim())
      ? payload.ownerEmail.trim().toLowerCase()
      : `owner_${ownerPhoneNum.replace(/\D/g, '') || Date.now()}@shoppos.com`;

    const newOwner: UserDoc = {
      _id: ownerId,
      storeId,
      name: payload.ownerName.trim(),
      email: finalOwnerEmail,
      phone: ownerPhoneNum,
      passwordHash,
      pinHash,
      role: 'Owner',
      permissions: [
        'pos.checkout',
        'pos.discount',
        'products.create',
        'products.edit',
        'products.delete',
        'products.stock',
        'sales.view',
        'sales.refund',
        'staff.manage',
        'settings.update',
      ],
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    // Starter categories & sample products
    const initialStoreCategories: CategoryDoc[] = [];
    const initialStoreProducts: ProductDoc[] = [];

    if (payload.seedProducts !== false) {
      if (stType === 'grocery') {
        const catNames = ['Grocery', 'Beverages', 'Snacks', 'Household'];
        catNames.forEach((cat) => {
          initialStoreCategories.push({
            _id: `cat_${storeId}_${cat.toLowerCase()}`,
            storeId,
            name: cat,
            createdAt: new Date().toISOString(),
          });
        });

        const samples = [
          { name: 'Miniket Rice (5KG)', category: 'Grocery', price: 420, costPrice: 380, stock: 40, unit: '5KG', sku: 'GRO-RC-01', barcode: '89010101', iconType: 'rice', color: '#F59E0B' },
          { name: 'Pure Mustard Oil (1L)', category: 'Grocery', price: 260, costPrice: 225, stock: 35, unit: '1L', sku: 'GRO-OIL-02', barcode: '89010102', iconType: 'oil', color: '#EAB308' },
          { name: 'Refined White Sugar (1KG)', category: 'Grocery', price: 135, costPrice: 115, stock: 50, unit: '1KG', sku: 'GRO-SGR-03', barcode: '89010103', iconType: 'sugar', color: '#06B6D4' },
          { name: 'Red Lentils / Masoor Dal (1KG)', category: 'Grocery', price: 140, costPrice: 120, stock: 30, unit: '1KG', sku: 'GRO-LNT-04', barcode: '89010104', iconType: 'lentil', color: '#EA580C' },
          { name: 'Premium Black Tea (400G)', category: 'Beverages', price: 220, costPrice: 185, stock: 25, unit: '400G', sku: 'BEV-TEA-05', barcode: '89010105', iconType: 'tea', color: '#15803D' },
          { name: 'Crispy Toast Biscuits (350G)', category: 'Snacks', price: 65, costPrice: 50, stock: 60, unit: 'Pack', sku: 'SNK-BSC-06', barcode: '89010106', iconType: 'biscuit', color: '#D97706' },
          { name: 'Iodized Table Salt (1KG)', category: 'Household', price: 42, costPrice: 32, stock: 75, unit: '1KG', sku: 'GRO-SLT-07', barcode: '89010107', iconType: 'salt', color: '#2563EB' },
        ];

        samples.forEach((s, idx) => {
          initialStoreProducts.push({
            _id: `prod_${storeId}_${idx + 1}`,
            storeId,
            name: s.name,
            sku: s.sku,
            barcode: s.barcode,
            category: s.category,
            storeType: 'grocery',
            costPrice: s.costPrice,
            price: s.price,
            stock: s.stock,
            lowStockThreshold: 10,
            unit: s.unit,
            iconType: s.iconType,
            color: s.color,
            createdAt: new Date().toISOString(),
          });
        });
      } else if (stType === 'fashion') {
        const catNames = ['Men Clothing', 'Women Fashion', 'Accessories', 'Footwear'];
        catNames.forEach((cat) => {
          initialStoreCategories.push({
            _id: `cat_${storeId}_${cat.toLowerCase().replace(/\s+/g, '_')}`,
            storeId,
            name: cat,
            createdAt: new Date().toISOString(),
          });
        });

        const samples = [
          { name: 'Casual Cotton Shirt', category: 'Men Clothing', price: 1250, costPrice: 850, stock: 25, unit: 'Pcs', sku: 'FAS-SHT-01', barcode: '89020101', iconType: 'shirt', color: '#3B82F6' },
          { name: 'Slim Fit Denim Jeans', category: 'Men Clothing', price: 1750, costPrice: 1200, stock: 30, unit: 'Pcs', sku: 'FAS-JNS-02', barcode: '89020102', iconType: 'jeans', color: '#1E3A8A' },
          { name: 'Embroidered Cotton Kurti', category: 'Women Fashion', price: 1650, costPrice: 1100, stock: 20, unit: 'Pcs', sku: 'FAS-KRT-03', barcode: '89020103', iconType: 'dress', color: '#EC4899' },
          { name: 'Genuine Leather Wallet', category: 'Accessories', price: 750, costPrice: 450, stock: 40, unit: 'Pcs', sku: 'FAS-WLT-04', barcode: '89020104', iconType: 'wallet', color: '#78350F' },
          { name: 'Cotton Polo T-Shirt', category: 'Men Clothing', price: 590, costPrice: 380, stock: 45, unit: 'Pcs', sku: 'FAS-POL-05', barcode: '89020105', iconType: 'tshirt', color: '#10B981' },
        ];

        samples.forEach((s, idx) => {
          initialStoreProducts.push({
            _id: `prod_${storeId}_${idx + 1}`,
            storeId,
            name: s.name,
            sku: s.sku,
            barcode: s.barcode,
            category: s.category,
            storeType: 'fashion',
            costPrice: s.costPrice,
            price: s.price,
            stock: s.stock,
            lowStockThreshold: 5,
            unit: s.unit,
            iconType: s.iconType,
            color: s.color,
            createdAt: new Date().toISOString(),
          });
        });
      } else if (stType === 'electronics') {
        const catNames = ['Smartphones', 'Audio & Sound', 'Chargers & Power', 'Accessories'];
        catNames.forEach((cat) => {
          initialStoreCategories.push({
            _id: `cat_${storeId}_${cat.toLowerCase().replace(/\s+/g, '_')}`,
            storeId,
            name: cat,
            createdAt: new Date().toISOString(),
          });
        });

        const samples = [
          { name: '20W PD Fast Charger (Type-C)', category: 'Chargers & Power', price: 650, costPrice: 420, stock: 35, unit: 'Pcs', sku: 'ELC-CHG-01', barcode: '89030101', iconType: 'charger', color: '#6366F1' },
          { name: 'Wireless Bluetooth Earbuds (TWS)', category: 'Audio & Sound', price: 1450, costPrice: 980, stock: 20, unit: 'Pcs', sku: 'ELC-EAR-02', barcode: '89030102', iconType: 'headphones', color: '#8B5CF6' },
          { name: '10000mAh Slim Power Bank', category: 'Chargers & Power', price: 1650, costPrice: 1200, stock: 15, unit: 'Pcs', sku: 'ELC-PWR-03', barcode: '89030103', iconType: 'battery', color: '#EC4899' },
          { name: 'Braided Type-C Fast Cable (1.2M)', category: 'Accessories', price: 250, costPrice: 140, stock: 50, unit: 'Pcs', sku: 'ELC-CBL-04', barcode: '89030104', iconType: 'cable', color: '#14B8A6' },
          { name: 'Smart Fitness Band AMOLED', category: 'Accessories', price: 2450, costPrice: 1800, stock: 12, unit: 'Pcs', sku: 'ELC-WTC-05', barcode: '89030105', iconType: 'watch', color: '#F97316' },
        ];

        samples.forEach((s, idx) => {
          initialStoreProducts.push({
            _id: `prod_${storeId}_${idx + 1}`,
            storeId,
            name: s.name,
            sku: s.sku,
            barcode: s.barcode,
            category: s.category,
            storeType: 'electronics',
            costPrice: s.costPrice,
            price: s.price,
            stock: s.stock,
            lowStockThreshold: 5,
            unit: s.unit,
            iconType: s.iconType,
            color: s.color,
            createdAt: new Date().toISOString(),
          });
        });
      } else {
        const catNames = ['General', 'Best Sellers', 'New Arrivals'];
        catNames.forEach((cat) => {
          initialStoreCategories.push({
            _id: `cat_${storeId}_${cat.toLowerCase().replace(/\s+/g, '_')}`,
            storeId,
            name: cat,
            createdAt: new Date().toISOString(),
          });
        });

        const samples = [
          { name: 'Standard Retail Product A', category: 'General', price: 250, costPrice: 180, stock: 50, unit: 'Pcs', sku: 'GEN-01', barcode: '89040101', iconType: 'box', color: '#3B82F6' },
          { name: 'Premium Retail Product B', category: 'Best Sellers', price: 550, costPrice: 400, stock: 30, unit: 'Pcs', sku: 'GEN-02', barcode: '89040102', iconType: 'box', color: '#10B981' },
          { name: 'Economy Retail Product C', category: 'New Arrivals', price: 120, costPrice: 85, stock: 60, unit: 'Pcs', sku: 'GEN-03', barcode: '89040103', iconType: 'box', color: '#F59E0B' },
        ];

        samples.forEach((s, idx) => {
          initialStoreProducts.push({
            _id: `prod_${storeId}_${idx + 1}`,
            storeId,
            name: s.name,
            sku: s.sku,
            barcode: s.barcode,
            category: s.category,
            storeType: (stType as any),
            costPrice: s.costPrice,
            price: s.price,
            stock: s.stock,
            lowStockThreshold: 5,
            unit: s.unit,
            iconType: s.iconType,
            color: s.color,
            createdAt: new Date().toISOString(),
          });
        });
      }
    } else {
      initialStoreCategories.push({
        _id: `cat_${storeId}_general`,
        storeId,
        name: 'General',
        createdAt: new Date().toISOString(),
      });
    }

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection('stores').insertOne(newStore as any);
      await nativeDb.collection('users').insertOne(newOwner as any);
      if (initialStoreCategories.length > 0) {
        await nativeDb.collection('categories').insertMany(initialStoreCategories as any);
      }
      if (initialStoreProducts.length > 0) {
        await nativeDb.collection('products').insertMany(initialStoreProducts as any);
      }
    } else {
      localDb.stores.unshift(newStore);
      localDb.users.unshift(newOwner);
      if (initialStoreCategories.length > 0) {
        localDb.categories = (localDb.categories || []).concat(initialStoreCategories);
      }
      if (initialStoreProducts.length > 0) {
        localDb.products = (localDb.products || []).concat(initialStoreProducts);
      }
      saveLocalDb();
    }

    emitAccountActivated(storeId);
    return { store: newStore, owner: newOwner };
  },
};

export const UsersRepo = {
  async findByIdentifier(identifier: string): Promise<UserDoc | null> {
    const raw = typeof identifier === 'string' ? identifier : String(identifier || '');
    const banglaDigits: Record<string, string> = {
      '০': '0',
      '১': '1',
      '২': '2',
      '৩': '3',
      '৪': '4',
      '৫': '5',
      '৬': '6',
      '৭': '7',
      '৮': '8',
      '৯': '9',
    };
    const clean = raw.replace(/[০-৯]/g, (c) => banglaDigits[c] ?? c).trim();
    if (!clean) return null;
    const digitsOnly = clean.replace(/\D/g, '');
    const escapedClean = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    if (isUsingRemoteMongo && nativeDb) {
      const orClauses: any[] = [
        { email: { $regex: new RegExp(`^${escapedClean}$`, 'i') } },
        { phone: clean },
      ];
      if (digitsOnly.length >= 7) {
        orClauses.push({ phone: { $regex: new RegExp(digitsOnly.slice(-10) + '$') } });
      }
      const doc = await nativeDb.collection<any>('users').findOne({ $or: orClauses });
      return normalizeDoc<UserDoc>(doc);
    }

    const doc = localDb.users.find((u) => {
      if (u.email && u.email.toLowerCase() === clean.toLowerCase()) return true;
      if (u.phone) {
        const uClean = u.phone.replace(/[০-৯]/g, (c) => banglaDigits[c] ?? c).trim();
        if (uClean === clean) return true;
        const uDigits = uClean.replace(/\D/g, '');
        if (digitsOnly.length >= 7 && uDigits.length >= 7 && (uDigits.endsWith(digitsOnly) || digitsOnly.endsWith(uDigits))) {
          return true;
        }
      }
      return false;
    }) || null;

    return normalizeDoc<UserDoc>(doc);
  },

  async findByEmail(email: string): Promise<UserDoc | null> {
    return UsersRepo.findByIdentifier(email);
  },

  async findByPin(pin: string, storeId?: string): Promise<UserDoc | null> {
    const cacheKey = `users:pin_candidates:${storeId || 'all'}`;
    const candidateUsers = await cache.getOrSet(cacheKey, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const filter: any = { status: 'active' };
        if (storeId) filter.storeId = storeId;
        return nativeDb.collection<any>('users').find(filter).toArray();
      }
      return localDb.users.filter((u) => u.status === 'active' && (!storeId || u.storeId === storeId));
    }, 60000);

    for (const candidate of candidateUsers) {
      if (candidate.pinHash) {
        const matches = await bcrypt.compare(pin, candidate.pinHash);
        if (matches) return normalizeDoc<UserDoc>(candidate);
      } else if ((candidate as any).pin && (candidate as any).pin === pin) {
        return normalizeDoc<UserDoc>(candidate);
      }
    }
    return null;
  },

  async findById(id: string): Promise<UserDoc | null> {
    return cache.getOrSet(`user:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('users').findOne(buildIdQuery(id));
        return normalizeDoc<UserDoc>(doc);
      }
      const doc = localDb.users.find((u) => u._id === id || (u as any).id === id) || null;
      return normalizeDoc<UserDoc>(doc);
    }, 60000);
  },

  async findByIds(ids: string[]): Promise<UserDoc[]> {
    if (!ids || ids.length === 0) return [];
    if (isUsingRemoteMongo && nativeDb) {
      const docs = await nativeDb.collection<any>('users').find({
        $or: [{ _id: { $in: ids } }, { id: { $in: ids } }],
      }).toArray();
      return docs.map((d: any) => normalizeDoc<UserDoc>(d));
    }
    const idSet = new Set(ids);
    return localDb.users
      .filter((u) => idSet.has(u._id) || idSet.has((u as any).id))
      .map((u) => normalizeDoc<UserDoc>(u));
  },

  async getAll(storeId: string): Promise<Omit<UserDoc, 'passwordHash' | 'pinHash'>[]> {
    return cache.getOrSet(`users:${storeId}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const users = await nativeDb.collection<any>('users').find(buildStoreQuery(storeId)).toArray();
        return users.map(({ passwordHash: _, pinHash: __, ...rest }: any) => normalizeDoc(rest));
      }
      return localDb.users
        .filter((u) => u.storeId === storeId)
        .map(({ passwordHash: _, pinHash: __, ...rest }) => normalizeDoc(rest));
    }, 60000);
  },

  async create(user: Omit<UserDoc, '_id' | 'createdAt'>): Promise<UserDoc> {
    const { password: _rawPassword, pin: _rawPin, ...restUser } = user as any;
    const pwHash = restUser.passwordHash || '';
    const newDoc: UserDoc = {
      ...restUser,
      passwordHash: pwHash,
      _id: `usr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString(),
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('users').insertOne(newDoc);
    } else {
      localDb.users.push(newDoc);
      saveLocalDb();
    }
    cache.invalidateUsers(user.storeId);
    const { passwordHash: _ph, pinHash: _pnh, ...safeDoc } = newDoc as any;
    return normalizeDoc<UserDoc>(safeDoc);
  },

  async update(storeId: string, id: string, updates: Partial<UserDoc>): Promise<UserDoc | null> {
    const { _id: _, storeId: __, ...safeUpdates } = updates as any;

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('users').updateOne(
        { ...buildIdQuery(id) },
        { $set: safeUpdates }
      );
      cache.invalidateUsers(storeId);
      cache.del(`user:${id}`);
      return UsersRepo.findById(id);
    }

    const idx = localDb.users.findIndex((u) => (u._id === id || (u as any).id === id));
    if (idx === -1) return null;

    localDb.users[idx] = { ...localDb.users[idx], ...safeUpdates };
    saveLocalDb();
    cache.invalidateUsers(storeId);
    cache.del(`user:${id}`);
    return normalizeDoc<UserDoc>(localDb.users[idx]);
  },

  async delete(storeId: string, id: string): Promise<boolean> {
    cache.invalidateUsers(storeId);
    cache.del(`user:${id}`);

    if (isUsingRemoteMongo && nativeDb) {
      const res = await nativeDb.collection<any>('users').deleteOne({
        ...buildIdQuery(id),
      });
      return (res.deletedCount || 0) > 0;
    }

    const lenBefore = localDb.users.length;
    localDb.users = localDb.users.filter((u) => !(u._id === id || (u as any).id === id));
    saveLocalDb();
    return localDb.users.length < lenBefore;
  },

  async updateUserStatus(storeId: string, id: string, status: 'active' | 'suspended' | 'inactive', adminUser?: { id: string; name: string }): Promise<UserDoc | null> {
    const existing = await UsersRepo.findById(id);
    if (!existing) return null;

    const targetStore = existing.storeId || storeId;
    const updated = await UsersRepo.update(targetStore, id, { status: status as any });
    if (!updated) return null;

    await AuditRepo.log({
      storeId: targetStore,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: status === 'active' ? 'USER_ACTIVATED' : 'USER_SUSPENDED',
      targetStoreId: targetStore,
      targetUserId: id,
      details: `Admin changed status of staff "${existing.name}" to "${status}"`,
    });

    if (status === 'active') {
      emitUserActivated(id, targetStore);
    } else {
      emitUserSuspended(id, targetStore, 'Your user account has been suspended by the administrator.');
    }
    return updated;
  },

  async updateUserRoleAndPermissions(storeId: string, id: string, role: string, permissions: string[], adminUser?: { id: string; name: string }): Promise<UserDoc | null> {
    const existing = await UsersRepo.findById(id);
    if (!existing) return null;

    const targetStore = existing.storeId || storeId;
    const updated = await UsersRepo.update(targetStore, id, { role: role as any, permissions });
    if (!updated) return null;

    await AuditRepo.log({
      storeId: targetStore,
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: adminUser?.name || 'Super Admin',
      action: 'USER_ROLE_CHANGED',
      targetStoreId: targetStore,
      targetUserId: id,
      details: `Admin changed role of staff "${existing.name}" to "${role}"`,
    });

    emitUserUpdated(id, targetStore, { _id: id, role, permissions, name: updated.name, email: updated.email });
    return updated;
  },
};

export async function enforcePlanLimits(
  storeId: string,
  type: 'products' | 'staff' | 'customers'
): Promise<{ allowed: boolean; limit: number; current: number; remaining: number; plan: string; message?: string }> {
  const store = await StoreRepo.getStore(storeId);
  if (!store) {
    return { allowed: false, limit: 0, current: 0, remaining: 0, plan: 'Free', message: 'Store context not found.' };
  }

  const sub = store.subscription;
  const isStandard = (sub?.plan || '').toLowerCase() === 'standard' && sub?.status !== 'expired' && sub?.status !== 'cancelled';
  const planName = isStandard ? 'Standard' : 'Free';

  if (type === 'products') {
    const limit = sub?.productLimit !== undefined ? sub.productLimit : (isStandard ? 500 : 120);
    const currentProducts = await ProductsRepo.getAll(storeId);
    const count = currentProducts.filter((p) => !p.isArchived).length;
    if (limit === -1) return { allowed: true, limit, current: count, remaining: -1, plan: planName };

    if (count >= limit) {
      return {
        allowed: false,
        limit,
        current: count,
        remaining: 0,
        plan: planName,
        message: `${planName} plan product limit reached (${count}/${limit} active products). Upgrade to Standard for up to 500 products.`,
      };
    }
    return { allowed: true, limit, current: count, remaining: Math.max(0, limit - count), plan: planName };
  }

  if (type === 'customers') {
    const limit = sub?.customerLimit !== undefined ? sub.customerLimit : (isStandard ? 300 : 30);
    const currentCustomers = await CustomersRepo.getAll(storeId);
    const count = currentCustomers.filter((c) => !c.isArchived).length;
    if (limit === -1) return { allowed: true, limit, current: count, remaining: -1, plan: planName };

    if (count >= limit) {
      return {
        allowed: false,
        limit,
        current: count,
        remaining: 0,
        plan: planName,
        message: `${planName} plan customer limit reached (${count}/${limit} customers). Upgrade to Standard for up to 300 customers.`,
      };
    }
    return { allowed: true, limit, current: count, remaining: Math.max(0, limit - count), plan: planName };
  }

  const limit = sub?.staffLimit !== undefined ? sub.staffLimit : (isStandard ? 15 : 10);
  const currentUsers = await UsersRepo.getAll(storeId);
  const count = currentUsers.length;
  if (limit === -1) return { allowed: true, limit, current: count, remaining: -1, plan: planName };

  if (count >= limit) {
    return {
      allowed: false,
      limit,
      current: count,
      remaining: 0,
      plan: planName,
      message: `Plan staff limit reached (${count}/${limit} staff). Upgrade your plan to add more.`,
    };
  }
  return { allowed: true, limit, current: count, remaining: Math.max(0, limit - count), plan: planName };
}

export const CategoriesRepo = {
  async getAll(storeId: string): Promise<string[]> {
    if (!storeId) return [];
    return cache.getOrSet(`categories:${storeId}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb.collection<any>('categories').find(buildStoreQuery(storeId)).toArray();
        return docs.map((d: any) => d.name);
      }
      return localDb.categories.filter((c) => c.storeId === storeId).map((c) => c.name);
    }, 120000);
  },

  async create(storeId: string, name: string): Promise<string> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Category name cannot be empty');

    if (isUsingRemoteMongo && nativeDb) {
      const existing = await nativeDb.collection<any>('categories').findOne({
        ...buildStoreQuery(storeId),
        name: { $regex: new RegExp(`^${trimmed}$`, 'i') },
      });
      if (!existing) {
        await nativeDb.collection<any>('categories').insertOne({
          _id: `cat_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          storeId,
          name: trimmed,
          createdAt: new Date().toISOString(),
        });
      }
    } else {
      const exists = localDb.categories.some((c) => c.storeId === storeId && c.name.toLowerCase() === trimmed.toLowerCase());
      if (!exists) {
        localDb.categories.push({
          _id: `cat_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          storeId,
          name: trimmed,
          createdAt: new Date().toISOString(),
        });
        saveLocalDb();
      }
    }
    cache.invalidateCategories(storeId);
    return trimmed;
  },

  async delete(storeId: string, name: string): Promise<boolean> {
    const trimmed = name.trim();
    const escaped = escapeRegex(trimmed);
    cache.invalidateCategories(storeId);

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('categories').deleteOne({
        ...buildStoreQuery(storeId),
        name: { $regex: new RegExp(`^${escaped}$`, 'i') },
      });
      return true;
    }

    localDb.categories = localDb.categories.filter((c) => !(c.storeId === storeId && c.name.toLowerCase() === trimmed.toLowerCase()));
    saveLocalDb();
    return true;
  },
};

export const ProductsRepo = {
  async getAll(storeId: string): Promise<ProductDoc[]> {
    if (!storeId) return [];
    return cache.getOrSet(`products:${storeId}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb.collection<any>('products').find(buildStoreQuery(storeId)).toArray();
        return docs.map((d: any) => normalizeDoc<ProductDoc>(d));
      }
      return localDb.products.filter((p) => p.storeId === storeId).map((p) => normalizeDoc<ProductDoc>(p));
    }, 120000);
  },

  async findById(storeId: string, id: string): Promise<ProductDoc | null> {
    const cachedList = cache.get<ProductDoc[]>(`products:${storeId}`);
    if (cachedList) {
      const found = cachedList.find((p) => p._id === id || (p as any).id === id);
      if (found) return found;
    }
    return cache.getOrSet(`product:${storeId}:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('products').findOne({ ...buildIdQuery(id), ...buildStoreQuery(storeId) });
        return normalizeDoc<ProductDoc>(doc);
      }
      const doc = localDb.products.find((p) => (p._id === id || (p as any).id === id) && p.storeId === storeId) || null;
      return normalizeDoc<ProductDoc>(doc);
    }, 120000);
  },

  async create(prod: Omit<ProductDoc, '_id'>): Promise<ProductDoc> {
    const existingProducts = await ProductsRepo.getAll(prod.storeId);
    if (prod.barcode && prod.barcode.trim()) {
      const barcodeTrimmed = prod.barcode.trim().toLowerCase();
      const duplicateBarcode = existingProducts.find(
        (p) => p.barcode && p.barcode.trim().toLowerCase() === barcodeTrimmed
      );
      if (duplicateBarcode) {
        throw new Error(`A product with barcode "${prod.barcode.trim()}" already exists ("${duplicateBarcode.name}"). Barcode must be unique.`);
      }
    }

    if (prod.sku && prod.sku.trim()) {
      const skuTrimmed = prod.sku.trim().toLowerCase();
      const duplicateSku = existingProducts.find(
        (p) => p.sku && p.sku.trim().toLowerCase() === skuTrimmed
      );
      if (duplicateSku) {
        throw new Error(`A product with SKU "${prod.sku.trim()}" already exists ("${duplicateSku.name}"). SKU must be unique.`);
      }
    }

    const newDoc: ProductDoc = {
      ...prod,
      _id: `prod_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('products').insertOne(newDoc);
    } else {
      localDb.products.push(newDoc);
      saveLocalDb();
    }
    cache.invalidateProducts(prod.storeId);
    return normalizeDoc<ProductDoc>(newDoc);
  },

  async update(storeId: string, id: string, updates: Partial<ProductDoc>): Promise<ProductDoc | null> {
    const needsUniquenessCheck = updates.barcode !== undefined || updates.sku !== undefined;
    if (needsUniquenessCheck) {
      const existingProducts = await ProductsRepo.getAll(storeId);
      if (updates.barcode && updates.barcode.trim()) {
        const barcodeTrimmed = updates.barcode.trim().toLowerCase();
        const duplicateBarcode = existingProducts.find(
          (p) => (p._id !== id && (p as any).id !== id) && p.barcode && p.barcode.trim().toLowerCase() === barcodeTrimmed
        );
        if (duplicateBarcode) {
          throw new Error(`Another product with barcode "${updates.barcode.trim()}" already exists ("${duplicateBarcode.name}").`);
        }
      }

      if (updates.sku && updates.sku.trim()) {
        const skuTrimmed = updates.sku.trim().toLowerCase();
        const duplicateSku = existingProducts.find(
          (p) => (p._id !== id && (p as any).id !== id) && p.sku && p.sku.trim().toLowerCase() === skuTrimmed
        );
        if (duplicateSku) {
          throw new Error(`Another product with SKU "${updates.sku.trim()}" already exists ("${duplicateSku.name}").`);
        }
      }
    }

    const { _id: _, storeId: __, ...safeUpdates } = updates as any;
    const updatedAt = new Date().toISOString();
    let updated: ProductDoc | null = null;

    if (isUsingRemoteMongo && nativeDb) {
      const doc = await nativeDb.collection<any>('products').findOneAndUpdate(
        { ...buildIdQuery(id), ...buildStoreQuery(storeId) },
        { $set: { ...safeUpdates, updatedAt } },
        { returnDocument: 'after' }
      );
      updated = normalizeDoc<ProductDoc>(doc);
    } else {
      const idx = localDb.products.findIndex((p) => (p._id === id || (p as any).id === id) && p.storeId === storeId);
      if (idx !== -1) {
        localDb.products[idx] = { ...localDb.products[idx], ...safeUpdates, updatedAt };
        saveLocalDb();
        updated = normalizeDoc<ProductDoc>(localDb.products[idx]);
      }
    }

    cache.invalidateProducts(storeId);
    cache.del(`product:${storeId}:${id}`);
    return updated;
  },

  async adjustStock(storeId: string, id: string, newStock: number): Promise<ProductDoc | null> {
    return ProductsRepo.update(storeId, id, { stock: Math.max(0, newStock) });
  },

  async adjustStockDeltas(storeId: string, deltas: Array<{ productId: string; delta: number }>): Promise<void> {
    const merged = new Map<string, number>();
    for (const entry of deltas) {
      if (!entry.productId || !Number.isFinite(entry.delta) || entry.delta === 0) continue;
      merged.set(entry.productId, (merged.get(entry.productId) || 0) + entry.delta);
    }
    if (merged.size === 0) return;

    const updatedAt = new Date().toISOString();

    if (isUsingRemoteMongo && nativeDb) {
      const ops: any[] = [];
      for (const [productId, delta] of merged.entries()) {
        const filter: any = { ...buildIdQuery(productId), ...buildStoreQuery(storeId) };
        if (delta < 0) {
          filter.stock = { $gte: Math.abs(delta) };
        }
        ops.push({
          updateOne: {
            filter,
            update: {
              $inc: { stock: delta },
              $set: { updatedAt },
            },
          },
        });
      }

      if (ops.length === 1 && merged.size === 1) {
        const [[productId, delta]] = Array.from(merged.entries());
        const res = await nativeDb.collection<any>('products').updateOne(ops[0].updateOne.filter, ops[0].updateOne.update);
        if (delta < 0 && (res.matchedCount || 0) === 0) {
          const prod = await nativeDb.collection<any>('products').findOne({ ...buildIdQuery(productId), ...buildStoreQuery(storeId) });
          if (!prod) throw new Error(`Product ${productId} not found in store.`);
          throw new Error(`Insufficient stock for "${prod.name}". Available: ${prod.stock}, Requested: ${Math.abs(delta)}`);
        }
      } else {
        const res = await nativeDb.collection<any>('products').bulkWrite(ops, { ordered: false });
        if ((res.matchedCount || 0) < ops.length) {
          // Determine which decrement failed and roll back any applied decrements cleanly
          const freshDocs = await nativeDb
            .collection<any>('products')
            .find({ ...buildStoreQuery(storeId), $or: [{ _id: { $in: Array.from(merged.keys()) } }, { id: { $in: Array.from(merged.keys()) } }] })
            .toArray();
          const docMap = new Map(freshDocs.map((d: any) => [d._id || d.id, d]));
          // Fallback: check sequentially only on rare race-condition failure
          const rollbackOps: any[] = [];
          let failureErr: Error | null = null;
          for (const [productId, delta] of merged.entries()) {
            const doc = docMap.get(productId);
            if (!doc) {
              failureErr = failureErr || new Error(`Product ${productId} not found in store.`);
              continue;
            }
            if (delta < 0 && (Number(doc.stock) || 0) < Math.abs(delta)) {
              failureErr = failureErr || new Error(`Insufficient stock for "${doc.name}". Available: ${doc.stock}, Requested: ${Math.abs(delta)}`);
            } else {
              rollbackOps.push({
                updateOne: {
                  filter: { ...buildIdQuery(productId), ...buildStoreQuery(storeId) },
                  update: { $inc: { stock: -delta }, $set: { updatedAt } },
                },
              });
            }
          }
          if (rollbackOps.length > 0 && failureErr) {
            await nativeDb.collection<any>('products').bulkWrite(rollbackOps, { ordered: false }).catch(() => {});
          }
          if (failureErr) {
            cache.invalidateProducts(storeId);
            throw failureErr;
          }
        }
      }

      cache.invalidateProducts(storeId);
      return;
    }

    for (const [productId, delta] of merged.entries()) {
      const prod = localDb.products.find((p) => (p._id === productId || (p as any).id === productId) && p.storeId === storeId);
      if (!prod && delta < 0) throw new Error(`Product ${productId} not found in store.`);
      if (prod && delta < 0 && prod.stock < Math.abs(delta)) {
        throw new Error(`Insufficient stock for "${prod.name}". Available: ${prod.stock}, Requested: ${Math.abs(delta)}`);
      }
    }
    for (const [productId, delta] of merged.entries()) {
      const idx = localDb.products.findIndex((p) => (p._id === productId || (p as any).id === productId) && p.storeId === storeId);
      if (idx !== -1) {
        localDb.products[idx] = {
          ...localDb.products[idx],
          stock: Math.max(0, (Number(localDb.products[idx].stock) || 0) + delta),
          updatedAt,
        };
      }
    }
    saveLocalDb();
    cache.invalidateProducts(storeId);
  },

  async decrementStock(storeId: string, id: string, qty: number): Promise<ProductDoc | null> {
    await ProductsRepo.adjustStockDeltas(storeId, [{ productId: id, delta: -Math.abs(qty) }]);
    return ProductsRepo.findById(storeId, id);
  },

  async incrementStock(storeId: string, id: string, qty: number): Promise<ProductDoc | null> {
    await ProductsRepo.adjustStockDeltas(storeId, [{ productId: id, delta: Math.abs(qty) }]);
    return ProductsRepo.findById(storeId, id);
  },

  async delete(storeId: string, id: string): Promise<boolean> {
    cache.invalidateProducts(storeId);
    cache.del(`product:${storeId}:${id}`);

    if (isUsingRemoteMongo && nativeDb) {
      const res = await nativeDb.collection<any>('products').deleteOne({ ...buildIdQuery(id), ...buildStoreQuery(storeId) });
      return (res.deletedCount || 0) > 0;
    }

    const lenBefore = localDb.products.length;
    localDb.products = localDb.products.filter((p) => !((p._id === id || (p as any).id === id) && p.storeId === storeId));
    saveLocalDb();
    return localDb.products.length < lenBefore;
  },
};

export const SalesRepo = {
  async getAll(storeId: string): Promise<SaleDoc[]> {
    if (!storeId) return [];
    return cache.getOrSet(`sales:${storeId}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb.collection<any>('sales').find(buildStoreQuery(storeId)).sort({ createdAt: -1 }).toArray();
        return docs.map((d: any) => normalizeDoc<SaleDoc>(d));
      }
      return [...localDb.sales]
        .filter((s) => s.storeId === storeId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((s) => normalizeDoc<SaleDoc>(s));
    }, 45000);
  },

  async getCompletedSalesInWindow(
    storeId: string,
    startUtcIso: string,
    endUtcIso: string
  ): Promise<Array<{ createdAt: string }>> {
    if (!storeId) return [];
    if (isUsingRemoteMongo && nativeDb) {
      const docs = await nativeDb
        .collection<any>('sales')
        .find(
          {
            ...buildStoreQuery(storeId),
            status: { $in: ['completed', 'partially_refunded'] },
            createdAt: { $gte: startUtcIso, $lt: endUtcIso },
          },
          { projection: { createdAt: 1, _id: 0 } }
        )
        .toArray();
      return docs;
    }
    return localDb.sales
      .filter(
        (s) =>
          s.storeId === storeId &&
          (s.status === 'completed' || s.status === 'partially_refunded') &&
          s.createdAt >= startUtcIso &&
          s.createdAt < endUtcIso
      )
      .map((s) => ({ createdAt: s.createdAt }));
  },

  async generateNextInvoiceNo(storeId: string): Promise<string> {
    const counterId = `invoice_${storeId}`;

    if (isUsingRemoteMongo && nativeDb) {
      const countersCol = nativeDb.collection<any>('counters');
      const fastRes = await countersCol.findOneAndUpdate(
        { _id: counterId },
        { $inc: { seq: 1 } },
        { returnDocument: 'after' }
      );
      if (fastRes && typeof fastRes.seq === 'number' && fastRes.seq >= 1001) {
        return String(fastRes.seq);
      }

      // First-time initialization: lightweight projected scan of invoiceNo only
      const invoiceDocs = await nativeDb
        .collection<any>('sales')
        .find(buildStoreQuery(storeId), { projection: { invoiceNo: 1, _id: 0 } })
        .toArray();
      let scanMax = 1000;
      for (const s of invoiceDocs) {
        if (s?.invoiceNo) {
          const trimmed = String(s.invoiceNo).trim();
          if (/^\d{1,8}$/.test(trimmed)) {
            const n = parseInt(trimmed, 10);
            if (!isNaN(n) && n > scanMax) scanMax = n;
          }
        }
      }

      await countersCol.updateOne(
        { _id: counterId },
        { $max: { seq: scanMax } },
        { upsert: true }
      );
      const res = await countersCol.findOneAndUpdate(
        { _id: counterId },
        { $inc: { seq: 1 } },
        { returnDocument: 'after', upsert: true }
      );
      return String(res?.seq ?? scanMax + 1);
    }

    if (!localDb.counters) localDb.counters = {};
    const existingCounter = Number(localDb.counters[counterId]);
    if (Number.isFinite(existingCounter) && existingCounter >= 1000) {
      const nextSeq = existingCounter + 1;
      localDb.counters[counterId] = nextSeq;
      saveLocalDb();
      return String(nextSeq);
    }

    let scanMax = 1000;
    for (const s of localDb.sales) {
      if (s.storeId === storeId && s.invoiceNo) {
        const trimmed = s.invoiceNo.trim();
        if (/^\d{1,8}$/.test(trimmed)) {
          const n = parseInt(trimmed, 10);
          if (!isNaN(n) && n > scanMax) scanMax = n;
        }
      }
    }
    const nextSeq = Math.max(1000, scanMax) + 1;
    localDb.counters[counterId] = nextSeq;
    saveLocalDb();
    return String(nextSeq);
  },

  async findById(storeId: string, id: string): Promise<SaleDoc | null> {
    const cachedList = cache.get<SaleDoc[]>(`sales:${storeId}`);
    if (cachedList) {
      const found = cachedList.find((s) => s._id === id || (s as any).id === id);
      if (found) return found;
    }
    return cache.getOrSet(`sale:${storeId}:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('sales').findOne({ ...buildIdQuery(id), ...buildStoreQuery(storeId) });
        return normalizeDoc<SaleDoc>(doc);
      }
      const doc = localDb.sales.find((s) => (s._id === id || (s as any).id === id) && s.storeId === storeId) || null;
      return normalizeDoc<SaleDoc>(doc);
    }, 60000);
  },

  async findByOfflineId(storeId: string, offlineId?: string, invoiceNo?: string): Promise<SaleDoc | null> {
    if (!storeId || (!offlineId && !invoiceNo)) return null;
    if (isUsingRemoteMongo && nativeDb) {
      const orConds: any[] = [];
      if (offlineId) orConds.push({ offlineId });
      if (invoiceNo && invoiceNo.startsWith('OFF-')) orConds.push({ invoiceNo });
      if (orConds.length === 0) return null;
      const doc = await nativeDb.collection<any>('sales').findOne({
        ...buildStoreQuery(storeId),
        $or: orConds,
      });
      return normalizeDoc<SaleDoc>(doc);
    }
    const found = localDb.sales.find(
      (s) =>
        s.storeId === storeId &&
        ((offlineId && s.offlineId === offlineId) ||
          (invoiceNo && invoiceNo.startsWith('OFF-') && s.invoiceNo === invoiceNo))
    ) || null;
    return normalizeDoc<SaleDoc>(found);
  },

  async create(sale: Omit<SaleDoc, '_id'>): Promise<SaleDoc> {
    if (!sale.storeId) {
      throw new Error('storeId is required to complete sale.');
    }

    const isCancelled = sale.status === 'cancelled';
    const allProducts = await ProductsRepo.getAll(sale.storeId);
    const prodMap = new Map<string, ProductDoc>();
    for (const p of allProducts) {
      prodMap.set(p._id, p);
      if ((p as any).id) prodMap.set((p as any).id, p);
    }

    const enrichedItems = [];
    const requestedTotals = new Map<string, number>();
    for (const item of sale.items) {
      let prod = prodMap.get(item.productId);
      if (!prod) {
        prod = (await ProductsRepo.findById(sale.storeId, item.productId)) || undefined;
      }
      if (!prod) throw new Error(`Product "${item.productName}" does not belong to store ${sale.storeId}.`);
      const nextRequested = (requestedTotals.get(item.productId) || 0) + item.quantity;
      requestedTotals.set(item.productId, nextRequested);
      if (!isCancelled && prod.stock < nextRequested) {
        throw new Error(`Insufficient stock for "${prod.name}". Available: ${prod.stock}, Requested: ${nextRequested}`);
      }
      enrichedItems.push({
        ...item,
        costPrice: typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : (prod.costPrice ?? 0),
      });
    }

    if (!isCancelled && requestedTotals.size > 0) {
      const deltas = Array.from(requestedTotals.entries()).map(([productId, qty]) => ({
        productId,
        delta: -qty,
      }));
      await ProductsRepo.adjustStockDeltas(sale.storeId, deltas);
    }

    const newDoc: SaleDoc = {
      ...sale,
      items: enrichedItems,
      _id: `sale_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('sales').insertOne(newDoc);
    } else {
      localDb.sales.unshift(newDoc);
      saveLocalDb();
    }

    cache.invalidateSales(sale.storeId);
    cache.invalidateProducts(sale.storeId);

    const normalizedSale = normalizeDoc<SaleDoc>(newDoc);

    // Record into permanent sales summary if completed
    if (normalizedSale.status === 'completed' && saleLifecycleHooks.onSaleCompleted) {
      try {
        await saleLifecycleHooks.onSaleCompleted(normalizedSale);
      } catch (err) {
        console.warn('[SalesSummary] Failed to record completed sale summary:', err);
      }
    }

    // Auto-record in Due Book / Customer Ledger if paymentMethod is 'Due' or partial payment
    const isDigital =
      sale.paymentMethod === 'bKash' || sale.paymentMethod === 'Nagad' || sale.paymentMethod === 'Card';
    const hasPartialReceived =
      typeof sale.amountReceived === 'number' && sale.amountReceived >= 0 && sale.amountReceived < sale.total;
    const dueAmount =
      isCancelled
        ? 0
        : sale.paymentMethod === 'Due'
        ? Math.max(0, Math.round((sale.total - (hasPartialReceived ? sale.amountReceived! : 0)) * 100) / 100)
        : sale.exchangeFromInvoiceNo && hasPartialReceived
        ? Math.max(0, Math.round((sale.total - sale.amountReceived!) * 100) / 100)
        : isDigital
        ? 0
        : hasPartialReceived
        ? Math.max(0, Math.round((sale.total - sale.amountReceived!) * 100) / 100)
        : 0;

    if (dueAmount > 0 && (sale.customerPhone || sale.customerName)) {
      try {
        await CustomersRepo.addDueTransaction(sale.storeId, {
          customerName: sale.customerName || 'Customer',
          customerPhone: sale.customerPhone || '',
          amount: dueAmount,
          invoiceNo: newDoc.invoiceNo,
          date: newDoc.createdAt,
          note: `বাকি বিক্রয় (Invoice #${newDoc.invoiceNo})`,
        });
      } catch (err) {
        console.warn('[CustomersRepo] Failed to record due for sale:', err);
      }
    }

    return normalizedSale;
  },

  async refund(
    storeId: string,
    id: string,
    params?: { cashierName?: string; note?: string }
  ): Promise<SaleDoc | null> {
    let sale = await SalesRepo.findById(storeId, id);
    if (!sale || sale.status === 'refunded' || sale.status === 'cancelled') return null;

    const alreadyRefunded = Number(sale.refundedTotal) || 0;
    const hadPriorPartial = alreadyRefunded > 0 || (sale.refundRecords && sale.refundRecords.length > 0);
    const itemsToReturn: Array<{
      productId: string;
      productName: string;
      quantity: number;
      unitPrice: number;
      refundAmount: number;
      costRecovered: number;
    }> = [];

    let remainingSubtotal = 0;
    let remainingCost = 0;
    let remainingQtyTotal = 0;

    const updatedItems = (sale.items || []).map((item) => {
      const prevReturned = Math.max(0, Number(item.returnedQuantity) || 0);
      const remQty = Math.max(0, (Number(item.quantity) || 0) - prevReturned);
      if (remQty > 0) {
        const unitCost = typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : 0;
        const lineSub = (Number(item.unitPrice) || 0) * remQty;
        const lineCost = unitCost * remQty;
        remainingSubtotal += lineSub;
        remainingCost += lineCost;
        remainingQtyTotal += remQty;
        itemsToReturn.push({
          productId: item.productId,
          productName: item.productName,
          quantity: remQty,
          unitPrice: Number(item.unitPrice) || 0,
          refundAmount: Math.round(lineSub * 100) / 100,
          costRecovered: Math.round(lineCost * 100) / 100,
        });
      }
      return {
        ...item,
        returnedQuantity: Number(item.quantity) || 0,
      };
    });

    const remainingRefundableTotal = Math.max(0, Math.round((sale.total - alreadyRefunded) * 100) / 100);
    const prevTaxReversed = (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0);
    const prevDiscountReversed = (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0);
    const remainingTax = Math.max(0, Math.round(((sale.taxAmount || 0) - prevTaxReversed) * 100) / 100);
    const remainingDiscount = Math.max(0, Math.round(((sale.discountAmount || 0) - prevDiscountReversed) * 100) / 100);
    const remainingProfit = Math.round((remainingRefundableTotal - remainingTax - remainingCost) * 100) / 100;

    // Reverse only remaining unpaid customer due if applicable
    const wasDigital =
      sale.paymentMethod === 'bKash' || sale.paymentMethod === 'Nagad' || sale.paymentMethod === 'Card';
    const hasPartialReceived =
      typeof sale.amountReceived === 'number' && sale.amountReceived >= 0 && sale.amountReceived < sale.total;
    const originalUnpaidDue =
      sale.paymentMethod === 'Due'
        ? Math.max(0, sale.total - (hasPartialReceived ? sale.amountReceived! : 0))
        : sale.exchangeFromInvoiceNo && hasPartialReceived
        ? Math.max(0, sale.total - sale.amountReceived!)
        : wasDigital
        ? 0
        : hasPartialReceived
        ? Math.max(0, sale.total - sale.amountReceived!)
        : 0;
    const prevDueReversed = (sale.refundRecords || []).reduce(
      (acc, r) => acc + (typeof r.dueReversed === 'number' ? r.dueReversed : (Number(r.returnAmount) || 0)),
      0
    );
    const remainingOriginalDue = Math.max(0, Math.round((originalUnpaidDue - prevDueReversed) * 100) / 100);
    const dueAmountToReverse = Math.min(remainingOriginalDue, remainingRefundableTotal);

    const recordId = `ref_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const fullRecord: SaleAdjustmentRecord = {
      id: recordId,
      type: 'full_refund',
      createdAt: new Date().toISOString(),
      cashierName: params?.cashierName || sale.cashierName || 'Staff',
      note: params?.note,
      returnedItems: itemsToReturn,
      returnSubtotal: Math.round(remainingSubtotal * 100) / 100,
      returnAmount: remainingRefundableTotal,
      taxReversed: remainingTax,
      discountReversed: remainingDiscount,
      costRecovered: Math.round(remainingCost * 100) / 100,
      profitReversed: remainingProfit,
      dueReversed: dueAmountToReverse,
      becameFullyRefunded: true,
    };

    const nextRecords = [...(sale.refundRecords || []), fullRecord];
    const nextRefundedTotal = Math.round((alreadyRefunded + remainingRefundableTotal) * 100) / 100;

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('sales').updateOne(
        { ...buildIdQuery(id), ...buildStoreQuery(storeId) },
        {
          $set: {
            status: 'refunded',
            items: updatedItems,
            refundedTotal: nextRefundedTotal,
            refundRecords: nextRecords,
          },
        }
      );
      sale = {
        ...sale,
        status: 'refunded',
        items: updatedItems,
        refundedTotal: nextRefundedTotal,
        refundRecords: nextRecords,
      };
    } else {
      const found = localDb.sales.find((s) => (s._id === id || (s as any).id === id) && s.storeId === storeId);
      if (!found || found.status === 'refunded' || found.status === 'cancelled') return null;
      found.status = 'refunded';
      found.items = updatedItems;
      found.refundedTotal = nextRefundedTotal;
      found.refundRecords = nextRecords;
      saveLocalDb();
      sale = found;
    }

    if (itemsToReturn.length > 0) {
      await ProductsRepo.adjustStockDeltas(
        storeId,
        itemsToReturn.map((item) => ({ productId: item.productId, delta: item.quantity }))
      );
    }

    if (dueAmountToReverse > 0 && (sale.customerPhone || sale.customerName)) {
      try {
        await CustomersRepo.reverseDueTransaction(storeId, {
          customerPhone: sale.customerPhone,
          customerName: sale.customerName,
          amount: dueAmountToReverse,
          invoiceNo: sale.invoiceNo,
          note: `রিফান্ড সমন্বয় - বকেয়া কর্তন (Invoice #${sale.invoiceNo})`,
        });
      } catch (err) {
        console.warn('[CustomersRepo] Failed to reverse due for refund:', err);
      }
    }

    cache.invalidateSales(storeId);
    cache.invalidateProducts(storeId);
    cache.invalidateCustomers(storeId);
    const normalizedSale = normalizeDoc<SaleDoc>(sale);

    if (hadPriorPartial && saleLifecycleHooks.onPartialSaleRefunded) {
      try {
        await saleLifecycleHooks.onPartialSaleRefunded(normalizedSale, {
          recordId,
          revenueReversed: remainingRefundableTotal,
          profitReversed: remainingProfit,
          costRecovered: Math.round(remainingCost * 100) / 100,
          taxReversed: remainingTax,
          discountReversed: remainingDiscount,
          itemsReturned: remainingQtyTotal,
          becameFullyRefunded: true,
        });
      } catch (err) {
        console.warn('[SalesSummary] Failed to record remaining refund summary:', err);
      }
    } else if (saleLifecycleHooks.onSaleRefunded) {
      try {
        await saleLifecycleHooks.onSaleRefunded(normalizedSale);
      } catch (err) {
        console.warn('[SalesSummary] Failed to record refund summary:', err);
      }
    }
    return normalizedSale;
  },

  async partialRefund(
    storeId: string,
    id: string,
    params: {
      returnedItems: Array<{ productId: string; quantity: number }>;
      cashierName?: string;
      note?: string;
    }
  ): Promise<{ sale: SaleDoc; record: SaleAdjustmentRecord }> {
    let sale = await SalesRepo.findById(storeId, id);
    if (!sale) throw new Error('Sale record not found.');
    if (sale.status === 'refunded' || sale.status === 'cancelled') {
      throw new Error('This sale is already refunded or cancelled.');
    }

    const reqMap = new Map<string, number>();
    for (const r of params.returnedItems || []) {
      const q = Math.floor(Number(r.quantity) || 0);
      if (q > 0 && r.productId) {
        reqMap.set(r.productId, (reqMap.get(r.productId) || 0) + q);
      }
    }
    if (reqMap.size === 0) {
      throw new Error('Select at least 1 item quantity to refund.');
    }

    const totalOrderGross = (sale.items || []).reduce(
      (acc, it) => acc + (Number(it.totalPrice) || (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0)),
      0
    );
    const alreadyRefunded = Number(sale.refundedTotal) || 0;
    const remainingRefundableTotal = Math.max(0, Math.round((sale.total - alreadyRefunded) * 100) / 100);

    const remainingToAllocate = new Map(reqMap);
    const returnedEntries: SaleAdjustmentReturnedItem[] = [];
    let returnedSubtotal = 0;
    let returnedCost = 0;
    let returnedQtyCount = 0;

    const updatedItems = (sale.items || []).map((item) => {
      const prevReturned = Math.max(0, Number(item.returnedQuantity) || 0);
      const availQty = Math.max(0, (Number(item.quantity) || 0) - prevReturned);
      const wantQty = remainingToAllocate.get(item.productId) || 0;
      const takeQty = Math.min(availQty, wantQty);

      if (takeQty > 0) {
        remainingToAllocate.set(item.productId, wantQty - takeQty);
        const unitPrice = Number(item.unitPrice) || 0;
        const unitCost = typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : 0;
        const lineSub = unitPrice * takeQty;
        const lineCost = unitCost * takeQty;
        returnedSubtotal += lineSub;
        returnedCost += lineCost;
        returnedQtyCount += takeQty;
        returnedEntries.push({
          productId: item.productId,
          productName: item.productName,
          quantity: takeQty,
          unitPrice,
          refundAmount: Math.round(lineSub * 100) / 100,
          costRecovered: Math.round(lineCost * 100) / 100,
        });
      }

      return {
        ...item,
        returnedQuantity: prevReturned + takeQty,
      };
    });

    for (const [prodId, left] of remainingToAllocate.entries()) {
      if (left > 0) {
        throw new Error(`Requested return quantity exceeds remaining returnable quantity for product ${prodId}.`);
      }
    }
    if (returnedQtyCount === 0) {
      throw new Error('No returnable item quantities matched.');
    }

    const totalRemainingAfter = updatedItems.reduce(
      (sum, it) => sum + Math.max(0, (Number(it.quantity) || 0) - (Number(it.returnedQuantity) || 0)),
      0
    );
    const becameFullyRefunded = totalRemainingAfter === 0;

    const proportion = totalOrderGross > 0 ? Math.min(1, returnedSubtotal / totalOrderGross) : 0;
    const prevTaxReversed = (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0);
    const prevDiscountReversed = (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0);

    const returnAmount = becameFullyRefunded
      ? remainingRefundableTotal
      : Math.min(remainingRefundableTotal, Math.round(sale.total * proportion * 100) / 100);
    const taxReversed = becameFullyRefunded
      ? Math.max(0, Math.round(((sale.taxAmount || 0) - prevTaxReversed) * 100) / 100)
      : Math.round((sale.taxAmount || 0) * proportion * 100) / 100;
    const discountReversed = becameFullyRefunded
      ? Math.max(0, Math.round(((sale.discountAmount || 0) - prevDiscountReversed) * 100) / 100)
      : Math.round((sale.discountAmount || 0) * proportion * 100) / 100;
    const profitReversed = Math.round((returnAmount - taxReversed - returnedCost) * 100) / 100;

    // Distribute exact proportional refundAmount onto entries so UI receipt matches sum cleanly
    if (returnedSubtotal > 0 && returnAmount !== returnedSubtotal) {
      let allocated = 0;
      returnedEntries.forEach((entry, i) => {
        if (i === returnedEntries.length - 1) {
          entry.refundAmount = Math.round((returnAmount - allocated) * 100) / 100;
        } else {
          const share = Math.round(returnAmount * ((entry.unitPrice * entry.quantity) / returnedSubtotal) * 100) / 100;
          entry.refundAmount = share;
          allocated += share;
        }
      });
    }

    // Reverse proportional unpaid customer due BEFORE persisting record
    const wasDigital =
      sale.paymentMethod === 'bKash' || sale.paymentMethod === 'Nagad' || sale.paymentMethod === 'Card';
    const hasPartialReceived =
      typeof sale.amountReceived === 'number' && sale.amountReceived >= 0 && sale.amountReceived < sale.total;
    const originalUnpaidDue =
      sale.paymentMethod === 'Due'
        ? Math.max(0, sale.total - (hasPartialReceived ? sale.amountReceived! : 0))
        : sale.exchangeFromInvoiceNo && hasPartialReceived
        ? Math.max(0, sale.total - sale.amountReceived!)
        : wasDigital
        ? 0
        : hasPartialReceived
        ? Math.max(0, sale.total - sale.amountReceived!)
        : 0;
    const prevDueReversed = (sale.refundRecords || []).reduce(
      (acc, r) => acc + (typeof r.dueReversed === 'number' ? r.dueReversed : (Number(r.returnAmount) || 0)),
      0
    );
    const remainingOriginalDue = Math.max(0, Math.round((originalUnpaidDue - prevDueReversed) * 100) / 100);
    const dueReversal = Math.min(remainingOriginalDue, returnAmount);

    const recordId = `pref_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const record: SaleAdjustmentRecord = {
      id: recordId,
      type: becameFullyRefunded ? 'full_refund' : 'partial_refund',
      createdAt: new Date().toISOString(),
      cashierName: params.cashierName || sale.cashierName || 'Staff',
      note: params.note,
      returnedItems: returnedEntries,
      returnSubtotal: Math.round(returnedSubtotal * 100) / 100,
      returnAmount,
      taxReversed,
      discountReversed,
      costRecovered: Math.round(returnedCost * 100) / 100,
      profitReversed,
      dueReversed: dueReversal,
      becameFullyRefunded,
    };

    const nextStatus: SaleDoc['status'] = becameFullyRefunded ? 'refunded' : 'partially_refunded';
    const nextRefundedTotal = Math.round((alreadyRefunded + returnAmount) * 100) / 100;
    const nextRecords = [...(sale.refundRecords || []), record];

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('sales').updateOne(
        { ...buildIdQuery(id), ...buildStoreQuery(storeId) },
        {
          $set: {
            status: nextStatus,
            items: updatedItems,
            refundedTotal: nextRefundedTotal,
            refundRecords: nextRecords,
          },
        }
      );
      sale = {
        ...sale,
        status: nextStatus,
        items: updatedItems,
        refundedTotal: nextRefundedTotal,
        refundRecords: nextRecords,
      };
    } else {
      const found = localDb.sales.find((s) => (s._id === id || (s as any).id === id) && s.storeId === storeId);
      if (!found) throw new Error('Sale record not found.');
      found.status = nextStatus;
      found.items = updatedItems;
      found.refundedTotal = nextRefundedTotal;
      found.refundRecords = nextRecords;
      saveLocalDb();
      sale = found;
    }

    if (returnedEntries.length > 0) {
      await ProductsRepo.adjustStockDeltas(
        storeId,
        returnedEntries.map((entry) => ({ productId: entry.productId, delta: entry.quantity }))
      );
    }

    if (dueReversal > 0 && (sale.customerPhone || sale.customerName)) {
      try {
        await CustomersRepo.reverseDueTransaction(storeId, {
          customerPhone: sale.customerPhone,
          customerName: sale.customerName,
          amount: dueReversal,
          invoiceNo: sale.invoiceNo,
          note: `আংশিক রিফান্ড - বকেয়া সমন্বয় (Invoice #${sale.invoiceNo})`,
        });
      } catch (err) {
        console.warn('[CustomersRepo] Failed to reverse due for partial refund:', err);
      }
    }

    cache.invalidateSales(storeId);
    cache.invalidateProducts(storeId);
    cache.invalidateCustomers(storeId);
    const normalizedSale = normalizeDoc<SaleDoc>(sale);

    if (saleLifecycleHooks.onPartialSaleRefunded) {
      try {
        await saleLifecycleHooks.onPartialSaleRefunded(normalizedSale, {
          recordId,
          revenueReversed: returnAmount,
          profitReversed,
          costRecovered: Math.round(returnedCost * 100) / 100,
          taxReversed,
          discountReversed,
          itemsReturned: returnedQtyCount,
          becameFullyRefunded,
        });
      } catch (err) {
        console.warn('[SalesSummary] Failed to record partial refund summary:', err);
      }
    }

    return { sale: normalizedSale, record };
  },

  async exchange(
    storeId: string,
    id: string,
    params: {
      returnedItems: Array<{ productId: string; quantity: number }>;
      exchangeItems: Array<{ productId: string; quantity: number; unitPrice?: number }>;
      settlementMethod?: 'Cash' | 'bKash' | 'Nagad' | 'Card' | 'Due';
      cashierId?: string;
      cashierName?: string;
      note?: string;
    }
  ): Promise<{ originalSale: SaleDoc; exchangeSale: SaleDoc; record: SaleAdjustmentRecord }> {
    let sale = await SalesRepo.findById(storeId, id);
    if (!sale) throw new Error('Sale record not found.');
    if (sale.status === 'refunded' || sale.status === 'cancelled') {
      throw new Error('This sale is already refunded or cancelled.');
    }

    const reqReturnMap = new Map<string, number>();
    for (const r of params.returnedItems || []) {
      const q = Math.floor(Number(r.quantity) || 0);
      if (q > 0 && r.productId) {
        reqReturnMap.set(r.productId, (reqReturnMap.get(r.productId) || 0) + q);
      }
    }
    if (reqReturnMap.size === 0) {
      throw new Error('Select at least 1 returned item for exchange.');
    }

    const reqExchangeList = (params.exchangeItems || [])
      .map((ex) => ({
        productId: ex.productId,
        quantity: Math.floor(Number(ex.quantity) || 0),
        unitPrice: ex.unitPrice !== undefined ? Number(ex.unitPrice) : undefined,
      }))
      .filter((ex) => ex.productId && ex.quantity > 0);
    if (reqExchangeList.length === 0) {
      throw new Error('Select at least 1 replacement product for exchange.');
    }

    // Validate stock of replacement products (factoring in same-product returns!)
    const mergedExchangeMap = new Map<string, number>();
    for (const ex of reqExchangeList) {
      mergedExchangeMap.set(ex.productId, (mergedExchangeMap.get(ex.productId) || 0) + ex.quantity);
    }

    const resolvedExchangeItems: SaleAdjustmentExchangeItem[] = [];
    for (const ex of reqExchangeList) {
      const prod = await ProductsRepo.findById(storeId, ex.productId);
      if (!prod) throw new Error(`Replacement product ${ex.productId} not found in store.`);
      const totalRequestedForProd = mergedExchangeMap.get(ex.productId) || 0;
      const returnCreditQtyForSameProd = reqReturnMap.get(ex.productId) || 0;
      if (prod.stock + returnCreditQtyForSameProd < totalRequestedForProd) {
        throw new Error(
          `Insufficient stock for "${prod.name}". Available: ${prod.stock + returnCreditQtyForSameProd}, Requested: ${totalRequestedForProd}`
        );
      }
      const unitPrice = ex.unitPrice !== undefined && ex.unitPrice >= 0 ? ex.unitPrice : prod.price;
      resolvedExchangeItems.push({
        productId: prod._id,
        productName: prod.name,
        quantity: ex.quantity,
        unitPrice,
        totalPrice: Math.round(unitPrice * ex.quantity * 100) / 100,
        costPrice: typeof prod.costPrice === 'number' && prod.costPrice >= 0 ? prod.costPrice : 0,
      });
    }

    // Validate return quantities against remaining unreturned quantities
    const totalOrderGross = (sale.items || []).reduce(
      (acc, it) => acc + (Number(it.totalPrice) || (Number(it.unitPrice) || 0) * (Number(it.quantity) || 0)),
      0
    );
    const alreadyRefunded = Number(sale.refundedTotal) || 0;
    const remainingRefundableTotal = Math.max(0, Math.round((sale.total - alreadyRefunded) * 100) / 100);

    const remainingToAllocate = new Map(reqReturnMap);
    const returnedEntries: SaleAdjustmentReturnedItem[] = [];
    let returnedSubtotal = 0;
    let returnedCost = 0;
    let returnedQtyCount = 0;

    const updatedItems = (sale.items || []).map((item) => {
      const prevReturned = Math.max(0, Number(item.returnedQuantity) || 0);
      const availQty = Math.max(0, (Number(item.quantity) || 0) - prevReturned);
      const wantQty = remainingToAllocate.get(item.productId) || 0;
      const takeQty = Math.min(availQty, wantQty);

      if (takeQty > 0) {
        remainingToAllocate.set(item.productId, wantQty - takeQty);
        const unitPrice = Number(item.unitPrice) || 0;
        const unitCost = typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : 0;
        const lineSub = unitPrice * takeQty;
        const lineCost = unitCost * takeQty;
        returnedSubtotal += lineSub;
        returnedCost += lineCost;
        returnedQtyCount += takeQty;
        returnedEntries.push({
          productId: item.productId,
          productName: item.productName,
          quantity: takeQty,
          unitPrice,
          refundAmount: Math.round(lineSub * 100) / 100,
          costRecovered: Math.round(lineCost * 100) / 100,
        });
      }

      return {
        ...item,
        returnedQuantity: prevReturned + takeQty,
      };
    });

    for (const [prodId, left] of remainingToAllocate.entries()) {
      if (left > 0) {
        throw new Error(`Requested return quantity exceeds remaining returnable quantity for product ${prodId}.`);
      }
    }

    const totalRemainingAfter = updatedItems.reduce(
      (sum, it) => sum + Math.max(0, (Number(it.quantity) || 0) - (Number(it.returnedQuantity) || 0)),
      0
    );
    const becameFullyRefunded = totalRemainingAfter === 0;

    const proportion = totalOrderGross > 0 ? Math.min(1, returnedSubtotal / totalOrderGross) : 0;
    const prevTaxReversed = (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0);
    const prevDiscountReversed = (sale.refundRecords || []).reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0);

    const returnCredit = becameFullyRefunded
      ? remainingRefundableTotal
      : Math.min(remainingRefundableTotal, Math.round(sale.total * proportion * 100) / 100);
    const taxReversed = becameFullyRefunded
      ? Math.max(0, Math.round(((sale.taxAmount || 0) - prevTaxReversed) * 100) / 100)
      : Math.round((sale.taxAmount || 0) * proportion * 100) / 100;
    const discountReversed = becameFullyRefunded
      ? Math.max(0, Math.round(((sale.discountAmount || 0) - prevDiscountReversed) * 100) / 100)
      : Math.round((sale.discountAmount || 0) * proportion * 100) / 100;
    const profitReversed = Math.round((returnCredit - taxReversed - returnedCost) * 100) / 100;

    if (returnedSubtotal > 0 && returnCredit !== returnedSubtotal) {
      let allocated = 0;
      returnedEntries.forEach((entry, i) => {
        if (i === returnedEntries.length - 1) {
          entry.refundAmount = Math.round((returnCredit - allocated) * 100) / 100;
        } else {
          const share = Math.round(returnCredit * ((entry.unitPrice * entry.quantity) / returnedSubtotal) * 100) / 100;
          entry.refundAmount = share;
          allocated += share;
        }
      });
    }

    const exchangeSubtotal = Math.round(
      resolvedExchangeItems.reduce((acc, ex) => acc + ex.totalPrice, 0) * 100
    ) / 100;
    const netDifference = Math.round((exchangeSubtotal - returnCredit) * 100) / 100;
    const settlementMethod = params.settlementMethod || (sale.paymentMethod === 'Due' ? 'Due' : 'Cash');

    // Step 1: Return old items to stock FIRST so same-product swap has available stock
    if (returnedEntries.length > 0) {
      await ProductsRepo.adjustStockDeltas(
        storeId,
        returnedEntries.map((entry) => ({ productId: entry.productId, delta: entry.quantity }))
      );
    }

    // Reverse proportional unpaid customer due if original sale had Due
    const wasDigital =
      sale.paymentMethod === 'bKash' || sale.paymentMethod === 'Nagad' || sale.paymentMethod === 'Card';
    const hasPartialReceived =
      typeof sale.amountReceived === 'number' && sale.amountReceived >= 0 && sale.amountReceived < sale.total;
    const originalUnpaidDue =
      sale.paymentMethod === 'Due'
        ? Math.max(0, sale.total - (hasPartialReceived ? sale.amountReceived! : 0))
        : sale.exchangeFromInvoiceNo && hasPartialReceived
        ? Math.max(0, sale.total - sale.amountReceived!)
        : wasDigital
        ? 0
        : hasPartialReceived
        ? Math.max(0, sale.total - sale.amountReceived!)
        : 0;
    const prevDueReversed = (sale.refundRecords || []).reduce(
      (acc, r) => acc + (typeof r.dueReversed === 'number' ? r.dueReversed : (Number(r.returnAmount) || 0)),
      0
    );
    const remainingOriginalDue = Math.max(0, Math.round((originalUnpaidDue - prevDueReversed) * 100) / 100);
    const dueReversal = Math.min(remainingOriginalDue, returnCredit);

    if (dueReversal > 0 && (sale.customerPhone || sale.customerName)) {
      try {
        await CustomersRepo.reverseDueTransaction(storeId, {
          customerPhone: sale.customerPhone,
          customerName: sale.customerName,
          amount: dueReversal,
          invoiceNo: sale.invoiceNo,
          note: `পণ্য পরিবর্তন সমন্বয় (Invoice #${sale.invoiceNo})`,
        });
      } catch (err) {
        console.warn('[CustomersRepo] Failed to reverse due during exchange:', err);
      }
    }

    // Paid cash/digital credit actually held by the store from returned items
    const paidCreditFromReturn = Math.max(0, Math.round((returnCredit - dueReversal) * 100) / 100);
    let exchangePaymentMethod: SaleDoc['paymentMethod'] = settlementMethod;
    let exchangeAmountReceived = 0;

    if (netDifference > 0) {
      if (settlementMethod === 'Due') {
        exchangePaymentMethod = 'Due';
        exchangeAmountReceived = paidCreditFromReturn;
      } else {
        exchangePaymentMethod = settlementMethod;
        exchangeAmountReceived = Math.round((paidCreditFromReturn + netDifference) * 100) / 100;
        // If original was Due and customer pays extra cash, unpaid portion (= dueReversal) should remain on Due
        if (dueReversal > 0) {
          exchangeAmountReceived = netDifference;
        }
      }
    } else {
      // exchangeSubtotal <= returnCredit
      exchangeAmountReceived = Math.min(exchangeSubtotal, paidCreditFromReturn);
      if (dueReversal > 0 && exchangeAmountReceived < exchangeSubtotal) {
        exchangePaymentMethod = 'Due';
      } else if (settlementMethod === 'Due') {
        exchangePaymentMethod = paidCreditFromReturn >= exchangeSubtotal ? 'Cash' : 'Due';
      }
    }

    // Step 2: Create linked Exchange Sale (automatically decrements replacement stock, logs Due if needed, updates summary)
    const exchangeInvoiceNo = await SalesRepo.generateNextInvoiceNo(storeId);
    const exchangeSale = await SalesRepo.create({
      storeId,
      invoiceNo: exchangeInvoiceNo,
      createdAt: new Date().toISOString(),
      items: resolvedExchangeItems,
      subtotal: exchangeSubtotal,
      discountType: 'flat',
      discountValue: 0,
      discountAmount: 0,
      taxAmount: 0,
      total: exchangeSubtotal,
      paymentMethod: exchangePaymentMethod,
      amountReceived: exchangeAmountReceived,
      changeGiven: 0,
      cashierId: params.cashierId,
      cashierName: params.cashierName || sale.cashierName || 'Staff',
      customerName: sale.customerName,
      customerPhone: sale.customerPhone,
      status: 'completed',
      exchangeFromInvoiceNo: sale.invoiceNo,
      exchangeCreditAmount: paidCreditFromReturn > 0 ? Math.min(exchangeSubtotal, paidCreditFromReturn) : 0,
    });

    const recordId = `exc_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const record: SaleAdjustmentRecord = {
      id: recordId,
      type: 'exchange',
      createdAt: new Date().toISOString(),
      cashierName: params.cashierName || sale.cashierName || 'Staff',
      note: params.note,
      returnedItems: returnedEntries,
      returnSubtotal: Math.round(returnedSubtotal * 100) / 100,
      returnAmount: returnCredit,
      taxReversed,
      discountReversed,
      costRecovered: Math.round(returnedCost * 100) / 100,
      profitReversed,
      dueReversed: dueReversal,
      becameFullyRefunded,
      exchangeItems: resolvedExchangeItems,
      exchangeSubtotal,
      netDifference,
      settlementMethod: exchangePaymentMethod,
      exchangeSaleId: exchangeSale._id,
      exchangeInvoiceNo: exchangeSale.invoiceNo,
    };

    const nextStatus: SaleDoc['status'] = becameFullyRefunded ? 'refunded' : 'partially_refunded';
    const nextRefundedTotal = Math.round((alreadyRefunded + returnCredit) * 100) / 100;
    const nextRecords = [...(sale.refundRecords || []), record];

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('sales').updateOne(
        { ...buildIdQuery(id), ...buildStoreQuery(storeId) },
        {
          $set: {
            status: nextStatus,
            items: updatedItems,
            refundedTotal: nextRefundedTotal,
            refundRecords: nextRecords,
          },
        }
      );
      sale = {
        ...sale,
        status: nextStatus,
        items: updatedItems,
        refundedTotal: nextRefundedTotal,
        refundRecords: nextRecords,
      };
    } else {
      const found = localDb.sales.find((s) => (s._id === id || (s as any).id === id) && s.storeId === storeId);
      if (found) {
        found.status = nextStatus;
        found.items = updatedItems;
        found.refundedTotal = nextRefundedTotal;
        found.refundRecords = nextRecords;
        saveLocalDb();
        sale = found;
      }
    }

    cache.invalidateSales(storeId);
    cache.invalidateProducts(storeId);
    cache.invalidateCustomers(storeId);
    const normalizedOriginal = normalizeDoc<SaleDoc>(sale);

    if (saleLifecycleHooks.onPartialSaleRefunded) {
      try {
        await saleLifecycleHooks.onPartialSaleRefunded(normalizedOriginal, {
          recordId,
          revenueReversed: returnCredit,
          profitReversed,
          costRecovered: Math.round(returnedCost * 100) / 100,
          taxReversed,
          discountReversed,
          itemsReturned: returnedQtyCount,
          becameFullyRefunded,
        });
      } catch (err) {
        console.warn('[SalesSummary] Failed to record exchange return summary:', err);
      }
    }

    return {
      originalSale: normalizedOriginal,
      exchangeSale,
      record,
    };
  },

  async cancel(storeId: string, id: string): Promise<SaleDoc | null> {
    let sale = await SalesRepo.findById(storeId, id);
    if (!sale || sale.status === 'cancelled' || sale.status === 'refunded') return null;

    const wasCompleted = sale.status === 'completed';
    const wasPartial = sale.status === 'partially_refunded';

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('sales').updateOne({ ...buildIdQuery(id), ...buildStoreQuery(storeId) }, { $set: { status: 'cancelled' } });
      sale.status = 'cancelled';
    } else {
      const found = localDb.sales.find((s) => (s._id === id || (s as any).id === id) && s.storeId === storeId);
      if (!found || found.status === 'cancelled' || found.status === 'refunded') return null;
      found.status = 'cancelled';
      saveLocalDb();
      sale = found;
    }

    if (wasCompleted || wasPartial) {
      const returnDeltas = (sale.items || [])
        .map((item) => {
          const prevReturned = Math.max(0, Number(item.returnedQuantity) || 0);
          const remQty = Math.max(0, (Number(item.quantity) || 0) - prevReturned);
          return { productId: item.productId, delta: remQty };
        })
        .filter((d) => d.delta > 0);
      if (returnDeltas.length > 0) {
        await ProductsRepo.adjustStockDeltas(storeId, returnDeltas);
      }

      const wasDigital =
        sale.paymentMethod === 'bKash' || sale.paymentMethod === 'Nagad' || sale.paymentMethod === 'Card';
      const hasPartialReceived =
        typeof sale.amountReceived === 'number' && sale.amountReceived >= 0 && sale.amountReceived < sale.total;
      const originalUnpaidDue =
        sale.paymentMethod === 'Due'
          ? Math.max(0, sale.total - (hasPartialReceived ? sale.amountReceived! : 0))
          : sale.exchangeFromInvoiceNo && hasPartialReceived
          ? Math.max(0, sale.total - sale.amountReceived!)
          : wasDigital
          ? 0
          : hasPartialReceived
          ? Math.max(0, sale.total - sale.amountReceived!)
          : 0;
      const prevDueReversed = (sale.refundRecords || []).reduce(
        (acc, r) => acc + (typeof r.dueReversed === 'number' ? r.dueReversed : (Number(r.returnAmount) || 0)),
        0
      );
      const alreadyRefunded = Number(sale.refundedTotal) || 0;
      const remainingTotal = Math.max(0, Math.round((sale.total - alreadyRefunded) * 100) / 100);
      const dueAmountToReverse = Math.min(
        Math.max(0, Math.round((originalUnpaidDue - prevDueReversed) * 100) / 100),
        remainingTotal
      );

      if (dueAmountToReverse > 0 && (sale.customerPhone || sale.customerName)) {
        try {
          await CustomersRepo.reverseDueTransaction(storeId, {
            customerPhone: sale.customerPhone,
            customerName: sale.customerName,
            amount: dueAmountToReverse,
            invoiceNo: sale.invoiceNo,
            note: `বাতিল সমন্বয় - বকেয়া কর্তন (Invoice #${sale.invoiceNo})`,
          });
        } catch (err) {
          console.warn('[CustomersRepo] Failed to reverse due for cancel:', err);
        }
      }
    }

    cache.invalidateSales(storeId);
    cache.invalidateProducts(storeId);
    cache.invalidateCustomers(storeId);
    const normalizedSale = normalizeDoc<SaleDoc>(sale);

    if (wasCompleted && saleLifecycleHooks.onSaleRefunded) {
      try {
        await saleLifecycleHooks.onSaleRefunded(normalizedSale);
      } catch (err) {
        console.warn('[SalesSummary] Failed to reverse cancelled sale summary:', err);
      }
    } else if (wasPartial && saleLifecycleHooks.onPartialSaleRefunded) {
      try {
        const alreadyRefunded = Number(normalizedSale.refundedTotal) || 0;
        const remainingRevenue = Math.max(0, Math.round((normalizedSale.total - alreadyRefunded) * 100) / 100);
        const prevTaxRev = (normalizedSale.refundRecords || []).reduce((acc, r) => acc + (Number(r.taxReversed) || 0), 0);
        const prevDiscRev = (normalizedSale.refundRecords || []).reduce((acc, r) => acc + (Number(r.discountReversed) || 0), 0);
        const remTax = Math.max(0, Math.round(((normalizedSale.taxAmount || 0) - prevTaxRev) * 100) / 100);
        const remDiscount = Math.max(0, Math.round(((normalizedSale.discountAmount || 0) - prevDiscRev) * 100) / 100);
        let remCost = 0;
        let remItems = 0;
        for (const item of normalizedSale.items || []) {
          const prevRet = Math.max(0, Number(item.returnedQuantity) || 0);
          const q = Math.max(0, (Number(item.quantity) || 0) - prevRet);
          const unitCost = typeof item.costPrice === 'number' && item.costPrice >= 0 ? item.costPrice : 0;
          remCost += unitCost * q;
          remItems += q;
        }
        remCost = Math.round(remCost * 100) / 100;
        const remProfit = Math.round((remainingRevenue - remTax - remCost) * 100) / 100;

        await saleLifecycleHooks.onPartialSaleRefunded(normalizedSale, {
          recordId: `cancel_${normalizedSale._id}`,
          revenueReversed: remainingRevenue,
          profitReversed: remProfit,
          costRecovered: remCost,
          taxReversed: remTax,
          discountReversed: remDiscount,
          itemsReturned: remItems,
          becameFullyRefunded: true,
        });
      } catch (err) {
        console.warn('[SalesSummary] Failed to reverse partially refunded cancelled sale summary:', err);
      }
    }
    return normalizedSale;
  },
};

export const CustomersRepo = {
  async getAll(storeId: string): Promise<CustomerDoc[]> {
    if (!storeId) return [];
    return cache.getOrSet(`customers:${storeId}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb.collection<any>('customers')
          .find(buildStoreQuery(storeId))
          .sort({ totalDue: -1, updatedAt: -1 })
          .toArray();
        return docs.map((d: any) => normalizeDoc<CustomerDoc>(d));
      }
      return [...(localDb.customers || [])]
        .filter((c) => c.storeId === storeId)
        .sort((a, b) => (b.totalDue || 0) - (a.totalDue || 0))
        .map((c) => normalizeDoc<CustomerDoc>(c));
    }, 20000);
  },

  async findById(storeId: string, id: string): Promise<CustomerDoc | null> {
    if (!storeId || !id) return null;
    const cachedList = cache.get<CustomerDoc[]>(`customers:${storeId}`);
    if (cachedList) {
      const found = cachedList.find((c) => c._id === id || (c as any).id === id);
      if (found) return found;
    }
    return cache.getOrSet(`customer:${storeId}:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('customers').findOne({
          ...buildIdQuery(id),
          ...buildStoreQuery(storeId),
        });
        return normalizeDoc<CustomerDoc>(doc);
      }
      const doc = (localDb.customers || []).find(
        (c) => (c._id === id || (c as any).id === id) && c.storeId === storeId
      ) || null;
      return normalizeDoc<CustomerDoc>(doc);
    }, 30000);
  },

  async findByPhone(storeId: string, phone: string): Promise<CustomerDoc | null> {
    if (!storeId || !phone) return null;
    const cleanPhone = normalizeBdPhone(phone);
    if (!cleanPhone) return null;
    const rawTrimmed = phone.trim();
    const cachedList = cache.get<CustomerDoc[]>(`customers:${storeId}`);
    if (cachedList) {
      const found = cachedList.find((c) => normalizeBdPhone(c.phone) === cleanPhone || c.phone === rawTrimmed);
      if (found) return found;
    }
    if (isUsingRemoteMongo && nativeDb) {
      const orPhones = cleanPhone === rawTrimmed ? [{ phone: cleanPhone }] : [{ phone: cleanPhone }, { phone: rawTrimmed }];
      const doc = await nativeDb.collection<any>('customers').findOne({
        ...buildStoreQuery(storeId),
        $or: orPhones,
      });
      if (doc) return normalizeDoc<CustomerDoc>(doc);
      // Fallback scan for legacy differently formatted BD numbers
      const all = await CustomersRepo.getAll(storeId);
      return all.find((c) => normalizeBdPhone(c.phone) === cleanPhone) || null;
    }
    const doc = (localDb.customers || []).find(
      (c) => c.storeId === storeId && (normalizeBdPhone(c.phone) === cleanPhone || c.phone === rawTrimmed)
    ) || null;
    return normalizeDoc<CustomerDoc>(doc);
  },

  async createOrUpdate(
    storeId: string,
    data: { name: string; phone: string; address?: string; initialDue?: number; offlineOpId?: string }
  ): Promise<CustomerDoc> {
    const cleanPhone = normalizeBdPhone(data.phone);
    const cleanName = (data.name || '').trim() || 'Customer';
    const initialDue = Math.max(0, Math.round((Number(data.initialDue) || 0) * 100) / 100);
    const offlineOpId = data.offlineOpId ? String(data.offlineOpId).trim() : undefined;

    let customer: CustomerDoc | null = null;
    if (cleanPhone) {
      customer = await CustomersRepo.findByPhone(storeId, cleanPhone);
    } else if (cleanName !== 'Customer') {
      const all = await CustomersRepo.getAll(storeId);
      customer =
        all.find((c) => !normalizeBdPhone(c.phone) && c.name.trim().toLowerCase() === cleanName.toLowerCase()) || null;
    }
    const now = new Date().toISOString();

    if (customer) {
      const transactions = [...(customer.transactions || [])];
      const hasSameOfflineOp =
        Boolean(offlineOpId) &&
        (customer.offlineOpId === offlineOpId ||
          transactions.some((tx) => tx.offlineOpId === offlineOpId));
      const hasRecentDuplicateInitialDue =
        initialDue > 0 &&
        transactions.some((tx) => {
          if (tx.type !== 'due') return false;
          if (Math.abs((Number(tx.amount) || 0) - initialDue) > 0.01) return false;
          if (!((tx.note || '').includes('Initial') || (tx.note || '').includes('বকেয়া'))) return false;
          const ageMs = Date.now() - new Date(tx.date).getTime();
          return ageMs >= -5000 && ageMs <= 60000;
        });

      const appliedInitialDue = initialDue > 0 && !hasSameOfflineOp && !hasRecentDuplicateInitialDue ? initialDue : 0;
      const newDue = appliedInitialDue > 0 ? Math.round(((customer.totalDue || 0) + appliedInitialDue) * 100) / 100 : customer.totalDue;
      if (appliedInitialDue > 0) {
        transactions.unshift({
          _id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          customerId: customer._id,
          storeId,
          type: 'due',
          amount: appliedInitialDue,
          balanceAfter: newDue,
          date: now,
          note: 'পূর্বের বকেয়া (Initial Balance)',
          offlineOpId,
        });
      }

      const nextPhone = cleanPhone || normalizeBdPhone(customer.phone);

      if (isUsingRemoteMongo && nativeDb) {
        await nativeDb.collection<any>('customers').updateOne(
          { _id: customer._id },
          {
            $set: {
              name: cleanName !== 'Customer' ? cleanName : customer.name,
              phone: nextPhone,
              address: data.address !== undefined ? data.address : customer.address,
              totalDue: newDue,
              updatedAt: now,
              transactions,
            },
          }
        );
      } else {
        const found = (localDb.customers || []).find((c) => c._id === customer?._id);
        if (found) {
          found.name = cleanName !== 'Customer' ? cleanName : found.name;
          found.phone = nextPhone;
          if (data.address !== undefined) found.address = data.address;
          found.totalDue = newDue;
          found.updatedAt = now;
          found.transactions = transactions;
          saveLocalDb();
        }
      }
      cache.invalidateCustomers(storeId);
      return (await CustomersRepo.findById(storeId, customer._id))!;
    }

    const newId = `cust_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const transactions: CustomerTransactionDoc[] = [];
    if (initialDue > 0) {
      transactions.push({
        _id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        customerId: newId,
        storeId,
        type: 'due',
        amount: initialDue,
        balanceAfter: initialDue,
        date: now,
        note: 'প্রারম্ভিক বকেয়া (Initial Due)',
        offlineOpId,
      });
    }

    const newDoc: CustomerDoc = {
      _id: newId,
      storeId,
      name: cleanName,
      phone: cleanPhone,
      address: data.address || '',
      totalDue: initialDue,
      totalPaid: 0,
      createdAt: now,
      updatedAt: now,
      lastTransactionDate: initialDue > 0 ? now : undefined,
      offlineOpId,
      transactions,
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('customers').insertOne(newDoc);
    } else {
      localDb.customers = localDb.customers || [];
      localDb.customers.unshift(newDoc);
      saveLocalDb();
    }

    cache.invalidateCustomers(storeId);
    return normalizeDoc<CustomerDoc>(newDoc);
  },

  async hasOfflineOp(storeId: string, offlineOpId: string): Promise<boolean> {
    if (!storeId || !offlineOpId) return false;
    const cachedList = cache.get<CustomerDoc[]>(`customers:${storeId}`);
    if (cachedList) {
      return cachedList.some(
        (c) =>
          c.offlineOpId === offlineOpId ||
          (c.transactions || []).some((t) => t.offlineOpId === offlineOpId)
      );
    }
    if (isUsingRemoteMongo && nativeDb) {
      const hit = await nativeDb.collection<any>('customers').findOne(
        {
          ...buildStoreQuery(storeId),
          $or: [{ offlineOpId }, { 'transactions.offlineOpId': offlineOpId }],
        },
        { projection: { _id: 1 } }
      );
      return Boolean(hit);
    }
    const all = await CustomersRepo.getAll(storeId);
    return all.some(
      (c) =>
        c.offlineOpId === offlineOpId ||
        (c.transactions || []).some((t) => t.offlineOpId === offlineOpId)
    );
  },

  async addDueTransaction(
    storeId: string,
    params: {
      customerName: string;
      customerPhone: string;
      amount: number;
      invoiceNo?: string;
      note?: string;
      date?: string;
      offlineOpId?: string;
    }
  ): Promise<CustomerDoc> {
    const cleanPhone = normalizeBdPhone(params.customerPhone);
    const customer = await CustomersRepo.createOrUpdate(storeId, {
      name: params.customerName,
      phone: cleanPhone,
    });

    const dueAmt = Math.max(0, Math.round((Number(params.amount) || 0) * 100) / 100);
    const now = params.date || new Date().toISOString();
    const newDue = Math.round(((customer.totalDue || 0) + dueAmt) * 100) / 100;
    const newTx: CustomerTransactionDoc = {
      _id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      customerId: customer._id,
      storeId,
      type: 'due',
      amount: dueAmt,
      balanceAfter: newDue,
      date: now,
      invoiceNo: params.invoiceNo,
      note: params.note || (params.invoiceNo ? `বাকি ক্রয় (Invoice #${params.invoiceNo})` : 'বাকি ক্রয়'),
      offlineOpId: params.offlineOpId,
    };

    const transactions = [newTx, ...(customer.transactions || [])];

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('customers').updateOne(
        { _id: customer._id },
        {
          $set: {
            totalDue: newDue,
            lastTransactionDate: now,
            updatedAt: now,
            transactions,
          },
        }
      );
    } else {
      const found = (localDb.customers || []).find((c) => c._id === customer._id);
      if (found) {
        found.totalDue = newDue;
        found.lastTransactionDate = now;
        found.updatedAt = now;
        found.transactions = transactions;
        saveLocalDb();
      }
    }

    cache.invalidateCustomers(storeId);
    return (await CustomersRepo.findById(storeId, customer._id))!;
  },

  async addPaymentTransaction(
    storeId: string,
    customerId: string,
    params: {
      amount: number;
      paymentMethod?: string;
      note?: string;
      receivedBy?: string;
      offlineOpId?: string;
    }
  ): Promise<{ customer: CustomerDoc; transaction: CustomerTransactionDoc }> {
    const customer = await CustomersRepo.findById(storeId, customerId);
    if (!customer) throw new Error('Customer not found.');

    const paymentAmount = Math.max(0, Math.round((Number(params.amount) || 0) * 100) / 100);
    if (paymentAmount <= 0) throw new Error('Payment amount must be greater than zero.');

    const currentDue = Math.round((Number(customer.totalDue) || 0) * 100) / 100;
    if (currentDue <= 0) {
      throw new Error('কাস্টমারের কোনো বকেয়া নেই।');
    }
    if (paymentAmount > currentDue + 0.01) {
      throw new Error(`জমার পরিমাণ বকেয়ার (৳ ${currentDue}) চেয়ে বেশি হতে পারবে না।`);
    }

    const appliedPayment = Math.min(currentDue, paymentAmount);
    const now = new Date().toISOString();
    const newDue = Math.max(0, Math.round((currentDue - appliedPayment) * 100) / 100);
    const newPaid = Math.round(((customer.totalPaid || 0) + appliedPayment) * 100) / 100;

    const newTx: CustomerTransactionDoc = {
      _id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      customerId: customer._id,
      storeId,
      type: 'payment',
      amount: appliedPayment,
      balanceAfter: newDue,
      date: now,
      paymentMethod: params.paymentMethod || 'Cash',
      note: params.note || 'বকেয়া টাকা জমা',
      receivedBy: params.receivedBy,
      offlineOpId: params.offlineOpId,
    };

    const transactions = [newTx, ...(customer.transactions || [])];

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('customers').updateOne(
        { _id: customer._id },
        {
          $set: {
            totalDue: newDue,
            totalPaid: newPaid,
            lastTransactionDate: now,
            updatedAt: now,
            transactions,
          },
        }
      );
    } else {
      const found = (localDb.customers || []).find((c) => c._id === customer._id);
      if (found) {
        found.totalDue = newDue;
        found.totalPaid = newPaid;
        found.lastTransactionDate = now;
        found.updatedAt = now;
        found.transactions = transactions;
        saveLocalDb();
      }
    }

    cache.invalidateCustomers(storeId);
    const updated = (await CustomersRepo.findById(storeId, customer._id))!;
    return { customer: updated, transaction: newTx };
  },

  async reverseDueTransaction(
    storeId: string,
    params: {
      customerPhone?: string;
      customerName?: string;
      amount: number;
      invoiceNo?: string;
      note?: string;
    }
  ): Promise<CustomerDoc | null> {
    const cleanPhone = normalizeBdPhone(params.customerPhone);
    if (!cleanPhone && !params.customerName) return null;

    let customer: CustomerDoc | null = null;
    if (cleanPhone) {
      customer = await CustomersRepo.findByPhone(storeId, cleanPhone);
    }
    if (!customer && params.customerName && params.customerName !== 'Customer') {
      const all = await CustomersRepo.getAll(storeId);
      customer = all.find((c) => c.name.toLowerCase() === params.customerName!.trim().toLowerCase()) || null;
    }

    if (!customer) return null;

    const reverseAmount = Math.max(0, Math.round((Number(params.amount) || 0) * 100) / 100);
    if (reverseAmount <= 0) return customer;

    const now = new Date().toISOString();
    const newDue = Math.max(0, Math.round(((customer.totalDue || 0) - reverseAmount) * 100) / 100);

    const newTx: CustomerTransactionDoc = {
      _id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      customerId: customer._id,
      storeId,
      type: 'payment',
      amount: reverseAmount,
      balanceAfter: newDue,
      date: now,
      invoiceNo: params.invoiceNo,
      note: params.note || (params.invoiceNo ? `রিফান্ড সমন্বয় - বকেয়া কর্তন (Invoice #${params.invoiceNo})` : 'রিফান্ড সমন্বয়'),
    };

    const transactions = [newTx, ...(customer.transactions || [])];

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('customers').updateOne(
        { _id: customer._id },
        {
          $set: {
            totalDue: newDue,
            lastTransactionDate: now,
            updatedAt: now,
            transactions,
          },
        }
      );
    } else {
      const found = (localDb.customers || []).find((c) => c._id === customer!._id);
      if (found) {
        found.totalDue = newDue;
        found.lastTransactionDate = now;
        found.updatedAt = now;
        found.transactions = transactions;
        saveLocalDb();
      }
    }

    cache.invalidateCustomers(storeId);
    return (await CustomersRepo.findById(storeId, customer._id))!;
  },

  async delete(storeId: string, id: string): Promise<boolean> {
    const customer = await CustomersRepo.findById(storeId, id);
    if (!customer) return false;
    if (customer.totalDue > 0) {
      throw new Error(`Customer has an outstanding due of ৳${customer.totalDue}. Clear due before deleting.`);
    }

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('customers').deleteOne({
        ...buildIdQuery(id),
        ...buildStoreQuery(storeId),
      });
    } else {
      localDb.customers = (localDb.customers || []).filter((c) => c._id !== id);
      saveLocalDb();
    }

    cache.invalidateCustomers(storeId);
    return true;
  },
};

let lastAuditPurgeMs = 0;

export const AuditRepo = {
  async purgeOlderThanDays(days = 90): Promise<number> {
    lastAuditPurgeMs = Date.now();
    const cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const cutoffIso = cutoffDate.toISOString();
    let removedCount = 0;

    if (isUsingRemoteMongo && nativeDb) {
      try {
        const res = await nativeDb.collection<any>('audit_logs').deleteMany({
          timestamp: { $lt: cutoffIso },
        });
        removedCount = res.deletedCount || 0;
      } catch (err) {
        console.warn('[AuditRepo] Failed remote purge:', err);
      }
    } else {
      const initialLen = localDb.audit_logs.length;
      localDb.audit_logs = localDb.audit_logs.filter((log) => {
        const time = new Date(log.timestamp || (log as any).createdAt || 0).getTime();
        return time >= cutoffDate.getTime();
      });
      removedCount = initialLen - localDb.audit_logs.length;
      if (removedCount > 0) {
        saveLocalDb();
      }
    }

    if (removedCount > 0) {
      cache.invalidatePattern('audit:');
      console.log(`[AuditRepo] Auto-purged ${removedCount} audit logs older than ${days} days (cutoff: ${cutoffIso})`);
    }

    return removedCount;
  },

  async log(entry: Omit<AuditLogDoc, '_id' | 'timestamp'>): Promise<AuditLogDoc> {
    // Throttle opportunistic purge to once every 6 hours so normal writes don't trigger deleteMany
    if (Date.now() - lastAuditPurgeMs > 6 * 60 * 60 * 1000) {
      AuditRepo.purgeOlderThanDays(90).catch(() => {});
    }

    const timestamp = new Date().toISOString();
    const newDoc: AuditLogDoc = {
      ...entry,
      _id: `log_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      timestamp,
      adminId: entry.adminId || entry.userId || 'admin_console',
      targetStoreId: entry.targetStoreId || entry.storeId || 'platform',
      targetUserId: entry.targetUserId,
      previousValue: entry.previousValue !== undefined ? entry.previousValue : null,
      newValue: entry.newValue !== undefined ? entry.newValue : null,
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('audit_logs').insertOne(newDoc);
    } else {
      localDb.audit_logs.unshift(newDoc);
      saveLocalDb();
    }

    cache.del(`audit:${entry.storeId}:20`);
    cache.del(`audit:${entry.storeId}:30`);
    cache.del('admin:metrics');
    return newDoc;
  },

  async getRecent(storeId: string, limit = 30): Promise<AuditLogDoc[]> {
    const cutoffIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    return cache.getOrSet(`audit:${storeId}:${limit}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb
          .collection<any>('audit_logs')
          .find({ ...buildStoreQuery(storeId), timestamp: { $gte: cutoffIso } })
          .sort({ timestamp: -1 })
          .limit(limit)
          .toArray();
        return docs.map((d: any) => normalizeDoc<AuditLogDoc>(d));
      }
      return localDb.audit_logs
        .filter((l) => l.storeId === storeId && new Date(l.timestamp).getTime() >= Date.now() - 90 * 24 * 60 * 60 * 1000)
        .slice(0, limit);
    }, 15000);
  },

  async getAll(limit = 100): Promise<AuditLogDoc[]> {
    const cutoffIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    return cache.getOrSet(`audit:all:${limit}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb
          .collection<any>('audit_logs')
          .find({ timestamp: { $gte: cutoffIso } })
          .sort({ timestamp: -1 })
          .limit(limit)
          .toArray();
        return docs.map((d: any) => normalizeDoc<AuditLogDoc>(d));
      }
      return [...localDb.audit_logs]
        .filter((l) => new Date(l.timestamp).getTime() >= Date.now() - 90 * 24 * 60 * 60 * 1000)
        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        .slice(0, limit);
    }, 15000);
  },
};

export const PlansRepo = {
  async getAll(): Promise<PlanDoc[]> {
    return cache.getOrSet('admin:plans:all', async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb.collection<any>('plans').find({}).toArray();
        return docs.map((d: any) => normalizeDoc<PlanDoc>(d));
      }
      return (localDb.plans || []).map((p) => normalizeDoc<PlanDoc>(p));
    }, 180000);
  },

  async getById(id: string): Promise<PlanDoc | null> {
    const cachedAll = cache.get<PlanDoc[]>('admin:plans:all');
    if (cachedAll) {
      const found = cachedAll.find((p) => p._id === id || (p as any).id === id);
      if (found) return found;
    }
    return cache.getOrSet(`plan:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('plans').findOne(buildIdQuery(id));
        return normalizeDoc<PlanDoc>(doc);
      }
      const doc = (localDb.plans || []).find((p) => p._id === id || (p as any).id === id) || null;
      return normalizeDoc<PlanDoc>(doc);
    }, 180000);
  },

  async create(plan: Omit<PlanDoc, '_id'>): Promise<PlanDoc> {
    const newDoc: PlanDoc = {
      ...plan,
      _id: `plan_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('plans').insertOne(newDoc);
    } else {
      if (!localDb.plans) localDb.plans = [];
      localDb.plans.push(newDoc);
      saveLocalDb();
    }
    cache.invalidatePlans();
    return normalizeDoc<PlanDoc>(newDoc);
  },

  async update(id: string, updates: Partial<PlanDoc>): Promise<PlanDoc | null> {
    const updatedAt = new Date().toISOString();
    const { _id: _, ...safeUpdates } = updates as any;

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('plans').updateOne(buildIdQuery(id), { $set: { ...safeUpdates, updatedAt } });
      cache.invalidatePlans();
      return PlansRepo.getById(id);
    }

    const idx = (localDb.plans || []).findIndex((p) => p._id === id || (p as any).id === id);
    if (idx !== -1) {
      localDb.plans[idx] = { ...localDb.plans[idx], ...safeUpdates, updatedAt };
      saveLocalDb();
      cache.invalidatePlans();
      return normalizeDoc<PlanDoc>(localDb.plans[idx]);
    }
    return null;
  },

  async delete(id: string): Promise<boolean> {
    cache.invalidatePlans();
    if (isUsingRemoteMongo && nativeDb) {
      const res = await nativeDb.collection<any>('plans').deleteOne(buildIdQuery(id));
      return (res.deletedCount || 0) > 0;
    }

    const lenBefore = (localDb.plans || []).length;
    localDb.plans = (localDb.plans || []).filter((p) => !(p._id === id || (p as any).id === id));
    saveLocalDb();
    return (localDb.plans || []).length < lenBefore;
  },
};

export const PaymentsRepo = {
  async getAll(filters?: { status?: string; method?: string; storeId?: string }): Promise<PaymentDoc[]> {
    const cacheKey = `admin:payments:${filters?.status || 'all'}:${filters?.method || 'all'}:${filters?.storeId || 'all'}`;
    return cache.getOrSet(cacheKey, async () => {
      let list: PaymentDoc[] = [];
      if (isUsingRemoteMongo && nativeDb) {
        const query: any = {};
        if (filters?.status && filters.status !== 'all') query.status = filters.status;
        if (filters?.method && filters.method !== 'all') query.method = filters.method;
        if (filters?.storeId) query.storeId = filters.storeId;
        const docs = await nativeDb.collection<any>('payments').find(query).sort({ submittedAt: -1 }).toArray();
        list = docs.map((d: any) => normalizeDoc<PaymentDoc>(d));
      } else {
        list = (localDb.payments || []).filter((p) => {
          if (filters?.status && filters.status !== 'all' && p.status !== filters.status) return false;
          if (filters?.method && filters.method !== 'all' && p.method.toLowerCase() !== filters.method.toLowerCase()) return false;
          if (filters?.storeId && p.storeId !== filters.storeId) return false;
          return true;
        });
        list = [...list].sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
      }
      return list;
    }, 45000);
  },

  async getById(id: string): Promise<PaymentDoc | null> {
    return cache.getOrSet(`payment:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('payments').findOne(buildIdQuery(id));
        return normalizeDoc<PaymentDoc>(doc);
      }
      const doc = (localDb.payments || []).find((p) => p._id === id || (p as any).id === id) || null;
      return normalizeDoc<PaymentDoc>(doc);
    }, 60000);
  },

  async getMetricsSummary(): Promise<{
    pendingList: PaymentDoc[];
    pendingCount: number;
    totalRevenue: number;
    approvedRecords: Array<{ amount: number; approvedAt?: string; submittedAt: string }>;
  }> {
    return cache.getOrSet('admin:payments:metrics_summary', async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const [pendingDocs, approvedDocs] = await Promise.all([
          nativeDb
            .collection<any>('payments')
            .find(
              { status: 'pending' },
              { projection: { _id: 1, storeId: 1, storeName: 1, amount: 1, method: 1, status: 1, submittedAt: 1, transactionId: 1 } }
            )
            .sort({ submittedAt: -1 })
            .toArray(),
          nativeDb
            .collection<any>('payments')
            .find(
              { status: 'approved' },
              { projection: { amount: 1, approvedAt: 1, submittedAt: 1, _id: 0 } }
            )
            .toArray(),
        ]);
        const pendingList = pendingDocs.map((d: any) => normalizeDoc<PaymentDoc>(d));
        const totalRevenue = approvedDocs.reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);
        return {
          pendingList: pendingList.slice(0, 5),
          pendingCount: pendingList.length,
          totalRevenue,
          approvedRecords: approvedDocs,
        };
      }

      const all = localDb.payments || [];
      const pendingList = [...all]
        .filter((p) => p.status === 'pending')
        .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())
        .map((p) => normalizeDoc<PaymentDoc>(p));
      const approvedRecords = all
        .filter((p) => p.status === 'approved')
        .map((p) => ({ amount: Number(p.amount) || 0, approvedAt: p.approvedAt, submittedAt: p.submittedAt }));
      const totalRevenue = approvedRecords.reduce((sum, p) => sum + p.amount, 0);
      return {
        pendingList: pendingList.slice(0, 5),
        pendingCount: pendingList.length,
        totalRevenue,
        approvedRecords,
      };
    }, 45000);
  },

  async create(payment: Omit<PaymentDoc, '_id'>): Promise<PaymentDoc> {
    const newDoc: PaymentDoc = {
      ...payment,
      _id: `pay_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      submittedAt: payment.submittedAt || new Date().toISOString(),
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('payments').insertOne(newDoc);
    } else {
      if (!localDb.payments) localDb.payments = [];
      localDb.payments.unshift(newDoc);
      saveLocalDb();
    }
    cache.invalidatePayments();
    return normalizeDoc<PaymentDoc>(newDoc);
  },

  async approve(
    id: string,
    adminUser?: { id: string; name: string },
    options?: { skipStoreActivation?: boolean }
  ): Promise<{ payment: PaymentDoc | null; store: StoreDoc | null }> {
    const payment = await PaymentsRepo.getById(id);
    if (!payment) return { payment: null, store: null };

    if (payment.status === 'approved') {
      const existingStore = payment.storeId ? await StoreRepo.getStore(payment.storeId) : null;
      return { payment, store: existingStore };
    }

    const reviewedAt = new Date().toISOString();
    const approvedAt = reviewedAt;
    const reviewedBy = adminUser?.name || 'Super Admin';
    const approvedBy = reviewedBy;
    let updatedPayment: PaymentDoc | null = null;

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('payments').updateOne(
        buildIdQuery(id),
        { $set: { status: 'approved', reviewedAt, reviewedBy, approvedAt, approvedBy } }
      );
      updatedPayment = await PaymentsRepo.getById(id);
    } else {
      const idx = (localDb.payments || []).findIndex((p) => p._id === id || (p as any).id === id);
      if (idx !== -1) {
        localDb.payments[idx] = {
          ...localDb.payments[idx],
          status: 'approved',
          reviewedAt,
          reviewedBy,
          approvedAt,
          approvedBy,
        };
        saveLocalDb();
        updatedPayment = normalizeDoc<PaymentDoc>(localDb.payments[idx]);
      }
    }

    let updatedStore: StoreDoc | null = null;
    if (payment.storeId && !options?.skipStoreActivation) {
      const durationMonths = Number(payment.durationMonths) || (payment.billingCycle === 'yearly' ? 12 : 1);
      updatedStore = await StoreRepo.approvePayment(
        payment.storeId,
        payment.transactionId,
        durationMonths,
        payment.transactionReference || payment.transactionId
      );
    }

    await AuditRepo.log({
      storeId: payment.storeId || 'platform',
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: reviewedBy,
      action: 'PAYMENT_APPROVED',
      targetStoreId: payment.storeId,
      details: `Approved payment ${payment.transactionId} for ${payment.storeName || payment.storeId}`,
    });

    cache.invalidatePayments();
    return { payment: updatedPayment, store: updatedStore };
  },

  async reject(id: string, reason?: string, adminUser?: { id: string; name: string }): Promise<PaymentDoc | null> {
    const payment = await PaymentsRepo.getById(id);
    if (!payment) return null;

    const reviewedAt = new Date().toISOString();
    const reviewedBy = adminUser?.name || 'Super Admin';
    const notes = reason || 'Payment was rejected by administrator.';
    let updatedPayment: PaymentDoc | null = null;

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('payments').updateOne(
        buildIdQuery(id),
        { $set: { status: 'rejected', reviewedAt, reviewedBy, notes } }
      );
      updatedPayment = await PaymentsRepo.getById(id);
    } else {
      const idx = (localDb.payments || []).findIndex((p) => p._id === id || (p as any).id === id);
      if (idx !== -1) {
        localDb.payments[idx] = {
          ...localDb.payments[idx],
          status: 'rejected',
          reviewedAt,
          reviewedBy,
          notes,
        };
        saveLocalDb();
        updatedPayment = normalizeDoc<PaymentDoc>(localDb.payments[idx]);
      }
    }

    if (payment.storeId) {
      const store = await StoreRepo.getStore(payment.storeId);
      if (store?.subscription) {
        await StoreRepo.updateStore(payment.storeId, {
          subscription: { ...store.subscription, paymentStatus: 'rejected' },
        });
      }
      emitPaymentRejected(payment.storeId, id, notes);
    }

    await AuditRepo.log({
      storeId: payment.storeId || 'platform',
      adminId: adminUser?.id || 'admin_console',
      userId: adminUser?.id || 'admin_console',
      userName: reviewedBy,
      action: 'PAYMENT_REJECTED',
      targetStoreId: payment.storeId,
      details: `Rejected payment ${payment.transactionId} for ${payment.storeName || payment.storeId}: ${notes}`,
    });

    cache.invalidatePayments();
    return updatedPayment;
  },
};

export const SupportRepo = {
  async getAll(filters?: { status?: string; priority?: string; storeId?: string }): Promise<SupportTicketDoc[]> {
    const cacheKey = `admin:support:${filters?.status || 'all'}:${filters?.priority || 'all'}:${filters?.storeId || 'all'}`;
    return cache.getOrSet(cacheKey, async () => {
      let list: SupportTicketDoc[] = [];
      if (isUsingRemoteMongo && nativeDb) {
        const query: any = {};
        if (filters?.status && filters.status !== 'all') query.status = filters.status;
        if (filters?.priority && filters.priority !== 'all') query.priority = filters.priority;
        if (filters?.storeId) query.storeId = filters.storeId;
        const docs = await nativeDb.collection<any>('support_tickets').find(query).sort({ updatedAt: -1 }).toArray();
        list = docs.map((d: any) => normalizeDoc<SupportTicketDoc>(d));
      } else {
        list = (localDb.support_tickets || []).filter((t) => {
          if (filters?.status && filters.status !== 'all' && t.status !== filters.status) return false;
          if (filters?.priority && filters.priority !== 'all' && t.priority !== filters.priority) return false;
          if (filters?.storeId && t.storeId !== filters.storeId) return false;
          return true;
        });
        list = [...list].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      }
      return list;
    }, 30000);
  },

  async getById(id: string): Promise<SupportTicketDoc | null> {
    return cache.getOrSet(`support:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('support_tickets').findOne(buildIdQuery(id));
        return normalizeDoc<SupportTicketDoc>(doc);
      }
      const doc = (localDb.support_tickets || []).find((t) => t._id === id || (t as any).id === id) || null;
      return normalizeDoc<SupportTicketDoc>(doc);
    }, 30000);
  },

  async countOpenTickets(): Promise<number> {
    return cache.getOrSet('admin:support:open_count', async () => {
      if (isUsingRemoteMongo && nativeDb) {
        return nativeDb.collection<any>('support_tickets').countDocuments({ status: { $in: ['open', 'in_progress'] } });
      }
      return (localDb.support_tickets || []).filter((t) => t.status === 'open' || t.status === 'in_progress').length;
    }, 30000);
  },

  async create(ticket: Omit<SupportTicketDoc, '_id' | 'createdAt' | 'updatedAt' | 'messages'>, initialMessage?: string): Promise<SupportTicketDoc> {
    const now = new Date().toISOString();
    const newDoc: SupportTicketDoc = {
      ...ticket,
      _id: `ticket_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      createdAt: now,
      updatedAt: now,
      messages: initialMessage
        ? [
            {
              id: `msg_${Date.now()}`,
              sender: ticket.ownerName,
              senderRole: 'Owner',
              text: initialMessage,
              timestamp: now,
            },
          ]
        : [],
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('support_tickets').insertOne(newDoc);
    } else {
      if (!localDb.support_tickets) localDb.support_tickets = [];
      localDb.support_tickets.unshift(newDoc);
      saveLocalDb();
    }
    cache.invalidateSupport();
    return normalizeDoc<SupportTicketDoc>(newDoc);
  },

  async addReply(ticketId: string, reply: { sender: string; senderRole: string; text: string }): Promise<SupportTicketDoc | null> {
    const ticket = await SupportRepo.getById(ticketId);
    if (!ticket) return null;

    const newMessage: SupportMessage = {
      id: `msg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      sender: reply.sender,
      senderRole: reply.senderRole,
      text: reply.text,
      timestamp: new Date().toISOString(),
    };

    const updatedAt = new Date().toISOString();
    const updatedMessages = [...(ticket.messages || []), newMessage];

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('support_tickets').updateOne(
        buildIdQuery(ticketId),
        { $set: { messages: updatedMessages, updatedAt } }
      );
    } else {
      const idx = (localDb.support_tickets || []).findIndex((t) => t._id === ticketId || (t as any).id === ticketId);
      if (idx !== -1) {
        localDb.support_tickets[idx] = {
          ...localDb.support_tickets[idx],
          messages: updatedMessages,
          updatedAt,
        };
        saveLocalDb();
      }
    }
    cache.invalidateSupport();
    return SupportRepo.getById(ticketId);
  },

  async updateStatus(ticketId: string, status: 'open' | 'in_progress' | 'resolved'): Promise<SupportTicketDoc | null> {
    const updatedAt = new Date().toISOString();
    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('support_tickets').updateOne(buildIdQuery(ticketId), { $set: { status, updatedAt } });
    } else {
      const idx = (localDb.support_tickets || []).findIndex((t) => t._id === ticketId || (t as any).id === ticketId);
      if (idx !== -1) {
        localDb.support_tickets[idx] = { ...localDb.support_tickets[idx], status, updatedAt };
        saveLocalDb();
      }
    }
    cache.invalidateSupport();
    return SupportRepo.getById(ticketId);
  },

  async updatePriority(ticketId: string, priority: 'high' | 'medium' | 'low'): Promise<SupportTicketDoc | null> {
    const updatedAt = new Date().toISOString();
    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('support_tickets').updateOne(buildIdQuery(ticketId), { $set: { priority, updatedAt } });
    } else {
      const idx = (localDb.support_tickets || []).findIndex((t) => t._id === ticketId || (t as any).id === ticketId);
      if (idx !== -1) {
        localDb.support_tickets[idx] = { ...localDb.support_tickets[idx], priority, updatedAt };
        saveLocalDb();
      }
    }
    cache.invalidateSupport();
    return SupportRepo.getById(ticketId);
  },

  async delete(ticketId: string): Promise<boolean> {
    cache.invalidateSupport();
    if (isUsingRemoteMongo && nativeDb) {
      const res = await nativeDb.collection<any>('support_tickets').deleteOne(buildIdQuery(ticketId));
      return (res.deletedCount || 0) > 0;
    }

    const lenBefore = (localDb.support_tickets || []).length;
    localDb.support_tickets = (localDb.support_tickets || []).filter((t) => !(t._id === ticketId || (t as any).id === ticketId));
    saveLocalDb();
    return (localDb.support_tickets || []).length < lenBefore;
  },
};

export const AccountRequestsRepo = {
  async getAll(filters?: { status?: string; plan?: string }): Promise<AccountRequestDoc[]> {
    const cacheKey = `admin:account_requests:${filters?.status || 'all'}:${filters?.plan || 'all'}`;
    return cache.getOrSet(cacheKey, async () => {
      let list: AccountRequestDoc[] = [];
      if (isUsingRemoteMongo && nativeDb) {
        const query: any = {};
        if (filters?.status && filters.status !== 'all') query.status = filters.status;
        if (filters?.plan && filters.plan !== 'all') query.preferredPlan = filters.plan;
        const docs = await nativeDb.collection<any>('account_requests').find(query).sort({ createdAt: -1 }).toArray();
        list = docs.map((d: any) => normalizeDoc<AccountRequestDoc>(d));
      } else {
        list = (localDb.account_requests || []).filter((r) => {
          if (filters?.status && filters.status !== 'all' && r.status !== filters.status) return false;
          if (filters?.plan && filters.plan !== 'all' && r.preferredPlan !== filters.plan) return false;
          return true;
        });
        list = [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }
      return list;
    }, 30000);
  },

  async getById(id: string): Promise<AccountRequestDoc | null> {
    return cache.getOrSet(`account_request:${id}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('account_requests').findOne(buildIdQuery(id));
        return normalizeDoc<AccountRequestDoc>(doc);
      }
      const doc = (localDb.account_requests || []).find((r) => r._id === id || (r as any).id === id) || null;
      return normalizeDoc<AccountRequestDoc>(doc);
    }, 30000);
  },

  async getPendingSummary(limit = 5): Promise<{ count: number; items: AccountRequestDoc[] }> {
    return cache.getOrSet(`admin:account_requests:pending_summary:${limit}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const col = nativeDb.collection<any>('account_requests');
        const [count, docs] = await Promise.all([
          col.countDocuments({ status: 'pending' }),
          col.find({ status: 'pending' }).sort({ createdAt: -1 }).limit(limit).toArray(),
        ]);
        return {
          count,
          items: docs.map((d: any) => normalizeDoc<AccountRequestDoc>(d)),
        };
      }
      const pending = [...(localDb.account_requests || [])]
        .filter((r) => r.status === 'pending')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((r) => normalizeDoc<AccountRequestDoc>(r));
      return {
        count: pending.length,
        items: pending.slice(0, limit),
      };
    }, 30000);
  },

  async findPendingByPhone(phone: string): Promise<AccountRequestDoc | null> {
    const cleanPhone = (phone || '').trim();
    if (!cleanPhone) return null;
    if (isUsingRemoteMongo && nativeDb) {
      const doc = await nativeDb
        .collection<any>('account_requests')
        .findOne({ ownerPhone: cleanPhone, status: 'pending' }, { sort: { createdAt: -1 } });
      return normalizeDoc<AccountRequestDoc>(doc);
    }
    const matches = (localDb.account_requests || [])
      .filter((r) => r.ownerPhone === cleanPhone && r.status === 'pending')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return matches.length > 0 ? normalizeDoc<AccountRequestDoc>(matches[0]) : null;
  },

  async create(
    payload: Omit<AccountRequestDoc, '_id' | 'status' | 'createdAt' | 'updatedAt'>
  ): Promise<AccountRequestDoc> {
    const now = new Date().toISOString();
    const newDoc: AccountRequestDoc = {
      ...payload,
      _id: `req_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('account_requests').insertOne(newDoc);
    } else {
      if (!localDb.account_requests) localDb.account_requests = [];
      localDb.account_requests.unshift(newDoc);
      saveLocalDb();
    }
    cache.invalidateAccountRequests();
    return normalizeDoc<AccountRequestDoc>(newDoc);
  },

  async update(
    requestId: string,
    updates: Partial<AccountRequestDoc>
  ): Promise<AccountRequestDoc | null> {
    const updatedAt = new Date().toISOString();
    const { _id: _, ...safeUpdates } = updates as any;

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('account_requests').updateOne(
        buildIdQuery(requestId),
        { $set: { ...safeUpdates, updatedAt } }
      );
    } else {
      const idx = (localDb.account_requests || []).findIndex(
        (r) => r._id === requestId || (r as any).id === requestId
      );
      if (idx === -1) return null;
      localDb.account_requests[idx] = {
        ...localDb.account_requests[idx],
        ...safeUpdates,
        updatedAt,
      };
      saveLocalDb();
    }

    cache.invalidateAccountRequests();
    return AccountRequestsRepo.getById(requestId);
  },

  async delete(requestId: string): Promise<boolean> {
    cache.invalidateAccountRequests();
    if (isUsingRemoteMongo && nativeDb) {
      const res = await nativeDb.collection<any>('account_requests').deleteOne(buildIdQuery(requestId));
      return (res.deletedCount || 0) > 0;
    }

    const lenBefore = (localDb.account_requests || []).length;
    localDb.account_requests = (localDb.account_requests || []).filter(
      (r) => !(r._id === requestId || (r as any).id === requestId)
    );
    saveLocalDb();
    return (localDb.account_requests || []).length < lenBefore;
  },
};

export const PlatformSettingsRepo = {
  async getSettings(): Promise<PlatformSettingsDoc> {
    return cache.getOrSet('admin:settings', async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const doc = await nativeDb.collection<any>('settings').findOne({ _id: 'platform_settings_default' });
        if (doc) return normalizeDoc<PlatformSettingsDoc>(doc);
      }
      return localDb.settings;
    }, 300000);
  },

  async updateSettings(updates: Partial<PlatformSettingsDoc>): Promise<PlatformSettingsDoc> {
    const updatedAt = new Date().toISOString();
    const current = await PlatformSettingsRepo.getSettings();
    const merged = { ...current, ...updates, updatedAt };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('settings').updateOne(
        { _id: 'platform_settings_default' },
        { $set: merged },
        { upsert: true }
      );
    } else {
      localDb.settings = merged;
      saveLocalDb();
    }
    cache.invalidateSettings();
    return merged;
  },

  async updateAdminProfile(adminId: string, updates: { name?: string; email?: string; password?: string }): Promise<UserDoc | null> {
    const user = await UsersRepo.findById(adminId);
    if (!user) return null;

    const userUpdates: Partial<UserDoc> = {};
    if (updates.name) userUpdates.name = updates.name.trim();
    if (updates.email) userUpdates.email = updates.email.trim();
    if (updates.password) {
      const salt = await bcrypt.genSalt(10);
      userUpdates.passwordHash = await bcrypt.hash(updates.password, salt);
    }

    const updatedUser = await UsersRepo.update(user.storeId, adminId, userUpdates);
    if (updates.name || updates.email) {
      await PlatformSettingsRepo.updateSettings({
        name: updates.name || user.name,
        email: updates.email || user.email,
      });
    }
    cache.invalidateUsers(user.storeId);
    cache.del(`user:${adminId}`);
    return updatedUser;
  },
};

export const NoticesRepo = {
  async create(input: {
    targetStoreId: string;
    targetStoreIds?: string[];
    targetSegment?: string;
    targetStoreName: string;
    title: string;
    message: string;
    priority?: 'info' | 'warning' | 'urgent';
    senderId: string;
    senderName: string;
  }): Promise<AdminNoticeDoc> {
    const newDoc: AdminNoticeDoc = {
      _id: `ntc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      targetStoreId: input.targetStoreId,
      ...(Array.isArray(input.targetStoreIds) && input.targetStoreIds.length > 0
        ? { targetStoreIds: input.targetStoreIds }
        : {}),
      ...(input.targetSegment ? { targetSegment: input.targetSegment } : {}),
      targetStoreName: input.targetStoreName,
      title: input.title,
      message: input.message,
      priority: input.priority || 'info',
      senderId: input.senderId,
      senderName: input.senderName,
      createdAt: new Date().toISOString(),
    };

    if (isUsingRemoteMongo && nativeDb) {
      await nativeDb.collection<any>('admin_notices').insertOne(newDoc);
    } else {
      if (!localDb.admin_notices) localDb.admin_notices = [];
      localDb.admin_notices.unshift(newDoc);
      saveLocalDb();
    }

    cache.invalidateNotices();
    return normalizeDoc<AdminNoticeDoc>(newDoc);
  },

  async getAll(targetStoreId?: string): Promise<AdminNoticeDoc[]> {
    const cacheKey = targetStoreId ? `notices:admin:${targetStoreId}` : 'admin:notices:all';
    return cache.getOrSet(cacheKey, async () => {
      let list: AdminNoticeDoc[] = [];
      if (isUsingRemoteMongo && nativeDb) {
        const query: any = {};
        if (targetStoreId && targetStoreId !== 'all') {
          query.$or = [
            { targetStoreId: { $in: [targetStoreId, 'all'] } },
            { targetStoreIds: targetStoreId },
          ];
        }
        const docs = await nativeDb
          .collection<any>('admin_notices')
          .find(query)
          .sort({ createdAt: -1 })
          .limit(100)
          .toArray();
        list = docs.map((d: any) => normalizeDoc<AdminNoticeDoc>(d));
      } else {
        list = (localDb.admin_notices || []).filter((n) => {
          if (targetStoreId && targetStoreId !== 'all') {
            return (
              n.targetStoreId === targetStoreId ||
              n.targetStoreId === 'all' ||
              (Array.isArray(n.targetStoreIds) && n.targetStoreIds.includes(targetStoreId))
            );
          }
          return true;
        });
        list = [...list]
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 100);
      }
      return list;
    }, 30000);
  },

  async getForStore(storeId: string): Promise<AdminNoticeDoc[]> {
    return cache.getOrSet(`notices:store:${storeId}`, async () => {
      let docs: AdminNoticeDoc[] = [];
      if (isUsingRemoteMongo && nativeDb) {
        const raw = await nativeDb
          .collection<any>('admin_notices')
          .find({
            $or: [
              { targetStoreId: { $in: [storeId, 'all'] } },
              { targetStoreIds: storeId },
            ],
          })
          .sort({ createdAt: -1 })
          .limit(40)
          .toArray();
        docs = raw.map((d: any) => normalizeDoc<AdminNoticeDoc>(d));
      } else {
        docs = [...(localDb.admin_notices || [])]
          .filter(
            (n) =>
              n.targetStoreId === storeId ||
              n.targetStoreId === 'all' ||
              (Array.isArray(n.targetStoreIds) && n.targetStoreIds.includes(storeId))
          )
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 40);
      }

      return docs.map((d) => {
        const readAt = d.readByStores?.[storeId] || null;
        const { readByStores: _omit, targetStoreIds: _omitIds, ...safeDoc } = d;
        return {
          ...safeDoc,
          isRead: Boolean(readAt),
          readAt,
        };
      });
    }, 30000);
  },

  async markAsRead(noticeId: string, storeId: string): Promise<AdminNoticeDoc | null> {
    const readAt = new Date().toISOString();
    if (isUsingRemoteMongo && nativeDb) {
      const existing = await nativeDb.collection<any>('admin_notices').findOne({
        $and: [
          { $or: [{ _id: noticeId }, { id: noticeId }] },
          {
            $or: [
              { targetStoreId: { $in: [storeId, 'all'] } },
              { targetStoreIds: storeId },
            ],
          },
        ],
      });
      if (!existing) return null;
      const finalReadAt = existing.readByStores?.[storeId] || readAt;
      await nativeDb.collection<any>('admin_notices').updateOne(
        { _id: existing._id },
        { $set: { [`readByStores.${storeId}`]: finalReadAt } }
      );
      cache.invalidateNotices();
      const normalized = normalizeDoc<AdminNoticeDoc>(existing);
      const { readByStores: _omit, targetStoreIds: _omitIds, ...safeDoc } = normalized;
      return {
        ...safeDoc,
        isRead: true,
        readAt: finalReadAt,
      };
    }

    const idx = (localDb.admin_notices || []).findIndex(
      (n) =>
        (n._id === noticeId || n.id === noticeId) &&
        (n.targetStoreId === storeId ||
          n.targetStoreId === 'all' ||
          (Array.isArray(n.targetStoreIds) && n.targetStoreIds.includes(storeId)))
    );
    if (idx === -1) return null;
    const notice = localDb.admin_notices[idx];
    if (!notice.readByStores) notice.readByStores = {};
    if (!notice.readByStores[storeId]) {
      notice.readByStores[storeId] = readAt;
      saveLocalDb();
    }
    cache.invalidateNotices();
    const finalReadAt = notice.readByStores[storeId];
    const { readByStores: _omit, targetStoreIds: _omitIds, ...safeDoc } = normalizeDoc<AdminNoticeDoc>(notice);
    return {
      ...safeDoc,
      isRead: true,
      readAt: finalReadAt,
    };
  },

  async markAllAsRead(storeId: string): Promise<number> {
    const readAt = new Date().toISOString();
    let updatedCount = 0;

    if (isUsingRemoteMongo && nativeDb) {
      const docs = await nativeDb
        .collection<any>('admin_notices')
        .find({
          $or: [
            { targetStoreId: { $in: [storeId, 'all'] } },
            { targetStoreIds: storeId },
          ],
        })
        .toArray();
      const unreadIds = docs
        .filter((d: any) => !d.readByStores?.[storeId])
        .map((d: any) => d._id);
      if (unreadIds.length > 0) {
        const res = await nativeDb.collection<any>('admin_notices').updateMany(
          { _id: { $in: unreadIds } },
          { $set: { [`readByStores.${storeId}`]: readAt } }
        );
        updatedCount = res.modifiedCount || unreadIds.length;
      }
      cache.invalidateNotices();
      return updatedCount;
    }

    let changed = false;
    (localDb.admin_notices || []).forEach((n) => {
      if (
        n.targetStoreId === storeId ||
        n.targetStoreId === 'all' ||
        (Array.isArray(n.targetStoreIds) && n.targetStoreIds.includes(storeId))
      ) {
        if (!n.readByStores) n.readByStores = {};
        if (!n.readByStores[storeId]) {
          n.readByStores[storeId] = readAt;
          updatedCount += 1;
          changed = true;
        }
      }
    });
    if (changed) saveLocalDb();
    cache.invalidateNotices();
    return updatedCount;
  },
};

const MAX_LOCAL_LANDING_VISITORS = 5000;

export const LandingVisitorsRepo = {
  async getAll(limit = 1000): Promise<LandingVisitorDoc[]> {
    const safeLimit = Math.min(Math.max(Number(limit) || 1000, 1), 5000);
    return cache.getOrSet(`admin:landing_visitors:${safeLimit}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const docs = await nativeDb
          .collection<any>('landing_visitors')
          .find({})
          .sort({ lastActiveAt: -1 })
          .limit(safeLimit)
          .toArray();
        return docs.map((d: any) => normalizeDoc<LandingVisitorDoc>(d));
      }
      const list = [...(localDb.landing_visitors || [])]
        .sort((a, b) => new Date(b.lastActiveAt || b.firstSeenAt).getTime() - new Date(a.lastActiveAt || a.firstSeenAt).getTime())
        .slice(0, safeLimit);
      return list.map((d) => normalizeDoc<LandingVisitorDoc>(d));
    }, 20000);
  },

  async getMetricsSummary(todayDateKey: string): Promise<{
    visitorsTodayCount: number;
    totalVisitorsCount: number;
    convertedVisitorsCount: number;
  }> {
    return cache.getOrSet(`admin:landing_visitors:summary:${todayDateKey}`, async () => {
      if (isUsingRemoteMongo && nativeDb) {
        const col = nativeDb.collection<any>('landing_visitors');
        const [totalVisitorsCount, convertedVisitorsCount, recentForToday] = await Promise.all([
          col.countDocuments({}),
          col.countDocuments({ convertedRequestId: { $exists: true, $nin: [null, ''] } }),
          col
            .find(
              { lastActiveAt: { $gte: new Date(Date.now() - 48 * 3600000).toISOString() } },
              { projection: { lastActiveAt: 1, firstSeenAt: 1, _id: 0 } }
            )
            .toArray(),
        ]);
        const visitorsTodayCount = recentForToday.filter((v: any) => {
          try {
            const dKey = new Intl.DateTimeFormat('en-CA', {
              timeZone: 'Asia/Dhaka',
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(new Date(v.lastActiveAt || v.firstSeenAt));
            return dKey === todayDateKey;
          } catch {
            return false;
          }
        }).length;
        return { visitorsTodayCount, totalVisitorsCount, convertedVisitorsCount };
      }

      const list = localDb.landing_visitors || [];
      const visitorsTodayCount = list.filter((v) => {
        try {
          const dKey = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Dhaka',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date(v.lastActiveAt || v.firstSeenAt));
          return dKey === todayDateKey;
        } catch {
          return false;
        }
      }).length;
      return {
        visitorsTodayCount,
        totalVisitorsCount: list.length,
        convertedVisitorsCount: list.filter((v) => Boolean(v.convertedRequestId)).length,
      };
    }, 20000);
  },

  async upsertSession(input: {
    visitorId: string;
    sessionId: string;
    landingPath: string;
    referrer: string;
    referrerHost: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmContent?: string;
    deviceType: 'mobile' | 'tablet' | 'desktop';
    os: string;
    browser: string;
    userAgent: string;
    screenResolution?: string;
    language?: string;
    timezone?: string;
    ipAddress: string;
    country?: string;
    city?: string;
    scrollPercent?: number;
    durationSeconds?: number;
    selectedPlanInterest?: 'free' | 'standard';
    actionType?: string;
    actionLabel?: string;
  }): Promise<{ doc: LandingVisitorDoc; isNewSession: boolean }> {
    const now = new Date().toISOString();
    const scrollVal = Math.min(100, Math.max(0, Math.round(Number(input.scrollPercent) || 0)));
    const durationVal = Math.min(86400, Math.max(0, Math.round(Number(input.durationSeconds) || 0)));
    const actionType = input.actionType || 'page_view';

    const buildNextActions = (existingActions: LandingVisitorAction[] = []): LandingVisitorAction[] => {
      const next = [...existingActions];
      const last = next[next.length - 1];
      const isPassiveRepeat =
        (actionType === 'page_view' || actionType === 'engagement' || actionType === 'page_exit') &&
        last &&
        last.type === actionType;
      if (!isPassiveRepeat) {
        next.push({
          type: actionType,
          ...(input.actionLabel ? { label: input.actionLabel } : {}),
          timestamp: now,
        });
      } else if (last) {
        last.timestamp = now;
      }
      return next.slice(-20);
    };

    const safeSessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
    const safeVisitorId = typeof input.visitorId === 'string' ? input.visitorId.trim() : safeSessionId;
    if (!safeSessionId) {
      throw new Error('Valid sessionId required.');
    }

    if (isUsingRemoteMongo && nativeDb) {
      const col = nativeDb.collection<any>('landing_visitors');
      const existing = await col.findOne(
        { sessionId: safeSessionId },
        { projection: { _id: 1, actions: 1, maxScrollPercent: 1, durationSeconds: 1, country: 1, city: 1 } }
      );
      if (existing) {
        const nextActions = buildNextActions(existing.actions || []);
        const updates: Record<string, any> = {
          lastActiveAt: now,
          maxScrollPercent: Math.max(Number(existing.maxScrollPercent) || 0, scrollVal),
          durationSeconds: Math.max(Number(existing.durationSeconds) || 0, durationVal),
          actions: nextActions,
        };
        if (input.selectedPlanInterest) updates.selectedPlanInterest = input.selectedPlanInterest;
        if (actionType === 'clicked_whatsapp') updates.clickedWhatsapp = true;
        if (actionType === 'clicked_call') updates.clickedCall = true;
        if (actionType === 'clicked_login') updates.clickedLogin = true;
        if (!existing.country && input.country) updates.country = input.country;
        if (!existing.city && input.city) updates.city = input.city;

        const fresh = await col.findOneAndUpdate(
          { _id: existing._id },
          { $set: updates },
          { returnDocument: 'after' }
        );
        cache.invalidateLandingVisitors();
        return { doc: normalizeDoc<LandingVisitorDoc>(fresh), isNewSession: false };
      }

      const priorCount = await col.countDocuments({ visitorId: safeVisitorId });
      const newDoc: LandingVisitorDoc = {
        _id: `vis_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        visitorId: safeVisitorId,
        sessionId: safeSessionId,
        visitCount: priorCount + 1,
        isReturning: priorCount > 0,
        landingPath: input.landingPath,
        referrer: input.referrer,
        referrerHost: input.referrerHost,
        ...(input.utmSource ? { utmSource: input.utmSource } : {}),
        ...(input.utmMedium ? { utmMedium: input.utmMedium } : {}),
        ...(input.utmCampaign ? { utmCampaign: input.utmCampaign } : {}),
        ...(input.utmContent ? { utmContent: input.utmContent } : {}),
        deviceType: input.deviceType,
        os: input.os,
        browser: input.browser,
        userAgent: input.userAgent,
        ...(input.screenResolution ? { screenResolution: input.screenResolution } : {}),
        ...(input.language ? { language: input.language } : {}),
        ...(input.timezone ? { timezone: input.timezone } : {}),
        ipAddress: input.ipAddress,
        ...(input.country ? { country: input.country } : {}),
        ...(input.city ? { city: input.city } : {}),
        maxScrollPercent: scrollVal,
        durationSeconds: durationVal,
        ...(input.selectedPlanInterest ? { selectedPlanInterest: input.selectedPlanInterest } : {}),
        clickedWhatsapp: actionType === 'clicked_whatsapp',
        clickedCall: actionType === 'clicked_call',
        clickedLogin: actionType === 'clicked_login',
        actions: buildNextActions([]),
        firstSeenAt: now,
        lastActiveAt: now,
      };
      await col.insertOne(newDoc);
      cache.invalidateLandingVisitors();
      return { doc: normalizeDoc<LandingVisitorDoc>(newDoc), isNewSession: true };
    }

    if (!localDb.landing_visitors) localDb.landing_visitors = [];
    const existingIdx = localDb.landing_visitors.findIndex((v) => v.sessionId === safeSessionId);
    if (existingIdx !== -1) {
      const existing = localDb.landing_visitors[existingIdx];
      localDb.landing_visitors[existingIdx] = {
        ...existing,
        lastActiveAt: now,
        maxScrollPercent: Math.max(Number(existing.maxScrollPercent) || 0, scrollVal),
        durationSeconds: Math.max(Number(existing.durationSeconds) || 0, durationVal),
        selectedPlanInterest: input.selectedPlanInterest || existing.selectedPlanInterest,
        clickedWhatsapp: existing.clickedWhatsapp || actionType === 'clicked_whatsapp',
        clickedCall: existing.clickedCall || actionType === 'clicked_call',
        clickedLogin: existing.clickedLogin || actionType === 'clicked_login',
        country: existing.country || input.country,
        city: existing.city || input.city,
        actions: buildNextActions(existing.actions || []),
      };
      saveLocalDb();
      cache.invalidateLandingVisitors();
      return { doc: normalizeDoc<LandingVisitorDoc>(localDb.landing_visitors[existingIdx]), isNewSession: false };
    }

    const priorCountLocal = localDb.landing_visitors.filter((v) => v.visitorId === safeVisitorId).length;
    const newDoc: LandingVisitorDoc = {
      _id: `vis_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      visitorId: safeVisitorId,
      sessionId: safeSessionId,
      visitCount: priorCountLocal + 1,
      isReturning: priorCountLocal > 0,
      landingPath: input.landingPath,
      referrer: input.referrer,
      referrerHost: input.referrerHost,
      ...(input.utmSource ? { utmSource: input.utmSource } : {}),
      ...(input.utmMedium ? { utmMedium: input.utmMedium } : {}),
      ...(input.utmCampaign ? { utmCampaign: input.utmCampaign } : {}),
      ...(input.utmContent ? { utmContent: input.utmContent } : {}),
      deviceType: input.deviceType,
      os: input.os,
      browser: input.browser,
      userAgent: input.userAgent,
      ...(input.screenResolution ? { screenResolution: input.screenResolution } : {}),
      ...(input.language ? { language: input.language } : {}),
      ...(input.timezone ? { timezone: input.timezone } : {}),
      ipAddress: input.ipAddress,
      ...(input.country ? { country: input.country } : {}),
      ...(input.city ? { city: input.city } : {}),
      maxScrollPercent: scrollVal,
      durationSeconds: durationVal,
      ...(input.selectedPlanInterest ? { selectedPlanInterest: input.selectedPlanInterest } : {}),
      clickedWhatsapp: actionType === 'clicked_whatsapp',
      clickedCall: actionType === 'clicked_call',
      clickedLogin: actionType === 'clicked_login',
      actions: buildNextActions([]),
      firstSeenAt: now,
      lastActiveAt: now,
    };

    localDb.landing_visitors.unshift(newDoc);
    if (localDb.landing_visitors.length > MAX_LOCAL_LANDING_VISITORS) {
      localDb.landing_visitors = localDb.landing_visitors.slice(0, MAX_LOCAL_LANDING_VISITORS);
    }
    saveLocalDb();
    cache.invalidateLandingVisitors();
    return { doc: normalizeDoc<LandingVisitorDoc>(newDoc), isNewSession: true };
  },

  async linkConversion(
    sessionId: string,
    payload: { requestId: string; shopName: string; ownerPhone: string }
  ): Promise<LandingVisitorDoc | null> {
    const safeSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (!safeSessionId) return null;
    const now = new Date().toISOString();

    if (isUsingRemoteMongo && nativeDb) {
      const col = nativeDb.collection<any>('landing_visitors');
      const existing = await col.findOne({ sessionId: safeSessionId }, { projection: { _id: 1, actions: 1 } });
      if (!existing) return null;
      const actions = Array.isArray(existing.actions) ? [...existing.actions] : [];
      if (!actions.some((a: any) => a.type === 'submitted_demo_request')) {
        actions.push({
          type: 'submitted_demo_request',
          label: `${payload.shopName} (${payload.ownerPhone})`,
          timestamp: now,
        });
      }
      const fresh = await col.findOneAndUpdate(
        { _id: existing._id },
        {
          $set: {
            convertedRequestId: payload.requestId,
            convertedShopName: payload.shopName,
            convertedPhone: payload.ownerPhone,
            lastActiveAt: now,
            actions: actions.slice(-20),
          },
        },
        { returnDocument: 'after' }
      );
      cache.invalidateLandingVisitors();
      return normalizeDoc<LandingVisitorDoc>(fresh);
    }

    const idx = (localDb.landing_visitors || []).findIndex((v) => v.sessionId === safeSessionId);
    if (idx === -1) return null;
    const existing = localDb.landing_visitors[idx];
    const actions = Array.isArray(existing.actions) ? [...existing.actions] : [];
    if (!actions.some((a) => a.type === 'submitted_demo_request')) {
      actions.push({
        type: 'submitted_demo_request',
        label: `${payload.shopName} (${payload.ownerPhone})`,
        timestamp: now,
      });
    }
    localDb.landing_visitors[idx] = {
      ...existing,
      convertedRequestId: payload.requestId,
      convertedShopName: payload.shopName,
      convertedPhone: payload.ownerPhone,
      lastActiveAt: now,
      actions: actions.slice(-30),
    };
    saveLocalDb();
    cache.invalidateLandingVisitors();
    return normalizeDoc<LandingVisitorDoc>(localDb.landing_visitors[idx]);
  },

  async delete(id: string): Promise<boolean> {
    if (typeof id !== 'string' || !id.trim()) return false;
    const safeId = id.trim();
    cache.invalidateLandingVisitors();
    if (isUsingRemoteMongo && nativeDb) {
      const res = await nativeDb.collection<any>('landing_visitors').deleteOne(buildIdQuery(safeId));
      return (res.deletedCount || 0) > 0;
    }
    const lenBefore = (localDb.landing_visitors || []).length;
    localDb.landing_visitors = (localDb.landing_visitors || []).filter(
      (v) => !(v._id === id || (v as any).id === id)
    );
    saveLocalDb();
    return (localDb.landing_visitors || []).length < lenBefore;
  },

  async purge(olderThanDays?: number): Promise<number> {
    cache.invalidateLandingVisitors();
    if (olderThanDays && olderThanDays > 0) {
      const cutoffIso = new Date(Date.now() - olderThanDays * 86400000).toISOString();
      if (isUsingRemoteMongo && nativeDb) {
        const res = await nativeDb
          .collection<any>('landing_visitors')
          .deleteMany({ lastActiveAt: { $lt: cutoffIso } });
        return res.deletedCount || 0;
      }
      const before = (localDb.landing_visitors || []).length;
      localDb.landing_visitors = (localDb.landing_visitors || []).filter(
        (v) => (v.lastActiveAt || v.firstSeenAt) >= cutoffIso
      );
      saveLocalDb();
      return before - (localDb.landing_visitors || []).length;
    }

    if (isUsingRemoteMongo && nativeDb) {
      const res = await nativeDb.collection<any>('landing_visitors').deleteMany({});
      return res.deletedCount || 0;
    }
    const count = (localDb.landing_visitors || []).length;
    localDb.landing_visitors = [];
    saveLocalDb();
    return count;
  },
};

