import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bell,
  BellOff,
  Camera,
  Check,
  ImagePlus,
  Milk,
  Package,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  confirmOrderUpiPayment,
  createShopProduct,
  deleteShopProduct,
  markOrderItemOOS,
  patchShopProduct,
  settleLedgerEntry,
  submitEphemeralUpiNotification,
  updateMilkSubscription,
  updateOrderStatus,
  updateShopAvailability,
} from '../lib/api';
import { playClickTick, playOrderChime, playSuccessChime } from '../lib/audio';
import {
  DELIVERY_SLOT_OPTIONS,
  formatCountdown,
  getSlaRemainingSeconds,
  isMilkProduct,
} from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { processProductStudioImage, type StudioImageResult } from '../lib/imageStudio';
import {
  getNotificationPermission,
  requestPushPermission,
  showSystemPushNotification,
} from '../lib/notifications';
import {
  checkUpiNotificationAccess,
  openUpiNotificationSettings,
} from '../lib/permissions';
import { getEffectiveMonthlySubPrice, normalizeMilkSubscriptionRecord } from '../lib/subscriptions';
import { isUpiDoorMode, resolveShopUpiId } from '../lib/upi';
import type {
  CashLedgerEntry,
  Language,
  MilkSubscription,
  Order,
  ProductCategory,
  Shop,
  ShopProduct,
} from '../types/schema';

interface ShopkeeperPortalProps {
  shop: Shop;
  orders: Order[];
  products: ShopProduct[];
  ledger: CashLedgerEntry[];
  milkSubscriptions?: MilkSubscription[];
  milkSubAdvancePct?: number;
  lang: Language;
  dict: Dictionary;
  onRefresh: () => Promise<void>;
}

