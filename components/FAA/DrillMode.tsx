import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Flame,
  RotateCcw,
  Shuffle,
  Eye,
  EyeOff,
  BookOpen,
  Zap,
  AlertTriangle,
  Award,
  ChevronRight,
} from 'lucide-react';
import { FAAQuestion as Question } from '../../types';
import { getFAAFigureUrl } from '../../src/assets/figures/index';
import { FigureModal } from './FigureModal';
import { ChapterSummaryCard } from './ChapterSummaryCard';
import { sfx } from '../../utils/sfx';
import { auth, db, doc } from '../../lib/firebase';
import { getDoc, setDoc } from 'firebase/firestore';

export interface DrillModeProps {
  questions: Question[];
  mode: string;
  chapter?: string;
  onBack: () => void;
}

type MasteryTarget = 1 | 2;
type CardPhase = 'answering' | 'reinforce' | 'correct' | 'reinforced';

const getStorageKey = (mode: string) => `faa_${mode}_drill_mastered`;

const getChapterFromId = (id: string): string => {
  const parts = id.split('-');
  return parts.length >= 2 ? parts[1] : parts[0];
};

function loadMasteryMap(mode: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(getStorageKey(mode));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const map: Record<string, number> = {};
      parsed.forEach((id) => {
        if (typeof id === 'string') map[id] = 2;
      });
      return map;
    }
    if (parsed && typeof parsed === 'object') {
      const map: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v)) map[k] = v;
        else if (v === true) map[k] = 2;
      }
      return map;
    }
  } catch {
    // ignore storage parse errors
  }
  return {};
}

