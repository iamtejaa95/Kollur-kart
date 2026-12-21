import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  Minus,
  Plus,
  QrCode,
  ShoppingBasket,
  Trash2,
  X,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import {
  calculateBill,
  formatFullFlatLabel,
  getBookedNoteOptions,
  validateKolluruAddress,
} from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import type {
  CartEntry,
  ComplexId,
  DoorPayMode,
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
  isSubmitting: boolean;
  errorMsg: string | null;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onClearCart: () => void;
  onPlaceOrder: (doorPayMode: DoorPayMode, bookedNoteInr: number | null) => void;
}

/**
 * Bottom-right rounded-rectangle Checkout dock morphing into the full itemized Cart & Bill sheet.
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
  isSubmitting,
  errorMsg,
  onAdd,
  onDecrement,
  onClearCart,
  onPlaceOrder,
}: CartDockAndSheetProps) {
  const [payMode, setPayMode] = useState<DoorPayMode>('cash');
  const [selectedNote, setSelectedNote] = useState<number | null>(null);
  const addressCheck = validateKolluruAddress(selectedComplex, blockTower, flatNo, isInsideKolluru2Bhk);

  const lines = cart
    .map((entry) => {
      const product = products.find((p) => p.id === entry.product_id);
      if (!product) return null;
      return { entry, product };
    })
    .filter((item): item is { entry: CartEntry; product: ShopProduct } => item !== null);

  const activeShop = lines.length > 0 ? shops.find((s) => s.id === lines[0].product.shop_id) : undefined;
  const subtotal = lines.reduce((sum, l) => sum + l.product.price_inr * l.entry.qty, 0);
  const itemCount = lines.reduce((sum, l) => sum + l.entry.qty, 0);
  const shopComplex = activeShop?.complex_id ?? selectedComplex;
  const bill = calculateBill(subtotal, itemCount, selectedComplex, shopComplex, config);
  const noteOptions = getBookedNoteOptions(bill.totalInr);

  useEffect(() => {
    if (noteOptions.length > 0 && (selectedNote === null || !noteOptions.includes(selectedNote))) {
      setSelectedNote(noteOptions[0]);
    }
  }, [bill.totalInr, noteOptions, selectedNote]);


  const freeDeliverySuggestions =
    activeShop && bill.remainingForFreeDeliveryInr > 0
      ? products
          .filter(
            (p) =>
              p.shop_id === activeShop.id &&
              p.in_stock &&
              !p.is_restricted_blocked &&
              !cart.some((c) => c.product_id === p.id)
          )
          .slice(0, 3)
      : [];

  return (
    <>
      {/* Floating Cart Card + Bottom Free-Delivery Bar (visible ONLY after adding items) */}
      {!open && itemCount > 0 && (
        <div
          className="fixed bottom-[88px] inset-x-4 md:inset-x-auto md:bottom-24 md:end-5 z-40 kk-card-morph-in"
          data-coach="dock"
        >
          <button
            type="button"
            onClick={() => {
              playClickTick();
              onToggle(true);
            }}
            aria-label={`${dict.cartLabel}: ${itemCount} ${dict.itemsWord}, ${formatINR(bill.totalInr)}`}
            className="w-full md:min-w-[280px] overflow-hidden text-start cursor-pointer kk-morph-card"
            style={{
              backgroundColor: 'var(--kk-primary)',
              color: 'var(--kk-primary-contrast)',
              boxShadow: 'var(--kk-shadow-dock)',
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
                          src={product.thumb_url}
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
                <span dir="ltr" className="tabular-nums">
                  {itemCount} {itemCount === 1 && dict.itemsWord === 'items' ? 'item' : dict.itemsWord}
                </span>
              </span>
              <span className="inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap shrink-0">
                <span dir="ltr" className="tabular-nums">
                  {formatINR(bill.totalInr)}
                </span>
                <ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" />
              </span>
            </div>

            {/* Free-delivery progress bar attached to bottom of Cart card */}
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
                      <span dir="ltr" className="font-semibold tabular-nums">
                        {formatINR(bill.remainingForFreeDeliveryInr)}
                      </span>{' '}
                      {dict.addMoreForFree}
                    </>
                  )}
                </span>
                <span dir="ltr" className="tabular-nums opacity-90">
                  {bill.freeDeliveryProgressPct}%
                </span>
              </div>
              <div
                className="h-1.5 w-full rounded-full overflow-hidden"
                style={{ backgroundColor: 'rgba(245, 234, 222, 0.28)' }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${bill.freeDeliveryProgressPct}%`,
                    backgroundColor:
                      bill.remainingForFreeDeliveryInr === 0 ? '#72D8A6' : 'var(--kk-accent)',
                  }}
                />
              </div>
            </div>
          </button>
        </div>
      )}

      {/* Expanded Cart & Bill Sheet */}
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
            className="relative z-10 w-full sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl kk-sheet-in"
            style={{
              backgroundColor: 'var(--kk-surface)',
              border: '1px solid var(--kk-border)',
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between gap-4 px-5 py-4"
              style={{ borderBottom: '1px solid var(--kk-border)' }}
            >
              <div>
                <h2 className="text-lg font-semibold" style={{ color: 'var(--kk-ink)' }}>
                  {dict.yourBillTitle}
                </h2>
                {activeShop && (
                  <p className="text-xs mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                    {pickText(activeShop.name_i18n, lang)}
                    <span aria-hidden="true"> · </span>
                    <span dir="ltr">
                      C{selectedComplex} · {blockTower}
                      {flatNo ? ` · ${formatFullFlatLabel(flatNo)}` : ''}
                    </span>
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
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
                      backgroundColor: 'var(--kk-surface-muted)',
                      color: 'var(--kk-ink-muted)',
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggle(false)}
                  aria-label={dict.close}
                  className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--kk-surface-muted)',
                    color: 'var(--kk-ink)',
                  }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {lines.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <div className="flex justify-center kk-sticker-pop">
                    <div className="kk-sticker-plate">
                      <img
                        src={IMAGES.artEmptyOrders}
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
                <>
                  {/* Line items */}
                  <div className="divide-y" style={{ borderColor: 'var(--kk-border)' }}>
                    {lines.map(({ entry, product }) => {
                      const title = pickText(product.name_i18n, lang);
                      return (
                        <div
                          key={product.id}
                          className="py-3 flex items-center justify-between gap-2"
                          style={{ borderColor: 'var(--kk-border)' }}
                        >
                          <div className="min-w-0 flex-1 flex items-center gap-2.5">
                            <div
                              className="w-11 h-11 rounded-xl overflow-hidden shrink-0 flex items-center justify-center"
                              style={{
                                backgroundColor: 'var(--kk-surface-muted)',
                                border: '1px solid var(--kk-border)',
                              }}
                            >
                              {product.thumb_url ? (
                                <img
                                  src={product.thumb_url}
                                  alt={title}
                                  className="w-full h-full object-cover scale-[1.24] transition-transform duration-300"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <ShoppingBasket size={18} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium leading-snug line-clamp-2" style={{ color: 'var(--kk-ink)' }}>
                                {title}
                              </p>
                              <p className="text-xs tabular-nums mt-0.5" style={{ color: 'var(--kk-ink-subtle)' }}>
                                <span dir="ltr">{formatINR(product.price_inr)}</span>
                                <span aria-hidden="true"> · </span>
                                <span>{product.unit_label}</span>
                              </p>
                            </div>
                          </div>

                          <div
                            className="flex items-center rounded-full shrink-0"
                            style={{
                              backgroundColor: 'var(--kk-surface-muted)',
                              border: '1px solid var(--kk-border)',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                playClickTick();
                                onDecrement(product);
                              }}
                              aria-label={`Remove one ${title}`}
                              className="w-7 h-7 flex items-center justify-center cursor-pointer"
                              style={{ color: 'var(--kk-ink)' }}
                            >
                              <Minus size={13} />
                            </button>
                            <span
                              dir="ltr"
                              className="w-5 text-center text-xs font-semibold tabular-nums"
                              style={{ color: 'var(--kk-ink)' }}
                            >
                              {entry.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                playClickTick();
                                onAdd(product);
                              }}
                              aria-label={`Add one ${title}`}
                              className="w-7 h-7 flex items-center justify-center cursor-pointer"
                              style={{ color: 'var(--kk-primary)' }}
                            >
                              <Plus size={13} />
                            </button>
                          </div>

                          <span
                            dir="ltr"
                            className="min-w-[40px] text-end text-sm font-semibold tabular-nums shrink-0"
                            style={{ color: 'var(--kk-ink)' }}
                          >
                            {formatINR(product.price_inr * entry.qty)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Transparent Bill Breakdown */}
                  <div
                    className="p-4 rounded-2xl space-y-2.5 text-sm"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--kk-ink-muted)' }}>{dict.subtotal}</span>
                      <span dir="ltr" className="font-medium tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {formatINR(bill.subtotalInr)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--kk-ink-muted)' }}>{dict.deliveryFee}</span>
                      <span
                        dir="ltr"
                        className="font-medium tabular-nums"
                        style={{
                          color: bill.deliveryFeeInr === 0 ? 'var(--kk-status-green)' : 'var(--kk-ink)',
                        }}
                      >
                        {bill.deliveryFeeInr === 0 ? dict.freeLabel : formatINR(bill.deliveryFeeInr)}
                      </span>
                    </div>
                    <div
                      className="pt-2.5 flex justify-between text-base font-semibold"
                      style={{ borderTop: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                    >
                      <span>{dict.totalPayable}</span>
                      <span dir="ltr" className="tabular-nums">
                        {formatINR(bill.totalInr)}
                      </span>
                    </div>
                  </div>

                  {bill.remainingForFreeDeliveryInr === 0 && (
                    <div
                      className="flex items-center gap-3 p-2.5 rounded-2xl kk-sticker-pop"
                      style={{
                        backgroundColor: 'var(--kk-status-green-soft)',
                        border: '1px solid var(--kk-status-green)',
                      }}
                    >
                      <div className="kk-sticker-plate shrink-0">
                        <img
                          src={IMAGES.artHappyCart}
                          alt="Sparkling grocery bag celebrating free delivery"
                          className="h-12 w-auto object-contain kk-sticker"
                        />
                      </div>
                      <p className="text-xs font-semibold leading-snug" style={{ color: 'var(--kk-status-green)' }}>
                        {dict.freeDeliveryUnlocked}! Your rider fee is ₹0.
                      </p>
                    </div>
                  )}

                  {/* Door Payment Selector */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
                      {dict.doorPayTitle}
                    </h3>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setPayMode('cash');
                        }}
                        className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl text-sm font-medium cursor-pointer morph-fast"
                        style={{
                          backgroundColor:
                            payMode === 'cash' ? 'var(--kk-primary-soft)' : 'var(--kk-surface)',
                          color: payMode === 'cash' ? 'var(--kk-primary)' : 'var(--kk-ink)',
                          border: `1px solid ${payMode === 'cash' ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                        }}
                      >
                        <Banknote size={16} aria-hidden="true" />
                        <span>{dict.payCash}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setPayMode('rider_qr');
                        }}
                        className="flex items-center justify-center gap-2 py-3 px-3 rounded-xl text-sm font-medium cursor-pointer morph-fast"
                        style={{
                          backgroundColor:
                            payMode === 'rider_qr' ? 'var(--kk-primary-soft)' : 'var(--kk-surface)',
                          color: payMode === 'rider_qr' ? 'var(--kk-primary)' : 'var(--kk-ink)',
                          border: `1px solid ${payMode === 'rider_qr' ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                        }}
                      >
                        <QrCode size={16} aria-hidden="true" />
                        <span>{dict.payRiderQr}</span>
                      </button>
                    </div>

                    {payMode === 'cash' ? (
                      <div className="space-y-2">
                        <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                          {dict.cashNotePrompt}
                        </p>
                        {/* Booked denomination chips — displays exact numeric rupee total, NEVER the word "Exact" */}
                        <div className="flex flex-wrap gap-2">
                          {noteOptions.map((amount) => {
                            const selected = selectedNote === amount;
                            return (
                              <button
                                key={amount}
                                type="button"
                                onClick={() => {
                                  playClickTick();
                                  setSelectedNote(amount);
                                }}
                                aria-label={`Pay with ${formatINR(amount)}`}
                                className="px-4 py-2 rounded-xl text-sm font-semibold tabular-nums cursor-pointer morph-fast"
                                style={{
                                  backgroundColor: selected
                                    ? 'var(--kk-primary)'
                                    : 'var(--kk-surface-muted)',
                                  color: selected
                                    ? 'var(--kk-primary-contrast)'
                                    : 'var(--kk-ink)',
                                  border: `1px solid ${selected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                                }}
                              >
                                <span dir="ltr">{formatINR(amount)}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                        {dict.qrPrompt}
                      </p>
                    )}
                  </div>

                  {freeDeliverySuggestions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink-muted)' }}>
                        Quick add from {activeShop ? pickText(activeShop.name_i18n, lang) : 'this shop'} to reach{' '}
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
                              backgroundColor: 'var(--kk-canvas)',
                              border: '1px solid var(--kk-border)',
                              color: 'var(--kk-ink)',
                            }}
                          >
                            <span
                              className="w-6 h-6 rounded-lg overflow-hidden shrink-0 inline-flex items-center justify-center"
                              style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                            >
                              {item.thumb_url ? (
                                <img
                                  src={item.thumb_url}
                                  alt=""
                                  aria-hidden="true"
                                  className="w-full h-full object-cover scale-[1.2]"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <ShoppingBasket size={12} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                              )}
                            </span>
                            <span className="max-w-[130px] truncate">{pickText(item.name_i18n, lang)}</span>
                            <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                              +{formatINR(item.price_inr)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer Checkout CTA + Bottom Free-Delivery Bar */}
            {lines.length > 0 && (
              <div
                className="p-4 pb-safe space-y-2.5"
                style={{ borderTop: '1px solid var(--kk-border)', backgroundColor: 'var(--kk-surface)' }}
              >
                {!addressCheck.valid && (
                  <div
                    className="p-2.5 rounded-xl flex items-center gap-2.5 kk-sticker-pop"
                    style={{
                      backgroundColor: 'var(--kk-status-red-soft)',
                      border: '1px solid var(--kk-status-red)',
                    }}
                  >
                    <div className="kk-sticker-plate shrink-0">
                      <img
                        src={IMAGES.artCatUnserviceable}
                        alt="Apologetic cat sitting beside an empty box"
                        className="h-12 w-auto object-contain kk-sticker"
                      />
                    </div>
                    <p className="text-xs font-semibold leading-snug" style={{ color: 'var(--kk-status-red)' }}>
                      {addressCheck.error}
                    </p>
                  </div>
                )}

                {errorMsg && (
                  <div
                    className="px-3 py-2.5 rounded-xl text-xs font-medium leading-relaxed"
                    style={{
                      backgroundColor: 'var(--kk-status-red-soft)',
                      color: 'var(--kk-status-red)',
                    }}
                  >
                    {errorMsg}
                  </div>
                )}

                <button
                  type="button"
                  disabled={isSubmitting || !addressCheck.valid}
                  onClick={() => {
                    playClickTick();
                    onPlaceOrder(payMode, payMode === 'cash' ? selectedNote ?? bill.totalInr : null);
                  }}
                  className="w-full py-3.5 px-5 kk-morph-btn text-sm font-semibold flex items-center justify-between cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--kk-primary)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  <span>{isSubmitting ? dict.placingOrder : dict.placeOrder}</span>
                  <span dir="ltr" className="tabular-nums">
                    {formatINR(bill.totalInr)}
                  </span>
                </button>

                {/* ₹299 Free-Delivery Bar on Cart card bottom */}
                <div
                  className="px-3 py-2.5 rounded-xl"
                  style={{
                    backgroundColor:
                      bill.remainingForFreeDeliveryInr === 0
                        ? 'var(--kk-status-green-soft)'
                        : 'var(--kk-surface-muted)',
                  }}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold mb-1.5">
                    <span
                      style={{
                        color:
                          bill.remainingForFreeDeliveryInr === 0
                            ? 'var(--kk-status-green)'
                            : 'var(--kk-ink)',
                      }}
                    >
                      {bill.remainingForFreeDeliveryInr === 0 ? (
                        dict.freeDeliveryUnlocked
                      ) : (
                        <>
                          <span dir="ltr" className="tabular-nums">
                            {formatINR(bill.remainingForFreeDeliveryInr)}
                          </span>{' '}
                          {dict.addMoreForFree}
                        </>
                      )}
                    </span>
                    <span dir="ltr" className="tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                      {bill.freeDeliveryProgressPct}%
                    </span>
                  </div>
                  <div
                    className="h-1.5 w-full rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--kk-border)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${bill.freeDeliveryProgressPct}%`,
                        backgroundColor:
                          bill.remainingForFreeDeliveryInr === 0
                            ? 'var(--kk-status-green)'
                            : 'var(--kk-primary)',
                      }}
                    />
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
