import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  adminAddShop,
  adminChangeCode,
  adminClearDemoData,
  adminDeleteAllowlist,
  adminDeleteShop,
  adminPatchRider,
  adminPatchShop,
  adminSaveAllowlist,
  adminUpdateConfig,
} from '../lib/api';
import { DEFAULT_LAYOUT_CONFIG, normalizeLayoutConfig } from '../lib/economics';
import { playClickTick } from '../lib/audio';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import type {
  AppStatePayload,
  CardDensityMode,
  ComplexId,
  HomeLayoutMode,
  HomeSectionId,
  Language,
  LayoutConfig,
  MapPageLayoutMode,
  MobileProductGridMode,
  SearchPageLayoutMode,
  StaffAllowlistEntry,
} from '../types/schema';

const SECTION_LABELS: Record<HomeSectionId, { title: string; hint: string }> = {
  address_bar: { title: 'Delivery Block & Complex Bar', hint: 'Top delivery address quick selector' },
  hero: { title: 'Welcome / Hero Banner', hint: 'Compact bar in Auto E-Commerce or tall editorial card' },
  quick_categories: { title: 'Visual Category Tiles', hint: 'Photo tiles for Vegetables, Dairy, Staples & Combos' },
  popular_shelf: { title: 'Popular in Kolluru Shelf', hint: 'Swipeable quick-add shelf of top daily items' },
  combos: { title: 'Value Combos Strip', hint: 'Featured neighborhood bundle deals' },
  search_bar: { title: 'Category Pills & Inline Filter', hint: 'Filter chips + quick search bar' },
  catalog: { title: 'Main Product Catalog', hint: 'Always visible so customers can always shop' },
};

interface AdminPortalProps {
  state: AppStatePayload;
  lang: Language;
  dict: Dictionary;
  onRefresh: () => Promise<void>;
}

