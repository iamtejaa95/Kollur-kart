import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  CalendarClock,
  Check,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Smartphone,
  Tag,
  X,
} from 'lucide-react';
import { CelebrationBurst } from './CelebrationBurst';
import {
  DELIVERY_INSTRUCTION_CHIPS,
  DELIVERY_SLOT_OPTIONS,
  calculateEnhancedBill,
  formatFullFlatLabel,
  getBookedNoteOptions,
  validateKolluruAddress,
} from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick, playSuccessChime } from '../lib/audio';
import {
  UPI_APPS,
  isUpiDoorMode,
  resolveShopUpiId,
  resolveShopUpiName,
} from '../lib/upi';
import type {
  CartEntry,
  ComplexId,
  DeliverySlot,
  DoorPayMode,
  Language,
  PlatformConfig,
  Shop,
  ShopProduct,
  UpiAppId,
} from '../types/schema';

export interface PlaceOrderPayload {
  doorPayMode: DoorPayMode;
  upiApp?: UpiAppId;
  bookedNoteInr: number | null;
  couponCode: string;
  deliverySlot: DeliverySlot;
  deliveryInstructions: string[];
  deliveryNote: string;
}

interface CheckoutPageProps {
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
  onBack: () => void;
  onEditAddress: () => void;
  onPlaceOrder: (payload: PlaceOrderPayload) => void;
}

