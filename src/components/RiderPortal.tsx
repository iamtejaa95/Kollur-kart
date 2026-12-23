import { useState } from 'react';
import { AlertTriangle, MapPin, Phone, QrCode, ShieldCheck, Star } from 'lucide-react';
import { toggleRiderNoChangeQr, updateOrderStatus } from '../lib/api';
import { playClickTick } from '../lib/audio';
import { DELIVERY_SLOT_OPTIONS, maskPhoneNumber } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { isUpiDoorMode } from '../lib/upi';
import { SlideToConfirm } from './SlideToConfirm';
import type { CashLedgerEntry, Language, Order, RiderProfile, Shop } from '../types/schema';

interface RiderPortalProps {
  rider: RiderProfile;
  orders: Order[];
  shops: Shop[];
  ledger: CashLedgerEntry[];
  lang: Language;
  dict: Dictionary;
  onRefresh: () => Promise<void>;
}

/**
 * Delivery Rider Portal: shows ONLY orders assigned to this rider,
 * masked customer phone numbers, booked cash denomination chip,
 * and "No change – ask for QR" toggle.
 */
export function RiderPortal({
  rider,
  orders,
  shops,
  ledger,
  lang,
  dict,
  onRefresh,
}: RiderPortalProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const assignedOrders = orders.filter(
    (o) =>
      o.rider_id === rider.id &&
      !['placed', 'rejected', 'auto_rejected', 'cancelled'].includes(o.status)
  );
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

  const runAction = async (fn: () => Promise<unknown>, msg?: string) => {
    playClickTick();
    setNotice(null);
    try {
      await fn();
      await onRefresh();
      if (msg) setNotice(msg);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update delivery.');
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
          <p className="text-xs mt-1 tabular-nums flex items-center gap-2" style={{ color: 'var(--kk-ink-muted)' }}>
            <span>{assignedOrders.length} assigned orders</span>
            {avgRating && (
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: '#D97706' }}>
                <Star size={12} fill="#D97706" /> {avgRating}
              </span>
            )}
          </p>
        </div>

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

      {overCap && (
        <div
          className="p-4 rounded-2xl flex items-center gap-3 text-sm font-medium"
          style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
        >
          <AlertTriangle size={18} aria-hidden="true" />
          <span>Cash-in-hand limit reached. Settle pending COD cash with shopkeepers to unlock new COD orders.</span>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {assignedOrders.map((order) => {
          const shop = shops.find((s) => s.id === order.shop_id);
          return (
            <article
              key={order.id}
              className="p-5 rounded-2xl space-y-4"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                    <span dir="ltr">{order.order_code}</span> · {dict.statusLabels[order.status]}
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
                      )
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
                          ).then(() =>
                            setPinInputs((prev) => {
                              const next = { ...prev };
                              delete next[order.id];
                              return next;
                            })
                          )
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

      {/* Pending Cash Handover to Shopkeeper */}
      <div
        className="p-5 rounded-2xl space-y-3"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <h2 className="text-base font-semibold" style={{ color: 'var(--kk-ink)' }}>
          Cash Handover Ledger
        </h2>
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
      </div>
    </div>
  );
}
