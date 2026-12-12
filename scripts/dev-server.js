const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Server } = require('socket.io');

const port = Number(process.env.PORT || 8000);
const root = path.resolve(__dirname, '..');

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4'
};

function resolvePath(urlPath) {
  const sanitized = decodeURIComponent(urlPath.split('?')[0]);
  const relativePath = sanitized === '/' ? '/index.html' : sanitized;
  const absolutePath = path.join(root, relativePath);
  if (!absolutePath.startsWith(root)) {
    return null;
  }
  return absolutePath;
}

const server = http.createServer((req, res) => {
  const filePath = resolvePath(req.url || '/');
  if (!filePath) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (statErr, stats) => {
    let targetPath = filePath;
    if (!statErr && stats.isDirectory()) {
      targetPath = path.join(filePath, 'index.html');
    }

    fs.readFile(targetPath, (readErr, data) => {
      if (readErr) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(targetPath).toLowerCase();
      const contentType = mimeTypes[ext] || 'application/octet-stream';
      const isHtml = ext === '.html';
      const isMedia = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.mp3', '.m4a'].includes(ext);
      const cacheControl = isHtml
        ? 'no-cache'
        : (isMedia ? 'public, max-age=86400' : 'public, max-age=3600');

      const compressible = ['.html', '.js', '.css', '.json', '.svg'].includes(ext);
      const acceptEncoding = String(req.headers['accept-encoding'] || '');

      if (compressible && acceptEncoding.includes('gzip') && data.length > 1024) {
        zlib.gzip(data, (zipErr, compressed) => {
          if (zipErr) {
            res.writeHead(200, {
              'Content-Type': contentType,
              'Cache-Control': cacheControl
            });
            res.end(data);
            return;
          }
          res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Encoding': 'gzip',
            'Vary': 'Accept-Encoding',
            'Cache-Control': cacheControl
          });
          res.end(compressed);
        });
        return;
      }

      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': cacheControl
      });
      res.end(data);
    });
  });
});
const io = new Server(server);

const BACKGROUND_CHOICES = ['peak', 'sundial', 'LSK', 'shawNight'];

function selectRandomBackground() {
  return BACKGROUND_CHOICES[Math.floor(Math.random() * BACKGROUND_CHOICES.length)];
}

const rooms = new Map();
let nextRoomSequence = 1;
const leaderboardFilePath = path.join(root, 'data', 'leaderboard.json');

