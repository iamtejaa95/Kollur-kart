import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Heart,
  Map,
  Mic,
  MicOff,
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  ShoppingBasket,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import { resolveAssetUrl } from '../lib/imageUpload';
import {
  BLOCK_PICKER_OPTIONS,
  FLOOR_PICKER_OPTIONS,
  getDoorPickerOptions,
} from '../lib/addressOptions';
import {
  KOLLURU_BLOCKS,
  KOLLURU_FLOORS,
  formatFloorDoor,
  getCategoryLabel,
  isShopCurrentlyOpen,
  normalizeCategories,
  normalizeLayoutConfig,
  parseFloorDoor,
  smartSearchProducts,
} from '../lib/economics';
import { LANGUAGE_OPTIONS, formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { STORAGE_KEYS } from '../lib/sessionStorage';
import { ProductCard } from './ProductCard';
import { SearchableNumberPicker } from './SearchableNumberPicker';
import type {
  CartEntry,
  ComplexId,
  HomeSectionId,
  Language,
  Order,
  PlatformConfig,
  Shop,
  ShopProduct,
} from '../types/schema';

interface CustomerFeedProps {
  shops: Shop[];
  products: ShopProduct[];
  cart: CartEntry[];
  lang: Language;
  dict: Dictionary;
  config: PlatformConfig;
  selectedComplex: ComplexId;
  blockTower: string;
  flatNo: string;
  isInsideKolluru2Bhk: boolean;
  selectedShopId: string | null;
  onComplexChange: (complex: ComplexId) => void;
  onAddressChange: (blockTower: string, flatNo: string) => void;
  onInsideKolluruChange: (inside: boolean) => void;
  onOpenMap: () => void;
  onClearShopFilter: () => void;
  onEditAddress: () => void;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onInspect: (product: ShopProduct) => void;
  hasOrderedBefore?: boolean;
  lastOrder?: Order | null;
  favoriteIds?: string[];
  onReorderLast?: () => void;
  onToggleFavorite?: (product: ShopProduct) => void;
}

const CATEGORY_IMAGE_MAP: Record<string, string> = {
  vegetables: IMAGES.vegetables,
  dairy: IMAGES.dairy,
  staples: IMAGES.staples,
  spices: IMAGES.spices,
  breakfast: IMAGES.breakfast,
  combos: IMAGES.hero,
};

const CATEGORY_HINT_MAP: Record<string, string> = {
  vegetables: 'Farm Fresh',
  dairy: 'Pure Milk',
  staples: 'Rice & Dal',
  spices: 'Masala',
  breakfast: 'Morning',
  combos: 'Save More',
};

const PASTEL_CARD_WASHES = [
  'var(--kk-tint-peach)',
  'var(--kk-tint-sage)',
  'var(--kk-tint-butter)',
  'var(--kk-tint-lav)',
  'var(--kk-tint-rose)',
];

/**
 * Renders an editorial poster heading with one creatively highlighted focal word
 * in italic optical serif (Fraunces) over a soft botanical wash.
 */
function PosterHeading({ text, wordIndex }: { text: string; wordIndex?: number }) {
  const words = text.trim().split(/\s+/);
  if (words.length <= 1) {
    return <span className="kk-poster-word">{text}</span>;
  }
  const idx =
    wordIndex !== undefined && wordIndex >= 0 && wordIndex < words.length
      ? wordIndex
      : words.length - 1;
  return (
    <>
      {words.map((word, i) => (
        <span key={`${word}-${i}`}>
          {i === idx ? <span className="kk-poster-word">{word}</span> : word}
          {i < words.length - 1 ? ' ' : ''}
        </span>
      ))}
    </>
  );
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function ProductListRow({
  product,
  shop,
  lang,
  dict,
  qty,
  isFavorite = false,
  onToggleFavorite,
  onAdd,
  onDecrement,
  onInspect,
}: {
  product: ShopProduct;
  shop?: Shop;
  lang: Language;
  dict: Dictionary;
  qty: number;
  isFavorite?: boolean;
  onToggleFavorite?: (product: ShopProduct) => void;
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onInspect: (product: ShopProduct) => void;
}) {
  const title = pickText(product.name_i18n, lang);
  const unavailable = !product.in_stock || (shop ? !isShopCurrentlyOpen(shop) : false);
  const savings = Math.max(0, product.mrp_inr - product.price_inr);

  return (
    <div
      className="p-2.5 sm:p-3 kk-morph-card kk-glass-card flex items-center gap-3"
    >
      <button
        type="button"
        onClick={() => {
          playClickTick();
          onInspect(product);
        }}
        className="w-16 h-16 rounded-xl overflow-hidden shrink-0 cursor-pointer flex items-center justify-center"
        style={{ backgroundColor: 'var(--kk-surface-muted)' }}
      >
        {product.thumb_url ? (
          <img
            src={resolveAssetUrl(product.thumb_url)}
            alt={title}
            loading="lazy"
            className="w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <ShoppingBasket size={20} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={() => {
          playClickTick();
          onInspect(product);
        }}
        className="flex-1 min-w-0 text-start cursor-pointer"
      >
        <h3 className="text-sm font-semibold leading-snug line-clamp-1" style={{ color: 'var(--kk-ink)' }}>
          {title}
        </h3>
        <div className="flex items-baseline gap-1.5 text-xs tabular-nums mt-0.5">
          <span dir="ltr" className="font-bold text-sm" style={{ color: 'var(--kk-ink)' }}>
            {formatINR(product.price_inr)}
          </span>
          {savings > 0 && (
            <span dir="ltr" className="line-through text-[11px]" style={{ color: 'var(--kk-ink-subtle)' }}>
              {formatINR(product.mrp_inr)}
            </span>
          )}
          <span style={{ color: 'var(--kk-ink-muted)' }}>· {product.unit_label}</span>
        </div>
      </button>

      {onToggleFavorite && (
        <button
          type="button"
          onClick={() => {
            playClickTick();
            onToggleFavorite(product);
          }}
          aria-label={isFavorite ? `Remove ${title} from saved list` : `Save ${title} to grocery list`}
          aria-pressed={isFavorite}
          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
          style={{
            backgroundColor: 'var(--kk-surface-muted)',
            color: isFavorite ? '#B91C1C' : 'var(--kk-ink-muted)',
          }}
        >
          <Heart size={14} fill={isFavorite ? '#B91C1C' : 'none'} aria-hidden="true" />
        </button>
      )}

      {unavailable ? (
        <span className="text-xs font-medium shrink-0" style={{ color: 'var(--kk-status-red)' }}>
          {!product.in_stock ? dict.outOfStock : dict.shopClosed}
        </span>
      ) : (
        <div
          key={`row-pill-${qty > 0 ? 'active' : 'idle'}-${qty}`}
          data-active={qty > 0 ? 'true' : 'false'}
          className="kk-qty-stepper flex items-center justify-between overflow-hidden shrink-0"
          style={{
            height: 34,
            width: 88,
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
              className="w-full h-full px-2.5 flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer rounded-full transition-transform active:scale-95"
            >
              <Plus size={13} aria-hidden="true" />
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
                className="w-7 h-full flex items-center justify-center cursor-pointer"
              >
                <Minus size={13} aria-hidden="true" />
              </button>
              <span
                key={`rq-${qty}`}
                dir="ltr"
                className="kk-num-bump text-xs font-bold tabular-nums min-w-[16px] text-center"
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
                className="w-7 h-full flex items-center justify-center cursor-pointer"
              >
                <Plus size={13} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function CustomerFeed({
  shops,
  products,
  cart,
  lang,
  dict,
  config,
  selectedComplex,
  blockTower,
  flatNo,
  isInsideKolluru2Bhk,
  selectedShopId,
  onComplexChange,
  onAddressChange,
  onInsideKolluruChange,
  onOpenMap,
  onClearShopFilter,
  onEditAddress,
  onAdd,
  onDecrement,
  onInspect,
  hasOrderedBefore = false,
  lastOrder = null,
  favoriteIds = [],
  onReorderLast,
  onToggleFavorite,
}: CustomerFeedProps) {
  const [category, setCategory] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [reorderDismissed, setReorderDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.hideHomeReorder) === 'true';
    } catch {
      return false;
    }
  });

  const handleDismissReorderCard = () => {
    playClickTick();
    setReorderDismissed(true);
    try {
      localStorage.setItem(STORAGE_KEYS.hideHomeReorder, 'true');
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  };

  const layout = useMemo(() => normalizeLayoutConfig(config.layout), [config.layout]);
  const categoryItems = useMemo(() => normalizeCategories(config.categories), [config.categories]);
  const activeLangOpt = useMemo(
    () => LANGUAGE_OPTIONS.find((l) => l.code === lang) || LANGUAGE_OPTIONS[0],
    [lang]
  );
  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const favoriteProducts = useMemo(
    () => (hasOrderedBefore ? products.filter((p) => favoriteSet.has(p.id)) : []),
    [hasOrderedBefore, products, favoriteSet]
  );
  const isSearching = query.trim().length > 0;
  const cartShopId =
    cart.length > 0 ? products.find((p) => p.id === cart[0].product_id)?.shop_id ?? null : null;
  // Single-store rule: if user selected one store OR has items from one store, hide other stores unless searching
  const focusedShopId = selectedShopId || cartShopId;
  const activeFocusedShop = focusedShopId ? shops.find((s) => s.id === focusedShopId) : undefined;
  const parsedFlat = parseFloorDoor(flatNo);
  const [selectedFloor, setSelectedFloor] = useState<string>(() =>
    KOLLURU_FLOORS.includes(parsedFlat.floor) ? parsedFlat.floor : 'Ground'
  );
  useEffect(() => {
    if (flatNo.trim()) {
      const next = parseFloorDoor(flatNo).floor;
      if (KOLLURU_FLOORS.includes(next)) {
        setSelectedFloor(next);
      }
    }
  }, [flatNo]);
  const doorOptions = useMemo(() => getDoorPickerOptions(selectedFloor), [selectedFloor]);

  const searchOutcome = smartSearchProducts(products, query, lang);

  const filteredProducts = searchOutcome.products.filter((prod) => {
    if (!isSearching && focusedShopId && prod.shop_id !== focusedShopId) return false;
    if (category !== 'all' && prod.category !== category) return false;
    return true;
  });

  const combos = filteredProducts.filter((p) => p.is_combo);
  const regularProducts =
    isSearching || category === 'combos'
      ? filteredProducts
      : filteredProducts.filter((p) => !p.is_combo);

  const popularProducts = useMemo(() => {
    const pool = products.filter((p) => {
      if (!isSearching && focusedShopId && p.shop_id !== focusedShopId) return false;
      const shop = shops.find((s) => s.id === p.shop_id);
      return p.in_stock && !p.is_restricted_blocked && (shop ? isShopCurrentlyOpen(shop) : true);
    });
    const preferredIds = ['p-milk', 'p-tomato', 'p-eggs', 'p-rice', 'p-batter', 'p-turmeric', 'p-curd'];
    const picked = preferredIds
      .map((id) => pool.find((p) => p.id === id))
      .filter((p): p is ShopProduct => Boolean(p));
    return picked.length >= 3 ? picked : pool.slice(0, 6);
  }, [products, shops, isSearching, focusedShopId]);

  // Auto-optimize home layout when admin enables Smart E-Commerce auto-adaptation:
  // If user is actively filtering a category or searching, collapse promotional shelves smoothly so products surface immediately.
  const autoHidePromoForFocus =
    layout.auto_optimize_home && (isSearching || category !== 'all' || Boolean(activeFocusedShop));
  const useCompactCard =
    layout.card_density === 'compact' || layout.mobile_grid === 'two_col';

  const productGridClass =
    layout.mobile_grid === 'one_col'
      ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5'
      : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5';

  const qtyFor = (productId: string) =>
    cart.find((c) => c.product_id === productId)?.qty ?? 0;

  const handleVoiceSearch = () => {
    playClickTick();
    setVoiceNotice(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNotice(dict.voiceUnsupported);
      return;
    }

    try {
      const recognition = new SpeechCtor();
      const langOpt = LANGUAGE_OPTIONS.find((l) => l.code === lang) || LANGUAGE_OPTIONS[0];
      recognition.lang = langOpt.speechLocale;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setListening(true);
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setQuery(transcript);
        }
      };
      recognition.onerror = () => {
        setListening(false);
        setVoiceNotice(dict.voiceUnsupported);
      };
      recognition.onend = () => {
        setListening(false);
      };
      recognition.start();
    } catch {
      setListening(false);
      setVoiceNotice(dict.voiceUnsupported);
    }
  };

  const renderProductCollection = (list: ShopProduct[]) => {
    const favHandler = hasOrderedBefore ? onToggleFavorite : undefined;
    if (layout.mobile_grid === 'list') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3">
          {list.map((prod) => (
            <ProductListRow
              key={prod.id}
              product={prod}
              shop={shops.find((s) => s.id === prod.shop_id)}
              lang={lang}
              dict={dict}
              qty={qtyFor(prod.id)}
              isFavorite={favoriteSet.has(prod.id)}
              onToggleFavorite={favHandler}
              onAdd={onAdd}
              onDecrement={onDecrement}
              onInspect={onInspect}
            />
          ))}
        </div>
      );
    }
    return (
      <div className={productGridClass}>
        {list.map((prod) => (
          <ProductCard
            key={prod.id}
            product={prod}
            shop={shops.find((s) => s.id === prod.shop_id)}
            lang={lang}
            dict={dict}
            qty={qtyFor(prod.id)}
            compact={useCompactCard}
            isFavorite={favoriteSet.has(prod.id)}
            onToggleFavorite={favHandler}
            onAdd={onAdd}
            onDecrement={onDecrement}
            onInspect={onInspect}
          />
        ))}
      </div>
    );
  };

  const sectionRenderers: Record<HomeSectionId, () => ReactNode> = {
    hero: () => {
      if (layout.home_mode === 'compact_express' || autoHidePromoForFocus) return null;

      if (layout.home_mode === 'smart_ecommerce') {
        return (
          <section
            key="hero"
            className="kk-hero-poster relative rounded-[34px] flex flex-row sm:grid sm:grid-cols-12 items-center gap-3.5 sm:gap-6 px-4 py-5 sm:p-8"
          >
            <div className="flex-1 min-w-0 sm:col-span-7 flex flex-col justify-center gap-2 sm:gap-3.5">
              <p
                className="text-[10px] sm:text-xs font-semibold tracking-wide uppercase leading-snug opacity-80"
                style={{ color: 'var(--kk-accent-ink)' }}
              >
                {dict.heroEyebrow}
              </p>
              <h1
                className="font-display text-[21px] sm:text-4xl font-extrabold leading-[1.18] tracking-tight"
                style={{ color: 'var(--kk-ink)', textWrap: 'balance' }}
              >
                <PosterHeading text={dict.heroTitle} wordIndex={1} />
              </h1>
              <p className="hidden sm:block text-sm leading-relaxed max-w-md" style={{ color: 'var(--kk-ink-muted)' }}>
                {dict.heroSubtitle}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1.5">
                <a
                  href="#catalog-section"
                  className="px-4 sm:px-6 py-2 sm:py-2.5 kk-morph-btn text-xs sm:text-sm font-semibold whitespace-nowrap"
                  style={{
                    background: 'var(--kk-primary-grad)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  {dict.heroCta}
                </a>
                <button
                  type="button"
                  data-coach="map-btn"
                  onClick={() => {
                    playClickTick();
                    onOpenMap();
                  }}
                  className="kk-glass-pill inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 sm:py-2.5 kk-morph-btn text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap"
                  style={{
                    color: 'var(--kk-ink)',
                  }}
                >
                  <Map size={13} aria-hidden="true" />
                  <span>{dict.navMap}</span>
                </button>
              </div>
            </div>
            <div className="w-[104px] h-[126px] sm:w-full sm:h-auto sm:col-span-5 relative sm:min-h-[240px] kk-arch-photo overflow-hidden shrink-0">
              <img
                src={resolveAssetUrl(IMAGES.hero)}
                alt="Fresh daily vegetables, farm milk, rice, and spices arranged on stone counter"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </section>
        );
      }

      return (
        <section key="hero" className="kk-hero-poster rounded-[38px] p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-7 items-center">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-semibold tracking-wider uppercase mb-3 opacity-80" style={{ color: 'var(--kk-accent-ink)' }}>
              {dict.heroEyebrow}
            </p>
            <h1
              className="font-display text-3xl sm:text-5xl lg:text-[50px] font-extrabold leading-[1.1] tracking-tight mb-4 max-w-xl"
              style={{ color: 'var(--kk-ink)', textWrap: 'balance' }}
            >
              <PosterHeading text={dict.heroTitle} wordIndex={1} />
            </h1>
            <p className="text-[15px] leading-relaxed mb-7 max-w-lg" style={{ color: 'var(--kk-ink-muted)' }}>
              {dict.heroSubtitle}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href="#catalog-section"
                className="px-6 py-3 kk-morph-btn text-sm font-semibold whitespace-nowrap"
                style={{
                  background: 'var(--kk-primary-grad)',
                  color: 'var(--kk-primary-contrast)',
                }}
              >
                {dict.heroCta}
              </a>
              <button
                type="button"
                data-coach="map-btn"
                onClick={() => {
                  playClickTick();
                  onOpenMap();
                }}
                className="kk-glass-pill inline-flex items-center gap-2 px-5 py-3 kk-morph-btn text-sm font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  color: 'var(--kk-ink)',
                }}
              >
                <Map size={16} aria-hidden="true" />
                <span>{dict.heroMapCta}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 kk-arch-photo overflow-hidden min-h-[260px]">
            <img
              src={resolveAssetUrl(IMAGES.hero)}
              alt="Fresh daily vegetables, farm milk, rice, and spices arranged on stone counter"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </section>
      );
    },

    address_bar: () => (
      <section key="address_bar" aria-label="Delivery address">
        <div
          data-coach="complex"
          className="kk-address-card-dark px-4 py-3.5 rounded-[28px] flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--kk-ink-muted)' }}>
                {dict.deliveryComplexLabel}
              </span>
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  onEditAddress();
                }}
                className="text-[11px] font-semibold underline underline-offset-2 cursor-pointer"
                style={{ color: 'var(--kk-primary)' }}
              >
                Edit
              </button>
            </div>
            <div className="kk-complex-toggle-dark flex items-center gap-0.5 p-1 rounded-full">
              {([1, 2, 3] as ComplexId[]).map((cid) => {
                const active = selectedComplex === cid;
                return (
                  <button
                    key={cid}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      onComplexChange(cid);
                    }}
                    className="px-3 py-1 text-xs font-bold rounded-full cursor-pointer kk-morph-btn whitespace-nowrap"
                    style={{
                      background: active ? '#FAF2E2' : 'transparent',
                      color: active ? '#151E0C' : '#C9D6B6',
                      boxShadow: active ? '0 2px 8px rgba(0, 0, 0, 0.28)' : 'none',
                    }}
                  >
                    <span dir="ltr">C{cid}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="sr-only" htmlFor="block-select">
                Block (1 to 118)
              </label>
              <SearchableNumberPicker
                id="block-select"
                label="Block"
                value={KOLLURU_BLOCKS.includes(blockTower) ? blockTower : 'Block 1'}
                options={BLOCK_PICKER_OPTIONS}
                placeholder="Block"
                searchPlaceholder="Type 1–118..."
                disabled={!isInsideKolluru2Bhk}
                onChange={(val) => onAddressChange(val, flatNo)}
              />
            </div>

            <div>
              <label className="sr-only" htmlFor="floor-select">
                Floor
              </label>
              <SearchableNumberPicker
                id="floor-select"
                label="Floor"
                value={selectedFloor}
                options={FLOOR_PICKER_OPTIONS}
                placeholder="Floor"
                searchPlaceholder="Type 0–11..."
                disabled={!isInsideKolluru2Bhk}
                onChange={(val) => {
                  setSelectedFloor(val);
                  if (parsedFlat.door.trim()) {
                    onAddressChange(blockTower, formatFloorDoor(val, parsedFlat.door));
                  }
                }}
              />
            </div>

            <div>
              <label className="sr-only" htmlFor="flat-input">
                Door number
              </label>
              <SearchableNumberPicker
                id="flat-input"
                label="Door no."
                value={parsedFlat.door}
                options={doorOptions}
                placeholder="Door"
                searchPlaceholder={selectedFloor === 'Ground' ? 'e.g. G02' : `e.g. ${selectedFloor}02`}
                disabled={!isInsideKolluru2Bhk}
                allowCustomValue
                customPrefix="Door "
                onChange={(val) => onAddressChange(blockTower, formatFloorDoor(selectedFloor, val))}
              />
            </div>
          </div>

          <label
            className="flex items-center gap-2 text-[11px] font-medium cursor-pointer select-none"
            style={{
              color: isInsideKolluru2Bhk ? 'var(--kk-ink-muted)' : 'var(--kk-status-red)',
            }}
          >
            <input
              type="checkbox"
              checked={isInsideKolluru2Bhk}
              onChange={(e) => onInsideKolluruChange(e.target.checked)}
              className="w-4 h-4 rounded shrink-0 cursor-pointer"
              style={{ accentColor: 'var(--kk-primary)' }}
            />
            <span>Kollur Double Bedroom (2BHK) flat — Complex 1, 2 or 3 only</span>
          </label>

          {!isInsideKolluru2Bhk && (
            <div
              className="rounded-2xl flex items-center gap-3 p-3 kk-sticker-pop"
              style={{
                backgroundColor: 'var(--kk-status-red-soft)',
                border: '1px solid var(--kk-status-red)',
              }}
            >
              <div className="kk-sticker-plate shrink-0">
                <img
                  src={resolveAssetUrl(IMAGES.artCatUnserviceable)}
                  alt="Apologetic cat sitting beside an empty parcel box"
                  className="h-16 w-auto object-contain kk-sticker"
                />
              </div>
              <p className="text-xs font-semibold leading-snug" style={{ color: 'var(--kk-status-red)' }}>
                Sorry! Delivery is only available inside Kollur Double Bedroom (Complex 1–3, Blocks 1 to 118). Outside orders are paused.
              </p>
            </div>
          )}
        </div>
      </section>
    ),

    search_bar: () => (
      <section key="search_bar" aria-label="Quick voice and text search">
        <div
          data-coach="search"
          className="kk-glass-pill px-3.5 py-2.5 rounded-full flex flex-col justify-center gap-2"
        >
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={15}
                aria-hidden="true"
                className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--kk-ink-subtle)' }}
              />
              <label htmlFor="kk-search" className="sr-only">
                {dict.searchPlaceholder}
              </label>
              <input
                id="kk-search"
                type="search"
                value={query}
                onChange={(e) => {
                  setVoiceNotice(null);
                  setQuery(e.target.value);
                }}
                placeholder={dict.searchPlaceholder}
                className="w-full ps-9 pe-8 py-2.5 rounded-xl text-sm"
                style={{
                  backgroundColor: 'var(--kk-canvas)',
                  border: '1px solid var(--kk-border)',
                  color: 'var(--kk-ink)',
                }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={dict.clearSearch}
                  className="absolute end-2 top-1/2 -translate-y-1/2 p-1 cursor-pointer"
                  style={{ color: 'var(--kk-ink-subtle)' }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleVoiceSearch}
              aria-label={dict.voiceSearch}
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 cursor-pointer morph-fast"
              style={{
                backgroundColor: listening ? 'var(--kk-accent)' : 'var(--kk-primary-soft)',
                color: listening ? 'var(--kk-primary-contrast)' : 'var(--kk-primary)',
                border: '1px solid var(--kk-border)',
              }}
            >
              {listening ? <MicOff size={17} /> : <Mic size={17} />}
            </button>
          </div>
          {listening && (
            <p className="text-xs font-medium" style={{ color: 'var(--kk-primary)' }}>
              {dict.voiceListening} ({activeLangOpt.nativeName})
            </p>
          )}
          {voiceNotice && (
            <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
              {voiceNotice}
            </p>
          )}
        </div>
      </section>
    ),

    quick_categories: () => {
      if (isSearching) return null;
      return (
        <section key="quick_categories" className="space-y-3" aria-label="Shop by category">
          <div className="flex items-baseline justify-between gap-2 px-0.5">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
              <PosterHeading text="Shop by Category" />
            </h2>
            {category !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  setCategory('all');
                }}
                className="text-xs font-semibold underline underline-offset-4 cursor-pointer"
                style={{ color: 'var(--kk-primary)' }}
              >
                Show all
              </button>
            )}
          </div>
          <div className="flex gap-3 overflow-x-auto kk-no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0 pt-1 pb-3 snap-x sm:grid sm:grid-cols-6 sm:overflow-visible">
            {categoryItems.map((cat, idx) => {
              const active = category === cat.id;
              const label = getCategoryLabel(cat.id, categoryItems, dict.categories);
              const img = cat.image || CATEGORY_IMAGE_MAP[cat.id] || IMAGES.hero;
              const hint = CATEGORY_HINT_MAP[cat.id] || 'Explore';
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setCategory(active ? 'all' : cat.id);
                  }}
                  className={`group relative snap-start shrink-0 w-[108px] sm:w-auto aspect-[3/3.6] kk-cat-arch overflow-hidden text-start cursor-pointer transition-transform duration-200 active:scale-95 ${
                    idx % 2 === 1 ? 'translate-y-1.5' : ''
                  }`}
                  style={{
                    outline: active ? '2.5px solid var(--kk-accent)' : 'none',
                    outlineOffset: '3px',
                  }}
                >
                  <img
                    src={resolveAssetUrl(img)}
                    alt={label}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(22, 32, 12, 0.02) 34%, rgba(18, 26, 10, 0.78) 100%)',
                    }}
                  />
                  <div className="absolute inset-x-2 bottom-2.5 px-1.5">
                    <p className="font-display text-[13px] font-bold leading-tight truncate" style={{ color: '#FFFFFF' }}>
                      {label}
                    </p>
                    <p className="text-[10px] leading-tight truncate opacity-85" style={{ color: '#E8F2CE' }}>
                      {hint}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      );
    },

    popular_shelf: () => {
      if (autoHidePromoForFocus || popularProducts.length === 0) return null;
      return (
        <section key="popular_shelf" className="space-y-3" aria-label="Popular in Kollur">
          <div className="flex items-baseline justify-between gap-2 px-0.5">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
              <PosterHeading text="Popular in Kollur" />
            </h2>
            <span className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
              Swipe for more
            </span>
          </div>
          <div className="flex gap-3 overflow-x-auto kk-no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0 pb-2 snap-x">
            {popularProducts.map((prod, idx) => {
              const shop = shops.find((s) => s.id === prod.shop_id);
              const title = pickText(prod.name_i18n, lang);
              const qty = qtyFor(prod.id);
              const savings = Math.max(0, prod.mrp_inr - prod.price_inr);
              const cardWash = PASTEL_CARD_WASHES[idx % PASTEL_CARD_WASHES.length];
              return (
                <article
                  key={prod.id}
                  className="snap-start shrink-0 w-[160px] sm:w-[180px] kk-morph-card flex flex-col overflow-hidden p-1.5"
                  style={{
                    background: cardWash,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      onInspect(prod);
                    }}
                    className="relative aspect-[4/3] w-full rounded-[20px] overflow-hidden cursor-pointer block"
                    style={{ backgroundColor: 'var(--kk-surface)' }}
                  >
                    <img
                      src={resolveAssetUrl(prod.thumb_url) || resolveAssetUrl(IMAGES.hero)}
                      alt={title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </button>

                  <div className="p-2.5 flex flex-col flex-1 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onInspect(prod);
                      }}
                      className="text-start text-xs font-semibold line-clamp-2 leading-snug cursor-pointer"
                      style={{ color: 'var(--kk-ink)' }}
                    >
                      {title}
                    </button>
                    <div className="mt-auto pt-1 flex items-center justify-between gap-1.5">
                      <div className="min-w-0">
                        <span dir="ltr" className="font-display text-[13px] font-bold tabular-nums block" style={{ color: 'var(--kk-ink)' }}>
                          {formatINR(prod.price_inr)}
                        </span>
                        {savings > 0 && (
                          <span dir="ltr" className="text-[10px] font-semibold tabular-nums block" style={{ color: 'var(--kk-accent-ink)' }}>
                            Save {formatINR(savings)}
                          </span>
                        )}
                      </div>
                      <div
                        key={`pop-pill-${qty > 0 ? 'active' : 'idle'}-${qty}`}
                        data-active={qty > 0 ? 'true' : 'false'}
                        className="kk-qty-stepper flex items-center justify-between overflow-hidden shrink-0"
                        style={{
                          height: 30,
                          width: 72,
                          borderRadius: 999,
                          background: qty > 0 ? 'var(--kk-primary-grad)' : 'var(--kk-surface)',
                          color: qty > 0 ? 'var(--kk-primary-contrast)' : 'var(--kk-primary)',
                          border: qty > 0 ? '1px solid transparent' : '1px solid var(--kk-border-strong)',
                        }}
                      >
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              playClickTick();
                              onAdd(prod);
                            }}
                            aria-label={`Add ${title}`}
                            className="w-full h-full px-2 flex items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer rounded-full transition-transform active:scale-95"
                          >
                            <Plus size={11} aria-hidden="true" />
                            <span>{dict.addBtn}</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                playClickTick();
                                onDecrement(prod);
                              }}
                              aria-label={`Remove one ${title}`}
                              className="w-6 h-full flex items-center justify-center cursor-pointer"
                            >
                              <Minus size={11} aria-hidden="true" />
                            </button>
                            <span
                              key={`pq-${qty}`}
                              dir="ltr"
                              className="kk-num-bump text-[11px] font-bold tabular-nums"
                            >
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                playClickTick();
                                onAdd(prod);
                              }}
                              aria-label={`Add one ${title}`}
                              className="w-6 h-full flex items-center justify-center cursor-pointer"
                            >
                              <Plus size={11} aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      );
    },

    combos: () => {
      if (searchOutcome.blockedRestricted || combos.length === 0 || category === 'combos' || isSearching) {
        return null;
      }
      return (
        <section key="combos" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4 px-0.5">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
              <PosterHeading text={dict.combosTitle} />
            </h2>
            <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
              {combos.length} bundles
            </span>
          </div>
          {renderProductCollection(combos)}
        </section>
      );
    },

    catalog: () => (
      <div key="catalog" className="space-y-6">
        {/* Sticky Category Strip & Active Shop Filter */}
        <div
          id="catalog-section"
          data-coach="categories"
          className="sticky top-[64px] z-30 py-3.5 -mx-4 px-4 sm:-mx-6 sm:px-6 kk-glass-canvas flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-1.5 overflow-x-auto kk-no-scrollbar pb-0.5 max-w-full">
            {[{ id: 'all', label: dict.categories.all || 'All' }, ...categoryItems].map((cat) => {
              const active = category === cat.id;
              const label =
                cat.id === 'all'
                  ? dict.categories.all || 'All'
                  : getCategoryLabel(cat.id, categoryItems, dict.categories);
              return (
                <button
                  key={cat.id}
                  type="button"
                  data-active={active ? 'true' : 'false'}
                  onClick={() => {
                    playClickTick();
                    setCategory(cat.id);
                  }}
                  className="kk-morph-nav px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  style={{
                    background: active ? 'var(--kk-primary-grad)' : 'var(--kk-surface)',
                    color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                    border: `1px solid ${active ? 'transparent' : 'var(--kk-border)'}`,
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {activeFocusedShop && !isSearching && (
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full"
                style={{
                  backgroundColor: 'var(--kk-primary-soft)',
                  color: 'var(--kk-primary)',
                }}
              >
                <Store size={13} aria-hidden="true" />
                <span>{pickText(activeFocusedShop.name_i18n, lang)}</span>
              </span>
              {selectedShopId && !cartShopId && (
                <button
                  type="button"
                  onClick={() => {
                    playClickTick();
                    onClearShopFilter();
                  }}
                  className="inline-flex items-center gap-1 underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  style={{ color: 'var(--kk-ink-muted)' }}
                >
                  <span>{dict.allShops}</span>
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Restricted Item Guardrail Notice */}
        {searchOutcome.blockedRestricted && (
          <div
            className="p-5 rounded-2xl flex items-start gap-3"
            style={{
              backgroundColor: 'var(--kk-status-red-soft)',
              color: 'var(--kk-status-red)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <ShieldAlert size={20} className="shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold">{dict.restrictedWarning}</p>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-xs font-semibold underline underline-offset-4 cursor-pointer"
              >
                {dict.clearSearch}
              </button>
            </div>
          </div>
        )}

        {/* Smart Top-3 Fuzzy Fallback Banner */}
        {searchOutcome.usedFallback && !searchOutcome.blockedRestricted && (
          <p
            className="text-sm font-medium px-4 py-3 rounded-xl"
            style={{
              backgroundColor: 'var(--kk-accent-soft)',
              color: 'var(--kk-accent-ink)',
            }}
          >
            {dict.fuzzyFallbackNote}
          </p>
        )}

        {/* Main Ad-Free Product Grid */}
        {!searchOutcome.blockedRestricted && (
          <section data-coach="catalog-grid" className="space-y-4">
            <div className="flex items-baseline justify-between gap-4 px-0.5">
              <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
                <PosterHeading text={category === 'combos' ? dict.combosTitle : dict.catalogTitle} />
              </h2>
              <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                {regularProducts.length} items
              </span>
            </div>

            {renderProductCollection(regularProducts)}
          </section>
        )}
      </div>
    ),
  };

  return (
    <div className="space-y-5 sm:space-y-8">
      {layout.home_banner_note.trim() && (
        <div
          className="px-4 py-3 rounded-2xl flex items-center gap-2.5 text-xs sm:text-sm font-medium"
          style={{
            backgroundColor: 'var(--kk-primary-soft)',
            color: 'var(--kk-primary)',
            border: '1px solid var(--kk-border)',
          }}
        >
          <Sparkles size={16} className="shrink-0" aria-hidden="true" />
          <span>{layout.home_banner_note.trim()}</span>
        </div>
      )}

      {hasOrderedBefore && !isSearching && ((!reorderDismissed && lastOrder && onReorderLast) || favoriteProducts.length > 0) && (
        <section
          aria-label="Quick reorder and saved grocery list"
          className="space-y-4"
        >
          {!reorderDismissed && lastOrder && onReorderLast && (
            <div
              data-testid="home-reorder-card"
              className="relative p-4 pe-12 rounded-2xl flex flex-wrap items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                boxShadow: 'var(--kk-shadow-card-rest)',
              }}
            >
              <button
                type="button"
                aria-label="Hide reorder card from home screen"
                title="Hide from home screen (still in Orders tab)"
                onClick={handleDismissReorderCard}
                className="absolute top-2 end-2 min-w-[40px] min-h-[40px] rounded-full inline-flex items-center justify-center cursor-pointer transition-colors hover:bg-black/5 active:scale-95 kk-morph-btn"
                style={{ color: 'var(--kk-ink-subtle)' }}
              >
                <X size={16} aria-hidden="true" />
              </button>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-[11px] font-semibold" style={{ color: 'var(--kk-primary)' }}>
                  Reorder Last Order
                </p>
                <p className="text-sm font-bold truncate" style={{ color: 'var(--kk-ink)' }}>
                  <span dir="ltr">{lastOrder.order_code}</span> · {lastOrder.items.length}{' '}
                  {lastOrder.items.length === 1 ? 'item' : 'items'} ·{' '}
                  <span dir="ltr" className="tabular-nums">{formatINR(lastOrder.total_inr)}</span>
                </p>
                <p className="text-xs truncate" style={{ color: 'var(--kk-ink-muted)' }}>
                  {lastOrder.items
                    .slice(0, 3)
                    .map((i) => `${i.qty}× ${i.title_snapshot}`)
                    .join(', ')}
                  {lastOrder.items.length > 3 ? ` +${lastOrder.items.length - 3} more` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  onReorderLast();
                }}
                className="inline-flex items-center gap-1.5 px-4 min-h-[44px] py-2.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 kk-morph-btn"
                style={{
                  backgroundColor: 'var(--kk-primary)',
                  color: 'var(--kk-primary-contrast)',
                }}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reorder</span>
              </button>
            </div>
          )}

          {favoriteProducts.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base sm:text-lg font-bold flex items-center gap-1.5" style={{ color: 'var(--kk-ink)' }}>
                  <Heart size={16} fill="#B91C1C" color="#B91C1C" aria-hidden="true" />
                  <span>Saved Grocery List</span>
                </h2>
                <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                  {favoriteProducts.length} saved
                </span>
              </div>
              <div className="flex gap-3 overflow-x-auto kk-no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0 pb-1">
                {favoriteProducts.map((prod) => {
                  const title = pickText(prod.name_i18n, lang);
                  const shop = shops.find((s) => s.id === prod.shop_id);
                  const unavailable = !prod.in_stock || (shop ? !isShopCurrentlyOpen(shop) : false);
                  return (
                    <div
                      key={prod.id}
                      className="shrink-0 w-[160px] p-2.5 rounded-2xl flex flex-col gap-2"
                      style={{
                        backgroundColor: 'var(--kk-surface)',
                        border: '1px solid var(--kk-border)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => onInspect(prod)}
                          className="text-start min-w-0 cursor-pointer"
                        >
                          <p className="text-xs font-semibold line-clamp-1" style={{ color: 'var(--kk-ink)' }}>
                            {title}
                          </p>
                          <p dir="ltr" className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                            {formatINR(prod.price_inr)}
                          </p>
                        </button>
                        {onToggleFavorite && (
                          <button
                            type="button"
                            onClick={() => onToggleFavorite(prod)}
                            aria-label={`Remove ${title} from saved list`}
                            className="p-1 cursor-pointer shrink-0"
                            style={{ color: '#B91C1C' }}
                          >
                            <Heart size={13} fill="#B91C1C" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {unavailable ? (
                        <span className="text-[10px] font-medium" style={{ color: 'var(--kk-status-red)' }}>
                          {!prod.in_stock ? dict.outOfStock : dict.shopClosed}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            onAdd(prod);
                          }}
                          className="w-full py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                          style={{
                            backgroundColor: 'var(--kk-primary-soft)',
                            color: 'var(--kk-primary)',
                          }}
                        >
                          + {dict.addBtn}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {layout.home_sections
        .filter((sec) => sec.visible)
        .map((sec) => sectionRenderers[sec.id]())}
    </div>
  );
}
