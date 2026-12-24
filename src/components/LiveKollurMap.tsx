import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Navigation } from 'lucide-react';
import { formatShopHours, isShopCurrentlyOpen } from '../lib/economics';
import { pickText } from '../lib/i18n';
import {
  COMPLEX_ZONES,
  KOLLUR_MAP_CENTER,
  ensurePointInsideComplex,
  estimateEtaMinutes,
  fetchRoadRoute,
  getBlockCoordinates,
  haversineMeters,
  inferComplexFromBlock,
  type GeoPoint,
} from '../lib/mapCoords';
import type { ComplexId, Language, Order, RiderLocation, Shop } from '../types/schema';

interface LiveKollurMapProps {
  shops: Shop[];
  selectedComplex: ComplexId;
  blockTower?: string;
  flatNo?: string;
  selectedShopId: string | null;
  focusZone?: 'all' | ComplexId;
  focusBlockNumber?: number | null;
  riderLocation?: RiderLocation | null;
  activeOrder?: Order | null;
  lang: Language;
  compact?: boolean;
  onSelectShop?: (shopId: string | null) => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function LiveKollurMap({
  shops,
  selectedComplex,
  blockTower = 'Block 1',
  flatNo = '',
  selectedShopId,
  focusZone = 'all',
  focusBlockNumber = null,
  riderLocation = null,
  activeOrder = null,
  lang,
  compact = false,
  onSelectShop,
}: LiveKollurMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const zonesLayerRef = useRef<L.LayerGroup | null>(null);
  const shopsLayerRef = useRef<L.LayerGroup | null>(null);
  const deliveryLayerRef = useRef<L.LayerGroup | null>(null);
  const onSelectShopRef = useRef(onSelectShop);
  onSelectShopRef.current = onSelectShop;

  const destination = useMemo(() => {
    if (activeOrder) {
      return {
        point: getBlockCoordinates(activeOrder.complex_id, activeOrder.block_tower),
        label: `C${activeOrder.complex_id} · ${activeOrder.block_tower}${activeOrder.flat_no ? ` · ${activeOrder.flat_no}` : ''}`,
      };
    }
    if (focusBlockNumber && focusBlockNumber >= 1 && focusBlockNumber <= 118) {
      const c = inferComplexFromBlock(focusBlockNumber, selectedComplex);
      return {
        point: getBlockCoordinates(c, `Block ${focusBlockNumber}`),
        label: `Complex ${c} · Block ${focusBlockNumber}`,
      };
    }
    return {
      point: getBlockCoordinates(selectedComplex, blockTower || 'Block 1'),
      label: `Complex ${selectedComplex} · ${blockTower || 'Block 1'}${flatNo ? ` · ${flatNo}` : ''}`,
    };
  }, [activeOrder, focusBlockNumber, selectedComplex, blockTower, flatNo]);

  const effectiveRiderLocation = activeOrder?.rider_location || riderLocation || null;
  const [routeState, setRouteState] = useState<{
    coords: [number, number][];
    distanceMeters: number;
    durationSeconds: number;
  } | null>(null);

  const activeShopPoint = useMemo(() => {
    if (!activeOrder) return null;
    const shopIdx = shops.findIndex((s) => s.id === activeOrder.shop_id);
    if (shopIdx < 0) return null;
    const shop = shops[shopIdx];
    return ensurePointInsideComplex(shop.complex_id, shop, shopIdx);
  }, [activeOrder, shops]);

  const liveStats = useMemo(() => {
    if (!effectiveRiderLocation && !routeState) return null;
    const riderPt = effectiveRiderLocation
      ? { lat: effectiveRiderLocation.lat, lng: effectiveRiderLocation.lng }
      : activeShopPoint;
    if (!riderPt) return null;
    const distMeters = routeState?.distanceMeters ?? haversineMeters(riderPt, destination.point);
    const etaMins = routeState?.durationSeconds
      ? Math.max(1, Math.min(25, Math.ceil(routeState.durationSeconds / 60)))
      : estimateEtaMinutes(riderPt, destination.point);
    return { distMeters, etaMins };
  }, [effectiveRiderLocation, activeShopPoint, routeState, destination.point]);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [KOLLUR_MAP_CENTER.lat, KOLLUR_MAP_CENTER.lng],
      zoom: 15.5,
      zoomControl: !compact,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      crossOrigin: true,
    }).addTo(map);

    zonesLayerRef.current = L.layerGroup().addTo(map);
    shopsLayerRef.current = L.layerGroup().addTo(map);
    deliveryLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {
        // Ignore if unmounted
      }
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      zonesLayerRef.current = null;
      shopsLayerRef.current = null;
      deliveryLayerRef.current = null;
    };
  }, [compact]);

  // Render Complex 1-3 zones & Shops
  useEffect(() => {
    const zonesLayer = zonesLayerRef.current;
    const shopsLayer = shopsLayerRef.current;
    if (!zonesLayer || !shopsLayer) return;

    zonesLayer.clearLayers();
    shopsLayer.clearLayers();

    for (const zone of COMPLEX_ZONES) {
      const isHighlighted = focusZone === zone.id || (focusZone === 'all' && zone.id === selectedComplex);
      L.circle([zone.center.lat, zone.center.lng], {
        radius: zone.radiusMeters,
        color: isHighlighted ? '#334320' : '#5C7235',
        weight: isHighlighted ? 2 : 1.2,
        dashArray: isHighlighted ? undefined : '4 6',
        fillColor: isHighlighted ? '#5C7235' : '#9CB66B',
        fillOpacity: isHighlighted ? 0.12 : 0.06,
      }).addTo(zonesLayer);

      const zoneIcon = L.divIcon({
        className: 'kk-leaflet-div-icon',
        html: `<div style="transform:translate(-50%,-50%);padding:2px 8px;border-radius:999px;background:rgba(255,255,255,0.92);border:1px solid rgba(51,67,32,0.22);color:#334320;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(24,34,16,0.09);">${escapeHtml(zone.label)} · ${escapeHtml(zone.blocksRangeLabel)}</div>`,
        iconSize: [0, 0],
      });
      L.marker([zone.center.lat + 0.00145, zone.center.lng], {
        icon: zoneIcon,
        interactive: false,
      }).addTo(zonesLayer);
    }

    shops.forEach((shop, shopIdx) => {
      const safePoint = ensurePointInsideComplex(shop.complex_id, shop, shopIdx);
      const lat = safePoint.lat;
      const lng = safePoint.lng;
      const openNow = isShopCurrentlyOpen(shop);
      const isSelected = selectedShopId === shop.id;
      const shopName = pickText(shop.name_i18n, lang);
      const hours = formatShopHours(shop);

      const shopIcon = L.divIcon({
        className: 'kk-leaflet-div-icon',
        html: `<div style="transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:5px;padding:5px 9px;border-radius:14px;background:${isSelected ? '#334320' : '#FFFFFF'};color:${isSelected ? '#F8F9F4' : '#181F12'};border:1.5px solid ${isSelected ? '#F8F9F4' : '#334320'};box-shadow:0 6px 14px rgba(24,34,16,0.18);white-space:nowrap;font-size:11px;font-weight:700;">
          <span style="width:7px;height:7px;border-radius:999px;background:${openNow ? '#2C6429' : '#C83A3A'};flex-shrink:0;"></span>
          <span>${escapeHtml(shopName)}</span>
        </div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([lat, lng], { icon: shopIcon });

      const popupEl = document.createElement('div');
      popupEl.style.minWidth = '165px';
      popupEl.style.fontFamily = 'inherit';

      const titleEl = document.createElement('div');
      titleEl.textContent = shopName;
      titleEl.style.fontWeight = '700';
      titleEl.style.fontSize = '13px';
      titleEl.style.marginBottom = '2px';
      popupEl.appendChild(titleEl);

      const metaEl = document.createElement('div');
      metaEl.textContent = `Complex ${shop.complex_id} · ${openNow ? 'Open now' : 'Closed'}${hours ? ` · ${hours}` : ''}`;
      metaEl.style.fontSize = '11px';
      metaEl.style.opacity = '0.78';
      metaEl.style.marginBottom = '8px';
      popupEl.appendChild(metaEl);

      if (onSelectShopRef.current) {
        const btnEl = document.createElement('button');
        btnEl.type = 'button';
        btnEl.textContent = isSelected ? 'Showing Storefront ✓' : 'Shop From Here';
        btnEl.style.width = '100%';
        btnEl.style.padding = '6px 10px';
        btnEl.style.borderRadius = '10px';
        btnEl.style.border = 'none';
        btnEl.style.cursor = 'pointer';
        btnEl.style.fontSize = '11px';
        btnEl.style.fontWeight = '700';
        btnEl.style.background = '#334320';
        btnEl.style.color = '#F8F9F4';
        btnEl.addEventListener('click', () => {
          onSelectShopRef.current?.(isSelected ? null : shop.id);
        });
        popupEl.appendChild(btnEl);
      }

      marker.bindPopup(popupEl);
      marker.addTo(shopsLayer);
    });
  }, [shops, selectedShopId, selectedComplex, focusZone, lang]);

  // Fetch street-following Kollur 2BHK OSRM road route when an active accepted delivery is running
  useEffect(() => {
    if (!activeOrder) {
      setRouteState(null);
      return;
    }
    const waypoints: GeoPoint[] = [];
    if (effectiveRiderLocation) {
      waypoints.push({ lat: effectiveRiderLocation.lat, lng: effectiveRiderLocation.lng });
      if (activeOrder.status !== 'out_for_delivery' && activeShopPoint) {
        waypoints.push(activeShopPoint);
      }
    } else if (activeShopPoint) {
      waypoints.push(activeShopPoint);
    }
    waypoints.push(destination.point);

    if (waypoints.length < 2) {
      setRouteState(null);
      return;
    }

    const controller = new AbortController();
    void fetchRoadRoute(waypoints, controller.signal).then((route) => {
      if (!controller.signal.aborted) {
        setRouteState({
          coords: route.coords,
          distanceMeters: route.distanceMeters,
          durationSeconds: route.durationSeconds,
        });
      }
    });
    return () => controller.abort();
  }, [
    activeOrder?.id,
    activeOrder?.status,
    effectiveRiderLocation?.lat,
    effectiveRiderLocation?.lng,
    activeShopPoint?.lat,
    activeShopPoint?.lng,
    destination.point.lat,
    destination.point.lng,
  ]);

  // Render Destination Block Pin + Live Rider GPS Pin + Street Route
  useEffect(() => {
    const deliveryLayer = deliveryLayerRef.current;
    if (!deliveryLayer) return;

    deliveryLayer.clearLayers();

    const destIcon = L.divIcon({
      className: 'kk-leaflet-div-icon',
      html: `<div style="transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:14px;background:#5C7235;color:#F8F9F4;border:1.5px solid #FFFFFF;box-shadow:0 6px 16px rgba(51,67,32,0.28);white-space:nowrap;font-size:11px;font-weight:700;">
        <span>🏠</span>
        <span>${escapeHtml(destination.label)}</span>
      </div>`,
      iconSize: [0, 0],
    });
    L.marker([destination.point.lat, destination.point.lng], { icon: destIcon }).addTo(deliveryLayer);

    if (routeState && routeState.coords.length >= 2) {
      L.polyline(routeState.coords, {
        color: '#334320',
        weight: 3.5,
        dashArray: '6, 8',
        opacity: 0.9,
      }).addTo(deliveryLayer);
    } else if (effectiveRiderLocation) {
      L.polyline(
        [
          [effectiveRiderLocation.lat, effectiveRiderLocation.lng],
          [destination.point.lat, destination.point.lng],
        ],
        {
          color: '#334320',
          weight: 3,
          dashArray: '6, 8',
          opacity: 0.86,
        }
      ).addTo(deliveryLayer);
    }

    if (effectiveRiderLocation) {
      const riderIcon = L.divIcon({
        className: 'kk-leaflet-div-icon',
        html: `<div style="transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:3px;">
          <div class="kk-rider-pulse" style="width:28px;height:28px;border-radius:999px;background:#334320;color:#F8F9F4;border:2.5px solid #FFFFFF;display:flex;align-items:center;justify-content:center;font-size:14px;">🛵</div>
          <span style="padding:1px 7px;border-radius:999px;background:#2C6429;color:#FFFFFF;font-size:9.5px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.2);">Rider Live</span>
        </div>`,
        iconSize: [0, 0],
      });
      L.marker([effectiveRiderLocation.lat, effectiveRiderLocation.lng], {
        icon: riderIcon,
        zIndexOffset: 500,
      }).addTo(deliveryLayer);
    }
  }, [destination, effectiveRiderLocation, routeState]);

  // Smooth camera focus when zone, block lookup, or live rider tracking changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (activeOrder && effectiveRiderLocation) {
      const bounds = L.latLngBounds([
        [effectiveRiderLocation.lat, effectiveRiderLocation.lng],
        [destination.point.lat, destination.point.lng],
      ]);
      map.fitBounds(bounds, { padding: [46, 46], maxZoom: 17 });
      return;
    }

    if (focusBlockNumber && focusBlockNumber >= 1 && focusBlockNumber <= 118) {
      map.flyTo([destination.point.lat, destination.point.lng], 17, { duration: 0.65 });
      return;
    }

    if (focusZone === 1 || focusZone === 2 || focusZone === 3) {
      const z = COMPLEX_ZONES.find((item) => item.id === focusZone);
      if (z) {
        map.flyTo([z.center.lat, z.center.lng], 16.5, { duration: 0.65 });
      }
      return;
    }

    map.flyTo([KOLLUR_MAP_CENTER.lat, KOLLUR_MAP_CENTER.lng], 15.5, { duration: 0.55 });
  }, [activeOrder, effectiveRiderLocation, destination.point, focusBlockNumber, focusZone]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    if (effectiveRiderLocation) {
      const bounds = L.latLngBounds([
        [effectiveRiderLocation.lat, effectiveRiderLocation.lng],
        [destination.point.lat, destination.point.lng],
      ]);
      map.fitBounds(bounds, { padding: [46, 46], maxZoom: 17 });
    } else {
      map.flyTo([destination.point.lat, destination.point.lng], 16.8, { duration: 0.55 });
    }
  };

  return (
    <div
      data-testid="live-kollur-map"
      className={`relative isolate w-full overflow-hidden rounded-3xl ${
        compact ? 'h-[230px]' : 'h-[340px] sm:h-[420px]'
      }`}
      style={{
        isolation: 'isolate',
        border: '1px solid var(--kk-border-strong)',
        boxShadow: 'var(--kk-shadow-card-rest)',
      }}
    >
      <div ref={containerRef} className="w-full h-full kk-leaflet-container" />

      {/* Top-right floating recenter control */}
      <button
        type="button"
        onClick={handleRecenter}
        aria-label="Center on my block"
        className="kk-morph-btn absolute top-3 end-3 z-[400] px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        style={{
          backgroundColor: 'var(--kk-glass-bar)',
          color: 'var(--kk-ink)',
          border: '1px solid var(--kk-border-strong)',
          backdropFilter: 'blur(12px)',
        }}
      >
        <Crosshair size={13} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
        <span>My Block</span>
      </button>

      {/* Bottom status / live rider ETA ribbon */}
      <div
        className="absolute bottom-3 start-3 end-3 sm:end-auto z-[400] px-3.5 py-2 rounded-2xl flex items-center justify-between gap-3 text-xs"
        style={{
          backgroundColor: 'var(--kk-glass-bar)',
          color: 'var(--kk-ink)',
          border: '1px solid var(--kk-border-strong)',
          backdropFilter: 'blur(14px)',
          boxShadow: 'var(--kk-shadow-card-rest)',
        }}
      >
        {liveStats ? (
          <div className="flex items-center gap-2 font-semibold">
            <Navigation size={14} style={{ color: 'var(--kk-status-green)' }} aria-hidden="true" />
            <span>
              Rider ~<span dir="ltr">{liveStats.etaMins} min</span> away ({liveStats.distMeters} m)
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: 'var(--kk-primary)' }}
            />
            <span className="font-semibold truncate">{destination.label}</span>
          </div>
        )}
        <span
          className="text-[10px] font-medium shrink-0 hidden sm:inline"
          style={{ color: 'var(--kk-ink-muted)' }}
        >
          OpenStreetMap · Kollur 2BHK
        </span>
      </div>
    </div>
  );
}
