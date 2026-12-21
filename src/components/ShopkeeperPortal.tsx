import { useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Package,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  createShopProduct,
  deleteShopProduct,
  markOrderItemOOS,
  patchShopProduct,
  settleLedgerEntry,
  updateOrderStatus,
} from '../lib/api';
import { playClickTick, playOrderChime } from '../lib/audio';
import { formatCountdown, getSlaRemainingSeconds } from '../lib/economics';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import type {
  CashLedgerEntry,
  Language,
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
  lang: Language;
  dict: Dictionary;
  onRefresh: () => Promise<void>;
}

export function ShopkeeperPortal({
  shop,
  orders,
  products,
  ledger,
  lang,
  dict,
  onRefresh,
}: ShopkeeperPortalProps) {
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tab, setTab] = useState<'orders' | 'catalog' | 'cash'>('orders');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('500 g');
  const [newPrice, setNewPrice] = useState('65');
  const [newCategory, setNewCategory] = useState<Exclude<ProductCategory, 'all'>>('vegetables');
  const [isCombo, setIsCombo] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const shopOrders = orders.filter((o) => o.shop_id === shop.id);
  const pendingOrders = shopOrders.filter((o) => o.status === 'placed');
  const shopProducts = products.filter((p) => p.shop_id === shop.id);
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

  const handleCreateProduct = (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    void handleAction(
      () =>
        createShopProduct({
          shop_id: shop.id,
          name_i18n: { en: newName.trim(), te: newName.trim(), hi: newName.trim(), ur: newName.trim() },
          category: isCombo ? 'combos' : newCategory,
          unit_label: newUnit.trim() || '1 unit',
          price_inr: Number(newPrice) || 50,
          mrp_inr: Math.round((Number(newPrice) || 50) * 1.1),
          is_combo: isCombo,
          combo_items: isCombo ? [{ title: newName.trim(), qty: 1 }] : [],
          in_stock: true,
        }),
      'Product saved to catalog.'
    ).then(() => {
      setNewName('');
      setIsCombo(false);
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
          <span>{chimeEnabled ? 'Order chime on' : 'Order chime muted'}</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2">
        {(['orders', 'catalog', 'cash'] as const).map((t) => (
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
                        {order.door_pay_mode === 'cash'
                          ? `COD · Note ${formatINR(order.booked_note_inr ?? order.total_inr)}`
                          : 'Rider UPI QR'}
                      </p>
                    </div>
                  </div>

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
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs shrink-0" style={{ color: 'var(--kk-ink-muted)' }}>
                <input type="checkbox" checked={isCombo} onChange={(e) => setIsCombo(e.target.checked)} />
                Combo
              </label>
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </form>

          <div
            className="rounded-2xl overflow-hidden divide-y"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            {shopProducts.map((prod) => (
              <div
                key={prod.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--kk-border)' }}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold" style={{ color: 'var(--kk-ink)' }}>
                    {pickText(prod.name_i18n, lang)}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                    {prod.category} · {prod.unit_label} · {prod.is_combo ? 'Combo bundle' : 'Single SKU'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span dir="ltr" className="text-sm font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                    {formatINR(prod.price_inr)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleAction(() => patchShopProduct(prod.id, { price_inr: prod.price_inr + 5 }))}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                  >
                    +₹5
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAction(() => patchShopProduct(prod.id, { in_stock: !prod.in_stock }))}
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
            ))}
          </div>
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
