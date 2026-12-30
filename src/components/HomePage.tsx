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
  Printer,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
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

type ShowcaseModeId = 'STORE' | 'KIOSK' | 'DARK_STORE';

const FEATURE_CARDS = [
  {
    id: 'billing',
    numeral: 'I · Counter Speed',
    title: 'Quick billing',
    description:
      'A calm checkout screen built around barcode speed so queues keep moving without hesitation.',
    icon: ShoppingCart,
    specs: ['F2 Barcode Scan', 'CGST + SGST Split', 'Cash · UPI · Card'],
  },
  {
    id: 'stock',
    numeral: 'II · Stock Integrity',
    title: 'Careful stock',
    description:
      'Track every branch shelf in real time with atomic stock locks, zero-stock alerts, and damage audits.',
    icon: Layers,
    specs: ['Shelf Ledger', 'Zero-Stock Watch', 'Batch & Damage'],
  },
  {
    id: 'offline',
    numeral: 'III · Continuity',
    title: 'Works offline',
    description:
      'Stay ready when connectivity drops with local WAL crash protection and silent automatic cloud sync.',
    icon: WifiOff,
    specs: ['WAL Crash-Safe', 'Zero-Busy Burst', 'Auto Sync'],
  },
] as const;

const RIBBON_PILLARS = [
  { label: 'Quick Billing Counters', icon: Barcode },
  { label: 'Branch Stock Ledger', icon: Layers },
  { label: 'Offline WAL Durability', icon: ShieldCheck },
  { label: 'Store · Kiosk · Dark Store', icon: Store },
  { label: 'Instant Tax Receipts', icon: Printer },
  { label: 'Express Dispatch Ready', icon: Truck },
] as const;

const SHOP_FLOOR_GALLERY = [
  {
    numeral: '01',
    image: './assets/inventory-aisle-bg.jpg',
    alt: 'Warm sunlit wooden supermarket shelves neatly arranged with glass jars and fresh produce baskets',
    caption: 'Every shelf in order',
    subtitle: 'Category-wise inventory & clear balance tracking',
  },
  {
    numeral: '02',
    image: './assets/retail-counter-showcase.jpg',
    alt: 'Clean solid oak retail counter topped with a serene countertop POS terminal',
    caption: 'Every item in its place',
    subtitle: 'Distraction-free billing designed for speed',
  },
  {
    numeral: '03',
    image: './assets/payments-executive-bg.jpg',
    alt: 'Dark stone and walnut payment counter with a modern point-of-sale settlement terminal',
    caption: 'Every rupee settled calmly',
    subtitle: 'Separate Cash, UPI, and Card collection visibility',
  },
] as const;

const SHOWCASE_MODES: Record<
  ShowcaseModeId,
  {
    label: string;
    shortTag: string;
    icon: React.FC<{ className?: string }>;
    counterTitle: string;
    steps: ReadonlyArray<{
      step: string;
      title: string;
      detail: string;
      statusBadge: string;
      lines: ReadonlyArray<{
        name: string;
        qty: string;
        rate: string;
        gst: string;
      }>;
      totalText: string;
      footerNote: string;
    }>;
  }
