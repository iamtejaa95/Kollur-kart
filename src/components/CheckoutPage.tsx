import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Banknote,
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  ImagePlus,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Smartphone,
  Tag,
  X,
} from 'lucide-react';
import { CelebrationBurst } from './CelebrationBurst';
import { RollingNumber } from './RollingNumber';
import {
  DELIVERY_INSTRUCTION_CHIPS,
  calculateEnhancedBill,
  formatFullFlatLabel,
  getAvailableDeliverySlots,
  getBookedNoteOptions,
  validateKolluruAddress,
} from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick, playSuccessChime } from '../lib/audio';
import { resolveAssetUrl, uploadCompressedImage } from '../lib/imageUpload';
import {
  UPI_APPS,
  buildUpiAppIntentUrl,
  canProceedWithOrder,
  isAndroidWebViewRuntime,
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
  paymentScreenshotUrl?: string;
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
  const [now, setNow] = useState<Date>(() => new Date());
  const [payMode, setPayMode] = useState<DoorPayMode>('cash');
  const [selectedUpiApp, setSelectedUpiApp] = useState<UpiAppId>('gpay');
  const [upiLaunchedAmount, setUpiLaunchedAmount] = useState<number | null>(null);
  const [upiReturnedAfterLaunch, setUpiReturnedAfterLaunch] = useState(false);
  const [paymentScreenshotUrl, setPaymentScreenshotUrl] = useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [selectedNote, setSelectedNote] = useState<number | null>(null);
  const [instructions, setInstructions] = useState<string[]>([]);
  const [deliveryNote, setDeliveryNote] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [burstKey, setBurstKey] = useState(0);
  const didCelebrateFreeRef = useRef(false);
  const launchedWaitingReturnRef = useRef(false);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    const id = window.setInterval(() => setNow(new Date()), 30000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && launchedWaitingReturnRef.current) {
        launchedWaitingReturnRef.current = false;
        setUpiReturnedAfterLaunch(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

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
  const slotMeta = useMemo(() => getAvailableDeliverySlots(now, activeShop), [now, activeShop]);
  const availableSlots = slotMeta.slots;
  const [deliverySlot, setDeliverySlot] = useState<DeliverySlot>(() => slotMeta.preferredSlotId);

  useEffect(() => {
    if (!availableSlots.some((s) => s.id === deliverySlot)) {
      setDeliverySlot(slotMeta.preferredSlotId);
    }
  }, [availableSlots, deliverySlot, slotMeta.preferredSlotId]);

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
  const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  const isAndroidWebView = isAndroidWebViewRuntime();
  const upiIntent = useMemo(
    () =>
      buildUpiAppIntentUrl({
        appId: selectedUpiApp,
        upiId: shopUpiId,
        payeeName: shopUpiName,
        amountInr: bill.totalInr,
        note: `Kollur Kart · ${shopUpiName}`.slice(0, 60),
        isAndroid,
        isWebView: isAndroidWebView,
      }),
    [selectedUpiApp, shopUpiId, shopUpiName, bill.totalInr, isAndroid, isAndroidWebView]
  );
  const upiReadyToProceed = canProceedWithOrder({
    doorPayMode: isUpiSelected ? 'upi' : 'cash',
    totalInr: bill.totalInr,
    upiLaunchedAmount,
    hasUploadedProof: Boolean(paymentScreenshotUrl),
  });
  const handleCopyUpi = () => {
    playClickTick();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(shopUpiId).catch(() => {});
    }
    setCopiedUpi(true);
    window.setTimeout(() => setCopiedUpi(false), 1800);
  };
  const handleCheckoutProofUpload = async (file?: File) => {
    if (!file) return;
    setUploadingProof(true);
    setProofError(null);
    try {
      const url = await uploadCompressedImage(file, {
        maxDim: 900,
        minDim: 480,
        quality: 0.72,
        targetMaxBytes: 65 * 1024,
        enhance: false,
        folder: 'proofs',
        refId: activeShop?.id,
      });
      setPaymentScreenshotUrl(url);
      playSuccessChime();
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'Unable to upload payment screenshot.');
    } finally {
      setUploadingProof(false);
    }
  };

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
        className="relative max-w-2xl mx-auto pb-2 kk-page-enter"
        aria-label="Checkout"
      >
        <CelebrationBurst activeKey={burstKey} />

        {/* Restored Previous Deep Botanical Olive Checkout Shell */}
        <div className="overflow-hidden rounded-[32px] kk-checkout-shell" style={{ boxShadow: 'var(--kk-shadow)' }}>
          {/* Textured Sandstone/Matcha Top Strip */}
          <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  onBack();
                }}
                aria-label="Back to shopping"
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer kk-morph-btn"
                style={{
                  backgroundColor: 'var(--kk-surface)',
                  color: 'var(--kk-ink)',
                }}
              >
                <ArrowLeft size={17} />
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-[21px] font-extrabold tracking-tight leading-tight" style={{ color: 'var(--kk-ink)' }}>
                  Your <span className="kk-poster-word">Checkout</span>
                </h1>
                <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                  {itemCount} {itemCount === 1 ? 'item' : 'items'}
                </p>
              </div>
            </div>
            <span
              key={`ck-badge-${itemCount}`}
              dir="ltr"
              className="kk-num-bump w-8 h-8 rounded-full inline-flex items-center justify-center text-xs font-extrabold tabular-nums shrink-0"
              style={{
                backgroundColor: 'var(--kk-cart-badge-bg)',
                color: 'var(--kk-cart-badge-ink)',
              }}
            >
              {itemCount}
            </span>
          </div>

          {/* Deep Olive Notched Inner Sheet */}
          <div className="kk-checkout-deep-sheet pb-6">
            <div className="kk-cart-notch-handle shrink-0" aria-hidden="true" />

            <div className="px-4 sm:px-5 pt-6 space-y-5">
              {/* Free delivery banner (solid theme-aware gradient) */}
              {bill.remainingForFreeDeliveryInr === 0 && (
                <div
                  className="px-4 py-3 rounded-2xl flex items-center gap-3 kk-free-unlock-glow"
                  style={{
                    background: 'var(--kk-sheet-wash-green)',
                  }}
                >
                  <span
                    className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                    style={{ background: 'var(--kk-primary-grad)', color: 'var(--kk-primary-contrast)' }}
                  >
                    <Check size={15} />
                  </span>
                  <p className="text-xs font-semibold leading-snug" style={{ color: 'var(--kk-sheet-ink)' }}>
                    {dict.freeDeliveryUnlocked}! Delivery fee waived on this order.
                  </p>
                </div>
              )}

              {/* Delivery Address — solid soft wash */}
              <div className="px-4 py-3.5 rounded-2xl flex items-start justify-between gap-3 kk-deep-wash">
                <div className="flex items-start gap-3 min-w-0">
                  <MapPin size={17} className="mt-0.5 shrink-0" style={{ color: 'var(--kk-sheet-accent)' }} />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--kk-sheet-subtle)' }}>
                      Delivering to
                    </p>
                    <p className="text-sm font-semibold mt-0.5" style={{ color: 'var(--kk-sheet-ink)' }}>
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
                  className="text-xs font-semibold px-3.5 py-1.5 rounded-full shrink-0 cursor-pointer kk-option-morph"
                  style={{
                    background: 'var(--kk-sheet-chip-bg)',
                    color: 'var(--kk-sheet-ink)',
                  }}
                >
                  Change
                </button>
              </div>

              {/* Delivery Slot Selector — strictly live upcoming timings */}
              <div className="space-y-2.5 px-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarClock size={15} style={{ color: 'var(--kk-sheet-accent)' }} />
                    <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--kk-sheet-muted)' }}>
                      When should we deliver?
                    </h2>
                  </div>
                  <span dir="ltr" className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--kk-sheet-subtle)' }}>
                    {slotMeta.currentTimeLabel}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {availableSlots.map((slot, idx) => {
                    const active = deliverySlot === slot.id;
                    return (
                      <button
                        key={slot.id}
                        type="button"
                        data-selected={active ? 'true' : 'false'}
                        onClick={() => {
                          playClickTick();
                          setDeliverySlot(slot.id);
                        }}
                        className={`px-3.5 py-2.5 text-start cursor-pointer kk-option-morph ${
                          idx === 0 && availableSlots.length % 2 === 1 ? 'col-span-2 sm:col-span-1' : ''
                        }`}
                        style={{
                          borderRadius: 20,
                          background: active
                            ? 'var(--kk-sheet-chip-active-bg)'
                            : 'var(--kk-sheet-chip-bg)',
                          color: active ? 'var(--kk-sheet-chip-active-ink)' : 'var(--kk-sheet-chip-ink)',
                        }}
                      >
                        <div className="text-xs font-bold">{slot.label}</div>
                        <div
                          className="text-[10px] mt-0.5 tabular-nums"
                          style={{ color: active ? 'var(--kk-sheet-chip-active-muted)' : 'var(--kk-sheet-chip-muted)' }}
                        >
                          {slot.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Delivery Instructions — solid pills */}
              <div className="space-y-2.5 px-1">
                <div className="flex items-center gap-2">
                  <MessageSquare size={15} style={{ color: 'var(--kk-sheet-accent)' }} />
                  <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--kk-sheet-muted)' }}>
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
                        data-selected={selected ? 'true' : 'false'}
                        onClick={() => toggleInstruction(chip)}
                        className="px-3.5 py-1.5 text-xs font-semibold cursor-pointer kk-option-morph"
                        style={{
                          background: selected
                            ? 'var(--kk-sheet-chip-active-bg)'
                            : 'var(--kk-sheet-chip-bg)',
                          color: selected ? 'var(--kk-sheet-chip-active-ink)' : 'var(--kk-sheet-chip-ink)',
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
                  className="w-full px-4 py-2.5 rounded-2xl text-xs focus:outline-none"
                  style={{
                    background: 'var(--kk-sheet-chip-bg)',
                    color: 'var(--kk-sheet-ink)',
                  }}
                />
              </div>

              {/* Promo Code Section — normal Checkout wash; only the promo ticket glows with bottom-to-top pink gradient */}
              <div
                className="p-3.5 rounded-[24px] space-y-3 kk-promo-candy-card"
                data-applied={bill.appliedCoupon ? 'true' : 'false'}
                data-testid="promo-ticket-section"
              >
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="flex items-center gap-2">
                    <Tag size={15} style={{ color: 'var(--kk-sheet-accent)' }} />
                    <h2
                      className="text-xs font-bold uppercase tracking-wide"
                      style={{ color: 'var(--kk-sheet-ink)' }}
                    >
                      {bill.appliedCoupon ? `Promo Applied · ${bill.appliedCoupon.code}` : 'Promo Code & Offers'}
                    </h2>
                  </div>
                  {(appliedCouponCode || bill.appliedCoupon) && (
                    <button
                      type="button"
                      onClick={clearCoupon}
                      className="inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                      style={{ color: 'var(--kk-sheet-accent)' }}
                    >
                      <X size={12} /> Clear
                    </button>
                  )}
                </div>

                {/* Manual Promo Code Typing Row */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        applyCoupon(couponInput);
                      }
                    }}
                    maxLength={24}
                    aria-label="Enter promo code"
                    placeholder="Enter promo code"
                    className={`kk-promo-input flex-1 min-w-0 px-3.5 py-2 rounded-full text-xs font-bold tracking-wide uppercase placeholder:normal-case placeholder:font-medium focus:outline-none ${
                      bill.couponError ? 'kk-input-error' : ''
                    }`}
                  />
                  <button
                    type="button"
                    disabled={!couponInput.trim()}
                    onClick={() => applyCoupon(couponInput)}
                    className="px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer disabled:opacity-45 kk-morph-btn shrink-0"
                    style={{
                      background: 'var(--kk-sheet-chip-active-bg)',
                      color: 'var(--kk-sheet-chip-active-ink)',
                    }}
                  >
                    Apply
                  </button>
                </div>

                {activeCoupons.length > 0 && (
                  <div className="space-y-2">
                    {activeCoupons.map((cpn) => {
                      const isApplied = bill.appliedCoupon?.code === cpn.code;
                      const isAttempted = appliedCouponCode === cpn.code;
                      return (
                        <button
                          key={cpn.id}
                          type="button"
                          data-selected={isApplied ? 'true' : 'false'}
                          onClick={() => (isApplied ? clearCoupon() : applyCoupon(cpn.code))}
                          className="w-full px-5 py-3 flex items-center justify-between gap-3 text-start cursor-pointer kk-promo-ticket"
                        >
                          <div className="min-w-0">
                            <p
                              className="text-sm font-extrabold tracking-wide font-display"
                              style={{ color: isApplied ? 'var(--kk-sheet-promo-ink)' : '#FFF7F4' }}
                            >
                              {cpn.code}
                            </p>
                            <p
                              className="text-[11px] mt-0.5 tabular-nums font-medium"
                              style={{ color: isApplied ? 'var(--kk-sheet-chip-muted)' : 'rgba(255, 236, 242, 0.88)' }}
                            >
                              Min order ₹{cpn.min_order_inr}
                              {isApplied ? ` · Saving ${formatINR(bill.discountInr)}` : ''}
                            </p>
                          </div>
                          <div
                            className="ps-3.5 py-1 flex items-center gap-2 shrink-0"
                            style={{
                              borderInlineStart: `1px dashed ${
                                isApplied ? 'var(--kk-sheet-promo-divider)' : 'rgba(255, 224, 235, 0.38)'
                              }`,
                            }}
                          >
                            <span
                              className="text-xs font-extrabold tabular-nums whitespace-nowrap"
                              style={{
                                color: isApplied ? 'var(--kk-sheet-promo-save)' : '#FFE9F0',
                              }}
                            >
                              {cpn.discount_type === 'percent' ? `${cpn.value}% OFF` : `₹${cpn.value} OFF`}
                            </span>
                            {isApplied && <Check size={14} style={{ color: 'var(--kk-sheet-promo-save)' }} />}
                          </div>
                          {!isApplied && isAttempted && bill.couponError && (
                            <span className="sr-only">{bill.couponError}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {bill.couponError && (
                  <p
                    key={`cpn-err-${bill.couponError}`}
                    className="text-xs font-semibold px-1 kk-error-shake"
                    style={{ color: '#FFB4AC' }}
                  >
                    {bill.couponError}
                  </p>
                )}
              </div>

              {/* Payment Mode Selector — smooth shape morph */}
              <div className="space-y-3 px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--kk-sheet-muted)' }}>
                  {dict.doorPayTitle}
                </h2>
                <div
                  className="kk-slide-track"
                  onPointerDown={(e) => {
                    e.currentTarget.dataset.swipeStartX = String(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    const raw = e.currentTarget.dataset.swipeStartX;
                    delete e.currentTarget.dataset.swipeStartX;
                    if (!raw) return;
                    const dx = e.clientX - Number(raw);
                    if (dx > 28) {
                      playClickTick();
                      setPayMode('upi');
                    } else if (dx < -28 && !codOverLimit) {
                      playClickTick();
                      setPayMode('cash');
                    }
                  }}
                >
                  <div
                    className="kk-slide-thumb"
                    data-pos={isUpiSelected ? '1' : '0'}
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    disabled={codOverLimit}
                    data-selected={!isUpiSelected ? 'true' : 'false'}
                    onClick={() => {
                      playClickTick();
                      setPayMode('cash');
                    }}
                    className="relative z-10 min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-bold cursor-pointer disabled:opacity-45 rounded-full transition-colors duration-200"
                    style={{
                      color: !isUpiSelected ? 'var(--kk-sheet-chip-active-ink)' : 'var(--kk-sheet-chip-ink)',
                    }}
                  >
                    <Banknote size={16} />
                    <span>{dict.payCash}</span>
                  </button>
                  <button
                    type="button"
                    data-selected={isUpiSelected ? 'true' : 'false'}
                    onClick={() => {
                      playClickTick();
                      setPayMode('upi');
                    }}
                    className="relative z-10 min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-bold cursor-pointer rounded-full transition-colors duration-200"
                    style={{
                      color: isUpiSelected ? 'var(--kk-sheet-chip-active-ink)' : 'var(--kk-sheet-chip-ink)',
                    }}
                  >
                    <Smartphone size={16} />
                    <span>{dict.payRiderQr}</span>
                  </button>
                </div>

                {codOverLimit && (
                  <p className="text-xs font-medium" style={{ color: 'var(--kk-status-amber)' }}>
                    Cash on Delivery is capped at {formatINR(maxCod)}. Pay via UPI (Online) is selected automatically.
                  </p>
                )}

                {!isUpiSelected && !codOverLimit ? (
                  <div className="space-y-2 pt-0.5">
                    <p className="text-xs" style={{ color: 'var(--kk-sheet-muted)' }}>
                      {dict.cashNotePrompt}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {noteOptions.map((amount) => {
                        const selected = selectedNote === amount;
                        return (
                          <button
                            key={amount}
                            type="button"
                            data-selected={selected ? 'true' : 'false'}
                            onClick={() => {
                              playClickTick();
                              setSelectedNote(amount);
                            }}
                            className="min-h-[42px] px-4 py-2 text-sm font-bold tabular-nums cursor-pointer kk-option-morph"
                            style={{
                              background: selected
                                ? 'var(--kk-sheet-chip-active-bg)'
                                : 'var(--kk-sheet-chip-bg)',
                              color: selected ? 'var(--kk-sheet-chip-active-ink)' : 'var(--kk-sheet-chip-ink)',
                            }}
                          >
                            {formatINR(amount)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl space-y-3 kk-deep-wash">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold" style={{ color: 'var(--kk-sheet-ink)' }}>
                          Pay directly via UPI
                        </p>
                        <button
                          type="button"
                          onClick={handleCopyUpi}
                          className="inline-flex items-center gap-1.5 font-mono text-[11px] cursor-pointer"
                          style={{ color: 'var(--kk-sheet-accent)' }}
                        >
                          <span dir="ltr" className="truncate">{shopUpiId}</span>
                          {copiedUpi ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </div>
                      <span dir="ltr" className="text-xs font-bold tabular-nums shrink-0" style={{ color: 'var(--kk-sheet-ink)' }}>
                        {formatINR(bill.totalInr)}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-medium" style={{ color: 'var(--kk-sheet-muted)' }}>
                        Step 1: Choose your UPI app &amp; complete payment
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {UPI_APPS.map((app) => {
                          const chosen = selectedUpiApp === app.id;
                          return (
                            <button
                              key={app.id}
                              type="button"
                              data-selected={chosen ? 'true' : 'false'}
                              onClick={() => {
                                playClickTick();
                                setSelectedUpiApp(app.id);
                              }}
                              className="min-h-[42px] px-3.5 py-2 text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer kk-option-morph"
                              style={{
                                background: chosen
                                  ? 'var(--kk-sheet-chip-active-bg)'
                                  : 'var(--kk-sheet-chip-bg)',
                                color: chosen ? 'var(--kk-sheet-chip-active-ink)' : 'var(--kk-sheet-chip-ink)',
                              }}
                            >
                              <span className="truncate">{app.label}</span>
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: chosen ? app.accentColor : 'var(--kk-border-strong)',
                                }}
                                aria-hidden="true"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <a
                      href={upiIntent.primaryUrl}
                      onClick={() => {
                        playClickTick();
                        launchedWaitingReturnRef.current = true;
                        setUpiLaunchedAmount(bill.totalInr);
                      }}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                      style={{
                        backgroundColor: activeUpiMeta.accentColor,
                        color: '#FFFFFF',
                      }}
                    >
                      <span>Pay {formatINR(bill.totalInr)} via {activeUpiMeta.label}</span>
                      <ExternalLink size={14} />
                    </a>

                    <div
                      className="pt-2.5 space-y-2"
                      style={{ borderTop: '1px solid var(--kk-border)' }}
                    >
                      {paymentScreenshotUrl ? (
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img
                              src={resolveAssetUrl(paymentScreenshotUrl)}
                              alt="Uploaded UPI payment screenshot"
                              className="w-10 h-10 rounded-lg object-cover shrink-0"
                              style={{ border: '1px solid var(--kk-status-green)' }}
                            />
                            <span className="text-[11px] leading-snug">
                              <strong className="block" style={{ color: 'var(--kk-status-green)' }}>
                                Screenshot attached ✓
                              </strong>
                              <span style={{ color: 'var(--kk-sheet-muted)' }}>
                                Sent to shop with your order
                              </span>
                            </span>
                          </div>
                          <label
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
                            style={{
                              background: 'var(--kk-sheet-chip-bg)',
                              color: 'var(--kk-sheet-accent)',
                            }}
                          >
                            <span>{uploadingProof ? 'Saving...' : 'Replace'}</span>
                            <input
                              type="file"
                              accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                              className="sr-only"
                              onChange={(e) => {
                                const input = e.currentTarget;
                                const file = input.files?.[0];
                                void handleCheckoutProofUpload(file).finally(() => {
                                  input.value = '';
                                });
                              }}
                            />
                          </label>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px]" style={{ color: 'var(--kk-sheet-muted)' }}>
                            {upiReadyToProceed
                              ? upiReturnedAfterLaunch
                                ? 'Returned from UPI app — upload screenshot (optional) & tap Proceed to Order.'
                                : 'UPI app opened — upload screenshot (optional) & tap Proceed to Order.'
                              : 'Pay first in your UPI app. Proceed to Order unlocks right after.'}
                          </span>
                          <label
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
                            style={{
                              background: 'var(--kk-sheet-chip-bg)',
                              color: 'var(--kk-sheet-accent)',
                              border: '1px solid var(--kk-border-strong)',
                            }}
                          >
                            <ImagePlus size={13} />
                            <span>{uploadingProof ? 'Uploading...' : 'Attach Screenshot'}</span>
                            <input
                              type="file"
                              accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                              className="sr-only"
                              onChange={(e) => {
                                const input = e.currentTarget;
                                const file = input.files?.[0];
                                void handleCheckoutProofUpload(file).finally(() => {
                                  input.value = '';
                                });
                              }}
                            />
                          </label>
                        </div>
                      )}
                      {proofError && (
                        <p className="text-[11px]" style={{ color: 'var(--kk-status-red)' }}>
                          {proofError}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Notched Sunlit Cream-Matcha Bill Ticket (identical to Cart Popup!) */}
              <div className="kk-cart-ticket px-5 py-5 space-y-2.5">
                {lines.map(({ entry, product }) => (
                  <div
                    key={product.id}
                    className="flex justify-between text-xs font-medium"
                    style={{ color: 'var(--kk-cart-ticket-muted)' }}
                  >
                    <span className="truncate pe-2">
                      {entry.qty}× {pickText(product.name_i18n, lang)} ({product.unit_label})
                    </span>
                    <RollingNumber
                      value={product.price_inr * entry.qty}
                      prefix="₹"
                      localeFormat
                      className="shrink-0 font-semibold"
                      style={{ color: 'var(--kk-cart-ticket-ink)' }}
                    />
                  </div>
                ))}

                <div
                  className="pt-2.5 space-y-2"
                  style={{ borderTop: '1px dashed rgba(34, 47, 22, 0.22)' }}
                >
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
                      <span className="font-semibold" style={{ color: '#236628' }}>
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
                  {bill.surgeFeeInr > 0 && (
                    <div className="flex justify-between text-xs font-medium">
                      <span style={{ color: '#9B5A12' }}>
                        {config.rain_surge_note || 'Rain / busy hour fee'}
                      </span>
                      <RollingNumber
                        value={bill.surgeFeeInr}
                        prefix="+₹"
                        localeFormat
                        className="font-semibold"
                        style={{ color: '#9B5A12' }}
                      />
                    </div>
                  )}
                  {bill.discountInr > 0 && (
                    <div className="flex justify-between text-xs font-medium">
                      <span style={{ color: '#236628' }}>
                        Coupon ({bill.appliedCoupon?.code})
                      </span>
                      <RollingNumber
                        value={bill.discountInr}
                        prefix="-₹"
                        localeFormat
                        className="font-bold"
                        style={{ color: '#236628' }}
                      />
                    </div>
                  )}
                  <div
                    className="pt-3 flex items-end justify-between"
                    style={{ borderTop: '1px dashed rgba(34, 47, 22, 0.22)' }}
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
              </div>

              {/* Handover PIN assurance note (solid wash, zero wireframe box) */}
              <div
                className="px-3.5 py-2.5 rounded-2xl flex items-center gap-2.5 text-xs kk-deep-wash"
                style={{ color: 'var(--kk-sheet-muted)' }}
              >
                <ShieldCheck size={16} className="shrink-0" style={{ color: 'var(--kk-sheet-accent)' }} />
                <span>
                  A unique <strong>4-digit Handover PIN</strong> and saved receipt will appear in Your Orders right after placing this order.
                </span>
              </div>

              {errorMsg && (
                <div
                  className="px-3.5 py-2.5 rounded-2xl text-xs font-medium"
                  style={{ backgroundColor: 'var(--kk-cart-error-bg)', color: 'var(--kk-cart-error-ink)' }}
                >
                  {errorMsg}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Fixed Bottom Place Order Bar portaled to body so it always floats cleanly above the viewport bottom */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed bottom-0 inset-x-0 z-40 px-4 pt-4 pb-3 pb-safe pointer-events-none"
            style={{
              background: 'linear-gradient(0deg, var(--kk-canvas) 62%, transparent 100%)',
            }}
          >
            <div className="max-w-2xl mx-auto pointer-events-auto">
              <button
                type="button"
                disabled={isSubmitting || uploadingProof || !addressCheck.valid || !upiReadyToProceed}
                onClick={() => {
                  playClickTick();
                  onPlaceOrder({
                    doorPayMode: isUpiSelected ? 'upi' : 'cash',
                    ...(isUpiSelected ? { upiApp: selectedUpiApp } : {}),
                    ...(isUpiSelected && paymentScreenshotUrl
                      ? { paymentScreenshotUrl }
                      : {}),
                    bookedNoteInr: !isUpiSelected ? selectedNote ?? bill.totalInr : null,
                    couponCode: bill.appliedCoupon?.code ?? '',
                    deliverySlot,
                    deliveryInstructions: instructions,
                    deliveryNote: deliveryNote.trim(),
                  });
                }}
                className="w-full min-h-[54px] py-3.5 px-6 kk-morph-btn text-sm font-bold flex items-center justify-between cursor-pointer disabled:opacity-50"
                style={{
                  background: 'var(--kk-cart-cta-bg)',
                  color: 'var(--kk-cart-cta-ink)',
                  boxShadow: 'var(--kk-shadow-dock)',
                }}
              >
                <span>
                  {isSubmitting
                    ? dict.placingOrder
                    : uploadingProof
                      ? 'Uploading screenshot...'
                      : isUpiSelected
                        ? upiReadyToProceed
                          ? 'Proceed to Order'
                          : `Pay via ${activeUpiMeta.shortLabel} first`
                        : dict.placeOrder}
                </span>
                <span dir="ltr" className="tabular-nums font-display text-base">
                  {formatINR(bill.totalInr)}
                </span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
