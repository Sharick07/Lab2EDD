'use strict';
(function () {
const { NodeType, NodeState, EdgeState } = window.GraphModule;
const { hexToRgba } = window.ParticleModule;

// ─── Color palette (exact GDD colors) ────────────────────────────────────────
const COLORS = {
  bg:           '#0A0E1A',
  bgPanel:      '#141C2E',
  nodeActive:   '#00D4FF',
  nodeRisk:     '#FFB800',
  nodeCompromised: '#FF3B3B',
  nodeRecovered:  '#00FF8C',
  nodeNeutral:  '#4A6FA5',
  nodeSilenced: '#3A3A4A',
  nodeResilient:'#00FFCC',
  nodeBot:      '#8B00FF',
  nodeHub:      '#FFD700',
  nodeServer:   '#FF6600',
  nodeVictim:   '#FF88AA',
  edgeHealthy:  '#00D4FF',
  edgeRisk:     '#FFB800',
  edgeToxic:    '#FF3B3B',
  edgeBroken:   '#2A3040',
  algoColors: {
    SCANNER:    '#0099FF',
    TRACER:     '#CC00FF',
    PATHFINDER: '#FFD700',
    GLOBALNET:  '#FF6600',
    WELDER:     '#00FF44',
    WELDER_K:   '#00CC33',
    FLOWGATE:   '#FF0066',
  },
  text:         '#E8F4FD',
  textSub:      '#8BA7CC',
  textCode:     '#00FF8C',
  alert:        '#FF3B3B',
};

const NODE_STATE_COLOR = {
  [NodeState.ACTIVE]:       COLORS.nodeActive,
  [NodeState.STRESSED]:     COLORS.nodeRisk,
  [NodeState.AT_RISK]:      '#FF9900',
  [NodeState.COMPROMISED]:  COLORS.nodeCompromised,
  [NodeState.RECOVERED]:    COLORS.nodeRecovered,
  [NodeState.SILENCED]:     COLORS.nodeSilenced,
  [NodeState.RESILIENT]:    COLORS.nodeResilient,
};

// ─── Camera ───────────────────────────────────────────────────────────────────
class Camera {
  constructor() {
    this.x    = 0; this.y = 0;  // offset
    this.zoom = 1.0;
    this.minZoom = 0.3; this.maxZoom = 3.0;
    this._dragging = false;
    this._lastX = 0; this._lastY = 0;
  }

  worldToScreen(wx, wy) {
    return { x: (wx - this.x) * this.zoom, y: (wy - this.y) * this.zoom };
  }

  screenToWorld(sx, sy) {
    return { x: sx / this.zoom + this.x, y: sy / this.zoom + this.y };
  }

  applyToContext(ctx) {
    ctx.setTransform(this.zoom, 0, 0, this.zoom, -this.x * this.zoom, -this.y * this.zoom);
  }

  pan(dx, dy) {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
  }

  zoomAt(cx, cy, factor) {
    const wx = cx / this.zoom + this.x;
    const wy = cy / this.zoom + this.y;
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    this.x = wx - cx / this.zoom;
    this.y = wy - cy / this.zoom;
  }

  centerOn(wx, wy, canvasW, canvasH) {
    this.x = wx - canvasW / (2 * this.zoom);
    this.y = wy - canvasH / (2 * this.zoom);
  }
}

// ─── Renderer ─────────────────────────────────────────────────────────────────
class Renderer {
  constructor(canvas, particles) {
    this.canvas    = canvas;
    this.ctx       = canvas.getContext('2d');
    this.particles = particles;
    this.camera    = new Camera();
    this.graph     = null;
    this.gs        = null;   // reference to gameState
    this._time     = 0;
    this._dijkstraPath  = null;
    this._dijkstraTimer = 0;
    this._ffMinCut      = null;
    this._ffMinCutTimer = 0;
    this._floydOverlay  = false;
    this._floydTimer    = 0;
    this._bfsLevels     = {};   // nodeId → level
    this._dfsTrace      = [];   // nodeId list
    this._algorithmColor = null;

    this._setupInput();
  }

  _setupInput() {
    const canvas = this.canvas;
    let dragStart = null;

    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      this.camera.zoomAt(e.offsetX, e.offsetY, factor);
    }, { passive: false });

    canvas.addEventListener('mousedown', e => {
      if (e.button === 1 || e.button === 2) {
        dragStart = { x: e.offsetX, y: e.offsetY };
        canvas.style.cursor = 'grabbing';
        e.preventDefault();
      }
    });

    canvas.addEventListener('mousemove', e => {
      if (dragStart) {
        this.camera.pan(e.offsetX - dragStart.x, e.offsetY - dragStart.y);
        dragStart = { x: e.offsetX, y: e.offsetY };
      }
    });

    canvas.addEventListener('mouseup', e => {
      if (dragStart) { dragStart = null; canvas.style.cursor = 'default'; }
    });

    canvas.addEventListener('contextmenu', e => e.preventDefault());
  }

  setGraph(graph) {
    this.graph = graph;
    this._fitGraph();
  }

  _fitGraph() {
    if (!this.graph) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    this.graph.nodes.forEach(n => {
      minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x); maxY = Math.max(maxY, n.y);
    });
    const W = this.canvas.width, H = this.canvas.height;
    const gW = maxX - minX + 200, gH = maxY - minY + 200;
    const zoom = Math.min(W / gW, H / gH, 1.5) * 0.85;
    this.camera.zoom = zoom;
    this.camera.x = minX - 100 - (W / zoom - gW) / 2;
    this.camera.y = minY - 100 - (H / zoom - gH) / 2;
  }

  onAlgorithmStep(step, color) {
    this._algorithmColor = color;
    switch (step.type) {
      case 'BFS_NODE_VISIT':
        this._bfsLevels[step.data.nodeId] = step.data.level;
        if (this.graph) {
          const n = this.graph.getNode(step.data.nodeId);
          if (n) {
            const sp = this.camera.worldToScreen(n.x, n.y);
            this.particles.emitBFSWave(sp.x, sp.y, step.data.level, color);
          }
        }
        break;
      case 'DFS_NODE_ENTER':
        this._dfsTrace.push(step.data.nodeId);
        if (this.graph) {
          const n = this.graph.getNode(step.data.nodeId);
          if (n) { const sp = this.camera.worldToScreen(n.x, n.y); this.particles.emitDFSTrail(sp.x, sp.y, color); }
        }
        break;
      case 'DFS_BACKTRACK':
        this._dfsTrace.pop();
        break;
      case 'DIJKSTRA_COMPLETE':
        this._dijkstraPath  = step.data.path;
        this._dijkstraTimer = 6;
        break;
      case 'PRIM_EDGE_ADDED':
      case 'KRUSKAL_EDGE_ACCEPT':
        if (this.graph) {
          const e = this.graph.getEdge(step.data.fromId, step.data.toId);
          if (e) { e.highlighted = true; e.highlightColor = color; setTimeout(() => { if(e) { e.highlighted = false; } }, 3000); }
          const na = this.graph.getNode(step.data.fromId), nb = this.graph.getNode(step.data.toId);
          if (na && nb) {
            const sa = this.camera.worldToScreen(na.x, na.y), sb = this.camera.worldToScreen(nb.x, nb.y);
            this.particles.emitPropagation(sa.x, sa.y, sb.x, sb.y, color);
          }
        }
        break;
      case 'FF_COMPLETE':
        this._ffMinCut = step.data.minCutEdges;
        this._ffMinCutTimer = 8;
        break;
      case 'FW_COMPLETE':
        this._floydOverlay = true;
        this._floydTimer   = 5;
        if (this.graph) this.particles.emitFloydSweep(this.canvas.width, this.canvas.height);
        break;
    }
  }

  render(dt, now) {
    this._time += dt;
    this._dijkstraTimer  = Math.max(0, this._dijkstraTimer  - dt);
    this._ffMinCutTimer  = Math.max(0, this._ffMinCutTimer  - dt);
    this._floydTimer     = Math.max(0, this._floydTimer     - dt);
    if (this._dijkstraTimer  === 0) this._dijkstraPath = null;
    if (this._ffMinCutTimer  === 0) this._ffMinCut     = null;
    if (this._floydTimer     === 0) this._floydOverlay  = false;

    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;

    // Background
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);

    // Draw ambient grid
    this._drawGrid(ctx, W, H);

    // Apply camera transform
    this.camera.applyToContext(ctx);

    if (this.graph) {
      this._drawEdges(ctx, dt);
      this._drawNodes(ctx, dt);
      this._drawDFSTrace(ctx);
      this._drawDijkstraPath(ctx);
      this._drawMinCut(ctx);
    }

    // Reset transform for particles + Floyd overlay (screen space)
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    this.particles.update(now);
    this.particles.draw(ctx);

    if (this._floydOverlay && this.gs?.floydMatrix) {
      this._drawFloydOverlay(ctx, W, H);
    }

    // Draw remote player cursors
    this._drawRemoteCursors(ctx);
  }

  _drawGrid(ctx, W, H) {
    const step = 50 * this.camera.zoom;
    const offX = (-this.camera.x * this.camera.zoom) % step;
    const offY = (-this.camera.y * this.camera.zoom) % step;
    ctx.strokeStyle = 'rgba(74,111,165,0.06)';
    ctx.lineWidth = 0.5;
    for (let x = offX; x < W; x += step) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
    for (let y = offY; y < H; y += step) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
  }

  _drawEdges(ctx, dt) {
    this.graph.edges.forEach(edge => {
      if (edge.id !== `${edge.fromId}→${edge.toId}`) return; // skip reverse duplicates in rendering
      const nA = this.graph.getNode(edge.fromId), nB = this.graph.getNode(edge.toId);
      if (!nA || !nB) return;

      const state = edge.state;
      let color, width, alpha;

      if (edge.highlighted && edge.highlightColor) {
        color = edge.highlightColor; width = 4; alpha = 0.9;
      } else if (this._dijkstraPath) {
        const idx = this._dijkstraPath.indexOf(edge.fromId);
        if (idx >= 0 && this._dijkstraPath[idx + 1] === edge.toId) {
          color = COLORS.algoColors.PATHFINDER; width = 5; alpha = 1.0;
        } else {
          color = COLORS.edgeHealthy; width = 1; alpha = 0.25;
        }
      } else if (this._ffMinCut && this._ffMinCut.some(e => e.fromId === edge.fromId && e.toId === edge.toId)) {
        color = COLORS.algoColors.FLOWGATE; width = 5; alpha = 1.0;
      } else {
        switch (state) {
          case EdgeState.HEALTHY:  color = COLORS.edgeHealthy; width = 1.5; alpha = 0.55; break;
          case EdgeState.AT_RISK:  color = COLORS.edgeRisk;    width = 2.5; alpha = 0.7;  break;
          case EdgeState.TOXIC:    color = COLORS.edgeToxic;   width = 3.5; alpha = 0.8;  break;
          case EdgeState.BROKEN:   color = COLORS.edgeBroken;  width = 1;   alpha = 0.3;  break;
          default:                 color = COLORS.edgeHealthy; width = 1.5; alpha = 0.4;
        }
      }

      ctx.save();
      ctx.strokeStyle = hexToRgba(color, alpha);
      ctx.lineWidth   = width / this.camera.zoom;

      if (state === EdgeState.BROKEN) {
        ctx.setLineDash([6 / this.camera.zoom, 6 / this.camera.zoom]);
      } else {
        ctx.setLineDash([]);
      }

      if (color !== COLORS.edgeBroken && color !== COLORS.edgeHealthy) {
        ctx.shadowBlur  = 8 / this.camera.zoom;
        ctx.shadowColor = color;
      }

      ctx.beginPath();
      ctx.moveTo(nA.x, nA.y);
      ctx.lineTo(nB.x, nB.y);
      ctx.stroke();

      // Flowing particles on edge
      if (state === EdgeState.TOXIC && Math.random() < 0.05) {
        const sp1 = this.camera.worldToScreen(nA.x, nA.y);
        const sp2 = this.camera.worldToScreen(nB.x, nB.y);
        this.particles.emitPropagation(sp1.x, sp1.y, sp2.x, sp2.y, COLORS.edgeToxic);
      }

      // Weight label (zoom-dependent)
      if (this.camera.zoom > 0.8 && edge.weight !== 1 && state !== EdgeState.BROKEN) {
        const mx = (nA.x + nB.x) / 2, my = (nA.y + nB.y) / 2;
        ctx.font      = `${Math.min(12 / this.camera.zoom, 14)}px monospace`;
        ctx.fillStyle = hexToRgba(color, 0.7);
        ctx.textAlign = 'center';
        ctx.fillText(edge.weight.toFixed(0), mx, my - 6 / this.camera.zoom);
      }

      ctx.restore();
    });
  }

  _drawNodes(ctx, dt) {
    this.graph.nodes.forEach(node => {
      const r   = node.radius;
      const t   = this._time + node.pulsePhase;
      const state = node.state;

      let baseColor = NODE_STATE_COLOR[state] || COLORS.nodeNeutral;
      if (node.type === NodeType.BOT)    baseColor = COLORS.nodeBot;
      if (node.type === NodeType.HUB)    baseColor = state === NodeState.COMPROMISED ? COLORS.nodeCompromised : COLORS.nodeHub;
      if (node.type === NodeType.SERVER) baseColor = state === NodeState.COMPROMISED ? COLORS.nodeCompromised : COLORS.nodeServer;
      if (node.type === NodeType.VICTIM) baseColor = state === NodeState.COMPROMISED ? COLORS.nodeCompromised : COLORS.nodeVictim;

      if (node.highlightColor) baseColor = node.highlightColor;

      // Pulse effect
      let pulse = 0;
      if (state === NodeState.COMPROMISED || node.type === NodeType.BOT) {
        pulse = Math.sin(t * 4) * 0.3 + 0.7;
      } else if (state === NodeState.ACTIVE || state === NodeState.RESILIENT) {
        pulse = Math.sin(t * 1.5) * 0.1 + 0.9;
      } else if (state === NodeState.AT_RISK || state === NodeState.STRESSED) {
        pulse = Math.sin(t * 2.5) * 0.2 + 0.8;
      } else {
        pulse = 0.7;
      }

      ctx.save();

      // Glow / shadow
      const glowStrength = (state === NodeState.COMPROMISED || node.type === NodeType.BOT) ? 15 : (state === NodeState.RECOVERED ? 12 : 8);
      ctx.shadowBlur  = glowStrength / this.camera.zoom * pulse;
      ctx.shadowColor = baseColor;

      // Selection ring
      if (node.isSelected) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth   = 3 / this.camera.zoom;
        ctx.beginPath();
        ctx.arc(node.x, node.y, r * 1.8 / this.camera.zoom * 0.7 + r * 0.3, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Protection shield
      if (node.isProtected) {
        ctx.strokeStyle = hexToRgba('#00FF8C', 0.5 + Math.sin(t * 3) * 0.3);
        ctx.lineWidth   = 2 / this.camera.zoom;
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 8 / this.camera.zoom, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Hub rings
      if (node.type === NodeType.HUB || node.type === NodeType.SERVER) {
        ctx.strokeStyle = hexToRgba(baseColor, 0.25);
        ctx.lineWidth   = 1.5 / this.camera.zoom;
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 10 / this.camera.zoom, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 18 / this.camera.zoom, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Bot shape (hexagon)
      if (node.type === NodeType.BOT) {
        ctx.fillStyle = hexToRgba(baseColor, pulse * 0.85);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const angle = (Math.PI / 3) * i - Math.PI / 6;
          const px = node.x + r * Math.cos(angle), py = node.y + r * Math.sin(angle);
          i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = hexToRgba(baseColor, pulse);
        ctx.lineWidth   = 1.5 / this.camera.zoom;
        ctx.stroke();
      } else {
        // Normal circle
        ctx.fillStyle = hexToRgba(baseColor, pulse * 0.8);
        ctx.beginPath();
        ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(baseColor, Math.min(1, pulse + 0.2));
        ctx.lineWidth   = 1.5 / this.camera.zoom;
        ctx.stroke();
      }

      // BFS level number
      if (node.highlightLevel >= 0 && this.camera.zoom > 0.5) {
        ctx.font      = `bold ${Math.min(11 / this.camera.zoom, 16)}px monospace`;
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`[${node.highlightLevel}]`, node.x, node.y);
      }

      // Alias label
      if (this.camera.zoom > 0.5) {
        const fontSize = Math.min(9 / this.camera.zoom, 13);
        ctx.font      = `${fontSize}px monospace`;
        ctx.fillStyle = hexToRgba(COLORS.text, 0.85);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.shadowBlur  = 3;
        ctx.shadowColor = COLORS.bg;
        ctx.fillText(node.alias, node.x, node.y + r + 3 / this.camera.zoom);
      }

      ctx.restore();
    });
  }

  _drawDFSTrace(ctx) {
    if (this._dfsTrace.length < 2) return;
    ctx.save();
    ctx.strokeStyle = hexToRgba(COLORS.algoColors.TRACER, 0.8);
    ctx.lineWidth   = 3 / this.camera.zoom;
    ctx.shadowBlur  = 10;
    ctx.shadowColor = COLORS.algoColors.TRACER;
    ctx.setLineDash([]);
    ctx.beginPath();
    for (let i = 0; i < this._dfsTrace.length; i++) {
      const n = this.graph.getNode(this._dfsTrace[i]);
      if (!n) continue;
      i === 0 ? ctx.moveTo(n.x, n.y) : ctx.lineTo(n.x, n.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawDijkstraPath(ctx) {
    if (!this._dijkstraPath || this._dijkstraPath.length < 2) return;
    ctx.save();
    ctx.strokeStyle = hexToRgba(COLORS.algoColors.PATHFINDER, 0.95);
    ctx.lineWidth   = 4 / this.camera.zoom;
    ctx.shadowBlur  = 12;
    ctx.shadowColor = COLORS.algoColors.PATHFINDER;
    ctx.setLineDash([8 / this.camera.zoom, 4 / this.camera.zoom]);
    ctx.lineDashOffset = -this._time * 30;
    ctx.beginPath();
    for (let i = 0; i < this._dijkstraPath.length; i++) {
      const n = this.graph.getNode(this._dijkstraPath[i]);
      if (!n) continue;
      i === 0 ? ctx.moveTo(n.x, n.y) : ctx.lineTo(n.x, n.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawMinCut(ctx) {
    if (!this._ffMinCut) return;
    this._ffMinCut.forEach(({ fromId, toId }) => {
      const nA = this.graph.getNode(fromId), nB = this.graph.getNode(toId);
      if (!nA || !nB) return;
      ctx.save();
      ctx.strokeStyle = hexToRgba(COLORS.algoColors.FLOWGATE, 0.9 + Math.sin(this._time * 5) * 0.1);
      ctx.lineWidth   = 5 / this.camera.zoom;
      ctx.shadowBlur  = 15;
      ctx.shadowColor = COLORS.algoColors.FLOWGATE;
      const mx = (nA.x + nB.x) / 2, my = (nA.y + nB.y) / 2;
      const dx = nB.x - nA.x, dy = nB.y - nA.y;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      const nx = -dy / len * 20, ny = dx / len * 20;
      ctx.beginPath();
      ctx.moveTo(mx - nx, my - ny);
      ctx.lineTo(mx + nx, my + ny);
      ctx.stroke();
      ctx.restore();
    });
  }

  _drawFloydOverlay(ctx, W, H) {
    const fm = this.gs?.floydMatrix;
    if (!fm) return;
    const alpha = Math.min(1, this._floydTimer / 1.5) * 0.85;

    ctx.save();
    ctx.fillStyle = hexToRgba('#0A0E1A', alpha * 0.75);
    ctx.fillRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);

    ctx.strokeStyle = hexToRgba('#FF6600', alpha * 0.7);
    ctx.lineWidth = 1;
    ctx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);

    ctx.fillStyle = hexToRgba('#FF6600', alpha);
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('GLOBALNET — Floyd-Warshall — Análisis completo de la red', W * 0.13, H * 0.14);

    if (fm.mostCentral) {
      ctx.fillStyle = hexToRgba('#FFD700', alpha);
      ctx.font = '13px monospace';
      ctx.fillText(`▶ Nodo más central: ${fm.mostCentral}`, W * 0.13, H * 0.2);
      ctx.fillText(`▶ Distancia promedio mínima de toda la red`, W * 0.13, H * 0.24);
    }

    // Mini matrix (only if small enough)
    const ids = fm.ids?.slice(0, 6) ?? [];
    const matrix = fm.matrix;
    if (ids.length > 0 && matrix) {
      const cell = 55;
      const sx = W * 0.13, sy = H * 0.32;
      ctx.font = '10px monospace';
      ctx.fillStyle = hexToRgba('#8BA7CC', alpha);
      ids.forEach((id, j) => { ctx.fillText(id.slice(0,6), sx + 60 + j * cell, sy - 8); });
      ids.forEach((id, i) => {
        ctx.fillStyle = hexToRgba('#8BA7CC', alpha);
        ctx.fillText(id.slice(0,6), sx, sy + i * cell * 0.6 + 14);
        ids.forEach((_, j) => {
          const v = matrix[i]?.[j];
          const txt = v === Infinity ? '∞' : (v === undefined ? '?' : v.toFixed(1));
          const isCentral = (fm.mostCentral === ids[i] || fm.mostCentral === ids[j]);
          ctx.fillStyle = hexToRgba(isCentral ? '#FFD700' : '#00FF8C', alpha * 0.8);
          ctx.fillText(txt, sx + 60 + j * cell, sy + i * cell * 0.6 + 14);
        });
      });
    }

    ctx.restore();
  }

  _drawRemoteCursors(ctx) {
    if (!this.gs) return;
    this.gs.players.forEach((p, i) => {
      if (p.isLocal || !p.cursorX) return;
      const colors = ['#FF6600', '#00FF44', '#FF0066', '#CC00FF'];
      ctx.save();
      ctx.fillStyle = colors[i % colors.length];
      ctx.font = '11px monospace';
      ctx.fillText(`▲ ${p.name}`, p.cursorX + 10, p.cursorY);
      ctx.restore();
    });
  }

  resize(W, H) {
    this.canvas.width  = W;
    this.canvas.height = H;
    this._fitGraph();
  }

  getNodeAt(sx, sy) {
    if (!this.graph) return null;
    const w = this.camera.screenToWorld(sx, sy);
    let best = null, bestDist = 30 / this.camera.zoom;
    this.graph.nodes.forEach(n => {
      const dx = n.x - w.x, dy = n.y - w.y;
      const d  = Math.sqrt(dx * dx + dy * dy);
      if (d < bestDist) { bestDist = d; best = n; }
    });
    return best;
  }
}

window.RendererModule = { Renderer, Camera, COLORS };
})();
