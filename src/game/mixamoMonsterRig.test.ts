import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  getMonsterClipConfig,
  getMonsterFbxPaths,
  MONSTER_4_FBX_PATHS,
  MONSTER_7_FBX_PATHS,
  MONSTER_8_FBX_PATHS,
  MONSTER_CROSSFADE_SECONDS,
  MONSTER_FBX_PATHS,
  resolveMonsterAnimState,
} from './mixamoMonsterRig';

test('MONSTER_FBX_PATHS, MONSTER_4_FBX_PATHS, MONSTER_7_FBX_PATHS, and MONSTER_8_FBX_PATHS map all four Mixamo FBX clips per folder', () => {
  assert.equal(MONSTER_FBX_PATHS.idle, '/models/monster/Idle.fbx');
  assert.equal(MONSTER_FBX_PATHS.run, '/models/monster/Standard_Run.fbx');
  assert.equal(MONSTER_FBX_PATHS.attack, '/models/monster/Right_Hook.fbx');
  assert.equal(MONSTER_FBX_PATHS.death, '/models/monster/Death.fbx');
  assert.equal(MONSTER_4_FBX_PATHS.idle, '/models/monster_4/Idle.fbx');
  assert.equal(MONSTER_4_FBX_PATHS.run, '/models/monster_4/Standard_Run.fbx');
  assert.equal(MONSTER_4_FBX_PATHS.attack, '/models/monster_4/Right_Hook.fbx');
  assert.equal(MONSTER_4_FBX_PATHS.death, '/models/monster_4/Death.fbx');
  assert.equal(MONSTER_7_FBX_PATHS.idle, '/models/monster_7/Idle.fbx');
  assert.equal(MONSTER_7_FBX_PATHS.run, '/models/monster_7/Standard_Run.fbx');
  assert.equal(MONSTER_7_FBX_PATHS.attack, '/models/monster_7/Right_Hook.fbx');
  assert.equal(MONSTER_7_FBX_PATHS.death, '/models/monster_7/Death.fbx');
  assert.equal(MONSTER_8_FBX_PATHS.idle, '/models/monster_8/Idle.fbx');
  assert.equal(MONSTER_8_FBX_PATHS.run, '/models/monster_8/Standard_Run.fbx');
  assert.equal(MONSTER_8_FBX_PATHS.attack, '/models/monster_8/Right_Hook.fbx');
  assert.equal(MONSTER_8_FBX_PATHS.death, '/models/monster_8/Death.fbx');
  assert.equal(getMonsterFbxPaths('/models/monster_4/').attack, '/models/monster_4/Right_Hook.fbx');
  assert.equal(getMonsterFbxPaths('/models/monster_7/').death, '/models/monster_7/Death.fbx');
  assert.equal(getMonsterFbxPaths('/models/monster_8/').run, '/models/monster_8/Standard_Run.fbx');
  assert.equal(MONSTER_CROSSFADE_SECONDS, 0.2);
});

test('getMonsterClipConfig uses LoopOnce for attack & death and clampWhenFinished for death', () => {
  const idle = getMonsterClipConfig('idle');
  assert.equal(idle.loop, THREE.LoopRepeat);
  assert.equal(idle.clampWhenFinished, false);

  const run = getMonsterClipConfig('run');
  assert.equal(run.loop, THREE.LoopRepeat);
  assert.equal(run.clampWhenFinished, false);

  const attack = getMonsterClipConfig('attack');
  assert.equal(attack.loop, THREE.LoopOnce);
  assert.equal(attack.repetitions, 1);
  assert.equal(attack.clampWhenFinished, false);

  const death = getMonsterClipConfig('death');
  assert.equal(death.loop, THREE.LoopOnce);
  assert.equal(death.repetitions, 1);
  assert.equal(death.clampWhenFinished, true);
});

test('resolveMonsterAnimState prioritizes death > attack > run > idle', () => {
  assert.equal(
    resolveMonsterAnimState({
      alive: false,
      attackAnimTimer: 0.5,
      windupTimer: 0.2,
      chargeTimer: 0.4,
      smoothSpeed: 1.0,
    }),
    'death',
  );

  assert.equal(
    resolveMonsterAnimState({
      alive: true,
      attackAnimTimer: 0.4,
      windupTimer: 0,
      chargeTimer: 0.2,
      smoothSpeed: 0.8,
    }),
    'attack',
  );

  assert.equal(
    resolveMonsterAnimState({
      alive: true,
      attackAnimTimer: 0,
      windupTimer: 0,
      chargeTimer: 0,
      smoothSpeed: 0.35,
    }),
    'run',
  );

  assert.equal(
    resolveMonsterAnimState({
      alive: true,
      attackAnimTimer: 0,
      windupTimer: 0,
      chargeTimer: 0.25,
      smoothSpeed: 0,
    }),
    'run',
  );

  assert.equal(
    resolveMonsterAnimState({
      alive: true,
      attackAnimTimer: 0,
      windupTimer: 0,
      chargeTimer: 0,
      smoothSpeed: 0.04,
    }),
    'idle',
  );
});
