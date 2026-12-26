import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  Clock,
  MapPin,
  Navigation,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { toggleRiderNoChangeQr, updateOrderStatus, updateRiderLocation } from '../lib/api';
import { playClickTick } from '../lib/audio';
import { computeMultiShopBatchCodes } from '../lib/batchPickup';
import { DELIVERY_SLOT_OPTIONS, maskPhoneNumber } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { isUpiDoorMode } from '../lib/upi';
import { LiveKollurMap } from './LiveKollurMap';
import { SlideToConfirm } from './SlideToConfirm';
import type { CashLedgerEntry, Language, Order, RiderLocation, RiderProfile, Shop } from '../types/schema';

interface RiderPortalProps {
  rider: RiderProfile;
  allRiders?: RiderProfile[];
  isAdminPreview?: boolean;
  onSelectRider?: (riderId: string) => void;
  orders: Order[];
  shops: Shop[];
  ledger: CashLedgerEntry[];
  lang: Language;
  dict: Dictionary;
  onRefresh: () => Promise<void>;
}

/**
 * Delivery Rider Portal: shows orders assigned to this rider (plus upcoming/unassigned
 * orders in their complexes), masked customer phone numbers, booked cash denomination chip,
 * and "No change – ask for QR" toggle.
 */
export function RiderPortal({
  rider,
  allRiders,
  isAdminPreview = false,
  onSelectRider,
  orders,
  shops,
  ledger,
  lang,
  dict,
  onRefresh,
}: RiderPortalProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [gpsSharing, setGpsSharing] = useState(true);
  const [gpsStatus, setGpsStatus] = useState<string>(
    rider.last_location_at ? 'Live GPS ready' : 'Waiting for active accepted delivery'
  );
  const [liveCoords, setLiveCoords] = useState<RiderLocation | null>(
    typeof rider.last_lat === 'number' && typeof rider.last_lng === 'number'
      ? {
          lat: rider.last_lat,
          lng: rider.last_lng,
          updated_at: rider.last_location_at || new Date().toISOString(),
        }
      : null
  );
  const [selectedMapOrderId, setSelectedMapOrderId] = useState<string | null>(null);
  const lastSentAtRef = useRef<number>(0);
  const batchCodeMap = useMemo(() => computeMultiShopBatchCodes(orders), [orders]);

  const assignedOrders = useMemo(() => {
    const priority: Record<string, number> = {
      out_for_delivery: 0,
      ready_for_pickup: 1,
      packing: 2,
      accepted: 3,
      delivered: 4,
    };
    return orders
      .filter(
        (o) =>
          o.rider_id === rider.id &&
          !['placed', 'rejected', 'auto_rejected', 'cancelled'].includes(o.status)
      )
      .sort((a, b) => (priority[a.status] ?? 9) - (priority[b.status] ?? 9));
  }, [orders, rider.id]);

  const waitingShopOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'placed' &&
          (o.rider_id === rider.id || (!o.rider_id && rider.assigned_complex_ids.includes(o.complex_id)))
      ),
    [orders, rider.id, rider.assigned_complex_ids]
  );

  const unassignedReadyOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          !o.rider_id &&
          ['accepted', 'packing', 'ready_for_pickup'].includes(o.status) &&
          (isAdminPreview || rider.assigned_complex_ids.includes(o.complex_id))
      ),
    [orders, isAdminPreview, rider.assigned_complex_ids]
  );

  const activeDeliveryOrders = useMemo(
    () =>
      assignedOrders.filter((o) =>
        ['accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(o.status)
      ),
    [assignedOrders]
  );
  const hasActiveRun = activeDeliveryOrders.length > 0;
  const activeMapOrder = useMemo(() => {
    if (activeDeliveryOrders.length === 0) return null;
    if (selectedMapOrderId) {
      const explicit = activeDeliveryOrders.find((o) => o.id === selectedMapOrderId);
      if (explicit) return explicit;
    }
    return (
      activeDeliveryOrders.find((o) => o.status === 'out_for_delivery') ||
      activeDeliveryOrders.find((o) => o.status === 'ready_for_pickup') ||
      activeDeliveryOrders[0]
    );
  }, [activeDeliveryOrders, selectedMapOrderId]);

  const pushCoords = useCallback(
    async (coords: GeolocationCoordinates, force = false) => {
      const now = Date.now();
      setLiveCoords({
        lat: coords.latitude,
        lng: coords.longitude,
        heading: Number.isFinite(coords.heading ?? NaN) ? (coords.heading as number) : undefined,
        accuracy: Number.isFinite(coords.accuracy) ? Math.round(coords.accuracy) : undefined,
        updated_at: new Date(now).toISOString(),
      });
      if (!force && now - lastSentAtRef.current < 6000) return;
      lastSentAtRef.current = now;
      try {
        await updateRiderLocation({
          lat: coords.latitude,
          lng: coords.longitude,
          heading: Number.isFinite(coords.heading ?? NaN) ? (coords.heading as number) : undefined,
          accuracy: Number.isFinite(coords.accuracy) ? Math.round(coords.accuracy) : undefined,
          rider_id: rider.id,
        });
        setGpsStatus(`Live GPS shared · ±${Math.round(coords.accuracy || 12)}m`);
      } catch (err) {
        setGpsStatus(err instanceof Error ? err.message : 'GPS update paused');
      }
    },
    [rider.id]
  );

  useEffect(() => {
    if (!gpsSharing || !hasActiveRun) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('Device geolocation unavailable');
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        void pushCoords(pos.coords, false);
      },
      (err) => {
        setGpsStatus(err.message || 'Enable location permission for live map tracking');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 12000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [gpsSharing, hasActiveRun, pushCoords]);

  const handleManualGpsPing = () => {
    playClickTick();
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setNotice('Geolocation is not supported on this device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void pushCoords(pos.coords, true).then(() => onRefresh());
      },
      (err) => {
        setNotice(err.message || 'Enable location permission to share GPS.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const ratedOrders = assignedOrders.filter((o) => o.rating && o.rating.stars > 0);
  const avgRating =
    ratedOrders.length > 0
      ? (ratedOrders.reduce((s, o) => s + (o.rating?.stars || 0), 0) / ratedOrders.length).toFixed(1)
      : null;
  const riderLedger = ledger.filter((l) => l.rider_id === rider.id);
  const unconfirmedCash = riderLedger
    .filter((l) => l.settlement_status === 'pending')
    .reduce((sum, l) => sum + l.cash_collected_inr, 0);
  const overCap = unconfirmedCash >= rider.cash_limit_inr;

  const runAction = async (fn: () => Promise<unknown>, msg?: string): Promise<boolean> => {
    playClickTick();
    setNotice(null);
    try {
      await fn();
      await onRefresh();
      if (msg) setNotice(msg);
      return true;
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update delivery.');
      return false;
    }
  };

  return (
    <div className="space-y-6">
      <div
        className="p-6 rounded-3xl flex flex-wrap items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div>
          <p className="text-xs font-semibold" style={{ color: 'var(--kk-primary)' }}>
            {dict.portalRider} · Assigned Complexes {rider.assigned_complex_ids.map((c) => `C${c}`).join(', ')}
          </p>
          <h1 className="text-2xl font-bold mt-1" style={{ color: 'var(--kk-ink)' }}>
            {rider.name}
          </h1>
          <p className="text-xs mt-1 tabular-nums flex flex-wrap items-center gap-2" style={{ color: 'var(--kk-ink-muted)' }}>
            <span>
              {activeDeliveryOrders.length} active · {assignedOrders.length} total assigned
            </span>
            {avgRating && (
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: '#D97706' }}>
                <Star size={12} fill="#D97706" /> {avgRating}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => {
              playClickTick();
              setRefreshing(true);
              void onRefresh().finally(() => setRefreshing(false));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--kk-canvas)',
              color: 'var(--kk-ink)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>

          <div
            className="px-4 py-3 rounded-2xl text-end"
            style={{
              backgroundColor: overCap ? 'var(--kk-status-red-soft)' : 'var(--kk-surface-muted)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <div className="text-xs" style={{ color: overCap ? 'var(--kk-status-red)' : 'var(--kk-ink-muted)' }}>
              Unconfirmed cash in hand
            </div>
            <div
              dir="ltr"
              className="text-lg font-bold tabular-nums"
              style={{ color: overCap ? 'var(--kk-status-red)' : 'var(--kk-ink)' }}
            >
              {formatINR(unconfirmedCash)} / {formatINR(rider.cash_limit_inr)}
            </div>
          </div>
        </div>
      </div>

      {isAdminPreview && allRiders && allRiders.length > 0 && onSelectRider && (
        <div
          className="p-3.5 rounded-2xl flex flex-wrap items-center gap-2"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          <span className="text-xs font-semibold px-1" style={{ color: 'var(--kk-ink-muted)' }}>
            Rider view:
          </span>
          {allRiders.map((r) => {
            const count = orders.filter(
              (o) =>
                o.rider_id === r.id &&
                !['placed', 'rejected', 'auto_rejected', 'cancelled', 'delivered'].includes(o.status)
            ).length;
            const selected = r.id === rider.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  playClickTick();
                  onSelectRider(r.id);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: selected ? 'var(--kk-primary)' : 'var(--kk-canvas)',
                  color: selected ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                  border: `1px solid ${selected ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                }}
              >
                {r.name} ({count} active)
              </button>
            );
          })}
        </div>
      )}

      {overCap && (
        <div
          className="p-4 rounded-2xl flex items-center gap-3 text-sm font-medium"
          style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
        >
          <AlertTriangle size={18} aria-hidden="true" />
          <span>Cash-in-hand limit reached. Settle pending COD cash with shopkeepers to unlock new COD orders.</span>
        </div>
      )}

      {/* Live Delivery Route Map + GPS Sharing: ONLY visible after accepting & during delivery */}
      {hasActiveRun && activeMapOrder ? (
        <div
          className="p-4 sm:p-5 rounded-3xl space-y-3.5"
          style={{
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow-card-rest)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: gpsSharing ? 'var(--kk-status-green-soft)' : 'var(--kk-primary-soft)',
                  color: gpsSharing ? 'var(--kk-status-green)' : 'var(--kk-primary)',
                }}
              >
                <Navigation size={16} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
                  Active Delivery Map &amp; Live GPS · {gpsSharing ? 'Streaming' : 'Paused'}
                </p>
                <p className="text-[11px] truncate" style={{ color: 'var(--kk-ink-muted)' }}>
                  {activeMapOrder.order_code} · C{activeMapOrder.complex_id} {activeMapOrder.block_tower} · {gpsStatus}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleManualGpsPing}
                className="kk-morph-btn px-3 py-1.5 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--kk-primary-soft)',
                  color: 'var(--kk-primary)',
                }}
              >
                Update GPS Now
              </button>
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  setGpsSharing((prev) => !prev);
                }}
                className="kk-morph-btn px-3 py-1.5 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: gpsSharing ? 'var(--kk-primary)' : 'var(--kk-surface-muted)',
                  color: gpsSharing ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                }}
              >
                {gpsSharing ? 'GPS On' : 'GPS Off'}
              </button>
            </div>
          </div>

          {activeDeliveryOrders.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto kk-no-scrollbar pb-0.5">
              {activeDeliveryOrders.map((ord) => {
                const active = ord.id === activeMapOrder.id;
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => {
                      playClickTick();
                      setSelectedMapOrderId(ord.id);
                    }}
                    className="px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    style={{
                      backgroundColor: active ? 'var(--kk-primary)' : 'var(--kk-canvas)',
                      color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
                      border: `1px solid ${active ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
                    }}
                  >
                    {ord.order_code} · C{ord.complex_id} {ord.block_tower}
                  </button>
                );
              })}
            </div>
          )}

          <LiveKollurMap
            shops={shops}
            selectedComplex={activeMapOrder.complex_id}
            blockTower={activeMapOrder.block_tower}
            flatNo={activeMapOrder.flat_no}
            selectedShopId={activeMapOrder.shop_id}
            activeOrder={activeMapOrder}
            riderLocation={liveCoords || activeMapOrder.rider_location || null}
            lang={lang}
          />
        </div>
      ) : (
        <div
          data-testid="rider-map-locked"
          className="p-4 rounded-2xl flex items-center gap-3"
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
            <Navigation size={16} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
              Delivery Map &amp; Live GPS Standby
            </p>
            <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
              Kollur 2BHK live map &amp; GPS tracking appear automatically once an order is accepted for delivery.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          className="p-3 rounded-xl text-xs font-medium"
          style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)' }}
        >
          {notice}
        </div>
      )}

      {assignedOrders.length === 0 ? (
        <div
          className="p-6 rounded-2xl text-center space-y-2.5"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          <div
            className="w-11 h-11 rounded-2xl mx-auto flex items-center justify-center"
            style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)' }}
          >
            <Bike size={20} aria-hidden="true" />
          </div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--kk-ink)' }}>
            No active deliveries right now
          </h2>
          <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--kk-ink-muted)' }}>
            New deliveries appear here automatically as soon as shops accept customer orders for Complexes{' '}
            {rider.assigned_complex_ids.map((c) => `C${c}`).join(', ')}.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {assignedOrders.map((order) => {
          const shop = shops.find((s) => s.id === order.shop_id);
          const batchCode = batchCodeMap.get(order.id);
          return (
            <article
              key={order.id}
              className="p-5 rounded-2xl space-y-4"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                    <span dir="ltr">{order.order_code}</span>
                    {batchCode && (
                      <span
                        dir="ltr"
                        data-testid="multi-shop-batch-code"
                        className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums"
                        style={{
                          backgroundColor: 'var(--kk-primary)',
                          color: 'var(--kk-primary-contrast)',
                        }}
                      >
                        #{batchCode}
                      </span>
                    )}
                    <span>· {dict.statusLabels[order.status]}</span>
                  </div>
                  <h2 className="text-base font-semibold mt-1" style={{ color: 'var(--kk-ink)' }}>
                    Pickup: {shop ? pickText(shop.name_i18n, lang) : 'Shop'}
                  </h2>
                </div>
                <div className="text-end">
                  <div className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                    {isUpiDoorMode(order.door_pay_mode)
                      ? order.payment_status === 'paid'
                        ? 'Paid via UPI ✓'
                        : 'UPI Pending'
                      : 'Collect Cash'}
                  </div>
                  <div
                    dir="ltr"
                    className="text-lg font-bold tabular-nums"
                    style={{
                      color:
                        isUpiDoorMode(order.door_pay_mode) && order.payment_status === 'paid'
                          ? 'var(--kk-status-green)'
                          : 'var(--kk-ink)',
                    }}
                  >
                    {formatINR(order.total_inr)}
                  </div>
                </div>
              </div>

              <div
                className="p-3.5 rounded-xl space-y-1.5 text-xs"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
              >
                <div className="flex items-center gap-2 font-medium" style={{ color: 'var(--kk-ink)' }}>
                  <MapPin size={14} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                  <span dir="ltr">
                    Complex {order.complex_id}, {order.block_tower}, Flat {order.flat_no}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2" style={{ color: 'var(--kk-ink-muted)' }}>
                  <div className="flex items-center gap-2">
                    <Phone size={14} aria-hidden="true" />
                    <span dir="ltr" className="tabular-nums">
                      {maskPhoneNumber(order.customer_phone)}
                    </span>
                    <span>({order.customer_name})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {order.customer_phone && (
                      <a
                        href={`tel:${order.customer_phone.replace(/[^\d+]/g, '')}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--kk-primary-soft)',
                          color: 'var(--kk-primary)',
                        }}
                      >
                        <Phone size={11} aria-hidden="true" />
                        <span>Call Customer</span>
                      </a>
                    )}
                    {shop?.owner_phone && (
                      <a
                        href={`tel:${shop.owner_phone.replace(/[^\d+]/g, '')}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--kk-surface-muted)',
                          color: 'var(--kk-ink)',
                          border: '1px solid var(--kk-border)',
                        }}
                      >
                        <Phone size={11} aria-hidden="true" />
                        <span>Call Shop</span>
                      </a>
                    )}
                  </div>
                </div>
                <div className="pt-1 font-medium" style={{ color: 'var(--kk-ink)' }}>
                  {!isUpiDoorMode(order.door_pay_mode) ? (
                    <span dir="ltr">Booked note: {formatINR(order.booked_note_inr ?? order.total_inr)}</span>
                  ) : order.payment_status === 'paid' ? (
                    <span
                      style={{
                        color:
                          order.payment_confirm_source === 'customer_alert'
                            ? 'var(--kk-ochre)'
                            : 'var(--kk-status-green)',
                      }}
                    >
                      {order.payment_confirm_source === 'customer_alert'
                        ? `Customer UPI alert (${(order.upi_app || 'UPI').toUpperCase()}) — confirm with shop`
                        : `Paid online via ${(order.upi_app || 'UPI').toUpperCase()} — Do not collect cash`}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--kk-accent)' }}>
                      Payment mode: Shop UPI ({(order.upi_app || 'UPI').toUpperCase()} · Pending)
                    </span>
                  )}
                </div>
                {order.delivery_slot && order.delivery_slot !== 'now' && (
                  <p style={{ color: 'var(--kk-primary)' }}>
                    Slot: {DELIVERY_SLOT_OPTIONS.find((s) => s.id === order.delivery_slot)?.label || order.delivery_slot}
                  </p>
                )}
                {order.delivery_instructions && order.delivery_instructions.length > 0 && (
                  <p style={{ color: 'var(--kk-ink-muted)' }}>
                    Instructions: {order.delivery_instructions.join(', ')}
                  </p>
                )}
                {order.delivery_note && (
                  <p style={{ color: 'var(--kk-ink-muted)' }}>Note: {order.delivery_note}</p>
                )}
              </div>

              <div className="space-y-2.5">
                {!isUpiDoorMode(order.door_pay_mode) && order.status !== 'delivered' && (
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(
                        () => toggleRiderNoChangeQr(order.id, !order.rider_no_change_qr_requested),
                        !order.rider_no_change_qr_requested
                          ? 'Customer notified to pay via Shop UPI.'
                          : 'Cash note mode restored.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: order.rider_no_change_qr_requested
                        ? 'var(--kk-accent-soft)'
                        : 'var(--kk-surface-muted)',
                      color: order.rider_no_change_qr_requested ? 'var(--kk-accent-ink)' : 'var(--kk-ink)',
                      border: '1px solid var(--kk-border)',
                    }}
                  >
                    <QrCode size={14} />
                    <span>
                      {order.rider_no_change_qr_requested ? 'Shop UPI requested' : 'No change — request Shop UPI'}
                    </span>
                  </button>
                )}

                {order.status === 'ready_for_pickup' && (
                  <SlideToConfirm
                    label="Slide to Confirm Pickup"
                    confirmedLabel="Picked Up"
                    tone="primary"
                    onConfirm={() =>
                      runAction(
                        () => updateOrderStatus(order.id, 'out_for_delivery'),
                        `Order ${order.order_code} picked up and out for delivery.`
                      ).then(() => undefined)
                    }
                  />
                )}

                {order.status === 'out_for_delivery' && (() => {
                  const enteredPin = pinInputs[order.id] || '';
                  const pinValid = !order.delivery_pin || enteredPin.length === 4;
                  return (
                    <div className="w-full space-y-2.5 pt-1">
                      {order.delivery_pin && (
                        <div className="flex items-center justify-between gap-2">
                          <div className="relative flex items-center">
                            <ShieldCheck
                              size={14}
                              className="absolute start-2.5"
                              style={{ color: 'var(--kk-primary)' }}
                            />
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              value={enteredPin}
                              onChange={(e) =>
                                setPinInputs((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value.replace(/\D/g, ''),
                                }))
                              }
                              placeholder="4-digit PIN"
                              dir="ltr"
                              aria-label={`4-digit delivery PIN for ${order.order_code}`}
                              className="w-36 ps-8 pe-2.5 py-2.5 rounded-xl text-xs font-mono font-bold tracking-widest"
                              style={{
                                backgroundColor: 'var(--kk-canvas)',
                                border: '1px solid var(--kk-border)',
                                color: 'var(--kk-ink)',
                              }}
                            />
                          </div>
                          <span className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                            {pinValid ? 'Ready — slide below to finish' : 'Ask customer for 4-digit PIN'}
                          </span>
                        </div>
                      )}
                      <SlideToConfirm
                        label="Slide to Confirm Delivered"
                        confirmedLabel="Delivered"
                        tone="green"
                        disabled={!pinValid}
                        onConfirm={() =>
                          runAction(
                            () =>
                              updateOrderStatus(
                                order.id,
                                'delivered',
                                'Delivered at flat door with PIN verification.',
                                { delivery_pin: enteredPin }
                              ),
                            `Order ${order.order_code} marked delivered and confirmed.`
                          ).then((ok) => {
                            if (!ok) return;
                            setPinInputs((prev) => {
                              const next = { ...prev };
                              delete next[order.id];
                              return next;
                            });
                          })
                        }
                      />
                    </div>
                  );
                })()}
              </div>
            </article>
          );
          })}
        </div>
      )}

      {unassignedReadyOrders.length > 0 && (
        <div
          className="p-5 rounded-2xl space-y-3"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          <h2 className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
            Open Pickup Queue ({unassignedReadyOrders.length})
          </h2>
          <div className="space-y-2.5">
            {unassignedReadyOrders.map((order) => {
              const shop = shops.find((s) => s.id === order.shop_id);
              const batchCode = batchCodeMap.get(order.id);
              return (
                <div
                  key={order.id}
                  className="p-3.5 rounded-xl flex flex-wrap items-center justify-between gap-3"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                >
                  <div className="text-xs space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold" style={{ color: 'var(--kk-ink)' }}>
                      <span dir="ltr">{order.order_code}</span>
                      {batchCode && (
                        <span
                          dir="ltr"
                          data-testid="multi-shop-batch-code"
                          className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums"
                          style={{
                            backgroundColor: 'var(--kk-primary)',
                            color: 'var(--kk-primary-contrast)',
                          }}
                        >
                          #{batchCode}
                        </span>
                      )}
                      <span>· {shop ? pickText(shop.name_i18n, lang) : 'Shop'}</span>
                    </div>
                    <div style={{ color: 'var(--kk-ink-muted)' }}>
                      Complex {order.complex_id}, {order.block_tower} · {dict.statusLabels[order.status]} · {formatINR(order.total_inr)}
                    </div>
                  </div>
                  {order.status === 'ready_for_pickup' && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () => updateOrderStatus(order.id, 'out_for_delivery'),
                          `Claimed pickup for ${order.order_code}.`
                        )
                      }
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                    >
                      Claim &amp; Pick Up
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {waitingShopOrders.length > 0 && (
        <div
          className="p-4 rounded-2xl space-y-2.5"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--kk-ink)' }}>
            <Clock size={14} style={{ color: 'var(--kk-status-amber)' }} aria-hidden="true" />
            <span>Upcoming — Awaiting Shop Confirmation ({waitingShopOrders.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {waitingShopOrders.map((ord) => {
              const shop = shops.find((s) => s.id === ord.shop_id);
              const batchCode = batchCodeMap.get(ord.id);
              return (
                <div
                  key={ord.id}
                  className="p-3 rounded-xl text-xs flex items-center justify-between gap-2"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                      <span dir="ltr">{ord.order_code}</span>
                      {batchCode && (
                        <span
                          dir="ltr"
                          data-testid="multi-shop-batch-code"
                          className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums shrink-0"
                          style={{
                            backgroundColor: 'var(--kk-primary)',
                            color: 'var(--kk-primary-contrast)',
                          }}
                        >
                          #{batchCode}
                        </span>
                      )}
                      <span className="truncate">· {shop ? pickText(shop.name_i18n, lang) : 'Shop'}</span>
                    </div>
                    <div className="truncate" style={{ color: 'var(--kk-ink-muted)' }}>
                      C{ord.complex_id} {ord.block_tower} · Flat {ord.flat_no}
                    </div>
                  </div>
                  <span dir="ltr" className="font-bold tabular-nums shrink-0" style={{ color: 'var(--kk-primary)' }}>
                    {formatINR(ord.total_inr)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pending Cash Handover to Shopkeeper */}
      <div
        className="p-5 rounded-2xl space-y-3"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <h2 className="text-base font-semibold" style={{ color: 'var(--kk-ink)' }}>
          Cash Handover Ledger
        </h2>
        {riderLedger.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
            No cash-on-delivery settlements yet. Completed COD deliveries and rider earnings appear here.
          </p>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--kk-border)' }}>
            {riderLedger.map((entry) => (
              <div
                key={entry.id}
                className="py-2.5 flex items-center justify-between text-sm"
                style={{ borderColor: 'var(--kk-border)' }}
              >
                <div>
                  <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                    {entry.order_code}
                  </span>
                  <span className="text-xs ms-2" style={{ color: 'var(--kk-ink-muted)' }}>
                    Earning {formatINR(entry.rider_earning_inr)} · Handover {formatINR(entry.shop_payable_inr)}
                  </span>
                </div>
                <span
                  className="text-xs font-semibold"
                  style={{
                    color:
                      entry.settlement_status === 'confirmed'
                        ? 'var(--kk-status-green)'
                        : entry.settlement_status === 'disputed'
                          ? 'var(--kk-status-red)'
                          : 'var(--kk-status-amber)',
                  }}
                >
                  {entry.settlement_status === 'confirmed' ? 'Handed over' : entry.settlement_status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
