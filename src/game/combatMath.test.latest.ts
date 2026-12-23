import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABYSS_RANK_ORDER,
  ABYSSAL_RIFT_CENTER,
  applyGuildXp,
  applyVibrationDamage,
  applyXpGain,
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
  computeForgeCost,
  computeParryResult,
  computeTimeSlowDilation,
  consumeDashCharge,
  createInitialDashState,
  DASH_CHAIN_LOCKOUT_SECONDS,
  DASH_IDLE_RECHARGE_SECONDS,
  ECHO_DEFINITIONS,
  ELEMENT_COLORS,
  ELEMENT_LABELS,
  ELITE_AFFIX_DEFINITIONS,
  ENEMY_ARCHETYPES,
  evaluateQuestProgress,
  getDashCooldownDuration,
  getDifficultyCombatRules,
  getDifficultyMultipliers,
  getEquipmentTier,
  getMinPairwiseMobSpacing,
  getZoneAt,
  groundHeightAt,
  isInSafeZone,
  isPerfectDodgeWindow,
  LAKE_BOSS_CENTER,
  MAX_DASH_CHARGES,
  OPEN_WORLD_ENEMY_SPAWNS,
  OPEN_WORLD_SPAWN_MIN_SPACING,
  pushPointOutsideSafeZone,
  refundDashChargeOnPerfectDodge,
  resolveElementalReaction,
  RUINS_BOSS_CENTER,
  SAKURA_BOSS_CENTER,
  SANCTUARY_SAFE_RADIUS,
  sanitizeAppearance,
  terrainHeightAt,
  tickDashRecovery,
  TUNDRA_CENTER,
  validateCharacterName,
  validateGuildInput,
  WAYPOINT_DEFINITIONS,
  WORLD_PLAYABLE_RADIUS,
  WUWA_SLOWMO_DURATION,
  xpRequiredForLevel,
} from './combatMath';
import { DEFAULT_APPEARANCE, DEFAULT_CHARACTER } from '../types/game';

test('Sanctuary spawn is flat and Boss Caldera arena has sunken crater, rim, and walkable pass', () => {
  assert.equal(WORLD_PLAYABLE_RADIUS, 260);
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(5, 5), 0);
  assert.equal(groundHeightAt(ABYSSAL_RIFT_CENTER.x, ABYSSAL_RIFT_CENTER.z), 0);

  assert.ok(Math.hypot(BOSS_ARENA_CENTER.x, BOSS_ARENA_CENTER.z) > 185, 'Ignis arena should be >185m from origin');
  const bossFloor = groundHeightAt(BOSS_ARENA_CENTER.x, BOSS_ARENA_CENTER.z);
  assert.ok(Math.abs(bossFloor - -1.6) < 0.05, `Expected sunken caldera floor -1.6, got ${bossFloor}`);
  const calderaRim = groundHeightAt(33, BOSS_ARENA_CENTER.z);
  assert.ok(calderaRim > 5.0, `Expected caldera rim > 5m, got ${calderaRim}`);
  const calderaSouthPass = groundHeightAt(0, -170);
  assert.ok(calderaSouthPass < 1.5 && calderaSouthPass > -1.7, `Southern entrance pass should be walkable, got ${calderaSouthPass}`);

  const rimHeight = groundHeightAt(268, 0);
  assert.ok(rimHeight > 10, 'Outer perimeter beyond 248m should rise into natural cliffs');
});

test('Zone detection maps coordinates across all 6 level-tiered open-world biomes', () => {
  assert.equal(getZoneAt(0, 0).id, 'sanctuary');
  assert.equal(getZoneAt(BOSS_ARENA_CENTER.x, BOSS_ARENA_CENTER.z).id, 'caldera');
  assert.equal(getZoneAt(LAKE_BOSS_CENTER.x, LAKE_BOSS_CENTER.z).id, 'lake');
  assert.equal(getZoneAt(TUNDRA_CENTER.x, TUNDRA_CENTER.z).id, 'tundra');
  assert.equal(getZoneAt(SAKURA_BOSS_CENTER.x, SAKURA_BOSS_CENTER.z).id, 'sakura');
  assert.equal(getZoneAt(RUINS_BOSS_CENTER.x, RUINS_BOSS_CENTER.z).id, 'ruins');
});

test('Character stats scale with level, guild bonuses, and forged weapon/armor levels', () => {
  const lv1 = computeCharacterStats('bladeweaver', 1, 0, 1, 1);
  const lv5NoGuild = computeCharacterStats('bladeweaver', 5, 0, 1, 1);
  const lv5WithGuild = computeCharacterStats('bladeweaver', 5, 4, 1, 1);
  const forged = computeCharacterStats('bladeweaver', 5, 4, 5, 4);

  assert.ok(lv5NoGuild.maxHp > lv1.maxHp);
  assert.ok(lv5NoGuild.atk > lv1.atk);
  assert.ok(lv5WithGuild.atk > lv5NoGuild.atk);
  assert.ok(lv5WithGuild.expBonusPct > 0);
  assert.ok(forged.atk > lv5WithGuild.atk);
  assert.ok(forged.maxHp > lv5WithGuild.maxHp);
  assert.ok(forged.critChance > lv5WithGuild.critChance);
});

