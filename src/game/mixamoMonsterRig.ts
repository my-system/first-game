import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { appendCacheBustIfNeeded, recordAssetFetch } from './assetLoaderDiagnostics';
import { applyAnimeCelShading } from './glbAssetLoader';

export type MonsterAnimState = 'idle' | 'run' | 'attack' | 'death';

export function getMonsterFbxPaths(basePath = '/models/monster'): Record<MonsterAnimState, string> {
  const cleanBase = basePath.replace(/\/+$/, '');
  return {
    idle: `${cleanBase}/Idle.fbx`,
    run: `${cleanBase}/Standard_Run.fbx`,
    attack: `${cleanBase}/Right_Hook.fbx`,
    death: `${cleanBase}/Death.fbx`,
  };
}

export const MONSTER_FBX_PATHS: Record<MonsterAnimState, string> = getMonsterFbxPaths('/models/monster');
export const MONSTER_4_FBX_PATHS: Record<MonsterAnimState, string> = getMonsterFbxPaths('/models/monster_4');
export const MONSTER_7_FBX_PATHS: Record<MonsterAnimState, string> = getMonsterFbxPaths('/models/monster_7');
export const MONSTER_8_FBX_PATHS: Record<MonsterAnimState, string> = getMonsterFbxPaths('/models/monster_8');

export interface MixamoMonsterStyleOptions {
  fallbackColorHex?: number;
  fallbackEmissiveHex?: number;
}

export const MONSTER_CROSSFADE_SECONDS = 0.2;

export interface MonsterClipConfig {
  loop: THREE.AnimationActionLoopStyles;
  repetitions: number;
  clampWhenFinished: boolean;
}

export function getMonsterClipConfig(state: MonsterAnimState): MonsterClipConfig {
  switch (state) {
    case 'attack':
      return {
        loop: THREE.LoopOnce,
        repetitions: 1,
        clampWhenFinished: false,
      };
    case 'death':
      return {
        loop: THREE.LoopOnce,
        repetitions: 1,
        clampWhenFinished: true,
      };
    case 'run':
    case 'idle':
    default:
      return {
        loop: THREE.LoopRepeat,
        repetitions: Infinity,
        clampWhenFinished: false,
      };
  }
}

export interface MonsterAnimDriveInput {
  alive: boolean;
  attackAnimTimer: number;
  windupTimer: number;
  chargeTimer: number;
  smoothSpeed: number;
}

/**
 * Pure animation state resolver for the 4-state Mixamo FBX monster state machine.
 */
export function resolveMonsterAnimState(input: MonsterAnimDriveInput): MonsterAnimState {
  if (!input.alive) return 'death';
  if (input.attackAnimTimer > 0) return 'attack';
  if (input.chargeTimer > 0 || input.smoothSpeed > 0.12) return 'run';
  return 'idle';
}

interface MixamoMonsterBundle {
  baseModel: THREE.Group;
  clips: Record<MonsterAnimState, THREE.AnimationClip | null>;
}

const fbxLoader = new FBXLoader();
const bundleCache = new Map<string, Promise<MixamoMonsterBundle | null>>();

export function clearMixamoMonsterCache(): void {
  bundleCache.clear();
}

function isLikelyHtmlBuffer(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 16) return true;
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(new Uint8Array(buf, 0, Math.min(64, buf.byteLength)))
    .trimStart()
    .toLowerCase();
  return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<head');
}

async function loadMonsterFbxFile(url: string, resourcePath: string): Promise<THREE.Group | null> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const fetchUrl = appendCacheBustIfNeeded(url);
    const res = await fetch(fetchUrl, { cache: 'no-store' });
    const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    if (!res.ok) {
      recordAssetFetch(url, 'fbx', {
        status: 'error',
        sourceUrl: url,
        localHttpStatus: res.status,
        localError: `HTTP ${res.status}`,
        durationMs: ms,
      });
      return null;
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      recordAssetFetch(url, 'fbx', {
        status: 'error',
        sourceUrl: url,
        localHttpStatus: res.status,
        localError: 'HTML fallback (file FBX tidak ditemukan)',
        durationMs: ms,
      });
      return null;
    }
    const buf = await res.arrayBuffer();
    const msDone = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    if (isLikelyHtmlBuffer(buf)) {
      recordAssetFetch(url, 'fbx', {
        status: 'error',
        sourceUrl: url,
        localHttpStatus: res.status,
        localError: 'File biner FBX tidak valid',
        durationMs: msDone,
      });
      return null;
    }

    const group = fbxLoader.parse(buf, resourcePath);
    recordAssetFetch(url, 'fbx', {
      status: 'ok_local',
      sourceUrl: url,
      localHttpStatus: res.status,
      localError: '',
      sizeBytes: buf.byteLength,
      durationMs: msDone,
    });
    return group;
  } catch (err) {
    const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    recordAssetFetch(url, 'fbx', {
      status: 'error',
      sourceUrl: url,
      localError: err instanceof Error ? err.message : String(err),
      durationMs: ms,
    });
    return null;
  }
}

