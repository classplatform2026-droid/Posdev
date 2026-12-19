import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Store,
  CheckCircle2,
  Coins,
  RefreshCw,
  Plus,
  CreditCard,
  ArrowRight,
  Headphones,
  Megaphone,
  UserPlus,
  AlertTriangle,
  CalendarPlus,
  MessageCircle,
  BarChart3,
  Database,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';

interface AdminDashboardScreenProps {
  searchQuery?: string;
  onNavigateToShops: (shopId?: string, options?: { healthFilter?: string; statusFilter?: string }) => void;
  onCreateShop?: () => void;
  onNavigateToBilling: (subTab?: 'payments' | 'plans') => void;
  onNavigateToSupport: () => void;
  onNavigateToRequests?: () => void;
  onNavigateToVisitors?: () => void;
  onNavigateToAnalytics?: () => void;
  onNavigateToBackups?: () => void;
  onReviewPayment?: (payment: any) => void;
  onAddPayment?: () => void;
  onSendBroadcast?: () => void;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onAlertsChanged?: () => void;
}

export const AdminDashboardScreen: React.FC<AdminDashboardScreenProps> = ({
  searchQuery = '',
  onNavigateToShops,
  onCreateShop,
  onNavigateToBilling,
  onNavigateToSupport,
  onNavigateToRequests,
  onNavigateToVisitors,
  onNavigateToAnalytics,
  onNavigateToBackups,
  onReviewPayment,
  onAddPayment,
  onSendBroadcast,
  onShowToast,
  onAlertsChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [extendingId, setExtendingId] = useState<string | null>(null);
  const [stats, setStats] = useState<any>({
    totalShops: 0,
    totalShopsGrowth: '',
    activeShops: 0,
    paidActiveShops: 0,
    freeShops: 0,
    expiringSoonCount: 0,
    expiredCount: 0,
    renewalAlertsCount: 0,
    suspendedShops: 0,
    monthlyRevenueFormatted: '৳ 0',
    monthlyRevenueGrowth: '',
    pendingPayments: 0,
    openTickets: 0,
    pendingAccountRequests: 0,
    visitorsTodayCount: 0,
    totalVisitorsCount: 0,
    convertedVisitorsCount: 0,
  });
  const [recentShops, setRecentShops] = useState<any[]>([]);
  const [pendingPayments, setPendingPayments] = useState<any[]>([]);
  const [renewalQueue, setRenewalQueue] = useState<any[]>([]);

  const loadMetrics = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getAdminMetrics();
      if (!res) return;
      if (res.stats) setStats(res.stats);
      setRecentShops(res.recentShops || []);
      setPendingPayments(res.pendingPayments || []);
      setRenewalQueue(res.renewalQueue || []);
    } catch (err) {
      console.warn('Metrics notice:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMetrics();
    const unsubs = [
      subscribeToRealtimeEvent('ACCOUNT_REQUEST_CREATED', loadMetrics),
      subscribeToRealtimeEvent('ACCOUNT_REQUEST_UPDATED', loadMetrics),
      subscribeToRealtimeEvent('LANDING_VISITOR_UPDATED', loadMetrics),
      subscribeToRealtimeEvent('PAYMENT_SUBMITTED', loadMetrics),
      subscribeToRealtimeEvent('PAYMENT_STATUS_CHANGED', loadMetrics),
      subscribeToRealtimeEvent('TICKET_UPDATED', loadMetrics),
      subscribeToRealtimeEvent('STORE_STATUS_CHANGED', loadMetrics),
      subscribeToRealtimeEvent('STORE_UPDATED', loadMetrics),
    ];
    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [loadMetrics]);

  const handleQuickRenew = async (shop: any) => {
    const id = shop._id || shop.id;
    if (!id || extendingId) return;
    setExtendingId(id);
    try {
      const res = await api.adminExtendSubscription(id, 30);
      invalidateClientCache('/api/admin');
      onShowToast?.(res.message || `Extended "${shop.name}" by 30 days.`, 'success');
      await loadMetrics();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to renew subscription.', 'danger');
    } finally {
      setExtendingId(null);
    }
  };

  const filteredRenewals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return renewalQueue;
    return renewalQueue.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        s.ownerName?.toLowerCase().includes(q) ||
        s.phone?.includes(q)
    );
  }, [renewalQueue, searchQuery]);

  const filteredShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentShops;
    return recentShops.filter(
      (s) =>
        s.name?.toLowerCase().includes(q) ||
        s.owner?.toLowerCase().includes(q) ||
        s.plan?.toLowerCase().includes(q)
    );
  }, [recentShops, searchQuery]);

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pendingPayments;
    return pendingPayments.filter(
      (p) =>
        p.shop?.toLowerCase().includes(q) ||
        p.transactionId?.toLowerCase().includes(q) ||
        p.method?.toLowerCase().includes(q)
    );
  }, [pendingPayments, searchQuery]);

  const renewalCount = stats.renewalAlertsCount ?? renewalQueue.length;
  const expiredCount = stats.expiredCount ?? 0;
  const expiringCount = stats.expiringSoonCount ?? 0;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor shop health, expiring renewals, payment verification, and support queues
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (onCreateShop ? onCreateShop() : onNavigateToShops())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Shop</span>
          </button>

          {onAddPayment && (
            <button
              type="button"
              onClick={onAddPayment}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5 text-slate-500" />
              <span>Record Payment</span>
            </button>
          )}

          {onSendBroadcast && (
            <button
              type="button"
              onClick={onSendBroadcast}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Megaphone className="w-3.5 h-3.5 text-slate-500" />
              <span>Send Notice</span>
            </button>
          )}

          {onNavigateToAnalytics && (
            <button
              type="button"
              onClick={onNavigateToAnalytics}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
              <span>Analytics</span>
            </button>
          )}

          {onNavigateToBackups && (
            <button
              type="button"
              onClick={onNavigateToBackups}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5 text-slate-600" />
              <span>Backups</span>
            </button>
          )}

          <button
            type="button"
            onClick={loadMetrics}
            disabled={loading}
            className="p-2 bg-white hover:bg-slate-50 border border-slate-200/80 rounded-lg text-slate-500 hover:text-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh metrics"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* Unified 4-Column KPI Strip */}
      <div className="bg-white border border-slate-200/80 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
        <button
          type="button"
          onClick={() => onNavigateToShops(undefined, { healthFilter: 'all', statusFilter: 'all' })}
          className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Shops</span>
            <Store className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {(stats.totalShops || 0).toLocaleString()}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {stats.totalShopsGrowth || `${stats.activeShops || 0} active`} · {stats.suspendedShops || 0} suspended
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToShops(undefined, { healthFilter: 'paid_active', statusFilter: 'active' })}
          className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Paid Active</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {(stats.paidActiveShops || 0).toLocaleString()}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {stats.activeShops || 0} active · {stats.freeShops || 0} free plan
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToBilling('payments')}
          className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Monthly Revenue</span>
            <Coins className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums truncate">
            {stats.monthlyRevenueFormatted || '৳ 0'}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {stats.monthlyRevenueGrowth || 'Approved payments'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToShops(undefined, { healthFilter: 'needs_renewal', statusFilter: 'all' })}
          className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Expiring / Expired</span>
            <AlertTriangle
              className={`w-4 h-4 ${
                expiredCount > 0 ? 'text-rose-600' : renewalCount > 0 ? 'text-amber-600' : 'text-emerald-600'
              }`}
            />
          </div>
          <div
            className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
              expiredCount > 0 ? 'text-rose-600' : renewalCount > 0 ? 'text-amber-600' : 'text-slate-900'
            }`}
          >
            {renewalCount.toLocaleString()}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {expiringCount} expiring ≤7d · {expiredCount} expired
          </p>
        </button>
      </div>

      {/* Main Split Queues */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column (7 cols): Expiring & Overdue Renewals + Recent Shops */}
        <div className="lg:col-span-7 space-y-5">
          {/* Expiring & Overdue Renewals Queue */}
          <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Expiring & Overdue Renewals</h2>
                <p className="text-[11px] text-slate-500">
                  Shops expiring within 7 days or already expired — renew or remind in 1 click
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateToShops(undefined, { healthFilter: 'needs_renewal', statusFilter: 'all' })}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>View Queue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {loading && renewalQueue.length === 0 ? (
              <div className="divide-y divide-slate-100">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="px-5 py-3.5 flex items-center justify-between gap-3 animate-pulse">
                    <div className="space-y-1.5 flex-1">
                      <div className="h-3.5 w-40 bg-slate-100 rounded" />
                      <div className="h-3 w-56 bg-slate-100 rounded" />
                    </div>
                    <div className="h-7 w-28 bg-slate-100 rounded-lg" />
                  </div>
                ))}
              </div>
            ) : filteredRenewals.length === 0 ? (
              <div className="py-8 text-center px-4">
                <CheckCircle2 className="w-7 h-7 mx-auto mb-2 text-emerald-500" />
                <p className="text-xs font-semibold text-slate-700">No upcoming renewal alerts</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  All paid shop plans have more than 7 days of validity remaining.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredRenewals.slice(0, 6).map((shop) => {
                  const id = shop._id || shop.id;
                  const isExpired = shop.subscriptionHealth === 'expired';
                  const days = shop.daysRemaining;
                  const isBusy = extendingId === id;
                  return (
                    <div
                      key={id}
                      onClick={() => onNavigateToShops(id)}
                      className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-slate-900 truncate">{shop.name}</span>
                          <span
                            className={`text-[11px] font-mono font-semibold tabular-nums ${
                              isExpired ? 'text-rose-600' : 'text-amber-600'
                            }`}
                          >
                            {isExpired
                              ? days !== null && days < 0
                                ? `Expired ${Math.abs(days)}d ago`
                                : 'Expired'
                              : `${Math.max(1, days || 1)}d left`}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {shop.ownerName} · <span className="font-mono">{shop.phone}</span> · {shop.plan}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {shop.whatsappUrl && (
                          <a
                            href={shop.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold transition-colors whitespace-nowrap"
                          >
                            <MessageCircle className="w-3 h-3" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={Boolean(extendingId)}
                          onClick={() => handleQuickRenew(shop)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <CalendarPlus className="w-3 h-3" />
                          <span>{isBusy ? 'Renewing...' : '+30d Renew'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Shops Table */}
          <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Recent Shops</h2>
                <p className="text-[11px] text-slate-500">Select a shop to open its full control workspace</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateToShops(undefined, { healthFilter: 'all', statusFilter: 'all' })}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                <span>All Shops</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {filteredShops.length === 0 ? (
              <div className="py-10 text-center px-4">
                <Store className="w-7 h-7 mx-auto mb-2 text-slate-300" />
                <p className="text-xs font-semibold text-slate-600">No shops found</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Create a shop to get started.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500 bg-slate-50/50">
                      <th className="py-2.5 px-5">Shop</th>
                      <th className="py-2.5 px-3">Owner</th>
                      <th className="py-2.5 px-3">Plan</th>
                      <th className="py-2.5 px-5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredShops.map((s, idx) => (
                      <tr
                        key={s.id || idx}
                        onClick={() => onNavigateToShops(s.id)}
                        className="h-10 hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-5 font-semibold text-slate-900">{s.name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{s.owner}</td>
                        <td className="py-2.5 px-3 text-slate-700 font-medium">
                          <span>{s.plan}</span>
                          {s.subscriptionHealth === 'expiring_soon' && (
                            <span className="ml-1.5 text-[10px] font-mono text-amber-600">
                              ({Math.max(1, s.daysRemaining || 1)}d)
                            </span>
                          )}
                          {s.subscriptionHealth === 'expired' && (
                            <span className="ml-1.5 text-[10px] font-mono text-rose-600">(Expired)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-5 text-right">
                          <span
                            className={`text-[11px] font-semibold ${
                              s.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {s.status === 'active' ? 'Active' : 'Suspended'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right Column (5 cols): Pending Approvals, Requests & Support */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Pending Payment Approvals</h2>
                <p className="text-[11px] text-slate-500">Verify TrxID to activate subscriptions</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateToBilling('payments')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                <span>Billing</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {filteredPayments.length === 0 ? (
              <div className="py-9 text-center px-4">
                <CheckCircle2 className="w-7 h-7 mx-auto mb-2 text-emerald-500" />
                <p className="text-xs font-semibold text-slate-700">No pending approvals</p>
                <p className="text-[11px] text-slate-400 mt-0.5">All submitted payments are reviewed.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredPayments.map((p, idx) => (
                  <div
                    key={p.id || idx}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">{p.shop}</p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {p.amount} · {p.method} · {p.transactionId || 'N/A'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (onReviewPayment) {
                          onReviewPayment(p);
                        } else {
                          onNavigateToBilling('payments');
                        }
                      }}
                      className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0"
                    >
                      Review
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {onNavigateToRequests && (
            <div className="bg-white border border-slate-200/80 rounded-xl p-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    (stats.pendingAccountRequests || 0) > 0
                      ? 'bg-amber-50 text-amber-600'
                      : 'bg-blue-50 text-blue-600'
                  }`}
                >
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">Free & Demo Requests</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    <span className="font-mono tabular-nums font-semibold text-slate-700">
                      {stats.pendingAccountRequests || 0}
                    </span>{' '}
                    pending ·{' '}
                    <span className="font-mono tabular-nums font-semibold text-slate-700">
                      {stats.visitorsTodayCount || 0}
                    </span>{' '}
                    visits today ({(stats.totalVisitorsCount || 0).toLocaleString()} total)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onNavigateToVisitors && (
                  <button
                    type="button"
                    onClick={onNavigateToVisitors}
                    className="px-3 py-1.5 border border-slate-200/80 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Visitors
                  </button>
                )}
                <button
                  type="button"
                  onClick={onNavigateToRequests}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Manage
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200/80 rounded-xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-semibold text-slate-900">Support Helpdesk</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  <span className="font-mono tabular-nums font-semibold text-slate-700">
                    {stats.openTickets || 0}
                  </span>{' '}
                  open tickets waiting for response
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onNavigateToSupport}
              className="px-3 py-1.5 border border-slate-200/80 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              Open Inbox
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
