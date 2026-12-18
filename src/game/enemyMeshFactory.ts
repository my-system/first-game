import * as THREE from 'three';
import type { EnemyArchetypeId } from './combatMath';
import { getContactShadowTexture, getToonGradientMap } from './animeCharacterMesh';

export interface EnemyVisualRig {
  root: THREE.Group;
  body: THREE.Group;
  telegraphRing: THREE.Mesh;
  parryRing: THREE.Mesh;
  hitFlashMaterials: THREE.MeshToonMaterial[];
  wingsOrOrbs: THREE.Object3D[];
}

// Shared cached materials & geometries across all enemy instances to slash GPU buffers and draw calls
let sharedOutlineMat: THREE.MeshBasicMaterial | null = null;
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;
let sharedTelegraphMat: THREE.MeshBasicMaterial | null = null;
let sharedParryRingMat: THREE.MeshBasicMaterial | null = null;
let sharedDarkEyeMat: THREE.MeshBasicMaterial | null = null;
let sharedGlowEyeMat: THREE.MeshBasicMaterial | null = null;

const sharedGeoCache = new Map<string, THREE.BufferGeometry>();

function getCachedGeo(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = sharedGeoCache.get(key);
  if (!g) {
    g = factory();
    sharedGeoCache.set(key, g);
  }
  return g;
}

function getSharedEnemyMaterials() {
  if (!sharedOutlineMat) {
    sharedOutlineMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      side: THREE.BackSide,
    });
    sharedShadowMat = new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    sharedTelegraphMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    sharedParryRingMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    sharedDarkEyeMat = new THREE.MeshBasicMaterial({ color: '#0f172a' });
    sharedGlowEyeMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
  }
  return {
    outlineMat: sharedOutlineMat,
    shadowMat: sharedShadowMat!,
    telegraphMat: sharedTelegraphMat!,
    parryRingMat: sharedParryRingMat!,
    darkEyeMat: sharedDarkEyeMat!,
    glowEyeMat: sharedGlowEyeMat!,
  };
}