> = {
  STORE: {
    label: 'Store Counter',
    shortTag: 'SUPERMARKET POS',
    icon: Store,
    counterTitle: 'Counter 01 · Retail Floor',
    steps: [
      {
        step: '01',
        title: 'Add the items',
        detail:
          'Scan barcodes or pick shelf items directly. Branch rates, batches, and stock availability lock cleanly in memory.',
        statusBadge: 'Barcode Ready · In Stock',
        lines: [
          { name: 'Organic Jasmine Tea 250g', qty: '2 × ₹180.00', rate: '₹360.00', gst: 'GST 5%' },
          { name: 'Multigrain Sourdough Loaf', qty: '1 × ₹95.00', rate: '₹95.00', gst: 'GST 5%' },
        ],
        totalText: '₹455.00 Subtotal',
        footerNote: 'Step 01 · Instant local catalog resolution active',
      },
      {
        step: '02',
        title: 'Check the total',
        detail:
          'Exact paise arithmetic calculates CGST and SGST per slab while Manager PIN verification protects price overrides.',
        statusBadge: 'Tax & Discounts Verified',
        lines: [
          { name: 'Taxable Basket Value', qty: '3 Units', rate: '₹433.34', gst: 'Verified' },
          { name: 'CGST (2.5%) + SGST (2.5%)', qty: 'Auto Split', rate: '₹21.66', gst: 'Tax Slab' },
        ],
        totalText: '₹455.00 Net Payable',
        footerNote: 'Step 02 · Zero rounding drift integer ledger',
      },
      {
        step: '03',
        title: 'Close the sale',
        detail:
          'Settle via Cash, UPI, or Card, print a crisp thermal or A4 tax invoice, and commit branch stock atomically.',
        statusBadge: 'Invoice Printed · Settled',
        lines: [
          { name: 'UPI Verified · Ref #TXN9042', qty: 'Instant', rate: '₹455.00', gst: 'Settled' },
          { name: 'Branch Stock Ledger & Vault', qty: '-3 Units', rate: 'WAL Safe', gst: 'Backed Up' },
        ],
        totalText: 'INV-0481 Completed',
        footerNote: 'Step 03 · Tax bill stored and daily backup updated',
      },
    ],
  },
  KIOSK: {
    label: 'Express Kiosk',
    shortTag: 'QUICK COUNTER',
    icon: ShoppingCart,
    counterTitle: 'Kiosk 02 · Express Pickup',
    steps: [
      {
        step: '01',
        title: 'Tap quick menu',
        detail:
          'Select high-velocity menu items with crisp category visuals built for fast counter queues and takeaway service.',
        statusBadge: 'Express Menu Open',
        lines: [
          { name: 'Paneer Tikka Sourdough Wrap', qty: '2 × ₹165.00', rate: '₹330.00', gst: 'GST 5%' },
          { name: 'Cold Brew Tonic 300ml', qty: '2 × ₹120.00', rate: '₹240.00', gst: 'GST 12%' },
        ],
        totalText: 'Token #K-148 Queue',
        footerNote: 'Step 01 · Single-tap express basket building',
      },
      {
        step: '02',
        title: 'Confirm order & GST',
        detail:
          'Review kitchen/counter notes, combo offers, and GST summary in a clean split panel with zero clutter.',
        statusBadge: 'Token Confirmed',
        lines: [
          { name: 'Order K-148 · Express Pack', qty: '4 Items', rate: '₹526.78', gst: 'Pre-Tax' },
          { name: 'Combined CGST + SGST', qty: 'Slab Mix', rate: '₹43.22', gst: 'Computed' },
        ],
        totalText: '₹570.00 Due',
        footerNote: 'Step 02 · Order token queued for preparation',
      },
      {
        step: '03',
        title: 'Tap to pay & slip',
        detail:
          'Instant UPI QR or card settlement prints the customer pickup token immediately—even if Wi-Fi blinks.',
        statusBadge: 'Pickup Token Ready',
        lines: [
          { name: 'Card Terminal · Auth Verified', qty: 'Settled', rate: '₹570.00', gst: 'Approved' },
          { name: 'Token #K-148 Kitchen Slip', qty: 'Printed', rate: 'Active', gst: 'Ready' },
        ],
        totalText: 'Paid · Token #K-148',
        footerNote: 'Step 03 · Kiosk menu stock deducted cleanly',
      },
    ],
  },
  DARK_STORE: {
    label: 'Dark Store',
    shortTag: 'FULFILLMENT CENTER',
    icon: PackageCheck,
    counterTitle: 'Zone A · Online Dispatch',
    steps: [
      {
        step: '01',
        title: 'Receive digital order',
        detail:
          'Digital delivery orders route cleanly into the warehouse pick queue with bin references and SLA timers.',
        statusBadge: 'SLA 10–20 min · New',
        lines: [
          { name: 'Order DS-1009 · Sector 1 (1.2 km)', qty: '4 Items', rate: 'Aisle B-04', gst: 'Priority' },
          { name: 'A2 Cultured Buffalo Milk 1L', qty: '2 × ₹92.00', rate: 'Bin C-12', gst: 'Cold Chain' },
        ],
        totalText: 'BAG-1009 Assigned',
        footerNote: 'Step 01 · Warehouse picker alerted cleanly',
      },
      {
        step: '02',
        title: 'Pick & verify bag',
        detail:
          'Check off warehouse shelves aisle-by-aisle, verify expiry and bag seal counts before handoff.',
        statusBadge: '4/4 Picked · Sealed',
        lines: [
          { name: 'Pick-List Verification', qty: '4 / 4', rate: '100% Match', gst: 'Barcode OK' },
          { name: 'Tamper-Evident Bag #1009', qty: 'Sealed', rate: 'Weight OK', gst: 'Ready' },
        ],
        totalText: 'Packed & Verified',
        footerNote: 'Step 02 · Stock deducted cleanly per bin',
      },
      {
        step: '03',
        title: 'Hand over & slip',
        detail:
          'Print the customer packing slip, hand over to the delivery executive, and record delivered completion in Sales.',
        statusBadge: 'Out For Delivery',
        lines: [
          { name: 'Packing Slip · BAG-1009', qty: 'Printed', rate: 'Signed', gst: 'Audit Safe' },
          { name: 'Delivery Partner Handoff', qty: 'Verified', rate: '11m 40s', gst: 'Within SLA' },
        ],
        totalText: 'DS-1009 Dispatched',
        footerNote: 'Step 03 · Logged cleanly in Dark Store Sales & Vault',
      },
    ],
  },
};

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
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );

    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, []);

  return containerRef;
}