test('Forge cost and rarity tiers scale monotonically', () => {
  assert.ok(computeForgeCost(2) > computeForgeCost(1));
  assert.ok(computeForgeCost(5) > computeForgeCost(3));
  assert.equal(getEquipmentTier(1).label, 'Biasa');
  assert.equal(getEquipmentTier(3).label, 'Langka');
  assert.equal(getEquipmentTier(6).label, 'Epik');
  assert.equal(getEquipmentTier(10).label, 'Legendaris');
});

test('Multi-stage quest chain advances cleanly through combat, chests, forge, and boss kill', () => {
  const s1 = evaluateQuestProgress({ enemiesDefeated: 2, chestsOpenedCount: 0, weaponLevel: 1, armorLevel: 1, bossKills: 0 });
  assert.equal(s1.stage, 1);
  assert.equal(s1.progress, 2);

  const s2 = evaluateQuestProgress({ enemiesDefeated: 5, chestsOpenedCount: 1, weaponLevel: 1, armorLevel: 1, bossKills: 0 });
  assert.equal(s2.stage, 2);
  assert.equal(s2.progress, 1);

  const s3 = evaluateQuestProgress({ enemiesDefeated: 5, chestsOpenedCount: 2, weaponLevel: 2, armorLevel: 1, bossKills: 0 });
  assert.equal(s3.stage, 3);
  assert.equal(s3.progress, 2);

  const s4 = evaluateQuestProgress({ enemiesDefeated: 5, chestsOpenedCount: 2, weaponLevel: 3, armorLevel: 1, bossKills: 0 });
  assert.equal(s4.stage, 4);
  assert.equal(s4.completedAll, false);

  const done = evaluateQuestProgress({ enemiesDefeated: 5, chestsOpenedCount: 2, weaponLevel: 3, armorLevel: 1, bossKills: 1 });
  assert.equal(done.completedAll, true);
});

test('Resonator squad builds 3 distinct classes and Vibration/Parry math breaks enemy posture cleanly', () => {
  const squad = buildResonatorSquad('Kaelen', 'bladeweaver', DEFAULT_APPEARANCE);
  assert.equal(squad.length, 3);
  assert.equal(new Set(squad.map((m) => m.classId)).size, 3);

  const hit1 = applyVibrationDamage(100, 100, 60);
  assert.equal(hit1.nextStagger, 40);
  assert.equal(hit1.broken, false);
  const hit2 = applyVibrationDamage(hit1.nextStagger, 100, 50);
  assert.equal(hit2.nextStagger, 0);
  assert.equal(hit2.broken, true);

  const parryBoss = computeParryResult(40, 200, true);
  const parryMob = computeParryResult(40, 100, false);
  assert.ok(parryBoss.damage > 40);
  assert.ok(parryBoss.staggerBreak >= 80);
  assert.ok(parryMob.staggerBreak >= 70);
  assert.ok(ECHO_DEFINITIONS.boss.damageMultiplier > ECHO_DEFINITIONS.wolf.damageMultiplier);
});

test('Damage formula applies defense mitigation and critical multiplier', () => {
  const normal = computeDamage(50, 10, 1.0, 0.2, 0.9, 0.5);
  const crit = computeDamage(50, 10, 1.0, 0.2, 0.05, 0.5);
  const tankHit = computeDamage(50, 80, 1.0, 0.2, 0.9, 0.5);

  assert.equal(normal.isCrit, false);
  assert.equal(crit.isCrit, true);
  assert.ok(crit.damage > normal.damage);
  assert.ok(tankHit.damage < normal.damage);
  assert.ok(tankHit.damage >= 1);
});

test('XP and Guild XP curves level up cleanly with remainder preserved', () => {
  const req1 = xpRequiredForLevel(1);
  const res = applyXpGain(1, 0, req1 + 25);
  assert.equal(res.level, 2);
  assert.equal(res.xp, 25);
  assert.equal(res.leveledUp, true);

  const gRes = applyGuildXp(1, 0, 300);
  assert.equal(gRes.level, 2);
  assert.equal(gRes.leveledUp, true);
});

