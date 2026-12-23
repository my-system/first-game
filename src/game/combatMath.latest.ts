import type {
  AbyssRank,
  CharacterAppearance,
  ClassDefinition,
  ClassId,
  ComputedStats,
  DifficultyMode,
  EchoId,
  ElementId,
  ElementReactionId,
  EliteAffixId,
  WaypointDef,
} from '../types/game';

export const WORLD_PLAYABLE_RADIUS = 260;
export const SANCTUARY_CENTER = { x: 0, z: 0 };
export const SANCTUARY_SAFE_RADIUS = 24;
export const ABYSSAL_RIFT_CENTER = { x: -14, z: -10 };

export function isInSafeZone(x: number, z: number, abyssTrialActive = false): boolean {
  if (abyssTrialActive) return false;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  return Math.hypot(x - SANCTUARY_CENTER.x, z - SANCTUARY_CENTER.z) <= SANCTUARY_SAFE_RADIUS;
}

export function pushPointOutsideSafeZone(
  x: number,
  z: number,
  margin = 1.0,
): { x: number; z: number; pushed: boolean } {
  const safeMin = SANCTUARY_SAFE_RADIUS + Math.max(0, margin);
  const dx = x - SANCTUARY_CENTER.x;
  const dz = z - SANCTUARY_CENTER.z;
  const dist = Math.hypot(dx, dz);
  if (dist >= safeMin) {
    return { x, z, pushed: false };
  }
  if (dist < 0.0001) {
    return { x: SANCTUARY_CENTER.x + safeMin, z: SANCTUARY_CENTER.z, pushed: true };
  }
  const scale = safeMin / dist;
  return {
    x: SANCTUARY_CENTER.x + dx * scale,
    z: SANCTUARY_CENTER.z + dz * scale,
    pushed: true,
  };
}
export const SAKURA_BOSS_CENTER = { x: 118, z: -48 };
export const LAKE_BOSS_CENTER = { x: 112, z: 104 };
export const RUINS_BOSS_CENTER = { x: -124, z: -46 };
export const TUNDRA_CENTER = { x: -96, z: 132 };
export const BOSS_ARENA_CENTER = { x: 0, z: -205 };

export type BossArchetypeId = 'frostfang' | 'tidewarden' | 'colossus' | 'boss';

export interface BossArenaConfig {
  archetype: BossArchetypeId;
  center: { x: number; z: number };
  radius: number;
  triggerRadius: number;
  color: string;
  name: string;
}

export const BOSS_ARENA_CONFIGS: Record<BossArchetypeId, BossArenaConfig> = {
  frostfang: {
    archetype: 'frostfang',
    center: SAKURA_BOSS_CENTER,
    radius: 21,
    triggerRadius: 17,
    color: '#38bdf8',
    name: 'Kuil Sakura — Frostfang Alpha',
  },
  tidewarden: {
    archetype: 'tidewarden',
    center: LAKE_BOSS_CENTER,
    radius: 20,
    triggerRadius: 16.5,
    color: '#22d3ee',
    name: 'Pulau Danau — Tide Warden',
  },
  colossus: {
    archetype: 'colossus',
    center: RUINS_BOSS_CENTER,
    radius: 22,
    triggerRadius: 18,
    color: '#a855f7',
    name: 'Reruntuhan — Aether Colossus',
  },
  boss: {
    archetype: 'boss',
    center: BOSS_ARENA_CENTER,
    radius: 26,
    triggerRadius: 22,
    color: '#ef4444',
    name: 'Kaldera Naga — Aether Wyrm Ignis',
  },
};

export const WAYPOINT_DEFINITIONS: WaypointDef[] = [
  {
    id: 'wp_sanctuary',
    name: 'Alun-Alun Sanctuary',
    zoneId: 'sanctuary',
    x: 0,
    z: 12,
    unlockRadius: 6.5,
    accentColor: '#38bdf8',
    defaultUnlocked: true,
  },
  {
    id: 'wp_sakura',
    name: 'Tebing Kuil Sakura',
    zoneId: 'sakura',
    x: 82,
    z: -20,
    unlockRadius: 6.5,
    accentColor: '#f472b6',
  },
  {
    id: 'wp_lake',
    name: 'Dermaga Danau Cahaya',
    zoneId: 'lake',
    x: 66,
    z: 64,
    unlockRadius: 6.5,
    accentColor: '#22d3ee',
  },
  {
    id: 'wp_ruins',
    name: 'Mesa Reruntuhan Kristal',
    zoneId: 'ruins',
    x: -82,
    z: -18,
    unlockRadius: 6.5,
    accentColor: '#a855f7',
  },
  {
    id: 'wp_tundra',
    name: 'Puncak Tundra Boreal',
    zoneId: 'tundra',
    x: -92,
    z: 126,
    unlockRadius: 6.5,
    accentColor: '#7dd3fc',
  },
  {
    id: 'wp_caldera',
    name: 'Gerbang Kaldera Naga',
    zoneId: 'caldera',
    x: 0,
    z: -170,
    unlockRadius: 6.5,
    accentColor: '#f97316',
  },
];

export const MAX_DASH_CHARGES = 2;
export const DASH_CHAIN_LOCKOUT_SECONDS = 0.18;
export const DASH_IDLE_RECHARGE_SECONDS = 1.45;
export const WUWA_SLOWMO_DURATION = 1.35;

export interface DashChargeState {
  charges: number;
  maxCharges: number;
  chainLockout: number;
  cooldown: number;
  idleRechargeTimer: number;
}

export function createInitialDashState(): DashChargeState {
  return {
    charges: MAX_DASH_CHARGES,
    maxCharges: MAX_DASH_CHARGES,
    chainLockout: 0,
    cooldown: 0,
    idleRechargeTimer: 0,
  };
}

export function getDashCooldownDuration(mode: DifficultyMode): number {
  if (mode === 'nightmare') return 2.45;
  if (mode === 'abyss') return 2.25;
  if (mode === 'hard') return 1.95;
  return 1.65;
}

/**
 * WuWa-style 2-charge dash:
 * - Up to 2 consecutive dashes with only a brief 0.18s chain interval between Dash #1 and Dash #2.
 * - Full cooldown triggers ONLY after both dash charges are exhausted (charges === 0).
 * - If only 1 dash was used and the player waits 1.45s without spending the 2nd, the spent charge refills cleanly.
 */
export function consumeDashCharge(
  state: DashChargeState,
  mode: DifficultyMode,
): { allowed: boolean; next: DashChargeState; triggeredFullCooldown: boolean } {
  if (state.cooldown > 0 || state.chainLockout > 0 || state.charges <= 0) {
    return { allowed: false, next: { ...state }, triggeredFullCooldown: false };
  }
  const remaining = Math.max(0, state.charges - 1);
  if (remaining === 0) {
    return {
      allowed: true,
      triggeredFullCooldown: true,
      next: {
        charges: 0,
        maxCharges: state.maxCharges,
        chainLockout: 0.22,
        cooldown: getDashCooldownDuration(mode),
        idleRechargeTimer: 0,
      },
    };
  }
  return {
    allowed: true,
    triggeredFullCooldown: false,
    next: {
      charges: remaining,
      maxCharges: state.maxCharges,
      chainLockout: DASH_CHAIN_LOCKOUT_SECONDS,
      cooldown: 0,
      idleRechargeTimer: DASH_IDLE_RECHARGE_SECONDS,
    },
  };
}

/**
 * Perfect Dodge ("Extreme Evasion") immediately refunds +1 dash charge and clears full lockout
 * so skilled players can chain evasive counters fluidly during boss combos.
 */
export function refundDashChargeOnPerfectDodge(state: DashChargeState): DashChargeState {
  const nextCharges = Math.min(state.maxCharges, state.charges + 1);
  return {
    charges: nextCharges,
    maxCharges: state.maxCharges,
    chainLockout: Math.min(state.chainLockout, 0.14),
    cooldown: 0,
    idleRechargeTimer: nextCharges < state.maxCharges ? DASH_IDLE_RECHARGE_SECONDS : 0,
  };
}

export function tickDashRecovery(state: DashChargeState, dt: number): DashChargeState {
  const step = Math.max(0, dt);
  let charges = state.charges;
  const maxCharges = state.maxCharges;
  let chainLockout = Math.max(0, state.chainLockout - step);
  let cooldown = state.cooldown;
  let idleRechargeTimer = state.idleRechargeTimer;

  if (cooldown > 0) {
    cooldown = Math.max(0, cooldown - step);
    if (cooldown === 0) {
      charges = maxCharges;
      idleRechargeTimer = 0;
    }
  } else if (charges < maxCharges && idleRechargeTimer > 0) {
    idleRechargeTimer = Math.max(0, idleRechargeTimer - step);
    if (idleRechargeTimer === 0) {
      charges = maxCharges;
    }
  }

  return { charges, maxCharges, chainLockout, cooldown, idleRechargeTimer };
}

