export type ClassId = 'bladeweaver' | 'arcanist' | 'valkyrie' | 'shadowblade';
export type GenderId = 'female' | 'male';
export type CharacterModelFormat = 'vrm' | 'glb';
export type HairStyleId = 'spiky' | 'flowing' | 'twintails' | 'ponytail' | 'bob' | 'crest';
export type EyeStyleId = 'sharp' | 'bright' | 'calm' | 'mystic';
export type OutfitStyleId = 'skyknight' | 'ronin' | 'arcanerobe' | 'shadowcloak';
export type AccessoryId = 'none' | 'wings' | 'cape' | 'halo' | 'scarf' | 'nekomimi';
export type EmblemIconId = 'blade' | 'star' | 'crown' | 'wing' | 'flame' | 'crystal';
export type GuildRole = 'leader' | 'officer' | 'member';
export type GamePhase = 'title' | 'customizing' | 'playing' | 'paused' | 'gameover';
export type ActiveOverlay = 'none' | 'customize' | 'guild' | 'coop' | 'forge' | 'waypoints' | 'abyss';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type TimeOfDay = 'day' | 'sunset' | 'night';
export type DifficultyMode = 'normal' | 'hard' | 'abyss' | 'nightmare';
export type EchoId = 'wolf' | 'sentinel' | 'golem' | 'boss';

export type ElementId = 'aero' | 'arcane' | 'solar' | 'umbral' | 'cryo' | 'pyro';
export type ElementReactionId =
  | 'tempest_swirl'
  | 'solar_flare'
  | 'eclipse_shatter'
  | 'melt_cataclysm';

export type EliteAffixId = 'glacial' | 'emberbrand' | 'voidshield' | 'stormhaste';

export interface WaypointDef {
  id: string;
  name: string;
  zoneId: 'sanctuary' | 'sakura' | 'lake' | 'ruins' | 'tundra' | 'caldera';
  x: number;
  z: number;
  unlockRadius: number;
  accentColor: string;
  defaultUnlocked?: boolean;
}

export type EchoRelicProgress = Partial<Record<EchoId, number>>;

export type AbyssRank = 'C' | 'B' | 'A' | 'S' | 'SSS';

export interface AbyssalTrialState {
  active: boolean;
  wave: 0 | 1 | 2 | 3;
  totalWaves: 3;
  remainingSeconds: number;
  timeLimitSeconds: number;
  enemiesRemaining: number;
  lastRank?: AbyssRank | null;
}

export interface CharacterAppearance {
  gender?: GenderId;
  modelFormat?: CharacterModelFormat;
  vrmTintEnabled?: boolean;
  hairStyle: HairStyleId;
  hairColor: string;
  hairHighlight: string;
  eyeStyle: EyeStyleId;
  eyeColor: string;
  eyeColorSecondary?: string;
  skinTone: string;
  outfitStyle: OutfitStyleId;
  primaryColor: string;
  secondaryColor: string;
  accessory: AccessoryId;
  auraColor: string;
  heightScale: number;
  buildScale: number;
}

export interface CharacterProfile {
  ownerId: string;
  name: string;
  classId: ClassId;
  level: number;
  xp: number;
  gold: number;
  bossKills: number;
  guildId: string;
  weaponLevel: number;
  armorLevel: number;
  chestsOpened: string[];
  appearance: CharacterAppearance;
  unlockedWaypoints?: string[];
  echoRelics?: EchoRelicProgress;
  equippedEchoId?: EchoId;
  bestAbyssRank?: AbyssRank;
  abyssClears?: number;
}

export interface SkillDefinition {
  id: string;
  slot: 1 | 2 | 3;
  keyLabel: string;
  name: string;
  roleClue: string;
  mpCost: number;
  cooldown: number;
  damageMultiplier: number;
  range: number;
  radius: number;
  effectType:
    | 'slash_nova'
    | 'dash_strike'
    | 'meteor_burst'
    | 'heal_aura'
    | 'lance_drop'
    | 'shadow_flurry'
    | 'arcane_barrage'
    | 'aegis_dome'
    | 'eclipse_cross';
  vfxColor: string;
}

