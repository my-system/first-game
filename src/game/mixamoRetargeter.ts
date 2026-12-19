import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { AutoRiggedHumanoid, GlbCharacterMotion } from './humanoidAutoRig';
import type { CharacterAnimState } from './glbCharacterRig';

export interface MixamoClipSet {
  standIdle?: THREE.Group | null;
  run?: THREE.Group | null;
  attack?: THREE.Group | null;
  dash?: THREE.Group | null;
  skill?: THREE.Group | null;
  jump?: THREE.Group | null;
}

type MappedBoneKey =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'head'
  | 'rightUpperArm'
  | 'rightForearm'
  | 'rightHand'
  | 'leftUpperArm'
  | 'leftForearm'
  | 'leftHand'
  | 'rightThigh'
  | 'rightShin'
  | 'leftThigh'
  | 'leftShin';

interface RetargetBoneEntry {
  key: MappedBoneKey;
  parentKey: MappedBoneKey | null;
  srcBone: THREE.Object3D;
  tgtBone: THREE.Bone;
  srcRestWorldQ: THREE.Quaternion;
  qAtoT: THREE.Quaternion;
}

export interface MixamoRetargeter {
  setState: (state: CharacterAnimState, forceRestart?: boolean) => void;
  update: (dt: number, motion?: GlbCharacterMotion) => void;
  dispose: () => void;
}

function normalizeBoneName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^mixamorig\d*:?_?/, '')
    .replace(/[^a-z0-9]/g, '');
}

function findMixamoBone(root: THREE.Object3D, candidates: string[]): THREE.Object3D | null {
  const byNorm = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    const norm = normalizeBoneName(obj.name);
    if (norm && !byNorm.has(norm)) {
      byNorm.set(norm, obj);
    }
  });
  for (const c of candidates) {
    const found = byNorm.get(c.toLowerCase());
    if (found) return found;
  }
  return null;
}

const _vSrc = new THREE.Vector3();
const _vSrcChild = new THREE.Vector3();
const _vTgt = new THREE.Vector3();
const _vTgtChild = new THREE.Vector3();
const _qSrcCurr = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qDesired = new THREE.Quaternion();
const _qInvParent = new THREE.Quaternion();

/**
 * Retargets Mixamo skeletal mocap animations (`idle`, `combat_idle`, `run`, `attack`, `dash`, `skill`, `jump`)
 * from a hidden Mixamo source rig onto our runtime 16-bone `AutoRiggedHumanoid` SkinnedMesh.
 */
