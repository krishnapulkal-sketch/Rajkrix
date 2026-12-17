import type { ReactNode } from 'react';
import { EntityText } from './EntityText';
import { AlertTriangleIcon, PinIcon } from './Icons';

interface RichMessageProps {
  content: string;
  onPin?: (snippet: string) => void;
  pinnedSet?: Set<string>;
}

const STATUS_PILLS: { pattern: RegExp; className: string }[] = [
  { pattern: /\b(Completed\s*&\s*Verified)\b/gi, className: 'status-pill status-pill-emerald' },
  { pattern: /\b(In Progress)\b/gi, className: 'status-pill status-pill-amber' },
  { pattern: /\b(Circulated to Legal)\b/gi, className: 'status-pill status-pill-indigo' },
];

/**
 * Renders inline status pills and entity hover cards inside a plain text token.
 */
function renderInlineStatusAndEntities(raw: string, keyPrefix: string): ReactNode[] {
  const combined = new RegExp(
    `(${STATUS_PILLS.map(s => s.pattern.source).join('|')})`,
    'gi'
  );
  const parts = raw.split(combined).filter(p => p !== undefined && p !== '');
  const nodes: ReactNode[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const matchedPill = STATUS_PILLS.find(sp => {
      sp.pattern.lastIndex = 0;
      return sp.pattern.test(part);
    });
    if (matchedPill) {
      nodes.push(
        <span key={`${keyPrefix}-pill-${i}`} className={matchedPill.className}>
          {part}
        </span>
      );
    } else {
      nodes.push(<EntityText key={`${keyPrefix}-ent-${i}`} text={part} />);
    }
  }
  return nodes;
}

/**
 * Renders **bold** markdown segments cleanly without literal asterisks,
 * plus status pills and entity highlights.
 */
function renderFormattedLine(line: string, lineIdx: number): ReactNode[] {
  const boldParts = line.split(/(\*\*[^*]+\*\*)/g);
  const nodes: ReactNode[] = [];

  for (let i = 0; i < boldParts.length; i++) {
    const seg = boldParts[i];
    if (!seg) continue;
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      const inner = seg.slice(2, -2);
      nodes.push(
        <strong key={`b-${lineIdx}-${i}`} style={{ fontWeight: 700 }}>
          {renderInlineStatusAndEntities(inner, `bi-${lineIdx}-${i}`)}
        </strong>
      );
    } else {
      nodes.push(...renderInlineStatusAndEntities(seg, `t-${lineIdx}-${i}`));
    }
  }
  return nodes;
}

/**
 * Structured Spur message renderer:
 * - Converts **bold** markdown to styled strong elements
 * - Turns status keywords into colored pills
 * - Wraps Unresolved Blocker lines in an amber alert callout box
 * - Exposes hover Pin button to pin insights directly into Active Meeting Context
 */
export function RichMessage({ content, onPin, pinnedSet }: RichMessageProps) {
  const lines = content.split('\n');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} style={{ height: 4 }} />;
        }

        const isBlocker = /unresolved blocker/i.test(line);
        const isInsightPinnable =
          Boolean(onPin) &&
          (isBlocker || /^\d+\.\s/.test(line) || line.startsWith('**'));
        const cleanPinText = line.replace(/\*\*/g, '');
        const isPinned = pinnedSet?.has(cleanPinText);

        if (isBlocker) {
          return (
            <div key={idx} className="callout-amber group-pin-row">
              <span style={{ color: 'var(--amber)', marginTop: 2, flexShrink: 0 }}>
                <AlertTriangleIcon size={15} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>{renderFormattedLine(line, idx)}</div>
              {onPin && (
                <button
                  type="button"
                  className={`pin-inline-btn ${isPinned ? 'pinned' : ''}`}
                  onClick={() => onPin(cleanPinText)}
                  title={isPinned ? 'Pinned to Meeting Context' : 'Pin blocker to Active Meeting Context'}
                >
                  <PinIcon size={12} />
                </button>
              )}
            </div>
          );
        }

        return (
          <div key={idx} className="group-pin-row" style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
            <div style={{ flex: 1, minWidth: 0 }}>{renderFormattedLine(line, idx)}</div>
            {isInsightPinnable && onPin && (
              <button
                type="button"
                className={`pin-inline-btn ${isPinned ? 'pinned' : ''}`}
                onClick={() => onPin(cleanPinText)}
                title={isPinned ? 'Pinned to Meeting Context' : 'Pin takeaway to Active Meeting Context'}
              >
                <PinIcon size={12} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

