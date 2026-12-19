import React, { useState, useMemo, useEffect } from 'react';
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
  Minus,
  Plus,
  ArrowLeftRight,
  ScanBarcode,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { PaymentMethod, Sale } from '../types';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';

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

type AdjustmentMode = 'full' | 'partial' | 'exchange';

export const SalesScreen: React.FC = () => {
  const {
    sales,
    products,
    storeInfo,
    isOnline,
    setSelectedSaleForReceipt,
    refundSale,
    partialRefundSale,
    exchangeSale,
    pendingOfflineCount,
    isSyncing,
    blockedSyncItems,
    clearSyncBlockedNotice,
    discardBlockedSyncItem,
    syncOfflineNow,
    setActiveScreen,
    playBeep,
  } = usePos();

  const [activeTab, setActiveTab] = useState<'today' | 'previous'>('today');
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'All' | PaymentMethod>('All');

  // Return & Exchange modal state
  const [saleToRefund, setSaleToRefund] = useState<Sale | null>(null);
  const [adjustMode, setAdjustMode] = useState<AdjustmentMode>('full');
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>({});
  const [exchangeQtyMap, setExchangeQtyMap] = useState<Record<string, number>>({});
  const [exchangeSearch, setExchangeSearch] = useState('');
  const [settlementMethod, setSettlementMethod] = useState<PaymentMethod>('Cash');
  const [adjustNote, setAdjustNote] = useState('');
  const [showExchangeScanner, setShowExchangeScanner] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [isRefunding, setIsRefunding] = useState(false);

  const todayDateString = new Date().toDateString();

  useEffect(() => {
    if (!saleToRefund) {
      setShowExchangeScanner(false);
      return;
    }
    setAdjustMode('full');
    setReturnQtyMap({});
    setExchangeQtyMap({});
    setExchangeSearch('');
    setShowExchangeScanner(false);
    setSettlementMethod(saleToRefund.paymentMethod === 'Due' ? 'Due' : 'Cash');
    setAdjustNote('');
    setRefundError(null);
  }, [saleToRefund]);

  const productCostMap = useMemo(() => {
    const map = new Map<string, number>();
    (products || []).forEach((p) => {
      map.set(p.id, typeof p.costPrice === 'number' && p.costPrice >= 0 ? p.costPrice : 0);
    });
    return map;
  }, [products]);

  const productMap = useMemo(() => {
    const map = new Map<string, (typeof products)[number]>();
    (products || []).forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  const getSaleNetTotal = (sale: Sale) => {
    if (sale.status === 'refunded' || sale.status === 'cancelled') return 0;
    return Math.max(0, (sale.total || 0) - (sale.refundedTotal || 0));
  };

  const getSaleNetTax = (sale: Sale) => {
    if (sale.status === 'refunded' || sale.status === 'cancelled') return 0;
    const taxReversed = (sale.refundRecords || []).reduce((acc, r) => acc + (r.taxReversed || 0), 0);
    return Math.max(0, (sale.taxAmount || 0) - taxReversed);
  };

  const getSaleCost = (sale: Sale) => {
    if (!sale.items || sale.items.length === 0) return 0;
    let cost = 0;
    sale.items.forEach((item) => {
      const activeQty = Math.max(0, (item.quantity || 1) - (item.returnedQuantity || 0));
      const itemCost =
        typeof item.costPrice === 'number' && item.costPrice >= 0
          ? item.costPrice
          : (productCostMap.get(item.productId) ?? 0);
      cost += itemCost * activeQty;
    });
    return Math.round(cost);
  };

  const getSaleProfit = (sale: Sale) => {
    if (sale.status === 'refunded' || sale.status === 'cancelled') return 0;
    if (!sale.items || sale.items.length === 0) return 0;
    const netTotal = getSaleNetTotal(sale);
    const netTax = getSaleNetTax(sale);
    const activeCost = getSaleCost(sale);
    return Math.round(netTotal - netTax - activeCost);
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
    () => filteredSales.filter((s) => s.status === 'completed' || s.status === 'partially_refunded'),
    [filteredSales]
  );

  const refundedCount = useMemo(
    () => filteredSales.filter((s) => s.status === 'refunded' || s.status === 'partially_refunded').length,
    [filteredSales]
  );

  const currentSalesTotal = useMemo(
    () => completedFilteredSales.reduce((sum, s) => sum + getSaleNetTotal(s), 0),
    [completedFilteredSales]
  );

  const currentSalesProfit = useMemo(
    () => completedFilteredSales.reduce((sum, s) => sum + getSaleProfit(s), 0),
    [completedFilteredSales, productCostMap]
  );

  const netSalesRevenue = useMemo(
    () =>
      completedFilteredSales.reduce(
        (acc, s) => acc + Math.max(0, getSaleNetTotal(s) - getSaleNetTax(s)),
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
          sum +
          (s.items || []).reduce(
            (itemAcc, item) => itemAcc + Math.max(0, (item.quantity || 1) - (item.returnedQuantity || 0)),
            0
          ),
        0
      ),
    [completedFilteredSales]
  );

  const paymentSummary = useMemo(() => {
    let cash = 0;
    let digital = 0;
    let due = 0;

    completedFilteredSales.forEach((s) => {
      const amt = getSaleNetTotal(s);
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
            salesPts[i] += getSaleNetTotal(s);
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
            salesPts[i] += getSaleNetTotal(s);
            profitPts[i] += Math.max(0, getSaleProfit(s));
          }
        });
      }
    }

    return { salesPts, profitPts };
  }, [activeTab, completedFilteredSales, productCostMap]);

  // Modal derived calculations
  const modalCalculations = useMemo(() => {
    if (!saleToRefund) {
      return {
        returnableRows: [],
        remainingRefundableTotal: 0,
        remainingQtyTotal: 0,
        selectedReturnList: [] as Array<{ productId: string; quantity: number }>,
        estimatedReturnAmount: 0,
        exchangeSelectedList: [] as Array<{
          product: (typeof products)[number];
          quantity: number;
          lineTotal: number;
        }>,
        exchangeSubtotal: 0,
        exchangeDifference: 0,
      };
    }

    const returnableRows = (saleToRefund.items || [])
      .map((item) => {
        const prevRet = Math.max(0, item.returnedQuantity || 0);
        const availQty = Math.max(0, (item.quantity || 0) - prevRet);
        return { ...item, availQty };
      })
      .filter((it) => it.availQty > 0);

    const remainingRefundableTotal = Math.max(
      0,
      Math.round((saleToRefund.total - (saleToRefund.refundedTotal || 0)) * 100) / 100
    );
    const remainingQtyTotal = returnableRows.reduce((s, r) => s + r.availQty, 0);

    const selectedReturnList = Object.entries(returnQtyMap)
      .filter(([, q]) => q > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));

    const orderGross = (saleToRefund.items || []).reduce(
      (sum, it) => sum + (it.totalPrice || it.unitPrice * it.quantity),
      0
    );
    const selectedReturnSubtotal = returnableRows.reduce((sum, it) => {
      const q = Math.min(it.availQty, returnQtyMap[it.productId] || 0);
      return sum + it.unitPrice * q;
    }, 0);
    const selectedQtyCount = returnableRows.reduce(
      (sum, it) => sum + Math.min(it.availQty, returnQtyMap[it.productId] || 0),
      0
    );
    const allSelected = remainingQtyTotal > 0 && selectedQtyCount === remainingQtyTotal;
    const estimatedReturnAmount = allSelected
      ? remainingRefundableTotal
      : orderGross > 0
      ? Math.min(
          remainingRefundableTotal,
          Math.round(saleToRefund.total * (selectedReturnSubtotal / orderGross) * 100) / 100
        )
      : 0;

    const exchangeSelectedList = Object.entries(exchangeQtyMap)
      .filter(([, q]) => q > 0)
      .map(([productId, quantity]) => {
        const prod = productMap.get(productId);
        if (!prod) return null;
        return {
          product: prod,
          quantity,
          lineTotal: Math.round(prod.price * quantity * 100) / 100,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const exchangeSubtotal =
      Math.round(exchangeSelectedList.reduce((sum, ex) => sum + ex.lineTotal, 0) * 100) / 100;
    const exchangeDifference =
      Math.round((exchangeSubtotal - estimatedReturnAmount) * 100) / 100;

    return {
      returnableRows,
      remainingRefundableTotal,
      remainingQtyTotal,
      selectedReturnList,
      estimatedReturnAmount,
      exchangeSelectedList,
      exchangeSubtotal,
      exchangeDifference,
    };
  }, [saleToRefund, returnQtyMap, exchangeQtyMap, productMap]);

  const filteredReplacementProducts = useMemo(() => {
    const q = exchangeSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        const returnedCreditQty = returnQtyMap[p.id] || 0;
        const effectiveStock = p.stock + returnedCreditQty;
        if (effectiveStock <= 0) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.sku && p.sku.toLowerCase().includes(q)) ||
          (p.barcode && p.barcode.toLowerCase().includes(q))
        );
      })
      .slice(0, 12);
  }, [products, exchangeSearch, returnQtyMap]);

  const updateReturnQty = (productId: string, maxQty: number, delta: number) => {
    setRefundError(null);
    setReturnQtyMap((prev) => {
      const current = prev[productId] || 0;
      const next = Math.max(0, Math.min(maxQty, current + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const updateExchangeQty = (productId: string, maxStock: number, delta: number) => {
    setRefundError(null);
    setExchangeQtyMap((prev) => {
      const current = prev[productId] || 0;
      const next = Math.max(0, Math.min(maxStock, current + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: next };
    });
  };

  const handleExchangeBarcodeScan = (rawCode: string) => {
    const trimmed = rawCode.trim().toLowerCase();
    if (!trimmed) return;
    const matched = products.find(
      (p) =>
        (p.barcode && p.barcode.toLowerCase() === trimmed) ||
        (p.sku && p.sku.toLowerCase() === trimmed)
    );
    if (!matched) {
      setRefundError(`বারকোড "${rawCode.trim()}" দিয়ে কোনো পণ্য পাওয়া যায়নি।`);
      return;
    }
    const maxStock = matched.stock + (returnQtyMap[matched.id] || 0);
    const currentQty = exchangeQtyMap[matched.id] || 0;
    if (maxStock <= 0 || currentQty >= maxStock) {
      setRefundError(`"${matched.name}" পণ্যের পর্যাপ্ত স্টক নেই।`);
      return;
    }
    updateExchangeQty(matched.id, maxStock, 1);
    setExchangeSearch('');
    playBeep();
  };

  const handleConfirmAdjustment = async () => {
    if (!saleToRefund) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setRefundError('রিফান্ড বা পণ্য পরিবর্তন করতে ইন্টারনেট সংযোগ প্রয়োজন।');
      return;
    }

    setRefundError(null);
    setIsRefunding(true);
    try {
      const note = adjustNote.trim() || undefined;
      if (adjustMode === 'full') {
        await refundSale(saleToRefund.id, note);
        setSaleToRefund(null);
      } else if (adjustMode === 'partial') {
        if (modalCalculations.selectedReturnList.length === 0) {
          setRefundError('কমপক্ষে ১টি পণ্যের পরিমাণ সিলেক্ট করুন।');
          setIsRefunding(false);
          return;
        }
        await partialRefundSale(saleToRefund.id, {
          returnedItems: modalCalculations.selectedReturnList,
          note,
        });
        setSaleToRefund(null);
      } else {
        if (modalCalculations.selectedReturnList.length === 0) {
          setRefundError('ফেরত নেওয়ার জন্য কমপক্ষে ১টি পণ্য সিলেক্ট করুন।');
          setIsRefunding(false);
          return;
        }
        if (modalCalculations.exchangeSelectedList.length === 0) {
          setRefundError('পরিবর্তনের জন্য কমপক্ষে ১টি নতুন পণ্য যোগ করুন।');
          setIsRefunding(false);
          return;
        }
        const res = await exchangeSale(saleToRefund.id, {
          returnedItems: modalCalculations.selectedReturnList,
          exchangeItems: modalCalculations.exchangeSelectedList.map((ex) => ({
            productId: ex.product.id,
            quantity: ex.quantity,
          })),
          settlementMethod,
          note,
        });
        setSaleToRefund(null);
        if (res?.exchangeSale) {
          setSelectedSaleForReceipt(res.exchangeSale);
        }
      }
    } catch (err: any) {
      setRefundError(err?.message || 'প্রক্রিয়াটি সম্পন্ন করা সম্ভব হয়নি।');
    } finally {
      setIsRefunding(false);
    }
  };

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
      'Refunded Amount',
      'Net Total',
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
            `${item.quantity}x ${item.productName || (item as any).product?.name || 'Item'} (@${item.unitPrice}${
              item.returnedQuantity ? `, ret:${item.returnedQuantity}` : ''
            })`
        )
        .join('; ');
      const totalItemCount = (sale.items || []).reduce(
        (acc, item) => acc + Math.max(0, (item.quantity || 1) - (item.returnedQuantity || 0)),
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
        escapeCsv(sale.refundedTotal || 0),
        escapeCsv(getSaleNetTotal(sale)),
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

      {/* Offline Pending Sync Strip */}
      {(pendingOfflineCount > 0 || blockedSyncItems.length > 0) && (
        <div className="space-y-2">
          {pendingOfflineCount > 0 && (
            <div className="bg-amber-50/90 border border-amber-200/80 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-amber-900">
                <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-semibold">
                  {pendingOfflineCount}টি অফলাইন তথ্য সিঙ্কের অপেক্ষায় আছে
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

          {blockedSyncItems.length > 0 && (
            <div className="bg-rose-50 border border-rose-200/80 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2 text-xs text-rose-900 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold">
                    {blockedSyncItems.length}টি অফলাইন তথ্য সিঙ্ক হতে পারেনি
                  </p>
                  <ul className="mt-1 space-y-1 text-[11px] text-rose-800">
                    {blockedSyncItems.slice(0, 5).map((item) => (
                      <li key={`${item.kind}-${item.id}`} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {item.label ? `#${item.label}: ` : ''}
                          {item.error}
                        </span>
                        <button
                          type="button"
                          onClick={() => discardBlockedSyncItem(item.id, item.kind)}
                          className="shrink-0 text-[10px] font-semibold text-rose-700 hover:underline cursor-pointer"
                        >
                          বাদ দিন
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                {blockedSyncItems.some((b) => b.code === 'PLAN_LIMIT_REACHED') && (
                  <button
                    type="button"
                    onClick={() => setActiveScreen('pricing')}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  >
                    আপগ্রেড করুন
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => clearSyncBlockedNotice()}
                  aria-label="সিঙ্ক সতর্কতা বন্ধ করুন"
                  className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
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
            <option value="Card">Card</option>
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
              const isPartiallyRefunded = sale.status === 'partially_refunded';
              const isCancelled = sale.status === 'cancelled';
              const firstItemName = sale.items?.[0]?.productName;
              const itemsSummary = firstItemName
                ? `${firstItemName}${sale.items.length > 1 ? ` +${sale.items.length - 1}টি` : ''}`
                : 'POS ইনভয়েস';
              const netTotal = isRefunded || isCancelled ? sale.total : getSaleNetTotal(sale);

              return (
                <div
                  key={sale.id}
                  onClick={() => setSelectedSaleForReceipt(sale)}
                  className={`py-3 px-4 sm:px-5 hover:bg-slate-50/80 cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                    isRefunded || isCancelled ? 'opacity-55' : ''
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
                        {sale.exchangeFromInvoiceNo && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-blue-600">
                              বদল (#{sale.exchangeFromInvoiceNo})
                            </span>
                          </>
                        )}
                        {isPartiallyRefunded && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-amber-700">আংশিক রিফান্ড</span>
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
                    <div className="text-right">
                      <span className="text-xs sm:text-sm font-bold font-mono text-slate-900 tabular-nums block">
                        {storeInfo.currency} {netTotal.toLocaleString()}
                      </span>
                      {isPartiallyRefunded && (
                        <span className="text-[10px] font-mono text-slate-400 line-through tabular-nums block">
                          {storeInfo.currency} {sale.total.toLocaleString()}
                        </span>
                      )}
                    </div>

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

                    {!isRefunded && !isCancelled && !sale.isOfflineQueued && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSaleToRefund(sale);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="রিফান্ড / পণ্য পরিবর্তন"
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

      {/* Minimal Return & Exchange Modal */}
      {saleToRefund && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-sm sm:text-base text-slate-900 truncate">
                  রিফান্ড ও পণ্য পরিবর্তন
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                  ইনভয়েস <span className="font-mono font-semibold text-slate-700">#{saleToRefund.invoiceNo}</span>
                  {saleToRefund.customerName ? ` · ${saleToRefund.customerName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSaleToRefund(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Minimal Segmented Mode Switcher */}
            <div className="px-5 pt-3 shrink-0">
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('full');
                    setRefundError(null);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer truncate ${
                    adjustMode === 'full'
                      ? 'bg-white text-rose-600 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  সম্পূর্ণ রিফান্ড
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('partial');
                    setRefundError(null);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer truncate ${
                    adjustMode === 'partial'
                      ? 'bg-white text-amber-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  আংশিক রিফান্ড
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjustMode('exchange');
                    setRefundError(null);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer truncate ${
                    adjustMode === 'exchange'
                      ? 'bg-white text-blue-600 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  পণ্য পরিবর্তন
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="px-5 py-4 overflow-y-auto flex-1 space-y-4">
              {!isOnline && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center gap-2">
                  <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>অফলাইন মোডে রিফান্ড বা পণ্য পরিবর্তন করা যাবে না। ইন্টারনেট চালু করে চেষ্টা করুন।</span>
                </div>
              )}
              {(saleToRefund.refundedTotal || 0) > 0 && (
                <div className="px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200/70 text-[11px] text-amber-900 flex items-center justify-between">
                  <span>ইতিমধ্যে রিফান্ড হয়েছে</span>
                  <span className="font-mono font-bold">
                    {storeInfo.currency} {(saleToRefund.refundedTotal || 0).toLocaleString()}
                  </span>
                </div>
              )}

              {adjustMode === 'full' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>ফেরতযোগ্য পণ্য</span>
                      <span className="font-semibold text-slate-900">
                        {modalCalculations.remainingQtyTotal} পিস ({modalCalculations.returnableRows.length}টি আইটেম)
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>রিফান্ড পরিমাণ</span>
                      <span className="font-mono font-bold text-rose-600 text-sm">
                        {storeInfo.currency} {modalCalculations.remainingRefundableTotal.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    অবশিষ্ট সব পণ্য স্টকে ফেরত যাবে এবং প্রযোজ্য ক্ষেত্রে কাস্টমারের বকেয়া সমন্বয় হবে।
                  </p>
                </div>
              )}

              {(adjustMode === 'partial' || adjustMode === 'exchange') && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      {adjustMode === 'exchange' ? '১. ফেরত পণ্য সিলেক্ট করুন' : 'ফেরত পণ্যের পরিমাণ'}
                    </span>
                    {modalCalculations.estimatedReturnAmount > 0 && (
                      <span className="text-[11px] font-mono font-bold text-rose-600">
                        {adjustMode === 'exchange' ? 'ক্রেডিট: ' : 'ফেরত: '}
                        {storeInfo.currency} {modalCalculations.estimatedReturnAmount.toLocaleString()}
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                    {modalCalculations.returnableRows.map((item) => {
                      const selectedQty = returnQtyMap[item.productId] || 0;
                      return (
                        <div
                          key={item.productId}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 bg-white"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {item.productName}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              {storeInfo.currency}{item.unitPrice.toLocaleString()} · বাকি {item.availQty} পিস
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateReturnQty(item.productId, item.availQty, -1)}
                              disabled={selectedQty <= 0}
                              className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-mono font-bold text-slate-900">
                              {selectedQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateReturnQty(item.productId, item.availQty, 1)}
                              disabled={selectedQty >= item.availQty}
                              className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {adjustMode === 'exchange' && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      ২. পরিবর্তে নতুন পণ্য নিন
                    </span>
                    {modalCalculations.exchangeSubtotal > 0 && (
                      <span className="text-[11px] font-mono font-bold text-blue-600">
                        নতুন মূল্য: {storeInfo.currency} {modalCalculations.exchangeSubtotal.toLocaleString()}
                      </span>
                    )}
                  </div>

                  {/* Selected Replacement Items */}
                  {modalCalculations.exchangeSelectedList.length > 0 && (
                    <div className="divide-y divide-slate-100 border border-blue-200/80 bg-blue-50/30 rounded-xl overflow-hidden">
                      {modalCalculations.exchangeSelectedList.map(({ product, quantity, lineTotal }) => {
                        const maxStock = product.stock + (returnQtyMap[product.id] || 0);
                        return (
                          <div
                            key={product.id}
                            className="px-3 py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {product.name}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono">
                                {storeInfo.currency}{product.price.toLocaleString()} × {quantity} ={' '}
                                <strong className="text-slate-800">
                                  {storeInfo.currency}{lineTotal.toLocaleString()}
                                </strong>
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => updateExchangeQty(product.id, maxStock, -1)}
                                className="w-6 h-6 rounded-md border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="w-5 text-center text-xs font-mono font-bold">
                                {quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateExchangeQty(product.id, maxStock, 1)}
                                disabled={quantity >= maxStock}
                                className="w-6 h-6 rounded-md border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-35 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Minimal Search, Barcode Scanner & Quick Pick List */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <div className="relative flex-1 min-w-0">
                        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={exchangeSearch}
                          onChange={(e) => setExchangeSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const q = exchangeSearch.trim();
                              if (!q) return;
                              const exactMatch = products.find(
                                (p) =>
                                  (p.barcode && p.barcode.toLowerCase() === q.toLowerCase()) ||
                                  (p.sku && p.sku.toLowerCase() === q.toLowerCase())
                              );
                              if (exactMatch) {
                                handleExchangeBarcodeScan(q);
                              } else if (filteredReplacementProducts.length === 1) {
                                const single = filteredReplacementProducts[0];
                                const maxStock = single.stock + (returnQtyMap[single.id] || 0);
                                updateExchangeQty(single.id, maxStock, 1);
                                setExchangeSearch('');
                                playBeep();
                              }
                            }
                          }}
                          placeholder="নতুন পণ্যের নাম বা বারকোড খুঁজুন / স্ক্যান করুন..."
                          className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowExchangeScanner(true)}
                        className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-600 hover:text-blue-600 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                        title="বারকোড স্ক্যান করুন"
                      >
                        <ScanBarcode className="w-4 h-4" />
                        <span className="text-[11px] font-semibold hidden sm:inline">স্ক্যান</span>
                      </button>
                    </div>
                    <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-200/80 rounded-xl">
                      {filteredReplacementProducts.length === 0 ? (
                        <p className="py-3 text-center text-[11px] text-slate-400">
                          স্টকে কোনো পণ্য পাওয়া যায়নি
                        </p>
                      ) : (
                        filteredReplacementProducts.map((p) => {
                          const maxStock = p.stock + (returnQtyMap[p.id] || 0);
                          const currentQty = exchangeQtyMap[p.id] || 0;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => updateExchangeQty(p.id, maxStock, 1)}
                              disabled={currentQty >= maxStock}
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-slate-900 truncate">{p.name}</p>
                                <p className="text-[10px] text-slate-400 font-mono">
                                  স্টক: {maxStock}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-xs font-mono font-bold text-slate-800">
                                  {storeInfo.currency}{p.price.toLocaleString()}
                                </span>
                                <span className="w-5 h-5 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center">
                                  <Plus className="w-3 h-3" />
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Clean Difference & Settlement Summary */}
                  {modalCalculations.selectedReturnList.length > 0 &&
                    modalCalculations.exchangeSelectedList.length > 0 && (
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-600">
                            {modalCalculations.exchangeDifference > 0
                              ? 'কাস্টমার অতিরিক্ত দেবেন'
                              : modalCalculations.exchangeDifference < 0
                              ? 'কাস্টমার ফেরত পাবেন'
                              : 'হিসাব সমান'}
                          </span>
                          <span
                            className={`font-mono font-bold text-sm ${
                              modalCalculations.exchangeDifference > 0
                                ? 'text-blue-600'
                                : modalCalculations.exchangeDifference < 0
                                ? 'text-emerald-700'
                                : 'text-slate-800'
                            }`}
                          >
                            {modalCalculations.exchangeDifference === 0
                              ? `${storeInfo.currency} 0`
                              : `${storeInfo.currency} ${Math.abs(modalCalculations.exchangeDifference).toLocaleString()}`}
                          </span>
                        </div>

                        {modalCalculations.exchangeDifference > 0 && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                            <span className="text-[11px] text-slate-500">পেমেন্ট মাধ্যম</span>
                            <select
                              value={settlementMethod}
                              onChange={(e) => setSettlementMethod(e.target.value as PaymentMethod)}
                              className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 cursor-pointer"
                            >
                              <option value="Cash">Cash</option>
                              <option value="bKash">bKash</option>
                              <option value="Nagad">Nagad</option>
                              <option value="Card">Card</option>
                              {(saleToRefund.customerPhone || saleToRefund.customerName) && (
                                <option value="Due">বাকি (Due)</option>
                              )}
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                </div>
              )}

              {/* Optional 1-line Note */}
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                maxLength={200}
                placeholder="কারণ / নোট (ঐচ্ছিক)"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-xl text-xs focus:bg-white focus:outline-none focus:border-blue-500"
              />

              {refundError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{refundError}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSaleToRefund(null)}
                disabled={isRefunding}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmAdjustment}
                disabled={isRefunding}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5 ${
                  adjustMode === 'exchange'
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : adjustMode === 'partial'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {adjustMode === 'exchange' && <ArrowLeftRight className="w-3.5 h-3.5" />}
                <span>
                  {isRefunding
                    ? 'প্রক্রিয়া চলছে...'
                    : adjustMode === 'full'
                    ? 'সম্পূর্ণ রিফান্ড করুন'
                    : adjustMode === 'partial'
                    ? 'আংশিক রিফান্ড করুন'
                    : 'পণ্য পরিবর্তন করুন'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {saleToRefund && showExchangeScanner && (
        <BarcodeScannerModal
          title="নতুন পণ্য স্ক্যান করুন"
          subtitle="পরিবর্তনের জন্য নতুন পণ্যের বারকোড স্ক্যান করুন"
          onScanCode={(code) => handleExchangeBarcodeScan(code)}
          onClose={() => setShowExchangeScanner(false)}
        />
      )}
    </div>
  );
};

