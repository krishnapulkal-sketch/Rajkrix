import { useEffect, useState } from 'react';
import { projectsApi } from '../api';
import type { Project, ProjectProgress } from '../api';
import { useToast } from '../store';
import { Button, Card, EmptyState, Input, Skeleton, Textarea } from '../components/clay';

export default function ProjectsPage() {
  const toast = useToast();
  const [projects, setProjects] = useState<Project[]>([]);
  const [progress, setProgress] = useState<Record<string, ProjectProgress>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', status: 'active' });

  useEffect(() => {
    setLoading(true);
    projectsApi
      .list()
      .then(async ps => {
        const projs = ps ?? [];
        setProjects(projs);
        const prog: Record<string, ProjectProgress> = {};
        await Promise.allSettled(
          projs.map(async p => {
            try {
              prog[p.id] = await projectsApi.progress(p.id);
            } catch {
              prog[p.id] = {
                project_id: p.id,
                name: p.name,
                total_commitments: 0,
                completed_commitments: 0,
                pending_commitments: 0,
                missed_commitments: 0,
                blockers: [],
                completion_pct: 0,
              };
            }
          })
        );
        setProgress(prog);
      })
      .catch(() => {
        setProjects([]);
        setProgress({});
      })
      .finally(() => setLoading(false));
  }, []);

  const handleCreate = async () => {
    if (!form.name.trim()) return;
    try {
      const p = await projectsApi.create({ ...form, name: form.name.trim() });
      setProjects(prev => [p, ...prev]);
      setShowCreate(false);
      setForm({ name: '', description: '', status: 'active' });
      toast('Project created', 'success', '✓');
    } catch (e: any) {
      toast(e.message, 'error', '✕');
    }
  };

  return (
    <div className="page-body">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Projects</h1>
          <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 6 }}>
            {projects.length} tracked initiatives
          </div>
        </div>
        <Button variant="primary" onClick={() => setShowCreate(v => !v)}>＋ New Project</Button>
      </div>

      {showCreate && (
        <Card>
          <div className="card-title">Create Strategic Initiative</div>
          <Input
            label="Project Name *"
            placeholder="e.g. Zero Trust Rollout"
            value={form.name}
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
          />
          <Textarea
            label="Description (optional)"
            rows={3}
            placeholder="Scope & key objectives…"
            value={form.description}
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
          />
          <div style={{ display: 'flex', gap: 12 }}>
            <Button variant="primary" onClick={handleCreate}>Create Project</Button>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
          </div>
        </Card>
      )}

      {loading ? (
        <Skeleton rows={3} />
      ) : projects.length === 0 ? (
        <Card>
          <EmptyState
            pose="dashboard"
            title="No projects tracked yet"
            description="Create a project to roll up commitments, completion rate, and blockers across meetings."
            action={<Button variant="primary" onClick={() => setShowCreate(true)}>＋ New Project</Button>}
          />
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {projects.map(p => {
            const prog = progress[p.id];
            const pct = prog?.completion_pct ?? 0;
            const isSelected = selected === p.id;
            return (
              <Card key={p.id} interactive onClick={() => setSelected(isSelected ? null : p.id)}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 16 }}>{p.name}</strong>
                      <span className={`badge ${p.status === 'completed' ? 'badge-ready' : 'badge-indigo'}`}>
                        {p.status}
                      </span>
                    </div>
                    {p.description && <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>{p.description}</div>}
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent)' }}>{pct}%</div>
                </div>

                <div className="clay-well" style={{ padding: 6, borderRadius: 999 }}>
                  <div
                    style={{
                      height: 10,
                      borderRadius: 999,
                      background: pct >= 80 ? 'var(--success)' : pct >= 40 ? 'var(--accent)' : 'var(--warning)',
                      width: `${pct}%`,
                      transition: 'width 200ms ease',
                    }}
                  />
                </div>

                {isSelected && prog && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 8 }}>
                    <div className="stats-grid" style={{ gap: 12 }}>
                      {[
                        ['Total', prog.total_commitments, 'var(--text-primary)'],
                        ['Done', prog.completed_commitments, 'var(--success)'],
                        ['Pending', prog.pending_commitments, 'var(--warning)'],
                        ['Missed', prog.missed_commitments, 'var(--danger)'],
                      ].map(([label, val, color]) => (
                        <div key={label as string} className="clay-well" style={{ textAlign: 'center' }}>
                          <div style={{ fontSize: 22, fontWeight: 800, color: color as string }}>{val as number}</div>
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)' }}>{label as string}</div>
                        </div>
                      ))}
                    </div>

                    {prog.blockers && prog.blockers.length > 0 && (
                      <div className="callout-amber" style={{ flexDirection: 'column', gap: 6 }}>
                        <strong>⚠ Blockers</strong>
                        {prog.blockers.map((b: any, i: number) => (
                          <div key={i}>• {typeof b === 'string' ? b : b.description}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
