import type { DoorPayMode, MilkSubscription, ShopProduct } from '../types/schema';

export const DEFAULT_MILK_SUB_ADVANCE_PCT = 25;
export const PRESET_SUB_MONTHS = [1, 2, 3, 6] as const;

export function clampSubscriptionMonths(months: number): number {
  const n = Math.round(Number(months) || 1);
  return Math.max(1, Math.min(12, n));
}

export function clampAdvancePct(pct: number): number {
  const n = Math.round(Number(pct) || DEFAULT_MILK_SUB_ADVANCE_PCT);
  return Math.max(10, Math.min(100, n));
}

/**
 * Returns the configured monthly subscription rate (per 1 unit/day) for a milk SKU.
 * Falls back cleanly to 30x unit selling price when not explicitly overridden.
 */
export function getEffectiveMonthlySubPrice(
  product: Pick<ShopProduct, 'price_inr' | 'monthly_sub_price_inr'>
): number {
  if (typeof product.monthly_sub_price_inr === 'number' && product.monthly_sub_price_inr > 0) {
    return Math.round(product.monthly_sub_price_inr);
  }
  return Math.max(1, Math.round((Number(product.price_inr) || 1) * 30));
}

export interface MilkSubscriptionQuote {
  months: number;
  qtyPerDay: number;
  monthlyRateInr: number;
  totalAmountInr: number;
  advancePct: number;
  upfrontAmountInr: number;
  remainingBalanceInr: number;
  dailyEquivalentTotalInr: number;
  monthlySavingsInr: number;
  startsOn: string;
  endsOn: string;
}

export function addMonthsIsoDate(startDateIso: string, months: number): string {
  const base = new Date(`${startDateIso}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setUTCMonth(fallback.getUTCMonth() + months);
    return fallback.toISOString().slice(0, 10);
  }
  base.setUTCMonth(base.getUTCMonth() + months);
  return base.toISOString().slice(0, 10);
}

export function calculateMilkSubscriptionQuote(params: {
  product: Pick<ShopProduct, 'price_inr' | 'monthly_sub_price_inr'>;
  qtyPerDay: number;
  months: number;
  advancePct?: number;
  startDateIso?: string;
}): MilkSubscriptionQuote {
  const months = clampSubscriptionMonths(params.months);
  const qtyPerDay = Math.max(1, Math.min(10, Math.round(Number(params.qtyPerDay) || 1)));
  const monthlyRateInr = getEffectiveMonthlySubPrice(params.product);
  const totalAmountInr = monthlyRateInr * qtyPerDay * months;
  const advancePct = clampAdvancePct(params.advancePct ?? DEFAULT_MILK_SUB_ADVANCE_PCT);
  const upfrontAmountInr = Math.max(1, Math.round((totalAmountInr * advancePct) / 100));
  const remainingBalanceInr = Math.max(0, totalAmountInr - upfrontAmountInr);
  const dailyEquivalentTotalInr = Math.max(1, Math.round(params.product.price_inr)) * 30 * qtyPerDay * months;
  const monthlySavingsInr = Math.max(0, dailyEquivalentTotalInr - totalAmountInr);
  const startsOn = params.startDateIso || new Date().toISOString().slice(0, 10);
  const endsOn = addMonthsIsoDate(startsOn, months);

  return {
    months,
    qtyPerDay,
    monthlyRateInr,
    totalAmountInr,
    advancePct,
    upfrontAmountInr,
    remainingBalanceInr,
    dailyEquivalentTotalInr,
    monthlySavingsInr,
    startsOn,
    endsOn,
  };
}

/**
 * Normalizes legacy daily or newer monthly subscriptions so UI views never see NaN or undefined.
 */
export function normalizeMilkSubscriptionRecord(
  sub: MilkSubscription,
  fallbackAdvancePct: number = DEFAULT_MILK_SUB_ADVANCE_PCT
): MilkSubscription & {
  months: number;
  monthly_price_inr: number;
  total_amount_inr: number;
  advance_pct: number;
  upfront_amount_inr: number;
  remaining_balance_inr: number;
  payment_mode: DoorPayMode;
  payment_status: 'advance_pending' | 'advance_paid';
  starts_on: string;
  ends_on: string;
} {
  const months = clampSubscriptionMonths(sub.months ?? 1);
  const qty = Math.max(1, Math.min(10, Math.round(sub.qty || 1)));
  const monthlyPrice =
    typeof sub.monthly_price_inr === 'number' && sub.monthly_price_inr > 0
      ? Math.round(sub.monthly_price_inr)
      : Math.max(1, Math.round((sub.unit_price_inr || 60) * 30));
  const totalAmount =
    typeof sub.total_amount_inr === 'number' && sub.total_amount_inr > 0
      ? Math.round(sub.total_amount_inr)
      : monthlyPrice * qty * months;
  const advancePct = clampAdvancePct(sub.advance_pct ?? fallbackAdvancePct);
  const upfrontAmount =
    typeof sub.upfront_amount_inr === 'number' && sub.upfront_amount_inr > 0
      ? Math.round(sub.upfront_amount_inr)
      : Math.max(1, Math.round((totalAmount * advancePct) / 100));
  const startsOn = sub.starts_on || (sub.created_at ? sub.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10));
  const endsOn = sub.ends_on || addMonthsIsoDate(startsOn, months);

  return {
    ...sub,
    qty,
    months,
    monthly_price_inr: monthlyPrice,
    total_amount_inr: totalAmount,
    advance_pct: advancePct,
    upfront_amount_inr: upfrontAmount,
    remaining_balance_inr: Math.max(0, totalAmount - upfrontAmount),
    payment_mode: sub.payment_mode === 'upi' || sub.payment_mode === 'rider_qr' ? 'upi' : 'cash',
    payment_status: sub.payment_status === 'advance_paid' ? 'advance_paid' : 'advance_pending',
    starts_on: startsOn,
    ends_on: endsOn,
  };
}
