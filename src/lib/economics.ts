import type {
  CategoryItem,
  ComplexId,
  Coupon,
  DeliverySlot,
  HeroStyleMode,
  HomeLayoutMode,
  HomeOfferPoster,
  HomeOfferProductLink,
  HomeSectionId,
  HomeSectionRule,
  Language,
  LayoutConfig,
  MobileProductGridMode,
  OfferStyleMode,
  OrderItemSnapshot,
  PlatformConfig,
  Shop,
  ShopProduct,
} from '../types/schema';

export const APP_VERSION: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_APP_VERSION) ||
  '1.0.0';

export const DEFAULT_COUPONS: Coupon[] = [
  {
    id: 'cpn-welcome20',
    code: 'WELCOME20',
    discount_type: 'flat',
    value: 20,
    min_order_inr: 149,
    is_active: true,
    label: '₹20 off first order',
  },
];

export const DELIVERY_SLOT_OPTIONS: { id: DeliverySlot; label: string; hint: string }[] = [
  { id: 'now', label: 'Deliver Now', hint: 'Fastest · 20–35 min' },
  { id: 'morning_6_8', label: 'Morning 6–8 AM', hint: 'Fresh start slot' },
  { id: 'midday_12_2', label: 'Midday 12–2 PM', hint: 'Lunchtime drop' },
  { id: 'evening_5_7', label: 'Evening 5–7 PM', hint: 'After-work slot' },
  { id: 'tomorrow_6_8', label: 'Tomorrow 6–8 AM', hint: 'Next morning' },
];

export const DELIVERY_INSTRUCTION_CHIPS: string[] = [
  "Don't ring bell",
  'Leave at door',
  'Call on arrival',
  'Gate pass needed',
];

export const ALL_HOME_SECTION_IDS: HomeSectionId[] = [
  'address_bar',
  'hero',
  'quick_categories',
  'popular_shelf',
  'combos',
  'search_bar',
  'catalog',
];

export const DEFAULT_LAYOUT_CONFIG: LayoutConfig = {
  home_mode: 'smart_ecommerce',
  auto_optimize_home: true,
  mobile_grid: 'three_col',
  card_density: 'comfortable',
  home_sections: ALL_HOME_SECTION_IDS.map((id) => ({ id, visible: true })),
  search_layout: 'bento',
  show_search_recommendations: true,
  map_layout: 'zones',
  home_banner_note: '',
  hero_style: 'classic',
  hero_title: '',
  hero_subtitle: '',
  hero_image_url: '',
  offer_style: 'poster_dock',
  home_offers: [],
};

const VALID_MOBILE_GRIDS: MobileProductGridMode[] = [
  'three_col',
  'four_col',
  'two_col',
  'one_col',
  'list',
];
const VALID_HERO_STYLES: HeroStyleMode[] = ['classic', 'minimal', 'spotlight'];
const VALID_OFFER_STYLES: OfferStyleMode[] = ['poster_dock', 'editorial_cards'];

function normalizeOfferLinks(raw: unknown): HomeOfferProductLink[] {
  if (!Array.isArray(raw)) return [];
  const out: HomeOfferProductLink[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const pid = String((item as { product_id?: unknown }).product_id || '').trim();
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    const side = (item as { side?: unknown }).side === 'right' ? 'right' : 'left';
    out.push({ product_id: pid.slice(0, 80), side });
    if (out.length >= 3) break;
  }
  return out;
}

function normalizeHomeOffers(raw: unknown): HomeOfferPoster[] {
  if (!Array.isArray(raw)) return [];
  const out: HomeOfferPoster[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const title = typeof e.title === 'string' ? e.title.trim().slice(0, 80) : '';
    const posterUrl = typeof e.poster_image_url === 'string' ? e.poster_image_url.trim() : '';
    if (!title && !posterUrl) continue;
    const id =
      typeof e.id === 'string' && e.id.trim()
        ? e.id.trim().slice(0, 64)
        : `offer-${out.length + 1}`;
    out.push({
      id,
      title: title || 'Neighborhood Special',
      ...(typeof e.subtitle === 'string' && e.subtitle.trim()
        ? { subtitle: e.subtitle.trim().slice(0, 120) }
        : {}),
      ...(typeof e.badge === 'string' && e.badge.trim()
        ? { badge: e.badge.trim().slice(0, 32) }
        : {}),
      poster_image_url: posterUrl,
      is_active: e.is_active !== false,
      links: normalizeOfferLinks(e.links),
    });
    if (out.length >= 8) break;
  }
  return out;
}

