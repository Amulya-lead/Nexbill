import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Laptop,
  Layers,
  LogIn,
  PackageCheck,
  Plus,
  Printer,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Store,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { DesktopTitleBar } from './DesktopTitleBar';
import { NexBillBrand, RETAIL_PROVERBS } from './NexBillBrand';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface HomePageProps {
  isDesktopApp: boolean;
  onOpenSignIn: () => void;
}

type SuiteChapterId = 'billing' | 'inventory' | 'modes' | 'offline';
type PreviewModeTab = 'STORE' | 'KIOSK' | 'DARK_STORE';
type ExecPreviewTab = 'invoice' | 'collections';

const SUITE_CHAPTERS: ReadonlyArray<{
  id: SuiteChapterId;
  code: string;
  title: string;
  summary: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'billing',
    code: '01',
    title: 'Express Checkout & GST',
    summary:
      'Hardware barcode scanning, clean quantity edits, and automatic CGST/SGST slab computation.',
    icon: Barcode,
  },
  {
    id: 'inventory',
    code: '02',
    title: 'Branch Shelf Inventory',
    summary:
      'Track batches and stock levels category-by-category with zero-stock alerts and damage logs.',
    icon: Layers,
  },
  {
    id: 'modes',
    code: '03',
    title: 'Store, Kiosk & Dark Store',
    summary:
      'Tailored operational layouts for retail counters, rapid takeaway kiosks, and warehouse dispatch.',
    icon: Store,
  },
  {
    id: 'offline',
    code: '04',
    title: 'Offline WAL & Sync Vault',
    summary:
      'Keep billing seamlessly if connectivity pauses with local WAL recovery and automatic backups.',
    icon: ShieldCheck,
  },
];

const INITIAL_DEMO_CART = [
  { sku: '8901425', name: 'Artisanal Sourdough Loaf', qty: 1, mrp: 95, gstPct: 5 },
  { sku: '8904012', name: 'Organic Jasmine Leaf Tea 250g', qty: 2, mrp: 180, gstPct: 5 },
];

const DEMO_EXTRA_ITEMS = [
  { sku: '8907731', name: 'Cold-Pressed Sesame Oil 500ml', qty: 1, mrp: 245, gstPct: 5 },
  { sku: '8909914', name: 'Cultured A2 Desi Ghee 500ml', qty: 1, mrp: 560, gstPct: 12 },
];

const INVENTORY_CATEGORIES = {
  'Fresh & Dairy': [
    { name: 'Farm Eggs · Pack of 12', stock: 42, fillPct: 84, status: 'Healthy' },
    { name: 'Artisanal Sourdough Loaf', stock: 16, fillPct: 52, status: 'In Stock' },
    { name: 'Cultured A2 Buffalo Milk 1L', stock: 0, fillPct: 0, status: 'Out of Stock' },
  ],
  'Pantry & Tea': [
    { name: 'Organic Jasmine Leaf Tea 250g', stock: 58, fillPct: 92, status: 'Healthy' },
    { name: 'Cold-Pressed Groundnut Oil 1L', stock: 24, fillPct: 64, status: 'In Stock' },
    { name: 'Himalayan Pink Salt Grinder', stock: 9, fillPct: 24, status: 'Reorder Soon' },
  ],
} as const;

const MODE_PREVIEW_DATA: Record<
  PreviewModeTab,
  {
    title: string;
    badge: string;
    subtitle: string;
    rows: ReadonlyArray<{ left: string; meta: string; right: string }>;
    footerLeft: string;
    footerRight: string;
  }
> = {
  STORE: {
    title: 'Supermarket Store Mode',
    badge: 'Counter 01 · Active',
    subtitle: 'Full barcode POS, item offers, GST split & thermal tax invoices.',
    rows: [
      { left: 'Barcode F2 Scan · 8901425', meta: 'Qty 2 · CGST 2.5% + SGST 2.5%', right: '₹360.00' },
      { left: 'Shelf Inventory Sync', meta: 'Atomic Branch Stock Lock', right: 'Balanced' },
    ],
    footerLeft: 'Store mode · Cash, UPI & Card split tracked automatically',
    footerRight: 'Thermal / A4 Ready',
  },
  KIOSK: {
    title: 'Express Kiosk Mode',
    badge: 'Token #K-148 · Ready',
    subtitle: 'Fast category grid menu built for high-volume quick-serve counters.',
    rows: [
      { left: 'Paneer Tikka Sourdough Wrap', meta: 'Quick Menu · Kitchen Note Attached', right: '₹330.00' },
      { left: 'Cold Brew Tonic 300ml', meta: 'Single-Tap Combo · Instant Token', right: '₹240.00' },
    ],
    footerLeft: 'Kiosk mode · Rapid pickup token printed on settlement',
    footerRight: '₹570.00 Settled',
  },
  DARK_STORE: {
    title: 'Dark Store Fulfillment Mode',
    badge: 'Zone A · SLA 10–20m',
    subtitle: 'Warehouse bin picking, sealed bag verification & delivery partner handoff.',
    rows: [
      { left: 'Order DS-1009 · Sector 1 (1.2 km)', meta: 'Aisle B-04 · 4/4 Picked & Sealed', right: 'BAG-1009' },
      { left: 'Rider Handoff & Packing Slip', meta: 'Zero walk-ins · Dispatch Verified', right: 'Delivered' },
    ],
    footerLeft: 'Dark Store mode · Logged cleanly in Orders & Backup Vault',
    footerRight: '11m 40s Fulfilled',
  },
};

const CINEMA_FLOOR_SCENES = [
  {
    id: 'aisles',
    kicker: '01 · Shelf Architecture',
    title: 'Every shelf in order',
    subtitle:
      'Category-grouped items, instant stock quantity edits, and clear visibility before shelves run dry.',
    image: './assets/inventory-aisle-bg.jpg',
    alt: 'Warm sunlit wooden supermarket shelves neatly arranged with glass jars and fresh produce baskets',
  },
  {
    id: 'counters',
    kicker: '02 · Serene Counters',
    title: 'Every item in its place',
    subtitle:
      'Calm oak checkout terminals free from noise—helping staff move queues effortlessly through peak hours.',
    image: './assets/retail-counter-showcase.jpg',
    alt: 'Clean solid oak retail counter topped with a serene countertop POS terminal',
  },
  {
    id: 'settlement',
    kicker: '03 · Balanced Books',
    title: 'Every rupee settled calmly',
    subtitle:
      'Cash, UPI, and card collections reconciled by calendar date with tamper-safe tax invoices.',
    image: './assets/payments-executive-bg.jpg',
    alt: 'Dark stone and walnut payment counter with a sleek modern settlement terminal',
  },
] as const;

