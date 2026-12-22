import { useRef, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { playClickTick } from '../lib/audio';

interface PullToRefreshProps {
  onRefresh: () => Promise<void>;
  children: ReactNode;
}

const PULL_THRESHOLD = 68;
const MAX_PULL = 110;

/**
 * Smooth iOS-style elastic pull-to-refresh wrapper for mobile touch devices.
 */
export function PullToRefresh({ onRefresh, children }: PullToRefreshProps) {
  const [pullDist, setPullDist] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (refreshing || window.scrollY > 4) return;
    startYRef.current = e.touches[0]?.clientY ?? null;
    pullingRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (refreshing || startYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? 0;
    const delta = currentY - startYRef.current;
    if (delta > 6 && window.scrollY <= 2) {
      pullingRef.current = true;
      // Elastic resistance curve like iOS UIScrollView
      const eased = Math.min(MAX_PULL, Math.round(delta * 0.48));
      setPullDist(eased);
    } else if (delta <= 0 && pullingRef.current) {
      setPullDist(0);
    }
  };

  const finishPull = async () => {
    const shouldRefresh = pullingRef.current && pullDist >= PULL_THRESHOLD;
    startYRef.current = null;
    pullingRef.current = false;
    if (!shouldRefresh) {
      setPullDist(0);
      return;
    }
    playClickTick();
    setRefreshing(true);
    setPullDist(52);
    try {
      await Promise.all([
        onRefresh(),
        new Promise((resolve) => window.setTimeout(resolve, 650)),
      ]);
    } finally {
      setRefreshing(false);
      setPullDist(0);
    }
  };

  const progress = Math.min(1, pullDist / PULL_THRESHOLD);

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void finishPull()}
      onTouchCancel={() => {
        startYRef.current = null;
        pullingRef.current = false;
        setPullDist(0);
      }}
      className="relative"
    >
      <div
        aria-hidden={pullDist === 0 && !refreshing}
        className="flex items-center justify-center overflow-hidden pointer-events-none"
        style={{
          height: `${pullDist}px`,
          transition: pullingRef.current ? 'none' : 'height 280ms cubic-bezier(0.32, 0.72, 0, 1)',
        }}
      >
        <div
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold"
          style={{
            backgroundColor: 'var(--kk-surface)',
            border: '1px solid var(--kk-border)',
            color: 'var(--kk-primary)',
            opacity: Math.max(0.2, progress),
            transform: `scale(${0.86 + progress * 0.14})`,
          }}
        >
          <RefreshCw
            size={14}
            className={refreshing ? 'animate-spin' : ''}
            style={{
              transform: refreshing ? undefined : `rotate(${Math.round(progress * 270)}deg)`,
            }}
            aria-hidden="true"
          />
          <span>
            {refreshing
              ? 'Refreshing...'
              : progress >= 1
                ? 'Release to refresh'
                : 'Pull to refresh'}
          </span>
        </div>
      </div>

      {children}
    </div>
  );
}
