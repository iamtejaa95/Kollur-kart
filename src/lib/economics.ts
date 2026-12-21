import type {
  ComplexId,
  HomeLayoutMode,
  HomeSectionId,
  HomeSectionRule,
  Language,
  LayoutConfig,
  OrderItemSnapshot,
  PlatformConfig,
  ShopProduct,
} from '../types/schema';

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
  mobile_grid: 'two_col',
  card_density: 'comfortable',
  home_sections: ALL_HOME_SECTION_IDS.map((id) => ({ id, visible: true })),
  search_layout: 'bento',
  show_search_recommendations: true,
  map_layout: 'zones',
  home_banner_note: '',
};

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
      raw?.mobile_grid === 'one_col' || raw?.mobile_grid === 'list' || raw?.mobile_grid === 'two_col'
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
  layout: DEFAULT_LAYOUT_CONFIG,
};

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
  // Complex distance charges removed per Kolluru Kart policy: ₹0 across all complexes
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
 * Strictly enforces that orders are only accepted inside Kolluru Double Bedroom (Complex 1, 2, or 3)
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
      error: 'Orders are only available inside Kolluru Double Bedroom (Complex 1, 2 & 3). Outside delivery is not available.',
    };
  }
  if (complexId !== 1 && complexId !== 2 && complexId !== 3) {
    return {
      valid: false,
      error: 'Select Complex 1, 2, or 3 inside Kolluru Double Bedroom.',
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

