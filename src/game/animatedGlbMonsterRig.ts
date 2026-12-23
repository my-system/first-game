import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { appendCacheBustIfNeeded, recordAssetFetch } from './assetLoaderDiagnostics';

export type AnimatedGlbAnimName = 'Idle' | 'Run' | 'Attack' | 'Death';

export type AnimatedGlbMonsterKind = 'purple_wolf' | 'ice_wolf' | 'fire_dragon';

export const ANIMATED_GLB_FADE_SECONDS = 0.2;

export interface AnimatedGlbMonsterConfig {
  kind: AnimatedGlbMonsterKind;
  url: string;
  displayName: string;
  title: string;
  scale: number;
  hpMultiplier: number;
  speedMultiplier: number;
}

export const ANIMATED_GLB_MONSTER_CONFIGS: Record<AnimatedGlbMonsterKind, AnimatedGlbMonsterConfig> = {
  purple_wolf: {
    kind: 'purple_wolf',
    url: '/models/monster_2_wolf_purple_animated.glb',
    displayName: 'Serigala Kristal Ungu',
    title: 'Pemburu Kilat Kristal',
    scale: 1.28,
    hpMultiplier: 1.05,
    speedMultiplier: 1.15,
  },
  ice_wolf: {
    kind: 'ice_wolf',
    url: '/models/monster_5_wolf_ice_animated.glb',
    displayName: 'Serigala Armor Es',
    title: 'Pelindung Kristal Beku',
    scale: 1.42,
    hpMultiplier: 1.85,
    speedMultiplier: 0.96,
  },
  fire_dragon: {
    kind: 'fire_dragon',
    url: '/models/monster_6_dragon_fire_animated.glb',
    displayName: 'Naga Api Ignis',
    title: 'Bos Naga Sayap Bara',
    scale: 2.85,
    hpMultiplier: 1.6,
    speedMultiplier: 1.0,
  },
};

export interface BossModelAssignment {
  format: 'animated_glb' | 'mixamo_fbx';
  animatedGlbKind?: AnimatedGlbMonsterKind;
  mixamoBasePath?: string;
  scaleOrHeight: number;
  fallbackColorHex?: number;
  fallbackEmissiveHex?: number;
}

/**
 * Maps each of the 4 dedicated Boss archetypes to its proper Boss-tier 3D model
 * (Fire Dragon World Boss, Ice Crystal Wolf Alpha Boss, Mixamo Colossus Boss, Mixamo Tide Warden Boss).
 */
export const BOSS_MODEL_ROSTER: Record<'boss' | 'frostfang' | 'tidewarden' | 'colossus', BossModelAssignment> = {
  boss: {
    format: 'animated_glb',
    animatedGlbKind: 'fire_dragon',
    scaleOrHeight: 2.85,
  },
  frostfang: {
    format: 'animated_glb',
    animatedGlbKind: 'ice_wolf',
    scaleOrHeight: 2.15,
  },
  tidewarden: {
    format: 'mixamo_fbx',
    mixamoBasePath: '/models/monster_7',
    scaleOrHeight: 4.2,
    fallbackColorHex: 0x3b4d7a,
    fallbackEmissiveHex: 0x10224a,
  },
  colossus: {
    format: 'mixamo_fbx',
    mixamoBasePath: '/models/monster',
    scaleOrHeight: 4.6,
    fallbackColorHex: 0x4b3f66,
    fallbackEmissiveHex: 0x1e1036,
  },
};

export interface AnimatedGlbClipRule {
  loop: THREE.AnimationActionLoopStyles;
  repetitions: number;
  clampWhenFinished: boolean;
}

export function getAnimatedGlbClipRule(name: AnimatedGlbAnimName): AnimatedGlbClipRule {
  switch (name) {
    case 'Attack':
      return {
        loop: THREE.LoopOnce,
        repetitions: 1,
        clampWhenFinished: false,
      };
    case 'Death':
      return {
        loop: THREE.LoopOnce,
        repetitions: 1,
        clampWhenFinished: true,
      };
    case 'Run':
    case 'Idle':
    default:
      return {
        loop: THREE.LoopRepeat,
        repetitions: Infinity,
        clampWhenFinished: false,
      };
  }
}

export interface AnimatedGlbDriveInput {
  alive: boolean;
  attackAnimTimer: number;
  chargeTimer: number;
  smoothSpeed: number;
}

/**
 * Maps enemy AI state cleanly to the exact 4 embedded glTF clip names:
 * Death -> Attack -> Run -> Idle.
 */
export function resolveAnimatedGlbAnimName(input: AnimatedGlbDriveInput): AnimatedGlbAnimName {
  if (!input.alive) return 'Death';
  if (input.attackAnimTimer > 0) return 'Attack';
  if (input.chargeTimer > 0 || input.smoothSpeed > 0.1) return 'Run';
  return 'Idle';
}

