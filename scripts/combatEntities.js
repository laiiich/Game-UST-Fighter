class HitEffect {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.frame = 0;
        this.maxFrames = 20;
        this.radius = 5;
        this.particles = [];

        for (let i = 0; i < 12; i++) {
            this.particles.push({
                angle: (Math.PI * 2 * i) / 12,
                speed: 3 + Math.random() * 2,
                size: 3 + Math.random() * 3
            });
        }
    }

    update() {
        this.frame++;
        this.radius += 2;
    }

    draw() {
        const progress = this.frame / this.maxFrames;
        const alpha = 1 - progress;

        ctx.strokeStyle = `rgba(255, 87, 34, ${alpha})`;
        ctx.lineWidth = 6 * (1 - progress);
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.stroke();

        this.particles.forEach(p => {
            const distance = p.speed * this.frame;
            const px = this.x + Math.cos(p.angle) * distance;
            const py = this.y + Math.sin(p.angle) * distance;

            ctx.fillStyle = `rgba(255, 152, 0, ${alpha})`;
            ctx.beginPath();
            ctx.arc(px, py, p.size * (1 - progress), 0, Math.PI * 2);
            ctx.fill();
        });

        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.5})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.5, 0, Math.PI * 2);
        ctx.fill();
    }

    isFinished() {
        return this.frame >= this.maxFrames;
    }
}

