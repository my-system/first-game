import * as THREE from 'three';

export interface GlbCharacterMotion {
  speed: number;
  grounded: boolean;
  verticalVel: number;
  gaitPhase: number;
  attackTimer: number;
  comboStep: number;
  elapsed: number;
  squashX: number;
  squashY: number;
}

export interface HumanoidBones {
  hips: THREE.Bone;
  spine: THREE.Bone;
  chest: THREE.Bone;
  head: THREE.Bone;
  rightUpperArm: THREE.Bone;
  rightForearm: THREE.Bone;
  rightHand: THREE.Bone;
  leftUpperArm: THREE.Bone;
  leftForearm: THREE.Bone;
  leftHand: THREE.Bone;
  rightThigh: THREE.Bone;
  rightShin: THREE.Bone;
  leftThigh: THREE.Bone;
  leftShin: THREE.Bone;
  capeUpper: THREE.Bone;
  capeLower: THREE.Bone;
}

export interface AutoRiggedHumanoid {
  root: THREE.Group;
  bones: HumanoidBones;
  skeleton: THREE.Skeleton;
  hipsRestY: number;
  updatePose: (dt: number, motion: GlbCharacterMotion) => void;
  dispose: () => void;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-8) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / denom));
  return t * t * (3 - 2 * t);
}

function dampBone(bone: THREE.Bone, tx: number, ty: number, tz: number, damp: number): void {
  bone.rotation.x += (tx - bone.rotation.x) * damp;
  bone.rotation.y += (ty - bone.rotation.y) * damp;
  bone.rotation.z += (tz - bone.rotation.z) * damp;
}

function makeBone(name: string, x: number, y: number, z: number, parent?: THREE.Object3D): THREE.Bone {
  const bone = new THREE.Bone();
  bone.name = name;
  bone.position.set(x, y, z);
  parent?.add(bone);
  return bone;
}

/**
 * Converts a static humanoid mesh (such as Hunyuan3D-2 character.glb) into an
 * articulated 16-bone SkinnedMesh at runtime with smooth anatomical bone weights
 * for legs, knees, spine, head, arms, sword hand, and billowing coat-tails.
 */
