import type { FC } from 'react';

export type DuoPose =
  | 'briefing'
  | 'spur'
  | 'dashboard'
  | 'reminders'
  | 'contacts'
  | 'integrations'
  | 'settings'
  | 'success';

interface ExecDuoProps {
  pose: DuoPose;
  size?: number;
  className?: string;
}

/**
 * Animated ExecDuo character pair with smooth entrance, gentle float
 * (celebratory bounce/tilt on "success"), hover lift, and soft indigo glow.
 */
export const ExecDuo: FC<ExecDuoProps> = ({
  pose,
  size = 150,
  className = '',
}) => {
  const isSuccess = pose === 'success';

  return (
    <div
      className={`exec-duo-wrap ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Subtle theme-aware indigo ambient glow */}
      <div className="exec-duo-glow" aria-hidden="true" />

      <img
        src={`/characters/${pose}.png`}
        alt={`${pose} executive assistants`}
        draggable={false}
        className={`exec-duo-img ${isSuccess ? 'is-success' : 'is-floating'}`}
      />
    </div>
  );
};

