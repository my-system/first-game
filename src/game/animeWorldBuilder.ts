import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOSS_ARENA_CENTER, groundHeightAt } from './combatMath';
import { getToonGradientMap } from './animeCharacterMesh';
import {
  applyAnimeCelShading,
  cloneGlbScene,
  loadGlbSafe,
  loadSeamlessTextureSafe,
  normalizeModelToGround,
} from './glbAssetLoader';

import type { TimeOfDay } from '../types/game';

export interface WorldChest {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  goldReward: number;
  xpReward: number;
  opened: boolean;
  root: THREE.Group;
  lidPivot: THREE.Group;
  beacon: THREE.Mesh;
}

export interface WorldNpc {
  id: string;
  name: string;
  title: string;
  x: number;
  y: number;
  z: number;
  root: THREE.Group;
  marker: THREE.Mesh;
}

export interface WorldAnimatedProps {
  spireCrystal: THREE.Object3D;
  spireRings: THREE.Object3D[];
  raidPortalRing: THREE.Object3D;
  petalsMesh: THREE.InstancedMesh;
  petalData: { x: number; y: number; z: number; groundY: number; speedY: number; phase: number }[];
  waterMesh: THREE.Mesh;
  cloudsMesh: THREE.InstancedMesh;
  cloudPositions: { x: number; y: number; z: number; sx: number; sy: number; sz: number; speed: number }[];
  chests: WorldChest[];
  npcElara: WorldNpc;
  skyMat: THREE.MeshBasicMaterial;
  skyTextures: Record<TimeOfDay, THREE.CanvasTexture>;
  cloudMat: THREE.MeshBasicMaterial;
}

function createAnimeGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Base bright neutral texture so vertex colors drive biome hues cleanly
  ctx.fillStyle = '#e7efe2';
  ctx.fillRect(0, 0, 512, 512);

  // Hand-painted anime stylized grass tufts & painterly strokes
  for (let i = 0; i < 650; i++) {
    const x = (i * 73.13) % 512;
    const y = (i * 191.7) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(130,155,120,0.14)';
    ctx.fillRect(x, y, 4 + (i % 7), 10 + (i % 8));
  }
  for (let i = 0; i < 160; i++) {
    const x = (i * 137.5) % 512;
    const y = (i * 263.2) % 512;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.arc(x, y, 2 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createSkyTexture(mode: TimeOfDay): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  if (mode === 'sunset') {
    grad.addColorStop(0.0, '#2a1f5d');
    grad.addColorStop(0.32, '#7c3f7a');
    grad.addColorStop(0.54, '#f472b6');
    grad.addColorStop(0.68, '#fdba74');
    grad.addColorStop(1.0, '#fde68a');
  } else if (mode === 'night') {
    grad.addColorStop(0.0, '#040814');
    grad.addColorStop(0.35, '#0c1836');
    grad.addColorStop(0.58, '#1b2d59');
    grad.addColorStop(0.74, '#2a416e');
    grad.addColorStop(1.0, '#18243f');
  } else {
    grad.addColorStop(0.0, '#1e4ea8');
    grad.addColorStop(0.32, '#4f9be8');
    grad.addColorStop(0.54, '#a6ddff');
    grad.addColorStop(0.68, '#f7ead6');
    grad.addColorStop(1.0, '#d8e9f5');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);

  if (mode === 'night') {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 48; i++) {
      const sx = (i * 19.7) % 64;
      const sy = (i * 11.3) % 130;
      ctx.globalAlpha = 0.45 + (i % 4) * 0.15;
      ctx.fillRect(sx, sy, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildAnimeOpenWorld(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): WorldAnimatedProps {
  const gradientMap = getToonGradientMap();

  // Luminous anime sky & horizon-matched fog with instant day/sunset/night textures
  const skyTextures: Record<TimeOfDay, THREE.CanvasTexture> = {
    day: createSkyTexture('day'),
    sunset: createSkyTexture('sunset'),
    night: createSkyTexture('night'),
  };
  scene.background = new THREE.Color('#c7e4f8');
  scene.fog = new THREE.FogExp2('#c7e4f8', 0.0052);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTextures.day,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(260, 24, 16), skyMat));

  // --- SCULPTED ANIME TERRAIN WITH BIOME VERTEX COLORS ---
  const terrainGeo = new THREE.PlaneGeometry(240, 240, 64, 64);
  terrainGeo.rotateX(-Math.PI / 2);

  const pos = terrainGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color('#539d4c');
  const cSakuraGrass = new THREE.Color('#66b057');
  const cPlaza = new THREE.Color('#b6aa94');
  const cRoad = new THREE.Color('#b89f78');
  const cRuins = new THREE.Color('#5b7491');
  const cCaldera = new THREE.Color('#3f3340');
  const cCliff = new THREE.Color('#4d5a6c');
  const cSand = new THREE.Color('#cbb986');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = groundHeightAt(x, z);
    pos.setY(i, y);

    const distOrigin = Math.hypot(x, z);
    const distBoss = Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z);
    const distLake = Math.hypot(x - 44, z - 36);

    tmpColor.copy(x > 4 ? cSakuraGrass : cGrass);

    // Cobblestone Sanctuary Plaza with warm stone depth
    if (distOrigin < 15.5) {
      const t = Math.max(0, Math.min(1, (15.5 - distOrigin) / 3.5));
      tmpColor.lerp(cPlaza, t);
    }

    // Curved dirt/stone trails connecting Sanctuary -> Boss Caldera & Sakura Grove & Ruins
    const northTrail = Math.abs(x - Math.sin(z * 0.09) * 3.5);
    if (z < -10 && z > -55 && northTrail < 3.6) {
      tmpColor.lerp(cRoad, (3.6 - northTrail) / 3.6);
    }
    const eastTrail = Math.abs(z - Math.sin(x * 0.08) * 3.2);
    if (x > 10 && x < 55 && eastTrail < 3.4) {
      tmpColor.lerp(cRoad, (3.4 - eastTrail) / 3.4);
    }
    const westTrail = Math.abs(z + 6 - Math.cos(x * 0.08) * 3.0);
    if (x < -10 && x > -56 && westTrail < 3.4) {
      tmpColor.lerp(cRoad, (3.4 - westTrail) / 3.4);
    }

    // Azure Crystal Ruins ground tint
    if (x < -22 && z < 15) {
      const rT = Math.min(0.65, Math.max(0, (-22 - x) / 28));
      tmpColor.lerp(cRuins, rT);
    }

    // Crimson Caldera volcanic basalt
    if (distBoss < 25) {
      const bT = Math.min(1, Math.max(0, (25 - distBoss) / 9));
      tmpColor.lerp(cCaldera, bT);
    }

    // Sandy lake shore
    if (distLake < 22) {
      const lT = Math.min(0.9, Math.max(0, (22 - distLake) / 8));
      tmpColor.lerp(cSand, lT);
    }

    // Outer mountain cliff rock
    if (distOrigin > 86) {
      const cT = Math.min(1, (distOrigin - 86) / 14);
      tmpColor.lerp(cCliff, cT);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const groundTex = createAnimeGroundTexture(Math.min(4, renderer.capabilities.getMaxAnisotropy()));
  // MeshLambertMaterial avoids expensive full-screen PBR/IBL per ground pixel while keeping crisp anime lighting & shadows
  const terrainMat = new THREE.MeshLambertMaterial({
    map: groundTex,
    vertexColors: true,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  void loadSeamlessTextureSafe(
    '/textures/grass_meadow_seamless.png',
    24,
    24,
    Math.min(4, renderer.capabilities.getMaxAnisotropy()),
  ).then((tex) => {
    if (!tex) return;
    terrainMat.map = tex;
    terrainMat.needsUpdate = true;
  });

  // Ornamental inlaid golden-stone Sanctuary Plaza rings (offset +0.025 on Y to prevent Z-fighting)
  const plazaRingMat = new THREE.MeshBasicMaterial({
    color: '#9b8765',
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  [6.8, 12.8].forEach((r) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.25, r, 40), plazaRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.025, 0);
    scene.add(ring);
  });

  // --- SUNLIT LAKE WATER PLANE (offset cleanly in lake basin) ---
  const waterGeo = new THREE.CircleGeometry(19.5, 28);
  const waterMat = new THREE.MeshLambertMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.28,
    transparent: true,
    opacity: 0.84,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(44, -0.72, 36);
  scene.add(waterMesh);

  // --- HERO LANDMARKS: AETHER SPIRE, TORII GATE, RAID PORTAL & GUILD SHRINE ---
  // Merge static landmark parts by material so 34 static architectural meshes render in just 4 draw calls!
  const stoneMat = new THREE.MeshToonMaterial({ color: '#e6dfd3', gradientMap });
  const trimGoldMat = new THREE.MeshStandardMaterial({ color: '#e6b85c', roughness: 0.24, metalness: 0.85 });
  const crimsonWoodMat = new THREE.MeshToonMaterial({ color: '#c83e3b', gradientMap });
  const darkRoofMat = new THREE.MeshToonMaterial({ color: '#1e293b', gradientMap });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0ea5e9',
    emissiveIntensity: 0.55,
    roughness: 0.14,
    metalness: 0.25,
  });

  const stoneGeos: THREE.BufferGeometry[] = [];
  const goldGeos: THREE.BufferGeometry[] = [];
  const woodGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];

  const pushBaked = (
    bucket: THREE.BufferGeometry[],
    rawGeo: THREE.BufferGeometry,
    px: number,
    py: number,
    pz: number,
    ry = 0,
  ) => {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    if (ry !== 0) g.rotateY(ry);
    g.translate(px, py, pz);
    // Keep only position + normal so mergeGeometries never mismatches attributes
    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', g.getAttribute('position'));
    clean.setAttribute('normal', g.getAttribute('normal'));
    bucket.push(clean);
    rawGeo.dispose();
    if (g !== rawGeo) g.dispose();
  };

  // Landmark 1: Aether Spire at (0, spireY, -9)
  const spireY = groundHeightAt(0, -9);
  [
    [4.4, 0.45, 0.22],
    [3.2, 0.5, 0.7],
    [2.1, 0.55, 1.2],
  ].forEach(([r, h, y]) => {
    pushBaked(stoneGeos, new THREE.CylinderGeometry(r * 0.92, r, h, 8), 0, spireY + y, -9);
  });
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const ox = Math.cos(angle) * 3.1;
    const oz = -9 + Math.sin(angle) * 3.1;
    pushBaked(stoneGeos, new THREE.CylinderGeometry(0.28, 0.42, 6.2, 6), ox, spireY + 3.1, oz);
    pushBaked(goldGeos, new THREE.OctahedronGeometry(0.36, 0), ox, spireY + 6.5, oz);
  }

  // Animated Spire Crystal & Halo Rings
  const spireAnimGroup = new THREE.Group();
  spireAnimGroup.position.set(0, spireY, -9);
  const spireCrystal = new THREE.Group();
  spireCrystal.position.y = 6.4;
  const upperCone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 4.2, 6), crystalMat);
  upperCone.position.y = 2.1;
  const lowerCone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.5, 6), crystalMat);
  lowerCone.rotation.x = Math.PI;
  lowerCone.position.y = -1.25;
  spireCrystal.add(upperCone, lowerCone);
  spireAnimGroup.add(spireCrystal);

  const spireRings: THREE.Object3D[] = [];
  [2.1, 2.75].forEach((radius, idx) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.08, 8, 24), trimGoldMat);
    ring.position.y = 6.2 + idx * 0.8;
    ring.rotation.x = Math.PI / 2 + (idx === 0 ? 0.28 : -0.25);
    spireAnimGroup.add(ring);
    spireRings.push(ring);
  });
  scene.add(spireAnimGroup);

  // Landmark 2: Anime Torii Sanctuary Gate at (0, gateY, -21)
  const gateY = groundHeightAt(0, -21);
  [-3.2, 3.2].forEach((px) => {
    pushBaked(woodGeos, new THREE.CylinderGeometry(0.34, 0.42, 7.2, 8), px, gateY + 3.6, -21);
    pushBaked(roofGeos, new THREE.CylinderGeometry(0.55, 0.62, 0.8, 8), px, gateY + 0.4, -21);
  });
  pushBaked(woodGeos, new THREE.BoxGeometry(8.4, 0.45, 0.45), 0, gateY + 5.6, -21);
  pushBaked(roofGeos, new THREE.BoxGeometry(10.2, 0.55, 0.72), 0, gateY + 7.1, -21);
  pushBaked(goldGeos, new THREE.BoxGeometry(1.1, 1.35, 0.16), 0, gateY + 6.25, -21);

  // Landmark 3: Co-op Raid Portal at (12.5, portalY, 2)
  const portalY = groundHeightAt(12.5, 2);
  pushBaked(stoneGeos, new THREE.CylinderGeometry(2.3, 2.7, 0.45, 10), 12.5, portalY + 0.22, 2);
  const raidPortalRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.1, 0.18, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#a855f7' }),
  );
  raidPortalRing.position.set(12.5, portalY + 2.65, 2);
  raidPortalRing.rotation.y = -0.5;
  scene.add(raidPortalRing);

  // Landmark 3b: Guild Shrine at (-12.5, shrineY, 2)
  const shrineY = groundHeightAt(-12.5, 2);
  const sCos = Math.cos(0.5);
  const sSin = Math.sin(0.5);
  pushBaked(stoneGeos, new THREE.BoxGeometry(4.2, 0.55, 3.2), -12.5, shrineY + 0.275, 2, 0.5);
  pushBaked(roofGeos, new THREE.ConeGeometry(3.5, 1.8, 4), -12.5, shrineY + 4.55, 2, 0.5 + Math.PI / 4);
  [
    [-1.6, -1.1],
    [1.6, -1.1],
    [-1.6, 1.1],
    [1.6, 1.1],
  ].forEach(([cx, cz]) => {
    const wx = -12.5 + cx * sCos + cz * sSin;
    const wz = 2 - cx * sSin + cz * sCos;
    pushBaked(woodGeos, new THREE.CylinderGeometry(0.16, 0.18, 3.4, 7), wx, shrineY + 2.1, wz);
  });
  pushBaked(goldGeos, new THREE.BoxGeometry(1.6, 1.9, 0.12), -12.5, shrineY + 2.35, 2, 0.5);

  // Add merged static architecture meshes (4 total draw calls!)
  const addMerged = (bucket: THREE.BufferGeometry[], mat: THREE.Material) => {
    const merged = mergeGeometries(bucket, false);
    bucket.forEach((g) => g.dispose());
    if (merged) {
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  };
  addMerged(stoneGeos, stoneMat);
  addMerged(goldGeos, trimGoldMat);
  addMerged(woodGeos, crimsonWoodMat);
  addMerged(roofGeos, darkRoofMat);

  // --- HERO LANDMARK 4: CRIMSON CALDERA BOSS ARENA MONOLITHS (InstancedMesh -> 2 draw calls) ---
  const basaltMat = new THREE.MeshToonMaterial({ color: '#37303d', gradientMap });
  const emberMat = new THREE.MeshBasicMaterial({ color: '#f97316' });
  const monoPositions: { mx: number; my: number; mz: number; angle: number; hScale: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    if (Math.sin(angle) > 0.78) continue;
    const mx = BOSS_ARENA_CENTER.x + Math.cos(angle) * 19.5;
    const mz = BOSS_ARENA_CENTER.z + Math.sin(angle) * 19.5;
    monoPositions.push({ mx, my: groundHeightAt(mx, mz), mz, angle, hScale: 1 + (i % 3) * 0.22 });
  }
  const instDummy = new THREE.Object3D();
  const monoRockGeo = new THREE.ConeGeometry(2.1, 9.5, 6);
  monoRockGeo.translate(0, 4.4, 0);
  const monoRocks = new THREE.InstancedMesh(monoRockGeo, basaltMat, monoPositions.length);
  const monoFissureGeo = new THREE.BoxGeometry(0.28, 4.2, 0.6);
  monoFissureGeo.translate(-1.1, 3.2, 0);
  const monoFissures = new THREE.InstancedMesh(monoFissureGeo, emberMat, monoPositions.length);
  monoPositions.forEach((m, idx) => {
    instDummy.position.set(m.mx, m.my, m.mz);
    instDummy.rotation.set(0, -m.angle, 0);
    instDummy.scale.set(1, m.hScale, 1);
    instDummy.updateMatrix();
    monoRocks.setMatrixAt(idx, instDummy.matrix);
    instDummy.scale.set(1, 1, 1);
    instDummy.updateMatrix();
    monoFissures.setMatrixAt(idx, instDummy.matrix);
  });
  monoRocks.computeBoundingSphere();
  monoFissures.computeBoundingSphere();
  scene.add(monoRocks, monoFissures);

  // --- HERO LANDMARK 5: AZURE CRYSTAL RUINS PILLARS (InstancedMesh -> 2 draw calls) ---
  const ruinCoords = [
    [-34, -18],
    [-46, -28],
    [-38, -40],
    [-54, -12],
    [-28, 22],
  ];
  const ruinColGeo = new THREE.CylinderGeometry(0.55, 0.72, 5.2, 7);
  ruinColGeo.translate(0, 2.6, 0);
  const ruinCols = new THREE.InstancedMesh(ruinColGeo, stoneMat, ruinCoords.length);
  const ruinShardGeo = new THREE.OctahedronGeometry(0.95, 0);
  ruinShardGeo.scale(0.7, 1.8, 0.7);
  ruinShardGeo.translate(0.8, 1.5, 0.4);
  const ruinShards = new THREE.InstancedMesh(ruinShardGeo, crystalMat, ruinCoords.length);
  ruinCoords.forEach(([rx, rz], idx) => {
    const ry = groundHeightAt(rx, rz);
    instDummy.position.set(rx, ry, rz);
    instDummy.rotation.set(0, idx * 0.6, 0);
    instDummy.scale.set(1, 1 + (idx % 3) * 0.25, 1);
    instDummy.updateMatrix();
    ruinCols.setMatrixAt(idx, instDummy.matrix);
    instDummy.scale.set(1, 1, 1);
    instDummy.updateMatrix();
    ruinShards.setMatrixAt(idx, instDummy.matrix);
  });
  ruinCols.computeBoundingSphere();
  ruinShards.computeBoundingSphere();
  scene.add(ruinCols, ruinShards);

  // --- INSTANCED ANIME SAKURA & PINE TREES (Composite 2-Mesh InstancedMesh with color/scale variation) ---
  const sakuraTreePositions: { x: number; z: number; scale: number; rot: number }[] = [];
  const pineTreePositions: { x: number; z: number; scale: number; rot: number }[] = [];

  for (let i = 0; i < 150; i++) {
    const angle = i * 2.39996; // Golden angle distribution
    const radius = 21 + ((i * 37.7) % 66);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    // Keep trails, boss caldera, and lake water clear
    if (Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z) < 23) continue;
    if (Math.hypot(x - 44, z - 36) < 20) continue;
    if (z < -10 && z > -56 && Math.abs(x - Math.sin(z * 0.09) * 3.5) < 5.5) continue;

    const scale = 0.85 + ((i * 19) % 30) / 100;
    const rot = (i * 1.37) % (Math.PI * 2);
    if (x > -6 && z < 35) {
      sakuraTreePositions.push({ x, z, scale, rot });
    } else {
      pineTreePositions.push({ x, z, scale, rot });
    }
  }

  const dummy = new THREE.Object3D();
  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.44, 3.6, 8);
  trunkGeo.translate(0, 1.8, 0);
  const trunkMat = new THREE.MeshToonMaterial({ color: '#6b4c3b', gradientMap });

  // Sakura trees
  const sakuraCount = sakuraTreePositions.length;
  const sakuraTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, sakuraCount);
  const sakuraCrownGeo = new THREE.IcosahedronGeometry(2.3, 1);
  sakuraCrownGeo.scale(1.18, 0.78, 1.15);
  sakuraCrownGeo.translate(0, 4.3, 0);
  const sakuraCrownMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap });
  const sakuraCrowns = new THREE.InstancedMesh(sakuraCrownGeo, sakuraCrownMat, sakuraCount);
  const sakuraColors = [new THREE.Color('#fda4af'), new THREE.Color('#f9a8d4'), new THREE.Color('#fbcfe8')];

  sakuraTreePositions.forEach((p, idx) => {
    const y = groundHeightAt(p.x, p.z);
    dummy.position.set(p.x, y - 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    sakuraTrunks.setMatrixAt(idx, dummy.matrix);
    sakuraCrowns.setMatrixAt(idx, dummy.matrix);
    sakuraCrowns.setColorAt(idx, sakuraColors[idx % sakuraColors.length]);
  });
  // Skip shadow casting on 100+ distant instanced trees to eliminate heavy dynamic shadow-map pass overhead
  sakuraTrunks.computeBoundingSphere();
  sakuraCrowns.computeBoundingSphere();
  scene.add(sakuraTrunks, sakuraCrowns);

  // Pine / highland emerald trees
  const pineCount = pineTreePositions.length;
  const pineTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pineCount);
  const pineCrownGeo = new THREE.ConeGeometry(2.0, 5.2, 7);
  pineCrownGeo.translate(0, 4.6, 0);
  const pineCrownMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap });
  const pineCrowns = new THREE.InstancedMesh(pineCrownGeo, pineCrownMat, pineCount);
  const pineColors = [new THREE.Color('#3b8a5a'), new THREE.Color('#4aa366'), new THREE.Color('#2d744d')];

  pineTreePositions.forEach((p, idx) => {
    const y = groundHeightAt(p.x, p.z);
    dummy.position.set(p.x, y - 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    pineTrunks.setMatrixAt(idx, dummy.matrix);
    pineCrowns.setMatrixAt(idx, dummy.matrix);
    pineCrowns.setColorAt(idx, pineColors[idx % pineColors.length]);
  });
  pineTrunks.computeBoundingSphere();
  pineCrowns.computeBoundingSphere();
  scene.add(pineTrunks, pineCrowns);

  // --- INSTANCED BOULDERS & PERIMETER CLIFF ROCKS ---
  const rockGeo = new THREE.DodecahedronGeometry(1.5, 0);
  const rockMat = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap });
  const rockCount = 65;
  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const rockPalette = [new THREE.Color('#7f8ea3'), new THREE.Color('#6c7a8e'), new THREE.Color('#8c98a8')];
  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2;
    const isRim = i < 36;
    const rad = isRim ? 92 + (i % 4) * 3 : 24 + ((i * 23) % 58);
    const rx = Math.cos(angle) * rad;
    const rz = Math.sin(angle) * rad;
    const ry = groundHeightAt(rx, rz);
    dummy.position.set(rx, ry + (isRim ? 2.2 : 0.4), rz);
    dummy.rotation.set(i * 0.4, i * 0.9, 0);
    const s = isRim ? 3.4 + (i % 3) * 1.1 : 0.7 + (i % 4) * 0.35;
    dummy.scale.set(s * 1.2, s * 0.85, s);
    dummy.updateMatrix();
    rocksMesh.setMatrixAt(i, dummy.matrix);
    rocksMesh.setColorAt(i, rockPalette[i % rockPalette.length]);
  }
  rocksMesh.computeBoundingSphere();
  scene.add(rocksMesh);

  // --- DRIFTING ANIME SAKURA PETALS (InstancedMesh with cached groundY) ---
  const petalCount = 42;
  const petalGeo = new THREE.PlaneGeometry(0.22, 0.14);
  const petalMat = new THREE.MeshBasicMaterial({
    color: '#fbcfe8',
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
  });
  const petalsMesh = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  petalsMesh.frustumCulled = false;
  const petalData: WorldAnimatedProps['petalData'] = [];
  for (let i = 0; i < petalCount; i++) {
    const x = -28 + Math.random() * 84;
    const z = -42 + Math.random() * 72;
    const groundY = groundHeightAt(x, z);
    const y = groundY + 1.5 + Math.random() * 9;
    petalData.push({
      x,
      y,
      z,
      groundY,
      speedY: 0.5 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
    });
  }
  scene.add(petalsMesh);

  // --- STYLIZED ANIME SKY CLOUDS (InstancedMesh) ---
  const cloudCount = 22;
  const cloudGeo = new THREE.IcosahedronGeometry(5.5, 1);
  const cloudMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.85,
    fog: false,
  });
  const cloudsMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudsMesh.frustumCulled = false;
  const cloudPositions: WorldAnimatedProps['cloudPositions'] = [];
  for (let i = 0; i < cloudCount; i++) {
    const ang = (i / cloudCount) * Math.PI * 2;
    const dist = 65 + (i % 5) * 28;
    cloudPositions.push({
      x: Math.cos(ang) * dist,
      y: 44 + (i % 4) * 8,
      z: Math.sin(ang) * dist,
      sx: 2.2 + (i % 3) * 0.8,
      sy: 0.65 + (i % 2) * 0.25,
      sz: 1.4 + (i % 3) * 0.4,
      speed: 0.45 + (i % 3) * 0.25,
    });
  }
  scene.add(cloudsMesh);

  // --- INTERACTIVE 3D AETHER TREASURE CHESTS (6 Open-World Exploration Rewards!) ---
  const chestWoodMat = new THREE.MeshToonMaterial({ color: '#6d3b26', gradientMap });
  const chestGoldMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.25, metalness: 0.8 });
  const chestBeaconMat = new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.92 });
  const chestBaseGeo = new THREE.BoxGeometry(1.15, 0.65, 0.78);
  const chestLidGeo = new THREE.BoxGeometry(1.2, 0.34, 0.82);
  const chestLockGeo = new THREE.BoxGeometry(0.22, 0.28, 0.14);
  const chestBeaconGeo = new THREE.OctahedronGeometry(0.24, 0);

  const chestSpawns = [
    { id: 'chest_plaza_east', label: 'Peti Bekal Alun-Alun', x: 9.5, z: 7.2, gold: 110, xp: 60 },
    { id: 'chest_sakura', label: 'Peti Hutan Sakura', x: 32, z: -26, gold: 160, xp: 95 },
    { id: 'chest_lake', label: 'Peti Tepi Danau Cahaya', x: 31, z: 27, gold: 185, xp: 110 },
    { id: 'chest_ruins', label: 'Peti Reruntuhan Kristal', x: -35, z: -20, gold: 230, xp: 140 },
    { id: 'chest_north_gate', label: 'Peti Gerbang Torii', x: -11, z: -28, gold: 150, xp: 85 },
    { id: 'chest_caldera', label: 'Peti Kawah Naga', x: 16, z: -56, gold: 320, xp: 190 },
  ];

  const chests: WorldChest[] = chestSpawns.map((c) => {
    const cy = groundHeightAt(c.x, c.z);
    const root = new THREE.Group();
    root.position.set(c.x, cy, c.z);

    const base = new THREE.Mesh(chestBaseGeo, chestWoodMat);
    base.position.y = 0.325;
    root.add(base);

    const lock = new THREE.Mesh(chestLockGeo, chestGoldMat);
    lock.position.set(0, 0.56, 0.42);
    root.add(lock);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.65, -0.38);
    const lid = new THREE.Mesh(chestLidGeo, chestGoldMat);
    lid.position.set(0, 0.16, 0.38);
    lidPivot.add(lid);
    root.add(lidPivot);

    const beacon = new THREE.Mesh(chestBeaconGeo, chestBeaconMat);
    beacon.position.set(0, 1.55, 0);
    root.add(beacon);

    scene.add(root);
    return {
      id: c.id,
      label: c.label,
      x: c.x,
      y: cy,
      z: c.z,
      goldReward: c.gold,
      xpReward: c.xp,
      opened: false,
      root,
      lidPivot,
      beacon,
    };
  });

  // --- NPC MASTER ELARA (Sanctuary Blacksmith & Quest Guide at (-6.5, y, -3.5)) ---
  const elaraX = -6.5;
  const elaraZ = -3.5;
  const elaraY = groundHeightAt(elaraX, elaraZ);
  const elaraRoot = new THREE.Group();
  elaraRoot.position.set(elaraX, elaraY, elaraZ);
  elaraRoot.rotation.y = 0.65;

  const elaraRobeMat = new THREE.MeshToonMaterial({ color: '#9f1239', gradientMap });
  const elaraSkinMat = new THREE.MeshToonMaterial({ color: '#fde0c8', gradientMap });
  const elaraHairMat = new THREE.MeshToonMaterial({ color: '#f59e0b', gradientMap });

  const eBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 1.15, 10), elaraRobeMat);
  eBody.position.y = 0.62;
  const eHead = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), elaraSkinMat);
  eHead.position.y = 1.44;
  const eHair = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), elaraHairMat);
  eHair.position.set(0, 1.49, -0.02);
  // Small glowing forge anvil beside Master Elara
  const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, 0.46), darkRoofMat);
  anvil.position.set(0.95, 0.28, 0.2);
  const anvilGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: '#fb923c' }));
  anvilGlow.position.set(0.95, 0.8, 0.2);
  // Floating golden NPC quest/forge diamond marker
  const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), chestBeaconMat);
  marker.position.set(0, 2.25, 0);

  elaraRoot.add(eBody, eHead, eHair, anvil, anvilGlow, marker);
  scene.add(elaraRoot);

  const npcElara: WorldNpc = {
    id: 'npc_elara',
    name: 'Master Elara',
    title: 'Bengkel Tempa & Misi',
    x: elaraX,
    y: elaraY,
    z: elaraZ,
    root: elaraRoot,
    marker,
  };

  // Optional GLB environment upgrade: seamlessly replaces primitive trees, rocks, and ruin pillars when .glb files exist
  void Promise.all([
    loadGlbSafe('/models/aetheria_tree.glb'),
    loadGlbSafe('/models/aetheria_rock.glb'),
    loadGlbSafe('/models/aetheria_ruin_pillar.glb'),
  ]).then(([treeGltf, rockGltf, pillarGltf]) => {
    if (treeGltf) {
      sakuraTrunks.visible = false;
      sakuraCrowns.visible = false;
      pineTrunks.visible = false;
      pineCrowns.visible = false;
      const baseTree = cloneGlbScene(treeGltf, false);
      applyAnimeCelShading(baseTree);
      normalizeModelToGround(baseTree, 6.5);
      const treeGroup = new THREE.Group();
      for (const t of [...sakuraTreePositions, ...pineTreePositions]) {
        const clone = baseTree.clone(true);
        clone.position.set(t.x, groundHeightAt(t.x, t.z), t.z);
        clone.rotation.y = t.rot;
        clone.scale.multiplyScalar(t.scale);
        treeGroup.add(clone);
      }
      scene.add(treeGroup);
    }

    if (rockGltf) {
      monoRocks.visible = false;
      const baseRock = cloneGlbScene(rockGltf, false);
      applyAnimeCelShading(baseRock);
      normalizeModelToGround(baseRock, 5.5);
      const rockGroup = new THREE.Group();
      for (const m of monoPositions) {
        const clone = baseRock.clone(true);
        clone.position.set(m.mx, groundHeightAt(m.mx, m.mz), m.mz);
        clone.rotation.y = m.angle;
        clone.scale.multiplyScalar(m.hScale);
        rockGroup.add(clone);
      }
      scene.add(rockGroup);
    }

    if (pillarGltf) {
      const basePillar = cloneGlbScene(pillarGltf, false);
      applyAnimeCelShading(basePillar);
      normalizeModelToGround(basePillar, 6.0);
      const pillarGroup = new THREE.Group();
      for (const [px, pz, pScale] of [
        [-22, -16, 1.0],
        [-28, -11, 1.15],
        [-19, -24, 0.9],
        [24, 18, 1.05],
        [30, 12, 0.95],
      ] as const) {
        const clone = basePillar.clone(true);
        clone.position.set(px, groundHeightAt(px, pz), pz);
        clone.scale.multiplyScalar(pScale);
        pillarGroup.add(clone);
      }
      scene.add(pillarGroup);
    }
  });

  return {
    spireCrystal,
    spireRings,
    raidPortalRing,
    petalsMesh,
    petalData,
    waterMesh,
    cloudsMesh,
    cloudPositions,
    chests,
    npcElara,
    skyMat,
    skyTextures,
    cloudMat,
  };
}
