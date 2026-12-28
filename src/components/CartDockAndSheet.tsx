import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import {
  ArrowRight,
  Minus,
  Plus,
  ShoppingBasket,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import {
  calculateBill,
  formatFullFlatLabel,
  validateKolluruAddress,
} from '../lib/economics';
import {
  SWIPE_REVEAL_WIDTH,
  computeSwipeOffsetPx,
  getOffsetForSide,
  hasSeenCartSwipeHint,
  markCartSwipeHintSeen,
  resolveSwipeRelease,
  type SwipeOpenSide,
} from '../lib/cartSwipe';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { resolveAssetUrl } from '../lib/imageUpload';
import { isProductAvailableForBrowsing } from '../lib/stock';
import { useScrollLock } from '../lib/useScrollLock';
import { RollingNumber } from './RollingNumber';
import type {
  CartEntry,
  ComplexId,
  Language,
  PlatformConfig,
  Shop,
  ShopProduct,
} from '../types/schema';

interface CartDockAndSheetProps {
  open: boolean;
  onToggle: (open: boolean) => void;
  cart: CartEntry[];
  products: ShopProduct[];
  shops: Shop[];
  selectedComplex: ComplexId;
  blockTower: string;
  flatNo: string;
  isInsideKolluru2Bhk: boolean;
  lang: Language;
  dict: Dictionary;
  config: PlatformConfig;
  errorMsg: string | null;
  /** True when the Home mobile bottom nav splits into Home (left) + Search (right). */
  isNavSplit?: boolean;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onRemoveItem: (product: ShopProduct) => void;
  onClearCart: () => void;
  onContinueToCheckout: () => void;
}

interface SwipeableCartItemProps {
  entry: CartEntry;
  product: ShopProduct;
  lang: Language;
  isOpenSide: SwipeOpenSide;
  shouldPeekHint: boolean;
  onOpenSideChange: (side: SwipeOpenSide) => void;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onRemoveItem: (product: ShopProduct) => void;
}

/**
 * Tactile bidirectional swipeable cart item card:
 * - First slide left or right snaps open to reveal a rounded red trash bin.
 * - Second slide in the same direction or tapping the red bin deletes the item.
 * - First-time users silently see a single gentle peek animation (no explanatory text).
 */
function SwipeableCartItem({
  entry,
  product,
  lang,
  isOpenSide,
  shouldPeekHint,
  onOpenSideChange,
  onAdd,
  onDecrement,
  onRemoveItem,
}: SwipeableCartItemProps) {
  const title = pickText(product.name_i18n, lang);
  const [dragOffset, setDragOffset] = useState<number>(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [peekOffset, setPeekOffset] = useState<number | null>(null);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startSide: SwipeOpenSide;
    locked: 'none' | 'horizontal' | 'vertical';
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!shouldPeekHint) return undefined;
    const t1 = window.setTimeout(() => {
      setPeekOffset(-72);
    }, 480);
    const t2 = window.setTimeout(() => {
      setPeekOffset(0);
    }, 1220);
    const t3 = window.setTimeout(() => {
      setPeekOffset(null);
      markCartSwipeHintSeen();
    }, 1680);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [shouldPeekHint]);

  const activeOffset = isDragging
    ? dragOffset
    : peekOffset !== null
      ? peekOffset
      : isRemoving
        ? (isOpenSide === 'right' ? 380 : -380)
        : getOffsetForSide(isOpenSide);

  const showLeftBin = activeOffset > 4;
  const showRightBin = activeOffset < -4;

  const triggerDelete = () => {
    if (isRemoving) return;
    playClickTick();
    setIsRemoving(true);
    window.setTimeout(() => {
      onRemoveItem(product);
    }, 210);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement)?.closest('button')) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startSide: isOpenSide,
      locked: 'none',
      moved: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;

    if (d.locked === 'none') {
      if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.4) {
        d.locked = 'vertical';
        dragRef.current = null;
        return;
      }
      if (Math.abs(dx) >= 5) {
        d.locked = 'horizontal';
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore unsupported capture
        }
        setIsDragging(true);
        setPeekOffset(null);
      } else {
        return;
      }
    }

    if (d.locked === 'horizontal') {
      d.moved = true;
      setDragOffset(computeSwipeOffsetPx(d.startSide, dx));
    }
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const wasHorizontal = d.locked === 'horizontal';
    dragRef.current = null;
    setIsDragging(false);
    setDragOffset(0);

    if (wasHorizontal) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      const { nextSide, shouldDelete } = resolveSwipeRelease(d.startSide, dx);
      if (shouldDelete) {
        triggerDelete();
      } else {
        onOpenSideChange(nextSide);
      }
    } else if (isOpenSide !== 'closed') {
      onOpenSideChange('closed');
    }
  };

  return (
    <div
      className="relative overflow-hidden rounded-[22px] transition-all duration-300"
      style={{
        maxHeight: isRemoving ? 0 : 140,
        opacity: isRemoving ? 0 : 1,
        transform: isRemoving ? 'scale(0.92)' : 'scale(1)',
        marginBottom: isRemoving ? 0 : 10,
        transitionTimingFunction: 'cubic-bezier(0.22, 1.18, 0.36, 1)',
      }}
      data-swipe-side={isOpenSide}
      data-testid={`cart-item-${product.id}`}
    >
      {/* Left-side Soft Pink Trash Bin (revealed when sliding RIGHT) */}
      <button
        type="button"
        onClick={triggerDelete}
        aria-label={`Delete ${title}`}
        tabIndex={showLeftBin ? 0 : -1}
        className="absolute inset-y-0 start-0 flex items-center justify-center rounded-[20px] cursor-pointer transition-opacity duration-150"
        style={{
          width: SWIPE_REVEAL_WIDTH - 8,
          backgroundColor: 'var(--kk-status-red-soft)',
          color: 'var(--kk-status-red)',
          opacity: showLeftBin ? 1 : 0,
          pointerEvents: showLeftBin ? 'auto' : 'none',
        }}
      >
        <Trash2 size={20} strokeWidth={2.1} aria-hidden="true" />
      </button>

      {/* Right-side Soft Pink Trash Bin (revealed when sliding LEFT) */}
      <button
        type="button"
        onClick={triggerDelete}
        aria-label={`Delete ${title}`}
        tabIndex={showRightBin ? 0 : -1}
        className="absolute inset-y-0 end-0 flex items-center justify-center rounded-[20px] cursor-pointer transition-opacity duration-150"
        style={{
          width: SWIPE_REVEAL_WIDTH - 8,
          backgroundColor: 'var(--kk-status-red-soft)',
          color: 'var(--kk-status-red)',
          opacity: showRightBin ? 1 : 0,
          pointerEvents: showRightBin ? 'auto' : 'none',
        }}
      >
        <Trash2 size={20} strokeWidth={2.1} aria-hidden="true" />
      </button>

      {/* Sliding opaque foreground card */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className="relative z-10 p-2.5 flex items-center gap-3 rounded-[22px] touch-pan-y select-none cursor-grab active:cursor-grabbing"
        style={{
          background: 'var(--kk-cart-item-bg)',
          boxShadow: 'var(--kk-cart-item-shadow)',
          transform: `translate3d(${activeOffset}px, 0, 0)`,
          transition: isDragging
            ? 'none'
            : 'transform 340ms cubic-bezier(0.32, 1.18, 0.54, 1)',
        }}
      >
        {/* Crisp rounded thumbnail */}
        <div
          className="w-14 h-14 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center"
          style={{
            backgroundColor: 'var(--kk-studio-bg)',
            border: '1px solid var(--kk-border)',
          }}
        >
          {product.thumb_url ? (
            <img
              src={resolveAssetUrl(product.thumb_url)}
              alt={title}
              draggable={false}
              className="w-full h-full object-cover scale-[1.12]"
              referrerPolicy="no-referrer"
            />
          ) : (
            <ShoppingBasket size={20} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
          )}
        </div>

        {/* Title + unit + stepper */}
        <div className="min-w-0 flex-1 flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p
                className="text-[13.5px] font-semibold leading-tight line-clamp-1"
                style={{ color: 'var(--kk-ink)' }}
              >
                {title}
              </p>
              <p className="text-[11px] tabular-nums mt-0.5 truncate" style={{ color: 'var(--kk-ink-subtle)' }}>
                {product.unit_label}
              </p>
            </div>
            <span
              dir="ltr"
              className="px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums shrink-0"
              style={{
                backgroundColor: 'var(--kk-surface-muted)',
                color: 'var(--kk-ink)',
              }}
            >
              <RollingNumber value={product.price_inr * entry.qty} prefix="₹" localeFormat />
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div
              key={`cs-${entry.qty}`}
              data-active="true"
              className="kk-qty-stepper inline-flex items-center rounded-full"
              style={{
                backgroundColor: 'var(--kk-canvas)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  onDecrement(product);
                }}
                aria-label={`Remove one ${title}`}
                className="w-7 h-6 flex items-center justify-center cursor-pointer active:scale-90 morph-fast"
                style={{ color: 'var(--kk-ink)' }}
              >
                <Minus size={12} />
              </button>
              <RollingNumber
                value={entry.qty}
                className="w-6 justify-center text-xs font-bold"
                style={{ color: 'var(--kk-ink)' }}
              />
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  onAdd(product);
                }}
                aria-label={`Add one ${title}`}
                className="w-7 h-6 flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--kk-primary)' }}
              >
                <Plus size={12} />
              </button>
            </div>
            <span dir="ltr" className="text-[11px] tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
              {formatINR(product.price_inr)} ea
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Floating Cart dock morphing into the notched deep-olive Cart popup sheet
 * with silent bidirectional swipe-to-delete on every item.
 */
