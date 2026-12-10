import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Minus,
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
  Clock,
  Printer,
  Crown,
  Headset,
  Send,
  RotateCcw,
  ChevronDown,
  HelpCircle,
  X,
  BadgeCheck,
  Wallet,
} from 'lucide-react';
import { ShopMasterLogo } from '../components/ShopMasterLogo';
import { api } from '../services/api';
import { PricingPlan } from '../types';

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

function getFaqItems(supportPhone: string, standardPrice: number) {
  return [
    {
      question: 'দোকানে ইন্টারনেট না থাকলে কি বিক্রি ও ক্যাশমেমো প্রিন্ট করা যাবে?',
      answer:
        'হ্যাঁ। ShopPOS-এ বিল্ট-ইন অফলাইন মোড রয়েছে। ইন্টারনেট না থাকলেও স্বাভাবিকভাবে বিক্রি, বাকি হিসাব এবং থার্মাল ক্যাশমেমো প্রিন্ট করা যায়। সংযোগ ফিরলে সব তথ্য স্বয়ংক্রিয়ভাবে ক্লাউডে সেভ হয়ে যাবে।',
    },
    {
      question: 'Free প্ল্যান কি আসলেই ফ্রি? কতদিন ব্যবহার করা যাবে?',
      answer:
        'হ্যাঁ, Free প্ল্যানের মাসিক ফি ৳০ এবং এটি ছোট দোকানের জন্য আজীবন ফ্রি। কোনো ক্রেডিট কার্ড ছাড়াই সর্বোচ্চ ১২০টি পণ্য, মাসে ৩৬০টি বিক্রি ও ৩০ জন বাকি কাস্টমার পরিচালনা করতে পারবেন।',
    },
    {
      question: 'Standard প্ল্যান নেওয়ার পর ৭ দিনের মধ্যে রিফান্ড পাব কীভাবে?',
      answer:
        `Standard প্ল্যান (৳${standardPrice}/মাস) চালুর ৭ ক্যালেন্ডার দিনের মধ্যে সফটওয়্যার আপনার দোকানের উপযোগী মনে না হলে WhatsApp (${supportPhone}) বা ইমেইলে দোকানের নাম, মোবাইল নম্বর ও TrxID পাঠিয়ে ক্লেইম করুন। ২৪ ঘণ্টার মধ্যে যাচাই করে ২–৩ কার্যদিবসে ১০০% টাকা ফেরত দেওয়া হবে।`,
    },
    {
      question: 'মোবাইল, ট্যাবলেট এবং কম্পিউটার — সব ডিভাইসে কি চলবে?',
      answer:
        'হ্যাঁ। অ্যান্ড্রয়েড মোবাইল, ট্যাবলেট, ল্যাপটপ কিংবা ডেস্কটপ ব্রাউজার — সব ডিভাইসেই চলবে এবং PWA অ্যাপ হিসেবে হোম স্ক্রিনেও ইনস্টল করা যাবে।',
    },
    {
      question: 'থার্মাল প্রিন্টার (৫৮মিমি / ৮০মিমি) ও বারকোড স্ক্যানার কি সাপোর্ট করে?',
      answer:
        'হ্যাঁ, ৫৮মিমি, ৮০মিমি থার্মাল প্রিন্টার ও A4 প্রিন্টার সাপোর্ট করে। পাশাপাশি ইউএসবি/ব্লুটুথ বারকোড স্ক্যানার এবং মোবাইল ক্যামেরা দিয়েই বারকোড স্ক্যান করা যায়।',
    },
    {
      question: 'মাসিক পেমেন্ট কীভাবে করব এবং অ্যাকাউন্ট কীভাবে চালু হয়?',
      answer:
        'ফর্ম পূরণ করে বা WhatsApp-এ জানালে আমাদের টিম আপনার দোকানের অ্যাকাউন্ট তৈরি করে লগইন তথ্য পাঠিয়ে দেবে। মাসিক বিল আপাতত bKash (01991725107)-এ পরিশোধ করা যায়; অন্যান্য পেমেন্ট অ্যাকাউন্ট সাময়িকভাবে বন্ধ আছে।',
    },
  ];
}

const VISITOR_ID_STORAGE_KEY = 'shoppos_visitor_id';
const SESSION_ID_STORAGE_KEY = 'shoppos_session_id';
const LANDING_ATTR_STORAGE_KEY = 'shoppos_landing_attr';

interface CachedLandingAttribution {
  landingPath: string;
  referrer: string;
  referrerHost: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string;
}

