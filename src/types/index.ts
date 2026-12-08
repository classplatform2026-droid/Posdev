export type CategoryType =
  | 'All'
  | 'Grocery'
  | 'Beverages'
  | 'Snacks'
  | 'Household'
  | 'Personal Care'
  | 'Fashion'
  | 'Electronics';

export interface Product {
  id: string;
  storeId?: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  storeType: 'grocery' | 'fashion' | 'electronics' | 'pharmacy' | 'restaurant' | 'general' | 'all' | string;
  costPrice: number;
  price: number;
  stock: number;
  lowStockThreshold: number;
  unit: string;
  iconType: string;
  color: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  customPrice?: number;
}

export type PaymentMethod = 'Cash' | 'bKash' | 'Nagad' | 'Card' | 'Due';

export interface SaleItem {
  productId: string;
  productName: string;
  quantity: number;
  returnedQuantity?: number;
  unitPrice: number;
  totalPrice: number;
  costPrice?: number;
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
  cashierName?: string;
  note?: string;
  returnedItems: SaleAdjustmentReturnedItem[];
  returnSubtotal: number;
  returnAmount: number;
  taxReversed?: number;
  discountReversed?: number;
  costRecovered?: number;
  profitReversed?: number;
  becameFullyRefunded?: boolean;
  exchangeItems?: SaleAdjustmentExchangeItem[];
  exchangeSubtotal?: number;
  netDifference?: number;
  settlementMethod?: PaymentMethod;
  exchangeSaleId?: string;
  exchangeInvoiceNo?: string;
}

export interface Sale {
  id: string;
  storeId?: string;
  invoiceNo: string;
  createdAt: string;
  items: SaleItem[];
  subtotal: number;
  discountType: 'percentage' | 'flat';
  discountValue: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  paymentMethod: PaymentMethod;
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
  isOfflineQueued?: boolean;
}

export interface CustomerTransaction {
  id: string;
  customerId: string;
  storeId?: string;
  type: 'due' | 'payment';
  amount: number;
  balanceAfter: number;
  date: string;
  note?: string;
  invoiceNo?: string;
  paymentMethod?: string;
  receivedBy?: string;
}

export interface Customer {
  id: string;
  storeId?: string;
  name: string;
  phone: string;
  address?: string;
  totalDue: number;
  totalPaid: number;
  createdAt: string;
  updatedAt?: string;
  lastTransactionDate?: string;
  transactions?: CustomerTransaction[];
}

export interface StoreSubscription {
  status: 'active' | 'trial' | 'expired' | 'suspended' | 'pending' | 'cancelled';
  subscriptionStatus?: 'active' | 'expired' | 'suspended' | 'pending' | 'cancelled';
  plan: 'Free' | 'Standard' | string;
  planId?: 'plan_free' | 'plan_standard' | string;
  startDate: string;
  expiryDate: string;
  billingCycle: 'monthly' | 'yearly';
  amount: number;
  productLimit?: number;
  customerLimit?: number;
  monthlySalesLimit?: number;
  retentionDays?: number;
  staffLimit?: number;
  lastPaymentId?: string;
  transactionReference?: string;
  paymentStatus?: 'free' | 'pending' | 'approved' | 'rejected';
  downgradedAt?: string;
  downgradedFrom?: string;
}

export type StoreFeatures = Record<string, boolean>;

export interface StoreInfo {
  id?: string;
  ownerId?: string;
  name: string;
  branch: string;
  tagline: string;
  phone: string;
  address: string;
  currency: string;
  taxRate: number;
  receiptFooter: string;
  printerSize: '80mm' | '58mm' | 'A4';
  storeType: 'grocery' | 'fashion' | 'electronics' | 'pharmacy' | 'restaurant' | 'general' | string;
  timezone?: string;
  status?: 'active' | 'suspended';
  subscription?: StoreSubscription;
  features?: StoreFeatures;
}

export type PlanFeatureKey =
  | 'pos_register'
  | 'receipt_printing'
  | 'long_term_summary'
  | 'barcode_printing'
  | 'profit_analytics'
  | 'priority_support';

export interface PricingPlan {
  planId: 'plan_free' | 'plan_standard';
  name: 'Free' | 'Standard';
  price: number;
  currency: string;
  billingPeriod: 'month';
  popular: boolean;
  limits: {
    products: number;
    customers: number;
    monthlySales: number;
    retentionDays: number;
    staff: number;
  };
  features: Record<PlanFeatureKey, boolean>;
  featureList: Array<{
    key: string;
    label: string;
    included: boolean;
  }>;
}

export interface UsageMetric {
  used: number;
  limit: number;
  remaining: number;
  percentage: number;
  atLimit: boolean;
  unlimited: boolean;
  rule: string;
}

export interface SubscriptionSnapshot {
  shopId: string;
  storeId: string;
  planId: 'plan_free' | 'plan_standard';
  planName: 'Free' | 'Standard';
  price: number;
  currency: string;
  subscriptionStatus: 'active' | 'expired' | 'suspended' | 'pending' | 'cancelled';
  status: string;
  startDate: string;
  expiryDate: string | null;
  daysRemaining: number | null;
  isExpiringSoon: boolean;
  paymentStatus: 'free' | 'pending' | 'approved' | 'rejected';
  transactionReference: string | null;
  createdAt: string;
  updatedAt: string;
  timezone: string;
  currentMonthKey: string;
  retentionDays: number;
  downgradedAt?: string;
  downgradedFrom?: string;
  features: Record<PlanFeatureKey, boolean>;
  usage: {
    products: UsageMetric;
    customers: UsageMetric;
    monthlySales: UsageMetric;
  };
  plans: PricingPlan[];
}

