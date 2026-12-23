import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AccessoryId, ClassId } from '../types/game';
import {
  applyAnimeCelShading,
  cloneGlbScene,
  getThreeBandToonGradient,
  normalizeModelToGround,
} from './glbAssetLoader';

export interface WeaponSetHandle {
  rightWeapon: THREE.Object3D;
  leftWeapon?: THREE.Object3D;
  usesCachedSwordGlb: boolean;
  sampleTrailSegment: (outBase: THREE.Vector3, outTip: THREE.Vector3, hand?: 'right' | 'left') => boolean;
  update?: (elapsed: number) => void;
  dispose: () => void;
}

export interface VrmAccessoryHandle {
  bone: 'chest' | 'head';
  object: THREE.Group;
  update?: (elapsed: number) => void;
  dispose: () => void;
}

type Disposable = { dispose: () => void };

function track<T extends Disposable>(disposables: Disposable[], item: T): T {
  disposables.push(item);
  return item;
}

function addSculptedMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  disposables: Disposable[],
  castShadow = true,
): THREE.Mesh {
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function createCurvedClothRibbonGeo(
  topWidth: number,
  bottomWidth: number,
  length: number,
  flareBackZ: number,
  foldCount: number,
): THREE.BufferGeometry {
  const segX = 10;
  const segY = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    const halfW = THREE.MathUtils.lerp(topWidth, bottomWidth, Math.pow(v, 0.85)) * 0.5;
    const y = -v * length;
    const flareZ = -Math.pow(v, 1.3) * flareBackZ;

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const s = u * 2 - 1;
      const x = s * halfW;
      const archZ = (1 - s * s) * (0.03 + v * 0.025);
      const pleat = Math.sin(u * Math.PI * foldCount) * 0.012 * v;
      positions.push(x, y, flareZ - archZ + pleat);
      uvs.push(u, 1 - v);
    }
  }

  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCrystalFeatherGeo(length: number, width: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(width * 0.65, length * 0.24);
  shape.lineTo(width * 0.42, length * 0.72);
  shape.lineTo(0, length);
  shape.lineTo(-width * 0.35, length * 0.62);
  shape.lineTo(-width * 0.45, length * 0.2);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.45,
    bevelSize: width * 0.12,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function applySubtleCyanSwordTint(sword: THREE.Object3D): void {
  sword.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const tint = (mat: THREE.Material) => {
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshToonMaterial) {
        mat.emissive.setHex(0x164e63);
        mat.emissiveIntensity = 0.28;
        mat.needsUpdate = true;
      }
    };
    if (Array.isArray(child.material)) {
      child.material.forEach(tint);
    } else if (child.material) {
      tint(child.material);
    }
  });
}

function buildFallbackKatana(disposables: Disposable[], auraHex: string): THREE.Group {
  const root = new THREE.Group();
  const gradientMap = getThreeBandToonGradient();

  const wrapMat = track(
    disposables,
    new THREE.MeshToonMaterial({ color: '#172554', gradientMap }),
  );
  const goldMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#eab308',
      metalness: 0.85,
      roughness: 0.22,
      emissive: new THREE.Color('#713f12'),
      emissiveIntensity: 0.2,
    }),
  );
  const steelMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.82,
      roughness: 0.2,
      emissive: new THREE.Color('#0f172a'),
      emissiveIntensity: 0.15,
    }),
  );
  const edgeMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#67e8f9',
      emissive: new THREE.Color(auraHex || '#22d3ee'),
      emissiveIntensity: 0.9,
      roughness: 0.18,
      metalness: 0.5,
    }),
  );

  // Pommel (y = 0..0.03)
  const pommel = addSculptedMesh(root, new THREE.SphereGeometry(0.02, 10, 8), goldMat, disposables);
  pommel.position.y = 0.02;

  // Hilt grip (y = 0.02..0.24)
  const grip = addSculptedMesh(root, new THREE.CylinderGeometry(0.015, 0.017, 0.22, 10), wrapMat, disposables);
  grip.position.y = 0.13;

  // Ornate tsuba guard (y = 0.25)
  const tsuba = addSculptedMesh(root, new THREE.CylinderGeometry(0.056, 0.056, 0.014, 8), goldMat, disposables);
  tsuba.position.y = 0.25;
  const collarRing = addSculptedMesh(root, new THREE.TorusGeometry(0.022, 0.006, 6, 14), edgeMat, disposables, false);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 0.262;

  // Curved katana blade spanning y = 0.25..1.12
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.012, 0);
  bladeShape.quadraticCurveTo(-0.008, 0.45, 0.014, 0.78);
  bladeShape.lineTo(0.024, 0.87);
  bladeShape.lineTo(0.003, 0.81);
  bladeShape.quadraticCurveTo(-0.022, 0.44, -0.024, 0);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.01,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  bladeGeo.translate(0, 0.25, -0.005);
  addSculptedMesh(root, bladeGeo, steelMat, disposables);

  // Glowing cyan cutting edge inlay
  const edgeShape = new THREE.Shape();
  edgeShape.moveTo(0.005, 0.02);
  edgeShape.quadraticCurveTo(0.009, 0.45, 0.026, 0.84);
  edgeShape.lineTo(0.018, 0.855);
  edgeShape.quadraticCurveTo(0.002, 0.45, -0.002, 0.02);
  edgeShape.closePath();

  const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, {
    depth: 0.006,
    bevelEnabled: false,
  });
  edgeGeo.translate(0, 0.25, -0.003);
  addSculptedMesh(root, edgeGeo, edgeMat, disposables, false);

  return root;
}

