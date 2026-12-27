import { useState } from 'react';
import { CalendarCheck, Heart, Minus, Plus, ShoppingBasket, Store, X } from 'lucide-react';
import { isMilkProduct, shouldShowLikeCount } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick, playSuccessChime } from '../lib/audio';
import { PRESET_SUB_MONTHS, calculateMilkSubscriptionQuote } from '../lib/subscriptions';
import { useScrollLock } from '../lib/useScrollLock';
import { resolveAssetUrl } from '../lib/imageUpload';
import { getVerifiedProductDiscount } from '../lib/discount';
import {
  UPI_APPS,
  buildUpiAppIntentUrl,
  isAndroidWebViewRuntime,
  isUpiDoorMode,
  resolveShopUpiId,
  resolveShopUpiName,
} from '../lib/upi';
import type {
  ComplexId,
  DoorPayMode,
  Language,
  PlatformConfig,
  Shop,
  ShopProduct,
  UpiAppId,
} from '../types/schema';

interface ProductDetailSheetProps {
  product: ShopProduct;
  shop?: Shop;
  selectedComplex: ComplexId;
  config: PlatformConfig;
  lang: Language;
  dict: Dictionary;
  qty: number;
  isLiked?: boolean;
  onToggleLike?: (product: ShopProduct) => void;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onSubscribeMilk?: (
    product: ShopProduct,
    qty: number,
    months: number,
    slot: 'morning_6_8' | 'evening_5_7',
    paymentMode: DoorPayMode,
    upiApp?: UpiAppId
  ) => Promise<void>;
  onClose: () => void;
}

/**
 * Shape-morphing product detail sheet opened when tapping any product card.
 */
