import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Coins,
  RefreshCw,
  AlertTriangle,
  Clock,
  Trophy,
  Download,
  MessageCircle,
  ShoppingBag,
  Store,
  Users,
  ShieldAlert,
  ArrowUpRight,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { usePos } from '../../context/PosContext';
import { AdminAnalyticsResponse } from '../types';

interface AdminAnalyticsScreenProps {
  searchQuery?: string;
  onNavigateToShop: (shopId: string) => void;
  onSwitchToOwnerPos?: () => void;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
}

function formatMoney(val: number): string {
  return `৳ ${Math.round(Number(val) || 0).toLocaleString('en-US')}`;
}

function formatRelativeDate(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const str = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]) {
  const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const REASON_LABELS: Record<string, { label: string; cls: string }> = {
  expired: { label: 'Expired', cls: 'text-rose-700 bg-rose-50 border-rose-200' },
  expiring_soon: { label: 'Expiring Soon', cls: 'text-amber-700 bg-amber-50 border-amber-200' },
  suspended: { label: 'Suspended', cls: 'text-slate-700 bg-slate-100 border-slate-200' },
  downgraded: { label: 'Downgraded', cls: 'text-orange-700 bg-orange-50 border-orange-200' },
};

export const AdminAnalyticsScreen: React.FC<AdminAnalyticsScreenProps> = ({
  searchQuery = '',
  onNavigateToShop,
  onSwitchToOwnerPos,
  onShowToast,
}) => {
  const { impersonateStore } = usePos();
  const [months, setMonths] = useState<6 | 12>(6);
  const [salesRange, setSalesRange] = useState<'30d' | 'month' | 'all'>('30d');
  const [inactiveDays, setInactiveDays] = useState<number>(7);
  const [data, setData] = useState<AdminAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);
  const [alertTab, setAlertTab] = useState<'inactive' | 'churn'>('inactive');
  const [openingPosId, setOpeningPosId] = useState<string | null>(null);

  const loadAnalytics = useCallback(
    async (forceRefresh = false) => {
      try {
        setLoading(true);
        setError(null);
        if (forceRefresh) {
          invalidateClientCache('/api/admin/analytics');
        }
        const res = await api.getAdminAnalytics({ months, salesRange, inactiveDays });
        if (res && res.revenue) {
          setData(res as AdminAnalyticsResponse);
        }
      } catch (err: any) {
        setError(err?.message || 'অ্যানালিটিক্স ডেটা লোড করতে সমস্যা হয়েছে।');
      } finally {
        setLoading(false);
      }
    },
    [months, salesRange, inactiveDays]
  );

  useEffect(() => {
    loadAnalytics(false);
  }, [loadAnalytics]);

  const handleOpenStorePos = async (storeId: string, name: string) => {
    if (openingPosId) return;
    setOpeningPosId(storeId);
    try {
      const ok = await impersonateStore(storeId);
      if (ok) {
        onShowToast?.(`Entered "${name}" POS as Admin.`, 'success');
        onSwitchToOwnerPos?.();
      } else {
        onShowToast?.('Could not open store POS.', 'danger');
      }
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to open store POS.', 'danger');
    } finally {
      setOpeningPosId(null);
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredTopShops = useMemo(() => {
    const list = data?.sales.topShops || [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.storeType.toLowerCase().includes(q)
    );
  }, [data, q]);

  const filteredInactiveShops = useMemo(() => {
    const list = data?.activity.inactiveShops || [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
    );
  }, [data, q]);

  const filteredAtRiskShops = useMemo(() => {
    const list = data?.churn.atRiskShops || [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
    );
  }, [data, q]);

  const maxMonthlyRevenue = useMemo(() => {
    const vals = (data?.revenue.monthlySeries || []).map((m) => m.collectedRevenue);
    return Math.max(1, ...vals);
  }, [data]);

  const hoveredMonth = useMemo(() => {
    if (!hoveredMonthKey || !data) return null;
    return data.revenue.monthlySeries.find((m) => m.monthKey === hoveredMonthKey) || null;
  }, [hoveredMonthKey, data]);

  const handleExportTopShopsCsv = () => {
    if (!data) return;
    const rows = filteredTopShops.map((s) => [
      s.rank,
      s.name,
      s.branch,
      s.ownerName,
      s.phone,
      s.storeType,
      s.plan,
      s.status,
      s.ordersCount,
      s.totalSales,
      s.avgOrderValue,
      `${s.sharePercent}%`,
      formatRelativeDate(s.lastSaleAt),
    ]);
    downloadCsvFile(
      `shoppos-top-shops-${salesRange}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Rank',
        'Shop Name',
        'Branch',
        'Owner',
        'Phone',
        'Type',
        'Plan',
        'Status',
        'Orders',
        'Total Sales (BDT)',
        'Avg Order Value (BDT)',
        'GMV Share',
        'Last Sale',
      ],
      rows
    );
    onShowToast?.('Top selling shops CSV exported.', 'success');
  };

  const handleExportInactiveCsv = () => {
    if (!data) return;
    const rows = filteredInactiveShops.map((s) => [
      s.name,
      s.ownerName,
      s.phone,
      s.plan,
      s.status,
      s.neverLoggedIn ? 'Never' : `${s.daysInactive} days`,
      formatRelativeDate(s.lastLoginAt),
      formatRelativeDate(s.lastSaleAt),
    ]);
    downloadCsvFile(
      `shoppos-inactive-shops-${inactiveDays}d-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Shop Name', 'Owner', 'Phone', 'Plan', 'Status', 'Inactive Duration', 'Last Login', 'Last Sale'],
      rows
    );
    onShowToast?.('Inactive shops CSV exported.', 'success');
  };

  const momPositive = (data?.revenue.momGrowthPercent ?? 0) >= 0;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Revenue & Activity Analytics
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            MRR, churn rate, inactive shop alerts, and top-selling stores across the platform.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
            {([6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMonths(m)}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  months === m ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {m}M
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadAnalytics(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadAnalytics(true)}
            className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-semibold hover:bg-rose-100 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* MRR */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Current MRR</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Coins className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading && !data ? '...' : formatMoney(data?.revenue.mrr || 0)}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
            <span>ARR: {formatMoney(data?.revenue.arr || 0)}</span>
            <span>ARPU: {formatMoney(data?.revenue.arpu || 0)}</span>
          </div>
        </div>

        {/* Collected Revenue */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">This Month Revenue</span>
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                momPositive ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
              }`}
            >
              {momPositive ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading && !data ? '...' : formatMoney(data?.revenue.thisMonthCollected || 0)}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
            <span className={momPositive ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
              {momPositive ? '+' : ''}
              {data?.revenue.momGrowthPercent ?? 0}% MoM
            </span>
            <span className="text-slate-500">
              {months}M: {formatMoney(data?.revenue.rangeCollected || 0)}
            </span>
          </div>
        </div>

        {/* Paid Churn Rate */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Paid Churn Rate</span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading && !data ? '...' : `${data?.churn.paidChurnRate ?? 0}%`}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
            <span className="text-emerald-700 font-semibold">
              Retention: {data?.churn.retentionRate ?? 100}%
            </span>
            <span>{data?.churn.churnedPaidLast30d ?? 0} churned (30d)</span>
          </div>
        </div>

        {/* Inactive Shops */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Inactive Shops (7d+)</span>
            <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {loading && !data ? '...' : data?.activity.inactive7dCount ?? 0}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
            <span className="text-amber-700 font-semibold">
              {data?.activity.neverLoggedInCount ?? 0} never logged in
            </span>
            <span>{data?.activity.active7dCount ?? 0} active</span>
          </div>
        </div>
      </div>

      {/* Revenue Chart & Subscription Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Monthly Revenue Bar Chart */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/80 p-5 flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Monthly Revenue & Growth</h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Approved subscription collections over the last {months} months (Dhaka time).
              </p>
            </div>

            {hoveredMonth ? (
              <div className="text-right font-mono tabular-nums text-[11px]">
                <div className="font-bold text-slate-900">
                  {hoveredMonth.label}: {formatMoney(hoveredMonth.collectedRevenue)}
                </div>
                <div className="text-slate-500">
                  {hoveredMonth.paymentsCount} payments · +{hoveredMonth.newShops} shops · {hoveredMonth.churnedShops} churn
                </div>
              </div>
            ) : (
              <div className="text-right font-mono tabular-nums text-[11px]">
                <div className="font-bold text-slate-900">
                  Total Collected: {formatMoney(data?.revenue.totalCollected || 0)}
                </div>
                <div className="text-slate-500">Hover any month for details</div>
              </div>
            )}
          </div>

          <div className="flex-1 pt-6 pb-2">
            {!data || data.revenue.monthlySeries.length === 0 ? (
              <div className="h-52 flex items-center justify-center text-xs text-slate-400">
                No revenue data yet.
              </div>
            ) : (
              <div className="h-56 flex items-end justify-between gap-2 sm:gap-3 px-1">
                {data.revenue.monthlySeries.map((bucket) => {
                  const pct =
                    bucket.collectedRevenue > 0
                      ? Math.max(6, Math.round((bucket.collectedRevenue / maxMonthlyRevenue) * 100))
                      : 0;
                  const isHovered = hoveredMonthKey === bucket.monthKey;
                  const isCurrent = bucket.monthKey === data.revenue.monthlySeries[data.revenue.monthlySeries.length - 1]?.monthKey;

                  return (
                    <div
                      key={bucket.monthKey}
                      onMouseEnter={() => setHoveredMonthKey(bucket.monthKey)}
                      onMouseLeave={() => setHoveredMonthKey(null)}
                      className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer"
                    >
                      <span
                        className={`text-[10px] font-mono tabular-nums truncate max-w-full transition-colors ${
                          isHovered || isCurrent ? 'text-slate-900 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {bucket.collectedRevenue > 0
                          ? `৳${bucket.collectedRevenue >= 1000 ? `${(bucket.collectedRevenue / 1000).toFixed(1)}k` : bucket.collectedRevenue}`
                          : '0'}
                      </span>

                      <div className="w-full max-w-[44px] h-40 bg-slate-100/80 rounded-t-lg flex items-end overflow-hidden">
                        {pct > 0 ? (
                          <div
                            style={{ height: `${pct}%` }}
                            className={`w-full rounded-t-lg transition-all duration-300 ${
                              isCurrent
                                ? 'bg-blue-600'
                                : isHovered
                                  ? 'bg-blue-500'
                                  : 'bg-blue-300 group-hover:bg-blue-500'
                            }`}
                          />
                        ) : (
                          <div className="w-full h-[2px] bg-slate-200" />
                        )}
                      </div>

                      <span className="text-[10px] font-medium text-slate-500 truncate max-w-full">
                        {bucket.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600" />
                <span>Current month</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-300" />
                <span>Previous months</span>
              </span>
            </div>
            <span className="font-mono tabular-nums">
              Prev month: {formatMoney(data?.revenue.prevMonthCollected || 0)}
            </span>
          </div>
        </div>

        {/* Right Side: Churn Breakdown & Payment Methods */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-3.5">
            <h2 className="text-sm font-bold text-slate-900">Subscription & Churn Health</h2>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Paid Active Shops</span>
                <span className="font-mono tabular-nums font-bold text-emerald-700">
                  {data?.churn.paidActiveShops ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Free Plan Shops</span>
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  {data?.churn.freeShops ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Expiring Within 7d</span>
                <span className="font-mono tabular-nums font-semibold text-amber-700">
                  {data?.churn.expiringSoonShops ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Expired Paid</span>
                <span className="font-mono tabular-nums font-semibold text-rose-600">
                  {data?.churn.expiredPaidShops ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-slate-100">
                <span className="text-slate-600">Downgraded to Free</span>
                <span className="font-mono tabular-nums font-semibold text-orange-600">
                  {data?.churn.downgradedShops ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-600">Suspended Shops</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  {data?.churn.suspendedShops ?? 0}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Revenue by Payment Method</h2>
            {!data || data.revenue.byMethod.length === 0 ? (
              <p className="text-xs text-slate-400 py-3">No approved payments yet.</p>
            ) : (
              <div className="space-y-3">
                {data.revenue.byMethod.map((m) => (
                  <div key={m.method} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">
                        {m.method}{' '}
                        <span className="text-[11px] font-normal text-slate-400">({m.count})</span>
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatMoney(m.amount)}{' '}
                        <span className="text-slate-400 font-normal">({m.sharePercent}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        style={{ width: `${Math.max(3, m.sharePercent)}%` }}
                        className="h-full rounded-full bg-blue-600"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Top Selling Shops Report */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-9 bg-white rounded-xl border border-slate-200/80 overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                <Trophy className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Top Selling Shops Report</h2>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  GMV: {formatMoney(data?.sales.platformTotalSales || 0)} · {data?.sales.platformTotalOrders ?? 0} orders · AOV: {formatMoney(data?.sales.avgOrderValue || 0)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                {(
                  [
                    { key: '30d', label: '30 Days' },
                    { key: 'month', label: 'This Month' },
                    { key: 'all', label: 'All Time' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSalesRange(opt.key)}
                    className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                      salesRange === opt.key ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportTopShopsCsv}
                disabled={!data || filteredTopShops.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {filteredTopShops.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No sales records found for this filter.
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredTopShops.map((shop) => (
                  <div key={shop.storeId} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-mono font-bold text-slate-400">#{shop.rank}</span>
                          <span className="text-sm font-bold text-slate-900 truncate">{shop.name}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 capitalize">
                          {shop.ownerName} · {shop.storeType} · {shop.plan}
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-sm font-bold text-slate-900">{formatMoney(shop.totalSales)}</div>
                        <div className="text-[10px] text-slate-500">{shop.ordersCount} orders</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono tabular-nums text-slate-500">
                        Share: {shop.sharePercent}% · AOV: {formatMoney(shop.avgOrderValue)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenStorePos(shop.storeId, shop.name)}
                          disabled={Boolean(openingPosId)}
                          className="px-2 py-1 text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-lg cursor-pointer"
                        >
                          {openingPosId === shop.storeId ? '...' : 'POS'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigateToShop(shop.storeId)}
                          className="px-2 py-1 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded-lg cursor-pointer"
                        >
                          Manage
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 font-medium text-[11px]">
                    <tr>
                      <th className="py-2.5 px-4 w-12">Rank</th>
                      <th className="py-2.5 px-3">Shop & Owner</th>
                      <th className="py-2.5 px-3">Plan</th>
                      <th className="py-2.5 px-3 text-right">Orders</th>
                      <th className="py-2.5 px-3 text-right">Total Sales</th>
                      <th className="py-2.5 px-3 text-right">Avg Order</th>
                      <th className="py-2.5 px-3 w-36">Share</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTopShops.map((shop) => (
                      <tr key={shop.storeId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-500">
                          {shop.rank === 1 ? (
                            <span className="text-amber-600">#1</span>
                          ) : (
                            `#${shop.rank}`
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{shop.name}</div>
                          <div className="text-[11px] text-slate-500 capitalize">
                            {shop.ownerName} · {shop.storeType}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-medium text-slate-700">{shop.plan}</span>
                          {shop.status === 'suspended' && (
                            <span className="block text-[10px] font-semibold text-rose-600">Suspended</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {shop.ordersCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatMoney(shop.totalSales)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {formatMoney(shop.avgOrderValue)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                style={{ width: `${Math.min(100, Math.max(shop.totalSales > 0 ? 3 : 0, shop.sharePercent))}%` }}
                                className="h-full rounded-full bg-blue-600"
                              />
                            </div>
                            <span className="font-mono tabular-nums text-[11px] text-slate-500 w-10 text-right">
                              {shop.sharePercent}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenStorePos(shop.storeId, shop.name)}
                              disabled={Boolean(openingPosId)}
                              className="px-2 py-1 text-[11px] font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg cursor-pointer disabled:opacity-50"
                            >
                              {openingPosId === shop.storeId ? '...' : 'POS'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateToShop(shop.storeId)}
                              className="px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                            >
                              Manage
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Store Type Breakdown */}
        <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200/80 p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-slate-400" />
            <h2 className="text-sm font-bold text-slate-900">By Store Category</h2>
          </div>

          {!data || data.sales.byStoreType.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No store categories yet.</p>
          ) : (
            <div className="space-y-3">
              {data.sales.byStoreType.map((cat) => (
                <div key={cat.storeType} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 capitalize">
                      {cat.storeType}{' '}
                      <span className="text-[11px] font-normal text-slate-400">
                        ({cat.shopsCount})
                      </span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {cat.sharePercent}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(cat.totalSales > 0 ? 3 : 0, cat.sharePercent)}%` }}
                      className="h-full rounded-full bg-emerald-600"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                    <span>{formatMoney(cat.totalSales)}</span>
                    <span>{cat.ordersCount} orders</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Inactive Shops Alert & Churn Risk Panel */}
      <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAlertTab('inactive')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                alertTab === 'inactive'
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'text-slate-600 hover:bg-slate-50 border border-transparent'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Inactive Shops Alert</span>
              <span className="font-mono tabular-nums text-[11px] opacity-80">
                ({filteredInactiveShops.length})
              </span>
            </button>

            <button
              type="button"
              onClick={() => setAlertTab('churn')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                alertTab === 'churn'
                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                  : 'text-slate-600 hover:bg-slate-50 border border-transparent'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>At-Risk & Churned</span>
              <span className="font-mono tabular-nums text-[11px] opacity-80">
                ({filteredAtRiskShops.length})
              </span>
            </button>
          </div>

          {alertTab === 'inactive' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                {[3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setInactiveDays(d)}
                    className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                      inactiveDays === d ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    {d}d+
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleExportInactiveCsv}
                disabled={!data || filteredInactiveShops.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          )}
        </div>

        {alertTab === 'inactive' ? (
          filteredInactiveShops.length === 0 ? (
            <div className="p-10 text-center space-y-1">
              <Users className="w-6 h-6 text-emerald-500 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                Great! No shops have been inactive for {inactiveDays}+ days.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 font-medium text-[11px]">
                  <tr>
                    <th className="py-2.5 px-4">Shop & Owner</th>
                    <th className="py-2.5 px-3">Plan & Status</th>
                    <th className="py-2.5 px-3">Last Login</th>
                    <th className="py-2.5 px-3">Last Sale</th>
                    <th className="py-2.5 px-3">Inactive For</th>
                    <th className="py-2.5 px-4 text-right">Follow-up Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInactiveShops.map((shop) => (
                    <tr key={shop.storeId} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{shop.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {shop.ownerName} · <span className="font-mono tabular-nums">{shop.phone || '—'}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-medium text-slate-700">{shop.plan}</span>
                        {shop.status === 'suspended' && (
                          <span className="ml-1.5 text-[10px] font-semibold text-rose-600">Suspended</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                        {shop.neverLoggedIn ? (
                          <span className="text-rose-600 font-semibold">Never</span>
                        ) : (
                          formatRelativeDate(shop.lastLoginAt)
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                        {formatRelativeDate(shop.lastSaleAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-mono tabular-nums font-semibold ${
                            shop.neverLoggedIn || (shop.daysInactive ?? 0) >= 30
                              ? 'text-rose-700 bg-rose-50 border-rose-200'
                              : (shop.daysInactive ?? 0) >= 14
                                ? 'text-orange-700 bg-orange-50 border-orange-200'
                                : 'text-amber-700 bg-amber-50 border-amber-200'
                          }`}
                        >
                          {shop.neverLoggedIn
                            ? `No login (${shop.daysSinceCreated}d)`
                            : `${shop.daysInactive} days`}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {shop.whatsappUrl && (
                            <a
                              href={shop.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WA</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenStorePos(shop.storeId, shop.name)}
                            disabled={Boolean(openingPosId)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <ShoppingBag className="w-3 h-3" />
                            <span>{openingPosId === shop.storeId ? '...' : 'POS'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigateToShop(shop.storeId)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <span>Manage</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredAtRiskShops.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No at-risk or churned shops found right now.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 font-medium text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Shop & Owner</th>
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3">Risk Reason</th>
                  <th className="py-2.5 px-3">Date / Remaining</th>
                  <th className="py-2.5 px-4 text-right">Follow-up Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAtRiskShops.map((shop) => {
                  const badge = REASON_LABELS[shop.reason] || REASON_LABELS.expired;
                  return (
                    <tr key={`${shop.storeId}-${shop.reason}`} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{shop.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {shop.ownerName} · <span className="font-mono tabular-nums">{shop.phone || '—'}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-700">{shop.plan}</td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                        {shop.reason === 'expiring_soon' && typeof shop.daysRemaining === 'number'
                          ? `${Math.max(1, shop.daysRemaining)}d left`
                          : formatRelativeDate(shop.eventDate)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {shop.whatsappUrl && (
                            <a
                              href={shop.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WA</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenStorePos(shop.storeId, shop.name)}
                            disabled={Boolean(openingPosId)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <ShoppingBag className="w-3 h-3" />
                            <span>{openingPosId === shop.storeId ? '...' : 'POS'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigateToShop(shop.storeId)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <span>Manage</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
