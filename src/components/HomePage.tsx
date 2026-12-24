import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  CheckCircle2,
  CreditCard,
  Download,
  Laptop,
  Layers,
  LogIn,
  Package,
  Printer,
  ShieldCheck,
  ShoppingCart,
  Store,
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

const RIBBON_ITEMS = [
  { label: 'Billing counters', icon: ShoppingCart },
  { label: 'Branch stock', icon: Package },
  { label: 'Offline ready', icon: WifiOff },
  { label: 'Modern retail', icon: Store },
  { label: 'GST compliant', icon: ShieldCheck },
  { label: 'Cash & UPI ready', icon: CreditCard },
] as const;

const FEATURE_CARDS = [
  {
    id: 'billing',
    title: 'Quick billing',
    description: 'A clean counter screen that keeps the queue moving without hesitation.',
    icon: ShoppingCart,
  },
  {
    id: 'stock',
    title: 'Careful stock',
    description: 'See what each branch holds, shelf by shelf, with batch and expiry clarity.',
    icon: Layers,
  },
  {
    id: 'offline',
    title: 'Works offline',
    description: 'Stay ready at the counter when the internet drops; bills sync cleanly later.',
    icon: WifiOff,
  },
] as const;

const SHOP_FLOOR_GALLERY = [
  {
    image: './assets/inventory-aisle-bg.jpg',
    alt: 'Warm sunlit wooden supermarket shelves neatly arranged with glass jars and groceries',
    caption: 'Every shelf in order',
  },
  {
    image: './assets/retail-counter-showcase.jpg',
    alt: 'Clean oak retail counter topped with a sleek modern POS display',
    caption: 'Every item in its place',
  },
  {
    image: './assets/hero-retail-bg.jpg',
    alt: 'Bright modern market space lit by warm copper pendant lamps and skylights',
    caption: 'Every store in clear light',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Add the items',
    detail:
      'Scan a barcode, type a SKU, or pick catalog items directly. Active branch prices and GST rates resolve instantaneously offline.',
    statusBadge: 'Scan & Basket Open',
    lines: [
      { name: 'Barcode Lookup · Branch Catalog', qty: 'F2 Scan', rate: 'Resolved', gst: 'Branch Price' },
      { name: 'Inventory Check · Local Lock', qty: 'Atomic', rate: 'Verified', gst: 'In Stock' },
    ],
    totalText: 'Ready for Billing',
    footerNote: 'Step 01 · Instant local catalog resolution active',
  },
  {
    step: '02',
    title: 'Check the total',
    detail:
      'CGST and SGST calculate automatically per item slab while Manager PIN permissions safeguard store discounts cleanly.',
    statusBadge: 'Tax & Discounts Verified',
    lines: [
      { name: 'Taxable Value & Line Discounts', qty: 'Authoritative', rate: 'Exact Paise', gst: 'Verified' },
      { name: 'Tax Breakdown · CGST + SGST', qty: 'Auto Split', rate: 'Computed', gst: 'GST Ready' },
    ],
    totalText: 'Bill Total Finalized',
    footerNote: 'Step 02 · Exact integer calculation verified',
  },
  {
    step: '03',
    title: 'Close the sale',
    detail:
      'Collect cash with exact change calculation or accept digital payments, print the customer receipt, and log branch stock.',
    statusBadge: 'Receipt Ready · Stock Updated',
    lines: [
      { name: 'Payment Tender · Cash / UPI / Card', qty: 'Settled', rate: 'Recorded', gst: 'Verified' },
      { name: 'Branch Stock Ledger & Outbox', qty: 'Updated', rate: 'Committed', gst: 'Sync Safe' },
    ],
    totalText: 'Sale Completed',
    footerNote: 'Step 03 · Receipt printed and stored locally',
  },
] as const;

