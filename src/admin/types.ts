export type AdminTab =
  | 'dashboard'
  | 'analytics'
  | 'requests'
  | 'shops'
  | 'billing'
  | 'backups'
  | 'support'
  | 'settings';

export interface AdminNoticeItem {
  _id: string;
  id?: string;
  targetStoreId: string;
  targetStoreName: string;
  title: string;
  message: string;
  priority: 'info' | 'warning' | 'urgent';
  senderId: string;
  senderName: string;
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

export type StoreSubscriptionHealth = 'healthy' | 'expiring_soon' | 'expired' | 'free';

export interface AdminStoreItem {
  _id: string;
  id?: string;
  name: string;
  branch: string;
  tagline?: string;
  phone: string;
  ownerPhone?: string;
  whatsappPhone?: string;
  address: string;
  currency: string;
  storeType: 'grocery' | 'fashion' | 'electronics' | string;
  status: 'active' | 'suspended';
  suspendReason?: string;
  suspendedAt?: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  createdAt?: string;
  subscriptionHealth?: StoreSubscriptionHealth;
  daysRemaining?: number | null;
  usageSummary?: {
    productsCount: number;
    productLimit: number;
    monthlySalesCount: number;
    monthlySalesLimit: number;
    staffCount: number;
    staffLimit: number;
  };
  subscription?: {
    plan: string;
    status: 'active' | 'trial' | 'expired' | 'suspended';
    subscriptionStatus?: 'active' | 'pending' | 'expired' | 'cancelled';
    startDate: string;
    expiryDate: string;
    amount: number;
    billingCycle?: string;
    lastPaymentId?: string;
    paymentStatus?: string;
    productLimit?: number;
    customerLimit?: number;
    monthlySalesLimit?: number;
    staffLimit?: number;
    retentionDays?: number;
    customLimits?: boolean;
  };
  features?: Record<string, boolean>;
}

export interface AdminPaymentItem {
  _id: string;
  id?: string;
  storeId: string;
  storeName: string;
  ownerName?: string;
  planName: string;
  transactionId: string;
  duplicateTransactionCount?: number;
  amount: number;
  method: 'bKash' | 'Nagad' | 'Card' | string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  senderPhone?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  notes?: string;
}

export interface AdminPlanItem {
  _id: string;
  id?: string;
  name: string;
  price: number;
  billingPeriod: string;
  status: 'active' | 'inactive';
  staffLimit: number;
  productLimit: number;
  features: string[];
}

export interface SupportMessageItem {
  id: string;
  sender: string;
  senderRole: string;
  text: string;
  timestamp: string;
}

export interface AdminTicketItem {
  _id: string;
  id?: string;
  storeId: string;
  storeName: string;
  ownerName: string;
  ownerEmail: string;
  subject: string;
  priority: 'high' | 'medium' | 'low';
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
  updatedAt: string;
  messages: SupportMessageItem[];
}

export interface AdminAccountRequestItem {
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
  createdStoreExists?: boolean;
  createdOwnerId?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  visitorSessionId?: string;
  sourceHost?: string;
  utmSource?: string;
  utmCampaign?: string;
  deviceType?: 'mobile' | 'tablet' | 'desktop';
  createdAt: string;
  updatedAt: string;
}

export interface LandingVisitorAction {
  type: string;
  label?: string;
  timestamp?: string;
  at?: string;
}

export interface LandingVisitorItem {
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

export interface LandingVisitorsSummary {
  totalAllTime: number;
  totalSessions: number;
  uniqueVisitors: number;
  todaySessions: number;
  convertedCount: number;
  whatsappClicksCount: number;
  conversionRate: number;
  mobileSharePercent: number;
  avgDurationSeconds: number;
  avgScrollPercent: number;
  topSources: Array<{ source: string; count: number }>;
  planInterest: {
    free: number;
    standard: number;
  };
}

export interface AdminAnalyticsResponse {
  success: boolean;
  generatedAt: string;
  filters: {
    months: number;
    salesRange: '30d' | 'month' | 'all';
    inactiveDays: number;
  };
  revenue: {
    mrr: number;
    arr: number;
    arpu: number;
    thisMonthCollected: number;
    prevMonthCollected: number;
    rangeCollected: number;
    totalCollected: number;
    momGrowthPercent: number;
    monthlySeries: Array<{
      monthKey: string;
      label: string;
      collectedRevenue: number;
      paymentsCount: number;
      newShops: number;
      churnedShops: number;
    }>;
    byMethod: Array<{
      method: string;
      amount: number;
      count: number;
      sharePercent: number;
    }>;
  };
  churn: {
    paidActiveShops: number;
    freeShops: number;
    totalShops: number;
    overallActiveCount: number;
    suspendedShops: number;
    expiredPaidShops: number;
    downgradedShops: number;
    expiringSoonShops: number;
    churnedPaidLast30d: number;
    totalPaidChurned: number;
    paidChurnRate: number;
    retentionRate: number;
    overallShopChurnRate: number;
    atRiskShops: Array<{
      storeId: string;
      name: string;
      ownerName: string;
      phone: string;
      plan: string;
      status: string;
      reason: 'expired' | 'downgraded' | 'suspended' | 'expiring_soon';
      eventDate: string | null;
      daysRemaining: number | null;
      whatsappUrl: string;
    }>;
  };
  activity: {
    thresholdDays: number;
    active7dCount: number;
    inactive7dCount: number;
    inactive14dCount: number;
    inactive30dCount: number;
    neverLoggedInCount: number;
    inactiveShops: Array<{
      storeId: string;
      name: string;
      branch: string;
      storeType: string;
      ownerName: string;
      phone: string;
      plan: string;
      status: string;
      lastLoginAt: string | null;
      lastSaleAt: string | null;
      daysInactive: number | null;
      daysSinceCreated: number;
      neverLoggedIn: boolean;
      whatsappUrl: string;
      createdAt: string;
    }>;
  };
  sales: {
    range: '30d' | 'month' | 'all';
    platformTotalSales: number;
    platformTotalOrders: number;
    avgOrderValue: number;
    sellingShopsCount: number;
    topShops: Array<{
      rank: number;
      storeId: string;
      name: string;
      branch: string;
      storeType: string;
      ownerName: string;
      phone: string;
      plan: string;
      status: string;
      ordersCount: number;
      totalSales: number;
      avgOrderValue: number;
      activeDays: number;
      lastSaleAt: string | null;
      sharePercent: number;
    }>;
    byStoreType: Array<{
      storeType: string;
      shopsCount: number;
      totalSales: number;
      ordersCount: number;
      sharePercent: number;
    }>;
  };
}

