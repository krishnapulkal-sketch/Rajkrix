export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="clay-card" style={{ gap: 12 }}>
          <div className="skeleton" style={{ height: 16, width: '34%' }} />
          <div className="skeleton" style={{ height: 14, width: '82%' }} />
          <div className="skeleton" style={{ height: 14, width: '58%' }} />
        </div>
      ))}
    </div>
  );
}

