'use strict';
(function () {
// ─── Sound Manager ────────────────────────────────────────────────────────────
// Plug in sounds by placing .mp3/.ogg files in /assets/sounds/ and registering
// them below. All calls are safe no-ops if AudioContext is unavailable or sound
// is muted, so the game works fine without audio files.

class SoundManager {
  constructor() {
    this.ctx       = null;
    this.muted     = false;
    this.volume    = 0.7;
    this.buffers   = new Map();   // name → AudioBuffer
    this.sources   = new Map();   // name → AudioBufferSourceNode (for loops)
    this.musicGain = null;
    this.sfxGain   = null;
    this._ready    = false;
    this._queue    = [];          // sounds to play before context init

    // Music layers (activated by game state)
    this._musicLayers = {
      base:    { node: null, active: false, gain: null },
      tension: { node: null, active: false, gain: null },
      urgency: { node: null, active: false, gain: null },
      crisis:  { node: null, active: false, gain: null },
      calm:    { node: null, active: false, gain: null },
    };

    // Sound registry — map name to file path
    this._registry = {
      // ── SFX ─────────────────────────────────
      bfs_activate:     'assets/sounds/bfs_activate.mp3',
      bfs_level:        'assets/sounds/bfs_level.mp3',
      bfs_complete:     'assets/sounds/bfs_complete.mp3',
      dfs_enter:        'assets/sounds/dfs_enter.mp3',
      dfs_backtrack:    'assets/sounds/dfs_backtrack.mp3',
      dfs_complete:     'assets/sounds/dfs_complete.mp3',
      dijkstra_start:   'assets/sounds/dijkstra_start.mp3',
      dijkstra_route:   'assets/sounds/dijkstra_route.mp3',
      floyd_sweep:      'assets/sounds/floyd_sweep.mp3',
      floyd_reveal:     'assets/sounds/floyd_reveal.mp3',
      prim_grow:        'assets/sounds/prim_grow.mp3',
      kruskal_accept:   'assets/sounds/kruskal_accept.mp3',
      kruskal_reject:   'assets/sounds/kruskal_reject.mp3',
      ff_augment:       'assets/sounds/ff_augment.mp3',
      ff_mincut:        'assets/sounds/ff_mincut.mp3',
      node_corrupted:   'assets/sounds/node_corrupted.mp3',
      node_recovered:   'assets/sounds/node_recovered.mp3',
      node_silenced:    'assets/sounds/node_silenced.mp3',
      hub_critical:     'assets/sounds/hub_critical.mp3',
      hub_fallen:       'assets/sounds/hub_fallen.mp3',
      bot_spawn:        'assets/sounds/bot_spawn.mp3',
      sinergia:         'assets/sounds/sinergia.mp3',
      objective_done:   'assets/sounds/objective_done.mp3',
      mission_success:  'assets/sounds/mission_success.mp3',
      mission_fail:     'assets/sounds/mission_fail.mp3',
      narrative_reveal: 'assets/sounds/narrative_reveal.mp3',
      click_confirm:    'assets/sounds/click_confirm.mp3',
      alert_pulse:      'assets/sounds/alert_pulse.mp3',
      // ── Music layers ─────────────────────────
      music_base:       'assets/sounds/music_base.mp3',
      music_tension:    'assets/sounds/music_tension.mp3',
      music_urgency:    'assets/sounds/music_urgency.mp3',
      music_crisis:     'assets/sounds/music_crisis.mp3',
      music_calm:       'assets/sounds/music_calm.mp3',
    };
  }

  async init() {
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.musicGain = this.ctx.createGain();
      this.sfxGain   = this.ctx.createGain();
      this.musicGain.connect(this.ctx.destination);
      this.sfxGain.connect(this.ctx.destination);
      this.musicGain.gain.value = this.volume * 0.6;
      this.sfxGain.gain.value   = this.volume;

      await this._preload();
      this._ready = true;
      this._queue.forEach(fn => fn());
      this._queue = [];
    } catch (e) {
      console.warn('[Sound] AudioContext unavailable:', e.message);
    }
  }

  async _preload() {
    const entries = Object.entries(this._registry);
    const results = await Promise.allSettled(entries.map(([name, path]) => this._loadBuffer(name, path)));
    const loaded  = results.filter(r => r.status === 'fulfilled').length;
    console.log(`[Sound] Loaded ${loaded}/${entries.length} audio files`);
  }

  async _loadBuffer(name, path) {
    try {
      const res  = await fetch(path);
      if (!res.ok) return;
      const ab   = await res.arrayBuffer();
      const buf  = await this.ctx.decodeAudioData(ab);
      this.buffers.set(name, buf);
    } catch (_) { /* file not found — silent */ }
  }

  play(name, opts = {}) {
    if (this.muted) return;
    if (!this._ready) { this._queue.push(() => this.play(name, opts)); return; }
    const buf = this.buffers.get(name);
    if (!buf) return;

    const source = this.ctx.createBufferSource();
    source.buffer = buf;
    source.loop   = opts.loop ?? false;

    const gainNode = this.ctx.createGain();
    gainNode.gain.value = (opts.volume ?? 1.0) * this.volume;
    source.connect(gainNode);
    gainNode.connect(opts.music ? this.musicGain : this.sfxGain);
    source.start(this.ctx.currentTime + (opts.delay ?? 0));

    if (opts.loop) this.sources.set(name, source);
    return source;
  }

  stop(name) {
    const s = this.sources.get(name);
    if (s) { try { s.stop(); } catch (_) {} this.sources.delete(name); }
  }

  // Music layer control based on toxicity level
  updateMusicLayers(toxicity) {
    if (!this._ready) return;
    this._setLayer('base',    true,            1.0);
    this._setLayer('tension', toxicity > 0.4,  Math.min(1, (toxicity - 0.4) / 0.3));
    this._setLayer('urgency', toxicity > 0.7,  Math.min(1, (toxicity - 0.7) / 0.3));
    this._setLayer('crisis',  toxicity > 0.9,  1.0);
    this._setLayer('calm',    toxicity < 0.3,  Math.min(1, 1 - toxicity / 0.3));
  }

  _setLayer(name, active, volume) {
    const layer = this._musicLayers[name];
    if (!layer) return;
    if (active && !layer.active) {
      layer.node = this.play(`music_${name}`, { loop: true, music: true, volume: 0 });
      layer.active = true;
    }
    if (layer.node && layer.gain) {
      layer.gain.gain.linearRampToValueAtTime(active ? volume * 0.6 : 0, this.ctx.currentTime + 2);
    }
    if (!active && layer.active) {
      setTimeout(() => { this.stop(`music_${name}`); layer.active = false; }, 2000);
    }
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.sfxGain)   this.sfxGain.gain.value   = this.volume;
    if (this.musicGain) this.musicGain.gain.value  = this.volume * 0.6;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.ctx.suspend ? (this.muted ? this.ctx.suspend() : this.ctx.resume()) : null;
    return this.muted;
  }

  // Convenience: algorithm sounds
  playAlgoActivate(algo) {
    const map = { BFS: 'bfs_activate', DFS: 'dfs_enter', DIJKSTRA: 'dijkstra_start', FLOYD_WARSHALL: 'floyd_sweep', PRIM: 'prim_grow', KRUSKAL: 'prim_grow', FORD_FULKERSON: 'ff_augment' };
    this.play(map[algo] ?? 'click_confirm');
  }
}

window.SoundModule = { SoundManager };
})();
