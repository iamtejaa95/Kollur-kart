import type { ShopProduct } from '../types/schema';

export const LOW_STOCK_THRESHOLD = 5;

export function normalizeStockQty(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.min(100000, Math.floor(num)));
}

export function resolveStockFromQty(
  stockQty: number | undefined | null,
  fallbackInStock = true,
  fallbackLowStock = false
): { stock_qty?: number; in_stock: boolean; low_stock: boolean } {
  const cleanQty = normalizeStockQty(stockQty);
  if (cleanQty !== undefined) {
    if (cleanQty <= 0) {
      return { stock_qty: 0, in_stock: false, low_stock: false };
    }
    if (cleanQty <= LOW_STOCK_THRESHOLD) {
      return { stock_qty: cleanQty, in_stock: true, low_stock: true };
    }
    return { stock_qty: cleanQty, in_stock: true, low_stock: false };
  }
  const inStock = fallbackInStock !== false;
  return {
    in_stock: inStock,
    low_stock: inStock ? Boolean(fallbackLowStock) : false,
  };
}

export function applyOrderStockDeduction(
  product: ShopProduct,
  orderedQty: number
): { ok: true; updated: ShopProduct } | { ok: false; error: string } {
  if (!product.in_stock) {
    return { ok: false, error: `${product.name_i18n.en} is out of stock.` };
  }
  const cleanOrderQty = Math.max(1, Math.floor(orderedQty));
  const currentQty = normalizeStockQty(product.stock_qty);
  if (currentQty === undefined) {
    return { ok: true, updated: product };
  }
  if (currentQty <= 0) {
    return { ok: false, error: `${product.name_i18n.en} is out of stock.` };
  }
  if (cleanOrderQty > currentQty) {
    return {
      ok: false,
      error: `Only ${currentQty} left for ${product.name_i18n.en}. Please reduce quantity.`,
    };
  }
  const remaining = Math.max(0, currentQty - cleanOrderQty);
  const resolved = resolveStockFromQty(remaining, true, false);
  return {
    ok: true,
    updated: {
      ...product,
      stock_qty: resolved.stock_qty,
      in_stock: resolved.in_stock,
      low_stock: resolved.low_stock,
    },
  };
}

export function formatStockLabel(
  product: Pick<ShopProduct, 'in_stock' | 'low_stock' | 'stock_qty'>
): { label: string; tone: 'green' | 'amber' | 'red' } {
  const qty = normalizeStockQty(product.stock_qty);
  if (!product.in_stock || qty === 0) {
    return { label: 'Out of Stock', tone: 'red' };
  }
  if (qty !== undefined && qty <= LOW_STOCK_THRESHOLD) {
    return { label: `Only ${qty} left`, tone: 'amber' };
  }
  if (product.low_stock) {
    return { label: 'Low Stock', tone: 'amber' };
  }
  if (qty !== undefined) {
    return { label: `${qty} in stock`, tone: 'green' };
  }
  return { label: 'In Stock', tone: 'green' };
}

/**
 * Returns true only when a product should appear in normal customer browsing
 * (Home, categories, combos, popular, saved list, cart suggestions).
 */
export function isProductAvailableForBrowsing(
  product: Pick<ShopProduct, 'in_stock' | 'stock_qty'>
): boolean {
  if (!product.in_stock) return false;
  const qty = normalizeStockQty(product.stock_qty);
  if (qty === 0) return false;
  return true;
}

/**
 * Splits search results into immediately buyable items and unavailable items
 * so out-of-stock matches can be shown separately under a secondary section.
 */
export function partitionSearchResultsByStock<
  T extends Pick<ShopProduct, 'in_stock' | 'stock_qty'>,
>(items: T[]): { inStock: T[]; outOfStock: T[] } {
  const inStock: T[] = [];
  const outOfStock: T[] = [];
  for (const item of items) {
    if (isProductAvailableForBrowsing(item)) {
      inStock.push(item);
    } else {
      outOfStock.push(item);
    }
  }
  return { inStock, outOfStock };
}

/**
 * Picks up to `limit` buyable in-stock products to keep shoppers engaged during search,
 * prioritizing items from the same categories as the matched/unavailable seed items.
 */
export function getRelatedInStockProducts<
  T extends Pick<ShopProduct, 'id' | 'category' | 'in_stock' | 'stock_qty'> &
    Partial<Pick<ShopProduct, 'is_restricted_blocked'>>,
>(
  pool: T[],
  seedProducts: T[],
  excludeIds: Set<string>,
  limit = 8
): T[] {
  if (limit <= 0) return [];
  const preferredCategories = new Set(seedProducts.map((p) => p.category));
  const sameCategory: T[] = [];
  const others: T[] = [];
  const seen = new Set<string>(excludeIds);

  for (const item of pool) {
    if (seen.has(item.id)) continue;
    if (item.is_restricted_blocked) continue;
    if (!isProductAvailableForBrowsing(item)) continue;
    seen.add(item.id);
    if (preferredCategories.has(item.category)) {
      sameCategory.push(item);
    } else {
      others.push(item);
    }
  }

  return [...sameCategory, ...others].slice(0, limit);
}
