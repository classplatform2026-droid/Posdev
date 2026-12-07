import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Phone,
  PhoneCall,
  Mail,
  LogIn,
  Store,
  Cloud,
  Zap,
  WifiOff,
  ShieldCheck,
  MonitorSmartphone,
  Receipt,
  BookOpenCheck,
  TrendingUp,
  ScanBarcode,
  ShoppingBasket,
  Pill,
  Shirt,
  Smartphone,
  Wrench,
  Keyboard,
  Clock,
  Users,
  Wallet,
  FileSpreadsheet,
  PackageCheck,
  Printer,
  QrCode,
  Calculator,
  Quote,
  MapPin,
  CreditCard,
  Crown,
  Headset,
  Send,
  LayoutGrid,
} from 'lucide-react';
import { ShopMasterLogo } from '../components/ShopMasterLogo';
import { api } from '../services/api';
import { PricingPlan } from '../types';
import shopCounterPhoto from '../assets/images/shop_counter_preview_1796622595395.jpg';

interface LandingScreenProps {
  onGoToLogin: () => void;
}

const STORE_TYPE_OPTIONS = [
  'মুদি ও জেনারেল স্টোর',
  'ফার্মেসি ও মেডিকেল',
  'ফ্যাশন ও গার্মেন্টস',
  'ইলেকট্রনিক্স ও মোবাইল',
  'হার্ডওয়্যার ও অন্যান্য',
];

const SHOP_CATEGORIES = [
  { label: 'মুদি ও সুপারশপ', icon: ShoppingBasket },
  { label: 'ফার্মেসি ও মেডিকেল', icon: Pill },
  { label: 'ফ্যাশন ও গার্মেন্টস', icon: Shirt },
  { label: 'মোবাইল ও ইলেকট্রনিক্স', icon: Smartphone },
  { label: 'হার্ডওয়্যার ও স্যানিটারি', icon: Wrench },
];