interface CachedAnimatedGlbBundle {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const gltfLoader = new GLTFLoader();
const animatedGlbCache = new Map<string, Promise<CachedAnimatedGlbBundle | null>>();

export function clearAnimatedGlbMonsterCache(): void {
  animatedGlbCache.clear();
}

function hasGlbMagic(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const b = new Uint8Array(buf, 0, 4);
  return b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46;
}

/**
 * Loads and caches a rigged, animated `.glb` monster (scene + `gltf.animations`)
 * via GLTFLoader, recording status into the on-screen 3D asset diagnostics panel.
 */
export function preloadAnimatedGlbMonster(
  kind: AnimatedGlbMonsterKind,
): Promise<CachedAnimatedGlbBundle | null> {
  const cfg = ANIMATED_GLB_MONSTER_CONFIGS[kind];
  const cached = animatedGlbCache.get(cfg.url);
  if (cached) return cached;

  const promise = (async (): Promise<CachedAnimatedGlbBundle | null> => {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const fetchUrl = appendCacheBustIfNeeded(cfg.url);
      const res = await fetch(fetchUrl, { cache: 'no-store' });
      const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (!res.ok) {
        recordAssetFetch(cfg.url, 'glb', {
          status: 'error',
          sourceUrl: cfg.url,
          localHttpStatus: res.status,
          localError: `HTTP ${res.status}`,
          durationMs: ms,
        });
        return null;
      }
      const buf = await res.arrayBuffer();
      const msDone = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (!hasGlbMagic(buf)) {
        recordAssetFetch(cfg.url, 'glb', {
          status: 'error',
          sourceUrl: cfg.url,
          localHttpStatus: res.status,
          localError: 'Format GLB biner tidak valid',
          durationMs: msDone,
        });
        return null;
      }

      const gltf = await gltfLoader.parseAsync(buf, '/models/');
      recordAssetFetch(cfg.url, 'glb', {
        status: 'ok_local',
        sourceUrl: cfg.url,
        localHttpStatus: res.status,
        localError: '',
        sizeBytes: buf.byteLength,
        durationMs: msDone,
      });
      return {
        scene: gltf.scene,
        animations: gltf.animations ?? [],
      };
    } catch (err) {
      const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      recordAssetFetch(cfg.url, 'glb', {
        status: 'error',
        sourceUrl: cfg.url,
        localError: err instanceof Error ? err.message : String(err),
        durationMs: ms,
      });
      return null;
    }
  })();

  animatedGlbCache.set(cfg.url, promise);
  return promise;
}

/**
 * Per-monster SkinnedMesh controller backed by `SkeletonUtils.clone(gltf.scene)`
 * and an independent `THREE.AnimationMixer` with smooth `fadeOut(0.2)` / `fadeIn(0.2)`
 * transitions across `Idle`, `Run`, `Attack`, and `Death`.
 */
export class AnimatedGlbMonsterController {
  public readonly kind: AnimatedGlbMonsterKind;
  public readonly root: THREE.Group;
  public readonly model: THREE.Object3D;
  public readonly mixer: THREE.AnimationMixer;
  public readonly actions: Record<AnimatedGlbAnimName, THREE.AnimationAction | null>;
  public readonly hitFlashMaterials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
  public readonly ownedMaterials: THREE.Material[] = [];
  public readonly attackDuration: number;
  public readonly deathDuration: number;

  private currentAnim: AnimatedGlbAnimName = 'Idle';
  private returnLocomotionAnim: 'Idle' | 'Run' = 'Idle';
  private disposed = false;
  private readonly onMixerFinished: (e: { action: THREE.AnimationAction }) => void;

  constructor(
    kind: AnimatedGlbMonsterKind,
    bundle: CachedAnimatedGlbBundle,
    scaleOverride?: number,
  ) {
    this.kind = kind;
    const cfg = ANIMATED_GLB_MONSTER_CONFIGS[kind];
    const targetScale = scaleOverride ?? cfg.scale;

    this.root = new THREE.Group();
    this.root.name = `AnimatedGlbMonster_${kind}`;

    // Mandatory SkeletonUtils.clone so multiple instances of the same GLB run independent skeletons
    this.model = SkeletonUtils.clone(bundle.scene);
    this.model.scale.setScalar(targetScale);
    this.model.position.set(0, 0, 0);

    // Clone materials per instance, enable shadows, preserve SRGB textures with balanced specular/IBL
    this.model.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
        child.frustumCulled = false;
      }

