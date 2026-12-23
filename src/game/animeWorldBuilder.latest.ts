import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ABYSSAL_RIFT_CENTER,
  BOSS_ARENA_CENTER,
  groundHeightAt,
  LAKE_BOSS_CENTER,
  RUINS_BOSS_CENTER,
  SAKURA_BOSS_CENTER,
  terrainHeightAt,
  TUNDRA_CENTER,
  WAYPOINT_DEFINITIONS,
  WORLD_PLAYABLE_RADIUS,
} from './combatMath';
import { getToonGradientMap } from './animeCharacterMesh';
import {
  applyAnimeCelShading,
  cloneGlbScene,
  loadGlbSafe,
  loadSeamlessTextureSafe,
  normalizeModelToGround,
} from './glbAssetLoader';
import { attachVrmNpc, type VrmNpcHandle } from './vrmCharacterRig';

import { DEFAULT_APPEARANCE, type CharacterAppearance, type TimeOfDay } from '../types/game';

export interface WorldChest {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  goldReward: number;
  xpReward: number;
  opened: boolean;
  locked?: boolean;
  guardPackCenter?: { x: number; z: number; radius: number };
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

export interface WorldWaypointNode {
  id: string;
  name: string;
  zoneId: string;
  x: number;
  y: number;
  z: number;
  unlocked: boolean;
  root: THREE.Group;
  crystal: THREE.Mesh;
  ring: THREE.Mesh;
}

export interface WorldUpdraftCurrent {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  boostVy: number;
  root: THREE.Group;
}

export interface WorldAbyssalRift {
  x: number;
  y: number;
  z: number;
  radius: number;
  root: THREE.Group;
  portalRing: THREE.Object3D;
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
  windUniform: { value: number };
  embersMesh: THREE.InstancedMesh;
  emberData: { x: number; y: number; z: number; baseY: number; speedY: number; phase: number }[];
  cameraObstacles: { x: number; z: number; radius: number; height: number }[];
  waypoints: WorldWaypointNode[];
  updrafts: WorldUpdraftCurrent[];
  abyssalRift: WorldAbyssalRift;
  setWaypointUnlocked: (waypointId: string, unlocked: boolean) => void;
  setChestLocked: (chestId: string, locked: boolean) => void;
  updateWorldExtras: (dt: number, elapsed: number) => void;
  disposeWorldExtras: () => void;
}

function toCleanNonIndexed(rawGeo: THREE.BufferGeometry, keepUv = false, keepColor = false): THREE.BufferGeometry {
  const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
  const clean = new THREE.BufferGeometry();
  clean.setAttribute('position', g.getAttribute('position'));
  if (g.getAttribute('normal')) {
    clean.setAttribute('normal', g.getAttribute('normal'));
  } else {
    clean.computeVertexNormals();
  }
  if (keepUv && g.getAttribute('uv')) {
    clean.setAttribute('uv', g.getAttribute('uv'));
  }
  if (keepColor && g.getAttribute('color')) {
    clean.setAttribute('color', g.getAttribute('color'));
  }
  rawGeo.dispose();
  if (g !== rawGeo) g.dispose();
  return clean;
}

function createAnimeGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Base bright neutral texture so vertex colors drive all 6 biome hues cleanly
  ctx.fillStyle = '#e7efe2';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle warm soil & painterly moss patches
  for (let i = 0; i < 95; i++) {
    const x = (i * 113.7) % 512;
    const y = (i * 179.3) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(148,163,118,0.12)' : 'rgba(214,204,178,0.11)';
    ctx.beginPath();
    ctx.arc(x, y, 10 + (i % 14), 0, Math.PI * 2);
    ctx.fill();
  }

  // Hand-painted anime stylized grass blade tufts
  for (let i = 0; i < 720; i++) {
    const x = (i * 73.13) % 512;
    const y = (i * 191.7) % 512;
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(255,255,255,0.20)'
        : i % 2 === 0
          ? 'rgba(115,148,106,0.18)'
          : 'rgba(160,185,140,0.15)';
    ctx.fillRect(x, y, 3 + (i % 4), 9 + (i % 9));
  }

