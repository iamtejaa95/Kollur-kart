export type Language = 'en' | 'te' | 'hi' | 'ur';

export type ComplexId = 1 | 2 | 3;

export type PortalRole = 'customer' | 'shop' | 'delivery' | 'admin';

export type FulfillmentMode = 'self' | 'shared_rider';

export type OrderStatus =
  | 'placed'
  | 'accepted'
  | 'packing'
  | 'ready_for_pickup'
  | 'out_for_delivery'
  | 'delivered'
  | 'auto_rejected'
  | 'rejected'
  | 'cancelled';

export type DoorPayMode = 'cash' | 'upi' | 'rider_qr';

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'fampay' | 'other';

export type PaymentStatus = 'pending' | 'paid';

export type SettlementStatus = 'pending' | 'confirmed' | 'disputed';

export type BuiltInProductCategory =
  | 'all'
  | 'vegetables'
  | 'dairy'
  | 'staples'
  | 'spices'
  | 'breakfast'
  | 'combos';

export type ProductCategory = BuiltInProductCategory | (string & {});

export interface CategoryItem {
  id: string;
  label: string;
  image?: string;
}

export interface LocalizedText {
  en: string;
  te: string;
  hi: string;
  ur: string;
}

export interface Profile {
  id: string;
  phone_e164: string;
  full_name: string;
  preferred_lang: Language;
  complex_id: ComplexId;
  block_tower: string;
  flat_no: string;
  has_seen_onboarding: boolean;
  strike_count: number;
  is_blocked: boolean;
}

export interface SavedUserProfile {
  phone_e164: string;
  full_name: string;
  preferred_lang: Language;
  complex_id: ComplexId;
  block_tower: string;
  flat_no: string;
  is_inside_kolluru_2bhk: boolean;
  updated_at: string;
}

export type DeliverySlot =
  | 'now'
  | 'morning_6_8'
  | 'midday_12_2'
  | 'evening_5_7'
  | 'tomorrow_6_8';

export interface Coupon {
  id: string;
  code: string;
  discount_type: 'flat' | 'percent';
  value: number;
  min_order_inr: number;
  is_active: boolean;
  label?: string;
}

export interface OrderRating {
  stars: number;
  note?: string;
  created_at: string;
}

export interface MilkSubscription {
  id: string;
  customer_phone: string;
  customer_name: string;
  product_id: string;
  product_title: string;
  shop_id: string;
  qty: number;
  months?: number;
  slot: 'morning_6_8' | 'evening_5_7';
  unit_price_inr: number;
  monthly_price_inr?: number;
  total_amount_inr?: number;
  advance_pct?: number;
  upfront_amount_inr?: number;
  payment_mode?: DoorPayMode;
  payment_status?: 'advance_pending' | 'advance_paid';
  upi_app?: UpiAppId;
  payment_ref?: string;
  starts_on?: string;
  ends_on?: string;
  complex_id: ComplexId;
  block_tower: string;
  flat_no: string;
  status: 'active' | 'paused';
  created_at: string;
}

export interface StaffAllowlistEntry {
  phone_e164: string;
  role: 'shop' | 'delivery' | 'admin';
  shop_id: string | null;
  rider_id: string | null;
  label: string;
  approved_by: string;
  is_active: boolean;
  login_code?: string;
}

export interface Shop {
  id: string;
  name_i18n: LocalizedText;
  complex_id: ComplexId;
  lat: number;
  lng: number;
  map_x: number;
  map_y: number;
  category: string;
  fulfillment_mode: FulfillmentMode;
  is_open: boolean;
  is_approved: boolean;
  trial_ends_at: string;
  commission_pct: number;
  sla_miss_count: number;
  owner_phone: string;
  upi_id?: string;
  upi_name?: string;
  holiday_note?: string;
  open_time?: string;
  close_time?: string;
}

export interface ComboItemRef {
  title: string;
  qty: number;
}

export interface ShopProduct {
  id: string;
  shop_id: string;
  name_i18n: LocalizedText;
  category: Exclude<ProductCategory, 'all'>;
  unit_label: string;
  price_inr: number;
  mrp_inr: number;
  discount_active?: boolean;
  is_combo: boolean;
  combo_items: ComboItemRef[];
  in_stock: boolean;
  low_stock?: boolean;
  stock_qty?: number;
  is_milk?: boolean;
  monthly_sub_price_inr?: number;
  is_restricted_blocked: boolean;
  thumb_url: string;
  description?: string;
  likes_count?: number;
}

export interface OrderItemSnapshot {
  id: string;
  order_id: string;
  product_id: string;
  title_snapshot: string;
  unit_label: string;
  unit_price_inr: number;
  qty: number;
  status: 'active' | 'auto_dropped_oos';
}

export interface OrderEvent {
  id: string;
  order_id: string;
  status: OrderStatus | 'item_oos' | 'cash_settled';
  note: string;
  created_at: string;
}