class ParryEffect {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.frame = 0;
        this.maxFrames = 22;
        this.radius = 8;
    }

    update() {
        this.frame++;
        this.radius += 2.4;
    }

    draw() {
        const progress = this.frame / this.maxFrames;
        const alpha = 1 - progress;

        ctx.strokeStyle = `rgba(210, 255, 245, ${alpha})`;
        ctx.lineWidth = 5 * (1 - progress * 0.7);
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(120, 255, 220, ${alpha * 0.8})`;
        ctx.lineWidth = 3 * (1 - progress * 0.5);
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.65, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < 8; i++) {
            const angle = (Math.PI * 2 * i) / 8 + progress * Math.PI * 0.4;
            const sparkDistance = this.radius + 8 + progress * 16;
            const sparkX = this.x + Math.cos(angle) * sparkDistance;
            const sparkY = this.y + Math.sin(angle) * sparkDistance;
            ctx.fillStyle = `rgba(235, 255, 250, ${alpha * 0.9})`;
            ctx.beginPath();
            ctx.arc(sparkX, sparkY, 2.2 * (1 - progress), 0, Math.PI * 2);
            ctx.fill();
        }
    }

    isFinished() {
        return this.frame >= this.maxFrames;
    }
}

class UltimateEffect {
    constructor(x, y, variant = 'default', options = {}) {
        this.x = x;
        this.y = y;
        this.variant = variant;
        this.followSource = options.followSource || null;
        this.followOffsetX = options.followOffsetX ?? 0;
        this.followOffsetY = options.followOffsetY ?? 0;
        this.frame = 0;
        this.maxFrames = options.maxFrames ?? 40;
        this.radius = 10;
        this.particles = [];

        for (let i = 0; i < 24; i++) {
            this.particles.push({
                angle: (Math.PI * 2 * i) / 24,
                speed: 4 + Math.random() * 3,
                size: 5 + Math.random() * 5
            });
        }
    }

    update() {
        if (this.followSource) {
            this.x = this.followSource.x + this.followOffsetX;
            this.y = this.followSource.y + this.followOffsetY;
        }
        this.frame++;
        this.radius += 3;
    }

    draw() {
        const progress = this.frame / this.maxFrames;
        const alpha = 1 - progress;

        if (this.drawSvgVariant(alpha, progress)) {
            return;
        }

        if (this.variant === 'meteor') {
            this.drawMeteor(alpha, progress);
            return;
        }

        if (this.variant === 'aegis') {
            this.drawAegis(alpha, progress);
            return;
        }

        if (this.variant === 'sky') {
            this.drawSky(alpha, progress);
            return;
        }

        if (this.variant === 'vortex') {
            this.drawVortex(alpha, progress);
            return;
        }

        if (this.variant === 'ryu-metsu') {
            this.drawRyuMetsu(alpha, progress);
            return;
        }

        if (this.variant === 'akuma-demon') {
            this.drawAkumaDemon(alpha, progress);
            return;
        }

        if (this.variant === 'zangief-atomic') {
            this.drawZangiefAtomic(alpha, progress);
            return;
        }

        if (this.variant === 'oni-hellfire') {
            this.drawOniHellfire(alpha, progress);
            return;
        }

        if (this.variant === 'cammy-gyro') {
            this.drawCammyGyro(alpha, progress);
            return;
        }

        if (this.variant === 'ken-inferno') {
            this.drawKenInferno(alpha, progress);
            return;
        }

        if (this.variant === 'gouken-ki') {
            this.drawGoukenKi(alpha, progress);
            return;
        }

        if (this.variant === 'kenneth-reload') {
            this.drawKennethReload(alpha, progress);
            return;
        }

        if (this.variant === 'juri-feng') {
            this.drawJuriFeng(alpha, progress);
            return;
        }

        if (this.variant === 'evilryu-darkbeam') {
            this.drawEvilRyuDarkBeam(alpha, progress);
            return;
        }

        if (this.variant === 'hugo-suplex') {
            this.drawHugoSuplex(alpha, progress);
            return;
        }

        this.drawDefault(alpha, progress);
    }

    drawSvgVariant(alpha, progress) {
        const variant = String(this.variant || '').trim();
        if (!variant || variant === 'default') return false;
        if (typeof images === 'undefined' || !images.effects) return false;

        if (variant === 'wind-domain') {
            const outerRadius = 72 + this.radius * 1.9;
            const coreRadius = 34 + this.radius * 0.95;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = `rgba(255, 255, 255, ${Math.max(0, alpha * 0.7)})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(this.x, this.y, outerRadius, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = `rgba(255, 255, 255, ${Math.max(0, alpha * 0.95)})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(this.x, this.y, coreRadius, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0, alpha * 0.12)})`;
            ctx.beginPath();
            ctx.arc(this.x, this.y, coreRadius * 0.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            return true;
        }

        const primary = {
            'wind-domain': 'wind_domain',
            'poison-swamp': 'poison_swamp',
            'phantom-clone': 'phantom_clone',
            'missile-barrage': 'ultimate_burst',
            'heart-heal': 'heal_heart',
            'blood-sacrifice': 'explosion_wave',
            'absolute-zero': 'freeze_overlay',
            'jackpot': 'jackpot_flash',
            'iron-wall': 'invincible_aura'
        }[variant];

        const secondary = {
            'missile-barrage': 'missile_explosion',
            'heart-heal': 'shield_buff',
            'blood-sacrifice': 'blood_lifesteal',
            'absolute-zero': 'explosion_wave',
            'jackpot': 'dice_roll',
            'iron-wall': 'shield_buff'
        }[variant];

        const keys = [];
        if (primary) keys.push(primary);
        if (secondary) keys.push(secondary);
        if (keys.length === 0) return false;

        let drew = false;
        const baseSize = 70 + this.radius * 3.1;
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            const img = images.effects[key];
            if (!img || !img.complete || img.naturalWidth === 0) continue;

            const size = baseSize * (i === 0 ? 1 : 0.75);
            const a = Math.max(0, Math.min(1, alpha * (i === 0 ? 0.95 : 0.7)));
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = ctx.globalAlpha * a;
            ctx.translate(this.x, this.y);
            ctx.rotate(progress * (i === 0 ? 0.5 : -0.35));
            ctx.drawImage(img, -size / 2, -size / 2, size, size);
            ctx.restore();
            drew = true;
        }
        return drew;
    }

    drawDefault(alpha, progress) {
        for (let i = 0; i < 3; i++) {
            const ringRadius = this.radius - (i * 20);
            if (ringRadius > 0) {
                ctx.strokeStyle = `rgba(0, 191, 255, ${alpha * (1 - i * 0.3)})`;
                ctx.lineWidth = 8 * (1 - progress);
                ctx.beginPath();
                ctx.arc(this.x, this.y, ringRadius, 0, Math.PI * 2);
                ctx.stroke();
            }
        }

        this.particles.forEach(p => {
            const distance = p.speed * this.frame;
            const px = this.x + Math.cos(p.angle) * distance;
            const py = this.y + Math.sin(p.angle) * distance;
            ctx.fillStyle = `rgba(0, 255, 255, ${alpha})`;
            ctx.beginPath();
            ctx.arc(px, py, p.size * (1 - progress), 0, Math.PI * 2);
            ctx.fill();
        });

        ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.7})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.6, 0, Math.PI * 2);
        ctx.fill();
    }

    drawMeteor(alpha, progress) {
        for (let i = 0; i < 10; i++) {
            const angle = ((Math.PI * 2) / 10) * i;
            const streakLength = 20 + this.frame * 2.2;
            const sx = this.x + Math.cos(angle) * (this.radius * 0.4);
            const sy = this.y + Math.sin(angle) * (this.radius * 0.4);
            const ex = sx + Math.cos(angle) * streakLength;
            const ey = sy + Math.sin(angle) * streakLength;

            ctx.strokeStyle = `rgba(255, 120, 40, ${alpha * 0.9})`;
            ctx.lineWidth = 4 * (1 - progress * 0.6);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(ex, ey);
            ctx.stroke();
        }

        ctx.fillStyle = `rgba(255, 235, 150, ${alpha * 0.95})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.75, 0, Math.PI * 2);
        ctx.fill();
    }

    drawAegis(alpha, progress) {
        for (let i = 0; i < 3; i++) {
            const ringRadius = 24 + this.frame * 2.2 - i * 10;
            ctx.strokeStyle = `rgba(90, 215, 255, ${alpha * (1 - i * 0.2)})`;
            ctx.lineWidth = 6 * (1 - progress * 0.7);
            ctx.beginPath();
            ctx.arc(this.x, this.y, Math.max(6, ringRadius), 0, Math.PI * 2);
            ctx.stroke();
        }

        const shieldSize = 18 + this.frame * 1.2;
        ctx.strokeStyle = `rgba(210, 245, 255, ${alpha})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(this.x, this.y - shieldSize);
        ctx.lineTo(this.x + shieldSize * 0.75, this.y - shieldSize * 0.25);
        ctx.lineTo(this.x + shieldSize * 0.55, this.y + shieldSize);
        ctx.lineTo(this.x - shieldSize * 0.55, this.y + shieldSize);
        ctx.lineTo(this.x - shieldSize * 0.75, this.y - shieldSize * 0.25);
        ctx.closePath();
        ctx.stroke();
    }

    drawSky(alpha, progress) {
        for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            const drift = (i % 2 === 0 ? 1 : -1) * (this.frame * 0.5);
            const distance = p.speed * this.frame * 0.6;
            const px = this.x + Math.cos(p.angle) * distance + drift;
            const py = this.y - (this.frame * 1.8) + Math.sin(p.angle) * distance * 0.35;
            ctx.fillStyle = `rgba(120, 220, 255, ${alpha * 0.9})`;
            ctx.beginPath();
            ctx.arc(px, py, Math.max(1, p.size * (1 - progress) * 0.6), 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.strokeStyle = `rgba(170, 245, 255, ${alpha})`;
        ctx.lineWidth = 5 * (1 - progress * 0.5);
        ctx.beginPath();
        ctx.moveTo(this.x - 36, this.y + 20 - this.frame * 0.8);
        ctx.lineTo(this.x, this.y - 18 - this.frame * 0.8);
        ctx.lineTo(this.x + 36, this.y + 20 - this.frame * 0.8);
        ctx.stroke();
    }

    drawVortex(alpha, progress) {
        for (let i = 0; i < 4; i++) {
            const angleOffset = this.frame * 0.2 + i * (Math.PI / 2);
            ctx.strokeStyle = `rgba(190, 120, 255, ${alpha * (1 - i * 0.15)})`;
            ctx.lineWidth = 5 * (1 - progress * 0.7);
            ctx.beginPath();
            for (let r = 8; r <= this.radius + 40; r += 6) {
                const angle = angleOffset + r * 0.06;
                const px = this.x + Math.cos(angle) * r;
                const py = this.y + Math.sin(angle) * r * 0.7;
                if (r === 8) {
                    ctx.moveTo(px, py);
                } else {
                    ctx.lineTo(px, py);
                }
            }
            ctx.stroke();
        }

        ctx.fillStyle = `rgba(255, 210, 255, ${alpha * 0.8})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.45, 0, Math.PI * 2);
        ctx.fill();
    }

    drawRyuMetsu(alpha, progress) {
        this.drawMeteor(alpha, progress);
        ctx.strokeStyle = `rgba(120, 220, 255, ${alpha})`;
        ctx.lineWidth = 5 * (1 - progress * 0.6);
        ctx.beginPath();
        ctx.moveTo(this.x - 10, this.y + 20);
        ctx.lineTo(this.x + 4, this.y - this.radius - 18);
        ctx.lineTo(this.x + 18, this.y + 22);
        ctx.stroke();
    }

    drawAkumaDemon(alpha, progress) {
        const burst = 28 + this.frame * 1.6;
        ctx.fillStyle = `rgba(12, 0, 20, ${alpha * 0.8})`;
        ctx.fillRect(this.x - burst, this.y - burst, burst * 2, burst * 2);

        for (let i = 0; i < 12; i++) {
            const angle = ((Math.PI * 2) / 12) * i + this.frame * 0.08;
            const px = this.x + Math.cos(angle) * burst;
            const py = this.y + Math.sin(angle) * burst;
            ctx.fillStyle = `rgba(255, 40, 40, ${alpha * 0.9})`;
            ctx.beginPath();
            ctx.arc(px, py, 3.5 * (1 - progress * 0.5), 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.strokeStyle = `rgba(255, 120, 120, ${alpha})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(this.x, this.y - burst * 0.75);
        ctx.lineTo(this.x, this.y + burst * 0.75);
        ctx.stroke();
    }

    drawZangiefAtomic(alpha, progress) {
        const ring = 18 + this.frame * 2.8;
        ctx.strokeStyle = `rgba(255, 190, 80, ${alpha})`;
        ctx.lineWidth = 6 * (1 - progress * 0.6);
        ctx.beginPath();
        ctx.arc(this.x, this.y, ring, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = `rgba(255, 220, 140, ${alpha * 0.75})`;
        ctx.beginPath();
        ctx.moveTo(this.x, this.y - ring * 1.1);
        ctx.lineTo(this.x + ring * 0.45, this.y - ring * 0.25);
        ctx.lineTo(this.x + ring * 0.2, this.y + ring * 0.9);
        ctx.lineTo(this.x - ring * 0.2, this.y + ring * 0.9);
        ctx.lineTo(this.x - ring * 0.45, this.y - ring * 0.25);
        ctx.closePath();
        ctx.fill();
    }

    drawOniHellfire(alpha, progress) {
        for (let i = 0; i < 3; i++) {
            const radius = 20 + this.frame * 1.8 - i * 8;
            ctx.strokeStyle = `rgba(180, 70, 255, ${alpha * (1 - i * 0.2)})`;
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(this.x, this.y, Math.max(6, radius), 0, Math.PI * 2);
            ctx.stroke();
        }

        ctx.fillStyle = `rgba(85, 20, 160, ${alpha * 0.8})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.75, 0, Math.PI * 2);
        ctx.fill();
    }

    drawCammyGyro(alpha, progress) {
        for (let i = 0; i < 5; i++) {
            const radius = 14 + i * 8 + this.frame * 1.2;
            ctx.strokeStyle = `rgba(120, 240, 220, ${alpha * (1 - i * 0.15)})`;
            ctx.lineWidth = 3 * (1 - progress * 0.5);
            ctx.beginPath();
            ctx.arc(this.x, this.y, radius, this.frame * 0.25 + i, this.frame * 0.25 + i + Math.PI * 1.4);
            ctx.stroke();
        }
    }

    drawKenInferno(alpha, progress) {
        for (let i = 0; i < 14; i++) {
            const angle = ((Math.PI * 2) / 14) * i;
            const flame = 16 + this.frame * 2;
            const px = this.x + Math.cos(angle) * flame;
            const py = this.y + Math.sin(angle) * flame;
            ctx.fillStyle = `rgba(255, ${Math.max(80, 200 - i * 6)}, 40, ${alpha})`;
            ctx.beginPath();
            ctx.arc(px, py, 3 + Math.random() * 2, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.fillStyle = `rgba(255, 230, 130, ${alpha * 0.9})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.5, 0, Math.PI * 2);
        ctx.fill();
    }

    drawGoukenKi(alpha, progress) {
        const radius = 18 + this.frame * 2.1;
        const gradient = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, radius);
        gradient.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.95})`);
        gradient.addColorStop(1, `rgba(170, 225, 255, 0)`);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(this.x, this.y, radius, 0, Math.PI * 2);
        ctx.fill();
    }

    drawKennethReload(alpha, progress) {
        const pulse = Math.sin(this.frame * 0.32) * 0.5 + 0.5;
        const outerRadius = 24 + this.frame * 1.8;
        const innerRadius = 12 + this.frame * 1.1;

        const outerGradient = ctx.createRadialGradient(this.x, this.y, innerRadius * 0.2, this.x, this.y, outerRadius);
        outerGradient.addColorStop(0, `rgba(255, 245, 170, ${alpha * 0.9})`);
        outerGradient.addColorStop(1, 'rgba(255, 200, 60, 0)');
        ctx.fillStyle = outerGradient;
        ctx.beginPath();
        ctx.arc(this.x, this.y, outerRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(255, 220, 90, ${alpha * (0.7 + pulse * 0.2)})`;
        ctx.lineWidth = 4 * (1 - progress * 0.5);
        ctx.beginPath();
        ctx.arc(this.x, this.y, innerRadius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 250, 180, ${alpha * 0.9})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(this.x - innerRadius * 0.65, this.y);
        ctx.lineTo(this.x + innerRadius * 0.65, this.y);
        ctx.moveTo(this.x, this.y - innerRadius * 0.65);
        ctx.lineTo(this.x, this.y + innerRadius * 0.65);
        ctx.stroke();

        for (let i = 0; i < 12; i++) {
            const angle = ((Math.PI * 2) / 12) * i + this.frame * 0.08;
            const distance = outerRadius * (0.55 + (i % 3) * 0.16);
            const px = this.x + Math.cos(angle) * distance;
            const py = this.y + Math.sin(angle) * distance;
            ctx.fillStyle = `rgba(255, 225, 100, ${alpha * 0.8})`;
            ctx.beginPath();
            ctx.arc(px, py, 2.2 * (1 - progress * 0.5), 0, Math.PI * 2);
            ctx.fill();
        }
    }

    drawJuriFeng(alpha, progress) {
        for (let i = 0; i < 4; i++) {
            const angle = this.frame * 0.16 + i * (Math.PI / 2);
            const orbit = 14 + this.frame * 1.4;
            const px = this.x + Math.cos(angle) * orbit;
            const py = this.y + Math.sin(angle) * orbit;
            ctx.fillStyle = `rgba(215, 95, 255, ${alpha * 0.9})`;
            ctx.beginPath();
            ctx.arc(px, py, 6 * (1 - progress * 0.5), 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.strokeStyle = `rgba(245, 170, 255, ${alpha})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(this.x, this.y, 22 + this.frame, 0, Math.PI * 2);
        ctx.stroke();
    }

    drawEvilRyuDarkBeam(alpha, progress) {
        const beamWidth = Math.max(12, 42 - this.frame * 0.7);
        ctx.fillStyle = `rgba(75, 15, 130, ${alpha * 0.85})`;
        ctx.fillRect(this.x - 65, this.y - beamWidth * 0.5, 130, beamWidth);

        ctx.strokeStyle = `rgba(160, 90, 255, ${alpha})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(this.x - 65, this.y);
        ctx.lineTo(this.x + 65, this.y);
        ctx.stroke();
    }

    drawHugoSuplex(alpha, progress) {
        const impact = 20 + this.frame * 1.9;
        for (let i = 0; i < 2; i++) {
            ctx.strokeStyle = `rgba(255, 210, 120, ${alpha * (1 - i * 0.25)})`;
            ctx.lineWidth = 6 * (1 - progress * 0.65);
            ctx.beginPath();
            ctx.arc(this.x, this.y + i * 4, impact - i * 8, Math.PI * 0.1, Math.PI * 0.9);
            ctx.stroke();
        }

        ctx.fillStyle = `rgba(255, 235, 175, ${alpha * 0.85})`;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 0.52, 0, Math.PI * 2);
        ctx.fill();
    }

    isFinished() {
        return this.frame >= this.maxFrames;
    }
}