export function normalizeLayoutConfig(raw?: Partial<LayoutConfig> | null): LayoutConfig {
  const validModes: HomeLayoutMode[] = ['smart_ecommerce', 'editorial', 'compact_express'];
  const home_mode: HomeLayoutMode =
    raw?.home_mode && validModes.includes(raw.home_mode)
      ? raw.home_mode
      : DEFAULT_LAYOUT_CONFIG.home_mode;

  const incomingSections = Array.isArray(raw?.home_sections) ? raw.home_sections : [];
  const seen = new Set<HomeSectionId>();
  const normalizedSections: HomeSectionRule[] = [];

  for (const item of incomingSections) {
    if (item && ALL_HOME_SECTION_IDS.includes(item.id) && !seen.has(item.id)) {
      seen.add(item.id);
      normalizedSections.push({
        id: item.id,
        visible: item.id === 'catalog' ? true : item.visible !== false,
      });
    }
  }
  for (const id of ALL_HOME_SECTION_IDS) {
    if (!seen.has(id)) {
      normalizedSections.push({ id, visible: true });
    }
  }

  return {
    home_mode,
    auto_optimize_home: raw?.auto_optimize_home !== false,
    mobile_grid:
      raw?.mobile_grid && VALID_MOBILE_GRIDS.includes(raw.mobile_grid)
        ? raw.mobile_grid
        : DEFAULT_LAYOUT_CONFIG.mobile_grid,
    card_density:
      raw?.card_density === 'compact' || raw?.card_density === 'comfortable'
        ? raw.card_density
        : DEFAULT_LAYOUT_CONFIG.card_density,
    home_sections: normalizedSections,
    search_layout:
      raw?.search_layout === 'grid' || raw?.search_layout === 'list' || raw?.search_layout === 'bento'
        ? raw.search_layout
        : DEFAULT_LAYOUT_CONFIG.search_layout,
    show_search_recommendations: raw?.show_search_recommendations !== false,
    map_layout:
      raw?.map_layout === 'list' || raw?.map_layout === 'zones'
        ? raw.map_layout
        : DEFAULT_LAYOUT_CONFIG.map_layout,
    home_banner_note:
      typeof raw?.home_banner_note === 'string' ? raw.home_banner_note.slice(0, 140) : '',
    hero_style:
      raw?.hero_style && VALID_HERO_STYLES.includes(raw.hero_style)
        ? raw.hero_style
        : DEFAULT_LAYOUT_CONFIG.hero_style,
    hero_title:
      typeof raw?.hero_title === 'string' ? raw.hero_title.trim().slice(0, 90) : '',
    hero_subtitle:
      typeof raw?.hero_subtitle === 'string' ? raw.hero_subtitle.trim().slice(0, 160) : '',
    hero_image_url:
      typeof raw?.hero_image_url === 'string' ? raw.hero_image_url.trim() : '',
    hero_product_id:
      typeof raw?.hero_product_id === 'string' ? raw.hero_product_id.trim().slice(0, 80) : '',
    offer_style:
      raw?.offer_style && VALID_OFFER_STYLES.includes(raw.offer_style)
        ? raw.offer_style
        : DEFAULT_LAYOUT_CONFIG.offer_style,
    home_offers: normalizeHomeOffers(raw?.home_offers),
  };
}