function generateTrackingToken(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`.slice(0, 48);
    }
  } catch {}
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) return existing;
    const created = generateTrackingToken('v');
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateTrackingToken('v');
  }
}

function getOrCreateSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) return existing;
    const created = generateTrackingToken('s');
    sessionStorage.setItem(SESSION_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateTrackingToken('s');
  }
}

function getOrInitLandingAttribution(): CachedLandingAttribution {
  const empty: CachedLandingAttribution = {
    landingPath: '/',
    referrer: '',
    referrerHost: 'Direct',
    utmSource: '',
    utmMedium: '',
    utmCampaign: '',
    utmContent: '',
  };
  if (typeof window === 'undefined') return empty;

  try {
    const params = new URLSearchParams(window.location.search || '');
    const urlUtmSource = (params.get('utm_source') || '').trim().slice(0, 80);
    const urlUtmMedium = (params.get('utm_medium') || '').trim().slice(0, 80);
    const urlUtmCampaign = (params.get('utm_campaign') || '').trim().slice(0, 80);
    const urlUtmContent = (params.get('utm_content') || '').trim().slice(0, 80);

    const rawCached = sessionStorage.getItem(LANDING_ATTR_STORAGE_KEY);
    if (rawCached && !urlUtmSource && !urlUtmCampaign) {
      const parsed = JSON.parse(rawCached);
      if (parsed && typeof parsed === 'object') {
        return {
          landingPath: String(parsed.landingPath || '/'),
          referrer: String(parsed.referrer || ''),
          referrerHost: String(parsed.referrerHost || 'Direct'),
          utmSource: String(parsed.utmSource || ''),
          utmMedium: String(parsed.utmMedium || ''),
          utmCampaign: String(parsed.utmCampaign || ''),
          utmContent: String(parsed.utmContent || ''),
        };
      }
    }

    const rawRef = (document.referrer || '').trim().slice(0, 500);
    let referrerHost = 'Direct';
    if (rawRef) {
      try {
        const refUrl = new URL(rawRef);
        const currentHost = window.location.hostname.replace(/^www\./i, '').toLowerCase();
        const refHost = refUrl.hostname.replace(/^www\./i, '').toLowerCase();
        if (refHost && refHost !== currentHost) {
          referrerHost = refHost.slice(0, 100);
        }
      } catch {
        referrerHost = 'Direct';
      }
    }

    const computed: CachedLandingAttribution = {
      landingPath: `${window.location.pathname || '/'}${window.location.search || ''}`.slice(0, 200) || '/',
      referrer: rawRef,
      referrerHost,
      utmSource: urlUtmSource,
      utmMedium: urlUtmMedium,
      utmCampaign: urlUtmCampaign,
      utmContent: urlUtmContent,
    };
    sessionStorage.setItem(LANDING_ATTR_STORAGE_KEY, JSON.stringify(computed));
    return computed;
  } catch {
    return empty;
  }
}

export const LandingScreen: React.FC<LandingScreenProps> = ({ onGoToLogin }) => {
  const [supportPhone, setSupportPhone] = useState('01915647290');
  const [supportEmail, setSupportEmail] = useState('zumooflex.official@gmail.com');
  const [plans, setPlans] = useState<PricingPlan[]>([]);

  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [refundModalOpen, setRefundModalOpen] = useState(false);

  // Demo & Account Request Form state
  const [shopName, setShopName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [storeType, setStoreType] = useState(STORE_TYPE_OPTIONS[0]);
  const [preferredPlan, setPreferredPlan] = useState<'free' | 'standard'>('free');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    referenceId: string;
    whatsappUrl: string;
    shopName: string;
    planLabel: string;
    alreadyPending?: boolean;
  } | null>(null);

  const visitorIdRef = useRef<string>(getOrCreateVisitorId());
  const sessionIdRef = useRef<string>(getOrCreateSessionId());
  const landingAttrRef = useRef<CachedLandingAttribution>(getOrInitLandingAttribution());
  const sessionStartMsRef = useRef<number>(Date.now());
  const maxScrollRef = useRef<number>(0);
  const initialTrackedRef = useRef<boolean>(false);
  const engagedSentRef = useRef<boolean>(false);
  const lastExitBeaconMsRef = useRef<number>(0);
  const lastExitStateRef = useRef<{ duration: number; scroll: number; plan: string } | null>(null);
  const preferredPlanRef = useRef<'free' | 'standard'>(preferredPlan);

  useEffect(() => {
    preferredPlanRef.current = preferredPlan;
  }, [preferredPlan]);

  const sendVisitorTrack = useCallback(
    (
      actionType: string,
      options?: { label?: string; planInterest?: 'free' | 'standard'; useBeacon?: boolean }
    ) => {
      const attr = landingAttrRef.current;
      const durationSeconds = Math.max(0, Math.round((Date.now() - sessionStartMsRef.current) / 1000));
      const scrollPercent = Math.max(0, Math.min(100, Math.round(maxScrollRef.current)));

      let screenResolution = '';
      let language = '';
      let timezone = '';
      try {
        if (typeof window !== 'undefined' && window.screen) {
          screenResolution = `${window.screen.width}x${window.screen.height}`;
        }
        if (typeof navigator !== 'undefined') {
          language = navigator.language || '';
        }
        timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      } catch {}

      api.trackPublicVisitor(
        {
          visitorId: visitorIdRef.current,
          sessionId: sessionIdRef.current,
          landingPath: attr.landingPath,
          referrer: attr.referrer,
          utmSource: attr.utmSource || undefined,
          utmMedium: attr.utmMedium || undefined,
          utmCampaign: attr.utmCampaign || undefined,
          utmContent: attr.utmContent || undefined,
          screenResolution: screenResolution || undefined,
          language: language || undefined,
          timezone: timezone || undefined,
          scrollPercent,
          durationSeconds,
          selectedPlanInterest: options?.planInterest,
          actionType,
          actionLabel: options?.label,
        },
        Boolean(options?.useBeacon)
      );
    },
    []
  );

  useEffect(() => {
    if (!refundModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRefundModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [refundModalOpen]);

  useEffect(() => {
    if (!initialTrackedRef.current) {
      initialTrackedRef.current = true;
      sendVisitorTrack('page_view', { label: 'Landing Page Loaded' });
    }

    const computeScrollPercent = () => {
      try {
        const doc = document.documentElement;
        const totalHeight = Math.max(doc.scrollHeight, document.body?.scrollHeight || 0);
        const viewportH = window.innerHeight || doc.clientHeight || 0;
        const scrollable = totalHeight - viewportH;
        const pct = scrollable <= 0 ? 100 : ((window.scrollY || doc.scrollTop || 0) / scrollable) * 100;
        if (pct > maxScrollRef.current) {
          maxScrollRef.current = Math.min(100, Math.max(0, pct));
        }
      } catch {}
    };

    computeScrollPercent();
    window.addEventListener('scroll', computeScrollPercent, { passive: true });

    const engageTimer = window.setTimeout(() => {
      if (!engagedSentRef.current) {
        engagedSentRef.current = true;
        computeScrollPercent();
        sendVisitorTrack('engagement', { label: 'Active 15s' });
      }
    }, 15000);

    const flushExit = () => {
      const now = Date.now();
      if (now - lastExitBeaconMsRef.current < 400) return;
      computeScrollPercent();
      const durationSeconds = Math.max(0, Math.round((now - sessionStartMsRef.current) / 1000));
      const scrollPercent = Math.max(0, Math.min(100, Math.round(maxScrollRef.current)));
      const currentPlan = preferredPlanRef.current;
      const prev = lastExitStateRef.current;
      if (
        prev &&
        durationSeconds - prev.duration < 2 &&
        scrollPercent <= prev.scroll &&
        currentPlan === prev.plan
      ) {
        return;
      }
      lastExitBeaconMsRef.current = now;
      lastExitStateRef.current = { duration: durationSeconds, scroll: scrollPercent, plan: currentPlan };
      sendVisitorTrack('page_exit', {
        useBeacon: true,
        planInterest: currentPlan,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushExit();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushExit);

    return () => {
      window.clearTimeout(engageTimer);
      window.removeEventListener('scroll', computeScrollPercent);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushExit);
    };
  }, [sendVisitorTrack]);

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

  const pricingDisplayCards = useMemo(() => {
    const freeLimits = freePlan?.limits;
    const stdLimits = standardPlan?.limits;
    return [
      {
        key: 'free' as const,
        name: 'Free',
        tag: 'Starter',
        description: 'দৈনন্দিন বিক্রি ও বাকি খাতার জন্য প্রয়োজনীয় POS',
        price: freePlan?.price ?? 0,
        subNote: 'কোনো মাসিক চার্জ বা কার্ড ছাড়াই শুরু করুন',
        isStandard: false,
        ctaLabel: 'ফ্রি অ্যাকাউন্ট রিকোয়েস্ট করুন',
        features: [
          { key: 'pos_register', label: 'সম্পূর্ণ POS বিলিং ও ক্যাশমেমো প্রিন্ট', included: true },
          { key: 'products_limit', label: `সর্বোচ্চ ${freeLimits?.products ?? 120}টি পণ্য`, included: true },
          { key: 'monthly_sales_limit', label: `মাসে সর্বোচ্চ ${freeLimits?.monthlySales ?? 360}টি বিক্রি`, included: true },
          { key: 'customers_limit', label: `সর্বোচ্চ ${freeLimits?.customers ?? 30} জন কাস্টমার (বাকি ও খাতা)`, included: true },
          { key: 'retention_days', label: `${freeLimits?.retentionDays ?? 60} দিনের বিস্তারিত ও স্থায়ী মাসিক সামারি`, included: true },
          { key: 'barcode_printing', label: 'বারকোড প্রিন্টিং', included: false },
          { key: 'profit_analytics', label: 'লাভ-ক্ষতি বিশ্লেষণ (Profit Analytics)', included: false },
          { key: 'priority_support', label: 'প্রাইওরিটি সাপোর্ট', included: false },
        ],
      },
      {
        key: 'standard' as const,
        name: 'Standard',
        tag: 'Recommended',
        description: 'আনলিমিটেড বিক্রি ও লাভ-ক্ষতি বিশ্লেষণের জন্য',
        price: standardPlan?.price ?? 399,
        subNote: '৩ মাসে ৳১০০ · ৬ মাসে ৳৩০০ · ১২ মাসে ৳৭০০ ছাড়',
        isStandard: true,
        ctaLabel: 'Standard প্ল্যান নিন',
        features: [
          { key: 'pos_register', label: 'সম্পূর্ণ POS বিলিং ও ক্যাশমেমো প্রিন্ট', included: true },
          { key: 'products_limit', label: `সর্বোচ্চ ${stdLimits?.products ?? 500}টি পণ্য`, included: true },
          { key: 'monthly_sales_limit', label: 'আনলিমিটেড মাসিক বিক্রি', included: true },
          { key: 'customers_limit', label: `সর্বোচ্চ ${stdLimits?.customers ?? 300} জন কাস্টমার (বাকি ও খাতা)`, included: true },
          { key: 'retention_days', label: `${stdLimits?.retentionDays ?? 150} দিনের বিস্তারিত ও স্থায়ী মাসিক সামারি`, included: true },
          { key: 'barcode_printing', label: 'বারকোড প্রিন্টিং', included: true },
          { key: 'profit_analytics', label: 'লাভ-ক্ষতি বিশ্লেষণ (Profit Analytics)', included: true },
          { key: 'priority_support', label: 'প্রাইওরিটি সাপোর্ট', included: true },
        ],
      },
    ];
  }, [freePlan, standardPlan]);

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
    setFormError(null);
    sendVisitorTrack(planKey === 'standard' ? 'selected_plan_standard' : 'selected_plan_free', {
      label: `Pricing CTA (${planKey})`,
      planInterest: planKey,
    });
    const el = document.getElementById('demo-request');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const normalizeLandingPhone = (raw: string): string => {
    const banglaDigits: Record<string, string> = {
      '০': '0',
      '১': '1',
      '২': '2',
      '৩': '3',
      '৪': '4',
      '৫': '5',
      '৬': '6',
      '৭': '7',
      '৮': '8',
      '৯': '9',
    };
    const ascii = raw.replace(/[০-৯]/g, (ch) => banglaDigits[ch] ?? ch);
    const cleaned = ascii.trim().replace(/[\s\-()]/g, '').replace(/^\+?88/, '');
    if (/^1[3-9]\d{8}$/.test(cleaned)) return `0${cleaned}`;
    return cleaned;
  };

  const handleSubmitDemoRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanShop = shopName.trim();
    const normalizedPhone = normalizeLandingPhone(ownerPhone);

    if (cleanShop.length < 2) {
      setFormError('অনুগ্রহ করে আপনার দোকানের নাম লিখুন।');
      return;
    }
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      setFormError('১১ সংখ্যার সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setFormError('ইন্টারনেট সংযোগ নেই। অনলাইন হয়ে আবার চেষ্টা করুন অথবা সরাসরি WhatsApp-এ মেসেজ দিন।');
      return;
    }

    const planLabel = preferredPlan === 'standard'
      ? `Standard (৳${standardPlan?.price ?? 399}/মাস)`
      : 'Free (৳০/মাস)';

    setFormSubmitting(true);
    try {
      const attr = landingAttrRef.current;
      const res = await api.submitPublicDemoRequest({
        shopName: cleanShop,
        ownerPhone: normalizedPhone,
        storeType,
        preferredPlan,
        visitorSessionId: sessionIdRef.current,
        utmSource: attr.utmSource || undefined,
        utmCampaign: attr.utmCampaign || undefined,
        referrerHost: attr.referrerHost || undefined,
      });
      sendVisitorTrack('submitted_demo_request', {
        label: `${cleanShop} (${preferredPlan})`,
        planInterest: preferredPlan,
      });
      setSubmittedResult({
        referenceId: res.referenceId,
        whatsappUrl: res.whatsappUrl,
        shopName: cleanShop,
        planLabel,
        alreadyPending: (res as any).alreadyPending,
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
      {/* 1. Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <ShopMasterLogo size={26} />
            <span className="text-lg font-bold tracking-tight text-slate-900">ShopPOS</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#features" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              সুবিধাসমূহ
            </a>
            <a href="#pricing" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              প্যাকেজ
            </a>
            <a href="#demo-request" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              অ্যাকাউন্ট ফর্ম
            </a>
            <a href="#faq" className="hover:text-[#0052FF] transition-colors whitespace-nowrap shrink-0">
              প্রশ্নোত্তর
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                sendVisitorTrack('clicked_login', { label: 'Header Login', useBeacon: true });
                onGoToLogin();
              }}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0052FF] hover:bg-blue-700 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>লগইন করুন</span>
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* 2. Minimal Hero Section */}
        <section className="bg-slate-50/60 border-b border-slate-200/70">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              {/* Left Column */}
              <div className="lg:col-span-5 flex flex-col justify-center">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0052FF]">
                  <Cloud className="w-4 h-4 shrink-0" />
                  <span>ক্লাউড ও অফলাইন POS সফটওয়্যার</span>
                </div>

                <h1 className="mt-3 text-[clamp(2.1rem,3.6vw,3.1rem)] font-bold tracking-tight text-slate-900 leading-[1.16] [text-wrap:balance]">
                  দোকানের বিক্রি, বাকি ও লাভের হিসাব — এক মিনিটেই
                </h1>

                <p className="mt-4 text-[15px] sm:text-base text-slate-600 leading-relaxed max-w-lg">
                  মুদি, ফার্মেসি, ফ্যাশন কিংবা ইলেকট্রনিক্স দোকানের প্রতিদিনের বিলিং, ডিজিটাল বাকি খাতা ও নিখুঁত লাভ-ক্ষতি পরিচালনা করুন মোবাইল বা কম্পিউটার থেকেই।
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <a
                    href="#demo-request"
                    onClick={() => sendVisitorTrack('clicked_demo_cta', { label: 'Hero Demo CTA' })}
                    className="px-5 py-3 bg-[#0052FF] hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>ফ্রি অ্যাকাউন্ট ও ডেমো নিন</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      sendVisitorTrack('clicked_login', { label: 'Hero Login', useBeacon: true });
                      onGoToLogin();
                    }}
                    className="px-4 py-3 text-sm font-semibold text-slate-700 hover:text-[#0052FF] bg-white border border-slate-200 hover:border-blue-300 rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4 text-[#0052FF]" />
                    <span>লগইন</span>
                  </button>
                </div>

                <div className="mt-8 pt-6 border-t border-slate-200/80 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Zap className="w-3.5 h-3.5 text-[#0052FF]" />
                    <span>৩ সেকেন্ডে ক্যাশমেমো</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <WifiOff className="w-3.5 h-3.5 text-[#0052FF]" />
                    <span>অফলাইন মোড</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      sendVisitorTrack('opened_refund_modal', { label: 'Hero Refund Guarantee' });
                      setRefundModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 font-medium hover:text-[#0052FF] transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0052FF]" />
                    <span>৭ দিন রিফান্ড গ্যারান্টি</span>
                  </button>
                </div>
              </div>

              {/* Right Column: Clean Product Screenshot */}
              <div className="lg:col-span-7 flex flex-col">
                <div className="bg-white rounded-2xl border border-slate-200/90 flex-1 flex flex-col overflow-hidden">
                  <div className="relative flex-1 min-h-[250px] sm:min-h-[340px] bg-white overflow-hidden">
                    {!heroImgFailed ? (
                      <img
                        src="/assets/aistudio/Modern_ShopPOS_Retail_Counter_Setup_8fc32f6c.png"
                        alt="ShopPOS আধুনিক রিটেইল কাউন্টার সেটআপ — ডেস্কটপ ও মোবাইল POS, থার্মাল রসিদ প্রিন্টার এবং বারকোড স্ক্যানার"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="w-full h-full lg:h-full object-cover object-center block"
                      />
                    ) : (
                      <div className="w-full h-full min-h-[340px] bg-gradient-to-br from-blue-50 via-white to-slate-100 flex flex-col items-center justify-center p-8 text-center">
                        <MonitorSmartphone className="w-10 h-10 text-[#0052FF] mb-3" />
                        <p className="text-base font-bold text-slate-900">ShopPOS ক্লাউড ও অফলাইন POS স্ক্রিন</p>
                      </div>
                    )}
                  </div>

                  <div className="px-5 py-3 border-t border-slate-100 bg-white grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-slate-600">
                    <div className="flex items-center gap-2">
                      <Receipt className="w-3.5 h-3.5 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">ক্যাশমেমো প্রিন্ট</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <BookOpenCheck className="w-3.5 h-3.5 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">বাকি খাতা</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-3.5 h-3.5 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">লাভ-ক্ষতি হিসাব</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <ScanBarcode className="w-3.5 h-3.5 text-[#0052FF] shrink-0" />
                      <span className="truncate font-medium">বারকোড স্ক্যানিং</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Minimal Capabilities 2x2 Grid */}
        <section id="features" className="py-16 sm:py-20 max-w-6xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-xl">
              <p className="text-xs font-semibold text-[#0052FF]">মূল সুবিধাসমূহ</p>
              <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                দোকানের প্রতিদিনের কাজের জন্য তৈরি
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              মুদি · ফার্মেসি · ফ্যাশন · মোবাইল · হার্ডওয়্যার
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5">
            {[
              {
                num: '01.',
                icon: WifiOff,
                title: 'দ্রুত POS বিলিং ও অফলাইন মোড',
                desc: 'ইন্টারনেট না থাকলেও বিক্রি থামবে না। অফলাইনেই ক্যাশমেমো প্রিন্ট করুন—সংযোগ ফিরলে সব ডাটা স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।',
              },
              {
                num: '02.',
                icon: BookOpenCheck,
                title: 'ডিজিটাল বাকি খাতা ও লেজার',
                desc: 'কাস্টমারের নাম ও মোবাইল নম্বর দিয়ে বাকি বিক্রি এবং কিস্তি জমা রাখার স্বচ্ছ হিসাব রাখুন এক জায়গায়।',
              },
              {
                num: '03.',
                icon: TrendingUp,
                title: 'নিখুঁত লাভ-ক্ষতি ও স্টক সতর্কতা',
                desc: 'ক্রয়মূল্য ও ডিসকাউন্ট বাদ দিয়ে প্রকৃত নিট লাভ দেখুন। কোন পণ্যের স্টক কমছে তা সাথে সাথেই নোটিফিকেশনে জানুন।',
              },
              {
                num: '04.',
                icon: Printer,
                title: 'থার্মাল প্রিন্ট ও বারকোড স্ক্যানার',
                desc: '৫৮মিমি, ৮০মিমি থার্মাল রসিদ কিংবা A4 মেমো প্রিন্ট করুন এবং মোবাইল ক্যামেরা বা স্ক্যানার দিয়ে বারকোড পড়ুন।',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.num}
                  className="bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-7 flex items-start gap-4"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900">{item.title}</h3>
                      <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">{item.num}</span>
                    </div>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. Minimal Pricing Section (No Comparison Table) */}
        <section id="pricing" className="py-16 sm:py-20 bg-slate-50/60 border-y border-slate-200/70">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#0052FF]">স্বচ্ছ প্যাকেজ</p>
                <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                  সহজ ও সাশ্রয়ী দুটি প্ল্যান
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  ফ্রি প্ল্যান দিয়ে শুরু করুন, প্রয়োজনে যেকোনো সময় স্ট্যান্ডার্ড প্ল্যানে আপগ্রেড করুন।
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  sendVisitorTrack('opened_refund_modal', { label: 'Pricing Refund Guarantee' });
                  setRefundModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>৭ দিনের ১০০% রিফান্ড গ্যারান্টি</span>
              </button>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
              {pricingDisplayCards.map((card) => (
                <div
                  key={card.key}
                  className={`bg-white rounded-xl border p-6 flex flex-col justify-between ${
                    card.isStandard ? 'border-blue-600' : 'border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900">{card.name}</h3>
                      <span
                        className={`text-xs font-medium ${
                          card.isStandard ? 'text-[#0052FF]' : 'text-slate-500'
                        }`}
                      >
                        {card.tag}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500 mt-1">{card.description}</p>

                    <div className="mt-4 pb-4 border-b border-slate-100">
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                          ৳{card.price}
                        </span>
                        <span className="text-xs text-slate-500">/ মাস</span>
                      </div>
                      <p
                        className={`mt-1.5 text-[11px] font-medium ${
                          card.isStandard ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {card.subNote}
                      </p>
                    </div>

                    <ul className="mt-4 space-y-2.5">
                      {card.features.map((feat) => (
                        <li
                          key={feat.key}
                          className={`flex items-center gap-2.5 text-xs ${
                            feat.included ? 'text-slate-700' : 'text-slate-400'
                          }`}
                        >
                          {feat.included ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <Minus className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                          )}
                          <span className={feat.included ? '' : 'line-through decoration-slate-300'}>
                            {feat.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => handleSelectPlanForDemo(card.key)}
                      className={`w-full py-2.5 px-4 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                        card.isStandard
                          ? 'bg-[#0052FF] hover:bg-blue-700 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                      }`}
                    >
                      <span>{card.ctaLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {card.isStandard && (
                      <p className="mt-2.5 text-center text-[11px] text-slate-500">
                        bKash পেমেন্ট চালু (<span className="font-mono tabular-nums">01991725107</span>) · অন্যান্য অ্যাকাউন্ট আপাতত বন্ধ
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Prime Spot Conversion Form (Immediately Below Pricing) */}
        <section id="demo-request" className="py-16 sm:py-20 max-w-5xl mx-auto px-4 sm:px-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Direct Contact */}
            <div className="lg:col-span-5 space-y-5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0052FF]">
                  <Headset className="w-4 h-4" />
                  <span>অ্যাকাউন্ট ও ডেমো রিকোয়েস্ট</span>
                </div>
                <h2 className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                  সহজেই আপনার দোকানের অ্যাকাউন্ট চালু করুন
                </h2>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                  নিচের ফর্মটি পূরণ করুন—আমাদের টিম আপনার দোকানের নামে অ্যাকাউন্ট তৈরি করে WhatsApp বা ফোনে লগইন তথ্য পাঠিয়ে দেবে।
                </p>
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-2.5">
                <a
                  href={directWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => sendVisitorTrack('clicked_whatsapp', { label: 'Demo Direct WhatsApp', useBeacon: true })}
                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>WhatsApp: <span className="font-mono tabular-nums">{supportPhone}</span></span>
                </a>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  <a
                    href={`tel:+${cleanDigitsPhone}`}
                    onClick={() => sendVisitorTrack('clicked_call', { label: 'Demo Direct Phone', useBeacon: true })}
                    className="w-full py-2.5 px-4 border border-slate-200 hover:border-slate-300 text-slate-800 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <PhoneCall className="w-4 h-4 text-[#0052FF]" />
                    <span className="font-mono tabular-nums">{supportPhone}</span>
                  </a>

                  <a
                    href={`mailto:${supportEmail}`}
                    onClick={() => sendVisitorTrack('clicked_email', { label: 'Demo Direct Email', useBeacon: true })}
                    className="w-full py-2.5 px-4 border border-slate-200 hover:border-slate-300 text-slate-700 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Mail className="w-4 h-4 text-[#0052FF] shrink-0" />
                    <span className="truncate">{supportEmail}</span>
                  </a>
                </div>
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
                        {submittedResult.alreadyPending
                          ? 'আপনার পেন্ডিং রিকোয়েস্ট হালনাগাদ হয়েছে'
                          : 'ধন্যবাদ! আপনার রিকোয়েস্ট জমা হয়েছে'}
                      </h3>
                      <p className="text-sm text-slate-600 mt-1">
                        দোকান: <strong>{submittedResult.shopName}</strong> ({submittedResult.planLabel}) · রেফারেন্স:{' '}
                        <span className="font-mono tabular-nums font-semibold">#{submittedResult.referenceId}</span>
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        দ্রুত অ্যাকাউন্ট চালু করতে নিচের বাটনে ক্লিক করে WhatsApp-এ কনফার্ম করুন।
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <a
                      href={submittedResult.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => sendVisitorTrack('clicked_whatsapp', { label: 'Post-Submit WhatsApp', useBeacon: true })}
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
                          onClick={() => {
                            setPreferredPlan('free');
                            sendVisitorTrack('selected_plan_free', { label: 'Form Plan Toggle', planInterest: 'free' });
                          }}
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
                          onClick={() => {
                            setPreferredPlan('standard');
                            sendVisitorTrack('selected_plan_standard', { label: 'Form Plan Toggle', planInterest: 'standard' });
                          }}
                          className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                            preferredPlan === 'standard'
                              ? 'bg-white text-[#0052FF] shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Crown className="w-3.5 h-3.5" />
                          <span>Standard (৳{standardPlan?.price ?? 399})</span>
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
        </section>

        {/* 6. Clean Interactive FAQ Accordion */}
        <section id="faq" className="py-16 sm:py-20 bg-slate-50/60 border-t border-slate-200/70">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-4 space-y-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0052FF]">
                <HelpCircle className="w-4 h-4" />
                <span>সাধারণ জিজ্ঞাসা (FAQ)</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                সচরাচর জিজ্ঞাসিত প্রশ্ন
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                ব্যবহার, অফলাইন মোড, প্রিন্টার বা রিফান্ড সংক্রান্ত প্রশ্নের উত্তর।
              </p>
            </div>

            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl divide-y divide-slate-200 px-5 sm:px-6">
              {getFaqItems(supportPhone, standardPlan?.price ?? 399).map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.question}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="w-full py-4 text-left flex items-center justify-between gap-4 cursor-pointer group"
                    >
                      <span className="text-sm sm:text-[15px] font-semibold text-slate-900 group-hover:text-[#0052FF] transition-colors leading-snug">
                        {item.question}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#0052FF]' : 'text-slate-400'
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="pb-4 text-xs sm:text-sm text-slate-600 leading-relaxed">
                        {item.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* 7. Quiet Minimal Footer */}
      <footer className="bg-white border-t border-slate-200/80 py-7">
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
            <a href="#demo-request" className="hover:text-slate-900 transition-colors">
              অ্যাকাউন্ট ফর্ম
            </a>
            <a href="#faq" className="hover:text-slate-900 transition-colors">
              প্রশ্নোত্তর
            </a>
            <button
              type="button"
              onClick={() => {
                sendVisitorTrack('opened_refund_modal', { label: 'Footer Refund Policy' });
                setRefundModalOpen(true);
              }}
              className="hover:text-[#0052FF] font-semibold text-slate-700 transition-colors inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
              <span>৭ দিনের রিফান্ড পলিসি</span>
            </button>
            <a
              href={`mailto:${supportEmail}`}
              onClick={() => sendVisitorTrack('clicked_email', { label: 'Footer Email', useBeacon: true })}
              className="hover:text-slate-900 transition-colors inline-flex items-center gap-1"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{supportEmail}</span>
            </a>
            <button
              type="button"
              onClick={() => {
                sendVisitorTrack('clicked_login', { label: 'Footer Login', useBeacon: true });
                onGoToLogin();
              }}
              className="hover:text-[#0052FF] font-semibold transition-colors inline-flex items-center gap-1 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>লগইন করুন</span>
            </button>
          </div>

          <p className="font-mono tabular-nums">© ২০২৬ ShopPOS</p>
        </div>
      </footer>

      {/* 7-Day Refund Policy Popup Modal */}
      {refundModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-policy-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setRefundModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 sm:p-7 space-y-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <BadgeCheck className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-emerald-700">১০০% মানি-ব্যাক গ্যারান্টি</p>
                  <h3 id="refund-policy-modal-title" className="text-lg font-bold text-slate-900">
                    ৭ দিনের রিফান্ড পলিসি
                  </h3>
                </div>
              </div>
              <button
                type="button"
                aria-label="বন্ধ করুন"
                onClick={() => setRefundModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              Standard প্ল্যান (৳{standardPlan?.price ?? 399}/মাস) চালুর <strong className="text-slate-900">৭ ক্যালেন্ডার দিনের মধ্যে</strong> সফটওয়্যার আপনার দোকানের কাজের উপযোগী মনে না হলে কোনো জটিল শর্ত ছাড়াই সম্পূর্ণ টাকা ফেরত দেওয়া হবে।
            </p>

            <div className="space-y-3 pt-1">
              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0 text-xs font-mono font-bold">
                  01
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900">৭ দিনের মধ্যে ক্লেইম করুন</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    পেমেন্টের ৭ দিনের ভেতর WhatsApp (<span className="font-mono tabular-nums">{supportPhone}</span>) বা ইমেইলে দোকানের নাম, মোবাইল নম্বর ও TrxID পাঠান।
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#0052FF] flex items-center justify-center shrink-0 text-xs font-mono font-bold">
                  02
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900">২৪ ঘণ্টায় দ্রুত যাচাই</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    আমাদের টিম পেমেন্ট TrxID এবং সাবস্ক্রিপশন তারিখ যাচাই করে কোনো অপ্রয়োজনীয় প্রশ্ন ছাড়াই রিফান্ড অনুমোদন করবে।
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Wallet className="w-3.5 h-3.5" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900">২–৩ কার্যদিবসে টাকা ফেরত</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    আপনার ব্যবহৃত bKash, Nagad, Rocket বা ব্যাংক অ্যাকাউন্টে সম্পূর্ণ টাকা ফেরত পাবেন ও ডাটার এক্সেল কপি রেখে দিতে পারবেন।
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <a
                href={`https://wa.me/${cleanDigitsPhone}?text=${encodeURIComponent('আসসালামু আলাইকুম, আমি ShopPOS-এর ৭ দিনের রিফান্ড পলিসি অনুযায়ী রিফান্ড ক্লেইম করতে চাই।')}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => sendVisitorTrack('clicked_whatsapp', { label: 'Refund Modal WhatsApp', useBeacon: true })}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp-এ ক্লেইম করুন</span>
              </a>

              <button
                type="button"
                onClick={() => setRefundModalOpen(false)}
                className="px-4 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
