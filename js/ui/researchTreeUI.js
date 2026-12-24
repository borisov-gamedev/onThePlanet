import { REGISTRY } from '../registry.js';
import { CONFIG, CATALOG } from '../config.js';
import { STRUCTURE_DEFS } from '../systems/structures.js';
import { formatBytes, formatHz } from '../systems/research.js';
import { getIcon } from '../icons/index.js';

// RESEARCH_TREE_UI_V2_CRISP
const fmtKg = w => w >= 1 ? w.toFixed(1) : Number(w.toFixed(2)).toString();
const fmtDurSec = sec => {
  const hrs = sec / 3600;
  if (hrs >= 2880) return `${(hrs / 2880).toFixed(2)} лет`;
  if (hrs >= 720) return `${(hrs / 720).toFixed(1)} мес.`;
  if (hrs >= 24) return `${(hrs / 24).toFixed(1)} дн.`;
  const mins = Math.max(1, Math.round(sec / 60)), hh = Math.floor(mins / 60), mm = mins % 60;
  return hh === 0 ? `${mm} мин` : mm ? `${hh} ч ${mm} мин` : `${hh} ч`;
};

const FONT_STEPS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18];
const BASE_FONT_PX = 11;

const STATION_COLS = [
  { level: 1, title: 'Исследовательский стол',             sub: '1 Бит/сек' },
  { level: 2, title: 'Продвинутый исследовательский стол', sub: '1 Бит/сек' },
  { level: 3, title: 'Исследовательский монитор',          sub: 'Серверы + Капсула' },
  { level: 4, title: 'ИИ-Ядро (Авто)',                     sub: 'Пост-индустрия' },
];

const CAT_SECTIONS = [
  { id: 'structures', label: 'Строения',           color: '#38bdf8' },
  { id: 'tools',      label: 'Инструменты',        color: '#fb923c' },
  { id: 'weapons',    label: 'Оружие',             color: '#f87171' },
  { id: 'armor',      label: 'Одежда и броня',     color: '#facc15' },
  { id: 'science',    label: 'Датчики и наука',    color: '#c084fc' },
  { id: 'resources',  label: 'Еда, био и ресурсы', color: '#4ade80' },
];

function getStationColIdx(n) {
  if (n.requiresAiCore || (n.tableLevel || 1) >= 4) return 3;
  if ((n.tableLevel || 1) === 3) return 2;
  if ((n.tableLevel || 1) === 2) return 1;
  return 0;
}

function getStationMeta(node) {
  if (node.requiresAiCore || (node.tableLevel || 1) >= 4) return { level: 4, short: 'ИИ-Ядро', full: 'ИИ-Ядро (авто + Капсула)', cls: 'rt-st-ai' };
  if ((node.tableLevel || 1) === 3) return { level: 3, short: 'Монитор', full: 'Исследовательский монитор (+ Серверы и Капсула)', cls: 'rt-st-pc' };
  if ((node.tableLevel || 1) === 2) return { level: 2, short: 'Продв. стол', full: 'Продвинутый исследовательский стол (1 Бит/сек)', cls: 'rt-st-tbl' };
  return { level: 1, short: 'Стол', full: 'Исследовательский стол (1 Бит/сек)', cls: 'rt-st-tbl' };
}

export class ResearchTreeUI {
  constructor(structureUI) {
    this.ui = structureUI;
    this.panX = 24;
    this.panY = 20;
    this.fontIdx = FONT_STEPS.indexOf(10); // 10 px (~91%)
    this.selectedId = null;
    this.lastSessionKey = '';
    this.selectedDurationMin = null;

    this._panning = false;
    this._moved = false;
    this._sx = 0; this._sy = 0; this._ox = 0; this._oy = 0;
    this._stageEl = null; this._zoomLblEl = null; this._wrapEl = null;
    this._nodeEls = new Map();
    this._edgeEls = [];
    this._colEls = [];
    this._catEls = [];
    this._layout = null; this._ctx = null; this._st = null;

    this.bindGlobalPanEvents();
  }

  get fontPx() { return FONT_STEPS[this.fontIdx] || BASE_FONT_PX; }
  get scale() { return this.fontPx / BASE_FONT_PX; }

  bindGlobalPanEvents() {
    window.addEventListener('mousemove', e => {
      if (!this._panning) return;
      const dx = e.clientX - this._sx, dy = e.clientY - this._sy;
      if (!this._moved) {
        if (Math.hypot(dx, dy) <= 4) return;
        this._moved = true;
      }
      this.panX = this._ox + dx;
      this.panY = this._oy + dy;
      this.applyPan();
    });
    window.addEventListener('mouseup', () => { this._panning = false; });
  }