export function ProductDetailSheet({
  product,
  shop,
  selectedComplex,
  config,
  lang,
  dict,
  qty,
  isLiked = false,
  onToggleLike,
  onAdd,
  onDecrement,
  onSubscribeMilk,
  onClose,
}: ProductDetailSheetProps) {
  useScrollLock(true);
  const [imgFailed, setImgFailed] = useState(false);
  const [likeBurstKey, setLikeBurstKey] = useState(0);
  const [showSub, setShowSub] = useState(false);
  const [subQty, setSubQty] = useState(1);
  const [subMonths, setSubMonths] = useState(1);
  const [subSlot, setSubSlot] = useState<'morning_6_8' | 'evening_5_7'>('morning_6_8');
  const [subPaymentMode, setSubPaymentMode] = useState<DoorPayMode>('cash');
  const [subUpiApp, setSubUpiApp] = useState<UpiAppId>('gpay');
  const [subSaving, setSubSaving] = useState(false);
  const [subDone, setSubDone] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const isSubUpi = isUpiDoorMode(subPaymentMode);
  const shopUpiId = resolveShopUpiId(shop);
  const shopUpiName = resolveShopUpiName(shop);
  const likesCount = typeof product.likes_count === 'number' ? product.likes_count : 0;
  const showLikeCount = shouldShowLikeCount(likesCount);
  const SPARKS = [
    { x: '-22px', y: '-18px', c: '#E04D4D' },
    { x: '0px', y: '-28px', c: '#A4C23F' },
    { x: '22px', y: '-18px', c: '#E07D42' },
    { x: '-24px', y: '6px', c: '#F48383' },
    { x: '24px', y: '6px', c: '#C6DF60' },
  ];
  const title = pickText(product.name_i18n, lang);
  const shopName = shop ? pickText(shop.name_i18n, lang) : '';
  const unavailable = !product.in_stock || (shop ? !shop.is_open : false);
  const isMilk = isMilkProduct(product);
  const quote = calculateMilkSubscriptionQuote({
    product,
    qtyPerDay: subQty,
    months: subMonths,
    advancePct: config.milk_sub_advance_pct,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="absolute inset-0 backdrop-blur-xs"
        style={{ backgroundColor: 'var(--kk-backdrop)' }}
        onClick={onClose}
      />

      <div
        data-coach="product-sheet"
        className="relative z-10 w-full sm:max-w-lg max-h-[82dvh] sm:max-h-[88vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl kk-picker-solid kk-card-morph-in"
        style={{
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div
          className="relative w-full h-72 sm:h-88 overflow-hidden shrink-0"
        >
          {!imgFailed && product.thumb_url ? (
            <img
              src={resolveAssetUrl(product.thumb_url)}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-center scale-[1.02]"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center" style={{ backgroundColor: 'var(--kk-surface-muted)' }}>
              <ShoppingBasket size={48} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
            </div>
          )}

          {/* Smooth multi-stop gradient blend fading into card surface */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'linear-gradient(to bottom, rgba(0,0,0,0.12) 0%, transparent 42%, var(--kk-surface) 98%)',
            }}
            aria-hidden="true"
          />

          <button
            type="button"
            onClick={onClose}
            aria-label={dict.close}
            className="absolute top-3.5 end-3.5 w-9 h-9 rounded-full flex items-center justify-center cursor-pointer kk-morph-btn backdrop-blur-md shadow-md z-10"
            style={{
              backgroundColor: 'var(--kk-surface)',
              color: 'var(--kk-ink)',
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-4 pb-4 sm:px-6 sm:pb-6 -mt-6 relative z-10 overflow-y-auto space-y-3 sm:space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                <Store size={13} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                <span className="truncate">{shopName}</span>
                {shop && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="shrink-0">Complex {shop.complex_id}</span>
                  </>
                )}
              </div>

              <h2 className="text-xl font-bold leading-snug" style={{ color: 'var(--kk-ink)' }}>
                {title}
              </h2>

              <p className="text-sm" style={{ color: 'var(--kk-ink-muted)' }}>
                {product.unit_label}
                {product.in_stock && typeof product.stock_qty === 'number' && product.stock_qty > 0 && product.stock_qty <= 5 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-semibold" style={{ color: 'var(--kk-status-amber)' }}>
                      Only {product.stock_qty} left
                    </span>
                  </>
                )}
              </p>
            </div>

            {onToggleLike && (
              <button
                type="button"
                data-testid="product-like-btn"
                aria-pressed={isLiked}
                aria-label={showLikeCount ? `${likesCount}` : 'Toggle heart'}
                onClick={() => {
                  playClickTick();
                  if (!isLiked) {
                    setLikeBurstKey((k) => k + 1);
                  }
                  onToggleLike(product);
                }}
                className="relative shrink-0 inline-flex items-center gap-1.5 h-10 px-3 rounded-full cursor-pointer morph-spring active:scale-90"
                style={{
                  background: isLiked
                    ? 'var(--kk-status-red-soft)'
                    : 'var(--kk-surface-muted)',
                  color: isLiked ? 'var(--kk-status-red)' : 'var(--kk-ink-muted)',
                }}
              >
                {likeBurstKey > 0 && (
                  <span
                    key={`burst-${likeBurstKey}`}
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <span
                      className="kk-like-ring absolute w-8 h-8 rounded-full"
                      style={{ border: '2px solid rgba(224, 77, 77, 0.65)' }}
                    />
                    {SPARKS.map((sp, i) => (
                      <span
                        key={i}
                        className="kk-like-spark absolute left-1/2 top-1/2 w-1.5 h-1.5 rounded-full"
                        style={
                          {
                            backgroundColor: sp.c,
                            '--lx': sp.x,
                            '--ly': sp.y,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                  </span>
                )}
                <Heart
                  key={likeBurstKey > 0 ? `h-${likeBurstKey}-${isLiked}` : `h-${isLiked}`}
                  size={18}
                  fill={isLiked ? 'currentColor' : 'none'}
                  className={isLiked && likeBurstKey > 0 ? 'kk-like-pop relative z-10' : 'relative z-10'}
                  aria-hidden="true"
                />
                {showLikeCount && (
                  <span
                    key={`lc-${likesCount}`}
                    dir="ltr"
                    data-testid="product-like-count"
                    className="kk-num-bump text-xs font-bold tabular-nums relative z-10"
                  >
                    {likesCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {product.description?.trim() && (
            <div
              className="p-3.5 rounded-2xl text-sm leading-relaxed"
              style={{
                backgroundColor: 'var(--kk-surface-muted)',
                color: 'var(--kk-ink)',
              }}
            >
              {product.description.trim()}
            </div>
          )}

          {product.is_combo && product.combo_items.length > 0 && (
            <div
              className="p-4 rounded-2xl space-y-1.5"
              style={{
                backgroundColor: 'var(--kk-surface-muted)',
              }}
            >
              <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
                Included in this bundle
              </p>
              <ul className="text-xs space-y-1" style={{ color: 'var(--kk-ink-muted)' }}>
                {product.combo_items.map((item, idx) => (
                  <li key={idx}>
                    {item.qty}× {item.title}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-xs leading-relaxed" style={{ color: 'var(--kk-ink-subtle)' }}>
            Freshly packed and dispatched inside Kollur Double Bedroom (Complex 1–3) with a 3-minute shop acceptance guarantee. Non-medical daily grocery item.
          </p>

          {/* Optional Monthly Milk Subscription — shown ONLY for Milk products */}
          {isMilk && onSubscribeMilk && !unavailable && (
            <div
              className="p-3.5 rounded-2xl space-y-3"
              style={{
                backgroundColor: 'var(--kk-surface-muted)',
                border: '1px solid var(--kk-primary)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-bold"
                    style={{ color: 'var(--kk-primary)' }}
                  >
                    <CalendarCheck size={15} aria-hidden="true" />
                    <span>Monthly Milk Subscription</span>
                  </span>
                  <p className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                    <span dir="ltr">{formatINR(quote.monthlyRateInr)}</span>/mo · Pay{' '}
                    <span dir="ltr" className="font-semibold">{quote.advancePct}%</span> start advance
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setSubDone(false);
                    setSubError(null);
                    setShowSub((s) => !s);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                  style={{
                    backgroundColor: showSub ? 'var(--kk-surface)' : 'var(--kk-primary)',
                    color: showSub ? 'var(--kk-primary)' : 'var(--kk-primary-contrast)',
                  }}
                >
                  {showSub ? 'Hide' : 'Subscribe'}
                </button>
              </div>

              {subDone && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold leading-relaxed" style={{ color: 'var(--kk-status-green)' }}>
                    Started {quote.months}-month milk plan! Pay{' '}
                    <span dir="ltr">{formatINR(quote.upfrontAmountInr)}</span> start advance via{' '}
                    {isSubUpi ? 'UPI (Online)' : 'Cash at Door'}.
                  </p>
                  {isSubUpi && (
                    <a
                      href={
                        buildUpiAppIntentUrl({
                          appId: subUpiApp,
                          upiId: shopUpiId,
                          payeeName: shopUpiName,
                          amountInr: quote.upfrontAmountInr,
                          note: `Milk Plan ${product.name_i18n.en}`,
                          isAndroid: typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || ''),
                          isWebView: isAndroidWebViewRuntime(),
                        }).primaryUrl
                      }
                      className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl text-xs font-bold"
                      style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                    >
                      Open {UPI_APPS.find((a) => a.id === subUpiApp)?.label || 'UPI App'} · Pay{' '}
                      {formatINR(quote.upfrontAmountInr)}
                    </a>
                  )}
                </div>
              )}

              {showSub && !subDone && (
                <div className="space-y-3 pt-1">
                  {/* Duration in Months */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold" style={{ color: 'var(--kk-ink)' }}>
                        Select Plan Duration (Months)
                      </span>
                      <div
                        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5"
                        style={{ backgroundColor: 'var(--kk-surface)' }}
                      >
                        <button
                          type="button"
                          aria-label="Decrease subscription months"
                          onClick={() => {
                            playClickTick();
                            setSubMonths((m) => Math.max(1, m - 1));
                          }}
                          className="w-5 h-5 flex items-center justify-center cursor-pointer"
                        >
                          <Minus size={12} />
                        </button>
                        <span dir="ltr" className="text-xs font-bold tabular-nums min-w-[44px] text-center">
                          {subMonths} {subMonths === 1 ? 'Mo' : 'Mos'}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase subscription months"
                          onClick={() => {
                            playClickTick();
                            setSubMonths((m) => Math.min(12, m + 1));
                          }}
                          className="w-5 h-5 flex items-center justify-center cursor-pointer"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {PRESET_SUB_MONTHS.map((m) => {
                        const active = subMonths === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              playClickTick();
                              setSubMonths(m);
                            }}
                            className="py-1.5 rounded-lg text-xs font-semibold cursor-pointer tabular-nums"
                            style={{
                              backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                              color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                              border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                            }}
                          >
                            {m} {m === 1 ? 'Mo' : 'Mos'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Delivery Slot & Daily Qty */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setSubSlot('morning_6_8');
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: subSlot === 'morning_6_8' ? 'var(--kk-primary)' : 'var(--kk-surface)',
                          color: subSlot === 'morning_6_8' ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                        }}
                      >
                        Morning 6–8 AM
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setSubSlot('evening_5_7');
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: subSlot === 'evening_5_7' ? 'var(--kk-primary)' : 'var(--kk-surface)',
                          color: subSlot === 'evening_5_7' ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                        }}
                      >
                        Evening 5–7 PM
                      </button>
                    </div>

                    <div
                      className="inline-flex items-center gap-2 rounded-lg px-2 py-1"
                      style={{ backgroundColor: 'var(--kk-surface)' }}
                    >
                      <button
                        type="button"
                        aria-label="Decrease daily milk packs"
                        onClick={() => {
                          playClickTick();
                          setSubQty((q) => Math.max(1, q - 1));
                        }}
                        className="w-6 h-6 flex items-center justify-center cursor-pointer"
                      >
                        <Minus size={13} />
                      </button>
                      <span dir="ltr" className="text-xs font-bold tabular-nums">
                        {subQty} / day
                      </span>
                      <button
                        type="button"
                        aria-label="Increase daily milk packs"
                        onClick={() => {
                          playClickTick();
                          setSubQty((q) => Math.min(10, q + 1));
                        }}
                        className="w-6 h-6 flex items-center justify-center cursor-pointer"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Monthly & Upfront Advance Payment Summary */}
                  <div
                    className="p-3 rounded-xl space-y-1.5 text-xs"
                    style={{
                      backgroundColor: 'var(--kk-surface)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <div className="flex items-center justify-between" style={{ color: 'var(--kk-ink-muted)' }}>
                      <span>Monthly rate ({subQty}/day)</span>
                      <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {formatINR(quote.monthlyRateInr * subQty)} / mo
                      </span>
                    </div>
                    <div className="flex items-center justify-between" style={{ color: 'var(--kk-ink-muted)' }}>
                      <span>
                        Plan total ({quote.months} {quote.months === 1 ? 'month' : 'months'})
                      </span>
                      <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {formatINR(quote.totalAmountInr)}
                      </span>
                    </div>
                    <div
                      className="pt-1.5 flex items-center justify-between font-bold"
                      style={{ borderTop: '1px dashed var(--kk-border)', color: 'var(--kk-primary)' }}
                    >
                      <span>Pay to start ({quote.advancePct}% advance)</span>
                      <span dir="ltr" className="text-sm tabular-nums">
                        {formatINR(quote.upfrontAmountInr)}
                      </span>
                    </div>
                    <p className="text-[11px] tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                      Remaining <span dir="ltr">{formatINR(quote.remainingBalanceInr)}</span> settled over{' '}
                      {quote.months} {quote.months === 1 ? 'month' : 'months'} ({quote.startsOn} → {quote.endsOn}).
                    </p>
                  </div>

                  {/* Upfront Advance Payment Method & Start CTA */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            setSubPaymentMode('cash');
                          }}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: !isSubUpi ? 'var(--kk-ink)' : 'var(--kk-surface)',
                            color: !isSubUpi ? 'var(--kk-canvas)' : 'var(--kk-ink)',
                          }}
                        >
                          Cash at Door
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            setSubPaymentMode('upi');
                          }}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: isSubUpi ? 'var(--kk-ink)' : 'var(--kk-surface)',
                            color: isSubUpi ? 'var(--kk-canvas)' : 'var(--kk-ink)',
                          }}
                        >
                          Pay via UPI (Online)
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={subSaving}
                        onClick={async () => {
                          setSubSaving(true);
                          setSubError(null);
                          try {
                            await onSubscribeMilk(
                              product,
                              subQty,
                              subMonths,
                              subSlot,
                              isSubUpi ? 'upi' : 'cash',
                              isSubUpi ? subUpiApp : undefined
                            );
                            playSuccessChime();
                            setSubDone(true);
                          } catch (err) {
                            setSubError(err instanceof Error ? err.message : 'Unable to start subscription.');
                          } finally {
                            setSubSaving(false);
                          }
                        }}
                        className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                        style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                      >
                        {subSaving ? 'Starting...' : `Pay ${formatINR(quote.upfrontAmountInr)} & Start`}
                      </button>
                    </div>

                    {isSubUpi && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {UPI_APPS.map((app) => {
                          const chosen = subUpiApp === app.id;
                          return (
                            <button
                              key={app.id}
                              type="button"
                              onClick={() => {
                                playClickTick();
                                setSubUpiApp(app.id);
                              }}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                              style={{
                                backgroundColor: chosen ? 'var(--kk-surface)' : 'var(--kk-canvas)',
                                color: chosen ? app.accentColor : 'var(--kk-ink-muted)',
                                border: `1px solid ${chosen ? app.accentColor : 'var(--kk-border)'}`,
                              }}
                            >
                              {app.shortLabel}
                            </button>
                          );
                        })}
                        <span dir="ltr" className="text-[10px] font-mono ms-auto" style={{ color: 'var(--kk-teal)' }}>
                          {shopUpiId}
                        </span>
                      </div>
                    )}
                  </div>

                  {subError && (
                    <p className="text-[11px] font-medium" style={{ color: 'var(--kk-status-red)' }}>
                      {subError}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div
            className="pt-3 flex items-center justify-between gap-4"
            style={{ borderTop: '1px solid var(--kk-border)' }}
          >
            {(() => {
              const verifiedDiscount = getVerifiedProductDiscount(product);
              return (
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    dir="ltr"
                    className="text-2xl font-bold tabular-nums"
                    style={{ color: 'var(--kk-ink)' }}
                  >
                    {formatINR(product.price_inr)}
                  </span>
                  {verifiedDiscount && (
                    <>
                      <span
                        dir="ltr"
                        className="text-sm line-through tabular-nums"
                        style={{ color: 'var(--kk-ink-subtle)' }}
                      >
                        {formatINR(verifiedDiscount.mrpInr)}
                      </span>
                      <span
                        dir="ltr"
                        className="px-2 py-0.5 rounded-full text-xs font-bold tabular-nums"
                        style={{
                          backgroundColor: 'var(--kk-status-green-soft)',
                          color: 'var(--kk-status-green)',
                        }}
                      >
                        {verifiedDiscount.discountPct}% off · Save {formatINR(verifiedDiscount.savingsInr)}
                      </span>
                    </>
                  )}
                </div>
              );
            })()}

            {unavailable ? (
              <span className="text-sm font-semibold" style={{ color: 'var(--kk-status-red)' }}>
                {!product.in_stock ? dict.outOfStock : dict.shopClosed}
              </span>
            ) : qty === 0 ? (
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  onAdd(product);
                }}
                className="px-6 h-11 text-sm font-semibold flex items-center gap-2 cursor-pointer kk-morph-btn whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--kk-primary)',
                  color: 'var(--kk-primary-contrast)',
                }}
              >
                <Plus size={16} aria-hidden="true" />
                <span>{dict.addBtn}</span>
              </button>
            ) : (
              <div
                className="flex items-center justify-between h-11 min-w-[128px] rounded-full overflow-hidden morph-spring"
                style={{
                  backgroundColor: 'var(--kk-primary)',
                  color: 'var(--kk-primary-contrast)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    onDecrement(product);
                  }}
                  aria-label={`Decrease quantity of ${title}`}
                  className="w-10 h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast"
                >
                  <Minus size={16} aria-hidden="true" />
                </button>
                <span dir="ltr" className="text-sm font-bold tabular-nums">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    onAdd(product);
                  }}
                  aria-label={`Increase quantity of ${title}`}
                  className="w-10 h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast"
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
