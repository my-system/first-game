import * as THREE from 'three';
import type { EliteAffixId } from '../types/game';
import type { BossArchetypeId, EnemyArchetypeId } from './combatMath';
import { getContactShadowTexture, getToonGradientMap } from './animeCharacterMesh';
import { applyAnimeCelShading, cloneGlbScene, loadGlbSafe, normalizeModelToGround } from './glbAssetLoader';
import {
  createMixamoMonsterController,
  type MixamoMonsterController,
  type MixamoMonsterStyleOptions,
} from './mixamoMonsterRig';
import {
  createAnimatedGlbMonsterController,
  type AnimatedGlbMonsterController,
  type AnimatedGlbMonsterKind,
} from './animatedGlbMonsterRig';

export interface BossShaderUniforms {
  uTime: { value: number };
  uSpeed: { value: number };
  uIntensity: { value: number };
  uAttackPhase: { value: number };
}

export interface EnemyRigBuildOptions {
  eliteAffix?: EliteAffixId | null;
  biomeVariant?: 'default' | 'tundra';
}

export interface EnemyVisualRig {
  root: THREE.Group;
  body: THREE.Group;
  telegraphRing: THREE.Mesh;
  parryRing: THREE.Mesh;
  hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[];
  wingsOrOrbs: THREE.Object3D[];
  limbs?: THREE.Object3D[];
  isGlbUpgraded?: boolean;
  isFbxMonsterUpgraded?: boolean;
  fbxMonster?: MixamoMonsterController;
  isAnimatedGlbUpgraded?: boolean;
  animatedGlb?: AnimatedGlbMonsterController;
  isDisposed?: boolean;
  bossShaderUniforms?: BossShaderUniforms;
  dispose?: () => void;
}

export interface AetherObeliskRig {
  root: THREE.Group;
  crystal: THREE.Mesh;
  shieldRing: THREE.Mesh;
  tetherBeam: THREE.Mesh;
  hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[];
  update: (elapsed: number, bossX: number, bossY: number, bossZ: number, alive: boolean) => void;
  dispose: () => void;
}

// Shared cached materials & geometries across all enemy instances to slash GPU buffers and draw calls
let sharedOutlineMat: THREE.MeshBasicMaterial | null = null;
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;
let sharedTelegraphMat: THREE.MeshBasicMaterial | null = null;
let sharedParryRingMat: THREE.MeshBasicMaterial | null = null;
let sharedDarkEyeMat: THREE.MeshBasicMaterial | null = null;
let sharedGlowEyeMat: THREE.MeshBasicMaterial | null = null;
let sharedFrostEyeMat: THREE.MeshBasicMaterial | null = null;
let sharedCatchlightMat: THREE.MeshBasicMaterial | null = null;
let sharedBlushMat: THREE.MeshBasicMaterial | null = null;
let sharedIvoryMat: THREE.MeshBasicMaterial | null = null;

interface SharedAuraMaterials {
  ignisFlame: THREE.MeshBasicMaterial;
  ignisCrown: THREE.MeshBasicMaterial;
  colossusViolet: THREE.MeshBasicMaterial;
  colossusGold: THREE.MeshBasicMaterial;
  frostSapphire: THREE.MeshBasicMaterial;
  tideHydro: THREE.MeshBasicMaterial;
  eliteGlacialHalo: THREE.MeshBasicMaterial;
  eliteEmberFlame: THREE.MeshBasicMaterial;
  eliteVoidBarrier: THREE.MeshBasicMaterial;
  eliteStormAero: THREE.MeshBasicMaterial;
}

let sharedAuraMats: SharedAuraMaterials | null = null;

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
    sharedFrostEyeMat = new THREE.MeshBasicMaterial({ color: '#67e8f9' });
    sharedCatchlightMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    sharedBlushMat = new THREE.MeshBasicMaterial({
      color: '#fda4af',
      transparent: true,
      opacity: 0.78,
    });
    sharedIvoryMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
  }
  return {
    outlineMat: sharedOutlineMat,
    shadowMat: sharedShadowMat!,
    telegraphMat: sharedTelegraphMat!,
    parryRingMat: sharedParryRingMat!,
    darkEyeMat: sharedDarkEyeMat!,
    glowEyeMat: sharedGlowEyeMat!,
    frostEyeMat: sharedFrostEyeMat!,
    catchlightMat: sharedCatchlightMat!,
    blushMat: sharedBlushMat!,
    ivoryMat: sharedIvoryMat!,
  };
}

