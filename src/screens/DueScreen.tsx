import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  ArrowRight,
  Receipt,
  User,
  Phone,
  MapPin,
  Clock,
  Printer,
  X,
  CheckCircle2,
  AlertCircle,
  FileText,
  DollarSign,
  Wallet,
  Trash2,
  Sparkles,
  Lock,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { Customer, CustomerTransaction } from '../types';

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
  const [filterTab, setFilterTab] = useState<'all' | 'due' | 'paid'>('due');

  // Modals state
  const [addCustomerModalOpen, setAddCustomerModalOpen] = useState(false);
  const [collectPaymentModalCustomer, setCollectPaymentModalCustomer] = useState<Customer | null>(null);
  const [ledgerModalCustomer, setLedgerModalCustomer] = useState<Customer | null>(null);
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

  // Calculations
  const totalOutstandingDue = useMemo(() => {
    return customers.reduce((sum, c) => sum + (c.totalDue || 0), 0);
  }, [customers]);

  const dueCustomersCount = useMemo(() => {
    return customers.filter((c) => (c.totalDue || 0) > 0).length;
  }, [customers]);

  const totalCollected = useMemo(() => {
    return customers.reduce((sum, c) => sum + (c.totalPaid || 0), 0);
  }, [customers]);

  // Filtered List
  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      const q = search.trim().toLowerCase();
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
  }, [customers, search, filterTab]);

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
      await createCustomer({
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

  const printElement = (elementId: string) => {
    const el = document.getElementById(elementId);
    if (!el) return;

    const styleId = 'due-receipt-print-rules';
    let styleTag = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = styleId;
      document.head.appendChild(styleTag);
    }
    styleTag.textContent = `
      @page { size: 80mm auto; margin: 3mm; }
      @media print {
        body * {
          visibility: hidden !important;
        }
        #${elementId}, #${elementId} * {
          visibility: visible !important;
        }
        #${elementId} {
          position: fixed !important;
          left: 0 !important;
          top: 0 !important;
          width: 80mm !important;
          max-width: 100% !important;
          margin: 0 !important;
          padding: 6mm 4mm !important;
          background: white !important;
          color: black !important;
          font-family: monospace, sans-serif !important;
          font-size: 11px !important;
          line-height: 1.35 !important;
          display: block !important;
          z-index: 9999999 !important;
        }
      }
    `;
    window.print();
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-6 lg:p-8 space-y-5 selection:bg-blue-100 selection:text-blue-900 font-sans">
      {/* Top Header & KPI Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            বাকি খাতা (Due Book)
          </h1>
          <div className="flex flex-wrap items-center gap-2 mt-0.5">
            <p className="text-xs text-slate-500">
              কাস্টমার বাকি ও পরিশোধের লেজার হিসাব
            </p>
            {customerQuota && (
              <span
                className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full border ${
                  customerQuota.atLimit
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                কাস্টমার: {customerQuota.used} / {customerQuota.limit === -1 ? '∞' : customerQuota.limit}
                {customerQuota.remaining !== null && customerQuota.remaining >= 0
                  ? ` (${customerQuota.remaining} বাকি)`
                  : ''}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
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
          }}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>নতুন কাস্টমার</span>
        </button>
      </div>

      {/* Minimal KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">মোট বর্তমান বকেয়া</span>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl sm:text-2xl font-mono font-black text-rose-600 tabular-nums">
              {storeInfo.currency} {totalOutstandingDue.toLocaleString()}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">বাকি থাকা কাস্টমার</span>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl sm:text-2xl font-mono font-black text-slate-900 tabular-nums">
              {dueCustomersCount}
            </span>
            <span className="text-xs text-slate-400 font-medium">জন</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500">মোট সংগৃহীত পরিশোধ</span>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl sm:text-2xl font-mono font-black text-emerald-600 tabular-nums">
              {storeInfo.currency} {totalCollected.toLocaleString()}
            </span>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl p-3 border border-slate-200/80 shadow-2xs flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="কাস্টমারের নাম, ফোন বা ঠিকানা খুঁজুন..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 text-xs sm:text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-1 shrink-0 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setFilterTab('due')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterTab === 'due'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            বকেয়া আছে ({dueCustomersCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterTab === 'all'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            সকল ({customers.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('paid')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterTab === 'paid'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            পরিশোধিত ({customers.length - dueCustomersCount})
          </button>
        </div>
      </div>

      {/* Customer List Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <div className="py-12 text-center text-slate-400 px-4">
            <User className="w-10 h-10 mx-auto mb-2 opacity-40 text-slate-400" />
            <p className="text-sm font-bold text-slate-600">কোনো কাস্টমার পাওয়া যায়নি</p>
            <p className="text-xs text-slate-400 mt-1">
              {search ? 'অন্য নাম বা মোবাইল নম্বর দিয়ে খুঁজুন' : 'নতুন কাস্টমার যোগ করতে উপরের বাটনে ক্লিক করুন'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredCustomers.map((cust) => {
              const hasDue = (cust.totalDue || 0) > 0;
              return (
                <div
                  key={cust.id}
                  className="p-4 sm:px-6 hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  {/* Left: Customer Info */}
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-sm shrink-0 border border-slate-200/80">
                      {cust.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {cust.name}
                        </span>
                        {hasDue ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80">
                            বকেয়া
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                            পরিশোধিত
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-0.5">
                        <span className="font-mono">{cust.phone}</span>
                        {cust.address && (
                          <>
                            <span>•</span>
                            <span className="truncate max-w-[200px]">{cust.address}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Balance & Actions */}
                  <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    <div className="text-left sm:text-right">
                      <div className="text-xs font-semibold text-slate-400">বর্তমান বকেয়া</div>
                      <div
                        className={`text-base font-black font-mono tabular-nums ${
                          hasDue ? 'text-rose-600' : 'text-slate-800'
                        }`}
                      >
                        {storeInfo.currency} {(cust.totalDue || 0).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {hasDue && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentError('');
                            setPayAmount(String(cust.totalDue || ''));
                            setCollectPaymentModalCustomer(cust);
                          }}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer"
                        >
                          টাকা জমা
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setLedgerModalCustomer(cust)}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                        title="লেজার স্টেটমেন্ট দেখুন"
                      >
                        লেজার
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDueError('');
                          setManualDueAmount('');
                          setAddDueModalCustomer(cust);
                        }}
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                        title="বাকি যোগ করুন"
                      >
                        <Plus className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setCustomerToDelete(cust)}
                        className="p-1.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                        title="কাস্টমার মুছুন"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ========================================================== */}
      {/* 1. COLLECT PAYMENT MODAL                                  */}
      {/* ========================================================== */}
      {collectPaymentModalCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95">
            <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">বকেয়া টাকা জমা নিন</h3>
                <p className="text-xs text-slate-500 font-semibold mt-0.5">
                  {collectPaymentModalCustomer.name} ({collectPaymentModalCustomer.phone})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectPaymentModalCustomer(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCollectPaymentSubmit} className="p-4 space-y-3">
              {paymentError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{paymentError}</span>
                </div>
              )}

              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl flex items-center justify-between text-xs">
                <span className="font-semibold text-amber-900">বর্তমান মোট বকেয়া:</span>
                <span className="font-mono font-black text-rose-600 text-sm">
                  {storeInfo.currency} {(collectPaymentModalCustomer.totalDue || 0).toLocaleString()}
                </span>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  জমার পরিমাণ ({storeInfo.currency}) *
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="0"
                  autoFocus
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  পেমেন্ট মাধ্যম
                </label>
                <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl">
                  {(['Cash', 'bKash', 'Nagad'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMethod(m)}
                      className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                        payMethod === m ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  নোট / রসিদ বিবরণ (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="যেমন: আংশিক পরিশোধ"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCollectPaymentModalCustomer(null)}
                  className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95">
            <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">নতুন বাকি কাস্টমার এন্ট্রি</h3>
              <button
                type="button"
                onClick={() => setAddCustomerModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddCustomerSubmit} className="p-4 space-y-3">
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
                      className="w-full py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Upgrade to Standard</span>
                    </button>
                  )}
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  কাস্টমারের নাম *
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="যেমন: মো: রফিক উদ্দিন"
                  required
                  autoFocus
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  মোবাইল নম্বর *
                </label>
                <input
                  type="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="017xxxxxxxx"
                  required
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  ঠিকানা (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="দোকান বা এলাকার নাম"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  পূর্বের বকেয়া থাকলে ({storeInfo.currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={formInitialDue}
                  onChange={(e) => setFormInitialDue(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddCustomerModalOpen(false)}
                  className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCustomer}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95">
            <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">ম্যানুয়াল বকেয়া যোগ</h3>
                <p className="text-xs text-slate-500 mt-0.5">{addDueModalCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setAddDueModalCustomer(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddDueSubmit} className="p-4 space-y-3">
              {dueError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{dueError}</span>
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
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
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  বিবরণ / কারণ
                </label>
                <input
                  type="text"
                  value={manualDueNote}
                  onChange={(e) => setManualDueNote(e.target.value)}
                  placeholder="যেমন: পুরাতন হিসাব সমন্বয়"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddDueModalCustomer(null)}
                  className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDue}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingDue ? 'যোগ হচ্ছে...' : 'বকেয়া যোগ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 4. CUSTOMER LEDGER STATEMENT MODAL                         */}
      {/* ========================================================== */}
      {ledgerModalCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh] animate-in zoom-in-95">
            {/* Header */}
            <div className="p-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {ledgerModalCustomer.name} - লেজার স্টেটমেন্ট
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  ফোন: {ledgerModalCustomer.phone}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => printElement(`ledger-print-${ledgerModalCustomer.id}`)}
                  className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer"
                  title="প্রিন্ট করুন"
                >
                  <Printer className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerModalCustomer(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Current Due Box */}
            <div className="p-4 bg-white border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 font-medium">বর্তমান অবশিষ্ট বকেয়া</span>
                <p className="text-xl font-mono font-black text-rose-600">
                  {storeInfo.currency} {(ledgerModalCustomer.totalDue || 0).toLocaleString()}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500 font-medium">মোট পরিশোধিত</span>
                <p className="text-base font-mono font-black text-emerald-600">
                  {storeInfo.currency} {(ledgerModalCustomer.totalPaid || 0).toLocaleString()}
                </p>
              </div>
            </div>

            {/* Transactions List */}
            <div className="p-4 overflow-y-auto flex-1 divide-y divide-slate-100">
              {(!ledgerModalCustomer.transactions || ledgerModalCustomer.transactions.length === 0) ? (
                <div className="py-8 text-center text-slate-400 text-xs font-semibold">
                  কোনো লেনদেন রেকর্ড পাওয়া যায়নি
                </div>
              ) : (
                ledgerModalCustomer.transactions.map((tx) => {
                  const isDue = tx.type === 'due';
                  const dateStr = new Date(tx.date).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  });
                  return (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <div className="flex items-center gap-1.5 font-bold">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              isDue ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isDue ? 'বাকি' : 'জমা'}
                          </span>
                          <span className="text-slate-800">{tx.note || (isDue ? 'বাকি বিক্রয়' : 'পরিশোধ')}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                          <span>{dateStr}</span>
                          {tx.invoiceNo && <span>#{tx.invoiceNo}</span>}
                          {tx.paymentMethod && <span>({tx.paymentMethod})</span>}
                        </div>
                      </div>

                      <div className="text-right font-mono">
                        <span
                          className={`font-black text-sm block ${
                            isDue ? 'text-rose-600' : 'text-emerald-600'
                          }`}
                        >
                          {isDue ? '+' : '-'} {storeInfo.currency} {tx.amount.toLocaleString()}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          ব্যালেন্স: ৳ {tx.balanceAfter.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Hidden Printable Template */}
            <div id={`ledger-print-${ledgerModalCustomer.id}`} className="hidden print:block text-slate-900 font-mono text-xs">
              <div className="text-center pb-2 border-b border-dashed border-slate-300">
                <h2 className="text-base font-bold font-sans">{storeInfo.name}</h2>
                <p className="text-[11px] text-slate-500 font-sans">{storeInfo.address} • {storeInfo.phone}</p>
                <div className="mt-1 font-bold font-sans text-xs uppercase tracking-wide">
                  কাস্টমার খাতা লেজার স্টেটমেন্ট
                </div>
              </div>

              <div className="py-2 text-xs space-y-1 border-b border-dashed border-slate-300">
                <div className="flex justify-between">
                  <span>কাস্টমার:</span>
                  <span className="font-bold">{ledgerModalCustomer.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>মোবাইল:</span>
                  <span>{ledgerModalCustomer.phone}</span>
                </div>
                {ledgerModalCustomer.address && (
                  <div className="flex justify-between">
                    <span>ঠিকানা:</span>
                    <span>{ledgerModalCustomer.address}</span>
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
                {(ledgerModalCustomer.transactions || []).map((t) => (
                  <div key={t.id} className="flex justify-between py-1 text-xs">
                    <div>
                      <span>{new Date(t.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}</span>
                      <span className="ml-1 text-slate-500">({t.type === 'due' ? 'বাকি' : 'জমা'})</span>
                    </div>
                    <span className="font-bold">
                      {t.type === 'due' ? '+' : '-'}{storeInfo.currency} {t.amount.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-2 text-xs font-bold space-y-1">
                <div className="flex justify-between text-rose-700">
                  <span>বর্তমান অবশিষ্ট বকেয়া:</span>
                  <span className="text-sm">{storeInfo.currency} {(ledgerModalCustomer.totalDue || 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>মোট পরিশোধিত:</span>
                  <span>{storeInfo.currency} {(ledgerModalCustomer.totalPaid || 0).toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 5. PAYMENT CONFIRMATION / PRINT RECEIPT MODAL              */}
      {/* ========================================================== */}
      {lastPaymentReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 p-5 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              পেমেন্ট সফলভাবে জমা হয়েছে!
            </h3>
            <p className="text-xs text-slate-500">
              {lastPaymentReceipt.customer.name} - এর হিসাব আপডেট হয়েছে
            </p>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-left text-xs space-y-1.5 font-mono">
              <div className="flex justify-between">
                <span className="text-slate-500">জমার পরিমাণ:</span>
                <span className="font-bold text-emerald-600">
                  {storeInfo.currency} {lastPaymentReceipt.transaction.amount.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">পেমেন্ট মাধ্যম:</span>
                <span className="font-bold text-slate-800">
                  {lastPaymentReceipt.transaction.paymentMethod || 'Cash'}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1">
                <span className="text-slate-500">অবশিষ্ট বকেয়া:</span>
                <span className="font-bold text-rose-600">
                  {storeInfo.currency} {lastPaymentReceipt.customer.totalDue.toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLastPaymentReceipt(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => {
                  printElement('payment-receipt-print');
                }}
                className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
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
      {/* 6. DELETE CUSTOMER CONFIRMATION MODAL                      */}
      {/* ========================================================== */}
      {customerToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden animate-in zoom-in-95 p-5 space-y-3">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="text-center">
              <h3 className="text-base font-bold text-slate-900">
                কাস্টমার মুছে ফেলতে চান?
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                <strong>{customerToDelete.name}</strong> ({customerToDelete.phone})
                {customerToDelete.totalDue > 0 && (
                  <span className="block text-rose-600 font-bold mt-1">
                    সতর্কতা: এই কাস্টমারের {storeInfo.currency} {customerToDelete.totalDue.toLocaleString()} বকেয়া বাকি আছে!
                  </span>
                )}
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCustomerToDelete(null)}
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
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
                className="flex-1 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50"
              >
                {isDeletingCustomer ? 'মুছে ফেলা হচ্ছে...' : 'মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================== */}
      {/* 7. CUSTOMER LIMIT REACHED MODAL                            */}
      {/* ========================================================== */}
      {limitModalInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">কাস্টমার লিমিট পূর্ণ হয়েছে</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ব্যবহৃত: {limitModalInfo.used} / {limitModalInfo.limit} জন
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLimitModalInfo(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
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
                className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => {
                  setLimitModalInfo(null);
                  setActiveScreen('pricing');
                }}
                className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Upgrade to Standard</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
