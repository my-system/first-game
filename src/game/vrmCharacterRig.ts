import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  MToonMaterial,
  VRM,
  VRMExpressionPresetName,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from '@pixiv/three-vrm';
import type { CharacterAppearance, ClassId } from '../types/game';
import {
  buildClassWeaponSet,
  buildVrmAccessory,
  type VrmAccessoryHandle,
  type WeaponSetHandle,
} from './classWeaponFactory';
import { loadFbxSafe } from './glbAssetLoader';
import type {
  CharacterAnimState,
  ExtendedCharacterMotion,
  GlbCharacterController,
} from './glbCharacterRig';
import {
  applyJobCombatChoreography,
  type HumanoidChoreographyTargets,
} from './jobCombatChoreography';
import {
  appendCacheBustIfNeeded,
  getAssetLoaderMode,
  recordAssetFetch,
  setActivePlayerRigDiagnostic,
} from './assetLoaderDiagnostics';

export interface VrmMocapClipSet {
  standIdle?: THREE.Group | null;
  combatIdle?: THREE.Group | null;
  run?: THREE.Group | null;
  attack?: THREE.Group | null;
  dash?: THREE.Group | null;
  skill?: THREE.Group | null;
  jump?: THREE.Group | null;
}

export interface AttachVrmOptions {
  vrmUrl: string;
  mocapClips: VrmMocapClipSet;
  swordGltf?: GLTF | null;
  onApplySwordTint?: (sword: THREE.Object3D) => void;
  classId?: ClassId;
  appearance?: CharacterAppearance;
}

export interface VrmNpcHandle {
  update: (dt: number) => void;
  dispose: () => void;
}

type AppearanceWithVrmTint = CharacterAppearance & { vrmTintEnabled?: boolean };

const TARGET_VRM_HEIGHT = 1.72;

const CLASS_ACTION_PACE: Record<ClassId, number> = {
  shadowblade: 1.95,
  bladeweaver: 1.55,
  valkyrie: 1.32,
  arcanist: 1.28,
};

const vrmBufferCache = new Map<string, Promise<ArrayBuffer | null>>();

const MIXAMO_VRM_RIG_MAP: Record<string, VRMHumanBoneName> = {
  hips: 'hips',
  spine: 'spine',
  spine1: 'chest',
  spine2: 'upperChest',
  neck: 'neck',
  head: 'head',
  leftshoulder: 'leftShoulder',
  leftarm: 'leftUpperArm',
  leftforearm: 'leftLowerArm',
  lefthand: 'leftHand',
  lefthandthumb1: 'leftThumbMetacarpal',
  lefthandthumb2: 'leftThumbProximal',
  lefthandthumb3: 'leftThumbDistal',
  lefthandindex1: 'leftIndexProximal',
  lefthandindex2: 'leftIndexIntermediate',
  lefthandindex3: 'leftIndexDistal',
  lefthandmiddle1: 'leftMiddleProximal',
  lefthandmiddle2: 'leftMiddleIntermediate',
  lefthandmiddle3: 'leftMiddleDistal',
  lefthandring1: 'leftRingProximal',
  lefthandring2: 'leftRingIntermediate',
  lefthandring3: 'leftRingDistal',
  lefthandpinky1: 'leftLittleProximal',
  lefthandpinky2: 'leftLittleIntermediate',
  lefthandpinky3: 'leftLittleDistal',
  rightshoulder: 'rightShoulder',
  rightarm: 'rightUpperArm',
  rightforearm: 'rightLowerArm',
  righthand: 'rightHand',
  righthandthumb1: 'rightThumbMetacarpal',
  righthandthumb2: 'rightThumbProximal',
  righthandthumb3: 'rightThumbDistal',
  righthandindex1: 'rightIndexProximal',
  righthandindex2: 'rightIndexIntermediate',
  righthandindex3: 'rightIndexDistal',
  righthandmiddle1: 'rightMiddleProximal',
  righthandmiddle2: 'rightMiddleIntermediate',
  righthandmiddle3: 'rightMiddleDistal',
  righthandring1: 'rightRingProximal',
  righthandring2: 'rightRingIntermediate',
  righthandring3: 'rightRingDistal',
  righthandpinky1: 'rightLittleProximal',
  righthandpinky2: 'rightLittleIntermediate',
  righthandpinky3: 'rightLittleDistal',
  leftupleg: 'leftUpperLeg',
  leftleg: 'leftLowerLeg',
  leftfoot: 'leftFoot',
  lefttoebase: 'leftToes',
  rightupleg: 'rightUpperLeg',
  rightleg: 'rightLowerLeg',
  rightfoot: 'rightFoot',
  righttoebase: 'rightToes',
};

function normalizeMixamoBoneName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^mixamorig\d*:?_?/, '')
    .replace(/[^a-z0-9]/g, '');
}

function findMixamoBoneByNorm(root: THREE.Object3D, candidates: string[]): THREE.Object3D | null {
  const byNorm = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    const norm = normalizeMixamoBoneName(obj.name);
    if (norm && !byNorm.has(norm)) {
      byNorm.set(norm, obj);
    }
  });
  for (const cand of candidates) {
    const found = byNorm.get(cand);
    if (found) return found;
  }
  return null;
}

export const MAX_CUSTOM_VRM_BYTES = 50 * 1024 * 1024;

export function hasValidGlbMagicHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46;
}

export async function validateCustomVrmFile(
  file: File,
): Promise<{ valid: true } | { valid: false; reason: string }> {
  if (!file.name.toLowerCase().endsWith('.vrm')) {
    return { valid: false, reason: 'File harus berekstensi .vrm.' };
  }
  if (file.size <= 0 || file.size > MAX_CUSTOM_VRM_BYTES) {
    return { valid: false, reason: 'Ukuran file .vrm harus antara 1 B hingga 50 MB.' };
  }
  try {
    const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (!hasValidGlbMagicHeader(header)) {
      return { valid: false, reason: 'File .vrm bukan format biner glTF/VRM yang valid.' };
    }
  } catch {
    return { valid: false, reason: 'Gagal membaca header file .vrm.' };
  }
  return { valid: true };
}