function getSharedAuraMaterials(): SharedAuraMaterials {
  if (!sharedAuraMats) {
    sharedAuraMats = {
      ignisFlame: new THREE.MeshBasicMaterial({
        color: '#fb923c',
        transparent: true,
        opacity: 0.56,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      ignisCrown: new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      colossusViolet: new THREE.MeshBasicMaterial({
        color: '#c084fc',
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      colossusGold: new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      frostSapphire: new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      tideHydro: new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      eliteGlacialHalo: new THREE.MeshBasicMaterial({
        color: '#7dd3fc',
        transparent: true,
        opacity: 0.64,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      eliteEmberFlame: new THREE.MeshBasicMaterial({
        color: '#f97316',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      eliteVoidBarrier: new THREE.MeshBasicMaterial({
        color: '#a855f7',
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      eliteStormAero: new THREE.MeshBasicMaterial({
        color: '#2dd4bf',
        transparent: true,
        opacity: 0.76,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    };
  }
  return sharedAuraMats;
}

/**
 * Sculpts a squishy, wide-based anime jelly teardrop dome resting cleanly at y = 0.
 */
function createSlimeDomeGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.76, 22, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ny = y / 0.76;
    if (ny < 0) {
      const flare = 1.2 + Math.abs(ny) * 0.14;
      x *= flare;
      z *= flare;
      y *= 0.72;
    } else {
      const taper = 1.2 - Math.pow(ny, 1.35) * 0.42;
      x *= taper;
      z *= taper;
      y *= 1.04;
      if (ny > 0.72) {
        y += Math.pow((ny - 0.72) / 0.28, 1.4) * 0.11;
      }
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeBoundingBox();
  const minY = geo.boundingBox ? geo.boundingBox.min.y : -0.55;
  geo.translate(0, -minY, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts a muscular anime dire-wolf torso (broad ribcage, cinched waist, strong haunches).
 */
function createWolfBodyGeo(scale = 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.54 * scale, 18, 14);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nz = z / (0.54 * scale);
    // Broad chest front (+Z), tucked waist near center, muscular haunches back (-Z)
    const chestFlare = nz > 0 ? 1 + nz * 0.18 : 1 - Math.sin(Math.min(1, Math.abs(nz)) * Math.PI) * 0.16;
    const tuckY = y < 0 ? 0.82 : 1.0;
    x *= chestFlare * 0.88;
    y *= tuckY * (nz > 0.15 ? 1.06 : 0.94);
    z *= 1.44;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts an angular anime lupine cranium with cheek ruffs and brow ridge (zero cubes).
 */
function createWolfHeadGeo(scale = 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.32 * scale, 16, 12);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / (0.32 * scale);
    const ny = y / (0.32 * scale);
    const nz = z / (0.32 * scale);
    // Cheek fur flare on sides, tapered muzzle front
    const cheek = ny < 0.15 && nz < 0.25 ? 1.24 : 1.0;
    const muzzleTaper = nz > 0.2 ? 1 - (nz - 0.2) * 0.35 : 1.0;
    x *= cheek * muzzleTaper;
    y *= ny < -0.2 ? 0.84 : 0.96;
    z *= 1.18;
    if (ny > 0.25 && nz > 0.25) {
      z += 0.04 * scale * Math.max(0, 1 - Math.abs(nx));
    }
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts an angular beveled rune crystal blade for floating sentinels & boss auras.
 */
function createRuneBladeGeo(width = 0.24, height = 0.95, depth = 0.12): THREE.BufferGeometry {
  const geo = new THREE.OctahedronGeometry(0.5, 0);
  geo.scale(width, height, depth);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts a swept flame feather arc for Ignis sub-auras.
 */
function createFlameArcGeo(): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(0.28, 1.55, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = (y + 0.775) / 1.55;
    pos.setXYZ(i, x * (1.2 - t * 0.35), y, z * 0.45 - Math.pow(t, 1.7) * 0.42);
  }
  geo.computeVertexNormals();
  return geo;
}

interface BuildPartHelperContext {
  body: THREE.Group;
  hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[];
  wingsOrOrbs: THREE.Object3D[];
  limbs: THREE.Object3D[];
  isTundra: boolean;
  shared: ReturnType<typeof getSharedEnemyMaterials>;
  toon: (color: string, emissive?: string, emissiveIntensity?: number) => THREE.MeshToonMaterial;
  addPart: (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    opts?: { outline?: boolean; outScale?: number; castShadow?: boolean },
  ) => THREE.Mesh;
}

function buildSlimeRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, isTundra, shared, toon, addPart } = ctx;
  const jellyMat = isTundra
    ? toon('#e0f2fe', '#38bdf8', 0.34)
    : toon('#38bdf8', '#0284c7', 0.25);
  jellyMat.transparent = true;
  jellyMat.opacity = isTundra ? 0.86 : 0.84;
  jellyMat.depthWrite = false;

  const coreMat = isTundra
    ? toon('#ffffff', '#67e8f9', 0.96)
    : toon('#e0f2fe', '#22d3ee', 0.85);
  const crestMat = isTundra
    ? toon('#bae6fd', '#22d3ee', 0.45)
    : toon('#7dd3fc', '#0ea5e9', 0.35);
  crestMat.transparent = true;
  crestMat.opacity = 0.88;

  // Inner rotating cyan Aether prism crystal suspended inside the translucent jelly body
  const innerCrystalPivot = new THREE.Group();
  innerCrystalPivot.position.set(0, 0.56, 0);
  const innerCrystal = addPart(
    innerCrystalPivot,
    getCachedGeo('slime_prism', () => new THREE.OctahedronGeometry(0.28, 0)),
    coreMat,
    { outline: false },
  );
  innerCrystal.scale.set(0.76, 1.38, 0.76);
  innerCrystal.renderOrder = 1;

  const innerRing = addPart(
    innerCrystalPivot,
    getCachedGeo('slime_inner_ring', () => new THREE.TorusGeometry(0.34, 0.032, 6, 14)),
    coreMat,
    { outline: false },
  );
  innerRing.rotation.set(Math.PI / 3, 0.4, 0);
  innerRing.renderOrder = 1;

  body.add(innerCrystalPivot);
  wingsOrOrbs.push(innerCrystalPivot);

  // Translucent glossy anime jelly dome
  const dome = addPart(
    body,
    getCachedGeo('slime_dome_sculpted', createSlimeDomeGeo),
    jellyMat,
    { outline: true, outScale: 1.045, castShadow: true },
  );
  dome.renderOrder = 2;

  // Cute droplet curl on crown
  const curl = addPart(
    body,
    getCachedGeo('slime_curl', () => new THREE.ConeGeometry(0.16, 0.34, 8)),
    crestMat,
    { outline: false },
  );
  curl.position.set(0, 1.48, -0.06);
  curl.rotation.x = -0.35;
  curl.renderOrder = 2;

  // Glossy anime eyes with white specular catchlights + cute pastel blush cheeks
  const eyeGeo = getCachedGeo('slime_anime_eye', () => new THREE.SphereGeometry(0.115, 10, 10));
  const catchLargeGeo = getCachedGeo('slime_catch_lg', () => new THREE.SphereGeometry(0.038, 6, 6));
  const catchSmallGeo = getCachedGeo('slime_catch_sm', () => new THREE.SphereGeometry(0.019, 6, 6));
  const blushGeo = getCachedGeo('slime_blush', () => new THREE.SphereGeometry(0.085, 8, 6));

  [-1, 1].forEach((side) => {
    const eye = new THREE.Mesh(eyeGeo, shared.darkEyeMat);
    eye.scale.set(0.92, 1.24, 0.48);
    eye.position.set(side * 0.27, 0.58, 0.86);
    eye.rotation.y = side * 0.24;
    eye.renderOrder = 3;
    body.add(eye);

    const catchLarge = new THREE.Mesh(catchLargeGeo, shared.catchlightMat);
    catchLarge.position.set(side * 0.27 - 0.032, 0.625, 0.912);
    catchLarge.renderOrder = 4;
    body.add(catchLarge);

    const catchSmall = new THREE.Mesh(catchSmallGeo, shared.catchlightMat);
    catchSmall.position.set(side * 0.27 + 0.034, 0.535, 0.905);
    catchSmall.renderOrder = 4;
    body.add(catchSmall);

    const blush = new THREE.Mesh(blushGeo, shared.blushMat);
    blush.scale.set(1.38, 0.62, 0.38);
    blush.position.set(side * 0.44, 0.42, 0.798);
    blush.rotation.y = side * 0.42;
    blush.renderOrder = 3;
    body.add(blush);
  });
}

function buildWolfRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, limbs, isTundra, shared, toon, addPart } = ctx;
  const furMat = isTundra ? toon('#e2e8f0', '#38bdf8', 0.08) : toon('#4338ca');
  const bellyMat = isTundra ? toon('#f8fafc') : toon('#6366f1');
  const crystalMat = isTundra
    ? toon('#67e8f9', '#06b6d4', 0.58)
    : toon('#f472b6', '#db2777', 0.42);
  const cyanShardMat = isTundra
    ? toon('#bae6fd', '#0284c7', 0.62)
    : toon('#38bdf8', '#0284c7', 0.48);
  const wolfEyeMat = isTundra ? shared.frostEyeMat : shared.glowEyeMat;

  // Sculpted dire-wolf torso + chest ruff collar
  const torso = addPart(
    body,
    getCachedGeo('wolf_body_sculpt', () => createWolfBodyGeo(1)),
    furMat,
    { outline: true, castShadow: true },
  );
  torso.position.set(0, 0.86, 0);

  const chestRuff = addPart(
    body,
    getCachedGeo('wolf_ruff', () => new THREE.DodecahedronGeometry(0.42, 0)),
    bellyMat,
    { outline: false },
  );
  chestRuff.scale.set(1.05, 0.92, 0.88);
  chestRuff.position.set(0, 0.95, 0.55);

  // Sculpted lupine head + tapered snout + jaw + ivory fangs
  const head = addPart(
    body,
    getCachedGeo('wolf_head_sculpt', () => createWolfHeadGeo(1)),
    furMat,
    { outline: true },
  );
  head.position.set(0, 1.15, 0.82);

  const snout = addPart(
    body,
    getCachedGeo('wolf_snout_cone', () => new THREE.CylinderGeometry(0.085, 0.185, 0.44, 10)),
    bellyMat,
    { outline: false },
  );
  snout.rotation.x = Math.PI / 2 + 0.08;
  snout.position.set(0, 1.07, 1.15);

  const nose = new THREE.Mesh(
    getCachedGeo('wolf_nose', () => new THREE.SphereGeometry(0.055, 8, 6)),
    shared.darkEyeMat,
  );
  nose.position.set(0, 1.09, 1.37);
  body.add(nose);

  const jaw = addPart(
    body,
    getCachedGeo('wolf_jaw', () => new THREE.CylinderGeometry(0.055, 0.125, 0.34, 8)),
    furMat,
    { outline: false },
  );
  jaw.rotation.x = Math.PI / 2 - 0.12;
  jaw.position.set(0, 0.97, 1.12);

  const earGeo = getCachedGeo('wolf_ear_sculpt', () => new THREE.ConeGeometry(0.115, 0.38, 4));
  const fangGeo = getCachedGeo('wolf_fang', () => new THREE.ConeGeometry(0.028, 0.1, 5));
  const eyeGeo = getCachedGeo('wolf_eye_sculpt', () => new THREE.SphereGeometry(0.068, 8, 6));
  const catchGeo = getCachedGeo('wolf_eye_catch', () => new THREE.SphereGeometry(0.022, 6, 6));

  [-1, 1].forEach((side) => {
    const ear = addPart(body, earGeo, crystalMat, { outline: true, outScale: 1.06 });
    ear.position.set(side * 0.2, 1.46, 0.72);
    ear.rotation.set(-0.32, 0, -side * 0.26);

    const fang = new THREE.Mesh(fangGeo, shared.ivoryMat);
    fang.position.set(side * 0.068, 1.0, 1.27);
    fang.rotation.x = Math.PI;
    body.add(fang);

    const eye = new THREE.Mesh(eyeGeo, wolfEyeMat);
    eye.scale.set(1.18, 0.6, 0.48);
    eye.position.set(side * 0.165, 1.18, 1.07);
    eye.rotation.set(0, side * 0.35, -side * 0.25);
    body.add(eye);

    const catchlight = new THREE.Mesh(catchGeo, shared.catchlightMat);
    catchlight.position.set(side * 0.16, 1.195, 1.105);
    body.add(catchlight);
  });

  // Glowing magenta-cyan dorsal spine crystals
  const spineGeo = getCachedGeo('wolf_spine_crystal', () => new THREE.OctahedronGeometry(0.16, 0));
  for (let i = 0; i < 4; i++) {
    const spike = addPart(body, spineGeo, i % 2 === 0 ? crystalMat : cyanShardMat, { outline: false });
    spike.scale.set(0.58, 1.45 - i * 0.12, 0.85);
    spike.position.set(0, 1.24 - i * 0.06, 0.42 - i * 0.34);
    spike.rotation.x = -0.38;
  }

  // Bushy flowing crystal tail mounted on tail pivot
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.96, -0.68);
  const tailPlume = addPart(
    tailPivot,
    getCachedGeo('wolf_tail_plume', () => new THREE.ConeGeometry(0.17, 0.72, 8)),
    furMat,
    { outline: true, outScale: 1.06 },
  );
  tailPlume.position.set(0, 0.14, -0.28);
  tailPlume.rotation.x = -Math.PI / 2 - 0.38;

  const tailTip = addPart(
    tailPivot,
    getCachedGeo('wolf_tail_tip', () => new THREE.OctahedronGeometry(0.16, 0)),
    crystalMat,
    { outline: false },
  );
  tailTip.scale.set(0.75, 1.45, 0.75);
  tailTip.position.set(0, 0.28, -0.6);
  tailTip.rotation.x = -Math.PI / 2 - 0.35;

  body.add(tailPivot);
  wingsOrOrbs.push(tailPivot);

  // 4 Articulated leg pivots (FL, FR, BL, BR — shoulder/hip pivoted for natural gallop strides)
  const upperLegGeo = getCachedGeo('wolf_leg_upper', () => new THREE.CylinderGeometry(0.115, 0.078, 0.38, 8));
  const lowerLegGeo = getCachedGeo('wolf_leg_lower', () => new THREE.CylinderGeometry(0.074, 0.055, 0.36, 8));
  const pawGeo = getCachedGeo('wolf_paw', () => new THREE.SphereGeometry(0.082, 8, 6));

  const legOffsets: [number, number][] = [
    [-0.27, 0.46], // FL
    [0.27, 0.46], // FR
    [-0.27, -0.46], // BL
    [0.27, -0.46], // BR
  ];
  legOffsets.forEach(([lx, lz]) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(lx, 0.72, lz);

    const upper = addPart(legPivot, upperLegGeo, furMat, { outline: false });
    upper.position.set(0, -0.17, -0.02);
    upper.rotation.x = lz > 0 ? 0.14 : -0.18;

    const lower = addPart(legPivot, lowerLegGeo, bellyMat, { outline: false });
    lower.position.set(0, -0.49, lz > 0 ? -0.02 : 0.02);
    lower.rotation.x = lz > 0 ? -0.12 : 0.14;

    const paw = addPart(legPivot, pawGeo, crystalMat, { outline: false });
    paw.scale.set(1.0, 0.62, 1.35);
    paw.position.set(0, -0.67, 0.04);

    body.add(legPivot);
    limbs.push(legPivot);
  });
}

function buildSentinelRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, isTundra, toon, addPart } = ctx;
  const shellMat = isTundra ? toon('#cbd5e1', '#38bdf8', 0.1) : toon('#6d28d9');
  const goldMat = isTundra
    ? toon('#e0f2fe', '#38bdf8', 0.42)
    : toon('#fbbf24', '#d97706', 0.35);
  const visorFrameMat = isTundra ? toon('#1e293b') : toon('#1e1b4b');
  const runeMat = isTundra
    ? toon('#67e8f9', '#06b6d4', 0.9)
    : toon('#38bdf8', '#0ea5e9', 0.78);

  // Faceted floating amethyst/sapphire crystal obelisk body
  const upperSpire = addPart(
    body,
    getCachedGeo('sent_spire_top', () => new THREE.CylinderGeometry(0.14, 0.54, 1.28, 6)),
    shellMat,
    { outline: true, castShadow: true },
  );
  upperSpire.position.set(0, 1.92, 0);

  const lowerSpire = addPart(
    body,
    getCachedGeo('sent_spire_bot', () => new THREE.CylinderGeometry(0.54, 0.08, 0.88, 6)),
    shellMat,
    { outline: true, castShadow: true },
  );
  lowerSpire.position.set(0, 0.84, 0);

  const collar = addPart(
    body,
    getCachedGeo('sent_collar', () => new THREE.CylinderGeometry(0.6, 0.56, 0.14, 6)),
    goldMat,
    { outline: false },
  );
  collar.position.set(0, 1.28, 0);

  // Expressive glowing cyan visor core
  const visorHousing = addPart(
    body,
    getCachedGeo('sent_visor_housing', () => new THREE.CylinderGeometry(0.45, 0.49, 0.24, 6)),
    visorFrameMat,
    { outline: false },
  );
  visorHousing.position.set(0, 1.66, 0);

  const visorCore = addPart(
    body,
    getCachedGeo('sent_visor_core', () => new THREE.OctahedronGeometry(0.22, 0)),
    runeMat,
    { outline: false },
  );
  visorCore.scale.set(1.2, 0.65, 0.6);
  visorCore.position.set(0, 1.66, 0.44);

  // Twin tilted counter-rotating golden astrolabe rings
  const ring1 = addPart(
    body,
    getCachedGeo('sent_astrolabe_1', () => new THREE.TorusGeometry(0.92, 0.055, 8, 28)),
    goldMat,
    { outline: false },
  );
  ring1.position.y = 1.62;
  ring1.rotation.set(0.45, 0, 0.35);
  wingsOrOrbs.push(ring1);

  const ring2 = addPart(
    body,
    getCachedGeo('sent_astrolabe_2', () => new THREE.TorusGeometry(1.18, 0.045, 8, 28)),
    runeMat,
    { outline: false },
  );
  ring2.position.y = 1.62;
  ring2.rotation.set(-0.42, 0.4, -0.32);
  wingsOrOrbs.push(ring2);

  // 4 Floating angular rune wing blades
  const bladeGeo = getCachedGeo('sent_rune_blade', () => createRuneBladeGeo(0.24, 0.92, 0.12));
  const bladeCoords: [number, number, number, number][] = [
    [-1.12, 1.98, 0.22, 0.38],
    [1.12, 1.98, 0.22, -0.38],
    [-1.02, 1.32, -0.24, -0.35],
    [1.02, 1.32, -0.24, 0.35],
  ];
  bladeCoords.forEach(([bx, by, bz, rz]) => {
    const blade = addPart(body, bladeGeo, runeMat, { outline: true, outScale: 1.07 });
    blade.position.set(bx, by, bz);
    blade.rotation.z = rz;
    wingsOrOrbs.push(blade);
  });
}

function buildGolemRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, limbs, isTundra, shared, toon, addPart } = ctx;
  const rockMat = isTundra ? toon('#cbd5e1', '#38bdf8', 0.08) : toon('#334155');
  const trimRockMat = isTundra ? toon('#e2e8f0', '#0284c7', 0.1) : toon('#475569');
  const coreMat = isTundra
    ? toon('#67e8f9', '#0891b2', 0.88)
    : toon('#f59e0b', '#ea580c', 0.82);
  const visorEyeMat = isTundra ? shared.frostEyeMat : shared.glowEyeMat;

  // Beveled 6-sided obsidian stone guardian torso (zero cubes)
  const chest = addPart(
    body,
    getCachedGeo('golem_chest_hex', () => new THREE.CylinderGeometry(1.08, 0.66, 1.48, 6)),
    rockMat,
    { outline: true, castShadow: true },
  );
  chest.position.set(0, 2.02, 0);
  chest.rotation.y = Math.PI / 6;

  const waist = addPart(
    body,
    getCachedGeo('golem_waist_hex', () => new THREE.CylinderGeometry(0.66, 0.54, 0.44, 6)),
    trimRockMat,
    { outline: true },
  );
  waist.position.set(0, 1.15, 0);
  waist.rotation.y = Math.PI / 6;

  // Recessed glowing molten amber core + stone bezel
  const bezel = addPart(
    body,
    getCachedGeo('golem_core_bezel', () => new THREE.TorusGeometry(0.35, 0.08, 6, 8)),
    trimRockMat,
    { outline: false },
  );
  bezel.position.set(0, 2.06, 0.72);

  const core = addPart(
    body,
    getCachedGeo('golem_core_amber', () => new THREE.OctahedronGeometry(0.32, 0)),
    coreMat,
    { outline: false },
  );
  core.scale.set(1.0, 1.18, 0.65);
  core.position.set(0, 2.06, 0.76);

  // Horned sentinel helmet head with glowing visor
  const head = addPart(
    body,
    getCachedGeo('golem_helm_hex', () => new THREE.CylinderGeometry(0.36, 0.44, 0.58, 6)),
    rockMat,
    { outline: true },
  );
  head.position.set(0, 3.02, 0.08);
  head.rotation.y = Math.PI / 6;

  const visor = new THREE.Mesh(
    getCachedGeo('golem_visor_arc', () => new THREE.CylinderGeometry(0.35, 0.35, 0.11, 6)),
    visorEyeMat,
  );
  visor.scale.set(1.04, 1, 0.65);
  visor.position.set(0, 3.02, 0.25);
  visor.rotation.y = Math.PI / 6;
  body.add(visor);

  const hornGeo = getCachedGeo('golem_horn', () => new THREE.ConeGeometry(0.11, 0.52, 6));
  const runeShardGeo = getCachedGeo('golem_rune_shard', () => createRuneBladeGeo(0.22, 0.65, 0.14));
  [-1, 1].forEach((side) => {
    const horn = addPart(body, hornGeo, coreMat, { outline: false });
    horn.position.set(side * 0.34, 3.34, 0.08);
    horn.rotation.set(-0.2, 0, -side * 0.42);

    const floatingRune = addPart(body, runeShardGeo, coreMat, { outline: false });
    floatingRune.position.set(side * 1.04, 2.95, -0.58);
    floatingRune.rotation.z = -side * 0.22;
    wingsOrOrbs.push(floatingRune);
  });

  // 2 Articulated heavy shoulder-pivoted arm groups (heave up on windup, slam down on strike)
  const pauldronGeo = getCachedGeo('golem_pauldron', () => new THREE.DodecahedronGeometry(0.52, 0));
  const forearmGeo = getCachedGeo('golem_forearm', () => new THREE.CylinderGeometry(0.26, 0.35, 0.88, 6));
  const fistGeo = getCachedGeo('golem_gauntlet', () => new THREE.DodecahedronGeometry(0.46, 0));
  const legGeo = getCachedGeo('golem_leg_hex', () => new THREE.CylinderGeometry(0.28, 0.38, 1.12, 6));
  const kneeGeo = getCachedGeo('golem_knee', () => new THREE.DodecahedronGeometry(0.26, 0));

  [-1, 1].forEach((side) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 1.32, 2.46, 0.04);

    const pauldron = addPart(armPivot, pauldronGeo, trimRockMat, { outline: true, outScale: 1.05 });
    pauldron.scale.set(1.1, 0.85, 1.0);

    const forearm = addPart(armPivot, forearmGeo, rockMat, { outline: true, outScale: 1.05 });
    forearm.position.set(side * 0.06, -0.58, 0.06);

    const fist = addPart(armPivot, fistGeo, trimRockMat, { outline: true, outScale: 1.05 });
    fist.scale.set(0.95, 1.12, 1.05);
    fist.position.set(side * 0.08, -1.16, 0.14);

    const knuckleCore = addPart(
      armPivot,
      getCachedGeo('golem_knuckle', () => new THREE.OctahedronGeometry(0.16, 0)),
      coreMat,
      { outline: false },
    );
    knuckleCore.position.set(side * 0.1, -1.18, 0.56);

    body.add(armPivot);
    limbs.push(armPivot);

    const leg = addPart(body, legGeo, rockMat, { outline: true, outScale: 1.05 });
    leg.position.set(side * 0.52, 0.56, 0);

    const knee = addPart(body, kneeGeo, trimRockMat, { outline: false });
    knee.position.set(side * 0.52, 0.72, 0.28);
  });
}

function buildFrostfangFallbackRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, limbs, isTundra, shared, toon, addPart } = ctx;
  const coatMat = isTundra ? toon('#e2e8f0', '#38bdf8', 0.1) : toon('#3730a3');
  const silverMat = isTundra ? toon('#f8fafc') : toon('#cbd5e1');
  const frostMat = isTundra
    ? toon('#67e8f9', '#06b6d4', 0.78)
    : toon('#38bdf8', '#0284c7', 0.65);
  const maneMat = isTundra
    ? toon('#bae6fd', '#0284c7', 0.56)
    : toon('#f472b6', '#db2777', 0.45);
  const eyeMat = isTundra ? shared.frostEyeMat : shared.glowEyeMat;

  const torso = addPart(
    body,
    getCachedGeo('ff_body_sculpt', () => createWolfBodyGeo(1.65)),
    coatMat,
    { outline: true, castShadow: true },
  );
  torso.position.set(0, 1.38, 0);

  const chestArmor = addPart(
    body,
    getCachedGeo('ff_chest', () => new THREE.DodecahedronGeometry(0.74, 0)),
    silverMat,
    { outline: true, outScale: 1.04 },
  );
  chestArmor.position.set(0, 1.48, 0.68);

  const head = addPart(
    body,
    getCachedGeo('ff_head_sculpt', () => createWolfHeadGeo(1.58)),
    coatMat,
    { outline: true },
  );
  head.position.set(0, 1.84, 1.34);

  const snout = addPart(
    body,
    getCachedGeo('ff_snout_cone', () => new THREE.CylinderGeometry(0.14, 0.3, 0.68, 10)),
    silverMat,
    { outline: false },
  );
  snout.rotation.x = Math.PI / 2 + 0.08;
  snout.position.set(0, 1.7, 1.86);

  const hornGeo = getCachedGeo('ff_horn', () => new THREE.ConeGeometry(0.16, 0.65, 5));
  const eyeGeo = getCachedGeo('ff_eye_sculpt', () => new THREE.SphereGeometry(0.11, 8, 6));
  const tailGeo = getCachedGeo('ff_tail', () => new THREE.ConeGeometry(0.2, 1.45, 6));

  [-1, 1].forEach((side) => {
    const horn = addPart(body, hornGeo, frostMat, { outline: false });
    horn.position.set(side * 0.28, 2.42, 1.24);
    horn.rotation.set(-0.35, 0, -side * 0.25);

    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.scale.set(1.2, 0.6, 0.5);
    eye.position.set(side * 0.26, 1.9, 1.74);
    body.add(eye);

    const tail = addPart(body, tailGeo, frostMat, { outline: false });
    tail.position.set(side * 0.72, 1.55, -1.35);
    tail.rotation.set(-Math.PI / 2 - 0.3, side * 0.45, 0);
    wingsOrOrbs.push(tail);
  });

  const spikeGeo = getCachedGeo('ff_spike', () => new THREE.ConeGeometry(0.22, 0.72, 5));
  for (let i = 0; i < 4; i++) {
    const spike = addPart(body, spikeGeo, maneMat, { outline: false });
    spike.position.set(0, 2.04 - i * 0.08, 0.65 - i * 0.55);
    spike.rotation.x = -0.35;
  }

  const legGeo = getCachedGeo('ff_leg', () => new THREE.CylinderGeometry(0.17, 0.12, 1.1, 8));
  [
    [-0.42, 0.78],
    [0.42, 0.78],
    [-0.42, -0.78],
    [0.42, -0.78],
  ].forEach(([lx, lz]) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(lx, 1.1, lz);
    const leg = addPart(legPivot, legGeo, coatMat, { outline: false });
    leg.position.set(0, -0.55, 0);
    body.add(legPivot);
    limbs.push(legPivot);
  });
}

function buildTidewardenFallbackRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, isTundra, shared, toon, addPart } = ctx;
  const hullMat = isTundra ? toon('#cbd5e1', '#38bdf8', 0.1) : toon('#0369a1');
  const scaleMat = isTundra ? toon('#94a3b8', '#0284c7', 0.1) : toon('#0e7490');
  const hydroMat = isTundra
    ? toon('#67e8f9', '#06b6d4', 0.85)
    : toon('#22d3ee', '#06b6d4', 0.75);
  const pearlMat = toon('#e0f2fe', '#67e8f9', 0.85);
  const goldMat = isTundra
    ? toon('#bae6fd', '#0284c7', 0.45)
    : toon('#fde047', '#eab308', 0.4);
  const eyeMat = isTundra ? shared.frostEyeMat : shared.glowEyeMat;

  // Sculpted aquatic serpent-guardian torso + coiled lower serpent tail
  const upperTorso = addPart(
    body,
    getCachedGeo('tw_torso_upper', () => new THREE.CylinderGeometry(0.7, 0.46, 1.45, 10)),
    hullMat,
    { outline: true, castShadow: true },
  );
  upperTorso.position.set(0, 2.38, 0.12);
  upperTorso.rotation.x = 0.14;

  const midCoil = addPart(
    body,
    getCachedGeo('tw_coil_mid', () => new THREE.CylinderGeometry(0.46, 0.32, 1.08, 10)),
    scaleMat,
    { outline: true },
  );
  midCoil.position.set(0, 1.32, -0.14);
  midCoil.rotation.x = -0.35;

  const tailCoil = addPart(
    body,
    getCachedGeo('tw_coil_tail', () => new THREE.CylinderGeometry(0.32, 0.1, 1.25, 8)),
    hullMat,
    { outline: true },
  );
  tailCoil.position.set(0, 0.62, -0.78);
  tailCoil.rotation.x = -1.08;

  const tailFluke = addPart(
    body,
    getCachedGeo('tw_tail_fluke', () => createRuneBladeGeo(0.65, 0.85, 0.12)),
    hydroMat,
    { outline: false },
  );
  tailFluke.position.set(0, 0.32, -1.36);
  tailFluke.rotation.x = -1.1;

  // Crowned Leviathan helm with hydro-crest horns & glowing eyes
  const helm = addPart(
    body,
    getCachedGeo('tw_helm', () => new THREE.CylinderGeometry(0.3, 0.42, 0.64, 8)),
    hullMat,
    { outline: true },
  );
  helm.position.set(0, 3.28, 0.28);

  const helmCrest = addPart(
    body,
    getCachedGeo('tw_helm_crest', () => createRuneBladeGeo(0.24, 0.86, 0.18)),
    goldMat,
    { outline: false },
  );
  helmCrest.position.set(0, 3.74, 0.18);
  helmCrest.rotation.x = -0.25;

  const eyeGeo = getCachedGeo('tw_eye', () => new THREE.SphereGeometry(0.08, 8, 6));
  const cheekFinGeo = getCachedGeo('tw_cheek_fin', () => createRuneBladeGeo(0.22, 0.68, 0.08));
  [-1, 1].forEach((side) => {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.scale.set(1.25, 0.6, 0.5);
    eye.position.set(side * 0.22, 3.28, 0.56);
    body.add(eye);

    const cheekFin = addPart(body, cheekFinGeo, hydroMat, { outline: false });
    cheekFin.position.set(side * 0.48, 3.3, 0.14);
    cheekFin.rotation.set(-0.35, side * 0.35, -side * 0.65);
  });

  // Glowing ocean pearl core in golden lotus bezel
  const pearlBezel = addPart(
    body,
    getCachedGeo('tw_pearl_bezel', () => new THREE.TorusGeometry(0.42, 0.06, 6, 16)),
    goldMat,
    { outline: false },
  );
  pearlBezel.position.set(0, 2.4, 0.72);

  const pearlCore = addPart(
    body,
    getCachedGeo('tw_pearl_core', () => new THREE.SphereGeometry(0.34, 14, 12)),
    pearlMat,
    { outline: false },
  );
  pearlCore.position.set(0, 2.4, 0.76);

  // Twin counter-rotating astrolabe rings + multi-ring aquatic serpent fins
  const ring1 = addPart(
    body,
    getCachedGeo('tw_ring1', () => new THREE.TorusGeometry(1.42, 0.085, 8, 24)),
    hydroMat,
    { outline: false },
  );
  ring1.position.y = 2.32;
  ring1.rotation.x = 0.45;
  wingsOrOrbs.push(ring1);

  const ring2 = addPart(
    body,
    getCachedGeo('tw_ring2', () => new THREE.TorusGeometry(1.76, 0.07, 8, 24)),
    goldMat,
    { outline: false },
  );
  ring2.position.y = 2.32;
  ring2.rotation.y = 0.6;
  wingsOrOrbs.push(ring2);

  const finGeo = getCachedGeo('tw_serpent_fin', () => createRuneBladeGeo(0.34, 1.48, 0.1));
  [
    [-1.42, 2.68, -0.08, -0.45],
    [1.42, 2.68, -0.08, 0.45],
    [-1.25, 1.85, -0.25, -0.75],
    [1.25, 1.85, -0.25, 0.75],
  ].forEach(([fx, fy, fz, rz]) => {
    const fin = addPart(body, finGeo, hydroMat, { outline: true, outScale: 1.05 });
    fin.position.set(fx, fy, fz);
    fin.rotation.z = rz;
    wingsOrOrbs.push(fin);
  });
}

function buildColossusFallbackRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, limbs, isTundra, shared, toon, addPart } = ctx;
  const obsidianMat = isTundra ? toon('#cbd5e1', '#38bdf8', 0.1) : toon('#2e1065');
  const goldArmorMat = isTundra
    ? toon('#e0f2fe', '#0284c7', 0.32)
    : toon('#d97706', '#b45309', 0.25);
  const crystalCoreMat = isTundra
    ? toon('#67e8f9', '#06b6d4', 0.86)
    : toon('#c084fc', '#9333ea', 0.72);
  const visorEyeMat = isTundra ? shared.frostEyeMat : shared.glowEyeMat;

  const chest = addPart(
    body,
    getCachedGeo('col_chest_hex', () => new THREE.CylinderGeometry(1.42, 0.92, 2.05, 6)),
    obsidianMat,
    { outline: true, castShadow: true },
  );
  chest.position.y = 2.85;
  chest.rotation.y = Math.PI / 6;

  const core = addPart(
    body,
    getCachedGeo('col_core', () => new THREE.OctahedronGeometry(0.62, 0)),
    crystalCoreMat,
    { outline: false },
  );
  core.position.set(0, 2.85, 0.96);

  const head = addPart(
    body,
    getCachedGeo('col_head_hex', () => new THREE.CylinderGeometry(0.46, 0.56, 0.82, 6)),
    obsidianMat,
    { outline: true },
  );
  head.position.set(0, 4.2, 0.15);
  head.rotation.y = Math.PI / 6;

  const visor = new THREE.Mesh(
    getCachedGeo('col_visor_hex', () => new THREE.CylinderGeometry(0.48, 0.48, 0.16, 6)),
    visorEyeMat,
  );
  visor.scale.set(1.04, 1, 0.6);
  visor.position.set(0, 4.22, 0.36);
  visor.rotation.y = Math.PI / 6;
  body.add(visor);

  const shGeo = getCachedGeo('col_sh', () => new THREE.DodecahedronGeometry(0.75, 0));
  const fistGeo = getCachedGeo('col_fist_hex', () => new THREE.CylinderGeometry(0.36, 0.46, 1.48, 6));
  const legGeo = getCachedGeo('col_leg_hex', () => new THREE.CylinderGeometry(0.38, 0.48, 1.65, 6));
  const shieldGeo = getCachedGeo('col_shield', () => new THREE.OctahedronGeometry(0.55, 0));

  [-1, 1].forEach((side) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 1.75, 3.45, 0);
    const sh = addPart(armPivot, shGeo, goldArmorMat, { outline: false });
    sh.position.set(0, 0, 0);
    const fist = addPart(armPivot, fistGeo, obsidianMat, { outline: false });
    fist.position.set(side * 0.1, -1.42, 0.18);
    body.add(armPivot);
    limbs.push(armPivot);

    const leg = addPart(body, legGeo, obsidianMat, { outline: false });
    leg.position.set(side * 0.72, 0.82, 0);

    const shieldCrystal = addPart(body, shieldGeo, crystalCoreMat, { outline: false });
    shieldCrystal.scale.set(0.45, 1.65, 0.95);
    shieldCrystal.position.set(side * 2.35, 3.05, 0.55);
    wingsOrOrbs.push(shieldCrystal);
  });
}

