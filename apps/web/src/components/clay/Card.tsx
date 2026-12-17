import type { CSSProperties, ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  interactive?: boolean;
  well?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
}

export function Card({
  children,
  interactive = false,
  well = false,
  className = '',
  style,
  onClick,
}: CardProps) {
  const baseClass = well
    ? 'clay-well'
    : interactive || onClick
      ? 'clay-card clay-card-interactive'
      : 'clay-card';
  return (
    <div
      className={`${baseClass} ${className}`.trim()}
      style={style}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      {children}
    </div>
  );
}