/**
 * Wuthering Waves-style Extreme Evasion Time Dilation:
 * Enemies, projectiles, meteors & shockwaves freeze to 0.12x speed for the core 70% window,
 * then ease smoothly back to 1.0x while the player remains snappy at 0.88x-0.96x.
 */
export function computeTimeSlowDilation(
  slowMoTimer: number,
  maxDuration = WUWA_SLOWMO_DURATION,
): { enemyTimeScale: number; playerTimeScale: number; intensity: number } {
  if (slowMoTimer <= 0 || maxDuration <= 0) {
    return { enemyTimeScale: 1, playerTimeScale: 1, intensity: 0 };
  }
  const ratio = Math.min(1, Math.max(0, slowMoTimer / maxDuration));
  // ratio goes from 1.0 (fresh trigger) -> 0.0 (expiring)
  if (ratio >= 0.3) {
    return { enemyTimeScale: 0.12, playerTimeScale: 0.88, intensity: 1 };
  }
  const fade = ratio / 0.3; // 1 -> 0
  const eased = fade * fade;
  return {
    enemyTimeScale: Number((1 - 0.88 * eased).toFixed(4)),
    playerTimeScale: Number((1 - 0.12 * eased).toFixed(4)),
    intensity: Number(eased.toFixed(4)),
  };
}

export interface DifficultyCombatRules {
  startPotions: number;
  maxPotions: number;
  potionCooldown: number;
  staminaCostMult: number;
  parryWindowStart: number;
  perfectDodgeWindow: number;
  bossComboMaxHits: number;
  maxConcurrentAttackers: number;
}

export function getDifficultyCombatRules(mode: DifficultyMode): DifficultyCombatRules {
  if (mode === 'nightmare') {
    return {
      startPotions: 1,
      maxPotions: 2,
      potionCooldown: 18.0,
      staminaCostMult: 1.35,
      parryWindowStart: 0.62,
      perfectDodgeWindow: 0.2,
      bossComboMaxHits: 5,
      maxConcurrentAttackers: 2,
    };
  }
  if (mode === 'abyss') {
    return {
      startPotions: 1,
      maxPotions: 3,
      potionCooldown: 14.0,
      staminaCostMult: 1.2,
      parryWindowStart: 0.56,
      perfectDodgeWindow: 0.23,
      bossComboMaxHits: 4,
      maxConcurrentAttackers: 2,
    };
  }
  if (mode === 'hard') {
    return {
      startPotions: 2,
      maxPotions: 4,
      potionCooldown: 12.0,
      staminaCostMult: 1.02,
      parryWindowStart: 0.46,
      perfectDodgeWindow: 0.28,
      bossComboMaxHits: 3,
      maxConcurrentAttackers: 2,
    };
  }
  return {
    startPotions: 3,
    maxPotions: 5,
    potionCooldown: 12.0,
    staminaCostMult: 0.85,
    parryWindowStart: 0.36,
    perfectDodgeWindow: 0.36,
    bossComboMaxHits: 3,
    maxConcurrentAttackers: 1,
  };
}

export function isPerfectDodgeWindow(params: {
  windupTimer: number;
  chargeTimer: number;
  distToPlayer: number;
  attackRange: number;
  enemyRadius: number;
  windowSeconds: number;
}): boolean {
  const { windupTimer, chargeTimer, distToPlayer, attackRange, enemyRadius, windowSeconds } = params;
  if (windupTimer > 0 && windupTimer <= windowSeconds && distToPlayer <= attackRange + 3.0) {
    return true;
  }
  if (chargeTimer > 0 && distToPlayer <= enemyRadius + 4.8) {
    return true;
  }
  return false;
}

export function getDifficultyMultipliers(mode: DifficultyMode): {
  hpMult: number;
  atkMult: number;
  speedMult: number;
  cooldownMult: number;
  rewardMult: number;
  label: string;
} {
  if (mode === 'nightmare') {
    return { hpMult: 15.0, atkMult: 2.4, speedMult: 1.55, cooldownMult: 0.42, rewardMult: 6.0, label: 'Nightmare 10×' };
  }
  if (mode === 'abyss') {
    return { hpMult: 4.5, atkMult: 1.45, speedMult: 1.3, cooldownMult: 0.64, rewardMult: 2.5, label: 'Abyss' };
  }
  if (mode === 'hard') {
    return { hpMult: 2.8, atkMult: 1.1, speedMult: 1.18, cooldownMult: 0.78, rewardMult: 1.65, label: 'Hard' };
  }
  return { hpMult: 1.65, atkMult: 0.8, speedMult: 1.06, cooldownMult: 0.92, rewardMult: 1.1, label: 'Normal' };
}