export interface ClassDefinition {
  id: ClassId;
  name: string;
  title: string;
  jobBadge: string;
  passiveTitle: string;
  passiveSummary: string;
  weaponName: string;
  description: string;
  accentColor: string;
  baseHp: number;
  baseMp: number;
  baseAtk: number;
  baseDef: number;
  baseCrit: number;
  moveSpeed: number;
  attackRange: number;
  attackArc: number;
  isRanged: boolean;
  skills: [SkillDefinition, SkillDefinition, SkillDefinition];
}

export interface ComputedStats {
  maxHp: number;
  maxMp: number;
  atk: number;
  def: number;
  critChance: number;
  moveSpeed: number;
  expBonusPct: number;
  atkBonusPct: number;
}

export interface GuildInfo {
  id: string;
  name: string;
  tag: string;
  motto: string;
  emblemColor: string;
  emblemIcon: EmblemIconId;
  leaderId: string;
  leaderName: string;
  level: number;
  exp: number;
  memberCount: number;
  isRecruiting: boolean;
}

export interface GuildMember {
  userId: string;
  guildId: string;
  characterName: string;
  classId: ClassId;
  level: number;
  role: GuildRole;
  contribution: number;
}

export interface GuildMessage {
  id: string;
  guildId: string;
  authorId: string;
  authorName: string;
  authorRole: GuildRole;
  type: 'chat' | 'announcement';
  content: string;
  createdAtMs: number;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  guildTag: string;
  classId: ClassId;
  level: number;
  appearance: CharacterAppearance;
  x: number;
  y: number;
  z: number;
  yaw: number;
  animState: 'idle' | 'run' | 'jump' | 'attack' | 'skill' | 'dash';
  hp: number;
  maxHp: number;
  lastUpdated: number;
  comboStep?: number;
  zoneName?: string;
}

export type SyncedBossId = 'boss' | 'frostfang' | 'tidewarden' | 'colossus';

export interface RegionalBossSyncEntry {
  id: SyncedBossId;
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  alive: boolean;
  respawnIn: number;
  x: number;
  z: number;
}

export interface CoopRallyPing {
  id: string;
  senderId: string;
  senderName: string;
  x: number;
  y: number;
  z: number;
  zoneName: string;
  kind: 'rally' | 'boss' | 'help';
  timestamp: number;
}

export interface WorldBossSyncState {
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  alive: boolean;
  respawnIn: number;
  x: number;
  z: number;
  contributors: { id: string; name: string; damage: number }[];
  regionalBosses?: RegionalBossSyncEntry[];
}

export interface ChatMessage {
  id: string;
  channel: 'world' | 'party' | 'system';
  senderId: string;
  senderName: string;
  guildTag: string;
  text: string;
  timestamp: number;
}

export interface FloatingDamage {
  id: number;
  screenX: number;
  screenY: number;
  amount: number;
  isCrit: boolean;
  isHeal?: boolean;
  isPlayerHit?: boolean;
  label?: string;
  age: number;
}

export interface ResonatorSlotSummary {
  index: 0 | 1 | 2;
  name: string;
  classId: ClassId;
  accentColor: string;
  hp: number;
  maxHp: number;
  isActive: boolean;
  swapCooldown: number;
}

export interface EnemyBarProjection {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  stagger: number;
  maxStagger: number;
  screenX: number;
  screenY: number;
  isLocked: boolean;
  isStaggered: boolean;
  isParryable: boolean;
  eliteAffix?: EliteAffixId | null;
  eliteLabel?: string;
  primedElement?: ElementId | null;
}

export interface MinimapBlip {
  x: number;
  z: number;
  kind: 'enemy' | 'boss' | 'ally' | 'landmark' | 'chest' | 'npc' | 'waypoint' | 'abyss';
  label?: string;
  unlocked?: boolean;
}

export interface ActiveDebuff {
  id: 'burn' | 'frostbite' | 'shock' | 'gravity' | 'exhausted';
  label: string;
  remaining: number;
  color: string;
}

