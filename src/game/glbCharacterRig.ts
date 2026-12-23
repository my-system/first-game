import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  applyAnimeCelShading,
  cloneGlbScene,
  loadColorTextureSafe,
  loadFbxSafe,
  loadGlbSafe,
  normalizeModelToGround,
} from './glbAssetLoader';
import {
  createAutoRiggedHumanoid,
  type AutoRiggedHumanoid,
  type GlbCharacterMotion,
} from './humanoidAutoRig';
import type {
  CharacterAppearance,
  CharacterModelFormat,
  ClassId,
  GenderId,
} from '../types/game';
import { buildClassWeaponSet, type WeaponSetHandle } from './classWeaponFactory';
import {
  applyJobCombatChoreography,
  type HumanoidChoreographyTargets,
  type JobActionMotionExtras,
} from './jobCombatChoreography';
import { createMixamoRetargeter, type MixamoRetargeter } from './mixamoRetargeter';
import { attachVrmCharacterAndWeapon } from './vrmCharacterRig';
import {
  getAssetLoaderMode,
  setActivePlayerRigDiagnostic,
} from './assetLoaderDiagnostics';

export type { GlbCharacterMotion, JobActionMotionExtras };
export type ExtendedCharacterMotion = GlbCharacterMotion & JobActionMotionExtras;
export type CharacterAnimState = 'idle' | 'combat_idle' | 'run' | 'attack' | 'dash' | 'skill' | 'jump';

export interface GlbCharacterController {
  hasGlbCharacter: boolean;
  hasSkeletalAnimation: boolean;
  setState: (state: CharacterAnimState, forceRestart?: boolean) => void;
  update: (dt: number, motion?: ExtendedCharacterMotion) => void;
  applyAppearance?: (appearance: CharacterAppearance) => void;
  getWeaponTrailSegment?: (
    outBase: THREE.Vector3,
    outTip: THREE.Vector3,
    hand?: 'right' | 'left',
  ) => boolean;
  dispose: () => void;
}

function findHumanoidBoneByCandidates(root: THREE.Object3D, candidates: string[]): THREE.Object3D | null {
  const byNorm = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    const norm = obj.name
      .toLowerCase()
      .replace(/^mixamorig\d*:?_?/, '')
      .replace(/[^a-z0-9]/g, '');
    if (norm && !byNorm.has(norm)) {
      byNorm.set(norm, obj);
    }
  });
  for (const cand of candidates) {
    const found = byNorm.get(cand);
    if (found) return found;
  }
  return null;
}

function cacheGlbHumanoidTargets(root: THREE.Object3D): HumanoidChoreographyTargets {
  return {
    hips: findHumanoidBoneByCandidates(root, ['hips', 'pelvis']),
    spine: findHumanoidBoneByCandidates(root, ['spine']),
    chest: findHumanoidBoneByCandidates(root, ['spine1', 'chest']),
    upperChest: findHumanoidBoneByCandidates(root, ['spine2', 'upperchest']),
    neck: findHumanoidBoneByCandidates(root, ['neck']),
    head: findHumanoidBoneByCandidates(root, ['head']),
    rightShoulder: findHumanoidBoneByCandidates(root, ['rightshoulder', 'shoulderr']),
    rightUpperArm: findHumanoidBoneByCandidates(root, ['rightarm', 'rightupperarm', 'upperarmr']),
    rightLowerArm: findHumanoidBoneByCandidates(root, ['rightforearm', 'rightlowerarm', 'forearmr']),
    rightHand: findHumanoidBoneByCandidates(root, ['righthand', 'handr']),
    leftShoulder: findHumanoidBoneByCandidates(root, ['leftshoulder', 'shoulderl']),
    leftUpperArm: findHumanoidBoneByCandidates(root, ['leftarm', 'leftupperarm', 'upperarml']),
    leftLowerArm: findHumanoidBoneByCandidates(root, ['leftforearm', 'leftlowerarm', 'forearml']),
    leftHand: findHumanoidBoneByCandidates(root, ['lefthand', 'handl']),
  };
}