/**
 * Loads Idle.fbx (with skin + skeleton + Idle anim) along with Standard_Run.fbx,
 * Right_Hook.fbx, and Death.fbx animation clips for a given folder (`basePath`)
 * once and caches the bundle per folder.
 */
export function preloadMixamoMonsterBundle(
  basePath = '/models/monster',
): Promise<MixamoMonsterBundle | null> {
  const cleanBase = basePath.replace(/\/+$/, '');
  const cached = bundleCache.get(cleanBase);
  if (cached) return cached;

  const paths = getMonsterFbxPaths(cleanBase);
  const resourcePath = `${cleanBase}/`;

  const promise = (async () => {
    const [idleGroup, runGroup, attackGroup, deathGroup] = await Promise.all([
      loadMonsterFbxFile(paths.idle, resourcePath),
      loadMonsterFbxFile(paths.run, resourcePath),
      loadMonsterFbxFile(paths.attack, resourcePath),
      loadMonsterFbxFile(paths.death, resourcePath),
    ]);

    if (!idleGroup) {
      return null;
    }

    const extractClip = (group: THREE.Group | null, name: MonsterAnimState): THREE.AnimationClip | null => {
      const clip = group?.animations?.[0];
      if (!clip) return null;
      const cloned = clip.clone();
      cloned.name = name;
      return cloned;
    };

    return {
      baseModel: idleGroup,
      clips: {
        idle: extractClip(idleGroup, 'idle'),
        run: extractClip(runGroup, 'run'),
        attack: extractClip(attackGroup, 'attack'),
        death: extractClip(deathGroup, 'death'),
      },
    };
  })();

  bundleCache.set(cleanBase, promise);
  return promise;
}

/**
 * Scales a skinned Mixamo FBX model to `targetHeight` and shifts its pivot so its
 * feet rest cleanly on y = 0 in local space.
 */
