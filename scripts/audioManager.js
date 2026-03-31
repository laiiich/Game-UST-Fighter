class AudioManager {
    constructor(settings = null) {
        this.settings = settings;
        this.bgm = null;
        this.musicVolume = (settings?.musicVolume ?? 0) / 100;
        this.sfxVolume = (settings?.sfxVolume ?? 0) / 100;
        this.bgmStarted = false;
        this.unlockBound = false;

        this.paths = {
            bgm: 'sound_assets/bgm/ust_anthem_game.m4a',
            jump: 'sound_assets/sound_effects/jump.mp3',
            hit: 'sound_assets/sound_effects/hit.mp3',
            throw: 'sound_assets/sound_effects/throw.mp3',
            ultimate: 'sound_assets/sound_effects/ultimate.mp3'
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

    playUltimate() {
        this.playSfx('ultimate');
    }
}

window.AudioManager = AudioManager;
