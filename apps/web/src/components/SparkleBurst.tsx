import { useEffect, useState, type CSSProperties } from 'react';

interface BurstProps {
  triggerKey: number;
  origin?: 'center' | 'right';
}

const PARTICLES = [
  { dx: -54, dy: -46, color: 'var(--indigo)', shape: 'circle', delay: 0 },
  { dx: 52, dy: -42, color: 'var(--emerald)', shape: 'star', delay: 25 },
  { dx: -68, dy: 6, color: 'var(--amber)', shape: 'star', delay: 40 },
  { dx: 66, dy: 12, color: 'var(--violet)', shape: 'diamond', delay: 15 },
  { dx: -28, dy: -66, color: 'var(--rose)', shape: 'circle', delay: 30 },
  { dx: 26, dy: -64, color: 'var(--sky)', shape: 'diamond', delay: 10 },
  { dx: -36, dy: 42, color: 'var(--emerald)', shape: 'circle', delay: 45 },
  { dx: 38, dy: 40, color: 'var(--amber)', shape: 'star', delay: 20 },
  { dx: 0, dy: -74, color: 'var(--indigo)', shape: 'star', delay: 5 },
  { dx: -76, dy: -22, color: 'var(--sky)', shape: 'diamond', delay: 35 },
  { dx: 76, dy: -18, color: 'var(--rose)', shape: 'circle', delay: 28 },
];

/**
 * Lightweight SVG confetti & sparkle burst triggered whenever triggerKey increments.
 */
export function SparkleBurst({ triggerKey, origin = 'center' }: BurstProps) {
  const [activeKey, setActiveKey] = useState(0);

  useEffect(() => {
    if (triggerKey <= 0) return;
    setActiveKey(triggerKey);
    const id = window.setTimeout(() => setActiveKey(0), 850);
    return () => window.clearTimeout(id);
  }, [triggerKey]);

  if (!activeKey) return null;

  return (
    <div
      key={activeKey}
      className="sparkle-burst-layer"
      style={{ left: origin === 'right' ? '80%' : '50%' }}
      aria-hidden="true"
    >
      {PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className={`sparkle-particle shape-${p.shape}`}
          style={
            {
              '--dx': `${p.dx}px`,
              '--dy': `${p.dy}px`,
              '--delay': `${p.delay}ms`,
              '--p-color': p.color,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
