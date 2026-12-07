import React, { useState, useMemo } from 'react';
import {
  Receipt,
  Search,
  Printer,
  RotateCcw,
  AlertCircle,
  X,
  Download,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { PaymentMethod, Sale } from '../types';

function buildSmoothSparkPaths(
  values: number[],
  width = 104,
  height = 32,
  padTop = 4,
  padBottom = 4,
  padX = 2
): { linePath: string; areaPath: string } {
  const baselineY = height - padBottom;
  const usableHeight = Math.max(1, baselineY - padTop);
  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);
  const range = Math.max(1, maxVal - minVal);
  const n = values.length;

  if (n === 0) {
    return {
      linePath: `M ${padX} ${baselineY} L ${width - padX} ${baselineY}`,
      areaPath: `M ${padX} ${baselineY} L ${width - padX} ${baselineY} Z`,
    };
  }

  const usableWidth = Math.max(1, width - padX * 2);
  const coords = values.map((v, i) => {
    const x = n === 1 ? width / 2 : padX + (i / (n - 1)) * usableWidth;
    const normalized = (v - minVal) / range;
    const y = baselineY - normalized * usableHeight;
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  });

  if (coords.length === 1) {
    const p = coords[0];
    return {
      linePath: `M ${padX} ${p.y} L ${width - padX} ${p.y}`,
      areaPath: `M ${padX} ${baselineY} L ${padX} ${p.y} L ${width - padX} ${p.y} L ${width - padX} ${baselineY} Z`,
    };
  }

  let linePath = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const curr = coords[i];
    const next = coords[i + 1];
    const midX = Number(((curr.x + next.x) / 2).toFixed(2));
    linePath += ` C ${midX} ${curr.y}, ${midX} ${next.y}, ${next.x} ${next.y}`;
  }

  const last = coords[coords.length - 1];
  const first = coords[0];
  const areaPath = `${linePath} L ${last.x} ${baselineY} L ${first.x} ${baselineY} Z`;

  return { linePath, areaPath };
}

interface SparklineProps {
  values: number[];
  strokeColor: string;
  gradientId: string;
}