const HERO_LINE_ONE = ['Grace', 'at', 'the', 'counter.'];
const HERO_LINE_TWO = ['Clarity', 'in', 'every', 'store.'];

function useScrollReveal() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const nodes = Array.from(root.querySelectorAll<HTMLElement>('.nex-reveal'));
    if (nodes.length === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      nodes.forEach((n) => n.setAttribute('data-visible', 'true'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute('data-visible', 'true');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.1, rootMargin: '0px 0px -40px 0px' },
    );

    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, []);

  return containerRef;
}

function handleSpotlightMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
}

export const HomePage: React.FC<HomePageProps> = ({
  isDesktopApp,
  onOpenSignIn,
}) => {
  const pageScrollRef = useScrollReveal();
  const [proverbIdx, setProverbIdx] = useState(0);
  const [scrolledHeader, setScrolledHeader] = useState(false);
  const [activeNavSection, setActiveNavSection] = useState<
    'features' | 'storefront' | 'architecture' | null
  >(null);

  // Interactive Zoho-style Studio State
  const [activeChapter, setActiveChapter] = useState<SuiteChapterId>('billing');
  const [userPinnedChapter, setUserPinnedChapter] = useState(false);
  const [demoCartAddedCount, setDemoCartAddedCount] = useState(0);
  const [selectedInvCategory, setSelectedInvCategory] =
    useState<keyof typeof INVENTORY_CATEGORIES>('Fresh & Dairy');
  const [previewModeTab, setPreviewModeTab] = useState<PreviewModeTab>('STORE');
  const [simulatedOffline, setSimulatedOffline] = useState(false);

  // Netflix-style Cinema Gallery Active Panel
  const [activeCinemaIdx, setActiveCinemaIdx] = useState(1);

  // Executive Navy Lounge Preview Tab
  const [execTab, setExecTab] = useState<ExecPreviewTab>('invoice');

  // Modals
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  const [showDemoModal, setShowDemoModal] = useState(false);
  const [demoName, setDemoName] = useState('');
  const [demoShop, setDemoShop] = useState('');
  const [demoPhone, setDemoPhone] = useState('');
  const [demoError, setDemoError] = useState<string | null>(null);
  const [demoSuccess, setDemoSuccess] = useState<string | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Gentle auto-tour across Suite Chapters until visitor interacts
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || userPinnedChapter) return;

    const timer = setInterval(() => {
      setActiveChapter((curr) => {
        const order: SuiteChapterId[] = ['billing', 'inventory', 'modes', 'offline'];
        return order[(order.indexOf(curr) + 1) % order.length];
      });
    }, 6500);
    return () => clearInterval(timer);
  }, [userPinnedChapter]);

  // Sticky Header Scroll Elevation & Active Section Pill
  useEffect(() => {
    const scroller = pageScrollRef.current;
    if (!scroller) return;

    const sectionIds: Array<'features' | 'storefront' | 'architecture'> = [
      'features',
      'storefront',
      'architecture',
    ];

    const handleScroll = () => {
      const top = scroller.scrollTop;
      setScrolledHeader(top > 24);
      if (top < 240) {
        setActiveNavSection(null);
        return;
      }
      for (let i = sectionIds.length - 1; i >= 0; i -= 1) {
        const el = document.getElementById(sectionIds[i]);
        if (el && el.getBoundingClientRect().top <= 240) {
          setActiveNavSection(sectionIds[i]);
          return;
        }
      }
    };

    scroller.addEventListener('scroll', handleScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', handleScroll);
  }, [pageScrollRef]);

  useEffect(() => {
    if (!showDemoModal && !showDownloadModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowDemoModal(false);
        setShowDownloadModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showDemoModal, showDownloadModal]);

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleInstallStandalone = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const res = await installPrompt.userChoice;
      if (res.outcome === 'accepted') {
        setInstallNotice('NexBill Retail OS installed as a standalone desktop application.');
        setInstallPrompt(null);
      }
      return;
    }
    setInstallNotice(
      'Use Chrome or Edge "Install App" in the address bar, or open release/win-unpacked/NexBill Retail OS.exe.',
    );
  };

  const handleDemoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nameTrim = demoName.trim();
    const shopTrim = demoShop.trim();
    const phoneDigits = demoPhone.replace(/\D/g, '');
    if (nameTrim.length < 2) {
      setDemoError('Please enter your name.');
      return;
    }
    if (shopTrim.length < 2) {
      setDemoError('Please enter your store or shop name.');
      return;
    }
    if (phoneDigits.length < 10) {
      setDemoError('Please enter a valid 10-digit phone number.');
      return;
    }
    setDemoError(null);
    setDemoSuccess(
      `Thank you, ${nameTrim}. Your walkthrough request for "${shopTrim}" has been noted on this terminal.`,
    );
    setDemoName('');
    setDemoShop('');
    setDemoPhone('');
  };

  const visibleDemoCart = [
    ...INITIAL_DEMO_CART,
    ...DEMO_EXTRA_ITEMS.slice(0, demoCartAddedCount),
  ];
  const cartTotal = visibleDemoCart.reduce((acc, row) => acc + row.mrp * row.qty, 0);
  const cartGstTotal = visibleDemoCart.reduce(
    (acc, row) => acc + Math.round((row.mrp * row.qty * row.gstPct) / (100 + row.gstPct)),
    0,
  );
  const activeModePreview = MODE_PREVIEW_DATA[previewModeTab];
  const proverb = RETAIL_PROVERBS[proverbIdx % RETAIL_PROVERBS.length];

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] flex flex-col lg:overflow-hidden bg-[#FCFAF7] text-[#0A1428]">
      <DesktopTitleBar title="NexBill Retail OS" />

      <div ref={pageScrollRef} className="nex-scroll-touch relative flex-1 min-h-0 overflow-y-auto scroll-smooth">
        {/* Subtle 2% paper grain film across warm sunlit linen */}
        <div
          aria-hidden="true"
          className="paper-grain pointer-events-none fixed inset-0 z-10"
        />

        <div className="relative z-20 min-h-full flex flex-col">
          {/* 1. Sticky Frosted Architectural Navigation Header */}
          <header
            className={`sticky top-0 z-40 transition-all duration-300 border-b ${
              scrolledHeader
                ? 'border-[#E2D6C8]/95 bg-[#FCFAF7]/92 backdrop-blur-xl shadow-[0_14px_34px_-22px_rgba(10,20,40,0.2)]'
                : 'border-[#ECE2D6]/90 bg-[#FCFAF7]/80 backdrop-blur-md'
            }`}
          >
            <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-3.5 md:px-10">
              <NexBillBrand variant="full" size="md" />

              <div className="flex items-center gap-3 md:gap-7 shrink-0">
                <nav className="hidden md:flex items-center gap-7 text-xs font-semibold text-[#47526B]">
                  {(
                    [
                      { id: 'features', label: 'Product Suite' },
                      { id: 'storefront', label: 'Shop Floor' },
                      { id: 'architecture', label: 'Collections & Bills' },
                    ] as const
                  ).map((item) => {
                    const isActive = activeNavSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => scrollToSection(item.id)}
                        className={`relative py-1 transition-colors cursor-pointer ${
                          isActive ? 'text-[#0A1428]' : 'hover:text-[#0A1428]'
                        }`}
                      >
                        {item.label}
                        <span
                          aria-hidden="true"
                          className={`absolute inset-x-0 -bottom-0.5 h-[1.5px] rounded-full bg-[#C2440F] transition-all duration-300 ${
                            isActive ? 'opacity-100 scale-x-100' : 'opacity-0 scale-x-0'
                          }`}
                        />
                      </button>
                    );
                  })}
                </nav>

                <div className="flex items-center gap-2 sm:gap-2.5">
                  {!isDesktopApp && (
                    <button
                      type="button"
                      onClick={() => setShowDownloadModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DAD0] bg-white px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-[#0A1428] shadow-2xs hover:border-[#C2440F] hover:text-[#C2440F] transition-all cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-[#C2440F]" />
                      <span className="hidden sm:inline">Desktop App</span>
                      <span className="sm:hidden">App</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onOpenSignIn}
                    className="btn-burnt group inline-flex items-center gap-1.5 sm:gap-2 rounded-lg px-3 sm:px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <LogIn className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                    Sign In
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* 2. Hero — Luminous Sunlit Architectural Composition */}
          <section
            onMouseMove={handleSpotlightMove}
            className="nex-spotlight-surface relative flex items-center overflow-hidden bg-[#F7F3ED] min-h-[590px] lg:min-h-[670px]"
          >
            <img
              src="./assets/hero-retail-bg.jpg"
              alt="Sunlit architectural retail interior with curved plaster walls, oak islands, and copper pendant lights"
              loading="eager"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[70%_center] sm:object-center animate-photo-drift"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#FCFAF7]/88 via-[#FCFAF7]/78 to-[#FCFAF7]/90 md:bg-none"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 hidden md:block"
              style={{
                background:
                  'linear-gradient(95deg, rgba(252,250,247,0.97) 0%, rgba(252,250,247,0.90) 34%, rgba(252,250,247,0.34) 51%, rgba(252,250,247,0.0) 68%)',
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 top-16 h-96 w-96 rounded-full bg-[#F29A63]/16 blur-3xl animate-ambient-drift"
            />

            <div className="relative z-10 mx-auto max-w-[1240px] w-full px-4 py-12 sm:px-6 sm:py-16 md:px-10 md:py-24">
              <div className="max-w-[600px] space-y-6">
                <div className="inline-flex items-center gap-2.5 animate-editorial-item">
                  <span className="h-[1.5px] w-6 bg-[#C2440F]" />
                  <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#C2440F]">
                    Retail Operating System
                  </span>
                </div>

                <h1 className="font-serif-editorial text-[2.6rem] sm:text-[3.45rem] lg:text-[4.15rem] font-normal leading-[1.06] tracking-[-0.028em] text-[#0A1428]">
                  <span className="flex flex-wrap gap-x-[0.23em]">
                    {HERO_LINE_ONE.map((word, idx) => (
                      <span
                        key={word}
                        style={{ animationDelay: `${idx * 85}ms` }}
                        className="animate-word-rise"
                      >
                        {word}
                      </span>
                    ))}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-x-[0.23em] italic text-[#C2440F]">
                    {HERO_LINE_TWO.map((word, idx) => (
                      <span
                        key={word}
                        style={{ animationDelay: `${290 + idx * 85}ms` }}
                        className="animate-word-rise"
                      >
                        {word}
                      </span>
                    ))}
                  </span>
                </h1>

                <p
                  style={{ animationDelay: '520ms' }}
                  className="text-[16.5px] sm:text-[18.5px] leading-[1.64] text-[#47526B] max-w-[465px] animate-editorial-item"
                >
                  A serene, unified billing and stock engine crafted for modern supermarkets,
                  express kiosks, and quick-commerce fulfillment hubs.
                </p>

                <div
                  style={{ animationDelay: '600ms' }}
                  className="flex flex-wrap items-center gap-6 pt-2 animate-editorial-item"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDemoSuccess(null);
                      setDemoError(null);
                      setShowDemoModal(true);
                    }}
                    className="btn-burnt group inline-flex items-center gap-2.5 rounded-xl px-7 py-3.5 text-xs font-semibold shadow-md cursor-pointer"
                  >
                    Book a demo
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                  </button>

                  <button
                    type="button"
                    onClick={() => scrollToSection('features')}
                    className="group inline-flex items-center gap-2 py-2 text-xs font-semibold text-[#0A1428] border-b border-[#0A1428]/25 hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                  >
                    Explore the live suite
                    <ArrowRight className="h-3.5 w-3.5 opacity-70 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Zoho-Style Dynamic Interactive Suite Stage */}
          <section
            id="features"
            className="scroll-mt-16 py-24 md:py-28 bg-gradient-to-b from-[#FCFAF7] via-[#FAF4EC]/55 to-[#FCFAF7] border-t border-[#ECE2D6]"
          >
            <div className="mx-auto max-w-[1240px] px-6 md:px-10 space-y-12">
              <div className="nex-reveal flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="max-w-xl space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#C2440F]">
                    Interactive Product Suite
                  </p>
                  <h2 className="font-serif-editorial text-[2.15rem] sm:text-[2.9rem] font-normal leading-tight text-[#0A1428]">
                    Fluid software built for real rush hours
                  </h2>
                </div>
                <p className="text-[15.5px] text-[#47526B] leading-relaxed max-w-md">
                  Select any operational pillar on the left to test-drive how NexBill responds across
                  counters, shelves, and fulfillment rooms.
                </p>
              </div>

              {/* Sculpted Architectural Studio Frame */}
              <div
                onMouseMove={handleSpotlightMove}
                className="nex-reveal nex-spotlight-surface rounded-[28px] border border-[#E5D9CA] bg-gradient-to-br from-[#FFFFFF] via-[#FFFDF9] to-[#F7EFE5] p-5 sm:p-7 lg:p-9 shadow-[0_34px_76px_-36px_rgba(10,20,40,0.18)] ring-1 ring-white"
              >
                <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch">
                  {/* Left Interactive Rail */}
                  <div className="lg:col-span-5 flex flex-col justify-between gap-3">
                    {SUITE_CHAPTERS.map((ch) => {
                      const Icon = ch.icon;
                      const isActive = ch.id === activeChapter;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onMouseEnter={() => setActiveChapter(ch.id)}
                          onClick={() => {
                            setActiveChapter(ch.id);
                            setUserPinnedChapter(true);
                          }}
                          className={`group relative overflow-hidden w-full text-left rounded-2xl border p-4 sm:p-5 transition-all duration-300 cursor-pointer ${
                            isActive
                              ? 'border-[#C2440F]/55 bg-white shadow-[0_18px_36px_-22px_rgba(194,68,15,0.32)] -translate-y-0.5'
                              : 'border-[#EAE0D3]/80 bg-white/55 hover:bg-white/95 hover:border-[#DFCEBC]'
                          }`}
                        >
                          <div className="flex items-start gap-3.5">
                            <span
                              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all duration-300 ${
                                isActive
                                  ? 'border-[#C2440F] bg-[#C2440F] text-white shadow-sm'
                                  : 'border-[#F0D5C2] bg-[#FFF6EE] text-[#C2440F] group-hover:bg-[#FCE8D8]'
                              }`}
                            >
                              <Icon className="h-4.5 w-4.5" />
                            </span>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`font-display text-sm sm:text-[15px] font-semibold transition-colors ${
                                    isActive ? 'text-[#0A1428]' : 'text-[#2B3854]'
                                  }`}
                                >
                                  {ch.title}
                                </span>
                                <span className="font-mono-num text-[10px] font-bold text-[#C2440F]/75">
                                  {ch.code}
                                </span>
                              </div>
                              <p className="text-xs leading-relaxed text-[#47526B]">
                                {ch.summary}
                              </p>
                            </div>
                          </div>

                          {isActive && !userPinnedChapter && (
                            <div
                              key={`chap-prog-${activeChapter}`}
                              className="mt-3.5 h-[2px] w-full rounded-full bg-[#F3E8DC] overflow-hidden"
                            >
                              <div className="h-full bg-[#C2440F] animate-showcase-progress" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Right Dynamic Interactive Product Canvas */}
                  <div className="lg:col-span-7 flex flex-col">
                    <div className="flex-1 rounded-2xl border border-[#E6DACB] bg-[#FCFAF7] overflow-hidden shadow-inner flex flex-col justify-between">
                      {/* Chapter 01 — Interactive Counter Simulation */}
                      {activeChapter === 'billing' && (
                        <div
                          key="stage-billing"
                          className="flex-1 flex flex-col justify-between animate-showcase-reveal"
                        >
                          <div className="border-b border-[#EAE0D3] bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 text-xs font-semibold text-[#0A1428]">
                              <ShoppingCart className="h-4 w-4 text-[#C2440F]" />
                              <span>Live Counter · Barcode Basket</span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setDemoCartAddedCount((c) => (c + 1) % (DEMO_EXTRA_ITEMS.length + 1))
                              }
                              className="btn-burnt inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              {demoCartAddedCount < DEMO_EXTRA_ITEMS.length
                                ? 'Simulate Barcode Scan'
                                : 'Reset Sample Basket'}
                            </button>
                          </div>

                          <div className="p-5 sm:p-6 space-y-4">
                            <div className="divide-y divide-[#ECE2D6] rounded-xl border border-[#ECE2D6] bg-white overflow-hidden">
                              {visibleDemoCart.map((item) => (
                                <div
                                  key={item.sku}
                                  className="flex items-center justify-between gap-4 px-4 py-3 text-xs animate-cart-pop"
                                >
                                  <div className="min-w-0">
                                    <p className="font-semibold text-[#0A1428] truncate">
                                      {item.name}
                                    </p>
                                    <p className="font-mono-num text-[11px] text-[#47526B] mt-0.5">
                                      SKU {item.sku} · Qty {item.qty} · GST {item.gstPct}%
                                    </p>
                                  </div>
                                  <span className="font-mono-num text-sm font-bold text-[#0A1428] shrink-0">
                                    ₹{(item.mrp * item.qty).toFixed(2)}
                                  </span>
                                </div>
                              ))}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="rounded-xl border border-[#EAE0D3] bg-white px-4 py-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#76839B]">
                                  Taxable Value
                                </p>
                                <p className="font-mono-num text-sm font-bold text-[#0A1428] mt-1">
                                  ₹{(cartTotal - cartGstTotal).toFixed(2)}
                                </p>
                              </div>
                              <div className="rounded-xl border border-[#EAE0D3] bg-white px-4 py-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#76839B]">
                                  CGST + SGST
                                </p>
                                <p className="font-mono-num text-sm font-bold text-[#0A1428] mt-1">
                                  ₹{cartGstTotal.toFixed(2)}
                                </p>
                              </div>
                              <div className="rounded-xl border border-[#F2CDB3] bg-[#FFF4EC] px-4 py-3">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-[#C2440F]">
                                  Net Payable
                                </p>
                                <p
                                  key={cartTotal}
                                  className="font-mono-num text-base font-bold text-[#C2440F] mt-0.5 animate-amount-pulse"
                                >
                                  ₹{cartTotal.toFixed(2)}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[#EAE0D3] bg-white px-5 py-3 flex items-center justify-between text-[11px] text-[#47526B]">
                            <span>Click “Simulate Barcode Scan” above to watch tax &amp; totals react.</span>
                            <span className="font-mono-num font-semibold text-[#157f5c]">
                              Instant Calculation
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Chapter 02 — Interactive Category Inventory */}
                      {activeChapter === 'inventory' && (
                        <div
                          key="stage-inventory"
                          className="flex-1 flex flex-col justify-between animate-showcase-reveal"
                        >
                          <div className="border-b border-[#EAE0D3] bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 text-xs font-semibold text-[#0A1428]">
                              <Layers className="h-4 w-4 text-[#C2440F]" />
                              <span>Live Shelf Balance Monitor</span>
                            </div>
                            <div className="inline-flex rounded-lg border border-[#EAE0D3] bg-[#FAF6F0] p-0.5">
                              {(Object.keys(INVENTORY_CATEGORIES) as Array<keyof typeof INVENTORY_CATEGORIES>).map(
                                (cat) => {
                                  const active = cat === selectedInvCategory;
                                  return (
                                    <button
                                      key={cat}
                                      type="button"
                                      onClick={() => setSelectedInvCategory(cat)}
                                      className={`rounded-md px-3 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                                        active
                                          ? 'bg-[#C2440F] text-white shadow-2xs'
                                          : 'text-[#47526B] hover:text-[#0A1428]'
                                      }`}
                                    >
                                      {cat}
                                    </button>
                                  );
                                },
                              )}
                            </div>
                          </div>

                          <div className="p-5 sm:p-6 space-y-3.5">
                            {INVENTORY_CATEGORIES[selectedInvCategory].map((row, idx) => {
                              const isOut = row.stock === 0;
                              const isLow = row.stock > 0 && row.stock <= 12;
                              return (
                                <div
                                  key={`${selectedInvCategory}-${row.name}`}
                                  style={{ animationDelay: `${idx * 70}ms` }}
                                  className="rounded-xl border border-[#ECE2D6] bg-white p-4 space-y-2.5 animate-card-enter"
                                >
                                  <div className="flex items-center justify-between gap-3 text-xs">
                                    <span className="font-semibold text-[#0A1428]">{row.name}</span>
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono-num text-[#47526B]">
                                        {row.stock} units
                                      </span>
                                      <span
                                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                          isOut
                                            ? 'bg-[#fdecec] text-[#b91c1c]'
                                            : isLow
                                              ? 'bg-[#FFF3E6] text-[#C2440F]'
                                              : 'bg-[#eefaf3] text-[#157f5c]'
                                        }`}
                                      >
                                        {row.status}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="h-2 w-full rounded-full bg-[#F3EBE1] overflow-hidden">
                                    <div
                                      className={`h-full rounded-full animate-bar-grow ${
                                        isOut
                                          ? 'bg-[#dc2626]'
                                          : isLow
                                            ? 'bg-[#C2440F]'
                                            : 'bg-[#0A1428]'
                                      }`}
                                      style={{ width: `${Math.max(row.fillPct, isOut ? 4 : 10)}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="border-t border-[#EAE0D3] bg-white px-5 py-3 flex items-center justify-between text-[11px] text-[#47526B]">
                            <span>Switch category tabs above to inspect stock velocity bars.</span>
                            <span className="font-mono-num font-semibold text-[#C2440F]">
                              Zero-Stock Guard Active
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Chapter 03 — Three Operating Modes Switcher */}
                      {activeChapter === 'modes' && (
                        <div
                          key="stage-modes"
                          className="flex-1 flex flex-col justify-between animate-showcase-reveal"
                        >
                          <div className="border-b border-[#EAE0D3] bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 text-xs font-semibold text-[#0A1428]">
                              <PackageCheck className="h-4 w-4 text-[#C2440F]" />
                              <span>Format Switcher · Isolated Store Data</span>
                            </div>
                            <div className="inline-flex rounded-lg border border-[#EAE0D3] bg-[#FAF6F0] p-0.5">
                              {(
                                [
                                  { id: 'STORE', label: 'Store' },
                                  { id: 'KIOSK', label: 'Kiosk' },
                                  { id: 'DARK_STORE', label: 'Dark Store' },
                                ] as const
                              ).map((tab) => {
                                const active = tab.id === previewModeTab;
                                return (
                                  <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setPreviewModeTab(tab.id)}
                                    className={`rounded-md px-3 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                                      active
                                        ? 'bg-[#0A1428] text-white shadow-2xs'
                                        : 'text-[#47526B] hover:text-[#0A1428]'
                                    }`}
                                  >
                                    {tab.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div
                            key={previewModeTab}
                            className="p-5 sm:p-6 space-y-4 animate-proverb-swap"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <h3 className="font-serif-editorial text-xl text-[#0A1428]">
                                  {activeModePreview.title}
                                </h3>
                                <p className="text-xs text-[#47526B] mt-0.5">
                                  {activeModePreview.subtitle}
                                </p>
                              </div>
                              <span className="rounded-full border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-1 font-mono-num text-[11px] font-semibold text-[#C2440F]">
                                {activeModePreview.badge}
                              </span>
                            </div>

                            <div className="divide-y divide-[#ECE2D6] rounded-xl border border-[#ECE2D6] bg-white">
                              {activeModePreview.rows.map((row) => (
                                <div
                                  key={row.left}
                                  className="flex items-center justify-between gap-4 px-4 py-3.5 text-xs"
                                >
                                  <div>
                                    <p className="font-semibold text-[#0A1428]">{row.left}</p>
                                    <p className="font-mono-num text-[11px] text-[#47526B] mt-0.5">
                                      {row.meta}
                                    </p>
                                  </div>
                                  <span className="font-mono-num text-sm font-bold text-[#0A1428]">
                                    {row.right}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="border-t border-[#EAE0D3] bg-white px-5 py-3 flex items-center justify-between text-[11px] text-[#47526B]">
                            <span>{activeModePreview.footerLeft}</span>
                            <span className="font-mono-num font-bold text-[#C2440F]">
                              {activeModePreview.footerRight}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Chapter 04 — Offline WAL & Cloud Resilience Toggle */}
                      {activeChapter === 'offline' && (
                        <div
                          key="stage-offline"
                          className="flex-1 flex flex-col justify-between animate-showcase-reveal"
                        >
                          <div className="border-b border-[#EAE0D3] bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 text-xs font-semibold text-[#0A1428]">
                              {simulatedOffline ? (
                                <WifiOff className="h-4 w-4 text-[#C2440F]" />
                              ) : (
                                <Wifi className="h-4 w-4 text-[#157f5c]" />
                              )}
                              <span>Network &amp; Write-Ahead Log State</span>
                            </div>

                            <button
                              type="button"
                              onClick={() => setSimulatedOffline((v) => !v)}
                              className={`rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-all cursor-pointer ${
                                simulatedOffline
                                  ? 'border-[#157f5c] bg-[#eefaf3] text-[#157f5c]'
                                  : 'border-[#F2CDB3] bg-[#FFF4EC] text-[#C2440F]'
                              }`}
                            >
                              {simulatedOffline ? 'Restore Cloud Link' : 'Simulate Wi-Fi Drop'}
                            </button>
                          </div>

                          <div className="p-5 sm:p-6 space-y-4">
                            <div
                              className={`rounded-xl border p-4 transition-colors duration-300 ${
                                simulatedOffline
                                  ? 'border-[#F2CDB3] bg-[#FFF7F0]'
                                  : 'border-[#c6e8d5] bg-[#f2fbf6]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-3 text-xs">
                                <span className="font-bold text-[#0A1428]">
                                  {simulatedOffline
                                    ? 'Offline Counter Active — Local WAL Recording Bills'
                                    : 'Online Cloud Bridge Healthy — WAL Synchronized'}
                                </span>
                                <span className="font-mono-num text-[11px] font-bold text-[#C2440F]">
                                  {simulatedOffline ? 'LOCAL QUEUE SAFE' : 'SYNC VERIFIED'}
                                </span>
                              </div>
                              <p className="text-xs text-[#47526B] mt-1.5 leading-relaxed">
                                {simulatedOffline
                                  ? 'Customer bills never freeze when internet drops. Transactions append to SHA-256 WAL records immediately and auto-sync when connectivity returns.'
                                  : 'Serialized memory writes, .bak.json recovery, daily snapshots, and circuit-protected Supabase sync run silently without blocking checkout.'}
                              </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="rounded-xl border border-[#EAE0D3] bg-white px-4 py-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#76839B]">
                                  Checkout Latency
                                </p>
                                <p className="font-mono-num text-sm font-bold text-[#0A1428] mt-1">
                                  &lt; 2ms Local
                                </p>
                              </div>
                              <div className="rounded-xl border border-[#EAE0D3] bg-white px-4 py-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#76839B]">
                                  Crash Protection
                                </p>
                                <p className="font-mono-num text-sm font-bold text-[#0A1428] mt-1">
                                  WAL + .bak + SHA256
                                </p>
                              </div>
                              <div className="rounded-xl border border-[#EAE0D3] bg-white px-4 py-3">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#76839B]">
                                  Server Busy Guard
                                </p>
                                <p className="font-mono-num text-sm font-bold text-[#157f5c] mt-1">
                                  0% Drop Rate
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="border-t border-[#EAE0D3] bg-white px-5 py-3 flex items-center justify-between text-[11px] text-[#47526B]">
                            <span>Toggle Wi-Fi status above to inspect resilient offline failover.</span>
                            <span className="font-mono-num font-semibold text-[#0A1428]">
                              Daily Snapshots Enabled
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Netflix-Smooth Expanding Editorial Cinema Gallery */}
          <section
            id="storefront"
            className="scroll-mt-16 relative overflow-hidden py-24 md:py-28 bg-[#F4EBE0]/65 border-y border-[#E6DACB]"
          >
            <img
              src="./assets/workspace-ambient-bg.jpg"
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.07] mix-blend-multiply"
            />
            <div className="relative z-10 mx-auto max-w-[1240px] px-6 md:px-10 space-y-12">
              <div className="nex-reveal flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#C2440F]">
                    Shop Floor Presence
                  </p>
                  <h2 className="font-serif-editorial text-[2.15rem] sm:text-[2.9rem] font-normal leading-tight text-[#0A1428]">
                    Made for calm shop floors
                  </h2>
                </div>
                <p className="text-[15.5px] text-[#47526B] max-w-sm leading-relaxed">
                  Hover or select any environment panel to explore how NexBill settles into modern
                  retail spaces.
                </p>
              </div>

              {/* Expanding Horizontal Cinema Panels (Desktop) & Clean Stack (Mobile) */}
              <div className="nex-reveal flex flex-col md:flex-row gap-5 md:h-[470px]">
                {CINEMA_FLOOR_SCENES.map((scene, idx) => {
                  const isExpanded = idx === activeCinemaIdx;
                  return (
                    <figure
                      key={scene.id}
                      onMouseEnter={() => setActiveCinemaIdx(idx)}
                      onClick={() => setActiveCinemaIdx(idx)}
                      className={`nex-panel-glide group relative overflow-hidden rounded-[26px] border cursor-pointer h-[290px] md:h-full ${
                        isExpanded
                          ? 'md:flex-[2.25] border-[#C2440F]/55 shadow-[0_32px_68px_-28px_rgba(10,20,40,0.34)]'
                          : 'md:flex-[1] border-[#E4D7C7] shadow-[0_18px_40px_-28px_rgba(10,20,40,0.22)] hover:border-[#C2440F]/35'
                      }`}
                    >
                      <img
                        src={scene.image}
                        alt={scene.alt}
                        loading="lazy"
                        className={`h-full w-full object-cover transition-transform duration-700 ease-out ${
                          isExpanded ? 'scale-[1.03]' : 'scale-100 group-hover:scale-[1.05]'
                        }`}
                      />
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
                          isExpanded
                            ? 'bg-gradient-to-t from-[#0A1428]/88 via-[#0A1428]/24 to-transparent opacity-100'
                            : 'bg-gradient-to-t from-[#0A1428]/82 via-[#0A1428]/28 to-transparent opacity-90'
                        }`}
                      />
                      <figcaption className="absolute inset-x-0 bottom-0 p-6 sm:p-7 text-white space-y-2">
                        <p className="font-mono-num text-[10px] font-bold uppercase tracking-[0.2em] text-[#F29A63]">
                          {scene.kicker}
                        </p>
                        <h3 className="font-serif-editorial text-2xl sm:text-[1.85rem] font-normal leading-tight text-white">
                          {scene.title}
                        </h3>
                        <p
                          className={`text-xs sm:text-[13px] leading-relaxed text-[#E3EAF5] max-w-md transition-all duration-500 ${
                            isExpanded
                              ? 'opacity-100 max-h-24 translate-y-0'
                              : 'md:opacity-0 md:max-h-0 md:translate-y-2 overflow-hidden opacity-100 max-h-24'
                          }`}
                        >
                          {scene.subtitle}
                        </p>
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 5. Deep Navy Executive Stage — Tax Invoices & Audited Collections */}
          <section
            id="architecture"
            className="scroll-mt-16 relative overflow-hidden py-24 md:py-28 bg-gradient-to-br from-[#0A1428] via-[#0F1F3E] to-[#14284E] text-white"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#C2440F]/18 blur-3xl animate-ambient-drift"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 bottom-0 h-80 w-80 rounded-full bg-[#F29A63]/10 blur-3xl"
            />

            <div className="relative z-10 mx-auto max-w-[1240px] px-6 md:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="nex-reveal lg:col-span-5 space-y-6">
                <div className="space-y-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#F29A63]">
                    Financial Clarity
                  </p>
                  <h2 className="font-serif-editorial text-[2.15rem] sm:text-[2.9rem] font-normal leading-tight text-white">
                    Audit-grade books without the friction
                  </h2>
                  <p className="text-[15.5px] text-[#C8D2E3] leading-relaxed">
                    Every receipt prints cleanly on thermal or A4 paper while daily Cash, UPI, and
                    Card collections reconcile down to the single paise.
                  </p>
                </div>

                <div className="inline-flex rounded-xl border border-white/15 bg-white/[0.06] p-1">
                  <button
                    type="button"
                    onClick={() => setExecTab('invoice')}
                    className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      execTab === 'invoice'
                        ? 'bg-[#C2440F] text-white shadow-sm'
                        : 'text-[#C8D2E3] hover:text-white'
                    }`}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Tax Invoice Specimen
                  </button>
                  <button
                    type="button"
                    onClick={() => setExecTab('collections')}
                    className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      execTab === 'collections'
                        ? 'bg-[#C2440F] text-white shadow-sm'
                        : 'text-[#C8D2E3] hover:text-white'
                    }`}
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    Tender Collections
                  </button>
                </div>
              </div>

              <div className="nex-reveal lg:col-span-7">
                <div className="rounded-2xl border border-[#F29A63]/35 bg-[#081020]/75 p-3 shadow-2xl">
                  {execTab === 'invoice' ? (
                    <div
                      key="exec-invoice"
                      className="rounded-xl border border-[#C2440F]/75 bg-[#FCFAF7] text-[#0A1428] overflow-hidden animate-showcase-reveal"
                    >
                      <div className="border-b border-[#EAE0D3] bg-white px-5 py-3.5 flex items-center justify-between text-xs">
                        <span className="font-bold text-[#0A1428] tracking-wide">
                          TAX INVOICE · INV-IND1-2026-00481
                        </span>
                        <span className="rounded-full bg-[#eefaf3] border border-[#bde3cf] px-2.5 py-0.5 font-mono-num text-[10px] font-bold text-[#157f5c]">
                          PAID · UPI QR
                        </span>
                      </div>

                      <div className="p-5 sm:p-6 space-y-4">
                        <div className="rounded-xl border border-[#EAE0D3] bg-white divide-y divide-[#EFE7DC] text-xs">
                          <div className="grid grid-cols-12 px-4 py-2.5 font-mono-num text-[10px] font-bold uppercase text-[#76839B] bg-[#FAF6F0]">
                            <span className="col-span-6">Item Description</span>
                            <span className="col-span-2 text-right">Qty</span>
                            <span className="col-span-4 text-right">Amount</span>
                          </div>
                          <div className="grid grid-cols-12 px-4 py-3 font-medium">
                            <span className="col-span-6">Organic Jasmine Leaf Tea 250g</span>
                            <span className="col-span-2 text-right font-mono-num">2</span>
                            <span className="col-span-4 text-right font-mono-num font-bold">₹360.00</span>
                          </div>
                          <div className="grid grid-cols-12 px-4 py-3 font-medium">
                            <span className="col-span-6">Cold-Pressed Sesame Oil 500ml</span>
                            <span className="col-span-2 text-right font-mono-num">1</span>
                            <span className="col-span-4 text-right font-mono-num font-bold">₹245.00</span>
                          </div>
                        </div>

                        <div className="rounded-xl border border-[#EAE0D3] bg-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="font-mono-num text-[#47526B]">
                            CGST ₹14.40 · SGST ₹14.40 · Verified Ledger
                          </div>
                          <div className="font-mono-num text-lg font-bold text-[#C2440F]">
                            Total ₹605.00
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      key="exec-collections"
                      className="rounded-xl border border-[#C2440F]/75 bg-[#FCFAF7] text-[#0A1428] overflow-hidden animate-showcase-reveal"
                    >
                      <div className="border-b border-[#EAE0D3] bg-white px-5 py-3.5 flex items-center justify-between text-xs">
                        <span className="font-bold text-[#0A1428]">
                          TENDER-WISE DAILY SETTLEMENT
                        </span>
                        <span className="font-mono-num text-[11px] font-semibold text-[#C2440F]">
                          10-Year Calendar Auditable
                        </span>
                      </div>

                      <div className="p-5 sm:p-6 space-y-4">
                        {[
                          { label: 'Cash Register', amount: '₹48,250.00', share: 42, color: 'bg-[#157f5c]' },
                          { label: 'UPI / QR Instant', amount: '₹44,800.00', share: 39, color: 'bg-[#C2440F]' },
                          { label: 'Card Terminals', amount: '₹21,950.00', share: 19, color: 'bg-[#0A1428]' },
                        ].map((bar) => (
                          <div
                            key={bar.label}
                            className="rounded-xl border border-[#EAE0D3] bg-white p-4 space-y-2"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-[#0A1428]">{bar.label}</span>
                              <span className="font-mono-num font-bold text-[#0A1428]">
                                {bar.amount} · {bar.share}%
                              </span>
                            </div>
                            <div className="h-2.5 w-full rounded-full bg-[#F1E8DD] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${bar.color} animate-bar-grow`}
                                style={{ width: `${bar.share}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 6. Cream Manifesto Proverb Band */}
          <section className="py-20 md:py-24 bg-[#F4EBE0] border-b border-[#E7DDD0]">
            <div className="nex-reveal mx-auto max-w-4xl px-6 text-center space-y-6">
              <div className="inline-flex items-center gap-3">
                <span className="h-px w-8 bg-[#C2440F]/45" />
                <span className="font-mono-num text-[10px] font-bold uppercase tracking-[0.2em] text-[#C2440F]">
                  {proverb.attribution}
                </span>
                <span className="h-px w-8 bg-[#C2440F]/45" />
              </div>

              <blockquote
                key={proverbIdx}
                className="font-serif-editorial italic text-[1.75rem] sm:text-[2.35rem] leading-[1.28] text-[#0A1428] animate-proverb-swap"
              >
                “{proverb.quote}”
              </blockquote>

              <div className="flex items-center justify-center gap-4 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setProverbIdx((i) => (i - 1 + RETAIL_PROVERBS.length) % RETAIL_PROVERBS.length)
                  }
                  aria-label="Previous retail principle"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#DFD2C3] bg-white/80 text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="flex items-center gap-2" aria-label="Principle slides">
                  {RETAIL_PROVERBS.map((item, idx) => {
                    const active = idx === proverbIdx % RETAIL_PROVERBS.length;
                    return (
                      <button
                        key={item.attribution}
                        type="button"
                        aria-label={`Read principle ${idx + 1}`}
                        onClick={() => setProverbIdx(idx)}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          active ? 'w-6 bg-[#C2440F]' : 'w-1.5 bg-[#0A1428]/25 hover:bg-[#0A1428]/50'
                        }`}
                      />
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setProverbIdx((i) => (i + 1) % RETAIL_PROVERBS.length)}
                  aria-label="Next retail principle"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#DFD2C3] bg-white/80 text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </section>

          {/* 7. Quiet Closing Statement (Zero duplicate CTA buttons) */}
          <section className="py-20 md:py-24 bg-[#FCFAF7]">
            <div className="nex-reveal mx-auto max-w-3xl px-6 text-center space-y-4">
              <h2 className="font-serif-editorial text-[2.15rem] sm:text-[2.95rem] font-normal text-[#0A1428] leading-tight">
                Give your counter a better day
              </h2>
              <p className="text-[17px] text-[#47526B] leading-relaxed">
                Designed for calm checkout floors, exact GST reconciliation, and dependable
                offline-first multi-branch stock.
              </p>
            </div>
          </section>

          {/* 8. Balanced Footer */}
          <footer className="mt-auto border-t border-[#E6DAD0] bg-[#F7F4EF] py-7">
            <div className="mx-auto max-w-[1240px] px-6 md:px-10 flex flex-col sm:flex-row items-center justify-between gap-4">
              <NexBillBrand variant="compact" size="sm" />
              <p className="text-xs font-medium text-[#47526B]">
                NexBill Retail OS · Count every rupee with grace.
              </p>
              <p className="font-mono-num text-[11px] text-[#76839B]">
                © 2026 NexBill
              </p>
            </div>
          </footer>
        </div>
      </div>

      {/* Book a Demo Form Modal */}
      {showDemoModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/55 backdrop-blur-xs p-4 animate-backdrop-fade"
        >
          <div className="nex-scroll-touch w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#E6DAD0] bg-[#FCFAF7] p-5 sm:p-6 md:p-7 shadow-2xl space-y-5 animate-card-enter">
            <div className="flex items-start justify-between gap-4 border-b border-[#EBE3D8] pb-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                  Guided Walkthrough
                </p>
                <h3
                  id="demo-modal-title"
                  className="font-serif-editorial text-2xl font-normal text-[#0A1428] mt-0.5"
                >
                  Book a demo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDemoModal(false)}
                aria-label="Close demo dialog"
                className="rounded-lg p-1.5 text-[#47526B] hover:bg-[#F4EBE0] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {demoError && (
              <div className="rounded-lg border border-[#efb9b9] bg-[#fdf2f2] px-3.5 py-2.5 text-xs font-semibold text-[#b91c1c]">
                {demoError}
              </div>
            )}

            {demoSuccess ? (
              <div className="rounded-lg border border-[#b9decb] bg-[#f1fbf6] p-4 space-y-2 text-xs text-[#146c4e]">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="h-4 w-4" />
                  Request Received
                </div>
                <p className="leading-relaxed">{demoSuccess}</p>
              </div>
            ) : (
              <form onSubmit={handleDemoSubmit} className="space-y-4">
                <label className="block text-xs">
                  <span className="font-semibold text-[#0A1428]">Your Name *</span>
                  <input
                    type="text"
                    required
                    value={demoName}
                    onChange={(e) => setDemoName(e.target.value)}
                    placeholder="Full name"
                    className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-3.5 py-2.5 text-xs text-[#0A1428] focus:border-[#C2440F] focus:outline-none"
                  />
                </label>

                <label className="block text-xs">
                  <span className="font-semibold text-[#0A1428]">Shop / Store Name *</span>
                  <input
                    type="text"
                    required
                    value={demoShop}
                    onChange={(e) => setDemoShop(e.target.value)}
                    placeholder="Business name"
                    className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-3.5 py-2.5 text-xs text-[#0A1428] focus:border-[#C2440F] focus:outline-none"
                  />
                </label>

                <label className="block text-xs">
                  <span className="font-semibold text-[#0A1428]">Phone Number *</span>
                  <input
                    type="tel"
                    required
                    value={demoPhone}
                    onChange={(e) => setDemoPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="mt-1 w-full rounded-lg border border-[#EBE3D8] bg-white px-3.5 py-2.5 font-mono-num text-xs text-[#0A1428] focus:border-[#C2440F] focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  className="btn-burnt w-full rounded-lg py-3 text-xs font-semibold cursor-pointer"
                >
                  Request Demo
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Download Desktop Software Modal (Web Browsers Only) */}
      {showDownloadModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="download-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/55 backdrop-blur-xs p-4 animate-backdrop-fade"
        >
          <div className="nex-scroll-touch w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#E6DAD0] bg-white p-5 sm:p-6 md:p-7 shadow-2xl space-y-5 animate-card-enter">
            <div className="flex items-start justify-between gap-4 border-b border-[#EBE3D8] pb-4">
              <div className="flex items-center gap-3.5">
                <img
                  src="./assets/nexbill-app-icon.png"
                  alt="NexBill Desktop App Icon"
                  className="h-12 w-12 rounded-lg border border-[#EBE3D8]"
                />
                <div>
                  <h3
                    id="download-modal-title"
                    className="font-display text-base font-semibold text-[#0A1428]"
                  >
                    NexBill Desktop Software
                  </h3>
                  <p className="text-xs text-[#47526B]">
                    Windows 10/11 (64-bit) &amp; Standalone Offline Application
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDownloadModal(false)}
                aria-label="Close download modal"
                className="rounded-lg p-1.5 text-[#47526B] hover:bg-[#F4EBE0] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-[#EBE3D8] bg-[#FCFAF7] p-4 space-y-2">
                <p className="font-semibold text-[#0A1428] text-sm">
                  Windows Desktop Application (.exe &amp; .zip)
                </p>
                <p className="text-[#47526B] leading-relaxed">
                  Packaged Windows binaries are built in{' '}
                  <code className="font-mono-num bg-white px-1.5 py-0.5 rounded border border-[#EBE3D8]">
                    release/win-unpacked/NexBill Retail OS.exe
                  </code>{' '}
                  and{' '}
                  <code className="font-mono-num bg-white px-1.5 py-0.5 rounded border border-[#EBE3D8]">
                    release/NexBill Retail OS-1.0.0-win.zip
                  </code>
                  .
                </p>
              </div>

              <div className="rounded-lg border border-[#EBE3D8] bg-[#F7F4EF] p-4 space-y-2.5">
                <p className="font-semibold text-[#0A1428] text-sm flex items-center gap-2">
                  <Laptop className="h-4 w-4 text-[#0A1428]" />
                  Install Directly From Browser
                </p>
                <button
                  type="button"
                  onClick={handleInstallStandalone}
                  className="btn-burnt inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Install Application
                </button>
                {installNotice && (
                  <p className="text-[11px] text-[#0A1428] font-medium pt-1">{installNotice}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