export interface RiderLocation {
  lat: number;
  lng: number;
  heading?: number;
  accuracy?: number;
  updated_at: string;
}

export interface Order {
  id: string;
  order_code: string;
  idempotency_key: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  complex_id: ComplexId;
  block_tower: string;
  flat_no: string;
  shop_id: string;
  rider_id: string | null;
  rider_location?: RiderLocation;
  status: OrderStatus;
  subtotal_inr: number;
  delivery_fee_inr: number;
  surcharge_inr: number;
  surge_fee_inr?: number;
  discount_inr?: number;
  coupon_code?: string | null;
  total_inr: number;
  door_pay_mode: DoorPayMode;
  payment_status?: PaymentStatus;
  payment_confirm_source?: 'shop_alert' | 'customer_alert' | 'screenshot' | 'manual';
  payment_screenshot_url?: string;
  payment_screenshot_at?: string;
  upi_app?: UpiAppId;
  paid_at?: string;
  payment_ref?: string;
  booked_note_inr: number | null;
  rider_no_change_qr_requested: boolean;
  delivery_pin?: string;
  delivery_slot?: DeliverySlot;
  delivery_instructions?: string[];
  delivery_note?: string;
  rating?: OrderRating | null;
  accept_deadline_at: string;
  created_at: string;
  items: OrderItemSnapshot[];
  events: OrderEvent[];
}

export interface CashLedgerEntry {
  id: string;
  order_id: string;
  order_code: string;
  rider_id: string;
  shop_id: string;
  cash_collected_inr: number;
  rider_earning_inr: number;
  shop_payable_inr: number;
  settlement_status: SettlementStatus;
  settled_at: string | null;
  created_at: string;
}

export interface RiderProfile {
  id: string;
  name: string;
  phone_e164: string;
  assigned_complex_ids: ComplexId[];
  cash_limit_inr: number;
  is_active: boolean;
  last_lat?: number;
  last_lng?: number;
  last_location_at?: string;
}

export type HomeLayoutMode = 'smart_ecommerce' | 'editorial' | 'compact_express';

export type HomeSectionId =
  | 'address_bar'
  | 'hero'
  | 'quick_categories'
  | 'popular_shelf'
  | 'combos'
  | 'search_bar'
  | 'catalog';

export interface HomeSectionRule {
  id: HomeSectionId;
  visible: boolean;
}

export type MobileProductGridMode = 'three_col' | 'four_col' | 'two_col' | 'one_col' | 'list';
export type CardDensityMode = 'comfortable' | 'compact';
export type SearchPageLayoutMode = 'bento' | 'grid' | 'list';
export type MapPageLayoutMode = 'zones' | 'list';
export type HeroStyleMode = 'classic' | 'minimal' | 'spotlight';
export type OfferStyleMode = 'poster_dock' | 'editorial_cards';

export interface HomeOfferProductLink {
  product_id: string;
  side: 'left' | 'right';
}

export interface HomeOfferPoster {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  poster_image_url: string;
  is_active: boolean;
  links: HomeOfferProductLink[];
}

export interface LayoutConfig {
  home_mode: HomeLayoutMode;
  auto_optimize_home: boolean;
  mobile_grid: MobileProductGridMode;
  card_density: CardDensityMode;
  home_sections: HomeSectionRule[];
  search_layout: SearchPageLayoutMode;
  show_search_recommendations: boolean;
  map_layout: MapPageLayoutMode;
  home_banner_note: string;
  hero_style?: HeroStyleMode;
  hero_title?: string;
  hero_subtitle?: string;
  hero_image_url?: string;
  hero_product_id?: string;
  offer_style?: OfferStyleMode;
  home_offers?: HomeOfferPoster[];
}

export interface PlatformConfig {
  free_delivery_threshold_inr: number;
  fee_slab_small_inr: number;
  fee_slab_medium_inr: number;
  fee_slab_large_inr: number;
  surcharge_adjacent_inr: number;
  surcharge_far_inr: number;
  sla_accept_seconds: number;
  post_trial_commission_enabled: boolean;
  default_commission_pct: number;
  min_supported_version: string;
  latest_app_version?: string;
  app_update_url?: string;
  app_update_notes?: string;
  max_cod_order_inr?: number;
  blocked_phones?: string[];
  rain_surge_enabled?: boolean;
  rain_surge_fee_inr?: number;
  rain_surge_note?: string;
  maintenance_mode?: boolean;
  maintenance_message?: string;
  milk_sub_advance_pct?: number;
  coupons?: Coupon[];
  categories?: CategoryItem[];
  layout?: LayoutConfig;
}

export interface AppStatePayload {
  shops: Shop[];
  products: ShopProduct[];
  orders: Order[];
  ledger: CashLedgerEntry[];
  staff_allowlist: StaffAllowlistEntry[];
  riders: RiderProfile[];
  milk_subscriptions?: MilkSubscription[];
  config: PlatformConfig;
  server_time: string;
}

export interface CartEntry {
  product_id: string;
  qty: number;
}