test('Enemy AI policies diverge genuinely across archetypes', () => {
  // Ranged kiter retreats when player gets too close
  assert.equal(
    chooseEnemyIntent({
      policy: 'ranged_kite',
      distToPlayer: 3.5,
      aggroRange: 24,
      attackRange: 13.5,
      cooldownRemaining: 0,
      hasAttackToken: true,
    }),
    'retreat',
  );
  // Ranged kiter respects the 1-2 concurrent attacker token cap (orbits when lacking token, fires with token)
  assert.equal(
    chooseEnemyIntent({
      policy: 'ranged_kite',
      distToPlayer: 10.0,
      aggroRange: 24,
      attackRange: 13.5,
      cooldownRemaining: 0,
      hasAttackToken: false,
    }),
    'orbit',
  );
  assert.equal(
    chooseEnemyIntent({
      policy: 'ranged_kite',
      distToPlayer: 10.0,
      aggroRange: 24,
      attackRange: 13.5,
      cooldownRemaining: 0,
      hasAttackToken: true,
    }),
    'windup',
  );
  // Neutral / unprovoked open-world mobs NEVER chase or attack until the player hits them first
  assert.equal(
    chooseEnemyIntent({
      policy: 'swarmer_hop',
      distToPlayer: 1.5,
      aggroRange: 24,
      attackRange: 3.0,
      cooldownRemaining: 0,
      hasAttackToken: true,
      requireProvocation: true,
      provoked: false,
    }),
    'idle',
  );
  assert.equal(
    chooseEnemyIntent({
      policy: 'ranged_kite',
      distToPlayer: 8.0,
      aggroRange: 27,
      attackRange: 13.5,
      cooldownRemaining: 0,
      hasAttackToken: true,
      requireProvocation: true,
      provoked: false,
    }),
    'idle',
  );
  assert.equal(
    chooseEnemyIntent({
      policy: 'swarmer_hop',
      distToPlayer: 2.0,
      aggroRange: 24,
      attackRange: 3.0,
      cooldownRemaining: 0,
      hasAttackToken: true,
      requireProvocation: true,
      provoked: true,
    }),
    'windup',
  );
  // Flanker orbits when on cooldown or lacking melee attack token at mid-range
  assert.equal(
    chooseEnemyIntent({
      policy: 'flanker_orbit',
      distToPlayer: 5.5,
      aggroRange: 21,
      attackRange: 3.4,
      cooldownRemaining: 1.2,
      hasAttackToken: false,
    }),
    'orbit',
  );
  // LOS charger triggers windup in mid-range window with attack token
  assert.equal(
    chooseEnemyIntent({
      policy: 'los_charger',
      distToPlayer: 7.0,
      aggroRange: 22,
      attackRange: 9.0,
      cooldownRemaining: 0,
      hasAttackToken: true,
    }),
    'windup',
  );
});

test('Open-world mob spawns are widely spaced (>= 22m apart) and cleanly outside Sanctuary Safe Zone', () => {
  const minSpacing = getMinPairwiseMobSpacing(OPEN_WORLD_ENEMY_SPAWNS);
  assert.ok(
    minSpacing >= OPEN_WORLD_SPAWN_MIN_SPACING,
    `Expected all non-boss mobs to be >= ${OPEN_WORLD_SPAWN_MIN_SPACING}m apart, got ${minSpacing.toFixed(1)}m`,
  );

  for (const s of OPEN_WORLD_ENEMY_SPAWNS) {
    assert.equal(
      isInSafeZone(s.x, s.z),
      false,
      `Spawn ${s.archetype} at (${s.x}, ${s.z}) must stay outside Sanctuary Safe Zone`,
    );
  }

  const bossArchetypes = new Set(
    OPEN_WORLD_ENEMY_SPAWNS.filter((s) => ENEMY_ARCHETYPES[s.archetype].isBoss).map((s) => s.archetype),
  );
  assert.deepEqual(
    Array.from(bossArchetypes).sort(),
    ['boss', 'colossus', 'frostfang', 'tidewarden'],
  );
});

test('Character and Guild form validations reject invalid inputs and accept valid ones', () => {
  assert.equal(validateCharacterName('').valid, false);
  assert.equal(validateCharacterName('A').valid, false);
  assert.equal(validateCharacterName('Kaelen!@#').valid, false);
  assert.equal(validateCharacterName('Kaelen Sky').valid, true);

  assert.equal(validateGuildInput({ name: 'AB', tag: 'SKY', motto: 'Halo' }).valid, false);
  assert.equal(validateGuildInput({ name: 'Sky Knights', tag: 'toolong', motto: 'Halo' }).valid, false);
  assert.equal(validateGuildInput({ name: 'Sky Knights', tag: 'SKY', motto: 'Bersama menembus langit' }).valid, true);
});

