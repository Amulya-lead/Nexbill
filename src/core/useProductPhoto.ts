import { useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchRealProductPhoto,
  generateProductImage,
  isPlaceholderArtUrl,
} from './productArt';
import { updateProductImage } from './retailStore';
import type { NexBillState, Product } from './types';

export function useLiveProductPhotoPreview(
  name: string,
  category: Product['category'],
  barcode: string,
  customPhoto: string | null,
) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [suggestedName, setSuggestedName] = useState<string | null>(null);
  const [variant, setVariant] = useState(0);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    setVariant(0);
    setResolvedUrl(null);
    setSuggestedName(null);
  }, [name, category]);

  useEffect(() => {
    if (customPhoto) return;
    const cleanName = name.trim();
    const cleanBarcode = barcode.replace(/\D/g, '');
    if (cleanName.length < 2 && cleanBarcode.length < 8) {
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      void fetchRealProductPhoto({
        name: cleanName,
        category,
        barcode,
        variant,
      }).then((res) => {
        if (cancelled) return;
        setIsSearching(false);
        if (res?.imageUrl) {
          setResolvedUrl(res.imageUrl);
        }
        if (res?.suggestedName) {
          setSuggestedName(res.suggestedName);
        }
      });
    }, variant > 0 ? 60 : 420);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [name, category, barcode, customPhoto, variant]);

  const previewImage = useMemo(
    () =>
      customPhoto ||
      resolvedUrl ||
      generateProductImage(name || 'New Item', category),
    [customPhoto, resolvedUrl, name, category],
  );

  return {
    previewImage,
    isRealPhoto: !isPlaceholderArtUrl(previewImage),
    isSearching,
    suggestedName,
    nextPhotoVariant: () => setVariant((v) => (v + 1) % 4),
  };
}

const attemptedUpgradeIds = new Set<string>();

export function useAutoUpgradeCatalogPhotos(
  products: Product[],
  state: NexBillState,
  onUpdateState: (next: NexBillState) => void,
) {
  const latestStateRef = useRef(state);
  const latestUpdateRef = useRef(onUpdateState);
  latestStateRef.current = state;
  latestUpdateRef.current = onUpdateState;

  useEffect(() => {
    const candidates = products.filter(
      (p) => isPlaceholderArtUrl(p.imageUrl) && !attemptedUpgradeIds.has(p.id),
    );
    if (candidates.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (const prod of candidates.slice(0, 6)) {
        if (cancelled) break;
        attemptedUpgradeIds.add(prod.id);
        const res = await fetchRealProductPhoto({
          name: prod.name,
          category: prod.category,
          barcode: prod.barcode,
          variant: 0,
        });
        if (!cancelled && res?.imageUrl) {
          const updated = updateProductImage(
            latestStateRef.current,
            prod.id,
            res.imageUrl,
          );
          if (updated !== latestStateRef.current) {
            latestStateRef.current = updated;
            latestUpdateRef.current(updated);
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [products]);
}
