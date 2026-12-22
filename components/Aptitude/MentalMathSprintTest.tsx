import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ArrowLeft, Award, Play, RotateCcw, Zap } from 'lucide-react';
import { AptitudeDifficulty } from './SlalomTrackingTest';

interface Props {
  onBack: () => void;
  onComplete: (scorePct: number) => void;
}

interface SprintQuestion {
  tag: string;
  prompt: string;
  answer: number;
  options: number[];
  unit?: string;
}

const BEST_SCORE_KEY = 'atplvector_mental_math_sprint_best_v1';

const DIFFICULTY_CFG: Record<
  AptitudeDifficulty,
  { label: string; totalQuestions: number; secondsPerQ: number; tier: 1 | 2 | 3 }
> = {
  CADET: { label: 'Cadet', totalQuestions: 15, secondsPerQ: 10, tier: 1 },
  FIRST_OFFICER: { label: 'First Officer', totalQuestions: 20, secondsPerQ: 7, tier: 2 },
  CAPTAIN: { label: 'Captain', totalQuestions: 25, secondsPerQ: 5, tier: 3 },
};

const calcStanine = (pct: number): number => {
  if (pct >= 93) return 9;
  if (pct >= 85) return 8;
  if (pct >= 75) return 7;
  if (pct >= 62) return 6;
  if (pct >= 48) return 5;
  if (pct >= 35) return 4;
  if (pct >= 22) return 3;
  if (pct >= 10) return 2;
  return 1;
};

const randInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;

const makeOptions = (answer: number, step: number): number[] => {
  const set = new Set<number>([answer]);
  while (set.size < 4) {
    const mult = randInt(1, 3) * (Math.random() > 0.5 ? 1 : -1);
    const candidate = answer + mult * step;
    if (candidate >= 0 && candidate !== answer) set.add(candidate);
  }
  return Array.from(set).sort((a, b) => a - b);
};

const generateSprintQuestion = (tier: 1 | 2 | 3): SprintQuestion => {
  const type = randInt(0, tier === 1 ? 3 : 4);

  if (type === 0) {
    // Reciprocal Heading
    const hdg = randInt(1, 359);
    const ans = hdg <= 180 ? hdg + 180 : hdg - 180;
    const opts = new Set<number>([ans]);
    while (opts.size < 4) {
      const delta = [10, -10, 20, -20, 30, -30][randInt(0, 5)];
      const cand = ((ans + delta - 1 + 360) % 360) + 1;
      opts.add(cand);
    }
    return {
      tag: 'RECIPROCAL HDG',
      prompt: `Reciprocal of ${String(hdg).padStart(3, '0')}° = ?`,
      answer: ans,
      options: Array.from(opts).sort((a, b) => a - b),
      unit: '°',
    };
  }

  if (type === 1) {
    // Speed / Distance / Time
    const nmPerMin = tier === 1 ? randInt(2, 6) : randInt(3, 9);
    const gs = nmPerMin * 60;
    const mins = [6, 10, 12, 15, 18, 20, 24, 30][randInt(0, 7)];
    const ans = nmPerMin * mins;
    return {
      tag: 'SDT DISTANCE',
      prompt: `GS ${gs} kt for ${mins} min = ?`,
      answer: ans,
      options: makeOptions(ans, nmPerMin * 2),
      unit: ' NM',
    };
  }

  if (type === 2) {
    // Percentage Mental Math
    const pct = [10, 15, 20, 25, 30, 40][randInt(0, tier === 1 ? 3 : 5)];
    const base = randInt(2, 12) * 20;
    const ans = (base * pct) / 100;
    return {
      tag: 'PERCENTAGE',
      prompt: `${pct}% of ${base} = ?`,
      answer: ans,
      options: makeOptions(ans, Math.max(2, Math.round(ans * 0.2))),
    };
  }

  if (type === 3) {
    // 2-Digit Arithmetic
    const a = randInt(tier === 1 ? 12 : 24, tier === 1 ? 49 : 95);
    const b = randInt(tier === 1 ? 8 : 14, tier === 1 ? 38 : 79);
    const add = Math.random() > 0.45;
    if (add) {
      return {
        tag: 'ARITHMETIC',
        prompt: `${a} + ${b} = ?`,
        answer: a + b,
        options: makeOptions(a + b, randInt(1, 3) * 2),
      };
    }
    const big = Math.max(a, b);
    const small = Math.min(a, b);
    return {
      tag: 'ARITHMETIC',
      prompt: `${big} − ${small} = ?`,
      answer: big - small,
      options: makeOptions(big - small, randInt(1, 3) * 2),
    };
  }

  // 3-to-1 Descent TOD (tier >= 2)
  const flStart = randInt(20, 39) * 10;
  const flEnd = randInt(3, 14) * 10;
  const deltaThousands = (flStart - flEnd) / 10;
  const ans = deltaThousands * 3;
  return {
    tag: '3-TO-1 TOD',
    prompt: `FL${flStart} → FL${flEnd} (3:1 rule) = ?`,
    answer: ans,
    options: makeOptions(ans, 6),
    unit: ' NM',
  };
};