export function createMixamoRetargeter(
  autoRig: AutoRiggedHumanoid,
  combatIdleFbx: THREE.Group,
  clips: MixamoClipSet,
): MixamoRetargeter {
  const sourceRoot = SkeletonUtils.clone(combatIdleFbx);
  sourceRoot.position.set(0, 0, 0);
  sourceRoot.rotation.set(0, 0, 0);
  sourceRoot.scale.set(1, 1, 1);

  // Capture rest-pose transforms BEFORE playing any animations
  sourceRoot.updateMatrixWorld(true);
  autoRig.root.updateMatrixWorld(true);

  const hipsRestZ = autoRig.bones.hips.position.z;
  const srcHips = findMixamoBone(sourceRoot, ['hips']);
  const srcHead = findMixamoBone(sourceRoot, ['head']);
  const srcHipsRestY = srcHips ? srcHips.position.y : 100;

  let srcHeight = 1.75;
  if (srcHips && srcHead) {
    srcHips.getWorldPosition(_vSrc);
    srcHead.getWorldPosition(_vSrcChild);
    srcHeight = Math.max(0.5, (_vSrcChild.y - _vSrc.y) * 2.1);
  } else {
    const box = new THREE.Box3().setFromObject(sourceRoot);
    const bSize = new THREE.Vector3();
    box.getSize(bSize);
    if (bSize.y > 0.1) srcHeight = bSize.y;
  }
  const heightScale = 1.75 / srcHeight;

  // Save clean identity target world directions before any animation runs
  const prevRootPos = autoRig.root.position.clone();
  const prevRootQuat = autoRig.root.quaternion.clone();
  const prevRootScale = autoRig.root.scale.clone();
  autoRig.root.position.set(0, 0, 0);
  autoRig.root.quaternion.identity();
  autoRig.root.scale.set(1, 1, 1);
  autoRig.root.updateMatrixWorld(true);

  const mappingDefs: {
    key: MappedBoneKey;
    parentKey: MappedBoneKey | null;
    srcNames: string[];
    childTgtBone?: THREE.Bone;
    srcChildNames?: string[];
  }[] = [
    { key: 'hips', parentKey: null, srcNames: ['hips'] },
    { key: 'spine', parentKey: 'hips', srcNames: ['spine1', 'spine'] },
    { key: 'chest', parentKey: 'spine', srcNames: ['spine2', 'chest'] },
    { key: 'head', parentKey: 'chest', srcNames: ['head'] },
    {
      key: 'rightUpperArm',
      parentKey: 'chest',
      srcNames: ['rightarm'],
      childTgtBone: autoRig.bones.rightForearm,
      srcChildNames: ['rightforearm'],
    },
    {
      key: 'rightForearm',
      parentKey: 'rightUpperArm',
      srcNames: ['rightforearm'],
      childTgtBone: autoRig.bones.rightHand,
      srcChildNames: ['righthand'],
    },
    { key: 'rightHand', parentKey: 'rightForearm', srcNames: ['righthand'] },
    {
      key: 'leftUpperArm',
      parentKey: 'chest',
      srcNames: ['leftarm'],
      childTgtBone: autoRig.bones.leftForearm,
      srcChildNames: ['leftforearm'],
    },
    {
      key: 'leftForearm',
      parentKey: 'leftUpperArm',
      srcNames: ['leftforearm'],
      childTgtBone: autoRig.bones.leftHand,
      srcChildNames: ['lefthand'],
    },
    { key: 'leftHand', parentKey: 'leftForearm', srcNames: ['lefthand'] },
    { key: 'rightThigh', parentKey: 'hips', srcNames: ['rightupleg'] },
    { key: 'rightShin', parentKey: 'rightThigh', srcNames: ['rightleg'] },
    { key: 'leftThigh', parentKey: 'hips', srcNames: ['leftupleg'] },
    { key: 'leftShin', parentKey: 'leftThigh', srcNames: ['leftleg'] },
  ];

  const entries: RetargetBoneEntry[] = [];
  for (const def of mappingDefs) {
    const srcBone = findMixamoBone(sourceRoot, def.srcNames);
    if (!srcBone) continue;
    const tgtBone = autoRig.bones[def.key];

    const srcRestWorldQ = new THREE.Quaternion();
    srcBone.getWorldQuaternion(srcRestWorldQ);

    const qAtoT = new THREE.Quaternion();
    if (def.childTgtBone && def.srcChildNames) {
      const srcChild = findMixamoBone(sourceRoot, def.srcChildNames);
      if (srcChild) {
        srcBone.getWorldPosition(_vSrc);
        srcChild.getWorldPosition(_vSrcChild);
        tgtBone.getWorldPosition(_vTgt);
        def.childTgtBone.getWorldPosition(_vTgtChild);

        const srcDir = _vSrcChild.sub(_vSrc).normalize();
        const tgtDir = _vTgtChild.sub(_vTgt).normalize();
        if (srcDir.lengthSq() > 0.5 && tgtDir.lengthSq() > 0.5) {
          qAtoT.setFromUnitVectors(tgtDir, srcDir);
        }
      }
    }

    entries.push({
      key: def.key,
      parentKey: def.parentKey,
      srcBone,
      tgtBone,
      srcRestWorldQ,
      qAtoT,
    });
  }

  autoRig.root.position.copy(prevRootPos);
  autoRig.root.quaternion.copy(prevRootQuat);
  autoRig.root.scale.copy(prevRootScale);
  autoRig.root.updateMatrixWorld(true);

  const mixer = new THREE.AnimationMixer(sourceRoot);
  const actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>> = {};
  let currentState: CharacterAnimState = 'idle';

  const combatIdleClip = combatIdleFbx.animations?.[0] ?? null;
  const standIdleClip = clips.standIdle?.animations?.[0] ?? combatIdleClip;
  const runClip = clips.run?.animations?.[0] ?? null;
  const attackClip = clips.attack?.animations?.[0] ?? null;
  const dashClip = clips.dash?.animations?.[0] ?? null;
  const skillClip = clips.skill?.animations?.[0] ?? attackClip;
  const jumpClip = clips.jump?.animations?.[0] ?? null;

  if (standIdleClip) {
    actions.idle = mixer.clipAction(standIdleClip);
    actions.idle.play();
  }
  if (combatIdleClip) {
    actions.combat_idle = mixer.clipAction(combatIdleClip);
  }
  if (runClip) {
    actions.run = mixer.clipAction(runClip);
  }

  const configureOneShot = (clip: THREE.AnimationClip | null, timeScale: number) => {
    if (!clip) return undefined;
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = timeScale;
    return action;
  };

  actions.jump = configureOneShot(jumpClip, 1.1);
  actions.attack = configureOneShot(attackClip, 1.55);
  actions.dash = configureOneShot(dashClip, 1.65);
  actions.skill = configureOneShot(skillClip, 1.35);

  const charWorldQs = new Map<MappedBoneKey, THREE.Quaternion>();
  for (const e of entries) {
    charWorldQs.set(e.key, new THREE.Quaternion());
  }

  const setState = (nextState: CharacterAnimState, forceRestart = false) => {
    const nextAction = actions[nextState] ?? actions.idle;
    if (!nextAction) return;

    if (nextState === currentState) {
      if (forceRestart) {
        nextAction.reset();
        nextAction.play();
      }
      return;
    }

    const prevAction = actions[currentState];
    const fade =
      nextState === 'dash' || nextState === 'attack' || nextState === 'skill'
        ? 0.08
        : nextState === 'run' || nextState === 'jump'
          ? 0.14
          : nextState === 'idle' && currentState === 'combat_idle'
            ? 0.35
            : 0.18;

    nextAction.reset();
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fade, true);
    }
    currentState = nextState;
  };

  const update = (dt: number, motion?: GlbCharacterMotion) => {
    mixer.update(dt);
    sourceRoot.updateMatrixWorld(true);

    for (const entry of entries) {
      entry.srcBone.getWorldQuaternion(_qSrcCurr);
      // deltaWorldQ = srcCurrWorldQ * inv(srcRestWorldQ)
      _qDelta.copy(entry.srcRestWorldQ).invert();
      _qDelta.premultiply(_qSrcCurr);

      // tgtDesiredWorldQ (in character-root space) = deltaWorldQ * qAtoT
      _qDesired.multiplyQuaternions(_qDelta, entry.qAtoT);

      const parentQ = entry.parentKey ? charWorldQs.get(entry.parentKey) : undefined;
      if (parentQ) {
        _qInvParent.copy(parentQ).invert();
        entry.tgtBone.quaternion.multiplyQuaternions(_qInvParent, _qDesired);
      } else {
        entry.tgtBone.quaternion.copy(_qDesired);
      }
      charWorldQs.get(entry.key)!.copy(_qDesired);
    }

    if (srcHips) {
      const hipDy = Math.max(-0.18, Math.min(0.18, (srcHips.position.y - srcHipsRestY) * heightScale));
      autoRig.bones.hips.position.set(0, autoRig.hipsRestY + hipDy, hipsRestZ);
    }

    if (motion) {
      const damp = 1 - Math.exp(-15 * Math.max(dt, 0.001));
      let capeUpRx = 0.08 + Math.sin(motion.elapsed * 1.9) * 0.04;
      let capeLowRx = 0.07 + Math.sin(motion.elapsed * 1.9 - 0.8) * 0.06;
      const capeUpRz = Math.sin(motion.elapsed * 1.15) * 0.02;

      if (currentState === 'dash') {
        capeUpRx = 0.72;
        capeLowRx = 0.55;
      } else if (currentState === 'skill' || motion.attackTimer > 0) {
        capeUpRx = 0.58;
        capeLowRx = 0.44;
      } else if (!motion.grounded) {
        capeUpRx = Math.max(0.15, 0.35 - motion.verticalVel * 0.03);
        capeLowRx = Math.max(0.1, 0.25 - motion.verticalVel * 0.025);
      } else if (motion.speed > 0.4) {
        capeUpRx = 0.40 + Math.min(0.24, motion.speed * 0.022) + Math.sin(motion.gaitPhase * 2) * 0.08;
        capeLowRx = 0.32 + Math.sin(motion.gaitPhase * 2 - 0.75) * 0.13;
      }

      autoRig.bones.capeUpper.rotation.x += (capeUpRx - autoRig.bones.capeUpper.rotation.x) * damp;
      autoRig.bones.capeUpper.rotation.z += (capeUpRz - autoRig.bones.capeUpper.rotation.z) * damp;
      autoRig.bones.capeLower.rotation.x += (capeLowRx - autoRig.bones.capeLower.rotation.x) * damp;

      autoRig.root.scale.x += (motion.squashX - autoRig.root.scale.x) * damp;
      autoRig.root.scale.y += (motion.squashY - autoRig.root.scale.y) * damp;
      autoRig.root.scale.z += (motion.squashX - autoRig.root.scale.z) * damp;
    }
  };

  return {
    setState,
    update,
    dispose: () => {
      mixer.stopAllAction();
      charWorldQs.clear();
    },
  };
}
