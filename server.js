const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname)));

// ─── State ───────────────────────────────────────────────
const rooms = new Map();         // roomCode → RoomState
const globalRanking = [];        // Top scores across sessions

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function createRoom(hostId, hostName, missionId) {
  const code = generateRoomCode();
  const room = {
    code,
    hostId,
    missionId,
    players: [{ id: hostId, name: hostName, role: null, score: 0, energy: 100, ready: false }],
    gameState: null,
    phase: 'LOBBY',
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

function getRoom(code) {
  return rooms.get(code.toUpperCase());
}

// ─── Socket Events ───────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`Player connected: ${socket.id}`);

  // ── Room management ──────────────────────────────────
  socket.on('room:create', ({ playerName, missionId }) => {
    const room = createRoom(socket.id, playerName || 'Detective', missionId || 1);
    socket.join(room.code);
    socket.emit('room:created', { code: room.code, room: sanitizeRoom(room) });
    console.log(`Room created: ${room.code} by ${playerName}`);
  });

  socket.on('room:join', ({ code, playerName }) => {
    const room = getRoom(code);
    if (!room) {
      socket.emit('room:error', { message: 'Sala no encontrada.' });
      return;
    }
    if (room.players.length >= 4) {
      socket.emit('room:error', { message: 'La sala está llena (máx. 4 jugadores).' });
      return;
    }
    if (room.phase !== 'LOBBY') {
      socket.emit('room:error', { message: 'La partida ya comenzó.' });
      return;
    }
    const player = { id: socket.id, name: playerName || 'Detective', role: null, score: 0, energy: 100, ready: false };
    room.players.push(player);
    socket.join(room.code);
    socket.emit('room:joined', { code: room.code, room: sanitizeRoom(room) });
    io.to(room.code).emit('room:player-joined', { player, room: sanitizeRoom(room) });
    console.log(`${playerName} joined room ${room.code}`);
  });

  socket.on('room:ready', ({ code }) => {
    const room = getRoom(code);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (player) player.ready = true;

    io.to(room.code).emit('room:update', { room: sanitizeRoom(room) });

    const allReady = room.players.every(p => p.ready);
    if (allReady && room.players.length >= 1) {
      room.phase = 'PLAYING';
      io.to(room.code).emit('game:start', { room: sanitizeRoom(room) });
    }
  });

  // ── Game actions ─────────────────────────────────────
  socket.on('game:execute-algorithm', ({ code, algorithm, startNodeId, endNodeId, params }) => {
    const room = getRoom(code);
    if (!room || room.phase !== 'PLAYING') return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;

    io.to(room.code).emit('game:algorithm-executed', {
      playerId: socket.id,
      playerName: player.name,
      algorithm,
      startNodeId,
      endNodeId,
      params,
      timestamp: Date.now(),
    });
  });

  socket.on('game:node-corrupted', ({ code, nodeId, toxicity }) => {
    io.to(room.code).emit('game:node-update', { nodeId, toxicity, state: 'CORRUPTED' });
  });

  socket.on('game:node-recovered', ({ code, nodeId }) => {
    const room = getRoom(code);
    if (!room) return;
    io.to(room.code).emit('game:node-update', { nodeId, state: 'RECOVERED' });
  });

  socket.on('game:state-delta', ({ code, delta }) => {
    const room = getRoom(code);
    if (!room || socket.id !== room.hostId) return;
    socket.to(room.code).emit('game:state-delta', { delta });
  });

  socket.on('game:player-action', ({ code, action }) => {
    const room = getRoom(code);
    if (!room) return;
    socket.to(room.code).emit('game:player-action', { playerId: socket.id, action });
  });

  socket.on('game:cursor-move', ({ code, x, y }) => {
    socket.to(code?.toUpperCase()).emit('game:cursor-update', { playerId: socket.id, x, y });
  });

  socket.on('game:narrative-decision', ({ code, decisionId, choiceIndex }) => {
    const room = getRoom(code);
    if (!room) return;
    io.to(room.code).emit('game:narrative-decision', { playerId: socket.id, decisionId, choiceIndex });
  });

  // ── Mission complete ──────────────────────────────────
  socket.on('game:mission-complete', ({ code, stats }) => {
    const room = getRoom(code);
    if (!room) return;
    room.phase = 'RESULTS';
    const player = room.players.find(p => p.id === socket.id);
    if (player) player.score = stats.totalScore || 0;

    // Update global ranking
    updateRanking({
      teamName: room.players.map(p => p.name).join(' & '),
      score: stats.totalScore || 0,
      missionId: room.missionId,
      nodesaved: stats.nodesSaved || 0,
      time: stats.timePlayed || 0,
      date: new Date().toISOString(),
    });

    io.to(room.code).emit('game:results', { stats, ranking: getTopRanking() });
  });

  // ── Ranking ───────────────────────────────────────────
  socket.on('ranking:get', () => {
    socket.emit('ranking:data', { ranking: getTopRanking() });
  });

  // ── Public vote (Modo Feria) ──────────────────────────
  socket.on('feria:vote', ({ code, choice }) => {
    const room = getRoom(code);
    if (!room) return;
    io.to(room.code).emit('feria:vote-cast', { choice });
  });

  // ── Disconnect ────────────────────────────────────────
  socket.on('disconnect', () => {
    console.log(`Player disconnected: ${socket.id}`);
    rooms.forEach((room, code) => {
      const idx = room.players.findIndex(p => p.id === socket.id);
      if (idx !== -1) {
        const left = room.players.splice(idx, 1)[0];
        io.to(code).emit('room:player-left', { playerId: socket.id, playerName: left.name });
        if (room.players.length === 0) {
          rooms.delete(code);
          console.log(`Room ${code} deleted (empty)`);
        } else if (socket.id === room.hostId && room.players.length > 0) {
          room.hostId = room.players[0].id;
          io.to(code).emit('room:host-changed', { newHostId: room.hostId });
        }
      }
    });
  });
});

// ─── Ranking Helpers ─────────────────────────────────────
function updateRanking(entry) {
  globalRanking.push(entry);
  globalRanking.sort((a, b) => b.score - a.score);
  if (globalRanking.length > 100) globalRanking.splice(100);
}

function getTopRanking(n = 20) {
  return globalRanking.slice(0, n);
}

function sanitizeRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    missionId: room.missionId,
    players: room.players.map(p => ({ id: p.id, name: p.name, role: p.role, score: p.score, ready: p.ready })),
    phase: room.phase,
  };
}

// ─── Start ────────────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`\n  CyberDetective Server running on http://localhost:${PORT}`);
  console.log(`  Multiplayer enabled — share this URL with teammates\n`);
});