export const HomePage: React.FC<HomePageProps> = ({
  isDesktopApp,
  onOpenSignIn,
}) => {
  const pageScrollRef = useScrollReveal();
  const [proverbIdx, setProverbIdx] = useState(0);
  const [showcaseMode, setShowcaseMode] = useState<ShowcaseModeId>('STORE');
  const [activeWorkflowIdx, setActiveWorkflowIdx] = useState(0);
  const [userPinnedStep, setUserPinnedStep] = useState(false);
  const [scrolledHeader, setScrolledHeader] = useState(false);
  const [activeNavSection, setActiveNavSection] = useState<'features' | 'storefront' | 'how-it-works' | null>(null);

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

  // Subtle auto-progression inside How It Works preview unless pinned by user click
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || userPinnedStep) return;

    const timer = setInterval(() => {
      setActiveWorkflowIdx((idx) => (idx + 1) % 3);
    }, 6500);
    return () => clearInterval(timer);
  }, [userPinnedStep, showcaseMode]);

  // Smooth active nav underline tracking + sticky header scroll shadow
  useEffect(() => {
    const scroller = pageScrollRef.current;
    if (!scroller) return;

    const sectionIds: Array<'features' | 'storefront' | 'how-it-works'> = [
      'features',
      'storefront',
      'how-it-works',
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

  // Escape key dismissal for open modals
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

  const proverb = RETAIL_PROVERBS[proverbIdx % RETAIL_PROVERBS.length];
  const activeModeConfig = SHOWCASE_MODES[showcaseMode];
  const activeStep = activeModeConfig.steps[activeWorkflowIdx] ?? activeModeConfig.steps[0];
  const ActiveModeIcon = activeModeConfig.icon;

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#FCFAF7] text-[#0A1428]">
      <DesktopTitleBar title="NexBill Retail OS" />

      <div ref={pageScrollRef} className="relative flex-1 min-h-0 overflow-y-auto scroll-smooth">
        {/* Subtle 2% paper grain film across linen surfaces */}
        <div
          aria-hidden="true"
          className="paper-grain pointer-events-none fixed inset-0 z-10"
        />

        <div className="relative z-20 min-h-full flex flex-col">
          {/* 1. Sticky Frosted Architectural Navigation Header (Zero Admin Links, Single Sign In CTA) */}
          <header
            className={`sticky top-0 z-40 transition-all duration-300 border-b ${
              scrolledHeader
                ? 'border-[#E2D6C8]/95 bg-[#FCFAF7]/92 backdrop-blur-xl shadow-[0_14px_34px_-22px_rgba(10,20,40,0.22)]'
                : 'border-[#ECE2D6]/90 bg-[#FCFAF7]/80 backdrop-blur-md'
            }`}
          >
            <div className="mx-auto flex max-w-[1240px] items-center justify-between px-6 py-3.5 md:px-10">
              <NexBillBrand variant="full" size="md" />

              <div className="flex items-center gap-7">
                <nav className="hidden md:flex items-center gap-7 text-xs font-semibold text-[#47526B]">
                  {(
                    [
                      { id: 'features', label: 'Features' },
                      { id: 'storefront', label: 'Shop Floor' },
                      { id: 'how-it-works', label: 'How It Works' },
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

                <div className="flex items-center gap-2.5">
                  {!isDesktopApp && (
                    <button
                      type="button"
                      onClick={() => setShowDownloadModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DAD0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A1428] shadow-2xs hover:border-[#C2440F] hover:text-[#C2440F] transition-all cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-[#C2440F]" />
                      Desktop App
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onOpenSignIn}
                    className="btn-burnt group inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <LogIn className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                    Sign In
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* 2. Hero — Sunlit Architectural Composition (Clean plaster fade into store interior) */}
          <section className="relative flex flex-col justify-between overflow-hidden bg-[#F7F3ED] min-h-[600px] lg:min-h-[680px]">
            <img
              src="./assets/hero-retail-bg.jpg"
              alt="Sunlit architectural retail interior with curved plaster walls, oak islands, and copper pendant lights"
              loading="eager"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[70%_center] sm:object-center animate-photo-drift"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(96deg, rgba(252,250,247,0.97) 0%, rgba(252,250,247,0.91) 35%, rgba(252,250,247,0.48) 54%, rgba(252,250,247,0.06) 72%, rgba(252,250,247,0.0) 86%)',
              }}
            />
            {/* Bottom warm plinth gradient so hero baseline remains anchored over sunlit flooring */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#FCFAF7]/90 via-[#FCFAF7]/45 to-transparent"
            />

            <div className="relative z-10 mx-auto max-w-[1240px] w-full flex-1 flex flex-col justify-between px-6 pt-16 pb-10 md:px-10 md:pt-24 md:pb-12">
              <div className="max-w-[610px] space-y-6">
                <div className="inline-flex items-center gap-2.5 animate-editorial-item">
                  <span className="h-[1.5px] w-5 bg-[#C2440F]" />
                  <span className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#C2440F]">
                    Retail Operating System
                  </span>
                </div>

                <h1 className="font-serif-editorial text-[2.55rem] sm:text-[3.4rem] lg:text-[4.05rem] font-normal leading-[1.06] tracking-[-0.028em] text-[#0A1428]">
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
                        style={{ animationDelay: `${300 + idx * 85}ms` }}
                        className="animate-word-rise"
                      >
                        {word}
                      </span>
                    ))}
                  </span>
                </h1>

                <p
                  style={{ animationDelay: '520ms' }}
                  className="text-[16.5px] sm:text-[18px] leading-[1.62] text-[#47526B] max-w-[465px] animate-editorial-item"
                >
                  Simple, calm billing and branch stock control engineered for supermarkets, express
                  kiosks, and quick-commerce dark stores.
                </p>

                <div
                  style={{ animationDelay: '600ms' }}
                  className="flex flex-wrap items-center gap-5 pt-2 animate-editorial-item"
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
                    onClick={() => scrollToSection('how-it-works')}
                    className="group inline-flex items-center gap-2 py-2 text-xs font-semibold text-[#0A1428] border-b border-[#0A1428]/25 hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                  >
                    See how it works
                    <ArrowRight className="h-3.5 w-3.5 opacity-70 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </button>
                </div>
              </div>

              {/* Clean Typographic Architectural Base Line (Zero pill/telemetry clutter) */}
              <div
                style={{ animationDelay: '680ms' }}
                className="mt-14 pt-6 border-t border-[#0A1428]/10 grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl animate-editorial-item"
              >
                <div className="space-y-0.5">
                  <p className="font-mono-num text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                    01 · Supermarket Store
                  </p>
                  <p className="text-xs font-medium text-[#0A1428]">
                    Full counter billing, stock ledger &amp; tax bills
                  </p>
                </div>
                <div className="space-y-0.5">
                  <p className="font-mono-num text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                    02 · Express Kiosk
                  </p>
                  <p className="text-xs font-medium text-[#0A1428]">
                    Rapid menu checkout &amp; order tokens
                  </p>
                </div>
                <div className="space-y-0.5">
                  <p className="font-mono-num text-[10px] font-bold uppercase tracking-[0.18em] text-[#C2440F]">
                    03 · Dark Store
                  </p>
                  <p className="text-xs font-medium text-[#0A1428]">
                    Aisle bin picking, packing &amp; rider dispatch
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Deep Navy Capabilities Ribbon (Smooth architectural loop, pauses on hover) */}
          <div className="overflow-hidden border-y border-[#1A2A48] bg-[#0A1428] py-3.5 text-[#FCFAF7]">
            <div className="flex w-max animate-ribbon-loop">
              {[0, 1].map((dup) => (
                <div key={dup} className="flex shrink-0 items-center gap-10 pr-10">
                  {RIBBON_PILLARS.map((pillar) => {
                    const Icon = pillar.icon;
                    return (
                      <div key={`${dup}-${pillar.label}`} className="flex items-center gap-2.5 text-xs font-medium tracking-[0.02em] text-[#E6ECF7]">
                        <Icon className="h-3.5 w-3.5 text-[#F29A63] shrink-0" />
                        <span>{pillar.label}</span>
                        <span aria-hidden="true" className="ml-6 h-1 w-1 rounded-full bg-[#C2440F]" />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* 4. "Everything your store needs" — Three Porcelain Arched Architectural Cards */}
          <section id="features" className="scroll-mt-16 py-24 md:py-28 bg-[#FCFAF7]">
            <div className="mx-auto max-w-[1240px] px-6 md:px-10 space-y-14">
              <div className="nex-reveal flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-[#EBE3D8] pb-8">
                <div className="max-w-xl space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#C2440F]">
                    Core Architecture
                  </p>
                  <h2 className="font-serif-editorial text-[2.15rem] sm:text-[2.9rem] font-normal leading-tight text-[#0A1428]">
                    Everything your store needs
                  </h2>
                </div>
                <p className="text-[16px] text-[#47526B] leading-relaxed max-w-md">
                  Designed around real retail floors so counters move quickly while books and shelves
                  stay reconcilable down to the single unit.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-8 lg:gap-10">
                {FEATURE_CARDS.map((card, idx) => {
                  const Icon = card.icon;
                  return (
                    <article
                      key={card.id}
                      style={{ transitionDelay: `${idx * 90}ms` }}
                      className="nex-reveal nex-sheen-card group relative flex flex-col justify-between rounded-t-[105px] lg:rounded-t-[140px] rounded-b-2xl border border-[#E6DAD0] bg-white px-7 pt-14 pb-7 text-center shadow-[0_18px_46px_-26px_rgba(10,20,40,0.16)] ring-1 ring-[#F2CDB3]/25 ring-offset-[5px] ring-offset-[#FCFAF7] transition-all duration-300 hover:-translate-y-2 hover:border-[#C2440F]/55 hover:shadow-[0_28px_58px_-24px_rgba(194,68,15,0.26)]"
                    >
                      <div className="space-y-4">
                        <p className="font-mono-num text-[10px] font-semibold uppercase tracking-[0.18em] text-[#C2440F]/85">
                          {card.numeral}
                        </p>

                        <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full border border-[#F2CDB3] bg-gradient-to-br from-[#FFF8F2] to-[#FCEEE3] text-[#C2440F] shadow-2xs transition-transform duration-300 group-hover:scale-110">
                          <Icon className="h-5 w-5" />
                        </div>

                        <h3 className="font-serif-editorial text-[1.65rem] font-normal text-[#0A1428] group-hover:text-[#C2440F] transition-colors">
                          {card.title}
                        </h3>

                        <p className="text-[15px] leading-relaxed text-[#47526B]">
                          {card.description}
                        </p>
                      </div>

                      <div className="mt-7 pt-4 border-t border-[#F0E8DE] flex items-center justify-center gap-2 font-mono-num text-[10px] font-medium text-[#76839B]">
                        {card.specs.map((spec, sIdx) => (
                          <React.Fragment key={spec}>
                            {sIdx > 0 && <span className="text-[#C2440F]/50">·</span>}
                            <span>{spec}</span>
                          </React.Fragment>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 5. "Made for real shop floors" — Museum Arch Photography Trio (Zero photo overlays) */}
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
            <div className="relative z-10 mx-auto max-w-[1240px] px-6 md:px-10 space-y-14">
              <div className="nex-reveal flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-[#E3D6C6] pb-8">
                <div className="space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#C2440F]">
                    Calm Presence
                  </p>
                  <h2 className="font-serif-editorial text-[2.15rem] sm:text-[2.9rem] font-normal leading-tight text-[#0A1428]">
                    Made for real shop floors
                  </h2>
                </div>
                <p className="text-[15.5px] text-[#47526B] max-w-sm leading-relaxed">
                  Crafted to sit harmoniously inside neighborhood grocers, modern aisles, and
                  multi-branch fulfillment rooms alike.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-9">
                {SHOP_FLOOR_GALLERY.map((item, idx) => (
                  <figure
                    key={item.caption}
                    style={{ transitionDelay: `${idx * 90}ms` }}
                    className="nex-reveal group space-y-4 text-center"
                  >
                    <div className="overflow-hidden rounded-t-[135px] lg:rounded-t-[175px] rounded-b-2xl border border-[#E4D7C7] bg-white p-2.5 shadow-[0_24px_54px_-28px_rgba(10,20,40,0.2)] ring-1 ring-[#F2CDB3]/35 ring-offset-4 ring-offset-[#F4EBE0] transition-all duration-300 group-hover:-translate-y-2 group-hover:border-[#C2440F]/50 group-hover:shadow-[0_32px_64px_-26px_rgba(194,68,15,0.26)]">
                      <div className="relative overflow-hidden rounded-t-[125px] lg:rounded-t-[165px] rounded-b-xl aspect-[4/5]">
                        <img
                          src={item.image}
                          alt={item.alt}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06]"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <p className="font-mono-num text-[10px] font-bold uppercase tracking-[0.2em] text-[#C2440F]/85">
                        PLATE {item.numeral}
                      </p>
                      <figcaption className="font-serif-editorial text-[1.4rem] text-[#0A1428] group-hover:text-[#C2440F] transition-colors">
                        {item.caption}
                      </figcaption>
                      <p className="text-xs text-[#47526B]">{item.subtitle}</p>
                    </div>
                  </figure>
                ))}
              </div>
            </div>
          </section>

          {/* 6. Navy Architectural Showcase — Interactive Format & Counter Flow Preview */}
          <section
            id="how-it-works"
            className="scroll-mt-16 relative overflow-hidden py-24 md:py-28 bg-gradient-to-br from-[#0A1428] via-[#0E1D3B] to-[#13264B] text-white"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#C2440F]/18 blur-3xl animate-ambient-drift"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 bottom-0 h-72 w-72 rounded-full bg-[#F29A63]/10 blur-3xl"
            />

            <div className="relative z-10 mx-auto max-w-[1240px] px-6 md:px-10 space-y-10">
              {/* Format Switcher Header */}
              <div className="nex-reveal flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between border-b border-white/10 pb-8">
                <div className="space-y-2.5 max-w-lg">
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#F29A63]">
                    How It Works
                  </p>
                  <h2 className="font-serif-editorial text-[2.15rem] sm:text-[2.9rem] font-normal leading-tight text-white">
                    A calmer way to bill
                  </h2>
                  <p className="text-[15.5px] text-[#C8D2E3] leading-relaxed">
                    Switch between Store, Kiosk, or Dark Store modes below to inspect every counter
                    step cleanly.
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Retail operating format preview"
                  className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] p-1.5 backdrop-blur-sm self-start lg:self-auto"
                >
                  {(Object.keys(SHOWCASE_MODES) as ShowcaseModeId[]).map((modeKey) => {
                    const m = SHOWCASE_MODES[modeKey];
                    const ModeIcon = m.icon;
                    const active = modeKey === showcaseMode;
                    return (
                      <button
                        key={modeKey}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setShowcaseMode(modeKey);
                          setActiveWorkflowIdx(0);
                          setUserPinnedStep(false);
                        }}
                        className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-[#C2440F] text-white shadow-sm'
                            : 'text-[#C8D2E3] hover:text-white hover:bg-white/[0.07]'
                        }`}
                      >
                        <ModeIcon className="h-3.5 w-3.5" />
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                {/* Left Step Selector */}
                <div className="lg:col-span-5 space-y-3">
                  {activeModeConfig.steps.map((st, idx) => {
                    const active = idx === activeWorkflowIdx;
                    return (
                      <button
                        key={`${showcaseMode}-${st.step}`}
                        type="button"
                        onClick={() => {
                          setActiveWorkflowIdx(idx);
                          setUserPinnedStep(true);
                        }}
                        className={`relative w-full overflow-hidden text-left rounded-xl border p-4.5 transition-all duration-200 cursor-pointer ${
                          active
                            ? 'border-[#C2440F] bg-white/[0.09] shadow-[0_14px_30px_-18px_rgba(194,68,15,0.45)]'
                            : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06] hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <span className="font-mono-num text-xs font-bold text-[#F29A63]">
                              {st.step}
                            </span>
                            <span className="font-display text-base font-semibold text-white">
                              {st.title}
                            </span>
                          </div>
                          {active && (
                            <span className="h-1.5 w-1.5 rounded-full bg-[#F29A63]" />
                          )}
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#B9C5D9] pl-7">
                          {st.detail}
                        </p>
                        {active && !userPinnedStep && (
                          <div
                            key={`prog-${showcaseMode}-${activeWorkflowIdx}`}
                            className="mt-3 ml-7 h-[2px] rounded-full bg-white/10 overflow-hidden"
                          >
                            <div className="h-full bg-[#F29A63] animate-showcase-progress" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Right Precision Terminal Preview */}
                <div className="lg:col-span-7">
                  <div className="rounded-2xl border border-[#F29A63]/35 bg-[#081020]/70 p-2.5 shadow-2xl">
                    <div
                      key={`${showcaseMode}-${activeStep.step}`}
                      className="rounded-xl border border-[#C2440F]/80 bg-[#FCFAF7] text-[#0A1428] overflow-hidden animate-showcase-reveal"
                    >
                      <div className="border-b border-[#EBE3D8] bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-xs font-semibold text-[#0A1428]">
                          <ActiveModeIcon className="h-4 w-4 text-[#C2440F]" />
                          <span>{activeModeConfig.counterTitle}</span>
                          <span className="text-[#C7BBAE]">·</span>
                          <span className="text-[#47526B] font-medium">{activeStep.title}</span>
                        </div>
                        <span className="rounded-full border border-[#F2CDB3] bg-[#FFF4EC] px-3 py-0.5 text-[11px] font-semibold text-[#C2440F]">
                          {activeStep.statusBadge}
                        </span>
                      </div>

                      <div className="p-6 space-y-5">
                        <div className="divide-y divide-[#EBE3D8] rounded-xl border border-[#EBE3D8] bg-white overflow-hidden">
                          {activeStep.lines.map((row) => (
                            <div
                              key={row.name}
                              className="flex items-center justify-between gap-4 px-4 py-3.5 text-xs hover:bg-[#FCFAF7] transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-[#0A1428] truncate">{row.name}</p>
                                <p className="text-[#47526B] mt-0.5 font-mono-num">
                                  {row.qty} · {row.gst}
                                </p>
                              </div>
                              <span className="font-mono-num text-sm font-bold text-[#0A1428] shrink-0">
                                {row.rate}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="rounded-xl border border-[#EBE3D8] bg-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-xs text-[#47526B]">
                            <Printer className="h-4 w-4 text-[#C2440F]" />
                            <span>{activeStep.footerNote}</span>
                          </div>
                          <span className="font-mono-num text-lg font-bold text-[#C2440F]">
                            {activeStep.totalText}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 7. Cream Quote Manifesto Band (Interactive Proverb Switcher) */}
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

          {/* 8. Quiet Closing Statement (Zero duplicate CTA buttons) */}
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

          {/* 9. Clean Balanced Footer */}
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
          <div className="w-full max-w-md rounded-2xl border border-[#E6DAD0] bg-[#FCFAF7] p-6 md:p-7 shadow-2xl space-y-5 animate-card-enter">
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
          <div className="w-full max-w-xl rounded-2xl border border-[#E6DAD0] bg-white p-6 md:p-7 shadow-2xl space-y-5 animate-card-enter">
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
