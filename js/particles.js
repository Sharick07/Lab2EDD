'use strict';
(function () {
class Particle {
  constructor(x, y, vx, vy, color, size, life, opts = {}) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.color  = color;
    this.size   = size;
    this.life   = life;
    this.maxLife = life;
    this.gravity = opts.gravity  ?? 0;
    this.fadeOut = opts.fadeOut  ?? true;
    this.shrink  = opts.shrink   ?? false;
    this.glow    = opts.glow     ?? false;
    this.shape   = opts.shape    ?? 'circle'; // circle | square | triangle
    this.trail   = [];
    this.trailLen = opts.trailLen ?? 0;
    this.dead = false;
  }

  update(dt) {
    if (this.trailLen > 0) this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > this.trailLen) this.trail.shift();
    this.x  += this.vx * dt;
    this.y  += this.vy * dt;
    this.vy += this.gravity * dt;
    this.life -= dt;
    if (this.life <= 0) this.dead = true;
  }

  draw(ctx) {
    if (this.dead) return;
    const alpha = this.fadeOut ? Math.max(0, this.life / this.maxLife) : 1;
    const size  = this.shrink  ? this.size * (this.life / this.maxLife) : this.size;
    const col   = hexToRgba(this.color, alpha);

    // Trail
    if (this.trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(this.trail[0].x, this.trail[0].y);
      for (let i = 1; i < this.trail.length; i++) ctx.lineTo(this.trail[i].x, this.trail[i].y);
      ctx.strokeStyle = hexToRgba(this.color, alpha * 0.3);
      ctx.lineWidth   = size * 0.5;
      ctx.stroke();
    }

    if (this.glow) {
      ctx.shadowBlur  = size * 3;
      ctx.shadowColor = this.color;
    }

    ctx.fillStyle = col;
    ctx.beginPath();
    switch (this.shape) {
      case 'square':
        ctx.fillRect(this.x - size / 2, this.y - size / 2, size, size);
        break;
      case 'triangle': {
        ctx.moveTo(this.x, this.y - size);
        ctx.lineTo(this.x + size, this.y + size);
        ctx.lineTo(this.x - size, this.y + size);
        ctx.closePath();
        ctx.fill();
        break;
      }
      default:
        ctx.arc(this.x, this.y, size, 0, Math.PI * 2);
        ctx.fill();
    }

    if (this.glow) { ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; }
  }
}

function hexToRgba(hex, alpha = 1) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

class ParticleSystem {
  constructor() {
    this.pool    = [];
    this.maxSize = 1200;
    this._last   = 0;
  }

  update(now) {
    const dt = Math.min((now - this._last) / 1000, 0.05) * 60;
    this._last = now;
    for (let i = this.pool.length - 1; i >= 0; i--) {
      this.pool[i].update(dt);
      if (this.pool[i].dead) this.pool.splice(i, 1);
    }
  }

  draw(ctx) {
    ctx.save();
    this.pool.forEach(p => p.draw(ctx));
    ctx.restore();
  }

  _add(p) {
    if (this.pool.length >= this.maxSize) this.pool.splice(0, 20);
    this.pool.push(p);
  }

  // ── Effects ──────────────────────────────────────────
  emitBFSWave(x, y, level, color) {
    const count = 12 + level * 4;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count;
      const speed = 60 + level * 20;
      this._add(new Particle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, color, 3 + Math.random() * 2, 0.6 + level * 0.1, { fadeOut: true, glow: true, trailLen: 4 }));
    }
  }

  emitDFSTrail(x, y, color) {
    for (let i = 0; i < 6; i++) {
      this._add(new Particle(x + (Math.random() - 0.5) * 8, y + (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30,
        color, 3, 0.8, { fadeOut: true, glow: true }));
    }
  }

  emitCorruption(x, y) {
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 30 + Math.random() * 60;
      this._add(new Particle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed,
        '#FF3B3B', 2 + Math.random() * 3, 0.8 + Math.random() * 0.4,
        { fadeOut: true, shrink: true, glow: true }));
    }
  }

  emitRecovery(x, y) {
    for (let i = 0; i < 20; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 80;
      this._add(new Particle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed * 0.5,
        Math.random() > 0.5 ? '#00FF8C' : '#00D4FF',
        2 + Math.random() * 4, 1.0, { fadeOut: true, glow: true, gravity: -15 }));
    }
  }

  emitAlgorithmBurst(x, y, color, count = 30) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 150;
      this._add(new Particle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed,
        color, 3 + Math.random() * 3, 0.6 + Math.random() * 0.6,
        { fadeOut: true, glow: true, shrink: true, trailLen: 5 }));
    }
  }

  emitPropagation(x1, y1, x2, y2, color) {
    const steps = 5;
    for (let s = 0; s < steps; s++) {
      const t  = s / steps;
      const px = x1 + (x2 - x1) * t + (Math.random() - 0.5) * 10;
      const py = y1 + (y2 - y1) * t + (Math.random() - 0.5) * 10;
      const dx = (x2 - x1) * 0.3 + (Math.random() - 0.5) * 20;
      const dy = (y2 - y1) * 0.3 + (Math.random() - 0.5) * 20;
      this._add(new Particle(px, py, dx, dy, color, 2, 0.5 + s * 0.1, { fadeOut: true }));
    }
  }

  emitHubCollapse(x, y) {
    for (let i = 0; i < 60; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 80 + Math.random() * 200;
      const colors = ['#FF3B3B', '#FF6600', '#FF0066', '#8B00FF'];
      this._add(new Particle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed,
        colors[Math.floor(Math.random() * colors.length)],
        3 + Math.random() * 5, 1.2, { fadeOut: true, glow: true, gravity: 30 }));
    }
  }

  emitFloydSweep(canvasW, canvasH) {
    const count = 30;
    for (let i = 0; i < count; i++) {
      const x = Math.random() * canvasW;
      const y = Math.random() * canvasH;
      this._add(new Particle(x, y, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20,
        '#FF6600', 2, 1.5, { fadeOut: true, glow: true }));
    }
  }

  emitMinCut(x, y) {
    for (let i = 0; i < 15; i++) {
      this._add(new Particle(x + (Math.random() - 0.5) * 20, y + (Math.random() - 0.5) * 20,
        (Math.random() - 0.5) * 40, -30 - Math.random() * 60,
        '#FF0066', 3, 1.0, { fadeOut: true, glow: true, gravity: 20 }));
    }
  }

  // Background ambient particles (stars/data)
  emitAmbient(x, y, color = '#4A6FA5') {
    this._add(new Particle(x, y, (Math.random() - 0.5) * 5, -5 - Math.random() * 10,
      color, 1, 2.0 + Math.random(), { fadeOut: true }));
  }

  clear() { this.pool = []; }
}

window.ParticleModule = { ParticleSystem, Particle, hexToRgba };
})();