function buildAstralStarlightStaff(
  disposables: Disposable[],
  auraHex: string,
): { rightWeapon: THREE.Group; update: (elapsed: number) => void } {
  const root = new THREE.Group();
  const auraColor = new THREE.Color(auraHex || '#a855f7');

  const navyShaftMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#172554',
      metalness: 0.55,
      roughness: 0.35,
    }),
  );
  const goldMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#f5c451',
      metalness: 0.86,
      roughness: 0.2,
      emissive: new THREE.Color('#78350f'),
      emissiveIntensity: 0.24,
    }),
  );
  const crystalMat = track(
    disposables,
    new THREE.MeshPhysicalMaterial({
      color: '#c084fc',
      emissive: auraColor.clone().lerp(new THREE.Color('#38bdf8'), 0.35),
      emissiveIntensity: 0.95,
      roughness: 0.12,
      metalness: 0.25,
      transmission: 0.25,
      transparent: true,
      opacity: 0.92,
    }),
  );
  const starGemMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#67e8f9',
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 1.15,
      roughness: 0.15,
      metalness: 0.35,
    }),
  );

  // Total length 1.62m (y = 0 .. 1.62)
  // Butt end gem & ferrule (y = 0..0.06)
  const buttTip = addSculptedMesh(root, new THREE.ConeGeometry(0.018, 0.06, 8), goldMat, disposables);
  buttTip.rotation.x = Math.PI;
  buttTip.position.y = 0.03;

  // Slender navy-gold handle section (y = 0.04..0.35)
  const lowerHandle = addSculptedMesh(root, new THREE.CylinderGeometry(0.018, 0.014, 0.31, 12), navyShaftMat, disposables);
  lowerHandle.position.y = 0.195;

  for (const ringY of [0.07, 0.2, 0.34]) {
    const band = addSculptedMesh(root, new THREE.TorusGeometry(0.02, 0.005, 8, 16), goldMat, disposables);
    band.rotation.x = Math.PI / 2;
    band.position.y = ringY;
  }

  // Main slender shaft continuing to y = 1.33, with refined mid-shaft grip wrap around y = 0.72
  const mainShaft = addSculptedMesh(root, new THREE.CylinderGeometry(0.015, 0.018, 0.99, 12), navyShaftMat, disposables);
  mainShaft.position.y = 0.835;

  const gripCollar = addSculptedMesh(root, new THREE.CylinderGeometry(0.021, 0.021, 0.18, 12), goldMat, disposables);
  gripCollar.position.y = 0.72;

  const crownBase = addSculptedMesh(root, new THREE.CylinderGeometry(0.036, 0.018, 0.07, 10), goldMat, disposables);
  crownBase.position.y = 1.34;

  // Ornate golden crescent finial near y = 1.45
  const crescent = addSculptedMesh(
    root,
    new THREE.TorusGeometry(0.145, 0.014, 10, 28, Math.PI * 1.32),
    goldMat,
    disposables,
  );
  crescent.position.y = 1.46;
  crescent.rotation.z = -Math.PI * 0.16;

  // Flanking golden starlight prongs up toward y = 1.62
  [-1, 1].forEach((side) => {
    const prong = addSculptedMesh(root, new THREE.ConeGeometry(0.014, 0.12, 6), goldMat, disposables);
    prong.position.set(side * 0.135, 1.545, 0);
    prong.rotation.z = side * -0.22;
  });

  // Hovering rotating amethyst/cyan octahedron crystal core
  const crystalCore = addSculptedMesh(root, new THREE.OctahedronGeometry(0.068, 0), crystalMat, disposables, false);
  crystalCore.scale.set(0.78, 1.38, 0.78);
  crystalCore.position.y = 1.47;

  // Inner tilting astral ring + 2 orbiting starlight gems
  const astralRing = addSculptedMesh(root, new THREE.TorusGeometry(0.095, 0.006, 8, 24), starGemMat, disposables, false);
  astralRing.position.y = 1.47;
  astralRing.rotation.x = Math.PI * 0.35;

  const orbitPivot = new THREE.Group();
  orbitPivot.position.y = 1.47;
  root.add(orbitPivot);

  const gemA = addSculptedMesh(orbitPivot, new THREE.OctahedronGeometry(0.022, 0), starGemMat, disposables, false);
  const gemB = addSculptedMesh(orbitPivot, new THREE.OctahedronGeometry(0.022, 0), starGemMat, disposables, false);
  gemA.position.set(0.115, 0.02, 0);
  gemB.position.set(-0.115, -0.02, 0);

  const update = (elapsed: number) => {
    crystalCore.rotation.y = elapsed * 1.65;
    crystalCore.position.y = 1.47 + Math.sin(elapsed * 2.8) * 0.015;
    astralRing.rotation.y = -elapsed * 1.15;
    astralRing.rotation.z = Math.sin(elapsed * 1.6) * 0.25;
    orbitPivot.rotation.y = elapsed * 2.45;
    orbitPivot.rotation.z = Math.sin(elapsed * 1.4) * 0.18;
    gemA.rotation.y = elapsed * 3.0;
    gemB.rotation.y = -elapsed * 3.0;
  };

  return { rightWeapon: root, update };
}