function findHandBone(root: THREE.Object3D, side: 'right' | 'left'): THREE.Object3D | null {
  const preferredNames =
    side === 'right'
      ? ['RightHand', 'mixamorigRightHand', 'hand_r', 'Hand_R', 'Bip01_R_Hand', 'R_Hand']
      : ['LeftHand', 'mixamorigLeftHand', 'hand_l', 'Hand_L', 'Bip01_L_Hand', 'L_Hand'];

  for (const name of preferredNames) {
    const found = root.getObjectByName(name);
    if (found) return found;
  }

  const sideToken = side === 'right' ? 'right' : 'left';
  const suffixA = side === 'right' ? '_r' : '_l';
  const suffixB = side === 'right' ? '.r' : '.l';

  let fallback: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (fallback) return;
    const lower = obj.name.toLowerCase();
    if (lower.includes('hand') && (lower.includes(sideToken) || lower.endsWith(suffixA) || lower.includes(suffixB))) {
      fallback = obj;
    }
  });
  return fallback;
}

function findClip(clips: THREE.AnimationClip[], keywords: string[]): THREE.AnimationClip | null {
  for (const kw of keywords) {
    const found = clips.find((c) => c.name.toLowerCase().includes(kw));
    if (found) return found;
  }
  return null;
}

function applySwordGlowTint(sword: THREE.Object3D) {
  sword.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const applyMat = (mat: THREE.Material) => {
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshToonMaterial) {
        mat.emissive.setHex(0x164e63);
        mat.emissiveIntensity = 0.28;
        mat.needsUpdate = true;
      }
    };
    if (Array.isArray(child.material)) {
      child.material.forEach(applyMat);
    } else if (child.material) {
      applyMat(child.material);
    }
  });
}

function applyClassGripOffset(weapon: THREE.Object3D, classId: ClassId, isLeft: boolean, autoRigMode: boolean) {
  if (classId === 'arcanist') {
    weapon.position.y -= 0.72;
  } else if (classId === 'valkyrie') {
    weapon.position.y -= 0.75;
  } else if (classId === 'shadowblade') {
    weapon.position.y -= 0.09;
    weapon.rotation.y = isLeft ? -Math.PI * 0.35 : Math.PI * 0.35;
  } else {
    weapon.position.y -= autoRigMode ? 0.165 : 0.14;
    weapon.rotation.y = Math.PI * 0.45;
  }
}

export interface AttachGlbOptions {
  gender?: GenderId;
  modelFormat?: CharacterModelFormat;
  customVrmUrl?: string | null;
  modelPath?: string;
  weaponPath?: string;
  classId?: ClassId;
  appearance?: CharacterAppearance;
  reportAsActivePlayer?: boolean;
}

/**
 * Loads `.vrm` via `@pixiv/three-vrm` (with live tinting, class weapons & accessories),
 * or Mixamo rigged FBX / `character.glb` / `character_male.glb`, plus `sword.glb` / class weapons.
 * Static `.glb` humanoid meshes without embedded skeletal clips are automatically rigged
 * into an articulated 16-bone SkinnedMesh at runtime via `createAutoRiggedHumanoid`.
 */
