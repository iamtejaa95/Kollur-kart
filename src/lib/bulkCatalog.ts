import { isRestrictedItemQuery, slugifyCategoryId } from './economics';
import { validateProductDiscount } from './discount';
import { normalizeStockQty, resolveStockFromQty } from './stock';
import type { CategoryItem, LocalizedText, ShopProduct } from '../types/schema';

export interface BulkCatalogDraft {
  name_i18n: LocalizedText;
  unit_label: string;
  price_inr: number;
  mrp_inr: number;
  discount_active?: boolean;
  category: string;
  description?: string;
  thumb_url?: string;
  is_milk: boolean;
  is_combo: boolean;
  in_stock: boolean;
  low_stock?: boolean;
  stock_qty?: number;
  monthly_sub_price_inr?: number;
}

export interface BulkCatalogParseResult {
  items: BulkCatalogDraft[];
  errors: string[];
  format: 'json' | 'csv' | 'empty';
}

export const AI_CATALOG_PROMPT_TEMPLATE = `Read all attached product photos / item list and output ONLY a valid downloadable JSON array (save as products.json) using this exact format for Kollur Kart:
[
  {
    "name": "Fresh Red Tomatoes",
    "name_te": "తాజా టమాటాలు",
    "name_hi": "ताज़ा टमाटर",
    "unit": "1 kg",
    "price_inr": 44,
    "mrp_inr": 52,
    "category": "vegetables",
    "stock_qty": 25,
    "description": "Farm-fresh red country tomatoes picked this morning.",
    "image_url": "https://...",
    "is_milk": false
  }
]
Allowed categories: vegetables, dairy, staples, spices, breakfast, combos.
"stock_qty" automatically marks 1-5 items as Low Stock and 0 as Out of Stock.
If you have image URLs put them in "image_url"; otherwise leave "image_url": "".`;

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json|csv|tsv|txt)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function parseDelimitedRecords(text: string): Record<string, string>[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const delimiter = headerLine.includes('\t') ? '\t' : ',';
  const headers = splitDelimitedLine(headerLine, delimiter).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  );

  const records: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const values = splitDelimitedLine(lines[i], delimiter);
    if (values.every((v) => !v)) continue;
    const row: Record<string, string> = {};
    headers.forEach((key, idx) => {
      if (key) row[key] = values[idx] ?? '';
    });
    records.push(row);
  }
  return records;
}

function pickField(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null && String(obj[key]).trim() !== '') {
      return obj[key];
    }
  }
  return undefined;
}

function toBoolean(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    if (['true', '1', 'yes', 'y'].includes(s)) return true;
    if (['false', '0', 'no', 'n'].includes(s)) return false;
  }
  return fallback;
}

function sanitizeImageCandidate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const val = raw.trim();
  if (!val) return undefined;
  if (
    val.startsWith('/src/') ||
    val.startsWith('/assets/') ||
    val.startsWith('/uploads/') ||
    /^https:\/\//i.test(val) ||
    /^data:image\/(webp|jpeg|jpg|png);base64,/i.test(val)
  ) {
    return val;
  }
  return undefined;
}

