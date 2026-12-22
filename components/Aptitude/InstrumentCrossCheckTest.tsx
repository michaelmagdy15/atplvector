import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ArrowLeft, Award, Gauge, Play, RotateCcw } from 'lucide-react';
import { AptitudeDifficulty } from './SlalomTrackingTest';

interface Props {
  onBack: () => void;
  onComplete: (scorePct: number) => void;
}

interface GaugeSpec {
  id: number;
  label: string;
  unit: string;
  min: number;
  max: number;
  safeMin: number;
  safeMax: number;
  normal: number;
}

const GAUGES: GaugeSpec[] = [
  { id: 0, label: 'ENG 1 N1', unit: '%', min: 40, max: 110, safeMin: 65, safeMax: 96, normal: 82 },
  { id: 1, label: 'ENG 1 EGT', unit: '°C', min: 400, max: 1000, safeMin: 520, safeMax: 840, normal: 690 },
  { id: 2, label: 'OIL PRESS', unit: 'PSI', min: 0, max: 120, safeMin: 35, safeMax: 95, normal: 62 },
  { id: 3, label: 'HYD SYS A', unit: 'PSI', min: 1500, max: 3500, safeMin: 2600, safeMax: 3200, normal: 2950 },
  { id: 4, label: 'IAS SPEED', unit: 'KT', min: 160, max: 360, safeMin: 220, safeMax: 315, normal: 265 },
  { id: 5, label: 'CABIN ΔP', unit: 'PSI', min: 0, max: 10, safeMin: 4.5, safeMax: 8.2, normal: 6.4 },
];

const BEST_SCORE_KEY = 'atplvector_instrument_scan_best_v1';

const DIFFICULTY_CFG: Record<
  AptitudeDifficulty,
  { label: string; duration: number; spawnEveryMs: number; expireMs: number }
