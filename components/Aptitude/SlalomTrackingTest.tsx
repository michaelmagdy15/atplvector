import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowLeft, Award, Gamepad2, Navigation, Play, RotateCcw } from 'lucide-react';

export type AptitudeDifficulty = 'CADET' | 'FIRST_OFFICER' | 'CAPTAIN';

interface Props {
  onBack: () => void;
  onComplete: (scorePct: number) => void;
}

const BEST_SCORE_KEY = 'atplvector_slalom_tracking_best_v1';

const DIFFICULTY_CFG: Record<
  AptitudeDifficulty,
  { label: string; duration: number; scrollSpeed: number; corridorHalfWidth: number; waveAmp: number; waveFreq: number }
> = {
  CADET: {
    label: 'Cadet',
    duration: 45,
    scrollSpeed: 170,
    corridorHalfWidth: 68,
    waveAmp: 120,
    waveFreq: 0.0085,
  },
  FIRST_OFFICER: {
    label: 'First Officer',
    duration: 60,
    scrollSpeed: 230,
    corridorHalfWidth: 52,
    waveAmp: 155,
    waveFreq: 0.011,
  },
  CAPTAIN: {
    label: 'Captain',
    duration: 75,
    scrollSpeed: 295,
    corridorHalfWidth: 40,
    waveAmp: 185,
    waveFreq: 0.014,
  },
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

const getCenterAtDistance = (d: number, width: number, cfg: (typeof DIFFICULTY_CFG)[AptitudeDifficulty]) => {
  const mid = width / 2;
  const raw =
    Math.sin(d * cfg.waveFreq) * cfg.waveAmp * 0.62 +
    Math.sin(d * cfg.waveFreq * 2.13 + 1.1) * cfg.waveAmp * 0.28 +
    Math.cos(d * cfg.waveFreq * 0.57 + 2.4) * cfg.waveAmp * 0.18;
  const margin = cfg.corridorHalfWidth + 28;
  return Math.max(margin, Math.min(width - margin, mid + raw));
};

export const SlalomTrackingTest: React.FC<Props> = ({ onBack, onComplete }) => {
  const [difficulty, setDifficulty] = useState<AptitudeDifficulty>('CADET');
  const [phase, setPhase] = useState<'READY' | 'RUNNING' | 'DONE'>('READY');
  const [timeLeft, setTimeLeft] = useState(DIFFICULTY_CFG.CADET.duration);
  const [liveScore, setLiveScore] = useState(100);
  const [edgeHits, setEdgeHits] = useState(0);
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(BEST_SCORE_KEY);
      return saved ? Math.min(100, Math.max(0, Number(saved))) : 0;
    } catch {
      return 0;
    }
  });
  const [gamepadActive, setGamepadActive] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });
  const simRef = useRef({
    distance: 0,
    playerX: 340,
    targetX: 340,
    pointerActive: false,
    frames: 0,
    scoreSum: 0,
    outsideFrames: 0,
    wasOutside: false,
    edgeHits: 0,
    lastTs: 0,
    startTs: 0,
  });

  const cfg = DIFFICULTY_CFG[difficulty];

  const startRun = useCallback(() => {
    const c = DIFFICULTY_CFG[difficulty];
    simRef.current = {
      distance: 0,
      playerX: 340,
      targetX: 340,
      pointerActive: false,
      frames: 0,
      scoreSum: 0,
      outsideFrames: 0,
      wasOutside: false,
      edgeHits: 0,
      lastTs: performance.now(),
      startTs: performance.now(),
    };
    setTimeLeft(c.duration);
    setLiveScore(100);
    setEdgeHits(0);
    setPhase('RUNNING');
  }, [difficulty]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        keysRef.current.left = true;
        simRef.current.pointerActive = false;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        keysRef.current.right = true;
        simRef.current.pointerActive = false;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
    };
    const onGamepad = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      setGamepadActive(Boolean(pads && Array.from(pads).some((p) => p && p.connected)));
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('gamepadconnected', onGamepad);
    window.addEventListener('gamepaddisconnected', onGamepad);
    onGamepad();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('gamepadconnected', onGamepad);
      window.removeEventListener('gamepaddisconnected', onGamepad);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'RUNNING') return;

    let rafId = 0;
    const W = 680;
    const H = 400;
    const playerY = H - 88;
    let lastHudUpdate = 0;

    const tick = (now: number) => {
      const sim = simRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (now - sim.lastTs) / 1000));
      sim.lastTs = now;

      const elapsed = (now - sim.startTs) / 1000;
      const remaining = Math.max(0, cfg.duration - elapsed);

      // Gamepad axis input
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const activePad = pads ? Array.from(pads).find((p) => p && p.connected) : null;
      let moveDir = 0;
      if (activePad && Math.abs(activePad.axes[0] || 0) > 0.08) {
        moveDir = activePad.axes[0];
        sim.pointerActive = false;
      } else {
        if (keysRef.current.left) moveDir -= 1;
        if (keysRef.current.right) moveDir += 1;
      }

      if (moveDir !== 0) {
        sim.playerX = Math.max(24, Math.min(W - 24, sim.playerX + moveDir * 360 * dt));
      } else if (sim.pointerActive) {
        sim.playerX += (sim.targetX - sim.playerX) * Math.min(1, dt * 18);
      }

      sim.distance += cfg.scrollSpeed * dt;

      // Evaluate alignment at aircraft Y
      const corridorCenterAtPlayer = getCenterAtDistance(sim.distance + (H - playerY), W, cfg);
      const error = Math.abs(sim.playerX - corridorCenterAtPlayer);
      const normalizedErr = error / cfg.corridorHalfWidth;
      const frameScore = normalizedErr <= 1 ? Math.max(40, 100 - normalizedErr * 60) : Math.max(0, 30 - (normalizedErr - 1) * 35);
      sim.frames += 1;
      sim.scoreSum += frameScore;

      const isOutside = error > cfg.corridorHalfWidth;
      if (isOutside) {
        sim.outsideFrames += 1;
        if (!sim.wasOutside) {
          sim.edgeHits += 1;
        }
      }
      sim.wasOutside = isOutside;

      // Render canvas
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, W, H);
        const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
        bgGrad.addColorStop(0, '#040a14');
        bgGrad.addColorStop(1, '#0b1628');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // Subtle scrolling horizon grid
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.lineWidth = 1;
        const gridStep = 40;
        const offsetY = sim.distance % gridStep;
        for (let y = offsetY; y < H; y += gridStep) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
          ctx.stroke();
        }
        for (let x = 0; x < W; x += 68) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
          ctx.stroke();
        }

        // Draw corridor fill
        ctx.beginPath();
        const step = 8;
        for (let y = 0; y <= H; y += step) {
          const cx = getCenterAtDistance(sim.distance + (H - y), W, cfg);
          const lx = cx - cfg.corridorHalfWidth;
          if (y === 0) ctx.moveTo(lx, y);
          else ctx.lineTo(lx, y);
        }
        for (let y = H; y >= 0; y -= step) {
          const cx = getCenterAtDistance(sim.distance + (H - y), W, cfg);
          ctx.lineTo(cx + cfg.corridorHalfWidth, y);
        }
        ctx.closePath();
        ctx.fillStyle = isOutside ? 'rgba(244, 63, 94, 0.14)' : 'rgba(16, 185, 129, 0.11)';
        ctx.fill();

        // Draw dashed centerline
        ctx.beginPath();
        for (let y = 0; y <= H; y += step) {
          const cx = getCenterAtDistance(sim.distance + (H - y), W, cfg);
          if (y === 0) ctx.moveTo(cx, y);
          else ctx.lineTo(cx, y);
        }
        ctx.setLineDash([8, 8]);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);

        // Draw left & right boundary walls
        const drawWall = (side: -1 | 1) => {
          ctx.beginPath();
          for (let y = 0; y <= H; y += step) {
            const cx = getCenterAtDistance(sim.distance + (H - y), W, cfg);
            const wx = cx + side * cfg.corridorHalfWidth;
            if (y === 0) ctx.moveTo(wx, y);
            else ctx.lineTo(wx, y);
          }
          ctx.strokeStyle = isOutside ? '#fb7185' : '#22d3ee';
          ctx.lineWidth = 3.5;
          ctx.stroke();
        };
        drawWall(-1);
        drawWall(1);

        // Draw distance gates
        const gateSpacing = 140;
        const firstGate = Math.ceil(sim.distance / gateSpacing) * gateSpacing;
        for (let gd = firstGate; gd < sim.distance + H + gateSpacing; gd += gateSpacing) {
          const gy = H - (gd - sim.distance);
          if (gy < -10 || gy > H + 10) continue;
          const gcx = getCenterAtDistance(gd, W, cfg);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(gcx - cfg.corridorHalfWidth - 6, gy - 3, 12, 6);
          ctx.fillRect(gcx + cfg.corridorHalfWidth - 6, gy - 3, 12, 6);
        }

        // Draw player aircraft chevron
        const px = sim.playerX;
        ctx.save();
        ctx.translate(px, playerY);
        ctx.fillStyle = isOutside ? '#f43f5e' : '#f8fafc';
        ctx.strokeStyle = isOutside ? '#fecdd3' : '#22d3ee';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -16);
        ctx.lineTo(22, 10);
        ctx.lineTo(6, 7);
        ctx.lineTo(4, 15);
        ctx.lineTo(10, 20);
        ctx.lineTo(-10, 20);
        ctx.lineTo(-4, 15);
        ctx.lineTo(-6, 7);
        ctx.lineTo(-22, 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Lateral error indicator line
        ctx.beginPath();
        ctx.moveTo(px, playerY);
        ctx.lineTo(corridorCenterAtPlayer, playerY);
        ctx.strokeStyle = isOutside ? 'rgba(244,63,94,0.85)' : 'rgba(52,211,153,0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      if (now - lastHudUpdate > 120) {
        lastHudUpdate = now;
        const pct = Math.max(0, Math.min(100, Math.round(sim.scoreSum / Math.max(1, sim.frames))));
        setTimeLeft(Math.ceil(remaining));
        setLiveScore(pct);
        setEdgeHits(sim.edgeHits);
      }

      if (remaining <= 0) {
        const finalPct = Math.max(0, Math.min(100, Math.round(sim.scoreSum / Math.max(1, sim.frames))));
        setLiveScore(finalPct);
        setEdgeHits(sim.edgeHits);
        setTimeLeft(0);
        setPhase('DONE');
        if (finalPct > bestScore) {
          setBestScore(finalPct);
          try {
            localStorage.setItem(BEST_SCORE_KEY, String(finalPct));
          } catch {
            // ignore storage quota errors
          }
        }
        onComplete(finalPct);
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase, cfg, bestScore, onComplete]);

  const handlePointer = (clientX: number, rect: DOMRect) => {
    const scaleX = 680 / rect.width;
    const x = (clientX - rect.left) * scaleX;
    simRef.current.targetX = Math.max(24, Math.min(656, x));
    simRef.current.pointerActive = true;
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8 font-sans">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={onBack}
            className="inline-flex items-center px-3.5 py-2 bg-slate-900 hover:bg-slate-800 rounded-xl border border-white/10 text-xs font-bold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Free Aptitude Suite
          </button>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              PRECISION: <strong className="text-cyan-400">{liveScore}%</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              EDGE HITS: <strong className={edgeHits > 0 ? 'text-rose-400' : 'text-emerald-400'}>{edgeHits}</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-white/10">
              TIME: <strong className="text-amber-400">{timeLeft}s</strong>
            </span>
            <span className="px-3 py-1.5 bg-slate-900 rounded-lg border border-cyan-500/30 text-cyan-300">
              BEST: {bestScore}%
            </span>
          </div>
        </div>

        {/* Difficulty Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900/90 border border-white/10">
          <div className="flex items-center gap-2.5">
            <Navigation className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="text-sm font-black uppercase tracking-wider text-white">Slalom Corridor Tracking</h2>
              <p className="text-[11px] text-slate-400">
                Stay centered inside the scrolling winding corridor using Mouse, Touch, Arrow/A-D keys, or USB stick.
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
                    ? 'bg-cyan-500 text-slate-950 border-cyan-400'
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
            <Navigation className="w-12 h-12 text-cyan-400 mx-auto" />
            <h3 className="text-2xl font-black text-white">Ready for Slalom Tracking ({cfg.label})</h3>
            <p className="text-sm text-slate-400 max-w-lg mx-auto leading-relaxed">
              Anticipate upcoming bends in the corridor and guide the aircraft chevron smoothly down the dashed centerline. Duration: <strong>{cfg.duration}s</strong>. Every boundary excursion counts as an edge hit and lowers your tracking score.
            </p>
            <div className="inline-flex items-center gap-2 text-xs font-mono text-cyan-300 bg-black/40 px-3 py-1.5 rounded-lg border border-cyan-500/20">
              <Gamepad2 className="w-4 h-4" />
              {gamepadActive ? 'USB JOYSTICK DETECTED' : 'MOUSE / TOUCH / A-D / ARROW KEYS'}
            </div>
            <div>
              <button
                onClick={startRun}
                className="inline-flex items-center gap-2 px-7 py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black rounded-xl text-sm uppercase tracking-wider cursor-pointer transition-all"
              >
                <Play className="w-4 h-4" /> Start Slalom Run
              </button>
            </div>
          </div>
        )}

        {phase === 'RUNNING' && (
          <div className="rounded-2xl bg-slate-900 border border-white/10 p-4 space-y-3 text-center">
            <canvas
              ref={canvasRef}
              width={680}
              height={400}
              onMouseMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
              onTouchMove={(e) => {
                const t = e.touches[0];
                if (t) handlePointer(t.clientX, e.currentTarget.getBoundingClientRect());
              }}
              className="mx-auto rounded-xl border-2 border-slate-700 w-full max-w-[680px] h-auto touch-none cursor-crosshair"
            />
            <div className="text-[11px] font-mono text-slate-400">
              {gamepadActive ? 'USB STICK ACTIVE' : 'MOVE POINTER OR HOLD A / D / ARROW KEYS'} · {cfg.label.toUpperCase()} MODE
            </div>
          </div>
        )}

        {phase === 'DONE' && (
          <div className="rounded-2xl bg-slate-900 border border-white/10 p-8 text-center space-y-5">
            <Award className="w-14 h-14 text-cyan-400 mx-auto" />
            <h3 className="text-3xl font-black text-white">Slalom Run Complete</h3>
            <p className="text-slate-300 text-lg">
              Tracking Precision: <strong>{liveScore}%</strong> · Edge Hits: <strong>{edgeHits}</strong> —{' '}
              <span className="text-cyan-400 font-bold">Stanine {calcStanine(liveScore)} / 9</span>
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                onClick={startRun}
                className="inline-flex items-center gap-2 px-6 py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black rounded-xl text-sm cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" /> Fly Again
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

export default SlalomTrackingTest;