export const CLASS_DEFINITIONS: Record<ClassId, ClassDefinition> = {
  bladeweaver: {
    id: 'bladeweaver',
    name: 'Bladeweaver',
    title: 'Ksatria Pedang Langit',
    jobBadge: 'DPS Angin',
    passiveTitle: 'Aliran Badai',
    passiveSummary: 'Kombo 5-tebasan Aero: tebasan ke-5 melepas Tornado Slash, Plunge udara & +15% Forte.',
    weaponName: 'Katana Aether',
    description: 'Pendekar elemen Aero dengan koreografi katana 5-hit cepat, tebasan balik udara, dan serangan tahan (Charge) pemecah angin.',
    accentColor: '#38bdf8',
    baseHp: 220,
    baseMp: 100,
    baseAtk: 28,
    baseDef: 14,
    baseCrit: 0.16,
    moveSpeed: 9.2,
    attackRange: 3.6,
    attackArc: Math.PI * 0.78,
    isRanged: false,
    skills: [
      {
        id: 'tempest_slash',
        slot: 1,
        keyLabel: '1',
        name: 'Tebasan Badai',
        roleClue: 'Area 360°',
        mpCost: 20,
        cooldown: 4.5,
        damageMultiplier: 1.9,
        range: 4.6,
        radius: 4.8,
        effectType: 'slash_nova',
        vfxColor: '#38bdf8',
      },
      {
        id: 'astral_dash',
        slot: 2,
        keyLabel: '2',
        name: 'Terjangan Bintang',
        roleClue: 'Dash & Tembus',
        mpCost: 24,
        cooldown: 6.0,
        damageMultiplier: 2.25,
        range: 9.0,
        radius: 3.4,
        effectType: 'dash_strike',
        vfxColor: '#fbbf24',
      },
      {
        id: 'aether_judgement',
        slot: 3,
        keyLabel: '3',
        name: 'Pedang Cakrawala',
        roleClue: 'Ultimate Area',
        mpCost: 40,
        cooldown: 11.0,
        damageMultiplier: 3.4,
        range: 6.5,
        radius: 6.8,
        effectType: 'meteor_burst',
        vfxColor: '#60a5fa',
      },
    ],
  },
  arcanist: {
    id: 'arcanist',
    name: 'Arcanist',
    title: 'Penyihir Kristal',
    jobBadge: 'Mage Area',
    passiveTitle: 'Resonansi Bintang',
    passiveSummary: 'Rangkaian 5-rapal Arcane: hit ke-5 memicu Nova Astral AoE, memulihkan 8 MP & memicu reaksi elemen.',
    weaponName: 'Tongkat Bintang',
    description: 'Penyihir elemen Arcane dengan kombo 5-tembakan kristal bintang, fokus Charge Laser Aether, dan hujan meteor penghancur.',
    accentColor: '#a78bfa',
    baseHp: 175,
    baseMp: 150,
    baseAtk: 32,
    baseDef: 10,
    baseCrit: 0.2,
    moveSpeed: 8.8,
    attackRange: 14.5,
    attackArc: Math.PI * 0.45,
    isRanged: true,
    skills: [
      {
        id: 'arcane_nova',
        slot: 1,
        keyLabel: '1',
        name: 'Hujan Bintang',
        roleClue: '5 Orb Bintang',
        mpCost: 22,
        cooldown: 4.0,
        damageMultiplier: 2.0,
        range: 10.0,
        radius: 5.5,
        effectType: 'arcane_barrage',
        vfxColor: '#c084fc',
      },
      {
        id: 'starlight_blessing',
        slot: 2,
        keyLabel: '2',
        name: 'Cahaya Pemulih',
        roleClue: 'Heal & Pulih MP',
        mpCost: 25,
        cooldown: 8.5,
        damageMultiplier: 0,
        range: 6.0,
        radius: 6.0,
        effectType: 'heal_aura',
        vfxColor: '#34d399',
      },
      {
        id: 'celestial_meteor',
        slot: 3,
        keyLabel: '3',
        name: 'Meteor Aetheria',
        roleClue: 'Ledakan Besar',
        mpCost: 48,
        cooldown: 12.0,
        damageMultiplier: 3.8,
        range: 12.0,
        radius: 7.4,
        effectType: 'meteor_burst',
        vfxColor: '#f472b6',
      },
    ],
  },
  valkyrie: {
    id: 'valkyrie',
    name: 'Valkyrie',
    title: 'Penjaga Tombak Cahaya',
    jobBadge: 'Vanguard',
    passiveTitle: 'Aegis Surya',
    passiveSummary: 'Kombo 5-hantaman Solar: hit ke-5 menghantam bumi, -22% damage diterima & +25% kerusakan Stagger.',
    weaponName: 'Tombak Surya',
    description: 'Vanguard elemen Solar dengan rangkaian 5-ayunan tombak berat, tusukan Charge Surya, dan lompatan penghancur perisai.',
    accentColor: '#f59e0b',
    baseHp: 265,
    baseMp: 105,
    baseAtk: 26,
    baseDef: 20,
    baseCrit: 0.14,
    moveSpeed: 8.9,
    attackRange: 4.4,
    attackArc: Math.PI * 0.65,
    isRanged: false,
    skills: [
      {
        id: 'radiant_sweep',
        slot: 1,
        keyLabel: '1',
        name: 'Sapuan Surya',
        roleClue: 'Area & Dorong',
        mpCost: 18,
        cooldown: 4.5,
        damageMultiplier: 1.85,
        range: 5.2,
        radius: 5.2,
        effectType: 'slash_nova',
        vfxColor: '#fbbf24',
      },
      {
        id: 'aegis_vow',
        slot: 2,
        keyLabel: '2',
        name: 'Kubah Aegis',
        roleClue: 'Perisai & Heal',
        mpCost: 22,
        cooldown: 9.0,
        damageMultiplier: 0,
        range: 5.0,
        radius: 5.0,
        effectType: 'aegis_dome',
        vfxColor: '#fcd34d',
      },
      {
        id: 'skyfall_lance',
        slot: 3,
        keyLabel: '3',
        name: 'Tombak Langit',
        roleClue: 'Hantaman Boss',
        mpCost: 36,
        cooldown: 10.5,
        damageMultiplier: 3.3,
        range: 8.5,
        radius: 6.2,
        effectType: 'lance_drop',
        vfxColor: '#fb923c',
      },
    ],
  },
  shadowblade: {
    id: 'shadowblade',
    name: 'Shadowblade',
    title: 'Pemburu Bayangan',
    jobBadge: 'Assassin',
    passiveTitle: 'Langkah Gerhana',
    passiveSummary: 'Kombo 5-sabetan Umbral: hit ke-5 menebas silang bayangan, +25% Crit Damage & Dash menembus target.',
    weaponName: 'Belati Kembar',
    description: 'Assassin elemen Umbral dengan koreografi 5-hit belati kembar super kilat, serangan udara memutar, dan eksekusi kritikal.',
    accentColor: '#f43f5e',
    baseHp: 195,
    baseMp: 115,
    baseAtk: 31,
    baseDef: 11,
    baseCrit: 0.28,
    moveSpeed: 10.2,
    attackRange: 3.3,
    attackArc: Math.PI * 0.85,
    isRanged: false,
    skills: [
      {
        id: 'crimson_flurry',
        slot: 1,
        keyLabel: '1',
        name: 'Tarian Belati',
        roleClue: 'Kombo Cepat',
        mpCost: 18,
        cooldown: 3.8,
        damageMultiplier: 2.1,
        range: 4.0,
        radius: 4.2,
        effectType: 'shadow_flurry',
        vfxColor: '#fb7185',
      },
      {
        id: 'phantom_blink',
        slot: 2,
        keyLabel: '2',
        name: 'Langkah Bayangan',
        roleClue: 'Dash Kritikal',
        mpCost: 22,
        cooldown: 5.2,
        damageMultiplier: 2.4,
        range: 10.0,
        radius: 3.6,
        effectType: 'dash_strike',
        vfxColor: '#e11d48',
      },
      {
        id: 'shadow_lotus',
        slot: 3,
        keyLabel: '3',
        name: 'Eksekusi Gerhana',
        roleClue: 'Tebasan Kritikal',
        mpCost: 38,
        cooldown: 10.0,
        damageMultiplier: 3.55,
        range: 6.0,
        radius: 6.4,
        effectType: 'eclipse_cross',
        vfxColor: '#f43f5e',
      },
    ],
  },
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function segmentProjection(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const rawT = lenSq > 0 ? ((x - ax) * dx + (z - az) * dz) / lenSq : 0;
  const t = Math.max(0, Math.min(1, rawT));
  const dist = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
  return { rawT, t, dist };
}

function applyPlateau(params: {
  x: number;
  z: number;
  baseH: number;
  cx: number;
  cz: number;
  topRadius: number;
  cliffWidth: number;
  topY: number;
  ramp?: {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    halfWidth: number;
  };
}): number {
  const { x, z, baseH, cx, cz, topRadius, cliffWidth, topY, ramp } = params;
  const d = Math.hypot(x - cx, z - cz);
  const pMask = 1 - smoothstep(topRadius, topRadius + cliffWidth, d);

  let rampMask = 0;
  if (ramp) {
    const dx = ramp.x1 - ramp.x0;
    const dz = ramp.z1 - ramp.z0;
    const lenSq = dx * dx + dz * dz;
    if (lenSq > 0) {
      const u = ((x - ramp.x0) * dx + (z - ramp.z0) * dz) / lenSq;
      const uc = Math.max(0, Math.min(1.25, u));
      const rDist = Math.hypot(x - (ramp.x0 + uc * dx), z - (ramp.z0 + uc * dz));
      const rampElevT = smoothstep(0, 1, Math.max(0, Math.min(1, uc)));
      const rampWidthT = 1 - smoothstep(ramp.halfWidth, ramp.halfWidth + 3.2, rDist);
      rampMask = rampElevT * rampWidthT;
    }
  }

  const mask = Math.max(pMask, rampMask);
  if (mask <= 0) return baseH;
  return baseH * (1 - mask) + topY * mask;
}

/**
 * Pure terrain elevation WITHOUT walkable bridge decks.
 * Carves the Danau Cahaya water basin & Ruin Chasm gorge cleanly underneath bridges.
 */
export function terrainHeightAt(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;

  const distFromOrigin = Math.hypot(x, z);

  // Flat Sanctuary Plaza (dist < 22 => y = 0) with smooth transition across 22..36m
  const plazaBlend = smoothstep(22, 36, distFromOrigin);

  // Gentle rolling anime hills across the 260m open world
  const hills =
    (Math.sin(x * 0.035) * Math.cos(z * 0.035) * 2.4 +
      Math.sin((x + z) * 0.022) * 1.65 +
      Math.cos(x * 0.065 - z * 0.055) * 0.65) *
    plazaBlend;

  let h = hills;

  // Flattened Sakura Shrine & Ruins Mini-Boss Arenas
  const distSakuraArena = Math.hypot(x - SAKURA_BOSS_CENTER.x, z - SAKURA_BOSS_CENTER.z);
  if (distSakuraArena < 24) {
    const sT = 1 - smoothstep(17, 24, distSakuraArena);
    h = h * (1 - sT) + 1.2 * sT;
  }

  const distRuinsArena = Math.hypot(x - RUINS_BOSS_CENTER.x, z - RUINS_BOSS_CENTER.z);
  if (distRuinsArena < 25) {
    const rT = 1 - smoothstep(18, 25, distRuinsArena);
    h = h * (1 - rT) + 1.6 * rT;
  }

  // World Boss Ignis sunken volcanic caldera at (0, -205): floor y = -1.6, +5.5m rim, southern entrance pass
  const distFromBoss = Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z);
  if (distFromBoss < 48) {
    const isSouthSide = smoothstep(-195, -183, z);
    const passXMask = 1 - smoothstep(11, 18, Math.abs(x));
    const passMask = isSouthSide * passXMask;

    const rimUp = smoothstep(23, 32, distFromBoss);
    const rimDown = 1 - smoothstep(34, 48, distFromBoss);
    const rimProfile = rimUp * rimDown;

    const floorMask = 1 - smoothstep(23, 36, distFromBoss);
    let calderaH = h * (1 - floorMask) + -1.6 * floorMask;

    const rimWeight = rimProfile * (1 - passMask);
    calderaH = calderaH * (1 - rimWeight) + 5.5 * rimWeight;

    if (passMask > 0 && z >= -184 && z <= -160) {
      const passRampT = smoothstep(-162, -182, z);
      const passTarget = h * (1 - passRampT) + -1.6 * passRampT;
      calderaH = calderaH * (1 - passMask) + passTarget * passMask;
    }

    h = calderaH;
  }

  // Danau Cahaya water basin around LAKE_BOSS_CENTER (112, 104):
  // Central Boss Island (r < 17, y = 0.55), surrounding water basin (r in 18..44, y = -1.55), dry shoreline embankment
  const distFromLake = Math.hypot(x - LAKE_BOSS_CENTER.x, z - LAKE_BOSS_CENTER.z);
  if (distFromLake < 70) {
    // Dry shoreline terrace around r in 49..62 (y = 0.75) so shore docks & waypoints stay dry above water
    const shoreIn = smoothstep(44, 50, distFromLake);
    const shoreOut = 1 - smoothstep(61, 70, distFromLake);
    const shoreMask = shoreIn * shoreOut;
    h = h * (1 - shoreMask) + 0.75 * shoreMask;

    // Water basin r <= 44 -> -1.55 (smooth shore rise 43..50)
    if (distFromLake < 50) {
      const basinMask = 1 - smoothstep(43, 50, distFromLake);
      h = h * (1 - basinMask) + -1.55 * basinMask;
    }

    // Central Boss Island r < 17 -> y = 0.55 (smooth transition 16.8..19.2)
    if (distFromLake < 19.5) {
      const islandMask = 1 - smoothstep(16.8, 19.2, distFromLake);
      h = h * (1 - islandMask) + 0.55 * islandMask;
    }
  }

  // Deep Ruin Chasm gorge around (-82, 4) separating Twin Crystal Ruin Mesas
  const chasmProj = segmentProjection(x, z, -98, 4.5, -66, 4.5);
  if (chasmProj.dist < 8.5) {
    const chasmT = 1 - smoothstep(2.2, 8.5, chasmProj.dist);
    h = h * (1 - chasmT) + -3.8 * chasmT;
  }

  // 1. Sakura Shrine Cliff Plateau: (82, -18), topRadius 15m, y = +9.5m, west ramp (48, -18) -> (68, -18)
  if (Math.hypot(x - 70, z - -18) < 42) {
    h = applyPlateau({
      x,
      z,
      baseH: h,
      cx: 82,
      cz: -18,
      topRadius: 15,
      cliffWidth: 6.5,
      topY: 9.5,
      ramp: { x0: 48, z0: -18, x1: 68, z1: -18, halfWidth: 5.5 },
    });
  }

  // 2a. Twin Crystal Ruin Mesa North: (-82, -18), topRadius 14m, y = +11.2m, east ramp (-46, -18) -> (-68, -18)
  if (Math.hypot(x - -70, z - -18) < 42) {
    h = applyPlateau({
      x,
      z,
      baseH: h,
      cx: -82,
      cz: -18,
      topRadius: 14,
      cliffWidth: 5.5,
      topY: 11.2,
      ramp: { x0: -46, z0: -18, x1: -68, z1: -18, halfWidth: 5.5 },
    });
  }

  // 2b. Twin Crystal Ruin Mesa South: (-82, 26), topRadius 13m, y = +11.2m
  if (Math.hypot(x - -82, z - 26) < 25) {
    h = applyPlateau({
      x,
      z,
      baseH: h,
      cx: -82,
      cz: 26,
      topRadius: 13,
      cliffWidth: 5.5,
      topY: 11.2,
    });
  }

  // 3. Boreal Tundra Glacial Ridge Plateau: (-96, 132), topRadius 18m, y = +14.5m, SE ramp (-54, 92) -> (-82, 118)
  if (Math.hypot(x - -80, z - 116) < 55) {
    h = applyPlateau({
      x,
      z,
      baseH: h,
      cx: -96,
      cz: 132,
      topRadius: 18,
      cliffWidth: 7.5,
      topY: 14.5,
      ramp: { x0: -54, z0: 92, x1: -82, z1: 118, halfWidth: 6.5 },
    });
  }

  // 4. Sky Citadel Overlook Plateau: (48, -148), topRadius 14m, y = +16.8m, south ramp (48, -106) -> (48, -134)
  if (Math.hypot(x - 48, z - -132) < 46) {
    h = applyPlateau({
      x,
      z,
      baseH: h,
      cx: 48,
      cz: -148,
      topRadius: 14,
      cliffWidth: 6.5,
      topY: 16.8,
      ramp: { x0: 48, z0: -106, x1: 48, z1: -134, halfWidth: 5.5 },
    });
  }

  // Outer perimeter scenic mountain rim beyond radius 248m
  if (distFromOrigin > 248) {
    const rim = (distFromOrigin - 248) / 14;
    const ridgeNoise = 1 + 0.22 * Math.sin(Math.atan2(z, x) * 11);
    h += rim * rim * 8.5 * ridgeNoise;
  }

  if (!Number.isFinite(h)) return 0;
  return Object.is(h, -0) ? 0 : h;
}