export async function attachGlbCharacterAndWeapon(
  rigRoot: THREE.Group,
  fallbackBodyGroup: THREE.Group,
  fallbackWeaponPivot: THREE.Group,
  opts?: AttachGlbOptions,
): Promise<GlbCharacterController> {
  const gender: GenderId = opts?.gender ?? 'female';
  const classId: ClassId = opts?.classId ?? 'bladeweaver';
  const wantVrm = opts?.modelFormat !== 'glb';
  const reportActive = opts?.reportAsActivePlayer !== false;
  const vrmUrl =
    opts?.customVrmUrl || (gender === 'male' ? '/models/character_male.vrm' : '/models/character.vrm');
  const charGlbUrl = opts?.modelPath ?? (gender === 'male' ? '/models/character_male.glb' : '/models/character.glb');
  const swordGlbUrl = opts?.weaponPath ?? (gender === 'male' ? '/models/sword_male.glb' : '/models/sword.glb');

  if (getAssetLoaderMode() === 'fallback') {
    fallbackBodyGroup.visible = true;
    if (reportActive) {
      setActivePlayerRigDiagnostic({
        kind: 'procedural',
        url: 'procedural://anime-character-mesh',
        source: 'procedural',
        sizeBytes: 0,
        loadMs: 0,
        materialCount: 0,
        boneCount: 0,
        note: 'Mode Paksa Fallback 3D aktif (karakter anime procedural langsung).',
      });
    }
    return {
      hasGlbCharacter: false,
      hasSkeletalAnimation: false,
      setState: () => {},
      update: () => {},
      applyAppearance: (appearance) => {
        const b = THREE.MathUtils.clamp(appearance.buildScale || 1, 0.72, 1.38);
        const h = THREE.MathUtils.clamp(appearance.heightScale || 1, 0.72, 1.38);
        fallbackBodyGroup.scale.set(b, h, b);
      },
      dispose: () => {},
    };
  }

  const [
    mocapIdleFbx,
    mocapStandIdleFbx,
    mocapRunFbx,
    mocapAttackFbx,
    mocapDashFbx,
    mocapSkillFbx,
    mocapJumpFbx,
    swordGltfPrimary,
    swordGltfFallback,
  ] = await Promise.all([
    loadFbxSafe('/models/mocap_idle.fbx'),
    loadFbxSafe('/models/mocap_stand_idle.fbx'),
    loadFbxSafe('/models/mocap_run.fbx'),
    loadFbxSafe('/models/mocap_attack.fbx'),
    loadFbxSafe('/models/mocap_dash.fbx'),
    loadFbxSafe('/models/mocap_skill.fbx'),
    loadFbxSafe('/models/mocap_jump.fbx'),
    loadGlbSafe(swordGlbUrl),
    swordGlbUrl === '/models/sword.glb' ? Promise.resolve(null) : loadGlbSafe('/models/sword.glb'),
  ]);
  const swordGltf = swordGltfPrimary ?? swordGltfFallback;

  if (wantVrm) {
    const vrmCtrl = await attachVrmCharacterAndWeapon(rigRoot, fallbackBodyGroup, {
      vrmUrl,
      mocapClips: {
        standIdle: mocapStandIdleFbx,
        combatIdle: mocapIdleFbx,
        run: mocapRunFbx,
        attack: mocapAttackFbx,
        dash: mocapDashFbx,
        skill: mocapSkillFbx,
        jump: mocapJumpFbx,
      },
      swordGltf,
      onApplySwordTint: applySwordGlowTint,
      classId,
      appearance: opts?.appearance,
      reportAsActivePlayer: reportActive,
    });
    if (vrmCtrl) {
      return vrmCtrl;
    }
  }

  const [idleFbx, runFbx, attackFbx, charGltf, albedoTex] = await Promise.all([
    gender === 'female' ? loadFbxSafe('/models/character_idle.fbx') : Promise.resolve(null),
    gender === 'female' ? loadFbxSafe('/models/character_run.fbx') : Promise.resolve(null),
    gender === 'female' ? loadFbxSafe('/models/character_attack.fbx') : Promise.resolve(null),
    loadGlbSafe(charGlbUrl),
    loadColorTextureSafe(gender === 'male' ? '/models/character_male_albedo.png' : '/models/character_albedo.png', true),
  ]);

  let mixer: THREE.AnimationMixer | null = null;
  let currentState: CharacterAnimState = 'idle';
  const actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>> = {};
  let glbModel: THREE.Object3D | null = null;
  let autoRig: AutoRiggedHumanoid | null = null;
  let mocapRetargeter: MixamoRetargeter | null = null;
  let swordPivot: THREE.Group | null = null;
  let weaponSet: WeaponSetHandle | null = null;
  let autoRigChoreoTargets: HumanoidChoreographyTargets | null = null;
  let glbChoreoTargets: HumanoidChoreographyTargets | null = null;
  const mountedWeaponPivots: THREE.Object3D[] = [];
  const glbPivot = new THREE.Group();
  const choreoPivot = new THREE.Group();
  choreoPivot.name = 'GlbChoreoPivot';
  glbPivot.add(choreoPivot);

  if (idleFbx) {
    glbModel = SkeletonUtils.clone(idleFbx);
    applyAnimeCelShading(glbModel, undefined, albedoTex);
    normalizeModelToGround(glbModel, 1.75);
    glbChoreoTargets = cacheGlbHumanoidTargets(glbModel);
    choreoPivot.add(glbModel);
    rigRoot.add(glbPivot);
    fallbackBodyGroup.visible = false;

    const clips = idleFbx.animations ?? [];
    if (clips.length > 0 || runFbx?.animations?.length || attackFbx?.animations?.length) {
      mixer = new THREE.AnimationMixer(glbModel);
      const idleClip = clips[0];
      const runClip = runFbx?.animations?.[0] ?? null;
      const attackClip = attackFbx?.animations?.[0] ?? null;

      if (idleClip) {
        actions.idle = mixer.clipAction(idleClip);
        actions.idle.play();
      }
      if (runClip) {
        actions.run = mixer.clipAction(runClip);
      }
      if (attackClip) {
        actions.attack = mixer.clipAction(attackClip);
        actions.attack.setLoop(THREE.LoopOnce, 1);
        actions.attack.clampWhenFinished = true;
      }
    }
  } else if (charGltf) {
    const hasEmbeddedAnims = Boolean(charGltf.animations && charGltf.animations.length > 0);
    if (hasEmbeddedAnims) {
      glbModel = cloneGlbScene(charGltf, true);
      applyAnimeCelShading(glbModel);
      normalizeModelToGround(glbModel, 1.75);
      glbChoreoTargets = cacheGlbHumanoidTargets(glbModel);
      choreoPivot.add(glbModel);
      rigRoot.add(glbPivot);
      fallbackBodyGroup.visible = false;

      mixer = new THREE.AnimationMixer(glbModel);
      const idleClip = findClip(charGltf.animations, ['idle', 'stand', 'breath']) ?? charGltf.animations[0];
      const runClip = findClip(charGltf.animations, ['run', 'walk', 'sprint', 'move']);
      const attackClip = findClip(charGltf.animations, ['attack', 'slash', 'swing', 'strike']);

      if (idleClip) {
        actions.idle = mixer.clipAction(idleClip);
        actions.idle.play();
      }
      if (runClip) {
        actions.run = mixer.clipAction(runClip);
      }
      if (attackClip) {
        actions.attack = mixer.clipAction(attackClip);
        actions.attack.setLoop(THREE.LoopOnce, 1);
        actions.attack.clampWhenFinished = true;
      }
    } else {
      const rawClone = cloneGlbScene(charGltf, false);
      applyAnimeCelShading(rawClone);
      autoRig = createAutoRiggedHumanoid(rawClone, 1.75);
      autoRigChoreoTargets = {
        hips: autoRig.bones.hips,
        spine: autoRig.bones.spine,
        chest: autoRig.bones.chest,
        head: autoRig.bones.head,
        rightUpperArm: autoRig.bones.rightUpperArm,
        rightLowerArm: autoRig.bones.rightForearm,
        rightHand: autoRig.bones.rightHand,
        leftUpperArm: autoRig.bones.leftUpperArm,
        leftLowerArm: autoRig.bones.leftForearm,
        leftHand: autoRig.bones.leftHand,
      };
      if (mocapIdleFbx) {
        mocapRetargeter = createMixamoRetargeter(autoRig, mocapIdleFbx, {
          standIdle: mocapStandIdleFbx,
          run: mocapRunFbx,
          attack: mocapAttackFbx,
          dash: mocapDashFbx,
          skill: mocapSkillFbx,
          jump: mocapJumpFbx,
        });
      }
      choreoPivot.add(autoRig.root);
      rigRoot.add(glbPivot);
      fallbackBodyGroup.visible = false;
    }
  }

  if (autoRig || glbModel) {
    weaponSet = buildClassWeaponSet(classId, swordGltf, opts?.appearance?.auraColor);
    if (weaponSet.usesCachedSwordGlb) {
      applySwordGlowTint(weaponSet.rightWeapon);
    }

    if (autoRig) {
      const rightPivot = new THREE.Group();
      applyClassGripOffset(weaponSet.rightWeapon, classId, false, true);
      rightPivot.add(weaponSet.rightWeapon);
      rightPivot.position.set(0.01, -0.015, 0.015);
      rightPivot.rotation.set(Math.PI * 0.48, 0.05, -0.14);
      autoRig.bones.rightHand.add(rightPivot);
      mountedWeaponPivots.push(rightPivot);

      if (weaponSet.leftWeapon) {
        const leftPivot = new THREE.Group();
        applyClassGripOffset(weaponSet.leftWeapon, classId, true, true);
        leftPivot.add(weaponSet.leftWeapon);
        leftPivot.position.set(-0.01, -0.015, 0.015);
        leftPivot.rotation.set(-Math.PI * 0.48, -0.05, 0.14);
        autoRig.bones.leftHand.add(leftPivot);
        mountedWeaponPivots.push(leftPivot);
      }
    } else if (glbModel) {
      const rightHandBone = findHandBone(glbModel, 'right');
      const inv = glbModel.scale.y > 0.001 ? 1 / glbModel.scale.y : 1;
      if (rightHandBone) {
        const rightPivot = new THREE.Group();
        applyClassGripOffset(weaponSet.rightWeapon, classId, false, false);
        rightPivot.add(weaponSet.rightWeapon);
        rightPivot.scale.multiplyScalar(inv);
        rightPivot.position.set(0, 0.05 * inv, 0.04 * inv);
        rightPivot.rotation.set(Math.PI * 0.45, 0, 0);
        rightHandBone.add(rightPivot);
        mountedWeaponPivots.push(rightPivot);
      } else {
        swordPivot = new THREE.Group();
        swordPivot.position.set(0.42, 0.92, 0.14);
        swordPivot.add(weaponSet.rightWeapon);
        choreoPivot.add(swordPivot);
        mountedWeaponPivots.push(swordPivot);
      }

      if (weaponSet.leftWeapon) {
        const leftHandBone = findHandBone(glbModel, 'left');
        if (leftHandBone) {
          const leftPivot = new THREE.Group();
          applyClassGripOffset(weaponSet.leftWeapon, classId, true, false);
          leftPivot.add(weaponSet.leftWeapon);
          leftPivot.scale.multiplyScalar(inv);
          leftPivot.position.set(0, 0.05 * inv, 0.04 * inv);
          leftPivot.rotation.set(-Math.PI * 0.45, 0, 0);
          leftHandBone.add(leftPivot);
          mountedWeaponPivots.push(leftPivot);
        }
      }
    }
  } else if (!autoRig && !glbModel && swordGltf && classId === 'bladeweaver') {
    weaponSet = buildClassWeaponSet(classId, swordGltf, opts?.appearance?.auraColor);
    applySwordGlowTint(weaponSet.rightWeapon);
    fallbackWeaponPivot.clear();
    fallbackWeaponPivot.add(weaponSet.rightWeapon);
    mountedWeaponPivots.push(weaponSet.rightWeapon);
  }

  if (reportActive) {
    if (idleFbx) {
      setActivePlayerRigDiagnostic({
        kind: 'fbx',
        url: '/models/character_idle.fbx',
        source: getAssetLoaderMode() === 'cdn' ? 'github_cdn' : 'local',
        note: wantVrm
          ? 'VRM gagal dimuat -> fallback otomatis ke FBX Mixamo.'
          : 'Model FBX Mixamo aktif.',
      });
    } else if (autoRig || glbModel) {
      setActivePlayerRigDiagnostic({
        kind: 'glb',
        url: charGlbUrl,
        source: getAssetLoaderMode() === 'cdn' ? 'github_cdn' : 'local',
        note: wantVrm
          ? 'VRM gagal dimuat -> fallback otomatis ke karakter GLB.'
          : 'Model GLB Hunyuan3D aktif dengan auto-rig 16 tulang.',
      });
    } else {
      setActivePlayerRigDiagnostic({
        kind: 'procedural',
        url: 'procedural://anime-character-mesh',
        source: 'procedural',
        sizeBytes: 0,
        loadMs: 0,
        note: 'VRM & GLB gagal dimuat -> fallback ke model anime procedural 3D.',
      });
    }
  }

  let buildScaleFactor = THREE.MathUtils.clamp(opts?.appearance?.buildScale || 1, 0.72, 1.38);
  let heightScaleFactor = THREE.MathUtils.clamp(opts?.appearance?.heightScale || 1, 0.72, 1.38);
  let internalElapsed = 0;

  const applyAppearance = (appearance: CharacterAppearance) => {
    buildScaleFactor = THREE.MathUtils.clamp(appearance.buildScale || 1, 0.72, 1.38);
    heightScaleFactor = THREE.MathUtils.clamp(appearance.heightScale || 1, 0.72, 1.38);
    if (autoRig || glbModel) {
      glbPivot.scale.set(buildScaleFactor, heightScaleFactor, buildScaleFactor);
    } else {
      fallbackBodyGroup.scale.set(buildScaleFactor, heightScaleFactor, buildScaleFactor);
    }
  };
  if (opts?.appearance) {
    applyAppearance(opts.appearance);
  }

  const setState = (nextState: CharacterAnimState, forceRestart = false) => {
    if (mocapRetargeter) {
      mocapRetargeter.setState(nextState, forceRestart);
      return;
    }
    if (!mixer || (!forceRestart && nextState === currentState)) return;
    const prevAction = actions[currentState];
    const nextAction = actions[nextState] ?? actions.idle;
    if (!nextAction) return;

    nextAction.reset();
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, 0.16, true);
    }
    currentState = nextState;
  };

  const update = (dt: number, motion?: ExtendedCharacterMotion) => {
    internalElapsed += dt;
    const elapsed = motion?.elapsed ?? internalElapsed;
    weaponSet?.update?.(elapsed);

    if (mixer) {
      mixer.update(dt);
      if (motion) {
        if (glbChoreoTargets) {
          applyJobCombatChoreography(classId, glbChoreoTargets, choreoPivot, motion, dt);
        }
        glbPivot.scale.set(
          motion.squashX * buildScaleFactor,
          motion.squashY * heightScaleFactor,
          motion.squashX * buildScaleFactor,
        );
      }
      return;
    }

    if (mocapRetargeter) {
      mocapRetargeter.update(dt, motion);
      if (motion) {
        if (autoRigChoreoTargets) {
          applyJobCombatChoreography(classId, autoRigChoreoTargets, choreoPivot, motion, dt);
        }
        glbPivot.scale.set(
          motion.squashX * buildScaleFactor,
          motion.squashY * heightScaleFactor,
          motion.squashX * buildScaleFactor,
        );
      }
      return;
    }

    if (autoRig && motion) {
      autoRig.updatePose(dt, motion);
      if (autoRigChoreoTargets) {
        applyJobCombatChoreography(classId, autoRigChoreoTargets, choreoPivot, motion, dt);
      }
      glbPivot.scale.set(
        motion.squashX * buildScaleFactor,
        motion.squashY * heightScaleFactor,
        motion.squashX * buildScaleFactor,
      );
      return;
    }

    if (!glbModel || !motion) return;

    const damp = 1 - Math.exp(-16 * Math.max(dt, 0.001));
    let targetY = 0;
    let targetZ = 0;
    let targetRotX = 0;
    let targetRotY = 0;
    let targetRotZ = 0;
    let targetScaleY = motion.squashY * heightScaleFactor;
    let targetScaleXZ = motion.squashX * buildScaleFactor;

    if (!motion.grounded) {
      targetRotX = Math.max(-0.22, Math.min(0.28, -motion.verticalVel * 0.025));
    } else if (motion.speed > 0.4) {
      targetY = Math.abs(Math.sin(motion.gaitPhase)) * 0.12;
      targetRotX = Math.min(0.24, motion.speed * 0.028);
      targetRotZ = Math.sin(motion.gaitPhase) * 0.085;
      targetRotY = Math.sin(motion.gaitPhase) * 0.12;
    } else {
      targetY = Math.sin(motion.elapsed * 2.6) * 0.018;
      targetScaleY = (1 + Math.sin(motion.elapsed * 2.6) * 0.014) * motion.squashY * heightScaleFactor;
      targetScaleXZ = (1 - Math.sin(motion.elapsed * 2.6) * 0.007) * motion.squashX * buildScaleFactor;
      targetRotZ = Math.sin(motion.elapsed * 1.4) * 0.02;
    }

    if (motion.attackTimer > 0) {
      const swingT = 1 - Math.min(1, motion.attackTimer / 0.28);
      const dir = motion.comboStep % 2 === 0 ? 1 : -1;
      targetRotY = dir * (-0.55 + swingT * 1.15);
      targetRotX = 0.16;
      targetZ = Math.sin(swingT * Math.PI) * 0.22;
    }

    glbPivot.position.y += (targetY - glbPivot.position.y) * damp;
    glbPivot.position.z += (targetZ - glbPivot.position.z) * damp;
    glbPivot.rotation.x += (targetRotX - glbPivot.rotation.x) * damp;
    glbPivot.rotation.y += (targetRotY - glbPivot.rotation.y) * damp;
    glbPivot.rotation.z += (targetRotZ - glbPivot.rotation.z) * damp;
    glbPivot.scale.x += (targetScaleXZ - glbPivot.scale.x) * damp;
    glbPivot.scale.y += (targetScaleY - glbPivot.scale.y) * damp;
    glbPivot.scale.z += (targetScaleXZ - glbPivot.scale.z) * damp;

    if (swordPivot) {
      if (motion.attackTimer > 0) {
        const swingT = 1 - Math.min(1, motion.attackTimer / 0.28);
        const dir = motion.comboStep % 2 === 0 ? 1 : -1;
        swordPivot.position.set(0.32 * dir, 0.98, 0.34);
        swordPivot.rotation.set(
          -0.9 + swingT * 1.65,
          dir * (1.25 - swingT * 2.5),
          dir * (-0.65 + swingT * 1.1),
        );
      } else if (motion.speed > 0.4 && motion.grounded) {
        swordPivot.position.set(0.44, 0.9 + Math.sin(motion.gaitPhase * 2) * 0.04, 0.06);
        swordPivot.rotation.set(-0.45 + Math.sin(motion.gaitPhase) * 0.18, 0.2, -0.45);
      } else {
        swordPivot.position.set(0.42, 0.92 + Math.sin(motion.elapsed * 2.6) * 0.025, 0.14);
        swordPivot.rotation.set(0.32 + Math.sin(motion.elapsed * 2.0) * 0.05, 0.15, -0.32);
      }
    }
  };

  return {
    hasGlbCharacter: Boolean(autoRig || glbModel),
    hasSkeletalAnimation: Boolean(mixer || autoRig),
    setState,
    update,
    applyAppearance,
    getWeaponTrailSegment: (outBase, outTip, hand = 'right') =>
      weaponSet ? weaponSet.sampleTrailSegment(outBase, outTip, hand) : false,
    dispose: () => {
      mixer?.stopAllAction();
      mountedWeaponPivots.forEach((p) => p.removeFromParent());
      weaponSet?.dispose();
      mocapRetargeter?.dispose();
      autoRig?.dispose();
      rigRoot.remove(glbPivot);
    },
  };
}
