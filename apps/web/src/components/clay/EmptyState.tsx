import type { ReactNode } from 'react';
import { ExecDuo, type DuoPose } from '../ExecDuo';

interface EmptyStateProps {
  pose?: DuoPose;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ pose = 'briefing', title, description, action }: EmptyStateProps) {
  return (
    <div className="empty-state">
      <ExecDuo pose={pose} size={136} />
      <div className="empty-title">{title}</div>
      <div style={{ maxWidth: 420, fontSize: 14, color: 'var(--text-secondary)' }}>{description}</div>
      {action}
    </div>
  );
}

