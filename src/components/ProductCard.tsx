import { useState } from 'react';
import { Heart, Minus, Plus, ShoppingBasket } from 'lucide-react';
import { formatShopHours, isShopCurrentlyOpen } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { resolveAssetUrl } from '../lib/imageUpload';
import type { Language, Shop, ShopProduct } from '../types/schema';

interface ProductCardProps {
  product: ShopProduct;
  shop?: Shop;
  lang: Language;
  dict: Dictionary;
  qty: number;
  compact?: boolean;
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
  isFavorite = false,
  onToggleFavorite,
  onAdd,
  onDecrement,
  onInspect,
}: ProductCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const title = pickText(product.name_i18n, lang);
  const shopOpen = shop ? isShopCurrentlyOpen(shop) : true;
  const shopHours = shop ? formatShopHours(shop) : null;
  const unavailable = !product.in_stock || !shopOpen;
  const savings = Math.max(0, product.mrp_inr - product.price_inr);

  return (
    <article
      className="group kk-morph-card kk-glass-card kk-product-perf flex flex-col h-full overflow-hidden p-1.5 sm:p-2"
    >
      <div
        className="relative w-full aspect-[4/3] overflow-hidden rounded-[20px]"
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
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-3 text-center">
              <ShoppingBasket size={compact ? 22 : 28} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
              <span className="text-xs font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
                {title}
              </span>
            </div>
          )}
        </button>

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
            className="absolute top-2 end-2 w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-90"
            style={{
              backgroundColor: 'var(--kk-surface)',
              color: isFavorite ? 'var(--kk-status-red)' : 'var(--kk-ink-muted)',
              border: '1px solid var(--kk-border)',
              boxShadow: '0 2px 8px rgba(24, 34, 16, 0.14)',
            }}
          >
            <Heart size={14} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className={`flex flex-col flex-1 ${compact ? 'px-1.5 pt-2.5 pb-1.5 sm:px-2 sm:pt-3 gap-1.5' : 'px-2 pt-3 pb-2 gap-2.5'}`}>
        <button
          type="button"
          onClick={() => {
            playClickTick();
            onInspect(product);
          }}
          className="flex flex-col gap-0.5 sm:gap-1 text-start cursor-pointer"
        >
          <h3
            className={`${
              compact ? 'text-[13px] sm:text-sm' : 'text-[15px]'
            } font-semibold leading-snug line-clamp-2 group-hover:underline underline-offset-2`}
            style={{ color: 'var(--kk-ink)' }}
          >
            {title}
          </h3>

          <div className="text-[11px] sm:text-xs line-clamp-1" style={{ color: 'var(--kk-ink-muted)' }}>
            <span>{product.unit_label}</span>
            {product.is_combo && product.combo_items.length > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{product.combo_items.map((c) => c.title).join(', ')}</span>
              </>
            )}
          </div>
        </button>

        <div className="mt-auto pt-1.5 flex items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
            <span
              dir="ltr"
              className={`font-display ${compact ? 'text-[15px] sm:text-base' : 'text-[17px]'} font-bold tabular-nums`}
              style={{ color: 'var(--kk-ink)' }}
            >
              {formatINR(product.price_inr)}
            </span>
            {savings > 0 && (
              <>
                <span
                  dir="ltr"
                  className="text-[10px] sm:text-xs line-through tabular-nums truncate"
                  style={{ color: 'var(--kk-ink-subtle)' }}
                >
                  {formatINR(product.mrp_inr)}
                </span>
                <span
                  dir="ltr"
                  className="text-[10px] sm:text-[11px] font-semibold tabular-nums"
                  style={{ color: 'var(--kk-accent-ink)' }}
                >
                  Save {formatINR(savings)}
                </span>
              </>
            )}
          </div>

          {unavailable ? (
            <span
              className="text-[10px] sm:text-[11px] font-medium text-end leading-tight"
              style={{ color: 'var(--kk-status-red)' }}
            >
              {!product.in_stock ? dict.outOfStock : dict.shopClosed}
              {!shopOpen && product.in_stock && shopHours ? (
                <span className="block text-[9px] font-normal" style={{ color: 'var(--kk-ink-subtle)' }}>
                  {shopHours}
                </span>
              ) : null}
            </span>
          ) : (
            <div
              key={`pill-${qty > 0 ? 'active' : 'idle'}-${qty}`}
              data-active={qty > 0 ? 'true' : 'false'}
              className="kk-qty-stepper flex items-center justify-between overflow-hidden shrink-0"
              style={{
                height: compact ? 34 : 38,
                width: compact ? 84 : 104,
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
                  className={`w-full h-full flex items-center justify-center gap-1 font-semibold cursor-pointer whitespace-nowrap rounded-full transition-transform active:scale-95 ${
                    compact ? 'px-2 text-[11px]' : 'px-3 text-xs'
                  }`}
                >
                  <Plus size={compact ? 12 : 14} aria-hidden="true" />
                  <span>{dict.addBtn}</span>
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
                    className={`${compact ? 'w-7' : 'w-9'} h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast`}
                  >
                    <Minus size={compact ? 12 : 14} aria-hidden="true" />
                  </button>
                  <span
                    key={`q-${qty}`}
                    dir="ltr"
                    className="kk-num-bump text-xs font-semibold tabular-nums min-w-[16px] text-center"
                  >
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      onAdd(product);
                    }}
                    aria-label={`Increase quantity of ${title}`}
                    className={`${compact ? 'w-7' : 'w-9'} h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast`}
                  >
                    <Plus size={compact ? 12 : 14} aria-hidden="true" />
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
