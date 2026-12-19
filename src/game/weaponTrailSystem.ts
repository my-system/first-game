import * as THREE from 'three';

export interface AfterimageSpawnParams {
  x: number;
  y: number;
  z: number;
  yaw: number;
  colorHex: string;
  heightScale?: number;
}

export interface WeaponTrailSystem {
  pushSample: (
    trailKey: string,
    baseWorld: THREE.Vector3,
    tipWorld: THREE.Vector3,
    colorHex: string,
    alphaBoost?: number,
  ) => void;
  breakTrail: (trailKey?: string) => void;
  spawnAfterimage: (params: AfterimageSpawnParams) => void;
  spawnJumpShockwave: (x: number, y: number, z: number, colorHex: string, radius?: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

const MAX_TRAIL_CHANNELS = 4;
const MAX_RIBBON_NODES = 28;
const SUBDIVISIONS = 3;
const MAX_RENDER_SLICES = (MAX_RIBBON_NODES - 1) * SUBDIVISIONS + 4;
const MAX_RIBBON_VERTS = MAX_RENDER_SLICES * 2;
const MAX_RIBBON_INDICES = (MAX_RENDER_SLICES - 1) * 6;
const SAMPLE_LIFETIME = 0.24;

const AFTERIMAGE_POOL_SIZE = 8;
const AFTERIMAGE_DURATION = 0.38;

const SHOCKWAVE_POOL_SIZE = 8;
const SHOCKWAVE_DURATION = 0.45;

// ============================================================================
// CUSTOM GLSL SHADERS (Zero Post-Processing / Zero UnrealBloomPass)
// ============================================================================

const RIBBON_VERTEX_SHADER = /* glsl */ `
  attribute float aLife;
  varying vec2 vUv;
  varying float vLife;

  void main() {
    vUv = uv;
    vLife = aLife;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIBBON_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vLife;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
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

  void main() {
    float x = clamp(vUv.x, 0.0, 1.0);
    float y = clamp(vUv.y, 0.0, 1.0);

    // Smooth tail dissolve along trail age (0 = fading tail -> 1 = razor leading blade)
    float tailDissolve = pow(x, 1.6);

    // Razor-sharp white-hot leading outer cutting edge (0 = inner guard -> 1 = outer tip)
    float outerRazor = smoothstep(0.68, 0.96, y);
    float midBody = smoothstep(0.06, 0.58, y);

    // Procedural flowing anime energy streaks + cellular plasma turbulence
    float streakPrimary = 0.5 + 0.5 * sin(x * 24.0 - uTime * 18.0 + y * 5.0);
    float streakSecondary = 0.5 + 0.5 * sin(x * 42.0 - uTime * 27.0 - y * 9.0);
    float fbm = noise2D(vec2(x * 10.0 - uTime * 8.5, y * 6.0)) * 0.65
              + noise2D(vec2(x * 22.0 - uTime * 15.0, y * 12.0)) * 0.35;

    float streakMask = mix(0.45, 1.0, streakPrimary * 0.65 + streakSecondary * 0.35);
    float plasmaCarve = smoothstep(0.22 * (1.0 - x), 0.78, fbm * 0.6 + y * 0.62);

    // Leading blade flash right behind the active weapon edge
    float leadingHead = smoothstep(0.84, 0.995, x);

    // Hot-white core fading into saturated elemental color
    float whiteCore = clamp(outerRazor * 0.88 + leadingHead * midBody * 0.78 + pow(y, 4.0) * 0.35, 0.0, 1.0);
    vec3 saturatedEdge = uColor * (1.28 + streakPrimary * 0.42);
    vec3 col = mix(saturatedEdge, vec3(1.0, 0.99, 1.0), whiteCore);

    float innerFade = smoothstep(0.0, 0.14, y);
    float tipFeather = 1.0 - smoothstep(0.975, 1.0, y) * 0.35;
    float alpha = tailDissolve
                * innerFade
                * tipFeather
                * plasmaCarve
                * (midBody * 0.58 * streakMask + outerRazor * 0.95 + leadingHead * 0.45)
                * clamp(vLife, 0.0, 1.75);

    if (alpha < 0.006) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const AFTERIMAGE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vLocalY;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec3 wn = mat3(modelMatrix) * normal;
    vWorldNormal = length(wn) > 1e-6 ? normalize(wn) : vec3(0.0, 1.0, 0.0);
    vec3 vd = cameraPosition - worldPos.xyz;
    vViewDir = length(vd) > 1e-6 ? normalize(vd) : vec3(0.0, 0.0, 1.0);
    vLocalY = position.y;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const AFTERIMAGE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform vec3 uColor;

  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  varying float vLocalY;

  void main() {
    vec3 n = length(vWorldNormal) > 1e-6 ? normalize(vWorldNormal) : vec3(0.0, 1.0, 0.0);
    vec3 v = length(vViewDir) > 1e-6 ? normalize(vViewDir) : vec3(0.0, 0.0, 1.0);

    // Fresnel hologram rim glow
    float fresnel = pow(max(0.0, 1.0 - abs(dot(n, v))), 2.2);

    // Normalized height 0..1 across humanoid silhouette
    float h = clamp(vLocalY / 1.95, 0.0, 1.0);

    // Upward hologram scanline waves + upward dissolve sweep over 0.38s
    float scanFine = 0.68 + 0.32 * sin(vLocalY * 46.0 - uTime * 30.0);
    float scanBand = smoothstep(0.25, 0.95, 0.5 + 0.5 * sin(vLocalY * 14.0 - uTime * 18.0));
    float upwardDissolve = smoothstep(uProgress * 1.22 - 0.24, uProgress * 1.22 + 0.16, h + 0.14);

    float fade = pow(max(0.0, 1.0 - uProgress), 1.25);
    float rimIntensity = fresnel * 1.28 + 0.16 * scanBand;

    vec3 col = mix(uColor * 1.35, vec3(0.96, 0.99, 1.0), clamp(fresnel * 0.72 + scanBand * 0.18, 0.0, 1.0));
    float alpha = rimIntensity * scanFine * upwardDissolve * fade;

    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

const SHOCKWAVE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHOCKWAVE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = (abs(p.x) + abs(p.y) > 1e-6 ? atan(p.y, p.x) : 0.0);

    // Expanding primary razor shockwave front + secondary inner ripple
    float waveFront = 0.22 + uProgress * 0.74;
    float ringPrimary = exp(-pow((r - waveFront) * 22.0, 2.0));
    float innerFront = max(0.08, waveFront - 0.22);
    float ringSecondary = exp(-pow((r - innerFront) * 16.0, 2.0)) * 0.55;

    // Radial anime wind streaks shooting outward
    float windStreaks = pow(max(0.0, 0.5 + 0.5 * sin(angle * 16.0 + r * 5.0 - uTime * 14.0)), 3.0);
    float fineSpikes = pow(max(0.0, 0.5 + 0.5 * cos(angle * 28.0 - r * 8.0 + uTime * 20.0)), 4.0);
    float radialMask = smoothstep(0.08, waveFront, r) * (1.0 - smoothstep(waveFront, min(1.0, waveFront + 0.08), r));
    float streakGlow = (windStreaks * 0.55 + fineSpikes * 0.45) * radialMask * 0.68;

    float fade = pow(max(0.0, 1.0 - uProgress), 1.35);
    float hotCore = clamp(ringPrimary * 0.92 + fineSpikes * radialMask * 0.4, 0.0, 1.0);

    vec3 col = mix(uColor * 1.35, vec3(1.0, 0.99, 1.0), hotCore);
    float alpha = (ringPrimary * 1.15 + ringSecondary + streakGlow) * fade * (1.0 - smoothstep(0.92, 1.0, r));

    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
  }
`;

// ============================================================================
// INTERNAL STRUCTURES & HELPERS
// ============================================================================

interface RibbonChannel {
  key: string | null;
  lastUsedTick: number;
  currentStrokeId: number;
  needsBreak: boolean;
  lastColorHex: string;

  // Pre-allocated ring buffer (oldest at head, count active items)
  head: number;
  count: number;
  baseX: Float32Array;
  baseY: Float32Array;
  baseZ: Float32Array;
  tipX: Float32Array;
  tipY: Float32Array;
  tipZ: Float32Array;
  age: Float32Array;
  boost: Float32Array;
  strokeId: Int32Array;

  // Pre-allocated BufferGeometry & typed arrays
  geometry: THREE.BufferGeometry;
  posAttr: THREE.BufferAttribute;
  uvAttr: THREE.BufferAttribute;
  lifeAttr: THREE.BufferAttribute;
  indexAttr: THREE.BufferAttribute;
  posArray: Float32Array;
  uvArray: Float32Array;
  lifeArray: Float32Array;
  indexArray: Uint16Array;

  material: THREE.ShaderMaterial;
  uTime: { value: number };
  uColor: { value: THREE.Color };
  mesh: THREE.Mesh;
}

interface AfterimageSlot {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  uTime: { value: number };
  uProgress: { value: number };
  uColor: { value: THREE.Color };
  active: boolean;
  age: number;
}

interface ShockwaveSlot {
  group: THREE.Group;
  discMat: THREE.ShaderMaterial;
  torusMat: THREE.MeshBasicMaterial;
  uTime: { value: number };
  uProgress: { value: number };
  uColor: { value: THREE.Color };
  active: boolean;
  age: number;
  targetRadius: number;
}

interface SharedGhostGeometries {
  head: THREE.BufferGeometry;
  crest: THREE.BufferGeometry;
  upperTorso: THREE.BufferGeometry;
  coatFlare: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  auraWing: THREE.BufferGeometry;
}

function catmullRomScalar(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2.0 * p1 +
      (-p0 + p2) * t +
      (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 +
      (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3)
  );
}

function createSharedGhostGeometries(): SharedGhostGeometries {
  return {
    head: new THREE.SphereGeometry(0.16, 10, 8),
    crest: new THREE.ConeGeometry(0.09, 0.34, 5),
    upperTorso: new THREE.CylinderGeometry(0.21, 0.14, 0.56, 10),
    coatFlare: new THREE.CylinderGeometry(0.15, 0.44, 0.78, 12, 1, true),
    arm: new THREE.ConeGeometry(0.085, 0.62, 6),
    leg: new THREE.ConeGeometry(0.095, 0.74, 6),
    auraWing: new THREE.ConeGeometry(0.14, 1.18, 4),
  };
}

function buildSculptedAfterimageRig(geos: SharedGhostGeometries, mat: THREE.ShaderMaterial): THREE.Group {
  const root = new THREE.Group();

  // Dynamic forward dash pose container (+Z is character forward)
  const pose = new THREE.Group();
  pose.rotation.x = 0.24;
  root.add(pose);

  const head = new THREE.Mesh(geos.head, mat);
  head.position.set(0, 1.56, 0.06);
  head.scale.set(0.92, 1.08, 0.98);

  // Anime hair/helm streamer crest sweeping backward (-Z)
  const crest = new THREE.Mesh(geos.crest, mat);
  crest.position.set(0, 1.6, -0.18);
  crest.rotation.x = -Math.PI * 0.58;

  const torso = new THREE.Mesh(geos.upperTorso, mat);
  torso.position.set(0, 1.16, 0.02);
  torso.scale.set(1.08, 1.0, 0.76);

  // Flared anime coat skirt sweeping back
  const coat = new THREE.Mesh(geos.coatFlare, mat);
  coat.position.set(0, 0.64, -0.12);
  coat.rotation.x = -0.26;
  coat.scale.set(1.05, 1.0, 1.25);

  // Twin swept-back sprint arms
  const leftArm = new THREE.Mesh(geos.arm, mat);
  leftArm.position.set(0.28, 1.12, -0.18);
  leftArm.rotation.set(-Math.PI * 0.66, 0, -0.26);

  const rightArm = new THREE.Mesh(geos.arm, mat);
  rightArm.position.set(-0.28, 1.12, -0.18);
  rightArm.rotation.set(-Math.PI * 0.66, 0, 0.26);

  // Staggered dash stride legs
  const leadLeg = new THREE.Mesh(geos.leg, mat);
  leadLeg.position.set(0.13, 0.44, 0.14);
  leadLeg.rotation.x = Math.PI - 0.35;

  const trailLeg = new THREE.Mesh(geos.leg, mat);
  trailLeg.position.set(-0.13, 0.46, -0.24);
  trailLeg.rotation.x = Math.PI + 0.48;

  // Twin dynamic aura wings / scarf streamers flaring backward
  const leftWing = new THREE.Mesh(geos.auraWing, mat);
  leftWing.position.set(0.24, 1.32, -0.48);
  leftWing.rotation.set(-Math.PI * 0.54, 0.28, -0.35);
  leftWing.scale.set(0.45, 1.0, 1.35);

  const rightWing = new THREE.Mesh(geos.auraWing, mat);
  rightWing.position.set(-0.24, 1.32, -0.48);
  rightWing.rotation.set(-Math.PI * 0.54, -0.28, 0.35);
  rightWing.scale.set(0.45, 1.0, 1.35);

  pose.add(head, crest, torso, coat, leftArm, rightArm, leadLeg, trailLeg, leftWing, rightWing);
  return root;
}

function createRibbonChannel(parent: THREE.Group): RibbonChannel {
  const posArray = new Float32Array(MAX_RIBBON_VERTS * 3);
  const uvArray = new Float32Array(MAX_RIBBON_VERTS * 2);
  const lifeArray = new Float32Array(MAX_RIBBON_VERTS);
  const indexArray = new Uint16Array(MAX_RIBBON_INDICES);

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArray, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const uvAttr = new THREE.BufferAttribute(uvArray, 2);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  const lifeAttr = new THREE.BufferAttribute(lifeArray, 1);
  lifeAttr.setUsage(THREE.DynamicDrawUsage);
  const indexAttr = new THREE.BufferAttribute(indexArray, 1);
  indexAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('uv', uvAttr);
  geometry.setAttribute('aLife', lifeAttr);
  geometry.setIndex(indexAttr);
  geometry.setDrawRange(0, 0);

  const uTime = { value: 0 };
  const uColor = { value: new THREE.Color('#38bdf8') };

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uColor,
    },
    vertexShader: RIBBON_VERTEX_SHADER,
    fragmentShader: RIBBON_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 12;
  parent.add(mesh);

  return {
    key: null,
    lastUsedTick: 0,
    currentStrokeId: 1,
    needsBreak: false,
    lastColorHex: '#38bdf8',
    head: 0,
    count: 0,
    baseX: new Float32Array(MAX_RIBBON_NODES),
    baseY: new Float32Array(MAX_RIBBON_NODES),
    baseZ: new Float32Array(MAX_RIBBON_NODES),
    tipX: new Float32Array(MAX_RIBBON_NODES),
    tipY: new Float32Array(MAX_RIBBON_NODES),
    tipZ: new Float32Array(MAX_RIBBON_NODES),
    age: new Float32Array(MAX_RIBBON_NODES),
    boost: new Float32Array(MAX_RIBBON_NODES),
    strokeId: new Int32Array(MAX_RIBBON_NODES),
    geometry,
    posAttr,
    uvAttr,
    lifeAttr,
    indexAttr,
    posArray,
    uvArray,
    lifeArray,
    indexArray,
    material,
    uTime,
    uColor,
    mesh,
  };
}

function rebuildRibbonGeometry(ch: RibbonChannel): void {
  if (ch.count < 2) {
    ch.geometry.setDrawRange(0, 0);
    ch.mesh.visible = false;
    return;
  }

  const {
    head,
    count,
    baseX,
    baseY,
    baseZ,
    tipX,
    tipY,
    tipZ,
    age,
    boost,
    strokeId,
    posArray,
    uvArray,
    lifeArray,
    indexArray,
  } = ch;

  let vertCursor = 0;
  let indexCursor = 0;

  let runStart = 0;
  while (runStart < count) {
    const runStroke = strokeId[(head + runStart) % MAX_RIBBON_NODES];
    let runEnd = runStart;
    while (
      runEnd + 1 < count &&
      strokeId[(head + runEnd + 1) % MAX_RIBBON_NODES] === runStroke
    ) {
      runEnd++;
    }

    const runLen = runEnd - runStart + 1;
    if (runLen >= 2) {
      const numSpans = runLen - 1;
      const runFirstVert = vertCursor;
      let slicesEmitted = 0;

      for (let s = 0; s < numSpans; s++) {
        const l0 = runStart + (s > 0 ? s - 1 : 0);
        const l1 = runStart + s;
        const l2 = runStart + s + 1;
        const l3 = runStart + (s + 2 < runLen ? s + 2 : runLen - 1);

        const idx0 = (head + l0) % MAX_RIBBON_NODES;
        const idx1 = (head + l1) % MAX_RIBBON_NODES;
        const idx2 = (head + l2) % MAX_RIBBON_NODES;
        const idx3 = (head + l3) % MAX_RIBBON_NODES;

        const subEnd = s === numSpans - 1 ? SUBDIVISIONS : SUBDIVISIONS - 1;
        for (let sub = 0; sub <= subEnd; sub++) {
          if (vertCursor + 2 > MAX_RIBBON_VERTS) break;

          const localT = sub / SUBDIVISIONS;
          const bx = catmullRomScalar(baseX[idx0], baseX[idx1], baseX[idx2], baseX[idx3], localT);
          const by = catmullRomScalar(baseY[idx0], baseY[idx1], baseY[idx2], baseY[idx3], localT);
          const bz = catmullRomScalar(baseZ[idx0], baseZ[idx1], baseZ[idx2], baseZ[idx3], localT);

          const tx = catmullRomScalar(tipX[idx0], tipX[idx1], tipX[idx2], tipX[idx3], localT);
          const ty = catmullRomScalar(tipY[idx0], tipY[idx1], tipY[idx2], tipY[idx3], localT);
          const tz = catmullRomScalar(tipZ[idx0], tipZ[idx1], tipZ[idx2], tipZ[idx3], localT);

          const sampleAge = age[idx1] + (age[idx2] - age[idx1]) * localT;
          const sampleBoost = boost[idx1] + (boost[idx2] - boost[idx1]) * localT;
          const lifeRatio = Math.max(0, 1.0 - sampleAge / SAMPLE_LIFETIME);
          const alongU = (s + localT) / numSpans;

          // Vertex 0: inner weapon base/guard (vUv.y = 0)
          const pBase = vertCursor * 3;
          posArray[pBase] = bx;
          posArray[pBase + 1] = by;
          posArray[pBase + 2] = bz;

          const uBase = vertCursor * 2;
          uvArray[uBase] = alongU;
          uvArray[uBase + 1] = 0.0;
          lifeArray[vertCursor] = lifeRatio * sampleBoost;
          vertCursor++;

          // Vertex 1: outer cutting tip (vUv.y = 1)
          const pTip = vertCursor * 3;
          posArray[pTip] = tx;
          posArray[pTip + 1] = ty;
          posArray[pTip + 2] = tz;

          const uTip = vertCursor * 2;
          uvArray[uTip] = alongU;
          uvArray[uTip + 1] = 1.0;
          lifeArray[vertCursor] = lifeRatio * sampleBoost;
          vertCursor++;

          slicesEmitted++;
        }
      }

      // Emit triangle indices strictly within this continuous stroke
      for (let sl = 0; sl < slicesEmitted - 1; sl++) {
        if (indexCursor + 6 > MAX_RIBBON_INDICES) break;
        const v0 = runFirstVert + sl * 2;
        const v1 = v0 + 1;
        const v2 = v0 + 2;
        const v3 = v0 + 3;

        indexArray[indexCursor] = v0;
        indexArray[indexCursor + 1] = v1;
        indexArray[indexCursor + 2] = v2;
        indexArray[indexCursor + 3] = v2;
        indexArray[indexCursor + 4] = v1;
        indexArray[indexCursor + 5] = v3;
        indexCursor += 6;
      }
    }

    runStart = runEnd + 1;
  }

  if (indexCursor === 0) {
    ch.geometry.setDrawRange(0, 0);
    ch.mesh.visible = false;
    return;
  }

  ch.posAttr.needsUpdate = true;
  ch.uvAttr.needsUpdate = true;
  ch.lifeAttr.needsUpdate = true;
  ch.indexAttr.needsUpdate = true;
  ch.geometry.setDrawRange(0, indexCursor);
  ch.mesh.visible = true;
}

// ============================================================================
// PUBLIC FACTORY
// ============================================================================

export function createWeaponTrailSystem(scene: THREE.Scene): WeaponTrailSystem {
  const container = new THREE.Group();
  scene.add(container);

  let elapsedTime = 0;
  let usageCounter = 0;

  // 1. Pre-allocate 4 Ribbon Trail Channels
  const channels: RibbonChannel[] = [];
  for (let i = 0; i < MAX_TRAIL_CHANNELS; i++) {
    channels.push(createRibbonChannel(container));
  }

  // 2. Pre-allocate 8 Anime Afterimage Silhouette Ghost Rigs
  const ghostGeos = createSharedGhostGeometries();
  const afterimages: AfterimageSlot[] = [];
  for (let i = 0; i < AFTERIMAGE_POOL_SIZE; i++) {
    const uTime = { value: 0 };
    const uProgress = { value: 0 };
    const uColor = { value: new THREE.Color('#38bdf8') };
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uProgress,
        uColor,
      },
      vertexShader: AFTERIMAGE_VERTEX_SHADER,
      fragmentShader: AFTERIMAGE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const group = buildSculptedAfterimageRig(ghostGeos, material);
    group.visible = false;
    group.renderOrder = 10;
    container.add(group);

    afterimages.push({
      group,
      material,
      uTime,
      uProgress,
      uColor,
      active: false,
      age: 0,
    });
  }

