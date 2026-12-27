import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  BarChart3,
  Bike,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImagePlus,
  KeyRound,
  LayoutGrid,
  Milk,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Store,
  Tag,
  Trash2,
  UserPlus,
  Wrench,
} from 'lucide-react';
import {
  adminAddRider,
  adminAddShop,
  adminChangeCode,
  adminClearDemoData,
  adminDeleteAllowlist,
  adminDeleteRider,
  adminDeleteShop,
  adminDownloadExport,
  adminDownloadWeeklyExportFile,
  adminListWeeklyExports,
  adminPatchRider,
  adminPatchShop,
  adminRunWeeklyExport,
  adminSaveAllowlist,
  adminUpdateConfig,
  deleteMilkSubscription,
  patchShopProduct,
  refreshLatestGithubRelease,
  updateMilkSubscription,
  type WeeklyExportStatusResponse,
} from '../lib/api';
import { HoldConfirmButton } from './HoldConfirmButton';
import {
  APP_VERSION,
  DEFAULT_LAYOUT_CONFIG,
  formatShopHours,
  isMilkProduct,
  isShopCurrentlyOpen,
  normalizeCategories,
  normalizeLayoutConfig,
  slugifyCategoryId,
} from '../lib/economics';
import { playClickTick, playSuccessChime } from '../lib/audio';
import { resolveAssetUrl, uploadCompressedImage } from '../lib/imageUpload';
import type { ExportFormat } from '../lib/export';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import {
  clampAdvancePct,
  getEffectiveMonthlySubPrice,
  normalizeMilkSubscriptionRecord,
} from '../lib/subscriptions';
import {
  isUpiDoorMode,
  isValidUpiId,
  resolveShopUpiId,
  resolveShopUpiName,
} from '../lib/upi';
import type {
  AppStatePayload,
  CardDensityMode,
  ComplexId,
  Coupon,
  HeroStyleMode,
  HomeLayoutMode,
  HomeOfferPoster,
  HomeOfferProductLink,
  HomeSectionId,
  Language,
  LayoutConfig,
  MapPageLayoutMode,
  MobileProductGridMode,
  PortalRole,
  SearchPageLayoutMode,
  StaffAllowlistEntry,
} from '../types/schema';

const SECTION_LABELS: Record<HomeSectionId, { title: string; hint: string }> = {
  address_bar: { title: 'Delivery Block & Complex Bar', hint: 'Top delivery address quick selector' },
  hero: { title: 'Welcome / Hero Banner', hint: 'Compact bar in Auto E-Commerce or tall editorial card' },
  quick_categories: { title: 'Visual Category Tiles', hint: 'Photo tiles for Vegetables, Dairy, Staples & Combos' },
  popular_shelf: { title: 'Popular in Kollur Shelf', hint: 'Swipeable quick-add shelf of top daily items' },
  combos: { title: 'Value Combos Strip', hint: 'Featured neighborhood bundle deals' },
  search_bar: { title: 'Category Pills & Inline Filter', hint: 'Filter chips + quick search bar' },
  catalog: { title: 'Main Product Catalog', hint: 'Always visible so customers can always shop' },
};

interface AdminPortalProps {
  state: AppStatePayload;
  lang: Language;
  dict: Dictionary;
  onRefresh: () => Promise<void>;
  onPreviewPortal?: (role: PortalRole) => void;
}

type AdminTab = 'dashboard' | 'pricing' | 'coupons' | 'downloads' | 'app' | 'shops' | 'milk';

