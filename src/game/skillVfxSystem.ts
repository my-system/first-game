import * as THREE from 'three';
import type { ElementReactionId, SkillDefinition } from '../types/game';
import { applyAnimeCelShading, cloneGlbScene, loadGlbSafe } from './glbAssetLoader';
import { groundHeightAt } from './combatMath';

export interface SkillVfxTriggerParams {
  effectType: SkillDefinition['effectType'];
  color: string;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  yaw: number;
  radius: number;
  isUltimate?: boolean;
}

export interface BossAttackVfxParams {
  kind: 'fire_breath' | 'colossus_slam' | 'frost_pounce' | 'tide_wave';
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius?: number;
}

export interface ElementalReactionVfxParams {
  reaction: ElementReactionId;
  x: number;
  y: number;
  z: number;
  radius?: number;
}

export interface ObeliskBeamVfxParams {
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  color?: string;
}

export interface SkillVfxSystem {
  triggerSkillVfx: (params: SkillVfxTriggerParams) => void;
  triggerBossAttackVfx: (params: BossAttackVfxParams) => void;
  triggerOverdriveBurst: (x: number, y: number, z: number, color?: string) => void;
  triggerHealChannelRing: (x: number, y: number, z: number, radius?: number) => void;
  triggerElementalReactionVfx: (params: ElementalReactionVfxParams) => void;
  triggerObeliskBeamVfx: (params: ObeliskBeamVfxParams) => void;
  triggerObeliskShatterVfx: (x: number, y: number, z: number, color?: string) => void;
  triggerTimeSlowRift: (x: number, y: number, z: number, accentColor?: string) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

interface ActiveVfxEffect {
  root: THREE.Group;
  age: number;
  duration: number;
  updateFn: (t: number, dt: number) => void;
}

// ============================================================================
// REUSABLE PROCEDURAL GLSL ANIME SHADERS (Zero Post-Processing / Zero Textures)
// ============================================================================

const GLSL_PROCEDURAL_NOISE = /* glsl */ `
  #define PI 3.14159265359

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm2D(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      v += amp * noise2D(p);
      p = p * 2.03 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return v;
  }

  // Returns vec2(closestCellDist, borderCrackDist)
  vec2 voronoi2D(vec2 x) {
    vec2 n = floor(x);
    vec2 f = fract(x);
    float md1 = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash22(n + g);
        vec2 r = g + o - f;
        float d = dot(r, r);
        if (d < md1) {
          md2 = md1;
          md1 = d;
        } else if (d < md2) {
          md2 = d;
        }
      }
    }
    return vec2(sqrt(md1), sqrt(md2) - sqrt(md1));
  }
`;

const UV_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// 1. Energy Slash / Crescent Wave Shader
const SLASH_WAVE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uOpacity;
  uniform vec3 uColor;
  uniform vec3 uAccentColor;
  varying vec2 vUv;

  ${GLSL_PROCEDURAL_NOISE}

