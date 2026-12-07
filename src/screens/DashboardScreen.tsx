import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Calendar,
  ChevronDown,
  ArrowRight,
  ShoppingBag,
  RefreshCw,
  ArrowUpRight,
  ArrowDownRight,
  ExternalLink,
  Receipt,
  CheckCircle2,
  Lock,
  Crown,
  Archive,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { ProductThumb } from '../components/ProductThumb';
import { Sale } from '../types';

type DateFilterOption =
  | 'Today'
  | 'Yesterday'
  | 'Last 7 Days'
  | 'Last 30 Days'
  | 'This Month'
  | 'This Year'
  | 'All Time';

interface ChartPoint {
  id: string;
  dayLabel: string;
  dateShort: string;
  sales: number;
  profit: number;
  orders: number;
  isHighlight: boolean;
}

/**
 * Generates smooth, non-overshooting horizontal-tangent cubic Bezier SVG paths
 * for both the stroke line and the closed area fill.
 */
function buildSmoothAreaPaths(
  values: number[],
  width: number,
  height: number,
  padTop = 14,
  padBottom = 10,
  padX = 8
): {
  linePath: string;
  areaPath: string;
  coords: Array<{ x: number; y: number }>;
  baselineY: number;
} {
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
      coords: [],
      baselineY,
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
      coords,
      baselineY,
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

  return { linePath, areaPath, coords, baselineY };
}

interface SparklineProps {
  values: number[];
  strokeColor: string;
  gradientId: string;
}

