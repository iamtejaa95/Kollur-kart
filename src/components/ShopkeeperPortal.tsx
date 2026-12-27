import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bell,
  BellOff,
  Camera,
  Check,
  Clock,
  FileSpreadsheet,
  ImagePlus,
  Milk,
  Package,
  Phone,
  Plus,
  ShoppingBag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  bulkCreateShopProducts,
  confirmOrderUpiPayment,
  createShopProduct,
  deleteShopProduct,
  markOrderItemOOS,
  patchShopProduct,
  settleLedgerEntry,
  updateMilkSubscription,
  updateOrderStatus,
  updateShopAvailability,
} from '../lib/api';
import { playClickTick, playOrderChime, playSuccessChime } from '../lib/audio';
import { computeMultiShopBatchCodes } from '../lib/batchPickup';
import {
  buildDraftProductPayload,
  parseBulkCatalogInput,
} from '../lib/bulkCatalog';
import {
  DELIVERY_SLOT_OPTIONS,
  formatCountdown,
  formatShopHours,
  getCategoryLabel,
  getSlaRemainingSeconds,
  isMilkProduct,
  normalizeCategories,
} from '../lib/economics';
import {
  computeDiscountedPriceFromPct,
  getVerifiedProductDiscount,
  validateProductDiscount,
} from '../lib/discount';
import { formatINR, pickText, type Dictionary } from '../lib/i18n';
import { resolveAssetUrl, uploadCompressedImage } from '../lib/imageUpload';
import { requestShopkeeperCameraPermission } from '../lib/permissions';
import { formatStockLabel, normalizeStockQty, resolveStockFromQty } from '../lib/stock';
import { getEffectiveMonthlySubPrice, normalizeMilkSubscriptionRecord } from '../lib/subscriptions';
import { useScrollLock } from '../lib/useScrollLock';
import { isUpiDoorMode } from '../lib/upi';
import type {
  CashLedgerEntry,
  CategoryItem,
  Language,
  MilkSubscription,
  Order,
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
  categories?: CategoryItem[];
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
  categories,
  lang,
  dict,
  onRefresh,
}: ShopkeeperPortalProps) {
  const categoryList = normalizeCategories(categories);
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tab, setTab] = useState<'orders' | 'catalog' | 'import' | 'milk' | 'cash'>('orders');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('500 g');
  const [newPrice, setNewPrice] = useState('65');
  const [newDiscountActive, setNewDiscountActive] = useState(false);
  const [newMrp, setNewMrp] = useState('80');
  const [newStockQty, setNewStockQty] = useState('20');
  const [newDescription, setNewDescription] = useState('');
  const [newMonthlySubPrice, setNewMonthlySubPrice] = useState('');
  const [newCategory, setNewCategory] = useState<string>(categoryList[0]?.id || 'vegetables');
  const [isCombo, setIsCombo] = useState(false);
  const [isMilk, setIsMilk] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'low_or_oos'>('all');
  const [priceDrafts, setPriceDrafts] = useState<
    Record<
      string,
      {
        price: string;
        mrp: string;
        discountActive: boolean;
        monthly: string;
        unit: string;
        category: string;
        description: string;
        stockQty: string;
      }
    >
  >({});
  const [holidayNote, setHolidayNote] = useState(shop.holiday_note || '');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Simple direct product photo upload & camera capture + popup modals
  const [newPhotoUrl, setNewPhotoUrl] = useState<string | null>(null);
  const [newPhotoBusy, setNewPhotoBusy] = useState(false);
  const [uploadingProductId, setUploadingProductId] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null);
  const [showAddSingleForm, setShowAddSingleForm] = useState(false);
  const [bulkRawText, setBulkRawText] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const selectedProduct = selectedProductId
    ? products.find((p) => p.id === selectedProductId) ?? null
    : null;
  const selectedOrder = selectedOrderId
    ? orders.find((o) => o.id === selectedOrderId) ?? null
    : null;
  useScrollLock(Boolean(selectedProduct || selectedOrder || previewProofUrl));

  const parsedBulk = useMemo(
    () => parseBulkCatalogInput(bulkRawText, categoryList),
    [bulkRawText, categoryList]
  );

  const hoursLabel = formatShopHours(shop);

  const shopMilkSubs = milkSubscriptions
    .filter((m) => m.shop_id === shop.id)
    .map((m) => normalizeMilkSubscriptionRecord(m, milkSubAdvancePct));

  const batchCodeMap = useMemo(() => computeMultiShopBatchCodes(orders), [orders]);

  const shopOrders = orders.filter((o) => o.shop_id === shop.id);
  const pendingOrders = shopOrders.filter((o) => o.status === 'placed');
  const activePrepOrders = shopOrders.filter((o) =>
    ['accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(o.status)
  );
  const deliveredSalesInr = shopOrders
    .filter((o) => o.status === 'delivered')
    .reduce((sum, o) => sum + o.total_inr, 0);
  const shopProducts = products.filter((p) => p.shop_id === shop.id);
  const visibleCatalog =
    catalogFilter === 'low_or_oos'
      ? shopProducts.filter((p) => !p.in_stock || p.low_stock)
      : shopProducts;
  const shopLedger = ledger.filter((l) => l.shop_id === shop.id);
  const pendingLedger = shopLedger.filter((l) => l.settlement_status === 'pending');
  const confirmedLedger = shopLedger.filter((l) => l.settlement_status === 'confirmed');
  const codPendingInr = pendingLedger.reduce((sum, l) => sum + l.cash_collected_inr, 0);
  const codCollectedInr = shopLedger.reduce((sum, l) => sum + l.cash_collected_inr, 0);
  const codRiderFeeInr = shopLedger.reduce((sum, l) => sum + l.rider_earning_inr, 0);
  const codShopPayableInr = shopLedger.reduce((sum, l) => sum + l.shop_payable_inr, 0);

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

  const handleAction = async (fn: () => Promise<unknown>, okText?: string): Promise<boolean> => {
    playClickTick();
    setFeedback(null);
    try {
      await fn();
      await onRefresh();
      if (okText) setFeedback(okText);
      return true;
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Action failed.');
      return false;
    }
  };

  const handleNewImageSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setNewPhotoBusy(true);
    setFeedback(null);
    try {
      const uploadedUrl = await uploadCompressedImage(file, {
        maxDim: 800,
        minDim: 640,
        quality: 0.84,
        targetMaxBytes: 95 * 1024,
        enhance: true,
        folder: 'products',
        refId: shop.id,
      });
      setNewPhotoUrl(uploadedUrl);
      playSuccessChime();
      setFeedback('Photo ready — tap Add to publish it for customers.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      input.value = '';
      setNewPhotoBusy(false);
    }
  };

  const handleRowPhotoUpload = async (prod: ShopProduct, file?: File) => {
    if (!file) return;
    setUploadingProductId(prod.id);
    setFeedback(null);
    try {
      const uploadedUrl = await uploadCompressedImage(file, {
        maxDim: 800,
        minDim: 640,
        quality: 0.84,
        targetMaxBytes: 95 * 1024,
        enhance: true,
        folder: 'products',
        refId: prod.id,
      });
      await patchShopProduct(prod.id, { thumb_url: uploadedUrl });
      await onRefresh();
      playSuccessChime();
      setFeedback(`Photo updated for ${pickText(prod.name_i18n, lang)} — live for customers.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save photo.');
    } finally {
      setUploadingProductId(null);
    }
  };

  const handleCreateProduct = (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const basePrice = Math.max(1, Math.round(Number(newPrice) || 50));
    const candidateMrp = newDiscountActive ? Math.round(Number(newMrp) || basePrice) : basePrice;
    const discountCheck = validateProductDiscount({
      priceInr: basePrice,
      mrpInr: candidateMrp,
      discountActive: newDiscountActive,
    });
    if (!discountCheck.valid) {
      setFeedback(discountCheck.error || 'Invalid product discount.');
      return;
    }
    const parsedMonthly = Number(newMonthlySubPrice);
    const parsedQty = normalizeStockQty(newStockQty);
    const stockMeta = resolveStockFromQty(parsedQty, true, false);
    void handleAction(
      () =>
        createShopProduct({
          shop_id: shop.id,
          name_i18n: { en: newName.trim(), te: newName.trim(), hi: newName.trim(), ur: newName.trim() },
          category: isCombo ? 'combos' : newCategory,
          unit_label: newUnit.trim() || '1 unit',
          price_inr: discountCheck.priceInr,
          mrp_inr: discountCheck.mrpInr,
          discount_active: discountCheck.discountActive,
          monthly_sub_price_inr:
            isMilk && Number.isFinite(parsedMonthly) && parsedMonthly > 0
              ? Math.round(parsedMonthly)
              : undefined,
          is_combo: isCombo,
          is_milk: isMilk,
          combo_items: isCombo ? [{ title: newName.trim(), qty: 1 }] : [],
          in_stock: stockMeta.in_stock,
          low_stock: stockMeta.low_stock,
          ...(typeof stockMeta.stock_qty === 'number' ? { stock_qty: stockMeta.stock_qty } : {}),
          ...(newDescription.trim() ? { description: newDescription.trim() } : {}),
          ...(newPhotoUrl ? { thumb_url: newPhotoUrl } : {}),
        }),
      'Product saved — now visible to customers.'
    ).then((ok) => {
      if (!ok) return;
      setNewName('');
      setNewDescription('');
      setNewDiscountActive(false);
      setNewMrp('80');
      setNewStockQty('20');
      setNewMonthlySubPrice('');
      setIsCombo(false);
      setIsMilk(false);
      setNewPhotoUrl(null);
      setShowAddSingleForm(false);
    });
  };

  const handleBulkFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setBulkRawText(text);
      setFeedback(`Loaded ${file.name} — review items below and tap Import.`);
    } catch {
      setFeedback('Could not read catalog file. Please select a .json or .csv file.');
    }
  };

  const handleBulkImportSubmit = async () => {
    if (parsedBulk.items.length === 0 || bulkBusy) return;
    playClickTick();
    setBulkBusy(true);
    setFeedback(null);
    try {
      const payloads = parsedBulk.items.map((item) => buildDraftProductPayload(shop.id, item));
      const res = await bulkCreateShopProducts(shop.id, payloads);
      await onRefresh();
      playSuccessChime();
      setBulkRawText('');
      setTab('catalog');
      setFeedback(
        `Imported ${res.products.length} item${res.products.length === 1 ? '' : 's'} into catalog${
          res.skipped.length > 0 ? ` (${res.skipped.length} skipped)` : ''
        }.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Calm Shop Header + Today's Summary */}
      <div
        className="p-4 sm:p-5 rounded-2xl space-y-4"
        style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold" style={{ color: 'var(--kk-primary)' }}>
              {dict.portalShop} · Complex {shop.complex_id}
            </p>
            <h1 className="text-xl sm:text-2xl font-bold mt-0.5 truncate" style={{ color: 'var(--kk-ink)' }}>
              {pickText(shop.name_i18n, lang)}
            </h1>
            {hoursLabel && (
              <p className="text-xs mt-1 inline-flex items-center gap-1 font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
                <Clock size={12} style={{ color: 'var(--kk-primary)' }} /> {hoursLabel}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                void handleAction(
                  () => updateShopAvailability(shop.id, { is_open: !shop.is_open, holiday_note: holidayNote }),
                  shop.is_open ? 'Shop paused for holiday / break.' : 'Shop is now OPEN for orders.'
                )
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: shop.is_open ? 'var(--kk-status-green-soft)' : 'var(--kk-status-red-soft)',
                color: shop.is_open ? 'var(--kk-status-green)' : 'var(--kk-status-red)',
              }}
            >
              <span>{shop.is_open ? 'Shop Open' : 'Paused'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClickTick();
                setChimeEnabled((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: chimeEnabled ? 'var(--kk-primary-soft)' : 'var(--kk-surface-muted)',
                color: chimeEnabled ? 'var(--kk-primary)' : 'var(--kk-ink-muted)',
              }}
            >
              {chimeEnabled ? <Bell size={14} /> : <BellOff size={14} />}
              <span>{chimeEnabled ? 'Chime On' : 'Muted'}</span>
            </button>
          </div>
        </div>

        {/* Today's Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            {
              label: 'Waiting Orders',
              value: String(pendingOrders.length),
              tone: pendingOrders.length > 0 ? 'var(--kk-status-amber)' : 'var(--kk-ink)',
            },
            { label: 'Active Prep', value: String(activePrepOrders.length), tone: 'var(--kk-primary)' },
            { label: 'Delivered Sales', value: formatINR(deliveredSalesInr), tone: 'var(--kk-ink)' },
            {
              label: 'COD Pending',
              value: formatINR(codPendingInr),
              tone: pendingLedger.length > 0 ? 'var(--kk-status-amber)' : 'var(--kk-ink-muted)',
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="px-3.5 py-2.5 rounded-xl"
              style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
            >
              <p className="text-[11px] font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
                {stat.label}
              </p>
              <p dir="ltr" className="text-lg font-bold tabular-nums mt-0.5" style={{ color: stat.tone }}>
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-3" style={{ borderTop: '1px solid var(--kk-border)' }}>
          <input
            type="text"
            value={holidayNote}
            onChange={(e) => setHolidayNote(e.target.value)}
            placeholder="Optional notice for customers (e.g. Back at 5 PM)"
            className="flex-1 min-w-[180px] px-3 py-2 rounded-xl text-xs"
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
            className="px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer shrink-0"
            style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
          >
            Save Note
          </button>
        </div>
      </div>

      {/* Single-Row Scrollable Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(['orders', 'catalog', 'import', 'milk', 'cash'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              playClickTick();
              setTab(t);
            }}
            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer morph-fast"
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
                : t === 'import'
                  ? 'Import File'
                  : t === 'milk'
                    ? `Milk Plans (${shopMilkSubs.length})`
                    : `Cash (${pendingLedger.length} due)`}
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
              const customerTel = order.customer_phone ? `tel:${order.customer_phone.replace(/[^\d+]/g, '')}` : '';
              const batchCode = batchCodeMap.get(order.id);
              return (
                <article
                  key={order.id}
                  onClick={() => {
                    playClickTick();
                    setSelectedOrderId(order.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedOrderId(order.id);
                    }
                  }}
                  className="p-4 sm:p-5 rounded-2xl space-y-3 cursor-pointer transition-colors hover:border-[var(--kk-primary)]"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    border: `1px solid ${order.status === 'placed' ? 'var(--kk-status-amber)' : 'var(--kk-border)'}`,
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--kk-ink-subtle)' }}>
                        <span dir="ltr" className="font-semibold tabular-nums" style={{ color: 'var(--kk-ink)' }}>
                          {order.order_code}
                        </span>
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
                        <span aria-hidden="true">·</span>
                        <span>{order.customer_name}</span>
                        <span aria-hidden="true">·</span>
                        <span dir="ltr">
                          C{order.complex_id} {order.block_tower}-{order.flat_no}
                        </span>
                        {customerTel && (
                          <a
                            href={customerTel}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline"
                            style={{ color: 'var(--kk-primary)' }}
                          >
                            <Phone size={11} /> Call
                          </a>
                        )}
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
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleAction(
                                () => markOrderItemOOS(order.id, item.id),
                                `${item.title_snapshot} dropped and COD total recalculated.`
                              );
                            }}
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

                  {/* Customer Uploaded UPI Payment Screenshot Proof */}
                  {order.payment_screenshot_url && (
                    <div
                      className="p-3 rounded-xl flex items-center justify-between gap-3"
                      style={{
                        backgroundColor: 'var(--kk-canvas)',
                        border: '1px solid var(--kk-border)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewProofUrl(order.payment_screenshot_url || null)}
                        className="flex items-center gap-3 text-start cursor-pointer min-w-0"
                      >
                        <img
                          src={resolveAssetUrl(order.payment_screenshot_url)}
                          alt={`Payment screenshot for ${order.order_code}`}
                          loading="lazy"
                          decoding="async"
                          className="w-12 h-12 rounded-lg object-cover shrink-0"
                          style={{ border: '1px solid var(--kk-primary)' }}
                        />
                        <div className="min-w-0 text-xs">
                          <p className="font-bold" style={{ color: 'var(--kk-ink)' }}>
                            Payment Screenshot Uploaded
                          </p>
                          <p style={{ color: 'var(--kk-ink-muted)' }}>
                            Tap to view full screenshot before marking paid
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedOrderId(order.id);
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
                        style={{
                          backgroundColor: 'var(--kk-primary-soft)',
                          color: 'var(--kk-primary)',
                        }}
                      >
                        Review &amp; Decide
                      </button>
                    </div>
                  )}

                  {/* Order state transitions */}
                  <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                    {order.status === 'placed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedOrderId(order.id)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                        >
                          <Check size={14} /> Review &amp; Accept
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
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
                  color: catalogFilter === 'low_or_oos' ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                  border: '1px solid var(--kk-border)',
                }}
              >
                Low / Out ({shopProducts.filter((p) => !p.in_stock || p.low_stock).length})
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                playClickTick();
                setShowAddSingleForm((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer morph-fast"
              style={{
                backgroundColor: showAddSingleForm ? 'var(--kk-surface-muted)' : 'var(--kk-primary)',
                color: showAddSingleForm ? 'var(--kk-ink)' : 'var(--kk-primary-contrast)',
                border: '1px solid var(--kk-border)',
              }}
            >
              {showAddSingleForm ? <X size={14} /> : <Plus size={14} />}
              <span>{showAddSingleForm ? 'Close Form' : 'Add Item'}</span>
            </button>
          </div>

          {showAddSingleForm && (
            <form
              onSubmit={handleCreateProduct}
              className="p-4 sm:p-5 rounded-2xl grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
            >
              <div className="sm:col-span-6 flex flex-wrap items-center justify-between gap-2 pb-2" style={{ borderBottom: '1px solid var(--kk-border)' }}>
                <div>
                  <h2 className="text-sm font-bold" style={{ color: 'var(--kk-ink)' }}>
                    Add New Item
                  </h2>
                  <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                    Fill name, pack size, price, and snap or upload a product photo.
                  </p>
                </div>
              </div>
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
                <label htmlFor="add-item-stock-qty" className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                  Stock Qty <span className="text-[10px]">(≤5 Low, 0 Out)</span>
                </label>
                <input
                  id="add-item-stock-qty"
                  type="number"
                  min={0}
                  value={newStockQty}
                  onChange={(e) => setNewStockQty(e.target.value)}
                  placeholder="20"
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
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-sm"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                >
                  {categoryList.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {getCategoryLabel(cat.id, categoryList, dict.categories)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-6 p-3 rounded-xl space-y-2.5" style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="add-item-discount-toggle" className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer" style={{ color: 'var(--kk-ink)' }}>
                    <input
                      id="add-item-discount-toggle"
                      type="checkbox"
                      checked={newDiscountActive}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setNewDiscountActive(next);
                        if (next) {
                          const p = Math.max(1, Math.round(Number(newPrice) || 50));
                          const m = Math.round(Number(newMrp) || 0);
                          if (m <= p) {
                            setNewMrp(String(Math.max(p + 5, Math.round(p * 1.15))));
                          }
                        }
                      }}
                    />
                    <span>Offer Item Discount</span>
                  </label>
                  <span className="text-[11px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                    Allowed: 3%–60% off real MRP (min ₹2 off)
                  </span>
                </div>
                {newDiscountActive && (() => {
                  const p = Math.max(1, Math.round(Number(newPrice) || 50));
                  const m = Math.round(Number(newMrp) || 0);
                  const check = validateProductDiscount({ priceInr: p, mrpInr: m, discountActive: true });
                  return (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="w-32">
                          <label htmlFor="add-item-mrp" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                            Original MRP (₹)
                          </label>
                          <input
                            id="add-item-mrp"
                            type="number"
                            min={1}
                            value={newMrp}
                            onChange={(e) => setNewMrp(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg text-xs tabular-nums font-semibold"
                            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[10, 15, 20, 30].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => {
                                playClickTick();
                                const baseMrp = Math.max(p, Math.round(Number(newMrp) || p));
                                setNewMrp(String(baseMrp));
                                setNewPrice(String(computeDiscountedPriceFromPct(baseMrp, pct)));
                              }}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            >
                              {pct}% off
                            </button>
                          ))}
                        </div>
                      </div>
                      <p
                        className="text-[11px] font-semibold"
                        style={{ color: check.valid ? 'var(--kk-status-green)' : 'var(--kk-status-red)' }}
                      >
                        {check.valid
                          ? `Verified deal: Customers pay ₹${check.priceInr} instead of ₹${check.mrpInr} (${check.discountPct}% off · Save ₹${check.savingsInr})`
                          : check.error}
                      </p>
                    </div>
                  );
                })()}
              </div>
              <div className="sm:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs shrink-0" style={{ color: 'var(--kk-ink-muted)' }}>
                    <input type="checkbox" checked={isCombo} onChange={(e) => setIsCombo(e.target.checked)} />
                    Combo Pack
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs shrink-0" style={{ color: 'var(--kk-ink-muted)' }}>
                    <input type="checkbox" checked={isMilk} onChange={(e) => setIsMilk(e.target.checked)} />
                    Daily Milk Item
                  </label>
                  {(() => {
                    const previewStock = resolveStockFromQty(normalizeStockQty(newStockQty), true, false);
                    const badge = formatStockLabel(previewStock);
                    return (
                      <span
                        className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                        style={{
                          backgroundColor:
                            badge.tone === 'red'
                              ? 'var(--kk-status-red-soft)'
                              : badge.tone === 'amber'
                                ? 'var(--kk-status-amber-soft)'
                                : 'var(--kk-status-green-soft)',
                          color:
                            badge.tone === 'red'
                              ? 'var(--kk-status-red)'
                              : badge.tone === 'amber'
                                ? 'var(--kk-status-amber)'
                                : 'var(--kk-status-green)',
                        }}
                      >
                        Auto: {badge.label}
                      </span>
                    );
                  })()}
                </div>
                <button
                  type="submit"
                  disabled={
                    newDiscountActive &&
                    !validateProductDiscount({
                      priceInr: Math.max(1, Math.round(Number(newPrice) || 50)),
                      mrpInr: Math.round(Number(newMrp) || 0),
                      discountActive: true,
                    }).valid
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                >
                  <Plus size={14} /> Add Item
                </button>
              </div>
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                  Description (shown to customers when they open this item)
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="e.g. Farm-fresh morning harvest, crisp & naturally sweet..."
                  className="w-full px-3 py-2 rounded-xl text-xs"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                />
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

              {/* Product Photo: Camera capture OR Gallery upload with explicit size guidance */}
              <div
                className="sm:col-span-6 pt-3 mt-1 space-y-2.5"
                style={{ borderTop: '1px solid var(--kk-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      onClick={() => {
                        requestShopkeeperCameraPermission();
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--kk-primary)',
                        color: 'var(--kk-primary-contrast)',
                      }}
                    >
                      <Camera size={14} />
                      <span>{newPhotoBusy ? 'Saving...' : 'Take Photo'}</span>
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                        capture="environment"
                        onChange={(e) => void handleNewImageSelect(e)}
                        className="sr-only"
                      />
                    </label>

                    <label
                      onClick={() => {
                        requestShopkeeperCameraPermission();
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--kk-primary-soft)',
                        color: 'var(--kk-primary)',
                        border: '1px solid var(--kk-primary)',
                      }}
                    >
                      <ImagePlus size={14} />
                      <span>{newPhotoBusy ? 'Uploading...' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                        onChange={(e) => void handleNewImageSelect(e)}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {newPhotoUrl ? (
                    <div className="flex items-center gap-2">
                      <img
                        src={resolveAssetUrl(newPhotoUrl)}
                        alt="Uploaded product preview"
                        className="w-14 h-11 rounded-xl object-cover"
                        style={{ border: '1px solid var(--kk-border)' }}
                      />
                      <span className="text-[11px] font-semibold" style={{ color: 'var(--kk-status-green)' }}>
                        Ready to publish
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewPhotoUrl(null)}
                        className="p-1 rounded-lg cursor-pointer"
                        style={{ color: 'var(--kk-ink-subtle)' }}
                        aria-label="Remove uploaded preview"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                      Shows immediately to customers.
                    </span>
                  )}
                </div>
                <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                  Recommended photo size: <strong>square 1:1, 600×600 px</strong> (or 4:3, under 5 MB, JPG/PNG/WebP). Larger photos are auto-resized cleanly.
                </p>
              </div>
            </form>
          )}

          {/* Multi-Item Catalog Grid — shows more items at a glance, tap any item for options popup */}
          <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
            Tap any product to edit price, stock, description, category, or photo.
          </p>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
            {visibleCatalog.map((prod) => {
              const title = pickText(prod.name_i18n, lang);
              const stockInfo = formatStockLabel(prod);
              return (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => {
                    playClickTick();
                    setSelectedProductId(prod.id);
                  }}
                  className="group rounded-2xl overflow-hidden text-start flex flex-col cursor-pointer kk-morph-card"
                  style={{
                    backgroundColor: 'var(--kk-surface)',
                    border: `1px solid ${!prod.in_stock ? 'var(--kk-status-red)' : prod.low_stock ? 'var(--kk-status-amber)' : 'var(--kk-border)'}`,
                  }}
                >
                  <div
                    className="relative aspect-square sm:aspect-[4/3] w-full overflow-hidden flex items-center justify-center"
                    style={{ backgroundColor: 'var(--kk-studio-bg)' }}
                  >
                    {prod.thumb_url ? (
                      <img
                        src={resolveAssetUrl(prod.thumb_url)}
                        alt={title}
                        loading="lazy"
                        className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 ${!prod.in_stock ? 'opacity-50 grayscale' : ''}`}
                      />
                    ) : (
                      <ShoppingBag size={20} style={{ color: 'var(--kk-ink-subtle)' }} />
                    )}
                    {(!prod.in_stock || prod.low_stock || typeof prod.stock_qty === 'number') && (
                      <span
                        className="absolute bottom-1 start-1 px-1.5 py-0.5 rounded text-[9px] font-bold tabular-nums"
                        style={{
                          backgroundColor:
                            stockInfo.tone === 'red'
                              ? 'var(--kk-status-red)'
                              : stockInfo.tone === 'amber'
                                ? 'var(--kk-status-amber)'
                                : 'rgba(21, 30, 12, 0.78)',
                          color: '#FAF4E6',
                        }}
                      >
                        {!prod.in_stock
                          ? 'Out'
                          : prod.low_stock
                            ? typeof prod.stock_qty === 'number'
                              ? `${prod.stock_qty} left`
                              : 'Low'
                            : `${prod.stock_qty} qty`}
                      </span>
                    )}
                  </div>
                  <div className="p-2 flex flex-col gap-0.5 min-w-0">
                    <p className="text-[11px] sm:text-xs font-semibold line-clamp-2 leading-tight" style={{ color: 'var(--kk-ink)' }}>
                      {title}
                    </p>
                    <p dir="ltr" className="text-[11px] font-bold tabular-nums truncate" style={{ color: 'var(--kk-primary)' }}>
                      {formatINR(prod.price_inr)}
                      {(() => {
                        const d = getVerifiedProductDiscount(prod);
                        if (!d) return null;
                        return (
                          <>
                            {' '}
                            <span className="font-normal text-[10px] line-through" style={{ color: 'var(--kk-ink-subtle)' }}>
                              {formatINR(d.mrpInr)}
                            </span>{' '}
                            <span className="font-bold text-[10px]" style={{ color: 'var(--kk-status-green)' }}>
                              {d.discountPct}% off
                            </span>
                          </>
                        );
                      })()}{' '}
                      <span className="font-normal text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                        · {prod.unit_label}
                      </span>
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'import' && (
        <div
          className="p-4 sm:p-5 rounded-2xl space-y-4"
          style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
        >
          <div className="space-y-1">
            <h2 className="text-sm font-bold flex items-center gap-1.5" style={{ color: 'var(--kk-ink)' }}>
              <FileSpreadsheet size={15} style={{ color: 'var(--kk-primary)' }} />
              <span>Catalog File Import</span>
            </h2>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--kk-ink-muted)' }}>
              Upload a <strong>.json</strong> or <strong>.csv</strong> catalog file to preview and add items with prices, photos, and stock quantities.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer kk-morph-btn"
              style={{ backgroundColor: 'var(--kk-primary-soft)', color: 'var(--kk-primary)', border: '1px solid var(--kk-primary)' }}
            >
              <Upload size={14} />
              <span>Upload .JSON / .CSV File</span>
              <input
                type="file"
                accept=".json,.csv,.tsv,.txt,application/json,text/csv"
                onChange={(e) => void handleBulkFileUpload(e)}
                className="sr-only"
              />
            </label>

            {bulkRawText && (
              <button
                type="button"
                onClick={() => setBulkRawText('')}
                className="px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
                style={{ color: 'var(--kk-ink-muted)', backgroundColor: 'var(--kk-canvas)' }}
              >
                Clear Uploaded File
              </button>
            )}
          </div>

          {!bulkRawText && (
            <div
              className="kk-empty-rise p-4 rounded-xl text-xs leading-relaxed"
              style={{ backgroundColor: 'var(--kk-canvas)', color: 'var(--kk-ink-muted)' }}
            >
              Choose a <strong>.json</strong> or <strong>.csv</strong> file from your device to review items before importing.
            </div>
          )}

          {parsedBulk.errors.length > 0 && (
            <div
              className="p-3 rounded-xl text-xs space-y-1"
              style={{ backgroundColor: 'var(--kk-status-amber-soft)', color: 'var(--kk-status-amber)' }}
            >
              {parsedBulk.errors.slice(0, 5).map((err, i) => (
                <p key={i}>• {err}</p>
              ))}
              {parsedBulk.errors.length > 5 && (
                <p>...and {parsedBulk.errors.length - 5} more warning(s).</p>
              )}
            </div>
          )}

          {parsedBulk.items.length > 0 && (
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold" style={{ color: 'var(--kk-status-green)' }}>
                  Ready to import: {parsedBulk.items.length} valid item{parsedBulk.items.length === 1 ? '' : 's'} ({parsedBulk.format.toUpperCase()})
                </span>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkImportSubmit()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                >
                  <Check size={14} />
                  <span>{bulkBusy ? 'Importing...' : `Import ${parsedBulk.items.length} Item${parsedBulk.items.length === 1 ? '' : 's'}`}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                {parsedBulk.items.map((item, idx) => {
                  const st = formatStockLabel(item);
                  return (
                    <div
                      key={idx}
                      className="p-2.5 rounded-xl flex items-center gap-2.5 text-xs"
                      style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                    >
                      <div
                        className="w-11 h-11 rounded-lg overflow-hidden shrink-0 flex items-center justify-center"
                        style={{ backgroundColor: 'var(--kk-surface-muted)' }}
                      >
                        {item.thumb_url ? (
                          <img src={resolveAssetUrl(item.thumb_url)} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <ShoppingBag size={16} style={{ color: 'var(--kk-ink-subtle)' }} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold truncate" style={{ color: 'var(--kk-ink)' }}>
                          {item.name_i18n.en}
                        </p>
                        <p dir="ltr" className="text-[11px] tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                          {formatINR(item.price_inr)} · {item.unit_label} · {st.label}
                        </p>
                        {item.description && (
                          <p className="text-[10px] truncate" style={{ color: 'var(--kk-ink-muted)' }}>
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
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
        <div className="space-y-4">
          {/* Daily COD Cash Reconciliation Summary */}
          <div
            className="p-4 rounded-2xl space-y-3"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <div>
              <h2 className="text-sm font-bold" style={{ color: 'var(--kk-ink)' }}>
                Daily COD Reconciliation
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
                Verify cash handed over by the rider before confirming each entry.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'Total Collected', value: formatINR(codCollectedInr), sub: `${shopLedger.length} COD orders` },
                { label: 'Rider Fees', value: formatINR(codRiderFeeInr), sub: 'Deducted automatically' },
                { label: 'Payable to Shop', value: formatINR(codShopPayableInr), sub: 'Net shop share' },
                {
                  label: 'Handover Status',
                  value: `${confirmedLedger.length} / ${shopLedger.length}`,
                  sub: `${pendingLedger.length} pending`,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="p-3 rounded-xl"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                >
                  <p className="text-[11px] font-medium" style={{ color: 'var(--kk-ink-muted)' }}>
                    {item.label}
                  </p>
                  <p dir="ltr" className="text-base font-bold tabular-nums mt-0.5" style={{ color: 'var(--kk-ink)' }}>
                    {item.value}
                  </p>
                  <p className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                    {item.sub}
                  </p>
                </div>
              ))}
            </div>
          </div>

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
                      <span
                        className="font-semibold capitalize"
                        style={{
                          color:
                            entry.settlement_status === 'confirmed'
                              ? 'var(--kk-status-green)'
                              : entry.settlement_status === 'disputed'
                                ? 'var(--kk-status-red)'
                                : 'var(--kk-status-amber)',
                        }}
                      >
                        {entry.settlement_status}
                      </span>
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
        </div>
      )}

      {/* Order Detail Popup — shows customer payment screenshot FIRST before Accept/Reject */}
      {selectedOrder && (() => {
        const order = selectedOrder;
        const secLeft = getSlaRemainingSeconds(order.accept_deadline_at, nowMs);
        const isUpi = isUpiDoorMode(order.door_pay_mode);
        const customerTel = order.customer_phone ? `tel:${order.customer_phone.replace(/[^\d+]/g, '')}` : '';
        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Order ${order.order_code} details`}
            onClick={() => setSelectedOrderId(null)}
          >
            <div className="absolute inset-0 backdrop-blur-xs" style={{ backgroundColor: 'var(--kk-backdrop)' }} />
            <div
              className="relative z-10 w-full sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl kk-sheet-in"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                boxShadow: 'var(--kk-shadow)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="flex items-center justify-between gap-3 px-5 py-4"
                style={{ borderBottom: '1px solid var(--kk-border)' }}
              >
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2" style={{ color: 'var(--kk-ink)' }}>
                    <span dir="ltr">{order.order_code}</span>
                    {batchCodeMap.get(order.id) && (
                      <span
                        dir="ltr"
                        data-testid="multi-shop-batch-code"
                        className="inline-flex items-center px-1.5 py-0.5 rounded-md text-xs font-bold tabular-nums"
                        style={{
                          backgroundColor: 'var(--kk-primary)',
                          color: 'var(--kk-primary-contrast)',
                        }}
                      >
                        #{batchCodeMap.get(order.id)}
                      </span>
                    )}
                    {order.status === 'placed' && (
                      <span dir="ltr" className="text-xs font-mono tabular-nums" style={{ color: 'var(--kk-status-amber)' }}>
                        {formatCountdown(secLeft)}
                      </span>
                    )}
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                    {dict.statusLabels[order.status]} · {formatINR(order.total_inr)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close order popup"
                  onClick={() => setSelectedOrderId(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                  style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
                {/* 1. Payment Screenshot FIRST */}
                {order.payment_screenshot_url ? (
                  <div
                    className="rounded-2xl overflow-hidden p-3 space-y-2"
                    style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-primary)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold" style={{ color: 'var(--kk-ink)' }}>
                        Customer Payment Confirmation Image
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewProofUrl(order.payment_screenshot_url || null)}
                        className="text-[11px] font-semibold underline cursor-pointer"
                        style={{ color: 'var(--kk-primary)' }}
                      >
                        Full screen
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewProofUrl(order.payment_screenshot_url || null)}
                      className="block w-full rounded-xl overflow-hidden cursor-pointer"
                    >
                      <img
                        src={resolveAssetUrl(order.payment_screenshot_url)}
                        alt={`Payment confirmation for ${order.order_code}`}
                        decoding="async"
                        className="w-full max-h-64 object-contain bg-black/5 rounded-xl"
                      />
                    </button>
                    <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                      Verify the amount <strong dir="ltr">{formatINR(order.total_inr)}</strong> received in your UPI app before accepting.
                    </p>
                  </div>
                ) : isUpi ? (
                  <div
                    className="p-3.5 rounded-2xl"
                    style={{ backgroundColor: 'var(--kk-status-amber-soft)', color: 'var(--kk-status-amber)' }}
                  >
                    <p className="font-semibold">UPI Online Order — No payment screenshot uploaded yet</p>
                    <p className="text-[11px] mt-0.5">
                      {order.payment_status === 'paid'
                        ? 'Payment already marked paid.'
                        : 'Check your UPI app or call the customer before accepting.'}
                    </p>
                  </div>
                ) : (
                  <div
                    className="p-3.5 rounded-2xl flex items-center justify-between"
                    style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                  >
                    <span className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                      Cash on Delivery (COD)
                    </span>
                    <span dir="ltr" className="font-bold tabular-nums" style={{ color: 'var(--kk-primary)' }}>
                      Note {formatINR(order.booked_note_inr ?? order.total_inr)}
                    </span>
                  </div>
                )}

                {/* 2. Customer & Address + Call button */}
                <div
                  className="p-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-2"
                  style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}
                >
                  <div>
                    <p className="font-semibold" style={{ color: 'var(--kk-ink)' }}>
                      {order.customer_name}
                    </p>
                    <p dir="ltr" style={{ color: 'var(--kk-ink-muted)' }}>
                      Complex {order.complex_id} · {order.block_tower} · Flat {order.flat_no}
                    </p>
                  </div>
                  {customerTel && (
                    <a
                      href={customerTel}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0"
                      style={{
                        backgroundColor: 'var(--kk-primary-soft)',
                        color: 'var(--kk-primary)',
                        border: '1px solid var(--kk-primary)',
                      }}
                    >
                      <Phone size={13} /> Call Customer
                    </a>
                  )}
                </div>

                {/* 3. Order Items */}
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--kk-ink-subtle)' }}>
                    Items ({order.items.length})
                  </p>
                  <div className="divide-y rounded-2xl overflow-hidden px-3.5" style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)' }}>
                    {order.items.map((item) => (
                      <div key={item.id} className="py-2.5 flex items-center justify-between gap-2" style={{ borderColor: 'var(--kk-border)' }}>
                        <span
                          className={item.status === 'auto_dropped_oos' ? 'line-through opacity-55' : ''}
                          style={{ color: 'var(--kk-ink)' }}
                        >
                          {item.qty}× {item.title_snapshot} · <span dir="ltr" className="tabular-nums">{formatINR(item.unit_price_inr)}</span>
                        </span>
                        {item.status === 'active' && ['placed', 'accepted', 'packing'].includes(order.status) && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleAction(
                                () => markOrderItemOOS(order.id, item.id),
                                `${item.title_snapshot} marked out of stock.`
                              )
                            }
                            className="px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
                          >
                            Mark OOS
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sticky Footer Accept / Reject / Progress Actions */}
              <div
                className="px-5 py-3.5 flex flex-wrap gap-2"
                style={{ borderTop: '1px solid var(--kk-border)', backgroundColor: 'var(--kk-surface)' }}
              >
                {order.status === 'placed' && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void handleAction(
                          () => updateOrderStatus(order.id, 'accepted'),
                          `Order ${order.order_code} accepted.`
                        ).then(() => setSelectedOrderId(null))
                      }
                      className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                    >
                      <Check size={15} /> {dict.acceptOrder}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleAction(
                          () => updateOrderStatus(order.id, 'rejected'),
                          `Order ${order.order_code} rejected. Customer will see 24h refund info.`
                        ).then(() => setSelectedOrderId(null))
                      }
                      className="flex-1 min-w-[110px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
                    >
                      <X size={15} /> {dict.rejectOrder}
                    </button>
                  </>
                )}
                {order.status === 'accepted' && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleAction(() => updateOrderStatus(order.id, 'packing'), 'Started packing.').then(() =>
                        setSelectedOrderId(null)
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                    style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                  >
                    <Package size={15} /> {dict.markPacking}
                  </button>
                )}
                {order.status === 'packing' && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleAction(() => updateOrderStatus(order.id, 'ready_for_pickup'), 'Order ready for pickup.').then(
                        () => setSelectedOrderId(null)
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                    style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                  >
                    <Check size={15} /> {dict.markReady}
                  </button>
                )}
                {isUpi &&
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
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--kk-status-green-soft)',
                        color: 'var(--kk-status-green)',
                        border: '1px solid var(--kk-status-green)',
                      }}
                    >
                      <Check size={14} /> Mark UPI Payment Received
                    </button>
                  )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Product Options Popup Modal — opens when shopkeeper taps any tile in Catalog Grid */}
      {selectedProduct && (() => {
        const prod = selectedProduct;
        const isMilkItem = isMilkProduct(prod);
        const draft = priceDrafts[prod.id] ?? {
          price: String(prod.price_inr),
          mrp: String(prod.mrp_inr),
          discountActive: Boolean(prod.discount_active),
          monthly: String(getEffectiveMonthlySubPrice(prod)),
          unit: prod.unit_label,
          category: prod.category,
          description: prod.description || '',
          stockQty: typeof prod.stock_qty === 'number' ? String(prod.stock_qty) : '',
        };
        const candidatePrice = Math.max(1, Math.round(Number(draft.price) || prod.price_inr));
        const candidateMrp = draft.discountActive
          ? Math.round(Number(draft.mrp) || 0)
          : Math.max(candidatePrice, Math.round(Number(draft.mrp) || candidatePrice));
        const modalDiscountCheck = validateProductDiscount({
          priceInr: candidatePrice,
          mrpInr: candidateMrp,
          discountActive: draft.discountActive,
        });
        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Edit ${pickText(prod.name_i18n, lang)}`}
            onClick={() => setSelectedProductId(null)}
          >
            <div className="absolute inset-0 backdrop-blur-xs" style={{ backgroundColor: 'var(--kk-backdrop)' }} />
            <div
              className="relative z-10 w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl kk-sheet-in"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                boxShadow: 'var(--kk-shadow)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="flex items-center justify-between gap-3 px-5 py-4"
                style={{ borderBottom: '1px solid var(--kk-border)' }}
              >
                <div className="min-w-0">
                  <h2 className="text-base font-bold truncate" style={{ color: 'var(--kk-ink)' }}>
                    {pickText(prod.name_i18n, lang)}
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--kk-ink-muted)' }}>
                    {getCategoryLabel(prod.category, categoryList, dict.categories)} · {prod.unit_label}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close item popup"
                  onClick={() => setSelectedProductId(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
                  style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                {/* Product Image + Camera & Upload buttons */}
                <div className="space-y-3">
                  <div
                    className="relative w-full h-48 sm:h-56 rounded-2xl overflow-hidden shrink-0"
                    style={{ backgroundColor: 'var(--kk-studio-bg)' }}
                  >
                    {prod.thumb_url ? (
                      <img
                        src={resolveAssetUrl(prod.thumb_url)}
                        alt={pickText(prod.name_i18n, lang)}
                        className="w-full h-full object-cover object-center"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ShoppingBag size={32} style={{ color: 'var(--kk-ink-subtle)' }} />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <label
                      onClick={() => {
                        requestShopkeeperCameraPermission();
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                    >
                      <Camera size={14} />
                      <span>{uploadingProductId === prod.id ? 'Saving...' : 'Take Photo'}</span>
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                        capture="environment"
                        className="sr-only"
                        onChange={(e) => {
                          const input = e.currentTarget;
                          const file = input.files?.[0];
                          void handleRowPhotoUpload(prod, file).finally(() => {
                            input.value = '';
                          });
                        }}
                      />
                    </label>
                    <label
                      onClick={() => {
                        requestShopkeeperCameraPermission();
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{
                        backgroundColor: 'var(--kk-primary-soft)',
                        color: 'var(--kk-primary)',
                        border: '1px solid var(--kk-primary)',
                      }}
                    >
                      <ImagePlus size={14} />
                      <span>{uploadingProductId === prod.id ? 'Uploading...' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*,.jpg,.jpeg,.png,.webp,.heic"
                        className="sr-only"
                        onChange={(e) => {
                          const input = e.currentTarget;
                          const file = input.files?.[0];
                          void handleRowPhotoUpload(prod, file).finally(() => {
                            input.value = '';
                          });
                        }}
                      />
                    </label>
                  </div>
                </div>
                <p className="text-[11px] -mt-1.5" style={{ color: 'var(--kk-ink-muted)' }}>
                  Recommended photo size: <strong>square 1:1, 600×600 px</strong> (or 4:3, under 5 MB, JPG/PNG/WebP). Auto-resized cleanly.
                </p>

                {/* Price, MRP & Verified Discount Controls */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="modal-item-price" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                      Selling Price (₹)
                    </label>
                    <input
                      id="modal-item-price"
                      type="number"
                      min={1}
                      dir="ltr"
                      value={draft.price}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [prod.id]: { ...draft, price: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl text-sm font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                    />
                  </div>
                  <div>
                    <label htmlFor="modal-item-mrp" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                      Original MRP (₹)
                    </label>
                    <input
                      id="modal-item-mrp"
                      type="number"
                      min={1}
                      dir="ltr"
                      value={draft.mrp}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [prod.id]: { ...draft, mrp: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl text-sm tabular-nums"
                      style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                    />
                  </div>
                  <div
                    className="col-span-2 p-3 rounded-xl space-y-2"
                    style={{
                      backgroundColor: 'var(--kk-canvas)',
                      border: `1px solid ${draft.discountActive && !modalDiscountCheck.valid ? 'var(--kk-status-red)' : 'var(--kk-border)'}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="modal-discount-toggle" className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer" style={{ color: 'var(--kk-ink)' }}>
                        <input
                          id="modal-discount-toggle"
                          type="checkbox"
                          checked={draft.discountActive}
                          onChange={(e) => {
                            const nextActive = e.target.checked;
                            const nextMrp =
                              nextActive && candidateMrp <= candidatePrice
                                ? String(Math.max(candidatePrice + 5, Math.round(candidatePrice * 1.15)))
                                : draft.mrp;
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [prod.id]: { ...draft, discountActive: nextActive, mrp: nextMrp },
                            }));
                          }}
                        />
                        <span>Show Verified Discount to Customers</span>
                      </label>
                      <span className="text-[10px]" style={{ color: 'var(--kk-ink-subtle)' }}>
                        3%–60% limit
                      </span>
                    </div>
                    {draft.discountActive ? (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[10, 15, 20, 30].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => {
                                playClickTick();
                                const baseMrp = Math.max(candidatePrice, Math.round(Number(draft.mrp) || candidatePrice));
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [prod.id]: {
                                    ...draft,
                                    discountActive: true,
                                    mrp: String(baseMrp),
                                    price: String(computeDiscountedPriceFromPct(baseMrp, pct)),
                                  },
                                }));
                              }}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                              style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                            >
                              {pct}% off
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => {
                              playClickTick();
                              setPriceDrafts((prev) => ({
                                ...prev,
                                [prod.id]: { ...draft, discountActive: false, mrp: String(candidatePrice) },
                              }));
                            }}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ms-auto"
                            style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink-muted)' }}
                          >
                            Remove
                          </button>
                        </div>
                        <p
                          data-testid="modal-discount-status"
                          className="text-[11px] font-semibold"
                          style={{ color: modalDiscountCheck.valid ? 'var(--kk-status-green)' : 'var(--kk-status-red)' }}
                        >
                          {modalDiscountCheck.valid
                            ? `Verified: ${formatINR(modalDiscountCheck.priceInr)} (MRP ${formatINR(modalDiscountCheck.mrpInr)} · ${modalDiscountCheck.discountPct}% off · Save ${formatINR(modalDiscountCheck.savingsInr)})`
                            : modalDiscountCheck.error}
                        </p>
                      </>
                    ) : (
                      <p className="text-[11px]" style={{ color: 'var(--kk-ink-muted)' }}>
                        Off — customers only see {formatINR(candidatePrice)} with no fake strikeout.
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="modal-item-unit" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                      Unit / Pack
                    </label>
                    <input
                      id="modal-item-unit"
                      type="text"
                      value={draft.unit}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [prod.id]: { ...draft, unit: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl text-sm"
                      style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                    />
                  </div>
                  <div>
                    <label htmlFor="modal-item-stock-qty" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                      Stock Quantity (0 = Out, 1–5 = Low Auto)
                    </label>
                    <input
                      id="modal-item-stock-qty"
                      type="number"
                      min={0}
                      dir="ltr"
                      value={draft.stockQty}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [prod.id]: { ...draft, stockQty: e.target.value } }))
                      }
                      placeholder="Leave empty for manual toggle"
                      className="w-full px-3 py-2 rounded-xl text-sm font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                    />
                  </div>
                  <div>
                    <label htmlFor="modal-item-category" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                      Category
                    </label>
                    <select
                      id="modal-item-category"
                      value={draft.category}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [prod.id]: { ...draft, category: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl text-sm"
                      style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                    >
                      {categoryList.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {getCategoryLabel(cat.id, categoryList, dict.categories)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="modal-item-desc" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-ink-muted)' }}>
                    Description
                  </label>
                  <textarea
                    id="modal-item-desc"
                    rows={3}
                    maxLength={400}
                    value={draft.description}
                    onChange={(e) =>
                      setPriceDrafts((prev) => ({ ...prev, [prod.id]: { ...draft, description: e.target.value } }))
                    }
                    placeholder="Add freshness details, origin, or pack notes..."
                    className="w-full px-3 py-2 rounded-xl text-xs leading-relaxed"
                    style={{ backgroundColor: 'var(--kk-canvas)', border: '1px solid var(--kk-border)', color: 'var(--kk-ink)' }}
                  />
                </div>

                {isMilkItem && (
                  <div>
                    <label htmlFor="modal-item-monthly" className="block text-[11px] font-medium mb-1" style={{ color: 'var(--kk-primary)' }}>
                      Monthly Milk Subscription Price (₹/mo)
                    </label>
                    <input
                      id="modal-item-monthly"
                      type="number"
                      min={1}
                      dir="ltr"
                      value={draft.monthly}
                      onChange={(e) =>
                        setPriceDrafts((prev) => ({ ...prev, [prod.id]: { ...draft, monthly: e.target.value } }))
                      }
                      className="w-full px-3 py-2 rounded-xl text-sm font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--kk-primary-soft)', border: '1px solid var(--kk-primary)', color: 'var(--kk-primary)' }}
                    />
                  </div>
                )}

                {/* Stock Toggles */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleAction(() => patchShopProduct(prod.id, { low_stock: !prod.low_stock }))}
                    className="py-2.5 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: prod.low_stock ? 'var(--kk-status-amber-soft)' : 'var(--kk-surface-muted)',
                      color: prod.low_stock ? 'var(--kk-status-amber)' : 'var(--kk-ink-muted)',
                    }}
                  >
                    {prod.low_stock ? 'Low Stock: ON' : 'Mark Low Stock'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAction(() => patchShopProduct(prod.id, { in_stock: !prod.in_stock, low_stock: false }))}
                    className="py-2.5 px-3 rounded-xl text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: prod.in_stock ? 'var(--kk-status-green-soft)' : 'var(--kk-status-red-soft)',
                      color: prod.in_stock ? 'var(--kk-status-green)' : 'var(--kk-status-red)',
                    }}
                  >
                    {prod.in_stock ? 'In Stock' : 'Out of Stock'}
                  </button>
                </div>
              </div>

              <div
                className="px-5 py-3.5 flex items-center gap-2"
                style={{ borderTop: '1px solid var(--kk-border)', backgroundColor: 'var(--kk-surface)' }}
              >
                <button
                  type="button"
                  disabled={!modalDiscountCheck.valid}
                  onClick={() => {
                    if (!modalDiscountCheck.valid) return;
                    const nextPrice = modalDiscountCheck.priceInr;
                    const nextMrp = modalDiscountCheck.mrpInr;
                    const nextMonthly = Math.max(1, Math.round(Number(draft.monthly) || nextPrice * 30));
                    const parsedQty = normalizeStockQty(draft.stockQty);
                    const stockUpdate =
                      parsedQty !== undefined
                        ? resolveStockFromQty(parsedQty, prod.in_stock, Boolean(prod.low_stock))
                        : undefined;
                    void handleAction(
                      () =>
                        patchShopProduct(prod.id, {
                          price_inr: nextPrice,
                          mrp_inr: nextMrp,
                          discount_active: modalDiscountCheck.discountActive,
                          unit_label: draft.unit.trim() || prod.unit_label,
                          category: draft.category,
                          description: draft.description.trim(),
                          ...(stockUpdate ? stockUpdate : {}),
                          ...(isMilkItem ? { monthly_sub_price_inr: nextMonthly } : {}),
                        }),
                      `Saved ${pickText(prod.name_i18n, lang)}.`
                    ).then((ok) => {
                      if (ok) setSelectedProductId(null);
                    });
                  }}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
                >
                  Save Changes
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${prod.name_i18n.en}`}
                  onClick={() =>
                    void handleAction(() => deleteShopProduct(prod.id), `Deleted ${pickText(prod.name_i18n, lang)}.`).then(
                      () => setSelectedProductId(null)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--kk-status-red-soft)', color: 'var(--kk-status-red)' }}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {previewProofUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Customer payment screenshot preview"
          onClick={() => setPreviewProofUrl(null)}
        >
          <div className="absolute inset-0 bg-black/75" />
          <div
            className="relative z-10 max-w-sm w-full rounded-2xl overflow-hidden p-3 space-y-2"
            style={{ backgroundColor: 'var(--kk-surface)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold" style={{ color: 'var(--kk-ink)' }}>
                Customer Payment Screenshot
              </span>
              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setPreviewProofUrl(null)}
                className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
              >
                <X size={14} />
              </button>
            </div>
            <img
              src={resolveAssetUrl(previewProofUrl)}
              alt="Customer UPI payment screenshot full preview"
              className="w-full max-h-[70vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
