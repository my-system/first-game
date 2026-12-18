import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGuildXp,
  applyVibrationDamage,
  applyXpGain,
  BOSS_ARENA_CENTER,
  buildResonatorSquad,
  chooseEnemyIntent,
  computeCharacterStats,
  computeDamage,
  computeForgeCost,
  computeParryResult,
  ECHO_DEFINITIONS,
  evaluateQuestProgress,
  getEquipmentTier,
  getZoneAt,
  groundHeightAt,
  validateCharacterName,
  validateGuildInput,
  xpRequiredForLevel,
} from './combatMath';
import { DEFAULT_APPEARANCE } from '../types/game';

test('Sanctuary spawn is flat and Boss Caldera arena has consistent walkable height', () => {
  assert.equal(groundHeightAt(0, 0), 0);
  assert.equal(groundHeightAt(5, 5), 0);
  const bossFloor = groundHeightAt(BOSS_ARENA_CENTER.x, BOSS_ARENA_CENTER.z);
  assert.ok(Math.abs(bossFloor - 0.6) < 0.05);
  const rimHeight = groundHeightAt(105, 0);
  assert.ok(rimHeight > 6, 'Outer perimeter should rise into natural cliffs');
});

test('Zone detection maps coordinates to distinct open-world regions', () => {
  assert.equal(getZoneAt(0, 0).id, 'sanctuary');
  assert.equal(getZoneAt(BOSS_ARENA_CENTER.x, BOSS_ARENA_CENTER.z).id, 'caldera');
  assert.equal(getZoneAt(44, 36).id, 'lake');
  assert.equal(getZoneAt(35, -10).id, 'sakura');
  assert.equal(getZoneAt(-35, -10).id, 'ruins');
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
  // Flanker orbits when on cooldown at mid-range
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

test('Character and Guild form validations reject invalid inputs and accept valid ones', () => {
  assert.equal(validateCharacterName('').valid, false);
  assert.equal(validateCharacterName('A').valid, false);
  assert.equal(validateCharacterName('Kaelen!@#').valid, false);
  assert.equal(validateCharacterName('Kaelen Sky').valid, true);

  assert.equal(validateGuildInput({ name: 'AB', tag: 'SKY', motto: 'Halo' }).valid, false);
  assert.equal(validateGuildInput({ name: 'Sky Knights', tag: 'toolong', motto: 'Halo' }).valid, false);
  assert.equal(validateGuildInput({ name: 'Sky Knights', tag: 'SKY', motto: 'Bersama menembus langit' }).valid, true);
});
