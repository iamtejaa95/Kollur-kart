import type { ComplexId, Language, PortalRole } from '../types/schema';

export const STORAGE_KEYS = {
  lang: 'kk_lang_v1',
  complex: 'kk_complex_v1',
  block: 'kk_block_v1',
  flat: 'kk_flat_v1',
  inside2bhk: 'kk_inside_2bhk_v1',
  addressSaved: 'kk_address_saved_v1',
  cart: 'kk_cart_v1',
  myOrderIds: 'kk_my_orders_v1',
  session: 'kk_session_v1',
  onboarding: 'kk_has_seen_onboarding_v1',
  seenTips: 'kk_seen_tips_v1',
  themePref: 'kk_theme_pref_v1',
  themeHeaderDone: 'kk_theme_header_done_v1',
  firstAddPopupDone: 'kk_first_add_popup_done_v1',
  likedProducts: 'kk_liked_products_v1',
  hideHomeReorder: 'kk_hide_home_reorder_v1',
} as const;

export interface PersistedSession {
  phone_e164: string;
  role: PortalRole;
  shop_id: string | null;
  rider_id: string | null;
  label: string;
  token?: string;
  refresh_token?: string;
  refresh_expires_at?: number;
}

export interface NativeAddressSnapshot {
  complex?: ComplexId;
  block?: string;
  flat?: string;
  inside?: boolean;
  saved?: boolean;
  lang?: Language;
}

interface CapacitorPreferencesPlugin {
  get: (opts: { key: string }) => Promise<{ value: string | null }>;
  set: (opts: { key: string; value: string }) => Promise<void>;
  remove: (opts: { key: string }) => Promise<void>;
}

function getCapacitorPreferences(): CapacitorPreferencesPlugin | null {
  try {
    const cap = (window as unknown as {
      Capacitor?: { Plugins?: { Preferences?: CapacitorPreferencesPlugin } };
    }).Capacitor;
    const prefs = cap?.Plugins?.Preferences;
    if (prefs && typeof prefs.get === 'function' && typeof prefs.set === 'function') {
      return prefs;
    }
  } catch {
    // Web browser without Capacitor
  }
  return null;
}

export function parseSavedSession(raw: string | null): PersistedSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PersistedSession;
    if (parsed?.refresh_expires_at && Date.now() > parsed.refresh_expires_at) {
      return null;
    }
    if (
      parsed &&
      typeof parsed.phone_e164 === 'string' &&
      parsed.phone_e164.length >= 10 &&
      ['customer', 'shop', 'delivery', 'admin'].includes(parsed.role)
    ) {
      return parsed;
    }
  } catch {
    // Ignore malformed JSON
  }
  return null;
}

export function readSavedSessionSync(): PersistedSession | null {
  try {
    return parseSavedSession(localStorage.getItem(STORAGE_KEYS.session));
  } catch {
    return null;
  }
}

export async function writePersistentValue(key: string, value: string | null): Promise<void> {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore quota / private browsing errors
  }

  const prefs = getCapacitorPreferences();
  if (prefs) {
    try {
      if (value === null) {
        await prefs.remove({ key });
      } else {
        await prefs.set({ key, value });
      }
    } catch {
      // Safe fallback
    }
  }
}

export async function readPersistentValue(key: string): Promise<string | null> {
  try {
    const fromLs = localStorage.getItem(key);
    if (fromLs !== null) return fromLs;
  } catch {
    // Try native Preferences next
  }

  const prefs = getCapacitorPreferences();
  if (prefs) {
    try {
      const res = await prefs.get({ key });
      if (res?.value) {
        try {
          localStorage.setItem(key, res.value);
        } catch {
          // Ignore
        }
        return res.value;
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

export async function hydrateSessionFromNativeStore(): Promise<PersistedSession | null> {
  const raw = await readPersistentValue(STORAGE_KEYS.session);
  return parseSavedSession(raw);
}
