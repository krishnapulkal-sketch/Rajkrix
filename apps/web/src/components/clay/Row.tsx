import type { CSSProperties, ReactNode } from 'react';

interface RowProps {
  children: ReactNode;
  selected?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
}

export function Row({ children, selected = false, className = '', style, onClick }: RowProps) {
  return (
    <div
      className={`clay-row ${selected ? 'selected' : ''} ${className}`.trim()}
      style={style}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

