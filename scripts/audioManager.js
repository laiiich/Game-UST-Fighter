class AudioManager {
    constructor(settings = null) {
        this.settings = settings;
        this.bgm = null;
        this.musicVolume = (settings?.musicVolume ?? 0) / 100;
        this.sfxVolume = (settings?.sfxVolume ?? 0) / 100;
        this.bgmStarted = false;
        this.unlockBound = false;
        this.ultimateVolumeMultiplier = 1.35;
        this.audioCtx = null;
        this.muted = false;
        try {
            this.muted = localStorage.getItem('ustFighter.muted.v1') === '1';
        } catch (e) {
            this.muted = false;
        }

        this.paths = {
            bgm: 'sound_assets/bgm/ust_anthem_game.m4a',
            jump: 'sound_assets/sound_effects/jump.mp3',
            hit: 'sound_assets/sound_effects/hit.mp3',
            throw: 'sound_assets/sound_effects/throw.mp3'
        };

        this.ultimatePaths = {
            desmond: 'sound_assets/sound_effects/ultimate/desmondUlt.mp3',
            andrew: 'sound_assets/sound_effects/ultimate/andrewUlt.mp3',
            gibson: 'sound_assets/sound_effects/ultimate/gibsonUlt.mp3',
            kenneth: 'sound_assets/sound_effects/ultimate/kennethUlt.mp3',
            cecia: 'sound_assets/sound_effects/ultimate/ceciaUlt.mp3',
            raymond: 'sound_assets/sound_effects/ultimate/raymondUlt.mp3',
            cindy: 'sound_assets/sound_effects/ultimate/cindyUlt.mp3',
            dyy: 'sound_assets/sound_effects/ultimate/dyyUlt.mp3',
            pearl: 'sound_assets/sound_effects/ultimate/pearlUlt.mp3',
            dekai: 'sound_assets/sound_effects/ultimate/dekaiUlt.mp3',
            ziyi: 'sound_assets/sound_effects/ultimate/ziyiUlt.mp3',
            charles: 'sound_assets/sound_effects/ultimate/charlesUlt.mp3'
        };

        this.initializeAudioElements();
    }

    initializeAudioElements() {
        this.bgm = new Audio(this.paths.bgm);
        this.bgm.loop = true;
        this.bgm.preload = 'auto';

        const musicVolume = this.settings?.musicVolume ?? 0;
        const sfxVolume = this.settings?.sfxVolume ?? 0;
        this.setMusicVolume(musicVolume);
        this.setSfxVolume(sfxVolume);
    }

    setupUnlockHandlers() {
        if (this.unlockBound) return;
        this.unlockBound = true;

        const unlock = () => {
            this.startBgm();
        };

        ['pointerdown', 'keydown', 'touchstart'].forEach(eventName => {
            window.addEventListener(eventName, unlock, { passive: true, once: true });
        });
    }

    resumeAudio() {
        if (this.bgm && this.bgmStarted && this.bgm.paused) {
            this.bgm.play().catch(() => {
                this.setupUnlockHandlers();
            });
        }
    }

    setMusicVolume(volume) {
        const normalized = Math.max(0, Math.min(1, Number(volume) / 100));
        this.musicVolume = normalized;
        if (this.bgm) {
            this.bgm.volume = normalized;
        }
    }

    setSfxVolume(volume) {
        const normalized = Math.max(0, Math.min(1, Number(volume) / 100));
        this.sfxVolume = normalized;
    }

    startBgm() {
        if (this.bgmStarted) return;

        if (!this.bgm) return;

        this.bgm.currentTime = 0;
        this.bgm.play().then(() => {
            this.bgmStarted = true;
        }).catch(() => {
            this.setupUnlockHandlers();
        });
    }

    playSfx(name, options = {}) {
        const sfxPath = this.paths[name];
        if (!sfxPath) return;

        const sfxAudio = new Audio(sfxPath);
        const volume = typeof options.volume === 'number' ? options.volume : 1;
        const playbackRate = typeof options.playbackRate === 'number' ? options.playbackRate : 1;
        const startTime = typeof options.startTime === 'number' ? options.startTime : 0;
        sfxAudio.volume = Math.max(0, Math.min(1, this.sfxVolume * volume));
        sfxAudio.playbackRate = Math.max(0.5, Math.min(2, playbackRate));
        sfxAudio.preload = 'auto';
        sfxAudio.currentTime = Math.max(0, startTime);
        sfxAudio.play().catch(() => {
            // Ignore blocked SFX playback errors.
        });
    }

    playJump() {
        this.playSfx('jump');
    }

    playHit(intensity = 1) {
        const clamped = Math.max(0.5, Math.min(1.8, intensity));
        this.playSfx('hit', {
            volume: Math.min(1.2, 0.75 + clamped * 0.35),
            playbackRate: 0.96 + Math.random() * 0.08
        });

        if (clamped > 1.2) {
            setTimeout(() => {
                this.playSfx('hit', {
                    volume: 0.45,
                    playbackRate: 0.85 + Math.random() * 0.05,
                    startTime: 0.01
                });
            }, 28);
        }
    }

    playBlock() {
        this.playSfx('hit', {
            volume: 0.45,
            playbackRate: 0.78 + Math.random() * 0.04,
            startTime: 0.02
        });
    }

    playParry() {
        this.playSfx('hit', {
            volume: 0.65,
            playbackRate: 1.3 + Math.random() * 0.08
        });
        this.playSfx('jump', {
            volume: 0.2,
            playbackRate: 1.45
        });
    }

    playGuardBreak() {
        this.playSfx('hit', {
            volume: 0.95,
            playbackRate: 0.72
        });
        setTimeout(() => {
            this.playSfx('hit', {
                volume: 0.5,
                playbackRate: 0.62,
                startTime: 0.03
            });
        }, 40);
    }

    playThrow() {
        this.playSfx('throw');
    }

    playUltimate(characterKey) {
        const key = String(characterKey || '').trim().toLowerCase();
        const mappedPath = this.ultimatePaths[key];

        if (mappedPath) {
            const sfxAudio = new Audio(mappedPath);
            sfxAudio.volume = Math.max(0, Math.min(1, this.sfxVolume * this.ultimateVolumeMultiplier));
            sfxAudio.playbackRate = 1;
            sfxAudio.preload = 'auto';
            sfxAudio.currentTime = 0;
            sfxAudio.play().catch(() => {
                // Ignore blocked SFX playback errors.
            });
            return;
        }

        const fallbackPath = this.ultimatePaths.desmond;
        if (!fallbackPath) return;
        const sfxAudio = new Audio(fallbackPath);
        sfxAudio.volume = Math.max(0, Math.min(1, this.sfxVolume * this.ultimateVolumeMultiplier));
        sfxAudio.playbackRate = 1;
        sfxAudio.preload = 'auto';
        sfxAudio.currentTime = 0;
        sfxAudio.play().catch(() => {
            // Ignore blocked SFX playback errors.
        });
    }

    ensureAudioContext() {
        if (this.audioCtx) {
            if (this.audioCtx.state === 'suspended') {
                this.audioCtx.resume().catch(() => {});
            }
            return this.audioCtx;
        }
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        this.audioCtx = new Ctx();
        return this.audioCtx;
    }

    playSynthTone(freq, durationSec, type = 'sine', gainPeak = 0.14, endFreq = null) {
        if (this.muted || this.sfxVolume <= 0) return;
        const ctx = this.ensureAudioContext();
        if (!ctx) return;

        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (endFreq !== null) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + durationSec);
        }
        const vol = Math.max(0.001, Math.min(0.4, gainPeak * this.sfxVolume));
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + durationSec + 0.01);
    }

    playUiClick() {
        this.playSynthTone(620, 0.055, 'triangle', 0.12, 880);
    }

    playCountdownBeep(isGo = false) {
        if (isGo) {
            this.playSynthTone(880, 0.18, 'square', 0.14, 1174);
        } else {
            this.playSynthTone(440, 0.1, 'sine', 0.13);
        }
    }

    playRoundEnd(isWin = true) {
        if (isWin) {
            this.playSynthTone(523.25, 0.12, 'triangle', 0.15);
            setTimeout(() => this.playSynthTone(659.25, 0.12, 'triangle', 0.15), 110);
            setTimeout(() => this.playSynthTone(783.99, 0.24, 'triangle', 0.18), 220);
        } else {
            this.playSynthTone(392.0, 0.14, 'sawtooth', 0.11);
            setTimeout(() => this.playSynthTone(311.13, 0.24, 'sawtooth', 0.11), 130);
        }
    }

    toggleMute() {
        this.muted = !this.muted;
        if (this.bgm) {
            this.bgm.muted = this.muted;
        }
        try {
            localStorage.setItem('ustFighter.muted.v1', this.muted ? '1' : '0');
        } catch (e) {
            // Ignore storage errors
        }
        return this.muted;
    }
}

window.AudioManager = AudioManager;
