'use strict';
(function () {
const RANKING_KEY = 'cyberdetective_ranking_v1';

class RankingSystem {
  constructor(networkManager) {
    this.net    = networkManager;
    this._local = this._load();
  }

  // ── Persistence ────────────────────────────────────────────────────────────
  _load() {
    try {
      return JSON.parse(localStorage.getItem(RANKING_KEY) || '[]');
    } catch { return []; }
  }

  _save() {
    try { localStorage.setItem(RANKING_KEY, JSON.stringify(this._local)); } catch {}
  }

  // ── Add entry ──────────────────────────────────────────────────────────────
  addEntry(entry) {
    const record = {
      teamName:    entry.teamName   || 'Detectives Anónimos',
      score:       entry.score      || 0,
      missionId:   entry.missionId  || 1,
      missionName: entry.missionName|| `Misión ${entry.missionId}`,
      nodesSaved:  entry.nodesSaved || 0,
      algosUsed:   entry.algosUsed  || 0,
      time:        entry.time       || 0,
      ending:      entry.ending     || 'C',
      date:        new Date().toISOString(),
    };

    this._local.push(record);
    this._local.sort((a, b) => b.score - a.score);
    if (this._local.length > 50) this._local.splice(50);
    this._save();

    // Sync to server if connected
    this.net?.sendMissionComplete({ totalScore: record.score, nodesSaved: record.nodesSaved, timePlayed: record.time });

    return record;
  }

  // ── Get rankings ───────────────────────────────────────────────────────────
  getLocal(n = 20) { return this._local.slice(0, n); }

  async getGlobal(n = 20) {
    if (!this.net?.connected) return this.getLocal(n);
    try {
      const server = await this.net.getRanking();
      return this._merge(this._local, server).slice(0, n);
    } catch {
      return this.getLocal(n);
    }
  }

  _merge(local, server) {
    const all = [...local, ...server];
    const seen = new Set();
    return all
      .filter(r => { const k = `${r.teamName}|${r.date}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => b.score - a.score);
  }

  clearLocal() { this._local = []; this._save(); }

  // ── Leaderboard HTML ───────────────────────────────────────────────────────
  renderTable(entries) {
    if (!entries.length) return '<p class="text-sub">Sin partidas registradas aún.</p>';

    const medals = ['🥇', '🥈', '🥉'];
    const rows = entries.map((e, i) => {
      const med = medals[i] || `${i + 1}.`;
      const date = new Date(e.date).toLocaleDateString('es-ES', { day:'2-digit', month:'2-digit' });
      return `<tr class="${i < 3 ? 'top-' + (i+1) : ''}">
        <td>${med}</td>
        <td>${escapeHtml(e.teamName)}</td>
        <td class="score">${e.score.toLocaleString()}</td>
        <td>${escapeHtml(e.missionName || `M${e.missionId}`)}</td>
        <td class="ending ending-${e.ending}">${e.ending ?? '?'}</td>
        <td class="date">${date}</td>
      </tr>`;
    }).join('');

    return `<table class="ranking-table">
      <thead><tr><th>#</th><th>Equipo</th><th>Puntos</th><th>Misión</th><th>Final</th><th>Fecha</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

window.RankingModule = { RankingSystem };
})();
