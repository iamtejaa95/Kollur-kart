/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Check, HelpCircle, UserCheck, Wrench } from 'lucide-react';
import { createSeedState } from './data/seed';
import {
  cancelOrder,
  checkServerHealth,
  confirmOrderUpiPayment,
  createMilkSubscription,
  abortPendingAppStateRequest,
  fetchAppState,
  fetchCurrentSession,
  logoutSession,
  placeOrderAtomic,
  probeRealInternet,
  rateOrder,
  refreshSessionToken,
  saveMyProfile,
  setAuthRefreshHandler,
  setAuthToken,
  toggleProductLike,
  updateMilkSubscription,
  uploadOrderPaymentProof,
} from './lib/api';
import { classifyConnectivityState } from './lib/connectivity';
import { APP_VERSION, KOLLURU_BLOCKS, compareSemver } from './lib/economics';
import { DICTIONARY, isRtlLanguage } from './lib/i18n';
import { playClickTick, playSuccessChime } from './lib/audio';
import { useScrollLock } from './lib/useScrollLock';
import { fetchSupabaseDirectSnapshot } from './lib/supabase';
import {
  diffOrderPushAlerts,
  registerNotificationServiceWorker,
  showSystemPushNotification,
} from './lib/notifications';
import { AddressSheet } from './components/AddressSheet';
import { AdminPortal } from './components/AdminPortal';
import { AuthSheet } from './components/AuthSheet';
import { CartDockAndSheet } from './components/CartDockAndSheet';
import { CheckoutPage, type PlaceOrderPayload } from './components/CheckoutPage';
import { CoachmarkOverlay, ContextualSpotlight } from './components/CoachmarkOverlay';
import { ColdStartLoader } from './components/ColdStartLoader';
import { ComplexMapPage } from './components/ComplexMapPage';
import { CustomerFeed } from './components/CustomerFeed';
import { FeedSkeleton } from './components/FeedSkeleton';
import { KolluruLogo } from './components/KolluruLogo';
import { LanguageMorph } from './components/LanguageMorph';
import { MobileBottomNav, type MobileNavTab } from './components/MobileBottomNav';
import { OrderProgressBar } from './components/OrderProgressBar';
import { OrderTracker } from './components/OrderTracker';
import { selectPrimaryConfirmedOrder } from './lib/orderProgress';
import { ProductDetailSheet } from './components/ProductDetailSheet';
import { PullToRefresh } from './components/PullToRefresh';
import { BottomSpringBounce } from './components/BottomSpringBounce';
import { NoInternetGate } from './components/NoInternetGate';
import { ReceiptSheet } from './components/ReceiptSheet';
import { RiderPortal } from './components/RiderPortal';
import { SearchPage } from './components/SearchPage';
import { ShopkeeperPortal } from './components/ShopkeeperPortal';
import { ThemeMorphToggle } from './components/ThemeMorphToggle';
import { UpdateBanner } from './components/UpdateBanner';
import type {
  AppStatePayload,
  CartEntry,
  ComplexId,
  DoorPayMode,
  Language,
  Order,
  PortalRole,
  SavedUserProfile,
  ShopProduct,
  UpiAppId,
} from './types/schema';

import {
  STORAGE_KEYS,
  hydrateSessionFromNativeStore,
  readSavedSessionSync,
  writePersistentValue,
  type PersistedSession,
} from './lib/sessionStorage';

type ContextTipKey = 'map' | 'product' | 'cart' | 'orders';
type SessionUser = PersistedSession;

function readSeenTips(): Record<ContextTipKey, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.seenTips);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<ContextTipKey, boolean>>;
      return {
        map: Boolean(parsed.map),
        product: Boolean(parsed.product),
        cart: Boolean(parsed.cart),
        orders: Boolean(parsed.orders),
      };
    }
  } catch {
    // Ignore storage error
  }
  return { map: false, product: false, cart: false, orders: false };
}

function readSavedSession(): SessionUser | null {
  return readSavedSessionSync();
}