export const LandingScreen: React.FC<LandingScreenProps> = ({ onGoToLogin }) => {
  const [supportPhone, setSupportPhone] = useState('01915647290');
  const [supportEmail, setSupportEmail] = useState('zumooflex.official@gmail.com');
  const [plans, setPlans] = useState<PricingPlan[]>([]);

  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [counterImgFailed, setCounterImgFailed] = useState(false);

  // Demo & Account Request Form state
  const [shopName, setShopName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [storeType, setStoreType] = useState(STORE_TYPE_OPTIONS[0]);
  const [preferredPlan, setPreferredPlan] = useState<'free' | 'standard'>('standard');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    referenceId: string;
    whatsappUrl: string;
    shopName: string;
  } | null>(null);

  useEffect(() => {
    api.getPublicLandingConfig()
      .then((res) => {
        if (res?.supportPhone) setSupportPhone(res.supportPhone);
        if (res?.supportEmail) setSupportEmail(res.supportEmail);
        if (Array.isArray(res?.plans) && res.plans.length > 0) {
          setPlans(res.plans);
        }
      })
      .catch(() => {
        // Keep clean defaults
      });
  }, []);

  const freePlan = useMemo(
    () => plans.find((p) => p.planId === 'plan_free' || p.price === 0),
    [plans]
  );
  const standardPlan = useMemo(
    () => plans.find((p) => p.planId === 'plan_standard' || p.price > 0),
    [plans]
  );

  const cleanDigitsPhone = useMemo(() => {
    const digits = supportPhone.replace(/[^\d]/g, '');
    return digits.startsWith('88') ? digits : `88${digits}`;
  }, [supportPhone]);

  const directWhatsappUrl = useMemo(() => {
    const text = encodeURIComponent(
      'আসসালামু আলাইকুম, আমি আমার দোকানের জন্য ShopPOS সফটওয়্যারের ডেমো ও নতুন অ্যাকাউন্ট নিতে চাই।'
    );
    return `https://wa.me/${cleanDigitsPhone}?text=${text}`;
  }, [cleanDigitsPhone]);

  const handleSelectPlanForDemo = (planKey: 'free' | 'standard') => {
    setPreferredPlan(planKey);
    setSubmittedResult(null);
    const el = document.getElementById('demo-request');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSubmitDemoRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanShop = shopName.trim();
    const normalizedPhone = ownerPhone.trim().replace(/[\s\-()]/g, '').replace(/^\+?88/, '');

    if (cleanShop.length < 2) {
      setFormError('অনুগ্রহ করে আপনার দোকানের নাম লিখুন।');
      return;
    }
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      setFormError('১১ সংখ্যার সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }

    setFormSubmitting(true);
    try {
      const res = await api.submitPublicDemoRequest({
        shopName: cleanShop,
        ownerPhone: normalizedPhone,
        storeType,
        preferredPlan,
      });
      setSubmittedResult({
        referenceId: res.referenceId,
        whatsappUrl: res.whatsappUrl,
        shopName: cleanShop,
      });
      setShopName('');
      setOwnerPhone('');
    } catch (err: any) {
      setFormError(err?.message || 'অনুরোধ জমা দিতে সমস্যা হয়েছে। নিচে WhatsApp বাটনে ক্লিক করুন।');
    } finally {
      setFormSubmitting(false);
    }
  };

  return (
    <div id="top" className="min-h-screen bg-white text-slate-900 font-sans antialiased">
      {/* 1. Top Bar Contract: Exact 3 Zones */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <ShopMasterLogo size={28} />
            <span className="text-lg font-bold tracking-tight text-slate-900">ShopPOS</span>
          </a>

          {/* Zone 2: 4 Single-line Bangla Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#features" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              সুবিধাসমূহ
            </a>
            <a href="#workflow" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              কাজের ধরন
            </a>
            <a href="#pricing" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              প্যাকেজ
            </a>
            <a href="#demo-request" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              যোগাযোগ
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={onGoToLogin}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0052FF] hover:bg-blue-700 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>লগইন করুন</span>
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* 2. Hero Section with Framed Product Screenshot */}
        <section className="bg-slate-50/70 border-b border-slate-200/80">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
              {/* Left Column: Bangla Value Proposition */}
              <div className="lg:col-span-5 flex flex-col justify-center">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0052FF]">
                  <Cloud className="w-4 h-4 shrink-0" />
                  <span>ক্লাউড ও অফলাইন POS সফটওয়্যার</span>
                </div>

                <h1 className="mt-3 text-[clamp(2.1rem,3.6vw,3.15rem)] font-bold tracking-tight text-slate-900 leading-[1.16] [text-wrap:balance]">
                  দোকানের বিক্রি, বাকি ও লাভের হিসাব — এক মিনিটেই
                </h1>

                <p className="mt-4 text-[15px] sm:text-base text-slate-600 leading-relaxed max-w-xl">
                  মুদি, ফার্মেসি, ফ্যাশন কিংবা ইলেকট্রনিক্স দোকানের প্রতিদিনের বিলিং, ডিজিটাল বাকি খাতা এবং নিখুঁত লাভ-ক্ষতি পরিচালনা করুন মোবাইল বা কম্পিউটার থেকেই।
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3.5">
                  <a
                    href="#demo-request"
                    className="px-5 py-3 bg-[#0052FF] hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>ফ্রি ডেমো ও অ্যাকাউন্ট নিন</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>

                  <button
                    type="button"
                    onClick={onGoToLogin}
                    className="px-4 py-3 text-sm font-semibold text-slate-700 hover:text-[#0052FF] bg-white border border-slate-200 hover:border-blue-300 rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4 text-[#0052FF]" />
                    <span>লগইন করুন</span>
                  </button>
                </div>

                {/* Key Highlights with Icons */}
                <div className="mt-8 pt-6 border-t border-slate-200/80 grid grid-cols-3 gap-3">
                  <div className="flex items-start gap-2">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">৩ সেকেন্ডে</p>
                      <p className="text-[11px] text-slate-500">দ্রুত ক্যাশমেমো</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0">
                      <WifiOff className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">অফলাইন মোড</p>
                      <p className="text-[11px] text-slate-500">নেট ছাড়াই বিক্রি</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900">মাসিক ৳০</p>
                      <p className="text-[11px] text-slate-500">ফ্রি প্ল্যান শুরু</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Clean Software Screenshot & Device Showcase */}
              <div className="lg:col-span-7 flex flex-col">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm flex-1 flex flex-col overflow-hidden">
                  {/* Screen Frame Header */}
                  <div className="px-4 py-3 border-b border-slate-100 bg-white flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 min-w-0">
                      <MonitorSmartphone className="w-4 h-4 text-[#0052FF] shrink-0" />
                      <span className="truncate">ShopPOS ডেস্কটপ ও মোবাইল ড্যাশবোর্ড</span>
                    </div>
                    <div className="hidden sm:flex items-center gap-3 text-slate-400 shrink-0">
                      <Receipt className="w-4 h-4 text-slate-500" />
                      <BookOpenCheck className="w-4 h-4 text-slate-500" />
                      <TrendingUp className="w-4 h-4 text-slate-500" />
                      <ScanBarcode className="w-4 h-4 text-slate-500" />
                    </div>
                  </div>

                  {/* Product Screenshot Container */}
                  <div className="relative flex-1 min-h-[240px] sm:min-h-[320px] bg-white overflow-hidden">
                    {!heroImgFailed ? (
                      <img
                        src="/assets/aistudio/Modern_ShopPOS_Retail_Counter_Setup_8fc32f6c.png"
                        alt="ShopPOS আধুনিক রিটেইল কাউন্টার সেটআপ — ডেস্কটপ ও মোবাইল POS, থার্মাল রসিদ প্রিন্টার এবং বারকোড স্ক্যানার"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="w-full h-full lg:h-full object-cover object-center block"
                      />
                    ) : (
                      <div className="w-full h-full min-h-[320px] bg-gradient-to-br from-blue-50 via-white to-slate-100 flex flex-col items-center justify-center p-8 text-center">
                        <div className="w-16 h-16 rounded-2xl bg-blue-100 text-[#0052FF] flex items-center justify-center mb-3">
                          <MonitorSmartphone className="w-8 h-8" />
                        </div>
                        <p className="text-base font-bold text-slate-900">ShopPOS ক্লাউড ও অফলাইন POS স্ক্রিন</p>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm">
                          কম্পিউটার, ট্যাব ও স্মার্টফোন — সব ডিভাইসে এক সাথে বিলিং, বাকি খাতা ও রিপোর্ট।
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Screenshot Caption Bar */}
                  <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-slate-600">
                    <div className="flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">ক্যাশমেমো প্রিন্ট</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <BookOpenCheck className="w-4 h-4 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">বাকি খাতা</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">লাভ-ক্ষতি গ্রাফ</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <ScanBarcode className="w-4 h-4 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">বারকোড স্ক্যানিং</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Supported Store Categories Icon Strip */}
        <section className="bg-white border-b border-slate-200/70 py-6">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
              {SHOP_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                return (
                  <div
                    key={cat.label}
                    className="flex items-center gap-3 p-3 rounded-xl border border-slate-200/80 bg-slate-50/40"
                  >
                    <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0">
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <span className="text-xs sm:text-sm font-semibold text-slate-800 leading-tight">
                      {cat.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. Asymmetric Bento Capabilities with Rich Icons */}
        <section id="features" className="py-14 sm:py-18 max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0052FF]">
              <LayoutGrid className="w-4 h-4" />
              <span>মূল সুবিধাসমূহ</span>
            </div>
            <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
              দোকানের প্রতিদিনের আসল কাজের জন্য তৈরি
            </h2>
          </div>

          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* Capability 01 */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-4">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#0052FF] flex items-center justify-center">
                    <WifiOff className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">01.</span>
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">
                  দ্রুত POS বিলিং ও অফলাইন মোড
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed max-w-xl">
                  ইন্টারনেট চলে গেলেও দোকানের বিক্রি থামবে না। অফলাইনেই ক্যাশমেমো প্রিন্ট করুন—সংযোগ ফিরলে সব বিক্রি স্বয়ংক্রিয়ভাবে ক্লাউডে সিঙ্ক হয়ে যাবে।
                </p>
              </div>
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Keyboard className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>কীবোর্ড শর্টকাট ও টাচ সাপোর্ট</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-slate-800">
                  <Clock className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>৩ সেকেন্ড / বিল</span>
                </span>
              </div>
            </div>

            {/* Capability 02 */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-4">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#0052FF] flex items-center justify-center">
                    <BookOpenCheck className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">02.</span>
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">
                  ডিজিটাল বাকি খাতা ও লেজার
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  কাস্টমারের নাম ও মোবাইল নম্বর দিয়ে বাকি বিক্রি এবং কিস্তি জমা রাখার স্বয়ংক্রিয় হিসাব। কাগজের খাতা হারানোর আর ভয় নেই।
                </p>
              </div>
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>তাৎক্ষণিক বকেয়া ব্যালেন্স</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-slate-800">
                  <Wallet className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>১০০% স্বচ্ছ লেজার</span>
                </span>
              </div>
            </div>

            {/* Capability 03 */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-4">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#0052FF] flex items-center justify-center">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">03.</span>
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">
                  নিখুঁত লাভ-ক্ষতি ও স্টক সতর্কতা
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  ক্রয়মূল্য, ডিসকাউন্ট ও রিটার্ন বাদ দিয়ে প্রকৃত নিট লাভ দেখুন। কোন পণ্যের স্টক কমছে তা সাথে সাথেই নোটিফিকেশনে জানুন।
                </p>
              </div>
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>এক্সেল রিপোর্ট ডাউনলোড</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-slate-800">
                  <PackageCheck className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>দৈনিক ও মাসিক</span>
                </span>
              </div>
            </div>

            {/* Capability 04 */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-4">
                  <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#0052FF] flex items-center justify-center">
                    <Printer className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">04.</span>
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">
                  থার্মাল ক্যাশমেমো ও বারকোড স্ক্যানার
                </h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed max-w-xl">
                  ৫৮মিমি, ৮০মিমি থার্মাল প্রিন্টার কিংবা A4 সাইজে দোকানের নামসহ পরিচ্ছন্ন মেমো প্রিন্ট করুন। মোবাইল ক্যামেরা বা ইউএসবি স্ক্যানার দিয়ে বারকোড পড়ুন।
                </p>
              </div>
              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>৫৮মিমি · ৮০মিমি · A4 প্রিন্ট</span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-slate-800">
                  <QrCode className="w-3.5 h-3.5 text-[#0052FF]" />
                  <span>বারকোড লেবেলসহ</span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Store Counter Visual + Proof Metrics & Testimonials */}
        <section id="workflow" className="py-14 sm:py-16 bg-slate-50/70 border-y border-slate-200/70">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            {/* Photo + Key Proof Metrics Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
              <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-slate-200 bg-white">
                {!counterImgFailed ? (
                  <img
                    src={shopCounterPhoto}
                    alt="আধুনিক দোকানের কাউন্টারে ট্যাবলেট POS ও থার্মাল প্রিন্টার ব্যবহার"
                    referrerPolicy="no-referrer"
                    onError={() => setCounterImgFailed(true)}
                    className="w-full h-full min-h-[240px] lg:h-full object-cover block"
                  />
                ) : (
                  <div className="w-full h-full min-h-[260px] bg-gradient-to-br from-blue-50 to-slate-100 flex flex-col items-center justify-center p-8 text-center">
                    <Store className="w-10 h-10 text-[#0052FF] mb-2" />
                    <p className="text-sm font-bold text-slate-900">সকল ধরনের খুচরা দোকানের কাউন্টারের জন্য উপযোগী</p>
                  </div>
                )}
              </div>

              <div className="lg:col-span-6 flex flex-col justify-between gap-4">
                {[
                  {
                    icon: Zap,
                    metric: '৩ সেকেন্ডে রসিদ',
                    desc: 'ভিড়ের সময়েও দ্রুত পণ্য সার্চ ও থার্মাল ক্যাশমেমো প্রিন্ট',
                  },
                  {
                    icon: WifiOff,
                    metric: '১০০% অফলাইন সাপোর্ট',
                    desc: 'ইন্টারনেট বা ওয়াইফাই না থাকলেও বিক্রি জমা থাকে ও পরে সিঙ্ক হয়',
                  },
                  {
                    icon: Calculator,
                    metric: '০% হিসাব গরমিল',
                    desc: 'নগদ বিক্রি, বাকি জমা ও স্টকের প্রতিটি টাকা স্বয়ংক্রিয়ভাবে মেলে',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.metric}
                      className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start gap-4 flex-1"
                    >
                      <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
                          {item.metric}
                        </p>
                        <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                          {item.desc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Shop Owner Testimonials */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              {[
                {
                  quote:
                    'আগে দিন শেষে ২ ঘণ্টা বসে খাতা মেলাতে হতো। এখন ShopPOS-এ প্রতিদিনের বিক্রি আর বাকি এক ক্লিকেই দেখতে পাই।',
                  name: 'রফিকুল ইসলাম',
                  shop: 'বিসমিল্লাহ জেনারেল স্টোর · ঢাকা',
                },
                {
                  quote:
                    'নেট না থাকলেও কাস্টমারকে ৮০মিমি রসিদ দিয়ে দিই, আর কোন ওষুধের স্টক শেষ হচ্ছে সেটাও নোটিফিকেশনে চলে আসে।',
                  name: 'তানভীর আহমেদ',
                  shop: 'সেবা ফার্মেসি · চট্টগ্রাম',
                },
                {
                  quote:
                    'আগের সফটওয়্যারে মাসিক খরচ বেশি ছিল। এখানে ৳৩৯৯-এ বারকোড প্রিন্ট আর লাভ-ক্ষতি এক্সেল রিপোর্ট সব পেয়েছি।',
                  name: 'নুসরাত জাহান',
                  shop: 'ট্রেন্ডস ফ্যাশন হাউস · সিলেট',
                },
              ].map((item) => (
                <div
                  key={item.name}
                  className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#0052FF] flex items-center justify-center">
                      <Quote className="w-4 h-4" />
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed">“{item.quote}”</p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4 text-[#0052FF]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                        <span className="truncate">{item.shop}</span>
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Transparent Plans */}
        <section id="pricing" className="py-14 sm:py-18 max-w-6xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0052FF]">
              <CreditCard className="w-4 h-4" />
              <span>স্বচ্ছ প্যাকেজ</span>
            </div>
            <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
              আপনার দোকানের আকার অনুযায়ী সহজ প্ল্যান
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              ফ্রি প্ল্যান দিয়ে শুরু করুন, প্রয়োজন বাড়লে যেকোনো সময় স্ট্যান্ডার্ড প্ল্যানে আপগ্রেড করুন।
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5 max-w-4xl">
            {/* Free Plan */}
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Free প্ল্যান</h3>
                      <p className="text-xs text-slate-500 mt-0.5">ছোট বা নতুন দোকানের জন্য</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                      ৳{freePlan?.price ?? 0}
                    </span>
                    <span className="text-xs text-slate-500"> / মাস</span>
                  </div>
                </div>

                <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>সম্পূর্ণ POS বিলিং ও ক্যাশমেমো প্রিন্ট</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>সর্বোচ্চ {freePlan?.limits?.products ?? 120}টি পণ্য ও স্টক পরিচালনা</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>মাসে {freePlan?.limits?.monthlySales ?? 360}টি বিক্রি ও {freePlan?.limits?.customers ?? 30} জন বাকি কাস্টমার</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>{freePlan?.limits?.retentionDays ?? 60} দিনের বিস্তারিত ও স্থায়ী মাসিক সামারি</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleSelectPlanForDemo('free')}
                className="w-full py-2.5 px-4 border border-slate-300 hover:border-slate-900 text-slate-900 text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <span>ফ্রি প্ল্যানের ডেমো নিন</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Standard Plan */}
            <div className="bg-white border-2 border-[#0052FF] rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0">
                      <Crown className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">Standard প্ল্যান</h3>
                      <p className="text-xs text-[#0052FF] font-semibold mt-0.5">সবচেয়ে জনপ্রিয়</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                      ৳{standardPlan?.price ?? 399}
                    </span>
                    <span className="text-xs text-slate-500"> / মাস</span>
                  </div>
                </div>

                <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>আনলিমিটেড মাসিক বিক্রি ও {standardPlan?.limits?.products ?? 500}টি পণ্য</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>{standardPlan?.limits?.customers ?? 300} জন বাকি কাস্টমার ও {standardPlan?.limits?.retentionDays ?? 150} দিনের ইতিহাস</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>লাভ-ক্ষতি বিশ্লেষণ ও রঙিন এক্সেল রিপোর্ট ডাউনলোড</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span>বারকোড লেবেল প্রিন্টিং ও প্রাইওরিটি সাপোর্ট</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleSelectPlanForDemo('standard')}
                className="w-full py-2.5 px-4 bg-[#0052FF] hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <span>স্ট্যান্ডার্ড প্ল্যান নিন</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* 6. Primary Conversion Form (WhatsApp / Phone Demo & Account Request) */}
        <section id="demo-request" className="py-14 sm:py-18 bg-slate-50/70 border-t border-slate-200/80">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Info & Direct WhatsApp/Call */}
              <div className="lg:col-span-5 space-y-5">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0052FF]">
                    <Headset className="w-4 h-4" />
                    <span>সরাসরি সেটআপ সহায়তা</span>
                  </div>
                  <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                    ১৫ মিনিটে আপনার দোকানের জন্য সেটআপ
                  </h2>
                  <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                    ফর্মটি পূরণ করলে আমাদের টিম আপনার দোকানের নামে অ্যাকাউন্ট তৈরি করে WhatsApp বা ফোনে লগইন তথ্য ও ডেমো দিয়ে দেবে।
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 space-y-2.5">
                  <a
                    href={directWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>WhatsApp: <span className="font-mono tabular-nums">{supportPhone}</span></span>
                  </a>

                  <a
                    href={`tel:+${cleanDigitsPhone}`}
                    className="w-full py-2.5 px-4 border border-slate-200 hover:border-slate-300 text-slate-800 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <PhoneCall className="w-4 h-4 text-[#0052FF]" />
                    <span className="font-mono tabular-nums">{supportPhone}</span>
                  </a>

                  <a
                    href={`mailto:${supportEmail}`}
                    className="w-full py-2.5 px-4 border border-slate-200 hover:border-slate-300 text-slate-700 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Mail className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span className="truncate">{supportEmail}</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#0052FF]" />
                    <span>সকাল ৯টা – রাত ১০টা সাপোর্ট</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0052FF]" />
                    <span>বিনামূল্যে ট্রেনিং</span>
                  </span>
                </div>
              </div>

              {/* Right Validated Form */}
              <div className="lg:col-span-7">
                {submittedResult ? (
                  <div className="p-6 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-4">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          ধন্যবাদ! আপনার রিকোয়েস্ট জমা হয়েছে
                        </h3>
                        <p className="text-sm text-slate-600 mt-1">
                          দোকান: <strong>{submittedResult.shopName}</strong> · রেফারেন্স:{' '}
                          <span className="font-mono tabular-nums font-semibold">#{submittedResult.referenceId}</span>
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          আরও দ্রুত অ্যাকাউন্ট চালু করতে নিচের বাটনে ক্লিক করে WhatsApp-এ কনফার্ম করুন।
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <a
                        href={submittedResult.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>WhatsApp-এ পাঠান</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setSubmittedResult(null)}
                        className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        আরেকটি অনুরোধ পাঠান
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitDemoRequest} className="space-y-4">
                    {formError && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="demo-shop-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          দোকানের নাম
                        </label>
                        <div className="relative">
                          <Store className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="demo-shop-name"
                            type="text"
                            required
                            value={shopName}
                            onChange={(e) => setShopName(e.target.value)}
                            placeholder="যেমন: মায়ের দোয়া স্টোর"
                            className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="demo-owner-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          মোবাইল নম্বর (WhatsApp)
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="demo-owner-phone"
                            type="tel"
                            required
                            value={ownerPhone}
                            onChange={(e) => setOwnerPhone(e.target.value)}
                            placeholder="017XXXXXXXX"
                            className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 font-mono tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="demo-store-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
                          দোকানের ধরন
                        </label>
                        <div className="relative">
                          <ShoppingBasket className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <select
                            id="demo-store-type"
                            value={storeType}
                            onChange={(e) => setStoreType(e.target.value)}
                            className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                          >
                            {STORE_TYPE_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                          পছন্দের প্যাকেজ
                        </span>
                        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                          <button
                            type="button"
                            onClick={() => setPreferredPlan('free')}
                            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                              preferredPlan === 'free'
                                ? 'bg-white text-slate-900 shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <Store className="w-3.5 h-3.5" />
                            <span>Free (৳০)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreferredPlan('standard')}
                            className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                              preferredPlan === 'standard'
                                ? 'bg-white text-[#0052FF] shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <Crown className="w-3.5 h-3.5" />
                            <span>Standard (৳৩৯৯)</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={formSubmitting}
                      className="w-full py-3 px-5 bg-[#0052FF] hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>{formSubmitting ? 'পাঠানো হচ্ছে...' : 'ফ্রি ডেমো ও অ্যাকাউন্ট রিকোয়েস্ট পাঠান'}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 7. Quiet Footer */}
      <footer className="bg-white border-t border-slate-200/80 py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <ShopMasterLogo size={20} />
            <span>ShopPOS</span>
          </div>

          <div className="flex items-center gap-5 flex-wrap justify-center">
            <a href="#features" className="hover:text-slate-900 transition-colors">
              সুবিধাসমূহ
            </a>
            <a href="#pricing" className="hover:text-slate-900 transition-colors">
              প্যাকেজ
            </a>
            <a
              href={`mailto:${supportEmail}`}
              className="hover:text-slate-900 transition-colors inline-flex items-center gap-1"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{supportEmail}</span>
            </a>
            <button
              type="button"
              onClick={onGoToLogin}
              className="hover:text-[#0052FF] font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>লগইন করুন</span>
            </button>
          </div>

          <p className="font-mono tabular-nums">© ২০২৬ ShopPOS</p>
        </div>
      </footer>
    </div>
  );
};
