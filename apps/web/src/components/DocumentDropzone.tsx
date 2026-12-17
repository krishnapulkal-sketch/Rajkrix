import { useRef, useState, type DragEvent } from 'react';
import { documentsApi, type DocumentAnalysisResult } from '../api';
import { useToast } from '../store';
import { Button, Chip } from './clay';
import { AlertTriangleIcon, FileTextIcon, PinIcon, UploadIcon } from './Icons';

interface DocumentDropzoneProps {
  meetingId?: string | null;
  compact?: boolean;
  onPinInsight?: (text: string) => void;
}

export default function DocumentDropzone({ meetingId, compact = false, onPinInsight }: DocumentDropzoneProps) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<DocumentAnalysisResult | null>(null);
  const [activeQuote, setActiveQuote] = useState<{ claim_text: string; quote: string } | null>(null);

  const processFile = async (file: File) => {
    setUploading(true);
    setActiveQuote(null);
    try {
      const uploaded = await documentsApi.upload(file, meetingId || undefined);
      setUploading(false);
      setAnalyzing(true);
      toast(`Uploaded ${uploaded.filename} — analyzing numbers & promises…`, 'info', '📄');
      const result = await documentsApi.analyze(uploaded.id);
      setAnalysis(result);
      toast(`Analyzed ${result.filename}: ${result.key_numbers.length} figures, ${result.contradictions.length} conflicts`, 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Document upload failed', 'error', '✕');
    } finally {
      setUploading(false);
      setAnalyzing(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  return (
    <div
      className="clay-well"
      style={{
        padding: compact ? 16 : 24,
        border: dragging ? '2px dashed var(--accent)' : '2px dashed transparent',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
      onDragOver={e => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md"
        style={{ display: 'none' }}
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) void processFile(file);
          e.target.value = '';
        }}
      />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 16,
              background: 'var(--accent-soft)',
              color: 'var(--accent-deep)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <UploadIcon size={18} />
          </div>
          <div>
            <div className="card-title">Contract &amp; Deck Analyzer</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Drop PDF, DOCX, or TXT to extract numbers, deadlines &amp; contradictions
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {analysis && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setAnalysis(null);
                setActiveQuote(null);
              }}
            >
              Clear
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            loading={uploading || analyzing}
            onClick={() => fileInputRef.current?.click()}
          >
            <FileTextIcon size={15} />
            {uploading ? 'Uploading…' : analyzing ? 'Analyzing…' : 'Attach File'}
          </Button>
        </div>
      </div>

      {analysis && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
              📄 {analysis.filename} · {analysis.extracted_char_count.toLocaleString()} chars
            </div>
            <span className="badge badge-fact">✓ Verified direct_fact quotes</span>
          </div>

          <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>{analysis.summary}</div>

          {analysis.contradictions.length > 0 && (
            <div className="callout-amber" style={{ flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: 'var(--warning)' }}>
                <AlertTriangleIcon size={16} /> Contradictions Detected ({analysis.contradictions.length})
              </div>
              {analysis.contradictions.map((c, idx) => (
                <div key={idx} style={{ fontSize: 13.5 }}>
                  • <strong>{c.claim}</strong> — vs. promise: <em>{c.existing_promise}</em>
                </div>
              ))}
            </div>
          )}

          {analysis.key_numbers.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="field-label" style={{ marginBottom: 0 }}>Key Numbers &amp; Terms</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {analysis.key_numbers.map((n, i) => (
                  <span key={i} className="badge badge-indigo" title={n.context}>
                    {n.value} · {n.context.slice(0, 42)}{n.context.length > 42 ? '…' : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {analysis.deadlines.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="field-label" style={{ marginBottom: 0 }}>Deadlines</div>
              {analysis.deadlines.map((d, i) => (
                <div key={i} style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>
                  📅 {d.date_or_milestone}
                </div>
              ))}
            </div>
          )}

          {analysis.direct_citations.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="field-label" style={{ marginBottom: 0 }}>Verbatim Evidence Quotes</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {analysis.direct_citations.map((cit, i) => (
                  <Chip
                    key={i}
                    active={activeQuote?.quote === cit.quote}
                    onClick={() => setActiveQuote(activeQuote?.quote === cit.quote ? null : cit)}
                  >
                    ✓ {cit.claim_text.slice(0, 44)}{cit.claim_text.length > 44 ? '…' : ''}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          {activeQuote && (
            <div
              className="clay-row selected"
              style={{ justifyContent: 'space-between', alignItems: 'flex-start', cursor: 'default' }}
            >
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--success)', marginBottom: 4 }}>
                  VERBATIM SOURCE QUOTE
                </div>
                <div style={{ fontSize: 14 }}>“{activeQuote.quote}”</div>
              </div>
              {onPinInsight && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onPinInsight(`${activeQuote.claim_text} — "${activeQuote.quote}"`);
                    toast('Pinned quote to Meeting Context', 'success', '📌');
                  }}
                >
                  <PinIcon size={13} /> Pin
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