class Projectile {
    constructor(x, y, direction, damage, ownerIsPlayer1, ammoImage, speedMultiplier = 1, options = null) {
        this.x = x;
        this.y = y;
        this.velocityX = direction * 8 * speedMultiplier;
        this.velocityY = 0;
        this.damage = damage;
        this.ownerIsPlayer1 = ownerIsPlayer1;
        this.ammoImage = ammoImage;
        // radius affects collision; keep it conservative.
        this.radius = options?.radius ?? 20;
        // drawRadius is purely visual. Default to ~fighter head radius (45) so ammo is "head-sized".
        this.drawRadius = options?.drawRadius ?? 45;
        this.active = true;

        this.homingTarget = options?.homingTarget ?? null;
        this.homingStrength = options?.homingStrength ?? 0;
        this.maxSpeed = options?.maxSpeed ?? (10 * speedMultiplier);

        this.vfxTrailKey = options?.vfxTrailKey ?? null;
        this.isMissile = !!options?.isMissile;
        this.noUltimateGain = !!options?.noUltimateGain;
        this.bounceOnWalls = !!options?.bounceOnWalls;
        this.persistUntilHit = !!options?.persistUntilHit;
    }

    update() {
        if (this.homingTarget && this.homingStrength > 0 && this.homingTarget.health > 0) {
            const target = this.homingTarget;
            const targetCenterY = target.y - (target.headRadius * 2 + target.bodyHeight + target.legLength) / 2;
            const dx = target.x - this.x;
            const dy = targetCenterY - this.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;

            const speed = Math.min(this.maxSpeed, Math.sqrt(this.velocityX * this.velocityX + this.velocityY * this.velocityY) || this.maxSpeed);
            const desiredVX = (dx / dist) * speed;
            const desiredVY = (dy / dist) * speed;

            const steer = Math.max(0, Math.min(1, this.homingStrength));
            this.velocityX += (desiredVX - this.velocityX) * steer;
            this.velocityY += (desiredVY - this.velocityY) * steer;
        }

        this.x += this.velocityX;
        this.y += this.velocityY;

        if (this.bounceOnWalls) {
            if (this.x - this.radius <= 0) {
                this.x = this.radius;
                this.velocityX = Math.abs(this.velocityX);
            } else if (this.x + this.radius >= canvas.width) {
                this.x = canvas.width - this.radius;
                this.velocityX = -Math.abs(this.velocityX);
            }
        }

        if (!this.persistUntilHit && (this.x < -50 || this.x > canvas.width + 50 || this.y < -50 || this.y > canvas.height + 50)) {
            this.active = false;
        }
    }