const MiniSparkline: React.FC<SparklineProps> = ({ values, strokeColor, gradientId }) => {
  const { linePath, areaPath } = useMemo(
    () => buildSmoothSparkPaths(values, 104, 32, 4, 4, 2),
    [values]
  );

  return (
    <svg
      viewBox="0 0 104 32"
      className="w-20 h-7 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.2" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

export const SalesScreen: React.FC = () => {
  const {
    sales,
    products,
    storeInfo,
    setSelectedSaleForReceipt,
    refundSale,
    pendingOfflineCount,
    isSyncing,
    syncOfflineNow,
  } = usePos();

  const [activeTab, setActiveTab] = useState<'today' | 'previous'>('today');
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'All' | PaymentMethod>('All');
  const [saleToRefund, setSaleToRefund] = useState<Sale | null>(null);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [isRefunding, setIsRefunding] = useState(false);

  const todayDateString = new Date().toDateString();

  const productCostMap = useMemo(() => {
    const map = new Map<string, number>();
    (products || []).forEach((p) => {
      map.set(p.id, typeof p.costPrice === 'number' && p.costPrice >= 0 ? p.costPrice : 0);
    });
    return map;
  }, [products]);

  const getSaleProfit = (sale: Sale) => {
    if (!sale.items || sale.items.length === 0) return 0;
    let profit = 0;
    sale.items.forEach((item) => {
      const cost =
        typeof item.costPrice === 'number' && item.costPrice >= 0
          ? item.costPrice
          : (productCostMap.get(item.productId) ?? 0);
      profit += (item.unitPrice - cost) * (item.quantity || 1);
    });
    if (sale.discountAmount) {
      profit -= sale.discountAmount;
    }
    return Math.round(profit);
  };

  const getSaleCost = (sale: Sale) => {
    if (!sale.items || sale.items.length === 0) return 0;
    let cost = 0;
    sale.items.forEach((item) => {
      const itemCost =
        typeof item.costPrice === 'number' && item.costPrice >= 0
          ? item.costPrice
          : (productCostMap.get(item.productId) ?? 0);
      cost += itemCost * (item.quantity || 1);
    });
    return Math.round(cost);
  };

  const filteredSales = useMemo(() => {
    return sales.filter((s) => {
      const isToday = new Date(s.createdAt).toDateString() === todayDateString;
      const tabMatch = activeTab === 'today' ? isToday : !isToday;
      const q = search.toLowerCase();
      const queryMatch =
        !search ||
        s.invoiceNo.toLowerCase().includes(q) ||
        (s.customerName && s.customerName.toLowerCase().includes(q)) ||
        (s.customerPhone && s.customerPhone.includes(search));
      const paymentMatch = paymentFilter === 'All' || s.paymentMethod === paymentFilter;
      return tabMatch && queryMatch && paymentMatch;
    });
  }, [sales, activeTab, search, paymentFilter, todayDateString]);

  const completedFilteredSales = useMemo(
    () => filteredSales.filter((s) => s.status === 'completed'),
    [filteredSales]
  );

  const refundedCount = useMemo(
    () => filteredSales.filter((s) => s.status === 'refunded').length,
    [filteredSales]
  );

  const currentSalesTotal = useMemo(
    () => completedFilteredSales.reduce((sum, s) => sum + s.total, 0),
    [completedFilteredSales]
  );

  const currentSalesProfit = useMemo(
    () => completedFilteredSales.reduce((sum, s) => sum + getSaleProfit(s), 0),
    [completedFilteredSales, productCostMap]
  );

  const netSalesRevenue = useMemo(
    () =>
      completedFilteredSales.reduce(
        (acc, s) => acc + Math.max(0, (s.total || 0) - (s.taxAmount || 0)),
        0
      ),
    [completedFilteredSales]
  );

  const profitMarginPercent = useMemo(() => {
    if (netSalesRevenue <= 0) return 0;
    return Math.round((currentSalesProfit / netSalesRevenue) * 100);
  }, [currentSalesProfit, netSalesRevenue]);

  const completedCount = completedFilteredSales.length;

  const averageOrderValue = useMemo(
    () => (completedCount > 0 ? Math.round(currentSalesTotal / completedCount) : 0),
    [currentSalesTotal, completedCount]
  );

  const totalItemsSold = useMemo(
    () =>
      completedFilteredSales.reduce(
        (sum, s) =>
          sum + (s.items || []).reduce((itemAcc, item) => itemAcc + (item.quantity || 1), 0),
        0
      ),
    [completedFilteredSales]
  );

  const paymentSummary = useMemo(() => {
    let cash = 0;
    let digital = 0;
    let due = 0;

    completedFilteredSales.forEach((s) => {
      const amt = s.total || 0;
      if (s.paymentMethod === 'Due') {
        due += amt;
      } else if (s.paymentMethod === 'bKash' || s.paymentMethod === 'Nagad' || s.paymentMethod === 'Card') {
        digital += amt;
      } else {
        cash += amt;
      }
    });

    const total = cash + digital + due;
    const cashPercent = total > 0 ? Math.round((cash / total) * 100) : 0;
    const digitalPercent = total > 0 ? Math.round((digital / total) * 100) : 0;
    const duePercent = total > 0 ? Math.max(0, 100 - cashPercent - digitalPercent) : 0;

    return { cash, digital, due, cashPercent, digitalPercent, duePercent };
  }, [completedFilteredSales]);

  const sparkSeries = useMemo(() => {
    const now = new Date();
    const buckets = 8;
    const salesPts: number[] = Array(buckets).fill(0);
    const profitPts: number[] = Array(buckets).fill(0);

    if (activeTab === 'today') {
      const y = now.getFullYear();
      const m = now.getMonth();
      const d = now.getDate();
      for (let i = 0; i < buckets; i++) {
        const startMs = new Date(y, m, d, i * 3, 0, 0).getTime();
        const endMs = new Date(y, m, d, (i + 1) * 3, 0, 0).getTime() - 1;
        completedFilteredSales.forEach((s) => {
          const t = new Date(s.createdAt).getTime();
          if (t >= startMs && t <= endMs) {
            salesPts[i] += s.total || 0;
            profitPts[i] += Math.max(0, getSaleProfit(s));
          }
        });
      }
    } else {
      for (let i = 0; i < buckets; i++) {
        const offsetDays = buckets - i;
        const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetDays);
        const startMs = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 0, 0, 0, 0).getTime();
        const endMs = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 23, 59, 59, 999).getTime();
        completedFilteredSales.forEach((s) => {
          const t = new Date(s.createdAt).getTime();
          if (t >= startMs && t <= endMs) {
            salesPts[i] += s.total || 0;
            profitPts[i] += Math.max(0, getSaleProfit(s));
          }
        });
      }
    }

    return { salesPts, profitPts };
  }, [activeTab, completedFilteredSales, productCostMap]);

  const exportToCSV = () => {
    if (filteredSales.length === 0) return;

    const headers = [
      'Invoice No',
      'Date & Time',
      'Status',
      'Customer Name',
      'Customer Phone',
      'Total Items',
      'Items Summary',
      'Subtotal',
      'Discount',
      'Tax',
      'Total Amount',
      'Total Buying Cost',
      'Net Profit',
      'Payment Method',
      'Cashier',
    ];

    const escapeCsv = (val: string | number | undefined | null) => {
      if (val === undefined || val === null) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = filteredSales.map((sale) => {
      const dateFormatted = new Date(sale.createdAt).toLocaleString('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      const itemsPurchased = (sale.items || [])
        .map(
          (item) =>
            `${item.quantity}x ${item.productName || (item as any).product?.name || 'Item'} (@${item.unitPrice})`
        )
        .join('; ');
      const totalItemCount = (sale.items || []).reduce(
        (acc, item) => acc + (item.quantity || 1),
        0
      );

      return [
        escapeCsv(sale.invoiceNo),
        escapeCsv(dateFormatted),
        escapeCsv(sale.status),
        escapeCsv(sale.customerName || 'Walk-in Customer'),
        escapeCsv(sale.customerPhone || 'N/A'),
        escapeCsv(totalItemCount),
        escapeCsv(itemsPurchased),
        escapeCsv(sale.subtotal),
        escapeCsv(sale.discountAmount || 0),
        escapeCsv(sale.taxAmount || 0),
        escapeCsv(sale.total),
        escapeCsv(getSaleCost(sale)),
        escapeCsv(getSaleProfit(sale)),
        escapeCsv(sale.paymentMethod),
        escapeCsv(sale.cashierName || 'Staff'),
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const cleanStoreName = (storeInfo.name || 'store').replace(/[^a-zA-Z0-9_-]/g, '_');
    const datePrefix = activeTab === 'today' ? 'today' : 'history';
    link.download = `${cleanStoreName}_sales_${datePrefix}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-4">
      {/* Minimal 1-Row Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            বিক্রয় ও অর্ডার
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span>{storeInfo.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">
              {activeTab === 'today' ? 'আজকের হিসাব' : 'পূর্বের হিসাব'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <div
            role="tablist"
            aria-label="বিক্রয় সময়কাল"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'today'}
              onClick={() => setActiveTab('today')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'today'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              আজ
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'previous'}
              onClick={() => setActiveTab('previous')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'previous'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              পূর্বের
            </button>
          </div>

          <button
            type="button"
            onClick={exportToCSV}
            disabled={filteredSales.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-200/80 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title={`${filteredSales.length}টি রেকর্ড CSV ডাউনলোড করুন`}
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Single Unified Summary Card (3 Clean Hairline-Divided Sections) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100">
          {/* Column 1: Total Sales & Orders */}
          <div className="pb-4 md:pb-0 md:pr-5 flex flex-col justify-between gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-medium text-slate-500">মোট বিক্রি</span>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-mono tabular-nums mt-0.5 truncate">
                  {storeInfo.currency} {currentSalesTotal.toLocaleString()}
                </h2>
              </div>
              <MiniSparkline
                values={sparkSeries.salesPts}
                strokeColor="#2563EB"
                gradientId="sales-summary-total"
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums flex-wrap">
              <span className="font-semibold text-slate-700">{completedCount} অর্ডার</span>
              <span aria-hidden="true">·</span>
              <span>{totalItemsSold} পিস</span>
              {refundedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-rose-600 font-semibold">{refundedCount} রিফান্ড</span>
                </>
              )}
            </div>
          </div>

          {/* Column 2: Net Profit & Margin */}
          <div className="py-4 md:py-0 md:px-5 flex flex-col justify-between gap-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-medium text-slate-500">নিট লাভ</span>
                <h2
                  className={`text-xl sm:text-2xl font-bold tracking-tight font-mono tabular-nums mt-0.5 truncate ${
                    currentSalesProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {currentSalesProfit >= 0 ? '+' : ''}
                  {storeInfo.currency} {currentSalesProfit.toLocaleString()}
                </h2>
              </div>
              <MiniSparkline
                values={sparkSeries.profitPts}
                strokeColor="#16A34A"
                gradientId="sales-summary-profit"
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums flex-wrap">
              <span className="font-semibold text-emerald-700">{profitMarginPercent}% মার্জিন</span>
              <span aria-hidden="true">·</span>
              <span>গড় বিল {storeInfo.currency} {averageOrderValue.toLocaleString()}</span>
            </div>
          </div>

          {/* Column 3: Payment Breakdown */}
          <div className="pt-4 md:pt-0 md:pl-5 flex flex-col justify-between gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <span className="text-xs font-medium text-slate-500">পেমেন্ট মাধ্যম</span>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-mono tabular-nums mt-0.5">
                  {storeInfo.currency} {paymentSummary.cash.toLocaleString()}
                  <span className="text-xs font-sans font-medium text-slate-400 ml-1">নগদ</span>
                </h2>
              </div>
              <span className="text-xs font-mono tabular-nums font-semibold text-blue-600">
                {paymentSummary.cashPercent}%
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden flex">
                {paymentSummary.cashPercent > 0 && (
                  <div
                    className="h-full bg-blue-600 transition-all duration-300"
                    style={{ width: `${paymentSummary.cashPercent}%` }}
                  />
                )}
                {paymentSummary.digitalPercent > 0 && (
                  <div
                    className="h-full bg-pink-500 transition-all duration-300"
                    style={{ width: `${paymentSummary.digitalPercent}%` }}
                  />
                )}
                {paymentSummary.duePercent > 0 && (
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${paymentSummary.duePercent}%` }}
                  />
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums flex-wrap">
                <span>
                  ডিজিটাল{' '}
                  <strong className="text-slate-700">
                    {storeInfo.currency}{paymentSummary.digital.toLocaleString()}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  বাকি{' '}
                  <strong className={paymentSummary.due > 0 ? 'text-rose-600' : 'text-slate-700'}>
                    {storeInfo.currency}{paymentSummary.due.toLocaleString()}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Offline Pending Sync Strip (Only when offline items exist) */}
      {pendingOfflineCount > 0 && (
        <div className="bg-amber-50/90 border border-amber-200/80 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-amber-900">
            <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-semibold">
              {pendingOfflineCount}টি অফলাইন বিক্রয় সিঙ্কের অপেক্ষায় আছে
            </span>
          </div>
          <button
            type="button"
            onClick={() => syncOfflineNow()}
            disabled={isSyncing}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'সিঙ্ক হচ্ছে...' : 'সিঙ্ক করুন'}</span>
          </button>
        </div>
      )}

      {/* Unified Sales List Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="p-3 border-b border-slate-100 flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ইনভয়েস নম্বর, নাম বা ফোন দিয়ে খুঁজুন..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50/80 text-xs sm:text-sm rounded-xl border border-slate-200/80 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="খোঁজা মুছুন"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as 'All' | PaymentMethod)}
            aria-label="পেমেন্ট মাধ্যম"
            className="px-3 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 cursor-pointer shrink-0"
          >
            <option value="All">সব পেমেন্ট</option>
            <option value="Cash">Cash</option>
            <option value="bKash">bKash</option>
            <option value="Nagad">Nagad</option>
            <option value="Due">বাকি (Due)</option>
          </select>
        </div>

        {filteredSales.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
              <Receipt className="w-5 h-5" />
            </div>
            <p className="text-xs sm:text-sm font-semibold text-slate-700">
              কোনো লেনদেন পাওয়া যায়নি
            </p>
            {(search || paymentFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setPaymentFilter('All');
                }}
                className="mt-3 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                ফিল্টার মুছুন
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredSales.map((sale) => {
              const saleDate = new Date(sale.createdAt);
              const formattedDate = saleDate.toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
              });
              const formattedTime = saleDate.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
              });
              const isRefunded = sale.status === 'refunded';
              const firstItemName = sale.items?.[0]?.productName;
              const itemsSummary = firstItemName
                ? `${firstItemName}${sale.items.length > 1 ? ` +${sale.items.length - 1}টি` : ''}`
                : 'POS ইনভয়েস';

              return (
                <div
                  key={sale.id}
                  onClick={() => setSelectedSaleForReceipt(sale)}
                  className={`py-3 px-4 sm:px-5 hover:bg-slate-50/80 cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                    isRefunded ? 'opacity-55' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-xs font-mono tabular-nums font-bold text-blue-600 w-12 shrink-0">
                      #{sale.invoiceNo}
                    </span>

                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {itemsSummary}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 flex-wrap">
                        <span>
                          {activeTab === 'today' ? formattedTime : `${formattedDate}, ${formattedTime}`}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-600 font-medium">
                          {sale.paymentMethod === 'Due' ? 'বাকি' : sale.paymentMethod}
                        </span>
                        {sale.customerName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-600">{sale.customerName}</span>
                          </>
                        )}
                        {isRefunded && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-rose-600">রিফান্ড</span>
                          </>
                        )}
                        {sale.isOfflineQueued && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-amber-700">অফলাইন</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs sm:text-sm font-bold font-mono text-slate-900 tabular-nums">
                      {storeInfo.currency} {sale.total.toLocaleString()}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSaleForReceipt(sale);
                      }}
                      className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                      title="রশিদ দেখুন / প্রিন্ট"
                    >
                      <Printer className="w-4 h-4" />
                    </button>

                    {!isRefunded && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRefundError(null);
                          setSaleToRefund(sale);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="বিক্রয় রিফান্ড করুন"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Refund Confirmation Modal */}
      {saleToRefund && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-2xl border border-slate-200 w-full max-w-md space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-rose-600">
                <RotateCcw className="w-4 h-4" />
                <h3 className="font-bold text-sm sm:text-base text-slate-900">
                  বিক্রয় রিফান্ড নিশ্চিত করুন
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSaleToRefund(null);
                  setRefundError(null);
                }}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              আপনি কি নিশ্চিতভাবে ইনভয়েস{' '}
              <strong className="font-mono text-slate-900">#{saleToRefund.invoiceNo}</strong> (মোট{' '}
              <strong className="font-mono text-slate-900">
                {storeInfo.currency} {saleToRefund.total.toLocaleString()}
              </strong>
              ) রিফান্ড করতে চান? এই অর্ডারের{' '}
              <strong className="text-slate-900">{saleToRefund.items.length}টি পণ্য</strong> স্টকে
              ফেরত যাবে।
            </p>

            {refundError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{refundError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setSaleToRefund(null);
                  setRefundError(null);
                }}
                disabled={isRefunding}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={async () => {
                  setRefundError(null);
                  setIsRefunding(true);
                  try {
                    await refundSale(saleToRefund.id);
                    setSaleToRefund(null);
                  } catch (err: any) {
                    setRefundError(err.message || 'রিফান্ড সম্পন্ন করা সম্ভব হয়নি।');
                  } finally {
                    setIsRefunding(false);
                  }
                }}
                disabled={isRefunding}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isRefunding ? 'প্রক্রিয়া চলছে...' : 'হ্যাঁ, রিফান্ড করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
