const assert = require('assert');
const mechanics = require('../scripts/coreMechanics.js');

function approx(actual, expected, epsilon = 1e-6) {
  assert(Math.abs(actual - expected) <= epsilon, `expected ${expected}, got ${actual}`);
}

function run() {
  const blockedNormal = mechanics.computeBlockedDamage(10, 'normal', 0.72);
  approx(blockedNormal, 2.8);

  const blockedUltimate = mechanics.computeBlockedDamage(20, 'ultimate', 0.72);
  approx(blockedUltimate, 5.6);

  const comboBase = mechanics.getComboAttackTuning(0, 0, null, 'punch');
  assert.strictEqual(comboBase.startupReduction, 0);
  approx(comboBase.damageMultiplier, 1);

  const comboChain = mechanics.getComboAttackTuning(10, 3, 'kick', 'punch');
  assert.strictEqual(comboChain.startupReduction, 1);
  assert(comboChain.damageMultiplier > 1, 'combo multiplier should increase in chain');

  assert.strictEqual(mechanics.getHitstopFrames('ultimate', 10), 7);
  assert.strictEqual(mechanics.getHitstopFrames('projectile', 4), 4);
  assert.strictEqual(mechanics.getHitstopFrames('normal', 2), 3);

  const base = {
    thinkMin: 10,
    thinkMax: 18,
    attackChance: 0.52,
    blockChance: 0.35,
    throwChance: 0.12,
    dashChance: 0.08,
    jumpChance: 0.08,
    freeFallChance: 0.12
  };

  const adaptive = mechanics.scaleCpuProfile(base, {
    playerWinRate: 0.8,
    matches: 12,
    adaptiveEnabled: true
  });
  assert(adaptive.attackChance >= base.attackChance, 'adaptive attack chance should scale up when player dominates');
  assert(adaptive.thinkMin <= base.thinkMin, 'adaptive think time should get faster when player dominates');

  const fixed = mechanics.scaleCpuProfile(base, {
    playerWinRate: 0.8,
    matches: 12,
    adaptiveEnabled: false
  });
  assert.deepStrictEqual(fixed, base);

  console.log('Regression tests passed.');
}

run();
