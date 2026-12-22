import { useState } from 'react';
import { Receipt, ShieldCheck, Star, X } from 'lucide-react';
import { DELIVERY_SLOT_OPTIONS, formatFullFlatLabel } from '../lib/economics';
import { formatINR, pickText } from '../lib/i18n';
import { playClickTick, playSuccessChime } from '../lib/audio';
import type { Language, Order, Shop } from '../types/schema';

interface ReceiptSheetProps {
  order: Order | null;
  shop?: Shop;
  lang: Language;
  onClose: () => void;
  onRateOrder: (orderId: string, stars: number, note: string) => Promise<void>;
}

export function ReceiptSheet({ order, shop, lang, onClose, onRateOrder }: ReceiptSheetProps) {
  const [stars, setStars] = useState(5);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  if (!order) return null;

  const slotLabel =
    DELIVERY_SLOT_OPTIONS.find((s) => s.id === (order.delivery_slot || 'now'))?.label || 'Deliver Now';
  const createdLabel = new Date(order.created_at).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const handleSubmitRating = async () => {
    setSaving(true);
    try {
      await onRateOrder(order.id, stars, note);
      playSuccessChime();
      setNote('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Receipt ${order.order_code}`}
    >
      <div
        className="absolute inset-0 backdrop-blur-xs"
        style={{ backgroundColor: 'var(--kk-backdrop)' }}
        onClick={onClose}
      />
      <div
        className="relative z-10 w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl kk-sheet-in"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-4"
          style={{ borderBottom: '1px solid var(--kk-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <Receipt size={18} style={{ color: 'var(--kk-primary)' }} />
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--kk-ink)' }}>
                Saved Receipt · {order.order_code}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                {createdLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
          {/* Shop & Address */}
          <div
            className="p-3.5 rounded-2xl space-y-1.5"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
          >
            <p className="font-bold text-sm" style={{ color: 'var(--kk-ink)' }}>
              {shop ? pickText(shop.name_i18n, lang) : 'Kollur Kart Partner'}
            </p>
            <p style={{ color: 'var(--kk-ink-muted)' }}>
              C{order.complex_id} · {order.block_tower} · {formatFullFlatLabel(order.flat_no)}
            </p>
            <p style={{ color: 'var(--kk-ink-muted)' }}>
              Slot: <strong>{slotLabel}</strong>
            </p>
            {order.delivery_instructions && order.delivery_instructions.length > 0 && (
              <p style={{ color: 'var(--kk-ink-muted)' }}>
                Instructions: {order.delivery_instructions.join(', ')}
              </p>
            )}
            {order.delivery_note && (
              <p style={{ color: 'var(--kk-ink-muted)' }}>Note: {order.delivery_note}</p>
            )}
          </div>

          {/* 4-digit Handover PIN */}
          {order.delivery_pin && (
            <div
              className="p-3.5 rounded-2xl flex items-center justify-between"
              style={{
                backgroundColor: 'var(--kk-primary-soft)',
                border: '1px solid var(--kk-primary)',
              }}
            >
              <div className="flex items-center gap-2" style={{ color: 'var(--kk-primary)' }}>
                <ShieldCheck size={16} />
                <span className="font-semibold">Delivery Handover PIN</span>
              </div>
              <span
                dir="ltr"
                className="font-mono text-lg font-extrabold tracking-widest"
                style={{ color: 'var(--kk-primary)' }}
              >
                {order.delivery_pin}
              </span>
            </div>
          )}

          {/* Items */}
          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wide text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
              Items
            </p>
            {order.items.map((item) => (
              <div
                key={item.id}
                className={`flex justify-between gap-2 ${item.status === 'auto_dropped_oos' ? 'line-through opacity-55' : ''}`}
                style={{ color: 'var(--kk-ink)' }}
              >
                <span>
                  {item.qty}× {item.title_snapshot} ({item.unit_label})
                  {item.status === 'auto_dropped_oos' ? ' · OOS' : ''}
                </span>
                <span dir="ltr" className="tabular-nums font-medium">
                  {formatINR(item.unit_price_inr * item.qty)}
                </span>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="pt-3 space-y-1.5" style={{ borderTop: '1px solid var(--kk-border)' }}>
            <div className="flex justify-between" style={{ color: 'var(--kk-ink-muted)' }}>
              <span>Subtotal</span>
              <span dir="ltr" className="tabular-nums">{formatINR(order.subtotal_inr)}</span>
            </div>
            <div className="flex justify-between" style={{ color: 'var(--kk-ink-muted)' }}>
              <span>Delivery fee</span>
              <span dir="ltr" className="tabular-nums">
                {order.delivery_fee_inr === 0 ? 'FREE' : formatINR(order.delivery_fee_inr)}
              </span>
            </div>
            {(order.surge_fee_inr || 0) > 0 && (
              <div className="flex justify-between" style={{ color: 'var(--kk-status-amber)' }}>
                <span>Rain / busy hour fee</span>
                <span dir="ltr" className="tabular-nums">+{formatINR(order.surge_fee_inr || 0)}</span>
              </div>
            )}
            {(order.discount_inr || 0) > 0 && (
              <div className="flex justify-between" style={{ color: 'var(--kk-status-green)' }}>
                <span>Coupon {order.coupon_code ? `(${order.coupon_code})` : ''}</span>
                <span dir="ltr" className="tabular-nums">-{formatINR(order.discount_inr || 0)}</span>
              </div>
            )}
            <div
              className="pt-2 flex justify-between text-sm font-bold"
              style={{ borderTop: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
            >
              <span>Total ({order.door_pay_mode === 'cash' ? 'Cash' : 'Rider UPI QR'})</span>
              <span dir="ltr" className="tabular-nums">{formatINR(order.total_inr)}</span>
            </div>
          </div>

          {/* Rating Section */}
          {order.status === 'delivered' && (
            <div
              className="p-3.5 rounded-2xl space-y-2.5"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
            >
              {order.rating ? (
                <div className="space-y-1">
                  <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                    Your rating
                  </p>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        size={16}
                        fill={n <= order.rating!.stars ? '#D97706' : 'none'}
                        color={n <= order.rating!.stars ? '#D97706' : 'var(--kk-border)'}
                      />
                    ))}
                  </div>
                  {order.rating.note && (
                    <p style={{ color: 'var(--kk-ink-muted)' }}>{order.rating.note}</p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                    Rate this delivery
                  </p>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setStars(n);
                        }}
                        aria-label={`Rate ${n} stars`}
                        className="cursor-pointer p-1"
                      >
                        <Star
                          size={22}
                          fill={n <= stars ? '#D97706' : 'none'}
                          color={n <= stars ? '#D97706' : 'var(--kk-ink-subtle)'}
                        />
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional feedback for shop & rider"
                    className="w-full px-3 py-2 rounded-xl text-xs"
                    style={{
                      backgroundColor: 'var(--kk-surface)',
                      border: '1px solid var(--kk-border)',
                      color: 'var(--kk-ink)',
                    }}
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSubmitRating}
                    className="w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                  >
                    {saving ? 'Saving...' : 'Submit rating'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
