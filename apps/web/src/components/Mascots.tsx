// Lightweight, theme-aware animated SVG mascots using CSS keyframes
import type { CSSProperties } from 'react';

interface BriefingMascotProps {
  period: 'morning' | 'afternoon' | 'evening';
  size?: number;
}

export function BriefingMascot({ period, size = 56 }: BriefingMascotProps) {
  const badgeColor =
    period === 'morning' ? 'var(--amber)' : period === 'afternoon' ? 'var(--indigo)' : 'var(--violet)';

  return (
    <div
      className="mascot-wrap mascot-briefing"
      style={{ width: size, height: size, flexShrink: 0 }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 72 72" width={size} height={size} fill="none">
        <circle cx="36" cy="38" r="28" fill="var(--indigo-subtle)" />
        <g className="mascot-float">
          <circle cx="56" cy="14" r="7" fill={badgeColor} opacity="0.22" />
          <circle cx="56" cy="14" r="4" fill={badgeColor} />
        </g>
        <g className="mascot-wave" style={{ transformOrigin: '16px 40px' }}>
          <path
            d="M16 41C11 37 9 30 13 27C16 25 19 30 21 35"
            stroke="var(--indigo)"
            strokeWidth="4"
            strokeLinecap="round"
            fill="var(--bg-card)"
          />
        </g>
        <rect
          x="18"
          y="18"
          width="36"
          height="38"
          rx="16"
          fill="var(--bg-card)"
          stroke="var(--indigo)"
          strokeWidth="2.4"
        />
        <line x1="36" y1="18" x2="36" y2="11" stroke="var(--indigo)" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="36" cy="9.5" r="3" fill="var(--emerald)" />
        <g className="mascot-blink" style={{ transformOrigin: '36px 34px' }}>
          <circle cx="29" cy="34" r="2.6" fill="var(--text-primary)" />
          <circle cx="43" cy="34" r="2.6" fill="var(--text-primary)" />
        </g>
        <circle cx="24" cy="39" r="2.5" fill="var(--rose)" opacity="0.25" />
        <circle cx="48" cy="39" r="2.5" fill="var(--rose)" opacity="0.25" />
        <path
          d="M31 41.5C33 44.5 39 44.5 41 41.5"
          stroke="var(--text-primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export type SpurMood = 'idle' | 'running' | 'celebrating';

interface SpurMascotProps {
  mood: SpurMood;
  size?: number;
  style?: CSSProperties;
}

/**
 * Expressive Spur bot:
 * - idle: lively floating + blinking
 * - running: tilts & bounces while thinking/generating
 * - celebrating: celebratory nod + emerald checkmark badge on commitment execution
 */
export function SpurMascot({ mood, size = 48, style }: SpurMascotProps) {
  const animClass =
    mood === 'running'
      ? 'mascot-tilt-think'
      : mood === 'celebrating'
        ? 'mascot-celebrate'
        : 'mascot-float';

  const ringStroke =
    mood === 'celebrating' ? 'var(--emerald)' : mood === 'running' ? 'var(--amber)' : 'var(--indigo)';

  return (
    <div
      className={`mascot-wrap ${animClass}`}
      style={{ width: size, height: size, flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" width={size} height={size} fill="none">
        <circle cx="32" cy="34" r="24" fill="var(--indigo-subtle)" />
        <rect
          x="14"
          y="16"
          width="36"
          height="34"
          rx="14"
          fill="var(--bg-card)"
          stroke={ringStroke}
          strokeWidth="2.4"
        />
        <path d="M22 16L18 9L27 14" fill="var(--bg-card)" stroke={ringStroke} strokeWidth="2" strokeLinejoin="round" />
        <path d="M42 16L46 9L37 14" fill="var(--bg-card)" stroke={ringStroke} strokeWidth="2" strokeLinejoin="round" />

        {mood === 'celebrating' ? (
          <>
            <path d="M23 32C24.5 29.5 27.5 29.5 29 32" stroke="var(--text-primary)" strokeWidth="2.3" strokeLinecap="round" />
            <path d="M35 32C36.5 29.5 39.5 29.5 41 32" stroke="var(--text-primary)" strokeWidth="2.3" strokeLinecap="round" />
          </>
        ) : (
          <g className="mascot-blink" style={{ transformOrigin: '32px 32px' }}>
            <circle cx="26" cy="31.5" r={mood === 'running' ? 2.8 : 2.4} fill="var(--text-primary)" />
            <circle cx="38" cy="31.5" r={mood === 'running' ? 2.8 : 2.4} fill="var(--text-primary)" />
          </g>
        )}

        {mood === 'running' ? (
          <ellipse cx="32" cy="39" rx="3" ry="3.4" fill="var(--amber)" opacity="0.85" />
        ) : (
          <path
            d="M27 38.5C29.5 41.5 34.5 41.5 37 38.5"
            stroke="var(--text-primary)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        )}

        {mood === 'celebrating' && (
          <g>
            <circle cx="50" cy="14" r="9" fill="var(--emerald)" />
            <path
              d="M46 14L49 17L54.5 11"
              stroke="#ffffff"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * Animated calendar character for empty Active Meeting Context & Today's Schedule.
 */
export function CalendarMascot({ size = 76 }: { size?: number }) {
  return (
    <div className="mascot-wrap mascot-float" style={{ width: size, height: size, margin: '0 auto' }} aria-hidden="true">
      <svg viewBox="0 0 88 88" width={size} height={size} fill="none">
        <circle cx="44" cy="46" r="34" fill="var(--indigo-subtle)" />
        {/* Calendar body */}
        <rect x="20" y="22" width="48" height="46" rx="12" fill="var(--bg-card)" stroke="var(--indigo)" strokeWidth="2.4" />
        <path d="M20 34H68" stroke="var(--indigo)" strokeWidth="2.2" />
        {/* Binding rings */}
        <rect x="30" y="16" width="5" height="11" rx="2.5" fill="var(--indigo)" />
        <rect x="53" y="16" width="5" height="11" rx="2.5" fill="var(--indigo)" />
        {/* Blinking eyes */}
        <g className="mascot-blink" style={{ transformOrigin: '44px 47px' }}>
          <circle cx="36" cy="47" r="2.6" fill="var(--text-primary)" />
          <circle cx="52" cy="47" r="2.6" fill="var(--text-primary)" />
        </g>
        <path d="M39 55C41.5 57.5 46.5 57.5 49 55" stroke="var(--text-primary)" strokeWidth="2.2" strokeLinecap="round" />
        {/* Floating spark */}
        <g className="mascot-wave" style={{ transformOrigin: '70px 20px' }}>
          <circle cx="70" cy="20" r="6" fill="var(--amber)" opacity="0.22" />
          <circle cx="70" cy="20" r="3" fill="var(--amber)" />
        </g>
      </svg>
    </div>
  );
}

/**
 * Celebratory "All Caught Up" mascot with sparkle & animated checkmark.
 */
export function CaughtUpMascot({ size = 78 }: { size?: number }) {
  return (
    <div className="mascot-wrap mascot-celebrate" style={{ width: size, height: size, margin: '0 auto' }} aria-hidden="true">
      <svg viewBox="0 0 88 88" width={size} height={size} fill="none">
        <circle cx="44" cy="46" r="34" fill="var(--emerald-subtle)" />
        <circle cx="44" cy="46" r="24" fill="var(--bg-card)" stroke="var(--emerald)" strokeWidth="2.5" />
        {/* Happy eyes */}
        <path d="M34 44C35.5 41.5 38.5 41.5 40 44" stroke="var(--text-primary)" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M48 44C49.5 41.5 52.5 41.5 54 44" stroke="var(--text-primary)" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M39 51C42 54 46 54 49 51" stroke="var(--emerald)" strokeWidth="2.4" strokeLinecap="round" />
        {/* Sparkles */}
        <g className="mascot-float">
          <path d="M68 18L69.5 22.5L74 24L69.5 25.5L68 30L66.5 25.5L62 24L66.5 22.5Z" fill="var(--amber)" />
          <circle cx="19" cy="26" r="3.2" fill="var(--indigo)" opacity="0.7" />
        </g>
        {/* Check badge */}
        <circle cx="64" cy="62" r="10" fill="var(--emerald)" />
        <path d="M59.5 62L62.5 65L68.5 59" stroke="#ffffff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export type QuizCoachMood = 'idle' | 'curious' | 'correct' | 'oops' | 'speaking';

/**
 * Animated Meeting Quiz & Real-Time Simulator Coach Character.
 * Theme-aware SVG character reacting to quiz answers, roleplay speech, and prep progress.
 */
export function QuizCoachMascot({ mood, size = 64 }: { mood: QuizCoachMood; size?: number }) {
  const animClass =
    mood === 'correct'
      ? 'mascot-celebrate'
      : mood === 'curious'
        ? 'mascot-tilt-think'
        : mood === 'speaking'
          ? 'mascot-bounce'
          : mood === 'oops'
            ? 'mascot-wobble'
            : 'mascot-float';

  const ringColor =
    mood === 'correct'
      ? 'var(--emerald)'
      : mood === 'oops'
        ? 'var(--amber)'
        : mood === 'speaking'
          ? 'var(--violet)'
          : 'var(--indigo)';

  return (
    <div className={`mascot-wrap ${animClass}`} style={{ width: size, height: size, flexShrink: 0 }} aria-hidden="true">
      <svg viewBox="0 0 80 80" width={size} height={size} fill="none">
        <circle cx="40" cy="42" r="31" fill="var(--indigo-subtle)" />
        {/* Coach headset arc */}
        <path
          d="M17 40C17 25 27 16 40 16C53 16 63 25 63 40"
          stroke={ringColor}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <rect x="13" y="34" width="6" height="12" rx="3" fill={ringColor} />
        <rect x="61" y="34" width="6" height="12" rx="3" fill={ringColor} />
        {/* Mic boom */}
        <path d="M16 45C18 52 24 55 31 55" stroke={ringColor} strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="32" cy="55" r="2.6" fill={ringColor} />

        {/* Head pill */}
        <rect
          x="20"
          y="22"
          width="40"
          height="38"
          rx="16"
          fill="var(--bg-card)"
          stroke={ringColor}
          strokeWidth="2.5"
        />

        {/* Eyes */}
        {mood === 'correct' ? (
          <>
            <path d="M29 38C30.8 35.2 34.2 35.2 36 38" stroke="var(--text-primary)" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M44 38C45.8 35.2 49.2 35.2 51 38" stroke="var(--text-primary)" strokeWidth="2.4" strokeLinecap="round" />
          </>
        ) : mood === 'oops' ? (
          <>
            <circle cx="32.5" cy="38" r="2.5" fill="var(--text-primary)" />
            <path d="M44 36L50 40M50 36L44 40" stroke="var(--amber)" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <g className="mascot-blink" style={{ transformOrigin: '40px 38px' }}>
            <circle cx="32.5" cy="38" r={mood === 'curious' ? 3 : 2.6} fill="var(--text-primary)" />
            <circle cx="47.5" cy="38" r={mood === 'curious' ? 3 : 2.6} fill="var(--text-primary)" />
          </g>
        )}

        {/* Expression mouth */}
        {mood === 'speaking' ? (
          <ellipse cx="40" cy="47" rx="4.2" ry="3.6" fill={ringColor} opacity="0.85" />
        ) : mood === 'oops' ? (
          <path d="M35 49C37.5 46.5 42.5 46.5 45 49" stroke="var(--amber)" strokeWidth="2.2" strokeLinecap="round" />
        ) : (
          <path d="M34 46.5C37 50 43 50 46 46.5" stroke="var(--text-primary)" strokeWidth="2.3" strokeLinecap="round" />
        )}

        {/* Correct sparkles or speaking sound waves */}
        {mood === 'correct' && (
          <g>
            <circle cx="63" cy="18" r="9" fill="var(--emerald)" />
            <path d="M59 18L62 21L67.5 15" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M16 18L17.5 21.5L21 23L17.5 24.5L16 28L14.5 24.5L11 23L14.5 21.5Z" fill="var(--amber)" />
          </g>
        )}
        {mood === 'speaking' && (
          <g>
            <path d="M69 27C72 31 72 37 69 41" stroke="var(--violet)" strokeWidth="2.2" strokeLinecap="round" />
            <path d="M73 23C77 29 77 39 73 45" stroke="var(--violet)" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * Hero Advisor Hologram character with orbiting data nodes for the Dashboard Hero banner.
 */
export function HeroAdvisorMascot({ size = 84 }: { size?: number }) {
  return (
    <div className="mascot-wrap mascot-float" style={{ width: size, height: size, flexShrink: 0 }} aria-hidden="true">
      <svg viewBox="0 0 96 96" width={size} height={size} fill="none">
        {/* Orbiting rings */}
        <circle cx="48" cy="48" r="38" stroke="var(--indigo)" strokeOpacity="0.2" strokeWidth="1.5" strokeDasharray="4 5" />
        <g className="buddy-orbit" style={{ transformOrigin: '48px 48px' }}>
          <circle cx="48" cy="10" r="4" fill="var(--emerald)" />
          <circle cx="84" cy="54" r="3.2" fill="var(--amber)" />
        </g>
        {/* Main shield/bot silhouette */}
        <rect x="26" y="25" width="44" height="46" rx="18" fill="var(--bg-card)" stroke="var(--indigo)" strokeWidth="2.5" />
        {/* Eyes */}
        <g className="mascot-blink" style={{ transformOrigin: '48px 46px' }}>
          <circle cx="39" cy="45" r="3" fill="var(--text-primary)" />
          <circle cx="57" cy="45" r="3" fill="var(--text-primary)" />
        </g>
        <path d="M41 55C44.5 58.5 51.5 58.5 55 55" stroke="var(--indigo)" strokeWidth="2.4" strokeLinecap="round" />
        {/* Floating sparkle star */}
        <path d="M73 19L74.5 23L78.5 24.5L74.5 26L73 30L71.5 26L67.5 24.5L71.5 23Z" fill="var(--indigo)" />
      </svg>
    </div>
  );
}

interface EmptyStateMascotProps {
  variant?: 'empty' | 'search' | 'syncing';
  size?: number;
}

export function EmptyStateMascot({ variant = 'empty', size = 84 }: EmptyStateMascotProps) {
  return (
    <div
      className={`mascot-wrap ${variant === 'syncing' ? 'mascot-bounce' : 'mascot-float'}`}
      style={{ width: size, height: size, margin: '0 auto' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 96 96" width={size} height={size} fill="none">
        <circle cx="48" cy="52" r="36" fill="var(--indigo-subtle)" />
        <rect
          x="24"
          y="24"
          width="48"
          height="52"
          rx="16"
          fill="var(--bg-card)"
          stroke="var(--border-strong)"
          strokeWidth="2.2"
        />
        <g className="mascot-blink" style={{ transformOrigin: '48px 46px' }}>
          <circle cx="39" cy="46" r="2.8" fill="var(--text-primary)" />
          <circle cx="57" cy="46" r="2.8" fill="var(--text-primary)" />
        </g>
        {variant === 'search' ? (
          <>
            <path d="M43 56H53" stroke="var(--text-secondary)" strokeWidth="2.2" strokeLinecap="round" />
            <g className="mascot-wave" style={{ transformOrigin: '68px 66px' }}>
              <circle cx="67" cy="61" r="8" fill="var(--bg-surface)" stroke="var(--indigo)" strokeWidth="2.4" />
              <line x1="73" y1="67" x2="80" y2="74" stroke="var(--indigo)" strokeWidth="2.8" strokeLinecap="round" />
            </g>
          </>
        ) : variant === 'syncing' ? (
          <>
            <path d="M42 56C45 59 51 59 54 56" stroke="var(--emerald)" strokeWidth="2.2" strokeLinecap="round" />
            <g className="mascot-spin" style={{ transformOrigin: '72px 26px' }}>
              <circle cx="72" cy="26" r="9" fill="var(--bg-card)" stroke="var(--indigo)" strokeWidth="2" />
              <path d="M68 26A4 4 0 0 1 75 23" stroke="var(--indigo)" strokeWidth="2" strokeLinecap="round" />
            </g>
          </>
        ) : (
          <>
            <path d="M42 56C45 58.5 51 58.5 54 56" stroke="var(--text-primary)" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="71" cy="24" r="5" fill="var(--amber)" opacity="0.85" />
          </>
        )}
      </svg>
    </div>
  );
}
