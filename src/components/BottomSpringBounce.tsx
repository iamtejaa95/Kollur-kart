import { useEffect, useRef, useState, type ReactNode } from 'react';

interface BottomSpringBounceProps {
  children: ReactNode;
}

/**
 * Native-app bottom elastic spring rebounce wrapper.
 * When a user pulls or scrolls past the end of the page, content gives slightly
 * with smooth logarithmic resistance and springs back on release.
 */
export function BottomSpringBounce({ children }: BottomSpringBounceProps) {
  const [offsetY, setOffsetY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const atBottomOnStartRef = useRef(false);
  const wheelAccumRef = useRef(0);
  const wheelTimerRef = useRef<number | null>(null);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      reducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    const isAtBottom = () => {
      const scrollBottom = window.scrollY + window.innerHeight;
      return scrollBottom >= document.documentElement.scrollHeight - 4;
    };

    const easeOverscroll = (rawPx: number) => {
      if (rawPx <= 0) return 0;
      // Logarithmic rubber-band resistance capped around 68px
      return Math.round(Math.tanh(rawPx / 210) * 68);
    };

    const handleWheel = (e: WheelEvent) => {
      if (reducedMotionRef.current) return;
      if (e.deltaY > 0 && isAtBottom()) {
        wheelAccumRef.current = Math.min(260, wheelAccumRef.current + e.deltaY * 0.65);
        setDragging(false);
        setOffsetY(-easeOverscroll(wheelAccumRef.current));
        if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
        wheelTimerRef.current = window.setTimeout(() => {
          wheelAccumRef.current = 0;
          setOffsetY(0);
        }, 120);
      } else if (e.deltaY < 0 && wheelAccumRef.current > 0) {
        wheelAccumRef.current = 0;
        setOffsetY(0);
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: true });
    return () => {
      window.removeEventListener('wheel', handleWheel);
      if (wheelTimerRef.current) window.clearTimeout(wheelTimerRef.current);
    };
  }, []);

  const isAtBottom = () => {
    const scrollBottom = window.scrollY + window.innerHeight;
    return scrollBottom >= document.documentElement.scrollHeight - 4;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (reducedMotionRef.current) return;
    if (isAtBottom()) {
      atBottomOnStartRef.current = true;
      startYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      atBottomOnStartRef.current = false;
      startYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (reducedMotionRef.current || startYRef.current === null) return;
    if (!atBottomOnStartRef.current) {
      if (isAtBottom()) {
        atBottomOnStartRef.current = true;
        startYRef.current = e.touches[0]?.clientY ?? null;
      }
      return;
    }
    const y = e.touches[0]?.clientY ?? startYRef.current;
    const pullUp = startYRef.current - y;
    if (pullUp > 4 && isAtBottom()) {
      setDragging(true);
      const eased = Math.round(Math.tanh(pullUp / 220) * 68);
      setOffsetY(-eased);
    } else if (pullUp <= 0 && offsetY !== 0) {
      setDragging(false);
      setOffsetY(0);
    }
  };

  const handleTouchEnd = () => {
    startYRef.current = null;
    atBottomOnStartRef.current = false;
    setDragging(false);
    setOffsetY(0);
  };

  return (
    <div
      data-testid="bottom-spring-wrapper"
      className="flex-1 flex flex-col"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      style={{
        transform: offsetY !== 0 ? `translate3d(0, ${offsetY}px, 0)` : 'translate3d(0, 0, 0)',
        transition: dragging
          ? 'none'
          : 'transform 540ms cubic-bezier(0.22, 1.42, 0.36, 1)',
        willChange: offsetY !== 0 ? 'transform' : 'auto',
      }}
    >
      {children}
    </div>
  );
}