export function AdminPortal({ state, lang, dict, onRefresh }: AdminPortalProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [shopName, setShopName] = useState('');
  const [shopComplex, setShopComplex] = useState<ComplexId>(1);
  const [shopPhone, setShopPhone] = useState('+919848055667');

  const [staffPhone, setStaffPhone] = useState('');
  const [staffRole, setStaffRole] = useState<StaffAllowlistEntry['role']>('shop');
  const [staffLabel, setStaffLabel] = useState('');

  const [threshold, setThreshold] = useState(String(state.config.free_delivery_threshold_inr));
  const [slabSmall, setSlabSmall] = useState(String(state.config.fee_slab_small_inr));
  const [slabLarge, setSlabLarge] = useState(String(state.config.fee_slab_large_inr));
  const [minVersion, setMinVersion] = useState(state.config.min_supported_version);
  const [confirmClear, setConfirmClear] = useState(false);
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [layoutDraft, setLayoutDraft] = useState<LayoutConfig>(() =>
    normalizeLayoutConfig(state.config.layout)
  );
  const [layoutDirty, setLayoutDirty] = useState(false);

  useEffect(() => {
    if (!layoutDirty) {
      setLayoutDraft(normalizeLayoutConfig(state.config.layout));
    }
  }, [state.config.layout, layoutDirty]);

  const totalAutoRejects = state.orders.filter((o) => o.status === 'auto_rejected').length;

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

  const exec = async (fn: () => Promise<unknown>, okText: string) => {
    playClickTick();
    setNotice(null);
    try {
      await fn();
      await onRefresh();
      setNotice(okText);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleAddShop = (e: FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) return;
    void exec(
      () =>
        adminAddShop({
          name: shopName.trim(),
          complex_id: shopComplex,
          category: 'Daily Groceries',
          owner_phone: shopPhone,
        }),
      'Shop added and approved.'
    ).then(() => setShopName(''));
  };

  const handleAddAllowlist = (e: FormEvent) => {
    e.preventDefault();
    if (!staffPhone.trim()) return;
    void exec(
      () =>
        adminSaveAllowlist({
          phone_e164: staffPhone.trim(),
          role: staffRole,
          label: staffLabel.trim() || `${staffRole} account`,
          shop_id: staffRole === 'shop' ? state.shops[0]?.id ?? null : null,
          rider_id: staffRole === 'delivery' ? state.riders[0]?.id ?? null : null,
        }),
      'Staff allowlist updated.'
    ).then(() => {
      setStaffPhone('');
      setStaffLabel('');
    });
  };

  const handleSaveConfig = (e: FormEvent) => {
    e.preventDefault();
    void exec(
      () =>
        adminUpdateConfig({
          free_delivery_threshold_inr: Math.max(99, Number(threshold) || 299),
          fee_slab_small_inr: Math.max(10, Number(slabSmall) || 30),
          fee_slab_large_inr: Math.max(20, Number(slabLarge) || 50),
          min_supported_version: minVersion.trim() || '1.0.0',
        }),
      'Delivery economics & version policy saved.'
    );
  };

  return (
    <div className="space-y-6">
      <div
        className="p-6 rounded-3xl flex flex-wrap items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div>
          <p className="text-xs font-semibold" style={{ color: 'var(--kk-primary)' }}>
            {dict.portalAdmin} · Owner Operations
          </p>
          <h1 className="text-2xl font-bold mt-1" style={{ color: 'var(--kk-ink)' }}>
            Kolluru Kart Control Center
          </h1>
          <p className="text-xs mt-1 tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
            {state.shops.length} {state.shops.length === 1 ? 'shop' : 'shops'} · {state.orders.length}{' '}
            {state.orders.length === 1 ? 'order' : 'orders'} · {totalAutoRejects}{' '}
            {totalAutoRejects === 1 ? 'auto-reject' : 'auto-rejects'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: state.config.post_trial_commission_enabled
                ? 'var(--kk-accent-soft)'
                : 'var(--kk-primary-soft)',
              color: state.config.post_trial_commission_enabled ? 'var(--kk-accent-ink)' : 'var(--kk-primary)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <ShieldCheck size={15} />
            <span>
              {state.config.post_trial_commission_enabled
                ? `Post-trial fee: ON (${state.config.default_commission_pct}%)`
                : '3-month free trial: ON (0% fee)'}
            </span>
          </button>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--kk-status-red-soft)',
                color: 'var(--kk-status-red)',
                border: '1px solid var(--kk-border)',
              }}
            >
              <Trash2 size={14} />
              <span>Clear Test Orders</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false);
                  void exec(() => adminClearDemoData(), 'All test orders and ledger entries cleared.');
                }}
                className="px-3 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-status-red)', color: 'var(--kk-primary-contrast)' }}
              >
                Confirm Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2.5 rounded-xl text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {notice && (
        <div
          className="p-3 rounded-xl text-xs font-medium"
          style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)' }}
        >
          {notice}
        </div>
      )}

      {/* Economics & Version Form */}
      <form
        onSubmit={handleSaveConfig}
        className="p-5 rounded-2xl grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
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
            Base slab (₹)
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
            Max slab (₹)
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
            Minimum app version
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
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
          style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
        >
          {dict.save} Rules
        </button>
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
              Mobile Product Layout
            </p>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'two_col' as MobileProductGridMode, label: '2 Columns' },
                  { id: 'one_col' as MobileProductGridMode, label: '1 Column' },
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
      </section>

      {/* Shops Management */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold" style={{ color: 'var(--kk-ink)' }}>
          Shops & SLA Miss Monitoring
        </h2>
        <form
          onSubmit={handleAddShop}
          className="p-4 rounded-2xl flex flex-wrap gap-3 items-end"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          <input
            type="text"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            placeholder="New shop name"
            className="flex-1 min-w-[180px] px-3 py-2 rounded-xl text-sm"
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
            className="px-3 py-2 rounded-xl text-sm tabular-nums"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
          >
            <Plus size={14} /> Add Shop
          </button>
        </form>

        <div
          className="rounded-2xl divide-y overflow-hidden"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          {state.shops.map((shop) => (
            <div
              key={shop.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3"
              style={{ borderColor: 'var(--kk-border)' }}
            >
              <div>
                <p className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
                  {pickText(shop.name_i18n, lang)}
                </p>
                <p className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                  Complex {shop.complex_id} · SLA misses: {shop.sla_miss_count} · Owner {shop.owner_phone}
                </p>
              </div>
              <div className="flex items-center gap-2">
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
          ))}
        </div>
      </section>

      {/* Staff Allowlist & Rider Cash-Hand Limits */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="space-y-3">
          <h2 className="text-lg font-semibold" style={{ color: 'var(--kk-ink)' }}>
            Staff Allowlist
          </h2>
          <form
            onSubmit={handleAddAllowlist}
            className="p-4 rounded-2xl grid grid-cols-1 sm:grid-cols-2 gap-2"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <input
              type="text"
              value={staffLabel}
              onChange={(e) => setStaffLabel(e.target.value)}
              placeholder="Name / shop label"
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
            <input
              type="tel"
              value={staffPhone}
              onChange={(e) => setStaffPhone(e.target.value)}
              placeholder="+91 9XXXXXXXXX"
              dir="ltr"
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            />
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as StaffAllowlistEntry['role'])}
              className="px-3 py-2 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            >
              <option value="shop">Shopkeeper</option>
              <option value="delivery">Delivery Rider</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              className="px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
            >
              Assign Role
            </button>
          </form>
          <div
            className="rounded-2xl divide-y overflow-hidden"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            {state.staff_allowlist.map((entry) => {
              const isPrimaryAdmin = entry.phone_e164 === '+919030197951';
              return (
                <div
                  key={entry.phone_e164}
                  className="p-3.5 flex items-center justify-between gap-2 text-xs"
                  style={{ borderColor: 'var(--kk-border)' }}
                >
                  <div className="min-w-0">
                    <p className="font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                      {entry.label}
                    </p>
                    <p dir="ltr" className="tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                      {entry.phone_e164}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-semibold" style={{ color: 'var(--kk-primary)' }}>
                      {entry.role}
                    </span>
                    {!isPrimaryAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          void exec(
                            () => adminDeleteAllowlist(entry.phone_e164),
                            `Removed ${entry.label} from allowlist.`
                          )
                        }
                        aria-label={`Remove ${entry.label}`}
                        className="p-1.5 rounded-lg cursor-pointer"
                        style={{
                          backgroundColor: 'var(--kk-surface-muted)',
                          color: 'var(--kk-status-red)',
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold" style={{ color: 'var(--kk-ink)' }}>
            Rider Cash-in-Hand Limits
          </h2>
          <div
            className="rounded-2xl divide-y overflow-hidden"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            {state.riders.map((rider) => (
              <div
                key={rider.id}
                className="p-4 flex items-center justify-between gap-3 text-sm"
                style={{ borderColor: 'var(--kk-border)' }}
              >
                <div>
                  <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                    {rider.name}
                  </p>
                  <p className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                    Limit {formatINR(rider.cash_limit_inr)} · C{rider.assigned_complex_ids.join(', C')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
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
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Private Admin Security Code Rotation */}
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
    </div>
  );
}
