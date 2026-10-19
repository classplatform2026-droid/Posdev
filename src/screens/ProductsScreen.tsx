import React, { useState, useMemo, useRef } from 'react';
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
  Upload,
  ChevronDown,
  ChevronUp,
  Barcode,
  QrCode,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Hash,
  Sparkles,
  AlertCircle,
  LayoutGrid,
  List,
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
    categories: contextCategories,
    addCategory,
    deleteCategory,
    isFeatureEnabled,
  } = usePos();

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
  const [formIconType, setFormIconType] = useState('rice');
  const [formColor, setFormColor] = useState('#3B82F6');

  // Optional more fields
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [formCostPrice, setFormCostPrice] = useState('100');
  const [formUnit, setFormUnit] = useState('Pcs');
  const [formBarcode, setFormBarcode] = useState('');
  const [scannerModalOpen, setScannerModalOpen] = useState(false);
  const [formThreshold, setFormThreshold] = useState('5');
  const [imageUploadLoading, setImageUploadLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');

  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const productLimit = storeInfo.subscription?.productLimit !== undefined ? storeInfo.subscription.productLimit : 500;
  const isLimitReached = productLimit !== -1 && products.length >= productLimit;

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
    setEditingProduct(null);
    setFormName('');
    setFormCategory(productCategoryOptions[0] || 'Grocery');
    setFormPrice('100');
    setFormStock('20');
    setFormCostPrice('70');
    setFormUnit('Pcs');
    setFormBarcode(`890103${Math.floor(100000 + Math.random() * 900000)}`);
    setFormThreshold('5');
    setFormIconType('rice');
    setFormColor('#3B82F6');
    setShowMoreOptions(false);
    setAddEditModalOpen(true);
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
    setFormIconType(product.iconType || 'rice');
    setFormColor(product.color || '#3B82F6');
    setShowMoreOptions(false);
    setAddEditModalOpen(true);
  };

  const handleSelectQuickIcon = (opt: ProductIconOption) => {
    setFormIconType(opt.id);
    setFormColor(opt.defaultColor);
  };

  // Quick photo upload
  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select an image file (PNG, JPG, WEBP).');
      return;
    }
    setImageUploadLoading(true);
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 280;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.82);
          setFormIconType(compressed);
          showToast('Product photo selected!');
        }
        setImageUploadLoading(false);
      };
      img.onerror = () => {
        setImageUploadLoading(false);
        showToast('Could not load image.');
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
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
      iconType: formIconType || 'rice',
      color: formColor || '#3B82F6',
      storeType: (storeInfo.storeType as any) || 'grocery',
    };

    try {
      if (editingProduct) {
        await updateProduct(editingProduct.id, payload);
        showToast(`Product "${payload.name}" updated!`);
      } else {
        if (isLimitReached) {
          showToast(`Maximum ${productLimit} products limit reached.`);
          return;
        }
        await addProduct(payload);
        showToast(`Product "${payload.name}" added!`);
      }
      setAddEditModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'Failed to save product.');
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

  const isCustomImage = formIconType?.startsWith('data:image') || formIconType?.startsWith('http');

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
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-top-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Products & Inventory</span>
            <span
              className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${
                isLimitReached
                  ? 'bg-amber-100 text-amber-800 border-amber-300 font-bold'
                  : 'bg-blue-50 text-blue-700 border-blue-200/60'
              }`}
            >
              {products.length} / {productLimit === -1 ? 'Unlimited' : `${productLimit} Max`}
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Manage your store catalog, pricing, quick stock replenishment, and icons
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setAddCategoryModalOpen(true)}
            className="px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold border border-slate-200/80 shadow-2xs flex items-center gap-1.5 transition-colors"
          >
            <FolderPlus className="w-4 h-4 text-blue-600" />
            <span>Categories</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-sm shadow-blue-500/20 flex items-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Product</span>
          </button>
        </div>
      </div>

      {/* Inventory Valuation & Potential Profit Cards (Flex) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>মোট ইনভেন্টরি পণ্য</span>
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-xl sm:text-2xl font-mono font-black text-slate-900">
              {products.length}
            </span>
            <span className="text-xs text-slate-400 font-medium">আইটেম রেজিস্টার্ড</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>মোট ক্রয়মূল্য ইনভেস্টমেন্ট</span>
            <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline gap-1">
              <span className="text-xl sm:text-2xl font-mono font-black text-slate-800">
                {storeInfo.currency} {inventoryStats.totalBuyingValue.toLocaleString()}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              কেনা দাম অনুযায়ী মজুদ পণ্যের মোট মূল্য
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-emerald-200/80 bg-gradient-to-br from-white to-emerald-50/30 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
            <span>সম্ভাব্য মোট মুনাফা (Potential Profit)</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline gap-1">
              <span className="text-xl sm:text-2xl font-mono font-black text-emerald-600">
                +{storeInfo.currency} {inventoryStats.potentialProfit.toLocaleString()}
              </span>
            </div>
            <div className="text-[11px] text-emerald-700 font-bold mt-0.5 flex items-center gap-1.5">
              <span>গড় মার্জিন: {inventoryStats.overallMargin}%</span>
              <span>•</span>
              <span className="font-normal text-emerald-600">ক্রয় মূল্যের ভিত্তিতে</span>
            </div>
          </div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products by name, barcode or SKU..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 text-xs sm:text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto flex-wrap">
            {/* Stock Status Filter Pills */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setFilterStockStatus('all')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                  filterStockStatus === 'all'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterStockStatus('low')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                  filterStockStatus === 'low'
                    ? 'bg-white text-amber-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <AlertTriangle className="w-3 h-3 text-amber-500" />
                <span>Low Stock</span>
              </button>
              <button
                type="button"
                onClick={() => setFilterStockStatus('instock')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                  filterStockStatus === 'instock'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>In Stock</span>
              </button>
            </div>

            {/* Layout Toggle (Cards vs Table) */}
            <div className="flex items-center p-1 bg-slate-100 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                title="কার্ড ভিউ (Flex Cards - Mobile Friendly)"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  viewMode === 'cards'
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="text-xs">Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                title="টেবিল ভিউ (Detailed Table)"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span className="text-xs hidden sm:inline">Table</span>
              </button>
            </div>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pt-2 border-t border-slate-100 scrollbar-none">
          {allCategories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <span>{cat}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Product List: Responsive Mobile-friendly Flex Cards & Desktop Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <Package className="w-10 h-10 mx-auto mb-2 opacity-50" />
            <p className="text-sm font-semibold text-slate-600">No products found</p>
          </div>
        ) : (
          <>
            {/* VIEW MODE: CARDS (Default on mobile and available everywhere) */}
            {viewMode === 'cards' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5 p-3.5 sm:p-5 bg-slate-50/60">
                {filteredProducts.map((p) => {
                  const isLow = p.stock <= p.lowStockThreshold;
                  const cost = typeof p.costPrice === 'number' ? p.costPrice : 0;
                  const profit = p.price - cost;
                  const margin = p.price > 0 ? Math.round((profit / p.price) * 100) : 0;
                  return (
                    <div
                      key={p.id}
                      className="flex flex-col justify-between bg-white rounded-2xl border border-slate-200/90 p-3.5 sm:p-4 shadow-2xs hover:shadow-xs hover:border-blue-300 transition-all gap-3 group relative"
                    >
                      {/* Top: Product Info & Stock (Flex) */}
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                          <ProductThumb
                            iconType={p.iconType}
                            name={p.name}
                            category={p.category}
                            color={p.color}
                            size="md"
                            className="shrink-0 ring-1 ring-slate-100"
                          />
                          <div className="min-w-0 flex-1">
                            <h4
                              className="font-bold text-slate-900 text-sm sm:text-base leading-tight truncate"
                              title={p.name}
                            >
                              {p.name}
                            </h4>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs">
                              <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-sans text-[10px] font-semibold">
                                {p.category}
                              </span>
                              <span className="text-slate-300">•</span>
                              <span
                                className="font-mono text-[11px] text-slate-500 truncate max-w-[120px]"
                                title={p.sku}
                              >
                                {p.sku}
                              </span>
                              {p.unit && (
                                <>
                                  <span className="text-slate-300">•</span>
                                  <span className="text-[10px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-medium">
                                    {p.unit}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Stock Badge */}
                        <div className="shrink-0 flex flex-col items-end gap-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-mono font-bold ${
                              isLow
                                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                : 'bg-slate-100 text-slate-700 border border-slate-200/60'
                            }`}
                          >
                            {isLow && <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />}
                            <span>Stock: {p.stock}</span>
                          </span>
                          {isLow && (
                            <span className="text-[10px] font-bold text-amber-600">
                              কম স্টক
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Middle: Pricing, Buying Price & Profit Box (Flex) */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 sm:p-3 rounded-xl bg-slate-50/90 border border-slate-100">
                        <div className="flex items-center gap-3">
                          {/* Selling Price */}
                          <div className="flex flex-col">
                            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                              বিক্রয় মূল্য
                            </span>
                            <span className="font-mono font-black text-sm sm:text-base text-slate-900">
                              {storeInfo.currency} {p.price.toLocaleString()}
                            </span>
                          </div>

                          <div className="h-6 w-px bg-slate-200" />

                          {/* Buying Price (Click to edit) */}
                          <button
                            type="button"
                            onClick={() => openQuickPriceModal(p)}
                            className="flex flex-col text-left group/buy cursor-pointer"
                            title="ক্রয় মূল্য পরিবর্তন করতে ক্লিক করুন (Click to edit buying price)"
                          >
                            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1">
                              <span>ক্রয় (Cost)</span>
                              <TrendingUp className="w-2.5 h-2.5 text-blue-500 group-hover/buy:translate-x-0.5 transition-transform" />
                            </span>
                            <span className="font-mono font-bold text-xs sm:text-sm text-slate-700 group-hover/buy:text-blue-600 group-hover/buy:underline decoration-dotted">
                              {storeInfo.currency} {cost.toLocaleString()}
                            </span>
                          </button>
                        </div>

                        {/* Profit Badge (Click to edit) */}
                        <button
                          type="button"
                          onClick={() => openQuickPriceModal(p)}
                          className="flex flex-col items-end text-right group/profit cursor-pointer"
                          title="মুনাফা দেখতে বা ক্রয় মূল্য পরিবর্তন করতে ক্লিক করুন"
                        >
                          <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                            মুনাফা (Profit)
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-mono font-black px-2 py-0.5 rounded-lg border mt-0.5 ${
                              profit > 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 group-hover/profit:bg-emerald-100'
                                : profit < 0
                                ? 'bg-rose-50 text-rose-700 border-rose-200/80 group-hover/profit:bg-rose-100'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            } transition-colors`}
                          >
                            <span>{profit > 0 ? '+' : ''}{storeInfo.currency}{profit.toLocaleString()}</span>
                            <span className="text-[10px] font-normal opacity-85">({margin}%)</span>
                          </span>
                        </button>
                      </div>

                      {/* Bottom Action Bar (Flex) */}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Quick +Stock button */}
                          {isFeatureEnabled('feat_stock_adjust') && (
                            <button
                              type="button"
                              onClick={() => openAdjustStockModal(p, 'add')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 active:bg-emerald-200 border border-emerald-200/80 rounded-xl transition-colors cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>+Stock</span>
                            </button>
                          )}

                          {/* Quick Price/Profit Edit Pill Button */}
                          <button
                            type="button"
                            onClick={() => openQuickPriceModal(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 active:bg-blue-200 border border-blue-200/80 rounded-xl transition-colors cursor-pointer"
                            title="ক্রয় মূল্য ও বিক্রয় মূল্য পরিবর্তন করুন"
                          >
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span>মূল্য/লাভ</span>
                          </button>
                        </div>

                        {/* Action Icons (Adjust, Edit, Delete) */}
                        <div className="flex items-center gap-1 shrink-0">
                          {isFeatureEnabled('feat_stock_adjust') && (
                            <button
                              type="button"
                              title="Adjust Stock (+ / - / Set Exact)"
                              onClick={() => openAdjustStockModal(p, 'add')}
                              className="p-2 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                            >
                              <RefreshCw className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Edit Product Details"
                            onClick={() => openEditModal(p)}
                            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title="Delete Product"
                            onClick={() => handleInitiateDeleteProduct(p)}
                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* VIEW MODE: TABLE (On mobile screens it defaults to mobile-friendly flex cards, on desktop it shows the detailed table) */}
            {viewMode === 'table' && (
              <>
                {/* Mobile Fallback: Flex Cards on small screens */}
                <div className="md:hidden flex flex-col gap-3 p-3 bg-slate-50/60">
                  {filteredProducts.map((p) => {
                    const isLow = p.stock <= p.lowStockThreshold;
                    const cost = typeof p.costPrice === 'number' ? p.costPrice : 0;
                    const profit = p.price - cost;
                    const margin = p.price > 0 ? Math.round((profit / p.price) * 100) : 0;
                    return (
                      <div
                        key={p.id}
                        className="flex flex-col justify-between bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs gap-3 group relative"
                      >
                        {/* Header Row */}
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <ProductThumb
                              iconType={p.iconType}
                              name={p.name}
                              category={p.category}
                              color={p.color}
                              size="md"
                              className="shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <h4 className="font-bold text-slate-900 text-sm leading-tight truncate">
                                {p.name}
                              </h4>
                              <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs">
                                <span className="bg-slate-100 text-slate-700 px-2 py-0.2 rounded-md font-sans text-[10px] font-semibold">
                                  {p.category}
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="font-mono text-[11px] text-slate-500 truncate max-w-[110px]">
                                  {p.sku}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 flex flex-col items-end gap-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-mono font-bold ${
                                isLow
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {isLow && <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />}
                              <span>Stock: {p.stock}</span>
                            </span>
                          </div>
                        </div>

                        {/* Pricing & Profit Box */}
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/90 border border-slate-100">
                          <div className="flex items-center gap-2.5">
                            <div className="flex flex-col">
                              <span className="text-[10px] text-slate-400 font-bold uppercase">বিক্রয়</span>
                              <span className="font-mono font-bold text-sm text-slate-900">
                                {storeInfo.currency} {p.price.toLocaleString()}
                              </span>
                            </div>
                            <div className="h-5 w-px bg-slate-200" />
                            <button
                              type="button"
                              onClick={() => openQuickPriceModal(p)}
                              className="flex flex-col text-left group/buy cursor-pointer"
                              title="ক্রয় মূল্য পরিবর্তন করুন"
                            >
                              <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-0.5">
                                <span>ক্রয়</span>
                                <TrendingUp className="w-2.5 h-2.5 text-blue-500" />
                              </span>
                              <span className="font-mono font-bold text-xs text-slate-700 group-hover/buy:text-blue-600 group-hover/buy:underline decoration-dotted">
                                {storeInfo.currency} {cost.toLocaleString()}
                              </span>
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => openQuickPriceModal(p)}
                            className="flex flex-col items-end text-right group/profit cursor-pointer"
                          >
                            <span className="text-[10px] text-slate-400 font-bold uppercase">মুনাফা</span>
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-mono font-black px-2 py-0.5 rounded-lg border mt-0.5 ${
                                profit > 0
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                  : profit < 0
                                  ? 'bg-rose-50 text-rose-700 border-rose-200/80'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              <span>{profit > 0 ? '+' : ''}{storeInfo.currency}{profit.toLocaleString()}</span>
                              <span className="text-[10px] font-normal opacity-80">({margin}%)</span>
                            </span>
                          </button>
                        </div>

                        {/* Bottom Actions */}
                        <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 gap-2">
                          <div className="flex items-center gap-1.5">
                            {isFeatureEnabled('feat_stock_adjust') && (
                              <button
                                type="button"
                                onClick={() => openAdjustStockModal(p, 'add')}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded-lg cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>+Stock</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openQuickPriceModal(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg cursor-pointer"
                            >
                              <TrendingUp className="w-3 h-3" />
                              <span>মূল্য</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            {isFeatureEnabled('feat_stock_adjust') && (
                              <button
                                type="button"
                                onClick={() => openAdjustStockModal(p, 'add')}
                                className="p-1.5 text-slate-500 hover:text-blue-600 bg-slate-50 rounded-lg"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 bg-slate-50 rounded-lg"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInitiateDeleteProduct(p)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 bg-rose-50/60 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table View (>= md) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50/80 text-[11px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200/80">
                      <tr>
                        <th className="py-3.5 px-4 sm:px-6">Product</th>
                        <th className="py-3.5 px-4">Category</th>
                        <th className="py-3.5 px-4">SKU / Barcode</th>
                        <th className="py-3.5 px-4 text-right">ক্রয় মূল্য (Cost)</th>
                        <th className="py-3.5 px-4 text-right">বিক্রয় মূল্য (Price)</th>
                        <th className="py-3.5 px-4 text-right">মুনাফা (Profit)</th>
                        <th className="py-3.5 px-4 text-center">Stock</th>
                        <th className="py-3.5 px-4 sm:px-6 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {filteredProducts.map((p) => {
                        const isLow = p.stock <= p.lowStockThreshold;
                        const cost = typeof p.costPrice === 'number' ? p.costPrice : 0;
                        const profit = p.price - cost;
                        const margin = p.price > 0 ? Math.round((profit / p.price) * 100) : 0;
                        return (
                          <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                            <td className="py-3 px-4 sm:px-6">
                              <div className="flex items-center gap-3">
                                <ProductThumb
                                  iconType={p.iconType}
                                  name={p.name}
                                  category={p.category}
                                  color={p.color}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-900 block truncate">{p.name}</span>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    Unit: {p.unit || 'Pcs'}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md text-xs">
                                {p.category}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                              <div>{p.sku}</div>
                              {p.barcode && <div className="text-[10px] text-slate-400">{p.barcode}</div>}
                            </td>
                            <td
                              onClick={() => openQuickPriceModal(p)}
                              className="py-3 px-4 text-right font-mono text-slate-600 text-xs cursor-pointer hover:bg-blue-50/50 transition-colors group"
                              title="ক্রয় মূল্য পরিবর্তন করতে ক্লিক করুন"
                            >
                              <span className="group-hover:text-blue-600 group-hover:underline decoration-dotted font-semibold">
                                {storeInfo.currency} {cost.toLocaleString()}
                              </span>
                            </td>
                            <td
                              onClick={() => openQuickPriceModal(p)}
                              className="py-3 px-4 text-right font-mono font-bold text-slate-900 cursor-pointer hover:bg-blue-50/50 transition-colors group"
                              title="বিক্রয় মূল্য পরিবর্তন করতে ক্লিক করুন"
                            >
                              <span className="group-hover:text-blue-600 group-hover:underline decoration-dotted">
                                {storeInfo.currency} {p.price.toLocaleString()}
                              </span>
                            </td>
                            <td
                              onClick={() => openQuickPriceModal(p)}
                              className="py-3 px-4 text-right font-mono cursor-pointer hover:bg-blue-50/50 transition-colors group"
                              title="মুনাফা দেখতে বা ক্রয় মূল্য পরিবর্তন করতে ক্লিক করুন"
                            >
                              <span
                                className={`font-black text-xs block group-hover:underline decoration-dotted ${
                                  profit > 0 ? 'text-emerald-600' : profit < 0 ? 'text-rose-600' : 'text-slate-500'
                                }`}
                              >
                                {profit > 0 ? '+' : ''}{storeInfo.currency}{profit.toLocaleString()}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {margin}% margin
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <div className="inline-flex items-center gap-1.5">
                                <span
                                  className={`font-mono font-bold px-2.5 py-0.5 rounded-md text-xs ${
                                    isLow ? 'bg-amber-100 text-amber-700 border border-amber-200' : 'bg-slate-100 text-slate-800'
                                  }`}
                                >
                                  {p.stock}
                                </span>
                                {isFeatureEnabled('feat_stock_adjust') && (
                                  <button
                                    type="button"
                                    title="+ Add Stock to this product"
                                    onClick={() => openAdjustStockModal(p, 'add')}
                                    className="px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 rounded-md transition-colors cursor-pointer"
                                  >
                                    +Stock
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 sm:px-6 text-right">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  title="ক্রয় ও বিক্রয় মূল্য পরিবর্তন (Set Buying Price & Profit)"
                                  onClick={() => openQuickPriceModal(p)}
                                  className="p-1.5 text-slate-400 hover:text-emerald-600 rounded-lg hover:bg-emerald-50 transition-colors cursor-pointer"
                                >
                                  <TrendingUp className="w-4 h-4" />
                                </button>
                                {isFeatureEnabled('feat_stock_adjust') && (
                                  <button
                                    type="button"
                                    title="Adjust Stock (+ / - / Set Exact)"
                                    onClick={() => openAdjustStockModal(p, 'add')}
                                    className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                  >
                                    <RefreshCw className="w-4 h-4" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Edit Product"
                                  onClick={() => openEditModal(p)}
                                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  title="Delete Product (Double-Check)"
                                  onClick={() => handleInitiateDeleteProduct(p)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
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
                  {editingProduct ? 'Edit Product' : 'Add New Product (নতুন পণ্য যোগ করুন)'}
                </h3>
                <p className="text-xs text-slate-400">
                  Select an icon or photo, set price, and save
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddEditModalOpen(false)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-700 transition-colors"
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
              {/* SIMPLE ICON & PHOTO PICKER */}
              <div className="p-3 bg-slate-50/80 border border-slate-200/80 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Product Icon / Photo (ছবি বা আইকন)
                  </span>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleImageFileChange}
                    accept="image/*"
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={imageUploadLoading}
                    className="px-2.5 py-1 text-xs font-bold text-blue-600 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg flex items-center gap-1 transition-colors shadow-2xs"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{imageUploadLoading ? 'Uploading...' : 'Upload Photo'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  {/* Current Active Preview */}
                  <div className="relative shrink-0">
                    <ProductThumb
                      iconType={formIconType}
                      name={formName || 'P'}
                      category={formCategory}
                      color={formColor}
                      size="md"
                      className="ring-2 ring-blue-500/30"
                    />
                    {isCustomImage && (
                      <button
                        type="button"
                        onClick={() => setFormIconType('rice')}
                        title="Remove photo"
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-rose-600 text-white rounded-full flex items-center justify-center text-[10px] shadow-xs"
                      >
                        ✕
                      </button>
                    )}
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
                          className={`p-1.5 rounded-xl flex items-center justify-center transition-all ${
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

              {/* PRICING & PROFIT BLOCK - PROMINENT & DIRECT */}
              <div className="p-3.5 bg-gradient-to-br from-blue-50/70 to-indigo-50/50 border border-blue-200/80 rounded-2xl space-y-3 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-blue-600" />
                    <span>মূল্য ও প্রফিট হিসাব (Pricing & Profit)</span>
                  </span>
                  <span className="text-[11px] text-blue-700 font-semibold bg-white/80 px-2 py-0.5 rounded-md border border-blue-200/50">
                    লাভ নির্ভর করবে ক্রয় মূল্যের উপর
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      Buying Price / ক্রয় মূল্য ({storeInfo.currency}) *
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
                      Selling Price / বিক্রয় মূল্য ({storeInfo.currency}) *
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

                {/* LIVE DYNAMIC PROFIT PREVIEW CARD */}
                {(() => {
                  const buy = parseFloat(formCostPrice) || 0;
                  const sell = parseFloat(formPrice) || 0;
                  const unitProfit = sell - buy;
                  const margin = sell > 0 ? ((unitProfit / sell) * 100).toFixed(1) : '0';
                  const markup = buy > 0 ? ((unitProfit / buy) * 100).toFixed(1) : '0';

                  if (unitProfit > 0) {
                    return (
                      <div className="p-2.5 bg-emerald-50 border border-emerald-200/90 rounded-xl flex items-center justify-between text-xs animate-in fade-in">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span className="font-bold text-emerald-900">একক নিট লাভ (Unit Profit):</span>
                          <span className="font-mono font-black text-sm text-emerald-700">
                            +{storeInfo.currency} {unitProfit.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 font-mono font-bold text-[11px] text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-lg">
                          <span>{margin}% মার্জিন</span>
                          <span className="text-emerald-500">•</span>
                          <span>+{markup}% লাভ</span>
                        </div>
                      </div>
                    );
                  } else if (unitProfit < 0) {
                    return (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between text-xs text-rose-800 animate-in fade-in">
                        <div className="flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>সতর্কতা: বিক্রয় মূল্য ক্রয় মূল্যের চেয়ে কম!</span>
                        </div>
                        <span className="font-mono font-black text-rose-700">
                          লোকসান: -{storeInfo.currency} {Math.abs(unitProfit).toLocaleString()}
                        </span>
                      </div>
                    );
                  } else {
                    return (
                      <div className="p-2 bg-white/80 border border-slate-200 rounded-xl text-xs text-slate-500 font-medium text-center">
                        ক্রয় ও বিক্রয় মূল্য সমান (লাভ ৳০)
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
                className={`py-1.5 px-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                  adjustMode === 'add'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="w-3 h-3" />
                <span>+ Add</span>
              </button>
              <button
                type="button"
                onClick={() => setAdjustMode('reduce')}
                className={`py-1.5 px-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
                  adjustMode === 'reduce'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Minus className="w-3 h-3" />
                <span>- Reduce</span>
              </button>
              <button
                type="button"
                onClick={() => setAdjustMode('exact')}
                className={`py-1.5 px-2 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1 ${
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
    </div>
  );
};
