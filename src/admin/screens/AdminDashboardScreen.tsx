import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Store,
  CheckCircle2,
  Coins,
  Clock,
  RefreshCw,
  Plus,
  CreditCard,
  ArrowRight,
  Headphones,
  Megaphone,
  UserPlus,
} from 'lucide-react';
import { api } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';

interface AdminDashboardScreenProps {
  searchQuery?: string;
  onNavigateToShops: (shopId?: string) => void;
  onCreateShop?: () => void;
  onNavigateToBilling: (subTab?: 'payments' | 'plans') => void;
  onNavigateToSupport: () => void;
  onNavigateToRequests?: () => void;
  onReviewPayment?: (payment: any) => void;
  onAddPayment?: () => void;
  onSendBroadcast?: () => void;
}

export const AdminDashboardScreen: React.FC<AdminDashboardScreenProps> = ({
  searchQuery = '',
  onNavigateToShops,
  onCreateShop,
  onNavigateToBilling,
  onNavigateToSupport,
  onNavigateToRequests,
  onReviewPayment,
  onAddPayment,
  onSendBroadcast,
}) => {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>({
    totalShops: 0,
    activeShops: 0,
    suspendedShops: 0,
    monthlyRevenueFormatted: '৳ 0',
    pendingPayments: 0,
    openTickets: 0,
    pendingAccountRequests: 0,
  });
  const [recentShops, setRecentShops] = useState<any[]>([]);
  const [pendingPayments, setPendingPayments] = useState<any[]>([]);

  const loadMetrics = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getAdminMetrics();
      if (!res) return;
      if (res.stats) setStats(res.stats);
      setRecentShops(res.recentShops || []);
      setPendingPayments(res.pendingPayments || []);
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
      subscribeToRealtimeEvent('PAYMENT_SUBMITTED', loadMetrics),
      subscribeToRealtimeEvent('PAYMENT_STATUS_CHANGED', loadMetrics),
      subscribeToRealtimeEvent('TICKET_UPDATED', loadMetrics),
      subscribeToRealtimeEvent('STORE_STATUS_CHANGED', loadMetrics),
    ];
    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [loadMetrics]);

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

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Dashboard
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Overview of registered shops, subscription billing, and support activity
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (onCreateShop ? onCreateShop() : onNavigateToShops())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Shop</span>
          </button>

          {onAddPayment && (
            <button
              type="button"
              onClick={onAddPayment}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5 text-slate-500" />
              <span>Record Payment</span>
            </button>
          )}

          {onSendBroadcast && (
            <button
              type="button"
              onClick={onSendBroadcast}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              <Megaphone className="w-3.5 h-3.5 text-slate-500" />
              <span>Send Notice</span>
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
          onClick={() => onNavigateToShops()}
          className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Shops</span>
            <Store className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {(stats.totalShops || 0).toLocaleString()}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            {stats.suspendedShops || 0} suspended
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToShops()}
          className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Active Shops</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {(stats.activeShops || 0).toLocaleString()}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Operating on platform
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateToBilling('payments')}
          className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Billing Revenue</span>
            <Coins className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums truncate">
            {stats.monthlyRevenueFormatted || '৳ 0'}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Approved subscriptions
          </p>
        </button>

        {(() => {
          const pendingPaymentsCount =
            typeof stats.pendingPayments === 'number' ? stats.pendingPayments : pendingPayments.length;
          return (
            <button
              type="button"
              onClick={() =>
                (stats.pendingAccountRequests || 0) > 0 && onNavigateToRequests
                  ? onNavigateToRequests()
                  : pendingPaymentsCount > 0
                    ? onNavigateToBilling('payments')
                    : onNavigateToSupport()
              }
              className="p-4 sm:p-5 text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Needs Attention</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {pendingPaymentsCount + (stats.openTickets || 0) + (stats.pendingAccountRequests || 0)}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                {stats.pendingAccountRequests || 0} requests · {pendingPaymentsCount} payments · {stats.openTickets || 0} tickets
              </p>
            </button>
          );
        })()}
      </div>

      {/* Main Split Queues */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Shops Table (7 cols) */}
        <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Recent Shops</h2>
              <p className="text-[11px] text-slate-500">Select a shop to open its full control workspace</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToShops()}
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
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-5 font-semibold text-slate-900">{s.name}</td>
                      <td className="py-3 px-3 text-slate-600">{s.owner}</td>
                      <td className="py-3 px-3 text-slate-700 font-medium">{s.plan}</td>
                      <td className="py-3 px-5 text-right">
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

        {/* Right Column: Pending Approvals & Support Summary (5 cols) */}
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
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${(stats.pendingAccountRequests || 0) > 0 ? 'bg-amber-50 text-amber-600' : 'bg-blue-50 text-blue-600'}`}>
                  <UserPlus className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">Free & Demo Requests</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    <span className="font-mono tabular-nums font-semibold text-slate-700">
                      {stats.pendingAccountRequests || 0}
                    </span>{' '}
                    pending landing page requests
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onNavigateToRequests}
                className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0"
              >
                Manage
              </button>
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