export interface SummaryBucket {
  periodKey: string;
  totalRevenue: number;
  totalProfit: number | null;
  totalCost: number | null;
  totalTax: number;
  totalDiscount: number;
  totalTransactions: number;
  totalItemsSold: number;
  paymentBreakdown: Record<string, number>;
  source?: 'detailed_and_summary' | 'archived_summary';
  hasDetailedRecords?: boolean;
  hasArchivedPeriods?: boolean;
}

export interface DashboardAnalyticsSummary {
  storeId: string;
  timezone: string;
  planId: 'plan_free' | 'plan_standard';
  planName: 'Free' | 'Standard';
  profitAnalyticsLocked: boolean;
  today: SummaryBucket;
  yesterday: SummaryBucket;
  thisMonth: SummaryBucket;
  lastMonth: SummaryBucket;
  thisYear: SummaryBucket;
  allTime: SummaryBucket;
  dailySeries: SummaryBucket[];
  monthlySeries: SummaryBucket[];
  yearlySeries: SummaryBucket[];
  historyMeta: {
    retentionDays: number;
    cutoffIso: string;
    cutoffDateKey: string;
    detailedSalesCount: number;
    oldestDetailedDate: string | null;
    archivedSummaryDaysCount: number;
    archivedSummaryTransactions: number;
    archivedSummaryRevenue: number;
    hasArchivedSummaries: boolean;
  };
}

export type ProfitRangePreset = 'today' | '7d' | '30d' | 'month' | 'year' | 'all' | 'custom';

export interface ProfitTrendPoint {
  periodKey: string;
  label: string;
  revenue: number;
  cost: number;
  profit: number;
  discount: number;
  tax: number;
  marginPct: number;
  transactions: number;
  itemsSold: number;
  source?: 'detailed_and_summary' | 'archived_summary';
  hasArchivedPeriods?: boolean;
}

export interface CategoryProfitRow {
  category: string;
  productCount: number;
  unitsSold: number;
  grossRevenue: number;
  discountAllocated: number;
  netRevenue: number;
  cost: number;
  grossProfit: number;
  netProfit: number;
  marginPct: number;
  shareOfProfitPct: number;
}

export interface ProductProfitRow {
  productId: string;
  name: string;
  sku: string;
  category: string;
  currentCostPrice?: number;
  unitsSold: number;
  grossRevenue: number;
  discountAllocated: number;
  netRevenue: number;
  cost: number;
  grossProfit: number;
  netProfit: number;
  marginPct: number;
  hasMissingCost: boolean;
}

export interface OrderProfitRow {
  id: string;
  invoiceNo: string;
  createdAt: string;
  customerName: string;
  paymentMethod: string;
  status: 'completed' | 'partially_refunded' | 'refunded';
  itemsCount: number;
  revenue: number;
  cost: number;
  discount: number;
  netProfit: number;
  marginPct: number;
}

export interface ProfitAnalyticsReport {
  locked: boolean;
  storeId: string;
  storeName: string;
  currency: string;
  timezone: string;
  planId: 'plan_free' | 'plan_standard';
  planName: 'Free' | 'Standard';
  range: {
    preset: ProfitRangePreset;
    startDate: string;
    endDate: string;
    prevStartDate: string | null;
    prevEndDate: string | null;
    daysCount: number;
  };
  retentionMeta: {
    retentionDays: number;
    cutoffDateKey: string;
    includesArchivedSummaries: boolean;
    summaryTransactionsCount: number;
    detailedCompletedCount: number;
  };
  kpis: {
    grossRevenue: number;
    netRevenue: number;
    totalCost: number;
    grossProfitBeforeDiscount: number;
    totalDiscount: number;
    totalTax: number;
    netProfit: number;
    profitMarginPct: number;
    completedOrders: number;
    itemsSold: number;
    averageProfitPerOrder: number;
    deltas: {
      revenuePct: number | null;
      costPct: number | null;
      profitPct: number | null;
      marginPts: number | null;
    };
  };
  trendSeries: {
    daily: ProfitTrendPoint[];
    monthly: ProfitTrendPoint[];
  };
  discountAndRefundImpact: {
    grossProfitBeforeDiscount: number;
    totalDiscountGiven: number;
    discountedOrdersCount: number;
    discountErosionPct: number;
    refundedOrdersCount: number;
    cancelledOrdersCount: number;
    refundedRevenue: number;
    refundedCostRecovered: number;
    refundedProfitReversed: number;
    refundedDiscountReversed: number;
    netRealizedProfit: number;
  };
  categories: string[];
  categoryBreakdown: CategoryProfitRow[];
  productBreakdown: ProductProfitRow[];
  orderBreakdown?: OrderProfitRow[];
  missingCostProductsCount: number;
}

export interface StaffUser {
  id: string;
  storeId?: string;
  name: string;
  role: 'SuperAdmin' | 'Admin' | 'Owner' | 'Manager' | 'Cashier' | string;
  avatarInitials: string;
  pin?: string;
  email: string;
  permissions?: string[];
  status?: 'active' | 'suspended' | 'inactive';
  lastLogin?: string;
  phone?: string;
  altPhone?: string;
  nid?: string;
  address?: string;
  extraInfo?: string;
}

export type NotificationType =
  | 'stock_low'
  | 'stock_out'
  | 'sale_completed'
  | 'payment_pending'
  | 'payment_approved'
  | 'payment_rejected'
  | 'subscription_expiring'
  | 'subscription_expired'
  | 'system';

export interface AppNotification {
  id: string;
  storeId?: string;
  title: string;
  message: string;
  type: NotificationType;
  severity: 'info' | 'warning' | 'error' | 'success';
  createdAt: string;
  read: boolean;
  linkScreen?: string;
  linkData?: any;
}