export const DEFAULT_CONFIG: PlatformConfig = {
  free_delivery_threshold_inr: 299,
  fee_slab_small_inr: 30,
  fee_slab_medium_inr: 40,
  fee_slab_large_inr: 50,
  surcharge_adjacent_inr: 0,
  surcharge_far_inr: 0,
  sla_accept_seconds: 180,
  post_trial_commission_enabled: false,
  default_commission_pct: 4.5,
  min_supported_version: '1.0.0',
  latest_app_version: '1.0.0',
  app_update_url: 'https://github.com/iamtejaa95/Kollur-kart/releases/latest',
  app_update_notes: '',
  max_cod_order_inr: 2000,
  blocked_phones: [],
  rain_surge_enabled: false,
  rain_surge_fee_inr: 10,
  rain_surge_note: 'Light rain / busy hour delivery support fee',
  maintenance_mode: false,
  maintenance_message: 'We are briefly paused for maintenance and will reopen shortly.',
  milk_sub_advance_pct: 25,
  coupons: DEFAULT_COUPONS,
  categories: [
    { id: 'vegetables', label: 'Vegetables' },
    { id: 'dairy', label: 'Dairy' },
    { id: 'staples', label: 'Staples' },
    { id: 'spices', label: 'Spices' },
    { id: 'breakfast', label: 'Breakfast' },
    { id: 'combos', label: 'Combos' },
  ],
  layout: DEFAULT_LAYOUT_CONFIG,
};

export const DEFAULT_CATEGORIES: CategoryItem[] = [
  { id: 'vegetables', label: 'Vegetables' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'staples', label: 'Staples' },
  { id: 'spices', label: 'Spices' },
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'combos', label: 'Combos' },
];

export function slugifyCategoryId(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function normalizeCategories(raw?: CategoryItem[] | null): CategoryItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  }
  const seen = new Set<string>();
  const out: CategoryItem[] = [];
  for (const item of raw) {
    if (!item || typeof item.label !== 'string') continue;
    const label = item.label.trim().slice(0, 40);
    const id = slugifyCategoryId(item.id || label);
    if (!id || id === 'all' || !label || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label,
      ...(typeof item.image === 'string' && item.image.trim() ? { image: item.image.trim() } : {}),
    });
  }
  return out.length > 0 ? out : DEFAULT_CATEGORIES.map((c) => ({ ...c }));
}