export function groundHeightAt(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  const baseH = terrainHeightAt(x, z);

  // 1. Danau Cahaya Arch Bridge connecting shore (72, 70) -> island (98, 92) (half-width 2.5m, deck y = 0.85..1.55m)
  const lakeBridge = segmentProjection(x, z, 72, 70, 98, 92);
  if (lakeBridge.rawT >= -0.04 && lakeBridge.rawT <= 1.08 && lakeBridge.dist < 2.5) {
    let bridgeDeckY: number;
    if (lakeBridge.rawT < 0) {
      const t = (lakeBridge.rawT + 0.04) / 0.04;
      bridgeDeckY = baseH * (1 - t) + 0.85 * t;
    } else if (lakeBridge.rawT > 1) {
      const t = (lakeBridge.rawT - 1) / 0.08;
      bridgeDeckY = 0.85 * (1 - t) + baseH * t;
    } else {
      bridgeDeckY = 0.85 + 0.7 * Math.sin(lakeBridge.rawT * Math.PI);
    }
    const edgeT = Math.min(1, (2.5 - lakeBridge.dist) / 0.45);
    const out = baseH * (1 - edgeT) + Math.max(baseH, bridgeDeckY) * edgeT;
    return Number.isFinite(out) ? (Object.is(out, -0) ? 0 : out) : 0;
  }

  // 2. Ruin Chasm Suspension Sky-Bridge connecting Mesa North (-82, -5) -> Mesa South (-82, 14) at y = 11.25m (half-width 2.4m)
  const chasmBridge = segmentProjection(x, z, -82, -5, -82, 14);
  if (chasmBridge.rawT >= -0.05 && chasmBridge.rawT <= 1.05 && chasmBridge.dist < 2.4) {
    let skyDeckY = 11.25;
    if (chasmBridge.rawT < 0) {
      const t = (chasmBridge.rawT + 0.05) / 0.05;
      skyDeckY = baseH * (1 - t) + 11.25 * t;
    } else if (chasmBridge.rawT > 1) {
      const t = (chasmBridge.rawT - 1) / 0.05;
      skyDeckY = 11.25 * (1 - t) + baseH * t;
    }
    const edgeT = Math.min(1, (2.4 - chasmBridge.dist) / 0.4);
    const out = baseH * (1 - edgeT) + Math.max(baseH, skyDeckY) * edgeT;
    return Number.isFinite(out) ? (Object.is(out, -0) ? 0 : out) : 0;
  }

  return baseH;
}

export function getZoneAt(
  x: number,
  z: number,
): { id: 'sanctuary' | 'sakura' | 'lake' | 'ruins' | 'tundra' | 'caldera'; name: string; danger: string } {
  const originDist = Math.hypot(x, z);
  if (originDist <= SANCTUARY_SAFE_RADIUS) {
    return { id: 'sanctuary', name: 'Alun-Alun Sanctuary', danger: 'Zona Aman · Anti-Serangan Mob' };
  }
  if (originDist < 36) {
    return { id: 'sanctuary', name: 'Pinggiran Padang Sakura', danger: 'Zona Awal · Lv.1–3' };
  }
  if (z < -135 || Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z) < 52) {
    return { id: 'caldera', name: 'Kaldera Naga Vulkanik', danger: 'Bahaya Ekstrem · Lv.16+' };
  }
  if ((x < -25 && z > 55) || Math.hypot(x - TUNDRA_CENTER.x, z - TUNDRA_CENTER.z) < 60) {
    return { id: 'tundra', name: 'Tundra Es Utara', danger: 'Zona Beku · Lv.13–15' };
  }
  if ((x > 25 && z > 32) || Math.hypot(x - LAKE_BOSS_CENTER.x, z - LAKE_BOSS_CENTER.z) < 62) {
    return { id: 'lake', name: 'Danau Cahaya & Pulau Terapung', danger: 'Zona Air · Lv.7–10' };
  }
  if (x < 0) {
    return { id: 'ruins', name: 'Ngarai Reruntuhan & Jembatan', danger: 'Zona Kuno · Lv.10–13' };
  }
  return { id: 'sakura', name: 'Hutan Sakura & Kristal', danger: 'Zona Berburu · Lv.4–7' };
}

export function computeGuildBuffs(guildLevel: number): { expBonusPct: number; atkBonusPct: number } {
  const lvl = Math.max(0, Math.min(50, Math.floor(guildLevel)));
  if (lvl <= 0) return { expBonusPct: 0, atkBonusPct: 0 };
  return {
    expBonusPct: Math.min(35, 5 + lvl * 2),
    atkBonusPct: Math.min(25, 3 + Math.floor(lvl * 1.5)),
  };
}

export function computeForgeCost(currentLevel: number): number {
  const lvl = Math.max(1, Math.min(20, Math.floor(currentLevel)));
  return Math.round(75 * Math.pow(lvl, 1.35));
}