> = {
  CADET: { label: 'Cadet', duration: 45, spawnEveryMs: 2800, expireMs: 4200 },
  FIRST_OFFICER: { label: 'First Officer', duration: 60, spawnEveryMs: 2000, expireMs: 3200 },
  CAPTAIN: { label: 'Captain', duration: 75, spawnEveryMs: 1450, expireMs: 2500 },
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

interface Anomaly {
  startedAt: number;
  direction: 'HIGH' | 'LOW';
}

export const InstrumentCrossCheckTest: React.FC<Props> = ({ onBack, onComplete }) => {
  const [difficulty, setDifficulty] = useState<AptitudeDifficulty>('CADET');
  const [phase, setPhase] = useState<'READY' | 'RUNNING' | 'DONE'>('READY');
  const [timeLeft, setTimeLeft] = useState(DIFFICULTY_CFG.CADET.duration);
  const [values, setValues] = useState<number[]>(() => GAUGES.map((g) => g.normal));
  const [anomalies, setAnomalies] = useState<Record<number, Anomaly>>({});
  const [cleared, setCleared] = useState(0);
  const [missed, setMissed] = useState(0);
  const [falseAlarms, setFalseAlarms] = useState(0);
  const [rtSamples, setRtSamples] = useState<number[]>([]);
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(BEST_SCORE_KEY);
      return saved ? Math.min(100, Math.max(0, Number(saved))) : 0;
    } catch {
      return 0;
    }
  });

  const statsRef = useRef({ cleared: 0, missed: 0, falseAlarms: 0 });
  const anomaliesRef = useRef<Record<number, Anomaly>>({});
  anomaliesRef.current = anomalies;

  const cfg = DIFFICULTY_CFG[difficulty];

  const startSession = useCallback(() => {
    const c = DIFFICULTY_CFG[difficulty];
    statsRef.current = { cleared: 0, missed: 0, falseAlarms: 0 };
    anomaliesRef.current = {};
    setValues(GAUGES.map((g) => g.normal));
    setAnomalies({});
    setCleared(0);
    setMissed(0);
    setFalseAlarms(0);
    setRtSamples([]);
    setTimeLeft(c.duration);
    setPhase('RUNNING');
  }, [difficulty]);

  const clearGauge = useCallback((id: number) => {
    if (phase !== 'RUNNING') return;
    const active = anomaliesRef.current[id];
    if (active) {
      const rt = (performance.now() - active.startedAt) / 1000;
      setRtSamples((r) => [...r, rt]);
      statsRef.current.cleared += 1;
      setCleared(statsRef.current.cleared);
      setAnomalies((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setValues((prev) => prev.map((v, i) => (i === id ? GAUGES[id].normal : v)));
    } else {
      statsRef.current.falseAlarms += 1;
      setFalseAlarms(statsRef.current.falseAlarms);
    }
  }, [phase]);

  // Keyboard 1-6 support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase !== 'RUNNING') return;
      const num = Number(e.key);
      if (num >= 1 && num <= 6) {
        clearGauge(num - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, clearGauge]);

  // Main countdown, needle jitter & anomaly spawner
  useEffect(() => {
    if (phase !== 'RUNNING') return;
    const endAt = performance.now() + cfg.duration * 1000;

    const timer = window.setInterval(() => {
      const rem = Math.max(0, (endAt - performance.now()) / 1000);
      setTimeLeft(Math.ceil(rem));

      // Expire unacknowledged anomalies
      const now = performance.now();
      const expiredIds: number[] = [];
      Object.entries(anomaliesRef.current).forEach(([k, anom]) => {
        if (now - anom.startedAt > cfg.expireMs) {
          expiredIds.push(Number(k));
        }
      });
      if (expiredIds.length > 0) {
        statsRef.current.missed += expiredIds.length;
        setMissed(statsRef.current.missed);
        setAnomalies((prev) => {
          const next = { ...prev };
          expiredIds.forEach((id) => delete next[id]);
          return next;
        });
      }

      // Gentle needle jitter inside safe band
      setValues((prev) =>
        prev.map((v, idx) => {
          const g = GAUGES[idx];
          const active = anomaliesRef.current[idx];
          if (active) {
            return active.direction === 'HIGH'
              ? g.safeMax + (g.max - g.safeMax) * 0.65
              : g.safeMin - (g.safeMin - g.min) * 0.65;
          }
          const span = g.safeMax - g.safeMin;
          const next = v + (Math.random() - 0.5) * span * 0.14;
          return Math.max(g.safeMin + span * 0.08, Math.min(g.safeMax - span * 0.08, next));
        })
      );

      if (rem <= 0) {
        window.clearInterval(timer);
        const totalEvents = statsRef.current.cleared + statsRef.current.missed;
        const raw = totalEvents > 0 ? (statsRef.current.cleared / totalEvents) * 100 : 100;
        const penalty = statsRef.current.falseAlarms * 5;
        const pct = Math.max(0, Math.min(100, Math.round(raw - penalty)));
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
      }
    }, 180);

    const spawner = window.setInterval(() => {
      const idleIds = GAUGES.map((g) => g.id).filter((id) => !anomaliesRef.current[id]);
      if (idleIds.length === 0) return;
      const pick = idleIds[Math.floor(Math.random() * idleIds.length)];
      const direction: 'HIGH' | 'LOW' = Math.random() > 0.5 ? 'HIGH' : 'LOW';
      setAnomalies((prev) => ({
        ...prev,
        [pick]: { startedAt: performance.now(), direction },
      }));
    }, cfg.spawnEveryMs);

    return () => {
      window.clearInterval(timer);
      window.clearInterval(spawner);
    };
  }, [phase, cfg, bestScore, onComplete]);

  const totalEvents = cleared + missed;
  const currentScorePct = Math.max(
    0,
    Math.min(100, Math.round((totalEvents > 0 ? (cleared / totalEvents) * 100 : 100) - falseAlarms * 5))
  );
  const avgRt = rtSamples.length > 0 ? (rtSamples.reduce((a, b) => a + b, 0) / rtSamples.length).toFixed(2) : '—';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8 font-sans">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={onBack}
            className="inline-flex items-center px-3.5 py-2 bg-slate-900 hover:bg-slate-800 rounded-xl border border-white/10 text-xs font-bold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Free Aptitude Suite
          </button>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              CLEARED: <strong className="text-emerald-400">{cleared}</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              MISSED: <strong className={missed > 0 ? 'text-rose-400' : 'text-slate-300'}>{missed}</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              FALSE: <strong className={falseAlarms > 0 ? 'text-amber-400' : 'text-slate-300'}>{falseAlarms}</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              TIME: <strong className="text-amber-400">{timeLeft}s</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-teal-500/30 text-teal-300">
              BEST: {bestScore}%
            </span>
          </div>
        </div>

        {/* Difficulty Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/90 border border-white/10">
          <div className="flex items-center gap-2.5">
            <Gauge className="w-5 h-5 text-teal-400" />
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-white">Instrument Cross-Check Scan</h2>
              <p className="text-[11px] text-slate-400">
                Scan all 6 live cockpit dials and click (or press keys 1–6) any gauge that drifts outside its green safe band.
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
                  setTimeLeft(DIFFICULTY_CFG[lvl].duration);
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                  difficulty === lvl
                    ? 'bg-teal-500 text-slate-950 border-teal-400'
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
            <Gauge className="w-12 h-12 text-teal-400 mx-auto" />
            <h3 className="text-2xl font-black text-white">6-Dial Rapid Monitoring ({cfg.label})</h3>
            <p className="text-sm text-slate-400 max-w-lg mx-auto leading-relaxed">
              Every few seconds, one of the six aircraft system gauges will drift into an out-of-range HIGH or LOW exceedance. Click the gauge immediately (or press <strong>1–6</strong>) to acknowledge and reset it before it times out. False clicks deduct 5%.
            </p>
            <button
              onClick={startSession}
              className="inline-flex items-center gap-2 px-7 py-3 bg-teal-500 hover:bg-teal-400 text-slate-950 font-black rounded-xl text-sm uppercase tracking-wider cursor-pointer"
            >
              <Play className="w-4 h-4" /> Start Cross-Check
            </button>
          </div>
        )}

        {phase === 'RUNNING' && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {GAUGES.map((g, idx) => {
              const val = values[idx];
              const isOut = Boolean(anomalies[idx]);
              const pct = Math.max(0, Math.min(100, ((val - g.min) / (g.max - g.min)) * 100));
              const angleDeg = -120 + (pct / 100) * 240;
              const safeStartPct = ((g.safeMin - g.min) / (g.max - g.min)) * 100;
              const safeWidthPct = ((g.safeMax - g.safeMin) / (g.max - g.min)) * 100;

              return (
                <button
                  key={g.id}
                  onClick={() => clearGauge(g.id)}
                  className={`p-5 rounded-2xl border-2 transition-all text-left cursor-pointer space-y-3 ${
                    isOut
                      ? 'bg-rose-950/50 border-rose-500 shadow-lg shadow-rose-500/25'
                      : 'bg-slate-900 border-white/10 hover:border-teal-400/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="font-bold text-slate-300">
                      [{idx + 1}] {g.label}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded font-black text-[10px] ${
                        isOut ? 'bg-rose-500 text-white' : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {isOut ? anomalies[idx].direction : 'NORM'}
                    </span>
                  </div>

                  {/* Dial visualization */}
                  <div className="relative w-28 h-28 mx-auto rounded-full bg-slate-950 border-2 border-slate-700 flex items-center justify-center">
                    <div
                      style={{ transform: `rotate(${angleDeg}deg)` }}
                      className="w-full h-full absolute inset-0 flex justify-center pt-2 transition-transform duration-150"
                    >
                      <div className={`w-1 h-12 rounded-full ${isOut ? 'bg-rose-400' : 'bg-cyan-300'}`} />
                    </div>
                    <div className="w-3.5 h-3.5 rounded-full bg-slate-300 z-10" />
                    <div className="absolute bottom-3 text-xs font-mono font-black text-white">
                      {g.unit === 'PSI' && g.max <= 10 ? val.toFixed(1) : Math.round(val)}
                      <span className="text-[10px] text-slate-400 ml-0.5">{g.unit}</span>
                    </div>
                  </div>

                  {/* Linear Safe-Band Bar */}
                  <div className="relative h-2 bg-slate-950 rounded-full overflow-hidden border border-white/10">
                    <div
                      style={{ left: `${safeStartPct}%`, width: `${safeWidthPct}%` }}
                      className="absolute top-0 bottom-0 bg-emerald-500/35"
                    />
                    <div
                      style={{ left: `${pct}%` }}
                      className={`absolute top-0 bottom-0 w-1.5 -ml-0.5 rounded ${
                        isOut ? 'bg-rose-400' : 'bg-cyan-300'
                      }`}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-slate-500">
                    <span>MIN {g.safeMin}</span>
                    <span>MAX {g.safeMax}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {phase === 'DONE' && (
          <div className="rounded-2xl bg-slate-900 border border-white/10 p-8 text-center space-y-5">
            <Award className="w-14 h-14 text-teal-400 mx-auto" />
            <h3 className="text-3xl font-black text-white">Cross-Check Scan Complete</h3>
            <div className="grid grid-cols-3 gap-3 max-w-md mx-auto font-mono">
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <div className="text-[10px] text-slate-400">SCORE</div>
                <div className="text-xl font-black text-emerald-400">{currentScorePct}%</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <div className="text-[10px] text-slate-400">AVG RT</div>
                <div className="text-xl font-black text-cyan-400">{avgRt}s</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <div className="text-[10px] text-slate-400">MISSED / FALSE</div>
                <div className="text-xl font-black text-rose-400">
                  {missed} / {falseAlarms}
                </div>
              </div>
            </div>
            <p className="text-slate-300">
              Stanine: <span className="text-teal-400 font-bold">{calcStanine(currentScorePct)} / 9</span>
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                onClick={startSession}
                className="inline-flex items-center gap-2 px-6 py-3 bg-teal-500 hover:bg-teal-400 text-slate-950 font-black rounded-xl text-sm cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" /> Scan Again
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

export default InstrumentCrossCheckTest;
