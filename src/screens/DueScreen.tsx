import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  Printer,
  X,
  CheckCircle2,
  AlertCircle,
  Wallet,
  Trash2,
  Sparkles,
  Lock,
  Download,
  BookOpen,
  Phone,
  ArrowUpDown,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { Customer, CustomerTransaction } from '../types';
import { clearAppPrintArtifacts, printDomElement } from '../utils/printElement';

type FilterTab = 'due' | 'all' | 'paid';
type SortMode = 'highest_due' | 'recent' | 'name';

export const DueScreen: React.FC = () => {
  const {
    customers,
    createCustomer,
    collectCustomerPayment,
    addCustomerDue,
    deleteCustomer,
    storeInfo,
    subscriptionSnapshot,
    setActiveScreen,
  } = usePos();

  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('due');
  const [sortMode, setSortMode] = useState<SortMode>('highest_due');

  // Selected customer for desktop inline ledger inspector & mobile ledger modal
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [mobileLedgerOpen, setMobileLedgerOpen] = useState(false);

  // Modals state
  const [addCustomerModalOpen, setAddCustomerModalOpen] = useState(false);
  const [collectPaymentModalCustomer, setCollectPaymentModalCustomer] = useState<Customer | null>(null);
  const [addDueModalCustomer, setAddDueModalCustomer] = useState<Customer | null>(null);
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null);
  const [isDeletingCustomer, setIsDeletingCustomer] = useState(false);

  // Add Customer Form state
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formInitialDue, setFormInitialDue] = useState('');
  const [isSubmittingCustomer, setIsSubmittingCustomer] = useState(false);
  const [customerFormError, setCustomerFormError] = useState('');
  const [customerFormUpgradeRequired, setCustomerFormUpgradeRequired] = useState(false);
  const [limitModalInfo, setLimitModalInfo] = useState<{
    message: string;
    used: number;
    limit: number;
  } | null>(null);

  const customerQuota = subscriptionSnapshot?.usage?.customers;

  // Collect Payment Form state
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'Cash' | 'bKash' | 'Nagad'>('Cash');
  const [payNote, setPayNote] = useState('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [lastPaymentReceipt, setLastPaymentReceipt] = useState<{
    customer: Customer;
    transaction: CustomerTransaction;
  } | null>(null);

  // Manual Due Form state
  const [manualDueAmount, setManualDueAmount] = useState('');
  const [manualDueNote, setManualDueNote] = useState('');
  const [isSubmittingDue, setIsSubmittingDue] = useState(false);
  const [dueError, setDueError] = useState('');

  // KPI Metrics
  const {
    totalOutstandingDue,
    dueCustomersCount,
    totalCollected,
    collectionRate,
    outstandingPercent,
    collectedPercent,
  } = useMemo(() => {
    const outstanding = customers.reduce((sum, c) => sum + (c.totalDue || 0), 0);
    const dueCount = customers.filter((c) => (c.totalDue || 0) > 0).length;
    const collected = customers.reduce((sum, c) => sum + (c.totalPaid || 0), 0);
    const totalVolume = outstanding + collected;
    const rate = totalVolume > 0 ? Math.round((collected / totalVolume) * 100) : 0;
    const outPct = totalVolume > 0 ? Math.round((outstanding / totalVolume) * 100) : 0;
    const colPct = totalVolume > 0 ? Math.max(0, 100 - outPct) : 0;
    return {
      totalOutstandingDue: outstanding,
      dueCustomersCount: dueCount,
      totalCollected: collected,
      collectionRate: rate,
      outstandingPercent: outPct,
      collectedPercent: colPct,
    };
  }, [customers]);

  // Filtered & Sorted List
  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      const matchSearch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        (c.address && c.address.toLowerCase().includes(q));

      if (!matchSearch) return false;
      if (filterTab === 'due') return (c.totalDue || 0) > 0;
      if (filterTab === 'paid') return (c.totalDue || 0) <= 0;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'highest_due') {
        const diff = (b.totalDue || 0) - (a.totalDue || 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name);
      }
      if (sortMode === 'recent') {
        const tA = new Date(a.lastTransactionDate || a.updatedAt || a.createdAt).getTime();
        const tB = new Date(b.lastTransactionDate || b.updatedAt || b.createdAt).getTime();
        return tB - tA;
      }
      return a.name.localeCompare(b.name);
    });
  }, [customers, search, filterTab, sortMode]);

  // Keep selected customer synchronized cleanly with latest data & visible list
  const activeLedgerCustomer = useMemo(() => {
    if (selectedCustomerId) {
      const found = customers.find((c) => c.id === selectedCustomerId);
      if (found) return found;
    }
    return filteredCustomers[0] || customers[0] || null;
  }, [customers, filteredCustomers, selectedCustomerId]);

  useEffect(() => {
    if (selectedCustomerId && !customers.some((c) => c.id === selectedCustomerId)) {
      setSelectedCustomerId(null);
      setMobileLedgerOpen(false);
    }
  }, [customers, selectedCustomerId]);

  useEffect(() => {
    return () => {
      clearAppPrintArtifacts();
    };
  }, []);

  const getDuePrintOptions = (elementId: string) => {
    const printerFormat: '58mm' | '80mm' | 'A4' =
      storeInfo.printerSize === '58mm'
        ? '58mm'
        : storeInfo.printerSize === 'A4'
        ? 'A4'
        : '80mm';
    const isReceipt = elementId === 'payment-receipt-print';
    return {
      pageSize: printerFormat,
      margin: printerFormat === '58mm' ? '1.5mm' : printerFormat === '80mm' ? '2.5mm' : '10mm',
      variantClassName: `print-variant-due print-format-${printerFormat}`,
      title: isReceipt
        ? `Money Receipt — ${lastPaymentReceipt?.customer.name || storeInfo.name}`
        : `Customer Ledger — ${activeLedgerCustomer?.name || storeInfo.name}`,
      fileName: isReceipt ? 'due-payment-receipt' : 'customer-due-ledger',
    };
  };

  const printElement = (elementId: string) => {
    printDomElement(elementId, getDuePrintOptions(elementId));
  };

  const openAddCustomerModal = () => {
    if (customerQuota?.atLimit && customerQuota.limit !== -1) {
      setLimitModalInfo({
        message: `আপনার বর্তমান প্ল্যানে সর্বোচ্চ ${customerQuota.limit} জন সক্রিয় কাস্টমার যোগ করা যায়।`,
        used: customerQuota.used,
        limit: customerQuota.limit,
      });
      return;
    }
    setCustomerFormError('');
    setCustomerFormUpgradeRequired(false);
    setAddCustomerModalOpen(true);
  };

  const openCollectPayment = (cust: Customer) => {
    setPaymentError('');
    setPayAmount(String(cust.totalDue || ''));
    setPayMethod('Cash');
    setPayNote('');
    setCollectPaymentModalCustomer(cust);
  };

  const openAddDue = (cust: Customer) => {
    setDueError('');
    setManualDueAmount('');
    setManualDueNote('');
    setAddDueModalCustomer(cust);
  };

  // Handle Add Customer
  const handleAddCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomerFormError('');
    setCustomerFormUpgradeRequired(false);
    if (!formName.trim()) {
      setCustomerFormError('কাস্টমারের নাম লিখুন');
      return;
    }
    if (!formPhone.trim()) {
      setCustomerFormError('মোবাইল নম্বর লিখুন');
      return;
    }

    setIsSubmittingCustomer(true);
    try {
      const created = await createCustomer({
        name: formName.trim(),
        phone: formPhone.trim(),
        address: formAddress.trim() || undefined,
        initialDue: formInitialDue ? parseFloat(formInitialDue) : 0,
      });
      setFormName('');
      setFormPhone('');
      setFormAddress('');
      setFormInitialDue('');
      setAddCustomerModalOpen(false);
      if (created?.id) {
        setSelectedCustomerId(created.id);
      }
    } catch (err: any) {
      setCustomerFormError(err?.message || 'কাস্টমার সংরক্ষণ করতে সমস্যা হয়েছে');
      if (err?.code === 'PLAN_LIMIT_REACHED' || err?.upgradeRequired) {
        setCustomerFormUpgradeRequired(true);
      }
    } finally {
      setIsSubmittingCustomer(false);
    }
  };

  // Handle Collect Payment
  const handleCollectPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectPaymentModalCustomer) return;
    setPaymentError('');

    const amt = parseFloat(payAmount);
    if (!amt || amt <= 0) {
      setPaymentError('সঠিক জমার পরিমাণ লিখুন');
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const res = await collectCustomerPayment(collectPaymentModalCustomer.id, {
        amount: amt,
        paymentMethod: payMethod,
        note: payNote.trim() || undefined,
      });

      setLastPaymentReceipt(res);
      setPayAmount('');
      setPayNote('');
      setCollectPaymentModalCustomer(null);
    } catch (err: any) {
      setPaymentError(err?.message || 'পেমেন্ট জমা করতে সমস্যা হয়েছে');
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  // Handle Add Due
  const handleAddDueSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addDueModalCustomer) return;
    setDueError('');

    const amt = parseFloat(manualDueAmount);
    if (!amt || amt <= 0) {
      setDueError('সঠিক বকেয়ার পরিমাণ লিখুন');
      return;
    }

    setIsSubmittingDue(true);
    try {
      await addCustomerDue(addDueModalCustomer.id, {
        amount: amt,
        note: manualDueNote.trim() || undefined,
      });
      setManualDueAmount('');
      setManualDueNote('');
      setAddDueModalCustomer(null);
    } catch (err: any) {
      setDueError(err?.message || 'বকেয়া যোগ করতে সমস্যা হয়েছে');
    } finally {
      setIsSubmittingDue(false);
    }
  };

  const exportCustomersCsv = () => {
    if (filteredCustomers.length === 0) return;

    const escapeCsv = (val: string | number | undefined | null) => {
      if (val === undefined || val === null) return '""';
      return `"${String(val).replace(/"/g, '""')}"`;
    };

    const headers = [
      'Customer Name',
      'Phone',
      'Address',
      'Current Due',
      'Total Paid',
      'Last Activity',
    ];

    const rows = filteredCustomers.map((c) => {
      const lastAct = c.lastTransactionDate || c.updatedAt || c.createdAt;
      return [
        escapeCsv(c.name),
        escapeCsv(c.phone),
        escapeCsv(c.address || ''),
        escapeCsv(c.totalDue || 0),
        escapeCsv(c.totalPaid || 0),
        escapeCsv(lastAct ? new Date(lastAct).toLocaleDateString('en-GB') : ''),
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const cleanStore = (storeInfo.name || 'store').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.download = `${cleanStore}_due_book_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderLedgerContent = (customer: Customer, compactModal = false) => {
    const hasDue = (customer.totalDue || 0) > 0;
    const txs = customer.transactions || [];

    return (
      <>
        {/* Customer Profile & Actions */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">{customer.name}</h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
              <span className="font-mono tabular-nums">{customer.phone}</span>
              {customer.address && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[200px]">{customer.address}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => printElement(`ledger-print-${customer.id}`)}
              className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors cursor-pointer"
              title="লেজার প্রিন্ট করুন"
              aria-label="লেজার প্রিন্ট করুন"
            >
              <Printer className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setCustomerToDelete(customer)}
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
              title="কাস্টমার মুছুন"
              aria-label="কাস্টমার মুছুন"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            {compactModal && (
              <button
                type="button"
                onClick={() => setMobileLedgerOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Hairline Summary + Quick Actions */}
        <div className="px-5 py-3.5 border-b border-slate-100 space-y-3 bg-slate-50/40">
          <div className="grid grid-cols-2 divide-x divide-slate-200/80">
            <div className="pr-4">
              <span className="text-[11px] font-medium text-slate-500">বর্তমান বকেয়া</span>
              <p
                className={`text-lg sm:text-xl font-bold font-mono tabular-nums mt-0.5 ${
                  hasDue ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {storeInfo.currency} {(customer.totalDue || 0).toLocaleString()}
              </p>
            </div>
            <div className="pl-4">
              <span className="text-[11px] font-medium text-slate-500">মোট পরিশোধিত</span>
              <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                {storeInfo.currency} {(customer.totalPaid || 0).toLocaleString()}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {hasDue && (
              <button
                type="button"
                onClick={() => openCollectPayment(customer)}
                className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>টাকা জমা নিন</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openAddDue(customer)}
              className={`${
                hasDue ? '' : 'flex-1'
              } py-2 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5`}
            >
              <Plus className="w-3.5 h-3.5 text-rose-600" />
              <span>বাকি যোগ</span>
            </button>
            {customer.phone && customer.phone !== 'N/A' && (
              <a
                href={`tel:${customer.phone}`}
                className="py-2 px-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
                title="কল করুন"
              >
                <Phone className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden sm:inline">কল</span>
              </a>
            )}
          </div>
        </div>

        {/* Ledger Transaction Entries */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {txs.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-400">
              <BookOpen className="w-8 h-8 mx-auto mb-2 opacity-40" />
              <p className="text-xs font-semibold text-slate-600">কোনো লেনদেনের বিবরণ নেই</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                বাকি বিক্রয় বা পেমেন্ট জমা হলে এখানে দেখাবে
              </p>
            </div>
          ) : (
            txs.map((tx) => {
              const isDue = tx.type === 'due';
              const dt = new Date(tx.date);
              const dateStr = dt.toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: '2-digit',
              });
              const timeStr = dt.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={tx.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {tx.note || (isDue ? 'বাকি বিক্রয়' : 'বকেয়া পরিশোধ')}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                      <span className={`font-semibold ${isDue ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {isDue ? 'বাকি' : 'জমা'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{dateStr}, {timeStr}</span>
                      {tx.invoiceNo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-blue-600">#{tx.invoiceNo}</span>
                        </>
                      )}
                      {tx.paymentMethod && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{tx.paymentMethod}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <span
                      className={`text-xs sm:text-sm font-bold block ${
                        isDue ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {isDue ? '+' : '−'} {storeInfo.currency} {tx.amount.toLocaleString()}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      জের {storeInfo.currency} {tx.balanceAfter.toLocaleString()}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </>
    );
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-4">
      {/* Minimal 1-Row Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            বাকি খাতা
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span>{storeInfo.name}</span>
            <span aria-hidden="true">·</span>
            <span>কাস্টমার লেজার</span>
            {customerQuota && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    customerQuota.atLimit ? 'text-rose-600 font-semibold' : 'text-slate-600'
                  }`}
                >
                  {customerQuota.used}/{customerQuota.limit === -1 ? '∞' : customerQuota.limit} জন
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={exportCustomersCsv}
            disabled={filteredCustomers.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-200/80 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="CSV ডাউনলোড করুন"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={openAddCustomerModal}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>নতুন কাস্টমার</span>
          </button>
        </div>
      </div>

      {/* Single Unified Summary Strip (3 Hairline-Divided Columns) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100">
          {/* Column 1: Total Outstanding Due */}
          <div className="pb-4 md:pb-0 md:pr-5 flex flex-col justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-slate-500">মোট বর্তমান বকেয়া</span>
              <h2 className="text-xl sm:text-2xl font-bold text-rose-600 tracking-tight font-mono tabular-nums mt-0.5 truncate">
                {storeInfo.currency} {totalOutstandingDue.toLocaleString()}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
              <span className="font-semibold text-slate-700">{dueCustomersCount} জন বাকি</span>
              <span aria-hidden="true">·</span>
              <span>{customers.length} মোট কাস্টমার</span>
            </div>
          </div>

          {/* Column 2: Total Collected */}
          <div className="py-4 md:py-0 md:px-5 flex flex-col justify-between gap-2">
            <div>
              <span className="text-xs font-medium text-slate-500">মোট আদায়কৃত পরিশোধ</span>
              <h2 className="text-xl sm:text-2xl font-bold text-emerald-700 tracking-tight font-mono tabular-nums mt-0.5 truncate">
                {storeInfo.currency} {totalCollected.toLocaleString()}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
              <span className="font-semibold text-emerald-700">{collectionRate}% আদায়ের হার</span>
              <span aria-hidden="true">·</span>
              <span>{Math.max(0, customers.length - dueCustomersCount)} জন পরিশোধিত</span>
            </div>
          </div>

          {/* Column 3: Collection Ratio Bar */}
          <div className="pt-4 md:pt-0 md:pl-5 flex flex-col justify-between gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <span className="text-xs font-medium text-slate-500">আদায় বনাম বকেয়া</span>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight font-mono tabular-nums mt-0.5">
                  {storeInfo.currency} {(totalCollected + totalOutstandingDue).toLocaleString()}
                </h2>
              </div>
              <span className="text-xs font-mono tabular-nums font-semibold text-slate-600">
                মোট খাতা
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden flex">
                {collectedPercent > 0 && (
                  <div
                    className="h-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${collectedPercent}%` }}
                  />
                )}
                {outstandingPercent > 0 && (
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${outstandingPercent}%` }}
                  />
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums flex-wrap">
                <span>
                  আদায়{' '}
                  <strong className="text-emerald-700">{collectedPercent}%</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  বকেয়া{' '}
                  <strong className={outstandingPercent > 0 ? 'text-rose-600' : 'text-slate-700'}>
                    {outstandingPercent}%
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Customer Directory + Live Ledger Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Customer Directory Card */}
        <div
          className={`bg-white rounded-2xl border border-slate-200/80 overflow-hidden ${
            activeLedgerCustomer ? 'lg:col-span-7' : 'lg:col-span-12'
          }`}
        >
          {/* Directory Toolbar: Search, Filter Tabs, Sort */}
          <div className="p-3 border-b border-slate-100 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="নাম, মোবাইল নম্বর বা ঠিকানা খুঁজুন..."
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

              <div className="relative shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  aria-label="সাজানোর ক্রম"
                  className="pl-7 pr-2.5 py-2 bg-slate-50/80 border border-slate-200/80 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value="highest_due">সর্বোচ্চ বাকি</option>
                  <option value="recent">সাম্প্রতিক</option>
                  <option value="name">নাম (A-Z)</option>
                </select>
              </div>
            </div>

            {/* Segmented Filter Tabs */}
            <div className="flex items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="কাস্টমার ফিল্টার"
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterTab === 'due'}
                  onClick={() => setFilterTab('due')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === 'due'
                      ? 'bg-white text-rose-600 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  বকেয়া ({dueCustomersCount})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterTab === 'all'}
                  onClick={() => setFilterTab('all')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === 'all'
                      ? 'bg-white text-blue-600 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  সকল ({customers.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterTab === 'paid'}
                  onClick={() => setFilterTab('paid')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === 'paid'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  পরিশোধিত ({Math.max(0, customers.length - dueCustomersCount)})
                </button>
              </div>

              <span className="text-[11px] text-slate-400 font-mono tabular-nums hidden sm:inline">
                {filteredCustomers.length} জন
              </span>
            </div>
          </div>

          {/* Customer Rows */}
          {filteredCustomers.length === 0 ? (
            <div className="py-14 px-4 text-center">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
                <BookOpen className="w-5 h-5" />
              </div>
              <p className="text-xs sm:text-sm font-semibold text-slate-700">
                কোনো কাস্টমার পাওয়া যায়নি
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {search
                  ? 'অন্য নাম বা মোবাইল নম্বর দিয়ে চেষ্টা করুন'
                  : 'বাকি হিসাব রাখতে নতুন কাস্টমার যোগ করুন'}
              </p>
              <div className="mt-3 flex items-center justify-center gap-2">
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    খোঁজা মুছুন
                  </button>
                )}
                <button
                  type="button"
                  onClick={openAddCustomerModal}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
                >
                  নতুন কাস্টমার যোগ
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredCustomers.map((cust) => {
                const hasDue = (cust.totalDue || 0) > 0;
                const isSelected = activeLedgerCustomer?.id === cust.id;
                const txCount = (cust.transactions || []).length;

                return (
                  <div
                    key={cust.id}
                    onClick={() => {
                      setSelectedCustomerId(cust.id);
                      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                        setMobileLedgerOpen(true);
                      }
                    }}
                    className={`py-3 px-4 sm:px-5 cursor-pointer transition-colors flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'bg-blue-50/55'
                        : 'hover:bg-slate-50/80'
                    }`}
                  >
                    {/* Left: Initials + Clean Unboxed Metadata */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 border ${
                          isSelected
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-100 text-slate-700 border-slate-200/70'
                        }`}
                      >
                        {cust.name.charAt(0).toUpperCase()}
                      </div>

                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                          {cust.name}
                        </p>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                          <span className="font-mono tabular-nums">{cust.phone}</span>
                          <span aria-hidden="true">·</span>
                          <span className={hasDue ? 'text-rose-600 font-semibold' : 'text-emerald-700 font-medium'}>
                            {hasDue ? 'বকেয়া' : 'পরিশোধিত'}
                          </span>
                          {txCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-400 font-mono tabular-nums">
                                {txCount} লেনদেন
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Tabular Balance + Quick Action */}
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span
                          className={`text-xs sm:text-sm font-bold font-mono tabular-nums block ${
                            hasDue ? 'text-rose-600' : 'text-slate-800'
                          }`}
                        >
                          {storeInfo.currency} {(cust.totalDue || 0).toLocaleString()}
                        </span>
                        {(cust.totalPaid || 0) > 0 && (
                          <span className="text-[10px] font-mono tabular-nums text-slate-400 block">
                            জমা {storeInfo.currency} {(cust.totalPaid || 0).toLocaleString()}
                          </span>
                        )}
                      </div>

                      {hasDue ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCollectPayment(cust);
                          }}
                          className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          জমা
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openAddDue(cust);
                          }}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          + বাকি
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right (Desktop): Sticky Live Customer Khata Ledger Panel */}
        {activeLedgerCustomer && (
          <div className="hidden lg:flex lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex-col lg:sticky lg:top-4 max-h-[calc(100vh-8rem)]">
            {renderLedgerContent(activeLedgerCustomer, false)}
          </div>
        )}
      </div>

      {/* Mobile Ledger Modal (Opens when tapping a row on <lg viewports) */}
      {mobileLedgerOpen && activeLedgerCustomer && (
        <div className="fixed inset-0 z-50 lg:hidden flex items-center justify-center p-3 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-150">
            {renderLedgerContent(activeLedgerCustomer, true)}
          </div>
        </div>
      )}

      {/* Hidden Printable Ledger Template (Shared for Desktop Panel & Mobile Modal) */}
      {activeLedgerCustomer && (
        <div
          id={`ledger-print-${activeLedgerCustomer.id}`}
          className="hidden print:block text-slate-900 font-mono text-xs"
        >
          <div className="text-center pb-2 border-b border-dashed border-slate-300">
            <h2 className="text-base font-bold font-sans">{storeInfo.name}</h2>
            <p className="text-[11px] text-slate-500 font-sans">
              {storeInfo.address} • {storeInfo.phone}
            </p>
            <div className="mt-1 font-bold font-sans text-xs uppercase tracking-wide">
              কাস্টমার খাতা লেজার স্টেটমেন্ট
            </div>
          </div>

          <div className="py-2 text-xs space-y-1 border-b border-dashed border-slate-300">
            <div className="flex justify-between">
              <span>কাস্টমার:</span>
              <span className="font-bold">{activeLedgerCustomer.name}</span>
            </div>
            <div className="flex justify-between">
              <span>মোবাইল:</span>
              <span>{activeLedgerCustomer.phone}</span>
            </div>
            {activeLedgerCustomer.address && (
              <div className="flex justify-between gap-2">
                <span className="shrink-0">ঠিকানা:</span>
                <span className="text-right break-words">{activeLedgerCustomer.address}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>তারিখ:</span>
              <span>{new Date().toLocaleDateString('en-GB')}</span>
            </div>
          </div>

          <div className="py-2 text-xs border-b border-dashed border-slate-300">
            <div className="flex justify-between font-bold pb-1 text-[11px] uppercase border-b border-slate-200">
              <span>বিবরণ / তারিখ</span>
              <span>পরিমাণ</span>
            </div>
            {(activeLedgerCustomer.transactions || []).map((t) => (
              <div key={t.id} className="due-print-row flex justify-between py-1 text-xs gap-2">
                <div className="min-w-0">
                  <span>{new Date(t.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span>
                  <span className="ml-1 text-slate-600">({t.type === 'due' ? 'বাকি' : 'জমা'})</span>
                </div>
                <span className="font-bold shrink-0">
                  {t.type === 'due' ? '+' : '-'}{storeInfo.currency} {t.amount.toLocaleString()}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-2 text-xs font-bold space-y-1">
            <div className="flex justify-between text-rose-700">
              <span>বর্তমান অবশিষ্ট বকেয়া:</span>
              <span className="text-sm">
                {storeInfo.currency} {(activeLedgerCustomer.totalDue || 0).toLocaleString()}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>মোট পরিশোধিত:</span>
              <span>{storeInfo.currency} {(activeLedgerCustomer.totalPaid || 0).toLocaleString()}</span>
            </div>
          </div>

          <div className="pt-3 text-center text-[10px] text-slate-600 font-sans border-t border-dashed border-slate-300 mt-2">
            ধন্যবাদ! {storeInfo.name}
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 1. COLLECT PAYMENT MODAL                                   */}
      {/* ========================================================== */}
      {collectPaymentModalCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">বকেয়া টাকা জমা নিন</h3>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {collectPaymentModalCustomer.name} ·{' '}
                  <span className="font-mono">{collectPaymentModalCustomer.phone}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectPaymentModalCustomer(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCollectPaymentSubmit} className="p-5 space-y-3.5">
              {paymentError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{paymentError}</span>
                </div>
              )}

              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">বর্তমান মোট বকেয়া</span>
                <span className="font-mono tabular-nums font-bold text-rose-600 text-sm">
                  {storeInfo.currency} {(collectPaymentModalCustomer.totalDue || 0).toLocaleString()}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    জমার পরিমাণ ({storeInfo.currency}) *
                  </label>
                  {(collectPaymentModalCustomer.totalDue || 0) > 0 && (
                    <div className="flex items-center gap-1">
                      {[
                        { label: '৫০%', val: Math.round((collectPaymentModalCustomer.totalDue || 0) * 0.5) },
                        { label: 'সম্পূর্ণ', val: collectPaymentModalCustomer.totalDue || 0 },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setPayAmount(String(preset.val))}
                          className="px-2 py-0.5 text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="0"
                  autoFocus
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono tabular-nums font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  পেমেন্ট মাধ্যম
                </label>
                <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl">
                  {(['Cash', 'bKash', 'Nagad'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMethod(m)}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        payMethod === m ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  নোট / বিবরণ (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="যেমন: আংশিক পরিশোধ"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCollectPaymentModalCustomer(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingPayment ? 'জমা হচ্ছে...' : 'জমা নিশ্চিত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 2. ADD CUSTOMER MODAL                                      */}
      {/* ========================================================== */}
      {addCustomerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">নতুন কাস্টমার যোগ করুন</h3>
              <button
                type="button"
                onClick={() => setAddCustomerModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddCustomerSubmit} className="p-5 space-y-3.5">
              {customerFormError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{customerFormError}</span>
                  </div>
                  {customerFormUpgradeRequired && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddCustomerModalOpen(false);
                        setActiveScreen('pricing');
                      }}
                      className="w-full py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Standard প্ল্যান নিন</span>
                    </button>
                  )}
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  কাস্টমারের নাম *
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="যেমন: মো: রফিক উদ্দিন"
                  required
                  autoFocus
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  মোবাইল নম্বর *
                </label>
                <input
                  type="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="017xxxxxxxx"
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  ঠিকানা (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="দোকান বা এলাকার নাম"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  পূর্বের বকেয়া থাকলে ({storeInfo.currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={formInitialDue}
                  onChange={(e) => setFormInitialDue(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddCustomerModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCustomer}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingCustomer ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 3. MANUAL DUE ADD MODAL                                    */}
      {/* ========================================================== */}
      {addDueModalCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">বকেয়া যোগ করুন</h3>
                <p className="text-xs text-slate-500 mt-0.5">{addDueModalCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setAddDueModalCustomer(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddDueSubmit} className="p-5 space-y-3.5">
              {dueError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{dueError}</span>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  বকেয়ার পরিমাণ ({storeInfo.currency}) *
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={manualDueAmount}
                  onChange={(e) => setManualDueAmount(e.target.value)}
                  placeholder="0"
                  required
                  autoFocus
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono tabular-nums font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  বিবরণ / কারণ
                </label>
                <input
                  type="text"
                  value={manualDueNote}
                  onChange={(e) => setManualDueNote(e.target.value)}
                  placeholder="যেমন: পুরাতন হিসাব সমন্বয়"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddDueModalCustomer(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDue}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingDue ? 'যোগ হচ্ছে...' : 'বকেয়া যোগ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 4. PAYMENT CONFIRMATION / PRINT RECEIPT MODAL              */}
      {/* ========================================================== */}
      {lastPaymentReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150 p-5 text-center space-y-3.5">
            <div className="w-11 h-11 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                পেমেন্ট সফলভাবে জমা হয়েছে!
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {lastPaymentReceipt.customer.name}-এর হিসাব আপডেট হয়েছে
              </p>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-left text-xs space-y-1.5 font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-500 font-sans">জমার পরিমাণ</span>
                <span className="font-bold text-emerald-700">
                  {storeInfo.currency} {lastPaymentReceipt.transaction.amount.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-sans">পেমেন্ট মাধ্যম</span>
                <span className="font-semibold text-slate-800 font-sans">
                  {lastPaymentReceipt.transaction.paymentMethod || 'Cash'}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5">
                <span className="text-slate-500 font-sans">অবশিষ্ট বকেয়া</span>
                <span className="font-bold text-rose-600">
                  {storeInfo.currency} {lastPaymentReceipt.customer.totalDue.toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLastPaymentReceipt(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => printElement('payment-receipt-print')}
                className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>মানি রসিদ প্রিন্ট</span>
              </button>
            </div>

            {/* Hidden Print Voucher */}
            <div id="payment-receipt-print" className="hidden print:block text-slate-900 font-mono text-xs">
              <div className="text-center pb-2 border-b border-dashed border-slate-300">
                <h2 className="text-base font-bold font-sans">{storeInfo.name}</h2>
                <p className="text-[11px] text-slate-500 font-sans">{storeInfo.address} • {storeInfo.phone}</p>
                <div className="mt-1 font-bold font-sans text-xs uppercase tracking-wide">
                  বকেয়া আদায়ের মানি রসিদ
                </div>
              </div>

              <div className="py-2 text-xs space-y-1 border-b border-dashed border-slate-300">
                <div className="flex justify-between">
                  <span>কাস্টমার:</span>
                  <span className="font-bold">{lastPaymentReceipt.customer.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>মোবাইল:</span>
                  <span>{lastPaymentReceipt.customer.phone}</span>
                </div>
                <div className="flex justify-between">
                  <span>তারিখ:</span>
                  <span>{new Date(lastPaymentReceipt.transaction.date).toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span>মাধ্যম:</span>
                  <span className="font-bold">{lastPaymentReceipt.transaction.paymentMethod || 'Cash'}</span>
                </div>
                {lastPaymentReceipt.transaction.note && (
                  <div className="flex justify-between">
                    <span>বিবরণ:</span>
                    <span>{lastPaymentReceipt.transaction.note}</span>
                  </div>
                )}
              </div>

              <div className="py-2 space-y-1 text-xs border-b border-dashed border-slate-300">
                <div className="flex justify-between font-bold text-sm">
                  <span>জমা প্রাপ্তি:</span>
                  <span>{storeInfo.currency} {lastPaymentReceipt.transaction.amount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between font-bold text-rose-700">
                  <span>অবশিষ্ট বাকি:</span>
                  <span>{storeInfo.currency} {lastPaymentReceipt.customer.totalDue.toLocaleString()}</span>
                </div>
              </div>

              <div className="pt-2 text-center text-[10px] text-slate-500 font-sans">
                ধন্যবাদ!
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 5. DELETE CUSTOMER CONFIRMATION MODAL                      */}
      {/* ========================================================== */}
      {customerToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150 p-5 space-y-3.5">
            <div className="w-11 h-11 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="text-center">
              <h3 className="text-base font-bold text-slate-900">
                কাস্টমার মুছে ফেলতে চান?
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                <strong className="text-slate-800">{customerToDelete.name}</strong> ({customerToDelete.phone})
                {customerToDelete.totalDue > 0 && (
                  <span className="block text-rose-600 font-semibold mt-1">
                    সতর্কতা: এই কাস্টমারের {storeInfo.currency} {customerToDelete.totalDue.toLocaleString()} বকেয়া বাকি আছে!
                  </span>
                )}
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCustomerToDelete(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isDeletingCustomer}
                onClick={async () => {
                  setIsDeletingCustomer(true);
                  try {
                    await deleteCustomer(customerToDelete.id);
                    setCustomerToDelete(null);
                  } catch (err: any) {
                    console.error('Failed to delete customer', err);
                  } finally {
                    setIsDeletingCustomer(false);
                  }
                }}
                className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                {isDeletingCustomer ? 'মুছে ফেলা হচ্ছে...' : 'মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 6. CUSTOMER LIMIT REACHED MODAL                            */}
      {/* ========================================================== */}
      {limitModalInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">কাস্টমার লিমিট পূর্ণ হয়েছে</h3>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    ব্যবহৃত: {limitModalInfo.used} / {limitModalInfo.limit} জন
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLimitModalInfo(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {limitModalInfo.message} সর্বোচ্চ ৩০০ জন কাস্টমার ও আনলিমিটেড সেলস সুবিধা পেতে Standard প্ল্যানে আপগ্রেড করুন।
            </p>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLimitModalInfo(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => {
                  setLimitModalInfo(null);
                  setActiveScreen('pricing');
                }}
                className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Upgrade করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