export function getCategoryLabel(
  categoryId: string,
  categories?: CategoryItem[] | null,
  dictCategories?: Record<string, string>
): string {
  if (categoryId === 'all') {
    return dictCategories?.all || 'All Items';
  }
  if (dictCategories && dictCategories[categoryId]) {
    return dictCategories[categoryId];
  }
  const match = (categories || DEFAULT_CATEGORIES).find((c) => c.id === categoryId);
  if (match) return match.label;
  return categoryId
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function isValidTimeHHMM(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

function parseTimeToMinutes(value: string): number {
  const [h, m] = value.trim().split(':').map((n) => parseInt(n, 10));
  return h * 60 + m;
}

export function formatTime12h(value?: string | null): string {
  if (!isValidTimeHHMM(value)) return '';
  const [hRaw, mRaw] = value!.trim().split(':').map((n) => parseInt(n, 10));
  const suffix = hRaw >= 12 ? 'PM' : 'AM';
  const h12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
  return mRaw === 0 ? `${h12} ${suffix}` : `${h12}:${String(mRaw).padStart(2, '0')} ${suffix}`;
}

export function formatShopHours(shop?: Pick<Shop, 'open_time' | 'close_time'> | null): string {
  if (!shop || !isValidTimeHHMM(shop.open_time) || !isValidTimeHHMM(shop.close_time)) return '';
  return `${formatTime12h(shop.open_time)} – ${formatTime12h(shop.close_time)}`;
}

/**
 * Checks whether `now` falls within a shop's configured opening/closing window.
 * If hours are unset or invalid, returns true (always open unless manually paused).
 * Handles overnight schedules (e.g. 20:00 – 02:00).
 */
export function isShopWithinHours(
  shop: Pick<Shop, 'open_time' | 'close_time'>,
  now: Date = new Date()
): boolean {
  if (!isValidTimeHHMM(shop.open_time) || !isValidTimeHHMM(shop.close_time)) {
    return true;
  }
  const openMin = parseTimeToMinutes(shop.open_time!);
  const closeMin = parseTimeToMinutes(shop.close_time!);
  if (openMin === closeMin) return true;
  const currentMin = now.getHours() * 60 + now.getMinutes();
  if (openMin < closeMin) {
    return currentMin >= openMin && currentMin < closeMin;
  }
  // Overnight window (e.g. 20:00 -> 02:00)
  return currentMin >= openMin || currentMin < closeMin;
}

export function isShopCurrentlyOpen(
  shop: Pick<Shop, 'is_open' | 'is_approved' | 'open_time' | 'close_time'>,
  now: Date = new Date()
): boolean {
  if (!shop.is_approved || !shop.is_open) return false;
  return isShopWithinHours(shop, now);
}

export const KOLLURU_BLOCKS: string[] = Array.from(
  { length: 118 },
  (_, i) => `Block ${i + 1}`
);

export const KOLLURU_FLOORS: string[] = [
  'Ground',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
];

export function formatFloorDoor(floor: string, door: string): string {
  const cleanFloor = floor.trim() || 'Ground';
  const cleanDoor = door.trim();
  if (!cleanDoor) return '';
  const floorTag = cleanFloor === 'Ground' ? 'G' : `F${cleanFloor}`;
  return `${floorTag}-${cleanDoor}`;
}

export function parseFloorDoor(flatNo: string): { floor: string; door: string } {
  const raw = (flatNo || '').trim();
  const match = raw.match(/^(?:G|F(\d{1,2}))-(.+)$/i);
  if (match) {
    return {
      floor: match[1] ? match[1] : 'Ground',
      door: match[2].trim(),
    };
  }
  return { floor: 'Ground', door: raw };
}

export function formatFullFlatLabel(flatNo: string): string {
  const { floor, door } = parseFloorDoor(flatNo);
  if (!door) return '';
  const floorText = floor === 'Ground' ? 'Ground Floor' : `Floor ${floor}`;
  return `${floorText}, Door ${door}`;
}

const RESTRICTED_KEYWORDS = [
  'paracetamol',
  'medicine',
  'tablet',
  'syrup',
  'antibiotic',
  'capsule',
  'prescription',
  'insulin',
  'cigarette',
  'tobacco',
  'vape',
  'alcohol',
  'whisky',
  'beer',
  'liquor',
  'gutkha',
  'pan masala',
  'painkiller',
  'aspirin',
  'cough syrup',
];

export function isRestrictedItemQuery(query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return false;
  return RESTRICTED_KEYWORDS.some((kw) => normalized.includes(kw));
}

export function calculateDeliveryFee(
  subtotalInr: number,
  itemCount: number,
  config: PlatformConfig = DEFAULT_CONFIG
): number {
  if (subtotalInr <= 0 || itemCount <= 0) return 0;
  if (subtotalInr >= config.free_delivery_threshold_inr) return 0;
  if (itemCount <= 3) return config.fee_slab_small_inr;
  if (itemCount <= 6) return config.fee_slab_medium_inr;
  return config.fee_slab_large_inr;
}

export function calculateComplexSurcharge(
  _customerComplex: ComplexId,
  _shopComplex: ComplexId,
  _config: PlatformConfig = DEFAULT_CONFIG
): number {
  // Complex distance charges removed per Kollur Kart policy: ₹0 across all complexes
  return 0;
}

export function calculateRiderEarning(
  subtotalInr: number,
  itemCount: number,
  customerComplex: ComplexId,
  shopComplex: ComplexId,
  config: PlatformConfig = DEFAULT_CONFIG
): number {
  const baseSlab =
    itemCount <= 3
      ? config.fee_slab_small_inr
      : itemCount <= 6
        ? config.fee_slab_medium_inr
        : config.fee_slab_large_inr;
  const surcharge = calculateComplexSurcharge(customerComplex, shopComplex, config);
  // Rider always earns base slab + distance surcharge even when customer hits ₹299 free delivery
  return subtotalInr > 0 && itemCount > 0 ? baseSlab + surcharge : 0;
}

export interface BillSummary {
  subtotalInr: number;
  itemCount: number;
  deliveryFeeInr: number;
  surchargeInr: number;
  totalInr: number;
  freeDeliveryProgressPct: number;
  remainingForFreeDeliveryInr: number;
  riderEarningInr: number;
}

export function calculateBill(
  subtotalInr: number,
  itemCount: number,
  customerComplex: ComplexId,
  shopComplex: ComplexId,
  config: PlatformConfig = DEFAULT_CONFIG
): BillSummary {
  const deliveryFeeInr = calculateDeliveryFee(subtotalInr, itemCount, config);
  const surchargeInr =
    subtotalInr > 0 ? calculateComplexSurcharge(customerComplex, shopComplex, config) : 0;
  const totalInr = subtotalInr + deliveryFeeInr + surchargeInr;
  const threshold = config.free_delivery_threshold_inr;
  const remaining = Math.max(0, threshold - subtotalInr);
  const progress = threshold > 0 ? Math.min(100, Math.round((subtotalInr / threshold) * 100)) : 100;
  return {
    subtotalInr,
    itemCount,
    deliveryFeeInr,
    surchargeInr,
    totalInr,
    freeDeliveryProgressPct: progress,
    remainingForFreeDeliveryInr: remaining,
    riderEarningInr: calculateRiderEarning(subtotalInr, itemCount, customerComplex, shopComplex, config),
  };
}

/**
 * Returns numeric note options for Cash on Delivery.
 * Never returns the word "Exact" — always displays the actual rupee total number first.
 */
export function getBookedNoteOptions(totalInr: number): number[] {
  const cleanTotal = Math.max(0, Math.round(totalInr));
  const candidates = [cleanTotal, 500, 100, 200];
  const unique: number[] = [];
  for (const val of candidates) {
    if (val > 0 && !unique.includes(val)) {
      if (val === cleanTotal || val >= cleanTotal || val === 100 || val === 500) {
        unique.push(val);
      }
    }
  }
  return unique.slice(0, 3);
}

export function maskPhoneNumber(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  const last4 = digits.slice(-4);
  return `+91 ••••• •${last4 || '0000'}`;
}

export function getSlaRemainingSeconds(
  acceptDeadlineIso: string,
  nowMs: number = Date.now()
): number {
  const deadlineMs = new Date(acceptDeadlineIso).getTime();
  if (!Number.isFinite(deadlineMs)) return 0;
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function recalculateOrderTotalAfterOOS(
  items: OrderItemSnapshot[],
  customerComplex: ComplexId,
  shopComplex: ComplexId,
  config: PlatformConfig = DEFAULT_CONFIG
): {
  subtotal_inr: number;
  delivery_fee_inr: number;
  surcharge_inr: number;
  total_inr: number;
  activeCount: number;
} {
  let subtotal = 0;
  let activeCount = 0;
  for (const item of items) {
    if (item.status === 'active') {
      subtotal += item.unit_price_inr * item.qty;
      activeCount += item.qty;
    }
  }
  const bill = calculateBill(subtotal, activeCount, customerComplex, shopComplex, config);
  return {
    subtotal_inr: bill.subtotalInr,
    delivery_fee_inr: bill.deliveryFeeInr,
    surcharge_inr: bill.surchargeInr,
    total_inr: bill.totalInr,
    activeCount,
  };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

export interface SearchResult {
  products: ShopProduct[];
  usedFallback: boolean;
  blockedRestricted: boolean;
}

/**
 * Smart search with multilingual matching and top-3 fuzzy fallback.
 * Never returns a blank empty product list for a valid grocery query.
 */
export function smartSearchProducts(
  products: ShopProduct[],
  query: string,
  lang: Language
): SearchResult {
  const allowed = products.filter((p) => !p.is_restricted_blocked);
  const cleaned = query.trim().toLowerCase();
  if (!cleaned) {
    return { products: allowed, usedFallback: false, blockedRestricted: false };
  }
  if (isRestrictedItemQuery(cleaned)) {
    return { products: [], usedFallback: false, blockedRestricted: true };
  }

  const direct = allowed.filter((p) => {
    const haystack = [
      p.name_i18n.en,
      p.name_i18n.te,
      p.name_i18n.hi,
      p.name_i18n.ur,
      p.name_i18n[lang],
      p.category,
      p.unit_label,
      ...p.combo_items.map((c) => c.title),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(cleaned);
  });

  if (direct.length > 0) {
    return { products: direct, usedFallback: false, blockedRestricted: false };
  }

  // Fuzzy fallback: score every word inside product name across EN + active lang
  const scored = allowed.map((p) => {
    const tokens = `${p.name_i18n.en} ${p.name_i18n[lang]} ${p.category}`
      .toLowerCase()
      .split(/[\s,()/-]+/)
      .filter(Boolean);
    let best = 999;
    for (const token of tokens) {
      const dist = levenshtein(cleaned, token);
      if (dist < best) best = dist;
      // Reward prefix/subsequence overlap
      if (token.startsWith(cleaned.slice(0, 2)) || cleaned.includes(token.slice(0, 3))) {
        best = Math.min(best, dist - 1);
      }
      if (
        cleaned.length >= 2 &&
        token.length >= 2 &&
        cleaned[0] === token[0] &&
        cleaned[cleaned.length - 1] === token[token.length - 1]
      ) {
        best = Math.min(best, Math.max(0, dist - 1));
      }
    }
    return { product: p, score: best };
  });

  scored.sort((a, b) => a.score - b.score);
  return {
    products: scored.slice(0, 3).map((s) => s.product),
    usedFallback: true,
    blockedRestricted: false,
  };
}

export interface AddressValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Strictly enforces that orders are only accepted inside Kollur Double Bedroom (Complex 1, 2, or 3)
 * with a valid numbered Block (1 to 118) and Floor + Door number.
 */
export function validateKolluruAddress(
  complexId: number,
  blockTower: string,
  flatNo: string,
  isInsideKolluru2Bhk: boolean = true
): AddressValidationResult {
  if (!isInsideKolluru2Bhk) {
    return {
      valid: false,
      error: 'Orders are only available inside Kollur Double Bedroom (Complex 1, 2 & 3). Outside delivery is not available.',
    };
  }
  if (complexId !== 1 && complexId !== 2 && complexId !== 3) {
    return {
      valid: false,
      error: 'Select Complex 1, 2, or 3 inside Kollur Double Bedroom.',
    };
  }
  const blockMatch = blockTower.trim().match(/^Block\s+(\d{1,3})$/i);
  const blockNum = blockMatch ? Number(blockMatch[1]) : NaN;
  if (!Number.isInteger(blockNum) || blockNum < 1 || blockNum > 118) {
    return {
      valid: false,
      error: 'Select a valid Block number from 1 to 118.',
    };
  }
  const { door } = parseFloorDoor(flatNo);
  const cleanDoor = door.trim();
  if (!cleanDoor || !/^[A-Za-z0-9-]{1,10}$/.test(cleanDoor)) {
    return {
      valid: false,
      error: 'Enter a valid floor and door number (e.g., 102 or 402).',
    };
  }
  return { valid: true };
}

/**
 * Compares two simple semver strings (e.g. "1.0.1" vs "1.0.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Identifies strictly Milk items so the optional daily subscription control
 * appears ONLY on milk products.
 */
export function isMilkProduct(product: Pick<ShopProduct, 'is_milk' | 'category' | 'name_i18n'>): boolean {
  if (typeof product.is_milk === 'boolean') return product.is_milk;
  if (product.category !== 'dairy') return false;
  const title = (product.name_i18n?.en || '').toLowerCase();
  if (!title.includes('milk')) return false;
  if (/(buttermilk|butter|curd|paneer|cheese|ghee|sweet|cake|bread)/i.test(title)) {
    return false;
  }
  return true;
}

export function generateDeliveryPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export interface CouponValidationResult {
  valid: boolean;
  coupon: Coupon | null;
  discountInr: number;
  error?: string;
}

export function validateCoupon(
  rawCode: string,
  subtotalInr: number,
  coupons: Coupon[] = []
): CouponValidationResult {
  const code = rawCode.trim().toUpperCase();
  if (!code) {
    return { valid: false, coupon: null, discountInr: 0 };
  }
  const match = coupons.find((c) => c.code.trim().toUpperCase() === code && c.is_active);
  if (!match) {
    return { valid: false, coupon: null, discountInr: 0, error: `Coupon "${code}" is invalid or inactive.` };
  }
  if (subtotalInr < match.min_order_inr) {
    return {
      valid: false,
      coupon: null,
      discountInr: 0,
      error: `Add ₹${Math.ceil(match.min_order_inr - subtotalInr)} more to use ${match.code}.`,
    };
  }
  const rawDiscount =
    match.discount_type === 'percent'
      ? Math.round((subtotalInr * match.value) / 100)
      : Math.round(match.value);
  const discountInr = Math.max(0, Math.min(subtotalInr, rawDiscount));
  return { valid: true, coupon: match, discountInr };
}

export interface EnhancedBillSummary extends BillSummary {
  surgeFeeInr: number;
  discountInr: number;
  appliedCoupon: Coupon | null;
  couponError?: string;
}

export function calculateEnhancedBill(
  subtotalInr: number,
  itemCount: number,
  customerComplex: ComplexId,
  shopComplex: ComplexId,
  config: PlatformConfig = DEFAULT_CONFIG,
  couponCode: string = ''
): EnhancedBillSummary {
  const base = calculateBill(subtotalInr, itemCount, customerComplex, shopComplex, config);
  const surgeFeeInr =
    subtotalInr > 0 && config.rain_surge_enabled ? Math.max(0, Math.round(config.rain_surge_fee_inr || 0)) : 0;
  const cpnRes = couponCode.trim()
    ? validateCoupon(couponCode, subtotalInr, config.coupons || [])
    : { valid: false, coupon: null, discountInr: 0 };
  const discountInr = cpnRes.valid ? cpnRes.discountInr : 0;
  const totalInr = Math.max(0, subtotalInr + base.deliveryFeeInr + base.surchargeInr + surgeFeeInr - discountInr);
  return {
    ...base,
    surgeFeeInr,
    discountInr,
    appliedCoupon: cpnRes.coupon,
    couponError: cpnRes.error,
    totalInr,
  };
}

/** Strict 25+ visibility rule: hide like count and label until at least 25 likes. */
export function shouldShowLikeCount(likesCount?: number | null): boolean {
  return typeof likesCount === 'number' && Number.isFinite(likesCount) && likesCount >= 25;
}

export function formatClock12h(date: Date): string {
  const h24 = date.getHours();
  const mins = date.getMinutes();
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export interface AvailableDeliverySlotOption {
  id: DeliverySlot;
  label: string;
  hint: string;
  preferred?: boolean;
}

/**
 * Computes delivery slot choices anchored to the customer's current local time.
 * Automatically excludes daytime slots whose delivery window has already finished today.
 */
export function getAvailableDeliverySlots(
  now: Date = new Date(),
  shop?: Pick<Shop, 'is_open' | 'is_approved' | 'open_time' | 'close_time'> | null
): {
  slots: AvailableDeliverySlotOption[];
  preferredSlotId: DeliverySlot;
  currentTimeLabel: string;
} {
  const currentMin = now.getHours() * 60 + now.getMinutes();
  const shopOpenNow = shop ? isShopCurrentlyOpen(shop, now) : true;
  const slots: AvailableDeliverySlotOption[] = [];

  if (shopOpenNow) {
    const etaDate = new Date(now.getTime() + 25 * 60000);
    slots.push({
      id: 'now',
      label: 'Deliver Now',
      hint: `Arrives ~${formatClock12h(etaDate)}`,
      preferred: true,
    });
  }

  // Morning 6–8 AM (hide at or after 7:45 AM when today's window is ending/finished)
  if (currentMin < 7 * 60 + 45) {
    slots.push({
      id: 'morning_6_8',
      label: 'Morning 6–8 AM',
      hint: currentMin < 6 * 60 ? 'Today · Starts 6:00 AM' : 'Live slot · Until 8:00 AM',
      preferred: !shopOpenNow && slots.length === 0,
    });
  }

  // Midday 12–2 PM (hide at or after 1:45 PM)
  if (currentMin < 13 * 60 + 45) {
    slots.push({
      id: 'midday_12_2',
      label: 'Midday 12–2 PM',
      hint: currentMin < 12 * 60 ? 'Today · 12:00–2:00 PM' : 'Live slot · Until 2:00 PM',
      preferred: !shopOpenNow && slots.length === 0,
    });
  }

  // Evening 5–7 PM (hide at or after 6:45 PM)
  if (currentMin < 18 * 60 + 45) {
    slots.push({
      id: 'evening_5_7',
      label: 'Evening 5–7 PM',
      hint: currentMin < 17 * 60 ? 'Today · 5:00–7:00 PM' : 'Live slot · Until 7:00 PM',
      preferred: !shopOpenNow && slots.length === 0,
    });
  }

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  slots.push({
    id: 'tomorrow_6_8',
    label: 'Tomorrow 6–8 AM',
    hint: `${dayNames[tomorrow.getDay()]} · 6:00–8:00 AM`,
    preferred: !shopOpenNow && slots.length === 0,
  });

  const preferredSlotId = slots.find((s) => s.preferred)?.id || slots[0].id;
  return {
    slots,
    preferredSlotId,
    currentTimeLabel: formatClock12h(now),
  };
}