test('Difficulty multipliers scale monotonically up to 10x Nightmare and new Mini-Bosses & Lake Island terrain are valid', () => {
  const norm = getDifficultyMultipliers('normal');
  const hard = getDifficultyMultipliers('hard');
  const abyss = getDifficultyMultipliers('abyss');
  const nightmare = getDifficultyMultipliers('nightmare');
  assert.ok(hard.hpMult > norm.hpMult && abyss.hpMult > hard.hpMult && nightmare.hpMult > abyss.hpMult);
  assert.ok(hard.atkMult > norm.atkMult && abyss.atkMult > hard.atkMult && nightmare.atkMult > abyss.atkMult);
  assert.ok(hard.cooldownMult < norm.cooldownMult && abyss.cooldownMult < hard.cooldownMult && nightmare.cooldownMult < abyss.cooldownMult);
  assert.equal(nightmare.hpMult, 15.0);
  assert.equal(nightmare.atkMult, 2.4);
  assert.ok(nightmare.hpMult > nightmare.atkMult * 5, 'High-HP tanky tuning should keep enemy damage much lower than HP multiplier');
  assert.ok(getDashCooldownDuration('nightmare') > getDashCooldownDuration('abyss'));

  assert.equal(ENEMY_ARCHETYPES.frostfang.isBoss, true);
  assert.equal(ENEMY_ARCHETYPES.tidewarden.isBoss, true);
  assert.equal(ENEMY_ARCHETYPES.colossus.isBoss, true);
  assert.equal(ENEMY_ARCHETYPES.boss.isBoss, true);
  assert.equal(ENEMY_ARCHETYPES.boss.maxHp, 4800);
  assert.equal(ENEMY_ARCHETYPES.boss.atk, 82);
  assert.equal(ENEMY_ARCHETYPES.frostfang.maxHp, 1250);
  assert.equal(ENEMY_ARCHETYPES.tidewarden.maxHp, 1420);
  assert.equal(ENEMY_ARCHETYPES.colossus.maxHp, 1850);

  assert.ok(groundHeightAt(LAKE_BOSS_CENTER.x, LAKE_BOSS_CENTER.z) > 0.4, 'Lake Boss Island center should sit dry above water');
});

test('Hardcore Perfect Dodge window, difficulty combat rules, Boss Arena locks, and carved bridge channel work cleanly', () => {
  const norm = getDifficultyCombatRules('normal');
  const hard = getDifficultyCombatRules('hard');
  const abyss = getDifficultyCombatRules('abyss');
  const nightmare = getDifficultyCombatRules('nightmare');
  assert.ok(
    nightmare.perfectDodgeWindow < abyss.perfectDodgeWindow &&
      abyss.perfectDodgeWindow < hard.perfectDodgeWindow &&
      hard.perfectDodgeWindow < norm.perfectDodgeWindow,
  );
  assert.ok(
    nightmare.parryWindowStart > abyss.parryWindowStart &&
      abyss.parryWindowStart > hard.parryWindowStart &&
      hard.parryWindowStart > norm.parryWindowStart,
  );
  assert.equal(norm.potionCooldown, 12.0);
  assert.equal(hard.potionCooldown, 12.0);
  assert.equal(abyss.potionCooldown, 14.0);
  assert.equal(nightmare.potionCooldown, 18.0);
  assert.equal(norm.maxConcurrentAttackers, 1);
  assert.equal(hard.maxConcurrentAttackers, 2);
  assert.equal(abyss.maxConcurrentAttackers, 2);
  assert.equal(nightmare.maxConcurrentAttackers, 2);
  assert.equal(abyss.bossComboMaxHits, 4);
  assert.equal(nightmare.bossComboMaxHits, 5);

  // Reject early windup & out-of-range dodge; accept tight window inside attack range
  assert.equal(
    isPerfectDodgeWindow({
      windupTimer: 0.45,
      chargeTimer: 0,
      distToPlayer: 4.0,
      attackRange: 5.5,
      enemyRadius: 1.8,
      windowSeconds: hard.perfectDodgeWindow,
    }),
    false,
  );
  assert.equal(
    isPerfectDodgeWindow({
      windupTimer: 0.18,
      chargeTimer: 0,
      distToPlayer: 9.8,
      attackRange: 5.5,
      enemyRadius: 1.8,
      windowSeconds: hard.perfectDodgeWindow,
    }),
    false,
  );
  assert.equal(
    isPerfectDodgeWindow({
      windupTimer: 0.18,
      chargeTimer: 0,
      distToPlayer: 5.2,
      attackRange: 5.5,
      enemyRadius: 1.8,
      windowSeconds: hard.perfectDodgeWindow,
    }),
    true,
  );

  assert.equal(Object.keys(BOSS_ARENA_CONFIGS).length, 4);
  assert.equal(BOSS_ARENA_CONFIGS.boss.radius, 26);
  assert.ok(BOSS_ARENA_CONFIGS.boss.radius > BOSS_ARENA_CONFIGS.boss.triggerRadius);

  // Danau Cahaya Arch Bridge midpoint (85, 81) deck must sit well above carved underwater basin (-1.55m)
  const midGround = groundHeightAt(85, 81);
  const midTerrain = terrainHeightAt(85, 81);
  assert.ok(midTerrain < -1.0, `Expected underwater lake basin < -1.0, got ${midTerrain}`);
  assert.ok(midGround > 1.4, `Expected arched bridge deck > 1.4, got ${midGround}`);
  assert.ok(midGround > midTerrain + 2.5);
});

