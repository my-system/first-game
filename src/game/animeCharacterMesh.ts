import * as THREE from 'three';
import type { CharacterAppearance, ClassId } from '../types/game';
import {
  createOutfitFabricTexture,
  createRealisticHeadSkinTexture,
  getBrushedMetalBumpTexture,
  getContactShadowTexture,
  getFabricBumpTexture,
  getHairStrandBumpTexture,
  getLeatherBumpTexture,
  getToonGradientMap,
} from './characterTextures';

export { getContactShadowTexture, getToonGradientMap };

export interface AnimeCharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftElbow: THREE.Group;
  rightElbow: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  hairSwayPivot: THREE.Group;
  weaponPivot: THREE.Group;
  accessoryPivot: THREE.Group;
  gliderWings: THREE.Group;
  auraRing: THREE.Mesh;
  weaponGlowMat: THREE.MeshStandardMaterial;
  hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[];
  dispose: () => void;
}

/**
 * Adds a refined Wuthering Waves–style Fresnel rim light + soft warm-cool terminator
 * to MeshPhysicalMaterial / MeshStandardMaterial while preserving full PBR & RoomEnvironment reflections.
 */
function applyRealisticAnimeRimShader(
  mat: THREE.MeshStandardMaterial,
  rimColorHex: string,
  rimStrength = 0.24,
  rimPower = 3.2,
) {
  const rimCol = new THREE.Color(rimColorHex);
  mat.customProgramCacheKey = () => 'wuwa-pbr-rim-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uRimPower = { value: rimPower };
    shader.fragmentShader =
      'uniform vec3 uRimColor;\nuniform float uRimStrength;\nuniform float uRimPower;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `vec3 wuViewDir = normalize( vViewPosition );
        float wuRim = pow( 1.0 - clamp( dot( wuViewDir, normal ), 0.0, 1.0 ), uRimPower );
        outgoingLight += uRimColor * ( wuRim * uRimStrength );
        #include <opaque_fragment>`,
      );
  };
}

/**
 * Procedurally sculpts an anatomically refined semi-realistic anime head:
 * V-tapered jawline, delicate chin, cheekbones, subtle eye-socket recess,
 * 3D nose bridge & tip, subtle lip fullness, and smooth cranium.
 */
