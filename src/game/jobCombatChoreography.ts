import * as THREE from 'three';
import type { ClassId } from '../types/game';
import type { GlbCharacterMotion } from './humanoidAutoRig';

export interface JobActionMotionExtras {
  attackDuration?: number;
  skillAnimTimer?: number;
  activeSkillSlot?: 0 | 1 | 2 | 3;
  isHeavyAttack?: boolean;
  isAirAttack?: boolean;
  isDashing?: boolean;
}

export interface HumanoidChoreographyTargets {
  hips?: THREE.Object3D | null;
  spine?: THREE.Object3D | null;
  chest?: THREE.Object3D | null;
  upperChest?: THREE.Object3D | null;
  neck?: THREE.Object3D | null;
  head?: THREE.Object3D | null;
  rightShoulder?: THREE.Object3D | null;
  rightUpperArm?: THREE.Object3D | null;
  rightLowerArm?: THREE.Object3D | null;
  rightHand?: THREE.Object3D | null;
  leftShoulder?: THREE.Object3D | null;
  leftUpperArm?: THREE.Object3D | null;
  leftLowerArm?: THREE.Object3D | null;
  leftHand?: THREE.Object3D | null;
}

type ActionKind = 'none' | 'attack' | 'skill' | 'dash';

interface PivotChoreoState {
  blend: number;
  wasActive: boolean;
  lastActionKind: ActionKind;
  lastComboStep: number;
  lastWasHeavy: boolean;
  lastWasAir: boolean;
  lastSkillSlot: 0 | 1 | 2 | 3;
  lastAttackTimer: number;
  lastSkillTimer: number;
  trackedAttackDur: number;
  trackedSkillDur: number;
  lastProgress: number;
  restInspected: boolean;
  isAPose: boolean;
  rUpperAtoT: THREE.Quaternion;
  rUpperAtoTInv: THREE.Quaternion;
  rLowerAtoT: THREE.Quaternion;
  rLowerAtoTInv: THREE.Quaternion;
  lUpperAtoT: THREE.Quaternion;
  lUpperAtoTInv: THREE.Quaternion;
  lLowerAtoT: THREE.Quaternion;
  lLowerAtoTInv: THREE.Quaternion;
}

interface authoredPoseBuffer {
  pivotX: number;
  pivotY: number;
  pivotZ: number;
  pivotRx: number;
  pivotRy: number;
  pivotRz: number;
  torsoWeight: number;
  rightArmWeight: number;
  leftArmWeight: number;
  hipsRx: number;
  hipsRy: number;
  hipsRz: number;
  spineRx: number;
  spineRy: number;
  spineRz: number;
  chestRx: number;
  chestRy: number;
  chestRz: number;
  headRx: number;
  headRy: number;
  headRz: number;
  rDown: number;
  rForward: number;
  rTwist: number;
  rBend: number;
  rForeRoll: number;
  rHandRx: number;
  rHandRy: number;
  rHandRz: number;
  lDown: number;
  lForward: number;
  lTwist: number;
  lBend: number;
  lForeRoll: number;
  lHandRx: number;
  lHandRy: number;
  lHandRz: number;
}

const pivotStates = new WeakMap<THREE.Object3D, PivotChoreoState>();

const _negX = new THREE.Vector3(-1, 0, 0);
const _posX = new THREE.Vector3(1, 0, 0);
const _tmpDir = new THREE.Vector3();
const _euler = new THREE.Euler();
const _qTarget = new THREE.Quaternion();
const _qAdapted = new THREE.Quaternion();