  void main() {
    float x = clamp(vUv.x, 0.0, 1.0);
    float y = clamp(vUv.y, 0.0, 1.0);

    // Directional sweep reveal & tail dissolve
    float headLimit = min(1.05, 0.32 + uProgress * 1.45);
    float tailLimit = max(0.0, uProgress * 1.18 - 0.36);
    float headMask = 1.0 - smoothstep(headLimit - 0.08, headLimit + 0.03, x);
    float tailMask = smoothstep(tailLimit, min(0.99, tailLimit + 0.48), x);

    // Cellular Voronoi plasma + flowing FBM energy streaks
    vec2 vor = voronoi2D(vec2(x * 8.5 - uTime * 7.5, y * 4.5));
    float fbm = fbm2D(vec2(x * 14.0 - uTime * 12.0, y * 6.0));
    float energyStreaks = 0.5 + 0.5 * sin(x * 26.0 - uTime * 20.0 + fbm * 4.0);
    float cellularEdge = 1.0 - smoothstep(0.0, 0.24, vor.y);

    // Razor-sharp outer cutting blade + inner plasma erosion
    float outerRazor = smoothstep(0.65, 0.95, y);
    float innerFeather = smoothstep(0.04 + (1.0 - x) * 0.22, 0.52, y + fbm * 0.22);
    float tipFeather = 1.0 - smoothstep(0.97, 1.0, y) * 0.4;

    float leadingTip = smoothstep(max(0.0, headLimit - 0.22), headLimit, x) * headMask;
    float whiteHot = clamp(outerRazor * 0.88 + cellularEdge * y * 0.48 + leadingTip * 0.65, 0.0, 1.0);

    vec3 baseGrad = mix(uAccentColor * 1.15, uColor * 1.38, smoothstep(0.15, 0.78, y));
    vec3 col = mix(baseGrad, vec3(1.0, 0.99, 1.0), whiteHot);

    float bodyEnergy = innerFeather * (0.48 + energyStreaks * 0.36 + cellularEdge * 0.38) + outerRazor * 0.95;
    float alpha = bodyEnergy * headMask * tailMask * tipFeather * uOpacity;

    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

// 2. Sacred Runic Ground Sigil & Fissure Shader
const RUNIC_SIGIL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uOpacity;
  uniform float uStyle;
  uniform vec3 uColor;
  uniform vec3 uAccentColor;
  varying vec2 vUv;

  ${GLSL_PROCEDURAL_NOISE}

  float polyStar(vec2 p, float sides, float starFactor) {
    float a = (abs(p.x) + abs(p.y) > 1e-6 ? atan(p.y, p.x) : 0.0);
    float r = length(p);
    float slice = (2.0 * PI) / sides;
    float sector = abs(mod(a + slice * 0.5, slice) - slice * 0.5);
    float starMod = mix(1.0, cos(sector * sides * 0.5), starFactor);
    return r / max(0.15, cos(sector) * starMod);
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float a = (abs(p.x) + abs(p.y) > 1e-6 ? atan(p.y, p.x) : 0.0);

    // Concentric geometric rune rings
    float ringOuter = exp(-abs(r - 0.90) * 65.0);
    float ringMid = exp(-abs(r - 0.68) * 58.0);
    float ringInner = exp(-abs(r - 0.36) * 52.0);

    // Rotating star geometry (6-point for Sacred Halo style 2.0, 8-point otherwise)
    float sides = (uStyle > 1.5 && uStyle < 2.5) ? 6.0 : 8.0;
    float rot1 = uTime * 0.65;
    float c1 = cos(rot1);
    float s1 = sin(rot1);
    vec2 pRot1 = mat2(c1, -s1, s1, c1) * p;
    vec2 pRot2 = mat2(c1, s1, -s1, c1) * p;

    float star1 = exp(-abs(polyStar(pRot1, sides, 0.35) - 0.66) * 52.0);
    float star2 = exp(-abs(polyStar(pRot2, sides, 0.22) - 0.48) * 48.0) * 0.85;

    // Segmented procedural rune ticks between 0.72 and 0.86
    float segId = floor(((a + rot1 * 0.5 + PI) / (2.0 * PI)) * 32.0);
    float segAngle = fract(((a + rot1 * 0.5 + PI) / (2.0 * PI)) * 32.0);
    float glyphPresent = step(0.28, hash21(vec2(segId, floor(uStyle * 3.0 + 1.0))));
    float glyphBand = smoothstep(0.73, 0.76, r) * (1.0 - smoothstep(0.83, 0.86, r));
    float glyphShape = smoothstep(0.16, 0.28, segAngle) * (1.0 - smoothstep(0.72, 0.84, segAngle));
    float runes = glyphPresent * glyphBand * glyphShape * 0.95;

    // Radial Voronoi energy cracks / fissures
    float logR = log(max(r, 0.035));
    vec2 vor = voronoi2D(vec2(a * 3.82, logR * 3.2 - uTime * 0.35));
    float crackLine = (1.0 - smoothstep(0.0, 0.11, vor.y)) * smoothstep(0.04, 0.22, r) * (1.0 - smoothstep(0.78, 0.98, r));

    // Expanding shockwave pulse
    float shockR = 0.12 + uProgress * 0.86;
    float shockPulse = exp(-pow((r - shockR) * 20.0, 2.0));

    // Style weighting: 1.0 = Fissure Crater heavy, 3.0 = Umbral Shatter Star, 0.0/2.0 = Sacred Runic Circle
    float isFissure = (uStyle > 0.5 && uStyle < 1.5) ? 1.0 : 0.0;
    float isUmbral = (uStyle > 2.5) ? 1.0 : 0.0;

    float runeWeight = mix(1.0, 0.42, isFissure);
    float crackWeight = mix(0.35, 1.35, max(isFissure, isUmbral * 0.85));
    float coreGlow = exp(-r * mix(4.2, 2.6, isFissure)) * mix(0.35, 0.85, isFissure);

    float pattern = (ringOuter + ringMid + ringInner + star1 + star2 + runes) * runeWeight
                  + crackLine * crackWeight
                  + shockPulse * 0.95
                  + coreGlow;

    float whiteCore = clamp((ringOuter + star1 + crackLine * crackWeight + shockPulse) * 0.68, 0.0, 1.0);
    vec3 baseCol = mix(uAccentColor * 1.2, uColor * 1.35, smoothstep(0.15, 0.85, r));
    vec3 col = mix(baseCol, vec3(1.0, 0.99, 1.0), whiteCore);

    float outerEdgeFade = 1.0 - smoothstep(0.92, 1.0, r);
    float alpha = pattern * outerEdgeFade * uOpacity;

    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

// 3. Swirling Helical Vortex / Pillar / Tether Beam Shader
const VORTEX_PILLAR_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vLocalPos = position;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec3 wn = mat3(modelMatrix) * normal;
    vWorldNormal = length(wn) > 1e-6 ? normalize(wn) : vec3(0.0, 1.0, 0.0);
    vec3 vd = cameraPosition - worldPos.xyz;
    vViewDir = length(vd) > 1e-6 ? normalize(vd) : vec3(0.0, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const VORTEX_PILLAR_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uOpacity;
  uniform float uTwist;
  uniform float uBands;
  uniform float uScrollSpeed;
  uniform vec3 uColor;
  uniform vec3 uAccentColor;

  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  ${GLSL_PROCEDURAL_NOISE}

  void main() {
    float theta = (abs(vLocalPos.x) + abs(vLocalPos.z) > 1e-6 ? atan(vLocalPos.z, vLocalPos.x) : 0.0);
    float y = clamp(vUv.y, 0.0, 1.0);

    // Helical scrolling energy bands + FBM plasma turbulence
    float turb = fbm2D(vec2(theta * 1.8 + y * 3.0, y * 5.0 - uTime * (uScrollSpeed * 0.35)));
    float helix1 = max(0.0, 0.5 + 0.5 * sin(theta * uBands - y * uTwist - uTime * uScrollSpeed + turb * 3.2));
    float helix2 = max(0.0, 0.5 + 0.5 * sin(theta * (uBands + 2.0) + y * (uTwist * 0.7) - uTime * (uScrollSpeed * 1.3) - turb * 2.5));

    float bandSharp1 = pow(helix1, 2.4);
    float bandSharp2 = pow(helix2, 3.2) * 0.75;

    // Cellular plasma sparks ascending along vortex
    vec2 vor = voronoi2D(vec2(theta * 2.2, y * 6.0 - uTime * (uScrollSpeed * 0.4)));
    float plasmaCrack = (1.0 - smoothstep(0.0, 0.18, vor.y)) * 0.55;

    // Soft top & bottom cap feathering so cylinders never clip harshly
    float verticalFade = smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.78, 1.0, y));

    vec3 n = length(vWorldNormal) > 1e-6 ? normalize(vWorldNormal) : vec3(0.0, 1.0, 0.0);
    vec3 v = length(vViewDir) > 1e-6 ? normalize(vViewDir) : vec3(0.0, 0.0, 1.0);
    float edgeSoft = 0.35 + 0.65 * abs(dot(n, v));

    float energy = (bandSharp1 + bandSharp2 + plasmaCrack) * verticalFade;
    float whiteCore = clamp((pow(helix1, 5.0) * 0.85 + plasmaCrack * 0.75), 0.0, 1.0);

    vec3 grad = mix(uAccentColor * 1.22, uColor * 1.38, helix1);
    vec3 col = mix(grad, vec3(1.0, 0.99, 1.0), whiteCore);

    float alpha = (energy * 0.92 + verticalFade * 0.14) * edgeSoft * uOpacity;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

// 4. Fresnel Hexagonal Voronoi Shield / Plasma Nova Dome Shader
const FRESNEL_DOME_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uOpacity;
  uniform float uHexScale;
  uniform vec3 uColor;
  uniform vec3 uAccentColor;

  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  ${GLSL_PROCEDURAL_NOISE}

  void main() {
    vec3 n = length(vWorldNormal) > 1e-6 ? normalize(vWorldNormal) : vec3(0.0, 1.0, 0.0);
    vec3 v = length(vViewDir) > 1e-6 ? normalize(vViewDir) : vec3(0.0, 0.0, 1.0);
    float fresnel = pow(max(0.0, 1.0 - abs(dot(n, v))), 2.15);

    // 3D-projected cellular Voronoi energy lattice across dome
    vec2 cellCoord = vLocalPos.xz * uHexScale + vec2(vLocalPos.y * uHexScale * 0.75, -uTime * 0.85);
    vec2 vor = voronoi2D(cellCoord);
    float hexLine = 1.0 - smoothstep(0.0, 0.13, vor.y);

    // Ascending energy pulse wave
    float pulseY = fract(vUv.y * 2.0 - uTime * 1.4);
    float scanWave = exp(-pow((pulseY - 0.5) * 7.0, 2.0)) * 0.55;

    float groundRim = 1.0 - smoothstep(0.0, 0.22, vUv.y);
    float intensity = fresnel * 1.2 + hexLine * (0.36 + fresnel * 0.65) + scanWave * 0.35 + groundRim * 0.45;
    float whiteHot = clamp(fresnel * 0.7 + hexLine * 0.55, 0.0, 1.0);

    vec3 baseCol = mix(uAccentColor * 1.2, uColor * 1.35, clamp(vUv.y + fresnel * 0.3, 0.0, 1.0));
    vec3 col = mix(baseCol, vec3(1.0, 0.99, 1.0), whiteHot);

    float alpha = intensity * uOpacity;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
  }
`;

// ============================================================================
// GEOMETRY BUILDERS
// ============================================================================

/**
 * Polar arc ribbon geometry with clean UVs:
 * uv.x: 0..1 along arc sweep (tail -> leading razor tip)
 * uv.y: 0..1 radially (inner guard -> outer cutting edge)
 */
function createPolarArcGeometry(
  innerR: number,
  outerR: number,
  sweepAngle: number,
  arcSegments = 36,
  radialSegments = 3,
): THREE.BufferGeometry {
  const vertCount = (arcSegments + 1) * (radialSegments + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const startAngle = -sweepAngle * 0.5;
  let vIdx = 0;
  for (let i = 0; i <= arcSegments; i++) {
    const u = i / arcSegments;
    const theta = startAngle + u * sweepAngle;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    for (let j = 0; j <= radialSegments; j++) {
      const v = j / radialSegments;
      const r = innerR + (outerR - innerR) * v;
      positions[vIdx * 3] = cosT * r;
      positions[vIdx * 3 + 1] = sinT * r;
      positions[vIdx * 3 + 2] = Math.sin(u * Math.PI) * (1.0 - v) * 0.08;
      uvs[vIdx * 2] = u;
      uvs[vIdx * 2 + 1] = v;
      vIdx++;
    }
  }

  const stride = radialSegments + 1;
  for (let i = 0; i < arcSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, c, b, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Jagged radial lightning bolt ribbon along +Z (0 .. 1.0 normalized length) for Solar Flare arcs.
 */
function createJaggedLightningGeometry(): THREE.BufferGeometry {
  const segs = 7;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];
  const offsetsX = [0, 0.14, -0.16, 0.21, -0.15, 0.18, -0.09, 0];
  const offsetsY = [0, 0.12, 0.24, 0.08, 0.26, 0.11, 0.06, 0];

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const halfW = (1.0 - u * 0.72) * 0.095;
    const cx = offsetsX[i];
    const cy = offsetsY[i];

    const i0 = i * 2;
    positions[i0 * 3] = cx - halfW;
    positions[i0 * 3 + 1] = cy;
    positions[i0 * 3 + 2] = u;
    uvs[i0 * 2] = u;
    uvs[i0 * 2 + 1] = 0;

    const i1 = i0 + 1;
    positions[i1 * 3] = cx + halfW;
    positions[i1 * 3 + 1] = cy;
    positions[i1 * 3 + 2] = u;
    uvs[i1 * 2] = u;
    uvs[i1 * 2 + 1] = 1;

    if (i < segs) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, c, b, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  const cx = 64;
  const cy = 64;
  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 62);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.58, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.ellipse(0, 0, 54, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface WeaponBladeGeoCache {
  lanceTip: THREE.BufferGeometry;
  lanceCore: THREE.BufferGeometry;
  lanceHalo: THREE.BufferGeometry;
  lanceShaft: THREE.BufferGeometry;
  swordBlade: THREE.BufferGeometry;
  swordTip: THREE.BufferGeometry;
  swordFuller: THREE.BufferGeometry;
  swordGuard: THREE.BufferGeometry;
  swordGem: THREE.BufferGeometry;
  swordGrip: THREE.BufferGeometry;
}

function createWeaponBladeGeoCache(): WeaponBladeGeoCache {
  return {
    lanceTip: new THREE.ConeGeometry(0.58, 4.6, 6),
    lanceCore: new THREE.OctahedronGeometry(0.62, 0),
    lanceHalo: new THREE.TorusGeometry(0.95, 0.08, 8, 20),
    lanceShaft: new THREE.CylinderGeometry(0.14, 0.22, 3.8, 8),
    swordBlade: new THREE.BoxGeometry(0.76, 4.4, 0.14),
    swordTip: new THREE.ConeGeometry(0.46, 1.45, 4),
    swordFuller: new THREE.BoxGeometry(0.24, 4.1, 0.18),
    swordGuard: new THREE.BoxGeometry(2.2, 0.34, 0.34),
    swordGem: new THREE.OctahedronGeometry(0.32, 0),
    swordGrip: new THREE.CylinderGeometry(0.14, 0.14, 1.35, 8),
  };
}

function buildProceduralGiantBlade(color: string, isLance: boolean, geos: WeaponBladeGeoCache): THREE.Group {
  const group = new THREE.Group();
  const bladeMat = new THREE.MeshStandardMaterial({
    color: '#e0f2fe',
    emissive: color,
    emissiveIntensity: 1.05,
    metalness: 0.35,
    roughness: 0.18,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const guardMat = new THREE.MeshStandardMaterial({
    color: '#fbbf24',
    emissive: '#d97706',
    emissiveIntensity: 0.52,
    metalness: 0.78,
    roughness: 0.24,
  });

  if (isLance) {
    const tip = new THREE.Mesh(geos.lanceTip, bladeMat);
    tip.rotation.x = Math.PI;
    tip.position.y = -2.1;
    const core = new THREE.Mesh(geos.lanceCore, coreMat);
    core.scale.set(0.65, 1.5, 0.65);
    core.position.y = 0.65;
    const halo = new THREE.Mesh(geos.lanceHalo, guardMat);
    halo.position.y = 0.9;
    const shaft = new THREE.Mesh(geos.lanceShaft, guardMat);
    shaft.position.y = 2.4;
    group.add(tip, core, halo, shaft);
  } else {
    const blade = new THREE.Mesh(geos.swordBlade, bladeMat);
    blade.position.y = -0.35;
    const tip = new THREE.Mesh(geos.swordTip, bladeMat);
    tip.rotation.y = Math.PI / 4;
    tip.rotation.x = Math.PI;
    tip.position.y = -3.22;
    const fuller = new THREE.Mesh(geos.swordFuller, coreMat);
    fuller.position.y = -0.4;
    const crossguard = new THREE.Mesh(geos.swordGuard, guardMat);
    crossguard.position.y = 1.9;
    const gem = new THREE.Mesh(geos.swordGem, coreMat);
    gem.position.y = 1.9;
    const grip = new THREE.Mesh(geos.swordGrip, guardMat);
    grip.position.y = 2.75;
    group.add(blade, tip, fuller, crossguard, gem, grip);
  }

  return group;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

// ============================================================================
// PUBLIC SKILL VFX SYSTEM FACTORY
// ============================================================================

export function createSkillVfxSystem(scene: THREE.Scene): SkillVfxSystem {
  const container = new THREE.Group();
  scene.add(container);

  const glowTex = createGlowSpriteTexture();
  const effects: ActiveVfxEffect[] = [];
  let elapsedTime = 0;
  let disposed = false;

  // Shared lightweight geometries (disposed cleanly on system teardown)
  const decalGeo = new THREE.PlaneGeometry(2, 2);
  const polarSlashWideGeo = createPolarArcGeometry(0.92, 2.38, Math.PI * 1.48, 38, 3);
  const polarCrescentGeo = createPolarArcGeometry(1.02, 2.52, Math.PI * 0.98, 34, 3);
  const coneGeo = new THREE.CylinderGeometry(2.4, 0.45, 4.4, 24, 1, true);
  const beamGeo = new THREE.CylinderGeometry(0.5, 0.9, 13.5, 20, 1, true);
  const unitCylinderGeo = new THREE.CylinderGeometry(1.0, 1.0, 1.0, 18, 1, true);
  const ringGeo = new THREE.RingGeometry(0.86, 1.04, 36);
  const crystalShardGeo = new THREE.ConeGeometry(0.28, 1.7, 5);
  const shieldGeo = new THREE.IcosahedronGeometry(2.35, 2);
  const domeSphereGeo = new THREE.SphereGeometry(1.0, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const afterimageGeo = new THREE.CapsuleGeometry(0.3, 0.96, 4, 10);
  const orbGeo = new THREE.SphereGeometry(0.3, 14, 10);
  const torusRibbonGeo = new THREE.TorusGeometry(1.0, 0.052, 8, 40);
  const flameConeGeo = new THREE.ConeGeometry(1.0, 1.0, 22, 1, true);
  const emberGeo = new THREE.OctahedronGeometry(0.22, 0);
  const lightningGeo = createJaggedLightningGeometry();
  const weaponBladeGeos = createWeaponBladeGeoCache();

  // Optional 3D Meteor Blade GLB asset
  let colabMeteorBlade: THREE.Object3D | null = null;
  void loadGlbSafe('/models/skill_meteor_blade.glb').then((gltf) => {
    if (!gltf || disposed) return;
    const obj = cloneGlbScene(gltf, false);
    applyAnimeCelShading(obj);
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m) m.userData = { ...(m.userData || {}), shared: true };
        }
      }
    });
    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3();
    box.getSize(size);
    const scale = 6.2 / Math.max(size.x, size.y, size.z, 0.01);
    obj.scale.setScalar(scale);
    obj.rotation.x = Math.PI;
    colabMeteorBlade = obj;
  });

  // --------------------------------------------------------------------------
  // Shader & Material Factories
  // --------------------------------------------------------------------------

  const makeBasicMat = (
    color: string,
    opts?: { opacity?: number; side?: THREE.Side; wireframe?: boolean; blending?: THREE.Blending },
  ) =>
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: opts?.opacity ?? 0.9,
      side: opts?.side ?? THREE.DoubleSide,
      depthWrite: false,
      wireframe: opts?.wireframe ?? false,
      blending: opts?.blending ?? THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

  const makeSlashShaderMat = (color: string, accentColor = '#38bdf8', opacity = 0.96) => {
    const uniforms = {
      uTime: { value: elapsedTime },
      uProgress: { value: 0 },
      uOpacity: { value: opacity },
      uColor: { value: new THREE.Color(color) },
      uAccentColor: { value: new THREE.Color(accentColor) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: UV_VERTEX_SHADER,
      fragmentShader: SLASH_WAVE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    return { mat, uniforms };
  };

  const makeSigilShaderMat = (
    color: string,
    accentColor: string,
    style: 0 | 1 | 2 | 3 = 0,
    opacity = 0.95,
  ) => {
    const uniforms = {
      uTime: { value: elapsedTime },
      uProgress: { value: 0 },
      uOpacity: { value: opacity },
      uStyle: { value: style },
      uColor: { value: new THREE.Color(color) },
      uAccentColor: { value: new THREE.Color(accentColor) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: UV_VERTEX_SHADER,
      fragmentShader: RUNIC_SIGIL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    return { mat, uniforms };
  };

  const makeVortexShaderMat = (
    color: string,
    accentColor: string,
    opts?: { twist?: number; bands?: number; scrollSpeed?: number; opacity?: number },
  ) => {
    const uniforms = {
      uTime: { value: elapsedTime },
      uProgress: { value: 0 },
      uOpacity: { value: opts?.opacity ?? 0.88 },
      uTwist: { value: opts?.twist ?? 9.0 },
      uBands: { value: opts?.bands ?? 5.0 },
      uScrollSpeed: { value: opts?.scrollSpeed ?? 14.0 },
      uColor: { value: new THREE.Color(color) },
      uAccentColor: { value: new THREE.Color(accentColor) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VORTEX_PILLAR_VERTEX_SHADER,
      fragmentShader: VORTEX_PILLAR_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    return { mat, uniforms };
  };

  const makeDomeShaderMat = (
    color: string,
    accentColor: string,
    opts?: { hexScale?: number; opacity?: number },
  ) => {
    const uniforms = {
      uTime: { value: elapsedTime },
      uProgress: { value: 0 },
      uOpacity: { value: opts?.opacity ?? 0.88 },
      uHexScale: { value: opts?.hexScale ?? 3.4 },
      uColor: { value: new THREE.Color(color) },
      uAccentColor: { value: new THREE.Color(accentColor) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VORTEX_PILLAR_VERTEX_SHADER,
      fragmentShader: FRESNEL_DOME_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    return { mat, uniforms };
  };

  const makeGlowSprite = (color: string, scale: number, opacity = 0.9) => {
    const mat = new THREE.SpriteMaterial({
      map: glowTex,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(scale, scale, 1);
    return { sprite, mat };
  };

  const spawnRunicSigilDisc = (
    parent: THREE.Group,
    color: string,
    accentColor: string,
    x: number,
    y: number,
    z: number,
    baseScale: number,
    style: 0 | 1 | 2 | 3 = 0,
    opacity = 0.94,
  ) => {
    const { mat, uniforms } = makeSigilShaderMat(color, accentColor, style, opacity);
    const mesh = new THREE.Mesh(decalGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.09, z);
    mesh.scale.setScalar(baseScale);
    parent.add(mesh);
    return { mesh, mat, uniforms };
  };

  const orientCylinderBetween = (
    mesh: THREE.Object3D,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    radius: number,
  ) => {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.max(0.05, Math.hypot(dx, dy, dz));
    mesh.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
    mesh.quaternion.setFromUnitVectors(UP_AXIS, dir);
    mesh.scale.set(radius, len, radius);
  };

  const registerEffect = (root: THREE.Group, duration: number, updateFn: (t: number, dt: number) => void) => {
    updateFn(0, 0);
    container.add(root);
    effects.push({ root, age: 0, duration, updateFn });
  };

  const disposeEffectRoot = (root: THREE.Group) => {
    container.remove(root);
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Sprite) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && !m.userData?.shared) {
            m.dispose();
          }
        }
      }
    });
  };

  // ==========================================================================
  // 1. CLASS SKILL VFX (Bladeweaver, Arcanist, Valkyrie, Shadowblade)
  // ==========================================================================

  const triggerSkillVfx = (p: SkillVfxTriggerParams) => {
    const root = new THREE.Group();
    const gy = Math.max(p.targetY, groundHeightAt(p.targetX, p.targetZ));

    // --- UPGRADED AAA JOB-SPECIFIC CINEMATIC OVERLAY LAYER (Applies across ALL 4 Jobs) ---
    const spawnJobSignatureSuperLayer = () => {
      const fxRoot = new THREE.Group();
      const baseCol = p.color || '#38bdf8';
      const parsedCol = new THREE.Color(baseCol);
      const isSolar =
        p.effectType === 'aegis_dome' ||
        p.effectType === 'lance_drop' ||
        (parsedCol.r > 0.85 && parsedCol.g > 0.62 && parsedCol.b < 0.45);
      const isUmbral =
        p.effectType === 'eclipse_cross' ||
        p.effectType === 'shadow_flurry' ||
        (parsedCol.r > 0.72 && parsedCol.g < 0.35);
      const isArcane =
        p.effectType === 'arcane_barrage' ||
        p.effectType === 'heal_aura' ||
        (parsedCol.b > 0.75 && parsedCol.r > 0.55);

      const primaryHex = isSolar
        ? '#fde047'
        : isUmbral
          ? '#f43f5e'
          : isArcane
            ? '#c084fc'
            : '#38bdf8';
      const secondaryHex = isSolar
        ? '#f97316'
        : isUmbral
          ? '#a855f7'
          : isArcane
            ? '#67e8f9'
            : '#6ee7b7';

      const cx = p.effectType === 'heal_aura' || p.effectType === 'aegis_dome' ? p.startX : p.targetX;
      const cz = p.effectType === 'heal_aura' || p.effectType === 'aegis_dome' ? p.startZ : p.targetZ;
      const cy = Math.max(gy, groundHeightAt(cx, cz));
      const rad = Math.max(2.4, Math.min(7.5, p.radius || 3.8));

      // 1. Twin counter-tilted glowing orbital ribbon rings (Signature Anime Impact)
      const ringA = new THREE.Mesh(torusRibbonGeo, makeBasicMat(primaryHex, { opacity: 0.86 }));
      const ringB = new THREE.Mesh(torusRibbonGeo, makeBasicMat(secondaryHex, { opacity: 0.78 }));
      ringA.position.set(cx, cy + 1.35, cz);
      ringB.position.set(cx, cy + 1.35, cz);
      ringA.rotation.set(Math.PI * 0.42, p.yaw, 0.35);
      ringB.rotation.set(-Math.PI * 0.38, p.yaw + 0.9, -0.45);
      fxRoot.add(ringA, ringB);

      // 2. Job-specific geometric spectacle:
      //    - Valkyrie (Solar): 6 orbiting golden spears + twin radiant wing crescents
      //    - Shadowblade (Umbral): 5 jagged crimson-violet dimensional lightning rifts
      //    - Arcanist (Arcane): 8 orbiting celestial star-crystals + vertical starlight beam filaments
      //    - Bladeweaver (Aero): 6 spiraling aero-cyclone wind-blade shards + triple air-shock crescent
      const satellites: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; baseAng: number; hOff: number; rMul: number }[] = [];
      const count = isArcane ? 8 : isUmbral ? 5 : 6;

      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const satMat = makeBasicMat(i % 2 === 0 ? '#ffffff' : primaryHex, { opacity: 0.92 });
        let geo: THREE.BufferGeometry = crystalShardGeo;
        if (isUmbral) geo = lightningGeo;
        else if (isSolar) geo = unitCylinderGeo;

        const m = new THREE.Mesh(geo, satMat);
        const rMul = 0.55 + (i % 3) * 0.22;
        const hOff = isSolar ? 1.7 + (i % 2) * 0.6 : 0.9 + (i % 3) * 0.55;
        m.position.set(cx + Math.cos(ang) * rad * rMul, cy + hOff, cz + Math.sin(ang) * rad * rMul);
        if (isSolar) {
          m.scale.set(0.08, 2.1, 0.08);
          m.rotation.set(0.32 * Math.cos(ang), 0, 0.32 * Math.sin(ang));
        } else if (isUmbral) {
          m.scale.set(0.95, 1.35, 0.95);
          m.rotation.set((i - 2) * 0.25, ang, (i % 2 === 0 ? 1 : -1) * 0.42);
        } else if (isArcane) {
          m.scale.set(0.34, 0.72, 0.34);
          m.rotation.set(0.2, ang, 0.35);
        } else {
          // Bladeweaver aero wind-blades
          m.scale.set(0.24, 0.92, 0.14);
          m.rotation.set(Math.PI * 0.38, ang, 0.6);
        }
        fxRoot.add(m);
        satellites.push({ mesh: m, mat: satMat, baseAng: ang, hOff, rMul });
      }

      // 3. Signature energy flash flare crescent at impact altitude
      const flareShader = makeSlashShaderMat('#ffffff', primaryHex, 0.95);
      const flareArc = new THREE.Mesh(polarCrescentGeo, flareShader.mat);
      flareArc.position.set(cx, cy + (isSolar ? 1.8 : 1.15), cz);
      flareArc.rotation.set(isSolar ? -Math.PI * 0.18 : -Math.PI * 0.44, p.yaw, isUmbral ? 0.65 : 0.15);
      fxRoot.add(flareArc);

      registerEffect(fxRoot, isArcane ? 0.95 : 0.78, (t, dt) => {
        const pop = Math.min(1, t * 5.2);
        const fade = Math.max(0, 1 - Math.pow(t, 1.45));
        const ringScale = Math.max(0.1, rad * (0.35 + pop * 0.62 + t * 0.28));
        ringA.scale.setScalar(ringScale);
        ringB.scale.setScalar(ringScale * 0.84);
        ringA.rotation.z += dt * (isUmbral ? 9.5 : 6.2);
        ringB.rotation.z -= dt * (isArcane ? 7.8 : 5.4);
        (ringA.material as THREE.MeshBasicMaterial).opacity = 0.86 * fade;
        (ringB.material as THREE.MeshBasicMaterial).opacity = 0.78 * fade;

        flareShader.uniforms.uTime.value = elapsedTime;
        flareShader.uniforms.uProgress.value = t;
        flareShader.uniforms.uOpacity.value = 0.95 * fade;
        flareArc.scale.setScalar(Math.max(0.2, rad * (0.38 + t * 0.48)));
        flareArc.rotation.z += dt * (isUmbral ? 11.5 : 7.5);

        const spinSpeed = isArcane ? 5.2 : isUmbral ? 8.0 : 6.8;
        for (let i = 0; i < satellites.length; i++) {
          const s = satellites[i];
          const curAng = s.baseAng + t * spinSpeed * (isSolar ? -1 : 1);
          const curR = rad * s.rMul * (0.55 + t * 0.85);
          const lift = isSolar ? t * 2.2 : isArcane ? Math.sin(t * Math.PI) * 1.4 : t * 1.15;
          s.mesh.position.set(cx + Math.cos(curAng) * curR, cy + s.hOff + lift, cz + Math.sin(curAng) * curR);
          s.mesh.rotation.y += dt * 7.5;
          s.mat.opacity = 0.92 * fade;
        }
      });
    };
    spawnJobSignatureSuperLayer();

    // --- ARCANIST: ARCANE BARRAGE (Hovering Multi-Ring Astral Circles + Converging Starlight Pillars + Nebula Burst) ---
    if (p.effectType === 'arcane_barrage') {
      const sy = Math.max(p.startY, groundHeightAt(p.startX, p.startZ));
      const impactRadius = Math.max(3.6, p.radius || 5.5);
      const convergeAt = 0.36;
      const mainCol = p.color || '#c084fc';

      // Ground Astral Target Sigil + Hovering Multi-Ring Astral Magic Circles
      const groundSigil = spawnRunicSigilDisc(root, mainCol, '#38bdf8', p.targetX, gy, p.targetZ, impactRadius * 0.56, 0, 0.94);
      const hoverCircleLow = spawnRunicSigilDisc(root, '#38bdf8', mainCol, p.targetX, gy + 2.4, p.targetZ, impactRadius * 0.38, 0, 0.88);
      const hoverCircleHigh = spawnRunicSigilDisc(root, '#f472b6', '#67e8f9', p.targetX, gy + 4.8, p.targetZ, impactRadius * 0.5, 0, 0.88);

      // 5 spiraling starlight orbs
      const orbs: {
        group: THREE.Group;
        orbMat: THREE.MeshBasicMaterial;
        glowMat: THREE.SpriteMaterial;
        baseAngle: number;
        heightOffset: number;
      }[] = [];
      for (let i = 0; i < 5; i++) {
        const orbGroup = new THREE.Group();
        const orbColor = i % 2 === 0 ? mainCol : '#38bdf8';
        const orbMat = makeBasicMat('#ffffff', { opacity: 0.96 });
        const orbMesh = new THREE.Mesh(orbGeo, orbMat);
        orbMesh.scale.setScalar(0.86);
        const { sprite, mat: glowMat } = makeGlowSprite(orbColor, 2.35, 0.95);
        orbGroup.add(orbMesh, sprite);
        root.add(orbGroup);
        orbs.push({
          group: orbGroup,
          orbMat,
          glowMat,
          baseAngle: (i / 5) * Math.PI * 2,
          heightOffset: (i % 3) * 0.9,
        });
      }

      // Revealed on convergence: Constellation Fissure + Helical Starlight Laser Pillars + Cosmic Nebula Dome
      const fissureSigil = spawnRunicSigilDisc(root, '#67e8f9', mainCol, p.targetX, gy + 0.05, p.targetZ, impactRadius * 0.78, 1, 0.96);
      fissureSigil.mesh.visible = false;

      const mainBeamVortex = makeVortexShaderMat(mainCol, '#38bdf8', { twist: 12.0, bands: 6.0, scrollSpeed: 18.0, opacity: 0.92 });
      const coreBeamVortex = makeVortexShaderMat('#e0f2fe', '#f472b6', { twist: -10.0, bands: 4.0, scrollSpeed: 22.0, opacity: 0.96 });
      const outerBeam = new THREE.Mesh(beamGeo, mainBeamVortex.mat);
      const innerBeam = new THREE.Mesh(beamGeo, coreBeamVortex.mat);
      outerBeam.position.set(p.targetX, gy + 6.75, p.targetZ);
      innerBeam.position.set(p.targetX, gy + 6.75, p.targetZ);
      outerBeam.visible = false;
      innerBeam.visible = false;
      root.add(outerBeam, innerBeam);

      const nebulaDome = makeDomeShaderMat(mainCol, '#38bdf8', { hexScale: 2.8, opacity: 0.9 });
      const nebulaMesh = new THREE.Mesh(domeSphereGeo, nebulaDome.mat);
      nebulaMesh.position.set(p.targetX, gy + 0.05, p.targetZ);
      nebulaMesh.visible = false;
      root.add(nebulaMesh);

      const { sprite: coreFlash, mat: coreFlashMat } = makeGlowSprite('#e0f2fe', 5.6, 0.96);
      coreFlash.position.set(p.targetX, gy + 1.35, p.targetZ);
      coreFlash.visible = false;
      root.add(coreFlash);

      let converged = false;
      registerEffect(root, 1.22, (t, dt) => {
        groundSigil.uniforms.uTime.value = elapsedTime;
        groundSigil.uniforms.uProgress.value = t;
        hoverCircleLow.uniforms.uTime.value = elapsedTime;
        hoverCircleHigh.uniforms.uTime.value = elapsedTime;

        groundSigil.mesh.rotation.z += dt * 3.2;
        hoverCircleLow.mesh.rotation.z -= dt * 4.5;
        hoverCircleHigh.mesh.rotation.z += dt * 3.8;

        if (t < convergeAt) {
          const u = t / convergeAt;
          const easeU = u * u;
          const cx = THREE.MathUtils.lerp(p.startX, p.targetX, Math.min(1, u * 1.15));
          const cz = THREE.MathUtils.lerp(p.startZ, p.targetZ, Math.min(1, u * 1.15));
          const spiralR = THREE.MathUtils.lerp(impactRadius * 0.88, 0.2, easeU);
          orbs.forEach((orb) => {
            const ang = orb.baseAngle + u * Math.PI * 3.0;
            const cy = THREE.MathUtils.lerp(sy + 3.2 + orb.heightOffset, gy + 1.0, easeU) + Math.sin(u * Math.PI) * 1.1;
            orb.group.position.set(cx + Math.cos(ang) * spiralR, cy, cz + Math.sin(ang) * spiralR);
            orb.group.scale.setScalar(0.85 + Math.sin(u * Math.PI) * 0.35);
          });
          groundSigil.mesh.scale.setScalar(impactRadius * (0.4 + u * 0.28));
          hoverCircleLow.mesh.scale.setScalar(impactRadius * (0.3 + u * 0.2));
          hoverCircleHigh.mesh.scale.setScalar(impactRadius * (0.42 + u * 0.22));
        } else {
          if (!converged) {
            converged = true;
            orbs.forEach((o) => {
              o.group.visible = false;
            });
            fissureSigil.mesh.visible = true;
            outerBeam.visible = true;
            innerBeam.visible = true;
            nebulaMesh.visible = true;
            coreFlash.visible = true;
          }
          const postT = (t - convergeAt) / (1 - convergeAt);
          const fade = Math.max(0, 1 - postT);
          const beamWidth = (1 + Math.sin(Math.min(1, postT * 3) * Math.PI) * 0.38) * (1 - postT * 0.62);

          mainBeamVortex.uniforms.uTime.value = elapsedTime;
          mainBeamVortex.uniforms.uOpacity.value = 0.92 * fade;
          coreBeamVortex.uniforms.uTime.value = elapsedTime;
          coreBeamVortex.uniforms.uOpacity.value = 0.96 * fade;

          outerBeam.scale.set(beamWidth * 1.35, 1, beamWidth * 1.35);
          innerBeam.scale.set(beamWidth * 0.55, 1, beamWidth * 0.55);

          fissureSigil.uniforms.uTime.value = elapsedTime;
          fissureSigil.uniforms.uProgress.value = postT;
          fissureSigil.uniforms.uOpacity.value = 0.96 * fade;
          fissureSigil.mesh.scale.setScalar(impactRadius * (0.64 + postT * 0.42));

          groundSigil.uniforms.uOpacity.value = 0.9 * fade;
          hoverCircleLow.uniforms.uOpacity.value = 0.85 * fade;
          hoverCircleHigh.uniforms.uOpacity.value = 0.85 * fade;

          nebulaDome.uniforms.uTime.value = elapsedTime;
          nebulaDome.uniforms.uProgress.value = postT;
          nebulaDome.uniforms.uOpacity.value = 0.86 * Math.pow(fade, 1.15);
          const domeR = impactRadius * (0.28 + (1 - Math.pow(1 - postT, 2.4)) * 0.72);
          nebulaMesh.scale.set(domeR, domeR * 0.88, domeR);

          coreFlash.scale.setScalar(5.4 * (0.7 + postT * 0.95));
          coreFlashMat.opacity = 0.96 * Math.pow(fade, 0.85);
        }
      });
      return;
    }

    // --- VALKYRIE: AEGIS DOME (Hexagonal Fresnel Shield Dome + Rotating Sacred Halo Runes) ---
    if (p.effectType === 'aegis_dome') {
      const sy = Math.max(p.startY, groundHeightAt(p.startX, p.startZ));
      const domeScale = THREE.MathUtils.clamp((p.radius || 5.0) * 0.24, 0.95, 1.5);
      const mainCol = p.color || '#fcd34d';

      const groundSeal = spawnRunicSigilDisc(root, mainCol, '#f59e0b', p.startX, sy, p.startZ, 2.55 * domeScale, 2, 0.95);
      const overheadHalo = spawnRunicSigilDisc(root, '#fef08a', '#f59e0b', p.startX, sy + 2.75 * domeScale, p.startZ, 1.45 * domeScale, 2, 0.9);

      const shieldShader = makeDomeShaderMat(mainCol, '#f59e0b', { hexScale: 3.8, opacity: 0.9 });
      const dome = new THREE.Mesh(shieldGeo, shieldShader.mat);
      dome.position.set(p.startX, sy + 1.25, p.startZ);
      root.add(dome);

      const ribbons: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; speed: number; phase: number }[] = [];
      const ribbonColors = ['#fde047', '#f59e0b', '#fffbeb'];
      for (let i = 0; i < 3; i++) {
        const rMat = makeBasicMat(ribbonColors[i], { opacity: 0.9 });
        const rMesh = new THREE.Mesh(torusRibbonGeo, rMat);
        rMesh.position.set(p.startX, sy + 0.45 + i * 0.42, p.startZ);
        rMesh.rotation.set(Math.PI * 0.38 + (i - 1) * 0.24, i * 1.1, (i - 1) * 0.38);
        rMesh.scale.setScalar(2.2 * domeScale);
        root.add(rMesh);
        ribbons.push({
          mesh: rMesh,
          mat: rMat,
          speed: (i % 2 === 0 ? 1 : -1) * (4.4 + i * 1.2),
          phase: i * 0.25,
        });
      }

      const { sprite: auraGlow, mat: auraGlowMat } = makeGlowSprite('#fde047', 4.8 * domeScale, 0.72);
      auraGlow.position.set(p.startX, sy + 1.35, p.startZ);
      root.add(auraGlow);

      registerEffect(root, 1.38, (t, dt) => {
        const pop = Math.min(1, t * 5.0);
        const easePop = 1 - Math.pow(1 - pop, 3);
        const fade = Math.max(0, 1 - Math.max(0, t - 0.42) / 0.58);

        shieldShader.uniforms.uTime.value = elapsedTime;
        shieldShader.uniforms.uProgress.value = t;
        shieldShader.uniforms.uOpacity.value = 0.9 * fade;
        dome.scale.setScalar(Math.max(1e-3, easePop * domeScale));
        dome.rotation.y += dt * 0.85;

        groundSeal.uniforms.uTime.value = elapsedTime;
        groundSeal.uniforms.uProgress.value = t;
        groundSeal.uniforms.uOpacity.value = 0.95 * fade;
        groundSeal.mesh.rotation.z += dt * 2.2;
        groundSeal.mesh.scale.setScalar(2.55 * domeScale * (0.8 + easePop * 0.26));

        overheadHalo.uniforms.uTime.value = elapsedTime;
        overheadHalo.uniforms.uOpacity.value = 0.88 * fade;
        overheadHalo.mesh.rotation.z -= dt * 3.4;

        auraGlowMat.opacity = 0.72 * fade;
        auraGlow.scale.setScalar(4.8 * domeScale * (0.86 + Math.sin(t * Math.PI) * 0.22));

        ribbons.forEach((rb, idx) => {
          const rise = Math.min(1, t * 1.18 + rb.phase * 0.15);
          rb.mesh.position.y = sy + 0.35 + rise * 2.1 + idx * 0.18;
          rb.mesh.rotation.y += dt * rb.speed;
          rb.mesh.scale.setScalar(domeScale * (2.38 - rise * 0.34));
          rb.mat.opacity = 0.9 * fade;
        });
      });
      return;
    }

    // --- SHADOWBLADE: ECLIPSE CROSS (Twin Crimson-Violet Void X-Slashes + Phantom Blink-Cut Lines + Shattering Umbral Star) ---
    if (p.effectType === 'eclipse_cross') {
      const impactRadius = Math.max(3.8, p.radius || 6.4);
      const mainCol = p.color || '#f43f5e';

      const umbralSigil = spawnRunicSigilDisc(root, mainCol, '#a855f7', p.targetX, gy, p.targetZ, impactRadius * 0.76, 3, 0.96);

      // Twin colossal crisscrossing crimson-violet void X-slash shader crescents
      const xGroup = new THREE.Group();
      xGroup.position.set(p.targetX, gy + 1.65, p.targetZ);
      xGroup.rotation.set(-0.14, p.yaw, 0);
      root.add(xGroup);

      const xArms: {
        arm: THREE.Group;
        slashShader: ReturnType<typeof makeSlashShaderMat>;
        voidShader: ReturnType<typeof makeSlashShaderMat>;
        dir: number;
      }[] = [];
      for (let i = 0; i < 2; i++) {
        const dir = i === 0 ? 1 : -1;
        const arm = new THREE.Group();
        arm.rotation.set(0.18 * dir, 0, dir * (Math.PI * 0.26));

        const slashShader = makeSlashShaderMat(mainCol, '#c084fc', 0.98);
        const voidShader = makeSlashShaderMat('#a855f7', '#fb7185', 0.88);
        const primaryArc = new THREE.Mesh(polarCrescentGeo, slashShader.mat);
        const secondaryArc = new THREE.Mesh(polarCrescentGeo, voidShader.mat);
        primaryArc.scale.set(1.42, 1.56, 1);
        secondaryArc.scale.set(1.18, 1.38, 1);
        secondaryArc.rotation.z = 0.16 * dir;
        if (dir < 0) {
          primaryArc.rotation.y = Math.PI;
          secondaryArc.rotation.y = Math.PI;
        }
        arm.add(primaryArc, secondaryArc);
        xGroup.add(arm);
        xArms.push({ arm, slashShader, voidShader, dir });
      }

      // 6 rapid phantom blink-cut dimensional threads slicing across target volume
      const blinkLines: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI + 0.22;
        const tilt = ((i % 3) - 1) * 0.42;
        const len = impactRadius * 1.45;
        const bMat = makeBasicMat(i % 2 === 0 ? '#ffffff' : '#e879f9', { opacity: 0.95 });
        const bMesh = new THREE.Mesh(unitCylinderGeo, bMat);
        const dx = Math.cos(ang) * len * 0.5;
        const dz = Math.sin(ang) * len * 0.5;
        const dy = Math.sin(tilt) * 1.5;
        orientCylinderBetween(
          bMesh,
          p.targetX - dx,
          gy + 1.4 - dy,
          p.targetZ - dz,
          p.targetX + dx,
          gy + 1.4 + dy,
          p.targetZ + dz,
          i % 2 === 0 ? 0.045 : 0.075,
        );
        root.add(bMesh);
        blinkLines.push({ mesh: bMesh, mat: bMat });
      }

      // Void sphere pop + shockwave ring + 10 spiraling umbral shards
      const voidDome = makeDomeShaderMat(mainCol, '#7e22ce', { hexScale: 4.2, opacity: 0.78 });
      const voidSphere = new THREE.Mesh(domeSphereGeo, voidDome.mat);
      voidSphere.position.set(p.targetX, gy + 0.06, p.targetZ);
      root.add(voidSphere);

      const { sprite: xFlash, mat: xFlashMat } = makeGlowSprite('#fb7185', 5.8, 0.96);
      xFlash.position.set(p.targetX, gy + 1.55, p.targetZ);
      root.add(xFlash);

      const shards: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; baseAng: number; baseR: number; speed: number }[] = [];
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const col = i % 3 === 0 ? '#c084fc' : i % 2 === 0 ? mainCol : '#fda4af';
        const sMat = makeBasicMat(col, { opacity: 0.94 });
        const sMesh = new THREE.Mesh(crystalShardGeo, sMat);
        const baseR = 0.7 + (i % 3) * 0.52;
        sMesh.position.set(p.targetX + Math.cos(ang) * baseR, gy + 0.5, p.targetZ + Math.sin(ang) * baseR);
        sMesh.rotation.z = -Math.cos(ang) * 0.58;
        sMesh.rotation.x = Math.sin(ang) * 0.58;
        sMesh.scale.setScalar(0.85 + (i % 2) * 0.36);
        root.add(sMesh);
        shards.push({ mesh: sMesh, mat: sMat, baseAng: ang, baseR, speed: 4.6 + (i % 3) * 1.2 });
      }

      registerEffect(root, 1.1, (t, dt) => {
        const snap = Math.min(1, t / 0.16);
        const fade = Math.max(0, 1 - Math.max(0, t - 0.16) / 0.84);

        umbralSigil.uniforms.uTime.value = elapsedTime;
        umbralSigil.uniforms.uProgress.value = t;
        umbralSigil.uniforms.uOpacity.value = 0.96 * fade;
        umbralSigil.mesh.rotation.z -= dt * 3.6;

        xArms.forEach((xa) => {
          xa.arm.scale.setScalar(0.42 + snap * 1.04 + t * 0.32);
          xa.arm.rotation.z = xa.dir * (Math.PI * 0.26) + xa.dir * t * 0.22;
          xa.slashShader.uniforms.uTime.value = elapsedTime;
          xa.slashShader.uniforms.uProgress.value = t * 0.85;
          xa.slashShader.uniforms.uOpacity.value = 0.98 * fade;
          xa.voidShader.uniforms.uTime.value = elapsedTime;
          xa.voidShader.uniforms.uProgress.value = t * 0.92;
          xa.voidShader.uniforms.uOpacity.value = 0.88 * fade;
        });

        const blinkFade = Math.max(0, 1 - t * 2.1);
        blinkLines.forEach((bl, idx) => {
          bl.mat.opacity = blinkFade * (idx % 2 === 0 ? 0.96 : 0.8);
        });

        voidDome.uniforms.uTime.value = elapsedTime;
        voidDome.uniforms.uOpacity.value = 0.76 * Math.pow(fade, 1.3);
        const vr = impactRadius * (0.22 + (1 - Math.pow(1 - t, 2.5)) * 0.65);
        voidSphere.scale.set(vr, vr * 0.82, vr);

        xFlash.scale.setScalar(5.8 * (0.65 + t * 0.85));
        xFlashMat.opacity = 0.96 * Math.pow(fade, 0.85);

        shards.forEach((s) => {
          const curAng = s.baseAng + t * s.speed;
          const r = s.baseR + t * impactRadius * 0.54;
          s.mesh.position.set(p.targetX + Math.cos(curAng) * r, gy + 0.45 + t * 2.6, p.targetZ + Math.sin(curAng) * r);
          s.mesh.rotation.y += dt * 6.5;
          s.mat.opacity = 0.94 * fade;
        });
      });
      return;
    }

    // --- METEOR BURST (Bladeweaver Aero/Astral Sky-Blade OR Arcanist Cosmic Nebula Meteor) & VALKYRIE LANCE DROP ---
    if (p.effectType === 'meteor_burst' || p.effectType === 'lance_drop') {
      const isLance = p.effectType === 'lance_drop';
      const parsedCol = new THREE.Color(p.color || (isLance ? '#fb923c' : '#60a5fa'));
      // Distinguish Arcanist Celestial Meteor (#f472b6 / #c084fc warm magenta/violet) from Bladeweaver Sky-Blade (#60a5fa Aero blue)
      const isCosmicArcanist = !isLance && parsedCol.r > 0.62 && parsedCol.b > 0.52;
      const impactRadius = Math.max(3.6, p.radius);
      const mainHex = p.color || (isLance ? '#fb923c' : '#60a5fa');
      const accentHex = isLance ? '#fde047' : isCosmicArcanist ? '#38bdf8' : '#22d3ee';
      const sigilStyle: 0 | 1 | 2 | 3 = isLance ? 2 : 0;

      // 1. Sky Teleportation Rune Rift(s) overhead
      const skyRune1 = spawnRunicSigilDisc(root, accentHex, mainHex, p.targetX, gy + 14.0, p.targetZ, impactRadius * 0.58, sigilStyle, 0.94);
      const skyRune2 = isCosmicArcanist
        ? spawnRunicSigilDisc(root, '#c084fc', '#38bdf8', p.targetX, gy + 11.2, p.targetZ, impactRadius * 0.42, 0, 0.9)
        : null;

      // 2. Ground Target Telegraph Magic Circle
      const groundRune = spawnRunicSigilDisc(root, mainHex, accentHex, p.targetX, gy, p.targetZ, impactRadius * 0.54, sigilStyle, 0.92);

      // 3. Descending Giant 3D Blade / Solar Spear / Cosmic Astral Meteor Core
      const weaponPivot = new THREE.Group();
      const weaponModel =
        !isLance && colabMeteorBlade
          ? colabMeteorBlade.clone(true)
          : buildProceduralGiantBlade(mainHex, isLance, weaponBladeGeos);
      weaponPivot.add(weaponModel);
      if (isCosmicArcanist) {
        const meteorCoreMat = makeBasicMat('#ffffff', { opacity: 0.95 });
        const meteorCore = new THREE.Mesh(orbGeo, meteorCoreMat);
        meteorCore.scale.setScalar(3.4);
        const { sprite: nebulaHalo } = makeGlowSprite(mainHex, 8.2, 0.92);
        weaponPivot.add(meteorCore, nebulaHalo);
      }
      weaponPivot.position.set(p.targetX, gy + 16.0, p.targetZ);
      weaponPivot.rotation.y = p.yaw;
      root.add(weaponPivot);

      // Valkyrie Solar Spear-from-Heaven beam OR Arcanist 3 converging starlight laser pillars
      const heavenPillarShader = makeVortexShaderMat(
        isLance ? '#fde047' : mainHex,
        isLance ? '#fb923c' : accentHex,
        { twist: isLance ? 8.0 : 12.0, bands: 6.0, scrollSpeed: 20.0, opacity: 0.9 },
      );
      const heavenPillar = new THREE.Mesh(beamGeo, heavenPillarShader.mat);
      heavenPillar.position.set(p.targetX, gy + 6.8, p.targetZ);
      heavenPillar.visible = isLance;
      root.add(heavenPillar);

      const convergingLasers: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; ang: number }[] = [];
      if (isCosmicArcanist) {
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + 0.4;
          const lMat = makeBasicMat(i % 2 === 0 ? '#67e8f9' : '#f472b6', { opacity: 0.85 });
          const lMesh = new THREE.Mesh(unitCylinderGeo, lMat);
          orientCylinderBetween(
            lMesh,
            p.targetX + Math.cos(ang) * impactRadius * 0.85,
            gy + 13.8,
            p.targetZ + Math.sin(ang) * impactRadius * 0.85,
            p.targetX,
            gy + 0.4,
            p.targetZ,
            0.14,
          );
          root.add(lMesh);
          convergingLasers.push({ mesh: lMesh, mat: lMat, ang });
        }
      }

      // 4. Revealed on Impact: Voronoi Fissure Crater + Helical Cyclone/Nebula Dome + Erupting 3D Crystal Shards
      const fissureCrater = spawnRunicSigilDisc(root, mainHex, accentHex, p.targetX, gy + 0.04, p.targetZ, impactRadius * 0.82, 1, 0.98);
      fissureCrater.mesh.visible = false;

      const impactVortexShader = makeVortexShaderMat(mainHex, accentHex, {
        twist: 10.5,
        bands: 5.0,
        scrollSpeed: 16.0,
        opacity: 0.86,
      });
      const impactCyclone = new THREE.Mesh(coneGeo, impactVortexShader.mat);
      impactCyclone.position.set(p.targetX, gy + 2.2, p.targetZ);
      impactCyclone.visible = false;
      root.add(impactCyclone);

      const impactDomeShader = makeDomeShaderMat(mainHex, accentHex, {
        hexScale: isLance ? 3.8 : 2.8,
        opacity: 0.85,
      });
      const impactDome = new THREE.Mesh(domeSphereGeo, impactDomeShader.mat);
      impactDome.position.set(p.targetX, gy + 0.05, p.targetZ);
      impactDome.visible = false;
      root.add(impactDome);

      const shockMat1 = makeBasicMat('#ffffff', { opacity: 0.92 });
      const shockMat2 = makeBasicMat(mainHex, { opacity: 0.86 });
      const shockRing1 = new THREE.Mesh(ringGeo, shockMat1);
      const shockRing2 = new THREE.Mesh(ringGeo, shockMat2);
      shockRing1.rotation.x = -Math.PI / 2;
      shockRing2.rotation.x = -Math.PI / 2;
      shockRing1.position.set(p.targetX, gy + 0.16, p.targetZ);
      shockRing2.position.set(p.targetX, gy + 0.22, p.targetZ);
      shockRing1.visible = false;
      shockRing2.visible = false;
      root.add(shockRing1, shockRing2);

      const shardGroup = new THREE.Group();
      shardGroup.position.set(p.targetX, gy, p.targetZ);
      shardGroup.visible = false;
      const shardMat = new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: mainHex,
        emissiveIntensity: 1.05,
        roughness: 0.15,
        metalness: 0.25,
        transparent: true,
        opacity: 0.94,
      });
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const r = impactRadius * 0.44;
        const shard = new THREE.Mesh(crystalShardGeo, shardMat);
        shard.position.set(Math.cos(ang) * r, 0.65, Math.sin(ang) * r);
        shard.rotation.z = -Math.cos(ang) * 0.44;
        shard.rotation.x = Math.sin(ang) * 0.44;
        shard.scale.setScalar(0.88 + (i % 3) * 0.3);
        shardGroup.add(shard);
      }
      root.add(shardGroup);

      let impacted = false;
      registerEffect(root, 1.38, (t, dt) => {
        const impactAt = 0.24;
        skyRune1.uniforms.uTime.value = elapsedTime;
        groundRune.uniforms.uTime.value = elapsedTime;
        if (skyRune2) skyRune2.uniforms.uTime.value = elapsedTime;
        heavenPillarShader.uniforms.uTime.value = elapsedTime;

        if (t < impactAt) {
          const dropT = t / impactAt;
          const easeIn = dropT * dropT * dropT;
          weaponPivot.position.y = gy + 16.0 * (1 - easeIn) + 2.9;
          weaponPivot.rotation.y += dt * 4.8;
          skyRune1.mesh.rotation.z += dt * 5.0;
          if (skyRune2) skyRune2.mesh.rotation.z -= dt * 6.5;
          groundRune.mesh.rotation.z -= dt * 3.6;
          groundRune.mesh.scale.setScalar(impactRadius * (0.46 + dropT * 0.24));
          if (isLance) {
            heavenPillar.scale.set(0.45 + dropT * 0.65, 1, 0.45 + dropT * 0.65);
          }
        } else {
          if (!impacted) {
            impacted = true;
            fissureCrater.mesh.visible = true;
            heavenPillar.visible = true;
            impactCyclone.visible = !isLance;
            impactDome.visible = isLance || isCosmicArcanist;
            shockRing1.visible = true;
            shockRing2.visible = true;
            shardGroup.visible = true;
            skyRune1.mesh.visible = false;
            if (skyRune2) skyRune2.mesh.visible = false;
            convergingLasers.forEach((cl) => {
              cl.mesh.visible = false;
            });
          }
          const postT = (t - impactAt) / (1 - impactAt);
          const fade = Math.max(0, 1 - postT);

          weaponPivot.position.y = gy + 2.9 - Math.min(0.48, postT * 1.15);
          weaponPivot.scale.setScalar(1 + Math.max(0, 0.18 - postT) * 1.15);

          groundRune.mesh.rotation.z += dt * 2.2;
          groundRune.uniforms.uOpacity.value = 0.88 * fade;

          fissureCrater.uniforms.uTime.value = elapsedTime;
          fissureCrater.uniforms.uProgress.value = postT;
          fissureCrater.uniforms.uOpacity.value = 0.98 * Math.pow(fade, 0.78);

          const beamW = (1.15 + Math.sin(Math.min(1, postT * 3.2) * Math.PI) * 0.45) * (1 - postT * 0.68);
          heavenPillar.scale.set(beamW, 1, beamW);
          heavenPillarShader.uniforms.uOpacity.value = 0.9 * fade;

          if (impactCyclone.visible) {
            impactVortexShader.uniforms.uTime.value = elapsedTime;
            impactVortexShader.uniforms.uOpacity.value = 0.82 * fade;
            const cycR = (impactRadius / 2.4) * (0.45 + postT * 0.75);
            impactCyclone.scale.set(cycR, 0.85 + postT * 0.65, cycR);
          }

          if (impactDome.visible) {
            impactDomeShader.uniforms.uTime.value = elapsedTime;
            impactDomeShader.uniforms.uOpacity.value = 0.84 * Math.pow(fade, 1.2);
            const dr = impactRadius * (0.28 + (1 - Math.pow(1 - postT, 2.4)) * 0.74);
            impactDome.scale.set(dr, dr * 0.85, dr);
          }

          shockRing1.scale.setScalar(impactRadius * (0.4 + postT * 1.38));
          shockRing2.scale.setScalar(impactRadius * (0.22 + postT * 1.08));
          shockMat1.opacity = 0.92 * fade;
          shockMat2.opacity = 0.85 * fade;

          shardGroup.scale.y = 0.6 + Math.min(1, postT * 3.4) * 0.95;
          shardMat.opacity = 0.94 * fade;
        }
      });
      return;
    }

    // --- ARCANIST: HEAL AURA (Fresnel Sanctuary Dome + Sacred Runic Ground Sigil) ---
    if (p.effectType === 'heal_aura') {
      const sy = Math.max(p.startY, groundHeightAt(p.startX, p.startZ));
      const mainCol = p.color || '#34d399';
      const domeShader = makeDomeShaderMat(mainCol, '#fde047', { hexScale: 3.2, opacity: 0.85 });
      const dome = new THREE.Mesh(shieldGeo, domeShader.mat);
      dome.position.set(p.startX, sy + 1.2, p.startZ);
      root.add(dome);

      const rune = spawnRunicSigilDisc(root, mainCol, '#fde047', p.startX, sy, p.startZ, 2.35, 2, 0.92);
      registerEffect(root, 0.98, (t, dt) => {
        const pop = Math.min(1, t * 4.5);
        const fade = Math.max(0, 1 - Math.max(0, t - 0.3) / 0.7);
        domeShader.uniforms.uTime.value = elapsedTime;
        domeShader.uniforms.uOpacity.value = 0.85 * fade;
        dome.scale.setScalar(Math.max(1e-3, pop * 0.98));
        dome.rotation.y += dt * 1.4;

        rune.uniforms.uTime.value = elapsedTime;
        rune.uniforms.uProgress.value = t;
        rune.uniforms.uOpacity.value = 0.92 * fade;
        rune.mesh.rotation.z += dt * 2.6;
      });
      return;
    }

    // --- BLADEWEAVER & SHADOWBLADE: DASH STRIKE (Helical Dash Wake + Silhouette Ghosts + Twin Cross-Crescent Shader Waves) ---
    if (p.effectType === 'dash_strike') {
      const sy = Math.max(p.startY, groundHeightAt(p.startX, p.startZ));
      const mainCol = p.color || '#fbbf24';
      const parsed = new THREE.Color(mainCol);
      const accentCol = parsed.r > 0.8 && parsed.g < 0.3 ? '#a855f7' : '#38bdf8';

      // Helical wind/void dash wake cylinder connecting start -> target
      const wakeVortex = makeVortexShaderMat(mainCol, accentCol, {
        twist: 10.0,
        bands: 5.0,
        scrollSpeed: 22.0,
        opacity: 0.82,
      });
      const wakeMesh = new THREE.Mesh(unitCylinderGeo, wakeVortex.mat);
      orientCylinderBetween(wakeMesh, p.startX, sy + 1.05, p.startZ, p.targetX, gy + 1.05, p.targetZ, 0.62);
      root.add(wakeMesh);

      const ghosts: { mesh: THREE.Mesh; shader: ReturnType<typeof makeDomeShaderMat> }[] = [];
      for (let i = 0; i < 3; i++) {
        const u = i / 2;
        const gShader = makeDomeShaderMat(mainCol, accentCol, { hexScale: 4.5, opacity: 0.72 - u * 0.14 });
        const gMesh = new THREE.Mesh(afterimageGeo, gShader.mat);
        gMesh.position.set(
          THREE.MathUtils.lerp(p.startX, p.targetX, u * 0.82),
          THREE.MathUtils.lerp(sy, gy, u * 0.82) + 0.95,
          THREE.MathUtils.lerp(p.startZ, p.targetZ, u * 0.82),
        );
        gMesh.rotation.set(0.28, p.yaw, 0);
        root.add(gMesh);
        ghosts.push({ mesh: gMesh, shader: gShader });
      }

      const cross1Shader = makeSlashShaderMat('#ffffff', mainCol, 0.98);
      const cross2Shader = makeSlashShaderMat(mainCol, accentCol, 0.96);
      const cross1 = new THREE.Mesh(polarCrescentGeo, cross1Shader.mat);
      const cross2 = new THREE.Mesh(polarCrescentGeo, cross2Shader.mat);
      cross1.position.set(p.targetX, gy + 1.25, p.targetZ);
      cross2.position.set(p.targetX, gy + 1.25, p.targetZ);
      cross1.rotation.set(0.45, p.yaw, 0.55);
      cross2.rotation.set(-0.45, p.yaw + Math.PI * 0.65, -0.55);
      root.add(cross1, cross2);

      const impactRune = spawnRunicSigilDisc(root, mainCol, accentCol, p.targetX, gy, p.targetZ, Math.max(1.8, p.radius * 0.6), 1, 0.92);

      registerEffect(root, 0.66, (t, dt) => {
        const fade = Math.max(0, 1 - t);
        wakeVortex.uniforms.uTime.value = elapsedTime;
        wakeVortex.uniforms.uOpacity.value = 0.82 * Math.pow(fade, 1.3);

        ghosts.forEach((g, idx) => {
          g.shader.uniforms.uTime.value = elapsedTime;
          g.shader.uniforms.uOpacity.value = Math.max(0, (0.72 - idx * 0.14) * (1 - t * 1.15));
          g.mesh.scale.setScalar(1 + t * 0.22);
        });

        cross1Shader.uniforms.uTime.value = elapsedTime;
        cross1Shader.uniforms.uProgress.value = t;
        cross1Shader.uniforms.uOpacity.value = 0.98 * fade;
        cross2Shader.uniforms.uTime.value = elapsedTime;
        cross2Shader.uniforms.uProgress.value = t;
        cross2Shader.uniforms.uOpacity.value = 0.96 * fade;

        cross1.rotation.z += dt * 9.5;
        cross2.rotation.z -= dt * 10.5;
        cross1.scale.setScalar(0.85 + t * 1.05);
        cross2.scale.setScalar(0.78 + t * 1.18);

        impactRune.uniforms.uTime.value = elapsedTime;
        impactRune.uniforms.uProgress.value = t;
        impactRune.uniforms.uOpacity.value = 0.92 * fade;
        impactRune.mesh.rotation.z += dt * 4.0;
      });
      return;
    }

    // --- BLADEWEAVER & VALKYRIE SLASH NOVA / SHADOWBLADE SHADOW FLURRY ---
    const isShadowFlurry = p.effectType === 'shadow_flurry';
    const mainCol = p.color || (isShadowFlurry ? '#fb7185' : '#38bdf8');
    const accentCol = isShadowFlurry ? '#a855f7' : '#67e8f9';
    const vortexRadius = Math.max(2.6, p.radius * 0.72);

    const groundSeal = spawnRunicSigilDisc(
      root,
      mainCol,
      accentCol,
      p.targetX,
      gy,
      p.targetZ,
      vortexRadius * 0.82,
      isShadowFlurry ? 3 : 0,
      0.92,
    );

    const cycloneVortex = makeVortexShaderMat(mainCol, accentCol, {
      twist: isShadowFlurry ? 13.0 : 9.5,
      bands: 5.0,
      scrollSpeed: 18.0,
      opacity: 0.76,
    });
    const cone = new THREE.Mesh(coneGeo, cycloneVortex.mat);
    cone.position.set(p.targetX, gy + 2.05, p.targetZ);
    root.add(cone);

    const slashes: {
      mesh: THREE.Mesh;
      shader: ReturnType<typeof makeSlashShaderMat>;
      dir: number;
      baseScale: number;
    }[] = [];
    for (let i = 0; i < 3; i++) {
      const sShader = makeSlashShaderMat(i === 1 ? '#ffffff' : mainCol, accentCol, 0.96);
      const sMesh = new THREE.Mesh(polarSlashWideGeo, sShader.mat);
      sMesh.position.set(p.targetX, gy + 0.88 + i * 0.46, p.targetZ);
      sMesh.rotation.set(-Math.PI / 2 + (i - 1) * 0.36, i * 0.45, p.yaw + i * 2.1);
      const baseScale = 0.95 + i * 0.24;
      sMesh.scale.setScalar(baseScale);
      root.add(sMesh);
      slashes.push({ mesh: sMesh, shader: sShader, dir: i % 2 === 0 ? 1 : -1, baseScale });
    }

    // Shadowblade signature phantom blink-cut lines during Shadow Flurry
    const flurryCuts: { mat: THREE.MeshBasicMaterial }[] = [];
    if (isShadowFlurry) {
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI + 0.3;
        const cMat = makeBasicMat(i % 2 === 0 ? '#ffffff' : '#e879f9', { opacity: 0.95 });
        const cMesh = new THREE.Mesh(unitCylinderGeo, cMat);
        const halfLen = vortexRadius * 1.15;
        orientCylinderBetween(
          cMesh,
          p.targetX - Math.cos(ang) * halfLen,
          gy + 0.8 + (i % 3) * 0.55,
          p.targetZ - Math.sin(ang) * halfLen,
          p.targetX + Math.cos(ang) * halfLen,
          gy + 1.5 - (i % 2) * 0.4,
          p.targetZ + Math.sin(ang) * halfLen,
          0.048,
        );
        root.add(cMesh);
        flurryCuts.push({ mat: cMat });
      }
    }

    registerEffect(root, isShadowFlurry ? 0.6 : 0.74, (t, dt) => {
      const fade = Math.max(0, 1 - t);
      groundSeal.uniforms.uTime.value = elapsedTime;
      groundSeal.uniforms.uProgress.value = t;
      groundSeal.uniforms.uOpacity.value = 0.92 * fade;
      groundSeal.mesh.rotation.z += dt * 4.5;
      groundSeal.mesh.scale.setScalar(vortexRadius * (0.68 + t * 0.34));

      cycloneVortex.uniforms.uTime.value = elapsedTime;
      cycloneVortex.uniforms.uOpacity.value = 0.76 * fade;
      cone.scale.set(0.68 + t * 0.72, 0.72 + t * 0.5, 0.68 + t * 0.72);

      slashes.forEach((s) => {
        s.shader.uniforms.uTime.value = elapsedTime;
        s.shader.uniforms.uProgress.value = t;
        s.shader.uniforms.uOpacity.value = 0.96 * fade;
        s.mesh.rotation.z += dt * 11.5 * s.dir;
        s.mesh.scale.setScalar(s.baseScale * (0.82 + t * 0.72));
      });

      flurryCuts.forEach((fc) => {
        fc.mat.opacity = Math.max(0, 0.95 * (1 - t * 1.5));
      });
    });
  };

  // ==========================================================================
  // 2. BOSS ATTACK VFX
  // ==========================================================================

  const triggerBossAttackVfx = (p: BossAttackVfxParams) => {
    const root = new THREE.Group();
    const gy = Math.max(p.y, groundHeightAt(p.x, p.z));

    if (p.kind === 'fire_breath') {
      const coneLen = Math.max(7.0, p.radius ?? 9.5);
      const coneSpread = coneLen * 0.42;
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);

      const breathGroup = new THREE.Group();
      breathGroup.position.set(p.x, gy + 1.55, p.z);
      breathGroup.rotation.y = p.yaw;
      root.add(breathGroup);

      const outerFlameVortex = makeVortexShaderMat('#ef4444', '#f97316', {
        twist: 7.5,
        bands: 5.0,
        scrollSpeed: 20.0,
        opacity: 0.85,
      });
      const innerFlameVortex = makeVortexShaderMat('#fbbf24', '#ffffff', {
        twist: -9.0,
        bands: 4.0,
        scrollSpeed: 24.0,
        opacity: 0.95,
      });
      const outerCone = new THREE.Mesh(flameConeGeo, outerFlameVortex.mat);
      const innerCone = new THREE.Mesh(flameConeGeo, innerFlameVortex.mat);
      outerCone.rotation.x = -Math.PI / 2;
      innerCone.rotation.x = -Math.PI / 2;
      outerCone.position.z = coneLen * 0.5;
      innerCone.position.z = coneLen * 0.46;
      outerCone.scale.set(coneSpread, coneLen, coneSpread);
      innerCone.scale.set(coneSpread * 0.58, coneLen * 0.92, coneSpread * 0.58);
      breathGroup.add(outerCone, innerCone);

      const { sprite: mouthGlow, mat: mouthGlowMat } = makeGlowSprite('#fb923c', 4.6, 0.94);
      mouthGlow.position.set(0, 0, 0.6);
      breathGroup.add(mouthGlow);

      const scorch = spawnRunicSigilDisc(
        root,
        '#f97316',
        '#ef4444',
        p.x + fx * coneLen * 0.52,
        gy + 0.04,
        p.z + fz * coneLen * 0.52,
        coneSpread * 0.92,
        1,
        0.88,
      );

      const embers: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; laneX: number; speedZ: number; rise: number; phase: number }[] = [];
      const emberColors = ['#fbbf24', '#f97316', '#ef4444'];
      for (let i = 0; i < 14; i++) {
        const eMat = makeBasicMat(emberColors[i % 3], { opacity: 0.95 });
        const eMesh = new THREE.Mesh(emberGeo, eMat);
        const laneX = (i / 13 - 0.5) * coneSpread * 0.9;
        eMesh.position.set(laneX * 0.2, 0, 0.5);
        breathGroup.add(eMesh);
        embers.push({
          mesh: eMesh,
          mat: eMat,
          laneX,
          speedZ: coneLen * (0.55 + (i % 4) * 0.14),
          rise: 1.2 + (i % 5) * 0.48,
          phase: i * 0.9,
        });
      }

      registerEffect(root, 1.05, (t, dt) => {
        const pop = Math.max(1e-3, Math.min(1, t * 4.5));
        const fade = Math.max(0, 1 - Math.max(0, t - 0.25) / 0.75);
        const pulse = 1 + Math.sin(t * 28) * 0.08;

        outerFlameVortex.uniforms.uTime.value = elapsedTime;
        outerFlameVortex.uniforms.uOpacity.value = 0.85 * fade;
        innerFlameVortex.uniforms.uTime.value = elapsedTime;
        innerFlameVortex.uniforms.uOpacity.value = 0.95 * fade;

        outerCone.scale.set(coneSpread * pop * pulse, coneLen * pop, coneSpread * pop * pulse);
        innerCone.scale.set(coneSpread * 0.58 * pop * pulse, coneLen * 0.92 * pop, coneSpread * 0.58 * pop * pulse);
        mouthGlowMat.opacity = 0.94 * fade;

        scorch.uniforms.uTime.value = elapsedTime;
        scorch.uniforms.uProgress.value = t;
        scorch.uniforms.uOpacity.value = 0.88 * fade;

        embers.forEach((em) => {
          const z = 0.6 + t * em.speedZ;
          const sway = Math.sin(t * 10 + em.phase) * 0.45;
          em.mesh.position.set(
            em.laneX * (0.2 + t * 0.9) + sway,
            t * em.rise + Math.cos(t * 8 + em.phase) * 0.25,
            z,
          );
          em.mesh.rotation.y += dt * 8;
          em.mesh.rotation.x += dt * 6;
          em.mat.opacity = 0.95 * fade;
        });
      });
      return;
    }

    if (p.kind === 'colossus_slam') {
      const slamRadius = Math.max(5.5, p.radius ?? 7.8);
      const fissure = spawnRunicSigilDisc(root, '#a855f7', '#fbbf24', p.x, gy + 0.04, p.z, slamRadius * 0.82, 1, 0.96);
      const arcaneSeal = spawnRunicSigilDisc(root, '#c084fc', '#e879f9', p.x, gy + 0.1, p.z, slamRadius * 0.64, 0, 0.9);

      const slamDome = makeDomeShaderMat('#a855f7', '#fbbf24', { hexScale: 3.4, opacity: 0.78 });
      const slamDomeMesh = new THREE.Mesh(domeSphereGeo, slamDome.mat);
      slamDomeMesh.position.set(p.x, gy + 0.05, p.z);
      root.add(slamDomeMesh);

      const ringMat1 = makeBasicMat('#e879f9', { opacity: 0.94 });
      const torusMat = makeBasicMat('#fbbf24', { opacity: 0.84 });
      const seismic1 = new THREE.Mesh(ringGeo, ringMat1);
      const seismicTorus = new THREE.Mesh(torusRibbonGeo, torusMat);
      seismic1.rotation.x = -Math.PI / 2;
      seismicTorus.rotation.x = Math.PI / 2;
      seismic1.position.set(p.x, gy + 0.18, p.z);
      seismicTorus.position.set(p.x, gy + 0.55, p.z);
      root.add(seismic1, seismicTorus);

      const spikeMat = new THREE.MeshStandardMaterial({
        color: '#e9d5ff',
        emissive: '#a855f7',
        emissiveIntensity: 1.05,
        roughness: 0.18,
        metalness: 0.3,
        transparent: true,
        opacity: 0.94,
      });
      const spikeGroup = new THREE.Group();
      spikeGroup.position.set(p.x, gy, p.z);
      root.add(spikeGroup);
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const r = slamRadius * (i % 2 === 0 ? 0.45 : 0.78);
        const spike = new THREE.Mesh(crystalShardGeo, spikeMat);
        spike.position.set(Math.cos(ang) * r, 0.72, Math.sin(ang) * r);
        spike.rotation.z = -Math.cos(ang) * 0.38;
        spike.rotation.x = Math.sin(ang) * 0.38;
        spike.scale.setScalar(1.0 + (i % 3) * 0.35);
        spikeGroup.add(spike);
      }

      const { sprite: coreFlash, mat: coreFlashMat } = makeGlowSprite('#c084fc', 5.8, 0.95);
      coreFlash.position.set(p.x, gy + 1.2, p.z);
      root.add(coreFlash);

      registerEffect(root, 1.15, (t, dt) => {
        const fade = Math.max(0, 1 - Math.max(0, t - 0.15) / 0.85);
        const erupt = Math.min(1, t * 5.2);

        fissure.uniforms.uTime.value = elapsedTime;
        fissure.uniforms.uProgress.value = t;
        fissure.uniforms.uOpacity.value = 0.96 * Math.pow(fade, 0.75);

        arcaneSeal.uniforms.uTime.value = elapsedTime;
        arcaneSeal.uniforms.uOpacity.value = 0.9 * fade;
        arcaneSeal.mesh.rotation.z += dt * 2.4;

        slamDome.uniforms.uTime.value = elapsedTime;
        slamDome.uniforms.uOpacity.value = 0.76 * Math.pow(fade, 1.3);
        const dr = slamRadius * (0.2 + (1 - Math.pow(1 - t, 2.4)) * 0.58);
        slamDomeMesh.scale.set(dr, dr * 0.75, dr);

        seismic1.scale.setScalar(slamRadius * (0.25 + t * 1.18));
        seismicTorus.scale.setScalar(slamRadius * (0.22 + t * 0.98));
        ringMat1.opacity = 0.94 * fade;
        torusMat.opacity = 0.84 * fade;

        spikeGroup.scale.set(1, 0.35 + erupt * 1.15, 1);
        spikeMat.opacity = 0.94 * fade;

        coreFlash.scale.setScalar(5.8 * (0.7 + t * 0.6));
        coreFlashMat.opacity = 0.95 * fade;
      });
      return;
    }

    if (p.kind === 'frost_pounce') {
      const frostRadius = Math.max(4.5, p.radius ?? 6.2);
      const frostFissure = spawnRunicSigilDisc(root, '#38bdf8', '#e0f2fe', p.x, gy + 0.05, p.z, frostRadius * 0.72, 1, 0.95);

      const iceRingMat1 = makeBasicMat('#e0f2fe', { opacity: 0.95 });
      const iceRing1 = new THREE.Mesh(ringGeo, iceRingMat1);
      iceRing1.rotation.x = -Math.PI / 2;
      iceRing1.position.set(p.x, gy + 0.16, p.z);
      root.add(iceRing1);

      const clawShader = makeSlashShaderMat('#7dd3fc', '#38bdf8', 0.96);
      const clawArc = new THREE.Mesh(polarSlashWideGeo, clawShader.mat);
      clawArc.position.set(p.x, gy + 1.05, p.z);
      clawArc.rotation.set(-Math.PI / 2 + 0.3, 0, p.yaw);
      root.add(clawArc);

      const frostShardGroup = new THREE.Group();
      frostShardGroup.position.set(p.x, gy, p.z);
      root.add(frostShardGroup);
      const frostShardMat = makeBasicMat('#38bdf8', { opacity: 0.92 });
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const r = frostRadius * 0.48;
        const shard = new THREE.Mesh(crystalShardGeo, frostShardMat);
        shard.position.set(Math.cos(ang) * r, 0.55, Math.sin(ang) * r);
        shard.rotation.z = -Math.cos(ang) * 0.72;
        shard.rotation.x = Math.sin(ang) * 0.72;
        shard.scale.setScalar(0.8 + (i % 3) * 0.28);
        frostShardGroup.add(shard);
      }

      const motes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; ang: number; speed: number }[] = [];
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const mMat = makeBasicMat('#bae6fd', { opacity: 0.92 });
        const mote = new THREE.Mesh(emberGeo, mMat);
        mote.position.set(p.x, gy + 0.8, p.z);
        root.add(mote);
        motes.push({ mesh: mote, mat: mMat, ang, speed: 3.5 + (i % 3) * 1.1 });
      }

      const { sprite: frostBurst, mat: frostBurstMat } = makeGlowSprite('#7dd3fc', 4.6, 0.92);
      frostBurst.position.set(p.x, gy + 1.0, p.z);
      root.add(frostBurst);

      registerEffect(root, 0.95, (t, dt) => {
        const fade = Math.max(0, 1 - t);
        const pop = Math.min(1, t * 5.5);

        frostFissure.uniforms.uTime.value = elapsedTime;
        frostFissure.uniforms.uProgress.value = t;
        frostFissure.uniforms.uOpacity.value = 0.95 * fade;
        frostFissure.mesh.rotation.z -= dt * 2.8;

        iceRing1.scale.setScalar(frostRadius * (0.25 + t * 1.25));
        iceRingMat1.opacity = 0.95 * fade;

        clawShader.uniforms.uTime.value = elapsedTime;
        clawShader.uniforms.uProgress.value = t;
        clawShader.uniforms.uOpacity.value = 0.96 * fade;
        clawArc.scale.setScalar(0.85 + t * 1.25);
        clawArc.rotation.z += dt * 7.5;

        frostShardGroup.scale.setScalar(0.55 + pop * 0.65);
        frostShardMat.opacity = 0.92 * fade;
        frostBurstMat.opacity = 0.92 * fade;

        motes.forEach((m) => {
          const r = 0.6 + t * frostRadius * 0.75;
          m.mesh.position.set(p.x + Math.cos(m.ang + t * 2) * r, gy + 0.7 + t * 2.1, p.z + Math.sin(m.ang + t * 2) * r);
          m.mesh.rotation.y += dt * m.speed;
          m.mat.opacity = 0.92 * fade;
        });
      });
      return;
    }

    // 'tide_wave': Surging helical turquoise cyclone + hydro crescent wave arcs + runic seal
    const tideRadius = Math.max(5.5, p.radius ?? 8.0);
    const tideSeal = spawnRunicSigilDisc(root, '#22d3ee', '#06b6d4', p.x, gy + 0.06, p.z, tideRadius * 0.66, 0, 0.92);
    const vortexShader = makeVortexShaderMat('#22d3ee', '#0284c7', {
      twist: 10.0,
      bands: 5.0,
      scrollSpeed: 16.0,
      opacity: 0.78,
    });
    const vortexCone = new THREE.Mesh(coneGeo, vortexShader.mat);
    vortexCone.position.set(p.x, gy + 2.1, p.z);
    root.add(vortexCone);

    const spiralWaves: {
      mesh: THREE.Mesh;
      shader: ReturnType<typeof makeSlashShaderMat>;
      baseScale: number;
      phase: number;
      dir: number;
    }[] = [];
    const waterColors = ['#22d3ee', '#06b6d4', '#67e8f9'];
    for (let i = 0; i < 3; i++) {
      const wShader = makeSlashShaderMat(waterColors[i], '#cffafe', 0.94);
      const wMesh = new THREE.Mesh(polarSlashWideGeo, wShader.mat);
      wMesh.position.set(p.x, gy + 0.45 + i * 0.52, p.z);
      wMesh.rotation.set(-Math.PI / 2 + 0.16, 0, i * 1.8);
      root.add(wMesh);
      spiralWaves.push({
        mesh: wMesh,
        shader: wShader,
        baseScale: 0.48 + i * 0.16,
        phase: i * 1.2,
        dir: i % 2 === 0 ? 1 : -1,
      });
    }

    const droplets: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; ang: number }[] = [];
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      const dMat = makeBasicMat(i % 2 === 0 ? '#67e8f9' : '#e0f2fe', { opacity: 0.9 });
      const drop = new THREE.Mesh(orbGeo, dMat);
      drop.scale.setScalar(0.68);
      drop.position.set(p.x, gy + 0.6, p.z);
      root.add(drop);
      droplets.push({ mesh: drop, mat: dMat, ang });
    }

    const { sprite: tideGlow, mat: tideGlowMat } = makeGlowSprite('#22d3ee', 4.8, 0.86);
    tideGlow.position.set(p.x, gy + 1.1, p.z);
    root.add(tideGlow);

    registerEffect(root, 1.1, (t, dt) => {
      const fade = Math.max(0, 1 - t);
      tideSeal.uniforms.uTime.value = elapsedTime;
      tideSeal.uniforms.uProgress.value = t;
      tideSeal.uniforms.uOpacity.value = 0.92 * fade;
      tideSeal.mesh.rotation.z += dt * 4.2;

      vortexShader.uniforms.uTime.value = elapsedTime;
      vortexShader.uniforms.uOpacity.value = 0.78 * fade;
      vortexCone.scale.set(0.65 + t * 1.15, 0.82 + t * 0.36, 0.65 + t * 1.15);
      tideGlowMat.opacity = 0.86 * fade;

      spiralWaves.forEach((sr, idx) => {
        const wave = Math.sin(t * Math.PI * 3 + sr.phase) * 0.42;
        sr.mesh.position.y = gy + 0.45 + idx * 0.38 + Math.max(0, wave);
        sr.mesh.rotation.z += dt * 7.5 * sr.dir;
        sr.mesh.scale.setScalar(tideRadius * sr.baseScale * (0.28 + t * 0.92));
        sr.shader.uniforms.uTime.value = elapsedTime;
        sr.shader.uniforms.uProgress.value = t;
        sr.shader.uniforms.uOpacity.value = 0.94 * fade;
      });

      droplets.forEach((dr) => {
        const curAng = dr.ang + t * 5.2;
        const r = tideRadius * (0.22 + t * 0.82);
        dr.mesh.position.set(p.x + Math.cos(curAng) * r, gy + 0.6 + Math.sin(t * Math.PI) * 1.8, p.z + Math.sin(curAng) * r);
        dr.mat.opacity = 0.9 * fade;
      });
    });
  };

  // ==========================================================================
  // 3. OVERDRIVE BURST & HEAL CHANNEL RING
  // ==========================================================================

  const triggerOverdriveBurst = (x: number, y: number, z: number, color = '#fbbf24') => {
    const gy = Math.max(y, groundHeightAt(x, z));
    const root = new THREE.Group();
    const rune = spawnRunicSigilDisc(root, color, '#ffffff', x, gy, z, 3.6, 2, 0.96);

    const pillarShader = makeVortexShaderMat(color, '#fef08a', {
      twist: 11.0,
      bands: 6.0,
      scrollSpeed: 20.0,
      opacity: 0.86,
    });
    const pillar = new THREE.Mesh(coneGeo, pillarShader.mat);
    pillar.position.set(x, gy + 3.8, z);
    pillar.scale.set(1.4, 2.2, 1.4);
    root.add(pillar);

    const domeShader = makeDomeShaderMat(color, '#ffffff', { hexScale: 3.4, opacity: 0.78 });
    const dome = new THREE.Mesh(domeSphereGeo, domeShader.mat);
    dome.position.set(x, gy + 0.05, z);
    root.add(dome);

    registerEffect(root, 1.05, (t, dt) => {
      const fade = Math.max(0, 1 - t);
      rune.uniforms.uTime.value = elapsedTime;
      rune.uniforms.uProgress.value = t;
      rune.uniforms.uOpacity.value = 0.96 * fade;
      rune.mesh.rotation.z += dt * 5.0;
      rune.mesh.scale.setScalar(2.2 + t * 3.8);

      pillarShader.uniforms.uTime.value = elapsedTime;
      pillarShader.uniforms.uOpacity.value = 0.86 * fade;

      domeShader.uniforms.uTime.value = elapsedTime;
      domeShader.uniforms.uOpacity.value = 0.78 * Math.pow(fade, 1.2);
      const dr = 1.6 + t * 4.4;
      dome.scale.set(dr, dr * 0.88, dr);
    });
  };

  const triggerHealChannelRing = (x: number, y: number, z: number, radius = 2.8) => {
    const gy = Math.max(y, groundHeightAt(x, z));
    const root = new THREE.Group();
    const rune = spawnRunicSigilDisc(root, '#34d399', '#6ee7b7', x, gy, z, radius * 0.62, 2, 0.88);
    const domeShader = makeDomeShaderMat('#34d399', '#fde047', { hexScale: 3.8, opacity: 0.62 });
    const dome = new THREE.Mesh(shieldGeo, domeShader.mat);
    dome.position.set(x, gy + 1.15, z);
    root.add(dome);

    registerEffect(root, 0.65, (t, dt) => {
      const fade = Math.max(0, 1 - t * 0.9);
      rune.uniforms.uTime.value = elapsedTime;
      rune.uniforms.uProgress.value = t;
      rune.uniforms.uOpacity.value = 0.88 * fade;
      rune.mesh.rotation.z += dt * 4.0;

      domeShader.uniforms.uTime.value = elapsedTime;
      domeShader.uniforms.uOpacity.value = 0.62 * fade;
      dome.rotation.y -= dt * 3.0;
    });
  };

  // ==========================================================================
  // 4. ELEMENTAL REACTION SHADER BURSTS (4 Distinct Signatures)
  // ==========================================================================

  const triggerElementalReactionVfx = (p: ElementalReactionVfxParams) => {
    const root = new THREE.Group();
    const gy = Math.max(p.y, groundHeightAt(p.x, p.z));
    const rad = Math.max(3.4, p.radius ?? 5.2);

    // 1. TEMPEST SWIRL: Emerald-cyan helical cyclone vortex + inward wind-pull rune ring
    if (p.reaction === 'tempest_swirl') {
      const pullRune = spawnRunicSigilDisc(root, '#34d399', '#22d3ee', p.x, gy, p.z, rad * 0.85, 0, 0.94);

      const outerCyclone = makeVortexShaderMat('#34d399', '#22d3ee', {
        twist: 14.0,
        bands: 6.0,
        scrollSpeed: 22.0,
        opacity: 0.88,
      });
      const innerCyclone = makeVortexShaderMat('#a7f3d0', '#67e8f9', {
        twist: -11.0,
        bands: 4.0,
        scrollSpeed: 26.0,
        opacity: 0.92,
      });
      const coneOuter = new THREE.Mesh(coneGeo, outerCyclone.mat);
      const coneInner = new THREE.Mesh(coneGeo, innerCyclone.mat);
      coneOuter.position.set(p.x, gy + 2.6, p.z);
      coneInner.position.set(p.x, gy + 2.4, p.z);
      root.add(coneOuter, coneInner);

      const windBlades: { mesh: THREE.Mesh; shader: ReturnType<typeof makeSlashShaderMat>; baseY: number }[] = [];
      for (let i = 0; i < 3; i++) {
        const wShader = makeSlashShaderMat('#34d399', '#22d3ee', 0.94);
        const wMesh = new THREE.Mesh(polarSlashWideGeo, wShader.mat);
        const baseY = gy + 0.65 + i * 0.95;
        wMesh.position.set(p.x, baseY, p.z);
        wMesh.rotation.set(-Math.PI / 2 + 0.18, 0, i * 2.1);
        root.add(wMesh);
        windBlades.push({ mesh: wMesh, shader: wShader, baseY });
      }

      registerEffect(root, 0.95, (t, dt) => {
        const fade = Math.max(0, 1 - t);
        // Inward wind-pull contraction on rune ring
        const pullScale = rad * THREE.MathUtils.lerp(0.95, 0.35, Math.min(1, t * 1.35));
        pullRune.uniforms.uTime.value = elapsedTime;
        pullRune.uniforms.uProgress.value = 1.0 - t;
        pullRune.uniforms.uOpacity.value = 0.94 * fade;
        pullRune.mesh.scale.setScalar(pullScale);
        pullRune.mesh.rotation.z += dt * 7.5;

        outerCyclone.uniforms.uTime.value = elapsedTime;
        outerCyclone.uniforms.uOpacity.value = 0.88 * fade;
        innerCyclone.uniforms.uTime.value = elapsedTime;
        innerCyclone.uniforms.uOpacity.value = 0.92 * fade;

        const w = (rad / 3.2) * (0.55 + Math.sin(t * Math.PI) * 0.45);
        coneOuter.scale.set(w, 1.1 + t * 0.55, w);
        coneInner.scale.set(w * 0.58, 1.05 + t * 0.62, w * 0.58);

        windBlades.forEach((wb, idx) => {
          wb.shader.uniforms.uTime.value = elapsedTime;
          wb.shader.uniforms.uProgress.value = t;
          wb.shader.uniforms.uOpacity.value = 0.94 * fade;
          wb.mesh.rotation.z += dt * 14.0;
          wb.mesh.position.y = wb.baseY + t * 1.35;
          wb.mesh.scale.setScalar((0.7 + idx * 0.22) * (1.1 - t * 0.35));
        });
      });
      return;
    }

    // 2. SOLAR FLARE: Golden-amber plasma nova dome + 6 radial lightning/solar arcs
    if (p.reaction === 'solar_flare') {
      const solarSigil = spawnRunicSigilDisc(root, '#fbbf24', '#f97316', p.x, gy, p.z, rad * 0.78, 2, 0.96);

      const plasmaDome = makeDomeShaderMat('#fbbf24', '#ea580c', { hexScale: 3.0, opacity: 0.94 });
      const domeMesh = new THREE.Mesh(domeSphereGeo, plasmaDome.mat);
      domeMesh.position.set(p.x, gy + 0.05, p.z);
      root.add(domeMesh);

      const { sprite: sunFlash, mat: sunFlashMat } = makeGlowSprite('#fef08a', 6.4, 0.98);
      sunFlash.position.set(p.x, gy + 1.25, p.z);
      root.add(sunFlash);

      // 6 Radial jagged solar-lightning arcs
      const lightningArcs: { group: THREE.Group; coreMat: THREE.MeshBasicMaterial; glowMat: THREE.MeshBasicMaterial; ang: number }[] = [];
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const arcGroup = new THREE.Group();
        arcGroup.position.set(p.x, gy + 0.55, p.z);
        arcGroup.rotation.y = ang;

        const coreMat = makeBasicMat('#ffffff', { opacity: 0.98 });
        const glowMat = makeBasicMat('#f59e0b', { opacity: 0.9 });
        const boltCore = new THREE.Mesh(lightningGeo, coreMat);
        const boltGlow = new THREE.Mesh(lightningGeo, glowMat);
        boltGlow.scale.set(1.85, 1.35, 1.0);
        boltGlow.rotation.z = Math.PI * 0.5;
        arcGroup.add(boltCore, boltGlow);
        root.add(arcGroup);
        lightningArcs.push({ group: arcGroup, coreMat, glowMat, ang });
      }

      registerEffect(root, 0.88, (t, dt) => {
        const fade = Math.max(0, 1 - t);
        const easeOut = 1 - Math.pow(1 - t, 2.6);

        solarSigil.uniforms.uTime.value = elapsedTime;
        solarSigil.uniforms.uProgress.value = t;
        solarSigil.uniforms.uOpacity.value = 0.96 * fade;
        solarSigil.mesh.rotation.z += dt * 3.5;

        plasmaDome.uniforms.uTime.value = elapsedTime;
        plasmaDome.uniforms.uProgress.value = t;
        plasmaDome.uniforms.uOpacity.value = 0.94 * Math.pow(fade, 1.15);
        const dr = rad * (0.22 + easeOut * 0.82);
        domeMesh.scale.set(dr, dr * 0.86, dr);

        sunFlash.scale.setScalar(6.4 * (0.65 + easeOut * 0.75));
        sunFlashMat.opacity = 0.98 * Math.pow(fade, 0.9);

        const flicker = 0.78 + 0.22 * Math.sin(elapsedTime * 55.0);
        lightningArcs.forEach((la, idx) => {
          const arcLen = rad * (0.4 + easeOut * 0.75);
          la.group.scale.set(1.2, 1.1, arcLen);
          la.group.rotation.x = -0.14 + Math.sin(elapsedTime * 32.0 + idx) * 0.06;
          la.coreMat.opacity = 0.98 * fade * flicker;
          la.glowMat.opacity = 0.88 * fade * flicker;
        });
      });
      return;
    }

    // 3. ECLIPSE SHATTER: Violet-cyan crystalline shatter spikes + void rift cross
    if (p.reaction === 'eclipse_shatter') {
      const shatterSigil = spawnRunicSigilDisc(root, '#a855f7', '#22d3ee', p.x, gy, p.z, rad * 0.8, 3, 0.96);

      // Void Rift Cross (2 perpendicular vertical dimensional slash rifts)
      const riftGroup = new THREE.Group();
      riftGroup.position.set(p.x, gy + 1.45, p.z);
      root.add(riftGroup);

      const riftShaders: ReturnType<typeof makeSlashShaderMat>[] = [];
      for (let i = 0; i < 2; i++) {
        const rShader = makeSlashShaderMat(i === 0 ? '#a855f7' : '#22d3ee', i === 0 ? '#22d3ee' : '#e879f9', 0.96);
        const rMesh = new THREE.Mesh(polarCrescentGeo, rShader.mat);
        rMesh.rotation.set(0.22 * (i === 0 ? 1 : -1), (i * Math.PI) / 2, Math.PI * 0.25);
        rMesh.scale.setScalar(rad * 0.34);
        riftGroup.add(rMesh);
        riftShaders.push(rShader);
      }

      // 12 Erupting & Shattering Violet-Cyan Crystalline Spikes
      const spikes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; ang: number; tilt: number; speed: number }[] = [];
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        const col = i % 2 === 0 ? '#22d3ee' : '#c084fc';
        const sMat = makeBasicMat(col, { opacity: 0.95 });
        const sMesh = new THREE.Mesh(crystalShardGeo, sMat);
        const tilt = 0.45 + (i % 3) * 0.22;
        sMesh.position.set(p.x + Math.cos(ang) * 0.5, gy + 0.6, p.z + Math.sin(ang) * 0.5);
        sMesh.rotation.set(Math.sin(ang) * tilt, 0, -Math.cos(ang) * tilt);
        sMesh.scale.setScalar(0.9 + (i % 3) * 0.32);
        root.add(sMesh);
        spikes.push({ mesh: sMesh, mat: sMat, ang, tilt, speed: rad * (0.55 + (i % 3) * 0.16) });
      }

      const { sprite: riftFlash, mat: riftFlashMat } = makeGlowSprite('#e879f9', 5.6, 0.96);
      riftFlash.position.set(p.x, gy + 1.35, p.z);
      root.add(riftFlash);

      registerEffect(root, 0.92, (t, dt) => {
        const fade = Math.max(0, 1 - t);
        const snap = 1 - Math.pow(1 - Math.min(1, t * 3.2), 3);

        shatterSigil.uniforms.uTime.value = elapsedTime;
        shatterSigil.uniforms.uProgress.value = t;
        shatterSigil.uniforms.uOpacity.value = 0.96 * fade;
        shatterSigil.mesh.rotation.z -= dt * 3.2;

        riftGroup.scale.setScalar(0.55 + snap * 0.65);
        riftShaders.forEach((rs) => {
          rs.uniforms.uTime.value = elapsedTime;
          rs.uniforms.uProgress.value = t * 0.85;
          rs.uniforms.uOpacity.value = 0.96 * fade;
        });

        spikes.forEach((sp) => {
          const dist = 0.45 + (1 - Math.pow(1 - t, 2.2)) * sp.speed;
          sp.mesh.position.set(
            p.x + Math.cos(sp.ang) * dist,
            gy + 0.55 + Math.sin(t * Math.PI) * 1.45,
            p.z + Math.sin(sp.ang) * dist,
          );
          sp.mesh.rotation.y += dt * 7.0;
          sp.mat.opacity = 0.95 * fade;
        });

        riftFlashMat.opacity = 0.96 * Math.pow(fade, 0.9);
      });
      return;
    }

    // 4. MELT CATACLYSM: Fiery magma-steam dual-color thermal shockwave pillar + ground fissure sigil
    const fissure = spawnRunicSigilDisc(root, '#ef4444', '#38bdf8', p.x, gy, p.z, rad * 0.84, 1, 0.98);

    const magmaPillar = makeVortexShaderMat('#f97316', '#ef4444', {
      twist: 10.0,
      bands: 5.0,
      scrollSpeed: 20.0,
      opacity: 0.92,
    });
    const steamPillar = makeVortexShaderMat('#bae6fd', '#38bdf8', {
      twist: -12.0,
      bands: 6.0,
      scrollSpeed: 24.0,
      opacity: 0.88,
    });
    const pillarMagmaMesh = new THREE.Mesh(beamGeo, magmaPillar.mat);
    const pillarSteamMesh = new THREE.Mesh(coneGeo, steamPillar.mat);
    pillarMagmaMesh.position.set(p.x, gy + 6.2, p.z);
    pillarSteamMesh.position.set(p.x, gy + 2.8, p.z);
    root.add(pillarMagmaMesh, pillarSteamMesh);

    const steamTorusMat = makeBasicMat('#e0f2fe', { opacity: 0.88 });
    const magmaRingMat = makeBasicMat('#f97316', { opacity: 0.92 });
    const steamTorus = new THREE.Mesh(torusRibbonGeo, steamTorusMat);
    const magmaRing = new THREE.Mesh(ringGeo, magmaRingMat);
    steamTorus.rotation.x = Math.PI / 2;
    magmaRing.rotation.x = -Math.PI / 2;
    steamTorus.position.set(p.x, gy + 0.65, p.z);
    magmaRing.position.set(p.x, gy + 0.16, p.z);
    root.add(steamTorus, magmaRing);

    const { sprite: thermalFlash, mat: thermalFlashMat } = makeGlowSprite('#fed7aa', 6.2, 0.96);
    thermalFlash.position.set(p.x, gy + 1.35, p.z);
    root.add(thermalFlash);

    registerEffect(root, 1.05, (t) => {
      const fade = Math.max(0, 1 - t);
      const easeOut = 1 - Math.pow(1 - t, 2.4);

      fissure.uniforms.uTime.value = elapsedTime;
      fissure.uniforms.uProgress.value = t;
      fissure.uniforms.uOpacity.value = 0.98 * Math.pow(fade, 0.8);

      magmaPillar.uniforms.uTime.value = elapsedTime;
      magmaPillar.uniforms.uOpacity.value = 0.92 * fade;
      steamPillar.uniforms.uTime.value = elapsedTime;
      steamPillar.uniforms.uOpacity.value = 0.88 * fade;

      const pw = (rad / 4.2) * (1.25 - t * 0.45);
      pillarMagmaMesh.scale.set(pw * 1.15, 1.0, pw * 1.15);
      pillarSteamMesh.scale.set(pw * (0.7 + easeOut * 0.85), 1.35 + t * 0.5, pw * (0.7 + easeOut * 0.85));

      steamTorus.scale.setScalar(rad * (0.25 + easeOut * 0.95));
      steamTorus.position.y = gy + 0.55 + t * 1.6;
      steamTorusMat.opacity = 0.88 * fade;

      magmaRing.scale.setScalar(rad * (0.22 + easeOut * 1.15));
      magmaRingMat.opacity = 0.92 * fade;

      thermalFlashMat.opacity = 0.96 * Math.pow(fade, 0.85);
    });
  };

  // ==========================================================================
  // 5. BOSS CATACLYSM OBELISK TETHER BEAM & SHATTER VFX
  // ==========================================================================

  const triggerObeliskBeamVfx = (p: ObeliskBeamVfxParams) => {
    const root = new THREE.Group();
    const mainCol = p.color || '#f43f5e';

    const outerTetherShader = makeVortexShaderMat(mainCol, '#a855f7', {
      twist: 14.0,
      bands: 5.0,
      scrollSpeed: 24.0,
      opacity: 0.9,
    });
    const outerMesh = new THREE.Mesh(unitCylinderGeo, outerTetherShader.mat);
    orientCylinderBetween(outerMesh, p.fromX, p.fromY, p.fromZ, p.toX, p.toY, p.toZ, 0.34);

    const coreMat = makeBasicMat('#ffffff', { opacity: 0.96 });
    const coreMesh = new THREE.Mesh(unitCylinderGeo, coreMat);
    orientCylinderBetween(coreMesh, p.fromX, p.fromY, p.fromZ, p.toX, p.toY, p.toZ, 0.11);

    const { sprite: fromFlare, mat: fromFlareMat } = makeGlowSprite(mainCol, 2.8, 0.92);
    fromFlare.position.set(p.fromX, p.fromY, p.fromZ);
    const { sprite: toFlare, mat: toFlareMat } = makeGlowSprite('#ffffff', 3.2, 0.94);
    toFlare.position.set(p.toX, p.toY, p.toZ);

    root.add(outerMesh, coreMesh, fromFlare, toFlare);

    const baseScaleX = outerMesh.scale.x;
    const baseLen = outerMesh.scale.y;

    registerEffect(root, 0.48, (t) => {
      const fade = Math.sin(t * Math.PI);
      const pulse = 1.0 + Math.sin(elapsedTime * 28.0) * 0.22;

      outerTetherShader.uniforms.uTime.value = elapsedTime;
      outerTetherShader.uniforms.uOpacity.value = 0.92 * fade;
      outerMesh.scale.set(baseScaleX * pulse, baseLen, baseScaleX * pulse);

      coreMat.opacity = 0.96 * fade;
      fromFlareMat.opacity = 0.92 * fade;
      toFlareMat.opacity = 0.94 * fade;
    });
  };

  const triggerObeliskShatterVfx = (x: number, y: number, z: number, color = '#a855f7') => {
    const root = new THREE.Group();
    const gy = Math.max(y, groundHeightAt(x, z));

    // Shattered Voronoi ground fissure + twin shockwave rings
    const fissure = spawnRunicSigilDisc(root, color, '#22d3ee', x, gy, z, 4.4, 1, 0.96);

    const shockMat1 = makeBasicMat('#ffffff', { opacity: 0.95 });
    const shockMat2 = makeBasicMat(color, { opacity: 0.9 });
    const shock1 = new THREE.Mesh(ringGeo, shockMat1);
    const shock2 = new THREE.Mesh(torusRibbonGeo, shockMat2);
    shock1.rotation.x = -Math.PI / 2;
    shock2.rotation.x = Math.PI / 2;
    shock1.position.set(x, gy + 0.16, z);
    shock2.position.set(x, gy + 0.55, z);
    root.add(shock1, shock2);

    // Helical release pillar + Fresnel shatter sphere pop
    const pillarShader = makeVortexShaderMat(color, '#38bdf8', {
      twist: 11.0,
      bands: 5.0,
      scrollSpeed: 22.0,
      opacity: 0.88,
    });
    const pillar = new THREE.Mesh(coneGeo, pillarShader.mat);
    pillar.position.set(x, gy + 2.6, z);
    root.add(pillar);

    const shatterDome = makeDomeShaderMat(color, '#67e8f9', { hexScale: 4.4, opacity: 0.9 });
    const domeMesh = new THREE.Mesh(domeSphereGeo, shatterDome.mat);
    domeMesh.position.set(x, gy + 0.1, z);
    root.add(domeMesh);

    const { sprite: coreFlash, mat: coreFlashMat } = makeGlowSprite('#ffffff', 6.4, 0.98);
    coreFlash.position.set(x, gy + 1.8, z);
    root.add(coreFlash);

    // 14 ballistic tumbling 3D crystal fragments
    const fragments: {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      vx: number;
      vy: number;
      vz: number;
      spinX: number;
      spinY: number;
    }[] = [];
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + (i % 3) * 0.18;
      const spd = 3.2 + (i % 4) * 1.35;
      const fragCol = i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? color : '#38bdf8';
      const fMat = makeBasicMat(fragCol, { opacity: 0.96 });
      const fMesh = new THREE.Mesh(crystalShardGeo, fMat);
      fMesh.position.set(x, gy + 1.6 + (i % 3) * 0.45, z);
      fMesh.scale.setScalar(0.58 + (i % 3) * 0.24);
      root.add(fMesh);
      fragments.push({
        mesh: fMesh,
        mat: fMat,
        vx: Math.cos(ang) * spd,
        vy: 3.8 + (i % 4) * 1.25,
        vz: Math.sin(ang) * spd,
        spinX: 6.0 + (i % 5) * 2.1,
        spinY: 7.5 - (i % 4) * 3.0,
      });
    }

    const duration = 1.05;
    registerEffect(root, duration, (t, dt) => {
      const fade = Math.max(0, 1 - t);
      const easeOut = 1 - Math.pow(1 - t, 2.4);
      const sec = t * duration;

      fissure.uniforms.uTime.value = elapsedTime;
      fissure.uniforms.uProgress.value = t;
      fissure.uniforms.uOpacity.value = 0.96 * Math.pow(fade, 0.8);

      shock1.scale.setScalar(1.2 + easeOut * 5.8);
      shock2.scale.setScalar(1.0 + easeOut * 4.8);
      shockMat1.opacity = 0.95 * fade;
      shockMat2.opacity = 0.9 * fade;

      pillarShader.uniforms.uTime.value = elapsedTime;
      pillarShader.uniforms.uOpacity.value = 0.88 * fade;
      pillar.scale.set(0.85 + t * 0.65, 1.1 + t * 0.8, 0.85 + t * 0.65);

      shatterDome.uniforms.uTime.value = elapsedTime;
      shatterDome.uniforms.uOpacity.value = 0.9 * Math.pow(fade, 1.25);
      const dr = 1.1 + easeOut * 4.2;
      domeMesh.scale.set(dr, dr * 0.92, dr);

      coreFlash.scale.setScalar(6.4 * (0.65 + easeOut * 0.7));
      coreFlashMat.opacity = 0.98 * Math.pow(fade, 0.95);

      fragments.forEach((fr) => {
        const py = Math.max(gy + 0.18, gy + 1.6 + fr.vy * sec - 0.5 * 14.5 * sec * sec);
        fr.mesh.position.set(x + fr.vx * sec, py, z + fr.vz * sec);
        fr.mesh.rotation.x += dt * fr.spinX;
        fr.mesh.rotation.y += dt * fr.spinY;
        fr.mat.opacity = 0.96 * fade;
      });
    });
  };

  // ==========================================================================
  // UPDATE & COMPLETE WEBGL MEMORY CLEANUP
  // ==========================================================================

  const update = (dt: number) => {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    elapsedTime += safeDt;

    for (let i = effects.length - 1; i >= 0; i--) {
      const fx = effects[i];
      fx.age += safeDt;
      const t = Math.min(1, fx.age / fx.duration);
      fx.updateFn(t, safeDt);
      if (fx.age >= fx.duration) {
        disposeEffectRoot(fx.root);
        effects.splice(i, 1);
      }
    }
  };

  const dispose = () => {
    disposed = true;
    for (const fx of effects) {
      disposeEffectRoot(fx.root);
    }
    effects.length = 0;

    if (colabMeteorBlade) {
      colabMeteorBlade.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry?.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m?.dispose());
        }
      });
      colabMeteorBlade = null;
    }

    decalGeo.dispose();
    polarSlashWideGeo.dispose();
    polarCrescentGeo.dispose();
    coneGeo.dispose();
    beamGeo.dispose();
    unitCylinderGeo.dispose();
    ringGeo.dispose();
    crystalShardGeo.dispose();
    shieldGeo.dispose();
    domeSphereGeo.dispose();
    afterimageGeo.dispose();
    orbGeo.dispose();
    torusRibbonGeo.dispose();
    flameConeGeo.dispose();
    emberGeo.dispose();
    lightningGeo.dispose();
    Object.values(weaponBladeGeos).forEach((g) => g.dispose());
    glowTex.dispose();

    scene.remove(container);
  };

  const triggerTimeSlowRift = (x: number, y: number, z: number, accentColor = '#38bdf8') => {
    const root = new THREE.Group();
    const gy = Math.max(y, groundHeightAt(x, z));

    // 1. Expanding WuWa Extreme-Evasion inverted-Fresnel Time-Dilation Sphere
    const riftDomeShader = makeDomeShaderMat(accentColor, '#6366f1', {
      hexScale: 6.2,
      opacity: 0.72,
    });
    const riftDome = new THREE.Mesh(domeSphereGeo, riftDomeShader.mat);
    riftDome.position.set(x, gy + 1.0, z);
    root.add(riftDome);

    // 2. Counter-rotating Clockwork Time-Rift Ground Sigils
    const sigilOuter = spawnRunicSigilDisc(root, accentColor, '#818cf8', x, gy, z, 3.8, 2, 0.95);
    const sigilInner = spawnRunicSigilDisc(root, '#e0f2fe', accentColor, x, gy + 0.04, z, 2.2, 1, 0.95);

    // 3. Expanding chromatic shock-ring halo
    const haloMat = makeBasicMat('#7dd3fc', { opacity: 0.95 });
    const haloRing = new THREE.Mesh(torusRibbonGeo, haloMat);
    haloRing.position.set(x, gy + 1.05, z);
    haloRing.rotation.x = Math.PI * 0.5;
    root.add(haloRing);

    // 4. 8 Radial time-fracture streaks bursting outward
    const streaks: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; ang: number }[] = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const mat = makeBasicMat(i % 2 === 0 ? '#ffffff' : accentColor, { opacity: 0.95 });
      const mesh = new THREE.Mesh(unitCylinderGeo, mat);
      orientCylinderBetween(
        mesh,
        x + Math.cos(ang) * 0.7,
        gy + 1.0,
        z + Math.sin(ang) * 0.7,
        x + Math.cos(ang) * 4.8,
        gy + 1.15 + (i % 2) * 0.5,
        z + Math.sin(ang) * 4.8,
        0.045,
      );
      root.add(mesh);
      streaks.push({ mesh, mat, ang });
    }

    registerEffect(root, 1.35, (t, dt) => {
      const expand = 1 - Math.pow(1 - Math.min(1, t * 2.2), 3);
      const fade = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);

      riftDomeShader.uniforms.uTime.value = elapsedTime * 0.45;
      riftDomeShader.uniforms.uOpacity.value = 0.58 * fade * (1 - t * 0.35);
      riftDome.scale.setScalar(Math.max(0.2, 0.45 + expand * 4.6));
      riftDome.rotation.y += dt * 0.5;

      sigilOuter.uniforms.uTime.value = elapsedTime * 0.35;
      sigilOuter.uniforms.uProgress.value = t;
      sigilOuter.uniforms.uOpacity.value = 0.92 * fade;
      sigilOuter.mesh.scale.setScalar(2.6 + expand * 3.8);
      sigilOuter.mesh.rotation.z += dt * 1.4;

      sigilInner.uniforms.uTime.value = elapsedTime * 0.5;
      sigilInner.uniforms.uProgress.value = t;
      sigilInner.uniforms.uOpacity.value = 0.95 * fade;
      sigilInner.mesh.scale.setScalar(1.4 + expand * 2.1);
      sigilInner.mesh.rotation.z -= dt * 2.6;

      haloRing.scale.setScalar(Math.max(0.2, 0.8 + expand * 7.2));
      haloMat.opacity = Math.max(0, 0.95 * (1 - t * 1.35));

      const streakFade = Math.max(0, 1 - t * 2.4);
      for (const st of streaks) {
        st.mat.opacity = 0.95 * streakFade;
        st.mesh.scale.y = 1 + t * 1.6;
      }
    });
  };

  return {
    triggerSkillVfx,
    triggerBossAttackVfx,
    triggerOverdriveBurst,
    triggerHealChannelRing,
    triggerElementalReactionVfx,
    triggerObeliskBeamVfx,
    triggerObeliskShatterVfx,
    triggerTimeSlowRift,
    update,
    dispose,
  };
}