function buildSolarValkyrieLance(
  disposables: Disposable[],
  auraHex: string,
): { rightWeapon: THREE.Group; update: (elapsed: number) => void } {
  const root = new THREE.Group();
  const auraColor = new THREE.Color(auraHex || '#fbbf24');

  const ivoryShaftMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      metalness: 0.25,
      roughness: 0.38,
    }),
  );
  const goldMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#f5b83d',
      metalness: 0.88,
      roughness: 0.18,
      emissive: new THREE.Color('#78350f'),
      emissiveIntensity: 0.22,
    }),
  );
  const ribbonMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: auraColor.clone().lerp(new THREE.Color('#f59e0b'), 0.5),
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.72,
      roughness: 0.2,
      metalness: 0.3,
    }),
  );
  const spearheadMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: new THREE.Color('#f59e0b'),
      emissiveIntensity: 0.75,
      metalness: 0.75,
      roughness: 0.16,
    }),
  );

  // Total length 2.15m (y = 0 .. 2.15)
  // Counterweight spike (y = 0..0.14)
  const tailSpike = addSculptedMesh(root, new THREE.ConeGeometry(0.022, 0.14, 6), goldMat, disposables);
  tailSpike.rotation.x = Math.PI;
  tailSpike.position.y = 0.07;

  // Ivory-gold polearm shaft (y = 0.14..1.52)
  const shaft = addSculptedMesh(root, new THREE.CylinderGeometry(0.017, 0.02, 1.38, 12), ivoryShaftMat, disposables);
  shaft.position.y = 0.83;

  // Ornate grip collars around y = 0.72..0.75
  for (const ry of [0.62, 0.72, 0.84, 1.15, 1.48]) {
    const ring = addSculptedMesh(root, new THREE.TorusGeometry(0.023, 0.0055, 8, 16), goldMat, disposables);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = ry;
  }

  // Conical golden guard collar (y = 1.50..1.65)
  const guardCollar = addSculptedMesh(root, new THREE.ConeGeometry(0.068, 0.16, 8), goldMat, disposables);
  guardCollar.position.y = 1.57;

  // Winged golden guard on both sides
  [-1, 1].forEach((side) => {
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(side * 0.135, 0.11);
    wingShape.lineTo(side * 0.11, 0.24);
    wingShape.lineTo(side * 0.035, 0.18);
    wingShape.lineTo(0, 0.09);
    wingShape.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 1,
    });
    wingGeo.translate(0, 1.52, -0.006);
    addSculptedMesh(root, wingGeo, goldMat, disposables);
  });

  // Sharp luminous spearhead (y = 1.62..2.15)
  const spearGeo = new THREE.ConeGeometry(0.056, 0.54, 4);
  spearGeo.scale(0.55, 1, 1.05);
  const spearhead = addSculptedMesh(root, spearGeo, spearheadMat, disposables);
  spearhead.position.y = 1.88;

  const coreGem = addSculptedMesh(root, new THREE.OctahedronGeometry(0.03, 0), ribbonMat, disposables, false);
  coreGem.scale.set(0.75, 1.45, 0.75);
  coreGem.position.y = 1.65;

  // Spiraling translucent gold energy ribbon wrapping y = 1.02..1.74
  const helixPts: THREE.Vector3[] = [];
  const helixSteps = 28;
  for (let i = 0; i <= helixSteps; i++) {
    const t = i / helixSteps;
    const angle = t * Math.PI * 5.2;
    const radius = THREE.MathUtils.lerp(0.032, 0.058, Math.sin(t * Math.PI));
    const y = THREE.MathUtils.lerp(1.02, 1.74, t);
    helixPts.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  const helixCurve = new THREE.CatmullRomCurve3(helixPts);
  const ribbonGeo = new THREE.TubeGeometry(helixCurve, 32, 0.007, 6, false);
  const ribbonMesh = addSculptedMesh(root, ribbonGeo, ribbonMat, disposables, false);

  const update = (elapsed: number) => {
    ribbonMesh.rotation.y = elapsed * 2.1;
    ribbonMat.emissiveIntensity = 0.78 + Math.sin(elapsed * 4.2) * 0.22;
    coreGem.rotation.y = -elapsed * 1.8;
  };

  return { rightWeapon: root, update };
}

