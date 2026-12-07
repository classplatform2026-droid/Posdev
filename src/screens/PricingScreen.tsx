import React, { useState, useEffect, useMemo } from 'react';
import {
  Check,
  Lock,
  Sparkles,
  Crown,
  RefreshCw,
  Package,
  Users,
  Receipt,
  Calendar,
  Clock,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  X,
  Wallet,
  KeyRound,
  Phone,
  Send,
  Copy,
  History,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { api } from '../services/api';
import { PricingPlan, UsageMetric } from '../types';

const FALLBACK_PLANS: PricingPlan[] = [
  {
    planId: 'plan_free',
    name: 'Free',
    price: 0,
    currency: '৳',
    billingPeriod: 'month',
    popular: false,
    limits: {
      products: 120,
      customers: 30,
      monthlySales: 360,
      retentionDays: 60,
      staff: 10,
    },
    features: {
      pos_register: true,
      receipt_printing: true,
      long_term_summary: true,
      barcode_printing: false,
      profit_analytics: false,
      priority_support: false,
    },
    featureList: [
      { key: 'pos_register', label: 'Full POS Register', included: true },
      { key: 'products_limit', label: 'Maximum 120 Products & Inventory', included: true },
      { key: 'monthly_sales_limit', label: 'Maximum 360 Sales Transactions per month', included: true },
      { key: 'retention_days', label: '60 Days Detailed Sales History', included: true },
      { key: 'long_term_summary', label: 'Long-term Sales Summary', included: true },
      { key: 'customers_limit', label: 'Maximum 30 Customers (Due & Khata)', included: true },
      { key: 'receipt_printing', label: 'Receipt Printing', included: true },
      { key: 'barcode_printing', label: 'Barcode Printing', included: false },
      { key: 'profit_analytics', label: 'Profit Analytics', included: false },
      { key: 'priority_support', label: 'Priority Support', included: false },
    ],
  },
  {
    planId: 'plan_standard',
    name: 'Standard',
    price: 399,
    currency: '৳',
    billingPeriod: 'month',
    popular: true,
    limits: {
      products: 500,
      customers: 300,
      monthlySales: -1,
      retentionDays: 150,
      staff: 15,
    },
    features: {
      pos_register: true,
      receipt_printing: true,
      long_term_summary: true,
      barcode_printing: true,
      profit_analytics: true,
      priority_support: true,
    },
    featureList: [
      { key: 'pos_register', label: 'Full POS Register', included: true },
      { key: 'products_limit', label: 'Maximum 500 Products & Inventory', included: true },
      { key: 'monthly_sales_limit', label: 'Unlimited Sales Transactions', included: true },
      { key: 'retention_days', label: '150 Days Detailed Sales History', included: true },
      { key: 'long_term_summary', label: 'Long-term Sales Summary', included: true },
      { key: 'customers_limit', label: 'Maximum 300 Customers (Due & Khata)', included: true },
      { key: 'receipt_printing', label: 'Receipt Printing', included: true },
      { key: 'barcode_printing', label: 'Barcode Printing', included: true },
      { key: 'profit_analytics', label: 'Profit Analytics', included: true },
      { key: 'priority_support', label: 'Priority Support', included: true },
    ],
  },
];

export const PricingScreen: React.FC = () => {
  const {
    storeInfo,
    subscriptionSnapshot,
    gatewayCapabilities,
    refreshSubscription,
    refreshStoreInfo,
    products,
    customers,
    sales,
    currentUser,
  } = usePos();

  const [refreshing, setRefreshing] = useState(false);
  const [payments, setPayments] = useState<any[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [verifyingPaymentId, setVerifyingPaymentId] = useState<string | null>(null);

  // Upgrade Checkout Modal State
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [durationMonths, setDurationMonths] = useState<number>(1);
  const [selectedMethod, setSelectedMethod] = useState<string>('bKash');
  const [senderPhone, setSenderPhone] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const plans = useMemo(() => {
    if (subscriptionSnapshot?.plans && subscriptionSnapshot.plans.length >= 2) {
      return subscriptionSnapshot.plans;
    }
    return FALLBACK_PLANS;
  }, [subscriptionSnapshot?.plans]);

  const currentPlanId = useMemo<'plan_free' | 'plan_standard'>(() => {
    if (subscriptionSnapshot?.planId) return subscriptionSnapshot.planId;
    const raw = (storeInfo.subscription?.plan || 'Free').toLowerCase();
    return raw === 'standard' || storeInfo.subscription?.planId === 'plan_standard'
      ? 'plan_standard'
      : 'plan_free';
  }, [subscriptionSnapshot?.planId, storeInfo.subscription]);

  const isStandard = currentPlanId === 'plan_standard';
  const currentPlanName = isStandard ? 'Standard' : 'Free';
  const subscriptionStatus = subscriptionSnapshot?.subscriptionStatus || storeInfo.subscription?.status || 'active';

  const usage = useMemo(() => {
    if (subscriptionSnapshot?.usage) {
      return subscriptionSnapshot.usage;
    }
    const prodLimit = isStandard ? 500 : 120;
    const custLimit = isStandard ? 300 : 30;
    const salesLimit = isStandard ? -1 : 360;
    const activeProdCount = products.length;
    const activeCustCount = customers.length;
    const now = new Date();
    const monthSalesCount = sales.filter((s) => {
      if (s.status !== 'completed') return false;
      const d = new Date(s.createdAt);
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }).length;

    const makeMetric = (used: number, limit: number, rule: string): UsageMetric =>
      limit === -1
        ? { used, limit: -1, remaining: -1, percentage: 0, atLimit: false, unlimited: true, rule }
        : {
            used,
            limit,
            remaining: Math.max(0, limit - used),
            percentage: limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100,
            atLimit: used >= limit,
            unlimited: false,
            rule,
          };

    return {
      products: makeMetric(activeProdCount, prodLimit, 'active_non_archived'),
      customers: makeMetric(activeCustCount, custLimit, 'active_non_archived'),
      monthlySales: makeMetric(monthSalesCount, salesLimit, 'completed_sales_in_store_month'),
    };
  }, [subscriptionSnapshot?.usage, isStandard, products.length, customers.length, sales]);

  const loadPayments = async () => {
    setLoadingPayments(true);
    try {
      const res = await api.getStorePayments();
      if (res?.payments) setPayments(res.payments);
    } catch {
      // non-blocking
    } finally {
      setLoadingPayments(false);
    }
  };

  useEffect(() => {
    refreshSubscription();
    loadPayments();
  }, [refreshSubscription]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshSubscription(), refreshStoreInfo(), loadPayments()]);
    } finally {
      setRefreshing(false);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return 'Lifetime (No Expiry)';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'N/A';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const copyNumber = (num: string, key: string) => {
    try {
      navigator.clipboard.writeText(num);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {}
  };

  const standardPrice = 399;
  const totalPayable = standardPrice * durationMonths;

  const isSslEnabled = Boolean(gatewayCapabilities?.sslcommerzEnabled);
  const canSubmitUpgrade = currentUser?.role === 'Owner' || currentUser?.role === 'SuperAdmin' || currentUser?.role === 'Admin';

  const handleInitiateUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (selectedMethod !== 'SSLCommerz') {
      if (!senderPhone.trim()) {
        setFeedback({ type: 'error', message: 'Please enter the sender mobile number.' });
        return;
      }
      if (!transactionId.trim()) {
        setFeedback({ type: 'error', message: 'Please enter the payment Transaction ID (TrxID).' });
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await api.initiateUpgradePayment({
        method: selectedMethod,
        transactionId: selectedMethod === 'SSLCommerz' ? undefined : transactionId.trim().toUpperCase(),
        senderPhone: senderPhone.trim() || undefined,
        durationMonths,
        notes: paymentNotes.trim() || undefined,
      });

      if (res.mode === 'gateway_redirect' && res.gatewayUrl) {
        setFeedback({
          type: 'success',
          message: `Gateway session created (${res.transactionReference}). Complete payment at the gateway to activate Standard.`,
        });
        window.location.href = res.gatewayUrl;
        return;
      }

      setFeedback({
        type: 'success',
        message:
          res.message ||
          `Upgrade payment submitted (Ref: ${res.transactionReference}). Your plan upgrades automatically once verified/approved.`,
      });
      setUpgradeModalOpen(false);
      setTransactionId('');
      setSenderPhone('');
      setPaymentNotes('');
      await Promise.all([loadPayments(), refreshSubscription(), refreshStoreInfo()]);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Failed to initiate upgrade payment.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPayment = async (paymentId: string) => {
    setVerifyingPaymentId(paymentId);
    setFeedback(null);
    try {
      const res = await api.verifySubscriptionPayment(paymentId);
      setFeedback({
        type: res.activated ? 'success' : 'error',
        message: res.message,
      });
      await Promise.all([loadPayments(), refreshSubscription(), refreshStoreInfo()]);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Could not verify payment status.' });
    } finally {
      setVerifyingPaymentId(null);
    }
  };

  const usageCards: Array<{
    key: string;
    title: string;
    subtitle: string;
    metric: UsageMetric;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'products',
      title: 'Products & Inventory',
      subtitle: 'Counts active (non-archived) catalog items',
      metric: usage.products,
      icon: Package,
    },
    {
      key: 'customers',
      title: 'Customers (Due & Khata)',
      subtitle: 'Counts active (non-archived) customer ledgers',
      metric: usage.customers,
      icon: Users,
    },
    {
      key: 'monthlySales',
      title: 'Monthly Sales Transactions',
      subtitle: `Completed sales in ${subscriptionSnapshot?.currentMonthKey || 'current month'} (${subscriptionSnapshot?.timezone || storeInfo.timezone || 'Asia/Dhaka'})`,
      metric: usage.monthlySales,
      icon: Receipt,
    },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Pricing & Subscription Plans
            </h1>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                isStandard
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {isStandard ? <Crown className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
              <span>Current: {currentPlanName}</span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Transparent monthly pricing, live quota usage, and long-term summary retention for {storeInfo.name}.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            <span>Refresh Usage</span>
          </button>
          {canSubmitUpgrade && (
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setUpgradeModalOpen(true);
              }}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{isStandard ? 'Extend Standard' : 'Upgrade to Standard'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Downgrade or Expiring Soon Notice */}
      {subscriptionSnapshot?.isExpiringSoon && (
        <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Renewal Reminder:</strong> Your Standard plan expires in{' '}
              <strong>{subscriptionSnapshot.daysRemaining} day(s)</strong> on{' '}
              <span className="font-mono">{formatDate(subscriptionSnapshot.expiryDate)}</span>.
            </span>
          </div>
          {canSubmitUpgrade && (
            <button
              type="button"
              onClick={() => setUpgradeModalOpen(true)}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold cursor-pointer"
            >
              Renew Now (৳399/mo)
            </button>
          )}
        </div>
      )}

      {!isStandard && subscriptionSnapshot?.downgradedAt && (
        <div className="px-4 py-3 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              Your previous {subscriptionSnapshot.downgradedFrom || 'Standard'} plan expired on{' '}
              <span className="font-mono">{formatDate(subscriptionSnapshot.downgradedAt)}</span> and automatically transitioned to Free. All existing data & permanent summaries remain safe.
            </span>
          </div>
          {canSubmitUpgrade && (
            <button
              type="button"
              onClick={() => setUpgradeModalOpen(true)}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold cursor-pointer"
            >
              Upgrade to Standard
            </button>
          )}
        </div>
      )}

      {/* Active Subscription Metadata Strip */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <span className="text-[11px] font-medium text-slate-500 block">Current Plan</span>
          <span className="text-base font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
            <span>{currentPlanName} Plan</span>
            <span className="text-xs font-mono text-blue-600">
              ({isStandard ? '৳399/mo' : '৳0/mo'})
            </span>
          </span>
        </div>

        <div>
          <span className="text-[11px] font-medium text-slate-500 block">Subscription Status</span>
          <span className="text-sm font-bold text-emerald-700 mt-1 inline-flex items-center gap-1.5 capitalize">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>{subscriptionStatus}</span>
            {subscriptionSnapshot?.paymentStatus === 'pending' && (
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">
                Payment Pending
              </span>
            )}
          </span>
        </div>

        <div>
          <span className="text-[11px] font-medium text-slate-500 block">
            {isStandard ? 'Expiry Date' : 'Detailed Sales History'}
          </span>
          <span className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-1 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {isStandard
                ? `${formatDate(subscriptionSnapshot?.expiryDate || storeInfo.subscription?.expiryDate)} (${subscriptionSnapshot?.daysRemaining ?? 0}d left)`
                : '60 Days + Permanent Summary'}
            </span>
          </span>
        </div>

        <div>
          <span className="text-[11px] font-medium text-slate-500 block">History Retention Policy</span>
          <span className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-1 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>{subscriptionSnapshot?.retentionDays || (isStandard ? 150 : 60)} Days Detailed</span>
          </span>
        </div>
      </div>

      {/* Live Quota Usage Progress Section */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">Live Usage & Remaining Limits</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time database counters enforced across your shop
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Timezone: {subscriptionSnapshot?.timezone || storeInfo.timezone || 'Asia/Dhaka'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {usageCards.map((item) => {
            const Icon = item.icon;
            const m = item.metric;
            const barColor = m.unlimited
              ? 'bg-emerald-500'
              : m.atLimit
              ? 'bg-rose-600'
              : m.percentage >= 80
              ? 'bg-amber-500'
              : 'bg-blue-600';

            return (
              <div
                key={item.key}
                className={`p-4 rounded-xl border space-y-2.5 ${
                  m.atLimit ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200/80 bg-slate-50/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white border border-slate-200/80 flex items-center justify-center shrink-0 text-blue-600">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{item.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">{item.subtitle}</p>
                    </div>
                  </div>
                </div>

                <div className="flex items-baseline justify-between font-mono tabular-nums text-xs pt-1">
                  <span className="font-bold text-slate-900 text-sm">
                    {m.used.toLocaleString()} / {m.unlimited ? 'Unlimited' : m.limit.toLocaleString()}
                  </span>
                  <span
                    className={`font-semibold ${
                      m.unlimited
                        ? 'text-emerald-700'
                        : m.atLimit
                        ? 'text-rose-600'
                        : 'text-slate-600'
                    }`}
                  >
                    {m.unlimited ? 'No Limit' : `${m.remaining.toLocaleString()} left`}
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-slate-200/80 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: m.unlimited ? '100%' : `${Math.min(100, m.percentage)}%` }}
                  />
                </div>

                {m.atLimit && (
                  <p className="text-[11px] font-semibold text-rose-700">
                    Limit reached — new additions blocked until upgrade or cleanup.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Two Pricing Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {plans.map((plan) => {
          const isCurrent = plan.planId === currentPlanId;
          const isPlanStandard = plan.planId === 'plan_standard';

          return (
            <div
              key={plan.planId}
              className={`bg-white rounded-2xl border p-6 flex flex-col justify-between relative transition-all ${
                isPlanStandard
                  ? 'border-blue-600 ring-2 ring-blue-600/10 shadow-sm'
                  : 'border-slate-200/80'
              }`}
            >
              <div>
                {/* Top Badges */}
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                        isPlanStandard
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {isPlanStandard ? <Crown className="w-4.5 h-4.5" /> : <Sparkles className="w-4.5 h-4.5" />}
                    </span>
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">{plan.name.toUpperCase()} PLAN</h3>
                      <p className="text-xs text-slate-500">
                        {isPlanStandard
                          ? 'For growing retail shops needing analytics & barcodes'
                          : 'Essential POS & Khata register to start selling'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {plan.popular && (
                      <span className="px-2.5 py-1 rounded-full bg-blue-600 text-white text-[11px] font-bold">
                        Popular
                      </span>
                    )}
                    {isCurrent && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                        Current Plan
                      </span>
                    )}
                  </div>
                </div>

                {/* Price */}
                <div className="pb-5 mb-5 border-b border-slate-100 flex items-baseline gap-1.5">
                  <span className="text-3xl sm:text-4xl font-black font-mono tabular-nums text-slate-900">
                    ৳{plan.price}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">/ {plan.billingPeriod}</span>
                </div>

                {/* Features List */}
                <ul className="space-y-2.5 mb-6">
                  {plan.featureList.map((feat) => (
                    <li
                      key={feat.key}
                      className={`flex items-center justify-between gap-3 text-xs sm:text-sm py-1 ${
                        feat.included ? 'text-slate-800' : 'text-slate-400'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {feat.included ? (
                          <span className="w-5 h-5 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          </span>
                        ) : (
                          <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                            <Lock className="w-3 h-3" />
                          </span>
                        )}
                        <span className={feat.included ? 'font-medium' : 'line-through decoration-slate-300'}>
                          {feat.label}
                        </span>
                      </div>
                      {!feat.included && (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 shrink-0">
                          Locked
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Action CTA */}
              <div className="pt-4 border-t border-slate-100">
                {isCurrent ? (
                  isPlanStandard ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Active until {formatDate(subscriptionSnapshot?.expiryDate)}</span>
                      </span>
                      {canSubmitUpgrade && (
                        <button
                          type="button"
                          onClick={() => setUpgradeModalOpen(true)}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                        >
                          Renew / Extend
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="w-full py-2.5 px-4 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold text-center">
                      Current Active Plan
                    </div>
                  )
                ) : isPlanStandard ? (
                  <button
                    type="button"
                    disabled={!canSubmitUpgrade}
                    onClick={() => {
                      setFeedback(null);
                      setUpgradeModalOpen(true);
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer"
                  >
                    <Crown className="w-4 h-4" />
                    <span>Upgrade to Standard — ৳399/month</span>
                  </button>
                ) : (
                  <div className="w-full py-2.5 px-4 rounded-xl border border-slate-200 text-slate-500 text-xs font-semibold text-center">
                    Included automatically after Standard expiry
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Payment History Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-900">Subscription Payment History</h3>
          </div>
          <span className="text-xs font-mono text-slate-400">{payments.length} record(s)</span>
        </div>

        {loadingPayments ? (
          <div className="py-8 text-center text-xs text-slate-400">Loading payment records...</div>
        ) : payments.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            No upgrade payments submitted yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="px-5 py-2.5">Date</th>
                  <th className="px-5 py-2.5">Reference / TrxID</th>
                  <th className="px-5 py-2.5">Method</th>
                  <th className="px-5 py-2.5 text-right">Amount</th>
                  <th className="px-5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => {
                  const pid = p._id || p.id;
                  return (
                    <tr key={pid} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-slate-600 whitespace-nowrap">
                        {formatDate(p.submittedAt || p.createdAt)}
                      </td>
                      <td className="px-5 py-3 font-mono font-semibold text-slate-900">
                        {p.transactionReference || p.transactionId}
                      </td>
                      <td className="px-5 py-3 text-slate-700">{p.method}</td>
                      <td className="px-5 py-3 text-right font-mono font-bold text-slate-900">
                        ৳{Number(p.amount || 0).toLocaleString()}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {p.status === 'approved' ? (
                          <span className="text-emerald-700 font-semibold">Approved</span>
                        ) : p.status === 'rejected' ? (
                          <span className="text-rose-600 font-semibold">Rejected</span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <span className="text-amber-700 font-semibold">Pending</span>
                            <button
                              type="button"
                              disabled={verifyingPaymentId === pid}
                              onClick={() => handleVerifyPayment(pid)}
                              className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              {verifyingPaymentId === pid ? 'Checking...' : 'Check'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* UPGRADE TO STANDARD MODAL */}
      {upgradeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-2xl border border-slate-200 w-full max-w-md max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  Upgrade to Standard Plan
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setUpgradeModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleInitiateUpgrade} className="space-y-4 text-xs">
              <div className="flex items-center justify-between py-2.5 px-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                <div>
                  <span className="text-[11px] text-slate-500 block">Standard Monthly Rate</span>
                  <span className="text-xs font-bold text-slate-900">৳399 / month</span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Total Payable</span>
                  <span className="text-base font-bold font-mono tabular-nums text-blue-600">
                    ৳{totalPayable.toLocaleString()}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Billing Duration
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 3, 6, 12].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDurationMonths(m)}
                      className={`py-2 px-1 rounded-xl border text-center font-semibold cursor-pointer ${
                        durationMonths === m
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {m} {m === 1 ? 'Month' : 'Months'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Payment Method
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    ...(isSslEnabled ? ['SSLCommerz'] : []),
                    'bKash',
                    'Nagad',
                    'Rocket',
                    'Bank',
                  ]
                    .slice(0, 4)
                    .map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSelectedMethod(m)}
                        className={`py-2 px-1 rounded-xl border text-center font-semibold cursor-pointer ${
                          selectedMethod === m
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                </div>
              </div>

              {selectedMethod !== 'SSLCommerz' && (
                <>
                  <div className="p-3 rounded-xl bg-slate-900 text-white flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-slate-400 block">
                        {selectedMethod === 'Bank'
                          ? 'Bank Account Number'
                          : `${selectedMethod} Personal (Send Money)`}
                      </span>
                      <span className="font-mono font-bold text-sm text-amber-300">
                        {selectedMethod === 'Bank'
                          ? '1502-8829-1001'
                          : selectedMethod === 'bKash'
                          ? '01798-123456'
                          : selectedMethod === 'Nagad'
                          ? '01898-123456'
                          : '01998-123456-7'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const num =
                          selectedMethod === 'Bank'
                            ? '1502-8829-1001'
                            : selectedMethod === 'bKash'
                            ? '01798123456'
                            : selectedMethod === 'Nagad'
                            ? '01898123456'
                            : '019981234567';
                        copyNumber(num, 'num');
                      }}
                      className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedKey === 'num' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Sender Phone <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="tel"
                        required
                        value={senderPhone}
                        onChange={(e) => setSenderPhone(e.target.value)}
                        placeholder="01700000000"
                        className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1">
                      Transaction ID (TrxID) <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <KeyRound className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        required
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                        placeholder="e.g. 9J8K2LA19"
                        className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase focus:bg-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Optional reference note"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600">
                Your existing products, customers, dues, and sales history remain untouched when upgrading.
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setUpgradeModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {submitting
                      ? 'Processing...'
                      : selectedMethod === 'SSLCommerz'
                      ? `Pay ৳${totalPayable}`
                      : 'Submit Upgrade Payment'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
