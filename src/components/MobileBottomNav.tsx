import { Clock, Home, Map, Search } from 'lucide-react';
import { playClickTick } from '../lib/audio';
import type { Dictionary } from '../lib/i18n';

export type MobileNavTab = 'catalog' | 'search' | 'map' | 'orders';

interface MobileBottomNavProps {
  activeTab: MobileNavTab;
  dict: Dictionary;
  hasActiveOrder?: boolean;
  onSelect: (tab: MobileNavTab) => void;
}

/**
 * Floating iPhone-style capsule dock with smooth short-to-long pill morphing.
 * Active tab smoothly expands into a botanical-green pill showing icon + label,
 * while inactive tabs rest as compact icon pills. Search sits right beside Home
 * so residents can search from anywhere.
 */
export function MobileBottomNav({
  activeTab,
  dict,
  hasActiveOrder = false,
  onSelect,
}: MobileBottomNavProps) {
  const items: { id: MobileNavTab; label: string; icon: typeof Home }[] = [
    { id: 'catalog', label: 'Home', icon: Home },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'map', label: dict.navMap, icon: Map },
    { id: 'orders', label: dict.navOrders, icon: Clock },
  ];

  return (
    <div
      className="fixed inset-x-0 z-40 px-4 flex justify-center pointer-events-none md:hidden"
      style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <nav
        aria-label="Mobile navigation"
        className="pointer-events-auto inline-flex items-center gap-1.5 p-1.5 rounded-full kk-glass-dock"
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
              data-active={active ? 'true' : 'false'}
              data-tab={item.id}
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                playClickTick();
                onSelect(item.id);
              }}
              aria-label={item.label}
              className="kk-dock-pill relative h-11 inline-flex items-center justify-center rounded-full cursor-pointer select-none overflow-hidden whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--kk-primary)' : 'transparent',
                color: active ? 'var(--kk-primary-contrast)' : 'var(--kk-ink-muted)',
                paddingInline: active ? '18px' : '12px',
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
  );
}