export const MentalMathSprintTest: React.FC<Props> = ({ onBack, onComplete }) => {
  const [difficulty, setDifficulty] = useState<AptitudeDifficulty>('CADET');
  const [phase, setPhase] = useState<'READY' | 'RUNNING' | 'DONE'>('READY');
  const [qIndex, setQIndex] = useState(0);
  const [currentQ, setCurrentQ] = useState<SprintQuestion>(() => generateSprintQuestion(1));
  const [qTimeLeft, setQTimeLeft] = useState(DIFFICULTY_CFG.CADET.secondsPerQ);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);
  const [feedback, setFeedback] = useState<'CORRECT' | 'WRONG' | 'TIMEOUT' | null>(null);
  const [rtSamples, setRtSamples] = useState<number[]>([]);
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(BEST_SCORE_KEY);
      return saved ? Math.min(100, Math.max(0, Number(saved))) : 0;
    } catch {
      return 0;
    }
  });

  const qStartRef = useRef(0);
  const advanceRef = useRef<number | null>(null);
  const cfg = DIFFICULTY_CFG[difficulty];

  const finishSprint = useCallback(
    (finalCorrect: number) => {
      const pct = Math.round((finalCorrect / cfg.totalQuestions) * 100);
      setPhase('DONE');
      if (pct > bestScore) {
        setBestScore(pct);
        try {
          localStorage.setItem(BEST_SCORE_KEY, String(pct));
        } catch {
          // ignore
        }
      }
      onComplete(pct);
    },
    [cfg.totalQuestions, bestScore, onComplete]
  );

  const startSprint = useCallback(() => {
    const c = DIFFICULTY_CFG[difficulty];
    setQIndex(0);
    setCorrectCount(0);
    setStreak(0);
    setMaxStreak(0);
    setRtSamples([]);
    setFeedback(null);
    setCurrentQ(generateSprintQuestion(c.tier));
    setQTimeLeft(c.secondsPerQ);
    qStartRef.current = performance.now();
    setPhase('RUNNING');
  }, [difficulty]);

  const queueNext = useCallback(
    (nextIndex: number, nextCorrect: number) => {
      if (advanceRef.current) window.clearTimeout(advanceRef.current);
      advanceRef.current = window.setTimeout(() => {
        if (nextIndex >= cfg.totalQuestions) {
          finishSprint(nextCorrect);
        } else {
          setQIndex(nextIndex);
          setCurrentQ(generateSprintQuestion(cfg.tier));
          setQTimeLeft(cfg.secondsPerQ);
          setFeedback(null);
          qStartRef.current = performance.now();
        }
      }, 420);
    },
    [cfg.totalQuestions, cfg.tier, cfg.secondsPerQ, finishSprint]
  );

  useEffect(() => {
    return () => {
      if (advanceRef.current) window.clearTimeout(advanceRef.current);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'RUNNING' || feedback !== null) return;
    const timer = window.setInterval(() => {
      setQTimeLeft((prev) => {
        if (prev <= 0.1) {
          window.clearInterval(timer);
          setFeedback('TIMEOUT');
          setStreak(0);
          queueNext(qIndex + 1, correctCount);
          return 0;
        }
        return Math.max(0, Number((prev - 0.1).toFixed(1)));
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [phase, feedback, qIndex, correctCount, queueNext]);

  const handlePick = (val: number) => {
    if (phase !== 'RUNNING' || feedback !== null) return;
    const rt = (performance.now() - qStartRef.current) / 1000;
    setRtSamples((r) => [...r, rt]);
    if (val === currentQ.answer) {
      const nc = correctCount + 1;
      const ns = streak + 1;
      setCorrectCount(nc);
      setStreak(ns);
      if (ns > maxStreak) setMaxStreak(ns);
      setFeedback('CORRECT');
      queueNext(qIndex + 1, nc);
    } else {
      setStreak(0);
      setFeedback('WRONG');
      queueNext(qIndex + 1, correctCount);
    }
  };

  const avgRt = rtSamples.length > 0 ? (rtSamples.reduce((a, b) => a + b, 0) / rtSamples.length).toFixed(2) : '—';
  const finalPct = Math.round((correctCount / cfg.totalQuestions) * 100);
  const timerPct = Math.max(0, Math.min(100, (qTimeLeft / cfg.secondsPerQ) * 100));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8 font-sans">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={onBack}
            className="inline-flex items-center px-3.5 py-2 bg-slate-900 hover:bg-slate-800 rounded-xl border border-white/10 text-xs font-bold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Free Aptitude Suite
          </button>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              Q: <strong className="text-cyan-400">{Math.min(qIndex + 1, cfg.totalQuestions)}/{cfg.totalQuestions}</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              STREAK: <strong className="text-amber-400">{streak}</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              SCORE: <strong className="text-emerald-400">{correctCount}</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-sky-500/30 text-sky-300">
              BEST: {bestScore}%
            </span>
          </div>
        </div>

        {/* Difficulty Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/90 border border-white/10">
          <div className="flex items-center gap-2.5">
            <Zap className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-white">Speed Mental Arithmetic Sprint</h2>
              <p className="text-[11px] text-slate-400">
                Rapid-fire SDT, reciprocal headings, percentages, 3-to-1 TOD, and 2-digit math under countdown pressure.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {(['CADET', 'FIRST_OFFICER', 'CAPTAIN'] as AptitudeDifficulty[]).map((lvl) => (
              <button
                key={lvl}
                disabled={phase === 'RUNNING'}
                onClick={() => {
                  setDifficulty(lvl);
                  setQTimeLeft(DIFFICULTY_CFG[lvl].secondsPerQ);
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                  difficulty === lvl
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-950 text-slate-400 border-white/10 hover:text-white'
                }`}
              >
                {DIFFICULTY_CFG[lvl].label}
              </button>
            ))}
          </div>
        </div>

        {phase === 'READY' && (
          <div className="rounded-2xl bg-slate-900 border border-white/10 p-8 text-center space-y-5">
            <Zap className="w-12 h-12 text-amber-400 mx-auto" />
            <h3 className="text-2xl font-black text-white">Mental Math Sprint ({cfg.label})</h3>
            <p className="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">
              Answer <strong>{cfg.totalQuestions} rapid-fire questions</strong> with <strong>{cfg.secondsPerQ}s per question</strong>. Built from scratch to train flight-deck mental calculation speed and streak consistency.
            </p>
            <button
              onClick={startSprint}
              className="inline-flex items-center gap-2 px-7 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-sm uppercase tracking-wider cursor-pointer"
            >
              <Play className="w-4 h-4" /> Start Sprint
            </button>
          </div>
        )}

        {phase === 'RUNNING' && (
          <div className="rounded-2xl bg-slate-900 border border-white/10 p-6 md:p-8 space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="px-2.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold">
                  {currentQ.tag}
                </span>
                <span className={qTimeLeft <= 2 ? 'text-rose-400 font-bold' : 'text-slate-300'}>
                  {qTimeLeft.toFixed(1)}s remaining
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden border border-white/10">
                <div
                  style={{ width: `${timerPct}%` }}
                  className={`h-full transition-all duration-100 ${
                    timerPct > 45 ? 'bg-emerald-400' : timerPct > 20 ? 'bg-amber-400' : 'bg-rose-500'
                  }`}
                />
              </div>
            </div>

            <div className="text-center py-6">
              <div className="text-3xl md:text-5xl font-black font-mono tracking-tight text-white">
                {currentQ.prompt}
              </div>
              {feedback && (
                <div
                  className={`mt-3 text-xs font-mono font-bold uppercase tracking-wider ${
                    feedback === 'CORRECT' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {feedback === 'CORRECT'
                    ? 'CORRECT!'
                    : feedback === 'TIMEOUT'
                    ? `TIME UP — ANSWER: ${currentQ.answer}${currentQ.unit || ''}`
                    : `INCORRECT — ANSWER: ${currentQ.answer}${currentQ.unit || ''}`}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              {currentQ.options.map((opt) => {
                const isCorrect = opt === currentQ.answer;
                return (
                  <button
                    key={opt}
                    disabled={feedback !== null}
                    onClick={() => handlePick(opt)}
                    className={`py-5 rounded-xl font-mono text-2xl font-black border transition-all cursor-pointer ${
                      feedback === null
                        ? 'bg-slate-950 hover:bg-slate-800 border-white/10 hover:border-amber-400/60 text-white'
                        : isCorrect
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'bg-slate-950/50 border-white/5 text-slate-600'
                    }`}
                  >
                    {currentQ.unit === '°' ? String(opt).padStart(3, '0') : opt}
                    {currentQ.unit || ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {phase === 'DONE' && (
          <div className="rounded-2xl bg-slate-900 border border-white/10 p-8 text-center space-y-5">
            <Award className="w-14 h-14 text-amber-400 mx-auto" />
            <h3 className="text-3xl font-black text-white">Mental Math Sprint Complete</h3>
            <div className="grid grid-cols-3 gap-3 max-w-md mx-auto font-mono">
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <div className="text-[10px] text-slate-400">ACCURACY</div>
                <div className="text-xl font-black text-emerald-400">{finalPct}%</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <div className="text-[10px] text-slate-400">AVG RT</div>
                <div className="text-xl font-black text-cyan-400">{avgRt}s</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <div className="text-[10px] text-slate-400">MAX STREAK</div>
                <div className="text-xl font-black text-amber-400">{maxStreak}</div>
              </div>
            </div>
            <p className="text-slate-300">
              Result: <strong>{correctCount}/{cfg.totalQuestions}</strong> —{' '}
              <span className="text-amber-400 font-bold">Stanine {calcStanine(finalPct)} / 9</span>
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                onClick={startSprint}
                className="inline-flex items-center gap-2 px-6 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl text-sm cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" /> Run Sprint Again
              </button>
              <button
                onClick={onBack}
                className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-sm cursor-pointer"
              >
                Return to Hub
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MentalMathSprintTest;
