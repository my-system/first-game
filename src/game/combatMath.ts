import type {
  CharacterAppearance,
  ClassDefinition,
  ClassId,
  ComputedStats,
} from '../types/game';

export const WORLD_PLAYABLE_RADIUS = 96;
export const BOSS_ARENA_CENTER = { x: 0, z: -66 };
export const SANCTUARY_CENTER = { x: 0, z: 0 };

export const CLASS_DEFINITIONS: Record<ClassId, ClassDefinition> = {
  bladeweaver: {
    id: 'bladeweaver',
    name: 'Bladeweaver',
    title: 'Ksatria Pedang Langit',
    weaponName: 'Katana Aether',
    description: 'Serangan kombo cepat jarak dekat dengan tebasan angin dan tebasan badai area.',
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
    weaponName: 'Tongkat Bintang',
    description: 'Menembakkan proyektil Aether jarak jauh, hujan meteor, dan aura pemulihan tim.',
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
        name: 'Ledakan Arkan',
        roleClue: 'Area Sihir',
        mpCost: 22,
        cooldown: 4.0,
        damageMultiplier: 2.0,
        range: 10.0,
        radius: 5.5,
        effectType: 'slash_nova',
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
    weaponName: 'Tombak Surya',
    description: 'Daya tahan tinggi, jangkauan tombak luas, dan serangan lompatan penghancur.',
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
        name: 'Sumpah Perisai',
        roleClue: 'Heal Diri',
        mpCost: 22,
        cooldown: 9.0,
        damageMultiplier: 0,
        range: 5.0,
        radius: 5.0,
        effectType: 'heal_aura',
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
    weaponName: 'Belati Kembar',
    description: 'Gerakan sangat lincah, tingkat kritikal tertinggi, dan kombo kilat mematikan.',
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
        name: 'Teratai Gelap',
        roleClue: 'Ledakan Kritikal',
        mpCost: 38,
        cooldown: 10.0,
        damageMultiplier: 3.55,
        range: 6.0,
        radius: 6.4,
        effectType: 'meteor_burst',
        vfxColor: '#f43f5e',
      },
    ],
  },
};

export function groundHeightAt(x: number, z: number): number {
  const distFromOrigin = Math.hypot(x, z);

  // Smooth Sanctuary Plaza plateau around spawn (0, 0)
  const plazaBlend = Math.min(1, Math.max(0, (distFromOrigin - 13) / 10));

  // Gentle rolling anime hills
  const hills =
    (Math.sin(x * 0.055) * Math.cos(z * 0.055) * 2.1 +
      Math.sin((x + z) * 0.032) * 1.45 +
      Math.cos(x * 0.09 - z * 0.07) * 0.55) *
    plazaBlend;

  // Boss caldera arena centered at (0, -66): flat circular floor at y = 0.6
  const distFromBoss = Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z);
  let h = hills;
  if (distFromBoss < 24) {
    const calderaT = Math.min(1, Math.max(0, (distFromBoss - 16) / 8));
    h = 0.6 * (1 - calderaT) + hills * calderaT;
  }

  // Sunlit lake shallow basin at (+44, +36)
  const distFromLake = Math.hypot(x - 44, z - 36);
  if (distFromLake < 22) {
    const lakeFactor = Math.max(0, 1 - distFromLake / 22);
    h -= lakeFactor * lakeFactor * 2.4;
  }

  // Natural scenic mountain cliff perimeter beyond radius 88m (never a floating box wall!)
  if (distFromOrigin > 88) {
    const rim = (distFromOrigin - 88) / 14;
    const ridgeNoise = 1 + 0.25 * Math.sin(Math.atan2(z, x) * 9);
    h += rim * rim * 7.5 * ridgeNoise;
  }

  return h;
}