test('Appearance sanitization defaults modelFormat to vrm and preserves glb toggle and vrmTintEnabled', () => {
  const withoutFormat = { ...DEFAULT_APPEARANCE };
  delete withoutFormat.modelFormat;
  delete withoutFormat.vrmTintEnabled;
  assert.equal(DEFAULT_APPEARANCE.vrmTintEnabled, false);
  assert.equal(sanitizeAppearance(withoutFormat).modelFormat, 'vrm');
  assert.equal(sanitizeAppearance(withoutFormat).vrmTintEnabled, false);
  assert.equal(sanitizeAppearance({ ...DEFAULT_APPEARANCE, modelFormat: 'glb' }).modelFormat, 'glb');
  assert.equal(sanitizeAppearance({ ...DEFAULT_APPEARANCE, vrmTintEnabled: true }).vrmTintEnabled, true);

  const nullSafe = sanitizeAppearance(null);
  assert.equal(nullSafe.gender, 'female');
  assert.equal(nullSafe.modelFormat, 'vrm');
  assert.equal(nullSafe.hairStyle, 'spiky');

  const dirty = sanitizeAppearance({
    ...DEFAULT_APPEARANCE,
    hairStyle: '<script>' as unknown as typeof DEFAULT_APPEARANCE.hairStyle,
    eyeStyle: 'bad_eye' as unknown as typeof DEFAULT_APPEARANCE.eyeStyle,
    outfitStyle: 'bad_outfit' as unknown as typeof DEFAULT_APPEARANCE.outfitStyle,
    accessory: 'hack' as unknown as typeof DEFAULT_APPEARANCE.accessory,
    hairColor: 'not-a-hex',
  });
  assert.equal(dirty.hairStyle, 'spiky');
  assert.equal(dirty.eyeStyle, 'sharp');
  assert.equal(dirty.outfitStyle, 'skyknight');
  assert.equal(dirty.accessory, 'cape');
  assert.equal(dirty.hairColor, '#1f2b4d');
});

test('Class definitions expose job badges, passives, and upgraded skill effectTypes', () => {
  const classes = Object.values(CLASS_DEFINITIONS);
  assert.equal(classes.length, 4);
  for (const cls of classes) {
    assert.ok(cls.jobBadge.trim().length > 0, `${cls.id} should have non-empty jobBadge`);
    assert.ok(cls.passiveTitle.trim().length > 0, `${cls.id} should have non-empty passiveTitle`);
    assert.ok(cls.passiveSummary.trim().length > 0, `${cls.id} should have non-empty passiveSummary`);
  }

  const allEffects = new Set(classes.flatMap((c) => c.skills.map((s) => s.effectType)));
  assert.ok(allEffects.has('arcane_barrage'));
  assert.ok(allEffects.has('aegis_dome'));
  assert.ok(allEffects.has('eclipse_cross'));

  assert.equal(CLASS_DEFINITIONS.arcanist.skills[0].effectType, 'arcane_barrage');
  assert.equal(CLASS_DEFINITIONS.arcanist.skills[0].name, 'Hujan Bintang');
  assert.equal(CLASS_DEFINITIONS.arcanist.skills[0].roleClue, '5 Orb Bintang');

  assert.equal(CLASS_DEFINITIONS.valkyrie.skills[1].effectType, 'aegis_dome');
  assert.equal(CLASS_DEFINITIONS.valkyrie.skills[1].name, 'Kubah Aegis');
  assert.equal(CLASS_DEFINITIONS.valkyrie.skills[1].roleClue, 'Perisai & Heal');

  assert.equal(CLASS_DEFINITIONS.shadowblade.skills[2].effectType, 'eclipse_cross');
  assert.equal(CLASS_DEFINITIONS.shadowblade.skills[2].name, 'Eksekusi Gerhana');
  assert.equal(CLASS_DEFINITIONS.shadowblade.skills[2].roleClue, 'Tebasan Kritikal');
});

test('Resonator squad builds 3 distinct VRM Resonators with vrmTintEnabled on Lyra and Aurelia', () => {
  const squad = buildResonatorSquad('Kaelen', 'bladeweaver', DEFAULT_APPEARANCE);
  assert.equal(squad.length, 3);
  assert.equal(new Set(squad.map((m) => m.classId)).size, 3);
  assert.equal(new Set(squad.map((m) => m.name)).size, 3);

  assert.equal(squad[0].name, 'Kaelen');
  assert.equal(squad[0].appearance.vrmTintEnabled, false);

  const lyra = squad[1];
  const aurelia = squad[2];
  assert.equal(lyra.name, 'Lyra');
  assert.equal(lyra.classId, 'arcanist');
  assert.equal(lyra.appearance.modelFormat, 'vrm');
  assert.equal(lyra.appearance.vrmTintEnabled, true);

  assert.equal(aurelia.name, 'Aurelia');
  assert.equal(aurelia.classId, 'valkyrie');
  assert.equal(aurelia.appearance.modelFormat, 'vrm');
  assert.equal(aurelia.appearance.vrmTintEnabled, true);

  assert.notEqual(lyra.appearance.primaryColor, aurelia.appearance.primaryColor);
  assert.notEqual(lyra.appearance.hairColor, aurelia.appearance.hairColor);
  assert.notEqual(lyra.appearance.accessory, aurelia.appearance.accessory);
});

