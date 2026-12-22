import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  attachWingFlexShader,
  clamp,
  D2R,
  loadNormalizedA320Template,
  NormalizedA320Template,
} from '../../lib/three/AviationKit';

export interface AirbusA320ModelProps {
  /** World position of the aircraft rig origin */
  position?: [number, number, number];
  /** Base Euler rotation [x, y, z] in radians. Default orientation: nose faces -X, tail faces +X. */
  rotation?: [number, number, number];
  /** Uniform or per-axis scale. Full normalized length is 19.2 units. */
  scale?: number | [number, number, number];
  /** Pitch angle in degrees (positive = nose up) */
  pitchDeg?: number;
  /** Roll/bank angle in degrees (positive = right wing down) */
  rollDeg?: number;
  /** Additional yaw heading offset in degrees */
  yawDeg?: number;
  /** G-load wing-flex factor (e.g. 0.35 cruise, 1.0..2.5 high-G turn) */
  wingFlex?: number;
  /** Turbofan spin speed multiplier in rad/sec */
  fanSpeed?: number;
  /** Landing gear extension: 0 retracted .. 1 down & locked */
  gear?: number;
  /** Trailing-edge flap deflection in degrees (0..35) */
  flapDeg?: number;
  /** Toggle anti-collision beacons, wingtip strobes, and navigation lights */
  lights?: boolean;
  /** Subtle vertical flight bob amplitude in local units (0 disables) */
  bobAmplitude?: number;
  /** Vertical bob frequency in rad/sec */
  bobSpeed?: number;
  /** Subtle dynamic roll/turbulence amplitude in degrees (0 disables) */
  turbulenceDeg?: number;
  /** Optional livery tint color (hex string, e.g. "#ef4444") */
  tint?: string;
  /** Opacity (0..1). Values < 1 enable transparency. */
  opacity?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  children?: React.ReactNode;
}

// Module-level sprite texture cache so multiple A320 instances share GPU textures
const spriteTexCache = new Map<string, THREE.CanvasTexture>();

function getGlowTexture(hexColor: string): THREE.CanvasTexture {
  const existing = spriteTexCache.get(hexColor);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.24, hexColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  spriteTexCache.set(hexColor, tex);
  return tex;
}

const FAN_BLADE_ANGLES = Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2);

const TurbofanRotor: React.FC<{
  position: [number, number, number];
  fanRef: React.RefObject<THREE.Group | null>;
}> = ({ position, fanRef }) => {
  return (
    <group position={position}>
      {/* Dark intake backing disc */}
      <mesh rotation={[0, -Math.PI / 2, 0]}>
        <circleGeometry args={[0.42, 16]} />
        <meshBasicMaterial color="#0b101b" />
      </mesh>
      {/* Spinning blades + nose cone spinner */}
      <group ref={fanRef} position={[-0.03, 0, 0]}>
        <mesh rotation={[0, 0, Math.PI / 2]}>
          <coneGeometry args={[0.11, 0.24, 12]} />
          <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.28} />
        </mesh>
        {FAN_BLADE_ANGLES.map((angle) => (
          <mesh
            key={angle}
            rotation={[angle, 0, 0.28]}
            position={[0.02, Math.cos(angle) * 0.21, Math.sin(angle) * 0.21]}
          >
            <boxGeometry args={[0.03, 0.26, 0.085]} />
            <meshStandardMaterial color="#64748b" metalness={0.82} roughness={0.32} />
          </mesh>
        ))}
      </group>
    </group>
  );
};

/**
 * Reusable animated Airbus A320 R3F component powered by the same normalized
 * CC BY 4.0 GLB airframe (`/models/a320-atplvector.glb`) used in the RWY 27L
 * Take-Off 3D Story (`AviationKit.ts`).
 *
 * Orientation: nose faces `-X`, tail faces `+X`, wingspan along `Z`.
 * Animations: spinning dual turbofan rotors, double-pulse red anti-collision
 * beacons, double-flash white wingtip strobes, port/starboard/tail nav lights,
 * GLSL wing-flex, optional flight bob & turbulence, retractable gear, and flaps.
 */
