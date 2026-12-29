const PRODUCE_WORDS =
  /^(apple|apples|mango|mangoes|banana|bananas|orange|oranges|tomato|tomatoes|potato|potatoes|onion|onions|carrot|carrots|grape|grapes|lemon|lemons|watermelon|papaya|guava|pineapple|strawberry|strawberries|ginger|garlic|chilli|chillies|spinach|coriander)$/i;

const PREPARED_FOOD_WORDS =
  /(burger|pizza|sandwich|wrap|roll|biryani|fries|french fries|noodles|momo|momos|dosa|idli|vada|samosa|puff|patty|pasta|shawarma|taco|hotdog|hot dog|nuggets|wings|kebab|tikka|paratha|naan|curry|soup|salad|cake|pastry|brownie|donut|doughnut|muffin|cupcake|waffle|pancake|ice cream|sundae|milkshake|smoothie|mocktail|mojito|coffee|latte|cappuccino|espresso|chai|tea|juice|lassi|falooda|chaat|pav bhaji|pani puri)/i;

const photoCache = new Map();

function buildProductSearchVariants(name, category = '') {
  const clean = (name || '').trim();
  if (!clean) return [];

  const lower = clean.toLowerCase();
  const variants = [];

  if (PRODUCE_WORDS.test(lower)) {
    variants.push(`${clean} fruit photo`);
    variants.push(`fresh ${clean} produce photo`);
  } else if (PREPARED_FOOD_WORDS.test(lower)) {
    variants.push(`${clean}`);
    variants.push(`${clean} food photo`);
    variants.push(`fresh ${clean} served`);
    return Array.from(new Set(variants));
  } else if (/(milk|curd|dahi|butter|paneer|ghee|cheese)/.test(lower)) {
    variants.push(`${clean} dairy pack product`);
    variants.push(`${clean} packet india`);
  } else if (category === 'Snacks & Bakery') {
    variants.push(`${clean} packet product`);
    variants.push(`${clean} snack packet india`);
  } else if (category === 'Beverages') {
    variants.push(`${clean} drink bottle pack product`);
    variants.push(`${clean} beverage pack india`);
  } else if (category === 'Personal Care') {
    variants.push(`${clean} care bottle pack product`);
    variants.push(`${clean} personal care pack`);
  } else if (category === 'Home Essentials') {
    variants.push(`${clean} household pack product`);
    variants.push(`${clean} detergent home product`);
  } else if (category === 'Staples & Grains') {
    variants.push(`${clean} grocery pack product`);
    variants.push(`${clean} grain packet india`);
  } else {
    variants.push(`${clean} grocery pack product`);
  }

  variants.push(`${clean} india product`);
  variants.push(`${clean} supermarket product`);
  variants.push(`${clean} product`);

  return Array.from(new Set(variants));
}

async function fetchImageAsDataUrl(imageUrl, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'NexBillRetailOS/1.0 (+https://nexbill.app)',
      },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 400 || buf.length > 450000) return null;
    const mime = ct.split(';')[0].trim() || 'image/jpeg';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupOpenFoodFactsByBarcode(barcode) {
  const clean = (barcode || '').replace(/\D/g, '');
  if (clean.length < 8 || clean.startsWith('89010000')) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${clean}.json`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'NexBillRetailOS/1.0 (contact@nexbill.app)',
      },
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('json')) return null;
    const payload = await res.json();
    const p = payload && payload.product;
    if (!p) return null;
    const rawUrl = p.image_front_small_url || p.image_front_url || p.image_url;
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const dataUrl = await fetchImageAsDataUrl(rawUrl, 3000);
    if (!dataUrl) return null;
    return {
      ok: true,
      imageUrl: dataUrl,
      suggestedName: typeof p.product_name === 'string' && p.product_name.trim() ? p.product_name.trim() : undefined,
      source: 'openfoodfacts',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupRealProductPhoto({ name = '', category = '', barcode = '', variant = 0 }) {
  const cleanName = String(name || '').trim();
  const cleanBarcode = String(barcode || '').trim();
  const varIdx = Math.max(0, Math.trunc(Number(variant) || 0));

  if (!cleanName && !cleanBarcode) {
    return { ok: false };
  }

  const cacheKey = `${cleanName.toLowerCase()}|${category}|${cleanBarcode}|${varIdx}`;
  if (photoCache.has(cacheKey)) {
    return photoCache.get(cacheKey);
  }

  if (cleanBarcode && varIdx === 0) {
    const barcodeHit = await lookupOpenFoodFactsByBarcode(cleanBarcode);
    if (barcodeHit?.ok) {
      if (photoCache.size > 200) photoCache.clear();
      photoCache.set(cacheKey, barcodeHit);
      return barcodeHit;
    }
  }

  const queries = buildProductSearchVariants(cleanName, category);
  const query = queries[varIdx % Math.max(1, queries.length)] || cleanName;
  if (!query) {
    return { ok: false };
  }

  const thumbUrl = `https://tse1.mm.bing.net/th?q=${encodeURIComponent(query)}&w=400&h=400&c=7&rs=1&p=0`;
  const dataUrl = await fetchImageAsDataUrl(thumbUrl, 3500);
  if (dataUrl) {
    const out = {
      ok: true,
      imageUrl: dataUrl,
      query,
      variant: varIdx % queries.length,
      source: 'web-product-search',
    };
    if (photoCache.size > 200) photoCache.clear();
    photoCache.set(cacheKey, out);
    return out;
  }

  return { ok: false };
}

module.exports = {
  buildProductSearchVariants,
  lookupRealProductPhoto,
};
