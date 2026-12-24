import { useMemo, useState } from 'react';
import { MapPin, Navigation, Search, Store } from 'lucide-react';
import { formatShopHours, isShopCurrentlyOpen, normalizeLayoutConfig } from '../lib/economics';
import { pickText, type Dictionary } from '../lib/i18n';
import { playClickTick } from '../lib/audio';
import { COMPLEX_ZONES, parseBlockNumber } from '../lib/mapCoords';
import { LiveKollurMap } from './LiveKollurMap';
import type {
  ComplexId,
  Language,
  LayoutConfig,
  Order,
  RiderLocation,
  RiderProfile,
  Shop,
} from '../types/schema';

interface ComplexMapPageProps {
  shops: Shop[];
  selectedComplex: ComplexId;
  blockTower?: string;
  flatNo?: string;
  selectedShopId: string | null;
  riders?: RiderProfile[];
  activeDeliveryOrder?: Order | null;
  lang: Language;
  dict: Dictionary;
  layout?: LayoutConfig;
  onSelectShop: (shopId: string | null) => void;
}

/**
 * Full-page Interactive Complex 1-3 Neighborhood Map & Directory (OpenStreetMap + Leaflet).
 * Zero complex delivery charges across Blocks 1-118, with live rider GPS tracking during deliveries.
 */
