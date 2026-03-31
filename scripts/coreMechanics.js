(function attachGameMechanics(root) {
    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function computeBlockedDamage(baseDamage, attackType, blockDamageReduction) {
        const chipRate = attackType === 'ultimate' ? 0.22 : (attackType === 'projectile' ? 0.16 : 0.1);
        const blockedDamage = baseDamage * (1 - blockDamageReduction);
        const chipDamage = Math.max(0.2, baseDamage * chipRate);
        return Math.max(blockedDamage, chipDamage);
    }

    function getComboAttackTuning(comboWindowFrames, comboChainCount, lastComboAttackType, attackType) {
        if (comboWindowFrames <= 0) {
            return {
                startupReduction: 0,
                damageMultiplier: 1
            };
        }

        const chainStep = clamp(comboChainCount, 1, 4);
        const startupReduction = chainStep >= 2 ? 1 : 0;
        const repeatedPenalty = lastComboAttackType === attackType ? 0.03 : 0;
        const damageMultiplier = clamp(1 + (chainStep * 0.06) - repeatedPenalty, 0.95, 1.25);

        return {
            startupReduction,
            damageMultiplier
        };
    }

    function getHitstopFrames(attackType, damage) {
        if (attackType === 'ultimate') return 7;
        if (attackType === 'projectile') return 4;
        return damage >= 4 ? 5 : 3;
    }

    function getShakeMagnitude(outcome, damage) {
        if (outcome === 'guardBreak') return 9;
        if (outcome === 'parry') return 5;
        if (outcome === 'block') return 2.5;
        return Math.min(8, 2 + damage * 0.9);
    }

    function scaleCpuProfile(baseProfile, opts) {
        const playerWinRate = clamp(Number(opts.playerWinRate || 0), 0, 1);
        const matches = Math.max(0, Number(opts.matches || 0));
        const adaptiveEnabled = !!opts.adaptiveEnabled;

        if (!adaptiveEnabled || matches < 3) {
            return { ...baseProfile };
        }

        const pressure = (playerWinRate - 0.5) * 0.6;
        const aggressionScale = clamp(1 + pressure, 0.8, 1.28);
        const defenseScale = clamp(1 + pressure * 0.65, 0.82, 1.24);
        const thinkScale = clamp(1 - pressure * 0.45, 0.72, 1.2);

        return {
            ...baseProfile,
            thinkMin: Math.max(3, Math.round(baseProfile.thinkMin * thinkScale)),
            thinkMax: Math.max(4, Math.round(baseProfile.thinkMax * thinkScale)),
            attackChance: clamp(baseProfile.attackChance * aggressionScale, 0.2, 0.9),
            blockChance: clamp(baseProfile.blockChance * defenseScale, 0.15, 0.8),
            throwChance: clamp(baseProfile.throwChance * aggressionScale, 0.05, 0.35),
            dashChance: clamp(baseProfile.dashChance * aggressionScale, 0.02, 0.2),
            jumpChance: clamp(baseProfile.jumpChance * defenseScale, 0.02, 0.25),
            freeFallChance: clamp(baseProfile.freeFallChance * aggressionScale, 0.03, 0.35)
        };
    }

    const api = {
        clamp,
        computeBlockedDamage,
        getComboAttackTuning,
        getHitstopFrames,
        getShakeMagnitude,
        scaleCpuProfile
    };

    root.GameMechanics = api;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