  /* RT_CLEAN_LR_LAYOUT_V3 */
  computeLayout(allNodes) {
    const NODE_W = 220, NODE_H = 64, SUB_GAP = 40, COL_GAP = 92, ROW_GAP = 10;
    const TOP_PAD = 58, CAT_HD_H = 24, CAT_GAP = 16;

    const TIER_UNLOCK_NODE_BY_STATION = { 0: 'bp_advanced_table', 1: 'bp_computer_core', 2: 'bp_ai_core' };
    const TIER_UNLOCK_TARGET = { bp_advanced_table: 1, bp_computer_core: 2, bp_ai_core: 3 };

    const byId = new Map(allNodes.map(n => [n.id, n]));
    const childrenMap = new Map(allNodes.map(n => [n.id, []]));
    for (const n of allNodes) {
      for (const p of (n.prereqs || [])) if (childrenMap.has(p)) childrenMap.get(p).push(n.id);
    }

    const groups = STATION_COLS.map((meta, gi) => ({ ...meta, gi, nodes: [] }));
    for (const n of allNodes) groups[getStationColIdx(n)].nodes.push(n);

    const pos = new Map();
    const colRects = [];
    const catRects = [];
    let cursorX = 24;
    let maxH = 360;

    for (const g of groups) {
      if (!g.nodes.length) continue;
      const gStartX = cursorX;
      const gSet = new Set(g.nodes.map(n => n.id));
      const unlockId = TIER_UNLOCK_NODE_BY_STATION[g.gi] || null;
      const regularNodes = g.nodes.filter(n => n.id !== unlockId);

      // Строгая топологическая глубина внутри станции: если A открывает B, то col(B) > col(A) (строго правее)
      const colOf = new Map();
      for (const n of g.nodes) colOf.set(n.id, 0);
      for (let iter = 0; iter < Math.max(8, g.nodes.length); iter++) {
        let changed = false;
        for (const n of g.nodes) {
          let want = colOf.get(n.id);
          for (const p of (n.prereqs || [])) {
            if (gSet.has(p)) want = Math.max(want, colOf.get(p) + 1);
          }
          if (want > colOf.get(n.id)) { colOf.set(n.id, want); changed = true; }
        }
        if (!changed) break;
      }

      const maxRegCol = regularNodes.length ? Math.max(...regularNodes.map(n => colOf.get(n.id) || 0)) : 0;
      const unlockCol = unlockId && gSet.has(unlockId) ? Math.max(maxRegCol, colOf.get(unlockId) || 0) : maxRegCol;
      const totalCols = Math.max(1, unlockCol + 1);
      const gWidth = totalCols * NODE_W + (totalCols - 1) * SUB_GAP;

      let cursorY = TOP_PAD;

      // Открывающее следующий тир строение — в верхнем правом углу своего тира
      if (unlockId && gSet.has(unlockId)) {
        const ux = gStartX + unlockCol * (NODE_W + SUB_GAP);
        pos.set(unlockId, { x: ux, y: cursorY, w: NODE_W, h: NODE_H, stationIdx: g.gi, isTierUnlock: true });
        cursorY += NODE_H + 14;
      }

      for (const cat of CAT_SECTIONS) {
        const list = regularNodes.filter(n => (n.category || 'structures') === cat.id);
        if (!list.length) continue;

        catRects.push({
          x: gStartX, y: cursorY, w: gWidth, h: CAT_HD_H,
          label: `${cat.label} (${list.length})`, color: cat.color, stationIdx: g.gi,
        });
        cursorY += CAT_HD_H + 8;

        const buckets = Array.from({ length: totalCols }, () => []);
        for (const n of list) buckets[colOf.get(n.id) || 0].push(n);

        let maxRowsInCat = 0;
        for (let ci = 0; ci < totalCols; ci++) {
          const b = buckets[ci];
          b.sort((a, bNode) => {
            const pA = (a.prereqs || []).map(pid => pos.get(pid)?.y).filter(v => v !== undefined);
            const pB = (bNode.prereqs || []).map(pid => pos.get(pid)?.y).filter(v => v !== undefined);
            const yA = pA.length ? pA.reduce((s, v) => s + v, 0) / pA.length : 1e9;
            const yB = pB.length ? pB.reduce((s, v) => s + v, 0) / pB.length : 1e9;
            if (Math.abs(yA - yB) > 1) return yA - yB;
            return (a.tier - bNode.tier) || ((a.bytes || 0) - (bNode.bytes || 0));
          });
          maxRowsInCat = Math.max(maxRowsInCat, b.length);
          for (let ri = 0; ri < b.length; ri++) {
            const n = b[ri];
            pos.set(n.id, {
              x: gStartX + ci * (NODE_W + SUB_GAP),
              y: cursorY + ri * (NODE_H + ROW_GAP),
              w: NODE_W, h: NODE_H, stationIdx: g.gi,
            });
          }
        }
        cursorY += maxRowsInCat * (NODE_H + ROW_GAP) + CAT_GAP;
      }

      maxH = Math.max(maxH, cursorY + 24);
      colRects.push({
        x: gStartX - 14, w: gWidth + 28,
        title: g.title, sub: `${g.sub} • ${g.nodes.length}`,
        stationIdx: g.gi,
      });
      cursorX = gStartX + gWidth + COL_GAP;
    }

    // Одна стрелка от открывающего тир строения прямо на заголовок следующего тира (без веера на все крафты)
    const edges = [];
    for (const n of allNodes) {
      const toStation = getStationColIdx(n);
      for (const preId of (n.prereqs || [])) {
        if (!pos.has(preId)) continue;
        if (TIER_UNLOCK_TARGET[preId] === toStation) continue;
        edges.push({ from: preId, to: n.id, isTierEdge: false });
      }
    }
    for (const [fromId, targetStationIdx] of Object.entries(TIER_UNLOCK_TARGET)) {
      if (pos.has(fromId) && colRects.some(c => c.stationIdx === targetStationIdx)) {
        edges.push({ from: fromId, toStationIdx: targetStationIdx, isTierEdge: true });
      }
    }

    return { allNodes, byId, childrenMap, pos, colRects, catRects, edges, totalW: cursorX + 24, totalH: maxH };
  }

  applyPan() {
    if (this._stageEl) {
      this._stageEl.style.transform = `translate3d(${Math.round(this.panX)}px, ${Math.round(this.panY)}px, 0)`;
    }
  }

