import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, signInWithPopup, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { validateProductDiscount } from './discount';
import type {
  ComplexId,
  Language,
  Order,
  OrderStatus,
  PlatformConfig,
  PortalRole,
  SavedUserProfile,
  Shop,
  ShopProduct,
} from '../types/schema';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'lharshini69@gmail.com';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const FIRESTORE_DATABASE_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-kollurukart-b3aad72f-2890-4916-8fbc-0a5d78794cf7';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Dedicated Workspace provider requesting Sheets + Drive file scopes only when connecting reports
export const workspaceGoogleProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  workspaceGoogleProvider.addScope(scope);
}
workspaceGoogleProvider.setCustomParameters({ prompt: 'select_account' });

// Strictly in-memory OAuth access token cache (never persisted to localStorage/sessionStorage)
let cachedWorkspaceAccessToken: string | null = null;
let cachedWorkspaceEmail: string | null = null;
let isWorkspaceSigningIn = false;

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function getWorkspaceConnectedEmail(): string | null {
  return cachedWorkspaceEmail;
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceAccessToken = null;
  cachedWorkspaceEmail = null;
}

export function isWorkspaceSignInInProgress(): boolean {
  return isWorkspaceSigningIn;
}

export async function connectWorkspaceAccessToken(): Promise<{
  user: User;
  accessToken: string;
}> {
  isWorkspaceSigningIn = true;
  try {
    const result = await signInWithPopup(auth, workspaceGoogleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain permission from Google. Please try again.');
    }
    cachedWorkspaceAccessToken = credential.accessToken;
    cachedWorkspaceEmail = result.user.email || null;
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isWorkspaceSigningIn = false;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function sanitizeFirestoreId(raw: string, fallback = 'doc'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  return cleaned || fallback;
}

export function sanitizeCleanThumbUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '/src/assets/images/prod_staples_grains_1797883196156.jpg';
  // Firestore blueprint enforces maxLength: 512 and forbids oversized base64 blobs
  if ((val.startsWith('/src/') || val.startsWith('/assets/') || val.startsWith('/uploads/') || /^https:\/\//i.test(val)) && val.length <= 512) {
    return val;
  }
  return '/src/assets/images/prod_staples_grains_1797883196156.jpg';
}

export function isVerifiedBootstrappedAdminEmail(email?: string | null, emailVerified?: boolean): boolean {
  return Boolean(emailVerified && email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL);
}

export async function ensureUserAccountAndProfile(params: {
  uid: string;
  displayName: string;
  email?: string | null;
  emailVerified?: boolean;
}): Promise<{ role: PortalRole; profile: SavedUserProfile | null }> {
  const userPath = `users/${params.uid}`;
  const isBootstrappedAdmin = isVerifiedBootstrappedAdminEmail(params.email, params.emailVerified);
  let resolvedRole: PortalRole = isBootstrappedAdmin ? 'admin' : 'customer';

  try {
    const userRef = doc(db, 'users', params.uid);
    const snap = await getDoc(userRef);
    const cleanName = (params.displayName || 'Verified Resident').trim().slice(0, 80) || 'Verified Resident';
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: params.uid,
        displayName: cleanName,
        role: resolvedRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = snap.data() as { role?: PortalRole; displayName?: string };
      if (data.role && ['customer', 'shop', 'delivery', 'admin'].includes(data.role)) {
        resolvedRole = isBootstrappedAdmin ? 'admin' : data.role;
      }
      if (data.displayName !== cleanName) {
        await updateDoc(userRef, {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  const profilePath = `users/${params.uid}/private/profile`;
  try {
    const profileRef = doc(db, 'users', params.uid, 'private', 'profile');
    const profSnap = await getDoc(profileRef);
    if (!profSnap.exists()) {
      return { role: resolvedRole, profile: null };
    }
    const raw = profSnap.data() as Partial<SavedUserProfile>;
    return {
      role: resolvedRole,
      profile: {
        phone_e164: String(raw.phone_e164 || ''),
        full_name: String(raw.full_name || params.displayName || 'Verified Resident').slice(0, 60),
        preferred_lang: (['en', 'te', 'hi', 'ur'].includes(String(raw.preferred_lang))
          ? raw.preferred_lang
          : 'en') as Language,
        complex_id: (raw.complex_id === 2 || raw.complex_id === 3 ? raw.complex_id : 1) as ComplexId,
        block_tower: String(raw.block_tower || 'Block 1').slice(0, 40),
        flat_no: String(raw.flat_no || '').slice(0, 20),
        is_inside_kolluru_2bhk: raw.is_inside_kolluru_2bhk !== false,
        updated_at: new Date().toISOString(),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }
}

export async function savePrivateProfileToFirestore(
  uid: string,
  payload: {
    phone_e164?: string;
    full_name?: string;
    preferred_lang?: Language;
    complex_id?: ComplexId;
    block_tower?: string;
    flat_no?: string;
    is_inside_kolluru_2bhk?: boolean;
  }
): Promise<void> {
  const path = `users/${uid}/private/profile`;
  try {
    const ref = doc(db, 'users', uid, 'private', 'profile');
    const existing = await getDoc(ref);
    const prev = existing.exists() ? (existing.data() as Record<string, unknown>) : {};
    const docBody = {
      uid,
      phone_e164: String(payload.phone_e164 ?? prev.phone_e164 ?? '').slice(0, 20),
      full_name: String(payload.full_name ?? prev.full_name ?? 'Verified Resident').trim().slice(0, 60) || 'Verified Resident',
      preferred_lang: (['en', 'te', 'hi', 'ur'].includes(String(payload.preferred_lang ?? prev.preferred_lang))
        ? (payload.preferred_lang ?? prev.preferred_lang)
        : 'en') as Language,
      complex_id:
        payload.complex_id === 2 || payload.complex_id === 3 || payload.complex_id === 1
          ? payload.complex_id
          : prev.complex_id === 2 || prev.complex_id === 3
            ? prev.complex_id
            : 1,
      block_tower: String(payload.block_tower ?? prev.block_tower ?? 'Block 1').trim().slice(0, 40) || 'Block 1',
      flat_no: String(payload.flat_no ?? prev.flat_no ?? '').trim().slice(0, 20),
      is_inside_kolluru_2bhk:
        typeof payload.is_inside_kolluru_2bhk === 'boolean'
          ? payload.is_inside_kolluru_2bhk
          : prev.is_inside_kolluru_2bhk !== false,
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(ref, {
        phone_e164: docBody.phone_e164,
        full_name: docBody.full_name,
        preferred_lang: docBody.preferred_lang,
        complex_id: docBody.complex_id,
        block_tower: docBody.block_tower,
        flat_no: docBody.flat_no,
        is_inside_kolluru_2bhk: docBody.is_inside_kolluru_2bhk,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, docBody);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncShopToFirestore(shop: Shop, ownerUid: string): Promise<void> {
  const id = sanitizeFirestoreId(shop.id, 'shop-1');
  const path = `shops/${id}`;
  try {
    const ref = doc(db, 'shops', id);
    const snap = await getDoc(ref);
    const payload = {
      id,
      name: (shop.name_i18n?.en || 'Kollur Shop').trim().slice(0, 100),
      complex_id: shop.complex_id === 2 || shop.complex_id === 3 ? shop.complex_id : 1,
      category: (shop.category || 'Daily Groceries').trim().slice(0, 60),
      is_open: Boolean(shop.is_open),
      is_approved: Boolean(shop.is_approved),
      ownerUid: sanitizeFirestoreId(ownerUid),
      ...(shop.upi_id ? { upi_id: shop.upi_id.trim().slice(0, 80) } : {}),
      ...(shop.open_time ? { open_time: shop.open_time.trim().slice(0, 10) } : {}),
      ...(shop.close_time ? { close_time: shop.close_time.trim().slice(0, 10) } : {}),
      ...(shop.holiday_note ? { holiday_note: shop.holiday_note.trim().slice(0, 120) } : {}),
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      const { id: _id, ownerUid: _owner, ...updates } = payload;
      await updateDoc(ref, updates);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncProductToFirestore(product: ShopProduct, ownerUid: string): Promise<void> {
  const id = sanitizeFirestoreId(product.id, 'prod-1');
  const shopId = sanitizeFirestoreId(product.shop_id, 'shop-1');
  const path = `products/${id}`;
  const rawPrice = Math.max(1, Math.min(100000, Math.round(Number(product.price_inr || 1))));
  const requestedDiscount = Boolean(product.discount_active);
  const rawMrp = requestedDiscount
    ? Math.max(1, Math.min(100000, Math.round(Number(product.mrp_inr ?? rawPrice))))
    : Math.max(rawPrice, Math.min(100000, Math.round(Number(product.mrp_inr ?? rawPrice))));
  const discountCheck = validateProductDiscount({
    priceInr: rawPrice,
    mrpInr: rawMrp,
    discountActive: requestedDiscount,
  });
  const price = discountCheck.priceInr;
  const mrp = discountCheck.valid ? discountCheck.mrpInr : rawPrice;
  const discountActive = discountCheck.valid ? discountCheck.discountActive : false;
  try {
    const ref = doc(db, 'products', id);
    const snap = await getDoc(ref);
    const payload = {
      id,
      shop_id: shopId,
      ownerUid: sanitizeFirestoreId(ownerUid),
      name_en: (product.name_i18n?.en || 'Item').trim().slice(0, 120),
      category: String(product.category || 'staples').trim().slice(0, 40),
      unit_label: (product.unit_label || '1 unit').trim().slice(0, 40),
      price_inr: price,
      mrp_inr: mrp,
      discount_active: discountActive,
      in_stock: Boolean(product.in_stock),
      low_stock: Boolean(product.low_stock),
      is_milk: Boolean(product.is_milk),
      thumb_url: sanitizeCleanThumbUrl(product.thumb_url),
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      const { id: _id, shop_id: _sid, ownerUid: _owner, ...updates } = payload;
      await updateDoc(ref, updates);
    } else {
      await setDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  const id = sanitizeFirestoreId(productId);
  const path = `products/${id}`;
  try {
    await deleteDoc(doc(db, 'products', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncOrderCreatedToFirestore(order: Order, ownerUid: string): Promise<void> {
  const orderId = sanitizeFirestoreId(order.id, `ord-${Date.now()}`);
  const shopId = sanitizeFirestoreId(order.shop_id, 'shop-1');
  const path = `orders/${orderId}`;
  try {
    const shopSnap = await getDoc(doc(db, 'shops', shopId));
    if (!shopSnap.exists()) {
      return;
    }
    const shopOwnerUid = sanitizeFirestoreId(String(shopSnap.data()?.ownerUid || ownerUid));
    const batch = writeBatch(db);
    const itemsSummary = order.items
      .map((i) => `${i.title_snapshot} x${i.qty}`)
      .join(', ')
      .slice(0, 500) || 'Grocery basket';
    const orderRef = doc(db, 'orders', orderId);
    batch.set(orderRef, {
      id: orderId,
      order_code: String(order.order_code || 'KK-1000').slice(0, 24),
      idempotency_key: String(order.idempotency_key || orderId).slice(0, 64),
      ownerUid: sanitizeFirestoreId(ownerUid),
      shop_id: shopId,
      shopOwnerUid,
      customer_name: String(order.customer_name || 'Resident').trim().slice(0, 60) || 'Resident',
      customer_phone: String(order.customer_phone || '').slice(0, 20),
      complex_id: order.complex_id === 2 || order.complex_id === 3 ? order.complex_id : 1,
      block_tower: String(order.block_tower || 'Block 1').slice(0, 40),
      flat_no: String(order.flat_no || '101').slice(0, 20),
      status: 'placed',
      subtotal_inr: Math.max(0, Math.round(order.subtotal_inr || 0)),
      delivery_fee_inr: Math.max(0, Math.round(order.delivery_fee_inr || 0)),
      total_inr: Math.max(0, Math.round(order.total_inr || 0)),
      door_pay_mode: order.door_pay_mode === 'upi' || order.door_pay_mode === 'rider_qr' ? order.door_pay_mode : 'cash',
      payment_status: 'pending',
      ...(order.delivery_pin ? { delivery_pin: String(order.delivery_pin).slice(0, 8) } : {}),
      itemCount: Math.max(1, Math.min(200, order.items.reduce((sum, i) => sum + Math.max(1, i.qty), 0))),
      itemsSummary,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const item of order.items.slice(0, 50)) {
      const itemId = sanitizeFirestoreId(item.id, `oi-${Date.now()}`);
      const itemRef = doc(db, 'orders', orderId, 'items', itemId);
      batch.set(itemRef, {
        id: itemId,
        order_id: orderId,
        product_id: sanitizeFirestoreId(item.product_id, 'prod-1'),
        title_snapshot: String(item.title_snapshot || 'Item').slice(0, 120),
        unit_label: String(item.unit_label || '1 unit').slice(0, 40),
        unit_price_inr: Math.max(0, Math.round(item.unit_price_inr || 0)),
        qty: Math.max(1, Math.min(50, Math.round(item.qty || 1))),
        status: item.status === 'auto_dropped_oos' ? 'auto_dropped_oos' : 'active',
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncOrderStatusToFirestore(
  orderId: string,
  status: OrderStatus,
  paymentStatus?: 'pending' | 'paid'
): Promise<void> {
  const id = sanitizeFirestoreId(orderId);
  const path = `orders/${id}`;
  try {
    const ref = doc(db, 'orders', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      status,
      ...(paymentStatus ? { payment_status: paymentStatus } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncPlatformConfigToFirestore(config: PlatformConfig): Promise<void> {
  const path = 'platform_config/main';
  try {
    await setDoc(doc(db, 'platform_config', 'main'), {
      free_delivery_threshold_inr: Math.max(0, Math.round(config.free_delivery_threshold_inr ?? 299)),
      fee_slab_small_inr: Math.max(0, Math.round(config.fee_slab_small_inr ?? 25)),
      fee_slab_medium_inr: Math.max(0, Math.round(config.fee_slab_medium_inr ?? 35)),
      fee_slab_large_inr: Math.max(0, Math.round(config.fee_slab_large_inr ?? 50)),
      max_cod_order_inr: Math.max(0, Math.round(config.max_cod_order_inr ?? 2000)),
      maintenance_mode: Boolean(config.maintenance_mode),
      maintenance_message: String(config.maintenance_message || '').slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