export function CartDockAndSheet({
  open,
  onToggle,
  cart,
  products,
  shops,
  selectedComplex,
  blockTower,
  flatNo,
  isInsideKolluru2Bhk,
  lang,
  dict,
  config,
  errorMsg,
  isNavSplit = false,
  onAdd,
  onDecrement,
  onRemoveItem,
  onClearCart,
  onContinueToCheckout,
}: CartDockAndSheetProps) {
  useScrollLock(open);
  const addressCheck = validateKolluruAddress(selectedComplex, blockTower, flatNo, isInsideKolluru2Bhk);
  const [openSwipeMap, setOpenSwipeMap] = useState<Record<string, SwipeOpenSide>>({});
  const [hintArmed, setHintArmed] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : true
  );
  const expandedContentRef = useRef<HTMLDivElement>(null);
  const [expandedHeight, setExpandedHeight] = useState<number>(98);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const lines = cart
    .map((entry) => {
      const product = products.find((p) => p.id === entry.product_id);
      if (!product) return null;
      return { entry, product };
    })
    .filter((item): item is { entry: CartEntry; product: ShopProduct } => item !== null);

  useEffect(() => {
    if (open && lines.length > 0 && !hasSeenCartSwipeHint()) {
      setHintArmed(true);
    } else if (!open) {
      setOpenSwipeMap({});
      setHintArmed(false);
    }
  }, [open, lines.length]);

  const activeShop = lines.length > 0 ? shops.find((s) => s.id === lines[0].product.shop_id) : undefined;
  const subtotal = lines.reduce((sum, l) => sum + l.product.price_inr * l.entry.qty, 0);
  const itemCount = lines.reduce((sum, l) => sum + l.entry.qty, 0);
  const shopComplex = activeShop?.complex_id ?? selectedComplex;
  const bill = calculateBill(subtotal, itemCount, selectedComplex, shopComplex, config);

  const freeDeliverySuggestions =
    activeShop && bill.remainingForFreeDeliveryInr > 0
      ? products
          .filter(
            (p) =>
              p.shop_id === activeShop.id &&
              isProductAvailableForBrowsing(p) &&
              !p.is_restricted_blocked &&
              !cart.some((c) => c.product_id === p.id)
          )
          .slice(0, 3)
      : [];

  const isCircleSplit = Boolean(isNavSplit) && isMobileViewport;

  useLayoutEffect(() => {
    if (open || itemCount === 0 || isCircleSplit) return;
    const el = expandedContentRef.current;
    if (!el) return;
    const measured = Math.ceil(el.getBoundingClientRect().height);
    if (measured > 60 && measured !== expandedHeight) {
      setExpandedHeight(measured);
    }
  }, [open, itemCount, isCircleSplit, bill.remainingForFreeDeliveryInr, expandedHeight]);

  const progressRatio = Math.max(0, Math.min(1, bill.freeDeliveryProgressPct / 100));
  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progressRatio);

  return (
    <>
      {/* Floating Cart Card + Bottom Free-Delivery Bar (morphs to right-aligned circle on Home nav split) */}
      {!open && itemCount > 0 && (
        <div
          className="fixed z-40 kk-cart-dock-enter kk-cart-dock-morph"
          style={
            isMobileViewport
              ? {
                  right: isCircleSplit ? '12px' : 'max(16px, calc(50% - 220px))',
                  bottom: isCircleSplit ? 'calc(max(0.75rem, env(safe-area-inset-bottom)) + 62px)' : '88px',
                  width: isCircleSplit ? '56px' : 'min(calc(100vw - 2rem), 440px)',
                }
              : {
                  right: '20px',
                  bottom: '96px',
                  minWidth: '290px',
                }
          }
          data-coach="dock"
          data-morph-circle={isCircleSplit ? 'true' : 'false'}
          data-testid="floating-cart-bar"
        >
          <button
            type="button"
            onClick={() => {
              playClickTick();
              onToggle(true);
            }}
            aria-label={`${dict.cartLabel}: ${itemCount} ${dict.itemsWord}, ${formatINR(bill.totalInr)}`}
            className="w-full overflow-hidden text-start cursor-pointer relative kk-cart-dock-morph"
            style={{
              background: 'var(--kk-primary-grad)',
              color: 'var(--kk-primary-contrast)',
              boxShadow: 'var(--kk-shadow-dock)',
              borderRadius: isCircleSplit ? '9999px' : '24px',
              height: isMobileViewport ? (isCircleSplit ? 56 : expandedHeight) : undefined,
            }}
          >
            {/* Wide Cart + Free-Delivery Progress Bar Layer */}
            <div
              ref={expandedContentRef}
              aria-hidden={isCircleSplit}
              style={{
                opacity: isCircleSplit ? 0 : 1,
                transform: isCircleSplit ? 'scale(0.84)' : 'scale(1)',
                transition: 'opacity 180ms ease, transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
                pointerEvents: isCircleSplit ? 'none' : 'auto',
              }}
            >
              <div className="px-4 py-3 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2.5 text-sm font-semibold whitespace-nowrap min-w-0">
                  <span className="inline-flex items-center -space-x-2 shrink-0">
                    {lines.slice(0, 3).map(({ product }) => (
                      <span
                        key={product.id}
                        className="w-7 h-7 rounded-lg overflow-hidden inline-flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: 'var(--kk-surface-muted)',
                          border: '1.5px solid var(--kk-primary)',
                        }}
                      >
                        {product.thumb_url ? (
                          <img
                            src={resolveAssetUrl(product.thumb_url)}
                            alt=""
                            aria-hidden="true"
                            className="w-full h-full object-cover scale-[1.2]"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <ShoppingBasket size={13} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                        )}
                      </span>
                    ))}
                  </span>
                  <span dir="ltr" className="inline-flex items-baseline gap-1">
                    <RollingNumber value={itemCount} />
                    <span>{itemCount === 1 && dict.itemsWord === 'items' ? 'item' : dict.itemsWord}</span>
                  </span>
                </span>
                <span className="inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap shrink-0">
                  <RollingNumber value={bill.totalInr} prefix="₹" localeFormat />
                  <ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" />
                </span>
              </div>

              <div
                className="px-4 pb-2.5 pt-2 space-y-1.5"
                style={{
                  backgroundColor: 'rgba(0, 0, 0, 0.16)',
                }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium">
                  <span>
                    {bill.remainingForFreeDeliveryInr === 0 ? (
                      dict.freeDeliveryUnlocked
                    ) : (
                      <>
                        <RollingNumber
                          value={bill.remainingForFreeDeliveryInr}
                          prefix="₹"
                          localeFormat
                          className="font-semibold"
                        />{' '}
                        {dict.addMoreForFree}
                      </>
                    )}
                  </span>
                  <RollingNumber
                    value={bill.freeDeliveryProgressPct}
                    suffix="%"
                    className="opacity-90"
                  />
                </div>
                <div
                  className="h-1.5 w-full rounded-full overflow-hidden"
                  style={{ backgroundColor: 'rgba(248, 249, 244, 0.24)' }}
                >
                  <div
                    className="h-full w-full rounded-full kk-free-bar-fill"
                    style={{
                      transform: `scaleX(${progressRatio})`,
                      background:
                        bill.remainingForFreeDeliveryInr === 0
                          ? 'linear-gradient(90deg, #9EE078 0%, #D4F0A0 100%)'
                          : 'linear-gradient(90deg, #B5D26B 0%, #E4F0A8 100%)',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Compact Circular Morph Layer (Animated Cart Icon + Radial Free-Delivery Ring) */}
            <div
              aria-hidden={!isCircleSplit}
              className="absolute inset-0 flex items-center justify-center pointer-events-none"
              style={{
                opacity: isCircleSplit ? 1 : 0,
                transform: isCircleSplit ? 'scale(1)' : 'scale(0.55)',
                transition: 'opacity 240ms ease 80ms, transform 420ms cubic-bezier(0.22, 1.24, 0.36, 1)',
              }}
            >
              <svg
                width="56"
                height="56"
                viewBox="0 0 56 56"
                className="absolute inset-0 -rotate-90 pointer-events-none"
                aria-hidden="true"
              >
                <circle
                  cx="28"
                  cy="28"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(248, 249, 244, 0.22)"
                  strokeWidth="2.75"
                />
                <circle
                  cx="28"
                  cy="28"
                  r={ringRadius}
                  fill="none"
                  stroke={bill.remainingForFreeDeliveryInr === 0 ? '#9EE078' : '#D4F0A0'}
                  strokeWidth="2.75"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  style={{
                    transition: 'stroke-dashoffset 520ms cubic-bezier(0.22, 1, 0.36, 1), stroke 260ms ease',
                  }}
                />
              </svg>
              {isCircleSplit && (
                <ShoppingCart
                  key={`circle-cart-${itemCount}`}
                  size={22}
                  strokeWidth={2.2}
                  className="kk-cart-icon-anim"
                  aria-hidden="true"
                />
              )}
            </div>
          </button>

          {/* Crisp Item-Count Badge on Circle State */}
          <span
            aria-hidden="true"
            dir="ltr"
            className="pointer-events-none absolute -top-1 -end-1 min-w-[20px] h-5 px-1 rounded-full inline-flex items-center justify-center text-[11px] font-extrabold tabular-nums shadow-sm"
            style={{
              backgroundColor: 'var(--kk-primary-contrast)',
              color: 'var(--kk-primary)',
              border: '1.5px solid var(--kk-primary)',
              opacity: isCircleSplit ? 1 : 0,
              transform: isCircleSplit ? 'scale(1)' : 'scale(0.45)',
              transition: 'opacity 220ms ease 60ms, transform 340ms cubic-bezier(0.22, 1.32, 0.36, 1)',
            }}
          >
            {itemCount}
          </span>
        </div>
      )}

      {/* Expanded Notched Cart Sheet */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-end sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={dict.yourBillTitle}
        >
          <div
            className="absolute inset-0 backdrop-blur-xs"
            style={{ backgroundColor: 'var(--kk-backdrop)' }}
            onClick={() => onToggle(false)}
          />

          <div
            data-coach="cart-sheet"
            className="relative z-10 w-full sm:max-w-[430px] max-h-[92vh] flex flex-col overflow-hidden rounded-t-[32px] sm:rounded-[32px] kk-cart-shell kk-picker-morph-in"
            style={{
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            {/* Cream/White Top Header Strip */}
            <div className="flex items-center justify-between gap-2.5 px-5 pt-4 pb-3.5">
              <div className="min-w-0">
                <h2 className="font-display text-[21px] font-extrabold tracking-tight leading-tight truncate" style={{ color: 'var(--kk-ink)' }}>
                  {(() => {
                    const words = dict.yourBillTitle.split(/\s+/);
                    const last = words.pop() || '';
                    return (
                      <>
                        {words.join(' ')}{' '}
                        <span className="kk-poster-word">{last}</span>
                      </>
                    );
                  })()}
                </h2>
                <p className="text-xs mt-1 truncate" style={{ color: 'var(--kk-ink-muted)' }}>
                  <span dir="ltr">
                    C{selectedComplex} · {blockTower}
                    {flatNo ? ` · ${formatFullFlatLabel(flatNo)}` : ''}
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {itemCount > 0 && (
                  <span
                    dir="ltr"
                    className="w-8 h-8 rounded-full inline-flex items-center justify-center text-xs font-extrabold tabular-nums"
                    style={{
                      backgroundColor: 'var(--kk-cart-badge-bg)',
                      color: 'var(--kk-cart-badge-ink)',
                    }}
                  >
                    <RollingNumber value={itemCount} />
                  </span>
                )}
                {lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      onClearCart();
                    }}
                    aria-label="Clear basket"
                    className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      color: 'var(--kk-ink-muted)',
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggle(false)}
                  aria-label={dict.close}
                  className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--kk-canvas)',
                    color: 'var(--kk-ink)',
                  }}
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {lines.length === 0 ? (
              <div className="flex-1 overflow-y-auto px-6 py-12 text-center space-y-3">
                <div className="flex justify-center kk-sticker-pop">
                  <div className="kk-sticker-plate">
                    <img
                      src={resolveAssetUrl(IMAGES.artEmptyOrders)}
                      alt="Cute kitten peeking out of a grocery bag"
                      className="h-32 w-auto object-contain kk-sticker"
                    />
                  </div>
                </div>
                <h3 className="text-base font-semibold" style={{ color: 'var(--kk-ink)' }}>
                  {dict.emptyCartTitle}
                </h3>
                <p className="text-sm max-w-xs mx-auto" style={{ color: 'var(--kk-ink-muted)' }}>
                  {dict.emptyCartBody}
                </p>
              </div>
            ) : (
              /* Deep Olive Notched Inner Cart Sheet */
              <div className="flex-1 flex flex-col min-h-0 kk-cart-deep-sheet">
                <div className="kk-cart-notch-handle shrink-0" aria-hidden="true" />

                <div className="flex-1 overflow-y-auto px-4 pt-6 pb-4 space-y-4 kk-no-scrollbar">
                  {/* Swipeable Line Items (zero instructional text) */}
                  <div>
                    {lines.map(({ entry, product }, idx) => (
                      <SwipeableCartItem
                        key={product.id}
                        entry={entry}
                        product={product}
                        lang={lang}
                        isOpenSide={openSwipeMap[product.id] ?? 'closed'}
                        shouldPeekHint={hintArmed && idx === 0}
                        onOpenSideChange={(side) => {
                          setOpenSwipeMap((prev) => {
                            if (side === 'closed') {
                              const next = { ...prev };
                              delete next[product.id];
                              return next;
                            }
                            return { [product.id]: side };
                          });
                        }}
                        onAdd={onAdd}
                        onDecrement={onDecrement}
                        onRemoveItem={onRemoveItem}
                      />
                    ))}
                  </div>

                  {/* 389 Glowing Blush-Cream Notched Bill Ticket */}
                  <div className="kk-cart-ticket px-5 py-5 space-y-3">
                    <div className="flex justify-between text-xs font-medium">
                      <span style={{ color: 'var(--kk-cart-ticket-muted)' }}>{dict.subtotal}</span>
                      <RollingNumber
                        value={bill.subtotalInr}
                        prefix="₹"
                        localeFormat
                        className="font-semibold"
                        style={{ color: 'var(--kk-cart-ticket-ink)' }}
                      />
                    </div>
                    <div className="flex justify-between text-xs font-medium">
                      <span style={{ color: 'var(--kk-cart-ticket-muted)' }}>{dict.deliveryFee}</span>
                      {bill.deliveryFeeInr === 0 ? (
                        <span className="font-semibold" style={{ color: 'var(--kk-cart-ticket-free, #236628)' }}>
                          {dict.freeLabel}
                        </span>
                      ) : (
                        <RollingNumber
                          value={bill.deliveryFeeInr}
                          prefix="₹"
                          localeFormat
                          className="font-semibold"
                          style={{ color: 'var(--kk-cart-ticket-ink)' }}
                        />
                      )}
                    </div>
                    <div
                      className="pt-3 flex items-end justify-between"
                      style={{ borderTop: '1px dashed var(--kk-cart-ticket-divider, rgba(34, 47, 22, 0.22))' }}
                    >
                      <span className="text-xs font-semibold" style={{ color: 'var(--kk-cart-ticket-muted)' }}>
                        {dict.totalPayable}
                      </span>
                      <RollingNumber
                        value={bill.totalInr}
                        prefix="₹"
                        localeFormat
                        className="font-display text-[26px] font-extrabold tracking-tight"
                        style={{ color: 'var(--kk-cart-ticket-ink)' }}
                      />
                    </div>
                  </div>

                  {bill.remainingForFreeDeliveryInr === 0 && (
                    <div
                      className="flex items-center gap-3 px-3 py-2.5 rounded-2xl kk-free-unlock-glow"
                      style={{
                        background: 'var(--kk-sheet-wash-green)',
                      }}
                    >
                      <div className="kk-sticker-plate shrink-0">
                        <img
                          src={resolveAssetUrl(IMAGES.artHappyCart)}
                          alt="Sparkling grocery bag celebrating free delivery"
                          className="h-11 w-auto object-contain kk-sticker"
                        />
                      </div>
                      <p className="text-xs font-semibold leading-snug" style={{ color: 'var(--kk-sheet-ink)' }}>
                        {dict.freeDeliveryUnlocked}! Set delivery slot &amp; payment next.
                      </p>
                    </div>
                  )}

                  {freeDeliverySuggestions.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-xs font-medium px-1" style={{ color: 'var(--kk-sheet-muted)' }}>
                        Quick add to reach{' '}
                        <span dir="ltr">{formatINR(config.free_delivery_threshold_inr)}</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {freeDeliverySuggestions.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              playClickTick();
                              onAdd(item);
                            }}
                            className="ps-1.5 pe-3 py-1.5 text-xs font-medium flex items-center gap-2 cursor-pointer kk-morph-btn"
                            style={{
                              background: 'var(--kk-sheet-chip-bg)',
                              color: 'var(--kk-sheet-chip-ink)',
                            }}
                          >
                            <span
                              className="w-6 h-6 rounded-lg overflow-hidden shrink-0 inline-flex items-center justify-center"
                              style={{ backgroundColor: 'var(--kk-surface)' }}
                            >
                              {item.thumb_url ? (
                                <img
                                  src={resolveAssetUrl(item.thumb_url)}
                                  alt=""
                                  aria-hidden="true"
                                  className="w-full h-full object-cover scale-[1.2]"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <ShoppingBasket size={12} style={{ color: 'var(--kk-sheet-accent)' }} aria-hidden="true" />
                              )}
                            </span>
                            <span className="max-w-[130px] truncate">{pickText(item.name_i18n, lang)}</span>
                            <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-sheet-accent)' }}>
                              +{formatINR(item.price_inr)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer Checkout CTA Pill + Free-Delivery Progress Bar */}
                <div className="px-4 pt-2 pb-safe space-y-2.5 shrink-0">
                  {!addressCheck.valid && (
                    <div
                      className="p-2.5 rounded-2xl flex items-center gap-2.5 kk-sticker-pop"
                      style={{
                        backgroundColor: 'var(--kk-cart-error-bg)',
                        color: 'var(--kk-cart-error-ink)',
                      }}
                    >
                      <div className="kk-sticker-plate shrink-0">
                        <img
                          src={resolveAssetUrl(IMAGES.artCatUnserviceable)}
                          alt="Apologetic cat sitting beside an empty box"
                          className="h-11 w-auto object-contain kk-sticker"
                        />
                      </div>
                      <p className="text-xs font-semibold leading-snug">{addressCheck.error}</p>
                    </div>
                  )}

                  {errorMsg && (
                    <div
                      className="px-3 py-2.5 rounded-2xl text-xs font-medium leading-relaxed"
                      style={{
                        backgroundColor: 'var(--kk-cart-error-bg)',
                        color: 'var(--kk-cart-error-ink)',
                      }}
                    >
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!addressCheck.valid}
                    onClick={() => {
                      playClickTick();
                      onToggle(false);
                      onContinueToCheckout();
                    }}
                    className="w-full py-3.5 px-6 rounded-full text-sm font-bold flex items-center justify-between cursor-pointer disabled:opacity-50 transition-transform active:scale-[0.98]"
                    style={{
                      background: 'var(--kk-cart-cta-bg)',
                      color: 'var(--kk-cart-cta-ink)',
                      boxShadow: 'var(--kk-shadow-btn)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <span>Continue to Checkout</span>
                      <ArrowRight size={16} className="rtl:rotate-180" />
                    </span>
                    <RollingNumber value={bill.totalInr} prefix="₹" localeFormat className="font-display" />
                  </button>

                  <div
                    className="px-3.5 py-2.5 rounded-2xl mb-1"
                    style={{ background: 'var(--kk-cart-progress-box)' }}
                  >
                    <div className="flex items-center justify-between text-[11px] font-medium mb-1.5" style={{ color: 'var(--kk-sheet-ink)' }}>
                      <span>
                        {bill.remainingForFreeDeliveryInr === 0 ? (
                          dict.freeDeliveryUnlocked
                        ) : (
                          <>
                            <RollingNumber
                              value={bill.remainingForFreeDeliveryInr}
                              prefix="₹"
                              localeFormat
                              className="font-semibold"
                            />{' '}
                            {dict.addMoreForFree}
                          </>
                        )}
                      </span>
                      <RollingNumber
                        value={bill.freeDeliveryProgressPct}
                        suffix="%"
                        className="opacity-85"
                      />
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--kk-cart-progress-track)' }}
                    >
                      <div
                        className="h-full w-full rounded-full kk-free-bar-fill"
                        style={{
                          transform: `scaleX(${Math.max(0, Math.min(1, bill.freeDeliveryProgressPct / 100))})`,
                          background: 'var(--kk-cart-progress-fill)',
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
