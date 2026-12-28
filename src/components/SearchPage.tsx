import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Mic,
  MicOff,
  Minus,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBasket,
  Sparkles,
  Store,
  TrendingUp,
  X,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import { resolveAssetUrl } from '../lib/imageUpload';
import {
  formatShopHours,
  getCategoryLabel,
  isShopCurrentlyOpen,
  normalizeCategories,
  normalizeLayoutConfig,
  smartSearchProducts,
} from '../lib/economics';
import { getVerifiedProductDiscount } from '../lib/discount';
import {
  getRelatedInStockProducts,
  isProductAvailableForBrowsing,
  partitionSearchResultsByStock,
} from '../lib/stock';
import { LANGUAGE_OPTIONS, formatINR, pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { ProductCard } from './ProductCard';
import type {
  CartEntry,
  CategoryItem,
  Language,
  LayoutConfig,
  Shop,
  ShopProduct,
} from '../types/schema';

interface SearchPageProps {
  products: ShopProduct[];
  shops: Shop[];
  cart: CartEntry[];
  lang: Language;
  dict: Dictionary;
  layout?: LayoutConfig;
  categories?: CategoryItem[];
  onAdd: (product: ShopProduct) => void;
  onDecrement: (product: ShopProduct) => void;
  onInspect: (product: ShopProduct) => void;
  onSelectShopOnHome: (shopId: string) => void;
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
  dairy: 'Morning Pure',
  staples: 'Daily Pantry',
  spices: 'Aromatic',
  breakfast: 'Hot & Easy',
  combos: 'Best Value',
};

const TRENDING_TERMS: string[] = [
  'Milk',
  'Tomatoes',
  'Rice',
  'Idli Batter',
  'Eggs',
  'Turmeric',
  'Onions',
];

function QtyMorphPill({
  qty,
  title,
  addLabel,
  compact = false,
  onAdd,
  onDecrement,
}: {
  qty: number;
  title: string;
  addLabel: string;
  compact?: boolean;
  onAdd: () => void;
  onDecrement: () => void;
}) {
  if (qty === 0) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          playClickTick();
          onAdd();
        }}
        aria-label={`Add ${title} to basket`}
        className={`inline-flex items-center justify-center gap-1 font-semibold cursor-pointer whitespace-nowrap shrink-0 kk-morph-btn ${
          compact ? 'h-8 px-3 text-[11px]' : 'h-9 px-3.5 text-xs'
        }`}
        style={{
          backgroundColor: 'var(--kk-primary)',
          color: 'var(--kk-primary-contrast)',
        }}
      >
        <Plus size={compact ? 12 : 14} aria-hidden="true" />
        <span>{addLabel}</span>
      </button>
    );
  }

  return (
    <div
      key={`sp-pill-${qty}`}
      data-active="true"
      onClick={(e) => e.stopPropagation()}
      className={`kk-qty-stepper inline-flex items-center justify-between rounded-full overflow-hidden shrink-0 ${
        compact ? 'h-8 min-w-[78px]' : 'h-9 min-w-[92px]'
      }`}
      style={{
        background: 'var(--kk-primary-grad)',
        color: 'var(--kk-primary-contrast)',
      }}
    >
      <button
        type="button"
        onClick={() => {
          playClickTick();
          onDecrement();
        }}
        aria-label={`Decrease quantity of ${title}`}
        className={`${compact ? 'w-7' : 'w-8'} h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast`}
      >
        <Minus size={13} aria-hidden="true" />
      </button>
      <span key={`sp-q-${qty}`} dir="ltr" className="kk-num-bump text-xs font-bold tabular-nums">
        {qty}
      </span>
      <button
        type="button"
        onClick={() => {
          playClickTick();
          onAdd();
        }}
        aria-label={`Increase quantity of ${title}`}
        className={`${compact ? 'w-7' : 'w-8'} h-full flex items-center justify-center cursor-pointer active:scale-90 morph-fast`}
      >
        <Plus size={13} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Full-page e-commerce Search & Discover experience.
 * Sticky header with top search bar & embedded voice microphone button.
 * Before searching, presents varied-size recommendation sections (featured hero combo,
 * category photo tiles, horizontal popular shelf, compact quick-restocks, and
 * categorized bento blocks). While searching, returns live matches across all Complex 1–3 stores.
 */
export function SearchPage({
  products,
  shops,
  cart,
  lang,
  dict,
  layout,
  categories,
  onAdd,
  onDecrement,
  onInspect,
  onSelectShopOnHome,
}: SearchPageProps) {
  const effectiveLayout = useMemo(() => normalizeLayoutConfig(layout), [layout]);
  const searchGridClass =
    effectiveLayout.mobile_grid === 'four_col'
      ? 'grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-5 gap-1.5 sm:gap-3.5'
      : effectiveLayout.mobile_grid === 'two_col'
        ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
        : 'grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3.5';
  const searchCardDensity: 'compact' | 'mini' =
    effectiveLayout.mobile_grid === 'two_col' ? 'compact' : 'mini';
  const categoryItems = useMemo(() => normalizeCategories(categories), [categories]);
  const activeLangOpt = useMemo(
    () => LANGUAGE_OPTIONS.find((l) => l.code === lang) || LANGUAGE_OPTIONS[0],
    [lang]
  );
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!query.trim()) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(query), 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  const qtyFor = (id: string) => cart.find((c) => c.product_id === id)?.qty ?? 0;
  const shopFor = (shopId: string) => shops.find((s) => s.id === shopId);

  const hasTextQuery = debouncedQuery.trim().length > 0;
  const isFiltering = hasTextQuery || selectedCategory !== null;
  const searchOutcome = useMemo(
    () => smartSearchProducts(products, debouncedQuery, lang),
    [products, debouncedQuery, lang]
  );

  const { filteredProducts, unavailableSearchMatches } = useMemo(() => {
    if (hasTextQuery) {
      const partitioned = partitionSearchResultsByStock(searchOutcome.products);
      return {
        filteredProducts: partitioned.inStock,
        unavailableSearchMatches: partitioned.outOfStock,
      };
    }
    if (selectedCategory) {
      return {
        filteredProducts: products.filter(
          (p) => p.category === selectedCategory && isProductAvailableForBrowsing(p)
        ),
        unavailableSearchMatches: [] as ShopProduct[],
      };
    }
    return {
      filteredProducts: [] as ShopProduct[],
      unavailableSearchMatches: [] as ShopProduct[],
    };
  }, [hasTextQuery, selectedCategory, searchOutcome.products, products]);

  // Curated recommendation tiers before searching (in-stock & open shops only)
  const availableProducts = useMemo(
    () =>
      products.filter((p) => {
        const shop = shopFor(p.shop_id);
        return isProductAvailableForBrowsing(p) && (shop ? isShopCurrentlyOpen(shop) : true);
      }),
    [products, shops]
  );

  const relatedSearchProducts = useMemo(() => {
    if (!isFiltering) return [];
    const exclude = new Set<string>([
      ...filteredProducts.map((p) => p.id),
      ...unavailableSearchMatches.map((p) => p.id),
    ]);
    const seeds = [...filteredProducts, ...unavailableSearchMatches];
    return getRelatedInStockProducts(availableProducts, seeds, exclude, 8);
  }, [isFiltering, availableProducts, filteredProducts, unavailableSearchMatches]);

  const featuredCombo = useMemo(
    () =>
      availableProducts.find((p) => p.is_combo && p.id === 'p-combo-daily') ||
      availableProducts.find((p) => p.is_combo) ||
      availableProducts[0],
    [availableProducts]
  );

  const popularShelf = useMemo(() => {
    const preferredIds = ['p-milk', 'p-tomato', 'p-eggs', 'p-rice', 'p-batter', 'p-turmeric', 'p-curd', 'p-bread'];
    const picked = preferredIds
      .map((id) => availableProducts.find((p) => p.id === id))
      .filter((p): p is ShopProduct => Boolean(p));
    return picked.length >= 4 ? picked : availableProducts.slice(0, 8);
  }, [availableProducts]);

  const quickRestocks = useMemo(() => {
    const preferredIds = ['p-onions', 'p-coriander', 'p-butter', 'p-okra', 'p-toordal', 'p-chili'];
    const picked = preferredIds
      .map((id) => availableProducts.find((p) => p.id === id))
      .filter((p): p is ShopProduct => Boolean(p));
    return picked.length >= 4 ? picked : availableProducts.slice(0, 6);
  }, [availableProducts]);

  const categorizedSections = useMemo(
    () =>
      (
        [
          { id: 'combos' as const, title: 'Value Combos & Bundles' },
          { id: 'vegetables' as const, title: 'Fresh Vegetables' },
          { id: 'dairy' as const, title: 'Dairy & Morning Essentials' },
          { id: 'staples' as const, title: 'Staples, Rice & Spices' },
        ] as const
      )
        .map((sec) => {
          const items =
            sec.id === 'staples'
              ? availableProducts.filter((p) => p.category === 'staples' || p.category === 'spices')
              : sec.id === 'dairy'
                ? availableProducts.filter(
                    (p) => p.category === 'dairy' || p.category === 'breakfast'
                  )
                : availableProducts.filter((p) => p.category === sec.id);
          return { ...sec, items };
        })
        .filter((sec) => sec.items.length > 0),
    [availableProducts]
  );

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
          setSelectedCategory(null);
          setQuery(transcript);
        }
      };
      recognition.onerror = () => {
        setListening(false);
        setVoiceNotice(dict.voiceUnsupported);
      };
      recognition.onend = () => setListening(false);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceNotice(dict.voiceUnsupported);
    }
  };

  const clearFilters = () => {
    playClickTick();
    setQuery('');
    setSelectedCategory(null);
    setVoiceNotice(null);
  };

  const openShopsCount = shops.filter((s) => isShopCurrentlyOpen(s) && s.is_approved).length;

  return (
    <div className="kk-page-enter space-y-6">
      {/* Top Sticky Search Header with Embedded Voice Button */}
      <section
        aria-label="Search bar and quick categories"
        className="sticky top-[64px] z-30 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-3 pb-4 space-y-3 kk-glass-canvas"
      >
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
              Search &amp; <span className="kk-poster-word">Discover</span>
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
              <span dir="ltr">{openShopsCount}</span> open neighborhood shops across Complex 1–3
            </p>
          </div>
          {isFiltering && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-semibold underline underline-offset-4 cursor-pointer shrink-0 pb-0.5"
              style={{ color: 'var(--kk-primary)' }}
            >
              Reset
            </button>
          )}
        </div>

        {/* Search Input with Voice Button INSIDE the bar */}
        <div
          className="relative flex items-center rounded-2xl overflow-hidden transition-shadow"
          style={{
            backgroundColor: 'var(--kk-surface)',
            border: `1.5px solid ${listening ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
            boxShadow: listening
              ? '0 0 0 3px var(--kk-primary-soft)'
              : '0 4px 16px rgba(33, 29, 24, 0.06)',
          }}
        >
          <Search
            size={18}
            aria-hidden="true"
            className="absolute start-3.5 pointer-events-none"
            style={{ color: 'var(--kk-primary)' }}
          />
          <input
            ref={inputRef}
            id="page-search-input"
            type="search"
            value={query}
            onChange={(e) => {
              setVoiceNotice(null);
              if (e.target.value.trim()) setSelectedCategory(null);
              setQuery(e.target.value);
            }}
            placeholder={dict.searchPlaceholder}
            className="w-full h-12 ps-11 pe-20 text-sm bg-transparent border-0 outline-none focus:outline-none"
            style={{ color: 'var(--kk-ink)' }}
          />

          <div className="absolute end-1.5 flex items-center gap-0.5">
            {query && (
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label={dict.clearSearch}
                className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--kk-ink-subtle)' }}
              >
                <X size={15} />
              </button>
            )}
            <button
              type="button"
              onClick={handleVoiceSearch}
              aria-label={dict.voiceSearch}
              className="w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer kk-morph-btn"
              style={{
                backgroundColor: listening ? 'var(--kk-primary)' : 'var(--kk-primary-soft)',
                color: listening ? 'var(--kk-primary-contrast)' : 'var(--kk-primary)',
              }}
            >
              {listening ? <MicOff size={17} /> : <Mic size={17} />}
            </button>
          </div>
        </div>

        {/* Listening / Voice Feedback */}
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

        {/* Trending Quick Search Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto kk-no-scrollbar pb-0.5">
          <span
            className="inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 pe-1"
            style={{ color: 'var(--kk-ink-subtle)' }}
          >
            <TrendingUp size={12} aria-hidden="true" />
            <span>Try</span>
          </span>
          {TRENDING_TERMS.map((term) => {
            const active = query.trim().toLowerCase() === term.toLowerCase();
            return (
              <button
                key={term}
                type="button"
                onClick={() => {
                  playClickTick();
                  setSelectedCategory(null);
                  setQuery(active ? '' : term);
                }}
                className="px-3 py-1 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 kk-morph-chip"
                style={{
                  backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                  color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                  border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                {term}
              </button>
            );
          })}
        </div>
      </section>

      {/* FILTERED / LIVE SEARCH RESULTS STATE */}
      {isFiltering ? (
        <section className="space-y-4" aria-label="Search results">
          {!searchOutcome.blockedRestricted && filteredProducts.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold" style={{ color: 'var(--kk-ink)' }}>
                {query.trim()
                  ? `Results for "${query.trim()}"`
                  : selectedCategory
                    ? getCategoryLabel(selectedCategory, categoryItems, dict.categories)
                    : 'Results'}
              </h2>
              <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                {filteredProducts.length} {filteredProducts.length === 1 ? 'item' : 'items'}
              </span>
            </div>
          )}

          {searchOutcome.blockedRestricted ? (
            <div
              className="p-5 rounded-2xl flex items-start gap-3"
              style={{
                backgroundColor: 'var(--kk-status-red-soft)',
                color: 'var(--kk-status-red)',
                border: '1px solid var(--kk-status-red)',
              }}
            >
              <ShieldAlert size={20} className="shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-2">
                <p className="text-sm font-semibold leading-relaxed">{dict.restrictedWarning}</p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-semibold underline underline-offset-4 cursor-pointer"
                >
                  Back to recommendations
                </button>
              </div>
            </div>
          ) : (
            <>
              {searchOutcome.usedFallback && (
                <p
                  className="text-xs font-medium px-3.5 py-2.5 rounded-xl"
                  style={{
                    backgroundColor: 'var(--kk-primary-soft)',
                    color: 'var(--kk-accent-ink)',
                  }}
                >
                  {dict.fuzzyFallbackNote}
                </p>
              )}

              <div className="space-y-6">
                {filteredProducts.length > 0 && (
                  <div className={searchGridClass}>
                    {filteredProducts.map((prod) => (
                      <ProductCard
                        key={prod.id}
                        density={searchCardDensity}
                        product={prod}
                        shop={shopFor(prod.shop_id)}
                        lang={lang}
                        dict={dict}
                        qty={qtyFor(prod.id)}
                        onAdd={onAdd}
                        onDecrement={onDecrement}
                        onInspect={onInspect}
                      />
                    ))}
                  </div>
                )}

                {hasTextQuery && unavailableSearchMatches.length > 0 && (
                  <section
                    aria-label="Currently unavailable"
                    className={`space-y-3 ${filteredProducts.length > 0 ? 'pt-4' : ''}`}
                    style={filteredProducts.length > 0 ? { borderTop: '1px solid var(--kk-border)' } : undefined}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold" style={{ color: 'var(--kk-ink-muted)' }}>
                        Currently unavailable
                      </h3>
                      <span className="text-[11px] tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                        {unavailableSearchMatches.length}
                      </span>
                    </div>
                    <div className={`${searchGridClass} opacity-80`}>
                      {unavailableSearchMatches.map((prod) => (
                        <ProductCard
                          key={prod.id}
                          density={searchCardDensity}
                          product={prod}
                          shop={shopFor(prod.shop_id)}
                          lang={lang}
                          dict={dict}
                          qty={qtyFor(prod.id)}
                          onAdd={onAdd}
                          onDecrement={onDecrement}
                          onInspect={onInspect}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {relatedSearchProducts.length > 0 && (
                  <section
                    aria-label="Related items"
                    className={`space-y-3 ${filteredProducts.length > 0 || unavailableSearchMatches.length > 0 ? 'pt-4' : ''}`}
                    style={
                      filteredProducts.length > 0 || unavailableSearchMatches.length > 0
                        ? { borderTop: '1px solid var(--kk-border)' }
                        : undefined
                    }
                  >
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
                      {filteredProducts.length === 0 ? 'Similar items' : 'You might also like'}
                    </h3>
                    <div className={searchGridClass}>
                      {relatedSearchProducts.map((prod) => (
                        <ProductCard
                          key={prod.id}
                          density={searchCardDensity}
                          product={prod}
                          shop={shopFor(prod.shop_id)}
                          lang={lang}
                          dict={dict}
                          qty={qtyFor(prod.id)}
                          onAdd={onAdd}
                          onDecrement={onDecrement}
                          onInspect={onInspect}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </>
          )}
        </section>
      ) : !effectiveLayout.show_search_recommendations ? (
        <section className="space-y-4" aria-label="Browse all open items">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold" style={{ color: 'var(--kk-ink)' }}>
              All Open Items
            </h2>
            <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
              {availableProducts.length} items
            </span>
          </div>
          <div className={searchGridClass}>
            {availableProducts.map((prod) => (
              <ProductCard
                key={prod.id}
                density={searchCardDensity}
                product={prod}
                shop={shopFor(prod.shop_id)}
                lang={lang}
                dict={dict}
                qty={qtyFor(prod.id)}
                onAdd={onAdd}
                onDecrement={onDecrement}
                onInspect={onInspect}
              />
            ))}
          </div>
        </section>
      ) : effectiveLayout.search_layout === 'list' ? (
        <div className="space-y-6">
          <section className="space-y-3" aria-label="Quick browse list">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
                Quick Browse Across Open Shops
              </h2>
              <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                {availableProducts.length} items
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {availableProducts.map((prod) => {
                const shop = shopFor(prod.shop_id);
                const title = pickText(prod.name_i18n, lang);
                return (
                  <div
                    key={prod.id}
                    className="p-2.5 kk-morph-card flex items-center gap-3"
                    style={{
                      backgroundColor: 'var(--kk-surface)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onInspect(prod);
                      }}
                      className="w-14 h-14 rounded-xl overflow-hidden shrink-0 cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                    >
                      <img
                        src={resolveAssetUrl(prod.thumb_url) || resolveAssetUrl(IMAGES.hero)}
                        alt={title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onInspect(prod);
                      }}
                      className="flex-1 min-w-0 text-start cursor-pointer"
                    >
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                        {title}
                      </p>
                      <div className="flex flex-wrap items-baseline gap-1.5 text-xs tabular-nums">
                        <span dir="ltr" className="font-bold" style={{ color: 'var(--kk-ink)' }}>
                          {formatINR(prod.price_inr)}
                        </span>
                        {(() => {
                          const verifiedDiscount = getVerifiedProductDiscount(prod);
                          if (!verifiedDiscount) return null;
                          return (
                            <>
                              <span dir="ltr" className="text-[10px] line-through" style={{ color: 'var(--kk-ink-subtle)' }}>
                                {formatINR(verifiedDiscount.mrpInr)}
                              </span>
                              <span dir="ltr" className="text-[10px] font-bold" style={{ color: 'var(--kk-status-green)' }}>
                                {verifiedDiscount.discountPct}% off
                              </span>
                            </>
                          );
                        })()}
                        <span className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                          {prod.unit_label}
                        </span>
                      </div>
                    </button>
                    <QtyMorphPill
                      compact
                      qty={qtyFor(prod.id)}
                      title={title}
                      addLabel={dict.addBtn}
                      onAdd={() => onAdd(prod)}
                      onDecrement={() => onDecrement(prod)}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : effectiveLayout.search_layout === 'grid' ? (
        <div className="space-y-6">
          <section className="space-y-3" aria-label="Browse by category">
            <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
              Shop by Category
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 sm:gap-3">
              {categoryItems.map((tile) => {
                const label = getCategoryLabel(tile.id, categoryItems, dict.categories);
                const img = tile.image || CATEGORY_IMAGE_MAP[tile.id] || IMAGES.hero;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      setQuery('');
                      setSelectedCategory(tile.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="group relative aspect-[4/4.3] rounded-2xl overflow-hidden text-start cursor-pointer kk-morph-card"
                    style={{
                      backgroundColor: 'var(--kk-surface-muted)',
                      border: '1px solid var(--kk-border)',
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
                          'linear-gradient(180deg, rgba(36, 23, 16, 0.04) 30%, rgba(28, 17, 11, 0.80) 100%)',
                      }}
                    />
                    <div className="absolute inset-x-2 bottom-2 text-start">
                      <p className="text-xs font-bold leading-tight truncate" style={{ color: '#FFFFFF' }}>
                        {label}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3" aria-label="Recommended grid">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
                Recommended Items
              </h2>
              <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                {availableProducts.length} items
              </span>
            </div>
            <div className={searchGridClass}>
              {availableProducts.map((prod) => (
                <ProductCard
                  key={prod.id}
                  density={searchCardDensity}
                  product={prod}
                  shop={shopFor(prod.shop_id)}
                  lang={lang}
                  dict={dict}
                  qty={qtyFor(prod.id)}
                  onAdd={onAdd}
                  onDecrement={onDecrement}
                  onInspect={onInspect}
                />
              ))}
            </div>
          </section>
        </div>
      ) : (
        /* PRE-SEARCH E-COMMERCE RECOMMENDATIONS (Varied Card Sizes & Categories - Bento) */
        <div className="space-y-8">
          {/* 1. Large Featured Combo Spotlight Card */}
          {featuredCombo && (() => {
            const title = pickText(featuredCombo.name_i18n, lang);
            return (
              <section aria-label="Featured pick">
                <div
                  className="kk-morph-card overflow-hidden grid grid-cols-1 sm:grid-cols-5"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    border: '1px solid var(--kk-border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      onInspect(featuredCombo);
                    }}
                    className="sm:col-span-2 relative aspect-[16/10] sm:aspect-auto w-full overflow-hidden cursor-pointer block"
                    style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                  >
                    <img
                      src={resolveAssetUrl(featuredCombo.thumb_url) || resolveAssetUrl(IMAGES.hero)}
                      alt={title}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </button>

                  <div className="sm:col-span-3 p-4 sm:p-5 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold"
                        style={{ color: 'var(--kk-primary)' }}
                      >
                        <Sparkles size={13} aria-hidden="true" />
                        <span>Today&apos;s Top Pick</span>
                      </div>
                      <h2
                        className="text-lg sm:text-xl font-bold leading-snug cursor-pointer hover:underline underline-offset-2"
                        style={{ color: 'var(--kk-ink)' }}
                        onClick={() => {
                          playClickTick();
                          onInspect(featuredCombo);
                        }}
                      >
                        {title}
                      </h2>
                      <p className="text-xs leading-relaxed line-clamp-2" style={{ color: 'var(--kk-ink-muted)' }}>
                        {featuredCombo.is_combo && featuredCombo.combo_items.length > 0
                          ? featuredCombo.combo_items.map((c) => c.title).join(' · ')
                          : featuredCombo.unit_label}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span
                          dir="ltr"
                          className="text-xl font-bold tabular-nums"
                          style={{ color: 'var(--kk-ink)' }}
                        >
                          {formatINR(featuredCombo.price_inr)}
                        </span>
                        {(() => {
                          const verifiedDiscount = getVerifiedProductDiscount(featuredCombo);
                          if (!verifiedDiscount) return null;
                          return (
                            <>
                              <span dir="ltr" className="text-xs line-through tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                                {formatINR(verifiedDiscount.mrpInr)}
                              </span>
                              <span dir="ltr" className="text-xs font-bold tabular-nums" style={{ color: 'var(--kk-status-green)' }}>
                                {verifiedDiscount.discountPct}% off
                              </span>
                            </>
                          );
                        })()}
                      </div>
                      <QtyMorphPill
                        qty={qtyFor(featuredCombo.id)}
                        title={title}
                        addLabel={dict.addBtn}
                        onAdd={() => onAdd(featuredCombo)}
                        onDecrement={() => onDecrement(featuredCombo)}
                      />
                    </div>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* 2. Visual Category Photo Tiles (Browse by Category) */}
          <section className="space-y-3" aria-label="Browse by category">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
                Shop by Category
              </h2>
              <span className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                Tap to explore
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 sm:gap-3">
              {categoryItems.map((tile) => {
                const label = getCategoryLabel(tile.id, categoryItems, dict.categories);
                const img = tile.image || CATEGORY_IMAGE_MAP[tile.id] || IMAGES.hero;
                const hint = CATEGORY_HINT_MAP[tile.id] || 'Explore';
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      setQuery('');
                      setSelectedCategory(tile.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="group relative aspect-[4/4.3] rounded-2xl overflow-hidden text-start cursor-pointer kk-morph-card"
                    style={{
                      backgroundColor: 'var(--kk-surface-muted)',
                      border: '1px solid var(--kk-border)',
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
                          'linear-gradient(180deg, rgba(36, 23, 16, 0.04) 30%, rgba(28, 17, 11, 0.80) 100%)',
                      }}
                    />
                    <div className="absolute inset-x-2 bottom-2 text-start">
                      <p
                        className="text-xs font-bold leading-tight truncate"
                        style={{ color: '#FFFFFF' }}
                      >
                        {label}
                      </p>
                      <p className="text-[10px] leading-tight truncate" style={{ color: 'rgba(255,255,255,0.86)' }}>
                        {hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Medium Horizontal Carousel ("Popular in Kollur") */}
          <section className="space-y-3" aria-label="Popular items">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
                Popular in Kollur
              </h2>
              <span className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                Swipe for more
              </span>
            </div>

            <div className="flex gap-3 overflow-x-auto kk-no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0 pb-1 snap-x">
              {popularShelf.map((prod) => {
                const title = pickText(prod.name_i18n, lang);
                return (
                  <article
                    key={prod.id}
                    className="snap-start shrink-0 w-[158px] sm:w-[178px] kk-morph-card flex flex-col overflow-hidden"
                    style={{
                      backgroundColor: 'var(--kk-surface)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onInspect(prod);
                      }}
                      className="relative aspect-[4/3] w-full overflow-hidden cursor-pointer block"
                      style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                    >
                      {prod.thumb_url ? (
                        <img
                          src={resolveAssetUrl(prod.thumb_url)}
                          alt={title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ShoppingBasket size={22} style={{ color: 'var(--kk-primary)' }} />
                        </div>
                      )}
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
                      <p className="text-[10px]" style={{ color: 'var(--kk-ink-muted)' }}>
                        {prod.unit_label}
                      </p>
                      <div className="mt-auto pt-1 flex items-center justify-between gap-1.5">
                        <div className="min-w-0 flex flex-wrap items-baseline gap-1">
                          <span dir="ltr" className="text-xs font-bold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                            {formatINR(prod.price_inr)}
                          </span>
                          {(() => {
                            const verifiedDiscount = getVerifiedProductDiscount(prod);
                            if (!verifiedDiscount) return null;
                            return (
                              <>
                                <span dir="ltr" className="text-[10px] line-through tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                                  {formatINR(verifiedDiscount.mrpInr)}
                                </span>
                                <span dir="ltr" className="text-[10px] font-bold tabular-nums" style={{ color: 'var(--kk-status-green)' }}>
                                  {verifiedDiscount.discountPct}% off
                                </span>
                              </>
                            );
                          })()}
                        </div>
                        <QtyMorphPill
                          compact
                          qty={qtyFor(prod.id)}
                          title={title}
                          addLabel={dict.addBtn}
                          onAdd={() => onAdd(prod)}
                          onDecrement={() => onDecrement(prod)}
                        />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* 4. Compact Horizontal Row Cards ("Quick Daily Restocks") */}
          <section className="space-y-3" aria-label="Quick daily restocks">
            <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
              Quick Daily Restocks
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {quickRestocks.map((prod) => {
                const shop = shopFor(prod.shop_id);
                const title = pickText(prod.name_i18n, lang);
                return (
                  <div
                    key={prod.id}
                    className="p-2.5 kk-morph-card flex items-center gap-3"
                    style={{
                      backgroundColor: 'var(--kk-surface)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onInspect(prod);
                      }}
                      className="w-14 h-14 rounded-xl overflow-hidden shrink-0 cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                    >
                      <img
                        src={resolveAssetUrl(prod.thumb_url) || resolveAssetUrl(IMAGES.hero)}
                        alt={title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onInspect(prod);
                      }}
                      className="flex-1 min-w-0 text-start cursor-pointer"
                    >
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                        {title}
                      </p>
                      <div className="flex flex-wrap items-baseline gap-1.5 text-xs tabular-nums">
                        <span dir="ltr" className="font-bold" style={{ color: 'var(--kk-ink)' }}>
                          {formatINR(prod.price_inr)}
                        </span>
                        {(() => {
                          const verifiedDiscount = getVerifiedProductDiscount(prod);
                          if (!verifiedDiscount) return null;
                          return (
                            <>
                              <span dir="ltr" className="text-[10px] line-through" style={{ color: 'var(--kk-ink-subtle)' }}>
                                {formatINR(verifiedDiscount.mrpInr)}
                              </span>
                              <span dir="ltr" className="text-[10px] font-bold" style={{ color: 'var(--kk-status-green)' }}>
                                {verifiedDiscount.discountPct}% off
                              </span>
                            </>
                          );
                        })()}
                        <span className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                          {prod.unit_label}
                        </span>
                      </div>
                    </button>
                    <QtyMorphPill
                      compact
                      qty={qtyFor(prod.id)}
                      title={title}
                      addLabel={dict.addBtn}
                      onAdd={() => onAdd(prod)}
                      onDecrement={() => onDecrement(prod)}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          {/* 5. Categorized Varied-Size Bento Sections */}
          {categorizedSections.map((section) => {
            const [heroItem, ...restItems] = section.items;
            const visibleRest = restItems.slice(0, 4);
            return (
              <section key={section.id} className="space-y-3" aria-label={section.title}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
                      {section.title}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      setQuery('');
                      setSelectedCategory(section.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold cursor-pointer shrink-0"
                    style={{ color: 'var(--kk-primary)' }}
                  >
                    <span>See all</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                </div>

                {/* Alternating bento: Wide featured card + 2-column compact cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {heroItem && (() => {
                    const title = pickText(heroItem.name_i18n, lang);
                    return (
                      <article
                        className="col-span-2 kk-morph-card overflow-hidden flex flex-row"
                        style={{
                          backgroundColor: 'var(--kk-surface)',
                          border: '1px solid var(--kk-border)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            onInspect(heroItem);
                          }}
                          className="w-[124px] sm:w-2/5 relative overflow-hidden shrink-0 cursor-pointer block"
                          style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                        >
                          <img
                            src={resolveAssetUrl(heroItem.thumb_url) || resolveAssetUrl(IMAGES.hero)}
                            alt={title}
                            loading="lazy"
                            className="w-full h-full object-cover min-h-[128px]"
                            referrerPolicy="no-referrer"
                          />
                        </button>
                        <div className="flex-1 p-3.5 flex flex-col justify-between gap-2 min-w-0">
                          <div className="space-y-1">
                            <h3
                              className="text-sm sm:text-base font-bold leading-snug line-clamp-2 cursor-pointer"
                              style={{ color: 'var(--kk-ink)' }}
                              onClick={() => {
                                playClickTick();
                                onInspect(heroItem);
                              }}
                            >
                              {title}
                            </h3>
                            <p className="text-[11px] line-clamp-1" style={{ color: 'var(--kk-ink-muted)' }}>
                              {heroItem.unit_label}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              <span dir="ltr" className="text-sm sm:text-base font-bold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                                {formatINR(heroItem.price_inr)}
                              </span>
                              {(() => {
                                const verifiedDiscount = getVerifiedProductDiscount(heroItem);
                                if (!verifiedDiscount) return null;
                                return (
                                  <>
                                    <span dir="ltr" className="text-[11px] line-through tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                                      {formatINR(verifiedDiscount.mrpInr)}
                                    </span>
                                    <span dir="ltr" className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--kk-status-green)' }}>
                                      {verifiedDiscount.discountPct}% off
                                    </span>
                                  </>
                                );
                              })()}
                            </div>
                            <QtyMorphPill
                              compact
                              qty={qtyFor(heroItem.id)}
                              title={title}
                              addLabel={dict.addBtn}
                              onAdd={() => onAdd(heroItem)}
                              onDecrement={() => onDecrement(heroItem)}
                            />
                          </div>
                        </div>
                      </article>
                    );
                  })()}

                  {visibleRest.map((prod) => (
                    <ProductCard
                      key={prod.id}
                      product={prod}
                      shop={shopFor(prod.shop_id)}
                      lang={lang}
                      dict={dict}
                      qty={qtyFor(prod.id)}
                      onAdd={onAdd}
                      onDecrement={onDecrement}
                      onInspect={onInspect}
                    />
                  ))}
                </div>
              </section>
            );
          })}

          {/* 6. Quick Jump to Neighborhood Shops */}
          <section className="space-y-3" aria-label="Open neighborhood shops">
            <h2 className="text-base sm:text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
              Open Shops Right Now
            </h2>
            <div className="flex gap-2.5 overflow-x-auto kk-no-scrollbar -mx-4 sm:mx-0 px-4 sm:px-0 pb-1">
              {shops
                .filter((s) => isShopCurrentlyOpen(s) && s.is_approved)
                .map((shop) => {
                  const hours = formatShopHours(shop);
                  return (
                    <button
                      key={shop.id}
                      type="button"
                      onClick={() => {
                        playClickTick();
                        onSelectShopOnHome(shop.id);
                      }}
                      className="shrink-0 p-3 rounded-2xl text-start flex items-center gap-2.5 cursor-pointer kk-morph-card"
                      style={{
                        backgroundColor: 'var(--kk-surface)',
                        border: '1px solid var(--kk-border)',
                      }}
                    >
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: 'var(--kk-primary-soft)',
                          color: 'var(--kk-primary)',
                        }}
                      >
                        <Store size={17} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                          {pickText(shop.name_i18n, lang)}
                        </p>
                        <p className="text-[10px] truncate" style={{ color: 'var(--kk-ink-subtle)' }}>
                          C{shop.complex_id} · {hours || shop.category}
                        </p>
                      </div>
                    </button>
                  );
                })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