function buildSingleShadowDagger(
  length: number,
  disposables: Disposable[],
  obsidianMat: THREE.Material,
  amethystMat: THREE.Material,
  crimsonEdgeMat: THREE.Material,
  gripMat: THREE.Material,
): THREE.Group {
  const dagger = new THREE.Group();
  const s = length / 0.62;

  // Pommel spike (y = 0..0.035*s)
  const pommel = addSculptedMesh(dagger, new THREE.ConeGeometry(0.014 * s, 0.035 * s, 6), amethystMat, disposables);
  pommel.rotation.x = Math.PI;
  pommel.position.y = 0.018 * s;

  // Ergonomic hilt (y = 0.03*s..0.15*s)
  const hilt = addSculptedMesh(
    dagger,
    new THREE.CylinderGeometry(0.013 * s, 0.015 * s, 0.12 * s, 8),
    gripMat,
    disposables,
  );
  hilt.position.y = 0.09 * s;

  // Jagged amethyst crossguard (y = 0.155*s)
  const guardWing = addSculptedMesh(
    dagger,
    new THREE.BoxGeometry(0.096 * s, 0.016 * s, 0.022 * s),
    amethystMat,
    disposables,
  );
  guardWing.position.y = 0.155 * s;

  const guardGem = addSculptedMesh(
    dagger,
    new THREE.OctahedronGeometry(0.018 * s, 0),
    crimsonEdgeMat,
    disposables,
    false,
  );
  guardGem.position.y = 0.158 * s;

  // Curved obsidian-steel blade up to y = length
  const bladeLen = 0.455 * s;
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.014 * s, 0);
  bladeShape.quadraticCurveTo(-0.026 * s, bladeLen * 0.45, -0.008 * s, bladeLen * 0.82);
  bladeShape.lineTo(0.016 * s, bladeLen);
  bladeShape.quadraticCurveTo(0.024 * s, bladeLen * 0.46, 0.014 * s, 0);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.008 * s,
    bevelEnabled: true,
    bevelThickness: 0.003 * s,
    bevelSize: 0.0025 * s,
    bevelSegments: 1,
  });
  bladeGeo.translate(0, 0.165 * s, -0.004 * s);
  addSculptedMesh(dagger, bladeGeo, obsidianMat, disposables);

  // Glowing crimson cutting edge
  const edgeShape = new THREE.Shape();
  edgeShape.moveTo(0.01 * s, 0.01 * s);
  edgeShape.quadraticCurveTo(0.028 * s, bladeLen * 0.46, 0.019 * s, bladeLen * 0.99);
  edgeShape.lineTo(0.01 * s, bladeLen * 0.95);
  edgeShape.quadraticCurveTo(0.017 * s, bladeLen * 0.46, 0.004 * s, 0.01 * s);
  edgeShape.closePath();

  const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, {
    depth: 0.005 * s,
    bevelEnabled: false,
  });
  edgeGeo.translate(0, 0.165 * s, -0.0025 * s);
  addSculptedMesh(dagger, edgeGeo, crimsonEdgeMat, disposables, false);

  return dagger;
}

