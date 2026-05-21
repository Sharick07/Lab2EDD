'use strict';
(function () {
// ─── NetworkManager ───────────────────────────────────────────────────────────
// Wraps Socket.io client. Falls back gracefully when server is unavailable.

class NetworkManager {
  constructor(gameState) {
    this.gs       = gameState;
    this.socket   = null;
    this.roomCode = null;
    this.connected = false;
    this.mode     = 'LOCAL';    // LOCAL | LAN | ONLINE
    this._callbacks = {};
  }

  // ── Connect to server ──────────────────────────────────────────────────────
  connect(serverUrl = '') {
    if (typeof io === 'undefined') {
      console.warn('[Network] socket.io not loaded — offline mode');
      this.mode = 'LOCAL';
      return Promise.resolve(false);
    }

    return new Promise((resolve) => {
      try {
        this.socket = io(serverUrl || window.location.origin, { timeout: 3000, reconnectionAttempts: 3 });

        this.socket.on('connect', () => {
          this.connected = true;
          console.log('[Network] Connected to server:', this.socket.id);
          resolve(true);
        });

        this.socket.on('connect_error', () => {
          this.connected = false;
          this.mode = 'LOCAL';
          console.warn('[Network] Cannot connect to server — playing locally');
          resolve(false);
        });

        this._setupListeners();
      } catch (e) {
        this.mode = 'LOCAL';
        resolve(false);
      }
    });
  }

  disconnect() {
    this.socket?.disconnect();
    this.connected = false;
    this.roomCode  = null;
  }

  // ── Room management ────────────────────────────────────────────────────────
  createRoom(playerName, missionId) {
    if (!this.connected) return Promise.reject('Not connected');
    return new Promise((resolve, reject) => {
      this.socket.emit('room:create', { playerName, missionId });
      this.socket.once('room:created', ({ code, room }) => {
        this.roomCode = code;
        this.mode = 'ONLINE';
        resolve({ code, room });
      });
      this.socket.once('room:error', ({ message }) => reject(message));
    });
  }

  joinRoom(code, playerName) {
    if (!this.connected) return Promise.reject('Not connected');
    return new Promise((resolve, reject) => {
      this.socket.emit('room:join', { code, playerName });
      this.socket.once('room:joined', ({ code: c, room }) => {
        this.roomCode = c;
        this.mode = 'ONLINE';
        resolve({ code: c, room });
      });
      this.socket.once('room:error', ({ message }) => reject(message));
    });
  }

  setReady() {
    if (this.roomCode) this.socket?.emit('room:ready', { code: this.roomCode });
  }

  // ── In-game actions ────────────────────────────────────────────────────────
  sendAlgorithmExecution(algorithm, startNodeId, endNodeId, params = {}) {
    if (!this.roomCode) return;
    this.socket?.emit('game:execute-algorithm', { code: this.roomCode, algorithm, startNodeId, endNodeId, params });
  }

  sendCursorMove(x, y) {
    if (!this.roomCode) return;
    this.socket?.emit('game:cursor-move', { code: this.roomCode, x, y });
  }

  sendStateDelta(delta) {
    if (!this.roomCode) return;
    this.socket?.emit('game:state-delta', { code: this.roomCode, delta });
  }

  sendMissionComplete(stats) {
    if (!this.roomCode) return;
    this.socket?.emit('game:mission-complete', { code: this.roomCode, stats });
  }

  sendNarrativeDecision(decisionId, choiceIndex) {
    if (!this.roomCode) return;
    this.socket?.emit('game:narrative-decision', { code: this.roomCode, decisionId, choiceIndex });
  }

  sendFeriaVote(choice) {
    if (!this.roomCode) return;
    this.socket?.emit('feria:vote', { code: this.roomCode, choice });
  }

  // ── Ranking ────────────────────────────────────────────────────────────────
  getRanking() {
    if (!this.connected) return Promise.resolve([]);
    return new Promise(resolve => {
      this.socket.emit('ranking:get');
      this.socket.once('ranking:data', ({ ranking }) => resolve(ranking));
      setTimeout(() => resolve([]), 2000); // timeout fallback
    });
  }

  // ── Listeners ──────────────────────────────────────────────────────────────
  _setupListeners() {
    const s = this.socket;

    s.on('room:player-joined', ({ player, room }) => {
      this._emit('player-joined', { player, room });
      this.gs.events.emit('network:player-joined', { player });
    });

    s.on('room:player-left', ({ playerId, playerName }) => {
      this._emit('player-left', { playerId, playerName });
      this.gs.events.emit('network:player-left', { playerId, playerName });
    });

    s.on('room:host-changed', ({ newHostId }) => {
      this.gs.events.emit('network:host-changed', { newHostId });
    });

    s.on('room:update', ({ room }) => {
      this._emit('room-update', { room });
    });

    s.on('game:start', ({ room }) => {
      this._emit('game-start', { room });
      this.gs.events.emit('network:game-start', { room });
    });

    s.on('game:algorithm-executed', (data) => {
      // Another player executed an algorithm — sync it
      if (data.playerId !== s.id) {
        this.gs.events.emit('network:algorithm-sync', data);
      }
    });

    s.on('game:state-delta', ({ delta }) => {
      this._applyDelta(delta);
    });

    s.on('game:node-update', ({ nodeId, state, toxicity }) => {
      const n = this.gs.graph?.getNode(nodeId);
      if (n && toxicity !== undefined) n.emotional.toxicidad = toxicity;
    });

    s.on('game:cursor-update', ({ playerId, x, y }) => {
      const player = this.gs.players.find(p => p.id === playerId);
      if (player) { player.cursorX = x; player.cursorY = y; }
    });

    s.on('game:narrative-decision', ({ playerId, decisionId, choiceIndex }) => {
      if (playerId !== s.id) {
        this.gs.resolveDecision(choiceIndex);
      }
    });

    s.on('game:results', ({ stats, ranking }) => {
      this._emit('results', { stats, ranking });
      this.gs.events.emit('network:results', { stats, ranking });
    });

    s.on('feria:vote-cast', ({ choice }) => {
      this.gs.events.emit('feria:vote', { choice });
    });

    s.on('disconnect', () => {
      this.connected = false;
      this.gs.events.emit('network:disconnected', {});
    });
  }

  _applyDelta(delta) {
    if (!this.gs.graph) return;
    if (delta.node_changes) {
      Object.entries(delta.node_changes).forEach(([id, data]) => {
        const n = this.gs.graph.getNode(id);
        if (n && data.emotional) Object.assign(n.emotional, data.emotional);
      });
    }
    if (delta.edge_changes) {
      Object.entries(delta.edge_changes).forEach(([id, data]) => {
        const e = this.gs.graph.edges.get(id);
        if (e) Object.assign(e, data);
      });
    }
  }

  on(event, cb) {
    (this._callbacks[event] ??= []).push(cb);
    return this;
  }

  _emit(event, data) {
    (this._callbacks[event] || []).forEach(cb => cb(data));
  }
}

window.NetworkModule = { NetworkManager };
})();
