import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  TrendingUp,
  Lock,
  Crown,
  Download,
  Printer,
  RefreshCw,
  Calendar,
  Search,
  ArrowUpRight,
  ArrowDownRight,
  ArrowUpDown,
  AlertTriangle,
  Archive,
  Percent,
  RotateCcw,
  ShoppingBag,
  Layers,
  Package,
  CheckCircle2,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { api } from '../services/api';
import {
  ProfitAnalyticsReport,
  ProfitRangePreset,
  ProfitTrendPoint,
} from '../types';

type ChartGranularity = 'daily' | 'monthly';
type SortField = 'netProfit' | 'netRevenue' | 'cost' | 'marginPct' | 'unitsSold';
type MarginFilter = 'all' | 'healthy' | 'thin' | 'loss_or_missing';

const PRESET_OPTIONS: Array<{ id: ProfitRangePreset; labelBn: string; labelEn: string }> = [
  { id: 'today', labelBn: 'আজ', labelEn: 'Today' },
  { id: '7d', labelBn: '৭ দিন', labelEn: '7D' },
  { id: '30d', labelBn: '৩০ দিন', labelEn: '30D' },
  { id: 'month', labelBn: 'এই মাস', labelEn: 'Month' },
  { id: 'year', labelBn: 'এই বছর', labelEn: 'Year' },
  { id: 'all', labelBn: 'সব সময়', labelEn: 'All' },
  { id: 'custom', labelBn: 'কাস্টম', labelEn: 'Custom' },
];

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function formatMoney(currency: string, val: number): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-${currency} ${formatted}` : `${currency} ${formatted}`;
}

export const ProfitAnalyticsScreen: React.FC = () => {
  const {
    storeInfo,
    subscriptionSnapshot,
    canUseFeature,
    setActiveScreen,
    sales,
    products,
  } = usePos();

  const hasStandardAccess = canUseFeature('profit_analytics');

  const [preset, setPreset] = useState<ProfitRangePreset>('30d');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date(Date.now() - 29 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [appliedCustom, setAppliedCustom] = useState<{ start: string; end: string }>({
    start: customStart,
    end: customEnd,
  });

  const [granularity, setGranularity] = useState<ChartGranularity>('daily');
  const [report, setReport] = useState<ProfitAnalyticsReport | null>(null);
  const [serverLocked, setServerLocked] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [marginFilter, setMarginFilter] = useState<MarginFilter>('all');
  const [sortField, setSortField] = useState<SortField>('netProfit');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [mobileSection, setMobileSection] = useState<'products' | 'categories'>('products');

  const fetchReport = useCallback(async () => {
    if (!hasStandardAccess) {
      setServerLocked(true);
      setReport(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setServerLocked(false);

    try {
      const data = await api.getProfitAnalytics(
        preset === 'custom'
          ? { preset: 'custom', startDate: appliedCustom.start, endDate: appliedCustom.end }
          : { preset }
      );
      setReport(data);
      setHoveredChartIdx(null);
      // Automatically switch to monthly view for multi-month ranges
      if ((preset === 'year' || preset === 'all') && data.trendSeries.monthly.length > 1) {
        setGranularity('monthly');
      } else if (preset !== 'year' && preset !== 'all') {
        setGranularity('daily');
      }
    } catch (err: any) {
      if (err?.code === 'FEATURE_LOCKED' || err?.status === 403) {
        setServerLocked(true);
        setReport(null);
      } else {
        setErrorMsg(err?.message || 'লাভ-ক্ষতির তথ্য লোড করা যায়নি।');
      }
    } finally {
      setLoading(false);
    }
  }, [hasStandardAccess, preset, appliedCustom.start, appliedCustom.end]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport, sales.length, products.length, subscriptionSnapshot?.planId]);

  const isLocked = !hasStandardAccess || serverLocked;

  const activeSeries: ProfitTrendPoint[] = useMemo(() => {
    if (!report) return [];
    const list =
      granularity === 'monthly' && report.trendSeries.monthly.length > 0
        ? report.trendSeries.monthly
        : report.trendSeries.daily;
    return list;
  }, [report, granularity]);

  const filteredProducts = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();

    const list = report.productBreakdown.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.sku.toLowerCase().includes(q)) {
        return false;
      }
      if (marginFilter === 'healthy' && item.marginPct < 10) return false;
      if (marginFilter === 'thin' && (item.marginPct >= 10 || item.netProfit < 0)) return false;
      if (marginFilter === 'loss_or_missing' && item.netProfit >= 0 && !item.hasMissingCost) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const av = a[sortField];
      const bv = b[sortField];
      return sortDir === 'desc' ? bv - av : av - bv;
    });
  }, [report, searchQuery, selectedCategory, marginFilter, sortField, sortDir]);

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const handleApplyCustomDates = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customStart || !customEnd) return;
    setAppliedCustom({ start: customStart, end: customEnd });
  };

  const handleExportCsv = () => {
    if (!report) return;
    const cur = report.currency || storeInfo.currency || '৳';
    const lines: string[] = [];

    lines.push(['ShopPOS Profit Analytics Report', report.storeName].map(escapeCsvCell).join(','));
    lines.push(
      ['Period', `${report.range.startDate} to ${report.range.endDate}`, 'Timezone', report.timezone]
        .map(escapeCsvCell)
        .join(',')
    );
    lines.push('');

    lines.push(['Summary KPIs', `Amount (${cur})`].map(escapeCsvCell).join(','));
    lines.push(['Gross Revenue', report.kpis.grossRevenue].map(escapeCsvCell).join(','));
    lines.push(['Net Revenue (Excl. Tax)', report.kpis.netRevenue].map(escapeCsvCell).join(','));
    lines.push(['Total Product Cost (COGS)', report.kpis.totalCost].map(escapeCsvCell).join(','));
    lines.push(['Gross Profit Before Discount', report.kpis.grossProfitBeforeDiscount].map(escapeCsvCell).join(','));
    lines.push(['POS Discounts Given', report.kpis.totalDiscount].map(escapeCsvCell).join(','));
    lines.push(['Net Realized Profit', report.kpis.netProfit].map(escapeCsvCell).join(','));
    lines.push(['Profit Margin (%)', `${report.kpis.profitMarginPct}%`].map(escapeCsvCell).join(','));
    lines.push(['Completed Orders', report.kpis.completedOrders].map(escapeCsvCell).join(','));
    lines.push(['Refunded Orders', report.discountAndRefundImpact.refundedOrdersCount].map(escapeCsvCell).join(','));
    lines.push(['Refunded Profit Reversed', report.discountAndRefundImpact.refundedProfitReversed].map(escapeCsvCell).join(','));
    lines.push('');

    lines.push(
      [
        'Category Breakdown',
        'Products Sold',
        'Units Sold',
        `Net Revenue (${cur})`,
        `Cost (${cur})`,
        `Discount (${cur})`,
        `Net Profit (${cur})`,
        'Margin (%)',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    for (const c of report.categoryBreakdown) {
      lines.push(
        [
          c.category,
          c.productCount,
          c.unitsSold,
          c.netRevenue,
          c.cost,
          c.discountAllocated,
          c.netProfit,
          `${c.marginPct}%`,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    lines.push('');

    lines.push(
      [
        'Product Breakdown',
        'SKU',
        'Category',
        'Units Sold',
        `Net Revenue (${cur})`,
        `Cost (${cur})`,
        `Discount (${cur})`,
        `Net Profit (${cur})`,
        'Margin (%)',
        'Cost Status',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    for (const p of filteredProducts) {
      lines.push(
        [
          p.name,
          p.sku,
          p.category,
          p.unitsSold,
          p.netRevenue,
          p.cost,
          p.discountAllocated,
          p.netProfit,
          `${p.marginPct}%`,
          p.hasMissingCost ? 'Missing Cost Price' : 'OK',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    // UTF-8 BOM ensures Excel renders Bengali characters properly
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `profit-report-${report.range.startDate}-to-${report.range.endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintReport = () => {
    window.print();
  };

  const currency = report?.currency || storeInfo.currency || '৳';

  // Chart SVG math
  const chartModel = useMemo(() => {
    const W = 720;
    const H = 220;
    const padLeft = 14;
    const padRight = 14;
    const padTop = 18;
    const padBottom = 26;
    const usableW = W - padLeft - padRight;
    const usableH = H - padTop - padBottom;

    if (activeSeries.length === 0) {
      return {
        W,
        H,
        padLeft,
        padBottom,
        zeroY: H - padBottom,
        bars: [] as Array<{
          x: number;
          w: number;
          revY: number;
          revH: number;
          costY: number;
          costH: number;
          profX: number;
          profY: number;
        }>,
        profitPath: '',
      };
    }

    const maxVal = Math.max(
      100,
      ...activeSeries.map((d) => Math.max(d.revenue, d.cost, d.profit))
    );
    const minVal = Math.min(0, ...activeSeries.map((d) => d.profit));
    const totalRange = Math.max(1, maxVal - minVal);
    const valueToY = (v: number) =>
      Number((padTop + ((maxVal - v) / totalRange) * usableH).toFixed(2));
    const zeroY = valueToY(0);

    const slotW = usableW / activeSeries.length;
    const barW = Math.max(4, Math.min(18, slotW * 0.32));

    const bars = activeSeries.map((d, idx) => {
      const centerX = padLeft + idx * slotW + slotW / 2;
      const revY = valueToY(Math.max(0, d.revenue));
      const revH = Math.max(1, zeroY - revY);
      const costY = valueToY(Math.max(0, d.cost));
      const costH = Math.max(1, zeroY - costY);
      const profY = valueToY(d.profit);
      return {
        x: Number((centerX - barW).toFixed(2)),
        w: Number(barW.toFixed(2)),
        revY,
        revH,
        costY,
        costH,
        profX: Number(centerX.toFixed(2)),
        profY,
      };
    });

    let profitPath = '';
    if (bars.length === 1) {
      profitPath = `M ${bars[0].profX} ${bars[0].profY}`;
    } else if (bars.length > 1) {
      profitPath = `M ${bars[0].profX} ${bars[0].profY}`;
      for (let i = 0; i < bars.length - 1; i++) {
        const curr = bars[i];
        const next = bars[i + 1];
        const midX = Number(((curr.profX + next.profX) / 2).toFixed(2));
        profitPath += ` C ${midX} ${curr.profY}, ${midX} ${next.profY}, ${next.profX} ${next.profY}`;
      }
    }

    return { W, H, padLeft, padBottom, zeroY, bars, profitPath };
  }, [activeSeries]);

  const activeChartPoint =
    hoveredChartIdx !== null && activeSeries[hoveredChartIdx]
      ? activeSeries[hoveredChartIdx]
      : activeSeries.length > 0
      ? activeSeries[activeSeries.length - 1]
      : null;

  // ------------------------------------------------------------------
  // FREE PLAN LOCKED PREVIEW
  // ------------------------------------------------------------------
  if (isLocked) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <TrendingUp className="w-6 h-6 text-blue-600" />
              <span>লাভ-ক্ষতি বিশ্লেষণ (Profit Analytics)</span>
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {storeInfo.name} · Standard Plan (৳399/মাস) ফিচার
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveScreen('pricing')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Crown className="w-4 h-4" />
            <span>Upgrade to Standard (৳399/মাস)</span>
          </button>
        </div>

        {/* Crisp Unlock Banner */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg">
              <Lock className="w-3.5 h-3.5" />
              <span>ফ্রি প্ল্যানে লক করা (Locked on Free Plan)</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">
              প্রতিটি পণ্য, ক্যাটাগরি ও ডিসকাউন্টের আসল লাভ-ক্ষতি দেখুন
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Standard প্ল্যানে আপগ্রেড করলে আপনি পাবেন দৈনিক ও মাসিক নিট লাভ ট্রেন্ড চার্ট, পণ্য ও ক্যাটাগরি ভিত্তিক মার্জিন বিশ্লেষণ, ডিসকাউন্ট ও রিফান্ডের প্রভাব রিপোর্ট এবং CSV/Print এক্সপোর্ট সুবিধা।
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>পণ্য ও ক্যাটাগরি অনুযায়ী নিট লাভ ও মার্জিন %</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>দৈনিক ও মাসিক বিক্রি-খরচ-লাভ চার্ট</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>ডিসকাউন্ট ও রিফান্ডে কত লাভ কমল তার হিসাব</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Excel-ready CSV ও A4 Print রিপোর্ট</span>
              </div>
            </div>
          </div>

          <div className="w-full lg:w-auto flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveScreen('pricing')}
              className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Crown className="w-4 h-4" />
              <span>আপগ্রেড করুন · ৳399/মাস</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveScreen('dashboard')}
              className="px-6 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              ড্যাশবোর্ডে ফিরে যান
            </button>
          </div>
        </div>

        {/* Muted Schematic Preview of Modules (Zero real financial data) */}
        <div className="relative rounded-2xl border border-slate-200 bg-white p-5 overflow-hidden select-none">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 opacity-55 pointer-events-none">
            {[
              { title: 'নিট লাভ (Net Profit)', sub: 'লাভের হার % ও তুলনা' },
              { title: 'মোট বিক্রি (Revenue)', sub: 'সম্পন্ন অর্ডার সংখ্যা' },
              { title: 'ক্রয়মূল্য (COGS)', sub: 'মোট পণ্যের খরচ' },
              { title: 'ডিসকাউন্ট ও রিফান্ড', sub: 'লাভের ওপর প্রভাব' },
            ].map((card, i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-[11px] font-semibold text-slate-500">{card.title}</div>
                <div className="h-6 w-28 bg-slate-200 rounded-md mt-2" />
                <div className="text-[10px] text-slate-400 mt-2">{card.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4 opacity-50 pointer-events-none">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-4 h-48 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">দৈনিক / মাসিক লাভ-খরচ ট্রেন্ড চার্ট</span>
                <span className="text-[11px] text-slate-400">Revenue · Cost · Profit</span>
              </div>
              <div className="flex items-end gap-2 h-28 pt-4">
                {[42, 68, 54, 78, 63, 88, 72, 95, 66, 82].map((h, i) => (
                  <div key={i} className="flex-1 flex flex-col justify-end gap-1 h-full">
                    <div className="w-full bg-blue-200 rounded-t" style={{ height: `${h}%` }} />
                    <div className="w-full bg-emerald-300 rounded-t" style={{ height: `${Math.round(h * 0.35)}%` }} />
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 h-48 space-y-3">
              <div className="text-xs font-bold text-slate-600">ক্যাটাগরি ও পণ্য মার্জিন তালিকা</div>
              {[1, 2, 3, 4].map((row) => (
                <div key={row} className="flex items-center justify-between py-1.5 border-b border-slate-200/70">
                  <div className="h-3 w-28 bg-slate-200 rounded" />
                  <div className="h-3 w-14 bg-emerald-200 rounded" />
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-600" />
              <span>প্রিভিউ মোড — Standard প্ল্যানে আপনার দোকানের আসল লাভের হিসাব এখানে দেখা যাবে</span>
            </span>
            <button
              type="button"
              onClick={() => setActiveScreen('pricing')}
              className="text-blue-600 font-bold hover:underline cursor-pointer"
            >
              প্ল্যান দেখুন →
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // STANDARD PLAN PROFIT ANALYTICS WORKSPACE
  // ------------------------------------------------------------------
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
      {/* Top Bar: Title Left, Export Actions Right (max 2 primary action buttons) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            লাভ-ক্ষতি বিশ্লেষণ (Profit Analytics)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span className="font-medium text-slate-700">{storeInfo.name}</span>
            <span aria-hidden="true">·</span>
            {report ? (
              <span className="font-mono tabular-nums">
                {report.range.startDate} → {report.range.endDate} ({report.timezone})
              </span>
            ) : (
              <span>লোড হচ্ছে...</span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={fetchReport}
            disabled={loading}
            title="ডাটা রিফ্রেশ করুন"
            className="p-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-slate-600 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!report || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-blue-600" />
            <span>CSV ডাউনলোড</span>
          </button>

          <button
            type="button"
            onClick={handlePrintReport}
            disabled={!report || loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>প্রিন্ট রিপোর্ট</span>
          </button>
        </div>
      </div>

      {/* Date Presets + Granularity Control Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Calendar className="w-4 h-4 text-slate-400 mr-1 shrink-0" />
          {PRESET_OPTIONS.map((opt) => {
            const active = preset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreset(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/70'
                }`}
              >
                {opt.labelBn} <span className="opacity-75 text-[11px]">({opt.labelEn})</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {preset === 'custom' && (
            <form onSubmit={handleApplyCustomDates} className="flex items-center gap-1.5 flex-wrap">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-xl text-xs font-mono text-slate-700 bg-slate-50"
                aria-label="Start Date"
              />
              <span className="text-xs text-slate-400">→</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-xl text-xs font-mono text-slate-700 bg-slate-50"
                aria-label="End Date"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                দেখুন
              </button>
            </form>
          )}

          {/* Daily / Monthly Chart Granularity Toggle */}
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200/80 ml-auto">
            <button
              type="button"
              onClick={() => setGranularity('daily')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                granularity === 'daily'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              দৈনিক (Daily)
            </button>
            <button
              type="button"
              onClick={() => setGranularity('monthly')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                granularity === 'monthly'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              মাসিক (Monthly)
            </button>
          </div>
        </div>
      </div>

      {/* Advisory Banners (Retention Window & Missing Cost Prices) */}
      {report && (report.retentionMeta.includesArchivedSummaries || report.missingCostProductsCount > 0) && (
        <div className="space-y-2">
          {report.retentionMeta.includesArchivedSummaries && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  মোট লাভ, খরচ ও ট্রেন্ড চার্ট <strong>All-Time Permanent Summary</strong> থেকে দেখানো হচ্ছে। পণ্য ও ক্যাটাগরি তালিকা গত{' '}
                  <strong>{report.retentionMeta.retentionDays} দিনের</strong> বিস্তারিত বিল থেকে হিসাব করা হয়েছে।
                </span>
              </div>
            </div>
          )}

          {report.missingCostProductsCount > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  ক্যাটালগের <strong>{report.missingCostProductsCount}টি পণ্যে</strong> ক্রয়মূল্য (Cost Price) দেওয়া নেই—সঠিক লাভের হিসাবের জন্য ক্রয়মূল্য যোগ করুন।
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveScreen('products')}
                className="text-blue-600 hover:underline font-bold cursor-pointer shrink-0"
              >
                পণ্য তালিকায় যান →
              </button>
            </div>
          )}
        </div>
      )}

      {/* Error State */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={fetchReport}
            className="px-3 py-1.5 bg-rose-600 text-white rounded-lg font-bold cursor-pointer"
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      )}

      {/* Loading Skeleton State (Geometry matched) */}
      {loading && !report && (
        <div className="space-y-4 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="bg-white rounded-2xl border border-slate-200 p-5 h-28 space-y-3">
                <div className="h-3 w-28 bg-slate-200 rounded" />
                <div className="h-7 w-36 bg-slate-200 rounded" />
                <div className="h-3 w-24 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-5 h-72" />
          <div className="bg-white rounded-2xl border border-slate-200 p-5 h-64" />
        </div>
      )}

      {/* Empty State */}
      {!loading && report && report.kpis.completedOrders === 0 && report.discountAndRefundImpact.refundedOrdersCount === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-xl mx-auto space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <TrendingUp className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">
            এই সময়সীমায় কোনো বিক্রয়ের তথ্য পাওয়া যায়নি
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            নির্বাচিত তারিখের মধ্যে কোনো সম্পন্ন বিক্রি (Completed Sale) নেই। সব সময়ের লাভ দেখতে তারিখ পরিবর্তন করুন অথবা নতুন বিক্রি শুরু করুন।
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            {preset !== 'all' && (
              <button
                type="button"
                onClick={() => setPreset('all')}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
              >
                সব সময় দেখুন (All Time)
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveScreen('pos')}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>POS চালু করুন</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Populated Analytics */}
      {report && (report.kpis.completedOrders > 0 || report.discountAndRefundImpact.refundedOrdersCount > 0) && (
        <>
          {/* 4 Executive KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
            {/* KPI 1: Net Profit */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">নিট লাভ (Net Profit)</span>
                {report.kpis.deltas.profitPct !== null && (
                  <span
                    className={`inline-flex items-center text-[11px] font-bold font-mono tabular-nums ${
                      report.kpis.deltas.profitPct >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {report.kpis.deltas.profitPct >= 0 ? (
                      <ArrowUpRight className="w-3 h-3 mr-0.5" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3 mr-0.5" />
                    )}
                    {report.kpis.deltas.profitPct >= 0
                      ? `+${report.kpis.deltas.profitPct}%`
                      : `${report.kpis.deltas.profitPct}%`}
                  </span>
                )}
              </div>
              <div
                className={`text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight ${
                  report.kpis.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {report.kpis.netProfit > 0 ? '+' : ''}
                {formatMoney(currency, report.kpis.netProfit)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                অর্ডার প্রতি গড় লাভ: {formatMoney(currency, report.kpis.averageProfitPerOrder)}
              </div>
            </div>

            {/* KPI 2: Gross Revenue */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">মোট বিক্রি (Gross Revenue)</span>
                {report.kpis.deltas.revenuePct !== null && (
                  <span
                    className={`inline-flex items-center text-[11px] font-bold font-mono tabular-nums ${
                      report.kpis.deltas.revenuePct >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {report.kpis.deltas.revenuePct >= 0 ? (
                      <ArrowUpRight className="w-3 h-3 mr-0.5" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3 mr-0.5" />
                    )}
                    {report.kpis.deltas.revenuePct >= 0
                      ? `+${report.kpis.deltas.revenuePct}%`
                      : `${report.kpis.deltas.revenuePct}%`}
                  </span>
                )}
              </div>
              <div className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                {formatMoney(currency, report.kpis.grossRevenue)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {report.kpis.completedOrders}টি অর্ডার · {report.kpis.itemsSold}টি পণ্য বিক্রি
              </div>
            </div>

            {/* KPI 3: Total Product Cost (COGS) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">ক্রয়মূল্য / খরচ (COGS)</span>
                {report.kpis.deltas.costPct !== null && (
                  <span className="text-[11px] font-semibold text-slate-500 font-mono tabular-nums">
                    {report.kpis.deltas.costPct >= 0
                      ? `+${report.kpis.deltas.costPct}%`
                      : `${report.kpis.deltas.costPct}%`}
                  </span>
                )}
              </div>
              <div className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                {formatMoney(currency, report.kpis.totalCost)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                মোট বিক্রির{' '}
                {report.kpis.netRevenue > 0
                  ? Math.round((report.kpis.totalCost / report.kpis.netRevenue) * 100)
                  : 0}
                % ক্রয় খরচ
              </div>
            </div>

            {/* KPI 4: Profit Margin % */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">লাভের হার (Profit Margin)</span>
                {report.kpis.deltas.marginPts !== null && (
                  <span
                    className={`text-[11px] font-bold font-mono tabular-nums ${
                      report.kpis.deltas.marginPts >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {report.kpis.deltas.marginPts >= 0
                      ? `+${report.kpis.deltas.marginPts} pts`
                      : `${report.kpis.deltas.marginPts} pts`}
                  </span>
                )}
              </div>
              <div
                className={`text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight ${
                  report.kpis.profitMarginPct >= 10
                    ? 'text-emerald-700'
                    : report.kpis.profitMarginPct >= 0
                    ? 'text-amber-600'
                    : 'text-rose-600'
                }`}
              >
                {report.kpis.profitMarginPct}%
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                ছাড়ের আগে লাভ: {formatMoney(currency, report.kpis.grossProfitBeforeDiscount)}
              </div>
            </div>
          </div>

          {/* Trend Chart + Discount & Refund Impact Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Trend Chart (2/3 width on desktop) */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    {granularity === 'monthly'
                      ? 'মাসিক বিক্রি, খরচ ও লাভের ধারা (Monthly Profit Trend)'
                      : 'দৈনিক বিক্রি, খরচ ও লাভের ধারা (Daily Profit Trend)'}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    চার্টের যেকোনো বারে মাউস/টাচ করে বিস্তারিত দেখুন
                  </p>
                </div>

                {/* Legend */}
                <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-blue-500" />
                    বিক্রি (Revenue)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-slate-300" />
                    খরচ (Cost)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-emerald-600" />
                    নিট লাভ (Profit)
                  </span>
                </div>
              </div>

              {/* Active Point Readout Bar */}
              {activeChartPoint && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="font-bold text-slate-800 flex items-center gap-2">
                    <span>{activeChartPoint.label}</span>
                    <span className="text-[11px] font-mono text-slate-500 font-normal">
                      ({activeChartPoint.periodKey})
                    </span>
                    {activeChartPoint.source === 'archived_summary' && (
                      <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                        Archived Summary
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
                    <span className="text-blue-700 font-semibold">
                      বিক্রি: {formatMoney(currency, activeChartPoint.revenue)}
                    </span>
                    <span className="text-slate-600">
                      খরচ: {formatMoney(currency, activeChartPoint.cost)}
                    </span>
                    <span
                      className={`font-bold ${
                        activeChartPoint.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      লাভ: {formatMoney(currency, activeChartPoint.profit)} ({activeChartPoint.marginPct}%)
                    </span>
                    <span className="text-slate-500">{activeChartPoint.transactions} অর্ডার</span>
                  </div>
                </div>
              )}

              {/* Responsive SVG Combo Chart */}
              <div className="w-full overflow-x-auto no-scrollbar">
                <svg
                  viewBox={`0 0 ${chartModel.W} ${chartModel.H}`}
                  className="w-full h-56 min-w-[420px]"
                  role="img"
                  aria-label="Profit vs Cost vs Revenue Trend Chart"
                >
                  {/* Baseline */}
                  <line
                    x1={chartModel.padLeft}
                    y1={chartModel.zeroY}
                    x2={chartModel.W - chartModel.padLeft}
                    y2={chartModel.zeroY}
                    stroke="#E2E8F0"
                    strokeWidth="1"
                  />

                  {/* Bars + Hover Hitboxes */}
                  {chartModel.bars.map((b, idx) => {
                    const pt = activeSeries[idx];
                    const isHovered = hoveredChartIdx === idx;
                    const showLabel =
                      activeSeries.length <= 12 ||
                      idx === 0 ||
                      idx === activeSeries.length - 1 ||
                      idx % Math.ceil(activeSeries.length / 8) === 0;
                    return (
                      <g
                        key={pt.periodKey}
                        onMouseEnter={() => setHoveredChartIdx(idx)}
                        onClick={() => setHoveredChartIdx(idx)}
                        className="cursor-pointer"
                      >
                        {isHovered && (
                          <rect
                            x={b.x - 3}
                            y={10}
                            width={b.w * 2 + 6}
                            height={chartModel.H - chartModel.padBottom - 10}
                            rx={4}
                            fill="#F1F5F9"
                          />
                        )}
                        <rect
                          x={b.x}
                          y={b.revY}
                          width={b.w}
                          height={b.revH}
                          rx={2}
                          fill={isHovered ? '#1D4ED8' : '#3B82F6'}
                          opacity={0.9}
                        />
                        <rect
                          x={b.x + b.w}
                          y={b.costY}
                          width={b.w}
                          height={b.costH}
                          rx={2}
                          fill={isHovered ? '#94A3B8' : '#CBD5E1'}
                        />
                        {showLabel && (
                          <text
                            x={b.profX}
                            y={chartModel.H - 6}
                            textAnchor="middle"
                            fontSize="10"
                            fill={isHovered ? '#0F172A' : '#64748B'}
                            fontWeight={isHovered ? '700' : '500'}
                          >
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Profit Overlay Curve */}
                  {chartModel.profitPath && (
                    <path
                      d={chartModel.profitPath}
                      fill="none"
                      stroke="#16A34A"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  )}

                  {/* Profit Point Dots */}
                  {chartModel.bars.map((b, idx) => {
                    const pt = activeSeries[idx];
                    const isHovered = hoveredChartIdx === idx;
                    return (
                      <circle
                        key={`dot-${pt.periodKey}`}
                        cx={b.profX}
                        cy={b.profY}
                        r={isHovered ? 4.5 : activeSeries.length <= 16 ? 3 : 2}
                        fill={pt.profit >= 0 ? '#16A34A' : '#DC2626'}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                        className="pointer-events-none"
                      />
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Discount & Refund Profit Impact Panel (1/3 width on desktop) */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  ডিসকাউন্ট ও রিফান্ডের প্রভাব
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Discount & Refund Profit Impact
                </p>
              </div>

              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-700">ছাড়ের আগে মোট লাভ</div>
                    <div className="text-[11px] text-slate-400">Gross Item Profit</div>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {formatMoney(currency, report.discountAndRefundImpact.grossProfitBeforeDiscount)}
                  </span>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-amber-700 flex items-center gap-1">
                      <Percent className="w-3.5 h-3.5" />
                      <span>ডিসকাউন্ট ছাড়</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {report.discountAndRefundImpact.discountedOrdersCount}টি বিলে ({report.discountAndRefundImpact.discountErosionPct}% লাভ হ্রাস)
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-amber-700">
                    -{formatMoney(currency, report.discountAndRefundImpact.totalDiscountGiven)}
                  </span>
                </div>

                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-rose-700 flex items-center gap-1">
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>রিফান্ডকৃত লাভ বাতিল</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {report.discountAndRefundImpact.refundedOrdersCount}টি রিফান্ড (বিক্রি {formatMoney(currency, report.discountAndRefundImpact.refundedRevenue)})
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-rose-600">
                    -{formatMoney(currency, report.discountAndRefundImpact.refundedProfitReversed)}
                  </span>
                </div>

                <div className="pt-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">প্রকৃত নিট লাভ</div>
                    <div className="text-[11px] text-slate-500">
                      {report.discountAndRefundImpact.cancelledOrdersCount}টি বাতিল বিল বাদে
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums text-base font-bold ${
                      report.discountAndRefundImpact.netRealizedProfit >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-600'
                    }`}
                  >
                    {formatMoney(currency, report.discountAndRefundImpact.netRealizedProfit)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile Switcher for Categories / Products */}
          <div className="flex lg:hidden bg-white border border-slate-200 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setMobileSection('products')}
              className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                mobileSection === 'products' ? 'bg-blue-600 text-white' : 'text-slate-600'
              }`}
            >
              পণ্য অনুযায়ী ({report.productBreakdown.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileSection('categories')}
              className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                mobileSection === 'categories' ? 'bg-blue-600 text-white' : 'text-slate-600'
              }`}
            >
              ক্যাটাগরি অনুযায়ী ({report.categoryBreakdown.length})
            </button>
          </div>

          {/* Category Breakdown Table */}
          <div
            className={`bg-white rounded-2xl border border-slate-200 overflow-hidden ${
              mobileSection === 'categories' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  ক্যাটাগরি অনুযায়ী লাভ (Profit by Category)
                </h2>
              </div>
              {selectedCategory !== 'All' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('All')}
                  className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  ফিল্টার রিসেট করুন ({selectedCategory}) ×
                </button>
              )}
            </div>

            {report.categoryBreakdown.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                নির্বাচিত সময়ের মধ্যে বিস্তারিত পণ্যের তথ্য নেই।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2.5 px-4">ক্যাটাগরি (Category)</th>
                      <th className="py-2.5 px-3 text-right">বিক্রি সংখ্যা</th>
                      <th className="py-2.5 px-3 text-right">নিট বিক্রি</th>
                      <th className="py-2.5 px-3 text-right">ক্রয়মূল্য</th>
                      <th className="py-2.5 px-3 text-right">ডিসকাউন্ট</th>
                      <th className="py-2.5 px-3 text-right">নিট লাভ</th>
                      <th className="py-2.5 px-3 text-right">মার্জিন %</th>
                      <th className="py-2.5 px-4 text-right">লাভের অংশ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.categoryBreakdown.map((cat) => {
                      const isSelected = selectedCategory === cat.category;
                      return (
                        <tr
                          key={cat.category}
                          onClick={() =>
                            setSelectedCategory(isSelected ? 'All' : cat.category)
                          }
                          className={`h-10 transition-colors cursor-pointer ${
                            isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2 px-4 font-semibold text-slate-900">
                            <span>{cat.category}</span>
                            <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                              ({cat.productCount} পণ্য)
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                            {cat.unitsSold}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                            {formatMoney(currency, cat.netRevenue)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatMoney(currency, cat.cost)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700">
                            {cat.discountAllocated > 0
                              ? `-${formatMoney(currency, cat.discountAllocated)}`
                              : '—'}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                              cat.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {formatMoney(currency, cat.netProfit)}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                              cat.marginPct >= 10
                                ? 'text-emerald-700'
                                : cat.marginPct >= 0
                                ? 'text-amber-600'
                                : 'text-rose-600'
                            }`}
                          >
                            {cat.marginPct}%
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 w-36">
                            <div className="flex items-center justify-end gap-2">
                              <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-blue-600 rounded-full"
                                  style={{
                                    width: `${Math.max(0, Math.min(100, cat.shareOfProfitPct))}%`,
                                  }}
                                />
                              </div>
                              <span className="w-10 text-right">{cat.shareOfProfitPct}%</span>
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

          {/* Product-Wise Profit & Margin Table */}
          <div
            className={`bg-white rounded-2xl border border-slate-200 overflow-hidden ${
              mobileSection === 'products' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  পণ্য অনুযায়ী লাভ ও মার্জিন (Product Profit Breakdown)
                </h2>
                <span className="text-[11px] font-mono text-slate-400">
                  ({filteredProducts.length})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="পণ্য বা SKU খুঁজুন..."
                    className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 w-44 sm:w-52"
                  />
                </div>

                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 font-medium cursor-pointer"
                  aria-label="Category Filter"
                >
                  <option value="All">সব ক্যাটাগরি</option>
                  {report.categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <select
                  value={marginFilter}
                  onChange={(e) => setMarginFilter(e.target.value as MarginFilter)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 font-medium cursor-pointer"
                  aria-label="Margin Filter"
                >
                  <option value="all">সব মার্জিন</option>
                  <option value="healthy">ভালো মার্জিন (≥ ১০%)</option>
                  <option value="thin">কম মার্জিন (&lt; ১০%)</option>
                  <option value="loss_or_missing">লস বা ক্রয়মূল্য নেই</option>
                </select>
              </div>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                ফিল্টারের সাথে মেলে এমন কোনো পণ্য পাওয়া যায়নি।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2.5 px-4">পণ্যের নাম ও SKU</th>
                      <th className="py-2.5 px-3">ক্যাটাগরি</th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleSort('unitsSold')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>বিক্রি</span>
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleSort('netRevenue')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>নিট বিক্রি</span>
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleSort('cost')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>ক্রয়মূল্য</span>
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleSort('netProfit')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>নিট লাভ</span>
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleSort('marginPct')}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          <span>মার্জিন %</span>
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredProducts.map((p) => (
                      <tr key={p.productId} className="h-10 hover:bg-slate-50 transition-colors">
                        <td className="py-2 px-4">
                          <div className="font-semibold text-slate-900 truncate max-w-[220px]">
                            {p.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            {p.sku}
                            {p.hasMissingCost && (
                              <span className="ml-2 text-amber-700 font-sans font-semibold">
                                · ক্রয়মূল্য নেই
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-slate-600">{p.category}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                          {p.unitsSold}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                          {formatMoney(currency, p.netRevenue)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                          {formatMoney(currency, p.cost)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                            p.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {formatMoney(currency, p.netProfit)}
                        </td>
                        <td
                          className={`py-2 px-4 text-right font-mono tabular-nums font-semibold ${
                            p.marginPct >= 10
                              ? 'text-emerald-700'
                              : p.marginPct >= 0
                              ? 'text-amber-600'
                              : 'text-rose-600'
                          }`}
                        >
                          {p.marginPct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Dedicated Printable A4 Report Container (hidden on screen, shown in @media print) */}
          <div id="printable-profit-report" className="hidden print:block text-slate-900 text-xs space-y-4">
            <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between">
              <div>
                <h1 className="text-lg font-bold">{storeInfo.name}</h1>
                <p className="text-xs text-slate-600">
                  {storeInfo.branch} {storeInfo.address ? `· ${storeInfo.address}` : ''}
                </p>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold">Profit Analytics Report (লাভ-ক্ষতি রিপোর্ট)</div>
                <div className="font-mono text-xs text-slate-600">
                  {report.range.startDate} → {report.range.endDate} ({report.timezone})
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3 border border-slate-300 rounded-lg p-3">
              <div>
                <div className="text-[10px] text-slate-500">Gross Revenue</div>
                <div className="font-mono font-bold text-sm">{formatMoney(currency, report.kpis.grossRevenue)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Product Cost (COGS)</div>
                <div className="font-mono font-bold text-sm">{formatMoney(currency, report.kpis.totalCost)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Discounts / Refunds</div>
                <div className="font-mono font-bold text-sm">
                  -{formatMoney(currency, report.discountAndRefundImpact.totalDiscountGiven)} / -{formatMoney(currency, report.discountAndRefundImpact.refundedProfitReversed)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Net Realized Profit</div>
                <div className="font-mono font-bold text-sm">
                  {formatMoney(currency, report.kpis.netProfit)} ({report.kpis.profitMarginPct}%)
                </div>
              </div>
            </div>

            {report.categoryBreakdown.length > 0 && (
              <div>
                <h3 className="font-bold text-xs mb-1.5">Category Summary (ক্যাটাগরি বিবরণ)</h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1 text-left">Category</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Units</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Net Revenue</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Cost</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Net Profit</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Margin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.categoryBreakdown.map((c) => (
                      <tr key={c.category}>
                        <td className="border border-slate-300 px-2 py-1">{c.category}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{c.unitsSold}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatMoney(currency, c.netRevenue)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatMoney(currency, c.cost)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">{formatMoney(currency, c.netProfit)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{c.marginPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {filteredProducts.length > 0 && (
              <div>
                <h3 className="font-bold text-xs mb-1.5">Product Profit Breakdown (পণ্য ভিত্তিক বিবরণ)</h3>
                <table className="w-full border-collapse border border-slate-300 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-300 px-2 py-1 text-left">Product</th>
                      <th className="border border-slate-300 px-2 py-1 text-left">Category</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Units</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Net Revenue</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Cost</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Net Profit</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Margin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.slice(0, 60).map((p) => (
                      <tr key={p.productId}>
                        <td className="border border-slate-300 px-2 py-1">{p.name}</td>
                        <td className="border border-slate-300 px-2 py-1">{p.category}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{p.unitsSold}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatMoney(currency, p.netRevenue)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatMoney(currency, p.cost)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">{formatMoney(currency, p.netProfit)}</td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{p.marginPct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
