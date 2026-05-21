'use strict';
(function () {
// ─── Algorithm Result Types ───────────────────────────────────────────────────
class AlgorithmStep {
  constructor(type, data) { this.type = type; this.data = data; this.timestamp = Date.now(); }
}

// ─── BFS ─────────────────────────────────────────────────────────────────────
function* bfsGenerator(graph, startId) {
  const { EdgeState } = window.GraphModule;
  const visited = new Map(); // id → level
  const parent  = new Map();
  const queue   = [[startId, 0]];
  visited.set(startId, 0);

  yield new AlgorithmStep('BFS_START', { nodeId: startId });

  while (queue.length > 0) {
    const [current, level] = queue.shift();
    yield new AlgorithmStep('BFS_NODE_VISIT', { nodeId: current, level });

    const neighbors = graph.getNeighbors(current);
    for (const edge of neighbors) {
      if (!visited.has(edge.toId)) {
        visited.set(edge.toId, level + 1);
        parent.set(edge.toId, current);
        queue.push([edge.toId, level + 1]);
        yield new AlgorithmStep('BFS_EDGE_TRAVERSE', { fromId: current, toId: edge.toId, level: level + 1 });
      }
    }
  }

  // Build levels map
  const nodesPerLevel = {};
  visited.forEach((lvl, id) => {
    if (!nodesPerLevel[lvl]) nodesPerLevel[lvl] = [];
    nodesPerLevel[lvl].push(id);
  });

  yield new AlgorithmStep('BFS_COMPLETE', { visited: [...visited.entries()], parent: [...parent.entries()], nodesPerLevel, maxLevel: Math.max(...visited.values()) });
}

// ─── DFS ─────────────────────────────────────────────────────────────────────
function* dfsGenerator(graph, startId, targetId = null) {
  const visited = new Set();
  const parent  = new Map();
  const order   = [];

  yield new AlgorithmStep('DFS_START', { nodeId: startId });

  function* dfsVisit(nodeId, depth) {
    visited.add(nodeId);
    order.push(nodeId);
    yield new AlgorithmStep('DFS_NODE_ENTER', { nodeId, depth });

    if (targetId && nodeId === targetId) {
      yield new AlgorithmStep('DFS_TARGET_FOUND', { nodeId, path: buildPath(parent, startId, targetId) });
      return true;
    }

    const neighbors = graph.getNeighbors(nodeId);
    for (const edge of neighbors) {
      if (!visited.has(edge.toId)) {
        parent.set(edge.toId, nodeId);
        yield new AlgorithmStep('DFS_EDGE_TRAVERSE', { fromId: nodeId, toId: edge.toId, depth: depth + 1 });
        const found = yield* dfsVisit(edge.toId, depth + 1);
        if (found) return true;
        yield new AlgorithmStep('DFS_BACKTRACK', { nodeId: edge.toId, returnTo: nodeId });
      }
    }
    return false;
  }

  yield* dfsVisit(startId, 0);
  yield new AlgorithmStep('DFS_COMPLETE', { order, parent: [...parent.entries()] });
}

function buildPath(parent, start, end) {
  const path = [];
  let cur = end;
  while (cur !== undefined) { path.unshift(cur); cur = parent.get(cur); }
  return path[0] === start ? path : null;
}

// ─── Dijkstra ─────────────────────────────────────────────────────────────────
function* dijkstraGenerator(graph, startId, endId) {
  const INF = Infinity;
  const dist = new Map();
  const prev = new Map();
  const visited = new Set();

  graph.nodes.forEach((_, id) => dist.set(id, INF));
  dist.set(startId, 0);

  // Priority queue (min-heap via sorted array for simplicity)
  const pq = [{ id: startId, dist: 0 }];

  yield new AlgorithmStep('DIJKSTRA_START', { startId, endId });

  while (pq.length > 0) {
    pq.sort((a, b) => a.dist - b.dist);
    const { id: current, dist: currentDist } = pq.shift();

    if (visited.has(current)) continue;
    visited.add(current);

    yield new AlgorithmStep('DIJKSTRA_NODE_PROCESS', {
      nodeId: current, distance: currentDist,
      distancesSnapshot: [...dist.entries()].filter(([, d]) => d !== INF),
    });

    if (current === endId) break;

    for (const edge of graph.getNeighbors(current)) {
      const w = edge.emotionalWeight;
      if (w === INF) continue;
      const newDist = currentDist + w;
      if (newDist < dist.get(edge.toId)) {
        dist.set(edge.toId, newDist);
        prev.set(edge.toId, current);
        pq.push({ id: edge.toId, dist: newDist });
        yield new AlgorithmStep('DIJKSTRA_DISTANCE_UPDATE', {
          nodeId: edge.toId, newDist, via: current, edgeWeight: w,
        });
      }
    }
  }

  // Reconstruct path
  const path = [];
  let cur = endId;
  while (prev.has(cur)) { path.unshift(cur); cur = prev.get(cur); }
  if (cur === startId) path.unshift(startId);

  yield new AlgorithmStep('DIJKSTRA_COMPLETE', {
    path, totalCost: dist.get(endId) ?? INF, allDistances: [...dist.entries()],
  });
}

// ─── Floyd-Warshall ───────────────────────────────────────────────────────────
function* floydWarshallGenerator(graph) {
  const ids  = [...graph.nodes.keys()];
  const n    = ids.length;
  const idx  = new Map(ids.map((id, i) => [id, i]));
  const INF  = Infinity;

  // Build initial matrix
  const D = Array.from({ length: n }, () => Array(n).fill(INF));
  const P = Array.from({ length: n }, () => Array(n).fill(null));
  for (let i = 0; i < n; i++) D[i][i] = 0;

  graph.edges.forEach(e => {
    const fi = idx.get(e.fromId), ti = idx.get(e.toId);
    if (fi !== undefined && ti !== undefined && e.emotionalWeight < D[fi][ti]) {
      D[fi][ti] = e.emotionalWeight;
      P[fi][ti] = e.toId;
    }
  });

  yield new AlgorithmStep('FW_START', { ids, initialMatrix: D.map(r => [...r]) });

  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (D[i][k] + D[k][j] < D[i][j]) {
          D[i][j] = D[i][k] + D[k][j];
          P[i][j] = P[i][k];
          if ((i * n + j) % 8 === 0) {
            yield new AlgorithmStep('FW_RELAX', { i, j, k, nodeI: ids[i], nodeJ: ids[j], nodeK: ids[k], newDist: D[i][j] });
          }
        }
      }
    }
    yield new AlgorithmStep('FW_K_COMPLETE', { k, nodeK: ids[k], matrixSnapshot: D.map(r => [...r]) });
  }

  // Find most central node (min avg distance)
  const rowSums = D.map((row, i) => ({ id: ids[i], sum: row.filter(d => d !== INF).reduce((a, b) => a + b, 0) }));
  rowSums.sort((a, b) => a.sum - b.sum);
  const mostCentral = rowSums[0];

  yield new AlgorithmStep('FW_COMPLETE', {
    ids, matrix: D.map(r => [...r]), predecessor: P,
    mostCentral: mostCentral?.id, rowSums,
  });
}