export function getEquipmentTier(level: number): { label: string; color: string; glowScale: number } {
  if (level >= 10) return { label: 'Legendaris', color: '#fde047', glowScale: 1.45 };
  if (level >= 6) return { label: 'Epik', color: '#c084fc', glowScale: 1.15 };
  if (level >= 3) return { label: 'Langka', color: '#38bdf8', glowScale: 0.85 };
  return { label: 'Biasa', color: '#cbd5e1', glowScale: 0.55 };
}

export interface QuestStageDef {
  stage: number;
  title: string;
  description: string;
  target: number;
  rewardGold: number;
  rewardXp: number;
}

export const QUEST_STAGES: QuestStageDef[] = [
  {
    stage: 1,
    title: 'Latihan Hutan Sakura',
    description: 'Kalahkan 4 monster di sekitar Alun-Alun atau Hutan Sakura.',
    target: 4,
    rewardGold: 140,
    rewardXp: 120,
  },
  {
    stage: 2,
    title: 'Pemburu Harta Aetheria',
    description: 'Temukan & buka 2 Peti Harta Aether bercahaya [E] di dunia terbuka.',
    target: 2,
    rewardGold: 220,
    rewardXp: 180,
  },
  {
    stage: 3,
    title: 'Penempaan Kesatria',
    description: 'Tempa Senjata atau Zirah minimal ke Lv. 3 di Master Elara [E] atau tombol Tempa [U].',
    target: 3,
    rewardGold: 260,
    rewardXp: 240,
  },
  {
    stage: 4,
    title: 'Taklukkan Aether Wyrm Ignis',
    description: 'Menuju Kawah Naga di Utara dan kalahkan World Boss Ignis (solo atau Co-op!).',
    target: 1,
    rewardGold: 600,
    rewardXp: 500,
  },
];

export function evaluateQuestProgress(input: {
  enemiesDefeated: number;
  chestsOpenedCount: number;
  weaponLevel: number;
  armorLevel: number;
  bossKills: number;
}): { stage: number; title: string; progress: number; target: number; completedAll: boolean } {
  if (input.enemiesDefeated < QUEST_STAGES[0].target) {
    return {
      stage: 1,
      title: QUEST_STAGES[0].title,
      progress: input.enemiesDefeated,
      target: QUEST_STAGES[0].target,
      completedAll: false,
    };
  }
  if (input.chestsOpenedCount < QUEST_STAGES[1].target) {
    return {
      stage: 2,
      title: QUEST_STAGES[1].title,
      progress: input.chestsOpenedCount,
      target: QUEST_STAGES[1].target,
      completedAll: false,
    };
  }
  const bestEquip = Math.max(input.weaponLevel, input.armorLevel);
  if (bestEquip < QUEST_STAGES[2].target) {
    return {
      stage: 3,
      title: QUEST_STAGES[2].title,
      progress: bestEquip,
      target: QUEST_STAGES[2].target,
      completedAll: false,
    };
  }
  if (input.bossKills < QUEST_STAGES[3].target) {
    return {
      stage: 4,
      title: QUEST_STAGES[3].title,
      progress: input.bossKills,
      target: QUEST_STAGES[3].target,
      completedAll: false,
    };
  }
  return {
    stage: 4,
    title: 'Juara Aetheria · Kalahkan Boss & Eksplorasi',
    progress: input.bossKills,
    target: input.bossKills,
    completedAll: true,
  };
}

export function computeCharacterStats(
  classId: ClassId,
  level: number,
  guildLevel = 0,
  weaponLevel = 1,
  armorLevel = 1,
  echoBonus?: { passiveAtkPct?: number; passiveCritBonus?: number },
): ComputedStats {
  const def = CLASS_DEFINITIONS[classId];
  const lvl = Math.max(1, Math.min(99, Math.floor(level)));
  const wLvl = Math.max(1, Math.min(20, Math.floor(weaponLevel)));
  const aLvl = Math.max(1, Math.min(20, Math.floor(armorLevel)));
  const buffs = computeGuildBuffs(guildLevel);
  const echoAtkPct = Math.max(0, Number(echoBonus?.passiveAtkPct) || 0);
  const echoCrit = Math.max(0, Number(echoBonus?.passiveCritBonus) || 0);
  const totalAtkBonusPct = buffs.atkBonusPct + echoAtkPct;
  const rawAtk = def.baseAtk + (lvl - 1) * 5 + (wLvl - 1) * 6;
  return {
    maxHp: Math.round(def.baseHp + (lvl - 1) * 28 + (aLvl - 1) * 32),
    maxMp: Math.round(def.baseMp + (lvl - 1) * 12 + (aLvl - 1) * 5),
    atk: Math.round(rawAtk * (1 + totalAtkBonusPct / 100)),
    def: Math.round(def.baseDef + (lvl - 1) * 3 + (aLvl - 1) * 4),
    critChance: Math.min(0.85, def.baseCrit + (lvl - 1) * 0.005 + (wLvl - 1) * 0.015 + echoCrit),
    moveSpeed: def.moveSpeed,
    expBonusPct: buffs.expBonusPct,
    atkBonusPct: totalAtkBonusPct,
  };
}

export function computeDamage(
  atk: number,
  targetDef: number,
  skillMultiplier: number,
  critChance: number,
  critRoll: number,
  varianceRoll = 0.5,
): { damage: number; isCrit: boolean } {
  const isCrit = critRoll < critChance;
  const mitigation = 100 / (100 + Math.max(0, targetDef) * 2.2);
  const variance = 0.92 + Math.max(0, Math.min(1, varianceRoll)) * 0.16;
  const critMult = isCrit ? 1.65 : 1.0;
  const damage = Math.max(1, Math.round(atk * skillMultiplier * mitigation * critMult * variance));
  return { damage, isCrit };
}

export function xpRequiredForLevel(level: number): number {
  const lvl = Math.max(1, Math.floor(level));
  return Math.round(100 * Math.pow(lvl, 1.38));
}

export function applyXpGain(
  currentLevel: number,
  currentXp: number,
  gain: number,
): { level: number; xp: number; leveledUp: boolean } {
  let level = Math.max(1, Math.floor(currentLevel));
  let xp = Math.max(0, Math.floor(currentXp)) + Math.max(0, Math.floor(gain));
  let leveledUp = false;
  while (level < 99 && xp >= xpRequiredForLevel(level)) {
    xp -= xpRequiredForLevel(level);
    level += 1;
    leveledUp = true;
  }
  return { level, xp, leveledUp };
}

export function guildXpForLevel(level: number): number {
  return Math.round(250 * Math.pow(Math.max(1, level), 1.45));
}

export function applyGuildXp(
  currentLevel: number,
  currentExp: number,
  gain: number,
): { level: number; exp: number; leveledUp: boolean } {
  let level = Math.max(1, Math.floor(currentLevel));
  let exp = Math.max(0, Math.floor(currentExp)) + Math.max(0, Math.floor(gain));
  let leveledUp = false;
  while (level < 50 && exp >= guildXpForLevel(level)) {
    exp -= guildXpForLevel(level);
    level += 1;
    leveledUp = true;
  }
  return { level, exp, leveledUp };
}

export type EnemyArchetypeId =
  | 'slime'
  | 'wolf'
  | 'sentinel'
  | 'golem'
  | 'frostfang'
  | 'tidewarden'
  | 'colossus'
  | 'boss';

export interface EnemyArchetypeConfig {
  id: EnemyArchetypeId;
  name: string;
  title?: string;
  isBoss?: boolean;
  policy: 'swarmer_hop' | 'flanker_orbit' | 'ranged_kite' | 'los_charger' | 'world_boss';
  maxHp: number;
  atk: number;
  def: number;
  speed: number;
  aggroRange: number;
  attackRange: number;
  windupDuration: number;
  attackCooldown: number;
  xpReward: number;
  goldReward: number;
  radius: number;
  primaryColor: string;
  accentColor: string;
}

