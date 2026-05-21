'use strict';
(function () {
const { NodeState, EdgeState, NodeType } = window.GraphModule;

class PropagationSystem {
  constructor(graph, eventBus) {
    this.graph    = graph;
    this.events   = eventBus;
    this.tickRate = 2500; // ms between ticks (slowed for playability)
    this._timer   = null;
    this._running = false;
    this.speed    = 1.0;
    this.paused   = false;
  }

  start() {
    this._running = true;
    this._schedule();
  }

  stop() {
    this._running = false;
    clearTimeout(this._timer);
  }

  pause()  { this.paused = true;  clearTimeout(this._timer); }
  resume() { if (!this.paused) return; this.paused = false; this._schedule(); }

  setSpeed(s) { this.speed = Math.max(0.1, s); }

  _schedule() {
    if (!this._running || this.paused) return;
    this._timer = setTimeout(() => { this._tick(); this._schedule(); }, this.tickRate / this.speed);
  }

  _tick() {
    const graph = this.graph;
    const newlyCorrupted  = [];
    const newlyStressed   = [];
    const healing         = [];

    graph.nodes.forEach((node, id) => {
      const state = node.state;

      // Spread toxicity from compromised nodes
      if (state === NodeState.COMPROMISED || node.type === NodeType.BOT) {
        graph.getNeighbors(id).forEach(edge => {
          const target = graph.getNode(edge.toId);
          if (!target) return;
          if (target.state === NodeState.COMPROMISED || target.state === NodeState.SILENCED) return;
          if (target.isProtected) return;

          const baseProb = node.emotional.toxicidad * 0.35;
          const vulnFactor = target.emotional.vulnerabilidad;
          const edgeFactor = 1.0 / (edge.weight + 1);
          const stateMultiplier = {
            [NodeState.RESILIENT]:  0.08,
            [NodeState.ACTIVE]:     0.3,
            [NodeState.STRESSED]:   0.6,
            [NodeState.AT_RISK]:    0.85,
            [NodeState.SILENCED]:   0.0,
          }[target.state] ?? 0.3;

          const prob = baseProb * vulnFactor * edgeFactor * stateMultiplier;

          if (Math.random() < prob) {
            const amount = 0.12 + Math.random() * 0.1;
            newlyCorrupted.push({ nodeId: id, targetId: edge.toId, amount, edgeId: edge.id });
            // Update edge visual
            edge.toxicityFlow = Math.min(edge.capacity, edge.toxicityFlow + amount * 2);
            edge.state = edge.toxicityFlow > edge.capacity * 0.7 ? EdgeState.TOXIC : EdgeState.AT_RISK;
          }
        });
      }

      // Passive stress propagation
      if (state === NodeState.STRESSED || state === NodeState.AT_RISK) {
        graph.getNeighbors(id).forEach(edge => {
          const target = graph.getNode(edge.toId);
          if (!target) return;
          if (target.state === NodeState.ACTIVE && Math.random() < 0.12) {
            newlyStressed.push({ targetId: edge.toId, amount: 0.05 });
          }
        });
      }

      // Passive healing from resilient nodes
      if (state === NodeState.RESILIENT) {
        graph.getNeighbors(id).forEach(edge => {
          const target = graph.getNode(edge.toId);
          if (!target) return;
          if ([NodeState.STRESSED, NodeState.AT_RISK].includes(target.state) && Math.random() < 0.15) {
            healing.push({ targetId: edge.toId, amount: 0.04 });
          }
        });
      }

      // Isolation effect: nodes with 0 active connections decay
      const activeConnections = graph.getNeighbors(id).filter(e => {
        const n = graph.getNode(e.toId);
        return n && n.state !== NodeState.SILENCED && n.state !== NodeState.COMPROMISED;
      }).length;

      if (activeConnections === 0 && state !== NodeState.SILENCED && state !== NodeState.COMPROMISED) {
        node.emotional.apoyo_social  = Math.max(0, node.emotional.apoyo_social  - 0.025);
        node.emotional.vulnerabilidad = Math.min(1, node.emotional.vulnerabilidad + 0.015);
      }

      // Herd effect
      const totalNeighbors = graph.getNeighbors(id).length;
      if (totalNeighbors >= 3) {
        const stressed = graph.getNeighbors(id).filter(e => {
          const n = graph.getNode(e.toId);
          return n && (n.state === NodeState.STRESSED || n.state === NodeState.AT_RISK);
        }).length;

        if (stressed / totalNeighbors >= 0.6 && state === NodeState.ACTIVE) {
          node.emotional.estres = Math.min(1, node.emotional.estres + 0.06);
        }

        const resilient = graph.getNeighbors(id).filter(e => {
          const n = graph.getNode(e.toId);
          return n && n.state === NodeState.RESILIENT;
        }).length;

        if (resilient / totalNeighbors >= 0.6 && state === NodeState.STRESSED) {
          node.emotional.estres = Math.max(0, node.emotional.estres - 0.04);
        }
      }
    });

    // Apply corruption
    newlyCorrupted.forEach(({ nodeId, targetId, amount, edgeId }) => {
      const target = graph.getNode(targetId);
      if (!target) return;
      const prevState = target.state;
      target.emotional.applyToxicity(amount);
      const newState = target.state;

      this.events.emit('propagation:toxicity-spread', { fromId: nodeId, toId: targetId, amount, edgeId });

      if (prevState !== NodeState.COMPROMISED && newState === NodeState.COMPROMISED) {
        this.events.emit('node:corrupted', { nodeId: targetId });
      } else if (prevState !== NodeState.SILENCED && newState === NodeState.SILENCED) {
        this.events.emit('node:silenced', { nodeId: targetId });
      } else if (prevState !== NodeState.STRESSED && newState === NodeState.STRESSED) {
        this.events.emit('node:stressed', { nodeId: targetId });
      }
    });

    // Apply stress
    newlyStressed.forEach(({ targetId, amount }) => {
      const target = graph.getNode(targetId);
      if (target) target.emotional.estres = Math.min(1, target.emotional.estres + amount);
    });

    // Apply healing
    healing.forEach(({ targetId, amount }) => {
      const target = graph.getNode(targetId);
      if (target) target.emotional.applyHealing(amount);
    });

    // Influencer effect (Hubs amplify)
    graph.getHubNodes().forEach(hub => {
      if (hub.state === NodeState.COMPROMISED || hub.type === NodeType.BOT) {
        graph.getNeighbors(hub.id).forEach(edge => {
          const n = graph.getNode(edge.toId);
          if (n && n.state !== NodeState.COMPROMISED) {
            n.emotional.applyToxicity(0.03);
          }
        });
      }
    });

    this.events.emit('propagation:tick', {
      corrupted: newlyCorrupted.length,
      stressed:  newlyStressed.length,
      healed:    healing.length,
    });
  }

  // Manually corrupt a node (for bot actions)
  corruptNode(nodeId, amount = 0.3) {
    const node = this.graph.getNode(nodeId);
    if (!node) return;
    const prev = node.state;
    node.emotional.applyToxicity(amount);
    if (prev !== node.state && node.state === NodeState.COMPROMISED) {
      this.events.emit('node:corrupted', { nodeId });
    }
  }

  // Heal a node (detective action)
  healNode(nodeId, amount = 0.5) {
    const node = this.graph.getNode(nodeId);
    if (!node) return;
    node.emotional.applyHealing(amount);
    node.isProtected = true;
    this.events.emit('node:recovered', { nodeId });
    setTimeout(() => { if (node) node.isProtected = false; }, 15000);
  }
}

window.PropagationModule = { PropagationSystem };
})();