// ─── Prim ─────────────────────────────────────────────────────────────────────
function* primGenerator(graph, startId) {
  const inMST = new Set([startId]);
  const mstEdges = [];
  let totalCost = 0;

  yield new AlgorithmStep('PRIM_START', { startId });

  while (inMST.size < graph.nodes.size) {
    let bestEdge = null;
    let bestWeight = Infinity;

    inMST.forEach(nodeId => {
      for (const edge of graph.getNeighbors(nodeId)) {
        if (!inMST.has(edge.toId) && edge.emotionalWeight < bestWeight) {
          bestWeight = edge.emotionalWeight;
          bestEdge   = edge;
        }
      }
    });

    if (!bestEdge) break;

    inMST.add(bestEdge.toId);
    mstEdges.push(bestEdge);
    totalCost += bestWeight;

    yield new AlgorithmStep('PRIM_EDGE_ADDED', {
      fromId: bestEdge.fromId, toId: bestEdge.toId,
      weight: bestWeight, totalCost, mstSize: inMST.size,
    });
  }

  yield new AlgorithmStep('PRIM_COMPLETE', { mstEdges: mstEdges.map(e => ({ from: e.fromId, to: e.toId, w: e.weight })), totalCost });
}

// ─── Kruskal ──────────────────────────────────────────────────────────────────
function* kruskalGenerator(graph) {
  const parent = new Map();
  const rank   = new Map();
  graph.nodes.forEach((_, id) => { parent.set(id, id); rank.set(id, 0); });

  function find(x) {
    if (parent.get(x) !== x) parent.set(x, find(parent.get(x)));
    return parent.get(x);
  }
  function union(x, y) {
    const px = find(x), py = find(y);
    if (px === py) return false;
    if (rank.get(px) < rank.get(py)) parent.set(px, py);
    else if (rank.get(px) > rank.get(py)) parent.set(py, px);
    else { parent.set(py, px); rank.set(px, rank.get(px) + 1); }
    return true;
  }

  // Deduplicate edges (only one direction per pair)
  const seen = new Set();
  const sortedEdges = [...graph.edges.values()]
    .filter(e => {
      const key = [e.fromId, e.toId].sort().join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return e.state !== 'BROKEN';
    })
    .sort((a, b) => a.emotionalWeight - b.emotionalWeight);

  const mstEdges = [];
  let totalCost = 0;

  yield new AlgorithmStep('KRUSKAL_START', { edgeCount: sortedEdges.length });

  for (const edge of sortedEdges) {
    yield new AlgorithmStep('KRUSKAL_EDGE_CONSIDER', { fromId: edge.fromId, toId: edge.toId, weight: edge.emotionalWeight });

    if (union(edge.fromId, edge.toId)) {
      mstEdges.push(edge);
      totalCost += edge.emotionalWeight;
      yield new AlgorithmStep('KRUSKAL_EDGE_ACCEPT', { fromId: edge.fromId, toId: edge.toId, weight: edge.emotionalWeight, totalCost });
    } else {
      yield new AlgorithmStep('KRUSKAL_EDGE_REJECT', { fromId: edge.fromId, toId: edge.toId, reason: 'CYCLE' });
    }

    if (mstEdges.length === graph.nodes.size - 1) break;
  }

  yield new AlgorithmStep('KRUSKAL_COMPLETE', { mstEdges: mstEdges.map(e => ({ from: e.fromId, to: e.toId, w: e.weight })), totalCost });
}