export interface HudSnapshot {
  hp: number;
  maxHp: number;
  trailingHp: number;
  mp: number;
  maxMp: number;
  stamina: number;
  maxStamina: number;
  potions: number;
  comboStep: number;
  comboTimer: number;
  hitComboCount: number;
  comboRank: '' | 'C' | 'B' | 'A' | 'S';
  heavyCooldown: number;
  counterReady: boolean;
  lockedTargetName: string;
  cooldowns: [number, number, number];
  dashCooldown: number;
  dashCharges: number;
  maxDashCharges: number;
  aetherGauge: number;
  overdriveTimer: number;
  forteGauge: number;
  concertoGauge: number;
  slowMoActive: boolean;
  slowMoProgress?: number;
  equippedEchoId: EchoId;
  equippedEchoName: string;
  echoCooldown: number;
  activeSlotIndex: 0 | 1 | 2;
  activeClassId: ClassId;
  partySlots: ResonatorSlotSummary[];
  isGliding: boolean;
  nearbyInteractLabel: string;
  timeOfDay: TimeOfDay;
  zoneName: string;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  enemiesDefeated: number;
  difficulty: DifficultyMode;
  potionCooldown: number;
  bossNear: boolean;
  bossName: string;
  bossTitle: string;
  bossHp: number;
  bossMaxHp: number;
  bossStagger: number;
  bossMaxStagger: number;
  bossPhase: 1 | 2 | 3;
  bossAlive: boolean;
  bossRespawnIn: number;
  bossShieldActive: boolean;
  aegisShieldActive: boolean;
  bossUnparryableWarning: boolean;
  bossArenaLocked: boolean;
  bossArenaName: string;
  bossDelayedWarning: boolean;
  healChannelProgress: number;
  staminaExhausted: boolean;
  swapLocked: boolean;
  debuffs: ActiveDebuff[];
  targetName: string;
  targetHp: number;
  targetMaxHp: number;
  targetStagger: number;
  targetMaxStagger: number;
  targetParryable: boolean;
  minimapBlips: MinimapBlip[];
  activeQuestTitle: string;
  activeQuestProgress: number;
  activeQuestTarget: number;
  activeQuestStage: number;
  companionActive: boolean;
  activeElement?: ElementId;
  equippedEchoLevel?: number;
  unlockedWaypoints?: string[];
  bossObelisksRemaining?: number;
  bossCataclysmTimer?: number;
  abyssTrial?: AbyssalTrialState;
  lastReactionLabel?: string;
  zoneDanger?: string;
  inSafeZone?: boolean;
  fps?: number;
  coopNearbyAllies?: number;
  coopAtkBonusPct?: number;
}

export interface RunOutcomeSnapshot {
  victory: boolean;
  title: string;
  enemiesDefeated: number;
  bossDamageDealt: number;
  goldEarned: number;
  levelReached: number;
  elapsedSeconds: number;
}

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  gender: 'female',
  modelFormat: 'vrm',
  vrmTintEnabled: false,
  hairStyle: 'spiky',
  hairColor: '#1f2b4d',
  hairHighlight: '#5ec8ff',
  eyeStyle: 'sharp',
  eyeColor: '#38bdf8',
  skinTone: '#fde0c8',
  outfitStyle: 'skyknight',
  primaryColor: '#1e3a5f',
  secondaryColor: '#e5b869',
  accessory: 'cape',
  auraColor: '#38bdf8',
  heightScale: 1.0,
  buildScale: 1.0,
};

export const DEFAULT_CHARACTER: CharacterProfile = {
  ownerId: 'guest',
  name: 'Kaelen',
  classId: 'bladeweaver',
  level: 1,
  xp: 0,
  gold: 150,
  bossKills: 0,
  guildId: '',
  weaponLevel: 1,
  armorLevel: 1,
  chestsOpened: [],
  unlockedWaypoints: ['wp_sanctuary'],
  echoRelics: { wolf: 1 },
  equippedEchoId: 'wolf',
  abyssClears: 0,
  appearance: { ...DEFAULT_APPEARANCE },
};