function saveMasteryMap(mode: string, map: Record<string, number>) {
  try {
    localStorage.setItem(getStorageKey(mode), JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getOneLineExplanation(explanation: string | undefined): { short: string; hasMore: boolean } {
  if (!explanation) return { short: '', hasMore: false };
  const cleaned = explanation.replace(/\s+/g, ' ').trim();
  if (!cleaned) return { short: '', hasMore: false };
  // Split at first sentence boundary after at least 30 chars
  const match = cleaned.match(/^(.{30,200}?[.!?])(?:\s|$)/);
  if (match) {
    const short = match[1];
    return { short, hasMore: short.length < cleaned.length };
  }
  if (cleaned.length <= 180) {
    return { short: cleaned, hasMore: false };
  }
  return { short: cleaned.slice(0, 177).trimEnd() + '...', hasMore: true };
}

export const DrillMode: React.FC<DrillModeProps> = ({ questions, mode, chapter, onBack }) => {
  const metaStorageKey = `faa_${mode}_drill_meta`;
  const loadDrillMeta = (): { target?: MasteryTarget; streak?: number; bestStreak?: number; retryIds?: string[]; lastQuestionId?: string } => {
    try {
      const raw = localStorage.getItem(metaStorageKey);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const initialMeta = useMemo(() => loadDrillMeta(), [metaStorageKey]);

  const [masteryTarget, setMasteryTarget] = useState<MasteryTarget>(() => initialMeta.target === 2 ? 2 : 1);
  const [masteryMap, setMasteryMap] = useState<Record<string, number>>(() => loadMasteryMap(mode));
  const [queue, setQueue] = useState<Question[]>(() => {
    const savedMap = loadMasteryMap(mode);
    const tgt: MasteryTarget = initialMeta.target === 2 ? 2 : 1;
    const unmastered = questions.filter((q) => (savedMap[q.id] || 0) < tgt);
    return unmastered.length > 0 ? unmastered : [...questions];
  });
  const [retryIds, setRetryIds] = useState<Set<string>>(() => new Set(initialMeta.retryIds || []));
  const [phase, setPhase] = useState<CardPhase>('answering');
  const [wrongKey, setWrongKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [streak, setStreak] = useState<number>(() => initialMeta.streak || 0);
  const [bestStreak, setBestStreak] = useState<number>(() => initialMeta.bestStreak || 0);
  const [cardsReviewed, setCardsReviewed] = useState(0);
  const [peekMode, setPeekMode] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [showFullExp, setShowFullExp] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'unmastered'>('unmastered');
  const [figureModalOpen, setFigureModalOpen] = useState(false);
  const [selectedFigure, setSelectedFigure] = useState<{ url: string; number: number } | null>(null);

  // Persist drill meta (streak, target, retryIds) immediately to localStorage + debounced Firestore sync
  const cloudSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestSyncRef = useRef({ mode, masteryMap, masteryTarget, streak, bestStreak, retryIds });
  useEffect(() => {
    latestSyncRef.current = { mode, masteryMap, masteryTarget, streak, bestStreak, retryIds };
  }, [mode, masteryMap, masteryTarget, streak, bestStreak, retryIds]);

  const flushCloudSave = useCallback((overrideMastery?: Record<string, number>, overrideReset?: boolean) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const snap = latestSyncRef.current;
    const payload = {
      masteryMap: overrideReset ? {} : (overrideMastery ?? snap.masteryMap),
      meta: {
        target: snap.masteryTarget,
        streak: overrideReset ? 0 : snap.streak,
        bestStreak: overrideReset ? 0 : snap.bestStreak,
        retryIds: overrideReset ? [] : Array.from(snap.retryIds),
        updatedAt: Date.now(),
      },
    };
    setDoc(
      doc(db, 'profiles', uid),
      { faa_drill: { [snap.mode]: payload } },
      { merge: true }
    ).catch((err) => {
      console.warn('Drill cloud sync skipped:', err?.message || err);
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        metaStorageKey,
        JSON.stringify({
          target: masteryTarget,
          streak,
          bestStreak,
          retryIds: Array.from(retryIds),
          lastQuestionId: queue[0]?.id,
          updatedAt: Date.now(),
        })
      );
    } catch {
      // ignore storage quota errors
    }

    if (auth.currentUser?.uid) {
      if (cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = setTimeout(() => {
        flushCloudSave();
      }, 1500);
    }
  }, [metaStorageKey, masteryTarget, streak, bestStreak, retryIds, queue, masteryMap, flushCloudSave]);

  // Flush pending cloud save on tab hide / unmount
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && cloudSaveTimerRef.current) {
        clearTimeout(cloudSaveTimerRef.current);
        cloudSaveTimerRef.current = null;
        flushCloudSave();
      }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      if (cloudSaveTimerRef.current) {
        clearTimeout(cloudSaveTimerRef.current);
        cloudSaveTimerRef.current = null;
        flushCloudSave();
      }
    };
  }, [flushCloudSave]);

  // Pull & merge remote drill progress from Firestore when authenticated
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    let cancelled = false;
    getDoc(doc(db, 'profiles', uid))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const remote = snap.data()?.faa_drill?.[mode];
        if (!remote) return;

        const remoteMastery: Record<string, number> = remote.masteryMap || {};
        setMasteryMap((prev) => {
          const merged: Record<string, number> = { ...prev };
          let changed = false;
          for (const [qId, val] of Object.entries(remoteMastery)) {
            if (typeof val === 'number' && val > (merged[qId] || 0)) {
              merged[qId] = val;
              changed = true;
            }
          }
          if (changed) {
            saveMasteryMap(mode, merged);
          }
          return changed ? merged : prev;
        });

        const rm = remote.meta;
        if (rm) {
          if (typeof rm.bestStreak === 'number') {
            setBestStreak((prev) => Math.max(prev, rm.bestStreak));
          }
          const localUpdatedAt = initialMeta && 'updatedAt' in initialMeta ? Number((initialMeta as any).updatedAt) || 0 : 0;
          if (typeof rm.updatedAt === 'number' && rm.updatedAt > localUpdatedAt) {
            if (rm.target === 1 || rm.target === 2) setMasteryTarget(rm.target);
            if (typeof rm.streak === 'number') setStreak(rm.streak);
            if (Array.isArray(rm.retryIds)) setRetryIds(new Set(rm.retryIds));
          }
        }
      })
      .catch((err) => {
        console.warn('Drill cloud load skipped:', err?.message || err);
      });
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const prevModeRef = useRef(mode);
  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      const loadedMap = loadMasteryMap(mode);
      setMasteryMap(loadedMap);
      try {
        const raw = localStorage.getItem(`faa_${mode}_drill_meta`);
        const m = raw ? JSON.parse(raw) : {};
        setMasteryTarget(m.target === 2 ? 2 : 1);
        setStreak(m.streak || 0);
        setBestStreak(m.bestStreak || 0);
        setRetryIds(new Set(m.retryIds || []));
      } catch {
        setRetryIds(new Set());
      }
    }
  }, [mode]);

  // Reset queue only when questions identity/length genuinely changes (keep unmastered progress!)
  useEffect(() => {
    const loadedMap = loadMasteryMap(mode);
    const unmastered = questions.filter((q) => (loadedMap[q.id] || 0) < masteryTarget);
    setQueue(unmastered.length > 0 ? unmastered : [...questions]);
    setPhase('answering');
    setWrongKey(null);
    setSelectedKey(null);
    setShowFullExp(false);
  }, [questions]);

  const currentQuestion = queue[0] ?? null;

  const totalCount = questions.length;
  const masteredCount = useMemo(
    () => questions.filter((q) => (masteryMap[q.id] || 0) >= masteryTarget).length,
    [questions, masteryMap, masteryTarget]
  );
  const masteredPercent = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;

  const activeChapter = useMemo(() => {
    if (chapter && chapter !== 'REVIEW' && chapter !== 'all') return chapter;
    if (currentQuestion) return getChapterFromId(currentQuestion.id);
    return undefined;
  }, [chapter, currentQuestion]);

  const canShowSummary = (mode === 'ir' || mode === 'cpl') && Boolean(activeChapter);

  const optionEntries = useMemo(() => {
    if (!currentQuestion) return [];
    return Object.entries(currentQuestion.options);
  }, [currentQuestion]);

  const { short: shortExplanation, hasMore: hasMoreExplanation } = useMemo(
    () => getOneLineExplanation(currentQuestion?.explanation),
    [currentQuestion]
  );

  const currentIsMastered = currentQuestion ? (masteryMap[currentQuestion.id] || 0) >= masteryTarget : false;
  const currentMasteryStreak = currentQuestion ? masteryMap[currentQuestion.id] || 0 : 0;
  const isRetryCard = currentQuestion ? retryIds.has(currentQuestion.id) : false;

  const updateMastery = useCallback(
    (questionId: string, nextValue: number) => {
      setMasteryMap((prev) => {
        const updated = { ...prev, [questionId]: nextValue };
        saveMasteryMap(mode, updated);
        return updated;
      });
    },
    [mode]
  );

  const handleSelectOption = useCallback(
    (key: string) => {
      if (!currentQuestion) return;
      if (phase === 'correct' || phase === 'reinforced') return;

      // Muscle memory reinforcement step after a wrong answer
      if (phase === 'reinforce') {
        if (key === currentQuestion.correct) {
          sfx.playSelect();
          setSelectedKey(key);
          setPhase('reinforced');
        } else {
          sfx.playIncorrect();
        }
        return;
      }

      setSelectedKey(key);
      setCardsReviewed((c) => c + 1);

      if (key === currentQuestion.correct) {
        sfx.playCorrect();
        const nextMastery = (masteryMap[currentQuestion.id] || 0) + 1;
        updateMastery(currentQuestion.id, nextMastery);
        setStreak((s) => {
          const next = s + 1;
          setBestStreak((b) => Math.max(b, next));
          return next;
        });
        setPhase('correct');
        if (nextMastery >= masteryTarget) {
          setRetryIds((prev) => {
            if (!prev.has(currentQuestion.id)) return prev;
            const next = new Set(prev);
            next.delete(currentQuestion.id);
            return next;
          });
        }
      } else {
        sfx.playIncorrect();
        setWrongKey(key);
        setStreak(0);
        updateMastery(currentQuestion.id, 0);
        setPhase('reinforce');
        setRetryIds((prev) => {
          const next = new Set(prev);
          next.add(currentQuestion.id);
          return next;
        });
      }
    },
    [currentQuestion, phase, masteryMap, masteryTarget, updateMastery]
  );

  const handleNext = useCallback(() => {
    if (!currentQuestion) return;
    if (phase === 'reinforce') return; // Must click correct answer first

    const wasWrong = phase === 'reinforced';
    const wasCorrect = phase === 'correct';
    const currentStreak = masteryMap[currentQuestion.id] || 0;

    setQueue((prev) => {
      if (prev.length === 0) return prev;
      const [head, ...rest] = prev;

      if (wasWrong) {
        // Re-queue 2-3 cards later for immediate active recall loop
        const offset = Math.min(rest.length, Math.random() < 0.5 ? 2 : 3);
        const nextQueue = [...rest];
        nextQueue.splice(offset, 0, head);
        return nextQueue;
      }

      if (wasCorrect && currentStreak < masteryTarget) {
        // Re-queue slightly further down so they prove retention cleanly
        const offset = Math.min(rest.length, 5 + Math.floor(Math.random() * 3));
        const nextQueue = [...rest];
        nextQueue.splice(offset, 0, head);
        return nextQueue;
      }

      // If in peek mode without answering, keep cycling to end of queue
      if (phase === 'answering' && peekMode) {
        return [...rest, head];
      }

      return rest;
    });

    setPhase('answering');
    setWrongKey(null);
    setSelectedKey(null);
    setShowFullExp(false);
    sfx.playSelect();
  }, [currentQuestion, phase, masteryMap, masteryTarget, peekMode]);

  const handleShuffleRemaining = useCallback(() => {
    setQueue((prev) => {
      if (prev.length <= 1) return prev;
      const [head, ...rest] = prev;
      return [head, ...shuffleArray(rest)];
    });
    sfx.playSelect();
  }, []);

  const handleApplyFilter = useCallback(
    (nextFilter: 'all' | 'unmastered') => {
      setFilterMode(nextFilter);
      const nextList =
        nextFilter === 'unmastered'
          ? questions.filter((q) => (masteryMap[q.id] || 0) < masteryTarget)
          : [...questions];
      setQueue(nextList);
      setRetryIds(new Set());
      setPhase('answering');
      setWrongKey(null);
      setSelectedKey(null);
      setShowFullExp(false);
      sfx.playSelect();
    },
    [questions, masteryMap, masteryTarget]
  );

  const handleRestartAll = useCallback(
    (shouldShuffle: boolean) => {
      const list = shouldShuffle ? shuffleArray(questions) : [...questions];
      setQueue(list);
      setRetryIds(new Set());
      setPhase('answering');
      setWrongKey(null);
      setSelectedKey(null);
      setShowFullExp(false);
      setFilterMode('all');
      sfx.playSelect();
    },
    [questions]
  );

  const handleResetMastery = useCallback(() => {
    if (!window.confirm(`Reset drill mastery progress for ${mode.toUpperCase()}?`)) return;
    setMasteryMap({});
    saveMasteryMap(mode, {});
    setStreak(0);
    setBestStreak(0);
    setRetryIds(new Set());
    try { localStorage.removeItem(metaStorageKey); } catch {}
    flushCloudSave({}, true);
    setQueue([...questions]);
    setPhase('answering');
    setWrongKey(null);
    setSelectedKey(null);
    setShowFullExp(false);
    setFilterMode('all');
    sfx.playSelect();
  }, [mode, questions, metaStorageKey, flushCloudSave]);

  // Keyboard shortcuts: A/B/C/D (or 1/2/3/4) to answer, Enter/Space for Next, S to shuffle remaining
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (figureModalOpen) return;

      const keyUpper = e.key.toUpperCase();

      if (e.key === 'Enter' || e.key === ' ') {
        if (phase === 'correct' || phase === 'reinforced' || (phase === 'answering' && peekMode)) {
          e.preventDefault();
          handleNext();
        }
        return;
      }

      if (keyUpper === 'S') {
        e.preventDefault();
        handleShuffleRemaining();
        return;
      }

      if (!currentQuestion) return;

      const letterKeys = optionEntries.map(([k]) => k.toUpperCase());
      if (letterKeys.includes(keyUpper)) {
        e.preventDefault();
        const match = optionEntries.find(([k]) => k.toUpperCase() === keyUpper);
        if (match) handleSelectOption(match[0]);
        return;
      }

      const numIdx = ['1', '2', '3', '4'].indexOf(e.key);
      if (numIdx !== -1 && optionEntries[numIdx]) {
        e.preventDefault();
        handleSelectOption(optionEntries[numIdx][0]);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [figureModalOpen, phase, peekMode, handleNext, handleShuffleRemaining, currentQuestion, optionEntries, handleSelectOption]);

  // Empty / Completed state
  if (!currentQuestion) {
    const remainingUnmastered = questions.filter((q) => (masteryMap[q.id] || 0) < masteryTarget);
    return (
      <div className="animate-in" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, padding: '1.5rem' }}>
        <div className="glass-card" style={{ width: '100%', maxWidth: '520px', textAlign: 'center', padding: '2rem' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '56px', height: '56px', borderRadius: '16px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', marginBottom: '1rem' }}>
            <Award size={30} />
          </div>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.4rem' }}>
            {totalCount === 0 ? 'No Questions in Queue' : 'Drill Session Complete!'}
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
            {totalCount === 0
              ? 'Everything in this filter is mastered or no questions match.'
              : `You cleared the queue for ${mode.toUpperCase()}${chapter && chapter !== 'all' ? ` · Ch ${chapter}` : ''}.`}
          </p>

          <div style={{ display: 'flex', justifyContent: 'center', gap: '1.75rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#10b981' }}>{masteredCount}/{totalCount}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Mastered</div>
            </div>
            <div>
              <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#f59e0b' }}>{bestStreak}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Best Streak</div>
            </div>
            <div>
              <div style={{ fontSize: '1.6rem', fontWeight: 700, color: '#38bdf8' }}>{cardsReviewed}</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Reps</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {remainingUnmastered.length > 0 && (
              <button
                className="btn-primary"
                onClick={() => {
                  setQueue(shuffleArray(remainingUnmastered));
                  setRetryIds(new Set());
                  setPhase('answering');
                  setFilterMode('unmastered');
                  sfx.playSelect();
                }}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', padding: '0.75rem' }}
              >
                <Zap size={16} /> Drill {remainingUnmastered.length} Remaining
              </button>
            )}
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button
                className="btn-secondary"
                onClick={onBack}
                style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.65rem' }}
              >
                <ArrowLeft size={15} /> Back
              </button>
              <button
                className={remainingUnmastered.length > 0 ? 'btn-secondary' : 'btn-primary'}
                onClick={() => handleRestartAll(true)}
                style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', padding: '0.65rem' }}
              >
                <RotateCcw size={15} /> Shuffle & Restart
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const figRef = currentQuestion.figureRef;
  const figUrl = getFAAFigureUrl(mode, figRef);
  const canAdvance = phase === 'correct' || phase === 'reinforced' || (phase === 'answering' && peekMode);
  const headerLabel =
    chapter === 'REVIEW'
      ? 'Review Set'
      : chapter && chapter !== 'all'
      ? `Ch ${chapter}`
      : 'All Questions';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      {/* Top Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.6rem', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <button
            className="btn-secondary"
            onClick={() => { sfx.playSelect(); onBack(); }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', padding: '0.38rem 0.75rem', fontSize: '0.82rem' }}
          >
            <ArrowLeft size={14} /> Exit
          </button>
          <span
            className="chip"
            style={{
              background: 'rgba(16, 185, 129, 0.14)',
              color: '#10b981',
              borderColor: 'rgba(16, 185, 129, 0.3)',
              fontSize: '0.75rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              fontWeight: 600,
            }}
          >
            <Zap size={12} /> Rapid Drill · {mode.toUpperCase()}
          </span>
          <span className="chip" style={{ fontSize: '0.74rem' }}>{headerLabel}</span>
        </div>

        {/* Ergonomic Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          {/* 1x / 2x Mastery Target */}
          <div style={{ display: 'inline-flex', borderRadius: '8px', border: '1px solid var(--glass-border)', overflow: 'hidden', background: 'rgba(15, 23, 42, 0.5)' }}>
            {([1, 2] as MasteryTarget[]).map((t) => {
              const active = masteryTarget === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => { setMasteryTarget(t); sfx.playSelect(); }}
                  title={`Mark question mastered after ${t}x correct in a row`}
                  style={{
                    border: 'none',
                    padding: '0.32rem 0.55rem',
                    fontSize: '0.72rem',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    background: active ? 'rgba(16, 185, 129, 0.25)' : 'transparent',
                    color: active ? '#34d399' : 'var(--text-secondary)',
                  }}
                >
                  {t}x
                </button>
              );
            })}
          </div>

          {/* All / Unmastered Filter */}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => handleApplyFilter(filterMode === 'all' ? 'unmastered' : 'all')}
            title="Toggle between all questions and unmastered only"
            style={{
              padding: '0.35rem 0.6rem',
              fontSize: '0.72rem',
              color: filterMode === 'unmastered' ? '#fbbf24' : 'var(--text-secondary)',
              borderColor: filterMode === 'unmastered' ? 'rgba(245, 158, 11, 0.4)' : undefined,
            }}
          >
            {filterMode === 'unmastered' ? 'Unmastered Only' : 'All'}
          </button>

          {/* Peek Answers Toggle */}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => { setPeekMode((p) => !p); sfx.playSelect(); }}
            title="Study Answers First: reveal correct answer & 1-line reason before clicking"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              padding: '0.35rem 0.65rem',
              fontSize: '0.72rem',
              background: peekMode ? 'rgba(56, 189, 248, 0.16)' : undefined,
              color: peekMode ? '#38bdf8' : 'var(--text-secondary)',
              borderColor: peekMode ? 'rgba(56, 189, 248, 0.4)' : undefined,
            }}
          >
            {peekMode ? <Eye size={13} /> : <EyeOff size={13} />}
            {peekMode ? 'Peek ON' : 'Peek Answers'}
          </button>

          {/* Quick Chapter Summary Toggle */}
          {canShowSummary && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => { setShowSummary((s) => !s); sfx.playSelect(); }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.35rem 0.65rem',
                fontSize: '0.72rem',
                background: showSummary ? 'rgba(167, 139, 250, 0.16)' : undefined,
                color: showSummary ? '#c4b5fd' : 'var(--text-secondary)',
                borderColor: showSummary ? 'rgba(167, 139, 250, 0.4)' : undefined,
              }}
            >
              <BookOpen size={13} /> Summary
            </button>
          )}

          {/* Shuffle Queue */}
          <button
            type="button"
            className="btn-secondary"
            onClick={handleShuffleRemaining}
            title="Shuffle remaining queue (S)"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.35rem 0.6rem', fontSize: '0.72rem' }}
          >
            <Shuffle size={13} /> Shuffle
          </button>

          {/* Reset Mastery */}
          <button
            type="button"
            className="btn-secondary"
            onClick={handleResetMastery}
            title="Reset saved mastery progress for this mode"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.55rem', fontSize: '0.72rem', color: 'var(--error-color)', borderColor: 'rgba(239, 68, 68, 0.3)' }}
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      {/* Live Stats Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.35rem', fontSize: '0.78rem', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <span style={{ color: '#34d399', fontWeight: 600 }}>
            Mastered: {masteredCount} / {totalCount} ({masteredPercent}%)
          </span>
          <span style={{ color: retryIds.size > 0 ? '#fbbf24' : 'var(--text-secondary)', fontWeight: retryIds.size > 0 ? 600 : 400, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            {retryIds.size > 0 && <AlertTriangle size={12} />}
            In Retry Queue: {retryIds.size}
          </span>
          <span style={{ color: streak >= 3 ? '#fbbf24' : '#38bdf8', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            <Flame size={13} /> Streak: {streak}
          </span>
        </div>
        <span style={{ color: 'var(--text-secondary)' }}>
          {queue.length} left in queue
        </span>
      </div>

      {/* Progress Bar */}
      <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(255,255,255,0.06)', marginBottom: '0.8rem', overflow: 'hidden', flexShrink: 0 }}>
        <div
          style={{
            width: `${masteredPercent}%`,
            height: '100%',
            background: 'linear-gradient(90deg, #10b981, #38bdf8)',
            transition: 'width 0.3s ease',
          }}
        />
      </div>

      {/* Optional Compact Chapter Summary */}
      {showSummary && canShowSummary && activeChapter && (
        <ChapterSummaryCard mode={mode as 'ir' | 'cpl'} chapter={activeChapter} defaultExpanded={true} />
      )}

      {/* Main Question Card */}
      <div className="glass-card" style={{ flex: 1, overflowY: 'auto', padding: '1.15rem 1.25rem', display: 'flex', flexDirection: 'column' }}>
        {/* Badges Row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.65rem' }}>
          <span className="chip" style={{ fontSize: '0.72rem' }}>{currentQuestion.id}</span>
          {currentQuestion.plt && <span className="chip" style={{ fontSize: '0.72rem' }}>{currentQuestion.plt}</span>}
          {isRetryCard && (
            <span
              className="chip"
              style={{
                fontSize: '0.72rem',
                background: 'rgba(245, 158, 11, 0.16)',
                color: '#fbbf24',
                borderColor: 'rgba(245, 158, 11, 0.38)',
                fontWeight: 600,
              }}
            >
              Retry Loop
            </span>
          )}
          {currentIsMastered ? (
            <span
              className="chip"
              style={{
                fontSize: '0.72rem',
                background: 'rgba(16, 185, 129, 0.18)',
                color: '#34d399',
                borderColor: 'rgba(16, 185, 129, 0.4)',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
              }}
            >
              <CheckCircle2 size={12} /> Mastered
            </span>
          ) : (
            currentMasteryStreak > 0 && (
              <span
                className="chip"
                style={{
                  fontSize: '0.72rem',
                  background: 'rgba(56, 189, 248, 0.14)',
                  color: '#38bdf8',
                  borderColor: 'rgba(56, 189, 248, 0.3)',
                }}
              >
                {currentMasteryStreak}/{masteryTarget} to Master
              </span>
            )
          )}
          {figRef && figUrl && (
            <span className="chip" style={{ fontSize: '0.72rem', background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success-color)', borderColor: 'rgba(16, 185, 129, 0.25)' }}>
              Figure {figRef}
            </span>
          )}
        </div>

        {/* Figure (only when verified URL exists) */}
        {figRef && figUrl && (
          <div style={{ marginBottom: '0.9rem', textAlign: 'center' }}>
            <img
              src={figUrl}
              alt={`FAA Figure ${figRef}`}
              style={{
                maxWidth: '100%',
                maxHeight: '260px',
                objectFit: 'contain',
                borderRadius: '8px',
                border: '1px solid var(--glass-border)',
                cursor: 'pointer',
              }}
              onClick={() => {
                setSelectedFigure({ url: figUrl, number: figRef });
                setFigureModalOpen(true);
                sfx.playSelect();
              }}
            />
            <div style={{ marginTop: '0.3rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Figure {figRef} — Click to enlarge
            </div>
          </div>
        )}

        {/* Question Stem */}
        <h2 style={{ fontSize: '1.12rem', lineHeight: 1.45, marginBottom: '1rem', fontWeight: 600 }}>
          {currentQuestion.text}
        </h2>

        {/* Answer Options */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          {optionEntries.map(([key, text], idx) => {
            const isCorrectKey = key === currentQuestion.correct;
            const isWrongPicked = wrongKey === key;
            const revealCorrect =
              isCorrectKey &&
              (phase === 'correct' || phase === 'reinforce' || phase === 'reinforced' || peekMode);
            const highlightReinforce = phase === 'reinforce' && isCorrectKey;
            const isDisabledAfterDone = phase === 'correct' || phase === 'reinforced';

            let borderColor = 'var(--glass-border)';
            let bgColor = 'rgba(15, 23, 42, 0.45)';
            let letterColor = 'var(--text-secondary)';
            let letterBg = 'rgba(148, 163, 184, 0.12)';
            let opacity = 1;

            if (revealCorrect) {
              borderColor = '#10b981';
              bgColor = highlightReinforce ? 'rgba(16, 185, 129, 0.18)' : 'rgba(16, 185, 129, 0.11)';
              letterColor = '#10b981';
              letterBg = 'rgba(16, 185, 129, 0.2)';
            } else if (isWrongPicked) {
              borderColor = '#ef4444';
              bgColor = 'rgba(239, 68, 68, 0.12)';
              letterColor = '#ef4444';
              letterBg = 'rgba(239, 68, 68, 0.2)';
            } else if (isDisabledAfterDone || (phase === 'reinforce' && !isCorrectKey)) {
              opacity = 0.52;
            }

            return (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectOption(key)}
                onMouseEnter={() => !isDisabledAfterDone && sfx.playHover()}
                style={{
                  textAlign: 'left',
                  width: '100%',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.85rem',
                  padding: '0.95rem 1.05rem',
                  borderRadius: '12px',
                  border: `1.5px solid ${borderColor}`,
                  background: bgColor,
                  color: 'var(--text-primary)',
                  fontFamily: 'inherit',
                  fontSize: '0.95rem',
                  lineHeight: 1.4,
                  cursor: isDisabledAfterDone ? 'default' : 'pointer',
                  opacity,
                  transition: 'all 0.16s ease',
                  boxShadow: highlightReinforce ? '0 0 0 2px rgba(16, 185, 129, 0.3)' : 'none',
                }}
              >
                <span
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    color: letterColor,
                    background: letterBg,
                    border: `1px solid ${revealCorrect ? '#10b981' : isWrongPicked ? '#ef4444' : 'rgba(255,255,255,0.08)'}`,
                    flexShrink: 0,
                  }}
                >
                  {key}
                </span>
                <div style={{ flex: 1 }}>
                  <span>{text as string}</span>
                  {highlightReinforce && (
                    <div style={{ marginTop: '0.35rem', fontSize: '0.76rem', fontWeight: 700, color: '#34d399' }}>
                      Click this correct answer ({key} or {idx + 1}) to lock it in &amp; re-queue 2–3 cards later
                    </div>
                  )}
                  {peekMode && phase === 'answering' && isCorrectKey && (
                    <span
                      style={{
                        marginLeft: '0.5rem',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        color: '#34d399',
                        background: 'rgba(16, 185, 129, 0.18)',
                        border: '1px solid rgba(16, 185, 129, 0.35)',
                        padding: '0.1rem 0.4rem',
                        borderRadius: '999px',
                        verticalAlign: 'middle',
                      }}
                    >
                      ANSWER
                    </span>
                  )}
                </div>
                {revealCorrect && (phase !== 'answering' || peekMode) && (
                  <CheckCircle2 size={18} color="#10b981" style={{ flexShrink: 0, marginTop: '3px' }} />
                )}
                {isWrongPicked && (
                  <XCircle size={18} color="#ef4444" style={{ flexShrink: 0, marginTop: '3px' }} />
                )}
              </button>
            );
          })}
        </div>

        {/* Instant 1-Line Feedback / Explanation */}
        {(phase !== 'answering' || peekMode) && shortExplanation && (
          <div
            style={{
              marginTop: '0.9rem',
              padding: '0.75rem 0.95rem',
              borderRadius: '10px',
              background:
                phase === 'reinforce' || phase === 'reinforced'
                  ? 'rgba(245, 158, 11, 0.08)'
                  : 'rgba(16, 185, 129, 0.08)',
              border: `1px solid ${
                phase === 'reinforce' || phase === 'reinforced'
                  ? 'rgba(245, 158, 11, 0.3)'
                  : 'rgba(16, 185, 129, 0.25)'
              }`,
              fontSize: '0.86rem',
              lineHeight: 1.45,
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.25rem', color: phase === 'reinforce' || phase === 'reinforced' ? '#fbbf24' : '#34d399' }}>
              {phase === 'correct'
                ? currentIsMastered
                  ? 'Correct — Mastered!'
                  : `Correct — ${currentMasteryStreak}/${masteryTarget}`
                : phase === 'reinforce'
                ? `Answer is ${currentQuestion.correct} — Click ${currentQuestion.correct} to continue`
                : phase === 'reinforced'
                ? 'Locked In — Re-queued 2–3 cards later'
                : `Peek Mode · Answer: ${currentQuestion.correct}`}
            </div>
            <div style={{ color: 'var(--text-primary)', opacity: 0.92 }}>
              {showFullExp ? currentQuestion.explanation : shortExplanation}
              {hasMoreExplanation && (
                <button
                  type="button"
                  onClick={() => setShowFullExp((v) => !v)}
                  style={{
                    marginLeft: '0.45rem',
                    background: 'none',
                    border: 'none',
                    color: '#38bdf8',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {showFullExp ? 'Less' : 'Full explanation'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Action & Shortcut Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginTop: '0.7rem', flexShrink: 0, flexWrap: 'wrap' }}>
        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
          Keys: <strong>A/B/C</strong> or <strong>1/2/3</strong> answer · <strong>Enter/Space</strong> next · <strong>S</strong> shuffle
        </div>

        <button
          type="button"
          className={canAdvance ? 'btn-primary' : 'btn-secondary'}
          onClick={handleNext}
          disabled={!canAdvance}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            padding: '0.6rem 1.35rem',
            fontSize: '0.88rem',
            fontWeight: 600,
            opacity: canAdvance ? 1 : 0.5,
            cursor: canAdvance ? 'pointer' : 'not-allowed',
          }}
        >
          {phase === 'reinforce' ? `Click ${currentQuestion.correct} first` : 'Next'}
          {canAdvance && <ChevronRight size={16} />}
        </button>
      </div>

      {/* Figure Modal */}
      {selectedFigure && (
        <FigureModal
          isOpen={figureModalOpen}
          onClose={() => {
            setFigureModalOpen(false);
            setSelectedFigure(null);
          }}
          figureUrl={selectedFigure.url}
          figureNumber={selectedFigure.number}
        />
      )}
    </div>
  );
};
