import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  appendCacheBustIfNeeded,
  getAssetLoaderMode,
  recordAssetFetch,
  type AssetKind,
} from './assetLoaderDiagnostics';

let sharedToonGradient: THREE.DataTexture | null = null;
const gltfLoader = new GLTFLoader();
const fbxLoader = new FBXLoader();
const textureLoader = new THREE.TextureLoader();
textureLoader.setCrossOrigin('anonymous');
const gltfCache = new Map<string, Promise<GLTF | null>>();
const fbxCache = new Map<string, Promise<THREE.Group | null>>();

export function clearGlbAssetCaches(): void {
  gltfCache.clear();
  fbxCache.clear();
}

const GITHUB_RAW_PUBLIC_BASE = 'https://raw.githubusercontent.com/my-system/first-game/main/public';

const GITHUB_BUNDLED_ASSET_PATHS = new Set<string>([
  '/models/aetheria_ruin_pillar.glb',
  '/models/aetheria_tree.glb',
  '/models/boss_colossus.glb',
  '/models/boss_frostfang.glb',
  '/models/boss_ignis.glb',
  '/models/character.glb',
  '/models/character_male.glb',
  '/models/mocap_attack.fbx',
  '/models/mocap_dash.fbx',
  '/models/mocap_idle.fbx',
  '/models/mocap_jump.fbx',
  '/models/mocap_run.fbx',
  '/models/mocap_skill.fbx',
  '/models/mocap_stand_idle.fbx',
  '/models/skill_meteor_blade.glb',
  '/models/sword.glb',
]);

function canFallbackToGithubRaw(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//') && GITHUB_BUNDLED_ASSET_PATHS.has(url);
}

function hasGlbMagic(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const b = new Uint8Array(buf, 0, 4);
  return b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46;
}

function isLikelyHtmlFallback(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return true;
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(new Uint8Array(buf, 0, Math.min(64, buf.byteLength)))
    .trimStart()
    .toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<head');
}

async function fetchBinaryAssetWithFallback(
  url: string,
  validator: (buf: ArrayBuffer) => boolean,
  kind: AssetKind = 'glb',
): Promise<ArrayBuffer | null> {
  const mode = getAssetLoaderMode();
  const canCdn = canFallbackToGithubRaw(url);

  const tryOne = async (
    candidate: string,
  ): Promise<{ buf: ArrayBuffer | null; status: number | null; error: string; ms: number }> => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const fetchUrl = appendCacheBustIfNeeded(candidate);
      const res = await fetch(fetchUrl, { cache: 'no-store' });
      const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (!res.ok) {
        return { buf: null, status: res.status, error: `HTTP ${res.status}`, ms };
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        return { buf: null, status: res.status, error: 'HTML fallback (aset tidak ada)', ms };
      }
      const buf = await res.arrayBuffer();
      const msDone = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (!validator(buf)) {
        return { buf: null, status: res.status, error: 'Format biner tidak valid', ms: msDone };
      }
      return { buf, status: res.status, error: '', ms: msDone };
    } catch (err) {
      const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      const msg = err instanceof Error ? err.message : String(err);
      return { buf: null, status: null, error: msg || 'Network error', ms };
    }
  };

  if (mode !== 'cdn' || !canCdn) {
    const localAttempt = await tryOne(url);
    if (localAttempt.buf) {
      recordAssetFetch(url, kind, {
        status: 'ok_local',
        sourceUrl: url,
        localHttpStatus: localAttempt.status,
        localError: '',
        sizeBytes: localAttempt.buf.byteLength,
        durationMs: localAttempt.ms,
      });
      return localAttempt.buf;
    }

    if (!canCdn) {
      return null;
    }

    recordAssetFetch(url, kind, {
      status: 'loading',
      localHttpStatus: localAttempt.status,
      localError: localAttempt.error,
      durationMs: localAttempt.ms,
    });
  } else {
    recordAssetFetch(url, kind, {
      status: 'loading',
      localError: 'Dilewati (mode Paksa CDN GitHub)',
    });
  }

  if (canCdn) {
    const cdnUrl = `${GITHUB_RAW_PUBLIC_BASE}${url}`;
    const cdnAttempt = await tryOne(cdnUrl);
    if (cdnAttempt.buf) {
      recordAssetFetch(url, kind, {
        status: 'ok_cdn',
        sourceUrl: cdnUrl,
        cdnHttpStatus: cdnAttempt.status,
        cdnError: '',
        sizeBytes: cdnAttempt.buf.byteLength,
        durationMs: cdnAttempt.ms,
      });
      return cdnAttempt.buf;
    }
    recordAssetFetch(url, kind, {
      status: 'error',
      sourceUrl: cdnUrl,
      cdnHttpStatus: cdnAttempt.status,
      cdnError: cdnAttempt.error || 'CDN GitHub fetch gagal',
      durationMs: cdnAttempt.ms,
    });
  }
  return null;
}

/**
 * 3-band anime cel-shading gradient DataTexture (shadow, midtone, highlight).
 */
