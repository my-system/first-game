import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type {
  CharacterProfile,
  ClassId,
  EchoId,
  EnemyBarProjection,
  FloatingDamage,
  GamePhase,
  GraphicsQuality,
  HudSnapshot,
  MinimapBlip,
  RemotePlayerState,
  ResonatorSlotSummary,
  RunOutcomeSnapshot,
  SkillDefinition,
  TimeOfDay,
  WorldBossSyncState,
} from '../types/game';
import {
  applyVibrationDamage,
  BOSS_ARENA_CENTER,
  buildResonatorSquad,
  chooseEnemyIntent,
  CLASS_DEFINITIONS,
  computeCharacterStats,
  computeDamage,
  computeParryResult,
  ECHO_DEFINITIONS,
  ENEMY_ARCHETYPES,
  evaluateQuestProgress,
  getEquipmentTier,
  getZoneAt,
  groundHeightAt,
  WORLD_PLAYABLE_RADIUS,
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
import { attachGlbCharacterAndWeapon, type GlbCharacterController } from './glbCharacterRig';
import { buildCompanionSpiritRig, buildEnemyRig, type EnemyVisualRig } from './enemyMeshFactory';
import { soundEngine } from './soundEngine';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _proj = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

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
  }) => void;
  onSkillBroadcast: (evt: {
    effectType: string;
    vfxColor: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
  }) => void;
  onBossDamageDealt: (damage: number) => void;
  onGameOver: (outcome: RunOutcomeSnapshot) => void;
  onPauseToggle: () => void;
  onHotkeyOverlay: (overlay: 'customize' | 'guild' | 'coop' | 'chat' | 'forge') => void;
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
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private studioKeyLight!: THREE.PointLight;
  private studioRimLight!: THREE.PointLight;
  private customCameraMode: 'full' | 'closeup' = 'full';
  private timeOfDay: TimeOfDay = 'day';
  private isSoftwareGl: boolean;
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
  private potions = 3;
  private comboStep = 0;
  private comboTimer = 0;
  private hitComboCount = 0;
  private hitComboDecayTimer = 0;
  private attackTimer = 0;
  private attackActiveDone = false;
  private attackBufferTimer = 0;
  private heavyCooldown = 0;
  private dashTimer = 0;
  private dashCooldown = 0;
  private invulnTimer = 0;
  private counterBoostTimer = 0;
  private aetherGauge = 30;
  private overdriveTimer = 0;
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
  private camPos = new THREE.Vector3(0, 5.5, 14);
  private camLook = new THREE.Vector3(0, 2.2, -2);
  private titleAngle = 0.35;
  private customSpinYaw = 0.25;
  private isDraggingCamera = false;
  private pointerButton = -1;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerMovedDist = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Input hub
  private keysHeld = new Set<string>();
  private keysJustPressed = new Set<string>();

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
    this.quality = initialQuality;

    this.scene = new THREE.Scene();
    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.2, 260);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.quality === 'high',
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
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');

    // Anime post-processing pipeline: RenderPass + subtle UnrealBloomPass + OutputPass
    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.22, 0.25, 0.92);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Studio RoomEnvironment PMREM on every device for metallic weapons & crystals
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Warm/cool 3-point outdoor anime lighting rig
    this.hemiLight = new THREE.HemisphereLight('#96ceff', '#4b6b45', 0.96);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff0cf', 1.65);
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

    this.rimLight = new THREE.DirectionalLight('#7dd3fc', 0.65);
    this.rimLight.position.set(-24, 18, -32);
    this.scene.add(this.rimLight);

    // Dedicated soft studio portrait lights (active only inside Customization Studio for AAA character showcase)
    this.studioKeyLight = new THREE.PointLight('#fff4e4', 0, 9, 1.5);
    this.studioKeyLight.visible = false;
    this.scene.add(this.studioKeyLight);
    this.studioRimLight = new THREE.PointLight('#7dd3fc', 0, 9, 1.5);
    this.studioRimLight.visible = false;
    this.scene.add(this.studioRimLight);

    // Build open world & sync any previously opened treasure chests
    this.worldProps = buildAnimeOpenWorld(this.scene, this.renderer);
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
    const slashRibbonTex = createSlashRibbonTexture();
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
        map: slashRibbonTex,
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

    // Pre-allocate 3D falling Meteor / Solar Lance strikes (5 slots for Hero Ultimate + Boss Phase 2 Barrage)
    const fallGeo = new THREE.ConeGeometry(0.65, 3.6, 8);
    fallGeo.rotateX(Math.PI);
    for (let i = 0; i < 5; i++) {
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
    const orbGoldMat = new THREE.MeshBasicMaterial({ color: '#fde047' });
    const orbAetherMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    for (let i = 0; i < 12; i++) {
      const kind: 'aether' | 'gold' = i % 2 === 0 ? 'gold' : 'aether';
      const mesh = new THREE.Mesh(orbGeo, kind === 'gold' ? orbGoldMat : orbAetherMat);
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

  private spawnOpenWorldEnemies() {
    const spawns: { archetype: EnemyArchetypeId; x: number; z: number }[] = [
      // Immediate approachable starter pack just outside eastern plaza border (2s to combat!)
      { archetype: 'slime', x: 14, z: -6 },
      { archetype: 'slime', x: 19, z: -12 },
      // Sakura Whisper Grove (Lv 1–3)
      { archetype: 'slime', x: 28, z: -18 },
      { archetype: 'wolf', x: 35, z: -24 },
      { archetype: 'wolf', x: 40, z: -10 },
      // Danau Cahaya shore
      { archetype: 'slime', x: 26, z: 20 },
      { archetype: 'wolf', x: 22, z: 33 },
      // Azure Crystal Ruins (west/northwest mid-tier)
      { archetype: 'sentinel', x: -25, z: -12 },
      { archetype: 'sentinel', x: -37, z: -24 },
      { archetype: 'golem', x: -42, z: -36 },
      { archetype: 'golem', x: -30, z: 16 },
      { archetype: 'wolf', x: -23, z: -30 },
      // World Boss in Crimson Caldera
      { archetype: 'boss', x: BOSS_ARENA_CENTER.x, z: BOSS_ARENA_CENTER.z },
    ];

    spawns.forEach((s, idx) => {
      const cfg = ENEMY_ARCHETYPES[s.archetype];
      const rig = buildEnemyRig(s.archetype);
      const y = groundHeightAt(s.x, s.z);
      rig.root.position.set(s.x, y, s.z);
      this.scene.add(rig.root);

      const maxStagger =
        s.archetype === 'boss'
          ? 320
          : s.archetype === 'golem'
            ? 150
            : s.archetype === 'wolf'
              ? 95
              : s.archetype === 'sentinel'
                ? 90
                : 60;
      const ent: EnemyEntity = {
        id: `${s.archetype}_${idx}`,
        archetype: s.archetype,
        rig,
        homeX: s.x,
        homeZ: s.z,
        x: s.x,
        y,
        z: s.z,
        vx: 0,
        vz: 0,
        yaw: 0,
        hp: cfg.maxHp,
        maxHp: cfg.maxHp,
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
      };
      this.enemies.push(ent);
      if (s.archetype === 'boss') {
        this.bossEntity = ent;
      }
    });
  }

  public setPhase(phase: GamePhase) {
    this.phase = phase;
    if (phase === 'playing') {
      this.keysHeld.clear();
      this.keysJustPressed.clear();
      this.defeatDelayTimer = -1;
      if (this.hp <= 0) {
        this.respawnPlayerAtSanctuary();
      }
    }
    if (phase === 'customizing') {
      this.keysHeld.clear();
      this.customSpinYaw = 0.12;
      this.studioKeyLight.visible = true;
      this.studioKeyLight.intensity = 0.95;
      this.studioRimLight.visible = true;
      this.studioRimLight.intensity = 1.45;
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
      this.camera.far = 220;
      this.camera.updateProjectionMatrix();
      return;
    }

    if (quality === 'low') {
      this.renderer.setPixelRatio(0.85);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.camera.far = 190;
    } else if (quality === 'medium') {
      // Silky 60 FPS default: DPR 1.0 + crisp contact shadows (no 2nd shadow-map scene pass!)
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.camera.far = 230;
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
      this.camera.far = 300;
    }
    this.camera.updateProjectionMatrix();
  }

  public setInputSuppressed(suppressed: boolean) {
    this.inputSuppressed = suppressed;
    if (suppressed) {
      this.keysHeld.clear();
      this.keysJustPressed.clear();
    }
  }

  private rebuildResonatorSquad(fullRestore = false) {
    const prevSlots = this.squad;
    this.glbCharControllers.forEach((c) => c?.dispose());
    this.glbCharControllers = [];
    const presets = buildResonatorSquad(this.profile.name, this.profile.classId, this.profile.appearance);
    const nextSquad: SquadMemberState[] = presets.map((preset, idx) => {
      const stats = computeCharacterStats(
        preset.classId,
        this.profile.level,
        this.guildLevel,
        this.profile.weaponLevel || 1,
        this.profile.armorLevel || 1,
      );
      const rig = buildAnimeCharacterRig(preset.appearance, preset.classId);
      rig.root.position.set(this.px, this.py, this.pz);
      rig.root.rotation.y = this.pyaw;
      rig.root.visible = idx === this.activeSlotIndex;
      this.scene.add(rig.root);

      if (idx === 0) {
        void attachGlbCharacterAndWeapon(rig.root, rig.bodyGroup, rig.weaponPivot).then((ctrl) => {
          if (this.destroyed || !rig.root.parent) {
            ctrl.dispose();
            return;
          }
          this.glbCharControllers[idx]?.dispose();
          this.glbCharControllers[idx] = ctrl;
        });
      }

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
    const animState =
      this.attackTimer > 0 ? 'attack' : horizSpeed > 0.4 && this.grounded ? 'run' : 'idle';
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
    });
  }

  private getActiveAppearance() {
    return this.squad[this.activeSlotIndex]?.preset.appearance ?? this.profile.appearance;
  }

  public updateProfile(profile: CharacterProfile, guildLevel = 0) {
    const appearanceChanged =
      JSON.stringify(profile.appearance) !== JSON.stringify(this.profile.appearance) ||
      profile.classId !== this.profile.classId ||
      profile.name !== this.profile.name;
    const prevLevel = this.profile.level;
    this.profile = profile;
    this.guildLevel = guildLevel;

    if (appearanceChanged) {
      this.activeSlotIndex = 0;
      this.rebuildResonatorSquad(false);

      this.scene.remove(this.companionRig);
      this.companionRig = buildCompanionSpiritRig(profile.appearance.auraColor);
      this.companionRig.visible = this.companionActive;
      this.scene.add(this.companionRig);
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

  private getPlayerStats() {
    const base = computeCharacterStats(
      this.getActiveClassId(),
      this.profile.level,
      this.guildLevel,
      this.profile.weaponLevel || 1,
      this.profile.armorLevel || 1,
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

  public setTimeOfDay(mode: TimeOfDay) {
    this.timeOfDay = mode;
    this.worldProps.skyMat.map = this.worldProps.skyTextures[mode];
    this.worldProps.skyMat.needsUpdate = true;

    if (mode === 'sunset') {
      this.scene.background = new THREE.Color('#f7b58d');
      this.scene.fog = new THREE.FogExp2('#f4ab86', 0.0056);
      this.sunLight.color.set('#ff9e5e');
      this.sunLight.intensity = 1.55;
      this.hemiLight.color.set('#fda4af');
      this.hemiLight.groundColor.set('#4c3852');
      this.hemiLight.intensity = 0.88;
      this.rimLight.color.set('#fde047');
      this.worldProps.cloudMat.color.set('#ffe4d6');
    } else if (mode === 'night') {
      this.scene.background = new THREE.Color('#13213d');
      this.scene.fog = new THREE.FogExp2('#13213d', 0.0064);
      this.sunLight.color.set('#93c5fd');
      this.sunLight.intensity = 0.95;
      this.hemiLight.color.set('#38bdf8');
      this.hemiLight.groundColor.set('#1e293b');
      this.hemiLight.intensity = 0.72;
      this.rimLight.color.set('#c084fc');
      this.worldProps.cloudMat.color.set('#475569');
    } else {
      this.scene.background = new THREE.Color('#c7e4f8');
      this.scene.fog = new THREE.FogExp2('#c7e4f8', 0.0052);
      this.sunLight.color.set('#fff0cf');
      this.sunLight.intensity = 1.65;
      this.hemiLight.color.set('#96ceff');
      this.hemiLight.groundColor.set('#4b6b45');
      this.hemiLight.intensity = 0.96;
      this.rimLight.color.set('#7dd3fc');
      this.worldProps.cloudMat.color.set('#ffffff');
    }
  }

  public cycleTimeOfDay(): TimeOfDay {
    const next: TimeOfDay = this.timeOfDay === 'day' ? 'sunset' : this.timeOfDay === 'sunset' ? 'night' : 'day';
    this.setTimeOfDay(next);
    return next;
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
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.42);
      soundEngine.playIntroSkill();

      this.autoFaceAndLunge(11.0, 2.2);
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
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const dx = enemy.x - this.px;
        const dz = enemy.z - this.pz;
        const cfg = ENEMY_ARCHETYPES[enemy.archetype];
        if (Math.hypot(dx, dz) <= 6.8 + cfg.radius) {
          const res = computeDamage(stats.atk, cfg.def, 2.65, Math.min(1, stats.critChance + 0.35), Math.random(), Math.random());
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
    this.echoCooldown = def.cooldown;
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

    this.spawnVfxRing(ex, ey + 0.2, ez, def.color, def.radius, 0.56);
    this.spawnVfxPillar(ex, ey, ez, def.color, 2.2, 5.4, 0.48);
    this.spawnParticles(ex, ey + 1.4, ez, def.color, 24, 7.8);
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.34);
    this.pushDamageNumber(this.px, this.py + 2.5, this.pz, 0, true, { label: def.name.toUpperCase() });

    const impactX = this.px + fx * 3.2;
    const impactZ = this.pz + fz * 3.2;
    const stats = this.getPlayerStats();
    let hitAny = false;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - impactX;
      const dz = enemy.z - impactZ;
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      if (Math.hypot(dx, dz) <= def.radius + cfg.radius) {
        const res = computeDamage(stats.atk, cfg.def, def.damageMultiplier, stats.critChance + 0.15, Math.random(), Math.random());
        this.applyDamageToEnemy(enemy, res.damage, res.isCrit, dx, dz, true, true, 'ECHO!', def.staggerDamage);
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
    const reach = wide ? 7.2 : 5.2;
    let parried = false;

    for (const enemy of this.enemies) {
      if (!enemy.alive || !enemy.parryable || enemy.windupTimer <= 0) continue;
      const dx = enemy.x - this.px;
      const dz = enemy.z - this.pz;
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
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
    this.maxHp = stats.maxHp;
    this.maxMp = stats.maxMp;
    for (const member of this.squad) {
      const mStats = computeCharacterStats(
        member.preset.classId,
        this.profile.level,
        this.guildLevel,
        this.profile.weaponLevel || 1,
        this.profile.armorLevel || 1,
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

  public respawnPlayerAtSanctuary() {
    this.px = 0;
    this.pz = 4.5;
    this.py = groundHeightAt(this.px, this.pz);
    this.pvx = 0;
    this.pvy = 0;
    this.pvz = 0;
    this.pyaw = Math.PI;
    this.camYaw = 0;
    this.recomputeStats(true);
    this.potions = 3;
    this.cooldowns = [0, 0, 0];
    this.defeatDelayTimer = -1;
    this.spawnVfxRing(this.px, this.py + 0.1, this.pz, '#38bdf8', 4.0, 0.55);
  }

  public teleportToZone(zone: 'sanctuary' | 'sakura' | 'ruins' | 'caldera') {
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

  // Zero-React-overhead fast path for remote player movement packets
  public updateRemotePlayerTransform(p: RemotePlayerState) {
    const existing = this.remoteRigs.get(p.id);
    if (!existing) return;
    existing.targetX = p.x;
    existing.targetY = p.y;
    existing.targetZ = p.z;
    existing.targetYaw = p.yaw;
    existing.animState = p.animState;
    existing.name = p.name;
    existing.guildTag = p.guildTag;
    existing.level = p.level;
  }

  public syncRemotePlayers(players: RemotePlayerState[]) {
    const activeIds = new Set(players.map((p) => p.id));
    for (const [id, entry] of this.remoteRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remoteRigs.delete(id);
      }
    }

    for (const p of players) {
      const sig = `${p.classId}:${JSON.stringify(p.appearance)}`;
      const existing = this.remoteRigs.get(p.id);
      if (!existing) {
        const rig = buildAnimeCharacterRig(p.appearance, p.classId);
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw;
        this.scene.add(rig.root);
        this.remoteRigs.set(p.id, {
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
          name: p.name,
          guildTag: p.guildTag,
          level: p.level,
        });
      } else {
        if (existing.profileSignature !== sig) {
          this.scene.remove(existing.rig.root);
          existing.rig.dispose();
          existing.rig = buildAnimeCharacterRig(p.appearance, p.classId);
          this.scene.add(existing.rig.root);
          existing.profileSignature = sig;
        }
        existing.targetX = p.x;
        existing.targetY = p.y;
        existing.targetZ = p.z;
        existing.targetYaw = p.yaw;
        existing.animState = p.animState;
        existing.name = p.name;
        existing.guildTag = p.guildTag;
        existing.level = p.level;
      }
    }
  }

  public syncBossFromServer(boss: WorldBossSyncState) {
    this.bossSyncedState = boss;
    if (!this.bossEntity) return;
    this.bossEntity.maxHp = boss.maxHp;
    this.bossEntity.hp = boss.hp;
    if (!boss.alive && this.bossEntity.alive) {
      this.bossEntity.alive = false;
      this.bossEntity.koTimer = 0.65;
      this.bossEntity.rig.telegraphRing.visible = false;
      this.spawnVfxRing(this.bossEntity.x, this.bossEntity.y + 0.2, this.bossEntity.z, '#fbbf24', 11, 0.8);
      this.spawnParticles(this.bossEntity.x, this.bossEntity.y + 3.0, this.bossEntity.z, '#f97316', 28, 10);
      soundEngine.playLevelUp();
    } else if (boss.alive && !this.bossEntity.alive) {
      this.bossEntity.alive = true;
      this.bossEntity.koTimer = 0;
      this.bossEntity.rig.root.visible = true;
      this.bossEntity.rig.body.rotation.set(0, 0, 0);
      this.bossEntity.rig.body.scale.setScalar(1);
    }
  }

  public playRemoteSkillVfx(evt: { effectType: string; vfxColor: string; x: number; y: number; z: number }) {
    this.spawnVfxRing(evt.x, evt.y + 0.15, evt.z, evt.vfxColor, evt.effectType === 'meteor_burst' ? 7.0 : 4.8, 0.55);
    this.spawnParticles(evt.x, evt.y + 1.2, evt.z, evt.vfxColor, 16, 6.0);
  }

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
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
    this.isDraggingCamera = false;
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
    if (this.phase === 'customizing') {
      this.isDraggingCamera = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      return;
    }
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.pointerButton = e.button;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerMovedDist = 0;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.isDraggingCamera = true;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.isDraggingCamera) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.pointerMovedDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);

    if (this.phase === 'customizing') {
      this.customSpinYaw += dx * 0.012;
      return;
    }
    if (this.phase === 'playing' && !this.inputSuppressed) {
      // Only orbit camera after deliberate drag (> 6px on left button, or immediate on right button)
      if (this.pointerButton === 2 || this.pointerMovedDist > 6) {
        this.camYaw -= dx * 0.0065;
        this.camPitch = Math.max(0.14, Math.min(0.85, this.camPitch + dy * 0.005));
      }
    }
  };

  private onPointerUp = () => {
    if (this.phase === 'playing' && !this.inputSuppressed && this.isDraggingCamera) {
      if (this.pointerButton === 0 && this.pointerMovedDist <= 7) {
        // Crisp click-to-attack without jerking the camera!
        this.attackBufferTimer = 0.18;
      } else if (this.pointerButton === 2 && this.pointerMovedDist <= 7) {
        // Quick right-click triggers Heavy Guard-Breaker!
        this.tryHeavyBreaker();
      }
    }
    this.isDraggingCamera = false;
    this.pointerButton = -1;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing' || this.inputSuppressed) return;
    this.camDist = Math.max(5.5, Math.min(16.5, this.camDist + e.deltaY * 0.006));
  };

  private handleResize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.bloomPass?.resolution.set(w, h);
  }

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
    for (let i = 0; i < count; i++) {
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

  private spawnProjectile(params: {
    fromPlayer: boolean;
    x: number;
    y: number;
    z: number;
    dx: number;
    dz: number;
    speed: number;
    damage: number;
    isCrit: boolean;
    color: string;
    radius?: number;
    heavy?: boolean;
  }) {
    const slot = this.projectiles.find((p) => !p.active);
    if (!slot) return;
    const len = Math.hypot(params.dx, params.dz) || 1;
    slot.active = true;
    slot.fromPlayer = params.fromPlayer;
    slot.x = params.x;
    slot.y = params.y;
    slot.z = params.z;
    slot.vx = (params.dx / len) * params.speed;
    slot.vy = 0;
    slot.vz = (params.dz / len) * params.speed;
    slot.damage = params.damage;
    slot.isCrit = params.isCrit;
    slot.heavy = Boolean(params.heavy);
    slot.radius = params.radius ?? 0.65;
    slot.life = 1.6;
    (slot.mesh.material as THREE.MeshBasicMaterial).color.set(params.color);
    slot.mesh.position.set(slot.x, slot.y, slot.z);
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
    slot.mat.color.set(opts.color);
    slot.mat.opacity = 0.92;
    slot.mesh.position.set(this.px, this.py + 1.15, this.pz);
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
    this.overdriveTimer = 10.0;
    this.invulnTimer = Math.max(this.invulnTimer, 1.0);
    this.mp = this.maxMp;
    this.stamina = this.maxStamina;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.45);
    this.applyWeaponTierGlow();
    soundEngine.playOverdrive();

    // Dramatic Awakening Shockwave + Sky Pillar + Stagger nearby foes
    this.spawnVfxRing(this.px, this.py + 0.2, this.pz, '#fde047', 9.0, 0.65);
    this.spawnVfxPillar(this.px, this.py, this.pz, '#fde047', 3.4, 9.5, 0.68);
    this.spawnParticles(this.px, this.py + 1.4, this.pz, '#fde047', 28, 9.5);
    this.pushDamageNumber(this.px, this.py + 2.6, this.pz, 0, true, { label: 'AETHER OVERDRIVE!' });

    const stats = this.getPlayerStats();
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.px;
      const dz = enemy.z - this.pz;
      if (Math.hypot(dx, dz) <= 9.2 + ENEMY_ARCHETYPES[enemy.archetype].radius) {
        const res = computeDamage(stats.atk, ENEMY_ARCHETYPES[enemy.archetype].def, 2.35, 1.0, 0, 0.6);
        this.applyDamageToEnemy(enemy, res.damage, true, dx, dz, true, true, 'OVERDRIVE!');
      }
    }
  }

  private tryInteract() {
    if (this.nearbyChestId) {
      const chest = this.worldProps.chests.find((c) => c.id === this.nearbyChestId && !c.opened);
      if (chest) {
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
    if (this.lockedEnemyId) {
      const locked = this.enemies.find((e) => e.id === this.lockedEnemyId && e.alive);
      if (locked && Math.hypot(locked.x - this.px, locked.z - this.pz) <= Math.max(maxRange, 18)) {
        return locked;
      }
      this.lockedEnemyId = null;
    }
    let best: EnemyEntity | null = null;
    let bestDist = maxRange;
    for (const e of this.enemies) {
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
    const candidates = this.enemies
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

  private usePotion() {
    if (this.potions <= 0 || this.hp >= this.maxHp) return;
    this.potions -= 1;
    const healAmt = Math.round(this.maxHp * 0.45);
    this.hp = Math.min(this.maxHp, this.hp + healAmt);
    soundEngine.playSkill('heal');
    this.spawnVfxRing(this.px, this.py + 0.12, this.pz, '#34d399', 3.4, 0.55);
    this.spawnVfxPillar(this.px, this.py, this.pz, '#34d399', 1.4, 3.6, 0.5);
    this.spawnParticles(this.px, this.py + 1.0, this.pz, '#6ee7b7', 14, 4.2);
    this.pushDamageNumber(this.px, this.py + 2.1, this.pz, healAmt, false, { isHeal: true });
  }

  private tryDash() {
    if (this.dashCooldown > 0 || this.stamina < 22) return;
    this.stamina -= 22;
    this.dashTimer = 0.22;
    this.dashCooldown = 0.95;
    this.invulnTimer = Math.max(this.invulnTimer, 0.32);

    // Check for Perfect Dodge ("Hindaran Sempurna!"): dodging while a nearby enemy is winding up an attack!
    let perfectDodge = false;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if ((e.windupTimer > 0 || e.chargeTimer > 0) && Math.hypot(e.x - this.px, e.z - this.pz) < 10.5) {
        perfectDodge = true;
        break;
      }
    }

    if (perfectDodge) {
      this.counterBoostTimer = 3.5;
      this.slowMoTimer = 0.9;
      this.aetherGauge = Math.min(100, this.aetherGauge + 22);
      this.concertoGauge = Math.min(100, this.concertoGauge + 26);
      this.forteGauge = Math.min(100, this.forteGauge + 24);
      this.mp = Math.min(this.maxMp, this.mp + 25);
      this.stamina = Math.min(this.maxStamina, this.stamina + 30);
      this.invulnTimer = 0.72;
      soundEngine.playSlowMoDodge();
      this.spawnVfxRing(this.px, this.py + 0.18, this.pz, '#38bdf8', 5.6, 0.52);
      this.spawnVfxPillar(this.px, this.py, this.pz, '#38bdf8', 1.8, 4.4, 0.46);
      this.spawnParticles(this.px, this.py + 1.0, this.pz, '#7dd3fc', 20, 6.8);
      this.pushDamageNumber(this.px, this.py + 2.4, this.pz, 0, true, { label: 'DODGE SLOW-MO!' });
    } else {
      soundEngine.playSkill('dash');
      this.spawnParticles(this.px, this.py + 0.9, this.pz, this.getActiveAppearance().auraColor, 10, 4.5);
    }
  }

  private tryHeavyBreaker() {
    const forteReady = this.forteGauge >= 100;
    if (!forteReady && (this.heavyCooldown > 0 || this.stamina < 22)) return;
    const cls = CLASS_DEFINITIONS[this.getActiveClassId()];
    const stats = this.getPlayerStats();
    if (forteReady) {
      this.forteGauge = 0;
      this.heavyCooldown = 1.0;
    } else {
      this.stamina -= 22;
      this.heavyCooldown = 1.8;
    }
    this.attackTimer = 0.32;
    this.attackActiveDone = true;
    this.heroSpinTimer = 0.28;

    const target = this.autoFaceAndLunge(cls.isRanged ? cls.attackRange : 9.5, cls.isRanged ? 0 : forteReady ? 2.4 : 1.7);
    const fx = Math.sin(this.pyaw);
    const fz = Math.cos(this.pyaw);
    const counterActive = this.counterBoostTimer > 0;
    if (counterActive) this.counterBoostTimer = 0;

    // Check Golden Ring Parry on Heavy / Forte swing!
    this.tryParryNearbyEnemy(forteReady);

    if (forteReady) {
      soundEngine.playForteBurst();
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.44);
      this.pushDamageNumber(this.px, this.py + 2.5, this.pz, 0, true, { label: 'FORTE CIRCUIT BURST!' });
    } else {
      soundEngine.playSkill('burst');
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.28);
    }

    const dmgScale = (forteReady ? 3.1 : 1.75) * (counterActive ? 1.55 : 1);
    const vibDamage = forteReady ? 78 : 34;

    if (cls.isRanged) {
      const aimX = target ? target.x - this.px : fx;
      const aimZ = target ? target.z - this.pz : fz;
      const dmg = computeDamage(
        stats.atk,
        4,
        dmgScale,
        counterActive || forteReady ? 1.0 : stats.critChance + 0.2,
        Math.random(),
        Math.random(),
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
        color: forteReady ? '#38bdf8' : '#fde047',
        radius: forteReady ? 1.35 : 0.9,
      });
      this.spawnVfxRing(this.px, this.py + 0.16, this.pz, forteReady ? '#38bdf8' : '#fde047', forteReady ? 5.2 : 3.4, 0.42);
      return;
    }

    // Melee Heavy / Forte Circuit Cleave + Stagger Shockwave Pillar!
    const impactX = this.px + fx * 1.5;
    const impactZ = this.pz + fz * 1.5;
    const impactY = groundHeightAt(impactX, impactZ);
    const fxColor = forteReady ? this.getActiveAppearance().auraColor : '#fbbf24';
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
    if (forteReady) {
      this.spawnSlashArc({
        color: fxColor,
        yaw: this.pyaw + Math.PI,
        sweepDir: -1,
        tiltX: -0.22,
        tiltZ: -0.16,
        scale: 1.7,
        duration: 0.24,
      });
    }
    this.spawnParticles(impactX, impactY + 1.0, impactZ, '#fde047', forteReady ? 26 : 18, 7.6);

    const aoeRadius = forteReady ? 5.8 : 3.8;
    let hitAny = false;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - impactX;
      const dz = enemy.z - impactZ;
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      if (Math.hypot(dx, dz) <= aoeRadius + cfg.radius) {
        const res = computeDamage(
          stats.atk,
          cfg.def,
          dmgScale,
          counterActive || forteReady ? 1.0 : stats.critChance + 0.2,
          Math.random(),
          Math.random(),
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
    this.attackActiveDone = true;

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
    });

    if (skill.effectType === 'heal_aura') {
      const healAmt = Math.round(this.maxHp * 0.38);
      this.hp = Math.min(this.maxHp, this.hp + healAmt);
      this.mp = Math.min(this.maxMp, this.mp + 15);
      soundEngine.playSkill('heal');
      this.spawnVfxRing(this.px, this.py + 0.15, this.pz, skill.vfxColor, skill.radius, 0.65);
      this.spawnVfxPillar(this.px, this.py, this.pz, skill.vfxColor, 2.4, 5.2, 0.6);
      this.spawnParticles(this.px, this.py + 1.1, this.pz, skill.vfxColor, 18, 5.0);
      this.pushDamageNumber(this.px, this.py + 2.2, this.pz, healAmt, false, { isHeal: true });
      return;
    }

    const startX = this.px;
    const startY = this.py;
    const startZ = this.pz;

    if (skill.effectType === 'dash_strike') {
      this.px += fx * 5.8;
      this.pz += fz * 5.8;
      this.clampPlayerBounds();
      this.py = groundHeightAt(this.px, this.pz);
      this.invulnTimer = Math.max(this.invulnTimer, 0.35);
      this.spawnDashBeam(startX, startY, startZ, this.px, this.py, this.pz, skill.vfxColor);
      soundEngine.playSkill('dash');
    } else {
      soundEngine.playSkill('burst');
    }

    const isSkyDrop = skill.effectType === 'meteor_burst' || skill.effectType === 'lance_drop';
    const centerX = isSkyDrop ? (target ? target.x : this.px + fx * 4.5) : this.px;
    const centerZ = isSkyDrop ? (target ? target.z : this.pz + fz * 4.5) : this.pz;
    const centerY = groundHeightAt(centerX, centerZ);

    if (isSkyDrop) {
      // Actual 3D falling Meteor / Solar Lance dropping from sky + impact explosion!
      this.spawnFallingStrike(centerX, centerY, centerZ, skill.vfxColor, skill.radius);
      this.spawnVfxRing(centerX, centerY + 0.14, centerZ, skill.vfxColor, skill.radius * 0.85, 0.35);
    } else {
      // Rising 3D vortex energy pillar + twin spinning anime slash arcs!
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
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dist = Math.hypot(enemy.x - centerX, enemy.z - centerZ);
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      if (dist <= skill.radius + cfg.radius) {
        const res = computeDamage(
          stats.atk,
          cfg.def,
          skill.damageMultiplier * (counterActive ? 1.55 : 1),
          counterActive ? 1.0 : stats.critChance + (slot === 3 ? 0.18 : 0.05),
          Math.random(),
          Math.random(),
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
    if (hitCount > 0) {
      this.hitstopTimer = Math.max(this.hitstopTimer, slot === 3 ? 0.025 : 0.015);
    }
  }

  private performBasicAttack() {
    const cls = CLASS_DEFINITIONS[this.getActiveClassId()];
    const activeApp = this.getActiveAppearance();
    const stats = this.getPlayerStats();
    this.comboStep = (this.comboStep % 3) + 1;
    this.comboTimer = 1.35;
    this.attackTimer = this.comboStep === 3 ? 0.32 : 0.22;
    this.attackActiveDone = false;
    if (this.comboStep === 3) {
      this.heroSpinTimer = 0.26;
    }
    soundEngine.playSwing(this.comboStep === 3);

    // Smart auto-facing & melee gap-closer lunge so attacks feel crisp and never whiff!
    const target = this.autoFaceAndLunge(cls.isRanged ? cls.attackRange : 8.5, cls.isRanged ? 0 : this.comboStep === 3 ? 1.35 : 0.85);
    // Wuthering Waves Golden Ring Parry check on melee/ranged attack start!
    this.tryParryNearbyEnemy(false);

    const fx = Math.sin(this.pyaw);
    const fz = Math.cos(this.pyaw);
    const counterActive = this.counterBoostTimer > 0;
    if (counterActive) this.counterBoostTimer = 0;

    if (cls.isRanged) {
      const aimX = target ? target.x - this.px : fx;
      const aimZ = target ? target.z - this.pz : fz;
      const mult = (this.comboStep === 3 ? 1.48 : this.comboStep === 2 ? 1.12 : 1.0) * (counterActive ? 1.6 : 1);
      const dmg = computeDamage(
        stats.atk,
        6,
        mult,
        counterActive ? 1.0 : stats.critChance,
        Math.random(),
        Math.random(),
      );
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
        heavy: this.comboStep === 3,
        color: counterActive ? '#fde047' : activeApp.auraColor,
      });
      this.attackActiveDone = true;
      return;
    }

    // Distinct 3-hit sweeping Wuthering Waves crescent ribbon choreography!
    const slashColor = counterActive ? '#fde047' : this.comboStep === 3 ? '#f8fafc' : activeApp.auraColor;
    if (this.comboStep === 1) {
      this.spawnSlashArc({ color: slashColor, yaw: this.pyaw, sweepDir: 1, tiltX: 0.36, tiltZ: 0.25, scale: 1.12, duration: 0.2 });
    } else if (this.comboStep === 2) {
      this.spawnSlashArc({ color: slashColor, yaw: this.pyaw, sweepDir: -1, tiltX: -0.36, tiltZ: -0.25, scale: 1.22, duration: 0.2 });
    } else {
      // Finisher: twin crossed 360° cyclone ribbons + ground shockwave!
      this.spawnSlashArc({ color: activeApp.auraColor, yaw: this.pyaw, sweepDir: 1, tiltX: 0.16, tiltZ: 0.2, scale: 1.52, duration: 0.25 });
      this.spawnSlashArc({ color: '#fde047', yaw: this.pyaw + Math.PI, sweepDir: 1, tiltX: -0.16, tiltZ: -0.2, scale: 1.38, duration: 0.23 });
      this.spawnVfxRing(this.px, this.py + 0.14, this.pz, activeApp.auraColor, 3.8, 0.35);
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

    const mult = (this.comboStep === 3 ? 1.55 : this.comboStep === 2 ? 1.15 : 0.98) * (counterHit ? 1.65 : 1);

    let anyHit = false;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      const dx = enemy.x - this.px;
      const dz = enemy.z - this.pz;
      const dist = Math.hypot(dx, dz);
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];
      const reach = (this.comboStep === 3 ? cls.attackRange + 0.9 : cls.attackRange + 0.35) + cfg.radius;
      if (dist > reach) continue;

      // Combo 3 is a 360° cyclone finisher; hits 1 & 2 have generous anime forward arc
      if (this.comboStep !== 3) {
        const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
        if (dot < Math.cos(cls.attackArc + 0.25) && dist > 2.2) continue;
      }

      const res = computeDamage(
        stats.atk,
        cfg.def,
        mult,
        counterHit ? 1.0 : stats.critChance,
        Math.random(),
        Math.random(),
      );
      this.applyDamageToEnemy(
        enemy,
        res.damage,
        res.isCrit || counterHit,
        dx,
        dz,
        this.comboStep === 3,
        this.comboStep === 3,
        counterHit ? 'COUNTER!' : undefined,
      );
      anyHit = true;
    }

    if (anyHit) {
      // Crisp micro-hitstop only on Combo 3 finisher so framerate never feels stuttery
      if (this.comboStep === 3) {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.02);
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.2);
      }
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
  ) {
    if (!enemy.alive) return;
    enemy.hitFlashTimer = 0.085;
    soundEngine.playHit(isCrit || heavy);

    // Immobilized / Staggered enemies take +50% Resonance Weakness damage!
    const finalDamage = enemy.staggerTimer > 0 ? Math.round(damage * 1.5) : damage;

    // Increment anime Hit Combo Counter, Overdrive, Forte Circuit & Concerto Energy!
    this.hitComboCount += 1;
    this.hitComboDecayTimer = 3.8;
    if (this.overdriveTimer <= 0) {
      this.aetherGauge = Math.min(100, this.aetherGauge + (heavy || isCrit ? 10 : 6));
    }
    this.forteGauge = Math.min(100, this.forteGauge + (heavy ? 18 : 11));
    this.concertoGauge = Math.min(100, this.concertoGauge + (heavy ? 14 : 8));
    this.mp = Math.min(this.maxMp, this.mp + (heavy ? 5 : 2.5));

    // Wuthering Waves Vibration Strength (White Stagger Bar) break logic!
    let staggerLabel = customLabel;
    const vibAmt = vibrationDmg ?? (heavy ? 24 : 9);
    if (enemy.staggerTimer <= 0 && enemy.stagger > 0) {
      const vibRes = applyVibrationDamage(enemy.stagger, enemy.maxStagger, vibAmt);
      enemy.stagger = vibRes.nextStagger;
      if (vibRes.broken) {
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.chargeTimer = 0;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
        enemy.rig.body.scale.setScalar(1);
        enemy.staggerTimer = enemy.archetype === 'boss' ? 4.2 : 3.6;
        staggerLabel = 'VIBRATION BREAK!';
        soundEngine.playForteBurst();
        this.spawnVfxRing(enemy.x, enemy.y + 0.2, enemy.z, '#ffffff', enemy.archetype === 'boss' ? 7.5 : 4.2, 0.5);
      } else if (canStagger && enemy.archetype !== 'boss' && enemy.windupTimer > 0) {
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
    const kb = enemy.archetype === 'boss' ? 0.5 : heavy ? 7.8 : 4.0;
    enemy.vx += (dirX / len) * kb;
    enemy.vz += (dirZ / len) * kb;

    this.spawnParticles(
      enemy.x,
      enemy.y + (enemy.archetype === 'boss' ? 2.5 : 1.0),
      enemy.z,
      isCrit ? '#fbbf24' : this.getActiveAppearance().auraColor,
      isCrit || heavy ? 12 : 6,
      isCrit ? 6.2 : 4.4,
    );
    this.pushDamageNumber(
      enemy.x,
      enemy.y + (enemy.archetype === 'boss' ? 4.4 : 1.9),
      enemy.z,
      finalDamage,
      isCrit,
      staggerLabel ? { label: staggerLabel } : undefined,
    );

    if (enemy.archetype === 'boss') {
      this.totalBossDamage += finalDamage;
      this.callbacks.onBossDamageDealt(finalDamage);
      enemy.hp = Math.max(0, enemy.hp - finalDamage);
      if (enemy.hp <= 0) {
        this.handleEnemyKilled(enemy);
      }
      return;
    }

    enemy.hp = Math.max(0, enemy.hp - finalDamage);
    if (enemy.hp <= 0) {
      this.handleEnemyKilled(enemy);
    }
  }

  private handleEnemyKilled(enemy: EnemyEntity) {
    if (!enemy.alive) return;
    enemy.alive = false;
    enemy.koTimer = 0.45;
    enemy.respawnTimer = enemy.archetype === 'boss' ? 25 : 14;
    enemy.rig.telegraphRing.visible = false;
    enemy.rig.parryRing.visible = false;
    enemy.parryable = false;
    enemy.windupTimer = 0;

    // Absorb monster's Tacet Echo when defeating Wolf, Sentinel, Golem, or Boss!
    if (enemy.archetype === 'wolf' || enemy.archetype === 'sentinel' || enemy.archetype === 'golem' || enemy.archetype === 'boss') {
      if (this.equippedEchoId !== enemy.archetype) {
        this.equippedEchoId = enemy.archetype;
        this.echoCooldown = 0;
        this.pushDamageNumber(enemy.x, enemy.y + 2.6, enemy.z, 0, true, {
          label: `ECHO DISERAP: ${ECHO_DEFINITIONS[enemy.archetype].shortName.toUpperCase()}!`,
        });
      }
    }

    const cfg = ENEMY_ARCHETYPES[enemy.archetype];
    this.enemiesDefeated += 1;
    this.goldEarnedSession += cfg.goldReward;

    // Chance to refill potion on kill
    if (this.potions < 5 && (enemy.archetype === 'boss' || this.enemiesDefeated % 3 === 0)) {
      this.potions += 1;
    }

    const stats = this.getPlayerStats();
    const boostedXp = Math.round(cfg.xpReward * (1 + stats.expBonusPct / 100));

    this.spawnParticles(enemy.x, enemy.y + 1.0, enemy.z, '#fbbf24', 18, 6.2);
    this.spawnLootOrbs(enemy.x, enemy.y, enemy.z, enemy.archetype === 'boss' ? 6 : 3);
    this.callbacks.onProgressionEvent({
      xpGain: boostedXp,
      goldGain: cfg.goldReward,
      bossKill: enemy.archetype === 'boss',
      guildExp: enemy.archetype === 'boss' ? 180 : 35,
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

  private hurtPlayer(rawDamage: number) {
    if (this.invulnTimer > 0 || this.hp <= 0 || this.phase !== 'playing') return;
    const stats = this.getPlayerStats();
    const res = computeDamage(rawDamage, stats.def, 1.0, 0, 1, 0.5);
    this.hp = Math.max(0, this.hp - res.damage);
    this.invulnTimer = 0.55;
    this.playerHitFlash = 0.12;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.45);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
    soundEngine.playPlayerHurt();
    this.spawnParticles(this.px, this.py + 1.1, this.pz, '#ef4444', 14, 5.2);
    this.pushDamageNumber(this.px, this.py + 2.1, this.pz, res.damage, false, { isPlayerHit: true });

    if (this.hp <= 0) {
      this.defeatDelayTimer = 0.55;
    }
  }

  private clampPlayerBounds() {
    const dist = Math.hypot(this.px, this.pz);
    if (dist > WORLD_PLAYABLE_RADIUS) {
      const s = WORLD_PLAYABLE_RADIUS / dist;
      this.px *= s;
      this.pz *= s;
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

    // Update ambient petals & clouds every 2nd frame (~30Hz smooth drift, cuts GPU instanceMatrix uploads in half)
    const ambientTick = this.frameCounter % 2 === 0;
    const ambientDt = dt * 2;
    if (ambientTick) {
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
        if (c.x > 160) c.x = -160;
        _dummy.position.set(c.x, c.y, c.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(c.sx, c.sy, c.sz);
        _dummy.updateMatrix();
        this.worldProps.cloudsMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.worldProps.cloudsMesh.instanceMatrix.needsUpdate = true;
    }

    // Animate particles & VFX rings in real dt
    this.updateParticlesAndVfx(dt);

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
      this.playerRig.root.rotation.y = this.customSpinYaw;
      this.animateIdleRig(this.playerRig, elapsed);
      this.updateActiveGlbCharacter(dt, elapsed, true);
      // Position studio 45-deg Rembrandt warm key & cool back rim light around character
      this.studioKeyLight.position.set(this.px - 1.65, this.py + 2.25, this.pz + 1.15);
      this.studioRimLight.position.set(this.px + 1.45, this.py + 1.98, this.pz - 1.45);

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
    this.dashCooldown = Math.max(0, this.dashCooldown - simDt);
    this.invulnTimer = Math.max(0, this.invulnTimer - simDt);
    if (this.counterBoostTimer > 0) {
      this.counterBoostTimer = Math.max(0, this.counterBoostTimer - simDt);
    }
    if (this.overdriveTimer > 0) {
      this.overdriveTimer = Math.max(0, this.overdriveTimer - simDt);
      if (this.overdriveTimer === 0) {
        this.applyWeaponTierGlow();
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

    // Passive MP & Stamina regeneration (boosted during Aether Overdrive; HP regen in Sanctuary Plaza)
    const regenBoost = this.overdriveTimer > 0 ? 1.85 : 1.0;
    this.mp = Math.min(this.maxMp, this.mp + 8.5 * regenBoost * simDt);
    if (!this.isGliding) {
      this.stamina = Math.min(this.maxStamina, this.stamina + 26 * regenBoost * simDt);
    }
    if (Math.hypot(this.px, this.pz) < 18 && this.hp > 0) {
      this.hp = Math.min(this.maxHp, this.hp + 12 * simDt);
    }

    // Proximity scan for Interactive Treasure Chests & NPC Master Elara
    this.nearbyChestId = null;
    this.nearElara = false;
    this.nearbyInteractLabel = '';
    for (const c of this.worldProps.chests) {
      if (!c.opened && Math.hypot(c.x - this.px, c.z - this.pz) < 3.9) {
        this.nearbyChestId = c.id;
        this.nearbyInteractLabel = `[E] Buka ${c.label}`;
        break;
      }
    }
    if (!this.nearbyChestId && Math.hypot(this.worldProps.npcElara.x - this.px, this.worldProps.npcElara.z - this.pz) < 4.4) {
      this.nearElara = true;
      this.nearbyInteractLabel = '[E] Master Elara · Bengkel Tempa & Misi';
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
      if (!this.attackActiveDone && this.attackTimer <= 0.14) {
        this.attackActiveDone = true;
        this.resolveMeleeHitFrame();
      }
    }

    // Keyboard camera yaw rotate (E when not interacting, or [ / ])
    if (!this.inputSuppressed) {
      if (this.keysHeld.has('BracketLeft')) this.camYaw += 2.1 * dt;
      if (this.keysHeld.has('BracketRight') || (this.keysHeld.has('KeyE') && !this.nearbyInteractLabel)) {
        this.camYaw -= 2.1 * dt;
      }
    }

    // Movement vector relative to camera yaw
    let inputX = 0;
    let inputZ = 0;
    if (!this.inputSuppressed) {
      if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) inputZ -= 1;
      if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) inputZ += 1;
      if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) inputX -= 1;
      if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) inputX += 1;
    }

    const stats = this.getPlayerStats();
    const moveLen = Math.hypot(inputX, inputZ);
    const isMoving = moveLen > 0.05;

    if (this.dashTimer > 0) {
      this.dashTimer -= simDt;
      const dashSpd = stats.moveSpeed * 2.4;
      this.pvx = Math.sin(this.pyaw) * dashSpd;
      this.pvz = Math.cos(this.pyaw) * dashSpd;
    } else if (isMoving) {
      const nx = inputX / moveLen;
      const nz = inputZ / moveLen;
      const cosY = Math.cos(this.camYaw);
      const sinY = Math.sin(this.camYaw);
      const worldDirX = nx * cosY + nz * sinY;
      const worldDirZ = -nx * sinY + nz * cosY;

      const speedMult = this.attackTimer > 0 ? 0.45 : this.isGliding ? 1.28 : 1.0;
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
      }
    }

    // Deploy luminous 3D Aether Wings when holding Space near jump apex or while descending
    const wantsGlide = !this.grounded && this.pvy < 2.5 && this.keysHeld.has('Space') && this.stamina > 2 && this.attackTimer <= 0;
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
      this.py = groundY;
      this.pvy = 0;
      this.grounded = true;
      this.isGliding = false;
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
    this.playerRig.bodyGroup.scale.set(
      this.profile.appearance.buildScale * this.squashX,
      this.profile.appearance.heightScale * this.squashY,
      this.profile.appearance.buildScale * this.squashX,
    );
    this.playerRig.gliderWings.visible = this.isGliding;
    if (this.isGliding) {
      this.playerRig.gliderWings.rotation.x = Math.sin(elapsed * 9) * 0.08;
    }
    const poweredUp = this.counterBoostTimer > 0 || this.overdriveTimer > 0;
    this.playerRig.auraRing.rotation.z += dt * (poweredUp ? 4.8 : 0.9);
    this.playerRig.auraRing.scale.setScalar(this.overdriveTimer > 0 ? 1.32 + Math.sin(elapsed * 10) * 0.08 : 1.0);
    (this.playerRig.auraRing.material as THREE.MeshBasicMaterial).color.set(
      poweredUp ? '#fde047' : this.profile.appearance.auraColor,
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
        for (const e of this.enemies) {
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
            color: this.profile.appearance.auraColor,
          });
        }
      }
    }

    // Update enemies (slowed to 0.24x during Witch-Time Perfect Dodge!), projectiles, and camera
    const enemySimDt = this.slowMoTimer > 0 ? simDt * 0.24 : simDt;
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
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    for (const [id, entry] of this.remoteRigs.entries()) {
      entry.x += (entry.targetX - entry.x) * damp;
      entry.y += (entry.targetY - entry.y) * damp;
      entry.z += (entry.targetZ - entry.z) * damp;
      let dYaw = entry.targetYaw - entry.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      entry.yaw += dYaw * damp;

      entry.rig.root.position.set(entry.x, entry.y, entry.z);
      entry.rig.root.rotation.y = entry.yaw;
      if (entry.animState === 'run') {
        const swing = Math.sin(elapsed * 11) * 0.6;
        entry.rig.leftLeg.rotation.x = swing;
        entry.rig.rightLeg.rotation.x = -swing;
      } else {
        this.animateIdleRig(entry.rig, elapsed);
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
    // Attack token pool: max 3 concurrent attackers so combat stays fair & readable
    let activeAttackers = 0;
    for (const e of this.enemies) {
      if (e.alive && (e.windupTimer > 0 || e.chargeTimer > 0)) {
        activeAttackers += 1;
      }
    }

    for (const enemy of this.enemies) {
      const cfg = ENEMY_ARCHETYPES[enemy.archetype];

      // Hit flash recovery in real dt
      if (enemy.hitFlashTimer > 0) {
        enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
        const on = enemy.hitFlashTimer > 0;
        for (const m of enemy.rig.hitFlashMaterials) {
          m.emissive.setHex(on ? 0xffffff : 0x000000);
          m.emissiveIntensity = on ? 0.9 : 0;
        }
      }

      // KO topple/dissolve transition & respawn
      if (!enemy.alive) {
        if (enemy.koTimer > 0) {
          enemy.koTimer = Math.max(0, enemy.koTimer - dt);
          const t = 1 - enemy.koTimer / 0.45;
          enemy.rig.body.rotation.z = t * 1.4;
          enemy.rig.body.scale.setScalar(Math.max(0.05, 1 - t * 0.85));
          if (enemy.koTimer === 0) {
            enemy.rig.root.visible = false;
          }
        } else if (enemy.archetype !== 'boss') {
          enemy.respawnTimer -= simDt;
          if (enemy.respawnTimer <= 0) {
            enemy.alive = true;
            enemy.hp = enemy.maxHp;
            enemy.stagger = enemy.maxStagger;
            enemy.parryable = false;
            enemy.x = enemy.homeX;
            enemy.z = enemy.homeZ;
            enemy.y = groundHeightAt(enemy.x, enemy.z);
            enemy.rig.root.visible = true;
            enemy.rig.body.rotation.set(0, 0, 0);
            enemy.rig.body.scale.setScalar(1);
          }
        }
        continue;
      }

      const dx = this.px - enemy.x;
      const dz = this.pz - enemy.z;
      const dist = Math.hypot(dx, dz) || 0.001;

      // Skip far-away enemy animations & AI ticks beyond 68 units when idle
      if (dist > 68 && enemy.archetype !== 'boss' && enemy.windupTimer <= 0 && enemy.chargeTimer <= 0) {
        continue;
      }

      // Wing/orb ambient motion (only for nearby enemies)
      if (enemy.archetype === 'sentinel') {
        enemy.rig.wingsOrOrbs.forEach((o, i) => {
          o.rotation.y += dt * (i === 0 ? 1.5 : -2.2);
          o.rotation.x += dt * 0.8;
        });
      } else if (enemy.archetype === 'boss') {
        enemy.rig.wingsOrOrbs.forEach((w, i) => {
          w.rotation.y = (i === 0 ? -1 : 1) * (0.2 + Math.sin(elapsed * 3.1) * 0.28);
        });
      }

      enemy.cooldownTimer = Math.max(0, enemy.cooldownTimer - simDt);

      // Apply knockback velocity decay
      enemy.x += enemy.vx * simDt;
      enemy.z += enemy.vz * simDt;
      const kbDecay = Math.exp(-9 * simDt);
      enemy.vx *= kbDecay;
      enemy.vz *= kbDecay;

      const distHome = Math.hypot(enemy.x - enemy.homeX, enemy.z - enemy.homeZ);

      // Immobilized / Vibration Broken state recovers full stagger bar once timer finishes
      if (enemy.staggerTimer > 0) {
        enemy.staggerTimer = Math.max(0, enemy.staggerTimer - simDt);
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.chargeTimer = 0;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
        enemy.rig.body.rotation.z = enemy.staggerTimer > 0 ? Math.sin(elapsed * 26) * 0.2 : 0;
        if (enemy.staggerTimer === 0 && enemy.stagger <= 0) {
          enemy.stagger = enemy.maxStagger;
        }
      } else if (distHome > 34 && enemy.archetype !== 'boss') {
        enemy.rig.body.rotation.z = 0;
        const hx = enemy.homeX - enemy.x;
        const hz = enemy.homeZ - enemy.z;
        const hLen = Math.hypot(hx, hz) || 1;
        enemy.x += (hx / hLen) * cfg.speed * simDt;
        enemy.z += (hz / hLen) * cfg.speed * simDt;
        enemy.yaw = Math.atan2(hx, hz);
        enemy.windupTimer = 0;
        enemy.parryable = false;
        enemy.rig.telegraphRing.visible = false;
        enemy.rig.parryRing.visible = false;
      } else if (enemy.chargeTimer > 0) {
        enemy.rig.body.rotation.z = 0;
        enemy.rig.parryRing.visible = false;
        enemy.parryable = false;
        // Active LOS Golem charge
        enemy.chargeTimer -= simDt;
        enemy.x += enemy.chargeDirX * cfg.speed * 3.1 * simDt;
        enemy.z += enemy.chargeDirZ * cfg.speed * 3.1 * simDt;
        if (Math.hypot(this.px - enemy.x, this.pz - enemy.z) < cfg.radius + 0.9) {
          this.hurtPlayer(cfg.atk);
          enemy.chargeTimer = 0;
        }
      } else if (enemy.windupTimer > 0) {
        // Visible & audible attack telegraph + Golden Ring Parry Window!
        enemy.windupTimer -= simDt;
        enemy.rig.telegraphRing.visible = true;
        const progress = 1 - Math.max(0, enemy.windupTimer / cfg.windupDuration);
        enemy.rig.telegraphRing.scale.setScalar(0.55 + progress * 0.55);
        enemy.rig.body.scale.set(1 + progress * 0.14, 1 - progress * 0.14, 1 + progress * 0.14);

        const canBeParried = cfg.policy !== 'ranged_kite' && progress >= 0.22;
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
          enemy.rig.body.scale.setScalar(1);
          enemy.cooldownTimer = cfg.attackCooldown;
          enemy.attackLocked = false;

          if (cfg.policy === 'ranged_kite') {
            this.spawnProjectile({
              fromPlayer: false,
              x: enemy.x,
              y: enemy.y + 1.5,
              z: enemy.z,
              dx,
              dz,
              speed: 14.5,
              damage: cfg.atk,
              isCrit: false,
              color: '#c084fc',
              radius: 0.55,
            });
          } else if (cfg.policy === 'los_charger') {
            enemy.chargeTimer = 0.55;
            enemy.chargeDirX = dx / dist;
            enemy.chargeDirZ = dz / dist;
          } else if (cfg.policy === 'world_boss') {
            this.bossAttackCounter += 1;
            const inPhase2 = this.bossEntity.hp <= this.bossEntity.maxHp * 0.5;
            if (inPhase2 && this.bossAttackCounter % 2 === 0) {
              // Phase 2 Meteor Rain Barrage: 3 telegraphed fire meteors around the hero!
              soundEngine.playSkill('burst');
              for (let m = 0; m < 3; m++) {
                const ang = (m / 3) * Math.PI * 2 + Math.random() * 0.6;
                const spread = m === 0 ? 0.6 : 4.2;
                const mx = this.px + Math.cos(ang) * spread;
                const mz = this.pz + Math.sin(ang) * spread;
                const my = groundHeightAt(mx, mz);
                this.spawnFallingStrike(mx, my, mz, '#f97316', 3.4, Math.round(cfg.atk * 0.85));
              }
            } else {
              const bossRadius = inPhase2 ? 9.2 : 7.8;
              this.spawnVfxRing(enemy.x, enemy.y + 0.18, enemy.z, '#f97316', bossRadius, 0.55);
              this.spawnParticles(enemy.x, enemy.y + 1.2, enemy.z, '#fb923c', 22, 8.5);
              this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.35);
              if (dist <= bossRadius) {
                this.hurtPlayer(cfg.atk);
              }
            }
          } else {
            // Slime hop slam or Wolf lunge
            this.spawnVfxRing(enemy.x, enemy.y + 0.12, enemy.z, '#ef4444', cfg.attackRange + 0.6, 0.35);
            if (dist <= cfg.attackRange + 0.9) {
              this.hurtPlayer(cfg.atk);
            }
          }
        }
      } else {
        const hasToken = activeAttackers < 3;
        const intent = chooseEnemyIntent({
          policy: cfg.policy,
          distToPlayer: dist,
          aggroRange: cfg.aggroRange,
          attackRange: cfg.attackRange,
          cooldownRemaining: enemy.cooldownTimer,
          hasAttackToken: hasToken,
        });

        if (intent === 'windup') {
          enemy.windupTimer = cfg.windupDuration;
          enemy.attackLocked = true;
          activeAttackers += 1;
          enemy.yaw = Math.atan2(dx, dz);
          soundEngine.playTelegraph();
        } else if (intent === 'approach') {
          enemy.x += (dx / dist) * cfg.speed * simDt;
          enemy.z += (dz / dist) * cfg.speed * simDt;
          enemy.yaw = Math.atan2(dx, dz);
        } else if (intent === 'retreat') {
          enemy.x -= (dx / dist) * cfg.speed * 0.9 * simDt;
          enemy.z -= (dz / dist) * cfg.speed * 0.9 * simDt;
          enemy.yaw = Math.atan2(dx, dz);
        } else if (intent === 'orbit') {
          const perpX = (-dz / dist) * enemy.orbitSign;
          const perpZ = (dx / dist) * enemy.orbitSign;
          enemy.x += perpX * cfg.speed * 0.85 * simDt;
          enemy.z += perpZ * cfg.speed * 0.85 * simDt;
          enemy.yaw = Math.atan2(dx, dz);
        }
      }

      // Grounding + archetype hop/float polish
      enemy.y = groundHeightAt(enemy.x, enemy.z);
      enemy.rig.root.position.set(enemy.x, enemy.y, enemy.z);
      enemy.rig.root.rotation.y = enemy.yaw;

      if (enemy.archetype === 'slime' && enemy.windupTimer <= 0) {
        enemy.hopPhase += simDt * 4.5;
        const hop = Math.max(0, Math.sin(enemy.hopPhase));
        enemy.rig.body.position.y = hop * 0.52;
        enemy.rig.body.scale.set(1 + (1 - hop) * 0.12, 1 + hop * 0.14, 1 + (1 - hop) * 0.12);
      } else if (enemy.archetype === 'sentinel') {
        enemy.rig.body.position.y = Math.sin(elapsed * 2.8 + enemy.homeX) * 0.25;
      }
    }
  }

  private updateProjectiles(simDt: number) {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= simDt;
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
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const cfg = ENEMY_ARCHETYPES[e.archetype];
          if (Math.hypot(e.x - p.x, e.z - p.z) < cfg.radius + p.radius) {
            this.applyDamageToEnemy(e, p.damage, p.isCrit, p.vx, p.vz, Boolean(p.heavy), Boolean(p.heavy));
            p.active = false;
            p.mesh.visible = false;
            break;
          }
        }
      } else {
        if (Math.hypot(this.px - p.x, this.pz - p.z) < 0.85 + p.radius) {
          this.hurtPlayer(p.damage);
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
      s.mesh.position.set(this.px, this.py + 1.15, this.pz);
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

    // Falling 3D Meteor / Solar Lance strikes
    for (const f of this.fallingStrikes) {
      if (!f.active) continue;
      f.age += dt;
      const t = Math.min(1, f.age / f.duration);
      f.mesh.position.set(f.targetX, f.targetY + 13 * (1 - t * t) + 1.4, f.targetZ);
      f.mesh.rotation.y += dt * 11;
      if (t >= 1 && !f.impacted) {
        f.impacted = true;
        f.active = false;
        f.mesh.visible = false;
        this.spawnVfxRing(f.targetX, f.targetY + 0.2, f.targetZ, f.color, f.radius * 1.15, 0.52);
        this.spawnVfxPillar(f.targetX, f.targetY, f.targetZ, f.color, f.radius * 0.55, 6.5, 0.48);
        this.spawnParticles(f.targetX, f.targetY + 1.2, f.targetZ, f.color, 20, 8.2);
        if (f.bossDamage && Math.hypot(this.px - f.targetX, this.pz - f.targetZ) <= f.radius) {
          this.hurtPlayer(f.bossDamage);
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

  private updateGameplayCamera(dt: number) {
    const damp = 1 - Math.exp(-10 * dt);
    const desiredX = this.px + Math.sin(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const desiredZ = this.pz + Math.cos(this.camYaw) * Math.cos(this.camPitch) * this.camDist;
    const minGround = groundHeightAt(desiredX, desiredZ) + 1.1;
    const desiredY = Math.max(minGround, this.py + 1.9 + Math.sin(this.camPitch) * this.camDist);

    _v1.set(desiredX, desiredY, desiredZ);
    _v2.set(this.px, this.py + 1.55, this.pz);
    this.camPos.lerp(_v1, damp);
    this.camLook.lerp(_v2, damp);

    const shake = this.cameraTrauma * this.cameraTrauma * 0.42;
    this.camera.position.set(
      this.camPos.x + (Math.random() - 0.5) * shake,
      this.camPos.y + (Math.random() - 0.5) * shake,
      this.camPos.z + (Math.random() - 0.5) * shake,
    );
    this.camera.lookAt(this.camLook);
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

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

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
    if (now - this.lastEnemyBarsEmit >= 65) {
      this.lastEnemyBarsEmit = now;
      const bars: EnemyBarProjection[] = [];
      for (const e of this.enemies) {
        if (!e.alive || e.archetype === 'boss') continue;
        const d = Math.hypot(e.x - this.px, e.z - this.pz);
        const isLocked = this.lockedEnemyId === e.id;
        if (d > 22 || (e.hp >= e.maxHp && !isLocked && d > 11)) continue;
        const heightOffset = e.archetype === 'golem' ? 3.5 : e.archetype === 'sentinel' ? 2.8 : 2.0;
        _proj.set(e.x, e.y + heightOffset, e.z).project(this.camera);
        if (_proj.z >= -1 && _proj.z <= 1 && _proj.x >= -1.05 && _proj.x <= 1.05 && _proj.y >= -1.05 && _proj.y <= 1.05) {
          bars.push({
            id: e.id,
            name: ENEMY_ARCHETYPES[e.archetype].name,
            hp: Math.round(e.hp),
            maxHp: Math.round(e.maxHp),
            stagger: Math.round(e.stagger),
            maxStagger: Math.round(e.maxStagger),
            screenX: (_proj.x * 0.5 + 0.5) * w,
            screenY: (-_proj.y * 0.5 + 0.5) * h,
            isLocked,
            isStaggered: e.staggerTimer > 0,
            isParryable: e.parryable,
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
      { x: BOSS_ARENA_CENTER.x, z: BOSS_ARENA_CENTER.z, kind: 'boss', label: 'Boss' },
      { x: this.worldProps.npcElara.x, z: this.worldProps.npcElara.z, kind: 'npc', label: 'Elara' },
    ];
    for (const c of this.worldProps.chests) {
      if (!c.opened) blips.push({ x: c.x, z: c.z, kind: 'chest' });
    }
    let nearestTarget: EnemyEntity | null = null;
    let nearestDist = 16;

    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.archetype !== 'boss') {
        blips.push({ x: e.x, z: e.z, kind: 'enemy' });
      }
      const d = Math.hypot(e.x - this.px, e.z - this.pz);
      if (d < nearestDist) {
        nearestDist = d;
        nearestTarget = e;
      }
    }
    const lockedTarget = this.lockedEnemyId
      ? this.enemies.find((e) => e.id === this.lockedEnemyId && e.alive) || null
      : null;
    const displayTarget = lockedTarget || nearestTarget;

    for (const r of this.remoteRigs.values()) {
      blips.push({ x: r.x, z: r.z, kind: 'ally' });
    }

    const bossDist = Math.hypot(this.px - BOSS_ARENA_CENTER.x, this.pz - BOSS_ARENA_CENTER.z);
    const bossNear = bossDist < 32;
    const bossHp = this.bossSyncedState ? this.bossSyncedState.hp : this.bossEntity.hp;
    const bossMaxHp = this.bossSyncedState ? this.bossSyncedState.maxHp : this.bossEntity.maxHp;
    const bossAlive = this.bossSyncedState ? this.bossSyncedState.alive : this.bossEntity.alive;
    const bossPhase = this.bossSyncedState
      ? this.bossSyncedState.phase
      : bossHp <= bossMaxHp * 0.5
        ? 2
        : 1;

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
      lockedTargetName: lockedTarget ? ENEMY_ARCHETYPES[lockedTarget.archetype].name : '',
      cooldowns: [
        Number(this.cooldowns[0].toFixed(1)),
        Number(this.cooldowns[1].toFixed(1)),
        Number(this.cooldowns[2].toFixed(1)),
      ],
      dashCooldown: Number(this.dashCooldown.toFixed(1)),
      aetherGauge: Math.round(this.aetherGauge),
      overdriveTimer: Number(this.overdriveTimer.toFixed(1)),
      forteGauge: Math.round(this.forteGauge),
      concertoGauge: Math.round(this.concertoGauge),
      slowMoActive: this.slowMoTimer > 0,
      equippedEchoId: this.equippedEchoId,
      equippedEchoName: ECHO_DEFINITIONS[this.equippedEchoId].shortName,
      echoCooldown: Number(this.echoCooldown.toFixed(1)),
      activeSlotIndex: this.activeSlotIndex,
      activeClassId: this.getActiveClassId(),
      partySlots,
      isGliding: this.isGliding,
      nearbyInteractLabel: this.nearbyInteractLabel,
      timeOfDay: this.timeOfDay,
      zoneName: zone.name,
      playerX: Math.round(this.px),
      playerZ: Math.round(this.pz),
      playerYaw: this.pyaw,
      enemiesDefeated: this.enemiesDefeated,
      bossNear,
      bossHp: Math.round(bossHp),
      bossMaxHp: Math.round(bossMaxHp),
      bossStagger: Math.round(this.bossEntity.stagger),
      bossMaxStagger: Math.round(this.bossEntity.maxStagger),
      bossPhase,
      bossAlive,
      bossRespawnIn: this.bossSyncedState?.respawnIn ?? 0,
      targetName: displayTarget ? ENEMY_ARCHETYPES[displayTarget.archetype].name : '',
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

    // Auto Adaptive Resolution Guard on struggling GPUs (keeps gameplay smooth without reloads!)
    if (!this.isSoftwareGl && !this.adaptiveDownscaled && this.frameCounter > 45) {
      this.avgFrameMs = this.avgFrameMs * 0.94 + rawMs * 0.06;
      if (this.avgFrameMs > 34 && this.frameCounter % 60 === 0) {
        this.adaptiveDownscaled = true;
        this.renderer.setPixelRatio(0.82);
        this.composer?.setPixelRatio(0.82);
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
    this.composer?.dispose();
    this.bloomPass?.dispose();
    this.glbCharControllers.forEach((c) => c?.dispose());
    this.glbCharControllers = [];
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);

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
      r.rig.dispose();
    }
    this.renderer.dispose();
  }
}