const GITHUB_RAW_PUBLIC_BASE = 'https://raw.githubusercontent.com/my-system/first-game/main/public';

interface VrmBufferResult {
  buffer: ArrayBuffer;
  source: 'local' | 'github_cdn' | 'custom_blob';
  sourceUrl: string;
  durationMs: number;
}

const vrmFetchMetaCache = new Map<string, Omit<VrmBufferResult, 'buffer'>>();

export function clearVrmBufferCache(): void {
  vrmBufferCache.clear();
  vrmFetchMetaCache.clear();
}

interface SingleFetchAttempt {
  buffer: ArrayBuffer | null;
  httpStatus: number | null;
  error: string;
  durationMs: number;
}

async function tryFetchValidVrmBytes(
  candidateUrl: string,
  isBlobUrl: boolean,
): Promise<SingleFetchAttempt> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const fetchUrl = isBlobUrl ? candidateUrl : appendCacheBustIfNeeded(candidateUrl);
  try {
    const res = await fetch(fetchUrl, isBlobUrl ? undefined : { cache: 'no-store' });
    const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    if (!res.ok) {
      return {
        buffer: null,
        httpStatus: res.status,
        error: `HTTP ${res.status} ${res.statusText || ''}`.trim(),
        durationMs: dt,
      };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!isBlobUrl && contentType.includes('text/html')) {
      return {
        buffer: null,
        httpStatus: res.status,
        error: 'Server mengembalikan HTML fallback (file .vrm tidak tersedia)',
        durationMs: dt,
      };
    }
    const buf = await res.arrayBuffer();
    const dtDone = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    if (buf.byteLength === 0 || buf.byteLength > MAX_CUSTOM_VRM_BYTES) {
      return {
        buffer: null,
        httpStatus: res.status,
        error: `Ukuran file tidak valid (${buf.byteLength} B)`,
        durationMs: dtDone,
      };
    }
    if (!hasValidGlbMagicHeader(new Uint8Array(buf, 0, 4))) {
      return {
        buffer: null,
        httpStatus: res.status,
        error: 'Header biner bukan glTF/VRM valid (mungkin HTML/korup)',
        durationMs: dtDone,
      };
    }
    return { buffer: buf, httpStatus: res.status, error: '', durationMs: dtDone };
  } catch (err) {
    const dt = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    const msg = err instanceof Error ? err.message : String(err);
    return { buffer: null, httpStatus: null, error: msg || 'Network/CORS error', durationMs: dt };
  }
}

async function fetchVrmBuffer(url: string): Promise<ArrayBuffer | null> {
  const mode = getAssetLoaderMode();
  if (mode === 'fallback') {
    recordAssetFetch(url, 'vrm', {
      status: 'skipped_fallback',
      localError: 'Mode paksa fallback 3D aktif',
      cdnError: '',
    });
    return null;
  }

  const isBlobUrl = url.startsWith('blob:');
  if (!isBlobUrl) {
    const cached = vrmBufferCache.get(url);
    if (cached) return cached;
  }

  recordAssetFetch(url, 'vrm', {
    status: 'loading',
    sourceUrl: url,
    localHttpStatus: null,
    localError: '',
    cdnHttpStatus: null,
    cdnError: '',
  });

  const promise = (async () => {
    const canTryCdn = !isBlobUrl && url.startsWith('/') && !url.startsWith('//');
    const cdnUrl = `${GITHUB_RAW_PUBLIC_BASE}${url}`;

    if (mode !== 'cdn' || !canTryCdn) {
      const primary = await tryFetchValidVrmBytes(url, isBlobUrl);
      if (primary.buffer) {
        const src = isBlobUrl ? 'custom_blob' : 'local';
        vrmFetchMetaCache.set(url, {
          source: src,
          sourceUrl: url,
          durationMs: primary.durationMs,
        });
        recordAssetFetch(url, 'vrm', {
          status: isBlobUrl ? 'ok_blob' : 'ok_local',
          sourceUrl: url,
          localHttpStatus: primary.httpStatus,
          localError: '',
          sizeBytes: primary.buffer.byteLength,
          durationMs: primary.durationMs,
        });
        return primary.buffer;
      }

      recordAssetFetch(url, 'vrm', {
        status: canTryCdn ? 'loading' : 'error',
        localHttpStatus: primary.httpStatus,
        localError: primary.error,
        durationMs: primary.durationMs,
      });

      if (!canTryCdn) {
        return null;
      }
    } else {
      recordAssetFetch(url, 'vrm', {
        status: 'loading',
        localError: 'Dilewati (mode Paksa CDN GitHub)',
      });
    }

    // Fallback (or forced mode) to GitHub Raw CDN for built-in /models/*.vrm assets
    const cdnAttempt = await tryFetchValidVrmBytes(cdnUrl, false);
    if (cdnAttempt.buffer) {
      vrmFetchMetaCache.set(url, {
        source: 'github_cdn',
        sourceUrl: cdnUrl,
        durationMs: cdnAttempt.durationMs,
      });
      recordAssetFetch(url, 'vrm', {
        status: 'ok_cdn',
        sourceUrl: cdnUrl,
        cdnHttpStatus: cdnAttempt.httpStatus,
        cdnError: '',
        sizeBytes: cdnAttempt.buffer.byteLength,
        durationMs: cdnAttempt.durationMs,
      });
      return cdnAttempt.buffer;
    }

    recordAssetFetch(url, 'vrm', {
      status: 'error',
      sourceUrl: cdnUrl,
      cdnHttpStatus: cdnAttempt.httpStatus,
      cdnError: cdnAttempt.error || 'Gagal mengunduh VRM dari GitHub Raw CDN',
      durationMs: cdnAttempt.durationMs,
    });
    return null;
  })();

  if (!isBlobUrl) {
    vrmBufferCache.set(url, promise);
  }
  return promise;
}