export function createAutoRiggedHumanoid(
  sourceRoot: THREE.Object3D,
  targetHeight = 1.75,
): AutoRiggedHumanoid {
  sourceRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(sourceRoot);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = size.y > 0.0001 ? targetHeight / size.y : 1;
  const H = size.y > 0.0001 ? targetHeight : 1.75;

  const normMatrix = new THREE.Matrix4()
    .makeTranslation(-center.x * scale, -box.min.y * scale, -center.z * scale)
    .multiply(new THREE.Matrix4().makeScale(scale, scale, scale));

  const bakedParts: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  let headZSum = 0;
  let headCount = 0;

  sourceRoot.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !child.geometry) return;
    const geom = child.geometry.clone();
    const bakedMatrix = new THREE.Matrix4().multiplyMatrices(normMatrix, child.matrixWorld);
    geom.applyMatrix4(bakedMatrix);
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }

    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getY(i) / H;
      if (u > 0.83) {
        headZSum += pos.getZ(i);
        headCount++;
      }
    }

    const cloneMat = (m: THREE.Material): THREE.Material => {
      const cloned = m.clone();
      disposableMats.push(cloned);
      return cloned;
    };
    const mat = Array.isArray(child.material)
      ? child.material.map(cloneMat)
      : cloneMat(child.material);

    disposableGeos.push(geom);
    bakedParts.push({ geometry: geom, material: mat });
  });

  const bodyZ = (headCount > 0 ? headZSum / headCount : 0) + 0.02 * H;
  const hipsRestY = 0.47 * H;

  const root = new THREE.Group();
  root.name = 'AutoRiggedHumanoidRoot';

  const hips = makeBone('Hips', 0, hipsRestY, bodyZ, root);
  const spine = makeBone('Spine', 0, 0.12 * H, 0, hips);
  const chest = makeBone('Chest', 0, 0.13 * H, 0, spine);
  const head = makeBone('Head', 0, 0.10 * H, -0.015 * H, chest);

  const rightUpperArm = makeBone('RightUpperArm', -0.094 * H, -0.009 * H, -0.016 * H, chest);
  const rightForearm = makeBone('RightForearm', -0.069 * H, -0.100 * H, -0.016 * H, rightUpperArm);
  const rightHand = makeBone('RightHand', -0.060 * H, -0.111 * H, 0.007 * H, rightForearm);

  const leftUpperArm = makeBone('LeftUpperArm', 0.094 * H, -0.009 * H, -0.016 * H, chest);
  const leftForearm = makeBone('LeftForearm', 0.069 * H, -0.100 * H, -0.016 * H, leftUpperArm);
  const leftHand = makeBone('LeftHand', 0.060 * H, -0.111 * H, 0.007 * H, leftForearm);

  const rightThigh = makeBone('RightThigh', -0.058 * H, -0.03 * H, 0, hips);
  const rightShin = makeBone('RightShin', 0, -0.20 * H, 0, rightThigh);

  const leftThigh = makeBone('LeftThigh', 0.058 * H, -0.03 * H, 0, hips);
  const leftShin = makeBone('LeftShin', 0, -0.20 * H, 0, leftThigh);

  const capeUpper = makeBone('CapeUpper', 0, -0.14 * H, -0.10 * H, chest);
  const capeLower = makeBone('CapeLower', 0, -0.26 * H, -0.05 * H, capeUpper);

  const boneList: THREE.Bone[] = [
    hips,           // 0
    spine,          // 1
    chest,          // 2
    head,           // 3
    rightUpperArm,  // 4
    rightForearm,   // 5
    rightHand,      // 6
    leftUpperArm,   // 7
    leftForearm,    // 8
    leftHand,       // 9
    rightThigh,     // 10
    rightShin,      // 11
    leftThigh,      // 12
    leftShin,       // 13
    capeUpper,      // 14
    capeLower,      // 15
  ];

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(boneList);

  const wBuf = new Float32Array(16);

  for (const part of bakedParts) {
    const geom = part.geometry;
    const pos = geom.attributes.position;
    const vCount = pos.count;
    const skinIndices = new Uint16Array(vCount * 4);
    const skinWeights = new Float32Array(vCount * 4);

    for (let i = 0; i < vCount; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);

      const u = vy / H;
      const dx = vx;
      const adx = Math.abs(vx);
      const dz = vz - bodyZ;

      wBuf.fill(0);

      // 1. Cape / flowing hair / coat-tails mask
      const backCape = smoothstep(-0.055 * H, -0.105 * H, dz) * smoothstep(0.76, 0.56, u);
      const sideTails = smoothstep(0.105 * H, 0.155 * H, adx) * smoothstep(0.43, 0.36, u);
      const capeMask = Math.min(1, Math.max(backCape, sideTails));
      const lowT = smoothstep(0.46, 0.24, u);
      wBuf[14] = capeMask * (1 - lowT);
      wBuf[15] = capeMask * lowT;

      // 2. Body core mask
      const bodyMask = 1 - capeMask;

      // Head (3)
      const headW = bodyMask * smoothstep(0.76, 0.83, u);
      wBuf[3] = headW;

      // Arms (4..9)
      const armMask =
        bodyMask *
        (1 - smoothstep(0.76, 0.83, u)) *
        smoothstep(0.080 * H, 0.125 * H, adx) *
        smoothstep(0.41, 0.47, u) *
        smoothstep(0.81, 0.74, u);
      const armDist = Math.hypot(Math.max(0, adx - 0.094 * H), Math.max(0, 0.71 * H - vy));
      const foreT = smoothstep(0.095 * H, 0.145 * H, armDist);
      const handT = smoothstep(0.175 * H, 0.225 * H, armDist);
      if (dx < 0) {
        wBuf[4] = armMask * (1 - foreT);
        wBuf[5] = armMask * foreT * (1 - handT);
        wBuf[6] = armMask * foreT * handT;
      } else {
        wBuf[7] = armMask * (1 - foreT);
        wBuf[8] = armMask * foreT * (1 - handT);
        wBuf[9] = armMask * foreT * handT;
      }

      // Legs (10..13)
      const legMask = bodyMask * smoothstep(0.50, 0.43, u);
      const rightSide = smoothstep(0.015 * H, -0.015 * H, dx);
      const leftSide = 1 - rightSide;
      const shinT = smoothstep(0.28, 0.20, u);
      wBuf[10] = legMask * rightSide * (1 - shinT);
      wBuf[11] = legMask * rightSide * shinT;
      wBuf[12] = legMask * leftSide * (1 - shinT);
      wBuf[13] = legMask * leftSide * shinT;

      // Torso (0, 1, 2)
      const torsoW = Math.max(0, bodyMask - headW - armMask - legMask);
      const chestT = smoothstep(0.60, 0.72, u);
      const spineT = smoothstep(0.47, 0.58, u);
      wBuf[2] = torsoW * chestT;
      wBuf[1] = torsoW * spineT * (1 - chestT);
      wBuf[0] = torsoW * (1 - spineT);

      // Select top 4 non-zero weights and normalize
      let i0 = 0, i1 = 0, i2 = 0, i3 = 0;
      let v0 = -1, v1 = -1, v2 = -1, v3 = -1;
      for (let b = 0; b < 16; b++) {
        const w = wBuf[b];
        if (w <= 0) continue;
        if (w > v0) {
          v3 = v2; i3 = i2;
          v2 = v1; i2 = i1;
          v1 = v0; i1 = i0;
          v0 = w; i0 = b;
        } else if (w > v1) {
          v3 = v2; i3 = i2;
          v2 = v1; i2 = i1;
          v1 = w; i1 = b;
        } else if (w > v2) {
          v3 = v2; i3 = i2;
          v2 = w; i2 = b;
        } else if (w > v3) {
          v3 = w; i3 = b;
        }
      }

      const w0 = v0 > 0 ? v0 : 0;
      const w1 = v1 > 0 ? v1 : 0;
      const w2 = v2 > 0 ? v2 : 0;
      const w3 = v3 > 0 ? v3 : 0;
      const sum = w0 + w1 + w2 + w3;

      const base = i * 4;
      if (sum > 1e-6) {
        const inv = 1 / sum;
        skinIndices[base] = i0;
        skinIndices[base + 1] = i1;
        skinIndices[base + 2] = i2;
        skinIndices[base + 3] = i3;
        skinWeights[base] = w0 * inv;
        skinWeights[base + 1] = w1 * inv;
        skinWeights[base + 2] = w2 * inv;
        skinWeights[base + 3] = w3 * inv;
      } else {
        skinIndices[base] = 1;
        skinWeights[base] = 1;
      }
    }

    geom.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geom.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const skinned = new THREE.SkinnedMesh(geom, part.material);
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    root.add(skinned);
    root.updateMatrixWorld(true);
    skinned.bind(skeleton);
  }

  const bones: HumanoidBones = {
    hips,
    spine,
    chest,
    head,
    rightUpperArm,
    rightForearm,
    rightHand,
    leftUpperArm,
    leftForearm,
    leftHand,
    rightThigh,
    rightShin,
    leftThigh,
    leftShin,
    capeUpper,
    capeLower,
  };

  const updatePose = (dt: number, motion: GlbCharacterMotion) => {
    const damp = 1 - Math.exp(-(motion.attackTimer > 0 ? 26 : 15) * Math.max(dt, 0.001));

    let hipsX = 0;
    let hipsY = hipsRestY;
    let hipsZ = bodyZ;
    let hipsRx = 0, hipsRy = 0, hipsRz = 0;
    let spineRx = 0, spineRy = 0, spineRz = 0;
    let chestRx = 0, chestRy = 0, chestRz = 0;
    let headRx = 0, headRy = 0, headRz = 0;

    let rArmRx = -0.22, rArmRy = -0.08, rArmRz = -0.12;
    let rForeRx = -0.48, rForeRy = 0, rForeRz = 0.14;
    let rHandRx = 0.22, rHandRy = 0, rHandRz = -0.10;

    let lArmRx = -0.12, lArmRy = 0, lArmRz = 0.14;
    let lForeRx = -0.35, lForeRy = 0, lForeRz = 0;
    let lHandRx = 0, lHandRy = 0, lHandRz = 0;

    let rThighRx = -0.06, rThighRy = 0, rThighRz = -0.02;
    let rShinRx = 0.10;
    let lThighRx = 0.04, lThighRy = 0, lThighRz = 0.02;
    let lShinRx = 0.08;

    let capeUpRx = 0.08, capeUpRz = 0;
    let capeLowRx = 0.07, capeLowRz = 0;

    if (!motion.grounded) {
      // Airborne / jumping / gliding pose
      const vyNorm = Math.max(-1, Math.min(1, motion.verticalVel / 10));
      hipsY = hipsRestY;
      spineRx = 0.1 - vyNorm * 0.08;
      headRx = -0.1;

      rThighRx = -0.42;
      rShinRx = 0.68;
      lThighRx = -0.18;
      lShinRx = 0.35;

      rArmRx = -0.55;
      rArmRz = -0.55;
      rForeRx = -0.35;
      lArmRx = -0.45;
      lArmRz = 0.55;
      lForeRx = -0.35;

      capeUpRx = Math.max(0.15, 0.35 - motion.verticalVel * 0.03);
      capeLowRx = Math.max(0.1, 0.25 - motion.verticalVel * 0.025);
    } else if (motion.speed > 0.4) {
      // Fluid Action-RPG sprint with alternating knee kick-up & swept-back sword carry
      const swing = Math.sin(motion.gaitPhase);
      const cosSwing = Math.cos(motion.gaitPhase);
      lThighRx = -swing * 0.72 - 0.08;
      rThighRx = swing * 0.72 - 0.08;
      lShinRx = Math.max(0, -cosSwing) * 0.65 + Math.max(0, -swing) * 0.65 + 0.16;
      rShinRx = Math.max(0, cosSwing) * 0.65 + Math.max(0, swing) * 0.65 + 0.16;

      hipsY = hipsRestY + Math.abs(swing) * 0.085 - 0.04;
      hipsRy = swing * 0.18;
      hipsRz = -swing * 0.065;
      spineRx = Math.min(0.24, 0.14 + motion.speed * 0.015);
      chestRy = -swing * 0.26;
      headRx = -0.18;
      headRy = swing * 0.06;

      lArmRx = swing * 0.78;
      lArmRz = 0.14;
      lForeRx = -0.65 - Math.max(0, -swing) * 0.45;

      rArmRx = 0.48 - swing * 0.22;
      rArmRy = -0.24;
      rArmRz = -0.26;
      rForeRx = -0.45;
      rForeRz = 0;
      rHandRx = 0.35;
      rHandRz = 0;

      capeUpRx = 0.42 + Math.min(0.24, motion.speed * 0.022) + Math.sin(motion.gaitPhase * 2) * 0.09;
      capeLowRx = 0.34 + Math.sin(motion.gaitPhase * 2 - 0.75) * 0.14;
    } else {
      // Heroic 3/4 combat-ready idle with subtle weight shift & delayed cape wave
      const breath = Math.sin(motion.elapsed * 2.4);
      const sway = Math.sin(motion.elapsed * 1.15);
      hipsX = sway * 0.015;
      hipsY = hipsRestY + breath * 0.015;
      hipsRy = -0.14;
      spineRx = 0.03 + breath * 0.015;
      chestRx = breath * 0.02;
      chestRy = 0.12;
      headRx = -0.02 - breath * 0.015;
      headRy = 0.04 + sway * 0.08;

      rArmRx = -0.22 + breath * 0.025;
      rArmRy = -0.08;
      rArmRz = -0.12;
      rForeRx = -0.48;
      rForeRz = 0.14;
      rHandRx = 0.22;
      rHandRz = -0.10;

      lArmRx = -0.12 - breath * 0.02;
      lArmRz = 0.14;
      lForeRx = -0.35;

      capeUpRx = 0.08 + Math.sin(motion.elapsed * 1.9) * 0.045;
      capeLowRx = 0.07 + Math.sin(motion.elapsed * 1.9 - 0.8) * 0.065;
      capeUpRz = sway * 0.02;
    }

    if (motion.attackTimer > 0) {
      const t = 1 - Math.min(1, motion.attackTimer / 0.28);
      const wind = smoothstep(0, 0.18, t);
      const slash = smoothstep(0.18, 0.68, t);
      const hitIdx = ((motion.comboStep % 3) + 3) % 3;

      hipsY = hipsRestY - 0.06;
      hipsZ = bodyZ + Math.sin(slash * Math.PI) * 0.10;
      lThighRx = -0.35;
      lShinRx = 0.42;
      rThighRx = 0.25;
      rShinRx = 0.35;

      if (hitIdx === 0) {
        // Hit 1: Forehand Right-to-Left slash (wind-up -> snap -> follow-through)
        spineRy = -0.32 * wind + slash * 0.78;
        spineRx = 0.16;
        chestRy = -0.42 * wind + slash * 1.02;
        chestRx = 0.14;
        rArmRx = -0.55 * wind - 0.20 * slash;
        rArmRy = -0.85 * wind + slash * 1.65;
        rArmRz = -0.85 * wind + slash * 1.30;
        rForeRx = -0.55 + Math.sin(slash * Math.PI) * 0.20;
        rForeRz = 0.22;
        rHandRx = 0.15;
        rHandRy = slash * 0.45;
        rHandRz = -0.30 * wind + slash * 0.68;
        lArmRx = 0.35;
        lArmRz = 0.38;
        lForeRx = -0.48;
        capeUpRx = 0.52;
        capeLowRx = 0.38;
      } else if (hitIdx === 1) {
        // Hit 2: Backhand Left-to-Right slash
        spineRy = 0.38 * wind - slash * 0.78;
        spineRx = 0.14;
        chestRy = 0.48 * wind - slash * 1.02;
        chestRx = 0.12;
        rArmRx = -0.85 * wind + slash * 0.25;
        rArmRy = 0.90 * wind - slash * 1.78;
        rArmRz = 0.45 * wind - slash * 1.40;
        rForeRx = -0.38;
        rForeRz = -0.22;
        rHandRx = 0.12;
        rHandRz = 0.32 * wind - slash * 0.65;
        lArmRx = -0.28;
        lArmRz = 0.48;
        lForeRx = -0.48;
        capeUpRx = 0.48;
        capeLowRx = 0.36;
      } else {
        // Hit 3: Overhead Astral Cleave
        hipsY = hipsRestY - 0.04 + Math.sin(slash * Math.PI) * 0.10;
        spineRx = -0.18 * wind + slash * 0.52;
        chestRx = -0.20 * wind + slash * 0.55;
        rArmRx = -2.55 * wind + slash * 2.25;
        rArmRz = -0.28 + slash * 0.28;
        rForeRx = -0.72 + slash * 0.50;
        rHandRx = -0.38 + slash * 0.72;
        lArmRx = -1.05 * wind + slash * 1.25;
        lArmRz = 0.28;
        lForeRx = -0.52;
        capeUpRx = 0.64;
        capeLowRx = 0.48;
      }
    }

    hips.position.x += (hipsX - hips.position.x) * damp;
    hips.position.y += (hipsY - hips.position.y) * damp;
    hips.position.z += (hipsZ - hips.position.z) * damp;
    dampBone(hips, hipsRx, hipsRy, hipsRz, damp);
    dampBone(spine, spineRx, spineRy, spineRz, damp);
    dampBone(chest, chestRx, chestRy, chestRz, damp);
    dampBone(head, headRx, headRy, headRz, damp);

    dampBone(rightUpperArm, rArmRx, rArmRy, rArmRz, damp);
    dampBone(rightForearm, rForeRx, rForeRy, rForeRz, damp);
    dampBone(rightHand, rHandRx, rHandRy, rHandRz, damp);

    dampBone(leftUpperArm, lArmRx, lArmRy, lArmRz, damp);
    dampBone(leftForearm, lForeRx, lForeRy, lForeRz, damp);
    dampBone(leftHand, lHandRx, lHandRy, lHandRz, damp);

    dampBone(rightThigh, rThighRx, rThighRy, rThighRz, damp);
    dampBone(rightShin, rShinRx, 0, 0, damp);
    dampBone(leftThigh, lThighRx, lThighRy, lThighRz, damp);
    dampBone(leftShin, lShinRx, 0, 0, damp);

    dampBone(capeUpper, capeUpRx, 0, capeUpRz, damp);
    dampBone(capeLower, capeLowRx, 0, capeLowRz, damp);

    root.scale.x += (motion.squashX - root.scale.x) * damp;
    root.scale.y += (motion.squashY - root.scale.y) * damp;
    root.scale.z += (motion.squashX - root.scale.z) * damp;
  };

  const dispose = () => {
    disposableGeos.forEach((g) => g.dispose());
    disposableMats.forEach((m) => m.dispose());
  };

  return {
    root,
    bones,
    skeleton,
    hipsRestY,
    updatePose,
    dispose,
  };
}
