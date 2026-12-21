import { useState } from 'react';
import { Minus, Plus, ShoppingBasket, Store, X } from 'lucide-react';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import type { ComplexId, Language, PlatformConfig, Shop, ShopProduct } from '../types/schema';

interface ProductDetailSheetProps {
  product: ShopProduct;
  shop?: Shop;
  selectedComplex: ComplexId;
  config: PlatformConfig;
  lang: Language;
  dict: Dictionary;
  qty: number;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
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
  onAdd,
  onDecrement,
  onClose,
}: ProductDetailSheetProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const title = pickText(product.name_i18n, lang);
  const shopName = shop ? pickText(shop.name_i18n, lang) : '';
  const savings = Math.max(0, product.mrp_inr - product.price_inr);
  const unavailable = !product.in_stock || (shop ? !shop.is_open : false);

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
        className="relative z-10 w-full sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl kk-card-morph-in"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div
          className="relative aspect-[4/3] w-full overflow-hidden shrink-0"
          style={{ backgroundColor: 'var(--kk-surface-muted)' }}
        >
          {!imgFailed && product.thumb_url ? (
            <img
              src={product.thumb_url}
              alt={title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <ShoppingBasket size={42} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={dict.close}
            className="absolute top-3 end-3 w-10 h-10 rounded-full flex items-center justify-center cursor-pointer kk-morph-btn"
            style={{
              backgroundColor: 'var(--kk-surface)',
              color: 'var(--kk-ink)',
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
              <Store size={13} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
              <span>{shopName}</span>
              {shop && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr">Complex {shop.complex_id}</span>
                </>
              )}
            </div>

            <h2 className="text-xl font-bold leading-snug" style={{ color: 'var(--kk-ink)' }}>
              {title}
            </h2>

            <p className="text-sm" style={{ color: 'var(--kk-ink-muted)' }}>
              {product.unit_label}
              {savings > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span style={{ color: 'var(--kk-status-green)' }}>
                    Save <span dir="ltr">{formatINR(savings)}</span>
                  </span>
                </>
              )}
            </p>
          </div>

          {product.is_combo && product.combo_items.length > 0 && (
            <div
              className="p-4 rounded-2xl space-y-1.5"
              style={{
                backgroundColor: 'var(--kk-canvas)',
                border: '1px solid var(--kk-border)',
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
            Freshly packed and dispatched inside Kolluru Double Bedroom (Complex 1–3) with a 3-minute shop acceptance guarantee. Non-medical daily grocery item.
          </p>

          <div
            className="pt-3 flex items-center justify-between gap-4"
            style={{ borderTop: '1px solid var(--kk-border)' }}
          >
            <div className="flex items-baseline gap-2">
              <span
                dir="ltr"
                className="text-2xl font-bold tabular-nums"
                style={{ color: 'var(--kk-ink)' }}
              >
                {formatINR(product.price_inr)}
              </span>
              {savings > 0 && (
                <span
                  dir="ltr"
                  className="text-sm line-through tabular-nums"
                  style={{ color: 'var(--kk-ink-subtle)' }}
                >
                  {formatINR(product.mrp_inr)}
                </span>
              )}
            </div>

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
