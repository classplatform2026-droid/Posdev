import React, { useState, useEffect, useMemo } from 'react';
import {
  Check,
  Minus,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  X,
  Copy,
  Send,
  Lock,
  WifiOff,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { api, isLikelyNetworkError } from '../services/api';
import {
  cacheStorePaymentsLocally,
  getLocallyCachedStorePayments,
} from '../services/offlineQueue';
import { PricingPlan, UsageMetric } from '../types';

const BKASH_SEND_MONEY_NUMBER = '01991725107';
const LOCKED_PAYMENT_METHODS = new Set(['Nagad', 'Rocket', 'Bank']);
const STANDARD_DURATION_DISCOUNTS: Record<number, number> = {
  1: 0,
  3: 100,
  6: 300,
  12: 700,
};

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
      { key: 'pos_register', label: 'Full POS Register & Receipt Printing', included: true },
      { key: 'products_limit', label: 'Up to 120 Products', included: true },
      { key: 'monthly_sales_limit', label: 'Up to 360 Sales / month', included: true },
      { key: 'customers_limit', label: 'Up to 30 Customers (Due & Khata)', included: true },
      { key: 'retention_days', label: '60 Days Detailed History + Permanent Summary', included: true },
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
      { key: 'pos_register', label: 'Full POS Register & Receipt Printing', included: true },
      { key: 'products_limit', label: 'Up to 500 Products', included: true },
      { key: 'monthly_sales_limit', label: 'Unlimited Sales Transactions', included: true },
      { key: 'customers_limit', label: 'Up to 300 Customers (Due & Khata)', included: true },
      { key: 'retention_days', label: '150 Days Detailed History + Permanent Summary', included: true },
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
    isOnline,
  } = usePos();

  const storeScope = storeInfo?.id || currentUser?.storeId || currentUser?.id || 'default';

  const [refreshing, setRefreshing] = useState(false);
  const [payments, setPayments] = useState<any[]>(() => getLocallyCachedStorePayments(storeScope) || []);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [verifyingPaymentId, setVerifyingPaymentId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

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
      if (s.status !== 'completed' && s.status !== 'partially_refunded') return false;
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

  useEffect(() => {
    const cached = getLocallyCachedStorePayments(storeScope);
    if (cached) setPayments(cached);
  }, [storeScope]);

  const loadPayments = async () => {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      const cached = getLocallyCachedStorePayments(storeScope);
      if (cached) setPayments(cached);
      return;
    }
    setLoadingPayments(true);
    try {
      const res = await api.getStorePayments();
      if (res?.payments) {
        setPayments(res.payments);
        cacheStorePaymentsLocally(res.payments, storeScope);
      }
    } catch {
      const cached = getLocallyCachedStorePayments(storeScope);
      if (cached) setPayments(cached);
    } finally {
      setLoadingPayments(false);
    }
  };

  useEffect(() => {
    refreshSubscription();
    loadPayments();
  }, [refreshSubscription, isOnline, storeScope]);

  const handleRefresh = async () => {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setFeedback({
        type: 'error',
        message: 'অফলাইন মোডে লোকাল তথ্য দেখানো হচ্ছে। সার্ভার থেকে আপডেট আনতে ইন্টারনেট চালু করুন।',
      });
      return;
    }
    setRefreshing(true);
    try {
      await Promise.all([refreshSubscription(), refreshStoreInfo(), loadPayments()]);
    } finally {
      setRefreshing(false);
    }
  };

  const formatDate = (iso?: string | null) => {
    if (!iso) return 'No expiry';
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
  const baseTotal = standardPrice * durationMonths;
  const durationDiscount = STANDARD_DURATION_DISCOUNTS[durationMonths] || 0;
  const totalPayable = Math.max(0, baseTotal - durationDiscount);
  const isSslEnabled = Boolean(gatewayCapabilities?.sslcommerzEnabled);
  const canSubmitUpgrade =
    currentUser?.role === 'Owner' || currentUser?.role === 'SuperAdmin' || currentUser?.role === 'Admin';

  const openUpgradeModal = () => {
    setFeedback(null);
    setSelectedMethod('bKash');
    setUpgradeModalOpen(true);
  };

  const handleInitiateUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setFeedback({
        type: 'error',
        message: 'প্ল্যান আপগ্রেড বা পেমেন্ট জমা দিতে ইন্টারনেট সংযোগ প্রয়োজন। অফলাইনে বর্তমান প্ল্যান চালু থাকবে।',
      });
      return;
    }

    if (LOCKED_PAYMENT_METHODS.has(selectedMethod)) {
      setFeedback({
        type: 'error',
        message: `Nagad, Rocket ও Bank অ্যাকাউন্ট আপাতত লক করা আছে। অনুগ্রহ করে শুধুমাত্র bKash (${BKASH_SEND_MONEY_NUMBER}) ব্যবহার করুন।`,
      });
      return;
    }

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
          message: `Gateway session created (${res.transactionReference}). Redirecting...`,
        });
        window.location.href = res.gatewayUrl;
        return;
      }

      setFeedback({
        type: 'success',
        message:
          res.message ||
          `Payment submitted (Ref: ${res.transactionReference}). Your plan will activate once verified.`,
      });
      setUpgradeModalOpen(false);
      setTransactionId('');
      setSenderPhone('');
      setPaymentNotes('');
      await Promise.all([loadPayments(), refreshSubscription(), refreshStoreInfo()]);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: isLikelyNetworkError(err)
          ? 'ইন্টারনেট সংযোগ না থাকায় পেমেন্ট জমা দেওয়া যায়নি। সংযোগ ফিরলে আবার চেষ্টা করুন।'
          : err?.message || 'Failed to initiate upgrade payment.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPayment = async (paymentId: string) => {
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setFeedback({
        type: 'error',
        message: 'পেমেন্ট স্ট্যাটাস যাচাই করতে ইন্টারনেট সংযোগ প্রয়োজন।',
      });
      return;
    }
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
      setFeedback({
        type: 'error',
        message: isLikelyNetworkError(err)
          ? 'নেটওয়ার্ক সমস্যার কারণে পেমেন্ট যাচাই করা যায়নি।'
          : err?.message || 'Could not verify payment status.',
      });
    } finally {
      setVerifyingPaymentId(null);
    }
  };

  const usageMetrics = [
    { key: 'products', label: 'Products', metric: usage.products },
    { key: 'customers', label: 'Customers', metric: usage.customers },
    { key: 'monthlySales', label: 'Monthly Sales', metric: usage.monthlySales },
  ];

  const expiryText = isStandard
    ? `Expires ${formatDate(subscriptionSnapshot?.expiryDate || storeInfo.subscription?.expiryDate)}`
    : `${subscriptionSnapshot?.retentionDays || 60}d history`;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
      {/* Minimal Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Plans & Billing
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
            <span className="font-medium text-slate-700">{currentPlanName} Plan</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{subscriptionStatus}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{expiryText}</span>
            {subscriptionSnapshot?.paymentStatus === 'pending' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">Payment pending</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            title="Refresh usage"
            className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-blue-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
          {canSubmitUpgrade && (
            <button
              type="button"
              onClick={openUpgradeModal}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isStandard ? 'Renew Standard' : 'Upgrade to Standard'}
            </button>
          )}
        </div>
      </div>

      {!isOnline && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5">
          <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
          <span>অফলাইন মোড চালু — সংরক্ষিত প্ল্যান ও পেমেন্ট ইতিহাস দেখানো হচ্ছে। নতুন আপগ্রেড পেমেন্ট করতে ইন্টারনেট সংযোগ চালু করুন।</span>
        </div>
      )}

      {/* Feedback / Expiry Alerts */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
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

      {subscriptionSnapshot?.isExpiringSoon && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-3">
          <span>
            Standard expires in <strong>{subscriptionSnapshot.daysRemaining} day(s)</strong> on{' '}
            <span className="font-mono">{formatDate(subscriptionSnapshot.expiryDate)}</span>.
          </span>
          {canSubmitUpgrade && (
            <button
              type="button"
              onClick={openUpgradeModal}
              className="text-xs font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-700 cursor-pointer"
            >
              Renew now
            </button>
          )}
        </div>
      )}

      {!isStandard && subscriptionSnapshot?.downgradedAt && (
        <div className="px-4 py-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs flex flex-wrap items-center justify-between gap-3">
          <span>
            Previous {subscriptionSnapshot.downgradedFrom || 'Standard'} plan ended on{' '}
            <span className="font-mono">{formatDate(subscriptionSnapshot.downgradedAt)}</span>. Your data remains safe on Free.
          </span>
          {canSubmitUpgrade && (
            <button
              type="button"
              onClick={openUpgradeModal}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              Upgrade
            </button>
          )}
        </div>
      )}

      {/* Flat Usage Strip */}
      <div className="bg-white rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        {usageMetrics.map(({ key, label, metric }) => {
          const barColor = metric.unlimited
            ? 'bg-emerald-500'
            : metric.atLimit
            ? 'bg-rose-600'
            : metric.percentage >= 80
            ? 'bg-amber-500'
            : 'bg-blue-600';

          return (
            <div key={key} className="p-4 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">{label}</span>
                <span
                  className={`text-[11px] font-medium ${
                    metric.unlimited
                      ? 'text-emerald-700'
                      : metric.atLimit
                      ? 'text-rose-600'
                      : 'text-slate-500'
                  }`}
                >
                  {metric.unlimited
                    ? 'Unlimited'
                    : metric.atLimit
                    ? 'Limit reached'
                    : `${metric.remaining.toLocaleString()} left`}
                </span>
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                {metric.used.toLocaleString()}{' '}
                <span className="text-xs font-normal text-slate-400">
                  / {metric.unlimited ? '∞' : metric.limit.toLocaleString()}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                  style={{ width: metric.unlimited ? '100%' : `${Math.min(100, metric.percentage)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Two Minimal Plan Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        {plans.map((plan) => {
          const isCurrent = plan.planId === currentPlanId;
          const isPlanStandard = plan.planId === 'plan_standard';

          return (
            <div
              key={plan.planId}
              className={`bg-white rounded-xl border p-6 flex flex-col justify-between ${
                isPlanStandard ? 'border-blue-600' : 'border-slate-200'
              }`}
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">{plan.name}</h2>
                  <span className="text-xs font-medium text-slate-500">
                    {isCurrent ? 'Current plan' : isPlanStandard ? 'Recommended' : 'Starter'}
                  </span>
                </div>

                <p className="text-xs text-slate-500 mt-1">
                  {isPlanStandard
                    ? 'For growing shops needing unlimited sales & analytics'
                    : 'Essential POS & Khata register for daily sales'}
                </p>

                <div className="mt-4 pb-4 border-b border-slate-100">
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                      ৳{plan.price}
                    </span>
                    <span className="text-xs text-slate-500">/ {plan.billingPeriod}</span>
                  </div>
                  {isPlanStandard && (
                    <p className="mt-1.5 text-[11px] font-medium text-emerald-700">
                      ৩ মাসে ৳১০০ · ৬ মাসে ৳৩০০ · ১২ মাসে ৳৭০০ ছাড়
                    </p>
                  )}
                </div>

                <ul className="mt-4 space-y-2.5">
                  {plan.featureList.map((feat) => (
                    <li
                      key={feat.key}
                      className={`flex items-center gap-2.5 text-xs ${
                        feat.included ? 'text-slate-700' : 'text-slate-400'
                      }`}
                    >
                      {feat.included ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Minus className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                      )}
                      <span className={feat.included ? '' : 'line-through decoration-slate-300'}>
                        {feat.label}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100">
                {isCurrent ? (
                  isPlanStandard ? (
                    <button
                      type="button"
                      disabled={!canSubmitUpgrade}
                      onClick={openUpgradeModal}
                      className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Renew / Extend Plan
                    </button>
                  ) : (
                    <div className="w-full py-2.5 px-4 rounded-lg bg-slate-100 text-slate-600 text-xs font-medium text-center">
                      Active Plan
                    </div>
                  )
                ) : isPlanStandard ? (
                  <button
                    type="button"
                    disabled={!canSubmitUpgrade}
                    onClick={openUpgradeModal}
                    className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Upgrade to Standard
                  </button>
                ) : (
                  <div className="w-full py-2.5 px-4 rounded-lg border border-slate-200 text-slate-500 text-xs text-center">
                    Default fallback tier
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Collapsible Minimal Payment History */}
      <div className="border-t border-slate-200/80 pt-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowHistory((prev) => !prev)}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            {showHistory ? 'Hide payment history' : `Payment history (${payments.length})`}
          </button>
          {payments.some((p) => p.status === 'pending') && !showHistory && (
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              className="text-xs font-medium text-amber-700 hover:underline cursor-pointer"
            >
              Pending payment awaiting check
            </button>
          )}
        </div>

        {showHistory && (
          <div className="mt-3 bg-white rounded-xl border border-slate-200 overflow-hidden">
            {loadingPayments ? (
              <div className="py-6 text-center text-xs text-slate-400">Loading...</div>
            ) : payments.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">No payments submitted yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Date</th>
                      <th className="px-4 py-2.5 font-medium">Reference</th>
                      <th className="px-4 py-2.5 font-medium">Method</th>
                      <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                      <th className="px-4 py-2.5 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => {
                      const pid = p._id || p.id;
                      return (
                        <tr key={pid} className="hover:bg-slate-50/60">
                          <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                            {formatDate(p.submittedAt || p.createdAt)}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                            {p.transactionReference || p.transactionId}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{p.method}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            ৳{Number(p.amount || 0).toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {p.status === 'approved' ? (
                              <span className="text-emerald-700 font-medium">Approved</span>
                            ) : p.status === 'rejected' ? (
                              <span className="text-rose-600 font-medium">Rejected</span>
                            ) : (
                              <span className="inline-flex items-center gap-2">
                                <span className="text-amber-700 font-medium">Pending</span>
                                <button
                                  type="button"
                                  disabled={verifyingPaymentId === pid}
                                  onClick={() => handleVerifyPayment(pid)}
                                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer"
                                >
                                  {verifyingPaymentId === pid ? 'Checking...' : 'Check'}
                                </button>
                              </span>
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
        )}
      </div>

      {/* UPGRADE TO STANDARD MODAL */}
      {upgradeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl p-5 sm:p-6 shadow-xl border border-slate-200 w-full max-w-md max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                {isStandard ? 'Renew Standard Plan' : 'Upgrade to Standard'}
              </h3>
              <button
                type="button"
                onClick={() => setUpgradeModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleInitiateUpgrade} className="space-y-4 text-xs">
              <div className="py-2.5 px-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">
                    Standard (৳399 × {durationMonths} মাস)
                  </span>
                  <div className="flex items-baseline gap-2">
                    {durationDiscount > 0 && (
                      <span className="text-xs font-mono tabular-nums text-slate-400 line-through">
                        ৳{baseTotal.toLocaleString()}
                      </span>
                    )}
                    <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                      ৳{totalPayable.toLocaleString()}
                    </span>
                  </div>
                </div>
                {durationDiscount > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-emerald-700 font-medium">
                    <span>দীর্ঘমেয়াদী ছাড় ({durationMonths} মাস)</span>
                    <span className="font-mono tabular-nums">−৳{durationDiscount.toLocaleString()} ছাড়</span>
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1.5">Duration</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 3, 6, 12].map((m) => {
                    const disc = STANDARD_DURATION_DISCOUNTS[m] || 0;
                    const active = durationMonths === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDurationMonths(m)}
                        className={`py-2 px-1 rounded-lg border text-center cursor-pointer transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span className="block font-semibold text-xs leading-tight">{m}m</span>
                        <span
                          className={`block text-[10px] mt-0.5 font-mono tabular-nums leading-tight ${
                            active
                              ? 'text-blue-100'
                              : disc > 0
                              ? 'text-emerald-700 font-semibold'
                              : 'text-slate-400'
                          }`}
                        >
                          {disc > 0 ? `-৳${disc} ছাড়` : `৳${standardPrice}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1.5">Payment Method</label>
                <div className={`grid gap-1.5 ${isSslEnabled ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-4'}`}>
                  {[
                    ...(isSslEnabled ? ['SSLCommerz'] : []),
                    'bKash',
                    'Nagad',
                    'Rocket',
                    'Bank',
                  ].map((m) => {
                      const isLocked = LOCKED_PAYMENT_METHODS.has(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            if (!isLocked) setSelectedMethod(m);
                          }}
                          title={isLocked ? `${m} অ্যাকাউন্ট আপাতত লক করা আছে` : m}
                          className={`py-2 px-1 rounded-lg border text-center font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                            isLocked
                              ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-75'
                              : selectedMethod === m
                              ? 'border-blue-600 bg-blue-50 text-blue-700 cursor-pointer'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 cursor-pointer'
                          }`}
                        >
                          {isLocked && <Lock className="w-3 h-3 shrink-0" />}
                          <span>{m}</span>
                        </button>
                      );
                    })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500 flex items-center gap-1">
                  <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                  <span>আপাতত শুধুমাত্র bKash চালু আছে — Nagad, Rocket ও Bank অ্যাকাউন্ট লক করা।</span>
                </p>
              </div>

              {selectedMethod !== 'SSLCommerz' && (
                <>
                  <div className="p-3 rounded-lg bg-slate-900 text-white flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-slate-400 block">
                        bKash Personal (Send Money)
                      </span>
                      <span className="font-mono font-semibold text-sm text-white tabular-nums">
                        {BKASH_SEND_MONEY_NUMBER}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyNumber(BKASH_SEND_MONEY_NUMBER, 'num')}
                      className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-md text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedKey === 'num' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700 block mb-1">
                      Sender Phone <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      value={senderPhone}
                      onChange={(e) => setSenderPhone(e.target.value)}
                      placeholder="01700000000"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-slate-700 block mb-1">
                      Transaction ID (TrxID) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                      placeholder="e.g. 9J8K2LA19"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-semibold uppercase focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="text-xs font-medium text-slate-700 block mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Optional reference"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setUpgradeModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 font-medium hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {submitting
                      ? 'Processing...'
                      : selectedMethod === 'SSLCommerz'
                      ? `Pay ৳${totalPayable.toLocaleString()}`
                      : `Submit Payment (৳${totalPayable.toLocaleString()})`}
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
