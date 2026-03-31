const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const port = Number(process.env.PORT || 5173);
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
      res.writeHead(200, {
        'Content-Type': mimeTypes[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      res.end(data);
    });
  });
});
const io = new Server(server);

let waitingPlayer = null;

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);

  socket.on('joinMatchmaking', () => {
    if (waitingPlayer && waitingPlayer.id !== socket.id) {
      // Match found
      const roomName = `room_${socket.id}`;
      socket.join(roomName);
      waitingPlayer.join(roomName);
      
      // Init room state
      io.roomsData = io.roomsData || {};
      io.roomsData[roomName] = {
          p1: { id: waitingPlayer.id, char: 'desmond', ready: false },
          p2: { id: socket.id, char: 'desmond', ready: false }
      };
      waitingPlayer.roomName = roomName;
      socket.roomName = roomName;
      
      waitingPlayer.emit('role', { isPlayer1: true });
      socket.emit('role', { isPlayer1: false });

      io.to(roomName).emit('matchFound');
      
      waitingPlayer = null;
    } else {
      // Start waiting
      waitingPlayer = socket;
      socket.emit('waiting');
    }
  });

  socket.on('characterSelectReady', (data) => {
    const room = io.roomsData?.[socket.roomName];
    if (!room) return;
    
    if (room.p1.id === socket.id) { room.p1.char = data.character; room.p1.ready = true; }
    if (room.p2.id === socket.id) { room.p2.char = data.character; room.p2.ready = true; }

    socket.to(socket.roomName).emit('opponentReadyStatus', { ready: true });

    if (room.p1.ready && room.p2.ready) {
         io.to(room.p1.id).emit('gameStartWithCharacters', {
             myCharacter: room.p1.char,
             opponentCharacter: room.p2.char
         });
         io.to(room.p2.id).emit('gameStartWithCharacters', {
             myCharacter: room.p2.char,
             opponentCharacter: room.p1.char
         });
         // Reset for rematch or just clear ready states
         room.p1.ready = false;
         room.p2.ready = false;
    }
  });

  // Relay positional and input data
  socket.on('playerState', (data) => {
    // Send to others in the room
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

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    if (waitingPlayer === socket) {
      waitingPlayer = null;
    }
    // Inform remaining players in their rooms
    socket.rooms.forEach(room => {
      socket.to(room).emit('opponentDisconnected');
    });
  });
});
server.listen(port, () => {
  console.log(`UST Fighter running at http://localhost:${port}`);
});
