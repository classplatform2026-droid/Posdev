import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  X,
  Plus,
  CreditCard,
  RefreshCw,
  Check,
  Edit2,
  Trash2,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { subscribeToRealtimeEvent } from '../../services/socket';
import { AdminPaymentItem, AdminPlanItem } from '../types';

interface AdminBillingScreenProps {
  initialSubTab?: 'payments' | 'plans';
  initialPaymentToReview?: any | null;
  initialOpenAddModal?: boolean;
  searchQuery?: string;
  onSubTabChange?: (tab: 'payments' | 'plans') => void;
  onClearAddModal?: () => void;
  onClearReviewPayment?: () => void;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onAlertsChanged?: () => void;
}

export const AdminBillingScreen: React.FC<AdminBillingScreenProps> = ({
  initialSubTab = 'payments',
  initialPaymentToReview,
  initialOpenAddModal,
  searchQuery = '',
  onSubTabChange,
  onClearAddModal,
  onClearReviewPayment,
  onShowToast,
  onAlertsChanged,
}) => {
  const [subTab, setSubTab] = useState<'payments' | 'plans'>(initialSubTab);

  const handleSelectSubTab = (tab: 'payments' | 'plans') => {
    setSubTab(tab);
    onSubTabChange?.(tab);
  };

  // Payments state
  const [payments, setPayments] = useState<AdminPaymentItem[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(true);
  const [localSearch, setLocalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [selectedPayment, setSelectedPayment] = useState<AdminPaymentItem | null>(null);

  // Add Payment Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [stores, setStores] = useState<any[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [amount, setAmount] = useState('399');
  const [method, setMethod] = useState<'bKash' | 'Nagad' | 'Rocket' | 'Upay' | 'Bank' | 'Cash'>('bKash');
  const [transactionId, setTransactionId] = useState('');
  const [planName, setPlanName] = useState('Standard');
  const [senderPhone, setSenderPhone] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'approved' | 'pending'>('approved');
  const [notes, setNotes] = useState('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Plans state
  const [plans, setPlans] = useState<AdminPlanItem[]>([]);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<AdminPlanItem | null>(null);
  const [deletePlanModalOpen, setDeletePlanModalOpen] = useState(false);
  const [planToDelete, setPlanToDelete] = useState<AdminPlanItem | null>(null);
  const [deletePlanLoading, setDeletePlanLoading] = useState(false);
  const [planForm, setPlanForm] = useState({
    name: '',
    price: 399,
    billingPeriod: 'month',
    status: 'active' as 'active' | 'inactive',
    staffLimit: 10,
    productLimit: 500,
    featuresText: 'Full POS Register\nMaximum 500 Products & Inventory\nUnlimited Sales Transactions',
  });

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialOpenAddModal) {
      setSubTab('payments');
      handleOpenAddModal();
      onClearAddModal?.();
    }
  }, [initialOpenAddModal]);

  const combinedSearch = (searchQuery || localSearch).trim();

  const fetchPayments = async () => {
    try {
      setLoadingPayments(true);
      const res = await api.getAdminPayments({
        status: statusFilter,
        method: methodFilter,
        search: combinedSearch,
      });
      if (res?.payments) setPayments(res.payments);
    } catch (err) {
      console.warn('Fetch payments notice:', err);
    } finally {
      setLoadingPayments(false);
    }
  };

  const fetchPlans = async () => {
    try {
      const res = await api.getAdminPlans();
      if (res?.plans) setPlans(res.plans);
    } catch (err) {
      console.warn('Fetch plans notice:', err);
    }
  };

  const loadStores = async () => {
    try {
      const res = await api.getAdminStores();
      if (res?.stores) {
        setStores(res.stores);
        if (res.stores.length > 0 && !selectedStoreId) {
          setSelectedStoreId(res.stores[0]._id || res.stores[0].id);
        }
      }
    } catch {}
  };

  useEffect(() => {
    fetchPayments();
  }, [combinedSearch, statusFilter, methodFilter]);

  useEffect(() => {
    loadStores();
    fetchPlans();

    const refreshOnSocket = () => {
      invalidateClientCache('/api/admin/payments');
      fetchPayments();
    };
    const unsubPaySubmitted = subscribeToRealtimeEvent('PAYMENT_SUBMITTED', refreshOnSocket);
    const unsubPayStatus = subscribeToRealtimeEvent('PAYMENT_STATUS_CHANGED', refreshOnSocket);

    return () => {
      unsubPaySubmitted();
      unsubPayStatus();
    };
  }, []);

  useEffect(() => {
    if (initialPaymentToReview) {
      setSubTab('payments');
      const targetId = initialPaymentToReview._id || initialPaymentToReview.id;
      const match = payments.find(
        (p) => (targetId && p._id === targetId) || (initialPaymentToReview.transactionId && p.transactionId === initialPaymentToReview.transactionId)
      );
      if (match) {
        setSelectedPayment(match);
      } else {
        setSelectedPayment({
          _id: targetId || 'pay_001',
          storeId: initialPaymentToReview.storeId || 'store_001',
          storeName: initialPaymentToReview.shop || initialPaymentToReview.storeName || 'Shop',
          planName: initialPaymentToReview.planName || 'Standard',
          transactionId: initialPaymentToReview.transactionId || `TXN-${Date.now().toString().slice(-6)}`,
          amount: initialPaymentToReview.rawAmount || initialPaymentToReview.amount || 399,
          method: initialPaymentToReview.method || 'bKash',
          status: initialPaymentToReview.status || 'pending',
          submittedAt: initialPaymentToReview.submittedAt || new Date().toISOString(),
        });
      }
    }
  }, [initialPaymentToReview, payments]);

  const handleOpenAddModal = () => {
    setTransactionId(`TRX-${Math.random().toString(36).substring(2, 8).toUpperCase()}`);
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStoreId) {
      setFormError('Please select a store.');
      return;
    }
    if (!amount || Number(amount) <= 0) {
      setFormError('Enter a valid amount.');
      return;
    }
    if (!transactionId.trim()) {
      setFormError('Transaction ID is required.');
      return;
    }

    try {
      setIsSubmittingPayment(true);
      setFormError(null);
      await api.createAdminPayment({
        storeId: selectedStoreId,
        amount: Number(amount),
        method,
        transactionId: transactionId.trim(),
        planName,
        status: paymentStatus,
        senderPhone: senderPhone.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onShowToast?.(`Payment of ৳${amount} recorded.`, 'success');
      setIsAddModalOpen(false);
      fetchPayments();
      onAlertsChanged?.();
    } catch (err: any) {
      setFormError(err.message || 'Failed to record payment.');
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const handleConfirmApprove = async () => {
    if (!selectedPayment) return;
    try {
      await api.approveAdminPayment(selectedPayment._id);
      onShowToast?.('Payment approved and subscription activated.', 'success');
      setSelectedPayment(null);
      onClearReviewPayment?.();
      fetchPayments();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to approve payment.', 'danger');
    }
  };

  const handleConfirmReject = async () => {
    if (!selectedPayment) return;
    try {
      await api.rejectAdminPayment(selectedPayment._id, 'Payment rejected by administrator.');
      onShowToast?.(`Payment ${selectedPayment.transactionId} rejected.`, 'danger');
      setSelectedPayment(null);
      onClearReviewPayment?.();
      fetchPayments();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to reject payment.', 'danger');
    }
  };

  const openCreatePlanModal = () => {
    setEditingPlan(null);
    setPlanForm({
      name: '',
      price: 399,
      billingPeriod: 'month',
      status: 'active',
      staffLimit: 10,
      productLimit: 500,
      featuresText: 'Full POS Register\nMaximum 500 Products & Inventory\nUnlimited Sales Transactions',
    });
    setPlanModalOpen(true);
  };

  const openEditPlanModal = (plan: AdminPlanItem) => {
    setEditingPlan(plan);
    setPlanForm({
      name: plan.name,
      price: plan.price,
      billingPeriod: plan.billingPeriod || 'month',
      status: plan.status,
      staffLimit: plan.staffLimit,
      productLimit: plan.productLimit,
      featuresText: (plan.features || []).join('\n'),
    });
    setPlanModalOpen(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const features = planForm.featuresText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editingPlan) {
        await api.updateAdminPlan(editingPlan._id, {
          name: planForm.name,
          price: Number(planForm.price),
          billingPeriod: planForm.billingPeriod,
          status: planForm.status,
          staffLimit: Number(planForm.staffLimit),
          productLimit: Number(planForm.productLimit),
          features,
        });
        onShowToast?.(`Plan "${planForm.name}" updated.`, 'success');
      } else {
        await api.createAdminPlan({
          name: planForm.name,
          price: Number(planForm.price),
          billingPeriod: planForm.billingPeriod,
          status: planForm.status,
          staffLimit: Number(planForm.staffLimit),
          productLimit: Number(planForm.productLimit),
          features,
        });
        onShowToast?.(`Plan "${planForm.name}" created.`, 'success');
      }
      setPlanModalOpen(false);
      fetchPlans();
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to save plan.', 'danger');
    }
  };

  const confirmDeletePlan = async () => {
    if (!planToDelete) return;
    try {
      setDeletePlanLoading(true);
      const res = await api.deleteAdminPlan(planToDelete._id);
      onShowToast?.(res.message || `Plan "${planToDelete.name}" deleted.`, 'success');
      setDeletePlanModalOpen(false);
      setPlanToDelete(null);
      fetchPlans();
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to delete plan.', 'danger');
    } finally {
      setDeletePlanLoading(false);
    }
  };

  const filteredPlans = useMemo(() => {
    const q = combinedSearch.toLowerCase();
    if (!q) return plans;
    return plans.filter((p) => p.name.toLowerCase().includes(q));
  }, [plans, combinedSearch]);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      {/* Header + Segmented Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Billing</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Verify shop subscription payments and manage pricing plans
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center bg-slate-100 p-1 rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => handleSelectSubTab('payments')}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                subTab === 'payments' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Payments
            </button>
            <button
              type="button"
              onClick={() => handleSelectSubTab('plans')}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                subTab === 'plans' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Subscription Plans
            </button>
          </div>

          {subTab === 'payments' ? (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Payment</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreatePlanModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Plan</span>
            </button>
          )}
        </div>
      </div>

      {/* PAYMENTS TAB */}
      {subTab === 'payments' && (
        <>
          <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Search by shop or TrxID..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-medium text-slate-600 shrink-0">
                {['all', 'pending', 'approved', 'rejected'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`px-2.5 py-1 rounded-md capitalize text-[11px] cursor-pointer ${
                      statusFilter === s ? 'bg-white text-slate-900 font-semibold shadow-2xs' : 'hover:text-slate-900'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>

              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 font-medium focus:outline-none shrink-0"
              >
                <option value="all">All Methods</option>
                <option value="bKash">bKash</option>
                <option value="Nagad">Nagad</option>
                <option value="Rocket">Rocket</option>
                <option value="Upay">Upay</option>
                <option value="Bank">Bank</option>
                <option value="Cash">Cash</option>
              </select>

              <button
                type="button"
                onClick={fetchPayments}
                disabled={loadingPayments}
                className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPayments ? 'animate-spin text-blue-600' : ''}`} />
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200/80 text-slate-500 font-medium text-[11px]">
                    <th className="py-3 px-4">Shop</th>
                    <th className="py-3 px-4">Transaction ID</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        <CreditCard className="w-7 h-7 mx-auto mb-2 text-slate-300" />
                        <p className="font-semibold text-slate-600">No payment records found</p>
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p._id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-semibold text-slate-900">{p.storeName}</td>
                        <td className="py-3.5 px-4 font-mono text-slate-700">{p.transactionId}</td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-slate-900 tabular-nums">
                          ৳ {p.amount}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700">{p.method}</td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`font-semibold capitalize ${
                              p.status === 'approved'
                                ? 'text-emerald-700'
                                : p.status === 'rejected'
                                ? 'text-rose-600'
                                : 'text-amber-600'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPayment(p)}
                            className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            Review
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="sm:hidden divide-y divide-slate-100">
              {payments.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">No payments found</div>
              ) : (
                payments.map((p) => (
                  <div
                    key={p._id}
                    onClick={() => setSelectedPayment(p)}
                    className="p-4 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">{p.storeName}</p>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        ৳{p.amount} · {p.method} · {p.transactionId}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold capitalize shrink-0 ${
                        p.status === 'approved'
                          ? 'text-emerald-700'
                          : p.status === 'rejected'
                          ? 'text-rose-600'
                          : 'text-amber-600'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* SUBSCRIPTION PLANS TAB */}
      {subTab === 'plans' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPlans.map((plan) => (
            <div
              key={plan._id}
              className="bg-white border border-slate-200/80 rounded-xl p-5 flex flex-col justify-between space-y-5"
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">{plan.name}</h3>
                  <span
                    className={`text-[11px] font-semibold ${
                      plan.status === 'active' ? 'text-emerald-700' : 'text-slate-400'
                    }`}
                  >
                    {plan.status === 'active' ? 'Active' : 'Inactive'}
                  </span>
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">৳ {plan.price}</span>
                  <span className="text-xs text-slate-500">/ {plan.billingPeriod || 'month'}</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1 font-mono">
                  Up to {plan.staffLimit} staff · {plan.productLimit} products
                </p>
                <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
                  {(plan.features || []).map((feature, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs text-slate-700">
                      <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>{feature}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditPlanModal(plan)}
                  className="flex-1 py-2 px-3 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>Edit Plan</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlanToDelete(plan);
                    setDeletePlanModalOpen(true);
                  }}
                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg cursor-pointer"
                  title="Delete Plan"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* REVIEW PAYMENT MODAL */}
      {selectedPayment && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">Payment Review</h2>
              <button
                type="button"
                onClick={() => {
                  setSelectedPayment(null);
                  onClearReviewPayment?.();
                }}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Shop</span>
                <span className="font-semibold text-slate-900">{selectedPayment.storeName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Amount</span>
                <span className="font-bold font-mono text-slate-900">৳ {selectedPayment.amount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Method</span>
                <span className="font-semibold text-slate-800">{selectedPayment.method}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Transaction ID</span>
                <span className="font-mono font-semibold text-blue-700">{selectedPayment.transactionId}</span>
              </div>
              {selectedPayment.senderPhone && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Sender Phone</span>
                  <span className="font-mono text-slate-800">{selectedPayment.senderPhone}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-slate-200/70">
                <span className="text-slate-500">Status</span>
                <span className="font-semibold capitalize">{selectedPayment.status}</span>
              </div>
            </div>

            {selectedPayment.status === 'pending' && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleConfirmReject}
                  className="flex-1 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg text-xs cursor-pointer"
                >
                  Reject
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApprove}
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-xs cursor-pointer"
                >
                  Approve & Activate
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* RECORD PAYMENT MODAL */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">Record Payment</h2>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreatePayment} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Shop *</label>
                <select
                  required
                  value={selectedStoreId}
                  onChange={(e) => {
                    setSelectedStoreId(e.target.value);
                    const found = stores.find((s) => (s._id || s.id) === e.target.value);
                    if (found?.subscription?.plan) setPlanName(found.subscription.plan);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium text-slate-800"
                >
                  {stores.map((s) => (
                    <option key={s._id || s.id} value={s._id || s.id}>
                      {s.name} ({s.branch || 'Main'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Amount (৳) *</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono font-semibold"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Plan</label>
                  <select
                    value={planName}
                    onChange={(e) => {
                      const nextPlanName = e.target.value;
                      setPlanName(nextPlanName);
                      const matchedPlan = plans.find((p) => p.name === nextPlanName);
                      if (matchedPlan && typeof matchedPlan.price === 'number' && matchedPlan.price > 0) {
                        setAmount(String(matchedPlan.price));
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium"
                  >
                    {plans.length > 0 ? (
                      plans.map((p) => (
                        <option key={p._id || p.name} value={p.name}>
                          {p.name} (৳{p.price ?? 0}/{p.billingPeriod || 'mo'})
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="Free">Free (৳0/mo)</option>
                        <option value="Standard">Standard (৳399/mo)</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Method *</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['bKash', 'Nagad', 'Rocket', 'Upay', 'Bank', 'Cash'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`py-1.5 rounded-lg border font-semibold cursor-pointer ${
                        method === m
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">Transaction ID *</label>
                  <button
                    type="button"
                    onClick={() => setTransactionId(`TRX-${Math.random().toString(36).substring(2, 8).toUpperCase()}`)}
                    className="text-[11px] text-blue-600 font-semibold hover:underline cursor-pointer"
                  >
                    Generate
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Sender Phone</label>
                  <input
                    type="text"
                    value={senderPhone}
                    onChange={(e) => setSenderPhone(e.target.value)}
                    placeholder="017xxxxxxxx"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Status</label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as 'approved' | 'pending')}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium"
                  >
                    <option value="approved">Approved</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment note"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold cursor-pointer"
                >
                  {isSubmittingPayment ? 'Saving...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE/EDIT PLAN MODAL */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">
                {editingPlan ? 'Edit Plan' : 'Create Plan'}
              </h2>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePlan} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Plan Name *</label>
                  <input
                    type="text"
                    required
                    value={planForm.name}
                    onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Price (৳) *</label>
                  <input
                    type="number"
                    required
                    value={planForm.price}
                    onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono font-semibold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Period</label>
                  <input
                    type="text"
                    value={planForm.billingPeriod}
                    onChange={(e) => setPlanForm({ ...planForm, billingPeriod: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Staff Limit</label>
                  <input
                    type="number"
                    value={planForm.staffLimit}
                    onChange={(e) => setPlanForm({ ...planForm, staffLimit: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Product Limit</label>
                  <input
                    type="number"
                    value={planForm.productLimit}
                    onChange={(e) => setPlanForm({ ...planForm, productLimit: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Features (one per line)</label>
                <textarea
                  rows={4}
                  value={planForm.featuresText}
                  onChange={(e) => setPlanForm({ ...planForm, featuresText: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPlanModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg font-semibold cursor-pointer"
                >
                  Save Plan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE PLAN MODAL */}
      {deletePlanModalOpen && planToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-rose-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Delete Plan?</h2>
                <p className="text-xs text-slate-500">
                  Remove "{planToDelete.name}"? Stores using this plan must migrate first.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeletePlanModalOpen(false);
                  setPlanToDelete(null);
                }}
                className="px-3.5 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletePlanLoading}
                onClick={confirmDeletePlan}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                {deletePlanLoading ? 'Deleting...' : 'Delete Plan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