test('Elevated walkable plateaus, incline ramps, Ruin Chasm gorge, and Suspension Sky-Bridge are sculpted cleanly', () => {
  // 1. Sakura Shrine Cliff Plateau (+9.5m) & west ramp
  assert.ok(Math.abs(groundHeightAt(82, -18) - 9.5) < 0.05);
  const sakuraRampMid = groundHeightAt(58, -18);
  assert.ok(sakuraRampMid > 3.0 && sakuraRampMid < 8.0, `Sakura ramp mid should incline smoothly, got ${sakuraRampMid}`);

  // 2. Twin Crystal Ruin Mesas (+11.2m), deep chasm (-3.8m), and Sky-Bridge (+11.25m)
  assert.ok(Math.abs(groundHeightAt(-82, -18) - 11.2) < 0.05);
  assert.ok(Math.abs(groundHeightAt(-82, 26) - 11.2) < 0.05);
  const chasmTerrain = terrainHeightAt(-82, 4);
  const chasmBridgeDeck = groundHeightAt(-82, 4);
  assert.ok(chasmTerrain < -2.5, `Expected deep chasm terrain < -2.5, got ${chasmTerrain}`);
  assert.ok(Math.abs(chasmBridgeDeck - 11.25) < 0.05, `Expected sky-bridge deck 11.25, got ${chasmBridgeDeck}`);

  // 3. Boreal Tundra Glacial Ridge Plateau (+14.5m) & SE snow-ramp
  assert.ok(Math.abs(groundHeightAt(-96, 132) - 14.5) < 0.05);
  const tundraRampMid = groundHeightAt(-68, 105);
  assert.ok(tundraRampMid > 4.0 && tundraRampMid < 12.0, `Tundra ramp mid should incline smoothly, got ${tundraRampMid}`);

  // 4. Sky Citadel Overlook Plateau (+16.8m) & south ramp
  assert.ok(Math.abs(groundHeightAt(48, -148) - 16.8) < 0.05);
  const citadelRampMid = groundHeightAt(48, -120);
  assert.ok(citadelRampMid > 5.0 && citadelRampMid < 14.0, `Citadel ramp mid should incline smoothly, got ${citadelRampMid}`);

  // Non-finite inputs never produce NaN
  assert.equal(terrainHeightAt(Number.NaN, 0), 0);
  assert.equal(groundHeightAt(0, Number.POSITIVE_INFINITY), 0);
});

test('WAYPOINT_DEFINITIONS provides 6 biome crystal waypoints on finite walkable ground', () => {
  assert.equal(WAYPOINT_DEFINITIONS.length, 6);
  const zoneSet = new Set(WAYPOINT_DEFINITIONS.map((w) => w.zoneId));
  assert.equal(zoneSet.size, 6);

  const sanctuaryWp = WAYPOINT_DEFINITIONS.find((w) => w.id === 'wp_sanctuary');
  assert.ok(sanctuaryWp?.defaultUnlocked);
  assert.deepEqual(DEFAULT_CHARACTER.unlockedWaypoints, ['wp_sanctuary']);

  for (const wp of WAYPOINT_DEFINITIONS) {
    const y = groundHeightAt(wp.x, wp.z);
    assert.ok(Number.isFinite(y), `Waypoint ${wp.id} must sit on finite height`);
    assert.equal(getZoneAt(wp.x, wp.z).id, wp.zoneId, `Waypoint ${wp.id} should sit inside ${wp.zoneId}`);
  }
});

test('Elemental Resonance Reactions resolve all 4 reaction types deterministically and return null for same/empty element', () => {
  assert.equal(CLASS_ELEMENTS.bladeweaver, 'aero');
  assert.equal(CLASS_ELEMENTS.arcanist, 'arcane');
  assert.equal(CLASS_ELEMENTS.valkyrie, 'solar');
  assert.equal(CLASS_ELEMENTS.shadowblade, 'umbral');
  assert.ok(ELEMENT_COLORS.cryo && ELEMENT_LABELS.pyro === 'Pyro');

  assert.equal(resolveElementalReaction(null, 'aero'), null);
  assert.equal(resolveElementalReaction(undefined, 'solar'), null);
  assert.equal(resolveElementalReaction('aero', 'aero'), null);
  assert.equal(resolveElementalReaction('umbral', 'umbral'), null);

  const swirl1 = resolveElementalReaction('arcane', 'aero');
  const swirl2 = resolveElementalReaction('aero', 'pyro');
  assert.equal(swirl1?.id, 'tempest_swirl');
  assert.equal(swirl2?.id, 'tempest_swirl');
  assert.equal(swirl1?.damageMultiplier, 1.45);

  const melt1 = resolveElementalReaction('cryo', 'solar');
  const melt2 = resolveElementalReaction('pyro', 'cryo');
  assert.equal(melt1?.id, 'melt_cataclysm');
  assert.equal(melt2?.id, 'melt_cataclysm');
  assert.equal(melt1?.damageMultiplier, 1.75);

  const flare1 = resolveElementalReaction('solar', 'arcane');
  const flare2 = resolveElementalReaction('arcane', 'pyro');
  assert.equal(flare1?.id, 'solar_flare');
  assert.equal(flare2?.id, 'solar_flare');
  assert.equal(flare1?.damageMultiplier, 1.6);

  const shatter1 = resolveElementalReaction('umbral', 'arcane');
  const shatter2 = resolveElementalReaction('cryo', 'umbral');
  const shatter3 = resolveElementalReaction('umbral', 'solar');
  assert.equal(shatter1?.id, 'eclipse_shatter');
  assert.equal(shatter2?.id, 'eclipse_shatter');
  assert.equal(shatter3?.id, 'eclipse_shatter');
  assert.equal(shatter1?.damageMultiplier, 1.65);

  assert.equal(ELITE_AFFIX_DEFINITIONS.glacial.element, 'cryo');
  assert.equal(ELITE_AFFIX_DEFINITIONS.emberbrand.element, 'pyro');
  assert.equal(ELITE_AFFIX_DEFINITIONS.voidshield.element, 'umbral');
  assert.equal(ELITE_AFFIX_DEFINITIONS.stormhaste.element, 'aero');
});