export function ComplexMapPage({
  shops,
  selectedComplex,
  blockTower = 'Block 1',
  flatNo = '',
  selectedShopId,
  riders = [],
  activeDeliveryOrder = null,
  lang,
  dict,
  layout,
  onSelectShop,
}: ComplexMapPageProps) {
  const effectiveLayout = useMemo(() => normalizeLayoutConfig(layout), [layout]);
  const [zoneFilter, setZoneFilter] = useState<'all' | ComplexId>('all');
  const [blockQuery, setBlockQuery] = useState('');

  const focusBlockNumber = useMemo(() => {
    if (!blockQuery.trim()) return null;
    return parseBlockNumber(blockQuery);
  }, [blockQuery]);

  const effectiveActiveOrder = useMemo(() => {
    if (!activeDeliveryOrder) return null;
    return ['accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(activeDeliveryOrder.status)
      ? activeDeliveryOrder
      : null;
  }, [activeDeliveryOrder]);

  const activeRiderLocation = useMemo<RiderLocation | null>(() => {
    if (!effectiveActiveOrder) return null;
    if (effectiveActiveOrder.rider_location) {
      return effectiveActiveOrder.rider_location;
    }
    if (effectiveActiveOrder.rider_id) {
      const r = riders.find((item) => item.id === effectiveActiveOrder.rider_id);
      if (typeof r?.last_lat === 'number' && typeof r?.last_lng === 'number') {
        return {
          lat: r.last_lat,
          lng: r.last_lng,
          updated_at: r.last_location_at || new Date().toISOString(),
        };
      }
    }
    return null;
  }, [effectiveActiveOrder, riders]);

  const filteredListShops = useMemo(() => {
    if (zoneFilter === 'all') return shops;
    return shops.filter((s) => s.complex_id === zoneFilter);
  }, [shops, zoneFilter]);

  return (
    <section
      data-coach="map-modal"
      className="kk-page-enter space-y-5"
      aria-label={dict.mapTitle}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
            {dict.mapTitle}
          </h1>
          <p className="text-xs sm:text-sm mt-1" style={{ color: 'var(--kk-ink-muted)' }}>
            {dict.mapSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {effectiveActiveOrder && (
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold"
              style={{
                backgroundColor: 'var(--kk-status-green-soft)',
                color: 'var(--kk-status-green)',
              }}
            >
              <Navigation size={12} aria-hidden="true" />
              <span>Order {effectiveActiveOrder.order_code} Live</span>
            </span>
          )}
          {selectedShopId && (
            <button
              type="button"
              onClick={() => {
                playClickTick();
                onSelectShop(null);
              }}
              className="px-4 py-2 text-xs font-semibold cursor-pointer kk-morph-btn"
              style={{
                backgroundColor: 'var(--kk-primary-soft)',
                color: 'var(--kk-primary)',
                border: '1px solid var(--kk-primary)',
              }}
            >
              {dict.allShops}
            </button>
          )}
        </div>
      </div>

      {/* Zone Filter Pills (shown cleanly for browsing Complex 1-3 Directory) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto kk-no-scrollbar pb-0.5">
          {(
            [
              { id: 'all' as const, label: 'All' },
              { id: 1 as const, label: 'Complex 1' },
              { id: 2 as const, label: 'Complex 2' },
              { id: 3 as const, label: 'Complex 3' },
            ] as const
          ).map((tab) => {
            const active = zoneFilter === tab.id;
            return (
              <button
                key={String(tab.id)}
                type="button"
                onClick={() => {
                  playClickTick();
                  setZoneFilter(tab.id);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 kk-morph-chip"
                style={{
                  backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-surface)',
                  color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                  border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {effectiveActiveOrder && (
          <div className="relative flex items-center w-full sm:w-52">
            <Search
              size={14}
              className="absolute start-3 pointer-events-none"
              style={{ color: 'var(--kk-ink-subtle)' }}
              aria-hidden="true"
            />
            <input
              type="text"
              inputMode="numeric"
              value={blockQuery}
              onChange={(e) => setBlockQuery(e.target.value.replace(/[^\d\sa-zA-Z]/g, '').slice(0, 10))}
              placeholder="Find Block (1–118)"
              aria-label="Find Block number 1 to 118 on map"
              className="w-full ps-8 pe-3 py-2 rounded-xl text-xs font-medium"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                color: 'var(--kk-ink)',
              }}
            />
          </div>
        )}
      </div>

      {/* Live Delivery Map appears only once a shop confirms the customer's order */}
      {effectiveActiveOrder && (
        <LiveKollurMap
          shops={shops}
          selectedComplex={selectedComplex}
          blockTower={blockTower}
          flatNo={flatNo}
          selectedShopId={selectedShopId}
          focusZone={zoneFilter}
          focusBlockNumber={focusBlockNumber}
          riderLocation={activeRiderLocation}
          activeOrder={effectiveActiveOrder}
          lang={lang}
          onSelectShop={onSelectShop}
        />
      )}

      {effectiveLayout.map_layout === 'list' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredListShops.map((shop) => {
            const selected = selectedShopId === shop.id;
            const isUserComplex = shop.complex_id === selectedComplex;
            const openNow = isShopCurrentlyOpen(shop);
            const hours = formatShopHours(shop);
            return (
              <button
                key={shop.id}
                type="button"
                onClick={() => {
                  playClickTick();
                  onSelectShop(selected ? null : shop.id);
                }}
                className="w-full p-4 rounded-2xl text-start flex items-center justify-between gap-3 cursor-pointer kk-morph-card"
                style={{
                  backgroundColor: selected ? 'var(--kk-primary)' : 'var(--kk-surface)',
                  color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                  border: `1.5px solid ${selected || isUserComplex ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                <div className="min-w-0 flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: selected ? 'rgba(255,255,255,0.16)' : 'var(--kk-primary-soft)',
                      color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-primary)',
                    }}
                  >
                    <Store size={17} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{pickText(shop.name_i18n, lang)}</p>
                    <p
                      className={`text-xs truncate ${selected ? 'opacity-85' : ''}`}
                      style={{
                        color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                      }}
                    >
                      Complex {shop.complex_id} · {hours || shop.category}
                    </p>
                  </div>
                </div>
                <span
                  className="text-[11px] font-semibold shrink-0"
                  style={{
                    color: selected
                      ? 'var(--kk-primary-contrast)'
                      : openNow
                        ? 'var(--kk-status-green)'
                        : 'var(--kk-ink-subtle)',
                  }}
                >
                  {openNow ? 'Open' : dict.shopClosed}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div
          className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-3xl"
          style={{
            backgroundColor: 'var(--kk-surface-muted)',
            border: '1px solid var(--kk-border)',
          }}
        >
          {COMPLEX_ZONES.filter((z) => zoneFilter === 'all' || z.id === zoneFilter).map((zone) => {
            const isUserZone = zone.id === selectedComplex;
            const zoneShops = shops.filter((s) => s.complex_id === zone.id);
            return (
              <div
                key={zone.id}
                className="p-4 sm:p-5 rounded-2xl flex flex-col gap-3.5"
                style={{
                  backgroundColor: 'var(--kk-surface)',
                  border: `1.5px solid ${isUserZone ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2
                      className="text-base font-bold"
                      style={{ color: isUserZone ? 'var(--kk-primary)' : 'var(--kk-ink)' }}
                    >
                      {zone.label}
                    </h2>
                    <p className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }} dir="ltr">
                      {zone.blocksRangeLabel}
                    </p>
                  </div>
                  {isUserZone && (
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--kk-primary-soft)',
                        color: 'var(--kk-primary)',
                      }}
                    >
                      <MapPin size={10} aria-hidden="true" />
                      <span>Your Complex</span>
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
                  {zoneShops.map((shop) => {
                    const selected = selectedShopId === shop.id;
                    const openNow = isShopCurrentlyOpen(shop);
                    const hours = formatShopHours(shop);
                    return (
                      <button
                        key={shop.id}
                        type="button"
                        onClick={() => {
                          playClickTick();
                          onSelectShop(selected ? null : shop.id);
                        }}
                        className="w-full p-3.5 rounded-2xl text-start flex flex-col gap-1 cursor-pointer kk-morph-btn"
                        style={{
                          backgroundColor: selected ? 'var(--kk-primary)' : 'var(--kk-canvas)',
                          color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                          border: `1px solid ${selected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="text-sm font-semibold truncate flex items-center gap-1.5">
                            <Store size={14} aria-hidden="true" />
                            {pickText(shop.name_i18n, lang)}
                          </span>
                          <span
                            className="text-[11px] font-semibold shrink-0"
                            style={{
                              color: selected
                                ? 'var(--kk-primary-contrast)'
                                : openNow
                                  ? 'var(--kk-status-green)'
                                  : 'var(--kk-ink-subtle)',
                            }}
                          >
                            {openNow ? 'Open' : dict.shopClosed}
                          </span>
                        </div>
                        <span
                          className={`text-xs truncate ${selected ? 'opacity-85' : ''}`}
                          style={{
                            color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                          }}
                        >
                          {hours ? `${hours} · ` : `${shop.category} · `}
                          {selected ? 'Showing this shop' : 'Tap to shop here'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-xs text-center" style={{ color: 'var(--kk-ink-muted)' }}>
        {effectiveActiveOrder
          ? 'Tap any pin on the map or shop card above to open its storefront. Zero complex delivery charges across Blocks 1–118.'
          : 'Tap any shop card above to browse its catalog. Zero complex delivery charges across Blocks 1–118.'}
      </p>
    </section>
  );
}
