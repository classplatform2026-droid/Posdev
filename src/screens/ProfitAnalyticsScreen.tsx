import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  TrendingUp,
  Lock,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
  ArrowUpRight,
  ArrowDownRight,
  ArrowUpDown,
  ShoppingBag,
  Pencil,
  Check,
  X,
  WifiOff,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { api, isLikelyNetworkError } from '../services/api';
import {
  cacheProfitAnalyticsLocally,
  getLocallyCachedProfitAnalytics,
} from '../services/offlineQueue';
import { buildOfflineProfitAnalyticsReport } from '../utils/offlineProfitAnalytics';
import {
  computeAutoWidths,
  downloadXlsxWorkbook,
  ExcelRow,
  ExcelSheetData,
  XLS_STYLE,
} from '../utils/excelExport';
import { clearAppPrintArtifacts, printDomElement } from '../utils/printElement';
import {
  ProfitAnalyticsReport,
  ProfitRangePreset,
  ProfitTrendPoint,
  ProductProfitRow,
} from '../types';

type ChartGranularity = 'daily' | 'monthly';
type BreakdownTab = 'products' | 'categories' | 'orders';
type SortField = 'netProfit' | 'netRevenue' | 'cost' | 'marginPct' | 'unitsSold';
type MarginFilter = 'all' | 'healthy' | 'thin' | 'loss_or_missing';
type OrderStatusFilter = 'all' | 'completed' | 'refunded';

const PRESET_OPTIONS: Array<{ id: ProfitRangePreset; label: string }> = [
  { id: 'today', label: 'আজ' },
  { id: '7d', label: '৭ দিন' },
  { id: '30d', label: '৩০ দিন' },
  { id: 'month', label: 'এই মাস' },
  { id: 'year', label: 'এই বছর' },
  { id: 'all', label: 'সব' },
  { id: 'custom', label: 'কাস্টম' },
];

const MARGIN_FILTERS: Array<{ id: MarginFilter; label: string }> = [
  { id: 'all', label: 'সব' },
  { id: 'healthy', label: 'ভালো (≥১০%)' },
  { id: 'thin', label: 'কম (<১০%)' },
  { id: 'loss_or_missing', label: 'লস / ক্রয়মূল্য নেই' },
];