test('Echo Relic Mastery clamps Lv.1..5, scales bonuses, and integrates cleanly into computeCharacterStats', () => {
  const clampedLow = computeEchoRelicBonuses('wolf', 0);
  const lv1 = computeEchoRelicBonuses('wolf', 1);
  const lv3 = computeEchoRelicBonuses('wolf', 3);
  const lv5 = computeEchoRelicBonuses('wolf', 5);
  const clampedHigh = computeEchoRelicBonuses('wolf', 99);

  assert.equal(clampedLow.level, 1);
  assert.equal(clampedHigh.level, 5);
  assert.deepEqual(clampedLow, lv1);
  assert.deepEqual(clampedHigh, lv5);

  assert.ok(lv5.damageMultiplier > lv3.damageMultiplier && lv3.damageMultiplier > lv1.damageMultiplier);
  assert.ok(lv5.cooldown < lv3.cooldown && lv3.cooldown < lv1.cooldown);
  assert.ok(lv5.staggerDamage > lv1.staggerDamage);
  assert.ok(lv5.passiveAtkPct > lv1.passiveAtkPct);
  assert.equal(lv1.passiveCritBonus, 0.02);
  assert.equal(lv5.passiveCritBonus, 0.1);

  const baseStats = computeCharacterStats('bladeweaver', 10, 2, 3, 3);
  const relicStats = computeCharacterStats('bladeweaver', 10, 2, 3, 3, lv5);
  assert.ok(relicStats.atk > baseStats.atk);
  assert.ok(relicStats.atkBonusPct > baseStats.atkBonusPct);
  assert.ok(relicStats.critChance > baseStats.critChance);
});

test('computeAbyssRank grades SSS / S / A / B / C accurately with death penalty and failure handling', () => {
  assert.ok(
    ABYSS_RANK_ORDER.SSS > ABYSS_RANK_ORDER.S &&
      ABYSS_RANK_ORDER.S > ABYSS_RANK_ORDER.A &&
      ABYSS_RANK_ORDER.A > ABYSS_RANK_ORDER.B &&
      ABYSS_RANK_ORDER.B > ABYSS_RANK_ORDER.C,
  );

  const fail = computeAbyssRank({ cleared: false, elapsedSeconds: 40, deaths: 0 });
  assert.equal(fail.rank, 'C');
  assert.equal(fail.goldReward, 60);

  const sss = computeAbyssRank({ cleared: true, elapsedSeconds: 78, deaths: 0 });
  assert.equal(sss.rank, 'SSS');
  assert.equal(sss.goldReward, 620);
  assert.equal(sss.xpReward, 850);

  // 78s + 1 death * 20s = 98s => S rank
  const sWithDeath = computeAbyssRank({ cleared: true, elapsedSeconds: 78, deaths: 1 });
  assert.equal(sWithDeath.rank, 'S');
  assert.equal(sWithDeath.goldReward, 460);

  const aRank = computeAbyssRank({ cleared: true, elapsedSeconds: 140 });
  assert.equal(aRank.rank, 'A');

  const bRank = computeAbyssRank({ cleared: true, elapsedSeconds: 175 });
  assert.equal(bRank.rank, 'B');

  const cCleared = computeAbyssRank({ cleared: true, elapsedSeconds: 210 });
  assert.equal(cCleared.rank, 'C');
  assert.equal(cCleared.goldReward, 150);
});