// ─── Ford-Fulkerson (Edmonds-Karp: BFS for augmenting paths) ──────────────────
function* fordFulkersonGenerator(graph, sourceId, sinkId) {
  // Build residual capacity map
  const cap = new Map(); // `fromId|toId` → capacity

  const getKey = (f, t) => `${f}|${t}`;
  const getCap  = (f, t) => cap.get(getKey(f, t)) ?? 0;
  const setCap  = (f, t, v) => cap.set(getKey(f, t), v);

  graph.edges.forEach(e => {
    if (e.id === `${e.fromId}→${e.toId}`) { // deduplicate
      setCap(e.fromId, e.toId, (getCap(e.fromId, e.toId) || 0) + e.capacity);
      // Reverse edge with 0 initial capacity
      if (!cap.has(getKey(e.toId, e.fromId))) setCap(e.toId, e.fromId, 0);
    }
  });

  let maxFlow = 0;
  const augPaths = [];

  yield new AlgorithmStep('FF_START', { sourceId, sinkId });

  // BFS to find augmenting path
  function bfsPath() {
    const visited = new Set([sourceId]);
    const parent  = new Map();
    const queue   = [sourceId];
    while (queue.length) {
      const u = queue.shift();
      if (u === sinkId) break;
      for (const [key, c] of cap.entries()) {
        const [from, to] = key.split('|');
        if (from === u && !visited.has(to) && c > 0) {
          visited.add(to);
          parent.set(to, u);
          queue.push(to);
        }
      }
    }
    if (!visited.has(sinkId)) return null;
    const path = [];
    let cur = sinkId;
    while (cur !== sourceId) { path.unshift(cur); cur = parent.get(cur); }
    path.unshift(sourceId);
    return path;
  }

  let iteration = 0;
  while (iteration < 20) {
    iteration++;
    const path = bfsPath();
    if (!path) break;

    // Find min capacity along path
    let pathFlow = Infinity;
    for (let i = 0; i < path.length - 1; i++) {
      pathFlow = Math.min(pathFlow, getCap(path[i], path[i + 1]));
    }

    yield new AlgorithmStep('FF_AUGMENTING_PATH', { path, pathFlow });

    // Update residual capacities
    for (let i = 0; i < path.length - 1; i++) {
      const u = path[i], v = path[i + 1];
      setCap(u, v, getCap(u, v) - pathFlow);
      setCap(v, u, getCap(v, u) + pathFlow);
      yield new AlgorithmStep('FF_FLOW_UPDATE', { fromId: u, toId: v, flowAdded: pathFlow, remaining: getCap(u, v) });
    }

    maxFlow += pathFlow;
    augPaths.push({ path, flow: pathFlow });
  }

  // Find min-cut edges via BFS on residual
  const reachable = new Set([sourceId]);
  const q = [sourceId];
  while (q.length) {
    const u = q.shift();
    for (const [key, c] of cap.entries()) {
      const [from, to] = key.split('|');
      if (from === u && !reachable.has(to) && c > 0) {
        reachable.add(to);
        q.push(to);
      }
    }
  }
  const minCutEdges = [];
  for (const [key] of cap.entries()) {
    const [from, to] = key.split('|');
    if (reachable.has(from) && !reachable.has(to) && graph.getEdge(from, to)) {
      minCutEdges.push({ fromId: from, toId: to });
    }
  }

  yield new AlgorithmStep('FF_COMPLETE', { maxFlow, minCutEdges, augPaths });
}