export function ShopkeeperPortal({
  shop,
  orders,
  products,
  ledger,
  milkSubscriptions = [],
  milkSubAdvancePct,
  lang,
  dict,
  onRefresh,
}: ShopkeeperPortalProps) {
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tab, setTab] = useState<'orders' | 'catalog' | 'milk' | 'cash'>('orders');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('500 g');
  const [newPrice, setNewPrice] = useState('65');
  const [newMonthlySubPrice, setNewMonthlySubPrice] = useState('');
  const [newCategory, setNewCategory] = useState<Exclude<ProductCategory, 'all'>>('vegetables');
  const [isCombo, setIsCombo] = useState(false);
  const [isMilk, setIsMilk] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'low_or_oos'>('all');
  const [priceDrafts, setPriceDrafts] = useState<
    Record<string, { price: string; mrp: string; monthly: string }>
  >({});
  const [holidayNote, setHolidayNote] = useState(shop.holiday_note || '');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Studio Image Removal & Enhancement states
  const [newStudioResult, setNewStudioResult] = useState<StudioImageResult | null>(null);
  const [newStudioBusy, setNewStudioBusy] = useState(false);
  const [studioBackdrop, setStudioBackdrop] = useState<'warm_stone' | 'pure_ivory' | 'soft_sage'>('warm_stone');
  const [studioSensitivity, setStudioSensitivity] = useState(38);
  const [editingStudioId, setEditingStudioId] = useState<string | null>(null);
  const [rowStudioResult, setRowStudioResult] = useState<StudioImageResult | null>(null);
  const [rowStudioBusy, setRowStudioBusy] = useState(false);

  // Push + Ephemeral UPI Notification Listener status
  const [pushPerm, setPushPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [upiListenerStatus, setUpiListenerStatus] = useState<{ supported: boolean; granted: boolean }>({
    supported: false,
    granted: false,
  });
  const [simulatingUpi, setSimulatingUpi] = useState(false);

  useEffect(() => {
    void checkUpiNotificationAccess().then(setUpiListenerStatus);
  }, []);

  const shopMilkSubs = milkSubscriptions
    .filter((m) => m.shop_id === shop.id)
    .map((m) => normalizeMilkSubscriptionRecord(m, milkSubAdvancePct));

  const shopOrders = orders.filter((o) => o.shop_id === shop.id);
  const pendingOrders = shopOrders.filter((o) => o.status === 'placed');
  const shopProducts = products.filter((p) => p.shop_id === shop.id);
  const visibleCatalog =
    catalogFilter === 'low_or_oos'
      ? shopProducts.filter((p) => !p.in_stock || p.low_stock)
      : shopProducts;
  const shopLedger = ledger.filter((l) => l.shop_id === shop.id);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Repeating incoming-order chime while unaccepted orders wait
  useEffect(() => {
    if (!chimeEnabled || pendingOrders.length === 0) return undefined;
    playOrderChime();
    const id = window.setInterval(() => {
      playOrderChime();
    }, 6000);
    return () => window.clearInterval(id);
  }, [chimeEnabled, pendingOrders.length]);

  const handleAction = async (fn: () => Promise<unknown>, okText?: string) => {
    playClickTick();
    setFeedback(null);
    try {
      await fn();
      await onRefresh();
      if (okText) setFeedback(okText);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleNewImageSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNewStudioBusy(true);
    setFeedback(null);
    try {
      const processed = await processProductStudioImage(file, {
        sensitivity: studioSensitivity,
        enhanceColors: true,
        backdropStyle: studioBackdrop,
      });
      setNewStudioResult(processed);
      playSuccessChime();
      setFeedback(`Background removed (${processed.removedBgPct}% cleared) & product colors enhanced.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setNewStudioBusy(false);
    }
  };

  const handleRowImageProcess = async (source: File | string) => {
    setRowStudioBusy(true);
    setFeedback(null);
    try {
      const processed = await processProductStudioImage(source, {
        sensitivity: studioSensitivity,
        enhanceColors: true,
        backdropStyle: studioBackdrop,
      });
      setRowStudioResult(processed);
      playSuccessChime();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to process photo.');
    } finally {
      setRowStudioBusy(false);
    }
  };

  const handleCreateProduct = (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const basePrice = Math.max(1, Math.round(Number(newPrice) || 50));
    const parsedMonthly = Number(newMonthlySubPrice);
    void handleAction(
      () =>
        createShopProduct({
          shop_id: shop.id,
          name_i18n: { en: newName.trim(), te: newName.trim(), hi: newName.trim(), ur: newName.trim() },
          category: isCombo ? 'combos' : newCategory,
          unit_label: newUnit.trim() || '1 unit',
          price_inr: basePrice,
          mrp_inr: Math.round(basePrice * 1.1),
          monthly_sub_price_inr:
            isMilk && Number.isFinite(parsedMonthly) && parsedMonthly > 0
              ? Math.round(parsedMonthly)
              : undefined,
          is_combo: isCombo,
          is_milk: isMilk,
          combo_items: isCombo ? [{ title: newName.trim(), qty: 1 }] : [],
          in_stock: true,
          ...(newStudioResult ? { thumb_url: newStudioResult.dataUrl } : {}),
        }),
      'Product saved to catalog.'
    ).then(() => {
      setNewName('');
      setNewMonthlySubPrice('');
      setIsCombo(false);
      setIsMilk(false);
      setNewStudioResult(null);
    });
  };

  return (
    <div className="space-y-6">
      <div
        className="p-6 rounded-3xl flex flex-wrap items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div>
          <p className="text-xs font-semibold" style={{ color: 'var(--kk-primary)' }}>
            {dict.portalShop} · Complex {shop.complex_id}
          </p>
          <h1 className="text-2xl font-bold mt-1" style={{ color: 'var(--kk-ink)' }}>
            {pickText(shop.name_i18n, lang)}
          </h1>
          <p className="text-xs mt-1 tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
            {pendingOrders.length} waiting · {shop.sla_miss_count} SLA misses · {shopProducts.length} products
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void handleAction(
                () => updateShopAvailability(shop.id, { is_open: !shop.is_open, holiday_note: holidayNote }),
                shop.is_open ? 'Shop paused for holiday / break.' : 'Shop is now OPEN for orders.'
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: shop.is_open ? 'var(--kk-status-green-soft)' : 'var(--kk-status-red-soft)',
              color: shop.is_open ? 'var(--kk-status-green)' : 'var(--kk-status-red)',
              border: '1px solid var(--kk-border)',
            }}
          >
            <span>{shop.is_open ? 'Shop OPEN' : 'Paused / Holiday'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playClickTick();
              setChimeEnabled((prev) => !prev);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: chimeEnabled ? 'var(--kk-primary-soft)' : 'var(--kk-surface-muted)',
              color: chimeEnabled ? 'var(--kk-primary)' : 'var(--kk-ink-muted)',
              border: '1px solid var(--kk-border)',
            }}
          >
            {chimeEnabled ? <Bell size={15} /> : <BellOff size={15} />}
            <span>{chimeEnabled ? 'Soft chime on' : 'Chime muted'}</span>
          </button>
        </div>

        <div className="w-full flex flex-wrap items-center gap-2 pt-3" style={{ borderTop: '1px solid var(--kk-border)' }}>
          <input
            type="text"
            value={holidayNote}
            onChange={(e) => setHolidayNote(e.target.value)}
            placeholder="Optional holiday / closing note (e.g. Back at 5 PM)"
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl text-xs"
            style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
          />
          <button
            type="button"
            onClick={() =>
              void handleAction(
                () => updateShopAvailability(shop.id, { holiday_note: holidayNote }),
                'Shop notice updated.'
              )
            }
            className="px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
          >
            Save Note
          </button>
        </div>

        {/* Ephemeral UPI Auto-Confirm & Push Permissions Strip */}
        <div
          className="w-full p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs"
          style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
        >
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
              Shop UPI Auto-Confirm · <span dir="ltr" className="font-mono" style={{ color: 'var(--kk-teal)' }}>{resolveShopUpiId(shop)}</span>
            </p>
            <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
              Reads GPay/PhonePe/Paytm/FamPay alerts strictly in memory to confirm orders — zero notifications stored.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {pushPerm !== 'unsupported' && pushPerm !== 'granted' && (
              <button
                type="button"
                onClick={async () => {
                  const next = await requestPushPermission();
                  setPushPerm(next);
                  if (next === 'granted') {
                    void showSystemPushNotification({
                      title: 'Shop Order & UPI Alerts Active',
                      body: 'New orders and confirmed UPI payments will appear instantly.',
                      tag: 'kk-shop-push',
                    });
                  }
                }}
                className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: '#FFFFFF' }}
              >
                Allow Push Alerts
              </button>
            )}
            {upiListenerStatus.supported && !upiListenerStatus.granted && (
              <button
                type="button"
                onClick={() => void openUpiNotificationSettings()}
                className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-accent)', color: '#FFFFFF' }}
              >
                Allow Payment Reader
              </button>
            )}
            <button
              type="button"
              disabled={simulatingUpi}
              onClick={async () => {
                const pendingUpi = shopOrders.find(
                  (o) =>
                    isUpiDoorMode(o.door_pay_mode) &&
                    o.payment_status !== 'paid' &&
                    !['cancelled', 'rejected', 'auto_rejected'].includes(o.status)
                );
                if (!pendingUpi) {
                  setFeedback('No pending UPI order found for this shop to test auto-confirmation.');
                  return;
                }
                setSimulatingUpi(true);
                try {
                  const res = await submitEphemeralUpiNotification({
                    title: 'Google Pay',
                    text: `Received ₹${pendingUpi.total_inr} from Resident for ${pendingUpi.order_code}`,
                    package_name: 'com.google.android.apps.nbu.paisa.user',
                    shop_id: shop.id,
                  });
                  if (res.matched) {
                    playSuccessChime();
                    await onRefresh();
                    setFeedback(`Auto-confirmed UPI payment for ${res.order_code} (₹${res.amount_inr}). Notification discarded.`);
                  } else {
                    setFeedback('No matching pending UPI order.');
                  }
                } finally {
                  setSimulatingUpi(false);
                }
              }}
              className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--kk-primary-soft)',
                color: 'var(--kk-primary)',
                border: '1px solid var(--kk-primary)',
              }}
            >
              {simulatingUpi ? 'Checking...' : 'Test UPI Auto-Confirm'}
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(['orders', 'catalog', 'milk', 'cash'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              playClickTick();
              setTab(t);
            }}
            className="px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer morph-fast"
            style={{
              backgroundColor: tab === t ? 'var(--kk-primary)' : 'var(--kk-surface)',
              color: tab === t ? 'var(--kk-primary-contrast)' : 'var(--kk-ink)',
              border: `1px solid ${tab === t ? 'var(--kk-primary)' : 'var(--kk-border)'}`,
            }}
          >
            {t === 'orders'
              ? `Orders (${shopOrders.length})`
              : t === 'catalog'
                ? `Catalog (${shopProducts.length})`
                : t === 'milk'
                  ? `Milk Plans (${shopMilkSubs.length})`
                  : `Cash Settlement (${shopLedger.length})`}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className="p-3 rounded-xl text-xs font-medium"
          style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)' }}
        >
          {feedback}
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-4">
          {shopOrders.length === 0 ? (
            <div
              className="p-8 rounded-2xl text-center text-sm"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                color: 'var(--kk-ink-muted)',
              }}
            >
              No orders for this shop yet.
            </div>
          ) : (
            shopOrders.map((order) => {
              const secLeft = getSlaRemainingSeconds(order.accept_deadline_at, nowMs);
              return (
                <article
                  key={order.id}
                  className="p-5 rounded-2xl space-y-4"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    border: '1px solid var(--kk-border)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                        <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                          {order.order_code}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{order.customer_name}</span>
                        <span aria-hidden="true">·</span>
                        <span dir="ltr">
                          C{order.complex_id} {order.block_tower}-{order.flat_no}
                        </span>
                      </div>
                      <p className="text-sm font-semibold mt-1" style={{ color: 'var(--kk-primary)' }}>
                        {dict.statusLabels[order.status]}
                        {order.status === 'placed' && (
                          <span
                            dir="ltr"
                            className="ms-2 font-mono tabular-nums"
                            style={{ color: 'var(--kk-status-amber)' }}
                          >
                            {formatCountdown(secLeft)}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="text-end">
                      <p dir="ltr" className="text-lg font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                        {formatINR(order.total_inr)}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                        {!isUpiDoorMode(order.door_pay_mode) ? (
                          `COD · Note ${formatINR(order.booked_note_inr ?? order.total_inr)}`
                        ) : order.payment_status === 'paid' ? (
                          <span
                            className="font-semibold"
                            style={{
                              color:
                                order.payment_confirm_source === 'customer_alert'
                                  ? 'var(--kk-ochre)'
                                  : 'var(--kk-status-green)',
                            }}
                          >
                            {order.payment_confirm_source === 'customer_alert'
                              ? `Customer UPI Alert · Verify Bank (${(order.upi_app || 'UPI').toUpperCase()})`
                              : `UPI Paid ✓ (${(order.upi_app || 'UPI').toUpperCase()})`}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--kk-accent)' }}>
                            UPI Pending ({(order.upi_app || 'UPI').toUpperCase()})
                          </span>
                        )}
                        {order.coupon_code ? ` · ${order.coupon_code}` : ''}
                      </p>
                    </div>
                  </div>

                  {((order.delivery_slot && order.delivery_slot !== 'now') ||
                    (order.delivery_instructions && order.delivery_instructions.length > 0) ||
                    order.delivery_note) && (
                    <div
                      className="px-3 py-2 rounded-xl text-xs space-y-0.5"
                      style={{ backgroundColor: 'var(--kk-canvas)', color: 'var(--kk-ink-muted)' }}
                    >
                      {order.delivery_slot && order.delivery_slot !== 'now' && (
                        <p>
                          Slot:{' '}
                          <strong style={{ color: 'var(--kk-ink)' }}>
                            {DELIVERY_SLOT_OPTIONS.find((s) => s.id === order.delivery_slot)?.label || order.delivery_slot}
                          </strong>
                        </p>
                      )}
                      {order.delivery_instructions && order.delivery_instructions.length > 0 && (
                        <p>Instructions: {order.delivery_instructions.join(', ')}</p>
                      )}
                      {order.delivery_note && <p>Note: {order.delivery_note}</p>}
                    </div>
                  )}

                  {/* Line items with 1-tap OOS drop */}
                  <div className="divide-y" style={{ borderColor: 'var(--kk-border)' }}>
                    {order.items.map((item) => (
                      <div
                        key={item.id}
                        className="py-2 flex items-center justify-between gap-3 text-sm"
                        style={{ borderColor: 'var(--kk-border)' }}
                      >
                        <span
                          className={item.status === 'auto_dropped_oos' ? 'line-through opacity-50' : ''}
                          style={{ color: 'var(--kk-ink)' }}
                        >
                          {item.qty}× {item.title_snapshot} ·{' '}
                          <span dir="ltr" className="tabular-nums">
                            {formatINR(item.unit_price_inr)}
                          </span>
                        </span>
                        {item.status === 'active' &&
                        ['placed', 'accepted', 'packing'].includes(order.status) ? (
                          <button
                            type="button"
                            onClick={() =>
                              void handleAction(
                                () => markOrderItemOOS(order.id, item.id),
                                `${item.title_snapshot} dropped and COD total recalculated.`
                              )
                            }
                            className="text-xs font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                            style={{
                              backgroundColor: 'var(--kk-status-red-soft)',
                              color: 'var(--kk-status-red)',
                            }}
                          >
                            Mark OOS
                          </button>
                        ) : (
                          <span className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                            {item.status === 'auto_dropped_oos' ? 'Dropped (OOS)' : 'Active'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Order state transitions */}
                  <div className="flex flex-wrap gap-2">
                    {order.status === 'placed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleAction(() => updateOrderStatus(order.id, 'accepted'))}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                        >
                          <Check size={14} /> {dict.acceptOrder}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAction(() => updateOrderStatus(order.id, 'rejected'))}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
                        >
                          <X size={14} /> {dict.rejectOrder}
                        </button>
                      </>
                    )}
                    {order.status === 'accepted' && (
                      <button
                        type="button"
                        onClick={() => void handleAction(() => updateOrderStatus(order.id, 'packing'))}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                      >
                        <Package size={14} /> {dict.markPacking}
                      </button>
                    )}
                    {order.status === 'packing' && (
                      <button
                        type="button"
                        onClick={() => void handleAction(() => updateOrderStatus(order.id, 'ready_for_pickup'))}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                      >
                        <Check size={14} /> {dict.markReady}
                      </button>
                    )}
                    {isUpiDoorMode(order.door_pay_mode) &&
                      order.payment_status !== 'paid' &&
                      !['cancelled', 'rejected', 'auto_rejected'].includes(order.status) && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleAction(
                              () => confirmOrderUpiPayment(order.id, { upi_app: order.upi_app || 'other' }),
                              `Confirmed UPI payment for ${order.order_code}.`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                          style={{
                            backgroundColor: 'var(--kk-status-green-soft)',
                            color: 'var(--kk-status-green)',
                            border: '1px solid var(--kk-status-green)',
                          }}
                        >
                          <Check size={14} /> Mark UPI Paid
                        </button>
                      )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {tab === 'catalog' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateProduct}
            className="p-5 rounded-2xl grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                Item name
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Fresh Mint Bunch"
                className="w-full px-3 py-2 rounded-xl text-sm"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                Unit
              </label>
              <input
                type="text"
                value={newUnit}
                onChange={(e) => setNewUnit(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                Price (₹)
              </label>
              <input
                type="number"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                Category
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as Exclude<ProductCategory, 'all'>)}
                className="w-full px-3 py-2 rounded-xl text-sm"
                style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
              >
                <option value="vegetables">Vegetables</option>
                <option value="dairy">Dairy</option>
                <option value="staples">Staples</option>
                <option value="spices">Spices</option>
                <option value="breakfast">Breakfast</option>
                <option value="combos">Combos</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1 text-xs shrink-0" style={{ color: 'var(--kk-ink-muted)' }}>
                <input type="checkbox" checked={isCombo} onChange={(e) => setIsCombo(e.target.checked)} />
                Combo
              </label>
              <label className="inline-flex items-center gap-1 text-xs shrink-0" style={{ color: 'var(--kk-ink-muted)' }}>
                <input type="checkbox" checked={isMilk} onChange={(e) => setIsMilk(e.target.checked)} />
                Milk
              </label>
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                <Plus size={14} /> Add
              </button>
            </div>
            {isMilk && (
              <div className="sm:col-span-6 pt-1 flex flex-wrap items-center gap-3">
                <label className="text-xs font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
                  Monthly Subscription Price (₹/mo):
                </label>
                <input
                  type="number"
                  min={1}
                  value={newMonthlySubPrice}
                  onChange={(e) => setNewMonthlySubPrice(e.target.value)}
                  placeholder={`Default ${Math.max(1, (Number(newPrice) || 50) * 30)}`}
                  dir="ltr"
                  className="w-40 px-3 py-1.5 rounded-xl text-xs tabular-nums"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
              </div>
            )}

            {/* Product Studio Image Upload + Auto Background Removal */}
            <div
              className="sm:col-span-6 pt-3 mt-1 flex flex-wrap items-center justify-between gap-3"
              style={{ borderTop: '1px solid var(--kk-border)' }}
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--kk-primary-soft)',
                    color: 'var(--kk-primary)',
                    border: '1px solid var(--kk-primary)',
                  }}
                >
                  <ImagePlus size={14} />
                  <span>{newStudioBusy ? 'Removing BG...' : 'Upload & Enhance Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleNewImageSelect(e)}
                    className="sr-only"
                  />
                </label>
                <select
                  aria-label="Studio backdrop tone"
                  value={studioBackdrop}
                  onChange={(e) =>
                    setStudioBackdrop(e.target.value as 'warm_stone' | 'pure_ivory' | 'soft_sage')
                  }
                  className="px-2.5 py-2 rounded-xl text-xs"
                  style={{
                    backgroundColor: 'var(--kk-canvas)',
                    border: '1px solid var(--kk-border)',
                    color: 'var(--kk-ink)',
                  }}
                >
                  <option value="warm_stone">Warm Stone Backdrop</option>
                  <option value="pure_ivory">Pure Ivory Backdrop</option>
                  <option value="soft_sage">Soft Sage Backdrop</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                  <span>BG Clean</span>
                  <input
                    type="range"
                    min={18}
                    max={65}
                    value={studioSensitivity}
                    onChange={(e) => setStudioSensitivity(Number(e.target.value))}
                  />
                </label>
              </div>

              {newStudioResult && (
                <div className="flex items-center gap-2">
                  <img
                    src={newStudioResult.dataUrl}
                    alt="Studio enhanced product preview"
                    className="w-14 h-11 rounded-xl object-cover"
                    style={{ border: '1px solid var(--kk-border)' }}
                  />
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--kk-status-green)' }}>
                    {newStudioResult.removedBgPct}% BG cleared
                  </span>
                  <button
                    type="button"
                    onClick={() => setNewStudioResult(null)}
                    className="p-1 rounded-lg cursor-pointer"
                    style={{ color: 'var(--kk-ink-subtle)' }}
                    aria-label="Remove uploaded preview"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>
          </form>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCatalogFilter('all')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: catalogFilter === 'all' ? 'var(--kk-primary)' : 'var(--kk-surface)',
                color: catalogFilter === 'all' ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                border: '1px solid var(--kk-border)',
              }}
            >
              All ({shopProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setCatalogFilter('low_or_oos')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: catalogFilter === 'low_or_oos' ? 'var(--kk-accent)' : 'var(--kk-surface)',
                color: catalogFilter === 'low_or_oos' ? '#fff' : 'var(--kk-ink-muted)',
                border: '1px solid var(--kk-border)',
              }}
            >
              Low / Out ({shopProducts.filter((p) => !p.in_stock || p.low_stock).length})
            </button>
          </div>

          <div
            className="rounded-2xl overflow-hidden divide-y"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            {visibleCatalog.map((prod) => {
              const isMilkItem = isMilkProduct(prod);
              const draft = priceDrafts[prod.id] ?? {
                price: String(prod.price_inr),
                mrp: String(prod.mrp_inr),
                monthly: String(getEffectiveMonthlySubPrice(prod)),
              };
              const isStudioOpen = editingStudioId === prod.id;
              return (
                <div
                  key={prod.id}
                  className="p-4 space-y-3"
                  style={{ borderColor: 'var(--kk-border)' }}
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={prod.thumb_url}
                        alt={pickText(prod.name_i18n, lang)}
                        className="w-14 h-12 rounded-xl object-cover shrink-0"
                        style={{
                          backgroundColor: 'var(--kk-studio-bg)',
                          border: '1px solid var(--kk-border)',
                        }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                          {pickText(prod.name_i18n, lang)}
                        </p>
                        <p className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                          {prod.category} · {prod.unit_label} · {prod.is_combo ? 'Combo bundle' : isMilkItem ? 'Monthly Milk SKU' : 'Single SKU'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label
                          htmlFor={`shop-price-${prod.id}`}
                          className="block text-[10px] font-medium mb-0.5"
                          style={{ color: 'var(--kk-ink-subtle)' }}
                        >
                          Price (₹)
                        </label>
                        <input
                          id={`shop-price-${prod.id}`}
                          type="number"
                          min={1}
                          dir="ltr"
                          value={draft.price}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [prod.id]: { ...draft, price: e.target.value },
                            }))
                          }
                          className="w-20 px-2 py-1.5 rounded-lg text-xs font-semibold tabular-nums"
                          style={{
                            backgroundColor: 'var(--kk-canvas)',
                            border: '1px solid var(--kk-border)',
                            color: 'var(--kk-ink)',
                          }}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`shop-mrp-${prod.id}`}
                          className="block text-[10px] font-medium mb-0.5"
                          style={{ color: 'var(--kk-ink-subtle)' }}
                        >
                          MRP (₹)
                        </label>
                        <input
                          id={`shop-mrp-${prod.id}`}
                          type="number"
                          min={1}
                          dir="ltr"
                          value={draft.mrp}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [prod.id]: { ...draft, mrp: e.target.value },
                            }))
                          }
                          className="w-20 px-2 py-1.5 rounded-lg text-xs tabular-nums"
                          style={{
                            backgroundColor: 'var(--kk-canvas)',
                            border: '1px solid var(--kk-border)',
                            color: 'var(--kk-ink)',
                          }}
                        />
                      </div>
                      {isMilkItem && (
                        <div>
                          <label
                            htmlFor={`shop-monthly-${prod.id}`}
                            className="block text-[10px] font-medium mb-0.5"
                            style={{ color: 'var(--kk-primary)' }}
                          >
                            Monthly Sub (₹)
                          </label>
                          <input
                            id={`shop-monthly-${prod.id}`}
                            type="number"
                            min={1}
                            dir="ltr"
                            value={draft.monthly}
                            onChange={(e) =>
                              setPriceDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, monthly: e.target.value },
                              }))
                            }
                            className="w-24 px-2 py-1.5 rounded-lg text-xs font-semibold tabular-nums"
                            style={{
                              backgroundColor: 'var(--kk-primary-soft)',
                              border: '1px solid var(--kk-primary)',
                              color: 'var(--kk-primary)',
                            }}
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const nextPrice = Math.max(1, Math.round(Number(draft.price) || prod.price_inr));
                          const nextMrp = Math.max(nextPrice, Math.round(Number(draft.mrp) || nextPrice));
                          const nextMonthly = Math.max(
                            1,
                            Math.round(Number(draft.monthly) || nextPrice * 30)
                          );
                          void handleAction(
                            () =>
                              patchShopProduct(prod.id, {
                                price_inr: nextPrice,
                                mrp_inr: nextMrp,
                                ...(isMilkItem ? { monthly_sub_price_inr: nextMonthly } : {}),
                              }),
                            `Saved prices for ${pickText(prod.name_i18n, lang)}.`
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          playClickTick();
                          if (isStudioOpen) {
                            setEditingStudioId(null);
                            setRowStudioResult(null);
                          } else {
                            setEditingStudioId(prod.id);
                            setRowStudioResult(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: isStudioOpen ? 'var(--kk-teal-soft)' : 'var(--kk-surface-muted)',
                          color: isStudioOpen ? 'var(--kk-teal)' : 'var(--kk-ink)',
                        }}
                      >
                        <Camera size={13} />
                        <span>Studio Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(() => patchShopProduct(prod.id, { low_stock: !prod.low_stock }))}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: prod.low_stock ? 'var(--kk-status-amber-soft)' : 'var(--kk-surface-muted)',
                          color: prod.low_stock ? 'var(--kk-status-amber)' : 'var(--kk-ink-muted)',
                        }}
                      >
                        {prod.low_stock ? 'Low Stock' : 'Mark Low'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAction(() => patchShopProduct(prod.id, { in_stock: !prod.in_stock, low_stock: false }))}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor: prod.in_stock ? 'var(--kk-status-green-soft)' : 'var(--kk-status-red-soft)',
                          color: prod.in_stock ? 'var(--kk-status-green)' : 'var(--kk-status-red)',
                        }}
                      >
                        {prod.in_stock ? 'In Stock' : 'Out of Stock'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${prod.name_i18n.en}`}
                        onClick={() => void handleAction(() => deleteShopProduct(prod.id))}
                        className="p-2 rounded-lg cursor-pointer"
                        style={{ color: 'var(--kk-status-red)' }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  {isStudioOpen && (
                    <div
                      className="p-3.5 rounded-xl space-y-3"
                      style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold inline-flex items-center gap-1.5" style={{ color: 'var(--kk-ink)' }}>
                          <Sparkles size={14} style={{ color: 'var(--kk-teal)' }} />
                          <span>Product Studio · Remove Background &amp; Pop Color</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--kk-primary)', color: '#FFFFFF' }}
                          >
                            <span>Upload Photo</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handleRowImageProcess(file);
                              }}
                              className="sr-only"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={rowStudioBusy}
                            onClick={() => void handleRowImageProcess(prod.thumb_url)}
                            className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                            style={{ backgroundColor: 'var(--kk-surface)', color: 'var(--kk-ink)', border: '1px solid var(--kk-border)' }}
                          >
                            {rowStudioBusy ? 'Processing...' : 'Enhance Current Photo'}
                          </button>
                        </div>
                      </div>

                      {rowStudioResult && (
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="flex items-center gap-3">
                            <img
                              src={rowStudioResult.originalDataUrl}
                              alt="Original photo"
                              className="w-16 h-12 rounded-lg object-cover opacity-75"
                              style={{ border: '1px solid var(--kk-border)' }}
                            />
                            <span className="text-xs font-semibold" style={{ color: 'var(--kk-ink-muted)' }}>→</span>
                            <img
                              src={rowStudioResult.dataUrl}
                              alt="Studio enhanced photo"
                              className="w-20 h-15 rounded-xl object-cover"
                              style={{ border: '1.5px solid var(--kk-primary)' }}
                            />
                            <span className="text-[11px] font-semibold" style={{ color: 'var(--kk-status-green)' }}>
                              {rowStudioResult.removedBgPct}% BG removed
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAction(
                                () => patchShopProduct(prod.id, { thumb_url: rowStudioResult.dataUrl }),
                                `Updated studio image for ${pickText(prod.name_i18n, lang)}.`
                              ).then(() => {
                                setEditingStudioId(null);
                                setRowStudioResult(null);
                              })
                            }
                            className="px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                            style={{ backgroundColor: 'var(--kk-status-green)', color: '#FFFFFF' }}
                          >
                            Save Studio Photo
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'milk' && (
        <div
          className="rounded-2xl overflow-hidden divide-y"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          {shopMilkSubs.length === 0 ? (
            <p className="p-8 text-center text-sm" style={{ color: 'var(--kk-ink-muted)' }}>
              No monthly milk subscriptions for this shop yet.
            </p>
          ) : (
            shopMilkSubs.map((sub) => {
              const advancePaid = sub.payment_status === 'advance_paid';
              return (
                <div
                  key={sub.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  style={{ borderColor: 'var(--kk-border)' }}
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--kk-ink)' }}>
                      <Milk size={14} style={{ color: 'var(--kk-primary)' }} aria-hidden="true" />
                      <span>
                        {sub.qty}× {sub.product_title} ·{' '}
                        <span dir="ltr">
                          {sub.months} {sub.months === 1 ? 'Month' : 'Months'}
                        </span>
                      </span>
                    </p>
                    <p style={{ color: 'var(--kk-ink-muted)' }}>
                      {sub.customer_name} · C{sub.complex_id} {sub.block_tower} {sub.flat_no} ·{' '}
                      {sub.slot === 'morning_6_8' ? 'Morning 6–8 AM' : 'Evening 5–7 PM'}
                    </p>
                    <p dir="ltr" className="tabular-nums" style={{ color: 'var(--kk-ink-subtle)' }}>
                      {sub.starts_on} → {sub.ends_on} · {formatINR(sub.monthly_price_inr)}/mo · Plan Total{' '}
                      {formatINR(sub.total_amount_inr)} · Start Advance ({sub.advance_pct}%):{' '}
                      <strong style={{ color: 'var(--kk-primary)' }}>{formatINR(sub.upfront_amount_inr)}</strong> · Balance{' '}
                      {formatINR(sub.remaining_balance_inr)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void handleAction(
                          () =>
                            updateMilkSubscription(sub.id, {
                              payment_status: advancePaid ? 'advance_pending' : 'advance_paid',
                            }),
                          advancePaid ? 'Marked advance pending.' : 'Marked start advance paid.'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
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
                        void handleAction(
                          () =>
                            updateMilkSubscription(sub.id, {
                              status: sub.status === 'active' ? 'paused' : 'active',
                            }),
                          `Subscription ${sub.status === 'active' ? 'paused' : 'activated'}.`
                        )
                      }
                      className="px-3 py-1.5 rounded-lg font-semibold cursor-pointer"
                      style={{
                        backgroundColor:
                          sub.status === 'active' ? 'var(--kk-primary-soft)' : 'var(--kk-surface-muted)',
                        color: sub.status === 'active' ? 'var(--kk-primary)' : 'var(--kk-ink-muted)',
                      }}
                    >
                      {sub.status === 'active' ? 'Active' : 'Paused'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'cash' && (
        <div
          className="rounded-2xl overflow-hidden divide-y"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          {shopLedger.length === 0 ? (
            <p className="p-8 text-center text-sm" style={{ color: 'var(--kk-ink-muted)' }}>
              No COD settlement records yet.
            </p>
          ) : (
            shopLedger.map((entry) => (
              <div
                key={entry.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--kk-border)' }}
              >
                <div>
                  <p className="text-sm font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                    <span dir="ltr">{entry.order_code}</span> · Collected{' '}
                    <span dir="ltr">{formatINR(entry.cash_collected_inr)}</span>
                  </p>
                  <p className="text-xs tabular-nums" style={{ color: 'var(--kk-ink-muted)' }}>
                    Rider fee {formatINR(entry.rider_earning_inr)} · Payable to shop{' '}
                    <span className="font-semibold">{formatINR(entry.shop_payable_inr)}</span> ·{' '}
                    {entry.settlement_status}
                  </p>
                </div>
                {entry.settlement_status === 'pending' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleAction(
                          () => settleLedgerEntry(entry.id, 'confirmed'),
                          `Settlement confirmed for ${entry.order_code}.`
                        )
                      }
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                    >
                      Confirm Handover
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAction(() => settleLedgerEntry(entry.id, 'disputed'))}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
                    >
                      Dispute
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
