import { useEffect, useState, type CSSProperties, type FC } from 'react';

export interface ExecWalkerProps {
  size?: number;
  fps?: number;
  className?: string;
  style?: CSSProperties;
  interactive?: boolean;
  onClick?: () => void;
  title?: string;
}

export const ExecWalker: FC<ExecWalkerProps> = ({
  size = 96,
  fps = 10,
  className = '',
  style,
  interactive = true,
  onClick,
  title,
}) => {
  const cols = 5;
  const rows = 3;
  const totalFrames = cols * rows;
  const [frame, setFrame] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [hopped, setHopped] = useState(false);

  const effectiveFps = hovered && interactive ? Math.min(20, Math.round(fps * 1.45)) : fps;

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const id = window.setInterval(() => {
      setFrame(prev => (prev + 1) % totalFrames);
    }, 1000 / Math.max(1, effectiveFps));
    return () => window.clearInterval(id);
  }, [effectiveFps, totalFrames]);

  const col = frame % cols;
  const row = Math.floor(frame / cols);

  const handleClick = () => {
    if (interactive) {
      setHopped(true);
      window.setTimeout(() => setHopped(false), 520);
    }
    onClick?.();
  };

  return (
    <div
      className={`exec-walker-shell ${hopped ? 'is-hopping' : ''} ${interactive ? 'is-interactive' : ''} ${className}`}
      style={{ width: size, height: size, ...style }}
      onMouseEnter={() => interactive && setHovered(true)}
      onMouseLeave={() => interactive && setHovered(false)}
      onClick={interactive || onClick ? handleClick : undefined}
      title={title}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleClick();
              }
            }
          : undefined
      }
    >
      <div
        className="exec-walker-sprite"
        style={{
          width: '100%',
          height: '100%',
          backgroundImage: "url('/exec-sprite.png')",
          backgroundSize: `${cols * 100}% ${rows * 100}%`,
          backgroundPosition: `${(col / (cols - 1)) * 100}% ${(row / (rows - 1)) * 100}%`,
          backgroundRepeat: 'no-repeat',
        }}
      />
    </div>
  );
};