export function getThreeBandToonGradient(): THREE.DataTexture {
  if (sharedToonGradient) return sharedToonGradient;
  const colors = new Uint8Array([
    68, 68, 78, 255,    // Shadow band
    158, 158, 168, 255, // Midtone band
    255, 255, 255, 255, // Highlight band
  ]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedToonGradient = tex;
  return tex;
}

/**
 * Adjusts materials on loaded GLB/FBX models for bright anime-style shading
 * while preserving diffuse/albedo maps, emissive details, and shadows.
 */
export function applyAnimeCelShading(
  root: THREE.Object3D,
  gradientMap: THREE.DataTexture = getThreeBandToonGradient(),
  fallbackAlbedoMap?: THREE.Texture | null,
): void {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = true;

    const convertMat = (mat: THREE.Material): THREE.Material => {
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (!mat.map && fallbackAlbedoMap) {
          mat.map = fallbackAlbedoMap;
        }
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
          mat.color.setHex(0xffffff);
        }
        mat.vertexColors = false;
        mat.metalness = Math.min(mat.metalness ?? 0.15, 0.25);
        mat.roughness = Math.max(mat.roughness ?? 0.7, 0.55);
        mat.envMapIntensity = 1.15;
        mat.needsUpdate = true;
        return mat;
      }

      if (mat instanceof THREE.MeshPhongMaterial) {
        const albedo = mat.map ?? fallbackAlbedoMap ?? null;
        if (albedo) {
          albedo.colorSpace = THREE.SRGBColorSpace;
        }
        const converted = new THREE.MeshStandardMaterial({
          name: mat.name,
          color: albedo ? new THREE.Color(0xffffff) : mat.color.clone(),
          map: albedo,
          emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
          emissiveMap: mat.emissiveMap ?? null,
          emissiveIntensity: mat.emissiveIntensity ?? 1,
          roughness: 0.72,
          metalness: 0.12,
          envMapIntensity: 1.15,
          vertexColors: false,
          transparent: mat.transparent,
          opacity: mat.opacity,
          alphaTest: mat.alphaTest,
          side: mat.side,
        });
        return converted;
      }

      if (mat instanceof THREE.MeshToonMaterial) {
        if (!mat.map && fallbackAlbedoMap) {
          mat.map = fallbackAlbedoMap;
          mat.color.setHex(0xffffff);
        }
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
        }
        mat.gradientMap = gradientMap;
        mat.needsUpdate = true;
        return mat;
      }

      return mat;
    };

    if (Array.isArray(child.material)) {
      child.material = child.material.map(convertMat);
    } else if (child.material) {
      child.material = convertMat(child.material);
    }
  });
}

/**
 * Normalizes a model's scale to targetHeight (if provided) and shifts its pivot
 * so the bounding box bottom rests at y = 0.
 */
export function normalizeModelToGround(root: THREE.Object3D, targetHeight?: number): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);

  if (targetHeight && size.y > 0.0001) {
    const scale = targetHeight / size.y;
    root.scale.multiplyScalar(scale);
    root.updateMatrixWorld(true);
    box.setFromObject(root);
  }

  const center = new THREE.Vector3();
  box.getCenter(center);
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
  root.updateMatrixWorld(true);

  return new THREE.Box3().setFromObject(root);
}

/**
 * Safely loads a GLB/GLTF asset from public/models/ with caching and GitHub Raw CDN fallback.
 * Returns null silently if the file is not present yet (e.g. 404 or HTML fallback).
 */
export function loadGlbSafe(url: string): Promise<GLTF | null> {
  const cached = gltfCache.get(url);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const buf = await fetchBinaryAssetWithFallback(url, hasGlbMagic, 'glb');
      if (!buf) return null;
      const gltf = await gltfLoader.parseAsync(buf, '');
      return gltf;
    } catch {
      return null;
    }
  })();

  gltfCache.set(url, promise);
  return promise;
}

/**
 * Safely loads an FBX asset (e.g., Mixamo rigged character/animations) with caching and GitHub Raw CDN fallback.
 * Returns null silently if the file is not present yet.
 */
export function loadFbxSafe(url: string): Promise<THREE.Group | null> {
  const cached = fbxCache.get(url);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const buf = await fetchBinaryAssetWithFallback(
        url,
        (b) => b.byteLength > 16 && !isLikelyHtmlFallback(b),
        'fbx',
      );
      if (!buf) return null;
      const fbx = fbxLoader.parse(buf, '');
      return fbx;
    } catch {
      return null;
    }
  })();

  fbxCache.set(url, promise);
  return promise;
}

/**
 * Safely loads a non-tiled albedo/color texture with SRGBColorSpace.
 * Returns null if the file is not yet available.
 */
export async function loadColorTextureSafe(
  url: string,
  flipY = true,
): Promise<THREE.Texture | null> {
  const tryLoad = async (candidate: string): Promise<THREE.Texture | null> => {
    try {
      const tex = await textureLoader.loadAsync(candidate);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = flipY;
      tex.needsUpdate = true;
      return tex;
    } catch {
      return null;
    }
  };
  const primary = await tryLoad(url);
  if (primary) return primary;
  if (canFallbackToGithubRaw(url)) {
    return tryLoad(`${GITHUB_RAW_PUBLIC_BASE}${url}`);
  }
  return null;
}

/**
 * Clones a loaded GLTF scene (uses SkeletonUtils when skinned meshes exist).
 */
export function cloneGlbScene(gltf: GLTF, skinned = false): THREE.Object3D {
  if (!skinned) return gltf.scene.clone(true);
  let hasSkinned = false;
  gltf.scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
  });
  return hasSkinned ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
}

/**
 * Safely loads a seamless texture with RepeatWrapping and SRGBColorSpace.
 * Returns null if the file is not yet available.
 */
export async function loadSeamlessTextureSafe(
  url: string,
  repeatX = 24,
  repeatY = 24,
  maxAnisotropy = 8,
): Promise<THREE.Texture | null> {
  const tryLoad = async (candidate: string): Promise<THREE.Texture | null> => {
    try {
      const tex = await textureLoader.loadAsync(candidate);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = maxAnisotropy;
      tex.needsUpdate = true;
      return tex;
    } catch {
      return null;
    }
  };
  const primary = await tryLoad(url);
  if (primary) return primary;
  if (canFallbackToGithubRaw(url)) {
    return tryLoad(`${GITHUB_RAW_PUBLIC_BASE}${url}`);
  }
  return null;
}