  // Pebble speckles & soft meadow flower dots
  for (let i = 0; i < 180; i++) {
    const x = (i * 137.5) % 512;
    const y = (i * 263.2) % 512;
    ctx.fillStyle = i % 5 === 0 ? 'rgba(254,240,138,0.25)' : 'rgba(255,255,255,0.24)';
    ctx.beginPath();
    ctx.arc(x, y, 1.8 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(56, 56);
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  return tex;
}

function createSkyTexture(mode: TimeOfDay): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (mode === 'sunset') {
    grad.addColorStop(0.0, '#1d1546');
    grad.addColorStop(0.22, '#5a2c70');
    grad.addColorStop(0.39, '#c74d84');
    grad.addColorStop(0.49, '#fb923c');
    grad.addColorStop(0.56, '#fde68a');
    grad.addColorStop(1.0, '#f7b58d');
  } else if (mode === 'night') {
    grad.addColorStop(0.0, '#030712');
    grad.addColorStop(0.22, '#0a1738');
    grad.addColorStop(0.4, '#162d5b');
    grad.addColorStop(0.52, '#244172');
    grad.addColorStop(0.68, '#192949');
    grad.addColorStop(1.0, '#13213d');
  } else {
    grad.addColorStop(0.0, '#13429d');
    grad.addColorStop(0.22, '#2c7de6');
    grad.addColorStop(0.39, '#73c6ff');
    grad.addColorStop(0.49, '#daf2ff');
    grad.addColorStop(0.56, '#f6ead9');
    grad.addColorStop(1.0, '#c7e4f8');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const drawWrapped = (fn: (offsetX: number) => void) => {
    fn(-w);
    fn(0);
    fn(w);
  };

  if (mode === 'day') {
    drawWrapped((ox) => {
      const sunBloom = ctx.createRadialGradient(178 + ox, 232, 4, 178 + ox, 232, 86);
      sunBloom.addColorStop(0, 'rgba(255, 252, 232, 0.72)');
      sunBloom.addColorStop(0.45, 'rgba(219, 244, 255, 0.34)');
      sunBloom.addColorStop(1, 'rgba(219, 244, 255, 0)');
      ctx.fillStyle = sunBloom;
      ctx.fillRect(ox, 120, w, 200);
    });

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
    for (let i = 0; i < 6; i++) {
      const bx = (i * 44 + 12) % w;
      const by = 92 + (i % 3) * 26;
      ctx.lineWidth = 2.2 + (i % 2) * 1.4;
      drawWrapped((ox) => {
        ctx.beginPath();
        ctx.moveTo(bx + ox, by);
        ctx.quadraticCurveTo(bx + ox + 28, by - 9, bx + ox + 64, by + 3);
        ctx.stroke();
      });
    }

    const cumulusBanks = [
      { cx: 28, baseY: 254, peak: 52, width: 58 },
      { cx: 92, baseY: 255, peak: 68, width: 72 },
      { cx: 162, baseY: 254, peak: 44, width: 54 },
      { cx: 218, baseY: 255, peak: 62, width: 64 },
    ];
    cumulusBanks.forEach((bank, idx) => {
      drawWrapped((ox) => {
        const bx = bank.cx + ox;
        ctx.fillStyle = 'rgba(154, 189, 234, 0.62)';
        for (let p = 0; p < 5; p++) {
          const px = bx + (p - 2) * (bank.width * 0.24);
          const py = bank.baseY - 10 - Math.sin((p / 4) * Math.PI) * (bank.peak * 0.48);
          const pr = 14 + ((p + idx) % 3) * 5;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(235, 246, 255, 0.88)';
        for (let p = 0; p < 6; p++) {
          const px = bx + (p - 2.5) * (bank.width * 0.2);
          const py = bank.baseY - 16 - Math.sin((p / 5) * Math.PI) * (bank.peak * 0.78);
          const pr = 12 + ((p * 2 + idx) % 4) * 3.5;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
        for (let p = 0; p < 5; p++) {
          const px = bx + (p - 2) * (bank.width * 0.19);
          const py = bank.baseY - 22 - Math.sin((p / 4) * Math.PI) * bank.peak;
          const pr = 9 + ((p + idx) % 3) * 3.2;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    });

    const hazeGrad = ctx.createLinearGradient(0, 232, 0, 266);
    hazeGrad.addColorStop(0, 'rgba(246, 234, 217, 0)');
    hazeGrad.addColorStop(1, 'rgba(246, 234, 217, 0.82)');
    ctx.fillStyle = hazeGrad;
    ctx.fillRect(0, 232, w, 34);
  } else if (mode === 'sunset') {
    drawWrapped((ox) => {
      const sunHalo = ctx.createRadialGradient(164 + ox, 238, 4, 164 + ox, 238, 92);
      sunHalo.addColorStop(0, 'rgba(255, 251, 214, 0.95)');
      sunHalo.addColorStop(0.28, 'rgba(253, 186, 116, 0.65)');
      sunHalo.addColorStop(0.65, 'rgba(244, 114, 182, 0.28)');
      sunHalo.addColorStop(1, 'rgba(244, 114, 182, 0)');
      ctx.fillStyle = sunHalo;
      ctx.fillRect(ox, 128, w, 200);
    });

    const sunsetClouds = [
      { cx: 34, baseY: 248, peak: 42, width: 62 },
      { cx: 108, baseY: 244, peak: 50, width: 70 },
      { cx: 204, baseY: 250, peak: 46, width: 66 },
    ];
    sunsetClouds.forEach((bank, idx) => {
      drawWrapped((ox) => {
        const bx = bank.cx + ox;
        ctx.fillStyle = 'rgba(253, 186, 116, 0.78)';
        for (let p = 0; p < 5; p++) {
          const px = bx + (p - 2) * (bank.width * 0.22);
          const py = bank.baseY - 12 - Math.sin((p / 4) * Math.PI) * bank.peak;
          const pr = 12 + ((p + idx) % 3) * 4;
          ctx.beginPath();
          ctx.arc(px, py + 2.5, pr, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(84, 35, 89, 0.76)';
        for (let p = 0; p < 5; p++) {
          const px = bx + (p - 2) * (bank.width * 0.22);
          const py = bank.baseY - 14 - Math.sin((p / 4) * Math.PI) * (bank.peak * 0.92);
          const pr = 10.5 + ((p + idx) % 3) * 3.5;
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    });

    ctx.strokeStyle = 'rgba(253, 224, 171, 0.42)';
    for (let i = 0; i < 7; i++) {
      const sx = (i * 39 + 8) % w;
      const sy = 120 + (i % 4) * 20;
      ctx.lineWidth = 2.0 + (i % 2);
      drawWrapped((ox) => {
        ctx.beginPath();
        ctx.moveTo(sx + ox, sy);
        ctx.quadraticCurveTo(sx + ox + 26, sy - 6, sx + ox + 58, sy + 2);
        ctx.stroke();
      });
    }
  } else {
    for (let x = 0; x < w; x += 2) {
      const u = (x / w) * Math.PI * 2;
      const ribbonY = 126 + Math.sin(u * 2 + 0.4) * 22 + Math.cos(u * 3 - 0.8) * 11;
      const ribbonH = 38 + Math.sin(u * 4) * 10;
      const intensity = 0.48 + 0.42 * Math.sin(u * 2 + 1.1);
      const aurGrad = ctx.createLinearGradient(x, ribbonY - ribbonH * 0.65, x, ribbonY + ribbonH * 0.5);
      aurGrad.addColorStop(0, 'rgba(139, 92, 246, 0)');
      aurGrad.addColorStop(0.32, `rgba(56, 189, 248, ${(0.12 * intensity).toFixed(3)})`);
      aurGrad.addColorStop(0.68, `rgba(20, 184, 166, ${(0.22 * intensity).toFixed(3)})`);
      aurGrad.addColorStop(1, 'rgba(20, 184, 166, 0)');
      ctx.fillStyle = aurGrad;
      ctx.fillRect(x, ribbonY - ribbonH * 0.65, 2.5, ribbonH * 1.15);
    }

    for (let i = 0; i < 190; i++) {
      const sx = (i * 53.7 + 7) % w;
      const sy = 8 + ((i * 31.3) % 232);
      const fadeHorizon = Math.max(0.15, Math.min(1, (242 - sy) / 60));
      ctx.globalAlpha = (0.35 + (i % 5) * 0.14) * fadeHorizon;
      ctx.fillStyle = i % 9 === 0 ? '#bae6fd' : i % 11 === 0 ? '#fde68a' : '#ffffff';
      const sz = i % 7 === 0 ? 1.8 : 1.1;
      ctx.fillRect(sx, sy, sz, sz);
    }
    for (let i = 0; i < 14; i++) {
      const sx = (i * 67.3 + 19) % w;
      const sy = 22 + ((i * 41.7) % 165);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = i % 3 === 0 ? '#7dd3fc' : '#ffffff';
      drawWrapped((ox) => {
        ctx.fillRect(sx + ox - 3, sy - 0.5, 6, 1);
        ctx.fillRect(sx + ox - 0.5, sy - 3, 1, 6);
      });
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createGrassTuftTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const blades = [
    { baseX: 54, baseW: 20, cpX: 34, cpY: 162, tipX: 16, tipY: 112, shade: '#8ab882' },
    { baseX: 82, baseW: 22, cpX: 66, cpY: 140, tipX: 52, tipY: 56, shade: '#9ac891' },
    { baseX: 108, baseW: 26, cpX: 98, cpY: 122, tipX: 94, tipY: 24, shade: '#a8d59e' },
    { baseX: 132, baseW: 26, cpX: 138, cpY: 118, tipX: 148, tipY: 18, shade: '#b4dfaa' },
    { baseX: 158, baseW: 24, cpX: 174, cpY: 136, tipX: 194, tipY: 46, shade: '#9ecc96' },
    { baseX: 184, baseW: 21, cpX: 204, cpY: 158, tipX: 228, tipY: 94, shade: '#8dbd85' },
    { baseX: 206, baseW: 17, cpX: 226, cpY: 182, tipX: 244, tipY: 138, shade: '#82b07a' },
  ];

  blades.forEach((b) => {
    const grad = ctx.createLinearGradient(b.baseX, size, b.tipX, b.tipY);
    grad.addColorStop(0.0, b.shade);
    grad.addColorStop(0.45, '#e2f5dc');
    grad.addColorStop(1.0, '#ffffff');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(b.baseX - b.baseW * 0.5, size);
    ctx.quadraticCurveTo(b.cpX - b.baseW * 0.34, b.cpY, b.tipX, b.tipY);
    ctx.quadraticCurveTo(b.cpX + b.baseW * 0.34, b.cpY + 4, b.baseX + b.baseW * 0.5, size);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(b.baseX - b.baseW * 0.25, size - 4);
    ctx.quadraticCurveTo(b.cpX - b.baseW * 0.14, b.cpY, b.tipX, b.tipY + 2);
    ctx.stroke();
  });

  ctx.fillStyle = '#89b882';
  [72, 126, 178].forEach((sx, idx) => {
    ctx.beginPath();
    ctx.moveTo(sx - 8, size);
    ctx.quadraticCurveTo(sx + (idx === 1 ? 2 : -10), 210, sx + (idx === 1 ? 6 : -18), 182);
    ctx.quadraticCurveTo(sx + 6, 214, sx + 8, size);
    ctx.closePath();
    ctx.fill();
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createFlowerBlossomTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = 128;
  const cy = 128;

  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 - Math.PI / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const pGrad = ctx.createRadialGradient(0, -18, 6, 0, -56, 76);
    pGrad.addColorStop(0.0, '#e2e8f0');
    pGrad.addColorStop(0.35, '#ffffff');
    pGrad.addColorStop(1.0, '#f8fafc');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.bezierCurveTo(-34, -22, -46, -82, -12, -104);
    ctx.quadraticCurveTo(0, -96, 12, -104);
    ctx.bezierCurveTo(46, -82, 34, -22, 0, -8);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < 5; i++) {
    const ang = ((i + 0.5) / 5) * Math.PI * 2 - Math.PI / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.bezierCurveTo(-22, -18, -26, -54, 0, -68);
    ctx.bezierCurveTo(26, -54, 22, -18, 0, -4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 24);
  coreGrad.addColorStop(0, '#fef9c3');
  coreGrad.addColorStop(0.7, '#fde68a');
  coreGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fef08a';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createFlowerStemTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#3f9142';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(64, 128);
  ctx.quadraticCurveTo(58, 72, 64, 12);
  ctx.stroke();

  const drawLeaf = (dir: number, yBase: number) => {
    const lGrad = ctx.createLinearGradient(64, yBase, 64 + dir * 48, yBase - 34);
    lGrad.addColorStop(0, '#2e7d32');
    lGrad.addColorStop(1, '#86efac');
    ctx.fillStyle = lGrad;
    ctx.beginPath();
    ctx.moveTo(64, yBase);
    ctx.quadraticCurveTo(64 + dir * 28, yBase - 28, 64 + dir * 46, yBase - 26);
    ctx.quadraticCurveTo(64 + dir * 28, yBase + 4, 64, yBase + 4);
    ctx.closePath();
    ctx.fill();
  };
  drawLeaf(-1, 108);
  drawLeaf(1, 96);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.24, 'rgba(255, 255, 255, 0.62)');
  grad.addColorStop(0.58, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHelicalWindTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Seamless helical Aero wind ribbons wrapping horizontally
  const drawRibbon = (ox: number) => {
    for (let i = 0; i < 7; i++) {
      const startX = ox + (i / 7) * w;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(110, 231, 183, 0.72)' : 'rgba(125, 211, 252, 0.68)';
      ctx.lineWidth = i % 3 === 0 ? 5.5 : 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(startX, h - 8);
      ctx.bezierCurveTo(startX + 42, h * 0.66, startX + 74, h * 0.34, startX + 128, 10);
      ctx.stroke();
    }
  };
  drawRibbon(-w);
  drawRibbon(0);
  drawRibbon(w);

  // Fade top and bottom caps smoothly so open-ended cylinders have zero hard seams
  ctx.globalCompositeOperation = 'destination-in';
  const vMask = ctx.createLinearGradient(0, 0, 0, h);
  vMask.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  vMask.addColorStop(0.16, 'rgba(255, 255, 255, 0.92)');
  vMask.addColorStop(0.78, 'rgba(255, 255, 255, 0.92)');
  vMask.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vMask;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createAbyssalVortexTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  const bg = ctx.createRadialGradient(cx, cy, 4, cx, cy, 124);
  bg.addColorStop(0.0, 'rgba(10, 3, 22, 0.98)');
  bg.addColorStop(0.32, 'rgba(88, 28, 135, 0.92)');
  bg.addColorStop(0.68, 'rgba(225, 29, 72, 0.78)');
  bg.addColorStop(0.9, 'rgba(168, 85, 247, 0.35)');
  bg.addColorStop(1.0, 'rgba(88, 28, 135, 0.0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Swirling crimson-violet logarithmic spiral arms
  for (let arm = 0; arm < 5; arm++) {
    const baseAngle = (arm / 5) * Math.PI * 2;
    ctx.strokeStyle = arm % 2 === 0 ? 'rgba(251, 113, 133, 0.85)' : 'rgba(216, 180, 254, 0.82)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    for (let step = 0; step <= 36; step++) {
      const t = step / 36;
      const r = 8 + t * 102;
      const a = baseAngle + t * Math.PI * 2.4;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (step === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // Dark singularity pupil with bright crimson rim
  const core = ctx.createRadialGradient(cx, cy, 2, cx, cy, 28);
  core.addColorStop(0.0, 'rgba(5, 2, 12, 1.0)');
  core.addColorStop(0.65, 'rgba(24, 6, 44, 0.95)');
  core.addColorStop(0.88, 'rgba(244, 63, 94, 0.85)');
  core.addColorStop(1.0, 'rgba(244, 63, 94, 0.0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSculptedAnimeBoulderGeometry(
  radius = 1.4,
  detail = 2,
  opts?: { stretchY?: number; mossTop?: boolean; stoneColor?: string; topColor?: string; baseShade?: string },
): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(radius, detail);
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();

  const stretchY = opts?.stretchY ?? 1.0;
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;

    const oct1 = Math.sin(nx * 3.2 + 0.7) * Math.cos(nz * 2.8 - 0.5) * Math.sin(ny * 2.5 + 1.2);
    const oct2 = Math.abs(Math.sin((nx + nz) * 5.1 - ny * 3.6));
    const oct3 = Math.cos(nx * 8.4 - ny * 6.2 + nz * 7.1);
    const planeQuant = Math.round((nx * 1.4 + ny * 0.9 + nz * 1.1) * 3.5) / 3.5;
    let disp = 1.0 + oct1 * 0.22 + (oct2 - 0.5) * 0.24 + oct3 * 0.08 + planeQuant * 0.05;

    if (ny < -0.3) {
      disp *= 1 - (-0.3 - ny) * 0.25;
    }

    pos.setXYZ(i, x * disp * 1.08, y * disp * stretchY, z * disp * 0.96);
  }
  geo.computeVertexNormals();

  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const cStone = new THREE.Color(opts?.stoneColor ?? '#8e9bae');
  const cBase = new THREE.Color(opts?.baseShade ?? '#556072');
  const cMoss = new THREE.Color(opts?.topColor ?? '#5f9e4d');
  const tmp = new THREE.Color();
  const mossTop = opts?.mossTop ?? true;

  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i) / (radius * stretchY);
    const ny = norm.getY(i);
    tmp.copy(cStone);

    if (py < 0.0) {
      const ao = Math.min(0.65, Math.max(0, -py * 0.72));
      tmp.lerp(cBase, ao);
    }

    if (mossTop && ny > 0.34 && py > -0.15) {
      const normalBlend = Math.min(1, (ny - 0.34) / 0.45);
      const heightBlend = Math.min(1, Math.max(0, (py + 0.15) / 0.55));
      tmp.lerp(cMoss, normalBlend * heightBlend * 0.88);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function createFlaredRoofGeometry(
  bottomR: number,
  topR: number,
  height: number,
  flare = 0.28,
  cornerLift = 0.24,
  radialSegs = 4,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topR, bottomR, height, radialSegs, 5, false);
  geo.rotateY(Math.PI / radialSegs);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (y + height * 0.5) / height));
    const curve = Math.pow(1 - t, 1.85);
    const radialScale = 1 + curve * flare;
    x *= radialScale;
    z *= radialScale;
    const angle = Math.atan2(z, x);
    const cornerAlignment = Math.pow(Math.abs(Math.sin(angle * (radialSegs * 0.5))), 2);
    y += curve * cornerLift * (0.3 + 0.7 * cornerAlignment);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createBeveledChestBaseGeometry(): THREE.BufferGeometry {
  const hw = 0.54;
  const hd = 0.34;
  const chamfer = 0.08;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + chamfer, -hd);
  shape.lineTo(hw - chamfer, -hd);
  shape.lineTo(hw, -hd + chamfer);
  shape.lineTo(hw, hd - chamfer);
  shape.lineTo(hw - chamfer, hd);
  shape.lineTo(-hw + chamfer, hd);
  shape.lineTo(-hw, hd - chamfer);
  shape.lineTo(-hw, -hd + chamfer);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.48,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.04, 0);
  geo.computeVertexNormals();
  return geo;
}

function distToSegment(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 0) return Math.hypot(px - x0, pz - z0);
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  return Math.hypot(px - (x0 + t * dx), pz - (z0 + t * dz));
}

export function buildAnimeOpenWorld(
  scene: THREE.Scene,
  maxAnisotropy: number | THREE.WebGLRenderer,
  openedChestIds: string[] = [],
  isSoftwareGl = false,
  unlockedWaypointIds: string[] = ['wp_sanctuary'],
): WorldAnimatedProps {
  const resolvedAnisotropy =
    typeof maxAnisotropy === 'number'
      ? maxAnisotropy
      : maxAnisotropy?.capabilities?.getMaxAnisotropy?.() ?? 4;

  const openedChestSet = new Set(openedChestIds);
  const unlockedWaypointSet = new Set(unlockedWaypointIds);

  const gradientMap = getToonGradientMap();
  let disposed = false;
  let elaraNpcHandle: VrmNpcHandle | null = null;

  const trackedGeometries: THREE.BufferGeometry[] = [];
  const trackedTextures: THREE.Texture[] = [];
  const trackedMaterials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    trackedGeometries.push(geo);
    return geo;
  };
  const trackTex = <T extends THREE.Texture>(tex: T): T => {
    trackedTextures.push(tex);
    return tex;
  };
  const trackMat = <T extends THREE.Material>(mat: T): T => {
    trackedMaterials.push(mat);
    return mat;
  };

  const pulseGlows: {
    sprite: THREE.Sprite;
    baseOpacity: number;
    baseScaleX: number;
    baseScaleY: number;
    speed: number;
    phase: number;
  }[] = [];

  const glowSpriteTex = trackTex(createGlowSpriteTexture());
  const makeGlowSprite = (
    colorHex: string,
    scaleX: number,
    scaleY: number,
    opacity: number,
    speed = 2.4,
    phase = 0,
  ) => {
    const mat = trackMat(
      new THREE.SpriteMaterial({
        map: glowSpriteTex,
        color: colorHex,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity,
      }),
    );
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(scaleX, scaleY, 1);
    pulseGlows.push({
      sprite,
      baseOpacity: opacity,
      baseScaleX: scaleX,
      baseScaleY: scaleY,
      speed,
      phase,
    });
    return sprite;
  };

  // --- EXPANDED 540m SKY DOME & HORIZON-MATCHED ATMOSPHERIC FOG ---
  const skyTextures: Record<TimeOfDay, THREE.CanvasTexture> = {
    day: trackTex(createSkyTexture('day')),
    sunset: trackTex(createSkyTexture('sunset')),
    night: trackTex(createSkyTexture('night')),
  };
  scene.background = new THREE.Color('#c7e4f8');
  scene.fog = new THREE.FogExp2('#c7e4f8', 0.0022);
  const skyMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: skyTextures.day,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  scene.add(new THREE.Mesh(trackGeo(new THREE.SphereGeometry(540, 32, 20)), skyMat));

  // --- 620x620 SCULPTED ANIME TERRAIN WITH 6-BIOME VERTEX COLORS ---
  const terrainSegs = isSoftwareGl ? 160 : 220;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(620, 620, terrainSegs, terrainSegs));
  terrainGeo.rotateX(-Math.PI / 2);

  const pos = terrainGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color('#539d4c');
  const cSakuraGrass = new THREE.Color('#69b358');
  const cSakuraBlush = new THREE.Color('#b6979e');
  const cPlaza = new THREE.Color('#bcb09b');
  const cRoad = new THREE.Color('#ba9f77');
  const cRuins = new THREE.Color('#556b88');
  const cRuinsChasm = new THREE.Color('#27233b');
  const cLeyline = new THREE.Color('#9333ea');
  const cTundraSnow = new THREE.Color('#eef6ff');
  const cTundraIce = new THREE.Color('#93d5f8');
  const cCaldera = new THREE.Color('#342a37');
  const cObsidian = new THREE.Color('#211b25');
  const cMagma = new THREE.Color('#ea580c');
  const cCliff = new THREE.Color('#4d5b6e');
  const cSand = new THREE.Color('#d6c28f');
  const cSeabed = new THREE.Color('#1d6f8a');
  const cSnowPeak = new THREE.Color('#e2ecf7');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = terrainHeightAt(x, z);
    pos.setY(i, y);

    const distOrigin = Math.hypot(x, z);
    const distBoss = Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z);
    const distLake = Math.hypot(x - LAKE_BOSS_CENTER.x, z - LAKE_BOSS_CENTER.z);
    const distSakura = Math.hypot(x - SAKURA_BOSS_CENTER.x, z - SAKURA_BOSS_CENTER.z);
    const distSakuraCliff = Math.hypot(x - 82, z - -18);
    const distRuins = Math.hypot(x - RUINS_BOSS_CENTER.x, z - RUINS_BOSS_CENTER.z);
    const distTundra = Math.hypot(x - TUNDRA_CENTER.x, z - TUNDRA_CENTER.z);
    const distSkyCitadel = Math.hypot(x - 48, z - -148);

    // 1. Base meadow & Biome 2 Hutan Sakura petal-kissed moss
    tmpColor.copy(x > 10 && z < 38 ? cSakuraGrass : cGrass);
    if (x > 28 && z < 26 && z > -115) {
      const petalCarpet = Math.max(0, Math.sin(x * 0.08) * Math.cos(z * 0.08));
      tmpColor.lerp(cSakuraBlush, petalCarpet * 0.34);
    }

    // Sanctuary Cobblestone Plaza (distOrigin < 22)
    if (distOrigin < 23.5) {
      const t = Math.max(0, Math.min(1, (23.5 - distOrigin) / 4.5));
      tmpColor.lerp(cPlaza, t);
    }

    // Biome 4: Ngarai Reruntuhan & Twin Mesas (West)
    if (x < -16 && z < 56 && z > -132) {
      const rT = Math.min(0.78, Math.max(0, (-16 - x) / 42));
      tmpColor.lerp(cRuins, rT);
      // Deep Ruin Chasm floor shadow & glowing violet leyline cracks
      if (y < -1.2) {
        tmpColor.lerp(cRuinsChasm, Math.min(0.88, (-1.2 - y) / 2.6));
        const leyPulse = Math.abs(Math.sin(x * 0.38 + z * 0.25));
        if (leyPulse < 0.16) {
          tmpColor.lerp(cLeyline, (0.16 - leyPulse) * 4.2);
        }
      }
    }
    if (distRuins < 24) {
      tmpColor.lerp(cRuins, Math.min(0.92, (24 - distRuins) / 7));
      if (distRuins < 18) {
        const ang = Math.atan2(z - RUINS_BOSS_CENTER.z, x - RUINS_BOSS_CENTER.x);
        const runeCrack = Math.abs(Math.sin(ang * 4));
        if (runeCrack < 0.18) {
          tmpColor.lerp(cLeyline, (0.18 - runeCrack) * 3.4);
        }
      }
    }

    // Biome 5: Tundra Es Utara (Snow-white & glacier-cyan)
    if ((x < -18 && z > 46) || distTundra < 72) {
      const snowRegionT = Math.max(
        distTundra < 72 ? Math.min(1, (72 - distTundra) / 22) : 0,
        x < -18 && z > 46 ? Math.min(1, Math.min((-18 - x) / 26, (z - 46) / 26)) : 0,
      );
      if (snowRegionT > 0) {
        const iceSwirl = 0.5 + 0.5 * Math.sin(x * 0.06 - z * 0.05);
        tmpColor.lerp(cTundraSnow, snowRegionT * 0.92);
        tmpColor.lerp(cTundraIce, snowRegionT * iceSwirl * 0.38);
      }
    }

    // Biome 3: Danau Cahaya & Pulau Terapung shoreline, seabed & central island
    if (distLake < 66) {
      const shoreBand = Math.min(0.9, Math.max(0, (66 - distLake) / 14));
      tmpColor.lerp(cSand, shoreBand * 0.78);
      if (y < -0.3) {
        const depthT = Math.min(0.92, (-0.3 - y) / 1.2);
        tmpColor.lerp(cSeabed, depthT);
      }
      if (distLake < 18.5) {
        tmpColor.lerp(cPlaza, Math.min(0.88, (18.5 - distLake) / 4.5));
      }
    }

    // Biome 2 & Sky Citadel stone shrine floors
    if (distSakura < 21) {
      tmpColor.lerp(cPlaza, Math.min(0.85, (21 - distSakura) / 5.5));
    }
    if (distSakuraCliff < 15.5 && y > 7.5) {
      tmpColor.lerp(cPlaza, 0.55);
    }
    if (distSkyCitadel < 14.5 && y > 14) {
      tmpColor.lerp(cPlaza, 0.72);
    }

    // Stylized dirt/stone roads connecting Sanctuary to all 6 biomes
    const roadDist = Math.min(
      distToSegment(x, z, 0, -18, 0, -172),
      distToSegment(x, z, 0, -106, 48, -106),
      distToSegment(x, z, 15, -6, 48, -18),
      distToSegment(x, z, 52, -24, SAKURA_BOSS_CENTER.x, SAKURA_BOSS_CENTER.z),
      distToSegment(x, z, 14, 14, 72, 70),
      distToSegment(x, z, -15, -6, -46, -18),
      distToSegment(x, z, -52, -24, RUINS_BOSS_CENTER.x, RUINS_BOSS_CENTER.z),
      distToSegment(x, z, -12, 16, -54, 92),
    );
    if (roadDist < 3.8 && y > -0.2) {
      tmpColor.lerp(cRoad, ((3.8 - roadDist) / 3.8) * 0.85);
    }

    // Biome 6: Kaldera Naga Vulkanik (Far North obsidian basalt + magma veins)
    if (z < -126 || distBoss < 58) {
      const northT = Math.max(
        z < -126 ? Math.min(1, (-126 - z) / 28) : 0,
        distBoss < 58 ? Math.min(1, (58 - distBoss) / 18) : 0,
      );
      // Keep Sky Citadel high plateau gleaming stone
      const citadelKeep = distSkyCitadel < 18 && y > 10 ? 0.18 : 1.0;
      tmpColor.lerp(cCaldera, northT * 0.92 * citadelKeep);
      if (distBoss < 34) {
        tmpColor.lerp(cObsidian, Math.min(0.95, (34 - distBoss) / 10));
      }
      if (distBoss < 25) {
        const ang = Math.atan2(z - BOSS_ARENA_CENTER.z, x - BOSS_ARENA_CENTER.x);
        const crackWave = Math.abs(Math.sin(ang * 5 + distBoss * 0.12));
        if (crackWave < 0.22) {
          tmpColor.lerp(cMagma, (0.22 - crackWave) * 3.2);
        }
      }
    }

    // Plateau cliff wall shading & outer perimeter mountain rim (distOrigin > 245)
    if (y > 4.2 && y < 14.0 && distTundra > 22 && distBoss > 38) {
      tmpColor.lerp(cCliff, 0.28);
    }
    if (distOrigin > 244) {
      const rimT = Math.min(1, (distOrigin - 244) / 22);
      tmpColor.lerp(z < -125 ? cObsidian : cCliff, rimT);
      if (y > 14 && z > -110) {
        tmpColor.lerp(cSnowPeak, Math.min(0.88, (y - 14) / 14));
      }
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const groundTex = trackTex(createAnimeGroundTexture(Math.min(4, resolvedAnisotropy)));
  const terrainMat = trackMat(
    new THREE.MeshLambertMaterial({
      map: groundTex,
      vertexColors: true,
    }),
  );
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  void loadSeamlessTextureSafe(
    '/textures/grass_meadow_seamless.png',
    56,
    56,
    Math.min(4, resolvedAnisotropy),
  ).then((tex) => {
    if (!tex) return;
    if (disposed) {
      tex.dispose();
      return;
    }
    trackTex(tex);
    terrainMat.map = tex;
    terrainMat.needsUpdate = true;
  });

  // --- DISTANT STYLIZED PERIMETER HORIZON MOUNTAIN RING (radius 278..328 -> 1 InstancedMesh) ---
  const horizonPeakGeo = trackGeo(
    createSculptedAnimeBoulderGeometry(18, 2, {
      stretchY: 2.3,
      mossTop: true,
      stoneColor: '#5c6b82',
      topColor: '#e2ecf7',
      baseShade: '#354154',
    }),
  );
  horizonPeakGeo.translate(0, 18, 0);
  const horizonPeakMat = trackMat(new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true }));
  const horizonPeakCount = 44;
  const horizonPeaks = new THREE.InstancedMesh(horizonPeakGeo, horizonPeakMat, horizonPeakCount);
  const instDummy = new THREE.Object3D();
  const peakTintAlpine = new THREE.Color('#dbe7f5');
  const peakTintSnow = new THREE.Color('#f0f9ff');
  const peakTintVolcanic = new THREE.Color('#5a4654');
  for (let i = 0; i < horizonPeakCount; i++) {
    const ang = (i / horizonPeakCount) * Math.PI * 2;
    const rad = 282 + (i % 3) * 16;
    const px = Math.cos(ang) * rad;
    const pz = Math.sin(ang) * rad;
    const py = terrainHeightAt(px, pz) - 6;
    instDummy.position.set(px, py, pz);
    instDummy.rotation.set(0, -ang + (i % 3) * 0.4, 0);
    const sx = 1.25 + (i % 4) * 0.25;
    const sy = 1.05 + ((i * 7) % 5) * 0.24;
    instDummy.scale.set(sx, sy, 1.15);
    instDummy.updateMatrix();
    horizonPeaks.setMatrixAt(i, instDummy.matrix);
    horizonPeaks.setColorAt(
      i,
      pz < -130 ? peakTintVolcanic : px < -30 && pz > 40 ? peakTintSnow : peakTintAlpine,
    );
  }
  horizonPeaks.computeBoundingSphere();
  scene.add(horizonPeaks);

  // Ornamental inlaid golden-stone Sanctuary Plaza rings
  const plazaRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#9b8765',
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  [6.8, 12.8, 19.2].forEach((r) => {
    const ring = new THREE.Mesh(trackGeo(new THREE.RingGeometry(r - 0.28, r, 48)), plazaRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.025, 0);
    scene.add(ring);
  });

  // --- RELOCATED DANAU CAHAYA WATER PLANE CENTERED ON LAKE_BOSS_CENTER (y = -0.35) ---
  const waterGeo = trackGeo(new THREE.CircleGeometry(48.5, 48));
  const waterMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.84,
    }),
  );
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(LAKE_BOSS_CENTER.x, -0.35, LAKE_BOSS_CENTER.z);
  scene.add(waterMesh);

  // --- SHARED ARCHITECTURAL MATERIALS & MERGED STATIC GEOMETRY BUCKETS ---
  const stoneMat = trackMat(new THREE.MeshToonMaterial({ color: '#e6dfd3', gradientMap }));
  const trimGoldMat = trackMat(new THREE.MeshStandardMaterial({ color: '#e6b85c', roughness: 0.24, metalness: 0.85 }));
  const crimsonWoodMat = trackMat(new THREE.MeshToonMaterial({ color: '#c83e3b', gradientMap }));
  const darkRoofMat = trackMat(new THREE.MeshToonMaterial({ color: '#1e293b', gradientMap }));
  const timberBrownMat = trackMat(new THREE.MeshToonMaterial({ color: '#8b4e24', gradientMap }));
  const obsidianMat = trackMat(new THREE.MeshToonMaterial({ color: '#231b2e', gradientMap }));
  const crystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.25,
    }),
  );
  const sakuraCrystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#f472b6',
      emissive: '#ec4899',
      emissiveIntensity: 0.65,
      roughness: 0.15,
      metalness: 0.22,
    }),
  );
  const violetCrystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#c084fc',
      emissive: '#9333ea',
      emissiveIntensity: 0.72,
      roughness: 0.16,
      metalness: 0.25,
    }),
  );
  const glacierIceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#bae6fd',
      emissive: '#0284c7',
      emissiveIntensity: 0.42,
      roughness: 0.08,
      metalness: 0.18,
      transparent: true,
      opacity: 0.86,
    }),
  );

  const stoneGeos: THREE.BufferGeometry[] = [];
  const goldGeos: THREE.BufferGeometry[] = [];
  const woodGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const timberGeos: THREE.BufferGeometry[] = [];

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
    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', g.getAttribute('position'));
    clean.setAttribute('normal', g.getAttribute('normal'));
    bucket.push(clean);
    rawGeo.dispose();
    if (g !== rawGeo) g.dispose();
  };

  const pushBakedMatrix = (
    bucket: THREE.BufferGeometry[],
    rawGeo: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
  ) => {
    const g = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
    g.applyMatrix4(matrix);
    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', g.getAttribute('position'));
    if (g.getAttribute('normal')) {
      clean.setAttribute('normal', g.getAttribute('normal'));
    } else {
      clean.computeVertexNormals();
    }
    bucket.push(clean);
    rawGeo.dispose();
    if (g !== rawGeo) g.dispose();
  };

  const localMatTmp = new THREE.Matrix4();
  const localPosTmp = new THREE.Vector3();
  const localQuatTmp = new THREE.Quaternion();
  const localEulerTmp = new THREE.Euler();
  const localScaleTmp = new THREE.Vector3();

  const pushPartWithRoot = (
    rootMat: THREE.Matrix4,
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) => {
    localPosTmp.set(lx, ly, lz);
    localEulerTmp.set(rx, ry, rz);
    localQuatTmp.setFromEuler(localEulerTmp);
    localScaleTmp.set(sx, sy, sz);
    localMatTmp.compose(localPosTmp, localQuatTmp, localScaleTmp);
    localMatTmp.premultiply(rootMat);
    pushBakedMatrix(bucket, geo, localMatTmp);
  };

  // Landmark 1: Sanctuary Aether Spire at (0, spireY, -9)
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

  const spireAnimGroup = new THREE.Group();
  spireAnimGroup.position.set(0, spireY, -9);
  const spireCrystal = new THREE.Group();
  spireCrystal.position.y = 6.4;
  const upperCone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.15, 4.2, 6)), crystalMat);
  upperCone.position.y = 2.1;
  const lowerCone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.15, 2.5, 6)), crystalMat);
  lowerCone.rotation.x = Math.PI;
  lowerCone.position.y = -1.25;
  const spireGlowOuter = makeGlowSprite('#38bdf8', 7.8, 9.6, 0.52, 2.1, 0.3);
  spireGlowOuter.position.y = 0.45;
  const spireGlowInner = makeGlowSprite('#e0f2fe', 4.0, 5.2, 0.55, 3.2, 1.4);
  spireGlowInner.position.y = 0.45;
  spireCrystal.add(upperCone, lowerCone, spireGlowOuter, spireGlowInner);
  spireAnimGroup.add(spireCrystal);

  const spireRings: THREE.Object3D[] = [];
  [2.1, 2.75].forEach((radius, idx) => {
    const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(radius, 0.08, 8, 24)), trimGoldMat);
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
  const raidPortalMat = trackMat(new THREE.MeshBasicMaterial({ color: '#a855f7' }));
  const raidPortalRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.1, 0.18, 8, 24)), raidPortalMat);
  raidPortalRing.position.set(12.5, portalY + 2.65, 2);
  raidPortalRing.rotation.y = -0.5;
  scene.add(raidPortalRing);

  const raidPortalGlow = makeGlowSprite('#c084fc', 6.4, 6.4, 0.72, 2.8, 0.9);
  raidPortalGlow.position.set(12.5, portalY + 2.65, 2);
  const raidPortalCoreGlow = makeGlowSprite('#f3e8ff', 3.4, 3.4, 0.52, 3.8, 2.1);
  raidPortalCoreGlow.position.set(12.5, portalY + 2.65, 2);
  scene.add(raidPortalGlow, raidPortalCoreGlow);

  // Landmark 3b: Guild Shrine Pavilion at (-12.5, shrineY, 2)
  const shrineY = groundHeightAt(-12.5, 2);
  const shrineYaw = 0.5;
  const shrineRootMat = new THREE.Matrix4()
    .makeTranslation(-12.5, shrineY, 2)
    .multiply(new THREE.Matrix4().makeRotationY(shrineYaw));
  const pushShrinePart = (
    bucket: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    lx: number,
    ly: number,
    lz: number,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1,
  ) => pushPartWithRoot(shrineRootMat, bucket, geo, lx, ly, lz, rx, ry, rz, sx, sy, sz);

  pushShrinePart(stoneGeos, new THREE.CylinderGeometry(2.65, 2.86, 0.34, 8), 0, 0.17, 0);
  pushShrinePart(stoneGeos, new THREE.CylinderGeometry(2.22, 2.38, 0.3, 8), 0, 0.49, 0);
  pushShrinePart(stoneGeos, new THREE.BoxGeometry(1.75, 0.22, 0.72), 0, 0.11, 2.52);
  pushShrinePart(stoneGeos, new THREE.BoxGeometry(1.52, 0.22, 0.44), 0, 0.33, 2.26);
  pushShrinePart(goldGeos, new THREE.CylinderGeometry(2.26, 2.26, 0.08, 8), 0, 0.63, 0);

  const shrinePillars: [number, number][] = [
    [-1.42, -1.18],
    [1.42, -1.18],
    [-1.42, 1.18],
    [1.42, 1.18],
  ];
  shrinePillars.forEach(([px, pz]) => {
    pushShrinePart(stoneGeos, new THREE.CylinderGeometry(0.24, 0.28, 0.18, 8), px, 0.73, pz);
    pushShrinePart(woodGeos, new THREE.CylinderGeometry(0.145, 0.175, 2.86, 10), px, 2.18, pz);
    pushShrinePart(goldGeos, new THREE.TorusGeometry(0.18, 0.04, 8, 14), px, 0.86, pz, Math.PI / 2, 0, 0);
    pushShrinePart(goldGeos, new THREE.TorusGeometry(0.165, 0.04, 8, 14), px, 3.52, pz, Math.PI / 2, 0, 0);
    pushShrinePart(goldGeos, new THREE.OctahedronGeometry(0.13, 0), px, 3.38, pz);
  });

  pushShrinePart(woodGeos, new THREE.BoxGeometry(3.26, 0.22, 0.2), 0, 3.38, 1.18);
  pushShrinePart(woodGeos, new THREE.BoxGeometry(3.26, 0.22, 0.2), 0, 3.38, -1.18);
  pushShrinePart(woodGeos, new THREE.BoxGeometry(0.2, 0.22, 2.75), -1.42, 3.38, 0);
  pushShrinePart(woodGeos, new THREE.BoxGeometry(0.2, 0.22, 2.75), 1.42, 3.38, 0);
  [-0.72, 0.72].forEach((bx) => {
    pushShrinePart(woodGeos, new THREE.BoxGeometry(0.15, 0.24, 0.16), bx, 3.16, 1.18);
    pushShrinePart(woodGeos, new THREE.BoxGeometry(0.15, 0.24, 0.16), bx, 3.16, -1.18);
  });

  pushShrinePart(woodGeos, new THREE.BoxGeometry(3.62, 0.18, 0.26), 0, 3.68, 1.24);
  pushShrinePart(roofGeos, new THREE.BoxGeometry(0.5, 0.18, 0.28), -1.94, 3.74, 1.24, 0, 0, -0.26);
  pushShrinePart(roofGeos, new THREE.BoxGeometry(0.5, 0.18, 0.28), 1.94, 3.74, 1.24, 0, 0, 0.26);
  pushShrinePart(goldGeos, new THREE.CylinderGeometry(0.42, 0.42, 0.09, 8), 0, 3.32, 1.32, Math.PI / 2, 0, 0);
  pushShrinePart(goldGeos, new THREE.OctahedronGeometry(0.24, 0), 0, 3.32, 1.37, 0, 0, 0, 1, 1, 0.45);
  pushShrinePart(stoneGeos, new THREE.BoxGeometry(1.12, 1.14, 0.42), 0, 1.18, -0.26);
  pushShrinePart(goldGeos, new THREE.BoxGeometry(0.86, 0.9, 0.1), 0, 1.96, -0.26);

  pushShrinePart(
    roofGeos,
    createFlaredRoofGeometry(2.85, 1.32, 0.92, 0.26, 0.24, 4),
    0,
    4.1,
    0,
    0,
    0,
    0,
    1.12,
    1.0,
    0.96,
  );
  pushShrinePart(goldGeos, new THREE.BoxGeometry(3.25, 0.08, 2.75), 0, 3.66, 0);
  pushShrinePart(woodGeos, new THREE.BoxGeometry(1.52, 0.42, 1.32), 0, 4.66, 0);
  pushShrinePart(goldGeos, new THREE.BoxGeometry(1.6, 0.08, 1.4), 0, 4.5, 0);
  pushShrinePart(
    roofGeos,
    createFlaredRoofGeometry(1.88, 0.18, 0.88, 0.28, 0.22, 4),
    0,
    5.26,
    0,
    0,
    0,
    0,
    1.08,
    1.0,
    0.96,
  );
  pushShrinePart(goldGeos, new THREE.CylinderGeometry(0.22, 0.34, 0.16, 8), 0, 5.74, 0);
  pushShrinePart(goldGeos, new THREE.CylinderGeometry(0.05, 0.11, 0.48, 8), 0, 6.02, 0);
  pushShrinePart(goldGeos, new THREE.OctahedronGeometry(0.18, 1), 0, 6.32, 0);

  const lanternPaperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#f59e0b',
      emissiveIntensity: 0.78,
      roughness: 0.45,
      metalness: 0.05,
    }),
  );
  const lanternBulbMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fde047' }));
  const shrineLanternGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.17, 0.44, 10));
  const shrineLanternGroup = new THREE.Group();
  shrineLanternGroup.position.set(-12.5, shrineY, 2);
  shrineLanternGroup.rotation.y = shrineYaw;
  [-1.42, 1.42].forEach((lx, idx) => {
    pushShrinePart(goldGeos, new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6), lx, 3.42, 1.56);
    pushShrinePart(roofGeos, new THREE.CylinderGeometry(0.2, 0.14, 0.08, 8), lx, 3.24, 1.56);
    pushShrinePart(roofGeos, new THREE.CylinderGeometry(0.15, 0.19, 0.07, 8), lx, 2.74, 1.56);
    const body = new THREE.Mesh(shrineLanternGeo, lanternPaperMat);
    body.position.set(lx, 2.99, 1.56);
    const glow = makeGlowSprite('#fbbf24', 1.95, 1.95, 0.72, 2.6, idx * 1.4);
    glow.position.set(lx, 2.99, 1.56);
    shrineLanternGroup.add(body, glow);
  });
  const shrineAltarCrystal = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.2, 0)), crystalMat);
  shrineAltarCrystal.position.set(0, 2.66, -0.26);
  shrineLanternGroup.add(shrineAltarCrystal);
  scene.add(shrineLanternGroup);

  // --- RELOCATED DANAU CAHAYA ARCH BRIDGE: (72, 70) -> (98, 92) (exact y = 0.85..1.55m arch!) ---
  const lbX0 = 72;
  const lbZ0 = 70;
  const lbDx = 98 - lbX0;
  const lbDz = 92 - lbZ0;
  const lbLen = Math.hypot(lbDx, lbDz);
  const lbYaw = Math.atan2(lbDx, lbDz);
  const lakeBridgeRootMat = new THREE.Matrix4()
    .makeTranslation(lbX0, 0, lbZ0)
    .multiply(new THREE.Matrix4().makeRotationY(lbYaw));
  const lbSegCount = 16;
  const lbSegLen = lbLen / lbSegCount;
  for (let s = 0; s < lbSegCount; s++) {
    const t0 = s / lbSegCount;
    const t1 = (s + 1) / lbSegCount;
    const tm = (t0 + t1) * 0.5;
    const ym = 0.85 + 0.7 * Math.sin(tm * Math.PI);
    const slope = (0.7 * Math.PI * Math.cos(tm * Math.PI)) / lbLen;
    const pitch = -Math.atan(slope);
    const zm = tm * lbLen;

    // Arched timber deck + stone curb beams whose top surface matches bridgeDeckY
    pushPartWithRoot(lakeBridgeRootMat, timberGeos, new THREE.BoxGeometry(4.75, 0.22, lbSegLen + 0.16), 0, ym - 0.11, zm, pitch, 0, 0);
    [-2.28, 2.28].forEach((sideX) => {
      pushPartWithRoot(lakeBridgeRootMat, stoneGeos, new THREE.BoxGeometry(0.24, 0.28, lbSegLen + 0.14), sideX, ym - 0.06, zm, pitch, 0, 0);
      pushPartWithRoot(lakeBridgeRootMat, goldGeos, new THREE.BoxGeometry(0.11, 0.1, lbSegLen + 0.12), sideX, ym + 0.92, zm, pitch, 0, 0);
    });
  }
  // Approach stone ramps & submerged stone arch piers
  pushPartWithRoot(lakeBridgeRootMat, stoneGeos, new THREE.BoxGeometry(4.8, 0.3, 1.8), 0, 0.7, -0.7, 0.12, 0, 0);
  pushPartWithRoot(lakeBridgeRootMat, stoneGeos, new THREE.BoxGeometry(4.8, 0.3, 2.2), 0, 0.65, lbLen + 0.85, -0.14, 0, 0);
  [0.18, 0.38, 0.62, 0.82].forEach((pt) => {
    const pyTop = 0.85 + 0.7 * Math.sin(pt * Math.PI) - 0.2;
    const pierH = pyTop - -1.65;
    const pz = pt * lbLen;
    [-1.85, 1.85].forEach((sideX) => {
      pushPartWithRoot(lakeBridgeRootMat, stoneGeos, new THREE.CylinderGeometry(0.32, 0.44, pierH, 8), sideX, -1.65 + pierH * 0.5, pz);
    });
  });
  // Glowing golden posts along the Danau Cahaya Arch Bridge
  const bridgeLanternGroup = new THREE.Group();
  bridgeLanternGroup.position.set(lbX0, 0, lbZ0);
  bridgeLanternGroup.rotation.y = lbYaw;
  const bridgeBulbGeo = trackGeo(new THREE.OctahedronGeometry(0.19, 0));
  [0.05, 0.35, 0.65, 0.95].forEach((pt) => {
    const py = 0.85 + 0.7 * Math.sin(pt * Math.PI);
    const pz = pt * lbLen;
    [-2.28, 2.28].forEach((sideX) => {
      pushPartWithRoot(lakeBridgeRootMat, stoneGeos, new THREE.CylinderGeometry(0.13, 0.16, 1.18, 6), sideX, py + 0.52, pz);
      const bulb = new THREE.Mesh(bridgeBulbGeo, lanternBulbMat);
      bulb.position.set(sideX, py + 1.24, pz);
      bridgeLanternGroup.add(bulb);
    });
  });
  scene.add(bridgeLanternGroup);

  // --- PHYSICAL 3D RUIN CHASM SUSPENSION SKY-BRIDGE: (-82, -5) -> (-82, 14) at y = 11.25m ---
  const sbX = -82;
  const sbZ0 = -5;
  const sbZ1 = 14;
  const sbMidZ = (sbZ0 + sbZ1) * 0.5; // 4.5
  const sbLen = sbZ1 - sbZ0; // 19.0
  const sbDeckTopY = 11.25;

  // North & South stone anchor abutments + 4 carved suspension towers
  [sbZ0 - 0.35, sbZ1 + 0.35].forEach((az) => {
    pushBaked(stoneGeos, new THREE.BoxGeometry(5.3, 0.36, 1.5), sbX, sbDeckTopY - 0.16, az);
    [-2.42, 2.42].forEach((ox) => {
      pushBaked(stoneGeos, new THREE.BoxGeometry(0.86, 4.6, 0.86), sbX + ox, sbDeckTopY + 2.1, az);
      pushBaked(goldGeos, new THREE.BoxGeometry(1.02, 0.22, 1.02), sbX + ox, sbDeckTopY + 4.45, az);
    });
  });
  // Longitudinal support stringers & 21 thick walkable planks whose top sits at y = 11.25m
  [-1.85, 0, 1.85].forEach((ox) => {
    pushBaked(roofGeos, new THREE.BoxGeometry(0.24, 0.22, sbLen + 0.8), sbX + ox, sbDeckTopY - 0.22, sbMidZ);
  });
  for (let pz = sbZ0 - 0.1; pz <= sbZ1 + 0.15; pz += 0.95) {
    pushBaked(timberGeos, new THREE.BoxGeometry(4.56, 0.14, 0.78), sbX, sbDeckTopY - 0.07, pz);
  }
  // Catenary suspension main cables & vertical hanger ropes on both sides (x = -82 ± 2.34)
  const cableSegs = 12;
  for (let c = 0; c < cableSegs; c++) {
    const u0 = c / cableSegs;
    const u1 = (c + 1) / cableSegs;
    const um = (u0 + u1) * 0.5;
    const z0 = sbZ0 - 0.35 + u0 * (sbLen + 0.7);
    const z1 = sbZ0 - 0.35 + u1 * (sbLen + 0.7);
    const sag0 = 4.15 - Math.sin(u0 * Math.PI) * 2.75;
    const sag1 = 4.15 - Math.sin(u1 * Math.PI) * 2.75;
    const segDz = z1 - z0;
    const segDy = sag1 - sag0;
    const segL = Math.hypot(segDz, segDy);
    const segPitch = -Math.atan2(segDy, segDz);
    const cableY = sbDeckTopY + (sag0 + sag1) * 0.5;
    const cableZ = (z0 + z1) * 0.5;
    const cableMat4 = new THREE.Matrix4();
    [-2.34, 2.34].forEach((ox) => {
      localPosTmp.set(sbX + ox, cableY, cableZ);
      localEulerTmp.set(segPitch, 0, 0);
      localQuatTmp.setFromEuler(localEulerTmp);
      localScaleTmp.set(1, 1, 1);
      cableMat4.compose(localPosTmp, localQuatTmp, localScaleTmp);
      pushBakedMatrix(goldGeos, new THREE.BoxGeometry(0.08, 0.08, segL + 0.06), cableMat4);
      // Handrail cable at waist height + vertical dropper hanger
      if (c === 0) {
        pushBaked(timberGeos, new THREE.BoxGeometry(0.1, 0.1, sbLen + 0.6), sbX + ox, sbDeckTopY + 1.05, sbMidZ);
      }
      const hangerTop = sbDeckTopY + (4.15 - Math.sin(um * Math.PI) * 2.75);
      const hangerH = Math.max(0.4, hangerTop - sbDeckTopY);
      pushBaked(roofGeos, new THREE.CylinderGeometry(0.03, 0.03, hangerH, 5), sbX + ox, sbDeckTopY + hangerH * 0.5, cableZ);
    });
  }
  // Glowing violet tower lanterns on the 4 Sky-Bridge towers
  const skyBridgeCrystals = new THREE.Group();
  const towerShardGeo = trackGeo(new THREE.OctahedronGeometry(0.32, 0));
  [sbZ0 - 0.35, sbZ1 + 0.35].forEach((az, zIdx) => {
    [-2.42, 2.42].forEach((ox, xIdx) => {
      const shard = new THREE.Mesh(towerShardGeo, violetCrystalMat);
      shard.position.set(sbX + ox, sbDeckTopY + 4.95, az);
      const glow = makeGlowSprite('#c084fc', 2.4, 2.4, 0.68, 2.5, zIdx * 1.3 + xIdx);
      glow.position.set(sbX + ox, sbDeckTopY + 4.95, az);
      skyBridgeCrystals.add(shard, glow);
    });
  });
  scene.add(skyBridgeCrystals);

  // --- TUNDRA FROZEN RUIN ARCHES & SKY CITADEL CELESTIAL RUINS (baked into static merged meshes!) ---
  const frozenArchSites: [number, number, number][] = [
    [-76, 112, -0.78],
    [-106, 124, 0.55],
    [-86, 144, 1.9],
  ];
  frozenArchSites.forEach(([ax, az, ayaw]) => {
    const ay = groundHeightAt(ax, az);
    const archRoot = new THREE.Matrix4().makeTranslation(ax, ay, az).multiply(new THREE.Matrix4().makeRotationY(ayaw));
    [-2.4, 2.4].forEach((ox) => {
      pushPartWithRoot(archRoot, stoneGeos, new THREE.CylinderGeometry(0.42, 0.54, 5.4, 7), ox, 2.7, 0);
      pushPartWithRoot(archRoot, stoneGeos, new THREE.BoxGeometry(1.2, 0.4, 1.2), ox, 0.2, 0);
    });
    pushPartWithRoot(archRoot, stoneGeos, new THREE.BoxGeometry(6.2, 0.65, 0.9), 0, 5.55, 0);
    pushPartWithRoot(archRoot, goldGeos, new THREE.OctahedronGeometry(0.38, 0), 0, 6.25, 0);
  });

  // Sky Citadel Overlook (+16.8m at (48, -148)) colonnade
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.3;
    if (Math.sin(ang) > 0.72) continue; // keep southern ramp clear
    const cx = 48 + Math.cos(ang) * 10.5;
    const cz = -148 + Math.sin(ang) * 10.5;
    const cy = groundHeightAt(cx, cz);
    pushBaked(stoneGeos, new THREE.CylinderGeometry(0.44, 0.56, 5.6, 8), cx, cy + 2.8, cz);
    pushBaked(goldGeos, new THREE.OctahedronGeometry(0.34, 0), cx, cy + 5.9, cz);
  }

  // Sakura Shrine Arena Torii at SAKURA_BOSS_CENTER & Cliff Shrine Torii at (82, -18)
  const sakuraArenaY = groundHeightAt(SAKURA_BOSS_CENTER.x, SAKURA_BOSS_CENTER.z);
  [
    { tx: SAKURA_BOSS_CENTER.x - 16.5, tz: SAKURA_BOSS_CENTER.z + 11.5, ty: sakuraArenaY, yaw: -0.62, sc: 1.05 },
    { tx: 72.5, tz: -18, ty: groundHeightAt(72.5, -18), yaw: Math.PI / 2, sc: 0.88 },
  ].forEach(({ tx, tz, ty, yaw, sc }) => {
    const tRoot = new THREE.Matrix4().makeTranslation(tx, ty, tz).multiply(new THREE.Matrix4().makeRotationY(yaw));
    [-2.3 * sc, 2.3 * sc].forEach((ox) => {
      pushPartWithRoot(tRoot, woodGeos, new THREE.CylinderGeometry(0.24 * sc, 0.31 * sc, 5.4 * sc, 8), ox, 2.7 * sc, 0);
      pushPartWithRoot(tRoot, roofGeos, new THREE.CylinderGeometry(0.42 * sc, 0.48 * sc, 0.55 * sc, 8), ox, 0.28 * sc, 0);
    });
    pushPartWithRoot(tRoot, woodGeos, new THREE.BoxGeometry(6.2 * sc, 0.36 * sc, 0.38 * sc), 0, 4.35 * sc, 0);
    pushPartWithRoot(tRoot, roofGeos, new THREE.BoxGeometry(7.4 * sc, 0.46 * sc, 0.58 * sc), 0, 5.45 * sc, 0);
  });

  // Add merged static architecture meshes (5 total draw calls across the entire world!)
  const addMerged = (bucket: THREE.BufferGeometry[], mat: THREE.Material) => {
    if (bucket.length === 0) return;
    const merged = mergeGeometries(bucket, false);
    bucket.forEach((g) => g.dispose());
    if (merged) {
      trackGeo(merged);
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
  addMerged(timberGeos, timberBrownMat);

  // --- DANAU CAHAYA ELEVATED FLOATING CRYSTAL ROCK ISLANDS (+14m..+24m) & CASCADING WATERFALL RIBBONS ---
  const floatingIslandSpecs = [
    { x: 136, y: 15.5, z: 78, scale: 1.0, phase: 0.2 },
    { x: 88, y: 19.2, z: 134, scale: 1.18, phase: 1.9 },
    { x: 142, y: 23.0, z: 128, scale: 1.32, phase: 3.6 },
  ];
  const floatRockGeo = trackGeo(
    createSculptedAnimeBoulderGeometry(4.2, 2, {
      stretchY: 1.45,
      mossTop: true,
      stoneColor: '#6f8197',
      topColor: '#3fb984',
      baseShade: '#3d4a5d',
    }),
  );
  const floatRockMat = trackMat(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap, vertexColors: true }));
  const waterfallRibbonMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const waterfallSplashGeo = trackGeo(new THREE.RingGeometry(0.85, 2.65, 24));
  waterfallSplashGeo.rotateX(-Math.PI / 2);
  const floatingIslandsAnim: {
    islandGroup: THREE.Group;
    baseY: number;
    phase: number;
    splash: THREE.Mesh;
    waterfall: THREE.Mesh;
  }[] = [];

  floatingIslandSpecs.forEach((fi) => {
    const islandGroup = new THREE.Group();
    islandGroup.position.set(fi.x, fi.y, fi.z);

    const body = new THREE.Mesh(floatRockGeo, floatRockMat);
    body.scale.set(fi.scale * 1.25, fi.scale * 0.95, fi.scale * 1.15);
    body.castShadow = true;
    islandGroup.add(body);

    const underCone = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(2.6 * fi.scale, 5.4 * fi.scale, 7)),
      stoneMat,
    );
    underCone.rotation.x = Math.PI;
    underCone.position.y = -4.1 * fi.scale;
    islandGroup.add(underCone);

    const coreCrystal = new THREE.Mesh(
      trackGeo(new THREE.OctahedronGeometry(1.15 * fi.scale, 0)),
      crystalMat,
    );
    coreCrystal.scale.set(0.8, 1.8, 0.8);
    coreCrystal.position.set(0, 3.8 * fi.scale, 0);
    const halo = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(3.8 * fi.scale, 0.08, 6, 24)),
      trimGoldMat,
    );
    halo.rotation.x = Math.PI / 2 + 0.16;
    halo.position.y = 0.8 * fi.scale;
    islandGroup.add(coreCrystal, halo);

    const glow = makeGlowSprite('#38bdf8', 7.5 * fi.scale, 7.5 * fi.scale, 0.45, 2.0, fi.phase);
    glow.position.y = -1.5 * fi.scale;
    islandGroup.add(glow);
    scene.add(islandGroup);

    // Cascading waterfall ribbon pouring down to the lake surface (-0.35)
    const wfTopY = fi.y - 0.6 * fi.scale;
    const wfHeight = Math.max(8, wfTopY - -0.35);
    const wfOffX = -2.2 * fi.scale;
    const wfGeo = trackGeo(new THREE.CylinderGeometry(0.42 * fi.scale, 1.05 * fi.scale, wfHeight, 10, 1, true));
    const waterfall = new THREE.Mesh(wfGeo, waterfallRibbonMat);
    waterfall.position.set(fi.x + wfOffX, -0.35 + wfHeight * 0.5, fi.z);
    scene.add(waterfall);

    const splash = new THREE.Mesh(waterfallSplashGeo, waterfallRibbonMat);
    splash.position.set(fi.x + wfOffX, -0.29, fi.z);
    const splashGlow = makeGlowSprite('#e0f2fe', 4.6, 2.4, 0.58, 3.8, fi.phase);
    splashGlow.position.set(fi.x + wfOffX, 0.15, fi.z);
    scene.add(splash, splashGlow);

    floatingIslandsAnim.push({
      islandGroup,
      baseY: fi.y,
      phase: fi.phase,
      splash,
      waterfall,
    });
  });

  // --- BIOME 6: KALDERA NAGA VOLCANIC DRAGON-TOOTH SPIRES, LAVA POOLS & ARENA CRACKS ---
  const basaltMat = trackMat(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap, vertexColors: true }));
  const emberMat = trackMat(new THREE.MeshBasicMaterial({ color: '#f97316' }));
  const monoPositions: { mx: number; my: number; mz: number; angle: number; hScale: number }[] = [];
  // Inner Caldera rim dragon-tooth spires around (0, -205) (leaving southern pass open!)
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2;
    if (Math.sin(angle) > 0.72) continue;
    const mx = BOSS_ARENA_CENTER.x + Math.cos(angle) * 29.5;
    const mz = BOSS_ARENA_CENTER.z + Math.sin(angle) * 29.5;
    monoPositions.push({ mx, my: groundHeightAt(mx, mz), mz, angle, hScale: 1.15 + (i % 3) * 0.28 });
  }
  // Outer northern volcanic badland spires
  const outerVolcanicCoords: [number, number, number][] = [
    [-54, -172, 1.35],
    [-68, -202, 1.55],
    [-42, -234, 1.4],
    [52, -176, 1.3],
    [68, -206, 1.5],
    [44, -236, 1.45],
    [-26, -152, 1.05],
    [24, -154, 1.1],
  ];
  outerVolcanicCoords.forEach(([mx, mz, hScale], idx) => {
    monoPositions.push({ mx, my: groundHeightAt(mx, mz), mz, angle: idx * 0.9, hScale });
  });

  const monoRockGeo = trackGeo(
    createSculptedAnimeBoulderGeometry(2.2, 2, {
      stretchY: 2.55,
      mossTop: false,
      stoneColor: '#43384a',
      baseShade: '#1f1724',
    }),
  );
  monoRockGeo.translate(0, 4.4, 0);
  const monoRocks = new THREE.InstancedMesh(monoRockGeo, basaltMat, monoPositions.length);
  const monoFissureGeo = trackGeo(new THREE.BoxGeometry(0.32, 4.6, 0.68));
  monoFissureGeo.translate(-1.15, 3.4, 0);
  const monoFissures = new THREE.InstancedMesh(monoFissureGeo, emberMat, monoPositions.length);
  monoPositions.forEach((m, idx) => {
    instDummy.position.set(m.mx, m.my, m.mz);
    instDummy.rotation.set(0.08 * ((idx % 3) - 1), -m.angle, 0.1 * ((idx % 2) * 2 - 1));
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

  // Caldera arena glowing magma crack ribbons + outer lava pools
  const lavaMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#ff5500', transparent: true, opacity: 0.88, side: THREE.DoubleSide }),
  );
  const crackGeo = trackGeo(new THREE.PlaneGeometry(0.75, 42));
  const calderaY = groundHeightAt(BOSS_ARENA_CENTER.x, BOSS_ARENA_CENTER.z);
  for (let i = 0; i < 6; i++) {
    const crack = new THREE.Mesh(crackGeo, lavaMat);
    crack.rotation.x = -Math.PI / 2;
    crack.rotation.z = (i / 6) * Math.PI;
    crack.position.set(BOSS_ARENA_CENTER.x, calderaY + 0.05, BOSS_ARENA_CENTER.z);
    scene.add(crack);
  }
  const calderaRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(24.2, 25.4, 48)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.62, side: THREE.DoubleSide })),
  );
  calderaRing.rotation.x = -Math.PI / 2;
  calderaRing.position.set(BOSS_ARENA_CENTER.x, calderaY + 0.06, BOSS_ARENA_CENTER.z);
  scene.add(calderaRing);

  // Outer glowing magma pools outside the arena edge
  const lavaPoolGeo = trackGeo(new THREE.CircleGeometry(7.2, 24));
  lavaPoolGeo.rotateX(-Math.PI / 2);
  [
    [-46, -188],
    [48, -188],
    [-28, -236],
  ].forEach(([lx, lz], idx) => {
    const ly = terrainHeightAt(lx, lz);
    const pool = new THREE.Mesh(lavaPoolGeo, lavaMat);
    pool.position.set(lx, ly + 0.12, lz);
    pool.scale.set(1 + (idx % 2) * 0.25, 1, 0.82);
    const heatGlow = makeGlowSprite('#fb923c', 12, 6, 0.55, 2.2, idx * 1.5);
    heatGlow.position.set(lx, ly + 1.4, lz);
    scene.add(pool, heatGlow);
  });

  // 64 Rising Volcanic Embers across Caldera & Caldera Pass
  const emberCount = isSoftwareGl ? 40 : 64;
  const embersMesh = new THREE.InstancedMesh(
    trackGeo(new THREE.OctahedronGeometry(0.18, 0)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#fb923c' })),
    emberCount,
  );
  embersMesh.frustumCulled = false;
  const emberData: WorldAnimatedProps['emberData'] = [];
  for (let i = 0; i < emberCount; i++) {
    const ang = (i / emberCount) * Math.PI * 2 + (i % 3) * 0.4;
    const rad = 3 + ((i * 11.7) % 44);
    const ex = BOSS_ARENA_CENTER.x + Math.cos(ang) * rad;
    const ez = BOSS_ARENA_CENTER.z + Math.sin(ang) * rad;
    const baseY = groundHeightAt(ex, ez) + 0.35;
    emberData.push({
      x: ex,
      y: baseY + (i % 8) * 1.1,
      z: ez,
      baseY,
      speedY: 1.4 + (i % 5) * 0.35,
      phase: i * 0.7,
    });
  }
  scene.add(embersMesh);

  // --- BIOME 4: NGARAI RERUNTUHAN PILLARS & ARENA RINGS (InstancedMesh) ---
  const ruinCoords: [number, number][] = [
    [-44, -28],
    [-62, -38],
    [-74, -58],
    [-96, -34],
    [-54, 14],
    [-92, -12],
    [-72, -12],
    [-91, 22],
    [-73, 22],
    [-104, -18],
    [RUINS_BOSS_CENTER.x - 16, RUINS_BOSS_CENTER.z - 12],
    [RUINS_BOSS_CENTER.x + 16, RUINS_BOSS_CENTER.z - 12],
    [RUINS_BOSS_CENTER.x - 16, RUINS_BOSS_CENTER.z + 12],
    [RUINS_BOSS_CENTER.x + 16, RUINS_BOSS_CENTER.z + 12],
    [RUINS_BOSS_CENTER.x, RUINS_BOSS_CENTER.z - 19],
    [RUINS_BOSS_CENTER.x, RUINS_BOSS_CENTER.z + 19],
  ];
  const ruinColGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.76, 5.6, 7));
  ruinColGeo.translate(0, 2.8, 0);
  const ruinCols = new THREE.InstancedMesh(ruinColGeo, stoneMat, ruinCoords.length);
  const ruinShardGeo = trackGeo(new THREE.OctahedronGeometry(1.0, 0));
  ruinShardGeo.scale(0.7, 1.85, 0.7);
  ruinShardGeo.translate(0.9, 1.6, 0.4);
  const ruinShards = new THREE.InstancedMesh(ruinShardGeo, violetCrystalMat, ruinCoords.length);
  ruinCoords.forEach(([rx, rz], idx) => {
    const ry = groundHeightAt(rx, rz);
    instDummy.position.set(rx, ry, rz);
    instDummy.rotation.set(0, idx * 0.6, 0);
    instDummy.scale.set(1, 1 + (idx % 3) * 0.26, 1);
    instDummy.updateMatrix();
    ruinCols.setMatrixAt(idx, instDummy.matrix);
    instDummy.scale.set(1, 1, 1);
    instDummy.updateMatrix();
    ruinShards.setMatrixAt(idx, instDummy.matrix);
  });
  ruinCols.computeBoundingSphere();
  ruinShards.computeBoundingSphere();
  scene.add(ruinCols, ruinShards);

  // Glowing violet leyline ribbon along the Ruin Chasm floor (-98, 4.5) -> (-66, 4.5)
  const chasmLeyline = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(30, 1.35)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: '#c084fc',
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  chasmLeyline.rotation.x = -Math.PI / 2;
  chasmLeyline.position.set(-82, -3.72, 4.5);
  scene.add(chasmLeyline);

  // Boss Arena Rings for Lake, Sakura & Ruins matching BOSS_ARENA_CONFIGS radii!
  const islandRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(15.6, 16.5, 44)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.68, side: THREE.DoubleSide })),
  );
  islandRing.rotation.x = -Math.PI / 2;
  islandRing.position.set(
    LAKE_BOSS_CENTER.x,
    groundHeightAt(LAKE_BOSS_CENTER.x, LAKE_BOSS_CENTER.z) + 0.05,
    LAKE_BOSS_CENTER.z,
  );
  scene.add(islandRing);

  const sakuraArenaRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(19.2, 20.2, 44)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#f472b6', transparent: true, opacity: 0.58, side: THREE.DoubleSide })),
  );
  sakuraArenaRing.rotation.x = -Math.PI / 2;
  sakuraArenaRing.position.set(SAKURA_BOSS_CENTER.x, sakuraArenaY + 0.05, SAKURA_BOSS_CENTER.z);
  scene.add(sakuraArenaRing);

  const ruinsArenaY = groundHeightAt(RUINS_BOSS_CENTER.x, RUINS_BOSS_CENTER.z);
  const ruinsArenaRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(20.2, 21.3, 8)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#a855f7', transparent: true, opacity: 0.64, side: THREE.DoubleSide })),
  );
  ruinsArenaRing.rotation.x = -Math.PI / 2;
  ruinsArenaRing.position.set(RUINS_BOSS_CENTER.x, ruinsArenaY + 0.05, RUINS_BOSS_CENTER.z);
  scene.add(ruinsArenaRing);

  // --- BIOME 2 SAKURA CRYSTAL CLUSTERS & BIOME 5 TUNDRA TRANSLUCENT ICE SPIRES (InstancedMesh) ---
  const cS1 = new THREE.OctahedronGeometry(0.95, 0);
  cS1.scale(0.65, 2.5, 0.65);
  cS1.translate(0, 1.8, 0);
  const cS2 = new THREE.OctahedronGeometry(0.72, 0);
  cS2.scale(0.6, 2.0, 0.6);
  cS2.rotateZ(0.38);
  cS2.translate(-0.65, 1.25, 0.25);
  const cS3 = new THREE.OctahedronGeometry(0.68, 0);
  cS3.scale(0.6, 1.9, 0.6);
  cS3.rotateZ(-0.35);
  cS3.rotateY(0.6);
  cS3.translate(0.65, 1.2, -0.2);
  const clusterParts = [toCleanNonIndexed(cS1), toCleanNonIndexed(cS2), toCleanNonIndexed(cS3)];
  const crystalClusterGeo = trackGeo(mergeGeometries(clusterParts, false)!);
  clusterParts.forEach((g) => g.dispose());

  // Sakura Rose-Aether Crystal Clusters
  const sakuraCrystalCoords: [number, number, number][] = [
    [62, -10, 1.15],
    [94, -22, 1.25],
    [84, -6, 1.05],
    [104, -32, 1.3],
    [136, -42, 1.4],
    [124, -68, 1.25],
    [72, -52, 1.15],
    [146, -18, 1.35],
    [98, 12, 1.1],
    [44, -44, 1.0],
  ];
  const sakuraClusters = new THREE.InstancedMesh(crystalClusterGeo, sakuraCrystalMat, sakuraCrystalCoords.length);
  sakuraCrystalCoords.forEach(([cx, cz, sc], idx) => {
    instDummy.position.set(cx, groundHeightAt(cx, cz) - 0.15, cz);
    instDummy.rotation.set(0, idx * 1.1, 0);
    instDummy.scale.setScalar(sc);
    instDummy.updateMatrix();
    sakuraClusters.setMatrixAt(idx, instDummy.matrix);
  });
  sakuraClusters.computeBoundingSphere();
  scene.add(sakuraClusters);

  // Tundra Towering Translucent Ice Crystal Spires
  const tundraIceCoords: [number, number, number][] = [
    [-64, 82, 2.2],
    [-46, 104, 2.4],
    [-78, 96, 2.6],
    [-112, 116, 3.1],
    [-116, 142, 3.3],
    [-86, 152, 2.9],
    [-68, 138, 2.5],
    [-132, 128, 3.4],
    [-102, 164, 3.0],
    [-52, 146, 2.4],
    [-124, 96, 2.7],
    [-36, 86, 1.9],
    [-98, 116, 2.1],
    [-80, 128, 2.0],
  ];
  const tundraIceSpires = new THREE.InstancedMesh(crystalClusterGeo, glacierIceMat, tundraIceCoords.length);
  tundraIceCoords.forEach(([ix, iz, sc], idx) => {
    instDummy.position.set(ix, groundHeightAt(ix, iz) - 0.25, iz);
    instDummy.rotation.set(0, idx * 0.95, 0);
    instDummy.scale.set(sc * 0.95, sc * 1.35, sc * 0.95);
    instDummy.updateMatrix();
    tundraIceSpires.setMatrixAt(idx, instDummy.matrix);
  });
  tundraIceSpires.computeBoundingSphere();
  scene.add(tundraIceSpires);

  // --- GLOWING STONE ROAD LANTERNS ALONG ALL 6 BIOME TRAILS (InstancedMesh) ---
  const lanternCoords: [number, number][] = [
    [-4.5, -26], [4.5, -26], [-4.5, -56], [4.5, -56], [-4.5, -92], [4.5, -92], [-4.5, -132], [4.5, -132], [-5.2, -162], [5.2, -162],
    [22, -102], [42, -102],
    [24, -10], [42, -15], [64, -30], [92, -38],
    [24, 24], [44, 44], [60, 58],
    [-24, -10], [-42, -15], [-68, -30], [-96, -38],
    [-22, 32], [-36, 58], [-48, 82],
  ];
  const lPostGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.22, 2.35, 6));
  lPostGeo.translate(0, 1.175, 0);
  const lanternPosts = new THREE.InstancedMesh(lPostGeo, stoneMat, lanternCoords.length);
  const lGlowGeo = trackGeo(new THREE.OctahedronGeometry(0.3, 0));
  lGlowGeo.translate(0, 2.55, 0);
  const lanternGlows = new THREE.InstancedMesh(lGlowGeo, lanternBulbMat, lanternCoords.length);
  lanternCoords.forEach(([lx, lz], idx) => {
    instDummy.position.set(lx, groundHeightAt(lx, lz), lz);
    instDummy.rotation.set(0, idx * 0.5, 0);
    instDummy.scale.set(1, 1, 1);
    instDummy.updateMatrix();
    lanternPosts.setMatrixAt(idx, instDummy.matrix);
    lanternGlows.setMatrixAt(idx, instDummy.matrix);
  });
  lanternPosts.computeBoundingSphere();
  lanternGlows.computeBoundingSphere();
  scene.add(lanternPosts, lanternGlows);

  // --- INSTANCED ANIME SAKURA, HIGHLAND PINE & BOREAL FROST PINE TREES ---
  const sakuraTreePositions: { x: number; z: number; scale: number; rot: number }[] = [];
  const pineTreePositions: { x: number; z: number; scale: number; rot: number }[] = [];
  const frostPinePositions: { x: number; z: number; scale: number; rot: number }[] = [];

  const treeTotalCandidates = isSoftwareGl ? 240 : 340;
  for (let i = 0; i < treeTotalCandidates; i++) {
    const angle = i * 2.39996;
    const radius = 28 + ((i * 47.3) % 210);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    // Keep Sanctuary, Boss Arenas, Lake Water, Caldera Wastes, Chasm, Bridges & Waypoints clear
    if (z < -134 || Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z) < 54) continue;
    if (Math.hypot(x - LAKE_BOSS_CENTER.x, z - LAKE_BOSS_CENTER.z) < 53) continue;
    if (Math.hypot(x - SAKURA_BOSS_CENTER.x, z - SAKURA_BOSS_CENTER.z) < 23) continue;
    if (Math.hypot(x - RUINS_BOSS_CENTER.x, z - RUINS_BOSS_CENTER.z) < 24) continue;
    if (distToSegment(x, z, -98, 4.5, -66, 4.5) < 11) continue;
    if (distToSegment(x, z, -82, -8, -82, 17) < 7) continue;
    if (distToSegment(x, z, 70, 68, 100, 94) < 7) continue;
    if (
      Math.min(
        distToSegment(x, z, 0, -18, 0, -172),
        distToSegment(x, z, 15, -6, 68, -18),
        distToSegment(x, z, 14, 14, 72, 70),
        distToSegment(x, z, -15, -6, -68, -18),
        distToSegment(x, z, -12, 16, -82, 118),
      ) < 6.2
    ) {
      continue;
    }
    if (WAYPOINT_DEFINITIONS.some((wp) => Math.hypot(x - wp.x, z - wp.z) < 8.5)) continue;

    const scale = 0.88 + ((i * 19) % 38) / 100;
    const rot = (i * 1.37) % (Math.PI * 2);
    if ((x < -20 && z > 48) || Math.hypot(x - TUNDRA_CENTER.x, z - TUNDRA_CENTER.z) < 66) {
      frostPinePositions.push({ x, z, scale, rot });
    } else if (x > 8 && z < 36) {
      sakuraTreePositions.push({ x, z, scale, rot });
    } else {
      pineTreePositions.push({ x, z, scale, rot });
    }
  }

  const dummy = new THREE.Object3D();
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.44, 3.6, 8));
  trunkGeo.translate(0, 1.8, 0);
  const trunkMat = trackMat(new THREE.MeshToonMaterial({ color: '#6b4c3b', gradientMap }));
  const frostTrunkMat = trackMat(new THREE.MeshToonMaterial({ color: '#475569', gradientMap }));

  const sC1 = new THREE.IcosahedronGeometry(2.15, 1);
  sC1.scale(1.18, 0.78, 1.15);
  sC1.translate(0, 4.45, 0);
  const sC2 = new THREE.IcosahedronGeometry(1.55, 1);
  sC2.scale(1.1, 0.75, 1.1);
  sC2.translate(-1.15, 3.85, 0.7);
  const sC3 = new THREE.IcosahedronGeometry(1.45, 1);
  sC3.scale(1.1, 0.75, 1.1);
  sC3.translate(1.05, 4.0, -0.65);
  const sakuraParts = [toCleanNonIndexed(sC1), toCleanNonIndexed(sC2), toCleanNonIndexed(sC3)];
  const sakuraCrownGeo = trackGeo(mergeGeometries(sakuraParts, false)!);
  sakuraParts.forEach((g) => g.dispose());
  const sakuraCrownMat = trackMat(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap }));
  const sakuraTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, sakuraTreePositions.length);
  const sakuraCrowns = new THREE.InstancedMesh(sakuraCrownGeo, sakuraCrownMat, sakuraTreePositions.length);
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
  sakuraTrunks.computeBoundingSphere();
  sakuraCrowns.computeBoundingSphere();
  scene.add(sakuraTrunks, sakuraCrowns);

  const pT1 = new THREE.ConeGeometry(2.25, 2.7, 7);
  pT1.translate(0, 3.1, 0);
  const pT2 = new THREE.ConeGeometry(1.75, 2.5, 7);
  pT2.translate(0, 4.45, 0);
  const pT3 = new THREE.ConeGeometry(1.18, 2.2, 7);
  pT3.translate(0, 5.75, 0);
  const pineParts = [toCleanNonIndexed(pT1), toCleanNonIndexed(pT2), toCleanNonIndexed(pT3)];
  const pineCrownGeo = trackGeo(mergeGeometries(pineParts, false)!);
  pineParts.forEach((g) => g.dispose());
  const pineCrownMat = trackMat(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap }));
  const pineTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, pineTreePositions.length);
  const pineCrowns = new THREE.InstancedMesh(pineCrownGeo, pineCrownMat, pineTreePositions.length);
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

  // Boreal Frost Pine Trees (snow-dusted glacier palette in Tundra Es Utara)
  const frostTrunks = new THREE.InstancedMesh(trunkGeo, frostTrunkMat, frostPinePositions.length);
  const frostCrowns = new THREE.InstancedMesh(pineCrownGeo, pineCrownMat, frostPinePositions.length);
  const frostColors = [new THREE.Color('#e0f2fe'), new THREE.Color('#bae6fd'), new THREE.Color('#7dd3fc')];
  frostPinePositions.forEach((p, idx) => {
    const y = groundHeightAt(p.x, p.z);
    dummy.position.set(p.x, y - 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    frostTrunks.setMatrixAt(idx, dummy.matrix);
    frostCrowns.setMatrixAt(idx, dummy.matrix);
    frostCrowns.setColorAt(idx, frostColors[idx % frostColors.length]);
  });
  frostTrunks.computeBoundingSphere();
  frostCrowns.computeBoundingSphere();
  scene.add(frostTrunks, frostCrowns);

  // --- GPU-ANIMATED ALPHA-MASKED ANIME GRASS TUFTS & LAYERED 5-PETAL WILDFLOWERS ---
  const windUniform = { value: 0 };
  const applyWindSwayShader = (mat: THREE.Material, cacheKey: string) => {
    mat.customProgramCacheKey = () => cacheKey;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = windUniform;
      shader.vertexShader =
        'uniform float uWindTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float hWeight = max(0.0, position.y);
            float sway = (sin(uWindTime * 2.2 + instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.35) * 0.14
              + sin(uWindTime * 4.1 + instanceMatrix[3][0] * 0.85) * 0.03) * hWeight;
            transformed.x += sway;
            transformed.z += sway * 0.5;
          #endif`,
        );
    };
  };

  const grassTuftTex = trackTex(createGrassTuftTexture());
  const grassPlanes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const gp = new THREE.PlaneGeometry(0.66, 0.76);
    gp.rotateY((i * Math.PI) / 3);
    gp.translate(0, 0.38, 0);
    grassPlanes.push(toCleanNonIndexed(gp, true));
  }
  const grassGeo = trackGeo(mergeGeometries(grassPlanes, false)!);
  grassPlanes.forEach((g) => g.dispose());
  const grassMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: '#ffffff',
      map: grassTuftTex,
      alphaTest: 0.42,
      transparent: false,
      side: THREE.DoubleSide,
    }),
  );
  applyWindSwayShader(grassMat, 'aetheria-wind-grass-v3');

  const maxGrassCount = isSoftwareGl ? 720 : 1350;
  const grassCoords: { x: number; z: number; scale: number; rot: number; isSakura: boolean }[] = [];
  for (let i = 0; i < maxGrassCount * 2 && grassCoords.length < maxGrassCount; i++) {
    const ang = i * 2.39996 + 0.5;
    const rad = 22.5 + ((i * 41.3) % 205);
    const gx = Math.cos(ang) * rad;
    const gz = Math.sin(ang) * rad;
    // Skip volcanic caldera, snowy tundra, underwater lake basin, chasm & boss arenas
    if (gz < -128 || Math.hypot(gx - BOSS_ARENA_CENTER.x, gz - BOSS_ARENA_CENTER.z) < 56) continue;
    if ((gx < -20 && gz > 48) || Math.hypot(gx - TUNDRA_CENTER.x, gz - TUNDRA_CENTER.z) < 64) continue;
    if (Math.hypot(gx - LAKE_BOSS_CENTER.x, gz - LAKE_BOSS_CENTER.z) < 51) continue;
    if (Math.hypot(gx - SAKURA_BOSS_CENTER.x, gz - SAKURA_BOSS_CENTER.z) < 21) continue;
    if (Math.hypot(gx - RUINS_BOSS_CENTER.x, gz - RUINS_BOSS_CENTER.z) < 22) continue;
    if (terrainHeightAt(gx, gz) < -0.25) continue;
    if (distToSegment(gx, gz, 0, -18, 0, -135) < 4.5) continue;
    grassCoords.push({
      x: gx,
      z: gz,
      scale: 0.78 + ((i * 13) % 58) / 100,
      rot: (i * 1.1) % Math.PI,
      isSakura: gx > 12 && gz < 32,
    });
  }

  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassCoords.length);
  const grassPalette = [new THREE.Color('#4ade80'), new THREE.Color('#65a30d'), new THREE.Color('#22c55e')];
  const sakuraGrassPalette = [new THREE.Color('#86efac'), new THREE.Color('#a3e635'), new THREE.Color('#4ade80')];
  grassCoords.forEach((g, idx) => {
    dummy.position.set(g.x, groundHeightAt(g.x, g.z) - 0.04, g.z);
    dummy.rotation.set(0, g.rot, 0);
    dummy.scale.setScalar(g.scale);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(idx, dummy.matrix);
    const pal = g.isSakura ? sakuraGrassPalette : grassPalette;
    grassMesh.setColorAt(idx, pal[idx % pal.length]);
  });
  grassMesh.computeBoundingSphere();
  scene.add(grassMesh);

  const flowerTex = trackTex(createFlowerBlossomTexture());
  const flowerStemTex = trackTex(createFlowerStemTexture());
  const fOuter = new THREE.PlaneGeometry(0.36, 0.36);
  fOuter.rotateX(-Math.PI * 0.38);
  fOuter.translate(0, 0.31, 0.02);
  const fInner = new THREE.PlaneGeometry(0.25, 0.25);
  fInner.rotateY(Math.PI / 5);
  fInner.rotateX(-Math.PI * 0.44);
  fInner.translate(0, 0.34, 0.02);
  const fParts = [toCleanNonIndexed(fOuter, true), toCleanNonIndexed(fInner, true)];
  const flowerGeo = trackGeo(mergeGeometries(fParts, false)!);
  fParts.forEach((g) => g.dispose());
  const flowerMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: '#ffffff',
      map: flowerTex,
      alphaTest: 0.42,
      transparent: false,
      side: THREE.DoubleSide,
    }),
  );
  applyWindSwayShader(flowerMat, 'aetheria-wind-flower-v3');

  const fs1 = new THREE.PlaneGeometry(0.24, 0.33);
  fs1.rotateY(Math.PI / 4);
  fs1.translate(0, 0.165, 0);
  const fs2 = new THREE.PlaneGeometry(0.24, 0.33);
  fs2.rotateY(-Math.PI / 4);
  fs2.translate(0, 0.165, 0);
  const stemParts = [toCleanNonIndexed(fs1, true), toCleanNonIndexed(fs2, true)];
  const flowerStemGeo = trackGeo(mergeGeometries(stemParts, false)!);
  stemParts.forEach((g) => g.dispose());
  const flowerStemMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: '#ffffff',
      map: flowerStemTex,
      alphaTest: 0.42,
      transparent: false,
      side: THREE.DoubleSide,
    }),
  );
  applyWindSwayShader(flowerStemMat, 'aetheria-wind-flower-stem-v3');

  const flowerCount = Math.min(isSoftwareGl ? 140 : 270, Math.floor(grassCoords.length / 5));
  const flowersMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const flowerStemsMesh = new THREE.InstancedMesh(flowerStemGeo, flowerStemMat, flowerCount);
  const flowerColors = [
    new THREE.Color('#f472b6'),
    new THREE.Color('#fde047'),
    new THREE.Color('#ffffff'),
    new THREE.Color('#38bdf8'),
  ];
  for (let i = 0; i < flowerCount; i++) {
    const g = grassCoords[i * 5];
    dummy.position.set(g.x + 0.25, groundHeightAt(g.x + 0.25, g.z) - 0.02, g.z);
    dummy.rotation.set(0, i * 0.8, 0);
    dummy.scale.setScalar(0.95 + (i % 3) * 0.2);
    dummy.updateMatrix();
    flowersMesh.setMatrixAt(i, dummy.matrix);
    flowersMesh.setColorAt(i, flowerColors[i % flowerColors.length]);
    flowerStemsMesh.setMatrixAt(i, dummy.matrix);
  }
  flowersMesh.computeBoundingSphere();
  flowerStemsMesh.computeBoundingSphere();
  scene.add(flowerStemsMesh, flowersMesh);

  // --- INSTANCED SCULPTED ANIME CLIFF & RIM BOULDERS ---
  const rockGeo = trackGeo(
    createSculptedAnimeBoulderGeometry(1.5, 2, {
      stretchY: 0.92,
      mossTop: true,
      stoneColor: '#8e9bae',
      topColor: '#63a652',
      baseShade: '#535f71',
    }),
  );
  const rockMat = trackMat(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap, vertexColors: true }));
  const rockCount = 96;
  const rocksMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const rockPalette = [new THREE.Color('#eef2f6'), new THREE.Color('#dce4ef'), new THREE.Color('#f4f7fb')];
  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2;
    const isRim = i < 52;
    const rad = isRim ? WORLD_PLAYABLE_RADIUS - 6 + (i % 4) * 4 : 34 + ((i * 37) % 185);
    const rx = Math.cos(angle) * rad;
    const rz = Math.sin(angle) * rad;
    const ry = groundHeightAt(rx, rz);
    dummy.position.set(rx, ry + (isRim ? 2.4 : 0.4), rz);
    dummy.rotation.set(((i % 3) - 1) * 0.14, i * 0.9, (((i + 1) % 3) - 1) * 0.1);
    const s = isRim ? 4.4 + (i % 3) * 1.4 : 0.8 + (i % 4) * 0.42;
    dummy.scale.set(s * 1.2, s * 0.88, s);
    dummy.updateMatrix();
    rocksMesh.setMatrixAt(i, dummy.matrix);
    rocksMesh.setColorAt(i, rockPalette[i % rockPalette.length]);
  }
  rocksMesh.computeBoundingSphere();
  scene.add(rocksMesh);

  // --- DRIFTING ANIME SAKURA PETALS & TUNDRA SNOWFLAKES ---
  const petalCount = isSoftwareGl ? 48 : 72;
  const petalGeo = trackGeo(new THREE.PlaneGeometry(0.24, 0.15));
  const petalMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#fbcfe8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const petalsMesh = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
  petalsMesh.frustumCulled = false;
  const petalData: WorldAnimatedProps['petalData'] = [];
  for (let i = 0; i < petalCount; i++) {
    const inDeepSakura = i >= 24;
    const x = inDeepSakura ? 32 + ((i * 29.7) % 118) : -24 + ((i * 19.3) % 72);
    const z = inDeepSakura ? -76 + ((i * 23.1) % 96) : -36 + ((i * 17.9) % 64);
    const groundY = groundHeightAt(x, z);
    const y = groundY + 1.5 + (i % 9);
    petalData.push({
      x,
      y,
      z,
      groundY,
      speedY: 0.52 + (i % 5) * 0.12,
      phase: (i * 0.83) % (Math.PI * 2),
    });
  }
  scene.add(petalsMesh);

  // Boreal Tundra drifting snowflakes (animated inside updateWorldExtras)
  const snowCount = isSoftwareGl ? 32 : 52;
  const snowMesh = new THREE.InstancedMesh(
    trackGeo(new THREE.OctahedronGeometry(0.13, 0)),
    trackMat(new THREE.MeshBasicMaterial({ color: '#f0f9ff', transparent: true, opacity: 0.86 })),
    snowCount,
  );
  snowMesh.frustumCulled = false;
  const snowData = Array.from({ length: snowCount }, (_, i) => {
    const ang = (i / snowCount) * Math.PI * 2;
    const rad = 6 + ((i * 13.7) % 58);
    const sx = TUNDRA_CENTER.x + Math.cos(ang) * rad;
    const sz = TUNDRA_CENTER.z + Math.sin(ang) * rad;
    const groundY = groundHeightAt(sx, sz);
    return {
      x: sx,
      z: sz,
      groundY,
      heightSpan: 11,
      speedY: 0.9 + (i % 4) * 0.25,
      phase: i * 0.61,
    };
  });
  scene.add(snowMesh);

  // --- STYLIZED ANIME SKY CLOUDS ACROSS -300..300 DRIFT BOUNDS ---
  const cloudCount = 34;
  const cloudGeo = trackGeo(new THREE.IcosahedronGeometry(6.8, 1));
  const cloudMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
      fog: false,
    }),
  );
  const cloudsMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudsMesh.frustumCulled = false;
  const cloudPositions: WorldAnimatedProps['cloudPositions'] = [];
  for (let i = 0; i < cloudCount; i++) {
    const ang = (i / cloudCount) * Math.PI * 2;
    const dist = 85 + (i % 6) * 38;
    cloudPositions.push({
      x: Math.cos(ang) * dist,
      y: 58 + (i % 5) * 9,
      z: Math.sin(ang) * dist,
      sx: 2.6 + (i % 3) * 1.0,
      sy: 0.72 + (i % 2) * 0.28,
      sz: 1.6 + (i % 3) * 0.5,
      speed: 0.55 + (i % 3) * 0.28,
    });
  }
  scene.add(cloudsMesh);

  // --- 6 CRYSTAL WAYPOINT SPIRES (WAYPOINT_DEFINITIONS) ---
  const wpPedestalLowGeo = trackGeo(new THREE.CylinderGeometry(1.45, 1.72, 0.34, 8));
  const wpPedestalHighGeo = trackGeo(new THREE.CylinderGeometry(0.95, 1.18, 0.42, 8));
  const wpFinGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.65, 0.36));
  const wpCrystalGeo = trackGeo(new THREE.OctahedronGeometry(0.56, 0));
  wpCrystalGeo.scale(0.78, 1.85, 0.78);
  const wpRingGeo = trackGeo(new THREE.TorusGeometry(1.12, 0.055, 8, 28));
  const wpFloorRingGeo = trackGeo(new THREE.RingGeometry(1.55, 1.92, 32));
  wpFloorRingGeo.rotateX(-Math.PI / 2);
  const wpBeaconCylGeo = trackGeo(new THREE.CylinderGeometry(0.52, 0.92, 7.2, 16, 1, true));

  const waypointInternals: {
    node: WorldWaypointNode;
    accentColor: string;
    crystalMat: THREE.MeshStandardMaterial;
    ringMat: THREE.MeshBasicMaterial;
    beaconMesh: THREE.Mesh;
    floorRing: THREE.Mesh;
    glowSprite: THREE.Sprite;
  }[] = [];

  const applyWaypointVisualState = (entry: (typeof waypointInternals)[number], unlocked: boolean) => {
    entry.node.unlocked = unlocked;
    if (unlocked) {
      entry.crystalMat.color.set(entry.accentColor);
      entry.crystalMat.emissive.set(entry.accentColor);
      entry.crystalMat.emissiveIntensity = 1.15;
      entry.ringMat.color.set(entry.accentColor);
      entry.ringMat.opacity = 0.92;
      entry.beaconMesh.visible = true;
      entry.floorRing.visible = true;
      entry.glowSprite.visible = true;
    } else {
      entry.crystalMat.color.set('#d97706');
      entry.crystalMat.emissive.set('#b45309');
      entry.crystalMat.emissiveIntensity = 0.35;
      entry.ringMat.color.set('#d97706');
      entry.ringMat.opacity = 0.45;
      entry.beaconMesh.visible = false;
      entry.floorRing.visible = false;
      entry.glowSprite.visible = false;
    }
  };

  const waypoints: WorldWaypointNode[] = WAYPOINT_DEFINITIONS.map((wp, idx) => {
    const wy = groundHeightAt(wp.x, wp.z);
    const root = new THREE.Group();
    root.position.set(wp.x, wy, wp.z);

    const pedLow = new THREE.Mesh(wpPedestalLowGeo, stoneMat);
    pedLow.position.y = 0.17;
    pedLow.receiveShadow = true;
    pedLow.castShadow = true;
    const pedHigh = new THREE.Mesh(wpPedestalHighGeo, stoneMat);
    pedHigh.position.y = 0.52;
    pedHigh.castShadow = true;
    root.add(pedLow, pedHigh);

    for (let f = 0; f < 4; f++) {
      const fang = (f * Math.PI) / 2 + Math.PI / 4;
      const fin = new THREE.Mesh(wpFinGeo, trimGoldMat);
      fin.position.set(Math.cos(fang) * 1.18, 1.35, Math.sin(fang) * 1.18);
      fin.rotation.y = -fang + Math.PI / 2;
      fin.rotation.x = -0.18;
      root.add(fin);
    }

    const wpCrystalMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: wp.accentColor,
        emissive: wp.accentColor,
        emissiveIntensity: 1.15,
        roughness: 0.12,
        metalness: 0.25,
      }),
    );
    const crystal = new THREE.Mesh(wpCrystalGeo, wpCrystalMat);
    crystal.position.y = 2.45;

    const wpRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: wp.accentColor,
        transparent: true,
        opacity: 0.92,
      }),
    );
    const ring = new THREE.Mesh(wpRingGeo, wpRingMat);
    ring.position.y = 2.45;
    ring.rotation.x = Math.PI / 2 + 0.28;

    const beaconMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: wp.accentColor,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const beaconMesh = new THREE.Mesh(wpBeaconCylGeo, beaconMat);
    beaconMesh.position.y = 4.2;

    const floorRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: wp.accentColor,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const floorRing = new THREE.Mesh(wpFloorRingGeo, floorRingMat);
    floorRing.position.y = 0.05;

    const glowSprite = makeGlowSprite(wp.accentColor, 4.6, 5.4, 0.58, 2.4, idx * 0.9);
    glowSprite.position.y = 2.45;

    root.add(crystal, ring, beaconMesh, floorRing, glowSprite);
    scene.add(root);

    const isUnlocked = unlockedWaypointSet.has(wp.id);
    const node: WorldWaypointNode = {
      id: wp.id,
      name: wp.name,
      zoneId: wp.zoneId,
      x: wp.x,
      y: wy,
      z: wp.z,
      unlocked: isUnlocked,
      root,
      crystal,
      ring,
    };

    const internal = {
      node,
      accentColor: wp.accentColor,
      crystalMat: wpCrystalMat,
      ringMat: wpRingMat,
      beaconMesh,
      floorRing,
      glowSprite,
    };
    applyWaypointVisualState(internal, isUnlocked);
    waypointInternals.push(internal);
    return node;
  });

  const setWaypointUnlocked = (waypointId: string, unlocked: boolean) => {
    const found = waypointInternals.find((w) => w.node.id === waypointId);
    if (found) {
      applyWaypointVisualState(found, unlocked);
    }
  };

  // --- 6 GLOWING VERTICAL AERO UPDRAFT WIND CURRENTS ---
  const helicalWindTex = trackTex(createHelicalWindTexture());
  const updraftOuterMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: helicalWindTex,
      color: '#6ee7b7',
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const updraftInnerMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: helicalWindTex,
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.46,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const updraftRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#a7f3d0',
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const updraftBaseRingGeo = trackGeo(new THREE.RingGeometry(1.6, 3.25, 32));
  updraftBaseRingGeo.rotateX(-Math.PI / 2);
  const updraftWispTorusGeo = trackGeo(new THREE.TorusGeometry(2.35, 0.055, 6, 28));
  updraftWispTorusGeo.rotateX(Math.PI / 2);
  const updraftCylUnitOuter = trackGeo(new THREE.CylinderGeometry(3.05, 2.55, 1, 20, 1, true));
  const updraftCylUnitMid = trackGeo(new THREE.CylinderGeometry(2.15, 1.75, 1, 18, 1, true));
  const updraftCylUnitCore = trackGeo(new THREE.CylinderGeometry(1.18, 0.95, 1, 16, 1, true));

  const updraftSpecs = [
    { id: 'updraft_sakura_cliff', x: 54, z: -26, radius: 3.4, height: 17.5, boostVy: 17.5 },
    { id: 'updraft_lake_overlook', x: 68, z: 76, radius: 3.4, height: 18.5, boostVy: 18.0 },
    { id: 'updraft_ruin_chasm', x: -76.5, z: 4.5, radius: 3.4, height: 19.5, boostVy: 19.5 },
    { id: 'updraft_tundra_ridge', x: -66, z: 94, radius: 3.4, height: 18.5, boostVy: 18.5 },
    { id: 'updraft_sky_citadel', x: 36, z: -122, radius: 3.4, height: 20.0, boostVy: 19.5 },
    { id: 'updraft_caldera_pass', x: 14, z: -166, radius: 3.4, height: 16.5, boostVy: 17.0 },
  ];

  const updraftAnimEntries: {
    outerCyl: THREE.Mesh;
    midCyl: THREE.Mesh;
    coreCyl: THREE.Mesh;
    risingRings: THREE.Mesh[];
    height: number;
    phase: number;
  }[] = [];

  const updrafts: WorldUpdraftCurrent[] = updraftSpecs.map((u, idx) => {
    const uy = groundHeightAt(u.x, u.z);
    const root = new THREE.Group();
    root.position.set(u.x, uy, u.z);

    const baseRing = new THREE.Mesh(updraftBaseRingGeo, updraftRingMat);
    baseRing.position.y = 0.08;
    root.add(baseRing);

    const outerCyl = new THREE.Mesh(updraftCylUnitOuter, updraftOuterMat);
    outerCyl.scale.set(1, u.height * 0.92, 1);
    outerCyl.position.y = u.height * 0.46;

    const midCyl = new THREE.Mesh(updraftCylUnitMid, updraftInnerMat);
    midCyl.scale.set(1, u.height * 0.82, 1);
    midCyl.position.y = u.height * 0.42;

    const coreCyl = new THREE.Mesh(updraftCylUnitCore, updraftOuterMat);
    coreCyl.scale.set(1, u.height * 0.72, 1);
    coreCyl.position.y = u.height * 0.37;

    const risingRings: THREE.Mesh[] = [];
    for (let r = 0; r < 3; r++) {
      const rMesh = new THREE.Mesh(updraftWispTorusGeo, updraftRingMat);
      rMesh.position.y = ((r + 0.3) / 3) * u.height;
      root.add(rMesh);
      risingRings.push(rMesh);
    }

    root.add(outerCyl, midCyl, coreCyl);
    scene.add(root);

    updraftAnimEntries.push({
      outerCyl,
      midCyl,
      coreCyl,
      risingRings,
      height: u.height,
      phase: idx * 1.15,
    });

    return {
      id: u.id,
      x: u.x,
      y: uy,
      z: u.z,
      radius: u.radius,
      height: u.height,
      boostVy: u.boostVy,
      root,
    };
  });

  // --- ABYSSAL RIFT PORTAL AT ABYSSAL_RIFT_CENTER (-14, -10) ---
  const riftX = ABYSSAL_RIFT_CENTER.x;
  const riftZ = ABYSSAL_RIFT_CENTER.z;
  const riftY = groundHeightAt(riftX, riftZ);
  const riftRoot = new THREE.Group();
  riftRoot.position.set(riftX, riftY, riftZ);
  riftRoot.rotation.y = Math.atan2(-riftX, -riftZ);

  const riftDaisLow = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.85, 4.35, 0.32, 10)), obsidianMat);
  riftDaisLow.position.y = 0.16;
  riftDaisLow.receiveShadow = true;
  const riftDaisHigh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.1, 3.45, 0.28, 10)), obsidianMat);
  riftDaisHigh.position.y = 0.44;
  const riftFloorRune = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(3.2, 3.72, 36)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: '#f43f5e',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  riftFloorRune.rotation.x = -Math.PI / 2;
  riftFloorRune.position.y = 0.34;
  riftRoot.add(riftDaisLow, riftDaisHigh, riftFloorRune);

  // Twin obsidian crescent pillars framing the Rift Gate
  const crescentHornGeo = trackGeo(new THREE.TorusGeometry(3.15, 0.36, 8, 22, Math.PI * 0.74));
  const riftCrimsonShardMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fb7185',
      emissive: '#e11d48',
      emissiveIntensity: 1.05,
      roughness: 0.18,
      metalness: 0.3,
    }),
  );
  [-1, 1].forEach((side) => {
    const horn = new THREE.Mesh(crescentHornGeo, obsidianMat);
    horn.position.set(side * 0.55, 3.35, 0);
    horn.rotation.z = side === -1 ? Math.PI * 0.63 : -Math.PI * 0.37;
    horn.castShadow = true;
    riftRoot.add(horn);

    const baseFang = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.62, 2.4, 6)), obsidianMat);
    baseFang.position.set(side * 3.15, 1.4, 0.25);
    baseFang.rotation.z = -side * 0.18;
    const shard = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.32, 0)), riftCrimsonShardMat);
    shard.scale.set(0.75, 1.75, 0.75);
    shard.position.set(side * 3.35, 3.65, 0.2);
    riftRoot.add(baseFang, shard);
  });

  // Swirling crimson-violet vortex disc + rotating runic portalRing
  const abyssVortexTex = trackTex(createAbyssalVortexTexture());
  const riftVortexDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(2.45, 36)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: abyssVortexTex,
        transparent: true,
        opacity: 0.94,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  riftVortexDisc.position.set(0, 3.35, 0);
  riftRoot.add(riftVortexDisc);

  const abyssPortalRingGroup = new THREE.Group();
  abyssPortalRingGroup.position.set(0, 3.35, 0);
  const abyssOuterTorus = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.62, 0.13, 8, 32)),
    riftCrimsonShardMat,
  );
  const abyssInnerTorus = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.22, 0.075, 8, 28)),
    violetCrystalMat,
  );
  abyssPortalRingGroup.add(abyssOuterTorus, abyssInnerTorus);
  const runeToothGeo = trackGeo(new THREE.OctahedronGeometry(0.22, 0));
  for (let t = 0; t < 8; t++) {
    const a = (t / 8) * Math.PI * 2;
    const tooth = new THREE.Mesh(runeToothGeo, t % 2 === 0 ? riftCrimsonShardMat : violetCrystalMat);
    tooth.position.set(Math.cos(a) * 2.84, Math.sin(a) * 2.84, 0);
    tooth.rotation.z = a;
    abyssPortalRingGroup.add(tooth);
  }
  riftRoot.add(abyssPortalRingGroup);

  const riftOuterGlow = makeGlowSprite('#a855f7', 7.8, 7.8, 0.66, 2.5, 0.4);
  riftOuterGlow.position.set(0, 3.35, 0);
  const riftCoreGlow = makeGlowSprite('#f43f5e', 4.6, 4.6, 0.62, 3.6, 1.7);
  riftCoreGlow.position.set(0, 3.35, 0);
  riftRoot.add(riftOuterGlow, riftCoreGlow);
  scene.add(riftRoot);

  const abyssalRift: WorldAbyssalRift = {
    x: riftX,
    y: riftY,
    z: riftZ,
    radius: 3.8,
    root: riftRoot,
    portalRing: abyssPortalRingGroup,
  };

  // --- 12 TREASURE CHESTS ACROSS ALL 6 BIOMES (Including 6 Guarded Elite Chests & High-Plateau Glider Chests!) ---
  const chestWoodMat = trackMat(new THREE.MeshToonMaterial({ color: '#6b3a24', gradientMap }));
  const chestDarkTrimMat = trackMat(new THREE.MeshToonMaterial({ color: '#3b2116', gradientMap }));
  const chestGoldMat = trackMat(new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.24, metalness: 0.82 }));
  const chestCrystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: '#06b6d4',
      emissiveIntensity: 0.85,
      roughness: 0.14,
      metalness: 0.25,
    }),
  );
  const chestLockedSealMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#f43f5e',
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const chestLockedBarrierMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#a855f7',
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const chestBeaconMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.92 }));
  const chestHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: glowSpriteTex,
      color: '#38bdf8',
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );

  const chestBaseGeo = trackGeo(createBeveledChestBaseGeometry());
  const chestRimGeo = trackGeo(new THREE.BoxGeometry(1.24, 0.06, 0.84));
  const chestBaseStrapGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.56, 0.84));
  const chestLidArchGeo = trackGeo(new THREE.CylinderGeometry(0.4, 0.4, 1.2, 16, 1, false, 0, Math.PI));
  chestLidArchGeo.rotateZ(Math.PI / 2);
  const chestLidFloorGeo = trackGeo(new THREE.BoxGeometry(1.18, 0.05, 0.78));
  const chestLidBandGeo = trackGeo(new THREE.CylinderGeometry(0.416, 0.416, 0.1, 16, 1, false, 0, Math.PI));
  chestLidBandGeo.rotateZ(Math.PI / 2);
  const chestLidRimGeo = trackGeo(new THREE.CylinderGeometry(0.412, 0.412, 0.06, 16, 1, false, 0, Math.PI));
  chestLidRimGeo.rotateZ(Math.PI / 2);
  const chestLockGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.26, 0.08));
  const chestLockTongueGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.12, 0.06));
  const chestLockGemGeo = trackGeo(new THREE.OctahedronGeometry(0.1, 0));
  chestLockGemGeo.scale(0.85, 1.25, 0.65);
  const chestBeaconGeo = trackGeo(new THREE.OctahedronGeometry(0.22, 0));
  const chestBeaconRingGeo = trackGeo(new THREE.TorusGeometry(0.32, 0.024, 6, 16));
  const chestHaloGeo = trackGeo(new THREE.PlaneGeometry(2.35, 2.35));
  chestHaloGeo.rotateX(-Math.PI / 2);
  const chestSealRingGeo = trackGeo(new THREE.RingGeometry(1.38, 1.72, 28));
  chestSealRingGeo.rotateX(-Math.PI / 2);
  const chestSealCylGeo = trackGeo(new THREE.CylinderGeometry(1.28, 1.48, 1.55, 14, 1, true));

  const chestSpawns: {
    id: string;
    label: string;
    x: number;
    z: number;
    gold: number;
    xp: number;
    guarded?: boolean;
  }[] = [
    { id: 'chest_plaza_east', label: 'Peti Bekal Alun-Alun', x: 11.5, z: 9.5, gold: 110, xp: 60 },
    { id: 'chest_north_gate', label: 'Peti Gerbang Torii', x: -14, z: -32, gold: 150, xp: 85 },
    { id: 'chest_sakura_grove', label: 'Peti Segel Hutan Sakura', x: 56, z: -42, gold: 240, xp: 145, guarded: true },
    { id: 'chest_sakura_cliff', label: 'Peti Puncak Tebing Sakura', x: 88, z: -12, gold: 260, xp: 160 },
    { id: 'chest_lake_camp', label: 'Peti Segel Pesisir Cahaya', x: 54, z: 92, gold: 275, xp: 165, guarded: true },
    { id: 'chest_lake_sanctum', label: 'Peti Dermaga Selatan Danau', x: 156, z: 68, gold: 230, xp: 140 },
    { id: 'chest_ruins_camp', label: 'Peti Segel Lembah Reruntuhan', x: -58, z: -48, gold: 295, xp: 180, guarded: true },
    { id: 'chest_ruins_south_mesa', label: 'Peti Mesa Selatan Langit', x: -82, z: 31, gold: 340, xp: 210 },
    { id: 'chest_tundra_camp', label: 'Peti Segel Padang Beku', x: -48, z: 118, gold: 350, xp: 220, guarded: true },
    { id: 'chest_tundra_peak', label: 'Peti Segel Puncak Boreal', x: -104, z: 138, gold: 390, xp: 245, guarded: true },
    { id: 'chest_sky_citadel', label: 'Peti Benteng Langit Kuno', x: 48, z: -152, gold: 420, xp: 265 },
    { id: 'chest_caldera_camp', label: 'Peti Segel Kaldera Naga', x: -36, z: -154, gold: 460, xp: 290, guarded: true },
  ];

  const chestInternals: {
    chest: WorldChest;
    halo: THREE.Mesh;
    sealGroup: THREE.Group | null;
  }[] = [];

  const chests: WorldChest[] = chestSpawns.map((c) => {
    const cy = groundHeightAt(c.x, c.z);
    const isOpened = openedChestSet.has(c.id);
    const isLocked = Boolean(c.guarded && !isOpened);

    const root = new THREE.Group();
    root.position.set(c.x, cy, c.z);
    root.rotation.y = Math.atan2(-c.x, -c.z);

    const base = new THREE.Mesh(chestBaseGeo, chestWoodMat);
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);

    const rim = new THREE.Mesh(chestRimGeo, chestDarkTrimMat);
    rim.position.y = 0.55;
    root.add(rim);

    [-0.36, 0.36].forEach((sx) => {
      const strap = new THREE.Mesh(chestBaseStrapGeo, chestGoldMat);
      strap.position.set(sx, 0.28, 0);
      root.add(strap);
    });

    const lockPlate = new THREE.Mesh(chestLockGeo, chestGoldMat);
    lockPlate.position.set(0, 0.46, 0.42);
    const lockGem = new THREE.Mesh(chestLockGemGeo, chestCrystalMat);
    lockGem.position.set(0, 0.46, 0.46);
    root.add(lockPlate, lockGem);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.57, -0.4);
    const lidArch = new THREE.Mesh(chestLidArchGeo, chestWoodMat);
    lidArch.position.set(0, 0, 0.4);
    lidArch.castShadow = true;
    const lidFloor = new THREE.Mesh(chestLidFloorGeo, chestDarkTrimMat);
    lidFloor.position.set(0, 0.025, 0.4);
    const lidTongue = new THREE.Mesh(chestLockTongueGeo, chestGoldMat);
    lidTongue.position.set(0, 0.04, 0.81);
    lidPivot.add(lidArch, lidFloor, lidTongue);

    [-0.36, 0.36].forEach((sx) => {
      const band = new THREE.Mesh(chestLidBandGeo, chestGoldMat);
      band.position.set(sx, 0, 0.4);
      lidPivot.add(band);
    });
    [-0.575, 0.575].forEach((sx) => {
      const rimArch = new THREE.Mesh(chestLidRimGeo, chestGoldMat);
      rimArch.position.set(sx, 0, 0.4);
      lidPivot.add(rimArch);
    });
    if (isOpened) {
      lidPivot.rotation.x = -1.15;
    }
    root.add(lidPivot);

    const beacon = new THREE.Mesh(chestBeaconGeo, chestBeaconMat);
    beacon.position.set(0, 1.55, 0);
    const beaconRing = new THREE.Mesh(chestBeaconRingGeo, chestCrystalMat);
    beaconRing.rotation.x = Math.PI / 3;
    beacon.add(beaconRing);
    beacon.visible = !isOpened;
    root.add(beacon);

    const groundHalo = new THREE.Mesh(chestHaloGeo, chestHaloMat);
    groundHalo.position.set(0, 0.04, 0);
    groundHalo.visible = !isOpened && !isLocked;
    root.add(groundHalo);

    let sealGroup: THREE.Group | null = null;
    if (c.guarded) {
      sealGroup = new THREE.Group();
      const sealRing = new THREE.Mesh(chestSealRingGeo, chestLockedSealMat);
      sealRing.position.y = 0.06;
      const sealBarrier = new THREE.Mesh(chestSealCylGeo, chestLockedBarrierMat);
      sealBarrier.position.y = 0.8;
      sealGroup.add(sealRing, sealBarrier);
      sealGroup.visible = isLocked;
      root.add(sealGroup);
    }

    scene.add(root);
    const chestObj: WorldChest = {
      id: c.id,
      label: c.label,
      x: c.x,
      y: cy,
      z: c.z,
      goldReward: c.gold,
      xpReward: c.xp,
      opened: isOpened,
      locked: isLocked,
      guardPackCenter: c.guarded ? { x: c.x, z: c.z, radius: 18 } : undefined,
      root,
      lidPivot,
      beacon,
    };
    chestInternals.push({ chest: chestObj, halo: groundHalo, sealGroup });
    return chestObj;
  });

  const setChestLocked = (chestId: string, locked: boolean) => {
    const entry = chestInternals.find((e) => e.chest.id === chestId);
    if (!entry) return;
    const nextLocked = entry.chest.opened ? false : locked;
    entry.chest.locked = nextLocked;
    if (entry.sealGroup) {
      entry.sealGroup.visible = nextLocked;
    }
    entry.halo.visible = !entry.chest.opened && !nextLocked;
  };

  // --- NPC MASTER ELARA & SCULPTED BLACKSMITH FORGE (-6.5, y, -3.5) ---
  const elaraX = -6.5;
  const elaraZ = -3.5;
  const elaraY = groundHeightAt(elaraX, elaraZ);
  const elaraRoot = new THREE.Group();
  elaraRoot.position.set(elaraX, elaraY, elaraZ);
  elaraRoot.rotation.y = 0.65;

  const elaraRobeMat = trackMat(new THREE.MeshToonMaterial({ color: '#9f1239', gradientMap }));
  const elaraApronMat = trackMat(new THREE.MeshToonMaterial({ color: '#451a03', gradientMap }));
  const elaraSkinMat = trackMat(new THREE.MeshToonMaterial({ color: '#fde0c8', gradientMap }));
  const elaraHairMat = trackMat(new THREE.MeshToonMaterial({ color: '#d97706', gradientMap }));

  const eSkirt = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.42, 0.72, 10)), elaraRobeMat);
  eSkirt.position.y = 0.38;
  const eTorso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.5, 10)), elaraRobeMat);
  eTorso.position.y = 0.98;
  const eApron = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.58, 0.06)), elaraApronMat);
  eApron.position.set(0, 0.72, 0.2);
  const eArmGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.055, 0.48, 8));
  const eLeftArm = new THREE.Mesh(eArmGeo, elaraSkinMat);
  eLeftArm.position.set(-0.24, 0.96, 0.04);
  eLeftArm.rotation.z = 0.22;
  const eRightArm = new THREE.Mesh(eArmGeo, elaraSkinMat);
  eRightArm.position.set(0.24, 0.96, 0.04);
  eRightArm.rotation.z = -0.22;
  const eHead = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.2, 12, 10)), elaraSkinMat);
  eHead.position.y = 1.44;
  const eHair = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.22, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6)),
    elaraHairMat,
  );
  eHair.position.set(0, 1.48, -0.02);
  const ePonytail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.09, 0.38, 8)), elaraHairMat);
  ePonytail.position.set(0, 1.32, -0.23);
  ePonytail.rotation.x = -0.35;

  const elaraFallbackMeshes: THREE.Object3D[] = [eSkirt, eTorso, eApron, eLeftArm, eRightArm, eHead, eHair, ePonytail];
  elaraRoot.add(...elaraFallbackMeshes);

  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.34, metalness: 0.78 }));
  const forgeEmberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fb923c',
      emissive: '#f97316',
      emissiveIntensity: 1.1,
      roughness: 0.3,
    }),
  );
  const forgeGroup = new THREE.Group();
  forgeGroup.position.set(1.78, 0, -0.82);
  forgeGroup.rotation.y = -0.45;

  const hearthBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.62, 0.76, 1.24)), stoneMat);
  hearthBase.position.y = 0.38;
  hearthBase.castShadow = true;
  hearthBase.receiveShadow = true;
  const hearthPierGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.78, 1.06));
  [-0.56, 0.56].forEach((px) => {
    const pier = new THREE.Mesh(hearthPierGeo, stoneMat);
    pier.position.set(px, 1.15, 0);
    pier.castShadow = true;
    forgeGroup.add(pier);
  });
  const hearthBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.42, 0.86, 0.32)), stoneMat);
  hearthBack.position.set(0, 1.18, -0.42);
  const hearthArch = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.48, 0.16, 8, 12, Math.PI)), stoneMat);
  hearthArch.position.set(0, 1.26, 0.36);
  const chimneyStack = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.58, 1.52, 6)), stoneMat);
  chimneyStack.position.set(0, 2.24, -0.1);
  chimneyStack.castShadow = true;
  const chimneyCap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.4, 0.16, 6)), darkRoofMat);
  chimneyCap.position.set(0, 3.04, -0.1);
  const chimneyBand = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.42, 0.04, 6, 12)), ironMat);
  chimneyBand.rotation.x = Math.PI / 2;
  chimneyBand.position.set(0, 2.65, -0.1);

  const coalBed = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.38, 0.42, 0.1, 8)), darkRoofMat);
  coalBed.position.set(0, 0.79, 0.04);
  const emberChunkGeo = trackGeo(new THREE.DodecahedronGeometry(0.14, 0));
  [
    [0, 0.86, 0.06, 1.15],
    [-0.18, 0.84, 0.14, 0.85],
    [0.19, 0.84, 0.1, 0.9],
  ].forEach(([ex, ey, ez, es]) => {
    const chunk = new THREE.Mesh(emberChunkGeo, forgeEmberMat);
    chunk.position.set(ex, ey, ez);
    chunk.scale.setScalar(es);
    forgeGroup.add(chunk);
  });
  const forgeGlowSprite = makeGlowSprite('#fb923c', 3.4, 3.0, 0.78, 4.2, 0.5);
  forgeGlowSprite.position.set(0, 1.05, 0.25);
  forgeGroup.add(hearthBase, hearthBack, hearthArch, chimneyStack, chimneyCap, chimneyBand, coalBed, forgeGlowSprite);
  elaraRoot.add(forgeGroup);

  const anvilGroup = new THREE.Group();
  anvilGroup.position.set(0.95, 0, 0.24);
  anvilGroup.rotation.y = 0.35;
  const anvilStump = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.29, 0.36, 8)), chestWoodMat);
  anvilStump.position.y = 0.18;
  const anvilFoot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.5, 0.1, 0.34)), ironMat);
  anvilFoot.position.y = 0.4;
  const anvilWaist = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.15, 0.22)), ironMat);
  anvilWaist.position.y = 0.52;
  const anvilFace = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.14, 0.28)), ironMat);
  anvilFace.position.y = 0.66;
  const anvilHornGeo = trackGeo(new THREE.ConeGeometry(0.105, 0.38, 10));
  anvilHornGeo.rotateZ(-Math.PI / 2);
  const anvilHorn = new THREE.Mesh(anvilHornGeo, ironMat);
  anvilHorn.position.set(0.46, 0.65, 0);
  const hotIngot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.06, 0.11)), forgeEmberMat);
  hotIngot.position.set(-0.04, 0.76, 0);
  hotIngot.rotation.y = 0.25;
  const anvilGlowSprite = makeGlowSprite('#fb923c', 1.15, 1.15, 0.65, 5.1, 1.7);
  anvilGlowSprite.position.set(-0.04, 0.8, 0);
  anvilGroup.add(anvilStump, anvilFoot, anvilWaist, anvilFace, anvilHorn, hotIngot, anvilGlowSprite);
  elaraRoot.add(anvilGroup);

  const elaraSparkCount = 14;
  const elaraSparkMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fde047' }));
  const elaraSparksMesh = new THREE.InstancedMesh(
    trackGeo(new THREE.OctahedronGeometry(0.036, 0)),
    elaraSparkMat,
    elaraSparkCount,
  );
  elaraSparksMesh.frustumCulled = false;
  const elaraSparkData = Array.from({ length: elaraSparkCount }, (_, i) => {
    const fromAnvil = i % 2 === 0;
    return {
      ox: fromAnvil ? 0.92 + ((i % 3) - 1) * 0.08 : 1.74 + ((i % 3) - 1) * 0.14,
      oz: fromAnvil ? 0.24 + ((i % 5) - 2) * 0.05 : -0.78 + ((i % 4) - 1.5) * 0.07,
      baseY: fromAnvil ? 0.78 : 0.86,
      speedY: 0.75 + (i % 4) * 0.22,
      phase: i * 0.65,
    };
  });
  elaraRoot.add(elaraSparksMesh);

  const marker = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.24, 0)), chestBeaconMat);
  marker.position.set(0, 2.25, 0);
  elaraRoot.add(marker);
  scene.add(elaraRoot);

  const elaraAppearance: CharacterAppearance = {
    ...DEFAULT_APPEARANCE,
    gender: 'female',
    vrmTintEnabled: true,
    hairColor: '#d97706',
    hairHighlight: '#fde047',
    primaryColor: '#9f1239',
    secondaryColor: '#fbbf24',
    auraColor: '#fb923c',
  };
  void attachVrmNpc(elaraRoot, elaraFallbackMeshes, {
    vrmUrl: '/models/character.vrm',
    appearance: elaraAppearance,
    height: 1.66,
  }).then((handle) => {
    if (!handle) return;
    if (disposed) {
      handle.dispose();
      return;
    }
    elaraNpcHandle = handle;
  });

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

  // --- CAMERA OBSTACLES REGISTRY ACROSS ALL 6 BIOMES ---
  const cameraObstacles: WorldAnimatedProps['cameraObstacles'] = [
    ...sakuraTreePositions.map((t) => ({ x: t.x, z: t.z, radius: 0.9 * t.scale, height: 6.5 * t.scale })),
    ...pineTreePositions.map((t) => ({ x: t.x, z: t.z, radius: 0.9 * t.scale, height: 6.5 * t.scale })),
    ...frostPinePositions.map((t) => ({ x: t.x, z: t.z, radius: 0.9 * t.scale, height: 6.5 * t.scale })),
    ...ruinCoords.map(([rx, rz]) => ({ x: rx, z: rz, radius: 0.9, height: 6.2 })),
    ...monoPositions.map((m) => ({ x: m.mx, z: m.mz, radius: 1.8, height: 7.5 * m.hScale })),
    ...tundraIceCoords.map(([ix, iz, sc]) => ({ x: ix, z: iz, radius: 0.85 * sc, height: 3.6 * sc })),
    ...WAYPOINT_DEFINITIONS.map((wp) => ({ x: wp.x, z: wp.z, radius: 1.3, height: 3.6 })),
    { x: 0, z: -9, radius: 3.4, height: 10 },
    { x: -3.2, z: -21, radius: 0.65, height: 7.5 },
    { x: 3.2, z: -21, radius: 0.65, height: 7.5 },
    { x: -12.5, z: 2, radius: 2.6, height: 5.5 },
    { x: riftX, z: riftZ, radius: 3.2, height: 6.5 },
    { x: sbX - 2.42, z: sbZ0 - 0.35, radius: 0.65, height: 5.0 },
    { x: sbX + 2.42, z: sbZ0 - 0.35, radius: 0.65, height: 5.0 },
    { x: sbX - 2.42, z: sbZ1 + 0.35, radius: 0.65, height: 5.0 },
    { x: sbX + 2.42, z: sbZ1 + 0.35, radius: 0.65, height: 5.0 },
  ];

  // Helper to convert normalized GLB assets into GPU InstancedMesh while tracking cloned materials for disposal
  const spawnInstancedFromGlb = (
    baseObj: THREE.Object3D,
    transforms: { x: number; y: number; z: number; rotY: number; scale: number }[],
  ) => {
    if (transforms.length === 0) return;
    baseObj.updateMatrixWorld(true);
    const glbDummy = new THREE.Object3D();
    const partLocal = new THREE.Matrix4();
    const finalMat = new THREE.Matrix4();

    baseObj.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.geometry) return;
      const mat = Array.isArray(child.material) ? child.material[0] : child.material;
      if (!mat) return;
      trackGeo(child.geometry);
      trackMat(mat);
      const inst = new THREE.InstancedMesh(child.geometry, mat, transforms.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      partLocal.copy(child.matrixWorld);
      for (let i = 0; i < transforms.length; i++) {
        const tf = transforms[i];
        glbDummy.position.set(tf.x, tf.y, tf.z);
        glbDummy.rotation.set(0, tf.rotY, 0);
        glbDummy.scale.setScalar(tf.scale);
        glbDummy.updateMatrix();
        finalMat.multiplyMatrices(glbDummy.matrix, partLocal);
        inst.setMatrixAt(i, finalMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      scene.add(inst);
    });
  };

  void Promise.all([
    loadGlbSafe('/models/aetheria_tree.glb'),
    loadGlbSafe('/models/aetheria_rock.glb'),
    loadGlbSafe('/models/aetheria_ruin_pillar.glb'),
  ]).then(([treeGltf, rockGltf, pillarGltf]) => {
    if (disposed) return;

    if (treeGltf) {
      sakuraTrunks.visible = false;
      sakuraCrowns.visible = false;
      pineTrunks.visible = false;
      pineCrowns.visible = false;
      const baseTree = cloneGlbScene(treeGltf, false);
      applyAnimeCelShading(baseTree);
      normalizeModelToGround(baseTree, 6.5);
      spawnInstancedFromGlb(
        baseTree,
        [...sakuraTreePositions, ...pineTreePositions].map((t) => ({
          x: t.x,
          y: groundHeightAt(t.x, t.z),
          z: t.z,
          rotY: t.rot,
          scale: t.scale,
        })),
      );
    }

    if (rockGltf) {
      monoRocks.visible = false;
      const baseRock = cloneGlbScene(rockGltf, false);
      applyAnimeCelShading(baseRock);
      normalizeModelToGround(baseRock, 5.5);
      spawnInstancedFromGlb(
        baseRock,
        monoPositions.map((m) => ({
          x: m.mx,
          y: groundHeightAt(m.mx, m.mz),
          z: m.mz,
          rotY: m.angle,
          scale: m.hScale,
        })),
      );
    }

    if (pillarGltf) {
      ruinCols.visible = false;
      ruinShards.visible = false;
      const basePillar = cloneGlbScene(pillarGltf, false);
      applyAnimeCelShading(basePillar);
      normalizeModelToGround(basePillar, 6.0);
      spawnInstancedFromGlb(
        basePillar,
        ruinCoords.map(([px, pz], idx) => ({
          x: px,
          y: groundHeightAt(px, pz),
          z: pz,
          rotY: idx * 0.6,
          scale: 1 + (idx % 3) * 0.25,
        })),
      );
    }
  });

  // Pre-initialize cloud, petal & ember instance matrices on frame 0
  for (let i = 0; i < cloudPositions.length; i++) {
    const c = cloudPositions[i];
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    cloudsMesh.setMatrixAt(i, dummy.matrix);
  }
  cloudsMesh.instanceMatrix.needsUpdate = true;

  for (let i = 0; i < petalData.length; i++) {
    const p = petalData[i];
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.phase, p.phase * 0.5, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    petalsMesh.setMatrixAt(i, dummy.matrix);
  }
  petalsMesh.instanceMatrix.needsUpdate = true;

  for (let i = 0; i < emberData.length; i++) {
    const em = emberData[i];
    dummy.position.set(em.x, em.y, em.z);
    dummy.rotation.set(0, em.phase, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    embersMesh.setMatrixAt(i, dummy.matrix);
  }
  embersMesh.instanceMatrix.needsUpdate = true;

  const sparkDummy = new THREE.Object3D();
  const updateWorldExtras = (dt: number, elapsed: number) => {
    if (disposed) return;

    elaraNpcHandle?.update(dt);

    shrineAltarCrystal.rotation.y += dt * 1.4;
    shrineAltarCrystal.position.y = 2.66 + Math.sin(elapsed * 2.4) * 0.06;

    // 1. Animate 6 Waypoint Resonance Nexus Spires
    for (let i = 0; i < waypointInternals.length; i++) {
      const wp = waypointInternals[i];
      const spinSpeed = wp.node.unlocked ? 1.55 : 0.5;
      wp.node.crystal.rotation.y += dt * spinSpeed;
      wp.node.crystal.position.y = 2.45 + Math.sin(elapsed * 2.3 + i * 0.9) * 0.16;
      wp.node.ring.rotation.z += dt * (wp.node.unlocked ? 1.25 : 0.35);
      wp.node.ring.position.y = wp.node.crystal.position.y;
      if (wp.node.unlocked) {
        const pulse = 0.95 + Math.sin(elapsed * 2.8 + i) * 0.07;
        wp.floorRing.scale.set(pulse, pulse, 1);
      }
    }

    // 2. Animate 6 Aero Updraft Wind Currents (scrolling helical streams + rising wind rings)
    helicalWindTex.offset.x = (elapsed * 0.55) % 1;
    helicalWindTex.offset.y = -(elapsed * 0.85) % 1;
    for (let i = 0; i < updraftAnimEntries.length; i++) {
      const u = updraftAnimEntries[i];
      u.outerCyl.rotation.y += dt * 2.1;
      u.midCyl.rotation.y -= dt * 2.8;
      u.coreCyl.rotation.y += dt * 3.6;
      for (let r = 0; r < u.risingRings.length; r++) {
        const ringMesh = u.risingRings[r];
        const cycle = ((elapsed * 0.62 + u.phase + r / u.risingRings.length) % 1 + 1) % 1;
        ringMesh.position.y = 0.4 + cycle * (u.height - 0.8);
        const s = 0.72 + Math.sin(cycle * Math.PI) * 0.42;
        ringMesh.scale.set(s, s, 1);
      }
    }

    // 3. Animate Abyssal Spire Rift Gate at (-14, -10)
    abyssPortalRingGroup.rotation.z += dt * 1.15;
    abyssInnerTorus.rotation.z -= dt * 2.3;
    riftVortexDisc.rotation.z -= dt * 1.85;
    const riftScale = 0.96 + Math.sin(elapsed * 3.1) * 0.05;
    riftVortexDisc.scale.set(riftScale, riftScale, 1);

    // 4. Animate Floating Lake Islands & Waterfall Splash Rings
    for (let i = 0; i < floatingIslandsAnim.length; i++) {
      const fi = floatingIslandsAnim[i];
      fi.islandGroup.position.y = fi.baseY + Math.sin(elapsed * 1.15 + fi.phase) * 0.45;
      const splashPulse = 0.88 + Math.sin(elapsed * 4.2 + fi.phase) * 0.16;
      fi.splash.scale.set(splashPulse, splashPulse, 1);
      fi.waterfall.rotation.y = elapsed * 0.9 + fi.phase;
    }

    // 5. Animate Pulse Glow Sprites
    for (let i = 0; i < pulseGlows.length; i++) {
      const g = pulseGlows[i];
      const wave = Math.sin(elapsed * g.speed + g.phase);
      g.sprite.material.opacity = g.baseOpacity * (0.86 + wave * 0.14);
      const s = 0.94 + wave * 0.06;
      g.sprite.scale.set(g.baseScaleX * s, g.baseScaleY * s, 1);
    }

    // 6. Animate Chest Halos & Guarded Elite Runic Seals
    for (let i = 0; i < chestInternals.length; i++) {
      const { chest, halo, sealGroup } = chestInternals[i];
      const isLocked = Boolean(chest.locked && !chest.opened);
      if (sealGroup) {
        sealGroup.visible = isLocked;
        if (isLocked) {
          sealGroup.rotation.y += dt * 1.35;
        }
      }
      halo.visible = !chest.opened && !isLocked;
      if (halo.visible) {
        const pulse = 0.94 + Math.sin(elapsed * 2.6 + chest.x) * 0.08;
        halo.scale.set(pulse, 1, pulse);
      }
    }

    // 7. Animate Boreal Tundra Drifting Snowflakes
    for (let i = 0; i < snowData.length; i++) {
      const sn = snowData[i];
      const fall = ((elapsed * sn.speedY + sn.phase * 2.1) % sn.heightSpan + sn.heightSpan) % sn.heightSpan;
      const y = sn.groundY + (sn.heightSpan - fall);
      const sx = sn.x + Math.sin(elapsed * 1.2 + sn.phase) * 0.85;
      const sz = sn.z + Math.cos(elapsed * 1.0 + sn.phase) * 0.85;
      sparkDummy.position.set(sx, y, sz);
      sparkDummy.rotation.set(elapsed + sn.phase, elapsed * 1.4, 0);
      sparkDummy.scale.setScalar(0.8 + (i % 3) * 0.25);
      sparkDummy.updateMatrix();
      snowMesh.setMatrixAt(i, sparkDummy.matrix);
    }
    snowMesh.instanceMatrix.needsUpdate = true;

    // 8. Animate Master Elara Forge & Anvil Sparks
    for (let i = 0; i < elaraSparkData.length; i++) {
      const sp = elaraSparkData[i];
      const cycle = ((elapsed * sp.speedY + sp.phase) % 1.45) / 1.45;
      const y = sp.baseY + cycle * 1.35;
      const driftX = Math.sin(elapsed * 3.8 + sp.phase) * 0.08 * cycle;
      const driftZ = Math.cos(elapsed * 3.2 + sp.phase) * 0.08 * cycle;
      const fadeScale = Math.max(0.1, 1 - cycle * 0.85);
      sparkDummy.position.set(sp.ox + driftX, y, sp.oz + driftZ);
      sparkDummy.rotation.set(elapsed * 2 + sp.phase, elapsed * 3, 0);
      sparkDummy.scale.setScalar(fadeScale);
      sparkDummy.updateMatrix();
      elaraSparksMesh.setMatrixAt(i, sparkDummy.matrix);
    }
    elaraSparksMesh.instanceMatrix.needsUpdate = true;
  };

  updateWorldExtras(0, 0);

  const disposeWorldExtras = () => {
    if (disposed) return;
    disposed = true;
    elaraNpcHandle?.dispose();
    elaraNpcHandle = null;
    trackedGeometries.forEach((g) => g.dispose());
    trackedGeometries.length = 0;
    trackedTextures.forEach((t) => t.dispose());
    trackedTextures.length = 0;
    trackedMaterials.forEach((m) => m.dispose());
    trackedMaterials.length = 0;
  };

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
    windUniform,
    embersMesh,
    emberData,
    cameraObstacles,
    waypoints,
    updrafts,
    abyssalRift,
    setWaypointUnlocked,
    setChestLocked,
    updateWorldExtras,
    disposeWorldExtras,
  };
}
