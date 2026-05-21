'use strict';
(function () {

const { TOOLS, gameState } = window.GameStateModule;
const { MISSIONS }         = window.MissionModule;

// ── Action definitions (thematic — no algorithm names shown to player) ────────
const ACTIONS = {
  investigate: { tool: 'SCANNER',    twoNode: false },
  trace:       { tool: 'TRACER',     twoNode: false },
  safepath:    { tool: 'PATHFINDER', twoNode: true  },
  repair:      { tool: 'WELDER',     twoNode: false },
  blockflow:   { tool: 'FLOWGATE',   twoNode: true  },
  protect:     { special: 'protect'    },
  neutralize:  { special: 'neutralize' },
};

const TOOL_LABELS = {
  SCANNER:   'Investigación de conexiones',
  TRACER:    'Rastreo de origen',
  PATHFINDER:'Ruta segura',
  GLOBALNET: 'Análisis global',
  WELDER:    'Reparación de red',
  WELDER_K:  'Reparación de red',
  FLOWGATE:  'Bloqueo de flujo',
};

// ─── UIManager ────────────────────────────────────────────────────────────────
class UIManager {
  constructor(renderer, ranking, net) {
    this.renderer = renderer;
    this.ranking  = ranking;
    this.net      = net;
    this.gs       = gameState;

    this._narrativeQueue   = [];
    this._currentNarrative = null;
    this._selectedCardNode = null;
    this._lastSelected     = null;
    this._pendingAction    = null; // { tool, firstNodeId } — waiting for 2nd click
    this._hintTimeout      = null;
    this._hintShown        = new Set();

    this._bindElements();
    this._bindGameEvents();
    this._bindInputs();
    this.showScreen('main-menu');
  }

  // ── Screens ──────────────────────────────────────────────────────────────
  showScreen(name) {
    Object.entries(this.screens).forEach(([k, el]) => {
      if (el) el.classList.toggle('active', k === name);
    });
  }

  _bindElements() {
    const $ = id => document.getElementById(id);
    this.$ = $;

    this.screens = {
      'main-menu': $('screen-menu'),
      'briefing':  $('screen-briefing'),
      'game':      $('screen-game'),
      'results':   $('screen-results'),
      'ranking':   $('screen-ranking'),
    };

    // Menu
    this.btnSolo    = $('btn-solo');
    this.btnDemo    = $('btn-demo');
    this.btnRanking = $('btn-ranking');
    this.missionSel = $('mission-select');

    // Briefing
    this.briefingText    = $('briefing-text');
    this.btnStartMission = $('btn-start-mission');
    this.btnBackMenu     = $('btn-back-menu');

    // HUD
    this.hudToxicity  = $('hud-toxicity');
    this.hudToxBar    = $('hud-tox-bar');
    this.hudTimer     = $('hud-timer');
    this.hudMission   = $('hud-mission');
    this.objectiveList= $('objective-list');

    // Overlays
    this.narrativeBox   = $('narrative-box');
    this.decisionsPanel = $('decision-panel');
    this.sinergiaToast  = $('sinergia-toast');

    // Case log
    this.caseLogEntries = $('case-log-entries');

    // Results
    this.resultsTitle     = $('results-title');
    this.resultsNarrative = $('results-narrative');
    this.resultsStats     = $('results-stats');
    this.btnNextMission   = $('btn-next-mission');
    this.btnMainMenu      = $('btn-main-menu-from-results');

    // Ranking
    this.rankingTable    = $('ranking-table-body');
    this.btnCloseRanking = $('btn-close-ranking');
  }

  // ── Game event wiring ─────────────────────────────────────────────────────
  _bindGameEvents() {
    const ev = this.gs.events;

    ev.on('game:started', () => {
      this._logCase('📂 Caso abierto. Haz clic en los nodos para investigar.', 'info');
      this._startHintSystem();
    });

    ev.on('node:corrupted', d => {
      const n = this.gs.graph?.getNode(d.nodeId);
      if (n) this._logCase(`⚠️ ${n.alias} ha sido comprometido`, 'danger');
      this._updateHUD();
      if (this._selectedCardNode?.id === d.nodeId) this._refreshNodeCard();
    });

    ev.on('node:recovered', d => {
      const n = this.gs.graph?.getNode(d.nodeId);
      if (n) this._logCase(`💚 ${n.alias} se recuperó`, 'ok');
      if (this._selectedCardNode?.id === d.nodeId) this._refreshNodeCard();
    });

    ev.on('node:protected', d => {
      const n = this.gs.graph?.getNode(d.nodeId);
      if (n) this._logCase(`🛡 Protegiste a ${n.alias}`, 'ok');
      if (this._selectedCardNode?.id === d.nodeId) this._refreshNodeCard();
    });

    ev.on('bot:neutralized', d => {
      const n = this.gs.graph?.getNode(d.nodeId);
      if (n) this._logCase(`⚡ Amenaza neutralizada: ${n.alias}`, 'ok');
      this._hideNodeCard();
    });

    ev.on('algorithm:complete', d => {
      const r = d.result || {};
      const msgs = {
        SCANNER:    () => `🔍 Investigadas ${r.visitedCount ?? '?'} conexiones`,
        TRACER:     () => `🧵 Rastro seguido — ${r.pathLength ?? '?'} nodos recorridos`,
        PATHFINDER: () => r.cost < Infinity ? `🗺 Ruta encontrada — ${r.path?.length ?? '?'} saltos, peso ${r.cost?.toFixed(1)}` : '🗺 Sin ruta disponible',
        GLOBALNET:  () => `📡 Análisis completado — Nodo más conectado: ${r.mostCentral ?? '?'}`,
        WELDER:     () => `🔧 Red reparada — ${r.edgeCount ?? '?'} conexiones restauradas`,
        WELDER_K:   () => `🔧 Red reparada — ${r.edgeCount ?? '?'} conexiones restauradas`,
        FLOWGATE:   () => `🚫 Flujo bloqueado — ${r.minCutEdges?.length ?? '?'} rutas cortadas`,
      };
      const msg = msgs[d.toolName]?.() ?? '✅ Acción completada';
      this._logCase(msg, 'ok');
      window.SoundModule.soundManager?.play('algorithm_complete');
    });

    ev.on('ff:complete', () => {
      const el = this.$('mincut-action');
      if (el) { el.style.display = 'flex'; setTimeout(() => { el.style.display = 'none'; }, 10000); }
    });

    ev.on('mission:objective-complete', d => {
      this._updateObjectives();
      this._logCase(`✅ Pista resuelta: ${d.objective?.text}`, 'objective');
      window.SoundModule.soundManager?.play('objective_complete');
    });

    ev.on('mission:event:NARRATIVE', d => this._queueNarrative(d));
    ev.on('ui:narrative',   d => this._queueNarrative(d));
    ev.on('ui:decision',    d => this._showDecision(d));
    ev.on('ui:decision-resolved', () => this._hideDecision());

    ev.on('sinergia:activated', d => {
      this._logCase(`⚡ Combinación detectada: ${d.sinergia?.name}`, 'sinergia');
      this._showSinergia(d.sinergia);
    });

    ev.on('propagation:tick', () => this._updateHUD());

    ev.on('hub:critical', d => {
      const n = this.gs.graph?.getNode(d.nodeId);
      if (n) this._logCase(`🚨 ¡ALERTA! ${n.alias} está a punto de colapsar`, 'danger');
    });

    ev.on('game:ended', d => this._showResults(d));
  }

  // ── Input binding ─────────────────────────────────────────────────────────
  _bindInputs() {
    // Menu
    this.btnSolo?.addEventListener('click',    () => this._startSolo());
    this.btnDemo?.addEventListener('click',    () => this._startDemo());
    this.btnRanking?.addEventListener('click', () => this._showRanking());

    // Briefing
    this.btnStartMission?.addEventListener('click', () => this._launchMission());
    this.btnBackMenu?.addEventListener('click',     () => this.showScreen('main-menu'));

    // Results
    this.btnNextMission?.addEventListener('click', () => this._nextMission());
    this.btnMainMenu?.addEventListener('click',    () => this.showScreen('main-menu'));

    // Ranking
    this.btnCloseRanking?.addEventListener('click', () => this.showScreen('main-menu'));

    // Global analysis
    this.$('btn-global-analysis')?.addEventListener('click', () => this._globalAnalysis());

    // Node card close
    this.$('node-card-close')?.addEventListener('click', () => this._hideNodeCard());

    // Canvas
    const canvas = this.$('game-canvas');
    canvas?.addEventListener('click',       e => this._onCanvasClick(e));
    canvas?.addEventListener('contextmenu', e => { e.preventDefault(); this._onCanvasRightClick(e); });
    canvas?.addEventListener('mousemove',   e => this._onCanvasMouseMove(e));

    // Keyboard: ESC and Ctrl+Space only
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        this._hideNodeCard();
        this._pendingAction = null;
        this._showHint('');
      }
      if (e.ctrlKey && e.code === 'Space') {
        e.preventDefault();
        if (!this.gs.isRunning) return;
        this.gs.propagation?.pause?.();
        this._logCase('⏸ Propagación pausada por 3 segundos', 'info');
        setTimeout(() => this.gs.propagation?.resume?.(), 3000);
      }
    });
  }

  // ── Solo flow ─────────────────────────────────────────────────────────────
  _startSolo() {
    const mId = parseInt(this.missionSel?.value ?? '1', 10) || 1;
    this._setupPlayer();
    this.gs.loadMission(mId);
    this._showBriefing(mId);
  }

  _startDemo() {
    this._setupPlayer();
    this.gs.loadMission(0);
    this._showBriefing(0);
  }

  _setupPlayer() {
    const { Player } = window.GameStateModule;
    const p = new Player('local_0', 'Detective', true);
    p.color = '#00D4FF';
    this.gs.players = [p];
    this.gs.localPlayerIdx = 0;
    this.gs.networkMode = 'LOCAL';
  }

  _showBriefing(missionId) {
    const { DEMO_MISSION } = window.MissionModule;
    const def = missionId === 0 ? DEMO_MISSION : MISSIONS[missionId];
    if (!def) return;

    const titleEl = this.$('brief-title');
    if (titleEl) titleEl.textContent = def.title || '';

    if (this.briefingText) {
      this.briefingText.innerHTML = (def.briefing || [])
        .map(line => line.startsWith('⚠') || line.startsWith('─')
          ? `<span class="brief-highlight">${line}</span>`
          : `<span>${line}</span>`)
        .join('<br>');
    }
    this.showScreen('briefing');
  }

  _launchMission() {
    this.showScreen('game');
    this.gs.startGame();
    this.renderer.setGraph(this.gs.graph);
    this.renderer.gs = this.gs;
    this._updateHUD();
    this._updateObjectives();
    // Clear case log
    if (this.caseLogEntries) this.caseLogEntries.innerHTML = '';
    this._logCase('📂 Investigación iniciada. Haz clic en un nodo para comenzar.', 'info');
  }

  // ── HUD ──────────────────────────────────────────────────────────────────
  _updateHUD() {
    if (!this.gs.graph) return;
    const tox = this.gs.graph.globalToxicityLevel?.() ?? 0;
    const pct = Math.round(tox * 100);

    if (this.hudToxicity) this.hudToxicity.textContent = `${pct}%`;
    if (this.hudToxBar) {
      this.hudToxBar.style.width = `${pct}%`;
      this.hudToxBar.className = `hud-tox-bar${pct > 70 ? ' crit' : pct > 40 ? ' warn' : ''}`;
    }

    const tr = this.gs.timeRemaining ?? 0;
    if (this.hudTimer) {
      const mm = Math.floor(tr / 60);
      const ss = Math.floor(tr % 60);
      this.hudTimer.textContent = `${String(mm).padStart(2,'0')}:${String(ss).padStart(2,'0')}`;
      this.hudTimer.className = `hud-timer${tr < 60 ? ' critical' : tr < 180 ? ' warning' : ''}`;
    }

    if (this.hudMission) this.hudMission.textContent = this.gs.mission?.title ?? '';
    window.SoundModule.soundManager?.updateMusicLayers?.(tox);
  }

  _updateObjectives() {
    if (!this.objectiveList) return;
    this.objectiveList.innerHTML = (this.gs.objectives || []).map(obj =>
      `<div class="objective${obj.completed ? ' done' : ''}">
        ${obj.completed ? '✅' : (obj.type === 'PRIMARY' ? '◎' : '◌')} ${obj.text}
      </div>`
    ).join('');
  }

  // ── Node card (click-driven UI) ───────────────────────────────────────────
  _onCanvasClick(e) {
    if (!this.gs.isRunning) return;
    const node = this.renderer.getNodeAt(e.offsetX, e.offsetY);

    // Second-node selection for two-node actions
    if (this._pendingAction && node && node.id !== this._pendingAction.firstNodeId) {
      const { tool, firstNodeId } = this._pendingAction;
      this._pendingAction = null;
      this._hideNodeCard();
      this._showHint('');
      const from = this.gs.graph?.getNode(firstNodeId);
      this._logCase(`🔄 Ejecutando acción: ${from?.alias} → ${node.alias}…`, 'info');
      this.gs.executeAlgorithm(0, tool, firstNodeId, node.id);
      return;
    }

    if (node) {
      this._showNodeCard(node, e.clientX, e.clientY);
    } else {
      this._hideNodeCard();
      this._pendingAction = null;
    }
  }

  _onCanvasRightClick(e) {
    if (!this.gs.isRunning) return;
    const node = this.renderer.getNodeAt(e.offsetX, e.offsetY);
    if (!node) return;
    const { NodeType } = window.GraphModule;
    if (node.type === NodeType.BOT) {
      this.gs.neutralizeBot(node.id, 0);
    } else {
      this.gs.protectNode(node.id, 0);
    }
    this._hideNodeCard();
  }

  _onCanvasMouseMove(e) {
    const player = this.gs.localPlayer;
    if (player) { player.cursorX = e.offsetX; player.cursorY = e.offsetY; }
  }

  _showNodeCard(node, clientX, clientY) {
    const card = this.$('node-card');
    if (!card) return;

    // Position card — keep inside viewport
    const W = 250, H = 300;
    let x = clientX + 16;
    let y = clientY - H / 2;
    if (x + W > window.innerWidth  - 12) x = clientX - W - 16;
    if (y < 56)                           y = 56;
    if (y + H > window.innerHeight - 12) y = window.innerHeight - H - 12;
    card.style.left = x + 'px';
    card.style.top  = y + 'px';

    // Avatar & type
    const { NodeType } = window.GraphModule;
    const avatars = { USER:'👤', BOT:'🤖', HUB:'🏛️', SERVER:'🖥️', VICTIM:'😰' };
    const stateColor = { ACTIVE:'#00d4ff', STRESSED:'#ffaa00', AT_RISK:'#ff6b00', COMPROMISED:'#ff3366', RECOVERED:'#00ff9f', SILENCED:'#9d00ff', RESILIENT:'#e8f4ff' };
    const stateLabel = { ACTIVE:'Activo ✅', STRESSED:'Bajo presión 😰', AT_RISK:'En peligro ⚠️', COMPROMISED:'Comprometido 🔴', RECOVERED:'Recuperado 💚', SILENCED:'Silenciado 🔇', RESILIENT:'Resiliente 💎' };

    this.$('node-card-avatar').textContent  = avatars[node.type] || '👤';
    this.$('node-card-name').textContent    = node.alias;
    this.$('node-card-status').textContent  = stateLabel[node.state] || node.state;
    this.$('node-card-status').style.color  = stateColor[node.state]  || '#aaa';

    // Toxicity mini-bar
    const toxPct = Math.round((node.emotional?.toxicidad ?? 0) * 100);
    const toxBar = this.$('node-card-tox-bar');
    const toxVal = this.$('node-card-tox-val');
    if (toxBar) { toxBar.style.width = toxPct + '%'; toxBar.className = `card-tox-fill${toxPct > 60 ? ' high' : toxPct > 30 ? ' mid' : ''}`; }
    if (toxVal) toxVal.textContent = `Toxicidad: ${toxPct}%`;

    // Backstory
    const bs = this.$('node-card-backstory');
    if (bs) { bs.textContent = node.backstory || ''; bs.style.display = node.backstory ? '' : 'none'; }

    // Action buttons — contextual
    const isBot  = node.type === NodeType.BOT;
    const isSrv  = node.type === NodeType.SERVER;
    const isBad  = ['COMPROMISED','AT_RISK','STRESSED'].includes(node.state);
    const hasBrokenEdge = [...(this.gs.graph?.edges.values() || [])].some(
      ed => (ed.fromId === node.id || ed.toId === node.id) && ed.state === 'BROKEN'
    );

    let actions = [];
    if (isBot) {
      actions = [
        { key:'neutralize',  label:'⚡ Neutralizar amenaza'      },
        { key:'trace',       label:'🧵 Rastrear origen del ataque' },
        { key:'blockflow',   label:'🚫 Bloquear propagación…'     },
      ];
    } else if (isSrv) {
      actions = [
        { key:'blockflow',   label:'🚫 Bloquear flujo tóxico…'    },
        { key:'investigate', label:'🔍 Investigar conexiones'      },
      ];
    } else {
      actions = [
        { key:'investigate', label:'🔍 Investigar conexiones'      },
      ];
      if (isBad) actions.push({ key:'trace', label:'🧵 Seguir el rastro' });
      actions.push({ key:'protect',   label:'🛡 Proteger'           });
      actions.push({ key:'safepath',  label:'🗺 Trazar ruta segura…' });
      if (hasBrokenEdge) actions.push({ key:'repair', label:'🔧 Reparar conexiones' });
    }

    const actDiv = this.$('node-card-actions');
    actDiv.innerHTML = actions.map(a =>
      `<button class="card-action-btn" data-action="${a.key}" data-node="${node.id}">${a.label}</button>`
    ).join('');
    actDiv.querySelectorAll('.card-action-btn').forEach(btn => {
      btn.addEventListener('click', () => this._executeAction(btn.dataset.action, btn.dataset.node));
    });

    card.style.display = 'flex';
    this._selectedCardNode = node;
    if (this._lastSelected && this._lastSelected !== node) this._lastSelected.isSelected = false;
    node.isSelected = true;
    this._lastSelected = node;
  }

  _hideNodeCard() {
    const card = this.$('node-card');
    if (card) card.style.display = 'none';
    if (this._selectedCardNode) { this._selectedCardNode.isSelected = false; }
    this._selectedCardNode = null;
    this._lastSelected     = null;
  }

  _refreshNodeCard() {
    if (!this._selectedCardNode) return;
    const card = this.$('node-card');
    if (!card || card.style.display === 'none') return;
    const stateColor = { ACTIVE:'#00d4ff', STRESSED:'#ffaa00', AT_RISK:'#ff6b00', COMPROMISED:'#ff3366', RECOVERED:'#00ff9f', SILENCED:'#9d00ff', RESILIENT:'#e8f4ff' };
    const stateLabel = { ACTIVE:'Activo ✅', STRESSED:'Bajo presión 😰', AT_RISK:'En peligro ⚠️', COMPROMISED:'Comprometido 🔴', RECOVERED:'Recuperado 💚', SILENCED:'Silenciado 🔇', RESILIENT:'Resiliente 💎' };
    const s = this.$('node-card-status');
    if (s) { s.textContent = stateLabel[this._selectedCardNode.state] || this._selectedCardNode.state; s.style.color = stateColor[this._selectedCardNode.state] || '#aaa'; }
    const toxPct = Math.round((this._selectedCardNode.emotional?.toxicidad ?? 0) * 100);
    const toxBar = this.$('node-card-tox-bar');
    if (toxBar) toxBar.style.width = toxPct + '%';
  }

  _executeAction(actionKey, nodeId) {
    const action = ACTIONS[actionKey];
    if (!action) return;

    if (action.special === 'protect') {
      this._hideNodeCard();
      this.gs.protectNode(nodeId, 0);
      return;
    }
    if (action.special === 'neutralize') {
      this._hideNodeCard();
      this.gs.neutralizeBot(nodeId, 0);
      return;
    }

    if (action.twoNode) {
      this._pendingAction = { tool: action.tool, firstNodeId: nodeId };
      this._hideNodeCard();
      const from = this.gs.graph?.getNode(nodeId);
      this._showHint(`Ahora haz clic en el nodo destino (desde ${from?.alias})`);
      return;
    }

    this._hideNodeCard();
    this.gs.executeAlgorithm(0, action.tool, nodeId, null);
  }

  _globalAnalysis() {
    if (!this.gs.isRunning || !this.gs.graph) return;
    const firstNode = [...this.gs.graph.nodes.values()][0];
    if (firstNode) {
      this._logCase('📡 Iniciando análisis global de la red…', 'info');
      this.gs.executeAlgorithm(0, 'GLOBALNET', firstNode.id, null);
    }
  }

  // ── Case log ─────────────────────────────────────────────────────────────
  _logCase(message, type = 'info') {
    if (!this.caseLogEntries) return;
    const entry = document.createElement('div');
    entry.className = `log-entry log-${type}`;
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    entry.innerHTML = `<span class="log-time">${time}</span> ${message}`;
    this.caseLogEntries.insertBefore(entry, this.caseLogEntries.firstChild);
    while (this.caseLogEntries.children.length > 30) this.caseLogEntries.removeChild(this.caseLogEntries.lastChild);
  }

  // ── Hint ─────────────────────────────────────────────────────────────────
  _showHint(msg) {
    const el = this.$('hint-box');
    if (!el) return;
    if (!msg) { el.classList.remove('visible'); return; }
    const t = el.querySelector('#hint-text');
    if (t) t.textContent = msg;
    el.classList.add('visible');
    clearTimeout(this._hintTimeout);
    this._hintTimeout = setTimeout(() => el.classList.remove('visible'), 5000);
  }

  _startHintSystem() {
    setTimeout(() => {
      if (!this.gs.isRunning || this._hintShown.has('first')) return;
      this._hintShown.add('first');
      this._showHint('Haz clic en cualquier nodo para ver las opciones');
    }, 6000);
  }

  // ── Narrative popup ───────────────────────────────────────────────────────
  _queueNarrative(entry) {
    this._narrativeQueue.push(entry);
    if (!this._currentNarrative) this._showNextNarrative();
  }

  _showNextNarrative() {
    if (!this._narrativeQueue.length || !this.narrativeBox) return;
    this._currentNarrative = this._narrativeQueue.shift();
    const n = this._currentNarrative;
    const avatars = { valeria:'👩‍💻', alex:'🕵️', system:'⚙️', phantom:'☠️', kai:'👾' };
    const colors  = { valeria:'#FF88AA', alex:'#00D4FF', system:'#8BA7CC', phantom:'#FF3B3B', kai:'#FF6B35' };

    this.narrativeBox.innerHTML = `
      <div class="narrative-entry" style="border-left:3px solid ${colors[n.npcId]||'#8BA7CC'}">
        <span class="narrative-avatar">${avatars[n.npcId]||'💬'}</span>
        <div class="narrative-body">
          <div class="narrative-npc" style="color:${colors[n.npcId]||'#8BA7CC'}">${n.npcId||'Sistema'}</div>
          <div class="narrative-text">${n.text}</div>
        </div>
        <button class="narrative-close" onclick="this.closest('#narrative-box').classList.remove('visible')">✕</button>
      </div>`;
    this.narrativeBox.classList.add('visible');
    this._logCase(`💬 ${n.text.slice(0,90)}${n.text.length>90?'…':''}`, 'narrative');

    const dur = n.urgency ? 5500 : 4000;
    setTimeout(() => {
      this.narrativeBox?.classList.remove('visible');
      this._currentNarrative = null;
      setTimeout(() => this._showNextNarrative(), 600);
    }, dur);
  }

  // ── Decision overlay ──────────────────────────────────────────────────────
  _showDecision(dec) {
    if (!this.decisionsPanel) return;
    this.decisionsPanel.innerHTML = `
      <div class="decision-box">
        <div class="decision-title">⚠ DECISIÓN CRÍTICA</div>
        <div class="decision-text">${dec.text.replace(/\n/g,'<br>')}</div>
        <div class="decision-choices">
          ${dec.choices.map((c,i) =>
            `<button class="choice-btn" onclick="window.Game.resolveDecision(${i})">
              <span class="choice-num">${i+1}</span> ${c.text}
            </button>`
          ).join('')}
        </div>
      </div>`;
    this.decisionsPanel.style.display = 'flex';
  }

  _hideDecision() {
    if (this.decisionsPanel) this.decisionsPanel.style.display = 'none';
  }

  // ── Sinergia toast ────────────────────────────────────────────────────────
  _showSinergia(s) {
    if (!this.sinergiaToast) return;
    this.sinergiaToast.innerHTML = `
      <div class="sinergia-icon">⚡</div>
      <div><div class="sinergia-name">${s?.name||''}</div><div class="sinergia-desc">${s?.bonus||''}</div></div>`;
    this.sinergiaToast.classList.add('visible');
    setTimeout(() => this.sinergiaToast?.classList.remove('visible'), 3500);
  }

  // ── Results screen ────────────────────────────────────────────────────────
  _showResults(d) {
    const { ending, stats } = d;

    if (this.resultsTitle) {
      this.resultsTitle.textContent  = ending.title || 'Caso cerrado';
      this.resultsTitle.style.color  = ending.color || '#00d4ff';
    }
    if (this.resultsNarrative) {
      this.resultsNarrative.innerHTML = (ending.narrative || []).map(l => `<p>${l}</p>`).join('');
    }

    const algoRows = Object.entries(stats.algoExecutions || {})
      .map(([k,v]) => `<div class="algo-row"><span>${TOOL_LABELS[k]||k}</span><span class="algo-count">${v}×</span></div>`)
      .join('');

    if (this.resultsStats) {
      this.resultsStats.innerHTML = `
        <div class="stat-grid">
          <div class="stat-card"><div class="stat-value">${(stats.totalScore||0).toLocaleString()}</div><div class="stat-label">PUNTOS</div></div>
          <div class="stat-card"><div class="stat-value">${stats.nodesSaved||0}</div><div class="stat-label">NODOS SALVADOS</div></div>
          <div class="stat-card"><div class="stat-value">${stats.botsNeutralized||0}</div><div class="stat-label">AMENAZAS NEUTRALIZADAS</div></div>
          <div class="stat-card"><div class="stat-value">${Math.round(stats.timePlayed||0)}s</div><div class="stat-label">TIEMPO</div></div>
          <div class="stat-card"><div class="stat-value">${stats.synergiesActivated?.size||0}</div><div class="stat-label">COMBOS</div></div>
          <div class="stat-card"><div class="stat-value">${stats.totalAlgos||0}</div><div class="stat-label">ACCIONES</div></div>
        </div>
        ${algoRows ? `<div class="algo-breakdown-title">ACCIONES REALIZADAS</div><div class="algo-breakdown">${algoRows}</div>` : ''}`;
    }

    const endingKey = d.result === 'WIN' ? ((stats.nodesSaved||0) >= 10 ? 'A' : 'B') : 'C';
    const badge = this.$('ending-badge');
    if (badge) { badge.textContent = `CASO ${endingKey}`; badge.className = `ending-badge ending-${endingKey}`; }

    this.ranking.addEntry({
      teamName:    this.gs.players.map(p => p.name).join(' & '),
      score:       stats.totalScore,
      missionId:   this.gs.mission?.id,
      missionName: this.gs.mission?.title,
      nodesSaved:  stats.nodesSaved,
      algosUsed:   stats.totalAlgos,
      time:        stats.timePlayed,
      ending:      endingKey,
    });

    const nextId = (this.gs.mission?.id || 0) + 1;
    if (this.btnNextMission) this.btnNextMission.style.display = MISSIONS[nextId] ? '' : 'none';

    this.showScreen('results');
  }

  _nextMission() {
    const nextId = (this.gs.mission?.id || 0) + 1;
    if (!MISSIONS[nextId]) return;
    this._setupPlayer();
    this.gs.loadMission(nextId);
    this._showBriefing(nextId);
  }

  // ── Ranking ───────────────────────────────────────────────────────────────
  async _showRanking() {
    this.showScreen('ranking');
    const entries = await this.ranking.getGlobal();
    if (this.rankingTable) this.rankingTable.innerHTML = this.ranking.renderTable(entries);
  }

  // ── Tick (game loop) ──────────────────────────────────────────────────────
  tick(dt) {
    if (!this.gs.isRunning) return;
    this._updateHUD();
    if (this._selectedCardNode) this._refreshNodeCard();
  }
}

window.UIModule = { UIManager };
})();