  // 3. Pre-allocate 8 Ground Shockwave Shader Rings
  const shockwaveDiscGeo = new THREE.PlaneGeometry(2, 2);
  const shockwaveTorusGeo = new THREE.TorusGeometry(0.92, 0.032, 8, 40);
  const shockwaves: ShockwaveSlot[] = [];
  for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
    const uTime = { value: 0 };
    const uProgress = { value: 0 };
    const uColor = { value: new THREE.Color('#38bdf8') };
    const discMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uProgress,
        uColor,
      },
      vertexShader: SHOCKWAVE_VERTEX_SHADER,
      fragmentShader: SHOCKWAVE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    const torusMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const group = new THREE.Group();
    const discMesh = new THREE.Mesh(shockwaveDiscGeo, discMat);
    discMesh.rotation.x = -Math.PI / 2;
    const torusMesh = new THREE.Mesh(shockwaveTorusGeo, torusMat);
    torusMesh.rotation.x = Math.PI / 2;
    torusMesh.position.y = 0.05;
    group.add(discMesh, torusMesh);
    group.visible = false;
    group.renderOrder = 11;
    container.add(group);

    shockwaves.push({
      group,
      discMat,
      torusMat,
      uTime,
      uProgress,
      uColor,
      active: false,
      age: 0,
      targetRadius: 3.2,
    });
  }

  const resolveChannel = (trailKey: string): RibbonChannel => {
    for (let i = 0; i < MAX_TRAIL_CHANNELS; i++) {
      if (channels[i].key === trailKey) {
        channels[i].lastUsedTick = ++usageCounter;
        return channels[i];
      }
    }
    // Prefer an unused or empty channel first
    for (let i = 0; i < MAX_TRAIL_CHANNELS; i++) {
      if (channels[i].key === null || channels[i].count === 0) {
        const ch = channels[i];
        ch.key = trailKey;
        ch.count = 0;
        ch.head = 0;
        ch.currentStrokeId++;
        ch.needsBreak = false;
        ch.lastUsedTick = ++usageCounter;
        return ch;
      }
    }
    // Fallback: recycle least-recently-used channel
    let oldest = channels[0];
    for (let i = 1; i < MAX_TRAIL_CHANNELS; i++) {
      if (channels[i].lastUsedTick < oldest.lastUsedTick) {
        oldest = channels[i];
      }
    }
    oldest.key = trailKey;
    oldest.count = 0;
    oldest.head = 0;
    oldest.currentStrokeId++;
    oldest.needsBreak = false;
    oldest.lastUsedTick = ++usageCounter;
    return oldest;
  };

  const pushSample = (
    trailKey: string,
    baseWorld: THREE.Vector3,
    tipWorld: THREE.Vector3,
    colorHex: string,
    alphaBoost = 1.0,
  ) => {
    const ch = resolveChannel(trailKey);

    if (colorHex && colorHex !== ch.lastColorHex) {
      ch.lastColorHex = colorHex;
      ch.uColor.value.set(colorHex);
    }

    if (ch.needsBreak) {
      ch.currentStrokeId++;
      ch.needsBreak = false;
    }

    const boostVal = Math.max(0.15, alphaBoost);

    // Check distance from latest node in the same stroke to avoid degenerate zero-span bunching
    if (ch.count > 0) {
      const prevIdx = (ch.head + ch.count - 1) % MAX_RIBBON_NODES;
      if (ch.strokeId[prevIdx] === ch.currentStrokeId) {
        const dTipX = tipWorld.x - ch.tipX[prevIdx];
        const dTipY = tipWorld.y - ch.tipY[prevIdx];
        const dTipZ = tipWorld.z - ch.tipZ[prevIdx];
        const dBaseX = baseWorld.x - ch.baseX[prevIdx];
        const dBaseY = baseWorld.y - ch.baseY[prevIdx];
        const dBaseZ = baseWorld.z - ch.baseZ[prevIdx];
        const tipDistSq = dTipX * dTipX + dTipY * dTipY + dTipZ * dTipZ;
        const baseDistSq = dBaseX * dBaseX + dBaseY * dBaseY + dBaseZ * dBaseZ;

        if (tipDistSq < 0.00035 && baseDistSq < 0.00035) {
          ch.baseX[prevIdx] = baseWorld.x;
          ch.baseY[prevIdx] = baseWorld.y;
          ch.baseZ[prevIdx] = baseWorld.z;
          ch.tipX[prevIdx] = tipWorld.x;
          ch.tipY[prevIdx] = tipWorld.y;
          ch.tipZ[prevIdx] = tipWorld.z;
          ch.age[prevIdx] = 0;
          ch.boost[prevIdx] = boostVal;
          return;
        }
      }
    }

    let writeIdx: number;
    if (ch.count < MAX_RIBBON_NODES) {
      writeIdx = (ch.head + ch.count) % MAX_RIBBON_NODES;
      ch.count++;
    } else {
      writeIdx = ch.head;
      ch.head = (ch.head + 1) % MAX_RIBBON_NODES;
    }

    ch.baseX[writeIdx] = baseWorld.x;
    ch.baseY[writeIdx] = baseWorld.y;
    ch.baseZ[writeIdx] = baseWorld.z;
    ch.tipX[writeIdx] = tipWorld.x;
    ch.tipY[writeIdx] = tipWorld.y;
    ch.tipZ[writeIdx] = tipWorld.z;
    ch.age[writeIdx] = 0;
    ch.boost[writeIdx] = boostVal;
    ch.strokeId[writeIdx] = ch.currentStrokeId;

    ch.uTime.value = elapsedTime;
    rebuildRibbonGeometry(ch);
  };

  const breakTrail = (trailKey?: string) => {
    if (trailKey === undefined) {
      for (let i = 0; i < MAX_TRAIL_CHANNELS; i++) {
        if (channels[i].count > 0) {
          channels[i].needsBreak = true;
        }
      }
      return;
    }
    for (let i = 0; i < MAX_TRAIL_CHANNELS; i++) {
      if (channels[i].key === trailKey && channels[i].count > 0) {
        channels[i].needsBreak = true;
        break;
      }
    }
  };

  const spawnAfterimage = (params: AfterimageSpawnParams) => {
    let chosen = afterimages[0];
    let foundInactive = false;
    for (let i = 0; i < AFTERIMAGE_POOL_SIZE; i++) {
      const slot = afterimages[i];
      if (!slot.active) {
        chosen = slot;
        foundInactive = true;
        break;
      }
      if (!foundInactive && slot.age > chosen.age) {
        chosen = slot;
      }
    }

    const hs = params.heightScale ?? 1.0;
    chosen.active = true;
    chosen.age = 0;
    chosen.uTime.value = elapsedTime;
    chosen.uProgress.value = 0;
    chosen.uColor.value.set(params.colorHex || '#38bdf8');
    chosen.group.position.set(params.x, params.y, params.z);
    chosen.group.rotation.set(0, params.yaw, 0);
    chosen.group.scale.setScalar(hs);
    chosen.group.visible = true;
  };

  const spawnJumpShockwave = (x: number, y: number, z: number, colorHex: string, radius = 3.2) => {
    let chosen = shockwaves[0];
    let foundInactive = false;
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const slot = shockwaves[i];
      if (!slot.active) {
        chosen = slot;
        foundInactive = true;
        break;
      }
      if (!foundInactive && slot.age > chosen.age) {
        chosen = slot;
      }
    }

    const targetR = Math.max(1.2, radius);
    chosen.active = true;
    chosen.age = 0;
    chosen.targetRadius = targetR;
    chosen.uTime.value = elapsedTime;
    chosen.uProgress.value = 0;
    chosen.uColor.value.set(colorHex || '#38bdf8');
    chosen.torusMat.color.set(colorHex || '#38bdf8');
    chosen.torusMat.opacity = 0.85;
    chosen.group.position.set(x, y + 0.08, z);
    chosen.group.scale.setScalar(targetR * 0.28);
    chosen.group.visible = true;
  };

  const update = (dt: number) => {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    elapsedTime += safeDt;

    // 1. Update Ribbon Trail Channels
    for (let i = 0; i < MAX_TRAIL_CHANNELS; i++) {
      const ch = channels[i];
      if (ch.count === 0) {
        if (ch.mesh.visible) ch.mesh.visible = false;
        continue;
      }

      for (let n = 0; n < ch.count; n++) {
        const idx = (ch.head + n) % MAX_RIBBON_NODES;
        ch.age[idx] += safeDt;
      }

      while (ch.count > 0 && ch.age[ch.head] >= SAMPLE_LIFETIME) {
        ch.head = (ch.head + 1) % MAX_RIBBON_NODES;
        ch.count--;
      }

      if (ch.count < 2) {
        if (ch.count === 0) {
          ch.head = 0;
        }
        ch.geometry.setDrawRange(0, 0);
        ch.mesh.visible = false;
      } else {
        ch.uTime.value = elapsedTime;
        rebuildRibbonGeometry(ch);
      }
    }

    // 2. Update Afterimage Silhouettes
    for (let i = 0; i < AFTERIMAGE_POOL_SIZE; i++) {
      const slot = afterimages[i];
      if (!slot.active) continue;

      slot.age += safeDt;
      if (slot.age >= AFTERIMAGE_DURATION) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }

      const progress = slot.age / AFTERIMAGE_DURATION;
      slot.uTime.value = elapsedTime;
      slot.uProgress.value = progress;
    }

    // 3. Update Ground Shockwaves
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const slot = shockwaves[i];
      if (!slot.active) continue;

      slot.age += safeDt;
      if (slot.age >= SHOCKWAVE_DURATION) {
        slot.active = false;
        slot.group.visible = false;
        continue;
      }

      const progress = slot.age / SHOCKWAVE_DURATION;
      const easeOut = 1.0 - Math.pow(1.0 - progress, 2.4);
      slot.uTime.value = elapsedTime;
      slot.uProgress.value = progress;
      slot.group.scale.setScalar(slot.targetRadius * (0.28 + easeOut * 0.88));
      slot.torusMat.opacity = 0.85 * Math.pow(1.0 - progress, 1.5);
    }
  };

  const dispose = () => {
    for (let i = 0; i < MAX_TRAIL_CHANNELS; i++) {
      channels[i].geometry.dispose();
      channels[i].material.dispose();
    }

    for (let i = 0; i < AFTERIMAGE_POOL_SIZE; i++) {
      afterimages[i].material.dispose();
    }
    ghostGeos.head.dispose();
    ghostGeos.crest.dispose();
    ghostGeos.upperTorso.dispose();
    ghostGeos.coatFlare.dispose();
    ghostGeos.arm.dispose();
    ghostGeos.leg.dispose();
    ghostGeos.auraWing.dispose();

    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      shockwaves[i].discMat.dispose();
      shockwaves[i].torusMat.dispose();
    }
    shockwaveDiscGeo.dispose();
    shockwaveTorusGeo.dispose();

    scene.remove(container);
  };

  return {
    pushSample,
    breakTrail,
    spawnAfterimage,
    spawnJumpShockwave,
    update,
    dispose,
  };
}
