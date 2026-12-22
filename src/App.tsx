/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { HelpCircle, UserCheck } from 'lucide-react';
import { createSeedState } from './data/seed';
import {
  fetchAppState,
  fetchCurrentSession,
  placeOrderAtomic,
  saveMyProfile,
  setAuthToken,
} from './lib/api';
import { KOLLURU_BLOCKS } from './lib/economics';
import { DICTIONARY, isRtlLanguage } from './lib/i18n';
import { playClickTick } from './lib/audio';
import { isNativeCapacitorApp, requestAllMobilePermissions } from './lib/permissions';
import { AddressSheet } from './components/AddressSheet';
import { AdminPortal } from './components/AdminPortal';
import { AuthSheet } from './components/AuthSheet';
import { CartDockAndSheet } from './components/CartDockAndSheet';
import { CoachmarkOverlay, ContextualSpotlight } from './components/CoachmarkOverlay';
import { ColdStartLoader } from './components/ColdStartLoader';
import { ComplexMapPage } from './components/ComplexMapPage';
import { CustomerFeed } from './components/CustomerFeed';
import { KolluruLogo } from './components/KolluruLogo';
import { LanguageMorph } from './components/LanguageMorph';
import { MobileBottomNav, type MobileNavTab } from './components/MobileBottomNav';
import { OrderTracker } from './components/OrderTracker';
import { ProductDetailSheet } from './components/ProductDetailSheet';
import { RiderPortal } from './components/RiderPortal';
import { SearchPage } from './components/SearchPage';
import { ShopkeeperPortal } from './components/ShopkeeperPortal';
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
} from './types/schema';

const STORAGE_KEYS = {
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
};

type ContextTipKey = 'map' | 'product' | 'cart' | 'orders';

interface SessionUser {
  phone_e164: string;
  role: PortalRole;
  shop_id: string | null;
  rider_id: string | null;
  label: string;
  token?: string;
}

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
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.session);
    if (raw) {
      const parsed = JSON.parse(raw) as SessionUser;
      // Admin access is only auto-restored on the signed-in device that holds a verified token
      if (parsed?.role === 'admin' && !parsed.token) return null;
      if (parsed && typeof parsed.phone_e164 === 'string' && parsed.phone_e164.length >= 10) {
        if (parsed.token) {
          setAuthToken(parsed.token);
        }
        return parsed;
      }
    }
  } catch {
    // Ignore
  }
  return null;
}