function buildShadowbladeDaggers(
  disposables: Disposable[],
  auraHex: string,
): { rightWeapon: THREE.Group; leftWeapon: THREE.Group; update: (elapsed: number) => void } {
  const auraColor = new THREE.Color(auraHex || '#e11d48');

  const obsidianMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#1e1b2e',
      metalness: 0.85,
      roughness: 0.22,
    }),
  );
  const gripMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.78,
      metalness: 0.15,
    }),
  );
  const amethystMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#9333ea',
      emissive: new THREE.Color('#581c87'),
      emissiveIntensity: 0.45,
      metalness: 0.7,
      roughness: 0.22,
    }),
  );
  const crimsonEdgeMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#fb7185',
      emissive: auraColor.clone().lerp(new THREE.Color('#e11d48'), 0.65),
      emissiveIntensity: 1.05,
      roughness: 0.18,
      metalness: 0.4,
    }),
  );

  const rightWeapon = buildSingleShadowDagger(0.62, disposables, obsidianMat, amethystMat, crimsonEdgeMat, gripMat);
  const leftWeapon = buildSingleShadowDagger(0.58, disposables, obsidianMat, amethystMat, crimsonEdgeMat, gripMat);

  const update = (elapsed: number) => {
    crimsonEdgeMat.emissiveIntensity = 0.92 + Math.sin(elapsed * 4.5) * 0.24;
  };

  return { rightWeapon, leftWeapon, update };
}

interface WeaponTrailAnchors {
  baseAnchor: THREE.Object3D;
  tipAnchor: THREE.Object3D;
}

function attachWeaponTrailAnchors(
  weaponRoot: THREE.Object3D,
  baseY: number,
  tipY: number,
  tipX = 0,
): WeaponTrailAnchors {
  const baseAnchor = new THREE.Object3D();
  baseAnchor.name = 'WeaponTrailBase';
  baseAnchor.position.set(0, baseY, 0);
  weaponRoot.add(baseAnchor);

  const tipAnchor = new THREE.Object3D();
  tipAnchor.name = 'WeaponTrailTip';
  tipAnchor.position.set(tipX, tipY, 0);
  weaponRoot.add(tipAnchor);

  return { baseAnchor, tipAnchor };
}

function createTrailSampler(
  rightAnchors: WeaponTrailAnchors,
  leftAnchors?: WeaponTrailAnchors | null,
): (outBase: THREE.Vector3, outTip: THREE.Vector3, hand?: 'right' | 'left') => boolean {
  return (outBase: THREE.Vector3, outTip: THREE.Vector3, hand: 'right' | 'left' = 'right') => {
    const anchors = hand === 'left' ? leftAnchors : rightAnchors;
    if (!anchors) return false;
    anchors.baseAnchor.getWorldPosition(outBase);
    anchors.tipAnchor.getWorldPosition(outTip);
    return true;
  };
}

/**
 * Builds the class-specific 3D weapon set oriented along local +Y from y=0 to target length.
 * Preserves shared `sword.glb` GPU assets (`usesCachedSwordGlb: true`) when cloned for Bladeweaver.
 */
