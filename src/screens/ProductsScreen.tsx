import React, { useState, useMemo } from 'react';
import {
  Plus,
  Minus,
  Search,
  Edit2,
  Trash2,
  AlertTriangle,
  Package,
  X,
  Check,
  RefreshCw,
  FolderPlus,
  ChevronDown,
  ChevronUp,
  Barcode,
  QrCode,
  ShieldAlert,
  TrendingUp,
  Hash,
  AlertCircle,
  Printer,
  Lock,
  Crown,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { ProductThumb } from '../components/ProductThumb';
import { Product } from '../types';
import { PRODUCT_ICON_OPTIONS, ProductIconOption } from '../data/productIcons';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';

const COMMON_UNITS = ['Pcs', 'Kg', 'Gram', 'Ltr', 'Packet', 'Box', 'Dozen', 'Pair'];

// 12 most frequent quick-pick icons
const POPULAR_ICON_IDS = [
  'rice',
  'oil',
  'tea',
  'beverage',
  'biscuit',
  'fastfood',
  'fruit',
  'fish',
  'shirt',
  'phone',
  'medicine',
  'box',
];

export const ProductsScreen: React.FC = () => {
  const {
    products,
    addProduct,
    updateProduct,
    deleteProduct,
    adjustStock,
    storeInfo,
    subscriptionSnapshot,
    canUseFeature,
    setActiveScreen,
    categories: contextCategories,
    addCategory,
    deleteCategory,
    isFeatureEnabled,
  } = usePos();

  const barcodePrintingAllowed = canUseFeature('barcode_printing');

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [filterStockStatus, setFilterStockStatus] = useState<'all' | 'low' | 'instock'>('all');
  const [addEditModalOpen, setAddEditModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Adjust Stock States with +Stock section
  const [adjustStockModalProduct, setAdjustStockModalProduct] = useState<Product | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'reduce' | 'exact'>('add');
  const [stockAddAmount, setStockAddAmount] = useState<string>('10');
  const [stockReduceAmount, setStockReduceAmount] = useState<string>('1');
  const [stockExactAmount, setStockExactAmount] = useState<string>('0');
  const [adjustReason, setAdjustReason] = useState<string>('');

  // Double Check Deletion states for Products
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [productDeleteDoubleChecked, setProductDeleteDoubleChecked] = useState(false);

  // Double Check Deletion states for Categories
  const [categoryToDelete, setCategoryToDelete] = useState<string | null>(null);
  const [categoryDeleteDoubleChecked, setCategoryDeleteDoubleChecked] = useState(false);

  // Categories Modal
  const [addCategoryModalOpen, setAddCategoryModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Simple Form state
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('Grocery');
  const [formPrice, setFormPrice] = useState('150');
  const [formStock, setFormStock] = useState('20');
  const [formIconType, setFormIconType] = useState('box');
  const [formColor, setFormColor] = useState('#64748B');

  // Optional more fields
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [formCostPrice, setFormCostPrice] = useState('100');
  const [formUnit, setFormUnit] = useState('Pcs');
  const [formBarcode, setFormBarcode] = useState('');
  const [scannerModalOpen, setScannerModalOpen] = useState(false);
  const [formThreshold, setFormThreshold] = useState('5');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [barcodePrintProduct, setBarcodePrintProduct] = useState<Product | null>(null);
  const [barcodePrintCount, setBarcodePrintCount] = useState<number>(4);
  const [upgradePromptModal, setUpgradePromptModal] = useState<{
    title: string;
    message: string;
  } | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const allCategories = useMemo(() => {
    const set = new Set<string>(['All', ...contextCategories]);
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [contextCategories, products]);

  const productCategoryOptions = useMemo(() => {
    return allCategories.filter((c) => c !== 'All');
  }, [allCategories]);

  const productUsage = subscriptionSnapshot?.usage?.products;
  const productLimit = productUsage?.limit ?? (storeInfo.subscription?.productLimit !== undefined ? storeInfo.subscription.productLimit : 120);
  const activeProductCount = productUsage?.used ?? products.length;
  const remainingProducts = productLimit === -1 ? -1 : Math.max(0, productLimit - activeProductCount);
  const isLimitReached = productLimit !== -1 && activeProductCount >= productLimit;

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchCat = selectedCategory === 'All' || p.category === selectedCategory;
      const matchQuery =
        !search ||
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.sku.toLowerCase().includes(search.toLowerCase()) ||
        p.barcode.toLowerCase().includes(search.toLowerCase());
      const isLow = p.stock <= p.lowStockThreshold;
      let matchStock = true;
      if (filterStockStatus === 'low') matchStock = isLow;
      if (filterStockStatus === 'instock') matchStock = p.stock > 0;
      return matchCat && matchQuery && matchStock;
    });
  }, [products, selectedCategory, search, filterStockStatus]);

  // Quick Buying Price / Selling Price Update Modal
  const [quickPriceProduct, setQuickPriceProduct] = useState<Product | null>(null);
  const [quickCostPrice, setQuickCostPrice] = useState<string>('');
  const [quickSellingPrice, setQuickSellingPrice] = useState<string>('');
  const [isSavingQuickPrice, setIsSavingQuickPrice] = useState(false);

  const openQuickPriceModal = (product: Product) => {
    setQuickPriceProduct(product);
    setQuickCostPrice((product.costPrice || 0).toString());
    setQuickSellingPrice((product.price || 0).toString());
  };

  const handleSaveQuickPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPriceProduct) return;
    setIsSavingQuickPrice(true);
    try {
      const cost = parseFloat(quickCostPrice) || 0;
      const price = parseFloat(quickSellingPrice) || 0;
      await updateProduct(quickPriceProduct.id, {
        costPrice: cost,
        price: price,
      });
      showToast(`"${quickPriceProduct.name}" এর ক্রয় ও বিক্রয় মূল্য আপডেট হয়েছে!`);
      setQuickPriceProduct(null);
    } catch (err: any) {
      showToast(err.message || 'ক্রয় মূল্য আপডেট করা সম্ভব হয়নি।');
    } finally {
      setIsSavingQuickPrice(false);
    }
  };

  const inventoryStats = useMemo(() => {
    let totalBuyingValue = 0;
    let totalRetailValue = 0;
    let lowStockCount = 0;
    let missingCostCount = 0;

    products.forEach((p) => {
      const stock = Math.max(0, p.stock || 0);
      const cost = typeof p.costPrice === 'number' && p.costPrice >= 0 ? p.costPrice : 0;
      if (!p.costPrice || p.costPrice <= 0) {
        missingCostCount += 1;
      }
      totalBuyingValue += cost * stock;
      totalRetailValue += (p.price || 0) * stock;
      if (stock <= (p.lowStockThreshold || 5)) {
        lowStockCount += 1;
      }
    });

    const potentialProfit = Math.max(0, totalRetailValue - totalBuyingValue);
    const overallMargin = totalRetailValue > 0 ? ((potentialProfit / totalRetailValue) * 100).toFixed(1) : '0';

    return {
      totalBuyingValue,
      totalRetailValue,
      potentialProfit,
      overallMargin,
      lowStockCount,
      missingCostCount,
    };
  }, [products]);

  const popularIcons = useMemo(() => {
    return PRODUCT_ICON_OPTIONS.filter((item) => POPULAR_ICON_IDS.includes(item.id));
  }, []);

  const openAddModal = () => {
    if (isLimitReached) {
      setUpgradePromptModal({
        title: 'Product Catalog Limit Reached',
        message: `You are using ${activeProductCount} of ${productLimit} allowed active products on your ${subscriptionSnapshot?.planName || 'Free'} plan. Upgrade to Standard (৳399/month) to manage up to 500 products.`,
      });
      return;
    }
    setEditingProduct(null);
    setFormName('');
    setFormCategory(productCategoryOptions[0] || 'Grocery');
    setFormPrice('100');
    setFormStock('20');
    setFormCostPrice('70');
    setFormUnit('Pcs');
    setFormBarcode(`890103${Math.floor(100000 + Math.random() * 900000)}`);
    setFormThreshold('5');
    setFormIconType('box');
    setFormColor('#64748B');
    setShowMoreOptions(false);
    setAddEditModalOpen(true);
  };

  const handleOpenBarcodePrint = (product: Product) => {
    if (!barcodePrintingAllowed) {
      setUpgradePromptModal({
        title: 'Barcode Printing Requires Standard Plan',
        message: 'Printable product barcode labels are included in the Standard plan (৳399/month) along with 500 products, unlimited sales, and Profit Analytics.',
      });
      return;
    }
    setBarcodePrintCount(4);
    setBarcodePrintProduct(product);
  };

  const printBarcodeLabels = () => {
    const styleId = 'barcode-label-print-rules';
    let styleTag = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = styleId;
      document.head.appendChild(styleTag);
    }
    styleTag.textContent = `
      @media print {
        body * { visibility: hidden !important; }
        #printable-barcode-sheet, #printable-barcode-sheet * { visibility: visible !important; }
        #printable-barcode-sheet {
          position: fixed !important;
          left: 0 !important;
          top: 0 !important;
          width: 100% !important;
          background: white !important;
          padding: 8mm !important;
          z-index: 9999999 !important;
        }
      }
    `;
    window.print();
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setFormName(product.name);
    setFormCategory(product.category);
    setFormPrice((product.price || 0).toString());
    setFormStock((product.stock || 0).toString());
    setFormCostPrice((product.costPrice || 0).toString());
    setFormUnit(product.unit || 'Pcs');
    setFormBarcode(product.barcode || '');
    setFormThreshold((product.lowStockThreshold || 5).toString());
    setFormIconType(product.iconType || 'box');
    setFormColor(product.color || '#64748B');
    setShowMoreOptions(false);
    setAddEditModalOpen(true);
  };

  const handleSelectQuickIcon = (opt: ProductIconOption) => {
    setFormIconType(opt.id);
    setFormColor(opt.defaultColor);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      showToast('Please enter product name.');
      return;
    }

    const payload = {
      name: formName.trim(),
      category: formCategory,
      sku: editingProduct ? editingProduct.sku : `PRD-${Math.floor(1000 + Math.random() * 9000)}`,
      barcode: formBarcode.trim() || Date.now().toString().slice(-8),
      costPrice: parseFloat(formCostPrice) || 0,
      price: parseFloat(formPrice) || 0,
      stock: parseInt(formStock, 10) || 0,
      lowStockThreshold: parseInt(formThreshold, 10) || 5,
      unit: formUnit.trim() || 'Pcs',
      iconType: formIconType || 'box',
      color: formColor || '#64748B',
      storeType: (storeInfo.storeType as any) || 'grocery',
    };

    try {
      if (editingProduct) {
        await updateProduct(editingProduct.id, payload);
        showToast(`Product "${payload.name}" updated!`);
      } else {
        if (isLimitReached) {
          setAddEditModalOpen(false);
          setUpgradePromptModal({
            title: 'Product Catalog Limit Reached',
            message: `You have reached the maximum ${productLimit} active products on your current plan.`,
          });
          return;
        }
        await addProduct(payload);
        showToast(`Product "${payload.name}" added!`);
      }
      setAddEditModalOpen(false);
    } catch (err: any) {
      if (err?.code === 'PLAN_LIMIT_REACHED') {
        setAddEditModalOpen(false);
        setUpgradePromptModal({
          title: 'Product Catalog Limit Reached',
          message: err.message || `Maximum ${productLimit} active products allowed on your current plan.`,
        });
      } else {
        showToast(err.message || 'Failed to save product.');
      }
    }
  };

  // Open Adjust Stock with desired mode
  const openAdjustStockModal = (product: Product, mode: 'add' | 'reduce' | 'exact' = 'add') => {
    setAdjustStockModalProduct(product);
    setAdjustMode(mode);
    setStockAddAmount('5');
    setStockReduceAmount('1');
    setStockExactAmount(product.stock.toString());
    setAdjustReason('');
  };

  const handleSaveAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustStockModalProduct) return;

    let targetStock = adjustStockModalProduct.stock;
    if (adjustMode === 'add') {
      const addNum = parseInt(stockAddAmount, 10);
      const validAdd = isNaN(addNum) ? 0 : Math.max(0, addNum);
      targetStock = adjustStockModalProduct.stock + validAdd;
    } else if (adjustMode === 'reduce') {
      const redNum = parseInt(stockReduceAmount, 10);
      const validRed = isNaN(redNum) ? 0 : Math.max(0, redNum);
      targetStock = Math.max(0, adjustStockModalProduct.stock - validRed);
    } else {
      const exactNum = parseInt(stockExactAmount, 10);
      targetStock = isNaN(exactNum) ? 0 : Math.max(0, exactNum);
    }

    try {
      await adjustStock(adjustStockModalProduct.id, targetStock);
      showToast(`Stock updated: ${targetStock} ${adjustStockModalProduct.unit || 'Pcs'}`);
      setAdjustStockModalProduct(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to adjust stock.');
    }
  };

  // Double Check Confirmation for Product Deletion
  const handleInitiateDeleteProduct = (product: Product) => {
    setProductToDelete(product);
    setProductDeleteDoubleChecked(false);
  };

  const handleConfirmDeleteProduct = async () => {
    if (!productToDelete || !productDeleteDoubleChecked) return;
    const target = productToDelete;
    setProductToDelete(null);
    setProductDeleteDoubleChecked(false);
    try {
      await deleteProduct(target.id);
      showToast(`Product "${target.name}" permanently deleted.`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete product.');
    }
  };

  // Double Check Confirmation for Category Deletion
  const handleInitiateDeleteCategory = (cat: string) => {
    setCategoryToDelete(cat);
    setCategoryDeleteDoubleChecked(false);
  };

  const handleConfirmDeleteCategory = async () => {
    if (!categoryToDelete || !categoryDeleteDoubleChecked) return;
    const target = categoryToDelete;
    setCategoryToDelete(null);
    setCategoryDeleteDoubleChecked(false);
    try {
      await deleteCategory(target);
      if (selectedCategory === target) {
        setSelectedCategory('All');
      }
      showToast(`Category "${target}" deleted.`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete category.');
    }
  };

  const handleCreateCategory = async (nameToAdd: string) => {
    const trimmed = nameToAdd.trim();
    if (!trimmed) return;
    await addCategory(trimmed);
    setSelectedCategory(trimmed);
    setNewCategoryName('');
    showToast(`Category "${trimmed}" added.`);
  };

  // Computed helper for stock adjustment calculations
  const calculatedStockResult = useMemo(() => {
    if (!adjustStockModalProduct) return 0;
    const current = adjustStockModalProduct.stock;
    if (adjustMode === 'add') {
      const add = parseInt(stockAddAmount, 10);
      return current + (isNaN(add) ? 0 : Math.max(0, add));
    }
    if (adjustMode === 'reduce') {
      const red = parseInt(stockReduceAmount, 10);
      return Math.max(0, current - (isNaN(red) ? 0 : red));
    }
    const exact = parseInt(stockExactAmount, 10);
    return isNaN(exact) ? 0 : Math.max(0, exact);
  }, [adjustStockModalProduct, adjustMode, stockAddAmount, stockReduceAmount, stockExactAmount]);

  const linkedProductsForCategoryToDelete = useMemo(() => {
    if (!categoryToDelete) return 0;
    return products.filter((p) => p.category === categoryToDelete).length;
  }, [products, categoryToDelete]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-top-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Minimal 1-Row Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            পণ্য ও ইনভেন্টরি
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
            <span className="font-mono tabular-nums font-medium text-slate-700">
              {activeProductCount} / {productLimit === -1 ? 'আনলিমিটেড' : productLimit}
            </span>
            <span>পণ্য</span>
            {productLimit !== -1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {remainingProducts}টি বাকি
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{productCategoryOptions.length} ক্যাটাগরি</span>
            {isLimitReached && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setActiveScreen('pricing')}
                  className="font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  সীমা পূর্ণ · আপগ্রেড করুন →
                </button>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setAddCategoryModalOpen(true)}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold border border-slate-200/80 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5 text-blue-600" />
            <span>ক্যাটাগরি</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>নতুন পণ্য</span>
          </button>
        </div>
      </div>

      {/* Single Clean 3-Column Bento Summary Strip */}
      <div className="bg-white rounded-2xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
        <div className="p-4 sm:px-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs font-medium text-slate-500 block">মোট পণ্য</span>
            <span className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5 block">
              {products.length}
            </span>
          </div>
          {inventoryStats.lowStockCount > 0 ? (
            <button
              type="button"
              onClick={() => setFilterStockStatus(filterStockStatus === 'low' ? 'all' : 'low')}
              className="text-xs font-semibold text-amber-700 hover:underline cursor-pointer whitespace-nowrap"
            >
              {inventoryStats.lowStockCount}টি লো স্টক →
            </button>
          ) : (
            <span className="text-xs font-medium text-emerald-600 whitespace-nowrap">
              স্টক স্বাভাবিক
            </span>
          )}
        </div>

        <div className="p-4 sm:px-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs font-medium text-slate-500 block">মোট স্টক মূল্য (ক্রয়)</span>
            <span className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5 block">
              {storeInfo.currency} {inventoryStats.totalBuyingValue.toLocaleString()}
            </span>
          </div>
          <span className="text-[11px] text-slate-400 font-mono tabular-nums text-right">
            বিক্রয় {storeInfo.currency} {inventoryStats.totalRetailValue.toLocaleString()}
          </span>
        </div>

        <div className="p-4 sm:px-5 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs font-medium text-slate-500 block">সম্ভাব্য মুনাফা</span>
            <span className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-0.5 block">
              +{storeInfo.currency} {inventoryStats.potentialProfit.toLocaleString()}
            </span>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-slate-600">
            {inventoryStats.overallMargin}% মার্জিন
          </span>
        </div>
      </div>

      {/* Unified Single-Row Search & Filter Bar */}
      <div className="bg-white rounded-2xl p-3 border border-slate-200/80 flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="পণ্যের নাম, SKU বা বারকোড দিয়ে খুঁজুন..."
            className="w-full pl-9 pr-8 py-2 bg-slate-50 text-xs sm:text-sm rounded-xl border border-slate-200/80 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 transition-colors"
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

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="ক্যাটাগরি ফিল্টার"
            className="px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/15 focus:border-blue-500 cursor-pointer"
          >
            {allCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'All' ? 'সব ক্যাটাগরি' : cat}
              </option>
            ))}
          </select>

          <div
            role="tablist"
            aria-label="স্টক ফিল্টার"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterStockStatus === 'all'}
              onClick={() => setFilterStockStatus('all')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                filterStockStatus === 'all'
                  ? 'bg-white text-blue-600 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              সব ({products.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterStockStatus === 'low'}
              onClick={() => setFilterStockStatus('low')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                filterStockStatus === 'low'
                  ? 'bg-white text-amber-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              লো স্টক ({inventoryStats.lowStockCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterStockStatus === 'instock'}
              onClick={() => setFilterStockStatus('instock')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                filterStockStatus === 'instock'
                  ? 'bg-white text-emerald-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              স্টকে আছে
            </button>
          </div>
        </div>
      </div>

      {/* Clean Product Table / List */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
              <Package className="w-5 h-5" />
            </div>
            <p className="text-xs sm:text-sm font-semibold text-slate-700">কোনো পণ্য পাওয়া যায়নি</p>
            <div className="mt-3 flex items-center justify-center gap-2">
              {(search || selectedCategory !== 'All' || filterStockStatus !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSelectedCategory('All');
                    setFilterStockStatus('all');
                  }}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  ফিল্টার মুছুন
                </button>
              )}
              <button
                type="button"
                onClick={openAddModal}
                className="px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
              >
                + নতুন পণ্য
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Clean Rows (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredProducts.map((p) => {
                const isOutOfStock = p.stock <= 0;
                const isLow = !isOutOfStock && p.stock <= p.lowStockThreshold;
                const cost = typeof p.costPrice === 'number' ? p.costPrice : 0;
                const profit = p.price - cost;

                return (
                  <div key={p.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <ProductThumb
                          iconType={p.iconType}
                          name={p.name}
                          category={p.category}
                          color={p.color}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900 text-sm truncate">{p.name}</p>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 truncate">
                            <span>{p.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{p.unit || 'Pcs'}</span>
                            {p.sku && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{p.sku}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openQuickPriceModal(p)}
                        className="text-right shrink-0 cursor-pointer"
                        title="ক্রয় ও বিক্রয় মূল্য পরিবর্তন করুন"
                      >
                        <span className="font-mono tabular-nums font-bold text-sm text-slate-900 block">
                          {storeInfo.currency} {p.price.toLocaleString()}
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono tabular-nums block">
                          ক্রয় {storeInfo.currency}{cost.toLocaleString()}
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => isFeatureEnabled('feat_stock_adjust') && openAdjustStockModal(p, 'add')}
                          className={`font-mono tabular-nums font-semibold ${
                            isOutOfStock
                              ? 'text-rose-600'
                              : isLow
                              ? 'text-amber-600'
                              : 'text-slate-700'
                          } ${isFeatureEnabled('feat_stock_adjust') ? 'cursor-pointer hover:underline' : ''}`}
                        >
                          {isOutOfStock ? 'স্টক: ০' : `স্টক: ${p.stock}`}
                        </button>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span
                          className={`font-mono tabular-nums font-medium ${
                            profit > 0 ? 'text-emerald-600' : profit < 0 ? 'text-rose-600' : 'text-slate-400'
                          }`}
                        >
                          লাভ {profit > 0 ? '+' : ''}{storeInfo.currency}{profit.toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isFeatureEnabled('feat_stock_adjust') && (
                          <button
                            type="button"
                            onClick={() => openAdjustStockModal(p, 'add')}
                            className="px-2 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          >
                            + স্টক
                          </button>
                        )}
                        <button
                          type="button"
                          title={barcodePrintingAllowed ? 'বারকোড প্রিন্ট' : 'বারকোড প্রিন্ট (Standard Plan)'}
                          onClick={() => handleOpenBarcodePrint(p)}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            barcodePrintingAllowed
                              ? 'text-slate-400 hover:text-blue-600'
                              : 'text-amber-500 hover:text-amber-700'
                          }`}
                        >
                          {barcodePrintingAllowed ? <Printer className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          title="এডিট"
                          onClick={() => openEditModal(p)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="ডিলিট"
                          onClick={() => handleInitiateDeleteProduct(p)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop High-Density Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50/70 text-[11px] font-semibold text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="py-3 px-5">পণ্য</th>
                    <th className="py-3 px-4 text-right">ক্রয় মূল্য</th>
                    <th className="py-3 px-4 text-right">বিক্রয় মূল্য</th>
                    <th className="py-3 px-4 text-right">মুনাফা</th>
                    <th className="py-3 px-4 text-right">স্টক</th>
                    <th className="py-3 px-5 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredProducts.map((p) => {
                    const isOutOfStock = p.stock <= 0;
                    const isLow = !isOutOfStock && p.stock <= p.lowStockThreshold;
                    const cost = typeof p.costPrice === 'number' ? p.costPrice : 0;
                    const profit = p.price - cost;
                    const margin = p.price > 0 ? Math.round((profit / p.price) * 100) : 0;

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-5">
                          <div className="flex items-center gap-3">
                            <ProductThumb
                              iconType={p.iconType}
                              name={p.name}
                              category={p.category}
                              color={p.color}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-900 block truncate">
                                {p.name}
                              </span>
                              <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
                                <span>{p.category}</span>
                                <span aria-hidden="true">·</span>
                                <span>{p.unit || 'Pcs'}</span>
                                {p.barcode && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">{p.barcode}</span>
                                  </>
                                )}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td
                          onClick={() => openQuickPriceModal(p)}
                          className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 text-xs cursor-pointer hover:text-blue-600 transition-colors"
                          title="মূল্য পরিবর্তন করতে ক্লিক করুন"
                        >
                          {storeInfo.currency} {cost.toLocaleString()}
                        </td>

                        <td
                          onClick={() => openQuickPriceModal(p)}
                          className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 cursor-pointer hover:text-blue-600 transition-colors"
                          title="মূল্য পরিবর্তন করতে ক্লিক করুন"
                        >
                          {storeInfo.currency} {p.price.toLocaleString()}
                        </td>

                        <td
                          onClick={() => openQuickPriceModal(p)}
                          className="py-2.5 px-4 text-right font-mono tabular-nums cursor-pointer"
                          title="মুনাফা ও মূল্য পরিবর্তন করতে ক্লিক করুন"
                        >
                          <span
                            className={`font-semibold text-xs ${
                              profit > 0
                                ? 'text-emerald-600'
                                : profit < 0
                                ? 'text-rose-600'
                                : 'text-slate-400'
                            }`}
                          >
                            {profit > 0 ? '+' : ''}
                            {storeInfo.currency}
                            {profit.toLocaleString()}
                          </span>
                          <span className="text-[10px] text-slate-400 ml-1">({margin}%)</span>
                        </td>

                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => isFeatureEnabled('feat_stock_adjust') && openAdjustStockModal(p, 'add')}
                            title={isFeatureEnabled('feat_stock_adjust') ? 'স্টক পরিবর্তন করুন' : undefined}
                            className={`font-mono tabular-nums text-xs font-bold inline-flex items-center gap-1 ${
                              isOutOfStock
                                ? 'text-rose-600'
                                : isLow
                                ? 'text-amber-600'
                                : 'text-slate-800'
                            } ${
                              isFeatureEnabled('feat_stock_adjust')
                                ? 'cursor-pointer hover:text-blue-600 transition-colors'
                                : 'cursor-default'
                            }`}
                          >
                            <span>{isOutOfStock ? '0 (শেষ)' : p.stock}</span>
                          </button>
                        </td>

                        <td className="py-2.5 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {isFeatureEnabled('feat_stock_adjust') && (
                              <button
                                type="button"
                                title="স্টক যোগ/সমন্বয়"
                                onClick={() => openAdjustStockModal(p, 'add')}
                                className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              title={barcodePrintingAllowed ? 'বারকোড প্রিন্ট' : 'বারকোড প্রিন্ট (Standard Plan)'}
                              onClick={() => handleOpenBarcodePrint(p)}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                barcodePrintingAllowed
                                  ? 'text-slate-400 hover:text-blue-600 hover:bg-blue-50'
                                  : 'text-amber-500 hover:text-amber-700 hover:bg-amber-50'
                              }`}
                            >
                              {barcodePrintingAllowed ? <Printer className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              title="এডিট"
                              onClick={() => openEditModal(p)}
                              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="ডিলিট"
                              onClick={() => handleInitiateDeleteProduct(p)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* CATEGORY MANAGER MODAL */}
      {addCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 w-full max-w-md">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <FolderPlus className="w-5 h-5 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-base">Manage Categories</h3>
              </div>
              <button
                type="button"
                onClick={() => setAddCategoryModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="my-4 flex gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreateCategory(newCategoryName);
                  }
                }}
                placeholder="New Category name (e.g. Snacks, Drinks)"
                className="flex-1 px-3 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => handleCreateCategory(newCategoryName)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-2xs"
              >
                Add
              </button>
            </div>
            <div className="space-y-1 max-h-56 overflow-y-auto divide-y divide-slate-100">
              {productCategoryOptions.map((cat) => {
                const count = products.filter((p) => p.category === cat).length;
                return (
                  <div
                    key={cat}
                    className="flex justify-between items-center py-2 px-2.5 rounded-xl hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800">{cat}</span>
                      <span className="text-[10px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-md font-mono">
                        {count} items
                      </span>
                    </div>
                    <button
                      type="button"
                      title={`Delete category ${cat} (Double-Check)`}
                      onClick={() => handleInitiateDeleteCategory(cat)}
                      className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* DOUBLE CHECK CATEGORY DELETION MODAL */}
      {categoryToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 shadow-2xl border border-rose-100 w-full max-w-md space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-200/80 flex items-center justify-center text-rose-600 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  Double Check: Delete Category?
                </h3>
                <p className="text-xs text-slate-400">
                  ক্যাটাগরি ডিলিট করার ডাবল-চেক নিশ্চিতকরণ
                </p>
              </div>
            </div>

            {/* Category Details */}
            <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">Category Name:</span>
                <span className="text-xs font-bold text-slate-900 px-2 py-0.5 bg-white border border-slate-200 rounded-md">
                  {categoryToDelete}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">Associated Products:</span>
                <span className="text-xs font-mono font-bold text-blue-600">
                  {linkedProductsForCategoryToDelete} items
                </span>
              </div>
            </div>

            {linkedProductsForCategoryToDelete > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-800 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-amber-900">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>সতর্কতা (Warning):</span>
                </p>
                <p className="text-[11px] leading-relaxed">
                  এই ক্যাটাগরিতে বর্তমানে {linkedProductsForCategoryToDelete}টি প্রোডাক্ট রয়েছে। ক্যাটাগরি ডিলিট করলে পণ্যগুলো অক্ষত থাকবে তবে এই ক্যাটাগরি তালিকা থেকে অপসারিত হবে।
                </p>
              </div>
            )}

            {/* Double Check Safety Checkbox */}
            <label className="flex items-start gap-3 p-3 bg-rose-50/70 border border-rose-200/90 rounded-2xl cursor-pointer select-none">
              <input
                type="checkbox"
                checked={categoryDeleteDoubleChecked}
                onChange={(e) => setCategoryDeleteDoubleChecked(e.target.checked)}
                className="w-4 h-4 mt-0.5 text-rose-600 rounded border-rose-300 focus:ring-rose-500 cursor-pointer"
              />
              <span className="text-xs font-semibold text-rose-900 leading-snug">
                আমি ডাবল চেক করেছি এবং নিশ্চিত যে আমি "{categoryToDelete}" ক্যাটাগরিটি মুছে ফেলতে চাই।
              </span>
            </label>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCategoryToDelete(null);
                  setCategoryDeleteDoubleChecked(false);
                }}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors"
              >
                না, বাতিল করুন (Cancel)
              </button>
              <button
                type="button"
                disabled={!categoryDeleteDoubleChecked}
                onClick={handleConfirmDeleteCategory}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors shadow-xs flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ক্যাটাগরি ডিলিট করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DOUBLE CHECK PRODUCT DELETION MODAL */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 shadow-2xl border border-rose-100 w-full max-w-md space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-200/80 flex items-center justify-center text-rose-600 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                  Double Check: Delete Product?
                </h3>
                <p className="text-xs text-slate-400">
                  পণ্য ডিলিট করার ডাবল-চেক নিশ্চিতকরণ
                </p>
              </div>
            </div>

            {/* Product Summary Card */}
            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 flex items-center gap-3">
              <ProductThumb
                iconType={productToDelete.iconType}
                name={productToDelete.name}
                category={productToDelete.category}
                color={productToDelete.color}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <h4 className="font-bold text-slate-900 text-sm truncate">{productToDelete.name}</h4>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-500">
                  <span className="bg-white border border-slate-200 px-1.5 py-0.5 rounded-md font-semibold">
                    {productToDelete.category}
                  </span>
                  <span>SKU: {productToDelete.sku}</span>
                </div>
                <div className="flex items-center gap-3 mt-1 text-xs">
                  <span className="text-slate-500">
                    Stock:{' '}
                    <strong className="text-slate-800 font-mono">
                      {productToDelete.stock} {productToDelete.unit || 'Pcs'}
                    </strong>
                  </span>
                  <span className="text-slate-500">
                    Price:{' '}
                    <strong className="text-blue-600 font-mono">
                      {storeInfo.currency} {productToDelete.price}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 space-y-1">
              <p className="font-bold flex items-center gap-1.5 text-amber-900">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>স্থায়ী ডিলিট সতর্কতা:</span>
              </p>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                পণ্যটি মুছে ফেললে তা স্টোর ক্যাটালগ ও পিওএস স্ক্রিন থেকে স্থায়ীভাবে মুছে যাবে। পূর্বের বিক্রয় রশিদ এবং হিসাব সংরক্ষিত থাকবে।
              </p>
            </div>

            {/* Double Check Safety Checkbox */}
            <label className="flex items-start gap-3 p-3 bg-rose-50/70 border border-rose-200/90 rounded-2xl cursor-pointer select-none">
              <input
                type="checkbox"
                checked={productDeleteDoubleChecked}
                onChange={(e) => setProductDeleteDoubleChecked(e.target.checked)}
                className="w-4 h-4 mt-0.5 text-rose-600 rounded border-rose-300 focus:ring-rose-500 cursor-pointer"
              />
              <span className="text-xs font-semibold text-rose-900 leading-snug">
                আমি ডাবল-চেক করেছি এবং নিশ্চিত যে আমি{' '}
                <span className="font-bold underline">"{productToDelete.name}"</span> পণ্যটি স্থায়ীভাবে
                মুছে ফেলতে চাই।
              </span>
            </label>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setProductToDelete(null);
                  setProductDeleteDoubleChecked(false);
                }}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors"
              >
                না, বাতিল করুন (Cancel)
              </button>
              <button
                type="button"
                disabled={!productDeleteDoubleChecked}
                onClick={handleConfirmDeleteProduct}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors shadow-xs flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>পণ্য ডিলিট করুন (Confirm Delete)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SIMPLE & CLEAN ADD / EDIT PRODUCT MODAL */}
      {addEditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  {editingProduct ? 'পণ্য এডিট করুন' : 'নতুন পণ্য যোগ করুন'}
                </h3>
                <p className="text-xs text-slate-400">
                  আইকন, মূল্য ও স্টক নির্ধারণ করে সংরক্ষণ করুন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddEditModalOpen(false)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!editingProduct && isLimitReached && (
              <div className="mx-5 mt-4 p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex items-start gap-2.5 text-xs text-amber-800 animate-in fade-in">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-amber-900">Products & Inventory Limit Reached</p>
                  <p className="mt-0.5 leading-relaxed">
                    স্টোরে সর্বোচ্চ ৫০০টি প্রোডাক্টের লিমিট পূর্ণ হয়েছে ({products.length}/{productLimit})। নতুন পণ্য যোগ করার পূর্বে অপ্রয়োজনীয় পণ্য ডিলিট করুন অথবা এডমিনের সাথে যোগাযোগ করুন।
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="p-5 overflow-y-auto space-y-4">
              {/* ICON PICKER (DEFAULT: BOX) */}
              <div className="p-3 bg-slate-50/80 border border-slate-200/80 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    আইকন নির্বাচন করুন
                  </span>
                  <span className="text-[11px] text-slate-400">
                    ডিফল্ট: বক্স (চাইলে পরিবর্তন করুন)
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  {/* Current Active Preview */}
                  <div className="shrink-0">
                    <ProductThumb
                      iconType={formIconType}
                      name={formName || 'P'}
                      category={formCategory}
                      color={formColor}
                      size="md"
                      className="ring-2 ring-blue-500/30"
                    />
                  </div>

                  {/* 12 Quick Icons Grid */}
                  <div className="flex-1 grid grid-cols-6 gap-1.5">
                    {popularIcons.map((opt) => {
                      const Icon = opt.icon;
                      const isSelected = formIconType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectQuickIcon(opt)}
                          title={opt.name}
                          className={`p-1.5 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-blue-600 text-white shadow-xs scale-105'
                              : `${opt.defaultBg} hover:opacity-80 text-slate-700 border border-slate-200/60`
                          }`}
                        >
                          <Icon
                            className="w-4 h-4"
                            style={{ color: isSelected ? '#FFFFFF' : opt.defaultColor }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* PRODUCT NAME */}
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Product Name (পণ্যের নাম) *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Miniket Rice, Nescafe Coffee, T-Shirt"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              {/* CATEGORY & UNIT */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Category (ক্যাটাগরি) *
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    {productCategoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Unit (পরিমাপ একক)
                  </label>
                  <select
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    {COMMON_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* PRICING & PROFIT BLOCK */}
              <div className="p-3.5 bg-slate-50/70 border border-slate-200/80 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-blue-600" />
                    <span>মূল্য ও প্রফিট হিসাব</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      খরচ ({storeInfo.currency}) *
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-slate-400">
                        {storeInfo.currency}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={formCostPrice}
                        onChange={(e) => setFormCostPrice(e.target.value)}
                        placeholder="70"
                        className="w-full pl-8 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      বিক্রয় মূল্য ({storeInfo.currency}) *
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-blue-600">
                        {storeInfo.currency}
                      </span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        required
                        value={formPrice}
                        onChange={(e) => setFormPrice(e.target.value)}
                        placeholder="100"
                        className="w-full pl-8 pr-3 py-2.5 bg-white border border-blue-300 rounded-xl text-sm font-mono font-bold text-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                    </div>
                  </div>
                </div>

                {/* LIVE DYNAMIC PROFIT PREVIEW */}
                {(() => {
                  const buy = parseFloat(formCostPrice) || 0;
                  const sell = parseFloat(formPrice) || 0;
                  const unitProfit = sell - buy;
                  const margin = sell > 0 ? ((unitProfit / sell) * 100).toFixed(1) : '0';
                  const markup = buy > 0 ? ((unitProfit / buy) * 100).toFixed(1) : '0';

                  if (unitProfit > 0) {
                    return (
                      <div className="p-2.5 bg-emerald-50 border border-emerald-200/80 rounded-xl flex items-center justify-between text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-emerald-900">একক লাভ:</span>
                          <span className="font-mono tabular-nums font-bold text-sm text-emerald-700">
                            +{storeInfo.currency} {unitProfit.toLocaleString()}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-[11px] text-emerald-800">
                          {margin}% মার্জিন · +{markup}% লাভ
                        </span>
                      </div>
                    );
                  } else if (unitProfit < 0) {
                    return (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-800">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>সতর্কতা: বিক্রয় মূল্য খরচের চেয়ে কম!</span>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-rose-700">
                          -{storeInfo.currency} {Math.abs(unitProfit).toLocaleString()}
                        </span>
                      </div>
                    );
                  } else {
                    return (
                      <div className="p-2 bg-white border border-slate-200/80 rounded-xl text-xs text-slate-500 font-medium text-center">
                        খরচ ও বিক্রয় মূল্য সমান (লাভ ৳০)
                      </div>
                    );
                  }
                })()}
              </div>

              {/* STOCK QUANTITY & BARCODE IN A BALANCED GRID */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Stock Quantity (মজুদ সংখ্যা) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formStock}
                    onChange={(e) => setFormStock(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-semibold"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">
                      Barcode (বারকোড)
                    </label>
                    <button
                      type="button"
                      onClick={() => setScannerModalOpen(true)}
                      className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <QrCode className="w-3.5 h-3.5 text-blue-600" />
                      <span>স্ক্যান</span>
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <Barcode className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={formBarcode}
                      onChange={(e) => setFormBarcode(e.target.value)}
                      placeholder="বারকোড বা স্ক্যান করুন..."
                      className="w-full pl-9 pr-9 py-2 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-mono focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setScannerModalOpen(true)}
                      title="ক্যামেরা বারকোড স্ক্যানার"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* COLLAPSIBLE MORE OPTIONS (LOW STOCK ALERT THRESHOLD) */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowMoreOptions(!showMoreOptions)}
                  className="text-xs font-bold text-slate-500 hover:text-blue-600 flex items-center gap-1 transition-colors"
                >
                  {showMoreOptions ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>Fewer details</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>More options (Low Stock Alert Threshold)</span>
                    </>
                  )}
                </button>

                {showMoreOptions && (
                  <div className="mt-3 p-3 bg-slate-50/60 border border-slate-200/80 rounded-2xl space-y-2 animate-in fade-in duration-150">
                    <label className="text-[11px] font-bold text-slate-600 block mb-1">
                      Low Stock Alert Threshold (কম স্টকের সতর্কবার্তা সীমা)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={formThreshold}
                      onChange={(e) => setFormThreshold(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              {/* ACTION BUTTONS */}
              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAddEditModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!editingProduct && isLimitReached}
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingProduct ? 'Save Changes' : 'Save Product (সংরক্ষণ করুন)'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MINIMAL & CLEAN ADJUST STOCK MODAL */}
      {adjustStockModalProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-2xl border border-slate-200 w-full max-w-sm space-y-3.5">
            {/* Minimal Header */}
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <RefreshCw className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Adjust Stock
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {adjustStockModalProduct.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdjustStockModalProduct(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Current Stock Banner */}
            <div className="px-3 py-2 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Current Stock</span>
              <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded-md border border-slate-200">
                {adjustStockModalProduct.stock} {adjustStockModalProduct.unit || 'Pcs'}
              </span>
            </div>

            {/* Clean Segmented Tab Switcher */}
            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-0.5 rounded-xl">
              <button
                type="button"
                onClick={() => setAdjustMode('add')}
                className={`py-1.5 px-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer ${
                  adjustMode === 'add'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
              </button>
              <button
                type="button"
                onClick={() => setAdjustMode('reduce')}
                className={`py-1.5 px-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer ${
                  adjustMode === 'reduce'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Minus className="w-3 h-3" />
                <span>Reduce</span>
              </button>
              <button
                type="button"
                onClick={() => setAdjustMode('exact')}
                className={`py-1.5 px-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer ${
                  adjustMode === 'exact'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Hash className="w-3 h-3" />
                <span>Set Exact</span>
              </button>
            </div>

            <form onSubmit={handleSaveAdjustStock} className="space-y-3 pt-1">
              {/* MODE 1: ADD */}
              {adjustMode === 'add' && (
                <div className="space-y-2.5 animate-in fade-in">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {['1', '5', '10', '25', '50'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setStockAddAmount(preset)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shrink-0 ${
                          stockAddAmount === preset
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 ring-1 ring-emerald-500/20'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        +{preset}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const current = parseInt(stockAddAmount, 10) || 0;
                        setStockAddAmount(Math.max(1, current - 1).toString());
                      }}
                      className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center transition-colors"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <div className="relative flex-1">
                      <input
                        type="number"
                        min="1"
                        required
                        value={stockAddAmount}
                        onChange={(e) => setStockAddAmount(e.target.value)}
                        placeholder="1"
                        className="w-full text-center px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-base font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-400">
                        {adjustStockModalProduct.unit || 'Pcs'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const current = parseInt(stockAddAmount, 10) || 0;
                        setStockAddAmount((current + 1).toString());
                      }}
                      className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* MODE 2: REDUCE */}
              {adjustMode === 'reduce' && (
                <div className="space-y-2.5 animate-in fade-in">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {['1', '2', '5', '10'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setStockReduceAmount(preset)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shrink-0 ${
                          stockReduceAmount === preset
                            ? 'bg-rose-50 text-rose-700 border-rose-300 ring-1 ring-rose-500/20'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        -{preset}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const current = parseInt(stockReduceAmount, 10) || 0;
                        setStockReduceAmount(Math.max(1, current - 1).toString());
                      }}
                      className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center transition-colors"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <div className="relative flex-1">
                      <input
                        type="number"
                        min="1"
                        required
                        value={stockReduceAmount}
                        onChange={(e) => setStockReduceAmount(e.target.value)}
                        placeholder="1"
                        className="w-full text-center px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-base font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-400">
                        {adjustStockModalProduct.unit || 'Pcs'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const current = parseInt(stockReduceAmount, 10) || 0;
                        setStockReduceAmount((current + 1).toString());
                      }}
                      className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* MODE 3: EXACT */}
              {adjustMode === 'exact' && (
                <div className="space-y-2 animate-in fade-in">
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      required
                      value={stockExactAmount}
                      onChange={(e) => setStockExactAmount(e.target.value)}
                      placeholder="0"
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                      {adjustStockModalProduct.unit || 'Pcs'}
                    </span>
                  </div>
                </div>
              )}

              {/* Minimal Live Result Preview */}
              <div className="px-3 py-2 bg-slate-50 rounded-xl flex items-center justify-between text-xs border border-slate-200/80">
                <span className="text-slate-500">
                  New Total Stock:
                </span>
                <span className="font-black font-mono text-sm text-slate-900">
                  {calculatedStockResult} {adjustStockModalProduct.unit || 'Pcs'}
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAdjustStockModalProduct(null)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-4 py-1.5 text-xs font-bold text-white rounded-xl shadow-xs transition-colors flex items-center gap-1.5 ${
                    adjustMode === 'add'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : adjustMode === 'reduce'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Update Stock</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BARCODE SCANNER MODAL FOR PRODUCT FORM */}
      {scannerModalOpen && (
        <BarcodeScannerModal
          title="Scan Product Barcode"
          subtitle="পণ্যের গায়ে থাকা বারকোড ক্যামেরার সামনে ধরুন"
          onClose={() => setScannerModalOpen(false)}
          onScanCode={(code) => {
            setFormBarcode(code);
            showToast(`বারকোড স্ক্যান সম্পন্ন: ${code}`);
          }}
        />
      )}

      {/* QUICK BUYING & SELLING PRICE MODAL */}
      {quickPriceProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in zoom-in-95">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm sm:text-base">
                    ক্রয় ও বিক্রয় মূল্য নির্ধারণ
                  </h3>
                  <p className="text-xs text-slate-400 truncate max-w-[240px]">
                    {quickPriceProduct.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickPriceProduct(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickPrice} className="p-5 space-y-4">
              <div className="p-3 bg-blue-50/70 border border-blue-200/80 rounded-2xl text-xs text-blue-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  পণ্য বিক্রির সময় <strong>ক্রয় মূল্য</strong> ও বিক্রয় মূল্যের পার্থক্যের উপর ভিত্তি করে স্বয়ংক্রিয়ভাবে আপনার <strong>নিট লাভ (Profit)</strong> হিসাব হবে।
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    ক্রয় মূল্য (Buying Price) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-slate-400">
                      {storeInfo.currency}
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      required
                      autoFocus
                      value={quickCostPrice}
                      onChange={(e) => setQuickCostPrice(e.target.value)}
                      placeholder="0"
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    বিক্রয় মূল্য (Selling Price) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-blue-600">
                      {storeInfo.currency}
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={quickSellingPrice}
                      onChange={(e) => setQuickSellingPrice(e.target.value)}
                      placeholder="0"
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-blue-300 rounded-xl text-sm font-mono font-bold text-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Live Profit Preview */}
              {(() => {
                const buy = parseFloat(quickCostPrice) || 0;
                const sell = parseFloat(quickSellingPrice) || 0;
                const unitProfit = sell - buy;
                const margin = sell > 0 ? ((unitProfit / sell) * 100).toFixed(1) : '0';

                return (
                  <div className={`p-3 rounded-2xl border text-xs flex items-center justify-between ${
                    unitProfit > 0
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : unitProfit < 0
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}>
                    <div>
                      <span className="font-semibold block text-[11px] text-slate-500">প্রতি এককে সম্ভাব্য মুনাফা:</span>
                      <span className="font-mono font-black text-sm">
                        {unitProfit > 0 ? '+' : ''}{storeInfo.currency} {unitProfit.toLocaleString()}
                      </span>
                    </div>
                    <span className="font-mono font-bold px-2 py-1 rounded-lg bg-white border border-slate-200/80 text-[11px]">
                      {margin}% মার্জিন
                    </span>
                  </div>
                );
              })()}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setQuickPriceProduct(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
                >
                  বাতিল (Cancel)
                </button>
                <button
                  type="submit"
                  disabled={isSavingQuickPrice}
                  className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span>{isSavingQuickPrice ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন (Save)'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BARCODE LABEL PRINT MODAL (Standard Feature) */}
      {barcodePrintProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Barcode className="w-4 h-4 text-blue-600" />
                <div>
                  <h3 className="font-bold text-slate-900 text-sm sm:text-base">Print Barcode Labels</h3>
                  <p className="text-[11px] text-slate-500">{barcodePrintProduct.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBarcodePrintProduct(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs">
                <label className="font-semibold text-slate-700">Number of Labels:</label>
                <div className="flex items-center gap-2">
                  {[1, 4, 8, 12].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setBarcodePrintCount(cnt)}
                      className={`px-2.5 py-1 rounded-lg font-mono font-bold cursor-pointer ${
                        barcodePrintCount === cnt ? 'bg-blue-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>

              <div
                id="printable-barcode-sheet"
                className="grid grid-cols-2 gap-3 bg-white p-3 rounded-xl border border-dashed border-slate-300"
              >
                {Array.from({ length: barcodePrintCount }).map((_, idx) => {
                  const codeStr = barcodePrintProduct.barcode || barcodePrintProduct.sku || barcodePrintProduct.id.slice(-8);
                  const bars = Array.from(codeStr).flatMap((ch, cIdx) => {
                    const v = ch.charCodeAt(0);
                    return [
                      (v % 3) + 1,
                      ((v >> 2) % 2) + 1,
                      ((v + cIdx) % 3) + 1,
                    ];
                  });
                  return (
                    <div
                      key={idx}
                      className="border border-slate-300 rounded-lg p-2.5 text-center bg-white flex flex-col items-center justify-center"
                    >
                      <span className="text-[10px] font-bold text-slate-500 uppercase truncate max-w-full">
                        {storeInfo.name}
                      </span>
                      <span className="text-xs font-bold text-slate-900 truncate max-w-full mt-0.5">
                        {barcodePrintProduct.name}
                      </span>
                      <div className="flex items-stretch justify-center h-9 my-1.5 gap-[1.5px]" aria-label={`Barcode ${codeStr}`}>
                        <span className="w-[2px] bg-slate-900" />
                        <span className="w-[1px] bg-white" />
                        <span className="w-[2px] bg-slate-900" />
                        {bars.slice(0, 26).map((w, bIdx) => (
                          <span
                            key={bIdx}
                            style={{ width: `${w}px` }}
                            className={bIdx % 2 === 0 ? 'bg-slate-900' : 'bg-white'}
                          />
                        ))}
                        <span className="w-[2px] bg-slate-900" />
                      </div>
                      <span className="text-[10px] font-mono text-slate-700 tracking-widest">
                        {codeStr}
                      </span>
                      <span className="text-xs font-mono font-black text-slate-900 mt-0.5">
                        {storeInfo.currency} {barcodePrintProduct.price.toLocaleString()}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBarcodePrintProduct(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={printBarcodeLabels}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Labels</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PLAN LIMIT / LOCKED FEATURE UPGRADE MODAL */}
      {upgradePromptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 w-full max-w-md space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm sm:text-base">{upgradePromptModal.title}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Current Plan: {subscriptionSnapshot?.planName || 'Free'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUpgradePromptModal(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
              {upgradePromptModal.message}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUpgradePromptModal(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setUpgradePromptModal(null);
                  setActiveScreen('pricing');
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>Upgrade to Standard (৳399/mo)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
