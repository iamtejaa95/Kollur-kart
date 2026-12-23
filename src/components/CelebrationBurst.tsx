import { useEffect, useState } from 'react';

const PARTICLES = Array.from({ length: 18 }, (_, i) => {
  const angle = (i / 18) * Math.PI * 2;
  const dist = 70 + (i % 4) * 32;
  const tx = Math.round(Math.cos(angle) * dist);
  const ty = Math.round(Math.sin(angle) * dist - 40);
  const rot = (i % 2 === 0 ? 1 : -1) * (160 + (i % 5) * 45);
  const colors = ['#4E311F', '#8B5A2B', '#C89462', '#2F6A45', '#D97706', '#FCF9F2'];
  return {
    id: i,
    tx,
    ty,
    rot,
    color: colors[i % colors.length],
    size: i % 3 === 0 ? 9 : 6,
    delay: (i % 4) * 28,
  };
});

/**
 * Lightweight zero-dependency celebration burst shown only in the full-page
 * Checkout flow (free delivery unlocked / coupon applied / order placed).
 */
export function CelebrationBurst({ activeKey }: { activeKey: number }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (activeKey <= 0) return;
    setVisible(true);
    const id = window.setTimeout(() => setVisible(false), 1050);
    return () => window.clearTimeout(id);
  }, [activeKey]);

  if (!visible) return null;

  return (
    <div
      key={activeKey}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center overflow-hidden"
    >
      <div className="relative w-1 h-1">
        {PARTICLES.map((p) => (
          <span
            key={p.id}
            className="kk-confetti-dot absolute rounded-full"
            style={{
              width: p.size,
              height: p.size,
              backgroundColor: p.color,
              animationDelay: `${p.delay}ms`,
              ['--tx' as string]: `${p.tx}px`,
              ['--ty' as string]: `${p.ty}px`,
              ['--rot' as string]: `${p.rot}deg`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