async function loadFreshVrmInstance(
  url: string,
): Promise<{ vrm: VRM; sizeBytes: number; source: 'local' | 'github_cdn' | 'custom_blob'; loadMs: number } | null> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const buffer = await fetchVrmBuffer(url);
  if (!buffer) return null;

  try {
    const manager = new THREE.LoadingManager();
    if (url.startsWith('blob:')) {
      manager.setURLModifier((resourceUrl) => {
        const trimmed = resourceUrl.trim();
        if (
          trimmed.startsWith('blob:') ||
          /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)
        ) {
          return resourceUrl;
        }
        // Block external network or relative URI fetches referenced by user-uploaded .vrm files
        return 'data:application/octet-stream;base64,';
      });
    }
    const loader = new GLTFLoader(manager);
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.parseAsync(buffer.slice(0), '');
    const vrm = gltf.userData?.vrm as VRM | undefined;
    if (!vrm) {
      recordAssetFetch(url, 'vrm', {
        status: 'error',
        cdnError: 'Parse berhasil tetapi ekstensi VRM tidak ditemukan di glTF',
      });
      return null;
    }
    const meta = vrmFetchMetaCache.get(url);
    const loadMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    return {
      vrm,
      sizeBytes: buffer.byteLength,
      source: meta?.source ?? (url.startsWith('blob:') ? 'custom_blob' : 'local'),
      loadMs: meta?.durationMs ?? loadMs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    recordAssetFetch(url, 'vrm', {
      status: 'error',
      cdnError: `Parse VRM error: ${msg}`,
    });
    return null;
  }
}

const _restRotInv = new THREE.Quaternion();
const _parentRestWorldRot = new THREE.Quaternion();
const _quatTmp = new THREE.Quaternion();

/**
 * Retargets a cached Mixamo FBX animation onto a VRM's normalized humanoid bones
 * without mutating the source FBX clip's track buffers.
 */
