import React, { Suspense, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Grid } from '@react-three/drei';
import * as THREE from 'three';
import { Play, Rotate3d } from 'lucide-react';
import { AirbusA320Model } from './AirbusA320Model';

export type A320FlightPhase = 'takeoff' | 'cruise' | 'approach';

interface PhasePreset {
  id: A320FlightPhase;
  label: string;
  pitchDeg: number;
  rollDeg: number;
  gear: number;
  flapDeg: number;
  wingFlex: number;
  fanSpeed: number;
  bobAmplitude: number;
  turbulenceDeg: number;
  ias: string;
  n1: string;
  alt: string;
  config: string;
}

const PHASE_PRESETS: Record<A320FlightPhase, PhasePreset> = {
  takeoff: {
    id: 'takeoff',
    label: 'Takeoff',
    pitchDeg: 9.5,
    rollDeg: 0,
    gear: 1,
    flapDeg: 15,
    wingFlex: 1.05,
    fanSpeed: 28,
    bobAmplitude: 0.22,
    turbulenceDeg: 0.55,
    ias: '152 KT',
    n1: '98.2%',
    alt: '00120 FT',
    config: 'CONF 2 · GEAR DN',
  },
  cruise: {
    id: 'cruise',
    label: 'Cruise',
    pitchDeg: 2.0,
    rollDeg: -4,
    gear: 0,
    flapDeg: 0,
    wingFlex: 0.52,
    fanSpeed: 18,
    bobAmplitude: 0.14,
    turbulenceDeg: 0.35,
    ias: 'M 0.78',
    n1: '84.6%',
    alt: 'FL350',
    config: 'CLEAN · GEAR UP',
  },
  approach: {
    id: 'approach',
    label: 'Approach',
    pitchDeg: -2.8,
    rollDeg: 2.5,
    gear: 1,
    flapDeg: 30,
    wingFlex: 0.28,
    fanSpeed: 13,
    bobAmplitude: 0.2,
    turbulenceDeg: 0.85,
    ias: '138 KT',
    n1: '58.4%',
    alt: '02500 FT',
    config: 'CONF FULL · GEAR DN',
  },
};

const PHASE_ORDER: A320FlightPhase[] = ['takeoff', 'cruise', 'approach'];

/** Smoothly interpolates flight attitude & aerodynamics when switching phase pills */
const AnimatedPhaseAircraft: React.FC<{ preset: PhasePreset }> = ({ preset }) => {
  const [live, setLive] = useState({
    pitchDeg: preset.pitchDeg,
    rollDeg: preset.rollDeg,
    wingFlex: preset.wingFlex,
    fanSpeed: preset.fanSpeed,
  });

  const targetRef = useRef(preset);
  targetRef.current = preset;
  const smoothRef = useRef({
    pitchDeg: preset.pitchDeg,
    rollDeg: preset.rollDeg,
    wingFlex: preset.wingFlex,
    fanSpeed: preset.fanSpeed,
  });
  const accRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const k = Math.min(1, dt * 4.2);
    const cur = smoothRef.current;
    const tgt = targetRef.current;

    cur.pitchDeg = THREE.MathUtils.lerp(cur.pitchDeg, tgt.pitchDeg, k);
    cur.rollDeg = THREE.MathUtils.lerp(cur.rollDeg, tgt.rollDeg, k);
    cur.wingFlex = THREE.MathUtils.lerp(cur.wingFlex, tgt.wingFlex, k);
    cur.fanSpeed = THREE.MathUtils.lerp(cur.fanSpeed, tgt.fanSpeed, k);

    accRef.current += dt;
    if (accRef.current >= 1 / 30) {
      accRef.current = 0;
      const done =
        Math.abs(cur.pitchDeg - tgt.pitchDeg) < 0.03 &&
        Math.abs(cur.rollDeg - tgt.rollDeg) < 0.03 &&
        Math.abs(cur.wingFlex - tgt.wingFlex) < 0.005 &&
        Math.abs(cur.fanSpeed - tgt.fanSpeed) < 0.08;
      if (!done) {
        setLive({
          pitchDeg: cur.pitchDeg,
          rollDeg: cur.rollDeg,
          wingFlex: cur.wingFlex,
          fanSpeed: cur.fanSpeed,
        });
      }
    }
  });

  return (
    <AirbusA320Model
      scale={0.82}
      position={[0, -0.5, 0]}
      rotation={[0, -0.45, 0]}
      pitchDeg={live.pitchDeg}
      rollDeg={live.rollDeg}
      wingFlex={live.wingFlex}
      fanSpeed={live.fanSpeed}
      gear={preset.gear}
      flapDeg={preset.flapDeg}
      bobAmplitude={preset.bobAmplitude}
      turbulenceDeg={preset.turbulenceDeg}
      lights
    />
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
}

class ShowcaseErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };
  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export interface A320ShowcaseStageProps {
  onLaunchDemo?: () => void;
}

