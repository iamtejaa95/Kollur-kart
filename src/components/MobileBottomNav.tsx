import { Clock, Home, Search, Store } from 'lucide-react';
import { playClickTick } from '../lib/audio';
import type { Dictionary } from '../lib/i18n';

export type MobileNavTab = 'catalog' | 'search' | 'map' | 'orders';

interface MobileBottomNavProps {
  activeTab: MobileNavTab;
  dict: Dictionary;
  hasActiveOrder?: boolean;
  /** When true (scrolled past Categories on Home), morph-splits smoothly into Home (left) & Search bar (right). */
  splitMode?: boolean;
  onSelect: (tab: MobileNavTab) => void;
}

/**
 * Floating iPhone-style capsule dock with smooth short-to-long pill morphing.
 * When scrolling past Categories on Home, the single capsule fluidly splits
 * into a Home circle pill (left) and an expanding Search pill bar (right),
 * gliding seamlessly back together when returning above Categories.
 */
export function MobileBottomNav({
  activeTab,
  dict,
  hasActiveOrder = false,
  splitMode = false,
  onSelect,
}: MobileBottomNavProps) {
  const isSplit = splitMode && activeTab === 'catalog';
  const items: { id: MobileNavTab; label: string; icon: typeof Home }[] = [
    { id: 'catalog', label: 'Home', icon: Home },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'map', label: dict.navMap, icon: Store },
    { id: 'orders', label: dict.navOrders, icon: Clock },
  ];

  return (
    <div
      className="fixed inset-x-0 z-40 px-4 pointer-events-none md:hidden"
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      {/* Unified full dock — morphs smoothly out when splitting */}
      <div
        className="flex justify-center"
        aria-hidden={isSplit}
        style={{
          opacity: isSplit ? 0 : 1,
          transform: isSplit ? 'scale(0.88) translateY(10px)' : 'scale(1) translateY(0)',
          transition:
            'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          pointerEvents: isSplit ? 'none' : 'auto',
        }}
      >
        <nav
          aria-label="Mobile navigation"
          className="inline-flex items-center gap-1.5 p-1.5 rounded-full kk-glass-dock"
          style={{
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow-dock)',
          }}
        >
          {items.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                tabIndex={isSplit ? -1 : 0}
                data-active={active ? 'true' : 'false'}
                data-tab={item.id}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  playClickTick();
                  onSelect(item.id);
                }}
                aria-label={item.label}
                className="kk-dock-pill relative h-11 px-3.5 inline-flex items-center justify-center rounded-full cursor-pointer select-none whitespace-nowrap"
                style={{
                  background: active ? 'var(--kk-primary-grad)' : 'transparent',
                  color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                }}
              >
                <span className="relative inline-flex items-center justify-center shrink-0">
                  <Icon size={19} strokeWidth={active ? 2.25 : 1.9} aria-hidden="true" />
                  {item.id === 'orders' && hasActiveOrder && !active && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -end-0.5 w-2 h-2 rounded-full"
                      style={{
                        backgroundColor: 'var(--kk-accent)',
                        boxShadow: '0 0 0 2px var(--kk-surface)',
                      }}
                    />
                  )}
                </span>
                <span
                  className="kk-dock-label text-xs font-semibold tracking-tight leading-none"
                  data-active={active ? 'true' : 'false'}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Split shape-morphing pills: Home (left) + Search Bar (right) */}
      <div
        data-testid="mobile-nav-split"
        data-split={isSplit ? 'true' : 'false'}
        className="absolute inset-x-4 bottom-0 flex items-center justify-between gap-3"
        aria-hidden={!isSplit}
        style={{
          pointerEvents: isSplit ? 'auto' : 'none',
        }}
      >
        <button
          type="button"
          tabIndex={isSplit ? 0 : -1}
          aria-label="Home"
          onClick={() => {
            playClickTick();
            onSelect('catalog');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="h-12 w-12 shrink-0 rounded-full inline-flex items-center justify-center kk-glass-dock cursor-pointer active:scale-90"
          style={{
            background: 'var(--kk-primary-grad)',
            color: 'var(--kk-primary-contrast)',
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow-dock)',
            opacity: isSplit ? 1 : 0,
            transform: isSplit
              ? 'translateX(0) scale(1)'
              : 'translateX(68px) scale(0.75)',
            transition:
              'transform 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <Home size={20} strokeWidth={2.2} aria-hidden="true" />
        </button>

        <button
          type="button"
          tabIndex={isSplit ? 0 : -1}
          aria-label="Search items"
          onClick={() => {
            playClickTick();
            onSelect('search');
          }}
          className="h-12 w-12 shrink-0 rounded-full inline-flex items-center justify-center kk-glass-dock cursor-pointer active:scale-90"
          style={{
            color: 'var(--kk-primary)',
            border: '1px solid var(--kk-border)',
            boxShadow: 'var(--kk-shadow-dock)',
            opacity: isSplit ? 1 : 0,
            transform: isSplit
              ? 'translateX(0) scale(1)'
              : 'translateX(-68px) scale(0.75)',
            transition:
              'transform 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <Search size={20} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