  // Чёткий шрифтовой зум без CSS scale(): пересчитываем все координаты и шрифт в целых пикселях!
  applyLayoutZoom() {
    if (!this._layout) return;
    const sc = this.scale;
    const fPx = this.fontPx;
    const metaPx = Math.max(6, Math.round(fPx * 0.84));
    const hdPx = Math.max(7, Math.round(fPx * 0.96));
    const catPx = Math.max(7, Math.round(fPx * 0.88));
    const icoBox = Math.max(16, Math.round(34 * sc));
    const padX = Math.max(4, Math.round(8 * sc));
    const padY = Math.max(3, Math.round(6 * sc));
    const gap = Math.max(4, Math.round(8 * sc));

    if (this._zoomLblEl) this._zoomLblEl.textContent = `${fPx}px (${Math.round(sc * 100)}%)`;

    for (const c of this._colEls) {
      const r = c.rect;
      c.lane.style.left = `${Math.round(r.x * sc)}px`;
      c.lane.style.width = `${Math.round(r.w * sc)}px`;
      c.lane.style.height = `${Math.round(this._layout.totalH * sc)}px`;
      c.hd.style.left = `${Math.round((r.x + 6) * sc)}px`;
      c.hd.style.top = `${Math.round(8 * sc)}px`;
      c.hd.style.width = `${Math.round((r.w - 12) * sc)}px`;
      c.hd.style.fontSize = `${hdPx}px`;
      c.hd.style.padding = `${Math.max(2, Math.round(4 * sc))}px ${Math.max(4, Math.round(8 * sc))}px`;
    }

    for (const c of this._catEls) {
      const r = c.rect;
      c.el.style.left = `${Math.round(r.x * sc)}px`;
      c.el.style.top = `${Math.round(r.y * sc)}px`;
      c.el.style.width = `${Math.round(r.w * sc)}px`;
      c.el.style.height = `${Math.round(r.h * sc)}px`;
      c.el.style.fontSize = `${catPx}px`;
    }

    for (const [id, el] of this._nodeEls.entries()) {
      const p = this._layout.pos.get(id);
      if (!p) continue;
      el.style.left = `${Math.round(p.x * sc)}px`;
      el.style.top = `${Math.round(p.y * sc)}px`;
      el.style.width = `${Math.round(p.w * sc)}px`;
      el.style.height = `${Math.round(p.h * sc)}px`;
      el.style.padding = `${padY}px ${padX}px`;
      el.style.gap = `${gap}px`;
      const ico = el.querySelector('.rt-node-ico');
      if (ico) { ico.style.width = `${icoBox}px`; ico.style.height = `${icoBox}px`; }
      const nm = el.querySelector('.rt-node-name');
      if (nm) nm.style.fontSize = `${fPx}px`;
      const mt = el.querySelector('.rt-node-meta');
      if (mt) mt.style.fontSize = `${metaPx}px`;
    }

    for (const { edge, path } of this._edgeEls) {
      const p1 = this._layout.pos.get(edge.from);
      if (!p1) continue;
      const x1 = Math.round((p1.x + p1.w) * sc), y1 = Math.round((p1.y + p1.h / 2) * sc);
      if (edge.isTierEdge) {
        const col = this._layout.colRects.find(c => c.stationIdx === edge.toStationIdx);
        if (!col) continue;
        const x2 = Math.round((col.x + 4) * sc), y2 = Math.round(24 * sc);
        const dx = Math.max(Math.round(34 * sc), Math.round(Math.abs(x2 - x1) * 0.5));
        path.setAttribute('d', `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
        path.style.strokeWidth = `${Math.max(2, Math.round(3 * sc))}px`;
        continue;
      }
      const p2 = this._layout.pos.get(edge.to);
      if (!p2) continue;
      const x2 = Math.round(p2.x * sc), y2 = Math.round((p2.y + p2.h / 2) * sc);
      const dx = Math.max(Math.round(28 * sc), Math.round(Math.abs(x2 - x1) * 0.42));
      path.setAttribute('d', `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
    }

    this.applyPan();
  }

  setFontIdxAt(nextIdx, anchorX = null, anchorY = null) {
    const clamped = Math.max(0, Math.min(FONT_STEPS.length - 1, nextIdx));
    if (clamped === this.fontIdx) return;
    const oldScale = this.scale;
    this.fontIdx = clamped;
    const newScale = this.scale;
    if (anchorX !== null && anchorY !== null) {
      this.panX = anchorX - (anchorX - this.panX) * (newScale / oldScale);
      this.panY = anchorY - (anchorY - this.panY) * (newScale / oldScale);
    }
    this.applyLayoutZoom();
  }

  fitView(stationMin = 0, stationMax = 3) {
    if (!this._wrapEl || !this._layout) return;
    const rect = this._wrapEl.getBoundingClientRect();
    const W = rect.width || 720, H = rect.height || 520;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of this._layout.pos.values()) {
      if (p.stationIdx < stationMin || p.stationIdx > stationMax) continue;
      minX = Math.min(minX, p.x - 18); minY = Math.min(minY, p.y - 62);
      maxX = Math.max(maxX, p.x + p.w + 18); maxY = Math.max(maxY, p.y + p.h + 24);
    }
    if (!Number.isFinite(minX)) return;
    const spanW = Math.max(220, maxX - minX), spanH = Math.max(220, maxY - minY);
    const idealScale = Math.min(W / spanW, H / spanH) * 0.92;
    let bestIdx = 0;
    for (let i = 0; i < FONT_STEPS.length; i++) {
      if (FONT_STEPS[i] / BASE_FONT_PX <= idealScale + 0.04) bestIdx = i;
    }
    this.fontIdx = Math.max(0, Math.min(FONT_STEPS.length - 1, bestIdx));
    const sc = this.scale;
    this.panX = (W - spanW * sc) / 2 - minX * sc;
    this.panY = Math.min(18, (H - spanH * sc) / 2 - minY * sc);
    this.applyLayoutZoom();
  }

  centerOnNode(nodeId) {
    const p = this._layout?.pos.get(nodeId);
    if (!p || !this._wrapEl) return;
    const rect = this._wrapEl.getBoundingClientRect();
    if (this.fontPx < 9) this.fontIdx = FONT_STEPS.indexOf(10);
    const sc = this.scale;
    this.panX = (rect.width || 720) / 2 - (p.x + p.w / 2) * sc;
    this.panY = (rect.height || 520) / 2 - (p.y + p.h / 2) * sc;
    this.applyLayoutZoom();
  }

  applyHighlight() {
    const focus = this.selectedId;
    const anc = new Set(), desc = new Set();
    if (focus && this._layout) {
      for (const p of (this._layout.byId.get(focus)?.prereqs || [])) anc.add(p);
      for (const c of (this._layout.childrenMap.get(focus) || [])) desc.add(c);
    }
    for (const [id, el] of this._nodeEls.entries()) {
      el.classList.toggle('rt-selected', id === this.selectedId);
      el.classList.toggle('rt-hl-in', Boolean(focus && anc.has(id)));
      el.classList.toggle('rt-hl-out', Boolean(focus && desc.has(id)));
      el.classList.toggle('rt-dim', Boolean(focus && id !== focus && !anc.has(id) && !desc.has(id)));
    }
    for (const { edge, path } of this._edgeEls) {
      const isIn = Boolean(focus && !edge.isTierEdge && edge.to === focus && anc.has(edge.from));
      const isOut = Boolean(focus && ((edge.isTierEdge && edge.from === focus) || (!edge.isTierEdge && edge.from === focus && desc.has(edge.to))));
      path.classList.toggle('rt-edge-in', isIn);
      path.classList.toggle('rt-edge-out', isOut);
      path.classList.toggle('rt-edge-dim', Boolean(focus && !isIn && !isOut));
    }
  }

  getStationContext(st, ctx) {
    const tLevel = st ? (STRUCTURE_DEFS[st.kind]?.tableLevel || 1) : 0;
    const isAi = tLevel >= 4, isPc = tLevel === 3, isTable = tLevel === 1 || tLevel === 2;
    const cluster = (isPc || isAi) ? ctx.powerGrid.getComputeClusterFor(st, ctx.structures, ctx.world, ctx.time) : null;
    const effectiveHz = isTable ? 1 : (cluster ? cluster.effectiveHz : 0);
    const capsules = (isPc || isAi) ? (cluster?.capsules || []) : [];
    const capStock = (isPc || isAi) ? ctx.research.getCapsuleStockMap(capsules) : {};
    const autoEff = isAi ? 1.0 : (isPc ? ctx.research.getAutoResearchEfficiency() : 0);
    const nearbyKinds = st ? ctx.structures.getNearbyBuiltKinds(st.x, st.y) : new Set();
    return { tLevel, isAi, isPc, isTable, isPreview: !st, cluster, effectiveHz, capsules, capStock, autoEff, nearbyKinds };
  }

  render(body, st, ctx) {
    this._st = st; this._ctx = ctx;
    const allNodes = REGISTRY.list('research');
    this._layout = this.computeLayout(allNodes);
    const sCtx = this.getStationContext(st, ctx);
    const sessionKey = st ? st.id : 'preview';
    const isFreshOpen = this.lastSessionKey !== sessionKey;
    this.lastSessionKey = sessionKey;

    if (isFreshOpen) {
      this.selectedDurationMin = null;
      if (st?.activeAutoResearchId) this.selectedId = st.activeAutoResearchId;
      else {
        const firstAvail = allNodes.find(n => {
          if (ctx.research.isUnlocked(n.id)) return false;
          if (!(n.prereqs || []).every(p => ctx.research.isUnlocked(p))) return false;
          if (sCtx.isPreview) return true;
          if (sCtx.isAi) return Boolean(n.requiresAiCore);
          if (sCtx.isPc) return !n.requiresAiCore && (n.tableLevel || 1) === 3;
          return !n.requiresAiCore && (n.tableLevel || 1) <= sCtx.tLevel;
        });
        this.selectedId = firstAvail?.id || allNodes[0]?.id || null;
      }
    }

    body.innerHTML = '';
    body.className = 'struct-body rt-body-nopad';

    const bar = document.createElement('div'); bar.className = 'rt-toolbar';
    const stationStatus = sCtx.isPreview
      ? '<span><b>Дерево исследований (просмотр — T)</b></span>'
      : sCtx.isTable
        ? `<span><b>${STRUCTURE_DEFS[st.kind]?.name}:</b> 1 Бит/сек • Свет: ${ctx.lightLevel >= CONFIG.DARKNESS_THRESHOLD ? '<b class="req-ok">ОК</b>' : '<b class="req-miss">Темно!</b>'}</span>`
        : `<span><b>Сеть:</b> Серверов <b class="${sCtx.cluster.serverCount ? 'req-ok' : 'req-miss'}">${sCtx.cluster.serverCount}</b> • <b class="${sCtx.effectiveHz > 0 ? 'req-ok' : 'req-miss'}">${formatHz(sCtx.effectiveHz)}</b> • Капсул <b class="${sCtx.capsules.length ? 'req-ok' : 'req-miss'}">${sCtx.capsules.length}</b> • ${st.powered ? '<b class="req-ok">EU ✓</b>' : '<b class="req-miss">Нет EU</b>'}</span>`;

    const hasLegacyCpu = Boolean(sCtx.isPc && (st?.cpuCount || 0) > 0);
    bar.innerHTML = `
      <div class="rt-status-line">${stationStatus}</div>
      <div class="rt-bar-btns">
        ${(sCtx.isPc || sCtx.isAi) ? `<button type="button" class="sort-btn" id="rt-wire-cab">Кабель (EU/Сеть)</button>` : ''}
        ${hasLegacyCpu ? `<button type="button" class="sort-btn" id="rt-ext-cpu" style="border-color:#facc15;color:#fde047">Извлечь старые CPU (${st.cpuCount})</button>` : ''}
        <button type="button" class="sort-btn" id="rt-z-out">−</button>
        <span class="rt-zoom-lbl" id="rt-z-lbl">10px</span>
        <button type="button" class="sort-btn" id="rt-z-in">+</button>
        <button type="button" class="sort-btn" id="rt-fit-all">Вместить всё</button>
        <button type="button" class="sort-btn" id="rt-fit-cur">К текущим</button>
      </div>`;
    body.appendChild(bar);
    this._zoomLblEl = bar.querySelector('#rt-z-lbl');

    const layout = document.createElement('div'); layout.className = 'rt-layout';
    layout.innerHTML = `
      <div class="rt-canvas-wrap" id="rt-canvas-wrap">
        <div class="rt-stage" id="rt-stage">
          <div class="rt-cols-layer" id="rt-cols-layer"></div>
          <svg class="rt-edges-svg" id="rt-edges-svg">
            <defs>
              <marker id="rt-arr-def" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1.5L9 5L0 8.5z" fill="#64748b"/></marker>
              <marker id="rt-arr-done" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1.5L9 5L0 8.5z" fill="#4ade80"/></marker>
            </defs>
            <g id="rt-edges-g"></g>
          </svg>
          <div class="rt-nodes-layer" id="rt-nodes-layer"></div>
        </div>
        <div class="rt-legend">
          <span><i style="background:#1b3b2b;border-color:#4ade80"></i>Изучено</span>
          <span><i style="background:#3a2f14;border-color:#facc15"></i>В процессе</span>
          <span><i style="background:#1c334d;border-color:#38bdf8"></i>Доступно</span>
          <span><i style="background:#1a1d24;border-color:#475569"></i>Закрыто</span>
        </div>
      </div>
      <div class="rt-sidebar" id="rt-sidebar"></div>`;
    body.appendChild(layout);

    this._wrapEl = layout.querySelector('#rt-canvas-wrap');
    this._stageEl = layout.querySelector('#rt-stage');
    const colsEl = layout.querySelector('#rt-cols-layer');
    const edgesG = layout.querySelector('#rt-edges-g');
    const nodesEl = layout.querySelector('#rt-nodes-layer');
    const sidebarEl = layout.querySelector('#rt-sidebar');

    // Столбцы по местам исследования (сверху в столбике)
    this._colEls = [];
    for (const c of this._layout.colRects) {
      const lane = document.createElement('div'); lane.className = 'rt-col-lane';
      colsEl.appendChild(lane);
      const hd = document.createElement('div'); hd.className = 'rt-col-hd';
      hd.innerHTML = `<div>${c.title}</div><div style="font-size:0.8em;color:#7dd3fc;font-weight:600;text-transform:none">${c.sub}</div>`;
      colsEl.appendChild(hd);
      this._colEls.push({ rect: c, lane, hd });
    }

    // Разделители типов (категорий) внутри каждого столбца
    this._catEls = [];
    for (const cat of this._layout.catRects) {
      const el = document.createElement('div'); el.className = 'rt-cat-hd';
      el.style.borderLeftColor = cat.color;
      el.style.color = cat.color;
      el.textContent = cat.label;
      colsEl.appendChild(el);
      this._catEls.push({ rect: cat, el });
    }

    // SVG-связи
    this._edgeEls = [];
    const ns = 'http://www.w3.org/2000/svg';
    for (const edge of this._layout.edges) {
      const path = document.createElementNS(ns, 'path');
      const parentDone = ctx.research.isUnlocked(edge.from);
      path.classList.add('rt-edge', parentDone ? 'rt-edge-done' : 'rt-edge-lock');
      path.setAttribute('marker-end', parentDone ? 'url(#rt-arr-done)' : 'url(#rt-arr-def)');
      edgesG.appendChild(path);
      this._edgeEls.push({ edge, path });
    }

    // Карточки технологий
    this._nodeEls = new Map();
    for (const n of this._layout.allNodes) {
      const unlocked = ctx.research.isUnlocked(n.id);
      const prog = ctx.research.getProgress(n.id);
      const pct = ctx.research.getProgressPct(n.id);
      const prereqsOk = (n.prereqs || []).every(pr => ctx.research.isUnlocked(pr));
      const isActiveAuto = Boolean(st?.activeAutoResearchId === n.id);
      const inProg = !unlocked && (isActiveAuto || prog.paid || prog.doneBytes > 0.01);
      const totalB = ctx.research.getTotalBytes(n), minHz = n.minHz || 1;

      const el = document.createElement('div');
      el.className = `rt-node ${unlocked ? 'rt-done' : inProg ? 'rt-active' : prereqsOk ? 'rt-avail' : 'rt-locked'}`;
      el.innerHTML = `
        <div class="rt-node-ico">${getIcon(n.iconKey || 's_research_table')}</div>
        <div class="rt-node-info">
          <div class="rt-node-name">${n.name}</div>
          <div class="rt-node-meta">
            <span>${formatBytes(totalB)}</span>
            ${minHz > 1 ? `<span>≥${formatHz(minHz)}</span>` : ''}
          </div>
        </div>
        ${unlocked ? '<span class="rt-badge-done">✓</span>' : inProg ? `<span class="rt-badge-prog">${pct}%</span>` : ''}
        ${inProg ? `<div class="rt-node-pbar"><div style="width:${pct}%"></div></div>` : ''}`;

      el.addEventListener('click', e => {
        e.stopPropagation();
        if (this._moved) return;
        this.selectedId = n.id;
        this.selectedDurationMin = null;
        this.applyHighlight();
        this.renderSidebar(sidebarEl, st, ctx, sCtx);
      });
      nodesEl.appendChild(el);
      this._nodeEls.set(n.id, el);
    }

    // Панорамирование и дискретный чёткий шрифтовой зум к курсору
    this._wrapEl.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      this._panning = true; this._moved = false; this._sx = e.clientX; this._sy = e.clientY;
      this._ox = this.panX; this._oy = this.panY;
    });
    this._wrapEl.addEventListener('wheel', e => {
      e.preventDefault();
      const r = this._wrapEl.getBoundingClientRect();
      this.setFontIdxAt(this.fontIdx + (e.deltaY < 0 ? 1 : -1), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });

    bar.querySelector('#rt-z-in').onclick = () => {
      const r = this._wrapEl.getBoundingClientRect();
      this.setFontIdxAt(this.fontIdx + 1, r.width / 2, r.height / 2);
    };
    bar.querySelector('#rt-z-out').onclick = () => {
      const r = this._wrapEl.getBoundingClientRect();
      this.setFontIdxAt(this.fontIdx - 1, r.width / 2, r.height / 2);
    };
    bar.querySelector('#rt-fit-all').onclick = () => this.fitView(0, 3);
    bar.querySelector('#rt-fit-cur').onclick = () => {
      const stIdx = sCtx.isPreview ? (this.selectedId ? (this._layout.pos.get(this.selectedId)?.stationIdx ?? 0) : 0) : Math.max(0, sCtx.tLevel - 1);
      this.fitView(stIdx, stIdx);
    };
    const wireBtn = bar.querySelector('#rt-wire-cab');
    if (wireBtn) wireBtn.onclick = () => { this.ui.closeStructure(); this.ui.h.onStartCableMode(st.id); };
    const extBtn = bar.querySelector('#rt-ext-cpu');
    if (extBtn) extBtn.onclick = () => this.ui.h.onComputeRemoveCpu?.(st.id, st.cpuCount);

    this.renderSidebar(sidebarEl, st, ctx, sCtx);
    this.applyHighlight();

    if (isFreshOpen) {
      requestAnimationFrame(() => {
        const stIdx = sCtx.isPreview ? 0 : Math.max(0, sCtx.tLevel - 1);
        this.fitView(stIdx, Math.min(3, stIdx + (stIdx === 0 ? 1 : 0)));
      });
    } else {
      this.applyLayoutZoom();
    }
  }