function groundMixamoModel(root: THREE.Object3D, targetHeight: number): THREE.Box3 {
  root.position.set(0, 0, 0);
  root.scale.setScalar(1);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);

  if (targetHeight > 0 && size.y > 0.0001) {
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
 * Per-instance controller wrapping a SkeletonUtils-cloned Mixamo FBX monster,
 * its dedicated THREE.AnimationMixer, and a 4-state animation state machine
 * (`idle`, `run`, `attack`, `death`) with smooth 0.2s `crossFadeTo` transitions.
 */
export class MixamoMonsterController {
  public readonly root: THREE.Group;
  public readonly model: THREE.Object3D;
  public readonly mixer: THREE.AnimationMixer;
  public readonly actions: Record<MonsterAnimState, THREE.AnimationAction | null>;
  public readonly hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
  public readonly ownedMaterials: THREE.Material[] = [];
  public readonly boundingBox: THREE.Box3;
  public readonly attackDuration: number;
  public readonly deathDuration: number;

  private currentState: MonsterAnimState = 'idle';
  private fallbackReturnState: MonsterAnimState = 'idle';
  private disposed = false;
  private readonly onMixerFinished: (e: { action: THREE.AnimationAction }) => void;

  constructor(
    bundle: MixamoMonsterBundle,
    targetHeight = 2.65,
    style: MixamoMonsterStyleOptions = {},
  ) {
    this.root = new THREE.Group();
    this.root.name = 'MixamoMonsterRoot';

    // Clone skinned hierarchy cleanly so each enemy instance has an independent skeleton & mixer
    this.model = SkeletonUtils.clone(bundle.baseModel);

    // Clone materials per instance so hit-flash emissive changes stay isolated per monster
    this.model.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
        child.frustumCulled = false;
      }
      if (child.material) {
        if (Array.isArray(child.material)) {
          child.material = child.material.map((m) => {
            const c = m.clone();
            this.ownedMaterials.push(c);
            return c;
          });
        } else {
          const c = child.material.clone();
          this.ownedMaterials.push(c);
          child.material = c;
        }
      }
    });

    // Convert Phong/Standard FBX materials cleanly for bright anime PBR + shadows + SRGB textures
    applyAnimeCelShading(this.model);

    const fallbackColorHex = style.fallbackColorHex ?? 0x475066;
    const fallbackEmissiveHex = style.fallbackEmissiveHex ?? 0x1b1020;

    // Collect post-conversion materials for damage hit-flash, clean disposal, and rich shading
    this.model.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.material) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const mat of mats) {
        if (!this.ownedMaterials.includes(mat)) {
          this.ownedMaterials.push(mat);
        }
        if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshToonMaterial) {
          // Mixamo exports without embedded textures default to washed-out #cccccc (__DEFAULT).
          // Give untextured monster meshes crisp dark obsidian-iron shading so sculpted anatomy & shadows pop.
          if (!mat.map && mat instanceof THREE.MeshStandardMaterial) {
            const hex = mat.color.getHex();
            if (mat.name === '__DEFAULT' || hex === 0xcccccc || hex === 0xffffff) {
              mat.color.setHex(fallbackColorHex);
              mat.roughness = 0.62;
              mat.metalness = 0.22;
              mat.envMapIntensity = 0.72;
              mat.emissive.setHex(fallbackEmissiveHex);
              mat.emissiveIntensity = 0.32;
              mat.needsUpdate = true;
            }
          }
          mat.userData.baseEmissiveHex = mat.emissive.getHex();
          mat.userData.baseEmissiveIntensity = mat.emissiveIntensity;
          this.hitFlashMaterials.push(mat);
        }
      }
    });

    this.root.add(this.model);

    // Initialize AnimationMixer on the cloned Idle.fbx model and bind all 4 Mixamo clips
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {
      idle: null,
      run: null,
      attack: null,
      death: null,
    };

    const states: MonsterAnimState[] = ['idle', 'run', 'attack', 'death'];
    for (const state of states) {
      const clip = bundle.clips[state];
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      const cfg = getMonsterClipConfig(state);
      action.setLoop(cfg.loop, cfg.repetitions);
      action.clampWhenFinished = cfg.clampWhenFinished;
      this.actions[state] = action;
    }

    this.attackDuration = bundle.clips.attack?.duration ?? 0.9;
    this.deathDuration = bundle.clips.death?.duration ?? 1.6;

    // Start in Idle pose before measuring so grounding aligns feet cleanly at y = 0
    if (this.actions.idle) {
      this.actions.idle.reset().play();
      this.mixer.update(0.016);
    }
    this.boundingBox = groundMixamoModel(this.model, targetHeight);

    // Auto-return to idle/run when one-shot Right_Hook attack finishes
    this.onMixerFinished = (event) => {
      if (this.disposed) return;
      if (event.action === this.actions.attack && this.currentState === 'attack') {
        this.setState(this.fallbackReturnState);
      }
    };
    this.mixer.addEventListener('finished', this.onMixerFinished);
  }

  public getState(): MonsterAnimState {
    return this.currentState;
  }

  /**
   * Transitions smoothly between `idle`, `run`, `attack`, and `death` using
   * `crossFadeTo(nextAction, 0.2, true)`.
   */
  public setState(next: MonsterAnimState, forceReset = false): void {
    if (this.disposed) return;

    // Track desired locomotion state so one-shot attack returns seamlessly to idle or run
    if (next === 'idle' || next === 'run') {
      this.fallbackReturnState = next;
    }

    // Lock in death animation (clampWhenFinished = true) unless explicitly reset on respawn
    if (this.currentState === 'death' && !forceReset) return;
    if (next === this.currentState && !forceReset) return;

    const nextAction = this.actions[next];
    if (!nextAction) {
      this.currentState = next;
      return;
    }

    const prevAction = this.actions[this.currentState];
    this.currentState = next;

    const cfg = getMonsterClipConfig(next);
    nextAction.setLoop(cfg.loop, cfg.repetitions);
    nextAction.clampWhenFinished = cfg.clampWhenFinished;
    nextAction.enabled = true;
    nextAction.reset();
    nextAction.setEffectiveTimeScale(1);
    nextAction.setEffectiveWeight(1);

    if (prevAction && prevAction !== nextAction && !forceReset) {
      nextAction.play();
      prevAction.crossFadeTo(nextAction, MONSTER_CROSSFADE_SECONDS, true);
    } else {
      this.mixer.stopAllAction();
      nextAction.play();
    }
  }

  public update(deltaSeconds: number): void {
    if (this.disposed) return;
    const clampedDt = Math.min(Math.max(deltaSeconds, 0), 0.1);
    this.mixer.update(clampedDt);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.removeEventListener('finished', this.onMixerFinished);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;
    this.hitFlashMaterials.length = 0;
  }
}

export async function createMixamoMonsterController(
  targetHeight = 2.65,
  basePath = '/models/monster',
  style?: MixamoMonsterStyleOptions,
): Promise<MixamoMonsterController | null> {
  const bundle = await preloadMixamoMonsterBundle(basePath);
  if (!bundle) return null;
  return new MixamoMonsterController(bundle, targetHeight, style);
}