export function getZoneAt(x: number, z: number): { id: string; name: string; danger: string } {
  if (Math.hypot(x, z) < 22) {
    return { id: 'sanctuary', name: 'Alun-Alun Aetheria', danger: 'Zona Aman' };
  }
  if (Math.hypot(x - BOSS_ARENA_CENTER.x, z - BOSS_ARENA_CENTER.z) < 25) {
    return { id: 'caldera', name: 'Kawah Naga Ignis', danger: 'World Boss' };
  }
  if (Math.hypot(x - 44, z - 36) < 26) {
    return { id: 'lake', name: 'Danau Cahaya', danger: 'Lv. 2–4' };
  }
  if (x >= 0 && z < 20) {
    return { id: 'sakura', name: 'Hutan Sakura', danger: 'Lv. 1–3' };
  }
  return { id: 'ruins', name: 'Reruntuhan Kristal', danger: 'Lv. 3–6' };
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
): ComputedStats {
  const def = CLASS_DEFINITIONS[classId];
  const lvl = Math.max(1, Math.min(99, Math.floor(level)));
  const wLvl = Math.max(1, Math.min(20, Math.floor(weaponLevel)));
  const aLvl = Math.max(1, Math.min(20, Math.floor(armorLevel)));
  const buffs = computeGuildBuffs(guildLevel);
  const rawAtk = def.baseAtk + (lvl - 1) * 5 + (wLvl - 1) * 6;
  return {
    maxHp: Math.round(def.baseHp + (lvl - 1) * 28 + (aLvl - 1) * 32),
    maxMp: Math.round(def.baseMp + (lvl - 1) * 12 + (aLvl - 1) * 5),
    atk: Math.round(rawAtk * (1 + buffs.atkBonusPct / 100)),
    def: Math.round(def.baseDef + (lvl - 1) * 3 + (aLvl - 1) * 4),
    critChance: Math.min(0.75, def.baseCrit + (lvl - 1) * 0.005 + (wLvl - 1) * 0.015),
    moveSpeed: def.moveSpeed,
    expBonusPct: buffs.expBonusPct,
    atkBonusPct: buffs.atkBonusPct,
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

export type EnemyArchetypeId = 'slime' | 'wolf' | 'sentinel' | 'golem' | 'boss';

export interface EnemyArchetypeConfig {
  id: EnemyArchetypeId;
  name: string;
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
    maxHp: 95,
    atk: 16,
    def: 4,
    speed: 4.5,
    aggroRange: 17,
    attackRange: 2.6,
    windupDuration: 0.45,
    attackCooldown: 1.6,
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
    maxHp: 145,
    atk: 24,
    def: 8,
    speed: 7.2,
    aggroRange: 21,
    attackRange: 3.4,
    windupDuration: 0.48,
    attackCooldown: 1.85,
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
    maxHp: 135,
    atk: 26,
    def: 9,
    speed: 5.0,
    aggroRange: 24,
    attackRange: 13.5,
    windupDuration: 0.6,
    attackCooldown: 2.3,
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
    maxHp: 260,
    atk: 36,
    def: 18,
    speed: 4.2,
    aggroRange: 22,
    attackRange: 9.0,
    windupDuration: 0.72,
    attackCooldown: 2.9,
    xpReward: 125,
    goldReward: 80,
    radius: 1.65,
    primaryColor: '#64748b',
    accentColor: '#f59e0b',
  },
  boss: {
    id: 'boss',
    name: 'Aether Wyrm Ignis',
    policy: 'world_boss',
    maxHp: 1800,
    atk: 46,
    def: 20,
    speed: 5.4,
    aggroRange: 26,
    attackRange: 8.5,
    windupDuration: 0.85,
    attackCooldown: 2.6,
    xpReward: 480,
    goldReward: 320,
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
}): EnemyIntent {
  const { policy, distToPlayer, aggroRange, attackRange, cooldownRemaining, hasAttackToken } = params;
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
    return 'approach';
  }

  // swarmer_hop and world_boss
  if (distToPlayer <= attackRange && cooldownRemaining <= 0 && hasAttackToken) {
    return 'windup';
  }
  return 'approach';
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
      hairStyle: 'flowing',
      hairColor: '#e2e8f0',
      hairHighlight: '#c084fc',
      eyeStyle: 'mystic',
      eyeColor: '#a78bfa',
      skinTone: '#ffead8',
      outfitStyle: 'arcanerobe',
      primaryColor: '#2e1d4a',
      secondaryColor: '#e9d5ff',
      accessory: 'halo',
      auraColor: '#c084fc',
      heightScale: 0.98,
      buildScale: 0.94,
    },
  },
  valkyrie: {
    name: 'Aurelia',
    classId: 'valkyrie',
    appearance: {
      hairStyle: 'ponytail',
      hairColor: '#f5d0a9',
      hairHighlight: '#fde047',
      eyeStyle: 'bright',
      eyeColor: '#f59e0b',
      skinTone: '#fde0c8',
      outfitStyle: 'skyknight',
      primaryColor: '#7c1d2e',
      secondaryColor: '#fbbf24',
      accessory: 'wings',
      auraColor: '#f59e0b',
      heightScale: 1.04,
      buildScale: 1.0,
    },
  },
  shadowblade: {
    name: 'Kuro',
    classId: 'shadowblade',
    appearance: {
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

export function sanitizeAppearance(app: CharacterAppearance): CharacterAppearance {
  const clampScale = (v: number) => Math.round(Math.min(1.2, Math.max(0.85, Number(v) || 1)) * 100) / 100;
  const safeHex = (v: string, fallback: string) => (/^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback);
  return {
    hairStyle: app.hairStyle,
    hairColor: safeHex(app.hairColor, '#1f2b4d'),
    hairHighlight: safeHex(app.hairHighlight, '#5ec8ff'),
    eyeStyle: app.eyeStyle,
    eyeColor: safeHex(app.eyeColor, '#38bdf8'),
    skinTone: safeHex(app.skinTone, '#fde0c8'),
    outfitStyle: app.outfitStyle,
    primaryColor: safeHex(app.primaryColor, '#1e3a5f'),
    secondaryColor: safeHex(app.secondaryColor, '#e5b869'),
    accessory: app.accessory,
    auraColor: safeHex(app.auraColor, '#38bdf8'),
    heightScale: clampScale(app.heightScale),
    buildScale: clampScale(app.buildScale),
  };
}
