// Game Canvas Setup
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// Fixed logical arena resolution (2:1 aspect ratio) so gameplay physics and room size
// are identical across all devices and window sizes.
const ARENA_LOGICAL_WIDTH = 1280;
const ARENA_LOGICAL_HEIGHT = 640;

function resizeCanvas() {
    if (canvas.width !== ARENA_LOGICAL_WIDTH) {
        canvas.width = ARENA_LOGICAL_WIDTH;
    }
    if (canvas.height !== ARENA_LOGICAL_HEIGHT) {
        canvas.height = ARENA_LOGICAL_HEIGHT;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// Game Constants
const GRAVITY = 0.8;
const HITSTOP_FRAMES_LIGHT = 3;
const HITSTOP_FRAMES_MEDIUM = 5;
const HITSTOP_FRAMES_HEAVY = 7;
const SETTINGS_STORAGE_KEY = 'ustFighter.settings.v2';
const PROGRESS_STORAGE_KEY = 'ustFighter.progress.v1';
const USERS_STORAGE_KEY = 'ustFighter.users.v1';
const SESSION_STORAGE_KEY = 'ustFighter.session.v1';
const LEADERBOARD_STORAGE_KEY = 'ustFighter.leaderboard.v1';
const CHEAT_STORAGE_KEY = 'ustFighter.cheat.v1';

let cheatModeEnabled = false;
let cheatHintUntilMs = 0;
let cheatHintText = '';

function loadCheatMode() {
    // Cheat mode is per-match only (not persisted).
    cheatModeEnabled = false;
    updateCheatIndicator();
}

function saveCheatMode() {
    // No-op: cheat mode is not persisted.
}

function updateCheatIndicator() {
    const node = document.getElementById('cheat-indicator');
    if (!node) return;

    const now = performance.now();
    if (now < cheatHintUntilMs) {
        node.textContent = cheatHintText || 'CHEAT NOT AVAILABLE';
        node.style.display = 'block';
        return;
    }

    node.textContent = 'CHEAT MODE';
    const isMultiplayer = typeof gameMode !== 'undefined' && gameMode === 'multiplayer';
    node.style.display = cheatModeEnabled && !isMultiplayer ? 'block' : 'none';
}

function showCheatNotAvailableHint() {
    cheatHintText = 'CHEAT NOT AVAILABLE';
    cheatHintUntilMs = performance.now() + 1500;
    updateCheatIndicator();
    setTimeout(() => updateCheatIndicator(), 1600);
}

function toggleCheatMode() {
    cheatModeEnabled = !cheatModeEnabled;
    updateCheatIndicator();
}

function resetCheatModeForNewMatch() {
    cheatModeEnabled = false;
    updateCheatIndicator();
}

function normalizeUsername(name) {
    return String(name || '').trim();
}

function validateUsername(name) {
    const n = normalizeUsername(name);
    if (n.length < 3 || n.length > 16) return 'Username must be 3–16 characters.';
    if (!/^[a-zA-Z0-9_]+$/.test(n)) return 'Username can only contain letters, numbers, and underscore.';
    return null;
}

function validatePassword(pw) {
    const p = String(pw || '');
    if (p.length < 4) return 'Password must be at least 4 characters.';
    return null;
}

function loadUsers() {
    try {
        const raw = localStorage.getItem(USERS_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
        return {};
    }
}

function saveUsers(users) {
    try {
        localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users || {}));
    } catch (error) {
        // Ignore
    }
}

function loadSession() {
    try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        const username = normalizeUsername(parsed.username);
        if (!username) return null;
        return { username };
    } catch (error) {
        return null;
    }
}

function saveSession(username) {
    try {
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ username: normalizeUsername(username) }));
    } catch (error) {
        // Ignore
    }
}

function clearSession() {
    try {
        localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch (error) {
        // Ignore
    }
}

function applyLeaderboardSnapshot(board) {
    serverLeaderboardCache = board && typeof board === 'object' ? board : {};
}

function loadLeaderboard() {
    // Return server cache if available (for multiplayer)
    if (serverLeaderboardCache && typeof serverLeaderboardCache === 'object') {
        return serverLeaderboardCache;
    }
    // Fallback to empty object
    return {};
}

function getMultiplayerRoleForPlayer(player) {
    if (!player) return null;
    return player.controls?.isPlayer1 ? 'p1' : 'p2';
}

function getMultiplayerPlayerByRole(role) {
    if (role === 'p1') return player1 || null;
    if (role === 'p2') return player2 || null;
    return null;
}

function getMultiplayerStatsByRole(role) {
    if (role === 'p1') return matchStats.player1 || null;
    if (role === 'p2') return matchStats.player2 || null;
    return null;
}

function applyPlayerSnapshotToPlayer(targetPlayer, data) {
    if (!targetPlayer || !data) return;

    const forceExactState = onlineMatchBootstrapFrames > 0;

    targetPlayer.x = lerp(targetPlayer.x, data.x, 0.9);
    targetPlayer.y = lerp(targetPlayer.y, data.y, 0.9);
    targetPlayer.velocityX = data.vx;
    targetPlayer.velocityY = data.vy;
    targetPlayer.facingRight = data.facingRight;

    // During the bootstrap window, accept the authoritative value exactly so a new
    // round cannot inherit stale combat state from the previous one.
    if (typeof data.hp === 'number' && (forceExactState || targetPlayer.health > data.hp)) {
        targetPlayer.health = clamp(data.hp, 0, targetPlayer.maxHealth);
    }
    const hpBarId = targetPlayer.controls?.isPlayer1 ? 'player1-health' : 'player2-health';
    const hpBar = document.getElementById(hpBarId);
    if (hpBar) {
        hpBar.style.width = Math.max(0, (targetPlayer.health / targetPlayer.maxHealth) * 100) + '%';
    }

    if (typeof data.ult === 'number') {
        targetPlayer.ultimate = clamp(data.ult, 0, targetPlayer.maxUltimate);
        targetPlayer.gainUltimate(0);
    }

    if (typeof data.blockStamina === 'number') {
        const incoming = clamp(data.blockStamina, 0, targetPlayer.maxBlockStamina);
        if (forceExactState || Math.abs(targetPlayer.blockStamina - incoming) > 6) {
            targetPlayer.blockStamina = incoming;
            if (typeof data.blockCooldown === 'number') {
                targetPlayer.blockCooldown = Math.max(0, data.blockCooldown);
            }
            targetPlayer.updateBlockStaminaDisplay();
        }
    }

    if (typeof data.shieldDisabledFrames === 'number') {
        targetPlayer.shieldDisabledFrames = Math.max(0, Math.floor(data.shieldDisabledFrames));
    }
    if (typeof data.infiniteShieldFrames === 'number') {
        targetPlayer.infiniteShieldFrames = Math.max(0, Math.floor(data.infiniteShieldFrames));
    }

    if (typeof data.throwAmmo === 'number') {
        const incomingAmmo = clamp(data.throwAmmo, 0, 99);
        if (forceExactState || Math.abs(targetPlayer.throwAmmo - incomingAmmo) > 1) {
            targetPlayer.throwAmmo = incomingAmmo;
            const ammoId = targetPlayer.controls?.isPlayer1 ? 'p1-throw-ammo' : 'p2-throw-ammo';
            const ammoNode = document.getElementById(ammoId);
            if (ammoNode) ammoNode.textContent = String(targetPlayer.throwAmmo);
        }
    }
}

function applyIncomingMultiplayerStateSnapshot(data) {
    if (!data) return;

    if (gameMode === 'multiplayer' && onlineMatchToken && data.matchToken && data.matchToken !== onlineMatchToken) {
        return;
    }
    
    // Skip stale packets from previous rounds
    if (gameMode === 'multiplayer' && typeof data.roundSeq === 'number' && data.roundSeq !== onlineRoundSeq) {
        return;
    }
    
    // Guard against applying state during game initialization (before gameRunning is set but after players created)
    // However, ALWAYS allow final roundOver signals even if gameRunning is false
    const isGameEndSignal = data.sync?.roundOver === true;
    if (!gameRunning && !roundOver && !isGameEndSignal) {
        return;
    }

    const role = data.subjectRole === 'p1' || data.subjectRole === 'p2'
        ? data.subjectRole
        : (onlinePlayerNumber === 2 ? 'p1' : 'p2');
    const targetPlayer = getMultiplayerPlayerByRole(role);
    if (targetPlayer) {
        applyPlayerSnapshotToPlayer(targetPlayer, data);
    }

    const targetStats = getMultiplayerStatsByRole(role);
    if (targetStats && data.matchStats) {
        targetStats.damageDealt = data.matchStats.damageDealt || 0;
        targetStats.damageTaken = data.matchStats.damageTaken || 0;
        targetStats.hitsLanded = data.matchStats.hitsLanded || 0;
        targetStats.guardBreaks = data.matchStats.guardBreaks || 0;
        targetStats.maxCombo = data.matchStats.maxCombo || 0;
        targetStats.blocks = data.matchStats.blocks || 0;
        targetStats.parries = data.matchStats.parries || 0;
        targetStats.throws = data.matchStats.throws || 0;
        targetStats.ultimatesUsed = data.matchStats.ultimatesUsed || 0;
    }

    if (data.sync && player1 && player2) {
        const { p1Hp, p2Hp, p1Ult, p2Ult, p1BlockStamina, p2BlockStamina, p1BlockCooldown, p2BlockCooldown, p1ShieldDisabledFrames, p2ShieldDisabledFrames, p1InfiniteShieldFrames, p2InfiniteShieldFrames, p1ThrowAmmo, p2ThrowAmmo, time, roundOver: syncedRoundOver } = data.sync;
        // Authoritative HP sync from host (full sync block overrides all local changes)
        if (typeof p1Hp === 'number') {
            player1.health = clamp(p1Hp, 0, player1.maxHealth);
            const bar = document.getElementById('player1-health');
            if (bar) bar.style.width = Math.max(0, (player1.health / player1.maxHealth) * 100) + '%';
        }
        if (typeof p2Hp === 'number') {
            player2.health = clamp(p2Hp, 0, player2.maxHealth);
            const bar = document.getElementById('player2-health');
            if (bar) bar.style.width = Math.max(0, (player2.health / player2.maxHealth) * 100) + '%';
        }

        if (typeof p1Ult === 'number') {
            player1.ultimate = clamp(p1Ult, 0, player1.maxUltimate);
            player1.gainUltimate(0);
        }
        if (typeof p2Ult === 'number') {
            player2.ultimate = clamp(p2Ult, 0, player2.maxUltimate);
            player2.gainUltimate(0);
        }

        if (typeof p1BlockStamina === 'number') {
            const incoming = clamp(p1BlockStamina, 0, player1.maxBlockStamina);
            if (Math.abs(player1.blockStamina - incoming) > 6) {
                player1.blockStamina = incoming;
                if (typeof p1BlockCooldown === 'number') {
                    player1.blockCooldown = Math.max(0, p1BlockCooldown);
                }
                player1.updateBlockStaminaDisplay();
            }
        }
        if (typeof p2BlockStamina === 'number') {
            const incoming = clamp(p2BlockStamina, 0, player2.maxBlockStamina);
            if (Math.abs(player2.blockStamina - incoming) > 6) {
                player2.blockStamina = incoming;
                if (typeof p2BlockCooldown === 'number') {
                    player2.blockCooldown = Math.max(0, p2BlockCooldown);
                }
                player2.updateBlockStaminaDisplay();
            }
        }

        if (typeof p1ShieldDisabledFrames === 'number') player1.shieldDisabledFrames = Math.max(0, Math.floor(p1ShieldDisabledFrames));
        if (typeof p2ShieldDisabledFrames === 'number') player2.shieldDisabledFrames = Math.max(0, Math.floor(p2ShieldDisabledFrames));
        if (typeof p1InfiniteShieldFrames === 'number') player1.infiniteShieldFrames = Math.max(0, Math.floor(p1InfiniteShieldFrames));
        if (typeof p2InfiniteShieldFrames === 'number') player2.infiniteShieldFrames = Math.max(0, Math.floor(p2InfiniteShieldFrames));

        if (typeof p1ThrowAmmo === 'number') {
            player1.throwAmmo = clamp(p1ThrowAmmo, 0, 99);
            const node = document.getElementById('p1-throw-ammo');
            if (node) node.textContent = String(player1.throwAmmo);
        }
        if (typeof p2ThrowAmmo === 'number') {
            player2.throwAmmo = clamp(p2ThrowAmmo, 0, 99);
            const node = document.getElementById('p2-throw-ammo');
            if (node) node.textContent = String(player2.throwAmmo);
        }
        if (typeof time === 'number') {
            gameTime = time;
            const t = document.getElementById('timer');
            if (t) t.textContent = gameTime;
        }

        // Sync map environment state from host
        if (typeof data.sync.mapActive === 'boolean') {
            mapEventState.active = data.sync.mapActive;
        }
        if (typeof data.sync.mapKind === 'string' || data.sync.mapKind === null) {
            mapEventState.kind = data.sync.mapKind;
        }
        if (typeof data.sync.mapLevel === 'number') {
            mapEventState.level = data.sync.mapLevel;
        }
        if (typeof data.sync.mapDurationMs === 'number') {
            mapEventState.durationMs = data.sync.mapDurationMs;
        }
        if (typeof data.sync.mapRemainingMs === 'number') {
            mapEventState.remainingMs = data.sync.mapRemainingMs;
        }
        if (typeof data.sync.mapWindDirection === 'number') {
            mapEventState.windDirection = data.sync.mapWindDirection;
        }
        if (typeof data.sync.mapWindSpeedPerFrame === 'number') {
            mapEventState.windSpeedPerFrame = data.sync.mapWindSpeedPerFrame;
        }
        if (typeof data.sync.mapWindVisualPhase === 'number') {
            mapEventState.windVisualPhase = data.sync.mapWindVisualPhase;
        }
        if (typeof data.sync.mapDarknessMaxAlpha === 'number') {
            mapEventState.darknessMaxAlpha = data.sync.mapDarknessMaxAlpha;
        }
        if (typeof data.sync.mapDarknessHoldMs === 'number') {
            mapEventState.darknessHoldMs = data.sync.mapDarknessHoldMs;
        }
        if (typeof data.sync.mapDarknessFadeMs === 'number') {
            mapEventState.darknessFadeMs = data.sync.mapDarknessFadeMs;
        }
        if (typeof data.sync.mapStarSpawnMs === 'number') {
            mapEventState.starSpawnMs = data.sync.mapStarSpawnMs;
        }
        if (typeof data.sync.mapStarTargetCount === 'number') {
            mapEventState.starTargetCount = data.sync.mapStarTargetCount;
        }
        // Note: We don't sync individual star positions; they're regenerated client-side each frame

        // Sync opponent name and character for matchStats if this is a remote player's final state
        if (syncedRoundOver) {
            const role = data.subjectRole === 'p1' ? 'p1' : (data.subjectRole === 'p2' ? 'p2' : (onlinePlayerNumber === 2 ? 'p1' : 'p2'));
            if (role === 'p1' && data.matchStats) {
                matchStats.player1.damageDealt = data.matchStats.damageDealt || 0;
                matchStats.player1.damageTaken = data.matchStats.damageTaken || 0;
                matchStats.player1.hitsLanded = data.matchStats.hitsLanded || 0;
                matchStats.player1.guardBreaks = data.matchStats.guardBreaks || 0;
                matchStats.player1.maxCombo = data.matchStats.maxCombo || 0;
                matchStats.player1.blocks = data.matchStats.blocks || 0;
                matchStats.player1.parries = data.matchStats.parries || 0;
                matchStats.player1.throws = data.matchStats.throws || 0;
                matchStats.player1.ultimatesUsed = data.matchStats.ultimatesUsed || 0;
            }
            if (role === 'p2' && data.matchStats) {
                matchStats.player2.damageDealt = data.matchStats.damageDealt || 0;
                matchStats.player2.damageTaken = data.matchStats.damageTaken || 0;
                matchStats.player2.hitsLanded = data.matchStats.hitsLanded || 0;
                matchStats.player2.guardBreaks = data.matchStats.guardBreaks || 0;
                matchStats.player2.maxCombo = data.matchStats.maxCombo || 0;
                matchStats.player2.blocks = data.matchStats.blocks || 0;
                matchStats.player2.parries = data.matchStats.parries || 0;
                matchStats.player2.throws = data.matchStats.throws || 0;
                matchStats.player2.ultimatesUsed = data.matchStats.ultimatesUsed || 0;
            }
            
            // Re-render if already at round over (stats were updated after first render)
            if (roundOver) {
                console.log('[applyIncomingMultiplayerStateSnapshot] Re-rendering stats after remote player data');
                renderMatchStats();
            }
        }
        
        // Allow round-end signals always
        if (syncedRoundOver && !roundOver) {
            endRound();
        }
    }
}

function ensureLeaderboardEntry(board, username) {
    const u = normalizeUsername(username);
    if (!u) return null;
    if (!board[u]) {
        board[u] = {
            username: u,
            matches: 0,
            wins: 0,
            losses: 0,
            lastPlayedAt: 0,
            lastCharacterKey: null
        };
    }
    return board[u];
}

function updateLeaderboardFromMatchStats() {
    if (gameMode !== 'multiplayer') {
        return;
    }

    if (gameMode === 'multiplayer' && networkSocket) {
        if (isOnlineHost) {
            networkSocket.emit('submitMatchResult', { matchStats });
        }
        return;
    }

    const board = loadLeaderboard();

    const p1Name = normalizeUsername(matchStats.player1?.name);
    const p2Name = normalizeUsername(matchStats.player2?.name);
    const mark = (name, didWin, didLose, characterKey) => {
        if (!name) return;
        const entry = ensureLeaderboardEntry(board, name);
        if (!entry) return;
        entry.matches += 1;
        if (didWin) entry.wins += 1;
        if (didLose) entry.losses += 1;
        entry.lastPlayedAt = Date.now();
        entry.lastCharacterKey = characterKey || null;
    };

    const isRankableName = (name) => {
        const n = String(name || '').trim();
        if (!n) return false;
        if (/^cpu\b/i.test(n)) return false;
        if (/^player\s*1$/i.test(n)) return false;
        if (/^player\s*2$/i.test(n)) return false;
        if (/^you$/i.test(n)) return false;
        if (/^opponent$/i.test(n)) return false;
        return true;
    };

    const w = matchStats.winner;
    if (w === 'player1') {
        if (isRankableName(p1Name)) mark(p1Name, true, false, matchStats.player1.characterKey);
        if (isRankableName(p2Name)) mark(p2Name, false, true, matchStats.player2.characterKey);
    } else if (w === 'player2') {
        if (isRankableName(p1Name)) mark(p1Name, false, true, matchStats.player1.characterKey);
        if (isRankableName(p2Name)) mark(p2Name, true, false, matchStats.player2.characterKey);
    } else if (w === 'cpu') {
        if (isRankableName(p1Name)) mark(p1Name, false, true, matchStats.player1.characterKey);
    } else {
        if (isRankableName(p1Name)) mark(p1Name, false, false, matchStats.player1.characterKey);
        if (isRankableName(p2Name)) mark(p2Name, false, false, matchStats.player2.characterKey);
    }

    saveLeaderboard(board);
}

function getSortedLeaderboardRows(board) {
    const rows = Object.values(board || {}).filter(x => x && typeof x === 'object' && x.username);
    return rows
        .map(row => {
            const matches = Number(row.matches || 0);
            const wins = Number(row.wins || 0);
            const losses = Number(row.losses || 0);
            const decided = wins + losses;
            const winRate = decided > 0 ? wins / decided : 0;
            return {
                username: row.username,
                matches,
                wins,
                losses,
                winRate
            };
        })
        .sort((a, b) => {
            if (b.wins !== a.wins) return b.wins - a.wins;
            if (b.winRate !== a.winRate) return b.winRate - a.winRate;
            if (b.matches !== a.matches) return b.matches - a.matches;
            return a.username.localeCompare(b.username);
        });
}

function getSignedInUsername() {
    return loadSession()?.username || null;
}

function setHomeError(nodeId, message) {
    const node = document.getElementById(nodeId);
    if (!node) return;
    node.textContent = message || '';
}

function updateHomeAuthUI() {
    const username = getSignedInUsername();
    const status = document.getElementById('auth-status');
    const onlineTabStatus = document.getElementById('online-tab-status');
    const onlineRoomBtn = document.querySelector('.online-room-btn');
    const tabs = document.getElementById('auth-tabs');
    const loginPane = document.getElementById('auth-pane-login');
    const registerPane = document.getElementById('auth-pane-register');
    const signedInActions = document.getElementById('auth-signed-in-actions');
    if (status) {
        status.textContent = username ? `Signed in as: ${username}` : 'Not signed in.';
    }
    if (onlineTabStatus) {
        onlineTabStatus.textContent = username
            ? 'Open the room browser to quick join, create, or pick a room.'
            : 'Sign in to enter online rooms.';
    }
    if (onlineRoomBtn) {
        onlineRoomBtn.disabled = !username;
        onlineRoomBtn.style.opacity = username ? '1' : '0.55';
    }

    const signedIn = !!username;
    if (tabs) tabs.style.display = signedIn ? 'none' : 'grid';
    if (signedInActions) signedInActions.style.display = signedIn ? 'flex' : 'none';
    if (loginPane) loginPane.style.display = signedIn ? 'none' : '';
    if (registerPane) registerPane.style.display = signedIn ? 'none' : '';
}

function setMainMenuTab(tabKey) {
    const key = tabKey === 'online' ? 'online' : 'local';
    activeMainMenuTab = key;

    const localTab = document.getElementById('main-tab-local');
    const onlineTab = document.getElementById('main-tab-online');
    const localPane = document.getElementById('main-pane-local');
    const onlinePane = document.getElementById('main-pane-online');

    if (localTab) {
        localTab.classList.toggle('active', key === 'local');
        localTab.setAttribute('aria-selected', key === 'local' ? 'true' : 'false');
    }
    if (onlineTab) {
        onlineTab.classList.toggle('active', key === 'online');
        onlineTab.setAttribute('aria-selected', key === 'online' ? 'true' : 'false');
    }
    if (localPane) localPane.classList.toggle('active', key === 'local');
    if (onlinePane) onlinePane.classList.toggle('active', key === 'online');
    updateHomeAuthUI();
}

function setAuthTab(tabKey) {
    const key = tabKey === 'register' ? 'register' : 'login';
    const loginTab = document.getElementById('auth-tab-login');
    const registerTab = document.getElementById('auth-tab-register');
    const loginPane = document.getElementById('auth-pane-login');
    const registerPane = document.getElementById('auth-pane-register');

    if (loginTab) {
        loginTab.classList.toggle('active', key === 'login');
        loginTab.setAttribute('aria-selected', key === 'login' ? 'true' : 'false');
    }
    if (registerTab) {
        registerTab.classList.toggle('active', key === 'register');
        registerTab.setAttribute('aria-selected', key === 'register' ? 'true' : 'false');
    }
    if (loginPane) loginPane.classList.toggle('active', key === 'login');
    if (registerPane) registerPane.classList.toggle('active', key === 'register');
}

// Exposed handlers for Home page forms
function handleRegister(event) {
    event?.preventDefault();
    setHomeError('register-error', '');
    const username = normalizeUsername(document.getElementById('register-username')?.value);
    const password = String(document.getElementById('register-password')?.value || '');

    const userErr = validateUsername(username);
    if (userErr) {
        setHomeError('register-error', userErr);
        return;
    }
    const passErr = validatePassword(password);
    if (passErr) {
        setHomeError('register-error', passErr);
        return;
    }

    const users = loadUsers();
    if (users[username]) {
        setHomeError('register-error', 'Username already exists. Please sign in instead.');
        return;
    }
    users[username] = { password };
    saveUsers(users);
    saveSession(username);
    updateHomeAuthUI();
    setHomeError('register-error', 'Account created. You are now signed in.');
}

function handleLogin(event) {
    event?.preventDefault();
    setHomeError('login-error', '');
    const username = normalizeUsername(document.getElementById('login-username')?.value);
    const password = String(document.getElementById('login-password')?.value || '');

    const userErr = validateUsername(username);
    if (userErr) {
        setHomeError('login-error', userErr);
        return;
    }
    const users = loadUsers();
    const record = users[username];
    if (!record) {
        setHomeError('login-error', 'Account not found. Please register first.');
        return;
    }
    if (record.password !== password) {
        setHomeError('login-error', 'Incorrect password.');
        return;
    }
    saveSession(username);
    updateHomeAuthUI();
    setHomeError('login-error', 'Signed in successfully.');
}

function handleLogout() {
    clearSession();
    updateHomeAuthUI();
}

function startPairUpFromHome() {
    openOnlineRoomBrowser();
}

function openMultiplayerMode() {
    openOnlineRoomBrowser();
}

function getProjectDetailsHtml() {
    return `
        <p><strong>Title of your game:</strong> UST Fighter</p>
        <p><strong>Game home page:</strong> <code>/index.html</code> (this menu screen)</p>
        <p><strong>What will be in it:</strong> description & instructions, registration, sign-in, and online pairing UI.</p>
        <p><strong>Game play page:</strong> in-game canvas + HUD after you press START FIGHT.</p>
        <p><strong>Describe the game:</strong> a Street-Fighter-style 2D fighting game with ultimates, throws, and multiple modes.</p>
        <p><strong>How to play:</strong> use movement + block + attacks to reduce opponent HP; build Ultimate to use special skills.</p>
        <p><strong>How to win/lose:</strong> KO the opponent or have higher HP at time-out.</p>
        <p><strong>Game over page:</strong> shows per-player match statistics, overall ranking, and quick restart/back to home.</p>
        <p><strong>Cheating:</strong> supported by a secret key (<code>C</code>) to toggle cheat mode on/off. When enabled, opponent HP decreases quickly.</p>
    `;
}

function openProjectDetailsMenu() {
    const node = document.getElementById('project-details-content');
    if (node) node.innerHTML = getProjectDetailsHtml();
    showMenuScreen('project-details-screen');
}

function closeProjectDetailsMenu() {
    openMainMenu();
}

function getGroundY() {
    return canvas.height - 100;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function lerp(current, target, alpha) {
    return current + (target - current) * alpha;
}

function sendMultiplayerStateSnapshot(subjectPlayer = null, options = {}) {
    const playerToSend = subjectPlayer || (onlinePlayerNumber === 2 ? player2 : player1);
    if (gameMode !== 'multiplayer' || !networkSocket || !playerToSend) {
        return;
    }

    const subjectRole = getMultiplayerRoleForPlayer(playerToSend) || (onlinePlayerNumber === 2 ? 'p2' : 'p1');
    const myStats = subjectRole === 'p2' ? matchStats.player2 : matchStats.player1;
    const payload = {
        roundSeq: onlineRoundSeq,
        matchToken: onlineMatchToken,
        subjectRole,
        x: playerToSend.x,
        y: playerToSend.y,
        vx: playerToSend.velocityX,
        vy: playerToSend.velocityY,
        hp: playerToSend.health,
        ult: playerToSend.ultimate,
        blockStamina: playerToSend.blockStamina,
        blockCooldown: playerToSend.blockCooldown,
        shieldDisabledFrames: playerToSend.shieldDisabledFrames,
        infiniteShieldFrames: playerToSend.infiniteShieldFrames,
        throwAmmo: playerToSend.throwAmmo,
        facingRight: playerToSend.facingRight,
        state: playerToSend.animationState,
        matchStats: {
            damageDealt: myStats.damageDealt,
            damageTaken: myStats.damageTaken,
            hitsLanded: myStats.hitsLanded,
            guardBreaks: myStats.guardBreaks,
            maxCombo: myStats.maxCombo,
            blocks: myStats.blocks,
            parries: myStats.parries,
            throws: myStats.throws,
            ultimatesUsed: myStats.ultimatesUsed
        }
    };

    if ((options.includeFullSync !== false) && isOnlineHost && player1 && player2) {
        payload.sync = {
            roundSeq: onlineRoundSeq,
            matchToken: onlineMatchToken,
            p1Hp: player1.health,
            p2Hp: player2.health,
            p1Ult: player1.ultimate,
            p2Ult: player2.ultimate,
            p1BlockStamina: player1.blockStamina,
            p2BlockStamina: player2.blockStamina,
            p1BlockCooldown: player1.blockCooldown,
            p2BlockCooldown: player2.blockCooldown,
            p1ShieldDisabledFrames: player1.shieldDisabledFrames,
            p2ShieldDisabledFrames: player2.shieldDisabledFrames,
            p1InfiniteShieldFrames: player1.infiniteShieldFrames,
            p2InfiniteShieldFrames: player2.infiniteShieldFrames,
            p1ThrowAmmo: player1.throwAmmo,
            p2ThrowAmmo: player2.throwAmmo,
            time: gameTime,
            // Map environment state sync (host authoritative)
            mapActive: mapEventState.active,
            mapKind: mapEventState.kind,
            mapLevel: mapEventState.level,
            mapDurationMs: mapEventState.durationMs,
            mapRemainingMs: mapEventState.remainingMs,
            mapWindDirection: mapEventState.windDirection,
            mapWindSpeedPerFrame: mapEventState.windSpeedPerFrame,
            mapWindVisualPhase: mapEventState.windVisualPhase,
            mapDarknessMaxAlpha: mapEventState.darknessMaxAlpha,
            mapDarknessHoldMs: mapEventState.darknessHoldMs,
            mapDarknessFadeMs: mapEventState.darknessFadeMs,
            mapStarCount: mapEventState.stars.length,
            mapStarSpawnMs: mapEventState.starSpawnMs,
            mapStarTargetCount: mapEventState.starTargetCount
        };
    }

    networkSocket.emit('playerState', payload);
}

function drawEffectSprite(effectKey, x, y, size, options = {}) {
    const img = images.effects?.[effectKey];
    if (!img || !img.complete || img.naturalWidth === 0) return false;

    const s = Math.max(1, Number(size || 0));
    const alpha = clamp(typeof options.alpha === 'number' ? options.alpha : 1, 0, 1);
    const rotation = Number(options.rotation || 0);
    const composite = options.composite || null;
    const flipX = !!options.flipX;

    ctx.save();
    if (composite) ctx.globalCompositeOperation = composite;
    ctx.globalAlpha = ctx.globalAlpha * alpha;
    ctx.translate(x, y);
    if (flipX) ctx.scale(-1, 1);
    if (rotation) ctx.rotate(rotation);
    ctx.drawImage(img, -s / 2, -s / 2, s, s);
    ctx.restore();
    return true;
}

// Image Assets
const images = {
    backgrounds: {},
    characters: {},
    ammos: {},
    effects: {}
};

// Keep this list in sync with the character PNGs in assets/characters/
// (which are copied into dist/assets/characters during build).
const CHARACTER_ASSET_KEYS = [
    'andrew',
    'cecia',
    'charles',
    'cindy',
    'dekai',
    'desmond',
    'dyy',
    'gibson',
    'kenneth',
    'pearl',
    'raymond',
    'ziyi'
];

// Keep this list in sync with assets/effects/*.svg
const EFFECT_SVG_KEYS = [
    'wind_domain',
    'poison_swamp',
    'phantom_clone',
    'poison_aura',
    'freeze_overlay',
    'invincible_aura',
    'super_armor_glint',
    'qi_charge',
    'mimic_mark',
    'crit_flash',
    'jackpot_flash',
    'dice_roll',
    'heal_heart',
    'blood_lifesteal',
    'missile_trail',
    'missile_explosion',
    'starfall_telegraph',
    'explosion_wave',
    'guard_break',
    'parry_spark',
    'hit_spark',
    'counter_crit',
    'slow_debuff',
    'shield_buff',
    'ultimate_burst'
];

// Load images
function loadImages() {
    // Load backgrounds
    images.backgrounds.peak = new Image();
    images.backgrounds.peak.src = 'assets/backgrounds/peak.png';
    
    images.backgrounds.sundial = new Image();
    images.backgrounds.sundial.src = 'assets/backgrounds/sundial.png';
    
    images.backgrounds.LSK = new Image();
    images.backgrounds.LSK.src = 'assets/backgrounds/LSK.png';
    
    images.backgrounds.shawNight = new Image();
    images.backgrounds.shawNight.src = 'assets/backgrounds/shawNight.png';
    
    // Load characters
    CHARACTER_ASSET_KEYS.forEach((characterKey) => {
        const characterImage = new Image();
        characterImage.src = `assets/characters/${characterKey}.png`;
        images.characters[characterKey] = characterImage;
    });
    
    // Load ammos
    CHARACTER_ASSET_KEYS.forEach((characterKey) => {
        const ammoImage = new Image();
        ammoImage.src = `assets/ammos/${characterKey}Ammo.PNG`;
        images.ammos[characterKey] = ammoImage;
    });

    // Load SVG effects (canvas drawImage supports SVG in modern browsers)
    EFFECT_SVG_KEYS.forEach((effectKey) => {
        const effectImage = new Image();
        effectImage.src = `assets/effects/${effectKey}.svg`;
        images.effects[effectKey] = effectImage;
    });
}

loadImages();

// Game Settings
let gameSettings = {
    background: 'peak',
    player1Character: 'desmond',
    player2Character: 'gibson',
    mode: 'pvp',
    cpuDifficulty: 'easy',
    musicVolume: 4,
    sfxVolume: 30,
    adaptiveDifficulty: true,
    performanceMode: false,
    training: {
        infiniteUltimate: false,
        showDamageStats: true
    },
    controls: {
        player1: {
            forward: 'd',
            back: 'a',
            up: 'w',
            down: 's',
            block: 's',
            punch: 'j',
            kick: 'k',
            throw: 'l',
            ultimate: 'u'
        },
        player2: {
            forward: 'ArrowLeft',
            back: 'ArrowRight',
            up: 'ArrowUp',
            down: 'ArrowDown',
            block: 'ArrowDown',
            punch: 'Numpad4',
            kick: 'Numpad5',
            throw: 'Numpad6',
            ultimate: 'Numpad0'
        }
    }
};

const CHARACTER_PROFILES = {
    desmond: {
        displayName: 'Desmond',
        intro: 'A hot-blooded all-round brawler with textbook fundamentals—best at breaking through head-on.',
        perkText: 'Passive [Fighting Spirit]: Base attack, defense, and max HP are 5% higher than other fighters.',
        perk: {
            damageMultiplier: 1.05,
            defenseMultiplier: 1.05,
            maxHealthMultiplier: 1.05
        },
        ultimate: {
            name: 'True Shoryuken',
            effectVariant: 'ryu-metsu',
            type: 'aerialRush',
            damage: 30,
            range: 120,
            startupFrames: 3,
            activeFrames: 16,
            recoveryFrames: 12,
            hitStunFrames: 28,
            knockbackX: 18,
            launchY: -14,
            invulnerableOnHit: 18,
            rushSpeed: 18,
            jumpBoost: 12
        }
    },
    andrew: {
        displayName: 'Andrew',
        intro: 'A calm tactician who disrupts defenses by controlling combo rhythm.',
        perkText: 'Passive [Deadly Rhythm]: Landing two consecutive basic attacks on the same target immediately knocks them down and extends knockdown duration.',
        perk: {
            deadlyRhythmHits: 2,
            deadlyRhythmExtraKnockdownFrames: 60
        },
        ultimate: {
            name: 'Beam Storm',
            effectVariant: 'gouken-ki',
            type: 'deathRay',
            damage: 16,
            beamLength: 450,
            beamWidth: 100,
            beamTicks: 4,
            tickIntervalFrames: 4,
            startupFrames: 6,
            recoveryFrames: 18,
            followOwner: true,
            ownerAdvanceSpeed: 6
        }
    },
    gibson: {
        displayName: 'Gibson',
        intro: 'A nimble ninja who strikes and vanishes like the wind, specializing in disruption.',
        perkText: 'Passive [Gravity Field]: A gravitational field surrounds Gibson and steadily damages nearby opponents.',
        perk: {
            moveSpeedMultiplier: 1.25,
            gravityFieldRadius: 145,
            gravityFieldDamage: 1.0,
            gravityFieldTickFrames: 18,
            gravityFieldPullStrength: 0.45
        },
        ultimate: {
            name: 'Gravity Domain',
            effectVariant: 'wind-domain',
            type: 'aura',
            kind: 'aura',
            durationFrames: 300,
            radius: 120,
            tickIntervalFrames: 12,
            damagePerTick: 1.5,
            pullStrength: 1.85,
            pullRadius: 210,
            followOwner: true,
            applySlowPercent: 0.2,
            applySlowFrames: 20
        }
    },
    kenneth: {
        displayName: 'Kenneth',
        intro: 'A genius inventor who suppresses opponents with gadgets and ranged tools.',
        perkText: 'Passive [Arsenal]: Throw ammo increased to 5. Thrown projectiles fly faster and deal more damage. Slightly higher max HP and defense.',
        perk: {
            maxThrowAmmo: 5,
            projectileSpeedMultiplier: 1.75,
            throwDamageMultiplier: 2.2,
            maxHealthMultiplier: 1.06,
            defenseMultiplier: 1.06
        },
        ultimate: {
            name: 'All-Out Barrage',
            effectVariant: 'kenneth-reload',
            type: 'missileBarrage',
            missileCount: 5,
            missileDamage: 13,
            missileSpeedMultiplier: 2.5,
            homingStrength: 0.15,
            recoveryFrames: 14,
            onlyResetProjectileCount: true,
            refreshThrows: true
        }
    },
    cecia: {
        displayName: 'Cecia',
        intro: 'A mysterious poison adept who excels at wearing enemies down over time.',
        perkText: 'Passive [Toxic Coating]: Dealing damage applies Poison for 2.5 seconds, dealing bonus damage equal to 8% of the triggering hit.',
        perk: {
            poisonOnHitPercentOfHitDamage: 0.07,
            poisonDurationFrames: 120
        },
        ultimate: {
            name: 'Toxic Swamp',
            effectVariant: 'poison-swamp',
            type: 'aura',
            kind: 'poisonSwamp',
            durationFrames: 250,
            radius: 150,
            tickIntervalFrames: 15,
            damagePerTick: 2.5,
            unblockable: true
        }
    },
    raymond: {
        displayName: 'Raymond',
        intro: 'A steady monk who neutralizes pressure and answers with a lethal burst.',
        perkText: 'Passive [Qi Guard]: Raymond has a larger shield and heals a little while blocking. Successfully blocking or parrying charges Qi, making your next attack deal double damage.',
        perk: {
            qiGuard: true,
            maxHealthMultiplier: 1.1,
            defenseMultiplier: 1.1,
            maxBlockStamina: 130,
            blockHealPerFrame: 0.2
        },
        ultimate: {
            name: 'Infinite Shield',
            effectVariant: 'shield_buff',
            type: 'shieldLock',
            durationFrames: 300,
            recoveryFrames: 12
        }
    },
    cindy: {
        displayName: 'Cindy',
        intro: 'An energetic cheerleader with exceptional sustain and survival tools.',
        perkText: 'Passive [Full of Energy]: Regenerate 2% of max HP every 5 seconds.',
        perk: {
            regenPercent: 0.025,
            regenIntervalFrames: 300
        },
        ultimate: {
            name: 'Heart Heal',
            effectVariant: 'heart-heal',
            type: 'healBuff',
            healPercent: 0.2,
            damageReductionMultiplier: 0.8,
            buffFrames: 180,
            recoveryFrames: 20
        }
    },
    dyy: {
        displayName: 'DYY',
        intro: 'A fallen berserker who trades blood for power.',
        perkText: 'Passive [Vampiric Blade]: Heal for 12% of the damage you deal.',
        perk: {
            lifestealPercent: 0.12
        },
        ultimate: {
            name: 'Blood Sacrifice',
            effectVariant: 'blood-sacrifice',
            type: 'bloodSacrifice',
            selfHpCostPercent: 0.2,
            explosionDamage: 30,
            radius: 100,
            recoveryFrames: 26
        }
    },
    pearl: {
        displayName: 'Pearl',
        intro: 'A frost mage specialized in hard crowd control and movement denial.',
        perkText: 'Passive [Chilling Erosion]: Dealing damage slows the enemy by 15% for 2.5 seconds (stacks up to 3).',
        perk: {
            slowOnHitPercent: 0.15,
            slowOnHitFrames: 120,
            slowMaxStacks: 2
        },
        ultimate: {
            name: 'Absolute Zero',
            effectVariant: 'absolute-zero',
            type: 'freezeStrike',
            damage: 15,
            range: 155,
            startupFrames: 6,
            activeFrames: 14,
            recoveryFrames: 12,
            hitStunFrames: 18,
            knockbackX: 10,
            launchY: -5,
            invulnerableOnHit: 10,
            freezeFrames: 55
        }
    },
    dekai: {
        displayName: 'Dekai',
        intro: 'A greedy adventurer whose damage output is never predictable.',
        perkText: 'Passive [Roll the Dice]: Each attack\'s damage randomly varies between 70% and 150%.',
        perk: {
            randomDamageMin: 0.7,
            randomDamageMax: 1.5
        },
        ultimate: {
            name: 'Jackpot Moment',
            effectVariant: 'jackpot',
            type: 'jackpot',
            baseDamage: 24,
            rollMin: 0.7,
            rollMax: 2.0,
            launchThreshold: 1.45,
            range: 120,
            startupFrames: 6,
            activeFrames: 14,
            recoveryFrames: 12
        }
    },
    charles: {
        displayName: 'Charles',
        intro: 'A heavily armored knight with unrivaled defense.',
        perkText: 'Passive [Heavy Armor]: Immune to hitstun and knockdown (super armor), but moves slower.',
        perk: {
            superArmor: true,
            moveSpeedMultiplier: 0.6,
            damageMultiplier: 0.85,
        },
        ultimate: {
            name: 'Iron Wall Stance',
            effectVariant: 'iron-wall',
            type: 'ironWall',
            buffFrames: 90,
            recoveryFrames: 40
        }
    },
    ziyi: {
        displayName: 'Ziyi',
        intro: 'A mysterious martial artist who excels at mirroring and countering enemy techniques.',
        perkText: 'Passive [Rebound Shot]: Ziyi\'s projectiles keep flying until they hit the opponent and bounce off walls instead of disappearing.',
        perk: {
            projectileBounceUntilHit: true,
            projectileBounceOnWalls: true
        },
        ultimate: {
            name: 'Twin Rebound',
            effectVariant: 'phantom-clone',
            type: 'projectileBarrage',
            projectileCount: 2,
            spawnFromEdges: true,
            projectileDamage: 20,
            projectileSpeedMultiplier: 1.15,
            projectileRadius: 26,
            projectileDrawRadius: 68,
            bounceOnWalls: true,
            persistentUntilHit: true,
            recoveryFrames: 16
        }
    }
};

function getCharacterProfileByKey(characterKey) {
    return CHARACTER_PROFILES[characterKey] || CHARACTER_PROFILES.desmond;
}

function getCharacterAssetKey(characterKey) {
    const profile = getCharacterProfileByKey(characterKey);
    return profile.assetCharacter || characterKey;
}

function getCharacterImageByKey(characterKey) {
    const assetKey = getCharacterAssetKey(characterKey);
    return images.characters[assetKey];
}

function createDefaultProgress() {
    return {
        totalMatches: 0,
        player1Wins: 0,
        player2Wins: 0,
        cpuWins: 0,
        longestCombo: 0,
        totalDamage: 0,
        sessionVersion: 1,
        updatedAt: Date.now()
    };
}

let playerProgress = createDefaultProgress();

let settingsOpenFromPause = false;
let gamePaused = false;
let activeMenuScreen = 'main-menu-screen';
let rebindingTarget = null;
let rebindLockUntil = 0;
let gameMode = 'pvp'; // 'pvp', 'cpu', 'training', 'multiplayer'
let cpuDifficulty = 'easy';
let cpuPlan = null;
let roundRevealTimeoutId = null;

let networkSocket = null;
let isOnlineHost = false;
let onlinePlayerNumber = 1;
let onlineMyName = null;
let onlineOpponentName = null;
let onlinePaused = false;
let onlineRoundSeq = 0;
let onlineMatchToken = null;
let activeMainMenuTab = 'local';
let onlineRoomList = [];
let onlineCurrentRoom = null;
let onlineSelectedRoomId = null;
let onlineRoomBrowserMessage = '';
let onlineSocketHandlersBound = false;
let onlineRoomRefreshTimer = null;
let onlineRoomPasswordContext = null;
let serverLeaderboardCache = null;

class CloudflareSocketClient {
    constructor(wsUrl) {
        this.listeners = new Map();
        this.connected = false;
        this.id = null;
        this.ws = new WebSocket(wsUrl);

        this.ws.addEventListener('open', () => {
            this.connected = true;
            this._trigger('connect');
        });

        this.ws.addEventListener('message', (evt) => {
            try {
                const msg = JSON.parse(evt.data);
                if (!msg || !msg.event) return;
                if (msg.event === 'connect' && msg.data?.id) {
                    this.id = msg.data.id;
                    return;
                }
                this._trigger(msg.event, msg.data);
            } catch (e) {
                // Ignore malformed payloads
            }
        });

        this.ws.addEventListener('error', () => {
            this._trigger('connect_error');
        });

        this.ws.addEventListener('close', () => {
            this.connected = false;
            this._trigger('disconnect');
        });
    }

    on(event, fn) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        this.listeners.get(event).push(fn);
        return this;
    }

    emit(event, data) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ event, data }));
        }
        return this;
    }

    disconnect() {
        this.connected = false;
        if (this.ws) {
            this.ws.close();
        }
    }

    _trigger(event, data) {
        const list = this.listeners.get(event);
        if (!list) return;
        for (const fn of list) {
            fn(data);
        }
    }
}

function createOnlineSocket() {
    const socketUrl = document.querySelector('meta[name="socket-server-url"]')?.content.trim();
    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (!socketUrl && (!isLocalhost || typeof window.io !== 'function')) {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        return new CloudflareSocketClient(`${proto}//${window.location.host}/ws`);
    }
    const options = { transports: ['websocket'], upgrade: false };
    return socketUrl ? window.io(socketUrl, options) : window.io(options);
}

const performanceTelemetry = {
    fps: 0,
    smoothedFps: 0,
    frameMs: 0,
    sampleCount: 0,
    lastUiUpdateAt: 0
};

const audioManager = new AudioManager(gameSettings);

const MULTIPLAYER_INTERNAL_CONTROLS = {
    player1: {
        forward: 'mp_p1_forward',
        back: 'mp_p1_back',
        up: 'mp_p1_up',
        down: 'mp_p1_down',
        block: 'mp_p1_block',
        punch: 'mp_p1_punch',
        kick: 'mp_p1_kick',
        throw: 'mp_p1_throw',
        ultimate: 'mp_p1_ultimate'
    },
    player2: {
        forward: 'mp_p2_forward',
        back: 'mp_p2_back',
        up: 'mp_p2_up',
        down: 'mp_p2_down',
        block: 'mp_p2_block',
        punch: 'mp_p2_punch',
        kick: 'mp_p2_kick',
        throw: 'mp_p2_throw',
        ultimate: 'mp_p2_ultimate'
    }
};

function getMultiplayerEngineKey(playerRoleKey, action) {
    const role = MULTIPLAYER_INTERNAL_CONTROLS[playerRoleKey];
    return role ? role[action] : null;
}

function saveSettings() {
    try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(gameSettings));
    } catch (error) {
        console.warn('Unable to save settings:', error);
    }
}

function loadSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return;

        gameSettings = {
            ...gameSettings,
            ...parsed,
            training: {
                ...gameSettings.training,
                ...(parsed.training || {})
            },
            controls: {
                player1: {
                    ...gameSettings.controls.player1,
                    ...(parsed.controls?.player1 || {})
                },
                player2: {
                    ...gameSettings.controls.player2,
                    ...(parsed.controls?.player2 || {})
                }
            }
        };

        if (!CHARACTER_PROFILES[gameSettings.player1Character]) {
            gameSettings.player1Character = 'desmond';
        }
        if (!CHARACTER_PROFILES[gameSettings.player2Character]) {
            gameSettings.player2Character = 'gibson';
        }
    } catch (error) {
        console.warn('Unable to load settings:', error);
    }
}

function savePlayerProgress() {
    try {
        playerProgress.updatedAt = Date.now();
        localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(playerProgress));
    } catch (error) {
        console.warn('Unable to save progress:', error);
    }
}

function loadPlayerProgress() {
    try {
        const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return;
        playerProgress = {
            ...createDefaultProgress(),
            ...parsed
        };
    } catch (error) {
        console.warn('Unable to load progress:', error);
    }
}

function renderProgressSummary() {
    const node = document.getElementById('progress-summary');
    if (!node) return;

    const totalPvpWins = playerProgress.player1Wins + playerProgress.player2Wins;
    const p1WinRate = playerProgress.totalMatches > 0
        ? (playerProgress.player1Wins / playerProgress.totalMatches) * 100
        : 0;

    node.innerHTML = `
        <p><strong>Total Matches:</strong> ${playerProgress.totalMatches}</p>
        <p><strong>Player 1 Wins:</strong> ${playerProgress.player1Wins} (${p1WinRate.toFixed(1)}%)</p>
        <p><strong>Player 2 Wins:</strong> ${playerProgress.player2Wins}</p>
        <p><strong>CPU Wins:</strong> ${playerProgress.cpuWins}</p>
        <p><strong>Longest Combo:</strong> ${playerProgress.longestCombo}</p>
        <p><strong>Total Damage Dealt:</strong> ${playerProgress.totalDamage.toFixed(1)}</p>
    `;
}

function resetPlayerProgress() {
    playerProgress = createDefaultProgress();
    savePlayerProgress();
    renderProgressSummary();
}

function toggleAdaptiveDifficulty(enabled) {
    gameSettings.adaptiveDifficulty = !!enabled;
    saveSettings();
}

function togglePerformanceMode(enabled, options = {}) {
    gameSettings.performanceMode = !!enabled;
    if (options.persist !== false) {
        saveSettings();
    }

    const toggle = document.getElementById('performance-mode-toggle');
    if (toggle && toggle.checked !== gameSettings.performanceMode) {
        toggle.checked = gameSettings.performanceMode;
    }
}

function toggleTrainingInfiniteUltimate(enabled) {
    gameSettings.training.infiniteUltimate = !!enabled;
    saveSettings();
}

function toggleTrainingDamageStats(enabled) {
    gameSettings.training.showDamageStats = !!enabled;
    saveSettings();
    renderTrainingStatsPanel();
}

function populateTrainingCharacterSelects() {
    const p1Select = document.getElementById('training-p1-select');
    const p2Select = document.getElementById('training-p2-select');
    if (!p1Select || !p2Select) return;

    const characters = Object.keys(CHARACTER_PROFILES);
    const optionMarkup = characters
        .map(key => {
            const profile = CHARACTER_PROFILES[key];
            const label = profile?.displayName || key;
            return `<option value="${key}">${label}</option>`;
        })
        .join('');

    p1Select.innerHTML = optionMarkup;
    p2Select.innerHTML = optionMarkup;
    p1Select.value = gameSettings.player1Character;
    p2Select.value = gameSettings.player2Character;
}

function swapTrainingCharacters() {
    if (gameMode !== 'training') return;

    const currentPlayer = gameSettings.player1Character;
    gameSettings.player1Character = gameSettings.player2Character;
    gameSettings.player2Character = currentPlayer;

    saveSettings();
    applySavedMenuSelections();
}

function openTrainingCharacterReselect() {
    if (gameMode !== 'training' || !gameRunning || roundOver) return;

    const modal = document.getElementById('training-character-modal');
    if (!modal) return;

    populateTrainingCharacterSelects();
    modal.style.display = 'flex';
    closePauseMenu();
    gamePaused = true;
}

function closeTrainingCharacterReselect() {
    const modal = document.getElementById('training-character-modal');
    if (!modal) return;

    modal.style.display = 'none';
    gamePaused = false;
}

function applyTrainingCharacterReselect() {
    if (gameMode !== 'training') return;

    const p1Select = document.getElementById('training-p1-select');
    const p2Select = document.getElementById('training-p2-select');
    if (!p1Select || !p2Select) return;

    const p1Character = p1Select.value;
    const p2Character = p2Select.value;
    if (!CHARACTER_PROFILES[p1Character] || !CHARACTER_PROFILES[p2Character]) return;

    gameSettings.player1Character = p1Character;
    gameSettings.player2Character = p2Character;
    saveSettings();
    applySavedMenuSelections();

    closeTrainingCharacterReselect();
    startTrainingGame();
}

function dismissTrainingCharacterReselectModal() {
    const modal = document.getElementById('training-character-modal');
    if (!modal) return;
    modal.style.display = 'none';
}

function updateTrainingReselectInMatchButton() {
    const button = document.getElementById('training-reselect-toggle');
    if (!button) return;

    const visible = gameMode === 'training' && gameRunning && !roundOver;
    button.style.display = visible ? 'block' : 'none';
}

function resetPerformanceTelemetry() {
    performanceTelemetry.fps = 0;
    performanceTelemetry.smoothedFps = 0;
    performanceTelemetry.frameMs = 0;
    performanceTelemetry.sampleCount = 0;
    performanceTelemetry.lastUiUpdateAt = 0;
    renderPerformanceReport();
}

function collectFrameTelemetry(frameMs) {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return;
    const instantFps = 1000 / frameMs;
    performanceTelemetry.fps = instantFps;
    performanceTelemetry.smoothedFps = performanceTelemetry.smoothedFps === 0
        ? instantFps
        : lerp(performanceTelemetry.smoothedFps, instantFps, 0.14);
    performanceTelemetry.frameMs = frameMs;
    performanceTelemetry.sampleCount += 1;

    const now = performance.now();
    if (now - performanceTelemetry.lastUiUpdateAt >= 250) {
        performanceTelemetry.lastUiUpdateAt = now;
        renderPerformanceReport();
    }
}

function renderPerformanceReport() {
    const node = document.getElementById('performance-report');
    if (!node) return;

    const fpsText = performanceTelemetry.smoothedFps > 0
        ? performanceTelemetry.smoothedFps.toFixed(1)
        : '--';

    node.innerHTML = `
        <p><strong>FPS:</strong> <span class="fps-value">${fpsText}</span></p>
    `;
}

function startPerformanceBenchmark() {
    renderPerformanceReport();
}

function finishPerformanceBenchmark(abortMessage = '') {
    renderPerformanceReport();
}

// Input State
const keys = {};
const lastKeyTime = {};
const DOUBLE_TAP_TIME = 300; // milliseconds
const FRAME_RATE = 60;

let isBalanceSimulationRunning = false;

function getForwardDirectionBySide(isPlayer1) {
    return isPlayer1 ? 1 : -1;
}

// Stickman Fighter Class
class Fighter {
    constructor(x, y, characterImage, controls) {
        this.x = x;
        this.y = y;
        this.characterImage = characterImage;
        this.controls = controls;
        
        // Physics
        this.velocityX = 0;
        this.velocityY = 0;
        this.facingRight = controls.isPlayer1 ? true : false;
        
        // Stats
        this.health = 100;
        this.maxHealth = 100;
        this.throwAmmo = 3;
        this.maxThrowAmmo = 3;
        this.ultimate = 0;
        this.maxUltimate = 100;
        
        // State
        this.isJumping = false;
        this.isBlocking = false;
        this.isAttacking = false;
        this.isDashing = false;
        this.isHit = false;
        this.isRecovering = false;
        this.isGuardBroken = false;
        this.invulnerableFrames = 0;
        this.parryWindowFrames = 0;
        this.parryWindowDuration = 8;
        this.parryPoseFrames = 0;
        this.parryCooldownFrames = 0;
        this.parryCooldownDuration = 36;
        this.prevBlockKeyDown = false;
        this.prevThrowKeyDown = false;
        this.baseBlockDamageReduction = 0.72;
        this.blockDamageReduction = this.baseBlockDamageReduction;
        
        // Attack state
        this.currentAttack = null;
        this.attackFrame = 0;
        this.attackDuration = 0;
        
        // Hit state
        this.hitStunFrames = 0;
        this.comboCount = 0;
        this.comboTimer = 0;
        this.isKnockedDown = false;
        this.knockdownFrames = 0;
        this.recoveryFrames = 0;
        
        // Dash state
        this.dashCooldown = 0;
        this.lastForwardTap = 0;
        this.lastBackTap = 0;
        this.dashFramesRemaining = 0;
        
        // Block state
        this.blockStamina = 100;
        this.maxBlockStamina = 100;
        this.baseBlockDepletionRate = 2;
        this.baseBlockRecoveryRate = 0.5;
        this.blockDepletionRate = this.baseBlockDepletionRate; // Stamina lost per frame while blocking
        this.blockRecoveryRate = this.baseBlockRecoveryRate; // Stamina recovered per frame
        this.blockCooldown = 0; // Frames until can block again
        this.blockCooldownDuration = 60; // 1 second cooldown when depleted
        this.guardBreakFrames = 0;
        this.guardBreakDuration = 42;

        // Character perk scalars
        this.dashSpeedMultiplier = 1;
        this.projectileSpeedMultiplier = 1;
        this.ultimateGainMultiplier = 1;

        // Extended perk stats
        this.baseMoveSpeedMultiplier = 1;
        this.damageMultiplier = 1;
        this.defenseMultiplier = 1;
        this.maxHealthMultiplier = 1;
        this.throwDamageMultiplier = 1;

        // Passive flags/params
        this.lifestealPercent = 0;
        this.poisonOnHitPercentOfHitDamage = 0;
        this.poisonOnHitDurationFrames = 0;
        this.slowOnHitPercent = 0;
        this.slowOnHitFrames = 0;
        this.slowMaxStacks = 0;
        this.randomDamageMin = 1;
        this.randomDamageMax = 1;
        this.deadlyRhythmHits = 0;
        this.deadlyRhythmExtraKnockdownFrames = 0;
        this.qiGuardEnabled = false;
        this.counterCritWindowMaxFrames = 0;
        this.counterCritMultiplier = 1;
        this.superArmor = false;
        this.regenPercent = 0;
        this.regenIntervalFrames = 0;
        this.blockHealPerFrame = 0;
        this.gravityFieldRadius = 0;
        this.gravityFieldDamage = 0;
        this.gravityFieldTickFrames = 0;
        this.gravityFieldPullStrength = 0;
        this.gravityFieldPullRadius = 0;
        this.shieldLockedFrames = 0;
        this.shieldDisabledFrames = 0;
        this.infiniteShieldFrames = 0;
        this.projectileBounceUntilHit = false;
        this.projectileBounceOnWalls = false;

        // Runtime status effects
        this.poisonFramesRemaining = 0;
        this.poisonDamagePerFrame = 0;
        this.poisonNumberFrames = 0;
        this.poisonNumberAccumulatedDamage = 0;
        this.moveSlowStacks = [];
        this.frozenFrames = 0;
        this.damageImmuneFrames = 0;
        this.damageReductionFrames = 0;
        this.damageReductionMultiplier = 1;
        this.qiCharged = false;
        this.counterCritWindowFrames = 0;
        this.regenTickFrames = 0;

        // Combat memory (for mirror skills)
        this.lastUsedSkill = null;
        this.deadlyRhythmStreak = 0;
        this.deadlyRhythmTargetIsPlayer1 = null;
        this.phantomCloneDidContact = false;
        this.phantomCloneMirrorsRemaining = 0;
        this.phantomCloneMirrorFramesRemaining = 0;

        this.phantomMimicBonusDamage = 0;
        this.phantomMimicFrames = 0;

        this.freezeStrikeArmedFrames = 0;
        this.freezeStrikeFreezeFrames = 0;
        this.gravityFieldTickCounter = 0;

        // Attack pacing
        this.attackCooldownFrames = 0;

        // Combo timing window
        this.comboWindowFrames = 0;
        this.comboWindowDuration = 18;
        this.comboChainCount = 0;
        this.lastComboAttackType = null;
        
        // Dimensions (stickman proportions)
        this.headRadius = 45;
        this.bodyHeight = 60;
        this.armLength = 55;
        this.legLength = 100;
        
        // Animation
        this.walkFrame = 0;
        this.isWalking = false;
        this.headBobOffset = 0;
        this.bodyLean = 0;
        this.torsoRotation = 0;
        this.poseYOffset = 0;
        this.poseAngle = 0;
        this.animationState = 'idle';

        this.animBlend = {
            headBobOffset: 0,
            bodyLean: 0,
            torsoRotation: 0,
            poseYOffset: 0,
            poseAngle: 0
        };

        this.applyCharacterModifiers();
    }

    getCharacterProfile() {
        return getCharacterProfileByKey(this.characterImage);
    }

    getCharacterAssetKey() {
        return getCharacterAssetKey(this.characterImage);
    }

    applyCharacterModifiers() {
        const profile = this.getCharacterProfile();

        this.blockDamageReduction = this.baseBlockDamageReduction;
        this.blockDepletionRate = this.baseBlockDepletionRate;
        this.blockRecoveryRate = this.baseBlockRecoveryRate;
        this.maxBlockStamina = 100;
        this.blockStamina = Math.min(this.blockStamina, this.maxBlockStamina);
        this.dashSpeedMultiplier = 1;
        this.projectileSpeedMultiplier = 1;
        this.ultimateGainMultiplier = 1;

        this.baseMoveSpeedMultiplier = 1;
        this.damageMultiplier = 1;
        this.defenseMultiplier = 1;
        this.maxHealthMultiplier = 1;
        this.throwDamageMultiplier = 1;

        this.lifestealPercent = 0;
        this.poisonOnHitPercentOfHitDamage = 0;
        this.poisonOnHitDurationFrames = 0;
        this.slowOnHitPercent = 0;
        this.slowOnHitFrames = 0;
        this.slowMaxStacks = 0;
        this.randomDamageMin = 1;
        this.randomDamageMax = 1;
        this.deadlyRhythmHits = 0;
        this.deadlyRhythmExtraKnockdownFrames = 0;
        this.qiGuardEnabled = false;
        this.counterCritWindowMaxFrames = 0;
        this.counterCritMultiplier = 1;
        this.superArmor = false;
        this.regenPercent = 0;
        this.regenIntervalFrames = 0;
        this.blockHealPerFrame = 0;
        this.gravityFieldRadius = 0;
        this.gravityFieldDamage = 0;
        this.gravityFieldTickFrames = 0;
        this.gravityFieldPullStrength = 0;
        this.gravityFieldPullRadius = 0;
        this.shieldLockedFrames = 0;
        this.shieldDisabledFrames = 0;
        this.infiniteShieldFrames = 0;
        this.projectileBounceUntilHit = false;
        this.projectileBounceOnWalls = false;

        const perk = profile?.perk || {};
        if (typeof perk.blockDamageReduction === 'number') {
            this.blockDamageReduction = perk.blockDamageReduction;
        }
        if (typeof perk.blockDepletionRate === 'number') {
            this.blockDepletionRate = perk.blockDepletionRate;
        }
        if (typeof perk.blockRecoveryRate === 'number') {
            this.blockRecoveryRate = perk.blockRecoveryRate;
        }
        if (typeof perk.dashSpeedMultiplier === 'number') {
            this.dashSpeedMultiplier = perk.dashSpeedMultiplier;
        }
        if (typeof perk.projectileSpeedMultiplier === 'number') {
            this.projectileSpeedMultiplier = perk.projectileSpeedMultiplier;
        }
        if (typeof perk.ultimateGainMultiplier === 'number') {
            this.ultimateGainMultiplier = perk.ultimateGainMultiplier;
        }

        if (typeof perk.moveSpeedMultiplier === 'number') {
            this.baseMoveSpeedMultiplier = perk.moveSpeedMultiplier;
        }
        if (typeof perk.damageMultiplier === 'number') {
            this.damageMultiplier = perk.damageMultiplier;
        }
        if (typeof perk.defenseMultiplier === 'number') {
            this.defenseMultiplier = perk.defenseMultiplier;
        }
        if (typeof perk.maxHealthMultiplier === 'number') {
            this.maxHealthMultiplier = perk.maxHealthMultiplier;
        }
        if (typeof perk.throwDamageMultiplier === 'number') {
            this.throwDamageMultiplier = perk.throwDamageMultiplier;
        }
        if (typeof perk.maxThrowAmmo === 'number') {
            this.maxThrowAmmo = Math.max(1, Math.floor(perk.maxThrowAmmo));
            this.throwAmmo = this.maxThrowAmmo;
        }
        if (typeof perk.maxBlockStamina === 'number') {
            this.maxBlockStamina = Math.max(1, Math.floor(perk.maxBlockStamina));
            this.blockStamina = this.maxBlockStamina;
        }
        if (typeof perk.blockHealPerFrame === 'number') {
            this.blockHealPerFrame = Math.max(0, perk.blockHealPerFrame);
        }
        if (typeof perk.lifestealPercent === 'number') {
            this.lifestealPercent = Math.max(0, perk.lifestealPercent);
        }
        if (typeof perk.poisonOnHitPercentOfHitDamage === 'number') {
            this.poisonOnHitPercentOfHitDamage = Math.max(0, perk.poisonOnHitPercentOfHitDamage);
            this.poisonOnHitDurationFrames = Math.max(1, Math.floor(perk.poisonDurationFrames ?? (3 * FRAME_RATE)));
        }
        if (typeof perk.slowOnHitPercent === 'number') {
            this.slowOnHitPercent = Math.max(0, perk.slowOnHitPercent);
            this.slowOnHitFrames = Math.max(1, Math.floor(perk.slowOnHitFrames ?? (2 * FRAME_RATE)));
            this.slowMaxStacks = Math.max(1, Math.floor(perk.slowMaxStacks ?? 3));
        }
        if (typeof perk.randomDamageMin === 'number' && typeof perk.randomDamageMax === 'number') {
            this.randomDamageMin = Math.max(0.05, perk.randomDamageMin);
            this.randomDamageMax = Math.max(this.randomDamageMin, perk.randomDamageMax);
        }
        if (typeof perk.deadlyRhythmHits === 'number') {
            this.deadlyRhythmHits = Math.max(0, Math.floor(perk.deadlyRhythmHits));
        }
        if (typeof perk.deadlyRhythmExtraKnockdownFrames === 'number') {
            this.deadlyRhythmExtraKnockdownFrames = Math.max(0, Math.floor(perk.deadlyRhythmExtraKnockdownFrames));
        }
        if (perk.qiGuard) {
            this.qiGuardEnabled = true;
        }
        if (typeof perk.counterCritWindowFrames === 'number') {
            this.counterCritWindowMaxFrames = Math.max(0, Math.floor(perk.counterCritWindowFrames));
        }
        if (typeof perk.counterCritMultiplier === 'number') {
            this.counterCritMultiplier = Math.max(1, perk.counterCritMultiplier);
        }
        if (perk.superArmor) {
            this.superArmor = true;
        }
        if (typeof perk.regenPercent === 'number') {
            this.regenPercent = Math.max(0, perk.regenPercent);
        }
        if (typeof perk.regenIntervalFrames === 'number') {
            this.regenIntervalFrames = Math.max(0, Math.floor(perk.regenIntervalFrames));
            this.regenTickFrames = this.regenIntervalFrames;
        }
        if (typeof perk.gravityFieldRadius === 'number') {
            this.gravityFieldRadius = Math.max(0, perk.gravityFieldRadius);
        }
        if (typeof perk.gravityFieldDamage === 'number') {
            this.gravityFieldDamage = Math.max(0, perk.gravityFieldDamage);
        }
        if (typeof perk.gravityFieldTickFrames === 'number') {
            this.gravityFieldTickFrames = Math.max(1, Math.floor(perk.gravityFieldTickFrames));
        }
        if (typeof perk.gravityFieldPullStrength === 'number') {
            this.gravityFieldPullStrength = Math.max(0, perk.gravityFieldPullStrength);
        }
        if (typeof perk.gravityFieldPullRadius === 'number') {
            this.gravityFieldPullRadius = Math.max(0, perk.gravityFieldPullRadius);
        }
        if (perk.projectileBounceUntilHit) {
            this.projectileBounceUntilHit = true;
        }
        if (perk.projectileBounceOnWalls) {
            this.projectileBounceOnWalls = true;
        }

        // Apply base stat scaling
        this.gravityFieldTickCounter = 0;
        this.maxHealth = Math.round(100 * this.maxHealthMultiplier);
        this.health = this.maxHealth;
    }

    getMoveSpeedMultiplier() {
        const slowPercent = this.moveSlowStacks.reduce((sum, s) => sum + (s?.percent ?? 0), 0);
        const slowMultiplier = clamp(1 - slowPercent, 0.2, 1);
        return this.baseMoveSpeedMultiplier * slowMultiplier;
    }

    addMoveSlow(percent, frames, maxStacks = 3) {
        const p = clamp(Number(percent || 0), 0, 0.9);
        const f = Math.max(1, Math.floor(frames || 1));
        const limit = Math.max(1, Math.floor(maxStacks || 1));

        this.moveSlowStacks.push({ percent: p, framesRemaining: f });
        while (this.moveSlowStacks.length > limit) {
            this.moveSlowStacks.shift();
        }
    }

    applyPoison(totalDamage, durationFrames) {
        const frames = Math.max(1, Math.floor(durationFrames || 1));
        const total = Math.max(0, Number(totalDamage || 0));
        if (total <= 0) return;

        this.poisonDamagePerFrame += total / frames;
        this.poisonFramesRemaining = Math.max(this.poisonFramesRemaining, frames);
    }

    heal(amount) {
        const a = Math.max(0, Number(amount || 0));
        if (a <= 0) return;
        this.health = Math.min(this.maxHealth, this.health + a);
        const healthBarId = this.controls.isPlayer1 ? 'player1-health' : 'player2-health';
        const healthBar = document.getElementById(healthBarId);
        if (healthBar) {
            const pct = (this.health / this.maxHealth) * 100;
            healthBar.style.width = pct + '%';
        }
    }

    primePhantomMimic(bonusDamage, frames) {
        const damage = Math.max(0, Number(bonusDamage || 0));
        const f = Math.max(0, Math.floor(frames || 0));
        if (damage <= 0 || f <= 0) return;
        this.phantomMimicBonusDamage = damage;
        this.phantomMimicFrames = f;
    }

    computeOutgoingDamageContext(attackType) {
        let scalar = 1;
        scalar *= this.damageMultiplier;

        const usesRandom = this.randomDamageMin !== 1 || this.randomDamageMax !== 1;
        let randomRoll = 1;
        if (usesRandom) {
            randomRoll = this.randomDamageMin + Math.random() * (this.randomDamageMax - this.randomDamageMin);
            scalar *= randomRoll;
        }

        let consumeQi = false;
        if (this.qiCharged) {
            scalar *= 2;
            consumeQi = true;
        }

        let consumeCounterCrit = false;
        if (this.counterCritWindowFrames > 0 && this.counterCritMultiplier > 1) {
            scalar *= this.counterCritMultiplier;
            consumeCounterCrit = true;
        }

        return {
            scalar,
            randomRoll,
            consumeQi,
            consumeCounterCrit
        };
    }
    
    update() {
        // Status timers
        if (this.frozenFrames > 0) {
            this.frozenFrames--;
            // Freeze disables actions and reduces drift
            this.velocityX *= 0.6;
        }
        if (this.damageImmuneFrames > 0) {
            this.damageImmuneFrames--;
        }
        if (this.damageReductionFrames > 0) {
            this.damageReductionFrames--;
            if (this.damageReductionFrames <= 0) {
                this.damageReductionMultiplier = 1;
            }
        }
        if (this.counterCritWindowFrames > 0) {
            this.counterCritWindowFrames--;
        }

        if (this.phantomMimicFrames > 0) {
            this.phantomMimicFrames--;
            if (this.phantomMimicFrames <= 0) {
                this.phantomMimicBonusDamage = 0;
            }
        }

        if (this.moveSlowStacks.length > 0) {
            for (let i = this.moveSlowStacks.length - 1; i >= 0; i--) {
                this.moveSlowStacks[i].framesRemaining--;
                if (this.moveSlowStacks[i].framesRemaining <= 0) {
                    this.moveSlowStacks.splice(i, 1);
                }
            }
        }

        // Poison damage over time (unblockable, ticks even during hitstun)
        if (this.poisonFramesRemaining > 0 && this.poisonDamagePerFrame > 0) {
            const poisonDamage = this.poisonDamagePerFrame;
            this.poisonFramesRemaining--;
            this.health = Math.max(0, this.health - poisonDamage);

            // Show poison damage numbers periodically (avoid 60 numbers/sec spam).
            this.poisonNumberFrames++;
            this.poisonNumberAccumulatedDamage += poisonDamage;
            const showEveryFrames = 12;
            if (this.poisonNumberFrames >= showEveryFrames || this.poisonFramesRemaining <= 0) {
                if (this.poisonNumberAccumulatedDamage > 0.01) {
                    pushCapped(
                        damageNumbers,
                        new DamageNumber(this.x, this.y - this.bodyHeight - 18, this.poisonNumberAccumulatedDamage, 'poison'),
                        MAX_DAMAGE_NUMBERS
                    );
                }
                this.poisonNumberFrames = 0;
                this.poisonNumberAccumulatedDamage = 0;
            }

            if (this.poisonFramesRemaining <= 0) {
                this.poisonDamagePerFrame = 0;
            }
            const healthBarId = this.controls.isPlayer1 ? 'player1-health' : 'player2-health';
            const healthBar = document.getElementById(healthBarId);
            if (healthBar) {
                const pct = (this.health / this.maxHealth) * 100;
                healthBar.style.width = pct + '%';
            }
        }

        // Periodic regeneration
        if (this.regenPercent > 0 && this.regenIntervalFrames > 0) {
            this.regenTickFrames--;
            if (this.regenTickFrames <= 0) {
                this.regenTickFrames = this.regenIntervalFrames;
                this.heal(this.maxHealth * this.regenPercent);
            }
        }

        // Update cooldowns
        if (this.dashCooldown > 0) this.dashCooldown--;
        if (this.blockCooldown > 0) this.blockCooldown--;
        if (this.attackCooldownFrames > 0) this.attackCooldownFrames--;
        if (this.invulnerableFrames > 0) this.invulnerableFrames--;
        if (this.parryWindowFrames > 0) this.parryWindowFrames--;
        if (this.parryPoseFrames > 0) this.parryPoseFrames--;
        if (this.parryCooldownFrames > 0) this.parryCooldownFrames--;
        if (this.comboWindowFrames > 0) {
            this.comboWindowFrames--;
            if (this.comboWindowFrames <= 0) {
                this.comboChainCount = 0;
                this.lastComboAttackType = null;
            }
        }

        if (this.dashFramesRemaining > 0) {
            this.dashFramesRemaining--;
            if (this.dashFramesRemaining <= 0) {
                this.isDashing = false;
            }
        }

        if (this.shieldLockedFrames > 0) this.shieldLockedFrames--;
        if (this.shieldDisabledFrames > 0) this.shieldDisabledFrames--;
        if (this.infiniteShieldFrames > 0) this.infiniteShieldFrames--;
        
        // Update block stamina
        if (this.isBlocking && this.blockStamina > 0 && this.infiniteShieldFrames <= 0) {
            // Deplete stamina while blocking
            this.blockStamina -= this.blockDepletionRate;
            if (this.blockStamina < 0) {
                this.blockStamina = 0;
                this.blockCooldown = this.blockCooldownDuration; // Start cooldown
                this.isBlocking = false; // Stop blocking
                this.triggerGuardBreak();
            }
        } else if (!this.isBlocking && this.blockCooldown === 0) {
            // Recover stamina when not blocking and not in cooldown
            this.blockStamina += this.blockRecoveryRate;
            if (this.blockStamina > this.maxBlockStamina) {
                this.blockStamina = this.maxBlockStamina;
            }
        }

        if (this.isBlocking && this.blockHealPerFrame > 0) {
            this.heal(this.blockHealPerFrame);
        }
        
        // Update block stamina display
        this.updateBlockStaminaDisplay();
        
        // Update combo timer
        if (this.comboTimer > 0) {
            this.comboTimer--;
            if (this.comboTimer === 0) {
                this.resetCombo();
            }
        }
        
        // Handle knockdown state
        if (this.isKnockedDown) {
            this.knockdownFrames--;
            this.isHit = true;
            // Can't do anything while knocked down
            this.velocityX *= 0.9; // Slow down slide
            if (this.knockdownFrames <= 0) {
                this.isKnockedDown = false;
                this.isRecovering = true;
                this.recoveryFrames = 30;
                this.velocityX = 0;
                this.isAttacking = false;
                this.currentAttack = null;
                this.attackFrame = 0;
            }
        } else if (this.isGuardBroken) {
            this.guardBreakFrames--;
            this.isHit = true;
            this.velocityX *= 0.82;
            if (this.guardBreakFrames <= 0) {
                this.isGuardBroken = false;
                this.isHit = false;
            }
        } else if (this.isRecovering) {
            this.recoveryFrames--;
            this.isHit = true;
            this.velocityX *= 0.8;
            if (this.recoveryFrames <= 0) {
                this.isRecovering = false;
                this.isHit = false;
            }
        } else if (this.hitStunFrames > 0) {
            this.hitStunFrames--;
            this.isHit = true;
        } else {
            this.isHit = false;
        }
        
        // Handle input if not in hitstun, attacking, knocked down, or frozen
        if (this.frozenFrames <= 0 && !this.isHit && !this.isAttacking && !this.isKnockedDown && !this.isRecovering) {
            this.handleInput();
        }
        
        // Update attack animation
        if (this.isAttacking) {
            this.attackFrame++;
            const attackTotalFrames = this.currentAttack?.totalFrames ?? this.attackDuration;
            if (this.attackFrame >= attackTotalFrames) {
                // Handle special end-of-attack behaviors
                if (this.currentAttack && this.currentAttack.type === 'ultimate-phantom-clone') {
                    const retreatSpeed = 8;
                    const direction = this.facingRight ? 1 : -1;
                    this.velocityX = -direction * retreatSpeed;
                }
                this.isAttacking = false;
                this.currentAttack = null;
                this.attackFrame = 0;
            }
        }

        if (this.isAttacking && this.currentAttack && this.currentAttack.type === 'freefall') {
            this.velocityY = Math.min(this.velocityY + 1.2, 22);
        }
        
        // Apply velocity first (before gravity check)
        if (!this.isHit) {
            this.x += this.velocityX;
        }
        this.y += this.velocityY;
        
        // Apply gravity
        if (this.y < getGroundY()) {
            this.velocityY += GRAVITY;
            this.isJumping = true;
        } else {
            this.y = getGroundY();
            this.velocityY = 0;
            this.isJumping = false;

            if (this.isAttacking && this.currentAttack && this.currentAttack.type === 'freefall') {
                this.isAttacking = false;
                this.currentAttack = null;
                this.attackFrame = 0;
            }
            
            // Reset knockdown when hitting ground
            if (this.isKnockedDown && this.knockdownFrames <= 30) {
                // Recovery animation almost done
            }
        }
        
        // Update walking animation
        if (Math.abs(this.velocityX) > 0.5 && !this.isJumping) {
            this.isWalking = true;
            this.walkFrame += 0.3;
        } else {
            this.isWalking = false;
            this.walkFrame = 0;
        }
        
        // Apply friction
        this.velocityX *= 0.85;
        
        // Keep in bounds
        if (this.x < 50) this.x = 50;
        if (this.x > canvas.width - 50) this.x = canvas.width - 50;

        this.animationState = this.getAnimationState();

        // Track per-frame throw input for edge-triggered throws.
        this.prevThrowKeyDown = !!keys[this.controls.throw];
    }

    getAnimationState() {
        if (this.isKnockedDown) return 'knockdown';
        if (this.isGuardBroken) return 'guardbreak';
        if (this.isRecovering) return 'recover';
        if (this.isHit) return 'hit';
        if (this.parryPoseFrames > 0 || this.parryWindowFrames > 0) return 'parry';
        if (this.isBlocking) return 'block';
        if (this.isAttacking && this.currentAttack) return `attack-${this.currentAttack.type}`;
        if (this.isDashing) return 'dash';
        if (this.isJumping) return 'jump';
        if (this.isWalking) return 'walk';
        return 'idle';
    }

    isBlockInputPressed() {
        const c = this.controls;
        return !!(keys[c.block] || keys[c.down]);
    }

    updateParryInputState() {
        const blockPressed = this.isBlockInputPressed();
        const canPrimeParry = !this.isJumping && this.blockStamina > 0 && this.blockCooldown === 0;

        if (blockPressed && !this.prevBlockKeyDown && canPrimeParry && this.parryCooldownFrames === 0) {
            this.parryWindowFrames = this.parryWindowDuration;
            this.parryPoseFrames = Math.max(this.parryPoseFrames, 6);
        }

        this.prevBlockKeyDown = blockPressed;
    }
    
    handleInput() {
        const c = this.controls;

        if (this.frozenFrames > 0) {
            this.isBlocking = false;
            return;
        }

        if (this.isGuardBroken) {
            this.isBlocking = false;
            return;
        }

        if (this.shieldDisabledFrames > 0) {
            this.isBlocking = false;
            return;
        }
        
        // Check for blocking - only if stamina available and not in cooldown
        const blockKeyPressed = this.isBlockInputPressed();
        
        if (!this.isJumping && blockKeyPressed && this.blockStamina > 0 && this.blockCooldown === 0) {
            this.isBlocking = true;
        } else {
            this.isBlocking = false;
        }
        
        if (this.isBlocking) {
            this.velocityX *= 0.5; // Slow down when blocking
            return; // Can't move or attack while blocking
        }
        
        // Movement
        let moveX = 0;
        const forwardDirection = getForwardDirectionBySide(this.controls.isPlayer1);
        
        // Horizontal movement with side-aware forward/back mapping
        if (keys[c.forward]) moveX += forwardDirection;
        if (keys[c.back]) moveX -= forwardDirection;
        
        // Jumping with W
        if (keys[c.up] && !this.isJumping) {
            this.velocityY = -18;
            this.isJumping = true;
            audioManager.playJump();
        }
        
        // Apply horizontal movement
        const speed = 1.2 * this.getMoveSpeedMultiplier();
        this.velocityX += moveX * speed;
        
        // Update facing direction based on movement
        if (moveX > 0) {
            this.facingRight = true;
        } else if (moveX < 0) {
            this.facingRight = false;
        }
        
        // Check for attacks
        this.checkAttacks();
    }
    
    checkDash() {
        // Dash functionality removed - no horizontal movement
    }
    
    performDash(speed) {
        this.isDashing = true;
        this.velocityX = speed * this.dashSpeedMultiplier;
        this.dashCooldown = 30;
        // Use frame-based duration instead of setTimeout so gameplay is deterministic
        // and simulation can run faster than real-time.
        this.dashFramesRemaining = 12; // ~200ms @ 60fps
    }

    triggerGuardBreak() {
        if (this.isGuardBroken) return;

        this.isGuardBroken = true;
        this.guardBreakFrames = this.guardBreakDuration;
        this.blockCooldown = Math.max(this.blockCooldown, this.blockCooldownDuration + 20);
        this.isBlocking = false;
        this.parryWindowFrames = 0;
        this.parryPoseFrames = 0;
        this.velocityX = this.facingRight ? -6 : 6;
        this.velocityY = Math.min(this.velocityY, -2);
    }

    getComboAttackTuning(type, duration, damage) {
        if (window.GameMechanics?.getComboAttackTuning) {
            return window.GameMechanics.getComboAttackTuning(
                this.comboWindowFrames,
                this.comboChainCount,
                this.lastComboAttackType,
                type
            );
        }

        if (this.comboWindowFrames <= 0) {
            return {
                startupReduction: 0,
                damageMultiplier: 1
            };
        }

        const chainStep = clamp(this.comboChainCount, 1, 4);
        const startupReduction = chainStep >= 2 ? 1 : 0;
        const repeatedPenalty = this.lastComboAttackType === type ? 0.03 : 0;
        const damageMultiplier = 1 + (chainStep * 0.06) - repeatedPenalty;

        return {
            startupReduction,
            damageMultiplier: clamp(damageMultiplier, 0.95, 1.25)
        };
    }

    registerComboContinuation(attackType) {
        if (this.comboWindowFrames > 0) {
            this.comboChainCount = Math.min(5, this.comboChainCount + 1);
        } else {
            this.comboChainCount = 1;
        }

        this.comboWindowFrames = this.comboWindowDuration;
        this.lastComboAttackType = attackType;
    }
    
    checkAttacks() {
        const c = this.controls;

        const throwPressed = !!keys[c.throw];

        if (this.frozenFrames > 0) return;
        
        if (this.isAttacking || this.isGuardBroken) return;
        if (this.attackCooldownFrames > 0) return;

        // Air combo: down + kick triggers free-fall attack
        if (this.isJumping && keys[c.down] && keys[c.kick]) {
            this.performFreeFallAttack();
            return;
        }
        
        // Check for ultimate first (highest priority)
        if (keys[c.ultimate]) {
            if (this.ultimate >= this.maxUltimate) {
                this.lastUsedSkill = 'ultimate';
                this.performUltimate();
            }
            return;
        }
        
        // Simple controls: J=Punch, K=Kick, L=Throw
        if (keys[c.punch]) {
            this.lastUsedSkill = 'punch';
            this.performAttack('punch', 15, 2.8, 25);
        } else if (keys[c.kick]) {
            this.lastUsedSkill = 'kick';
            this.performAttack('kick', 18, 3.4, 30);
        } else if (throwPressed && !this.prevThrowKeyDown) {
            if (this.throwAmmo > 0) {
                this.lastUsedSkill = 'throw';
                this.performThrow();
                this.throwAmmo--;
                this.updateThrowAmmoDisplay();
            }
        }
    }
    
    performThrow() {
        audioManager.playThrow();
        recordThrow(this.controls.isPlayer1);

        // Create projectile with character-specific ammo
        const direction = this.facingRight ? 1 : -1;
        const startX = this.x + (direction * 40);
        const startY = this.y - this.bodyHeight - this.legLength / 2;
        const characterKey = this.getCharacterAssetKey();
        const isReboundProjectile = characterKey === 'ziyi' && (this.projectileBounceUntilHit || this.projectileBounceOnWalls);
        
        const projectile = new Projectile(
            startX, 
            startY, 
            direction, 
            8 * this.throwDamageMultiplier, 
            this.controls.isPlayer1,
            characterKey,
            this.projectileSpeedMultiplier,
            isReboundProjectile ? {
                radius: 22,
                drawRadius: 48,
                bounceOnWalls: true,
                persistUntilHit: true
            } : null
        );
        projectiles.push(projectile);
        
        // Set throwing animation state
        this.isAttacking = true;
        this.currentAttack = {
            type: 'throw',
            damage: 0, // Damage is handled by projectile
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames: 20,
            totalFrames: 20,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = 20;
        this.attackCooldownFrames = 14;
    }
    
    performAttack(type, duration, damage, range) {
        const comboTuning = this.getComboAttackTuning(type, duration, damage);
        const startupFrames = Math.max(1, Math.floor(duration * 0.25) - comboTuning.startupReduction);
        const activeFrames = Math.max(2, Math.floor(duration * 0.35));
        const recoveryFrames = Math.max(2, duration - startupFrames - activeFrames);
        const totalFrames = startupFrames + activeFrames + recoveryFrames;
        const isKick = type.includes('kick');

        this.isAttacking = true;
        this.currentAttack = {
            type: type,
            damage: damage * comboTuning.damageMultiplier,
            range: range,
            active: true,
            startupFrames,
            activeFrames,
            recoveryFrames,
            totalFrames,
            activeStartFrame: startupFrames,
            activeEndFrame: startupFrames + activeFrames,
            hitStunFrames: isKick ? 16 : 13,
            knockbackX: isKick ? 7 : 5,
            launchY: isKick ? -2 : -1,
            invulnerableOnHit: 6
        };
        this.attackFrame = 0;
        this.attackDuration = totalFrames;
        this.attackCooldownFrames = Math.max(6, recoveryFrames - 2);
    }

    performFreeFallAttack() {
        const startupFrames = 2;
        const activeFrames = 20;
        const recoveryFrames = 4;
        const totalFrames = startupFrames + activeFrames + recoveryFrames;

        this.isAttacking = true;
        this.currentAttack = {
            type: 'freefall',
            damage: 4.2,
            range: 40,
            active: true,
            startupFrames,
            activeFrames,
            recoveryFrames,
            totalFrames,
            activeStartFrame: startupFrames,
            activeEndFrame: startupFrames + activeFrames,
            hitStunFrames: 18,
            knockbackX: 8,
            launchY: -4,
            invulnerableOnHit: 8
        };
        this.attackFrame = 0;
        this.attackDuration = totalFrames;
        this.velocityY = Math.max(this.velocityY, 12);
        this.velocityX *= 0.6;
        this.attackCooldownFrames = 10;
    }
    
    performUltimate() {
        audioManager.playUltimate(this.getCharacterAssetKey());
        recordUltimateUsed(this.controls.isPlayer1);
        const profile = this.getCharacterProfile();
        const ultimate = profile?.ultimate;

        if (ultimate?.type === 'projectileBarrage') {
            this.performProjectileBarrageUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'aerialRush') {
            this.performAerialRushUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'deathRay') {
            this.performDeathRayUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'starfall') {
            this.performStarfallUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'explosionWave') {
            this.performExplosionWaveUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'aura') {
            this.performAuraUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'shieldLock') {
            this.performShieldLockUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'missileBarrage') {
            this.performMissileBarrageUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'healBuff') {
            this.performHealBuffUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'bloodSacrifice') {
            this.performBloodSacrificeUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'freezeStrike') {
            this.performFreezeStrikeUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'jackpot') {
            this.performJackpotUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'ironWall') {
            this.performIronWallUltimate(ultimate);
            return;
        }

        if (ultimate?.type === 'phantomClone') {
            this.performPhantomCloneUltimate(ultimate);
            return;
        }

        const startupFrames = ultimate?.startupFrames ?? 8;
        const activeFrames = ultimate?.activeFrames ?? 14;
        const recoveryFrames = ultimate?.recoveryFrames ?? 8;
        const totalFrames = startupFrames + activeFrames + recoveryFrames;

        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate',
            damage: ultimate?.damage ?? 20,
            range: ultimate?.range ?? 80,
            active: true,
            startupFrames,
            activeFrames,
            recoveryFrames,
            totalFrames,
            activeStartFrame: startupFrames,
            activeEndFrame: startupFrames + activeFrames,
            hitStunFrames: ultimate?.hitStunFrames ?? 26,
            knockbackX: ultimate?.knockbackX ?? 13,
            launchY: ultimate?.launchY ?? -8,
            invulnerableOnHit: ultimate?.invulnerableOnHit ?? 15,
            breakGuardOnBlock: !!ultimate?.breakGuardOnBlock,
            forceGuardBreak: !!ultimate?.forceGuardBreak,
            unblockable: !!ultimate?.unblockable
        };
        this.attackFrame = 0;
        this.attackDuration = totalFrames;
        this.attackCooldownFrames = 24;
        
        // Reset ultimate
        this.ultimate = 0;
        this.gainUltimate(0); // Update UI
        
        // Create visual effect
        const effectX = this.x + (this.facingRight ? 40 : -40);
        const effectY = this.y - this.bodyHeight;
        pushCapped(hitEffects, new UltimateEffect(effectX, effectY, ultimate?.effectVariant), MAX_HIT_EFFECTS);
    }

    performProjectileBarrageUltimate(ultimateProfile) {
        const direction = this.facingRight ? 1 : -1;
        const centerY = this.y - this.bodyHeight - this.legLength * 0.5;
        const offsets = [-26, 0, 26];
        const count = Math.max(1, Math.min(offsets.length, ultimateProfile.projectileCount ?? 3));
        const spawnFromEdges = !!ultimateProfile.spawnFromEdges;

        for (let i = 0; i < count; i++) {
            const startX = spawnFromEdges
                ? (i % 2 === 0 ? 24 : canvas.width - 24)
                : this.x + (direction * 44);
            const projectileDirection = spawnFromEdges ? (i % 2 === 0 ? 1 : -1) : direction;
            const projectileY = spawnFromEdges ? centerY : centerY + offsets[i];
            const projectile = new Projectile(
                startX,
                projectileY,
                projectileDirection,
                ultimateProfile.projectileDamage ?? 7,
                this.controls.isPlayer1,
                this.getCharacterAssetKey(),
                (ultimateProfile.projectileSpeedMultiplier ?? 1.5) * this.projectileSpeedMultiplier,
                {
                    noUltimateGain: true,
                    radius: ultimateProfile.projectileRadius ?? 20,
                    drawRadius: ultimateProfile.projectileDrawRadius ?? 45,
                    bounceOnWalls: !!ultimateProfile.bounceOnWalls,
                    persistUntilHit: !!ultimateProfile.persistentUntilHit
                }
            );
            pushCapped(projectiles, projectile, 24);
        }

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 24;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-barrage',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(18, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        const effectX = this.x + (this.facingRight ? 50 : -50);
        const effectY = this.y - this.bodyHeight;
        pushCapped(hitEffects, new UltimateEffect(effectX, effectY, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performShieldLockUltimate(ultimateProfile) {
        const durationFrames = Math.max(1, ultimateProfile.durationFrames ?? 300);
        const recoveryFrames = ultimateProfile.recoveryFrames ?? 12;
        const opponent = this.controls.isPlayer1 ? player2 : player1;

        this.infiniteShieldFrames = durationFrames;
        if (opponent) {
            opponent.shieldDisabledFrames = durationFrames;
            opponent.isBlocking = false;
        }

        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-shield-lock',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(14, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x, this.y - this.bodyHeight, ultimateProfile?.effectVariant, ultimateProfile?.effectVariant === 'wind-domain' && ultimateProfile.followOwner ? {
            followSource: this,
            followOffsetX: 0,
            followOffsetY: -this.bodyHeight * 0.6,
            maxFrames: durationFrames
        } : {}), MAX_HIT_EFFECTS);
    }

    performAerialRushUltimate(ultimateProfile) {
        const startupFrames = ultimateProfile.startupFrames ?? 4;
        const activeFrames = ultimateProfile.activeFrames ?? 18;
        const recoveryFrames = ultimateProfile.recoveryFrames ?? 10;
        const totalFrames = startupFrames + activeFrames + recoveryFrames;
        const direction = this.facingRight ? 1 : -1;

        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-aerial-rush',
            damage: ultimateProfile.damage ?? 28,
            range: ultimateProfile.range ?? 120,
            active: true,
            startupFrames,
            activeFrames,
            recoveryFrames,
            totalFrames,
            activeStartFrame: startupFrames,
            activeEndFrame: startupFrames + activeFrames,
            hitStunFrames: ultimateProfile.hitStunFrames ?? 28,
            knockbackX: (ultimateProfile.knockbackX ?? 15) * direction,
            launchY: ultimateProfile.launchY ?? -9,
            invulnerableOnHit: ultimateProfile.invulnerableOnHit ?? 18,
            breakGuardOnBlock: !!ultimateProfile.breakGuardOnBlock,
            forceGuardBreak: !!ultimateProfile.forceGuardBreak,
            unblockable: !!ultimateProfile.unblockable
        };

        this.attackFrame = 0;
        this.attackDuration = totalFrames;
        this.attackCooldownFrames = 26;
        this.velocityX = direction * (ultimateProfile.rushSpeed ?? 16);
        this.velocityY = Math.min(this.velocityY, -(ultimateProfile.jumpBoost ?? 8));

        this.ultimate = 0;
        this.gainUltimate(0);

        const effectX = this.x + direction * 34;
        const effectY = this.y - this.bodyHeight;
        pushCapped(hitEffects, new UltimateEffect(effectX, effectY, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performDeathRayUltimate(ultimateProfile) {
        const direction = this.facingRight ? 1 : -1;
        const startX = this.x + direction * 40;
        const centerY = this.y - this.bodyHeight - this.legLength * 0.5;

        pushCapped(ultimateHazards, {
            kind: 'deathRay',
            ownerIsPlayer1: this.controls.isPlayer1,
            startX,
            centerY,
            direction,
            length: ultimateProfile.beamLength ?? 380,
            width: ultimateProfile.beamWidth ?? 68,
            damage: ultimateProfile.damage ?? 11,
            tickIntervalFrames: Math.max(2, ultimateProfile.tickIntervalFrames ?? 6),
            remainingHits: Math.max(1, ultimateProfile.beamTicks ?? 3),
            tickCooldown: ultimateProfile.startupFrames ?? 8,
            activeFrames: (ultimateProfile.startupFrames ?? 8) + ((ultimateProfile.beamTicks ?? 3) * (ultimateProfile.tickIntervalFrames ?? 6)) + 8,
            effectVariant: ultimateProfile.effectVariant,
            unblockable: !!ultimateProfile.unblockable,
            forceGuardBreak: !!ultimateProfile.forceGuardBreak,
            breakGuardOnBlock: !!ultimateProfile.breakGuardOnBlock,
            followOwner: !!ultimateProfile.followOwner,
            ownerAdvanceSpeed: ultimateProfile.ownerAdvanceSpeed ?? 0
        }, MAX_ULTIMATE_HAZARDS);

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 18;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-death-ray',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(20, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(startX, centerY, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performStarfallUltimate(ultimateProfile) {
        const target = this.controls.isPlayer1 ? player2 : player1;
        const anchorX = target ? target.x : this.x + (this.facingRight ? 120 : -120);
        const groundY = getGroundY() - 10;
        const count = Math.max(3, ultimateProfile.starCount ?? 5);
        const spread = Math.max(100, ultimateProfile.spread ?? 180);
        const startDelay = Math.max(4, ultimateProfile.startDelayFrames ?? 10);
        const delayStep = Math.max(2, ultimateProfile.delayStepFrames ?? 4);

        for (let i = 0; i < count; i++) {
            const t = count === 1 ? 0.5 : (i / (count - 1));
            const x = anchorX - spread * 0.5 + spread * t;
            pushCapped(ultimateHazards, {
                kind: 'starfall',
                ownerIsPlayer1: this.controls.isPlayer1,
                x,
                y: groundY,
                radius: ultimateProfile.radius ?? 54,
                damage: ultimateProfile.damage ?? 10,
                delayFrames: startDelay + i * delayStep,
                activeFrames: 20,
                effectVariant: ultimateProfile.effectVariant,
                hitConsumed: false
            }, MAX_ULTIMATE_HAZARDS);
        }

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 24;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-starfall',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(18, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performExplosionWaveUltimate(ultimateProfile) {
        const direction = this.facingRight ? 1 : -1;
        const count = Math.max(3, ultimateProfile.explosionCount ?? 3);
        const delayStep = Math.max(2, ultimateProfile.delayStepFrames ?? 5);
        const spacing = 56;

        for (let i = 0; i < count; i++) {
            pushCapped(ultimateHazards, {
                kind: 'explosionWave',
                ownerIsPlayer1: this.controls.isPlayer1,
                x: this.x + direction * (24 + i * spacing),
                y: this.y - this.bodyHeight * 0.6,
                radius: ultimateProfile.radius ?? 86,
                damage: ultimateProfile.damage ?? 15,
                delayFrames: 5 + i * delayStep,
                activeFrames: 18,
                effectVariant: ultimateProfile.effectVariant,
                forceGuardBreak: !!ultimateProfile.forceGuardBreak,
                breakGuardOnBlock: !!ultimateProfile.breakGuardOnBlock,
                hitConsumed: false
            }, MAX_ULTIMATE_HAZARDS);
        }

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 22;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-explosion-wave',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(18, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x + direction * 30, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performAuraUltimate(ultimateProfile) {
        const durationFrames = Math.max(30, ultimateProfile.durationFrames ?? 300);
        const radius = Math.max(40, ultimateProfile.radius ?? 120);
        const tickIntervalFrames = Math.max(1, ultimateProfile.tickIntervalFrames ?? 6);
        const damagePerTick = Math.max(0.1, ultimateProfile.damagePerTick ?? 1);

        pushCapped(ultimateHazards, {
            kind: ultimateProfile.kind || 'aura',
            ownerIsPlayer1: this.controls.isPlayer1,
            x: this.x,
            y: this.y - this.bodyHeight * 0.6,
            radius,
            damage: damagePerTick,
            tickIntervalFrames,
            tickCooldown: Math.max(0, ultimateProfile.startupFrames ?? 0),
            activeFrames: durationFrames,
            effectVariant: ultimateProfile.effectVariant,
            unblockable: !!ultimateProfile.unblockable,
            forceGuardBreak: !!ultimateProfile.forceGuardBreak,
            breakGuardOnBlock: !!ultimateProfile.breakGuardOnBlock,
            applySlowPercent: ultimateProfile.applySlowPercent,
            applySlowFrames: ultimateProfile.applySlowFrames,
            pullStrength: ultimateProfile.pullStrength,
            pullRadius: ultimateProfile.pullRadius
        }, MAX_ULTIMATE_HAZARDS);

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 22;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-aura',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(18, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performMissileBarrageUltimate(ultimateProfile) {
        const direction = this.facingRight ? 1 : -1;
        const target = this.controls.isPlayer1 ? player2 : player1;
        const count = Math.max(1, ultimateProfile.missileCount ?? 5);
        const baseY = this.y - this.bodyHeight - this.legLength * 0.6;
        const resetOnly = !!ultimateProfile.onlyResetProjectileCount;

        if (!resetOnly) {
            for (let i = 0; i < count; i++) {
                const spread = count === 1 ? 0 : (i - (count - 1) / 2) * 16;
                const missile = new Projectile(
                    this.x + direction * 44,
                    baseY + spread,
                    direction,
                    ultimateProfile.missileDamage ?? 6,
                    this.controls.isPlayer1,
                    this.getCharacterAssetKey(),
                    (ultimateProfile.missileSpeedMultiplier ?? 1.2) * this.projectileSpeedMultiplier,
                    {
                        homingTarget: target,
                        homingStrength: ultimateProfile.homingStrength ?? 0.08,
                        radius: 16,
                        isMissile: true,
                        vfxTrailKey: 'missile_trail',
                        noUltimateGain: true
                    }
                );
                if (this.getCharacterAssetKey() === 'ziyi' && (this.projectileBounceUntilHit || this.projectileBounceOnWalls)) {
                    missile.bounceOnWalls = true;
                    missile.persistUntilHit = true;
                }
                pushCapped(projectiles, missile, 60);
            }
        }

        if (ultimateProfile.refreshThrows) {
            this.throwAmmo = this.maxThrowAmmo;
            this.updateThrowAmmoDisplay();
        }

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 26;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-missile-barrage',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(20, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x + direction * 40, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performHealBuffUltimate(ultimateProfile) {
        const healPercent = clamp(Number(ultimateProfile.healPercent ?? 0.2), 0, 1);
        this.heal(this.maxHealth * healPercent);

        const buffFrames = Math.max(1, ultimateProfile.buffFrames ?? 180);
        this.damageReductionMultiplier = clamp(Number(ultimateProfile.damageReductionMultiplier ?? 0.7), 0.1, 1);
        this.damageReductionFrames = Math.max(this.damageReductionFrames, buffFrames);

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 18;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-heal-buff',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(16, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performBloodSacrificeUltimate(ultimateProfile) {
        const costPercent = clamp(Number(ultimateProfile.selfHpCostPercent ?? 0.15), 0, 0.9);
        const cost = Math.max(1, this.health * costPercent);
        this.health = Math.max(1, this.health - cost);
        const healthBarId = this.controls.isPlayer1 ? 'player1-health' : 'player2-health';
        const healthBar = document.getElementById(healthBarId);
        if (healthBar) {
            healthBar.style.width = ((this.health / this.maxHealth) * 100) + '%';
        }

        const direction = this.facingRight ? 1 : -1;
        pushCapped(ultimateHazards, {
            kind: 'explosionWave',
            ownerIsPlayer1: this.controls.isPlayer1,
            x: this.x + direction * 90,
            y: this.y - this.bodyHeight * 0.6,
            radius: ultimateProfile.radius ?? 110,
            damage: ultimateProfile.explosionDamage ?? 30,
            delayFrames: 2,
            activeFrames: 18,
            effectVariant: ultimateProfile.effectVariant,
            hitConsumed: false
        }, MAX_ULTIMATE_HAZARDS);

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 26;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-blood-sacrifice',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(22, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x + direction * 40, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performFreezeStrikeUltimate(ultimateProfile) {
        const startupFrames = ultimateProfile.startupFrames ?? 6;
        const activeFrames = ultimateProfile.activeFrames ?? 14;
        const recoveryFrames = ultimateProfile.recoveryFrames ?? 12;
        const totalFrames = startupFrames + activeFrames + recoveryFrames;
        const direction = this.facingRight ? 1 : -1;

        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-freeze-strike',
            damage: ultimateProfile.damage ?? 18,
            range: ultimateProfile.range ?? 120,
            active: true,
            startupFrames,
            activeFrames,
            recoveryFrames,
            totalFrames,
            activeStartFrame: startupFrames,
            activeEndFrame: startupFrames + activeFrames,
            hitStunFrames: ultimateProfile.hitStunFrames ?? 18,
            knockbackX: (ultimateProfile.knockbackX ?? 10) * direction,
            launchY: ultimateProfile.launchY ?? -5,
            invulnerableOnHit: ultimateProfile.invulnerableOnHit ?? 10,
            freezeFrames: ultimateProfile.freezeFrames ?? 90
        };
        this.attackFrame = 0;
        this.attackDuration = totalFrames;
        this.attackCooldownFrames = 24;

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x + direction * 30, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performJackpotUltimate(ultimateProfile) {
        const rollMin = ultimateProfile.rollMin ?? 0.5;
        const rollMax = ultimateProfile.rollMax ?? 2.0;
        const roll = rollMin + Math.random() * (rollMax - rollMin);
        const baseDamage = ultimateProfile.baseDamage ?? 22;
        const damage = baseDamage * roll;
        const launchThreshold = ultimateProfile.launchThreshold ?? 1.5;

        const startupFrames = ultimateProfile.startupFrames ?? 6;
        const activeFrames = ultimateProfile.activeFrames ?? 14;
        const recoveryFrames = ultimateProfile.recoveryFrames ?? 12;
        const totalFrames = startupFrames + activeFrames + recoveryFrames;
        const direction = this.facingRight ? 1 : -1;

        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-jackpot',
            damage,
            range: ultimateProfile.range ?? 120,
            active: true,
            startupFrames,
            activeFrames,
            recoveryFrames,
            totalFrames,
            activeStartFrame: startupFrames,
            activeEndFrame: startupFrames + activeFrames,
            hitStunFrames: 22,
            knockbackX: (roll >= launchThreshold ? 16 : 11) * direction,
            launchY: roll >= launchThreshold ? -10 : -6,
            invulnerableOnHit: 12,
            trueDamage: true
        };
        this.attackFrame = 0;
        this.attackDuration = totalFrames;
        this.attackCooldownFrames = 26;

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x + direction * 30, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performIronWallUltimate(ultimateProfile) {
        const buffFrames = Math.max(1, ultimateProfile.buffFrames ?? 240);
        this.damageImmuneFrames = Math.max(this.damageImmuneFrames, buffFrames);

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 16;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-iron-wall',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(14, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }

    performPhantomCloneUltimate(ultimateProfile) {
        const direction = this.facingRight ? 1 : -1;
        const activeFrames = Math.max(8, ultimateProfile.activeFrames ?? 18);
        const speed = Math.max(10, ultimateProfile.cloneSpeed ?? 18);

        pushCapped(ultimateHazards, {
            kind: 'phantomClone',
            ownerIsPlayer1: this.controls.isPlayer1,
            x: this.x + direction * 36,
            y: this.y - this.bodyHeight - this.legLength * 0.55,
            radius: 54,
            direction,
            speed,
            activeFrames,
            damage: ultimateProfile.damage ?? 14,
            mimicBonusDamage: ultimateProfile.mimicBonusDamage ?? 8,
            missDamage: ultimateProfile.missDamage ?? 4,
            effectVariant: ultimateProfile.effectVariant,
            didContact: false
        }, MAX_ULTIMATE_HAZARDS);

        const recoveryFrames = ultimateProfile.recoveryFrames ?? 14;
        this.isAttacking = true;
        this.currentAttack = {
            type: 'ultimate-phantom-clone',
            damage: 0,
            range: 0,
            active: false,
            startupFrames: 0,
            activeFrames: 0,
            recoveryFrames,
            totalFrames: recoveryFrames,
            activeStartFrame: 0,
            activeEndFrame: 0,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0
        };
        this.attackFrame = 0;
        this.attackDuration = recoveryFrames;
        this.attackCooldownFrames = Math.max(18, recoveryFrames);

        this.ultimate = 0;
        this.gainUltimate(0);

        pushCapped(hitEffects, new UltimateEffect(this.x + direction * 30, this.y - this.bodyHeight, ultimateProfile?.effectVariant), MAX_HIT_EFFECTS);
    }
    
    updateThrowAmmoDisplay() {
        const ammoId = this.controls.isPlayer1 ? 'p1-throw-ammo' : 'p2-throw-ammo';
        const ammoElement = document.getElementById(ammoId);
        if (ammoElement) {
            ammoElement.textContent = this.throwAmmo;
        }
    }
    
    getAttackHitbox() {
        if (!this.isAttacking || !this.currentAttack) return null;
        if (!this.currentAttack.active) return null;
        if (this.isKnockedDown || this.isRecovering) return null;

        const activeStartFrame = this.currentAttack.activeStartFrame ?? Math.floor(this.attackDuration * 0.3);
        const activeEndFrame = this.currentAttack.activeEndFrame ?? Math.floor(this.attackDuration * 0.7);
        if (this.attackFrame < activeStartFrame || this.attackFrame > activeEndFrame) {
            return null;
        }

        if (this.currentAttack.type === 'freefall') {
            if (!this.isJumping) return null;
            return {
                x: this.x - 45,
                y: this.y - this.headRadius * 1.6,
                width: 90,
                height: this.headRadius * 2.2,
                damage: this.currentAttack.damage,
                attackType: this.currentAttack.type,
                hitStunFrames: this.currentAttack.hitStunFrames,
                knockbackX: this.currentAttack.knockbackX,
                launchY: this.currentAttack.launchY,
                invulnerableOnHit: this.currentAttack.invulnerableOnHit,
                breakGuardOnBlock: this.currentAttack.breakGuardOnBlock,
                forceGuardBreak: this.currentAttack.forceGuardBreak,
                unblockable: this.currentAttack.unblockable,
                freezeFrames: this.currentAttack.freezeFrames,
                trueDamage: this.currentAttack.trueDamage
            };
        }

        const range = this.currentAttack.range;
        const direction = this.facingRight ? 1 : -1;
        const width = range * 1.4;

        return {
            x: this.facingRight ? this.x + 12 : this.x - width - 12,
            y: this.y - (this.bodyHeight + this.headRadius * 1.8),
            width,
            height: this.bodyHeight + this.headRadius * 2,
            damage: this.currentAttack.damage,
            attackType: this.currentAttack.type,
            hitStunFrames: this.currentAttack.hitStunFrames,
            knockbackX: this.currentAttack.knockbackX * direction,
            launchY: this.currentAttack.launchY,
            invulnerableOnHit: this.currentAttack.invulnerableOnHit,
            breakGuardOnBlock: this.currentAttack.breakGuardOnBlock,
            forceGuardBreak: this.currentAttack.forceGuardBreak,
            unblockable: this.currentAttack.unblockable,
            freezeFrames: this.currentAttack.freezeFrames,
            trueDamage: this.currentAttack.trueDamage
        };
    }

    getHurtbox() {
        return {
            x: this.x - this.headRadius * 0.55,
            y: this.y - (this.bodyHeight + this.legLength + this.headRadius * 1.9),
            width: this.headRadius * 1.1,
            height: this.bodyHeight + this.legLength + this.headRadius * 1.9
        };
    }

    canBeHitByAttack(attackType) {
        if (this.invulnerableFrames > 0) {
            return false;
        }

        if (!this.isKnockedDown && !this.isRecovering) {
            return true;
        }

        return attackType === 'ultimate';
    }

    canBeHit() {
        return this.canBeHitByAttack('normal');
    }

    canBlockAttack(attackerX) {
        if (this.isJumping || this.blockCooldown > 0 || this.blockStamina <= 0 || this.shieldDisabledFrames > 0) {
            return false;
        }

        if (typeof attackerX !== 'number') {
            return true;
        }

        return this.facingRight ? attackerX >= this.x - 8 : attackerX <= this.x + 8;
    }

    executeParry(attackerIsPlayer1, attackData = null) {
        this.parryWindowFrames = 0;
        this.parryPoseFrames = 14;
        this.parryCooldownFrames = this.parryCooldownDuration;
        this.invulnerableFrames = Math.max(this.invulnerableFrames, 12);
        this.blockStamina = Math.min(this.maxBlockStamina, this.blockStamina + 10);
        this.gainUltimate(8);

        if (this.qiGuardEnabled) {
            this.qiCharged = true;
        }

        recordParry(this.controls.isPlayer1);

        const attacker = attackerIsPlayer1 ? player1 : player2;
        if (attacker) {
            attacker.isAttacking = false;
            attacker.currentAttack = null;
            attacker.attackFrame = 0;
            attacker.hitStunFrames = Math.max(attacker.hitStunFrames, 12);
            const awayDirection = attacker.x >= this.x ? 1 : -1;
            attacker.velocityX = awayDirection * 7;
            attacker.velocityY = Math.min(attacker.velocityY, -2);
        }

        const effectX = this.x + (this.facingRight ? 24 : -24);
        const effectY = this.y - this.bodyHeight - this.headRadius * 0.8;
        pushCapped(hitEffects, new ParryEffect(effectX, effectY), MAX_HIT_EFFECTS);
        if (window.SpriteEffect) {
            pushCapped(hitEffects, new window.SpriteEffect(effectX, effectY, 'parry_spark', { baseSize: 120, maxFrames: 18, grow: 3.8, alpha: 0.95 }), MAX_HIT_EFFECTS);
            if (this.qiCharged) {
                pushCapped(hitEffects, new window.SpriteEffect(effectX, effectY - 18, 'qi_charge', { baseSize: 110, maxFrames: 20, grow: 3.2, alpha: 0.65 }), MAX_HIT_EFFECTS);
            }
        }
    }
    
    takeDamage(damage, attackerIsPlayer1, attackType = 'normal', attackData = null) {
        if (this.damageImmuneFrames > 0) {
            return { result: 'ignored', damage: 0 };
        }

        if (!this.canBeHitByAttack(attackType)) {
            return { result: 'ignored', damage: 0 };
        }

        const attacker = attackerIsPlayer1 ? player1 : player2;
        const attackerX = attackData?.x ?? attacker?.x;
        const canDirectionalBlock = this.canBlockAttack(attackerX);
        const blockedSuccessfully = this.isBlocking && canDirectionalBlock && !attackData?.unblockable;
        const hitX = attackData?.x ?? this.x;
        const hitY = attackData?.y ?? (this.y - this.bodyHeight - this.headRadius);

        if (this.parryWindowFrames > 0 && canDirectionalBlock) {
            this.executeParry(attackerIsPlayer1, attackData);
            return {
                result: 'parry',
                damage: 0,
                hitX,
                hitY
            };
        }

        const trueDamage = !!attackData?.trueDamage;

        // Base mitigation: defense + temporary damage reduction buffs.
        let adjustedDamage = Math.max(0, Number(damage || 0));
        if (!trueDamage) {
            const defense = clamp(Number(this.defenseMultiplier || 1), 0.35, 3);
            adjustedDamage = adjustedDamage / defense;
        }
        if (this.damageReductionFrames > 0) {
            adjustedDamage = adjustedDamage * clamp(Number(this.damageReductionMultiplier || 1), 0.1, 1);
        }

        if (blockedSuccessfully) {
            if (window.GameMechanics?.computeBlockedDamage) {
                adjustedDamage = window.GameMechanics.computeBlockedDamage(adjustedDamage, attackType, this.blockDamageReduction);
            } else {
                const blockedDamage = adjustedDamage * (1 - this.blockDamageReduction);
                const chipRate = attackType === 'ultimate' ? 0.22 : (attackType === 'projectile' ? 0.16 : 0.1);
                const chipDamage = Math.max(0.2, adjustedDamage * chipRate);
                adjustedDamage = Math.max(blockedDamage, chipDamage);
            }
            this.blockStamina = Math.max(0, this.blockStamina - adjustedDamage * 2.4);
            if (this.blockStamina <= 0) {
                this.triggerGuardBreak();
            }
            if (attackData?.breakGuardOnBlock) {
                this.triggerGuardBreak();
            }
            this.resetCombo(); // Blocking breaks combo
            recordBlock(this.controls.isPlayer1);

            if (this.qiGuardEnabled) {
                this.qiCharged = true;
            }
        }

        const finalDamage = adjustedDamage;
        if (finalDamage > 0) {
            recordDamageTaken(this.controls.isPlayer1, finalDamage);
        }
        recordDamage(attackerIsPlayer1, finalDamage);
        
        this.health -= finalDamage;
        if (this.health < 0) this.health = 0;
        
        // Apply hitstun and knockback
        if (!blockedSuccessfully) {
            const noCombo = !!attackData?.noCombo;
            const noHitReaction = !!attackData?.noHitReaction;

            if (!noCombo) {
                // Increase combo
                this.comboCount++;
                this.comboTimer = 90; // 1.5 seconds to continue combo
                recordCombo(attackerIsPlayer1, this.comboCount);

                if (attacker) {
                    attacker.registerComboContinuation(attackType);
                }
                
                // Update combo display
                this.updateComboDisplay(attackerIsPlayer1);
            }

            if (!noHitReaction) {
                if (!this.superArmor) {
                    const configuredKnockback = typeof attackData?.knockbackX === 'number'
                        ? attackData.knockbackX
                        : (this.facingRight ? -(5 + (this.comboCount * 2)) : (5 + (this.comboCount * 2)));

                    this.velocityX = configuredKnockback;
                    if (typeof attackData?.launchY === 'number') {
                        this.velocityY = Math.min(this.velocityY, attackData.launchY);
                    }

                    this.invulnerableFrames = Math.max(this.invulnerableFrames, attackData?.invulnerableOnHit ?? 8);

                    if (attackData?.forceGuardBreak) {
                        this.triggerGuardBreak();
                    }

                    // After 3 hits, knockdown
                    if (this.comboCount >= 3) {
                        this.knockDown();
                    } else {
                        this.hitStunFrames = attackData?.hitStunFrames ?? (15 + (this.comboCount * 3));
                    }
                } else {
                    // Super armor: still takes damage but ignores hitstun/knockdown.
                    this.hitStunFrames = 0;
                    this.invulnerableFrames = Math.max(this.invulnerableFrames, 4);
                }
            } else {
                // DOT/zone ticks: apply damage without interrupting movement.
                this.hitStunFrames = 0;
                this.velocityX = this.velocityX;
                this.velocityY = this.velocityY;
                this.invulnerableFrames = Math.max(this.invulnerableFrames, attackData?.invulnerableOnHit ?? 0);
            }

            if (typeof attackData?.freezeFrames === 'number' && attackData.freezeFrames > 0) {
                this.frozenFrames = Math.max(this.frozenFrames, Math.floor(attackData.freezeFrames));
            }

            if (this.counterCritWindowMaxFrames > 0) {
                this.counterCritWindowFrames = Math.max(this.counterCritWindowFrames, this.counterCritWindowMaxFrames);
            }
        } else {
            this.invulnerableFrames = Math.max(this.invulnerableFrames, 4);
            if (attacker) {
                attacker.comboWindowFrames = Math.max(attacker.comboWindowFrames - 4, 0);
            }
        }
        
        // Update health bar
        const healthBarId = this.controls.isPlayer1 ? 'player1-health' : 'player2-health';
        const healthBar = document.getElementById(healthBarId);
        const healthPercent = (this.health / this.maxHealth) * 100;
        if (healthBar) {
            healthBar.style.width = healthPercent + '%';
        }

        sendMultiplayerStateSnapshot(this, { includeFullSync: false });

        if (this.isGuardBroken) {
            return {
                result: 'guardBreak',
                damage: finalDamage,
                hitX,
                hitY
            };
        }

        return {
            result: blockedSuccessfully ? 'block' : 'hit',
            damage: finalDamage,
            hitX,
            hitY
        };
    }
    
    knockDown() {
        this.isKnockedDown = true;
        this.isGuardBroken = false;
        this.guardBreakFrames = 0;
        this.isRecovering = false;
        this.recoveryFrames = 0;
        this.isAttacking = false;
        this.currentAttack = null;
        this.attackFrame = 0;
        this.isDashing = false;
        this.knockdownFrames = 60; // 1 second knockdown
        this.hitStunFrames = 0;
        this.velocityY = -12; // Launch into air
        this.velocityX = this.facingRight ? -8 : 8; // Strong knockback
        this.invulnerableFrames = Math.max(this.invulnerableFrames, 15);
        this.resetCombo();
    }
    
    resetCombo() {
        this.comboCount = 0;
        this.comboTimer = 0;
        this.comboWindowFrames = 0;
        this.comboChainCount = 0;
        this.lastComboAttackType = null;
        // Hide combo display
        const comboId = this.controls.isPlayer1 ? 'p1-combo' : 'p2-combo';
        const comboDisplay = document.getElementById(comboId);
        if (comboDisplay && comboDisplay.parentElement) {
            comboDisplay.parentElement.classList.remove('show');
        }
    }
    
    updateComboDisplay(attackerIsPlayer1) {
        // Update the attacker's combo display
        const comboId = attackerIsPlayer1 ? 'p1-combo' : 'p2-combo';
        const comboDisplay = document.getElementById(comboId);
        if (comboDisplay) {
            comboDisplay.textContent = `${this.comboCount} HIT${this.comboCount > 1 ? 'S' : ''}`;
            if (comboDisplay.parentElement) {
                comboDisplay.parentElement.classList.add('show');
            }
        }
    }
    
    updateBlockStaminaDisplay() {
        const barId = this.controls.isPlayer1 ? 'p1-block-stamina' : 'p2-block-stamina';
        const bar = document.getElementById(barId);
        if (bar) {
            const percent = (this.blockStamina / this.maxBlockStamina) * 100;
            bar.style.width = percent + '%';
            
            // Change color based on stamina level
            if (this.blockCooldown > 0) {
                bar.style.background = 'linear-gradient(to right, #ff0000, #ff6666)'; // Red during cooldown
            } else if (percent < 30) {
                bar.style.background = 'linear-gradient(to right, #ff9800, #ffb74d)'; // Orange when low
            } else {
                bar.style.background = 'linear-gradient(to right, #00bfff, #00ffff)'; // Cyan when normal
            }
        }
    }
    
    gainUltimate(amount) {
        this.ultimate += amount * this.ultimateGainMultiplier;
        if (this.ultimate > this.maxUltimate) this.ultimate = this.maxUltimate;
        
        // Update ultimate bar
        const ultimateBarId = this.controls.isPlayer1 ? 'player1-ultimate' : 'player2-ultimate';
        const ultimateBar = document.getElementById(ultimateBarId);
        const ultimatePercent = (this.ultimate / this.maxUltimate) * 100;
        ultimateBar.style.width = ultimatePercent + '%';
        
        // Add full animation when maxed
        if (this.ultimate >= this.maxUltimate) {
            ultimateBar.classList.add('full');
        } else {
            ultimateBar.classList.remove('full');
        }
    }
    
    draw() {
        const actualFacing = this.facingRight;
        const actualVelocityX = this.velocityX;
        // Force math to assume facing right so it draws a standard stickman
        this.facingRight = true;
        if (!actualFacing) {
            this.velocityX = -this.velocityX;
        }
        
        ctx.save();
        
        // Flip the entire canvas horizontally around the player's X coordinate if facing left
        if (!actualFacing) {
            ctx.translate(this.x, 0);
            ctx.scale(-1, 1);
            ctx.translate(-this.x, 0);
        }
        
        // Flash effect when hit or knocked down
        if (this.isKnockedDown) {
            // Yellow flash for knockdown
            if (this.knockdownFrames % 6 < 3) {
                ctx.globalAlpha = 0.6;
                ctx.filter = 'brightness(1.5) saturate(1.3)';
            }
        } else if (this.isGuardBroken && this.guardBreakFrames % 6 < 3) {
            ctx.globalAlpha = 0.7;
            ctx.filter = 'brightness(1.55) saturate(1.4)';
        } else if (this.isHit && this.hitStunFrames % 4 < 2) {
            // Red flash for regular hit
            ctx.globalAlpha = 0.5;
        } else if (this.invulnerableFrames > 0 && this.invulnerableFrames % 3 === 0) {
            ctx.globalAlpha = 0.45;
        }
        
        // Calculate animation offsets for 3D effect
        this.updateAnimationState();
        
        // Base positions with body lean
        const baseX = this.x + this.bodyLean;
        const headX = baseX;
        const headY = this.y - this.bodyHeight - this.legLength - this.headRadius + this.headBobOffset;
        const bodyTopY = headY + this.headRadius;
        const bodyBottomY = bodyTopY + this.bodyHeight;
        const posedBodyTopY = bodyTopY + this.poseYOffset;
        const posedBodyBottomY = bodyBottomY + this.poseYOffset;
        
        // Torso points with rotation for 3D effect
        const torsoTopX = baseX + this.torsoRotation;
        const shoulderY = posedBodyTopY + 10;
        const torsoBottomX = baseX - this.torsoRotation * 0.5;

        if (Math.abs(this.poseAngle) > 0.001) {
            ctx.translate(torsoBottomX, posedBodyBottomY);
            ctx.rotate(this.poseAngle);
            ctx.translate(-torsoBottomX, -posedBodyBottomY);
        }

        if (this.isDashing) {
            this.drawDashEffect(headX, headY, posedBodyBottomY);
        }
        
        // Set color for body (always black for stick body)
        ctx.strokeStyle = '#000000';
        ctx.fillStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        
        // Draw character head image with slight tilt
        const img = images.characters[this.getCharacterAssetKey()];
        if (img && img.complete && img.naturalWidth > 0) {
            ctx.save();
            ctx.translate(headX, headY);
            // Slight head tilt when walking
            if (this.isWalking) {
                ctx.rotate(this.torsoRotation * 0.05);
            }
            const headSize = this.headRadius * 2;
            ctx.drawImage(img, -this.headRadius, -this.headRadius, headSize, headSize);
            ctx.restore();
        } else {
            // Fallback: draw circle if image not loaded
            ctx.beginPath();
            ctx.arc(headX, headY, this.headRadius, 0, Math.PI * 2);
            ctx.stroke();
        }
        
        // Ground contact shadow
        const groundY = getGroundY();
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
        ctx.beginPath();
        ctx.ellipse(baseX, groundY + 4, 38, 9, 0, 0, Math.PI * 2);
        ctx.fill();

        // Full Ultimate / Super aura glow
        if (this.ultimate >= this.maxUltimate) {
            ctx.shadowColor = '#ffd000';
            ctx.shadowBlur = 18;
            ctx.strokeStyle = 'rgba(255, 208, 0, 0.55)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.ellipse(baseX, (headY + posedBodyBottomY) * 0.5, 40, 68, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.shadowBlur = 0;
        }

        // Articulated martial-arts torso + flowing sash belt
        const isP1 = this.controls?.isPlayer1;
        const giColor = isP1 ? '#f8fafc' : '#1e1b4b';
        const sashColor = isP1 ? '#dc2626' : '#00f0ff';
        const torsoH = Math.max(28, posedBodyBottomY - shoulderY);
        const torsoW = 36;
        ctx.fillStyle = giColor;
        ctx.beginPath();
        ctx.roundRect(torsoTopX - torsoW / 2, shoulderY, torsoW, torsoH, 8);
        ctx.fill();

        // Sash belt + flowing tail
        ctx.fillStyle = sashColor;
        ctx.fillRect(torsoTopX - torsoW / 2, posedBodyBottomY - 9, torsoW, 7);
        const beltDir = this.facingRight ? -1 : 1;
        ctx.beginPath();
        ctx.moveTo(torsoTopX + beltDir * (torsoW / 2), posedBodyBottomY - 5);
        ctx.quadraticCurveTo(
            torsoTopX + beltDir * (torsoW / 2 + 14),
            posedBodyBottomY + 4,
            torsoTopX + beltDir * (torsoW / 2 + 20),
            posedBodyBottomY + 16
        );
        ctx.lineWidth = 4.5;
        ctx.strokeStyle = sashColor;
        ctx.stroke();
        ctx.restore();

        ctx.lineWidth = 10;
        
        // Arms
        this.drawArms(torsoTopX, shoulderY);
        
        // Legs
        this.drawLegs(torsoBottomX, posedBodyBottomY);
        
        // Draw blocking effect
        if (this.parryWindowFrames > 0 || this.parryPoseFrames > 0) {
            this.drawParryAura(headX, headY, posedBodyBottomY);
        } else if (this.isBlocking) {
            this.drawBlockShield(headX, headY, posedBodyBottomY);
        }

        // Status/buff overlays (SVG)
        const overlayCenterX = baseX;
        const overlayCenterY = (headY + posedBodyBottomY) * 0.5;
        const bodySpan = Math.max(80, posedBodyBottomY - headY);

        if (this.poisonFramesRemaining > 0) {
            drawEffectSprite('poison_aura', overlayCenterX, overlayCenterY, bodySpan * 1.25, {
                alpha: clamp(0.35 + 0.25 * Math.sin(Date.now() * 0.01), 0.15, 0.7),
                composite: 'lighter'
            });
        }

        if (this.frozenFrames > 0) {
            drawEffectSprite('freeze_overlay', overlayCenterX, overlayCenterY, bodySpan * 1.22, {
                alpha: 0.65,
                composite: 'source-over'
            });
        }

        if (this.damageImmuneFrames > 0) {
            drawEffectSprite('invincible_aura', overlayCenterX, overlayCenterY, bodySpan * 1.35, {
                alpha: 0.55,
                composite: 'lighter'
            });
        }

        if (this.damageReductionFrames > 0) {
            drawEffectSprite('shield_buff', overlayCenterX, overlayCenterY, bodySpan * 1.15, {
                alpha: 0.55,
                composite: 'lighter'
            });
        }

        if (this.moveSlowStacks.length > 0) {
            drawEffectSprite('slow_debuff', overlayCenterX, overlayCenterY, bodySpan * 1.1, {
                alpha: 0.45,
                composite: 'source-over'
            });
        }

        if (this.superArmor) {
            drawEffectSprite('super_armor_glint', overlayCenterX, overlayCenterY - bodySpan * 0.18, bodySpan * 0.9, {
                alpha: clamp(0.18 + 0.12 * Math.sin(Date.now() * 0.012), 0.08, 0.35),
                composite: 'lighter'
            });
        }

        if (this.qiCharged) {
            drawEffectSprite('qi_charge', overlayCenterX, overlayCenterY - bodySpan * 0.1, bodySpan * 0.95, {
                alpha: 0.6,
                composite: 'lighter'
            });
        }

        if (this.phantomMimicFrames > 0) {
            drawEffectSprite('mimic_mark', overlayCenterX, overlayCenterY - bodySpan * 0.28, bodySpan * 0.62, {
                alpha: 0.65,
                composite: 'lighter'
            });
        }

        if (this.counterCritWindowFrames > 0) {
            drawEffectSprite('counter_crit', overlayCenterX, overlayCenterY - bodySpan * 0.28, bodySpan * 0.62, {
                alpha: 0.6,
                composite: 'lighter'
            });
        }
        
        ctx.restore();
        this.facingRight = actualFacing;
        this.velocityX = actualVelocityX;
    }

    drawDashEffect(headX, headY, bodyBottomY) {
        const dashDirection = this.velocityX >= 0 ? 1 : -1;
        const behindDirection = -dashDirection;
        const trailLength = 48;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const trailGradient = ctx.createLinearGradient(
            headX,
            headY,
            headX + behindDirection * trailLength,
            headY
        );
        trailGradient.addColorStop(0, 'rgba(130, 210, 255, 0.45)');
        trailGradient.addColorStop(1, 'rgba(130, 210, 255, 0)');

        ctx.strokeStyle = trailGradient;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(headX, headY + 8);
        ctx.lineTo(headX + behindDirection * trailLength, headY + 14);
        ctx.stroke();

        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(headX, bodyBottomY - 20);
        ctx.lineTo(headX + behindDirection * (trailLength + 18), bodyBottomY - 8);
        ctx.stroke();

        ctx.restore();
    }

    drawBlockShield(headX, headY, bodyBottomY) {
        const now = Date.now();
        const pulse = (Math.sin(now * 0.014) + 1) * 0.5;
        const wave = (Math.sin(now * 0.02) + 1) * 0.5;
        const direction = this.facingRight ? 1 : -1;

        const shieldX = headX + direction * 8;
        const shieldY = (headY + bodyBottomY) * 0.5;
        const radiusX = this.headRadius + 24 + pulse * 6;
        const radiusY = this.headRadius + 40 + pulse * 8;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const glow = ctx.createRadialGradient(
            shieldX,
            shieldY,
            radiusX * 0.18,
            shieldX,
            shieldY,
            radiusY
        );
        const staminaRatio = this.maxBlockStamina > 0 ? (this.blockStamina / this.maxBlockStamina) : 1;
        const lowGuard = staminaRatio < 0.25;
        const warnGuard = staminaRatio < 0.5 && !lowGuard;
        const primaryRgb = lowGuard ? '248, 113, 113' : (warnGuard ? '250, 204, 21' : '110, 220, 255');
        const edgeRgb = lowGuard ? '254, 202, 202' : (warnGuard ? '254, 240, 138' : '160, 235, 255');

        glow.addColorStop(0, `rgba(${edgeRgb}, ${0.36 + wave * 0.14})`);
        glow.addColorStop(0.45, `rgba(${primaryRgb}, ${0.28 + pulse * 0.18})`);
        glow.addColorStop(1, 'rgba(0, 140, 255, 0)');

        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.ellipse(shieldX, shieldY, radiusX, radiusY, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(${edgeRgb}, ${0.7 + pulse * 0.2})`;
        ctx.lineWidth = 2.5 + pulse * 1.5;
        ctx.beginPath();
        ctx.ellipse(shieldX, shieldY, radiusX * 0.92, radiusY * 0.92, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(80, 200, 255, ${0.45 + wave * 0.25})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(shieldX, shieldY, radiusX * 0.76, radiusY * 0.78, 0, 0, Math.PI * 2);
        ctx.stroke();

        const arcSweep = Math.PI * (0.45 + wave * 0.15);
        const arcStart = this.facingRight ? -arcSweep : Math.PI - arcSweep;
        const arcEnd = this.facingRight ? arcSweep : Math.PI + arcSweep;

        ctx.strokeStyle = `rgba(235, 252, 255, ${0.55 + pulse * 0.3})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(shieldX, shieldY, radiusX * 1.02, radiusY * 0.98, 0, arcStart, arcEnd);
        ctx.stroke();

        ctx.restore();
    }

    drawParryAura(headX, headY, bodyBottomY) {
        const now = Date.now();
        const pulse = (Math.sin(now * 0.02) + 1) * 0.5;
        const direction = this.facingRight ? 1 : -1;

        const auraX = headX + direction * 12;
        const auraY = (headY + bodyBottomY) * 0.5;
        const radiusX = this.headRadius + 18 + pulse * 8;
        const radiusY = this.headRadius + 28 + pulse * 10;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const glow = ctx.createRadialGradient(auraX, auraY, radiusX * 0.2, auraX, auraY, radiusY);
        glow.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
        glow.addColorStop(0.45, 'rgba(120, 255, 220, 0.45)');
        glow.addColorStop(1, 'rgba(120, 255, 220, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.ellipse(auraX, auraY, radiusX, radiusY, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(210, 255, 245, ${0.6 + pulse * 0.35})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(auraX, auraY, radiusX * 0.92, radiusY * 0.9, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
    }
    
    updateAnimationState() {
        const state = this.animationState;
        const poseTarget = {
            headBobOffset: 0,
            bodyLean: 0,
            torsoRotation: 0,
            poseYOffset: 0,
            poseAngle: 0
        };

        // Knockdown state - spinning/tumbling animation
        if (state === 'knockdown') {
            const fallProgress = 1 - (this.knockdownFrames / 60);
            const impactPhase = Math.sin(fallProgress * Math.PI);
            const fallDirection = this.facingRight ? -1 : 1;

            // Stronger fall animation: big tilt, drop, and rebound
            poseTarget.headBobOffset = -18 * impactPhase;
            poseTarget.bodyLean = fallDirection * (22 + Math.sin(fallProgress * Math.PI * 3) * 8);
            poseTarget.torsoRotation = fallDirection * (48 * impactPhase);
            poseTarget.poseYOffset = 14 + impactPhase * 18;
            poseTarget.poseAngle = fallDirection * (Math.PI * 0.5 * Math.min(1, fallProgress * 1.8));
        } else if (state === 'recover') {
            const recoverProgress = 1 - (this.recoveryFrames / 30);
            const fallDirection = this.facingRight ? -1 : 1;

            // Climb-up animation from deep crouch with visible push-up motion
            poseTarget.headBobOffset = -10 + recoverProgress * 12;
            poseTarget.bodyLean = fallDirection * (16 * (1 - recoverProgress));
            poseTarget.torsoRotation = fallDirection * (-26 * (1 - recoverProgress));
            poseTarget.poseYOffset = 24 * (1 - recoverProgress);
            poseTarget.poseAngle = fallDirection * (Math.PI * 0.5 * (1 - recoverProgress));
        } else if (state === 'guardbreak') {
            const stagger = Math.sin(Date.now() * 0.03);
            const hitDirection = this.facingRight ? -1 : 1;
            poseTarget.headBobOffset = 1 + stagger * 1.2;
            poseTarget.bodyLean = hitDirection * 11;
            poseTarget.torsoRotation = hitDirection * 16;
            poseTarget.poseYOffset = 8;
            poseTarget.poseAngle = hitDirection * 0.18;
        } else if (state === 'hit') {
            const hitDirection = this.facingRight ? -1 : 1;
            poseTarget.headBobOffset = -4 + Math.sin(Date.now() * 0.03) * 1.5;
            poseTarget.bodyLean = hitDirection * 6;
            poseTarget.torsoRotation = hitDirection * 10;
            poseTarget.poseYOffset = 3;
            poseTarget.poseAngle = hitDirection * 0.12;
        } else if (state === 'parry') {
            const direction = this.facingRight ? 1 : -1;
            poseTarget.headBobOffset = -2;
            poseTarget.bodyLean = direction * 4;
            poseTarget.torsoRotation = direction * 12;
            poseTarget.poseYOffset = -1;
            poseTarget.poseAngle = direction * 0.06;
        } else if (state === 'walk') {
            // Head bob (up and down motion)
            poseTarget.headBobOffset = Math.abs(Math.sin(this.walkFrame)) * -3;
            
            // Body lean (forward lean when walking)
            const leanDirection = this.facingRight ? 1 : -1;
            poseTarget.bodyLean = Math.sin(this.walkFrame) * 3 * leanDirection;
            
            // Torso rotation (twist/sway for 3D effect)
            poseTarget.torsoRotation = Math.sin(this.walkFrame) * 5;
        } else if (state === 'jump') {
            // Enhanced jump animation - more dynamic
            // Head bob offset increases at peak
            poseTarget.headBobOffset = Math.abs(this.velocityY) * -0.3;
            
            // Lean based on jump direction and velocity
            const leanDirection = this.facingRight ? 1 : -1;
            poseTarget.bodyLean = (5 + Math.abs(this.velocityY) * 0.5) * leanDirection;
            
            // More torso rotation for dynamic feel
            poseTarget.torsoRotation = (3 + Math.abs(this.velocityY) * 0.3) * leanDirection;
        } else if (state === 'dash') {
            const leanDirection = this.velocityX >= 0 ? 1 : -1;
            poseTarget.headBobOffset = -2;
            poseTarget.bodyLean = 8 * leanDirection;
            poseTarget.torsoRotation = 10 * leanDirection;
        } else if (state.startsWith('attack-')) {
            const progress = this.attackDuration > 0 ? this.attackFrame / this.attackDuration : 0;
            const direction = this.facingRight ? 1 : -1;
            poseTarget.headBobOffset = -2 - Math.sin(progress * Math.PI) * 2;
            poseTarget.bodyLean = direction * (6 + Math.sin(progress * Math.PI) * 4);
            poseTarget.torsoRotation = direction * (8 + Math.sin(progress * Math.PI) * 6);
            poseTarget.poseYOffset = Math.sin(progress * Math.PI) * 2;
            poseTarget.poseAngle = direction * 0.08;
        } else {
            // Idle stance - slight breathing motion
            poseTarget.headBobOffset = Math.sin(Date.now() * 0.002) * 1;
        }

        const blendRate = state.startsWith('attack-') ? 0.5 : 0.32;
        this.animBlend.headBobOffset = lerp(this.animBlend.headBobOffset, poseTarget.headBobOffset, blendRate);
        this.animBlend.bodyLean = lerp(this.animBlend.bodyLean, poseTarget.bodyLean, blendRate);
        this.animBlend.torsoRotation = lerp(this.animBlend.torsoRotation, poseTarget.torsoRotation, blendRate);
        this.animBlend.poseYOffset = lerp(this.animBlend.poseYOffset, poseTarget.poseYOffset, blendRate);
        this.animBlend.poseAngle = lerp(this.animBlend.poseAngle, poseTarget.poseAngle, blendRate);

        this.headBobOffset = this.animBlend.headBobOffset;
        this.bodyLean = this.animBlend.bodyLean;
        this.torsoRotation = this.animBlend.torsoRotation;
        this.poseYOffset = this.animBlend.poseYOffset;
        this.poseAngle = this.animBlend.poseAngle;
    }
    
    drawArms(x, y) {
        const armAngle = this.getArmAngle();
        const direction = this.facingRight ? 1 : -1;
        const upperArmLength = this.armLength * 0.55;
        const forearmLength = this.armLength * 0.5;
        
        const isP1 = this.controls?.isPlayer1;
        ctx.strokeStyle = '#f1c27d';
        ctx.lineWidth = 10;
        
        // Left arm with elbow joint
        const leftElbowX = x + Math.cos(armAngle.leftUpper) * upperArmLength * direction;
        const leftElbowY = y + Math.sin(armAngle.leftUpper) * upperArmLength;
        const leftHandX = leftElbowX + Math.cos(armAngle.leftFore) * forearmLength * direction;
        const leftHandY = leftElbowY + Math.sin(armAngle.leftFore) * forearmLength;
        
        ctx.beginPath();
        ctx.moveTo(x - 15, y); // From left shoulder
        ctx.lineTo(leftElbowX, leftElbowY);
        ctx.stroke();
        
        ctx.beginPath();
        ctx.moveTo(leftElbowX, leftElbowY);
        ctx.lineTo(leftHandX, leftHandY);
        ctx.stroke();
        
        // Left elbow joint
        ctx.beginPath();
        ctx.arc(leftElbowX, leftElbowY, 3, 0, Math.PI * 2);
        ctx.fill();
        
        // Right arm with elbow joint
        const rightElbowX = x + Math.cos(armAngle.rightUpper) * upperArmLength * direction;
        const rightElbowY = y + Math.sin(armAngle.rightUpper) * upperArmLength;
        const rightHandX = rightElbowX + Math.cos(armAngle.rightFore) * forearmLength * direction;
        const rightHandY = rightElbowY + Math.sin(armAngle.rightFore) * forearmLength;
        
        ctx.beginPath();
        ctx.moveTo(x + 15, y); // From right shoulder
        ctx.lineTo(rightElbowX, rightElbowY);
        ctx.stroke();
        
        ctx.beginPath();
        ctx.moveTo(rightElbowX, rightElbowY);
        ctx.lineTo(rightHandX, rightHandY);
        ctx.stroke();
        
        // Right elbow joint
        ctx.beginPath();
        ctx.arc(rightElbowX, rightElbowY, 3, 0, Math.PI * 2);
        ctx.fill();
        
        // Draw fists (martial arts wraps)
        ctx.fillStyle = isP1 ? '#dc2626' : '#00f0ff';
        ctx.beginPath();
        ctx.arc(leftHandX, leftHandY, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(rightHandX, rightHandY, 7, 0, Math.PI * 2);
        ctx.fill();

        // Punch motion trail & impact smear
        if (this.isAttacking && (this.attackType === 'punch' || this.attackType === 'uppercut')) {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const grad = ctx.createLinearGradient(rightElbowX, rightElbowY, rightHandX, rightHandY);
            grad.addColorStop(0, 'rgba(255, 200, 80, 0)');
            grad.addColorStop(1, 'rgba(255, 220, 120, 0.75)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = 8;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(rightElbowX, rightElbowY);
            ctx.lineTo(rightHandX + direction * 8, rightHandY);
            ctx.stroke();

            ctx.fillStyle = 'rgba(255, 235, 150, 0.55)';
            ctx.beginPath();
            ctx.arc(rightHandX + direction * 4, rightHandY, 8, 0, Math.PI * 2);
            ctx.fill();

            // Arcade punch slash chevron
            ctx.strokeStyle = '#ffd000';
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.moveTo(rightHandX - direction * 14, rightHandY - 10);
            ctx.lineTo(rightHandX + direction * 16, rightHandY);
            ctx.lineTo(rightHandX - direction * 14, rightHandY + 10);
            ctx.stroke();
            ctx.restore();
        }
    }
    
    getArmAngle() {
        const state = this.animationState;

        // Knockdown state - arms flailing
        if (state === 'knockdown') {
            const fallProgress = 1 - (this.knockdownFrames / 60);
            const tumbleAngle = fallProgress * Math.PI * 2;
            return {
                leftUpper: Math.PI * 0.8 + Math.sin(tumbleAngle) * 0.3,
                leftFore: Math.PI * 0.6 + Math.cos(tumbleAngle) * 0.2,
                rightUpper: Math.PI * 0.8 - Math.sin(tumbleAngle) * 0.3,
                rightFore: Math.PI * 0.6 - Math.cos(tumbleAngle) * 0.2
            };
        }

        if (state === 'recover') {
            const recoverProgress = 1 - (this.recoveryFrames / 30);
            return {
                leftUpper: Math.PI * (0.95 - recoverProgress * 0.65),
                leftFore: Math.PI * (0.75 - recoverProgress * 0.45),
                rightUpper: Math.PI * (0.95 - recoverProgress * 0.65),
                rightFore: Math.PI * (0.75 - recoverProgress * 0.45)
            };
        }

        if (state === 'guardbreak') {
            return {
                leftUpper: Math.PI * 0.58,
                leftFore: Math.PI * 0.7,
                rightUpper: Math.PI * 0.62,
                rightFore: Math.PI * 0.74
            };
        }

        if (state === 'hit') {
            const hitDirection = this.facingRight ? 1 : -1;
            return {
                leftUpper: Math.PI * (0.35 + 0.12 * hitDirection),
                leftFore: Math.PI * 0.55,
                rightUpper: Math.PI * (0.4 + 0.12 * hitDirection),
                rightFore: Math.PI * 0.6
            };
        }

        if (state === 'parry') {
            return {
                leftUpper: Math.PI * 0.08,
                leftFore: Math.PI * 0.02,
                rightUpper: Math.PI * 0.12,
                rightFore: Math.PI * 0.05
            };
        }

        if (state === 'dash') {
            return {
                leftUpper: Math.PI * 0.45,
                leftFore: Math.PI * 0.15,
                rightUpper: Math.PI * 0.1,
                rightFore: Math.PI * 0.25
            };
        }

        if (state === 'attack-freefall') {
            return {
                leftUpper: Math.PI * 0.05,
                leftFore: Math.PI * 0.15,
                rightUpper: Math.PI * 0.05,
                rightFore: Math.PI * 0.15
            };
        }
        
        if (state.startsWith('attack-') && this.currentAttack) {
            const type = this.currentAttack.type;
            const progress = this.attackFrame / this.attackDuration;
            const punchExtend = Math.sin(progress * Math.PI);
            
            if (type === 'ultimate') {
                // Dramatic ultimate pose - both arms charging
                const chargeIntensity = Math.sin(progress * Math.PI * 2);
                return {
                    leftUpper: Math.PI * 0.1 + chargeIntensity * 0.2,
                    leftFore: Math.PI * 0.05 - chargeIntensity * 0.3,
                    rightUpper: Math.PI * 0.1 + chargeIntensity * 0.2,
                    rightFore: Math.PI * 0.05 - chargeIntensity * 0.3
                };
            } else if (type.includes('punch')) {
                return {
                    leftUpper: Math.PI * 0.2 + punchExtend * 0.3,
                    leftFore: Math.PI * 0.25 - punchExtend * 0.5,
                    rightUpper: -Math.PI * 0.1 - punchExtend * 0.4,
                    rightFore: Math.PI * 0.1 + punchExtend * 0.3
                };
            } else if (type.includes('throw')) {
                return {
                    leftUpper: Math.PI * 0.4,
                    leftFore: Math.PI * 0.3,
                    rightUpper: Math.PI * 0.4,
                    rightFore: Math.PI * 0.3
                };
            }
        }
        
        // Blocking stance - defensive arms up
        if (state === 'block') {
            return {
                leftUpper: Math.PI * 0.15,
                leftFore: Math.PI * 0.05,
                rightUpper: Math.PI * 0.15,
                rightFore: Math.PI * 0.05
            };
        }
        
        // Jumping - arms up
        if (state === 'jump') {
            return {
                leftUpper: Math.PI * 0.1,
                leftFore: Math.PI * 0.15,
                rightUpper: Math.PI * 0.1,
                rightFore: Math.PI * 0.15
            };
        }
        
        // Walking - arms swing opposite to legs
        if (state === 'walk') {
            const swingCycle = Math.sin(this.walkFrame);
            const swingCycle2 = Math.sin(this.walkFrame + Math.PI);
            
            return {
                leftUpper: Math.PI * 0.35 - swingCycle * 0.3,
                leftFore: Math.PI * 0.3 - swingCycle * 0.2,
                rightUpper: Math.PI * 0.35 - swingCycle2 * 0.3,
                rightFore: Math.PI * 0.3 - swingCycle2 * 0.2
            };
        }
        
        // Fighting stance
        return {
            leftUpper: Math.PI * 0.25,
            leftFore: Math.PI * 0.35,
            rightUpper: Math.PI * 0.2,
            rightFore: Math.PI * 0.25
        };
    }
    
    drawLegs(x, y) {
        const legAngle = this.getLegAngle();
        const thighLength = this.legLength * 0.5;
        const calfLength = this.legLength * 0.5;
        const isP1 = this.controls?.isPlayer1;
        ctx.strokeStyle = '#0f172a';
        ctx.fillStyle = '#0f172a';
        ctx.lineWidth = 14;
        
        // Left leg (thigh + calf with knee joint)
        const leftKneeX = x + Math.cos(legAngle.leftThigh) * thighLength;
        const leftKneeY = y + Math.sin(legAngle.leftThigh) * thighLength;
        const leftFootX = leftKneeX + Math.cos(legAngle.leftCalf) * calfLength;
        const leftFootY = leftKneeY + Math.sin(legAngle.leftCalf) * calfLength;
        
        // Draw left thigh
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(leftKneeX, leftKneeY);
        ctx.stroke();
        
        // Draw left calf
        ctx.beginPath();
        ctx.moveTo(leftKneeX, leftKneeY);
        ctx.lineTo(leftFootX, leftFootY);
        ctx.stroke();
        
        // Left knee joint
        ctx.beginPath();
        ctx.arc(leftKneeX, leftKneeY, 3, 0, Math.PI * 2);
        ctx.fill();
        
        // Right leg (thigh + calf with knee joint)
        const rightKneeX = x + Math.cos(legAngle.rightThigh) * thighLength;
        const rightKneeY = y + Math.sin(legAngle.rightThigh) * thighLength;
        const rightFootX = rightKneeX + Math.cos(legAngle.rightCalf) * calfLength;
        const rightFootY = rightKneeY + Math.sin(legAngle.rightCalf) * calfLength;
        
        // Draw right thigh
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(rightKneeX, rightKneeY);
        ctx.stroke();
        
        // Draw right calf
        ctx.beginPath();
        ctx.moveTo(rightKneeX, rightKneeY);
        ctx.lineTo(rightFootX, rightFootY);
        ctx.stroke();
        
        // Right knee joint
        ctx.beginPath();
        ctx.arc(rightKneeX, rightKneeY, 3, 0, Math.PI * 2);
        ctx.fill();
        
        // Draw feet (martial arts shoes)
        const footW = 16;
        const footH = 8;
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(leftFootX - footW / 2, leftFootY - 4, footW, footH);
        ctx.fillRect(rightFootX - footW / 2, rightFootY - 4, footW, footH);

        // Kick motion arc & strike trail
        if (this.isAttacking && (this.attackType === 'kick' || this.attackType === 'lowKick' || this.attackType === 'diveKick')) {
            const dir = this.facingRight ? 1 : -1;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const kickGrad = ctx.createLinearGradient(rightKneeX, rightKneeY, rightFootX, rightFootY);
            kickGrad.addColorStop(0, 'rgba(96, 165, 250, 0)');
            kickGrad.addColorStop(1, 'rgba(147, 197, 253, 0.8)');
            ctx.strokeStyle = kickGrad;
            ctx.lineWidth = 10;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(rightKneeX, rightKneeY);
            ctx.lineTo(rightFootX + dir * 10, rightFootY);
            ctx.stroke();

            ctx.fillStyle = 'rgba(191, 219, 254, 0.5)';
            ctx.beginPath();
            ctx.arc(rightFootX + dir * 5, rightFootY, 9, 0, Math.PI * 2);
            ctx.fill();

            // Arcade sweeping kick crescent arc
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(rightFootX - dir * 8, rightFootY, 24, dir > 0 ? -0.65 : Math.PI - 0.65, dir > 0 ? 0.65 : Math.PI + 0.65);
            ctx.stroke();
            ctx.restore();
        }
    }
    
    getLegAngle() {
        const state = this.animationState;

        // Knockdown state - legs tumbling
        if (state === 'knockdown') {
            const fallProgress = 1 - (this.knockdownFrames / 60);
            const tumbleAngle = fallProgress * Math.PI * 2;
            return {
                leftThigh: Math.PI * 0.4 + Math.sin(tumbleAngle) * 0.4,
                leftCalf: Math.PI * 0.3 + Math.cos(tumbleAngle) * 0.3,
                rightThigh: Math.PI * 0.6 - Math.sin(tumbleAngle) * 0.4,
                rightCalf: Math.PI * 0.7 - Math.cos(tumbleAngle) * 0.3
            };
        }

        if (state === 'recover') {
            const recoverProgress = 1 - (this.recoveryFrames / 30);
            return {
                leftThigh: Math.PI * (0.72 - recoverProgress * 0.22),
                leftCalf: Math.PI * (0.9 - recoverProgress * 0.4),
                rightThigh: Math.PI * (0.72 - recoverProgress * 0.22),
                rightCalf: Math.PI * (0.9 - recoverProgress * 0.4)
            };
        }

        if (state === 'guardbreak') {
            return {
                leftThigh: Math.PI * 0.63,
                leftCalf: Math.PI * 0.86,
                rightThigh: Math.PI * 0.59,
                rightCalf: Math.PI * 0.82
            };
        }

        if (state === 'attack-freefall') {
            return {
                leftThigh: Math.PI * 0.72,
                leftCalf: Math.PI * 0.86,
                rightThigh: Math.PI * 0.72,
                rightCalf: Math.PI * 0.86
            };
        }

        if (state === 'dash') {
            const stretch = this.velocityX >= 0 ? 1 : -1;
            return {
                leftThigh: Math.PI * 0.48 - 0.22 * stretch,
                leftCalf: Math.PI * 0.56 - 0.12 * stretch,
                rightThigh: Math.PI * 0.52 + 0.22 * stretch,
                rightCalf: Math.PI * 0.6 + 0.12 * stretch
            };
        }
        
        if (state.startsWith('attack-') && this.currentAttack && this.currentAttack.type.includes('kick')) {
            const progress = this.attackFrame / this.attackDuration;
            const kickPower = Math.sin(progress * Math.PI);
            const direction = this.facingRight ? 1 : -1;
            
            return {
                leftThigh: Math.PI * 0.5 + kickPower * 0.2,
                leftCalf: Math.PI * 0.6 + kickPower * 0.1,
                rightThigh: Math.PI * 0.3 - kickPower * 0.6 * direction,
                rightCalf: Math.PI * 0.4 + kickPower * 0.4
            };
        }

        if (state === 'hit') {
            return {
                leftThigh: Math.PI * 0.57,
                leftCalf: Math.PI * 0.6,
                rightThigh: Math.PI * 0.55,
                rightCalf: Math.PI * 0.62
            };
        }

        if (state === 'parry') {
            return {
                leftThigh: Math.PI * 0.6,
                leftCalf: Math.PI * 0.62,
                rightThigh: Math.PI * 0.58,
                rightCalf: Math.PI * 0.61
            };
        }
        
        if (state === 'jump') {
            // Tucked legs when jumping
            return {
                leftThigh: Math.PI * 0.3,
                leftCalf: Math.PI * 0.2,
                rightThigh: Math.PI * 0.35,
                rightCalf: Math.PI * 0.25
            };
        }
        
        // Walking animation with realistic knee bending
        if (state === 'walk') {
            const walkCycle = Math.sin(this.walkFrame);
            const walkCycle2 = Math.sin(this.walkFrame + Math.PI); // Opposite leg
            
            // Left leg
            const leftSwing = walkCycle * 0.3;
            const leftKneeBend = Math.max(0, walkCycle) * 0.2; // Bend knee when leg is forward
            
            // Right leg 
            const rightSwing = walkCycle2 * 0.3;
            const rightKneeBend = Math.max(0, walkCycle2) * 0.2;
            
            return {
                leftThigh: Math.PI * 0.5 + leftSwing,
                leftCalf: Math.PI * 0.5 + leftSwing * 0.5 - leftKneeBend,
                rightThigh: Math.PI * 0.5 + rightSwing,
                rightCalf: Math.PI * 0.5 + rightSwing * 0.5 - rightKneeBend
            };
        }
        
        // Standing pose - legs straight down
        return {
            leftThigh: Math.PI * 0.5,
            leftCalf: Math.PI * 0.5,
            rightThigh: Math.PI * 0.5,
            rightCalf: Math.PI * 0.5
        };
    }
}

// Create Players
let player1, player2;
let projectiles = [];
let hitEffects = [];
let damageNumbers = [];
let ultimateHazards = [];
const MAX_HIT_EFFECTS = 42;
const MAX_DAMAGE_NUMBERS = 36;
const MAX_ULTIMATE_HAZARDS = 28;

class DamageNumber {
    constructor(x, y, amount, kind = 'hit') {
        this.x = x;
        this.y = y;
        this.amount = amount;
        this.kind = kind;
        this.frame = 0;
        this.maxFrames = kind === 'guardBreak' ? 34 : 28;
        this.velocityY = kind === 'guardBreak' ? -1.8 : -1.2;
    }

    update() {
        this.frame++;
        this.y += this.velocityY;
        this.velocityY *= 0.95;
    }

    draw() {
        const progress = this.frame / this.maxFrames;
        const alpha = 1 - progress;
        const jitter = this.kind === 'guardBreak' ? (Math.random() - 0.5) * 2 : 0;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = this.kind === 'guardBreak' ? 'bold 30px Arial' : 'bold 24px Arial';
        ctx.textAlign = 'center';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.lineWidth = 4;

        let fill = '#ffffff';
        if (this.kind === 'block') fill = '#9ee8ff';
        if (this.kind === 'parry') fill = '#c6ffe8';
        if (this.kind === 'guardBreak') fill = '#ffcc66';
        if (this.kind === 'poison') fill = '#9bff6a';

        const text = this.kind === 'guardBreak' ? 'GUARD BREAK' : `-${this.amount.toFixed(1)}`;

        ctx.strokeText(text, this.x + jitter, this.y);
        ctx.fillStyle = fill;
        ctx.fillText(text, this.x + jitter, this.y);
        ctx.restore();
    }

    isFinished() {
        return this.frame >= this.maxFrames;
    }
}

function pushCapped(list, value, maxSize) {
    if (list.length >= maxSize) {
        list.shift();
    }
    list.push(value);
}

function createEmptyMatchStats() {
    return {
        startedAt: performance.now(),
        endedAt: null,
        durationSeconds: 0,
        winner: 'draw',
        mode: gameMode,
        player1: {
            name: 'Player 1',
            characterKey: null,
            damageDealt: 0,
            damageTaken: 0,
            hitsLanded: 0,
            guardBreaks: 0,
            maxCombo: 0,
            blocks: 0,
            parries: 0,
            throws: 0,
            ultimatesUsed: 0
        },
        player2: {
            name: 'Player 2',
            characterKey: null,
            damageDealt: 0,
            damageTaken: 0,
            hitsLanded: 0,
            guardBreaks: 0,
            maxCombo: 0,
            blocks: 0,
            parries: 0,
            throws: 0,
            ultimatesUsed: 0
        }
    };
}

function createEmptyTrainingStats() {
    return {
        totalDamage: 0,
        hitCount: 0,
        maxHit: 0,
        lastHit: 0,
        startedAt: performance.now()
    };
}

let matchStats = createEmptyMatchStats();
let trainingStats = createEmptyTrainingStats();

function resetMatchStats() {
    matchStats = createEmptyMatchStats();
}

function resetTrainingStats() {
    trainingStats = createEmptyTrainingStats();
    renderTrainingStatsPanel();
}

function recordTrainingHit(outcome) {
    if (gameMode !== 'training' || !outcome) return;
    if (!['hit', 'guardBreak', 'block'].includes(outcome.result)) return;

    const amount = Number(outcome.damage || 0);
    if (!Number.isFinite(amount) || amount <= 0) return;

    trainingStats.totalDamage += amount;
    trainingStats.hitCount += 1;
    trainingStats.lastHit = amount;
    trainingStats.maxHit = Math.max(trainingStats.maxHit, amount);
    renderTrainingStatsPanel();
}

function renderTrainingStatsPanel() {
    const panel = document.getElementById('training-stats-panel');
    if (!panel) return;

    const visible = gameMode === 'training' && !!gameSettings.training.showDamageStats;
    panel.style.display = visible ? 'block' : 'none';
    if (!visible) return;

    const elapsedSeconds = Math.max(1, (performance.now() - trainingStats.startedAt) / 1000);
    const dps = trainingStats.totalDamage / elapsedSeconds;

    panel.innerHTML = `
        <h3>TRAINING TARGET</h3>
        <p><strong>Total Damage:</strong> ${trainingStats.totalDamage.toFixed(1)}</p>
        <p><strong>Hits:</strong> ${trainingStats.hitCount}</p>
        <p><strong>Last Hit:</strong> ${trainingStats.lastHit.toFixed(1)}</p>
        <p><strong>Max Hit:</strong> ${trainingStats.maxHit.toFixed(1)}</p>
        <p><strong>DPS:</strong> ${dps.toFixed(1)}</p>
        <button class="menu-secondary-btn" onclick="resetTrainingStats()">RESET STATS</button>
    `;
}

function getStatsByPlayer(isPlayer1) {
    return isPlayer1 ? matchStats.player1 : matchStats.player2;
}

function recordDamage(attackerIsPlayer1, amount) {
    if (typeof amount !== 'number' || amount <= 0) return;
    const stats = getStatsByPlayer(attackerIsPlayer1);
    stats.damageDealt += amount;
}

function recordDamageTaken(defenderIsPlayer1, amount) {
    if (typeof amount !== 'number' || amount <= 0) return;
    const stats = getStatsByPlayer(defenderIsPlayer1);
    stats.damageTaken += amount;
}

function recordParry(defenderIsPlayer1) {
    const stats = getStatsByPlayer(defenderIsPlayer1);
    stats.parries += 1;
}

function recordUltimateUsed(attackerIsPlayer1) {
    const stats = getStatsByPlayer(attackerIsPlayer1);
    stats.ultimatesUsed += 1;
}

function recordHitLanded(attackerIsPlayer1, outcomeResult) {
    const stats = getStatsByPlayer(attackerIsPlayer1);
    stats.hitsLanded += 1;
    if (outcomeResult === 'guardBreak') {
        stats.guardBreaks += 1;
    }
}

function recordCombo(attackerIsPlayer1, comboCount) {
    const stats = getStatsByPlayer(attackerIsPlayer1);
    stats.maxCombo = Math.max(stats.maxCombo, comboCount);
}

function recordBlock(defenderIsPlayer1) {
    const stats = getStatsByPlayer(defenderIsPlayer1);
    stats.blocks += 1;
}

function recordThrow(isPlayer1) {
    const stats = getStatsByPlayer(isPlayer1);
    stats.throws += 1;
}

function getDisplayNameForSide(isPlayer1Side) {
    if (gameMode === 'multiplayer') {
        // onlinePlayerNumber indicates which engine side the local user controls.
        const localIsPlayer1Side = onlinePlayerNumber === 1;
        const localName = onlineMyName || getSignedInUsername() || 'You';
        const oppName = onlineOpponentName || 'Opponent';
        return isPlayer1Side === localIsPlayer1Side ? localName : oppName;
    }

    if (isPlayer1Side) {
        return getSignedInUsername() || 'Player 1';
    }
    return gameMode === 'cpu' ? `CPU (${cpuDifficulty.toUpperCase()})` : 'Player 2';
}

function applyMatchIdentity() {
    matchStats.mode = gameMode;
    matchStats.player1.name = getDisplayNameForSide(true);
    matchStats.player2.name = getDisplayNameForSide(false);
    matchStats.player1.characterKey = gameSettings.player1Character;
    matchStats.player2.characterKey = gameSettings.player2Character;

    const p1Label = document.querySelector('.player1-hud .player-label');
    if (p1Label) {
        p1Label.textContent = String(matchStats.player1.name || 'PLAYER 1').toUpperCase();
    }
    const p2Label = document.querySelector('.player2-hud .player-label');
    if (p2Label) {
        p2Label.textContent = String(matchStats.player2.name || 'PLAYER 2').toUpperCase();
    }
}

function renderMatchStats() {
    const container = document.getElementById('match-stats');
    if (!container) {
        console.warn('[renderMatchStats] Container #match-stats not found');
        return;
    }

    try {
        console.log('[renderMatchStats] Starting render with matchStats:', {
            winner: matchStats.winner,
            mode: matchStats.mode,
            p1Name: matchStats.player1?.name,
            p2Name: matchStats.player2?.name,
            p1Damage: matchStats.player1?.damageDealt,
            p2Damage: matchStats.player2?.damageDealt
        });

        const p1Name = matchStats.player1?.name || 'Player 1';
        const p2Name = matchStats.player2?.name || (gameMode === 'cpu' ? `CPU (${cpuDifficulty.toUpperCase()})` : 'Player 2');
        const p1 = matchStats.player1 || {};
        const p2 = matchStats.player2 || {};

        // Provide defaults for missing stats
        const p1Stats = {
            damageDealt: p1.damageDealt ?? 0,
            damageTaken: p1.damageTaken ?? 0,
            hitsLanded: p1.hitsLanded ?? 0,
            guardBreaks: p1.guardBreaks ?? 0,
            maxCombo: p1.maxCombo ?? 0,
            blocks: p1.blocks ?? 0,
            parries: p1.parries ?? 0,
            throws: p1.throws ?? 0,
            ultimatesUsed: p1.ultimatesUsed ?? 0
        };

        const p2Stats = {
            damageDealt: p2.damageDealt ?? 0,
            damageTaken: p2.damageTaken ?? 0,
            hitsLanded: p2.hitsLanded ?? 0,
            guardBreaks: p2.guardBreaks ?? 0,
            maxCombo: p2.maxCombo ?? 0,
            blocks: p2.blocks ?? 0,
            parries: p2.parries ?? 0,
            throws: p2.throws ?? 0,
            ultimatesUsed: p2.ultimatesUsed ?? 0
        };

        let winnerLine = 'DRAW!';
        if (matchStats.winner === 'player1') winnerLine = `${p1Name} WINS!`;
        if (matchStats.winner === 'player2' || matchStats.winner === 'cpu') winnerLine = `${p2Name} WINS!`;

        const modeLabel = (() => {
            if (matchStats.mode === 'cpu') return 'CPU';
            if (matchStats.mode === 'multiplayer') return 'ONLINE';
            if (matchStats.mode === 'training') return 'TRAINING';
            return 'LOCAL';
        })();

        const duration = Math.max(0, Number(matchStats.durationSeconds || 0));
        const durationLabel = duration > 0 ? `${duration.toFixed(1)}s` : '—';

        // Determine current player name for highlighting
        const showLeaderboard = matchStats.mode === 'multiplayer';
        const currentUsername = getSignedInUsername() || onlineMyName || '';

        const rankingHtml = showLeaderboard
            ? (() => {
                const leaderboard = loadLeaderboard();
                const rows = getSortedLeaderboardRows(leaderboard).slice(0, 10);
                return rows.length
                    ? `
                        <table class="ranking-table">
                            <thead>
                                <tr>
                                    <th>#</th>
                                    <th>Player</th>
                                    <th>Wins</th>
                                    <th>Losses</th>
                                    <th>Win Rate</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rows.map((r, idx) => {
                                    const isCurrentUser = currentUsername && normalizeUsername(r.username) === normalizeUsername(currentUsername);
                                    const rowClass = isCurrentUser ? ' class="ranking-current-user"' : '';
                                    const badgeHtml = isCurrentUser ? ' <span class="current-user-badge">YOU</span>' : '';
                                    return `
                                    <tr${rowClass}>
                                        <td>${idx + 1}</td>
                                        <td>${escapeHtml(r.username)}${badgeHtml}</td>
                                        <td>${r.wins}</td>
                                        <td>${r.losses}</td>
                                        <td>${(r.winRate * 100).toFixed(0)}%</td>
                                    </tr>
                                `}).join('')}
                            </tbody>
                        </table>
                    `
                    : `<p class="ranking-empty">No ranked players yet. (Only registered accounts are ranked.)</p>`;
            })()
            : '';

        const html = `
            <div class="match-stats-header">
                <h3>GAME OVER</h3>
            </div>
            <div class="match-summary">
                <p><strong>Result:</strong> ${escapeHtml(winnerLine)}</p>
                <p><strong>Mode:</strong> ${modeLabel} <span class="summary-sep">•</span> <strong>Duration:</strong> ${durationLabel}</p>
            </div>
            <div class="stats-grid">
                <div class="stats-card">
                    <h4>${escapeHtml(p1Name)}${p1.characterKey ? ` <span class="stats-sub">(${escapeHtml(p1.characterKey)})</span>` : ''}</h4>
                    <p>Damage Dealt: ${p1Stats.damageDealt.toFixed(1)}</p>
                    <p>Damage Taken: ${p1Stats.damageTaken.toFixed(1)}</p>
                    <p>Hits Landed: ${p1Stats.hitsLanded}</p>
                    <p>Guard Breaks: ${p1Stats.guardBreaks}</p>
                    <p>Max Combo: ${p1Stats.maxCombo}</p>
                    <p>Blocks: ${p1Stats.blocks}</p>
                    <p>Parries: ${p1Stats.parries}</p>
                    <p>Throws: ${p1Stats.throws}</p>
                    <p>Ultimates Used: ${p1Stats.ultimatesUsed}</p>
                </div>
                <div class="stats-card">
                    <h4>${escapeHtml(p2Name)}${p2.characterKey ? ` <span class="stats-sub">(${escapeHtml(p2.characterKey)})</span>` : ''}</h4>
                    <p>Damage Dealt: ${p2Stats.damageDealt.toFixed(1)}</p>
                    <p>Damage Taken: ${p2Stats.damageTaken.toFixed(1)}</p>
                    <p>Hits Landed: ${p2Stats.hitsLanded}</p>
                    <p>Guard Breaks: ${p2Stats.guardBreaks}</p>
                    <p>Max Combo: ${p2Stats.maxCombo}</p>
                    <p>Blocks: ${p2Stats.blocks}</p>
                    <p>Parries: ${p2Stats.parries}</p>
                    <p>Throws: ${p2Stats.throws}</p>
                    <p>Ultimates Used: ${p2Stats.ultimatesUsed}</p>
                </div>
            </div>
            ${showLeaderboard ? `
            <div class="ranking-section">
                <h4>OVERALL RANKING</h4>
                ${rankingHtml}
            </div>
            ` : ''}
        `;

        container.innerHTML = html;
        console.log('[renderMatchStats] Render complete. Container innerHTML length:', container.innerHTML.length);
    } catch (error) {
        console.error('[renderMatchStats] Error during render:', error);
        const container = document.getElementById('match-stats');
        if (container) {
            container.innerHTML = `
                <div class="match-stats-header">
                    <h3>GAME OVER</h3>
                </div>
                <div class="match-summary">
                    <p><strong>Result:</strong> Game Finished</p>
                    <p style="color: #ffd700;"><em>Stats temporarily unavailable</em></p>
                </div>
            `;
        }
    }
}

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function updateMultiplayerGameOverUI() {
    const buttons = document.querySelectorAll('#game-over-buttons .game-over-btn');
    const restartBtn = buttons?.[0];
    const homeBtn = buttons?.[1];
    if (!restartBtn) return;

    if (gameMode !== 'multiplayer') {
        restartBtn.textContent = 'RESTART';
        restartBtn.disabled = false;
        restartBtn.style.opacity = '1.0';
        if (homeBtn) {
            homeBtn.textContent = 'BACK TO MENU';
            homeBtn.disabled = false;
            homeBtn.style.opacity = '1.0';
        }
        return;
    }

    if (onlineRematchLocal && !onlineRematchRemote) {
        restartBtn.textContent = 'BACK TO ROOM';
        restartBtn.disabled = false;
        restartBtn.style.opacity = '1.0';
        if (homeBtn) {
            homeBtn.textContent = 'BACK TO MENU';
            homeBtn.disabled = false;
            homeBtn.style.opacity = '1.0';
        }
        return;
    }

    restartBtn.textContent = 'BACK TO ROOM';
    restartBtn.disabled = false;
    restartBtn.style.opacity = '1.0';
    if (homeBtn) {
        homeBtn.textContent = 'BACK TO MENU';
        homeBtn.disabled = false;
        homeBtn.style.opacity = '1.0';
    }
}

function maybeStartOnlineRematch() {
    if (gameMode !== 'multiplayer') return;
    if (!networkSocket) return;
    if (!onlineRematchLocal || !onlineRematchRemote) return;

    onlineRematchLocal = false;
    onlineRematchRemote = false;
    updateMultiplayerGameOverUI();
    resetGame();
}

function handleGameOverRestart() {
    if (gameMode !== 'multiplayer' || !networkSocket) {
        resetGame();
        return;
    }
    if (!roundOver) return;
    if (onlineRematchLocal) return;

    onlineRematchLocal = true;
    updateMultiplayerGameOverUI();
    returnToRoomBrowserFromGameOver(true);
}

function handleGameOverBackToHome() {
    if (gameMode === 'multiplayer' && networkSocket) {
        networkSocket.emit('gameOverAction', { type: 'home' });
    }
    backToMenu();
}

function closeMatchStats() {
    const container = document.getElementById('match-stats');
    if (!container) return;
    container.style.display = 'none';
}

function createPlayers() {
    const p1Controls = gameMode === 'multiplayer' ? MULTIPLAYER_INTERNAL_CONTROLS.player1 : gameSettings.controls.player1;
    const p2Controls = gameMode === 'multiplayer' ? MULTIPLAYER_INTERNAL_CONTROLS.player2 : gameSettings.controls.player2;
    
    player1 = new Fighter(200, 0, gameSettings.player1Character, {
        isPlayer1: true,
        forward: p1Controls.forward,
        back: p1Controls.back,
        up: p1Controls.up,
        down: p1Controls.down,
        block: p1Controls.block,
        punch: p1Controls.punch,
        kick: p1Controls.kick,
        throw: p1Controls.throw,
        ultimate: p1Controls.ultimate
    });

    player2 = new Fighter(canvas.width - 200, 0, gameSettings.player2Character, {
        isPlayer1: false,
        forward: p2Controls.forward,
        back: p2Controls.back,
        up: p2Controls.up,
        down: p2Controls.down,
        block: p2Controls.block,
        punch: p2Controls.punch,
        kick: p2Controls.kick,
        throw: p2Controls.throw,
        ultimate: p2Controls.ultimate
    });

    cpuPlan = null;
    resetMapEvents();
}

// Game State
let gameTime = 99;
let gameRunning = false;
let roundOver = false;
let onlineRematchLocal = false;
let onlineRematchRemote = false;
let onlineMatchBootstrapFrames = 0;
const gameFrameFx = {
    hitstopFrames: 0,
    shakeFrames: 0,
    shakeMagnitude: 0
};

const MAP_EVENT_TRIGGER_TO_LEVEL = {
    90: 1,
    60: 2,
    30: 3
};

function createMapEventState() {
    return {
        triggered: {
            90: false,
            60: false,
            30: false
        },
        active: false,
        kind: null,
        level: 0,
        durationMs: 0,
        remainingMs: 0,

        windDirection: 1,
        windSpeedPerFrame: 0,
        windVisualPhase: 0,

        sundialDamage: 0,
        sundialTickMs: 0,
        sundialNextTickP1: 0,
        sundialNextTickP2: 0,

        darknessMaxAlpha: 0,
        darknessHoldMs: 0,
        darknessFadeMs: 0,

        stars: [],
        starSpawnMs: 0,
        starSpawnIntervalMs: 280,
        starTargetCount: 0,
        starFallSpeed: 6
    };
}

let mapEventState = createMapEventState();

function clearActiveMapEvent() {
    mapEventState.active = false;
    mapEventState.kind = null;
    mapEventState.level = 0;
    mapEventState.durationMs = 0;
    mapEventState.remainingMs = 0;
    mapEventState.windSpeedPerFrame = 0;
    mapEventState.sundialDamage = 0;
    mapEventState.darknessMaxAlpha = 0;
    mapEventState.stars.length = 0;
    mapEventState.starSpawnMs = 0;
}

function resetMapEvents() {
    mapEventState = createMapEventState();
}

function getSundialBirdArea() {
    return {
        x: canvas.width * 0.5,
        y: getGroundY() - 145,
        radius: 44
    };
}

// Timer
setInterval(() => {
    if (gameRunning && !roundOver && !gamePaused && gameMode !== 'training' && !isBalanceSimulationRunning) {
        if (gameMode === 'multiplayer' && !isOnlineHost) {
            return;
        }
        gameTime--;
        document.getElementById('timer').textContent = gameTime;
        maybeTriggerMapEventByTimer(gameTime);
        
        if (gameTime <= 0) {
            endRound();
        }
    }
}, 1000);

// Collision Detection
function triggerCombatFeedback(outcome, attacker, defender, baseAttackType, options = {}) {
    const kind = outcome?.result;
    if (!kind || kind === 'ignored') return;

    const hitX = outcome.hitX ?? defender.x;
    const hitY = outcome.hitY ?? (defender.y - defender.bodyHeight);
    const amount = outcome.damage ?? 0;
    const perfScale = gameSettings.performanceMode ? 0.7 : 1;
    const suppressHitVfx = !!options.suppressHitVfx;
    const suppressAudio = !!options.suppressAudio;
    const suppressFrameFx = !!options.suppressFrameFx;

    if (kind === 'parry') {
        if (!suppressAudio) audioManager.playParry();
        pushCapped(damageNumbers, new DamageNumber(hitX, hitY - 18, 0, 'parry'), MAX_DAMAGE_NUMBERS);
        if (!suppressFrameFx) {
            gameFrameFx.hitstopFrames = Math.max(gameFrameFx.hitstopFrames, Math.max(1, Math.floor(HITSTOP_FRAMES_LIGHT * perfScale)));
            gameFrameFx.shakeFrames = Math.max(gameFrameFx.shakeFrames, Math.max(2, Math.floor(6 * perfScale)));
            gameFrameFx.shakeMagnitude = Math.max(gameFrameFx.shakeMagnitude, 3.2 * perfScale);
        }
        return;
    }

    if (kind === 'block') {
        if (!suppressAudio) audioManager.playBlock();
        pushCapped(damageNumbers, new DamageNumber(hitX, hitY - 10, amount, 'block'), MAX_DAMAGE_NUMBERS);
        if (!suppressFrameFx) {
            gameFrameFx.hitstopFrames = Math.max(gameFrameFx.hitstopFrames, Math.max(1, Math.floor(HITSTOP_FRAMES_LIGHT * perfScale)));
            gameFrameFx.shakeFrames = Math.max(gameFrameFx.shakeFrames, Math.max(2, Math.floor(5 * perfScale)));
            gameFrameFx.shakeMagnitude = Math.max(gameFrameFx.shakeMagnitude, 2.5 * perfScale);
        }
        return;
    }

    if (kind === 'guardBreak') {
        if (!suppressAudio) audioManager.playGuardBreak();
        pushCapped(damageNumbers, new DamageNumber(hitX, hitY - 24, amount, 'hit'), MAX_DAMAGE_NUMBERS);
        pushCapped(damageNumbers, new DamageNumber(hitX, hitY - 48, 0, 'guardBreak'), MAX_DAMAGE_NUMBERS);
        if (!suppressHitVfx) {
            pushCapped(hitEffects, new HitEffect(hitX, hitY), MAX_HIT_EFFECTS);
        }
        if (!suppressHitVfx && window.SpriteEffect) {
            pushCapped(
                hitEffects,
                new window.SpriteEffect(hitX, hitY, 'guard_break', { baseSize: 110, maxFrames: 20, grow: 3.4, alpha: 0.95 }),
                MAX_HIT_EFFECTS
            );
        }
        if (!suppressFrameFx) {
            gameFrameFx.hitstopFrames = Math.max(gameFrameFx.hitstopFrames, Math.max(2, Math.floor(HITSTOP_FRAMES_HEAVY * perfScale)));
            gameFrameFx.shakeFrames = Math.max(gameFrameFx.shakeFrames, Math.max(4, Math.floor(12 * perfScale)));
            gameFrameFx.shakeMagnitude = Math.max(gameFrameFx.shakeMagnitude, 7 * perfScale);
        }
        return;
    }

    const isHeavy = baseAttackType === 'ultimate' || baseAttackType === 'freefall' || amount >= 9;
    const hitstopFrames = window.GameMechanics?.getHitstopFrames
        ? window.GameMechanics.getHitstopFrames(baseAttackType, amount)
        : (isHeavy ? HITSTOP_FRAMES_HEAVY : HITSTOP_FRAMES_MEDIUM);
    const shakeMagnitude = window.GameMechanics?.getShakeMagnitude
        ? window.GameMechanics.getShakeMagnitude(kind, amount)
        : (isHeavy ? 6.4 : 4.2);

    if (!suppressAudio) audioManager.playHit(isHeavy ? 1.45 : 1);
    pushCapped(damageNumbers, new DamageNumber(hitX, hitY - 16, amount, 'hit'), MAX_DAMAGE_NUMBERS);
    if (!suppressHitVfx) {
        pushCapped(hitEffects, new HitEffect(hitX, hitY), MAX_HIT_EFFECTS);
    }
    if (!suppressHitVfx && window.SpriteEffect) {
        pushCapped(
            hitEffects,
            new window.SpriteEffect(hitX, hitY, 'hit_spark', {
                baseSize: isHeavy ? 130 : 95,
                maxFrames: isHeavy ? 22 : 16,
                grow: isHeavy ? 4.2 : 3.2,
                alpha: 0.9
            }),
            MAX_HIT_EFFECTS
        );
        if (baseAttackType === 'ultimate' || baseAttackType === 'freefall') {
            pushCapped(
                hitEffects,
                new window.SpriteEffect(hitX, hitY, 'ultimate_burst', { baseSize: 150, maxFrames: 24, grow: 4.8, alpha: 0.75 }),
                MAX_HIT_EFFECTS
            );
        }
    }
    if (!suppressFrameFx) {
        gameFrameFx.hitstopFrames = Math.max(
            gameFrameFx.hitstopFrames,
            Math.max(1, Math.floor(hitstopFrames * perfScale))
        );
        gameFrameFx.shakeFrames = Math.max(gameFrameFx.shakeFrames, Math.max(2, Math.floor((isHeavy ? 10 : 8) * perfScale)));
        gameFrameFx.shakeMagnitude = Math.max(gameFrameFx.shakeMagnitude, shakeMagnitude * perfScale);
    }
}

function resolveFighterHit(attacker, defender) {
    const hitbox = attacker.getAttackHitbox();
    if (!hitbox) return;

    const attackType = hitbox.attackType || attacker.currentAttack?.type || 'normal';
    const hurtbox = defender.getHurtbox();
    if (!rectanglesOverlap(hitbox, hurtbox) || !defender.canBeHitByAttack(attackType)) return;

    const attackData = {
        ...hitbox,
        x: hitbox.x + hitbox.width * 0.5,
        y: hitbox.y + hitbox.height * 0.5
    };

    const outgoing = attacker.computeOutgoingDamageContext(attackType);
    const isBasicAttack = attackType === 'punch' || attackType === 'kick';
    const mimicBonus = (isBasicAttack && attacker.phantomMimicFrames > 0) ? attacker.phantomMimicBonusDamage : 0;
    const scaledDamage = hitbox.damage * outgoing.scalar + mimicBonus;
    const outcome = defender.takeDamage(scaledDamage, attacker.controls.isPlayer1, attackType, attackData);
    triggerCombatFeedback(outcome, attacker, defender, attackType);
    if (defender === player2 && attacker === player1) {
        recordTrainingHit(outcome);
    }

    if (outcome && outcome.result !== 'ignored') {
        if (outcome.result === 'hit' || outcome.result === 'guardBreak') {
            recordHitLanded(attacker.controls.isPlayer1, outcome.result);
        }
        if (attackType !== 'ultimate' && !attackData?.noUltimateGain) {
            attacker.gainUltimate(10);
        }
        if (attacker.currentAttack) {
            attacker.currentAttack.active = false;
        }

        if (outgoing.consumeQi) {
            attacker.qiCharged = false;
        }
        if (outgoing.consumeCounterCrit && (outcome.result === 'hit' || outcome.result === 'guardBreak')) {
            attacker.counterCritWindowFrames = 0;
            if (window.SpriteEffect) {
                pushCapped(hitEffects, new window.SpriteEffect(outcome.hitX ?? defender.x, outcome.hitY ?? (defender.y - defender.bodyHeight), 'crit_flash', { baseSize: 135, maxFrames: 18, grow: 4.2, alpha: 0.85 }), MAX_HIT_EFFECTS);
            }
        }

        if (mimicBonus > 0 && (outcome.result === 'hit' || outcome.result === 'guardBreak')) {
            attacker.phantomMimicFrames = 0;
            attacker.phantomMimicBonusDamage = 0;
        }

        if (outcome.damage > 0) {
            // Random damage roll feedback (Dekai)
            const usesRandom = attacker.randomDamageMin !== 1 || attacker.randomDamageMax !== 1;
            if (usesRandom && window.SpriteEffect && (outcome.result === 'hit' || outcome.result === 'guardBreak')) {
                pushCapped(hitEffects, new window.SpriteEffect(attacker.x, attacker.y - attacker.bodyHeight - attacker.headRadius * 1.4, 'dice_roll', { baseSize: 105, maxFrames: 22, grow: 2.2, alpha: 0.75 }), MAX_HIT_EFFECTS);
            }

            // Lifesteal
            if (attacker.lifestealPercent > 0) {
                attacker.heal(outcome.damage * attacker.lifestealPercent);
                if (window.SpriteEffect) {
                    pushCapped(hitEffects, new window.SpriteEffect(attacker.x, attacker.y - attacker.bodyHeight - attacker.headRadius * 1.2, 'blood_lifesteal', { baseSize: 115, maxFrames: 22, grow: 2.8, alpha: 0.75 }), MAX_HIT_EFFECTS);
                }
            }

            // On-hit poison (Cecia)
            if (attacker.poisonOnHitPercentOfHitDamage > 0 && attacker.poisonOnHitDurationFrames > 0) {
                defender.applyPoison(outcome.damage * attacker.poisonOnHitPercentOfHitDamage, attacker.poisonOnHitDurationFrames);
                if (window.SpriteEffect) {
                    pushCapped(hitEffects, new window.SpriteEffect(defender.x, defender.y - defender.bodyHeight - defender.headRadius * 1.2, 'poison_aura', { baseSize: 110, maxFrames: 18, grow: 2.4, alpha: 0.55 }), MAX_HIT_EFFECTS);
                }
            }

            // On-hit slow (Pearl)
            if (attacker.slowOnHitPercent > 0 && attacker.slowOnHitFrames > 0) {
                defender.addMoveSlow(attacker.slowOnHitPercent, attacker.slowOnHitFrames, attacker.slowMaxStacks || 3);
                if (window.SpriteEffect) {
                    pushCapped(hitEffects, new window.SpriteEffect(defender.x, defender.y - defender.bodyHeight - defender.headRadius * 1.2, 'slow_debuff', { baseSize: 105, maxFrames: 18, grow: 2.2, alpha: 0.55, composite: 'source-over' }), MAX_HIT_EFFECTS);
                }
            }
        }

        // Deadly Rhythm (Andrew): 2 consecutive basic hits on same target => knockdown + longer knockdown
        if (attacker.deadlyRhythmHits > 0) {
            if ((outcome.result === 'hit' || outcome.result === 'guardBreak') && isBasicAttack) {
                const targetIsPlayer1 = defender.controls.isPlayer1;
                if (attacker.deadlyRhythmTargetIsPlayer1 === targetIsPlayer1) {
                    attacker.deadlyRhythmStreak += 1;
                } else {
                    attacker.deadlyRhythmTargetIsPlayer1 = targetIsPlayer1;
                    attacker.deadlyRhythmStreak = 1;
                }

                if (attacker.deadlyRhythmStreak >= attacker.deadlyRhythmHits) {
                    defender.knockDown();
                    defender.knockdownFrames += attacker.deadlyRhythmExtraKnockdownFrames;
                    attacker.deadlyRhythmStreak = 0;
                }
            } else if (outcome.result === 'block' || outcome.result === 'parry') {
                attacker.deadlyRhythmStreak = 0;
            }
        }
    }
}

function checkCollisions() {
    resolveFighterHit(player1, player2);
    resolveFighterHit(player2, player1);
}

function evaluateRoundEnd() {
    if (roundOver || !gameRunning) return;
    if (gameMode === 'training') return;
    if (!player1 || !player2) return;

    // Multiplayer: host is authoritative for ending the round to avoid
    // inconsistent winners due to packet delay/throttling.
    if (gameMode === 'multiplayer' && !isOnlineHost) {
        return;
    }

    if (player1.health <= 0 || player2.health <= 0) {
        endRound();
    }
}

function rectanglesOverlap(a, b) {
    return (
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y
    );
}

function endRound() {
    if (roundOver) return;
    
    roundOver = true;
    gameRunning = false;
    gamePaused = false;
    closePauseMenu();
    dismissTrainingCharacterReselectModal();
    updateTrainingReselectInMatchButton();

    console.log('[match:end]', {
        mode: gameMode,
        roundSeq: onlineRoundSeq,
        p1Hp: player1?.health ?? null,
        p2Hp: player2?.health ?? null
    });

    if (gameMode === 'multiplayer' && networkSocket && isOnlineHost && player1 && player2) {
        const myPlayer = onlinePlayerNumber === 2 ? player2 : player1;
        const myStats = onlinePlayerNumber === 2 ? matchStats.player2 : matchStats.player1;
        const payload = {
            roundSeq: onlineRoundSeq,
            x: myPlayer.x,
            y: myPlayer.y,
            vx: myPlayer.velocityX,
            vy: myPlayer.velocityY,
            hp: myPlayer.health,
            ult: myPlayer.ultimate,
            blockStamina: myPlayer.blockStamina,
            blockCooldown: myPlayer.blockCooldown,
            throwAmmo: myPlayer.throwAmmo,
            facingRight: myPlayer.facingRight,
            state: myPlayer.animationState,
            matchStats: {
                damageDealt: myStats.damageDealt,
                damageTaken: myStats.damageTaken,
                hitsLanded: myStats.hitsLanded,
                guardBreaks: myStats.guardBreaks,
                maxCombo: myStats.maxCombo,
                blocks: myStats.blocks,
                parries: myStats.parries,
                throws: myStats.throws,
                ultimatesUsed: myStats.ultimatesUsed
            },
            sync: {
                roundSeq: onlineRoundSeq,
                p1Hp: player1.health,
                p2Hp: player2.health,
                p1Ult: player1.ultimate,
                p2Ult: player2.ultimate,
                p1BlockStamina: player1.blockStamina,
                p2BlockStamina: player2.blockStamina,
                p1BlockCooldown: player1.blockCooldown,
                p2BlockCooldown: player2.blockCooldown,
                p1ThrowAmmo: player1.throwAmmo,
                p2ThrowAmmo: player2.throwAmmo,
                time: gameTime,
                roundOver: true
            }
        };
        networkSocket.emit('playerState', payload);
    }

    if (roundRevealTimeoutId) {
        clearTimeout(roundRevealTimeoutId);
        roundRevealTimeoutId = null;
    }
    
    const message = document.getElementById('game-message');
    let winner = 'draw';
    if (player1.health > player2.health) {
        message.textContent = `${String(matchStats.player1?.name || 'PLAYER 1').toUpperCase()} WINS!`;
        winner = 'player1';
    } else if (player2.health > player1.health) {
        message.textContent = `${String(matchStats.player2?.name || (gameMode === 'cpu' ? 'CPU' : 'PLAYER 2')).toUpperCase()} WINS!`;
        winner = gameMode === 'cpu' ? 'cpu' : 'player2';
    } else {
        message.textContent = 'DRAW!';
    }
    message.classList.add('show');

    matchStats.winner = winner;
    matchStats.endedAt = performance.now();
    matchStats.durationSeconds = Math.max(0, (matchStats.endedAt - matchStats.startedAt) / 1000);
    updateLeaderboardFromMatchStats();

    playerProgress.totalMatches += 1;
    if (winner === 'player1') playerProgress.player1Wins += 1;
    if (winner === 'player2') playerProgress.player2Wins += 1;
    if (winner === 'cpu') playerProgress.cpuWins += 1;
    playerProgress.longestCombo = Math.max(
        playerProgress.longestCombo,
        matchStats.player1.maxCombo,
        matchStats.player2.maxCombo
    );
    playerProgress.totalDamage += matchStats.player1.damageDealt + matchStats.player2.damageDealt;
    savePlayerProgress();
    renderProgressSummary();
    
    // Show game over overlay (message + stats + buttons in the same layer)
    const overlay = document.getElementById('game-over-overlay');
    if (overlay) overlay.style.display = 'flex';
    renderMatchStats();
    updateMultiplayerGameOverUI();
}

function resetGame() {
    if (roundRevealTimeoutId) {
        clearTimeout(roundRevealTimeoutId);
        roundRevealTimeoutId = null;
    }

    resetMatchStats();
    resetTrainingStats();

    resetCheatModeForNewMatch();
    onlineRematchLocal = false;
    onlineRematchRemote = false;

    if (gameMode === 'multiplayer') {
        onlineRoundSeq += 1;
    }

    createPlayers();
    applyMatchIdentity();

    player1.health = player1.maxHealth;
    player2.health = player2.maxHealth;
    player1.throwAmmo = player1.maxThrowAmmo;
    player2.throwAmmo = player2.maxThrowAmmo;
    player1.ultimate = 0;
    player2.ultimate = 0;
    player1.blockStamina = 100;
    player2.blockStamina = 100;
    player1.blockCooldown = 0;
    player2.blockCooldown = 0;
    player1.x = 200;
    player2.x = canvas.width - 200;
    player1.y = getGroundY();
    player2.y = getGroundY();
    player1.characterImage = gameSettings.player1Character;
    player2.characterImage = gameSettings.player2Character;
    player1.applyCharacterModifiers();
    player2.applyCharacterModifiers();
    
    // Reset combo states
    player1.resetCombo();
    player2.resetCombo();
    player1.isKnockedDown = false;
    player2.isKnockedDown = false;
    player1.knockdownFrames = 0;
    player2.knockdownFrames = 0;
    player1.isRecovering = false;
    player2.isRecovering = false;
    player1.recoveryFrames = 0;
    player2.recoveryFrames = 0;
    player1.isHit = false;
    player2.isHit = false;
    player1.hitStunFrames = 0;
    player2.hitStunFrames = 0;
    player1.parryWindowFrames = 0;
    player2.parryWindowFrames = 0;
    player1.parryPoseFrames = 0;
    player2.parryPoseFrames = 0;
    player1.parryCooldownFrames = 0;
    player2.parryCooldownFrames = 0;
    player1.prevBlockKeyDown = false;
    player2.prevBlockKeyDown = false;
    player1.prevThrowKeyDown = false;
    player2.prevThrowKeyDown = false;
    player1.isGuardBroken = false;
    player2.isGuardBroken = false;
    player1.guardBreakFrames = 0;
    player2.guardBreakFrames = 0;
    player1.attackCooldownFrames = 0;
    player2.attackCooldownFrames = 0;
    player1.comboWindowFrames = 0;
    player2.comboWindowFrames = 0;

    if (gameMode === 'multiplayer') {
        onlineMatchBootstrapFrames = 20;
        if (isOnlineHost && networkSocket && player1 && player2) {
            const myPlayer = onlinePlayerNumber === 2 ? player2 : player1;
            sendMultiplayerStateSnapshot(myPlayer, { includeFullSync: true });
        }
    } else {
        onlineMatchBootstrapFrames = 0;
    }
    
    gameTime = 99;
    gameRunning = true;
    roundOver = false;
    gamePaused = false;
    resetMapEvents();
    dismissTrainingCharacterReselectModal();
    updateTrainingReselectInMatchButton();
    
    // Clear all projectiles and effects
    projectiles = [];
    hitEffects = [];
    damageNumbers = [];
    ultimateHazards = [];
    gameFrameFx.hitstopFrames = 0;
    gameFrameFx.shakeFrames = 0;
    gameFrameFx.shakeMagnitude = 0;
    
    document.getElementById('player1-health').style.width = '100%';
    document.getElementById('player2-health').style.width = '100%';
    document.getElementById('player1-ultimate').style.width = '0%';
    document.getElementById('player2-ultimate').style.width = '0%';
    document.getElementById('player1-ultimate').classList.remove('full');
    document.getElementById('player2-ultimate').classList.remove('full');
    if (gameMode === 'training' && gameSettings.training.infiniteUltimate) {
        player1.ultimate = player1.maxUltimate;
        player1.gainUltimate(0);
    }
    document.getElementById('p1-block-stamina').style.width = '100%';
    document.getElementById('p2-block-stamina').style.width = '100%';
    document.getElementById('timer').textContent = gameTime;
    document.getElementById('game-message').classList.remove('show');
    
    // Reset throw ammo display
    document.getElementById('p1-throw-ammo').textContent = player1.throwAmmo;
    document.getElementById('p2-throw-ammo').textContent = player2.throwAmmo;
    
    const overlay = document.getElementById('game-over-overlay');
    if (overlay) overlay.style.display = 'none';
    const statsDiv = document.getElementById('match-stats');
    if (statsDiv) statsDiv.innerHTML = '';
    renderTrainingStatsPanel();
}

function backToMenu() {
    if (roundRevealTimeoutId) {
        clearTimeout(roundRevealTimeoutId);
        roundRevealTimeoutId = null;
    }

    if (networkSocket) {
        networkSocket.disconnect();
        networkSocket = null;
    }
    stopOnlineRoomAutoRefresh();
    onlineSocketHandlersBound = false;
    onlineRoomList = [];
    onlineCurrentRoom = null;
    onlineSelectedRoomId = null;
    onlineRoomBrowserMessage = '';

    closePauseMenu();

    // Hide game container
    document.getElementById('game-container').style.display = 'none';
    // Show start screen
    document.getElementById('start-screen').style.display = 'flex';
    openMainMenu();
    
    // Reset game state
    roundOver = false;
    gameRunning = false;
    gamePaused = false;
    onlinePaused = false;
    onlineRoundSeq = 0;
    onlineMatchToken = null;
    gameTime = 99;
    ultimateHazards = [];
    resetMapEvents();
    
    // Hide game over buttons and message
    resetCheatModeForNewMatch();
    onlineRematchLocal = false;
    onlineRematchRemote = false;
    const overlay = document.getElementById('game-over-overlay');
    if (overlay) overlay.style.display = 'none';
    document.getElementById('game-message').classList.remove('show');
    const statsDiv = document.getElementById('match-stats');
    if (statsDiv) statsDiv.innerHTML = '';
    renderTrainingStatsPanel();
    dismissTrainingCharacterReselectModal();
    updateTrainingReselectInMatchButton();
    clearCpuInputs();
}

// Input Handlers
function getPlayer1ActionForKey(inputKey) {
    const p1 = gameSettings.controls.player1;
    for (const [action, boundKey] of Object.entries(p1)) {
        if (matchesControlKey(inputKey, boundKey)) return action;
    }
    return null;
}

function getMultiplayerActionForKey(inputKey) {
    const action = getPlayer1ActionForKey(inputKey);
    if (!action) return null;

    // Make WASD feel consistent for the client controlling Player 2:
    // A should always move world-left and D should always move world-right.
    // Since the engine maps forward/back relative to side, swap forward/back for Player 2.
    if (onlinePlayerNumber === 2) {
        if (action === 'forward') return 'back';
        if (action === 'back') return 'forward';
    }

    return action;
}

window.addEventListener('keydown', (e) => {
    if (rebindingTarget) {
        e.preventDefault();
        if (e.repeat) return;

        if (e.key === 'Escape') {
            if (rebindingTarget.buttonElement) {
                const { playerKey, actionKey, buttonElement } = rebindingTarget;
                buttonElement.classList.remove('listening');
                buttonElement.textContent = formatKeyLabel(gameSettings.controls[playerKey][actionKey]);
            }
            rebindingTarget = null;
            return;
        }

        if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
            return;
        }

        if (performance.now() < rebindLockUntil) {
            return;
        }

        const normalizedKey = normalizeControlKey(e.key);
        const { playerKey, actionKey, buttonElement } = rebindingTarget;
        gameSettings.controls[playerKey][actionKey] = normalizedKey;
        saveSettings();
        if (buttonElement) {
            buttonElement.classList.remove('listening');
            buttonElement.textContent = formatKeyLabel(normalizedKey);
        }
        rebindLockUntil = performance.now() + 120;
        rebindingTarget = null;
        return;
    }

    if (e.key === 'Escape') {
        if (document.getElementById('pause-menu').style.display === 'flex') {
            resumeGameFromMenu();
        } else if (gameRunning && !roundOver) {
            openPauseMenu();
        }
        return;
    }

    const active = document.activeElement;
    const isTyping = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (isTyping) {
        return;
    }

    // Secret key: toggle cheat mode (avoid triggering while typing).
    if (!e.repeat) {
        const keyLower = String(e.key || '').toLowerCase();
        if (keyLower === 'c' || e.key === 'F2') {
            if (gameMode === 'multiplayer') {
                showCheatNotAvailableHint();
                return;
            }
            toggleCheatMode();
            return;
        }
    }

    const key = e.key.toLowerCase();

    if ((gameMode === 'cpu' || gameMode === 'training') && isPlayer2ControlKey(e.key)) {
        e.preventDefault();
        return;
    }

    if (gameMode === 'multiplayer' && networkSocket) {
        const action = getMultiplayerActionForKey(e.key);
        if (action) {
            if (!e.repeat) {
                networkSocket.emit('playerInput', { action, state: true });
            }
            
            const myEngineKeyRole = onlinePlayerNumber === 2 ? 'player2' : 'player1';
            const mappedKey = getMultiplayerEngineKey(myEngineKeyRole, action);
            if (mappedKey) {
                keys[mappedKey.toLowerCase()] = true;
                keys[mappedKey] = true;
                
                if (!e.repeat && gameRunning && !roundOver && !gamePaused) {
                    const targetPlayer = onlinePlayerNumber === 2 ? player2 : player1;
                    handleDashInput(targetPlayer, mappedKey, performance.now());
                }
            }
        }
        
        if (['j', 'k', 'l', 'u', 'w', 'a', 's', 'd'].includes(key)) {
            e.preventDefault();
        }
        return;
    }

    keys[key] = true;
    // Store key, lowercase key, and code so numpad defaults (Numpad4/5/6/0) always resolve.
    keys[e.key] = true;
    if (e.code) {
        keys[e.code] = true;
    }

    if (!e.repeat && gameRunning && !roundOver && !gamePaused && player1 && player2) {
        const now = performance.now();
        handleDashInput(player1, e.key, now);
        handleDashInput(player2, e.key, now);
    }
    
    // Prevent default browser behavior for game keys
    if (['j', 'k', 'l', 'u', 'w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
        e.preventDefault();
    }
    
    // Reset game with R
    if (key === 'r' && roundOver) {
        if (gameMode === 'multiplayer') {
            handleGameOverRestart();
        } else {
            resetGame();
        }
    }
});

window.addEventListener('keyup', (e) => {
    if ((gameMode === 'cpu' || gameMode === 'training') && isPlayer2ControlKey(e.key)) {
        return;
    }

    if (gameMode === 'multiplayer' && networkSocket) {
        const action = getMultiplayerActionForKey(e.key);
        if (action) {
            networkSocket.emit('playerInput', { action, state: false });
            
            const myEngineKeyRole = onlinePlayerNumber === 2 ? 'player2' : 'player1';
            const mappedKey = getMultiplayerEngineKey(myEngineKeyRole, action);
            if (mappedKey) {
                keys[mappedKey.toLowerCase()] = false;
                keys[mappedKey] = false;
            }
        }
        return;
    }

    keys[e.key.toLowerCase()] = false;
    keys[e.key] = false;
    if (e.code) {
        keys[e.code] = false;
    }
});

document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
        lastFrameTimestamp = performance.now();
        simulationAccumulatorMs = 0;
        return;
    }
    if (gameMode === 'multiplayer') {
        return;
    }
    if (document.hidden && gameRunning && !roundOver && !gamePaused) {
        openPauseMenu();
    }
});

function isPlayer2ControlKey(inputKey) {
    const p2 = gameSettings.controls.player2;
    return [
        p2.forward,
        p2.back,
        p2.up,
        p2.down,
        p2.block,
        p2.punch,
        p2.kick,
        p2.throw,
        p2.ultimate
    ].some(control => matchesControlKey(inputKey, control));
}

function setCpuControl(controlKey, pressed) {
    if (!controlKey) return;
    keys[controlKey] = pressed;
    keys[controlKey.toLowerCase()] = pressed;
}

function clearCpuInputs() {
    const p2 = gameSettings.controls.player2;
    ['forward', 'back', 'up', 'down', 'block', 'punch', 'kick', 'throw', 'ultimate'].forEach(action => {
        setCpuControl(p2[action], false);
    });
}

function getCpuProfile() {
    const profiles = {
        easy: {
            thinkMin: 14,
            thinkMax: 24,
            attackChance: 0.42,
            blockChance: 0.28,
            throwChance: 0.1,
            dashChance: 0.06,
            jumpChance: 0.06,
            freeFallChance: 0.08
        },
        normal: {
            thinkMin: 7,
            thinkMax: 13,
            attackChance: 0.64,
            blockChance: 0.5,
            throwChance: 0.16,
            dashChance: 0.12,
            jumpChance: 0.1,
            freeFallChance: 0.14
        },
        hard: {
            thinkMin: 4,
            thinkMax: 8,
            attackChance: 0.8,
            blockChance: 0.7,
            throwChance: 0.18,
            dashChance: 0.12,
            jumpChance: 0.1,
            freeFallChance: 0.2
        }
    };

    const baseProfile = profiles[cpuDifficulty] || profiles.normal;
    if (!window.GameMechanics?.scaleCpuProfile) {
        return baseProfile;
    }

    const winRate = playerProgress.totalMatches > 0
        ? (playerProgress.player1Wins / playerProgress.totalMatches)
        : 0;

    return window.GameMechanics.scaleCpuProfile(baseProfile, {
        playerWinRate: winRate,
        matches: playerProgress.totalMatches,
        adaptiveEnabled: !!gameSettings.adaptiveDifficulty
    });
}

function resetCpuPlan() {
    cpuPlan = {
        timer: 0,
        move: 0,
        block: false,
        attack: null,
        attackFrames: 0,
        jump: false
    };
}

function getCpuPreferenceByCharacterKey(characterKey) {
    // These preferences shape CPU behavior only (not raw stats).
    // Fields are multipliers relative to the base CPU profile.
    const pref = {
        // Spacing
        preferMinDistance: 120,
        preferMaxDistance: 240,
        // Tendencies
        aggressionMult: 1,
        defendMult: 1,
        moveMult: 1,
        throwMult: 1,
        ultimateMult: 1,
        // Ranged windows
        throwMaxRange: 520,
        // If true, CPU will try to keep mid range more strictly
        strictSpacing: false
    };

    switch (characterKey) {
        case 'desmond':
            // Balanced, front-line pressure
            return {
                ...pref,
                preferMinDistance: 90,
                preferMaxDistance: 170,
                aggressionMult: 1.15,
                moveMult: 1.05
            };
        case 'andrew':
            // Combo/control, mid range, values ultimate beam setups
            return {
                ...pref,
                preferMinDistance: 160,
                preferMaxDistance: 300,
                aggressionMult: 1.05,
                throwMult: 1.05,
                ultimateMult: 1.45,
                strictSpacing: true
            };
        case 'gibson':
            // Skirmish, disrupt, prefers mid range and movement
            return {
                ...pref,
                // His aura ultimate needs closer range to matter.
                preferMinDistance: 75,
                preferMaxDistance: 150,
                aggressionMult: 1.18,
                defendMult: 1.1,
                moveMult: 1.24,
                throwMult: 0.9,
                ultimateMult: 2.1,
                strictSpacing: true
            };
        case 'kenneth':
            // Long range zoning; relies heavily on throw + missile ultimate
            return {
                ...pref,
                preferMinDistance: 185,
                preferMaxDistance: 350,
                aggressionMult: 1.18,
                defendMult: 1.2,
                moveMult: 1.2,
                throwMult: 2.0,
                ultimateMult: 2.5,
                throwMaxRange: 760,
                strictSpacing: true
            };
        case 'cecia':
            // Zone/DOT; wants to keep enemies inside aura
            return {
                ...pref,
                preferMinDistance: 80,
                preferMaxDistance: 160,
                aggressionMult: 1.08,
                defendMult: 1.05,
                moveMult: 1.12,
                throwMult: 0.9,
                ultimateMult: 1.85,
                strictSpacing: true
            };
        case 'raymond':
            // Counter burst; blocks more, then punishes
            return {
                ...pref,
                preferMinDistance: 100,
                preferMaxDistance: 180,
                aggressionMult: 1.0,
                defendMult: 1.35,
                ultimateMult: 1.15
            };
        case 'cindy':
            // Sustain; defensive, chooses safer engagements
            return {
                ...pref,
                // Heal ultimate is powerful but only if timed; keep her slightly more willing to trade.
                preferMinDistance: 105,
                preferMaxDistance: 200,
                aggressionMult: 0.95,
                defendMult: 1.25,
                moveMult: 1.0,
                throwMult: 0.9,
                ultimateMult: 1.45,
                strictSpacing: true
            };
        case 'dyy':
            // High risk melee; pressures close range
            return {
                ...pref,
                preferMinDistance: 70,
                preferMaxDistance: 140,
                aggressionMult: 1.15,
                defendMult: 0.9,
                moveMult: 1.1,
                ultimateMult: 1.1
            };
        case 'pearl':
            // Control/freeze; mid range with occasional ranged ult
            return {
                ...pref,
                // Freeze strike is melee-ish; she needs to stay closer to convert CC into damage.
                preferMinDistance: 85,
                preferMaxDistance: 155,
                aggressionMult: 1.05,
                defendMult: 1.1,
                moveMult: 1.06,
                throwMult: 1.0,
                ultimateMult: 1.55,
                strictSpacing: true
            };
        case 'dekai':
            // Gambler; opportunistic, slightly more aggressive
            return {
                ...pref,
                preferMinDistance: 100,
                preferMaxDistance: 200,
                aggressionMult: 1.15,
                ultimateMult: 1.2
            };
        case 'charles':
            // Tank; should be defensive and slower to engage
            return {
                ...pref,
                preferMinDistance: 90,
                preferMaxDistance: 170,
                aggressionMult: 1.05,
                defendMult: 1.2,
                moveMult: 1.0,
                throwMult: 1.0,
                ultimateMult: 1.2
            };
        case 'ziyi':
            // Mirror/counter; prefers baiting and punish windows
            return {
                ...pref,
                preferMinDistance: 110,
                preferMaxDistance: 200,
                aggressionMult: 1.05,
                defendMult: 1.25,
                moveMult: 1.1,
                ultimateMult: 1.15
            };
        default:
            return pref;
    }
}

function getCpuPreferenceForFighter(fighter) {
    const key = typeof fighter?.getCharacterAssetKey === 'function'
        ? fighter.getCharacterAssetKey()
        : fighter?.characterImage;
    return getCpuPreferenceByCharacterKey(key);
}

function updateCpuAI() {
    if (gameMode !== 'cpu') {
        return;
    }

    if (!player1 || !player2 || roundOver || gamePaused || !gameRunning) {
        clearCpuInputs();
        return;
    }

    if (!cpuPlan) {
        resetCpuPlan();
    }

    // Use the same AI decision system as simulation, so balanceSim results match real-time CPU behavior.
    updateCpuForSim(cpuPlan, player2, player1, getCpuProfile(), Math.random);
}

function matchesControlKey(inputKey, controlKey) {
    if (!inputKey || !controlKey) return false;
    return inputKey === controlKey || inputKey.toLowerCase() === controlKey.toLowerCase();
}

function handleDashInput(fighter, inputKey, now) {
    if (!fighter || fighter.isBlocking || fighter.isAttacking || fighter.isKnockedDown || fighter.isRecovering || fighter.isGuardBroken) return;
    if (fighter.dashCooldown > 0) return;

    const dashSpeed = 16;
    const forwardDirection = getForwardDirectionBySide(fighter.controls.isPlayer1);

    if (matchesControlKey(inputKey, fighter.controls.forward)) {
        if (now - fighter.lastForwardTap <= DOUBLE_TAP_TIME) {
            fighter.performDash(dashSpeed * forwardDirection);
            fighter.lastForwardTap = 0;
            fighter.lastBackTap = 0;
            return;
        }
        fighter.lastForwardTap = now;
    }

    if (matchesControlKey(inputKey, fighter.controls.back)) {
        if (now - fighter.lastBackTap <= DOUBLE_TAP_TIME) {
            fighter.performDash(-dashSpeed * forwardDirection);
            fighter.lastForwardTap = 0;
            fighter.lastBackTap = 0;
            return;
        }
        fighter.lastBackTap = now;
    }
}

// Game Loop
let animationId = null;

// Debug key display
// function updateKeyDisplay() {
//     const pressed = Object.keys(keys).filter(k => keys[k]);
//     ctx.fillStyle = 'rgba(0,0,0,0.7)';
//     ctx.fillRect(10, 500, 300, 80);
//     ctx.fillStyle = 'yellow';
//     ctx.font = '16px Arial';
//     ctx.fillText('Keys pressed: ' + pressed.join(', '), 20, 525);
//     if (player1) {
//         ctx.fillText('P1 attacking: ' + player1.isAttacking, 20, 550);
//         ctx.fillText('P1 blocking: ' + player1.isBlocking, 20, 570);
//     }
// }

let lastFrameTimestamp = performance.now();
let simulationAccumulatorMs = 0;
const FIXED_STEP_MS = 1000 / 60;
let lastPingSentAtMs = 0;

function gameLoop(timestamp = performance.now()) {
    const frameMs = clamp(timestamp - lastFrameTimestamp, 0.5, 100);
    lastFrameTimestamp = timestamp;

    if (onlineMatchBootstrapFrames > 0) {
        onlineMatchBootstrapFrames--;
    }

    collectFrameTelemetry(frameMs);

    if (typeof networkSocket !== 'undefined' && networkSocket && networkSocket.connected && gameMode === 'multiplayer') {
        if (timestamp - lastPingSentAtMs >= 2000) {
            lastPingSentAtMs = timestamp;
            networkSocket.emit('pingCheck', performance.now());
        }
    }

    if (!isBalanceSimulationRunning) {
        simulationAccumulatorMs = Math.min(simulationAccumulatorMs + frameMs, FIXED_STEP_MS * 4);
        while (simulationAccumulatorMs >= FIXED_STEP_MS) {
            updateGameState(FIXED_STEP_MS, timestamp);
            simulationAccumulatorMs -= FIXED_STEP_MS;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        renderGameState();
    }
    animationId = requestAnimationFrame(gameLoop);
}

function updateGameState(frameMs, timestamp) {
    if (!player1 || !player2) {
        return;
    }

    updateHitEffects();
    updateDamageNumbers();
    updateMapEvent(frameMs, timestamp);

    if (!roundOver && !gamePaused) {
        if (gameFrameFx.hitstopFrames > 0) {
            gameFrameFx.hitstopFrames--;
        } else {
            updateCpuAI();
            player1.update();
            player2.update();
            applyGibsonGravityField(player1, player2);
            applyGibsonGravityField(player2, player1);
            if (gameMode === 'training') {
                player2.facingRight = false;
                if (player2.health < player2.maxHealth) {
                    player2.health = player2.maxHealth;
                    const p2HealthBar = document.getElementById('player2-health');
                    if (p2HealthBar) {
                        p2HealthBar.style.width = '100%';
                    }
                }
                if (gameSettings.training.infiniteUltimate) {
                    player1.ultimate = player1.maxUltimate;
                    player1.gainUltimate(0);
                }
            }
            updateProjectiles();
            updateUltimateHazards();
            checkCollisions();
            checkProjectileCollisions();

            // Cheat mode: help player win easily by draining opponent HP quickly.
            if (cheatModeEnabled && gameMode !== 'training' && gameMode !== 'multiplayer') {
                const drainPerFrame = 0.6;
                if (player2.health > 0) {
                    const drained = Math.min(player2.health, drainPerFrame);
                    player2.health = Math.max(0, player2.health - drained);
                    recordDamage(true, drained);
                    recordDamageTaken(false, drained);
                    const bar = document.getElementById('player2-health');
                    if (bar) {
                        bar.style.width = Math.max(0, (player2.health / player2.maxHealth) * 100) + '%';
                    }
                }
            }

            evaluateRoundEnd();

            if (gameMode === 'multiplayer' && networkSocket) {
                const myPlayer = onlinePlayerNumber === 2 ? player2 : player1;
                sendMultiplayerStateSnapshot(myPlayer, { includeFullSync: isOnlineHost });
            }
        }
    }

    if (gameFrameFx.shakeFrames > 0) {
        gameFrameFx.shakeFrames--;
        gameFrameFx.shakeMagnitude = lerp(gameFrameFx.shakeMagnitude, 0, 0.2);
    } else {
        gameFrameFx.shakeMagnitude = 0;
    }
}

function renderGameState() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const shakeMultiplier = gameSettings.performanceMode ? 0.5 : 1;
    const shakeOffsetX = gameFrameFx.shakeFrames > 0 ? (Math.random() - 0.5) * gameFrameFx.shakeMagnitude * 2 * shakeMultiplier : 0;
    const shakeOffsetY = gameFrameFx.shakeFrames > 0 ? (Math.random() - 0.5) * gameFrameFx.shakeMagnitude * 1.2 * shakeMultiplier : 0;

    ctx.save();
    if (shakeOffsetX || shakeOffsetY) {
        ctx.translate(shakeOffsetX, shakeOffsetY);
    }

    drawBackground();
    if (typeof beta2VisualsEnabled !== 'undefined' && beta2VisualsEnabled) {
        drawBeta2StageAtmosphere();
    }
    drawMapEventUnderlay();

    if (player1 && player2) {
        player1.draw();
        player2.draw();
        drawPassiveOverlays();
        drawProjectiles();
        drawUltimateHazards();
        drawHitEffects();
        drawDamageNumbers();
        // updateKeyDisplay(); // Debug display
    }

    drawMapEventOverlay();

    ctx.restore();
}

function updateProjectiles() {
    for (let i = projectiles.length - 1; i >= 0; i--) {
        projectiles[i].update();
        if (!projectiles[i].active) {
            projectiles.splice(i, 1);
        }
    }
}

function drawProjectiles() {
    projectiles.forEach(projectile => {
        if (typeof projectile.x === 'number' && typeof projectile.y === 'number') {
            const isP1 = projectile.owner?.controls?.isPlayer1;
            const ringColor = isP1 ? '#00f0ff' : '#ff2a85';
            const pulse = 1 + Math.sin(performance.now() * 0.018) * 0.16;
            const radius = Math.max(18, (projectile.radius || 22)) * pulse;
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.shadowColor = ringColor;
            ctx.shadowBlur = 18;
            ctx.strokeStyle = ringColor;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.arc(projectile.x, projectile.y, radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
        projectile.draw();
    });
}

function updateHitEffects() {
    for (let i = hitEffects.length - 1; i >= 0; i--) {
        hitEffects[i].update();
        if (hitEffects[i].isFinished()) {
            hitEffects.splice(i, 1);
        }
    }
}

function drawHitEffects() {
    hitEffects.forEach(effect => {
        effect.draw();
    });
}

function updateDamageNumbers() {
    for (let i = damageNumbers.length - 1; i >= 0; i--) {
        damageNumbers[i].update();
        if (damageNumbers[i].isFinished()) {
            damageNumbers.splice(i, 1);
        }
    }
}

function drawDamageNumbers() {
    damageNumbers.forEach(entry => {
        entry.draw();
    });
}

function activateMapEvent(level) {
    if (!player1 || !player2) return;

    clearActiveMapEvent();
    mapEventState.active = true;
    mapEventState.level = level;

    const bg = gameSettings.background;
    if (bg === 'peak') {
        mapEventState.kind = 'peakWind';
        mapEventState.durationMs = 10000;
        mapEventState.remainingMs = 10000;
        mapEventState.windDirection = Math.random() < 0.5 ? -1 : 1;
        mapEventState.windSpeedPerFrame = [0.08, 0.14, 0.22][Math.max(0, Math.min(2, level - 1))];
        return;
    }

    if (bg === 'sundial') {
        mapEventState.kind = 'sundialBird';
        mapEventState.durationMs = 10000;
        mapEventState.remainingMs = 10000;
        mapEventState.sundialDamage = [1.4, 2.2, 3.0][Math.max(0, Math.min(2, level - 1))];
        mapEventState.sundialTickMs = [380, 320, 260][Math.max(0, Math.min(2, level - 1))];
        mapEventState.sundialNextTickP1 = 0;
        mapEventState.sundialNextTickP2 = 0;
        return;
    }

    if (bg === 'LSK') {
        mapEventState.kind = 'lskDarkness';
        mapEventState.durationMs = 5000;
        mapEventState.remainingMs = 5000;
        mapEventState.darknessMaxAlpha = 1;
        mapEventState.darknessHoldMs = [1200, 2200, 3200][Math.max(0, Math.min(2, level - 1))];
        mapEventState.darknessFadeMs = 500;
        return;
    }

    if (bg === 'shawNight') {
        mapEventState.kind = 'shawStars';
        mapEventState.durationMs = 10000;
        mapEventState.remainingMs = 10000;
        mapEventState.starTargetCount = [6, 10, 14][Math.max(0, Math.min(2, level - 1))];
        mapEventState.starSpawnIntervalMs = [380, 260, 180][Math.max(0, Math.min(2, level - 1))];
        mapEventState.starFallSpeed = [5.4, 6.3, 7.4][Math.max(0, Math.min(2, level - 1))];
        mapEventState.stars = [];
        mapEventState.starSpawnMs = 0;
        return;
    }

    clearActiveMapEvent();
}

function maybeTriggerMapEventByTimer(currentTime) {
    if (gameMode === 'training' || !gameRunning || roundOver || gamePaused) return;

    const level = MAP_EVENT_TRIGGER_TO_LEVEL[currentTime];
    if (!level) return;
    if (mapEventState.triggered[currentTime]) return;

    mapEventState.triggered[currentTime] = true;
    activateMapEvent(level);
}

function spawnShawStar() {
    const drift = (Math.random() * 2 - 1) * 0.9;
    mapEventState.stars.push({
        x: 20 + Math.random() * (canvas.width - 40),
        y: -25 - Math.random() * 40,
        vx: drift,
        vy: mapEventState.starFallSpeed + Math.random() * 1.2,
        radius: 8 + Math.random() * 4,
        hit: false
    });
}

function applySundialBirdDamageToTarget(target, nowMs, bird) {
    if (!target || target.health <= 0) return;
    if (!circleIntersectsRect(bird.x, bird.y, bird.radius, target.getHurtbox())) return;

    const key = target.controls.isPlayer1 ? 'sundialNextTickP1' : 'sundialNextTickP2';
    if (nowMs < mapEventState[key]) return;

    mapEventState[key] = nowMs + mapEventState.sundialTickMs;
    const attacker = target.controls.isPlayer1 ? player2 : player1;
    const outcome = target.takeDamage(mapEventState.sundialDamage, !target.controls.isPlayer1, 'ultimate', {
        x: bird.x,
        y: bird.y,
        hitStunFrames: 0,
        knockbackX: 0,
        launchY: 0,
        invulnerableOnHit: 0,
        noCombo: true,
        noHitReaction: true,
        unblockable: true
    });

    triggerCombatFeedback(outcome, attacker, target, 'ultimate', {
        suppressHitVfx: true,
        suppressAudio: true,
        suppressFrameFx: true
    });
}

function updateMapEvent(frameMs, nowMs) {
    if (!mapEventState.active || roundOver || gamePaused) return;
    if (gameMode === 'training') {
        clearActiveMapEvent();
        return;
    }

    mapEventState.remainingMs -= frameMs;
    if (mapEventState.remainingMs <= 0) {
        clearActiveMapEvent();
        return;
    }

    if (mapEventState.kind === 'peakWind') {
        const push = mapEventState.windSpeedPerFrame * (frameMs / 16.6667) * mapEventState.windDirection;
        mapEventState.windVisualPhase += Math.abs(push) * 4;
        for (const fighter of [player1, player2]) {
            if (!fighter || fighter.health <= 0) continue;
            fighter.velocityX = clamp(fighter.velocityX + push, -14, 14);
        }
        return;
    }

    if (mapEventState.kind === 'sundialBird') {
        const bird = getSundialBirdArea();
        applySundialBirdDamageToTarget(player1, nowMs, bird);
        applySundialBirdDamageToTarget(player2, nowMs, bird);
        return;
    }

    if (mapEventState.kind === 'shawStars') {
        mapEventState.starSpawnMs += frameMs;
        while (mapEventState.stars.length < mapEventState.starTargetCount && mapEventState.starSpawnMs >= mapEventState.starSpawnIntervalMs) {
            mapEventState.starSpawnMs -= mapEventState.starSpawnIntervalMs;
            spawnShawStar();
        }

        const speedScale = frameMs / 16.6667;
        for (let i = mapEventState.stars.length - 1; i >= 0; i--) {
            const star = mapEventState.stars[i];
            star.x += star.vx * speedScale;
            star.y += star.vy * speedScale;

            if (!star.hit && player1 && player1.health > 0 && circleIntersectsRect(star.x, star.y, star.radius, player1.getHurtbox())) {
                player1.knockDown();
                pushCapped(hitEffects, new HitEffect(star.x, star.y), MAX_HIT_EFFECTS);
                star.hit = true;
            }

            if (!star.hit && player2 && player2.health > 0 && circleIntersectsRect(star.x, star.y, star.radius, player2.getHurtbox())) {
                player2.knockDown();
                pushCapped(hitEffects, new HitEffect(star.x, star.y), MAX_HIT_EFFECTS);
                star.hit = true;
            }

            if (star.hit || star.y > canvas.height + 40 || star.x < -40 || star.x > canvas.width + 40) {
                mapEventState.stars.splice(i, 1);
            }
        }
    }
}

function drawMapEventUnderlay() {
    if (!mapEventState.active) return;

    if (mapEventState.kind === 'peakWind') {
        const dir = mapEventState.windDirection;
        const lines = Math.max(4, Math.round((18 + mapEventState.level * 6) * 0.12));
        const segLen = 72 + mapEventState.level * 8;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < lines; i++) {
            const y = (i + 1) * (canvas.height / (lines + 1));
            const phase = (mapEventState.windVisualPhase * 9 + i * 70) % (canvas.width + 120);
            const x = dir > 0 ? phase - 60 : (canvas.width - phase + 60);
            const alpha = 0.45 + (i % 3) * 0.12;
            ctx.strokeStyle = `rgba(235, 250, 255, ${alpha})`;
            ctx.lineWidth = 4 + (i % 4) * 0.8;
            ctx.shadowBlur = 8;
            ctx.shadowColor = 'rgba(255, 255, 255, 0.65)';
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + dir * segLen * 0.6, y + 3);
            ctx.lineTo(x + dir * segLen, y);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x + dir * segLen, y);
            ctx.lineTo(x + dir * (segLen - 12), y - 6);
            ctx.lineTo(x + dir * (segLen - 12), y + 6);
            ctx.closePath();
            ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
            ctx.fill();
        }
        ctx.restore();
        return;
    }

    if (mapEventState.kind === 'sundialBird') {
        const bird = getSundialBirdArea();
        const pulse = 0.92 + Math.sin(performance.now() * 0.012) * 0.08;
        const outer = bird.radius * (1.2 + 0.12 * mapEventState.level) * pulse;

        const g = ctx.createRadialGradient(bird.x, bird.y, bird.radius * 0.15, bird.x, bird.y, outer);
        g.addColorStop(0, 'rgba(255, 95, 95, 0.45)');
        g.addColorStop(1, 'rgba(255, 40, 40, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bird.x, bird.y, outer, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 120, 120, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bird.x, bird.y, bird.radius, 0, Math.PI * 2);
        ctx.stroke();
    }
}

function drawMapEventOverlay() {
    if (!mapEventState.active) return;

    if (mapEventState.kind === 'shawStars') {
        for (const star of mapEventState.stars) {
            const tailX = star.x - star.vx * 7;
            const tailY = star.y - star.vy * 2.5;

            ctx.strokeStyle = 'rgba(220, 240, 255, 0.75)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(star.x, star.y);
            ctx.stroke();

            ctx.fillStyle = 'rgba(255, 250, 210, 0.95)';
            ctx.beginPath();
            ctx.arc(star.x, star.y, star.radius * 0.55, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    if (mapEventState.kind === 'lskDarkness') {
        const totalMs = Math.max(1, mapEventState.durationMs);
        const elapsedMs = totalMs - mapEventState.remainingMs;
        const fadeMs = Math.max(240, mapEventState.darknessFadeMs || 500);
        const holdMs = Math.max(0, Math.min(mapEventState.darknessHoldMs || 0, totalMs - fadeMs * 2));
        const holdStartMs = fadeMs;
        const holdEndMs = holdStartMs + holdMs;
        let alpha = 1;
        if (elapsedMs < holdStartMs) {
            alpha = elapsedMs / fadeMs;
        } else if (elapsedMs > holdEndMs) {
            alpha = (totalMs - elapsedMs) / fadeMs;
        }
        alpha = clamp(alpha * mapEventState.darknessMaxAlpha, 0, 1);
        ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
}

function circleIntersectsRect(circleX, circleY, radius, rect) {
    const nearestX = clamp(circleX, rect.x, rect.x + rect.width);
    const nearestY = clamp(circleY, rect.y, rect.y + rect.height);
    const dx = circleX - nearestX;
    const dy = circleY - nearestY;
    return (dx * dx + dy * dy) <= radius * radius;
}

function getHazardTarget(ownerIsPlayer1) {
    return ownerIsPlayer1 ? player2 : player1;
}

function triggerUltimateHazardHit(hazard, target, attackType = 'ultimate', options = {}) {
    const attacker = hazard.ownerIsPlayer1 ? player1 : player2;
    if (!attacker || !target) return;

    const direction = hazard.ownerIsPlayer1 ? 1 : -1;
    const hitX = hazard.x ?? (hazard.startX + direction * (hazard.length ?? 80) * 0.5);
    const hitY = hazard.y ?? hazard.centerY ?? (target.y - target.bodyHeight);

    const outcome = target.takeDamage(hazard.damage ?? 10, hazard.ownerIsPlayer1, attackType, {
        x: hitX,
        y: hitY,
        hitStunFrames: 18,
        knockbackX: direction * 9,
        launchY: -5,
        invulnerableOnHit: 8,
        unblockable: !!hazard.unblockable,
        forceGuardBreak: !!hazard.forceGuardBreak,
        breakGuardOnBlock: !!hazard.breakGuardOnBlock
    });

    triggerCombatFeedback(outcome, attacker, target, attackType, options);
    if (attacker === player1 && target === player2) {
        recordTrainingHit(outcome);
    }
}

function updateUltimateHazards() {
    for (let i = ultimateHazards.length - 1; i >= 0; i--) {
        const hazard = ultimateHazards[i];
        const target = getHazardTarget(hazard.ownerIsPlayer1);

        if (!target) {
            ultimateHazards.splice(i, 1);
            continue;
        }

        if (hazard.delayFrames > 0) {
            hazard.delayFrames--;
            continue;
        }

        hazard.activeFrames--;

        if (hazard.kind === 'deathRay') {
            hazard.tickCooldown--;
            const rayStartX = hazard.startX;
            const rayY = hazard.centerY - hazard.width * 0.5;
            const rayWidth = hazard.direction > 0 ? hazard.length : -hazard.length;
            const rayRect = {
                x: hazard.direction > 0 ? rayStartX : rayStartX - hazard.length,
                y: rayY,
                width: Math.abs(rayWidth),
                height: hazard.width
            };

            if (hazard.remainingHits > 0 && hazard.tickCooldown <= 0 && rectanglesOverlap(rayRect, target.getHurtbox())) {
                triggerUltimateHazardHit(hazard, target, 'ultimate');
                hazard.remainingHits--;
                hazard.tickCooldown = hazard.tickIntervalFrames;
            }

            if (hazard.remainingHits <= 0 || hazard.activeFrames <= 0) {
                ultimateHazards.splice(i, 1);
            }
            continue;
        }

        if (hazard.kind === 'aura' || hazard.kind === 'windDomain' || hazard.kind === 'poisonSwamp') {
            const attacker = hazard.ownerIsPlayer1 ? player1 : player2;
            if (hazard.followOwner && attacker) {
                hazard.x = attacker.x;
                hazard.y = attacker.y - attacker.bodyHeight * 0.6;
            }

            const suppressUltimateFeedback = hazard.effectVariant === 'wind-domain';

            if (hazard.pullStrength > 0) {
                const pullRadius = hazard.pullRadius ?? hazard.radius;
                const targetCenterY = target.y - (target.headRadius * 2 + target.bodyHeight + target.legLength) / 2;
                const dx = hazard.x - target.x;
                const dy = hazard.y - targetCenterY;
                const distance = Math.sqrt(dx * dx + dy * dy) || 1;
                if (distance < pullRadius) {
                    const pullFalloff = clamp((pullRadius - distance) / pullRadius, 0.15, 1);
                    const pullAmount = Math.max(0.12, hazard.pullStrength * (0.55 + pullFalloff * 1.35));
                    target.velocityX += (dx / distance) * pullAmount;
                    target.velocityY += (dy / distance) * (pullAmount * 0.2);
                }
            }

            hazard.tickCooldown = (hazard.tickCooldown ?? 0) - 1;
            if (hazard.tickCooldown <= 0) {
                if (circleIntersectsRect(hazard.x, hazard.y, hazard.radius, target.getHurtbox())) {
                    const outcome = target.takeDamage(hazard.damage ?? 1, hazard.ownerIsPlayer1, 'ultimate', {
                        x: hazard.x,
                        y: hazard.y,
                        hitStunFrames: 0,
                        knockbackX: 0,
                        launchY: 0,
                        invulnerableOnHit: 0,
                        noCombo: true,
                        noHitReaction: true,
                        unblockable: !!hazard.unblockable,
                        forceGuardBreak: !!hazard.forceGuardBreak,
                        breakGuardOnBlock: !!hazard.breakGuardOnBlock
                    });

                    triggerCombatFeedback(outcome, attacker, target, 'ultimate', suppressUltimateFeedback ? {
                        suppressHitVfx: true,
                        suppressAudio: true,
                        suppressFrameFx: true
                    } : {});
                    if (attacker === player1 && target === player2) {
                        recordTrainingHit(outcome);
                    }
                    if (outcome && outcome.result !== 'ignored') {
                        // Ultimate damage should not refill ultimate.
                    }

                    if (hazard.applySlowPercent && hazard.applySlowFrames) {
                        target.addMoveSlow(hazard.applySlowPercent, hazard.applySlowFrames, 3);
                    }
                }
                hazard.tickCooldown = hazard.tickIntervalFrames ?? 6;
            }

            if (hazard.activeFrames <= 0) {
                ultimateHazards.splice(i, 1);
            }
            continue;
        }

        if (hazard.kind === 'phantomClone') {
            const attacker = hazard.ownerIsPlayer1 ? player1 : player2;
            hazard.x += (hazard.direction ?? 1) * (hazard.speed ?? 18);

            if (!hazard.didContact && circleIntersectsRect(hazard.x, hazard.y, hazard.radius ?? 54, target.getHurtbox())) {
                const outcome = target.takeDamage(hazard.damage ?? 14, hazard.ownerIsPlayer1, 'ultimate', {
                    x: hazard.x,
                    y: hazard.y,
                    hitStunFrames: 12,
                    knockbackX: (hazard.direction ?? 1) * 12,
                    launchY: -6,
                    invulnerableOnHit: 10
                });
                triggerCombatFeedback(outcome, attacker, target, 'ultimate');
                if (attacker === player1 && target === player2) {
                    recordTrainingHit(outcome);
                }
                hazard.didContact = true;
                attacker?.primePhantomMimic?.(hazard.mimicBonusDamage ?? 8, 140);
            }

            if (hazard.activeFrames <= 0) {
                if (!hazard.didContact && (hazard.missDamage ?? 0) > 0 && circleIntersectsRect(hazard.x, hazard.y, hazard.radius ?? 54, target.getHurtbox())) {
                    const missOutcome = target.takeDamage(hazard.missDamage ?? 4, hazard.ownerIsPlayer1, 'ultimate', {
                        x: hazard.x,
                        y: hazard.y,
                        hitStunFrames: 0,
                        knockbackX: 0,
                        launchY: 0,
                        invulnerableOnHit: 0,
                        unblockable: true
                    });
                    triggerCombatFeedback(missOutcome, attacker, target, 'ultimate');
                    if (attacker === player1 && target === player2) {
                        recordTrainingHit(missOutcome);
                    }
                }
                ultimateHazards.splice(i, 1);
            }
            continue;
        }

        if ((hazard.kind === 'starfall' || hazard.kind === 'explosionWave') && !hazard.hitConsumed) {
            if (circleIntersectsRect(hazard.x, hazard.y, hazard.radius, target.getHurtbox())) {
                triggerUltimateHazardHit(hazard, target, 'ultimate');
            }
            hazard.hitConsumed = true;
            pushCapped(hitEffects, new UltimateEffect(hazard.x, hazard.y, hazard.effectVariant), MAX_HIT_EFFECTS);
        }

        if (hazard.activeFrames <= 0) {
            ultimateHazards.splice(i, 1);
        }
    }
}

function applyGibsonGravityField(owner, target) {
    if (!owner || !target) return;
    if (owner.getCharacterAssetKey?.() !== 'gibson') return;
    if (owner.gravityFieldRadius <= 0 || owner.gravityFieldDamage <= 0) return;
    if (!target.canBeHitByAttack('ultimate')) return;

    owner.gravityFieldTickCounter = (owner.gravityFieldTickCounter || 0) + 1;
    const tickFrames = Math.max(1, owner.gravityFieldTickFrames || 18);
    const fieldX = owner.x;
    const fieldY = owner.y - owner.bodyHeight - owner.headRadius * 0.2;
    const targetCenterY = target.y - (target.headRadius * 2 + target.bodyHeight + target.legLength) / 2;
    const dx = target.x - fieldX;
    const dy = targetCenterY - fieldY;
    const distance = Math.sqrt(dx * dx + dy * dy) || 1;

    if (distance <= owner.gravityFieldRadius && owner.gravityFieldTickCounter % tickFrames === 0) {
        const outcome = target.takeDamage(owner.gravityFieldDamage, owner.controls.isPlayer1, 'ultimate', {
            x: fieldX,
            y: fieldY,
            hitStunFrames: 0,
            knockbackX: 0,
            launchY: 0,
            invulnerableOnHit: 0,
            noCombo: true,
            noHitReaction: true
        });
        triggerCombatFeedback(outcome, owner, target, 'ultimate', {
            suppressHitVfx: true,
            suppressAudio: true,
            suppressFrameFx: true
        });
    }
}

function drawUltimateHazards() {
    for (const hazard of ultimateHazards) {
        if (hazard.delayFrames > 0) {
            if (hazard.kind === 'starfall') {
                const telegraphAlpha = Math.min(0.8, 0.2 + (1 - (hazard.delayFrames / 16)) * 0.5);
                // Prefer SVG telegraph if loaded.
                const telegraphSize = Math.max(40, (hazard.radius ?? 54) * 1.3);
                if (drawEffectSprite('starfall_telegraph', hazard.x, hazard.y, telegraphSize, { alpha: telegraphAlpha, composite: 'lighter' })) {
                    continue;
                }
                ctx.strokeStyle = `rgba(255, 240, 120, ${telegraphAlpha})`;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(hazard.x, hazard.y, Math.max(14, hazard.radius * 0.5), 0, Math.PI * 2);
                ctx.stroke();
            }
            continue;
        }

        const lifeRatio = Math.max(0, hazard.activeFrames / 30);
        if (hazard.kind === 'deathRay') {
            const beamX = hazard.direction > 0 ? hazard.startX : hazard.startX - hazard.length;
            const beamY = hazard.centerY - hazard.width * 0.5;
            const gradient = ctx.createLinearGradient(beamX, beamY, beamX + hazard.length * hazard.direction, beamY);
            gradient.addColorStop(0, `rgba(120, 225, 255, ${0.6 * lifeRatio})`);
            gradient.addColorStop(1, `rgba(40, 110, 255, ${0.78 * lifeRatio})`);
            ctx.fillStyle = gradient;
            ctx.fillRect(beamX, beamY, hazard.length, hazard.width);
            continue;
        }

        if (hazard.kind === 'aura' || hazard.kind === 'windDomain' || hazard.kind === 'poisonSwamp') {
            if (hazard.effectVariant === 'wind-domain') {
                const coreRadius = Math.max(30, hazard.radius * 0.5);
                const outerRadius = Math.max(coreRadius + 18, hazard.radius * 0.95);
                const innerRadius = coreRadius * 0.72;
                ctx.save();
                ctx.globalCompositeOperation = 'lighter';
                ctx.fillStyle = `rgba(255, 255, 255, ${0.16 + 0.16 * lifeRatio})`;
                ctx.beginPath();
                ctx.arc(hazard.x, hazard.y, outerRadius, 0, Math.PI * 2);
                ctx.fill();

                ctx.strokeStyle = `rgba(255, 255, 255, ${0.58 + 0.22 * lifeRatio})`;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(hazard.x, hazard.y, coreRadius, 0, Math.PI * 2);
                ctx.stroke();

                ctx.strokeStyle = `rgba(255, 255, 255, ${0.22 + 0.14 * lifeRatio})`;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.arc(hazard.x, hazard.y, innerRadius, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
                continue;
            }

            const key = hazard.kind === 'poisonSwamp' ? 'poison_swamp' : (hazard.kind === 'windDomain' ? 'wind_domain' : null);
            const auraSize = Math.max(60, (hazard.radius ?? 120) * 2.05);
            if (key && drawEffectSprite(key, hazard.x, hazard.y, auraSize, { alpha: clamp(0.35 + 0.45 * lifeRatio, 0, 1), composite: 'lighter' })) {
                continue;
            }
            const inner = hazard.kind === 'poisonSwamp' ? '150, 255, 120' : '160, 220, 255';
            const outer = hazard.kind === 'poisonSwamp' ? '40, 170, 80' : '80, 160, 255';
            const gradient = ctx.createRadialGradient(hazard.x, hazard.y, 2, hazard.x, hazard.y, hazard.radius);
            gradient.addColorStop(0, `rgba(${inner}, ${0.25 + 0.25 * lifeRatio})`);
            gradient.addColorStop(1, `rgba(${outer}, 0)`);
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.arc(hazard.x, hazard.y, hazard.radius, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = hazard.kind === 'poisonSwamp'
                ? `rgba(120, 255, 160, ${0.55 * lifeRatio})`
                : `rgba(200, 245, 255, ${0.55 * lifeRatio})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(hazard.x, hazard.y, hazard.radius * 0.75, 0, Math.PI * 2);
            ctx.stroke();
            continue;
        }

        if (hazard.kind === 'phantomClone') {
            const r = hazard.radius ?? 54;
            const cloneSize = Math.max(50, r * 1.8);
            if (drawEffectSprite('phantom_clone', hazard.x, hazard.y, cloneSize, { alpha: clamp(0.35 + 0.45 * lifeRatio, 0, 1), composite: 'lighter' })) {
                continue;
            }
            ctx.fillStyle = `rgba(235, 235, 255, ${0.16 + 0.22 * lifeRatio})`;
            ctx.beginPath();
            ctx.arc(hazard.x, hazard.y, r * 0.6, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = `rgba(170, 170, 255, ${0.45 * lifeRatio})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(hazard.x, hazard.y, r * 0.75, 0, Math.PI * 2);
            ctx.stroke();
            continue;
        }

        // Prefer SVG for explosion-like hazards.
        if (hazard.kind === 'explosionWave') {
            const size = Math.max(70, (hazard.radius ?? 86) * 2.0);
            if (drawEffectSprite('explosion_wave', hazard.x, hazard.y, size, { alpha: clamp(0.4 + 0.5 * lifeRatio, 0, 1), composite: 'lighter' })) {
                continue;
            }
        }

        if (hazard.kind === 'starfall') {
            const size = Math.max(70, (hazard.radius ?? 54) * 1.9);
            if (drawEffectSprite('explosion_wave', hazard.x, hazard.y, size, { alpha: clamp(0.45 + 0.45 * lifeRatio, 0, 1), composite: 'lighter' })) {
                continue;
            }
        }

        const gradient = ctx.createRadialGradient(hazard.x, hazard.y, 2, hazard.x, hazard.y, hazard.radius);
        const inner = hazard.kind === 'starfall' ? '255, 250, 170' : '255, 190, 120';
        const outer = hazard.kind === 'starfall' ? '255, 170, 80' : '255, 80, 50';
        gradient.addColorStop(0, `rgba(${inner}, ${0.8 * lifeRatio})`);
        gradient.addColorStop(1, `rgba(${outer}, 0)`);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(hazard.x, hazard.y, hazard.radius, 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawPassiveOverlays() {
    const fighters = [player1, player2];
    for (const fighter of fighters) {
        if (!fighter) continue;

        if (fighter.getCharacterAssetKey?.() === 'gibson' && fighter.gravityFieldRadius > 0) {
            const x = fighter.x;
            const y = fighter.y - fighter.bodyHeight - fighter.headRadius * 0.2;
            const radius = fighter.gravityFieldRadius;
            const pulse = 0.8 + Math.sin(Date.now() * 0.012) * 0.08;
            const gradient = ctx.createRadialGradient(x, y, radius * 0.15, x, y, radius);
            gradient.addColorStop(0, 'rgba(120, 255, 160, 0.18)');
            gradient.addColorStop(1, 'rgba(30, 160, 70, 0)');
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.arc(x, y, radius * pulse, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = 'rgba(92, 255, 130, 0.78)';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.arc(x, y, radius * (0.95 + Math.sin(Date.now() * 0.01) * 0.04), 0, Math.PI * 2);
            ctx.stroke();
        }

        if (fighter.infiniteShieldFrames > 0) {
            const overlayX = fighter.x;
            const overlayY = fighter.y - fighter.bodyHeight - fighter.headRadius * 0.8;
            const size = fighter.headRadius * 4.2;
            drawEffectSprite('shield_buff', overlayX, overlayY, size, { alpha: 0.5, composite: 'lighter' });
        }
    }
}

function checkProjectileCollisions() {
    for (let i = projectiles.length - 1; i >= 0; i--) {
        const projectile = projectiles[i];
        const attacker = projectile.ownerIsPlayer1 ? player1 : player2;
        
        // Check collision with player1
        if (projectile.checkCollision(player1)) {
            const outcome = player1.takeDamage(projectile.damage, projectile.ownerIsPlayer1, 'projectile', {
                x: projectile.x,
                y: projectile.y,
                hitStunFrames: 15,
                knockbackX: projectile.ownerIsPlayer1 ? 8 : -8,
                launchY: -3,
                invulnerableOnHit: 8
            });
            triggerCombatFeedback(outcome, attacker, player1, 'projectile');
            if (projectile.isMissile && window.SpriteEffect) {
                pushCapped(hitEffects, new window.SpriteEffect(projectile.x, projectile.y, 'missile_explosion', { baseSize: 140, maxFrames: 26, grow: 5.2, alpha: 0.85 }), MAX_HIT_EFFECTS);
            }
            if (outcome && outcome.result !== 'ignored') {
                if (!projectile.noUltimateGain) {
                    attacker?.gainUltimate(18);
                }
            }
            projectiles.splice(i, 1);
            continue;
        }
        
        // Check collision with player2
        if (projectile.checkCollision(player2)) {
            const outcome = player2.takeDamage(projectile.damage, projectile.ownerIsPlayer1, 'projectile', {
                x: projectile.x,
                y: projectile.y,
                hitStunFrames: 15,
                knockbackX: projectile.ownerIsPlayer1 ? 8 : -8,
                launchY: -3,
                invulnerableOnHit: 8
            });
            triggerCombatFeedback(outcome, attacker, player2, 'projectile');
            if (projectile.isMissile && window.SpriteEffect) {
                pushCapped(hitEffects, new window.SpriteEffect(projectile.x, projectile.y, 'missile_explosion', { baseSize: 140, maxFrames: 26, grow: 5.2, alpha: 0.85 }), MAX_HIT_EFFECTS);
            }
            if (attacker === player1) {
                recordTrainingHit(outcome);
            }
            if (outcome && outcome.result !== 'ignored') {
                if (!projectile.noUltimateGain) {
                    attacker?.gainUltimate(18);
                }
            }
            projectiles.splice(i, 1);
        }
    }
}

function drawBackground() {
    const groundY = getGroundY();
    const lowFx = !!gameSettings.performanceMode;
    
    // Draw background image with lighter and blurry effect
    const bgImg = images.backgrounds[gameSettings.background];
    
    if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
        if (lowFx) {
            ctx.drawImage(bgImg, 0, 0, canvas.width, canvas.height);
        } else {
            ctx.save();
            ctx.filter = 'blur(3px) brightness(1.3)';
            ctx.drawImage(bgImg, 0, 0, canvas.width, canvas.height);
            ctx.filter = 'none';
            ctx.restore();

            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
    } else {
        // Fallback: simple gradient
        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#87CEEB');
        grad.addColorStop(0.7, '#DEB887');
        grad.addColorStop(1, '#8B7355');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Draw enhanced 3D ground platform
    const platformY = groundY;
    const platformHeight = 15;
    
    const topGrad = ctx.createLinearGradient(0, platformY - 5, 0, platformY + 5);
    topGrad.addColorStop(0, '#8B7355');
    topGrad.addColorStop(0.5, '#A0826D');
    topGrad.addColorStop(1, '#6B5344');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, platformY - 5, canvas.width, 10);
    
    // Platform front face (3D effect)
    const faceGrad = ctx.createLinearGradient(0, platformY + 5, 0, platformY + platformHeight);
    faceGrad.addColorStop(0, '#6B5344');
    faceGrad.addColorStop(1, '#4A3829');
    ctx.fillStyle = faceGrad;
    ctx.fillRect(0, platformY + 5, canvas.width, platformHeight);
    
    // Add stone texture lines
    if (!lowFx) {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
        ctx.lineWidth = 1;
        const stoneSpacing = 80;
        for (let i = stoneSpacing; i < canvas.width; i += stoneSpacing) {
            ctx.beginPath();
            ctx.moveTo(i, platformY - 5);
            ctx.lineTo(i, platformY + platformHeight);
            ctx.stroke();
        }
    }
    
    // Platform edge highlights
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, platformY - 5);
    ctx.lineTo(canvas.width, platformY - 5);
    ctx.stroke();
    
    // Platform shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, platformY + platformHeight);
    ctx.lineTo(canvas.width, platformY + platformHeight);
    ctx.stroke();
    
    // Center line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.moveTo(canvas.width / 2, 0);
    ctx.lineTo(canvas.width / 2, platformY - 5);
    ctx.stroke();
    ctx.setLineDash([]);
}

const CONTROL_LABELS = {
    forward: 'Forward',
    back: 'Back',
    up: 'Jump',
    down: 'Down',
    block: 'Block',
    punch: 'Punch',
    kick: 'Kick',
    throw: 'Throw',
    ultimate: 'Ultimate'
};

function normalizeControlKey(key) {
    if (key.length === 1) {
        return key.toLowerCase();
    }
    return key;
}

function formatKeyLabel(key) {
    return key
        .replace('Arrow', '')
        .replace('Numpad', 'Num')
        .replace('Control', 'Ctrl')
        .toUpperCase();
}

function showMenuScreen(screenId) {
    document.querySelectorAll('.menu-screen').forEach(screen => screen.classList.remove('active'));
    const target = document.getElementById(screenId);
    if (target) {
        target.classList.add('active');
        activeMenuScreen = screenId;
    }
}

function openMainMenu() {
    settingsOpenFromPause = false;
    clearCpuInputs();
    stopOnlineRoomAutoRefresh();
    showMenuScreen('main-menu-screen');
    setMainMenuTab('local');
    updateHomeAuthUI();
}

function startOnlineRoomAutoRefresh() {
    stopOnlineRoomAutoRefresh();
    onlineRoomRefreshTimer = setInterval(() => {
        if (activeMenuScreen !== 'multiplayer-screen') return;
        if (!networkSocket || !networkSocket.connected) return;
        networkSocket.emit('roomListRequest', { username: getSignedInUsername() || onlineMyName || null });
    }, 1500);
}

function stopOnlineRoomAutoRefresh() {
    if (!onlineRoomRefreshTimer) return;
    clearInterval(onlineRoomRefreshTimer);
    onlineRoomRefreshTimer = null;
}

function openOnePlayerSetup() {
    gameMode = 'cpu';
    gameSettings.mode = 'cpu';
    saveSettings();
    updateOnePlayerScreenModeUI();
    showMenuScreen('one-player-screen');
}

function openTrainingSetup() {
    gameMode = 'training';
    gameSettings.mode = 'training';
    saveSettings();
    updateOnePlayerScreenModeUI();
    showMenuScreen('one-player-screen');
}

function openTwoPlayerSetup() {
    gameMode = 'pvp';
    gameSettings.mode = 'pvp';
    saveSettings();
    showMenuScreen('two-player-screen');
}

function selectCpuDifficulty(level, event) {
    cpuDifficulty = level;
    gameSettings.cpuDifficulty = level;
    saveSettings();

    document.querySelectorAll('.difficulty-btn').forEach(button => {
        button.classList.remove('selected');
    });

    const target = event?.currentTarget;
    if (target) {
        target.classList.add('selected');
    }
}

function startCpuGame() {
    gameMode = 'cpu';
    gameSettings.mode = 'cpu';
    saveSettings();
    startGame();
}

function startTrainingGame() {
    gameMode = 'training';
    gameSettings.mode = 'training';
    saveSettings();
    startGame();
}

function startOnePlayerGame() {
    if (gameMode === 'training') {
        startTrainingGame();
        return;
    }
    startCpuGame();
}

function updateOnePlayerScreenModeUI() {
    const isTraining = gameMode === 'training';

    const title = document.getElementById('one-player-title');
    if (title) {
        title.textContent = isTraining ? 'TRAINING' : '1 PLAYER';
    }

    const subtitle = document.getElementById('one-player-subtitle');
    if (subtitle) {
        subtitle.textContent = isTraining
            ? 'Practice combos and damage with a target dummy'
            : 'Choose stage, fighters, and CPU difficulty';
    }

    const difficultySection = document.getElementById('one-player-difficulty-section');
    if (difficultySection) {
        difficultySection.style.display = isTraining ? 'none' : 'block';
    }

    const trainingSection = document.getElementById('training-options-section');
    if (trainingSection) {
        trainingSection.style.display = isTraining ? 'block' : 'none';
    }

    const opponentLabel = document.getElementById('one-player-opponent-label');
    if (opponentLabel) {
        opponentLabel.textContent = isTraining ? 'Dummy Target' : 'CPU';
    }

    const startButton = document.getElementById('one-player-start-btn');
    if (startButton) {
        startButton.textContent = isTraining ? 'START TRAINING' : 'START FIGHT';
    }

    const infiniteToggle = document.getElementById('training-infinite-ultimate-toggle');
    if (infiniteToggle) {
        infiniteToggle.checked = !!gameSettings.training.infiniteUltimate;
    }

    const statsToggle = document.getElementById('training-damage-stats-toggle');
    if (statsToggle) {
        statsToggle.checked = !!gameSettings.training.showDamageStats;
    }
}

function openNotImplementedMode(modeName) {
    const text = document.getElementById('not-implemented-text');
    text.textContent = `${modeName} is not implemented yet.`;
    showMenuScreen('not-implemented-screen');
}

function openMultiplayerSetup() {
    gameMode = 'multiplayer';
    gameSettings.mode = 'multiplayer';
    saveSettings();
    isOnlineHost = false;
    onlinePlayerNumber = 1;
    onlineMyName = getSignedInUsername();
    onlineOpponentName = null;

    if (!onlineMyName) {
        const status = document.getElementById('pair-status');
        if (status) {
            status.dataset.locked = '';
            status.textContent = 'Status: sign in required';
        }
        showMenuScreen('main-menu-screen');
        return;
    }
    showMenuScreen('multiplayer-screen');
    const statusText = document.getElementById('multiplayer-matchmaking-text');
    
    if (!window.io) {
        statusText.textContent = 'Socket.IO client unavailable. Rebuild and redeploy the site.';
        return;
    }

    if (networkSocket) {
        networkSocket.disconnect();
    }

    onlineRematchLocal = false;
    onlineRematchRemote = false;
    onlinePaused = false;
    onlineRoundSeq = 0;
    onlineMatchToken = null;
    
    statusText.textContent = `Connecting to matchmaking server as ${onlineMyName}...`;
    networkSocket = createOnlineSocket();

    networkSocket.on('pongCheck', (sentAtMs) => {
        const badge = document.getElementById('hud-ping-badge');
        if (!badge || typeof sentAtMs !== 'number') return;
        const rtt = Math.max(1, Math.round(performance.now() - sentAtMs));
        badge.style.display = 'inline-block';
        badge.textContent = `PING ${rtt}ms`;
        badge.classList.remove('ping-warn', 'ping-bad');
        if (rtt >= 160) {
            badge.classList.add('ping-bad');
        } else if (rtt >= 80) {
            badge.classList.add('ping-warn');
        }
    });

    networkSocket.on('connect_error', () => {
        const message = 'Online server unavailable. Check the Socket.IO server URL and deployment.';
        statusText.textContent = message;
        const homeStatus = document.getElementById('pair-status');
        if (homeStatus) homeStatus.textContent = `Status: ${message}`;
    });

    networkSocket.on('connect', () => {
        statusText.textContent = `Connected. Searching opponent for ${onlineMyName}...`;
        const homeStatus = document.getElementById('pair-status');
        if (homeStatus) homeStatus.textContent = 'Status: searching opponent...';
        networkSocket.emit('joinMatchmaking', { username: onlineMyName });
    });

    networkSocket.on('waiting', () => {
        if (statusText) statusText.textContent = 'Waiting in queue...';
        const homeStatus = document.getElementById('pair-status');
        if (homeStatus) homeStatus.textContent = 'Status: waiting in queue...';
    });

    networkSocket.on('role', (data) => {
        isOnlineHost = data.isPlayer1;
        onlinePlayerNumber = data.isPlayer1 ? 1 : 2;

        // If role arrives after UI is shown, refresh the local selection view.
        if (activeMenuScreen === 'multiplayer-character-screen') {
            applySavedMenuSelections();
            renderCharacterIntrosForCurrentSettings();
        }
    });

    networkSocket.on('matchFound', (data) => {
        if (data && typeof data === 'object') {
            onlineOpponentName = data.opponentName || onlineOpponentName;
            onlineMyName = data.myName || onlineMyName;
        }
        const homeStatus = document.getElementById('pair-status');
        if (homeStatus) homeStatus.textContent = onlineOpponentName ? `Status: matched with ${onlineOpponentName}` : 'Status: match found';
        // Show character selection screen
        showMenuScreen('multiplayer-character-screen');
        applySavedMenuSelections();
        const myCharacter = onlinePlayerNumber === 2 ? gameSettings.player2Character : gameSettings.player1Character;
        setCharacterPreview('p1-preview-mp', myCharacter);
        renderCharacterIntrosForCurrentSettings();
        const title = document.getElementById('multiplayer-char-title');
        if (title) title.textContent = "SELECT CHARACTER";
        const btn = document.getElementById('multiplayer-ready-btn');
        if (btn) {
            btn.disabled = false;
            btn.textContent = "READY";
            btn.style.opacity = "1.0";
        }
    });

    networkSocket.on('gameOverAction', (data) => {
        const type = data?.type;
        if (type === 'restart') {
            onlineRematchRemote = true;
            updateMultiplayerGameOverUI();
            maybeStartOnlineRematch();
        } else if (type === 'home') {
            onlineRematchLocal = false;
            onlineRematchRemote = false;
            alert('Opponent returned to home. Restart is not available.');
            backToMenu();
        }
    });

    networkSocket.on('pauseToggle', (data) => {
        // Opponent requested pause/resume.
        if (gameMode !== 'multiplayer') return;
        applyMultiplayerPauseState(!!data?.paused, { broadcast: false });
    });

    networkSocket.on('opponentReadyStatus', () => {
        // Just visual feedback if desired
    });

    networkSocket.on('gameStartWithCharacters', (data) => {
        if (data && data.p1Character && data.p2Character) {
            gameSettings.player1Character = data.p1Character;
            gameSettings.player2Character = data.p2Character;
            if (data.background) {
                gameSettings.background = data.background;
            }
            onlineRoundSeq = typeof data.roundSeq === 'number' ? data.roundSeq : onlineRoundSeq + 1;
            // Set player names from server data (multiplayer)
            if (data.p1Name) {
                if (onlinePlayerNumber === 1) {
                    onlineMyName = data.p1Name;
                    onlineOpponentName = data.p2Name;
                } else {
                    onlineMyName = data.p2Name;
                    onlineOpponentName = data.p1Name;
                }
            }
        } else {
            // Backward compatibility with older server payloads
            if (onlinePlayerNumber === 1) {
                gameSettings.player1Character = data.myCharacter;
                gameSettings.player2Character = data.opponentCharacter;
            } else {
                gameSettings.player1Character = data.opponentCharacter;
                gameSettings.player2Character = data.myCharacter;
            }
            onlineRoundSeq = typeof data.roundSeq === 'number' ? data.roundSeq : onlineRoundSeq + 1;
        }
        startGame();
    });

    networkSocket.on('opponentInput', (data) => {
        const { action, state } = data;
        const opponentEngineKeyRole = onlinePlayerNumber === 2 ? 'player1' : 'player2';
        const targetOpponent = onlinePlayerNumber === 2 ? player1 : player2;
        const engineKey = getMultiplayerEngineKey(opponentEngineKeyRole, action);
        
        if (engineKey) {
            keys[engineKey] = state;
            keys[engineKey.toLowerCase()] = state;
            
            if (state && gameRunning && !roundOver && !gamePaused && targetOpponent) {
                handleDashInput(targetOpponent, engineKey, performance.now());
            }
        }
    });

    // REMOVED: Old duplicate opponentState handler that was causing conflict with applyIncomingMultiplayerStateSnapshot.
    // All state sync is now unified through the new handler below.

    networkSocket.on('opponentDisconnected', () => {
        if (gameRunning) {
            alert('Opponent disconnected');
            backToMenu();
        }
    });

    // We will do a simple state sync in update loop instead
}

function confirmMultiplayerCharacter() {
    if (!networkSocket) return;
    const btn = document.getElementById('multiplayer-ready-btn');
    const title = document.getElementById('multiplayer-char-title');
    if (title) title.textContent = "WAITING FOR OPPONENT...";
    if (btn) {
        btn.disabled = true;
        btn.textContent = "WAITING...";
        btn.style.opacity = "0.5";
    }
    const myCharacter = onlinePlayerNumber === 2 ? gameSettings.player2Character : gameSettings.player1Character;
    networkSocket.emit('characterSelectReady', { character: myCharacter });
}

function cancelMultiplayerMatchmaking() {
    if (networkSocket) {
        networkSocket.disconnect();
        networkSocket = null;
    }
    onlineOpponentName = null;
    const homeStatus = document.getElementById('pair-status');
    if (homeStatus) {
        homeStatus.dataset.locked = '';
        homeStatus.textContent = getSignedInUsername() ? 'Status: idle' : 'Status: sign in required';
    }
    openMainMenu();
}

function updateRoomBrowserMessage(message) {
    onlineRoomBrowserMessage = message || '';
    const node = document.getElementById('room-browser-status');
    if (!node) return;
    if (onlineRoomBrowserMessage) {
        node.textContent = onlineRoomBrowserMessage;
        return;
    }
    const username = getSignedInUsername();
    node.textContent = username
        ? 'Browse rooms, quick join, or create a private room.'
        : 'Sign in to enter online rooms.';
}

function getSelectedOnlineRoom() {
    if (onlineCurrentRoom && onlineCurrentRoom.id) {
        return onlineCurrentRoom;
    }
    if (onlineSelectedRoomId) {
        return onlineRoomList.find(room => room.id === onlineSelectedRoomId) || null;
    }
    return onlineRoomList[0] || null;
}

function renderOnlineRoomBrowser() {
    const roomListNode = document.getElementById('room-list');
    const roomDetailNode = document.getElementById('room-detail');
    if (!roomListNode || !roomDetailNode) return;

    const roomsToRender = [...onlineRoomList];
    if (onlineCurrentRoom?.id) {
        const currentIndex = roomsToRender.findIndex(room => room.id === onlineCurrentRoom.id);
        if (currentIndex >= 0) {
            const [currentRoom] = roomsToRender.splice(currentIndex, 1);
            roomsToRender.unshift(currentRoom);
        } else {
            roomsToRender.unshift(onlineCurrentRoom);
        }
    }

    if (!roomsToRender.length) {
        roomListNode.innerHTML = '<div class="room-list-empty">No rooms yet. Create one or quick join.</div>';
    } else {
        roomListNode.innerHTML = roomsToRender.map(room => {
            const selected = room.id === onlineSelectedRoomId;
            const canJoin = room.status === 'waiting';
            const statusLabel = room.status === 'playing' ? 'playing' : (room.status === 'full' ? 'full' : 'waiting');
            const actionText = canJoin ? 'join room' : room.status;
            const lock = room.passwordProtected ? '<span class="room-lock">lock</span>' : '';
            return `
                <div class="room-item room-item-row ${selected ? 'selected' : ''}" onclick="selectOnlineRoom('${room.id}')">
                    <span class="room-row-cell room-row-id">${room.id}</span>
                    <span class="room-row-cell">${room.playerCount}/2 players</span>
                    <span class="room-row-cell room-status room-status-${room.status}">${statusLabel}</span>
                    <span class="room-row-cell">${lock}</span>
                    ${canJoin
                        ? `<button type="button" class="room-row-join" onclick="event.stopPropagation(); joinOnlineRoom('${room.id}')">${actionText}</button>`
                        : `<span class="room-row-action-disabled">${actionText}</span>`}
                </div>
            `;
        }).join('');
    }

    const room = getSelectedOnlineRoom();
    if (!room) {
        roomDetailNode.innerHTML = '<div class="room-detail-empty">Select a room to view its status.</div>';
        return;
    }

    const myName = getSignedInUsername() || onlineMyName || 'You';
    const myPlayer = room.players.find(player => player.username === myName) || room.players.find(player => player.id === (networkSocket?.id || '')) || null;
    const readyLabel = myPlayer?.ready ? 'UNREADY' : 'READY UP';
    const readyDisabled = room.status === 'playing' || !myPlayer;
    const readyButton = myPlayer ? `<button class="menu-secondary-btn" onclick="toggleOnlineRoomReady()" ${readyDisabled ? 'disabled' : ''}>${readyLabel}</button>` : '';
    const joinButton = room.status === 'waiting' && !myPlayer ? `<button class="menu-secondary-btn" onclick="joinOnlineRoom('${room.id}')">JOIN ROOM</button>` : '';
    const statusText = room.status === 'playing'
        ? 'PLAYING'
        : room.players.length >= 2
            ? 'FULL'
            : 'WAITING';

    roomDetailNode.innerHTML = `
        <div class="room-detail-title">${room.id.replace('room_', 'Room ')}</div>
        <div class="room-detail-status room-status room-status-${room.status}">${statusText}</div>
        <div class="room-detail-meta">${room.playerCount}/2 players ${room.passwordProtected ? '· password protected' : ''}</div>
        <div class="room-detail-players">
            ${room.players.length ? room.players.map((player, index) => `
                <div class="room-detail-player">
                    <strong>P${index + 1}:</strong> ${escapeHtml(player.username || 'Guest')}
                    <span>${player.ready ? 'READY' : 'NOT READY'}</span>
                </div>
            `).join('') : '<div class="room-detail-empty">No players in this room.</div>'}
        </div>
        <div class="room-detail-actions">
            ${joinButton}
            ${readyButton}
            <button class="menu-secondary-btn" onclick="leaveOnlineRoom()">LEAVE ROOM</button>
        </div>
    `;
}

function selectOnlineRoom(roomId) {
    onlineSelectedRoomId = roomId;
    renderOnlineRoomBrowser();
}

function ensureOnlineRoomSocket() {
    if (networkSocket) {
        if (!onlineSocketHandlersBound) {
            bindOnlineRoomSocketHandlers(networkSocket);
        }
        return networkSocket;
    }
    if (!window.io) {
        updateRoomBrowserMessage('Socket.IO client unavailable. Rebuild and redeploy the site.');
        return null;
    }

    networkSocket = createOnlineSocket();
    bindOnlineRoomSocketHandlers(networkSocket);
    return networkSocket;
}

function bindOnlineRoomSocketHandlers(socket) {
    if (onlineSocketHandlersBound) return;
    onlineSocketHandlersBound = true;

    socket.on('connect', () => {
        const username = getSignedInUsername();
        socket.emit('roomListRequest', { username });
        socket.emit('leaderboardRequest');
        updateRoomBrowserMessage('Connected. Loading rooms...');
    });

    socket.on('connect_error', () => {
        updateRoomBrowserMessage('Online server unavailable. Check the Socket.IO server URL and deployment.');
    });

    socket.on('leaderboardUpdate', (data) => {
        applyLeaderboardSnapshot(data?.board || {});
        if (document.getElementById('game-over-overlay')?.style.display === 'flex') {
            renderMatchStats();
        }
    });

    socket.on('roomListUpdate', (data) => {
        onlineRoomList = Array.isArray(data?.rooms) ? data.rooms : [];
        onlineCurrentRoom = data?.currentRoom || null;
        onlineSelectedRoomId = data?.currentRoomId || onlineSelectedRoomId || onlineCurrentRoom?.id || onlineRoomList[0]?.id || null;
        renderOnlineRoomBrowser();
        updateHomeAuthUI();
        if (!onlineRoomBrowserMessage) {
            updateRoomBrowserMessage('Room list updated.');
        }
    });

    socket.on('roomJoinError', (data) => {
        updateRoomBrowserMessage(data?.message || 'Unable to join room.');
    });

    socket.on('roomJoined', (data) => {
        onlineCurrentRoom = data?.room || onlineCurrentRoom;
        onlineSelectedRoomId = data?.roomId || onlineSelectedRoomId;
        isOnlineHost = data?.role === 'p1';
        onlinePlayerNumber = data?.role === 'p1' ? 1 : 2;
        onlineMyName = data?.myName || getSignedInUsername() || onlineMyName;
        updateRoomBrowserMessage(`Joined ${data?.roomId || 'room'}. Ready up when you're set.`);
        if (onlineCurrentRoom?.id) {
            const idx = onlineRoomList.findIndex(room => room.id === onlineCurrentRoom.id);
            if (idx >= 0) {
                onlineRoomList[idx] = onlineCurrentRoom;
            } else {
                onlineRoomList.unshift(onlineCurrentRoom);
            }
        }
        renderOnlineRoomBrowser();
        socket.emit('roomListRequest', { username: getSignedInUsername() || onlineMyName || null });
    });

    socket.on('roomBattleReady', (data) => {
        onlineCurrentRoom = data?.room || onlineCurrentRoom;
        onlineSelectedRoomId = data?.room?.id || onlineSelectedRoomId;
        updateRoomBrowserMessage('Both players are ready. Select characters now.');
        showMenuScreen('multiplayer-character-screen');
        applySavedMenuSelections();
        const myCharacter = onlinePlayerNumber === 2 ? gameSettings.player2Character : gameSettings.player1Character;
        setCharacterPreview('p1-preview-mp', myCharacter);
        renderCharacterIntrosForCurrentSettings();
        const title = document.getElementById('multiplayer-char-title');
        if (title) title.textContent = 'SELECT CHARACTER';
        const btn = document.getElementById('multiplayer-ready-btn');
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'READY';
            btn.style.opacity = '1.0';
        }
    });

    socket.on('gameOverAction', (data) => {
        if (data?.type === 'room') {
            returnToRoomBrowserFromGameOver(false);
        } else if (data?.type === 'home') {
            backToMenu();
        }
    });

    socket.on('pauseToggle', (data) => {
        if (gameMode !== 'multiplayer') return;
        applyMultiplayerPauseState(!!data?.paused, { broadcast: false });
    });

    socket.on('opponentReadyStatus', () => {
        renderOnlineRoomBrowser();
    });

    socket.on('gameStartWithCharacters', (data) => {
        if (data && data.p1Character && data.p2Character) {
            gameSettings.player1Character = data.p1Character;
            gameSettings.player2Character = data.p2Character;
            if (data.background) {
                gameSettings.background = data.background;
            }
            onlineRoundSeq = typeof data.roundSeq === 'number' ? data.roundSeq : onlineRoundSeq + 1;
            onlineMatchToken = data.matchToken || null;
        } else {
            if (onlinePlayerNumber === 1) {
                gameSettings.player1Character = data.myCharacter;
                gameSettings.player2Character = data.opponentCharacter;
            } else {
                gameSettings.player1Character = data.opponentCharacter;
                gameSettings.player2Character = data.myCharacter;
            }
            onlineRoundSeq = typeof data.roundSeq === 'number' ? data.roundSeq : onlineRoundSeq + 1;
            onlineMatchToken = data.matchToken || null;
        }
        startGame();
    });

    socket.on('opponentInput', (data) => {
        const { action, state } = data;
        const opponentEngineKeyRole = onlinePlayerNumber === 2 ? 'player1' : 'player2';
        const targetOpponent = onlinePlayerNumber === 2 ? player1 : player2;
        const engineKey = getMultiplayerEngineKey(opponentEngineKeyRole, action);

        if (engineKey) {
            keys[engineKey] = state;
            keys[engineKey.toLowerCase()] = state;

            if (state && gameRunning && !roundOver && !gamePaused && targetOpponent) {
                handleDashInput(targetOpponent, engineKey, performance.now());
            }
        }
    });

    socket.on('opponentState', (data) => {
        applyIncomingMultiplayerStateSnapshot(data);
    });

    socket.on('opponentDisconnected', () => {
        if (gameRunning) {
            alert('Opponent disconnected');
            backToMenu();
        } else {
            updateRoomBrowserMessage('A player left the room.');
            renderOnlineRoomBrowser();
        }
    });
}

function openOnlineRoomBrowser() {
    const username = getSignedInUsername();
    if (!username) {
        alert('Please sign in first to use online rooms.');
        setMainMenuTab('online');
        updateHomeAuthUI();
        return;
    }

    gameMode = 'multiplayer';
    gameSettings.mode = 'multiplayer';
    saveSettings();
    isOnlineHost = false;
    onlinePlayerNumber = 1;
    onlineMyName = username;
    onlineOpponentName = null;
    onlineRematchLocal = false;
    onlineRematchRemote = false;
    onlinePaused = false;
    onlineRoundSeq = 0;
    onlineMatchToken = null;
    onlineCurrentRoom = null;
    onlineSelectedRoomId = null;
    onlineRoomList = [];

    setMainMenuTab('online');
    showMenuScreen('multiplayer-screen');
    updateRoomBrowserMessage('Loading room list...');
    renderOnlineRoomBrowser();
    startOnlineRoomAutoRefresh();

    const socket = ensureOnlineRoomSocket();
    if (!socket) return;

    const refresh = () => socket.emit('roomListRequest', { username });
    if (socket.connected) {
        refresh();
    } else {
        socket.once('connect', refresh);
    }
}

function refreshOnlineRoomList() {
    const socket = ensureOnlineRoomSocket();
    if (!socket) return;
    socket.emit('roomListRequest', { username: getSignedInUsername() || onlineMyName || null });
    updateRoomBrowserMessage('Refreshing rooms...');
}

function quickJoinOnlineRoom() {
    const username = getSignedInUsername();
    if (!username) {
        alert('Please sign in first to use online rooms.');
        return;
    }
    const socket = ensureOnlineRoomSocket();
    if (!socket) return;
    onlineCurrentRoom = {
        id: 'searching...',
        status: 'waiting',
        phase: 'lobby',
        passwordProtected: false,
        playerCount: 1,
        maxPlayers: 2,
        createdAt: Date.now(),
        players: [{ id: socket.id || 'me', username, ready: false, characterReady: false, character: gameSettings.player1Character }]
    };
    onlineSelectedRoomId = onlineCurrentRoom.id;
    renderOnlineRoomBrowser();
    socket.emit('quickJoinRoom', { username });
    updateRoomBrowserMessage('Searching for a quick join room...');
}

function createOnlineRoom() {
    const username = getSignedInUsername();
    if (!username) {
        alert('Please sign in first to create a room.');
        return;
    }
    const socket = ensureOnlineRoomSocket();
    if (!socket) return;
    const password = String(document.getElementById('create-room-password')?.value || '').trim();
    onlineCurrentRoom = {
        id: 'creating...',
        status: 'waiting',
        phase: 'lobby',
        passwordProtected: !!password,
        playerCount: 1,
        maxPlayers: 2,
        createdAt: Date.now(),
        players: [{ id: socket.id || 'me', username, ready: false, characterReady: false, character: gameSettings.player1Character }]
    };
    onlineSelectedRoomId = onlineCurrentRoom.id;
    renderOnlineRoomBrowser();
    socket.emit('createRoom', { username, password });
    updateRoomBrowserMessage(password ? 'Creating a password-protected room...' : 'Creating a room...');
}

function joinOnlineRoom(roomId) {
    const room = onlineRoomList.find(entry => entry.id === roomId);
    if (!room) return;

    onlineSelectedRoomId = roomId;
    const currentUser = getSignedInUsername() || onlineMyName || 'You';
    const currentRoom = onlineCurrentRoom && onlineCurrentRoom.id === roomId ? onlineCurrentRoom : null;
    if (currentRoom && currentRoom.players.some(player => player.username === currentUser || player.id === networkSocket?.id)) {
        renderOnlineRoomBrowser();
        return;
    }
    if (room.status !== 'waiting' && !room.players.some(player => player.username === getSignedInUsername())) {
        renderOnlineRoomBrowser();
        return;
    }

    const socket = ensureOnlineRoomSocket();
    if (!socket) return;
    onlineCurrentRoom = room;
    renderOnlineRoomBrowser();
    
    if (room.passwordProtected) {
        onlineRoomPasswordContext = { roomId, socket };
        const dialog = document.getElementById('room-password-dialog');
        const input = document.getElementById('room-password-input');
        if (dialog && input) {
            input.value = '';
            dialog.style.display = 'flex';
            input.focus();
        }
    } else {
        socket.emit('joinRoom', {
            username: getSignedInUsername() || onlineMyName || null,
            roomId,
            password: ''
        });
        updateRoomBrowserMessage(`Joining ${roomId}...`);
    }
}

function confirmRoomPassword() {
    if (!onlineRoomPasswordContext) return;
    const { roomId, socket } = onlineRoomPasswordContext;
    const passwordInput = document.getElementById('room-password-input');
    const password = (passwordInput?.value || '').trim();
    
    if (!password) {
        updateRoomBrowserMessage('Password cannot be empty.');
        return;
    }
    
    socket.emit('joinRoom', {
        username: getSignedInUsername() || onlineMyName || null,
        roomId,
        password
    });
    updateRoomBrowserMessage(`Joining ${roomId}...`);
    cancelRoomPassword();
}

function cancelRoomPassword() {
    onlineRoomPasswordContext = null;
    const dialog = document.getElementById('room-password-dialog');
    if (dialog) {
        dialog.style.display = 'none';
    }
    updateRoomBrowserMessage('Room join cancelled.');
}

function leaveOnlineRoom() {
    const socket = ensureOnlineRoomSocket();
    if (!socket) return;

    if (!onlineCurrentRoom) {
        backToMenu();
        return;
    }

    socket.emit('leaveRoom');
    onlineCurrentRoom = null;
    onlineSelectedRoomId = null;
    updateRoomBrowserMessage('Left the room.');
    renderOnlineRoomBrowser();
}

function toggleOnlineRoomReady() {
    const socket = ensureOnlineRoomSocket();
    const room = getSelectedOnlineRoom();
    if (!socket || !room) return;

    const myName = getSignedInUsername() || onlineMyName || 'You';
    const myPlayer = room.players.find(player => player.username === myName) || room.players.find(player => player.id === socket.id) || null;
    if (!myPlayer) return;

    const nextReady = !myPlayer.ready;
    socket.emit('setRoomReady', { ready: nextReady });
    updateRoomBrowserMessage(nextReady ? 'Waiting for the other player...' : 'Ready cancelled.');
}

function returnToRoomBrowserFromGameOver(broadcast = true) {
    if (broadcast && networkSocket) {
        networkSocket.emit('gameOverAction', { type: 'room' });
    }

    if (roundRevealTimeoutId) {
        clearTimeout(roundRevealTimeoutId);
        roundRevealTimeoutId = null;
    }

    closePauseMenu();
    document.getElementById('game-container').style.display = 'none';
    document.getElementById('start-screen').style.display = 'flex';
    showMenuScreen('multiplayer-screen');
    setMainMenuTab('online');
    gameRunning = false;
    roundOver = false;
    gamePaused = false;
    onlinePaused = false;
    onlineRoundSeq = 0;
    onlineMatchToken = null;
    onlineRematchLocal = false;
    onlineRematchRemote = false;
    updateRoomBrowserMessage('Returned to the room.');
    renderOnlineRoomBrowser();
    startOnlineRoomAutoRefresh();
}

function confirmMultiplayerCharacter() {
    if (!networkSocket) return;
    const btn = document.getElementById('multiplayer-ready-btn');
    const title = document.getElementById('multiplayer-char-title');
    if (title) title.textContent = 'WAITING FOR OPPONENT...';
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'WAITING...';
        btn.style.opacity = '0.5';
    }
    const myCharacter = onlinePlayerNumber === 2 ? gameSettings.player2Character : gameSettings.player1Character;
    networkSocket.emit('characterSelectReady', { character: myCharacter });
}



function updateMusicVolume(value) {
    gameSettings.musicVolume = Number(value);
    const valueNode = document.getElementById('music-volume-value');
    if (valueNode) valueNode.textContent = value;
    audioManager.setMusicVolume(value);
    audioManager.resumeAudio();
    saveSettings();
}

function updateSfxVolume(value) {
    gameSettings.sfxVolume = Number(value);
    const valueNode = document.getElementById('sfx-volume-value');
    if (valueNode) valueNode.textContent = value;
    audioManager.setSfxVolume(value);
    audioManager.resumeAudio();
    saveSettings();
}

function startRebind(playerKey, actionKey, buttonElement) {
    if (performance.now() < rebindLockUntil) {
        return;
    }

    if (rebindingTarget && rebindingTarget.buttonElement) {
        const previousButton = rebindingTarget.buttonElement;
        previousButton.classList.remove('listening');
        previousButton.textContent = formatKeyLabel(gameSettings.controls[rebindingTarget.playerKey][rebindingTarget.actionKey]);
    }
    rebindingTarget = {
        playerKey,
        actionKey,
        buttonElement
    };
    buttonElement.classList.add('listening');
    buttonElement.textContent = 'PRESS KEY...';
}

function renderControlSettings() {
    const root = document.getElementById('controls-settings');
    if (!root) return;

    const sections = ['player1', 'player2'].map(playerKey => {
        const controls = gameSettings.controls[playerKey];
        const rows = Object.keys(CONTROL_LABELS).map(actionKey => {
            const btnId = `rebind-${playerKey}-${actionKey}`;
            return `
                <div class="control-rebind-row">
                    <span class="control-rebind-label">${CONTROL_LABELS[actionKey]}</span>
                    <button id="${btnId}" class="control-key-btn" type="button">${formatKeyLabel(controls[actionKey])}</button>
                </div>
            `;
        }).join('');
        const title = playerKey === 'player1' ? 'Player 1' : 'Player 2';
        return `<h4>${title}</h4>${rows}`;
    }).join('');

    root.innerHTML = sections;

    ['player1', 'player2'].forEach(playerKey => {
        Object.keys(CONTROL_LABELS).forEach(actionKey => {
            const button = document.getElementById(`rebind-${playerKey}-${actionKey}`);
            if (!button) return;
            button.addEventListener('click', () => startRebind(playerKey, actionKey, button));
        });
    });
}

function openSettingsMenu(fromPause) {
    settingsOpenFromPause = fromPause;
    const startScreen = document.getElementById('start-screen');
    const backButton = document.getElementById('settings-back-btn');
    if (fromPause) {
        startScreen.style.display = 'flex';
        if (backButton) backButton.textContent = 'BACK TO OPTIONS';
    } else if (backButton) {
        backButton.textContent = 'BACK';
    }

    showMenuScreen('settings-screen');
    renderControlSettings();
    renderProgressSummary();
    renderPerformanceReport();

    const adaptiveToggle = document.getElementById('adaptive-difficulty-toggle');
    if (adaptiveToggle) {
        adaptiveToggle.checked = !!gameSettings.adaptiveDifficulty;
    }

    const performanceToggle = document.getElementById('performance-mode-toggle');
    if (performanceToggle) {
        performanceToggle.checked = !!gameSettings.performanceMode;
    }
}

function closeSettingsMenu() {
    if (settingsOpenFromPause) {
        document.getElementById('start-screen').style.display = 'none';
        document.getElementById('pause-menu').style.display = 'flex';
        settingsOpenFromPause = false;
    } else {
        openMainMenu();
    }
}

function openHelpMenu(fromPause) {
    if (fromPause) return;
    showMenuScreen('help-screen');
}

function closeHelpMenu() {
    openMainMenu();
}

function openAboutMenu(fromPause) {
    if (fromPause) return;
    showMenuScreen('about-screen');
}

function closeAboutMenu() {
    openMainMenu();
}

function openPauseMenu() {
    if (!gameRunning || roundOver) return;
    if (gameMode === 'multiplayer' && networkSocket) {
        applyMultiplayerPauseState(true, { broadcast: true });
        return;
    }
    gamePaused = true;
    document.getElementById('pause-menu').style.display = 'flex';
}

function closePauseMenu() {
    document.getElementById('pause-menu').style.display = 'none';
}

function resumeGameFromMenu() {
    if (roundOver) return;
    if (gameMode === 'multiplayer' && networkSocket) {
        applyMultiplayerPauseState(false, { broadcast: true });
        return;
    }
    gamePaused = false;
    closePauseMenu();
}

function applyMultiplayerPauseState(paused, { broadcast = false } = {}) {
    onlinePaused = !!paused;

    // Only affect the in-match pause UI/state.
    if (!gameRunning || roundOver) {
        return;
    }

    if (onlinePaused) {
        gamePaused = true;
        const menu = document.getElementById('pause-menu');
        if (menu) menu.style.display = 'flex';
    } else {
        gamePaused = false;
        closePauseMenu();
    }

    if (broadcast && networkSocket) {
        networkSocket.emit('pauseToggle', { paused: onlinePaused });
    }
}

function quitGameToMenu() {
    gamePaused = false;
    closePauseMenu();
    backToMenu();
}

// Selection functions
function selectBackground(bg) {
    gameSettings.background = bg;
    saveSettings();
    // Keep both setup screens in sync so selection is always visible
    document.querySelectorAll('.bg-option').forEach(opt => {
        opt.classList.toggle('selected', opt.dataset.bg === bg);
    });
}

function getCharacterIntroMarkup(characterKey) {
    const profile = getCharacterProfileByKey(characterKey);
    const ultimateName = profile?.ultimate?.name || 'Ultimate';

    return `
        <h4>${profile.displayName}</h4>
        <p>${profile.intro}</p>
        <p>${profile.perkText}</p>
        <p><strong>Ultimate:</strong> ${ultimateName}</p>
    `;
}

function renderCharacterIntro(player, isSoloScreen, isMultiplayerScreen = false) {
    let introId;
    if (player === 1) {
        if (isMultiplayerScreen) introId = 'p1-intro-mp';
        else if (isSoloScreen) introId = 'p1-intro-solo';
        else introId = 'p1-intro';
    } else {
        if (isMultiplayerScreen) return; // Only 1 player choice in multiplayer lobby
        if (isSoloScreen) introId = 'p2-intro-solo';
        else introId = 'p2-intro';
    }

    let characterKey;
    if (isMultiplayerScreen) {
        characterKey = onlinePlayerNumber === 2 ? gameSettings.player2Character : gameSettings.player1Character;
    } else {
        characterKey = player === 1 ? gameSettings.player1Character : gameSettings.player2Character;
    }
    const introElement = document.getElementById(introId);
    if (!introElement) return;

    introElement.innerHTML = getCharacterIntroMarkup(characterKey);
}

function renderCharacterIntrosForCurrentSettings() {
    renderCharacterIntro(1, true);
    renderCharacterIntro(2, true);
    renderCharacterIntro(1, false);
    renderCharacterIntro(2, false);
    renderCharacterIntro(1, false, true); // For multiplayer
}

function setCharacterPreview(elementId, characterKey) {
    const preview = document.getElementById(elementId);
    if (!preview) return;

    const img = getCharacterImageByKey(characterKey);
    if (!img || !img.complete || img.naturalWidth === 0) return;

    preview.style.backgroundImage = `url('${img.src}')`;
    preview.style.backgroundSize = 'contain';
    preview.style.backgroundRepeat = 'no-repeat';
    preview.style.backgroundPosition = 'center';
}

function selectCharacter(player, character, clickEvent) {
    const isSoloScreen = activeMenuScreen === 'one-player-screen';
    const isMultiplayerScreen = activeMenuScreen === 'multiplayer-character-screen';

    if (isMultiplayerScreen) {
        // Multiplayer lobby only shows "your character" but it must be stored
        // into the correct slot (P1 vs P2) for consistent gameplay.
        if (onlinePlayerNumber === 2) {
            gameSettings.player2Character = character;
        } else {
            gameSettings.player1Character = character;
        }
        setCharacterPreview('p1-preview-mp', character);
    } else {
        if (player === 1) {
            gameSettings.player1Character = character;
            setCharacterPreview(isSoloScreen ? 'p1-preview-solo' : 'p1-preview', character);
        } else {
            gameSettings.player2Character = character;
            setCharacterPreview(isSoloScreen ? 'p2-preview-solo' : 'p2-preview', character);
        }
    }

    // Update UI
    const activeScreen = document.querySelector('.menu-screen.active');
    const selections = activeScreen ? activeScreen.querySelectorAll('.player-selection') : [];
    const parent = player === 1 ? selections[0] : selections[1];
    if (!parent) return;

    parent.querySelectorAll('.char-btn').forEach(btn => {
        btn.classList.remove('selected');
    });
    const selectedButton = clickEvent?.currentTarget;
    if (selectedButton) {
        selectedButton.classList.add('selected');
    }

    renderCharacterIntrosForCurrentSettings();

    saveSettings();
}

function startGame() {
    if (roundRevealTimeoutId) {
        clearTimeout(roundRevealTimeoutId);
        roundRevealTimeoutId = null;
    }

    audioManager.resumeAudio();
    
    // Hide start screen
    document.getElementById('start-screen').style.display = 'none';
    // Show game container
    document.getElementById('game-container').style.display = 'block';
    document.getElementById('pause-menu').style.display = 'none';
    gamePaused = false;
    onlinePaused = false;
    dismissTrainingCharacterReselectModal();
    updateTrainingReselectInMatchButton();
    
    // Wait for browser to render the game container before resizing canvas
    requestAnimationFrame(() => {
        resetMatchStats();
        resetTrainingStats();
        clearCpuInputs();
        resetCheatModeForNewMatch();

        // Resize canvas to ensure proper dimensions
        resizeCanvas();
        
        // Reset game state
        gameTime = 99;
        gameRunning = true;
        roundOver = false;
        gamePaused = false;
        onlinePaused = false;
        dismissTrainingCharacterReselectModal();
        updateTrainingReselectInMatchButton();
        
        // Clear all projectiles and effects
        projectiles = [];
        hitEffects = [];
        damageNumbers = [];
        ultimateHazards = [];
        gameFrameFx.hitstopFrames = 0;
        gameFrameFx.shakeFrames = 0;
        gameFrameFx.shakeMagnitude = 0;
        
        // Update UI
        document.getElementById('timer').textContent = gameTime;
        document.getElementById('player1-health').style.width = '100%';
        document.getElementById('player2-health').style.width = '100%';
        document.getElementById('game-message').classList.remove('show');
        const gameOverOverlay = document.getElementById('game-over-overlay');
        if (gameOverOverlay) gameOverOverlay.style.display = 'none';
        const statsDiv = document.getElementById('match-stats');
        if (statsDiv) {
            statsDiv.innerHTML = '';
        }

        const player2Label = document.querySelector('.player2-hud .player-label');
        if (player2Label) {
            if (gameMode === 'training') {
                player2Label.textContent = 'DUMMY';
            } else if (gameMode === 'multiplayer') {
                player2Label.textContent = 'ONLINE OPPONENT';
            } else {
                player2Label.textContent = gameMode === 'cpu' ? `CPU (${cpuDifficulty.toUpperCase()})` : 'PLAYER 2';
            }
        }
        
        // Set character portraits in HUD
        const p1PortraitImg = getCharacterImageByKey(gameSettings.player1Character);
        const p2PortraitImg = getCharacterImageByKey(gameSettings.player2Character);
        
        if (p1PortraitImg && p1PortraitImg.complete && p1PortraitImg.naturalWidth > 0) {
            document.getElementById('p1-portrait').style.backgroundImage = `url('${p1PortraitImg.src}')`;
        }
        if (p2PortraitImg && p2PortraitImg.complete && p2PortraitImg.naturalWidth > 0) {
            document.getElementById('p2-portrait').style.backgroundImage = `url('${p2PortraitImg.src}')`;
        }
        
        // Reset combo displays
        document.getElementById('p1-combo').textContent = '0 HITS';
        document.getElementById('p2-combo').textContent = '0 HITS';
        document.getElementById('p1-combo').parentElement.classList.remove('show');
        document.getElementById('p2-combo').parentElement.classList.remove('show');
        
        // Initialize throw ammo displays
        document.getElementById('p1-throw-ammo').textContent = '3';
        document.getElementById('p2-throw-ammo').textContent = '3';
        
        // Initialize ultimate bars
        document.getElementById('player1-ultimate').style.width = '0%';
        document.getElementById('player2-ultimate').style.width = '0%';
        document.getElementById('player1-ultimate').classList.remove('full');
        document.getElementById('player2-ultimate').classList.remove('full');
        
        // Initialize block stamina bars
        document.getElementById('p1-block-stamina').style.width = '100%';
        document.getElementById('p2-block-stamina').style.width = '100%';
        
        // Create players with selected characters
        createPlayers();
        applyMatchIdentity();
        if (gameMode === 'multiplayer') {
            onlineMatchBootstrapFrames = 20;
            if (isOnlineHost && networkSocket && player1 && player2) {
                const myPlayer = onlinePlayerNumber === 2 ? player2 : player1;
                sendMultiplayerStateSnapshot(myPlayer, { includeFullSync: true });
            }
        } else {
            onlineMatchBootstrapFrames = 0;
        }

        console.log('[match:start]', {
            mode: gameMode,
            roundSeq: onlineRoundSeq,
            p1Hp: player1?.health ?? null,
            p2Hp: player2?.health ?? null
        });

        // Cheat mode is per-match only.
        if (gameMode === 'training' && gameSettings.training.infiniteUltimate) {
            player1.ultimate = player1.maxUltimate;
            player1.gainUltimate(0);
        }
        renderTrainingStatsPanel();
        
        // Start game loop if not already running
        if (!animationId) {
            lastFrameTimestamp = performance.now();
            gameLoop();
        }
    });
}

function applySavedMenuSelections() {
    document.querySelectorAll('.bg-option').forEach(option => {
        option.classList.toggle('selected', option.dataset.bg === gameSettings.background);
    });

    const difficultyButtons = document.querySelectorAll('.difficulty-btn');
    difficultyButtons.forEach(button => {
        button.classList.toggle('selected', button.dataset.difficulty === gameSettings.cpuDifficulty);
    });

    const twoPlayerSelections = document.querySelector('#two-player-screen')?.querySelectorAll('.player-selection');
    const onePlayerSelections = document.querySelector('#one-player-screen')?.querySelectorAll('.player-selection');
    const multiPlayerSelections = document.querySelector('#multiplayer-character-screen')?.querySelectorAll('.player-selection');

    const applyCharacterSelectionToGroup = (group, selectedKey) => {
        if (!group) return;
        group.querySelectorAll('.char-btn').forEach(button => {
            button.classList.toggle('selected', button.dataset.character === selectedKey);
        });
    };

    applyCharacterSelectionToGroup(twoPlayerSelections?.[0], gameSettings.player1Character);
    applyCharacterSelectionToGroup(twoPlayerSelections?.[1], gameSettings.player2Character);
    applyCharacterSelectionToGroup(onePlayerSelections?.[0], gameSettings.player1Character);
    applyCharacterSelectionToGroup(onePlayerSelections?.[1], gameSettings.player2Character);
    const multiplayerSelectedKey = onlinePlayerNumber === 2 ? gameSettings.player2Character : gameSettings.player1Character;
    applyCharacterSelectionToGroup(multiPlayerSelections?.[0], multiplayerSelectedKey);

    setCharacterPreview('p1-preview', gameSettings.player1Character);
    setCharacterPreview('p2-preview', gameSettings.player2Character);
    setCharacterPreview('p1-preview-solo', gameSettings.player1Character);
    setCharacterPreview('p2-preview-solo', gameSettings.player2Character);
    setCharacterPreview('p1-preview-mp', multiplayerSelectedKey);

    renderCharacterIntrosForCurrentSettings();
}

function getCharacterOrderForBalanceSim() {
    // Keep this consistent with the ordering request for all character lists.
    return [
        'desmond',
        'gibson',
        'kenneth',
        'andrew',
        'cecia',
        'raymond',
        'cindy',
        'dyy',
        'pearl',
        'dekai',
        'charles',
        'ziyi'
    ];
}

function createOverlayPanel(title) {
    const panel = document.createElement('div');
    panel.style.position = 'fixed';
    panel.style.left = '8px';
    panel.style.right = '8px';
    panel.style.top = '8px';
    panel.style.bottom = '8px';
    panel.style.zIndex = '9999';
    panel.style.background = 'rgba(0,0,0,0.88)';
    panel.style.border = '2px solid #555';
    panel.style.borderRadius = '10px';
    panel.style.padding = '12px';
    panel.style.overflow = 'auto';
    panel.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.gap = '10px';
    header.style.alignItems = 'center';
    header.style.marginBottom = '10px';

    const h = document.createElement('div');
    h.textContent = title;
    h.style.fontWeight = '700';
    h.style.color = '#ffd700';
    h.style.flex = '1';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Close';
    closeBtn.className = 'menu-secondary-btn';
    closeBtn.onclick = () => panel.remove();

    header.appendChild(h);
    header.appendChild(closeBtn);

    const body = document.createElement('pre');
    body.style.whiteSpace = 'pre-wrap';
    body.style.lineHeight = '1.35';
    body.style.margin = '0';
    body.style.color = '#fff';

    panel.appendChild(header);
    panel.appendChild(body);
    document.body.appendChild(panel);

    return { panel, body };
}

function createSeededRng(seed) {
    let state = (Number(seed) || 1) >>> 0;
    return () => {
        // LCG
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

function getCpuProfileByDifficulty(level) {
    const profiles = {
        easy: {
            thinkMin: 14,
            thinkMax: 24,
            attackChance: 0.42,
            blockChance: 0.28,
            throwChance: 0.1,
            dashChance: 0.06,
            jumpChance: 0.06,
            freeFallChance: 0.08
        },
        normal: {
            thinkMin: 7,
            thinkMax: 13,
            attackChance: 0.64,
            blockChance: 0.5,
            throwChance: 0.16,
            dashChance: 0.12,
            jumpChance: 0.1,
            freeFallChance: 0.14
        },
        hard: {
            thinkMin: 4,
            thinkMax: 8,
            attackChance: 0.8,
            blockChance: 0.7,
            throwChance: 0.18,
            dashChance: 0.12,
            jumpChance: 0.1,
            freeFallChance: 0.2
        }
    };
    return profiles[level] || profiles.normal;
}

function createCpuPlanForSim() {
    return {
        timer: 0,
        move: 0,
        block: false,
        attack: null,
        attackFrames: 0,
        jump: false
    };
}

function clearFighterInputsForSim(fighter) {
    if (!fighter?.controls) return;
    const c = fighter.controls;
    const keysToClear = [c.forward, c.back, c.up, c.down, c.block, c.punch, c.kick, c.throw, c.ultimate];
    for (const k of keysToClear) {
        if (!k) continue;
        keys[k] = false;
        keys[String(k).toLowerCase()] = false;
    }
}

function setFighterControlForSim(fighter, controlKey, pressed) {
    if (!fighter?.controls || !controlKey) return;
    keys[controlKey] = pressed;
    keys[String(controlKey).toLowerCase()] = pressed;
}

function updateCpuForSim(cpuPlan, cpu, target, profile, rng) {
    if (!cpuPlan || !cpu || !target) return;
    if (cpu.isKnockedDown || cpu.isHit || cpu.isGuardBroken) {
        clearFighterInputsForSim(cpu);
        return;
    }

    const distance = Math.abs(target.x - cpu.x);
    const targetToRight = target.x > cpu.x;
    const cpuKey = typeof cpu.getCharacterAssetKey === 'function' ? cpu.getCharacterAssetKey() : cpu.characterImage;
    const ultimateProfile = cpu.getCharacterProfile?.()?.ultimate;
    const ultimateType = ultimateProfile?.type;
    const ultimateRefreshThrows = !!ultimateProfile?.refreshThrows;
    const basePrefs = getCpuPreferenceByCharacterKey(cpuKey);

    // Dynamic adjustments to avoid pathological behavior:
    // - Zoners can run out of ammo; when that happens they should close distance more and stop over-prioritizing throws.
    // - Clamp extreme multipliers so one preference doesn't dominate the whole meta.
    const prefs = {
        ...basePrefs,
        aggressionMult: clamp(basePrefs.aggressionMult, 0.75, 1.35),
        defendMult: clamp(basePrefs.defendMult, 0.75, 1.6),
        moveMult: clamp(basePrefs.moveMult, 0.75, 1.35),
        throwMult: clamp(basePrefs.throwMult, 0.6, 2.0),
        ultimateMult: clamp(basePrefs.ultimateMult, 0.6, 2.5)
    };

    // Precompute ultimate window (used for both spacing and planning).
    const ultimateIsRanged = ultimateType === 'projectileBarrage' || ultimateType === 'missileBarrage' || ultimateType === 'deathRay';
    const ultimateIsZone = ultimateType === 'aura';
    const auraRadius = ultimateIsZone ? Number(ultimateProfile?.radius || 0) : 0;
    let ultimateMin = ultimateIsRanged ? 200 : (ultimateIsZone ? 80 : 60);
    let ultimateMax = ultimateIsRanged ? 680 : (ultimateIsZone ? 240 : 210);

    // DeathRay: allow mid-range casts so Andrew can convert ultimate more consistently.
    if (ultimateType === 'deathRay') {
        ultimateMin = 150;
        ultimateMax = 520;
    }

    // Cecia: poison aura converts best when the enemy is already inside/near the radius.
    if (ultimateIsZone && cpuKey === 'cecia' && auraRadius > 0) {
        ultimateMin = 40;
        ultimateMax = auraRadius + 35;
    }

    if ((cpu.throwAmmo || 0) <= 0) {
        prefs.throwMult = 0;

        const canUltimateNow = cpu.ultimate >= cpu.maxUltimate && !cpu.isAttacking && !cpu.isJumping;
        const wantsRangedUltSpacing = canUltimateNow && ultimateRefreshThrows && ultimateIsRanged;
        if (wantsRangedUltSpacing) {
            // Kenneth-like behavior: when ammo is empty but ult refreshes throws, back to ranged ult distance.
            prefs.preferMinDistance = Math.max(prefs.preferMinDistance, ultimateMin);
            prefs.preferMaxDistance = Math.max(prefs.preferMaxDistance, ultimateMin + 160);
            prefs.strictSpacing = true;
        } else {
            // Otherwise, don't endlessly retreat without ammo.
            prefs.preferMinDistance = Math.max(60, prefs.preferMinDistance - 70);
            prefs.preferMaxDistance = Math.max(prefs.preferMinDistance + 40, prefs.preferMaxDistance - 90);
            prefs.strictSpacing = false;
        }
    }

    cpuPlan.timer -= 1;
    if (cpuPlan.timer <= 0) {
        cpuPlan.timer = profile.thinkMin + Math.floor(rng() * (profile.thinkMax - profile.thinkMin + 1));
        cpuPlan.move = 0;
        cpuPlan.block = false;
        cpuPlan.attack = null;
        cpuPlan.attackFrames = 0;
        cpuPlan.jump = false;

        // Spacing preference
        if (prefs.strictSpacing) {
            if (distance < prefs.preferMinDistance) {
                cpuPlan.move = -1;
            } else if (distance > prefs.preferMaxDistance) {
                cpuPlan.move = 1;
            } else {
                cpuPlan.move = 0;
            }
        } else {
            if (distance > 180) {
                cpuPlan.move = 1;
            } else if (distance < 90 && rng() < 0.5) {
                cpuPlan.move = -1;
            }
        }

        if (!cpu.isJumping && rng() < (profile.jumpChance * (0.85 + 0.3 * prefs.moveMult)) && distance > 120) {
            cpuPlan.jump = true;
        }

        if (target.isAttacking && distance < 170 && rng() < (profile.blockChance * prefs.defendMult)) {
            cpuPlan.block = true;
        }

        // Ultimate usage (sim): plan ultimate as an action.
        const canUltimate = cpu.ultimate >= cpu.maxUltimate && !cpu.isAttacking && !cpu.isJumping;
        let inUltimateRange = distance >= ultimateMin && distance <= ultimateMax;
        let ultimateChance = 0.08 * prefs.ultimateMult;

        // Type-specific ultimate planning (prevents waste and improves winRate consistency).
        if (ultimateType === 'healBuff') {
            inUltimateRange = true;
            const hpRatio = cpu.maxHealth > 0 ? (cpu.health / cpu.maxHealth) : 1;
            const urgency = clamp((0.6 - hpRatio) / 0.3, 0, 1);
            ultimateChance = (0.01 + 0.18 * urgency) * prefs.ultimateMult;
            if (distance < 140) {
                ultimateChance *= 0.55;
            }
        } else if (ultimateType === 'freezeStrike') {
            inUltimateRange = distance <= 150 && !target.isJumping;
            if (target.isBlocking) {
                ultimateChance *= 0.45;
            } else {
                ultimateChance *= 1.18;
            }
        } else if (ultimateType === 'deathRay') {
            if (target.isBlocking) {
                ultimateChance *= 0.9;
            } else {
                ultimateChance *= 1.2;
            }
        }

        if (ultimateIsZone && cpuKey === 'cecia') {
            ultimateChance *= 1.25;
        }

        if (ultimateRefreshThrows && (cpu.throwAmmo || 0) <= 0) {
            // Kenneth: ult becomes more valuable when it refills throws.
            ultimateChance *= 1.7;
        }

        ultimateChance = clamp(ultimateChance, 0, 0.4);
        if (canUltimate && inUltimateRange && rng() < ultimateChance) {
            cpuPlan.attack = 'ultimate';
            cpuPlan.attackFrames = 2;
        }

        // Ranged pressure (sim)
        const canThrow = cpu.throwAmmo > 0 && !cpu.isAttacking && !cpu.isJumping && !cpuPlan.attack && prefs.throwMult > 0;
        const throwMaxRange = prefs.throwMaxRange;
        const inThrowRange = distance >= 140 && distance <= throwMaxRange;
        if (canThrow && inThrowRange) {
            const denom = Math.max(1, (throwMaxRange - 140));
            const longRangeFactor = clamp((distance - 140) / denom, 0, 1);
            const throwBias = profile.throwChance * (0.85 + 1.25 * longRangeFactor) * prefs.throwMult;
            const throwChance = clamp(throwBias, 0, 0.85);
            if (rng() < throwChance) {
                cpuPlan.attack = 'throw';
                cpuPlan.attackFrames = 3;
            }
        }

        if (!cpuPlan.attack && !cpu.isAttacking && rng() < (profile.attackChance * prefs.aggressionMult) && distance < 185) {
            const roll = rng();
            if (roll < profile.throwChance && cpu.throwAmmo > 0) {
                cpuPlan.attack = 'throw';
                cpuPlan.attackFrames = 3;
            } else if (cpu.isJumping && roll < profile.throwChance + profile.freeFallChance) {
                cpuPlan.attack = 'freefall';
                cpuPlan.attackFrames = 3;
            } else if (roll < 0.6) {
                cpuPlan.attack = 'punch';
                cpuPlan.attackFrames = 2;
            } else {
                cpuPlan.attack = 'kick';
                cpuPlan.attackFrames = 2;
            }
        }

        if (distance > 210 && cpu.dashCooldown === 0 && rng() < (profile.dashChance * prefs.moveMult)) {
            const dashDirection = targetToRight ? 1 : -1;
            cpu.performDash(dashDirection * 15);
        }

        // Zoners/disruptors: if we're too close, sometimes dash away to reset spacing.
        if ((cpuKey === 'kenneth' || cpuKey === 'gibson') && distance < (prefs.preferMinDistance - 25) && cpu.dashCooldown === 0 && rng() < (0.18 * prefs.moveMult)) {
            const away = targetToRight ? -1 : 1;
            cpu.performDash(away * 15);
        }
    }

    clearFighterInputsForSim(cpu);

    const c = cpu.controls;

    if (cpuPlan.block && !cpu.isJumping) {
        setFighterControlForSim(cpu, c.down, true);
        return;
    }

    if (cpuPlan.move !== 0) {
        const moveToward = cpuPlan.move > 0;
        const desiredWorldDirection = moveToward ? (targetToRight ? 1 : -1) : (targetToRight ? -1 : 1);
        const cpuForwardDirection = getForwardDirectionBySide(c.isPlayer1);
        const controlToPress = desiredWorldDirection === cpuForwardDirection ? c.forward : c.back;
        setFighterControlForSim(cpu, controlToPress, true);
    }

    if (cpuPlan.jump) {
        setFighterControlForSim(cpu, c.up, true);
        cpuPlan.jump = false;
    }

    if (cpuPlan.attackFrames > 0 && cpuPlan.attack) {
        if (cpuPlan.attack === 'punch') {
            setFighterControlForSim(cpu, c.punch, true);
        } else if (cpuPlan.attack === 'kick') {
            setFighterControlForSim(cpu, c.kick, true);
        } else if (cpuPlan.attack === 'throw') {
            cpu.facingRight = targetToRight;
            setFighterControlForSim(cpu, c.throw, true);
        } else if (cpuPlan.attack === 'ultimate') {
            cpu.facingRight = targetToRight;
            setFighterControlForSim(cpu, c.ultimate, true);
        } else if (cpuPlan.attack === 'freefall') {
            setFighterControlForSim(cpu, c.down, true);
            setFighterControlForSim(cpu, c.kick, true);
        }

        cpuPlan.attackFrames -= 1;
    }
}

function resetMatchForSim(p1Character, p2Character) {
    gameMode = 'cpu';
    cpuDifficulty = 'hard';
    gameSettings.mode = 'cpu';
    gameSettings.cpuDifficulty = 'hard';
    gameSettings.adaptiveDifficulty = false;
    gameSettings.player1Character = p1Character;
    gameSettings.player2Character = p2Character;

    // Clear transient state
    roundOver = false;
    gameRunning = true;
    gamePaused = false;
    gameFrameFx.hitstopFrames = 0;
    gameFrameFx.shakeFrames = 0;
    gameFrameFx.shakeMagnitude = 0;

    projectiles = [];
    hitEffects = [];
    damageNumbers = [];
    ultimateHazards = [];

    resetMatchStats();

    // Ensure canvas is sized
    if (typeof resizeCanvas === 'function') {
        resizeCanvas();
    }

    createPlayers();
}

function determineWinnerForSim() {
    if (!player1 || !player2) return 'draw';
    if (player1.health > player2.health) return 'player1';
    if (player2.health > player1.health) return 'player2';
    return 'draw';
}

async function runBalanceSimulation(opts = {}) {
    const matchesPerPair = Math.max(1, Number(opts.matchesPerPair || 10));
    const maxFramesPerMatch = Math.max(300, Number(opts.maxFramesPerMatch || 1800));
    const seed = Number(opts.seed || 1);
    const characterOrder = getCharacterOrderForBalanceSim();
    const rng = createSeededRng(seed);
    const cpuProfile = getCpuProfileByDifficulty('hard');

    const totals = {};
    const versus = {};
    for (const key of characterOrder) {
        totals[key] = { wins: 0, losses: 0, draws: 0, games: 0, avgWinFrames: 0, avgWinHp: 0, avgDmgDealt: 0 };
        versus[key] = {};
        for (const key2 of characterOrder) {
            versus[key][key2] = { wins: 0, losses: 0, draws: 0, games: 0 };
        }
    }

    const countPairs = (characterOrder.length * (characterOrder.length + 1)) / 2;
    let completedPairs = 0;

    const muteAudio = {
        playJump: audioManager.playJump,
        playHit: audioManager.playHit,
        playBlock: audioManager.playBlock,
        playParry: audioManager.playParry,
        playUltimate: audioManager.playUltimate,
        playThrow: audioManager.playThrow
    };
    audioManager.playJump = () => {};
    audioManager.playHit = () => {};
    audioManager.playBlock = () => {};
    audioManager.playParry = () => {};
    audioManager.playUltimate = () => {};
    audioManager.playThrow = () => {};

    isBalanceSimulationRunning = true;

    try {
        for (let i = 0; i < characterOrder.length; i++) {
            for (let j = i; j < characterOrder.length; j++) {
                const a = characterOrder[i];
                const b = characterOrder[j];

                for (let m = 0; m < matchesPerPair; m++) {
                    // Alternate sides within the 10 matches to reduce side/controls bias.
                    const swap = (m % 2 === 1);
                    const p1Key = swap ? b : a;
                    const p2Key = swap ? a : b;

                    resetMatchForSim(p1Key, p2Key);

                    const p1Plan = createCpuPlanForSim();
                    const p2Plan = createCpuPlanForSim();

                    // Run frames
                    let winner = 'draw';
                    let frames = 0;
                    for (frames = 0; frames < maxFramesPerMatch; frames++) {
                        if (!player1 || !player2) break;
                        if (player1.health <= 0 || player2.health <= 0) {
                            winner = determineWinnerForSim();
                            break;
                        }

                        updateCpuForSim(p1Plan, player1, player2, cpuProfile, rng);
                        updateCpuForSim(p2Plan, player2, player1, cpuProfile, rng);

                        player1.update();
                        player2.update();
                        updateProjectiles();
                        updateUltimateHazards();
                        checkCollisions();
                        checkProjectileCollisions();

                        // Clear held buttons to avoid sticky presses
                        clearFighterInputsForSim(player1);
                        clearFighterInputsForSim(player2);
                    }

                    if (winner === 'draw') {
                        winner = determineWinnerForSim();
                    }

                    const p1WinnerKey = p1Key;
                    const p2WinnerKey = p2Key;
                    const p1Won = winner === 'player1';
                    const p2Won = winner === 'player2';
                    const draw = winner === 'draw';

                    // Overall totals (by character, regardless of side)
                    const aTotals = totals[p1WinnerKey];
                    const bTotals = totals[p2WinnerKey];
                    aTotals.games += 1;
                    bTotals.games += 1;

                    // Damage dealt uses matchStats (per side)
                    aTotals.avgDmgDealt += matchStats.player1.damageDealt;
                    bTotals.avgDmgDealt += matchStats.player2.damageDealt;

                    if (draw) {
                        aTotals.draws += 1;
                        bTotals.draws += 1;
                    } else if (p1Won) {
                        aTotals.wins += 1;
                        bTotals.losses += 1;
                        aTotals.avgWinFrames += frames;
                        aTotals.avgWinHp += Math.max(0, player1.health);
                    } else if (p2Won) {
                        bTotals.wins += 1;
                        aTotals.losses += 1;
                        bTotals.avgWinFrames += frames;
                        bTotals.avgWinHp += Math.max(0, player2.health);
                    }

                    // Versus table
                    if (p1WinnerKey === p2WinnerKey) {
                        // Mirror matchup: store symmetric info in the single [a][a] cell.
                        // We treat each match as two "participations" so diagonal winRate stays ~50%.
                        const v = versus[p1WinnerKey][p2WinnerKey];
                        v.games += 2;
                        if (draw) {
                            v.draws += 2;
                        } else {
                            v.wins += 1;
                            v.losses += 1;
                        }
                    } else {
                        const v1 = versus[p1WinnerKey][p2WinnerKey];
                        const v2 = versus[p2WinnerKey][p1WinnerKey];
                        v1.games += 1;
                        v2.games += 1;
                        if (draw) {
                            v1.draws += 1;
                            v2.draws += 1;
                        } else if (p1Won) {
                            v1.wins += 1;
                            v2.losses += 1;
                        } else if (p2Won) {
                            v2.wins += 1;
                            v1.losses += 1;
                        }
                    }
                }

                completedPairs += 1;
                if (completedPairs % 3 === 0) {
                    await new Promise(r => setTimeout(r, 0));
                }
            }
        }
    } finally {
        isBalanceSimulationRunning = false;
        audioManager.playJump = muteAudio.playJump;
        audioManager.playHit = muteAudio.playHit;
        audioManager.playBlock = muteAudio.playBlock;
        audioManager.playParry = muteAudio.playParry;
        audioManager.playUltimate = muteAudio.playUltimate;
        audioManager.playThrow = muteAudio.playThrow;
    }

    // Finalize averages
    for (const key of characterOrder) {
        const t = totals[key];
        const winCount = Math.max(1, t.wins);
        t.avgWinFrames = t.wins > 0 ? (t.avgWinFrames / winCount) : 0;
        t.avgWinHp = t.wins > 0 ? (t.avgWinHp / winCount) : 0;
        t.avgDmgDealt = t.games > 0 ? (t.avgDmgDealt / t.games) : 0;
    }

    return {
        seed,
        matchesPerPair,
        maxFramesPerMatch,
        characters: characterOrder,
        totals,
        versus
    };
}

function formatBalanceSimReport(result) {
    const chars = result.characters;
    const totals = result.totals;
    const versus = result.versus;

    const abbrev = (key) => {
        const name = (CHARACTER_PROFILES[key]?.displayName || key).replace(/\s+/g, '');
        return name.slice(0, 4).toUpperCase().padEnd(4);
    };

    const lines = [];
    lines.push(`BALANCE SIM (CPU hard vs hard)  |  seed=${result.seed}  |  matchesPerPair=${result.matchesPerPair}  |  maxFrames=${result.maxFramesPerMatch}`);
    lines.push('');
    lines.push('Overall (by character):');
    lines.push('name        wins  losses draws games  winRate  avgWinTime(s)  avgWinHP  avgDmgDealt');
    for (const key of chars) {
        const t = totals[key];
        const winRate = t.games > 0 ? (t.wins / t.games) : 0;
        const name = (CHARACTER_PROFILES[key]?.displayName || key).padEnd(10);
        const avgWinSec = (t.avgWinFrames / 60).toFixed(1).padStart(12);
        lines.push(
            `${name}  ${String(t.wins).padStart(4)}  ${String(t.losses).padStart(6)}  ${String(t.draws).padStart(5)}  ${String(t.games).padStart(5)}  ${(winRate * 100).toFixed(1).padStart(6)}%  ${avgWinSec}  ${t.avgWinHp.toFixed(1).padStart(7)}  ${t.avgDmgDealt.toFixed(1).padStart(10)}`
        );
    }

    lines.push('');
    lines.push('Versus winRate% (row character vs column character, includes mirror):');
    lines.push(`      ${chars.map(k => abbrev(k).padStart(6)).join('')}`);
    for (const rowKey of chars) {
        let row = `${abbrev(rowKey)} `;
        row = row.padEnd(6);
        for (const colKey of chars) {
            const cell = versus?.[rowKey]?.[colKey];
            const pct = cell?.games ? ((cell.wins / cell.games) * 100).toFixed(1) : '0.0';
            row += pct.padStart(6);
        }
        lines.push(row);
    }

    lines.push('');
    lines.push('Notes: Each unordered pair plays N matches, alternating sides each match to reduce P1/P2 controls bias. Mirror matchups are still meaningful but inherently symmetric.');
    return lines.join('\n');
}

function createWoodAttackPlan() {
    return {
        usedUltimate: false,
        postUltimateWaitFrames: 0
    };
}

function createWoodDefensePlan() {
    return {
        blockCooldownFrames: 0,
        blockHoldFrames: 0
    };
}

function hasActiveProjectilesForOwner(ownerIsPlayer1) {
    return projectiles.some(projectile => projectile && projectile.active && projectile.ownerIsPlayer1 === ownerIsPlayer1);
}

function updateWoodAttackerForSim(plan, attacker, defender, rng) {
    if (!plan || !attacker || !defender) return;
    clearFighterInputsForSim(attacker);

    const attackerControls = attacker.controls;
    const distance = Math.abs(defender.x - attacker.x);
    const targetToRight = defender.x > attacker.x;
    attacker.facingRight = targetToRight;

    if (plan.postUltimateWaitFrames > 0) {
        plan.postUltimateWaitFrames--;
        return;
    }

    if (attacker.isAttacking || attacker.isKnockedDown || attacker.isRecovering || attacker.isGuardBroken) {
        return;
    }

    if (attacker.attackCooldownFrames > 0) {
        return;
    }

    if (attacker.throwAmmo > 0) {
        attacker.performThrow();
        attacker.throwAmmo = Math.max(0, attacker.throwAmmo - 1);
        return;
    }

    if (!plan.usedUltimate && attacker.ultimate >= attacker.maxUltimate) {
        attacker.performUltimate();
        plan.usedUltimate = true;
        return;
    }

    if (distance > 150) {
        const control = targetToRight ? attackerControls.forward : attackerControls.back;
        setFighterControlForSim(attacker, control, true);
        return;
    }

    const preferKick = distance > 85 || rng() < 0.5;
    if (preferKick) {
        attacker.performAttack('kick', 18, 3.4, 30);
    } else {
        attacker.performAttack('punch', 15, 2.8, 25);
    }
}

function updateWoodDefenderForSim(plan, defender, attacker, rng) {
    if (!plan || !defender || !attacker) return;
    clearFighterInputsForSim(defender);

    if (defender.isKnockedDown || defender.isRecovering || defender.isGuardBroken) {
        return;
    }

    if (plan.blockHoldFrames > 0) {
        setFighterControlForSim(defender, defender.controls.down, true);
        plan.blockHoldFrames--;
        return;
    }

    if (plan.blockCooldownFrames > 0) {
        plan.blockCooldownFrames--;
        return;
    }

    const distance = Math.abs(attacker.x - defender.x);
    const blockChance = distance < 220 ? 0.32 : 0.14;
    if (rng() < blockChance) {
        plan.blockHoldFrames = 10 + Math.floor(rng() * 14);
        plan.blockCooldownFrames = 45 + Math.floor(rng() * 75);
        setFighterControlForSim(defender, defender.controls.down, true);
    } else {
        plan.blockCooldownFrames = 12 + Math.floor(rng() * 24);
    }
}

async function runWoodBalanceSimulation(opts = {}) {
    const matchesPerPair = Math.max(1, Number(opts.matchesPerPair || 1));
    const maxFramesPerMatch = Math.max(180, Number(opts.maxFramesPerMatch || 2400));
    const postUltimateWaitFrames = Math.max(30, Number(opts.postUltimateWaitFrames || 120));
    const seed = Number(opts.seed || 1);
    const characterOrder = getCharacterOrderForBalanceSim();
    const rng = createSeededRng(seed);

    const totals = {};
    const versus = {};
    for (const key of characterOrder) {
        totals[key] = { wins: 0, losses: 0, draws: 0, games: 0, damageDealt: 0, finalHp: 0, samples: 0 };
        versus[key] = {};
        for (const key2 of characterOrder) {
            versus[key][key2] = { games: 0, damageDealt: 0, finalHp: 0, wins: 0, losses: 0, draws: 0 };
        }
    }

    const muteAudio = {
        playJump: audioManager.playJump,
        playHit: audioManager.playHit,
        playBlock: audioManager.playBlock,
        playParry: audioManager.playParry,
        playUltimate: audioManager.playUltimate,
        playThrow: audioManager.playThrow
    };
    audioManager.playJump = () => {};
    audioManager.playHit = () => {};
    audioManager.playBlock = () => {};
    audioManager.playParry = () => {};
    audioManager.playUltimate = () => {};
    audioManager.playThrow = () => {};

    isBalanceSimulationRunning = true;

    try {
        for (let i = 0; i < characterOrder.length; i++) {
            for (let j = 0; j < characterOrder.length; j++) {
                const attackerKey = characterOrder[i];
                const defenderKey = characterOrder[j];

                for (let m = 0; m < matchesPerPair; m++) {
                    resetMatchForSim(attackerKey, defenderKey);

                    const attacker = player1;
                    const defender = player2;
                    const attackerPlan = createWoodAttackPlan();
                    const defenderPlan = createWoodDefensePlan();

                    let frames = 0;
                    for (frames = 0; frames < maxFramesPerMatch; frames++) {
                        if (!player1 || !player2) break;
                        if (player1.health <= 0 || player2.health <= 0) break;

                        updateWoodAttackerForSim(attackerPlan, attacker, defender, rng);
                        updateWoodDefenderForSim(defenderPlan, defender, attacker, rng);

                        player1.update();
                        player2.update();
                        updateProjectiles();
                        updateUltimateHazards();
                        checkCollisions();
                        checkProjectileCollisions();

                        if (attackerPlan.usedUltimate && !attacker.isAttacking && !hasActiveProjectilesForOwner(attacker.controls.isPlayer1)) {
                            if (attackerPlan.postUltimateWaitFrames <= 0) {
                                attackerPlan.postUltimateWaitFrames = postUltimateWaitFrames;
                            } else {
                                attackerPlan.postUltimateWaitFrames--;
                                if (attackerPlan.postUltimateWaitFrames <= 0) {
                                    break;
                                }
                            }
                        }

                        clearFighterInputsForSim(player1);
                        clearFighterInputsForSim(player2);
                    }

                    const attackerFinalHp = Math.max(0, defender.health);
                    const attackerDamage = Math.max(0, defender.maxHealth - attackerFinalHp);
                    const defenderFinalHp = Math.max(0, attacker.health);
                    const defenderDamage = Math.max(0, attacker.maxHealth - defenderFinalHp);

                    const attackerTotals = totals[attackerKey];
                    attackerTotals.samples += 1;
                    attackerTotals.damageDealt += attackerDamage;
                    attackerTotals.finalHp += attackerFinalHp;

                    const cell = versus[attackerKey][defenderKey];
                    cell.games += 1;
                    cell.damageDealt += attackerDamage;
                    cell.finalHp += attackerFinalHp;
                }
            }
        }
    } finally {
        isBalanceSimulationRunning = false;
        audioManager.playJump = muteAudio.playJump;
        audioManager.playHit = muteAudio.playHit;
        audioManager.playBlock = muteAudio.playBlock;
        audioManager.playParry = muteAudio.playParry;
        audioManager.playUltimate = muteAudio.playUltimate;
        audioManager.playThrow = muteAudio.playThrow;
    }

    for (const key of characterOrder) {
        const t = totals[key];
        const samples = Math.max(1, t.samples);
        t.avgDamageDealt = t.damageDealt / samples;
        t.avgFinalHp = t.finalHp / samples;
    }

    for (let i = 0; i < characterOrder.length; i++) {
        for (let j = i; j < characterOrder.length; j++) {
            const a = characterOrder[i];
            const b = characterOrder[j];
            const aTotals = totals[a];
            const bTotals = totals[b];
            const aCell = versus[a][b];
            const bCell = versus[b][a];

            aTotals.games += 1;
            if (i !== j) {
                bTotals.games += 1;
            }

            if (i === j) {
                aTotals.draws += 1;
                aCell.draws += 1;
                continue;
            }

            const aDamage = aCell.games ? (aCell.damageDealt / aCell.games) : 0;
            const bDamage = bCell.games ? (bCell.damageDealt / bCell.games) : 0;

            if (aDamage > bDamage) {
                aTotals.wins += 1;
                bTotals.losses += 1;
                aCell.wins += 1;
                bCell.losses += 1;
            } else if (bDamage > aDamage) {
                bTotals.wins += 1;
                aTotals.losses += 1;
                bCell.wins += 1;
                aCell.losses += 1;
            } else {
                aTotals.draws += 1;
                bTotals.draws += 1;
                aCell.draws += 1;
                bCell.draws += 1;
            }
        }
    }

    return {
        seed,
        matchesPerPair,
        maxFramesPerMatch,
        postUltimateWaitFrames,
        characters: characterOrder,
        totals,
        versus
    };
}

function formatWoodBalanceReport(result) {
    const chars = result.characters;
    const totals = result.totals;
    const versus = result.versus;

    const abbrev = (key) => {
        const name = (CHARACTER_PROFILES[key]?.displayName || key).replace(/\s+/g, '');
        return name.slice(0, 4).toUpperCase().padEnd(4);
    };

    const lines = [];
    lines.push(`WOOD TEST (CPU offense vs wood defense)  |  seed=${result.seed}  |  matchesPerPair=${result.matchesPerPair}  |  maxFrames=${result.maxFramesPerMatch}`);
    lines.push(`Attack wait after ultimate: ${result.postUltimateWaitFrames} frames`);
    lines.push('');
    lines.push('Offense summary:');
    lines.push('name        wins  losses draws games  pairWinRate  avgDamage  avgEnemyHpLeft');
    for (const key of chars) {
        const t = totals[key];
        const winRate = t.games > 0 ? (t.wins / t.games) : 0;
        const name = (CHARACTER_PROFILES[key]?.displayName || key).padEnd(10);
        lines.push(
            `${name}  ${String(t.wins).padStart(4)}  ${String(t.losses).padStart(6)}  ${String(t.draws).padStart(5)}  ${String(t.games).padStart(5)}  ${(winRate * 100).toFixed(1).padStart(10)}%  ${t.avgDamageDealt.toFixed(1).padStart(9)}  ${t.avgFinalHp.toFixed(1).padStart(13)}`
        );
    }

    lines.push('');
    lines.push('Defense summary:');
    lines.push('name        avgHpLeft  avgDamageTaken');
    for (const defenderKey of chars) {
        let hpSum = 0;
        let damageSum = 0;
        let games = 0;
        for (const attackerKey of chars) {
            const cell = versus?.[attackerKey]?.[defenderKey];
            if (!cell || !cell.games) continue;
            hpSum += cell.finalHp;
            damageSum += cell.damageDealt;
            games += cell.games;
        }
        const avgHpLeft = games > 0 ? hpSum / games : 0;
        const avgDamageTaken = games > 0 ? damageSum / games : 0;
        const name = (CHARACTER_PROFILES[defenderKey]?.displayName || defenderKey).padEnd(10);
        lines.push(`${name}  ${avgHpLeft.toFixed(1).padStart(9)}  ${avgDamageTaken.toFixed(1).padStart(14)}`);
    }

    lines.push('');
    lines.push('Performance matrix: avg final defender HP after row character attacks column character (lower is better):');
    lines.push(`      ${chars.map(k => abbrev(k).padStart(6)).join('')}`);
    for (const rowKey of chars) {
        let row = `${abbrev(rowKey)} `;
        row = row.padEnd(6);
        for (const colKey of chars) {
            const cell = versus?.[rowKey]?.[colKey];
            const hp = cell?.games ? (cell.finalHp / cell.games) : 0;
            row += hp.toFixed(1).padStart(6);
        }
        lines.push(row);
    }

    lines.push('');
    lines.push('Pair result rule: the attacker who leaves the defender with less HP wins the round.');
    return lines.join('\n');
}

async function maybeRunBalanceSimulationFromUrl() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('balanceSim') !== '1') return;

    const { body } = createOverlayPanel('Running Balance Simulation…');
    body.textContent = 'Starting… (this may take a few minutes for 780 matches)\n';

    const seed = Number(params.get('seed') || 1);
    const matchesPerPair = Number(params.get('matches') || 10);
    const maxFramesPerMatch = Number(params.get('maxFrames') || 1800);

    const startedAt = performance.now();
    const result = await runBalanceSimulation({ seed, matchesPerPair, maxFramesPerMatch });
    const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);

    const report = formatBalanceSimReport(result);
    body.textContent = report + `\n\nElapsed: ${elapsed}s\n`;
    console.log(report);
    console.log('Raw result JSON:', result);

    // Offer quick download
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `balance-sim-seed${seed}.json`;
    a.textContent = 'Download JSON';
    a.style.display = 'inline-block';
    a.style.marginTop = '10px';
    a.style.color = '#ffd700';
    a.style.textDecoration = 'underline';
    body.parentElement.appendChild(a);
}

async function maybeRunWoodSimulationFromUrl() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('woodSim') !== '1') return;

    const { body } = createOverlayPanel('Running CPU vs Wood Simulation…');
    body.textContent = 'Starting wood simulation...\n';

    const seed = Number(params.get('seed') || 1);
    const matchesPerPair = Math.max(1, Number(params.get('matches') || 1));
    const maxFramesPerMatch = Math.max(180, Number(params.get('maxFrames') || 2400));
    const postUltimateWaitFrames = Math.max(30, Number(params.get('waitAfterUltimate') || 120));

    const startedAt = performance.now();
    const result = await runWoodBalanceSimulation({ seed, matchesPerPair, maxFramesPerMatch, postUltimateWaitFrames });
    const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);

    const report = formatWoodBalanceReport(result);
    body.textContent = report + `\n\nElapsed: ${elapsed}s\n`;
    console.log(report);
    console.log('Raw wood sim result JSON:', result);

    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wood-sim-seed${seed}.json`;
    a.textContent = 'Download JSON';
    a.style.display = 'inline-block';
    a.style.marginTop = '10px';
    a.style.color = '#ffd700';
    a.style.textDecoration = 'underline';
    body.parentElement.appendChild(a);
}

window.runWoodBalanceSimulation = runWoodBalanceSimulation;

// Initialize default selections
window.addEventListener('DOMContentLoaded', () => {
    loadSettings();
    loadPlayerProgress();
    gameMode = gameSettings.mode || 'pvp';
    cpuDifficulty = gameSettings.cpuDifficulty || 'easy';

    audioManager.startBgm();

    showMenuScreen('main-menu-screen');
    updateHomeAuthUI();
    setAuthTab('login');
    updateOnePlayerScreenModeUI();

    applySavedMenuSelections();

    // Initialize settings sliders and control buttons
    const musicSlider = document.getElementById('music-volume');
    const sfxSlider = document.getElementById('sfx-volume');
    if (musicSlider) {
        musicSlider.value = gameSettings.musicVolume;
        musicSlider.addEventListener('input', (event) => updateMusicVolume(event.target.value));
        updateMusicVolume(gameSettings.musicVolume);
    }
    if (sfxSlider) {
        sfxSlider.value = gameSettings.sfxVolume;
        sfxSlider.addEventListener('input', (event) => updateSfxVolume(event.target.value));
        updateSfxVolume(gameSettings.sfxVolume);
    }
    renderControlSettings();
    renderProgressSummary();
    renderPerformanceReport();
    renderTrainingStatsPanel();
    dismissTrainingCharacterReselectModal();
    updateTrainingReselectInMatchButton();
    
    // Set default preview images
    setTimeout(() => {
        setCharacterPreview('p1-preview', gameSettings.player1Character);
        setCharacterPreview('p2-preview', gameSettings.player2Character);
        setCharacterPreview('p1-preview-solo', gameSettings.player1Character);
        setCharacterPreview('p2-preview-solo', gameSettings.player2Character);
    }, 100);

    // Optional: run headless balance simulation via URL
    // Example: http://localhost:5173/?balanceSim=1&seed=1&matches=10&maxFrames=1800
    maybeRunBalanceSimulationFromUrl();
    // Optional: run CPU-vs-wood attack rounds via URL
    // Example: http://localhost:5173/?woodSim=1&seed=1&matches=1&maxFrames=2400&waitAfterUltimate=120
    maybeRunWoodSimulationFromUrl();
});

function toggleQuickMute() {
    if (typeof audioManager === 'undefined' || !audioManager || typeof audioManager.toggleMute !== 'function') {
        return;
    }
    const muted = audioManager.toggleMute();
    const btn = document.getElementById('hud-mute-btn');
    if (btn) {
        btn.textContent = muted ? '🔇' : '🔊';
        btn.title = muted ? 'Unmute Audio' : 'Mute Audio';
    }
}

// =========================================================================
// BETA 2.0 ARCADE REVAMP MODE
// =========================================================================
let beta2VisualsEnabled = false;

function setBeta2Visuals(enabled) {
    beta2VisualsEnabled = Boolean(enabled);
    const crt = document.getElementById('beta2-crt-overlay');
    const container = document.getElementById('game-container');
    if (crt) crt.style.display = beta2VisualsEnabled ? 'block' : 'none';
    if (container) container.classList.toggle('beta2-arcade-theme', beta2VisualsEnabled);
}

function openBeta2Mode() {
    setBeta2Visuals(true);
    if (typeof audioManager !== 'undefined' && audioManager && typeof audioManager.playUiClick === 'function') {
        audioManager.playUiClick();
    }
    if (typeof openOnePlayerSetup === 'function') {
        openOnePlayerSetup();
    }
}

function drawBeta2StageAtmosphere() {
    const groundY = getGroundY();
    const now = performance.now() * 0.001;

    ctx.save();
    // Subtle dark atmospheric tint for neon contrast
    ctx.fillStyle = 'rgba(7, 8, 17, 0.22)';
    ctx.fillRect(0, 0, canvas.width, groundY);

    // Neon floor edge line
    const grad = ctx.createLinearGradient(0, groundY, canvas.width, groundY);
    grad.addColorStop(0, '#00f0ff');
    grad.addColorStop(0.5, '#ffd000');
    grad.addColorStop(1, '#ff2a85');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3;
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    ctx.lineTo(canvas.width, groundY);
    ctx.stroke();

    // Ambient floating neon embers
    ctx.shadowBlur = 0;
    for (let i = 0; i < 14; i++) {
        const px = ((i * 97 + now * (18 + (i % 4) * 6)) % (canvas.width + 40)) - 20;
        const py = groundY - 30 - ((i * 53 + Math.sin(now * 1.4 + i) * 28) % 260);
        ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 240, 255, 0.35)' : 'rgba(255, 42, 133, 0.35)';
        ctx.fillRect(px, py, 3, 3);
    }
    ctx.restore();
}
