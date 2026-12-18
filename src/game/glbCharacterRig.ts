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

export type { GlbCharacterMotion };
export type CharacterAnimState = 'idle' | 'run' | 'attack';

export interface GlbCharacterController {
  hasGlbCharacter: boolean;
  hasSkeletalAnimation: boolean;
  setState: (state: CharacterAnimState) => void;
  update: (dt: number, motion?: GlbCharacterMotion) => void;
  dispose: () => void;
}

function findRightHandBone(root: THREE.Object3D): THREE.Object3D | null {
  const preferredNames = [
    'RightHand',
    'mixamorigRightHand',
    'hand_r',
    'Hand_R',
    'Bip01_R_Hand',
    'R_Hand',
  ];
  for (const name of preferredNames) {
    const found = root.getObjectByName(name);
    if (found) return found;
  }

  let fallback: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (fallback) return;
    const lower = obj.name.toLowerCase();
    if (lower.includes('hand') && (lower.includes('right') || lower.endsWith('_r') || lower.includes('.r'))) {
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

/**
 * Loads Mixamo rigged FBX (`character_idle.fbx`, `character_run.fbx`, `character_attack.fbx`)
 * or `character.glb`, plus `sword.glb`.
 * Static `character.glb` meshes without embedded skeletal clips are automatically rigged
 * into an articulated 16-bone SkinnedMesh at runtime via `createAutoRiggedHumanoid`.
 */
export async function attachGlbCharacterAndWeapon(
  rigRoot: THREE.Group,
  fallbackBodyGroup: THREE.Group,
  fallbackWeaponPivot: THREE.Group,
): Promise<GlbCharacterController> {
  const [idleFbx, runFbx, attackFbx, charGltf, swordGltf, albedoTex] = await Promise.all([
    loadFbxSafe('/models/character_idle.fbx'),
    loadFbxSafe('/models/character_run.fbx'),
    loadFbxSafe('/models/character_attack.fbx'),
    loadGlbSafe('/models/character.glb'),
    loadGlbSafe('/models/sword.glb'),
    loadColorTextureSafe('/models/character_albedo.png', true),
  ]);

  let mixer: THREE.AnimationMixer | null = null;
  let currentState: CharacterAnimState = 'idle';
  const actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>> = {};
  let glbModel: THREE.Object3D | null = null;
  let autoRig: AutoRiggedHumanoid | null = null;
  let swordPivot: THREE.Group | null = null;
  const glbPivot = new THREE.Group();

  if (idleFbx) {
    glbModel = SkeletonUtils.clone(idleFbx);
    applyAnimeCelShading(glbModel, undefined, albedoTex);
    normalizeModelToGround(glbModel, 1.75);
    glbPivot.add(glbModel);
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
      glbPivot.add(glbModel);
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
      glbPivot.add(autoRig.root);
      rigRoot.add(glbPivot);
      fallbackBodyGroup.visible = false;
    }
  }

  if ((autoRig || glbModel) && swordGltf) {
    const sword = cloneGlbScene(swordGltf, false);
    applyAnimeCelShading(sword);
    applySwordGlowTint(sword);
    normalizeModelToGround(sword, 1.10);

    if (autoRig) {
      sword.position.set(0, -0.06, 0.02);
      sword.rotation.set(Math.PI * 0.46, 0, -0.15);
      autoRig.bones.rightHand.add(sword);
    } else if (glbModel) {
      const handBone = findRightHandBone(glbModel);
      if (handBone) {
        const inv = glbModel.scale.y > 0.001 ? 1 / glbModel.scale.y : 1;
        sword.scale.multiplyScalar(inv);
        sword.position.set(0, 0.05 * inv, 0.04 * inv);
        sword.rotation.set(Math.PI * 0.45, 0, 0);
        handBone.add(sword);
      } else {
        swordPivot = new THREE.Group();
        swordPivot.position.set(0.42, 0.92, 0.14);
        swordPivot.add(sword);
        glbPivot.add(swordPivot);
      }
    }
  } else if (!autoRig && !glbModel && swordGltf) {
    const sword = cloneGlbScene(swordGltf, false);
    applyAnimeCelShading(sword);
    applySwordGlowTint(sword);
    normalizeModelToGround(sword, 1.10);
    fallbackWeaponPivot.clear();
    fallbackWeaponPivot.add(sword);
  }

  const setState = (nextState: CharacterAnimState) => {
    if (!mixer || nextState === currentState) return;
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

  const update = (dt: number, motion?: GlbCharacterMotion) => {
    if (mixer) {
      mixer.update(dt);
      if (motion) {
        glbPivot.scale.set(motion.squashX, motion.squashY, motion.squashX);
      }
      return;
    }

    if (autoRig && motion) {
      autoRig.updatePose(dt, motion);
      return;
    }

    if (!glbModel || !motion) return;

    const damp = 1 - Math.exp(-16 * Math.max(dt, 0.001));
    let targetY = 0;
    let targetZ = 0;
    let targetRotX = 0;
    let targetRotY = 0;
    let targetRotZ = 0;
    let targetScaleY = motion.squashY;
    let targetScaleXZ = motion.squashX;

    if (!motion.grounded) {
      targetRotX = Math.max(-0.22, Math.min(0.28, -motion.verticalVel * 0.025));
    } else if (motion.speed > 0.4) {
      targetY = Math.abs(Math.sin(motion.gaitPhase)) * 0.12;
      targetRotX = Math.min(0.24, motion.speed * 0.028);
      targetRotZ = Math.sin(motion.gaitPhase) * 0.085;
      targetRotY = Math.sin(motion.gaitPhase) * 0.12;
    } else {
      targetY = Math.sin(motion.elapsed * 2.6) * 0.018;
      targetScaleY = (1 + Math.sin(motion.elapsed * 2.6) * 0.014) * motion.squashY;
      targetScaleXZ = (1 - Math.sin(motion.elapsed * 2.6) * 0.007) * motion.squashX;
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
        swordPivot.position.set(0.44, 0.90 + Math.sin(motion.gaitPhase * 2) * 0.04, 0.06);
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
    dispose: () => {
      mixer?.stopAllAction();
      autoRig?.dispose();
      rigRoot.remove(glbPivot);
    },
  };
}