export const HomePage: React.FC<HomePageProps> = ({
  isDesktopApp,
  onOpenSignIn,
}) => {
  const [proverbIdx, setProverbIdx] = useState(0);
  const [activeWorkflowIdx, setActiveWorkflowIdx] = useState(0);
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

  useEffect(() => {
    const cycle = setInterval(() => {
      setProverbIdx((i) => i + 1);
    }, 9000);
    return () => clearInterval(cycle);
  }, []);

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
  const activeStep = WORKFLOW_STEPS[activeWorkflowIdx] ?? WORKFLOW_STEPS[0];

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-[#FCFAF7] text-[#0A1428]">
      <DesktopTitleBar title="NexBill Retail OS" />

      <div className="flex-1 min-h-0 overflow-y-auto scroll-smooth">
        <div className="min-h-full flex flex-col">
          {/* 1. Sticky Frosted Navigation Header (Single Sign In CTA, Zero Admin Links) */}
          <header className="sticky top-0 z-30 border-b border-[#EBE3D8] bg-[#FCFAF7]/92 backdrop-blur-md">
            <div className="mx-auto flex max-w-[1240px] items-center justify-between px-6 py-3.5 md:px-10">
              <NexBillBrand variant="full" size="md" />

              <div className="flex items-center gap-6">
                <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-[#47526B]">
                  <button
                    type="button"
                    onClick={() => scrollToSection('features')}
                    className="hover:text-[#0A1428] transition-colors cursor-pointer"
                  >
                    Features
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('storefront')}
                    className="hover:text-[#0A1428] transition-colors cursor-pointer"
                  >
                    Shop Floor
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('how-it-works')}
                    className="hover:text-[#0A1428] transition-colors cursor-pointer"
                  >
                    How It Works
                  </button>
                </nav>

                <div className="flex items-center gap-2.5">
                  {!isDesktopApp && (
                    <button
                      type="button"
                      onClick={() => setShowDownloadModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#EBE3D8] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] transition-colors cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-[#C2440F]" />
                      Desktop App
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onOpenSignIn}
                    className="btn-burnt inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Sign In
                  </button>
                </div>
              </div>
            </div>
          </header>

          {/* 2. Hero — Exact Approved Sunlit Store Composition */}
          <section className="relative flex items-center overflow-hidden bg-[#F7F4EF] min-h-[540px] lg:min-h-[600px]">
            <img
              src="./assets/hero-retail-bg.jpg"
              alt="Sunlit architectural retail store interior with copper lamps and oak fixtures"
              loading="eager"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[68%_center] sm:object-center"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(92deg, rgba(252,250,247,0.92) 0%, rgba(252,250,247,0.72) 34%, rgba(252,250,247,0.14) 52%, rgba(252,250,247,0.0) 68%)',
              }}
            />

            <div className="relative z-10 mx-auto max-w-[1240px] w-full px-6 py-14 md:px-10 md:py-20">
              <div className="max-w-lg space-y-6 animate-card-enter">
                <div className="flex items-center gap-3">
                  <span className="h-px w-8 bg-[#C2440F]" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#C2440F]">
                    Retail Operating System
                  </span>
                </div>

                <h1 className="font-serif-editorial text-[2.85rem] sm:text-[3.75rem] lg:text-[4.2rem] font-normal leading-[1.06] tracking-[-0.02em] text-[#0A1428]">
                  Grace at the counter.{' '}
                  <span className="block italic text-[#C2440F] mt-1">
                    Clarity in every store.
                  </span>
                </h1>

                <p className="text-[16px] sm:text-[18px] leading-relaxed text-[#47526B] max-w-md">
                  Simple, elegant billing and stock software built for supermarkets and multi-branch
                  retail shops.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDemoSuccess(null);
                      setDemoError(null);
                      setShowDemoModal(true);
                    }}
                    className="btn-burnt inline-flex items-center gap-2 rounded-lg px-5 py-3 text-xs font-semibold cursor-pointer"
                  >
                    Book a demo
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('how-it-works')}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#D5CAC0] bg-white/85 px-5 py-3 text-xs font-semibold text-[#0A1428] hover:border-[#C2440F] hover:text-[#C2440F] transition-colors cursor-pointer"
                  >
                    See how it works
                  </button>
                </div>

                <blockquote
                  onClick={() => setProverbIdx((i) => i + 1)}
                  title="Read next merchant proverb"
                  className="border-t border-[#EBE3D8] pt-5 cursor-pointer"
                >
                  <p
                    key={proverbIdx}
                    className="font-serif-editorial italic text-[17px] leading-snug text-[#0A1428] animate-proverb-swap"
                  >
                    “{proverb.quote}”
                  </p>
                  <footer className="mt-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#47526B]">
                    — {proverb.attribution}
                  </footer>
                </blockquote>
              </div>
            </div>
          </section>

          {/* 3. Navy Ribbon Scrolling Smoothly */}
          <div className="bg-[#0A1428] text-white overflow-hidden border-y border-white/10 py-3.5">
            <div className="flex w-max animate-ribbon-loop">
              {[0, 1].map((dup) => (
                <div key={dup} className="flex items-center gap-12 px-6 shrink-0">
                  {RIBBON_ITEMS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={`${dup}-${item.label}`} className="flex items-center gap-2.5 text-xs font-medium tracking-wide text-[#F4EBE0]">
                        <Icon className="h-4 w-4 text-[#F29A63]" />
                        <span>{item.label}</span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* 4. "Everything your store needs" — Three Arched White Cards */}
          <section id="features" className="py-20 md:py-24 bg-[#FCFAF7]">
            <div className="mx-auto max-w-[1240px] px-6 md:px-10 space-y-12">
              <div className="max-w-2xl space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C2440F]">
                  Core Capabilities
                </p>
                <h2 className="font-serif-editorial text-[2.1rem] sm:text-[2.85rem] font-normal leading-tight text-[#0A1428]">
                  Everything your store needs
                </h2>
                <p className="text-[17px] text-[#47526B] leading-relaxed">
                  Designed around real retail workflows so cashiers move quickly and owners keep
                  clean books across every branch.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
                {FEATURE_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <div
                      key={card.id}
                      className="rounded-t-[80px] rounded-b-xl border border-[#EBE3D8] bg-white p-8 pt-10 text-center space-y-4 transition-all duration-300 hover:-translate-y-2 hover:border-[#C2440F]/50 hover:shadow-[0_14px_30px_-16px_rgba(194,68,15,0.22)]"
                    >
                      <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#F4EBE0] bg-[#FAF5EE] text-[#C2440F]">
                        <Icon className="h-5 w-5" />
                      </div>
                      <h3 className="font-serif-editorial text-2xl font-normal text-[#0A1428]">
                        {card.title}
                      </h3>
                      <p className="text-[15px] leading-relaxed text-[#47526B]">
                        {card.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 5. "Made for real shop floors" — Three Arched Pictures */}
          <section id="storefront" className="py-20 md:py-24 bg-[#F4EBE0]/55 border-y border-[#EBE3D8]">
            <div className="mx-auto max-w-[1240px] px-6 md:px-10 space-y-12">
              <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C2440F]">
                    Calm Presence
                  </p>
                  <h2 className="font-serif-editorial text-[2.1rem] sm:text-[2.85rem] font-normal leading-tight text-[#0A1428]">
                    Made for real shop floors
                  </h2>
                </div>
                <p className="text-[15px] text-[#47526B] max-w-sm">
                  Crafted to sit harmoniously inside sunlit neighborhood grocers and multi-counter
                  retail chains alike.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
                {SHOP_FLOOR_GALLERY.map((item) => (
                  <figure key={item.caption} className="group space-y-3.5 text-center">
                    <div className="overflow-hidden rounded-t-[140px] rounded-b-xl border border-[#EBE3D8] bg-white p-2 shadow-xs">
                      <div className="overflow-hidden rounded-t-[132px] rounded-b-lg aspect-[4/5]">
                        <img
                          src={item.image}
                          alt={item.alt}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                        />
                      </div>
                    </div>
                    <figcaption className="font-serif-editorial text-xl text-[#0A1428]">
                      {item.caption}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>

          {/* 6. Navy Showcase "How It Works — A calmer way to bill" */}
          <section id="how-it-works" className="py-20 md:py-24 bg-[#0A1428] text-white">
            <div className="mx-auto max-w-[1240px] px-6 md:px-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-5 space-y-7">
                <div className="space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F29A63]">
                    How It Works
                  </p>
                  <h2 className="font-serif-editorial text-[2.1rem] sm:text-[2.85rem] font-normal leading-tight text-white">
                    A calmer way to bill
                  </h2>
                  <p className="text-[16px] text-[#C8D2E3] leading-relaxed">
                    Every checkout follows a crisp three-step flow—select any step to preview how
                    your counter behaves.
                  </p>
                </div>

                <div className="space-y-3">
                  {WORKFLOW_STEPS.map((st, idx) => {
                    const active = idx === activeWorkflowIdx;
                    return (
                      <button
                        key={st.step}
                        type="button"
                        onClick={() => setActiveWorkflowIdx(idx)}
                        className={`w-full text-left rounded-xl border p-4 transition-all cursor-pointer ${
                          active
                            ? 'border-[#C2440F] bg-white/[0.08]'
                            : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-mono-num text-xs font-bold text-[#F29A63]">
                            {st.step}
                          </span>
                          <span className="font-display text-base font-semibold text-white">
                            {st.title}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-[#B9C5D9] pl-7">
                          {st.detail}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Interactive Billing Counter Preview Frame */}
              <div className="lg:col-span-7">
                <div
                  key={activeStep.step}
                  className="rounded-xl border border-[#C2440F] bg-[#FCFAF7] text-[#0A1428] overflow-hidden shadow-2xl animate-proverb-swap"
                >
                  <div className="border-b border-[#EBE3D8] bg-white px-5 py-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0A1428]">
                      <Barcode className="h-4 w-4 text-[#C2440F]" />
                      <span>Counter Till Preview · {activeStep.title}</span>
                    </div>
                    <span className="rounded bg-[#FFF2E8] px-2.5 py-1 text-[11px] font-semibold text-[#C2440F]">
                      {activeStep.statusBadge}
                    </span>
                  </div>

                  <div className="p-6 space-y-5">
                    <div className="divide-y divide-[#EBE3D8] rounded-lg border border-[#EBE3D8] bg-white">
                      {activeStep.lines.map((row) => (
                        <div
                          key={row.name}
                          className="flex items-center justify-between gap-4 px-4 py-3.5 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[#0A1428]">{row.name}</p>
                            <p className="text-[#47526B] mt-0.5 font-mono-num">
                              Qty {row.qty} · GST {row.gst}
                            </p>
                          </div>
                          <span className="font-mono-num text-sm font-bold text-[#0A1428]">
                            {row.rate}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-lg border border-[#EBE3D8] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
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
          </section>

          {/* 7. Cream Quote Band */}
          <section className="py-16 md:py-20 bg-[#F4EBE0] border-b border-[#EBE3D8]">
            <div className="mx-auto max-w-4xl px-6 text-center space-y-3">
              <p className="font-serif-editorial italic text-2xl sm:text-[2.2rem] leading-snug text-[#0A1428]">
                “A rupee counted well is a customer kept well.”
              </p>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#C2440F]">
                NexBill Retail Standard
              </p>
            </div>
          </section>

          {/* 8. Book a Demo Section */}
          <section className="py-20 md:py-24 bg-[#FCFAF7]">
            <div className="mx-auto max-w-3xl px-6 text-center space-y-5">
              <h2 className="font-serif-editorial text-[2.1rem] sm:text-[2.85rem] font-normal text-[#0A1428] leading-tight">
                Give your counter a better day
              </h2>
              <p className="text-[17px] text-[#47526B]">
                See NexBill at work in a store like yours.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setDemoSuccess(null);
                    setDemoError(null);
                    setShowDemoModal(true);
                  }}
                  className="btn-burnt inline-flex items-center gap-2 rounded-lg px-6 py-3.5 text-xs font-semibold cursor-pointer"
                >
                  Book a demo
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>

          {/* 9. Clean Minimal Footer */}
          <footer className="mt-auto border-t border-[#EBE3D8] bg-[#F7F4EF] py-6">
            <div className="mx-auto max-w-[1240px] px-6 md:px-10 flex flex-col sm:flex-row items-center justify-between gap-3">
              <NexBillBrand variant="compact" size="sm" />
              <p className="text-xs font-medium text-[#47526B]">
                NexBill Retail OS. Count every rupee with grace.
              </p>
              <p className="text-xs text-[#47526B]">© 2026 NexBill</p>
            </div>
          </footer>
        </div>
      </div>

      {/* Book a Demo Form Modal */}
      {showDemoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/55 backdrop-blur-xs p-4 animate-page-enter">
          <div className="w-full max-w-md rounded-xl border border-[#EBE3D8] bg-[#FCFAF7] p-6 md:p-7 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#EBE3D8] pb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#C2440F]">
                  Guided Walkthrough
                </p>
                <h3 className="font-serif-editorial text-2xl font-normal text-[#0A1428] mt-0.5">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1428]/55 backdrop-blur-xs p-4 animate-page-enter">
          <div className="w-full max-w-xl rounded-xl border border-[#EBE3D8] bg-white p-6 md:p-7 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#EBE3D8] pb-4">
              <div className="flex items-center gap-3.5">
                <img
                  src="./assets/nexbill-app-icon.png"
                  alt="NexBill Desktop App Icon"
                  className="h-12 w-12 rounded-lg border border-[#EBE3D8]"
                />
                <div>
                  <h3 className="font-display text-base font-semibold text-[#0A1428]">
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