// ─── Algorithm Runner (step timing) ──────────────────────────────────────────
const STEP_DELAYS = {
  BFS_NODE_VISIT:         280,
  BFS_EDGE_TRAVERSE:      60,
  DFS_NODE_ENTER:         200,
  DFS_EDGE_TRAVERSE:      80,
  DFS_BACKTRACK:          100,
  DFS_TARGET_FOUND:       300,
  DIJKSTRA_NODE_PROCESS:  120,
  DIJKSTRA_DISTANCE_UPDATE: 60,
  FW_K_COMPLETE:          200,
  FW_RELAX:               20,
  PRIM_EDGE_ADDED:        250,
  KRUSKAL_EDGE_CONSIDER:  100,
  KRUSKAL_EDGE_ACCEPT:    220,
  KRUSKAL_EDGE_REJECT:    120,
  FF_AUGMENTING_PATH:     350,
  FF_FLOW_UPDATE:         80,
  DEFAULT:                100,
};

class AlgorithmRunner {
  constructor(graph, onStep, onComplete) {
    this.graph      = graph;
    this.onStep     = onStep;
    this.onComplete = onComplete;
    this.generator  = null;
    this.running    = false;
    this.paused     = false;
    this._timer     = null;
  }

  run(algorithmName, params) {
    if (this.running) this.stop();
    const gen = AlgorithmRunner.createGenerator(algorithmName, this.graph, params);
    if (!gen) return false;
    this.generator = gen;
    this.running   = true;
    this.paused    = false;
    this._tick();
    return true;
  }

  static createGenerator(name, graph, p = {}) {
    switch (name) {
      case 'BFS':           return bfsGenerator(graph, p.startId);
      case 'DFS':           return dfsGenerator(graph, p.startId, p.endId ?? null);
      case 'DIJKSTRA':      return dijkstraGenerator(graph, p.startId, p.endId);
      case 'FLOYD_WARSHALL':return floydWarshallGenerator(graph);
      case 'PRIM':          return primGenerator(graph, p.startId);
      case 'KRUSKAL':       return kruskalGenerator(graph);
      case 'FORD_FULKERSON':return fordFulkersonGenerator(graph, p.startId, p.endId);
      default: return null;
    }
  }

  _tick() {
    if (!this.running || this.paused) return;
    const result = this.generator.next();
    if (result.done) {
      this.running = false;
      this.onComplete?.();
      return;
    }
    const step = result.value;
    this.onStep?.(step);
    const delay = STEP_DELAYS[step.type] ?? STEP_DELAYS.DEFAULT;
    this._timer = setTimeout(() => this._tick(), delay);
  }

  pause()  { this.paused = true;  clearTimeout(this._timer); }
  resume() { this.paused = false; this._tick(); }
  stop()   { this.running = false; this.paused = false; clearTimeout(this._timer); }
  setSpeed(multiplier) {
    Object.keys(STEP_DELAYS).forEach(k => {
      STEP_DELAYS[k] = Math.max(10, STEP_DELAYS[k] / multiplier);
    });
  }
}

window.AlgorithmModule = {
  bfsGenerator, dfsGenerator, dijkstraGenerator, floydWarshallGenerator,
  primGenerator, kruskalGenerator, fordFulkersonGenerator,
  AlgorithmRunner, AlgorithmStep, STEP_DELAYS,
};
})();