export default function App() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [showLoader, setShowLoader] = useState(!autostart);
  const [initialLoadDone, setInitialLoadDone] = useState(autostart);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [coldOpenPromptHandled, setColdOpenPromptHandled] = useState(false);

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

  const [state, setState] = useState<AppStatePayload>(() => createSeedState());
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [inspectedProduct, setInspectedProduct] = useState<ShopProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [addressOpen, setAddressOpen] = useState(false);
  const [pendingOrderAfterAuth, setPendingOrderAfterAuth] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileNavTab>('catalog');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [shopConflictProduct, setShopConflictProduct] = useState<ShopProduct | null>(null);

  const dict = DICTIONARY[lang];
  const rtl = isRtlLanguage(lang);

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
        localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(session));
      } else {
        localStorage.removeItem(STORAGE_KEYS.session);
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

  // Verify saved session token once on boot and sync saved server profile
  useEffect(() => {
    const saved = readSavedSession();
    if (!saved?.token) return;
    let active = true;
    fetchCurrentSession()
      .then((res) => {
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
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('401') || msg.includes('403') || msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('revoked')) {
          setAuthToken(null);
          setSession(null);
          setPortal('customer');
        }
      });
    return () => {
      active = false;
    };
  }, [applySavedProfile]);

  const refreshState = useCallback(async () => {
    try {
      const latest = await fetchAppState();
      if (
        latest &&
        Array.isArray(latest.shops) &&
        Array.isArray(latest.products) &&
        Array.isArray(latest.orders)
      ) {
        setState(latest);
      }
    } catch {
      // Keep local snapshot smoothly on transient error or offline standalone bundle
    } finally {
      setInitialLoadDone(true);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void refreshState();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshState]);

  useEffect(() => {
    void refreshState();
    const id = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void refreshState();
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [refreshState]);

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
  // - If not signed in -> open half-screen Sign In bottom sheet first.
  // - If already signed in as customer and NO saved address yet -> ask once to save address.
  // - If address is already saved -> never re-prompt automatically!
  useEffect(() => {
    if (showLoader || coldOpenPromptHandled) return;
    setColdOpenPromptHandled(true);
    if (isNativeCapacitorApp()) {
      try {
        if (localStorage.getItem('kk_mobile_perms_v1') !== 'true') {
          localStorage.setItem('kk_mobile_perms_v1', 'true');
          void requestAllMobilePermissions();
        }
      } catch {
        void requestAllMobilePermissions();
      }
    }
    if (!session) {
      setAuthOpen(true);
    } else if (session.role === 'customer' && !hasSavedAddress) {
      setAddressOpen(true);
    } else if (session.role === 'customer') {
      triggerHomeTourIfUnseen();
    }
  }, [showLoader, coldOpenPromptHandled, session, hasSavedAddress, triggerHomeTourIfUnseen]);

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
    setCart((prev) => {
      const existing = prev.find((c) => c.product_id === product.id);
      if (existing) {
        return prev.map((c) => (c.product_id === product.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { product_id: product.id, qty: 1 }];
    });
  };

  const handleDecrement = (product: ShopProduct) => {
    setCart((prev) =>
      prev
        .map((c) => (c.product_id === product.id ? { ...c, qty: c.qty - 1 } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const handlePlaceOrder = async (doorPayMode: DoorPayMode, bookedNoteInr: number | null) => {
    if (cart.length === 0) return;
    if (!session) {
      setPendingOrderAfterAuth(true);
      setCartOpen(false);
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
        door_pay_mode: doorPayMode,
        booked_note_inr: bookedNoteInr,
      });
      setMyOrderIds((prev) => (prev.includes(res.order.id) ? prev : [res.order.id, ...prev]));
      setCart([]);
      setCartOpen(false);
      await refreshState();
      setMobileTab('orders');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (!seenTips.orders) {
        window.setTimeout(() => triggerContextTip('orders'), 260);
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setIsSubmitting(false);
    }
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

  // Privacy: Customer storefront only displays THIS customer's own placed orders (never neighbors' or staff data)
  const customerVisibleOrders = state.orders.filter(
    (order) =>
      myOrderIds.includes(order.id) ||
      (session && session.phone_e164 && order.customer_phone === session.phone_e164)
  );

  const activeShopForPortal =
    state.shops.find((s) => s.id === session?.shop_id) || state.shops[0];
  const activeRiderForPortal =
    state.riders.find((r) => r.id === session?.rider_id) || state.riders[0];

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
          setCartOpen(true);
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
    setAuthToken(null);
    setSession(null);
    setPortal('customer');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleNavigatePage = (tab: MobileNavTab) => {
    setPortal('customer');
    setCartOpen(false);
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
          onRetryConnection={() => {
            setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
            void refreshState();
          }}
          onDone={() => setShowLoader(false)}
        />
      )}

      {/* Clean Top Bar (strictly zero Admin/Staff portal links, zero manual theme toggle) */}
      <header
        className="sticky top-0 z-40 h-[68px] kk-glass-bar"
        style={{
          borderBottom: '1px solid var(--kk-border)',
        }}
      >
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
          <button
            type="button"
            onClick={() => {
              playClickTick();
              setPortal('customer');
              setMobileTab('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
            style={{ color: 'var(--kk-ink)' }}
          >
            <KolluruLogo size={34} />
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
                    className="kk-morph-nav px-4 py-2 whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--kk-primary)' : 'transparent',
                      color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          )}

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageMorph
              value={lang}
              onChange={(nextLang) => {
                setLang(nextLang);
                if (session?.token) {
                  void saveMyProfile({ preferred_lang: nextLang }).catch(() => {});
                }
              }}
            />
            <button
              type="button"
              onClick={() => {
                playClickTick();
                setAuthOpen(true);
              }}
              className="kk-morph-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'var(--kk-primary)',
                color: 'var(--kk-primary-contrast)',
              }}
            >
              <UserCheck size={14} aria-hidden="true" />
              <span>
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

      {/* Main Content Workspace */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-6 space-y-12 ${
          cartLinesCount > 0 ? 'pb-48 md:pb-36' : 'pb-28 md:pb-24'
        }`}
      >
        {portal !== 'customer' && (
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

        {portal === 'customer' && mobileTab === 'catalog' && (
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
            />
          </div>
        )}

        {portal === 'customer' && mobileTab === 'search' && (
          <SearchPage
            products={state.products}
            shops={state.shops}
            cart={cart}
            lang={lang}
            dict={dict}
            layout={state.config.layout}
            onAdd={handleAddToCart}
            onDecrement={handleDecrement}
            onInspect={handleInspectProduct}
            onSelectShopOnHome={(shopId) => {
              setSelectedShopId(shopId);
              handleNavigatePage('catalog');
            }}
          />
        )}

        {portal === 'customer' && mobileTab === 'map' && (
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

        {portal === 'customer' && mobileTab === 'orders' && (
          <OrderTracker
            orders={customerVisibleOrders}
            shops={state.shops}
            lang={lang}
            dict={dict}
            onReorderOtherShop={handleReorderOtherShop}
            onBrowseHome={() => handleNavigatePage('catalog')}
          />
        )}

        {portal === 'shop' && activeShopForPortal && (
          <ShopkeeperPortal
            shop={activeShopForPortal}
            orders={state.orders}
            products={state.products}
            ledger={state.ledger}
            lang={lang}
            dict={dict}
            onRefresh={refreshState}
          />
        )}

        {portal === 'delivery' && activeRiderForPortal && (
          <RiderPortal
            rider={activeRiderForPortal}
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
          />
        )}
      </main>

      {/* Clean Minimal Footer — zero backend or portal clutter */}
      <footer
        className={`mt-auto py-5 px-4 sm:px-6 ${
          cartLinesCount > 0 ? 'pb-44 md:pb-28' : 'pb-24 md:pb-24'
        }`}
        style={{ backgroundColor: 'var(--kk-canvas)' }}
      >
        <div
          className="max-w-7xl mx-auto flex items-center justify-between gap-4 text-xs"
          style={{ color: 'var(--kk-ink-subtle)' }}
        >
          <span>{dict.brand} · Kollur Double Bedroom</span>
          <button
            type="button"
            onClick={() => {
              playClickTick();
              setPortal('customer');
              setShowCoachmark(true);
            }}
            className="inline-flex items-center gap-1 hover:underline underline-offset-4 cursor-pointer"
          >
            <HelpCircle size={13} aria-hidden="true" />
            <span>{dict.replayTutorial}</span>
          </button>
        </div>
      </footer>

      {/* Floating iPhone-Style Morphing Bottom Dock (Home / Search / Map / Orders) */}
      {portal === 'customer' && (
        <MobileBottomNav
          activeTab={mobileTab}
          dict={dict}
          hasActiveOrder={customerVisibleOrders.some((o) =>
            ['placed', 'accepted', 'packing', 'ready_for_pickup', 'out_for_delivery'].includes(o.status)
          )}
          onSelect={handleMobileNav}
        />
      )}

      {/* Floating Cart Card + Bottom Free-Delivery Bar (visible ONLY after adding items) */}
      {portal === 'customer' && (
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
          isSubmitting={isSubmitting}
          errorMsg={checkoutError}
          onAdd={handleAddToCart}
          onDecrement={handleDecrement}
          onClearCart={() => setCart([])}
          onPlaceOrder={(mode, note) => void handlePlaceOrder(mode, note)}
        />
      )}

      {/* Morphing Product Detail Sheet */}
      {inspectedProduct && (
        <ProductDetailSheet
          product={inspectedProduct}
          shop={state.shops.find((s) => s.id === inspectedProduct.shop_id)}
          selectedComplex={selectedComplex}
          config={state.config}
          lang={lang}
          dict={dict}
          qty={cart.find((c) => c.product_id === inspectedProduct.id)?.qty ?? 0}
          onAdd={handleAddToCart}
          onDecrement={handleDecrement}
          onClose={() => setInspectedProduct(null)}
        />
      )}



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
        !authOpen &&
        !addressOpen &&
        !cartOpen &&
        !inspectedProduct &&
        !shopConflictProduct &&
        showCoachmark &&
        portal === 'customer' &&
        mobileTab === 'catalog' && (
          <CoachmarkOverlay dict={dict} onFinish={handleFinishCoachmark} />
        )}

      {/* Contextual First-Time Spotlight for Map, Product, Cart, and Orders */}
      {!showLoader &&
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
