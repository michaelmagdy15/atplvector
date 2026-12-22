import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, AlertTriangle, Calculator, ListChecks } from 'lucide-react';
import { sfx } from '../../utils/sfx';

export interface ChapterSummary {
  title: string;
  overview: string;
  keyPoints: string[];
  formulasOrRules: string[];
  examTraps: string[];
}

interface ChapterSummariesPayload {
  mode: string;
  source?: string;
  chapters: Record<string, ChapterSummary>;
}

const summaryCache = new Map<string, ChapterSummariesPayload | null>();
const inflightRequests = new Map<string, Promise<ChapterSummariesPayload | null>>();

function loadChapterSummaries(mode: 'ir' | 'cpl'): Promise<ChapterSummariesPayload | null> {
  if (summaryCache.has(mode)) {
    return Promise.resolve(summaryCache.get(mode) ?? null);
  }
  const existing = inflightRequests.get(mode);
  if (existing) {
    return existing;
  }

  const req = fetch(`/question-bank/faa/${mode}_chapter_summaries.json`)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as ChapterSummariesPayload;
      if (!data || typeof data.chapters !== 'object') return null;
      summaryCache.set(mode, data);
      return data;
    })
    .catch(() => {
      summaryCache.set(mode, null);
      return null;
    })
    .finally(() => {
      inflightRequests.delete(mode);
    });

  inflightRequests.set(mode, req);
  return req;
}

interface ChapterSummaryCardProps {
  mode: 'ir' | 'cpl';
  chapter: string;
  defaultExpanded?: boolean;
}

export const ChapterSummaryCard: React.FC<ChapterSummaryCardProps> = ({
  mode,
  chapter,
  defaultExpanded = false,
}) => {
  const [summary, setSummary] = useState<ChapterSummary | null>(null);
  const [expanded, setExpanded] = useState(defaultExpanded);

  const isIR = mode === 'ir';
  const accentColor = isIR ? '#10b981' : '#f59e0b';
  const accentBg = isIR ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)';
  const accentBorder = isIR ? 'rgba(16, 185, 129, 0.28)' : 'rgba(245, 158, 11, 0.28)';

  useEffect(() => {
    let active = true;
    setExpanded(defaultExpanded);
    setSummary(null);

    if (!chapter || chapter === 'REVIEW') {
      return () => { active = false; };
    }

    loadChapterSummaries(mode).then((payload) => {
      if (!active) return;
      const entry = payload?.chapters?.[chapter] ?? null;
      setSummary(entry);
    });

    return () => {
      active = false;
    };
  }, [mode, chapter, defaultExpanded]);

  if (!summary) return null;

  const hasKeyPoints = Array.isArray(summary.keyPoints) && summary.keyPoints.length > 0;
  const hasRules = Array.isArray(summary.formulasOrRules) && summary.formulasOrRules.length > 0;
  const hasTraps = Array.isArray(summary.examTraps) && summary.examTraps.length > 0;

  return (
    <div
      style={{
        marginBottom: '0.85rem',
        borderRadius: '12px',
        background: 'rgba(2, 6, 23, 0.52)',
        border: `1px solid ${expanded ? accentBorder : 'var(--glass-border)'}`,
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        overflow: 'hidden',
        flexShrink: 0,
        transition: 'border-color 0.2s ease',
      }}
    >
      <button
        type="button"
        onClick={() => {
          sfx.playSelect();
          setExpanded((prev) => !prev);
        }}
        onMouseEnter={() => sfx.playHover()}
        aria-expanded={expanded}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.6rem 0.9rem',
          background: expanded ? accentBg : 'transparent',
          border: 'none',
          color: 'var(--text-primary)',
          cursor: 'pointer',
          fontFamily: 'inherit',
          textAlign: 'left',
          transition: 'background 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '24px',
              height: '24px',
              borderRadius: '6px',
              background: accentBg,
              border: `1px solid ${accentBorder}`,
              color: accentColor,
              flexShrink: 0,
            }}
          >
            <BookOpen size={13} />
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: accentColor, whiteSpace: 'nowrap' }}>
              Quick Summary
            </span>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>•</span>
            <span
              style={{
                fontSize: '0.82rem',
                fontWeight: 500,
                color: 'var(--text-primary)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              Ch. {chapter}: {summary.title}
            </span>
          </div>
        </div>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            fontSize: '0.75rem',
            fontWeight: 500,
            color: expanded ? accentColor : 'var(--text-secondary)',
            flexShrink: 0,
          }}
        >
          {expanded ? 'Hide' : 'Show'}
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </button>

      {expanded && (
        <div
          style={{
            padding: '0.85rem 1rem 1rem',
            borderTop: `1px solid ${accentBorder}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
            fontSize: '0.84rem',
            lineHeight: 1.5,
          }}
        >
          {summary.overview && (
            <p style={{ margin: 0, color: 'var(--text-primary)', opacity: 0.92 }}>
              {summary.overview}
            </p>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '0.75rem',
            }}
          >
            {hasKeyPoints && (
              <div
                style={{
                  padding: '0.65rem 0.8rem',
                  borderRadius: '8px',
                  background: 'rgba(15, 23, 42, 0.55)',
                  border: '1px solid var(--glass-border)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: '#38bdf8',
                    marginBottom: '0.45rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  <ListChecks size={13} />
                  Key Points
                </div>
                <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {summary.keyPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>
            )}

            {hasRules && (
              <div
                style={{
                  padding: '0.65rem 0.8rem',
                  borderRadius: '8px',
                  background: 'rgba(15, 23, 42, 0.55)',
                  border: '1px solid var(--glass-border)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: accentColor,
                    marginBottom: '0.45rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  <Calculator size={13} />
                  Formulas &amp; Rules
                </div>
                <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {summary.formulasOrRules.map((rule, idx) => (
                    <li key={idx}>{rule}</li>
                  ))}
                </ul>
              </div>
            )}

            {hasTraps && (
              <div
                style={{
                  padding: '0.65rem 0.8rem',
                  borderRadius: '8px',
                  background: 'rgba(239, 68, 68, 0.06)',
                  border: '1px solid rgba(239, 68, 68, 0.22)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: '#f87171',
                    marginBottom: '0.45rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  <AlertTriangle size={13} />
                  Exam Traps
                </div>
                <ul style={{ margin: 0, paddingLeft: '1.1rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {summary.examTraps.map((trap, idx) => (
                    <li key={idx}>{trap}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