test('2-charge dash triggers cooldown only after 2nd dash, recharges on idle, and refunds on Perfect Dodge', () => {
  assert.equal(MAX_DASH_CHARGES, 2);
  let state = createInitialDashState();
  assert.equal(state.charges, 2);
  assert.equal(state.cooldown, 0);

  // Dash #1: consumes 1 charge, NO full cooldown, brief chain lockout
  const d1 = consumeDashCharge(state, 'hard');
  assert.equal(d1.allowed, true);
  assert.equal(d1.triggeredFullCooldown, false);
  assert.equal(d1.next.charges, 1);
  assert.equal(d1.next.cooldown, 0);

  // Immediate spam during 0.18s chain lockout is blocked
  const spam = consumeDashCharge(d1.next, 'hard');
  assert.equal(spam.allowed, false);

  // After chain lockout elapses, Dash #2 succeeds and triggers full cooldown
  state = tickDashRecovery(d1.next, DASH_CHAIN_LOCKOUT_SECONDS + 0.02);
  const d2 = consumeDashCharge(state, 'hard');
  assert.equal(d2.allowed, true);
  assert.equal(d2.triggeredFullCooldown, true);
  assert.equal(d2.next.charges, 0);
  assert.equal(d2.next.cooldown, getDashCooldownDuration('hard'));

  // 3rd dash while cooling down is blocked
  assert.equal(consumeDashCharge(d2.next, 'hard').allowed, false);

  // After full cooldown finishes, both charges restore to 2
  const recovered = tickDashRecovery(d2.next, getDashCooldownDuration('hard') + 0.05);
  assert.equal(recovered.charges, 2);
  assert.equal(recovered.cooldown, 0);

  // Idle recharge after spending only 1 charge restores back to 2
  const afterSingle = consumeDashCharge(recovered, 'normal').next;
  const idleRefilled = tickDashRecovery(afterSingle, DASH_IDLE_RECHARGE_SECONDS + 0.05);
  assert.equal(idleRefilled.charges, 2);

  // Perfect Dodge refunds +1 charge and clears full cooldown immediately
  const refunded = refundDashChargeOnPerfectDodge(d2.next);
  assert.equal(refunded.charges, 1);
  assert.equal(refunded.cooldown, 0);
});

test('WuWa Extreme Evasion time-slow dilation freezes enemies to 0.12x while keeping player responsive', () => {
  const inactive = computeTimeSlowDilation(0);
  assert.equal(inactive.enemyTimeScale, 1);
  assert.equal(inactive.playerTimeScale, 1);
  assert.equal(inactive.intensity, 0);

  const peak = computeTimeSlowDilation(WUWA_SLOWMO_DURATION);
  assert.equal(peak.enemyTimeScale, 0.12);
  assert.ok(peak.playerTimeScale >= 0.85);
  assert.equal(peak.intensity, 1);

  const easingOut = computeTimeSlowDilation(WUWA_SLOWMO_DURATION * 0.15);
  assert.ok(easingOut.enemyTimeScale > 0.12 && easingOut.enemyTimeScale < 1);
  assert.ok(easingOut.intensity > 0 && easingOut.intensity < 1);

  // Also verify heterochromia eyeColorSecondary survives appearance sanitization
  const astral = sanitizeAppearance({
    ...DEFAULT_APPEARANCE,
    eyeColor: '#f59e0b',
    eyeColorSecondary: '#38bdf8',
  });
  assert.equal(astral.eyeColor, '#f59e0b');
  assert.equal(astral.eyeColorSecondary, '#38bdf8');
});

test('Sanctuary Safe Zone protects spawn area, disables during Abyssal Trial, and repels mobs outside boundary', () => {
  assert.equal(SANCTUARY_SAFE_RADIUS, 24);
  assert.equal(isInSafeZone(0, 0), true);
  assert.equal(isInSafeZone(0, 4), true);
  assert.equal(isInSafeZone(0, 12), true);
  assert.equal(isInSafeZone(24, 0), true);
  assert.equal(isInSafeZone(25, 0), false);
  assert.equal(isInSafeZone(0, 4, true), false, 'Abyssal Trial must disable Safe Zone protection');

  assert.equal(getZoneAt(0, 4).danger, 'Zona Aman · Anti-Serangan Mob');
  assert.equal(getZoneAt(30, 0).danger, 'Zona Awal · Lv.1–3');

  const pushedInside = pushPointOutsideSafeZone(10, 0, 1.5);
  assert.equal(pushedInside.pushed, true);
  assert.ok(Math.hypot(pushedInside.x, pushedInside.z) >= SANCTUARY_SAFE_RADIUS + 1.49);

  const pushedOrigin = pushPointOutsideSafeZone(0, 0, 1.0);
  assert.equal(pushedOrigin.pushed, true);
  assert.ok(Number.isFinite(pushedOrigin.x) && Math.hypot(pushedOrigin.x, pushedOrigin.z) >= SANCTUARY_SAFE_RADIUS + 0.99);

  const outsideMob = pushPointOutsideSafeZone(32, -10, 1.5);
  assert.equal(outsideMob.pushed, false);
  assert.equal(outsideMob.x, 32);
  assert.equal(outsideMob.z, -10);
});
