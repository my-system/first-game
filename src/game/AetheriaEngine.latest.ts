import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  AbyssalTrialState,
  AbyssRank,
  ActiveDebuff,
  CharacterProfile,
  ClassId,
  DifficultyMode,
  EchoId,
  EchoRelicProgress,
  ElementId,
  EliteAffixId,
  EnemyBarProjection,
  FloatingDamage,
  GamePhase,
  GenderId,
  GraphicsQuality,
  HudSnapshot,
  MinimapBlip,
  RemotePlayerState,
  ResonatorSlotSummary,
  RunOutcomeSnapshot,
  SkillDefinition,
  SyncedBossId,
  TimeOfDay,
  WorldBossSyncState,
} from '../types/game';
import {
  getLogicalViewportSize,
  isMobileOrTouchDevice,
  mapClientPointToLogical,
} from '../utils/mobileLandscape';
import {
  ABYSSAL_RIFT_CENTER,
  applyVibrationDamage,
  BOSS_ARENA_CENTER,
  BOSS_ARENA_CONFIGS,
  buildResonatorSquad,
  chooseEnemyIntent,
  CLASS_DEFINITIONS,
  CLASS_ELEMENTS,
  computeAbyssRank,
  computeCharacterStats,
  computeDamage,
  computeEchoRelicBonuses,
  computeParryResult,
  computeTimeSlowDilation,
  consumeDashCharge,
  createInitialDashState,
  ECHO_DEFINITIONS,
  ELEMENT_COLORS,
  ELITE_AFFIX_DEFINITIONS,
  ENEMY_ARCHETYPES,
  evaluateQuestProgress,
  getDifficultyCombatRules,
  getDifficultyMultipliers,
  getEquipmentTier,
  getZoneAt,
  groundHeightAt,
  isInSafeZone,
  isPerfectDodgeWindow,
  LAKE_BOSS_CENTER,
  OPEN_WORLD_ENEMY_SPAWNS,
  pushPointOutsideSafeZone,
  refundDashChargeOnPerfectDodge,
  resolveElementalReaction,
  RUINS_BOSS_CENTER,
  SAKURA_BOSS_CENTER,
  SANCTUARY_CENTER,
  SANCTUARY_SAFE_RADIUS,
  tickDashRecovery,
  WAYPOINT_DEFINITIONS,
  WORLD_PLAYABLE_RADIUS,
  WUWA_SLOWMO_DURATION,
  type BossArchetypeId,
  type DashChargeState,
  type EnemyArchetypeId,
  type SquadPresetMember,
} from './combatMath';
import {
  buildAnimeCharacterRig,
  buildEchoPhantomMesh,
  type AnimeCharacterRig,
  type EchoPhantomRig,
} from './animeCharacterMesh';
import { buildAnimeOpenWorld, type WorldAnimatedProps } from './animeWorldBuilder';
import { attachGlbCharacterAndWeapon, type CharacterAnimState, type GlbCharacterController } from './glbCharacterRig';
import { clearGlbAssetCaches } from './glbAssetLoader';
import {
  buildAetherObeliskRig,
  buildCompanionSpiritRig,
  buildEnemyRig,
  tryUpgradeBossWithGlb,
  tryUpgradeEnemyWithAnimatedGlb,
  tryUpgradeEnemyWithMixamoFbx,
  type AetherObeliskRig,
  type EnemyVisualRig,
} from './enemyMeshFactory';
import { clearMixamoMonsterCache, resolveMonsterAnimState } from './mixamoMonsterRig';
import {
  ANIMATED_GLB_MONSTER_CONFIGS,
  BOSS_MODEL_ROSTER,
  clearAnimatedGlbMonsterCache,
  resolveAnimatedGlbAnimName,
  type AnimatedGlbMonsterKind,
} from './animatedGlbMonsterRig';
import { createSkillVfxSystem, type SkillVfxSystem } from './skillVfxSystem';
import { createWeaponTrailSystem, type WeaponTrailSystem } from './weaponTrailSystem';
import { soundEngine } from './soundEngine';
import { clearVrmBufferCache, MAX_CUSTOM_VRM_BYTES } from './vrmCharacterRig';
import {
  bumpAssetCacheBustNonce,
  resetAssetDiagnosticsLogs,
  setAssetLoaderMode,
  type AssetLoaderOverrideMode,
} from './assetLoaderDiagnostics';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _trailBase = new THREE.Vector3();
const _trailTip = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

const ABYSS_ARENA_CENTER = { x: 0, z: -28 };
const ABYSS_ARENA_RADIUS = 22;
const ECHO_ELEMENTS: Record<EchoId, ElementId> = {
  wolf: 'cryo',
  sentinel: 'arcane',
  golem: 'solar',
  boss: 'pyro',
};

function createSlashRibbonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  // Along-arc sweep (u: 0 = fading tail -> 1 = razor leading tip)
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.22, 'rgba(180,225,255,0.38)');
  g.addColorStop(0.62, 'rgba(235,248,255,0.92)');
  g.addColorStop(0.88, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 64);

  // Radial blade cross-section (v: 0 = inner hollow -> 1 = outer razor cutting edge)
  const vGrad = ctx.createLinearGradient(0, 0, 0, 64);
  vGrad.addColorStop(0, 'rgba(0,0,0,0)');
  vGrad.addColorStop(0.32, 'rgba(0,0,0,0.06)');
  vGrad.addColorStop(0.68, 'rgba(255,255,255,0.78)');
  vGrad.addColorStop(0.86, 'rgba(255,255,255,1)');
  vGrad.addColorStop(0.95, 'rgba(255,255,255,0.7)');
  vGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 256, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface SquadMemberState {
  preset: SquadPresetMember;
  rig: AnimeCharacterRig;
  hp: number;
  maxHp: number;
  cooldowns: [number, number, number];
  swapCooldown: number;
}

interface EnemyEntity {
  id: string;
  archetype: EnemyArchetypeId;
  rig: EnemyVisualRig;
  homeX: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  stagger: number;
  maxStagger: number;
  parryable: boolean;
  alive: boolean;
  koTimer: number;
  respawnTimer: number;
  hitFlashTimer: number;
  cooldownTimer: number;
  windupTimer: number;
  staggerTimer: number;
  chargeTimer: number;
  chargeDirX: number;
  chargeDirZ: number;
  orbitSign: 1 | -1;
  hopPhase: number;
  attackLocked: boolean;
  isUnparryableAttack: boolean;
  attackCounter: number;
  comboHitsLeft: number;
  delayedSlam: boolean;
  delayHoldTimer: number;
  enrageSummoned: boolean;
  isArenaSummon?: boolean;
  attackAnimTimer: number;
  smoothSpeed: number;
  customName?: string;
  customTitle?: string;
  eliteAffix?: EliteAffixId | null;
  biomeVariant?: 'default' | 'tundra';
  glacialAuraAccum: number;
  primedElement: ElementId | null;
  primedTimer: number;
  shadowMarks: number;
  isAbyssTrialMob?: boolean;
  provoked: boolean;
  provokedTimer: number;
  cataclysmTriggeredP2?: boolean;
  cataclysmTriggeredP3?: boolean;
}

interface ActiveObeliskEntity {
  id: string;
  rig: AetherObeliskRig;
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitFlashTimer: number;
  color: string;
}

interface HazardZone {
  active: boolean;
  kind: 'magma' | 'frost' | 'whirlpool';
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
}

interface ShockWave {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  radius: number;
  maxRadius: number;
  speed: number;
  damage: number;
  hitPlayer: boolean;
}

interface Projectile {
  active: boolean;
  fromPlayer: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  isCrit: boolean;
  heavy?: boolean;
  piercing?: boolean;
  hitEnemyIds?: Set<string>;
  splashRadius?: number;
  mpRestore?: number;
  homing?: boolean;
  radius: number;
  life: number;
  mesh: THREE.Mesh;
}

interface ActiveVfxRing {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  maxScale: number;
}

const REMOTE_SKILL_EFFECT_TYPES = new Set<SkillDefinition['effectType']>([
  'slash_nova',
  'dash_strike',
  'meteor_burst',
  'heal_aura',
  'lance_drop',
  'shadow_flurry',
  'arcane_barrage',
  'aegis_dome',
  'eclipse_cross',
]);

function isSkillEffectType(val: string): val is SkillDefinition['effectType'] {
  return REMOTE_SKILL_EFFECT_TYPES.has(val as SkillDefinition['effectType']);
}

interface ActiveSlashArc {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  startYaw: number;
  sweepDir: number;
  tiltX: number;
  tiltZ: number;
  scale: number;
  followPlayer: boolean;
  wx: number;
  wy: number;
  wz: number;
}

interface ActiveVfxPillar {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  maxRadius: number;
  maxHeight: number;
}

interface FallingStrikeVfx {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  color: string;
  radius: number;
  impacted: boolean;
  bossDamage?: number;
}

interface LootOrb {
  active: boolean;
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  kind: 'aether' | 'gold';
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scale: number;
  color: THREE.Color;
}

interface RemoteRigEntry {
  rig: AnimeCharacterRig;
  glbCtrl?: GlbCharacterController;
  vrmAssigned?: boolean;
  disposed?: boolean;
  profileSignature: string;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  animState: string;
  comboStep: number;
  remoteActionTimer: number;
  gaitPhase: number;
  name: string;
  guildTag: string;
  level: number;
}

export interface RemoteLabelProjection {
  id: string;
  name: string;
  guildTag: string;
  level: number;
  screenX: number;
  screenY: number;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onFloatingDamages: (damages: FloatingDamage[]) => void;
  onEnemyBars: (bars: EnemyBarProjection[]) => void;
  onRemoteLabels: (labels: RemoteLabelProjection[]) => void;
  onProgressionEvent: (evt: { xpGain: number; goldGain: number; bossKill?: boolean; guildExp?: number }) => void;
  onChestOpened: (evt: { chestId: string; label: string; goldGain: number; xpGain: number }) => void;
  onPlayerStateBroadcast: (state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    animState: string;
    hp: number;
    maxHp: number;
    comboStep?: number;
    zoneName?: string;
  }) => void;
  onSkillBroadcast: (evt: {
    effectType: string;
    vfxColor: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    comboStep?: number;
    classId?: ClassId;
  }) => void;
  onBossDamageDealt: (damage: number, bossId?: SyncedBossId) => void;
  onGameOver: (outcome: RunOutcomeSnapshot) => void;
  onPauseToggle: () => void;
  onHotkeyOverlay: (overlay: 'customize' | 'guild' | 'coop' | 'chat' | 'forge' | 'waypoints' | 'abyss') => void;
  onWaypointUnlocked?: (evt: { waypointId: string; name: string }) => void;
  onEchoRelicDropped?: (evt: { echoId: EchoId; newLevel: number }) => void;
  onAbyssalTrialCompleted?: (evt: {
    cleared: boolean;
    rank: AbyssRank;
    elapsedSeconds: number;
    wavesCleared: number;
    goldGain: number;
    xpGain: number;
  }) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class AetheriaEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private studioKeyLight!: THREE.PointLight;
  private studioRimLight!: THREE.PointLight;
  private customCameraMode: 'full' | 'closeup' = 'full';
  private timeOfDay: TimeOfDay = 'day';
  private isSoftwareGl: boolean;
  private isMobile: boolean;
  private quality: GraphicsQuality = 'medium';
  private worldProps: WorldAnimatedProps;
  private callbacks: EngineCallbacks;

  private phase: GamePhase = 'title';
  private inputSuppressed = false;
  private profile: CharacterProfile;
  private guildLevel = 0;

  // Player state
  private playerRig!: AnimeCharacterRig;
  private glbCharControllers: GlbCharacterController[] = [];
  private customVrmUrls: Partial<Record<GenderId, string>> = {};
  private px = 0;
  private py = 0;
  private pz = 4.5;
  private pvx = 0;
  private pvy = 0;
  private pvz = 0;
  private pyaw = Math.PI; // Facing north toward Aether Spire landmark!
  private grounded = true;
  private jumpsRemaining = 2;
  private isGliding = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private gaitPhase = 0;
  private squashX = 1;
  private squashY = 1;

  // Combat state
  private hp = 220;
  private maxHp = 220;
  private trailingHp = 220;
  private mp = 100;
  private maxMp = 100;
  private stamina = 100;
  private maxStamina = 100;
  private potions = 1;
  private potionCooldown = 0;
  private difficulty: DifficultyMode = 'nightmare';
  private shockWaves: ShockWave[] = [];
  private skillVfx!: SkillVfxSystem;
  private weaponTrails!: WeaponTrailSystem;
  private fovBoost = 0;
  private cameraZoomPunch = 0;
  private cameraRoll = 0;
  private activeBossLock: BossArchetypeId | null = null;
  private cataclysmObelisks: ActiveObeliskEntity[] = [];
  private cataclysmBossId: string | null = null;
  private cataclysmTimer = 0;
  private unlockedWaypoints = new Set<string>(['wp_sanctuary']);
  private echoRelics: EchoRelicProgress = { wolf: 1 };
  private lastReactionLabel = '';
  private lastReactionTimer = 0;
  private abyssEnemies: EnemyEntity[] = [];
  private abyssElapsed = 0;
  private abyssWavesCleared = 0;
  private abyssTrial: AbyssalTrialState = {
    active: false,
    wave: 0,
    totalWaves: 3,
    remainingSeconds: 0,
    timeLimitSeconds: 180,
    enemiesRemaining: 0,
    lastRank: null,
  };
  private bossBarrierMesh!: THREE.Mesh;
  private bossBarrierMat!: THREE.MeshBasicMaterial;
  private safeZoneRingMesh!: THREE.Mesh;
  private safeZoneRingMat!: THREE.MeshBasicMaterial;
  private safeZoneWallMesh!: THREE.Mesh;
  private safeZoneWallMat!: THREE.MeshBasicMaterial;
  private wasInSafeZone = true;
  private hazardZones: HazardZone[] = [];
  private exhaustedTimer = 0;
  private swapLockTimer = 0;
  private healChannelTimer = 0;
  private readonly healChannelDuration = 0.65;
  private healChannelSkillColor = '#34d399';
  private burnTimer = 0;
  private burnTickAccum = 0;
  private frostbiteTimer = 0;
  private shockTimer = 0;
  private gravityTimer = 0;
  private fogTargetColor = new THREE.Color('#c7e4f8');
  private comboStep = 0;
  private comboTimer = 0;
  private hitComboCount = 0;
  private hitComboDecayTimer = 0;
  private attackTimer = 0;
  private currentAttackDuration = 0.24;
  private activeSkillSlot: 0 | 1 | 2 | 3 = 0;
  private isHeavySwing = false;
  private isAirSwing = false;
  private plungeActive = false;
  private plungeClassId: ClassId = 'bladeweaver';
  private attackActiveDone = false;
  private attackBufferTimer = 0;
  private combatStanceTimer = 0;
  private skillAnimTimer = 0;
  private heavyCooldown = 0;
  private dashTimer = 0;
  private dashState: DashChargeState = createInitialDashState();
  private dashCooldown = 0;
  private invulnTimer = 0;
  private counterBoostTimer = 0;
  private aetherGauge = 30;
  private overdriveTimer = 0;
  private aegisShieldTimer = 0;
  private pendingDelayedAoEs: {
    timer: number;
    x: number;
    y: number;
    z: number;
    radius: number;
    atk: number;
    damageMultiplier: number;
    critChance: number;
    critBonusMult: number;
    color: string;
    label?: string;
    heavy: boolean;
    stagger: boolean;
  }[] = [];
  // Wuthering Waves Resonator Combat State
  private forteGauge = 35;
  private concertoGauge = 55;
  private slowMoTimer = 0;
  private equippedEchoId: EchoId = 'wolf';
  private echoCooldown = 0;
  private activeEchoPhantom: EchoPhantomRig | null = null;
  private activeEchoTimer = 0;
  private activeEchoDirX = 0;
  private activeEchoDirZ = 1;
  private squad: SquadMemberState[] = [];
  private activeSlotIndex: 0 | 1 | 2 = 0;
  private nearbyInteractLabel = '';
  private nearbyChestId: string | null = null;
  private nearElara = false;
  private nearbyWaypointId: string | null = null;
  private nearAbyssalRift = false;
  private bossAttackCounter = 0;
  private heroSpinTimer = 0;
  private lockedEnemyId: string | null = null;
  private playerHitFlash = 0;
  private cooldowns: [number, number, number] = [0, 0, 0];
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private enemiesDefeated = 0;
  private totalBossDamage = 0;
  private goldEarnedSession = 0;
  private sessionElapsed = 0;
  private defeatDelayTimer = -1;

  // Companion Spirit (explicit AI familiar toggle)
  private companionActive = false;
  private companionRig: THREE.Group;
  private companionAttackTimer = 0;

  // Camera rig & pointer tracking (cleanly separates click-to-attack from drag-to-orbit)
  private camYaw = 0; // Camera behind player facing north (-Z)
  private camPitch = 0.34;
  private camDist = 9.5;
  private effectiveCamDist = 9.5;
  private cameraObstacleBaseY: number[] = [];
  private camPos = new THREE.Vector3(0, 5.5, 14);
  private camLook = new THREE.Vector3(0, 2.2, -2);
  private titleAngle = 0.35;
  private customSpinYaw = 0.25;
  private isDraggingCamera = false;
  private cameraPointerId: number | null = null;
  private pointerButton = -1;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerMovedDist = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Input hub + Mobile virtual thumbstick & jump/glide state
  private keysHeld = new Set<string>();
  private keysJustPressed = new Set<string>();
  private virtualMoveX = 0;
  private virtualMoveZ = 0;
  private virtualJumpHeld = false;

  // Entities & zero-GC 3D VFX pools
  private enemies: EnemyEntity[] = [];
  private bossEntity!: EnemyEntity;
  private bossSyncedState: WorldBossSyncState | null = null;
  private remoteRigs = new Map<string, RemoteRigEntry>();
  private projectiles: Projectile[] = [];
  private vfxRings: ActiveVfxRing[] = [];
  private slashArcs: ActiveSlashArc[] = [];
  private vfxPillars: ActiveVfxPillar[] = [];
  private fallingStrikes: FallingStrikeVfx[] = [];
  private lootOrbs: LootOrb[] = [];
  private dashBeamMesh: THREE.Mesh;
  private dashBeamMat: THREE.MeshBasicMaterial;
  private slashRibbonTex!: THREE.CanvasTexture;
  private orbGoldMat!: THREE.MeshBasicMaterial;
  private orbAetherMat!: THREE.MeshBasicMaterial;
  private dashBeamTimer = 0;
  private targetReticle: THREE.Mesh;

  // Particle ring buffer
  private readonly PARTICLE_CAP = 88;
  private particles: Particle[] = [];
  private particleCursor = 0;
  private particleMesh: THREE.InstancedMesh;

  // Floating damages
  private nextDamageId = 1;
  private floatingDamages: {
    id: number;
    wx: number;
    wy: number;
    wz: number;
    amount: number;
    isCrit: boolean;
    isHeal?: boolean;
    isPlayerHit?: boolean;
    label?: string;
    age: number;
  }[] = [];

  // Loop, throttling, adaptive FPS guard & lifecycle
  private frameId = 0;
  private frameCounter = 0;
  private lastTime = 0;
  private smoothedDt = 0.016;
  private avgFrameMs = 16.6;
  private adaptiveDownscaled = false;
  private lastHudEmit = 0;
  private lastDamageEmit = 0;
  private lastEnemyBarsEmit = 0;
  private lastLabelsEmit = 0;
  private lastStateBroadcast = 0;
  private hadFloatingDamages = false;
  private hadEnemyBars = false;
  private hadRemoteLabels = false;
  private lastSunX = 0;
  private lastSunZ = 0;
  private destroyed = false;
  private resizeObserver: ResizeObserver;
  private contextLost = false;
  private tabHidden = false;

  constructor(
    container: HTMLElement,
    initialProfile: CharacterProfile,
    callbacks: EngineCallbacks,
    initialQuality: GraphicsQuality = 'medium',
  ) {
    this.container = container;
    this.profile = initialProfile;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();
    this.isMobile = isMobileOrTouchDevice();
    this.quality = initialQuality;

    this.scene = new THREE.Scene();
    const vp = getLogicalViewportSize();
    const width = Math.max(1, container.clientWidth || vp.width);
    const height = Math.max(1, container.clientHeight || vp.height);
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.2, 720);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobile && this.quality === 'high',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.setSize(width, height);

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');

    // Sync profile waypoints & Echo Relic mastery
    this.unlockedWaypoints = new Set(initialProfile.unlockedWaypoints ?? ['wp_sanctuary']);
    this.unlockedWaypoints.add('wp_sanctuary');
    this.echoRelics = { wolf: 1, ...(initialProfile.echoRelics || {}) };
    if (
      initialProfile.equippedEchoId &&
      initialProfile.equippedEchoId in ECHO_DEFINITIONS &&
      ((this.echoRelics[initialProfile.equippedEchoId] ?? 0) >= 1 || initialProfile.equippedEchoId === 'wolf')
    ) {
      this.equippedEchoId = initialProfile.equippedEchoId;
    }
    if (initialProfile.bestAbyssRank) {
      this.abyssTrial.lastRank = initialProfile.bestAbyssRank;
    }

    // Studio RoomEnvironment PMREM on every device for metallic weapons & crystals
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Warm/cool 3-point outdoor anime lighting rig
    this.hemiLight = new THREE.HemisphereLight('#9fd4ff', '#476e4a', 1.02);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffe9bd', 1.78);
    this.sunLight.position.set(28, 46, 26);
    const d = 32;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.applyGraphicsQuality(this.quality);

    this.rimLight = new THREE.DirectionalLight('#67e8f9', 0.78);
    this.rimLight.position.set(-24, 18, -32);
    this.scene.add(this.rimLight);

    // Dedicated soft studio portrait lights (active only inside Customization Studio for AAA character showcase)
    this.studioKeyLight = new THREE.PointLight('#fff6e8', 0, 12, 1.2);
    this.studioKeyLight.visible = false;
    this.scene.add(this.studioKeyLight);
    this.studioRimLight = new THREE.PointLight('#7dd3fc', 0, 12, 1.2);
    this.studioRimLight.visible = false;
    this.scene.add(this.studioRimLight);

    // Build open world & sync any previously opened treasure chests + unlocked waypoints
    this.worldProps = buildAnimeOpenWorld(
      this.scene,
      this.renderer,
      this.profile.chestsOpened || [],
      this.isSoftwareGl,
      Array.from(this.unlockedWaypoints),
    );
    this.cameraObstacleBaseY = this.worldProps.cameraObstacles.map((obs) => groundHeightAt(obs.x, obs.z));
    this.syncOpenedChestsFromProfile();

    // Build 3-Resonator Quick-Swap Squad rigs (pre-cached for 0ms instant swapping!)
    this.py = groundHeightAt(this.px, this.pz);
    this.rebuildResonatorSquad(true);

    // Build AI Guardian Spirit familiar (hidden until toggled)
    this.companionRig = buildCompanionSpiritRig(this.profile.appearance.auraColor);
    this.companionRig.visible = false;
    this.scene.add(this.companionRig);

    // Build 3D Target Lock-On Reticle Ring
    this.targetReticle = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.25, 24),
      new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.targetReticle.rotation.x = -Math.PI / 2;
    this.targetReticle.visible = false;
    this.scene.add(this.targetReticle);

    // Pre-allocate sweeping luminous Wuthering Waves Crescent Ribbon Slash Trails (true polar UVs)!
    this.slashRibbonTex = createSlashRibbonTexture();
    const slashInnerR = 1.25;
    const slashOuterR = 2.65;
    const slashStart = -Math.PI * 0.55;
    const slashLen = Math.PI * 1.1;
    const slashGeo = new THREE.RingGeometry(slashInnerR, slashOuterR, 28, 1, slashStart, slashLen);
    const posAttr = slashGeo.attributes.position;
    const uvAttr = slashGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const r = Math.hypot(vx, vy);
      const ang = Math.atan2(vy, vx);
      const u = Math.max(0, Math.min(1, (ang - slashStart) / slashLen));
      const v = Math.max(0, Math.min(1, (r - slashInnerR) / (slashOuterR - slashInnerR)));
      uvAttr.setXY(i, u, v);
    }
    uvAttr.needsUpdate = true;

    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: this.profile.appearance.auraColor,
        map: this.slashRibbonTex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(slashGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.slashArcs.push({
        active: false,
        mesh,
        mat,
        age: 0,
        duration: 0.22,
        startYaw: 0,
        sweepDir: 1,
        tiltX: 0,
        tiltZ: 0,
        scale: 1,
        followPlayer: true,
        wx: 0,
        wy: 0,
        wz: 0,
      });
    }

    // Pre-allocate 3D rising energy pillars for skills & Heavy Breaker
    const pillarGeo = new THREE.CylinderGeometry(0.85, 1.05, 1.0, 14, 1, true);
    pillarGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(pillarGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.vfxPillars.push({
        active: false,
        mesh,
        mat,
        age: 0,
        duration: 0.45,
        maxRadius: 3.5,
        maxHeight: 5.5,
      });
    }

    // Pre-allocate 3D falling Meteor / Solar Lance strikes (8 slots for Hero Ultimate + Boss Phase 3 6-Meteor Barrage)
    const fallGeo = new THREE.ConeGeometry(0.65, 3.6, 8);
    fallGeo.rotateX(Math.PI);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#fbbf24',
        transparent: true,
        opacity: 0.95,
      });
      const mesh = new THREE.Mesh(fallGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.fallingStrikes.push({
        active: false,
        mesh,
        mat,
        age: 0,
        duration: 0.24,
        targetX: 0,
        targetY: 0,
        targetZ: 0,
        color: '#fbbf24',
        radius: 5,
        impacted: false,
      });
    }

    // Pre-allocate zero-GC magnetized 3D Loot Orbs pool (gold & aether orbs dropped by defeated monsters)
    const orbGeo = new THREE.OctahedronGeometry(0.24, 0);
    this.orbGoldMat = new THREE.MeshBasicMaterial({ color: '#fde047' });
    this.orbAetherMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    for (let i = 0; i < 12; i++) {
      const kind: 'aether' | 'gold' = i % 2 === 0 ? 'gold' : 'aether';
      const mesh = new THREE.Mesh(orbGeo, kind === 'gold' ? this.orbGoldMat : this.orbAetherMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.lootOrbs.push({
        active: false,
        mesh,
        x: 0,
        y: -99,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        kind,
      });
    }

    // Dash-strike 3D Aether Streak Beam
    this.dashBeamMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.dashBeamMesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 1.0), this.dashBeamMat);
    this.dashBeamMesh.visible = false;
    this.scene.add(this.dashBeamMesh);

    // Pre-allocate VFX rings pool
    const ringGeo = new THREE.RingGeometry(0.68, 1.0, 22);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.vfxRings.push({ active: false, mesh, mat, age: 0, duration: 0.5, maxScale: 5 });
    }

    // Pre-allocate Jumpable Shockwave Ring pool (for Mini-Boss & World Boss ground waves)
    const swGeo = new THREE.TorusGeometry(1, 0.09, 8, 32);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(swGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.shockWaves.push({
        active: false,
        mesh,
        mat,
        x: 0,
        y: 0,
        z: 0,
        radius: 1,
        maxRadius: 14,
        speed: 10,
        damage: 30,
        hitPlayer: false,
      });
    }

    // AAA Anime 3D Skill VFX System + True 3D Weapon Ribbon Trails (Zero Post-Processing!)
    this.skillVfx = createSkillVfxSystem(this.scene);
    this.weaponTrails = createWeaponTrailSystem(this.scene);

    // Boss Arena Lock Cylinder Barrier + Ground Hazard Zone pool
    this.bossBarrierMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.bossBarrierMesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 8.5, 40, 1, true), this.bossBarrierMat);
    this.bossBarrierMesh.visible = false;
    this.scene.add(this.bossBarrierMesh);

    // Sanctuary Safe Zone Perimeter Ring & Subtle Protective Aura Barrier (radius = 24m)
    this.safeZoneRingMat = new THREE.MeshBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.safeZoneRingMesh = new THREE.Mesh(
      new THREE.RingGeometry(SANCTUARY_SAFE_RADIUS - 0.35, SANCTUARY_SAFE_RADIUS + 0.15, 64),
      this.safeZoneRingMat,
    );
    this.safeZoneRingMesh.rotation.x = -Math.PI / 2;
    this.safeZoneRingMesh.position.set(SANCTUARY_CENTER.x, 0.08, SANCTUARY_CENTER.z);
    this.scene.add(this.safeZoneRingMesh);

    this.safeZoneWallMat = new THREE.MeshBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.075,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.safeZoneWallMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(SANCTUARY_SAFE_RADIUS, SANCTUARY_SAFE_RADIUS, 1.8, 56, 1, true),
      this.safeZoneWallMat,
    );
    this.safeZoneWallMesh.position.set(SANCTUARY_CENTER.x, 0.92, SANCTUARY_CENTER.z);
    this.scene.add(this.safeZoneWallMesh);

    const hazardGeo = new THREE.RingGeometry(0.15, 1.0, 24);
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#f97316',
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(hazardGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.hazardZones.push({
        active: false,
        kind: 'magma',
        mesh,
        mat,
        x: 0,
        y: 0,
        z: 0,
        radius: 3,
        life: 0,
        maxLife: 6,
      });
    }
    this.potions = getDifficultyCombatRules(this.difficulty).startPotions;

    // Pre-allocate projectile pool
    const projGeo = new THREE.OctahedronGeometry(0.28, 0);
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
      const mesh = new THREE.Mesh(projGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.projectiles.push({
        active: false,
        fromPlayer: true,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        damage: 0,
        isCrit: false,
        radius: 0.5,
        life: 0,
        mesh,
      });
    }

    // Pre-allocate zero-GC pooled particle InstancedMesh
    const pGeo = new THREE.OctahedronGeometry(0.14, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, this.PARTICLE_CAP);
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < this.PARTICLE_CAP; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        scale: 1,
        color: new THREE.Color('#ffffff'),
      });
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, _color.set('#ffffff'));
    }
    this.scene.add(this.particleMesh);

    // Spawn open-world monsters & World Boss
    this.spawnOpenWorldEnemies();
    this.recomputeStats(true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastTime = performance.now();
    this.tick();
  }

  private createEnemyEntity(params: {
    id: string;
    archetype: EnemyArchetypeId;
    x: number;
    z: number;
    idx: number;
    eliteAffix?: EliteAffixId | null;
    biomeVariant?: 'default' | 'tundra';
    isAbyssTrialMob?: boolean;
    customName?: string;
    customTitle?: string;
    animatedGlbKind?: AnimatedGlbMonsterKind;
    animatedGlbScale?: number;
  }): EnemyEntity {
    const {
      id,
      archetype,
      x,
      z,
      idx,
      eliteAffix = null,
      biomeVariant = 'default',
      isAbyssTrialMob = false,
      animatedGlbKind,
      animatedGlbScale,
    } = params;
    const bossRosterEntry =
      archetype === 'boss' ||
      archetype === 'frostfang' ||
      archetype === 'tidewarden' ||
      archetype === 'colossus'
        ? BOSS_MODEL_ROSTER[archetype]
        : null;
    const resolvedAnimatedGlbKind: AnimatedGlbMonsterKind | undefined =
      animatedGlbKind ??
      (bossRosterEntry?.format === 'animated_glb' ? bossRosterEntry.animatedGlbKind : undefined);
    const glbMonsterCfg = resolvedAnimatedGlbKind
      ? ANIMATED_GLB_MONSTER_CONFIGS[resolvedAnimatedGlbKind]
      : null;
    const customName = params.customName ?? (!ENEMY_ARCHETYPES[archetype].isBoss ? glbMonsterCfg?.displayName : undefined);
    const customTitle = params.customTitle ?? (!ENEMY_ARCHETYPES[archetype].isBoss ? glbMonsterCfg?.title : undefined);
    const cfg = ENEMY_ARCHETYPES[archetype];
    const diff = getDifficultyMultipliers(this.difficulty);
    const affixDef = eliteAffix ? ELITE_AFFIX_DEFINITIONS[eliteAffix] : null;
    const rig = buildEnemyRig(archetype, { eliteAffix, biomeVariant });
    const y = groundHeightAt(x, z);
    rig.root.position.set(x, y, z);
    this.scene.add(rig.root);

    const baseStagger =
      archetype === 'boss'
        ? 520
        : archetype === 'colossus'
          ? 420
          : archetype === 'tidewarden'
            ? 300
            : archetype === 'frostfang'
              ? 280
              : archetype === 'golem'
                ? 220
                : archetype === 'wolf'
                  ? 140
                  : archetype === 'sentinel'
                    ? 130
                    : 85;
    const maxStagger = Math.round(
      baseStagger * (affixDef ? 1.3 : 1) * (this.difficulty === 'nightmare' ? 1.6 : 1),
    );
    const glbHpMult = !cfg.isBoss && glbMonsterCfg ? glbMonsterCfg.hpMultiplier : 1;
    const scaledHp = Math.round(cfg.maxHp * diff.hpMult * glbHpMult * (affixDef ? affixDef.hpMult : 1));
    const ent: EnemyEntity = {
      id,
      archetype,
      rig,
      homeX: x,
      homeZ: z,
      x,
      y,
      z,
      vx: 0,
      vz: 0,
      yaw: 0,
      hp: scaledHp,
      maxHp: scaledHp,
      stagger: maxStagger,
      maxStagger,
      parryable: false,
      alive: true,
      koTimer: 0,
      respawnTimer: 0,
      hitFlashTimer: 0,
      cooldownTimer: 0.6 + (idx % 4) * 0.3,
      windupTimer: 0,
      staggerTimer: 0,
      chargeTimer: 0,
      chargeDirX: 0,
      chargeDirZ: 1,
      orbitSign: idx % 2 === 0 ? 1 : -1,
      hopPhase: idx * 0.9,
      attackLocked: false,
      isUnparryableAttack: false,
      attackCounter: 0,
      comboHitsLeft: 0,
      delayedSlam: false,
      delayHoldTimer: 0,
      enrageSummoned: false,
      attackAnimTimer: 0,
      smoothSpeed: 0,
      customName,
      customTitle,
      eliteAffix,
      biomeVariant,
      glacialAuraAccum: 0,
      primedElement: null,
      primedTimer: 0,
      shadowMarks: 0,
      isAbyssTrialMob,
      provoked: Boolean(isAbyssTrialMob),
      provokedTimer: isAbyssTrialMob ? 999 : 0,
      cataclysmTriggeredP2: false,
      cataclysmTriggeredP3: false,
    };
    if (bossRosterEntry) {
      if (bossRosterEntry.format === 'animated_glb' && bossRosterEntry.animatedGlbKind) {
        const targetScale = animatedGlbScale ?? bossRosterEntry.scaleOrHeight;
        void tryUpgradeEnemyWithAnimatedGlb(rig, bossRosterEntry.animatedGlbKind, targetScale).then((upgraded) => {
          if (upgraded && (this.destroyed || !rig.root.parent)) {
            rig.root.visible = false;
            rig.dispose?.();
          }
        });
      } else if (bossRosterEntry.format === 'mixamo_fbx' && bossRosterEntry.mixamoBasePath) {
        void tryUpgradeEnemyWithMixamoFbx(rig, bossRosterEntry.scaleOrHeight, bossRosterEntry.mixamoBasePath, {
          fallbackColorHex: bossRosterEntry.fallbackColorHex,
          fallbackEmissiveHex: bossRosterEntry.fallbackEmissiveHex,
        }).then((upgraded) => {
          if (upgraded && (this.destroyed || !rig.root.parent)) {
            rig.root.visible = false;
            rig.dispose?.();
          }
        });
      }
    } else if (resolvedAnimatedGlbKind) {
      const targetScale = animatedGlbScale ?? glbMonsterCfg?.scale;
      void tryUpgradeEnemyWithAnimatedGlb(rig, resolvedAnimatedGlbKind, targetScale).then((upgraded) => {
        if (upgraded && (this.destroyed || !rig.root.parent)) {
          rig.root.visible = false;
          rig.dispose?.();
        }
      });
    } else if (cfg.isBoss) {
      void tryUpgradeBossWithGlb(archetype as BossArchetypeId, rig).then((upgraded) => {
        if (upgraded && (this.destroyed || !rig.root.parent)) {
          rig.root.visible = false;
          rig.dispose?.();
        }
      });
    } else if (archetype === 'golem') {
      void tryUpgradeEnemyWithMixamoFbx(rig, 2.75, '/models/monster').then((upgraded) => {
        if (upgraded && (this.destroyed || !rig.root.parent)) {
          rig.root.visible = false;
          rig.dispose?.();
        }
      });
    } else if (archetype === 'sentinel') {
      void tryUpgradeEnemyWithMixamoFbx(rig, 2.55, '/models/monster_7', {
        fallbackColorHex: 0x5c3a4b,
        fallbackEmissiveHex: 0x260e19,
      }).then((upgraded) => {
        if (upgraded && (this.destroyed || !rig.root.parent)) {
          rig.root.visible = false;
          rig.dispose?.();
        }
      });
    } else if (archetype === 'wolf') {
      void tryUpgradeEnemyWithMixamoFbx(rig, 2.35, '/models/monster_4', {
        fallbackColorHex: 0x3b5954,
        fallbackEmissiveHex: 0x102220,
      }).then((upgraded) => {
        if (upgraded && (this.destroyed || !rig.root.parent)) {
          rig.root.visible = false;
          rig.dispose?.();
        }
      });
    } else if (archetype === 'slime') {
      void tryUpgradeEnemyWithMixamoFbx(rig, 2.15, '/models/monster_8', {
        fallbackColorHex: 0x3b4e6b,
        fallbackEmissiveHex: 0x101c2e,
      }).then((upgraded) => {
        if (upgraded && (this.destroyed || !rig.root.parent)) {
          rig.root.visible = false;
          rig.dispose?.();
        }
      });
    }
    return ent;
  }

  private spawnOpenWorldEnemies() {
    OPEN_WORLD_ENEMY_SPAWNS.forEach((s, idx) => {
      const ent = this.createEnemyEntity({
        id: `${s.archetype}_${idx}`,
        archetype: s.archetype,
        x: s.x,
        z: s.z,
        idx,
        eliteAffix: s.eliteAffix ?? null,
        biomeVariant: s.biomeVariant ?? 'default',
        isAbyssTrialMob: false,
        animatedGlbKind: s.animatedGlbKind,
        animatedGlbScale: s.animatedGlbScale,
        customName: s.customName,
        customTitle: s.customTitle,
      });
      this.enemies.push(ent);
      if (s.archetype === 'boss') {
        this.bossEntity = ent;
      }
    });
  }

  public setPhase(phase: GamePhase) {
    this.phase = phase;
    if (phase === 'title') {
      if (this.abyssTrial.active) {
        this.abandonAbyssalTrial();
      }
      this.playerRig.root.position.set(this.px, this.py, this.pz);
      this.playerRig.root.rotation.y = this.pyaw;
      this.clearCataclysmObelisks();
      this.releaseBossArenaLock();
      this.resetCombatTransientState();
      this.companionRig.visible = false;
    }
    if (phase !== 'playing') {
      this.virtualMoveX = 0;
      this.virtualMoveZ = 0;
      this.virtualJumpHeld = false;
      this.cameraPointerId = null;
      this.isDraggingCamera = false;
      this.pointerButton = -1;
    }
    if (phase === 'playing') {
      this.keysHeld.clear();
      this.keysJustPressed.clear();
      this.virtualMoveX = 0;
      this.virtualMoveZ = 0;
      this.virtualJumpHeld = false;
      this.defeatDelayTimer = -1;
      this.companionRig.visible = this.companionActive;
      if (this.hp <= 0) {
        this.respawnPlayerAtSanctuary();
      }
    }
    if (phase === 'customizing') {
      if (this.abyssTrial.active) {
        this.abandonAbyssalTrial();
      }
      this.playerRig.root.position.set(this.px, this.py, this.pz);
      this.companionRig.visible = false;
      this.targetReticle.visible = false;
      this.keysHeld.clear();
      this.customSpinYaw = 0.12;
      this.studioKeyLight.visible = true;
      this.studioKeyLight.intensity = 2.0;
      this.studioKeyLight.position.set(this.px - 1.35, this.py + 2.15, this.pz + 1.55);
      this.studioRimLight.visible = true;
      this.studioRimLight.intensity = 2.4;
      this.studioRimLight.position.set(this.px + 1.35, this.py + 1.95, this.pz - 1.35);
      for (const e of this.enemies) {
        e.rig.root.visible = false;
      }
      for (const e of this.abyssEnemies) {
        e.rig.root.visible = false;
      }
      for (const entry of this.remoteRigs.values()) {
        entry.rig.root.visible = false;
      }
      // Snap studio camera cleanly into heroic framing immediately upon opening Studio
      if (this.customCameraMode === 'closeup') {
        this.camPos.set(this.px + 0.30, this.py + 1.80, this.pz + 0.88);
        this.camLook.set(this.px + 0.20, this.py + 1.75, this.pz);
      } else {
        this.camPos.set(this.px + 0.62, this.py + 1.24, this.pz + 2.28);
        this.camLook.set(this.px + 0.42, this.py + 1.08, this.pz);
      }
    } else {
      this.studioKeyLight.visible = false;
      this.studioKeyLight.intensity = 0;
      this.studioRimLight.visible = false;
      this.studioRimLight.intensity = 0;
      for (const e of this.enemies) {
        e.rig.root.visible = !this.abyssTrial.active && e.alive;
      }
      for (const e of this.abyssEnemies) {
        e.rig.root.visible = this.abyssTrial.active && e.alive;
      }
      for (const entry of this.remoteRigs.values()) {
        entry.rig.root.visible = true;
      }
    }
  }

  public setCustomCameraMode(mode: 'full' | 'closeup') {
    this.customCameraMode = mode;
  }

  public setGraphicsQuality(quality: GraphicsQuality) {
    this.quality = quality;
    this.applyGraphicsQuality(quality);
  }

  public getPerfInfo() {
    return {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      quality: this.quality,
      pixelRatio: this.renderer.getPixelRatio(),
      isSoftwareGl: this.isSoftwareGl,
    };
  }

  private applyGraphicsQuality(quality: GraphicsQuality) {
    const dpr = window.devicePixelRatio || 1;
    this.adaptiveDownscaled = false;
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(0.9);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.camera.far = 480;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (this.isMobile) {
      if (quality === 'low') {
        this.renderer.setPixelRatio(0.78);
        this.renderer.shadowMap.enabled = false;
        this.sunLight.castShadow = false;
        this.camera.far = 420;
      } else if (quality === 'medium') {
        this.renderer.setPixelRatio(Math.min(dpr, 1.0));
        this.renderer.shadowMap.enabled = false;
        this.sunLight.castShadow = false;
        this.camera.far = 520;
      } else {
        this.renderer.setPixelRatio(Math.min(dpr, 1.25));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.BasicShadowMap;
        this.sunLight.castShadow = true;
        this.sunLight.shadow.mapSize.set(512, 512);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
        this.camera.far = 620;
      }
      this.camera.updateProjectionMatrix();
      return;
    }

    if (quality === 'low') {
      this.renderer.setPixelRatio(0.85);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.camera.far = 480;
    } else if (quality === 'medium') {
      // Silky 60 FPS default: DPR 1.0 + crisp contact shadows (no 2nd shadow-map scene pass!)
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.camera.far = 620;
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.BasicShadowMap;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(512, 512);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
      this.camera.far = 760;
    }
    this.camera.updateProjectionMatrix();
  }

  public setInputSuppressed(suppressed: boolean) {
    this.inputSuppressed = suppressed;
    if (suppressed) {
      this.keysHeld.clear();
      this.keysJustPressed.clear();
      this.virtualMoveX = 0;
      this.virtualMoveZ = 0;
      this.virtualJumpHeld = false;
      this.cameraPointerId = null;
      this.isDraggingCamera = false;
      this.pointerButton = -1;
    }
  }

  private rebuildResonatorSquad(fullRestore = false) {
    const prevSlots = this.squad;
    this.glbCharControllers.forEach((c) => c?.dispose());
    this.glbCharControllers = [];
    const echoBonus = this.getEquippedEchoBonuses();
    const presets = buildResonatorSquad(this.profile.name, this.profile.classId, this.profile.appearance);
    const nextSquad: SquadMemberState[] = presets.map((preset, idx) => {
      const stats = computeCharacterStats(
        preset.classId,
        this.profile.level,
        this.guildLevel,
        this.profile.weaponLevel || 1,
        this.profile.armorLevel || 1,
        {
          passiveAtkPct: echoBonus.passiveAtkPct,
          passiveCritBonus: echoBonus.passiveCritBonus,
        },
      );
      const rig = buildAnimeCharacterRig(preset.appearance, preset.classId);
      rig.root.position.set(this.px, this.py, this.pz);
      rig.root.rotation.y = this.pyaw;
      rig.root.visible = idx === this.activeSlotIndex;
      this.scene.add(rig.root);

      const slotGender =
        idx === 0
          ? this.profile.appearance.gender ?? 'female'
          : idx === 1
            ? (this.profile.appearance.gender ?? 'female') === 'female'
              ? 'male'
              : 'female'
            : 'female';
      const gender = preset.appearance.gender ?? slotGender;
      const modelFormat =
        idx === 0
          ? (this.profile.appearance.modelFormat ?? 'vrm')
          : (preset.appearance.modelFormat ?? 'vrm');
      void attachGlbCharacterAndWeapon(rig.root, rig.bodyGroup, rig.weaponPivot, {
        gender,
        modelFormat,
        customVrmUrl: idx === 0 && modelFormat !== 'glb' ? (this.customVrmUrls[gender] ?? null) : null,
        classId: preset.classId,
        appearance: preset.appearance,
        reportAsActivePlayer: idx === 0,
      }).then((ctrl) => {
        if (this.destroyed || !rig.root.parent) {
          ctrl.dispose();
          return;
        }
        const latestAppearance = this.squad[idx]?.preset.appearance ?? preset.appearance;
        ctrl.applyAppearance?.(latestAppearance);
        this.glbCharControllers[idx]?.dispose();
        this.glbCharControllers[idx] = ctrl;
      });

      const prev = prevSlots[idx];
      const hp = fullRestore || !prev ? stats.maxHp : Math.min(stats.maxHp, Math.max(1, prev.hp));
      return {
        preset,
        rig,
        hp,
        maxHp: stats.maxHp,
        cooldowns: prev ? ([...prev.cooldowns] as [number, number, number]) : [0, 0, 0],
        swapCooldown: 0,
      };
    });

    for (const old of prevSlots) {
      this.scene.remove(old.rig.root);
      old.rig.dispose();
    }

    this.squad = nextSquad;
    this.playerRig = this.squad[this.activeSlotIndex].rig;
    this.hp = this.squad[this.activeSlotIndex].hp;
    this.maxHp = this.squad[this.activeSlotIndex].maxHp;
    this.trailingHp = this.hp;
    this.cooldowns = [...this.squad[this.activeSlotIndex].cooldowns] as [number, number, number];
    this.applyWeaponTierGlow();
  }

  private getActiveClassId(): ClassId {
    return this.squad[this.activeSlotIndex]?.preset.classId ?? this.profile.classId;
  }

  private updateActiveGlbCharacter(dt: number, elapsed: number, idleOnly = false) {
    const ctrl = this.glbCharControllers[this.activeSlotIndex];
    if (!ctrl) return;
    if (idleOnly) {
      ctrl.setState('idle');
      ctrl.update(dt, {
        speed: 0,
        grounded: true,
        verticalVel: 0,
        gaitPhase: 0,
        attackTimer: 0,
        comboStep: 0,
        elapsed,
        squashX: 1,
        squashY: 1,
      });
      return;
    }

    const horizSpeed = Math.hypot(this.pvx, this.pvz);
    const animState: CharacterAnimState =
      this.dashTimer > 0
        ? 'dash'
        : this.skillAnimTimer > 0
          ? 'skill'
          : this.attackTimer > 0
            ? 'attack'
            : !this.grounded
              ? 'jump'
              : horizSpeed > 0.4
                ? 'run'
                : this.combatStanceTimer > 0
                  ? 'combat_idle'
                  : 'idle';
    ctrl.setState(animState);
    ctrl.update(dt, {
      speed: horizSpeed,
      grounded: this.grounded,
      verticalVel: this.pvy,
      gaitPhase: this.gaitPhase,
      attackTimer: this.attackTimer,
      comboStep: this.comboStep,
      elapsed,
      squashX: this.squashX,
      squashY: this.squashY,
      attackDuration: this.currentAttackDuration,
      skillAnimTimer: this.skillAnimTimer,
      activeSkillSlot: this.activeSkillSlot,
      isHeavyAttack: this.isHeavySwing,
      isAirAttack: this.isAirSwing,
      isDashing: this.dashTimer > 0,
    });
  }

  private getActiveAppearance() {
    return this.squad[this.activeSlotIndex]?.preset.appearance ?? this.profile.appearance;
  }

  public setCustomVrmFile(gender: GenderId, file: File | null) {
    const safeGender: GenderId = gender === 'male' ? 'male' : 'female';
    if (
      file &&
      (!file.name.toLowerCase().endsWith('.vrm') || file.size <= 0 || file.size > MAX_CUSTOM_VRM_BYTES)
    ) {
      return;
    }
    const prevUrl = this.customVrmUrls[safeGender];
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
    }
    if (file) {
      this.customVrmUrls[safeGender] = URL.createObjectURL(file);
      this.profile = {
        ...this.profile,
        appearance: {
          ...this.profile.appearance,
          gender: safeGender,
          modelFormat: 'vrm',
        },
      };
    } else {
      delete this.customVrmUrls[safeGender];
    }
    this.rebuildResonatorSquad(false);
  }

  public updateProfile(profile: CharacterProfile, guildLevel = 0) {
    const prevAppearance = this.profile.appearance;
    const appearanceChanged =
      JSON.stringify(profile.appearance) !== JSON.stringify(prevAppearance) ||
      profile.classId !== this.profile.classId ||
      profile.name !== this.profile.name;
    const structuralChange =
      profile.classId !== this.profile.classId ||
      (profile.appearance.gender ?? 'female') !== (prevAppearance.gender ?? 'female') ||
      (profile.appearance.modelFormat ?? 'vrm') !== (prevAppearance.modelFormat ?? 'vrm') ||
      profile.name !== this.profile.name ||
      (!this.glbCharControllers[0]?.hasGlbCharacter &&
        (profile.appearance.hairStyle !== prevAppearance.hairStyle ||
          profile.appearance.eyeStyle !== prevAppearance.eyeStyle ||
          profile.appearance.outfitStyle !== prevAppearance.outfitStyle ||
          profile.appearance.hairColor !== prevAppearance.hairColor ||
          profile.appearance.hairHighlight !== prevAppearance.hairHighlight ||
          profile.appearance.eyeColor !== prevAppearance.eyeColor ||
          profile.appearance.skinTone !== prevAppearance.skinTone ||
          profile.appearance.primaryColor !== prevAppearance.primaryColor ||
          profile.appearance.secondaryColor !== prevAppearance.secondaryColor ||
          profile.appearance.accessory !== prevAppearance.accessory));
    const auraColorChanged = profile.appearance.auraColor !== prevAppearance.auraColor;
    const prevLevel = this.profile.level;
    this.profile = profile;
    this.guildLevel = guildLevel;

    // Sync unlockedWaypoints, echoRelics & equippedEchoId from updated profile
    this.unlockedWaypoints.add('wp_sanctuary');
    if (profile.unlockedWaypoints) {
      for (const wpId of profile.unlockedWaypoints) {
        this.unlockedWaypoints.add(wpId);
      }
    }
    for (const wp of WAYPOINT_DEFINITIONS) {
      this.worldProps.setWaypointUnlocked(wp.id, this.unlockedWaypoints.has(wp.id));
    }
    if (profile.echoRelics) {
      for (const [k, v] of Object.entries(profile.echoRelics)) {
        const echoId = k as EchoId;
        if (typeof v === 'number' && v >= 1) {
          this.echoRelics[echoId] = Math.max(this.echoRelics[echoId] ?? 0, Math.min(5, Math.floor(v)));
        }
      }
    }
    this.echoRelics.wolf = Math.max(1, this.echoRelics.wolf ?? 1);
    if (
      profile.equippedEchoId &&
      profile.equippedEchoId in ECHO_DEFINITIONS &&
      ((this.echoRelics[profile.equippedEchoId] ?? 0) >= 1 || profile.equippedEchoId === 'wolf')
    ) {
      this.equippedEchoId = profile.equippedEchoId;
    }
    if (profile.bestAbyssRank && !this.abyssTrial.lastRank) {
      this.abyssTrial.lastRank = profile.bestAbyssRank;
    }

    if (appearanceChanged) {
      if (!structuralChange && this.glbCharControllers[0]?.applyAppearance) {
        if (this.squad[0]) {
          this.squad[0].preset.appearance = { ...profile.appearance };
        }
        if (this.activeSlotIndex !== 0 && this.squad[0]) {
          const prevSlot = this.squad[this.activeSlotIndex];
          if (prevSlot) prevSlot.rig.root.visible = false;
          this.activeSlotIndex = 0;
          this.playerRig = this.squad[0].rig;
          this.playerRig.root.position.set(this.px, this.py, this.pz);
          this.playerRig.root.rotation.y = this.pyaw;
          this.playerRig.root.visible = true;
        }
        this.glbCharControllers[0].applyAppearance(profile.appearance);
      } else {
        this.activeSlotIndex = 0;
        this.rebuildResonatorSquad(false);
      }

      if (structuralChange || auraColorChanged) {
        this.scene.remove(this.companionRig);
        this.companionRig.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) {
            obj.material.dispose();
          }
        });
        this.companionRig = buildCompanionSpiritRig(profile.appearance.auraColor);
        this.companionRig.visible = this.phase === 'playing' && this.companionActive;
        this.scene.add(this.companionRig);
      }
    }

    this.syncOpenedChestsFromProfile();
    this.applyWeaponTierGlow();
    this.recomputeStats(profile.level > prevLevel);
    if (profile.level > prevLevel) {
      soundEngine.playLevelUp();
      this.spawnVfxRing(this.px, this.py + 0.15, this.pz, '#fbbf24', 5.5, 0.7);
      this.spawnParticles(this.px, this.py + 1.0, this.pz, '#fde047', 22, 6.5);
    }
  }

  private getEquippedEchoBonuses() {
    return computeEchoRelicBonuses(this.equippedEchoId, this.echoRelics[this.equippedEchoId] ?? 1);
  }

  private getCoopResonanceInfo(): { nearbyAllies: number; atkBonusPct: number } {
    let nearbyAllies = 0;
    for (const r of this.remoteRigs.values()) {
      if (Math.hypot(r.x - this.px, r.z - this.pz) <= 38) {
        nearbyAllies += 1;
      }
    }
    const atkBonusPct = Math.min(24, nearbyAllies * 12);
    return { nearbyAllies, atkBonusPct };
  }

  private getPlayerStats() {
    const echoBonus = this.getEquippedEchoBonuses();
    const { atkBonusPct: coopAtkBonusPct } = this.getCoopResonanceInfo();
    const base = computeCharacterStats(
      this.getActiveClassId(),
      this.profile.level,
      this.guildLevel,
      this.profile.weaponLevel || 1,
      this.profile.armorLevel || 1,
      {
        passiveAtkPct: echoBonus.passiveAtkPct + coopAtkBonusPct,
        passiveCritBonus: echoBonus.passiveCritBonus,
      },
    );
    if (this.overdriveTimer > 0) {
      return {
        ...base,
        atk: Math.round(base.atk * 1.35),
        critChance: Math.min(0.95, base.critChance + 0.15),
        moveSpeed: base.moveSpeed * 1.22,
      };
    }
    return base;
  }

  private applyWeaponTierGlow() {
    if (!this.playerRig?.weaponGlowMat) return;
    const tier = getEquipmentTier(this.profile.weaponLevel || 1);
    const overBoost = this.overdriveTimer > 0 ? 0.85 : 0;
    const activeApp = this.getActiveAppearance();
    this.playerRig.weaponGlowMat.emissive.set(
      this.overdriveTimer > 0 ? '#fde047' : this.profile.weaponLevel >= 3 ? tier.color : activeApp.auraColor,
    );
    this.playerRig.weaponGlowMat.emissiveIntensity = tier.glowScale + overBoost;
  }

  private syncOpenedChestsFromProfile() {
    const openedSet = new Set(this.profile.chestsOpened || []);
    for (const c of this.worldProps.chests) {
      if (openedSet.has(c.id)) {
        c.opened = true;
        c.lidPivot.rotation.x = -1.65;
        c.beacon.visible = false;
      }
    }
  }

  public addPotionsFromForge(count = 1) {
    this.potions = Math.min(9, this.potions + count);
  }

  public playForgeEffect() {
    soundEngine.playForgeSuccess();
    this.applyWeaponTierGlow();
    this.spawnVfxRing(this.px, this.py + 0.18, this.pz, '#fde047', 4.6, 0.55);
    this.spawnVfxPillar(this.px, this.py, this.pz, '#fbbf24', 1.6, 4.5, 0.48);
    this.spawnParticles(this.px, this.py + 1.2, this.pz, '#fde047', 18, 6.2);
  }

  public forceReloadModelsAndTextures(mode: AssetLoaderOverrideMode = 'auto') {
    setAssetLoaderMode(mode);
    bumpAssetCacheBustNonce();
    resetAssetDiagnosticsLogs();
    clearVrmBufferCache();
    clearGlbAssetCaches();
    clearMixamoMonsterCache();
    clearAnimatedGlbMonsterCache();
    this.rebuildResonatorSquad(false);
    this.emitHudSnapshot(performance.now());
  }

  public setTimeOfDay(mode: TimeOfDay) {
    this.timeOfDay = mode;
    this.worldProps.skyMat.map = this.worldProps.skyTextures[mode];
    this.worldProps.skyMat.needsUpdate = true;

    if (mode === 'sunset') {
      this.scene.background = new THREE.Color('#f7b58d');
      this.scene.fog = new THREE.FogExp2('#f4ab86', 0.0024);
      this.sunLight.color.set('#ff9452');
      this.sunLight.intensity = 1.68;
      this.hemiLight.color.set('#fda4af');
      this.hemiLight.groundColor.set('#4a3254');
      this.hemiLight.intensity = 0.9;
      this.rimLight.color.set('#fb7185');
      this.rimLight.intensity = 0.92;
      this.worldProps.cloudMat.color.set('#ffe4d6');
    } else if (mode === 'night') {
      this.scene.background = new THREE.Color('#13213d');
      this.scene.fog = new THREE.FogExp2('#13213d', 0.0028);
      this.sunLight.color.set('#bae6fd');
      this.sunLight.intensity = 1.08;
      this.hemiLight.color.set('#38bdf8');
      this.hemiLight.groundColor.set('#18243b');
      this.hemiLight.intensity = 0.76;
      this.rimLight.color.set('#67e8f9');
      this.rimLight.intensity = 0.88;
      this.worldProps.cloudMat.color.set('#475569');
    } else {
      this.scene.background = new THREE.Color('#c7e4f8');
      this.scene.fog = new THREE.FogExp2('#c7e4f8', 0.0022);
      this.sunLight.color.set('#ffe9bd');
      this.sunLight.intensity = 1.78;
      this.hemiLight.color.set('#9fd4ff');
      this.hemiLight.groundColor.set('#476e4a');
      this.hemiLight.intensity = 1.02;
      this.rimLight.color.set('#67e8f9');
      this.rimLight.intensity = 0.78;
      this.worldProps.cloudMat.color.set('#ffffff');
    }
  }

  public cycleTimeOfDay(): TimeOfDay {
    const next: TimeOfDay = this.timeOfDay === 'day' ? 'sunset' : this.timeOfDay === 'sunset' ? 'night' : 'day';
    this.setTimeOfDay(next);
    return next;
  }

  public cycleDifficulty(): DifficultyMode {
    const prev = getDifficultyMultipliers(this.difficulty);
    const nextMode: DifficultyMode =
      this.difficulty === 'normal'
        ? 'hard'
        : this.difficulty === 'hard'
          ? 'abyss'
          : this.difficulty === 'abyss'
            ? 'nightmare'
            : 'normal';
    this.difficulty = nextMode;
    const nextMult = getDifficultyMultipliers(nextMode);
    const rules = getDifficultyCombatRules(nextMode);
    this.potions = Math.min(this.potions, rules.maxPotions);
    const ratio = nextMult.hpMult / prev.hpMult;

    for (const enemy of [...this.enemies, ...this.abyssEnemies]) {
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      const affixMult = enemy.eliteAffix ? ELITE_AFFIX_DEFINITIONS[enemy.eliteAffix].hpMult : 1;
      enemy.maxHp = Math.round(cfg.maxHp * nextMult.hpMult * affixMult);
      enemy.hp = enemy.alive ? Math.max(1, Math.min(enemy.maxHp, Math.round(enemy.hp * ratio))) : 0;
    }
    this.pushDamageNumber(this.px, this.py + 2.4, this.pz, 0, true, {
      label: `MODE: ${nextMult.label.toUpperCase()}`,
    });
    return nextMode;
  }

  private releaseBossArenaLock() {
    this.activeBossLock = null;
    this.bossBarrierMesh.visible = false;
  }

  private getActiveCombatEnemies(): EnemyEntity[] {
    return this.abyssTrial.active ? this.abyssEnemies : this.enemies;
  }

  private clearCataclysmObelisks() {
    for (const ob of this.cataclysmObelisks) {
      this.scene.remove(ob.rig.root);
      ob.rig.dispose();
    }
    this.cataclysmObelisks.length = 0;
    this.cataclysmBossId = null;
    this.cataclysmTimer = 0;
  }

  private spawnCataclysmObelisks(boss: EnemyEntity) {
    this.clearCataclysmObelisks();
    const center = boss.isAbyssTrialMob ? ABYSS_ARENA_CENTER : BOSS_ARENA_CENTER;
    const color = boss.isAbyssTrialMob ? '#e11d48' : '#ef4444';
    const stats = this.getPlayerStats();
    const obHp = Math.max(80, Math.round(stats.atk * 7.5));
    const phaseRot = boss.cataclysmTriggeredP3 ? 0.52 : 0;

    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3 + phaseRot;
      const ox = center.x + Math.cos(ang) * 11.5;
      const oz = center.z + Math.sin(ang) * 11.5;
      const oy = groundHeightAt(ox, oz);
      const rig = buildAetherObeliskRig(color);
      rig.root.position.set(ox, oy, oz);
      rig.update(0, boss.x, boss.y, boss.z, true);
      this.scene.add(rig.root);

      this.cataclysmObelisks.push({
        id: `obelisk_${i}`,
        rig,
        x: ox,
        y: oy,
        z: oz,
        hp: obHp,
        maxHp: obHp,
        alive: true,
        hitFlashTimer: 0,
        color,
      });

      this.skillVfx.triggerObeliskBeamVfx({
        fromX: ox,
        fromY: oy + 2.4,
        fromZ: oz,
        toX: boss.x,
        toY: boss.y + 2.2,
        toZ: boss.z,
        color,
      });
      this.spawnVfxRing(ox, oy + 0.16, oz, color, 4.2, 0.55);
    }

    this.cataclysmBossId = boss.id;
    this.cataclysmTimer = 11.5;
    soundEngine.playTelegraph();
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.45);
    this.pushDamageNumber(boss.x, boss.y + 4.8, boss.z, 0, true, {
      isPlayerHit: true,
      label: 'AETHER CATACLYSM · HANCURKAN 3 OBELISK!',
    });
  }

  private damageObelisksInArea(cx: number, cz: number, radius: number, damage: number, isCrit = false): boolean {
    if (this.cataclysmObelisks.length === 0) return false;
    let hitAny = false;
    for (const ob of this.cataclysmObelisks) {
      if (!ob.alive) continue;
      const d = Math.hypot(ob.x - cx, ob.z - cz);
      if (d <= radius + 1.45) {
        hitAny = true;
        ob.hp = Math.max(0, ob.hp - damage);
        ob.hitFlashTimer = 0.09;
        soundEngine.playHit(isCrit);
        this.spawnParticles(ob.x, ob.y + 2.1, ob.z, ob.color, 10, 5.8);
        this.pushDamageNumber(ob.x, ob.y + 2.9, ob.z, damage, isCrit, { label: 'OBELISK' });

        if (ob.hp <= 0) {
          ob.alive = false;
          ob.rig.update(0, 0, 0, 0, false);
          ob.rig.root.visible = false;
          this.skillVfx.triggerObeliskShatterVfx(ob.x, ob.y, ob.z, ob.color);
          soundEngine.playForteBurst();
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.36);
        }
      }
    }

    if (hitAny && this.cataclysmObelisks.length > 0 && this.cataclysmObelisks.every((o) => !o.alive)) {
      const bossList = this.getActiveCombatEnemies();
      const boss = bossList.find((e) => e.id === this.cataclysmBossId && e.alive);
      this.clearCataclysmObelisks();
      if (boss) {
        boss.stagger = 0;
        boss.staggerTimer = 5.5;
        boss.windupTimer = 0;
        boss.parryable = false;
        boss.chargeTimer = 0;
        boss.rig.telegraphRing.visible = false;
        boss.rig.parryRing.visible = false;
        boss.rig.body.scale.setScalar(1);
        const shatterDmg = Math.max(50, Math.round(boss.maxHp * 0.12));
        this.spawnVfxRing(boss.x, boss.y + 0.25, boss.z, '#fde047', 9.5, 0.65);
        this.spawnVfxPillar(boss.x, boss.y, boss.z, '#fde047', 3.2, 8.5, 0.6);
        soundEngine.playForteBurst();
        this.applyDamageToEnemy(
          boss,
          shatterDmg,
          true,
          boss.x - this.px,
          boss.z - this.pz,
          true,
          true,
          'CATACLYSM SHATTERED!',
          0,
          { isReactionDamage: true },
        );
      }
    }
    return hitAny;
  }

  private updateCataclysmObelisks(simDt: number, dt: number, elapsed: number) {
    if (this.cataclysmObelisks.length === 0) return;
    const boss = this.getActiveCombatEnemies().find((e) => e.id === this.cataclysmBossId && e.alive);
    if (!boss) {
      this.clearCataclysmObelisks();
      return;
    }

    let aliveCount = 0;
    for (const ob of this.cataclysmObelisks) {
      if (ob.hitFlashTimer > 0) {
        ob.hitFlashTimer = Math.max(0, ob.hitFlashTimer - dt);
        const on = ob.hitFlashTimer > 0;
        for (const m of ob.rig.hitFlashMaterials) {
          if (on) {
            m.emissive.setHex(0xffffff);
            m.emissiveIntensity = 1.1;
          } else {
            const baseHex = typeof m.userData?.baseEmissiveHex === 'number' ? m.userData.baseEmissiveHex : 0x000000;
            const baseInt =
              typeof m.userData?.baseEmissiveIntensity === 'number' ? m.userData.baseEmissiveIntensity : 0;
            m.emissive.setHex(baseHex);
            m.emissiveIntensity = baseInt;
          }
        }
      }
      if (ob.alive) {
        aliveCount += 1;
        ob.rig.update(elapsed, boss.x, boss.y, boss.z, true);
      }
    }

    if (aliveCount === 0) {
      this.clearCataclysmObelisks();
      return;
    }

    this.cataclysmTimer = Math.max(0, this.cataclysmTimer - simDt);
    if (this.cataclysmTimer <= 0) {
      // Detonate Arena Cataclysm Blast!
      this.skillVfx.triggerOverdriveBurst(boss.x, boss.y, boss.z, '#ef4444');
      this.spawnVfxRing(boss.x, boss.y + 0.3, boss.z, '#ef4444', 22, 0.85);
      this.spawnParticles(this.px, this.py + 1.2, this.pz, '#ef4444', 28, 9.5);
      this.cameraTrauma = 1.0;
      soundEngine.playSkill('burst');

      const protectedByAegis = this.aegisShieldTimer > 0;
      const blastDmg = Math.max(1, Math.round(this.maxHp * (protectedByAegis ? 0.2 : 0.7)));
      this.hp = Math.max(0, this.hp - blastDmg);
      this.playerHitFlash = 0.2;
      this.pushDamageNumber(this.px, this.py + 2.5, this.pz, blastDmg, true, {
        isPlayerHit: true,
        label: protectedByAegis ? 'AEGIS MENAHAN CATACLYSM!' : 'ARENA CATACLYSM BLAST!',
      });
      this.clearCataclysmObelisks();

      if (this.hp <= 0) {
        if (this.abyssTrial.active) {
          this.finishAbyssalTrial(false);
        } else {
          this.defeatDelayTimer = 0.55;
        }
      }
    }
  }

  public teleportToWaypoint(waypointId: string): boolean {
    if (this.activeBossLock || this.abyssTrial.active) {
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'ARENA TERKUNCI · TIDAK BISA TELEPORT!',
      });
      return false;
    }
    const wp = WAYPOINT_DEFINITIONS.find((w) => w.id === waypointId);
    if (!wp || (!this.unlockedWaypoints.has(waypointId) && waypointId !== 'wp_sanctuary')) {
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'WAYPOINT BELUM TERBUKA!',
      });
      return false;
    }

    this.px = wp.x;
    this.pz = wp.z + 1.8;
    this.py = groundHeightAt(this.px, this.pz);
    this.pvx = 0;
    this.pvy = 0;
    this.pvz = 0;
    this.grounded = true;
    this.isGliding = false;
    this.plungeActive = false;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;

    soundEngine.playSkill('dash');
    this.spawnVfxRing(this.px, this.py + 0.14, this.pz, wp.accentColor, 4.8, 0.58);
    this.spawnVfxPillar(this.px, this.py, this.pz, wp.accentColor, 1.8, 5.6, 0.52);
    this.spawnParticles(this.px, this.py + 1.2, this.pz, wp.accentColor, 20, 6.2);
    this.pushDamageNumber(this.px, this.py + 2.4, this.pz, 0, true, {
      label: `TELEPORT · ${wp.name.toUpperCase()}`,
    });
    return true;
  }

  public teleportToCoordinates(targetX: number, targetZ: number, label = 'TELEPORT CO-OP'): boolean {
    if (this.activeBossLock || this.abyssTrial.active) {
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'ARENA TERKUNCI · TIDAK BISA TELEPORT!',
      });
      return false;
    }

    const maxR = WORLD_PLAYABLE_RADIUS - 2;
    let tx = Number.isFinite(targetX) ? targetX : this.px;
    let tz = Number.isFinite(targetZ) ? targetZ : this.pz;
    const dist = Math.hypot(tx, tz);
    if (dist > maxR && dist > 0) {
      const s = maxR / dist;
      tx *= s;
      tz *= s;
    }

    this.px = tx;
    this.pz = tz;
    this.py = groundHeightAt(this.px, this.pz);
    this.pvx = 0;
    this.pvy = 0;
    this.pvz = 0;
    this.grounded = true;
    this.isGliding = false;
    this.plungeActive = false;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;

    soundEngine.playSkill('dash');
    this.spawnVfxRing(this.px, this.py + 0.14, this.pz, '#34d399', 5.2, 0.6);
    this.spawnVfxRing(this.px, this.py + 0.2, this.pz, '#22d3ee', 3.6, 0.45);
    this.spawnVfxPillar(this.px, this.py, this.pz, '#22d3ee', 1.9, 6.2, 0.56);
    this.spawnParticles(this.px, this.py + 1.2, this.pz, '#34d399', 20, 6.4);
    this.pushDamageNumber(this.px, this.py + 2.45, this.pz, 0, true, {
      label,
    });
    return true;
  }

  public playRallyBeaconVfx(x: number, z: number, kind: 'rally' | 'boss' | 'help' = 'rally'): void {
    const safeX = Number.isFinite(x) ? x : this.px;
    const safeZ = Number.isFinite(z) ? z : this.pz;
    const y = groundHeightAt(safeX, safeZ);
    const color = kind === 'boss' ? '#f97316' : kind === 'help' ? '#fb7185' : '#34d399';
    this.spawnVfxPillar(safeX, y, safeZ, color, 2.4, 16.0, 1.8);
    this.spawnVfxRing(safeX, y + 0.18, safeZ, color, 7.5, 1.2);
    this.skillVfx.triggerOverdriveBurst(safeX, y, safeZ, color);
    if (Math.hypot(safeX - this.px, safeZ - this.pz) <= 95) {
      this.spawnParticles(safeX, y + 1.6, safeZ, color, 22, 7.5);
    }
  }

  public setEquippedEcho(echoId: EchoId): void {
    if (!(echoId in ECHO_DEFINITIONS)) return;
    const lvl = this.echoRelics[echoId] ?? (echoId === 'wolf' ? 1 : 0);
    if (lvl < 1 && echoId !== 'wolf') {
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'ECHO RELIC BELUM TERBUKA!',
      });
      return;
    }
    this.equippedEchoId = echoId;
    this.recomputeStats(false);
    this.spawnVfxRing(this.px, this.py + 0.15, this.pz, ECHO_DEFINITIONS[echoId].color, 3.8, 0.45);
    this.pushDamageNumber(this.px, this.py + 2.4, this.pz, 0, true, {
      label: `ECHO AKTIF: ${ECHO_DEFINITIONS[echoId].shortName.toUpperCase()} Lv.${Math.max(1, lvl)}`,
    });
  }

  private disposeAbyssTrialEntities() {
    for (const e of this.abyssEnemies) {
      this.scene.remove(e.rig.root);
      if (e.rig.dispose) {
        e.rig.dispose();
      } else {
        e.rig.hitFlashMaterials.forEach((m) => m.dispose());
        (e.rig.telegraphRing.material as THREE.Material).dispose();
      }
    }
    this.abyssEnemies.length = 0;
  }

  private spawnAbyssWave(wave: 1 | 2 | 3) {
    this.disposeAbyssTrialEntities();
    this.clearCataclysmObelisks();
    const cx = ABYSS_ARENA_CENTER.x;
    const cz = ABYSS_ARENA_CENTER.z;

    if (wave === 1) {
      const specs: { archetype: EnemyArchetypeId; ox: number; oz: number; affix?: EliteAffixId }[] = [
        { archetype: 'wolf', ox: -7.5, oz: -6.5, affix: 'stormhaste' },
        { archetype: 'sentinel', ox: 7.5, oz: -7.0, affix: 'voidshield' },
        { archetype: 'wolf', ox: -4.0, oz: -3.5 },
        { archetype: 'slime', ox: 4.0, oz: -3.5 },
      ];
      specs.forEach((sp, i) => {
        const ent = this.createEnemyEntity({
          id: `abyss_w1_${i}`,
          archetype: sp.archetype,
          x: cx + sp.ox,
          z: cz + sp.oz,
          idx: i,
          eliteAffix: sp.affix ?? null,
          isAbyssTrialMob: true,
        });
        this.abyssEnemies.push(ent);
      });
    } else if (wave === 2) {
      const c1 = this.createEnemyEntity({
        id: 'abyss_w2_frostfang',
        archetype: 'frostfang',
        x: cx - 7.5,
        z: cz - 6.0,
        idx: 0,
        eliteAffix: 'glacial',
        biomeVariant: 'tundra',
        isAbyssTrialMob: true,
        customName: 'Abyssal Frostfang',
        customTitle: 'Champion · Wave 2/3',
      });
      const c2 = this.createEnemyEntity({
        id: 'abyss_w2_tidewarden',
        archetype: 'tidewarden',
        x: cx + 7.5,
        z: cz - 6.0,
        idx: 1,
        eliteAffix: 'stormhaste',
        isAbyssTrialMob: true,
        customName: 'Abyssal Tide Warden',
        customTitle: 'Champion · Wave 2/3',
      });
      this.abyssEnemies.push(c1, c2);
    } else {
      const overlord = this.createEnemyEntity({
        id: 'abyss_w3_overlord',
        archetype: 'boss',
        x: cx,
        z: cz - 6.5,
        idx: 0,
        eliteAffix: 'emberbrand',
        isAbyssTrialMob: true,
        customName: 'Abyssal Overlord Malakor',
        customTitle: 'Penguasa Spire · Wave 3/3',
      });
      this.abyssEnemies.push(overlord);
    }

    this.abyssTrial.wave = wave;
    this.abyssTrial.enemiesRemaining = this.abyssEnemies.length;
    for (const e of this.abyssEnemies) {
      this.spawnVfxRing(e.x, e.y + 0.2, e.z, '#e11d48', 4.6, 0.52);
    }
  }

  public startAbyssalTrial(): boolean {
    if (this.activeBossLock || this.abyssTrial.active || this.hp <= 0) {
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'TIDAK BISA MEMULAI TRIAL SEKARANG!',
      });
      return false;
    }

    this.resetCombatTransientState();
    this.clearCataclysmObelisks();
    for (const e of this.enemies) {
      e.rig.root.visible = false;
    }

    this.recomputeStats(true);
    this.px = ABYSS_ARENA_CENTER.x;
    this.pz = ABYSS_ARENA_CENTER.z + 10.5;
    this.py = groundHeightAt(this.px, this.pz);
    this.pvx = 0;
    this.pvy = 0;
    this.pvz = 0;
    this.pyaw = Math.PI;
    this.camYaw = 0;
    this.grounded = true;
    this.isGliding = false;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;

    this.abyssElapsed = 0;
    this.abyssWavesCleared = 0;
    this.abyssTrial = {
      active: true,
      wave: 1,
      totalWaves: 3,
      remainingSeconds: 180,
      timeLimitSeconds: 180,
      enemiesRemaining: 0,
      lastRank: this.abyssTrial.lastRank ?? null,
    };

    this.spawnAbyssWave(1);

    const cy = groundHeightAt(ABYSS_ARENA_CENTER.x, ABYSS_ARENA_CENTER.z);
    this.bossBarrierMesh.position.set(ABYSS_ARENA_CENTER.x, cy + 4.1, ABYSS_ARENA_CENTER.z);
    this.bossBarrierMesh.scale.set(ABYSS_ARENA_RADIUS, 1, ABYSS_ARENA_RADIUS);
    this.bossBarrierMat.color.set('#e11d48');
    this.bossBarrierMesh.visible = true;

    soundEngine.playOverdrive();
    this.spawnVfxRing(this.px, this.py + 0.2, this.pz, '#e11d48', 7.5, 0.65);
    this.spawnParticles(this.px, this.py + 1.4, this.pz, '#fb7185', 24, 7.5);
    this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, {
      label: 'ABYSSAL SPIRE · WAVE 1/3!',
    });
    return true;
  }

  private finishAbyssalTrial(cleared: boolean) {
    if (!this.abyssTrial.active) return;
    const elapsedSec = Math.round(this.abyssElapsed * 10) / 10;
    const wavesCleared = cleared ? 3 : this.abyssWavesCleared;
    const res = computeAbyssRank({
      cleared,
      elapsedSeconds: elapsedSec,
    });

    this.disposeAbyssTrialEntities();
    this.clearCataclysmObelisks();
    this.resetCombatTransientState();
    this.bossBarrierMesh.visible = false;

    this.abyssTrial = {
      active: false,
      wave: 0,
      totalWaves: 3,
      remainingSeconds: 0,
      timeLimitSeconds: 180,
      enemiesRemaining: 0,
      lastRank: res.rank,
    };

    for (const e of this.enemies) {
      e.rig.root.visible = e.alive && this.phase !== 'customizing';
    }

    this.px = ABYSSAL_RIFT_CENTER.x;
    this.pz = -6;
    this.py = groundHeightAt(this.px, this.pz);
    this.pvx = 0;
    this.pvy = 0;
    this.pvz = 0;
    this.grounded = true;
    this.isGliding = false;
    this.defeatDelayTimer = -1;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;

    if (cleared) {
      let targetEcho: EchoId | null = null;
      if ((this.echoRelics.boss ?? 0) < 5) {
        targetEcho = 'boss';
      } else {
        const fallbackCandidates: EchoId[] = ['golem', 'sentinel', 'wolf'];
        let lowestLvl = 5;
        for (const cand of fallbackCandidates) {
          const lvl = this.echoRelics[cand] ?? (cand === 'wolf' ? 1 : 0);
          if (lvl < lowestLvl) {
            lowestLvl = lvl;
            targetEcho = cand;
          }
        }
      }
      if (targetEcho) {
        const prevLvl = this.echoRelics[targetEcho] ?? (targetEcho === 'wolf' ? 1 : 0);
        const nextLvl = Math.min(5, prevLvl + 1);
        this.echoRelics = { ...this.echoRelics, [targetEcho]: nextLvl };
        this.callbacks.onEchoRelicDropped?.({ echoId: targetEcho, newLevel: nextLvl });
        this.pushDamageNumber(this.px, this.py + 3.1, this.pz, 0, true, {
          label: `ECHO RELIC NAIK! ${ECHO_DEFINITIONS[targetEcho].shortName.toUpperCase()} Lv.${nextLvl}`,
        });
      }
    }

    this.recomputeStats(true);

    const bannerColor = cleared ? '#fde047' : '#fb7185';
    if (cleared) {
      soundEngine.playLevelUp();
    } else {
      soundEngine.playSkill('dash');
    }
    this.spawnVfxRing(this.px, this.py + 0.2, this.pz, bannerColor, 6.5, 0.7);
    this.spawnVfxPillar(this.px, this.py, this.pz, bannerColor, 2.2, 6.8, 0.6);
    this.spawnParticles(this.px, this.py + 1.4, this.pz, bannerColor, 24, 7.2);
    this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, {
      label: cleared ? `ABYSS CLEARED · RANK ${res.rank}!` : `ABYSS TRIAL SELESAI · RANK ${res.rank}`,
    });

    this.goldEarnedSession += res.goldReward;
    this.callbacks.onProgressionEvent({
      xpGain: res.xpReward,
      goldGain: res.goldReward,
      guildExp: cleared ? 160 : 30,
    });
    this.callbacks.onAbyssalTrialCompleted?.({
      cleared,
      rank: res.rank,
      elapsedSeconds: elapsedSec,
      wavesCleared,
      goldGain: res.goldReward,
      xpGain: res.xpReward,
    });
  }

  public abandonAbyssalTrial(): void {
    if (!this.abyssTrial.active) return;
    this.disposeAbyssTrialEntities();
    this.clearCataclysmObelisks();
    this.resetCombatTransientState();
    this.bossBarrierMesh.visible = false;

    this.abyssTrial = {
      ...this.abyssTrial,
      active: false,
      wave: 0,
      remainingSeconds: 0,
      enemiesRemaining: 0,
    };

    for (const e of this.enemies) {
      e.rig.root.visible = e.alive && this.phase !== 'customizing';
    }

    this.px = ABYSSAL_RIFT_CENTER.x;
    this.pz = -6;
    this.py = groundHeightAt(this.px, this.pz);
    this.pvx = 0;
    this.pvy = 0;
    this.pvz = 0;
    this.grounded = true;
    this.isGliding = false;
    this.defeatDelayTimer = -1;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;
    this.recomputeStats(true);

    this.spawnVfxRing(this.px, this.py + 0.16, this.pz, '#a855f7', 4.5, 0.5);
    this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
      label: 'ABYSSAL TRIAL DIBATALKAN',
    });
  }

  private updateAbyssalTrial(simDt: number, dt: number, elapsed: number) {
    if (!this.abyssTrial.active) return;

    const cy = groundHeightAt(ABYSS_ARENA_CENTER.x, ABYSS_ARENA_CENTER.z);
    this.bossBarrierMesh.position.set(ABYSS_ARENA_CENTER.x, cy + 4.1, ABYSS_ARENA_CENTER.z);
    this.bossBarrierMesh.scale.set(ABYSS_ARENA_RADIUS, 1, ABYSS_ARENA_RADIUS);
    this.bossBarrierMesh.rotation.y += dt * 0.35;
    this.bossBarrierMat.color.set('#e11d48');
    this.bossBarrierMat.opacity = 0.28 + Math.sin(elapsed * 5.0) * 0.08;
    this.bossBarrierMesh.visible = true;

    this.abyssElapsed += simDt;
    this.abyssTrial.remainingSeconds = Math.max(0, this.abyssTrial.remainingSeconds - simDt);
    if (this.abyssTrial.remainingSeconds <= 0) {
      this.finishAbyssalTrial(false);
      return;
    }

    let aliveCount = 0;
    for (const e of this.abyssEnemies) {
      if (e.alive) aliveCount += 1;
    }
    this.abyssTrial.enemiesRemaining = aliveCount;

    if (aliveCount === 0) {
      if (this.abyssTrial.wave === 1) {
        this.abyssWavesCleared = 1;
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.25));
        this.mp = Math.min(this.maxMp, this.mp + 30);
        this.spawnAbyssWave(2);
        soundEngine.playOverdrive();
        this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, {
          label: 'WAVE 2/3 · DUAL ABYSS CHAMPIONS!',
        });
      } else if (this.abyssTrial.wave === 2) {
        this.abyssWavesCleared = 2;
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.3));
        this.mp = Math.min(this.maxMp, this.mp + 40);
        this.spawnAbyssWave(3);
        soundEngine.playOverdrive();
        this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, {
          label: 'FINAL WAVE 3/3 · ABYSSAL OVERLORD!',
        });
      } else if (this.abyssTrial.wave === 3) {
        this.abyssWavesCleared = 3;
        this.finishAbyssalTrial(true);
      }
    }
  }

  private clearPlayerDebuffs() {
    this.exhaustedTimer = 0;
    this.swapLockTimer = 0;
    this.healChannelTimer = 0;
    this.burnTimer = 0;
    this.burnTickAccum = 0;
    this.frostbiteTimer = 0;
    this.shockTimer = 0;
    this.gravityTimer = 0;
    for (const hz of this.hazardZones) {
      hz.active = false;
      hz.mesh.visible = false;
    }
  }

  public triggerOverdriveFromUi() {
    if (this.phase === 'playing' && !this.inputSuppressed) this.tryActivateOverdrive();
  }

  public triggerInteractFromUi() {
    if (this.phase === 'playing' && !this.inputSuppressed) this.tryInteract();
  }

  public triggerSwapResonator(slot: 0 | 1 | 2) {
    if (this.phase === 'playing' && !this.inputSuppressed) this.swapToResonatorSlot(slot);
  }

  public triggerSwapNextResonator() {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    const next = ((this.activeSlotIndex + 1) % 3) as 0 | 1 | 2;
    this.swapToResonatorSlot(next);
  }

  public triggerEchoFromUi() {
    if (this.phase === 'playing' && !this.inputSuppressed) this.tryCastEchoSummon();
  }

  private swapToResonatorSlot(slot: 0 | 1 | 2) {
    if (this.swapLockTimer > 0) {
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, { label: 'TERKUNCI HITSTUN!' });
      return;
    }
    if (slot === this.activeSlotIndex || !this.squad[slot]) return;
    const targetMember = this.squad[slot];
    if (targetMember.swapCooldown > 0 || targetMember.hp <= 0) return;

    // Save outgoing resonator state
    const outgoing = this.squad[this.activeSlotIndex];
    if (outgoing) {
      outgoing.hp = this.hp;
      outgoing.cooldowns = [...this.cooldowns] as [number, number, number];
      outgoing.swapCooldown = 1.1;
      outgoing.rig.root.visible = false;
    }

    // Activate incoming resonator instantaneously (0ms cached rig swap!)
    this.activeSlotIndex = slot;
    this.playerRig = targetMember.rig;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;
    this.playerRig.root.visible = true;
    this.hp = targetMember.hp;
    this.maxHp = targetMember.maxHp;
    this.trailingHp = this.hp;
    this.cooldowns = [...targetMember.cooldowns] as [number, number, number];
    this.invulnTimer = Math.max(this.invulnTimer, 0.4);
    this.applyWeaponTierGlow();

    const accent = targetMember.preset.appearance.auraColor;
    const concertoReady = this.concertoGauge >= 100;

    if (concertoReady) {
      // WUTHERING WAVES CONCERTO INTRO SKILL!
      this.concertoGauge = 0;
      this.forteGauge = Math.min(100, this.forteGauge + 30);
      this.heroSpinTimer = 0.34;
      this.cameraZoomPunch = Math.max(this.cameraZoomPunch, 1.65);
      this.fovBoost = Math.max(this.fovBoost, 5.5);
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.42);
      soundEngine.playIntroSkill();

      const startX = this.px;
      const startY = this.py;
      const startZ = this.pz;
      this.weaponTrails.spawnAfterimage({
        x: startX,
        y: startY,
        z: startZ,
        yaw: this.pyaw,
        colorHex: accent,
        heightScale: targetMember.preset.appearance.heightScale,
      });

      this.autoFaceAndLunge(11.0, 2.2);
      this.callbacks.onSkillBroadcast({
        effectType: 'intro_qte',
        vfxColor: accent,
        x: this.px,
        y: this.py,
        z: this.pz,
        yaw: this.pyaw,
        classId: targetMember.preset.classId,
      });
      this.spawnVfxRing(this.px, this.py + 0.2, this.pz, accent, 6.8, 0.58);
      this.spawnVfxRing(this.px, this.py + 0.24, this.pz, '#fde047', 4.6, 0.42);
      this.spawnVfxPillar(this.px, this.py, this.pz, accent, 2.8, 6.5, 0.55);
      this.spawnSlashArc({ color: accent, yaw: this.pyaw, sweepDir: 1, tiltX: 0.28, tiltZ: 0.2, scale: 1.75, duration: 0.28 });
      this.spawnSlashArc({ color: '#fde047', yaw: this.pyaw + Math.PI, sweepDir: -1, tiltX: -0.28, tiltZ: -0.2, scale: 1.55, duration: 0.25 });
      this.spawnParticles(this.px, this.py + 1.2, this.pz, accent, 26, 8.2);
      this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, {
        label: `INTRO SKILL · ${targetMember.preset.name.toUpperCase()}!`,
      });

      this.tryParryNearbyEnemy(true);
      const stats = this.getPlayerStats();
      this.damageObelisksInArea(this.px, this.pz, 6.8, Math.round(stats.atk * 2.5), true);
      for (const enemy of this.getActiveCombatEnemies()) {
        if (!enemy.alive) continue;
        const dx = enemy.x - this.px;
        const dz = enemy.z - this.pz;
        const cfg = ENEMY_ARCHETYPES[enemy.archetype];
        if (Math.hypot(dx, dz) <= 6.8 + cfg.radius) {
          const res = this.computePlayerDamage(stats.atk, cfg.def, 2.65, Math.min(1, stats.critChance + 0.35));
          this.applyDamageToEnemy(enemy, res.damage, true, dx, dz, true, true, 'INTRO!', 62);
        }
      }
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
    } else {
      soundEngine.playSkill('dash');
      this.spawnVfxRing(this.px, this.py + 0.16, this.pz, accent, 3.2, 0.35);
      this.spawnParticles(this.px, this.py + 1.1, this.pz, accent, 14, 5.0);
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        label: `SWAP · ${targetMember.preset.name}`,
      });
    }
  }

  private tryCastEchoSummon() {
    if (this.echoCooldown > 0) return;
    const def = ECHO_DEFINITIONS[this.equippedEchoId];
    const echoBonus = this.getEquippedEchoBonuses();
    this.echoCooldown = echoBonus.cooldown;
    this.combatStanceTimer = 4.2;
    this.skillAnimTimer = 0.52;
    this.activeSkillSlot = 0;
    this.glbCharControllers[this.activeSlotIndex]?.setState('skill', true);
    soundEngine.playEchoSummon();

    this.autoFaceAndLunge(12, 0);
    const fx = Math.sin(this.pyaw);
    const fz = Math.cos(this.pyaw);
    this.activeEchoDirX = fx;
    this.activeEchoDirZ = fz;

    if (this.activeEchoPhantom) {
      this.scene.remove(this.activeEchoPhantom.root);
      this.activeEchoPhantom.dispose();
    }
    const phantom = buildEchoPhantomMesh(this.equippedEchoId, def.color);
    const ex = this.px + fx * 1.8;
    const ez = this.pz + fz * 1.8;
    const ey = groundHeightAt(ex, ez);
    phantom.root.position.set(ex, ey, ez);
    phantom.root.rotation.y = this.pyaw;
    this.scene.add(phantom.root);
    this.activeEchoPhantom = phantom;
    this.activeEchoTimer = 1.35;

    this.callbacks.onSkillBroadcast({
      effectType: 'echo_summon',
      vfxColor: def.color,
      x: ex,
      y: ey,
      z: ez,
      yaw: this.pyaw,
      classId: this.getActiveClassId(),
    });

    this.spawnVfxRing(ex, ey + 0.2, ez, def.color, echoBonus.radius, 0.56);
    this.spawnVfxPillar(ex, ey, ez, def.color, 2.2, 5.4, 0.48);
    this.spawnParticles(ex, ey + 1.4, ez, def.color, 24, 7.8);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.34);
    this.pushDamageNumber(this.px, this.py + 2.5, this.pz, 0, true, {
      label: `${def.name.toUpperCase()} Lv.${echoBonus.level}`,
    });

    const impactX = this.px + fx * 3.2;
    const impactZ = this.pz + fz * 3.2;
    const stats = this.getPlayerStats();
    const echoElem = ECHO_ELEMENTS[this.equippedEchoId];
    let hitAny = this.damageObelisksInArea(
      impactX,
      impactZ,
      echoBonus.radius,
      Math.round(stats.atk * echoBonus.damageMultiplier),
      true,
    );
    for (const enemy of this.getActiveCombatEnemies()) {
      if (!enemy.alive) continue;
      const dx = enemy.x - impactX;
      const dz = enemy.z - impactZ;
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      if (Math.hypot(dx, dz) <= echoBonus.radius + cfg.radius) {
        const res = this.computePlayerDamage(stats.atk, cfg.def, echoBonus.damageMultiplier, stats.critChance + 0.15);
        this.applyDamageToEnemy(enemy, res.damage, res.isCrit, dx, dz, true, true, 'ECHO!', echoBonus.staggerDamage, {
          element: echoElem,
        });
        hitAny = true;
      }
    }
    if (hitAny) {
      this.concertoGauge = Math.min(100, this.concertoGauge + 22);
      this.forteGauge = Math.min(100, this.forteGauge + 18);
    }
  }

  private tryParryNearbyEnemy(wide = false): boolean {
    const stats = this.getPlayerStats();
    const rules = getDifficultyCombatRules(this.difficulty);
    const reach = wide ? 6.6 : 4.8;
    let parried = false;

    for (const enemy of this.getActiveCombatEnemies()) {
      if (!enemy.alive || !enemy.parryable || enemy.windupTimer <= 0) continue;
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      const progress = 1 - Math.max(0, enemy.windupTimer / cfg.windupDuration);
      if (progress < rules.parryWindowStart) continue;
      const dx = enemy.x - this.px;
      const dz = enemy.z - this.pz;
      if (Math.hypot(dx, dz) <= reach + cfg.radius) {
        const res = computeParryResult(stats.atk, enemy.maxStagger, enemy.archetype === 'boss');
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
        enemy.rig.body.scale.setScalar(1);
        enemy.cooldownTimer = Math.max(enemy.cooldownTimer, 2.2);

        this.concertoGauge = Math.min(100, this.concertoGauge + res.concertoGain);
        this.forteGauge = Math.min(100, this.forteGauge + res.forteGain);
        this.aetherGauge = Math.min(100, this.aetherGauge + 18);
        this.invulnTimer = Math.max(this.invulnTimer, 0.55);
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.085);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.45);

        soundEngine.playParry();
        this.spawnVfxRing(enemy.x, enemy.y + 0.25, enemy.z, '#fde047', 5.8, 0.52);
        this.spawnVfxPillar(enemy.x, enemy.y, enemy.z, '#fef08a', 2.0, 6.2, 0.45);
        this.spawnParticles(enemy.x, enemy.y + 1.4, enemy.z, '#fde047', 26, 8.8);
        this.applyDamageToEnemy(enemy, res.damage, true, dx, dz, true, true, 'PARRY!', res.staggerBreak);
        parried = true;
      }
    }
    return parried;
  }

  private recomputeStats(fullRestore = false) {
    const stats = this.getPlayerStats();
    const echoBonus = this.getEquippedEchoBonuses();
    this.maxHp = stats.maxHp;
    this.maxMp = stats.maxMp;
    for (const member of this.squad) {
      const mStats = computeCharacterStats(
        member.preset.classId,
        this.profile.level,
        this.guildLevel,
        this.profile.weaponLevel || 1,
        this.profile.armorLevel || 1,
        {
          passiveAtkPct: echoBonus.passiveAtkPct,
          passiveCritBonus: echoBonus.passiveCritBonus,
        },
      );
      member.maxHp = mStats.maxHp;
      if (fullRestore) member.hp = mStats.maxHp;
      else member.hp = Math.min(member.hp, mStats.maxHp);
    }
    if (fullRestore) {
      this.hp = this.maxHp;
      this.trailingHp = this.maxHp;
      this.mp = this.maxMp;
      this.stamina = this.maxStamina;
    } else {
      this.hp = Math.min(this.hp, this.maxHp);
      this.mp = Math.min(this.mp, this.maxMp);
    }
  }

  private resetCombatTransientState() {
    this.clearPlayerDebuffs();
    this.overdriveTimer = 0;
    this.aegisShieldTimer = 0;
    this.pendingDelayedAoEs.length = 0;
    this.counterBoostTimer = 0;
    this.slowMoTimer = 0;
    this.hitComboCount = 0;
    this.hitComboDecayTimer = 0;
    this.attackTimer = 0;
    this.isHeavySwing = false;
    this.isAirSwing = false;
    this.plungeActive = false;
    this.activeSkillSlot = 0;
    this.cameraZoomPunch = 0;
    this.cameraRoll = 0;
    this.weaponTrails?.breakTrail();
    this.heavyCooldown = 0;
    this.dashTimer = 0;
    this.dashState = createInitialDashState();
    this.dashCooldown = 0;
    this.invulnTimer = 0;
    this.lockedEnemyId = null;
    this.playerHitFlash = 0;
    this.targetReticle.visible = false;
    this.floatingDamages.length = 0;
    for (const m of this.playerRig.hitFlashMaterials) {
      m.emissive.setHex(0x000000);
      m.emissiveIntensity = 0;
    }
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const sw of this.shockWaves) {
      sw.active = false;
      sw.mesh.visible = false;
    }
    for (const f of this.fallingStrikes) {
      f.active = false;
      f.mesh.visible = false;
    }
    this.applyWeaponTierGlow();
  }

  public respawnPlayerAtSanctuary() {
    if (this.abyssTrial.active) {
      this.abandonAbyssalTrial();
    }
    this.clearCataclysmObelisks();
    this.releaseBossArenaLock();
    this.resetCombatTransientState();
    this.px = 0;
    this.pz = 4.5;
    this.py = groundHeightAt(this.px, this.pz);
    this.pvx = 0;
    this.pvy = 0;
    this.pvz = 0;
    this.pyaw = Math.PI;
    this.camYaw = 0;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;
    this.recomputeStats(true);
    this.potions = getDifficultyCombatRules(this.difficulty).startPotions;
    this.cooldowns = [0, 0, 0];
    this.defeatDelayTimer = -1;
    this.spawnVfxRing(this.px, this.py + 0.1, this.pz, '#38bdf8', 4.0, 0.55);
  }

  public teleportToZone(zone: 'sanctuary' | 'sakura' | 'ruins' | 'caldera') {
    if (this.activeBossLock || this.abyssTrial.active) {
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'ARENA TERKUNCI · TIDAK BISA TELEPORT!',
      });
      return;
    }
    if (zone === 'sanctuary') {
      this.px = 0;
      this.pz = 4.5;
      this.pyaw = Math.PI;
    } else if (zone === 'sakura') {
      this.px = 18;
      this.pz = -8;
      this.pyaw = Math.PI * 0.75;
    } else if (zone === 'ruins') {
      this.px = -24;
      this.pz = -10;
      this.pyaw = -Math.PI * 0.75;
    } else {
      this.px = 0;
      this.pz = -44;
      this.pyaw = Math.PI;
    }
    this.py = groundHeightAt(this.px, this.pz);
    this.pvy = 0;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pyaw;
    this.spawnVfxRing(this.px, this.py + 0.12, this.pz, '#a78bfa', 3.8, 0.5);
    this.spawnParticles(this.px, this.py + 1.0, this.pz, '#c4b5fd', 14, 4.5);
  }

  public toggleCompanion(): boolean {
    this.companionActive = !this.companionActive;
    this.companionRig.visible = this.companionActive;
    if (this.companionActive) {
      soundEngine.playSkill('heal');
      this.spawnParticles(this.px, this.py + 1.6, this.pz, this.profile.appearance.auraColor, 14, 3.5);
    }
    return this.companionActive;
  }

  public triggerSkillFromUi(slot: 1 | 2 | 3) {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.tryCastSkill(slot);
  }

  public triggerAttackFromUi() {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.attackBufferTimer = 0.16;
  }

  public triggerHeavyAttackFromUi() {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.tryHeavyBreaker();
  }

  public triggerPotionFromUi() {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.usePotion();
  }

  public triggerDashFromUi() {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.tryDash();
  }

  public triggerCycleLockTarget() {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.cycleTargetLock();
  }

  public setVirtualMoveInput(x: number, z: number): void {
    const safeX = Number.isFinite(x) ? x : 0;
    const safeZ = Number.isFinite(z) ? z : 0;
    const len = Math.hypot(safeX, safeZ);
    if (len > 1) {
      this.virtualMoveX = safeX / len;
      this.virtualMoveZ = safeZ / len;
    } else if (len < 0.04) {
      this.virtualMoveX = 0;
      this.virtualMoveZ = 0;
    } else {
      this.virtualMoveX = safeX;
      this.virtualMoveZ = safeZ;
    }
  }

  public triggerJumpOrGlidePress(): void {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.virtualJumpHeld = true;
    this.jumpBufferTimer = 0.16;
  }

  public triggerJumpOrGlideRelease(): void {
    this.virtualJumpHeld = false;
    if (this.pvy > 4.0) {
      this.pvy *= 0.48;
    }
  }

  // Zero-React-overhead fast path for remote player movement packets
  public updateRemotePlayerTransform(p: RemotePlayerState) {
    const existing = this.remoteRigs.get(p.id);
    if (!existing) return;
    existing.targetX = p.x;
    existing.targetY = p.y;
    existing.targetZ = p.z;
    existing.targetYaw = p.yaw;
    if (existing.remoteActionTimer <= 0 || p.animState === 'attack' || p.animState === 'skill' || p.animState === 'dash') {
      existing.animState = p.animState;
    }
    if (p.comboStep !== undefined && existing.remoteActionTimer <= 0) {
      existing.comboStep = p.comboStep || 1;
    }
    existing.name = p.name;
    existing.guildTag = p.guildTag;
    existing.level = p.level;
  }

  public syncRemotePlayers(players: RemotePlayerState[]) {
    const activeIds = new Set(players.map((p) => p.id));
    for (const [id, entry] of this.remoteRigs.entries()) {
      if (!activeIds.has(id)) {
        entry.disposed = true;
        entry.glbCtrl?.dispose();
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remoteRigs.delete(id);
      }
    }

    const attachRemoteVrm = (p: RemotePlayerState, entry: RemoteRigEntry) => {
      let activeVrmCount = 0;
      for (const r of this.remoteRigs.values()) {
        if (r.vrmAssigned) activeVrmCount += 1;
      }
      if (activeVrmCount >= 4) return;
      entry.vrmAssigned = true;
      void attachGlbCharacterAndWeapon(entry.rig.root, entry.rig.bodyGroup, entry.rig.weaponPivot, {
        gender: p.appearance.gender ?? 'female',
        modelFormat: 'vrm',
        classId: p.classId,
        appearance: p.appearance,
      }).then((ctrl) => {
        if (this.destroyed || entry.disposed || this.remoteRigs.get(p.id) !== entry) {
          ctrl.dispose();
          return;
        }
        entry.glbCtrl = ctrl;
      });
    };

    for (const p of players) {
      const sig = `${p.classId}:${JSON.stringify(p.appearance)}`;
      const existing = this.remoteRigs.get(p.id);
      if (!existing) {
        const rig = buildAnimeCharacterRig(p.appearance, p.classId);
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw;
        rig.root.visible = this.phase !== 'customizing';
        this.scene.add(rig.root);
        const entry: RemoteRigEntry = {
          rig,
          profileSignature: sig,
          targetX: p.x,
          targetY: p.y,
          targetZ: p.z,
          targetYaw: p.yaw,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          animState: p.animState,
          comboStep: p.comboStep ?? 1,
          remoteActionTimer: 0,
          gaitPhase: 0,
          name: p.name,
          guildTag: p.guildTag,
          level: p.level,
        };
        this.remoteRigs.set(p.id, entry);
        attachRemoteVrm(p, entry);
      } else if (existing.profileSignature !== sig) {
        existing.disposed = true;
        existing.glbCtrl?.dispose();
        this.scene.remove(existing.rig.root);
        existing.rig.dispose();

        const rig = buildAnimeCharacterRig(p.appearance, p.classId);
        rig.root.position.set(existing.x, existing.y, existing.z);
        rig.root.rotation.y = existing.yaw;
        rig.root.visible = this.phase !== 'customizing';
        this.scene.add(rig.root);
        const nextEntry: RemoteRigEntry = {
          rig,
          profileSignature: sig,
          targetX: p.x,
          targetY: p.y,
          targetZ: p.z,
          targetYaw: p.yaw,
          x: existing.x,
          y: existing.y,
          z: existing.z,
          yaw: existing.yaw,
          animState: p.animState,
          comboStep: p.comboStep ?? existing.comboStep,
          remoteActionTimer: existing.remoteActionTimer,
          gaitPhase: existing.gaitPhase,
          name: p.name,
          guildTag: p.guildTag,
          level: p.level,
        };
        this.remoteRigs.set(p.id, nextEntry);
        attachRemoteVrm(p, nextEntry);
      } else {
        existing.targetX = p.x;
        existing.targetY = p.y;
        existing.targetZ = p.z;
        existing.targetYaw = p.yaw;
        if (
          existing.remoteActionTimer <= 0 ||
          p.animState === 'attack' ||
          p.animState === 'skill' ||
          p.animState === 'dash'
        ) {
          existing.animState = p.animState;
        }
        if (p.comboStep !== undefined && existing.remoteActionTimer <= 0) {
          existing.comboStep = p.comboStep || 1;
        }
        existing.name = p.name;
        existing.guildTag = p.guildTag;
        existing.level = p.level;
      }
    }
  }

  private applySyncedBossToEntity(
    entity: EnemyEntity,
    sync: { hp: number; maxHp: number; alive: boolean },
  ) {
    entity.maxHp = sync.maxHp;
    entity.hp = sync.hp;
    if (!sync.alive && entity.alive) {
      entity.alive = false;
      entity.koTimer = 0.65;
      entity.rig.telegraphRing.visible = false;
      entity.rig.parryRing.visible = false;
      entity.parryable = false;
      entity.windupTimer = 0;
      if (this.cataclysmBossId === entity.id) {
        this.clearCataclysmObelisks();
      }
      if (this.activeBossLock === entity.archetype) {
        this.releaseBossArenaLock();
      }
      const isMainBoss = entity.archetype === 'boss';
      this.spawnVfxRing(entity.x, entity.y + 0.2, entity.z, '#fbbf24', isMainBoss ? 11 : 8, 0.8);
      this.spawnParticles(entity.x, entity.y + (isMainBoss ? 3.0 : 1.8), entity.z, '#f97316', 28, 10);
      soundEngine.playLevelUp();
    } else if (sync.alive && !entity.alive) {
      entity.alive = true;
      entity.koTimer = 0;
      entity.x = entity.homeX;
      entity.z = entity.homeZ;
      entity.y = groundHeightAt(entity.homeX, entity.homeZ);
      entity.vx = 0;
      entity.vz = 0;
      entity.staggerTimer = 0;
      entity.attackCounter = 0;
      entity.enrageSummoned = false;
      entity.cataclysmTriggeredP2 = false;
      entity.cataclysmTriggeredP3 = false;
      entity.primedElement = null;
      entity.primedTimer = 0;
      entity.shadowMarks = 0;
      entity.comboHitsLeft = 0;
      entity.delayedSlam = false;
      entity.delayHoldTimer = 0;
      entity.windupTimer = 0;
      entity.parryable = false;
      entity.attackAnimTimer = 0;
      entity.smoothSpeed = 0;
      entity.stagger = entity.maxStagger;
      entity.rig.root.position.set(entity.x, entity.y, entity.z);
      entity.rig.root.visible = !this.abyssTrial.active && this.phase !== 'customizing';
      entity.rig.body.position.set(0, 0, 0);
      entity.rig.body.rotation.set(0, 0, 0);
      entity.rig.body.scale.setScalar(1);
    }
  }

  public syncBossFromServer(boss: WorldBossSyncState) {
    this.bossSyncedState = boss;
    if (this.bossEntity) {
      this.applySyncedBossToEntity(this.bossEntity, boss);
    }
    if (boss.regionalBosses && boss.regionalBosses.length > 0) {
      for (const entry of boss.regionalBosses) {
        const targetBoss = this.enemies.find(
          (e) => !e.isAbyssTrialMob && e.archetype === entry.id,
        );
        if (targetBoss) {
          this.applySyncedBossToEntity(targetBoss, entry);
        }
      }
    }
  }

  public playRemoteSkillVfx(evt: {
    playerId?: string;
    effectType: string;
    vfxColor: string;
    x: number;
    y: number;
    z: number;
    yaw?: number;
    comboStep?: number;
    classId?: ClassId;
  }) {
    if (evt.playerId) {
      const entry = this.remoteRigs.get(evt.playerId);
      if (entry) {
        entry.animState = evt.effectType === 'basic_slash' ? 'attack' : 'skill';
        entry.comboStep = evt.comboStep ?? 1;
        entry.remoteActionTimer = 0.42;
        if (evt.yaw !== undefined) {
          entry.targetYaw = evt.yaw;
        }
        entry.glbCtrl?.setState(entry.animState as CharacterAnimState, true);
      }
    }

    if (Math.hypot(evt.x - this.px, evt.z - this.pz) > 95) {
      return;
    }

    const yaw = evt.yaw ?? 0;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);

    if (evt.effectType === 'basic_slash') {
      const step = evt.comboStep ?? 1;
      this.spawnSlashArc({
        color: evt.vfxColor,
        yaw,
        sweepDir: step % 2 === 0 ? -1 : 1,
        tiltX: step === 5 ? 0.16 : 0.28,
        tiltZ: 0.2,
        scale: step >= 5 ? 1.55 : 1.3,
        duration: 0.24,
        x: evt.x,
        y: evt.y + 1.15,
        z: evt.z,
      });
      if (step >= 5) {
        this.spawnVfxRing(evt.x, evt.y + 0.15, evt.z, evt.vfxColor, 4.2, 0.38);
      }
      this.spawnParticles(evt.x + fx * 1.1, evt.y + 1.15, evt.z + fz * 1.1, evt.vfxColor, 10, 5.2);
      return;
    }

    if (
      evt.effectType === 'heavy_burst' ||
      evt.effectType === 'intro_qte' ||
      evt.effectType === 'echo_summon'
    ) {
      const groundY = groundHeightAt(evt.x, evt.z);
      this.spawnVfxPillar(evt.x, groundY, evt.z, evt.vfxColor, 2.4, 5.8, 0.5);
      this.spawnVfxRing(evt.x, groundY + 0.16, evt.z, evt.vfxColor, 5.6, 0.52);
      this.weaponTrails.spawnJumpShockwave(evt.x, groundY + 0.06, evt.z, evt.vfxColor, 5.2);
      this.spawnParticles(evt.x, evt.y + 1.2, evt.z, evt.vfxColor, 16, 6.4);
      return;
    }

    if (isSkillEffectType(evt.effectType)) {
      const clsDef = evt.classId ? CLASS_DEFINITIONS[evt.classId] : null;
      const matchedSkill = clsDef?.skills.find((s) => s.effectType === evt.effectType) ?? null;
      const radius =
        matchedSkill?.radius ?? (evt.effectType === 'meteor_burst' ? 7.0 : 5.4);
      const isUltimate = matchedSkill
        ? matchedSkill.slot === 3
        : evt.effectType === 'meteor_burst' ||
          evt.effectType === 'lance_drop' ||
          evt.effectType === 'eclipse_cross';

      const forwardOffset =
        evt.effectType === 'dash_strike'
          ? 5.4
          : evt.effectType === 'arcane_barrage'
            ? 5.5
            : evt.effectType === 'meteor_burst' || evt.effectType === 'lance_drop'
              ? 4.2
              : evt.effectType === 'eclipse_cross'
                ? 2.4
                : 0;
      const targetX = evt.x + fx * forwardOffset;
      const targetZ = evt.z + fz * forwardOffset;
      const targetY = groundHeightAt(targetX, targetZ);

      this.skillVfx.triggerSkillVfx({
        effectType: evt.effectType,
        color: evt.vfxColor,
        startX: evt.x,
        startY: evt.y,
        startZ: evt.z,
        targetX,
        targetY,
        targetZ,
        yaw,
        radius,
        isUltimate,
      });
      this.spawnVfxRing(targetX, targetY + 0.15, targetZ, evt.vfxColor, radius * 0.88, 0.52);
      this.spawnParticles(targetX, targetY + 1.2, targetZ, evt.vfxColor, 16, 6.2);
      return;
    }

    this.spawnVfxRing(evt.x, evt.y + 0.15, evt.z, evt.vfxColor, 4.8, 0.55);
    this.spawnParticles(evt.x, evt.y + 1.2, evt.z, evt.vfxColor, 14, 5.8);
  }

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private onContextMenu = (e: Event) => {
    e.preventDefault();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
    console.warn('[AetheriaEngine] WebGL context lost!');
  };

  private onContextRestored = () => {
    this.contextLost = false;
  };

  private onWindowBlur = () => {
    this.keysHeld.clear();
    this.keysJustPressed.clear();
    this.virtualMoveX = 0;
    this.virtualMoveZ = 0;
    this.virtualJumpHeld = false;
    this.cameraPointerId = null;
    this.isDraggingCamera = false;
    this.pointerButton = -1;
  };

  private onVisibilityChange = () => {
    this.tabHidden = document.hidden;
    if (document.hidden) {
      this.keysHeld.clear();
      this.keysJustPressed.clear();
      cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.frameId);
    } else if (!this.destroyed) {
      this.lastTime = performance.now();
      this.tick();
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const code = e.code;
    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing' || this.phase === 'paused') {
        e.preventDefault();
        this.callbacks.onPauseToggle();
      }
      return;
    }

    if (this.phase !== 'playing' || this.inputSuppressed) return;

    if (code === 'KeyC') {
      this.callbacks.onHotkeyOverlay('customize');
      return;
    }
    if (code === 'KeyG') {
      this.callbacks.onHotkeyOverlay('guild');
      return;
    }
    if (code === 'KeyM') {
      this.callbacks.onHotkeyOverlay('coop');
      return;
    }
    if (code === 'KeyV' || code === 'KeyN') {
      this.callbacks.onHotkeyOverlay('waypoints');
      return;
    }
    if (code === 'KeyU') {
      this.callbacks.onHotkeyOverlay('forge');
      return;
    }
    if (code === 'KeyT') {
      e.preventDefault();
      this.callbacks.onHotkeyOverlay('chat');
      return;
    }

    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
      e.preventDefault();
    }

    if (!this.keysHeld.has(code)) {
      this.keysJustPressed.add(code);
    }
    this.keysHeld.add(code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const code = e.code;
    this.keysHeld.delete(code);
    // Variable jump cut when Space released early while ascending
    if (code === 'Space' && this.pvy > 4.0) {
      this.pvy *= 0.48;
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.cameraPointerId !== null) return;
    if (this.phase === 'customizing') {
      const pt = mapClientPointToLogical(e.clientX, e.clientY);
      this.cameraPointerId = e.pointerId;
      this.isDraggingCamera = true;
      this.pointerButton = e.button;
      this.pointerDownX = pt.x;
      this.pointerDownY = pt.y;
      this.lastPointerX = pt.x;
      this.lastPointerY = pt.y;
      this.pointerMovedDist = 0;
      return;
    }
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    const pt = mapClientPointToLogical(e.clientX, e.clientY);
    this.cameraPointerId = e.pointerId;
    this.pointerButton = e.button;
    this.pointerDownX = pt.x;
    this.pointerDownY = pt.y;
    this.pointerMovedDist = 0;
    this.lastPointerX = pt.x;
    this.lastPointerY = pt.y;
    this.isDraggingCamera = true;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.cameraPointerId === null || e.pointerId !== this.cameraPointerId) return;
    const pt = mapClientPointToLogical(e.clientX, e.clientY);
    const dx = pt.x - this.lastPointerX;
    const dy = pt.y - this.lastPointerY;
    this.lastPointerX = pt.x;
    this.lastPointerY = pt.y;
    this.pointerMovedDist = Math.hypot(pt.x - this.pointerDownX, pt.y - this.pointerDownY);

    if (this.phase === 'customizing') {
      this.customSpinYaw += dx * 0.012;
      return;
    }
    if (this.phase === 'playing' && !this.inputSuppressed) {
      const threshold = e.pointerType === 'touch' ? 2 : 6;
      if (this.pointerButton === 2 || this.pointerMovedDist > threshold) {
        const yawSens = e.pointerType === 'touch' ? 0.0072 : 0.0065;
        const pitchSens = e.pointerType === 'touch' ? 0.0056 : 0.005;
        this.camYaw -= dx * yawSens;
        this.camPitch = Math.max(0.14, Math.min(0.85, this.camPitch + dy * pitchSens));
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.cameraPointerId === null || e.pointerId !== this.cameraPointerId) return;
    if (
      this.phase === 'playing' &&
      !this.inputSuppressed &&
      this.isDraggingCamera &&
      e.pointerType !== 'touch'
    ) {
      if (this.pointerButton === 0 && this.pointerMovedDist <= 7) {
        // Crisp click-to-attack without jerking the camera!
        this.attackBufferTimer = 0.18;
      } else if (this.pointerButton === 2 && this.pointerMovedDist <= 7) {
        // Quick right-click triggers Heavy Guard-Breaker!
        this.tryHeavyBreaker();
      }
    }
    this.cameraPointerId = null;
    this.isDraggingCamera = false;
    this.pointerButton = -1;
  };

  private onPointerCancel = (e: PointerEvent) => {
    if (this.cameraPointerId === null || e.pointerId !== this.cameraPointerId) return;
    this.cameraPointerId = null;
    this.isDraggingCamera = false;
    this.pointerButton = -1;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.camDist = Math.max(5.5, Math.min(16.5, this.camDist + e.deltaY * 0.006));
  };

  private handleResize = () => {
    const vp = getLogicalViewportSize();
    const w = Math.max(1, this.container.clientWidth || vp.width);
    const h = Math.max(1, this.container.clientHeight || vp.height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private spawnVfxRing(x: number, y: number, z: number, color: string, maxScale: number, duration: number) {
    const slot = this.vfxRings.find((r) => !r.active) || this.vfxRings[0];
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.maxScale = maxScale;
    slot.mat.color.set(color);
    slot.mat.opacity = 0.85;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(0.4);
    slot.mesh.visible = true;
  }

  private spawnParticles(x: number, y: number, z: number, colorHex: string, count: number, speed: number) {
    const effectiveCount =
      this.isMobile || this.quality === 'low' ? Math.max(1, Math.ceil(count * 0.55)) : count;
    for (let i = 0; i < effectiveCount; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.PARTICLE_CAP;
      const theta = Math.random() * Math.PI * 2;
      const up = 0.35 + Math.random() * 0.9;
      const spd = speed * (0.45 + Math.random() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(theta) * spd;
      p.vy = up * spd;
      p.vz = Math.sin(theta) * spd;
      p.age = 0;
      p.life = 0.28 + Math.random() * 0.34;
      p.scale = 0.65 + Math.random() * 0.85;
      p.color.set(colorHex);
    }
  }

  private computePlayerDamage(
    atk: number,
    targetDef: number,
    skillMultiplier: number,
    critChance: number,
  ): { damage: number; isCrit: boolean } {
    const res = computeDamage(atk, targetDef, skillMultiplier, critChance, Math.random(), Math.random());
    if (res.isCrit && this.getActiveClassId() === 'shadowblade') {
      return { damage: Math.round(res.damage * 1.25), isCrit: true };
    }
    return res;
  }

  private spawnProjectile(params: {
    fromPlayer: boolean;
    x: number;
    y: number;
    z: number;
    dx: number;
    dz: number;
    dy?: number;
    speed: number;
    damage: number;
    isCrit: boolean;
    color: string;
    radius?: number;
    heavy?: boolean;
    piercing?: boolean;
    homing?: boolean;
    splashRadius?: number;
    mpRestore?: number;
    scaleX?: number;
    scaleY?: number;
    scaleZ?: number;
  }) {
    const slot = this.projectiles.find((p) => !p.active);
    if (!slot) return;
    const dy = params.dy ?? 0;
    const len = Math.hypot(params.dx, dy, params.dz) || 1;
    slot.active = true;
    slot.fromPlayer = params.fromPlayer;
    slot.x = params.x;
    slot.y = params.y;
    slot.z = params.z;
    slot.vx = (params.dx / len) * params.speed;
    slot.vy = (dy / len) * params.speed;
    slot.vz = (params.dz / len) * params.speed;
    slot.damage = params.damage;
    slot.isCrit = params.isCrit;
    slot.heavy = Boolean(params.heavy);
    slot.piercing = Boolean(params.piercing);
    slot.homing = Boolean(params.homing);
    slot.hitEnemyIds?.clear();
    slot.splashRadius = params.splashRadius ?? 0;
    slot.mpRestore = params.mpRestore ?? 0;
    slot.radius = params.radius ?? 0.65;
    slot.life = 1.65;
    (slot.mesh.material as THREE.MeshBasicMaterial).color.set(params.color);
    slot.mesh.position.set(slot.x, slot.y, slot.z);
    slot.mesh.scale.set(params.scaleX ?? 1, params.scaleY ?? 1, params.scaleZ ?? 1);
    slot.mesh.visible = true;
  }

  private spawnSlashArc(opts: {
    color: string;
    yaw: number;
    sweepDir: number;
    tiltX: number;
    tiltZ: number;
    scale: number;
    duration?: number;
    x?: number;
    y?: number;
    z?: number;
  }) {
    const slot = this.slashArcs.find((s) => !s.active) || this.slashArcs[0];
    slot.active = true;
    slot.age = 0;
    slot.duration = opts.duration ?? 0.2;
    slot.startYaw = opts.yaw;
    slot.sweepDir = opts.sweepDir;
    slot.tiltX = opts.tiltX;
    slot.tiltZ = opts.tiltZ;
    slot.scale = opts.scale;
    const hasFixedPos = opts.x !== undefined && opts.y !== undefined && opts.z !== undefined;
    slot.followPlayer = !hasFixedPos;
    slot.wx = hasFixedPos ? opts.x! : this.px;
    slot.wy = hasFixedPos ? opts.y! : this.py + 1.15;
    slot.wz = hasFixedPos ? opts.z! : this.pz;
    slot.mat.color.set(opts.color);
    slot.mat.opacity = 0.92;
    slot.mesh.position.set(slot.wx, slot.wy, slot.wz);
    slot.mesh.scale.setScalar(opts.scale);
    slot.mesh.visible = true;
  }

  private spawnVfxPillar(x: number, y: number, z: number, color: string, maxRadius: number, maxHeight: number, duration = 0.48) {
    const slot = this.vfxPillars.find((p) => !p.active) || this.vfxPillars[0];
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.maxRadius = maxRadius;
    slot.maxHeight = maxHeight;
    slot.mat.color.set(color);
    slot.mat.opacity = 0.72;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.set(0.35, 0.25, 0.35);
    slot.mesh.visible = true;
  }

  private spawnFallingStrike(x: number, y: number, z: number, color: string, radius: number, bossDamage?: number) {
    const slot = this.fallingStrikes.find((f) => !f.active) || this.fallingStrikes[0];
    slot.active = true;
    slot.age = 0;
    slot.duration = bossDamage ? 0.78 : 0.22;
    slot.targetX = x;
    slot.targetY = y;
    slot.targetZ = z;
    slot.color = color;
    slot.radius = radius;
    slot.impacted = false;
    slot.bossDamage = bossDamage;
    slot.mat.color.set(color);
    slot.mat.opacity = 0.95;
    slot.mesh.position.set(x, y + 14, z);
    slot.mesh.scale.set(bossDamage ? 1.45 : 1.2, bossDamage ? 1.65 : 1.4, bossDamage ? 1.45 : 1.2);
    slot.mesh.visible = true;
    if (bossDamage) {
      // Visible ground warning ring before boss meteor impacts!
      this.spawnVfxRing(x, y + 0.14, z, '#ef4444', radius, 0.78);
    }
  }

  private spawnLootOrbs(x: number, y: number, z: number, count: number) {
    let spawned = 0;
    for (const orb of this.lootOrbs) {
      if (orb.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.4 + Math.random() * 2.4;
      orb.active = true;
      orb.x = x;
      orb.y = y + 0.9;
      orb.z = z;
      orb.vx = Math.cos(ang) * spd;
      orb.vy = 5.2 + Math.random() * 2.2;
      orb.vz = Math.sin(ang) * spd;
      orb.age = 0;
      orb.mesh.position.set(orb.x, orb.y, orb.z);
      orb.mesh.visible = true;
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  private tryActivateOverdrive() {
    if (this.aetherGauge < 100 || this.overdriveTimer > 0) return;
    this.aetherGauge = 0;
    this.overdriveTimer = 8.5;
    this.invulnTimer = Math.max(this.invulnTimer, 0.5);
    this.combatStanceTimer = 4.2;
    this.skillAnimTimer = 0.52;
    this.activeSkillSlot = 3;
    this.glbCharControllers[this.activeSlotIndex]?.setState('skill', true);
    this.mp = Math.min(this.maxMp, this.mp + Math.round(this.maxMp * 0.4));
    this.stamina = Math.min(this.maxStamina, this.stamina + 40);
    this.exhaustedTimer = 0;
    this.fovBoost = Math.max(this.fovBoost, 6.5);
    this.cameraZoomPunch = Math.max(this.cameraZoomPunch, 1.65);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.45);
    this.applyWeaponTierGlow();
    soundEngine.playOverdrive();

    this.weaponTrails.spawnAfterimage({
      x: this.px,
      y: this.py,
      z: this.pz,
      yaw: this.pyaw,
      colorHex: '#fde047',
      heightScale: this.getActiveAppearance().heightScale,
    });

    // Dramatic Awakening Shockwave + AAA Anime Overdrive Rune Burst + Stagger nearby foes
    this.skillVfx.triggerOverdriveBurst(this.px, this.py, this.pz, '#fde047');
    this.spawnVfxRing(this.px, this.py + 0.2, this.pz, '#fde047', 9.0, 0.65);
    this.spawnVfxPillar(this.px, this.py, this.pz, '#fde047', 3.4, 9.5, 0.68);
    this.spawnParticles(this.px, this.py + 1.4, this.pz, '#fde047', 28, 9.5);
    this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, { label: 'AETHER OVERDRIVE!' });

    const stats = this.getPlayerStats();
    this.damageObelisksInArea(this.px, this.pz, 9.2, Math.round(stats.atk * 2.35), true);
    for (const enemy of this.getActiveCombatEnemies()) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.px;
      const dz = enemy.z - this.pz;
      if (Math.hypot(dx, dz) <= 9.2 + ENEMY_ARCHETYPES[enemy.archetype].radius) {
        const res = this.computePlayerDamage(stats.atk, ENEMY_ARCHETYPES[enemy.archetype].def, 2.35, 1.0);
        this.applyDamageToEnemy(enemy, res.damage, true, dx, dz, true, true, 'OVERDRIVE!');
      }
    }
  }

  private tryInteract() {
    if (this.nearbyChestId) {
      const chest = this.worldProps.chests.find((c) => c.id === this.nearbyChestId && !c.opened);
      if (chest) {
        if (chest.locked) {
          this.pushDamageNumber(chest.x, chest.y + 2.3, chest.z, 0, false, {
            isPlayerHit: true,
            label: 'KALAHKAN PENJAGA PETI DULU!',
          });
          return;
        }
        chest.opened = true;
        chest.lidPivot.rotation.x = -1.65;
        chest.beacon.visible = false;
        this.potions = Math.min(9, this.potions + 1);
        this.aetherGauge = Math.min(100, this.aetherGauge + 25);
        soundEngine.playChestOpen();
        this.spawnVfxRing(chest.x, chest.y + 0.2, chest.z, '#fde047', 5.0, 0.6);
        this.spawnVfxPillar(chest.x, chest.y, chest.z, '#fde047', 1.8, 5.5, 0.58);
        this.spawnParticles(chest.x, chest.y + 1.1, chest.z, '#fde047', 22, 6.8);
        this.pushDamageNumber(chest.x, chest.y + 2.3, chest.z, 0, true, {
          label: `+${chest.goldReward}G · +${chest.xpReward}XP`,
        });
        this.callbacks.onChestOpened({
          chestId: chest.id,
          label: chest.label,
          goldGain: chest.goldReward,
          xpGain: chest.xpReward,
        });
        return;
      }
    }
    if (this.nearElara) {
      this.callbacks.onHotkeyOverlay('forge');
      return;
    }
    if (this.nearAbyssalRift && !this.abyssTrial.active) {
      this.callbacks.onHotkeyOverlay('abyss');
      return;
    }
    if (this.nearbyWaypointId && !this.abyssTrial.active) {
      this.callbacks.onHotkeyOverlay('waypoints');
    }
  }

  private spawnDashBeam(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: string) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.max(0.5, Math.hypot(dx, dz));
    this.dashBeamMat.color.set(color);
    this.dashBeamMat.opacity = 0.88;
    this.dashBeamMesh.position.set((x1 + x2) * 0.5, (y1 + y2) * 0.5 + 1.05, (z1 + z2) * 0.5);
    this.dashBeamMesh.rotation.set(0, Math.atan2(dx, dz), 0);
    this.dashBeamMesh.scale.set(1, 1, len);
    this.dashBeamMesh.visible = true;
    this.dashBeamTimer = 0.26;
  }

  private pushDamageNumber(
    wx: number,
    wy: number,
    wz: number,
    amount: number,
    isCrit: boolean,
    opts?: { isHeal?: boolean; isPlayerHit?: boolean; label?: string },
  ) {
    this.floatingDamages.push({
      id: this.nextDamageId++,
      wx,
      wy,
      wz,
      amount: Math.round(amount),
      isCrit,
      isHeal: opts?.isHeal,
      isPlayerHit: opts?.isPlayerHit,
      label: opts?.label,
      age: 0,
    });
    if (this.floatingDamages.length > 20) {
      this.floatingDamages.shift();
    }
  }

  private findCombatTarget(maxRange: number): EnemyEntity | null {
    const activeList = this.getActiveCombatEnemies();
    if (this.lockedEnemyId) {
      const locked = activeList.find((e) => e.id === this.lockedEnemyId && e.alive);
      if (locked && Math.hypot(locked.x - this.px, locked.z - this.pz) <= Math.max(maxRange, 18)) {
        return locked;
      }
      this.lockedEnemyId = null;
    }
    let best: EnemyEntity | null = null;
    let bestDist = maxRange;
    for (const e of activeList) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - this.px, e.z - this.pz);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private cycleTargetLock() {
    const candidates = this.getActiveCombatEnemies()
      .filter((e) => e.alive && Math.hypot(e.x - this.px, e.z - this.pz) <= 24)
      .sort(
        (a, b) =>
          Math.hypot(a.x - this.px, a.z - this.pz) - Math.hypot(b.x - this.px, b.z - this.pz),
      );
    if (candidates.length === 0) {
      this.lockedEnemyId = null;
      return;
    }
    if (!this.lockedEnemyId) {
      this.lockedEnemyId = candidates[0].id;
    } else {
      const idx = candidates.findIndex((c) => c.id === this.lockedEnemyId);
      this.lockedEnemyId = idx >= 0 && idx + 1 < candidates.length ? candidates[idx + 1].id : null;
    }
    soundEngine.playSwing(false);
  }

  private autoFaceAndLunge(maxAssistRange: number, lungeDist: number): EnemyEntity | null {
    const target = this.findCombatTarget(maxAssistRange);
    if (target) {
      const dx = target.x - this.px;
      const dz = target.z - this.pz;
      const dist = Math.hypot(dx, dz) || 1;
      this.pyaw = Math.atan2(dx, dz);
      const cfg = ENEMY_ARCHETYPES[target.archetype];
      const stopDist = cfg.radius + 1.25;
      if (lungeDist > 0 && dist > stopDist) {
        const step = Math.min(lungeDist, dist - stopDist);
        this.px += (dx / dist) * step;
        this.pz += (dz / dist) * step;
        this.clampPlayerBounds();
        this.py = groundHeightAt(this.px, this.pz);
      }
    } else if (lungeDist > 0) {
      this.px += Math.sin(this.pyaw) * (lungeDist * 0.45);
      this.pz += Math.cos(this.pyaw) * (lungeDist * 0.45);
      this.clampPlayerBounds();
      this.py = groundHeightAt(this.px, this.pz);
    }
    return target;
  }

  private triggerExhaustion() {
    if (this.exhaustedTimer <= 0) {
      this.exhaustedTimer = 1.65;
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'KELELAHAN!',
      });
    }
  }

  private usePotion() {
    if (this.potions <= 0 || this.hp >= this.maxHp || this.potionCooldown > 0) return;
    const rules = getDifficultyCombatRules(this.difficulty);
    this.potions -= 1;
    this.potionCooldown = rules.potionCooldown;
    const healAmt = Math.round(this.maxHp * 0.36);
    this.hp = Math.min(this.maxHp, this.hp + healAmt);
    soundEngine.playSkill('heal');
    this.spawnVfxRing(this.px, this.py + 0.12, this.pz, '#34d399', 3.4, 0.55);
    this.spawnVfxPillar(this.px, this.py, this.pz, '#34d399', 1.4, 3.6, 0.5);
    this.spawnParticles(this.px, this.py + 1.0, this.pz, '#6ee7b7', 14, 4.2);
    this.pushDamageNumber(this.px, this.py + 2.1, this.pz, healAmt, false, { isHeal: true });
  }

  private tryDash() {
    const rules = getDifficultyCombatRules(this.difficulty);
    const dashCost = Math.round(18 * rules.staminaCostMult);
    if (this.exhaustedTimer > 0) return;
    const dashResult = consumeDashCharge(this.dashState, this.difficulty);
    if (!dashResult.allowed) return;
    if (this.stamina < dashCost) {
      this.triggerExhaustion();
      return;
    }
    this.dashState = dashResult.next;
    this.dashCooldown = this.dashState.cooldown;
    this.stamina = Math.max(0, this.stamina - dashCost);
    this.dashTimer = 0.22;
    this.invulnTimer = Math.max(this.invulnTimer, 0.28);
    this.combatStanceTimer = 4.2;
    this.glbCharControllers[this.activeSlotIndex]?.setState('dash', true);

    const activeApp = this.getActiveAppearance();
    const elemColor = ELEMENT_COLORS[CLASS_ELEMENTS[this.getActiveClassId()]];
    this.weaponTrails.spawnAfterimage({
      x: this.px,
      y: this.py,
      z: this.pz,
      yaw: this.pyaw,
      colorHex: elemColor,
      heightScale: activeApp.heightScale,
    });

    // WuWa-style Extreme Evasion ("Perfect Dodge") check:
    // Triggers when evading melee/boss windups, charges, nearby projectiles, shockwave rings, or imminent meteors!
    let perfectDodge = false;
    for (const e of this.getActiveCombatEnemies()) {
      if (!e.alive) continue;
      const eCfg = ENEMY_ARCHETYPES[e.archetype];
      if (
        isPerfectDodgeWindow({
          windupTimer: e.windupTimer,
          chargeTimer: e.chargeTimer,
          distToPlayer: Math.hypot(e.x - this.px, e.z - this.pz),
          attackRange: eCfg.attackRange,
          enemyRadius: eCfg.radius,
          windowSeconds: rules.perfectDodgeWindow,
        })
      ) {
        perfectDodge = true;
        break;
      }
    }
    if (!perfectDodge) {
      for (const p of this.projectiles) {
        if (p.active && !p.fromPlayer && Math.hypot(p.x - this.px, p.z - this.pz) <= p.radius + 3.0) {
          perfectDodge = true;
          break;
        }
      }
    }
    if (!perfectDodge) {
      for (const sw of this.shockWaves) {
        if (sw.active && !sw.hitPlayer) {
          const edgeDist = Math.abs(Math.hypot(this.px - sw.x, this.pz - sw.z) - sw.radius);
          if (edgeDist <= 2.8) {
            perfectDodge = true;
            break;
          }
        }
      }
    }
    if (!perfectDodge) {
      for (const f of this.fallingStrikes) {
        if (f.active && !f.impacted && f.bossDamage) {
          const progress = f.age / Math.max(0.01, f.duration);
          if (progress >= 0.4 && Math.hypot(this.px - f.targetX, this.pz - f.targetZ) <= f.radius + 1.8) {
            perfectDodge = true;
            break;
          }
        }
      }
    }

    if (perfectDodge) {
      this.counterBoostTimer = 3.2;
      this.slowMoTimer = WUWA_SLOWMO_DURATION;
      this.dashState = refundDashChargeOnPerfectDodge(this.dashState);
      this.dashCooldown = this.dashState.cooldown;
      this.aetherGauge = Math.min(100, this.aetherGauge + 18);
      this.concertoGauge = Math.min(100, this.concertoGauge + 20);
      this.forteGauge = Math.min(100, this.forteGauge + 18);
      this.mp = Math.min(this.maxMp, this.mp + 16);
      this.stamina = Math.min(this.maxStamina, this.stamina + 24);
      this.invulnTimer = 0.52;
      this.cameraZoomPunch = Math.max(this.cameraZoomPunch, 1.9);
      soundEngine.playSlowMoDodge();
      this.skillVfx.triggerTimeSlowRift(this.px, this.py, this.pz, elemColor);
      // Dual cyan/indigo WuWa ghost silhouette afterimage
      this.weaponTrails.spawnAfterimage({
        x: this.px - Math.sin(this.pyaw) * 0.4,
        y: this.py,
        z: this.pz - Math.cos(this.pyaw) * 0.4,
        yaw: this.pyaw,
        colorHex: '#38bdf8',
        heightScale: activeApp.heightScale,
      });
      this.spawnVfxRing(this.px, this.py + 0.18, this.pz, '#38bdf8', 7.2, 0.65);
      this.spawnVfxPillar(this.px, this.py, this.pz, '#818cf8', 2.0, 5.2, 0.55);
      this.spawnParticles(this.px, this.py + 1.0, this.pz, '#7dd3fc', 26, 7.6);
      this.pushDamageNumber(this.px, this.py + 2.5, this.pz, 0, true, {
        label: 'EXTREME EVASION · TIME SLOW!',
      });
    } else {
      if (this.stamina <= 2) {
        this.triggerExhaustion();
      }
      soundEngine.playSkill('dash');
      this.spawnParticles(this.px, this.py + 0.9, this.pz, this.getActiveAppearance().auraColor, 10, 4.5);
    }
  }

  private tryHeavyBreaker() {
    const forteReady = this.forteGauge >= 100;
    const rules = getDifficultyCombatRules(this.difficulty);
    const heavyCost = Math.round(24 * rules.staminaCostMult);
    if (!forteReady && (this.exhaustedTimer > 0 || this.heavyCooldown > 0 || this.stamina < heavyCost)) {
      if (!forteReady && this.heavyCooldown <= 0 && this.stamina < heavyCost) this.triggerExhaustion();
      return;
    }
    const cls = CLASS_DEFINITIONS[this.getActiveClassId()];
    const activeApp = this.getActiveAppearance();
    const stats = this.getPlayerStats();
    if (forteReady) {
      this.forteGauge = 0;
      this.heavyCooldown = 1.0;
      this.cameraZoomPunch = Math.max(this.cameraZoomPunch, 1.65);
    } else {
      this.stamina = Math.max(0, this.stamina - heavyCost);
      if (this.stamina <= 2) this.triggerExhaustion();
      this.heavyCooldown = 1.8;
    }

    const airborne = !this.grounded && this.py - groundHeightAt(this.px, this.pz) > 0.45;
    this.isHeavySwing = true;
    this.isAirSwing = airborne;
    this.currentAttackDuration = 0.34;
    this.attackTimer = 0.34;
    this.attackActiveDone = true;
    this.heroSpinTimer = 0.28;
    this.combatStanceTimer = 4.2;
    this.fovBoost = Math.max(this.fovBoost, forteReady ? 5.2 : 2.4);
    if (forteReady) {
      this.skillAnimTimer = 0.52;
      this.activeSkillSlot = 3;
      this.glbCharControllers[this.activeSlotIndex]?.setState('skill', true);
    } else {
      this.glbCharControllers[this.activeSlotIndex]?.setState('attack', true);
    }

    // Mid-Air Plunge Dive for Bladeweaver & Valkyrie!
    if (airborne && (cls.id === 'bladeweaver' || cls.id === 'valkyrie')) {
      this.isGliding = false;
      this.plungeActive = true;
      this.plungeClassId = cls.id;
      this.pvy = cls.id === 'valkyrie' ? -25 : -22;
      soundEngine.playSkill('burst');
      this.callbacks.onSkillBroadcast({
        effectType: 'heavy_burst',
        vfxColor: cls.id === 'valkyrie' ? '#fbbf24' : '#34d399',
        x: this.px,
        y: this.py,
        z: this.pz,
        yaw: this.pyaw,
        classId: cls.id,
      });
      this.spawnSlashArc({
        color: cls.id === 'valkyrie' ? '#fbbf24' : '#34d399',
        yaw: this.pyaw,
        sweepDir: 1,
        tiltX: 1.15,
        tiltZ: 0.2,
        scale: 1.65,
        duration: 0.28,
      });
      this.pushDamageNumber(this.px, this.py + 2.2, this.pz, 0, true, {
        label: cls.id === 'valkyrie' ? 'DRAGOON SKY-DIVE!' : 'AERO HELM-BREAKER!',
      });
      return;
    }

    const startX = this.px;
    const startY = this.py;
    const startZ = this.pz;
    const target = this.autoFaceAndLunge(cls.isRanged ? cls.attackRange : 7.5, cls.isRanged ? 0 : forteReady ? 2.0 : 1.3);
    const fx = Math.sin(this.pyaw);
    const fz = Math.cos(this.pyaw);
    const counterActive = this.counterBoostTimer > 0;
    if (counterActive) this.counterBoostTimer = 0;

    this.callbacks.onSkillBroadcast({
      effectType: 'heavy_burst',
      vfxColor: forteReady ? '#fde047' : ELEMENT_COLORS[CLASS_ELEMENTS[cls.id]],
      x: this.px,
      y: this.py,
      z: this.pz,
      yaw: this.pyaw,
      classId: cls.id,
    });

    // Bladeweaver Iaido Piercing Dash-Slash on Heavy!
    if (cls.id === 'bladeweaver') {
      this.weaponTrails.spawnAfterimage({
        x: startX,
        y: startY,
        z: startZ,
        yaw: this.pyaw,
        colorHex: '#34d399',
        heightScale: activeApp.heightScale,
      });
      this.px += fx * 4.2;
      this.pz += fz * 4.2;
      this.clampPlayerBounds();
      if (!airborne) this.py = groundHeightAt(this.px, this.pz);
      this.spawnDashBeam(startX, startY, startZ, this.px, this.py, this.pz, '#34d399');
    }

    // Check Golden Ring Parry on Heavy / Forte swing!
    this.tryParryNearbyEnemy(forteReady);

    if (forteReady) {
      soundEngine.playForteBurst();
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.44);
      this.pushDamageNumber(this.px, this.py + 2.5, this.pz, 0, true, { label: 'FORTE CIRCUIT BURST!' });
      if (!cls.isRanged) {
        this.skillVfx.triggerSkillVfx({
          effectType: 'slash_nova',
          color: '#fde047',
          startX: this.px,
          startY: this.py,
          startZ: this.pz,
          targetX: this.px + fx * 1.5,
          targetY: this.py,
          targetZ: this.pz + fz * 1.5,
          yaw: this.pyaw,
          radius: 5.8,
        });
      }
    } else {
      soundEngine.playSkill('burst');
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.28);
    }

    const dmgScale = (forteReady ? 2.9 : 1.7) * (counterActive ? 1.35 : 1);
    const vibDamage = forteReady ? 78 : 38;

    if (cls.isRanged) {
      if (airborne) {
        this.pvy = Math.max(-1.0, this.pvy * 0.25);
      }
      const aimX = target ? target.x - this.px : fx;
      const aimZ = target ? target.z - this.pz : fz;
      const dmg = this.computePlayerDamage(
        stats.atk,
        4,
        dmgScale,
        counterActive || forteReady ? 1.0 : stats.critChance + 0.2,
      );
      this.spawnProjectile({
        fromPlayer: true,
        x: this.px + fx * 0.8,
        y: this.py + 1.35,
        z: this.pz + fz * 0.8,
        dx: aimX,
        dz: aimZ,
        speed: 30,
        damage: dmg.damage,
        isCrit: dmg.isCrit || counterActive || forteReady,
        heavy: true,
        piercing: true,
        homing: true,
        splashRadius: forteReady ? 4.2 : 2.8,
        color: forteReady ? '#38bdf8' : '#c084fc',
        radius: forteReady ? 1.35 : 0.95,
      });
      this.spawnVfxRing(this.px, this.py + 0.16, this.pz, forteReady ? '#38bdf8' : '#c084fc', forteReady ? 5.2 : 3.4, 0.42);
      return;
    }

    if (cls.id === 'bladeweaver') {
      const windDmg = this.computePlayerDamage(stats.atk, 6, 1.05, counterActive || forteReady ? 1.0 : stats.critChance + 0.15);
      this.spawnProjectile({
        fromPlayer: true,
        x: this.px + fx * 0.8,
        y: this.py + 1.2,
        z: this.pz + fz * 0.8,
        dx: fx,
        dz: fz,
        speed: 26,
        damage: windDmg.damage,
        isCrit: windDmg.isCrit || counterActive || forteReady,
        heavy: true,
        piercing: true,
        color: '#34d399',
        radius: 1.35,
        scaleX: 2.3,
        scaleY: 0.6,
        scaleZ: 1.5,
      });
    }

    // Melee Heavy / Forte Circuit Cleave + Stagger Shockwave Pillar!
    const impactX = this.px + fx * 1.5;
    const impactZ = this.pz + fz * 1.5;
    const impactY = groundHeightAt(impactX, impactZ);
    const fxColor = forteReady ? activeApp.auraColor : ELEMENT_COLORS[CLASS_ELEMENTS[cls.id]];
    this.spawnVfxRing(impactX, impactY + 0.16, impactZ, fxColor, forteReady ? 6.4 : 4.4, 0.48);
    this.spawnVfxPillar(impactX, impactY, impactZ, fxColor, forteReady ? 3.0 : 2.2, forteReady ? 6.6 : 4.8, 0.46);
    this.spawnSlashArc({
      color: forteReady ? '#fde047' : fxColor,
      yaw: this.pyaw,
      sweepDir: 1,
      tiltX: 0.14,
      tiltZ: 0.12,
      scale: forteReady ? 1.9 : 1.4,
      duration: 0.26,
    });
    if (forteReady || cls.id === 'shadowblade') {
      this.spawnSlashArc({
        color: cls.id === 'shadowblade' ? '#c084fc' : fxColor,
        yaw: this.pyaw + Math.PI,
        sweepDir: -1,
        tiltX: -0.22,
        tiltZ: -0.16,
        scale: 1.7,
        duration: 0.24,
      });
    }
    this.spawnParticles(impactX, impactY + 1.0, impactZ, '#fde047', forteReady ? 26 : 18, 7.6);

    const aoeRadius = forteReady ? 5.8 : 4.1;
    let hitAny = this.damageObelisksInArea(impactX, impactZ, aoeRadius, Math.round(stats.atk * dmgScale), true);
    for (const enemy of this.getActiveCombatEnemies()) {
      if (!enemy.alive) continue;
      const dx = enemy.x - impactX;
      const dz = enemy.z - impactZ;
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      if (Math.hypot(dx, dz) <= aoeRadius + cfg.radius) {
        const res = this.computePlayerDamage(
          stats.atk,
          cfg.def,
          dmgScale,
          counterActive || forteReady ? 1.0 : stats.critChance + 0.2,
        );
        this.applyDamageToEnemy(
          enemy,
          res.damage,
          res.isCrit || counterActive || forteReady,
          dx,
          dz,
          true,
          true,
          forteReady ? 'FORTE!' : counterActive ? 'COUNTER!' : undefined,
          vibDamage,
        );
        hitAny = true;
      }
    }
    if (hitAny) {
      this.hitstopTimer = Math.max(this.hitstopTimer, forteReady ? 0.045 : 0.022);
    }
  }

  private tryCastSkill(slot: 1 | 2 | 3) {
    const cls = CLASS_DEFINITIONS[this.getActiveClassId()];
    const skill: SkillDefinition = cls.skills[slot - 1];
    if (this.cooldowns[slot - 1] > 0 || this.mp < skill.mpCost) return;
    this.tryParryNearbyEnemy(false);

    this.mp -= skill.mpCost;
    this.cooldowns[slot - 1] = skill.cooldown;
    this.attackTimer = 0.3;
    this.currentAttackDuration = 0.3;
    this.attackActiveDone = true;
    this.combatStanceTimer = 4.2;
    this.skillAnimTimer = 0.52;
    this.activeSkillSlot = slot;
    if (slot === 3) {
      this.cameraZoomPunch = Math.max(this.cameraZoomPunch, 1.65);
    }
    this.glbCharControllers[this.activeSlotIndex]?.setState('skill', true);

    const target = this.autoFaceAndLunge(14, 0);
    const stats = this.getPlayerStats();
    const fx = Math.sin(this.pyaw);
    const fz = Math.cos(this.pyaw);
    const counterActive = this.counterBoostTimer > 0;
    if (counterActive) this.counterBoostTimer = 0;

    this.callbacks.onSkillBroadcast({
      effectType: skill.effectType,
      vfxColor: skill.vfxColor,
      x: this.px,
      y: this.py,
      z: this.pz,
      yaw: this.pyaw,
      classId: cls.id,
    });

    if (skill.effectType === 'heal_aura') {
      this.healChannelTimer = this.healChannelDuration;
      this.healChannelSkillColor = skill.vfxColor;
      soundEngine.playSkill('heal');
      this.skillVfx.triggerHealChannelRing(this.px, this.py, this.pz, skill.radius);
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, 0, false, {
        isHeal: true,
        label: 'MEMULIHKAN...',
      });
      return;
    }

    if (skill.effectType === 'aegis_dome') {
      this.aegisShieldTimer = 6.0;
      this.swapLockTimer = 0;
      this.invulnTimer = Math.max(this.invulnTimer, 0.35);
      const healAmt = Math.round(this.maxHp * 0.18);
      this.hp = Math.min(this.maxHp, this.hp + healAmt);
      soundEngine.playSkill('heal');
      this.fovBoost = Math.max(this.fovBoost, 3.2);
      this.skillVfx.triggerSkillVfx({
        effectType: 'aegis_dome',
        color: skill.vfxColor,
        startX: this.px,
        startY: this.py,
        startZ: this.pz,
        targetX: this.px,
        targetY: this.py,
        targetZ: this.pz,
        yaw: this.pyaw,
        radius: skill.radius,
        isUltimate: false,
      });
      this.spawnVfxRing(this.px, this.py + 0.16, this.pz, skill.vfxColor, skill.radius, 0.55);
      this.spawnParticles(this.px, this.py + 1.1, this.pz, '#fde047', 20, 5.8);
      this.pushDamageNumber(this.px, this.py + 2.3, this.pz, healAmt, false, {
        isHeal: true,
        label: 'KUBAH AEGIS!',
      });
      return;
    }

    const startX = this.px;
    const startY = this.py;
    const startZ = this.pz;

    if (skill.effectType === 'dash_strike') {
      this.weaponTrails.spawnAfterimage({
        x: startX,
        y: startY,
        z: startZ,
        yaw: this.pyaw,
        colorHex: skill.vfxColor,
        heightScale: this.getActiveAppearance().heightScale,
      });
      if (cls.id === 'shadowblade') {
        const targetDist = target ? Math.hypot(target.x - startX, target.z - startZ) : Infinity;
        if (target && targetDist < skill.range) {
          const dLen = Math.max(0.01, targetDist);
          const dirX = (target.x - startX) / dLen;
          const dirZ = (target.z - startZ) / dLen;
          const behindDist = ENEMY_ARCHETYPES[target.archetype].radius + 1.35;
          this.px = target.x + dirX * behindDist;
          this.pz = target.z + dirZ * behindDist;
          this.clampPlayerBounds();
          this.py = groundHeightAt(this.px, this.pz);
          this.pyaw = Math.atan2(target.x - this.px, target.z - this.pz);
        } else {
          this.px += fx * 6.5;
          this.pz += fz * 6.5;
          this.clampPlayerBounds();
          this.py = groundHeightAt(this.px, this.pz);
        }
        this.invulnTimer = Math.max(this.invulnTimer, 0.35);
        this.counterBoostTimer = Math.max(this.counterBoostTimer, 3.5);
        this.pushDamageNumber(this.px, this.py + 2.4, this.pz, 0, true, { label: 'LANGKAH BAYANGAN!' });
      } else {
        this.px += fx * 5.8;
        this.pz += fz * 5.8;
        this.clampPlayerBounds();
        this.py = groundHeightAt(this.px, this.pz);
        this.invulnTimer = Math.max(this.invulnTimer, 0.28);
      }
      this.spawnDashBeam(startX, startY, startZ, this.px, this.py, this.pz, skill.vfxColor);
      soundEngine.playSkill('dash');
    } else {
      soundEngine.playSkill('burst');
    }

    const isSkyDrop = skill.effectType === 'meteor_burst' || skill.effectType === 'lance_drop';
    const isArcaneBarrage = skill.effectType === 'arcane_barrage';
    const isEclipseCross = skill.effectType === 'eclipse_cross';
    const centerX = isSkyDrop
      ? target
        ? target.x
        : this.px + fx * 4.5
      : isArcaneBarrage
        ? target
          ? target.x
          : this.px + fx * 6.5
        : isEclipseCross
          ? target
            ? target.x
            : this.px + fx * 2.5
          : this.px;
    const centerZ = isSkyDrop
      ? target
        ? target.z
        : this.pz + fz * 4.5
      : isArcaneBarrage
        ? target
          ? target.z
          : this.pz + fz * 6.5
        : isEclipseCross
          ? target
            ? target.z
            : this.pz + fz * 2.5
          : this.pz;
    const centerY = groundHeightAt(centerX, centerZ);

    // Fire multi-layered AAA Anime 3D Skill VFX (Magic circles, plunging giant Greatsword, Ghost afterimages, Crystal Shards)
    this.fovBoost = Math.max(this.fovBoost, slot === 3 ? 6.0 : 3.0);
    this.skillVfx.triggerSkillVfx({
      effectType: skill.effectType,
      color: skill.vfxColor,
      startX,
      startY,
      startZ,
      targetX: centerX,
      targetY: centerY,
      targetZ: centerZ,
      yaw: this.pyaw,
      radius: skill.radius,
      isUltimate: slot === 3,
    });

    if (isSkyDrop) {
      this.spawnFallingStrike(centerX, centerY, centerZ, skill.vfxColor, skill.radius);
      this.spawnVfxRing(centerX, centerY + 0.14, centerZ, skill.vfxColor, skill.radius * 0.85, 0.35);
    } else if (isArcaneBarrage) {
      this.spawnVfxRing(centerX, centerY + 0.16, centerZ, skill.vfxColor, skill.radius * 0.72, 0.45);
    } else if (isEclipseCross) {
      this.heroSpinTimer = 0.28;
      this.spawnSlashArc({
        color: skill.vfxColor,
        yaw: this.pyaw,
        sweepDir: 1,
        tiltX: 0.42,
        tiltZ: 0.35,
        scale: 1.65,
        duration: 0.26,
      });
      this.spawnSlashArc({
        color: '#f0abfc',
        yaw: this.pyaw,
        sweepDir: -1,
        tiltX: -0.42,
        tiltZ: -0.35,
        scale: 1.65,
        duration: 0.26,
      });
      this.spawnVfxRing(centerX, centerY + 0.18, centerZ, skill.vfxColor, skill.radius * 0.85, 0.48);
    } else {
      this.heroSpinTimer = 0.32;
      this.spawnVfxPillar(centerX, centerY, centerZ, skill.vfxColor, skill.radius * 0.55, 5.8, 0.5);
      this.spawnVfxRing(centerX, centerY + 0.18, centerZ, skill.vfxColor, skill.radius, 0.55);
      this.spawnSlashArc({
        color: skill.vfxColor,
        yaw: this.pyaw,
        sweepDir: 1,
        tiltX: 0.25,
        tiltZ: 0.18,
        scale: 1.5,
        duration: 0.26,
      });
      this.spawnSlashArc({
        color: '#ffffff',
        yaw: this.pyaw + Math.PI,
        sweepDir: -1,
        tiltX: -0.25,
        tiltZ: -0.18,
        scale: 1.35,
        duration: 0.24,
      });
    }

    this.spawnParticles(centerX, centerY + 1.2, centerZ, skill.vfxColor, 20, 7.2);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + (slot === 3 ? 0.38 : 0.22));

    let hitCount = 0;
    const critMultBonus = cls.id === 'shadowblade' ? 1.25 : 1.0;
    const activeEnemies = this.getActiveCombatEnemies();
    this.damageObelisksInArea(centerX, centerZ, skill.radius, Math.round(stats.atk * skill.damageMultiplier), slot === 3);

    if (isArcaneBarrage) {
      const waveMult = skill.damageMultiplier * 0.65 * (counterActive ? 1.35 : 1);
      const waveCrit = counterActive ? 1.0 : stats.critChance + 0.08;
      for (const enemy of activeEnemies) {
        if (!enemy.alive) continue;
        const dist = Math.hypot(enemy.x - centerX, enemy.z - centerZ);
        const cfg = ENEMY_ARCHETYPES[enemy.archetype];
        if (dist <= skill.radius + cfg.radius) {
          const res = this.computePlayerDamage(stats.atk, cfg.def, waveMult, waveCrit);
          this.applyDamageToEnemy(
            enemy,
            res.damage,
            res.isCrit || counterActive,
            enemy.x - centerX,
            enemy.z - centerZ,
            false,
            false,
            counterActive ? 'COUNTER!' : undefined,
          );
          hitCount += 1;
        }
      }
      this.pendingDelayedAoEs.push(
        {
          timer: 0.21,
          x: centerX,
          y: centerY,
          z: centerZ,
          radius: skill.radius,
          atk: stats.atk,
          damageMultiplier: skill.damageMultiplier * 0.65,
          critChance: stats.critChance + 0.1,
          critBonusMult: critMultBonus,
          color: '#38bdf8',
          heavy: false,
          stagger: false,
        },
        {
          timer: 0.43,
          x: centerX,
          y: centerY,
          z: centerZ,
          radius: skill.radius,
          atk: stats.atk,
          damageMultiplier: skill.damageMultiplier * 0.95,
          critChance: stats.critChance + 0.18,
          critBonusMult: critMultBonus,
          color: skill.vfxColor,
          label: 'KONSTELASI!',
          heavy: true,
          stagger: true,
        },
      );
    } else if (isEclipseCross) {
      const hit1Mult = skill.damageMultiplier * 0.52 * (counterActive ? 1.35 : 1);
      const hit1Crit = counterActive ? 1.0 : stats.critChance + 0.32;
      for (const enemy of activeEnemies) {
        if (!enemy.alive) continue;
        const dist = Math.hypot(enemy.x - centerX, enemy.z - centerZ);
        const cfg = ENEMY_ARCHETYPES[enemy.archetype];
        if (dist <= skill.radius + cfg.radius) {
          const res = this.computePlayerDamage(stats.atk, cfg.def, hit1Mult, hit1Crit);
          this.applyDamageToEnemy(
            enemy,
            res.damage,
            res.isCrit || counterActive,
            enemy.x - centerX,
            enemy.z - centerZ,
            true,
            false,
            counterActive ? 'COUNTER!' : 'GERHANA!',
          );
          hitCount += 1;
        }
      }
      this.pendingDelayedAoEs.push({
        timer: 0.16,
        x: centerX,
        y: centerY,
        z: centerZ,
        radius: skill.radius,
        atk: stats.atk,
        damageMultiplier: skill.damageMultiplier * 0.62 * (counterActive ? 1.25 : 1),
        critChance: counterActive ? 1.0 : stats.critChance + 0.45,
        critBonusMult: critMultBonus,
        color: skill.vfxColor,
        label: 'EKSEKUSI!',
        heavy: true,
        stagger: true,
      });
    } else {
      for (const enemy of activeEnemies) {
        if (!enemy.alive) continue;
        const dist = Math.hypot(enemy.x - centerX, enemy.z - centerZ);
        const cfg = ENEMY_ARCHETYPES[enemy.archetype];
        if (dist <= skill.radius + cfg.radius) {
          const res = this.computePlayerDamage(
            stats.atk,
            cfg.def,
            skill.damageMultiplier * (counterActive ? 1.35 : 1),
            counterActive ? 1.0 : stats.critChance + (slot === 3 ? 0.18 : 0.05),
          );
          this.applyDamageToEnemy(
            enemy,
            res.damage,
            res.isCrit || counterActive,
            enemy.x - centerX,
            enemy.z - centerZ,
            true,
            slot === 3,
            counterActive ? 'COUNTER!' : undefined,
          );
          hitCount += 1;
        }
      }
    }
    if (hitCount > 0) {
      this.hitstopTimer = Math.max(this.hitstopTimer, slot === 3 ? 0.025 : 0.015);
    }
  }

  private performBasicAttack() {
    const cls = CLASS_DEFINITIONS[this.getActiveClassId()];
    const activeApp = this.getActiveAppearance();
    const stats = this.getPlayerStats();
    const rules = getDifficultyCombatRules(this.difficulty);
    if (this.stamina > 0) {
      this.stamina = Math.max(0, this.stamina - 3.5 * rules.staminaCostMult);
      if (this.stamina <= 2) this.triggerExhaustion();
    }

    const airborne = !this.grounded && this.py - groundHeightAt(this.px, this.pz) > 0.45;
    this.isHeavySwing = false;
    this.isAirSwing = airborne;
    this.comboStep = (this.comboStep % 5) + 1;
    this.comboTimer = 1.55;

    const stepDur =
      cls.id === 'shadowblade'
        ? this.comboStep === 5
          ? 0.28
          : this.comboStep === 4
            ? 0.21
            : 0.17
        : cls.id === 'valkyrie'
          ? this.comboStep === 5
            ? 0.35
            : this.comboStep === 4
              ? 0.26
              : 0.23
          : this.comboStep === 5
            ? 0.32
            : this.comboStep === 4
              ? 0.24
              : 0.21;
    this.currentAttackDuration = stepDur;
    this.attackTimer = stepDur;
    this.attackActiveDone = false;
    this.combatStanceTimer = 4.2;
    this.glbCharControllers[this.activeSlotIndex]?.setState('attack', true);
    if (this.comboStep === 5 || (cls.id === 'valkyrie' && this.comboStep === 3)) {
      this.heroSpinTimer = 0.26;
    }
    soundEngine.playSwing(this.comboStep === 5);

    // Mid-Air Per-Job Combat Styles & Plunge Attacks!
    if (airborne) {
      this.isGliding = false;
      const airTarget = this.findCombatTarget(12);
      if (airTarget) {
        this.pyaw = Math.atan2(airTarget.x - this.px, airTarget.z - this.pz);
      }
      if (this.comboStep === 3 || this.comboStep === 5) {
        this.callbacks.onSkillBroadcast({
          effectType: 'basic_slash',
          vfxColor: ELEMENT_COLORS[CLASS_ELEMENTS[cls.id]],
          x: this.px,
          y: this.py,
          z: this.pz,
          yaw: this.pyaw,
          comboStep: this.comboStep,
          classId: cls.id,
        });
      }
      const fx = Math.sin(this.pyaw);
      const fz = Math.cos(this.pyaw);

      if (cls.id === 'valkyrie') {
        // Dragoon Sky-Dive Plunge!
        this.plungeActive = true;
        this.plungeClassId = 'valkyrie';
        this.pvy = -25;
        this.attackActiveDone = true;
        this.spawnSlashArc({ color: '#fbbf24', yaw: this.pyaw, sweepDir: 1, tiltX: 1.1, tiltZ: 0.15, scale: 1.6, duration: 0.26 });
        this.pushDamageNumber(this.px, this.py + 2.2, this.pz, 0, true, { label: 'DRAGOON SKY-DIVE!' });
        return;
      }

      if (cls.id === 'bladeweaver') {
        if (this.comboStep >= 3) {
          this.plungeActive = true;
          this.plungeClassId = 'bladeweaver';
          this.pvy = -22;
          this.attackActiveDone = true;
          this.spawnSlashArc({ color: '#34d399', yaw: this.pyaw, sweepDir: 1, tiltX: 1.1, tiltZ: 0.2, scale: 1.6, duration: 0.26 });
          this.pushDamageNumber(this.px, this.py + 2.2, this.pz, 0, true, { label: 'AERO HELM-BREAKER!' });
          return;
        }
        // Air hit 1-2: brief air hang + cyclone slash!
        this.pvy = Math.max(this.pvy, 3.2);
        this.spawnSlashArc({ color: '#34d399', yaw: this.pyaw, sweepDir: this.comboStep % 2 === 1 ? 1 : -1, tiltX: 0.45, tiltZ: 0.3, scale: 1.35, duration: 0.2 });
      } else if (cls.id === 'shadowblade') {
        // Air Assassination Blink toward target + twin-dagger cross cut!
        if (airTarget && Math.hypot(airTarget.x - this.px, airTarget.z - this.pz) <= 10) {
          this.weaponTrails.spawnAfterimage({
            x: this.px,
            y: this.py,
            z: this.pz,
            yaw: this.pyaw,
            colorHex: '#f43f5e',
            heightScale: activeApp.heightScale,
          });
          const d = Math.hypot(airTarget.x - this.px, airTarget.z - this.pz) || 1;
          const stop = ENEMY_ARCHETYPES[airTarget.archetype].radius + 1.15;
          if (d > stop) {
            this.px += ((airTarget.x - this.px) / d) * (d - stop);
            this.pz += ((airTarget.z - this.pz) / d) * (d - stop);
            this.clampPlayerBounds();
          }
        }
        this.pvy = Math.max(this.pvy, 2.8);
        this.spawnSlashArc({ color: '#f43f5e', yaw: this.pyaw, sweepDir: 1, tiltX: 0.45, tiltZ: 0.35, scale: 1.35, duration: 0.2 });
        this.spawnSlashArc({ color: '#c084fc', yaw: this.pyaw, sweepDir: -1, tiltX: -0.45, tiltZ: -0.35, scale: 1.35, duration: 0.2 });
      } else if (cls.id === 'arcanist') {
        // Aerial Levitation Volley: hover while firing 3 homing starlight orbs downward!
        this.pvy = Math.max(-1.0, this.pvy * 0.25);
        const baseAng = Math.atan2(airTarget ? airTarget.x - this.px : fx, airTarget ? airTarget.z - this.pz : fz);
        const dyDown = airTarget ? (airTarget.y + 1.0 - (this.py + 1.35)) / Math.max(3, Math.hypot(airTarget.x - this.px, airTarget.z - this.pz)) : -0.32;
        [-0.22, 0, 0.22].forEach((angOff) => {
          const ang = baseAng + angOff;
          const dmg = this.computePlayerDamage(stats.atk, 6, 0.85, stats.critChance + 0.08);
          this.spawnProjectile({
            fromPlayer: true,
            x: this.px + Math.sin(ang) * 0.7,
            y: this.py + 1.35,
            z: this.pz + Math.cos(ang) * 0.7,
            dx: Math.sin(ang),
            dz: Math.cos(ang),
            dy: dyDown,
            speed: 27,
            damage: dmg.damage,
            isCrit: dmg.isCrit,
            homing: true,
            color: '#c084fc',
            radius: 0.72,
          });
        });
        this.attackActiveDone = true;
        return;
      }
    }

    // Subtle melee facing assist & lunge
    const startX = this.px;
    const startY = this.py;
    const startZ = this.pz;
    const target = !airborne
      ? this.autoFaceAndLunge(
          cls.isRanged ? cls.attackRange : 5.8,
          cls.isRanged ? 0 : this.comboStep === 5 ? 0.85 : 0.45,
        )
      : this.findCombatTarget(6.5);
    if (!airborne && (this.comboStep === 3 || this.comboStep === 5)) {
      this.callbacks.onSkillBroadcast({
        effectType: 'basic_slash',
        vfxColor: ELEMENT_COLORS[CLASS_ELEMENTS[cls.id]],
        x: this.px,
        y: this.py,
        z: this.pz,
        yaw: this.pyaw,
        comboStep: this.comboStep,
        classId: cls.id,
      });
    }
    // Wuthering Waves Golden Ring Parry check on melee/ranged attack start!
    this.tryParryNearbyEnemy(false);

    const fx = Math.sin(this.pyaw);
    const fz = Math.cos(this.pyaw);
    const counterActive = this.counterBoostTimer > 0;
    if (counterActive) this.counterBoostTimer = 0;

    if (cls.isRanged) {
      const aimX = target ? target.x - this.px : fx;
      const aimZ = target ? target.z - this.pz : fz;
      const baseAng = Math.atan2(aimX, aimZ);
      const stepMult =
        this.comboStep === 5 ? 1.45 : this.comboStep === 4 ? 1.15 : this.comboStep === 3 ? 1.22 : this.comboStep === 2 ? 1.08 : 1.0;
      const mult = stepMult * (counterActive ? 1.55 : 1);

      if (this.comboStep === 5) {
        // Arcanist Step-5 Finisher: Triple Astral Starlight Fan + Nova AoE & +8 MP!
        [-0.24, 0, 0.24].forEach((off, idx) => {
          const ang = baseAng + off;
          const isCenter = idx === 1;
          const dmg = this.computePlayerDamage(stats.atk, 6, isCenter ? mult : mult * 0.72, counterActive ? 1.0 : stats.critChance + 0.12);
          this.spawnProjectile({
            fromPlayer: true,
            x: this.px + Math.sin(ang) * 0.75,
            y: this.py + 1.35,
            z: this.pz + Math.cos(ang) * 0.75,
            dx: Math.sin(ang),
            dz: Math.cos(ang),
            speed: 28,
            damage: dmg.damage,
            isCrit: dmg.isCrit || counterActive,
            heavy: isCenter,
            homing: true,
            color: counterActive ? '#fde047' : isCenter ? '#e879f9' : '#a78bfa',
            radius: isCenter ? 0.95 : 0.68,
            splashRadius: isCenter ? 3.6 : 0,
            mpRestore: isCenter ? 8 : 0,
            scaleX: isCenter ? 1.45 : 1.05,
            scaleY: isCenter ? 1.45 : 1.05,
            scaleZ: isCenter ? 1.45 : 1.05,
          });
        });
      } else if (this.comboStep === 4) {
        [-0.12, 0.12].forEach((off) => {
          const ang = baseAng + off;
          const dmg = this.computePlayerDamage(stats.atk, 6, mult * 0.76, counterActive ? 1.0 : stats.critChance);
          this.spawnProjectile({
            fromPlayer: true,
            x: this.px + Math.sin(ang) * 0.7,
            y: this.py + 1.35,
            z: this.pz + Math.cos(ang) * 0.7,
            dx: Math.sin(ang),
            dz: Math.cos(ang),
            speed: 27,
            damage: dmg.damage,
            isCrit: dmg.isCrit || counterActive,
            homing: true,
            color: '#c084fc',
            radius: 0.68,
          });
        });
      } else {
        const dmg = this.computePlayerDamage(stats.atk, 6, mult, counterActive ? 1.0 : stats.critChance);
        this.spawnProjectile({
          fromPlayer: true,
          x: this.px + fx * 0.7,
          y: this.py + 1.35,
          z: this.pz + fz * 0.7,
          dx: aimX,
          dz: aimZ,
          speed: 26,
          damage: dmg.damage,
          isCrit: dmg.isCrit || counterActive,
          homing: true,
          color: counterActive ? '#fde047' : activeApp.auraColor,
          radius: 0.68,
        });
      }
      this.attackActiveDone = true;
      return;
    }

    // Distinct 5-Hit Per-Job Melee Choreography!
    const elemColor = ELEMENT_COLORS[CLASS_ELEMENTS[cls.id]];
    const slashColor = counterActive ? '#fde047' : this.comboStep === 5 ? '#f8fafc' : elemColor;

    if (cls.id === 'bladeweaver' && this.comboStep === 5 && !airborne) {
      // Bladeweaver Step-5: Iaido Piercing Dash-Slash (4.2m dash + Afterimage + wide piercing wind wave)!
      this.weaponTrails.spawnAfterimage({
        x: startX,
        y: startY,
        z: startZ,
        yaw: this.pyaw,
        colorHex: '#34d399',
        heightScale: activeApp.heightScale,
      });
      this.px += fx * 4.2;
      this.pz += fz * 4.2;
      this.clampPlayerBounds();
      this.py = groundHeightAt(this.px, this.pz);
      this.spawnDashBeam(startX, startY, startZ, this.px, this.py, this.pz, '#34d399');

      const windRes = this.computePlayerDamage(
        stats.atk,
        6,
        1.1 * (counterActive ? 1.35 : 1),
        counterActive ? 1.0 : stats.critChance + 0.1,
      );
      this.spawnProjectile({
        fromPlayer: true,
        x: this.px + fx * 0.9,
        y: this.py + 1.2,
        z: this.pz + fz * 0.9,
        dx: fx,
        dz: fz,
        speed: 25,
        damage: windRes.damage,
        isCrit: windRes.isCrit || counterActive,
        heavy: true,
        piercing: true,
        color: '#34d399',
        radius: 1.3,
        scaleX: 2.25,
        scaleY: 0.55,
        scaleZ: 1.45,
      });
    }

    if (this.comboStep === 1) {
      this.spawnSlashArc({ color: slashColor, yaw: this.pyaw, sweepDir: 1, tiltX: 0.34, tiltZ: 0.24, scale: 1.12, duration: 0.19 });
    } else if (this.comboStep === 2) {
      this.spawnSlashArc({ color: slashColor, yaw: this.pyaw, sweepDir: -1, tiltX: -0.34, tiltZ: -0.24, scale: 1.2, duration: 0.19 });
    } else if (this.comboStep === 3) {
      this.spawnSlashArc({ color: elemColor, yaw: this.pyaw, sweepDir: 1, tiltX: 0.12, tiltZ: 0.14, scale: cls.id === 'valkyrie' ? 1.55 : 1.32, duration: 0.22 });
      if (cls.id === 'shadowblade') {
        this.spawnSlashArc({ color: '#c084fc', yaw: this.pyaw, sweepDir: -1, tiltX: -0.3, tiltZ: -0.25, scale: 1.28, duration: 0.2 });
      }
    } else if (this.comboStep === 4) {
      if (cls.id === 'bladeweaver') {
        // Step-4 Rising Wind Launcher pillar!
        this.spawnVfxPillar(this.px + fx * 1.4, this.py, this.pz + fz * 1.4, '#34d399', 1.7, 4.2, 0.36);
      }
      this.spawnSlashArc({ color: elemColor, yaw: this.pyaw, sweepDir: -1, tiltX: -0.52, tiltZ: 0.22, scale: 1.38, duration: 0.22 });
      if (cls.id === 'shadowblade') {
        this.spawnSlashArc({ color: '#f43f5e', yaw: this.pyaw, sweepDir: 1, tiltX: 0.52, tiltZ: -0.22, scale: 1.38, duration: 0.22 });
      }
    } else {
      // Step-5 Grand Job Finisher!
      this.spawnSlashArc({ color: elemColor, yaw: this.pyaw, sweepDir: 1, tiltX: 0.16, tiltZ: 0.2, scale: 1.62, duration: 0.26 });
      this.spawnSlashArc({ color: '#fde047', yaw: this.pyaw + Math.PI, sweepDir: -1, tiltX: -0.16, tiltZ: -0.2, scale: 1.46, duration: 0.24 });
      this.spawnVfxRing(this.px, this.py + 0.14, this.pz, elemColor, 4.2, 0.38);
      if (cls.id === 'valkyrie') {
        const slamX = this.px + fx * 1.6;
        const slamZ = this.pz + fz * 1.6;
        this.weaponTrails.spawnJumpShockwave(slamX, groundHeightAt(slamX, slamZ) + 0.06, slamZ, '#fbbf24', 4.8);
      }
    }

    // Store whether this swing carries a Counter Boost for resolveMeleeHitFrame
    if (counterActive) {
      this.counterBoostTimer = -1; // sentinel consumed in resolveMeleeHitFrame
    }
  }

  private resolveMeleeHitFrame() {
    const cls = CLASS_DEFINITIONS[this.getActiveClassId()];
    const stats = this.getPlayerStats();
    const fx = Math.sin(this.pyaw);
    const fz = Math.cos(this.pyaw);
    const counterHit = this.counterBoostTimer === -1;
    if (counterHit) this.counterBoostTimer = 0;

    const stepMult =
      this.comboStep === 5
        ? 1.68
        : this.comboStep === 4
          ? 1.32
          : this.comboStep === 3
            ? 1.2
            : this.comboStep === 2
              ? 1.08
              : 0.96;
    const mult = stepMult * (counterHit ? 1.35 : 1);
    const is360Sweep =
      this.comboStep === 5 ||
      this.isAirSwing ||
      (cls.id === 'valkyrie' && this.comboStep === 3) ||
      (cls.id === 'bladeweaver' && this.comboStep >= 4);
    const isValkyrieThrust = cls.id === 'valkyrie' && (this.comboStep === 1 || this.comboStep === 2 || this.comboStep === 4);
    const extraReach =
      this.comboStep === 5
        ? 1.25
        : isValkyrieThrust
          ? 1.45
          : this.comboStep >= 3
            ? 0.75
            : 0.4;
    const vibOverride = cls.id === 'valkyrie' && this.comboStep === 5 ? 46 : this.comboStep === 5 ? 28 : undefined;

    let anyHit = this.damageObelisksInArea(
      this.px + fx * 1.3,
      this.pz + fz * 1.3,
      cls.attackRange + extraReach * 0.6,
      Math.round(stats.atk * mult),
      this.comboStep === 5 || counterHit,
    );

    for (const enemy of this.getActiveCombatEnemies()) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.px;
      const dz = enemy.z - this.pz;
      const dist = Math.hypot(dx, dz);
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      const reach = cls.attackRange + extraReach + cfg.radius;
      if (dist > reach) continue;

      if (!is360Sweep) {
        const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
        const arcTol = isValkyrieThrust ? cls.attackArc + 0.12 : cls.attackArc + 0.28;
        if (dot < Math.cos(arcTol) && dist > 2.2) continue;
      }

      const res = this.computePlayerDamage(
        stats.atk,
        cfg.def,
        mult,
        counterHit ? 1.0 : stats.critChance + (this.comboStep === 5 ? 0.12 : 0),
      );
      this.applyDamageToEnemy(
        enemy,
        res.damage,
        res.isCrit || counterHit,
        dx,
        dz,
        this.comboStep >= 4,
        this.comboStep >= 4,
        counterHit ? 'COUNTER!' : undefined,
        vibOverride,
      );
      anyHit = true;
    }

    if (anyHit) {
      if (this.comboStep === 5) {
        if (cls.id === 'bladeweaver') {
          this.forteGauge = Math.min(100, this.forteGauge + 8);
        }
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.024);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.22);
      }
    }
  }

  private spawnShockWave(
    x: number,
    y: number,
    z: number,
    color: string,
    maxRadius: number,
    speed: number,
    damage: number,
  ) {
    const slot = this.shockWaves.find((s) => !s.active) || this.shockWaves[0];
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.radius = 1.1;
    slot.maxRadius = maxRadius;
    slot.speed = speed;
    slot.damage = damage;
    slot.hitPlayer = false;
    slot.mat.color.set(color);
    slot.mat.opacity = 0.92;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(1.1);
    slot.mesh.visible = true;
    this.weaponTrails.spawnJumpShockwave(x, groundHeightAt(x, z) + 0.06, z, color, Math.min(8.5, maxRadius * 0.5));
    if (Math.hypot(this.px - x, this.pz - z) <= maxRadius + 5) {
      this.pushDamageNumber(this.px, this.py + 2.5, this.pz, 0, false, {
        isPlayerHit: true,
        label: 'LONCAT [SPACE]!',
      });
    }
  }

  private applyDamageToEnemy(
    enemy: EnemyEntity,
    damage: number,
    isCrit: boolean,
    dirX: number,
    dirZ: number,
    heavy: boolean,
    canStagger = false,
    customLabel?: string,
    vibrationDmg?: number,
    reactionOpts?: { element?: ElementId; isReactionDamage?: boolean },
  ) {
    if (!enemy.alive) return;
    // Neutral-until-attacked rule: ONLY enemies explicitly damaged by the player become provoked!
    enemy.provoked = true;
    enemy.provokedTimer = 28;
    const cfg = ENEMY_ARCHETYPES[enemy.archetype];
    const isBoss = Boolean(cfg.isBoss);
    const isReaction = Boolean(reactionOpts?.isReactionDamage);
    enemy.hitFlashTimer = 0.085;
    if (!isReaction) {
      soundEngine.playHit(isCrit || heavy);
    }

    // Cataclysm Ward (80% DR while Aether Obelisks tether this Boss), Voidshield Elite (65% non-heavy/non-reaction DR), & Colossus Shield (55% DR)
    const cataclysmWarded =
      this.cataclysmBossId === enemy.id && this.cataclysmObelisks.some((o) => o.alive);
    const voidShieldActive =
      enemy.eliteAffix === 'voidshield' && enemy.stagger > 0 && enemy.staggerTimer <= 0;
    const colossusShieldActive =
      enemy.archetype === 'colossus' && enemy.stagger > 0 && enemy.staggerTimer <= 0;

    let baseDmg = damage;
    let staggerLabel = customLabel;
    if (cataclysmWarded && customLabel !== 'CATACLYSM SHATTERED!') {
      baseDmg = Math.max(1, Math.round(baseDmg * 0.2));
      staggerLabel = staggerLabel || 'CATACLYSM WARD';
    } else if (voidShieldActive && !heavy && !isReaction && customLabel !== 'PARRY!') {
      baseDmg = Math.max(1, Math.round(baseDmg * 0.35));
      staggerLabel = staggerLabel || 'AETHER SHIELD';
    } else if (colossusShieldActive && !heavy && !isReaction && customLabel !== 'PARRY!') {
      baseDmg = Math.max(1, Math.round(baseDmg * 0.45));
      staggerLabel = staggerLabel || 'SHIELD';
    }

    // Immobilized / Staggered enemies take +50% Resonance Weakness damage!
    const finalDamage = enemy.staggerTimer > 0 ? Math.round(baseDmg * 1.5) : baseDmg;

    // Increment anime Hit Combo Counter, Overdrive, Forte Circuit & Concerto Energy!
    const activeClass = this.getActiveClassId();
    if (!isReaction) {
      this.hitComboCount += 1;
      this.hitComboDecayTimer = 3.8;
      if (this.overdriveTimer <= 0) {
        this.aetherGauge = Math.min(100, this.aetherGauge + (heavy || isCrit ? 10 : 6));
      }
      const baseForteGain = heavy ? 18 : 11;
      const forteGain = activeClass === 'bladeweaver' ? Math.round(baseForteGain * 1.15) : baseForteGain;
      this.forteGauge = Math.min(100, this.forteGauge + forteGain);
      this.concertoGauge = Math.min(100, this.concertoGauge + (heavy ? 14 : 8));
      this.mp = Math.min(this.maxMp, this.mp + (heavy ? 5 : 2.5));
    }

    // Wuthering Waves Vibration Strength (White Stagger Bar) break logic!
    let vibAmt = vibrationDmg ?? (heavy ? 24 : 9);
    if (activeClass === 'valkyrie') {
      vibAmt = Math.round(vibAmt * 1.25);
    }
    if ((colossusShieldActive || voidShieldActive) && (heavy || customLabel === 'PARRY!')) {
      vibAmt = Math.round((vibrationDmg ?? 36) * 1.35);
    }
    if (!cataclysmWarded && enemy.staggerTimer <= 0 && enemy.stagger > 0 && vibAmt > 0) {
      const vibRes = applyVibrationDamage(enemy.stagger, enemy.maxStagger, vibAmt);
      enemy.stagger = vibRes.nextStagger;
      if (vibRes.broken) {
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.chargeTimer = 0;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
        enemy.rig.body.scale.setScalar(1);
        enemy.staggerTimer = isBoss ? 4.2 : 3.6;
        staggerLabel = 'VIBRATION BREAK!';
        soundEngine.playForteBurst();
        this.spawnVfxRing(enemy.x, enemy.y + 0.2, enemy.z, '#ffffff', isBoss ? 7.5 : 4.2, 0.5);
      } else if (canStagger && !isBoss && enemy.windupTimer > 0) {
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
        enemy.rig.body.scale.setScalar(1);
        enemy.staggerTimer = 0.85;
        staggerLabel = staggerLabel || 'STAGGER!';
      }
    }

    const len = Math.hypot(dirX, dirZ) || 1;
    const kb = isBoss ? 0.45 : heavy ? 7.8 : 4.0;
    enemy.vx += (dirX / len) * kb;
    enemy.vz += (dirZ / len) * kb;

    this.spawnParticles(
      enemy.x,
      enemy.y + (isBoss ? 2.5 : 1.0),
      enemy.z,
      isCrit ? '#fbbf24' : this.getActiveAppearance().auraColor,
      isCrit || heavy ? 12 : 6,
      isCrit ? 6.2 : 4.4,
    );
    this.pushDamageNumber(
      enemy.x,
      enemy.y + (isBoss ? 4.4 : 1.9),
      enemy.z,
      finalDamage,
      isCrit,
      staggerLabel ? { label: staggerLabel } : undefined,
    );

    // Apply HP reduction
    if (isBoss && !enemy.isAbyssTrialMob) {
      this.totalBossDamage += finalDamage;
      this.callbacks.onBossDamageDealt(finalDamage, enemy.archetype as SyncedBossId);
    }
    enemy.hp = Math.max(0, enemy.hp - finalDamage);

    // Trigger Boss Phase 2 (<=55%) & Phase 3 (<=28%) Aether Cataclysm Obelisks!
    if (
      enemy.alive &&
      enemy.hp > 0 &&
      enemy.archetype === 'boss' &&
      this.cataclysmObelisks.length === 0
    ) {
      const hpPct = enemy.hp / Math.max(1, enemy.maxHp);
      if (hpPct <= 0.55 && !enemy.cataclysmTriggeredP2) {
        enemy.cataclysmTriggeredP2 = true;
        this.spawnCataclysmObelisks(enemy);
      } else if (hpPct <= 0.28 && !enemy.cataclysmTriggeredP3) {
        enemy.cataclysmTriggeredP3 = true;
        this.spawnCataclysmObelisks(enemy);
      }
    }

    // Elemental Resonance Reactions + Shadowblade 5-Stack Shadow Mark Umbral Detonation (guarded against recursion!)
    if (!isReaction && enemy.hp > 0) {
      const triggerElement = reactionOpts?.element ?? CLASS_ELEMENTS[activeClass];
      if (enemy.primedElement && enemy.primedTimer > 0 && enemy.primedElement !== triggerElement) {
        const rx = resolveElementalReaction(enemy.primedElement, triggerElement);
        if (rx) {
          enemy.primedElement = null;
          enemy.primedTimer = 0;
          this.lastReactionLabel = rx.label;
          this.lastReactionTimer = 3.2;
          this.skillVfx.triggerElementalReactionVfx({
            reaction: rx.id,
            x: enemy.x,
            y: enemy.y,
            z: enemy.z,
            radius: rx.aoeRadius,
          });
          soundEngine.playSkill('burst');
          const stats = this.getPlayerStats();
          const rxBaseDmg = Math.max(12, Math.round(stats.atk * rx.damageMultiplier));
          for (const other of this.getActiveCombatEnemies()) {
            if (!other.alive) continue;
            const oCfg = ENEMY_ARCHETYPES[other.archetype];
            if (Math.hypot(other.x - enemy.x, other.z - enemy.z) <= rx.aoeRadius + oCfg.radius) {
              this.applyDamageToEnemy(
                other,
                rxBaseDmg,
                true,
                other.x - enemy.x,
                other.z - enemy.z,
                true,
                true,
                rx.label,
                rx.bonusStagger,
                { element: triggerElement, isReactionDamage: true },
              );
            }
          }
        }
      } else {
        enemy.primedElement = triggerElement;
        enemy.primedTimer = 6.0;
      }

      // Shadowblade Dual-Wield Shadow Mark (1..5 stacks -> UMBRAL DETONATION!)
      if (activeClass === 'shadowblade' && enemy.alive && enemy.hp > 0) {
        const markGain = heavy || this.isHeavySwing || this.isAirSwing || this.comboStep >= 4 ? 2 : 1;
        enemy.shadowMarks = Math.min(5, enemy.shadowMarks + markGain);
        if (enemy.shadowMarks >= 5) {
          enemy.shadowMarks = 0;
          const stats = this.getPlayerStats();
          const umbralDmg = Math.max(18, Math.round(stats.atk * 1.85));
          this.skillVfx.triggerSkillVfx({
            effectType: 'eclipse_cross',
            color: '#f43f5e',
            startX: this.px,
            startY: this.py,
            startZ: this.pz,
            targetX: enemy.x,
            targetY: enemy.y,
            targetZ: enemy.z,
            yaw: this.pyaw,
            radius: 4.4,
          });
          this.spawnParticles(enemy.x, enemy.y + 1.3, enemy.z, '#f43f5e', 20, 7.5);
          for (const other of this.getActiveCombatEnemies()) {
            if (!other.alive) continue;
            const oCfg = ENEMY_ARCHETYPES[other.archetype];
            if (Math.hypot(other.x - enemy.x, other.z - enemy.z) <= 4.4 + oCfg.radius) {
              this.applyDamageToEnemy(
                other,
                umbralDmg,
                true,
                other.x - enemy.x,
                other.z - enemy.z,
                true,
                true,
                'UMBRAL DETONATION!',
                48,
                { element: 'umbral', isReactionDamage: true },
              );
            }
          }
        }
      }
    }

    if (enemy.alive && enemy.hp <= 0) {
      this.handleEnemyKilled(enemy);
    }
  }

  private handleEnemyKilled(enemy: EnemyEntity) {
    if (!enemy.alive) return;
    enemy.alive = false;
    if (enemy.rig.animatedGlb) {
      enemy.rig.animatedGlb.playAnimation('Death', true);
      enemy.koTimer = Math.max(2.2, enemy.rig.animatedGlb.deathDuration + 1.4);
    } else if (enemy.rig.fbxMonster) {
      enemy.rig.fbxMonster.setState('death', true);
      enemy.koTimer = Math.max(1.8, enemy.rig.fbxMonster.deathDuration + 0.35);
    } else {
      enemy.koTimer = 0.45;
    }
    const cfg = ENEMY_ARCHETYPES[enemy.archetype];
    const isBoss = Boolean(cfg.isBoss);
    enemy.respawnTimer = isBoss ? 35 : 14;
    enemy.rig.telegraphRing.visible = false;
    enemy.rig.parryRing.visible = false;
    enemy.parryable = false;
    enemy.windupTimer = 0;

    if (enemy.id === this.cataclysmBossId) {
      this.clearCataclysmObelisks();
    }

    // Abyssal Trial enemies advance waves via updateAbyssalTrial without triggering open-world rewards/gameOver!
    if (enemy.isAbyssTrialMob) {
      this.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, '#fb7185', 18, 6.5);
      this.spawnLootOrbs(enemy.x, enemy.y, enemy.z, 2);
      return;
    }

    if (cfg.isBoss && enemy.archetype === this.activeBossLock) {
      this.releaseBossArenaLock();
    }

    // Boss & Mini-Boss Echo Relic Drops & Mastery Upgrade (Lv.1 -> Lv.5) + Regular Monster Lv.1 Unlock!
    if (isBoss) {
      const droppedEchoId: EchoId =
        enemy.archetype === 'frostfang'
          ? 'wolf'
          : enemy.archetype === 'tidewarden'
            ? 'sentinel'
            : enemy.archetype === 'colossus'
              ? 'golem'
              : 'boss';
      const currentLvl = this.echoRelics[droppedEchoId] ?? 0;
      const newLevel = Math.min(5, currentLvl + 1);
      this.echoRelics = { ...this.echoRelics, [droppedEchoId]: newLevel };
      this.recomputeStats(false);
      this.callbacks.onEchoRelicDropped?.({ echoId: droppedEchoId, newLevel });
      this.pushDamageNumber(enemy.x, enemy.y + 3.2, enemy.z, 0, true, {
        label: `ECHO RELIC NAIK! ${ECHO_DEFINITIONS[droppedEchoId].shortName.toUpperCase()} Lv.${newLevel}`,
      });
    } else if (
      enemy.archetype === 'wolf' ||
      enemy.archetype === 'sentinel' ||
      enemy.archetype === 'golem'
    ) {
      const echoId: EchoId = enemy.archetype;
      if ((this.echoRelics[echoId] ?? 0) < 1) {
        this.echoRelics = { ...this.echoRelics, [echoId]: 1 };
        this.recomputeStats(false);
        this.callbacks.onEchoRelicDropped?.({ echoId, newLevel: 1 });
        this.pushDamageNumber(enemy.x, enemy.y + 2.7, enemy.z, 0, true, {
          label: `ECHO RELIC BARU: ${ECHO_DEFINITIONS[echoId].shortName.toUpperCase()} Lv.1!`,
        });
      }
    }

    const diff = getDifficultyMultipliers(this.difficulty);
    const affixRewardMult = enemy.eliteAffix ? ELITE_AFFIX_DEFINITIONS[enemy.eliteAffix].rewardMult : 1.0;
    this.enemiesDefeated += 1;
    const goldGain = Math.round(cfg.goldReward * diff.rewardMult * affixRewardMult);
    this.goldEarnedSession += goldGain;

    // Reduced free potion drops (every 6 kills or any Boss kill)
    if (this.potions < 5 && (isBoss || this.enemiesDefeated % 6 === 0)) {
      this.potions += 1;
    }

    const stats = this.getPlayerStats();
    const boostedXp = Math.round(cfg.xpReward * diff.rewardMult * affixRewardMult * (1 + stats.expBonusPct / 100));

    this.spawnParticles(enemy.x, enemy.y + 1.0, enemy.z, '#fbbf24', 18, 6.2);
    this.spawnLootOrbs(enemy.x, enemy.y, enemy.z, isBoss ? 6 : 3);
    this.callbacks.onProgressionEvent({
      xpGain: boostedXp,
      goldGain,
      bossKill: enemy.archetype === 'boss',
      guildExp: isBoss ? 180 : enemy.eliteAffix ? 65 : 35,
    });

    if (enemy.archetype === 'boss') {
      soundEngine.playLevelUp();
      this.callbacks.onGameOver({
        victory: true,
        title: 'Aether Wyrm Ignis Dikalahkan!',
        enemiesDefeated: this.enemiesDefeated,
        bossDamageDealt: this.totalBossDamage,
        goldEarned: this.goldEarnedSession,
        levelReached: this.profile.level,
        elapsedSeconds: Math.round(this.sessionElapsed),
      });
    }
  }

  private hurtPlayer(
    rawDamage: number,
    debuff?: 'burn' | 'frostbite' | 'shock' | 'gravity',
    skipHitstun = false,
    bypassDashInvuln = false,
  ) {
    if (isInSafeZone(this.px, this.pz, this.abyssTrial.active)) {
      return;
    }
    const invulnBlocked =
      !skipHitstun &&
      this.invulnTimer > 0 &&
      !(bypassDashInvuln && this.dashTimer > 0);
    if (invulnBlocked || this.hp <= 0 || this.phase !== 'playing') return;

    const stats = this.getPlayerStats();
    const activeClass = this.getActiveClassId();
    const res = computeDamage(rawDamage, stats.def, this.shockTimer > 0 ? 1.22 : 1.0, 0, 1, 0.5);
    let finalDmg = res.damage;
    if (activeClass === 'valkyrie') {
      finalDmg = Math.max(1, Math.round(finalDmg * 0.78));
    }
    const hasAegisPoise = this.aegisShieldTimer > 0;
    const valkyrieHeavyGuard = activeClass === 'valkyrie' && this.isHeavySwing && this.attackTimer > 0.1;
    if (hasAegisPoise || valkyrieHeavyGuard) {
      finalDmg = Math.max(1, Math.round(finalDmg * 0.5));
    }
    this.hp = Math.max(0, this.hp - finalDmg);

    // Valkyrie Aegis Guard-Counter!
    let triggeredGuardCounter = false;
    if (activeClass === 'valkyrie' && (hasAegisPoise || valkyrieHeavyGuard) && !skipHitstun && this.hp > 0) {
      triggeredGuardCounter = true;
      this.counterBoostTimer = 3.0;
      this.forteGauge = Math.min(100, this.forteGauge + 20);
      soundEngine.playParry();
      this.weaponTrails.spawnJumpShockwave(this.px, this.py + 0.06, this.pz, '#fde047', 4.6);
    }

    if (!skipHitstun) {
      this.invulnTimer = hasAegisPoise ? 0.28 : 0.36;
      this.combatStanceTimer = 4.2;
      if (!hasAegisPoise && !valkyrieHeavyGuard) {
        this.swapLockTimer = 0.85;
      }
      this.playerHitFlash = 0.12;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + (hasAegisPoise ? 0.18 : 0.45));
      if (!hasAegisPoise && !valkyrieHeavyGuard) {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
      }
      soundEngine.playPlayerHurt();
      if (this.healChannelTimer > 0 && !hasAegisPoise) {
        this.healChannelTimer = 0;
        this.pushDamageNumber(this.px, this.py + 2.5, this.pz, 0, false, {
          isPlayerHit: true,
          label: 'HEAL TERGANGGU!',
        });
      }
    }

    if (debuff === 'burn') {
      this.burnTimer = Math.max(this.burnTimer, 4.5);
    } else if (debuff === 'frostbite') {
      this.frostbiteTimer = Math.max(this.frostbiteTimer, 4.5);
    } else if (debuff === 'shock') {
      this.shockTimer = Math.max(this.shockTimer, 5.0);
    } else if (debuff === 'gravity') {
      this.gravityTimer = Math.max(this.gravityTimer, 4.0);
    }

    this.spawnParticles(this.px, this.py + 1.1, this.pz, hasAegisPoise ? '#fcd34d' : '#ef4444', skipHitstun ? 6 : 14, 5.2);
    this.pushDamageNumber(this.px, this.py + 2.1, this.pz, finalDmg, false, {
      isPlayerHit: true,
      label: triggeredGuardCounter ? 'AEGIS GUARD-COUNTER!' : hasAegisPoise ? 'AEGIS' : undefined,
    });

    if (this.hp <= 0) {
      if (this.abyssTrial.active) {
        this.finishAbyssalTrial(false);
      } else {
        this.defeatDelayTimer = 0.55;
      }
    }
  }

  private spawnHazardZone(kind: 'magma' | 'frost' | 'whirlpool', x: number, z: number, radius: number, life: number) {
    const slot = this.hazardZones.find((h) => !h.active) || this.hazardZones[0];
    slot.active = true;
    slot.kind = kind;
    slot.x = x;
    slot.z = z;
    slot.y = groundHeightAt(x, z) + 0.08;
    slot.radius = radius;
    slot.life = life;
    slot.maxLife = life;
    slot.mat.color.set(kind === 'magma' ? '#f97316' : kind === 'frost' ? '#38bdf8' : '#22d3ee');
    slot.mat.opacity = 0.58;
    slot.mesh.position.set(slot.x, slot.y, slot.z);
    slot.mesh.scale.setScalar(radius);
    slot.mesh.visible = true;
  }

  private summonIgnisMinions() {
    const candidates = this.enemies
      .filter((m) => {
        const mCfg = ENEMY_ARCHETYPES[m.archetype];
        return !mCfg.isBoss && m.archetype !== 'colossus';
      })
      .sort((a, b) => Number(a.alive) - Number(b.alive));

    let woken = 0;
    for (const m of candidates) {
      if (woken >= 2) break;
      const side = woken === 0 ? -1 : 1;
      const sx = BOSS_ARENA_CENTER.x + side * 11.5;
      const sz = BOSS_ARENA_CENTER.z + 9.5;
      m.alive = true;
      m.isArenaSummon = true;
      m.provoked = true;
      m.provokedTimer = 60;
      m.hp = m.maxHp;
      m.stagger = m.maxStagger;
      m.x = sx;
      m.z = sz;
      m.y = groundHeightAt(sx, sz);
      m.koTimer = 0;
      m.windupTimer = 0;
      m.cooldownTimer = 0.8;
      m.rig.root.position.set(sx, m.y, sz);
      m.rig.body.rotation.set(0, 0, 0);
      m.rig.body.scale.setScalar(1);
      m.rig.root.visible = this.phase !== 'customizing';
      this.spawnVfxRing(sx, m.y + 0.2, sz, '#f97316', 3.5, 0.45);
      woken += 1;
    }
    this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, { label: 'IGNIS MEMANGGIL GARDA!' });
  }

  private updateBossArenaLock(dt: number, elapsed: number) {
    // Animate Sanctuary Safe Zone barrier ring & gentle Sanctuary protection/recovery aura
    const showSafeZone = !this.abyssTrial.active && this.phase !== 'customizing';
    this.safeZoneRingMesh.visible = showSafeZone;
    this.safeZoneWallMesh.visible = showSafeZone;
    if (showSafeZone) {
      this.safeZoneRingMat.opacity = 0.34 + Math.sin(elapsed * 2.4) * 0.1;
      this.safeZoneWallMat.opacity = 0.055 + Math.sin(elapsed * 2.4) * 0.02;
      this.safeZoneWallMesh.rotation.y += dt * 0.12;
    }

    const inSafeNow = isInSafeZone(this.px, this.pz, this.abyssTrial.active);
    if (this.phase === 'playing') {
      if (inSafeNow !== this.wasInSafeZone) {
        this.wasInSafeZone = inSafeNow;
        this.pushDamageNumber(this.px, this.py + 2.4, this.pz, 0, true, {
          isHeal: inSafeNow,
          label: inSafeNow ? 'MEMASUKI ZONA AMAN' : 'KELUAR ZONA AMAN',
        });
      }
      if (inSafeNow && this.hp > 0) {
        this.burnTimer = 0;
        this.frostbiteTimer = 0;
        this.shockTimer = 0;
        this.gravityTimer = 0;
        this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.12 * dt);
        this.mp = Math.min(this.maxMp, this.mp + this.maxMp * 0.16 * dt);
      }
    }

    if (this.abyssTrial.active) return;
    if (this.activeBossLock) {
      const bossEnt = this.enemies.find((e) => e.archetype === this.activeBossLock);
      if (!bossEnt || !bossEnt.alive) {
        this.releaseBossArenaLock();
      } else {
        const cfg = BOSS_ARENA_CONFIGS[this.activeBossLock];
        const cy = groundHeightAt(cfg.center.x, cfg.center.z);
        this.bossBarrierMesh.position.set(cfg.center.x, cy + 4.1, cfg.center.z);
        this.bossBarrierMesh.scale.set(cfg.radius, 1, cfg.radius);
        this.bossBarrierMesh.rotation.y += dt * 0.25;
        this.bossBarrierMat.color.set(cfg.color);
        this.bossBarrierMat.opacity = 0.24 + Math.sin(elapsed * 4.5) * 0.08;
        this.bossBarrierMesh.visible = true;
        return;
      }
    }

    for (const e of this.enemies) {
      if (!e.alive || !ENEMY_ARCHETYPES[e.archetype].isBoss) continue;
      const arenaCfg = BOSS_ARENA_CONFIGS[e.archetype as BossArchetypeId];
      if (!arenaCfg) continue;
      const dist = Math.hypot(this.px - arenaCfg.center.x, this.pz - arenaCfg.center.z);
      // Only lock Boss Arena once the player attacks/provokes the Boss inside its arena
      const engaged = e.provoked && dist <= arenaCfg.radius;
      if (engaged) {
        this.activeBossLock = arenaCfg.archetype;
        this.bossBarrierMat.color.set(arenaCfg.color);
        this.bossBarrierMesh.visible = true;
        soundEngine.playTelegraph();
        this.pushDamageNumber(this.px, this.py + 2.4, this.pz, 0, true, { label: 'ARENA TERKUNCI!' });
        break;
      }
    }
  }

  private clampPlayerBounds() {
    const dist = Math.hypot(this.px, this.pz);
    if (dist > WORLD_PLAYABLE_RADIUS) {
      const s = WORLD_PLAYABLE_RADIUS / dist;
      this.px *= s;
      this.pz *= s;
    }
    if (this.abyssTrial.active) {
      const dx = this.px - ABYSS_ARENA_CENTER.x;
      const dz = this.pz - ABYSS_ARENA_CENTER.z;
      const bDist = Math.hypot(dx, dz);
      const maxR = ABYSS_ARENA_RADIUS - 0.85;
      if (bDist > maxR) {
        const scale = maxR / bDist;
        this.px = ABYSS_ARENA_CENTER.x + dx * scale;
        this.pz = ABYSS_ARENA_CENTER.z + dz * scale;
      }
      return;
    }
    if (this.activeBossLock) {
      const cfg = BOSS_ARENA_CONFIGS[this.activeBossLock];
      const dx = this.px - cfg.center.x;
      const dz = this.pz - cfg.center.z;
      const bDist = Math.hypot(dx, dz);
      const maxR = cfg.radius - 0.85;
      if (bDist > maxR) {
        const scale = maxR / bDist;
        this.px = cfg.center.x + dx * scale;
        this.pz = cfg.center.z + dz * scale;
      }
    }
  }

  private updateSimulation(dt: number, simDt: number) {
    // Animate world landmarks & ambient petals/clouds even during title screen!
    const elapsed = performance.now() * 0.001;
    this.worldProps.spireCrystal.rotation.y += dt * 0.65;
    this.worldProps.spireCrystal.position.y = 6.4 + Math.sin(elapsed * 1.8) * 0.35;
    this.worldProps.spireRings[0].rotation.z += dt * 0.55;
    this.worldProps.spireRings[1].rotation.z -= dt * 0.42;
    this.worldProps.raidPortalRing.rotation.z += dt * 1.1;

    // Gentle hover animation on NPC Elara's quest diamond & unopened chest beacons
    this.worldProps.npcElara.marker.rotation.y += dt * 2.2;
    this.worldProps.npcElara.marker.position.y = 2.25 + Math.sin(elapsed * 3.0) * 0.14;
    for (const c of this.worldProps.chests) {
      if (!c.opened) {
        c.beacon.rotation.y += dt * 2.5;
        c.beacon.position.y = 1.55 + Math.sin(elapsed * 3.2 + c.x) * 0.14;
      }
    }

    // Update wind grass shader uniform, world extras, ambient petals, volcanic embers & clouds
    this.worldProps.windUniform.value = elapsed;
    this.worldProps.updateWorldExtras(dt, elapsed);
    const ambientStride = this.isMobile ? 3 : 2;
    const ambientTick = this.frameCounter % ambientStride === 0;
    const ambientDt = dt * ambientStride;
    if (ambientTick) {
      for (let i = 0; i < this.worldProps.emberData.length; i++) {
        const em = this.worldProps.emberData[i];
        em.y += em.speedY * ambientDt;
        if (em.y > em.baseY + 8.5) {
          em.y = em.baseY;
        }
        _dummy.position.set(
          em.x + Math.sin(elapsed * 2 + em.phase) * 0.35,
          em.y,
          em.z + Math.cos(elapsed * 1.8 + em.phase) * 0.35,
        );
        _dummy.rotation.set(elapsed + em.phase, elapsed * 1.5, 0);
        _dummy.scale.setScalar(0.85 + Math.sin(elapsed * 3 + em.phase) * 0.25);
        _dummy.updateMatrix();
        this.worldProps.embersMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.worldProps.embersMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.worldProps.petalData.length; i++) {
        const p = this.worldProps.petalData[i];
        p.y -= p.speedY * ambientDt;
        p.x += Math.sin(elapsed * 1.3 + p.phase) * 0.5 * ambientDt;
        p.z += Math.cos(elapsed * 1.1 + p.phase) * 0.4 * ambientDt;
        if (p.y < p.groundY + 0.2) {
          p.y = p.groundY + 7 + (i % 5);
        }
        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(elapsed + p.phase, elapsed * 0.7 + p.phase, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        this.worldProps.petalsMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.worldProps.petalsMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < this.worldProps.cloudPositions.length; i++) {
        const c = this.worldProps.cloudPositions[i];
        c.x += c.speed * ambientDt;
        if (c.x > 300) c.x = -300;
        _dummy.position.set(c.x, c.y, c.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(c.sx, c.sy, c.sz);
        _dummy.updateMatrix();
        this.worldProps.cloudsMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.worldProps.cloudsMesh.instanceMatrix.needsUpdate = true;
    }

    // Animate particles, AAA skill VFX, True 3D Weapon Ribbon Trails, shockwaves & VFX rings
    this.updateParticlesAndVfx(dt);
    this.skillVfx.update(simDt);
    this.weaponTrails.update(dt);
    if (this.cameraZoomPunch > 0) {
      this.cameraZoomPunch = Math.max(0, this.cameraZoomPunch - dt * 4.3);
    }
    if (this.lastReactionTimer > 0) {
      this.lastReactionTimer = Math.max(0, this.lastReactionTimer - dt);
    }
    if (this.fovBoost > 0.01) {
      this.fovBoost = Math.max(0, this.fovBoost - dt * 18);
      this.camera.fov = 56 + this.fovBoost;
      this.camera.updateProjectionMatrix();
    } else if (this.camera.fov !== 56) {
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
    }

    const timeDilation = computeTimeSlowDilation(this.slowMoTimer, WUWA_SLOWMO_DURATION);
    const waveDt = simDt * timeDilation.enemyTimeScale;
    for (const sw of this.shockWaves) {
      if (!sw.active) continue;
      sw.radius += sw.speed * waveDt;
      if (sw.radius >= sw.maxRadius) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      sw.mesh.scale.setScalar(sw.radius);
      const t = sw.radius / sw.maxRadius;
      sw.mat.opacity = (1 - t) * 0.92;
      const d = Math.hypot(this.px - sw.x, this.pz - sw.z);
      const groundGap = this.py - groundHeightAt(this.px, this.pz);
      if (!sw.hitPlayer && Math.abs(d - sw.radius) < 1.15 && groundGap < 1.25) {
        sw.hitPlayer = true;
        const hex = sw.mat.color.getHex();
        const swDebuff =
          hex === 0x38bdf8 ? 'frostbite' : hex === 0x22d3ee ? 'shock' : hex === 0xa855f7 ? 'gravity' : 'burn';
        this.hurtPlayer(sw.damage, swDebuff, false, this.aegisShieldTimer <= 0);
      }
    }

    // Smooth zone-reactive fog transition across 620x620 6-biome world
    if (this.scene.fog instanceof THREE.FogExp2) {
      const zNow = getZoneAt(this.px, this.pz);
      let targetDensity = this.timeOfDay === 'night' ? 0.0028 : this.timeOfDay === 'sunset' ? 0.0024 : 0.002;
      if (zNow.id === 'caldera') {
        this.fogTargetColor.set('#582628');
        targetDensity = 0.0036;
      } else if (zNow.id === 'tundra') {
        this.fogTargetColor.set(this.timeOfDay === 'night' ? '#1e3a5f' : '#cbeafe');
        targetDensity = 0.0025;
      } else if (zNow.id === 'ruins') {
        this.fogTargetColor.set(this.timeOfDay === 'night' ? '#1e244a' : '#7382b8');
        targetDensity = 0.0028;
      } else if (zNow.id === 'lake') {
        this.fogTargetColor.set(this.timeOfDay === 'night' ? '#132a47' : '#a8dcf5');
        targetDensity = 0.0022;
      } else {
        this.fogTargetColor.set(
          this.timeOfDay === 'sunset' ? '#f4ab86' : this.timeOfDay === 'night' ? '#13213d' : '#c7e4f8',
        );
      }
      this.scene.fog.color.lerp(this.fogTargetColor, 1 - Math.exp(-2.2 * dt));
      this.scene.fog.density += (targetDensity - this.scene.fog.density) * (1 - Math.exp(-2.2 * dt));
    }

    // Trailing HP bar smooth decay
    if (this.trailingHp > this.hp) {
      this.trailingHp = Math.max(this.hp, this.trailingHp - this.maxHp * 0.35 * dt);
    } else {
      this.trailingHp = this.hp;
    }

    // Camera trauma decay
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.6);

    // Player hit flash recovery
    if (this.playerHitFlash > 0) {
      this.playerHitFlash = Math.max(0, this.playerHitFlash - dt);
      const flashVal = this.playerHitFlash > 0 ? 0.85 : 0;
      for (const m of this.playerRig.hitFlashMaterials) {
        m.emissive.setHex(flashVal > 0 ? 0xffffff : 0x000000);
        m.emissiveIntensity = flashVal;
      }
    }

    // Update remote players interpolation
    this.updateRemotePlayers(dt);

    if (this.phase === 'title') {
      this.titleAngle += dt * 0.14;
      this.animateIdleRig(this.playerRig, elapsed);
      this.updateActiveGlbCharacter(dt, elapsed, true);
      const camX = Math.sin(this.titleAngle) * 15 + 3;
      const camZ = Math.cos(this.titleAngle) * 14 + 5;
      const camY = 5.4 + Math.sin(this.titleAngle * 1.4) * 0.7;
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(-1.8, 2.8, -4.5);
      return;
    }

    if (this.phase === 'customizing') {
      for (const e of this.enemies) {
        if (e.rig.root.visible) e.rig.root.visible = false;
      }
      this.playerRig.root.rotation.y = this.customSpinYaw;
      this.animateIdleRig(this.playerRig, elapsed);
      this.updateActiveGlbCharacter(dt, elapsed, true);
      // Position studio 45-deg Rembrandt warm key & cool back rim light around character
      this.studioKeyLight.position.set(this.px - 1.35, this.py + 2.15, this.pz + 1.55);
      this.studioRimLight.position.set(this.px + 1.35, this.py + 1.95, this.pz - 1.35);

      const damp = 1 - Math.exp(-8 * dt);
      if (this.customCameraMode === 'closeup') {
        _v1.set(this.px + 0.30, this.py + 1.80, this.pz + 0.88);
        _v2.set(this.px + 0.20, this.py + 1.75, this.pz);
      } else {
        _v1.set(this.px + 0.62, this.py + 1.24, this.pz + 2.28);
        _v2.set(this.px + 0.42, this.py + 1.08, this.pz);
      }
      this.camPos.lerp(_v1, damp);
      this.camLook.lerp(_v2, damp);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    this.sessionElapsed += dt;

    // Handle defeat delay beat before triggering Game Over modal
    if (this.defeatDelayTimer > 0) {
      this.defeatDelayTimer -= dt;
      if (this.defeatDelayTimer <= 0) {
        this.callbacks.onGameOver({
          victory: false,
          title: 'Petualang Tumbang',
          enemiesDefeated: this.enemiesDefeated,
          bossDamageDealt: this.totalBossDamage,
          goldEarned: this.goldEarnedSession,
          levelReached: this.profile.level,
          elapsedSeconds: Math.round(this.sessionElapsed),
        });
      }
      return;
    }

    // Cooldowns & natural regen
    for (let i = 0; i < 3; i++) {
      this.cooldowns[i] = Math.max(0, this.cooldowns[i] - simDt);
    }
    this.heavyCooldown = Math.max(0, this.heavyCooldown - simDt);
    this.dashState = tickDashRecovery(this.dashState, simDt);
    this.dashCooldown = this.dashState.cooldown;
    this.potionCooldown = Math.max(0, this.potionCooldown - simDt);
    this.invulnTimer = Math.max(0, this.invulnTimer - simDt);
    this.combatStanceTimer = Math.max(0, this.combatStanceTimer - simDt);
    this.skillAnimTimer = Math.max(0, this.skillAnimTimer - simDt);
    if (this.counterBoostTimer > 0) {
      this.counterBoostTimer = Math.max(0, this.counterBoostTimer - simDt);
    }
    if (this.overdriveTimer > 0) {
      this.overdriveTimer = Math.max(0, this.overdriveTimer - simDt);
      if (this.overdriveTimer === 0) {
        this.applyWeaponTierGlow();
      }
    }
    if (this.aegisShieldTimer > 0) {
      this.aegisShieldTimer = Math.max(0, this.aegisShieldTimer - simDt);
    }
    for (let i = this.pendingDelayedAoEs.length - 1; i >= 0; i--) {
      const delayed = this.pendingDelayedAoEs[i];
      delayed.timer -= simDt;
      if (delayed.timer <= 0) {
        this.pendingDelayedAoEs.splice(i, 1);
        this.spawnVfxRing(delayed.x, delayed.y + 0.16, delayed.z, delayed.color, delayed.radius, 0.42);
        this.spawnParticles(delayed.x, delayed.y + 1.1, delayed.z, delayed.color, 14, 6.2);
        this.damageObelisksInArea(
          delayed.x,
          delayed.z,
          delayed.radius,
          Math.round(delayed.atk * delayed.damageMultiplier),
          delayed.heavy,
        );
        for (const enemy of this.getActiveCombatEnemies()) {
          if (!enemy.alive) continue;
          const dist = Math.hypot(enemy.x - delayed.x, enemy.z - delayed.z);
          const cfg = ENEMY_ARCHETYPES[enemy.archetype];
          if (dist <= delayed.radius + cfg.radius) {
            const res = computeDamage(
              delayed.atk,
              cfg.def,
              delayed.damageMultiplier,
              delayed.critChance,
              Math.random(),
              Math.random(),
            );
            const finalDmg = res.isCrit ? Math.round(res.damage * delayed.critBonusMult) : res.damage;
            this.applyDamageToEnemy(
              enemy,
              finalDmg,
              res.isCrit,
              enemy.x - delayed.x,
              enemy.z - delayed.z,
              delayed.heavy,
              delayed.stagger,
              delayed.label,
            );
          }
        }
      }
    }
    if (this.heroSpinTimer > 0) {
      this.heroSpinTimer = Math.max(0, this.heroSpinTimer - dt);
    }
    this.comboTimer = Math.max(0, this.comboTimer - simDt);
    if (this.comboTimer === 0) this.comboStep = 0;
    if (this.hitComboDecayTimer > 0) {
      this.hitComboDecayTimer = Math.max(0, this.hitComboDecayTimer - simDt);
      if (this.hitComboDecayTimer === 0) this.hitComboCount = 0;
    }

    // Debuffs, Heal Channel & Hazard Zones update
    this.swapLockTimer = Math.max(0, this.swapLockTimer - dt);
    this.exhaustedTimer = Math.max(0, this.exhaustedTimer - dt);
    this.frostbiteTimer = Math.max(0, this.frostbiteTimer - dt);
    this.shockTimer = Math.max(0, this.shockTimer - dt);
    this.gravityTimer = Math.max(0, this.gravityTimer - dt);
    if (this.burnTimer > 0) {
      this.burnTimer = Math.max(0, this.burnTimer - simDt);
      this.burnTickAccum += simDt;
      if (this.burnTickAccum >= 1.0) {
        this.burnTickAccum -= 1.0;
        const burnDmg = Math.max(2, Math.round(this.maxHp * 0.03));
        this.hp = Math.max(1, this.hp - burnDmg);
        this.pushDamageNumber(this.px, this.py + 1.8, this.pz, burnDmg, false, { isPlayerHit: true, label: 'BURN' });
      }
    } else {
      this.burnTickAccum = 0;
    }

    if (this.healChannelTimer > 0) {
      this.healChannelTimer = Math.max(0, this.healChannelTimer - simDt);
      if (this.healChannelTimer === 0 && this.hp > 0) {
        const healAmt = Math.round(this.maxHp * 0.3);
        this.hp = Math.min(this.maxHp, this.hp + healAmt);
        this.mp = Math.min(this.maxMp, this.mp + 12);
        this.burnTimer = 0;
        this.frostbiteTimer = 0;
        soundEngine.playSkill('heal');
        this.spawnVfxRing(this.px, this.py + 0.15, this.pz, this.healChannelSkillColor, 5.5, 0.55);
        this.spawnParticles(this.px, this.py + 1.1, this.pz, '#6ee7b7', 18, 5.0);
        this.pushDamageNumber(this.px, this.py + 2.2, this.pz, healAmt, false, { isHeal: true, label: 'PULIH!' });
      }
    }

    for (const hz of this.hazardZones) {
      if (!hz.active) continue;
      hz.life -= simDt;
      if (hz.life <= 0) {
        hz.active = false;
        hz.mesh.visible = false;
        continue;
      }
      hz.mesh.rotation.z += dt * (hz.kind === 'whirlpool' ? 2.8 : 0.8);
      hz.mat.opacity = 0.55 * Math.min(1, hz.life / 1.5);
      const distHz = Math.hypot(this.px - hz.x, this.pz - hz.z);
      if (distHz <= hz.radius && this.py - groundHeightAt(this.px, this.pz) < 1.0) {
        if (hz.kind === 'magma') {
          this.burnTimer = Math.max(this.burnTimer, 2.2);
        } else if (hz.kind === 'frost') {
          this.frostbiteTimer = Math.max(this.frostbiteTimer, 2.0);
        } else if (hz.kind === 'whirlpool') {
          this.shockTimer = Math.max(this.shockTimer, 2.2);
          if (distHz > 0.6) {
            this.px += ((hz.x - this.px) / distHz) * 4.5 * simDt;
            this.pz += ((hz.z - this.pz) / distHz) * 4.5 * simDt;
          }
        }
      }
    }

    this.updateBossArenaLock(dt, elapsed);
    this.updateAbyssalTrial(simDt, dt, elapsed);
    this.updateCataclysmObelisks(simDt, dt, elapsed);

    // Passive MP & Stamina regeneration (reduced by Frostbite / Exhaustion; Sanctuary HP regen blocked when Boss Arena Locked or Abyss Trial)
    const regenBoost = this.overdriveTimer > 0 ? 1.85 : 1.0;
    const stamRegenMult = this.frostbiteTimer > 0 || this.exhaustedTimer > 0 ? 0.55 : 1.0;
    this.mp = Math.min(this.maxMp, this.mp + 7.5 * regenBoost * simDt);
    if (!this.isGliding) {
      this.stamina = Math.min(this.maxStamina, this.stamina + 23 * regenBoost * stamRegenMult * simDt);
    }
    if (!this.activeBossLock && !this.abyssTrial.active && Math.hypot(this.px, this.pz) < 18 && this.hp > 0) {
      this.hp = Math.min(this.maxHp, this.hp + 12 * simDt);
    }

    // Guarded Chest Unsealing check every 10 frames when all nearby pack guards are defeated!
    if (!this.abyssTrial.active && this.frameCounter % 10 === 0) {
      for (const chest of this.worldProps.chests) {
        if (chest.locked && !chest.opened && chest.guardPackCenter) {
          const gcx = chest.guardPackCenter.x;
          const gcz = chest.guardPackCenter.z;
          const gr = chest.guardPackCenter.radius;
          const hasGuardAlive = this.enemies.some(
            (e) => e.alive && Math.hypot(e.x - gcx, e.z - gcz) <= gr,
          );
          if (!hasGuardAlive) {
            this.worldProps.setChestLocked(chest.id, false);
            this.spawnVfxRing(chest.x, chest.y + 0.2, chest.z, '#38bdf8', 5.2, 0.6);
            this.spawnParticles(chest.x, chest.y + 1.2, chest.z, '#38bdf8', 18, 6.0);
            this.pushDamageNumber(chest.x, chest.y + 2.3, chest.z, 0, true, {
              label: 'SEGEL PETI TERBUKA!',
            });
          }
        }
      }
    }

    // Updraft Wind Currents launch & stamina recovery!
    if (!this.abyssTrial.active) {
      for (const u of this.worldProps.updrafts) {
        if (
          Math.hypot(this.px - u.x, this.pz - u.z) <= u.radius &&
          this.py >= u.y - 1.5 &&
          this.py <= u.y + u.height
        ) {
          const wasGrounded = this.grounded;
          this.pvy = Math.max(this.pvy, u.boostVy);
          this.grounded = false;
          this.plungeActive = false;
          this.jumpsRemaining = 2;
          this.stamina = Math.min(this.maxStamina, this.stamina + 20 * simDt);
          if (wasGrounded) {
            soundEngine.playGlideOpen();
            this.spawnParticles(this.px, this.py + 0.5, this.pz, '#6ee7b7', 12, 5.5);
          }
          if (this.py >= u.y + u.height * 0.7 && !this.isGliding) {
            this.isGliding = true;
          }
          break;
        }
      }
    }

    // Proximity scan for Interactive Treasure Chests, NPC Master Elara, Abyssal Rift & Crystal Waypoints
    this.nearbyChestId = null;
    this.nearElara = false;
    this.nearbyWaypointId = null;
    this.nearAbyssalRift = false;
    this.nearbyInteractLabel = '';

    if (!this.abyssTrial.active) {
      for (const wp of WAYPOINT_DEFINITIONS) {
        const dWp = Math.hypot(this.px - wp.x, this.pz - wp.z);
        if (dWp <= wp.unlockRadius && !this.unlockedWaypoints.has(wp.id)) {
          this.unlockedWaypoints.add(wp.id);
          this.worldProps.setWaypointUnlocked(wp.id, true);
          const wy = groundHeightAt(wp.x, wp.z);
          soundEngine.playLevelUp();
          this.spawnVfxRing(wp.x, wy + 0.2, wp.z, wp.accentColor, 6.2, 0.7);
          this.spawnVfxPillar(wp.x, wy, wp.z, wp.accentColor, 2.2, 7.5, 0.65);
          this.spawnParticles(wp.x, wy + 1.8, wp.z, wp.accentColor, 24, 7.0);
          this.pushDamageNumber(wp.x, wy + 3.0, wp.z, 0, true, {
            label: `WAYPOINT AKTIF: ${wp.name.toUpperCase()}`,
          });
          this.callbacks.onWaypointUnlocked?.({ waypointId: wp.id, name: wp.name });
        }
      }

      for (const c of this.worldProps.chests) {
        if (!c.opened && Math.hypot(c.x - this.px, c.z - this.pz) < 3.9) {
          this.nearbyChestId = c.id;
          this.nearbyInteractLabel = c.locked
            ? '[E] Segel Terkunci · Kalahkan Penjaga!'
            : `[E] Buka ${c.label}`;
          break;
        }
      }
      if (
        !this.nearbyInteractLabel &&
        Math.hypot(this.worldProps.npcElara.x - this.px, this.worldProps.npcElara.z - this.pz) < 4.4
      ) {
        this.nearElara = true;
        this.nearbyInteractLabel = '[E] Master Elara · Bengkel Tempa & Misi';
      }
      if (
        !this.nearbyInteractLabel &&
        Math.hypot(this.worldProps.abyssalRift.x - this.px, this.worldProps.abyssalRift.z - this.pz) < 4.4
      ) {
        this.nearAbyssalRift = true;
        this.nearbyInteractLabel = '[E] Masuk Abyssal Spire Trial';
      }
      if (!this.nearbyInteractLabel) {
        for (const wp of WAYPOINT_DEFINITIONS) {
          if (this.unlockedWaypoints.has(wp.id) && Math.hypot(this.px - wp.x, this.pz - wp.z) < 4.2) {
            this.nearbyWaypointId = wp.id;
            this.nearbyInteractLabel = `[E] Fast-Travel · ${wp.name}`;
            break;
          }
        }
      }
    }

    if (this.echoCooldown > 0) this.echoCooldown = Math.max(0, this.echoCooldown - dt);
    if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
    for (const member of this.squad) {
      if (member.swapCooldown > 0) member.swapCooldown = Math.max(0, member.swapCooldown - dt);
      for (let i = 0; i < 3; i++) {
        if (member.cooldowns[i] > 0) member.cooldowns[i] = Math.max(0, member.cooldowns[i] - dt);
      }
    }
    if (this.squad[this.activeSlotIndex]) {
      this.squad[this.activeSlotIndex].hp = this.hp;
      this.squad[this.activeSlotIndex].cooldowns = [...this.cooldowns] as [number, number, number];
    }

    // Animate summoned Holographic 3D Echo Phantom lunging forward!
    if (this.activeEchoPhantom && this.activeEchoTimer > 0) {
      this.activeEchoTimer = Math.max(0, this.activeEchoTimer - dt);
      const t = 1 - this.activeEchoTimer / 1.35;
      this.activeEchoPhantom.root.position.x += this.activeEchoDirX * 5.2 * dt;
      this.activeEchoPhantom.root.position.z += this.activeEchoDirZ * 5.2 * dt;
      this.activeEchoPhantom.root.position.y =
        groundHeightAt(this.activeEchoPhantom.root.position.x, this.activeEchoPhantom.root.position.z) +
        Math.sin(t * Math.PI) * 0.65;
      const fade = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);
      this.activeEchoPhantom.coreMat.opacity = 0.55 * fade;
      this.activeEchoPhantom.wireMat.opacity = 0.8 * fade;
      if (this.activeEchoTimer <= 0) {
        this.scene.remove(this.activeEchoPhantom.root);
        this.activeEchoPhantom.dispose();
        this.activeEchoPhantom = null;
      }
    }

    // Process buffered & edge-triggered actions (holding J smoothly chains combos!)
    if (!this.inputSuppressed) {
      if (this.keysJustPressed.has('Space')) this.jumpBufferTimer = 0.14;
      if (this.keysJustPressed.has('KeyJ') || this.keysHeld.has('KeyJ')) this.attackBufferTimer = 0.16;
      if (this.keysJustPressed.has('KeyK')) this.tryHeavyBreaker();
      if (this.keysJustPressed.has('KeyQ')) this.tryCastEchoSummon();
      if (this.keysJustPressed.has('KeyZ')) this.triggerSwapNextResonator();
      if (this.keysJustPressed.has('KeyR')) this.tryActivateOverdrive();
      if (this.keysJustPressed.has('KeyE') && this.nearbyInteractLabel) this.tryInteract();
      if (this.keysJustPressed.has('Tab') || this.keysJustPressed.has('KeyF')) this.cycleTargetLock();
      if (this.keysJustPressed.has('ShiftLeft') || this.keysJustPressed.has('ShiftRight')) this.tryDash();
      if (this.keysJustPressed.has('Digit1')) this.tryCastSkill(1);
      if (this.keysJustPressed.has('Digit2')) this.tryCastSkill(2);
      if (this.keysJustPressed.has('Digit3')) this.tryCastSkill(3);
      if (this.keysJustPressed.has('Digit4')) this.usePotion();
    }
    this.keysJustPressed.clear();

    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - simDt);
    this.attackBufferTimer = Math.max(0, this.attackBufferTimer - simDt);

    if (this.attackBufferTimer > 0 && this.attackTimer <= 0) {
      this.attackBufferTimer = 0;
      this.performBasicAttack();
    }

    if (this.attackTimer > 0) {
      this.attackTimer -= simDt;
      if (!this.attackActiveDone && this.attackTimer <= this.currentAttackDuration * 0.52) {
        this.attackActiveDone = true;
        this.resolveMeleeHitFrame();
      }
      if (this.attackTimer <= 0) {
        this.isHeavySwing = false;
        this.isAirSwing = false;
      }
    }

    // Keyboard camera yaw rotate (E when not interacting, or [ / ])
    if (!this.inputSuppressed) {
      if (this.keysHeld.has('BracketLeft')) this.camYaw += 2.1 * dt;
      if (this.keysHeld.has('BracketRight') || (this.keysHeld.has('KeyE') && !this.nearbyInteractLabel)) {
        this.camYaw -= 2.1 * dt;
      }
    }

    // Movement vector relative to camera yaw (keyboard WASD + mobile analog virtual thumbstick)
    let kbX = 0;
    let kbZ = 0;
    if (!this.inputSuppressed) {
      if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) kbZ -= 1;
      if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) kbZ += 1;
      if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) kbX -= 1;
      if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) kbX += 1;
    }
    const inputX = kbX + (!this.inputSuppressed ? this.virtualMoveX : 0);
    const inputZ = kbZ + (!this.inputSuppressed ? this.virtualMoveZ : 0);

    const stats = this.getPlayerStats();
    const moveLen = Math.hypot(inputX, inputZ);
    const isMoving = moveLen > 0.08;
    const analogScale = Math.min(1, moveLen);

    if (this.dashTimer > 0) {
      this.dashTimer -= simDt;
      const dashPenalty = this.gravityTimer > 0 ? 0.75 : 1.0;
      const dashSpd = stats.moveSpeed * 2.4 * dashPenalty;
      this.pvx = Math.sin(this.pyaw) * dashSpd;
      this.pvz = Math.cos(this.pyaw) * dashSpd;
    } else if (isMoving) {
      const nx = inputX / moveLen;
      const nz = inputZ / moveLen;
      const cosY = Math.cos(this.camYaw);
      const sinY = Math.sin(this.camYaw);
      const worldDirX = nx * cosY + nz * sinY;
      const worldDirZ = -nx * sinY + nz * cosY;

      const frostSlow = this.frostbiteTimer > 0 ? 0.7 : 1.0;
      const channelSlow = this.healChannelTimer > 0 ? 0.45 : 1.0;
      const speedMult =
        (this.attackTimer > 0 ? 0.45 : this.isGliding ? 1.28 : 1.0) *
        frostSlow *
        channelSlow *
        analogScale;
      this.pvx = worldDirX * stats.moveSpeed * speedMult;
      this.pvz = worldDirZ * stats.moveSpeed * speedMult;

      const targetYaw = Math.atan2(worldDirX, worldDirZ);
      let diff = targetYaw - this.pyaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.pyaw += diff * Math.min(1, simDt * 13);
    } else {
      const friction = Math.exp(-14 * simDt);
      this.pvx *= friction;
      this.pvz *= friction;
    }

    // Coyote time, Double-Jump & Anime Aether Wing Gliding!
    if (this.grounded) {
      this.coyoteTimer = 0.1;
      this.jumpsRemaining = 2;
      this.isGliding = false;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - simDt);
    }

    if (this.jumpBufferTimer > 0 && (this.coyoteTimer > 0 || this.jumpsRemaining > 0)) {
      const isDoubleJump = this.coyoteTimer <= 0;
      this.pvy = isDoubleJump ? 10.6 : 11.4;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpsRemaining = Math.max(0, (isDoubleJump ? this.jumpsRemaining : 2) - 1);
      this.jumpBufferTimer = 0;
      this.squashX = 0.84;
      this.squashY = 1.2;
      soundEngine.playJump();
      this.spawnParticles(
        this.px,
        this.py + 0.1,
        this.pz,
        isDoubleJump ? this.profile.appearance.auraColor : '#e2e8f0',
        isDoubleJump ? 10 : 5,
        isDoubleJump ? 4.2 : 2.5,
      );
      if (isDoubleJump) {
        this.spawnVfxRing(this.px, this.py + 0.12, this.pz, this.profile.appearance.auraColor, 2.2, 0.28);
        this.weaponTrails.spawnJumpShockwave(
          this.px,
          this.py + 0.05,
          this.pz,
          ELEMENT_COLORS[CLASS_ELEMENTS[this.getActiveClassId()]],
          2.6,
        );
      }
    }

    // Deploy luminous 3D Aether Wings when holding Space or Mobile Jump/Glide near jump apex or while descending
    const wantsGlide =
      !this.grounded &&
      !this.plungeActive &&
      this.pvy < 2.5 &&
      (this.keysHeld.has('Space') || this.virtualJumpHeld) &&
      this.stamina > 2 &&
      this.attackTimer <= 0;
    if (wantsGlide && !this.isGliding) {
      this.isGliding = true;
      soundEngine.playGlideOpen();
    } else if (!wantsGlide) {
      this.isGliding = false;
    }

    if (this.isGliding) {
      this.stamina = Math.max(0, this.stamina - 14 * simDt);
      this.pvy = Math.max(-2.35, this.pvy - 10 * simDt);
    } else {
      this.pvy -= 28.0 * simDt;
    }

    this.px += this.pvx * simDt;
    this.pz += this.pvz * simDt;
    this.py += this.pvy * simDt;
    this.clampPlayerBounds();

    const groundY = groundHeightAt(this.px, this.pz);
    if (this.py <= groundY) {
      if (!this.grounded && this.pvy < -4.5) {
        this.squashX = 1.2;
        this.squashY = 0.8;
      }
      const wasPlunging = this.plungeActive;
      this.py = groundY;
      this.pvy = 0;
      this.grounded = true;
      this.isGliding = false;
      this.isAirSwing = false;
      if (wasPlunging) {
        this.plungeActive = false;
        const isValk = this.plungeClassId === 'valkyrie';
        const pCol = isValk ? '#fbbf24' : '#34d399';
        const pRad = isValk ? 5.4 : 4.6;
        const pMult = isValk ? 2.15 : 1.9;
        const pStag = isValk ? 72 : 48;
        soundEngine.playSkill('burst');
        this.weaponTrails.spawnJumpShockwave(this.px, groundY + 0.06, this.pz, pCol, pRad);
        this.spawnVfxRing(this.px, groundY + 0.16, this.pz, pCol, pRad, 0.48);
        this.spawnVfxPillar(this.px, groundY, this.pz, pCol, 2.3, 5.4, 0.44);
        this.spawnParticles(this.px, groundY + 0.9, this.pz, pCol, 22, 7.6);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.38);

        this.damageObelisksInArea(this.px, this.pz, pRad, Math.round(stats.atk * pMult), true);
        for (const enemy of this.getActiveCombatEnemies()) {
          if (!enemy.alive) continue;
          const dx = enemy.x - this.px;
          const dz = enemy.z - this.pz;
          const cfg = ENEMY_ARCHETYPES[enemy.archetype];
          if (Math.hypot(dx, dz) <= pRad + cfg.radius) {
            const res = this.computePlayerDamage(stats.atk, cfg.def, pMult, stats.critChance + 0.22);
            this.applyDamageToEnemy(
              enemy,
              res.damage,
              res.isCrit,
              dx,
              dz,
              true,
              true,
              isValk ? 'SKY-DIVE!' : 'PLUNGE!',
              pStag,
            );
          }
        }
      }
    } else {
      this.grounded = false;
    }

    // Exponentially damp squash-and-stretch back to 1
    const sqDamp = 1 - Math.exp(-14 * dt);
    this.squashX += (1 - this.squashX) * sqDamp;
    this.squashY += (1 - this.squashY) * sqDamp;

    // Sync player 3D rig, glider wings, dynamic cyclone spin & overdrive aura
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    const spinOffset = this.heroSpinTimer > 0 ? (1 - this.heroSpinTimer / 0.28) * Math.PI * 2 : 0;
    this.playerRig.root.rotation.y = this.pyaw + spinOffset;
    const activeApp = this.getActiveAppearance();
    this.playerRig.bodyGroup.scale.set(
      activeApp.buildScale * this.squashX,
      activeApp.heightScale * this.squashY,
      activeApp.buildScale * this.squashX,
    );
    this.playerRig.gliderWings.visible = this.isGliding;
    if (this.isGliding) {
      this.playerRig.gliderWings.rotation.x = Math.sin(elapsed * 9) * 0.08;
    }
    const poweredUp = this.counterBoostTimer > 0 || this.overdriveTimer > 0;
    this.playerRig.auraRing.rotation.z += dt * (poweredUp ? 4.8 : this.aegisShieldTimer > 0 ? 3.2 : 0.9);
    this.playerRig.auraRing.scale.setScalar(
      this.overdriveTimer > 0
        ? 1.32 + Math.sin(elapsed * 10) * 0.08
        : this.aegisShieldTimer > 0
          ? 1.24 + Math.sin(elapsed * 6) * 0.05
          : 1.0,
    );
    (this.playerRig.auraRing.material as THREE.MeshBasicMaterial).color.set(
      poweredUp ? '#fde047' : this.aegisShieldTimer > 0 ? '#fcd34d' : activeApp.auraColor,
    );

    const horizSpeed = Math.hypot(this.pvx, this.pvz);
    if (horizSpeed > 0.4 && this.grounded) {
      this.gaitPhase += horizSpeed * simDt * 1.38;
      const swing = Math.sin(this.gaitPhase) * 0.66;
      this.playerRig.leftLeg.rotation.x = swing;
      this.playerRig.rightLeg.rotation.x = -swing;
      this.playerRig.leftKnee.rotation.x = Math.max(0, -swing) * 0.95 + 0.1;
      this.playerRig.rightKnee.rotation.x = Math.max(0, swing) * 0.95 + 0.1;
      this.playerRig.leftArm.rotation.x = -swing * 0.65;
      this.playerRig.leftArm.rotation.z = -0.1;
      this.playerRig.leftElbow.rotation.x = -0.52 - Math.max(0, swing) * 0.35;
      this.playerRig.rightArm.rotation.x = this.attackTimer > 0 ? -1.45 : swing * 0.65;
      this.playerRig.rightArm.rotation.z = 0.1;
      this.playerRig.rightElbow.rotation.x = this.attackTimer > 0 ? -0.35 : -0.45 - Math.max(0, -swing) * 0.35;
      this.playerRig.bodyGroup.position.y = Math.abs(Math.sin(this.gaitPhase)) * 0.065;
      this.playerRig.headGroup.rotation.y *= 0.85;
      this.playerRig.hairSwayPivot.rotation.x = 0.16 + Math.abs(swing) * 0.12;
      this.playerRig.accessoryPivot.rotation.x = 0.24 + horizSpeed * 0.04;
    } else {
      this.animateIdleRig(this.playerRig, elapsed);
    }

    if (this.attackTimer > 0) {
      const swingT = 1 - this.attackTimer / 0.28;
      this.playerRig.rightArm.rotation.x = -1.75 + swingT * 2.35;
      this.playerRig.rightArm.rotation.y = (this.comboStep % 2 === 0 ? -1 : 1) * (1.05 - swingT * 2.1);
      this.playerRig.rightElbow.rotation.x = -0.28;
      this.playerRig.bodyGroup.rotation.y = (this.comboStep % 2 === 0 ? -1 : 1) * (0.35 - swingT * 0.7);
    } else {
      this.playerRig.rightArm.rotation.y = 0;
      this.playerRig.bodyGroup.rotation.y *= 0.8;
    }
    this.updateActiveGlbCharacter(simDt, elapsed, false);

    // Sample True 3D Weapon Ribbon Trails (Catmull-Rom GLSL ribbons; twin channels for Shadowblade dual daggers!)
    const trailActive =
      this.attackTimer > 0 || this.skillAnimTimer > 0 || this.heroSpinTimer > 0 || this.plungeActive;
    if (trailActive) {
      const activeCls = this.getActiveClassId();
      const elemCol = ELEMENT_COLORS[CLASS_ELEMENTS[activeCls]];
      const trailCol = this.overdriveTimer > 0 ? '#fde047' : elemCol;
      const alphaBoost = this.isHeavySwing || this.plungeActive ? 1.35 : 1.0;
      const ctrl = this.glbCharControllers[this.activeSlotIndex];
      if (ctrl?.getWeaponTrailSegment?.(_trailBase, _trailTip, 'right')) {
        this.weaponTrails.pushSample('right', _trailBase, _trailTip, trailCol, alphaBoost);
      } else {
        const yaw = this.playerRig.root.rotation.y;
        const rAng = yaw + (this.playerRig.rightArm.rotation.y || 0);
        _trailBase.set(this.px + Math.sin(rAng) * 0.45, this.py + 1.1, this.pz + Math.cos(rAng) * 0.45);
        _trailTip.set(this.px + Math.sin(rAng) * 1.65, this.py + 1.25, this.pz + Math.cos(rAng) * 1.65);
        this.weaponTrails.pushSample('right', _trailBase, _trailTip, trailCol, alphaBoost);
      }
      if (activeCls === 'shadowblade' && ctrl?.getWeaponTrailSegment?.(_trailBase, _trailTip, 'left')) {
        this.weaponTrails.pushSample('left', _trailBase, _trailTip, '#c084fc', alphaBoost);
      }
    } else {
      this.weaponTrails.breakTrail();
    }

    // Update 3D Target Reticle underneath active/locked enemy
    const reticleTarget = this.findCombatTarget(13);
    if (reticleTarget && reticleTarget.alive) {
      const cfg = ENEMY_ARCHETYPES[reticleTarget.archetype];
      this.targetReticle.visible = true;
      this.targetReticle.position.set(reticleTarget.x, reticleTarget.y + 0.05, reticleTarget.z);
      const pulse = (cfg.radius * 0.95) * (1 + Math.sin(elapsed * 7) * 0.07);
      this.targetReticle.scale.setScalar(pulse);
      this.targetReticle.rotation.z = elapsed * 2.4;
      (this.targetReticle.material as THREE.MeshBasicMaterial).color.set(
        this.lockedEnemyId === reticleTarget.id ? '#f43f5e' : '#fbbf24',
      );
    } else {
      this.targetReticle.visible = false;
    }

    // Update AI Guardian Spirit familiar if active
    if (this.companionActive) {
      const tx = this.px - Math.cos(this.pyaw) * 1.35;
      const tz = this.pz + Math.sin(this.pyaw) * 1.35;
      const ty = this.py + 1.9 + Math.sin(elapsed * 3.5) * 0.2;
      const cdamp = 1 - Math.exp(-6 * dt);
      this.companionRig.position.lerp(_v3.set(tx, ty, tz), cdamp);
      this.companionRig.rotation.y += dt * 2.4;

      this.companionAttackTimer -= simDt;
      if (this.companionAttackTimer <= 0) {
        let nearest: EnemyEntity | null = null;
        let bestD = 14;
        for (const e of this.getActiveCombatEnemies()) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - this.px, e.z - this.pz);
          if (d < bestD) {
            bestD = d;
            nearest = e;
          }
        }
        if (nearest) {
          this.companionAttackTimer = 1.65;
          this.spawnProjectile({
            fromPlayer: true,
            x: this.companionRig.position.x,
            y: this.companionRig.position.y,
            z: this.companionRig.position.z,
            dx: nearest.x - this.companionRig.position.x,
            dz: nearest.z - this.companionRig.position.z,
            speed: 22,
            damage: Math.round(stats.atk * 0.55),
            isCrit: false,
            homing: true,
            color: this.profile.appearance.auraColor,
          });
        }
      }
    }

    // Update enemies & enemy projectiles using WuWa Extreme-Evasion Time Dilation (0.12x core slow-mo!)
    const dilation = computeTimeSlowDilation(this.slowMoTimer, WUWA_SLOWMO_DURATION);
    const enemySimDt = simDt * dilation.enemyTimeScale;
    this.updateEnemies(enemySimDt, dt, elapsed);
    this.updateProjectiles(enemySimDt);
    this.updateGameplayCamera(dt);

    // Move shadow light frustum in snapped steps so shadows stay crisp & avoid per-frame cache churn
    if (!this.isSoftwareGl && this.sunLight.castShadow) {
      if (Math.hypot(this.px - this.lastSunX, this.pz - this.lastSunZ) > 2.5) {
        this.lastSunX = this.px;
        this.lastSunZ = this.pz;
        this.sunLight.position.set(this.px + 26, this.py + 44, this.pz + 24);
        this.sunLight.target.position.set(this.px, this.py, this.pz);
      }
    }

    // Throttle player state broadcast BEFORE allocating payload objects (10Hz)
    const nowMs = performance.now();
    if (nowMs - this.lastStateBroadcast >= 100) {
      this.lastStateBroadcast = nowMs;
      const animState =
        this.dashTimer > 0
          ? 'dash'
          : this.skillAnimTimer > 0
            ? 'skill'
            : this.attackTimer > 0
              ? 'attack'
              : !this.grounded
                ? 'jump'
                : horizSpeed > 0.5
                  ? 'run'
                  : 'idle';
      this.callbacks.onPlayerStateBroadcast({
        x: Math.round(this.px * 100) / 100,
        y: Math.round(this.py * 100) / 100,
        z: Math.round(this.pz * 100) / 100,
        yaw: Math.round(this.pyaw * 100) / 100,
        animState,
        hp: Math.round(this.hp),
        maxHp: Math.round(this.maxHp),
        comboStep: this.comboStep,
        zoneName: this.abyssTrial.active ? 'Abyssal Spire Arena' : getZoneAt(this.px, this.pz).name,
      });
    }
  }

  private animateIdleRig(rig: AnimeCharacterRig, elapsed: number) {
    // Natural heroic contrapposto stance with gentle breathing, relaxed elbows, and subtle hair/cloth sway
    rig.leftLeg.rotation.x *= 0.85;
    rig.rightLeg.rotation.x *= 0.85;
    rig.leftKnee.rotation.x *= 0.82;
    rig.rightKnee.rotation.x *= 0.82;
    rig.leftArm.rotation.x = 0.05 + Math.sin(elapsed * 1.8) * 0.035;
    rig.leftArm.rotation.z = -0.11 - Math.sin(elapsed * 1.8) * 0.018;
    rig.leftElbow.rotation.x = -0.24 - Math.sin(elapsed * 1.8) * 0.03;
    rig.rightArm.rotation.x = 0.04 - Math.sin(elapsed * 1.8) * 0.035;
    rig.rightArm.rotation.z = 0.11 + Math.sin(elapsed * 1.8) * 0.018;
    rig.rightElbow.rotation.x = -0.28 + Math.sin(elapsed * 1.8) * 0.03;
    rig.headGroup.rotation.y = Math.sin(elapsed * 0.75) * 0.055;
    rig.headGroup.rotation.z = Math.sin(elapsed * 1.15) * 0.02;
    rig.hairSwayPivot.rotation.x = 0.04 + Math.sin(elapsed * 2.2) * 0.035;
    rig.hairSwayPivot.rotation.z = Math.sin(elapsed * 1.7) * 0.025;
    rig.bodyGroup.position.y = Math.sin(elapsed * 2.0) * 0.016;
    rig.accessoryPivot.rotation.x = 0.08 + Math.sin(elapsed * 2.3) * 0.04;
  }

  private updateRemotePlayers(dt: number) {
    if (this.remoteRigs.size === 0) {
      if (this.hadRemoteLabels) {
        this.hadRemoteLabels = false;
        this.callbacks.onRemoteLabels([]);
      }
      return;
    }

    const damp = 1 - Math.exp(-10 * dt);
    const now = performance.now();
    const elapsed = now * 0.001;
    const emitLabels = this.phase === 'playing' && now - this.lastLabelsEmit >= 50;
    const labels: RemoteLabelProjection[] = [];
    const vp = getLogicalViewportSize();
    const w = Math.max(1, this.container.clientWidth || vp.width);
    const h = Math.max(1, this.container.clientHeight || vp.height);

    for (const [id, entry] of this.remoteRigs.entries()) {
      if (entry.remoteActionTimer > 0) {
        entry.remoteActionTimer = Math.max(0, entry.remoteActionTimer - dt);
        if (
          entry.remoteActionTimer === 0 &&
          (entry.animState === 'attack' || entry.animState === 'skill')
        ) {
          entry.animState = 'idle';
        }
      }
      const prevX = entry.x;
      const prevY = entry.y;
      const prevZ = entry.z;
      entry.x += (entry.targetX - entry.x) * damp;
      entry.y += (entry.targetY - entry.y) * damp;
      entry.z += (entry.targetZ - entry.z) * damp;
      let dYaw = entry.targetYaw - entry.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      entry.yaw += dYaw * damp;

      entry.rig.root.position.set(entry.x, entry.y, entry.z);
      entry.rig.root.rotation.y = entry.yaw;
      if (entry.rig.root.visible) {
        const mappedState: CharacterAnimState =
          entry.animState === 'run' ||
          entry.animState === 'jump' ||
          entry.animState === 'attack' ||
          entry.animState === 'skill' ||
          entry.animState === 'dash'
            ? entry.animState
            : 'idle';
        const horizDelta = Math.hypot(entry.x - prevX, entry.z - prevZ);
        const speed = dt > 0.0001 ? horizDelta / dt : 0;
        const verticalVel = dt > 0.0001 ? (entry.y - prevY) / dt : 0;
        if (mappedState === 'run' || speed > 0.4) {
          entry.gaitPhase += Math.max(speed, 4.5) * dt * 1.38;
        }
        const distToLocal = Math.hypot(entry.x - this.px, entry.z - this.pz);
        if (entry.glbCtrl) {
          if (!this.isMobile || distToLocal <= 48) {
            entry.glbCtrl.setState(mappedState);
            entry.glbCtrl.update(dt, {
              speed: mappedState === 'run' ? Math.max(speed, 4.5) : speed,
              grounded: mappedState !== 'jump',
              verticalVel,
              gaitPhase: entry.gaitPhase,
              attackTimer:
                mappedState === 'attack' || mappedState === 'skill'
                  ? Math.max(0.15, entry.remoteActionTimer)
                  : 0,
              comboStep: entry.comboStep || 1,
              elapsed,
              squashX: 1,
              squashY: 1,
            });
          }
        } else if (mappedState === 'run') {
          const swing = Math.sin(elapsed * 11) * 0.6;
          entry.rig.leftLeg.rotation.x = swing;
          entry.rig.rightLeg.rotation.x = -swing;
        } else {
          this.animateIdleRig(entry.rig, elapsed);
        }
      }

      if (emitLabels) {
        _proj.set(entry.x, entry.y + 2.35, entry.z).project(this.camera);
        if (_proj.z >= -1 && _proj.z <= 1) {
          labels.push({
            id,
            name: entry.name,
            guildTag: entry.guildTag,
            level: entry.level,
            screenX: (_proj.x * 0.5 + 0.5) * w,
            screenY: (-_proj.y * 0.5 + 0.5) * h,
          });
        }
      }
    }

    if (emitLabels) {
      this.lastLabelsEmit = now;
      this.hadRemoteLabels = labels.length > 0;
      this.callbacks.onRemoteLabels(labels);
    }
  }

  private updateEnemies(simDt: number, dt: number, elapsed: number) {
    const activeEnemies = this.getActiveCombatEnemies();
    const combatRules = getDifficultyCombatRules(this.difficulty);
    let activeAttackers = 0;
    for (const e of activeEnemies) {
      if (e.alive && (e.windupTimer > 0 || e.chargeTimer > 0)) {
        activeAttackers += 1;
      }
    }

    for (const enemy of activeEnemies) {
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      const affixDef = enemy.eliteAffix ? ELITE_AFFIX_DEFINITIONS[enemy.eliteAffix] : null;
      const berserkEnraged =
        enemy.eliteAffix === 'emberbrand' && enemy.hp <= enemy.maxHp * 0.55;
      const affixAtkMult = affixDef ? affixDef.atkMult : 1.0;
      const affixSpeedMult = (affixDef ? affixDef.speedMult : 1.0) * (berserkEnraged ? 1.25 : 1.0);
      const affixAtkSpeedMult = berserkEnraged ? 1.3 : 1.0;

      if (enemy.attackAnimTimer > 0) {
        enemy.attackAnimTimer = Math.max(0, enemy.attackAnimTimer - dt);
      }
      if (enemy.primedTimer > 0) {
        enemy.primedTimer = Math.max(0, enemy.primedTimer - simDt);
        if (enemy.primedTimer === 0) {
          enemy.primedElement = null;
        }
      }

      // Hit flash recovery in real dt (preserving base emissive glow on eyes & cores!)
      if (enemy.hitFlashTimer > 0) {
        enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
        const on = enemy.hitFlashTimer > 0;
        for (const m of enemy.rig.hitFlashMaterials) {
          if (on) {
            m.emissive.setHex(0xffffff);
            m.emissiveIntensity = 0.9;
          } else {
            const baseHex = typeof m.userData?.baseEmissiveHex === 'number' ? m.userData.baseEmissiveHex : 0x000000;
            const baseIntensity =
              typeof m.userData?.baseEmissiveIntensity === 'number' ? m.userData.baseEmissiveIntensity : 0;
            m.emissive.setHex(baseHex);
            m.emissiveIntensity = baseIntensity;
          }
        }
      }

      // KO topple/dissolve transition & respawn
      if (!enemy.alive) {
        if (enemy.koTimer > 0) {
          enemy.koTimer = Math.max(0, enemy.koTimer - dt);
          if (enemy.rig.animatedGlb) {
            enemy.rig.animatedGlb.update(dt);
          } else if (enemy.rig.fbxMonster) {
            enemy.rig.fbxMonster.update(dt);
          } else {
            const t = 1 - enemy.koTimer / 0.45;
            enemy.rig.body.rotation.z = t * 1.4;
            enemy.rig.body.scale.setScalar(Math.max(0.05, 1 - t * 0.85));
          }
          if (enemy.koTimer === 0) {
            enemy.rig.root.visible = false;
          }
        } else if (
          !enemy.isAbyssTrialMob &&
          !(
            this.bossSyncedState &&
            (enemy.archetype === 'boss' ||
              this.bossSyncedState.regionalBosses?.some((rb) => rb.id === enemy.archetype))
          )
        ) {
          enemy.respawnTimer -= simDt;
          if (enemy.respawnTimer <= 0) {
            enemy.alive = true;
            enemy.isArenaSummon = false;
            enemy.provoked = false;
            enemy.provokedTimer = 0;
            enemy.enrageSummoned = false;
            enemy.cataclysmTriggeredP2 = false;
            enemy.cataclysmTriggeredP3 = false;
            enemy.primedElement = null;
            enemy.primedTimer = 0;
            enemy.shadowMarks = 0;
            enemy.glacialAuraAccum = 0;
            enemy.comboHitsLeft = 0;
            enemy.delayedSlam = false;
            enemy.delayHoldTimer = 0;
            enemy.vx = 0;
            enemy.vz = 0;
            enemy.attackCounter = 0;
            enemy.attackAnimTimer = 0;
            enemy.smoothSpeed = 0;
            enemy.hp = enemy.maxHp;
            enemy.stagger = enemy.maxStagger;
            enemy.parryable = false;
            enemy.x = enemy.homeX;
            enemy.z = enemy.homeZ;
            enemy.y = groundHeightAt(enemy.x, enemy.z);
            enemy.rig.root.position.set(enemy.x, enemy.y, enemy.z);
            enemy.rig.root.visible = this.phase !== 'customizing';
            enemy.rig.body.position.set(0, 0, 0);
            enemy.rig.body.rotation.set(0, 0, 0);
            enemy.rig.body.scale.setScalar(1);
            enemy.rig.fbxMonster?.setState('idle', true);
            enemy.rig.animatedGlb?.playAnimation('Idle', true);
          }
        }
        continue;
      }

      const dx = this.px - enemy.x;
      const dz = this.pz - enemy.z;
      const dist = Math.hypot(dx, dz) || 0.001;

      // Aggressive distance visibility culling for non-boss open-world enemies (zero draw calls & zero vertex work!)
      if (!cfg.isBoss && !enemy.isAbyssTrialMob) {
        const cullDist = this.isMobile ? 88 : 140;
        if (dist > cullDist && enemy.windupTimer <= 0 && enemy.chargeTimer <= 0) {
          if (enemy.rig.root.visible) {
            enemy.rig.root.visible = false;
          }
          continue;
        }
        const shouldBeVisible = this.phase !== 'customizing';
        if (enemy.rig.root.visible !== shouldBeVisible) {
          enemy.rig.root.visible = shouldBeVisible;
        }
      }

      // Elite Affix 'glacial' (Frost-Aura): chills player only when provoked and within 4.2m for > 1.5s
      if (enemy.eliteAffix === 'glacial') {
        if (enemy.provoked && dist <= 4.2) {
          enemy.glacialAuraAccum += simDt;
          if (enemy.glacialAuraAccum >= 1.5) {
            this.frostbiteTimer = Math.max(this.frostbiteTimer, 1.2);
          }
        } else {
          enemy.glacialAuraAccum = Math.max(0, enemy.glacialAuraAccum - simDt);
        }
      }

      // Calm down open-world enemies if player retreats far away for long enough
      if (enemy.provoked && !enemy.isAbyssTrialMob && !enemy.isArenaSummon) {
        if (dist > 26) {
          enemy.provokedTimer = Math.max(0, enemy.provokedTimer - simDt * 2.2);
          if (enemy.provokedTimer === 0) {
            enemy.provoked = false;
          }
        } else {
          enemy.provokedTimer = Math.max(enemy.provokedTimer, 18);
        }
      }

      // Skip far-away enemy animations & AI ticks beyond 68 units when idle
      if (dist > 68 && enemy.archetype !== 'boss' && enemy.windupTimer <= 0 && enemy.chargeTimer <= 0) {
        continue;
      }

      const prevEnemyX = enemy.x;
      const prevEnemyZ = enemy.z;

      const diff = getDifficultyMultipliers(this.difficulty);
      enemy.cooldownTimer = Math.max(0, enemy.cooldownTimer - simDt);

      // Apply knockback velocity decay
      enemy.x += enemy.vx * simDt;
      enemy.z += enemy.vz * simDt;
      const kbDecay = Math.exp(-9 * simDt);
      enemy.vx *= kbDecay;
      enemy.vz *= kbDecay;

      const distHome = Math.hypot(enemy.x - enemy.homeX, enemy.z - enemy.homeZ);

      const playerInSafeZone = !enemy.isAbyssTrialMob && isInSafeZone(this.px, this.pz, this.abyssTrial.active);
      const isNeutralCalm = !enemy.provoked && !enemy.isAbyssTrialMob && !enemy.isArenaSummon;

      // Immobilized / Vibration Broken state recovers full stagger bar once timer finishes
      if (enemy.staggerTimer > 0) {
        enemy.staggerTimer = Math.max(0, enemy.staggerTimer - simDt);
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.chargeTimer = 0;
        enemy.attackAnimTimer = 0;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
        enemy.rig.body.rotation.z = enemy.staggerTimer > 0 ? Math.sin(elapsed * 26) * 0.2 : 0;
        if (enemy.staggerTimer === 0 && enemy.stagger <= 0) {
          enemy.stagger = enemy.maxStagger;
        }
      } else if (playerInSafeZone || isNeutralCalm) {
        // Sanctuary Safe Zone OR unprovoked neutral mob: never attack or chase; return calmly to home post if displaced!
        if (playerInSafeZone) {
          enemy.provoked = false;
          enemy.provokedTimer = 0;
        }
        enemy.rig.body.rotation.z = 0;
        enemy.windupTimer = 0;
        enemy.chargeTimer = 0;
        enemy.delayedSlam = false;
        enemy.delayHoldTimer = 0;
        enemy.parryable = false;
        enemy.attackLocked = false;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
        enemy.rig.body.scale.setScalar(1);
        if (distHome > 2.2) {
          const hx = enemy.homeX - enemy.x;
          const hz = enemy.homeZ - enemy.z;
          const hLen = Math.hypot(hx, hz) || 1;
          enemy.x += (hx / hLen) * cfg.speed * diff.speedMult * simDt;
          enemy.z += (hz / hLen) * cfg.speed * diff.speedMult * simDt;
          enemy.yaw = Math.atan2(hx, hz);
        }
      } else if (distHome > 34 && !cfg.isBoss && !enemy.isArenaSummon && !enemy.isAbyssTrialMob) {
        enemy.provoked = false;
        enemy.provokedTimer = 0;
        enemy.rig.body.rotation.z = 0;
        const hx = enemy.homeX - enemy.x;
        const hz = enemy.homeZ - enemy.z;
        const hLen = Math.hypot(hx, hz) || 1;
        enemy.x += (hx / hLen) * cfg.speed * diff.speedMult * affixSpeedMult * simDt;
        enemy.z += (hz / hLen) * cfg.speed * diff.speedMult * affixSpeedMult * simDt;
        enemy.yaw = Math.atan2(hx, hz);
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
      } else if (enemy.chargeTimer > 0) {
        enemy.rig.body.rotation.z = 0;
        enemy.rig.parryRing.visible = false;
        enemy.parryable = false;
        // Active LOS charge
        enemy.chargeTimer -= simDt;
        enemy.x += enemy.chargeDirX * cfg.speed * diff.speedMult * affixSpeedMult * 3.1 * simDt;
        enemy.z += enemy.chargeDirZ * cfg.speed * diff.speedMult * affixSpeedMult * 3.1 * simDt;
        if (Math.hypot(this.px - enemy.x, this.pz - enemy.z) < cfg.radius + 0.9) {
          this.hurtPlayer(
            Math.round(cfg.atk * diff.atkMult * affixAtkMult),
            enemy.archetype === 'frostfang' ? 'frostbite' : enemy.archetype === 'colossus' ? 'gravity' : undefined,
          );
          enemy.chargeTimer = 0;
        }
      } else if (enemy.windupTimer > 0) {
        // Visible & audible attack telegraph + Delayed Feint Hold + Golden Ring Parry / Red Unparryable Warning!
        const rules = getDifficultyCombatRules(this.difficulty);
        const progress = 1 - Math.max(0, enemy.windupTimer / cfg.windupDuration);
        const holdingFeint = enemy.delayedSlam && progress >= 0.72 && enemy.delayHoldTimer > 0;
        if (holdingFeint) {
          enemy.delayHoldTimer = Math.max(0, enemy.delayHoldTimer - simDt);
        } else {
          enemy.windupTimer -= simDt;
        }
        enemy.rig.telegraphRing.visible = true;
        (enemy.rig.telegraphRing.material as THREE.MeshBasicMaterial).color.set(
          holdingFeint ? '#fde047' : enemy.isUnparryableAttack ? '#ef4444' : '#f59e0b',
        );
        enemy.rig.telegraphRing.scale.setScalar(0.55 + progress * 0.55);
        const pulseSquash = holdingFeint ? 0.06 * Math.sin(elapsed * 32) : 0;
        enemy.rig.body.scale.set(
          1 + progress * 0.14 + pulseSquash,
          1 - progress * 0.14 - pulseSquash,
          1 + progress * 0.14 + pulseSquash,
        );

        const canBeParried =
          !enemy.isUnparryableAttack && cfg.policy !== 'ranged_kite' && progress >= rules.parryWindowStart;
        enemy.parryable = canBeParried;
        enemy.rig.parryRing.visible = canBeParried;
        if (canBeParried) {
          const shrink = Math.max(0.35, 1.85 - progress * 1.45);
          enemy.rig.parryRing.scale.setScalar(shrink);
          enemy.rig.parryRing.lookAt(this.camera.position);
        }

        if (enemy.windupTimer <= 0) {
          enemy.rig.telegraphRing.visible = false;
          enemy.rig.parryRing.visible = false;
          enemy.parryable = false;
          enemy.delayedSlam = false;
          enemy.delayHoldTimer = 0;
          enemy.attackAnimTimer = enemy.rig.animatedGlb
            ? Math.max(0.55, Math.min(1.4, enemy.rig.animatedGlb.attackDuration || 0.9))
            : enemy.rig.fbxMonster
              ? Math.max(0.55, Math.min(1.35, enemy.rig.fbxMonster.attackDuration || 0.85))
              : 0.38;
          if (enemy.rig.animatedGlb) {
            enemy.rig.animatedGlb.playAnimation('Attack', true);
          } else if (enemy.rig.fbxMonster) {
            enemy.rig.fbxMonster.setState('attack', true);
          }
          enemy.rig.body.scale.setScalar(1);
          if (enemy.comboHitsLeft > 0) {
            enemy.comboHitsLeft -= 1;
            enemy.cooldownTimer = 0.34 / affixAtkSpeedMult;
          } else {
            enemy.cooldownTimer = (cfg.attackCooldown * diff.cooldownMult) / affixAtkSpeedMult;
          }
          enemy.attackLocked = false;
          const atkDmg = Math.round(cfg.atk * diff.atkMult * affixAtkMult);

          if (enemy.archetype === 'frostfang') {
            this.skillVfx.triggerBossAttackVfx({
              kind: 'frost_pounce',
              x: enemy.x,
              y: enemy.y,
              z: enemy.z,
              yaw: enemy.yaw,
              radius: cfg.attackRange + 1.4,
            });
            if (enemy.isUnparryableAttack) {
              enemy.chargeTimer = 0.42;
              enemy.chargeDirX = dx / dist;
              enemy.chargeDirZ = dz / dist;
              this.spawnHazardZone('frost', enemy.x, enemy.z, 3.8, 6.5);
              if (enemy.hp <= enemy.maxHp * 0.5) {
                this.spawnShockWave(enemy.x, enemy.y + 0.25, enemy.z, '#38bdf8', 12, 13.5, Math.round(atkDmg * 0.85));
              }
            } else {
              this.spawnVfxRing(enemy.x, enemy.y + 0.14, enemy.z, '#38bdf8', cfg.attackRange + 0.7, 0.35);
              if (dist <= cfg.attackRange + 1.1) {
                this.hurtPlayer(atkDmg, 'frostbite');
              }
            }
          } else if (enemy.archetype === 'tidewarden') {
            if (enemy.isUnparryableAttack) {
              this.skillVfx.triggerBossAttackVfx({
                kind: 'tide_wave',
                x: enemy.x,
                y: enemy.y,
                z: enemy.z,
                yaw: enemy.yaw,
                radius: 8.5,
              });
              this.spawnShockWave(enemy.x, enemy.y + 0.28, enemy.z, '#22d3ee', 17, 11.5, atkDmg);
              this.spawnHazardZone('whirlpool', this.px, this.pz, 4.0, 6.0);
              soundEngine.playSkill('burst');
            } else {
              const baseAng = Math.atan2(dx, dz);
              [-0.4, -0.2, 0, 0.2, 0.4].forEach((offset) => {
                const ang = baseAng + offset;
                this.spawnProjectile({
                  fromPlayer: false,
                  x: enemy.x,
                  y: enemy.y + 1.8,
                  z: enemy.z,
                  dx: Math.sin(ang),
                  dz: Math.cos(ang),
                  speed: 17.5,
                  damage: Math.round(atkDmg * 0.78),
                  isCrit: false,
                  color: '#22d3ee',
                  radius: 0.55,
                });
              });
            }
          } else if (enemy.archetype === 'colossus') {
            if (enemy.isUnparryableAttack) {
              this.skillVfx.triggerBossAttackVfx({
                kind: 'colossus_slam',
                x: enemy.x,
                y: enemy.y,
                z: enemy.z,
                yaw: enemy.yaw,
                radius: 7.8,
              });
              this.spawnVfxRing(enemy.x, enemy.y + 0.18, enemy.z, '#a855f7', 7.5, 0.45);
              this.spawnShockWave(enemy.x, enemy.y + 0.25, enemy.z, '#a855f7', 15, 12.0, Math.round(atkDmg * 0.9));
              this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.28);
              if (dist <= 6.2) {
                this.hurtPlayer(atkDmg, 'gravity');
              }
            } else {
              enemy.chargeTimer = 0.55;
              enemy.chargeDirX = dx / dist;
              enemy.chargeDirZ = dz / dist;
            }
          } else if (cfg.policy === 'ranged_kite') {
            // Upgraded Sentinel AI: 5-bolt spread fan on Nightmare 10x, 3-bolt on Hard/Abyss & every 2nd volley on Normal!
            const isNightmare = this.difficulty === 'nightmare';
            const useSpread = this.difficulty !== 'normal' || enemy.attackCounter % 2 === 0;
            const baseAng = Math.atan2(dx, dz);
            const offsets = isNightmare
              ? [-0.36, -0.18, 0, 0.18, 0.36]
              : useSpread
                ? [-0.24, 0, 0.24]
                : [0];
            for (const off of offsets) {
              const ang = baseAng + off;
              this.spawnProjectile({
                fromPlayer: false,
                x: enemy.x,
                y: enemy.y + 1.5,
                z: enemy.z,
                dx: Math.sin(ang),
                dz: Math.cos(ang),
                speed: isNightmare ? 24.5 : this.difficulty === 'abyss' ? 21.5 : 19.2,
                damage: Math.round(atkDmg * (offsets.length > 1 ? 0.85 : 1.0)),
                isCrit: false,
                color: '#c084fc',
                radius: 0.55,
              });
            }
          } else if (cfg.policy === 'los_charger') {
            // Upgraded Golem AI: Alternates unstoppable LOS Bull-Charge & Seismic Shockwave Ring (double ring on Nightmare 10x)!
            const isNightmare = this.difficulty === 'nightmare';
            if (enemy.attackCounter % 2 === 0 || isNightmare) {
              this.spawnVfxRing(enemy.x, enemy.y + 0.16, enemy.z, '#f59e0b', 6.8, 0.45);
              this.spawnShockWave(enemy.x, enemy.y + 0.24, enemy.z, '#f59e0b', isNightmare ? 16.5 : 13.5, isNightmare ? 14.0 : 11.8, Math.round(atkDmg * 0.92));
              if (isNightmare) {
                this.spawnShockWave(enemy.x, enemy.y + 0.28, enemy.z, '#ef4444', 12.5, 9.6, Math.round(atkDmg * 0.8));
              }
              this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.2);
              if (dist <= 5.2) {
                this.hurtPlayer(atkDmg, 'gravity');
              }
            }
            if (enemy.attackCounter % 2 !== 0 || isNightmare) {
              enemy.chargeTimer = isNightmare ? 0.68 : 0.58;
              enemy.chargeDirX = dx / dist;
              enemy.chargeDirZ = dz / dist;
            }
          } else if (cfg.policy === 'world_boss') {
            this.bossAttackCounter += 1;
            const isNightmare = this.difficulty === 'nightmare';
            const phase3Cut = isNightmare ? 0.45 : 0.35;
            const phase2Cut = isNightmare ? 0.75 : 0.65;
            const phase = enemy.hp <= enemy.maxHp * phase3Cut ? 3 : enemy.hp <= enemy.maxHp * phase2Cut ? 2 : 1;
            if (enemy.hp <= enemy.maxHp * (isNightmare ? 0.6 : 0.45) && !enemy.enrageSummoned && !enemy.isAbyssTrialMob) {
              enemy.enrageSummoned = true;
              this.summonIgnisMinions();
            }
            if (phase === 3) {
              const pat = this.bossAttackCounter % 3;
              if (pat === 0) {
                // Phase 3 Enrage: 11-Fireball Fan on Nightmare 10x (9 on Hard/Abyss) + Shockwave Ring
                soundEngine.playSkill('burst');
                this.skillVfx.triggerBossAttackVfx({
                  kind: 'fire_breath',
                  x: enemy.x,
                  y: enemy.y,
                  z: enemy.z,
                  yaw: enemy.yaw,
                  radius: isNightmare ? 14.0 : 12.2,
                });
                const baseAng = Math.atan2(dx, dz);
                const fanHalf = isNightmare ? 5 : this.difficulty === 'normal' ? 3 : 4;
                for (let f = -fanHalf; f <= fanHalf; f++) {
                  const ang = baseAng + f * (isNightmare ? 0.19 : 0.22);
                  this.spawnProjectile({
                    fromPlayer: false,
                    x: enemy.x,
                    y: enemy.y + 2.6,
                    z: enemy.z,
                    dx: Math.sin(ang),
                    dz: Math.cos(ang),
                    speed: isNightmare ? 23.5 : 20.5,
                    damage: Math.round(atkDmg * 0.92),
                    isCrit: false,
                    color: '#f97316',
                    radius: 0.68,
                  });
                }
                if (isNightmare) {
                  this.spawnShockWave(enemy.x, enemy.y + 0.26, enemy.z, '#ef4444', 22, 16.5, Math.round(atkDmg * 0.9));
                }
              } else if (pat === 1) {
                // Phase 3 Enrage: 12-Meteor Barrage on Nightmare 10x + Double Crimson Shockwave
                soundEngine.playSkill('burst');
                this.spawnShockWave(enemy.x, enemy.y + 0.28, enemy.z, '#ef4444', 22, isNightmare ? 17.0 : 15.2, Math.round(atkDmg * 0.98));
                if (isNightmare) {
                  this.spawnShockWave(enemy.x, enemy.y + 0.3, enemy.z, '#fb923c', 17, 11.5, Math.round(atkDmg * 0.85));
                }
                const meteorCount = isNightmare ? 12 : this.difficulty === 'abyss' ? 8 : 6;
                for (let m = 0; m < meteorCount; m++) {
                  const ang = (m / meteorCount) * Math.PI * 2 + Math.random() * 0.35;
                  const spread = m === 0 ? 0.5 : isNightmare ? 5.2 : 4.4;
                  const mx = this.px + Math.cos(ang) * spread;
                  const mz = this.pz + Math.sin(ang) * spread;
                  this.spawnFallingStrike(mx, groundHeightAt(mx, mz), mz, '#f97316', 3.6, Math.round(atkDmg * 0.98));
                }
              } else {
                const bossRadius = isNightmare ? 12.4 : 11.0;
                this.skillVfx.triggerBossAttackVfx({
                  kind: 'fire_breath',
                  x: enemy.x,
                  y: enemy.y,
                  z: enemy.z,
                  yaw: enemy.yaw,
                  radius: bossRadius,
                });
                this.spawnVfxRing(enemy.x, enemy.y + 0.18, enemy.z, '#ef4444', bossRadius, 0.55);
                this.spawnShockWave(enemy.x, enemy.y + 0.24, enemy.z, '#f97316', isNightmare ? 20 : 17, isNightmare ? 15.5 : 13.5, Math.round(atkDmg * 0.85));
                this.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, '#fb923c', 28, 9.6);
                this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.44);
                if (dist <= bossRadius) {
                  this.hurtPlayer(Math.round(atkDmg * 1.28), 'burn');
                }
              }
            } else if (phase === 2 && this.bossAttackCounter % 2 === 0) {
              // Phase 2: Meteor Rain + Unparryable Fire Jump-Wave
              soundEngine.playSkill('burst');
              this.spawnShockWave(enemy.x, enemy.y + 0.28, enemy.z, '#f97316', 19, isNightmare ? 15.5 : 13.8, Math.round(atkDmg * 0.92));
              const p2Meteors = isNightmare ? 9 : 6;
              for (let m = 0; m < p2Meteors; m++) {
                const ang = (m / p2Meteors) * Math.PI * 2 + Math.random() * 0.45;
                const spread = m === 0 ? 0.5 : 4.2;
                const mx = this.px + Math.cos(ang) * spread;
                const mz = this.pz + Math.sin(ang) * spread;
                this.spawnFallingStrike(mx, groundHeightAt(mx, mz), mz, '#f97316', 3.5, Math.round(atkDmg * 0.94));
              }
            } else {
              const bossRadius = phase === 2 ? 9.6 : 8.2;
              this.skillVfx.triggerBossAttackVfx({
                kind: 'fire_breath',
                x: enemy.x,
                y: enemy.y,
                z: enemy.z,
                yaw: enemy.yaw,
                radius: phase === 2 ? 10.8 : 9.4,
              });
              this.spawnVfxRing(enemy.x, enemy.y + 0.18, enemy.z, '#f97316', bossRadius, 0.55);
              if (this.difficulty !== 'normal' && (this.bossAttackCounter % 2 === 1 || isNightmare)) {
                this.spawnShockWave(enemy.x, enemy.y + 0.24, enemy.z, '#fb923c', isNightmare ? 18 : 15, isNightmare ? 14.5 : 12.2, Math.round(atkDmg * 0.8));
              }
              this.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, '#fb923c', 24, 8.8);
              this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.36);
              if (dist <= bossRadius) {
                this.hurtPlayer(Math.round(atkDmg * (phase === 2 ? 1.15 : 1.05)), 'burn');
              }
            }
          } else {
            // Upgraded Wolf Pounce Lunge & Slime Acid-Wave Slam (every attack in Nightmare 10x)!
            const isNightmare = this.difficulty === 'nightmare';
            if (enemy.archetype === 'wolf' && (enemy.attackCounter % 2 === 0 || isNightmare)) {
              enemy.chargeTimer = isNightmare ? 0.42 : 0.34;
              enemy.chargeDirX = dx / dist;
              enemy.chargeDirZ = dz / dist;
              this.spawnVfxRing(enemy.x, enemy.y + 0.14, enemy.z, '#f43f5e', cfg.attackRange + 1.0, 0.32);
              if (isNightmare) {
                this.spawnShockWave(enemy.x, enemy.y + 0.2, enemy.z, '#f43f5e', 9.5, 12.2, Math.round(atkDmg * 0.72));
              }
            } else {
              this.spawnVfxRing(enemy.x, enemy.y + 0.12, enemy.z, '#ef4444', cfg.attackRange + 0.8, 0.35);
              if (enemy.archetype === 'slime' && this.difficulty !== 'normal' && (enemy.attackCounter % 2 === 0 || isNightmare)) {
                this.spawnShockWave(enemy.x, enemy.y + 0.2, enemy.z, '#34d399', isNightmare ? 10.5 : 8.5, isNightmare ? 12.0 : 9.8, Math.round(atkDmg * 0.78));
              }
              if (dist <= cfg.attackRange + 1.0) {
                this.hurtPlayer(atkDmg);
              }
            }
          }
        }
      } else {
        const hasToken = activeAttackers < combatRules.maxConcurrentAttackers;
        const intent = chooseEnemyIntent({
          policy: cfg.policy,
          distToPlayer: dist,
          aggroRange: enemy.isAbyssTrialMob ? 40 : cfg.aggroRange,
          attackRange: cfg.attackRange,
          cooldownRemaining: enemy.cooldownTimer,
          hasAttackToken: hasToken,
          provoked: enemy.provoked,
          requireProvocation: !enemy.isAbyssTrialMob && !enemy.isArenaSummon,
        });

        if (intent === 'windup') {
          const rules = combatRules;
          enemy.attackCounter += 1;
          if (enemy.archetype === 'frostfang' || enemy.archetype === 'tidewarden' || enemy.archetype === 'colossus') {
            enemy.isUnparryableAttack = enemy.attackCounter % 2 === 0;
          } else if (enemy.archetype === 'boss') {
            const p = enemy.hp <= enemy.maxHp * 0.3 ? 3 : enemy.hp <= enemy.maxHp * 0.55 ? 2 : 1;
            enemy.isUnparryableAttack = p >= 2 && enemy.attackCounter % 2 === 0;
          } else {
            enemy.isUnparryableAttack = false;
          }

          // Elite Affix 'stormhaste' (Blink-Stalker): blinks behind/beside player with teal particles + parryable gold ring!
          if (enemy.eliteAffix === 'stormhaste' && dist > 4.5) {
            this.spawnParticles(enemy.x, enemy.y + 1.0, enemy.z, '#2dd4bf', 12, 5.5);
            const bAng = this.pyaw + Math.PI + enemy.orbitSign * 0.6;
            const blinkDist = cfg.radius + 1.85;
            enemy.x = this.px + Math.sin(bAng) * blinkDist;
            enemy.z = this.pz + Math.cos(bAng) * blinkDist;
            enemy.y = groundHeightAt(enemy.x, enemy.z);
            enemy.isUnparryableAttack = false;
            this.spawnVfxRing(enemy.x, enemy.y + 0.16, enemy.z, '#2dd4bf', 3.4, 0.38);
            this.spawnParticles(enemy.x, enemy.y + 1.0, enemy.z, '#2dd4bf', 14, 6.2);
          }

          if (cfg.isBoss && enemy.comboHitsLeft === 0 && enemy.attackCounter % 3 === 1) {
            enemy.comboHitsLeft = rules.bossComboMaxHits - 1;
          }
          enemy.delayedSlam = Boolean(cfg.isBoss && enemy.isUnparryableAttack && enemy.attackCounter % 4 === 0);
          enemy.delayHoldTimer = enemy.delayedSlam ? 0.42 : 0;
          enemy.windupTimer = Math.max(
            this.difficulty === 'nightmare' ? 0.22 : 0.28,
            (cfg.windupDuration * (this.difficulty === 'nightmare' ? 0.72 : 0.9 + diff.cooldownMult * 0.1)) / affixAtkSpeedMult,
          );
          enemy.attackLocked = true;
          activeAttackers += 1;
          enemy.yaw = Math.atan2(this.px - enemy.x, this.pz - enemy.z);
          soundEngine.playTelegraph();
        } else if (intent === 'approach') {
          const speedMul = (enemy.archetype === 'boss' && enemy.hp <= enemy.maxHp * 0.3 ? 1.25 : 1.0) * affixSpeedMult;
          enemy.x += (dx / dist) * cfg.speed * diff.speedMult * speedMul * simDt;
          enemy.z += (dz / dist) * cfg.speed * diff.speedMult * speedMul * simDt;
          enemy.yaw = Math.atan2(dx, dz);
        } else if (intent === 'retreat') {
          enemy.x -= (dx / dist) * cfg.speed * diff.speedMult * affixSpeedMult * 0.9 * simDt;
          enemy.z -= (dz / dist) * cfg.speed * diff.speedMult * affixSpeedMult * 0.9 * simDt;
          enemy.yaw = Math.atan2(dx, dz);
        } else if (intent === 'orbit') {
          const perpX = (-dz / dist) * enemy.orbitSign;
          const perpZ = (dx / dist) * enemy.orbitSign;
          enemy.x += perpX * cfg.speed * diff.speedMult * affixSpeedMult * 0.85 * simDt;
          enemy.z += perpZ * cfg.speed * diff.speedMult * affixSpeedMult * 0.85 * simDt;
          enemy.yaw = Math.atan2(dx, dz);
        }
      }

      // Keep Abyssal Trial mobs & Open-World Bosses strictly inside their arena perimeter!
      if (enemy.isAbyssTrialMob) {
        const bdx = enemy.x - ABYSS_ARENA_CENTER.x;
        const bdz = enemy.z - ABYSS_ARENA_CENTER.z;
        const bDist = Math.hypot(bdx, bdz);
        const maxR = ABYSS_ARENA_RADIUS - cfg.radius * 0.45 - 0.6;
        if (bDist > maxR) {
          const s = maxR / bDist;
          enemy.x = ABYSS_ARENA_CENTER.x + bdx * s;
          enemy.z = ABYSS_ARENA_CENTER.z + bdz * s;
        }
      } else if (cfg.isBoss) {
        const arenaCfg = BOSS_ARENA_CONFIGS[enemy.archetype as BossArchetypeId];
        if (arenaCfg) {
          const bdx = enemy.x - arenaCfg.center.x;
          const bdz = enemy.z - arenaCfg.center.z;
          const bDist = Math.hypot(bdx, bdz);
          const maxBossR = arenaCfg.radius - cfg.radius * 0.45 - 0.5;
          if (bDist > maxBossR) {
            const s = maxBossR / bDist;
            enemy.x = arenaCfg.center.x + bdx * s;
            enemy.z = arenaCfg.center.z + bdz * s;
          }
        }
      } else {
        // Sanctuary Safe Zone physical barrier: no open-world mob may enter the 24m Sanctuary Plaza!
        const repelled = pushPointOutsideSafeZone(enemy.x, enemy.z, cfg.radius + 0.8);
        if (repelled.pushed) {
          enemy.x = repelled.x;
          enemy.z = repelled.z;
          enemy.chargeTimer = 0;
          enemy.vx = 0;
          enemy.vz = 0;
        }
      }

      // Smooth normalized move speed for boss vertex shaders, articulated limbs & kinematics
      const movedDist = Math.hypot(enemy.x - prevEnemyX, enemy.z - prevEnemyZ);
      const instSpeed = simDt > 0.0001 ? movedDist / simDt : 0;
      const targetNormSpeed = THREE.MathUtils.clamp(instSpeed / Math.max(cfg.speed, 1), 0, 1);
      enemy.smoothSpeed += (targetNormSpeed - enemy.smoothSpeed) * (1 - Math.exp(-10 * dt));

      // Update GLB Boss vertex shader uniforms every frame
      const bossUniforms = enemy.rig.bossShaderUniforms;
      if (bossUniforms) {
        bossUniforms.uTime.value = elapsed;
        bossUniforms.uSpeed.value = enemy.smoothSpeed;
        const hpRatio = enemy.hp / Math.max(1, enemy.maxHp);
        const phaseBoost = hpRatio <= 0.3 ? 0.65 : hpRatio <= 0.55 ? 0.35 : 0.1;
        const targetIntensity =
          enemy.staggerTimer > 0
            ? 0.05
            : enemy.chargeTimer > 0
              ? 1.0
              : enemy.windupTimer > 0
                ? Math.min(1.2, 0.72 + phaseBoost * 0.5)
                : enemy.attackAnimTimer > 0
                  ? 1.05
                  : Math.min(0.85, phaseBoost + enemy.smoothSpeed * 0.28);
        bossUniforms.uIntensity.value += (targetIntensity - bossUniforms.uIntensity.value) * (1 - Math.exp(-8 * dt));
        if (enemy.windupTimer > 0) {
          bossUniforms.uAttackPhase.value = 1 - Math.max(0, enemy.windupTimer / cfg.windupDuration);
        } else if (enemy.chargeTimer > 0 || enemy.attackAnimTimer > 0) {
          bossUniforms.uAttackPhase.value = 0.75 + Math.sin(elapsed * 18) * 0.25;
        } else {
          bossUniforms.uAttackPhase.value *= Math.exp(-8 * dt);
        }
      }

      // Wing/orb/sub-aura ambient motion (safe for both procedural mobs & GLB-upgraded bosses)
      if (enemy.rig.wingsOrOrbs.length > 0) {
        if (enemy.archetype === 'slime') {
          enemy.rig.wingsOrOrbs[0].rotation.y += dt * 2.2;
        } else if (enemy.archetype === 'wolf') {
          enemy.rig.wingsOrOrbs.forEach((t, i) => {
            t.rotation.y = Math.sin(elapsed * 6.5 + i) * (0.28 + enemy.smoothSpeed * 0.22);
            t.rotation.x = Math.sin(elapsed * 3.2) * 0.1;
          });
        } else if (enemy.archetype === 'sentinel' || enemy.archetype === 'tidewarden') {
          enemy.rig.wingsOrOrbs.forEach((o, i) => {
            if (i < 2) {
              o.rotation.y += dt * (i === 0 ? 1.6 : -2.3);
              o.rotation.x += dt * 0.85;
            } else {
              if (o.userData.baseY === undefined) o.userData.baseY = o.position.y;
              o.position.y = o.userData.baseY + Math.sin(elapsed * 3.2 + i * 1.3) * 0.12;
              o.rotation.y = Math.sin(elapsed * 2.4 + i) * 0.18;
            }
          });
        } else if (enemy.archetype === 'golem') {
          enemy.rig.wingsOrOrbs.forEach((r, i) => {
            if (r.userData.baseY === undefined) r.userData.baseY = r.position.y;
            r.position.y = r.userData.baseY + Math.sin(elapsed * 2.6 + i * Math.PI) * 0.16;
            r.rotation.y += dt * 1.6;
          });
        } else if (enemy.archetype === 'frostfang') {
          if (enemy.rig.isGlbUpgraded) {
            enemy.rig.wingsOrOrbs.forEach((s, i) => {
              if (s.userData.baseY === undefined) s.userData.baseY = s.position.y;
              s.position.y = s.userData.baseY + Math.sin(elapsed * 3.4 + i * 1.5) * 0.14;
              s.rotation.y += dt * (i === 2 ? 1.8 : 0.9 * (i === 0 ? 1 : -1));
            });
          } else {
            enemy.rig.wingsOrOrbs.forEach((t, i) => {
              t.rotation.y = (i === 0 ? -0.45 : 0.45) + Math.sin(elapsed * 5.2 + i) * 0.18;
            });
          }
        } else if (enemy.archetype === 'colossus') {
          enemy.rig.wingsOrOrbs.forEach((s, i) => {
            if (s.userData.baseY === undefined) s.userData.baseY = s.position.y;
            s.position.y = s.userData.baseY + Math.sin(elapsed * 2.8 + i * Math.PI * 0.5) * 0.22;
            s.rotation.z = Math.sin(elapsed * 2.2 + i) * 0.14;
          });
        } else if (enemy.archetype === 'boss') {
          enemy.rig.wingsOrOrbs.forEach((w, i) => {
            if (enemy.rig.isGlbUpgraded && i >= 2) {
              if (w.userData.baseY === undefined) w.userData.baseY = w.position.y;
              w.position.y = w.userData.baseY + Math.sin(elapsed * 3.2) * 0.14;
              w.rotation.y += dt * 2.4;
            } else {
              const wingBeat = 0.2 + Math.sin(elapsed * (3.2 + enemy.smoothSpeed * 1.4)) * 0.28;
              w.rotation.y = (i === 0 ? -1 : 1) * wingBeat;
            }
          });
        }
      }

      // Articulated limbs (4-leg wolf gallop & golem/colossus overhead smash/march)
      if (enemy.rig.limbs && enemy.rig.limbs.length > 0) {
        const limbDamp = 1 - Math.exp(-12 * dt);
        if (enemy.archetype === 'wolf' || enemy.archetype === 'frostfang') {
          const gallopAmp = enemy.chargeTimer > 0 ? 1.12 : enemy.smoothSpeed;
          const windupProg =
            enemy.windupTimer > 0 ? 1 - Math.max(0, enemy.windupTimer / cfg.windupDuration) : 0;
          enemy.rig.limbs.forEach((leg, i) => {
            let targetRotX = 0;
            if (enemy.staggerTimer > 0) {
              targetRotX = i < 2 ? 0.25 : -0.25;
            } else if (enemy.windupTimer > 0) {
              targetRotX = i < 2 ? -0.45 * windupProg : 0.35 * windupProg;
            } else if (gallopAmp > 0.04) {
              const pairOffset = i >= 2 ? Math.PI : 0;
              const sideOffset = i % 2 === 1 ? 0.45 : 0;
              targetRotX = Math.sin(elapsed * 11 + pairOffset + sideOffset) * 0.68 * gallopAmp;
            }
            leg.rotation.x += (targetRotX - leg.rotation.x) * limbDamp;
          });
        } else if (enemy.archetype === 'golem' || enemy.archetype === 'colossus') {
          const windupProg =
            enemy.windupTimer > 0 ? 1 - Math.max(0, enemy.windupTimer / cfg.windupDuration) : 0;
          enemy.rig.limbs.forEach((arm, i) => {
            let targetRotX = 0;
            if (enemy.staggerTimer > 0) {
              targetRotX = 0.32;
            } else if (enemy.windupTimer > 0) {
              targetRotX = THREE.MathUtils.lerp(-0.25, -1.35, windupProg);
            } else if (enemy.attackAnimTimer > 0 || enemy.chargeTimer > 0) {
              targetRotX = 0.55;
            } else if (enemy.smoothSpeed > 0.05) {
              targetRotX = Math.sin(elapsed * 5.8 + i * Math.PI) * 0.44 * enemy.smoothSpeed;
            } else {
              targetRotX = Math.sin(elapsed * 2.1 + i * Math.PI) * 0.06;
            }
            arm.rotation.x += (targetRotX - arm.rotation.x) * limbDamp;
          });
        }
      }

      // Mixamo FBX skeletal animation state machine (idle, run, attack, death) with 0.2s crossFadeTo
      if (enemy.rig.fbxMonster) {
        const nextMonsterState = resolveMonsterAnimState({
          alive: enemy.alive,
          attackAnimTimer: enemy.attackAnimTimer,
          windupTimer: enemy.windupTimer,
          chargeTimer: enemy.chargeTimer,
          smoothSpeed: enemy.smoothSpeed,
        });
        enemy.rig.fbxMonster.setState(nextMonsterState);
        enemy.rig.fbxMonster.update(simDt);
      }

      // SkinnedMesh animated GLB monster mixer (Idle, Run, Attack, Death) with 0.2s fadeOut/fadeIn
      if (enemy.rig.animatedGlb) {
        const nextGlbAnim = resolveAnimatedGlbAnimName({
          alive: enemy.alive,
          attackAnimTimer: enemy.attackAnimTimer,
          chargeTimer: enemy.chargeTimer,
          smoothSpeed: enemy.smoothSpeed,
        });
        enemy.rig.animatedGlb.playAnimation(nextGlbAnim);
        enemy.rig.animatedGlb.update(simDt);
      }

      // Grounding + expressive body kinematics (breathing, forward lean, windup rear-up, impact lunge, stagger slump)
      enemy.y = groundHeightAt(enemy.x, enemy.z);
      enemy.rig.root.position.set(enemy.x, enemy.y, enemy.z);
      enemy.rig.root.rotation.y = enemy.yaw;

      if (enemy.rig.isFbxMonsterUpgraded || enemy.rig.isAnimatedGlbUpgraded) {
        enemy.rig.body.position.set(0, 0, 0);
        enemy.rig.body.rotation.set(0, 0, 0);
        enemy.rig.body.scale.setScalar(1);
      } else {
        const kinDamp = 1 - Math.exp(-12 * dt);
        let targetBodyRotX = 0;
        let targetBodyZ = 0;
        if (enemy.staggerTimer > 0) {
          targetBodyRotX = 0.2;
        } else if (enemy.windupTimer > 0) {
          const wProg = 1 - Math.max(0, enemy.windupTimer / cfg.windupDuration);
          targetBodyRotX = -0.18 * wProg;
        } else if (enemy.attackAnimTimer > 0) {
          const strikeT = enemy.attackAnimTimer / 0.38;
          targetBodyRotX = 0.22 * strikeT;
          targetBodyZ = 0.28 * strikeT;
        } else if (enemy.chargeTimer > 0) {
          targetBodyRotX = 0.24;
        } else if (enemy.smoothSpeed > 0.06) {
          targetBodyRotX = 0.12 * enemy.smoothSpeed;
        }
        enemy.rig.body.rotation.x += (targetBodyRotX - enemy.rig.body.rotation.x) * kinDamp;
        enemy.rig.body.position.z += (targetBodyZ - enemy.rig.body.position.z) * kinDamp;

        if (enemy.archetype === 'slime' && enemy.windupTimer <= 0) {
          enemy.hopPhase += simDt * 4.5;
          const hop = Math.max(0, Math.sin(enemy.hopPhase));
          enemy.rig.body.position.y = hop * 0.52;
          enemy.rig.body.scale.set(1 + (1 - hop) * 0.12, 1 + hop * 0.14, 1 + (1 - hop) * 0.12);
        } else if (enemy.archetype === 'sentinel') {
          enemy.rig.body.position.y = Math.sin(elapsed * 2.8 + enemy.homeX) * 0.25;
        } else if (enemy.windupTimer <= 0) {
          const breath = Math.sin(elapsed * 2.8 + enemy.homeX) * 0.025;
          const strideBob = enemy.smoothSpeed > 0.06 ? Math.abs(Math.sin(elapsed * 9.5)) * 0.08 * enemy.smoothSpeed : 0;
          enemy.rig.body.position.y = strideBob;
          if (enemy.staggerTimer > 0) {
            enemy.rig.body.scale.set(1.06, 0.92, 1.06);
          } else if (!enemy.rig.isGlbUpgraded) {
            enemy.rig.body.scale.set(1 - breath * 0.5, 1 + breath, 1 - breath * 0.5);
          } else {
            enemy.rig.body.scale.setScalar(1);
          }
        }
      }
    }
  }

  private updateProjectiles(simDt: number) {
    const activeEnemies = this.getActiveCombatEnemies();
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= simDt;

      // Gentle homing steering for Arcanist starlight & Companion projectiles within 18m!
      if (p.fromPlayer && p.homing) {
        let bestTx = 0;
        let bestTy = 0;
        let bestTz = 0;
        let bestD = 18;
        let found = false;

        for (const ob of this.cataclysmObelisks) {
          if (!ob.alive) continue;
          const d = Math.hypot(ob.x - p.x, ob.z - p.z);
          if (d < bestD) {
            bestD = d;
            bestTx = ob.x;
            bestTy = ob.y + 2.1;
            bestTz = ob.z;
            found = true;
          }
        }
        if (!found) {
          for (const e of activeEnemies) {
            if (!e.alive || p.hitEnemyIds?.has(e.id)) continue;
            const d = Math.hypot(e.x - p.x, e.z - p.z);
            if (d < bestD) {
              bestD = d;
              bestTx = e.x;
              bestTy = e.y + 1.2;
              bestTz = e.z;
              found = true;
            }
          }
        }
        if (found) {
          const curSpd = Math.hypot(p.vx, p.vy, p.vz) || 24;
          const tdx = bestTx - p.x;
          const tdy = bestTy - p.y;
          const tdz = bestTz - p.z;
          const tLen = Math.hypot(tdx, tdy, tdz) || 1;
          const steer = Math.min(1, simDt * 7.5);
          p.vx += ((tdx / tLen) * curSpd - p.vx) * steer;
          p.vy += ((tdy / tLen) * curSpd - p.vy) * steer;
          p.vz += ((tdz / tLen) * curSpd - p.vz) * steer;
        }
      }

      p.x += p.vx * simDt;
      p.y += p.vy * simDt;
      p.z += p.vz * simDt;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.y += simDt * 9;

      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      if (p.fromPlayer) {
        if (this.damageObelisksInArea(p.x, p.z, p.radius, p.damage, p.isCrit)) {
          if (!p.piercing) {
            p.active = false;
            p.mesh.visible = false;
            continue;
          }
        }

        for (const e of activeEnemies) {
          if (!e.alive) continue;
          if (p.hitEnemyIds?.has(e.id)) continue;
          const cfg = ENEMY_ARCHETYPES[e.archetype];
          if (Math.hypot(e.x - p.x, e.z - p.z) < cfg.radius + p.radius) {
            this.applyDamageToEnemy(e, p.damage, p.isCrit, p.vx, p.vz, Boolean(p.heavy), Boolean(p.heavy));

            if (p.splashRadius && p.splashRadius > 0) {
              this.spawnVfxRing(e.x, e.y + 0.18, e.z, '#a78bfa', p.splashRadius, 0.36);
              this.spawnParticles(e.x, e.y + 1.0, e.z, '#c4b5fd', 12, 5.5);
              this.damageObelisksInArea(e.x, e.z, p.splashRadius, Math.max(1, Math.round(p.damage * 0.65)), p.isCrit);
              for (const other of activeEnemies) {
                if (!other.alive || other === e) continue;
                const oCfg = ENEMY_ARCHETYPES[other.archetype];
                if (Math.hypot(other.x - e.x, other.z - e.z) <= p.splashRadius + oCfg.radius) {
                  this.applyDamageToEnemy(
                    other,
                    Math.max(1, Math.round(p.damage * 0.65)),
                    p.isCrit,
                    other.x - e.x,
                    other.z - e.z,
                    false,
                    false,
                    'RESONANSI!',
                  );
                }
              }
              if (p.mpRestore && p.mpRestore > 0) {
                this.mp = Math.min(this.maxMp, this.mp + p.mpRestore);
                this.pushDamageNumber(this.px, this.py + 2.0, this.pz, p.mpRestore, false, {
                  isHeal: true,
                  label: `+${p.mpRestore} MP`,
                });
              }
            }

            if (p.piercing) {
              p.hitEnemyIds = p.hitEnemyIds ?? new Set<string>();
              p.hitEnemyIds.add(e.id);
            } else {
              p.active = false;
              p.mesh.visible = false;
              break;
            }
          }
        }
      } else {
        if (!this.abyssTrial.active && isInSafeZone(p.x, p.z, false)) {
          // Dissolve hostile projectiles harmlessly at the Sanctuary Safe Zone barrier!
          this.spawnParticles(p.x, p.y, p.z, '#34d399', 6, 3.2);
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
        if (Math.hypot(this.px - p.x, this.pz - p.z) < 0.85 + p.radius) {
          const hex = (p.mesh.material as THREE.MeshBasicMaterial).color.getHex();
          const projDebuff = hex === 0xf97316 ? 'burn' : hex === 0x22d3ee ? 'shock' : undefined;
          this.hurtPlayer(p.damage, projDebuff);
          p.active = false;
          p.mesh.visible = false;
        }
      }
    }
  }

  private updateParticlesAndVfx(dt: number) {
    // Dynamic sweeping multi-angle anime crescent blade trails
    for (const s of this.slashArcs) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.duration) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const t = s.age / s.duration;
      if (s.followPlayer) {
        s.mesh.position.set(this.px, this.py + 1.15, this.pz);
      } else {
        s.mesh.position.set(s.wx, s.wy, s.wz);
      }
      const sweepAngle = s.startYaw + (t - 0.5) * 2.35 * s.sweepDir;
      s.mesh.rotation.set(-Math.PI / 2 + s.tiltX, s.tiltZ, -sweepAngle + Math.PI / 2);
      s.mesh.scale.setScalar(s.scale * (0.85 + t * 0.35));
      s.mat.opacity = (1 - t) * 0.92;
    }

    // Rising 3D skill energy pillars
    for (const pil of this.vfxPillars) {
      if (!pil.active) continue;
      pil.age += dt;
      if (pil.age >= pil.duration) {
        pil.active = false;
        pil.mesh.visible = false;
        continue;
      }
      const t = pil.age / pil.duration;
      const radius = pil.maxRadius * (0.35 + t * 0.75);
      const height = pil.maxHeight * (0.3 + Math.sin(t * Math.PI * 0.7) * 0.85);
      pil.mesh.scale.set(radius, height, radius);
      pil.mesh.rotation.y += dt * 4.2;
      pil.mat.opacity = (1 - t) * 0.68;
    }

    // Falling 3D Meteor / Solar Lance strikes (boss meteors dilate with WuWa Time-Slow!)
    const strikeDilation = computeTimeSlowDilation(this.slowMoTimer, WUWA_SLOWMO_DURATION);
    for (const f of this.fallingStrikes) {
      if (!f.active) continue;
      const fDt = f.bossDamage ? dt * strikeDilation.enemyTimeScale : dt;
      f.age += fDt;
      const t = Math.min(1, f.age / f.duration);
      f.mesh.position.set(f.targetX, f.targetY + 13 * (1 - t * t) + 1.4, f.targetZ);
      f.mesh.rotation.y += fDt * 11;
      if (t >= 1 && !f.impacted) {
        f.impacted = true;
        f.active = false;
        f.mesh.visible = false;
        this.spawnVfxRing(f.targetX, f.targetY + 0.2, f.targetZ, f.color, f.radius * 1.15, 0.52);
        this.spawnVfxPillar(f.targetX, f.targetY, f.targetZ, f.color, f.radius * 0.55, 6.5, 0.48);
        this.spawnParticles(f.targetX, f.targetY + 1.2, f.targetZ, f.color, 20, 8.2);
        if (f.bossDamage) {
          this.spawnHazardZone('magma', f.targetX, f.targetZ, 3.0, 7.5);
          if (Math.hypot(this.px - f.targetX, this.pz - f.targetZ) <= f.radius) {
            this.hurtPlayer(f.bossDamage, 'burn');
          }
        }
      }
    }

    // Magnetized 3D Loot Orbs physics & hero collection
    for (const orb of this.lootOrbs) {
      if (!orb.active) continue;
      orb.age += dt;
      if (orb.age > 6.5) {
        orb.active = false;
        orb.mesh.visible = false;
        continue;
      }
      if (orb.age < 0.35) {
        orb.vy -= 14 * dt;
        orb.x += orb.vx * dt;
        orb.y += orb.vy * dt;
        orb.z += orb.vz * dt;
      } else {
        const dx = this.px - orb.x;
        const dy = this.py + 1.0 - orb.y;
        const dz = this.pz - orb.z;
        const dist = Math.hypot(dx, dy, dz) || 0.01;
        if (dist < 1.15) {
          orb.active = false;
          orb.mesh.visible = false;
          this.mp = Math.min(this.maxMp, this.mp + 6);
          if (this.overdriveTimer <= 0) {
            this.aetherGauge = Math.min(100, this.aetherGauge + 8);
          }
          soundEngine.playOrbPickup();
          continue;
        }
        const pull = Math.min(26, 12 + orb.age * 16);
        orb.x += (dx / dist) * pull * dt;
        orb.y += (dy / dist) * pull * dt;
        orb.z += (dz / dist) * pull * dt;
      }
      orb.mesh.position.set(orb.x, orb.y, orb.z);
      orb.mesh.rotation.y += dt * 7;
    }

    // Dash-strike 3D Aether Beam
    if (this.dashBeamTimer > 0) {
      this.dashBeamTimer = Math.max(0, this.dashBeamTimer - dt);
      this.dashBeamMat.opacity = (this.dashBeamTimer / 0.26) * 0.88;
      if (this.dashBeamTimer === 0) this.dashBeamMesh.visible = false;
    }

    for (const r of this.vfxRings) {
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.duration) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.duration;
      r.mesh.scale.setScalar(0.4 + t * r.maxScale);
      r.mat.opacity = (1 - t) * 0.85;
    }

    let dirty = false;
    for (let i = 0; i < this.PARTICLE_CAP; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= 12 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const s = p.scale * (1 - p.age / p.life);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.age * 6, p.age * 5, 0);
      _dummy.scale.setScalar(Math.max(0.01, s));
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private computeObstructedCameraDist(
    px: number,
    lookY: number,
    pz: number,
    desiredX: number,
    desiredY: number,
    desiredZ: number,
  ): number {
    const dx = desiredX - px;
    const dz = desiredZ - pz;
    const horizDistSq = dx * dx + dz * dz;
    if (horizDistSq < 1e-6) return this.camDist;

    const horizDist = Math.sqrt(horizDistSq);
    const minDist = Math.min(2.6, this.camDist);
    let minT = 1.0;

    const obstacles = this.worldProps.cameraObstacles;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      const rad = obs.radius + 0.35;
      if (Math.abs(obs.x - px) > horizDist + rad || Math.abs(obs.z - pz) > horizDist + rad) {
        continue;
      }

      const fx = px - obs.x;
      const fz = pz - obs.z;
      const b = 2 * (fx * dx + fz * dz);
      const c = fx * fx + fz * fz - rad * rad;
      const disc = b * b - 4 * horizDistSq * c;
      if (disc < 0) continue;

      const sqrtD = Math.sqrt(disc);
      const tHit = (-b - sqrtD) / (2 * horizDistSq);
      const tExit = (-b + sqrtD) / (2 * horizDistSq);
      const obsTopY = (this.cameraObstacleBaseY[i] ?? 0) + obs.height;

      if (tHit >= 0 && tHit < minT) {
        const rayY = lookY + (desiredY - lookY) * tHit;
        if (rayY < obsTopY) {
          minT = Math.max(0, tHit - 0.04);
        }
      } else if (c <= 0 && tExit > 0 && fx * dx + fz * dz < 0) {
        const rayY = lookY + (desiredY - lookY) * Math.min(1, tExit * 0.5);
        if (rayY < obsTopY) {
          minT = Math.min(minT, minDist / Math.max(this.camDist, 0.01));
        }
      }
    }

    return Math.max(minDist, this.camDist * minT);
  }

  private updateGameplayCamera(dt: number) {
    const damp = 1 - Math.exp(-10 * dt);
    const punchedCamDist = Math.max(3.4, this.camDist - this.cameraZoomPunch);
    const desiredX = this.px + Math.sin(this.camYaw) * Math.cos(this.camPitch) * punchedCamDist;
    const desiredZ = this.pz + Math.cos(this.camYaw) * Math.cos(this.camPitch) * punchedCamDist;
    const rawMinGround = groundHeightAt(desiredX, desiredZ) + 1.1;
    const desiredY = Math.max(rawMinGround, this.py + 1.9 + Math.sin(this.camPitch) * punchedCamDist);

    const lookY = this.py + 1.55;
    const obstructedDist = this.computeObstructedCameraDist(this.px, lookY, this.pz, desiredX, desiredY, desiredZ);
    const targetCamDist = Math.min(punchedCamDist, obstructedDist);
    const distRate = targetCamDist < this.effectiveCamDist ? 16 : 6.5;
    this.effectiveCamDist += (targetCamDist - this.effectiveCamDist) * (1 - Math.exp(-distRate * dt));

    const camX = this.px + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.effectiveCamDist;
    const camZ = this.pz + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.effectiveCamDist;
    const minGround = groundHeightAt(camX, camZ) + 1.1;
    const camY = Math.max(minGround, this.py + 1.9 + Math.sin(this.camPitch) * this.effectiveCamDist);

    _v1.set(camX, camY, camZ);
    _v2.set(this.px, lookY, this.pz);
    this.camPos.lerp(_v1, damp);
    this.camLook.lerp(_v2, damp);

    const shake = this.cameraTrauma * this.cameraTrauma * 0.42;
    this.camera.position.set(
      this.camPos.x + (Math.random() - 0.5) * shake,
      this.camPos.y + (Math.random() - 0.5) * shake,
      this.camPos.z + (Math.random() - 0.5) * shake,
    );
    this.camera.lookAt(this.camLook);

    // Subtle cinematic dash roll tilt damping smoothly back to 0
    const strafeSign =
      (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight') ? 1 : 0) -
      (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft') ? 1 : 0);
    const targetRoll = this.dashTimer > 0 ? (strafeSign !== 0 ? -strafeSign * 0.036 : 0.022) : 0;
    this.cameraRoll += (targetRoll - this.cameraRoll) * (1 - Math.exp(-12 * dt));
    if (Math.abs(this.cameraRoll) > 0.0004) {
      this.camera.rotateZ(this.cameraRoll);
    }
  }

  private emitHudSnapshot(now: number) {
    // Never trigger React HUD state updates on Title Screen or Customization Studio!
    if (this.phase !== 'playing' && this.phase !== 'paused') {
      if (this.hadFloatingDamages) {
        this.hadFloatingDamages = false;
        this.floatingDamages.length = 0;
        this.callbacks.onFloatingDamages([]);
      }
      if (this.hadEnemyBars) {
        this.hadEnemyBars = false;
        this.callbacks.onEnemyBars([]);
      }
      return;
    }

    const vp = getLogicalViewportSize();
    const w = Math.max(1, this.container.clientWidth || vp.width);
    const h = Math.max(1, this.container.clientHeight || vp.height);

    // Project floating combat numbers & callouts when active (~20Hz)
    if (this.floatingDamages.length > 0 && now - this.lastDamageEmit >= 50) {
      this.lastDamageEmit = now;
      const projectedDamages: FloatingDamage[] = [];
      for (let i = this.floatingDamages.length - 1; i >= 0; i--) {
        const fd = this.floatingDamages[i];
        fd.age += 0.085;
        fd.wy += 0.16;
        if (fd.age > 0.95) {
          this.floatingDamages.splice(i, 1);
          continue;
        }
        _proj.set(fd.wx, fd.wy, fd.wz).project(this.camera);
        if (_proj.z >= -1 && _proj.z <= 1) {
          projectedDamages.push({
            id: fd.id,
            screenX: (_proj.x * 0.5 + 0.5) * w,
            screenY: (-_proj.y * 0.5 + 0.5) * h,
            amount: fd.amount,
            isCrit: fd.isCrit,
            isHeal: fd.isHeal,
            isPlayerHit: fd.isPlayerHit,
            label: fd.label,
            age: fd.age,
          });
        }
      }
      this.hadFloatingDamages = projectedDamages.length > 0;
      this.callbacks.onFloatingDamages(projectedDamages);
    } else if (this.floatingDamages.length === 0 && this.hadFloatingDamages) {
      this.hadFloatingDamages = false;
      this.callbacks.onFloatingDamages([]);
    }

    // Project floating 3D HP bars above nearby engaged/damaged enemies (~16Hz)
    const activeEnemies = this.getActiveCombatEnemies();
    if (now - this.lastEnemyBarsEmit >= 65) {
      this.lastEnemyBarsEmit = now;
      const bars: EnemyBarProjection[] = [];
      for (const e of activeEnemies) {
        if (!e.alive || e.archetype === 'boss') continue;
        const d = Math.hypot(e.x - this.px, e.z - this.pz);
        const isLocked = this.lockedEnemyId === e.id;
        if (d > 24 || (e.hp >= e.maxHp && !isLocked && !e.eliteAffix && d > 11)) continue;
        const heightOffset =
          e.archetype === 'colossus'
            ? 4.2
            : e.archetype === 'golem' || e.archetype === 'tidewarden'
              ? 3.5
              : e.archetype === 'sentinel' || e.archetype === 'frostfang'
                ? 2.8
                : 2.0;
        _proj.set(e.x, e.y + heightOffset, e.z).project(this.camera);
        if (_proj.z >= -1 && _proj.z <= 1 && _proj.x >= -1.05 && _proj.x <= 1.05 && _proj.y >= -1.05 && _proj.y <= 1.05) {
          const eliteLabel = e.eliteAffix ? ELITE_AFFIX_DEFINITIONS[e.eliteAffix].label : undefined;
          bars.push({
            id: e.id,
            name: e.customName ?? ENEMY_ARCHETYPES[e.archetype].name,
            hp: Math.round(e.hp),
            maxHp: Math.round(e.maxHp),
            stagger: Math.round(e.stagger),
            maxStagger: Math.round(e.maxStagger),
            screenX: (_proj.x * 0.5 + 0.5) * w,
            screenY: (-_proj.y * 0.5 + 0.5) * h,
            isLocked,
            isStaggered: e.staggerTimer > 0,
            isParryable: e.parryable,
            eliteAffix: e.eliteAffix ?? null,
            eliteLabel,
            primedElement: e.primedElement && e.primedTimer > 0 ? e.primedElement : null,
          });
        }
      }
      if (bars.length > 0 || this.hadEnemyBars) {
        this.hadEnemyBars = bars.length > 0;
        this.callbacks.onEnemyBars(bars);
      }
    }

    if (now - this.lastHudEmit < 140) return;
    this.lastHudEmit = now;

    const zone = getZoneAt(this.px, this.pz);
    const blips: MinimapBlip[] = [
      { x: 0, z: -9, kind: 'landmark', label: 'Spire' },
      { x: ABYSSAL_RIFT_CENTER.x, z: ABYSSAL_RIFT_CENTER.z, kind: 'abyss', label: 'Abyssal Spire' },
      { x: BOSS_ARENA_CENTER.x, z: BOSS_ARENA_CENTER.z, kind: 'boss', label: 'Ignis' },
      { x: SAKURA_BOSS_CENTER.x, z: SAKURA_BOSS_CENTER.z, kind: 'boss', label: 'Alpha' },
      { x: LAKE_BOSS_CENTER.x, z: LAKE_BOSS_CENTER.z, kind: 'boss', label: 'Tide' },
      { x: RUINS_BOSS_CENTER.x, z: RUINS_BOSS_CENTER.z, kind: 'boss', label: 'Colossus' },
      { x: this.worldProps.npcElara.x, z: this.worldProps.npcElara.z, kind: 'npc', label: 'Elara' },
    ];
    for (const wp of this.worldProps.waypoints) {
      blips.push({
        x: wp.x,
        z: wp.z,
        kind: 'waypoint',
        label: wp.name,
        unlocked: this.unlockedWaypoints.has(wp.id),
      });
    }
    for (const c of this.worldProps.chests) {
      if (!c.opened) blips.push({ x: c.x, z: c.z, kind: 'chest' });
    }
    let nearestTarget: EnemyEntity | null = null;
    let nearestDist = 18;
    let nearestBoss: EnemyEntity | null = null;
    let nearestBossDist = 34;

    for (const e of activeEnemies) {
      if (!e.alive) continue;
      const eCfg = ENEMY_ARCHETYPES[e.archetype];
      if (!eCfg.isBoss) {
        blips.push({ x: e.x, z: e.z, kind: 'enemy' });
      }
      const d = Math.hypot(e.x - this.px, e.z - this.pz);
      if (d < nearestDist) {
        nearestDist = d;
        nearestTarget = e;
      }
      if (eCfg.isBoss && d < nearestBossDist) {
        nearestBossDist = d;
        nearestBoss = e;
      }
    }
    const lockedTarget = this.lockedEnemyId
      ? activeEnemies.find((e) => e.id === this.lockedEnemyId && e.alive) || null
      : null;
    const displayTarget = lockedTarget || nearestTarget;

    for (const r of this.remoteRigs.values()) {
      blips.push({ x: r.x, z: r.z, kind: 'ally' });
    }

    const calderaDist = Math.hypot(this.px - BOSS_ARENA_CENTER.x, this.pz - BOSS_ARENA_CENTER.z);
    const activeBoss =
      nearestBoss ?? (!this.abyssTrial.active && calderaDist < 32 ? this.bossEntity : null);
    const bossCfg = activeBoss ? ENEMY_ARCHETYPES[activeBoss.archetype] : ENEMY_ARCHETYPES.boss;
    const bossNear = Boolean(activeBoss);
    const isWorldBoss = Boolean(activeBoss && activeBoss.archetype === 'boss' && !activeBoss.isAbyssTrialMob);
    const syncedRegionalBoss =
      activeBoss && !activeBoss.isAbyssTrialMob
        ? this.bossSyncedState?.regionalBosses?.find((rb) => rb.id === activeBoss.archetype) ?? null
        : null;
    const bossHp = syncedRegionalBoss
      ? syncedRegionalBoss.hp
      : isWorldBoss && this.bossSyncedState
        ? this.bossSyncedState.hp
        : activeBoss
          ? activeBoss.hp
          : 0;
    const bossMaxHp = syncedRegionalBoss
      ? syncedRegionalBoss.maxHp
      : isWorldBoss && this.bossSyncedState
        ? this.bossSyncedState.maxHp
        : activeBoss
          ? activeBoss.maxHp
          : 1;
    const bossAlive = syncedRegionalBoss
      ? syncedRegionalBoss.alive
      : isWorldBoss && this.bossSyncedState
        ? this.bossSyncedState.alive
        : Boolean(activeBoss?.alive);
    const bossPhase: 1 | 2 | 3 = syncedRegionalBoss
      ? syncedRegionalBoss.phase
      : isWorldBoss && this.bossSyncedState
        ? this.bossSyncedState.phase
        : bossHp <= bossMaxHp * 0.3
          ? 3
          : bossHp <= bossMaxHp * 0.55
            ? 2
            : 1;
    const bossRespawnIn = syncedRegionalBoss
      ? syncedRegionalBoss.respawnIn
      : isWorldBoss
        ? this.bossSyncedState
          ? this.bossSyncedState.respawnIn
          : Math.max(0, Math.ceil(activeBoss?.respawnTimer ?? 0))
        : 0;
    const obelisksRemaining = this.cataclysmObelisks.filter((o) => o.alive).length;
    const bossShieldActive = Boolean(
      obelisksRemaining > 0 ||
        (activeBoss?.archetype === 'colossus' && activeBoss.stagger > 0 && activeBoss.staggerTimer <= 0),
    );
    const bossUnparryableWarning = Boolean(activeBoss && activeBoss.windupTimer > 0 && activeBoss.isUnparryableAttack);
    const bossDelayedWarning = Boolean(activeBoss && activeBoss.windupTimer > 0 && activeBoss.delayedSlam && activeBoss.delayHoldTimer > 0);
    const debuffs: ActiveDebuff[] = [];
    if (this.exhaustedTimer > 0) {
      debuffs.push({ id: 'exhausted', label: 'LELAH', remaining: Number(this.exhaustedTimer.toFixed(1)), color: '#ef4444' });
    }
    if (this.burnTimer > 0) {
      debuffs.push({ id: 'burn', label: 'TERBAKAR', remaining: Number(this.burnTimer.toFixed(1)), color: '#f97316' });
    }
    if (this.frostbiteTimer > 0) {
      debuffs.push({ id: 'frostbite', label: 'BEKU', remaining: Number(this.frostbiteTimer.toFixed(1)), color: '#38bdf8' });
    }
    if (this.shockTimer > 0) {
      debuffs.push({ id: 'shock', label: 'SETROM', remaining: Number(this.shockTimer.toFixed(1)), color: '#22d3ee' });
    }
    if (this.gravityTimer > 0) {
      debuffs.push({ id: 'gravity', label: 'GRAVITASI', remaining: Number(this.gravityTimer.toFixed(1)), color: '#a855f7' });
    }

    const quest = evaluateQuestProgress({
      enemiesDefeated: this.enemiesDefeated,
      chestsOpenedCount: (this.profile.chestsOpened || []).length,
      weaponLevel: this.profile.weaponLevel || 1,
      armorLevel: this.profile.armorLevel || 1,
      bossKills: this.profile.bossKills,
    });
    const comboRank: HudSnapshot['comboRank'] =
      this.hitComboCount >= 12
        ? 'S'
        : this.hitComboCount >= 7
          ? 'A'
          : this.hitComboCount >= 4
            ? 'B'
            : this.hitComboCount >= 2
              ? 'C'
              : '';

    const partySlots: ResonatorSlotSummary[] = this.squad.map((m, idx) => ({
      index: idx as 0 | 1 | 2,
      name: m.preset.name,
      classId: m.preset.classId,
      accentColor: m.preset.appearance.auraColor,
      hp: Math.round(idx === this.activeSlotIndex ? this.hp : m.hp),
      maxHp: Math.round(m.maxHp),
      isActive: idx === this.activeSlotIndex,
      swapCooldown: Number(m.swapCooldown.toFixed(1)),
    }));

    const coopResonance = this.getCoopResonanceInfo();

    this.callbacks.onHudUpdate({
      hp: Math.round(this.hp),
      maxHp: Math.round(this.maxHp),
      trailingHp: Math.round(this.trailingHp),
      mp: Math.round(this.mp),
      maxMp: Math.round(this.maxMp),
      stamina: Math.round(this.stamina),
      maxStamina: Math.round(this.maxStamina),
      potions: this.potions,
      comboStep: this.comboStep,
      comboTimer: this.comboTimer,
      hitComboCount: this.hitComboCount,
      comboRank,
      heavyCooldown: Number(this.heavyCooldown.toFixed(1)),
      counterReady: this.counterBoostTimer > 0,
      lockedTargetName: lockedTarget
        ? lockedTarget.customName ?? ENEMY_ARCHETYPES[lockedTarget.archetype].name
        : '',
      cooldowns: [
        Number(this.cooldowns[0].toFixed(1)),
        Number(this.cooldowns[1].toFixed(1)),
        Number(this.cooldowns[2].toFixed(1)),
      ],
      dashCooldown: Number(this.dashCooldown.toFixed(1)),
      dashCharges: this.dashState.charges,
      maxDashCharges: this.dashState.maxCharges,
      aetherGauge: Math.round(this.aetherGauge),
      overdriveTimer: Number(this.overdriveTimer.toFixed(1)),
      forteGauge: Math.round(this.forteGauge),
      concertoGauge: Math.round(this.concertoGauge),
      slowMoActive: this.slowMoTimer > 0,
      slowMoProgress:
        this.slowMoTimer > 0
          ? Number(Math.min(1, this.slowMoTimer / WUWA_SLOWMO_DURATION).toFixed(2))
          : 0,
      equippedEchoId: this.equippedEchoId,
      equippedEchoName: ECHO_DEFINITIONS[this.equippedEchoId].shortName,
      echoCooldown: Number(this.echoCooldown.toFixed(1)),
      activeSlotIndex: this.activeSlotIndex,
      activeClassId: this.getActiveClassId(),
      partySlots,
      isGliding: this.isGliding,
      nearbyInteractLabel: this.nearbyInteractLabel,
      timeOfDay: this.timeOfDay,
      zoneName: this.abyssTrial.active ? 'Abyssal Spire Arena' : zone.name,
      playerX: Math.round(this.px),
      playerZ: Math.round(this.pz),
      playerYaw: this.pyaw,
      enemiesDefeated: this.enemiesDefeated,
      difficulty: this.difficulty,
      potionCooldown: Number(this.potionCooldown.toFixed(1)),
      bossNear,
      bossName: activeBoss?.customName ?? bossCfg.name,
      bossTitle: activeBoss?.customTitle ?? bossCfg.title ?? 'Boss',
      bossHp: Math.round(bossHp),
      bossMaxHp: Math.round(bossMaxHp),
      bossStagger: Math.round(activeBoss?.stagger ?? 0),
      bossMaxStagger: Math.round(activeBoss?.maxStagger ?? 1),
      bossPhase,
      bossAlive,
      bossRespawnIn,
      bossShieldActive,
      aegisShieldActive: this.aegisShieldTimer > 0,
      bossUnparryableWarning,
      bossArenaLocked: Boolean(this.activeBossLock || this.abyssTrial.active),
      bossArenaName: this.abyssTrial.active
        ? `Abyssal Spire — Wave ${this.abyssTrial.wave}/3`
        : this.activeBossLock
          ? BOSS_ARENA_CONFIGS[this.activeBossLock].name
          : '',
      bossDelayedWarning,
      healChannelProgress: this.healChannelTimer > 0 ? Number((1 - this.healChannelTimer / this.healChannelDuration).toFixed(2)) : 0,
      staminaExhausted: this.exhaustedTimer > 0,
      swapLocked: this.swapLockTimer > 0,
      debuffs,
      targetName: displayTarget
        ? displayTarget.customName ?? ENEMY_ARCHETYPES[displayTarget.archetype].name
        : '',
      targetHp: displayTarget ? Math.round(displayTarget.hp) : 0,
      targetMaxHp: displayTarget ? Math.round(displayTarget.maxHp) : 0,
      targetStagger: displayTarget ? Math.round(displayTarget.stagger) : 0,
      targetMaxStagger: displayTarget ? Math.round(displayTarget.maxStagger) : 0,
      targetParryable: displayTarget ? displayTarget.parryable : false,
      minimapBlips: blips,
      activeQuestTitle: quest.title,
      activeQuestProgress: quest.progress,
      activeQuestTarget: quest.target,
      activeQuestStage: quest.stage,
      companionActive: this.companionActive,
      activeElement: CLASS_ELEMENTS[this.getActiveClassId()],
      equippedEchoLevel: this.echoRelics[this.equippedEchoId] ?? 1,
      unlockedWaypoints: Array.from(this.unlockedWaypoints),
      bossObelisksRemaining: obelisksRemaining,
      bossCataclysmTimer: obelisksRemaining > 0 ? Number(this.cataclysmTimer.toFixed(1)) : 0,
      abyssTrial: {
        ...this.abyssTrial,
        remainingSeconds: Number(this.abyssTrial.remainingSeconds.toFixed(1)),
      },
      lastReactionLabel: this.lastReactionTimer > 0 ? this.lastReactionLabel : '',
      zoneDanger: this.abyssTrial.active
        ? `Abyssal Gauntlet · Wave ${this.abyssTrial.wave}/3`
        : zone.danger,
      inSafeZone: isInSafeZone(this.px, this.pz, this.abyssTrial.active),
      fps: Math.min(120, Math.max(15, Math.round(1000 / Math.max(8, this.avgFrameMs)))),
      coopNearbyAllies: coopResonance.nearbyAllies,
      coopAtkBonusPct: coopResonance.atkBonusPct,
    });
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 30);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 4);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 28);
      }
    };
    this.frameId = window.setTimeout(poll, 4);
  }

  private tick = () => {
    if (this.destroyed || this.tabHidden) return;
    this.frameCounter += 1;
    const now = performance.now();
    const rawMs = Math.max(1, now - this.lastTime);
    this.lastTime = now;

    // Smooth delta-time filtering prevents micro-stutter camera/movement jitter
    const clampedDt = Math.min(rawMs * 0.001, 0.045);
    this.smoothedDt = this.smoothedDt * 0.72 + clampedDt * 0.28;
    const dt = this.smoothedDt;

    // Track live frame timing & Auto Adaptive Resolution Guard on struggling GPUs (keeps gameplay at 60 FPS without reloads!)
    this.avgFrameMs = this.avgFrameMs * 0.94 + Math.min(rawMs, 120) * 0.06;
    if (!this.isSoftwareGl && !this.adaptiveDownscaled && this.frameCounter > 45) {
      if (this.isMobile && this.avgFrameMs > 24) {
        this.adaptiveDownscaled = true;
        this.renderer.setPixelRatio(0.78);
        this.renderer.shadowMap.enabled = false;
        this.sunLight.castShadow = false;
      } else if (!this.isMobile && this.avgFrameMs > 34 && this.frameCounter % 60 === 0) {
        this.adaptiveDownscaled = true;
        this.renderer.setPixelRatio(0.82);
        this.renderer.shadowMap.enabled = false;
        this.sunLight.castShadow = false;
      }
    }

    let simDt = dt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      simDt = 0;
    }

    if (!this.contextLost) {
      this.updateSimulation(dt, simDt);
      this.renderer.render(this.scene, this.camera);
      this.emitHudSnapshot(now);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.destroyed = true;
    this.weaponTrails.dispose();
    this.clearCataclysmObelisks();
    this.disposeAbyssTrialEntities();
    this.skillVfx.dispose();
    this.worldProps.disposeWorldExtras();
    this.scene.environment?.dispose();
    this.sunLight.shadow.map?.dispose();
    this.bossBarrierMesh.geometry.dispose();
    this.bossBarrierMat.dispose();
    this.safeZoneRingMesh.geometry.dispose();
    this.safeZoneRingMat.dispose();
    this.safeZoneWallMesh.geometry.dispose();
    this.safeZoneWallMat.dispose();
    if (this.hazardZones.length > 0) {
      this.hazardZones[0].mesh.geometry.dispose();
      for (const hz of this.hazardZones) {
        hz.mat.dispose();
      }
    }
    this.targetReticle.geometry.dispose();
    (this.targetReticle.material as THREE.Material).dispose();
    this.slashRibbonTex.dispose();
    if (this.slashArcs.length > 0) {
      this.slashArcs[0].mesh.geometry.dispose();
      for (const s of this.slashArcs) s.mat.dispose();
    }
    if (this.vfxPillars.length > 0) {
      this.vfxPillars[0].mesh.geometry.dispose();
      for (const p of this.vfxPillars) p.mat.dispose();
    }
    if (this.fallingStrikes.length > 0) {
      this.fallingStrikes[0].mesh.geometry.dispose();
      for (const f of this.fallingStrikes) f.mat.dispose();
    }
    if (this.lootOrbs.length > 0) {
      this.lootOrbs[0].mesh.geometry.dispose();
    }
    this.orbGoldMat.dispose();
    this.orbAetherMat.dispose();
    this.dashBeamMesh.geometry.dispose();
    this.dashBeamMat.dispose();
    if (this.vfxRings.length > 0) {
      this.vfxRings[0].mesh.geometry.dispose();
      for (const r of this.vfxRings) r.mat.dispose();
    }
    if (this.shockWaves.length > 0) {
      this.shockWaves[0].mesh.geometry.dispose();
      for (const sw of this.shockWaves) sw.mat.dispose();
    }
    if (this.projectiles.length > 0) {
      this.projectiles[0].mesh.geometry.dispose();
      for (const pr of this.projectiles) (pr.mesh.material as THREE.Material).dispose();
    }
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.companionRig.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.Material) obj.material.dispose();
    });
    for (const e of this.enemies) {
      if (e.rig.dispose) {
        e.rig.dispose();
      } else {
        e.rig.hitFlashMaterials.forEach((m) => m.dispose());
        (e.rig.telegraphRing.material as THREE.Material).dispose();
      }
    }
    this.glbCharControllers.forEach((c) => c?.dispose());
    this.glbCharControllers = [];
    Object.values(this.customVrmUrls).forEach((url) => {
      if (url) URL.revokeObjectURL(url);
    });
    this.customVrmUrls = {};
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);

    for (const m of this.squad) {
      m.rig.dispose();
    }
    if (this.activeEchoPhantom) {
      this.activeEchoPhantom.dispose();
    }
    for (const r of this.remoteRigs.values()) {
      r.disposed = true;
      r.glbCtrl?.dispose();
      r.rig.dispose();
    }
    this.remoteRigs.clear();
    this.renderer.dispose();
  }
}
