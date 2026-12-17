import { useEffect, useMemo, useState } from 'react';
import { commitmentsApi, contactsApi } from '../api';
import type { Commitment, Contact } from '../api';
import { useApp, useToast } from '../store';
import { Button, Card, Chip, Drawer, EmptyState, Input, Row, Skeleton, Textarea } from '../components/clay';

const FAVORITES_KEY = 'mpa_favorite_contacts';
const COLORS = ['#7B61FF', '#9B85FF', '#1FAE7A', '#E08A00', '#0284C7', '#E5484D'];

function initials(name: string) {
  return name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase() || '?';
}

function fmtDate(iso?: string) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '—';
  }
}

export default function ContactsPage() {
  const { state } = useApp();
  const toast = useToast();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'favorites' | 'recent' | 'enriched'>('all');
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch {
      return new Set();
    }
  });

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeContact, setActiveContact] = useState<Contact | null>(null);
  const [drawerNotes, setDrawerNotes] = useState('');
  const [drawerRole, setDrawerRole] = useState('');
  const [drawerOrg, setDrawerOrg] = useState('');
  const [savingDrawer, setSavingDrawer] = useState(false);
  const [enrichingId, setEnrichingId] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', organization: '', role_title: '', notes: '' });

  useEffect(() => {
    setLoading(true);
    Promise.allSettled([contactsApi.list(), commitmentsApi.list()])
      .then(([cRes, commRes]) => {
        setContacts(cRes.status === 'fulfilled' ? (cRes.value ?? []) : []);
        setCommitments(commRes.status === 'fulfilled' ? (commRes.value ?? []) : []);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(favorites)));
    } catch {}
  }, [favorites]);

  const leverageByContactId = useMemo(() => {
    const map: Record<
      string,
      { youOwe: number; theyOwe: number; completed: number; missed: number; reliabilityPct: number | null }
    > = {};
    const myName = (state.user?.full_name || '').toLowerCase();

    for (const contact of contacts) {
      const first = contact.name.toLowerCase().split(/\s+/)[0] || '';
      const full = contact.name.toLowerCase();
      const related = commitments.filter(c => {
        const owner = (c.owner_name || '').toLowerCase();
        const desc = (c.description || '').toLowerCase();
        return (
          (full && (owner.includes(full) || desc.includes(full))) ||
          (first.length >= 3 && (owner.includes(first) || desc.includes(first)))
        );
      });

      const active = related.filter(c => c.status === 'pending' || c.status === 'in_progress');
      const theyOwe = active.filter(c => {
        const owner = (c.owner_name || '').toLowerCase();
        return owner && (owner.includes(first) || owner.includes(full));
      }).length;
      const youOwe = active.filter(c => {
        const owner = (c.owner_name || '').toLowerCase();
        return !owner || owner === 'me' || owner.includes('executive') || (myName && owner.includes(myName));
      }).length;

      const completed = related.filter(c => c.status === 'completed').length;
      const missed = related.filter(c => c.status === 'missed').length;
      const resolved = completed + missed;
      const reliabilityPct = resolved > 0 ? Math.round((completed / resolved) * 100) : null;
      map[contact.id] = { youOwe, theyOwe, completed, missed, reliabilityPct };
    }
    return map;
  }, [contacts, commitments, state.user?.full_name]);

  const filtered = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 86_400_000;
    return contacts.filter(c => {
      const q = search.trim().toLowerCase();
      if (q && ![c.name, c.organization, c.role_title, c.email].some(v => (v ?? '').toLowerCase().includes(q))) {
        return false;
      }
      if (filter === 'favorites') return favorites.has(c.id);
      if (filter === 'recent') return c.created_at ? new Date(c.created_at).getTime() >= sevenDaysAgo : true;
      if (filter === 'enriched') return (c.notes ?? '').includes('Web Dossier');
      return true;
    });
  }, [contacts, search, filter, favorites]);

  const openDrawer = (c: Contact) => {
    setActiveContact(c);
    setDrawerNotes(c.notes ?? '');
    setDrawerRole(c.role_title ?? '');
    setDrawerOrg(c.organization ?? '');
  };

  const toggleFavorite = (id: string) => {
    setFavorites(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreate = async () => {
    if (!form.name.trim()) {
      toast('Contact name is required', 'error', '!');
      return;
    }
    try {
      const created = await contactsApi.create({
        name: form.name.trim(),
        email: form.email.trim() || undefined,
        organization: form.organization.trim() || undefined,
        role_title: form.role_title.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      setContacts(prev => [created, ...prev]);
      setShowCreate(false);
      setForm({ name: '', email: '', organization: '', role_title: '', notes: '' });
      toast('Contact added', 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Failed to create contact', 'error', '✗');
    }
  };

  const handleSaveDrawer = async () => {
    if (!activeContact) return;
    setSavingDrawer(true);
    try {
      const updated = await contactsApi.update(activeContact.id, {
        notes: drawerNotes,
        role_title: drawerRole || undefined,
        organization: drawerOrg || undefined,
      });
      setContacts(prev => prev.map(c => (c.id === updated.id ? updated : c)));
      setActiveContact(updated);
      toast('Contact updated', 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Failed to update contact', 'error', '✗');
    } finally {
      setSavingDrawer(false);
    }
  };

  const handleWebEnrich = async (c: Contact) => {
    setEnrichingId(c.id);
    try {
      const res = await contactsApi.enrichWebSearch(c.id);
      const nextNotes = `${c.notes ? c.notes + '\n' : ''}[Automated Web Dossier]: ${res.dossier_summary}`;
      setContacts(prev =>
        prev.map(x => (x.id === c.id ? { ...x, organization: x.organization || res.organization, notes: nextNotes } : x))
      );
      if (activeContact?.id === c.id) {
        setActiveContact(prev =>
          prev ? { ...prev, organization: prev.organization || res.organization, notes: nextNotes } : prev
        );
        setDrawerNotes(nextNotes);
        setDrawerOrg(prev => prev || res.organization);
      }
      toast('Dossier enriched (unverified_assumption)', 'success', '◈');
    } catch (e: any) {
      toast(e?.message || 'Enrichment failed', 'error', '✗');
    } finally {
      setEnrichingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await contactsApi.delete(id);
      setContacts(prev => prev.filter(x => x.id !== id));
      setSelectedIds(prev => {
        const n = new Set(prev);
        n.delete(id);
        return n;
      });
      if (activeContact?.id === id) setActiveContact(null);
      toast('Contact deleted', 'info', '—');
    } catch (e: any) {
      toast(e?.message || 'Delete failed', 'error', '✗');
    }
  };

  const handleBulkFavorite = () => {
    setFavorites(prev => {
      const next = new Set(prev);
      selectedIds.forEach(id => next.add(id));
      return next;
    });
    toast(`Starred ${selectedIds.size} contact(s)`, 'success', '★');
    setSelectedIds(new Set());
  };

  const handleBulkExport = () => {
    const rows = contacts.filter(c => selectedIds.has(c.id));
    const csv = [
      'Name,Email,Organization,Role',
      ...rows.map(r => `"${r.name}","${r.email ?? ''}","${r.organization ?? ''}","${r.role_title ?? ''}"`),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'contacts_export.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${rows.length} contact(s)`, 'success', '✓');
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    await Promise.allSettled(ids.map(id => contactsApi.delete(id)));
    setContacts(prev => prev.filter(c => !selectedIds.has(c.id)));
    if (activeContact && selectedIds.has(activeContact.id)) setActiveContact(null);
    setSelectedIds(new Set());
    toast(`Deleted ${ids.length} contact(s)`, 'info', '—');
  };

  return (
    <div className="page-body">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">All Contacts</h1>
          <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 6 }}>
            Stakeholder leverage, delivery reliability, and shared call history.
          </div>
        </div>
        <Button variant="primary" onClick={() => setShowCreate(v => !v)}>＋ Add Contact</Button>
      </div>

      {/* Filter & Search Bar */}
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <Input
              placeholder="Search name, company, role, or email…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[
              { id: 'all' as const, label: `All (${contacts.length})` },
              { id: 'favorites' as const, label: '★ Favorites' },
              { id: 'recent' as const, label: 'Recent' },
              { id: 'enriched' as const, label: 'Enriched' },
            ].map(p => (
              <Chip key={p.id} active={filter === p.id} onClick={() => setFilter(p.id)}>
                {p.label}
              </Chip>
            ))}
          </div>
        </div>
      </Card>

      {showCreate && (
        <Card>
          <div className="card-title">New Contact</div>
          <div className="two-col">
            <Input label="Name *" placeholder="Full name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
            <Input label="Email" placeholder="email@company.com" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
            <Input label="Organization" placeholder="Company" value={form.organization} onChange={e => setForm(f => ({ ...f, organization: e.target.value }))} />
            <Input label="Role" placeholder="Job title" value={form.role_title} onChange={e => setForm(f => ({ ...f, role_title: e.target.value }))} />
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <Button variant="primary" onClick={handleCreate}>Save Contact</Button>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
          </div>
        </Card>
      )}

      {loading ? (
        <Skeleton rows={4} />
      ) : (
        <Card>
          {filtered.length === 0 ? (
            <EmptyState
              pose="contacts"
              title={search ? 'No matching contacts' : 'No contacts yet'}
              description="Try clearing your search or click Add Contact."
              action={<Button variant="primary" onClick={() => setShowCreate(true)}>＋ Add Contact</Button>}
            />
          ) : (
            <div className="rows-stack">
              {filtered.map((c, idx) => {
                const isSelected = selectedIds.has(c.id);
                const isFav = favorites.has(c.id);
                const lev = leverageByContactId[c.id];
                return (
                  <Row key={c.id} selected={isSelected} onClick={() => openDrawer(c)} style={{ flexWrap: 'wrap' }}>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(c.id)}
                      onClick={e => e.stopPropagation()}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent)', flexShrink: 0 }}
                    />
                    <div
                      className="user-avatar"
                      style={{
                        background: `linear-gradient(135deg, ${COLORS[idx % COLORS.length]}, ${COLORS[(idx + 2) % COLORS.length]})`,
                      }}
                    >
                      {initials(c.name)}
                    </div>

                    <div style={{ flex: 1, minWidth: 160 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{c.name}</span>
                        {isFav && <span style={{ color: 'var(--warning)' }}>★</span>}
                      </div>
                      <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                        {[c.role_title, c.organization].filter(Boolean).join(' · ') || c.email || 'Stakeholder'}
                      </div>
                    </div>

                    {lev && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        {lev.theyOwe > 0 && <span className="badge badge-ready">+{lev.theyOwe} They Owe</span>}
                        {lev.youOwe > 0 && <span className="badge badge-warning">-{lev.youOwe} You Owe</span>}
                        {lev.reliabilityPct !== null && (
                          <span className={`badge ${lev.reliabilityPct >= 80 ? 'badge-ready' : 'badge-warning'}`}>
                            Trust {lev.reliabilityPct}%
                          </span>
                        )}
                      </div>
                    )}

                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', minWidth: 56, textAlign: 'right' }}>
                      {fmtDate(c.created_at)}
                    </div>
                  </Row>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {selectedIds.size > 0 && (
        <div className="floating-bar">
          <strong>{selectedIds.size} selected</strong>
          <Button variant="secondary" size="sm" onClick={handleBulkFavorite}>★ Favorite</Button>
          <Button variant="secondary" size="sm" onClick={handleBulkExport}>⬇ Export CSV</Button>
          <Button variant="danger" size="sm" onClick={handleBulkDelete}>🗑 Delete</Button>
          <Button variant="ghost" size="sm" onClick={() => setSelectedIds(new Set())}>✕</Button>
        </div>
      )}

      {/* Stakeholder Slide-Over Drawer */}
      <Drawer
        open={!!activeContact}
        onClose={() => setActiveContact(null)}
        title={activeContact?.name || ''}
        subtitle={
          activeContact
            ? [activeContact.role_title, activeContact.organization].filter(Boolean).join(' · ') || 'Stakeholder'
            : ''
        }
        icon={
          activeContact && <div className="user-avatar">{initials(activeContact.name)}</div>
        }
        footer={
          activeContact && (
            <>
              <Button variant="danger" onClick={() => void handleDelete(activeContact.id)}>Delete</Button>
              <Button variant="primary" loading={savingDrawer} onClick={() => void handleSaveDrawer()}>
                Save Changes
              </Button>
            </>
          )
        }
      >
        {activeContact && (
          <>
            {leverageByContactId[activeContact.id] && (
              <div className="three-col" style={{ gap: 12 }}>
                <div className="clay-well">
                  <div className="field-label" style={{ color: 'var(--success)' }}>They Owe You</div>
                  <div style={{ fontSize: 22, fontWeight: 800 }}>{leverageByContactId[activeContact.id].theyOwe}</div>
                </div>
                <div className="clay-well">
                  <div className="field-label" style={{ color: 'var(--warning)' }}>You Owe Them</div>
                  <div style={{ fontSize: 22, fontWeight: 800 }}>{leverageByContactId[activeContact.id].youOwe}</div>
                </div>
                <div className="clay-well">
                  <div className="field-label">Trust Score</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--accent)' }}>
                    {leverageByContactId[activeContact.id].reliabilityPct !== null
                      ? `${leverageByContactId[activeContact.id].reliabilityPct}%`
                      : '—'}
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {activeContact.email && (
                <a className="btn btn-secondary btn-sm" href={`mailto:${activeContact.email}`}>
                  ✉ Email
                </a>
              )}
              <Button variant="secondary" size="sm" onClick={() => toggleFavorite(activeContact.id)}>
                {favorites.has(activeContact.id) ? '★ Favorited' : '☆ Favorite'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={enrichingId === activeContact.id}
                onClick={() => void handleWebEnrich(activeContact)}
              >
                ◈ Enrich Dossier
              </Button>
            </div>

            <div className="two-col" style={{ gap: 12 }}>
              <Input label="Role" value={drawerRole} onChange={e => setDrawerRole(e.target.value)} />
              <Input label="Organization" value={drawerOrg} onChange={e => setDrawerOrg(e.target.value)} />
            </div>

            <Textarea
              label="Notes & Context"
              rows={6}
              value={drawerNotes}
              onChange={e => setDrawerNotes(e.target.value)}
              placeholder="Meeting preferences, negotiation context, or key notes…"
            />
          </>
        )}
      </Drawer>
    </div>
  );
}