function formatMoney(currency: string, val: number): string {
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-${currency} ${formatted}` : `${currency} ${formatted}`;
}

function formatOrderTime(iso: string, timeZone?: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: timeZone || 'Asia/Dhaka',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export const ProfitAnalyticsScreen: React.FC = () => {
  const {
    storeInfo,
    subscriptionSnapshot,
    canUseFeature,
    setActiveScreen,
    sales,
    products,
    updateProduct,
    setSelectedSaleForReceipt,
    isOnline,
  } = usePos();

  const hasStandardAccess = canUseFeature('profit_analytics');

  useEffect(() => {
    return () => {
      clearAppPrintArtifacts();
    };
  }, []);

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
  const [isOfflineReport, setIsOfflineReport] = useState<boolean>(false);
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);

  const [activeTab, setActiveTab] = useState<BreakdownTab>('products');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [marginFilter, setMarginFilter] = useState<MarginFilter>('all');
  const [sortField, setSortField] = useState<SortField>('netProfit');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [orderSearch, setOrderSearch] = useState<string>('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatusFilter>('all');

  // Inline product cost editor state
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [editingCostValue, setEditingCostValue] = useState<string>('');
  const [savingCost, setSavingCost] = useState<boolean>(false);
  const [costFeedback, setCostFeedback] = useState<string | null>(null);

  const storeScope = storeInfo?.id || 'default';
  const profitCacheKey =
    preset === 'custom' ? `custom_${appliedCustom.start}_${appliedCustom.end}` : preset;

  const applyLocalOfflineReport = useCallback(() => {
    const localReport = buildOfflineProfitAnalyticsReport({
      sales,
      products,
      storeInfo,
      preset,
      startDate: appliedCustom.start,
      endDate: appliedCustom.end,
      planId: subscriptionSnapshot?.planId,
      planName: subscriptionSnapshot?.planName,
      retentionDays: subscriptionSnapshot?.retentionDays,
    });
    const cached = getLocallyCachedProfitAnalytics(profitCacheKey, storeScope);
    const chosen =
      localReport.kpis.completedOrders === 0 &&
      localReport.discountAndRefundImpact.refundedOrdersCount === 0 &&
      cached &&
      (cached.kpis.completedOrders > 0 || cached.discountAndRefundImpact.refundedOrdersCount > 0)
        ? cached
        : localReport;

    setReport(chosen);
    setIsOfflineReport(true);
    setErrorMsg(null);
    setHoveredChartIdx(null);
    if ((preset === 'year' || preset === 'all') && chosen.trendSeries.monthly.length > 1) {
      setGranularity('monthly');
    } else if (preset !== 'year' && preset !== 'all') {
      setGranularity('daily');
    }
  }, [
    sales,
    products,
    storeInfo,
    preset,
    appliedCustom.start,
    appliedCustom.end,
    subscriptionSnapshot?.planId,
    subscriptionSnapshot?.planName,
    subscriptionSnapshot?.retentionDays,
    profitCacheKey,
    storeScope,
  ]);

  const fetchReport = useCallback(async () => {
    if (!hasStandardAccess) {
      setServerLocked(true);
      setReport(null);
      setIsOfflineReport(false);
      setLoading(false);
      return;
    }

    setErrorMsg(null);
    setServerLocked(false);

    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      applyLocalOfflineReport();
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const data = await api.getProfitAnalytics(
        preset === 'custom'
          ? { preset: 'custom', startDate: appliedCustom.start, endDate: appliedCustom.end }
          : { preset }
      );
      setReport(data);
      setIsOfflineReport(false);
      cacheProfitAnalyticsLocally(profitCacheKey, data, storeScope);
      setHoveredChartIdx(null);
      if ((preset === 'year' || preset === 'all') && data.trendSeries.monthly.length > 1) {
        setGranularity('monthly');
      } else if (preset !== 'year' && preset !== 'all') {
        setGranularity('daily');
      }
    } catch (err: any) {
      if (err?.code === 'FEATURE_LOCKED' || err?.status === 403) {
        setServerLocked(true);
        setReport(null);
        setIsOfflineReport(false);
      } else if (isLikelyNetworkError(err)) {
        applyLocalOfflineReport();
      } else {
        setErrorMsg(err?.message || 'লাভ-ক্ষতির তথ্য লোড করা যায়নি।');
      }
    } finally {
      setLoading(false);
    }
  }, [
    hasStandardAccess,
    isOnline,
    preset,
    appliedCustom.start,
    appliedCustom.end,
    profitCacheKey,
    storeScope,
    applyLocalOfflineReport,
  ]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport, sales, products, subscriptionSnapshot?.planId]);

  const isLocked = !hasStandardAccess || serverLocked;
  const currency = report?.currency || storeInfo.currency || '৳';

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const activeSeries: ProfitTrendPoint[] = useMemo(() => {
    if (!report) return [];
    return granularity === 'monthly' && report.trendSeries.monthly.length > 0
      ? report.trendSeries.monthly
      : report.trendSeries.daily;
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

  const productTotals = useMemo(() => {
    const unitsSold = filteredProducts.reduce((s, p) => s + p.unitsSold, 0);
    const netRevenue = filteredProducts.reduce((s, p) => s + p.netRevenue, 0);
    const cost = filteredProducts.reduce((s, p) => s + p.cost, 0);
    const netProfit = filteredProducts.reduce((s, p) => s + p.netProfit, 0);
    const marginPct = netRevenue > 0 ? Math.round((netProfit / netRevenue) * 10000) / 100 : 0;
    return { unitsSold, netRevenue, cost, netProfit, marginPct };
  }, [filteredProducts]);

  const categoryTotals = useMemo(() => {
    const rows = report?.categoryBreakdown || [];
    const unitsSold = rows.reduce((s, c) => s + c.unitsSold, 0);
    const netRevenue = rows.reduce((s, c) => s + c.netRevenue, 0);
    const cost = rows.reduce((s, c) => s + c.cost, 0);
    const discountAllocated = rows.reduce((s, c) => s + c.discountAllocated, 0);
    const netProfit = rows.reduce((s, c) => s + c.netProfit, 0);
    const marginPct = netRevenue > 0 ? Math.round((netProfit / netRevenue) * 10000) / 100 : 0;
    return { unitsSold, netRevenue, cost, discountAllocated, netProfit, marginPct };
  }, [report]);

  const filteredOrders = useMemo(() => {
    const list = report?.orderBreakdown || [];
    const q = orderSearch.trim().toLowerCase();
    return list.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (
        q &&
        !o.invoiceNo.toLowerCase().includes(q) &&
        !o.customerName.toLowerCase().includes(q) &&
        !o.paymentMethod.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [report?.orderBreakdown, orderSearch, orderStatusFilter]);

  const orderTotals = useMemo(() => {
    const completed = filteredOrders.filter((o) => o.status === 'completed' || o.status === 'partially_refunded');
    const revenue = completed.reduce((s, o) => s + o.revenue, 0);
    const cost = completed.reduce((s, o) => s + o.cost, 0);
    const discount = completed.reduce((s, o) => s + o.discount, 0);
    const netProfit = completed.reduce((s, o) => s + o.netProfit, 0);
    const marginPct = revenue > 0 ? Math.round((netProfit / revenue) * 10000) / 100 : 0;
    return { revenue, cost, discount, netProfit, marginPct };
  }, [filteredOrders]);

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

  const handleStartEditCost = (row: ProductProfitRow) => {
    const catalogProd = productById.get(row.productId);
    const currentUnitCost =
      catalogProd?.costPrice ??
      row.currentCostPrice ??
      (row.unitsSold > 0 ? Math.round((row.cost / row.unitsSold) * 100) / 100 : 0);
    setEditingProductId(row.productId);
    setEditingCostValue(currentUnitCost > 0 ? String(currentUnitCost) : '');
    setCostFeedback(null);
  };

  const handleSaveInlineCost = async (row: ProductProfitRow) => {
    const numeric = Number(editingCostValue);
    if (!Number.isFinite(numeric) || numeric < 0) {
      setCostFeedback('সঠিক ক্রয়মূল্য লিখুন');
      return;
    }
    if (!productById.has(row.productId)) {
      setCostFeedback('পণ্যটি ক্যাটালগে পাওয়া যায়নি');
      return;
    }

    setSavingCost(true);
    setCostFeedback(null);
    try {
      await updateProduct(row.productId, { costPrice: numeric });
      setEditingProductId(null);
      await fetchReport();
    } catch (err: any) {
      setCostFeedback(err?.message || 'ক্রয়মূল্য সেভ করা যায়নি');
    } finally {
      setSavingCost(false);
    }
  };

  const handleOpenOrderReceipt = (orderId: string, invoiceNo: string) => {
    const match = sales.find((s) => s.id === orderId || s.invoiceNo === invoiceNo);
    if (match) {
      setSelectedSaleForReceipt(match);
    }
  };

  const handleExportExcel = () => {
    if (!report) return;
    const cur = report.currency || storeInfo.currency || '৳';
    const generatedAt = new Date().toLocaleString('en-GB', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: report.timezone || 'Asia/Dhaka',
    });

    const profitStyle = (val: number) =>
      val >= 0 ? XLS_STYLE.TD_PROFIT_POS : XLS_STYLE.TD_PROFIT_NEG;
    const totalProfitStyle = (val: number) =>
      val >= 0 ? XLS_STYLE.TOTAL_PROFIT_POS : XLS_STYLE.TOTAL_PROFIT_NEG;
    const marginStyle = (pct: number) =>
      pct >= 10 ? XLS_STYLE.TD_PCT_POS : pct >= 0 ? XLS_STYLE.TD_PCT_WARN : XLS_STYLE.TD_PCT_NEG;

    const sheets: ExcelSheetData[] = [];

    // ----------------------------------------------------------
    // SHEET 1: EXECUTIVE SUMMARY DASHBOARD
    // ----------------------------------------------------------
    const topCategories = [...report.categoryBreakdown].slice(0, 5);
    const topProducts = [...report.productBreakdown].slice(0, 5);

    const summaryRows: ExcelRow[] = [
      {
        height: 30,
        cells: [
          { value: `PROFIT & LOSS ANALYTICS — ${report.storeName}`, style: XLS_STYLE.TITLE_BANNER },
          { value: '', style: XLS_STYLE.TITLE_BANNER },
          { value: '', style: XLS_STYLE.TITLE_BANNER },
          { value: '', style: XLS_STYLE.TITLE_BANNER },
        ],
      },
      {
        height: 20,
        cells: [
          {
            value: `${storeInfo.branch ? `${storeInfo.branch} · ` : ''}Period: ${report.range.startDate} → ${report.range.endDate} · Timezone: ${report.timezone} · Generated: ${generatedAt}`,
            style: XLS_STYLE.SUBTITLE_BANNER,
          },
          { value: '', style: XLS_STYLE.SUBTITLE_BANNER },
          { value: '', style: XLS_STYLE.SUBTITLE_BANNER },
          { value: '', style: XLS_STYLE.SUBTITLE_BANNER },
        ],
      },
      { height: 10, cells: [] },
      {
        height: 20,
        cells: [
          { value: 'NET REALIZED PROFIT', style: XLS_STYLE.KPI_CARD_LABEL },
          { value: 'GROSS REVENUE', style: XLS_STYLE.KPI_CARD_LABEL },
          { value: 'TOTAL COST (COGS)', style: XLS_STYLE.KPI_CARD_LABEL },
          { value: 'PROFIT MARGIN', style: XLS_STYLE.KPI_CARD_LABEL },
        ],
      },
      {
        height: 28,
        cells: [
          { value: report.kpis.netProfit, type: 'number', style: XLS_STYLE.KPI_CARD_VAL_GREEN },
          { value: report.kpis.grossRevenue, type: 'number', style: XLS_STYLE.KPI_CARD_VAL_BLUE },
          { value: report.kpis.totalCost, type: 'number', style: XLS_STYLE.KPI_CARD_VAL_VIOLET },
          { value: report.kpis.profitMarginPct, type: 'number', style: XLS_STYLE.KPI_CARD_VAL_AMBER },
        ],
      },
      { height: 12, cells: [] },
      {
        height: 24,
        cells: [
          { value: 'EXECUTIVE PROFIT BRIDGE & ORDER METRICS', style: XLS_STYLE.SEC_BLUE },
          { value: '', style: XLS_STYLE.SEC_BLUE },
          { value: '', style: XLS_STYLE.SEC_BLUE },
          { value: '', style: XLS_STYLE.SEC_BLUE },
        ],
      },
      {
        height: 22,
        cells: [
          { value: 'Metric', style: XLS_STYLE.TH_LEFT },
          { value: `Amount (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: 'Share / Count', style: XLS_STYLE.TH_RIGHT },
          { value: 'Notes', style: XLS_STYLE.TH_LEFT },
        ],
      },
      {
        cells: [
          { value: 'Gross Revenue', style: XLS_STYLE.TD_TEXT },
          { value: report.kpis.grossRevenue, type: 'number', style: XLS_STYLE.TD_MONEY },
          { value: report.kpis.completedOrders, type: 'number', style: XLS_STYLE.TD_INT },
          { value: 'Completed orders in selected period', style: XLS_STYLE.TD_TEXT },
        ],
      },
      {
        cells: [
          { value: 'Net Revenue (Excl. Tax)', style: XLS_STYLE.TD_TEXT_ALT },
          { value: report.kpis.netRevenue, type: 'number', style: XLS_STYLE.TD_MONEY_ALT },
          { value: report.kpis.itemsSold, type: 'number', style: XLS_STYLE.TD_INT_ALT },
          { value: `Total items sold · Tax: ${cur} ${report.kpis.totalTax.toFixed(2)}`, style: XLS_STYLE.TD_TEXT_ALT },
        ],
      },
      {
        cells: [
          { value: 'Total Product Cost (COGS)', style: XLS_STYLE.TD_TEXT },
          { value: report.kpis.totalCost, type: 'number', style: XLS_STYLE.TD_MONEY },
          {
            value: report.kpis.netRevenue > 0 ? (report.kpis.totalCost / report.kpis.netRevenue) * 100 : 0,
            type: 'number',
            style: XLS_STYLE.TD_PCT_WARN,
          },
          { value: 'Cost ratio of net revenue', style: XLS_STYLE.TD_TEXT },
        ],
      },
      {
        cells: [
          { value: 'Gross Profit Before Discount', style: XLS_STYLE.TD_TEXT_ALT },
          { value: report.discountAndRefundImpact.grossProfitBeforeDiscount, type: 'number', style: XLS_STYLE.TD_MONEY_ALT },
          { value: '', style: XLS_STYLE.TD_TEXT_ALT },
          { value: 'Item markup before POS discounts', style: XLS_STYLE.TD_TEXT_ALT },
        ],
      },
      {
        cells: [
          { value: 'Less: POS Discounts Given', style: XLS_STYLE.TD_TEXT },
          { value: -report.discountAndRefundImpact.totalDiscountGiven, type: 'number', style: XLS_STYLE.TD_AMBER_MONEY },
          { value: report.discountAndRefundImpact.discountedOrdersCount, type: 'number', style: XLS_STYLE.TD_INT },
          {
            value: `Discounted orders (${report.discountAndRefundImpact.discountErosionPct.toFixed(2)}% profit erosion)`,
            style: XLS_STYLE.TD_TEXT,
          },
        ],
      },
      {
        cells: [
          { value: 'Refunded Profit Reversed (Memo)', style: XLS_STYLE.TD_TEXT_ALT },
          { value: -report.discountAndRefundImpact.refundedProfitReversed, type: 'number', style: XLS_STYLE.TD_PROFIT_NEG },
          { value: report.discountAndRefundImpact.refundedOrdersCount, type: 'number', style: XLS_STYLE.TD_INT_ALT },
          {
            value: `Refunded orders (${cur} ${report.discountAndRefundImpact.refundedRevenue.toFixed(2)} revenue reversed)`,
            style: XLS_STYLE.TD_TEXT_ALT,
          },
        ],
      },
      {
        height: 23,
        cells: [
          { value: 'Net Realized Profit', style: XLS_STYLE.TOTAL_LABEL },
          { value: report.kpis.netProfit, type: 'number', style: totalProfitStyle(report.kpis.netProfit) },
          { value: report.kpis.profitMarginPct, type: 'number', style: XLS_STYLE.TOTAL_PCT },
          { value: `Avg ${cur} ${report.kpis.averageProfitPerOrder.toFixed(2)} profit / order`, style: XLS_STYLE.TOTAL_LABEL },
        ],
      },
    ];

    const summaryMerges = [
      { startRow: 1, startCol: 1, endRow: 1, endCol: 4 },
      { startRow: 2, startCol: 1, endRow: 2, endCol: 4 },
      { startRow: 7, startCol: 1, endRow: 7, endCol: 4 },
    ];

    if (topCategories.length > 0) {
      summaryRows.push({ height: 12, cells: [] });
      const catBannerRow = summaryRows.length + 1;
      summaryMerges.push({ startRow: catBannerRow, startCol: 1, endRow: catBannerRow, endCol: 4 });
      summaryRows.push({
        height: 24,
        cells: [
          { value: 'TOP CATEGORIES BY NET PROFIT', style: XLS_STYLE.SEC_EMERALD },
          { value: '', style: XLS_STYLE.SEC_EMERALD },
          { value: '', style: XLS_STYLE.SEC_EMERALD },
          { value: '', style: XLS_STYLE.SEC_EMERALD },
        ],
      });
      summaryRows.push({
        height: 22,
        cells: [
          { value: 'Category', style: XLS_STYLE.TH_LEFT },
          { value: `Net Revenue (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Net Profit (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: 'Margin (%)', style: XLS_STYLE.TH_RIGHT },
        ],
      });
      topCategories.forEach((c, idx) => {
        const alt = idx % 2 === 1;
        summaryRows.push({
          cells: [
            { value: c.category, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
            { value: c.netRevenue, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
            { value: c.netProfit, type: 'number', style: profitStyle(c.netProfit) },
            { value: c.marginPct, type: 'number', style: marginStyle(c.marginPct) },
          ],
        });
      });
    }

    if (topProducts.length > 0) {
      summaryRows.push({ height: 12, cells: [] });
      const prodBannerRow = summaryRows.length + 1;
      summaryMerges.push({ startRow: prodBannerRow, startCol: 1, endRow: prodBannerRow, endCol: 4 });
      summaryRows.push({
        height: 24,
        cells: [
          { value: 'TOP 5 MOST PROFITABLE PRODUCTS', style: XLS_STYLE.SEC_VIOLET },
          { value: '', style: XLS_STYLE.SEC_VIOLET },
          { value: '', style: XLS_STYLE.SEC_VIOLET },
          { value: '', style: XLS_STYLE.SEC_VIOLET },
        ],
      });
      summaryRows.push({
        height: 22,
        cells: [
          { value: 'Product Name', style: XLS_STYLE.TH_LEFT },
          { value: 'Units Sold', style: XLS_STYLE.TH_RIGHT },
          { value: `Net Profit (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: 'Margin (%)', style: XLS_STYLE.TH_RIGHT },
        ],
      });
      topProducts.forEach((p, idx) => {
        const alt = idx % 2 === 1;
        summaryRows.push({
          cells: [
            { value: p.name, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
            { value: p.unitsSold, type: 'number', style: alt ? XLS_STYLE.TD_INT_ALT : XLS_STYLE.TD_INT },
            { value: p.netProfit, type: 'number', style: profitStyle(p.netProfit) },
            { value: p.marginPct, type: 'number', style: marginStyle(p.marginPct) },
          ],
        });
      });
    }

    sheets.push({
      name: 'Summary',
      tabColor: 'FF1E3A8A',
      showGridLines: false,
      landscape: true,
      colWidths: [34, 24, 22, 44],
      merges: summaryMerges,
      rows: summaryRows,
    });

    // ----------------------------------------------------------
    // SHEET 2: CATEGORY BREAKDOWN (with live SUM formulas + AutoFilter)
    // ----------------------------------------------------------
    const catRows: ExcelRow[] = [
      {
        height: 26,
        cells: [
          { value: `CATEGORY PROFIT BREAKDOWN (${report.range.startDate} → ${report.range.endDate})`, style: XLS_STYLE.SEC_EMERALD },
          ...Array(10).fill({ value: '', style: XLS_STYLE.SEC_EMERALD }),
        ],
      },
      {
        height: 22,
        cells: [
          { value: '#', style: XLS_STYLE.TH_CENTER },
          { value: 'Category', style: XLS_STYLE.TH_LEFT },
          { value: 'Products', style: XLS_STYLE.TH_RIGHT },
          { value: 'Units Sold', style: XLS_STYLE.TH_RIGHT },
          { value: `Gross Revenue (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Discount (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Net Revenue (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Cost (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Net Profit (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: 'Margin (%)', style: XLS_STYLE.TH_RIGHT },
          { value: 'Profit Share (%)', style: XLS_STYLE.TH_RIGHT },
        ],
      },
    ];

    let catGrossSum = 0;
    report.categoryBreakdown.forEach((c, idx) => {
      catGrossSum += c.grossRevenue;
      const alt = idx % 2 === 1;
      catRows.push({
        cells: [
          { value: idx + 1, type: 'number', style: alt ? XLS_STYLE.TD_INDEX_ALT : XLS_STYLE.TD_INDEX },
          { value: c.category, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
          { value: c.productCount, type: 'number', style: alt ? XLS_STYLE.TD_INT_ALT : XLS_STYLE.TD_INT },
          { value: c.unitsSold, type: 'number', style: alt ? XLS_STYLE.TD_INT_ALT : XLS_STYLE.TD_INT },
          { value: c.grossRevenue, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: c.discountAllocated, type: 'number', style: c.discountAllocated > 0 ? XLS_STYLE.TD_AMBER_MONEY : alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: c.netRevenue, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: c.cost, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: c.netProfit, type: 'number', style: profitStyle(c.netProfit) },
          { value: c.marginPct, type: 'number', style: marginStyle(c.marginPct) },
          { value: c.shareOfProfitPct, type: 'number', style: XLS_STYLE.TD_PCT_POS },
        ],
      });
    });

    const catStartRow = 3;
    const catEndRow = 2 + report.categoryBreakdown.length;
    const catTotalRowNum = catEndRow + 1;
    const hasCatData = report.categoryBreakdown.length > 0;

    catRows.push({
      height: 23,
      cells: [
        { value: '', style: XLS_STYLE.TOTAL_LABEL },
        { value: `TOTAL (${report.categoryBreakdown.length} Categories)`, style: XLS_STYLE.TOTAL_LABEL },
        {
          value: report.categoryBreakdown.reduce((s, c) => s + c.productCount, 0),
          type: 'number',
          formula: hasCatData ? `SUM(C${catStartRow}:C${catEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_INT,
        },
        {
          value: categoryTotals.unitsSold,
          type: 'number',
          formula: hasCatData ? `SUM(D${catStartRow}:D${catEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_INT,
        },
        {
          value: catGrossSum,
          type: 'number',
          formula: hasCatData ? `SUM(E${catStartRow}:E${catEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: categoryTotals.discountAllocated,
          type: 'number',
          formula: hasCatData ? `SUM(F${catStartRow}:F${catEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: categoryTotals.netRevenue,
          type: 'number',
          formula: hasCatData ? `SUM(G${catStartRow}:G${catEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: categoryTotals.cost,
          type: 'number',
          formula: hasCatData ? `SUM(H${catStartRow}:H${catEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: categoryTotals.netProfit,
          type: 'number',
          formula: hasCatData ? `SUM(I${catStartRow}:I${catEndRow})` : undefined,
          style: totalProfitStyle(categoryTotals.netProfit),
        },
        {
          value: categoryTotals.marginPct,
          type: 'number',
          formula: hasCatData ? `IF(G${catTotalRowNum}>0,(I${catTotalRowNum}/G${catTotalRowNum})*100,0)` : undefined,
          style: XLS_STYLE.TOTAL_PCT,
        },
        {
          value: hasCatData ? 100 : 0,
          type: 'number',
          formula: hasCatData ? `SUM(K${catStartRow}:K${catEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_PCT,
        },
      ],
    });

    sheets.push({
      name: 'Categories',
      tabColor: 'FF047857',
      freezeRow: 2,
      landscape: true,
      autoFilter: hasCatData ? { startRow: 2, startCol: 1, endRow: catEndRow, endCol: 11 } : undefined,
      colWidths: computeAutoWidths(catRows, [6, 22, 11, 12, 18, 15, 18, 16, 18, 13, 16]),
      merges: [{ startRow: 1, startCol: 1, endRow: 1, endCol: 11 }],
      rows: catRows,
    });

    // ----------------------------------------------------------
    // SHEET 3: PRODUCT BREAKDOWN (with live SUM formulas + AutoFilter)
    // ----------------------------------------------------------
    const prodRows: ExcelRow[] = [
      {
        height: 26,
        cells: [
          { value: `PRODUCT PROFIT BREAKDOWN (${filteredProducts.length} Products)`, style: XLS_STYLE.SEC_BLUE },
          ...Array(12).fill({ value: '', style: XLS_STYLE.SEC_BLUE }),
        ],
      },
      {
        height: 22,
        cells: [
          { value: '#', style: XLS_STYLE.TH_CENTER },
          { value: 'Product Name', style: XLS_STYLE.TH_LEFT },
          { value: 'SKU', style: XLS_STYLE.TH_LEFT },
          { value: 'Category', style: XLS_STYLE.TH_LEFT },
          { value: 'Units Sold', style: XLS_STYLE.TH_RIGHT },
          { value: `Unit Cost (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Gross Revenue (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Discount (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Net Revenue (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Total Cost (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: `Net Profit (${cur})`, style: XLS_STYLE.TH_RIGHT },
          { value: 'Margin (%)', style: XLS_STYLE.TH_RIGHT },
          { value: 'Cost Status', style: XLS_STYLE.TH_CENTER },
        ],
      },
    ];

    let prodGrossSum = 0;
    let prodDiscSum = 0;
    filteredProducts.forEach((p, idx) => {
      prodGrossSum += p.grossRevenue;
      prodDiscSum += p.discountAllocated;
      const alt = idx % 2 === 1;
      const unitCost =
        p.currentCostPrice ??
        (p.unitsSold > 0 ? Math.round((p.cost / p.unitsSold) * 100) / 100 : 0);
      prodRows.push({
        cells: [
          { value: idx + 1, type: 'number', style: alt ? XLS_STYLE.TD_INDEX_ALT : XLS_STYLE.TD_INDEX },
          { value: p.name, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
          { value: p.sku, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
          { value: p.category, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
          { value: p.unitsSold, type: 'number', style: alt ? XLS_STYLE.TD_INT_ALT : XLS_STYLE.TD_INT },
          { value: unitCost, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: p.grossRevenue, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: p.discountAllocated, type: 'number', style: p.discountAllocated > 0 ? XLS_STYLE.TD_AMBER_MONEY : alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: p.netRevenue, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: p.cost, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
          { value: p.netProfit, type: 'number', style: profitStyle(p.netProfit) },
          { value: p.marginPct, type: 'number', style: marginStyle(p.marginPct) },
          {
            value: p.hasMissingCost ? 'Missing Cost' : 'OK',
            style: p.hasMissingCost ? XLS_STYLE.TD_STATUS_WARN : XLS_STYLE.TD_STATUS_OK,
          },
        ],
      });
    });

    const prodStartRow = 3;
    const prodEndRow = 2 + filteredProducts.length;
    const prodTotalRowNum = prodEndRow + 1;
    const hasProdData = filteredProducts.length > 0;

    prodRows.push({
      height: 23,
      cells: [
        { value: '', style: XLS_STYLE.TOTAL_LABEL },
        { value: `TOTAL (${filteredProducts.length} Products)`, style: XLS_STYLE.TOTAL_LABEL },
        { value: '', style: XLS_STYLE.TOTAL_LABEL },
        { value: '', style: XLS_STYLE.TOTAL_LABEL },
        {
          value: productTotals.unitsSold,
          type: 'number',
          formula: hasProdData ? `SUM(E${prodStartRow}:E${prodEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_INT,
        },
        { value: '', style: XLS_STYLE.TOTAL_LABEL },
        {
          value: prodGrossSum,
          type: 'number',
          formula: hasProdData ? `SUM(G${prodStartRow}:G${prodEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: prodDiscSum,
          type: 'number',
          formula: hasProdData ? `SUM(H${prodStartRow}:H${prodEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: productTotals.netRevenue,
          type: 'number',
          formula: hasProdData ? `SUM(I${prodStartRow}:I${prodEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: productTotals.cost,
          type: 'number',
          formula: hasProdData ? `SUM(J${prodStartRow}:J${prodEndRow})` : undefined,
          style: XLS_STYLE.TOTAL_MONEY,
        },
        {
          value: productTotals.netProfit,
          type: 'number',
          formula: hasProdData ? `SUM(K${prodStartRow}:K${prodEndRow})` : undefined,
          style: totalProfitStyle(productTotals.netProfit),
        },
        {
          value: productTotals.marginPct,
          type: 'number',
          formula: hasProdData ? `IF(I${prodTotalRowNum}>0,(K${prodTotalRowNum}/I${prodTotalRowNum})*100,0)` : undefined,
          style: XLS_STYLE.TOTAL_PCT,
        },
        { value: '', style: XLS_STYLE.TOTAL_LABEL },
      ],
    });

    sheets.push({
      name: 'Products',
      tabColor: 'FF2563EB',
      freezeRow: 2,
      landscape: true,
      autoFilter: hasProdData ? { startRow: 2, startCol: 1, endRow: prodEndRow, endCol: 13 } : undefined,
      colWidths: computeAutoWidths(prodRows, [6, 26, 14, 16, 12, 15, 18, 15, 18, 16, 18, 13, 15]),
      merges: [{ startRow: 1, startCol: 1, endRow: 1, endCol: 13 }],
      rows: prodRows,
    });

    // ----------------------------------------------------------
    // SHEET 4: ORDER BREAKDOWN (with SUMIF completed formulas)
    // ----------------------------------------------------------
    if (filteredOrders.length > 0) {
      const ordRows: ExcelRow[] = [
        {
          height: 26,
          cells: [
            { value: `ORDER PROFIT BREAKDOWN (${filteredOrders.length} Orders)`, style: XLS_STYLE.SEC_VIOLET },
            ...Array(11).fill({ value: '', style: XLS_STYLE.SEC_VIOLET }),
          ],
        },
        {
          height: 22,
          cells: [
            { value: '#', style: XLS_STYLE.TH_CENTER },
            { value: 'Invoice No', style: XLS_STYLE.TH_LEFT },
            { value: 'Date & Time', style: XLS_STYLE.TH_LEFT },
            { value: 'Customer', style: XLS_STYLE.TH_LEFT },
            { value: 'Payment', style: XLS_STYLE.TH_CENTER },
            { value: 'Status', style: XLS_STYLE.TH_CENTER },
            { value: 'Items', style: XLS_STYLE.TH_RIGHT },
            { value: `Revenue (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: `Cost (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: `Discount (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: `Net Profit (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: 'Margin (%)', style: XLS_STYLE.TH_RIGHT },
          ],
        },
      ];

      let ordItemsSum = 0;
      filteredOrders.forEach((o, idx) => {
        if (o.status === 'completed' || o.status === 'partially_refunded') ordItemsSum += o.itemsCount;
        const alt = idx % 2 === 1;
        const isRefund = o.status === 'refunded';
        const isPartial = o.status === 'partially_refunded';
        ordRows.push({
          cells: [
            { value: idx + 1, type: 'number', style: alt ? XLS_STYLE.TD_INDEX_ALT : XLS_STYLE.TD_INDEX },
            { value: o.invoiceNo, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
            { value: formatOrderTime(o.createdAt, report.timezone), style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
            { value: o.customerName, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
            { value: o.paymentMethod, style: alt ? XLS_STYLE.TD_TEXT_CENTER_ALT : XLS_STYLE.TD_TEXT_CENTER },
            {
              value: isRefund ? 'Refunded' : isPartial ? 'Partial Refund' : 'Completed',
              style: isRefund || isPartial ? XLS_STYLE.TD_STATUS_WARN : XLS_STYLE.TD_STATUS_OK,
            },
            { value: o.itemsCount, type: 'number', style: alt ? XLS_STYLE.TD_INT_ALT : XLS_STYLE.TD_INT },
            { value: o.revenue, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
            { value: o.cost, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
            { value: o.discount, type: 'number', style: o.discount > 0 ? XLS_STYLE.TD_AMBER_MONEY : alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
            { value: o.netProfit, type: 'number', style: profitStyle(o.netProfit) },
            { value: o.marginPct, type: 'number', style: marginStyle(o.marginPct) },
          ],
        });
      });

      const ordStartRow = 3;
      const ordEndRow = 2 + filteredOrders.length;
      const ordTotalRowNum = ordEndRow + 1;

      ordRows.push({
        height: 23,
        cells: [
          { value: '', style: XLS_STYLE.TOTAL_LABEL },
          { value: 'TOTAL (Completed & Partial)', style: XLS_STYLE.TOTAL_LABEL },
          { value: '', style: XLS_STYLE.TOTAL_LABEL },
          { value: '', style: XLS_STYLE.TOTAL_LABEL },
          { value: '', style: XLS_STYLE.TOTAL_LABEL },
          { value: '', style: XLS_STYLE.TOTAL_LABEL },
          {
            value: ordItemsSum,
            type: 'number',
            formula: `SUMIF(F${ordStartRow}:F${ordEndRow},"Completed",G${ordStartRow}:G${ordEndRow})+SUMIF(F${ordStartRow}:F${ordEndRow},"Partial Refund",G${ordStartRow}:G${ordEndRow})`,
            style: XLS_STYLE.TOTAL_INT,
          },
          {
            value: orderTotals.revenue,
            type: 'number',
            formula: `SUMIF(F${ordStartRow}:F${ordEndRow},"Completed",H${ordStartRow}:H${ordEndRow})+SUMIF(F${ordStartRow}:F${ordEndRow},"Partial Refund",H${ordStartRow}:H${ordEndRow})`,
            style: XLS_STYLE.TOTAL_MONEY,
          },
          {
            value: orderTotals.cost,
            type: 'number',
            formula: `SUMIF(F${ordStartRow}:F${ordEndRow},"Completed",I${ordStartRow}:I${ordEndRow})+SUMIF(F${ordStartRow}:F${ordEndRow},"Partial Refund",I${ordStartRow}:I${ordEndRow})`,
            style: XLS_STYLE.TOTAL_MONEY,
          },
          {
            value: orderTotals.discount,
            type: 'number',
            formula: `SUMIF(F${ordStartRow}:F${ordEndRow},"Completed",J${ordStartRow}:J${ordEndRow})+SUMIF(F${ordStartRow}:F${ordEndRow},"Partial Refund",J${ordStartRow}:J${ordEndRow})`,
            style: XLS_STYLE.TOTAL_MONEY,
          },
          {
            value: orderTotals.netProfit,
            type: 'number',
            formula: `SUMIF(F${ordStartRow}:F${ordEndRow},"Completed",K${ordStartRow}:K${ordEndRow})+SUMIF(F${ordStartRow}:F${ordEndRow},"Partial Refund",K${ordStartRow}:K${ordEndRow})`,
            style: totalProfitStyle(orderTotals.netProfit),
          },
          {
            value: orderTotals.marginPct,
            type: 'number',
            formula: `IF(H${ordTotalRowNum}>0,(K${ordTotalRowNum}/H${ordTotalRowNum})*100,0)`,
            style: XLS_STYLE.TOTAL_PCT,
          },
        ],
      });

      sheets.push({
        name: 'Orders',
        tabColor: 'FF6D28D9',
        freezeRow: 2,
        landscape: true,
        autoFilter: { startRow: 2, startCol: 1, endRow: ordEndRow, endCol: 12 },
        colWidths: computeAutoWidths(ordRows, [6, 18, 22, 20, 13, 13, 10, 16, 16, 15, 16, 13]),
        merges: [{ startRow: 1, startCol: 1, endRow: 1, endCol: 12 }],
        rows: ordRows,
      });
    }

    // ----------------------------------------------------------
    // SHEET 5: TREND SERIES
    // ----------------------------------------------------------
    if (activeSeries.length > 0) {
      const trendRows: ExcelRow[] = [
        {
          height: 26,
          cells: [
            {
              value: granularity === 'monthly' ? 'MONTHLY PROFIT TREND' : 'DAILY PROFIT TREND',
              style: XLS_STYLE.SEC_TEAL,
            },
            ...Array(8).fill({ value: '', style: XLS_STYLE.SEC_TEAL }),
          ],
        },
        {
          height: 22,
          cells: [
            { value: 'Period Key', style: XLS_STYLE.TH_LEFT },
            { value: 'Label', style: XLS_STYLE.TH_LEFT },
            { value: 'Orders', style: XLS_STYLE.TH_RIGHT },
            { value: 'Items Sold', style: XLS_STYLE.TH_RIGHT },
            { value: `Revenue (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: `Cost (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: `Discount (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: `Net Profit (${cur})`, style: XLS_STYLE.TH_RIGHT },
            { value: 'Margin (%)', style: XLS_STYLE.TH_RIGHT },
          ],
        },
      ];

      let tOrders = 0;
      let tItems = 0;
      let tRev = 0;
      let tTax = 0;
      let tCost = 0;
      let tDisc = 0;
      let tProf = 0;

      activeSeries.forEach((pt, idx) => {
        tOrders += pt.transactions;
        tItems += pt.itemsSold;
        tRev += pt.revenue;
        tTax += pt.tax;
        tCost += pt.cost;
        tDisc += pt.discount;
        tProf += pt.profit;
        const alt = idx % 2 === 1;
        trendRows.push({
          cells: [
            { value: pt.periodKey, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
            { value: pt.label, style: alt ? XLS_STYLE.TD_TEXT_ALT : XLS_STYLE.TD_TEXT },
            { value: pt.transactions, type: 'number', style: alt ? XLS_STYLE.TD_INT_ALT : XLS_STYLE.TD_INT },
            { value: pt.itemsSold, type: 'number', style: alt ? XLS_STYLE.TD_INT_ALT : XLS_STYLE.TD_INT },
            { value: pt.revenue, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
            { value: pt.cost, type: 'number', style: alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
            { value: pt.discount, type: 'number', style: pt.discount > 0 ? XLS_STYLE.TD_AMBER_MONEY : alt ? XLS_STYLE.TD_MONEY_ALT : XLS_STYLE.TD_MONEY },
            { value: pt.profit, type: 'number', style: profitStyle(pt.profit) },
            { value: pt.marginPct, type: 'number', style: marginStyle(pt.marginPct) },
          ],
        });
      });

      const trStartRow = 3;
      const trEndRow = 2 + activeSeries.length;
      const trTotalRowNum = trEndRow + 1;
      const tNetRev = Math.max(0, tRev - tTax);
      const tMargin = tNetRev > 0 ? (tProf / tNetRev) * 100 : 0;

      trendRows.push({
        height: 23,
        cells: [
          { value: 'TOTAL', style: XLS_STYLE.TOTAL_LABEL },
          { value: `${activeSeries.length} periods`, style: XLS_STYLE.TOTAL_LABEL },
          {
            value: tOrders,
            type: 'number',
            formula: `SUM(C${trStartRow}:C${trEndRow})`,
            style: XLS_STYLE.TOTAL_INT,
          },
          {
            value: tItems,
            type: 'number',
            formula: `SUM(D${trStartRow}:D${trEndRow})`,
            style: XLS_STYLE.TOTAL_INT,
          },
          {
            value: tRev,
            type: 'number',
            formula: `SUM(E${trStartRow}:E${trEndRow})`,
            style: XLS_STYLE.TOTAL_MONEY,
          },
          {
            value: tCost,
            type: 'number',
            formula: `SUM(F${trStartRow}:F${trEndRow})`,
            style: XLS_STYLE.TOTAL_MONEY,
          },
          {
            value: tDisc,
            type: 'number',
            formula: `SUM(G${trStartRow}:G${trEndRow})`,
            style: XLS_STYLE.TOTAL_MONEY,
          },
          {
            value: tProf,
            type: 'number',
            formula: `SUM(H${trStartRow}:H${trEndRow})`,
            style: totalProfitStyle(tProf),
          },
          {
            value: tMargin,
            type: 'number',
            formula: `IF(E${trTotalRowNum}>0,(H${trTotalRowNum}/E${trTotalRowNum})*100,0)`,
            style: XLS_STYLE.TOTAL_PCT,
          },
        ],
      });

      sheets.push({
        name: 'Trends',
        tabColor: 'FF0F766E',
        freezeRow: 2,
        landscape: true,
        autoFilter: { startRow: 2, startCol: 1, endRow: trEndRow, endCol: 9 },
        colWidths: computeAutoWidths(trendRows, [15, 16, 12, 12, 18, 16, 15, 18, 13]),
        merges: [{ startRow: 1, startCol: 1, endRow: 1, endCol: 9 }],
        rows: trendRows,
      });
    }

    downloadXlsxWorkbook(
      `profit-report-${report.range.startDate}-to-${report.range.endDate}.xlsx`,
      sheets,
      cur
    );
  };

  // Chart SVG math
  const chartModel = useMemo(() => {
    const W = 720;
    const H = 200;
    const padLeft = 10;
    const padRight = 10;
    const padTop = 14;
    const padBottom = 24;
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

    const maxVal = Math.max(100, ...activeSeries.map((d) => Math.max(d.revenue, d.cost, d.profit)));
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
  // FREE PLAN LOCKED VIEW (MINIMAL)
  // ------------------------------------------------------------------
  if (isLocked) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 sm:p-8 text-center space-y-5">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-slate-900 tracking-tight">
              লাভ-ক্ষতি বিশ্লেষণ (Profit Analytics)
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              Standard প্ল্যানে (৳399/মাস) পণ্য ও ক্যাটাগরি ভিত্তিক নিট লাভ, মার্জিন এবং ডিসকাউন্ট-রিফান্ড রিপোর্ট আনলক করুন।
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setActiveScreen('pricing')}
              className="w-full sm:w-auto px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Upgrade to Standard
            </button>
            <button
              type="button"
              onClick={() => setActiveScreen('dashboard')}
              className="w-full sm:w-auto px-4 py-2.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              ড্যাশবোর্ডে ফিরে যান
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // STANDARD PLAN PROFIT ANALYTICS WORKSPACE (MINIMAL + WORKABLE)
  // ------------------------------------------------------------------
  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-4">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            লাভ-ক্ষতি বিশ্লেষণ
          </h1>
          {report ? (
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {report.range.startDate} → {report.range.endDate}
              {report.retentionMeta.includesArchivedSummaries ? ' · Archive Summary' : ''}
            </span>
          ) : (
            <span className="text-xs text-slate-400">লোড হচ্ছে...</span>
          )}
          {isOfflineReport && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
              <WifiOff className="w-3 h-3 text-amber-600" />
              <span>অফলাইন লোকাল হিসাব</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchReport}
            disabled={loading}
            title="রিফ্রেশ"
            className="p-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-slate-600 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!report || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel ডাউনলোড</span>
          </button>

          <button
            type="button"
            onClick={() => {
              printDomElement('printable-profit-report', {
                pageSize: 'A4',
                margin: '10mm',
                variantClassName: 'print-variant-report',
                title: `Profit Analytics — ${storeInfo.name}`,
                fileName: `profit-report-${report?.range.startDate || 'latest'}`,
              });
            }}
            disabled={!report || loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>প্রিন্ট</span>
          </button>
        </div>
      </div>

      {/* Unified Filter Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 flex-wrap">
          {PRESET_OPTIONS.map((opt) => {
            const active = preset === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreset(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {preset === 'custom' && (
            <form onSubmit={handleApplyCustomDates} className="flex items-center gap-1.5 flex-wrap">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2 py-1 border border-slate-200 rounded-lg text-xs font-mono text-slate-700 bg-slate-50"
                aria-label="Start Date"
              />
              <span className="text-xs text-slate-400">→</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2 py-1 border border-slate-200 rounded-lg text-xs font-mono text-slate-700 bg-slate-50"
                aria-label="End Date"
              />
              <button
                type="submit"
                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                দেখুন
              </button>
            </form>
          )}

          {report && report.missingCostProductsCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('products');
                setMarginFilter('loss_or_missing');
              }}
              className="text-xs font-medium text-amber-700 hover:text-amber-800 hover:underline cursor-pointer whitespace-nowrap"
            >
              {report.missingCostProductsCount}টি পণ্যে ক্রয়মূল্য নেই →
            </button>
          )}

          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 ml-auto">
            <button
              type="button"
              onClick={() => setGranularity('daily')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                granularity === 'daily' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              দৈনিক
            </button>
            <button
              type="button"
              onClick={() => setGranularity('monthly')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                granularity === 'monthly' ? 'bg-white text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              মাসিক
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={fetchReport}
            className="px-3 py-1 bg-rose-600 text-white rounded-lg font-semibold cursor-pointer"
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      )}

      {loading && !report && (
        <div className="space-y-4 animate-pulse">
          <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 h-24" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl h-64" />
            <div className="bg-white border border-slate-200 rounded-xl h-64" />
          </div>
          <div className="bg-white border border-slate-200 rounded-xl h-64" />
        </div>
      )}

      {!loading &&
        report &&
        report.kpis.completedOrders === 0 &&
        report.discountAndRefundImpact.refundedOrdersCount === 0 && (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center max-w-md mx-auto space-y-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <TrendingUp className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">এই সময়সীমায় কোনো বিক্রি নেই</h3>
            <p className="text-xs text-slate-500">
              তারিখ পরিবর্তন করুন অথবা POS থেকে নতুন বিক্রি শুরু করুন।
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {preset !== 'all' && (
                <button
                  type="button"
                  onClick={() => setPreset('all')}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  সব সময় দেখুন
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveScreen('pos')}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>POS চালু করুন</span>
              </button>
            </div>
          </div>
        )}

      {report &&
        (report.kpis.completedOrders > 0 || report.discountAndRefundImpact.refundedOrdersCount > 0) && (
          <>
            {/* Flat 4-Column KPI Strip with Color Accents */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              {/* Net Profit */}
              <div className="p-4 flex flex-col justify-between gap-1.5 border-t-2 border-t-emerald-500">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-700">নিট লাভ</span>
                  {report.kpis.deltas.profitPct !== null && (
                    <span
                      className={`inline-flex items-center text-[11px] font-semibold font-mono tabular-nums ${
                        report.kpis.deltas.profitPct >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {report.kpis.deltas.profitPct >= 0 ? (
                        <ArrowUpRight className="w-3 h-3" />
                      ) : (
                        <ArrowDownRight className="w-3 h-3" />
                      )}
                      {report.kpis.deltas.profitPct >= 0
                        ? `+${report.kpis.deltas.profitPct}%`
                        : `${report.kpis.deltas.profitPct}%`}
                    </span>
                  )}
                </div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums tracking-tight ${
                    report.kpis.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {report.kpis.netProfit > 0 ? '+' : ''}
                  {formatMoney(currency, report.kpis.netProfit)}
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                  গড় {formatMoney(currency, report.kpis.averageProfitPerOrder)} / অর্ডার
                </div>
              </div>

              {/* Gross Revenue */}
              <div className="p-4 flex flex-col justify-between gap-1.5 border-t-2 border-t-blue-500">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-blue-700">মোট বিক্রি</span>
                  {report.kpis.deltas.revenuePct !== null && (
                    <span
                      className={`inline-flex items-center text-[11px] font-semibold font-mono tabular-nums ${
                        report.kpis.deltas.revenuePct >= 0 ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {report.kpis.deltas.revenuePct >= 0 ? (
                        <ArrowUpRight className="w-3 h-3" />
                      ) : (
                        <ArrowDownRight className="w-3 h-3" />
                      )}
                      {report.kpis.deltas.revenuePct >= 0
                        ? `+${report.kpis.deltas.revenuePct}%`
                        : `${report.kpis.deltas.revenuePct}%`}
                    </span>
                  )}
                </div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                  {formatMoney(currency, report.kpis.grossRevenue)}
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {report.kpis.completedOrders} অর্ডার · {report.kpis.itemsSold} পণ্য
                </div>
              </div>

              {/* COGS */}
              <div className="p-4 flex flex-col justify-between gap-1.5 border-t-2 border-t-violet-500">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-violet-700">মোট খরচ (COGS)</span>
                  {report.kpis.deltas.costPct !== null && (
                    <span className="text-[11px] font-semibold text-violet-600 font-mono tabular-nums">
                      {report.kpis.deltas.costPct >= 0
                        ? `+${report.kpis.deltas.costPct}%`
                        : `${report.kpis.deltas.costPct}%`}
                    </span>
                  )}
                </div>
                <div className="text-xl font-bold text-slate-900 font-mono tabular-nums tracking-tight">
                  {formatMoney(currency, report.kpis.totalCost)}
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                  বিক্রির{' '}
                  {report.kpis.netRevenue > 0
                    ? Math.round((report.kpis.totalCost / report.kpis.netRevenue) * 100)
                    : 0}
                  %
                </div>
              </div>

              {/* Margin % */}
              <div className="p-4 flex flex-col justify-between gap-1.5 border-t-2 border-t-amber-500">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-amber-700">লাভের হার</span>
                  {report.kpis.deltas.marginPts !== null && (
                    <span
                      className={`text-[11px] font-semibold font-mono tabular-nums ${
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
                  className={`text-xl font-bold font-mono tabular-nums tracking-tight ${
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
                  ছাড়ের আগে {formatMoney(currency, report.kpis.grossProfitBeforeDiscount)}
                </div>
              </div>
            </div>

            {/* Trend Chart (2/3) + Profit Bridge (1/3) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Trend Chart */}
              <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <h2 className="text-xs font-bold text-slate-900">
                      {granularity === 'monthly' ? 'মাসিক প্রবণতা' : 'দৈনিক প্রবণতা'}
                    </h2>
                    <div className="hidden sm:flex items-center gap-2.5 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-blue-600" />
                        বিক্রি
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-violet-400" />
                        খরচ
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-0.5 bg-emerald-600" />
                        লাভ
                      </span>
                    </div>
                  </div>

                  {activeChartPoint && (
                    <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono tabular-nums">
                      <span className="font-sans font-semibold text-slate-700">
                        {activeChartPoint.label}
                      </span>
                      <span className="text-blue-700 font-semibold">
                        {formatMoney(currency, activeChartPoint.revenue)}
                      </span>
                      <span className="text-violet-700">
                        খরচ {formatMoney(currency, activeChartPoint.cost)}
                      </span>
                      <span
                        className={`font-bold ${
                          activeChartPoint.profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        লাভ {formatMoney(currency, activeChartPoint.profit)} ({activeChartPoint.marginPct}%)
                      </span>
                    </div>
                  )}
                </div>

                <div className="w-full overflow-x-auto no-scrollbar">
                  <svg
                    viewBox={`0 0 ${chartModel.W} ${chartModel.H}`}
                    className="w-full h-48 min-w-[400px]"
                    role="img"
                    aria-label="Profit vs Cost vs Revenue Trend Chart"
                  >
                    <line
                      x1={chartModel.padLeft}
                      y1={chartModel.zeroY}
                      x2={chartModel.W - chartModel.padLeft}
                      y2={chartModel.zeroY}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />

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
                              y={8}
                              width={b.w * 2 + 6}
                              height={chartModel.H - chartModel.padBottom - 8}
                              rx={3}
                              fill="#EFF6FF"
                            />
                          )}
                          <rect
                            x={b.x}
                            y={b.revY}
                            width={b.w}
                            height={b.revH}
                            rx={2}
                            fill={isHovered ? '#1D4ED8' : '#2563EB'}
                            opacity={0.92}
                          />
                          <rect
                            x={b.x + b.w}
                            y={b.costY}
                            width={b.w}
                            height={b.costH}
                            rx={2}
                            fill={isHovered ? '#7C3AED' : '#A78BFA'}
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

                    {chartModel.profitPath && (
                      <path
                        d={chartModel.profitPath}
                        fill="none"
                        stroke="#16A34A"
                        strokeWidth="2.25"
                        strokeLinecap="round"
                      />
                    )}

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

              {/* Profit Bridge */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-2">
                <h2 className="text-xs font-bold text-slate-900">লাভের হিসাব (Profit Bridge)</h2>

                <div className="divide-y divide-slate-100 text-xs flex-1 flex flex-col justify-center">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600">মোট লাভ (ছাড়ের আগে)</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatMoney(currency, report.discountAndRefundImpact.grossProfitBeforeDiscount)}
                    </span>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600">
                      ডিসকাউন্ট ছাড়{' '}
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        ({report.discountAndRefundImpact.discountedOrdersCount})
                      </span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-amber-700">
                      -{formatMoney(currency, report.discountAndRefundImpact.totalDiscountGiven)}
                    </span>
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (report.discountAndRefundImpact.refundedOrdersCount > 0) {
                          setActiveTab('orders');
                          setOrderStatusFilter('refunded');
                        }
                      }}
                      className={`text-left text-slate-600 ${
                        report.discountAndRefundImpact.refundedOrdersCount > 0
                          ? 'hover:text-blue-600 hover:underline cursor-pointer'
                          : ''
                      }`}
                    >
                      রিফান্ড বাতিল{' '}
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        ({report.discountAndRefundImpact.refundedOrdersCount})
                      </span>
                    </button>
                    <span className="font-mono tabular-nums font-semibold text-rose-600">
                      -{formatMoney(currency, report.discountAndRefundImpact.refundedProfitReversed)}
                    </span>
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">প্রকৃত নিট লাভ</span>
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

            {/* Unified Tabbed Breakdown Workspace */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              {/* Workspace Tabs & Contextual Toolbar */}
              <div className="px-4 py-2.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('products')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'products'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    পণ্য ({report.productBreakdown.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('categories')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'categories'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    ক্যাটাগরি ({report.categoryBreakdown.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('orders')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'orders'
                        ? 'bg-violet-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    অর্ডার ({report.orderBreakdown?.length ?? report.kpis.completedOrders})
                  </button>
                </div>

                {/* Products Tab Controls */}
                {activeTab === 'products' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="পণ্য বা SKU খুঁজুন..."
                        className="pl-8 pr-3 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 w-40 sm:w-48"
                      />
                    </div>

                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 font-medium cursor-pointer"
                      aria-label="Category Filter"
                    >
                      <option value="All">সব ক্যাটাগরি</option>
                      {report.categories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5">
                      {MARGIN_FILTERS.map((mf) => (
                        <button
                          key={mf.id}
                          type="button"
                          onClick={() => setMarginFilter(mf.id)}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            marginFilter === mf.id
                              ? 'bg-white text-slate-900'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {mf.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Categories Tab Reset */}
                {activeTab === 'categories' && selectedCategory !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('All')}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer self-start lg:self-auto"
                  >
                    ফিল্টার রিসেট করুন ({selectedCategory}) ×
                  </button>
                )}

                {/* Orders Tab Controls */}
                {activeTab === 'orders' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder="ইনভয়েস বা কাস্টমার..."
                        className="pl-8 pr-3 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 w-44 sm:w-52"
                      />
                    </div>

                    <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5">
                      {(
                        [
                          { id: 'all', label: 'সব' },
                          { id: 'completed', label: 'সম্পন্ন' },
                          { id: 'refunded', label: 'রিফান্ড' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setOrderStatusFilter(st.id)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                            orderStatusFilter === st.id
                              ? 'bg-white text-slate-900'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {costFeedback && activeTab === 'products' && (
                <div className="px-4 py-1.5 bg-rose-50 border-b border-rose-100 text-[11px] text-rose-700 font-medium">
                  {costFeedback}
                </div>
              )}

              {/* TAB 1: PRODUCTS */}
              {activeTab === 'products' && (
                filteredProducts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                    <p>ফিল্টারের সাথে মেলে এমন কোনো পণ্য পাওয়া যায়নি।</p>
                    {(searchQuery || selectedCategory !== 'All' || marginFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedCategory('All');
                          setMarginFilter('all');
                        }}
                        className="text-blue-600 font-semibold hover:underline cursor-pointer"
                      >
                        ফিল্টার পরিষ্কার করুন
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                          <th className="py-2.5 px-4">পণ্য</th>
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
                        {filteredProducts.map((p) => {
                          const isEditing = editingProductId === p.productId;
                          const inCatalog = productById.has(p.productId);
                          return (
                            <tr key={p.productId} className="h-10 hover:bg-slate-50 transition-colors">
                              <td className="py-2 px-4">
                                <div className="font-semibold text-slate-900 truncate max-w-[220px]">
                                  {p.name}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400">{p.sku}</div>
                              </td>
                              <td className="py-2 px-3 text-slate-600">{p.category}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                {p.unitsSold}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                                {formatMoney(currency, p.netRevenue)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                                {isEditing ? (
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      value={editingCostValue}
                                      onChange={(e) => setEditingCostValue(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleSaveInlineCost(p);
                                        if (e.key === 'Escape') setEditingProductId(null);
                                      }}
                                      placeholder="ইউনিট খরচ"
                                      autoFocus
                                      className="w-20 px-2 py-0.5 text-right border border-blue-400 rounded text-xs font-mono text-slate-900 bg-white focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={savingCost}
                                      onClick={() => handleSaveInlineCost(p)}
                                      title="সেভ করুন"
                                      className="p-1 bg-blue-600 hover:bg-blue-700 text-white rounded cursor-pointer disabled:opacity-50"
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingProductId(null)}
                                      title="বাতিল"
                                      className="p-1 text-slate-500 hover:text-slate-800 rounded cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    {p.hasMissingCost ? (
                                      <button
                                        type="button"
                                        disabled={!inCatalog}
                                        onClick={() => handleStartEditCost(p)}
                                        className="font-sans text-[11px] font-semibold text-amber-700 hover:text-amber-900 hover:underline cursor-pointer disabled:opacity-50"
                                      >
                                        ক্রয়মূল্য দিন
                                      </button>
                                    ) : (
                                      <>
                                        <span>{formatMoney(currency, p.cost)}</span>
                                        {inCatalog && (
                                          <button
                                            type="button"
                                            onClick={() => handleStartEditCost(p)}
                                            title="ইউনিট ক্রয়মূল্য পরিবর্তন করুন"
                                            className="p-0.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                                          >
                                            <Pencil className="w-3 h-3" />
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                )}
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
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                          <td className="py-2.5 px-4">মোট ({filteredProducts.length}টি পণ্য)</td>
                          <td className="py-2.5 px-3" />
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {productTotals.unitsSold}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatMoney(currency, productTotals.netRevenue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {formatMoney(currency, productTotals.cost)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                              productTotals.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {formatMoney(currency, productTotals.netProfit)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {productTotals.marginPct}%
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )
              )}

              {/* TAB 2: CATEGORIES */}
              {activeTab === 'categories' && (
                report.categoryBreakdown.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    নির্বাচিত সময়ের মধ্যে কোনো ক্যাটাগরি তথ্য নেই।
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                          <th className="py-2.5 px-4">ক্যাটাগরি</th>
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
                              onClick={() => {
                                setSelectedCategory(cat.category);
                                setActiveTab('products');
                              }}
                              className={`h-10 transition-colors cursor-pointer ${
                                isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                              }`}
                            >
                              <td className="py-2 px-4 font-semibold text-slate-900">
                                {cat.category}
                                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                  ({cat.productCount})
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
                              <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 w-32">
                                <div className="flex items-center justify-end gap-2">
                                  <div className="w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden">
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
                      <tfoot>
                        <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                          <td className="py-2.5 px-4">মোট ({report.categoryBreakdown.length}টি ক্যাটাগরি)</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {categoryTotals.unitsSold}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatMoney(currency, categoryTotals.netRevenue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {formatMoney(currency, categoryTotals.cost)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                            {categoryTotals.discountAllocated > 0
                              ? `-${formatMoney(currency, categoryTotals.discountAllocated)}`
                              : '—'}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                              categoryTotals.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {formatMoney(currency, categoryTotals.netProfit)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {categoryTotals.marginPct}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">100%</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )
              )}

              {/* TAB 3: ORDERS */}
              {activeTab === 'orders' && (
                filteredOrders.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    নির্বাচিত সময়ের মধ্যে কোনো অর্ডার পাওয়া যায়নি।
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                          <th className="py-2.5 px-4">ইনভয়েস</th>
                          <th className="py-2.5 px-3">কাস্টমার / পেমেন্ট</th>
                          <th className="py-2.5 px-3 text-right">পণ্য</th>
                          <th className="py-2.5 px-3 text-right">বিক্রি</th>
                          <th className="py-2.5 px-3 text-right">খরচ</th>
                          <th className="py-2.5 px-3 text-right">ছাড়</th>
                          <th className="py-2.5 px-3 text-right">নিট লাভ</th>
                          <th className="py-2.5 px-4 text-right">মার্জিন %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredOrders.map((o) => {
                          const hasLocalSale = sales.some(
                            (s) => s.id === o.id || s.invoiceNo === o.invoiceNo
                          );
                          const isRefunded = o.status === 'refunded';
                          return (
                            <tr
                              key={o.id}
                              onClick={() => hasLocalSale && handleOpenOrderReceipt(o.id, o.invoiceNo)}
                              className={`h-10 transition-colors ${
                                hasLocalSale ? 'hover:bg-slate-50 cursor-pointer' : ''
                              }`}
                            >
                              <td className="py-2 px-4">
                                <div className="font-mono font-semibold text-slate-900">
                                  {o.invoiceNo}
                                  {isRefunded && (
                                    <span className="ml-1.5 font-sans text-[11px] font-semibold text-rose-600">
                                      · রিফান্ড
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400">
                                  {formatOrderTime(o.createdAt, report.timezone)}
                                </div>
                              </td>
                              <td className="py-2 px-3">
                                <div className="text-slate-800 font-medium truncate max-w-[160px]">
                                  {o.customerName}
                                </div>
                                <div className="text-[11px] text-slate-400">{o.paymentMethod}</div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                                {o.itemsCount}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800">
                                {formatMoney(currency, o.revenue)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                                {formatMoney(currency, o.cost)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700">
                                {o.discount > 0 ? `-${formatMoney(currency, o.discount)}` : '—'}
                              </td>
                              <td
                                className={`py-2 px-3 text-right font-mono tabular-nums font-bold ${
                                  isRefunded
                                    ? 'text-rose-600 line-through'
                                    : o.netProfit >= 0
                                    ? 'text-emerald-700'
                                    : 'text-rose-600'
                                }`}
                              >
                                {formatMoney(currency, o.netProfit)}
                              </td>
                              <td
                                className={`py-2 px-4 text-right font-mono tabular-nums font-semibold ${
                                  isRefunded
                                    ? 'text-slate-400'
                                    : o.marginPct >= 10
                                    ? 'text-emerald-700'
                                    : o.marginPct >= 0
                                    ? 'text-amber-600'
                                    : 'text-rose-600'
                                }`}
                              >
                                {o.marginPct}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                          <td className="py-2.5 px-4">মোট ({filteredOrders.length}টি অর্ডার)</td>
                          <td className="py-2.5 px-3" />
                          <td className="py-2.5 px-3" />
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatMoney(currency, orderTotals.revenue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {formatMoney(currency, orderTotals.cost)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                            {orderTotals.discount > 0
                              ? `-${formatMoney(currency, orderTotals.discount)}`
                              : '—'}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                              orderTotals.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {formatMoney(currency, orderTotals.netProfit)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {orderTotals.marginPct}%
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )
              )}
            </div>

            {/* Printable A4 Report Container */}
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
                  <div className="font-mono font-bold text-sm">
                    {formatMoney(currency, report.kpis.grossRevenue)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Product Cost (COGS)</div>
                  <div className="font-mono font-bold text-sm">
                    {formatMoney(currency, report.kpis.totalCost)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Discounts / Refunds</div>
                  <div className="font-mono font-bold text-sm">
                    -{formatMoney(currency, report.discountAndRefundImpact.totalDiscountGiven)} / -
                    {formatMoney(currency, report.discountAndRefundImpact.refundedProfitReversed)}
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
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {c.unitsSold}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {formatMoney(currency, c.netRevenue)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {formatMoney(currency, c.cost)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">
                            {formatMoney(currency, c.netProfit)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {c.marginPct}%
                          </td>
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
                      {filteredProducts.map((p) => (
                        <tr key={p.productId}>
                          <td className="border border-slate-300 px-2 py-1">{p.name}</td>
                          <td className="border border-slate-300 px-2 py-1">{p.category}</td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {p.unitsSold}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {formatMoney(currency, p.netRevenue)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {formatMoney(currency, p.cost)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono font-bold">
                            {formatMoney(currency, p.netProfit)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-right font-mono">
                            {p.marginPct}%
                          </td>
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