export const ENEMY_ARCHETYPES: Record<EnemyArchetypeId, EnemyArchetypeConfig> = {
  slime: {
    id: 'slime',
    name: 'Slime Aether',
    policy: 'swarmer_hop',
    maxHp: 145,
    atk: 25,
    def: 7,
    speed: 5.4,
    aggroRange: 20,
    attackRange: 2.6,
    windupDuration: 0.4,
    attackCooldown: 1.25,
    xpReward: 42,
    goldReward: 24,
    radius: 0.9,
    primaryColor: '#38bdf8',
    accentColor: '#e0f2fe',
  },
  wolf: {
    id: 'wolf',
    name: 'Serigala Kristal',
    policy: 'flanker_orbit',
    maxHp: 225,
    atk: 36,
    def: 12,
    speed: 8.2,
    aggroRange: 24,
    attackRange: 3.4,
    windupDuration: 0.42,
    attackCooldown: 1.35,
    xpReward: 68,
    goldReward: 40,
    radius: 1.1,
    primaryColor: '#6366f1',
    accentColor: '#f472b6',
  },
  sentinel: {
    id: 'sentinel',
    name: 'Penjaga Arkan',
    policy: 'ranged_kite',
    maxHp: 210,
    atk: 38,
    def: 13,
    speed: 5.8,
    aggroRange: 27,
    attackRange: 13.5,
    windupDuration: 0.5,
    attackCooldown: 1.65,
    xpReward: 82,
    goldReward: 52,
    radius: 1.05,
    primaryColor: '#a855f7',
    accentColor: '#38bdf8',
  },
  golem: {
    id: 'golem',
    name: 'Golem Reruntuhan',
    policy: 'los_charger',
    maxHp: 420,
    atk: 52,
    def: 24,
    speed: 5.0,
    aggroRange: 25,
    attackRange: 9.0,
    windupDuration: 0.62,
    attackCooldown: 2.15,
    xpReward: 125,
    goldReward: 80,
    radius: 1.65,
    primaryColor: '#64748b',
    accentColor: '#f59e0b',
  },
  frostfang: {
    id: 'frostfang',
    name: 'Frostfang Alpha',
    title: 'Mini-Boss · Hutan Sakura',
    isBoss: true,
    policy: 'flanker_orbit',
    maxHp: 1250,
    atk: 46,
    def: 18,
    speed: 8.6,
    aggroRange: 25,
    attackRange: 5.5,
    windupDuration: 0.52,
    attackCooldown: 1.45,
    xpReward: 260,
    goldReward: 180,
    radius: 1.85,
    primaryColor: '#4338ca',
    accentColor: '#38bdf8',
  },
  tidewarden: {
    id: 'tidewarden',
    name: 'Tide Warden',
    title: 'Mini-Boss · Pulau Danau Cahaya',
    isBoss: true,
    policy: 'ranged_kite',
    maxHp: 1420,
    atk: 48,
    def: 20,
    speed: 5.6,
    aggroRange: 26,
    attackRange: 16.0,
    windupDuration: 0.58,
    attackCooldown: 1.65,
    xpReward: 290,
    goldReward: 200,
    radius: 1.9,
    primaryColor: '#0284c7',
    accentColor: '#67e8f9',
  },
  colossus: {
    id: 'colossus',
    name: 'Aether Colossus',
    title: 'Mini-Boss · Reruntuhan Kristal',
    isBoss: true,
    policy: 'world_boss',
    maxHp: 1850,
    atk: 56,
    def: 26,
    speed: 5.2,
    aggroRange: 25,
    attackRange: 7.5,
    windupDuration: 0.65,
    attackCooldown: 1.85,
    xpReward: 340,
    goldReward: 240,
    radius: 2.35,
    primaryColor: '#4c1d95',
    accentColor: '#fbbf24',
  },
  boss: {
    id: 'boss',
    name: 'Aether Wyrm Ignis',
    title: 'World Boss · Kaldera Naga',
    isBoss: true,
    policy: 'world_boss',
    maxHp: 4800,
    atk: 82,
    def: 30,
    speed: 6.6,
    aggroRange: 30,
    attackRange: 8.5,
    windupDuration: 0.72,
    attackCooldown: 1.85,
    xpReward: 560,
    goldReward: 380,
    radius: 3.2,
    primaryColor: '#dc2626',
    accentColor: '#fbbf24',
  },
};

export type EnemyIntent = 'idle' | 'approach' | 'orbit' | 'retreat' | 'windup' | 'charge' | 'recover';

export function chooseEnemyIntent(params: {
  policy: EnemyArchetypeConfig['policy'];
  distToPlayer: number;
  aggroRange: number;
  attackRange: number;
  cooldownRemaining: number;
  hasAttackToken: boolean;
  provoked?: boolean;
  requireProvocation?: boolean;
}): EnemyIntent {
  const {
    policy,
    distToPlayer,
    aggroRange,
    attackRange,
    cooldownRemaining,
    hasAttackToken,
    provoked = true,
    requireProvocation = false,
  } = params;

  // Neutral / passive open-world mobs stay completely calm until the player attacks them first
  if (requireProvocation && !provoked) return 'idle';
  if (distToPlayer > aggroRange) return 'idle';

  if (policy === 'ranged_kite') {
    if (distToPlayer < 5.5) return 'retreat';
    if (distToPlayer <= attackRange && cooldownRemaining <= 0 && hasAttackToken) return 'windup';
    if (distToPlayer <= attackRange) return 'orbit';
    return 'approach';
  }

  if (policy === 'flanker_orbit') {
    if (distToPlayer <= attackRange && cooldownRemaining <= 0 && hasAttackToken) return 'windup';
    if (distToPlayer < 7.5 && (cooldownRemaining > 0 || !hasAttackToken)) return 'orbit';
    return 'approach';
  }

  if (policy === 'los_charger') {
    if (distToPlayer <= attackRange && distToPlayer >= 3.0 && cooldownRemaining <= 0 && hasAttackToken) {
      return 'windup';
    }
    if (distToPlayer <= attackRange && !hasAttackToken) return 'orbit';
    return 'approach';
  }

  // swarmer_hop and world_boss
  if (distToPlayer <= attackRange && cooldownRemaining <= 0 && hasAttackToken) {
    return 'windup';
  }
  if (distToPlayer <= attackRange + 1.5 && !hasAttackToken) {
    return 'orbit';
  }
  return 'approach';
}

export interface OpenWorldEnemySpawnDef {
  archetype: EnemyArchetypeId;
  x: number;
  z: number;
  eliteAffix?: EliteAffixId;
  biomeVariant?: 'default' | 'tundra';
  animatedGlbKind?: 'purple_wolf' | 'ice_wolf' | 'fire_dragon';
  animatedGlbScale?: number;
  customName?: string;
  customTitle?: string;
}

export const OPEN_WORLD_SPAWN_MIN_SPACING = 22;

/**
 * Widely spaced open-world monster & boss spawn layout.
 * Every non-boss mob sits at least 24m from every other non-boss mob and well outside
 * the 24m Sanctuary Safe Zone so encounters stay 1v1 / 1v2 instead of clumping 5+ mobs.
 */
export const OPEN_WORLD_ENEMY_SPAWNS: readonly OpenWorldEnemySpawnDef[] = [
  // Biome 1: Outskirts of Sanctuary / Starter Meadow (6 spaced Mob-tier monsters cleanly outside 24m Safe Zone)
  { archetype: 'wolf', x: 24, z: -26, animatedGlbKind: 'purple_wolf' },
  { archetype: 'wolf', x: -24, z: -28, animatedGlbKind: 'ice_wolf' },
  { archetype: 'slime', x: 0, z: -38 },
  { archetype: 'wolf', x: 38, z: 6 },
  { archetype: 'slime', x: -38, z: 12 },
  { archetype: 'slime', x: 10, z: 36 },

  // Biome 2: Hutan Sakura & Kristal (spaced Mobs + Boss Frostfang Alpha)
  { archetype: 'wolf', x: 54, z: -38, animatedGlbKind: 'purple_wolf' },
  { archetype: 'slime', x: 74, z: -64 },
  { archetype: 'wolf', x: 76, z: -18, eliteAffix: 'stormhaste', animatedGlbKind: 'ice_wolf' },
  { archetype: 'sentinel', x: 98, z: -78 },
  { archetype: 'sentinel', x: 108, z: -14 },
  { archetype: 'frostfang', x: SAKURA_BOSS_CENTER.x, z: SAKURA_BOSS_CENTER.z },

  // Biome 3: Danau Cahaya Shore & Approaches (spaced Mobs + Boss Tide Warden)
  { archetype: 'slime', x: 56, z: 48 },
  { archetype: 'wolf', x: 48, z: 84, animatedGlbKind: 'ice_wolf' },
  { archetype: 'sentinel', x: 78, z: 70, eliteAffix: 'glacial' },
  { archetype: 'sentinel', x: 148, z: 68 },
  { archetype: 'tidewarden', x: LAKE_BOSS_CENTER.x, z: LAKE_BOSS_CENTER.z },

  // Biome 4: Ngarai Reruntuhan & Twin Mesas (spaced Mobs + Boss Aether Colossus)
  { archetype: 'sentinel', x: -56, z: -36 },
  { archetype: 'wolf', x: -72, z: -68, animatedGlbKind: 'purple_wolf' },
  { archetype: 'golem', x: -86, z: -24, eliteAffix: 'voidshield' },
  { archetype: 'sentinel', x: -78, z: 18, eliteAffix: 'stormhaste' },
  { archetype: 'golem', x: -102, z: -82 },
  { archetype: 'colossus', x: RUINS_BOSS_CENTER.x, z: RUINS_BOSS_CENTER.z },

  // Biome 5: Tundra Es Utara (spaced Ice Armored Wolf & Golem/Sentinel Mobs)
  { archetype: 'wolf', x: -42, z: 102, biomeVariant: 'tundra', animatedGlbKind: 'ice_wolf' },
  { archetype: 'sentinel', x: -72, z: 96, biomeVariant: 'tundra' },
  { archetype: 'wolf', x: -56, z: 132, biomeVariant: 'tundra', eliteAffix: 'voidshield', animatedGlbKind: 'ice_wolf' },
  { archetype: 'golem', x: -96, z: 126, biomeVariant: 'tundra', eliteAffix: 'glacial' },
  { archetype: 'golem', x: -124, z: 112, biomeVariant: 'tundra' },

  // Biome 6: Kaldera Naga Vulkanik & Sky Citadel (spaced Mobs + World Boss Fire Dragon)
  { archetype: 'wolf', x: -42, z: -146, animatedGlbKind: 'purple_wolf' },
  { archetype: 'golem', x: -10, z: -158, eliteAffix: 'emberbrand' },
  { archetype: 'wolf', x: 24, z: -146, animatedGlbKind: 'purple_wolf' },
  { archetype: 'sentinel', x: 54, z: -136, eliteAffix: 'emberbrand' },
  { archetype: 'boss', x: BOSS_ARENA_CENTER.x, z: BOSS_ARENA_CENTER.z },
];