export function CheckoutPage({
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
  onBack,
  onEditAddress,
  onPlaceOrder,
}: CheckoutPageProps) {
  const [payMode, setPayMode] = useState<DoorPayMode>('cash');
  const [selectedUpiApp, setSelectedUpiApp] = useState<UpiAppId>('gpay');
  const [selectedNote, setSelectedNote] = useState<number | null>(null);
  const [deliverySlot, setDeliverySlot] = useState<DeliverySlot>('now');
  const [instructions, setInstructions] = useState<string[]>([]);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [burstKey, setBurstKey] = useState(0);
  const didCelebrateFreeRef = useRef(false);

  const lines = useMemo(
    () =>
      cart
        .map((entry) => {
          const product = products.find((p) => p.id === entry.product_id);
          return product ? { entry, product } : null;
        })
        .filter((x): x is { entry: CartEntry; product: ShopProduct } => x !== null),
    [cart, products]
  );

  const activeShop = lines.length > 0 ? shops.find((s) => s.id === lines[0].product.shop_id) : undefined;
  const subtotal = lines.reduce((sum, l) => sum + l.product.price_inr * l.entry.qty, 0);
  const itemCount = lines.reduce((sum, l) => sum + l.entry.qty, 0);
  const shopComplex = activeShop?.complex_id ?? selectedComplex;

  const bill = useMemo(
    () => calculateEnhancedBill(subtotal, itemCount, selectedComplex, shopComplex, config, appliedCouponCode),
    [subtotal, itemCount, selectedComplex, shopComplex, config, appliedCouponCode]
  );

  const noteOptions = useMemo(() => getBookedNoteOptions(bill.totalInr), [bill.totalInr]);
  const addressCheck = validateKolluruAddress(selectedComplex, blockTower, flatNo, isInsideKolluru2Bhk);
  const maxCod = config.max_cod_order_inr ?? 2000;
  const codOverLimit = maxCod > 0 && bill.totalInr > maxCod;
  const activeCoupons = (config.coupons || []).filter((c) => c.is_active);

  useEffect(() => {
    if (codOverLimit && payMode === 'cash') {
      setPayMode('upi');
    }
  }, [codOverLimit, payMode]);

  const shopUpiId = resolveShopUpiId(activeShop);
  const shopUpiName = resolveShopUpiName(activeShop);
  const activeUpiMeta = UPI_APPS.find((a) => a.id === selectedUpiApp) || UPI_APPS[0];
  const isUpiSelected = isUpiDoorMode(payMode);

  useEffect(() => {
    if (noteOptions.length > 0 && (selectedNote === null || !noteOptions.includes(selectedNote))) {
      setSelectedNote(noteOptions[0]);
    }
  }, [noteOptions, selectedNote]);

  // Trigger celebratory burst ONCE on checkout page when free delivery is unlocked
  useEffect(() => {
    if (lines.length > 0 && bill.remainingForFreeDeliveryInr === 0 && !didCelebrateFreeRef.current) {
      didCelebrateFreeRef.current = true;
      setBurstKey((k) => k + 1);
      playSuccessChime();
    }
  }, [lines.length, bill.remainingForFreeDeliveryInr]);

  const toggleInstruction = (label: string) => {
    playClickTick();
    setInstructions((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const applyCoupon = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    playClickTick();
    setCouponInput(clean);
    setAppliedCouponCode(clean);
    const preview = calculateEnhancedBill(subtotal, itemCount, selectedComplex, shopComplex, config, clean);
    if (preview.appliedCoupon) {
      setBurstKey((k) => k + 1);
      playSuccessChime();
    }
  };

  const clearCoupon = () => {
    playClickTick();
    setCouponInput('');
    setAppliedCouponCode('');
  };

  if (lines.length === 0) {
    return (
      <section className="max-w-2xl mx-auto py-12 px-4 text-center space-y-4 kk-page-enter">
        <h1 className="text-xl font-bold" style={{ color: 'var(--kk-ink)' }}>
          {dict.emptyCartTitle}
        </h1>
        <p className="text-sm" style={{ color: 'var(--kk-ink-muted)' }}>
          {dict.emptyCartBody}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-6 py-2.5 text-sm font-semibold kk-morph-btn cursor-pointer"
          style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
        >
          Back to store
        </button>
      </section>
    );
  }

  return (
    <>
    <section
      className="relative max-w-2xl mx-auto pb-28 space-y-4 kk-page-enter"
      aria-label="Checkout"
    >
      <CelebrationBurst activeKey={burstKey} />

      {/* Top Navigation */}
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={() => {
            playClickTick();
            onBack();
          }}
          aria-label="Back to shopping"
          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
          style={{
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            color: 'var(--kk-ink)',
          }}
        >
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-xl font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
            Checkout
          </h1>
          <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
            {activeShop ? pickText(activeShop.name_i18n, lang) : 'Shop'} · {itemCount}{' '}
            {itemCount === 1 ? 'item' : 'items'}
          </p>
        </div>
      </div>

      {/* Free delivery celebration banner inside Checkout only */}
      {bill.remainingForFreeDeliveryInr === 0 && (
        <div
          className="p-3.5 rounded-2xl flex items-center gap-3"
          style={{
            backgroundColor: 'var(--kk-status-green-soft)',
            border: '1px solid var(--kk-status-green)',
          }}
        >
          <span
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--kk-status-green)', color: '#fff' }}
          >
            <Check size={16} />
          </span>
          <div className="text-xs">
            <p className="font-bold" style={{ color: 'var(--kk-status-green)' }}>
              {dict.freeDeliveryUnlocked}!
            </p>
            <p style={{ color: 'var(--kk-ink-muted)' }}>
              You saved your delivery fee on this order.
            </p>
          </div>
        </div>
      )}

      {/* Delivery Address */}
      <div
        className="p-4 rounded-2xl flex items-start justify-between gap-3"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="flex items-start gap-3 min-w-0">
          <MapPin size={18} className="mt-0.5 shrink-0" style={{ color: 'var(--kk-primary)' }} />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--kk-ink-subtle)' }}>
              Delivering to
            </p>
            <p className="text-sm font-semibold mt-0.5" style={{ color: 'var(--kk-ink)' }}>
              Complex {selectedComplex} · {blockTower}
              {flatNo ? ` · ${formatFullFlatLabel(flatNo)}` : ''}
            </p>
            {!addressCheck.valid && (
              <p className="text-xs font-medium mt-1" style={{ color: 'var(--kk-status-red)' }}>
                {addressCheck.error}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            playClickTick();
            onEditAddress();
          }}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg shrink-0 cursor-pointer"
          style={{
            backgroundColor: 'var(--kk-primary-soft)',
            color: 'var(--kk-primary)',
          }}
        >
          Change
        </button>
      </div>

      {/* Delivery Slot Selector */}
      <div
        className="p-4 rounded-2xl space-y-3"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="flex items-center gap-2">
          <CalendarClock size={16} style={{ color: 'var(--kk-primary)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
            When should we deliver?
          </h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {DELIVERY_SLOT_OPTIONS.map((slot, idx) => {
            const active = deliverySlot === slot.id;
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => {
                  playClickTick();
                  setDeliverySlot(slot.id);
                }}
                className={`p-2.5 rounded-xl text-start cursor-pointer transition-colors ${idx === 0 ? 'col-span-2 sm:col-span-1' : ''}`}
                style={{
                  backgroundColor: active ? 'var(--kk-primary-soft)' : 'var(--kk-canvas)',
                  border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                <div
                  className="text-xs font-semibold"
                  style={{ color: active ? 'var(--kk-primary)' : 'var(--kk-ink)' }}
                >
                  {slot.label}
                </div>
                <div className="text-[10px] mt-0.5" style={{ color: 'var(--kk-ink-subtle)' }}>
                  {slot.hint}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Delivery Instructions */}
      <div
        className="p-4 rounded-2xl space-y-3"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="flex items-center gap-2">
          <MessageSquare size={16} style={{ color: 'var(--kk-primary)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
            Delivery instructions
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {DELIVERY_INSTRUCTION_CHIPS.map((chip) => {
            const selected = instructions.includes(chip);
            return (
              <button
                key={chip}
                type="button"
                onClick={() => toggleInstruction(chip)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: selected ? 'var(--kk-primary)' : 'var(--kk-canvas)',
                  color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                  border: `1px solid ${selected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                {chip}
              </button>
            );
          })}
        </div>
        <input
          type="text"
          value={deliveryNote}
          onChange={(e) => setDeliveryNote(e.target.value)}
          maxLength={160}
          placeholder="Optional note for rider (e.g. near lift, call security)"
          className="w-full px-3 py-2.5 rounded-xl text-xs"
          style={{
            backgroundColor: 'var(--kk-canvas)',
            border: '1px solid var(--kk-border)',
            color: 'var(--kk-ink)',
          }}
        />
      </div>

      {/* Coupons / Promo Codes */}
      <div
        className="p-4 rounded-2xl space-y-3"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="flex items-center gap-2">
          <Tag size={16} style={{ color: 'var(--kk-primary)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
            Promo code
          </h2>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={couponInput}
            onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
            placeholder="Enter coupon code"
            className="flex-1 px-3 py-2.5 rounded-xl text-xs font-semibold uppercase tracking-wide"
            style={{
              backgroundColor: 'var(--kk-canvas)',
              border: '1px solid var(--kk-border)',
              color: 'var(--kk-ink)',
            }}
          />
          {appliedCouponCode ? (
            <button
              type="button"
              onClick={clearCoupon}
              className="px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: 'var(--kk-surface-muted)',
                color: 'var(--kk-ink)',
              }}
            >
              <X size={14} /> Remove
            </button>
          ) : (
            <button
              type="button"
              onClick={() => applyCoupon(couponInput)}
              disabled={!couponInput.trim()}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              Apply
            </button>
          )}
        </div>

        {bill.appliedCoupon && (
          <p className="text-xs font-semibold" style={{ color: 'var(--kk-status-green)' }}>
            {bill.appliedCoupon.code} applied · You save {formatINR(bill.discountInr)}!
          </p>
        )}
        {bill.couponError && (
          <p className="text-xs font-medium" style={{ color: 'var(--kk-status-red)' }}>
            {bill.couponError}
          </p>
        )}

        {activeCoupons.length > 0 && !bill.appliedCoupon && (
          <div className="flex flex-wrap gap-2 pt-1">
            {activeCoupons.map((cpn) => (
              <button
                key={cpn.id}
                type="button"
                onClick={() => applyCoupon(cpn.code)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--kk-accent-soft)',
                  color: 'var(--kk-accent-ink)',
                  border: '1px dashed var(--kk-accent)',
                }}
              >
                {cpn.code} · {cpn.discount_type === 'percent' ? `${cpn.value}% off` : `₹${cpn.value} off`}{' '}
                (min ₹{cpn.min_order_inr})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Payment Mode Selector */}
      <div
        className="p-4 rounded-2xl space-y-3"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <h2 className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
          {dict.doorPayTitle}
        </h2>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={codOverLimit}
            onClick={() => {
              playClickTick();
              setPayMode('cash');
            }}
            className="min-h-[46px] flex items-center justify-center gap-2 py-3 px-3 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-45"
            style={{
              backgroundColor: !isUpiSelected ? 'var(--kk-primary-soft)' : 'var(--kk-canvas)',
              color: !isUpiSelected ? 'var(--kk-primary)' : 'var(--kk-ink)',
              border: `1px solid ${!isUpiSelected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
            }}
          >
            <Banknote size={16} />
            <span>{dict.payCash}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playClickTick();
              setPayMode('upi');
            }}
            className="min-h-[46px] flex items-center justify-center gap-2 py-3 px-3 rounded-xl text-sm font-semibold cursor-pointer"
            style={{
              backgroundColor: isUpiSelected ? 'var(--kk-primary-soft)' : 'var(--kk-canvas)',
              color: isUpiSelected ? 'var(--kk-primary)' : 'var(--kk-ink)',
              border: `1px solid ${isUpiSelected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
            }}
          >
            <Smartphone size={16} />
            <span>{dict.payRiderQr}</span>
          </button>
        </div>

        {codOverLimit && (
          <p className="text-xs font-medium" style={{ color: 'var(--kk-accent)' }}>
            Cash on Delivery is capped at {formatINR(maxCod)}. Pay via UPI (Online) is selected automatically.
          </p>
        )}

        {!isUpiSelected && !codOverLimit ? (
          <div className="space-y-2">
            <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
              {dict.cashNotePrompt}
            </p>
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
                    className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold tabular-nums cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--kk-primary)' : 'var(--kk-canvas)',
                      color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                      border: `1px solid ${selected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                    }}
                  >
                    {formatINR(amount)}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div
            className="p-3.5 rounded-xl space-y-3"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                  Pay directly to {shopUpiName}
                </p>
                <p dir="ltr" className="font-mono text-[11px]" style={{ color: 'var(--kk-teal)' }}>
                  UPI ID: {shopUpiId}
                </p>
              </div>
              <span dir="ltr" className="text-xs font-bold tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                {formatINR(bill.totalInr)}
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold" style={{ color: 'var(--kk-ink-muted)' }}>
                Select UPI app to launch after placing order:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {UPI_APPS.map((app) => {
                  const chosen = selectedUpiApp === app.id;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => {
                        playClickTick();
                        setSelectedUpiApp(app.id);
                      }}
                      className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-all"
                      style={{
                        backgroundColor: chosen ? 'var(--kk-surface)' : 'var(--kk-surface-muted)',
                        color: 'var(--kk-ink)',
                        border: `1.5px solid ${chosen ? app.accentColor : 'var(--kk-border)'}`,
                      }}
                    >
                      <span className="truncate">{app.label}</span>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: chosen ? app.accentColor : 'var(--kk-border)',
                        }}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="text-[11px] leading-snug" style={{ color: 'var(--kk-ink-muted)' }}>
              {dict.qrPrompt}
            </p>
          </div>
        )}
      </div>

      {/* Itemized Bill Summary */}
      <div
        className="p-4 rounded-2xl space-y-2.5 text-sm"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <h2 className="text-sm font-semibold mb-1" style={{ color: 'var(--kk-ink)' }}>
          Bill summary
        </h2>
        {lines.map(({ entry, product }) => (
          <div key={product.id} className="flex justify-between text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
            <span className="truncate pe-2">
              {entry.qty}× {pickText(product.name_i18n, lang)} ({product.unit_label})
            </span>
            <span dir="ltr" className="tabular-nums shrink-0">
              {formatINR(product.price_inr * entry.qty)}
            </span>
          </div>
        ))}

        <div className="pt-2 space-y-2" style={{ borderTop: '1px solid var(--kk-border)' }}>
          <div className="flex justify-between text-xs">
            <span style={{ color: 'var(--kk-ink-muted)' }}>{dict.subtotal}</span>
            <span dir="ltr" className="font-medium tabular-nums" style={{ color: 'var(--kk-ink)' }}>
              {formatINR(bill.subtotalInr)}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span style={{ color: 'var(--kk-ink-muted)' }}>{dict.deliveryFee}</span>
            <span
              dir="ltr"
              className="font-medium tabular-nums"
              style={{ color: bill.deliveryFeeInr === 0 ? 'var(--kk-status-green)' : 'var(--kk-ink)' }}
            >
              {bill.deliveryFeeInr === 0 ? dict.freeLabel : formatINR(bill.deliveryFeeInr)}
            </span>
          </div>
          {bill.surgeFeeInr > 0 && (
            <div className="flex justify-between text-xs">
              <span style={{ color: 'var(--kk-status-amber)' }}>
                {config.rain_surge_note || 'Rain / busy hour fee'}
              </span>
              <span dir="ltr" className="font-medium tabular-nums" style={{ color: 'var(--kk-status-amber)' }}>
                +{formatINR(bill.surgeFeeInr)}
              </span>
            </div>
          )}
          {bill.discountInr > 0 && (
            <div className="flex justify-between text-xs">
              <span style={{ color: 'var(--kk-status-green)' }}>
                Coupon ({bill.appliedCoupon?.code})
              </span>
              <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-status-green)' }}>
                -{formatINR(bill.discountInr)}
              </span>
            </div>
          )}
          <div
            className="pt-2.5 flex justify-between text-base font-bold"
            style={{ borderTop: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
          >
            <span>{dict.totalPayable}</span>
            <span dir="ltr" className="tabular-nums">
              {formatINR(bill.totalInr)}
            </span>
          </div>
        </div>
      </div>

      {/* Handover PIN assurance note */}
      <div
        className="px-3.5 py-2.5 rounded-xl flex items-center gap-2.5 text-xs"
        style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink-muted)' }}
      >
        <ShieldCheck size={16} className="shrink-0" style={{ color: 'var(--kk-primary)' }} />
        <span>
          A unique <strong>4-digit Handover PIN</strong> and saved receipt will appear in your Orders tab right after placing this order.
        </span>
      </div>

      {errorMsg && (
        <div
          className="px-3.5 py-2.5 rounded-xl text-xs font-medium"
          style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
        >
          {errorMsg}
        </div>
      )}
    </section>

      {/* Fixed Bottom Place Order Bar anchored to viewport */}
      <div
        className="fixed bottom-0 inset-x-0 z-40 px-4 py-3 pb-safe"
        style={{
          backgroundColor: 'var(--kk-surface)',
          borderTop: '1px solid var(--kk-border)',
          boxShadow: '0 -6px 24px rgba(0,0,0,0.08)',
        }}
      >
        <div className="max-w-2xl mx-auto">
          <button
            type="button"
            disabled={isSubmitting || !addressCheck.valid}
            onClick={() => {
              playClickTick();
              onPlaceOrder({
                doorPayMode: isUpiSelected ? 'upi' : 'cash',
                ...(isUpiSelected ? { upiApp: selectedUpiApp } : {}),
                bookedNoteInr: !isUpiSelected ? selectedNote ?? bill.totalInr : null,
                couponCode: bill.appliedCoupon?.code ?? '',
                deliverySlot,
                deliveryInstructions: instructions,
                deliveryNote: deliveryNote.trim(),
              });
            }}
            className="w-full min-h-[48px] py-3.5 px-5 kk-morph-btn text-sm font-bold flex items-center justify-between cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--kk-primary)',
              color: 'var(--kk-primary-contrast)',
            }}
          >
            <span>
              {isSubmitting
                ? dict.placingOrder
                : isUpiSelected
                  ? `Place Order & Pay via ${activeUpiMeta.shortLabel}`
                  : dict.placeOrder}
            </span>
            <span dir="ltr" className="tabular-nums">
              {formatINR(bill.totalInr)}
            </span>
          </button>
        </div>
      </div>
    </>
  );
}