const MiniSparkline: React.FC<SparklineProps> = ({ values, strokeColor, gradientId }) => {
  const { linePath, areaPath } = useMemo(
    () => buildSmoothAreaPaths(values, 120, 36, 4, 4, 2),
    [values]
  );

  return (
    <svg
      viewBox="0 0 120 36"
      className="w-24 h-8 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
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

export const DashboardScreen: React.FC = () => {
  const {
    sales,
    products,
    customers,
    storeInfo,
    analyticsSummary,
    canUseFeature,
    currentUser,
    setActiveScreen,
    setSelectedSaleForReceipt,
    refreshAllData,
  } = usePos();

  const profitAnalyticsAllowed = canUseFeature('profit_analytics');

  const [dateFilter, setDateFilter] = useState<DateFilterOption>('Today');
  const [dateDropdownOpen, setDateDropdownOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hoveredPointIndex, setHoveredPointIndex] = useState<number | null>(null);
  const [activeListTab, setActiveListTab] = useState<'transactions' | 'products' | 'lowStock'>('transactions');

  const dateMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dateMenuRef.current && !dateMenuRef.current.contains(e.target as Node)) {
        setDateDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (refreshAllData) {
        await refreshAllData();
      }
    } finally {
      setTimeout(() => setIsRefreshing(false), 450);
    }
  };

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'শুভ সকাল';
    if (hour >= 12 && hour < 17) return 'শুভ দুপুর';
    if (hour >= 17 && hour < 21) return 'শুভ সন্ধ্যা';
    return 'শুভ রাত্রি';
  }, []);

  const allCompletedSales = useMemo(
    () => sales.filter((s) => s.status === 'completed'),
    [sales]
  );

  const productCostMap = useMemo(() => {
    const map = new Map<string, number>();
    products.forEach((p) => {
      map.set(p.id, typeof p.costPrice === 'number' && p.costPrice >= 0 ? p.costPrice : 0);
    });
    return map;
  }, [products]);

  const calcSaleProfit = (sale: Sale): number => {
    if (!sale.items || sale.items.length === 0) return 0;
    let p = 0;
    sale.items.forEach((item) => {
      const cost =
        typeof item.costPrice === 'number' && item.costPrice >= 0
          ? item.costPrice
          : (productCostMap.get(item.productId) ?? 0);
      p += (item.unitPrice - cost) * (item.quantity || 1);
    });
    if (sale.discountAmount) p -= sale.discountAmount;
    return p;
  };

  const totalCustomerDue = useMemo(
    () => (customers || []).reduce((acc, c) => acc + (c.totalDue || 0), 0),
    [customers]
  );

  const dateFilterLabels: Record<DateFilterOption, { label: string; comparison: string }> = {
    Today: { label: 'আজ', comparison: 'গতকালের তুলনায়' },
    Yesterday: { label: 'গতকাল', comparison: 'পূর্বের দিনের তুলনায়' },
    'Last 7 Days': { label: 'গত ৭ দিন', comparison: 'পূর্বের ৭ দিনের তুলনায়' },
    'Last 30 Days': { label: 'গত ৩০ দিন', comparison: 'পূর্বের ৩০ দিনের তুলনায়' },
    'This Month': { label: 'চলতি মাস', comparison: 'গত মাসের তুলনায়' },
    'This Year': { label: 'চলতি বছর', comparison: 'বার্ষিক স্থায়ী সামারি' },
    'All Time': { label: 'সর্বমোট', comparison: 'সর্বকালীন স্থায়ী সামারি' },
  };

  const { filteredSales, previousPeriodSales } = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    let start: Date;
    let end: Date = endOfToday;
    let prevStart: Date;
    let prevEnd: Date;

    switch (dateFilter) {
      case 'Yesterday':
        start = new Date(startOfToday.getTime() - 86400000);
        end = new Date(endOfToday.getTime() - 86400000);
        prevStart = new Date(startOfToday.getTime() - 2 * 86400000);
        prevEnd = new Date(endOfToday.getTime() - 2 * 86400000);
        break;
      case 'Last 7 Days':
        start = new Date(startOfToday.getTime() - 6 * 86400000);
        prevStart = new Date(startOfToday.getTime() - 13 * 86400000);
        prevEnd = new Date(startOfToday.getTime() - 7 * 86400000 + 86399999);
        break;
      case 'Last 30 Days':
        start = new Date(startOfToday.getTime() - 29 * 86400000);
        prevStart = new Date(startOfToday.getTime() - 59 * 86400000);
        prevEnd = new Date(startOfToday.getTime() - 30 * 86400000 + 86399999);
        break;
      case 'This Month':
        start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        break;
      case 'This Year':
        start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
        prevStart = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
        break;
      case 'All Time':
        start = new Date(0);
        end = new Date(8640000000000000);
        prevStart = new Date(0);
        prevEnd = new Date(0);
        break;
      case 'Today':
      default:
        start = startOfToday;
        prevStart = new Date(startOfToday.getTime() - 86400000);
        prevEnd = new Date(endOfToday.getTime() - 86400000);
        break;
    }

    const currentList = allCompletedSales.filter((s) => {
      const t = new Date(s.createdAt).getTime();
      return t >= start.getTime() && t <= end.getTime();
    });

    const prevList = allCompletedSales.filter((s) => {
      const t = new Date(s.createdAt).getTime();
      return t >= prevStart.getTime() && t <= prevEnd.getTime();
    });

    return { filteredSales: currentList, previousPeriodSales: prevList };
  }, [allCompletedSales, dateFilter]);

  // Permanent Summary Resolution (preserves All-Time, Yearly, Monthly, and Daily totals even after detailed records expire)
  const summaryBucketForFilter = useMemo(() => {
    if (!analyticsSummary) return null;
    if (dateFilter === 'Today') return analyticsSummary.today;
    if (dateFilter === 'Yesterday') return analyticsSummary.yesterday;
    if (dateFilter === 'This Month') return analyticsSummary.thisMonth;
    if (dateFilter === 'This Year') return analyticsSummary.thisYear;
    if (dateFilter === 'All Time') return analyticsSummary.allTime;
    return null;
  }, [analyticsSummary, dateFilter]);

  const usesArchivedSummary = useMemo(() => {
    if (!summaryBucketForFilter) return false;
    if (dateFilter === 'This Year' || dateFilter === 'All Time') {
      return Boolean(analyticsSummary?.historyMeta?.hasArchivedSummaries);
    }
    return false;
  }, [summaryBucketForFilter, dateFilter, analyticsSummary?.historyMeta?.hasArchivedSummaries]);

  const detailedSalesTotal = useMemo(
    () => filteredSales.reduce((acc, s) => acc + (s.total || 0), 0),
    [filteredSales]
  );

  const salesTotal = useMemo(() => {
    if (summaryBucketForFilter && (summaryBucketForFilter.totalRevenue > 0 || detailedSalesTotal === 0)) {
      return Math.max(summaryBucketForFilter.totalRevenue, detailedSalesTotal);
    }
    return detailedSalesTotal;
  }, [summaryBucketForFilter, detailedSalesTotal]);

  const prevSalesTotal = useMemo(() => {
    if (analyticsSummary) {
      if (dateFilter === 'Today') return analyticsSummary.yesterday?.totalRevenue || 0;
      if (dateFilter === 'This Month') return analyticsSummary.lastMonth?.totalRevenue || 0;
    }
    return previousPeriodSales.reduce((acc, s) => acc + (s.total || 0), 0);
  }, [analyticsSummary, dateFilter, previousPeriodSales]);

  const salesGrowthPercent = useMemo(() => {
    if (prevSalesTotal <= 0) return salesTotal > 0 ? 100 : 0;
    return Math.round(((salesTotal - prevSalesTotal) / prevSalesTotal) * 100);
  }, [salesTotal, prevSalesTotal]);

  const { profitTotal, costTotal } = useMemo(() => {
    if (!profitAnalyticsAllowed) {
      return { profitTotal: 0, costTotal: 0 };
    }
    if (summaryBucketForFilter && typeof summaryBucketForFilter.totalProfit === 'number' && (dateFilter === 'This Year' || dateFilter === 'All Time' || summaryBucketForFilter.totalTransactions >= filteredSales.length)) {
      return {
        profitTotal: Math.round(summaryBucketForFilter.totalProfit),
        costTotal: Math.round(summaryBucketForFilter.totalCost || 0),
      };
    }
    let totalProfit = 0;
    let totalCost = 0;
    filteredSales.forEach((s) => {
      let saleCost = 0;
      if (s.items && s.items.length > 0) {
        s.items.forEach((item) => {
          const cost =
            typeof item.costPrice === 'number' && item.costPrice >= 0
              ? item.costPrice
              : (productCostMap.get(item.productId) ?? 0);
          saleCost += cost * (item.quantity || 1);
        });
      }
      totalProfit += calcSaleProfit(s);
      totalCost += saleCost;
    });
    return { profitTotal: Math.round(totalProfit), costTotal: Math.round(totalCost) };
  }, [profitAnalyticsAllowed, summaryBucketForFilter, dateFilter, filteredSales, productCostMap]);

  const netSalesRevenue = useMemo(() => {
    if (summaryBucketForFilter && summaryBucketForFilter.totalTransactions >= filteredSales.length) {
      return Math.max(0, summaryBucketForFilter.totalRevenue - (summaryBucketForFilter.totalTax || 0));
    }
    return filteredSales.reduce((acc, s) => acc + Math.max(0, (s.total || 0) - (s.taxAmount || 0)), 0);
  }, [summaryBucketForFilter, filteredSales]);

  const profitMarginPercent = useMemo(() => {
    if (!profitAnalyticsAllowed || netSalesRevenue <= 0) return 0;
    return Math.round((profitTotal / netSalesRevenue) * 100);
  }, [profitAnalyticsAllowed, profitTotal, netSalesRevenue]);

  const missingCostCount = useMemo(
    () => products.filter((p) => typeof p.costPrice !== 'number' || p.costPrice <= 0).length,
    [products]
  );

  const ordersCount = useMemo(() => {
    if (summaryBucketForFilter && summaryBucketForFilter.totalTransactions >= filteredSales.length) {
      return summaryBucketForFilter.totalTransactions;
    }
    return filteredSales.length;
  }, [summaryBucketForFilter, filteredSales.length]);
  const averageOrderValue = useMemo(
    () => (ordersCount > 0 ? Math.round(salesTotal / ordersCount) : 0),
    [salesTotal, ordersCount]
  );

  const totalProductsCount = products.length;
  const lowStockProducts = useMemo(
    () =>
      products
        .filter((p) => p.stock <= (p.lowStockThreshold || 5))
        .sort((a, b) => a.stock - b.stock),
    [products]
  );
  const lowStockCount = lowStockProducts.length;
  const healthyStockRatio = useMemo(() => {
    if (totalProductsCount <= 0) return 100;
    return Math.max(0, Math.round(((totalProductsCount - lowStockCount) / totalProductsCount) * 100));
  }, [totalProductsCount, lowStockCount]);

  // Adaptive Area Chart + Sparkline Series
  const dynamicChartData = useMemo(() => {
    const now = new Date();
    const buildBucket = (
      id: string,
      dayLabel: string,
      dateShort: string,
      matching: Sale[],
      isHighlight: boolean
    ): ChartPoint => {
      const salesSum = matching.reduce((acc, s) => acc + (s.total || 0), 0);
      const profitSum = Math.round(matching.reduce((acc, s) => acc + calcSaleProfit(s), 0));
      return {
        id,
        dayLabel,
        dateShort,
        sales: salesSum,
        profit: profitSum,
        orders: matching.length,
        isHighlight,
      };
    };

    let points: ChartPoint[] = [];

    if (dateFilter === 'Today' || dateFilter === 'Yesterday') {
      const targetBase = dateFilter === 'Today' ? now : new Date(now.getTime() - 86400000);
      const y = targetBase.getFullYear();
      const m = targetBase.getMonth();
      const d = targetBase.getDate();
      const blocks = [
        { label: '১২am', sub: '00-03h', startH: 0, endH: 3 },
        { label: '৩am', sub: '03-06h', startH: 3, endH: 6 },
        { label: '৬am', sub: '06-09h', startH: 6, endH: 9 },
        { label: '৯am', sub: '09-12h', startH: 9, endH: 12 },
        { label: '১২pm', sub: '12-15h', startH: 12, endH: 15 },
        { label: '৩pm', sub: '15-18h', startH: 15, endH: 18 },
        { label: '৬pm', sub: '18-21h', startH: 18, endH: 21 },
        { label: '৯pm', sub: '21-24h', startH: 21, endH: 24 },
      ];
      points = blocks.map((b) => {
        const startMs = new Date(y, m, d, b.startH, 0, 0).getTime();
        const endMs = new Date(y, m, d, b.endH, 0, 0).getTime() - 1;
        const matching = filteredSales.filter((s) => {
          const t = new Date(s.createdAt).getTime();
          return t >= startMs && t <= endMs;
        });
        const hr = now.getHours();
        return buildBucket(b.sub, b.label, b.sub, matching, dateFilter === 'Today' && hr >= b.startH && hr < b.endH);
      });
    } else if (dateFilter === 'Last 30 Days') {
      for (let i = 5; i >= 0; i--) {
        const blockEndDay = i * 5;
        const blockStartDay = (i + 1) * 5 - 1;
        const startMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - blockStartDay, 0, 0, 0, 0).getTime();
        const endMs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - blockEndDay, 23, 59, 59, 999).getTime();
        const matching = filteredSales.filter((s) => {
          const t = new Date(s.createdAt).getTime();
          return t >= startMs && t <= endMs;
        });
        points.push(
          buildBucket(
            `b-${i}`,
            i === 0 ? 'শেষ ৫ দিন' : `${blockStartDay + 1}-${blockEndDay + 1} দিন`,
            `D-${blockStartDay + 1}`,
            matching,
            i === 0
          )
        );
      }
    } else if (dateFilter === 'This Month') {
      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      for (let w = 1; w <= 5; w++) {
        const startDay = (w - 1) * 7 + 1;
        const endDay = Math.min(w * 7, daysInMonth);
        if (startDay > daysInMonth) break;
        const startMs = new Date(now.getFullYear(), now.getMonth(), startDay, 0, 0, 0, 0).getTime();
        const endMs = new Date(now.getFullYear(), now.getMonth(), endDay, 23, 59, 59, 999).getTime();
        const matching = filteredSales.filter((s) => {
          const t = new Date(s.createdAt).getTime();
          return t >= startMs && t <= endMs;
        });
        const curDay = now.getDate();
        points.push(
          buildBucket(
            `w-${w}`,
            `সপ্তাহ ${w}`,
            `${startDay}-${endDay}`,
            matching,
            curDay >= startDay && curDay <= endDay
          )
        );
      }
    } else if (dateFilter === 'This Year') {
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const curYear = now.getFullYear();
      const monthlyMap = new Map((analyticsSummary?.monthlySeries || []).map((m) => [m.periodKey, m]));
      for (let mon = 0; mon < 12; mon++) {
        const key = `${curYear}-${String(mon + 1).padStart(2, '0')}`;
        const sumEntry = monthlyMap.get(key);
        if (sumEntry) {
          points.push({
            id: `y-${key}`,
            dayLabel: monthNames[mon],
            dateShort: `${curYear}`,
            sales: sumEntry.totalRevenue,
            profit: typeof sumEntry.totalProfit === 'number' ? Math.round(sumEntry.totalProfit) : 0,
            orders: sumEntry.totalTransactions,
            isHighlight: mon === now.getMonth(),
          });
        } else {
          const startMs = new Date(curYear, mon, 1, 0, 0, 0, 0).getTime();
          const endMs = new Date(curYear, mon + 1, 0, 23, 59, 59, 999).getTime();
          const matching = allCompletedSales.filter((s) => {
            const t = new Date(s.createdAt).getTime();
            return t >= startMs && t <= endMs;
          });
          points.push(buildBucket(`y-${key}`, monthNames[mon], `${curYear}`, matching, mon === now.getMonth()));
        }
      }
    } else if (dateFilter === 'All Time') {
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthlySeries = analyticsSummary?.monthlySeries || [];
      if (monthlySeries.length > 0) {
        const recentMonths = [...monthlySeries].sort((a, b) => a.periodKey.localeCompare(b.periodKey)).slice(-6);
        points = recentMonths.map((m, idx) => {
          const [yStr, mStr] = m.periodKey.split('-');
          const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
          return {
            id: `ms-${m.periodKey}`,
            dayLabel: monthNames[mIdx] || m.periodKey,
            dateShort: yStr || '',
            sales: m.totalRevenue,
            profit: typeof m.totalProfit === 'number' ? Math.round(m.totalProfit) : 0,
            orders: m.totalTransactions,
            isHighlight: idx === recentMonths.length - 1,
          };
        });
      } else {
        for (let m = 5; m >= 0; m--) {
          const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
          const y = d.getFullYear();
          const mon = d.getMonth();
          const startMs = new Date(y, mon, 1, 0, 0, 0, 0).getTime();
          const endMs = new Date(y, mon + 1, 0, 23, 59, 59, 999).getTime();
          const matching = allCompletedSales.filter((s) => {
            const t = new Date(s.createdAt).getTime();
            return t >= startMs && t <= endMs;
          });
          points.push(buildBucket(`m-${y}-${mon}`, monthNames[mon], `${y}`, matching, m === 0));
        }
      }
    } else {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      for (let i = 6; i >= 0; i--) {
        const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const startMs = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0, 0).getTime();
        const endMs = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 23, 59, 59, 999).getTime();
        const matching = allCompletedSales.filter((s) => {
          const t = new Date(s.createdAt).getTime();
          return t >= startMs && t <= endMs;
        });
        points.push(
          buildBucket(
            `d-${i}`,
            i === 0 ? 'আজ' : dayNames[targetDate.getDay()],
            targetDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
            matching,
            i === 0
          )
        );
      }
    }

    const totalPeriodSales = points.reduce((acc, p) => acc + p.sales, 0);
    const best = [...points].sort((a, b) => b.sales - a.sales)[0];

    return {
      points,
      totalPeriodSales,
      bestPointLabel: best?.dayLabel || '',
      bestPointSales: best?.sales || 0,
    };
  }, [dateFilter, filteredSales, allCompletedSales, productCostMap, analyticsSummary]);

  // Smooth Area Chart geometry
  const AREA_WIDTH = 640;
  const AREA_HEIGHT = 210;
  const areaChartGeometry = useMemo(
    () =>
      buildSmoothAreaPaths(
        dynamicChartData.points.map((p) => p.sales),
        AREA_WIDTH,
        AREA_HEIGHT,
        18,
        12,
        14
      ),
    [dynamicChartData.points]
  );

  // Payment breakdown & Donut segments
  const paymentBreakdown = useMemo(() => {
    const stats: Record<string, { total: number; count: number; color: string; dotClass: string }> = {
      Cash: { total: 0, count: 0, color: '#2563EB', dotClass: 'bg-blue-600' },
      bKash: { total: 0, count: 0, color: '#EC4899', dotClass: 'bg-pink-500' },
      Nagad: { total: 0, count: 0, color: '#F59E0B', dotClass: 'bg-amber-500' },
      Due: { total: 0, count: 0, color: '#E11D48', dotClass: 'bg-rose-600' },
      Card: { total: 0, count: 0, color: '#0EA5E9', dotClass: 'bg-sky-500' },
    };

    if (summaryBucketForFilter && summaryBucketForFilter.totalRevenue >= filteredSales.reduce((a, s) => a + (s.total || 0), 0)) {
      Object.entries(summaryBucketForFilter.paymentBreakdown || {}).forEach(([method, total]) => {
        const m = method || 'Cash';
        if (!stats[m]) {
          stats[m] = { total: 0, count: 0, color: '#64748B', dotClass: 'bg-slate-500' };
        }
        stats[m].total += Number(total) || 0;
        if (Number(total) > 0) stats[m].count += 1;
      });
    } else {
      filteredSales.forEach((s) => {
        const m = s.paymentMethod || 'Cash';
        if (!stats[m]) {
          stats[m] = { total: 0, count: 0, color: '#64748B', dotClass: 'bg-slate-500' };
        }
        stats[m].total += s.total || 0;
        stats[m].count += 1;
      });
    }

    // Keep core methods (Cash, bKash, Nagad, Due) + Card only if used
    return Object.entries(stats)
      .filter(([method, data]) => method !== 'Card' || data.count > 0)
      .map(([method, data]) => ({
        method,
        total: data.total,
        count: data.count,
        color: data.color,
        dotClass: data.dotClass,
        percent: salesTotal > 0 ? Math.round((data.total / salesTotal) * 100) : 0,
      }));
  }, [filteredSales, salesTotal, summaryBucketForFilter]);

  const CIRCLE_RADIUS = 44;
  const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS;

  const donutSegments = useMemo(() => {
    if (salesTotal <= 0) return [];
    let accumulated = 0;
    return paymentBreakdown
      .filter((item) => item.total > 0)
      .map((item) => {
        const fraction = item.total / salesTotal;
        const strokeLength = Math.max(2, fraction * CIRCLE_CIRCUMFERENCE);
        const seg = {
          method: item.method,
          color: item.color,
          strokeLength,
          strokeOffset: -accumulated,
        };
        accumulated += strokeLength;
        return seg;
      });
  }, [paymentBreakdown, salesTotal, CIRCLE_CIRCUMFERENCE]);

  // Top Selling Products in Selected Period
  const topSellingProducts = useMemo(() => {
    const countMap = new Map<string, { qty: number; revenue: number }>();
    filteredSales.forEach((sale) => {
      sale.items?.forEach((item) => {
        const existing = countMap.get(item.productId) || { qty: 0, revenue: 0 };
        countMap.set(item.productId, {
          qty: existing.qty + (item.quantity || 1),
          revenue: existing.revenue + (item.totalPrice || item.unitPrice * (item.quantity || 1)),
        });
      });
    });

    if (countMap.size > 0) {
      return Array.from(countMap.entries())
        .map(([prodId, stat]) => {
          const product = products.find((p) => p.id === prodId);
          return {
            product: product || {
              id: prodId,
              name: 'Product Item',
              category: 'General',
              price: stat.revenue / (stat.qty || 1),
              stock: 0,
              unit: 'pcs',
              iconType: 'tag',
              lowStockThreshold: 5,
            },
            soldQty: stat.qty,
            revenue: stat.revenue,
          };
        })
        .sort((a, b) => b.soldQty - a.soldQty)
        .slice(0, 5);
    }

    return products.slice(0, 5).map((p) => ({
      product: p,
      soldQty: 0,
      revenue: p.price,
    }));
  }, [filteredSales, products]);

  const formatSaleTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr);
      const now = new Date();
      const isToday = d.toDateString() === now.toDateString();
      const isYesterday = new Date(now.getTime() - 86400000).toDateString() === d.toDateString();
      const timeStr = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
      if (isToday) return `আজ, ${timeStr}`;
      if (isYesterday) return `গতকাল, ${timeStr}`;
      return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}, ${timeStr}`;
    } catch {
      return dateStr;
    }
  };

  const activePoint =
    hoveredPointIndex !== null ? dynamicChartData.points[hoveredPointIndex] : null;
  const activeCoord =
    hoveredPointIndex !== null ? areaChartGeometry.coords[hoveredPointIndex] : null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto">
      {/* Minimal 1-Row Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            {greeting}, {currentUser?.name || storeInfo.name || 'Owner'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span>{storeInfo.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">{dateFilterLabels[dateFilter].label}</span>
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            title="ডাটা রিফ্রেশ করুন"
            className="p-2 bg-white hover:bg-slate-50 border border-slate-200/80 rounded-xl text-slate-600 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
          </button>

          {/* Date Filter Dropdown */}
          <div className="relative" ref={dateMenuRef}>
            <button
              type="button"
              onClick={() => setDateDropdownOpen((o) => !o)}
              className="flex items-center gap-2 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-800 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Calendar className="w-3.5 h-3.5 text-blue-600" />
              <span>{dateFilterLabels[dateFilter].label}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {dateDropdownOpen && (
              <div className="absolute right-0 mt-1.5 w-44 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-30 animate-in fade-in slide-in-from-top-1 duration-150">
                {(Object.keys(dateFilterLabels) as DateFilterOption[]).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setDateFilter(opt);
                      setDateDropdownOpen(false);
                      setHoveredPointIndex(null);
                    }}
                    className={`w-full px-3.5 py-2 text-xs text-left flex items-center justify-between transition-colors cursor-pointer ${
                      dateFilter === opt
                        ? 'bg-blue-50 text-blue-700 font-bold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{dateFilterLabels[opt].label}</span>
                    {dateFilter === opt && <span className="text-[10px] font-bold text-blue-600">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setActiveScreen('pos')}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>POS চালু করুন</span>
          </button>
        </div>
      </div>

      {/* Detailed vs Archived Summary Scope Indicator */}
      {analyticsSummary?.historyMeta && (
        <div className="bg-white rounded-2xl border border-slate-200/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-600 flex-wrap">
            <Archive className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>
              <strong>Detailed History Window:</strong> Last {analyticsSummary.historyMeta.retentionDays} days (since{' '}
              <span className="font-mono">{analyticsSummary.historyMeta.cutoffDateKey}</span>)
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            {analyticsSummary.historyMeta.hasArchivedSummaries || usesArchivedSummary ? (
              <span className="text-emerald-700 font-semibold">
                Archived Historical Summary Active ({analyticsSummary.historyMeta.archivedSummaryTransactions.toLocaleString()} past orders · {storeInfo.currency}{' '}
                {analyticsSummary.historyMeta.archivedSummaryRevenue.toLocaleString()} preserved)
              </span>
            ) : (
              <span className="text-slate-500">
                Permanent Long-Term Summary Active (totals preserved after {analyticsSummary.historyMeta.retentionDays}-day detail retention)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActiveScreen('pricing')}
            className="text-blue-600 hover:underline font-semibold cursor-pointer shrink-0"
          >
            {analyticsSummary.planName} Plan ({analyticsSummary.historyMeta.retentionDays}d history) →
          </button>
        </div>
      )}

      {/* 4 Minimal Bento KPI Cards with Sparklines */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Card 1: Total Sales */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-slate-500">মোট বিক্রি</span>
              <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-mono tabular-nums mt-1">
                {storeInfo.currency} {salesTotal.toLocaleString()}
              </h3>
            </div>
            <MiniSparkline
              values={dynamicChartData.points.map((p) => p.sales)}
              strokeColor="#2563EB"
              gradientId="spark-sales"
            />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            {prevSalesTotal > 0 ? (
              <span
                className={`inline-flex items-center font-semibold font-mono tabular-nums ${
                  salesGrowthPercent >= 0 ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {salesGrowthPercent >= 0 ? (
                  <ArrowUpRight className="w-3 h-3 mr-0.5" />
                ) : (
                  <ArrowDownRight className="w-3 h-3 mr-0.5" />
                )}
                {salesGrowthPercent >= 0 ? `+${salesGrowthPercent}%` : `${salesGrowthPercent}%`}
              </span>
            ) : (
              <span className="font-medium text-slate-600 tabular-nums">{ordersCount}টি অর্ডার</span>
            )}
            <span aria-hidden="true">·</span>
            <span className="truncate">{dateFilterLabels[dateFilter].comparison}</span>
          </div>
        </div>

        {/* Card 2: Net Profit (Gated on Free Plan) */}
        {profitAnalyticsAllowed ? (
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">নিট লাভ</span>
                  <button
                    type="button"
                    onClick={() => setActiveScreen('profit')}
                    className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    বিস্তারিত →
                  </button>
                </div>
                <h3
                  className={`text-xl sm:text-2xl font-bold tracking-tight font-mono tabular-nums mt-1 ${
                    profitTotal >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {profitTotal >= 0 ? '+' : ''}
                  {storeInfo.currency} {profitTotal.toLocaleString()}
                </h3>
              </div>
              <MiniSparkline
                values={dynamicChartData.points.map((p) => Math.max(0, p.profit))}
                strokeColor="#16A34A"
                gradientId="spark-profit"
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-mono tabular-nums truncate">
                {profitMarginPercent}% মার্জিন · খরচ {storeInfo.currency}
                {costTotal.toLocaleString()}
              </span>
              {missingCostCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setActiveScreen('products')}
                  className="text-blue-600 hover:underline font-semibold shrink-0 cursor-pointer"
                  title={`${missingCostCount}টি পণ্যে ক্রয় মূল্য নেই`}
                >
                  {missingCostCount}টির ক্রয়মূল্য দিন →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveScreen('profit')}
                  className="text-blue-600 hover:underline font-semibold shrink-0 cursor-pointer"
                >
                  রিপোর্ট দেখুন →
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-slate-50 rounded-2xl p-4 sm:p-5 border border-dashed border-slate-300 flex flex-col justify-between gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                    <span>Profit Analytics</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveScreen('profit')}
                    className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer shrink-0"
                  >
                    প্রিভিউ →
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                  Net profit, margin %, and cost insights are unlocked on the Standard plan (৳399/mo).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveScreen('pricing')}
              className="w-full py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Crown className="w-3 h-3" />
              <span>Upgrade to Standard</span>
            </button>
          </div>
        )}

        {/* Card 3: Orders & Avg Order */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-slate-500">মোট অর্ডার</span>
              <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-mono tabular-nums mt-1">
                {ordersCount.toLocaleString()}
              </h3>
            </div>
            <MiniSparkline
              values={dynamicChartData.points.map((p) => p.orders)}
              strokeColor="#0284C7"
              gradientId="spark-orders"
            />
          </div>
          <div className="text-[11px] text-slate-500">
            <span>গড় বিল: </span>
            <span className="font-mono tabular-nums font-semibold text-slate-800">
              {storeInfo.currency} {averageOrderValue.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Card 4: Due & Inventory Health */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-slate-500">বাকি ও ইনভেন্টরি</span>
              <button
                type="button"
                onClick={() => setActiveScreen('due')}
                className="block text-left cursor-pointer group mt-1"
              >
                <h3 className="text-xl sm:text-2xl font-bold text-slate-900 group-hover:text-blue-600 transition-colors tracking-tight font-mono tabular-nums">
                  {storeInfo.currency} {totalCustomerDue.toLocaleString()}
                  <span className="text-xs font-sans font-medium text-slate-400 ml-1">বাকি</span>
                </h3>
              </button>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-600 mt-1">
              {totalProductsCount} পণ্য
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  lowStockCount > 0 ? 'bg-amber-500' : 'bg-blue-600'
                }`}
                style={{ width: `${healthyStockRatio}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={() => setActiveScreen('products')}
                className={`font-semibold cursor-pointer hover:underline ${
                  lowStockCount > 0 ? 'text-amber-700' : 'text-slate-600'
                }`}
              >
                {lowStockCount > 0 ? `${lowStockCount}টি লো স্টক · রিস্টক →` : 'স্টক স্বাভাবিক · ইনভেন্টরি →'}
              </button>
              {totalCustomerDue > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveScreen('due')}
                  className="text-blue-600 hover:underline font-semibold cursor-pointer"
                >
                  বাকি খাতা →
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Middle Bento Row: 8-Col Smooth Area Chart + 4-Col Payment Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Smooth Area Chart (8 Cols) */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                বিক্রয় প্রবাহ ({dateFilterLabels[dateFilter].label})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                <span>
                  মোট:{' '}
                  <strong className="font-mono tabular-nums text-slate-800">
                    {storeInfo.currency} {dynamicChartData.totalPeriodSales.toLocaleString()}
                  </strong>
                </span>
                {dynamicChartData.bestPointSales > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      সর্বোচ্চ:{' '}
                      <strong className="font-mono tabular-nums text-blue-600">
                        {dynamicChartData.bestPointLabel} ({storeInfo.currency}
                        {dynamicChartData.bestPointSales.toLocaleString()})
                      </strong>
                    </span>
                  </>
                )}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setActiveScreen('sales')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer self-start sm:self-auto whitespace-nowrap"
            >
              <span>সব বিক্রয় দেখুন</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="relative pt-8 pb-2 flex-1 flex flex-col justify-end">
            {salesTotal === 0 && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center pointer-events-auto">
                <p className="text-xs font-semibold text-slate-500">
                  এই সময়কালে এখনো কোনো বিক্রয় হয়নি
                </p>
                <button
                  type="button"
                  onClick={() => setActiveScreen('pos')}
                  className="mt-2 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  POS থেকে প্রথম বিক্রি শুরু করুন
                </button>
              </div>
            )}

            {/* Floating Hover Tooltip */}
            {activePoint && activeCoord && salesTotal > 0 && (
              <div
                style={{
                  left: `${(activeCoord.x / AREA_WIDTH) * 100}%`,
                }}
                className="absolute top-1 -translate-x-1/2 z-20 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] shadow-md pointer-events-none whitespace-nowrap"
              >
                <span className="font-mono tabular-nums font-bold text-blue-300">
                  {storeInfo.currency} {activePoint.sales.toLocaleString()}
                </span>
                <span className="text-slate-300 ml-1.5">
                  · {activePoint.orders} অর্ডার ({activePoint.dayLabel})
                </span>
              </div>
            )}

            {/* Smooth Cubic Bezier Area SVG */}
            <div className={`relative w-full h-48 sm:h-52 ${salesTotal === 0 ? 'opacity-30' : ''}`}>
              <svg
                viewBox={`0 0 ${AREA_WIDTH} ${AREA_HEIGHT}`}
                preserveAspectRatio="none"
                className="w-full h-full overflow-visible"
              >
                <defs>
                  <linearGradient id="posAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563EB" stopOpacity="0.24" />
                    <stop offset="85%" stopColor="#2563EB" stopOpacity="0.03" />
                    <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Horizontal subtle grid lines */}
                {[0.25, 0.5, 0.75, 1].map((ratio) => {
                  const y = 18 + (AREA_HEIGHT - 30) * ratio;
                  return (
                    <line
                      key={ratio}
                      x1={14}
                      y1={y}
                      x2={AREA_WIDTH - 14}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeWidth="1"
                      strokeDasharray={ratio === 1 ? undefined : '4 4'}
                    />
                  );
                })}

                {/* Smooth area & line */}
                <path d={areaChartGeometry.areaPath} fill="url(#posAreaGrad)" />
                <path
                  d={areaChartGeometry.linePath}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {/* Active crosshair + point */}
                {activeCoord && salesTotal > 0 && (
                  <>
                    <line
                      x1={activeCoord.x}
                      y1={14}
                      x2={activeCoord.x}
                      y2={areaChartGeometry.baselineY}
                      stroke="#93C5FD"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={activeCoord.x}
                      cy={activeCoord.y}
                      r="5.5"
                      fill="#FFFFFF"
                      stroke="#2563EB"
                      strokeWidth="2.5"
                    />
                  </>
                )}

                {/* Invisible interactive columns for smooth hover/tap */}
                {areaChartGeometry.coords.map((coord, idx) => {
                  const colW = AREA_WIDTH / Math.max(1, areaChartGeometry.coords.length);
                  return (
                    <rect
                      key={dynamicChartData.points[idx]?.id || idx}
                      x={Math.max(0, coord.x - colW / 2)}
                      y={0}
                      width={colW}
                      height={AREA_HEIGHT}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredPointIndex(idx)}
                      onMouseLeave={() => setHoveredPointIndex(null)}
                      onClick={() => setHoveredPointIndex((prev) => (prev === idx ? null : idx))}
                    />
                  );
                })}
              </svg>
            </div>

            {/* X-Axis Labels */}
            <div className="flex items-center justify-between pt-2 px-1">
              {dynamicChartData.points.map((pt, idx) => {
                const isActive = hoveredPointIndex === idx || (hoveredPointIndex === null && pt.isHighlight);
                return (
                  <button
                    key={pt.id}
                    type="button"
                    onMouseEnter={() => setHoveredPointIndex(idx)}
                    onMouseLeave={() => setHoveredPointIndex(null)}
                    onClick={() => setHoveredPointIndex((prev) => (prev === idx ? null : idx))}
                    className={`text-center cursor-pointer transition-colors ${
                      isActive ? 'text-blue-600 font-bold' : 'text-slate-400 font-medium'
                    }`}
                  >
                    <span className="block text-[11px] leading-tight">{pt.dayLabel}</span>
                    <span className="hidden sm:block text-[9px] text-slate-400 leading-tight mt-0.5">
                      {pt.dateShort}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Payment Channels Donut (4 Cols) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col justify-between">
          <div>
            <div className="pb-3 border-b border-slate-100">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">পেমেন্ট মাধ্যম</h2>
              <p className="text-xs text-slate-500 mt-0.5">নগদ, মোবাইল ব্যাংকিং ও বাকি</p>
            </div>

            {/* Clean Donut SVG */}
            <div className="relative flex items-center justify-center my-5">
              <svg className="w-36 h-36 -rotate-90 transform" viewBox="0 0 120 120">
                <circle
                  cx="60"
                  cy="60"
                  r={CIRCLE_RADIUS}
                  fill="none"
                  stroke="#F1F5F9"
                  strokeWidth="10"
                />
                {salesTotal > 0 &&
                  donutSegments.map((seg) => (
                    <circle
                      key={seg.method}
                      cx="60"
                      cy="60"
                      r={CIRCLE_RADIUS}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="10"
                      strokeDasharray={`${seg.strokeLength} ${CIRCLE_CIRCUMFERENCE}`}
                      strokeDashoffset={seg.strokeOffset}
                      className="transition-all duration-300"
                    />
                  ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                <span className="text-[10px] font-medium text-slate-400">
                  {dateFilterLabels[dateFilter].label}
                </span>
                <span className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {storeInfo.currency} {salesTotal.toLocaleString()}
                </span>
                <span className="text-[10px] font-medium text-slate-500 tabular-nums mt-0.5">
                  {ordersCount}টি বিক্রি
                </span>
              </div>
            </div>
          </div>

          {/* Unboxed Hairline Legend Rows */}
          <div className="divide-y divide-slate-100 border-t border-slate-100">
            {paymentBreakdown.map((item) => (
              <div key={item.method} className="py-2 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${item.dotClass}`} />
                  <span className="font-semibold text-slate-700 truncate">
                    {item.method === 'Due' ? 'Due (বাকি)' : item.method}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
                  <span className="text-[11px] text-slate-400">{item.percent}%</span>
                  <span className="font-bold text-slate-900">
                    {storeInfo.currency} {item.total.toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Consolidated Bottom Bento Card: Segmented Tabs for Transactions & Top Products */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div
            role="tablist"
            aria-label="ড্যাশবোর্ড তালিকা"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start max-w-full overflow-x-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeListTab === 'transactions'}
              onClick={() => setActiveListTab('transactions')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeListTab === 'transactions'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              সাম্প্রতিক লেনদেন ({filteredSales.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeListTab === 'products'}
              onClick={() => setActiveListTab('products')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeListTab === 'products'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              শীর্ষ বিক্রিত পণ্য
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeListTab === 'lowStock'}
              onClick={() => setActiveListTab('lowStock')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                activeListTab === 'lowStock'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              লো স্টক ({lowStockCount})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setActiveScreen(activeListTab === 'transactions' ? 'sales' : 'products')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <span>
              {activeListTab === 'transactions'
                ? `সকল লেনদেন (${sales.length})`
                : activeListTab === 'lowStock'
                ? 'ইনভেন্টরি ও রিস্টক'
                : 'সব পণ্য পরিচালনা'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {activeListTab === 'transactions' ? (
          filteredSales.length > 0 ? (
            <div className="divide-y divide-slate-100 mt-1">
              {filteredSales.slice(0, 6).map((sale) => (
                <div
                  key={sale.id}
                  onClick={() => setSelectedSaleForReceipt(sale)}
                  className="py-2.5 px-2 -mx-2 flex items-center justify-between gap-3 hover:bg-slate-50 rounded-xl cursor-pointer transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-xs font-mono tabular-nums font-bold text-blue-600 shrink-0 w-12">
                      #{sale.invoiceNo}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {sale.items && sale.items.length > 0
                          ? `${sale.items[0]?.productName}${
                              sale.items.length > 1 ? ` +${sale.items.length - 1}টি` : ''
                            }`
                          : 'POS ইনভয়েস'}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 flex-wrap">
                        <span>{formatSaleTime(sale.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-600 font-medium">
                          {sale.paymentMethod === 'Due' ? 'Due (বাকি)' : sale.paymentMethod || 'Cash'}
                        </span>
                        {sale.customerName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-600">{sale.customerName}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <span className="text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 block">
                        {storeInfo.currency} {sale.total.toLocaleString()}
                      </span>
                      <span
                        className={`text-[10px] font-semibold ${
                          sale.status === 'refunded' ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                      >
                        {sale.status === 'refunded' ? 'রিফান্ড' : 'পরিশোধিত'}
                      </span>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-600 transition-colors" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 flex flex-col items-center justify-center text-center">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-2.5">
                <Receipt className="w-5 h-5" />
              </div>
              <p className="text-xs font-bold text-slate-700">
                {dateFilterLabels[dateFilter].label}-এ কোনো লেনদেন পাওয়া যায়নি
              </p>
              <button
                type="button"
                onClick={() => setActiveScreen('pos')}
                className="mt-3 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                POS চালু করুন
              </button>
            </div>
          )
        ) : activeListTab === 'products' ? (
          topSellingProducts.length > 0 ? (
            <div className="divide-y divide-slate-100 mt-1">
              {topSellingProducts.map((entry, index) => {
                const prod = entry.product;
                const isOutOfStock = prod.stock <= 0;
                const isLowStock = !isOutOfStock && prod.stock <= (prod.lowStockThreshold || 5);

                return (
                  <div
                    key={prod.id}
                    className="py-2.5 px-2 -mx-2 flex items-center justify-between gap-3 hover:bg-slate-50 rounded-xl transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 text-xs font-mono tabular-nums font-bold text-slate-400 text-center shrink-0">
                        0{index + 1}
                      </span>
                      <ProductThumb
                        iconType={prod.iconType}
                        name={prod.name}
                        category={prod.category}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {prod.name}
                        </p>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5">
                          <span>{prod.category}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-medium ${
                              isOutOfStock
                                ? 'text-rose-600'
                                : isLowStock
                                ? 'text-amber-600'
                                : 'text-emerald-600'
                            }`}
                          >
                            {isOutOfStock ? 'স্টক নেই' : `স্টক: ${prod.stock} ${prod.unit || 'টি'}`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-xs sm:text-sm font-mono tabular-nums font-bold text-slate-900 block">
                        {storeInfo.currency} {entry.revenue.toLocaleString()}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                        {entry.soldQty > 0
                          ? `${entry.soldQty}টি বিক্রি`
                          : `${storeInfo.currency} ${prod.price}/একক`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-10 text-center text-slate-400 text-xs">
              কোনো পণ্যের বিক্রয় তথ্য পাওয়া যায়নি।
            </div>
          )
        ) : lowStockProducts.length > 0 ? (
          <div className="divide-y divide-slate-100 mt-1">
            {lowStockProducts.slice(0, 8).map((prod) => {
              const isOutOfStock = prod.stock <= 0;
              const threshold = prod.lowStockThreshold || 5;

              return (
                <div
                  key={prod.id}
                  onClick={() => setActiveScreen('products')}
                  className="py-2.5 px-2 -mx-2 flex items-center justify-between gap-3 hover:bg-slate-50 rounded-xl cursor-pointer transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductThumb
                      iconType={prod.iconType}
                      name={prod.name}
                      category={prod.category}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {prod.name}
                      </p>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5">
                        <span>{prod.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          সতর্ক সীমা: {threshold} {prod.unit || 'টি'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <span
                        className={`text-xs sm:text-sm font-mono tabular-nums font-bold block ${
                          isOutOfStock ? 'text-rose-600' : 'text-amber-600'
                        }`}
                      >
                        {isOutOfStock ? 'স্টক নেই (0)' : `${prod.stock} ${prod.unit || 'টি'} বাকি`}
                      </span>
                      <span className="text-[11px] font-medium text-blue-600 group-hover:underline">
                        রিস্টক করুন →
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="py-10 flex flex-col items-center justify-center text-center">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2.5">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <p className="text-xs font-bold text-slate-700">
              সব পণ্যের স্টক পর্যাপ্ত রয়েছে
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              বর্তমানে কোনো পণ্যের স্টক কমে যায়নি।
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