export function buildClassWeaponSet(
  classId: ClassId,
  swordGltf?: GLTF | null,
  auraColor?: string,
): WeaponSetHandle {
  const disposables: Disposable[] = [];
  const safeAura = auraColor || '#38bdf8';

  if (classId === 'bladeweaver') {
    if (swordGltf) {
      const clonedSword = cloneGlbScene(swordGltf, false);
      applyAnimeCelShading(clonedSword);
      applySubtleCyanSwordTint(clonedSword);
      const normBox = normalizeModelToGround(clonedSword, 1.12);
      const boxHeight = Math.max(0.4, normBox.max.y - normBox.min.y);
      const baseY = normBox.min.y + boxHeight * 0.25;
      const tipY = normBox.max.y;

      const wrapper = new THREE.Group();
      wrapper.add(clonedSword);
      const rightAnchors = attachWeaponTrailAnchors(wrapper, baseY, tipY);
      return {
        rightWeapon: wrapper,
        usesCachedSwordGlb: true,
        sampleTrailSegment: createTrailSampler(rightAnchors),
        dispose: () => {
          // Never dispose shared cached sword.glb GPU geometries, materials, or textures
        },
      };
    }

    const fallbackKatana = buildFallbackKatana(disposables, safeAura);
    const rightAnchors = attachWeaponTrailAnchors(fallbackKatana, 0.26, 1.12, 0.02);
    return {
      rightWeapon: fallbackKatana,
      usesCachedSwordGlb: false,
      sampleTrailSegment: createTrailSampler(rightAnchors),
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  if (classId === 'arcanist') {
    const staff = buildAstralStarlightStaff(disposables, safeAura);
    const rightAnchors = attachWeaponTrailAnchors(staff.rightWeapon, 1.28, 1.64);
    return {
      rightWeapon: staff.rightWeapon,
      usesCachedSwordGlb: false,
      sampleTrailSegment: createTrailSampler(rightAnchors),
      update: staff.update,
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  if (classId === 'valkyrie') {
    const lance = buildSolarValkyrieLance(disposables, safeAura);
    const rightAnchors = attachWeaponTrailAnchors(lance.rightWeapon, 1.5, 2.15);
    return {
      rightWeapon: lance.rightWeapon,
      usesCachedSwordGlb: false,
      sampleTrailSegment: createTrailSampler(rightAnchors),
      update: lance.update,
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  const daggers = buildShadowbladeDaggers(disposables, safeAura);
  const rightAnchors = attachWeaponTrailAnchors(daggers.rightWeapon, 0.14, 0.54, 0.015);
  const leftAnchors = attachWeaponTrailAnchors(daggers.leftWeapon, 0.14, 0.54, 0.015);
  return {
    rightWeapon: daggers.rightWeapon,
    leftWeapon: daggers.leftWeapon,
    usesCachedSwordGlb: false,
    sampleTrailSegment: createTrailSampler(rightAnchors, leftAnchors),
    update: daggers.update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

/**
 * Builds an animated anime accessory scaled in 1.72m character space and tagged with
 * its target VRM raw bone ('chest' or 'head'). Returns null for 'none'.
 */
export function buildVrmAccessory(
  accessory: AccessoryId,
  auraColor: string,
): VrmAccessoryHandle | null {
  if (accessory === 'none') return null;

  const disposables: Disposable[] = [];
  const safeAura = auraColor || '#38bdf8';
  const auraCol = new THREE.Color(safeAura);
  const gradientMap = getThreeBandToonGradient();

  if (accessory === 'wings') {
    const root = new THREE.Group();
    const wingMat = track(
      disposables,
      new THREE.MeshPhysicalMaterial({
        color: auraCol,
        emissive: auraCol,
        emissiveIntensity: 0.6,
        roughness: 0.18,
        metalness: 0.28,
        transparent: true,
        opacity: 0.84,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const goldMat = track(
      disposables,
      new THREE.MeshStandardMaterial({
        color: '#f5c451',
        metalness: 0.85,
        roughness: 0.22,
      }),
    );

    const wingPivots: { side: -1 | 1; pivot: THREE.Group }[] = [];
    ([-1, 1] as const).forEach((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.055, 0.17, -0.1);
      pivot.rotation.y = side * 0.38;
      root.add(pivot);

      const clasp = addSculptedMesh(pivot, new THREE.OctahedronGeometry(0.025, 0), goldMat, disposables, false);
      clasp.position.set(0, 0, 0);

      for (let f = 0; f < 4; f++) {
        const len = 0.56 - f * 0.095;
        const featherGeo = createCrystalFeatherGeo(len, 0.095 - f * 0.012, 0.01);
        const feather = addSculptedMesh(pivot, featherGeo, wingMat, disposables, false);
        feather.rotation.z = side * -(0.72 + f * 0.34);
        feather.rotation.x = -0.18 - f * 0.05;
        feather.position.set(side * 0.02, 0.03 - f * 0.04, -0.02);
      }

      wingPivots.push({ side, pivot });
    });

    return {
      bone: 'chest',
      object: root,
      update: (elapsed: number) => {
        const flutter = Math.sin(elapsed * 2.6) * 0.12;
        for (const { side, pivot } of wingPivots) {
          pivot.rotation.y = side * (0.38 + flutter);
          pivot.rotation.z = side * Math.sin(elapsed * 2.6 + 0.4) * 0.045;
        }
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  if (accessory === 'halo') {
    const root = new THREE.Group();
    const haloAnchor = new THREE.Group();
    haloAnchor.position.set(0, 0.3, -0.02);
    haloAnchor.rotation.x = Math.PI / 2 - 0.14;
    root.add(haloAnchor);

    const goldMat = track(
      disposables,
      new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: new THREE.Color('#ca8a04'),
        emissiveIntensity: 0.52,
        metalness: 0.88,
        roughness: 0.18,
      }),
    );
    const cyanAuraMat = track(
      disposables,
      new THREE.MeshStandardMaterial({
        color: '#a5f3fc',
        emissive: auraCol.clone().lerp(new THREE.Color('#38bdf8'), 0.55),
        emissiveIntensity: 1.15,
        roughness: 0.12,
        metalness: 0.45,
      }),
    );

    // Delicate orbital gold ring + glowing inner astral ring
    addSculptedMesh(haloAnchor, new THREE.TorusGeometry(0.195, 0.0055, 10, 40), goldMat, disposables, false);
    addSculptedMesh(haloAnchor, new THREE.TorusGeometry(0.145, 0.008, 10, 32), cyanAuraMat, disposables, false);

    // Signature Golden Crescent-Moon Crown perched beside the right temple
    const crescent = addSculptedMesh(
      root,
      new THREE.TorusGeometry(0.088, 0.014, 10, 28, Math.PI * 1.25),
      goldMat,
      disposables,
      false,
    );
    crescent.position.set(-0.085, 0.285, 0.03);
    crescent.rotation.set(0.18, 0.25, 0.72);
    const crescentGem = addSculptedMesh(root, new THREE.OctahedronGeometry(0.024, 0), cyanAuraMat, disposables, false);
    crescentGem.scale.set(0.75, 1.45, 0.75);
    crescentGem.position.set(-0.125, 0.34, 0.035);

    // Floating cyan crystal diamonds orbiting the halo
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const node = addSculptedMesh(haloAnchor, new THREE.OctahedronGeometry(0.017, 0), cyanAuraMat, disposables, false);
      node.scale.set(0.7, 1.5, 0.7);
      node.position.set(Math.cos(a) * 0.195, Math.sin(a) * 0.195, (i % 2 === 0 ? 1 : -1) * 0.015);
    }

    return {
      bone: 'head',
      object: root,
      update: (elapsed: number) => {
        haloAnchor.rotation.z = elapsed * 0.78;
        haloAnchor.position.y = 0.3 + Math.sin(elapsed * 2.4) * 0.012;
        crescentGem.rotation.y = elapsed * 1.6;
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  if (accessory === 'cape') {
    const root = new THREE.Group();
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.21, -0.095);
    root.add(capePivot);

    const clothMat = track(
      disposables,
      new THREE.MeshToonMaterial({
        color: '#1e293b',
        gradientMap,
        side: THREE.DoubleSide,
      }),
    );
    const goldMat = track(
      disposables,
      new THREE.MeshStandardMaterial({
        color: '#eab308',
        metalness: 0.84,
        roughness: 0.22,
      }),
    );
    const trimMat = track(
      disposables,
      new THREE.MeshStandardMaterial({
        color: safeAura,
        emissive: auraCol,
        emissiveIntensity: 0.7,
        roughness: 0.3,
        side: THREE.DoubleSide,
      }),
    );

    // Twin-tail flowing anime mantle
    ([-1, 1] as const).forEach((side) => {
      const tail = addSculptedMesh(
        capePivot,
        createCurvedClothRibbonGeo(0.17, 0.28, 0.74, 0.18, 3),
        clothMat,
        disposables,
      );
      tail.position.set(side * 0.075, 0, 0);
      tail.rotation.y = side * 0.18;
      tail.rotation.z = side * 0.06;

      const stripe = addSculptedMesh(
        capePivot,
        createCurvedClothRibbonGeo(0.025, 0.04, 0.68, 0.17, 1),
        trimMat,
        disposables,
        false,
      );
      stripe.position.set(side * 0.075, -0.01, -0.008);
      stripe.rotation.y = side * 0.18;
      stripe.rotation.z = side * 0.06;

      const clasp = addSculptedMesh(root, new THREE.SphereGeometry(0.024, 10, 8), goldMat, disposables);
      clasp.position.set(side * 0.135, 0.215, -0.02);
    });

    return {
      bone: 'chest',
      object: root,
      update: (elapsed: number) => {
        capePivot.rotation.x = 0.08 + Math.sin(elapsed * 2.3) * 0.045;
        capePivot.rotation.z = Math.sin(elapsed * 1.65) * 0.024;
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  if (accessory === 'scarf') {
    const root = new THREE.Group();
    const scarfMat = track(
      disposables,
      new THREE.MeshToonMaterial({
        color: '#be123c',
        gradientMap,
        side: THREE.DoubleSide,
      }),
    );
    const accentMat = track(
      disposables,
      new THREE.MeshStandardMaterial({
        color: safeAura,
        emissive: auraCol,
        emissiveIntensity: 0.55,
        roughness: 0.35,
        side: THREE.DoubleSide,
      }),
    );

    // Layered neck wraps around neck base relative to chest bone
    const lowerWrap = addSculptedMesh(root, new THREE.TorusGeometry(0.095, 0.032, 10, 24), scarfMat, disposables);
    lowerWrap.rotation.x = Math.PI / 2 + 0.08;
    lowerWrap.position.set(0, 0.23, 0.01);

    const upperWrap = addSculptedMesh(root, new THREE.TorusGeometry(0.082, 0.024, 10, 24), scarfMat, disposables);
    upperWrap.rotation.x = Math.PI / 2 - 0.06;
    upperWrap.position.set(0, 0.255, 0.014);

    // Trailing tails draping behind back
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0.04, 0.22, -0.09);
    root.add(tailPivot);

    const longTail = addSculptedMesh(
      tailPivot,
      createCurvedClothRibbonGeo(0.11, 0.145, 0.62, 0.16, 2),
      scarfMat,
      disposables,
    );
    longTail.rotation.z = -0.14;

    const shortTail = addSculptedMesh(
      tailPivot,
      createCurvedClothRibbonGeo(0.08, 0.1, 0.42, 0.12, 1),
      accentMat,
      disposables,
      false,
    );
    shortTail.position.set(-0.045, -0.01, -0.008);
    shortTail.rotation.z = 0.12;

    return {
      bone: 'chest',
      object: root,
      update: (elapsed: number) => {
        tailPivot.rotation.x = 0.14 + Math.sin(elapsed * 3.1) * 0.055;
        tailPivot.rotation.z = -0.08 + Math.cos(elapsed * 2.2) * 0.03;
      },
      dispose: () => disposables.forEach((d) => d.dispose()),
    };
  }

  // 'nekomimi'
  const root = new THREE.Group();
  const outerEarMat = track(
    disposables,
    new THREE.MeshToonMaterial({
      color: '#1f2937',
      gradientMap,
    }),
  );
  const innerEarMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#fda4af',
      emissive: auraCol.clone().lerp(new THREE.Color('#fb7185'), 0.65),
      emissiveIntensity: 0.4,
      roughness: 0.45,
    }),
  );
  const ringMat = track(
    disposables,
    new THREE.MeshStandardMaterial({
      color: '#facc15',
      metalness: 0.85,
      roughness: 0.2,
    }),
  );

  const earPivots: { side: -1 | 1; pivot: THREE.Group }[] = [];
  ([-1, 1] as const).forEach((side) => {
    const earPivot = new THREE.Group();
    earPivot.position.set(side * 0.092, 0.2, 0.01);
    earPivot.rotation.set(0.1, 0, side * -0.32);
    root.add(earPivot);

    const outer = addSculptedMesh(earPivot, new THREE.ConeGeometry(0.048, 0.125, 8), outerEarMat, disposables);
    outer.scale.set(0.92, 1, 0.62);
    outer.position.y = 0.045;

    const inner = addSculptedMesh(earPivot, new THREE.ConeGeometry(0.026, 0.078, 8), innerEarMat, disposables, false);
    inner.scale.set(0.85, 1, 0.42);
    inner.position.set(0, 0.038, 0.022);

    if (side === -1) {
      const ring = addSculptedMesh(earPivot, new THREE.TorusGeometry(0.012, 0.003, 6, 12), ringMat, disposables, false);
      ring.position.set(-0.034, 0.035, 0.006);
      ring.rotation.y = Math.PI / 2;
    }

    earPivots.push({ side, pivot: earPivot });
  });

  return {
    bone: 'head',
    object: root,
    update: (elapsed: number) => {
      const twitch = Math.pow(Math.max(0, Math.sin(elapsed * 1.65)), 16) * 0.12;
      for (const { side, pivot } of earPivots) {
        pivot.rotation.z = side * (-0.32 - (side === 1 ? twitch : 0));
      }
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