      const tuneMaterial = (rawMat: THREE.Material): THREE.Material => {
        const cloned = rawMat.clone();
        this.ownedMaterials.push(cloned);
        if (cloned instanceof THREE.MeshStandardMaterial) {
          if (cloned.map) {
            cloned.map.colorSpace = THREE.SRGBColorSpace;
            cloned.color.setHex(0xffffff);
          }
          if (cloned.emissiveMap) {
            cloned.emissiveMap.colorSpace = THREE.SRGBColorSpace;
          }
          cloned.roughness = Math.max(cloned.roughness ?? 0.72, 0.65);
          cloned.metalness = Math.min(cloned.metalness ?? 0.12, 0.22);
          cloned.envMapIntensity = 0.8;
          cloned.needsUpdate = true;
          cloned.userData.baseEmissiveHex = cloned.emissive.getHex();
          cloned.userData.baseEmissiveIntensity = cloned.emissiveIntensity;
          this.hitFlashMaterials.push(cloned);
        } else if (cloned instanceof THREE.MeshToonMaterial) {
          if (cloned.map) {
            cloned.map.colorSpace = THREE.SRGBColorSpace;
          }
          cloned.userData.baseEmissiveHex = cloned.emissive.getHex();
          cloned.userData.baseEmissiveIntensity = cloned.emissiveIntensity;
          this.hitFlashMaterials.push(cloned);
        }
        return cloned;
      };

      if (Array.isArray(child.material)) {
        child.material = child.material.map(tuneMaterial);
      } else if (child.material) {
        child.material = tuneMaterial(child.material);
      }
    });

    this.root.add(this.model);

    // Create dedicated AnimationMixer and bind Idle, Run, Attack, Death clips from gltf.animations
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {
      Idle: null,
      Run: null,
      Attack: null,
      Death: null,
    };

    const clipNames: AnimatedGlbAnimName[] = ['Idle', 'Run', 'Attack', 'Death'];
    for (const name of clipNames) {
      const clip = THREE.AnimationClip.findByName(bundle.animations, name);
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      const rule = getAnimatedGlbClipRule(name);
      action.setLoop(rule.loop, rule.repetitions);
      action.clampWhenFinished = rule.clampWhenFinished;
      this.actions[name] = action;
    }

    this.attackDuration = THREE.AnimationClip.findByName(bundle.animations, 'Attack')?.duration ?? 0.9;
    this.deathDuration = THREE.AnimationClip.findByName(bundle.animations, 'Death')?.duration ?? 1.4;

    // Start in Idle pose and verify feet rest cleanly on Y = 0
    if (this.actions.Idle) {
      this.actions.Idle.reset().play();
      this.mixer.update(0.016);
    }

    this.model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.model);
    if (Number.isFinite(box.min.y) && Math.abs(box.min.y) > 0.02) {
      this.model.position.y -= box.min.y;
    }

    // Auto-return to Idle or Run once the one-shot Attack clip finishes
    this.onMixerFinished = (event) => {
      if (this.disposed) return;
      if (event.action === this.actions.Attack && this.currentAnim === 'Attack') {
        this.playAnimation(this.returnLocomotionAnim);
      }
    };
    this.mixer.addEventListener('finished', this.onMixerFinished);
  }

  public getCurrentAnimation(): AnimatedGlbAnimName {
    return this.currentAnim;
  }

  /**
   * Smoothly transitions to the requested animation clip (`Idle`, `Run`, `Attack`, `Death`)
   * using `fadeOut(0.2)` on the previous action and `reset().fadeIn(0.2).play()` on the next.
   */
  public playAnimation(name: AnimatedGlbAnimName, forceReset = false): void {
    if (this.disposed) return;

    if (name === 'Idle' || name === 'Run') {
      this.returnLocomotionAnim = name;
    }

    // Lock in Death animation (clampWhenFinished = true) unless explicitly reset on respawn
    if (this.currentAnim === 'Death' && !forceReset) return;
    if (name === this.currentAnim && !forceReset) return;

    const nextAction = this.actions[name];
    if (!nextAction) {
      this.currentAnim = name;
      return;
    }

    const prevAction = this.actions[this.currentAnim];
    this.currentAnim = name;

    const rule = getAnimatedGlbClipRule(name);
    nextAction.setLoop(rule.loop, rule.repetitions);
    nextAction.clampWhenFinished = rule.clampWhenFinished;
    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(1);
    nextAction.setEffectiveWeight(1);

    if (prevAction && prevAction !== nextAction && !forceReset) {
      prevAction.fadeOut(ANIMATED_GLB_FADE_SECONDS);
      nextAction.reset().fadeIn(ANIMATED_GLB_FADE_SECONDS).play();
    } else {
      this.mixer.stopAllAction();
      nextAction.reset().play();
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

export async function createAnimatedGlbMonsterController(
  kind: AnimatedGlbMonsterKind,
  scaleOverride?: number,
): Promise<AnimatedGlbMonsterController | null> {
  const bundle = await preloadAnimatedGlbMonster(kind);
  if (!bundle) return null;
  return new AnimatedGlbMonsterController(kind, bundle, scaleOverride);
}