function normalizeRecord(
  raw: Record<string, unknown>,
  rowIndex: number,
  validCategoryIds: Set<string>,
  errors: string[]
): BulkCatalogDraft | null {
  const nestedI18n =
    raw.name_i18n && typeof raw.name_i18n === 'object'
      ? (raw.name_i18n as Record<string, unknown>)
      : null;

  const enName = String(
    (nestedI18n?.en ?? pickField(raw, ['name', 'name_en', 'title', 'item', 'product', 'product_name'])) || ''
  ).trim();

  if (!enName) {
    errors.push(`Row ${rowIndex + 1}: Missing item name.`);
    return null;
  }
  if (isRestrictedItemQuery(enName)) {
    errors.push(`Row ${rowIndex + 1} ("${enName}"): Restricted non-grocery item skipped.`);
    return null;
  }

  const rawPrice = Number(pickField(raw, ['price_inr', 'price', 'selling_price', 'rate']) ?? NaN);
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
    errors.push(`Row ${rowIndex + 1} ("${enName}"): Invalid price.`);
    return null;
  }
  const price_inr = Math.max(1, Math.round(rawPrice));
  const rawMrp = Number(pickField(raw, ['mrp_inr', 'mrp', 'original_price']) ?? price_inr);
  const mrp_inr = Number.isFinite(rawMrp) && rawMrp > 0 ? Math.max(price_inr, Math.round(rawMrp)) : price_inr;
  const requestedDiscount = toBoolean(pickField(raw, ['discount_active', 'has_discount', 'on_sale']), false);
  const discountCheck = validateProductDiscount({
    priceInr: price_inr,
    mrpInr: mrp_inr,
    discountActive: requestedDiscount,
  });
  if (requestedDiscount && !discountCheck.valid) {
    errors.push(`Row ${rowIndex + 1} ("${enName}"): ${discountCheck.error || 'Invalid discount skipped.'}`);
  }
  const discount_active = requestedDiscount && discountCheck.valid;

  const unit_label = String(pickField(raw, ['unit_label', 'unit', 'pack', 'size', 'weight']) ?? '1 unit')
    .trim()
    .slice(0, 40) || '1 unit';

  const rawCatSlug = slugifyCategoryId(String(pickField(raw, ['category', 'cat', 'section']) ?? 'staples'));
  const category = validCategoryIds.size === 0 || validCategoryIds.has(rawCatSlug)
    ? (rawCatSlug || 'staples')
    : 'staples';

  const descriptionRaw = pickField(raw, ['description', 'desc', 'details', 'about']);
  const description =
    typeof descriptionRaw === 'string' && descriptionRaw.trim()
      ? descriptionRaw.trim().slice(0, 400)
      : undefined;

  const thumb_url = sanitizeImageCandidate(
    pickField(raw, ['thumb_url', 'image_url', 'image', 'photo', 'img'])
  );

  const teName = String((nestedI18n?.te ?? pickField(raw, ['name_te', 'telugu'])) || enName).trim();
  const hiName = String((nestedI18n?.hi ?? pickField(raw, ['name_hi', 'hindi'])) || enName).trim();
  const urName = String((nestedI18n?.ur ?? pickField(raw, ['name_ur', 'urdu'])) || enName).trim();

  const rawMonthly = Number(pickField(raw, ['monthly_sub_price_inr', 'monthly_price']) ?? NaN);
  const monthly_sub_price_inr =
    Number.isFinite(rawMonthly) && rawMonthly > 0 ? Math.round(rawMonthly) : undefined;

  const rawStockQty = normalizeStockQty(
    pickField(raw, ['stock_qty', 'quantity', 'qty', 'stock_count', 'inventory'])
  );
  const resolvedStock = resolveStockFromQty(
    rawStockQty,
    toBoolean(pickField(raw, ['in_stock', 'available', 'stock']), true),
    toBoolean(pickField(raw, ['low_stock']), false)
  );

  return {
    name_i18n: { en: enName, te: teName, hi: hiName, ur: urName },
    unit_label,
    price_inr,
    mrp_inr: discount_active ? discountCheck.mrpInr : mrp_inr,
    discount_active,
    category,
    description,
    thumb_url,
    is_milk: toBoolean(pickField(raw, ['is_milk', 'milk']), false),
    is_combo: toBoolean(pickField(raw, ['is_combo', 'combo']), category === 'combos'),
    in_stock: resolvedStock.in_stock,
    low_stock: resolvedStock.low_stock,
    ...(resolvedStock.stock_qty !== undefined ? { stock_qty: resolvedStock.stock_qty } : {}),
    monthly_sub_price_inr,
  };
}

/**
 * Parses either a JSON array/object or CSV/TSV catalog file into validated ShopProduct drafts.
 */
export function parseBulkCatalogInput(
  rawText: string,
  categories?: CategoryItem[]
): BulkCatalogParseResult {
  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    return { items: [], errors: [], format: 'empty' };
  }

  const validCategoryIds = new Set((categories || []).map((c) => slugifyCategoryId(c.id)).filter(Boolean));
  const errors: string[] = [];

  if (cleaned.startsWith('[') || cleaned.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleaned) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).items)
          ? ((parsed as Record<string, unknown>).items as unknown[])
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).products)
            ? ((parsed as Record<string, unknown>).products as unknown[])
            : [parsed];

      const items: BulkCatalogDraft[] = [];
      arr.forEach((entry, idx) => {
        if (!entry || typeof entry !== 'object') {
          errors.push(`Row ${idx + 1}: Expected an object.`);
          return;
        }
        const normalized = normalizeRecord(entry as Record<string, unknown>, idx, validCategoryIds, errors);
        if (normalized) items.push(normalized);
      });
      return { items, errors, format: 'json' };
    } catch (err) {
      return {
        items: [],
        errors: [`Invalid JSON format: ${err instanceof Error ? err.message : 'Check commas and quotes.'}`],
        format: 'json',
      };
    }
  }

  const records = parseDelimitedRecords(cleaned);
  if (records.length === 0) {
    return {
      items: [],
      errors: ['Upload a valid JSON array ([...]) or a CSV file with a header row (name,unit,price_inr,...).'],
      format: 'csv',
    };
  }

  const items: BulkCatalogDraft[] = [];
  records.forEach((rec, idx) => {
    const normalized = normalizeRecord(rec, idx, validCategoryIds, errors);
    if (normalized) items.push(normalized);
  });

  return { items, errors, format: 'csv' };
}

export function buildDraftProductPayload(shopId: string, draft: BulkCatalogDraft): Partial<ShopProduct> {
  return {
    shop_id: shopId,
    name_i18n: draft.name_i18n,
    unit_label: draft.unit_label,
    price_inr: draft.price_inr,
    mrp_inr: draft.mrp_inr,
    discount_active: Boolean(draft.discount_active),
    category: draft.category,
    description: draft.description,
    thumb_url: draft.thumb_url,
    is_milk: draft.is_milk,
    is_combo: draft.is_combo,
    in_stock: draft.in_stock,
    low_stock: draft.low_stock,
    ...(draft.stock_qty !== undefined ? { stock_qty: draft.stock_qty } : {}),
    monthly_sub_price_inr: draft.monthly_sub_price_inr,
  };
}