export function getMinPairwiseMobSpacing(spawns: readonly OpenWorldEnemySpawnDef[] = OPEN_WORLD_ENEMY_SPAWNS): number {
  const mobs = spawns.filter((s) => !ENEMY_ARCHETYPES[s.archetype].isBoss);
  let minDist = Infinity;
  for (let i = 0; i < mobs.length; i++) {
    for (let j = i + 1; j < mobs.length; j++) {
      const d = Math.hypot(mobs[i].x - mobs[j].x, mobs[i].z - mobs[j].z);
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
}

export function validateCharacterName(raw: string): { valid: boolean; error?: string; sanitized: string } {
  const sanitized = raw.trim();
  if (sanitized.length < 2) {
    return { valid: false, error: 'Nama karakter minimal 2 karakter.', sanitized };
  }
  if (sanitized.length > 24) {
    return { valid: false, error: 'Nama karakter maksimal 24 karakter.', sanitized };
  }
  if (!/^[a-zA-Z0-9 _-]+$/.test(sanitized)) {
    return { valid: false, error: 'Hanya huruf, angka, spasi, garis bawah, atau tanda hubung.', sanitized };
  }
  return { valid: true, sanitized };
}

export function validateGuildInput(input: {
  name: string;
  tag: string;
  motto: string;
}): { valid: boolean; error?: string; sanitized: { name: string; tag: string; motto: string } } {
  const name = input.name.trim();
  const tag = input.tag.trim().toUpperCase();
  const motto = input.motto.trim();

  if (name.length < 3 || name.length > 28) {
    return { valid: false, error: 'Nama Guild harus 3–28 karakter.', sanitized: { name, tag, motto } };
  }
  if (!/^[a-zA-Z0-9 _-]+$/.test(name)) {
    return { valid: false, error: 'Nama Guild hanya boleh huruf, angka, dan spasi.', sanitized: { name, tag, motto } };
  }
  if (tag.length < 2 || tag.length > 5 || !/^[A-Z0-9]+$/.test(tag)) {
    return { valid: false, error: 'Tag Guild harus 2–5 huruf kapital/angka.', sanitized: { name, tag, motto } };
  }
  if (motto.length < 2 || motto.length > 120) {
    return { valid: false, error: 'Motto Guild harus 2–120 karakter.', sanitized: { name, tag, motto } };
  }
  return { valid: true, sanitized: { name, tag, motto } };
}

export interface EchoSkillDefinition {
  id: 'wolf' | 'sentinel' | 'golem' | 'boss';
  name: string;
  shortName: string;
  color: string;
  cooldown: number;
  damageMultiplier: number;
  staggerDamage: number;
  radius: number;
}

export const ECHO_DEFINITIONS: Record<'wolf' | 'sentinel' | 'golem' | 'boss', EchoSkillDefinition> = {
  wolf: {
    id: 'wolf',
    name: 'Echo: Serigala Kristal',
    shortName: 'Serigala',
    color: '#818cf8',
    cooldown: 7.5,
    damageMultiplier: 2.35,
    staggerDamage: 48,
    radius: 6.2,
  },
  sentinel: {
    id: 'sentinel',
    name: 'Echo: Penjaga Arkan',
    shortName: 'Arkan',
    color: '#c084fc',
    cooldown: 8.0,
    damageMultiplier: 2.55,
    staggerDamage: 42,
    radius: 7.5,
  },
  golem: {
    id: 'golem',
    name: 'Echo: Golem Reruntuhan',
    shortName: 'Golem',
    color: '#f59e0b',
    cooldown: 9.0,
    damageMultiplier: 2.8,
    staggerDamage: 78,
    radius: 6.8,
  },
  boss: {
    id: 'boss',
    name: 'Echo: Aether Wyrm Ignis',
    shortName: 'Ignis',
    color: '#fb7185',
    cooldown: 10.5,
    damageMultiplier: 3.6,
    staggerDamage: 95,
    radius: 8.6,
  },
};

export const CLASS_ELEMENTS: Record<ClassId, ElementId> = {
  bladeweaver: 'aero',
  arcanist: 'arcane',
  valkyrie: 'solar',
  shadowblade: 'umbral',
};

export const ELEMENT_COLORS: Record<ElementId, string> = {
  aero: '#34d399',
  arcane: '#a78bfa',
  solar: '#fbbf24',
  umbral: '#f43f5e',
  cryo: '#38bdf8',
  pyro: '#f97316',
};

export const ELEMENT_LABELS: Record<ElementId, string> = {
  aero: 'Aero',
  arcane: 'Arcane',
  solar: 'Solar',
  umbral: 'Umbral',
  cryo: 'Cryo',
  pyro: 'Pyro',
};

export interface ElementalReactionResult {
  id: ElementReactionId;
  label: string;
  damageMultiplier: number;
  bonusStagger: number;
  aoeRadius: number;
  color: string;
}

export function resolveElementalReaction(
  primer: ElementId | null | undefined,
  trigger: ElementId,
): ElementalReactionResult | null {
  if (!primer || primer === trigger) return null;

  const has = (el: ElementId) => primer === el || trigger === el;
  const hasThermalHot = has('solar') || has('pyro');

  if (has('aero')) {
    return {
      id: 'tempest_swirl',
      label: 'TEMPEST SWIRL!',
      damageMultiplier: 1.45,
      bonusStagger: 34,
      aoeRadius: 6.2,
      color: '#34d399',
    };
  }

  if (hasThermalHot && has('cryo')) {
    return {
      id: 'melt_cataclysm',
      label: 'MELT CATACLYSM!',
      damageMultiplier: 1.75,
      bonusStagger: 42,
      aoeRadius: 5.4,
      color: '#fb923c',
    };
  }

  if (hasThermalHot && (has('arcane') || (has('solar') && has('pyro')))) {
    return {
      id: 'solar_flare',
      label: 'SOLAR OVERLOAD!',
      damageMultiplier: 1.6,
      bonusStagger: 52,
      aoeRadius: 5.8,
      color: '#fbbf24',
    };
  }

  return {
    id: 'eclipse_shatter',
    label: 'ECLIPSE SHATTER!',
    damageMultiplier: 1.65,
    bonusStagger: 46,
    aoeRadius: 5.5,
    color: '#c084fc',
  };
}

export interface EliteAffixDefinition {
  id: EliteAffixId;
  label: string;
  color: string;
  hpMult: number;
  atkMult: number;
  speedMult: number;
  rewardMult: number;
  element: ElementId;
}

export const ELITE_AFFIX_DEFINITIONS: Record<EliteAffixId, EliteAffixDefinition> = {
  glacial: {
    id: 'glacial',
    label: 'Frost-Aura',
    color: '#38bdf8',
    hpMult: 1.75,
    atkMult: 1.25,
    speedMult: 1.05,
    rewardMult: 2.1,
    element: 'cryo',
  },
  emberbrand: {
    id: 'emberbrand',
    label: 'Berserker',
    color: '#f97316',
    hpMult: 1.65,
    atkMult: 1.4,
    speedMult: 1.18,
    rewardMult: 2.2,
    element: 'pyro',
  },
  voidshield: {
    id: 'voidshield',
    label: 'Aether-Shielded',
    color: '#a855f7',
    hpMult: 1.9,
    atkMult: 1.22,
    speedMult: 1.0,
    rewardMult: 2.3,
    element: 'umbral',
  },
  stormhaste: {
    id: 'stormhaste',
    label: 'Blink-Stalker',
    color: '#2dd4bf',
    hpMult: 1.6,
    atkMult: 1.32,
    speedMult: 1.3,
    rewardMult: 2.2,
    element: 'aero',
  },
};

export interface EchoRelicBonuses {
  echoId: EchoId;
  level: number;
  damageMultiplier: number;
  cooldown: number;
  staggerDamage: number;
  radius: number;
  passiveAtkPct: number;
  passiveCritBonus: number;
}

const ECHO_BASE_PASSIVE_ATK_PCT: Record<EchoId, number> = {
  wolf: 3,
  sentinel: 4,
  golem: 5,
  boss: 7,
};

export function computeEchoRelicBonuses(echoId: EchoId, rawLevel = 1): EchoRelicBonuses {
  const safeId: EchoId = echoId in ECHO_DEFINITIONS ? echoId : 'wolf';
  const def = ECHO_DEFINITIONS[safeId];
  const parsed = Number.isFinite(rawLevel) ? Math.floor(rawLevel) : 1;
  const level = Math.max(1, Math.min(5, parsed));
  const baseAtkPct = ECHO_BASE_PASSIVE_ATK_PCT[safeId];

  return {
    echoId: safeId,
    level,
    damageMultiplier: Math.round(def.damageMultiplier * (1 + (level - 1) * 0.12) * 100) / 100,
    cooldown: Math.round(def.cooldown * (1 - (level - 1) * 0.05) * 100) / 100,
    staggerDamage: Math.round(def.staggerDamage * (1 + (level - 1) * 0.1)),
    radius: def.radius,
    passiveAtkPct: (level - 1) * 3 + baseAtkPct,
    passiveCritBonus: Math.round(level * 0.02 * 1000) / 1000,
  };
}

export const ABYSS_RANK_ORDER: Record<AbyssRank, number> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
  SSS: 5,
};

export function computeAbyssRank(params: {
  cleared: boolean;
  elapsedSeconds: number;
  deaths?: number;
}): { rank: AbyssRank; goldReward: number; xpReward: number } {
  if (!params.cleared) {
    return { rank: 'C', goldReward: 60, xpReward: 90 };
  }
  const elapsed = Math.max(0, Number(params.elapsedSeconds) || 0);
  const deaths = Math.max(0, Math.floor(Number(params.deaths) || 0));
  const t = elapsed + deaths * 20;
  if (t <= 85) return { rank: 'SSS', goldReward: 620, xpReward: 850 };
  if (t <= 120) return { rank: 'S', goldReward: 460, xpReward: 640 };
  if (t <= 155) return { rank: 'A', goldReward: 340, xpReward: 480 };
  if (t <= 185) return { rank: 'B', goldReward: 240, xpReward: 340 };
  return { rank: 'C', goldReward: 150, xpReward: 220 };
}

export interface SquadPresetMember {
  name: string;
  classId: ClassId;
  appearance: CharacterAppearance;
}

const RESONATOR_ALLY_PRESETS: Record<ClassId, SquadPresetMember> = {
  bladeweaver: {
    name: 'Kaelen',
    classId: 'bladeweaver',
    appearance: {
      gender: 'male',
      modelFormat: 'vrm',
      vrmTintEnabled: true,
      hairStyle: 'spiky',
      hairColor: '#1a243b',
      hairHighlight: '#38bdf8',
      eyeStyle: 'sharp',
      eyeColor: '#38bdf8',
      skinTone: '#fde0c8',
      outfitStyle: 'ronin',
      primaryColor: '#16253f',
      secondaryColor: '#e5b869',
      accessory: 'scarf',
      auraColor: '#38bdf8',
      heightScale: 1.02,
      buildScale: 0.98,
    },
  },
  arcanist: {
    name: 'Lyra',
    classId: 'arcanist',
    appearance: {
      gender: 'female',
      modelFormat: 'vrm',
      vrmTintEnabled: true,
      hairStyle: 'flowing',
      hairColor: '#d946ef',
      hairHighlight: '#67e8f9',
      eyeStyle: 'mystic',
      eyeColor: '#e879f9',
      skinTone: '#ffead8',
      outfitStyle: 'arcanerobe',
      primaryColor: '#311b6b',
      secondaryColor: '#a78bfa',
      accessory: 'wings',
      auraColor: '#c084fc',
      heightScale: 0.98,
      buildScale: 0.94,
    },
  },
  valkyrie: {
    name: 'Aurelia',
    classId: 'valkyrie',
    appearance: {
      gender: 'female',
      modelFormat: 'vrm',
      vrmTintEnabled: true,
      hairStyle: 'ponytail',
      hairColor: '#f1f5f9',
      hairHighlight: '#fde047',
      eyeStyle: 'bright',
      eyeColor: '#f59e0b',
      skinTone: '#fde0c8',
      outfitStyle: 'skyknight',
      primaryColor: '#f8f4e6',
      secondaryColor: '#fbbf24',
      accessory: 'halo',
      auraColor: '#fbbf24',
      heightScale: 1.04,
      buildScale: 1.0,
    },
  },
  shadowblade: {
    name: 'Kuro',
    classId: 'shadowblade',
    appearance: {
      gender: 'male',
      modelFormat: 'vrm',
      vrmTintEnabled: true,
      hairStyle: 'crest',
      hairColor: '#0f172a',
      hairHighlight: '#fb7185',
      eyeStyle: 'sharp',
      eyeColor: '#f43f5e',
      skinTone: '#f8d7be',
      outfitStyle: 'shadowcloak',
      primaryColor: '#181826',
      secondaryColor: '#f43f5e',
      accessory: 'cape',
      auraColor: '#f43f5e',
      heightScale: 1.0,
      buildScale: 0.96,
    },
  },
};

export function buildResonatorSquad(
  mainName: string,
  mainClass: ClassId,
  mainAppearance: CharacterAppearance,
): [SquadPresetMember, SquadPresetMember, SquadPresetMember] {
  const allClasses: ClassId[] = ['bladeweaver', 'arcanist', 'valkyrie', 'shadowblade'];
  const others = allClasses.filter((c) => c !== mainClass);
  return [
    { name: mainName, classId: mainClass, appearance: mainAppearance },
    RESONATOR_ALLY_PRESETS[others[0]],
    RESONATOR_ALLY_PRESETS[others[1]],
  ];
}

export function applyVibrationDamage(
  currentStagger: number,
  maxStagger: number,
  amount: number,
): { nextStagger: number; broken: boolean } {
  if (currentStagger <= 0) return { nextStagger: 0, broken: false };
  const next = Math.max(0, currentStagger - Math.max(0, amount));
  return {
    nextStagger: next,
    broken: next === 0 && maxStagger > 0,
  };
}

export function computeParryResult(
  atk: number,
  enemyMaxStagger: number,
  isBoss: boolean,
): { damage: number; staggerBreak: number; concertoGain: number; forteGain: number } {
  return {
    damage: Math.round(atk * 1.95),
    staggerBreak: Math.round(enemyMaxStagger * (isBoss ? 0.45 : 0.72)),
    concertoGain: 32,
    forteGain: 28,
  };
}

const VALID_HAIR_STYLES = new Set(['spiky', 'flowing', 'twintails', 'ponytail', 'bob', 'crest']);
const VALID_EYE_STYLES = new Set(['sharp', 'bright', 'calm', 'mystic']);
const VALID_OUTFIT_STYLES = new Set(['skyknight', 'ronin', 'arcanerobe', 'shadowcloak']);
const VALID_ACCESSORIES = new Set(['none', 'wings', 'cape', 'halo', 'scarf', 'nekomimi']);

export function sanitizeAppearance(app: Partial<CharacterAppearance> | null | undefined): CharacterAppearance {
  const raw = app && typeof app === 'object' ? app : {};
  const clampScale = (v: unknown) => Math.round(Math.min(1.2, Math.max(0.85, Number(v) || 1)) * 100) / 100;
  const safeHex = (v: unknown, fallback: string) =>
    typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
  const pickEnum = <T extends string>(val: unknown, valid: Set<string>, fallback: T): T =>
    typeof val === 'string' && valid.has(val) ? (val as T) : fallback;

  return {
    gender: raw.gender === 'male' ? 'male' : 'female',
    modelFormat: raw.modelFormat === 'glb' ? 'glb' : 'vrm',
    vrmTintEnabled: Boolean(raw.vrmTintEnabled),
    hairStyle: pickEnum(raw.hairStyle, VALID_HAIR_STYLES, 'spiky'),
    hairColor: safeHex(raw.hairColor, '#1f2b4d'),
    hairHighlight: safeHex(raw.hairHighlight, '#5ec8ff'),
    eyeStyle: pickEnum(raw.eyeStyle, VALID_EYE_STYLES, 'sharp'),
    eyeColor: safeHex(raw.eyeColor, '#38bdf8'),
    ...(typeof raw.eyeColorSecondary === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.eyeColorSecondary)
      ? { eyeColorSecondary: raw.eyeColorSecondary }
      : {}),
    skinTone: safeHex(raw.skinTone, '#fde0c8'),
    outfitStyle: pickEnum(raw.outfitStyle, VALID_OUTFIT_STYLES, 'skyknight'),
    primaryColor: safeHex(raw.primaryColor, '#1e3a5f'),
    secondaryColor: safeHex(raw.secondaryColor, '#e5b869'),
    accessory: pickEnum(raw.accessory, VALID_ACCESSORIES, 'cape'),
    auraColor: safeHex(raw.auraColor, '#38bdf8'),
    heightScale: clampScale(raw.heightScale),
    buildScale: clampScale(raw.buildScale),
  };
}