function buildIgnisFallbackRig(ctx: BuildPartHelperContext) {
  const { body, wingsOrOrbs, isTundra, shared, toon, addPart } = ctx;
  const scaleMat = isTundra ? toon('#cbd5e1', '#38bdf8', 0.1) : toon('#991b1b');
  const armorMat = isTundra ? toon('#94a3b8') : toon('#1e1b2e');
  const flameMat = isTundra
    ? toon('#67e8f9', '#0284c7', 0.82)
    : toon('#fbbf24', '#f97316', 0.72);
  const eyeMat = isTundra ? shared.frostEyeMat : shared.glowEyeMat;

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
    getCachedGeo('boss_head_sculpt', () => createWolfHeadGeo(2.4)),
    armorMat,
    { outline: true, castShadow: true },
  );
  head.position.set(0, 5.75, 1.15);

  const snout = addPart(
    body,
    getCachedGeo('boss_snout_cone', () => new THREE.CylinderGeometry(0.28, 0.52, 1.15, 8)),
    armorMat,
    { outline: false },
  );
  snout.rotation.x = Math.PI / 2 + 0.08;
  snout.position.set(0, 5.58, 2.02);

  const hornGeo = getCachedGeo('boss_horn', () => new THREE.ConeGeometry(0.24, 1.65, 6));
  const eyeGeo = getCachedGeo('boss_eye_sculpt', () => new THREE.SphereGeometry(0.18, 8, 6));
  const wingGeo = getCachedGeo('boss_wing_blade', () => createRuneBladeGeo(3.6, 1.85, 0.16));
  const wingTrimGeo = getCachedGeo('boss_wtrim_blade', () => createRuneBladeGeo(3.8, 0.38, 0.2));
  const legGeo = getCachedGeo('boss_leg', () => new THREE.CylinderGeometry(0.45, 0.58, 1.85, 8));

  [-1, 1].forEach((side) => {
    const horn = addPart(body, hornGeo, flameMat, { outline: false });
    horn.position.set(side * 0.65, 6.45, 0.45);
    horn.rotation.set(-0.65, 0, side * -0.35);

    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.scale.set(1.2, 0.55, 0.5);
    eye.position.set(side * 0.46, 5.82, 2.15);
    body.add(eye);

    const wingPivot = new THREE.Group();
    wingPivot.position.set(side * 1.35, 3.9, -0.45);
    const wingMembrane = addPart(wingPivot, wingGeo, scaleMat, { outline: true, outScale: 1.03 });
    wingMembrane.position.set(side * 1.9, 0.4, -0.2);
    wingMembrane.rotation.z = side * 0.25;
    const wingTrim = addPart(wingPivot, wingTrimGeo, flameMat, { outline: false });
    wingTrim.position.set(side * 1.9, 1.25, -0.15);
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

function getEliteAnchorDimensions(archetype: EnemyArchetypeId): {
  torsoY: number;
  crownY: number;
  auraRadius: number;
} {
  switch (archetype) {
    case 'slime':
      return { torsoY: 0.72, crownY: 1.62, auraRadius: 0.96 };
    case 'wolf':
      return { torsoY: 0.95, crownY: 1.72, auraRadius: 1.08 };
    case 'sentinel':
      return { torsoY: 1.58, crownY: 2.68, auraRadius: 1.18 };
    case 'golem':
      return { torsoY: 2.02, crownY: 3.58, auraRadius: 1.52 };
    case 'frostfang':
      return { torsoY: 1.48, crownY: 2.62, auraRadius: 1.72 };
    case 'tidewarden':
      return { torsoY: 2.35, crownY: 4.02, auraRadius: 1.82 };
    case 'colossus':
      return { torsoY: 2.85, crownY: 4.72, auraRadius: 2.25 };
    case 'boss':
      return { torsoY: 3.35, crownY: 6.72, auraRadius: 3.05 };
  }
}

function mountEliteAffixRig(
  archetype: EnemyArchetypeId,
  eliteAffix: EliteAffixId,
  root: THREE.Group,
  ctx: BuildPartHelperContext,
) {
  const { body, wingsOrOrbs, toon } = ctx;
  const auras = getSharedAuraMaterials();
  const { torsoY, crownY, auraRadius } = getEliteAnchorDimensions(archetype);

  const eliteToon = (color: string, emissive?: string, emissiveIntensity?: number) => {
    const mat = toon(color, emissive, emissiveIntensity);
    mat.userData.isEliteAffix = true;
    return mat;
  };

  const registerAnimatedAura = (obj: THREE.Object3D) => {
    obj.userData.isEliteAffix = true;
    // Slime animates wingsOrOrbs[0] directly; unshifting ensures the outer Elite aura always animates
    if (archetype === 'slime') {
      wingsOrOrbs.unshift(obj);
    } else {
      wingsOrOrbs.push(obj);
    }
  };

  if (eliteAffix === 'glacial') {
    // Ground frost halo ring + inner hexagonal cryo ward
    const outerHaloGeo = getCachedGeo(`elite_glacial_ground_${auraRadius}`, () =>
      new THREE.RingGeometry(auraRadius * 0.98, auraRadius * 1.34, 24),
    );
    const groundHalo = new THREE.Mesh(outerHaloGeo, auras.eliteGlacialHalo);
    groundHalo.userData.isEliteAffix = true;
    groundHalo.rotation.x = -Math.PI / 2;
    groundHalo.position.y = 0.045;
    root.add(groundHalo);

    const innerHexGeo = getCachedGeo(`elite_glacial_hex_${auraRadius}`, () =>
      new THREE.TorusGeometry(auraRadius * 0.88, 0.032, 6, 6),
    );
    const groundHex = new THREE.Mesh(innerHexGeo, auras.eliteGlacialHalo);
    groundHex.userData.isEliteAffix = true;
    groundHex.rotation.x = Math.PI / 2;
    groundHex.position.y = 0.055;
    root.add(groundHex);

    // Orbiting ring of 4 translucent ice-blue crystal shards
    const shardPivot = new THREE.Group();
    shardPivot.position.set(0, torsoY + 0.22, 0);

    const shardMat = eliteToon('#bae6fd', '#38bdf8', 0.82);
    shardMat.transparent = true;
    shardMat.opacity = 0.82;

    const shardGeo = getCachedGeo('elite_glacial_shard', () => createRuneBladeGeo(0.22, 0.74, 0.16));
    const orbitRingGeo = getCachedGeo(`elite_glacial_orbit_${auraRadius}`, () =>
      new THREE.TorusGeometry(auraRadius * 1.12, 0.028, 6, 24),
    );
    const orbitRing = new THREE.Mesh(orbitRingGeo, auras.eliteGlacialHalo);
    orbitRing.rotation.x = Math.PI / 2;
    shardPivot.add(orbitRing);

    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const shard = new THREE.Mesh(shardGeo, shardMat);
      shard.position.set(Math.cos(ang) * auraRadius * 1.14, (i % 2 === 0 ? 1 : -1) * 0.08, Math.sin(ang) * auraRadius * 1.14);
      shard.rotation.y = -ang;
      shard.rotation.z = 0.22;
      shardPivot.add(shard);
    }

    body.add(shardPivot);
    registerAnimatedAura(shardPivot);
  } else if (eliteAffix === 'emberbrand') {
    // Blazing crimson-orange horned crown halo + fiery ember ring
    const crownPivot = new THREE.Group();
    crownPivot.position.set(0, crownY, 0);

    const hornMat = eliteToon('#ef4444', '#f97316', 0.92);
    const crownBandMat = eliteToon('#fb923c', '#ea580c', 0.86);

    const crownHaloGeo = getCachedGeo(`elite_ember_crown_${auraRadius}`, () =>
      new THREE.TorusGeometry(Math.max(0.42, auraRadius * 0.48), 0.045, 6, 20),
    );
    const crownHalo = new THREE.Mesh(crownHaloGeo, crownBandMat);
    crownHalo.rotation.x = Math.PI / 2;
    crownPivot.add(crownHalo);

    const hornGeo = getCachedGeo('elite_ember_horn', () => new THREE.ConeGeometry(0.095, 0.46, 5));
    const crownR = Math.max(0.42, auraRadius * 0.48);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const horn = new THREE.Mesh(hornGeo, hornMat);
      horn.position.set(Math.cos(ang) * crownR, 0.2, Math.sin(ang) * crownR);
      horn.rotation.y = -ang;
      horn.rotation.z = -0.34;
      crownPivot.add(horn);
    }

    // Fiery ember ring orbiting torso
    const emberRingGeo = getCachedGeo(`elite_ember_ring_${auraRadius}`, () =>
      new THREE.TorusGeometry(auraRadius * 1.18, 0.046, 6, 28),
    );
    const emberRing = new THREE.Mesh(emberRingGeo, auras.eliteEmberFlame);
    emberRing.position.y = torsoY - crownY;
    emberRing.rotation.x = Math.PI / 2 + 0.18;
    crownPivot.add(emberRing);

    const emberSparkGeo = getCachedGeo('elite_ember_spark', () => new THREE.OctahedronGeometry(0.11, 0));
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const spark = new THREE.Mesh(emberSparkGeo, hornMat);
      spark.position.set(
        Math.cos(ang) * auraRadius * 1.18,
        torsoY - crownY + (i % 2 === 0 ? 0.1 : -0.1),
        Math.sin(ang) * auraRadius * 1.18,
      );
      crownPivot.add(spark);
    }

    body.add(crownPivot);
    registerAnimatedAura(crownPivot);
  } else if (eliteAffix === 'voidshield') {
    // Translucent violet hexagonal barrier shell + orbiting umbral runes
    const voidPivot = new THREE.Group();
    voidPivot.position.set(0, torsoY, 0);

    const shellHeight = Math.max(1.2, crownY * 0.78);
    const shellGeo = getCachedGeo(`elite_void_shell_${auraRadius}_${shellHeight}`, () =>
      new THREE.CylinderGeometry(auraRadius * 1.14, auraRadius * 1.14, shellHeight, 6, 1, true),
    );
    const barrierShell = new THREE.Mesh(shellGeo, auras.eliteVoidBarrier);
    voidPivot.add(barrierShell);

    const runeMat = eliteToon('#d8b4fe', '#9333ea', 0.9);
    const hexRimGeo = getCachedGeo(`elite_void_rim_${auraRadius}`, () =>
      new THREE.TorusGeometry(auraRadius * 1.14, 0.032, 6, 6),
    );
    [-1, 1].forEach((dir) => {
      const rim = new THREE.Mesh(hexRimGeo, runeMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = dir * (shellHeight * 0.48);
      voidPivot.add(rim);
    });

    const runeFrameGeo = getCachedGeo('elite_void_rune_frame', () => new THREE.TorusGeometry(0.22, 0.03, 6, 6));
    const runeCoreGeo = getCachedGeo('elite_void_rune_core', () => new THREE.OctahedronGeometry(0.12, 0));
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const runeGroup = new THREE.Group();
      runeGroup.position.set(
        Math.cos(ang) * auraRadius * 1.28,
        (i % 2 === 0 ? 1 : -1) * 0.14,
        Math.sin(ang) * auraRadius * 1.28,
      );
      runeGroup.rotation.y = -ang + Math.PI / 2;
      const frame = new THREE.Mesh(runeFrameGeo, runeMat);
      const core = new THREE.Mesh(runeCoreGeo, runeMat);
      core.scale.set(0.8, 1.35, 0.6);
      runeGroup.add(frame, core);
      voidPivot.add(runeGroup);
    }

    body.add(voidPivot);
    registerAnimatedAura(voidPivot);
  } else if (eliteAffix === 'stormhaste') {
    // Twin crackling teal-aero lightning rings tilted in an X around torso
    const stormPivot = new THREE.Group();
    stormPivot.position.set(0, torsoY, 0);

    const boltMat = eliteToon('#5eead4', '#14b8a6', 0.94);
    const stormRingGeo = getCachedGeo(`elite_storm_ring_${auraRadius}`, () =>
      new THREE.TorusGeometry(auraRadius * 1.22, 0.042, 6, 24),
    );
    const boltShardGeo = getCachedGeo('elite_storm_bolt', () => createRuneBladeGeo(0.14, 0.56, 0.08));

    [-1, 1].forEach((tiltSign) => {
      const ringHolder = new THREE.Group();
      ringHolder.rotation.z = tiltSign * 0.68;
      ringHolder.rotation.x = Math.PI / 2;

      const ringMesh = new THREE.Mesh(stormRingGeo, auras.eliteStormAero);
      ringHolder.add(ringMesh);

      for (let b = 0; b < 3; b++) {
        const ang = (b * Math.PI * 2) / 3 + (tiltSign > 0 ? 0 : Math.PI / 3);
        const bolt = new THREE.Mesh(boltShardGeo, boltMat);
        bolt.position.set(Math.cos(ang) * auraRadius * 1.22, Math.sin(ang) * auraRadius * 1.22, 0);
        bolt.rotation.z = ang + 0.45;
        ringHolder.add(bolt);
      }

      stormPivot.add(ringHolder);
    });

    body.add(stormPivot);
    registerAnimatedAura(stormPivot);
  }
}