export const A320ShowcaseStage: React.FC<A320ShowcaseStageProps> = ({ onLaunchDemo }) => {
  const [phase, setPhase] = useState<A320FlightPhase>('cruise');
  const [webglLost, setWebglLost] = useState(false);

  const preset = useMemo(() => PHASE_PRESETS[phase], [phase]);

  const fallbackCard = (
    <div className="flex flex-col items-center justify-center h-full text-center px-6 bg-[#070b14]">
      <div className="font-mono text-[10px] tracking-[0.25em] text-slate-400 uppercase mb-2">
        A320-214 · 3D VIEWPORT UNAVAILABLE
      </div>
      <p className="text-sm text-slate-300 max-w-md">
        WebGL is disabled or unavailable on this device. Switch phases below to inspect flight parameters.
      </p>
    </div>
  );

  return (
    <div className="relative rounded-2xl border border-white/10 bg-[#070b14] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
      {/* Top Bar (outside aircraft silhouette — zero overlap) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/[0.07] bg-[#0a0f1c]/90">
        <div className="flex items-center gap-2.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-200">
            Airbus A320-214 · Live 3D Model
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
            <Rotate3d size={12} className="text-sky-400" />
            Drag to orbit · Scroll to zoom
          </span>
          {onLaunchDemo && (
            <button
              type="button"
              onClick={onLaunchDemo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-mono uppercase tracking-[0.18em] text-slate-200 transition-colors cursor-pointer"
            >
              <Play size={10} className="fill-current" />
              Launch Demo
            </button>
          )}
        </div>
      </div>

      {/* Interactive 3D Viewport */}
      <div className="relative h-[360px] sm:h-[440px] lg:h-[480px] w-full cursor-grab active:cursor-grabbing bg-[radial-gradient(circle_at_50%_42%,rgba(30,58,138,0.16),rgba(7,11,20,1)_72%)]">
        {webglLost ? (
          fallbackCard
        ) : (
          <ShowcaseErrorBoundary fallback={fallbackCard}>
            <Suspense
              fallback={
                <div className="h-full w-full flex items-center justify-center font-mono text-[11px] uppercase tracking-[0.22em] text-slate-400">
                  Loading A320 Airframe…
                </div>
              }
            >
              <Canvas
                shadows
                dpr={[1, 2]}
                camera={{ position: [-14.5, 6.2, 16.5], fov: 36 }}
                onCreated={({ gl }) => {
                  const canvas = gl.domElement;
                  const onLost = (e: Event) => {
                    e.preventDefault();
                    setWebglLost(true);
                  };
                  canvas.addEventListener('webglcontextlost', onLost, { once: true });
                }}
              >
                <ambientLight intensity={0.7} />
                <hemisphereLight args={['#f8fafc', '#0f172a', 1.15]} />
                <directionalLight position={[-12, 18, 14]} intensity={2.2} castShadow />
                <directionalLight position={[14, 8, -12]} color="#93c5fd" intensity={0.75} />

                <AnimatedPhaseAircraft preset={preset} />

                <Grid
                  position={[0, -3.2, 0]}
                  args={[60, 60]}
                  cellSize={1.5}
                  cellThickness={0.5}
                  cellColor="#1e293b"
                  sectionSize={6}
                  sectionThickness={1}
                  sectionColor="#334155"
                  fadeDistance={36}
                  infiniteGrid
                />

                <OrbitControls
                  enableDamping
                  dampingFactor={0.055}
                  enablePan={false}
                  minDistance={11}
                  maxDistance={32}
                  minPolarAngle={0.25}
                  maxPolarAngle={Math.PI * 0.56}
                />
              </Canvas>
            </Suspense>
          </ShowcaseErrorBoundary>
        )}
      </div>

      {/* Bottom Control Bar: 3 Phase Pills + Telemetry Chips */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 px-4 sm:px-6 py-4 border-t border-white/[0.07] bg-[#0a0f1c]/95">
        {/* 3 Clean Phase Pills */}
        <div
          className="inline-flex items-center p-1 rounded-xl bg-black/50 border border-white/10 self-start"
          role="tablist"
          aria-label="Flight phase"
        >
          {PHASE_ORDER.map((id) => {
            const p = PHASE_PRESETS[id];
            const active = phase === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPhase(id)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold tracking-wide transition-all cursor-pointer ${
                  active
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* Compact Mono Telemetry Readouts */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 font-mono">
          <div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-slate-500">Speed</div>
            <div className="text-xs font-semibold text-white">{preset.ias}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-slate-500">N1</div>
            <div className="text-xs font-semibold text-emerald-400">{preset.n1}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-slate-500">Alt</div>
            <div className="text-xs font-semibold text-sky-400">{preset.alt}</div>
          </div>
          <div>
            <div className="text-[9px] uppercase tracking-[0.2em] text-slate-500">Config</div>
            <div className="text-xs font-semibold text-slate-200 whitespace-nowrap">{preset.config}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default A320ShowcaseStage;
