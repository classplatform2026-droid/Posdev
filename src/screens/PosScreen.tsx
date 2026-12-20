import React, { useState, useMemo } from 'react';
import {
  Plus,
  Minus,
  Trash2,
  Tag,
  ArrowLeft,
  X,
  Banknote,
  Search,
  ScanBarcode,
  Layers,
  ShoppingBag,
  AlertCircle,
  User,
  Edit2,
  Sparkles,
  Smartphone,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { useScannerBridge, ScanSource } from '../context/ScannerBridgeContext';
import { ProductThumb } from '../components/ProductThumb';
import { ScannedProductConfirmModal } from '../components/ScannedProductConfirmModal';
import { CartItem, Product } from '../types';
import { playSound } from '../utils/sound';

interface PosScreenProps {
  searchQuery?: string;
  onOpenBarcodeModal?: () => void;
}

export const PosScreen: React.FC<PosScreenProps> = ({
  searchQuery = '',
  onOpenBarcodeModal,
}) => {
  const {
    products,
    cart,
    addToCart,
    updateCartQuantity,
    setCartQuantity,
    updateCartItemPrice,
    removeFromCart,
    clearCart,
    discountType,
    discountValue,
    discountAmount,
    setDiscount,
    paymentMethod,
    setPaymentMethod,
    cashReceived,
    setCashReceived,
    cartSubtotal,
    cartTaxAmount,
    cartTotal,
    cartItemCount,
    completeSale,
    storeInfo,
    isMobileCartOpen,
    setIsMobileCartOpen,
    categories: contextCategories,
    isFeatureEnabled,
    customers,
    subscriptionSnapshot,
    setActiveScreen,
  } = usePos();
  const {
    registerTargetHandler,
    isPhoneConnected,
    connectedDeviceLabel,
    setPendingNewProductBarcode,
  } = useScannerBridge();

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [internalSearch, setInternalSearch] = useState('');
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [tempDiscountType, setTempDiscountType] = useState<'flat' | 'percentage'>('flat');
  const [tempDiscountValue, setTempDiscountValue] = useState<string>('0');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [showCustomerInput, setShowCustomerInput] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutUpgradeRequired, setCheckoutUpgradeRequired] = useState(false);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);
  const monthlySalesQuota = subscriptionSnapshot?.usage?.monthlySales;

  // Cart-only Price Override Modal
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);
  const [tempCartPrice, setTempCartPrice] = useState('');
  const [tempCartQty, setTempCartQty] = useState('1');

  // Live Scanned Product Confirmation Popup State
  const [pendingScan, setPendingScan] = useState<{
    barcode: string;
    product: Product | null;
    source: ScanSource;
    deviceLabel: string;
  } | null>(null);

  React.useEffect(() => {
    return registerTargetHandler('pos_checkout', (ev) => {
      const code = ev.barcode.trim().toLowerCase();
      if (!code) return;
      const matched =
        products.find(
          (p) =>
            (p.barcode && p.barcode.toLowerCase() === code) ||
            (p.sku && p.sku.toLowerCase() === code)
        ) || null;
      playSound('beep');
      setPendingScan({
        barcode: ev.barcode,
        product: matched,
        source: ev.source,
        deviceLabel: ev.deviceLabel,
      });
    });
  }, [registerTargetHandler, products]);

  const matchedCustomer = useMemo(() => {
    const p = customerPhone.trim();
    if (!p || !customers) return null;
    return customers.find((c) => c.phone === p || (c.phone && c.phone.endsWith(p) && p.length >= 6)) || null;
  }, [customerPhone, customers]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All', ...(contextCategories || [])]);
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [contextCategories, products]);

  const effectiveSearch = (searchQuery || internalSearch).toLowerCase().trim();

  const filteredProducts = useMemo(() => {
    return products.filter((prod) => {
      const matchCat =
        selectedCategory === 'All' || prod.category === selectedCategory;
      const matchQuery =
        !effectiveSearch ||
        prod.name.toLowerCase().includes(effectiveSearch) ||
        prod.sku.toLowerCase().includes(effectiveSearch) ||
        prod.barcode.toLowerCase().includes(effectiveSearch);
      return matchCat && matchQuery;
    });
  }, [products, selectedCategory, effectiveSearch]);

  const handleOpenDiscount = () => {
    setTempDiscountType(discountType);
    setTempDiscountValue(discountValue.toString());
    setDiscountModalOpen(true);
  };

  const handleSaveDiscount = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(tempDiscountValue) || 0;
    setDiscount(tempDiscountType, val);
    setDiscountModalOpen(false);
  };

  const handleOpenCartPriceEdit = (item: CartItem) => {
    const activePrice = typeof item.customPrice === 'number' ? item.customPrice : item.product.price;
    setEditingCartItem(item);
    setTempCartPrice(activePrice.toString());
    setTempCartQty(item.quantity.toString());
  };

  const handleSaveCartPriceEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCartItem) return;
    const parsedPrice = parseFloat(tempCartPrice);
    if (!Number.isNaN(parsedPrice) && parsedPrice >= 0) {
      updateCartItemPrice(editingCartItem.product.id, parsedPrice);
    }
    const parsedQty = parseFloat(tempCartQty);
    if (!Number.isNaN(parsedQty) && parsedQty > 0) {
      const clampedQty = Math.min(editingCartItem.product.stock, parsedQty);
      setCartQuantity(editingCartItem.product.id, clampedQty);
    }
    setEditingCartItem(null);
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0 || isSubmittingSale) return;
    setCheckoutError(null);
    setCheckoutUpgradeRequired(false);

    const isDueSale =
      paymentMethod === 'Due' ||
      (paymentMethod === 'Cash' && !!cashReceived.trim() && parseFloat(cashReceived) < cartTotal);
    if (isDueSale && !customerPhone.trim() && !customerName.trim()) {
      setShowCustomerInput(true);
      setCheckoutError('বাকি বিক্রয়ের জন্য কাস্টমারের ফোন বা নাম লিখুন');
      return;
    }

    setIsSubmittingSale(true);
    try {
      await completeSale({
        name: customerName.trim() || undefined,
        phone: customerPhone.trim() || undefined,
      });
      setCustomerName('');
      setCustomerPhone('');
      setShowCustomerInput(false);
      setCheckoutError(null);
      setCheckoutUpgradeRequired(false);
    } catch (err: any) {
      setCheckoutError(err.message || 'Failed to complete sale.');
      if (err?.code === 'PLAN_LIMIT_REACHED' || err?.upgradeRequired) {
        setCheckoutUpgradeRequired(true);
      }
    } finally {
      setIsSubmittingSale(false);
    }
  };

  const renderCartContent = (isMobileView = false) => (
    <div className="flex flex-col h-full bg-slate-50/40">
      {/* Compact Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200/80 bg-white flex items-center justify-between shrink-0 shadow-2xs">
        <div className="flex items-center gap-2">
          {isMobileView && (
            <button
              onClick={() => setIsMobileCartOpen(false)}
              className="p-1 -ml-1 text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-4.5 h-4.5" />
            </button>
          )}
          <div className="flex items-center gap-1.5">
            <ShoppingBag className="w-4 h-4 text-blue-600" />
            <h2 className="text-xs sm:text-sm font-bold text-slate-900">Cart (কার্ট)</h2>
          </div>
          <span className="text-[11px] bg-blue-50 text-blue-700 font-extrabold px-2 py-0.5 rounded-full border border-blue-100">
            {cartItemCount}
          </span>
          {monthlySalesQuota && monthlySalesQuota.limit !== -1 && (
            <button
              type="button"
              onClick={() => {
                setIsMobileCartOpen(false);
                setActiveScreen('pricing');
              }}
              title="মাসিক বিক্রয় সীমা ও প্ল্যান দেখুন"
              className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full border cursor-pointer ${
                monthlySalesQuota.atLimit
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200 hover:border-blue-300'
              }`}
            >
              {monthlySalesQuota.used}/{monthlySalesQuota.limit}
            </button>
          )}
        </div>

        {cart.length > 0 && (
          <button
            type="button"
            onClick={clearCart}
            className="text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2 py-1 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
            title="Clear all cart items"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Cart Items List - High density, no wasted space */}
      <div className="flex-1 overflow-y-auto p-2 sm:p-2.5 space-y-1.5 min-h-0">
        {cart.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 text-slate-400">
            <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200/80 flex items-center justify-center text-slate-300 mb-2 shadow-2xs">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <p className="text-xs font-bold text-slate-700">Cart is empty</p>
            <p className="text-[11px] text-slate-400 mt-0.5 max-w-[190px]">
              পণ্য সিলেক্ট করে কার্টে যোগ করুন
            </p>
          </div>
        ) : (
          cart.map((item) => {
            const effectivePrice = typeof item.customPrice === 'number' ? item.customPrice : item.product.price;
            const isCustomPrice = typeof item.customPrice === 'number' && item.customPrice !== item.product.price;
            const itemTotal = effectivePrice * item.quantity;
            return (
              <div
                key={item.product.id}
                className="flex items-center justify-between gap-2 p-2 rounded-xl border border-slate-200/70 bg-white hover:border-blue-300 transition-all shadow-2xs group"
              >
                {/* Product Snapshot & Unit Price (Click to override price for this cart only) */}
                <div
                  onClick={() => handleOpenCartPriceEdit(item)}
                  className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer rounded-lg p-0.5 -m-0.5 hover:bg-blue-50/50 transition-colors"
                  title="শুধু এই কার্টের জন্য মূল্য পরিবর্তন করতে ক্লিক করুন"
                >
                  <ProductThumb
                    iconType={item.product.iconType}
                    name={item.product.name}
                    category={item.product.category}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-900 truncate" title={item.product.name}>
                      {item.product.name}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                      <span className={isCustomPrice ? 'text-blue-600 font-bold' : ''}>
                        {storeInfo.currency}{effectivePrice.toLocaleString()}
                      </span>
                      {isCustomPrice && (
                        <span className="text-[10px] text-slate-400 line-through">
                          {storeInfo.currency}{item.product.price.toLocaleString()}
                        </span>
                      )}
                      <span className="text-slate-300">×</span>
                      <span className="font-bold text-slate-700">{item.quantity}</span>
                      {item.product.unit && (
                        <span className="text-[10px] text-slate-400 font-sans">({item.product.unit})</span>
                      )}
                      <Edit2 className="w-2.5 h-2.5 text-slate-300 group-hover:text-blue-500 transition-colors shrink-0" />
                    </div>
                  </div>
                </div>

                {/* Compact Stepper & Total */}
                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200/80">
                    <button
                      type="button"
                      onClick={() => updateCartQuantity(item.product.id, -1)}
                      className="w-5.5 h-5.5 rounded-md bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center shadow-2xs transition-colors cursor-pointer"
                      title={item.quantity === 1 ? 'Remove item' : 'Decrease quantity'}
                    >
                      {item.quantity === 1 ? (
                        <Trash2 className="w-2.5 h-2.5 text-rose-500" />
                      ) : (
                        <Minus className="w-2.5 h-2.5 text-slate-600" />
                      )}
                    </button>
                    <span className="w-6 text-center font-mono text-xs font-bold text-slate-900 select-none">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQuantity(item.product.id, 1)}
                      disabled={item.quantity >= item.product.stock}
                      className="w-5.5 h-5.5 rounded-md bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center shadow-2xs transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                      title="Increase quantity"
                    >
                      <Plus className="w-2.5 h-2.5 text-slate-600" />
                    </button>
                  </div>

                  {/* Total Amount (Click also opens cart-only price editor) */}
                  <div
                    onClick={() => handleOpenCartPriceEdit(item)}
                    className="text-right w-14 shrink-0 cursor-pointer"
                    title="মূল্য পরিবর্তন করতে ক্লিক করুন"
                  >
                    <span className={`text-xs font-mono font-black block truncate ${isCustomPrice ? 'text-blue-600' : 'text-slate-900'}`}>
                      {storeInfo.currency}{itemTotal.toLocaleString()}
                    </span>
                  </div>

                  {/* Quick Remove Icon */}
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.product.id)}
                    className="text-slate-300 hover:text-rose-500 p-0.5 transition-colors cursor-pointer"
                    title="Remove from cart"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Checkout & Billing Section - Organized & Space-Efficient */}
      {cart.length > 0 ? (
        <div className="p-2.5 sm:p-3 border-t border-slate-200/80 bg-white space-y-2 shrink-0 shadow-lg">
          {/* Compact Billing Calculation Card */}
          <div className="p-2 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-1 text-xs">
            <div className="flex justify-between text-slate-600 text-[11px]">
              <span>Subtotal (সাবটোটাল)</span>
              <span className="font-mono font-bold text-slate-800">
                {storeInfo.currency} {cartSubtotal.toLocaleString()}
              </span>
            </div>

            {isFeatureEnabled('feat_discounts') && (
              <div className="flex justify-between items-center text-[11px]">
                <button
                  type="button"
                  onClick={handleOpenDiscount}
                  className="text-blue-600 hover:text-blue-700 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Tag className="w-2.5 h-2.5" />
                  <span>Discount (ছাড়)</span>
                </button>
                <span className="font-mono font-bold text-emerald-600">
                  {discountAmount > 0 ? `- ${storeInfo.currency} ${discountAmount.toLocaleString()}` : '৳ 0'}
                </span>
              </div>
            )}

            {cartTaxAmount > 0 && (
              <div className="flex justify-between text-slate-500 text-[11px]">
                <span>Tax / ভ্যাট ({storeInfo.taxRate}%)</span>
                <span className="font-mono font-bold text-slate-700">
                  + {storeInfo.currency} {cartTaxAmount.toLocaleString()}
                </span>
              </div>
            )}

            <div className="flex justify-between items-baseline pt-1 border-t border-slate-200 text-slate-900">
              <span className="text-xs font-black uppercase tracking-wider">Total (মোট বিল)</span>
              <span className="text-base font-black font-mono text-blue-600">
                {storeInfo.currency} {cartTotal.toLocaleString()}
              </span>
            </div>
          </div>

          {/* Cash Received & Payment Method Dropdown Row */}
          <div className="p-2 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-1.5 shadow-2xs">
            <div className="flex items-center gap-1.5">
              {paymentMethod === 'Cash' ? (
                <div className="relative flex-1 min-w-0">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400 font-bold">
                    {storeInfo.currency}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    placeholder={`গৃহীত ক্যাশ (${cartTotal})`}
                    value={cashReceived}
                    onChange={(e) => {
                      setCashReceived(e.target.value);
                      if (checkoutError) setCheckoutError(null);
                    }}
                    className="w-full pl-6 pr-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              ) : paymentMethod === 'Due' ? (
                <div className="flex-1 min-w-0 px-2.5 py-1.5 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between text-xs">
                  <span className="font-semibold text-rose-800 truncate">বাকি বিক্রয়</span>
                  <span className="font-mono font-black text-rose-700 shrink-0 ml-1">
                    {storeInfo.currency}{cartTotal.toLocaleString()}
                  </span>
                </div>
              ) : (
                <div
                  className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-xs ${
                    paymentMethod === 'bKash'
                      ? 'bg-[#E2136E]/10 border-[#E2136E]/30 text-[#E2136E]'
                      : paymentMethod === 'Nagad'
                      ? 'bg-[#F7941D]/10 border-[#F7941D]/30 text-[#C26D0A]'
                      : 'bg-blue-50 border-blue-200 text-blue-700'
                  }`}
                >
                  <span className="font-bold truncate">{paymentMethod} পেমেন্ট</span>
                  <span className="font-mono font-black shrink-0 ml-1">
                    {storeInfo.currency}{cartTotal.toLocaleString()}
                  </span>
                </div>
              )}

              {isFeatureEnabled('feat_multi_payment') ? (
                <select
                  aria-label="Payment Method"
                  value={paymentMethod}
                  onChange={(e) => {
                    const nextMethod = e.target.value as any;
                    setPaymentMethod(nextMethod);
                    if (nextMethod === 'Due') {
                      setShowCustomerInput(true);
                      setCashReceived('0');
                    } else {
                      setCashReceived('');
                    }
                    if (checkoutError) setCheckoutError(null);
                  }}
                  className={`px-2 py-1.5 rounded-lg border text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer shrink-0 ${
                    paymentMethod === 'Due'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : paymentMethod === 'bKash'
                      ? 'bg-[#E2136E] text-white border-[#E2136E]'
                      : paymentMethod === 'Nagad'
                      ? 'bg-[#F7941D] text-white border-[#F7941D]'
                      : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <option value="Cash" className="bg-white text-slate-900">Cash</option>
                  <option value="bKash" className="bg-white text-slate-900">bKash</option>
                  <option value="Nagad" className="bg-white text-slate-900">Nagad</option>
                  <option value="Due" className="bg-white text-slate-900">Due (বাকি)</option>
                </select>
              ) : (
                <span className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-50 text-[11px] text-emerald-800 font-bold border border-emerald-200/60 shrink-0">
                  <Banknote className="w-3 h-3 text-emerald-600" />
                  <span>Cash</span>
                </span>
              )}
            </div>

            {/* Live Change / Due Indicator for Cash */}
            {paymentMethod === 'Cash' && (() => {
              const rec = cashReceived ? parseFloat(cashReceived) : 0;
              if (!rec) return null;
              const change = rec - cartTotal;
              return (
                <div className="flex items-center justify-between text-[11px] pt-0.5">
                  <span className="text-slate-500 font-medium">হিসাব:</span>
                  {change >= 0 ? (
                    <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                      ফেরত: <strong className="font-mono">{storeInfo.currency}{change.toLocaleString()}</strong>
                    </span>
                  ) : (
                    <span className="font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                      বাকি: <strong className="font-mono">{storeInfo.currency}{Math.abs(change).toLocaleString()}</strong>
                    </span>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Customer Input (Right before Complete Sale button) */}
          <div className="pt-0.5">
            {!showCustomerInput ? (
              <div className="flex items-center justify-between text-xs px-0.5">
                <button
                  type="button"
                  onClick={() => setShowCustomerInput(true)}
                  className="text-[11px] font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                >
                  <User className="w-3 h-3 text-blue-500" />
                  <span>
                    {customerPhone || customerName ? (
                      <span className="text-slate-800 font-semibold">
                        {customerName || 'Customer'}: <span className="font-mono">{customerPhone}</span>
                      </span>
                    ) : (
                      '+ Add Customer (কাস্টমার নাম/ফোন)'
                    )}
                  </span>
                </button>
                {(customerPhone || customerName) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerName('');
                      setCustomerPhone('');
                    }}
                    className="text-[10px] text-slate-400 hover:text-rose-500 font-semibold cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            ) : (
              <div className="p-2 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5 animate-in fade-in">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                    <User className="w-2.5 h-2.5 text-blue-600" />
                    <span>Customer Details</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCustomerInput(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="relative">
                    <input
                      type="text"
                      list="customer-phone-list"
                      placeholder="Phone নম্বর"
                      value={customerPhone}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomerPhone(val);
                        const match = customers?.find((c) => c.phone === val.trim());
                        if (match && !customerName) {
                          setCustomerName(match.name);
                        }
                      }}
                      className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-mono"
                    />
                    <datalist id="customer-phone-list">
                      {(customers || []).map((c) => (
                        <option key={c.id} value={c.phone}>
                          {c.name} {c.totalDue > 0 ? `(বাকি: ৳${c.totalDue})` : ''}
                        </option>
                      ))}
                    </datalist>
                  </div>
                  <input
                    type="text"
                    placeholder="Customer Name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs"
                  />
                </div>
                {matchedCustomer && (
                  <div className="flex items-center justify-between text-[11px] pt-0.5 text-slate-500">
                    <span className="font-medium truncate">{matchedCustomer.name}</span>
                    <span className={`font-mono font-bold ${matchedCustomer.totalDue > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      {matchedCustomer.totalDue > 0 ? `বর্তমান বাকি: ${storeInfo.currency} ${matchedCustomer.totalDue.toLocaleString()}` : 'কোনো বকেয়া নেই'}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Checkout Error */}
          {checkoutError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 space-y-1.5 animate-in fade-in">
              <div className="flex items-start justify-between gap-1.5">
                <span className="font-medium">{checkoutError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setCheckoutError(null);
                    setCheckoutUpgradeRequired(false);
                  }}
                  className="text-rose-400 hover:text-rose-600 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              {checkoutUpgradeRequired && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileCartOpen(false);
                    setActiveScreen('pricing');
                  }}
                  className="w-full py-1.5 px-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Upgrade to Standard (Unlimited Sales)</span>
                </button>
              )}
            </div>
          )}

          {/* Complete Sale Action Button */}
          <button
            type="button"
            onClick={handleCompleteSale}
            disabled={isSubmittingSale}
            className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all active:scale-[0.99]"
          >
            <span>{isSubmittingSale ? 'Processing...' : 'Complete Sale (বিক্রি সম্পন্ন)'}</span>
            <span className="font-mono text-xs text-blue-100 font-extrabold">
              • {storeInfo.currency} {cartTotal.toLocaleString()}
            </span>
          </button>
        </div>
      ) : (
        <div className="p-3 border-t border-slate-100 bg-white flex items-center justify-between text-slate-400 text-xs shrink-0">
          <span className="font-semibold">কার্ট খালি</span>
          <span className="font-mono font-bold text-slate-500">{storeInfo.currency} 0</span>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col md:flex-row flex-1 min-h-0 h-full overflow-hidden">
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50/70 overflow-hidden">
        {/* Top Search & Barcode Scanner Bar (Mobile Only - Desktop uses TopHeader) */}
        <div className="p-3 bg-white border-b border-slate-200/80 flex items-center gap-2 md:hidden">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={internalSearch}
              onChange={(e) => setInternalSearch(e.target.value)}
              placeholder="পণ্য খুঁজুন (নাম, SKU বা বারকোড)..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50 text-xs sm:text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all placeholder:text-slate-400"
            />
            {internalSearch && (
              <button
                type="button"
                onClick={() => setInternalSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 text-xs font-bold"
              >
                ✕
              </button>
            )}
          </div>

          {onOpenBarcodeModal && isFeatureEnabled('feat_barcode_scanner') && (
            <button
              type="button"
              onClick={onOpenBarcodeModal}
              className="flex items-center gap-1.5 px-2.5 py-2 bg-slate-100 hover:bg-blue-50 active:scale-95 text-slate-700 hover:text-blue-600 rounded-xl text-xs font-semibold border border-slate-200/80 hover:border-blue-200 transition-all cursor-pointer shrink-0"
              aria-label="বারকোড স্ক্যানার"
              title="বারকোড ও QR স্ক্যানার"
            >
              <ScanBarcode className="w-4 h-4" />
              <span className="hidden sm:inline">Scan</span>
            </button>
          )}
        </div>

        <div className="px-3 sm:px-4 py-2 bg-white border-b border-slate-200/70 flex items-center justify-between gap-3 shrink-0">
          <div className="overflow-x-auto flex items-center gap-1.5 min-w-0">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {onOpenBarcodeModal && isFeatureEnabled('feat_barcode_scanner') && (
            <button
              type="button"
              onClick={onOpenBarcodeModal}
              title={
                isPhoneConnected
                  ? `মোবাইল স্ক্যানার সংযুক্ত (${connectedDeviceLabel || 'Mobile'})`
                  : 'মোবাইল ফোন বা USB স্ক্যানার কানেক্ট করুন'
              }
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isPhoneConnected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-blue-700 hover:border-blue-200'
              }`}
            >
              {isPhoneConnected ? (
                <>
                  <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                  <span>ফোন স্ক্যানার যুক্ত</span>
                </>
              ) : (
                <>
                  <ScanBarcode className="w-3.5 h-3.5" />
                  <span>ফোন / USB স্ক্যানার</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 pb-24 md:pb-4">
          {filteredProducts.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-slate-400">
              <Layers className="w-8 h-8 mb-2 opacity-50" />
              <p className="text-sm font-semibold text-slate-600">No products found</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 min-[480px]:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2 sm:gap-2.5">
              {filteredProducts.map((product) => {
                const inCartItem = cart.find((item) => item.product.id === product.id);
                const isOutOfStock = product.stock <= 0;
                const isLowStock = product.stock > 0 && product.stock <= 5;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={isOutOfStock}
                    onClick={() => !isOutOfStock && addToCart(product)}
                    title={`${product.name} — ${storeInfo.currency} ${product.price.toLocaleString()}`}
                    className={`group text-left bg-white rounded-xl p-2.5 border transition-colors duration-150 flex flex-col justify-between relative ${
                      isOutOfStock
                        ? 'opacity-55 cursor-not-allowed border-slate-200/70 bg-slate-50/70'
                        : inCartItem
                        ? 'border-blue-500 bg-blue-50/30 cursor-pointer'
                        : 'border-slate-200/80 hover:border-blue-400 hover:bg-slate-50/40 cursor-pointer'
                    }`}
                  >
                    {/* Top Row: Compact Thumbnail + Stock / Cart Qty */}
                    <div className="flex items-start justify-between gap-2 w-full">
                      <ProductThumb
                        iconType={product.iconType}
                        name={product.name}
                        category={product.category}
                        size="sm"
                      />
                      <div className="flex flex-col items-end gap-0.5 min-w-0">
                        {inCartItem && (
                          <span className="bg-blue-600 text-white font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded leading-none">
                            {inCartItem.quantity}×
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-mono tabular-nums leading-tight ${
                            isOutOfStock
                              ? 'text-rose-600 font-semibold'
                              : isLowStock
                              ? 'text-amber-600 font-semibold'
                              : 'text-slate-400'
                          }`}
                        >
                          {isOutOfStock ? 'Out' : `${product.stock} left`}
                        </span>
                      </div>
                    </div>

                    {/* Bottom Info: Clean Name + Price & Subtle Add Affordance */}
                    <div className="mt-2 w-full">
                      <h3 className="text-xs font-semibold text-slate-900 truncate leading-snug">
                        {product.name}
                      </h3>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span className="text-xs font-mono tabular-nums font-bold text-slate-900 truncate">
                          {storeInfo.currency}{product.price.toLocaleString()}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`w-5.5 h-5.5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                            isOutOfStock
                              ? 'bg-slate-100 text-slate-300'
                              : inCartItem
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-500 group-hover:bg-blue-600 group-hover:text-white'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Desktop Cart Sidebar - Always visible on desktop (md and up) */}
      <div className="hidden md:flex w-76 lg:w-88 xl:w-96 bg-white border-l border-slate-200/80 flex-col h-full shrink-0 shadow-xs">
        {renderCartContent(false)}
      </div>

      {/* Mobile Floating Cart Summary Button */}
      {cartItemCount > 0 && !isMobileCartOpen && (
        <div className="md:hidden fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 animate-in fade-in slide-in-from-bottom-2">
          <button
            type="button"
            onClick={() => setIsMobileCartOpen(true)}
            className="w-full bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white rounded-2xl p-3.5 shadow-xl flex items-center justify-between font-bold cursor-pointer transition-all"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-xl bg-white/20 flex items-center justify-center">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <span className="text-xs">{cartItemCount} {cartItemCount === 1 ? 'item' : 'items'} in cart</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs">{storeInfo.currency} {cartTotal.toLocaleString()}</span>
              <span className="text-xs">Checkout →</span>
            </div>
          </button>
        </div>
      )}

      {/* Mobile Cart Drawer */}
      {isMobileCartOpen && (
        <div className="fixed inset-0 z-50 md:hidden bg-slate-900/60 flex flex-col justify-end">
          <div className="bg-white rounded-t-3xl max-h-[85vh] h-full flex flex-col overflow-hidden">
            {renderCartContent(true)}
          </div>
        </div>
      )}

      {discountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl p-5 shadow-2xl border border-slate-200 w-full max-w-sm">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <Tag className="w-4 h-4 text-blue-600" />
                <span>Add Discount (ছাড় নির্ধারণ)</span>
              </h3>
              <button
                type="button"
                onClick={() => setDiscountModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDiscount} className="mt-4 space-y-3.5">
              <div className="flex gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setTempDiscountType('flat')}
                  className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    tempDiscountType === 'flat'
                      ? 'bg-white text-blue-600 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Flat ({storeInfo.currency})
                </button>
                <button
                  type="button"
                  onClick={() => setTempDiscountType('percentage')}
                  className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    tempDiscountType === 'percentage'
                      ? 'bg-white text-blue-600 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Percentage (%)
                </button>
              </div>

              <div className="relative">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={tempDiscountValue}
                  onChange={(e) => setTempDiscountValue(e.target.value)}
                  placeholder={tempDiscountType === 'percentage' ? 'e.g. 10' : 'e.g. 50'}
                  className="w-full pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 font-bold text-xs text-slate-400">
                  {tempDiscountType === 'percentage' ? '%' : storeInfo.currency}
                </span>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setDiscount('flat', 0);
                    setDiscountModalOpen(false);
                  }}
                  className="px-3 py-2 text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors cursor-pointer"
                >
                  Remove
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors cursor-pointer"
                >
                  Apply Discount
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CART-ONLY ITEM PRICE OVERRIDE MODAL */}
      {editingCartItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden animate-in zoom-in-95">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 text-sm">
                    কার্টের বিক্রয় মূল্য পরিবর্তন
                  </h3>
                  <p className="text-xs text-slate-400 truncate">
                    {editingCartItem.product.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingCartItem(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCartPriceEdit} className="p-5 space-y-3.5">
              <div className="p-2.5 bg-blue-50/80 border border-blue-200/80 rounded-xl text-[11px] text-blue-900">
                এই পরিবর্তনটি শুধু বর্তমান কার্টের জন্য প্রযোজ্য হবে। মূল পণ্যের দাম অপরিবর্তিত থাকবে।
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    বিক্রয় মূল্য ({storeInfo.currency}) *
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono">
                    মূল দাম: {storeInfo.currency}{editingCartItem.product.price.toLocaleString()}
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-blue-600">
                    {storeInfo.currency}
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    value={tempCartPrice}
                    onChange={(e) => setTempCartPrice(e.target.value)}
                    className="w-full pl-8 pr-3 py-2.5 bg-slate-50 border border-blue-300 rounded-xl text-sm font-mono font-bold text-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    পরিমাণ ({editingCartItem.product.unit || 'Pcs'}) *
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono">
                    স্টক: {editingCartItem.product.stock}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const cur = parseFloat(tempCartQty) || editingCartItem.quantity;
                      const next = Math.max(1, cur - 1);
                      setTempCartQty(next.toString());
                    }}
                    disabled={(parseFloat(tempCartQty) || 0) <= 1}
                    aria-label="পরিমাণ কমান"
                    className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    max={editingCartItem.product.stock}
                    required
                    onFocus={(e) => e.target.select()}
                    value={tempCartQty}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setTempCartQty('');
                        return;
                      }
                      const num = parseFloat(raw);
                      if (!Number.isNaN(num) && num > editingCartItem.product.stock) {
                        setTempCartQty(editingCartItem.product.stock.toString());
                        return;
                      }
                      setTempCartQty(raw);
                    }}
                    className="flex-1 min-w-0 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-center text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const cur = parseFloat(tempCartQty) || 0;
                      const next = Math.min(editingCartItem.product.stock, cur + 1);
                      setTempCartQty(next.toString());
                    }}
                    disabled={(parseFloat(tempCartQty) || 0) >= editingCartItem.product.stock}
                    aria-label="পরিমাণ বাড়ান"
                    className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs">
                <span className="text-slate-600 font-semibold">
                  মোট ({Math.max(0, Math.min(editingCartItem.product.stock, parseFloat(tempCartQty) || 0))}{' '}
                  {editingCartItem.product.unit || 'Pcs'})
                </span>
                <span className="font-mono font-black text-slate-900 text-sm">
                  {storeInfo.currency}{' '}
                  {(
                    Math.max(0, parseFloat(tempCartPrice) || 0) *
                    Math.max(0, Math.min(editingCartItem.product.stock, parseFloat(tempCartQty) || 0))
                  ).toLocaleString()}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                {typeof editingCartItem.customPrice === 'number' &&
                editingCartItem.customPrice !== editingCartItem.product.price ? (
                  <button
                    type="button"
                    onClick={() => {
                      updateCartItemPrice(editingCartItem.product.id, undefined);
                      setEditingCartItem(null);
                    }}
                    className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    আসল দাম
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCartItem(null)}
                    className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors cursor-pointer"
                  >
                    আপডেট করুন
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LIVE SCANNED PRODUCT CONFIRMATION MODAL (MOBILE BRIDGE & USB WEDGE) */}
      {pendingScan && (
        <ScannedProductConfirmModal
          barcode={pendingScan.barcode}
          product={pendingScan.product}
          source={pendingScan.source}
          deviceLabel={pendingScan.deviceLabel}
          currency={storeInfo.currency}
          onConfirmAdd={(product, quantity) => {
            addToCart(product, quantity);
            playSound('beep');
            setPendingScan(null);
          }}
          onCreateNewProduct={(code) => {
            setPendingScan(null);
            setPendingNewProductBarcode(code);
            setActiveScreen('products');
          }}
          onClose={() => setPendingScan(null)}
        />
      )}
    </div>
  );
};
