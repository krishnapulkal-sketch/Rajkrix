import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  children: ReactNode;
}

export function Chip({ active = false, className = '', type = 'button', children, ...rest }: ChipProps) {
  return (
    <button
      type={type}
      className={`chip ${active ? 'active' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

