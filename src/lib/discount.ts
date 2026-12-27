import type { ShopProduct } from '../types/schema';

export const MIN_ITEM_DISCOUNT_INR = 2;
export const MIN_ITEM_DISCOUNT_PCT = 3;
export const MAX_ITEM_DISCOUNT_PCT = 60;

export interface VerifiedProductDiscount {
  priceInr: number;
  mrpInr: number;
  savingsInr: number;
  discountPct: number;
}

export interface DiscountValidationResult {
  valid: boolean;
  discountActive: boolean;
  priceInr: number;
  mrpInr: number;
  savingsInr: number;
  discountPct: number;
  error?: string;
}

/**
 * Validates a shopkeeper-configured item discount and blocks fake/inflated MRP markups.
 * - Discounts are opt-in only (`discountActive === true`).
 * - Original price (MRP) must be strictly greater than selling price.
 * - Savings must be at least ₹2 and at least 3% of MRP.
 * - Discount cannot exceed 60% of MRP to prevent inflated fake-MRP markups.
 */
export function validateProductDiscount(input: {
  priceInr: number;
  mrpInr?: number | null;
  discountActive?: boolean;
}): DiscountValidationResult {
  const rawPrice = Number(input.priceInr);
  if (!Number.isFinite(rawPrice) || rawPrice < 1) {
    return {
      valid: false,
      discountActive: false,
      priceInr: 1,
      mrpInr: 1,
      savingsInr: 0,
      discountPct: 0,
      error: 'Selling price must be at least ₹1.',
    };
  }
  const priceInr = Math.max(1, Math.min(100000, Math.round(rawPrice)));

  if (!input.discountActive) {
    const rawMrp = Number(input.mrpInr ?? priceInr);
    const mrpInr =
      Number.isFinite(rawMrp) && rawMrp >= priceInr
        ? Math.min(100000, Math.round(rawMrp))
        : priceInr;
    return {
      valid: true,
      discountActive: false,
      priceInr,
      mrpInr,
      savingsInr: 0,
      discountPct: 0,
    };
  }

  const rawMrp = Number(input.mrpInr ?? NaN);
  if (!Number.isFinite(rawMrp) || rawMrp <= priceInr) {
    return {
      valid: false,
      discountActive: true,
      priceInr,
      mrpInr: priceInr,
      savingsInr: 0,
      discountPct: 0,
      error: 'Original price (MRP) must be higher than the selling price.',
    };
  }
  const mrpInr = Math.min(100000, Math.round(rawMrp));
  const savingsInr = mrpInr - priceInr;
  const discountPct = Math.round((savingsInr / mrpInr) * 100);

  if (savingsInr < MIN_ITEM_DISCOUNT_INR) {
    return {
      valid: false,
      discountActive: true,
      priceInr,
      mrpInr,
      savingsInr,
      discountPct,
      error: `Minimum item discount is ₹${MIN_ITEM_DISCOUNT_INR} off the original price.`,
    };
  }

  if (discountPct < MIN_ITEM_DISCOUNT_PCT) {
    return {
      valid: false,
      discountActive: true,
      priceInr,
      mrpInr,
      savingsInr,
      discountPct,
      error: `Discount must be at least ${MIN_ITEM_DISCOUNT_PCT}% off the original price.`,
    };
  }

  if (discountPct > MAX_ITEM_DISCOUNT_PCT) {
    return {
      valid: false,
      discountActive: true,
      priceInr,
      mrpInr,
      savingsInr,
      discountPct,
      error: `Discounts above ${MAX_ITEM_DISCOUNT_PCT}% are blocked to prevent fake MRP markups.`,
    };
  }

  return {
    valid: true,
    discountActive: true,
    priceInr,
    mrpInr,
    savingsInr,
    discountPct,
  };
}

/**
 * Returns a verified customer-facing discount ONLY when explicitly enabled by the shopkeeper
 * and within realistic anti-fake bounds (3%–60% off and >= ₹2 savings).
 * Never surfaces passive/seed `mrp_inr > price_inr` gaps.
 */
export function getVerifiedProductDiscount(
  product: Pick<ShopProduct, 'price_inr' | 'mrp_inr' | 'discount_active'>
): VerifiedProductDiscount | null {
  if (product.discount_active !== true) return null;
  const check = validateProductDiscount({
    priceInr: product.price_inr,
    mrpInr: product.mrp_inr,
    discountActive: true,
  });
  if (!check.valid || !check.discountActive) return null;
  return {
    priceInr: check.priceInr,
    mrpInr: check.mrpInr,
    savingsInr: check.savingsInr,
    discountPct: check.discountPct,
  };
}

/**
 * Calculates a discounted selling price from an original MRP and percentage preset.
 */
export function computeDiscountedPriceFromPct(mrpInr: number, pct: number): number {
  const safeMrp = Math.max(2, Math.round(Number(mrpInr) || 2));
  const clampedPct = Math.max(MIN_ITEM_DISCOUNT_PCT, Math.min(MAX_ITEM_DISCOUNT_PCT, Math.round(pct)));
  return Math.max(1, Math.round(safeMrp * (1 - clampedPct / 100)));
}
