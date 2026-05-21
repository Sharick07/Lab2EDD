'use strict';
(function () {
const { TOOLS, gameState } = window.GameStateModule;
const { ENDINGS, MISSIONS } = window.MissionModule;

// ─── UIManager ────────────────────────────────────────────────────────────────
class UIManager {
  constructor(renderer, ranking, network) {
    this.renderer = renderer;
    this.ranking  = ranking;
    this.net      = network;
    this.gs       = gameState;
    this._hintTimer = 0;
    this._hintShown = new Set();
    this._narrativeQueue = [];
    this._narrativeDisplayTimer = 0;
    this._currentNarrative = null;
    this._sinergiaTimer = 0;
    this._sinergiaName  = '';
    this._screenShake   = 0;

    this._bindElements();
    this._bindGameEvents();
    this._bindInputs();
    this.showScreen('main-menu');
  }

  showScreen(name) {
    Object.entries(this.screens).forEach(([k, el]) => {
      if (el) el.classList.toggle('active', k === name);
    });
    this.gs.phase = name === 'game' ? 'GAME' : (name === 'results' ? 'RESULTS' : name.toUpperCase().replace('-','_'));
  }

  // ─── Main Menu ─────────────────────────────────────────────────────────────
  _bindElements() {
    const $ = id => document.getElementById(id);
    this.$ = $;

    this.screens = {
      'main-menu': $('screen-menu'),
      'lobby':     $('screen-lobby'),
      'briefing':  $('screen-briefing'),
      'game':      $('screen-game'),
      'results':   $('screen-results'),
      'ranking':   $('screen-ranking'),
    };

    // Menus
    this.btnSolo      = $('btn-solo');
    this.btnMulti     = $('btn-multi');
    this.btnRanking   = $('btn-ranking');
    this.btnDemo      = $('btn-demo');
    this.missionSel   = $('mission-select');

    // Lobby
    this.lobbyCode    = $('lobby-code');
    this.lobbyPlayers = $('lobby-players');
    this.btnReady     = $('btn-ready');
    this.btnLeaveLobby= $('btn-leave-lobby');
    this.inputJoinCode= $('input-join-code');
    this.inputName    = $('input-player-name');
    this.btnCreate    = $('btn-create-room');
    this.btnJoin      = $('btn-join-room');

    // Briefing
    this.briefingText = $('briefing-text');
    this.btnStartMission = $('btn-start-mission');
    this.btnBackMenu  = $('btn-back-menu');

    // Game HUD
    this.hudToxicity  = $('hud-toxicity');
    this.hudToxBar    = $('hud-tox-bar');
    this.hudTimer     = $('hud-timer');
    this.hudMission   = $('hud-mission');
    this.toolPanel    = $('tool-panel');
    this.infoPanel    = $('info-panel');
    this.eventPanel   = $('event-panel');
    this.objectiveList= $('objective-list');
    this.narrativeBox = $('narrative-box');
    this.decisionsPanel = $('decision-panel');
    this.sinergiaToast  = $('sinergia-toast');
    this.floydMatrixEl  = $('floyd-matrix');
    this.playerList   = $('player-list');

    // Results
    this.resultsTitle = $('results-title');
    this.resultsNarrative = $('results-narrative');
    this.resultsStats = $('results-stats');
    this.btnNextMission = $('btn-next-mission');
    this.btnMainMenu  = $('btn-main-menu-from-results');

    // Ranking
    this.rankingTable = $('ranking-table-body');
    this.btnCloseRanking = $('btn-close-ranking');
  }

  _bindGameEvents() {
    const ev = this.gs.events;

    ev.on('game:started', () => {
      this._updateToolPanel();
      this._updateObjectives();
      this._startHintSystem();
    });

    ev.on('node:corrupted',  d => { this._flashHUD('danger'); window.SoundModule.soundManager?.play('node_corrupted'); });
    ev.on('node:recovered',  d => { window.SoundModule.soundManager?.play('node_recovered'); });
    ev.on('node:silenced',   d => { window.SoundModule.soundManager?.play('node_silenced'); });
    ev.on('hub:critical',    d => { this._flashHUD('danger'); window.SoundModule.soundManager?.play('hub_critical'); });
    ev.on('node:bot-spawned',d => { window.SoundModule.soundManager?.play('bot_spawn'); });

    ev.on('algorithm:started',   d => { this._updateToolPanel(); });
    ev.on('algorithm:step',      d => {
      this.renderer.onAlgorithmStep(d.step, d.color);
      this._updateInfoPanel();
    });
    ev.on('algorithm:complete',  d => { this._updateToolPanel(); this._updateInfoPanel(); });
    ev.on('dijkstra:path-found', d => { this._showPathInfo(d); });
    ev.on('fw:complete',         d => { this._showFloydInfo(d); });
    ev.on('ff:complete',         d => { this._showFFInfo(d); });
    ev.on('mst:complete',        d => { this._showMSTInfo(d); });

    ev.on('mission:objective-complete', d => { this._updateObjectives(); this._showObjectiveToast(d.objective); });
    ev.on('mission:event:NARRATIVE', d => this._queueNarrative(d));
    ev.on('ui:narrative',        d => this._queueNarrative(d));
    ev.on('ui:decision',         d => this._showDecision(d));
    ev.on('ui:decision-resolved',d => this._hideDecision());

    ev.on('sinergia:activated',  d => { this._showSinergia(d.sinergia); });
    ev.on('propagation:tick',    d => { this._updateHUD(); });

    ev.on('game:ended',  d => { this._showResults(d); });
    ev.on('node:protected',   d => { this._showNodeInfo(this.gs.graph.getNode(d.nodeId)); });
    ev.on('bot:neutralized',  d => { this._showNodeInfo(this.gs.graph.getNode(d.nodeId)); });

    ev.on('network:player-joined', d => this._updateLobby());
    ev.on('network:player-left',   d => this._updateLobby());
    ev.on('network:game-start',    () => this._startGameFromLobby());
    ev.on('network:algorithm-sync', d => {
      const tool = Object.values(TOOLS).find(t => t.algorithm === d.algorithm);
      if (tool) this.gs.executeAlgorithm(null, tool.name, d.startNodeId, d.endNodeId);
    });

    ev.on('mission:phase-change', d => {
      this._queueNarrative({ text: d.text, npcId: 'system', urgency: true });
    });
  }

  _bindInputs() {
    // Main menu
    this.btnSolo?.addEventListener('click', () => this._startSolo());
    this.btnMulti?.addEventListener('click', () => this._openMultiplayer());
    this.btnDemo?.addEventListener('click',  () => this._startDemo());
    this.btnRanking?.addEventListener('click', () => this._showRanking());

    // Lobby
    this.btnCreate?.addEventListener('click', () => this._createRoom());
    this.btnJoin?.addEventListener('click',   () => this._joinRoom());
    this.btnReady?.addEventListener('click',  () => this._setReady());
    this.btnLeaveLobby?.addEventListener('click', () => { this.net.disconnect(); this.showScreen('main-menu'); });

    // Briefing
    this.btnStartMission?.addEventListener('click', () => this._launchMission());
    this.btnBackMenu?.addEventListener('click',     () => this.showScreen('main-menu'));

    // Results
    this.btnNextMission?.addEventListener('click', () => this._nextMission());
    this.btnMainMenu?.addEventListener('click',    () => this.showScreen('main-menu'));

    // Ranking
    this.btnCloseRanking?.addEventListener('click', () => this.showScreen('main-menu'));

    // Game canvas
    const canvas = this.$('game-canvas');
    canvas?.addEventListener('click',       e => this._onCanvasClick(e));
    canvas?.addEventListener('contextmenu', e => { e.preventDefault(); this._onCanvasRightClick(e); });
    canvas?.addEventListener('mousemove',   e => this._onCanvasMouseMove(e));

    // Keyboard shortcuts
    document.addEventListener('keydown', e => this._onKeyDown(e));
  }

  // ─── Solo flow ──────────────────────────────────────────────────────────────
  _startSolo() {
    const mId = parseInt(this.missionSel?.value ?? '1', 10) || 1;
    this._setupLocalPlayers(1);
    this.gs.loadMission(mId);
    this._showBriefing(mId);
  }

  _startDemo() {
    this._setupLocalPlayers(1);
    this.gs.loadMission(0);
    this._showBriefing(0);
  }

  _setupLocalPlayers(count = 1) {
    const { Player } = window.GameStateModule;
    const colors = ['#00D4FF', '#FF6600', '#00FF44', '#FF0066'];
    const names  = ['Detective Alex', 'Detective Beta', 'Detective Gamma', 'Detective Delta'];
    this.gs.players = [];
    for (let i = 0; i < count; i++) {
      const p = new Player(`local_${i}`, names[i], true);
      p.color = colors[i];
      this.gs.players.push(p);
    }
    this.gs.localPlayerIdx = 0;
    this.gs.networkMode = 'LOCAL';
  }

  _showBriefing(missionId) {
    const def = missionId === 0 ? window.MissionModule.DEMO_MISSION : MISSIONS[missionId];
    if (!def || !this.briefingText) return;
    this.briefingText.innerHTML = def.briefing
      .map(line => line.startsWith('⚠') || line.startsWith('─')
        ? `<span class="brief-highlight">${line}</span>`
        : `<span>${line}</span>`)
      .join('<br>');
    this.showScreen('briefing');
  }

  _launchMission() {
    this.showScreen('game');
    this.gs.startGame();
    this.renderer.setGraph(this.gs.graph);
    this.renderer.gs = this.gs;
    this._updateHUD();
    this._updateToolPanel();
    this._updateObjectives();
    this._updatePlayerList();
  }

  // ─── Multiplayer flow ───────────────────────────────────────────────────────
  _openMultiplayer() {
    this.showScreen('lobby');
    this._updateLobby();
  }

  async _createRoom() {
    const name  = this.inputName?.value?.trim() || 'Detective';
    const mId   = parseInt(this.missionSel?.value ?? '1') || 1;
    this._setupLocalPlayers(1);
    this.gs.players[0].name = name;

    await this.net.connect();
    if (!this.net.connected) {
      this._toastMsg('Servidor no disponible. Jugando localmente.', 'warn');
      this._startSolo();
      return;
    }

    try {
      const { code } = await this.net.createRoom(name, mId);
      this.gs.roomCode = code;
      this.gs.loadMission(mId);
      if (this.lobbyCode) this.lobbyCode.textContent = `Código de sala: ${code}`;
      this._updateLobby();
    } catch (e) {
      this._toastMsg(`Error: ${e}`, 'error');
    }
  }

  async _joinRoom() {
    const code = this.inputJoinCode?.value?.trim()?.toUpperCase();
    const name = this.inputName?.value?.trim() || 'Detective';
    if (!code) return;

    await this.net.connect();
    if (!this.net.connected) { this._toastMsg('Servidor no disponible.', 'error'); return; }

    try {
      const { room } = await this.net.joinRoom(code, name);
      const { Player } = window.GameStateModule;
      const p = new Player(this.net.socket?.id || 'remote', name, true);
      this.gs.players = [p];
      this.gs.roomCode = code;
      this.gs.loadMission(room.missionId);
      if (this.lobbyCode) this.lobbyCode.textContent = `Sala: ${code}`;
      room.players.forEach(rp => {
        if (rp.id !== p.id) {
          const remote = new Player(rp.id, rp.name, false);
          this.gs.players.push(remote);
        }
      });
      this._updateLobby();
    } catch (e) {
      this._toastMsg(`Error: ${e}`, 'error');
    }
  }

  _setReady() {
    const p = this.gs.localPlayer;
    if (p) p.ready = true;
    this.net.setReady();
    if (this.gs.networkMode === 'LOCAL') this._startGameFromLobby();
    this._updateLobby();
  }

  _startGameFromLobby() {
    this._showBriefing(this.gs.mission?.id ?? 1);
  }

  _updateLobby() {
    if (!this.lobbyPlayers) return;
    this.lobbyPlayers.innerHTML = this.gs.players
      .map(p => `<div class="lobby-player ${p.ready ? 'ready' : ''}">
        <span class="player-dot" style="color:${p.color}">●</span>
        ${p.name} ${p.ready ? '<span class="tag-ready">LISTO</span>' : ''}
      </div>`).join('');
  }

  // ─── Game UI ────────────────────────────────────────────────────────────────
  _updateHUD() {
    if (!this.gs.graph) return;
    const tox = this.gs.graph.globalToxicityLevel();
    const pct = Math.round(tox * 100);

    if (this.hudToxicity)  this.hudToxicity.textContent  = `Toxicidad: ${pct}%`;
    if (this.hudToxBar)    this.hudToxBar.style.width    = `${pct}%`;
    if (this.hudToxBar)    this.hudToxBar.className      = `tox-bar ${pct > 70 ? 'crit' : pct > 40 ? 'warn' : ''}`;

    const tr = this.gs.timeRemaining;
    const mm = Math.floor(tr / 60);
    const ss = Math.floor(tr % 60);
    if (this.hudTimer) {
      this.hudTimer.textContent = `${String(mm).padStart(2,'0')}:${String(ss).padStart(2,'0')}`;
      this.hudTimer.className = `hud-timer ${tr < 60 ? 'critical' : tr < 180 ? 'warning' : ''}`;
    }

    if (this.hudMission) this.hudMission.textContent = this.gs.mission?.title || '';

    // Sound layer update
    window.SoundModule.soundManager?.updateMusicLayers(tox);
  }

  _updateToolPanel() {
    if (!this.toolPanel) return;
    const player = this.gs.localPlayer;
    if (!player) return;

    const available = this.gs.mission?.availableTools || [];
    const allTools  = Object.entries(TOOLS).filter(([k]) => available.includes(k) || (k === 'WELDER_K' && available.includes('WELDER')));

    this.toolPanel.innerHTML = allTools.map(([key, tool]) => {
      const cd  = player.toolCooldowns[key] ?? 0;
      const ok  = player.canUseTool(key) || this.gs.mission?.infiniteEnergy;
      const pct = cd > 0 ? Math.round(cd / tool.cooldown * 100) : 0;
      const isActive = this.gs.activeAlgorithms.some(a => a.toolName === key && a.playerIdx === this.gs.localPlayerIdx);

      return `<div class="tool-btn ${ok ? '' : 'disabled'} ${isActive ? 'active' : ''}" data-tool="${key}" title="${tool.label} — Tecla [${tool.key}]">
        <div class="tool-icon" style="color:${tool.color}">${tool.emoji}</div>
        <div class="tool-name">${tool.label}</div>
        <div class="tool-key">[${tool.key}]</div>
        ${cd > 0 ? `<div class="tool-cooldown-bar" style="width:${pct}%"></div>` : ''}
        ${isActive ? '<div class="tool-active-ring"></div>' : ''}
        <div class="tool-energy">${tool.energyCost}%</div>
      </div>`;
    }).join('');

    // Tool click handlers
    this.toolPanel.querySelectorAll('.tool-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const toolName = btn.dataset.tool;
        this._selectTool(toolName);
      });
    });

    // Energy bar
    const energyPct = Math.round(player.energy);
    const energyEl  = this.$('energy-bar');
    if (energyEl) { energyEl.style.width = `${energyPct}%`; energyEl.title = `Energía: ${energyPct}%`; }
  }

  _selectTool(toolName) {
    const player = this.gs.localPlayer;
    if (!player) return;
    if (player.selectedTool === toolName) {
      player.selectedTool = null;
    } else {
      player.selectedTool = toolName;
    }
    this._updateToolPanel();
    this._showHint(`${TOOLS[toolName]?.label}: Selecciona un nodo de inicio (click izquierdo).`);
  }

  _updateObjectives() {
    if (!this.objectiveList) return;
    this.objectiveList.innerHTML = (this.gs.objectives || []).map(obj => {
      const done = obj.completed;
      const icon = done ? '✅' : (obj.type === 'PRIMARY' ? '🎯' : '⭐');
      return `<div class="objective ${done ? 'done' : ''} ${obj.type.toLowerCase()}">
        ${icon} <span>${obj.text}</span>
        ${done ? '' : `<span class="obj-pts">+${obj.points}pts</span>`}
      </div>`;
    }).join('');
  }

  _updatePlayerList() {
    if (!this.playerList) return;
    this.playerList.innerHTML = this.gs.players.map((p, i) => {
      const cd = Object.values(p.toolCooldowns).filter(c => c > 0).length;
      return `<div class="player-item" style="border-left:3px solid ${p.color}">
        <span class="player-name">${p.name}</span>
        <span class="player-energy">⚡ ${Math.round(p.energy)}%</span>
        ${p.selectedTool ? `<span class="player-tool" style="color:${TOOLS[p.selectedTool]?.color}">${TOOLS[p.selectedTool]?.emoji} ${TOOLS[p.selectedTool]?.label}</span>` : ''}
        ${p.activeAlgorithm ? `<span class="player-active">${TOOLS[p.activeAlgorithm]?.emoji} ejecutando…</span>` : ''}
      </div>`;
    }).join('');
  }

  _showNodeInfo(node) {
    if (!node || !this.infoPanel) return;
    const em = node.emotional;
    const bar = (v) => {
      const pct = Math.round(v * 100);
      const cls = pct > 70 ? 'danger' : pct > 40 ? 'warn' : 'safe';
      return `<div class="emo-bar ${cls}" style="width:${pct}%"></div>`;
    };
    const { NodeType } = window.GraphModule;

    this.infoPanel.innerHTML = `
      <div class="info-header" style="border-left:3px solid ${this._nodeColor(node)}">
        <div class="info-alias">${node.alias}</div>
        <div class="info-type">${node.type} · ${node.state}</div>
      </div>
      ${node.backstory ? `<div class="info-backstory">${node.backstory}</div>` : ''}
      <div class="info-emo">
        <div class="emo-row"><span>Confianza</span>${bar(em.confianza)}<span>${Math.round(em.confianza*100)}%</span></div>
        <div class="emo-row"><span>Estrés</span>${bar(em.estres)}<span>${Math.round(em.estres*100)}%</span></div>
        <div class="emo-row"><span>Toxicidad</span>${bar(em.toxicidad)}<span>${Math.round(em.toxicidad*100)}%</span></div>
        <div class="emo-row"><span>Apoyo</span>${bar(em.apoyo_social)}<span>${Math.round(em.apoyo_social*100)}%</span></div>
        <div class="emo-row"><span>Vulnerab.</span>${bar(em.vulnerabilidad)}<span>${Math.round(em.vulnerabilidad*100)}%</span></div>
      </div>
      <div class="info-actions">
        ${node.type === NodeType.BOT
          ? `<button class="action-btn danger" onclick="window.Game.neutralizeBot('${node.id}')">⚡ Neutralizar Bot (-30%⚡)</button>`
          : `<button class="action-btn" onclick="window.Game.protectNode('${node.id}')">🛡 Proteger (-20%⚡)</button>`}
        ${this.gs.ffResult?.minCutEdges?.some(e => e.fromId === node.id || e.toId === node.id)
          ? `<button class="action-btn danger" onclick="window.Game.applyMinCut()">✂ Corte Mínimo</button>` : ''}
      </div>`;
  }

  _nodeColor(node) {
    const { COLORS } = window.RendererModule;
    if (node.type === 'BOT') return COLORS.nodeBot;
    return { ACTIVE:'#00D4FF', STRESSED:'#FFB800', AT_RISK:'#FF9900', COMPROMISED:'#FF3B3B', RECOVERED:'#00FF8C', RESILIENT:'#00FFCC', SILENCED:'#3A3A4A' }[node.state] || '#4A6FA5';
  }

  _updateInfoPanel() {
    const player = this.gs.localPlayer;
    if (player?.selectedNode) this._showNodeInfo(player.selectedNode);
    this._updatePlayerList();
  }

  // ─── Narrative ──────────────────────────────────────────────────────────────
  _queueNarrative(entry) {
    this._narrativeQueue.push(entry);
    if (!this._currentNarrative) this._showNextNarrative();
  }

  _showNextNarrative() {
    if (!this._narrativeQueue.length || !this.narrativeBox) return;
    this._currentNarrative = this._narrativeQueue.shift();
    const n = this._currentNarrative;
    const avatars = { valeria: '👩‍💻', alex: '🕵️', system: '⚙️', phantom: '☠️' };
    const colors  = { valeria: '#FF88AA', alex: '#00D4FF', system: '#8BA7CC', phantom: '#FF3B3B' };
    const npcColor = colors[n.npcId] || '#8BA7CC';
    const avatar   = avatars[n.npcId] || '💬';

    this.narrativeBox.innerHTML = `<div class="narrative-entry ${n.urgency ? 'urgent' : ''}" style="border-left:3px solid ${npcColor}">
      <span class="narrative-avatar">${avatar}</span>
      <span class="narrative-text">${n.text}</span>
    </div>`;
    this.narrativeBox.classList.add('visible');

    const dur = n.urgency ? 5000 : 4000;
    this._narrativeDisplayTimer = dur;
    setTimeout(() => {
      this.narrativeBox?.classList.remove('visible');
      this._currentNarrative = null;
      setTimeout(() => this._showNextNarrative(), 500);
    }, dur);
  }

  // ─── Decision ───────────────────────────────────────────────────────────────
  _showDecision(dec) {
    if (!this.decisionsPanel) return;
    this.decisionsPanel.innerHTML = `
      <div class="decision-box">
        <div class="decision-title">⚠ DECISIÓN CRÍTICA</div>
        <div class="decision-text">${dec.text.replace(/\n/g,'<br>')}</div>
        <div class="decision-choices">
          ${dec.choices.map((c, i) => `<button class="choice-btn" onclick="window.Game.resolveDecision(${i})">${c.text}</button>`).join('')}
        </div>
      </div>`;
    this.decisionsPanel.style.display = 'flex';
  }

  _hideDecision() {
    if (this.decisionsPanel) this.decisionsPanel.style.display = 'none';
  }

  // ─── Toasts & special overlays ─────────────────────────────────────────────
  _showObjectiveToast(obj) {
    this._toastMsg(`✅ ${obj.text} (+${obj.points} pts)`, 'success');
  }

  _showSinergia(s) {
    if (!this.sinergiaToast) return;
    this._sinergiaName = s.name;
    this.sinergiaToast.innerHTML = `<div class="sinergia-name">⚡ SINERGIA: ${s.name}</div><div class="sinergia-desc">${s.bonus}</div>`;
    this.sinergiaToast.classList.add('visible');
    setTimeout(() => this.sinergiaToast.classList.remove('visible'), 3500);
  }

  _showPathInfo(d) {
    const cost = d.cost === Infinity ? '∞' : d.cost.toFixed(1);
    this._toastMsg(`🟡 Ruta Dijkstra: ${d.path.length} nodos · Costo: ${cost}`, 'info');
  }

  _showFloydInfo(d) {
    this._toastMsg(`🔴 GLOBALNET: Nodo más central: ${d.mostCentral}`, 'info');
  }

  _showFFInfo(d) {
    this._toastMsg(`⚡ FLOWGATE: Flujo máximo = ${d.maxFlow} · Corte mínimo: ${d.minCutEdges.length} aristas`, 'info');
  }

  _showMSTInfo(d) {
    this._toastMsg(`🟢 WELDER: MST completo · Costo total = ${d.totalCost.toFixed(1)}`, 'info');
  }

  _toastMsg(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('visible'));
    setTimeout(() => { el.classList.remove('visible'); setTimeout(() => el.remove(), 400); }, 3500);
  }

  _flashHUD(type) {
    const hud = this.$('hud-bar');
    if (!hud) return;
    hud.classList.add(`flash-${type}`);
    setTimeout(() => hud.classList.remove(`flash-${type}`), 500);
  }

  _showHint(msg) {
    const el = this.$('hint-box');
    if (!el) return;
    el.textContent = `💡 ${msg}`;
    el.classList.add('visible');
    clearTimeout(this._hintTimeout);
    this._hintTimeout = setTimeout(() => el.classList.remove('visible'), 4000);
  }

  _startHintSystem() {
    // Show hints when player is idle
    setInterval(() => {
      if (!this.gs.isRunning) return;
      const player = this.gs.localPlayer;
      const compromised = this.gs.graph.getNodesByState(window.GraphModule.NodeState.COMPROMISED);
      if (!player?.selectedTool && compromised.length > 0 && !this._hintShown.has('first_scan')) {
        this._hintShown.add('first_scan');
        this._showHint('Selecciona SCANNER (Q) y haz click en un nodo comprometido (rojo) para mapearlo con BFS.');
      }
    }, 20000);
  }

  // ─── Canvas input ──────────────────────────────────────────────────────────
  _onCanvasClick(e) {
    const node = this.renderer.getNodeAt(e.offsetX, e.offsetY);
    const player = this.gs.localPlayer;
    if (!player) return;

    if (node) {
      const tool = player.selectedTool;
      const { TOOLS: T } = window.GameStateModule;
      const toolDef = T[tool];

      // Algorithms needing 2 nodes
      if (tool && ['PATHFINDER', 'FLOWGATE', 'TRACER'].includes(tool)) {
        if (!player.selectedNode) {
          player.selectedNode = node;
          node.isSelected = true;
          this._showHint(`Origen: ${node.alias}. Ahora haz click en el nodo DESTINO.`);
        } else {
          const startNode = player.selectedNode;
          startNode.isSelected = false;
          player.selectedNode = null;
          this.gs.executeAlgorithm(this.gs.localPlayerIdx, tool, startNode.id, node.id);
          this.net?.sendAlgorithmExecution(toolDef?.algorithm, startNode.id, node.id);
        }
      } else if (tool) {
        // Single-node algorithms
        if (player.selectedNode) player.selectedNode.isSelected = false;
        player.selectedNode = node;
        node.isSelected = true;
        this.gs.executeAlgorithm(this.gs.localPlayerIdx, tool, node.id, null);
        this.net?.sendAlgorithmExecution(toolDef?.algorithm, node.id, null);
      } else {
        // Info mode
        if (player.selectedNode) player.selectedNode.isSelected = false;
        player.selectedNode = node;
        node.isSelected = true;
        this._showNodeInfo(node);
      }
    } else {
      // Deselect
      if (player.selectedNode) { player.selectedNode.isSelected = false; player.selectedNode = null; }
    }
    this._updateToolPanel();
  }

  _onCanvasRightClick(e) {
    const node = this.renderer.getNodeAt(e.offsetX, e.offsetY);
    if (node) {
      const player = this.gs.localPlayer;
      if (!player) return;
      // Quick protect / neutralize
      if (node.type === 'BOT') this.gs.neutralizeBot(node.id, this.gs.localPlayerIdx);
      else this.gs.protectNode(node.id, this.gs.localPlayerIdx);
    }
  }

  _onCanvasMouseMove(e) {
    // Send cursor position to other players
    const w = this.renderer.camera.screenToWorld(e.offsetX, e.offsetY);
    this.net?.sendCursorMove(e.offsetX, e.offsetY);
    const player = this.gs.localPlayer;
    if (player) { player.cursorX = e.offsetX; player.cursorY = e.offsetY; }
  }

  _onKeyDown(e) {
    if (!this.gs.isRunning) return;
    const key = e.key.toUpperCase();

    // Player 1 keys: Q W E R T Y U
    const p1KeyMap = { Q:'SCANNER', W:'TRACER', E:'PATHFINDER', R:'GLOBALNET', T:'WELDER', Y:'WELDER_K', U:'FLOWGATE' };
    // Player 2 keys: 1 2 3 4 5 6 7
    const p2KeyMap = { '1':'SCANNER','2':'TRACER','3':'PATHFINDER','4':'GLOBALNET','5':'WELDER','6':'WELDER_K','7':'FLOWGATE' };

    if (p1KeyMap[key] && this.gs.players[0]) {
      this._selectToolForPlayer(0, p1KeyMap[key]);
    } else if (p2KeyMap[key] && this.gs.players[1]) {
      this._selectToolForPlayer(1, p2KeyMap[key]);
    }

    // ESC clears selection
    if (e.key === 'Escape') {
      const p = this.gs.localPlayer;
      if (p) { p.selectedTool = null; if (p.selectedNode) { p.selectedNode.isSelected = false; p.selectedNode = null; } }
      this._updateToolPanel();
    }

    // Space: pause propagation
    if (e.key === ' ' && e.ctrlKey) { e.preventDefault(); this.gs.propagation?.pause(); setTimeout(() => this.gs.propagation?.resume(), 3000); }
  }

  _selectToolForPlayer(playerIdx, toolName) {
    if (playerIdx !== this.gs.localPlayerIdx) {
      // P2 local: switch active player temporarily
      this.gs.localPlayerIdx = playerIdx;
    }
    this._selectTool(toolName);
  }

  // ─── Results ────────────────────────────────────────────────────────────────
  _showResults(d) {
    const { ending, stats, result } = d;
    if (this.resultsTitle) {
      this.resultsTitle.textContent = ending.title;
      this.resultsTitle.style.color = ending.color;
    }
    if (this.resultsNarrative) {
      this.resultsNarrative.innerHTML = ending.narrative.map(line => `<p>${line}</p>`).join('');
    }

    const algos = Object.entries(stats.algoExecutions || {})
      .map(([k, v]) => `<li>${k}: <strong>${v}</strong> veces</li>`).join('');

    if (this.resultsStats) {
      this.resultsStats.innerHTML = `
        <div class="stat-grid">
          <div class="stat-item"><span class="stat-val">${stats.totalScore.toLocaleString()}</span><span>Puntos</span></div>
          <div class="stat-item"><span class="stat-val">${stats.nodesSaved}</span><span>Nodos salvados</span></div>
          <div class="stat-item"><span class="stat-val">${stats.botsNeutralized}</span><span>Bots neutralizados</span></div>
          <div class="stat-item"><span class="stat-val">${Math.round(stats.timePlayed)}s</span><span>Tiempo jugado</span></div>
          <div class="stat-item"><span class="stat-val">${stats.synergiesActivated}</span><span>Sinergias</span></div>
          <div class="stat-item"><span class="stat-val">${stats.totalAlgos}</span><span>Algoritmos usados</span></div>
        </div>
        <ul class="algo-breakdown">${algos}</ul>`;
    }

    // Save to ranking
    const teamName = this.gs.players.map(p => p.name).join(' & ');
    this.ranking.addEntry({
      teamName, score: stats.totalScore, missionId: this.gs.mission?.id,
      missionName: this.gs.mission?.title, nodesSaved: stats.nodesSaved,
      algosUsed: stats.totalAlgos, time: stats.timePlayed, ending: d.result === 'WIN' ? d.ending.minHealthy >= 0.8 ? 'A' : 'B' : 'C',
    });

    // Next mission button
    const nextId = (this.gs.mission?.id || 0) + 1;
    if (this.btnNextMission) {
      this.btnNextMission.style.display = MISSIONS[nextId] ? '' : 'none';
      this.btnNextMission.textContent = `▶ Misión ${nextId}: ${MISSIONS[nextId]?.title || ''}`;
    }

    this.showScreen('results');
  }

  _nextMission() {
    const nextId = (this.gs.mission?.id || 0) + 1;
    if (!MISSIONS[nextId]) return;
    this._setupLocalPlayers(this.gs.players.length);
    this.gs.loadMission(nextId);
    this._showBriefing(nextId);
  }

  // ─── Ranking ─────────────────────────────────────────────────────────────
  async _showRanking() {
    this.showScreen('ranking');
    const entries = await this.ranking.getGlobal();
    if (this.rankingTable) this.rankingTable.innerHTML = this.ranking.renderTable(entries);
  }

  // ─── Tick (called from main loop) ──────────────────────────────────────────
  tick(dt) {
    if (!this.gs.isRunning) return;
    this._updateHUD();
    if (this.gs.activeAlgorithms.length > 0 || Date.now() % 30 < 2) this._updateToolPanel();
    if (Date.now() % 15 < 2) this._updatePlayerList();
  }
}

window.UIModule = { UIManager };
})();