export function AdminPortal({ state, lang, dict, onRefresh, onPreviewPortal }: AdminPortalProps) {
  const [adminTab, setAdminTab] = useState<AdminTab>('dashboard');
  const [notice, setNotice] = useState<string | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<ExportFormat | null>(null);
  const [shopName, setShopName] = useState('');
  const [shopComplex, setShopComplex] = useState<ComplexId>(1);
  const [shopPhone, setShopPhone] = useState('+919848055667');
  const [shopUpiIdInput, setShopUpiIdInput] = useState('');
  const [shopUpiNameInput, setShopUpiNameInput] = useState('');
  const [shopOpenTimeInput, setShopOpenTimeInput] = useState('07:00');
  const [shopCloseTimeInput, setShopCloseTimeInput] = useState('22:00');
  const [shopUpiDrafts, setShopUpiDrafts] = useState<Record<string, { upi_id: string; upi_name: string }>>({});
  const [shopHoursDrafts, setShopHoursDrafts] = useState<Record<string, { open_time: string; close_time: string }>>({});
  const [newCategoryLabel, setNewCategoryLabel] = useState('');
  const [newCategoryImage, setNewCategoryImage] = useState('');
  const [uploadingCategoryImg, setUploadingCategoryImg] = useState(false);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<StaffAllowlistEntry['role']>('shop');
  const [staffShopId, setStaffShopId] = useState<string>('');
  const [staffLabel, setStaffLabel] = useState('');
  const [staffLoginCode, setStaffLoginCode] = useState('');
  const [copiedStaffCode, setCopiedStaffCode] = useState<string | null>(null);
  const [peopleSection, setPeopleSection] = useState<'shops' | 'drivers' | 'authorize' | 'categories'>('shops');
  const [editingShopId, setEditingShopId] = useState<string | null>(null);
  const [shopEditDraft, setShopEditDraft] = useState<{
    name: string;
    complex_id: ComplexId;
    category: string;
    owner_phone: string;
    fulfillment_mode: 'self' | 'shared_rider';
    commission_pct: string;
    upi_id: string;
    upi_name: string;
    open_time: string;
    close_time: string;
  } | null>(null);

  const [newDriverName, setNewDriverName] = useState('');
  const [newDriverPhone, setNewDriverPhone] = useState('');
  const [newDriverCashLimit, setNewDriverCashLimit] = useState('5000');
  const [newDriverComplexes, setNewDriverComplexes] = useState<ComplexId[]>([1, 2, 3]);
  const [editingDriverId, setEditingDriverId] = useState<string | null>(null);
  const [driverEditDraft, setDriverEditDraft] = useState<{
    name: string;
    phone_e164: string;
    cash_limit_inr: string;
    assigned_complex_ids: ComplexId[];
  } | null>(null);

  const [threshold, setThreshold] = useState(String(state.config.free_delivery_threshold_inr));
  const [slabSmall, setSlabSmall] = useState(String(state.config.fee_slab_small_inr));
  const [slabMedium, setSlabMedium] = useState(String(state.config.fee_slab_medium_inr));
  const [slabLarge, setSlabLarge] = useState(String(state.config.fee_slab_large_inr));
  const [commissionPct, setCommissionPct] = useState(String(state.config.default_commission_pct ?? 5));
  const [surgeEnabled, setSurgeEnabled] = useState(Boolean(state.config.rain_surge_enabled));
  const [surgeFee, setSurgeFee] = useState(String(state.config.rain_surge_fee_inr ?? 10));
  const [surgeNote, setSurgeNote] = useState(state.config.rain_surge_note || 'Light rain / busy hour fee');
  const [minVersion, setMinVersion] = useState(state.config.min_supported_version);
  const [checkingGithubUpdate, setCheckingGithubUpdate] = useState(false);
  const [uploadingHeroImg, setUploadingHeroImg] = useState(false);
  const [offerTitle, setOfferTitle] = useState('');
  const [offerSubtitle, setOfferSubtitle] = useState('');
  const [offerBadge, setOfferBadge] = useState('Special Offer');
  const [offerPosterUrl, setOfferPosterUrl] = useState('');
  const [uploadingOfferImg, setUploadingOfferImg] = useState(false);
  const [offerLinks, setOfferLinks] = useState<HomeOfferProductLink[]>([]);
  const [offerPickProductId, setOfferPickProductId] = useState(state.products[0]?.id || '');
  const [offerPickSide, setOfferPickSide] = useState<'left' | 'right'>('left');
  const [weeklyExports, setWeeklyExports] = useState<WeeklyExportStatusResponse | null>(null);
  const [weeklyExportBusy, setWeeklyExportBusy] = useState(false);
  const [maxCod, setMaxCod] = useState(String(state.config.max_cod_order_inr ?? 2000));
  const [blockPhoneInput, setBlockPhoneInput] = useState('');
  const [maintMode, setMaintMode] = useState(Boolean(state.config.maintenance_mode));
  const [maintMsg, setMaintMsg] = useState(state.config.maintenance_message || 'Briefly paused for maintenance.');

  const [cpnCode, setCpnCode] = useState('');
  const [cpnType, setCpnType] = useState<'flat' | 'percent'>('flat');
  const [cpnValue, setCpnValue] = useState('25');
  const [cpnMin, setCpnMin] = useState('149');
  const [cpnLabel, setCpnLabel] = useState('');

  const [confirmClear, setConfirmClear] = useState(false);
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [advancePctInput, setAdvancePctInput] = useState(
    String(clampAdvancePct(state.config.milk_sub_advance_pct ?? 25))
  );
  const [milkPriceDrafts, setMilkPriceDrafts] = useState<
    Record<string, { price: string; monthly: string }>
  >({});
  const [layoutDraft, setLayoutDraft] = useState<LayoutConfig>(() =>
    normalizeLayoutConfig(state.config.layout)
  );
  const [layoutDirty, setLayoutDirty] = useState(false);

  useEffect(() => {
    setAdvancePctInput(String(clampAdvancePct(state.config.milk_sub_advance_pct ?? 25)));
  }, [state.config.milk_sub_advance_pct]);

  useEffect(() => {
    if (!layoutDirty) {
      setLayoutDraft(normalizeLayoutConfig(state.config.layout));
    }
  }, [state.config.layout, layoutDirty]);

  useEffect(() => {
    if (adminTab !== 'downloads') return;
    let active = true;
    void adminListWeeklyExports()
      .then((res) => {
        if (active) setWeeklyExports(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [adminTab]);

  const totalAutoRejects = state.orders.filter((o) => o.status === 'auto_rejected').length;
  const deliveredOrders = state.orders.filter((o) => o.status === 'delivered');
  const grossSales = deliveredOrders.reduce((s, o) => s + o.total_inr, 0);
  const totalDeliveryFees = state.orders.reduce((s, o) => s + o.delivery_fee_inr, 0);
  const freeDeliveryCount = state.orders.filter((o) => o.delivery_fee_inr === 0).length;
  const freeDeliverySubsidy = freeDeliveryCount * (state.config.fee_slab_small_inr || 30);
  const pendingCash = state.ledger
    .filter((l) => l.settlement_status === 'pending')
    .reduce((s, l) => s + l.cash_collected_inr, 0);
  const confirmedCash = state.ledger
    .filter((l) => l.settlement_status === 'confirmed')
    .reduce((s, l) => s + l.cash_collected_inr, 0);
  const ratedOrders = state.orders.filter((o) => o.rating && o.rating.stars > 0);
  const avgRating =
    ratedOrders.length > 0
      ? (ratedOrders.reduce((s, o) => s + (o.rating?.stars || 0), 0) / ratedOrders.length).toFixed(1)
      : '—';
  const milkSubs = state.milk_subscriptions || [];
  const activeMilkSubs = milkSubs.filter((m) => m.status === 'active').length;
  const coupons = state.config.coupons || [];
  const blockedPhones = state.config.blocked_phones || [];

  const updateDraft = (updater: (prev: LayoutConfig) => LayoutConfig) => {
    setLayoutDirty(true);
    setLayoutDraft((prev) => updater(prev));
  };

  const moveHomeSection = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= layoutDraft.home_sections.length) return;
    playClickTick();
    updateDraft((prev) => {
      const next = [...prev.home_sections];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, home_sections: next };
    });
  };

  const toggleHomeSectionVisibility = (id: HomeSectionId) => {
    if (id === 'catalog') return;
    playClickTick();
    updateDraft((prev) => ({
      ...prev,
      home_sections: prev.home_sections.map((sec) =>
        sec.id === id ? { ...sec, visible: !sec.visible } : sec
      ),
    }));
  };

  const handleHeroImageUpload = async (file?: File) => {
    if (!file) return;
    setUploadingHeroImg(true);
    try {
      const url = await uploadCompressedImage(file, {
        maxDim: 1200,
        minDim: 640,
        quality: 0.85,
        targetMaxBytes: 120 * 1024,
        enhance: true,
        folder: 'categories',
        refId: 'hero-banner',
      });
      updateDraft((prev) => ({ ...prev, hero_image_url: url }));
      setNotice('Hero banner photo uploaded — tap Save Layout to publish.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to upload hero photo.');
    } finally {
      setUploadingHeroImg(false);
    }
  };

  const handleOfferImageUpload = async (file?: File) => {
    if (!file) return;
    setUploadingOfferImg(true);
    try {
      const url = await uploadCompressedImage(file, {
        maxDim: 1200,
        minDim: 640,
        quality: 0.85,
        targetMaxBytes: 120 * 1024,
        enhance: true,
        folder: 'categories',
        refId: 'home-offer',
      });
      setOfferPosterUrl(url);
      setNotice('Offer poster image uploaded.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to upload offer poster.');
    } finally {
      setUploadingOfferImg(false);
    }
  };

  const handleAddOfferLink = () => {
    if (!offerPickProductId) return;
    if (offerLinks.length >= 3) {
      setNotice('You can link up to 3 products per offer poster.');
      return;
    }
    if (offerLinks.some((l) => l.product_id === offerPickProductId)) {
      setNotice('That product is already linked to this offer.');
      return;
    }
    playClickTick();
    setOfferLinks((prev) => [...prev, { product_id: offerPickProductId, side: offerPickSide }]);
  };

  const handlePublishOfferPoster = () => {
    const cleanTitle = offerTitle.trim();
    const cleanPoster = offerPosterUrl.trim();
    if (!cleanTitle && !cleanPoster) {
      setNotice('Please add an offer title or upload a poster photo.');
      return;
    }
    const nextOffer: HomeOfferPoster = {
      id: `offer-${Date.now()}`,
      title: cleanTitle || 'Special Offer',
      subtitle: offerSubtitle.trim() || undefined,
      badge: offerBadge.trim() || undefined,
      poster_image_url: cleanPoster,
      is_active: true,
      links: offerLinks.slice(0, 3),
    };
    const nextLayout = normalizeLayoutConfig({
      ...layoutDraft,
      home_offers: [nextOffer, ...(layoutDraft.home_offers || [])].slice(0, 8),
    });
    setLayoutDraft(nextLayout);
    setLayoutDirty(false);
    void exec(
      () => adminUpdateConfig({ layout: nextLayout }),
      'Offer poster published to home screen!'
    ).then((ok) => {
      if (!ok) return;
      setOfferTitle('');
      setOfferSubtitle('');
      setOfferPosterUrl('');
      setOfferLinks([]);
    });
  };

  const exec = async (fn: () => Promise<unknown>, okText: string): Promise<boolean> => {
    playClickTick();
    setNotice(null);
    try {
      await fn();
      await onRefresh();
      setNotice(okText);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Update failed.');
      return false;
    }
  };

  const handleAddShop = (e: FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) return;
    if (shopUpiIdInput.trim() && !isValidUpiId(shopUpiIdInput)) {
      setNotice('Enter a valid UPI ID such as shopname@okicici or 9848012345@ybl.');
      return;
    }
    void exec(
      () =>
        adminAddShop({
          name: shopName.trim(),
          complex_id: shopComplex,
          category: 'Daily Groceries',
          owner_phone: shopPhone,
          ...(shopUpiIdInput.trim() ? { upi_id: shopUpiIdInput.trim() } : {}),
          ...(shopUpiNameInput.trim() ? { upi_name: shopUpiNameInput.trim() } : {}),
          ...(shopOpenTimeInput.trim() ? { open_time: shopOpenTimeInput.trim() } : {}),
          ...(shopCloseTimeInput.trim() ? { close_time: shopCloseTimeInput.trim() } : {}),
        }),
      'Shop added and approved.'
    ).then(() => {
      setShopName('');
      setShopUpiIdInput('');
      setShopUpiNameInput('');
    });
  };

  const categories = normalizeCategories(state.config.categories);

  const handleAddCategory = (e: FormEvent) => {
    e.preventDefault();
    const label = newCategoryLabel.trim();
    if (!label) return;
    const id = slugifyCategoryId(label);
    if (!id) {
      setNotice('Please enter a valid category name.');
      return;
    }
    if (categories.some((c) => c.id === id)) {
      setNotice(`Category "${label}" already exists.`);
      return;
    }
    const next = [
      ...categories,
      { id, label, ...(newCategoryImage.trim() ? { image: newCategoryImage.trim() } : {}) },
    ];
    void exec(
      () => adminUpdateConfig({ categories: next }),
      `Added category "${label}".`
    ).then((ok) => {
      if (!ok) return;
      setNewCategoryLabel('');
      setNewCategoryImage('');
    });
  };

  const handleCategoryImageUpload = async (file?: File) => {
    if (!file) return;
    setUploadingCategoryImg(true);
    try {
      const url = await uploadCompressedImage(file, {
        maxDim: 640,
        minDim: 480,
        quality: 0.82,
        targetMaxBytes: 75 * 1024,
        enhance: true,
        folder: 'categories',
        refId: newCategoryLabel.trim() || undefined,
      });
      setNewCategoryImage(url);
      setNotice('Category image uploaded and ready.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to upload category image.');
    } finally {
      setUploadingCategoryImg(false);
    }
  };

  const handleDeleteCategory = (catId: string, catLabel: string) => {
    if (categories.length <= 1) {
      setNotice('At least one category must remain.');
      setConfirmDeleteCatId(null);
      return;
    }
    const next = categories.filter((c) => c.id !== catId);
    void exec(
      () => adminUpdateConfig({ categories: next }),
      `Removed category "${catLabel}".`
    ).then((ok) => {
      if (!ok) return;
      setConfirmDeleteCatId(null);
    });
  };

  const handleAddAllowlist = (e: FormEvent) => {
    e.preventDefault();
    const digits = staffPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      setNotice('Enter a valid 10-digit mobile number.');
      return;
    }
    void exec(
      () =>
        adminSaveAllowlist({
          phone_e164: staffPhone.trim(),
          role: staffRole,
          ...(staffRole === 'shop' && staffShopId ? { shop_id: staffShopId } : {}),
          label: staffLabel.trim() || `${staffRole === 'delivery' ? 'Driver' : staffRole === 'shop' ? 'Shopkeeper' : 'Admin'}`,
          login_code: staffLoginCode.trim() || undefined,
          is_active: true,
        }),
      'Access approved and login code saved.'
    ).then((ok) => {
      if (!ok) return;
      setStaffPhone('');
      setStaffLabel('');
      setStaffShopId('');
      setStaffLoginCode('');
    });
  };

  const handleAddDriver = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = newDriverName.trim();
    const digits = newDriverPhone.replace(/\D/g, '');
    if (!cleanName || digits.length < 10) {
      setNotice('Enter driver name and a valid 10-digit phone number.');
      return;
    }
    void exec(
      () =>
        adminAddRider({
          name: cleanName,
          phone_e164: newDriverPhone.trim(),
          assigned_complex_ids: newDriverComplexes.length > 0 ? newDriverComplexes : [1, 2, 3],
          cash_limit_inr: Math.max(500, Math.round(Number(newDriverCashLimit) || 5000)),
          is_active: true,
        }),
      `Added driver "${cleanName}".`
    ).then((ok) => {
      if (!ok) return;
      setNewDriverName('');
      setNewDriverPhone('');
      setNewDriverCashLimit('5000');
      setNewDriverComplexes([1, 2, 3]);
    });
  };

  const toggleComplexInList = (list: ComplexId[], c: ComplexId): ComplexId[] => {
    if (list.includes(c)) {
      return list.length > 1 ? list.filter((x) => x !== c) : list;
    }
    return [...list, c].sort() as ComplexId[];
  };

  const handleDownload = async (format: ExportFormat) => {
    playClickTick();
    setDownloadingFormat(format);
    setNotice(null);
    try {
      const filename = await adminDownloadExport(format, state);
      setNotice(`Downloaded ${filename}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to download file.');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleSaveConfig = (e: FormEvent) => {
    e.preventDefault();
    void exec(
      () =>
        adminUpdateConfig({
          free_delivery_threshold_inr: Math.max(0, Number(threshold) || 0),
          fee_slab_small_inr: Math.max(0, Number(slabSmall) || 0),
          fee_slab_medium_inr: Math.max(0, Number(slabMedium) || 0),
          fee_slab_large_inr: Math.max(0, Number(slabLarge) || 0),
          default_commission_pct: Math.max(0, Math.min(50, Number(commissionPct) || 0)),
          rain_surge_enabled: surgeEnabled,
          rain_surge_fee_inr: Math.max(0, Number(surgeFee) || 0),
          rain_surge_note: surgeNote.trim(),
          min_supported_version: minVersion.trim() || '1.0.0',
        }),
      'Delivery charges, free-delivery price & commission rules saved.'
    );
  };

  const handleAddCoupon = (e: FormEvent) => {
    e.preventDefault();
    const clean = cpnCode.trim().toUpperCase();
    if (!clean) return;
    const nextCoupon: Coupon = {
      id: `cpn-${Date.now()}`,
      code: clean,
      discount_type: cpnType,
      value: Math.max(1, Number(cpnValue) || 10),
      min_order_inr: Math.max(0, Number(cpnMin) || 0),
      is_active: true,
      label: cpnLabel.trim() || (cpnType === 'percent' ? `${cpnValue}% off` : `₹${cpnValue} off`),
    };
    void exec(
      () => adminUpdateConfig({ coupons: [nextCoupon, ...coupons.filter((c) => c.code !== clean)] }),
      `Coupon ${clean} created.`
    ).then(() => {
      setCpnCode('');
      setCpnLabel('');
    });
  };

  const handleBlockPhone = (e: FormEvent) => {
    e.preventDefault();
    const clean = blockPhoneInput.trim();
    if (clean.replace(/\D/g, '').length < 10) return;
    const next = Array.from(new Set([...blockedPhones, clean]));
    void exec(() => adminUpdateConfig({ blocked_phones: next }), `Blocked ${clean}.`).then(() =>
      setBlockPhoneInput('')
    );
  };

  return (
    <div className="space-y-5">
      {/* Clean Owner Header */}
      <div
        className="p-4 sm:p-5 rounded-2xl space-y-4"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold" style={{ color: 'var(--kk-primary)' }}>
              {dict.portalAdmin} · Owner
            </p>
            <h1 className="text-xl sm:text-2xl font-bold mt-0.5" style={{ color: 'var(--kk-ink)' }}>
              Kollur Kart Control Center
            </h1>
            <p className="text-xs mt-1 tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
              {state.shops.length} {state.shops.length === 1 ? 'shop' : 'shops'} · {state.orders.length}{' '}
              {state.orders.length === 1 ? 'order' : 'orders'} · {totalAutoRejects}{' '}
              {totalAutoRejects === 1 ? 'auto-reject' : 'auto-rejects'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                void exec(
                  () =>
                    adminUpdateConfig({
                      post_trial_commission_enabled: !state.config.post_trial_commission_enabled,
                    }),
                  'Commission toggle updated.'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: state.config.post_trial_commission_enabled
                  ? 'var(--kk-accent-soft)'
                  : 'var(--kk-primary-soft)',
                color: state.config.post_trial_commission_enabled ? 'var(--kk-accent-ink)' : 'var(--kk-primary)',
              }}
            >
              <ShieldCheck size={14} />
              <span>
                {state.config.post_trial_commission_enabled
                  ? `Fee ON (${state.config.default_commission_pct}%)`
                  : 'Free Trial (0%)'}
              </span>
            </button>

            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--kk-status-red-soft)',
                  color: 'var(--kk-status-red)',
                }}
              >
                <Trash2 size={13} />
                <span>Clear Orders</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClear(false);
                    void exec(() => adminClearDemoData(), 'All orders and ledger entries cleared.');
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--kk-status-red)', color: 'var(--kk-primary-contrast)' }}
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {onPreviewPortal && (
          <div
            className="pt-3 flex flex-wrap items-center justify-between gap-2"
            style={{ borderTop: '1px solid var(--kk-border)' }}
          >
            <span className="text-xs font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
              Quick preview:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(['customer', 'shop', 'delivery'] as PortalRole[]).map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => {
                    playClickTick();
                    onPreviewPortal(role);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--kk-canvas)', color: 'var(--kk-ink)', border: '1px solid var(--kk-border)' }}
                >
                  {role === 'customer' ? 'Customer' : role === 'shop' ? 'Shopkeeper' : 'Rider'}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Single-Row Scrollable Admin Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            { id: 'dashboard', label: 'Overview', icon: BarChart3 },
            { id: 'shops', label: 'Shops & Drivers', icon: ShieldCheck },
            { id: 'pricing', label: 'Pricing & Layout', icon: LayoutGrid },
            { id: 'coupons', label: 'Coupons & Safety', icon: Tag },
            { id: 'milk', label: `Milk (${activeMilkSubs})`, icon: Milk },
            { id: 'downloads', label: 'Exports', icon: Download },
            { id: 'app', label: 'App & Security', icon: Wrench },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = adminTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                playClickTick();
                setAdminTab(id);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
              }}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className="p-3 rounded-xl text-xs font-medium"
          style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)' }}
        >
          {notice}
        </div>
      )}

      {/* TAB: Dashboard */}
      {adminTab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Total Orders', value: String(state.orders.length), sub: `${deliveredOrders.length} delivered` },
              { label: 'Gross Sales', value: formatINR(grossSales), sub: 'Delivered value' },
              { label: 'Delivery Fees', value: formatINR(totalDeliveryFees), sub: `Subsidy est. ${formatINR(freeDeliverySubsidy)}` },
              { label: 'Avg Rating', value: avgRating === '—' ? '—' : `${avgRating} ★`, sub: `${ratedOrders.length} ratings` },
              { label: 'Pending Cash', value: formatINR(pendingCash), sub: 'With riders' },
              { label: 'Confirmed Cash', value: formatINR(confirmedCash), sub: 'Settled' },
              { label: 'Active Coupons', value: String(coupons.filter((c) => c.is_active).length), sub: `${coupons.length} total` },
              { label: 'Milk Subs', value: String(activeMilkSubs), sub: `${milkSubs.length} total` },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="p-4 rounded-2xl space-y-1"
                style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
              >
                <p className="text-[11px] font-medium" style={{ color: 'var(--kk-ink-subtle)' }}>
                  {kpi.label}
                </p>
                <p dir="ltr" className="text-xl font-bold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                  {kpi.value}
                </p>
                <p className="text-[10px]" style={{ color: 'var(--kk-ink-muted)' }}>
                  {kpi.sub}
                </p>
              </div>
            ))}
          </div>

          <div
            className="p-5 rounded-2xl space-y-3"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <h2 className="text-sm font-bold" style={{ color: 'var(--kk-ink)' }}>
              Shop-wise Summary
            </h2>
            <div className="divide-y" style={{ borderColor: 'var(--kk-border)' }}>
              {state.shops.map((shop) => {
                const sOrders = state.orders.filter((o) => o.shop_id === shop.id);
                const sSales = sOrders.filter((o) => o.status === 'delivered').reduce((a, b) => a + b.total_inr, 0);
                return (
                  <div key={shop.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                        {pickText(shop.name_i18n, lang)}
                      </span>
                      <span className="ms-2" style={{ color: shop.is_open ? 'var(--kk-status-green)' : 'var(--kk-status-red)' }}>
                        {shop.is_open ? 'Open' : 'Paused'}
                      </span>
                    </div>
                    <span dir="ltr" className="tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                      {sOrders.length} orders · {formatINR(sSales)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB: Coupons & Safety */}
      {adminTab === 'coupons' && (
        <div className="space-y-5">
          <section
            className="p-5 rounded-2xl space-y-4"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
              Promo Coupons
            </h2>
            <form onSubmit={handleAddCoupon} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
              <input
                type="text"
                value={cpnCode}
                onChange={(e) => setCpnCode(e.target.value.toUpperCase())}
                placeholder="CODE (e.g. SAVE30)"
                className="col-span-2 sm:col-span-1 px-3 py-2 rounded-xl text-xs uppercase font-bold"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <select
                value={cpnType}
                onChange={(e) => setCpnType(e.target.value as 'flat' | 'percent')}
                className="px-3 py-2 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              >
                <option value="flat">Flat ₹</option>
                <option value="percent">Percent %</option>
              </select>
              <input
                type="number"
                value={cpnValue}
                onChange={(e) => setCpnValue(e.target.value)}
                placeholder="Value"
                className="px-3 py-2 rounded-xl text-xs tabular-nums"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <input
                type="number"
                value={cpnMin}
                onChange={(e) => setCpnMin(e.target.value)}
                placeholder="Min ₹"
                className="px-3 py-2 rounded-xl text-xs tabular-nums"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <input
                type="text"
                value={cpnLabel}
                onChange={(e) => setCpnLabel(e.target.value)}
                placeholder="Short label"
                className="px-3 py-2 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                Add Coupon
              </button>
            </form>

            <div className="divide-y" style={{ borderColor: 'var(--kk-border)' }}>
              {coupons.map((cpn) => (
                <div key={cpn.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold tracking-wide" style={{ color: 'var(--kk-ink)' }}>
                      {cpn.code}
                    </span>
                    <span className="ms-2" style={{ color: 'var(--kk-ink-muted)' }}>
                      {cpn.discount_type === 'percent' ? `${cpn.value}% off` : `₹${cpn.value} off`} · Min ₹{cpn.min_order_inr}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void exec(
                          () =>
                            adminUpdateConfig({
                              coupons: coupons.map((c) =>
                                c.id === cpn.id ? { ...c, is_active: !c.is_active } : c
                              ),
                            }),
                          `Coupon ${cpn.code} ${cpn.is_active ? 'paused' : 'activated'}.`
                        )
                      }
                      className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                      style={{
                        backgroundColor: cpn.is_active ? 'var(--kk-status-green-soft)' : 'var(--kk-surface-muted)',
                        color: cpn.is_active ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)',
                      }}
                    >
                      {cpn.is_active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void exec(
                          () => adminUpdateConfig({ coupons: coupons.filter((c) => c.id !== cpn.id) }),
                          `Deleted ${cpn.code}.`
                        )
                      }
                      className="p-1.5 rounded-lg cursor-pointer"
                      style={{ color: 'var(--kk-status-red)' }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section
            className="p-5 rounded-2xl space-y-4"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <h2 className="text-base font-bold flex items-center gap-1.5" style={{ color: 'var(--kk-ink)' }}>
              <Ban size={16} style={{ color: 'var(--kk-status-red)' }} />
              COD Safety Limit &amp; Blocked Numbers
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                  Max Cash on Delivery (₹)
                </label>
                <input
                  type="number"
                  value={maxCod}
                  onChange={(e) => setMaxCod(e.target.value)}
                  className="w-36 px-3 py-2 rounded-xl text-xs tabular-nums"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  void exec(
                    () => adminUpdateConfig({ max_cod_order_inr: Math.max(0, Number(maxCod) || 0) }),
                    'COD safety limit saved.'
                  )
                }
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                Save COD Limit
              </button>
            </div>

            <form onSubmit={handleBlockPhone} className="flex flex-wrap gap-2">
              <input
                type="tel"
                value={blockPhoneInput}
                onChange={(e) => setBlockPhoneInput(e.target.value)}
                placeholder="+91 9XXXXXXXXX to block"
                dir="ltr"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-status-red)', color: '#fff' }}
              >
                Block Phone
              </button>
            </form>
            {blockedPhones.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {blockedPhones.map((ph) => (
                  <button
                    key={ph}
                    type="button"
                    onClick={() =>
                      void exec(
                        () => adminUpdateConfig({ blocked_phones: blockedPhones.filter((p) => p !== ph) }),
                        `Unblocked ${ph}.`
                      )
                    }
                    className="px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer"
                    style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
                  >
                    {ph} ×
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: One-Click Local Downloads */}
      {adminTab === 'downloads' && (
        <div className="space-y-4">
          <section
            className="p-5 sm:p-6 rounded-2xl space-y-4"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
              Billing &amp; Full Data Downloads
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
              One tap saves the complete record directly to your phone or computer as a file.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                {
                  format: 'full_json' as ExportFormat,
                  title: 'Complete Backup (.json)',
                  desc: 'All shops, items, orders, billing, staff, riders, coupons & milk subs',
                  icon: Download,
                },
                {
                  format: 'orders_csv' as ExportFormat,
                  title: 'Billing & Orders (.csv)',
                  desc: 'Excel/Sheets file with item totals, fees, coupons, PINs & ratings',
                  icon: FileSpreadsheet,
                },
                {
                  format: 'catalog_csv' as ExportFormat,
                  title: 'Shops & Items (.csv)',
                  desc: 'Every shop, item price, MRP, unit & live stock status',
                  icon: FileSpreadsheet,
                },
                {
                  format: 'settlements_csv' as ExportFormat,
                  title: 'Cash & Settlements (.csv)',
                  desc: 'Rider cash collections, earnings & shop payout status',
                  icon: FileSpreadsheet,
                },
              ] as const
            ).map(({ format, title, desc, icon: Icon }) => (
              <button
                key={format}
                type="button"
                disabled={downloadingFormat !== null}
                onClick={() => void handleDownload(format)}
                className="p-4 rounded-2xl text-start flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60 kk-morph-btn"
                style={{
                  backgroundColor: 'var(--kk-canvas)',
                  border: '1px solid var(--kk-border)',
                }}
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold" style={{ color: 'var(--kk-ink)' }}>
                    {title}
                  </p>
                  <p className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--kk-ink-muted)' }}>
                    {desc}
                  </p>
                </div>
                <span
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--kk-primary)',
                    color: 'var(--kk-primary-contrast)',
                  }}
                >
                  <Icon size={17} aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>
        </section>

        <section
          className="p-5 sm:p-6 rounded-2xl space-y-4"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                Automated Weekly Export · Monday 3:00 AM IST
              </h2>
              <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
                Runs quietly in a separate off-peak background archive every Monday at <strong>3:00 AM IST</strong> so live customer traffic is never slowed down.
                {weeklyExports?.schedule?.next_run_label && (
                  <> Next scheduled run: <strong>{weeklyExports.schedule.next_run_label}</strong>.</>
                )}
              </p>
            </div>
            <button
              type="button"
              disabled={weeklyExportBusy}
              onClick={() => {
                playClickTick();
                setWeeklyExportBusy(true);
                void adminRunWeeklyExport()
                  .then((res) => {
                    setWeeklyExports({ schedule: res.schedule, archives: res.archives });
                    playSuccessChime();
                    setNotice(
                      `Weekly export saved (${res.csv_file} & ${res.json_file})${
                        res.delivered_email ? ' · emailed' : ''
                      }${res.delivered_webhook ? ' · webhook sent' : ''}.`
                    );
                  })
                  .catch((err) => {
                    setNotice(err instanceof Error ? err.message : 'Unable to run weekly export.');
                  })
                  .finally(() => setWeeklyExportBusy(false));
              }}
              className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0 disabled:opacity-50 kk-morph-btn"
              style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
            >
              {weeklyExportBusy ? 'Saving Archive...' : 'Run Export Now'}
            </button>
          </div>

          {weeklyExports && weeklyExports.archives.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs kk-clean-table">
                <thead>
                  <tr className="text-start" style={{ color: 'var(--kk-ink-subtle)' }}>
                    <th className="py-2 pe-3 font-semibold text-start">Archive File</th>
                    <th className="py-2 px-3 font-semibold text-start">Type</th>
                    <th className="py-2 px-3 font-semibold text-start">Orders</th>
                    <th className="py-2 ps-3 font-semibold text-end">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {weeklyExports.archives.map((item) => (
                    <tr key={item.filename}>
                      <td className="py-2.5 pe-3 font-medium" style={{ color: 'var(--kk-ink)' }}>
                        {item.filename}
                      </td>
                      <td className="py-2.5 px-3 uppercase" style={{ color: 'var(--kk-ink-muted)' }}>
                        {item.format}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                        {item.summary ? `${item.summary.total_orders} orders` : '—'}
                      </td>
                      <td className="py-2.5 ps-3 text-end">
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            void adminDownloadWeeklyExportFile(item.filename).catch((err) =>
                              setNotice(err instanceof Error ? err.message : 'Download failed.')
                            );
                          }}
                          className="text-xs font-semibold underline underline-offset-4 cursor-pointer"
                          style={{ color: 'var(--kk-primary)' }}
                        >
                          Download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p
              className="kk-empty-rise text-xs py-3 px-4 rounded-xl"
              style={{ backgroundColor: 'var(--kk-canvas)', color: 'var(--kk-ink-muted)' }}
            >
              No weekly archives created yet. The next automatic run is scheduled for Monday at 3:00 AM IST, or tap <strong>Run Export Now</strong> to test immediately.
            </p>
          )}
        </section>
        </div>
      )}

      {/* TAB: App & Maintenance */}
      {adminTab === 'app' && (
        <div className="space-y-4">
          <section
            className="p-5 rounded-2xl space-y-3"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                  Automatic GitHub App Updates
                </h2>
                <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
                  Every time you push changes to GitHub (<code>main</code>), Android builds automatically and notifies older apps to download the new APK. No manual version entry needed.
                </p>
              </div>
              <button
                type="button"
                disabled={checkingGithubUpdate}
                onClick={() => {
                  playClickTick();
                  setCheckingGithubUpdate(true);
                  void refreshLatestGithubRelease(true)
                    .then(async (res) => {
                      await onRefresh();
                      setNotice(
                        res.release
                          ? `Latest GitHub release: v${res.release.version}`
                          : 'No GitHub APK release published yet — push to main to trigger a build.'
                      );
                    })
                    .catch(() => {
                      setNotice('Could not reach GitHub releases right now.');
                    })
                    .finally(() => setCheckingGithubUpdate(false));
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--kk-primary-soft)',
                  color: 'var(--kk-primary)',
                  border: '1px solid var(--kk-primary)',
                }}
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>{checkingGithubUpdate ? 'Checking...' : 'Check GitHub Now'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div
                className="p-3 rounded-xl"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
              >
                <p style={{ color: 'var(--kk-ink-muted)' }}>Installed App Version</p>
                <p dir="ltr" className="text-sm font-bold mt-0.5 tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                  v{APP_VERSION}
                </p>
              </div>
              <div
                className="p-3 rounded-xl"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
              >
                <p style={{ color: 'var(--kk-ink-muted)' }}>Latest GitHub Release</p>
                <p dir="ltr" className="text-sm font-bold mt-0.5 tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                  {state.config.latest_app_version ? `v${state.config.latest_app_version}` : `v${APP_VERSION}`}
                </p>
              </div>
            </div>

            <div
              className="p-3 rounded-xl text-[11px] leading-relaxed"
              style={{ backgroundColor: 'var(--kk-status-amber-soft)', color: 'var(--kk-ink)' }}
            >
              <strong>Updating without uninstalling older APK:</strong> In GitHub → Settings → Secrets and variables → Actions, set the 4 permanent signing secrets once (<code>KEYSTORE_BASE64</code>, <code>KEYSTORE_PASSWORD</code>, <code>KEY_ALIAS</code>, <code>KEY_PASSWORD</code>). That gives every pushed APK the exact same digital signature so Android installs updates right over the old app.
            </div>
          </section>

          <section
            className="p-5 rounded-2xl space-y-4"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
              App Maintenance Switch
            </h2>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
                <input
                  type="checkbox"
                  checked={maintMode}
                  onChange={(e) => setMaintMode(e.target.checked)}
                />
                Pause app for maintenance
              </label>
              <input
                type="text"
                value={maintMsg}
                onChange={(e) => setMaintMsg(e.target.value)}
                placeholder="Maintenance message"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  void exec(
                    () =>
                      adminUpdateConfig({
                        maintenance_mode: maintMode,
                        maintenance_message: maintMsg.trim(),
                      }),
                    'Maintenance settings saved.'
                  )
                }
                className="px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                Save Maintenance Settings
              </button>
            </div>
          </section>
        </div>
      )}

      {/* TAB: Monthly Milk Subscriptions & Plan Pricing */}
      {adminTab === 'milk' && (
        <div className="space-y-5">
          <section
            className="p-5 rounded-2xl space-y-4"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                Monthly Milk Plan Pricing &amp; Start Advance
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
                Customers subscribe by months (1–12 months) and pay this upfront advance percentage to start.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const nextPct = clampAdvancePct(Number(advancePctInput));
                void exec(
                  () => adminUpdateConfig({ milk_sub_advance_pct: nextPct }),
                  `Start advance set to ${nextPct}% of plan total.`
                );
              }}
              className="flex flex-wrap items-end gap-3 p-3.5 rounded-2xl"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
            >
              <div>
                <label
                  htmlFor="admin-milk-advance-pct"
                  className="block text-[11px] font-semibold mb-1"
                  style={{ color: 'var(--kk-ink-muted)' }}
                >
                  Start Advance (% of plan total, 10–100%)
                </label>
                <input
                  id="admin-milk-advance-pct"
                  type="number"
                  min={10}
                  max={100}
                  dir="ltr"
                  value={advancePctInput}
                  onChange={(e) => setAdvancePctInput(e.target.value)}
                  className="w-40 px-3 py-2 rounded-xl text-sm font-semibold tabular-nums"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    border: '1px solid var(--kk-border)',
                    color: 'var(--kk-ink)',
                  }}
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                Save Advance %
              </button>
            </form>

            <div className="space-y-2">
              <p className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
                Milk Item &amp; Monthly Subscription Rates
              </p>
              <div className="divide-y rounded-2xl overflow-hidden" style={{ border: '1px solid var(--kk-border)' }}>
                {state.products.filter(isMilkProduct).map((prod) => {
                  const shop = state.shops.find((s) => s.id === prod.shop_id);
                  const draft = milkPriceDrafts[prod.id] ?? {
                    price: String(prod.price_inr),
                    monthly: String(getEffectiveMonthlySubPrice(prod)),
                  };
                  return (
                    <div
                      key={prod.id}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                      style={{ backgroundColor: 'var(--kk-canvas)', borderColor: 'var(--kk-border)' }}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                          {pickText(prod.name_i18n, lang)}
                        </p>
                        <p style={{ color: 'var(--kk-ink-subtle)' }}>
                          {shop ? pickText(shop.name_i18n, lang) : 'Shop'} · {prod.unit_label}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <div>
                          <label className="block text-[10px] mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                            Item Price (₹)
                          </label>
                          <input
                            type="number"
                            min={1}
                            dir="ltr"
                            value={draft.price}
                            onChange={(e) =>
                              setMilkPriceDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, price: e.target.value },
                              }))
                            }
                            className="w-24 px-2.5 py-1.5 rounded-lg text-xs font-semibold tabular-nums"
                            style={{
                              backgroundColor: 'var(--kk-surface)',
                              border: '1px solid var(--kk-border)',
                              color: 'var(--kk-ink)',
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] mb-0.5" style={{ color: 'var(--kk-primary)' }}>
                            Monthly Sub (₹/mo)
                          </label>
                          <input
                            type="number"
                            min={1}
                            dir="ltr"
                            value={draft.monthly}
                            onChange={(e) =>
                              setMilkPriceDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, monthly: e.target.value },
                              }))
                            }
                            className="w-28 px-2.5 py-1.5 rounded-lg text-xs font-semibold tabular-nums"
                            style={{
                              backgroundColor: 'var(--kk-primary-soft)',
                              border: '1px solid var(--kk-primary)',
                              color: 'var(--kk-primary)',
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextPrice = Math.max(1, Math.round(Number(draft.price) || prod.price_inr));
                            const nextMonthly = Math.max(1, Math.round(Number(draft.monthly) || nextPrice * 30));
                            void exec(
                              () =>
                                patchShopProduct(prod.id, {
                                  price_inr: nextPrice,
                                  monthly_sub_price_inr: nextMonthly,
                                }),
                              `Updated ${pickText(prod.name_i18n, lang)} pricing.`
                            );
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                        >
                          Save Milk Prices
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section
            className="p-5 rounded-2xl space-y-3"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
              Monthly Milk Subscriptions
            </h2>
            {milkSubs.length === 0 ? (
              <p className="text-xs py-6 text-center" style={{ color: 'var(--kk-ink-muted)' }}>
                No monthly milk subscriptions yet. Residents can subscribe only from Milk product pages.
              </p>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--kk-border)' }}>
                {milkSubs.map((rawSub) => {
                  const sub = normalizeMilkSubscriptionRecord(rawSub, state.config.milk_sub_advance_pct);
                  const advancePaid = sub.payment_status === 'advance_paid';
                  return (
                    <div key={sub.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                          {sub.qty}× {sub.product_title} ·{' '}
                          <span dir="ltr">
                            {sub.months} {sub.months === 1 ? 'Month' : 'Months'}
                          </span>{' '}
                          · {sub.slot === 'morning_6_8' ? 'Morning 6–8 AM' : 'Evening 5–7 PM'}
                        </p>
                        <p style={{ color: 'var(--kk-ink-muted)' }}>
                          {sub.customer_name} · C{sub.complex_id} {sub.block_tower} {sub.flat_no} ·{' '}
                          <span dir="ltr">{sub.starts_on} → {sub.ends_on}</span>
                        </p>
                        <p dir="ltr" className="tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                          {formatINR(sub.monthly_price_inr)}/mo · Total {formatINR(sub.total_amount_inr)} · Start Advance ({sub.advance_pct}%):{' '}
                          <strong style={{ color: 'var(--kk-primary)' }}>{formatINR(sub.upfront_amount_inr)}</strong> ({sub.payment_mode === 'upi' || sub.payment_mode === 'rider_qr' ? 'Shop UPI' : 'Cash'}) · Balance {formatINR(sub.remaining_balance_inr)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void exec(
                              () =>
                                updateMilkSubscription(sub.id, {
                                  payment_status: advancePaid ? 'advance_pending' : 'advance_paid',
                                }),
                              advancePaid ? 'Marked advance pending.' : 'Marked start advance paid.'
                            )
                          }
                          className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                          style={{
                            backgroundColor: advancePaid
                              ? 'var(--kk-status-green-soft)'
                              : 'var(--kk-status-amber-soft)',
                            color: advancePaid ? 'var(--kk-status-green)' : 'var(--kk-accent-ink)',
                          }}
                        >
                          {advancePaid ? 'Advance Paid' : 'Mark Advance Paid'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(
                              () =>
                                updateMilkSubscription(sub.id, {
                                  status: sub.status === 'active' ? 'paused' : 'active',
                                }),
                              `Subscription ${sub.status === 'active' ? 'paused' : 'resumed'}.`
                            )
                          }
                          className="px-2.5 py-1 rounded-lg font-semibold cursor-pointer"
                          style={{
                            backgroundColor: sub.status === 'active' ? 'var(--kk-status-green-soft)' : 'var(--kk-surface-muted)',
                            color: sub.status === 'active' ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)',
                          }}
                        >
                          {sub.status === 'active' ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete subscription ${sub.id}`}
                          onClick={() => void exec(() => deleteMilkSubscription(sub.id), 'Subscription removed.')}
                          className="p-1.5 rounded-lg cursor-pointer"
                          style={{ color: 'var(--kk-status-red)' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Economics & Version Form (shown on Charges & Layout tab) */}
      {adminTab === 'pricing' && (
      <>
      <form
        onSubmit={handleSaveConfig}
        className="p-5 rounded-2xl space-y-4"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
              Free delivery (₹)
            </label>
            <input
              type="number"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
              Small slab (1–3 items ₹)
            </label>
            <input
              type="number"
              value={slabSmall}
              onChange={(e) => setSlabSmall(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
              Mid slab (4–6 items ₹)
            </label>
            <input
              type="number"
              value={slabMedium}
              onChange={(e) => setSlabMedium(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
              Large slab (7+ items ₹)
            </label>
            <input
              type="number"
              value={slabLarge}
              onChange={(e) => setSlabLarge(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
              Commission (%)
            </label>
            <input
              type="number"
              min={0}
              max={50}
              value={commissionPct}
              onChange={(e) => setCommissionPct(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
              Min app version
            </label>
            <input
              type="text"
              value={minVersion}
              onChange={(e) => setMinVersion(e.target.value)}
              dir="ltr"
              className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>
        </div>

        <div className="pt-3 flex flex-wrap items-center gap-3" style={{ borderTop: '1px solid var(--kk-border)' }}>
          <label className="inline-flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
            <input
              type="checkbox"
              checked={surgeEnabled}
              onChange={(e) => setSurgeEnabled(e.target.checked)}
            />
            Rain / Busy Hour Surge
          </label>
          <input
            type="number"
            value={surgeFee}
            onChange={(e) => setSurgeFee(e.target.value)}
            placeholder="Fee ₹"
            className="w-24 px-3 py-1.5 rounded-xl text-xs tabular-nums"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
          />
          <input
            type="text"
            value={surgeNote}
            onChange={(e) => setSurgeNote(e.target.value)}
            placeholder="Surge label"
            className="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl text-xs"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
          >
            {dict.save} Rules
          </button>
        </div>
      </form>

      {/* App Layout & Storefront Studio */}
      <section
        aria-label="App Layout & Storefront Studio"
        className="p-5 sm:p-6 rounded-3xl space-y-5"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p
              className="text-xs font-semibold inline-flex items-center gap-1.5"
              style={{ color: 'var(--kk-primary)' }}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span>App Layout &amp; Storefront Studio</span>
            </p>
            <h2 className="text-lg sm:text-xl font-bold mt-0.5" style={{ color: 'var(--kk-ink)' }}>
              Control Home, Search &amp; Map Layouts
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
              By default, Home auto-optimizes into a modern e-commerce layout. Customize or reorder any section live.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setLayoutDraft(DEFAULT_LAYOUT_CONFIG);
                setLayoutDirty(false);
                void exec(
                  () => adminUpdateConfig({ layout: DEFAULT_LAYOUT_CONFIG }),
                  'Reset to Auto Smart E-Commerce layout.'
                );
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer kk-morph-btn"
              style={{
                backgroundColor: 'var(--kk-surface-muted)',
                color: 'var(--kk-ink)',
                border: '1px solid var(--kk-border)',
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Reset to Auto E-Commerce</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const normalized = normalizeLayoutConfig(layoutDraft);
                setLayoutDraft(normalized);
                setLayoutDirty(false);
                void exec(
                  () => adminUpdateConfig({ layout: normalized }),
                  'App layouts published to all customers.'
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer kk-morph-btn"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>{layoutDirty ? 'Save & Publish Layout' : 'Save Layout'}</span>
            </button>
          </div>
        </div>

        {/* Home Mode Presets */}
        <div className="space-y-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
            Home Screen Preset
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'smart_ecommerce' as HomeLayoutMode,
                  title: 'Auto Smart E-Commerce',
                  desc: 'Visual category tiles, popular shelf & 2-col product grid',
                },
                {
                  id: 'editorial' as HomeLayoutMode,
                  title: 'Classic Editorial',
                  desc: 'Full welcome banner & classic storefront presentation',
                },
                {
                  id: 'compact_express' as HomeLayoutMode,
                  title: 'Express Grocery',
                  desc: 'Fast, ultra-dense shopping with minimal banners',
                },
              ] as const
            ).map((preset) => {
              const active = layoutDraft.home_mode === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    playClickTick();
                    updateDraft((prev) => ({ ...prev, home_mode: preset.id }));
                  }}
                  className="p-3.5 rounded-2xl text-start cursor-pointer kk-morph-btn"
                  style={{
                    backgroundColor: active ? 'var(--kk-primary-soft)' : 'var(--kk-canvas)',
                    border: `1.5px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                  }}
                >
                  <p
                    className="text-xs font-bold"
                    style={{ color: active ? 'var(--kk-primary)' : 'var(--kk-ink)' }}
                  >
                    {preset.title}
                  </p>
                  <p className="text-[11px] mt-1 leading-snug" style={{ color: 'var(--kk-ink-muted)' }}>
                    {preset.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Auto-adapt + Mobile Grid + Card Density */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => {
              playClickTick();
              updateDraft((prev) => ({ ...prev, auto_optimize_home: !prev.auto_optimize_home }));
            }}
            className="p-3.5 rounded-2xl text-start flex items-center justify-between gap-2 cursor-pointer"
            style={{
              backgroundColor: 'var(--kk-canvas)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
                Auto-Adapt While Searching
              </p>
              <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                Collapse promos automatically when customer searches or filters
              </p>
            </div>
            <span
              className="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
              style={{
                backgroundColor: layoutDraft.auto_optimize_home
                  ? 'var(--kk-primary)'
                  : 'var(--kk-surface-muted)',
                color: layoutDraft.auto_optimize_home
                  ? 'var(--kk-primary-contrast)'
                  : 'var(--kk-ink-muted)',
              }}
            >
              {layoutDraft.auto_optimize_home ? 'ON' : 'OFF'}
            </span>
          </button>

          <div
            className="p-3.5 rounded-2xl space-y-2"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
              Mobile Products Per Row (2–4)
            </p>
            <p className="text-[11px] leading-snug" style={{ color: 'var(--kk-ink-muted)' }}>
              2 shows classic cards · 3–4 shows compact square-style cards.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'two_col' as MobileProductGridMode, label: '2 Items / Row' },
                  { id: 'three_col' as MobileProductGridMode, label: '3 Items / Row' },
                  { id: 'four_col' as MobileProductGridMode, label: '4 Items / Row' },
                  { id: 'list' as MobileProductGridMode, label: 'List Rows' },
                ] as const
              ).map((opt) => {
                const active = layoutDraft.mobile_grid === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      updateDraft((prev) => ({ ...prev, mobile_grid: opt.id }));
                    }}
                    className="py-1.5 px-2 rounded-xl text-[11px] font-semibold cursor-pointer kk-morph-chip"
                    style={{
                      backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                      color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                      border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="p-3.5 rounded-2xl space-y-2"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
              Card Spacing Density
            </p>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'comfortable' as CardDensityMode, label: 'Comfortable' },
                  { id: 'compact' as CardDensityMode, label: 'Compact' },
                ] as const
              ).map((opt) => {
                const active = layoutDraft.card_density === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      updateDraft((prev) => ({ ...prev, card_density: opt.id }));
                    }}
                    className="flex-1 py-1.5 px-2 rounded-xl text-[11px] font-semibold cursor-pointer kk-morph-chip"
                    style={{
                      backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                      color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                      border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Home Section Order & Show/Hide */}
        <div className="space-y-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
            Home Screen Section Order &amp; Visibility
          </p>
          <div
            className="rounded-2xl divide-y overflow-hidden"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            {layoutDraft.home_sections.map((section, idx) => {
              const meta = SECTION_LABELS[section.id];
              const isCatalog = section.id === 'catalog';
              return (
                <div
                  key={section.id}
                  className="p-3 flex items-center justify-between gap-3"
                  style={{ borderColor: 'var(--kk-border)' }}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold truncate ${section.visible ? '' : 'opacity-55'}`}
                      style={{ color: 'var(--kk-ink)' }}
                    >
                      {idx + 1}. {meta.title}
                    </p>
                    <p className="text-[11px] truncate" style={{ color: 'var(--kk-ink-subtle)' }}>
                      {meta.hint}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveHomeSection(idx, -1)}
                      aria-label={`Move ${meta.title} up`}
                      className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-35"
                      style={{ backgroundColor: 'var(--kk-surface)', color: 'var(--kk-ink)' }}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === layoutDraft.home_sections.length - 1}
                      onClick={() => moveHomeSection(idx, 1)}
                      aria-label={`Move ${meta.title} down`}
                      className="w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-35"
                      style={{ backgroundColor: 'var(--kk-surface)', color: 'var(--kk-ink)' }}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={isCatalog}
                      onClick={() => toggleHomeSectionVisibility(section.id)}
                      aria-label={section.visible ? `Hide ${meta.title}` : `Show ${meta.title}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-65"
                      style={{
                        backgroundColor: section.visible
                          ? 'var(--kk-primary-soft)'
                          : 'var(--kk-surface-muted)',
                        color: section.visible ? 'var(--kk-primary)' : 'var(--kk-ink-muted)',
                      }}
                    >
                      {section.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                      <span>{isCatalog ? 'Always On' : section.visible ? 'Shown' : 'Hidden'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Search Page + Map Page + Storefront Banner Notice */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div
            className="p-3.5 rounded-2xl space-y-2.5"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
              Search Page Layout
            </p>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'bento' as SearchPageLayoutMode, label: 'Varied Bento' },
                  { id: 'grid' as SearchPageLayoutMode, label: 'Uniform Grid' },
                  { id: 'list' as SearchPageLayoutMode, label: 'Compact List' },
                ] as const
              ).map((opt) => {
                const active = layoutDraft.search_layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      updateDraft((prev) => ({ ...prev, search_layout: opt.id }));
                    }}
                    className="flex-1 py-1.5 px-2 rounded-xl text-[11px] font-semibold cursor-pointer kk-morph-chip"
                    style={{
                      backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                      color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                      border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                playClickTick();
                updateDraft((prev) => ({
                  ...prev,
                  show_search_recommendations: !prev.show_search_recommendations,
                }));
              }}
              className="w-full py-1.5 px-2.5 rounded-xl text-[11px] font-medium flex items-center justify-between cursor-pointer"
              style={{ backgroundColor: 'var(--kk-surface)', color: 'var(--kk-ink)' }}
            >
              <span>Pre-search recommendations</span>
              <span style={{ color: 'var(--kk-primary)' }}>
                {layoutDraft.show_search_recommendations ? 'Shown' : 'Direct Grid'}
              </span>
            </button>
          </div>

          <div
            className="p-3.5 rounded-2xl space-y-2.5"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
              Complex Map Layout
            </p>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'zones' as MapPageLayoutMode, label: 'Complex 1–3 Board' },
                  { id: 'list' as MapPageLayoutMode, label: 'Compact Shop List' },
                ] as const
              ).map((opt) => {
                const active = layoutDraft.map_layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      updateDraft((prev) => ({ ...prev, map_layout: opt.id }));
                    }}
                    className="flex-1 py-1.5 px-2 rounded-xl text-[11px] font-semibold cursor-pointer kk-morph-chip"
                    style={{
                      backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                      color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                      border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="p-3.5 rounded-2xl space-y-2"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <label
              htmlFor="admin-banner-note"
              className="block text-xs font-semibold"
              style={{ color: 'var(--kk-ink)' }}
            >
              Storefront Notice Strip (Optional)
            </label>
            <input
              id="admin-banner-note"
              type="text"
              maxLength={140}
              value={layoutDraft.home_banner_note}
              onChange={(e) =>
                updateDraft((prev) => ({ ...prev, home_banner_note: e.target.value }))
              }
              placeholder="e.g. Fresh milk & greens arrived at 6 AM!"
              className="w-full px-3 py-2 rounded-xl text-xs"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                color: 'var(--kk-ink)',
              }}
            />
          </div>
        </div>

        {/* Simple Top Hero Banner Style & Photo Studio */}
        <div
          className="p-4 rounded-2xl space-y-3.5"
          style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold" style={{ color: 'var(--kk-ink)' }}>
                Top Home Poster Style &amp; Photo
              </h3>
              <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                Pick how the top poster looks and optionally upload your own headline photo.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                { id: 'classic' as HeroStyleMode, label: 'Classic Editorial', hint: 'Warm card + arched photo' },
                { id: 'minimal' as HeroStyleMode, label: 'Minimal Compact', hint: 'Short strip, shows items sooner' },
                { id: 'spotlight' as HeroStyleMode, label: 'Full Photo Spotlight', hint: 'Wide poster banner with dark overlay' },
              ] as const
            ).map((styleOpt) => {
              const active = (layoutDraft.hero_style || 'classic') === styleOpt.id;
              return (
                <button
                  key={styleOpt.id}
                  type="button"
                  onClick={() => {
                    playClickTick();
                    updateDraft((prev) => ({ ...prev, hero_style: styleOpt.id }));
                  }}
                  className="p-3 rounded-xl text-start cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--kk-primary-soft)' : 'var(--kk-surface)',
                    border: `1.5px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                  }}
                >
                  <p className="text-xs font-bold" style={{ color: active ? 'var(--kk-primary)' : 'var(--kk-ink)' }}>
                    {styleOpt.label}
                  </p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                    {styleOpt.hint}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              maxLength={80}
              value={layoutDraft.hero_title || ''}
              onChange={(e) => updateDraft((prev) => ({ ...prev, hero_title: e.target.value }))}
              placeholder="Custom poster title (leave blank for default)"
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
            <input
              type="text"
              maxLength={140}
              value={layoutDraft.hero_subtitle || ''}
              onChange={(e) => updateDraft((prev) => ({ ...prev, hero_subtitle: e.target.value }))}
              placeholder="Custom short subtitle (optional)"
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)', border: '1px solid var(--kk-primary)' }}
            >
              <ImagePlus size={14} aria-hidden="true" />
              <span>{uploadingHeroImg ? 'Uploading...' : 'Upload Top Poster Photo'}</span>
              <input
                type="file"
                accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                className="sr-only"
                disabled={uploadingHeroImg}
                onChange={(e) => {
                  const input = e.currentTarget;
                  void handleHeroImageUpload(input.files?.[0]).finally(() => {
                    input.value = '';
                  });
                }}
              />
            </label>
            {layoutDraft.hero_image_url && (
              <div className="flex items-center gap-2">
                <img
                  src={resolveAssetUrl(layoutDraft.hero_image_url)}
                  alt="Custom Hero Poster"
                  className="w-16 h-10 rounded-lg object-cover"
                />
                <button
                  type="button"
                  onClick={() => updateDraft((prev) => ({ ...prev, hero_image_url: '' }))}
                  className="text-xs underline cursor-pointer"
                  style={{ color: 'var(--kk-status-red)' }}
                >
                  Use Default Photo
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="hero-linked-product" className="block text-[11px] font-semibold" style={{ color: 'var(--kk-ink)' }}>
              Click Poster Image to Open Product (Optional — no extra buttons)
            </label>
            <select
              id="hero-linked-product"
              value={layoutDraft.hero_product_id || ''}
              onChange={(e) => updateDraft((prev) => ({ ...prev, hero_product_id: e.target.value }))}
              className="w-full sm:w-auto min-w-[240px] px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border-strong)', color: 'var(--kk-ink)' }}
            >
              <option value="">No product link (image only)</option>
              {state.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {pickText(p.name_i18n, lang)} · {formatINR(p.price_inr)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Home Offer Posters Builder (up to 3 linked products with Left/Right placement) */}
        <div
          className="p-4 rounded-2xl space-y-4"
          style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
        >
          <div>
            <h3 className="text-sm font-bold" style={{ color: 'var(--kk-ink)' }}>
              Home Offer Posters (Clickable Image — No Buttons)
            </h3>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
              Upload a wide poster and link 1 to 3 items. Tapping the poster image (or its Left / Right side) opens that product directly with zero clutter buttons.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              maxLength={70}
              value={offerTitle}
              onChange={(e) => setOfferTitle(e.target.value)}
              placeholder="Offer headline (e.g. Weekend Fresh Deal)"
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
            <input
              type="text"
              maxLength={24}
              value={offerBadge}
              onChange={(e) => setOfferBadge(e.target.value)}
              placeholder="Badge (e.g. Save ₹30)"
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
            <input
              type="text"
              maxLength={120}
              value={offerSubtitle}
              onChange={(e) => setOfferSubtitle(e.target.value)}
              placeholder="Short offer note (optional)"
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)', border: '1px solid var(--kk-primary)' }}
            >
              <ImagePlus size={14} aria-hidden="true" />
              <span>{uploadingOfferImg ? 'Uploading...' : offerPosterUrl ? 'Change Offer Poster' : 'Upload Offer Poster'}</span>
              <input
                type="file"
                accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                className="sr-only"
                disabled={uploadingOfferImg}
                onChange={(e) => {
                  const input = e.currentTarget;
                  void handleOfferImageUpload(input.files?.[0]).finally(() => {
                    input.value = '';
                  });
                }}
              />
            </label>
            {offerPosterUrl && (
              <img
                src={resolveAssetUrl(offerPosterUrl)}
                alt="Offer poster preview"
                className="h-12 w-24 rounded-xl object-cover"
                style={{ border: '1px solid var(--kk-border)' }}
              />
            )}
          </div>

          <div
            className="p-3 rounded-xl space-y-2.5"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <p className="text-[11px] font-semibold" style={{ color: 'var(--kk-ink)' }}>
              Link Products ({offerLinks.length}/3)
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={offerPickProductId}
                onChange={(e) => setOfferPickProductId(e.target.value)}
                className="flex-1 min-w-[160px] px-2.5 py-2 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              >
                {state.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {pickText(p.name_i18n, lang)} (₹{p.price_inr})
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-xl p-0.5" style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}>
                {(['left', 'right'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setOfferPickSide(side)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold capitalize cursor-pointer"
                    style={{
                      backgroundColor: offerPickSide === side ? 'var(--kk-primary)' : 'transparent',
                      color: offerPickSide === side ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                    }}
                  >
                    {side} Side
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={offerLinks.length >= 3}
                onClick={handleAddOfferLink}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-45"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                <Plus size={13} /> Link Item
              </button>
            </div>

            {offerLinks.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {offerLinks.map((lnk) => {
                  const prod = state.products.find((p) => p.id === lnk.product_id);
                  return (
                    <span
                      key={lnk.product_id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
                      style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)' }}
                    >
                      <span>{prod ? pickText(prod.name_i18n, lang) : lnk.product_id}</span>
                      <span className="uppercase text-[9px] px-1.5 py-0.5 rounded bg-white/70">
                        {lnk.side}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setOfferLinks((prev) => prev.filter((x) => x.product_id !== lnk.product_id))
                        }
                        className="cursor-pointer font-bold"
                        aria-label="Remove linked product"
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handlePublishOfferPoster}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
          >
            <Plus size={14} aria-hidden="true" />
            <span>Add &amp; Publish Offer Poster</span>
          </button>

          {(layoutDraft.home_offers || []).length > 0 && (
            <div className="space-y-2 pt-2" style={{ borderTop: '1px solid var(--kk-border)' }}>
              <p className="text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
                Published Offer Posters ({(layoutDraft.home_offers || []).length})
              </p>
              <div className="space-y-2">
                {(layoutDraft.home_offers || []).map((offer) => (
                  <div
                    key={offer.id}
                    className="p-2.5 rounded-xl flex items-center justify-between gap-3 text-xs"
                    style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {offer.poster_image_url && (
                        <img
                          src={resolveAssetUrl(offer.poster_image_url)}
                          alt={offer.title}
                          className="w-12 h-9 rounded-lg object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold truncate" style={{ color: 'var(--kk-ink)' }}>
                          {offer.title}
                        </p>
                        <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                          {offer.links.length} linked item{offer.links.length === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const nextLayout = normalizeLayoutConfig({
                            ...layoutDraft,
                            home_offers: (layoutDraft.home_offers || []).map((o) =>
                              o.id === offer.id ? { ...o, is_active: !o.is_active } : o
                            ),
                          });
                          setLayoutDraft(nextLayout);
                          setLayoutDirty(false);
                          void exec(() => adminUpdateConfig({ layout: nextLayout }), 'Offer visibility updated.');
                        }}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                        style={{
                          backgroundColor: offer.is_active ? 'var(--kk-status-green-soft)' : 'var(--kk-surface-muted)',
                          color: offer.is_active ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)',
                        }}
                      >
                        {offer.is_active ? 'Shown' : 'Hidden'}
                      </button>
                      <HoldConfirmButton
                        label={`Hold to delete ${offer.title}`}
                        holdingLabel="Hold..."
                        holdMs={950}
                        onConfirm={() => {
                          const nextLayout = normalizeLayoutConfig({
                            ...layoutDraft,
                            home_offers: (layoutDraft.home_offers || []).filter((o) => o.id !== offer.id),
                          });
                          setLayoutDraft(nextLayout);
                          setLayoutDirty(false);
                          void exec(() => adminUpdateConfig({ layout: nextLayout }), 'Offer poster deleted.');
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        <span>Hold</span>
                      </HoldConfirmButton>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
      </>
      )}

      {/* Shops & Shopkeepers, Delivery Drivers, Authorizing & Categories */}
      {adminTab === 'shops' && (
      <div className="space-y-4">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {(
            [
              { id: 'shops', label: `Shops (${state.shops.length})`, icon: Store },
              { id: 'drivers', label: `Drivers (${state.riders.length})`, icon: Bike },
              { id: 'authorize', label: `Authorize (${state.staff_allowlist.length})`, icon: ShieldCheck },
              { id: 'categories', label: `Categories (${categories.length})`, icon: Tag },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = peopleSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  playClickTick();
                  setPeopleSection(id);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                  color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                  border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* SECTION: Product Categories */}
        {peopleSection === 'categories' && (
          <section
            className="p-4 sm:p-5 rounded-2xl space-y-3"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                  Product Categories
                </h2>
                <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                  Add or remove categories shown to customers and shopkeepers.
                </p>
              </div>
              <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                {categories.length} active
              </span>
            </div>

            <form onSubmit={handleAddCategory} className="space-y-2.5">
              <div className="flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  value={newCategoryLabel}
                  onChange={(e) => setNewCategoryLabel(e.target.value)}
                  placeholder="New category (e.g. Fruits, Bakery, Pooja)"
                  className="flex-1 min-w-[180px] px-3 py-2 rounded-xl text-xs sm:text-sm"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
                <label
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer shrink-0"
                  style={{
                    backgroundColor: 'var(--kk-canvas)',
                    border: '1px solid var(--kk-border-strong)',
                    color: 'var(--kk-ink)',
                    opacity: uploadingCategoryImg ? 0.6 : 1,
                  }}
                >
                  <ImagePlus size={14} aria-hidden="true" />
                  <span>{uploadingCategoryImg ? 'Uploading...' : newCategoryImage ? 'Change Image' : 'Upload Image'}</span>
                  <input
                    type="file"
                    accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                    className="sr-only"
                    disabled={uploadingCategoryImg}
                    onChange={(e) => {
                      const input = e.currentTarget;
                      const file = input.files?.[0];
                      void handleCategoryImageUpload(file).finally(() => {
                        input.value = '';
                      });
                    }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={uploadingCategoryImg}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60"
                  style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>Add Category</span>
                </button>
              </div>
              {newCategoryImage && (
                <div className="flex items-center gap-2.5 text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                  <img
                    src={resolveAssetUrl(newCategoryImage)}
                    alt="Category preview"
                    className="w-10 h-10 rounded-xl object-cover"
                    referrerPolicy="no-referrer"
                  />
                  <span>Image ready for new category</span>
                  <button
                    type="button"
                    onClick={() => setNewCategoryImage('')}
                    className="underline cursor-pointer"
                    style={{ color: 'var(--kk-status-red)' }}
                  >
                    Remove
                  </button>
                </div>
              )}
            </form>

            <div className="flex flex-wrap gap-2 pt-1">
              {categories.map((cat) => {
                const confirming = confirmDeleteCatId === cat.id;
                return (
                  <div
                    key={cat.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: `1px solid ${confirming ? 'var(--kk-status-red)' : 'var(--kk-border)'}`,
                      color: 'var(--kk-ink)',
                    }}
                  >
                    {cat.image && (
                      <img
                        src={resolveAssetUrl(cat.image)}
                        alt=""
                        aria-hidden="true"
                        className="w-5 h-5 rounded-md object-cover shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <span>{cat.label}</span>
                    {confirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(cat.id, cat.label)}
                          className="font-bold cursor-pointer"
                          style={{ color: 'var(--kk-status-red)' }}
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatId(null)}
                          className="cursor-pointer"
                          style={{ color: 'var(--kk-ink-muted)' }}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete category ${cat.label}`}
                        onClick={() => setConfirmDeleteCatId(cat.id)}
                        className="p-0.5 cursor-pointer rounded"
                        style={{ color: 'var(--kk-ink-subtle)' }}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* SECTION: Shops & Shopkeepers (Fully Editable) */}
        {peopleSection === 'shops' && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                  Shops &amp; Shopkeepers
                </h2>
                <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                  Add or edit every shop&apos;s name, complex, owner phone, hours, commission, and UPI details.
                </p>
              </div>
              <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                {state.shops.length} total
              </span>
            </div>

            <form
              onSubmit={handleAddShop}
              className="p-4 rounded-2xl grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              <input
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="New shop name"
                className="sm:col-span-2 px-3 py-2 rounded-xl text-sm"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <select
                value={shopComplex}
                onChange={(e) => setShopComplex(Number(e.target.value) as ComplexId)}
                className="px-3 py-2 rounded-xl text-sm"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              >
                <option value={1}>Complex 1</option>
                <option value={2}>Complex 2</option>
                <option value={3}>Complex 3</option>
              </select>
              <input
                type="tel"
                value={shopPhone}
                onChange={(e) => setShopPhone(e.target.value)}
                dir="ltr"
                placeholder="+91 9XXXXXXXXX"
                className="px-3 py-2 rounded-xl text-sm tabular-nums"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <input
                type="text"
                value={shopUpiIdInput}
                onChange={(e) => setShopUpiIdInput(e.target.value)}
                dir="ltr"
                placeholder="Shop UPI ID (e.g. kirana@okicici)"
                className="px-3 py-2 rounded-xl text-xs font-mono"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <input
                type="text"
                value={shopUpiNameInput}
                onChange={(e) => setShopUpiNameInput(e.target.value)}
                placeholder="Payee Name"
                className="px-3 py-2 rounded-xl text-xs"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                  Opening Time
                </label>
                <input
                  type="time"
                  value={shopOpenTimeInput}
                  onChange={(e) => setShopOpenTimeInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                  Closing Time
                </label>
                <input
                  type="time"
                  value={shopCloseTimeInput}
                  onChange={(e) => setShopCloseTimeInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>
              <button
                type="submit"
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer h-[36px]"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                <Plus size={14} /> Add Shop
              </button>
            </form>

            <div
              className="rounded-2xl divide-y overflow-hidden"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              {state.shops.map((shop) => {
                const isEditing = editingShopId === shop.id && shopEditDraft !== null;
                const openNow = isShopCurrentlyOpen(shop);
                const hoursLabel = formatShopHours(shop);
                const upiDraft = shopUpiDrafts[shop.id] ?? {
                  upi_id: resolveShopUpiId(shop),
                  upi_name: resolveShopUpiName(shop),
                };
                const hoursDraft = shopHoursDrafts[shop.id] ?? {
                  open_time: shop.open_time || '',
                  close_time: shop.close_time || '',
                };
                const linkedAuth = state.staff_allowlist.find(
                  (e) => e.role === 'shop' && (e.shop_id === shop.id || e.phone_e164 === shop.owner_phone)
                );
                return (
                  <div
                    key={shop.id}
                    className="p-4 space-y-3"
                    style={{ borderColor: 'var(--kk-border)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--kk-ink)' }}>
                          <span>{pickText(shop.name_i18n, lang)}</span>
                          <span
                            className="text-[11px] font-medium"
                            style={{ color: openNow ? 'var(--kk-status-green)' : 'var(--kk-status-red)' }}
                          >
                            {openNow ? 'Live Open' : 'Currently Closed'}
                          </span>
                        </p>
                        <p className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                          Complex {shop.complex_id} · {shop.category} · {shop.owner_phone}
                          {hoursLabel ? ` · ${hoursLabel}` : ''}
                          {linkedAuth?.login_code ? ` · Code: ${linkedAuth.login_code}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            if (isEditing) {
                              setEditingShopId(null);
                              setShopEditDraft(null);
                            } else {
                              setEditingShopId(shop.id);
                              setShopEditDraft({
                                name: shop.name_i18n.en,
                                complex_id: shop.complex_id,
                                category: shop.category,
                                owner_phone: shop.owner_phone,
                                fulfillment_mode: shop.fulfillment_mode,
                                commission_pct: String(shop.commission_pct ?? state.config.default_commission_pct),
                                upi_id: upiDraft.upi_id,
                                upi_name: upiDraft.upi_name,
                                open_time: hoursDraft.open_time,
                                close_time: hoursDraft.close_time,
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          style={{
                            backgroundColor: isEditing ? 'var(--kk-primary)' : 'var(--kk-surface-muted)',
                            color: isEditing ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                          }}
                        >
                          <Pencil size={12} aria-hidden="true" />
                          <span>{isEditing ? 'Close' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(
                              () => adminPatchShop(shop.id, { is_open: !shop.is_open }),
                              `Shop ${shop.is_open ? 'marked closed' : 'opened'}.`
                            )
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          style={{
                            backgroundColor: shop.is_open ? 'var(--kk-status-green-soft)' : 'var(--kk-surface-muted)',
                            color: shop.is_open ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)',
                          }}
                        >
                          {shop.is_open ? 'Open' : 'Closed'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(
                              () => adminPatchShop(shop.id, { is_approved: !shop.is_approved }),
                              `Shop ${shop.is_approved ? 'suspended' : 'approved'}.`
                            )
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          style={{
                            backgroundColor: shop.is_approved ? 'var(--kk-primary-soft)' : 'var(--kk-status-red-soft)',
                            color: shop.is_approved ? 'var(--kk-primary)' : 'var(--kk-status-red)',
                          }}
                        >
                          {shop.is_approved ? 'Approved' : 'Suspended'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(() => adminDeleteShop(shop.id), `Removed ${pickText(shop.name_i18n, lang)}.`)
                          }
                          aria-label={`Delete ${pickText(shop.name_i18n, lang)}`}
                          className="p-1.5 rounded-lg cursor-pointer"
                          style={{
                            backgroundColor: 'var(--kk-surface-muted)',
                            color: 'var(--kk-status-red)',
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {isEditing && shopEditDraft && (
                      <div
                        className="p-3 rounded-xl space-y-3"
                        style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Shop Name
                            </label>
                            <input
                              type="text"
                              value={shopEditDraft.name}
                              onChange={(e) => setShopEditDraft({ ...shopEditDraft, name: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Complex
                            </label>
                            <select
                              value={shopEditDraft.complex_id}
                              onChange={(e) =>
                                setShopEditDraft({ ...shopEditDraft, complex_id: Number(e.target.value) as ComplexId })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            >
                              <option value={1}>Complex 1</option>
                              <option value={2}>Complex 2</option>
                              <option value={3}>Complex 3</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Category
                            </label>
                            <input
                              type="text"
                              value={shopEditDraft.category}
                              onChange={(e) => setShopEditDraft({ ...shopEditDraft, category: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Owner Phone
                            </label>
                            <input
                              type="tel"
                              dir="ltr"
                              value={shopEditDraft.owner_phone}
                              onChange={(e) => setShopEditDraft({ ...shopEditDraft, owner_phone: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs tabular-nums"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Delivery Mode
                            </label>
                            <select
                              value={shopEditDraft.fulfillment_mode}
                              onChange={(e) =>
                                setShopEditDraft({
                                  ...shopEditDraft,
                                  fulfillment_mode: e.target.value as 'self' | 'shared_rider',
                                })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            >
                              <option value="shared_rider">Shared Driver</option>
                              <option value="self">Self Delivery</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Commission (%)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              step="0.5"
                              dir="ltr"
                              value={shopEditDraft.commission_pct}
                              onChange={(e) => setShopEditDraft({ ...shopEditDraft, commission_pct: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs tabular-nums"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Shop UPI ID
                            </label>
                            <input
                              type="text"
                              dir="ltr"
                              value={shopEditDraft.upi_id}
                              onChange={(e) => setShopEditDraft({ ...shopEditDraft, upi_id: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-teal)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Payee Name
                            </label>
                            <input
                              type="text"
                              value={shopEditDraft.upi_name}
                              onChange={(e) => setShopEditDraft({ ...shopEditDraft, upi_name: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                                Opens
                              </label>
                              <input
                                type="time"
                                value={shopEditDraft.open_time}
                                onChange={(e) => setShopEditDraft({ ...shopEditDraft, open_time: e.target.value })}
                                className="w-full px-2 py-1.5 rounded-lg text-xs"
                                style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                                Closes
                              </label>
                              <input
                                type="time"
                                value={shopEditDraft.close_time}
                                onChange={(e) => setShopEditDraft({ ...shopEditDraft, close_time: e.target.value })}
                                className="w-full px-2 py-1.5 rounded-lg text-xs"
                                style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingShopId(null);
                              setShopEditDraft(null);
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                            style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (shopEditDraft.upi_id.trim() && !isValidUpiId(shopEditDraft.upi_id)) {
                                setNotice('Enter a valid UPI ID such as shopname@okicici or 9848012345@ybl.');
                                return;
                              }
                              void exec(
                                () =>
                                  adminPatchShop(shop.id, {
                                    name: shopEditDraft.name.trim() || shop.name_i18n.en,
                                    complex_id: shopEditDraft.complex_id,
                                    category: shopEditDraft.category.trim() || shop.category,
                                    owner_phone: shopEditDraft.owner_phone.trim() || shop.owner_phone,
                                    fulfillment_mode: shopEditDraft.fulfillment_mode,
                                    commission_pct: Math.max(0, Math.min(50, Number(shopEditDraft.commission_pct) || 0)),
                                    upi_id: shopEditDraft.upi_id.trim(),
                                    upi_name: shopEditDraft.upi_name.trim(),
                                    open_time: shopEditDraft.open_time.trim(),
                                    close_time: shopEditDraft.close_time.trim(),
                                  }),
                                `Saved changes for ${shopEditDraft.name.trim() || pickText(shop.name_i18n, lang)}.`
                              ).then(() => {
                                setEditingShopId(null);
                                setShopEditDraft(null);
                              });
                            }}
                            className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                          >
                            <Check size={13} aria-hidden="true" />
                            <span>Save Shop</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* SECTION: Delivery Drivers (Fully Editable) */}
        {peopleSection === 'drivers' && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                  Delivery Drivers
                </h2>
                <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                  Add, edit, pause, or remove delivery drivers and manage their complexes and cash limits.
                </p>
              </div>
              <span className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                {state.riders.length} total
              </span>
            </div>

            <form
              onSubmit={handleAddDriver}
              className="p-4 rounded-2xl grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              <div>
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                  Driver Name
                </label>
                <input
                  type="text"
                  value={newDriverName}
                  onChange={(e) => setNewDriverName(e.target.value)}
                  placeholder="e.g. Ravi"
                  className="w-full px-3 py-2 rounded-xl text-sm"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                  Phone Number
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={newDriverPhone}
                  onChange={(e) => setNewDriverPhone(e.target.value)}
                  placeholder="+91 9XXXXXXXXX"
                  className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                  Cash Limit (₹)
                </label>
                <input
                  type="number"
                  min={500}
                  step={500}
                  dir="ltr"
                  value={newDriverCashLimit}
                  onChange={(e) => setNewDriverCashLimit(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                  Complexes
                </label>
                <div className="flex items-center gap-1.5">
                  {([1, 2, 3] as ComplexId[]).map((c) => {
                    const checked = newDriverComplexes.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewDriverComplexes((prev) => toggleComplexInList(prev, c))}
                        className="flex-1 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: checked ? 'var(--kk-primary-soft)' : 'var(--kk-canvas)',
                          color: checked ? 'var(--kk-primary)' : 'var(--kk-ink-muted)',
                          border: `1px solid ${checked ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                        }}
                      >
                        C{c}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer h-[38px]"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                <Plus size={14} /> Add Driver
              </button>
            </form>

            <div
              className="rounded-2xl divide-y overflow-hidden"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              {state.riders.map((rider) => {
                const isEditing = editingDriverId === rider.id && driverEditDraft !== null;
                const linkedAuth = state.staff_allowlist.find(
                  (e) => e.role === 'delivery' && (e.rider_id === rider.id || e.phone_e164 === rider.phone_e164)
                );
                return (
                  <div
                    key={rider.id}
                    className="p-4 space-y-3"
                    style={{ borderColor: 'var(--kk-border)' }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                      <div>
                        <p className="font-semibold flex items-center gap-2" style={{ color: 'var(--kk-ink)' }}>
                          <span>{rider.name}</span>
                          <span
                            className="text-[11px] font-medium"
                            style={{ color: rider.is_active ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)' }}
                          >
                            {rider.is_active ? 'Active' : 'Paused'}
                          </span>
                        </p>
                        <p className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                          {rider.phone_e164} · Limit {formatINR(rider.cash_limit_inr)} · C{rider.assigned_complex_ids.join(', C')}
                          {linkedAuth?.login_code ? ` · Code: ${linkedAuth.login_code}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            playClickTick();
                            if (isEditing) {
                              setEditingDriverId(null);
                              setDriverEditDraft(null);
                            } else {
                              setEditingDriverId(rider.id);
                              setDriverEditDraft({
                                name: rider.name,
                                phone_e164: rider.phone_e164,
                                cash_limit_inr: String(rider.cash_limit_inr),
                                assigned_complex_ids: [...rider.assigned_complex_ids],
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          style={{
                            backgroundColor: isEditing ? 'var(--kk-primary)' : 'var(--kk-surface-muted)',
                            color: isEditing ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                          }}
                        >
                          <Pencil size={12} aria-hidden="true" />
                          <span>{isEditing ? 'Close' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(
                              () => adminPatchRider(rider.id, { cash_limit_inr: rider.cash_limit_inr + 500 }),
                              `Cash limit updated for ${rider.name}.`
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                        >
                          +₹500
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(
                              () => adminPatchRider(rider.id, { cash_limit_inr: Math.max(500, rider.cash_limit_inr - 500) }),
                              `Cash limit updated for ${rider.name}.`
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                        >
                          -₹500
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(
                              () => adminPatchRider(rider.id, { is_active: !rider.is_active }),
                              `${rider.name} ${rider.is_active ? 'paused' : 'activated'}.`
                            )
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                          style={{
                            backgroundColor: rider.is_active ? 'var(--kk-status-green-soft)' : 'var(--kk-surface-muted)',
                            color: rider.is_active ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)',
                          }}
                        >
                          {rider.is_active ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void exec(() => adminDeleteRider(rider.id), `Removed driver ${rider.name}.`)
                          }
                          aria-label={`Delete ${rider.name}`}
                          className="p-1.5 rounded-lg cursor-pointer"
                          style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-status-red)' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {isEditing && driverEditDraft && (
                      <div
                        className="p-3 rounded-xl space-y-3"
                        style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Driver Name
                            </label>
                            <input
                              type="text"
                              value={driverEditDraft.name}
                              onChange={(e) => setDriverEditDraft({ ...driverEditDraft, name: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Phone Number
                            </label>
                            <input
                              type="tel"
                              dir="ltr"
                              value={driverEditDraft.phone_e164}
                              onChange={(e) => setDriverEditDraft({ ...driverEditDraft, phone_e164: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs tabular-nums"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Cash Limit (₹)
                            </label>
                            <input
                              type="number"
                              min={500}
                              step={500}
                              dir="ltr"
                              value={driverEditDraft.cash_limit_inr}
                              onChange={(e) => setDriverEditDraft({ ...driverEditDraft, cash_limit_inr: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs tabular-nums"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold mb-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                              Assigned Complexes
                            </label>
                            <div className="flex items-center gap-1.5">
                              {([1, 2, 3] as ComplexId[]).map((c) => {
                                const checked = driverEditDraft.assigned_complex_ids.includes(c);
                                return (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() =>
                                      setDriverEditDraft({
                                        ...driverEditDraft,
                                        assigned_complex_ids: toggleComplexInList(
                                          driverEditDraft.assigned_complex_ids,
                                          c
                                        ),
                                      })
                                    }
                                    className="flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                                    style={{
                                      backgroundColor: checked ? 'var(--kk-primary-soft)' : 'var(--kk-surface)',
                                      color: checked ? 'var(--kk-primary)' : 'var(--kk-ink-muted)',
                                      border: `1px solid ${checked ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                                    }}
                                  >
                                    C{c}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDriverId(null);
                              setDriverEditDraft(null);
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                            style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void exec(
                                () =>
                                  adminPatchRider(rider.id, {
                                    name: driverEditDraft.name.trim() || rider.name,
                                    phone_e164: driverEditDraft.phone_e164.trim() || rider.phone_e164,
                                    cash_limit_inr: Math.max(500, Math.round(Number(driverEditDraft.cash_limit_inr) || rider.cash_limit_inr)),
                                    assigned_complex_ids: driverEditDraft.assigned_complex_ids,
                                  }),
                                `Updated driver ${driverEditDraft.name.trim() || rider.name}.`
                              ).then(() => {
                                setEditingDriverId(null);
                                setDriverEditDraft(null);
                              })
                            }
                            className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                          >
                            <Check size={13} aria-hidden="true" />
                            <span>Save Driver</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* SECTION: Minimal Authorizing */}
        {peopleSection === 'authorize' && (
          <section className="space-y-3">
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                Authorize Access
              </h2>
              <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                Pick a role, enter name &amp; phone, and share their login code.
              </p>
            </div>

            <form
              onSubmit={handleAddAllowlist}
              className="p-4 sm:p-5 rounded-2xl space-y-3"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  id="staff-name-input"
                  type="text"
                  value={staffLabel}
                  onChange={(e) => setStaffLabel(e.target.value)}
                  placeholder="Name (e.g. Ravi or Sri Sai Store)"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
                <input
                  id="staff-phone-input"
                  type="tel"
                  inputMode="tel"
                  value={staffPhone}
                  onChange={(e) => setStaffPhone(e.target.value)}
                  placeholder="Phone (+91 9XXXXXXXXX)"
                  dir="ltr"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm tabular-nums"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  id="staff-role-select"
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as StaffAllowlistEntry['role'])}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                >
                  <option value="shop">Shopkeeper</option>
                  <option value="delivery">Delivery Driver</option>
                  <option value="admin">Admin</option>
                </select>

                <div className="flex gap-2">
                  <input
                    id="staff-code-input"
                    type="text"
                    value={staffLoginCode}
                    onChange={(e) => setStaffLoginCode(e.target.value)}
                    placeholder="Login code (auto if blank)"
                    dir="ltr"
                    className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl text-sm tabular-nums"
                    style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      playClickTick();
                      const prefix = staffRole === 'shop' ? 's' : staffRole === 'delivery' ? 'r' : 'a';
                      setStaffLoginCode(`${prefix}${Math.floor(1000 + Math.random() * 9000)}`);
                    }}
                    className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    style={{
                      backgroundColor: 'var(--kk-surface-muted)',
                      color: 'var(--kk-ink)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    Generate
                  </button>
                </div>
              </div>

              {staffRole === 'shop' && (
                <select
                  value={staffShopId}
                  onChange={(e) => setStaffShopId(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                >
                  <option value="">Auto-link shop by phone number</option>
                  {state.shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      Link to: {pickText(s.name_i18n, lang)} (Complex {s.complex_id})
                    </option>
                  ))}
                </select>
              )}

              <button
                type="submit"
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer kk-morph-btn"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                <UserPlus size={16} aria-hidden="true" />
                <span>Approve Access</span>
              </button>
            </form>

            <div className="space-y-2">
              {state.staff_allowlist.map((entry) => {
                const isPrimaryAdmin = entry.phone_e164 === '+919030197951';
                const roleLabel =
                  entry.role === 'admin'
                    ? 'Admin'
                    : entry.role === 'shop'
                      ? 'Shopkeeper'
                      : 'Driver';
                const roleBg =
                  entry.role === 'admin'
                    ? 'var(--kk-accent-soft)'
                    : entry.role === 'delivery'
                      ? 'var(--kk-teal-soft)'
                      : 'var(--kk-primary-soft)';
                const roleFg =
                  entry.role === 'admin'
                    ? 'var(--kk-accent)'
                    : entry.role === 'delivery'
                      ? 'var(--kk-teal)'
                      : 'var(--kk-primary)';
                const isCopied = copiedStaffCode === entry.phone_e164;
                return (
                  <div
                    key={entry.phone_e164}
                    className="p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--kk-surface)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                          {entry.label}
                        </p>
                        <span
                          className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
                          style={{ backgroundColor: roleBg, color: roleFg }}
                        >
                          {roleLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span dir="ltr" className="tabular-nums font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
                          {entry.phone_e164}
                        </span>
                        {entry.login_code && (
                          <button
                            type="button"
                            onClick={() => {
                              playClickTick();
                              if (navigator.clipboard?.writeText) {
                                void navigator.clipboard.writeText(entry.login_code!).catch(() => {});
                              }
                              setCopiedStaffCode(entry.phone_e164);
                              window.setTimeout(() => setCopiedStaffCode((cur) => (cur === entry.phone_e164 ? null : cur)), 1600);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold cursor-pointer"
                            style={{
                              backgroundColor: 'var(--kk-canvas)',
                              color: 'var(--kk-ink)',
                              border: '1px solid var(--kk-border)',
                            }}
                          >
                            {isCopied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
                            <span>{isCopied ? 'Copied' : entry.login_code}</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isPrimaryAdmin ? (
                        <span
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--kk-status-green-soft)', color: 'var(--kk-status-green)' }}
                        >
                          Owner
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void exec(
                                () => adminSaveAllowlist({ ...entry, is_active: !entry.is_active }),
                                `${entry.label} ${entry.is_active ? 'paused' : 'approved'}.`
                              )
                            }
                            className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer"
                            style={{
                              backgroundColor: entry.is_active ? 'var(--kk-status-green-soft)' : 'var(--kk-surface-muted)',
                              color: entry.is_active ? 'var(--kk-status-green)' : 'var(--kk-ink-muted)',
                            }}
                          >
                            {entry.is_active ? 'Active' : 'Paused'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void exec(
                                () => adminDeleteAllowlist(entry.phone_e164),
                                `Removed ${entry.label}.`
                              )
                            }
                            aria-label={`Remove ${entry.label}`}
                            className="min-h-[34px] w-[34px] rounded-lg inline-flex items-center justify-center cursor-pointer"
                            style={{
                              backgroundColor: 'var(--kk-status-red-soft)',
                              color: 'var(--kk-status-red)',
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
      )}

      {/* Private Admin Security Code Rotation */}
      {adminTab === 'app' && (
      <section
        className="p-5 rounded-2xl flex flex-wrap items-end gap-3 justify-between"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="space-y-0.5 min-w-[200px]">
          <h2 className="text-sm font-semibold flex items-center gap-1.5" style={{ color: 'var(--kk-ink)' }}>
            <KeyRound size={15} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
            <span>Separate Admin OTP / Security Code</span>
          </h2>
          <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
            Required whenever +919030197951 signs in so customers can never enter owner mode.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void exec(
              () => adminChangeCode(newAdminCode, confirmAdminCode),
              'Private admin security code updated.'
            ).then(() => {
              setNewAdminCode('');
              setConfirmAdminCode('');
            });
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="password"
            inputMode="numeric"
            minLength={4}
            maxLength={12}
            value={newAdminCode}
            onChange={(e) => setNewAdminCode(e.target.value.replace(/\D/g, ''))}
            placeholder="New code (4–12 digits)"
            dir="ltr"
            className="w-40 px-3 py-2 rounded-xl text-xs tabular-nums"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
          />
          <input
            type="password"
            inputMode="numeric"
            minLength={4}
            maxLength={12}
            value={confirmAdminCode}
            onChange={(e) => setConfirmAdminCode(e.target.value.replace(/\D/g, ''))}
            placeholder="Confirm code"
            dir="ltr"
            className="w-36 px-3 py-2 rounded-xl text-xs tabular-nums"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer kk-morph-btn"
            style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
          >
            Update Code
          </button>
        </form>
      </section>
      )}
    </div>
  );
}