export function buildEnemyRig(archetype: EnemyArchetypeId): EnemyVisualRig {
  const gradientMap = getToonGradientMap();
  const shared = getSharedEnemyMaterials();
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hitFlashMaterials: THREE.MeshToonMaterial[] = [];
  const wingsOrOrbs: THREE.Object3D[] = [];

  const toon = (color: string, emissive = '#000000', emissiveIntensity = 0) => {
    const m = new THREE.MeshToonMaterial({ color, gradientMap, emissive, emissiveIntensity });
    hitFlashMaterials.push(m);
    return m;
  };

  // Primary silhouette parts get BackSide anime outline + castShadow; minor accents skip duplicate outline draw call
  const addPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    opts?: { outline?: boolean; outScale?: number; castShadow?: boolean },
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = Boolean(opts?.castShadow);
    mesh.receiveShadow = false;
    parent.add(mesh);
    if (opts?.outline !== false) {
      const out = new THREE.Mesh(geo, shared.outlineMat);
      out.scale.setScalar(opts?.outScale ?? 1.05);
      mesh.add(out);
    }
    return mesh;
  };

  // Contact shadow disc (shared geometry & material per size class)
  const shadowRadius = archetype === 'boss' ? 3.5 : archetype === 'golem' ? 1.5 : 0.95;
  const shadowGeo = getCachedGeo(`shadow_${shadowRadius}`, () => new THREE.CircleGeometry(shadowRadius, 18));
  const shadow = new THREE.Mesh(shadowGeo, shared.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  root.add(shadow);

  // Attack Telegraph Ring (hidden until enemy enters windup!)
  const ringRadius = archetype === 'boss' ? 7.8 : archetype === 'golem' ? 2.8 : 2.1;
  const ringGeo = getCachedGeo(`ring_${ringRadius}`, () => new THREE.RingGeometry(ringRadius * 0.75, ringRadius, 24));
  const telegraphRing = new THREE.Mesh(ringGeo, shared.telegraphMat);
  telegraphRing.rotation.x = -Math.PI / 2;
  telegraphRing.position.y = 0.06;
  telegraphRing.visible = false;
  root.add(telegraphRing);

  // Wuthering Waves Golden Parry Halo (shrinks around enemy core during parryable attacks!)
  const parryRadius = archetype === 'boss' ? 2.8 : archetype === 'golem' ? 1.55 : 1.05;
  const parryGeo = getCachedGeo(`parry_${parryRadius}`, () => new THREE.RingGeometry(parryRadius * 0.76, parryRadius, 28));
  const parryRing = new THREE.Mesh(parryGeo, shared.parryRingMat);
  parryRing.position.y = archetype === 'boss' ? 3.2 : archetype === 'golem' ? 2.0 : 1.15;
  parryRing.visible = false;
  root.add(parryRing);

  if (archetype === 'slime') {
    const mainMat = toon('#38bdf8', '#0284c7', 0.2);
    const coreMat = toon('#e0f2fe', '#7dd3fc', 0.5);

    const dome = addPart(
      body,
      getCachedGeo('slime_dome', () => new THREE.SphereGeometry(0.75, 14, 10)),
      mainMat,
      { outline: true, castShadow: true },
    );
    dome.scale.set(1.15, 0.85, 1.15);
    dome.position.y = 0.58;

    const crown = addPart(
      body,
      getCachedGeo('slime_crown', () => new THREE.ConeGeometry(0.32, 0.45, 7)),
      coreMat,
      { outline: false },
    );
    crown.position.y = 1.28;

    const eyeGeo = getCachedGeo('slime_eye', () => new THREE.SphereGeometry(0.09, 6, 6));
    [-0.26, 0.26].forEach((ex) => {
      const eye = new THREE.Mesh(eyeGeo, shared.darkEyeMat);
      eye.position.set(ex, 0.65, 0.76);
      body.add(eye);
    });
  } else if (archetype === 'wolf') {
    const furMat = toon('#4f46e5');
    const crystalMat = toon('#f472b6', '#db2777', 0.35);

    const torso = addPart(
      body,
      getCachedGeo('wolf_torso', () => new THREE.BoxGeometry(0.7, 0.58, 1.45)),
      furMat,
      { outline: true, castShadow: true },
    );
    torso.position.y = 0.85;

    const head = addPart(
      body,
      getCachedGeo('wolf_head', () => new THREE.BoxGeometry(0.54, 0.48, 0.62)),
      furMat,
      { outline: true },
    );
    head.position.set(0, 1.12, 0.85);

    const snout = addPart(
      body,
      getCachedGeo('wolf_snout', () => new THREE.BoxGeometry(0.32, 0.24, 0.36)),
      furMat,
      { outline: false },
    );
    snout.position.set(0, 1.0, 1.24);

    const earGeo = getCachedGeo('wolf_ear', () => new THREE.ConeGeometry(0.11, 0.32, 5));
    const eyeGeo = getCachedGeo('wolf_eye', () => new THREE.BoxGeometry(0.1, 0.08, 0.05));
    [-0.18, 0.18].forEach((side) => {
      const ear = addPart(body, earGeo, crystalMat, { outline: false });
      ear.position.set(side, 1.48, 0.76);
      const eye = new THREE.Mesh(eyeGeo, shared.glowEyeMat);
      eye.position.set(side * 0.9, 1.16, 1.16);
      body.add(eye);
    });

    const spikeGeo = getCachedGeo('wolf_spike', () => new THREE.ConeGeometry(0.14, 0.44, 5));
    for (let i = 0; i < 3; i++) {
      const spike = addPart(body, spikeGeo, crystalMat, { outline: false });
      spike.position.set(0, 1.28 - i * 0.05, 0.35 - i * 0.35);
      spike.rotation.x = -0.35;
    }

    const legGeo = getCachedGeo('wolf_leg', () => new THREE.CylinderGeometry(0.09, 0.07, 0.65, 6));
    [
      [-0.25, 0.48],
      [0.25, 0.48],
      [-0.25, -0.48],
      [0.25, -0.48],
    ].forEach(([lx, lz]) => {
      const leg = addPart(body, legGeo, furMat, { outline: false });
      leg.position.set(lx, 0.34, lz);
    });
  } else if (archetype === 'sentinel') {
    const shellMat = toon('#7c3aed');
    const runeMat = toon('#38bdf8', '#0ea5e9', 0.55);

    const core = addPart(
      body,
      getCachedGeo('sent_core', () => new THREE.OctahedronGeometry(0.65, 0)),
      shellMat,
      { outline: true, castShadow: true },
    );
    core.scale.set(0.95, 1.45, 0.95);
    core.position.y = 1.65;

    const halo = addPart(
      body,
      getCachedGeo('sent_halo', () => new THREE.TorusGeometry(0.95, 0.08, 6, 18)),
      runeMat,
      { outline: false },
    );
    halo.position.y = 1.7;
    wingsOrOrbs.push(halo);

    const orbGeo = getCachedGeo('sent_orb', () => new THREE.OctahedronGeometry(0.28, 0));
    [-1, 1].forEach((side) => {
      const orb = addPart(body, orbGeo, runeMat, { outline: false });
      orb.position.set(side * 1.15, 1.65, 0.15);
      wingsOrOrbs.push(orb);
    });
  } else if (archetype === 'golem') {
    const rockMat = toon('#475569');
    const coreMat = toon('#f59e0b', '#d97706', 0.6);

    const chest = addPart(
      body,
      getCachedGeo('golem_chest', () => new THREE.BoxGeometry(1.75, 1.45, 1.15)),
      rockMat,
      { outline: true, castShadow: true },
    );
    chest.position.y = 1.95;

    const core = addPart(
      body,
      getCachedGeo('golem_core', () => new THREE.OctahedronGeometry(0.42, 0)),
      coreMat,
      { outline: false },
    );
    core.position.set(0, 1.95, 0.58);

    const head = addPart(
      body,
      getCachedGeo('golem_head', () => new THREE.BoxGeometry(0.75, 0.58, 0.68)),
      rockMat,
      { outline: true },
    );
    head.position.set(0, 2.86, 0.12);

    const shoulderGeo = getCachedGeo('golem_sh', () => new THREE.DodecahedronGeometry(0.55, 0));
    const fistGeo = getCachedGeo('golem_fist', () => new THREE.BoxGeometry(0.58, 1.15, 0.58));
    const legGeo = getCachedGeo('golem_leg', () => new THREE.BoxGeometry(0.56, 1.15, 0.62));
    [-1, 1].forEach((side) => {
      const shoulder = addPart(body, shoulderGeo, rockMat, { outline: false });
      shoulder.position.set(side * 1.25, 2.38, 0);
      const fist = addPart(body, fistGeo, rockMat, { outline: false });
      fist.position.set(side * 1.32, 1.35, 0.12);
      const leg = addPart(body, legGeo, rockMat, { outline: false });
      leg.position.set(side * 0.52, 0.58, 0);
    });
  } else {
    // WORLD BOSS: Aether Wyrm Ignis (towering composite draconic anime boss)
    const scaleMat = toon('#991b1b');
    const armorMat = toon('#1e1b2e');
    const flameMat = toon('#fbbf24', '#f97316', 0.72);

    const chest = addPart(
      body,
      getCachedGeo('boss_chest', () => new THREE.CylinderGeometry(1.45, 1.15, 2.8, 10)),
      scaleMat,
      { outline: true, castShadow: true },
    );
    chest.position.y = 3.1;

    const core = addPart(
      body,
      getCachedGeo('boss_core', () => new THREE.OctahedronGeometry(0.78, 0)),
      flameMat,
      { outline: false },
    );
    core.position.set(0, 3.25, 1.25);

    const neck = addPart(
      body,
      getCachedGeo('boss_neck', () => new THREE.CylinderGeometry(0.62, 0.85, 1.6, 8)),
      scaleMat,
      { outline: false },
    );
    neck.position.set(0, 4.95, 0.45);
    neck.rotation.x = 0.3;

    const head = addPart(
      body,
      getCachedGeo('boss_head', () => new THREE.BoxGeometry(1.45, 1.1, 2.1)),
      armorMat,
      { outline: true, castShadow: true },
    );
    head.position.set(0, 5.75, 1.15);

    const hornGeo = getCachedGeo('boss_horn', () => new THREE.ConeGeometry(0.24, 1.65, 6));
    const eyeGeo = getCachedGeo('boss_eye', () => new THREE.BoxGeometry(0.32, 0.16, 0.1));
    const wingGeo = getCachedGeo('boss_wing', () => new THREE.BoxGeometry(3.8, 2.1, 0.18));
    const wingTrimGeo = getCachedGeo('boss_wtrim', () => new THREE.BoxGeometry(4.0, 0.28, 0.28));
    const legGeo = getCachedGeo('boss_leg', () => new THREE.CylinderGeometry(0.45, 0.58, 1.85, 8));

    [-1, 1].forEach((side) => {
      const horn = addPart(body, hornGeo, flameMat, { outline: false });
      horn.position.set(side * 0.65, 6.45, 0.45);
      horn.rotation.set(-0.65, 0, side * -0.35);

      const eye = new THREE.Mesh(eyeGeo, shared.glowEyeMat);
      eye.position.set(side * 0.48, 5.82, 2.22);
      body.add(eye);

      const wingPivot = new THREE.Group();
      wingPivot.position.set(side * 1.35, 3.9, -0.45);
      const wingMembrane = addPart(wingPivot, wingGeo, scaleMat, { outline: true, outScale: 1.03 });
      wingMembrane.position.set(side * 1.9, 0.4, -0.2);
      wingMembrane.rotation.z = side * 0.25;
      const wingTrim = addPart(wingPivot, wingTrimGeo, flameMat, { outline: false });
      wingTrim.position.set(side * 1.9, 1.45, -0.15);
      wingTrim.rotation.z = side * 0.25;
      body.add(wingPivot);
      wingsOrOrbs.push(wingPivot);

      const leg = addPart(body, legGeo, armorMat, { outline: false });
      leg.position.set(side * 0.95, 0.92, 0);
    });

    const tail = addPart(
      body,
      getCachedGeo('boss_tail', () => new THREE.ConeGeometry(0.65, 3.6, 8)),
      scaleMat,
      { outline: false },
    );
    tail.position.set(0, 1.55, -2.15);
    tail.rotation.x = -Math.PI / 2 - 0.35;
  }

  return {
    root,
    body,
    telegraphRing,
    parryRing,
    hitFlashMaterials,
    wingsOrOrbs,
  };
}

export function buildCompanionSpiritRig(auraColor: string): THREE.Group {
  const gradientMap = getToonGradientMap();
  const group = new THREE.Group();
  const core = new THREE.Mesh(
    getCachedGeo('spirit_core', () => new THREE.OctahedronGeometry(0.32, 0)),
    new THREE.MeshToonMaterial({
      color: '#ffffff',
      emissive: auraColor,
      emissiveIntensity: 0.75,
      gradientMap,
    }),
  );
  const ring = new THREE.Mesh(
    getCachedGeo('spirit_ring', () => new THREE.TorusGeometry(0.5, 0.04, 6, 16)),
    new THREE.MeshBasicMaterial({ color: auraColor }),
  );
  ring.rotation.x = Math.PI / 2;
  group.add(core, ring);
  return group;
}
