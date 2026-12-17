import { useEffect, useMemo, useRef, useState } from 'react';
import { commitmentsApi, contactsApi } from '../api';
import type { Contact } from '../api';
import { useApp } from '../store';

export interface EntityRecord {
  id: string;
  name: string;
  role_title?: string;
  organization?: string;
  email?: string;
  openTasks: number;
}

const FALLBACK_ENTITIES: EntityRecord[] = [
  { id: 'ent-dm', name: 'David Miller', role_title: 'VP of Engineering', organization: 'Cloudflare', openTasks: 2 },
  { id: 'ent-pn', name: 'Priya Nair', role_title: 'Security Lead', organization: 'Cloudflare', openTasks: 1 },
  { id: 'ent-sc', name: 'Sarah Chen', role_title: 'General Counsel', organization: 'Legal', openTasks: 1 },
];

let cachedEntities: EntityRecord[] | null = null;

/**
 * Shared hook loading workspace contacts + open task counts for cross-app entity hover cards.
 */
export function useKnownEntities(): EntityRecord[] {
  const [entities, setEntities] = useState<EntityRecord[]>(() => cachedEntities ?? FALLBACK_ENTITIES);

  useEffect(() => {
    if (cachedEntities) return;
    let alive = true;
    Promise.allSettled([contactsApi.list(), commitmentsApi.list()])
      .then(([cRes, tRes]) => {
        if (!alive) return;
        const contacts: Contact[] = cRes.status === 'fulfilled' ? (cRes.value ?? []) : [];
        const tasks = tRes.status === 'fulfilled' ? (tRes.value ?? []) : [];

        const map = new Map<string, EntityRecord>();
        for (const f of FALLBACK_ENTITIES) map.set(f.name.toLowerCase(), f);

        for (const c of contacts) {
          if (!c.name?.trim()) continue;
          const openCount = tasks.filter(
            (t: any) =>
              t.status !== 'completed' &&
              t.status !== 'cancelled' &&
              (`${t.owner_name ?? ''} ${t.responsible_person ?? ''} ${t.description ?? ''}`
                .toLowerCase()
                .includes(c.name.toLowerCase()))
          ).length;

          map.set(c.name.toLowerCase(), {
            id: c.id,
            name: c.name,
            role_title: c.role_title,
            organization: c.organization,
            email: c.email,
            openTasks: openCount,
          });
        }

        const next = Array.from(map.values());
        cachedEntities = next;
        setEntities(next);
      })
      .catch(() => {});

    return () => {
      alive = false;
    };
  }, []);

  return entities;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map(p => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function EntityMention({ entity }: { entity: EntityRecord }) {
  const { dispatch } = useApp();
  const [open, setOpen] = useState(false);
  const timerRef = useRef<number | null>(null);

  const handleEnter = () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(true), 250);
  };

  const handleLeave = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    timerRef.current = window.setTimeout(() => setOpen(false), 120);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <span
      className="entity-mention-wrap"
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <span className="entity-pill" tabIndex={0}>
        {entity.name}
      </span>

      {open && (
        <span
          className="entity-hover-card"
          onMouseEnter={() => {
            if (timerRef.current) window.clearTimeout(timerRef.current);
            setOpen(true);
          }}
          onMouseLeave={handleLeave}
          onClick={e => e.stopPropagation()}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <span className="user-avatar" style={{ width: 32, height: 32, fontSize: 11 }}>
              {initials(entity.name)}
            </span>
            <span style={{ minWidth: 0, flex: 1 }}>
              <span style={{ display: 'block', fontWeight: 700, fontSize: 13, color: 'var(--text-primary)' }}>
                {entity.name}
              </span>
              <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {[entity.role_title, entity.organization].filter(Boolean).join(' · ') || entity.email || 'Stakeholder'}
              </span>
            </span>
          </span>

          <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <span className="badge badge-indigo">
              {entity.openTasks} open task{entity.openTasks === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ fontSize: 11, padding: '4px 9px' }}
              onClick={() => {
                setOpen(false);
                dispatch({
                  type: 'LAUNCH_SPUR',
                  prompt: `Prepare quick talking points, objections, and open tasks for ${entity.name}`,
                });
              }}
            >
              ⚡ Quick Prep
            </button>
          </span>
        </span>
      )}
    </span>
  );
}

/**
 * Highlights known contact names inside text strings and attaches Mini-Dossier Hover Cards.
 */
export function EntityText({ text }: { text: string }) {
  const entities = useKnownEntities();

  const segments = useMemo(() => {
    if (!text || entities.length === 0) return [{ kind: 'text' as const, value: text }];
    const sorted = [...entities]
      .filter(e => e.name.trim().length >= 3)
      .sort((a, b) => b.name.length - a.name.length);
    if (sorted.length === 0) return [{ kind: 'text' as const, value: text }];

    const escaped = sorted.map(e => e.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`\\b(${escaped.join('|')})\\b`, 'gi');

    const byLower = new Map(sorted.map(e => [e.name.toLowerCase(), e]));
    const out: ({ kind: 'text'; value: string } | { kind: 'entity'; entity: EntityRecord })[] = [];

    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        out.push({ kind: 'text', value: text.slice(lastIndex, match.index) });
      }
      const ent = byLower.get(match[0].toLowerCase());
      if (ent) {
        out.push({ kind: 'entity', entity: ent });
      } else {
        out.push({ kind: 'text', value: match[0] });
      }
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      out.push({ kind: 'text', value: text.slice(lastIndex) });
    }
    return out;
  }, [entities, text]);

  return (
    <>
      {segments.map((seg, i) =>
        seg.kind === 'entity' ? (
          <EntityMention key={`${seg.entity.id}-${i}`} entity={seg.entity} />
        ) : (
          <span key={i}>{seg.value}</span>
        )
      )}
    </>
  );
}