function loadLeaderboardBoard() {
  try {
    const raw = fs.readFileSync(leaderboardFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    return {};
  }
}

let leaderboardSaveTimer = null;
function saveLeaderboardBoard(board) {
  if (leaderboardSaveTimer) {
    clearTimeout(leaderboardSaveTimer);
  }
  const snapshot = `${JSON.stringify(board || {}, null, 2)}\n`;
  leaderboardSaveTimer = setTimeout(() => {
    leaderboardSaveTimer = null;
    fs.promises.writeFile(leaderboardFilePath, snapshot, 'utf8').catch(() => {
      // Ignore write errors in dev server
    });
  }, 150);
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

function isRankableName(name) {
  const n = String(name || '').trim();
  if (!n) return false;
  if (/^cpu\b/i.test(n)) return false;
  if (/^player\s*1$/i.test(n)) return false;
  if (/^player\s*2$/i.test(n)) return false;
  if (/^you$/i.test(n)) return false;
  if (/^opponent$/i.test(n)) return false;
  return true;
}

let leaderboardBoard = loadLeaderboardBoard();

function broadcastLeaderboard() {
  io.sockets.sockets.forEach(socket => {
    socket.emit('leaderboardUpdate', { board: leaderboardBoard });
  });
}

function submitMatchResult(matchStats) {
  if (!matchStats || typeof matchStats !== 'object') return;

  const p1Name = normalizeUsername(matchStats.player1?.name);
  const p2Name = normalizeUsername(matchStats.player2?.name);
  const mark = (name, didWin, didLose, characterKey) => {
    if (!name || !isRankableName(name)) return;
    const entry = ensureLeaderboardEntry(leaderboardBoard, name);
    if (!entry) return;
    entry.matches += 1;
    if (didWin) entry.wins += 1;
    if (didLose) entry.losses += 1;
    entry.lastPlayedAt = Date.now();
    entry.lastCharacterKey = characterKey || null;
  };

  const w = matchStats.winner;
  if (w === 'player1') {
    mark(p1Name, true, false, matchStats.player1?.characterKey);
    mark(p2Name, false, true, matchStats.player2?.characterKey);
  } else if (w === 'player2') {
    mark(p1Name, false, true, matchStats.player1?.characterKey);
    mark(p2Name, true, false, matchStats.player2?.characterKey);
  } else if (w === 'cpu') {
    mark(p1Name, false, true, matchStats.player1?.characterKey);
  } else {
    mark(p1Name, false, false, matchStats.player1?.characterKey);
    mark(p2Name, false, false, matchStats.player2?.characterKey);
  }

  saveLeaderboardBoard(leaderboardBoard);
  broadcastLeaderboard();
}

function normalizeUsername(value) {
  return String(value || '').trim().slice(0, 16) || null;
}

function createRoomId() {
  const id = `room_${String(nextRoomSequence).padStart(3, '0')}`;
  nextRoomSequence += 1;
  return id;
}

function getRoomStatus(room) {
  if (!room) return 'waiting';
  if (room.phase === 'playing') return 'playing';
  if (room.players.length >= 2) return 'full';
  return 'waiting';
}

function serializeRoom(room) {
  if (!room) return null;
  return {
    id: room.id,
    status: getRoomStatus(room),
    phase: room.phase,
    passwordProtected: !!room.password,
    playerCount: room.players.length,
    maxPlayers: 2,
    createdAt: room.createdAt,
    players: room.players.map((player, index) => ({
      id: player.id,
      username: player.username,
      ready: !!player.ready,
      characterReady: !!player.characterReady,
      character: player.character || 'desmond',
      role: index === 0 ? 'p1' : 'p2'
    }))
  };
}

function getRoomSummaries() {
  return Array.from(rooms.values())
    .map(serializeRoom)
    .sort((a, b) => {
      const order = { waiting: 0, full: 1, playing: 2 };
      if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
      return a.createdAt - b.createdAt;
    });
}

function emitRoomListToSocket(socket) {
  const room = socket.roomId ? rooms.get(socket.roomId) : null;
  socket.emit('roomListUpdate', {
    rooms: getRoomSummaries(),
    currentRoom: serializeRoom(room),
    currentRoomId: socket.roomId || null,
    roomRole: socket.roomRole || null
  });
}

function broadcastRoomLists() {
  io.sockets.sockets.forEach(socket => emitRoomListToSocket(socket));
}

function attachSocketToRoom(socket, room, roleIndex) {
  if (!room || room.players.length >= 2) return null;

  const role = roleIndex === 0 ? 'p1' : 'p2';
  const player = {
    id: socket.id,
    username: socket.username || (role === 'p1' ? 'Player 1' : 'Player 2'),
    ready: false,
    characterReady: false,
    character: 'desmond'
  };

  room.players.push(player);
  socket.join(room.id);
  socket.roomId = room.id;
  socket.roomRole = role;
  socket.emit('roomJoined', {
    room: serializeRoom(room),
    roomId: room.id,
    role,
    myName: player.username
  });
  broadcastRoomLists();
  return player;
}

function resetRoomToLobby(room) {
  if (!room) return;
  room.phase = 'lobby';
  room.players.forEach(player => {
    player.ready = false;
    player.characterReady = false;
  });
}

function removeSocketFromRoom(socket, options = {}) {
  const roomId = socket.roomId;
  if (!roomId) return null;

  const room = rooms.get(roomId);
  socket.leave(roomId);
  socket.roomId = null;
  socket.roomRole = null;

  if (!room) {
    return null;
  }

  const playerIndex = room.players.findIndex(player => player.id === socket.id);
  if (playerIndex >= 0) {
    room.players.splice(playerIndex, 1);
  }

  if (room.players.length === 0) {
    rooms.delete(room.id);
  } else {
    resetRoomToLobby(room);
    if (options.notifyOpponent) {
      socket.to(room.id).emit('opponentDisconnected');
    }
  }

  broadcastRoomLists();
  return room;
}

function findQuickJoinRoom() {
  const candidates = Array.from(rooms.values()).filter(room => {
    return room.phase !== 'playing' && room.players.length < 2 && !room.password;
  });
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function createRoomForSocket(socket, password = '') {
  removeSocketFromRoom(socket, { silent: true });

  const room = {
    id: createRoomId(),
    password: password || '',
    phase: 'lobby',
    background: selectRandomBackground(),
    matchSequence: 0,
    players: [],
    createdAt: Date.now()
  };
  rooms.set(room.id, room);
  attachSocketToRoom(socket, room, 0);
  return room;
}

function joinRoomById(socket, roomId, password = '') {
  const room = rooms.get(roomId);
  if (!room) {
    socket.emit('roomJoinError', { message: 'Room not found.' });
    return null;
  }
  if (room.phase === 'playing' || room.players.length >= 2) {
    socket.emit('roomJoinError', { message: 'Room is full.' });
    return null;
  }
  if (room.password && room.password !== password) {
    socket.emit('roomJoinError', { message: 'Wrong room password.' });
    return null;
  }

  removeSocketFromRoom(socket, { silent: true });
  attachSocketToRoom(socket, room, 1);
  return room;
}

function maybeStartCharacterSelect(room) {
  if (!room || room.phase !== 'lobby') return;
  if (room.players.length !== 2) return;
  if (!room.players.every(player => player.ready)) return;

  room.phase = 'select';
  io.to(room.id).emit('roomBattleReady', { room: serializeRoom(room) });
  broadcastRoomLists();
}

function maybeStartMatch(room) {
  if (!room || room.phase !== 'select') return;
  if (room.players.length !== 2) return;
  if (!room.players.every(player => player.characterReady)) return;

  room.phase = 'playing';
  room.matchSequence = (room.matchSequence || 0) + 1;
  room.matchToken = `${room.id}:${room.matchSequence}`;
  io.to(room.id).emit('gameStartWithCharacters', {
    roundSeq: room.matchSequence,
    matchToken: room.matchToken,
    p1Character: room.players[0].character,
    p2Character: room.players[1].character,
    p1Name: room.players[0].username,
    p2Name: room.players[1].username,
    background: room.background || 'peak'
  });
  room.players.forEach(player => {
    player.ready = false;
    player.characterReady = false;
  });
  broadcastRoomLists();
}

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);
  emitRoomListToSocket(socket);
  socket.emit('leaderboardUpdate', { board: leaderboardBoard });

  socket.on('roomListRequest', (payload) => {
    socket.username = normalizeUsername(payload?.username) || socket.username || null;
    emitRoomListToSocket(socket);
  });

  socket.on('leaderboardRequest', () => {
    socket.emit('leaderboardUpdate', { board: leaderboardBoard });
  });

  socket.on('pingCheck', (clientTs) => {
    socket.emit('pongCheck', clientTs);
  });

  socket.on('joinMatchmaking', (payload) => {
    socket.username = normalizeUsername(payload?.username) || socket.username || null;
    const room = findQuickJoinRoom() || createRoomForSocket(socket, '');
    if (room.players.length === 1 && room.players[0].id === socket.id) {
      broadcastRoomLists();
      return;
    }
    if (room) {
      joinRoomById(socket, room.id, '');
    }
  });

  socket.on('quickJoinRoom', (payload) => {
    socket.username = normalizeUsername(payload?.username) || socket.username || null;
    const room = findQuickJoinRoom();
    if (room) {
      joinRoomById(socket, room.id, '');
      return;
    }
    createRoomForSocket(socket, '');
    broadcastRoomLists();
  });

  socket.on('createRoom', (payload) => {
    socket.username = normalizeUsername(payload?.username) || socket.username || null;
    const password = String(payload?.password || '').trim();
    createRoomForSocket(socket, password);
    broadcastRoomLists();
  });

  socket.on('joinRoom', (payload) => {
    socket.username = normalizeUsername(payload?.username) || socket.username || null;
    const roomId = String(payload?.roomId || '').trim();
    const password = String(payload?.password || '').trim();
    if (!roomId) {
      socket.emit('roomJoinError', { message: 'Room not found.' });
      return;
    }
    joinRoomById(socket, roomId, password);
    broadcastRoomLists();
  });

  socket.on('leaveRoom', () => {
    removeSocketFromRoom(socket, { notifyOpponent: true });
    emitRoomListToSocket(socket);
  });

  socket.on('setRoomReady', (payload) => {
    const room = socket.roomId ? rooms.get(socket.roomId) : null;
    if (!room) return;
    const player = room.players.find(entry => entry.id === socket.id);
    if (!player) return;
    player.ready = !!payload?.ready;
    broadcastRoomLists();
    maybeStartCharacterSelect(room);
  });

  socket.on('characterSelectReady', (data) => {
    const room = socket.roomId ? rooms.get(socket.roomId) : null;
    if (!room) return;
    const player = room.players.find(entry => entry.id === socket.id);
    if (!player) return;

    player.character = String(data?.character || 'desmond').trim() || 'desmond';
    player.characterReady = true;
    socket.to(socket.roomId).emit('opponentReadyStatus', { ready: true });
    broadcastRoomLists();
    maybeStartMatch(room);
  });

  // Relay positional and input data
  socket.on('playerState', (data) => {
    socket.rooms.forEach(room => {
      if (room !== socket.id) {
        socket.to(room).emit('opponentState', data);
      }
    });
  });

  socket.on('playerInput', (data) => {
    socket.rooms.forEach(room => {
      if (room !== socket.id) {
        socket.to(room).emit('opponentInput', data);
      }
    });
  });

  socket.on('gameOverAction', (data) => {
    const roomId = socket.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    room.matchToken = null;
    if (!room) return;

    if (data?.type === 'room') {
      resetRoomToLobby(room);
      socket.to(roomId).emit('gameOverAction', data);
      broadcastRoomLists();
      return;
    }

    if (data?.type === 'home') {
      socket.to(roomId).emit('gameOverAction', data);
      removeSocketFromRoom(socket, { notifyOpponent: true });
      emitRoomListToSocket(socket);
      return;
    }

    socket.to(roomId).emit('gameOverAction', data);
  });

  socket.on('pauseToggle', (data) => {
    const roomId = socket.roomId;
    if (!roomId) return;
    socket.to(roomId).emit('pauseToggle', data);
  });

  socket.on('submitMatchResult', (payload) => {
    if (socket.roomRole !== 'p1') return;
    submitMatchResult(payload?.matchStats);
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    removeSocketFromRoom(socket, { notifyOpponent: true, silent: true });
    if (rooms.size > 0) {
      broadcastRoomLists();
    }
  });
});
server.listen(port, () => {
  console.log(`UST Fighter running at http://localhost:${port}`);
});
