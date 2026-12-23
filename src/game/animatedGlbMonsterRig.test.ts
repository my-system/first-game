import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ANIMATED_GLB_FADE_SECONDS,
  ANIMATED_GLB_MONSTER_CONFIGS,
  BOSS_MODEL_ROSTER,
  getAnimatedGlbClipRule,
  resolveAnimatedGlbAnimName,
} from './animatedGlbMonsterRig';

test('ANIMATED_GLB_MONSTER_CONFIGS and BOSS_MODEL_ROSTER cleanly separate Boss-tier and Mob-tier models', () => {
  assert.equal(
    ANIMATED_GLB_MONSTER_CONFIGS.purple_wolf.url,
    '/models/monster_2_wolf_purple_animated.glb',
  );
  assert.equal(
    ANIMATED_GLB_MONSTER_CONFIGS.ice_wolf.url,
    '/models/monster_5_wolf_ice_animated.glb',
  );
  assert.equal(
    ANIMATED_GLB_MONSTER_CONFIGS.fire_dragon.url,
    '/models/monster_6_dragon_fire_animated.glb',
  );
  assert.equal(ANIMATED_GLB_FADE_SECONDS, 0.2);

  // Boss-tier assignments across all 4 regional/world boss arenas
  assert.equal(BOSS_MODEL_ROSTER.boss.animatedGlbKind, 'fire_dragon');
  assert.equal(BOSS_MODEL_ROSTER.frostfang.animatedGlbKind, 'ice_wolf');
  assert.equal(BOSS_MODEL_ROSTER.tidewarden.mixamoBasePath, '/models/monster_7');
  assert.equal(BOSS_MODEL_ROSTER.colossus.mixamoBasePath, '/models/monster');
  assert.ok(BOSS_MODEL_ROSTER.frostfang.scaleOrHeight > ANIMATED_GLB_MONSTER_CONFIGS.ice_wolf.scale);
  assert.ok(BOSS_MODEL_ROSTER.boss.scaleOrHeight >= 2.8);

  // Ice Armored Wolf has thicker HP than Purple Crystal Wolf; Purple Wolf is faster; Fire Dragon is largest
  assert.ok(
    ANIMATED_GLB_MONSTER_CONFIGS.ice_wolf.hpMultiplier >
      ANIMATED_GLB_MONSTER_CONFIGS.purple_wolf.hpMultiplier,
  );
  assert.ok(
    ANIMATED_GLB_MONSTER_CONFIGS.purple_wolf.speedMultiplier >
      ANIMATED_GLB_MONSTER_CONFIGS.ice_wolf.speedMultiplier,
  );
  assert.ok(
    ANIMATED_GLB_MONSTER_CONFIGS.fire_dragon.scale > ANIMATED_GLB_MONSTER_CONFIGS.ice_wolf.scale,
  );
});

test('getAnimatedGlbClipRule sets LoopOnce for Attack/Death and clampWhenFinished for Death', () => {
  assert.equal(getAnimatedGlbClipRule('Idle').loop, THREE.LoopRepeat);
  assert.equal(getAnimatedGlbClipRule('Idle').clampWhenFinished, false);

  assert.equal(getAnimatedGlbClipRule('Run').loop, THREE.LoopRepeat);
  assert.equal(getAnimatedGlbClipRule('Run').clampWhenFinished, false);

  assert.equal(getAnimatedGlbClipRule('Attack').loop, THREE.LoopOnce);
  assert.equal(getAnimatedGlbClipRule('Attack').repetitions, 1);
  assert.equal(getAnimatedGlbClipRule('Attack').clampWhenFinished, false);

  assert.equal(getAnimatedGlbClipRule('Death').loop, THREE.LoopOnce);
  assert.equal(getAnimatedGlbClipRule('Death').repetitions, 1);
  assert.equal(getAnimatedGlbClipRule('Death').clampWhenFinished, true);
});

test('resolveAnimatedGlbAnimName resolves Death > Attack > Run > Idle cleanly', () => {
  assert.equal(
    resolveAnimatedGlbAnimName({
      alive: false,
      attackAnimTimer: 0.4,
      chargeTimer: 0.3,
      smoothSpeed: 1,
    }),
    'Death',
  );
  assert.equal(
    resolveAnimatedGlbAnimName({
      alive: true,
      attackAnimTimer: 0.5,
      chargeTimer: 0.2,
      smoothSpeed: 0.8,
    }),
    'Attack',
  );
  assert.equal(
    resolveAnimatedGlbAnimName({
      alive: true,
      attackAnimTimer: 0,
      chargeTimer: 0,
      smoothSpeed: 0.35,
    }),
    'Run',
  );
  assert.equal(
    resolveAnimatedGlbAnimName({
      alive: true,
      attackAnimTimer: 0,
      chargeTimer: 0.25,
      smoothSpeed: 0,
    }),
    'Run',
  );
  assert.equal(
    resolveAnimatedGlbAnimName({
      alive: true,
      attackAnimTimer: 0,
      chargeTimer: 0,
      smoothSpeed: 0.02,
    }),
    'Idle',
  );
});
