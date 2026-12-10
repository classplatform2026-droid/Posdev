import React, { useState, useEffect, useMemo } from 'react';
import {
  Store,
  Search,
  Plus,
  ArrowLeft,
  Phone,
  Users,
  AlertTriangle,
  X,
  Check,
  Copy,
  Eye,
  EyeOff,
  ShoppingBag,
  KeyRound,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Trash2,
  CreditCard,
  Sliders,
  Megaphone,
  Save,
  Send,
  CalendarPlus,
  UserPlus,
  Shield,
  MessageCircle,
} from 'lucide-react';
import { api, invalidateClientCache } from '../../services/api';
import { usePos } from '../../context/PosContext';
import { AdminNoticeItem, AdminStoreItem, FeatureDefinition } from '../types';
import { getAdminPath, navigateToUrl, parseRoute } from '../../utils/router';

function toClientWhatsappDigits(rawPhone?: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length >= 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

function buildShopWhatsappHref(shop: AdminStoreItem): string {
  const waDigits = shop.whatsappPhone || toClientWhatsappDigits(shop.ownerPhone || shop.phone);
  if (!waDigits) return '';
  const owner = shop.ownerName || shop.name;
  const plan = shop.subscription?.plan || 'Standard';
  if (shop.subscriptionHealth === 'expired') {
    const text = `আসসালামু আলাইকুম ${owner},\nআপনার "${shop.name}" দোকানের ShopPOS সাবস্ক্রিপশন মেয়াদ শেষ হয়ে গেছে। নিরবচ্ছিন্ন POS ও ড্যাশবোর্ড সেবা চালু রাখতে অনুগ্রহ করে রিনিউ করুন।`;
    return `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`;
  }
  if (shop.subscriptionHealth === 'expiring_soon') {
    const daysLeft = Math.max(1, shop.daysRemaining || 1);
    const text = `আসসালামু আলাইকুম ${owner},\nআপনার "${shop.name}" দোকানের ShopPOS (${plan} প্ল্যান) সাবস্ক্রিপশনের মেয়াদ ${daysLeft} দিনের মধ্যে শেষ হবে। সময়মতো রিনিউ করতে এই মেসেজে রিপ্লাই দিন।`;
    return `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`;
  }
  const text = `আসসালামু আলাইকুম ${owner},\nShopPOS সাপোর্ট টিম থেকে "${shop.name}" সম্পর্কে যোগাযোগ করছি।`;
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`;
}

interface AdminShopsScreenProps {
  initialSelectedShopId?: string | null;
  initialOpenCreateModal?: boolean;
  initialHealthFilter?: string;
  initialStatusFilter?: string;
  searchQuery?: string;
  onHealthFilterChange?: (val: string) => void;
  onStatusFilterChange?: (val: string) => void;
  onClearSelectedShop?: () => void;
  onClearCreateModal?: () => void;
  onShowToast?: (msg: string, type?: 'success' | 'danger') => void;
  onSwitchToOwnerPos?: () => void;
  onAlertsChanged?: () => void;
}

type ShopDrawerTab = 'overview' | 'billing' | 'features' | 'staff' | 'notice';

export const AdminShopsScreen: React.FC<AdminShopsScreenProps> = ({
  initialSelectedShopId,
  initialOpenCreateModal,
  initialHealthFilter = 'all',
  initialStatusFilter = 'all',
  searchQuery = '',
  onHealthFilterChange,
  onStatusFilterChange,
  onClearSelectedShop,
  onClearCreateModal,
  onShowToast,
  onSwitchToOwnerPos,
  onAlertsChanged,
}) => {
  const { impersonateStore } = usePos();
  const [stores, setStores] = useState<AdminStoreItem[]>([]);
  const [storesSummary, setStoresSummary] = useState({
    total: 0,
    expiringSoon: 0,
    expired: 0,
    paidActive: 0,
    free: 0,
  });
  const [loading, setLoading] = useState(true);
  const [rowExtendingId, setRowExtendingId] = useState<string | null>(null);
  const [impersonatingId, setImpersonatingId] = useState<string | null>(null);
  const [localSearch, setLocalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [typeFilter, setTypeFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [healthFilter, setHealthFilter] = useState(initialHealthFilter);

  const [selectedShopId, setSelectedShopId] = useState<string | null>(initialSelectedShopId || null);
  const [shopDetails, setShopDetails] = useState<any | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [drawerTab, setDrawerTab] = useState<ShopDrawerTab>('overview');

  // Overview edit state
  const [editShopForm, setEditShopForm] = useState({
    name: '',
    branch: '',
    phone: '',
    address: '',
    storeType: 'grocery',
  });
  const [savingShopEdit, setSavingShopEdit] = useState(false);

  // Plan & Billing state inside drawer
  const [availablePlans, setAvailablePlans] = useState<any[]>([]);
  const [customExtendDays, setCustomExtendDays] = useState('30');
  const [planDurationDays, setPlanDurationDays] = useState<'30' | '90' | '180' | '365'>('30');
  const [exactExpiryDate, setExactExpiryDate] = useState('');
  const [showQuotaOverrides, setShowQuotaOverrides] = useState(false);
  const [subQuotaForm, setSubQuotaForm] = useState({
    billingCycle: 'monthly' as 'monthly' | 'yearly',
    productLimit: '120',
    customerLimit: '30',
    monthlySalesLimit: '360',
    staffLimit: '10',
    retentionDays: '60',
  });
  const [quickPayOpen, setQuickPayOpen] = useState(false);
  const [quickPayForm, setQuickPayForm] = useState({
    amount: '399',
    planName: 'Standard',
    method: 'bKash' as 'bKash' | 'Nagad' | 'Rocket' | 'Upay' | 'Bank' | 'Cash',
    transactionId: '',
    senderPhone: '',
    status: 'approved' as 'approved' | 'pending',
    notes: '',
  });
  const [billingActionLoading, setBillingActionLoading] = useState(false);

  // Features state inside drawer
  const [featureDefinitions, setFeatureDefinitions] = useState<FeatureDefinition[]>([]);
  const [shopFeatures, setShopFeatures] = useState<Record<string, boolean>>({});
  const [savingFeatures, setSavingFeatures] = useState(false);

  // Credential reset modal (Owner or Staff)
  const [resetCredModal, setResetCredModal] = useState<{
    open: boolean;
    userId: string;
    userName: string;
    userRole: string;
  } | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetNewPin, setResetNewPin] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resettingCreds, setResettingCreds] = useState(false);
  const [resetCredResult, setResetCredResult] = useState<{
    userName: string;
    userRole: string;
    loginIdentifier: string;
    newPassword?: string;
    newPin?: string;
    whatsappShareUrl?: string;
  } | null>(null);

  // Add Staff modal
  const [addStaffModalOpen, setAddStaffModalOpen] = useState(false);
  const [newStaffForm, setNewStaffForm] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'Cashier',
    password: '',
    pin: '',
  });
  const [addingStaff, setAddingStaff] = useState(false);

  // Direct notice state
  const [noticeForm, setNoticeForm] = useState({
    title: '',
    message: '',
    priority: 'info' as 'info' | 'warning' | 'urgent',
  });
  const [sendingNotice, setSendingNotice] = useState(false);
  const [shopNotices, setShopNotices] = useState<AdminNoticeItem[]>([]);

  // Add Shop Modal State
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addLoading, setAddLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  const initialShopForm = {
    name: '',
    branch: 'Main Branch',
    storeType: 'grocery' as 'grocery' | 'fashion' | 'electronics' | 'pharmacy' | 'restaurant' | 'general',
    phone: '',
    address: 'Dhaka, Bangladesh',
    tagline: 'Retail POS Store',
    currency: '৳',
    taxRate: 0,
    printerSize: '80mm' as '80mm' | '58mm',
    receiptFooter: 'Thank you for shopping with us! Please come again.',
    ownerName: '',
    ownerPhone: '',
    ownerEmail: '',
    ownerPassword: '123456',
    pin: '1234',
    plan: 'Free',
    billingCycle: 'monthly' as 'monthly' | 'yearly',
    seedProducts: true,
  };
  const [newShop, setNewShop] = useState(initialShopForm);

  // Post-creation Credentials Modal
  const [credentialsModalOpen, setCredentialsModalOpen] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<any | null>(null);
  const [createdWhatsappUrl, setCreatedWhatsappUrl] = useState<string>('');

  // Suspend Modal State
  const [suspendModalOpen, setSuspendModalOpen] = useState(false);
  const [targetShopForSuspend, setTargetShopForSuspend] = useState<any | null>(null);
  const [suspendReason, setSuspendReason] = useState('Your account has been suspended by the administrator.');
  const [suspendingShop, setSuspendingShop] = useState(false);

  // Permanent Delete Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [targetShopForDelete, setTargetShopForDelete] = useState<any | null>(null);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');
  const [deleteAdminPassword, setDeleteAdminPassword] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);

  const combinedSearch = (searchQuery || localSearch).trim();

  useEffect(() => {
    setHealthFilter(initialHealthFilter || 'all');
  }, [initialHealthFilter]);

  useEffect(() => {
    setStatusFilter(initialStatusFilter || 'all');
  }, [initialStatusFilter]);

  const fetchStores = async () => {
    try {
      setLoading(true);
      const res = await api.getAdminStores({
        search: combinedSearch,
        status: statusFilter,
        type: typeFilter,
        plan: planFilter,
        health: healthFilter,
      });
      if (res?.stores) {
        setStores(res.stores);
      }
      if (res?.summary) {
        setStoresSummary(res.summary);
      }
    } catch (err) {
      console.warn('Fetch stores notice:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStores();
  }, [combinedSearch, statusFilter, typeFilter, planFilter, healthFilter]);

  const loadShopDetails = async (id: string) => {
    try {
      setDetailsLoading(true);
      const [detailsRes, featuresRes, plansRes, noticesRes] = await Promise.all([
        api.getAdminStoreDetails(id),
        api.getAdminFeatures().catch(() => null),
        api.getAdminPlans().catch(() => null),
        api.getAdminNotices(id).catch(() => null),
      ]);

      if (detailsRes?.store) {
        setShopDetails(detailsRes);
        setEditShopForm({
          name: detailsRes.store.name || '',
          branch: detailsRes.store.branch || '',
          phone: detailsRes.store.phone || '',
          address: detailsRes.store.address || '',
          storeType: detailsRes.store.storeType || 'grocery',
        });

        const sub = detailsRes.store.subscription || {};
        const isStd = (sub.plan || '').toLowerCase() === 'standard';
        if (sub.expiryDate) {
          const parsed = new Date(sub.expiryDate);
          setExactExpiryDate(!isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : '');
        } else {
          setExactExpiryDate('');
        }
        setSubQuotaForm({
          billingCycle: sub.billingCycle === 'yearly' ? 'yearly' : 'monthly',
          productLimit: String(sub.productLimit ?? (isStd ? 500 : 120)),
          customerLimit: String(sub.customerLimit ?? (isStd ? 300 : 30)),
          monthlySalesLimit: String(sub.monthlySalesLimit ?? (isStd ? -1 : 360)),
          staffLimit: String(sub.staffLimit ?? (isStd ? 15 : 10)),
          retentionDays: String(sub.retentionDays ?? (isStd ? 150 : 60)),
        });

        if (featuresRes?.definitions) {
          setFeatureDefinitions(featuresRes.definitions);
          const mergedFeatures: Record<string, boolean> = {};
          const storeFeats = detailsRes.store.features || {};
          const globalFeats = featuresRes.globalFeatures || {};
          featuresRes.definitions.forEach((def: FeatureDefinition) => {
            if (typeof storeFeats[def.key] === 'boolean') {
              mergedFeatures[def.key] = storeFeats[def.key];
            } else if (typeof globalFeats[def.key] === 'boolean') {
              mergedFeatures[def.key] = globalFeats[def.key];
            } else {
              mergedFeatures[def.key] = def.defaultValue;
            }
          });
          setShopFeatures(mergedFeatures);
        }
      }

      if (plansRes?.plans) {
        setAvailablePlans(plansRes.plans);
      }
      if (noticesRes?.notices) {
        setShopNotices(noticesRes.notices);
      }
    } catch (err: any) {
      console.warn('Failed to load shop details:', err);
      if (err?.status === 404) {
        onShowToast?.('This shop no longer exists or was deleted.', 'danger');
        setSelectedShopId(null);
        setShopDetails(null);
        onClearSelectedShop?.();
      } else {
        onShowToast?.(err?.message || 'Failed to load shop details.', 'danger');
      }
    } finally {
      setDetailsLoading(false);
    }
  };

  useEffect(() => {
    if (selectedShopId) {
      loadShopDetails(selectedShopId);
      navigateToUrl(getAdminPath('shops', { itemId: selectedShopId }));
    } else {
      setShopDetails(null);
      setDrawerTab('overview');
      const parsed = parseRoute();
      if (parsed.zone === 'admin' && parsed.adminTab === 'shops' && parsed.adminItemId) {
        navigateToUrl(getAdminPath('shops'));
      }
    }
  }, [selectedShopId]);

  useEffect(() => {
    setSelectedShopId(initialSelectedShopId || null);
  }, [initialSelectedShopId]);

  useEffect(() => {
    if (initialOpenCreateModal) {
      setNewShop(initialShopForm);
      setShowAdvancedOptions(false);
      setAddModalOpen(true);
      onClearCreateModal?.();
    }
  }, [initialOpenCreateModal]);

  const handleStoreTypeChange = (type: any) => {
    const defTax = type === 'fashion' || type === 'electronics' || type === 'general' ? 5 : 0;
    setNewShop((prev) => ({ ...prev, storeType: type, taxRate: defTax }));
  };

  const handleQuickExtendRow = async (store: AdminStoreItem) => {
    const id = store._id || store.id;
    if (!id || rowExtendingId) return;
    setRowExtendingId(id);
    try {
      const res = await api.adminExtendSubscription(id, 30);
      invalidateClientCache('/api/admin');
      onShowToast?.(res.message || `Extended "${store.name}" by 30 days.`, 'success');
      await fetchStores();
      onAlertsChanged?.();
      if (selectedShopId === id) {
        await loadShopDetails(id);
      }
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to extend subscription.', 'danger');
    } finally {
      setRowExtendingId(null);
    }
  };

  const handleToggleSuspend = async (store: any) => {
    try {
      if (store.status === 'suspended') {
        await api.adminActivateStore(store._id);
        invalidateClientCache('/api/admin');
        onShowToast?.(`Store "${store.name}" activated.`, 'success');
        fetchStores();
        onAlertsChanged?.();
        if (selectedShopId === store._id) loadShopDetails(store._id);
      } else {
        setTargetShopForSuspend(store);
        setSuspendModalOpen(true);
      }
    } catch (err) {
      onShowToast?.((err as Error).message || 'Failed to update store status.', 'danger');
    }
  };

  const confirmSuspend = async () => {
    if (!targetShopForSuspend || suspendingShop) return;
    setSuspendingShop(true);
    try {
      await api.adminSuspendStore(targetShopForSuspend._id, suspendReason);
      invalidateClientCache('/api/admin');
      onShowToast?.(`Store "${targetShopForSuspend.name}" suspended.`, 'danger');
      setSuspendModalOpen(false);
      setTargetShopForSuspend(null);
      fetchStores();
      onAlertsChanged?.();
      if (selectedShopId === targetShopForSuspend._id) loadShopDetails(targetShopForSuspend._id);
    } catch (err) {
      onShowToast?.((err as Error).message || 'Failed to suspend store.', 'danger');
    } finally {
      setSuspendingShop(false);
    }
  };

  const handleInitiateDeleteShop = (store: any) => {
    setTargetShopForDelete(store);
    setDeleteConfirmationText('');
    setDeleteAdminPassword('');
    setDeleteModalOpen(true);
  };

  const confirmDeleteShop = async () => {
    if (!targetShopForDelete) return;
    if (deleteConfirmationText.trim() !== targetShopForDelete.name) {
      onShowToast?.('Store name does not match confirmation text.', 'danger');
      return;
    }
    if (!deleteAdminPassword.trim()) {
      onShowToast?.('Admin password is required to confirm permanent deletion.', 'danger');
      return;
    }

    try {
      setDeleteLoading(true);
      const res = await api.deleteAdminStore(targetShopForDelete._id, deleteAdminPassword);
      invalidateClientCache('/api/admin');
      onShowToast?.(res.message || `Store "${targetShopForDelete.name}" deleted.`, 'success');
      setDeleteModalOpen(false);
      setTargetShopForDelete(null);
      if (selectedShopId === targetShopForDelete._id) {
        setSelectedShopId(null);
        onClearSelectedShop?.();
      }
      fetchStores();
      onAlertsChanged?.();
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to delete store.', 'danger');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleOpenStorePos = async (storeOrId: string | { _id: string; status?: string }) => {
    const storeId = typeof storeOrId === 'string' ? storeOrId : storeOrId._id;
    const knownStore =
      typeof storeOrId === 'string'
        ? stores.find((s) => s._id === storeId) || (shopDetails?.store?._id === storeId ? shopDetails.store : null)
        : storeOrId;

    if (knownStore?.status === 'suspended') {
      onShowToast?.('This shop is suspended. Activate the shop before opening its Store POS.', 'danger');
      return;
    }
    if (impersonatingId) return;

    setImpersonatingId(storeId);
    try {
      const ok = await impersonateStore(storeId);
      if (ok) {
        onShowToast?.('Switched to Store POS session.', 'success');
        onSwitchToOwnerPos?.();
      } else {
        onShowToast?.('Could not open store POS.', 'danger');
      }
    } catch (err) {
      onShowToast?.((err as Error).message || 'Failed to open store POS.', 'danger');
    } finally {
      setImpersonatingId(null);
    }
  };

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShop.name.trim()) {
      onShowToast?.('Shop name is required.', 'danger');
      return;
    }
    const cleanPhone = (newShop.phone || newShop.ownerPhone || '').trim();
    if (!cleanPhone) {
      onShowToast?.('Login mobile number is required.', 'danger');
      return;
    }
    if (!newShop.ownerName.trim()) {
      onShowToast?.('Owner name is required.', 'danger');
      return;
    }

    setAddLoading(true);
    try {
      const payload = {
        ...newShop,
        name: newShop.name.trim(),
        phone: cleanPhone,
        ownerPhone: cleanPhone,
        ownerName: newShop.ownerName.trim(),
        ownerPassword: newShop.ownerPassword || '123456',
        pin: newShop.pin || '1234',
        branch: newShop.branch?.trim() || 'Main Branch',
        address: newShop.address?.trim() || 'Dhaka, Bangladesh',
        currency: '৳',
        plan: newShop.plan || 'Free',
      };
      const res = await api.createAdminStore(payload);
      invalidateClientCache('/api/admin');
      onShowToast?.(`Shop "${newShop.name}" created.`, 'success');
      setAddModalOpen(false);
      setShowAdvancedOptions(false);
      const creds = res.credentials || {
        shopId: res.store?._id,
        shopName: newShop.name,
        branch: newShop.branch || 'Main Branch',
        ownerName: newShop.ownerName,
        loginPhone: cleanPhone,
        loginPassword: newShop.ownerPassword || '123456',
        pin: newShop.pin || '1234',
        plan: newShop.plan || 'Free',
      };
      setCreatedCredentials(creds);
      const waDigits = toClientWhatsappDigits(creds.loginPhone);
      const fallbackWa = waDigits
        ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
            `আসসালামু আলাইকুম ${creds.ownerName},\nআপনার "${creds.shopName}" দোকানের ShopPOS (${creds.plan} প্ল্যান) অ্যাকাউন্ট তৈরি করা হয়েছে!\n\nলগইন মোবাইল: ${creds.loginPhone}\nপাসওয়ার্ড: ${creds.loginPassword}\nস্টাফ PIN: ${creds.pin}\nলগইন লিংক: ${window.location.origin}`
          )}`
        : '';
      setCreatedWhatsappUrl(res.whatsappShareUrl || fallbackWa);
      setCredentialsModalOpen(true);
      setNewShop(initialShopForm);
      fetchStores();
      onAlertsChanged?.();
    } catch (err) {
      onShowToast?.((err as Error).message || 'Failed to create shop.', 'danger');
    } finally {
      setAddLoading(false);
    }
  };

  const copyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard?.writeText(text);
    onShowToast?.(`${fieldName} copied.`, 'success');
  };

  const copyFullCredentials = () => {
    if (!createdCredentials) return;
    const text = `ShopPOS Credentials\nShop: ${createdCredentials.shopName} (${createdCredentials.branch})\nOwner: ${createdCredentials.ownerName}\nLogin Phone: ${createdCredentials.loginPhone}\nPassword: ${createdCredentials.loginPassword}\nPIN: ${createdCredentials.pin}\nPlan: ${createdCredentials.plan}\nURL: ${window.location.origin}`;
    navigator.clipboard?.writeText(text);
    onShowToast?.('Credentials copied to clipboard.', 'success');
  };

  // Drawer Action Handlers
  const handleSaveShopEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId) return;
    setSavingShopEdit(true);
    try {
      const res = await api.updateAdminStore(selectedShopId, editShopForm);
      onShowToast?.(res.message || 'Shop details updated.', 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to update shop details.', 'danger');
    } finally {
      setSavingShopEdit(false);
    }
  };

  const handleChangePlan = async (planName: string) => {
    if (!selectedShopId) return;
    setBillingActionLoading(true);
    try {
      const days = Number(planDurationDays) || 30;
      const res = await api.changeStorePlan(selectedShopId, planName, {
        durationDays: planName.toLowerCase() === 'free' ? undefined : days,
        billingCycle: days >= 365 ? 'yearly' : 'monthly',
      });
      onShowToast?.(res.message || `Plan changed to ${planName}.`, 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to change plan.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleExtendDays = async (days: number) => {
    if (!selectedShopId || days <= 0) return;
    setBillingActionLoading(true);
    try {
      const res = await api.adminExtendSubscription(selectedShopId, days);
      onShowToast?.(res.message || `Extended subscription by ${days} days.`, 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to extend subscription.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleUpdateSubStatus = async (status: string) => {
    if (!selectedShopId) return;
    setBillingActionLoading(true);
    try {
      const res = await api.adminUpdateSubscriptionStatus(selectedShopId, status);
      onShowToast?.(res.message || `Subscription set to ${status}.`, 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to update subscription status.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleSaveExactExpiry = async () => {
    if (!selectedShopId || !exactExpiryDate) {
      onShowToast?.('Select a valid expiry date.', 'danger');
      return;
    }
    setBillingActionLoading(true);
    try {
      const res = await api.adminUpdateSubscriptionControl(selectedShopId, {
        expiryDate: exactExpiryDate,
      });
      onShowToast?.(res.message || 'Expiry date updated.', 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to update expiry date.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleExpireNow = async () => {
    if (!selectedShopId) return;
    setBillingActionLoading(true);
    try {
      const res = await api.adminExpireSubscription(selectedShopId);
      onShowToast?.(res.message || 'Subscription expired and downgraded to Free.', 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to expire subscription.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleSaveQuotaOverrides = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId) return;
    setBillingActionLoading(true);
    try {
      const res = await api.adminUpdateSubscriptionControl(selectedShopId, {
        billingCycle: subQuotaForm.billingCycle,
        productLimit: Number(subQuotaForm.productLimit),
        customerLimit: Number(subQuotaForm.customerLimit),
        monthlySalesLimit: Number(subQuotaForm.monthlySalesLimit),
        staffLimit: Number(subQuotaForm.staffLimit),
        retentionDays: Number(subQuotaForm.retentionDays),
      });
      onShowToast?.(res.message || 'Custom subscription limits saved.', 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to save quota overrides.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleResetQuotasToPlan = async () => {
    if (!selectedShopId) return;
    setBillingActionLoading(true);
    try {
      const res = await api.adminUpdateSubscriptionControl(selectedShopId, {
        resetLimitsToPlan: true,
      });
      onShowToast?.(res.message || 'Limits reset to plan defaults.', 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to reset limits.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleApproveShopPayment = async (paymentId: string) => {
    if (!selectedShopId) return;
    setBillingActionLoading(true);
    try {
      const res = await api.approveAdminPayment(paymentId);
      onShowToast?.(res.message || 'Payment approved and subscription activated.', 'success');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to approve payment.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleRejectShopPayment = async (paymentId: string) => {
    if (!selectedShopId) return;
    setBillingActionLoading(true);
    try {
      const res = await api.rejectAdminPayment(paymentId, 'Rejected from Subscription Control.');
      onShowToast?.(res.message || 'Payment rejected.', 'danger');
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to reject payment.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleOpenQuickPay = () => {
    setQuickPayForm({
      amount: '399',
      planName: 'Standard',
      method: 'bKash',
      transactionId: `TRX-${Math.random().toString(36).substring(2, 8).toUpperCase()}`,
      senderPhone: shopDetails?.store?.phone || '',
      status: 'approved',
      notes: '',
    });
    setQuickPayOpen(true);
  };

  const handleQuickRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId) return;
    if (!quickPayForm.transactionId.trim() || Number(quickPayForm.amount) <= 0) {
      onShowToast?.('Valid amount and Transaction ID are required.', 'danger');
      return;
    }
    setBillingActionLoading(true);
    try {
      await api.createAdminPayment({
        storeId: selectedShopId,
        amount: Number(quickPayForm.amount),
        method: quickPayForm.method,
        transactionId: quickPayForm.transactionId.trim(),
        planName: quickPayForm.planName,
        status: quickPayForm.status,
        senderPhone: quickPayForm.senderPhone.trim() || undefined,
        notes: quickPayForm.notes.trim() || undefined,
      });
      onShowToast?.(`Payment ৳${quickPayForm.amount} recorded (${quickPayForm.status}).`, 'success');
      setQuickPayOpen(false);
      fetchStores();
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to record payment.', 'danger');
    } finally {
      setBillingActionLoading(false);
    }
  };

  const handleSaveShopFeatures = async () => {
    if (!selectedShopId) return;
    setSavingFeatures(true);
    try {
      const res = await api.updateStoreFeatures(selectedShopId, shopFeatures);
      onShowToast?.(res.message || 'Store features updated & synced live.', 'success');
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to save features.', 'danger');
    } finally {
      setSavingFeatures(false);
    }
  };

  const handleApplyFeaturePreset = (preset: 'all' | 'pos_only' | 'standard') => {
    const updated: Record<string, boolean> = {};
    featureDefinitions.forEach((d) => {
      if (preset === 'all') {
        updated[d.key] = true;
      } else if (preset === 'pos_only') {
        updated[d.key] =
          d.key === 'page_pos' ||
          d.key === 'page_sales' ||
          d.key === 'feat_receipt_print' ||
          d.key === 'feat_barcode_scanner';
      } else {
        updated[d.key] = !(
          d.key === 'feat_discounts' ||
          d.key === 'feat_staff_management' ||
          d.key === 'feat_store_profile_edit'
        );
      }
    });
    setShopFeatures(updated);
  };

  const handleResetCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId || !resetCredModal) return;
    if (!resetNewPassword.trim() && !resetNewPin.trim()) {
      onShowToast?.('Enter a new password or PIN.', 'danger');
      return;
    }
    setResettingCreds(true);
    try {
      const res = await api.adminResetCredentials(selectedShopId, {
        userId: resetCredModal.userId,
        newPassword: resetNewPassword.trim() || undefined,
        newPin: resetNewPin.trim() || undefined,
      });
      onShowToast?.(res.message || 'Credentials updated.', 'success');
      if (res.resetSummary) {
        setResetCredResult({
          ...res.resetSummary,
          whatsappShareUrl: res.whatsappShareUrl || '',
        });
      } else {
        setResetCredModal(null);
      }
      setResetNewPassword('');
      setResetNewPin('');
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to reset credentials.', 'danger');
    } finally {
      setResettingCreds(false);
    }
  };

  const handleAddStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId) return;
    setAddingStaff(true);
    try {
      const res = await api.adminAddStaff(selectedShopId, newStaffForm);
      onShowToast?.(res.message || 'Staff member added.', 'success');
      setAddStaffModalOpen(false);
      setNewStaffForm({ name: '', email: '', phone: '', role: 'Cashier', password: '', pin: '' });
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to add staff.', 'danger');
    } finally {
      setAddingStaff(false);
    }
  };

  const handleToggleStaffStatus = async (staffUser: any) => {
    if (!selectedShopId) return;
    const nextStatus = staffUser.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await api.adminUpdateStaffStatus(selectedShopId, staffUser._id, nextStatus);
      onShowToast?.(res.message || `Staff status updated to ${nextStatus}.`, 'success');
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to update staff status.', 'danger');
    }
  };

  const handleUpdateStaffRole = async (staffUser: any, newRole: string) => {
    if (!selectedShopId) return;
    const defaultPerms =
      newRole === 'Manager'
        ? ['pos.checkout', 'pos.discount', 'products.create', 'products.edit', 'products.stock', 'sales.view', 'sales.refund']
        : ['pos.checkout', 'sales.view'];
    try {
      const res = await api.adminUpdateStaffRoleAndPermissions(selectedShopId, staffUser._id, newRole, defaultPerms);
      onShowToast?.(res.message || `Updated role to ${newRole}.`, 'success');
      await loadShopDetails(selectedShopId);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to update role.', 'danger');
    }
  };

  const handleSendDirectNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId) return;
    if (!noticeForm.title.trim() || !noticeForm.message.trim()) {
      onShowToast?.('Notice title and message are required.', 'danger');
      return;
    }
    setSendingNotice(true);
    try {
      const res = await api.sendAdminNotice({
        targetStoreId: selectedShopId,
        title: noticeForm.title.trim(),
        message: noticeForm.message.trim(),
        priority: noticeForm.priority,
      });
      onShowToast?.(res.message || 'Notice delivered to shop.', 'success');
      setNoticeForm({ title: '', message: '', priority: 'info' });
      const noticesRes = await api.getAdminNotices(selectedShopId).catch(() => null);
      if (noticesRes?.notices) setShopNotices(noticesRes.notices);
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to send notice.', 'danger');
    } finally {
      setSendingNotice(false);
    }
  };

  const planOptions = useMemo(() => {
    if (availablePlans.length > 0) return availablePlans;
    return [
      { _id: 'plan_free', name: 'Free', price: 0, billingPeriod: 'month' },
      { _id: 'plan_standard', name: 'Standard', price: 399, billingPeriod: 'month' },
    ];
  }, [availablePlans]);

  // ALL-IN-ONE SHOP CONTROL WORKSPACE
  if (selectedShopId && shopDetails) {
    const { store, owner, staff = [], payments = [], metrics } = shopDetails;
    const subTabs: { id: ShopDrawerTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
      { id: 'overview', label: 'Overview', icon: Store },
      { id: 'billing', label: 'Plan & Billing', icon: CreditCard },
      { id: 'features', label: 'Features', icon: Sliders },
      { id: 'staff', label: 'Staff & Owner', icon: Users },
      { id: 'notice', label: 'Direct Notice', icon: Megaphone },
    ];

    const pageDefs = featureDefinitions.filter((d) => d.type === 'page');
    const funcDefs = featureDefinitions.filter((d) => d.type === 'feature');

    return (
      <div className="p-4 sm:p-6 space-y-5 max-w-6xl mx-auto">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setSelectedShopId(null);
              onClearSelectedShop?.();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Shops</span>
          </button>

          <button
            type="button"
            onClick={() => loadShopDetails(selectedShopId)}
            disabled={detailsLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200/80 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${detailsLoading ? 'animate-spin text-blue-600' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Shop Control Header */}
        <div className="bg-white border border-slate-200/80 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-base shrink-0">
              {store.name?.slice(0, 2).toUpperCase() || 'SH'}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-lg font-bold text-slate-900">{store.name}</h1>
                <span
                  className={`text-xs font-semibold ${
                    store.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  • {store.status === 'active' ? 'Active' : 'Suspended'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {store.branch || 'Main Branch'} · {store.storeType} · Plan:{' '}
                <span className="font-semibold text-slate-700">{store.subscription?.plan || 'Free'}</span>
              </p>
              {store.status === 'suspended' && store.suspendReason && (
                <p className="text-[11px] text-rose-600 font-medium mt-1">
                  Reason: {store.suspendReason}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(() => {
              const drawerWa = buildShopWhatsappHref({
                ...store,
                ownerName: owner?.name || store.ownerName,
                ownerPhone: owner?.phone || store.phone,
              });
              return drawerWa ? (
                <a
                  href={drawerWa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              ) : null;
            })()}

            <button
              type="button"
              disabled={billingActionLoading}
              onClick={() => handleExtendDays(30)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>+30d Renew</span>
            </button>

            <button
              type="button"
              disabled={Boolean(impersonatingId)}
              onClick={() => handleOpenStorePos(store)}
              title={
                store.status === 'suspended'
                  ? 'Activate this shop before opening Store POS'
                  : 'Open Store POS session as shop owner'
              }
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                store.status === 'suspended'
                  ? 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>{impersonatingId === store._id ? 'Opening...' : 'Open Store POS'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleToggleSuspend(store)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                store.status === 'active'
                  ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                  : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
              }`}
            >
              {store.status === 'active' ? 'Suspend Shop' : 'Activate Shop'}
            </button>

            <button
              type="button"
              onClick={() => handleInitiateDeleteShop(store)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>

        {/* Sub-Tabs Navigation */}
        <div className="bg-white border border-slate-200/80 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = drawerTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setDrawerTab(t.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW */}
        {drawerTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleSaveShopEdit}
              className="lg:col-span-7 bg-white border border-slate-200/80 rounded-xl p-5 space-y-4"
            >
              <div className="pb-3 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-slate-900">Shop Details</h2>
                <p className="text-[11px] text-slate-500">Edit core store metadata</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Shop Name</label>
                  <input
                    type="text"
                    required
                    value={editShopForm.name}
                    onChange={(e) => setEditShopForm({ ...editShopForm, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Branch</label>
                  <input
                    type="text"
                    value={editShopForm.branch}
                    onChange={(e) => setEditShopForm({ ...editShopForm, branch: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={editShopForm.phone}
                    onChange={(e) => setEditShopForm({ ...editShopForm, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Category</label>
                  <select
                    value={editShopForm.storeType}
                    onChange={(e) => setEditShopForm({ ...editShopForm, storeType: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="grocery">Grocery</option>
                    <option value="fashion">Fashion</option>
                    <option value="electronics">Electronics</option>
                    <option value="pharmacy">Pharmacy</option>
                    <option value="restaurant">Restaurant</option>
                    <option value="general">General</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-slate-700 block mb-1">Address</label>
                  <textarea
                    rows={2}
                    value={editShopForm.address}
                    onChange={(e) => setEditShopForm({ ...editShopForm, address: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500 resize-none"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={savingShopEdit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingShopEdit ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>

            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3">
                  Store Activity
                </h2>
                <div className="grid grid-cols-3 divide-x divide-slate-100 text-center">
                  <div className="px-2">
                    <p className="text-[11px] text-slate-500">Sales</p>
                    <p className="text-base font-bold text-slate-900 font-mono tabular-nums mt-1">
                      ৳{(metrics?.totalSales30Days || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="px-2">
                    <p className="text-[11px] text-slate-500">Orders</p>
                    <p className="text-base font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {metrics?.totalOrders || 0}
                    </p>
                  </div>
                  <div className="px-2">
                    <p className="text-[11px] text-slate-500">Products</p>
                    <p className="text-base font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {metrics?.totalProducts || 0}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3 text-xs">
                <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-3">
                  POS Configuration
                </h2>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Tax / VAT</span>
                  <span className="font-mono font-semibold text-slate-900">{store.taxRate || 0}%</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Receipt Printer</span>
                  <span className="font-mono font-semibold text-slate-900">{store.printerSize || '80mm'}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-500">Currency</span>
                  <span className="font-mono font-semibold text-slate-900">{store.currency || '৳'}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PLAN & BILLING (SUBSCRIPTION CONTROL) */}
        {drawerTab === 'billing' && (() => {
          const sub = store.subscription || {};
          const currentPlan = sub.plan || 'Free';
          const isStandardPlan = currentPlan.toLowerCase() === 'standard';
          const effectiveSubStatus = sub.subscriptionStatus || sub.status || 'active';
          const expiryMs = sub.expiryDate ? new Date(sub.expiryDate).getTime() : 0;
          const daysRemaining = expiryMs > Date.now() ? Math.ceil((expiryMs - Date.now()) / 86400000) : 0;

          const prodUsed = metrics?.totalProducts ?? 0;
          const prodLimit = sub.productLimit ?? (isStandardPlan ? 500 : 120);
          const custUsed = metrics?.totalCustomers ?? 0;
          const custLimit = sub.customerLimit ?? (isStandardPlan ? 300 : 30);
          const salesUsed = metrics?.monthlySalesCount ?? 0;
          const salesLimit = sub.monthlySalesLimit ?? (isStandardPlan ? -1 : 360);
          const staffUsed = metrics?.staffCount ?? (staff.length + 1);
          const staffLimit = sub.staffLimit ?? (isStandardPlan ? 15 : 10);

          const quotaRows = [
            { label: 'Products', used: prodUsed, limit: prodLimit },
            { label: 'Customers', used: custUsed, limit: custLimit },
            { label: 'Monthly Sales', used: salesUsed, limit: salesLimit },
            { label: 'Staff Accounts', used: staffUsed, limit: staffLimit },
          ];

          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Subscription Control */}
              <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-xl p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Subscription Control</h2>
                    <p className="text-[11px] text-slate-500">
                      Manage plan tier, expiry, billing status, and usage limits
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-semibold font-mono uppercase ${
                        effectiveSubStatus === 'active'
                          ? 'text-emerald-700'
                          : effectiveSubStatus === 'pending'
                          ? 'text-amber-600'
                          : 'text-rose-600'
                      }`}
                    >
                      {effectiveSubStatus}
                    </span>
                    {isStandardPlan ? (
                      <button
                        type="button"
                        disabled={billingActionLoading}
                        onClick={handleExpireNow}
                        className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Downgrade to Free
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={billingActionLoading}
                        onClick={() => handleExtendDays(30)}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Activate Standard (30d)
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200/70 rounded-lg p-3.5">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Current Plan</span>
                    <span className="font-bold text-slate-900 text-sm">{currentPlan}</span>
                    <span className="block text-[10px] font-mono text-slate-500 mt-0.5">
                      ৳{sub.amount ?? (isStandardPlan ? 399 : 0)} / {sub.billingCycle || 'monthly'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Expires On</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {sub.expiryDate ? new Date(sub.expiryDate).toLocaleDateString('en-GB') : 'N/A'}
                    </span>
                    <span className="block text-[10px] font-mono text-slate-500 mt-0.5">
                      {isStandardPlan ? (daysRemaining > 0 ? `${daysRemaining}d remaining` : 'Expired') : 'No expiry'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Payment Status</span>
                    <span className="font-semibold capitalize text-slate-900">
                      {sub.paymentStatus || (isStandardPlan ? 'approved' : 'free')}
                    </span>
                    {sub.transactionReference && (
                      <span className="block text-[10px] font-mono text-slate-500 truncate mt-0.5">
                        {sub.transactionReference}
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">History Retention</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {sub.retentionDays ?? (isStandardPlan ? 150 : 60)} days
                    </span>
                    {sub.customLimits && (
                      <span className="block text-[10px] font-semibold text-blue-600 mt-0.5">Custom limits</span>
                    )}
                  </div>
                </div>

                {/* Live Usage vs Limits */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {quotaRows.map((row) => {
                    const unlimited = row.limit === -1;
                    const pct = unlimited || row.limit <= 0 ? 0 : Math.min(100, Math.round((row.used / row.limit) * 100));
                    const isNear = !unlimited && pct >= 85;
                    return (
                      <div key={row.label} className="border border-slate-200/80 rounded-lg p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500 font-medium">{row.label}</span>
                          <span className={`font-mono font-semibold tabular-nums ${isNear ? 'text-rose-600' : 'text-slate-900'}`}>
                            {row.used}/{unlimited ? '∞' : row.limit}
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              unlimited ? 'bg-emerald-500 w-1/4' : isNear ? 'bg-rose-500' : 'bg-blue-600'
                            }`}
                            style={unlimited ? undefined : { width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Assign Plan + Duration */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700">Assign Plan & Validity</label>
                    <select
                      value={planDurationDays}
                      onChange={(e) => setPlanDurationDays(e.target.value as '30' | '90' | '180' | '365')}
                      className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-medium text-slate-700 focus:outline-none"
                    >
                      <option value="30">1 Month (30 days)</option>
                      <option value="90">3 Months (90 days)</option>
                      <option value="180">6 Months (180 days)</option>
                      <option value="365">1 Year (365 days)</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {planOptions.map((pl) => {
                      const isCurrent = currentPlan.toLowerCase() === pl.name.toLowerCase();
                      return (
                        <button
                          key={pl._id || pl.name}
                          type="button"
                          disabled={billingActionLoading}
                          onClick={() => handleChangePlan(pl.name)}
                          className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                            isCurrent
                              ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {pl.name} (৳{pl.price}){isCurrent ? ' · Apply Duration' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Extend Days & Exact Expiry Date */}
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <label className="text-xs font-semibold text-slate-700 block">Extend Validity or Set Exact Expiry Date</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[7, 15, 30, 90, 365].map((d) => (
                      <button
                        key={d}
                        type="button"
                        disabled={billingActionLoading}
                        onClick={() => handleExtendDays(d)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 font-mono cursor-pointer disabled:opacity-50"
                      >
                        +{d}d
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5 ml-auto">
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={customExtendDays}
                        onChange={(e) => setCustomExtendDays(e.target.value)}
                        className="w-16 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-center"
                      />
                      <button
                        type="button"
                        disabled={billingActionLoading}
                        onClick={() => handleExtendDays(Number(customExtendDays) || 30)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>Extend</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-500">Exact Expiry Date:</span>
                    <input
                      type="date"
                      value={exactExpiryDate}
                      onChange={(e) => setExactExpiryDate(e.target.value)}
                      className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      disabled={billingActionLoading || !exactExpiryDate}
                      onClick={handleSaveExactExpiry}
                      className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Set Expiry Date
                    </button>
                  </div>
                </div>

                {/* Subscription Status */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <label className="text-xs font-semibold text-slate-700 block">Subscription Status</label>
                  <div className="flex flex-wrap gap-2">
                    {(['active', 'pending', 'expired', 'cancelled'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={billingActionLoading || effectiveSubStatus === st}
                        onClick={() => handleUpdateSubStatus(st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border cursor-pointer disabled:cursor-default ${
                          effectiveSubStatus === st
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom Quotas & Retention Overrides */}
                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowQuotaOverrides((prev) => !prev)}
                    className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
                  >
                    <span>Custom Quotas & Retention Overrides</span>
                    {showQuotaOverrides ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </button>

                  {showQuotaOverrides && (
                    <form onSubmit={handleSaveQuotaOverrides} className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-3 text-xs">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Product Limit</label>
                          <input
                            type="number"
                            min={-1}
                            value={subQuotaForm.productLimit}
                            onChange={(e) => setSubQuotaForm({ ...subQuotaForm, productLimit: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Customer Limit</label>
                          <input
                            type="number"
                            min={-1}
                            value={subQuotaForm.customerLimit}
                            onChange={(e) => setSubQuotaForm({ ...subQuotaForm, customerLimit: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Monthly Sales (-1 = ∞)</label>
                          <input
                            type="number"
                            min={-1}
                            value={subQuotaForm.monthlySalesLimit}
                            onChange={(e) => setSubQuotaForm({ ...subQuotaForm, monthlySalesLimit: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Staff Limit</label>
                          <input
                            type="number"
                            min={-1}
                            value={subQuotaForm.staffLimit}
                            onChange={(e) => setSubQuotaForm({ ...subQuotaForm, staffLimit: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Retention (Days)</label>
                          <input
                            type="number"
                            min={1}
                            value={subQuotaForm.retentionDays}
                            onChange={(e) => setSubQuotaForm({ ...subQuotaForm, retentionDays: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 block mb-1">Billing Cycle</label>
                          <select
                            value={subQuotaForm.billingCycle}
                            onChange={(e) =>
                              setSubQuotaForm({
                                ...subQuotaForm,
                                billingCycle: e.target.value as 'monthly' | 'yearly',
                              })
                            }
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-medium"
                          >
                            <option value="monthly">Monthly</option>
                            <option value="yearly">Yearly</option>
                          </select>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={billingActionLoading}
                          onClick={handleResetQuotasToPlan}
                          className="px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-100 rounded-lg font-semibold text-slate-600 cursor-pointer disabled:opacity-50"
                        >
                          Reset to Plan Defaults
                        </button>
                        <button
                          type="submit"
                          disabled={billingActionLoading}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Save Quotas</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>

              {/* Right: Payment History + Direct Approval & Record Payment */}
              <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-xl overflow-hidden flex flex-col">
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Payment History</h2>
                    <p className="text-[11px] text-slate-500">Verify or record transactions for this shop</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenQuickPay}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Record</span>
                  </button>
                </div>

                {quickPayOpen && (
                  <form onSubmit={handleQuickRecordPayment} className="p-4 bg-slate-50 border-b border-slate-200/80 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Record Shop Payment</span>
                      <button
                        type="button"
                        onClick={() => setQuickPayOpen(false)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-slate-600 font-medium block mb-0.5">Amount (৳)</label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={quickPayForm.amount}
                          onChange={(e) => setQuickPayForm({ ...quickPayForm, amount: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-600 font-medium block mb-0.5">Method</label>
                        <select
                          value={quickPayForm.method}
                          onChange={(e) => setQuickPayForm({ ...quickPayForm, method: e.target.value as any })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="bKash">bKash</option>
                          <option value="Nagad">Nagad</option>
                          <option value="Rocket">Rocket</option>
                          <option value="Upay">Upay</option>
                          <option value="Bank">Bank</option>
                          <option value="Cash">Cash</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-slate-600 font-medium block mb-0.5">Transaction ID</label>
                        <input
                          type="text"
                          required
                          value={quickPayForm.transactionId}
                          onChange={(e) => setQuickPayForm({ ...quickPayForm, transactionId: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-600 font-medium block mb-0.5">Status</label>
                        <select
                          value={quickPayForm.status}
                          onChange={(e) => setQuickPayForm({ ...quickPayForm, status: e.target.value as 'approved' | 'pending' })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                        >
                          <option value="approved">Approved (Activate)</option>
                          <option value="pending">Pending</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setQuickPayOpen(false)}
                        className="px-2.5 py-1.5 border border-slate-200 bg-white rounded-lg text-slate-600 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={billingActionLoading}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Save Payment
                      </button>
                    </div>
                  </form>
                )}

                {payments.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    No payment records found for this shop.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs overflow-y-auto max-h-[540px]">
                    {payments.map((p: any) => (
                      <div key={p._id} className="px-5 py-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-mono font-semibold text-slate-900">
                              ৳{p.amount} · {p.method}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono truncate">
                              {p.transactionId} · {p.planName || 'Standard'}
                            </p>
                            {p.submittedAt && (
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                {new Date(p.submittedAt).toLocaleDateString('en-GB', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </p>
                            )}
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
                        {p.status === 'pending' && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={billingActionLoading}
                              onClick={() => handleApproveShopPayment(p._id)}
                              className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Approve & Activate
                            </button>
                            <button
                              type="button"
                              disabled={billingActionLoading}
                              onClick={() => handleRejectShopPayment(p._id)}
                              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* TAB 3: PER-STORE FEATURES */}
        {drawerTab === 'features' && (
          <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Per-Store Feature Controls</h2>
                <p className="text-[11px] text-slate-500">
                  Toggle pages and POS features for "{store.name}" (syncs live via Socket.IO)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleApplyFeaturePreset('all')}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Enable All
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyFeaturePreset('pos_only')}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  POS Only
                </button>
                <button
                  type="button"
                  onClick={handleSaveShopFeatures}
                  disabled={savingFeatures}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingFeatures ? 'Saving...' : 'Save Features'}</span>
                </button>
              </div>
            </div>

            {featureDefinitions.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">Loading feature definitions...</p>
            ) : (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                    Owner Navigation Pages
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {pageDefs.map((def) => {
                      const enabled = shopFeatures[def.key] !== false;
                      return (
                        <div
                          key={def.key}
                          className="p-3.5 rounded-lg border border-slate-200/80 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900">{def.title}</p>
                            <p className="text-[11px] text-slate-500 truncate">{def.description}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShopFeatures((prev) => ({ ...prev, [def.key]: !enabled }))}
                            role="switch"
                            aria-checked={enabled}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                              enabled ? 'bg-blue-600' : 'bg-slate-200'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                                enabled ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
                    POS Capabilities & Hardware
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {funcDefs.map((def) => {
                      const enabled = shopFeatures[def.key] !== false;
                      return (
                        <div
                          key={def.key}
                          className="p-3.5 rounded-lg border border-slate-200/80 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900">{def.title}</p>
                            <p className="text-[11px] text-slate-500 truncate">{def.description}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShopFeatures((prev) => ({ ...prev, [def.key]: !enabled }))}
                            role="switch"
                            aria-checked={enabled}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                              enabled ? 'bg-blue-600' : 'bg-slate-200'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                                enabled ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: STAFF & OWNER CREDENTIALS */}
        {drawerTab === 'staff' && (
          <div className="space-y-5">
            {/* Owner Card */}
            <div className="bg-white border border-slate-200/80 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-blue-600" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    {owner?.name || store.ownerName || 'Store Owner'}
                  </h2>
                  <span className="text-[11px] font-semibold text-blue-700">Owner</span>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <span className="font-mono">
                    Login: <strong className="text-slate-900">{owner?.phone || store.phone}</strong>
                  </span>
                  {owner?.email && <span>Email: {owner.email}</span>}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyToClipboard(owner?.phone || store.phone, 'Owner phone')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Phone</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetNewPassword('');
                    setResetNewPin('');
                    setShowResetPassword(false);
                    setResetCredResult(null);
                    setResetCredModal({
                      open: true,
                      userId: owner?._id || store.ownerId,
                      userName: owner?.name || store.ownerName || 'Owner',
                      userRole: 'Owner',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Reset Password / PIN</span>
                </button>
              </div>
            </div>

            {/* Staff Directory */}
            <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Staff Accounts ({staff.length})</h2>
                  <p className="text-[11px] text-slate-500">Add staff, change roles, or reset staff passwords</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAddStaffModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Staff</span>
                </button>
              </div>

              {staff.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No staff accounts created under this shop yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {staff.map((u: any) => (
                    <div
                      key={u._id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{u.name}</span>
                          <span
                            className={`text-[11px] font-semibold ${
                              u.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            • {u.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                          {u.phone || u.email} · {u.role}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={u.role}
                          onChange={(e) => handleUpdateStaffRole(u, e.target.value)}
                          className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
                        >
                          <option value="Manager">Manager</option>
                          <option value="Cashier">Cashier</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            setResetNewPassword('');
                            setResetNewPin('');
                            setShowResetPassword(false);
                            setResetCredResult(null);
                            setResetCredModal({
                              open: true,
                              userId: u._id,
                              userName: u.name,
                              userRole: u.role,
                            });
                          }}
                          className="px-2.5 py-1 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Reset Key
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleStaffStatus(u)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                            u.status === 'active'
                              ? 'text-rose-600 bg-rose-50 hover:bg-rose-100'
                              : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                          }`}
                        >
                          {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: DIRECT NOTICE */}
        {drawerTab === 'notice' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleSendDirectNotice}
              className="lg:col-span-6 bg-white border border-slate-200/80 rounded-xl p-5 space-y-4 text-xs"
            >
              <div className="pb-3 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-slate-900">Send Direct Notice to {store.name}</h2>
                <p className="text-[11px] text-slate-500">
                  Delivered in real time to the store POS notification bell
                </p>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Priority</label>
                <div className="flex gap-2">
                  {(['info', 'warning', 'urgent'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setNoticeForm({ ...noticeForm, priority: p })}
                      className={`px-3 py-1.5 rounded-lg border capitalize font-semibold cursor-pointer ${
                        noticeForm.priority === p
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={noticeForm.title}
                  onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })}
                  placeholder="e.g. Subscription renewal reminder"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Message</label>
                <textarea
                  rows={4}
                  required
                  value={noticeForm.message}
                  onChange={(e) => setNoticeForm({ ...noticeForm, message: e.target.value })}
                  placeholder="Write message to the shop owner..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sendingNotice}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingNotice ? 'Sending...' : 'Send Notice'}</span>
                </button>
              </div>
            </form>

            <div className="lg:col-span-6 bg-white border border-slate-200/80 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h2 className="text-sm font-semibold text-slate-900">Recent Notices</h2>
                <p className="text-[11px] text-slate-500">Direct & broadcast notices visible to this store</p>
              </div>
              {shopNotices.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No notices sent to this store yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto text-xs">
                  {shopNotices.map((n) => (
                    <div key={n._id} className="px-5 py-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{n.title}</span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {new Date(n.createdAt).toLocaleDateString('en-GB')}
                        </span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">{n.message}</p>
                      <p className="text-[10px] text-slate-400 uppercase font-semibold">
                        {n.priority} · {n.targetStoreId === 'all' ? 'Broadcast' : 'Direct'}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* RESET CREDENTIALS MODAL */}
        {resetCredModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {resetCredResult ? 'Credentials Updated' : 'Reset Credentials'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {resetCredModal.userName} ({resetCredModal.userRole})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResetCredModal(null);
                    setResetCredResult(null);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {resetCredResult ? (
                <div className="space-y-3 text-xs">
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Login ID</span>
                      <span className="font-mono font-semibold text-blue-700">{resetCredResult.loginIdentifier}</span>
                    </div>
                    {resetCredResult.newPassword && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">New Password</span>
                        <span className="font-mono font-semibold text-slate-900">{resetCredResult.newPassword}</span>
                      </div>
                    )}
                    {resetCredResult.newPin && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">New PIN</span>
                        <span className="font-mono font-semibold text-slate-900">{resetCredResult.newPin}</span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    {resetCredResult.whatsappShareUrl && (
                      <a
                        href={resetCredResult.whatsappShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Send via WhatsApp</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const text = [
                          `ShopPOS Credentials Updated`,
                          `User: ${resetCredResult.userName} (${resetCredResult.userRole})`,
                          `Login: ${resetCredResult.loginIdentifier}`,
                          ...(resetCredResult.newPassword ? [`Password: ${resetCredResult.newPassword}`] : []),
                          ...(resetCredResult.newPin ? [`PIN: ${resetCredResult.newPin}`] : []),
                        ].join('\n');
                        copyToClipboard(text, 'Updated credentials');
                      }}
                      className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Updated Credentials</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetCredModal(null);
                        setResetCredResult(null);
                      }}
                      className="w-full py-2 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleResetCredentialsSubmit} className="space-y-3 text-xs">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      New Password (min 6 chars)
                    </label>
                    <div className="relative">
                      <input
                        type={showResetPassword ? 'text' : 'password'}
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="Leave blank to keep unchanged"
                        className="w-full pl-3 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPassword(!showResetPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showResetPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">
                      New POS PIN (4–6 digits)
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={resetNewPin}
                      onChange={(e) => setResetNewPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="Leave blank to keep unchanged"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setResetCredModal(null);
                        setResetCredResult(null);
                      }}
                      className="px-3.5 py-2 border border-slate-200 rounded-lg text-slate-600 font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={resettingCreds}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg font-semibold cursor-pointer"
                    >
                      {resettingCreds ? 'Updating...' : 'Save Reset'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* ADD STAFF MODAL */}
        {addStaffModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900">Add Staff Account</h3>
                <button
                  type="button"
                  onClick={() => setAddStaffModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleAddStaffSubmit} className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={newStaffForm.name}
                    onChange={(e) => setNewStaffForm({ ...newStaffForm, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    value={newStaffForm.email}
                    onChange={(e) => setNewStaffForm({ ...newStaffForm, email: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Phone</label>
                    <input
                      type="tel"
                      value={newStaffForm.phone}
                      onChange={(e) => setNewStaffForm({ ...newStaffForm, phone: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Role</label>
                    <select
                      value={newStaffForm.role}
                      onChange={(e) => setNewStaffForm({ ...newStaffForm, role: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
                    >
                      <option value="Cashier">Cashier</option>
                      <option value="Manager">Manager</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">Password</label>
                    <input
                      type="password"
                      placeholder="Default: 123456"
                      value={newStaffForm.password}
                      onChange={(e) => setNewStaffForm({ ...newStaffForm, password: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-700 block mb-1">PIN</label>
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="Default: 1234"
                      value={newStaffForm.pin}
                      onChange={(e) => setNewStaffForm({ ...newStaffForm, pin: e.target.value.replace(/\D/g, '') })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setAddStaffModalOpen(false)}
                    className="px-3.5 py-2 border border-slate-200 rounded-lg text-slate-600 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={addingStaff}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold cursor-pointer"
                  >
                    {addingStaff ? 'Adding...' : 'Add Staff'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* SUSPEND / DELETE MODALS ALSO AVAILABLE IN DRAWER */}
        {suspendModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Suspend Store?</h2>
                  <p className="text-xs text-slate-500">
                    "{targetShopForSuspend?.name}" will immediately lose POS access.
                  </p>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Reason</label>
                <textarea
                  value={suspendReason}
                  onChange={(e) => setSuspendReason(e.target.value)}
                  rows={2}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSuspendModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmSuspend}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Suspend Shop
                </button>
              </div>
            </div>
          </div>
        )}

        {deleteModalOpen && targetShopForDelete && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-rose-200 shadow-xl max-w-md w-full p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Permanent Store Deletion</h2>
                  <p className="text-xs text-slate-500">
                    All products, sales, staff, and billing records for <strong>{targetShopForDelete.name}</strong> will be removed permanently.
                  </p>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Type shop name to confirm:{' '}
                    <span className="font-mono text-rose-600 select-all">{targetShopForDelete.name}</span>
                  </label>
                  <input
                    type="text"
                    value={deleteConfirmationText}
                    onChange={(e) => setDeleteConfirmationText(e.target.value)}
                    placeholder={targetShopForDelete.name}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-rose-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Admin Password *</label>
                  <input
                    type="password"
                    required
                    value={deleteAdminPassword}
                    onChange={(e) => setDeleteAdminPassword(e.target.value)}
                    placeholder="Enter your admin password"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-rose-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={deleteLoading}
                  onClick={() => {
                    setDeleteModalOpen(false);
                    setTargetShopForDelete(null);
                  }}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    deleteLoading ||
                    deleteConfirmationText.trim() !== targetShopForDelete.name ||
                    !deleteAdminPassword.trim()
                  }
                  onClick={confirmDeleteShop}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  {deleteLoading ? 'Deleting...' : 'Delete Permanently'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // SHOPS DIRECTORY VIEW
  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Shops</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Select any shop to manage plan, features, staff, credentials, or direct notices
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setNewShop(initialShopForm);
            setShowAdvancedOptions(false);
            setAddModalOpen(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors w-full sm:w-auto cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create Shop</span>
        </button>
      </div>

      {/* Subscription Health Tabs + Filters */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-medium overflow-x-auto">
          {[
            { id: 'all', label: `All (${storesSummary.total})` },
            {
              id: 'needs_renewal',
              label: `Needs Renewal (${storesSummary.expiringSoon + storesSummary.expired})`,
              warn: storesSummary.expiringSoon + storesSummary.expired > 0,
            },
            { id: 'expiring_soon', label: `Expiring ≤7d (${storesSummary.expiringSoon})` },
            { id: 'expired', label: `Expired (${storesSummary.expired})` },
            { id: 'paid_active', label: `Paid Active (${storesSummary.paidActive})` },
            { id: 'free', label: `Free (${storesSummary.free})` },
          ].map((tab) => {
            const active = healthFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setHealthFilter(tab.id);
                  onHealthFilterChange?.(tab.id);
                }}
                className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                    : tab.warn
                      ? 'text-rose-700 hover:text-rose-900'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Filter by shop name, owner, or phone..."
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                onStatusFilterChange?.(e.target.value);
              }}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none"
            >
              <option value="all">All Categories</option>
              <option value="grocery">Grocery</option>
              <option value="fashion">Fashion</option>
              <option value="electronics">Electronics</option>
              <option value="pharmacy">Pharmacy</option>
              <option value="restaurant">Restaurant</option>
              <option value="general">General</option>
            </select>
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none"
            >
              <option value="all">All Plans</option>
              <option value="free">Free</option>
              <option value="standard">Standard</option>
            </select>
            <button
              type="button"
              onClick={fetchStores}
              disabled={loading}
              className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-slate-800 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Stores Table */}
      {loading ? (
        <div className="bg-white border border-slate-200/80 rounded-xl divide-y divide-slate-100">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="px-4 py-3.5 flex items-center justify-between gap-4 animate-pulse">
              <div className="space-y-1.5">
                <div className="h-3.5 w-36 bg-slate-100 rounded" />
                <div className="h-3 w-48 bg-slate-100 rounded" />
              </div>
              <div className="h-7 w-44 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : stores.length === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-xl p-10 text-center space-y-3">
          <Store className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="text-sm font-semibold text-slate-800">No Shops Found</h2>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {combinedSearch || statusFilter !== 'all' || typeFilter !== 'all' || healthFilter !== 'all' || planFilter !== 'all'
              ? 'No stores match your current search and filters.'
              : 'Create your first shop with owner login credentials.'}
          </p>
          {(combinedSearch || statusFilter !== 'all' || typeFilter !== 'all' || healthFilter !== 'all' || planFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setLocalSearch('');
                setStatusFilter('all');
                setTypeFilter('all');
                setPlanFilter('all');
                setHealthFilter('all');
                onHealthFilterChange?.('all');
                onStatusFilterChange?.('all');
              }}
              className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
          <div className="md:hidden divide-y divide-slate-100">
            {stores.map((s) => {
              const waHref = buildShopWhatsappHref(s);
              const isRowBusy = rowExtendingId === s._id;
              const usage = s.usageSummary;
              return (
                <div key={s._id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-900 text-sm truncate">{s.name}</h3>
                      <p className="text-[11px] text-slate-500">
                        {s.branch || 'Main Branch'} · {s.ownerName || 'Owner'} ·{' '}
                        <span className="font-mono">{s.phone}</span>
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        s.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {s.status === 'active' ? 'Active' : 'Suspended'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <div>
                      <span className="font-semibold text-slate-800">{s.subscription?.plan || 'Free'}</span>
                      {s.subscriptionHealth === 'expired' && (
                        <span className="ml-1.5 text-rose-600 font-semibold">· Expired</span>
                      )}
                      {s.subscriptionHealth === 'expiring_soon' && (
                        <span className="ml-1.5 text-amber-600 font-semibold">
                          · {Math.max(1, s.daysRemaining || 1)}d left
                        </span>
                      )}
                      {s.subscriptionHealth === 'healthy' && typeof s.daysRemaining === 'number' && (
                        <span className="ml-1.5 text-slate-500">· {s.daysRemaining}d left</span>
                      )}
                    </div>
                    {usage && (
                      <span className="text-slate-500">
                        P {usage.productsCount}/{usage.productLimit === -1 ? '∞' : usage.productLimit} · S{' '}
                        {usage.monthlySalesCount}/{usage.monthlySalesLimit === -1 ? '∞' : usage.monthlySalesLimit}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedShopId(s._id)}
                      className="flex-1 py-1.5 px-2.5 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer"
                    >
                      Manage
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(rowExtendingId)}
                      onClick={() => handleQuickExtendRow(s)}
                      className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {isRowBusy ? '...' : '+30d'}
                    </button>
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg inline-flex items-center gap-1"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>WA</span>
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(impersonatingId)}
                      onClick={() => handleOpenStorePos(s)}
                      title={s.status === 'suspended' ? 'Activate shop before opening POS' : 'Open Store POS'}
                      className={`px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg cursor-pointer disabled:opacity-50 ${
                        s.status === 'suspended' ? 'text-slate-400 bg-slate-50' : 'text-slate-700'
                      }`}
                    >
                      {impersonatingId === s._id ? '...' : 'POS'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleSuspend(s)}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg cursor-pointer ${
                        s.status === 'active'
                          ? 'text-rose-600 bg-rose-50 hover:bg-rose-100'
                          : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                      }`}
                    >
                      {s.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 font-medium text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Shop & Branch</th>
                  <th className="py-2.5 px-3">Owner & Phone</th>
                  <th className="py-2.5 px-3">Plan & Validity</th>
                  <th className="py-2.5 px-3">Usage / Quota</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stores.map((s) => {
                  const waHref = buildShopWhatsappHref(s);
                  const isRowBusy = rowExtendingId === s._id;
                  const usage = s.usageSummary;
                  const prodNear =
                    usage && usage.productLimit > 0 && usage.productsCount / usage.productLimit >= 0.85;
                  const salesNear =
                    usage && usage.monthlySalesLimit > 0 && usage.monthlySalesCount / usage.monthlySalesLimit >= 0.85;

                  return (
                    <tr
                      key={s._id}
                      onClick={() => setSelectedShopId(s._id)}
                      className="h-11 hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{s.name}</div>
                        <div className="text-[11px] text-slate-500 capitalize">
                          {s.branch || 'Main Branch'} · {s.storeType || 'grocery'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-slate-800">{s.ownerName || 'Owner'}</div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500">{s.phone}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800">{s.subscription?.plan || 'Free'}</div>
                        <div
                          className={`text-[11px] font-mono tabular-nums ${
                            s.subscriptionHealth === 'expired'
                              ? 'text-rose-600 font-semibold'
                              : s.subscriptionHealth === 'expiring_soon'
                                ? 'text-amber-600 font-semibold'
                                : 'text-slate-500'
                          }`}
                        >
                          {s.subscriptionHealth === 'expired'
                            ? typeof s.daysRemaining === 'number' && s.daysRemaining < 0
                              ? `Expired ${Math.abs(s.daysRemaining)}d ago`
                              : 'Expired'
                            : s.subscriptionHealth === 'expiring_soon'
                              ? `${Math.max(1, s.daysRemaining || 1)}d remaining`
                              : s.subscriptionHealth === 'healthy' && typeof s.daysRemaining === 'number'
                                ? `${s.daysRemaining}d remaining`
                                : 'No expiry'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-[11px]">
                        {usage ? (
                          <div className="space-y-0.5">
                            <div className={prodNear ? 'text-rose-600 font-semibold' : 'text-slate-700'}>
                              Prod: {usage.productsCount}/{usage.productLimit === -1 ? '∞' : usage.productLimit}
                            </div>
                            <div className={salesNear ? 'text-rose-600 font-semibold' : 'text-slate-500'}>
                              Sales: {usage.monthlySalesCount}/{usage.monthlySalesLimit === -1 ? '∞' : usage.monthlySalesLimit}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-semibold ${
                            s.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {s.status === 'active' ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(rowExtendingId)}
                            onClick={() => handleQuickExtendRow(s)}
                            title="Quick extend or activate Standard +30 days"
                            className="px-2 py-1 text-[11px] font-semibold font-mono text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            {isRowBusy ? '...' : '+30d'}
                          </button>
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Send WhatsApp message or renewal reminder"
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 rounded-lg whitespace-nowrap"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WA</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setDrawerTab('overview');
                              setSelectedShopId(s._id);
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            Manage
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(impersonatingId)}
                            onClick={() => handleOpenStorePos(s)}
                            title={s.status === 'suspended' ? 'Activate shop before opening POS' : 'Open Store POS'}
                            className={`px-2 py-1 text-xs font-medium border border-slate-200 rounded-lg cursor-pointer disabled:opacity-50 ${
                              s.status === 'suspended'
                                ? 'text-slate-400 bg-slate-50'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {impersonatingId === s._id ? '...' : 'POS'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSuspend(s)}
                            className={`px-2 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                              s.status === 'active'
                                ? 'text-rose-600 hover:bg-rose-50'
                                : 'text-emerald-700 hover:bg-emerald-50'
                            }`}
                          >
                            {s.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE SHOP MODAL */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full my-auto overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Create New Shop</h2>
                <p className="text-[11px] text-slate-500">Provision store workspace and owner credentials</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddModalOpen(false);
                  setShowAdvancedOptions(false);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateShop} className="p-5 space-y-3.5 text-xs max-h-[82vh] overflow-y-auto">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Shop Name *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Dhaka Super Shop"
                  value={newShop.name}
                  onChange={(e) => setNewShop({ ...newShop, name: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Owner Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Md. Rahim"
                    value={newShop.ownerName}
                    onChange={(e) => setNewShop({ ...newShop, ownerName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Login Phone *</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      required
                      placeholder="01XXXXXXXXX"
                      value={newShop.phone}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewShop({ ...newShop, phone: val, ownerPhone: val });
                      }}
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 focus:bg-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Category</label>
                <select
                  value={newShop.storeType}
                  onChange={(e) => handleStoreTypeChange(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
                >
                  <option value="grocery">Grocery</option>
                  <option value="fashion">Fashion</option>
                  <option value="pharmacy">Pharmacy</option>
                  <option value="restaurant">Restaurant</option>
                  <option value="electronics">Electronics</option>
                  <option value="general">General Retail</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Initial Plan</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { id: 'Free', name: 'Free Plan', price: '৳0/mo' },
                    { id: 'Standard', name: 'Standard (Popular)', price: '৳399/mo' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setNewShop({ ...newShop, plan: p.id })}
                      className={`p-2.5 rounded-lg border text-left cursor-pointer ${
                        newShop.plan === p.id
                          ? 'border-blue-600 bg-blue-50/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="text-[11px] font-mono text-blue-700 mt-0.5">{p.price}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedOptions(!showAdvancedOptions)}
                  className="flex items-center justify-between w-full py-1.5 text-slate-500 hover:text-slate-800 text-xs font-medium cursor-pointer"
                >
                  <span>Password, PIN & Branch Options</span>
                  {showAdvancedOptions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {showAdvancedOptions && (
                  <div className="mt-1.5 p-3 bg-slate-50 rounded-lg border border-slate-200/80 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="font-semibold text-slate-700 text-[11px] block mb-1">Password</label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            value={newShop.ownerPassword}
                            onChange={(e) => setNewShop({ ...newShop, ownerPassword: e.target.value })}
                            className="w-full pl-2.5 pr-7 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="font-semibold text-slate-700 text-[11px] block mb-1">POS PIN</label>
                        <input
                          type="text"
                          maxLength={6}
                          value={newShop.pin}
                          onChange={(e) => setNewShop({ ...newShop, pin: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-xs"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="font-semibold text-slate-700 text-[11px] block mb-1">Branch</label>
                        <input
                          type="text"
                          value={newShop.branch}
                          onChange={(e) => setNewShop({ ...newShop, branch: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                        />
                      </div>
                      <div>
                        <label className="font-semibold text-slate-700 text-[11px] block mb-1">Address</label>
                        <input
                          type="text"
                          value={newShop.address}
                          onChange={(e) => setNewShop({ ...newShop, address: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={newShop.seedProducts}
                  onChange={(e) => setNewShop({ ...newShop, seedProducts: e.target.checked })}
                  className="rounded text-blue-600 h-3.5 w-3.5"
                />
                <span className="text-slate-600 text-[11px]">Seed sample catalog products</span>
              </label>

              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-3.5 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addLoading}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{addLoading ? 'Creating...' : 'Create Shop'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POST-CREATION CREDENTIALS MODAL */}
      {credentialsModalOpen && createdCredentials && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <div className="text-center space-y-1">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <h2 className="text-base font-bold text-slate-900">Shop Created</h2>
              <p className="text-xs text-slate-500">Share these login details with the shop owner:</p>
            </div>

            <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Shop</span>
                <span className="font-semibold text-slate-900">{createdCredentials.shopName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Login Phone</span>
                <span className="font-mono font-bold text-blue-700">{createdCredentials.loginPhone}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Password</span>
                <span className="font-mono font-semibold text-slate-900">{createdCredentials.loginPassword}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">PIN</span>
                <span className="font-mono font-semibold text-slate-900">{createdCredentials.pin}</span>
              </div>
            </div>

            <div className="space-y-2">
              {createdWhatsappUrl && (
                <a
                  href={createdWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Send via WhatsApp</span>
                </a>
              )}
              <button
                type="button"
                onClick={copyFullCredentials}
                className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Full Credentials</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCredentialsModalOpen(false);
                  setCreatedCredentials(null);
                  setCreatedWhatsappUrl('');
                }}
                className="w-full py-2 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIST-LEVEL SUSPEND MODAL */}
      {suspendModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-sm w-full p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Suspend "{targetShopForSuspend?.name}"?</h2>
            <textarea
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              rows={2}
              className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSuspendModalOpen(false)}
                className="px-3.5 py-2 border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={suspendingShop}
                onClick={confirmSuspend}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {suspendingShop ? 'Suspending...' : 'Suspend'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
