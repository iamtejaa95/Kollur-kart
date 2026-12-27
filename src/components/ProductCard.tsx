import { useState } from 'react';
import { Heart, Minus, Plus, ShoppingBasket } from 'lucide-react';
import { formatShopHours, isShopCurrentlyOpen } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { resolveAssetUrl } from '../lib/imageUpload';
import { LOW_STOCK_THRESHOLD, normalizeStockQty } from '../lib/stock';
import { getVerifiedProductDiscount } from '../lib/discount';
import { RollingNumber } from './RollingNumber';
import type { Language, Shop, ShopProduct } from '../types/schema';

interface ProductCardProps {
  product: ShopProduct;
  shop?: Shop;
  lang: Language;
  dict: Dictionary;
  qty: number;
  compact?: boolean;
  density?: 'regular' | 'compact' | 'mini';
  isFavorite?: boolean;
  onToggleFavorite?: (product: ShopProduct) => void;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onInspect: (product: ShopProduct) => void;
}

/**
 * Shape-morphing e-commerce product card with morphing `+ Add` -> `- [qty] +` stepper
 * and tap-to-inspect detail sheet trigger.
 */
export function ProductCard({
  product,
  shop,
  lang,
  dict,
  qty,
  compact = false,
  density,
  isFavorite = false,
  onToggleFavorite,
  onAdd,
  onDecrement,
  onInspect,
}: ProductCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const effectiveDensity: 'regular' | 'compact' | 'mini' =
    density ?? (compact ? 'compact' : 'regular');
  const isMini = effectiveDensity === 'mini';
  const isCompact = effectiveDensity === 'compact';

  const title = pickText(product.name_i18n, lang);
  const shopOpen = shop ? isShopCurrentlyOpen(shop) : true;
  const shopHours = shop ? formatShopHours(shop) : null;
  const unavailable = !product.in_stock || !shopOpen;
  const stockQty = normalizeStockQty(product.stock_qty);
  const showLowStockTag =
    product.in_stock &&
    shopOpen &&
    (Boolean(product.low_stock) || (stockQty !== undefined && stockQty > 0 && stockQty <= LOW_STOCK_THRESHOLD));
  const lowStockLabel =
    stockQty !== undefined && stockQty > 0 && stockQty <= LOW_STOCK_THRESHOLD
      ? `Only ${stockQty} left`
      : 'Low stock';

  return (
    <article
      className={`group kk-morph-card kk-glass-card kk-product-perf flex flex-col h-full overflow-hidden ${
        isMini ? 'p-1 sm:p-1.5' : 'p-1.5 sm:p-2'
      }`}
      style={{ borderRadius: isMini ? 18 : 26 }}
    >
      <div
        className={`relative w-full overflow-hidden ${
          isMini
            ? 'aspect-[4/3] rounded-[14px] sm:rounded-[12px]'
            : 'aspect-[4/3] rounded-[20px] sm:rounded-[18px]'
        }`}
        style={{
          backgroundColor: 'var(--kk-surface-muted)',
        }}
      >
        <button
          type="button"
          onClick={() => {
            playClickTick();
            onInspect(product);
          }}
          aria-label={`View details for ${title}`}
          className="w-full h-full overflow-hidden text-start cursor-pointer block"
        >
          {!imgFailed && product.thumb_url ? (
            <img
              src={resolveAssetUrl(product.thumb_url)}
              alt={title}
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04] ${
                unavailable ? 'opacity-60 grayscale-[35%]' : ''
              }`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 text-center">
              <ShoppingBasket
                size={isMini ? 18 : isCompact ? 22 : 28}
                style={{ color: 'var(--kk-primary)' }}
                aria-hidden="true"
              />
              <span
                className={`${isMini ? 'text-[10px]' : 'text-xs'} font-medium line-clamp-2`}
                style={{ color: 'var(--kk-ink-muted)' }}
              >
                {title}
              </span>
            </div>
          )}
        </button>

        {showLowStockTag && (
          <span
            className={`absolute bottom-1.5 start-1.5 rounded-md font-bold tabular-nums pointer-events-none ${
              isMini ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
            }`}
            style={{
              backgroundColor: 'rgba(180, 83, 9, 0.9)',
              color: '#FFFBEB',
            }}
          >
            {lowStockLabel}
          </span>
        )}

        {onToggleFavorite && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              playClickTick();
              onToggleFavorite(product);
            }}
            aria-label={isFavorite ? `Remove ${title} from saved list` : `Save ${title} to grocery list`}
            aria-pressed={isFavorite}
            className={`absolute top-1.5 end-1.5 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-90 ${
              isMini ? 'w-6 h-6' : 'w-8 h-8 top-2 end-2'
            }`}
            style={{
              backgroundColor: 'var(--kk-surface)',
              color: isFavorite ? 'var(--kk-status-red)' : 'var(--kk-ink-muted)',
              border: '1px solid var(--kk-border)',
              boxShadow: '0 2px 8px rgba(24, 34, 16, 0.14)',
            }}
          >
            <Heart size={isMini ? 11 : 14} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className={`flex flex-col flex-1 ${
          isMini
            ? 'px-0.5 pt-1 pb-0.5 gap-0.5'
            : isCompact
              ? 'px-1.5 pt-2.5 pb-1.5 sm:px-2 sm:pt-3 gap-1.5'
              : 'px-2 pt-3 pb-2 gap-2.5'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            playClickTick();
            onInspect(product);
          }}
          className="flex flex-col gap-0.5 text-start cursor-pointer"
        >
          <h3
            className={`${
              isMini
                ? 'text-[10.5px] sm:text-xs leading-[1.15] line-clamp-1'
                : isCompact
                  ? 'text-[13px] sm:text-sm leading-snug line-clamp-2'
                  : 'text-[15px] leading-snug line-clamp-2'
            } font-semibold group-hover:underline underline-offset-2`}
            style={{ color: 'var(--kk-ink)' }}
          >
            {title}
          </h3>

          <div
            className={`${isMini ? 'text-[9.5px] leading-tight' : 'text-[11px] sm:text-xs'} line-clamp-1`}
            style={{ color: 'var(--kk-ink-muted)' }}
          >
            <span>{product.unit_label}</span>
            {!isMini && product.is_combo && product.combo_items.length > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{product.combo_items.map((c) => c.title).join(', ')}</span>
              </>
            )}
          </div>
        </button>

        <div
          className={`mt-auto ${
            isMini
              ? qty > 0
                ? 'pt-0.5 flex flex-col gap-1'
                : 'pt-0.5 flex items-center justify-between gap-1'
              : 'pt-1.5 flex items-center justify-between gap-1.5'
          }`}
        >
          {(() => {
            const verifiedDiscount = getVerifiedProductDiscount(product);
            return (
              <div className="flex flex-wrap items-baseline gap-1 min-w-0">
                <span
                  dir="ltr"
                  className={`font-display ${
                    isMini ? 'text-[11.5px] sm:text-[13px]' : isCompact ? 'text-[15px] sm:text-base' : 'text-[17px]'
                  } font-bold tabular-nums leading-none`}
                  style={{ color: 'var(--kk-ink)' }}
                >
                  {formatINR(product.price_inr)}
                </span>
                {verifiedDiscount && (
                  <>
                    <span
                      dir="ltr"
                      className={`${isMini ? 'text-[9.5px]' : 'text-[11px]'} line-through tabular-nums leading-none`}
                      style={{ color: 'var(--kk-ink-subtle)' }}
                    >
                      {formatINR(verifiedDiscount.mrpInr)}
                    </span>
                    <span
                      dir="ltr"
                      className={`${isMini ? 'text-[9.5px]' : 'text-[10.5px]'} font-bold tabular-nums leading-none`}
                      style={{ color: 'var(--kk-status-green)' }}
                    >
                      {verifiedDiscount.discountPct}% off
                    </span>
                  </>
                )}
              </div>
            );
          })()}

          {unavailable ? (
            <span
              className={`${
                isMini ? 'text-[9px] text-center px-1.5 py-0.5 rounded-full shrink-0' : 'text-[10px] sm:text-[11px] text-end'
              } font-medium leading-tight`}
              style={{
                color: 'var(--kk-status-red)',
                backgroundColor: isMini ? 'var(--kk-status-red-soft)' : 'transparent',
              }}
            >
              {!product.in_stock ? (isMini ? 'Out' : dict.outOfStock) : (isMini ? 'Closed' : dict.shopClosed)}
              {!isMini && !shopOpen && product.in_stock && shopHours ? (
                <span className="block text-[9px] font-normal" style={{ color: 'var(--kk-ink-subtle)' }}>
                  {shopHours}
                </span>
              ) : null}
            </span>
          ) : (
            <div
              key={`pill-${qty > 0 ? 'active' : 'idle'}-${qty}`}
              data-active={qty > 0 ? 'true' : 'false'}
              className={`kk-qty-stepper flex items-center justify-between overflow-hidden ${
                isMini ? (qty > 0 ? 'w-full' : 'shrink-0') : 'shrink-0'
              }`}
              style={{
                height: isMini ? 24 : isCompact ? 34 : 38,
                ...(isMini
                  ? qty === 0
                    ? { minWidth: 26 }
                    : {}
                  : { width: isCompact ? 84 : 104 }),
                borderRadius: 999,
                background: qty > 0 ? 'var(--kk-primary-grad)' : 'var(--kk-surface-muted)',
                color: qty > 0 ? 'var(--kk-primary-contrast)' : 'var(--kk-primary)',
                border: qty > 0 ? '1px solid transparent' : '1px solid var(--kk-border-strong)',
              }}
            >
              {qty === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    onAdd(product);
                  }}
                  aria-label={`Add ${title} to basket`}
                  className={`w-full h-full flex items-center justify-center gap-0.5 font-semibold cursor-pointer whitespace-nowrap rounded-full transition-transform active:scale-95 ${
                    isMini ? 'px-1.5 text-[10.5px]' : isCompact ? 'px-2 text-[11px]' : 'px-3 text-xs'
                  }`}
                >
                  <Plus size={isMini ? 12 : isCompact ? 12 : 14} aria-hidden="true" />
                  {!isMini && <span>{dict.addBtn}</span>}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      onDecrement(product);
                    }}
                    aria-label={`Decrease quantity of ${title}`}
                    className={`${
                      isMini ? 'w-6 sm:w-7' : isCompact ? 'w-7' : 'w-9'
                    } h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast`}
                  >
                    <Minus size={isMini ? 11 : isCompact ? 12 : 14} aria-hidden="true" />
                  </button>
                  <RollingNumber
                    value={qty}
                    className="text-[11px] sm:text-xs font-semibold min-w-[14px] justify-center"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      onAdd(product);
                    }}
                    aria-label={`Increase quantity of ${title}`}
                    className={`${
                      isMini ? 'w-6 sm:w-7' : isCompact ? 'w-7' : 'w-9'
                    } h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast`}
                  >
                    <Plus size={isMini ? 11 : isCompact ? 12 : 14} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