  renderSidebar(box, st, ctx, sCtx) {
    box.innerHTML = '';
    const node = this.selectedId ? ctx.research.getNode(this.selectedId) : null;
    if (!node) { box.innerHTML = '<div class="subtext" style="padding:12px">Нажмите на технологию на дереве слева.</div>'; return; }

    const inv = ctx.player.inventory;
    const freeRes = Boolean(ctx.research.creativeFreeResearch);
    const unlocked = ctx.research.isUnlocked(node.id);
    const prog = ctx.research.getProgress(node.id);
    const totalB = ctx.research.getTotalBytes(node), pct = ctx.research.getProgressPct(node.id);
    const minHz = node.minHz || 1, stMeta = getStationMeta(node);
    const prereqs = node.prereqs || [], children = this._layout.childrenMap.get(node.id) || [];
    const prereqsOk = prereqs.every(p => ctx.research.isUnlocked(p));

    const nodeLvl = stMeta.level;
    const needsAi = nodeLvl >= 4;
    const needsMonitor = nodeLvl === 3;
    const needsTable = nodeLvl <= 2;
    const stationMatch = !sCtx.isPreview && (
      (needsAi && sCtx.isAi) ||
      (needsMonitor && sCtx.isPc) ||
      (needsTable && ((sCtx.isTable && sCtx.tLevel >= nodeLvl) || sCtx.isPc))
    );
    const isDark = ctx.lightLevel < CONFIG.DARKNESS_THRESHOLD;
    const hzForCalc = stationMatch && sCtx.effectiveHz > 0 ? sCtx.effectiveHz : minHz;
    const remSec = ctx.research.getRemainingSeconds(node.id, hzForCalc);
    const remMinTotal = Math.max(1, Math.ceil(remSec / 60));
    const hzOk = needsTable || sCtx.effectiveHz >= minHz;
    const nearName = node.requiredNearby ? STRUCTURE_DEFS[node.requiredNearby]?.name : null;
    const nearbyOk = freeRes || !node.requiredNearby || sCtx.nearbyKinds.has(node.requiredNearby);
    const isActiveAuto = Boolean(st?.activeAutoResearchId === node.id);

    // 1. Заголовок и описание
    const head = document.createElement('div'); head.className = 'rt-insp-head';
    head.innerHTML = `
      <div class="craft-modal-ico">${getIcon(node.iconKey || 's_research_table')}</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:700;color:#f8fafc">${node.name}</div>
        <div class="subtext">${stMeta.short} • ${unlocked ? '<b class="req-ok">Изучено ✓</b>' : isActiveAuto ? '<b style="color:#facc15">Автоисследование</b>' : prog.doneBytes > 0.01 ? `<b style="color:#facc15">В процессе (${pct}%)</b>` : prereqsOk ? '<b style="color:#38bdf8">Доступно</b>' : '<b class="req-miss">Закрыто</b>'}</div>
      </div>`;
    box.appendChild(head);

    const descEl = document.createElement('div'); descEl.className = 'subtext'; descEl.style.lineHeight = '1.4'; descEl.textContent = node.desc || '';
    box.appendChild(descEl);

    // 2. Станция, байты и скорость данных
    const specCard = document.createElement('div'); specCard.className = 'st-card';
    specCard.innerHTML = `
      <div class="req-line"><span>Место исследования:</span><b class="${stationMatch ? 'req-ok' : ''}">${stMeta.full}</b></div>
      <div class="req-line"><span>Объём данных:</span><b>${unlocked ? `${formatBytes(totalB)} ✓` : `${formatBytes(prog.doneBytes)} / ${formatBytes(totalB)} (${pct}%)`}</b></div>
      <div class="req-line"><span>Мин. скорость данных:</span><b class="${!stationMatch || hzOk ? 'req-ok' : 'req-miss'}">${formatHz(minHz)}${stationMatch && !needsTable ? ` (кластер: ${formatHz(sCtx.effectiveHz)})` : ''}</b></div>
      ${!unlocked ? `<div class="req-line"><span>Осталось до конца:</span><b>~${fmtDurSec(remSec)}</b> <span class="subtext">(${formatHz(hzForCalc)})</span></div>` : ''}
      ${nearName ? `<div class="req-line"><span>Рядом структура:</span><b class="${nearbyOk ? 'req-ok' : 'req-miss'}">${nearName}</b></div>` : ''}
      ${!unlocked ? `<div class="task-bar-bg"><div style="width:${pct}%;height:100%;background:${isActiveAuto ? '#facc15' : '#38bdf8'}"></div></div>` : ''}`;
    box.appendChild(specCard);

    // 3. Предыдущие и следующие исследования
    const relCard = document.createElement('div'); relCard.className = 'st-card';
    relCard.innerHTML = `<b>Предыдущие (${prereqs.length}):</b><div class="rt-link-list" id="rt-pre-list"></div><b>Открывает (${children.length}):</b><div class="rt-link-list" id="rt-ch-list"></div>`;
    const preList = relCard.querySelector('#rt-pre-list'), chList = relCard.querySelector('#rt-ch-list');
    if (!prereqs.length) preList.innerHTML = '<span class="subtext">Стартовое исследование</span>';
    else for (const pid of prereqs) {
      const pn = ctx.research.getNode(pid); if (!pn) continue;
      const ok = ctx.research.isUnlocked(pid), btn = document.createElement('button');
      btn.type = 'button'; btn.className = `rt-link-chip ${ok ? 'ok' : 'miss'}`;
      btn.textContent = `${ok ? '✓' : '✕'} ${pn.name}`;
      btn.onclick = () => { this.selectedId = pid; this.selectedDurationMin = null; this.centerOnNode(pid); this.applyHighlight(); this.renderSidebar(box, st, ctx, sCtx); };
      preList.appendChild(btn);
    }
    if (!children.length) chList.innerHTML = '<span class="subtext">Финальная технология ветки</span>';
    else for (const cid of children) {
      const cn = ctx.research.getNode(cid); if (!cn) continue;
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'rt-link-chip';
      btn.textContent = `→ ${cn.name}`;
      btn.onclick = () => { this.selectedId = cid; this.selectedDurationMin = null; this.centerOnNode(cid); this.applyHighlight(); this.renderSidebar(box, st, ctx, sCtx); };
      chList.appendChild(btn);
    }
    box.appendChild(relCard);

    // 4. Что открывает (структуры и рецепты)
    const unStructs = REGISTRY.list('structures').filter(s => s.blueprintId === node.id && !s.hiddenInBuildMenu);
    const unItems = REGISTRY.list('recipes').filter(r => r.blueprintId === node.id && CATALOG[r.output]);
    if (unStructs.length || unItems.length) {
      const uCard = document.createElement('div'); uCard.className = 'st-card';
      const tags = [
        ...unStructs.map(s => `<span class="rt-unlock-tag">🏗 ${s.name}</span>`),
        ...unItems.map(r => `<span class="rt-unlock-tag">🔧 ${CATALOG[r.output].name}</span>`),
      ].join('');
      uCard.innerHTML = `<b>Открывает чертежи:</b><div class="rt-unlock-wrap">${tags}</div>`;
      box.appendChild(uCard);
    }

    // 5. Требуемые ресурсы (точный остаток из getRemainingCost)
    const useCapsule = sCtx.isPc || sCtx.isAi || needsMonitor || needsAi;
    const remCost = ctx.research.getRemainingCost ? ctx.research.getRemainingCost(node.id) : (node.cost || {});
    const reqCard = document.createElement('div'); reqCard.className = 'st-card';
    reqCard.innerHTML = `<b>Ресурсы (${useCapsule ? 'в подключённой Капсуле' : 'в инвентаре'}):</b>${freeRes ? ' <span style="color:#5eead4">(Творч. — не требуются)</span>' : ''}`;
    const reqList = document.createElement('div'); reqList.className = 'craft-modal-reqs';
    let hasAllInv = true, hasAnyCap = sCtx.capsules.length > 0;
    const unpaidEntries = Object.entries(useCapsule ? remCost : (node.cost || {}));
    if (useCapsule && !unpaidEntries.length && !unlocked) {
      reqList.innerHTML = '<div class="req-ok">Все ресурсы уже внесены ✓</div>';
      hasAnyCap = true;
    } else {
      for (const [id, needAmt] of unpaidEntries) {
        const c = CATALOG[id]; if (!c) continue;
        const disc = c.unit === 'шт' || c.unit === 'м';
        const have = useCapsule ? (sCtx.capStock[id] || 0) : inv.getTotalAmount(id, true);
        const ok = freeRes || (!useCapsule && prog.paid) || (have + 0.0001 >= needAmt);
        if (!ok) hasAllInv = false;
        if (useCapsule && !freeRes && needAmt > 0 && have <= 0.0005) hasAnyCap = false;
        const row = document.createElement('div'); row.className = `req-line ${ok ? 'req-ok' : (useCapsule && have > 0.001 ? '' : 'req-miss')}`;
        row.innerHTML = `<span>${c.name}</span><span>${freeRes ? 'бесплатно ✓' : (!useCapsule && prog.paid) ? 'внесено ✓' : `${disc ? Math.floor(have) : fmtKg(have)} / ${disc ? needAmt : fmtKg(needAmt)} ${c.unit}`}</span>`;
        reqList.appendChild(row);
      }
    }
    reqCard.appendChild(reqList);
    box.appendChild(reqCard);

    // 6. Выбор длительности ускорения и действия запуска
    if (unlocked) return;
    const acts = document.createElement('div'); acts.style.cssText = 'display:flex;flex-direction:column;gap:7px';
    if (!stationMatch) {
      acts.innerHTML = `<div class="dark-warn-banner">${sCtx.isPreview ? `Для изучения откройте: ${stMeta.full}` : `Эта технология изучается через: ${stMeta.full}`}</div>`;
    } else if (!prereqsOk) {
      acts.innerHTML = `<div class="dark-warn-banner">Сначала изучите все предыдущие исследования!</div>`;
    } else {
      const canManualRun = sCtx.isTable
        ? ((freeRes || prog.paid || hasAllInv) && nearbyOk && !isDark)
        : sCtx.isPc
          ? (st.powered && !isDark && hzOk && (freeRes || (sCtx.capsules.length > 0 && (hasAnyCap || !unpaidEntries.length))))
          : false;

      // Выбор времени исследования перед ускорением
      if (sCtx.isTable || sCtx.isPc) {
        const maxSessionMin = Math.min(remMinTotal, 24 * 60);
        const stepMin = maxSessionMin <= 30 ? 1 : maxSessionMin <= 180 ? 5 : 15;
        const defMin = this.selectedDurationMin !== null
          ? Math.max(1, Math.min(maxSessionMin, this.selectedDurationMin))
          : Math.min(maxSessionMin, Math.max(stepMin, Math.min(120, maxSessionMin)));
        this.selectedDurationMin = defMin;

        const durBox = document.createElement('div'); durBox.className = 'rt-dur-box';
        durBox.innerHTML = `
          <div class="craft-qty-head"><span>Время исследования:</span><b id="rt-dur-lbl">${fmtDurSec(defMin * 60)}</b></div>
          <input type="range" id="rt-dur-sl" min="1" max="${maxSessionMin}" step="1" value="${defMin}" />
          <div class="subtext" id="rt-dur-est" style="text-align:center"></div>
          <div class="st-btn-row" id="rt-dur-presets" style="margin:0;justify-content:center"></div>`;
        const sl = durBox.querySelector('#rt-dur-sl');
        const lbl = durBox.querySelector('#rt-dur-lbl');
        const est = durBox.querySelector('#rt-dur-est');
        const syncEst = () => {
          const m = Math.max(1, Math.min(maxSessionMin, Number(sl.value) || 1));
          this.selectedDurationMin = m;
          const gainB = Math.min(ctx.research.getRemainingBytes(node.id), m * Math.max(0.1, hzForCalc));
          const endPct = Math.min(100, Math.round(((prog.doneBytes + gainB) / Math.max(1, totalB)) * 100));
          lbl.textContent = m >= remMinTotal ? `До конца (~${fmtDurSec(remSec)})` : fmtDurSec(m * 60);
          est.innerHTML = `+<b>${formatBytes(gainB)}</b> → прогресс <b>${endPct}%</b>`;
        };
        sl.oninput = syncEst;
        const pRow = durBox.querySelector('#rt-dur-presets');
        for (const [pLbl, pVal] of [['1ч', 60], ['3ч', 180], ['6ч', 360], ['12ч', 720], ['24ч', 1440], ['Всё', maxSessionMin]]) {
          if (pVal > maxSessionMin && pLbl !== 'Всё') continue;
          const pb = document.createElement('button'); pb.type = 'button'; pb.style.cssText = 'padding:3px 7px;font-size:10.5px;background:#243240';
          pb.textContent = pLbl;
          pb.onclick = () => { sl.value = String(Math.min(maxSessionMin, pVal)); syncEst(); };
          pRow.appendChild(pb);
        }
        syncEst();
        acts.appendChild(durBox);
      }

      const btnRow = document.createElement('div'); btnRow.className = 'item-modal-actions';
      if (sCtx.isTable) {
        const b = document.createElement('button'); b.className = 'btn-confirm'; b.disabled = !canManualRun;
        b.textContent = isDark ? 'Темно (<25%)' : (prog.doneBytes > 0.01 ? 'Продолжить' : 'Начать исследование');
        b.onclick = () => this.ui.h.onStartResearch(st.id, node.id, this.selectedDurationMin);
        btnRow.appendChild(b);
      } else if (sCtx.isPc) {
        const bMan = document.createElement('button'); bMan.className = 'btn-confirm'; bMan.disabled = !canManualRun;
        bMan.textContent = !st.powered ? 'Нет EU' : sCtx.cluster.serverCount === 0 && sCtx.effectiveHz <= 0 ? 'Подключите Сервер!' : !hzOk ? `Нужно ≥${formatHz(minHz)}` : (!freeRes && !sCtx.capsules.length && unpaidEntries.length) ? 'Подключите Капсулу!' : isDark ? 'Темно' : (prog.doneBytes > 0.01 ? 'Продолжить' : 'Начать');
        bMan.onclick = () => this.ui.h.onStartResearch(st.id, node.id, this.selectedDurationMin);
        btnRow.appendChild(bMan);

        if (sCtx.autoEff > 0) {
          const bAuto = document.createElement('button'); bAuto.className = isActiveAuto ? 'btn-cancel' : 'btn-confirm';
          bAuto.disabled = !isActiveAuto && !(st.powered && hzOk && (freeRes || sCtx.capsules.length > 0));
          bAuto.textContent = isActiveAuto ? 'Стоп авто' : `Авто (${Math.round(sCtx.autoEff * 100)}%)`;
          bAuto.onclick = () => this.ui.h.onSetAutoResearch?.(st.id, isActiveAuto ? null : node.id);
          btnRow.appendChild(bAuto);
        }
      } else if (sCtx.isAi) {
        const bAi = document.createElement('button'); bAi.className = isActiveAuto ? 'btn-cancel' : 'btn-confirm';
        bAi.disabled = !isActiveAuto && !(st.powered && hzOk && (freeRes || sCtx.capsules.length > 0));
        bAi.textContent = isActiveAuto ? 'Остановить ИИ' : (!st.powered ? 'Нет 60 EU/с' : !hzOk ? `Нужно ≥${formatHz(minHz)}` : (!freeRes && !sCtx.capsules.length) ? 'Подключите Капсулу!' : 'Назначить ИИ (авто)');
        bAi.onclick = () => this.ui.h.onSetAutoResearch?.(st.id, isActiveAuto ? null : node.id);
        btnRow.appendChild(bAi);
      }
      acts.appendChild(btnRow);

      if (sCtx.isPc || sCtx.isAi) {
        const bLoad = document.createElement('button'); bLoad.className = 'btn-eat'; bLoad.style.cssText = 'padding:7px;border:none;border-radius:4px;cursor:pointer;font-weight:700';
        bLoad.disabled = !sCtx.capsules.length || freeRes;
        bLoad.textContent = sCtx.capsules.length ? 'Загрузить ресурсы → Капсулу' : 'Подключите кабелем Исследовательскую капсулу!';
        bLoad.onclick = () => this.ui.h.onLoadCapsuleFromInv?.(st.id, node.id);
        acts.appendChild(bLoad);
      }
    }
    if (this.ui.creativeModeEnabled) {
      const bCr = document.createElement('button');
      bCr.type = 'button';
      bCr.style.cssText = 'padding:7px;border:1px solid #2dd4bf;background:#0f766e;color:#fff;border-radius:4px;cursor:pointer;font-weight:700';
      bCr.textContent = '⚡ Открыть мгновенно (Творч.)';
      bCr.onclick = () => this.ui.h.onCreativeUnlockResearch?.(node.id);
      acts.appendChild(bCr);
    }
    box.appendChild(acts);
  }
}