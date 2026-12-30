import { getAuthHeaders, getAuthToken, hasHardenedDesktopBridge } from './authClient';
import type { Product } from './types';

interface Palette {
  bgTop: string;
  bgBottom: string;
  glow: string;
  accent: string;
  accentSoft: string;
}

const CATEGORY_PALETTES: Record<string, Palette> = {
  'Fresh & Dairy': {
    bgTop: '#f6fafc',
    bgBottom: '#e5f0f6',
    glow: '#ffffff',
    accent: '#1d5b8c',
    accentSoft: '#cfe3f1',
  },
  'Staples & Grains': {
    bgTop: '#fbf7ef',
    bgBottom: '#efe2ce',
    glow: '#fffdf8',
    accent: '#a65e1e',
    accentSoft: '#e8ceb0',
  },
  Beverages: {
    bgTop: '#fdf5ee',
    bgBottom: '#f2dfd0',
    glow: '#fff9f4',
    accent: '#9c3a11',
    accentSoft: '#e9c4ae',
  },
  'Snacks & Bakery': {
    bgTop: '#fdf6ec',
    bgBottom: '#f4e1c8',
    glow: '#fffaf3',
    accent: '#bf430a',
    accentSoft: '#f3ccb4',
  },
  'Personal Care': {
    bgTop: '#f3f8f4',
    bgBottom: '#dfece2',
    glow: '#ffffff',
    accent: '#1b6e52',
    accentSoft: '#c3e0d3',
  },
  'Home Essentials': {
    bgTop: '#f3f5f8',
    bgBottom: '#e2e7f0',
    glow: '#ffffff',
    accent: '#1d345c',
    accentSoft: '#cad5e7',
  },
};