export function buildEnemyRig(archetype: EnemyArchetypeId, opts?: EnemyRigBuildOptions): EnemyVisualRig {
  const gradientMap = getToonGradientMap();
  const shared = getSharedEnemyMaterials();
  const isTundra = opts?.biomeVariant === 'tundra';
  const eliteAffix = opts?.eliteAffix ?? null;
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
  const wingsOrOrbs: THREE.Object3D[] = [];
  const limbs: THREE.Object3D[] = [];

  const toon = (color: string, emissive = '#000000', emissiveIntensity = 0) => {
    const m = new THREE.MeshToonMaterial({ color, gradientMap, emissive, emissiveIntensity });
    m.userData.baseEmissiveHex = m.emissive.getHex();
    m.userData.baseEmissiveIntensity = m.emissiveIntensity;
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
  const shadowRadius =
    archetype === 'boss'
      ? 3.5
      : archetype === 'colossus'
        ? 2.5
        : archetype === 'frostfang'
          ? 2.2
          : archetype === 'tidewarden'
            ? 2.1
            : archetype === 'golem'
              ? 1.5
              : 0.95;
  const shadowGeo = getCachedGeo(`shadow_${shadowRadius}`, () => new THREE.CircleGeometry(shadowRadius, 18));
  const shadow = new THREE.Mesh(shadowGeo, shared.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  root.add(shadow);

  // Attack Telegraph Ring (per-instance material clone so red unparryable vs normal telegraph can color independently)
  const ringRadius =
    archetype === 'boss'
      ? 7.8
      : archetype === 'colossus'
        ? 5.5
        : archetype === 'tidewarden'
          ? 4.4
          : archetype === 'frostfang'
            ? 4.2
            : archetype === 'golem'
              ? 2.8
              : 2.1;
  const ringGeo = getCachedGeo(`ring_${ringRadius}`, () => new THREE.RingGeometry(ringRadius * 0.75, ringRadius, 24));
  const telegraphRing = new THREE.Mesh(ringGeo, shared.telegraphMat.clone());
  telegraphRing.rotation.x = -Math.PI / 2;
  telegraphRing.position.y = 0.06;
  telegraphRing.visible = false;
  root.add(telegraphRing);

  // Wuthering Waves Golden Parry Halo (shrinks around enemy core during parryable attacks!)
  const parryRadius =
    archetype === 'boss'
      ? 2.8
      : archetype === 'colossus'
        ? 2.2
        : archetype === 'frostfang'
          ? 1.85
          : archetype === 'tidewarden'
            ? 1.8
            : archetype === 'golem'
              ? 1.55
              : 1.05;
  const parryGeo = getCachedGeo(`parry_${parryRadius}`, () => new THREE.RingGeometry(parryRadius * 0.76, parryRadius, 28));
  const parryRing = new THREE.Mesh(parryGeo, shared.parryRingMat);
  parryRing.position.y =
    archetype === 'boss'
      ? 3.2
      : archetype === 'colossus'
        ? 2.9
        : archetype === 'tidewarden'
          ? 2.3
          : archetype === 'frostfang'
            ? 1.95
            : archetype === 'golem'
              ? 2.0
              : 1.15;
  parryRing.visible = false;
  root.add(parryRing);

  const ctx: BuildPartHelperContext = {
    body,
    hitFlashMaterials,
    wingsOrOrbs,
    limbs,
    isTundra,
    shared,
    toon,
    addPart,
  };

  if (archetype === 'slime') {
    buildSlimeRig(ctx);
  } else if (archetype === 'wolf') {
    buildWolfRig(ctx);
  } else if (archetype === 'sentinel') {
    buildSentinelRig(ctx);
  } else if (archetype === 'golem') {
    buildGolemRig(ctx);
  } else if (archetype === 'frostfang') {
    buildFrostfangFallbackRig(ctx);
  } else if (archetype === 'tidewarden') {
    buildTidewardenFallbackRig(ctx);
  } else if (archetype === 'colossus') {
    buildColossusFallbackRig(ctx);
  } else {
    buildIgnisFallbackRig(ctx);
  }

  if (
    eliteAffix === 'glacial' ||
    eliteAffix === 'emberbrand' ||
    eliteAffix === 'voidshield' ||
    eliteAffix === 'stormhaste'
  ) {
    root.scale.setScalar(1.18);
    mountEliteAffixRig(archetype, eliteAffix, root, ctx);
  }

  let disposed = false;
  const rig: EnemyVisualRig = {
    root,
    body,
    telegraphRing,
    parryRing,
    hitFlashMaterials,
    wingsOrOrbs,
    limbs,
    isDisposed: false,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      rig.isDisposed = true;
      rig.fbxMonster?.dispose();
      rig.fbxMonster = undefined;
      rig.animatedGlb?.dispose();
      rig.animatedGlb = undefined;
      hitFlashMaterials.forEach((m) => m.dispose());
      (telegraphRing.material as THREE.Material).dispose();
    },
  };
  return rig;
}

const _obeliskUp = new THREE.Vector3(0, 1, 0);
const _obeliskStartWorld = new THREE.Vector3();
const _obeliskEndWorld = new THREE.Vector3();
const _obeliskDeltaLocal = new THREE.Vector3();
const _obeliskDirLocal = new THREE.Vector3();
const _obeliskInvQuat = new THREE.Quaternion();

/**
 * Sculpts a 2.8m tall double-terminated hexagonal Aether Crystal spire centered around local origin.
 */
function createObeliskCrystalSpireGeo(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.46, 0.46, 2.8, 6, 4, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const ny = y / 1.4; // -1..+1 across 2.8m height
    let radial = 1.0;
    if (ny > 0.35) {
      radial = Math.max(0.02, 1.0 - ((ny - 0.35) / 0.65) * 0.98);
    } else if (ny < -0.45) {
      radial = Math.max(0.03, 1.0 - ((-ny - 0.45) / 0.55) * 0.97);
    } else {
      radial = 1.0 + (1.0 - Math.abs(ny)) * 0.14;
    }
    x *= radial;
    z *= radial;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildAetherObeliskRig(colorHex?: string): AetherObeliskRig {
  const safeHex =
    typeof colorHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(colorHex) ? colorHex : '#ef4444';
  const gradientMap = getToonGradientMap();
  const shared = getSharedEnemyMaterials();
  const root = new THREE.Group();

  const hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  const toon = (color: string, emissive = '#000000', emissiveIntensity = 0) => {
    const m = trackMat(new THREE.MeshToonMaterial({ color, gradientMap, emissive, emissiveIntensity }));
    m.userData.baseEmissiveHex = m.emissive.getHex();
    m.userData.baseEmissiveIntensity = m.emissiveIntensity;
    hitFlashMaterials.push(m);
    return m;
  };

  // Contact shadow disc
  const shadow = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(1.75, 20)),
    shared.shadowMat,
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  root.add(shadow);

  // Sculpted stepped 6-sided obsidian rune pedestal
  const obsidianDarkMat = toon('#1e1b2e', '#0f172a', 0.05);
  const obsidianTrimMat = toon('#334155', safeHex, 0.16);
  const runeGlowMat = toon('#fef08a', safeHex, 0.92);

  const lowerPlinthGeo = trackGeo(new THREE.CylinderGeometry(1.12, 1.38, 0.36, 6));
  const lowerPlinth = new THREE.Mesh(lowerPlinthGeo, obsidianDarkMat);
  lowerPlinth.position.y = 0.18;
  lowerPlinth.castShadow = true;
  const lowerOutline = new THREE.Mesh(lowerPlinthGeo, shared.outlineMat);
  lowerOutline.scale.setScalar(1.045);
  lowerPlinth.add(lowerOutline);
  root.add(lowerPlinth);

  const upperPlinthGeo = trackGeo(new THREE.CylinderGeometry(0.76, 1.02, 0.38, 6));
  const upperPlinth = new THREE.Mesh(upperPlinthGeo, obsidianTrimMat);
  upperPlinth.position.y = 0.55;
  upperPlinth.rotation.y = Math.PI / 6;
  upperPlinth.castShadow = true;
  const upperOutline = new THREE.Mesh(upperPlinthGeo, shared.outlineMat);
  upperOutline.scale.setScalar(1.045);
  upperPlinth.add(upperOutline);
  root.add(upperPlinth);

  const pedestalCollar = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.82, 0.055, 6, 6)),
    runeGlowMat,
  );
  pedestalCollar.rotation.x = Math.PI / 2;
  pedestalCollar.position.y = 0.74;
  root.add(pedestalCollar);

  // 4 Angled obsidian buttress claws cradling the floating crystal spire
  const clawGeo = trackGeo(new THREE.ConeGeometry(0.18, 0.86, 5));
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const claw = new THREE.Mesh(clawGeo, obsidianDarkMat);
    claw.position.set(Math.cos(ang) * 0.96, 0.76, Math.sin(ang) * 0.96);
    claw.rotation.y = -ang;
    claw.rotation.z = 0.36;
    root.add(claw);
  }

  // Floating 2.8m tall glowing Aether Crystal spire (spans ~0.85m..3.65m, focal crown at y = 2.4m)
  const crystalMat = toon('#ffffff', safeHex, 0.95);
  crystalMat.transparent = true;
  crystalMat.opacity = 0.92;
  const crystalGeo = trackGeo(createObeliskCrystalSpireGeo());
  const crystal = new THREE.Mesh(crystalGeo, crystalMat);
  crystal.position.set(0, 2.25, 0);
  crystal.castShadow = true;
  const crystalOutline = new THREE.Mesh(crystalGeo, shared.outlineMat);
  crystalOutline.scale.setScalar(1.045);
  crystal.add(crystalOutline);

  const focalCrown = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.56, 0.042, 6, 18)),
    runeGlowMat,
  );
  focalCrown.rotation.x = Math.PI / 2;
  focalCrown.position.y = 0.15; // world y ~ 2.4
  crystal.add(focalCrown);
  root.add(crystal);

  // Rotating sacred ward ring (shieldRing) with 4 inscribed rune diamonds
  const wardRingMat = toon('#fde047', safeHex, 0.88);
  const shieldRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.32, 0.06, 8, 32)),
    wardRingMat,
  );
  shieldRing.position.set(0, 2.25, 0);
  shieldRing.rotation.x = Math.PI / 2;

  const wardDiamondGeo = trackGeo(new THREE.OctahedronGeometry(0.14, 0));
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const node = new THREE.Mesh(wardDiamondGeo, runeGlowMat);
    node.position.set(Math.cos(ang) * 1.32, Math.sin(ang) * 1.32, 0);
    node.scale.set(0.75, 1.3, 0.75);
    shieldRing.add(node);
  }
  root.add(shieldRing);

  // Dynamic energy tether cylinder/beam (AdditiveBlending, depthWrite: false)
  const outerBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: safeHex,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const innerBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );

  const tetherBeam = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.15, 0.22, 1, 10, 1, true)),
    outerBeamMat,
  );
  tetherBeam.position.set(0, 2.4, 0);
  tetherBeam.frustumCulled = false;

  const innerBeamCore = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.06, 0.085, 1, 8, 1, true)),
    innerBeamMat,
  );
  innerBeamCore.frustumCulled = false;
  tetherBeam.add(innerBeamCore);
  root.add(tetherBeam);

  const update = (elapsed: number, bossX: number, bossY: number, bossZ: number, alive: boolean) => {
    const t = Number.isFinite(elapsed) ? elapsed : 0;
    if (!alive) {
      crystal.visible = false;
      shieldRing.visible = false;
      tetherBeam.visible = false;
      return;
    }

    crystal.visible = true;
    shieldRing.visible = true;

    // Hover & rotate crystal spire + sacred ward ring
    const bob = Math.sin(t * 2.6) * 0.14;
    crystal.position.y = 2.25 + bob;
    crystal.rotation.y = t * 1.15;

    shieldRing.position.y = 2.25 + bob * 0.5;
    shieldRing.rotation.x = Math.PI / 2 + Math.sin(t * 1.7) * 0.24;
    shieldRing.rotation.y = Math.cos(t * 1.3) * 0.24;
    shieldRing.rotation.z = t * 1.85;

    if (!Number.isFinite(bossX) || !Number.isFinite(bossY) || !Number.isFinite(bossZ)) {
      tetherBeam.visible = false;
      return;
    }

    // Aim & stretch tetherBeam from Obelisk tip (root.x, root.y + 2.4, root.z) to Boss center (bossX, bossY + 2.2, bossZ)
    _obeliskStartWorld.set(root.position.x, root.position.y + 2.4, root.position.z);
    _obeliskEndWorld.set(bossX, bossY + 2.2, bossZ);
    _obeliskDeltaLocal.subVectors(_obeliskEndWorld, _obeliskStartWorld);

    // Account for any rotation or scale applied to root so world-space endpoints remain exact
    _obeliskInvQuat.copy(root.quaternion).invert();
    _obeliskDeltaLocal.applyQuaternion(_obeliskInvQuat);
    const sx = Math.abs(root.scale.x) > 1e-4 ? root.scale.x : 1;
    const sy = Math.abs(root.scale.y) > 1e-4 ? root.scale.y : 1;
    const sz = Math.abs(root.scale.z) > 1e-4 ? root.scale.z : 1;
    _obeliskDeltaLocal.set(
      _obeliskDeltaLocal.x / sx,
      _obeliskDeltaLocal.y / sy,
      _obeliskDeltaLocal.z / sz,
    );

    const len = _obeliskDeltaLocal.length();
    if (len <= 0.05) {
      tetherBeam.visible = false;
      return;
    }

    tetherBeam.visible = true;
    const localStartY = 2.4 / sy;
    tetherBeam.position.set(
      _obeliskDeltaLocal.x * 0.5,
      localStartY + _obeliskDeltaLocal.y * 0.5,
      _obeliskDeltaLocal.z * 0.5,
    );

    _obeliskDirLocal.copy(_obeliskDeltaLocal).divideScalar(len);
    tetherBeam.quaternion.setFromUnitVectors(_obeliskUp, _obeliskDirLocal);

    const pulse = 0.86 + 0.24 * Math.sin(t * 7.8);
    tetherBeam.scale.set(pulse, len, pulse);
    outerBeamMat.opacity = 0.56 + 0.2 * Math.sin(t * 8.4);
    innerBeamMat.opacity = 0.75 + 0.2 * Math.cos(t * 9.2);
  };

  const dispose = () => {
    for (const g of ownedGeometries) {
      g.dispose();
    }
    for (const m of ownedMaterials) {
      m.dispose();
    }
    ownedGeometries.length = 0;
    ownedMaterials.length = 0;
    hitFlashMaterials.length = 0;
  };

  return {
    root,
    crystal,
    shieldRing,
    tetherBeam,
    hitFlashMaterials,
    update,
    dispose,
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

const BOSS_GLB_CONFIG: Record<BossArchetypeId, { path: string; targetHeight: number }> = {
  frostfang: { path: '/models/boss_frostfang.glb', targetHeight: 3.1 },
  tidewarden: { path: '/models/boss_tidewarden.glb', targetHeight: 3.8 },
  colossus: { path: '/models/boss_colossus.glb', targetHeight: 4.5 },
  boss: { path: '/models/boss_ignis.glb', targetHeight: 5.8 },
};

function buildBossVertexDeformSnippet(archetype: BossArchetypeId): string {
  if (archetype === 'boss') {
    return `
      float wingMask = smoothstep(0.24, 0.88, abs(bossNx)) * smoothstep(0.18, 0.42, bossNy);
      float wingLag = abs(bossNx) * 0.85;
      float wingFlap = sin(uBossTime * 4.2 + uBossAttackPhase * 3.1 - wingLag) * (0.28 + uBossIntensity * 0.42);
      bossPos.y += wingFlap * wingMask * (0.35 + 0.65 * abs(bossNx)) * bossSpan.y * 0.22;
      bossPos.z -= wingFlap * wingMask * bossSpan.z * 0.04;

      float chestMask = smoothstep(0.24, 0.78, bossNy) * (1.0 - smoothstep(0.25, 0.55, abs(bossNx)));
      bossPos.y += sin(uBossTime * 2.4) * (0.016 + uBossIntensity * 0.016) * bossSpan.y * chestMask;
      bossPos.z += sin(clamp(uBossAttackPhase, 0.0, 1.0) * 3.14159) * uBossIntensity * bossSpan.z * 0.06 * chestMask;

      float tailMask = smoothstep(-0.22, -0.82, bossNz) * smoothstep(0.04, 0.22, bossNy);
      bossPos.x += sin(uBossTime * 3.6 - bossNz * 2.2) * (0.14 + uBossIntensity * 0.22) * bossHalfX * 0.18 * tailMask;
    `;
  }
  if (archetype === 'colossus') {
    return `
      float torsoMask = smoothstep(0.26, 0.62, bossNy);
      bossPos.y += sin(uBossTime * 2.2) * (0.015 + uBossIntensity * 0.014) * bossSpan.y * torsoMask;

      float twistAng = sin(uBossTime * 2.2) * (0.05 + uBossIntensity * 0.06) * torsoMask;
      float ct = cos(twistAng);
      float st = sin(twistAng);
      bossPos.xz = vec2(bossPos.x * ct - bossPos.z * st, bossPos.x * st + bossPos.z * ct);

      float armMask = smoothstep(0.38, 0.76, abs(bossNx)) * smoothstep(0.24, 0.48, bossNy);
      float armIdle = cos(uBossTime * 2.2) * 0.025 * bossSpan.y * armMask;
      float armWave = sin(clamp(uBossAttackPhase, 0.0, 1.0) * 4.71238) * uBossIntensity * armMask;
      bossPos.y += armIdle + armWave * bossSpan.y * 0.22;
      bossPos.z -= armWave * bossSpan.z * 0.28;
    `;
  }
  if (archetype === 'frostfang') {
    return `
      float strideAmp = clamp(uBossSpeed * 0.14, 0.0, 1.0);
      float legMask = 1.0 - smoothstep(0.14, 0.36, bossNy);
      float frontRearPhase = bossNz > 0.0 ? 0.0 : 3.14159;
      float lrPhase = bossNx > 0.0 ? 0.0 : 0.65;
      float gallopPhase = uBossTime * 9.2 + frontRearPhase + lrPhase;
      bossPos.z += sin(gallopPhase) * strideAmp * legMask * bossHalfZ * 0.18;
      bossPos.y += max(0.0, cos(gallopPhase)) * strideAmp * legMask * bossSpan.y * 0.09;

      float backMask = smoothstep(0.28, 0.64, bossNy);
      bossPos.y += (sin(uBossTime * 3.2) * 0.014 + sin(uBossTime * 9.2) * strideAmp * 0.032) * bossSpan.y * backMask;

      float tailMask = smoothstep(-0.42, -0.82, bossNz) * smoothstep(0.18, 0.36, bossNy);
      bossPos.x += sin(uBossTime * 5.2 - bossNz * 2.0) * (0.14 + uBossIntensity * 0.24) * bossHalfX * 0.42 * tailMask;

      float headMask = smoothstep(0.28, 0.68, bossNz) * smoothstep(0.28, 0.56, bossNy);
      float pounceCrouch = sin(clamp(uBossAttackPhase, 0.0, 1.0) * 3.14159) * uBossIntensity;
      bossPos.y -= pounceCrouch * bossSpan.y * 0.12 * headMask;
      bossPos.z += pounceCrouch * bossHalfZ * 0.1 * headMask;
    `;
  }
  // tidewarden serpent undulation
  return `
    float bodyWaveMask = smoothstep(0.12, 0.52, bossNy);
    bossPos.x += sin(uBossTime * 3.0 + bossNz * 3.2) * (0.08 + uBossIntensity * 0.14) * bossHalfX * 0.35 * bodyWaveMask;
    bossPos.y += cos(uBossTime * 2.4 + bossNz * 2.2) * (0.025 + uBossIntensity * 0.03) * bossSpan.y * bodyWaveMask;
  `;
}

function attachBossVertexShader(
  mat: THREE.MeshStandardMaterial | THREE.MeshToonMaterial,
  archetype: BossArchetypeId,
  uniforms: BossShaderUniforms,
  toNorm: THREE.Matrix4,
  fromNorm: THREE.Matrix4,
  localBox: THREE.Box3,
) {
  const normMin = localBox.min.clone();
  const normMax = localBox.max.clone();
  const archetypeBody = buildBossVertexDeformSnippet(archetype);

  mat.customProgramCacheKey = () => 'aetheria-boss-anim-' + archetype;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBossTime = uniforms.uTime;
    shader.uniforms.uBossSpeed = uniforms.uSpeed;
    shader.uniforms.uBossIntensity = uniforms.uIntensity;
    shader.uniforms.uBossAttackPhase = uniforms.uAttackPhase;
    shader.uniforms.uToNorm = { value: toNorm };
    shader.uniforms.uFromNorm = { value: fromNorm };
    shader.uniforms.uNormMin = { value: normMin };
    shader.uniforms.uNormMax = { value: normMax };

    if (!shader.vertexShader.includes('#include <begin_vertex>')) return;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uBossTime;
uniform float uBossSpeed;
uniform float uBossIntensity;
uniform float uBossAttackPhase;
uniform mat4 uToNorm;
uniform mat4 uFromNorm;
uniform vec3 uNormMin;
uniform vec3 uNormMax;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 bossPos = (uToNorm * vec4(transformed, 1.0)).xyz;
  vec3 bossSpan = max(uNormMax - uNormMin, vec3(0.001));
  float bossNy = clamp((bossPos.y - uNormMin.y) / bossSpan.y, 0.0, 1.0);
  float bossHalfX = max(max(abs(uNormMin.x), abs(uNormMax.x)), 0.001);
  float bossHalfZ = max(max(abs(uNormMin.z), abs(uNormMax.z)), 0.001);
  float bossNx = bossPos.x / bossHalfX;
  float bossNz = bossPos.z / bossHalfZ;
  ${archetypeBody}
  transformed = (uFromNorm * vec4(bossPos, 1.0)).xyz;
}`,
      );
  };
  mat.needsUpdate = true;
}

function mountBossGlbSubAuras(
  archetype: BossArchetypeId,
  body: THREE.Group,
  wingsOrOrbs: THREE.Object3D[],
  localBox: THREE.Box3,
) {
  const auras = getSharedAuraMaterials();
  const maxY = localBox.max.y || 4.0;
  const halfX = Math.max(Math.abs(localBox.min.x), Math.abs(localBox.max.x), 1.0);
  const halfZ = Math.max(Math.abs(localBox.min.z), Math.abs(localBox.max.z), 1.0);

  if (archetype === 'boss') {
    const featherGeo = getCachedGeo('glb_ignis_feather', createFlameArcGeo);
    [-1, 1].forEach((side) => {
      const wingPivot = new THREE.Group();
      wingPivot.position.set(side * Math.min(1.6, halfX * 0.28), maxY * 0.62, -halfZ * 0.14);

      for (let f = 0; f < 3; f++) {
        const feather = new THREE.Mesh(featherGeo, auras.ignisFlame);
        const s = 1.05 - f * 0.18;
        feather.scale.set(s, s * 1.15, s);
        feather.position.set(side * (0.95 + f * 0.72), 0.35 + f * 0.28, -0.25 - f * 0.15);
        feather.rotation.set(-0.35, side * (0.18 + f * 0.14), side * (-0.78 - f * 0.22));
        wingPivot.add(feather);
      }
      body.add(wingPivot);
      wingsOrOrbs.push(wingPivot);
    });

    const crownPivot = new THREE.Group();
    crownPivot.position.set(0, maxY * 0.84, halfZ * 0.32);
    const crownOrb = new THREE.Mesh(
      getCachedGeo('glb_ignis_crown_orb', () => new THREE.OctahedronGeometry(0.36, 0)),
      auras.ignisCrown,
    );
    crownOrb.scale.set(0.85, 1.35, 0.85);
    const crownHalo = new THREE.Mesh(
      getCachedGeo('glb_ignis_crown_halo', () => new THREE.TorusGeometry(0.54, 0.045, 6, 20)),
      auras.ignisFlame,
    );
    crownHalo.rotation.x = Math.PI / 2 - 0.25;
    crownPivot.add(crownOrb, crownHalo);
    body.add(crownPivot);
    wingsOrOrbs.push(crownPivot);
  } else if (archetype === 'colossus') {
    const frameGeo = getCachedGeo('glb_col_rune_frame', () => new THREE.TorusGeometry(0.36, 0.042, 6, 6));
    const coreGeo = getCachedGeo('glb_col_rune_core', () => createRuneBladeGeo(0.24, 0.56, 0.12));
    const shoulderY = Math.max(2.6, Math.min(3.3, maxY * 0.68));
    const offsets: [number, number, number][] = [
      [-Math.max(1.45, halfX * 1.18), halfZ * 0.85, 0.55],
      [Math.max(1.45, halfX * 1.18), halfZ * 0.85, -0.55],
      [-Math.max(1.35, halfX * 1.08), -halfZ * 0.95, 2.55],
      [Math.max(1.35, halfX * 1.08), -halfZ * 0.95, -2.55],
    ];
    offsets.forEach(([ox, oz, ry]) => {
      const shieldRune = new THREE.Group();
      shieldRune.position.set(ox, shoulderY, oz);
      shieldRune.rotation.y = ry;
      const frame = new THREE.Mesh(frameGeo, auras.colossusGold);
      const crystal = new THREE.Mesh(coreGeo, auras.colossusViolet);
      shieldRune.add(frame, crystal);
      body.add(shieldRune);
      wingsOrOrbs.push(shieldRune);
    });
  } else if (archetype === 'frostfang') {
    const shardGeo = getCachedGeo('glb_ff_frost_shard', () => createRuneBladeGeo(0.24, 0.78, 0.18));
    const haloGeo = getCachedGeo('glb_ff_frost_halo', () => new THREE.TorusGeometry(0.26, 0.028, 6, 12));
    const shardAnchors: [number, number, number, number][] = [
      [-Math.max(0.85, halfX * 0.82), maxY * 0.64, halfZ * 0.42, 0.35],
      [Math.max(0.85, halfX * 0.82), maxY * 0.64, halfZ * 0.42, -0.35],
      [0, maxY * 0.56, -halfZ * 0.82, 0],
    ];
    shardAnchors.forEach(([sx, sy, sz, rz]) => {
      const shardGroup = new THREE.Group();
      shardGroup.position.set(sx, sy, sz);
      const shard = new THREE.Mesh(shardGeo, auras.frostSapphire);
      shard.rotation.z = rz;
      const ring = new THREE.Mesh(haloGeo, auras.frostSapphire);
      ring.rotation.x = Math.PI / 2 - 0.35;
      shardGroup.add(shard, ring);
      body.add(shardGroup);
      wingsOrOrbs.push(shardGroup);
    });
  } else {
    const ringGeo = getCachedGeo('glb_tw_ring', () => new THREE.TorusGeometry(1.48, 0.06, 6, 24));
    const ring1 = new THREE.Mesh(ringGeo, auras.tideHydro);
    ring1.position.y = maxY * 0.58;
    ring1.rotation.x = 0.45;
    body.add(ring1);
    wingsOrOrbs.push(ring1);

    const ring2 = new THREE.Mesh(ringGeo, auras.colossusGold);
    ring2.scale.setScalar(1.18);
    ring2.position.y = maxY * 0.58;
    ring2.rotation.y = 0.65;
    body.add(ring2);
    wingsOrOrbs.push(ring2);
  }
}

/**
 * Optionally upgrades any of the 4 Bosses cleanly when its Colab-generated `.glb`
 * exists in `public/models/`, preserving hit-flash, shadow, live vertex shader animation,
 * sub-auras, and telegraph rings.
 */
export async function tryUpgradeBossWithGlb(archetype: BossArchetypeId, rig: EnemyVisualRig): Promise<boolean> {
  const cfg = BOSS_GLB_CONFIG[archetype];
  if (!cfg || rig.isDisposed) return false;
  const gltf = await loadGlbSafe(cfg.path);
  if (!gltf || rig.isDisposed) return false;

  const model = cloneGlbScene(gltf, false);

  // Clone all materials before cel-shading & shader injection so cached glTF clones never conflict
  const clonedGlbMaterials: THREE.Material[] = [];
  model.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material) {
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => {
          const cloned = m.clone();
          clonedGlbMaterials.push(cloned);
          return cloned;
        });
      } else {
        const cloned = obj.material.clone();
        clonedGlbMaterials.push(cloned);
        obj.material = cloned;
      }
    }
  });

  // Orient Frostfang (+Z forward) since boss_frostfang.glb was exported facing -X
  if (archetype === 'frostfang') {
    model.rotation.y = Math.PI / 2;
  }

  applyAnimeCelShading(model);
  const localBox = normalizeModelToGround(model, cfg.targetHeight);
  model.updateMatrixWorld(true);

  const uniforms: BossShaderUniforms = {
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uIntensity: { value: 0 },
    uAttackPhase: { value: 0 },
  };

  const flashMats: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
  model.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    obj.updateMatrixWorld(true);
    const toNorm = obj.matrixWorld.clone();
    const fromNorm = toNorm.clone().invert();

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshToonMaterial) {
        mat.userData.baseEmissiveHex = mat.emissive.getHex();
        mat.userData.baseEmissiveIntensity = mat.emissiveIntensity;
        attachBossVertexShader(mat, archetype, uniforms, toNorm, fromNorm, localBox);
        flashMats.push(mat);
      }
    }
  });

  if (rig.isDisposed) {
    const toDispose = new Set<THREE.Material>([...clonedGlbMaterials, ...flashMats]);
    toDispose.forEach((m) => m.dispose());
    return false;
  }

  rig.bossShaderUniforms = uniforms;
  rig.isGlbUpgraded = true;

  // Hide primitive fallback children without disturbing rig.body world transforms or Elite Affix crowns
  for (const child of rig.body.children) {
    if (child.userData?.isEliteAffix === true) continue;
    child.visible = false;
  }
  const preservedEliteAuras = rig.wingsOrOrbs.filter((obj) => obj.userData?.isEliteAffix === true);
  rig.wingsOrOrbs.length = 0;
  if (rig.limbs) {
    rig.limbs.length = 0;
  }

  rig.body.add(model);
  mountBossGlbSubAuras(archetype, rig.body, rig.wingsOrOrbs, localBox);
  if (preservedEliteAuras.length > 0) {
    rig.wingsOrOrbs.push(...preservedEliteAuras);
  }

  if (flashMats.length > 0) {
    const preservedEliteMats: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
    for (const prevMat of rig.hitFlashMaterials) {
      if (prevMat.userData?.isEliteAffix === true) {
        preservedEliteMats.push(prevMat);
      } else {
        prevMat.dispose();
      }
    }
    rig.hitFlashMaterials.length = 0;
    rig.hitFlashMaterials.push(...flashMats, ...preservedEliteMats);
  }
  return true;
}

/**
 * Upgrades an enemy rig cleanly with the Mixamo-rigged FBX monster bundle
 * (`Idle.fbx`, `Standard_Run.fbx`, `Right_Hook.fbx`, `Death.fbx`), keeping its
 * feet grounded at y = 0, shadows enabled, and an independent AnimationMixer
 * state machine per enemy instance.
 */
export async function tryUpgradeEnemyWithMixamoFbx(
  rig: EnemyVisualRig,
  targetHeight = 2.75,
  basePath = '/models/monster',
  style?: MixamoMonsterStyleOptions,
): Promise<boolean> {
  if (rig.isDisposed) return false;
  const controller = await createMixamoMonsterController(targetHeight, basePath, style);
  if (!controller) return false;

  if (rig.isDisposed) {
    controller.dispose();
    return false;
  }

  // Hide procedural fallback body parts while keeping Elite Affix ornaments visible
  for (const child of rig.body.children) {
    if (child.userData?.isEliteAffix === true) continue;
    child.visible = false;
  }

  const preservedEliteAuras = rig.wingsOrOrbs.filter((obj) => obj.userData?.isEliteAffix === true);
  rig.wingsOrOrbs.length = 0;
  if (preservedEliteAuras.length > 0) {
    rig.wingsOrOrbs.push(...preservedEliteAuras);
  }
  if (rig.limbs) {
    rig.limbs.length = 0;
  }

  rig.fbxMonster = controller;
  rig.isFbxMonsterUpgraded = true;
  rig.body.add(controller.root);

  if (controller.hitFlashMaterials.length > 0) {
    const preservedEliteMats: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
    for (const prevMat of rig.hitFlashMaterials) {
      if (prevMat.userData?.isEliteAffix === true) {
        preservedEliteMats.push(prevMat);
      } else {
        prevMat.dispose();
      }
    }
    rig.hitFlashMaterials.length = 0;
    rig.hitFlashMaterials.push(...controller.hitFlashMaterials, ...preservedEliteMats);
  }

  return true;
}

/**
 * Upgrades an enemy rig cleanly with one of the rigged, animated non-humanoid `.glb`
 * monsters (`purple_wolf`, `ice_wolf`, `fire_dragon`), cloned per instance via
 * `SkeletonUtils.clone(gltf.scene)` with its own `THREE.AnimationMixer` (`Idle`,
 * `Run`, `Attack`, `Death`), shadows enabled, and feet grounded at Y = 0.
 */
export async function tryUpgradeEnemyWithAnimatedGlb(
  rig: EnemyVisualRig,
  kind: AnimatedGlbMonsterKind,
  scaleOverride?: number,
): Promise<boolean> {
  if (rig.isDisposed) return false;
  const controller = await createAnimatedGlbMonsterController(kind, scaleOverride);
  if (!controller) return false;

  if (rig.isDisposed) {
    controller.dispose();
    return false;
  }

  for (const child of rig.body.children) {
    if (child.userData?.isEliteAffix === true) continue;
    child.visible = false;
  }

  const preservedEliteAuras = rig.wingsOrOrbs.filter((obj) => obj.userData?.isEliteAffix === true);
  rig.wingsOrOrbs.length = 0;
  if (preservedEliteAuras.length > 0) {
    rig.wingsOrOrbs.push(...preservedEliteAuras);
  }
  if (rig.limbs) {
    rig.limbs.length = 0;
  }

  rig.animatedGlb = controller;
  rig.isAnimatedGlbUpgraded = true;
  rig.body.add(controller.root);

  if (controller.hitFlashMaterials.length > 0) {
    const preservedEliteMats: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
    for (const prevMat of rig.hitFlashMaterials) {
      if (prevMat.userData?.isEliteAffix === true) {
        preservedEliteMats.push(prevMat);
      } else {
        prevMat.dispose();
      }
    }
    rig.hitFlashMaterials.length = 0;
    rig.hitFlashMaterials.push(...controller.hitFlashMaterials, ...preservedEliteMats);
  }

  return true;
}