function createSculptedHeadGeometry(radius = 0.168): THREE.BufferGeometry {
  // phiStart = -PI/2 maps +Z face cleanly to UV center u = 0.5
  const geo = new THREE.SphereGeometry(radius, 34, 28, -Math.PI / 2, Math.PI * 2);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / radius;
    const ny = y / radius;
    const nz = z / radius;

    // 1. Cranium harmonious anime proportion (balanced oval, never elongated)
    x *= 0.92;
    y *= 1.01;
    z *= 0.97;

    // 2. Balanced semi-realistic anime jawline & soft chin
    if (ny < -0.08) {
      const t = Math.min(1, (-ny - 0.08) / 0.92);
      const jawNarrow = 1 - Math.pow(t, 1.55) * 0.27;
      x *= jawNarrow;

      if (nz < 0.25 && t > 0.22) {
        z += t * 0.01;
      }

      // Soft natural chin projection at front bottom (keep compact & harmonious)
      if (nz > 0.05 && t > 0.5) {
        const chin = Math.exp(-Math.pow(nx / 0.44, 2)) * Math.pow((t - 0.5) / 0.5, 1.25);
        z += chin * 0.012;
        y += chin * 0.004;
      }
    }

    // 3. Facial planes (front hemisphere)
    if (nz > 0.25) {
      const frontMask = Math.min(1, (nz - 0.25) / 0.55);

      // Gentle brow ridge
      const brow = Math.exp(-Math.pow((ny - 0.2) / 0.14, 2)) * Math.exp(-Math.pow(nx / 0.62, 2));
      z += brow * frontMask * 0.006;

      // Soft eye-socket indentation so eyes sit naturally inside the orbital plane
      const eyeSocketL = Math.exp(-Math.pow((nx + 0.34) / 0.19, 2) - Math.pow((ny + 0.01) / 0.14, 2));
      const eyeSocketR = Math.exp(-Math.pow((nx - 0.34) / 0.19, 2) - Math.pow((ny + 0.01) / 0.14, 2));
      z -= (eyeSocketL + eyeSocketR) * frontMask * 0.0065;

      // Subtle sculpted cheekbones (malar fullness)
      const cheekL = Math.exp(-Math.pow((nx + 0.48) / 0.23, 2) - Math.pow((ny + 0.17) / 0.18, 2));
      const cheekR = Math.exp(-Math.pow((nx - 0.48) / 0.23, 2) - Math.pow((ny + 0.17) / 0.18, 2));
      z += (cheekL + cheekR) * frontMask * 0.008;

      // Sculpted 3D anime nose bridge & delicate tip
      const noseBridge =
        Math.exp(-Math.pow(nx / 0.095, 2)) *
        Math.exp(-Math.pow((ny + 0.13) / 0.14, 2)) *
        (ny < 0.05 ? 1 : 0.2);
      const noseTip = Math.exp(-Math.pow(nx / 0.085, 2) - Math.pow((ny + 0.22) / 0.075, 2));
      z += (noseBridge * 0.012 + noseTip * 0.014) * frontMask;

      // Soft sculpted lip curve
      const lips = Math.exp(-Math.pow(nx / 0.18, 2) - Math.pow((ny + 0.42) / 0.075, 2));
      z += lips * frontMask * 0.007;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Lofted anatomical torso geometry with sculpted chest/sternum, athletic waist taper,
 * hip contour, clavicle shelf, and subtle spine groove along the back.
 */
function createAnatomicalTorsoGeometry(): THREE.BufferGeometry {
  // [y, halfWidthX, frontDepthZ, backDepthZ, chestSculpt]
  const rings: [number, number, number, number, number][] = [
    [0.95, 0.148, 0.105, 0.118, 0.0], // Pelvis / hips base
    [1.01, 0.152, 0.108, 0.122, 0.0], // Upper hip
    [1.08, 0.136, 0.096, 0.102, 0.0], // Tapered waist
    [1.15, 0.132, 0.095, 0.098, 0.0], // Narrowest waist
    [1.23, 0.154, 0.112, 0.106, 0.3], // Lower ribcage
    [1.32, 0.184, 0.136, 0.118, 0.85], // Chest / sternum peak
    [1.41, 0.198, 0.132, 0.120, 0.6], // Upper chest / pectoral line
    [1.48, 0.206, 0.114, 0.112, 0.2], // Clavicle / shoulder line
    [1.54, 0.125, 0.086, 0.088, 0.0], // Trapezius slope into neck
    [1.57, 0.064, 0.062, 0.064, 0.0], // Neck base collar
  ];

  const radialSegs = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rings.length; r++) {
    const [y, rx, fz, bz, chest] = rings[r];
    const v = r / (rings.length - 1);
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const ang = u * Math.PI * 2;
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);

      let px = sinA * rx;
      let pz = cosA >= 0 ? cosA * fz : cosA * bz;

      // Subtle pectoral/sternum contour on front & spine groove on back
      if (cosA > 0.2 && chest > 0) {
        const pec = Math.sin(Math.min(1, Math.abs(sinA) * 1.45) * Math.PI);
        pz += pec * chest * 0.012;
      } else if (cosA < -0.55) {
        const spine = Math.exp(-Math.pow(sinA / 0.22, 2));
        pz += spine * 0.01; // Subtle inward spine contour
      }

      positions.push(px, y, pz);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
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

/**
 * Sweeps a sculpted 6-sided diamond-crescent hair lock along a 3D spline curve.
 * Looks like real sculpted AAA anime hair strands instead of stiff cones!
 */
function createCurvedHairLockGeometry(
  controlPoints: THREE.Vector3[],
  width = 0.056,
  thickness = 0.028,
  segments = 12,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(controlPoints);
  const frames = curve.computeFrenetFrames(segments, false);
  const profilePts = 6; // Sculpted diamond-crescent cross-section

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Local cross-section angles (flat-arched front, gently faceted back)
  const crossShape: [number, number][] = [
    [1.0, 0.0],
    [0.45, 0.85],
    [-0.45, 0.85],
    [-1.0, 0.0],
    [-0.45, -0.55],
    [0.45, -0.55],
  ];

  const pt = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  const outVec = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, pt);
    const tangent = frames.tangents[i];

    // Derive stable outward & sideways frame relative to head center (never NaN!)
    outVec.set(pt.x, pt.y * 0.25, pt.z);
    if (outVec.lengthSq() < 0.0001) outVec.set(0, 0, 1);
    else outVec.normalize();
    sideVec.crossVectors(tangent, outVec);
    if (sideVec.lengthSq() < 0.0001) {
      sideVec.set(1, 0, 0);
    } else {
      sideVec.normalize();
    }
    outVec.crossVectors(sideVec, tangent);
    if (outVec.lengthSq() < 0.0001) outVec.set(0, 0, 1);
    else outVec.normalize();

    // Organic hair strand profile: clamp base >= 0 so Math.pow NEVER yields NaN at t = 1!
    const tailRemain = Math.max(0, 1 - (t - 0.18) / 0.82);
    const taper =
      t < 0.18
        ? 0.72 + (t / 0.18) * 0.36
        : Math.max(0.025, Math.pow(tailRemain, 0.78) * 1.08);
    const w = width * taper;
    const th = thickness * taper;

    for (let j = 0; j <= profilePts; j++) {
      const [cx, cy] = crossShape[j % profilePts];
      const vx = pt.x + sideVec.x * (cx * w) + outVec.x * (cy * th);
      const vy = pt.y + sideVec.y * (cx * w) + outVec.y * (cy * th);
      const vz = pt.z + sideVec.z * (cx * w) + outVec.z * (cy * th);
      positions.push(vx, vy, vz);
      uvs.push(j / profilePts, t);
    }
  }

  const stride = profilePts + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < profilePts; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved draped cloth panel with organic vertical pleats & outward flare (replaces rigid flat boxes).
 */
function createCurvedClothPanelGeometry(
  topWidth: number,
  bottomWidth: number,
  length: number,
  curveDepth = 0.08,
  foldCount = 3,
): THREE.BufferGeometry {
  const segX = 10;
  const segY = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY; // 0 = top waist/shoulder attach, 1 = flowing hem
    const halfW = THREE.MathUtils.lerp(topWidth, bottomWidth, Math.pow(v, 0.85)) * 0.5;
    const y = -v * length;
    const flareZ = -Math.pow(v, 1.35) * curveDepth;

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const s = u * 2 - 1; // -1..1
      const x = s * halfW;
      // Wrap gently around body + sculpted vertical cloth pleats
      const archZ = (1 - s * s) * (0.045 + v * 0.035);
      const pleat = Math.sin(u * Math.PI * foldCount) * 0.016 * v;
      const z = flareZ - archZ + pleat;

      positions.push(x, y, z);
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

/** Sculpted anatomical limb profile via LatheGeometry */
function createLatheLimbGeometry(profile: [number, number][], radialSegs = 14): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted contoured tactical anime boot (curved heel, arched sole, tapered vamp, armored toe-cap) */
function buildSculptedBoot(
  parent: THREE.Object3D,
  leatherMat: THREE.Material,
  metalMat: THREE.Material,
  soleMat: THREE.Material,
  disposables: { dispose: () => void }[],
) {
  const bootGroup = new THREE.Group();
  bootGroup.position.set(0, -0.44, 0.015);
  parent.add(bootGroup);

  // Sculpted upper vamp/foot shell
  const shape = new THREE.Shape();
  shape.moveTo(-0.056, -0.065);
  shape.quadraticCurveTo(-0.064, 0.05, -0.048, 0.145);
  shape.quadraticCurveTo(0, 0.185, 0.048, 0.145);
  shape.quadraticCurveTo(0.064, 0.05, 0.056, -0.065);
  shape.quadraticCurveTo(0, -0.095, -0.056, -0.065);

  const soleGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  soleGeo.rotateX(Math.PI / 2);
  disposables.push(soleGeo);
  const sole = new THREE.Mesh(soleGeo, soleMat);
  sole.position.set(0, 0.028, 0.01);
  bootGroup.add(sole);

  // Contoured boot instep & toe bridge
  const vampGeo = new THREE.SphereGeometry(0.062, 14, 12);
  vampGeo.scale(0.9, 0.72, 1.95);
  disposables.push(vampGeo);
  const vamp = new THREE.Mesh(vampGeo, leatherMat);
  vamp.position.set(0, 0.055, 0.042);
  vamp.rotation.x = 0.18;
  bootGroup.add(vamp);

  // Armored metallic toe cap & heel spur accent
  const toeGeo = new THREE.SphereGeometry(0.052, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  toeGeo.scale(0.92, 0.65, 1.25);
  disposables.push(toeGeo);
  const toeCap = new THREE.Mesh(toeGeo, metalMat);
  toeCap.position.set(0, 0.042, 0.125);
  toeCap.rotation.x = Math.PI * 0.45;
  bootGroup.add(toeCap);

  // Ankle strap buckle
  const strapGeo = new THREE.TorusGeometry(0.056, 0.009, 8, 16);
  disposables.push(strapGeo);
  const strap = new THREE.Mesh(strapGeo, metalMat);
  strap.rotation.x = Math.PI / 2;
  strap.position.set(0, 0.105, -0.01);
  bootGroup.add(strap);
}

/** Sculpted articulated hand (palm + thumb + curved finger silhouette) */
function buildSculptedHand(
  parent: THREE.Object3D,
  side: -1 | 1,
  gloveMat: THREE.Material,
  skinMat: THREE.Material,
  metalMat: THREE.Material,
  disposables: { dispose: () => void }[],
) {
  const hand = new THREE.Group();
  hand.position.set(0, -0.275, 0.006);
  parent.add(hand);

  const palmGeo = new THREE.SphereGeometry(0.036, 12, 10);
  palmGeo.scale(0.72, 1.18, 0.95);
  disposables.push(palmGeo);
  const palm = new THREE.Mesh(palmGeo, gloveMat);
  palm.position.set(0, -0.025, 0);
  hand.add(palm);

  // Sculpted thumb
  const thumbGeo = new THREE.CapsuleGeometry(0.011, 0.028, 4, 8);
  disposables.push(thumbGeo);
  const thumb = new THREE.Mesh(thumbGeo, gloveMat);
  thumb.position.set(-side * 0.026, -0.036, 0.022);
  thumb.rotation.set(0.55, 0, side * 0.45);
  hand.add(thumb);

  // 4 sculpted slightly-curled fingers
  const fingerGeo = new THREE.CapsuleGeometry(0.009, 0.036, 4, 8);
  disposables.push(fingerGeo);
  for (let f = 0; f < 4; f++) {
    const finger = new THREE.Mesh(fingerGeo, f < 2 ? gloveMat : skinMat);
    const zOff = 0.022 - f * 0.015;
    const lenScale = f === 1 ? 1.08 : f === 3 ? 0.82 : 0.96;
    finger.scale.set(0.9, lenScale, 0.9);
    finger.position.set(-side * 0.005, -0.068, zOff);
    finger.rotation.z = side * -0.24;
    hand.add(finger);
  }

  // Metallic knuckle plate accent
  const knuckleGeo = new THREE.BoxGeometry(0.016, 0.016, 0.052);
  disposables.push(knuckleGeo);
  const knuckle = new THREE.Mesh(knuckleGeo, metalMat);
  knuckle.position.set(side * 0.024, -0.038, 0);
  hand.add(knuckle);
}

export function buildAnimeCharacterRig(
  appearance: CharacterAppearance,
  classId: ClassId,
): AnimeCharacterRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: { dispose: () => void }[] = [];
  const hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];

  const fabricBump = getFabricBumpTexture();
  const leatherBump = getLeatherBumpTexture();
  const hairBump = getHairStrandBumpTexture();
  const metalBump = getBrushedMetalBumpTexture();

  // --- SEMI-REALISTIC PBR ANIME MATERIALS (Subsurface-like skin sheen, silk hair, twill cloth, brushed metal) ---
  const headFaceTex = createRealisticHeadSkinTexture(
    appearance.skinTone,
    appearance.eyeColor,
    appearance.eyeStyle,
    appearance.hairColor,
    appearance.eyeColorSecondary,
  );
  const outfitTex = createOutfitFabricTexture(
    appearance.primaryColor,
    appearance.secondaryColor,
    appearance.auraColor,
  );
  disposables.push(headFaceTex, outfitTex);

  const headSkinMat = new THREE.MeshPhysicalMaterial({
    map: headFaceTex,
    roughness: 0.64,
    metalness: 0.0,
    sheen: 0.36,
    sheenRoughness: 0.76,
    sheenColor: new THREE.Color('#ffcab8'),
    envMapIntensity: 0.24,
  });
  applyRealisticAnimeRimShader(headSkinMat, '#ffe8dc', 0.12, 3.6);

  const bodySkinMat = new THREE.MeshPhysicalMaterial({
    color: appearance.skinTone,
    roughness: 0.64,
    metalness: 0.0,
    sheen: 0.36,
    sheenRoughness: 0.75,
    sheenColor: new THREE.Color('#ffcab8'),
    envMapIntensity: 0.26,
  });
  applyRealisticAnimeRimShader(bodySkinMat, '#ffe8dc', 0.14, 3.6);

  const primaryClothMat = new THREE.MeshPhysicalMaterial({
    map: outfitTex,
    bumpMap: fabricBump,
    bumpScale: 0.009,
    roughness: 0.74,
    metalness: 0.05,
    sheen: 0.42,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(appearance.auraColor).lerp(new THREE.Color('#ffffff'), 0.5),
    side: THREE.DoubleSide,
    envMapIntensity: 0.45,
  });
  applyRealisticAnimeRimShader(primaryClothMat, appearance.auraColor, 0.24, 3.2);

  const secondaryClothMat = new THREE.MeshPhysicalMaterial({
    color: appearance.secondaryColor,
    bumpMap: fabricBump,
    bumpScale: 0.006,
    roughness: 0.46,
    metalness: 0.24,
    sheen: 0.45,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color('#fff5e0'),
    side: THREE.DoubleSide,
    envMapIntensity: 0.85,
  });
  applyRealisticAnimeRimShader(secondaryClothMat, '#fff6dc', 0.24, 3.1);

  const darkLeatherMat = new THREE.MeshPhysicalMaterial({
    color: '#171c28',
    bumpMap: leatherBump,
    bumpScale: 0.012,
    roughness: 0.38,
    metalness: 0.1,
    clearcoat: 0.22,
    clearcoatRoughness: 0.35,
    envMapIntensity: 0.9,
  });
  applyRealisticAnimeRimShader(darkLeatherMat, appearance.auraColor, 0.22, 3.1);

  const soleMat = new THREE.MeshStandardMaterial({
    color: '#0e1118',
    roughness: 0.78,
    metalness: 0.05,
  });

  const hairMat = new THREE.MeshPhysicalMaterial({
    color: appearance.hairColor,
    bumpMap: hairBump,
    bumpScale: 0.014,
    roughness: 0.34,
    metalness: 0.08,
    sheen: 0.68,
    sheenRoughness: 0.36,
    sheenColor: new THREE.Color(appearance.hairHighlight),
    clearcoat: 0.32,
    clearcoatRoughness: 0.34,
    envMapIntensity: 0.9,
  });
  applyRealisticAnimeRimShader(hairMat, appearance.hairHighlight, 0.36, 2.8);

  const blendedHighlightColor = new THREE.Color(appearance.hairColor).lerp(
    new THREE.Color(appearance.hairHighlight),
    0.45,
  );
  const hairHighlightMat = new THREE.MeshPhysicalMaterial({
    color: blendedHighlightColor,
    bumpMap: hairBump,
    bumpScale: 0.012,
    roughness: 0.34,
    metalness: 0.08,
    sheen: 0.72,
    sheenRoughness: 0.34,
    sheenColor: new THREE.Color(appearance.hairHighlight),
    clearcoat: 0.22,
    clearcoatRoughness: 0.34,
    envMapIntensity: 0.82,
  });
  applyRealisticAnimeRimShader(hairHighlightMat, appearance.hairHighlight, 0.34, 2.8);

  const goldMetalMat = new THREE.MeshPhysicalMaterial({
    color: appearance.secondaryColor,
    bumpMap: metalBump,
    bumpScale: 0.005,
    roughness: 0.2,
    metalness: 0.9,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.25,
  });

  const darkSteelMat = new THREE.MeshPhysicalMaterial({
    color: '#2b3446',
    bumpMap: metalBump,
    bumpScale: 0.006,
    roughness: 0.24,
    metalness: 0.88,
    clearcoat: 0.3,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.2,
  });

  const tacetCoreMat = new THREE.MeshStandardMaterial({
    color: appearance.auraColor,
    emissive: new THREE.Color(appearance.auraColor),
    emissiveIntensity: 1.15,
    roughness: 0.15,
    metalness: 0.2,
  });

  disposables.push(
    headSkinMat,
    bodySkinMat,
    primaryClothMat,
    secondaryClothMat,
    darkLeatherMat,
    soleMat,
    hairMat,
    hairHighlightMat,
    goldMetalMat,
    darkSteelMat,
    tacetCoreMat,
  );
  hitFlashMaterials.push(
    headSkinMat,
    bodySkinMat,
    primaryClothMat,
    secondaryClothMat,
    darkLeatherMat,
    hairMat,
  );

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    castShadow = false,
  ) => {
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  };

  // --- GROUND CONTACT SHADOW & SUBTLE RESONATOR FREQUENCY RING ---
  const shadowGeo = new THREE.CircleGeometry(0.68, 28);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  disposables.push(shadowGeo, shadowMat);
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;
  root.add(shadowDisc);

  const auraGeo = new THREE.RingGeometry(0.58, 0.66, 36);
  const auraMat = new THREE.MeshBasicMaterial({
    color: appearance.auraColor,
    transparent: true,
    opacity: 0.38,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(auraGeo, auraMat);
  const auraRing = new THREE.Mesh(auraGeo, auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.032;
  root.add(auraRing);

  // --- ANATOMICALLY SCULPTED ARTICULATED LEGS (Thigh -> Knee -> Calf -> Contoured Tactical Boot) ---
  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, 0.96, 0);
    bodyGroup.add(leg);

    // Sculpted anatomical thigh
    const thighGeo = createLatheLimbGeometry([
      [0.056, -0.45],
      [0.064, -0.36],
      [0.078, -0.22],
      [0.088, -0.08],
      [0.082, 0.02],
      [0.001, 0.05],
    ]);
    addMesh(leg, thighGeo, darkLeatherMat, true);

    // Subtle thigh tactical strap & metallic clasp
    const thighStrap = addMesh(leg, new THREE.TorusGeometry(0.081, 0.0085, 8, 18), goldMetalMat);
    thighStrap.rotation.x = Math.PI / 2;
    thighStrap.position.set(0, -0.18, 0);

    // Articulated Knee Joint Pivot
    const knee = new THREE.Group();
    knee.position.set(0, -0.45, 0);
    leg.add(knee);

    // Smooth knee joint cap
    addMesh(knee, new THREE.SphereGeometry(0.058, 12, 10), darkLeatherMat);

    // Sculpted metallic knee guard
    const kneeGuard = addMesh(knee, new THREE.SphereGeometry(0.052, 12, 10, 0, Math.PI, 0, Math.PI), darkSteelMat);
    kneeGuard.scale.set(0.95, 1.15, 0.72);
    kneeGuard.position.set(0, 0.005, 0.034);
    const kneeTrim = addMesh(knee, new THREE.OctahedronGeometry(0.028, 0), goldMetalMat);
    kneeTrim.scale.set(0.8, 1.3, 0.35);
    kneeTrim.position.set(0, 0.008, 0.066);

    // Anatomical calf (genuine gastrocnemius curve tapering down to slender ankle)
    const calfGeo = createLatheLimbGeometry([
      [0.044, -0.42],
      [0.048, -0.34],
      [0.068, -0.18],
      [0.065, -0.08],
      [0.056, 0.0],
    ]);
    addMesh(knee, calfGeo, darkLeatherMat, true);

    // Knee-high tactical boot cuff
    const bootCuff = addMesh(knee, new THREE.CylinderGeometry(0.066, 0.068, 0.055, 16), goldMetalMat);
    bootCuff.position.set(0, -0.075, 0);

    // Sculpted contoured boot at ankle
    buildSculptedBoot(knee, darkLeatherMat, goldMetalMat, soleMat, disposables);

    return { leg, knee };
  };

  const leftLegBuilt = buildLeg(-1);
  const rightLegBuilt = buildLeg(1);
  const leftLeg = leftLegBuilt.leg;
  const rightLeg = rightLegBuilt.leg;
  const leftKnee = leftLegBuilt.knee;
  const rightKnee = rightLegBuilt.knee;

  // --- ANATOMICAL LOFTED TORSO, NECK & LAYERED HIGH-CRAFT OUTFIT ---
  const torsoGeo = createAnatomicalTorsoGeometry();
  addMesh(bodyGroup, torsoGeo, primaryClothMat, true);

  // Sculpted pelvic hip armor / under-tunic shorts base
  const pelvisGeo = new THREE.SphereGeometry(0.148, 18, 14);
  pelvisGeo.scale(1.02, 0.65, 0.8);
  const pelvis = addMesh(bodyGroup, pelvisGeo, darkLeatherMat);
  pelvis.position.set(0, 0.94, -0.005);

  // Layered tactical leather belt + angled hip strap + metallic buckle + glowing Tacet core
  const beltGeo = createLatheLimbGeometry([
    [0.148, -0.042],
    [0.154, 0.0],
    [0.145, 0.042],
  ], 20);
  const belt = addMesh(bodyGroup, beltGeo, darkLeatherMat);
  belt.scale.set(1.03, 1, 0.82);
  belt.position.set(0, 1.05, 0);

  const beltBuckle = addMesh(bodyGroup, new THREE.BoxGeometry(0.068, 0.056, 0.025), goldMetalMat);
  beltBuckle.position.set(0, 1.05, 0.118);
  const beltGem = addMesh(bodyGroup, new THREE.OctahedronGeometry(0.018, 0), tacetCoreMat);
  beltGem.scale.set(0.9, 1.2, 0.45);
  beltGem.position.set(0, 1.05, 0.132);

  // Diagonal Resonator hip sash + side terminal pouch
  const hipStrap = addMesh(bodyGroup, new THREE.TorusGeometry(0.145, 0.014, 8, 22), goldMetalMat);
  hipStrap.scale.set(1.08, 0.84, 1);
  hipStrap.rotation.set(Math.PI / 2 + 0.16, 0.12, 0);
  hipStrap.position.set(0, 1.01, 0);

  // Glowing Resonator Tacet Mark emblem on upper back & chest clasp
  const tacetBack = addMesh(bodyGroup, new THREE.OctahedronGeometry(0.044, 0), tacetCoreMat);
  tacetBack.scale.set(0.65, 1.65, 0.25);
  tacetBack.position.set(0, 1.38, -0.128);
  const tacetFront = addMesh(bodyGroup, new THREE.OctahedronGeometry(0.032, 0), tacetCoreMat);
  tacetFront.scale.set(0.8, 1.35, 0.32);
  tacetFront.position.set(0, 1.43, 0.138);

  // High sculpted standing collar framing the neck
  const collarGeo = new THREE.CylinderGeometry(0.098, 0.108, 0.075, 18, 1, true, -Math.PI * 0.72, Math.PI * 1.44);
  const collar = addMesh(bodyGroup, collarGeo, secondaryClothMat);
  collar.rotation.y = Math.PI;
  collar.position.set(0, 1.56, -0.008);

  // Sculpted Outfit Styles (curved draped panels, beveled armor plates, asymmetrical lapels)
  if (appearance.outfitStyle === 'skyknight') {
    // Clean beveled geometric cuirass chest-plate sitting proud of the torso (zero ragged clipping!)
    const cuirassShape = new THREE.Shape();
    cuirassShape.moveTo(-0.145, 0.095);
    cuirassShape.lineTo(-0.075, 0.12);
    cuirassShape.lineTo(0, 0.082);
    cuirassShape.lineTo(0.075, 0.12);
    cuirassShape.lineTo(0.145, 0.095);
    cuirassShape.lineTo(0.115, -0.095);
    cuirassShape.lineTo(0, -0.145);
    cuirassShape.lineTo(-0.115, -0.095);
    cuirassShape.closePath();

    const cuirassGeo = new THREE.ExtrudeGeometry(cuirassShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    const chestArmor = addMesh(bodyGroup, cuirassGeo, darkSteelMat);
    chestArmor.position.set(0, 1.335, 0.118);
    chestArmor.rotation.x = -0.05;

    // Gilded chest crest V-trim & sculpted 2-tier angled metallic shoulder pauldrons
    [-1, 1].forEach((side) => {
      const trim = addMesh(bodyGroup, new THREE.BoxGeometry(0.016, 0.19, 0.014), goldMetalMat);
      trim.position.set(side * 0.064, 1.355, 0.148);
      trim.rotation.z = side * 0.34;

      // Sleek 2-tier angled armored shoulder plates hugging the deltoid cleanly
      const plateTop = addMesh(bodyGroup, new THREE.BoxGeometry(0.118, 0.028, 0.128), darkSteelMat);
      plateTop.position.set(side * 0.215, 1.49, 0);
      plateTop.rotation.z = side * -0.42;

      const plateTrim = addMesh(bodyGroup, new THREE.BoxGeometry(0.122, 0.012, 0.132), goldMetalMat);
      plateTrim.position.set(side * 0.222, 1.475, 0);
      plateTrim.rotation.z = side * -0.42;

      const plateLower = addMesh(bodyGroup, new THREE.BoxGeometry(0.096, 0.022, 0.112), darkSteelMat);
      plateLower.position.set(side * 0.246, 1.438, 0);
      plateLower.rotation.z = side * -0.68;

      // Curved draped split coat-tails with cloth folds
      const tailGeo = createCurvedClothPanelGeometry(0.16, 0.25, 0.64, 0.12, 3);
      const tail = addMesh(bodyGroup, tailGeo, primaryClothMat);
      tail.position.set(side * 0.11, 1.04, -0.09);
      tail.rotation.set(0.08, side * 0.32, side * 0.08);
    });
  } else if (appearance.outfitStyle === 'ronin') {
    // Diagonal crossed kimono sash + flowing pleated hakama coat-tails
    const obi = addMesh(bodyGroup, new THREE.CylinderGeometry(0.15, 0.155, 0.13, 18), secondaryClothMat);
    obi.scale.set(1.04, 1, 0.82);
    obi.position.set(0, 1.07, 0);

    const lapelL = addMesh(bodyGroup, new THREE.BoxGeometry(0.045, 0.34, 0.022), secondaryClothMat);
    lapelL.position.set(-0.04, 1.36, 0.125);
    lapelL.rotation.z = -0.32;
    const lapelR = addMesh(bodyGroup, new THREE.BoxGeometry(0.045, 0.34, 0.022), secondaryClothMat);
    lapelR.position.set(0.04, 1.36, 0.128);
    lapelR.rotation.z = 0.32;

    // Asymmetric armored left shoulder guard
    const sode = addMesh(bodyGroup, new THREE.CylinderGeometry(0.09, 0.105, 0.16, 12, 1, true, 0, Math.PI * 0.85), goldMetalMat);
    sode.position.set(-0.22, 1.44, 0);
    sode.rotation.set(0, -Math.PI * 0.42, 0.32);

    const backTail = addMesh(bodyGroup, createCurvedClothPanelGeometry(0.28, 0.44, 0.66, 0.14, 5), primaryClothMat);
    backTail.position.set(0, 1.04, -0.1);
  } else if (appearance.outfitStyle === 'arcanerobe') {
    // Sculpted layered shoulder mantle + flowing split starlight gown
    const mantleGeo = new THREE.CylinderGeometry(0.115, 0.31, 0.22, 22, 1, true);
    const mantle = addMesh(bodyGroup, mantleGeo, secondaryClothMat);
    mantle.scale.set(1.02, 1, 0.86);
    mantle.position.set(0, 1.43, 0);

    const mantleTrim = addMesh(bodyGroup, new THREE.TorusGeometry(0.295, 0.011, 8, 28), goldMetalMat);
    mantleTrim.scale.set(1.02, 0.86, 1);
    mantleTrim.rotation.x = Math.PI / 2;
    mantleTrim.position.set(0, 1.325, 0);

    // Three overlapping draped robe skirt panels (open slightly in front for leg stride)
    const backSkirt = addMesh(bodyGroup, createCurvedClothPanelGeometry(0.32, 0.56, 0.76, 0.16, 5), primaryClothMat);
    backSkirt.position.set(0, 1.05, -0.1);
    [-1, 1].forEach((side) => {
      const sideSkirt = addMesh(bodyGroup, createCurvedClothPanelGeometry(0.18, 0.30, 0.72, 0.12, 3), primaryClothMat);
      sideSkirt.position.set(side * 0.135, 1.05, 0.01);
      sideSkirt.rotation.y = side * 1.15;
    });
  } else {
    // shadowcloak — sleek Wuthering Waves Rover-style asymmetrical long trench coat
    const chestHarness = addMesh(bodyGroup, new THREE.BoxGeometry(0.036, 0.4, 0.255), darkLeatherMat);
    chestHarness.position.set(0, 1.31, 0);
    chestHarness.rotation.z = 0.48;

    const shoulderClasp = addMesh(bodyGroup, new THREE.OctahedronGeometry(0.036, 0), goldMetalMat);
    shoulderClasp.position.set(-0.145, 1.48, 0.09);

    [-1, 1].forEach((side) => {
      const coatPanel = addMesh(bodyGroup, createCurvedClothPanelGeometry(0.18, 0.28, 0.74, 0.15, 3), primaryClothMat);
      coatPanel.position.set(side * 0.105, 1.04, -0.095);
      coatPanel.rotation.set(0.06, side * 0.36, side * 0.06);
    });
  }

  // --- SCULPTED ANATOMICAL NECK & SEMI-REALISTIC ANIME HEAD ---
  const neckGeo = createLatheLimbGeometry([
    [0.066, 1.52],
    [0.052, 1.56],
    [0.049, 1.63],
    [0.054, 1.69],
  ], 16);
  addMesh(bodyGroup, neckGeo, bodySkinMat);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.81, 0.012);
  bodyGroup.add(headGroup);

  // Anatomically sculpted head with seamless 512x512 painted skin + realistic anime eyes/lips
  const headGeo = createSculptedHeadGeometry(0.168);
  addMesh(headGroup, headGeo, headSkinMat, true);

  // Sculpted 3D Ears on left/right sides of head
  [-1, 1].forEach((side) => {
    const earGeo = new THREE.SphereGeometry(0.028, 10, 10);
    earGeo.scale(0.36, 1.28, 0.78);
    const ear = addMesh(headGroup, earGeo, bodySkinMat);
    ear.position.set(side * 0.146, -0.018, -0.008);
    ear.rotation.set(0.08, side * 0.28, side * -0.14);

    // Subtle metallic Resonator ear-cuff earring
    const earring = addMesh(headGroup, new THREE.TorusGeometry(0.013, 0.003, 6, 12), goldMetalMat);
    earring.position.set(side * 0.152, -0.046, -0.004);
    earring.rotation.y = Math.PI / 2;
  });

  // --- LAYERED SCULPTED CURVED HAIR STRANDS (ZERO stiff cones!) ---
  const hairSwayPivot = new THREE.Group();
  hairSwayPivot.position.set(0, 0, 0);
  headGroup.add(hairSwayPivot);

  // Close-fitting sculpted hair cranium shell hugging crown & back cleanly above the forehead hairline
  const scalpGeo = new THREE.SphereGeometry(0.175, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.52);
  scalpGeo.scale(0.95, 1.04, 1.02);
  const scalp = addMesh(headGroup, scalpGeo, hairMat);
  scalp.position.set(0, 0.026, -0.026);
  scalp.rotation.x = -0.46;

  // Helper to build a curved sculpted hair lock
  const addHairLock = (
    parent: THREE.Object3D,
    pts: [number, number, number][],
    w: number,
    th: number,
    useHighlight = false,
    segs = 11,
  ) => {
    const vectors = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const geo = createCurvedHairLockGeometry(vectors, w, th, segs);
    return addMesh(parent, geo, useHighlight ? hairHighlightMat : hairMat, false);
  };

  // Sleek layered anime bangs sweeping cleanly across forehead & framing eyebrows naturally
  const bangSpecs: { pts: [number, number, number][]; w: number; hi?: boolean }[] = [
    {
      // Center-left swept hero lock (natural base hair with soft silky highlight next to it)
      pts: [
        [-0.015, 0.184, 0.05],
        [-0.036, 0.155, 0.156],
        [-0.022, 0.086, 0.182],
        [0.008, 0.024, 0.172],
      ],
      w: 0.036,
    },
    {
      // Center-right parted bang
      pts: [
        [0.022, 0.184, 0.05],
        [0.055, 0.152, 0.154],
        [0.070, 0.088, 0.172],
        [0.080, 0.034, 0.162],
      ],
      w: 0.038,
      hi: true,
    },
    {
      // Inner-left brow lock
      pts: [
        [-0.045, 0.178, 0.045],
        [-0.080, 0.142, 0.146],
        [-0.095, 0.076, 0.164],
        [-0.102, 0.022, 0.154],
      ],
      w: 0.036,
      hi: true,
    },
    {
      // Left temple framing bang
      pts: [
        [-0.072, 0.168, 0.032],
        [-0.118, 0.125, 0.126],
        [-0.136, 0.058, 0.142],
        [-0.140, -0.005, 0.134],
      ],
      w: 0.040,
    },
    {
      // Right temple framing bang
      pts: [
        [0.072, 0.168, 0.032],
        [0.118, 0.125, 0.126],
        [0.136, 0.058, 0.142],
        [0.140, -0.005, 0.134],
      ],
      w: 0.040,
    },
    {
      // Subtle center accent wisp parting between brows
      pts: [
        [0.006, 0.186, 0.055],
        [0.014, 0.154, 0.164],
        [0.002, 0.096, 0.184],
        [-0.008, 0.048, 0.176],
      ],
      w: 0.024,
    },
  ];
  bangSpecs.forEach((b) => addHairLock(headGroup, b.pts, b.w, 0.016, b.hi, 10));

  // Signature cheek-to-collarbone framing curved side locks on both sides
  [-1, 1].forEach((side) => {
    addHairLock(
      headGroup,
      [
        [side * 0.11, 0.15, 0.02],
        [side * 0.168, 0.06, 0.075],
        [side * 0.164, -0.055, 0.082],
        [side * 0.138, -0.175, 0.072],
      ],
      0.044,
      0.022,
      false,
      11,
    );
    addHairLock(
      headGroup,
      [
        [side * 0.12, 0.13, -0.02],
        [side * 0.172, 0.02, 0.02],
        [side * 0.17, -0.1, 0.01],
        [side * 0.15, -0.22, -0.01],
      ],
      0.042,
      0.02,
      side === 1,
      10,
    );
  });

  // Hairstyle-specific sculpted back & silhouette locks
  if (appearance.hairStyle === 'spiky') {
    // Sleek layered anime wolf-cut / Resonator dynamic spikes curving naturally around nape & crown
    const backLocks: { pts: [number, number, number][]; w: number; hi?: boolean }[] = [
      { pts: [[0, 0.18, -0.02], [0, 0.22, -0.12], [0, 0.14, -0.22], [0, 0.02, -0.25]], w: 0.058, hi: true },
      { pts: [[-0.07, 0.17, -0.04], [-0.14, 0.18, -0.13], [-0.19, 0.09, -0.19], [-0.21, -0.04, -0.2]], w: 0.054 },
      { pts: [[0.07, 0.17, -0.04], [0.14, 0.18, -0.13], [0.19, 0.09, -0.19], [0.21, -0.04, -0.2]], w: 0.054 },
      { pts: [[-0.08, 0.08, -0.1], [-0.13, -0.02, -0.19], [-0.15, -0.14, -0.21], [-0.13, -0.25, -0.18]], w: 0.055 },
      { pts: [[0.08, 0.08, -0.1], [0.13, -0.02, -0.19], [0.15, -0.14, -0.21], [0.13, -0.25, -0.18]], w: 0.055 },
      { pts: [[0, 0.06, -0.13], [0, -0.06, -0.2], [0, -0.18, -0.2], [0, -0.29, -0.16]], w: 0.068, hi: true },
      { pts: [[-0.04, 0.21, 0.01], [-0.07, 0.27, -0.05], [-0.04, 0.26, -0.13]], w: 0.028, hi: true }, // Ahoge crown wisp
    ];
    backLocks.forEach((l) => addHairLock(hairSwayPivot, l.pts, l.w, 0.028, l.hi, 10));
  } else if (appearance.hairStyle === 'flowing') {
    // Graceful long layered waterfall hair strands flowing down past the shoulder blades
    for (let i = -3; i <= 3; i++) {
      const f = i / 3;
      const x0 = f * 0.135;
      const z0 = -Math.sqrt(Math.max(0.02, 1 - f * f * 0.72)) * 0.155;
      const len = 0.68 - Math.abs(f) * 0.14;
      addHairLock(
        hairSwayPivot,
        [
          [x0 * 0.75, 0.13, z0 * 0.75],
          [x0 * 1.15, -0.04, z0 * 1.15],
          [x0 * 1.32, -len * 0.52, z0 * 1.28 - 0.04],
          [x0 * 1.18, -len, z0 * 1.15 - 0.08],
        ],
        0.068 - Math.abs(f) * 0.01,
        0.028,
        i === 0 || Math.abs(i) === 2,
        13,
      );
    }
  } else if (appearance.hairStyle === 'twintails') {
    // Layered nape hair + sculpted dual cascading ribbon twintails with gold hair-ties
    for (let i = -1; i <= 1; i++) {
      addHairLock(
        hairSwayPivot,
        [
          [i * 0.065, 0.1, -0.13],
          [i * 0.085, -0.04, -0.17],
          [i * 0.07, -0.17, -0.16],
        ],
        0.065,
        0.026,
        false,
        8,
      );
    }
    [-1, 1].forEach((side) => {
      const tie = addMesh(headGroup, new THREE.TorusGeometry(0.036, 0.012, 8, 16), goldMetalMat);
      tie.position.set(side * 0.17, 0.09, -0.07);
      tie.rotation.y = side * 0.7;

      // Primary sculpted cascading twin-tail + inner highlight ribbon
      addHairLock(
        hairSwayPivot,
        [
          [side * 0.175, 0.09, -0.075],
          [side * 0.27, 0.02, -0.12],
          [side * 0.30, -0.22, -0.16],
          [side * 0.26, -0.52, -0.15],
          [side * 0.22, -0.68, -0.12],
        ],
        0.072,
        0.036,
        false,
        14,
      );
      addHairLock(
        hairSwayPivot,
        [
          [side * 0.18, 0.08, -0.07],
          [side * 0.25, -0.02, -0.14],
          [side * 0.27, -0.26, -0.2],
          [side * 0.24, -0.56, -0.19],
        ],
        0.045,
        0.024,
        true,
        12,
      );
    });
  } else if (appearance.hairStyle === 'ponytail') {
    const tie = addMesh(headGroup, new THREE.TorusGeometry(0.042, 0.013, 8, 16), goldMetalMat);
    tie.position.set(0, 0.11, -0.175);
    tie.rotation.x = 0.25;

    for (let i = -1; i <= 1; i++) {
      addHairLock(
        hairSwayPivot,
        [
          [0, 0.11, -0.175],
          [i * 0.06, 0.12, -0.26],
          [i * 0.095, -0.08, -0.32],
          [i * 0.075, -0.36, -0.30],
          [i * 0.04, -0.58, -0.26],
        ],
        0.062,
        0.032,
        i === 0,
        14,
      );
    }
  } else if (appearance.hairStyle === 'bob') {
    for (let i = -3; i <= 3; i++) {
      const f = i / 3;
      const x0 = f * 0.14;
      const z0 = -Math.sqrt(Math.max(0.02, 1 - f * f * 0.72)) * 0.155;
      addHairLock(
        hairSwayPivot,
        [
          [x0 * 0.8, 0.12, z0 * 0.8],
          [x0 * 1.15, -0.02, z0 * 1.12],
          [x0 * 1.05, -0.16, z0 * 1.04],
          [x0 * 0.82, -0.23, z0 * 0.88],
        ],
        0.062,
        0.026,
        Math.abs(i) === 2,
        10,
      );
    }
  } else {
    // Heroic swept crest
    addHairLock(
      headGroup,
      [
        [0, 0.18, 0.06],
        [0, 0.28, 0.01],
        [0, 0.26, -0.12],
        [0, 0.14, -0.22],
      ],
      0.056,
      0.028,
      true,
      11,
    );
    for (let i = -2; i <= 2; i++) {
      addHairLock(
        hairSwayPivot,
        [
          [i * 0.065, 0.13, -0.08],
          [i * 0.095, 0.02, -0.19],
          [i * 0.085, -0.16, -0.24],
          [i * 0.06, -0.34, -0.21],
        ],
        0.056,
        0.026,
        i === 0,
        11,
      );
    }
  }

  // --- ACCESSORIES (Curved Draped Cape, Luminous Sculpted Wings, Halo, Scarf, Nekomimi) ---
  const accessoryPivot = new THREE.Group();
  accessoryPivot.position.set(0, 1.49, -0.12);
  bodyGroup.add(accessoryPivot);

  if (appearance.accessory === 'wings') {
    const wingMat = new THREE.MeshPhysicalMaterial({
      color: appearance.auraColor,
      emissive: new THREE.Color(appearance.auraColor),
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.3,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
    });
    disposables.push(wingMat);
    [-1, 1].forEach((side) => {
      for (let f = 0; f < 4; f++) {
        const featherGeo = createCurvedHairLockGeometry(
          [
            new THREE.Vector3(side * 0.05, 0.08 - f * 0.07, -0.02),
            new THREE.Vector3(side * (0.34 - f * 0.04), 0.22 - f * 0.12, -0.1),
            new THREE.Vector3(side * (0.64 - f * 0.1), 0.14 - f * 0.18, -0.18),
          ],
          0.052 - f * 0.006,
          0.014,
          9,
        );
        addMesh(accessoryPivot, featherGeo, wingMat);
      }
    });
  } else if (appearance.accessory === 'cape') {
    const capeGeo = createCurvedClothPanelGeometry(0.36, 0.62, 0.98, 0.22, 5);
    addMesh(accessoryPivot, capeGeo, secondaryClothMat, true);

    // Metallic shoulder clasps securing the cape
    [-1, 1].forEach((side) => {
      const clasp = addMesh(accessoryPivot, new THREE.SphereGeometry(0.028, 10, 8), goldMetalMat);
      clasp.position.set(side * 0.16, 0.0, 0.01);
    });
    // Glowing central Resonance ribbon inlay along cape spine
    const stripeGeo = createCurvedClothPanelGeometry(0.055, 0.085, 0.9, 0.2, 1);
    const stripe = addMesh(accessoryPivot, stripeGeo, tacetCoreMat);
    stripe.position.set(0, -0.02, -0.008);
  } else if (appearance.accessory === 'halo') {
    const halo = addMesh(headGroup, new THREE.TorusGeometry(0.19, 0.014, 10, 32), tacetCoreMat);
    halo.rotation.x = Math.PI / 2 - 0.12;
    halo.position.set(0, 0.27, -0.05);
    const haloOuter = addMesh(headGroup, new THREE.TorusGeometry(0.23, 0.006, 8, 32), goldMetalMat);
    haloOuter.rotation.x = Math.PI / 2 - 0.12;
    haloOuter.position.set(0, 0.27, -0.05);
  } else if (appearance.accessory === 'scarf') {
    const scarfNeck = addMesh(bodyGroup, new THREE.TorusGeometry(0.115, 0.036, 10, 22), secondaryClothMat);
    scarfNeck.rotation.x = Math.PI / 2;
    scarfNeck.position.set(0, 1.54, 0.01);
    const scarfTail = addMesh(accessoryPivot, createCurvedClothPanelGeometry(0.12, 0.16, 0.72, 0.2, 2), secondaryClothMat);
    scarfTail.position.set(0.08, 0.02, -0.03);
    scarfTail.rotation.z = -0.16;
  } else if (appearance.accessory === 'nekomimi') {
    [-1, 1].forEach((side) => {
      const ear = addMesh(headGroup, new THREE.ConeGeometry(0.052, 0.135, 8), hairMat);
      ear.scale.set(0.9, 1, 0.62);
      ear.position.set(side * 0.115, 0.205, 0.01);
      ear.rotation.z = side * -0.28;
      const inner = addMesh(headGroup, new THREE.ConeGeometry(0.028, 0.08, 8), hairHighlightMat);
      inner.scale.set(0.85, 1, 0.45);
      inner.position.set(side * 0.115, 0.198, 0.034);
      inner.rotation.z = side * -0.28;
    });
  }

  // --- ANATOMICALLY SCULPTED ARTICULATED ARMS (Deltoid -> Upper Arm -> Elbow -> Forearm -> Sculpted Hand) ---
  const buildArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.215, 1.46, 0);
    bodyGroup.add(arm);

    // Smooth deltoid shoulder cap
    const deltoid = addMesh(arm, new THREE.SphereGeometry(0.058, 12, 10), primaryClothMat);
    deltoid.scale.set(0.95, 1.05, 0.92);

    // Sculpted upper arm sleeve
    const upperGeo = createLatheLimbGeometry([
      [0.044, -0.29],
      [0.05, -0.16],
      [0.056, -0.02],
    ], 12);
    addMesh(arm, upperGeo, primaryClothMat, true);

    // Articulated Elbow Joint Pivot
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.29, 0);
    arm.add(elbow);

    addMesh(elbow, new THREE.SphereGeometry(0.043, 10, 10), bodySkinMat);

    // Sculpted forearm
    const foreGeo = createLatheLimbGeometry([
      [0.034, -0.27],
      [0.044, -0.11],
      [0.043, 0.0],
    ], 12);
    addMesh(elbow, foreGeo, bodySkinMat, true);

    // Layered metallic wrist bracer / gauntlet cuff
    const bracerGeo = createLatheLimbGeometry([
      [0.04, -0.265],
      [0.046, -0.18],
      [0.048, -0.135],
    ], 12);
    addMesh(elbow, bracerGeo, darkSteelMat);
    const cuffTrim = addMesh(elbow, new THREE.TorusGeometry(0.047, 0.007, 8, 16), goldMetalMat);
    cuffTrim.rotation.x = Math.PI / 2;
    cuffTrim.position.set(0, -0.14, 0);

    // Sculpted hand with thumb & fingers
    buildSculptedHand(elbow, side, darkLeatherMat, bodySkinMat, goldMetalMat, disposables);

    return { arm, elbow };
  };

  const leftArmBuilt = buildArm(-1);
  const rightArmBuilt = buildArm(1);
  const leftArm = leftArmBuilt.arm;
  const rightArm = rightArmBuilt.arm;
  const leftElbow = leftArmBuilt.elbow;
  const rightElbow = rightArmBuilt.elbow;

  // --- DETAILED SCULPTED RESONATOR WEAPONS (Attached cleanly to Right Hand) ---
  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0, -0.32, 0.025);
  rightElbow.add(weaponPivot);

  const bladeGlowMat = new THREE.MeshPhysicalMaterial({
    color: appearance.auraColor,
    emissive: new THREE.Color(appearance.auraColor),
    emissiveIntensity: 0.62,
    roughness: 0.14,
    metalness: 0.85,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.4,
  });
  disposables.push(bladeGlowMat);

  if (classId === 'bladeweaver') {
    // Sleek Curved Resonance Tachi / Katana
    const grip = addMesh(weaponPivot, new THREE.CylinderGeometry(0.017, 0.019, 0.34, 10), darkLeatherMat);
    grip.rotation.x = Math.PI / 2;
    const pommel = addMesh(weaponPivot, new THREE.SphereGeometry(0.024, 10, 8), goldMetalMat);
    pommel.position.z = -0.175;
    const tsuba = addMesh(weaponPivot, new THREE.TorusGeometry(0.072, 0.013, 8, 20), goldMetalMat);
    tsuba.position.z = 0.17;

    // Tapered katana blade with dark steel spine & glowing cutting edge
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, -0.018);
    bladeShape.lineTo(1.38, -0.012);
    bladeShape.lineTo(1.52, 0.022);
    bladeShape.lineTo(1.32, 0.032);
    bladeShape.lineTo(0, 0.024);
    bladeShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    bladeGeo.rotateY(-Math.PI / 2);
    bladeGeo.translate(0.007, 0.004, 0.18);
    addMesh(weaponPivot, bladeGeo, darkSteelMat, true);

    // Luminous energy fuller edge running along the katana
    const edgeGeo = new THREE.BoxGeometry(0.008, 0.014, 1.38);
    const edge = addMesh(weaponPivot, edgeGeo, bladeGlowMat);
    edge.position.set(0, -0.014, 0.89);
  } else if (classId === 'arcanist') {
    // Orbital Resonance Rectifier Staff
    const pole = addMesh(weaponPivot, new THREE.CylinderGeometry(0.016, 0.022, 1.72, 12), darkSteelMat);
    pole.rotation.x = Math.PI / 2;
    pole.position.z = 0.52;
    const collarRing = addMesh(weaponPivot, new THREE.TorusGeometry(0.055, 0.012, 8, 16), goldMetalMat);
    collarRing.position.z = 1.24;
    const outerHalo = addMesh(weaponPivot, new THREE.TorusGeometry(0.21, 0.016, 10, 28), goldMetalMat);
    outerHalo.position.z = 1.46;
    const innerHalo = addMesh(weaponPivot, new THREE.TorusGeometry(0.135, 0.01, 8, 22), tacetCoreMat);
    innerHalo.rotation.y = Math.PI / 3;
    innerHalo.position.z = 1.46;
    const crystal = addMesh(weaponPivot, new THREE.OctahedronGeometry(0.095, 0), bladeGlowMat);
    crystal.scale.set(0.85, 1.35, 0.85);
    crystal.position.z = 1.46;
  } else if (classId === 'valkyrie') {
    // Winged Resonance Halberd / Lance
    const shaft = addMesh(weaponPivot, new THREE.CylinderGeometry(0.018, 0.02, 2.02, 12), darkSteelMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.58;
    const collar = addMesh(weaponPivot, new THREE.ConeGeometry(0.095, 0.22, 10), goldMetalMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = 1.56;
    const spearTip = addMesh(weaponPivot, new THREE.ConeGeometry(0.068, 0.56, 6), bladeGlowMat);
    spearTip.rotation.x = Math.PI / 2;
    spearTip.position.z = 1.88;
    [-1, 1].forEach((side) => {
      const wing = addMesh(weaponPivot, new THREE.BoxGeometry(0.018, 0.16, 0.28), goldMetalMat);
      wing.position.set(side * 0.08, 0, 1.6);
      wing.rotation.y = side * 0.32;
    });
  } else {
    // Twin Curved Resonance Tactical Blades
    const buildDagger = (parent: THREE.Object3D) => {
      const grip = addMesh(parent, new THREE.CylinderGeometry(0.015, 0.016, 0.22, 8), darkLeatherMat);
      grip.rotation.x = Math.PI / 2;
      const guard = addMesh(parent, new THREE.BoxGeometry(0.08, 0.018, 0.025), goldMetalMat);
      guard.position.z = 0.12;
      const blade = addMesh(parent, new THREE.ConeGeometry(0.032, 0.72, 4), bladeGlowMat);
      blade.scale.set(0.45, 1, 1.2);
      blade.rotation.x = Math.PI / 2;
      blade.position.z = 0.48;
    };
    buildDagger(weaponPivot);
    const leftDaggerPivot = new THREE.Group();
    leftDaggerPivot.position.set(0, -0.32, 0.025);
    leftElbow.add(leftDaggerPivot);
    buildDagger(leftDaggerPivot);
  }

  // --- DEPLOYABLE 3D AETHER GLIDER WINGS ---
  const gliderWings = new THREE.Group();
  gliderWings.position.set(0, 1.38, -0.18);
  gliderWings.visible = false;
  const gliderMat = new THREE.MeshBasicMaterial({
    color: appearance.auraColor,
    transparent: true,
    opacity: 0.76,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const gliderTrimMat = new THREE.MeshBasicMaterial({ color: '#fde047' });
  const gliderWingGeo = new THREE.BoxGeometry(1.32, 0.42, 0.03);
  const gliderFeatherGeo = new THREE.BoxGeometry(1.04, 0.12, 0.036);
  disposables.push(gliderMat, gliderTrimMat, gliderWingGeo, gliderFeatherGeo);
  [-1, 1].forEach((side) => {
    const panel = new THREE.Mesh(gliderWingGeo, gliderMat);
    panel.position.set(side * 0.74, 0.12, -0.14);
    panel.rotation.set(0.32, side * -0.24, side * 0.24);
    const feather = new THREE.Mesh(gliderFeatherGeo, gliderTrimMat);
    feather.position.set(side * 0.7, 0.36, -0.12);
    feather.rotation.set(0.32, side * -0.24, side * 0.3);
    gliderWings.add(panel, feather);
  });
  bodyGroup.add(gliderWings);

  bodyGroup.scale.set(appearance.buildScale, appearance.heightScale, appearance.buildScale);

  return {
    root,
    bodyGroup,
    headGroup,
    leftArm,
    rightArm,
    leftElbow,
    rightElbow,
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    hairSwayPivot,
    weaponPivot,
    accessoryPivot,
    gliderWings,
    auraRing,
    weaponGlowMat: bladeGlowMat,
    hitFlashMaterials,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

export interface EchoPhantomRig {
  root: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  wireMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function buildEchoPhantomMesh(echoId: 'wolf' | 'sentinel' | 'golem' | 'boss', colorHex: string): EchoPhantomRig {
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const coreMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
  });
  const wireMat = new THREE.MeshBasicMaterial({
    color: '#e0f2fe',
    transparent: true,
    opacity: 0.88,
    wireframe: true,
    depthWrite: false,
  });
  disposables.push(coreMat, wireMat);

  const addPart = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    disposables.push(geo);
    const m = new THREE.Mesh(geo, coreMat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    const w = new THREE.Mesh(geo, wireMat);
    w.scale.setScalar(1.03);
    m.add(w);
    root.add(m);
    return m;
  };

  if (echoId === 'wolf') {
    addPart(new THREE.BoxGeometry(0.95, 0.7, 1.85), 0, 1.15, 0);
    addPart(new THREE.ConeGeometry(0.42, 0.82, 6), 0, 1.48, 1.15, Math.PI / 2);
    [-1, 1].forEach((s) => {
      addPart(new THREE.ConeGeometry(0.14, 0.42, 5), s * 0.25, 1.85, 0.9);
      addPart(new THREE.CylinderGeometry(0.12, 0.08, 0.9, 6), s * 0.36, 0.55, 0.58);
      addPart(new THREE.CylinderGeometry(0.12, 0.08, 0.9, 6), s * 0.36, 0.55, -0.58);
    });
    addPart(new THREE.ConeGeometry(0.22, 1.1, 6), 0, 1.45, -1.25, -Math.PI / 3);
  } else if (echoId === 'sentinel') {
    addPart(new THREE.OctahedronGeometry(0.9, 0), 0, 1.9, 0);
    addPart(new THREE.TorusGeometry(1.35, 0.09, 8, 22), 0, 1.9, 0, Math.PI / 2.5);
    addPart(new THREE.TorusGeometry(1.1, 0.07, 8, 20), 0, 1.9, 0, -Math.PI / 3, 0.4);
  } else if (echoId === 'golem') {
    addPart(new THREE.DodecahedronGeometry(1.15, 0), 0, 1.8, 0);
    [-1, 1].forEach((s) => {
      addPart(new THREE.BoxGeometry(0.65, 1.55, 0.65), s * 1.45, 1.55, 0.35, -0.35);
      addPart(new THREE.BoxGeometry(0.55, 1.0, 0.55), s * 0.55, 0.55, 0);
    });
  } else {
    // Wyrm Ignis Echo Phantom
    addPart(new THREE.ConeGeometry(1.1, 3.2, 8), 0, 2.2, 0, Math.PI / 2);
    addPart(new THREE.OctahedronGeometry(0.85, 0), 0, 2.45, 1.85);
    [-1, 1].forEach((s) => {
      addPart(new THREE.BoxGeometry(2.8, 0.14, 1.35), s * 1.9, 2.55, -0.2, 0.15, s * -0.25, s * 0.3);
    });
  }

  return {
    root,
    coreMat,
    wireMat,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