function escText(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function pickPalette(name: string, category?: string): Palette {
  if (category && CATEGORY_PALETTES[category]) {
    return CATEGORY_PALETTES[category];
  }
  const palettes = Object.values(CATEGORY_PALETTES);
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

function drawArtworkForObject(lowerName: string, name: string, p: Palette): string {
  // 1. Milk / Dairy Bottle
  if (/(milk|dairy|curd|dahi|lassi|buttermilk|yogurt|cream|paneer)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="100" rx="22" ry="5" fill="rgba(7,18,38,0.12)"/>
      <path d="M68 24 h24 l3 15 v55 a6 6 0 0 1 -6 6 h-18 a6 6 0 0 1 -6 -6 v-55 z" fill="#ffffff" stroke="#1d5b8c" stroke-width="2"/>
      <path d="M67 54 q13 -5 26 0 v38 a4 4 0 0 1 -4 4 h-18 a4 4 0 0 1 -4 -4 z" fill="#dcebf7"/>
      <rect x="69" y="61" width="22" height="18" rx="3" fill="#bf430a" opacity="0.9"/>
      <rect x="67" y="17" width="26" height="8" rx="3" fill="#bf430a"/>
      <path d="M72 42 v45" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" opacity="0.85"/>
    `;
  }

  // 2. Butter / Cheese
  if (/(cheese|butter|ghee)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="98" rx="30" ry="6" fill="rgba(7,18,38,0.12)"/>
      <path d="M46 66 L82 40 L114 66 L114 90 L46 90 Z" fill="#f7c85c" stroke="#9b5c08" stroke-width="2" stroke-linejoin="round"/>
      <path d="M46 66 L82 40 L114 66 L78 72 Z" fill="#ffe18d"/>
      <circle cx="68" cy="80" r="4" fill="#d9931e" opacity="0.55"/>
      <circle cx="92" cy="77" r="5" fill="#d9931e" opacity="0.55"/>
      <circle cx="80" cy="85" r="3" fill="#d9931e" opacity="0.55"/>
    `;
  }

  // 3. Coffee
  if (/(coffee|espresso|latte|cappuccino|kaapi|bru|nescafe|roast)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="99" rx="28" ry="6" fill="rgba(7,18,38,0.13)"/>
      <ellipse cx="80" cy="95" rx="30" ry="6" fill="#fffdf9" stroke="#5b321b" stroke-width="2"/>
      <path d="M56 54 h44 v26 a20 18 0 0 1 -44 0 z" fill="#ffffff" stroke="#5b321b" stroke-width="2"/>
      <path d="M100 60 h8 a8 8 0 0 1 0 16 h-8" fill="none" stroke="#5b321b" stroke-width="2.5"/>
      <ellipse cx="78" cy="54" rx="22" ry="5" fill="#6f391a"/>
      <path d="M70 43 q-4 -8 2 -14 M82 41 q4 -8 -1 -15 M92 43 q-3 -7 2 -12" fill="none" stroke="#bf430a" stroke-width="2" stroke-linecap="round" opacity="0.75"/>
    `;
  }

  // 4. Tea / Matcha
  if (/(tea|chai|matcha|herbal)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="98" rx="28" ry="6" fill="rgba(7,18,38,0.12)"/>
      <path d="M56 56 h44 v24 a20 18 0 0 1 -44 0 z" fill="#ffffff" stroke="#1b6e52" stroke-width="2"/>
      <path d="M100 61 h8 a7 7 0 0 1 0 14 h-8" fill="none" stroke="#1b6e52" stroke-width="2.2"/>
      <ellipse cx="78" cy="56" rx="22" ry="5" fill="#2f8f66"/>
      <path d="M75 44 c-8 -12 8 -20 16 -14 c2 10 -8 18 -16 14 z" fill="#2f8f66"/>
      <path d="M75 44 q6 -6 14 -12" stroke="#dceee4" stroke-width="1.5" fill="none"/>
    `;
  }

  // 5. Bread / Bakery
  if (/(bread|loaf|sourdough|bun|cake|pastry|croissant|toast|muffin|donut|bakery)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="98" rx="36" ry="6" fill="rgba(7,18,38,0.12)"/>
      <path d="M44 74 c0 -22 18 -34 36 -34 s36 12 36 34 v12 a8 8 0 0 1 -8 8 h-56 a8 8 0 0 1 -8 -8 z" fill="#d9893d" stroke="#7d4313" stroke-width="2"/>
      <path d="M48 70 c4 -16 18 -25 32 -25 s28 9 32 25" fill="#f3b66f" opacity="0.7"/>
      <path d="M62 52 l7 10 M79 49 l5 11 M96 52 l4 10" stroke="#7d4313" stroke-width="2.2" stroke-linecap="round"/>
    `;
  }

  // 6. Chocolate / Candy
  if (/(chocolate|cocoa|candy|sweet|truffle|caramel|bar)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="100" rx="24" ry="5" fill="rgba(7,18,38,0.14)"/>
      <rect x="57" y="24" width="46" height="72" rx="5" fill="#522616" stroke="#301308" stroke-width="2"/>
      <rect x="63" y="30" width="15" height="14" rx="2" fill="#6f3722"/>
      <rect x="82" y="30" width="15" height="14" rx="2" fill="#6f3722"/>
      <rect x="63" y="48" width="15" height="14" rx="2" fill="#6f3722"/>
      <rect x="82" y="48" width="15" height="14" rx="2" fill="#6f3722"/>
      <path d="M55 64 L105 56 L105 94 a5 5 0 0 1 -5 5 h-40 a5 5 0 0 1 -5 -5 z" fill="#bf430a"/>
      <path d="M55 64 L105 56 L105 63 L55 71 Z" fill="#f2b866"/>
    `;
  }

  // 7. Apple / Mango / Orange / Fruit
  if (/(apple|mango|orange|banana|lemon|lime|grape|berry|strawberry|fruit|pear|melon)/.test(lowerName)) {
    if (/(banana)/.test(lowerName)) {
      return `
        <ellipse cx="80" cy="98" rx="30" ry="5" fill="rgba(7,18,38,0.12)"/>
        <path d="M50 76 c18 14 48 6 58 -28 c3 -6 -3 -10 -7 -5 c-10 22 -30 28 -48 22 c-5 -2 -8 6 -3 11 z" fill="#f7cb45" stroke="#9e6d08" stroke-width="2"/>
        <path d="M104 42 l5 -6" stroke="#6b4410" stroke-width="3" stroke-linecap="round"/>
      `;
    }
    const fruitFill = /(mango|orange|lemon|lime)/.test(lowerName)
      ? /(lime)/.test(lowerName)
        ? '#45a84c'
        : '#f28b20'
      : '#d13627';
    return `
      <ellipse cx="80" cy="99" rx="26" ry="5" fill="rgba(7,18,38,0.12)"/>
      <path d="M80 44 c-16 -6 -30 6 -28 24 c2 18 14 29 28 25 c14 4 26 -7 28 -25 c2 -18 -12 -30 -28 -24 z" fill="${fruitFill}" stroke="#6a1f14" stroke-width="2"/>
      <path d="M65 53 c-4 5 -5 14 -2 20" stroke="#ffffff" stroke-width="3" stroke-linecap="round" opacity="0.5"/>
      <path d="M80 43 q1 -10 6 -15" stroke="#5b3419" stroke-width="3" stroke-linecap="round"/>
      <path d="M82 34 c8 -8 18 -4 18 4 c-8 4 -15 2 -18 -4 z" fill="#2f8f54"/>
    `;
  }

  // 8. Vegetables
  if (/(tomato|onion|potato|carrot|veg|pepper|cucumber|cabbage|spinach|chilli)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="98" rx="28" ry="5" fill="rgba(7,18,38,0.12)"/>
      <circle cx="80" cy="68" r="26" fill="#df4328" stroke="#7c1f11" stroke-width="2"/>
      <path d="M64 56 c-4 4 -5 12 -3 17" stroke="#ffffff" stroke-width="3" stroke-linecap="round" opacity="0.45"/>
      <path d="M80 42 l-8 -8 M80 42 l0 -10 M80 42 l8 -8 M80 42 l-11 2 M80 42 l11 2" stroke="#247a43" stroke-width="3" stroke-linecap="round"/>
    `;
  }

  // 9. Cooking Oil / Honey / Jar
  if (/(oil|olive|groundnut|sunflower|mustard|honey|jam|sauce|ketchup|vinegar|syrup|pickle)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="100" rx="22" ry="5" fill="rgba(7,18,38,0.12)"/>
      <path d="M72 22 h16 l2 14 l10 12 v44 a6 6 0 0 1 -6 6 h-28 a6 6 0 0 1 -6 -6 v-44 l10 -12 z" fill="#f5b83d" stroke="#8c5409" stroke-width="2"/>
      <rect x="70" y="15" width="20" height="8" rx="2" fill="#8c3309"/>
      <rect x="64" y="57" width="32" height="22" rx="3" fill="#fffaf1" stroke="#b98a4a" stroke-width="1.2"/>
      <circle cx="80" cy="68" r="5" fill="#bf430a" opacity="0.85"/>
    `;
  }

  // 10. Rice / Flour / Grains / Oats / Sugar
  if (/(rice|basmati|wheat|atta|flour|dal|oats|cereal|grain|sugar|salt|pulse|almond|cashew|nut|masala|spice)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="99" rx="28" ry="5" fill="rgba(7,18,38,0.12)"/>
      <path d="M56 32 h48 l6 60 a6 6 0 0 1 -6 6 h-48 a6 6 0 0 1 -6 -6 z" fill="#edd6b4" stroke="#8c5a27" stroke-width="2"/>
      <path d="M56 32 h48 l-4 -9 h-40 z" fill="#d8b98c" stroke="#8c5a27" stroke-width="2"/>
      <rect x="59" y="48" width="42" height="28" rx="4" fill="#ffffff" stroke="#c89f69" stroke-width="1.5"/>
      <path d="M80 54 v16 M74 59 l6 -5 l6 5 M74 65 l6 -5 l6 5" stroke="#bf430a" stroke-width="2" fill="none" stroke-linecap="round"/>
    `;
  }

  // 11. Beverages / Juice / Water
  if (/(juice|soda|cola|water|drink|smoothie|shake|beverage)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="100" rx="20" ry="5" fill="rgba(7,18,38,0.12)"/>
      <path d="M62 42 h36 l-5 52 a5 5 0 0 1 -5 4 h-16 a5 5 0 0 1 -5 -4 z" fill="#f79239" stroke="#993b0b" stroke-width="2"/>
      <path d="M60 39 h40" stroke="#071226" stroke-width="3" stroke-linecap="round"/>
      <path d="M85 40 l8 -20 l8 -2" fill="none" stroke="#bf430a" stroke-width="3" stroke-linecap="round"/>
      <circle cx="96" cy="40" r="8" fill="#ffd86b" stroke="#993b0b" stroke-width="1.5"/>
    `;
  }

  // 12. Chips / Biscuits / Noodles / Snacks
  if (/(chip|biscuit|cookie|namkeen|noodle|maggi|pasta|cracker|snack|popcorn)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="99" rx="26" ry="5" fill="rgba(7,18,38,0.12)"/>
      <path d="M53 27 h54 c-3 18 -3 50 0 68 h-54 c3 -18 3 -50 0 -68 z" fill="#bf430a" stroke="#752505" stroke-width="2"/>
      <circle cx="80" cy="60" r="15" fill="#fff7ec"/>
      <path d="M72 60 q8 -8 16 0 q-8 8 -16 0 z" fill="#f2a530"/>
    `;
  }

  // 13. Soap / Shampoo / Handwash / Personal Care
  if (/(soap|wash|shampoo|lotion|serum|perfume|deodorant|toothpaste|brush|hand)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="100" rx="23" ry="5" fill="rgba(7,18,38,0.12)"/>
      <rect x="61" y="42" width="38" height="54" rx="10" fill="#ffffff" stroke="#1b6e52" stroke-width="2"/>
      <rect x="74" y="30" width="12" height="12" rx="2" fill="#1b6e52"/>
      <path d="M80 30 v-9 h14 l4 4" fill="none" stroke="#1b6e52" stroke-width="3" stroke-linecap="round"/>
      <path d="M67 58 h26 v22 h-26 z" fill="#dff1e9" rx="4"/>
      <circle cx="80" cy="69" r="6" fill="#1b6e52"/>
    `;
  }

  // 14. Eggs
  if (/(egg)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="96" rx="34" ry="6" fill="rgba(7,18,38,0.12)"/>
      <ellipse cx="64" cy="68" rx="14" ry="19" fill="#fdf1e2" stroke="#9e6d44" stroke-width="2"/>
      <ellipse cx="94" cy="66" rx="14" ry="19" fill="#f8e3ca" stroke="#9e6d44" stroke-width="2"/>
      <path d="M46 78 h68 v12 a6 6 0 0 1 -6 6 h-56 a6 6 0 0 1 -6 -6 z" fill="#d9c6b0" stroke="#7d6448" stroke-width="2"/>
    `;
  }

  // 15. Cleaning / Spray / Detergent
  if (/(detergent|cleaner|spray|surf|tissue|candle|mop|liquid)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="100" rx="24" ry="5" fill="rgba(7,18,38,0.12)"/>
      <path d="M62 48 h36 l4 44 a6 6 0 0 1 -6 6 h-32 a6 6 0 0 1 -6 -6 z" fill="#2c6eb5" stroke="#163c68" stroke-width="2"/>
      <path d="M72 48 v-14 h20 l6 6" fill="none" stroke="#163c68" stroke-width="4" stroke-linecap="round"/>
      <circle cx="80" cy="72" r="10" fill="#ffffff" opacity="0.9"/>
      <path d="M76 72 l4 -5 l4 5 l-4 5 z" fill="#2c6eb5"/>
    `;
  }

  // 16. Books / Stationery / Tech
  if (/(book|notebook|pen|pencil|paper|diary|battery|charger|cable|bulb)/.test(lowerName)) {
    return `
      <ellipse cx="80" cy="99" rx="26" ry="5" fill="rgba(7,18,38,0.12)"/>
      <rect x="55" y="28" width="46" height="66" rx="4" fill="#0d1520" stroke="#071226" stroke-width="2"/>
      <rect x="61" y="28" width="4" height="66" fill="#bf430a"/>
      <rect x="72" y="42" width="22" height="14" rx="2" fill="#faf8f5"/>
    `;
  }

  // Elegant Bespoke Package with Initial Monogram for ANY other named item
  const cleanFirst = (name.trim().match(/[A-Za-z0-9]/)?.[0] ?? 'N').toUpperCase();
  return `
    <ellipse cx="80" cy="99" rx="30" ry="5" fill="rgba(7,18,38,0.12)"/>
    <rect x="50" y="34" width="60" height="58" rx="10" fill="#ffffff" stroke="${p.accent}" stroke-width="2"/>
    <path d="M64 34 c0 -12 32 -12 32 0" fill="none" stroke="${p.accent}" stroke-width="3"/>
    <rect x="50" y="54" width="60" height="10" fill="${p.accentSoft}"/>
    <circle cx="80" cy="64" r="16" fill="${p.accent}"/>
    <text x="80" y="70" text-anchor="middle" font-family="Georgia, serif" font-size="18" font-weight="bold" fill="#ffffff">${escText(cleanFirst)}</text>
  `;
}

/**
 * Generates an attractive studio SVG illustration tailored to the product name & category.
 */
export function generateProductImage(name: string, category?: Product['category'] | string): string {
  const safeName = name.trim() || 'Item';
  const palette = pickPalette(safeName, category);
  const art = drawArtworkForObject(safeName.toLowerCase(), safeName, palette);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120" width="320" height="240">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${palette.bgTop}"/>
        <stop offset="100%" stop-color="${palette.bgBottom}"/>
      </linearGradient>
      <radialGradient id="spot" cx="50%" cy="42%" r="52%">
        <stop offset="0%" stop-color="${palette.glow}" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="${palette.bgBottom}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="160" height="120" rx="14" fill="url(#bg)"/>
    <circle cx="80" cy="54" r="48" fill="url(#spot)"/>
    ${art}
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function isPlaceholderArtUrl(url?: string): boolean {
  if (!url || !url.trim()) return true;
  return url.trim().startsWith('data:image/svg+xml');
}

function buildDirectThumbQueries(name: string, category?: string): string[] {
  const clean = name.trim();
  if (!clean) return [];
  const lower = clean.toLowerCase();
  const isProduce =
    /^(apple|apples|mango|mangoes|banana|bananas|orange|oranges|tomato|tomatoes|potato|potatoes|onion|onions|carrot|carrots|grape|grapes|lemon|lemons|watermelon|papaya|guava)$/i.test(
      lower,
    );
  const isPreparedFood =
    /(burger|pizza|sandwich|wrap|roll|biryani|fries|french fries|noodles|momo|momos|dosa|idli|vada|samosa|puff|patty|pasta|shawarma|taco|hotdog|hot dog|nuggets|wings|kebab|tikka|paratha|naan|curry|soup|salad|cake|pastry|brownie|donut|doughnut|muffin|cupcake|waffle|pancake|ice cream|sundae|milkshake|smoothie|mocktail|mojito|coffee|latte|cappuccino|espresso|chai|tea|juice|lassi|falooda|chaat|pav bhaji|pani puri)/i.test(
      lower,
    );

  if (isPreparedFood) {
    return Array.from(new Set([clean, `${clean} food photo`, `fresh ${clean} served`]));
  }

  const primary = isProduce
    ? `${clean} fruit photo`
    : category === 'Snacks & Bakery'
      ? `${clean} packet product`
      : category === 'Beverages'
        ? `${clean} drink bottle pack product`
        : category === 'Personal Care'
          ? `${clean} care bottle pack product`
          : category === 'Home Essentials'
            ? `${clean} household pack product`
            : `${clean} grocery pack product`;

  return Array.from(
    new Set([primary, `${clean} india product`, `${clean} supermarket product`, `${clean} product`]),
  );
}

/**
 * Fetches a real online photograph for the product by barcode or search term,
 * returning an offline-ready data URI via local API / Desktop IPC when available,
 * or direct search photo URL fallback in standalone web mode.
 */
export async function fetchRealProductPhoto(opts: {
  name: string;
  category?: string;
  barcode?: string;
  variant?: number;
}): Promise<{ imageUrl: string; suggestedName?: string } | null> {
  const cleanName = opts.name.trim();
  const cleanBarcode = (opts.barcode || '').trim();
  const variant = Math.max(0, Math.trunc(opts.variant || 0));
  if (!cleanName && !cleanBarcode) return null;

  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.findProductPhoto) {
    try {
      const res = await window.nexbillDesktop.findProductPhoto(
        {
          name: cleanName,
          category: opts.category,
          barcode: cleanBarcode,
          variant,
        },
        getAuthToken('retail'),
      );
      if (res?.ok && res.imageUrl) {
        return { imageUrl: res.imageUrl, suggestedName: res.suggestedName };
      }
    } catch {
      // fall through
    }
  }

  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    const qs = new URLSearchParams({
      q: cleanName,
      category: opts.category || '',
      barcode: cleanBarcode,
      variant: String(variant),
    }).toString();

    const host = window.location.hostname || '127.0.0.1';
    const candidates = Array.from(
      new Set([
        `./api/product-image?${qs}`,
        `http://${host}:4310/api/product-image?${qs}`,
        `http://127.0.0.1:4310/api/product-image?${qs}`,
      ]),
    );

    for (const endpoint of candidates) {
      try {
        const res = await fetch(endpoint, {
          cache: 'no-store',
          headers: { ...getAuthHeaders('retail') },
        });
        if (!res.ok) continue;
        const data = (await res.json()) as {
          ok?: boolean;
          imageUrl?: string;
          suggestedName?: string;
        };
        if (data.ok && data.imageUrl) {
          return { imageUrl: data.imageUrl, suggestedName: data.suggestedName };
        }
      } catch {
        // try next endpoint
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const queries = buildDirectThumbQueries(cleanName, opts.category);
  const query = queries[variant % Math.max(1, queries.length)] || cleanName;
  if (!query) return null;
  return {
    imageUrl: `https://tse1.mm.bing.net/th?q=${encodeURIComponent(query)}&w=400&h=400&c=7&rs=1&p=0`,
  };
}

/**
 * Returns the product's saved photo/illustration or generates one on the fly for older items.
 */
export function resolveProductImage(product: {
  name: string;
  category?: Product['category'] | string;
  imageUrl?: string;
}): string {
  if (product.imageUrl && product.imageUrl.trim().length > 0) {
    return product.imageUrl;
  }
  return generateProductImage(product.name, product.category);
}