    draw() {
        // Optional SVG trail (e.g. missiles)
        if (this.vfxTrailKey && typeof images !== 'undefined' && images.effects) {
            const trailImg = images.effects[this.vfxTrailKey];
            if (trailImg && trailImg.complete && trailImg.naturalWidth > 0) {
                const speed = Math.sqrt(this.velocityX * this.velocityX + this.velocityY * this.velocityY) || 1;
                const size = Math.max(36, this.radius * 2.6);
                const angle = Math.atan2(this.velocityY, this.velocityX);
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = 0.55;
                ctx.translate(this.x - (this.velocityX / speed) * 14, this.y - (this.velocityY / speed) * 14);
                ctx.rotate(angle);
                ctx.drawImage(trailImg, -size * 0.7, -size / 2, size, size);
                ctx.restore();
            }
        }

        ctx.save();
        ctx.translate(this.x, this.y);

        // Orient to travel direction (no spinning).
        const travelAngle = Math.atan2(this.velocityY, this.velocityX);
        if (Number.isFinite(travelAngle)) {
            ctx.rotate(travelAngle);
        }

        const ammoImg = images.ammos[this.ammoImage];
        if (ammoImg && ammoImg.complete && ammoImg.naturalWidth > 0) {
            const size = this.drawRadius * 2;
            ctx.drawImage(ammoImg, -this.drawRadius, -this.drawRadius, size, size);
        } else {
            ctx.strokeStyle = '#ff5722';
            ctx.fillStyle = '#ff9800';
            ctx.lineWidth = 3;

            ctx.beginPath();
            for (let i = 0; i < 8; i++) {
                const angle = (Math.PI / 4) * i;
                const radius = i % 2 === 0 ? this.radius : this.radius * 0.5;
                const x = Math.cos(angle) * radius;
                const y = Math.sin(angle) * radius;
                if (i === 0) {
                    ctx.moveTo(x, y);
                } else {
                    ctx.lineTo(x, y);
                }
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#ffeb3b';
            ctx.beginPath();
            ctx.arc(0, 0, this.radius * 0.4, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();

        ctx.fillStyle = 'rgba(255, 152, 0, 0.2)';
        ctx.beginPath();
        ctx.arc(this.x - this.velocityX * 1.5, this.y, this.radius * 0.5, 0, Math.PI * 2);
        ctx.fill();
    }

    checkCollision(target) {
        if (!this.active) return false;
        if (!target.canBeHitByAttack('projectile')) return false;
        if (target.controls.isPlayer1 === this.ownerIsPlayer1) return false;

        const targetCenterY = target.y - (target.headRadius * 2 + target.bodyHeight + target.legLength) / 2;

        const dx = this.x - target.x;
        const dy = this.y - targetCenterY;
        const distance = Math.sqrt(dx * dx + dy * dy);

        const hitRadius = this.radius + target.headRadius + 30;
        return distance < hitRadius;
    }
}

window.HitEffect = HitEffect;
window.ParryEffect = ParryEffect;
window.UltimateEffect = UltimateEffect;

class SpriteEffect {
    constructor(x, y, effectKey, options = null) {
        this.x = x;
        this.y = y;
        this.effectKey = effectKey;
        this.frame = 0;
        this.maxFrames = options?.maxFrames ?? 18;
        this.baseSize = options?.baseSize ?? 78;
        this.composite = options?.composite ?? 'lighter';
        this.rotation = options?.rotation ?? 0;
        this.rotationSpeed = options?.rotationSpeed ?? 0.12;
        this.grow = options?.grow ?? 2.6;
        this.alpha = options?.alpha ?? 0.9;
    }

    update() {
        this.frame++;
        this.rotation += this.rotationSpeed;
    }

    draw() {
        if (typeof images === 'undefined' || !images.effects) return;
        const img = images.effects[this.effectKey];
        if (!img || !img.complete || img.naturalWidth === 0) return;

        const progress = this.frame / this.maxFrames;
        const a = Math.max(0, Math.min(1, this.alpha * (1 - progress)));
        const size = Math.max(8, this.baseSize + this.grow * this.frame);

        ctx.save();
        ctx.globalCompositeOperation = this.composite;
        ctx.globalAlpha = ctx.globalAlpha * a;
        ctx.translate(this.x, this.y);
        ctx.rotate(this.rotation);
        ctx.drawImage(img, -size / 2, -size / 2, size, size);
        ctx.restore();
    }

    isFinished() {
        return this.frame >= this.maxFrames;
    }
}

window.SpriteEffect = SpriteEffect;
window.Projectile = Projectile;
