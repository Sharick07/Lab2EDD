'use strict';
(function () {

// ─── Enums ────────────────────────────────────────────────────────────────────
const NodeType  = Object.freeze({ USER: 'USER', BOT: 'BOT', HUB: 'HUB', SERVER: 'SERVER', VICTIM: 'VICTIM' });
const NodeState = Object.freeze({ ACTIVE: 'ACTIVE', STRESSED: 'STRESSED', AT_RISK: 'AT_RISK', COMPROMISED: 'COMPROMISED', RECOVERED: 'RECOVERED', SILENCED: 'SILENCED', RESILIENT: 'RESILIENT' });
const EdgeState = Object.freeze({ HEALTHY: 'HEALTHY', AT_RISK: 'AT_RISK', TOXIC: 'TOXIC', BROKEN: 'BROKEN' });
const VisitState = Object.freeze({ UNVISITED: 'UNVISITED', IN_QUEUE: 'IN_QUEUE', VISITED: 'VISITED' });

// ─── EmotionalState ───────────────────────────────────────────────────────────
class EmotionalState {
  constructor(opts = {}) {
    this.confianza     = opts.confianza     ?? 0.7;
    this.estres        = opts.estres        ?? 0.2;
    this.toxicidad     = opts.toxicidad     ?? 0.0;
    this.apoyo_social  = opts.apoyo_social  ?? 0.6;
    this.vulnerabilidad = opts.vulnerabilidad ?? 0.3;
  }

  get estado_general() {
    if (this.toxicidad >= 0.8)                                          return NodeState.COMPROMISED;
    if (this.confianza >= 0.7 && this.apoyo_social >= 0.6)             return NodeState.RESILIENT;
    if (this.toxicidad >= 0.4 && this.estres >= 0.7)                   return NodeState.AT_RISK;
    if (this.estres >= 0.7)                                             return NodeState.STRESSED;
    if (this.toxicidad >= 0.4)                                          return NodeState.AT_RISK;
    if (this.confianza < 0.15 && this.apoyo_social < 0.1)             return NodeState.SILENCED;
    return NodeState.ACTIVE;
  }

  applyToxicity(amount) {
    this.toxicidad     = Math.min(1, this.toxicidad + amount);
    this.estres        = Math.min(1, this.estres + amount * 0.5);
    this.confianza     = Math.max(0, this.confianza - amount * 0.3);
    this.apoyo_social  = Math.max(0, this.apoyo_social - amount * 0.2);
    this.vulnerabilidad = Math.min(1, this.vulnerabilidad + amount * 0.1);
  }

  applyHealing(amount) {
    this.toxicidad     = Math.max(0, this.toxicidad - amount);
    this.estres        = Math.max(0, this.estres - amount * 0.6);
    this.confianza     = Math.min(1, this.confianza + amount * 0.4);
    this.apoyo_social  = Math.min(1, this.apoyo_social + amount * 0.3);
    this.vulnerabilidad = Math.max(0, this.vulnerabilidad - amount * 0.2);
  }

  clone() { return new EmotionalState(this); }
}

// ─── Node ─────────────────────────────────────────────────────────────────────
class GameNode {
  constructor(id, opts = {}) {
    this.id          = id;
    this.alias       = opts.alias       ?? id;
    this.type        = opts.type        ?? NodeType.USER;
    this.x           = opts.x           ?? 0;
    this.y           = opts.y           ?? 0;
    this.emotional   = new EmotionalState(opts.emotional ?? {});
    this.visitState  = VisitState.UNVISITED;
    this.botType     = opts.botType     ?? null;
    this.backstory   = opts.backstory   ?? '';
    this.isProtected = false;
    this.isSelected  = false;
    this.highlightLevel = -1;  // BFS level highlight
    this.highlightColor = null;
    this.pulsePhase  = Math.random() * Math.PI * 2;

    // For Ford-Fulkerson: set initial state based on type
    if (this.type === NodeType.BOT) {
      this.emotional.toxicidad = 0.9;
      this.emotional.estres    = 0.9;
    }
  }

  get state() { return this.emotional.estado_general; }
  get degree() { return 0; }  // Updated by graph

  get radius() {
    switch(this.type) {
      case NodeType.HUB:    return 28;
      case NodeType.SERVER: return 32;
      case NodeType.BOT:    return 14;
      default: {
        const d = this._degree || 1;
        if (d >= 15) return 22;
        if (d >= 8)  return 16;
        if (d >= 4)  return 12;
        return 9;
      }
    }
  }
}

// ─── Edge ─────────────────────────────────────────────────────────────────────
class GameEdge {
  constructor(fromId, toId, opts = {}) {
    this.id          = `${fromId}→${toId}`;
    this.fromId      = fromId;
    this.toId        = toId;
    this.weight      = opts.weight      ?? 1;
    this.capacity    = opts.capacity    ?? 10;
    this.currentFlow = opts.currentFlow ?? 0;
    this.toxicityFlow = 0;
    this.state       = EdgeState.HEALTHY;
    this.highlighted = false;
    this.highlightColor = null;
    this.particleOffset = 0;
  }

  get residualCapacity() { return this.capacity - this.currentFlow; }

  get emotionalWeight() {
    let w = this.weight;
    if (this.state === EdgeState.AT_RISK)  w *= 2;
    if (this.state === EdgeState.TOXIC)    w *= 5;
    if (this.state === EdgeState.BROKEN)   return Infinity;
    return w;
  }
}

// ─── Graph ────────────────────────────────────────────────────────────────────
class Graph {
  constructor() {
    this.nodes   = new Map();   // id → GameNode
    this.edges   = new Map();   // id → GameEdge
    this.adjList = new Map();   // id → GameEdge[]  (outgoing)
    this.adjMatrix = new Map(); // id → Map(id → weight)
  }

  addNode(id, opts) {
    const node = new GameNode(id, opts);
    this.nodes.set(id, node);
    this.adjList.set(id, []);
    this.adjMatrix.set(id, new Map());
    return node;
  }

  addEdge(fromId, toId, opts = {}, directed = false) {
    const e1 = new GameEdge(fromId, toId, opts);
    this.edges.set(e1.id, e1);
    this.adjList.get(fromId)?.push(e1);
    this.adjMatrix.get(fromId)?.set(toId, opts.weight ?? 1);

    if (!directed) {
      const e2 = new GameEdge(toId, fromId, { ...opts, id: `${toId}→${fromId}` });
      this.edges.set(e2.id, e2);
      this.adjList.get(toId)?.push(e2);
      this.adjMatrix.get(toId)?.set(fromId, opts.weight ?? 1);
    }

    // Update degree cache
    const nFrom = this.nodes.get(fromId);
    const nTo   = this.nodes.get(toId);
    if (nFrom) nFrom._degree = (nFrom._degree || 0) + 1;
    if (nTo && !directed) nTo._degree = (nTo._degree || 0) + 1;

    return e1;
  }

  getNode(id)      { return this.nodes.get(id); }
  getEdge(fId,tId) { return this.edges.get(`${fId}→${tId}`); }
  getNeighbors(id) { return (this.adjList.get(id) || []).filter(e => e.state !== EdgeState.BROKEN); }
  getAllEdgesFrom(id) { return this.adjList.get(id) || []; }

  getNodesByState(state) {
    return [...this.nodes.values()].filter(n => n.state === state);
  }

  getCompromisedCount()  { return this.getNodesByState(NodeState.COMPROMISED).length + this.getNodesByState(NodeState.SILENCED).length; }
  getHealthyCount()      { return this.getNodesByState(NodeState.ACTIVE).length + this.getNodesByState(NodeState.RESILIENT).length; }
  getAtRiskCount()       { return this.getNodesByState(NodeState.AT_RISK).length + this.getNodesByState(NodeState.STRESSED).length; }
  getTotalNodes()        { return this.nodes.size; }

  globalToxicityLevel() {
    let sum = 0;
    this.nodes.forEach(n => { sum += n.emotional.toxicidad; });
    return sum / Math.max(1, this.nodes.size);
  }

  getBotNodes() {
    return [...this.nodes.values()].filter(n => n.type === NodeType.BOT);
  }

  getHubNodes() {
    return [...this.nodes.values()].filter(n => n.type === NodeType.HUB || n._degree >= 15);
  }

  removeEdge(fromId, toId) {
    const e = this.getEdge(fromId, toId);
    if (e) e.state = EdgeState.BROKEN;
    const e2 = this.getEdge(toId, fromId);
    if (e2) e2.state = EdgeState.BROKEN;
  }

  restoreEdge(fromId, toId, weight) {
    const e = this.getEdge(fromId, toId);
    if (e) { e.state = EdgeState.HEALTHY; e.weight = weight ?? e.weight; }
    const e2 = this.getEdge(toId, fromId);
    if (e2) { e2.state = EdgeState.HEALTHY; e2.weight = weight ?? e2.weight; }
  }

  clone() {
    const g = new Graph();
    this.nodes.forEach((n, id) => {
      g.addNode(id, {
        alias: n.alias, type: n.type, x: n.x, y: n.y,
        emotional: n.emotional.clone(), botType: n.botType, backstory: n.backstory,
      });
    });
    this.edges.forEach((e, id) => {
      if (e.id === `${e.fromId}→${e.toId}`) {
        g.addEdge(e.fromId, e.toId, { weight: e.weight, capacity: e.capacity });
      }
    });
    return g;
  }

  serialize() {
    return {
      nodes: [...this.nodes.values()].map(n => ({
        id: n.id, alias: n.alias, type: n.type, x: n.x, y: n.y,
        emotional: { ...n.emotional }, botType: n.botType,
      })),
      edges: [...new Set([...this.edges.values()].map(e => {
        if (e.id === `${e.fromId}→${e.toId}`) {
          return { fromId: e.fromId, toId: e.toId, weight: e.weight, capacity: e.capacity, state: e.state };
        }
      }).filter(Boolean))],
    };
  }
}

// Export
window.GraphModule = { Graph, GameNode, GameEdge, EmotionalState, NodeType, NodeState, EdgeState, VisitState };
})();