function retargetMixamoFbxToVrm(
  fbxAsset: THREE.Group | null | undefined,
  vrm: VRM,
  clipName: string,
): THREE.AnimationClip | null {
  if (!fbxAsset || !fbxAsset.animations || fbxAsset.animations.length === 0) {
    return null;
  }

  const srcClip =
    THREE.AnimationClip.findByName(fbxAsset.animations, 'mixamo.com') ?? fbxAsset.animations[0];
  if (!srcClip) return null;

  fbxAsset.updateMatrixWorld(true);

  const mixamoHips =
    fbxAsset.getObjectByName('mixamorigHips') ?? findMixamoBoneByNorm(fbxAsset, ['hips']);
  const motionHipsHeight = mixamoHips ? mixamoHips.position.y : 100;
  const vrmHipsHeight = vrm.humanoid.normalizedRestPose.hips?.position?.[1] ?? 0.95;
  const hipsPositionScale = vrmHipsHeight / Math.max(Math.abs(motionHipsHeight), 0.01);
  const isVrm0 = vrm.meta?.metaVersion === '0';

  const tracks: THREE.KeyframeTrack[] = [];

  for (const track of srcClip.tracks) {
    const dotIndex = track.name.lastIndexOf('.');
    if (dotIndex <= 0) continue;

    const mixamoRigName = track.name.slice(0, dotIndex);
    const propertyName = track.name.slice(dotIndex + 1);
    const normName = normalizeMixamoBoneName(mixamoRigName);
    const vrmBoneName = MIXAMO_VRM_RIG_MAP[normName];
    if (!vrmBoneName) continue;

    const vrmNode = vrm.humanoid.getNormalizedBoneNode(vrmBoneName);
    const mixamoRigNode =
      fbxAsset.getObjectByName(mixamoRigName) ?? findMixamoBoneByNorm(fbxAsset, [normName]);
    if (!vrmNode || !mixamoRigNode || !mixamoRigNode.parent) continue;

    mixamoRigNode.getWorldQuaternion(_restRotInv).invert();
    mixamoRigNode.parent.getWorldQuaternion(_parentRestWorldRot);

    if (track instanceof THREE.QuaternionKeyframeTrack && propertyName === 'quaternion') {
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 4) {
        _quatTmp.fromArray(track.values, i);
        _quatTmp.premultiply(_parentRestWorldRot).multiply(_restRotInv);
        if (isVrm0) {
          values[i] = -_quatTmp.x;
          values[i + 1] = _quatTmp.y;
          values[i + 2] = -_quatTmp.z;
          values[i + 3] = _quatTmp.w;
        } else {
          values[i] = _quatTmp.x;
          values[i + 1] = _quatTmp.y;
          values[i + 2] = _quatTmp.z;
          values[i + 3] = _quatTmp.w;
        }
      }
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${vrmNode.name}.${propertyName}`,
          track.times.slice(),
          values,
        ),
      );
    } else if (
      track instanceof THREE.VectorKeyframeTrack &&
      propertyName === 'position' &&
      vrmBoneName === 'hips'
    ) {
      const values = new Float32Array(track.values.length);
      for (let i = 0; i < track.values.length; i += 3) {
        const dy = Math.max(
          -0.22,
          Math.min(0.22, (track.values[i + 1] - motionHipsHeight) * hipsPositionScale),
        );
        // Zero out XZ root motion so the player stays centered on the collision capsule
        values[i] = 0;
        values[i + 1] = vrmHipsHeight + dy;
        values[i + 2] = 0;
      }
      tracks.push(
        new THREE.VectorKeyframeTrack(
          `${vrmNode.name}.${propertyName}`,
          track.times.slice(),
          values,
        ),
      );
    }
  }

  return tracks.length > 0 ? new THREE.AnimationClip(clipName, srcClip.duration, tracks) : null;
}

type VrmMaterialCategory = 'hair' | 'eye' | 'primary' | 'secondary';

interface CachedVrmMaterial {
  material: THREE.Material;
  category: VrmMaterialCategory;
  isHighlightHair: boolean;
  isEyelash: boolean;
  origColor: THREE.Color;
  origShadeColor: THREE.Color | null;
  origRimColor: THREE.Color | null;
}

function classifyVrmMaterial(
  matNameRaw: string,
  meshNameRaw: string,
): { category: VrmMaterialCategory; isHighlightHair: boolean; isEyelash: boolean } | null {
  const matName = matNameRaw.toLowerCase();
  const meshName = meshNameRaw.toLowerCase();

  // Check explicit facial/skin exclusions first so sclera, highlights, brows, and skin stay untouched
  if (
    /eyewhite|eye_?white|sclera|eyehighlight|eye_?highlight|eyeline|eye_?line|eyeextra|cornea|tear|mouth|teeth|tongue|brow|skin/.test(
      matName,
    )
  ) {
    return null;
  }

  if (/hair/.test(matName)) {
    return {
      category: 'hair',
      isHighlightHair: /highlight|_0[23]$|_0[23]_/.test(matName),
      isEyelash: false,
    };
  }

  if (/iris|eyelash|eye/.test(matName)) {
    return {
      category: 'eye',
      isHighlightHair: false,
      isEyelash: /eyelash/.test(matName),
    };
  }

  if (/face|body/.test(matName)) {
    return null;
  }

  // Check bottoms/shoes/ribbons/ties before general "cloth" token
  if (/bottom|skirt|pants|trouser|short|shoe|boot|ribbon|tie|sock|stocking/.test(matName)) {
    return { category: 'secondary', isHighlightHair: false, isEyelash: false };
  }

  if (/top|cloth|coat|shirt|vest|onepiece|jacket|dress|tops|accessory|cape|armor|hood|robe/.test(matName)) {
    return { category: 'primary', isHighlightHair: false, isEyelash: false };
  }

  // Fallback to mesh name only when material name has no clear classification
  if (/hair/.test(meshName)) {
    return { category: 'hair', isHighlightHair: false, isEyelash: false };
  }
  if (/bottom|skirt|pants|shoe/.test(meshName)) {
    return { category: 'secondary', isHighlightHair: false, isEyelash: false };
  }
  if (/top|cloth|coat|shirt|vest|onepiece|jacket|dress|accessory/.test(meshName)) {
    return { category: 'primary', isHighlightHair: false, isEyelash: false };
  }

  return null;
}

function getMaterialLitColor(mat: THREE.Material): THREE.Color | null {
  if (mat instanceof MToonMaterial || ('isMToonMaterial' in mat && (mat as { isMToonMaterial?: boolean }).isMToonMaterial)) {
    const mtoon = mat as MToonMaterial;
    return mtoon.color ?? mtoon.uniforms?.litFactor?.value ?? null;
  }
  if ('color' in mat && (mat as { color?: unknown }).color instanceof THREE.Color) {
    return (mat as { color: THREE.Color }).color;
  }
  return null;
}

function getMaterialShadeColor(mat: THREE.Material): THREE.Color | null {
  if (
    'shadeColorFactor' in mat &&
    (mat as { shadeColorFactor?: unknown }).shadeColorFactor instanceof THREE.Color
  ) {
    return (mat as { shadeColorFactor: THREE.Color }).shadeColorFactor;
  }
  const uniforms = (mat as { uniforms?: Record<string, THREE.IUniform<unknown>> }).uniforms;
  if (uniforms?.shadeColorFactor?.value instanceof THREE.Color) {
    return uniforms.shadeColorFactor.value;
  }
  return null;
}

function getMaterialRimColor(mat: THREE.Material): THREE.Color | null {
  if (
    'parametricRimColorFactor' in mat &&
    (mat as { parametricRimColorFactor?: unknown }).parametricRimColorFactor instanceof THREE.Color
  ) {
    return (mat as { parametricRimColorFactor: THREE.Color }).parametricRimColorFactor;
  }
  if (
    'rimColorFactor' in mat &&
    (mat as { rimColorFactor?: unknown }).rimColorFactor instanceof THREE.Color
  ) {
    return (mat as { rimColorFactor: THREE.Color }).rimColorFactor;
  }
  const uniforms = (mat as { uniforms?: Record<string, THREE.IUniform<unknown>> }).uniforms;
  if (uniforms?.parametricRimColorFactor?.value instanceof THREE.Color) {
    return uniforms.parametricRimColorFactor.value;
  }
  return null;
}

function scanAndCacheVrmMaterials(vrm: VRM): CachedVrmMaterial[] {
  const meshNameByMat = new Map<THREE.Material, string>();
  const allMaterials = new Set<THREE.Material>();

  vrm.scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      allMaterials.add(m);
      if (!meshNameByMat.has(m)) {
        meshNameByMat.set(m, obj.name || '');
      }
    }
  });

  if (vrm.materials) {
    for (const m of vrm.materials) {
      if (m) allMaterials.add(m);
    }
  }

  const cached: CachedVrmMaterial[] = [];
  for (const mat of allMaterials) {
    if ('isOutline' in mat && (mat as { isOutline?: boolean }).isOutline === true) continue;

    const litColor = getMaterialLitColor(mat);
    if (!litColor) continue;

    const classification = classifyVrmMaterial(mat.name || '', meshNameByMat.get(mat) || '');
    if (!classification) continue;

    const shadeColor = getMaterialShadeColor(mat);
    const rimColor = getMaterialRimColor(mat);

    cached.push({
      material: mat,
      category: classification.category,
      isHighlightHair: classification.isHighlightHair,
      isEyelash: classification.isEyelash,
      origColor: litColor.clone(),
      origShadeColor: shadeColor ? shadeColor.clone() : null,
      origRimColor: rimColor ? rimColor.clone() : null,
    });
  }

  return cached;
}

interface BoneRestFrame {
  bone: THREE.Object3D;
  invWorldQuat: THREE.Quaternion;
  invScale: number;
}

function measureBoneRestFrame(vrm: VRM, boneName: VRMHumanBoneName): BoneRestFrame | null {
  const bone = vrm.humanoid.getRawBoneNode(boneName);
  if (!bone) return null;
  const worldQ = new THREE.Quaternion();
  const worldScale = new THREE.Vector3();
  bone.getWorldQuaternion(worldQ);
  bone.getWorldScale(worldScale);
  return {
    bone,
    invWorldQuat: worldQ.invert(),
    invScale: 1 / Math.max(worldScale.y, 0.01),
  };
}

function prepareVrmScene(vrm: VRM): void {
  vrm.scene.traverse((obj) => {
    obj.frustumCulled = false;
    if (obj instanceof THREE.Mesh) {
      // Cast crisp ground shadow while disabling self shadow-acne & sub-pixel BackSide outline speckles
      obj.castShadow = true;
      obj.receiveShadow = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && 'isOutline' in m && (m as { isOutline?: boolean }).isOutline === true) {
          m.visible = false;
        }
      }
    }
  });
}

const _whiteCol = new THREE.Color(1, 1, 1);
const _tmpTargetCol = new THREE.Color();
const _tmpHairHighlightCol = new THREE.Color();
const _tmpAuraCol = new THREE.Color();
const _tmpLitMul = new THREE.Color();
const _tmpShadeMul = new THREE.Color();

function createVrmAppearanceApplier(
  _vrm: VRM,
  vrmWrapper: THREE.Group,
  rawBoxMinY: number,
  modelScale: number,
  cachedMaterials: CachedVrmMaterial[],
  boneRestFrames: { chest: BoneRestFrame | null; head: BoneRestFrame | null },
) {
  let currentAccessory: VrmAccessoryHandle | null = null;
  let currentAccessoryPivot: THREE.Group | null = null;
  let lastAccessoryKey = '';

  const applyAppearance = (appearance: CharacterAppearance) => {
    const heightScale = THREE.MathUtils.clamp(appearance.heightScale || 1, 0.72, 1.38);
    const buildScale = THREE.MathUtils.clamp(appearance.buildScale || 1, 0.72, 1.38);

    vrmWrapper.scale.set(modelScale * buildScale, modelScale * heightScale, modelScale * buildScale);
    vrmWrapper.position.y = -rawBoxMinY * modelScale * heightScale;

    const tintEnabled = Boolean((appearance as AppearanceWithVrmTint).vrmTintEnabled);
    _tmpAuraCol.set(appearance.auraColor || '#38bdf8');
    _tmpHairHighlightCol.set(appearance.hairHighlight || appearance.hairColor || '#5ec8ff');

    for (const entry of cachedMaterials) {
      const litColor = getMaterialLitColor(entry.material);
      const shadeColor = getMaterialShadeColor(entry.material);
      const rimColor = getMaterialRimColor(entry.material);

      if (!tintEnabled) {
        litColor?.copy(entry.origColor);
        if (shadeColor && entry.origShadeColor) {
          shadeColor.copy(entry.origShadeColor);
        }
        if (rimColor && entry.origRimColor) {
          rimColor.copy(entry.origRimColor);
        }
        continue;
      }

      let strength = 0.62;
      if (entry.category === 'hair') {
        _tmpTargetCol.set(appearance.hairColor || '#1f2b4d');
        if (entry.isHighlightHair) {
          _tmpTargetCol.lerp(_tmpHairHighlightCol, 0.5);
        }
        strength = 0.68;
      } else if (entry.category === 'eye') {
        _tmpTargetCol.set(appearance.eyeColor || '#38bdf8');
        strength = entry.isEyelash ? 0.25 : 0.58;
      } else if (entry.category === 'primary') {
        _tmpTargetCol.set(appearance.primaryColor || '#1e3a5f');
        strength = 0.64;
      } else {
        _tmpTargetCol.set(appearance.secondaryColor || '#e5b869');
        strength = 0.62;
      }

      // Subtle anime multiplicative tint blend preserves texture creases & prevents flat monochrome blowout
      _tmpLitMul.copy(_whiteCol).lerp(_tmpTargetCol, strength);
      litColor?.copy(entry.origColor).multiply(_tmpLitMul);

      if (shadeColor && entry.origShadeColor) {
        _tmpShadeMul.copy(_whiteCol).lerp(_tmpTargetCol, Math.min(0.88, strength + 0.14));
        shadeColor.copy(entry.origShadeColor).multiply(_tmpShadeMul);
      }

      if (rimColor && entry.origRimColor) {
        rimColor.copy(entry.origRimColor).lerp(_tmpAuraCol, 0.35);
      }
    }

    const accKey = `${appearance.accessory || 'none'}|${appearance.auraColor || '#38bdf8'}`;
    if (accKey !== lastAccessoryKey) {
      lastAccessoryKey = accKey;
      currentAccessoryPivot?.removeFromParent();
      currentAccessory?.dispose();
      currentAccessory = null;
      currentAccessoryPivot = null;

      const builtAcc = buildVrmAccessory(appearance.accessory, appearance.auraColor);
      if (builtAcc) {
        const frame = boneRestFrames[builtAcc.bone];
        if (frame) {
          const accPivot = new THREE.Group();
          accPivot.quaternion.copy(frame.invWorldQuat);
          accPivot.scale.setScalar(frame.invScale);
          accPivot.add(builtAcc.object);
          frame.bone.add(accPivot);

          currentAccessory = builtAcc;
          currentAccessoryPivot = accPivot;
        } else {
          builtAcc.dispose();
        }
      }
    }
  };

  return {
    applyAppearance,
    updateAccessory: (elapsed: number) => currentAccessory?.update?.(elapsed),
    detachAndDisposeAccessory: () => {
      currentAccessoryPivot?.removeFromParent();
      currentAccessory?.dispose();
      currentAccessory = null;
      currentAccessoryPivot = null;
    },
  };
}

function mountWeaponOnVrmBone(
  vrm: VRM,
  boneName: 'rightHand' | 'leftHand',
  middleProxName: 'rightMiddleProximal' | 'leftMiddleProximal',
  weapon: THREE.Object3D,
  classId: ClassId,
  isLeftOffhand: boolean,
): THREE.Group | null {
  const handBone = vrm.humanoid.getRawBoneNode(boneName);
  if (!handBone) return null;

  // Apply class-specific grip offset along weapon local +Y axis
  if (classId === 'arcanist') {
    weapon.position.y -= 0.72;
  } else if (classId === 'valkyrie') {
    weapon.position.y -= 0.75;
  } else if (classId === 'shadowblade') {
    weapon.position.y -= 0.09;
    weapon.rotation.y = isLeftOffhand ? -Math.PI * 0.35 : Math.PI * 0.35;
  } else {
    weapon.position.y -= 0.14;
    weapon.rotation.y = Math.PI * 0.45;
  }

  const gripPivot = new THREE.Group();
  gripPivot.add(weapon);

  // Measure hand bone in VRM local-space (with glbPivot detached at origin identity)
  const handWorldQ = new THREE.Quaternion();
  const handWorldPos = new THREE.Vector3();
  const handWorldScale = new THREE.Vector3();
  handBone.getWorldQuaternion(handWorldQ);
  handBone.getWorldPosition(handWorldPos);
  handBone.getWorldScale(handWorldScale);

  // Character faces +Z; right arm extends toward -X, left arm toward +X.
  let desiredY: THREE.Vector3;
  if (isLeftOffhand) {
    // Reverse-grip angled cleanly outward (+X) and back (-Z)
    desiredY = new THREE.Vector3(0.54, -0.26, -0.8).normalize();
  } else if (classId === 'arcanist') {
    desiredY = new THREE.Vector3(-0.36, 0.24, 0.9).normalize();
  } else if (classId === 'valkyrie') {
    desiredY = new THREE.Vector3(-0.3, -0.06, 0.95).normalize();
  } else if (classId === 'shadowblade') {
    desiredY = new THREE.Vector3(-0.52, -0.2, 0.83).normalize();
  } else {
    desiredY = new THREE.Vector3(-0.55, -0.22, 0.8).normalize();
  }

  const desiredZ = new THREE.Vector3(0, 1, 0.14).normalize();
  const desiredX = new THREE.Vector3().crossVectors(desiredY, desiredZ).normalize();
  const orthoZ = new THREE.Vector3().crossVectors(desiredX, desiredY).normalize();
  const desiredBasis = new THREE.Matrix4().makeBasis(desiredX, desiredY, orthoZ);
  const desiredWorldQ = new THREE.Quaternion().setFromRotationMatrix(desiredBasis);

  gripPivot.quaternion.copy(handWorldQ).invert().multiply(desiredWorldQ);
  const invScale = 1 / Math.max(handWorldScale.y, 0.01);
  gripPivot.scale.setScalar(invScale);

  const sideSign = isLeftOffhand ? 1 : -1;
  const middleProx = vrm.humanoid.getRawBoneNode(middleProxName);
  if (middleProx) {
    const middleWorldPos = new THREE.Vector3();
    middleProx.getWorldPosition(middleWorldPos);
    const palmTargetWorld = handWorldPos.clone().lerp(middleWorldPos, 0.55);
    palmTargetWorld.x += sideSign * 0.015;
    palmTargetWorld.y -= 0.025;
    handBone.worldToLocal(palmTargetWorld);
    gripPivot.position.copy(palmTargetWorld);
  } else {
    gripPivot.position.set(sideSign * 0.015 * invScale, -0.025 * invScale, 0);
  }

  handBone.add(gripPivot);
  return gripPivot;
}

function attachClassWeaponsToVrmHands(
  vrm: VRM,
  classId: ClassId,
  swordGltf?: GLTF | null,
  auraColor?: string,
  onApplySwordTint?: (sword: THREE.Object3D) => void,
): {
  weaponSet: WeaponSetHandle;
  rightWeaponPivot: THREE.Group | null;
  leftWeaponPivot: THREE.Group | null;
} {
  const weaponSet = buildClassWeaponSet(classId, swordGltf, auraColor);
  if (weaponSet.usesCachedSwordGlb && onApplySwordTint) {
    onApplySwordTint(weaponSet.rightWeapon);
  }

  const rightWeaponPivot = mountWeaponOnVrmBone(
    vrm,
    'rightHand',
    'rightMiddleProximal',
    weaponSet.rightWeapon,
    classId,
    false,
  );
  const leftWeaponPivot = weaponSet.leftWeapon
    ? mountWeaponOnVrmBone(
        vrm,
        'leftHand',
        'leftMiddleProximal',
        weaponSet.leftWeapon,
        classId,
        true,
      )
    : null;

  return { weaponSet, rightWeaponPivot, leftWeaponPivot };
}

function setVrmExpressionSafe(
  vrm: VRM,
  name: VRMExpressionPresetName,
  weight: number,
): void {
  try {
    vrm.expressionManager?.setValue(name, weight);
  } catch {
    // Some VRM models omit optional mood presets; ignore safely
  }
}

/**
 * Loads a `.vrm` anime character via `@pixiv/three-vrm`, retargets Mixamo `mocap_*.fbx` clips
 * onto `vrm.humanoid`, enables MToon shaders + live tinting + SpringBone physics + auto-blink,
 * and attaches class-specific 3D weapons & accessories to the VRM skeleton.
 */
export async function attachVrmCharacterAndWeapon(
  rigRoot: THREE.Group,
  fallbackBodyGroup: THREE.Group,
  opts: AttachVrmOptions & { reportAsActivePlayer?: boolean },
): Promise<GlbCharacterController | null> {
  const loaded = await loadFreshVrmInstance(opts.vrmUrl);
  if (!loaded) return null;
  const { vrm, sizeBytes, source, loadMs } = loaded;

  VRMUtils.rotateVRM0(vrm);
  prepareVrmScene(vrm);

  const cachedMaterials = scanAndCacheVrmMaterials(vrm);
  if (opts.reportAsActivePlayer !== false) {
    let boneCount = 0;
    vrm.scene.traverse((o) => {
      if ((o as THREE.Bone).isBone) boneCount += 1;
    });
    setActivePlayerRigDiagnostic({
      kind: 'vrm',
      url: opts.vrmUrl,
      source,
      sizeBytes,
      loadMs,
      materialCount: vrm.materials?.length ?? cachedMaterials.length,
      boneCount,
      note:
        source === 'github_cdn'
          ? 'Dimuat dari GitHub Raw CDN (fallback otomatis sandbox).'
          : source === 'custom_blob'
            ? 'Model .vrm kustom pengguna aktif dengan MToon + SpringBone.'
            : 'Model .vrm lokal aktif dengan MToon + SpringBone + Mixamo retarget.',
    });
  }

  vrm.scene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(vrm.scene);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const modelScale = TARGET_VRM_HEIGHT / Math.max(rawSize.y, 0.5);

  const vrmWrapper = new THREE.Group();
  vrmWrapper.scale.setScalar(modelScale);
  vrmWrapper.position.y = -rawBox.min.y * modelScale;
  vrmWrapper.add(vrm.scene);

  const choreoPivot = new THREE.Group();
  choreoPivot.name = 'VrmChoreoPivot';
  choreoPivot.add(vrmWrapper);

  const glbPivot = new THREE.Group();
  glbPivot.add(choreoPivot);
  // Update local matrix hierarchy BEFORE attaching to rotated rigRoot so bone world math stays invariant to yaw
  glbPivot.updateMatrixWorld(true);

  const choreoTargets: HumanoidChoreographyTargets = {
    hips: vrm.humanoid.getNormalizedBoneNode('hips'),
    spine: vrm.humanoid.getNormalizedBoneNode('spine'),
    chest: vrm.humanoid.getNormalizedBoneNode('chest'),
    upperChest: vrm.humanoid.getNormalizedBoneNode('upperChest'),
    neck: vrm.humanoid.getNormalizedBoneNode('neck'),
    head: vrm.humanoid.getNormalizedBoneNode('head'),
    rightShoulder: vrm.humanoid.getNormalizedBoneNode('rightShoulder'),
    rightUpperArm: vrm.humanoid.getNormalizedBoneNode('rightUpperArm'),
    rightLowerArm: vrm.humanoid.getNormalizedBoneNode('rightLowerArm'),
    rightHand: vrm.humanoid.getNormalizedBoneNode('rightHand'),
    leftShoulder: vrm.humanoid.getNormalizedBoneNode('leftShoulder'),
    leftUpperArm: vrm.humanoid.getNormalizedBoneNode('leftUpperArm'),
    leftLowerArm: vrm.humanoid.getNormalizedBoneNode('leftLowerArm'),
    leftHand: vrm.humanoid.getNormalizedBoneNode('leftHand'),
  };
  const resettableNormalizedBones = Object.values(choreoTargets).filter(
    (node): node is THREE.Object3D => Boolean(node),
  );

  const boneRestFrames = {
    chest: measureBoneRestFrame(vrm, 'chest'),
    head: measureBoneRestFrame(vrm, 'head'),
  };

  const classId: ClassId = opts.classId ?? 'bladeweaver';
  const { weaponSet, rightWeaponPivot, leftWeaponPivot } = attachClassWeaponsToVrmHands(
    vrm,
    classId,
    opts.swordGltf,
    opts.appearance?.auraColor,
    opts.onApplySwordTint,
  );

  const appearanceMgr = createVrmAppearanceApplier(
    vrm,
    vrmWrapper,
    rawBox.min.y,
    modelScale,
    cachedMaterials,
    boneRestFrames,
  );
  if (opts.appearance) {
    appearanceMgr.applyAppearance(opts.appearance);
  }

  rigRoot.add(glbPivot);
  fallbackBodyGroup.visible = false;

  // Retarget Mixamo FBX clips onto normalized VRM bones
  const mixer = new THREE.AnimationMixer(vrm.scene);
  const actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>> = {};
  let currentState: CharacterAnimState = 'idle';

  const standIdleClip = retargetMixamoFbxToVrm(
    opts.mocapClips.standIdle ?? opts.mocapClips.combatIdle,
    vrm,
    'vrm_stand_idle',
  );
  const combatIdleClip = retargetMixamoFbxToVrm(
    opts.mocapClips.combatIdle ?? opts.mocapClips.standIdle,
    vrm,
    'vrm_combat_idle',
  );
  const runClip = retargetMixamoFbxToVrm(opts.mocapClips.run, vrm, 'vrm_run');
  const attackClip = retargetMixamoFbxToVrm(opts.mocapClips.attack, vrm, 'vrm_attack');
  const dashClip = retargetMixamoFbxToVrm(opts.mocapClips.dash, vrm, 'vrm_dash');
  const skillClip = retargetMixamoFbxToVrm(
    opts.mocapClips.skill ?? opts.mocapClips.attack,
    vrm,
    'vrm_skill',
  );
  const jumpClip = retargetMixamoFbxToVrm(opts.mocapClips.jump, vrm, 'vrm_jump');

  if (standIdleClip) {
    actions.idle = mixer.clipAction(standIdleClip);
    actions.idle.play();
  }
  if (combatIdleClip) {
    actions.combat_idle = mixer.clipAction(combatIdleClip);
  }
  if (runClip) {
    actions.run = mixer.clipAction(runClip);
  }

  const configureOneShot = (clip: THREE.AnimationClip | null, timeScale: number) => {
    if (!clip) return undefined;
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.timeScale = timeScale;
    return action;
  };

  const actionPace = CLASS_ACTION_PACE[classId] ?? 1.55;
  actions.jump = configureOneShot(jumpClip, 1.1);
  actions.attack = configureOneShot(attackClip, actionPace);
  actions.dash = configureOneShot(dashClip, 1.65);
  actions.skill = configureOneShot(skillClip, actionPace);

  const hasAnyAction = Object.keys(actions).length > 0;
  let blinkCooldown = 2.4 + Math.random() * 2.2;
  let blinkProgress = -1;
  let internalElapsed = 0;

  const setState = (nextState: CharacterAnimState, forceRestart = false) => {
    const nextAction = actions[nextState] ?? actions.idle;
    if (!nextAction) return;

    if (nextState === currentState) {
      if (forceRestart) {
        nextAction.reset();
        nextAction.play();
      }
      return;
    }

    const prevAction = actions[currentState];
    const fade =
      nextState === 'dash' || nextState === 'attack' || nextState === 'skill'
        ? 0.08
        : nextState === 'run' || nextState === 'jump'
          ? 0.14
          : nextState === 'idle' && currentState === 'combat_idle'
            ? 0.35
            : 0.18;

    nextAction.reset();
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fade, true);
    }
    currentState = nextState;
  };

  const update = (dt: number, motion?: ExtendedCharacterMotion) => {
    const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
    internalElapsed += clampedDt;
    const animElapsed = motion?.elapsed ?? internalElapsed;

    for (let i = 0; i < resettableNormalizedBones.length; i++) {
      resettableNormalizedBones[i].quaternion.identity();
    }
    mixer.update(clampedDt);

    if (motion) {
      applyJobCombatChoreography(classId, choreoTargets, choreoPivot, motion, clampedDt);
    } else {
      choreoPivot.position.set(0, 0, 0);
      choreoPivot.rotation.set(0, 0, 0);
    }

    // Subtle procedural eye blinking & combat mood expressions
    if (blinkProgress >= 0) {
      blinkProgress += clampedDt / 0.15;
      if (blinkProgress >= 1) {
        blinkProgress = -1;
        setVrmExpressionSafe(vrm, VRMExpressionPresetName.Blink, 0);
        blinkCooldown = 2.5 + Math.random() * 2.7;
      } else {
        setVrmExpressionSafe(vrm, VRMExpressionPresetName.Blink, Math.sin(blinkProgress * Math.PI));
      }
    } else {
      blinkCooldown -= clampedDt;
      if (blinkCooldown <= 0) {
        blinkProgress = 0;
      }
    }

    const inAttackOrSkill =
      currentState === 'attack' ||
      currentState === 'skill' ||
      (motion?.attackTimer ?? 0) > 0 ||
      (motion?.skillAnimTimer ?? 0) > 0;
    setVrmExpressionSafe(vrm, VRMExpressionPresetName.Angry, inAttackOrSkill ? 0.3 : 0);
    setVrmExpressionSafe(vrm, VRMExpressionPresetName.Relaxed, currentState === 'idle' ? 0.15 : 0);

    weaponSet.update?.(animElapsed);
    appearanceMgr.updateAccessory(animElapsed);

    // Update humanoid normalized->raw transfer, SpringBone physics, and MToon materials
    vrm.update(clampedDt);

    if (motion) {
      const damp = 1 - Math.exp(-15 * clampedDt);
      glbPivot.scale.x += (motion.squashX - glbPivot.scale.x) * damp;
      glbPivot.scale.y += (motion.squashY - glbPivot.scale.y) * damp;
      glbPivot.scale.z += (motion.squashX - glbPivot.scale.z) * damp;
    }
  };

  return {
    hasGlbCharacter: true,
    hasSkeletalAnimation: hasAnyAction,
    setState,
    update,
    applyAppearance: appearanceMgr.applyAppearance,
    getWeaponTrailSegment: (outBase, outTip, hand = 'right') =>
      weaponSet.sampleTrailSegment(outBase, outTip, hand),
    dispose: () => {
      mixer.stopAllAction();
      // Detach weapon & accessory pivots BEFORE VRMUtils.deepDispose so shared sword.glb GPU assets stay intact
      rightWeaponPivot?.removeFromParent();
      leftWeaponPivot?.removeFromParent();
      appearanceMgr.detachAndDisposeAccessory();
      VRMUtils.deepDispose(vrm.scene);
      weaponSet.dispose();
      rigRoot.remove(glbPivot);
    },
  };
}

/**
 * Loads and attaches a `.vrm` open-world NPC with standing Mixamo idle animation,
 * live material tinting, optional accessory, and auto-blink while hiding fallback meshes.
 */
export async function attachVrmNpc(
  targetRoot: THREE.Group,
  fallbackMeshes: THREE.Object3D[],
  opts: { vrmUrl: string; appearance: CharacterAppearance; height?: number },
): Promise<VrmNpcHandle | null> {
  const [loadedNpc, standIdleFbx] = await Promise.all([
    loadFreshVrmInstance(opts.vrmUrl),
    loadFbxSafe('/models/mocap_stand_idle.fbx'),
  ]);
  if (!loadedNpc) return null;
  const vrm = loadedNpc.vrm;

  VRMUtils.rotateVRM0(vrm);
  prepareVrmScene(vrm);

  const cachedMaterials = scanAndCacheVrmMaterials(vrm);

  vrm.scene.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(vrm.scene);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  const targetHeight = opts.height ?? TARGET_VRM_HEIGHT;
  const modelScale = targetHeight / Math.max(rawSize.y, 0.5);

  const vrmWrapper = new THREE.Group();
  vrmWrapper.scale.setScalar(modelScale);
  vrmWrapper.position.y = -rawBox.min.y * modelScale;
  vrmWrapper.add(vrm.scene);

  const glbPivot = new THREE.Group();
  glbPivot.add(vrmWrapper);
  glbPivot.updateMatrixWorld(true);

  const boneRestFrames = {
    chest: measureBoneRestFrame(vrm, 'chest'),
    head: measureBoneRestFrame(vrm, 'head'),
  };

  const appearanceMgr = createVrmAppearanceApplier(
    vrm,
    vrmWrapper,
    rawBox.min.y,
    modelScale,
    cachedMaterials,
    boneRestFrames,
  );
  appearanceMgr.applyAppearance(opts.appearance);

  targetRoot.add(glbPivot);
  for (const mesh of fallbackMeshes) {
    mesh.visible = false;
  }

  const mixer = new THREE.AnimationMixer(vrm.scene);
  const idleClip = retargetMixamoFbxToVrm(standIdleFbx, vrm, 'vrm_npc_stand_idle');
  if (idleClip) {
    mixer.clipAction(idleClip).play();
  }

  let blinkCooldown = 2.0 + Math.random() * 2.5;
  let blinkProgress = -1;
  let elapsed = 0;

  return {
    update: (dt: number) => {
      const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
      elapsed += clampedDt;

      mixer.update(clampedDt);

      if (blinkProgress >= 0) {
        blinkProgress += clampedDt / 0.15;
        if (blinkProgress >= 1) {
          blinkProgress = -1;
          setVrmExpressionSafe(vrm, VRMExpressionPresetName.Blink, 0);
          blinkCooldown = 2.4 + Math.random() * 2.8;
        } else {
          setVrmExpressionSafe(vrm, VRMExpressionPresetName.Blink, Math.sin(blinkProgress * Math.PI));
        }
      } else {
        blinkCooldown -= clampedDt;
        if (blinkCooldown <= 0) {
          blinkProgress = 0;
        }
      }

      setVrmExpressionSafe(vrm, VRMExpressionPresetName.Relaxed, 0.16);
      appearanceMgr.updateAccessory(elapsed);
      vrm.update(clampedDt);
    },
    dispose: () => {
      mixer.stopAllAction();
      appearanceMgr.detachAndDisposeAccessory();
      VRMUtils.deepDispose(vrm.scene);
      targetRoot.remove(glbPivot);
    },
  };
}
