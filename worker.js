// Cloudflare Worker + Durable Object for UST Fighter online rooms & WebSocket relay

const BACKGROUND_CHOICES = ['peak', 'sundial', 'LSK', 'shawNight'];

function selectRandomBackground() {
  return BACKGROUND_CHOICES[Math.floor(Math.random() * BACKGROUND_CHOICES.length)];
}

function normalizeUsername(name) {
  return String(name || '').trim().slice(0, 24);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' && request.headers.get('Upgrade') === 'websocket') {
      const id = env.GAME_LOBBY.idFromName('global-lobby');
      const stub = env.GAME_LOBBY.get(id);
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

export class GameRoomLobby {
  constructor(state) {
    this.state = state;
    this.sessions = new Map(); // socketId -> { ws, id, username, roomId }
    this.rooms = new Map();    // roomId -> room
    this.nextRoomSeq = 1;
    this.nextClientSeq = 1;
    this.leaderboard = {};
  }

  async fetch(request) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const id = `cf_${this.nextClientSeq++}`;
    const session = { ws: server, id, username: null, roomId: null };
    this.sessions.set(id, session);

    this.send(server, 'connect', { id });
    this.emitRoomListTo(session);
    this.send(server, 'leaderboardUpdate', { board: this.leaderboard });

    server.addEventListener('message', (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg && msg.event) {
          this.handleEvent(session, msg.event, msg.data);
        }
      } catch (e) {
        // Ignore malformed messages
      }
    });

    server.addEventListener('close', () => {
      this.leaveCurrentRoom(session);
      this.sessions.delete(id);
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  send(ws, event, data) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify({ event, data }));
    }
  }

  emitToRoom(roomId, event, data, excludeId = null) {
    const room = this.rooms.get(roomId);
    if (!room) return;
    for (const p of room.players) {
      if (excludeId && p.id === excludeId) continue;
      const s = this.sessions.get(p.id);
      if (s) this.send(s.ws, event, data);
    }
  }

  serializeRoom(room) {
    return {
      id: room.id,
      name: room.name,
      hasPassword: Boolean(room.password),
      status: room.status,
      playersCount: room.players.length,
      players: room.players.map((p) => ({
        id: p.id,
        username: p.username,
        role: p.role,
        ready: Boolean(p.ready)
      }))
    };
  }

  emitRoomListTo(session) {
    const list = Array.from(this.rooms.values()).map((r) => this.serializeRoom(r));
    this.send(session.ws, 'roomListUpdate', {
      rooms: list,
      currentRoomId: session.roomId || null
    });
  }

  broadcastRoomLists() {
    for (const session of this.sessions.values()) {
      this.emitRoomListTo(session);
    }
  }

  createRoomFor(session, password = '', name = '') {
    this.leaveCurrentRoom(session);
    const seq = this.nextRoomSeq++;
    const roomId = `room-${seq}`;
    const room = {
      id: roomId,
      name: String(name || '').trim() || `Room #${seq}`,
      password: String(password || ''),
      status: 'waiting',
      background: selectRandomBackground(),
      players: [{
        id: session.id,
        username: session.username || 'Player 1',
        role: 'player1',
        ready: false,
        characterReady: false,
        character: null
      }]
    };
    this.rooms.set(roomId, room);
    session.roomId = roomId;

    this.send(session.ws, 'role', { role: 'player1', roomId });
    this.send(session.ws, 'roomJoined', { room: this.serializeRoom(room), role: 'player1' });
    this.broadcastRoomLists();
    return room;
  }

  joinRoomFor(session, room, password = '') {
    if (!room) {
      this.send(session.ws, 'roomJoinError', { message: 'Room not found.' });
      return;
    }
    if (room.players.length >= 2) {
      this.send(session.ws, 'roomJoinError', { message: 'Room is full.' });
      return;
    }
    if (room.password && room.password !== String(password || '')) {
      this.send(session.ws, 'roomJoinError', { message: 'Wrong room password.' });
      return;
    }

    this.leaveCurrentRoom(session);
    const role = room.players.some((p) => p.role === 'player1') ? 'player2' : 'player1';
    room.players.push({
      id: session.id,
      username: session.username || (role === 'player1' ? 'Player 1' : 'Player 2'),
      role,
      ready: false,
      characterReady: false,
      character: null
    });
    session.roomId = room.id;

    this.send(session.ws, 'role', { role, roomId: room.id });
    this.send(session.ws, 'roomJoined', { room: this.serializeRoom(room), role });
    this.broadcastRoomLists();
  }

  leaveCurrentRoom(session) {
    if (!session.roomId) return;
    const room = this.rooms.get(session.roomId);
    session.roomId = null;
    if (!room) return;

    room.players = room.players.filter((p) => p.id !== session.id);
    if (room.players.length === 0) {
      this.rooms.delete(room.id);
    } else {
      room.status = 'waiting';
      room.players.forEach((p) => {
        p.ready = false;
        p.characterReady = false;
      });
      this.emitToRoom(room.id, 'opponentDisconnected', {});
    }
    this.broadcastRoomLists();
  }

  handleEvent(session, event, data) {
    switch (event) {
      case 'pingCheck':
        this.send(session.ws, 'pongCheck', data);
        break;

      case 'roomListRequest':
        session.username = normalizeUsername(data?.username) || session.username || null;
        this.emitRoomListTo(session);
        break;

      case 'leaderboardRequest':
        this.send(session.ws, 'leaderboardUpdate', { board: this.leaderboard });
        break;

      case 'joinMatchmaking':
      case 'quickJoinRoom': {
        session.username = normalizeUsername(data?.username) || session.username || null;
        const open = Array.from(this.rooms.values()).find((r) => !r.password && r.players.length < 2);
        if (open) {
          this.joinRoomFor(session, open, '');
        } else {
          this.createRoomFor(session, '');
        }
        break;
      }

      case 'createRoom':
        session.username = normalizeUsername(data?.username) || session.username || null;
        this.createRoomFor(session, data?.password || '', data?.name || '');
        break;

      case 'joinRoom':
        session.username = normalizeUsername(data?.username) || session.username || null;
        this.joinRoomFor(session, this.rooms.get(data?.roomId), data?.password || '');
        break;

      case 'leaveRoom':
        this.leaveCurrentRoom(session);
        break;

      case 'setRoomReady': {
        const room = this.rooms.get(session.roomId);
        if (!room) return;
        const player = room.players.find((p) => p.id === session.id);
        if (!player) return;
        player.ready = Boolean(data?.ready);
        this.broadcastRoomLists();
        if (room.players.length === 2 && room.players.every((p) => p.ready)) {
          room.status = 'selecting';
          this.emitToRoom(room.id, 'roomBattleReady', { room: this.serializeRoom(room) });
          this.emitToRoom(room.id, 'matchFound', {
            roomId: room.id,
            background: room.background,
            players: room.players.map((p) => ({ username: p.username, role: p.role }))
          });
          this.broadcastRoomLists();
        }
        break;
      }

      case 'characterSelectReady': {
        const room = this.rooms.get(session.roomId);
        if (!room) return;
        const player = room.players.find((p) => p.id === session.id);
        if (!player) return;
        player.character = data?.character;
        player.characterReady = true;
        this.emitToRoom(room.id, 'opponentReadyStatus', { ready: true }, session.id);

        if (room.players.length === 2 && room.players.every((p) => p.characterReady)) {
          room.status = 'playing';
          const p1 = room.players.find((p) => p.role === 'player1') || room.players[0];
          const p2 = room.players.find((p) => p.role === 'player2') || room.players[1];
          this.emitToRoom(room.id, 'gameStartWithCharacters', {
            p1Character: p1.character,
            p2Character: p2.character,
            background: room.background
          });
          this.broadcastRoomLists();
        }
        break;
      }

      case 'playerState':
        if (session.roomId) {
          this.emitToRoom(session.roomId, 'opponentState', data, session.id);
        }
        break;

      case 'playerInput':
        if (session.roomId) {
          this.emitToRoom(session.roomId, 'opponentInput', data, session.id);
        }
        break;

      case 'gameOverAction':
      case 'pauseToggle':
        if (session.roomId) {
          this.emitToRoom(session.roomId, event, data, session.id);
        }
        break;
    }
  }
}