export const AirbusA320Model: React.FC<AirbusA320ModelProps> = ({
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = 1,
  pitchDeg = 0,
  rollDeg = 0,
  yawDeg = 0,
  wingFlex = 0.35,
  fanSpeed = 14,
  gear = 0,
  flapDeg = 0,
  lights = true,
  bobAmplitude = 0,
  bobSpeed = 1.6,
  turbulenceDeg = 0,
  tint,
  opacity = 1,
  castShadow = true,
  receiveShadow = true,
  children,
}) => {
  const [template, setTemplate] = useState<NormalizedA320Template | null>(null);

  const attitudeRef = useRef<THREE.Group>(null);
  const fanLRef = useRef<THREE.Group>(null);
  const fanRRef = useRef<THREE.Group>(null);

  const beaconTopMatRef = useRef<THREE.SpriteMaterial>(null);
  const beaconBellyMatRef = useRef<THREE.SpriteMaterial>(null);
  const strobeLMatRef = useRef<THREE.SpriteMaterial>(null);
  const strobeRMatRef = useRef<THREE.SpriteMaterial>(null);
  const navLMatRef = useRef<THREE.SpriteMaterial>(null);
  const navRMatRef = useRef<THREE.SpriteMaterial>(null);
  const tailLightMatRef = useRef<THREE.SpriteMaterial>(null);

  const bendUniform = useMemo(() => ({ value: wingFlex * 0.0065 }), []);
  const isTransparent = opacity < 0.999;

  useEffect(() => {
    let alive = true;
    loadNormalizedA320Template()
      .then((tpl) => {
        if (alive) setTemplate(tpl);
      })
      .catch((err) => {
        console.warn('AirbusA320Model GLB load error:', err);
      });
    return () => {
      alive = false;
    };
  }, []);

  const airframeMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: tint ?? '#ffffff',
      map: template?.map ?? null,
      roughness: 0.34,
      metalness: 0.14,
      transparent: isTransparent,
      opacity,
      depthWrite: !isTransparent,
    });
    attachWingFlexShader(mat, bendUniform);
    return mat;
  }, [template?.map, tint, isTransparent, opacity, bendUniform]);

  const flapMat = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: tint ?? '#cbd5e1',
      roughness: 0.45,
      metalness: 0.14,
      transparent: isTransparent,
      opacity,
    });
    attachWingFlexShader(mat, bendUniform);
    return mat;
  }, [tint, isTransparent, opacity, bendUniform]);

  useEffect(() => {
    return () => {
      airframeMat.dispose();
    };
  }, [airframeMat]);

  useEffect(() => {
    return () => {
      flapMat.dispose();
    };
  }, [flapMat]);

  const redTex = useMemo(() => getGlowTexture('#ff2e4c'), []);
  const greenTex = useMemo(() => getGlowTexture('#10b981'), []);
  const whiteTex = useMemo(() => getGlowTexture('#f8fafc'), []);

  const gearClamped = clamp(gear, 0, 1);
  const retract = 1 - gearClamped;
  const showGear = retract < 0.94;
  const flapRad = clamp(flapDeg, 0, 40) * D2R;
  const showFlaps = flapDeg > 1;

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    // Smooth dual turbofan spin
    if (fanSpeed > 0) {
      if (fanLRef.current) fanLRef.current.rotation.x += dt * fanSpeed;
      if (fanRRef.current) fanRRef.current.rotation.x -= dt * fanSpeed;
    }

    // Smooth GLSL wing-flex target + subtle flight breathing
    const flexBreath = turbulenceDeg > 0 ? Math.sin(t * 2.1) * 0.08 : 0;
    const targetBend = (wingFlex + flexBreath) * 0.0065;
    bendUniform.value = THREE.MathUtils.lerp(bendUniform.value, targetBend, Math.min(1, dt * 6));

    // Attitude & subtle flight bob/turbulence (nose is -X, so nose-up is -Z rotation)
    if (attitudeRef.current) {
      const turbRad = turbulenceDeg * D2R;
      const rollOsc = turbulenceDeg > 0 ? Math.sin(t * 1.15) * turbRad : 0;
      const pitchOsc = turbulenceDeg > 0 ? Math.cos(t * 0.85) * turbRad * 0.45 : 0;
      const bobY = bobAmplitude > 0 ? Math.sin(t * bobSpeed) * bobAmplitude : 0;

      attitudeRef.current.position.y = bobY;
      attitudeRef.current.rotation.set(
        rollDeg * D2R + rollOsc,
        yawDeg * D2R,
        -pitchDeg * D2R + pitchOsc
      );
    }

    // Realistic Airbus lighting cadence
    if (lights) {
      // Double-pulse red anti-collision beacons
      const bCycle = t % 1.3;
      const bPulse =
        Math.exp(-bCycle * 9) + (bCycle > 0.28 ? Math.exp(-(bCycle - 0.28) * 9) * 0.85 : 0);
      const bOp = clamp(bPulse, 0, 1);
      if (beaconTopMatRef.current) beaconTopMatRef.current.opacity = bOp;
      if (beaconBellyMatRef.current) beaconBellyMatRef.current.opacity = bOp;

      // Offset double-flash white wingtip strobes
      const sCycle = (t + 0.55) % 1.35;
      const sPulse =
        Math.exp(-sCycle * 18) + (sCycle > 0.14 ? Math.exp(-(sCycle - 0.14) * 18) * 0.9 : 0);
      const sOp = clamp(sPulse, 0, 1);
      if (strobeLMatRef.current) strobeLMatRef.current.opacity = sOp;
      if (strobeRMatRef.current) strobeRMatRef.current.opacity = sOp;

      // Steady navigation lights with subtle shimmer
      const navOp = 0.82 + 0.18 * Math.sin(t * 2.4);
      if (navLMatRef.current) navLMatRef.current.opacity = navOp;
      if (navRMatRef.current) navRMatRef.current.opacity = 0.82 + 0.18 * Math.sin(t * 2.4 + 1.4);
      if (tailLightMatRef.current) tailLightMatRef.current.opacity = 0.72 + 0.22 * Math.sin(t * 1.9);
    }
  });

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <group ref={attitudeRef}>
        {/* Main GLB Airframe */}
        {template && (
          <mesh
            geometry={template.geometry}
            material={airframeMat}
            castShadow={castShadow}
            receiveShadow={receiveShadow}
          />
        )}

        {/* Dual Spinning Turbofan Rotors */}
        <TurbofanRotor position={[-2.95, 1.02, -3.12]} fanRef={fanLRef} />
        <TurbofanRotor position={[-2.95, 1.02, 3.12]} fanRef={fanRRef} />

        {/* Hinged Trailing-Edge Flaps */}
        {showFlaps && (
          <>
            <group position={[1.15, 1.38, -2.55]} rotation={[0, 0, -flapRad]}>
              <mesh position={[0.2, 0, 0]} rotation={[0, 0.26, 0]} material={flapMat}>
                <boxGeometry args={[0.42, 0.06, 2.8]} />
              </mesh>
            </group>
            <group position={[1.15, 1.38, 2.55]} rotation={[0, 0, -flapRad]}>
              <mesh position={[0.2, 0, 0]} rotation={[0, -0.26, 0]} material={flapMat}>
                <boxGeometry args={[0.42, 0.06, 2.8]} />
              </mesh>
            </group>
          </>
        )}

        {/* Retractable Landing Gear */}
        {showGear && (
          <group>
            {/* Nose Gear */}
            <group position={[-6.5, 0.96, 0]} rotation={[0, 0, -retract * 1.55]}>
              <mesh position={[0, -0.38, 0]} castShadow={castShadow}>
                <cylinderGeometry args={[0.06, 0.055, 0.85, 10]} />
                <meshStandardMaterial color="#aab4c2" roughness={0.28} metalness={0.72} />
              </mesh>
              <mesh position={[0, -0.76, 0.12]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.2, 0.2, 0.12, 14]} />
                <meshStandardMaterial color="#181b20" roughness={0.88} metalness={0.04} />
              </mesh>
              <mesh position={[0, -0.76, -0.12]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.2, 0.2, 0.12, 14]} />
                <meshStandardMaterial color="#181b20" roughness={0.88} metalness={0.04} />
              </mesh>
            </group>

            {/* Left Main Gear */}
            <group position={[0.15, 1.15, -1.9]} rotation={[-retract * 1.45, 0, 0]}>
              <mesh position={[0, -0.45, 0]} castShadow={castShadow}>
                <cylinderGeometry args={[0.085, 0.075, 0.95, 10]} />
                <meshStandardMaterial color="#aab4c2" roughness={0.28} metalness={0.72} />
              </mesh>
              <mesh position={[0, -0.86, 0.16]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.29, 0.29, 0.16, 14]} />
                <meshStandardMaterial color="#181b20" roughness={0.88} metalness={0.04} />
              </mesh>
              <mesh position={[0, -0.86, -0.16]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.29, 0.29, 0.16, 14]} />
                <meshStandardMaterial color="#181b20" roughness={0.88} metalness={0.04} />
              </mesh>
            </group>

            {/* Right Main Gear */}
            <group position={[0.15, 1.15, 1.9]} rotation={[retract * 1.45, 0, 0]}>
              <mesh position={[0, -0.45, 0]} castShadow={castShadow}>
                <cylinderGeometry args={[0.085, 0.075, 0.95, 10]} />
                <meshStandardMaterial color="#aab4c2" roughness={0.28} metalness={0.72} />
              </mesh>
              <mesh position={[0, -0.86, 0.16]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.29, 0.29, 0.16, 14]} />
                <meshStandardMaterial color="#181b20" roughness={0.88} metalness={0.04} />
              </mesh>
              <mesh position={[0, -0.86, -0.16]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.29, 0.29, 0.16, 14]} />
                <meshStandardMaterial color="#181b20" roughness={0.88} metalness={0.04} />
              </mesh>
            </group>
          </group>
        )}

        {/* Anti-Collision Beacons, Wingtip Strobes & Navigation Lights */}
        {lights && (
          <group>
            <sprite position={[-0.6, 3.16, 0]} scale={[0.9, 0.9, 1]}>
              <spriteMaterial
                ref={beaconTopMatRef}
                map={redTex}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
            <sprite position={[-0.4, 0.85, 0]} scale={[0.75, 0.75, 1]}>
              <spriteMaterial
                ref={beaconBellyMatRef}
                map={redTex}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
            {/* Port (left, +Z when nose=-X) Red Nav Light & Strobe */}
            <sprite position={[2.35, 2.32, 8.98]} scale={[0.85, 0.85, 1]}>
              <spriteMaterial
                ref={navLMatRef}
                map={redTex}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
            {/* Starboard (right, -Z when nose=-X) Green Nav Light & Strobe */}
            <sprite position={[2.35, 2.32, -8.98]} scale={[0.85, 0.85, 1]}>
              <spriteMaterial
                ref={navRMatRef}
                map={greenTex}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
            <sprite position={[2.65, 2.38, 9.05]} scale={[1.35, 1.35, 1]}>
              <spriteMaterial
                ref={strobeLMatRef}
                map={whiteTex}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
            <sprite position={[2.65, 2.38, -9.05]} scale={[1.35, 1.35, 1]}>
              <spriteMaterial
                ref={strobeRMatRef}
                map={whiteTex}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
            <sprite position={[9.45, 2.05, 0]} scale={[0.85, 0.85, 1]}>
              <spriteMaterial
                ref={tailLightMatRef}
                map={whiteTex}
                transparent
                depthWrite={false}
                blending={THREE.AdditiveBlending}
              />
            </sprite>
          </group>
        )}

        {children}
      </group>
    </group>
  );
};

export default AirbusA320Model;