export default function App() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';
  const forceSkeleton =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('skeleton') === '1';

  const [showLoader, setShowLoader] = useState(() => {
    if (autostart || forceSkeleton) return false;
    try {
      if (localStorage.getItem('kk_seen_boot_v1') === '1' || readSavedSession() !== null) {
        return false;
      }
    } catch {}
    return true;
  });
  const [initialLoadDone, setInitialLoadDone] = useState(false);
  const [skeletonHold, setSkeletonHold] = useState(!autostart);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [serverWaking, setServerWaking] = useState<boolean>(false);
  const [retryingNet, setRetryingNet] = useState(false);
  const consecutiveNetErrRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  const refreshSeqRef = useRef(0);
  const [coldOpenPromptHandled, setColdOpenPromptHandled] = useState(false);
  const [nativeHydrated, setNativeHydrated] = useState<boolean>(() => readSavedSession() !== null);

  const [session, setSession] = useState<SessionUser | null>(() => readSavedSession());
  const [portal, setPortal] = useState<PortalRole>(() => readSavedSession()?.role ?? 'customer');

  const [showCoachmark, setShowCoachmark] = useState(false);
  const [seenTips, setSeenTips] = useState<Record<ContextTipKey, boolean>>(() => readSeenTips());
  const [activeContextTip, setActiveContextTip] = useState<ContextTipKey | null>(null);

  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.lang) as Language | null;
      if (saved && ['en', 'te', 'hi', 'ur'].includes(saved)) return saved;
    } catch {
      // Ignore storage error
    }
    return 'en';
  });

  const [selectedComplex, setSelectedComplex] = useState<ComplexId>(() => {
    try {
      const raw = Number(localStorage.getItem(STORAGE_KEYS.complex));
      if (raw === 1 || raw === 2 || raw === 3) return raw;
    } catch {
      // Ignore
    }
    return 1;
  });
  const [blockTower, setBlockTower] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.block) || 'Block 1';
      return KOLLURU_BLOCKS.includes(saved) ? saved : 'Block 1';
    } catch {
      return 'Block 1';
    }
  });
  const [flatNo, setFlatNo] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.flat) || '';
    } catch {
      return '';
    }
  });
  const [isInsideKolluru2Bhk, setIsInsideKolluru2Bhk] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.inside2bhk);
      if (raw === 'false') return false;
    } catch {
      // Ignore
    }
    return true;
  });
  const [hasSavedAddress, setHasSavedAddress] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.addressSaved) === 'true';
    } catch {
      return false;
    }
  });

  const [cart, setCart] = useState<CartEntry[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.cart);
      if (raw) {
        const parsed = JSON.parse(raw) as CartEntry[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore
    }
    return [];
  });

  const [myOrderIds, setMyOrderIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.myOrderIds);
      if (raw) {
        const parsed = JSON.parse(raw) as string[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore
    }
    return [];
  });

  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [state, setState] = useState<AppStatePayload>(() => createSeedState());
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [inspectedProduct, setInspectedProduct] = useState<ShopProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null);
  const [dismissedUpdateVer, setDismissedUpdateVer] = useState<string>(() => {
    try {
      return localStorage.getItem('kk_dismissed_update_ver') || '';
    } catch {
      return '';
    }
  });
  const [freeDeliveryToast, setFreeDeliveryToast] = useState(false);
  const prevSubtotalRef = useRef(0);
  const prevOrdersRef = useRef<Order[] | null>(null);
  const recentlyPlacedOrdersRef = useRef<Record<string, Order>>({});
  const [authOpen, setAuthOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const [pendingOrderAfterAuth, setPendingOrderAfterAuth] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileNavTab>('catalog');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [shopConflictProduct, setShopConflictProduct] = useState<ShopProduct | null>(null);
  const [dismissedProgressKey, setDismissedProgressKey] = useState<string | null>(null);
  const [focusMapOrderId, setFocusMapOrderId] = useState<string | null>(null);
  const [previewRiderId, setPreviewRiderId] = useState<string | null>(null);

  const [showHeaderThemeToggle] = useState<boolean>(() => {
    try {
      const done = localStorage.getItem(STORAGE_KEYS.themeHeaderDone) === '1';
      if (!done) {
        localStorage.setItem(STORAGE_KEYS.themeHeaderDone, '1');
        return true;
      }
    } catch {
      // Ignore storage error
    }
    return false;
  });

  const [themePref, setThemePref] = useState<'light' | 'dark' | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.themePref);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage error
    }
    return null;
  });

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [navSplitPastCategories, setNavSplitPastCategories] = useState(false);

  const [likedIds, setLikedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.likedProducts);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });

  useScrollLock(Boolean(shopConflictProduct));

  // First start strictly uses light mode unless user explicitly toggles; later visits honor saved choice or device default
  const effectiveTheme: 'light' | 'dark' =
    themePref ?? (showHeaderThemeToggle ? 'light' : systemPrefersDark ? 'dark' : 'light');

  const dict = DICTIONARY[lang];
  const rtl = isRtlLanguage(lang);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (ev: MediaQueryListEvent) => setSystemPrefersDark(ev.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme;
    const isDark = effectiveTheme === 'dark';
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#1C2711' : '#222F16');
    }
    try {
      const win = window as unknown as {
        KollurNative?: { setStatusBarTheme?: (dark: boolean) => void };
        Capacitor?: {
          isNativePlatform?: () => boolean;
          getPlatform?: () => string;
          Plugins?: {
            StatusBar?: {
              setStyle?: (opts: { style: 'DARK' | 'LIGHT' }) => Promise<void>;
            };
          };
        };
      };
      win.KollurNative?.setStatusBarTheme?.(isDark);
      if (win.Capacitor?.isNativePlatform?.() && win.Capacitor?.getPlatform?.() === 'android') {
        void win.Capacitor?.Plugins?.StatusBar?.setStyle?.({ style: isDark ? 'DARK' : 'LIGHT' }).catch(() => {});
      }
    } catch {
      // Ignore on web browsers
    }
  }, [effectiveTheme]);

  const handleToggleTheme = (event?: ReactMouseEvent<HTMLButtonElement>) => {
    playClickTick();
    const next: 'light' | 'dark' = effectiveTheme === 'dark' ? 'light' : 'dark';
    const applyTheme = () => {
      setThemePref(next);
      try {
        localStorage.setItem(STORAGE_KEYS.themePref, next);
        localStorage.setItem(STORAGE_KEYS.themeHeaderDone, '1');
      } catch {
        // Ignore storage error
      }
    };

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    if (!event || prefersReduced || typeof doc.startViewTransition !== 'function') {
      applyTheme();
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = doc.startViewTransition(() => {
      applyTheme();
    });
    void transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${Math.ceil(maxRadius)}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 420,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (portal !== 'customer' || mobileTab !== 'catalog' || checkoutOpen) {
      setNavSplitPastCategories(false);
      return;
    }
    let rafId = 0;
    const checkSentinel = () => {
      rafId = 0;
      const sentinel = document.querySelector('[data-home-categories-end="true"]');
      if (!sentinel) {
        setNavSplitPastCategories(window.scrollY > 560);
        return;
      }
      const rect = sentinel.getBoundingClientRect();
      // Split once the user scrolls past the Categories band; merge back smoothly above it
      setNavSplitPastCategories(rect.bottom < 120);
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(checkSentinel);
    };
    checkSentinel();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [portal, mobileTab, checkoutOpen]);

  useEffect(() => {
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(STORAGE_KEYS.lang, lang);
    } catch {
      // Ignore
    }
  }, [lang, rtl]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.complex, String(selectedComplex));
      localStorage.setItem(STORAGE_KEYS.block, blockTower);
      localStorage.setItem(STORAGE_KEYS.flat, flatNo);
      localStorage.setItem(STORAGE_KEYS.inside2bhk, String(isInsideKolluru2Bhk));
      localStorage.setItem(STORAGE_KEYS.addressSaved, String(hasSavedAddress));
      localStorage.setItem(STORAGE_KEYS.cart, JSON.stringify(cart));
      localStorage.setItem(STORAGE_KEYS.myOrderIds, JSON.stringify(myOrderIds));
      localStorage.setItem(STORAGE_KEYS.seenTips, JSON.stringify(seenTips));
      if (session) {
        // Persist session + 90-day refresh metadata (excluding ephemeral access token) in both localStorage and Capacitor Preferences
        const { token: _memOnly, ...persisted } = session;
        void writePersistentValue(STORAGE_KEYS.session, JSON.stringify(persisted));
      } else if (nativeHydrated) {
        void writePersistentValue(STORAGE_KEYS.session, null);
      }
    } catch {
      // Ignore
    }
  }, [
    selectedComplex,
    blockTower,
    flatNo,
    isInsideKolluru2Bhk,
    hasSavedAddress,
    cart,
    myOrderIds,
    seenTips,
    session,
    nativeHydrated,
  ]);

  const applySavedProfile = useCallback((profile?: SavedUserProfile | null) => {
    if (!profile) return;
    if (profile.preferred_lang && ['en', 'te', 'hi', 'ur'].includes(profile.preferred_lang)) {
      setLang(profile.preferred_lang);
    }
    if (profile.flat_no && profile.flat_no.trim().length > 0) {
      setSelectedComplex(profile.complex_id);
      if (KOLLURU_BLOCKS.includes(profile.block_tower)) {
        setBlockTower(profile.block_tower);
      }
      setFlatNo(profile.flat_no);
      setIsInsideKolluru2Bhk(profile.is_inside_kolluru_2bhk);
      setHasSavedAddress(true);
    }
  }, []);

  // Register automatic 90-day refresh token rotation handler for silent session renewal
  const refreshTokenRef = useRef<string | null>(session?.refresh_token ?? null);
  useEffect(() => {
    refreshTokenRef.current = session?.refresh_token ?? null;
  }, [session?.refresh_token]);

  useEffect(() => {
    const doSilentRefresh = async (): Promise<string | null> => {
      const rt = refreshTokenRef.current;
      if (!rt) return null;
      const res = await refreshSessionToken(rt);
      if (res.status !== 'authenticated') return null;
      setAuthToken(res.token);
      refreshTokenRef.current = res.refresh_token || null;
      setSession((prev) =>
        prev
          ? {
              ...prev,
              phone_e164: res.phone_e164,
              role: res.role,
              shop_id: res.shop_id,
              rider_id: res.rider_id,
              label: res.label,
              token: res.token,
              refresh_token: res.refresh_token,
              refresh_expires_at: res.refresh_expires_at,
            }
          : null
      );
      setPortal(res.role);
      applySavedProfile(res.profile);
      return res.token;
    };
    setAuthRefreshHandler(doSilentRefresh);
    return () => setAuthRefreshHandler(null);
  }, [applySavedProfile]);

  // Configure transparent Capacitor StatusBar overlay + Android safe-area variables so UI never clips behind status bar
  useEffect(() => {
    try {
      const win = window as unknown as {
        KollurNative?: {
          getSafeAreaTopPx?: () => number;
          getSafeAreaBottomPx?: () => number;
          setStatusBarTheme?: (dark: boolean) => void;
        };
        Capacitor?: {
          isNativePlatform?: () => boolean;
          getPlatform?: () => string;
          Plugins?: {
            StatusBar?: {
              setOverlaysWebView?: (opts: { overlay: boolean }) => Promise<void>;
              setStyle?: (opts: { style: 'DARK' | 'LIGHT' }) => Promise<void>;
            };
          };
        };
      };
      const isAndroidNative = Boolean(
        win.KollurNative || (win.Capacitor?.isNativePlatform?.() && win.Capacitor?.getPlatform?.() === 'android')
      );
      if (isAndroidNative) {
        const sb = win.Capacitor?.Plugins?.StatusBar;
        if (sb?.setOverlaysWebView) {
          void sb.setOverlaysWebView({ overlay: true }).catch(() => {});
        }
        const isDark = document.documentElement.dataset.theme === 'dark';
        if (sb?.setStyle) {
          void sb.setStyle({ style: isDark ? 'DARK' : 'LIGHT' }).catch(() => {});
        }
        win.KollurNative?.setStatusBarTheme?.(isDark);

        const topPx = Number(win.KollurNative?.getSafeAreaTopPx?.() ?? 0);
        const bottomPx = Number(win.KollurNative?.getSafeAreaBottomPx?.() ?? 0);
        const currentNativeTop = getComputedStyle(document.documentElement).getPropertyValue('--kk-native-top').trim();
        if (topPx > 0) {
          document.documentElement.style.setProperty('--kk-native-top', `${topPx}px`);
        } else if (!currentNativeTop || currentNativeTop === '0px') {
          document.documentElement.style.setProperty('--kk-native-top', '28px');
        }
        if (bottomPx > 0) {
          document.documentElement.style.setProperty('--kk-native-bottom', `${bottomPx}px`);
        }
      }
    } catch {
      // Ignore on web browsers
    }
  }, []);

  // Hydrate durable native session & silently rotate 90-day refresh token on cold start
  useEffect(() => {
    let active = true;
    const initRestore = async () => {
      let saved = readSavedSession();
      if (!saved) {
        saved = await hydrateSessionFromNativeStore();
        if (active && saved) {
          setSession(saved);
          setPortal(saved.role);
        }
      }
      if (active) setNativeHydrated(true);
      if (!saved) return;

      try {
        if (saved.refresh_token) {
          const res = await refreshSessionToken(saved.refresh_token);
          if (!active || res.status !== 'authenticated') return;
          setAuthToken(res.token);
          setSession({
            phone_e164: res.phone_e164,
            role: res.role,
            shop_id: res.shop_id,
            rider_id: res.rider_id,
            label: res.label,
            token: res.token,
            refresh_token: res.refresh_token,
            refresh_expires_at: res.refresh_expires_at,
          });
          setPortal(res.role);
          applySavedProfile(res.profile);
        } else if (saved.token) {
          const res = await fetchCurrentSession();
          if (!active) return;
          setSession((prev) =>
            prev
              ? {
                  ...prev,
                  phone_e164: res.phone_e164,
                  role: res.role,
                  shop_id: res.shop_id,
                  rider_id: res.rider_id,
                  label: res.label,
                }
              : null
          );
          setPortal(res.role);
          applySavedProfile(res.profile);
        }
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        // Only clear session on explicit Admin revocation; preserve customer/staff local session across restarts/offline
        if (saved.role === 'admin' && (msg.includes('revoked') || msg.includes('401') || msg.includes('403'))) {
          setAuthToken(null);
          setSession(null);
          setPortal('customer');
        }
      }
    };

    void initRestore();
    return () => {
      active = false;
    };
  }, [applySavedProfile]);

  useEffect(() => {
    void registerNotificationServiceWorker();
  }, []);

  const refreshState = useCallback(async (opts?: { force?: boolean }) => {
    const force = Boolean(opts?.force);
    if (force) {
      abortPendingAppStateRequest();
      refreshInFlightRef.current = false;
      consecutiveNetErrRef.current = 0;
    } else if (refreshInFlightRef.current) {
      return;
    }
    const seq = ++refreshSeqRef.current;
    refreshInFlightRef.current = true;
    try {
      const latest = await fetchAppState(
        force ? { forceFresh: true, timeoutMs: 12000 } : undefined
      );
      if (seq !== refreshSeqRef.current) return;
      if (
        latest &&
        Array.isArray(latest.shops) &&
        Array.isArray(latest.products) &&
        Array.isArray(latest.orders)
      ) {
        consecutiveNetErrRef.current = 0;
        setIsOnline(true);
        setServerWaking(false);
        if (prevOrdersRef.current !== null && session) {
          const alerts = diffOrderPushAlerts(prevOrdersRef.current, latest.orders, portal, {
            myOrderIds,
            customerPhone: session.phone_e164,
            shopId: session.shop_id ?? latest.shops[0]?.id ?? null,
            riderId: session.rider_id ?? latest.riders[0]?.id ?? null,
          });
          for (const alert of alerts) {
            void showSystemPushNotification(alert);
          }
        }
        const mergedOrders = [...latest.orders];
        const serverIds = new Set(mergedOrders.map((o) => o.id));
        for (const [id, recent] of Object.entries(recentlyPlacedOrdersRef.current)) {
          if (serverIds.has(id)) {
            delete recentlyPlacedOrdersRef.current[id];
          } else {
            mergedOrders.unshift(recent);
            serverIds.add(id);
          }
        }
        const mergedState: AppStatePayload =
          mergedOrders.length === latest.orders.length
            ? latest
            : { ...latest, orders: mergedOrders };
        prevOrdersRef.current = mergedState.orders;
        setState(mergedState);
      }
    } catch {
      if (seq !== refreshSeqRef.current) return;
      consecutiveNetErrRef.current += 1;
      const navOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
      if (!navOnline) {
        setIsOnline(false);
        setServerWaking(false);
      } else {
        const hasRealInternet = await probeRealInternet();
        if (seq !== refreshSeqRef.current) return;
        const nextStatus = classifyConnectivityState({
          navigatorOnline: navOnline,
          serverReachable: false,
          internetProbeReachable: hasRealInternet,
          consecutiveServerErrors: consecutiveNetErrRef.current,
        });
        if (nextStatus === 'offline') {
          setIsOnline(false);
          setServerWaking(false);
        } else {
          setIsOnline(true);
          setServerWaking(true);
        }
      }
    } finally {
      if (seq === refreshSeqRef.current) {
        refreshInFlightRef.current = false;
        setInitialLoadDone(true);
      }
    }
  }, [session, portal, myOrderIds]);

  const handleRetryConnection = useCallback(async (force = false) => {
    const startedAt = Date.now();
    if (force) setRetryingNet(true);
    try {
      await refreshState({ force });
    } finally {
      if (force) {
        const elapsed = Date.now() - startedAt;
        if (elapsed < 300) {
          await new Promise((resolve) => window.setTimeout(resolve, 300 - elapsed));
        }
        setRetryingNet(false);
      }
    }
  }, [refreshState]);

  useEffect(() => {
    const handleOnline = () => {
      consecutiveNetErrRef.current = 0;
      void handleRetryConnection(true);
    };
    const handleOffline = () => {
      abortPendingAppStateRequest();
      refreshSeqRef.current += 1;
      refreshInFlightRef.current = false;
      setIsOnline(false);
      setServerWaking(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [handleRetryConnection]);

  useEffect(() => {
    if (isOnline && !serverWaking) return;
    const id = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        void handleRetryConnection(false);
      }
    }, 6000);
    return () => window.clearInterval(id);
  }, [isOnline, serverWaking, handleRetryConnection]);

  useEffect(() => {
    if (showLoader || !initialLoadDone || !skeletonHold || forceSkeleton) return;
    const id = window.setTimeout(() => setSkeletonHold(false), 420);
    return () => window.clearTimeout(id);
  }, [showLoader, initialLoadDone, skeletonHold, forceSkeleton]);

  const handlePullRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      await refreshState();
    } finally {
      setIsManualRefreshing(false);
    }
  }, [refreshState]);

  const lastFullSyncAtRef = useRef<number>(0);

  const refreshDirectFromSupabase = useCallback(async (): Promise<boolean> => {
    try {
      const isStaff = portal === 'admin' || portal === 'shop' || portal === 'delivery';
      const snap = await fetchSupabaseDirectSnapshot({
        customerPhone: session?.phone_e164 ?? null,
        includeAllOrders: isStaff,
      });
      const hasAny =
        Boolean(snap.products?.length) ||
        Boolean(snap.categories?.length) ||
        Boolean(snap.orders?.length);
      if (!hasAny) return false;

      setState((prev) => {
        let nextProducts = prev.products;
        if (snap.products && snap.products.length > 0) {
          const byId = new Map(prev.products.map((p) => [p.id, p]));
          for (const sp of snap.products) {
            const existing = byId.get(sp.id);
            if (existing) {
              byId.set(sp.id, { ...existing, ...sp });
            }
          }
          nextProducts = Array.from(byId.values());
        }
        const nextConfig =
          snap.categories && snap.categories.length > 0
            ? { ...prev.config, categories: snap.categories }
            : prev.config;
        let nextOrders = prev.orders;
        if (snap.orders && snap.orders.length > 0) {
          const prevById = new Map(prev.orders.map((o) => [o.id, o]));
          const merged = [...prev.orders];
          const idxById = new Map(merged.map((o, i) => [o.id, i]));
          for (const so of snap.orders) {
            const existing = prevById.get(so.id);
            const idx = idxById.get(so.id);
            if (existing && idx !== undefined) {
              merged[idx] = { ...existing, ...so };
            }
          }
          const seen = new Set(merged.map((o) => o.id));
          for (const [id, recent] of Object.entries(recentlyPlacedOrdersRef.current)) {
            if (!seen.has(id)) {
              merged.unshift(recent);
              seen.add(id);
            }
          }
          nextOrders = merged;
        }
        return {
          ...prev,
          products: nextProducts,
          config: nextConfig,
          orders: nextOrders,
        };
      });
      return true;
    } catch {
      return false;
    }
  }, [portal, session?.phone_e164]);

  useEffect(() => {
    lastFullSyncAtRef.current = Date.now();
    void refreshState();
    const id = window.setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const elapsedMs = Date.now() - lastFullSyncAtRef.current;
      // Poll Supabase between full live backend syncs to reduce cold hits (no localhost backend).
      if (elapsedMs < 28_000) {
        void refreshDirectFromSupabase().then((ok) => {
          if (!ok && elapsedMs >= 10_000) {
            lastFullSyncAtRef.current = Date.now();
            void refreshState();
          }
        });
        return;
      }
      if (elapsedMs >= 10_000) {
        lastFullSyncAtRef.current = Date.now();
        void refreshState();
      }
    }, 6000);
    return () => window.clearInterval(id);
  }, [refreshState, refreshDirectFromSupabase]);

  const triggerHomeTourIfUnseen = useCallback(() => {
    try {
      if (localStorage.getItem(STORAGE_KEYS.onboarding) !== 'true') {
        setShowCoachmark(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  const triggerContextTip = useCallback(
    (key: ContextTipKey) => {
      setSeenTips((prev) => {
        if (prev[key]) return prev;
        setActiveContextTip(key);
        return prev;
      });
    },
    []
  );

  const dismissContextTip = (key: ContextTipKey) => {
    setActiveContextTip(null);
    setSeenTips((prev) => ({ ...prev, [key]: true }));
  };

  // Cold open:
  // - Wait for durable native/local session hydration before prompting sign-in.
  // - If not signed in -> open half-screen Sign In bottom sheet first.
  // - If already signed in as customer and NO saved address yet -> ask once to save address.
  // - If address is already saved -> never re-prompt automatically!
  useEffect(() => {
    if (showLoader || !nativeHydrated || coldOpenPromptHandled) return;
    setColdOpenPromptHandled(true);
    if (autostart) return;
    if (!session) {
      setAuthOpen(true);
    } else if (session.role === 'customer' && !hasSavedAddress) {
      setAddressOpen(true);
    } else if (session.role === 'customer') {
      triggerHomeTourIfUnseen();
    }
  }, [showLoader, nativeHydrated, coldOpenPromptHandled, autostart, session, hasSavedAddress, triggerHomeTourIfUnseen]);

  const handleFinishCoachmark = () => {
    setShowCoachmark(false);
    try {
      localStorage.setItem(STORAGE_KEYS.onboarding, 'true');
    } catch {
      // Ignore
    }
  };

  const handleAddToCart = (product: ShopProduct) => {
    setCheckoutError(null);
    if (cart.length > 0) {
      const existingProd = state.products.find((p) => p.id === cart[0].product_id);
      if (existingProd && existingProd.shop_id !== product.shop_id) {
        setShopConflictProduct(product);
        return;
      }
    }
    const isEmptyBeforeAdd = cart.length === 0;
    setCart((prev) => {
      const existing = prev.find((c) => c.product_id === product.id);
      if (existing) {
        return prev.map((c) => (c.product_id === product.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { product_id: product.id, qty: 1 }];
    });

    if (isEmptyBeforeAdd) {
      try {
        if (localStorage.getItem(STORAGE_KEYS.firstAddPopupDone) !== '1') {
          localStorage.setItem(STORAGE_KEYS.firstAddPopupDone, '1');
          setInspectedProduct(product);
        }
      } catch {
        // Ignore storage error
      }
    }
  };

  const handleDecrement = (product: ShopProduct) => {
    setCart((prev) =>
      prev
        .map((c) => (c.product_id === product.id ? { ...c, qty: c.qty - 1 } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const handleRemoveCartItem = (product: ShopProduct) => {
    setCart((prev) => prev.filter((c) => c.product_id !== product.id));
  };

  const favoritesStorageKey = `kk_favorites_${session?.phone_e164 || 'guest'}`;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(favoritesStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setFavoriteIds(parsed.filter((x): x is string => typeof x === 'string'));
          return;
        }
      }
    } catch {
      // Ignore storage error
    }
    setFavoriteIds([]);
  }, [favoritesStorageKey]);

  const handleToggleFavorite = (product: ShopProduct) => {
    setFavoriteIds((prev) => {
      const next = prev.includes(product.id)
        ? prev.filter((id) => id !== product.id)
        : [product.id, ...prev];
      try {
        localStorage.setItem(favoritesStorageKey, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const handleToggleLike = (product: ShopProduct) => {
    const currentlyLiked = likedIds.includes(product.id);
    const willLike = !currentlyLiked;
    const nextLikedIds = willLike
      ? [product.id, ...likedIds]
      : likedIds.filter((id) => id !== product.id);
    setLikedIds(nextLikedIds);
    try {
      localStorage.setItem(STORAGE_KEYS.likedProducts, JSON.stringify(nextLikedIds));
    } catch {
      // Ignore storage error
    }
    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        p.id === product.id
          ? { ...p, likes_count: Math.max(0, (p.likes_count ?? 0) + (willLike ? 1 : -1)) }
          : p
      ),
    }));
    void toggleProductLike(product.id, willLike)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          products: prev.products.map((p) =>
            p.id === res.product_id ? { ...p, likes_count: res.likes_count } : p
          ),
        }));
      })
      .catch(() => {});
  };

  const handlePlaceOrder = async (payload: PlaceOrderPayload) => {
    if (cart.length === 0) return;
    if (!session) {
      setPendingOrderAfterAuth(true);
      setCheckoutOpen(false);
      setAuthOpen(true);
      return;
    }
    const firstProd = state.products.find((p) => p.id === cart[0].product_id);
    if (!firstProd) return;

    setIsSubmitting(true);
    setCheckoutError(null);
    try {
      const idempotencyKey = `kk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await placeOrderAtomic({
        idempotency_key: idempotencyKey,
        customer_id: session.phone_e164,
        customer_name: session.label || 'Resident',
        customer_phone: session.phone_e164,
        complex_id: selectedComplex,
        block_tower: blockTower,
        flat_no: flatNo,
        is_inside_kolluru_2bhk: isInsideKolluru2Bhk,
        shop_id: firstProd.shop_id,
        items: cart,
        door_pay_mode: payload.doorPayMode,
        upi_app: payload.upiApp,
        ...(payload.paymentScreenshotUrl ? { payment_screenshot_url: payload.paymentScreenshotUrl } : {}),
        booked_note_inr: payload.bookedNoteInr,
        coupon_code: payload.couponCode,
        delivery_slot: payload.deliverySlot,
        delivery_instructions: payload.deliveryInstructions,
        delivery_note: payload.deliveryNote,
      });
      recentlyPlacedOrdersRef.current[res.order.id] = res.order;
      setMyOrderIds((prev) => (prev.includes(res.order.id) ? prev : [res.order.id, ...prev]));
      setState((prev) => {
        const nextOrders = [res.order, ...prev.orders.filter((o) => o.id !== res.order.id)];
        prevOrdersRef.current = nextOrders;
        return { ...prev, orders: nextOrders };
      });
      setCart([]);
      setCartOpen(false);
      setCheckoutOpen(false);
      playSuccessChime();
      setMobileTab('orders');
      setReceiptOrderId(res.order.id);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      void refreshState();
      if (!seenTips.orders) {
        window.setTimeout(() => triggerContextTip('orders'), 260);
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRateOrder = async (orderId: string, stars: number, note: string) => {
    await rateOrder(orderId, stars, note);
    await refreshState();
  };

  const handleConfirmUpiOrder = async (orderId: string, upiApp?: UpiAppId) => {
    await confirmOrderUpiPayment(orderId, { upi_app: upiApp });
    playSuccessChime();
    await refreshState();
  };

  const handleUploadPaymentProof = async (orderId: string, screenshotUrl: string, upiApp?: UpiAppId) => {
    const res = await uploadOrderPaymentProof(orderId, screenshotUrl, upiApp);
    if (res?.order) {
      recentlyPlacedOrdersRef.current[res.order.id] = res.order;
      setState((prev) => {
        const nextOrders = prev.orders.some((o) => o.id === res.order.id)
          ? prev.orders.map((o) => (o.id === res.order.id ? res.order : o))
          : [res.order, ...prev.orders];
        prevOrdersRef.current = nextOrders;
        return { ...prev, orders: nextOrders };
      });
    }
    playSuccessChime();
    await refreshState();
  };

  const handleCancelOrder = async (orderId: string) => {
    await cancelOrder(orderId, 'Cancelled by customer.');
    await refreshState();
  };

  const handleSubscribeMilk = async (
    product: ShopProduct,
    qty: number,
    months: number,
    slot: 'morning_6_8' | 'evening_5_7',
    paymentMode: DoorPayMode,
    upiApp?: UpiAppId
  ) => {
    if (!session) {
      setInspectedProduct(null);
      setAuthOpen(true);
      throw new Error('Please sign in first to start a monthly milk subscription.');
    }
    await createMilkSubscription({
      customer_phone: session.phone_e164,
      customer_name: session.label || 'Resident',
      product_id: product.id,
      qty,
      months,
      slot,
      payment_mode: paymentMode,
      upi_app: upiApp,
      complex_id: selectedComplex,
      block_tower: blockTower,
      flat_no: flatNo,
    });
    await refreshState();
  };

  const handleReorderOtherShop = (order: Order) => {
    playClickTick();
    const alternateShop = state.shops.find((s) => s.is_open && s.is_approved && s.id !== order.shop_id);
    if (!alternateShop) return;
    const altProduct = state.products.find((p) => p.shop_id === alternateShop.id && p.in_stock);
    if (altProduct) {
      setCart([{ product_id: altProduct.id, qty: 1 }]);
      setSelectedShopId(alternateShop.id);
      setCartOpen(true);
      if (!seenTips.cart) triggerContextTip('cart');
    }
  };

  const cartLinesCount = cart.reduce((sum, entry) => sum + entry.qty, 0);
  const cartSubtotal = cart.reduce((sum, entry) => {
    const prod = state.products.find((p) => p.id === entry.product_id);
    return sum + (prod ? prod.price_inr * entry.qty : 0);
  }, 0);
  const freeThreshold = state.config.free_delivery_threshold_inr || 299;

  // Small home-screen pop ONLY when crossing the free-delivery threshold
  useEffect(() => {
    const prev = prevSubtotalRef.current;
    prevSubtotalRef.current = cartSubtotal;
    if (
      portal === 'customer' &&
      !checkoutOpen &&
      prev > 0 &&
      prev < freeThreshold &&
      cartSubtotal >= freeThreshold
    ) {
      setFreeDeliveryToast(true);
      playSuccessChime();
      const id = window.setTimeout(() => setFreeDeliveryToast(false), 3200);
      return () => window.clearTimeout(id);
    }
  }, [cartSubtotal, freeThreshold, portal, checkoutOpen]);

  const latestAppVer = state.config.latest_app_version || APP_VERSION;
  const shouldShowUpdateBanner =
    compareSemver(latestAppVer, APP_VERSION) > 0 && dismissedUpdateVer !== latestAppVer;

  const receiptOrder = receiptOrderId
    ? state.orders.find((o) => o.id === receiptOrderId) || null
    : null;

  // Privacy: Customer storefront only displays THIS customer's own placed orders (never neighbors' or staff data)
  const sessionPhoneLast10 = session?.phone_e164
    ? session.phone_e164.replace(/\D/g, '').slice(-10)
    : '';
  const customerVisibleOrders = state.orders.filter((order) => {
    if (myOrderIds.includes(order.id)) return true;
    if (!sessionPhoneLast10) return false;
    return (order.customer_phone || '').replace(/\D/g, '').slice(-10) === sessionPhoneLast10;
  });
  const customerVisibleMilkSubs = (state.milk_subscriptions || []).filter((sub) => {
    if (!sessionPhoneLast10) return false;
    return (sub.customer_phone || '').replace(/\D/g, '').slice(-10) === sessionPhoneLast10;
  });
  const hasOrderedBefore = customerVisibleOrders.length > 0;
  const lastCustomerOrder = customerVisibleOrders[0] ?? null;
  const confirmedActiveOrder = selectPrimaryConfirmedOrder(customerVisibleOrders);
  const progressKey = confirmedActiveOrder
    ? `${confirmedActiveOrder.id}:${confirmedActiveOrder.status}`
    : null;
  const showOrderProgressBar = Boolean(
    portal === 'customer' &&
      !checkoutOpen &&
      mobileTab !== 'orders' &&
      confirmedActiveOrder &&
      progressKey &&
      dismissedProgressKey !== progressKey
  );

  const handleReorderLastOrder = () => {
    if (!lastCustomerOrder) return;
    const validEntries: CartEntry[] = [];
    for (const item of lastCustomerOrder.items) {
      const prod = state.products.find((p) => p.id === item.product_id && p.in_stock);
      if (prod && item.qty > 0) {
        validEntries.push({ product_id: prod.id, qty: item.qty });
      }
    }
    if (validEntries.length === 0) return;
    setCart(validEntries);
    setCartOpen(true);
  };

  const activeShopForPortal =
    state.shops.find((s) => s.id === session?.shop_id) || state.shops[0];
  const sessionLast10 = (session?.phone_e164 || '').replace(/\D/g, '').slice(-10);
  const activeRiderForPortal = useMemo(() => {
    if (session?.role === 'admin' && previewRiderId) {
      const chosen = state.riders.find((r) => r.id === previewRiderId);
      if (chosen) return chosen;
    }
    const byId = session?.rider_id ? state.riders.find((r) => r.id === session.rider_id) : undefined;
    if (byId) return byId;
    const byPhone = sessionLast10
      ? state.riders.find((r) => r.phone_e164.replace(/\D/g, '').slice(-10) === sessionLast10)
      : undefined;
    if (byPhone) return byPhone;
    const withActiveOrder = state.riders.find((r) =>
      state.orders.some(
        (o) =>
          o.rider_id === r.id &&
          !['rejected', 'auto_rejected', 'cancelled'].includes(o.status)
      )
    );
    if (withActiveOrder) return withActiveOrder;
    if (state.riders[0]) return state.riders[0];
    return {
      id: session?.rider_id || 'rider-1',
      name: session?.label || 'Delivery Partner',
      phone_e164: session?.phone_e164 || '+919000000000',
      assigned_complex_ids: [1, 2, 3] as (1 | 2 | 3)[],
      cash_limit_inr: 5000,
      is_active: true,
    };
  }, [session?.rider_id, session?.role, session?.label, session?.phone_e164, sessionLast10, previewRiderId, state.riders, state.orders]);

  const handleAuthenticated = (user: SessionUser & { profile?: SavedUserProfile | null }) => {
    const { profile, ...sessionData } = user;
    if (sessionData.token) {
      setAuthToken(sessionData.token);
    }
    setSession(sessionData);
    setPortal(sessionData.role);
    setAuthOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });

    const serverHasAddress = Boolean(profile?.flat_no && profile.flat_no.trim().length > 0);
    if (profile) {
      applySavedProfile(profile);
    }
    const addressReady = hasSavedAddress || serverHasAddress || flatNo.trim().length > 0;

    if (sessionData.role === 'customer') {
      if (pendingOrderAfterAuth) {
        setPendingOrderAfterAuth(false);
        if (!addressReady) {
          setAddressOpen(true);
        } else {
          setCartOpen(false);
          setCheckoutOpen(true);
        }
      } else if (!addressReady) {
        // Ask for address only until saved; never re-prompt once saved
        setAddressOpen(true);
      } else {
        triggerHomeTourIfUnseen();
      }
    } else {
      setPendingOrderAfterAuth(false);
    }
  };

  const handleAuthCancel = () => {
    setAuthOpen(false);
    setPendingOrderAfterAuth(false);
    // After canceling sign in, guide the customer through the app if unseen
    if (!addressOpen && portal === 'customer') {
      triggerHomeTourIfUnseen();
    }
  };

  const handleAddressSave = (
    complex: ComplexId,
    block: string,
    flat: string,
    inside: boolean
  ) => {
    setSelectedComplex(complex);
    setBlockTower(block);
    setFlatNo(flat);
    setIsInsideKolluru2Bhk(inside);
    setHasSavedAddress(true);
    setAddressOpen(false);
    if (session?.token) {
      void saveMyProfile({
        full_name: session.label,
        preferred_lang: lang,
        complex_id: complex,
        block_tower: block,
        flat_no: flat,
        is_inside_kolluru_2bhk: inside,
      }).catch(() => {});
    }
    triggerHomeTourIfUnseen();
  };

  const handleAddressCancel = () => {
    setAddressOpen(false);
    triggerHomeTourIfUnseen();
  };

  const handleSignOut = () => {
    if (session?.refresh_token) {
      void logoutSession(session.refresh_token);
    }
    setAuthToken(null);
    setSession(null);
    setPortal('customer');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleNavigatePage = (tab: MobileNavTab) => {
    setPortal('customer');
    setCartOpen(false);
    setCheckoutOpen(false);
    setMobileTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (tab === 'map' && !seenTips.map) {
      window.setTimeout(() => triggerContextTip('map'), 260);
    } else if (tab === 'orders' && !seenTips.orders) {
      window.setTimeout(() => triggerContextTip('orders'), 260);
    }
  };

  const handleOpenMap = () => {
    handleNavigatePage('map');
  };

  const handleInspectProduct = (prod: ShopProduct) => {
    setInspectedProduct(prod);
    if (!seenTips.product) {
      window.setTimeout(() => triggerContextTip('product'), 220);
    }
  };

  const handleToggleCart = (next: boolean) => {
    setCartOpen(next);
    if (next && !seenTips.cart && cartLinesCount > 0) {
      window.setTimeout(() => triggerContextTip('cart'), 220);
    }
  };

  const handleMobileNav = (tab: MobileNavTab) => {
    handleNavigatePage(tab);
  };

  const contextTipContent = activeContextTip ? dict.contextTips[activeContextTip] : null;
  const contextTipSelector =
    activeContextTip === 'map'
      ? '[data-coach="map-modal"]'
      : activeContextTip === 'product'
        ? '[data-coach="product-sheet"]'
        : activeContextTip === 'cart'
          ? '[data-coach="cart-sheet"]'
          : activeContextTip === 'orders'
            ? '[data-coach="tracker"]'
            : undefined;

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--kk-canvas)', color: 'var(--kk-ink)' }}
    >
      {showLoader && (
        <ColdStartLoader
          isDataReady={initialLoadDone}
          isOnline={isOnline}
          onRetryConnection={() => void handleRetryConnection(true)}
          onDone={() => {
            try { localStorage.setItem('kk_seen_boot_v1', '1'); } catch {}
            setShowLoader(false);
          }}
        />
      )}

      {!showLoader && !isOnline && (
        <NoInternetGate
          onRetry={() => void handleRetryConnection(true)}
          checking={retryingNet}
        />
      )}

      {/* Clean Top Bar with deep olive-matcha frosted glass fade behind status bar */}
      <header
        className="sticky top-0 z-40 pt-safe kk-glass-bar kk-header-bar"
      >
        <div className="max-w-7xl mx-auto min-h-[64px] py-2 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-8">
          <button
            type="button"
            onClick={() => {
              playClickTick();
              setPortal('customer');
              setMobileTab('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="kk-header-brand flex items-center gap-2 sm:gap-2.5 text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KolluruLogo size={32} />
            <span className="font-display">{dict.brand}</span>
          </button>

          {/* Customer-only single-line nav links — each switches to its own full page */}
          {portal === 'customer' && (
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-2 text-sm font-medium"
            >
              {(
                [
                  { id: 'catalog' as const, label: dict.navShop },
                  { id: 'search' as const, label: 'Search' },
                  { id: 'map' as const, label: dict.navMap },
                  { id: 'orders' as const, label: dict.navOrders },
                ] as const
              ).map((item) => {
                const active = mobileTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-active={active ? 'true' : 'false'}
                    onClick={() => {
                      playClickTick();
                      handleNavigatePage(item.id);
                    }}
                    className="kk-morph-nav kk-header-nav-btn px-4 py-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
            <LanguageMorph
              value={lang}
              onChange={(nextLang) => {
                setLang(nextLang);
                if (session?.token) {
                  void saveMyProfile({ preferred_lang: nextLang }).catch(() => {});
                }
              }}
            />
            {showHeaderThemeToggle && (
              <ThemeMorphToggle mode={effectiveTheme} onToggle={handleToggleTheme} />
            )}
            {session?.role === 'admin' && portal !== 'admin' && (
              <button
                type="button"
                onClick={() => {
                  playClickTick();
                  setCheckoutOpen(false);
                  setPortal('admin');
                }}
                className="kk-morph-btn kk-header-admin-btn inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Open Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                playClickTick();
                setAuthOpen(true);
              }}
              className="kk-morph-btn kk-header-account-btn inline-flex items-center gap-1.5 px-3 sm:px-4 min-h-[38px] py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserCheck size={14} aria-hidden="true" className="shrink-0" />
              <span className="max-w-[96px] sm:max-w-none truncate">
                {session
                  ? session.role === 'customer'
                    ? 'Account'
                    : session.role === 'shop'
                      ? dict.portalShop
                      : session.role === 'delivery'
                        ? dict.portalRider
                        : dict.portalAdmin
                  : dict.signIn}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Dismissible In-App Update Banner (ONLY shown when a newer release version exists) */}
      {shouldShowUpdateBanner && !checkoutOpen && (
        <UpdateBanner
          latestVersion={latestAppVer}
          updateUrl={state.config.app_update_url || 'https://github.com/iamtejaa95/Kollur-kart/releases/latest'}
          notes={state.config.app_update_notes}
          onDismiss={() => {
            setDismissedUpdateVer(latestAppVer);
            try {
              localStorage.setItem('kk_dismissed_update_ver', latestAppVer);
            } catch {
              // Ignore
            }
          }}
        />
      )}

      {/* Small Home-Screen Pop Toast ONLY when unlocking Free Delivery */}
      {freeDeliveryToast && (
        <div
          className="fixed inset-x-4 flex justify-center z-50 pointer-events-none kk-toast-pop"
          style={{ top: 'calc(var(--kk-safe-top, 0px) + 74px)' }}
          role="status"
          aria-live="polite"
        >
          <div
            className="px-4 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 shadow-lg"
            style={{ backgroundColor: 'var(--kk-status-green)', color: '#FFFFFF' }}
          >
            <Check size={14} />
            <span>{dict.freeDeliveryUnlocked}! Delivery fee is now ₹0.</span>
          </div>
        </div>
      )}

      {/* Admin Preview Bar when Admin inspects Customer / Shop / Rider portal */}
      {session?.role === 'admin' && portal !== 'admin' && (
        <div
          className="px-4 py-2 flex items-center justify-between gap-3 text-xs font-semibold"
          style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
        >
          <span>
            Admin Preview Mode · Viewing {portal === 'customer' ? 'Customer' : portal === 'shop' ? 'Shopkeeper' : 'Rider'} Portal
          </span>
          <button
            type="button"
            onClick={() => {
              playClickTick();
              setCheckoutOpen(false);
              setPortal('admin');
            }}
            className="px-3 py-1 rounded-lg cursor-pointer"
            style={{ backgroundColor: 'rgba(255,255,255,0.2)', color: '#FFFFFF' }}
          >
            Return to Admin
          </button>
        </div>
      )}

      {/* Main Content Workspace with elastic bottom spring rebounce */}
      <BottomSpringBounce>
      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5 space-y-6 ${
          portal === 'customer' && checkoutOpen ? 'pb-3' : 'pb-4'
        }`}
      >
        {portal !== 'customer' && session?.role !== 'admin' && (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                playClickTick();
                setPortal('customer');
              }}
              className="text-xs font-semibold underline underline-offset-4 cursor-pointer"
              style={{ color: 'var(--kk-primary)' }}
            >
              Back to Customer Storefront
            </button>
          </div>
        )}

        {/* Maintenance screen for customers (Admins bypass) */}
        {portal === 'customer' && state.config.maintenance_mode && session?.role !== 'admin' && (
          <div
            className="max-w-md mx-auto my-12 p-8 rounded-3xl text-center space-y-3"
            style={{ backgroundColor: 'var(--kk-surface)', border: '1px solid var(--kk-border)' }}
          >
            <Wrench size={32} className="mx-auto" style={{ color: 'var(--kk-primary)' }} />
            <h1 className="text-lg font-bold" style={{ color: 'var(--kk-ink)' }}>
              Briefly Paused
            </h1>
            <p className="text-sm" style={{ color: 'var(--kk-ink-muted)' }}>
              {state.config.maintenance_message || 'We are updating the store and will reopen shortly.'}
            </p>
          </div>
        )}

        {/* Dedicated Full-Page Checkout Screen */}
        {portal === 'customer' && checkoutOpen && !state.config.maintenance_mode && (
          <CheckoutPage
            cart={cart}
            products={state.products}
            shops={state.shops}
            selectedComplex={selectedComplex}
            blockTower={blockTower}
            flatNo={flatNo}
            isInsideKolluru2Bhk={isInsideKolluru2Bhk}
            lang={lang}
            dict={dict}
            config={state.config}
            isSubmitting={isSubmitting}
            errorMsg={checkoutError}
            onBack={() => setCheckoutOpen(false)}
            onEditAddress={() => setAddressOpen(true)}
            onPlaceOrder={(payload) => void handlePlaceOrder(payload)}
          />
        )}

        {portal === 'customer' && !checkoutOpen && !(state.config.maintenance_mode && session?.role !== 'admin') && mobileTab === 'catalog' && (
          <PullToRefresh onRefresh={handlePullRefresh}>
          {forceSkeleton || !initialLoadDone || skeletonHold || isManualRefreshing ? (
            <FeedSkeleton />
          ) : (
          <div className="kk-page-enter">
            <CustomerFeed
              shops={state.shops}
              products={state.products}
              cart={cart}
              lang={lang}
              dict={dict}
              config={state.config}
              selectedComplex={selectedComplex}
              blockTower={blockTower}
              flatNo={flatNo}
              isInsideKolluru2Bhk={isInsideKolluru2Bhk}
              selectedShopId={selectedShopId}
              onComplexChange={(c) => {
                setSelectedComplex(c);
                if (session?.token && hasSavedAddress) {
                  void saveMyProfile({ complex_id: c }).catch(() => {});
                }
              }}
              onAddressChange={(blk, flt) => {
                setBlockTower(blk);
                setFlatNo(flt);
                if (session?.token && flt.trim()) {
                  setHasSavedAddress(true);
                  void saveMyProfile({ block_tower: blk, flat_no: flt }).catch(() => {});
                }
              }}
              onInsideKolluruChange={(inside) => {
                setIsInsideKolluru2Bhk(inside);
                if (session?.token && hasSavedAddress) {
                  void saveMyProfile({ is_inside_kolluru_2bhk: inside }).catch(() => {});
                }
              }}
              onOpenMap={handleOpenMap}
              onClearShopFilter={() => setSelectedShopId(null)}
              onEditAddress={() => setAddressOpen(true)}
              onAdd={handleAddToCart}
              onDecrement={handleDecrement}
              onInspect={handleInspectProduct}
              hasOrderedBefore={hasOrderedBefore}
              lastOrder={lastCustomerOrder}
              favoriteIds={favoriteIds}
              onReorderLast={hasOrderedBefore ? handleReorderLastOrder : undefined}
              onToggleFavorite={hasOrderedBefore ? handleToggleFavorite : undefined}
            />
          </div>
          )}
          </PullToRefresh>
        )}

        {portal === 'customer' && !checkoutOpen && mobileTab === 'search' && (
          <SearchPage
            products={state.products}
            shops={state.shops}
            cart={cart}
            lang={lang}
            dict={dict}
            layout={state.config.layout}
            categories={state.config.categories}
            onAdd={handleAddToCart}
            onDecrement={handleDecrement}
            onInspect={handleInspectProduct}
            onSelectShopOnHome={(shopId) => {
              setSelectedShopId(shopId);
              handleNavigatePage('catalog');
            }}
          />
        )}

        {portal === 'customer' && !checkoutOpen && mobileTab === 'map' && (
          <ComplexMapPage
            shops={state.shops}
            selectedComplex={selectedComplex}
            selectedShopId={selectedShopId}
            lang={lang}
            dict={dict}
            layout={state.config.layout}
            onSelectShop={(shopId) => {
              setSelectedShopId(shopId);
              handleNavigatePage('catalog');
            }}
          />
        )}

        {portal === 'customer' && !checkoutOpen && mobileTab === 'orders' && (
          <PullToRefresh onRefresh={refreshState}>
            <OrderTracker
              orders={customerVisibleOrders}
              shops={state.shops}
              riders={state.riders}
              milkSubscriptions={customerVisibleMilkSubs}
              advancePctFallback={state.config.milk_sub_advance_pct}
              lang={lang}
              dict={dict}
              themeMode={effectiveTheme}
              onToggleTheme={handleToggleTheme}
              onReorderOtherShop={handleReorderOtherShop}
              onOpenReceipt={(order) => setReceiptOrderId(order.id)}
              onConfirmUpi={handleConfirmUpiOrder}
              onUploadPaymentProof={handleUploadPaymentProof}
              onCancelOrder={handleCancelOrder}
              onToggleMilkSubscription={async (id, status) => {
                await updateMilkSubscription(id, { status });
                await refreshState();
              }}
              onBrowseHome={() => handleNavigatePage('catalog')}
              focusMapOrderId={focusMapOrderId}
              onConsumeFocusMapOrder={() => setFocusMapOrderId(null)}
            />
          </PullToRefresh>
        )}

        {portal === 'shop' && activeShopForPortal && (
          <ShopkeeperPortal
            shop={activeShopForPortal}
            orders={state.orders}
            products={state.products}
            ledger={state.ledger}
            milkSubscriptions={state.milk_subscriptions || []}
            milkSubAdvancePct={state.config.milk_sub_advance_pct}
            categories={state.config.categories}
            lang={lang}
            dict={dict}
            onRefresh={refreshState}
          />
        )}

        {portal === 'delivery' && (
          <RiderPortal
            rider={activeRiderForPortal}
            allRiders={state.riders}
            isAdminPreview={session?.role === 'admin'}
            onSelectRider={(riderId) => setPreviewRiderId(riderId)}
            orders={state.orders}
            shops={state.shops}
            ledger={state.ledger}
            lang={lang}
            dict={dict}
            onRefresh={refreshState}
          />
        )}

        {portal === 'admin' && (
          <AdminPortal
            state={state}
            lang={lang}
            dict={dict}
            onRefresh={refreshState}
            onPreviewPortal={(target) => {
              setCheckoutOpen(false);
              setPortal(target);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}
      </main>

      {/* Subtle Brand Tagline Sign-Off Card (Option 3) */}
      <footer
        className={`mt-auto px-4 sm:px-6 pt-2 kk-footer-fade ${
          portal !== 'customer'
            ? 'pb-6'
            : checkoutOpen
              ? 'pb-24'
              : cartLinesCount > 0
                ? 'pb-36 md:pb-24'
                : 'pb-24 md:pb-8'
        }`}
      >
        <div
          className="max-w-7xl mx-auto px-4 py-3.5 rounded-2xl flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--kk-surface-muted)',
            border: '1px solid var(--kk-border)',
          }}
        >
          <div className="min-w-0">
            <p className="font-display text-xs font-bold tracking-tight" style={{ color: 'var(--kk-ink)' }}>
              {dict.brand} · Kollur Double Bedroom
            </p>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--kk-ink-muted)' }}>
              Fresh from your neighborhood shops, right to your door in Complex 1–3.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              playClickTick();
              setPortal('customer');
              setShowCoachmark(true);
            }}
            className="inline-flex items-center gap-1 text-xs font-medium hover:underline underline-offset-4 cursor-pointer shrink-0"
            style={{ color: 'var(--kk-ink-muted)' }}
          >
            <HelpCircle size={13} aria-hidden="true" />
            <span>{dict.replayTutorial}</span>
          </button>
        </div>
      </footer>
      </BottomSpringBounce>

      {/* Floating iPhone-Style Morphing Bottom Dock (Home / Search / Map / Orders) */}
      {portal === 'customer' && !checkoutOpen && (
        <MobileBottomNav
          activeTab={mobileTab}
          dict={dict}
          splitMode={navSplitPastCategories}
          hasActiveOrder={customerVisibleOrders.some((o) =>
            ['placed', 'accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(o.status)
          )}
          onSelect={handleMobileNav}
        />
      )}

      {/* Floating Cart Card + Bottom Free-Delivery Bar (visible ONLY after adding items) */}
      {portal === 'customer' && !checkoutOpen && (
        <CartDockAndSheet
          open={cartOpen}
          onToggle={handleToggleCart}
          cart={cart}
          products={state.products}
          shops={state.shops}
          selectedComplex={selectedComplex}
          blockTower={blockTower}
          flatNo={flatNo}
          isInsideKolluru2Bhk={isInsideKolluru2Bhk}
          lang={lang}
          dict={dict}
          config={state.config}
          errorMsg={checkoutError}
          isNavSplit={navSplitPastCategories && mobileTab === 'catalog'}
          onAdd={handleAddToCart}
          onDecrement={handleDecrement}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={() => setCart([])}
          onContinueToCheckout={() => {
            setCartOpen(false);
            setCheckoutOpen(true);
            window.scrollTo({ top: 0, behavior: 'auto' });
          }}
        />
      )}

      {/* Continuous Shape-Morphing Confirmed Order Progress Bar */}
      {showOrderProgressBar && confirmedActiveOrder && progressKey && (() => {
        const assignedRider = state.riders.find((r) => r.id === confirmedActiveOrder.rider_id);
        const fallbackLoc =
          typeof assignedRider?.last_lat === 'number' && typeof assignedRider?.last_lng === 'number'
            ? {
                lat: assignedRider.last_lat,
                lng: assignedRider.last_lng,
                updated_at: assignedRider.last_location_at || new Date().toISOString(),
              }
            : null;
        return (
          <OrderProgressBar
            order={confirmedActiveOrder}
            shop={state.shops.find((s) => s.id === confirmedActiveOrder.shop_id)}
            riderLocation={confirmedActiveOrder.rider_location || fallbackLoc}
            lang={lang}
            hasCartBar={!cartOpen && cartLinesCount > 0}
            isNavSplit={navSplitPastCategories && mobileTab === 'catalog'}
            onOpenTracker={() => {
              setFocusMapOrderId(confirmedActiveOrder.id);
              handleNavigatePage('orders');
            }}
            onDismiss={() => setDismissedProgressKey(progressKey)}
          />
        );
      })()}

      {/* Saved In-App Receipt Sheet */}
      {receiptOrder && (
        <ReceiptSheet
          order={receiptOrder}
          shop={state.shops.find((s) => s.id === receiptOrder.shop_id)}
          lang={lang}
          onClose={() => setReceiptOrderId(null)}
          onConfirmUpi={handleConfirmUpiOrder}
          onUploadPaymentProof={handleUploadPaymentProof}
          onCancelOrder={handleCancelOrder}
          onRateOrder={handleRateOrder}
        />
      )}

      {/* Morphing Product Detail Sheet */}
      {(() => {
        const activeInspectedProduct = inspectedProduct
          ? state.products.find((p) => p.id === inspectedProduct.id) ?? inspectedProduct
          : null;
        if (!activeInspectedProduct) return null;
        return (
          <ProductDetailSheet
            product={activeInspectedProduct}
            shop={state.shops.find((s) => s.id === activeInspectedProduct.shop_id)}
            selectedComplex={selectedComplex}
            config={state.config}
            lang={lang}
            dict={dict}
            qty={cart.find((c) => c.product_id === activeInspectedProduct.id)?.qty ?? 0}
            isLiked={likedIds.includes(activeInspectedProduct.id)}
            onToggleLike={handleToggleLike}
            onAdd={handleAddToCart}
            onDecrement={handleDecrement}
            onSubscribeMilk={handleSubscribeMilk}
            onClose={() => setInspectedProduct(null)}
          />
        );
      })()}



      {/* Half-screen Bottom Sheet Sign In / Saved Account (top X to cancel) */}
      {authOpen && (
        <AuthSheet
          dict={dict}
          currentPhone={session?.phone_e164 ?? null}
          currentRole={session?.role ?? null}
          currentLabel={session?.label ?? null}
          savedAddressSummary={
            hasSavedAddress && flatNo.trim()
              ? `Complex ${selectedComplex} · ${blockTower} · ${flatNo}`
              : null
          }
          onOpenPortal={
            session && session.role !== 'customer'
              ? () => {
                  setPortal(session.role);
                  setAuthOpen(false);
                }
              : undefined
          }
          onAuthenticated={handleAuthenticated}
          onSignOut={handleSignOut}
          onClose={handleAuthCancel}
        />
      )}

      {/* Half-screen Bottom Sheet Address Select (shown once until address is saved) */}
      {addressOpen && (
        <AddressSheet
          dict={dict}
          initialComplex={selectedComplex}
          initialBlock={blockTower}
          initialFlat={flatNo}
          initialInside={isInsideKolluru2Bhk}
          onSave={handleAddressSave}
          onClose={handleAddressCancel}
        />
      )}

      {/* Single-shop Basket Guard Dialog */}
      {shopConflictProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 backdrop-blur-xs"
            style={{ backgroundColor: 'var(--kk-backdrop)' }}
            onClick={() => setShopConflictProduct(null)}
          />
          <div
            className="relative z-10 w-full max-w-sm p-5 rounded-3xl space-y-4 kk-card-morph-in"
            style={{
              backgroundColor: 'var(--kk-surface)',
              border: '1px solid var(--kk-border)',
              boxShadow: 'var(--kk-shadow)',
            }}
          >
            <p className="text-sm font-medium" style={{ color: 'var(--kk-ink)' }}>
              {dict.singleShopNotice}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShopConflictProduct(null)}
                className="kk-morph-btn px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-surface-muted)', color: 'var(--kk-ink)' }}
              >
                {dict.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCart([{ product_id: shopConflictProduct.id, qty: 1 }]);
                  setShopConflictProduct(null);
                }}
                className="kk-morph-btn px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--kk-primary)', color: 'var(--kk-primary-contrast)' }}
              >
                {dict.clearAndAdd}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* First-Time Storefront Spotlight Tour (asks OK to continue; pauses while modals are open) */}
      {!showLoader &&
        isOnline &&
        !authOpen &&
        !addressOpen &&
        !cartOpen &&
        !inspectedProduct &&
        !shopConflictProduct &&
        showCoachmark &&
        portal === 'customer' &&
        mobileTab === 'catalog' && (
          <CoachmarkOverlay
            dict={dict}
            lang={lang}
            onSelectLanguage={(nextLang) => {
              setLang(nextLang);
              if (session?.token) {
                void saveMyProfile({ preferred_lang: nextLang }).catch(() => {});
              }
            }}
            onFinish={handleFinishCoachmark}
          />
        )}

      {/* Contextual First-Time Spotlight for Map, Product, Cart, and Orders */}
      {!showLoader &&
        isOnline &&
        !authOpen &&
        !addressOpen &&
        (!showCoachmark || mobileTab === 'map' || mobileTab === 'orders' || cartOpen || Boolean(inspectedProduct)) &&
        activeContextTip &&
        contextTipContent && (
          <ContextualSpotlight
            title={contextTipContent.title}
            body={contextTipContent.body}
            okLabel={dict.coachOk}
            targetSelector={contextTipSelector}
            onDismiss={() => dismissContextTip(activeContextTip)}
          />
        )}
    </div>
  );
}