const _pose: authoredPoseBuffer = {
  pivotX: 0,
  pivotY: 0,
  pivotZ: 0,
  pivotRx: 0,
  pivotRy: 0,
  pivotRz: 0,
  torsoWeight: 0.85,
  rightArmWeight: 1,
  leftArmWeight: 0.92,
  hipsRx: 0,
  hipsRy: 0,
  hipsRz: 0,
  spineRx: 0,
  spineRy: 0,
  spineRz: 0,
  chestRx: 0,
  chestRy: 0,
  chestRz: 0,
  headRx: 0,
  headRy: 0,
  headRz: 0,
  rDown: 0.85,
  rForward: 0.25,
  rTwist: 0,
  rBend: 0.45,
  rForeRoll: 0,
  rHandRx: 0,
  rHandRy: 0,
  rHandRz: 0,
  lDown: 0.85,
  lForward: 0.2,
  lTwist: 0,
  lBend: 0.45,
  lForeRoll: 0,
  lHandRx: 0,
  lHandRy: 0,
  lHandRz: 0,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const denom = e1 - e0;
  if (Math.abs(denom) < 1e-6) return x >= e1 ? 1 : 0;
  const t = clamp01((x - e0) / denom);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeOutQuint(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u * u * u;
}

function wrapAngleRad(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Wind-up (0..windEnd) -> explosive anime strike snap (windEnd..strikeEnd) -> poised follow-through.
 * Returns -1 at peak wind-up coil, 0 at start, and +1 at full strike extension.
 */
function computeStrikeArc(p: number, windEnd = 0.17, strikeEnd = 0.64): { wind: number; slash: number } {
  const wind = smoothstep(0, windEnd, p);
  const slash = easeOutQuint(clamp01((p - windEnd) / Math.max(0.05, strikeEnd - windEnd)));
  return { wind, slash };
}

function resetPoseBuffer(): void {
  _pose.pivotX = 0;
  _pose.pivotY = 0;
  _pose.pivotZ = 0;
  _pose.pivotRx = 0;
  _pose.pivotRy = 0;
  _pose.pivotRz = 0;
  _pose.torsoWeight = 0.88;
  _pose.rightArmWeight = 1.0;
  _pose.leftArmWeight = 0.92;
  _pose.hipsRx = 0;
  _pose.hipsRy = 0;
  _pose.hipsRz = 0;
  _pose.spineRx = 0;
  _pose.spineRy = 0;
  _pose.spineRz = 0;
  _pose.chestRx = 0;
  _pose.chestRy = 0;
  _pose.chestRz = 0;
  _pose.headRx = 0;
  _pose.headRy = 0;
  _pose.headRz = 0;
  _pose.rDown = 0.82;
  _pose.rForward = 0.25;
  _pose.rTwist = 0;
  _pose.rBend = 0.42;
  _pose.rForeRoll = 0;
  _pose.rHandRx = 0;
  _pose.rHandRy = 0;
  _pose.rHandRz = 0;
  _pose.lDown = 0.82;
  _pose.lForward = 0.2;
  _pose.lTwist = 0;
  _pose.lBend = 0.42;
  _pose.lForeRoll = 0;
  _pose.lHandRx = 0;
  _pose.lHandRy = 0;
  _pose.lHandRz = 0;
}

function getOrCreatePivotState(
  pivot: THREE.Object3D,
  targets: HumanoidChoreographyTargets,
): PivotChoreoState {
  let state = pivotStates.get(pivot);
  if (!state) {
    state = {
      blend: 0,
      wasActive: false,
      lastActionKind: 'none',
      lastComboStep: 1,
      lastWasHeavy: false,
      lastWasAir: false,
      lastSkillSlot: 0,
      lastAttackTimer: 0,
      lastSkillTimer: 0,
      trackedAttackDur: 0.26,
      trackedSkillDur: 0.52,
      lastProgress: 0,
      restInspected: false,
      isAPose: false,
      rUpperAtoT: new THREE.Quaternion(),
      rUpperAtoTInv: new THREE.Quaternion(),
      rLowerAtoT: new THREE.Quaternion(),
      rLowerAtoTInv: new THREE.Quaternion(),
      lUpperAtoT: new THREE.Quaternion(),
      lUpperAtoTInv: new THREE.Quaternion(),
      lLowerAtoT: new THREE.Quaternion(),
      lLowerAtoTInv: new THREE.Quaternion(),
    };
    pivotStates.set(pivot, state);
  }

  if (!state.restInspected && targets.rightLowerArm && targets.leftLowerArm) {
    state.restInspected = true;
    _tmpDir.copy(targets.rightLowerArm.position);
    const rLen = _tmpDir.length();
    if (rLen > 1e-4) {
      _tmpDir.multiplyScalar(1 / rLen);
      // VRM normalized bones have ~0 Y offset (T-pose); procedural GLB auto-rig has |dir.y| ~ 0.82 (A-pose)
      if (Math.abs(_tmpDir.y) > 0.35) {
        state.isAPose = true;
        state.rUpperAtoT.setFromUnitVectors(_tmpDir, _negX);
        state.rUpperAtoTInv.copy(state.rUpperAtoT).invert();

        if (targets.rightHand && targets.rightHand.position.lengthSq() > 1e-6) {
          _tmpDir.copy(targets.rightHand.position).normalize();
          state.rLowerAtoT.setFromUnitVectors(_tmpDir, _negX);
        } else {
          state.rLowerAtoT.copy(state.rUpperAtoT);
        }
        state.rLowerAtoTInv.copy(state.rLowerAtoT).invert();

        _tmpDir.copy(targets.leftLowerArm.position);
        if (_tmpDir.lengthSq() > 1e-6) {
          _tmpDir.normalize();
          state.lUpperAtoT.setFromUnitVectors(_tmpDir, _posX);
          state.lUpperAtoTInv.copy(state.lUpperAtoT).invert();
        }
        if (targets.leftHand && targets.leftHand.position.lengthSq() > 1e-6) {
          _tmpDir.copy(targets.leftHand.position).normalize();
          state.lLowerAtoT.setFromUnitVectors(_tmpDir, _posX);
        } else {
          state.lLowerAtoT.copy(state.lUpperAtoT);
        }
        state.lLowerAtoTInv.copy(state.lLowerAtoT).invert();
      }
    }
  }

  return state;
}

/**
 * 1. BLADEWEAVER — 5-Hit Katana + Low-Crouch Iaido 360° Hurricane Draw + Mid-Air Helm-Breaker Flip
 */
function authorBladeweaverPose(
  p: number,
  step: number,
  isHeavy: boolean,
  isAir: boolean,
  actionKind: ActionKind,
  skillSlot: 0 | 1 | 2 | 3,
): void {
  if (actionKind === 'dash') {
    _pose.pivotY = -0.06;
    _pose.pivotRx = 0.18;
    _pose.spineRx = 0.14;
    _pose.chestRx = 0.18;
    _pose.chestRy = -0.32;
    _pose.headRx = -0.18;
    _pose.rDown = 0.72;
    _pose.rForward = -0.45;
    _pose.rTwist = 0.25;
    _pose.rBend = 0.55;
    _pose.lDown = 0.65;
    _pose.lForward = 0.55;
    _pose.lBend = 0.75;
    return;
  }

  if (isAir) {
    // Vertical Helm-Breaker Forward Somersault / Moon-Wheel Air Spin
    const flip = easeOutCubic(p);
    _pose.pivotY = Math.sin(p * Math.PI) * 0.24;
    _pose.pivotRx = flip * Math.PI * 2;
    _pose.pivotRz = Math.sin(p * Math.PI) * 0.24;
    _pose.spineRx = 0.22;
    _pose.chestRx = 0.26;
    _pose.chestRy = lerp(-0.22, 0.35, flip);
    _pose.rDown = lerp(-0.58, 0.76, smoothstep(0.15, 0.72, p));
    _pose.rForward = lerp(1.05, 1.52, flip);
    _pose.rTwist = lerp(-0.68, 0.52, smoothstep(0.15, 0.72, p));
    _pose.rBend = 0.28;
    _pose.rHandRx = 0.26;
    _pose.lDown = lerp(-0.35, 0.58, flip);
    _pose.lForward = lerp(1.18, 0.45, flip);
    _pose.lBend = 0.52;
    return;
  }

  if (actionKind === 'skill' && skillSlot === 3) {
    // Ultimate: Ascending Heaven-Rend Leap -> Plunging Judgment Cleave
    const { wind, slash } = computeStrikeArc(p, 0.32, 0.78);
    _pose.pivotY = Math.sin(p * Math.PI) * 0.36;
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.24;
    _pose.spineRx = lerp(-0.18 * wind, 0.32, slash);
    _pose.chestRx = lerp(-0.24 * wind, 0.36, slash);
    _pose.rDown = lerp(-0.68 * wind, 0.78, slash);
    _pose.rForward = lerp(0.92, 1.48, slash);
    _pose.rTwist = lerp(-0.72 * wind, 0.52, slash);
    _pose.rBend = lerp(0.52, 0.18, slash);
    _pose.rHandRx = lerp(-0.25, 0.35, slash);
    _pose.lDown = lerp(-0.52 * wind, 0.65, slash);
    _pose.lForward = lerp(1.12, 0.85, slash);
    _pose.lBend = 0.45;
    return;
  }

  if (step === 5 || isHeavy || actionKind === 'skill') {
    // Low-Crouch Iaido Sheath Draw -> Explosive 360° Battoujutsu Hurricane Spin!
    const crouch = smoothstep(0, 0.24, p);
    const draw = easeOutQuint(clamp01((p - 0.22) / 0.68));
    _pose.pivotY = -0.13 * crouch * (1 - draw * 0.75);
    _pose.pivotZ = Math.sin(draw * Math.PI) * 0.22;
    _pose.pivotRy = -draw * Math.PI * 2;
    _pose.hipsRy = lerp(0.32 * crouch, -0.35, draw);
    _pose.spineRx = lerp(0.24 * crouch, 0.14, draw);
    _pose.chestRx = lerp(0.28 * crouch, 0.16, draw);
    _pose.chestRy = lerp(0.56 * crouch, -0.62, draw);
    _pose.headRy = lerp(-0.28 * crouch, 0.25, draw);
    // Right hand coils across to left hip scabbard -> whips outward wide right
    _pose.rDown = lerp(0.86, 0.16, draw);
    _pose.rForward = lerp(1.96 * crouch, -0.38, draw);
    _pose.rTwist = lerp(0.38, -0.22, draw);
    _pose.rBend = lerp(0.82, 0.14, draw);
    _pose.rHandRy = lerp(0.35, -0.55, draw);
    // Left hand grips scabbard at left hip -> counter-extends back
    _pose.lDown = lerp(0.84, 0.42, draw);
    _pose.lForward = lerp(0.68, -0.42, draw);
    _pose.lBend = lerp(0.76, 0.45, draw);
    return;
  }

  const { wind, slash } = computeStrikeArc(p, 0.16, 0.62);

  if (step === 1) {
    // Hit 1: Crisp Right-to-Left Diagonal Kesa-Giri Slash
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.12;
    _pose.hipsRy = lerp(-0.18 * wind, 0.26, slash);
    _pose.spineRy = lerp(-0.24 * wind, 0.34, slash);
    _pose.spineRx = 0.08 + slash * 0.08;
    _pose.chestRy = lerp(-0.46 * wind, 0.64, slash);
    _pose.chestRx = 0.1 + slash * 0.08;
    _pose.headRy = lerp(0.18 * wind, -0.22, slash);
    _pose.rDown = lerp(-0.38 * wind, 0.72, slash);
    _pose.rForward = lerp(-0.26 * wind, 1.88, slash);
    _pose.rTwist = lerp(-0.56 * wind, 0.44, slash);
    _pose.rBend = lerp(0.68, 0.22, slash);
    _pose.rHandRx = lerp(-0.18, 0.28, slash);
    _pose.lDown = 0.58;
    _pose.lForward = lerp(0.55, -0.36, slash);
    _pose.lBend = 0.68;
  } else if (step === 2) {
    // Hit 2: Fast Rising Reverse-Blade Upward Slash (Kiri-Age)
    _pose.pivotY = Math.sin(slash * Math.PI) * 0.06;
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.1;
    _pose.hipsRy = lerp(0.22 * wind, -0.26, slash);
    _pose.spineRy = lerp(0.28 * wind, -0.32, slash);
    _pose.chestRy = lerp(0.54 * wind, -0.52, slash);
    _pose.chestRx = lerp(0.18, -0.06, slash);
    _pose.rDown = lerp(0.78, -0.48, slash);
    _pose.rForward = lerp(1.82 * wind, -0.15, slash);
    _pose.rTwist = lerp(0.52, -0.74, slash);
    _pose.rBend = lerp(0.52, 0.24, slash);
    _pose.rHandRx = lerp(0.22, -0.32, slash);
    _pose.lDown = 0.52;
    _pose.lForward = lerp(-0.25, 0.68, slash);
    _pose.lBend = 0.62;
  } else if (step === 3) {
    // Hit 3: Wide Horizontal Gale Cleave with Deep Torso Turn
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.16;
    _pose.pivotRy = lerp(-0.24 * wind, 0.48, slash);
    _pose.hipsRy = lerp(-0.32 * wind, 0.36, slash);
    _pose.spineRy = lerp(-0.36 * wind, 0.44, slash);
    _pose.chestRy = lerp(-0.56 * wind, 0.78, slash);
    _pose.chestRx = 0.14;
    _pose.rDown = 0.14;
    _pose.rForward = lerp(-0.46 * wind, 2.04, slash);
    _pose.rTwist = 0.12;
    _pose.rBend = lerp(0.64, 0.16, slash);
    _pose.rHandRy = lerp(-0.28, 0.36, slash);
    _pose.lDown = 0.46;
    _pose.lForward = lerp(0.75, -0.48, slash);
    _pose.lBend = 0.58;
  } else {
    // Hit 4: Swift Forward Lunging Thrust (Tsuki) + Razor Wrist Snap
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.22;
    _pose.hipsRy = lerp(-0.22 * wind, 0.34, slash);
    _pose.spineRy = lerp(-0.24 * wind, 0.36, slash);
    _pose.spineRx = 0.14;
    _pose.chestRy = lerp(-0.36 * wind, 0.58, slash);
    _pose.chestRx = 0.18;
    _pose.headRy = lerp(0.16 * wind, -0.34, slash);
    _pose.rDown = lerp(0.54, 0.16, slash);
    _pose.rForward = lerp(-0.15 * wind, 1.18, slash);
    _pose.rTwist = -0.08;
    _pose.rBend = lerp(1.12, 0.1, slash);
    // Align blade straight forward along forearm + sharp wrist snap at full extension
    _pose.rHandRy = lerp(-0.35, -1.16, slash);
    _pose.rHandRx = slash * 0.26;
    _pose.lDown = 0.48;
    _pose.lForward = lerp(0.55, -0.44, slash);
    _pose.lBend = 0.65;
  }
}

/**
 * 2. ARCANIST — 5-Hit Levitating Starlight Caster (NO Baseball-Bat Swinging!)
 * Hovers gracefully in mid-air with upright regal posture, upright/sweeping Astral Staff in right hand,
 * and glowing starlight sigil projection from the left hand.
 */
function authorArcanistPose(
  p: number,
  step: number,
  isHeavy: boolean,
  isAir: boolean,
  actionKind: ActionKind,
  skillSlot: 0 | 1 | 2 | 3,
  elapsed: number,
): void {
  _pose.torsoWeight = 0.96;
  _pose.rightArmWeight = 1.0;
  _pose.leftArmWeight = 1.0;

  if (actionKind === 'dash') {
    // Ethereal starlight comet glide
    _pose.pivotY = 0.2;
    _pose.pivotRx = 0.12;
    _pose.spineRx = -0.04;
    _pose.chestRx = -0.04;
    _pose.rDown = 0.48;
    _pose.rForward = 0.35;
    _pose.rBend = 0.58;
    _pose.rHandRx = -1.15;
    _pose.lDown = 0.45;
    _pose.lForward = -0.35;
    _pose.lBend = 0.35;
    return;
  }

  const hoverBob = Math.sin(elapsed * 4.6) * 0.022;

  if (step === 5 || isHeavy || isAir || actionKind === 'skill') {
    // High Levitation (+0.32m..+0.38m) + Dual-Arm Grand Astral Invocation
    const invoke = easeOutCubic(smoothstep(0.08, 0.68, p));
    _pose.pivotY = (isAir ? 0.22 : 0.32) + Math.sin(p * Math.PI) * 0.06 + hoverBob;
    _pose.pivotRy =
      actionKind === 'skill' && skillSlot === 3
        ? easeOutCubic(p) * Math.PI * 2
        : Math.sin(p * Math.PI) * 0.16;
    _pose.hipsRx = -0.04;
    _pose.spineRx = -0.08 * invoke;
    _pose.chestRx = -0.12 * invoke;
    _pose.headRx = -0.1 * invoke;

    // Right arm raises Astral Staff high heavenward (upright crystal finial!)
    _pose.rDown = lerp(0.28, -0.66, invoke);
    _pose.rForward = lerp(0.55, 0.62, invoke);
    _pose.rTwist = -0.18;
    _pose.rBend = lerp(0.68, 0.32, invoke);
    _pose.rHandRx = -1.18;
    _pose.rHandRz = Math.sin(p * Math.PI) * 0.15;

    // Left arm thrusts forward palm-out projecting Grand Starlight Sigil
    _pose.lDown = lerp(0.45, 0.04, invoke);
    _pose.lForward = lerp(0.65, 1.52, invoke);
    _pose.lTwist = -0.12;
    _pose.lBend = lerp(0.85, 0.14, invoke);
    _pose.lHandRx = -0.72;
    return;
  }

  const { wind, slash } = computeStrikeArc(p, 0.16, 0.66);

  // Regal upright floating posture (overrides hunched Mixamo melee lean)
  _pose.hipsRx = -0.03;
  _pose.spineRx = -0.04;
  _pose.chestRx = -0.05;

  if (step === 1) {
    // Hit 1: Serene Hover + Left-Palm Starlight Bolt Projection (Staff Anchored Upright)
    _pose.pivotY = 0.18 + Math.sin(p * Math.PI) * 0.04 + hoverBob;
    _pose.chestRy = lerp(0.14 * wind, -0.32, slash);
    _pose.spineRy = lerp(0.08 * wind, -0.18, slash);
    _pose.headRy = lerp(-0.08 * wind, 0.22, slash);

    // Right arm holds Astral Staff upright & poised beside right shoulder
    _pose.rDown = 0.42;
    _pose.rForward = 0.62;
    _pose.rTwist = -0.12;
    _pose.rBend = 0.76;
    _pose.rHandRx = -1.22;

    // Left arm weaves & extends palm-out forward
    _pose.lDown = lerp(0.42, 0.08, slash);
    _pose.lForward = lerp(0.48, 1.5, slash);
    _pose.lBend = lerp(0.92, 0.16, slash);
    _pose.lHandRx = -0.68;
  } else if (step === 2) {
    // Hit 2: Mystical Overhead Crescent Staff Arc (Carves Shimmering Finial Ribbon!)
    _pose.pivotY = 0.21 + Math.sin(p * Math.PI) * 0.04 + hoverBob;
    _pose.chestRy = lerp(-0.26 * wind, 0.34, slash);
    _pose.spineRy = lerp(-0.14 * wind, 0.2, slash);

    // Right arm sweeps upright staff crown in a graceful celestial arc overhead
    _pose.rDown = lerp(0.24, -0.34, slash);
    _pose.rForward = lerp(0.25, 1.22, slash);
    _pose.rTwist = -0.24;
    _pose.rBend = lerp(0.68, 0.42, slash);
    _pose.rHandRx = -1.08;
    _pose.rHandRz = lerp(-0.24, 0.28, slash);

    // Left arm draws counter-warding rune circle across chest
    _pose.lDown = 0.44;
    _pose.lForward = lerp(1.25, 0.55, slash);
    _pose.lBend = 0.86;
    _pose.lHandRx = -0.45;
  } else if (step === 3) {
    // Hit 3: Twin-Palm Constellation Weave (Higher Float + Wide Left Rune Sweep)
    _pose.pivotY = 0.24 + Math.sin(p * Math.PI) * 0.04 + hoverBob;
    _pose.chestRy = lerp(0.26 * wind, -0.36, slash);
    _pose.spineRy = lerp(0.14 * wind, -0.22, slash);

    // Right hand orbits staff crystal in an elevated halo figure
    _pose.rDown = -0.14;
    _pose.rForward = 0.78 + Math.sin(p * Math.PI) * 0.34;
    _pose.rTwist = -0.2;
    _pose.rBend = 0.54;
    _pose.rHandRx = -1.16;

    // Left arm sweeps glowing sigil arc from center-right out to front-left
    _pose.lDown = 0.1;
    _pose.lForward = lerp(1.88, 0.82, slash);
    _pose.lBend = lerp(0.48, 0.18, slash);
    _pose.lHandRx = -0.7;
  } else {
    // Hit 4: Astral Conductor Ray Pulse (Staff Crystal Presented High & Tilted 28° Forward)
    _pose.pivotY = 0.27 + Math.sin(p * Math.PI) * 0.04 + hoverBob;
    _pose.chestRy = lerp(-0.18 * wind, 0.32, slash);
    _pose.spineRy = lerp(-0.1 * wind, 0.18, slash);

    _pose.rDown = lerp(0.18, -0.24, slash);
    _pose.rForward = lerp(0.58, 1.28, slash);
    _pose.rTwist = -0.16;
    _pose.rBend = lerp(0.72, 0.34, slash);
    _pose.rHandRx = lerp(-1.2, -0.84, slash);

    // Left hand channels mana beside right forearm
    _pose.lDown = 0.28;
    _pose.lForward = lerp(0.85, 1.48, slash);
    _pose.lBend = 0.72;
    _pose.lHandRx = -0.55;
  }
}

/**
 * 3. VALKYRIE — 5-Hit Long-Reach Solar Lance Multi-Thrust, 360° Halberd Sweep & Dragoon Sky-Dive
 */
function authorValkyriePose(
  p: number,
  step: number,
  isHeavy: boolean,
  isAir: boolean,
  actionKind: ActionKind,
  skillSlot: 0 | 1 | 2 | 3,
): void {
  _pose.torsoWeight = 0.92;
  _pose.rightArmWeight = 1.0;
  _pose.leftArmWeight = 0.96;

  if (actionKind === 'dash') {
    // Couched Solar Lance Charge Glide
    _pose.pivotRx = 0.16;
    _pose.spineRx = 0.12;
    _pose.chestRx = 0.14;
    _pose.chestRy = 0.38;
    _pose.rDown = 0.38;
    _pose.rForward = 0.85;
    _pose.rBend = 0.32;
    _pose.rHandRy = -1.18;
    _pose.lDown = 0.48;
    _pose.lForward = -0.32;
    _pose.lBend = 0.58;
    return;
  }

  if (actionKind === 'skill' && skillSlot === 2) {
    // Aegis Dome: Heroic Ground-Plant Banner Slam (Solar Lance Planted Upright!)
    const slam = easeOutQuint(smoothstep(0.15, 0.62, p));
    _pose.pivotY = Math.sin(smoothstep(0, 0.4, p) * Math.PI) * 0.14;
    _pose.spineRx = lerp(-0.12, 0.08, slam);
    _pose.chestRx = lerp(-0.14, 0.1, slam);
    _pose.rDown = lerp(-0.48, 0.32, slam);
    _pose.rForward = 0.88;
    _pose.rBend = lerp(0.55, 0.68, slam);
    _pose.rHandRx = -1.24;
    _pose.lDown = 0.28;
    _pose.lForward = 1.15;
    _pose.lBend = 0.45;
    _pose.lHandRx = -0.55;
    return;
  }

  if (step === 5 || isHeavy || isAir || actionKind === 'skill') {
    // Dragoon Sky-Dive: High Valkyrie Leap Arc + Steep Downward Spear-Plunge!
    const ascend = smoothstep(0, 0.38, p);
    const plunge = easeOutQuint(clamp01((p - 0.36) / 0.54));
    _pose.pivotY = Math.sin(p * Math.PI) * (isAir ? 0.28 : 0.46);
    _pose.pivotZ = Math.sin(plunge * Math.PI) * 0.22;
    _pose.pivotRx = lerp(-0.18 * ascend, 0.38, plunge) * (1 - smoothstep(0.84, 1, p));

    _pose.hipsRy = lerp(-0.24 * ascend, 0.36, plunge);
    _pose.spineRx = lerp(-0.18 * ascend, 0.24, plunge);
    _pose.chestRx = lerp(-0.22 * ascend, 0.32, plunge);
    _pose.chestRy = lerp(-0.32 * ascend, 0.52, plunge);

    // Hoist lance high overhead -> plunge spearhead steeply downward-forward!
    _pose.rDown = lerp(-0.62 * ascend, 0.56, plunge);
    _pose.rForward = lerp(0.45, 1.2, plunge);
    _pose.rTwist = lerp(-0.28 * ascend, 0.42, plunge);
    _pose.rBend = lerp(0.52, 0.1, plunge);
    _pose.rHandRy = -1.18;
    _pose.rHandRx = lerp(-0.25, 0.36, plunge);

    _pose.lDown = lerp(-0.25 * ascend, 0.46, plunge);
    _pose.lForward = lerp(0.95, -0.38, plunge);
    _pose.lBend = 0.52;
    return;
  }

  const { wind, slash } = computeStrikeArc(p, 0.17, 0.64);

  if (step === 1) {
    // Hit 1: Long-Reach Forward Solar Spear Lunging Thrust
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.19;
    _pose.hipsRy = lerp(-0.26 * wind, 0.32, slash);
    _pose.spineRy = lerp(-0.28 * wind, 0.34, slash);
    _pose.spineRx = 0.12;
    _pose.chestRy = lerp(-0.42 * wind, 0.58, slash);
    _pose.chestRx = 0.16;
    _pose.headRy = lerp(0.2 * wind, -0.36, slash);

    // Right shoulder & arm drive dead-straight along spear axis (+Z)
    _pose.rDown = lerp(0.56, 0.2, slash);
    _pose.rForward = lerp(-0.25 * wind, 1.08, slash);
    _pose.rTwist = -0.05;
    _pose.rBend = lerp(0.96, 0.1, slash);
    _pose.rHandRy = lerp(-0.55, -1.22, slash);

    // Left hand guides forward shaft during coil -> snaps back for Dragoon counter-balance
    _pose.lDown = 0.44;
    _pose.lForward = lerp(1.18 * wind, -0.36, slash);
    _pose.lBend = lerp(0.68, 0.52, slash);
  } else if (step === 2) {
    // Hit 2: Advancing High-Angle Heart-Piercer Lunge + Rising Spearhead Snap
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.21;
    _pose.hipsRy = lerp(-0.2 * wind, 0.36, slash);
    _pose.spineRy = lerp(-0.24 * wind, 0.38, slash);
    _pose.spineRx = 0.1;
    _pose.chestRy = lerp(-0.34 * wind, 0.62, slash);
    _pose.chestRx = 0.12;
    _pose.headRy = lerp(0.16 * wind, -0.38, slash);

    _pose.rDown = lerp(0.44, 0.04, slash);
    _pose.rForward = lerp(-0.12 * wind, 1.12, slash);
    _pose.rTwist = -0.18 * slash;
    _pose.rBend = lerp(0.88, 0.1, slash);
    _pose.rHandRy = -1.2;
    _pose.rHandRx = -0.22 * slash;

    // Two-handed rear-shaft guide brace
    _pose.lDown = 0.36;
    _pose.lForward = lerp(0.72, 1.38, slash);
    _pose.lBend = 0.68;
  } else if (step === 3) {
    // Hit 3: Wide 360° Polearm Crescent Halberd Sweep
    const spin = easeOutCubic(clamp01((p - 0.14) / 0.78));
    _pose.pivotZ = Math.sin(spin * Math.PI) * 0.16;
    _pose.pivotRy = spin * Math.PI * 2;
    _pose.hipsRy = lerp(-0.38 * wind, 0.38, spin);
    _pose.spineRy = lerp(-0.42 * wind, 0.42, spin);
    _pose.chestRy = lerp(-0.62 * wind, 0.64, spin);
    _pose.chestRx = 0.16;

    _pose.rDown = 0.18;
    _pose.rForward = lerp(-0.28 * wind, 1.45, spin);
    _pose.rTwist = 0.12;
    _pose.rBend = 0.22;
    _pose.rHandRy = -0.72;

    // Left hand grips mid-shaft driving the wide polearm arc
    _pose.lDown = 0.26;
    _pose.lForward = lerp(0.85, 1.65, spin);
    _pose.lBend = 0.52;
  } else {
    // Hit 4: Rapid Triple-Pierce Solar Flurry (3 Lightning Stabs in One Beat!)
    const stabPulse = Math.abs(Math.sin(p * Math.PI * 3));
    const stabSharp = stabPulse * stabPulse * (3 - 2 * stabPulse);
    _pose.pivotZ = stabSharp * 0.16;
    _pose.hipsRy = 0.28 + stabSharp * 0.1;
    _pose.spineRy = 0.32 + stabSharp * 0.12;
    _pose.spineRx = 0.14;
    _pose.chestRy = 0.48 + stabSharp * 0.16;
    _pose.chestRx = 0.18;
    _pose.headRy = -0.35;

    // Vary stab elevation slightly across the 3 rapid strikes (low -> mid -> high)
    _pose.rDown = 0.3 - p * 0.22;
    _pose.rForward = 0.42 + stabSharp * 0.72;
    _pose.rTwist = -0.06;
    _pose.rBend = 0.82 - stabSharp * 0.72;
    _pose.rHandRy = -1.22;

    // Left hand pumps along polearm shaft in tight coordination
    _pose.lDown = 0.36;
    _pose.lForward = 1.05 + stabSharp * 0.42;
    _pose.lBend = 0.68 - stabSharp * 0.24;
  }
}

/**
 * 4. SHADOWBLADE — 5-Hit Dual-Wield Alternating Twin-Dagger X-Slash & Acrobat Tornado Somersault
 * Animates BOTH rightUpperArm/LowerArm AND leftUpperArm/LowerArm!
 */
function authorShadowbladePose(
  p: number,
  step: number,
  isHeavy: boolean,
  isAir: boolean,
  actionKind: ActionKind,
  skillSlot: 0 | 1 | 2 | 3,
): void {
  _pose.torsoWeight = 0.94;
  _pose.rightArmWeight = 1.0;
  _pose.leftArmWeight = 1.0;

  if (actionKind === 'dash') {
    // Low Shinobi Phantom Dash (Twin Daggers Swept Back Behind Hips!)
    _pose.pivotY = -0.1;
    _pose.pivotRx = 0.26;
    _pose.spineRx = 0.2;
    _pose.chestRx = 0.24;
    _pose.headRx = -0.26;
    _pose.rDown = 0.42;
    _pose.rForward = -0.62;
    _pose.rBend = 0.28;
    _pose.lDown = 0.42;
    _pose.lForward = -0.62;
    _pose.lBend = 0.28;
    return;
  }

  if (step === 5 || isHeavy || isAir || actionKind === 'skill') {
    // Acrobatic Assassin Spin / Twin-Blade Tornado Cross (+ Corkscrew Somersault in Mid-Air!)
    const spin = easeOutCubic(p);
    const spinTurns = actionKind === 'skill' && skillSlot === 3 ? 2 : 1;
    _pose.pivotY = Math.sin(p * Math.PI) * 0.28;
    _pose.pivotRy = spin * Math.PI * 2 * spinTurns;
    if (isAir) {
      _pose.pivotRx = spin * Math.PI * 2;
      _pose.pivotRz = 0.36 * Math.sin(p * Math.PI);
    } else {
      _pose.pivotRz = 0.22 * Math.sin(p * Math.PI);
    }

    _pose.spineRx = 0.2;
    _pose.chestRx = 0.24;
    _pose.headRx = -0.18;

    // Both daggers extended horizontally outward like twin whirling scythe blades!
    _pose.rDown = 0.08;
    _pose.rForward = 0.16;
    _pose.rTwist = 0.12;
    _pose.rBend = 0.14;
    _pose.rHandRy = -0.82;

    _pose.lDown = 0.08;
    _pose.lForward = 0.16;
    _pose.lTwist = -0.12;
    _pose.lBend = 0.14;
    _pose.lHandRy = 0.55;
    return;
  }

  // Predatory assassin low stance & forward lean across ground combos 1..4
  _pose.pivotY = -0.07;
  _pose.spineRx = 0.18;
  _pose.chestRx = 0.24;
  _pose.headRx = -0.18;

  if (step === 1) {
    // Hit 1: Right-Hand Rapid Inward Throat-Slash + Left Arm Reverse-Grip Wing Guard
    const { wind, slash } = computeStrikeArc(p, 0.14, 0.58);
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.14;
    _pose.hipsRy = lerp(-0.22 * wind, 0.3, slash);
    _pose.spineRy = lerp(-0.26 * wind, 0.36, slash);
    _pose.chestRy = lerp(-0.38 * wind, 0.62, slash);

    _pose.rDown = lerp(0.18, 0.28, slash);
    _pose.rForward = lerp(-0.38 * wind, 1.96, slash);
    _pose.rTwist = lerp(-0.18, 0.22, slash);
    _pose.rBend = lerp(0.56, 0.22, slash);
    _pose.rHandRy = 0.25 * slash;

    // Left arm actively guards back in reverse-grip assassin poise
    _pose.lDown = 0.36;
    _pose.lForward = -0.52;
    _pose.lTwist = 0.24;
    _pose.lBend = 0.72;
  } else if (step === 2) {
    // Hit 2: Left-Hand Offhand Reverse-Grip Wide Slash Across Body!
    const { wind, slash } = computeStrikeArc(p, 0.14, 0.58);
    _pose.pivotZ = Math.sin(slash * Math.PI) * 0.15;
    _pose.hipsRy = lerp(0.24 * wind, -0.36, slash);
    _pose.spineRy = lerp(0.28 * wind, -0.44, slash);
    _pose.chestRy = lerp(0.48 * wind, -0.74, slash);
    _pose.headRy = lerp(-0.18 * wind, 0.28, slash);

    // Left offhand sweeps wide reverse-grip crimson arc from left across to right
    _pose.lDown = lerp(0.32, 0.12, slash);
    _pose.lForward = lerp(-0.46 * wind, 2.06, slash);
    _pose.lTwist = lerp(0.24, -0.26, slash);
    _pose.lBend = lerp(0.64, 0.16, slash);
    _pose.lHandRy = 0.38 * slash;

    // Right arm snaps back behind right hip in counter-guard
    _pose.rDown = 0.44;
    _pose.rForward = -0.48;
    _pose.rTwist = 0.18;
    _pose.rBend = 0.66;
  } else if (step === 3) {
    // Hit 3: Rapid Alternating Right-Then-Left Double Fang Cut!
    _pose.pivotZ = Math.sin(p * Math.PI) * 0.16;
    if (p < 0.5) {
      const t1 = easeOutQuint(p * 2);
      _pose.hipsRy = lerp(-0.2, 0.32, t1);
      _pose.chestRy = lerp(-0.35, 0.58, t1);
      // Right fang rising diagonal cut
      _pose.rDown = lerp(0.64, -0.14, t1);
      _pose.rForward = lerp(-0.18, 1.82, t1);
      _pose.rTwist = lerp(0.28, -0.36, t1);
      _pose.rBend = lerp(0.55, 0.2, t1);
      // Left fang coils back ready to pounce
      _pose.lDown = 0.52;
      _pose.lForward = -0.48;
      _pose.lBend = 0.72;
    } else {
      const t2 = easeOutQuint((p - 0.5) * 2);
      _pose.hipsRy = lerp(0.32, -0.36, t2);
      _pose.chestRy = lerp(0.58, -0.68, t2);
      // Left fang immediate rising reverse-grip diagonal cut!
      _pose.lDown = lerp(0.62, -0.16, t2);
      _pose.lForward = lerp(-0.38, 1.92, t2);
      _pose.lTwist = lerp(0.26, -0.32, t2);
      _pose.lBend = lerp(0.58, 0.18, t2);
      // Right fang recoils to side guard
      _pose.rDown = lerp(-0.14, 0.38, t2);
      _pose.rForward = lerp(1.82, -0.42, t2);
      _pose.rBend = 0.52;
    }
  } else {
    // Hit 4: Twin-Arm X-Cross Scissor Slash (Cross X Across Chest -> Explosive Outward Rip!)
    const crossCoil = smoothstep(0, 0.26, p);
    const ripOut = easeOutQuint(clamp01((p - 0.24) / 0.66));
    _pose.pivotZ = Math.sin(ripOut * Math.PI) * 0.2;
    _pose.pivotY = -0.09 + Math.sin(ripOut * Math.PI) * 0.05;
    _pose.chestRx = lerp(0.3 * crossCoil, 0.12, ripOut);
    _pose.spineRx = lerp(0.22 * crossCoil, 0.1, ripOut);

    // Right arm crosses high-left over chest -> rips explosively out to right!
    _pose.rDown = lerp(0.06, 0.42, ripOut);
    _pose.rForward = lerp(2.12 * crossCoil, -0.52, ripOut);
    _pose.rTwist = lerp(-0.28, 0.24, ripOut);
    _pose.rBend = lerp(0.52, 0.12, ripOut);
    _pose.rHandRy = lerp(0.25, -0.65, ripOut);

    // Left arm crosses low-right under right arm -> rips explosively out to left!
    _pose.lDown = lerp(0.34, -0.08, ripOut);
    _pose.lForward = lerp(2.12 * crossCoil, -0.52, ripOut);
    _pose.lTwist = lerp(0.28, -0.24, ripOut);
    _pose.lBend = lerp(0.52, 0.12, ripOut);
    _pose.lHandRy = lerp(-0.15, 0.55, ripOut);
  }
}

function slerpTorsoBone(
  bone: THREE.Object3D | null | undefined,
  rx: number,
  ry: number,
  rz: number,
  weight: number,
): void {
  if (!bone || weight <= 0.0001) return;
  _euler.set(rx, ry, rz, 'YXZ');
  _qTarget.setFromEuler(_euler);
  bone.quaternion.slerp(_qTarget, weight);
}

function slerpRightArmChain(
  targets: HumanoidChoreographyTargets,
  state: PivotChoreoState,
  weight: number,
): void {
  if (weight <= 0.0001) return;

  if (targets.rightUpperArm) {
    _euler.set(_pose.rTwist, _pose.rForward, _pose.rDown, 'YZX');
    _qTarget.setFromEuler(_euler);
    if (state.isAPose) {
      _qAdapted.multiplyQuaternions(_qTarget, state.rUpperAtoT);
      targets.rightUpperArm.quaternion.slerp(_qAdapted, weight);
    } else {
      targets.rightUpperArm.quaternion.slerp(_qTarget, weight);
    }
  }

  if (targets.rightLowerArm) {
    _euler.set(_pose.rForeRoll, Math.max(0.05, _pose.rBend), 0, 'YZX');
    _qTarget.setFromEuler(_euler);
    if (state.isAPose) {
      _qAdapted.multiplyQuaternions(state.rUpperAtoTInv, _qTarget).multiply(state.rLowerAtoT);
      targets.rightLowerArm.quaternion.slerp(_qAdapted, weight);
    } else {
      targets.rightLowerArm.quaternion.slerp(_qTarget, weight);
    }
  }

  if (targets.rightHand) {
    _euler.set(_pose.rHandRx, _pose.rHandRy, _pose.rHandRz, 'YXZ');
    _qTarget.setFromEuler(_euler);
    if (state.isAPose) {
      _qAdapted.multiplyQuaternions(state.rLowerAtoTInv, _qTarget).multiply(state.rLowerAtoT);
      targets.rightHand.quaternion.slerp(_qAdapted, weight);
    } else {
      targets.rightHand.quaternion.slerp(_qTarget, weight);
    }
  }
}

function slerpLeftArmChain(
  targets: HumanoidChoreographyTargets,
  state: PivotChoreoState,
  weight: number,
): void {
  if (weight <= 0.0001) return;

  if (targets.leftUpperArm) {
    _euler.set(_pose.lTwist, -_pose.lForward, -_pose.lDown, 'YZX');
    _qTarget.setFromEuler(_euler);
    if (state.isAPose) {
      _qAdapted.multiplyQuaternions(_qTarget, state.lUpperAtoT);
      targets.leftUpperArm.quaternion.slerp(_qAdapted, weight);
    } else {
      targets.leftUpperArm.quaternion.slerp(_qTarget, weight);
    }
  }

  if (targets.leftLowerArm) {
    _euler.set(_pose.lForeRoll, -Math.max(0.05, _pose.lBend), 0, 'YZX');
    _qTarget.setFromEuler(_euler);
    if (state.isAPose) {
      _qAdapted.multiplyQuaternions(state.lUpperAtoTInv, _qTarget).multiply(state.lLowerAtoT);
      targets.leftLowerArm.quaternion.slerp(_qAdapted, weight);
    } else {
      targets.leftLowerArm.quaternion.slerp(_qTarget, weight);
    }
  }

  if (targets.leftHand) {
    _euler.set(_pose.lHandRx, _pose.lHandRy, _pose.lHandRz, 'YXZ');
    _qTarget.setFromEuler(_euler);
    if (state.isAPose) {
      _qAdapted.multiplyQuaternions(state.lLowerAtoTInv, _qTarget).multiply(state.lLowerAtoT);
      targets.leftHand.quaternion.slerp(_qAdapted, weight);
    } else {
      targets.leftHand.quaternion.slerp(_qTarget, weight);
    }
  }
}

function dampPivotToZero(pivot: THREE.Object3D, damp: number): void {
  pivot.position.x += (0 - pivot.position.x) * damp;
  pivot.position.y += (0 - pivot.position.y) * damp;
  pivot.position.z += (0 - pivot.position.z) * damp;

  const rx = wrapAngleRad(pivot.rotation.x);
  const ry = wrapAngleRad(pivot.rotation.y);
  const rz = wrapAngleRad(pivot.rotation.z);
  pivot.rotation.x = rx + (0 - rx) * damp;
  pivot.rotation.y = ry + (0 - ry) * damp;
  pivot.rotation.z = rz + (0 - rz) * damp;

  if (Math.abs(pivot.position.x) < 1e-4) pivot.position.x = 0;
  if (Math.abs(pivot.position.y) < 1e-4) pivot.position.y = 0;
  if (Math.abs(pivot.position.z) < 1e-4) pivot.position.z = 0;
  if (Math.abs(pivot.rotation.x) < 1e-4) pivot.rotation.x = 0;
  if (Math.abs(pivot.rotation.y) < 1e-4) pivot.rotation.y = 0;
  if (Math.abs(pivot.rotation.z) < 1e-4) pivot.rotation.z = 0;
}

/**
 * Applies per-job 5-hit anime martial choreography, heavy/Iaido/sky-dive finishers,
 * mid-air flips, and levitating caster postures AFTER `mixer.update(dt)` and BEFORE `vrm.update(dt)`.
 * Smoothly blends back to 0 when not attacking, casting, or dashing.
 */
export function applyJobCombatChoreography(
  classId: ClassId,
  targets: HumanoidChoreographyTargets,
  pivot: THREE.Object3D,
  motion: GlbCharacterMotion & JobActionMotionExtras,
  dt: number,
): void {
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
  const state = getOrCreatePivotState(pivot, targets);

  const skillTimer = motion.skillAnimTimer ?? 0;
  const attackTimer = motion.attackTimer ?? 0;
  const isDashing = Boolean(motion.isDashing);

  const hasSkill = skillTimer > 0.001;
  const hasAttack = attackTimer > 0.001;
  const active = hasSkill || hasAttack || isDashing;

  // Detect rising edges of attacks & skills to normalize pivot angles & track swing duration
  const newAttackStarted = hasAttack && attackTimer > state.lastAttackTimer + 0.015;
  const newSkillStarted = hasSkill && skillTimer > state.lastSkillTimer + 0.015;

  if (newAttackStarted || newSkillStarted) {
    pivot.rotation.x = wrapAngleRad(pivot.rotation.x);
    pivot.rotation.y = wrapAngleRad(pivot.rotation.y);
    pivot.rotation.z = wrapAngleRad(pivot.rotation.z);
  }

  if (newAttackStarted) {
    const rawStep = Math.max(1, Math.round(motion.comboStep || 1));
    const normStep = ((rawStep - 1) % 5) + 1;
    const defaultDur = motion.isHeavyAttack || normStep === 5 ? 0.34 : 0.25;
    state.trackedAttackDur = Math.max(0.12, motion.attackDuration ?? Math.max(attackTimer, defaultDur));
  } else if (hasAttack && motion.attackDuration && motion.attackDuration > 0.08) {
    state.trackedAttackDur = motion.attackDuration;
  }

  if (newSkillStarted) {
    state.trackedSkillDur = Math.max(0.2, skillTimer);
  }

  state.lastAttackTimer = attackTimer;
  state.lastSkillTimer = skillTimer;

  if (active) {
    const blendInRate = isDashing ? 22 : 34;
    state.blend += (1 - state.blend) * (1 - Math.exp(-blendInRate * safeDt));
    if (state.blend > 0.999) state.blend = 1;

    if (hasSkill) {
      state.lastActionKind = 'skill';
      state.lastSkillSlot = motion.activeSkillSlot ?? 0;
      state.lastWasAir = Boolean(motion.isAirAttack || !motion.grounded);
      state.lastProgress = clamp01(1 - skillTimer / Math.max(0.12, state.trackedSkillDur));
    } else if (hasAttack) {
      state.lastActionKind = 'attack';
      const rawStep = Math.max(1, Math.round(motion.comboStep || 1));
      state.lastComboStep = ((rawStep - 1) % 5) + 1;
      state.lastWasHeavy = Boolean(motion.isHeavyAttack);
      state.lastWasAir = Boolean(motion.isAirAttack || !motion.grounded);
      state.lastProgress = clamp01(1 - attackTimer / Math.max(0.12, state.trackedAttackDur));
    } else {
      state.lastActionKind = 'dash';
      state.lastProgress = 0.5;
    }
    state.wasActive = true;
  } else {
    if (state.wasActive) {
      // Wrap any completed 2*PI spin angle into [-PI, PI] so blend-out never unwinds backwards
      pivot.rotation.x = wrapAngleRad(pivot.rotation.x);
      pivot.rotation.y = wrapAngleRad(pivot.rotation.y);
      pivot.rotation.z = wrapAngleRad(pivot.rotation.z);
      state.wasActive = false;
    }
    const blendOutDamp = 1 - Math.exp(-16 * safeDt);
    state.blend += (0 - state.blend) * blendOutDamp;
    if (state.blend < 0.002) {
      state.blend = 0;
      dampPivotToZero(pivot, blendOutDamp);
      return;
    }
  }

  resetPoseBuffer();

  const p = state.lastProgress;
  const step = state.lastComboStep;
  const isHeavy = state.lastWasHeavy;
  const isAir = state.lastWasAir;
  const actionKind = state.lastActionKind;
  const skillSlot = state.lastSkillSlot;

  if (classId === 'arcanist') {
    authorArcanistPose(p, step, isHeavy, isAir, actionKind, skillSlot, motion.elapsed);
  } else if (classId === 'valkyrie') {
    authorValkyriePose(p, step, isHeavy, isAir, actionKind, skillSlot);
  } else if (classId === 'shadowblade') {
    authorShadowbladePose(p, step, isHeavy, isAir, actionKind, skillSlot);
  } else {
    authorBladeweaverPose(p, step, isHeavy, isAir, actionKind, skillSlot);
  }

  const w = state.blend;
  const torsoW = clamp01(w * _pose.torsoWeight);
  const rightW = clamp01(w * _pose.rightArmWeight);
  const leftW = clamp01(w * _pose.leftArmWeight);

  slerpTorsoBone(targets.hips, _pose.hipsRx, _pose.hipsRy, _pose.hipsRz, torsoW * 0.75);
  slerpTorsoBone(targets.spine, _pose.spineRx, _pose.spineRy, _pose.spineRz, torsoW);
  if (targets.upperChest) {
    slerpTorsoBone(
      targets.chest,
      _pose.chestRx * 0.58,
      _pose.chestRy * 0.58,
      _pose.chestRz * 0.58,
      torsoW,
    );
    slerpTorsoBone(
      targets.upperChest,
      _pose.chestRx * 0.48,
      _pose.chestRy * 0.48,
      _pose.chestRz * 0.48,
      torsoW,
    );
  } else {
    slerpTorsoBone(targets.chest, _pose.chestRx, _pose.chestRy, _pose.chestRz, torsoW);
  }
  slerpTorsoBone(targets.head, _pose.headRx, _pose.headRy, _pose.headRz, torsoW * 0.72);

  slerpRightArmChain(targets, state, rightW);
  slerpLeftArmChain(targets, state, leftW);

  if (active) {
    const pivotDamp = 1 - Math.exp(-26 * safeDt);
    pivot.position.x += (_pose.pivotX - pivot.position.x) * pivotDamp;
    pivot.position.y += (_pose.pivotY - pivot.position.y) * pivotDamp;
    pivot.position.z += (_pose.pivotZ - pivot.position.z) * pivotDamp;

    // Follow full continuous spin trajectory directly while active so 360° spins never clip at 180°
    if (Math.abs(_pose.pivotRx) > 1.2) {
      pivot.rotation.x = _pose.pivotRx;
    } else {
      pivot.rotation.x += (_pose.pivotRx - pivot.rotation.x) * pivotDamp;
    }
    if (Math.abs(_pose.pivotRy) > 1.2) {
      pivot.rotation.y = _pose.pivotRy;
    } else {
      pivot.rotation.y += (_pose.pivotRy - pivot.rotation.y) * pivotDamp;
    }
    pivot.rotation.z += (_pose.pivotRz - pivot.rotation.z) * pivotDamp;
  } else {
    dampPivotToZero(pivot, 1 - Math.exp(-16 * safeDt));
  }
}
