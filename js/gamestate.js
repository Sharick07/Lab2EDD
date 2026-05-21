'use strict';
(function () {
const { Graph, NodeType, NodeState, EdgeState } = window.GraphModule;
const { PropagationSystem } = window.PropagationModule;
const { MISSIONS, ENDINGS, DEMO_MISSION } = window.MissionModule;

// ─── EventBus ────────────────────────────────────────────────────────────────
class EventBus {
  constructor() { this._listeners = {}; }
  on(event, cb)  { (this._listeners[event] ??= []).push(cb); return this; }
  off(event, cb) { this._listeners[event] = (this._listeners[event] || []).filter(f => f !== cb); }
  emit(event, data = {}) {
    (this._listeners[event] || []).forEach(cb => cb(data));
    (this._listeners['*'] || []).forEach(cb => cb({ event, data }));
  }
}

// ─── Tool Config ──────────────────────────────────────────────────────────────
const TOOLS = {
  SCANNER:        { name: 'SCANNER',       emoji: '🔵', algorithm: 'BFS',            energyCost: 10, cooldown: 30,  color: '#0099FF', label: 'BFS',           key: 'Q', key2: '1' },
  TRACER:         { name: 'TRACER',        emoji: '🟣', algorithm: 'DFS',            energyCost: 15, cooldown: 45,  color: '#CC00FF', label: 'DFS',           key: 'W', key2: '2' },
  PATHFINDER:     { name: 'PATHFINDER',    emoji: '🟡', algorithm: 'DIJKSTRA',       energyCost: 20, cooldown: 60,  color: '#FFD700', label: 'Dijkstra',      key: 'E', key2: '3' },
  GLOBALNET:      { name: 'GLOBALNET',     emoji: '🔴', algorithm: 'FLOYD_WARSHALL', energyCost: 40, cooldown: 300, color: '#FF6600', label: 'Floyd-Warshall',key: 'R', key2: '4' },
  WELDER:         { name: 'WELDER',        emoji: '🟢', algorithm: 'PRIM',           energyCost: 25, cooldown: 90,  color: '#00FF44', label: 'Prim',          key: 'T', key2: '5' },
  WELDER_K:       { name: 'WELDER_K',      emoji: '🟩', algorithm: 'KRUSKAL',        energyCost: 25, cooldown: 90,  color: '#00CC33', label: 'Kruskal',       key: 'Y', key2: '6' },
  FLOWGATE:       { name: 'FLOWGATE',      emoji: '⚡', algorithm: 'FORD_FULKERSON', energyCost: 35, cooldown: 180, color: '#FF0066', label: 'Ford-Fulkerson', key: 'U', key2: '7' },
};

// Sinergias
const SINERGIAS = [
  { tools: ['SCANNER', 'FLOWGATE'],  name: 'Red Wall',      bonus: 'BFS mapea y FlowGate bloquea simultáneamente.' },
  { tools: ['TRACER', 'PATHFINDER'], name: 'Surgical Strike', bonus: 'DFS encuentra origen, Dijkstra traza extracción.' },
  { tools: ['WELDER', 'GLOBALNET'],  name: 'Perfect Rebuild', bonus: 'MST reconstruido con caminos mínimos garantizados.' },
  { tools: ['SCANNER', 'TRACER', 'PATHFINDER', 'GLOBALNET', 'WELDER', 'FLOWGATE'], name: 'Cascade Clear', bonus: 'Limpieza total de sector.' },
];

// ─── Player ───────────────────────────────────────────────────────────────────
class Player {
  constructor(id, name, isLocal = true) {
    this.id          = id;
    this.name        = name;
    this.isLocal     = isLocal;
    this.role        = null;
    this.energy      = 100;
    this.score       = 0;
    this.selectedTool   = null;
    this.selectedNode   = null;
    this.selectedNode2  = null; // for 2-node algorithms
    this.toolCooldowns  = {};
    this.algorithmCount = {};
    this.cursorX = 0; this.cursorY = 0;
    this.color = '#00D4FF';
    this.ready = false;
    this.activeAlgorithm = null;
  }

  canUseTool(toolName) {
    const tool = TOOLS[toolName];
    if (!tool) return false;
    if (this.energy < tool.energyCost) return false;
    const cd = this.toolCooldowns[toolName] ?? 0;
    return cd <= 0;
  }

  useTool(toolName) {
    const tool = TOOLS[toolName];
    if (!tool) return;
    this.energy = Math.max(0, this.energy - tool.energyCost);
    this.toolCooldowns[toolName] = tool.cooldown;
    this.algorithmCount[toolName] = (this.algorithmCount[toolName] || 0) + 1;
  }

  tickCooldowns(dt) {
    Object.keys(this.toolCooldowns).forEach(k => {
      this.toolCooldowns[k] = Math.max(0, this.toolCooldowns[k] - dt);
    });
    // Energy regen
    this.energy = Math.min(100, this.energy + 2 * dt);
  }
}

// ─── DifficultyAdaptiveEngine ─────────────────────────────────────────────────
class DifficultyAdaptiveEngine {
  constructor() {
    this.propSpeed    = 1.0;
    this.botFreq      = 1.0;
    this.eventWindow  = 1.0;
    this.hintFreq     = 1.0;
    this._history     = [];
    this._lastEval    = 0;
  }

  evaluate(stats, now) {
    if (now - this._lastEval < 30000) return; // every 30s
    this._lastEval = now;

    const score = (stats.nodesPerMin * 20) + (stats.algosCorrect * 15) - (stats.eventsFailed * 10);
    this._history.push(score);

    if (this._history.length > 5) this._history.shift();
    const avg = this._history.reduce((a, b) => a + b, 0) / this._history.length;

    if (avg > 80)       { this.propSpeed = Math.min(2.5, this.propSpeed + 0.2); this.botFreq = Math.min(2, this.botFreq + 0.15); }
    else if (avg < 40)  { this.propSpeed = Math.max(0.5, this.propSpeed - 0.2); this.hintFreq = Math.min(3, this.hintFreq + 0.3); }
  }
}

// ─── SessionStats ─────────────────────────────────────────────────────────────
class SessionStats {
  constructor() {
    this.algoExecutions = {};
    this.nodesSaved = 0; this.nodesLost = 0; this.botsNeutralized = 0;
    this.timePlayed = 0; this.synergiesActivated = 0;
    this.decisionsTotal = 0; this.decisionsGood = 0;
    this.totalScore = 0; this.mstOptimality = 1.0;
    this._start = Date.now();
  }

  addAlgo(name) { this.algoExecutions[name] = (this.algoExecutions[name] || 0) + 1; }
  get totalAlgos() { return Object.values(this.algoExecutions).reduce((a, b) => a + b, 0); }
  finalize() { this.timePlayed = (Date.now() - this._start) / 1000; }
}

// ─── GameState ────────────────────────────────────────────────────────────────
class GameState {
  constructor() {
    this.events    = new EventBus();
    this.phase     = 'MENU';       // MENU | LOBBY | BRIEFING | GAME | RESULTS
    this.graph     = null;
    this.mission   = null;
    this.players   = [];
    this.localPlayerIdx = 0;
    this.stats     = new SessionStats();
    this.dae       = new DifficultyAdaptiveEngine();
    this.propagation = null;
    this.timeRemaining = 0;
    this.objectives  = [];
    this.completedObjectives = new Set();
    this.narrativeLog = [];
    this.pendingDecision = null;
    this.ending = null;
    this.isRunning = false;
    this._tickInterval = null;
    this._gameLoopId   = null;
    this.networkMode   = 'LOCAL';
    this.roomCode      = null;
    this.activeAlgorithms = []; // { player, tool, runner, startNodeId, endNodeId }
    this.algorithmHistory = []; // completed algorithms for sinergia detection
    this.highlightedEdges  = new Set();
    this.highlightedNodes  = new Set();
    this.floydMatrix = null;    // last Floyd-Warshall result
    this.ffResult    = null;    // last Ford-Fulkerson result
  }

  get localPlayer() { return this.players[this.localPlayerIdx] ?? this.players[0]; }

  // ── Mission setup ──────────────────────────────────────────────────────────
  loadMission(missionId) {
    const def = missionId === 0 ? DEMO_MISSION : MISSIONS[missionId];
    if (!def) return false;

    this.mission = def;
    this.timeRemaining = def.timeLimit;
    this.objectives = def.objectives.map(o => ({ ...o, completed: false }));
    this.narrativeLog = [];
    this.pendingDecision = null;
    this.ending = null;
    this.stats  = new SessionStats();
    this.completedObjectives = new Set();
    this.activeAlgorithms = [];
    this.algorithmHistory = [];
    this.highlightedEdges = new Set();
    this.highlightedNodes = new Set();
    this.floydMatrix = null;
    this.ffResult    = null;

    // Build graph from mission definition
    this.graph = new Graph();
    (def.nodes || []).forEach(nd => {
      this.graph.addNode(nd.id, { alias: nd.alias, type: nd.type, x: nd.x, y: nd.y, emotional: nd.emotional, botType: nd.botType, backstory: nd.backstory });
    });
    (def.edges || []).forEach(([a, b, w]) => {
      this.graph.addEdge(a, b, { weight: w ?? 1, capacity: 10 });
    });

    // Apply initial state
    (def.initialCompromised || []).forEach(id => {
      const n = this.graph.getNode(id);
      if (n) { n.emotional.toxicidad = 0.9; n.emotional.estres = 0.9; }
    });
    (def.initialStressed || []).forEach(id => {
      const n = this.graph.getNode(id);
      if (n) { n.emotional.estres = 0.75; n.emotional.toxicidad = 0.3; }
    });

    // Propagation system
    this.propagation = new PropagationSystem(this.graph, this.events);

    // If infinite energy (final mission)
    if (def.infiniteEnergy) {
      this.players.forEach(p => { p.energy = 100; Object.keys(TOOLS).forEach(k => { p.toolCooldowns[k] = 0; }); });
    }

    return true;
  }

  // ── Game start ─────────────────────────────────────────────────────────────
  startGame() {
    this.isRunning = true;
    this.phase = 'GAME';
    this.propagation?.start();
    this._scheduleMissionEvents();
    this.events.emit('game:started', { mission: this.mission });
  }

  // ── Game tick (called from main loop) ──────────────────────────────────────
  tick(dt) {
    if (!this.isRunning) return;

    // Countdown timer
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    if (this.timeRemaining <= 0) this._onTimeExpired();

    // Player cooldowns & energy
    this.players.forEach(p => p.tickCooldowns(dt));

    // Infinite energy for final mission
    if (this.mission?.infiniteEnergy) {
      this.players.forEach(p => { p.energy = 100; Object.keys(TOOLS).forEach(k => { p.toolCooldowns[k] = 0; }); });
    }

    // Check objectives
    this._checkAutoObjectives();

    // DAE evaluation
    this.dae.evaluate({
      nodesPerMin: this.stats.nodesSaved / Math.max(1, (this.mission.timeLimit - this.timeRemaining) / 60),
      algosCorrect: this.stats.totalAlgos,
      eventsFailed: 0,
    }, Date.now());

    // Propagation speed from DAE
    if (this.propagation) this.propagation.setSpeed(this.dae.propSpeed);

    // Win/lose check
    const healthy = this.graph.getHealthyCount() / this.graph.getTotalNodes();
    const compromised = this.graph.getCompromisedCount() / this.graph.getTotalNodes();
    const lc = this.mission.loseCondition;
    const wc = this.mission.winCondition;

    if (lc && compromised >= lc.maxCompromised) {
      this._endGame('LOSE');
    }
  }

  _scheduleMissionEvents() {
    const events = this.mission?.events || [];
    events.forEach(ev => {
      setTimeout(() => {
        if (!this.isRunning) return;
        this.events.emit(`mission:event:${ev.type}`, ev);
        if (ev.type === 'NARRATIVE') this._addNarrative(ev);
        if (ev.type === 'DECISION')  this._triggerDecision(ev.decisionId);
        if (ev.type === 'BOT_SPAWN') this._spawnBot(ev.nodeId);
        if (ev.type === 'PHASE_CHANGE') this.events.emit('mission:phase-change', ev);
      }, ev.time * 1000);
    });

    // Valeria tips (periodic)
    const tips = this.mission?.valeriaTips || [];
    tips.forEach((tip, i) => {
      setTimeout(() => {
        if (!this.isRunning) return;
        this._addNarrative({ text: `Valeria: ${tip}`, npcId: 'valeria' });
      }, (90 + i * 120) * 1000);
    });
  }

  _addNarrative(ev) {
    const entry = { text: ev.text, npcId: ev.npcId, urgency: ev.urgency, time: Date.now() };
    this.narrativeLog.push(entry);
    if (this.narrativeLog.length > 20) this.narrativeLog.shift();
    this.events.emit('ui:narrative', entry);
  }

  _triggerDecision(decisionId) {
    const dec = this.mission.decisions[decisionId];
    if (!dec) return;
    this.pendingDecision = { id: decisionId, ...dec };
    this.propagation?.pause();
    this.events.emit('ui:decision', this.pendingDecision);
  }

  resolveDecision(choiceIndex) {
    if (!this.pendingDecision) return;
    const choice = this.pendingDecision.choices[choiceIndex];
    this.pendingDecision = null;
    this.propagation?.resume();
    this.stats.decisionsTotal++;
    if (choice?.action !== 'ignore' && choice?.action !== 'deal') this.stats.decisionsGood++;
    this.events.emit('ui:decision-resolved', { choice, choiceIndex });

    if (choice?.algo) {
      // Suggest tool use
      this.events.emit('ui:narrative', { text: `Sistema: Se sugiere usar ${choice.algo} ahora.`, npcId: 'system' });
    }
    if (choice?.ending) this.ending = choice.ending;
    if (choice?.action === 'protect' && choice?.nodeId) {
      this.propagation?.healNode(choice.nodeId);
    }
  }

  _spawnBot(nodeId) {
    const node = this.graph.getNode(nodeId);
    if (!node) return;
    node.emotional.applyToxicity(0.5);
    node.type = NodeType.BOT;
    node.botType = 'REPLICATOR';
    this.events.emit('node:bot-spawned', { nodeId });
    this._addNarrative({ text: `⚠ Nuevo bot detectado en ${node.alias}`, npcId: 'system', urgency: true });
  }

  // ── Algorithm execution ────────────────────────────────────────────────────
  executeAlgorithm(playerIdx, toolName, startNodeId, endNodeId) {
    const player = this.players[playerIdx ?? this.localPlayerIdx];
    if (!player) return false;

    const tool = TOOLS[toolName];
    if (!tool) return false;

    // Check if tool is available for this mission
    if (!this.mission?.availableTools.includes(toolName) && !this.mission?.availableTools.includes('WELDER_K')) return false;
    if (!this.mission?.availableTools.includes(toolName)) {
      // Allow WELDER_K if WELDER is available
      if (toolName === 'WELDER_K' && !this.mission?.availableTools.includes('WELDER')) return false;
    }
    if (!player.canUseTool(toolName) && !this.mission?.infiniteEnergy) return false;

    player.useTool(toolName);
    player.activeAlgorithm = toolName;

    const { AlgorithmRunner } = window.AlgorithmModule;
    const runner = new AlgorithmRunner(
      this.graph,
      (step) => this._onAlgorithmStep(playerIdx, toolName, step),
      ()     => this._onAlgorithmComplete(playerIdx, toolName),
    );

    const success = runner.run(tool.algorithm, { startId: startNodeId, endId: endNodeId });
    if (!success) return false;

    this.activeAlgorithms.push({ playerIdx, toolName, runner, startNodeId, endNodeId });
    this.stats.addAlgo(tool.algorithm);
    this.events.emit('algorithm:started', { playerIdx, toolName, startNodeId, endNodeId, color: tool.color });
    window.SoundModule?.soundManager?.playAlgoActivate(tool.algorithm);

    return true;
  }

  _onAlgorithmStep(playerIdx, toolName, step) {
    const tool = TOOLS[toolName];
    this.events.emit('algorithm:step', { playerIdx, toolName, step, color: tool?.color });
    this._applyStepToGame(toolName, step);
    this._checkSinergias();
  }

  _applyStepToGame(toolName, step) {
    const { NodeState } = window.GraphModule;
    const graph = this.graph;

    switch (step.type) {
      case 'BFS_NODE_VISIT': {
        const n = graph.getNode(step.data.nodeId);
        if (n && n.state !== NodeState.COMPROMISED) {
          n.highlightLevel = step.data.level;
          n.highlightColor = TOOLS.SCANNER.color;
          this.highlightedNodes.add(step.data.nodeId);
          // Small heal for scanned healthy nodes
          if (n.state === NodeState.STRESSED || n.state === NodeState.AT_RISK) {
            n.emotional.applyHealing(0.05);
          }
        }
        break;
      }
      case 'BFS_COMPLETE': {
        this.stats.nodesSaved += step.data.nodesPerLevel?.[0]?.length ?? 0;
        this._checkObjective('O2');
        if (step.data.maxLevel >= 3) this._checkObjective('O3');
        break;
      }
      case 'DFS_NODE_ENTER': {
        const n = graph.getNode(step.data.nodeId);
        if (n) { n.highlightColor = TOOLS.TRACER.color; this.highlightedNodes.add(step.data.nodeId); }
        if (n?.type === NodeType.BOT) this.events.emit('dfs:bot-found', { nodeId: step.data.nodeId });
        break;
      }
      case 'DFS_COMPLETE':
        this._checkObjective('O4');
        break;
      case 'DIJKSTRA_COMPLETE': {
        this._checkObjective('O1');
        this.events.emit('dijkstra:path-found', { path: step.data.path, cost: step.data.totalCost });
        break;
      }
      case 'FW_COMPLETE': {
        this.floydMatrix = step.data;
        this._checkObjective('O2');
        this.events.emit('fw:complete', step.data);
        break;
      }
      case 'PRIM_COMPLETE':
      case 'KRUSKAL_COMPLETE': {
        step.data.mstEdges.forEach(e => {
          const edge = graph.getEdge(e.from, e.to);
          if (edge && edge.state === EdgeState.BROKEN) {
            graph.restoreEdge(e.from, e.to);
            this.stats.nodesSaved++;
          }
        });
        this._checkObjective('O1');
        this.events.emit('mst:complete', step.data);
        break;
      }
      case 'FF_COMPLETE': {
        this.ffResult = step.data;
        this._checkObjective('O1');
        // Highlight min-cut edges
        step.data.minCutEdges.forEach(e => {
          const edge = graph.getEdge(e.fromId, e.toId);
          if (edge) { edge.highlighted = true; edge.highlightColor = TOOLS.FLOWGATE.color; }
        });
        this.events.emit('ff:complete', step.data);
        break;
      }
    }
  }

  _onAlgorithmComplete(playerIdx, toolName) {
    this.activeAlgorithms = this.activeAlgorithms.filter(a => a.playerIdx !== playerIdx || a.toolName !== toolName);
    const player = this.players[playerIdx];
    if (player) player.activeAlgorithm = null;

    this.algorithmHistory.push({ toolName, time: Date.now() });
    if (this.algorithmHistory.length > 10) this.algorithmHistory.shift();

    // Clear highlights after a delay
    setTimeout(() => {
      this.highlightedNodes.forEach(id => {
        const n = this.graph.getNode(id);
        if (n) { n.highlightLevel = -1; n.highlightColor = null; }
      });
      this.highlightedNodes.clear();
    }, 5000);

    this.events.emit('algorithm:complete', { playerIdx, toolName });
    window.SoundModule?.soundManager?.play('objective_done', { volume: 0.5 });
  }

  _checkSinergias() {
    const recent = this.algorithmHistory.filter(h => Date.now() - h.time < 10000);
    const recentTools = new Set(recent.map(h => h.toolName));

    SINERGIAS.forEach(s => {
      const active = s.tools.filter(t => {
        const r = this.activeAlgorithms.find(a => a.toolName === t);
        return r || recentTools.has(t);
      });
      if (active.length === s.tools.length) {
        this.stats.synergiesActivated++;
        this.events.emit('sinergia:activated', { sinergia: s });
        window.SoundModule?.soundManager?.play('sinergia');
      }
    });
  }

  // ── Objective tracking ─────────────────────────────────────────────────────
  _checkAutoObjectives() {
    const healthy = this.graph.getHealthyCount() / this.graph.getTotalNodes();
    const obj6 = this.objectives.find(o => o.id === 'O6' && !o.completed);
    if (obj6 && healthy >= (obj6.threshold ?? 0.7)) this._completeObjective('O6');

    // Informant found (mission 3)
    const obj3 = this.objectives.find(o => o.id === 'O3' && !o.completed && this.mission?.id === 3);
    if (obj3 && this.floydMatrix) {
      this._addNarrative({ text: '🔍 Floyd-Warshall reveló un nodo con comportamiento anómalo.', npcId: 'system' });
    }
  }

  _checkObjective(id) {
    const obj = this.objectives.find(o => o.id === id && !o.completed);
    if (obj) this._completeObjective(id);
  }

  _completeObjective(id) {
    const obj = this.objectives.find(o => o.id === id);
    if (!obj || obj.completed) return;
    obj.completed = true;
    this.completedObjectives.add(id);
    this.stats.totalScore += obj.points || 0;
    this.events.emit('mission:objective-complete', { objective: obj });
    window.SoundModule?.soundManager?.play('objective_done');
    this._addNarrative({ text: `✅ Objetivo completado: ${obj.text}`, npcId: 'system' });

    // Check if all primary objectives done
    const allPrimary = this.objectives.filter(o => o.type === 'PRIMARY');
    if (allPrimary.every(o => o.completed)) this._endGame('WIN');
  }

  manualCompleteObjective(id) { this._completeObjective(id); }

  _onTimeExpired() {
    if (!this.isRunning) return;
    const remaining = this.objectives.filter(o => o.type === 'PRIMARY' && !o.completed).length;
    if (remaining === 0) this._endGame('WIN');
    else this._endGame('LOSE');
  }

  _endGame(result) {
    if (!this.isRunning) return;
    this.isRunning = false;
    this.propagation?.stop();
    this.activeAlgorithms.forEach(a => a.runner?.stop());

    this.stats.finalize();
    this.phase = 'RESULTS';

    // Determine ending
    const healthy = this.graph.getHealthyCount() / this.graph.getTotalNodes();
    const tox = this.graph.globalToxicityLevel();
    let endingKey = this.ending;

    if (result === 'WIN') {
      if (healthy >= ENDINGS.A.minHealthy && tox <= ENDINGS.A.maxToxicity) endingKey = 'A';
      else if (healthy >= ENDINGS.B.minHealthy) endingKey = 'B';
      else endingKey = 'C';
    } else {
      endingKey = healthy < 0.2 ? 'D' : 'C';
    }

    const ending = ENDINGS[endingKey] || ENDINGS.C;
    this.events.emit('game:ended', { result, ending, stats: this.stats, healthy, tox });
  }

  // ── Utility actions ────────────────────────────────────────────────────────
  protectNode(nodeId, playerIdx) {
    const node = this.graph.getNode(nodeId);
    if (!node) return;
    const player = this.players[playerIdx ?? this.localPlayerIdx];
    if (!player || player.energy < 20) return;

    player.energy -= 20;
    this.propagation.healNode(nodeId);
    this.stats.nodesSaved++;

    // Complete objective for valeria
    if (nodeId === 'valeria_m' || nodeId === 'valeria_final') this._checkObjective('O1');
    this.events.emit('node:protected', { nodeId, playerIdx });
  }

  neutralizeBot(nodeId, playerIdx) {
    const node = this.graph.getNode(nodeId);
    if (!node || node.type !== NodeType.BOT) return;
    const player = this.players[playerIdx ?? this.localPlayerIdx];
    if (!player || player.energy < 30) return;

    player.energy -= 30;
    node.emotional.applyHealing(1.0);
    node.type = NodeType.USER;
    node.botType = null;
    this.stats.botsNeutralized++;
    this.stats.nodesSaved++;

    if (nodeId === 'kai_404') this._completeObjective('O3');
    if (nodeId === 'phantom_arch') this._completeObjective('O4');
    this.events.emit('bot:neutralized', { nodeId });
    window.SoundModule?.soundManager?.play('node_recovered');
  }

  cutConnection(fromId, toId) {
    this.graph.removeEdge(fromId, toId);
    this.events.emit('edge:cut', { fromId, toId });
  }

  restoreConnection(fromId, toId) {
    this.graph.restoreEdge(fromId, toId);
    this.events.emit('edge:restored', { fromId, toId });
  }

  applyMinCut() {
    if (!this.ffResult) return;
    this.ffResult.minCutEdges.forEach(e => {
      this.cutConnection(e.fromId, e.toId);
    });
    this._checkObjective('O2');
    window.SoundModule?.soundManager?.play('ff_mincut');
  }
}

// ─── Singleton ─────────────────────────────────────────────────────────────
const gameState = new GameState();
window.GameStateModule = { GameState, gameState, Player, TOOLS, SINERGIAS };
})();
