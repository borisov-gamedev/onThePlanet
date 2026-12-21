import { REGISTRY } from '../registry.js';
import { CONFIG, CATALOG } from '../config.js';
import { STRUCTURE_DEFS } from '../structures.js';
import { formatBytes, formatHz } from '../research.js';
import { getIcon } from '../icons.js';

const fmtKg = w => w >= 1 ? w.toFixed(1) : Number(w.toFixed(2)).toString();
const fmtDurSec = sec => {
  const hrs = sec / 3600;
  if (hrs >= 2880) return `${(hrs / 2880).toFixed(2)} лет`;
  if (hrs >= 720) return `${(hrs / 720).toFixed(1)} мес.`;
  if (hrs >= 24) return `${(hrs / 24).toFixed(1)} дн.`;
  const mins = Math.max(1, Math.round(sec / 60)), hh = Math.floor(mins / 60), mm = mins % 60;
  return hh === 0 ? `${mm} мин` : mm ? `${hh} ч ${mm} мин` : `${hh} ч`;
};

const COL_META = [
  { col: 0, title: 'Тир 1 • Стол (1 Гц)' },
  { col: 1, title: 'Тир 2 • Стол (1 Гц)' },
  { col: 2, title: 'Тир 3 • Компьютер' },
  { col: 3, title: 'Тир 4 • Компьютер' },
  { col: 4, title: 'Тир 5 • Кластер ПК' },
  { col: 5, title: 'Тир 6 • Супер-ПК' },
  { col: 6, title: 'ИИ-Ядро • Авто' },
];
const BRANCH_ORDER = [
  'tools', 'hunting', 'weapons', 'storage', 'farming', 'shelters', 'armor',
  'stations', 'sensors', 'energy', 'dome', 'automation', 'compute', 'industry',
  'auto_ai', 'ai_tech', 'ai_suits', 'ai_log', 'ai_ind', 'ai_dome', 'finale',
];

function getNodeCol(n) {
  if (n.requiresAiCore || (n.tableLevel || 1) >= 4) return 6;
  if ((n.tableLevel || 1) < 3) return n.tier <= 1 ? 0 : 1;
  return Math.max(2, Math.min(5, (n.tier || 3) - 1));
}

function getStationMeta(node) {
  if (node.requiresAiCore || (node.tableLevel || 1) >= 4) return { kind: 'ai_core', short: 'ИИ-Ядро', full: 'ИИ-Ядро (только авто, + Капсула)', cls: 'rt-st-ai' };
  if ((node.tableLevel || 1) >= 3) return { kind: 'research_computer', short: 'Компьютер', full: 'Исслед. компьютер (+ Капсула)', cls: 'rt-st-pc' };
  return { kind: 'research_table', short: 'Стол', full: 'Исследовательский стол (1 Бит/сек)', cls: 'rt-st-tbl' };
}

export class ResearchTreeUI {
  constructor(structureUI) {
    this.ui = structureUI;
    this.panX = 24;
    this.panY = 20;
    this.scale = 0.86;
    this.selectedId = null;
    this.hoveredId = null;
    this.showPcConfig = false;
    this.lastSessionKey = '';

    this._panning = false;
    this._moved = false;
    this._sx = 0; this._sy = 0; this._ox = 0; this._oy = 0;
    this._stageEl = null; this._zoomLblEl = null; this._wrapEl = null;
    this._nodeEls = new Map(); this._edgeEls = [];
    this._layout = null; this._ctx = null; this._st = null;

    this.bindGlobalPanEvents();
  }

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
      this.applyTransform();
    });
    window.addEventListener('mouseup', () => { this._panning = false; });
  }

  computeLayout(allNodes) {
    const NODE_W = 228, NODE_H = 68, SUB_GAP = 46, TIER_GAP = 86, ROW_GAP = 13, TOP_PAD = 48;
    const MAX_ROWS_PER_SUBCOL = 12;
    const TIER_TITLES = [
      'Тир 1 • Стол (1 Бит/сек)',
      'Тир 2 • Стол (1 Бит/сек)',
      'Тир 3 • Компьютер',
      'Тир 4 • Компьютер',
      'Тир 5 • Кластер ПК',
      'Тир 6 • Супер-ПК',
      'ИИ-Ядро • Авто',
    ];
    const getGroup = n => {
      if (n.requiresAiCore || (n.tableLevel || 1) >= 4) return 6;
      return Math.max(0, Math.min(5, (n.tier || 1) - 1));
    };

    const byId = new Map(allNodes.map(n => [n.id, n]));
    const childrenMap = new Map(allNodes.map(n => [n.id, []]));
    for (const n of allNodes) {
      for (const p of (n.prereqs || [])) if (childrenMap.has(p)) childrenMap.get(p).push(n.id);
    }

    const groups = Array.from({ length: 7 }, (_, gi) => ({ gi, title: TIER_TITLES[gi], nodes: [], subCols: [] }));
    for (const n of allNodes) groups[getGroup(n)].nodes.push(n);

    const pos = new Map();
    const colRects = [];
    let cursorX = 24;
    let globalColIdx = 0;
    let maxH = 300;

    for (const g of groups) {
      if (!g.nodes.length) continue;
      const gSet = new Set(g.nodes.map(n => n.id));
      const localCol = new Map();
      for (const n of g.nodes) localCol.set(n.id, 0);

      // Внутри одного тира зависимое исследование всегда сдвигается в правый подстолбец
      for (let iter = 0; iter < Math.max(4, g.nodes.length); iter++) {
        let changed = false;
        for (const n of g.nodes) {
          let want = 0;
          for (const p of (n.prereqs || [])) {
            if (gSet.has(p)) want = Math.max(want, localCol.get(p) + 1);
          }
          if (want > localCol.get(n.id)) { localCol.set(n.id, want); changed = true; }
        }
        if (!changed) break;
      }

      const maxLocal = Math.max(0, ...localCol.values());
      const rawSubs = Array.from({ length: maxLocal + 1 }, () => []);
      for (const n of g.nodes) rawSubs[localCol.get(n.id)].push(n);

      for (const arr of rawSubs) {
        arr.sort((a, b) => {
          const ba = BRANCH_ORDER.indexOf(a.branch || a.id), bb = BRANCH_ORDER.indexOf(b.branch || b.id);
          if (ba !== bb) return (ba < 0 ? 99 : ba) - (bb < 0 ? 99 : bb);
          return (a.bytes || 0) - (b.bytes || 0);
        });
        // Если в одном подстолбце слишком много узлов — делим на компактные ряды внутри этого же тира
        for (let i = 0; i < arr.length; i += MAX_ROWS_PER_SUBCOL) {
          g.subCols.push(arr.slice(i, i + MAX_ROWS_PER_SUBCOL));
        }
      }

      const gStartX = cursorX;
      g.subCols.forEach((scNodes, si) => {
        const colX = cursorX;
        let y = TOP_PAD;
        for (const n of scNodes) {
          pos.set(n.id, { x: colX, y, w: NODE_W, h: NODE_H, col: globalColIdx, tierGroup: g.gi });
          y += NODE_H + ROW_GAP;
        }
        maxH = Math.max(maxH, y + 26);
        cursorX += NODE_W + (si < g.subCols.length - 1 ? SUB_GAP : 0);
        globalColIdx++;
      });

      const gWidth = cursorX - gStartX;
      colRects.push({ x: gStartX - 12, w: gWidth + 24, title: `${g.title} (${g.nodes.length})`, count: g.nodes.length });
      cursorX += TIER_GAP;
    }

    const edges = [];
    for (const n of allNodes) {
      for (const preId of (n.prereqs || [])) {
        if (pos.has(preId)) edges.push({ from: preId, to: n.id });
      }
    }
    return { allNodes, byId, childrenMap, pos, colRects, edges, maxCol: Math.max(0, globalColIdx - 1), totalW: cursorX + 24, totalH: maxH };
  }

  applyTransform() {
    if (this._stageEl) this._stageEl.style.transform = `translate3d(${this.panX.toFixed(1)}px, ${this.panY.toFixed(1)}px, 0) scale(${this.scale.toFixed(3)})`;
    if (this._zoomLblEl) this._zoomLblEl.textContent = `${Math.round(this.scale * 100)}%`;
  }

  fitView(filterColMin = 0, filterColMax = 6) {
    if (!this._wrapEl || !this._layout) return;
    const rect = this._wrapEl.getBoundingClientRect();
    const W = rect.width || 720, H = rect.height || 520;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of this._layout.pos.values()) {
      if (p.col < filterColMin || p.col > filterColMax) continue;
      minX = Math.min(minX, p.x - 16); minY = Math.min(minY, p.y - 48);
      maxX = Math.max(maxX, p.x + p.w + 16); maxY = Math.max(maxY, p.y + p.h + 24);
    }
    if (!Number.isFinite(minX)) return;
    const spanW = Math.max(200, maxX - minX), spanH = Math.max(200, maxY - minY);
    this.scale = Math.max(0.32, Math.min(1.05, Math.min(W / spanW, H / spanH) * 0.94));
    this.panX = (W - spanW * this.scale) / 2 - minX * this.scale;
    this.panY = (H - spanH * this.scale) / 2 - minY * this.scale;
    this.applyTransform();
  }

  centerOnNode(nodeId) {
    const p = this._layout?.pos.get(nodeId);
    if (!p || !this._wrapEl) return;
    const rect = this._wrapEl.getBoundingClientRect();
    this.scale = Math.max(0.72, Math.min(1.15, this.scale));
    this.panX = (rect.width || 720) / 2 - (p.x + p.w / 2) * this.scale;
    this.panY = (rect.height || 520) / 2 - (p.y + p.h / 2) * this.scale;
    this.applyTransform();
  }

  applyHighlight() {
    const focus = this.selectedId;
    const anc = new Set(), desc = new Set();
    if (focus && this._layout) {
      // Только непосредственный предыдущий и непосредственный следующий шаг исследования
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
      const isIn = Boolean(focus && edge.to === focus && anc.has(edge.from));
      const isOut = Boolean(focus && edge.from === focus && desc.has(edge.to));
      path.classList.toggle('rt-edge-in', isIn);
      path.classList.toggle('rt-edge-out', isOut);
      path.classList.toggle('rt-edge-dim', Boolean(focus && !isIn && !isOut));
    }
  }

  getStationContext(st, ctx) {
    const tLevel = st ? (STRUCTURE_DEFS[st.kind]?.tableLevel || 1) : 0;
    const isAi = tLevel >= 4, isPc = tLevel === 3, isTable = tLevel >= 1 && tLevel < 3;
    const cluster = (isPc || isAi) ? ctx.powerGrid.getComputeClusterFor(st, ctx.structures, ctx.world, ctx.time) : null;
    const effectiveHz = isTable ? 1 : (cluster ? cluster.effectiveHz : 0);
    const capsules = (isPc || isAi) ? ctx.structures.getBaseResearchCapsules(st) : [];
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
      this.showPcConfig = false;
      if (st?.activeAutoResearchId) this.selectedId = st.activeAutoResearchId;
      else {
        const firstAvail = allNodes.find(n => !ctx.research.isUnlocked(n.id) && (n.prereqs || []).every(p => ctx.research.isUnlocked(p)) && (sCtx.isPreview || (sCtx.isAi ? n.requiresAiCore : sCtx.isPc ? (!n.requiresAiCore && (n.tableLevel || 1) >= 2) : ((n.tableLevel || 1) <= sCtx.tLevel && !n.requiresAiCore))));
        this.selectedId = firstAvail?.id || allNodes[0]?.id || null;
      }
    }

    body.innerHTML = '';
    body.className = 'struct-body rt-body-nopad';

    // Верхняя панель управления деревом
    const bar = document.createElement('div'); bar.className = 'rt-toolbar';
    const stationStatus = sCtx.isPreview
      ? '<span><b>Режим просмотра (T)</b> — изучите все технологии наперёд</span>'
      : sCtx.isTable
        ? `<span><b>Ручной стол:</b> 1 Бит/сек (1 Б/мин) • Свет: ${ctx.lightLevel >= CONFIG.DARKNESS_THRESHOLD ? '<b class="req-ok">ОК</b>' : '<b class="req-miss">Темно!</b>'}</span>`
        : `<span><b>Кластер:</b> <b class="${sCtx.effectiveHz > 0 ? 'req-ok' : 'req-miss'}">${formatHz(sCtx.effectiveHz)}</b> • Серверных: <b>${sCtx.cluster.serverCount}</b> • Капсул: <b class="${sCtx.capsules.length ? 'req-ok' : 'req-miss'}">${sCtx.capsules.length}</b>${sCtx.autoEff > 0 ? ` • Авто: <b>${Math.round(sCtx.autoEff * 100)}%</b>` : ''}</span>`;

    bar.innerHTML = `
      <div class="rt-status-line">${stationStatus}</div>
      <div class="rt-bar-btns">
        ${sCtx.isPc ? `<button type="button" class="sort-btn ${this.showPcConfig ? 'rt-btn-active' : ''}" id="rt-pc-cfg">⚙ Процессоры / Охлаждение</button>` : ''}
        ${sCtx.isAi ? `<button type="button" class="sort-btn" id="rt-ai-cab">Кабель (EU)</button>` : ''}
        <button type="button" class="sort-btn" id="rt-z-out">−</button>
        <span class="rt-zoom-lbl" id="rt-z-lbl">86%</span>
        <button type="button" class="sort-btn" id="rt-z-in">+</button>
        <button type="button" class="sort-btn" id="rt-fit-all">Вместить всё</button>
        <button type="button" class="sort-btn" id="rt-fit-cur">К текущим</button>
      </div>`;
    body.appendChild(bar);
    this._zoomLblEl = bar.querySelector('#rt-z-lbl');

    // Двухколоночная область: Слева полотно дерева, справа Инспектор
    const layout = document.createElement('div'); layout.className = 'rt-layout';
    layout.innerHTML = `
      <div class="rt-canvas-wrap" id="rt-canvas-wrap">
        <div class="rt-stage" id="rt-stage">
          <div class="rt-cols-layer" id="rt-cols-layer"></div>
          <svg class="rt-edges-svg" id="rt-edges-svg">
            <defs>
              <marker id="rt-arr-def" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1.5L9 5L0 8.5z" fill="#64748b"/></marker>
              <marker id="rt-arr-done" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1.5L9 5L0 8.5z" fill="#4ade80"/></marker>
              <marker id="rt-arr-out" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1.5L9 5L0 8.5z" fill="#facc15"/></marker>
            </defs>
            <g id="rt-edges-g"></g>
          </svg>
          <div class="rt-nodes-layer" id="rt-nodes-layer"></div>
        </div>
        <div class="rt-legend">
          <span><i style="background:#1b3b2b;border-color:#4ade80"></i>Изучено</span>
          <span><i style="background:#3a2f14;border-color:#facc15"></i>В процессе</span>
          <span><i style="background:#1c334d;border-color:#38bdf8"></i>Доступно</span>
          <span><i style="background:#1a1d24;border-color:#475569"></i>Закрыто (нажмите для просмотра)</span>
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

    // Колонки эпох
    for (const c of this._layout.colRects) {
      const lane = document.createElement('div'); lane.className = 'rt-col-lane';
      lane.style.left = `${c.x}px`; lane.style.width = `${c.w}px`; lane.style.height = `${this._layout.totalH}px`;
      colsEl.appendChild(lane);
      const hd = document.createElement('div'); hd.className = 'rt-col-hd';
      hd.style.left = `${c.x + 6}px`; hd.style.width = `${c.w - 12}px`; hd.textContent = c.title;
      colsEl.appendChild(hd);
    }

    // SVG-связи
    this._edgeEls = [];
    const ns = 'http://www.w3.org/2000/svg';
    for (const edge of this._layout.edges) {
      const p1 = this._layout.pos.get(edge.from), p2 = this._layout.pos.get(edge.to);
      if (!p1 || !p2) continue;
      const x1 = p1.x + p1.w, y1 = p1.y + p1.h / 2, x2 = p2.x, y2 = p2.y + p2.h / 2;
      const dx = Math.max(38, Math.abs(x2 - x1) * 0.45);
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
      const parentDone = ctx.research.isUnlocked(edge.from);
      path.classList.add('rt-edge', parentDone ? 'rt-edge-done' : 'rt-edge-lock');
      path.setAttribute('marker-end', parentDone ? 'url(#rt-arr-done)' : 'url(#rt-arr-def)');
      edgesG.appendChild(path);
      this._edgeEls.push({ edge, path });
    }

    // Плашки технологий
    this._nodeEls = new Map();
    for (const n of this._layout.allNodes) {
      const p = this._layout.pos.get(n.id);
      const unlocked = ctx.research.isUnlocked(n.id);
      const prog = ctx.research.getProgress(n.id);
      const pct = ctx.research.getProgressPct(n.id);
      const prereqsOk = (n.prereqs || []).every(pr => ctx.research.isUnlocked(pr));
      const isActiveAuto = Boolean(st?.activeAutoResearchId === n.id);
      const inProg = !unlocked && (isActiveAuto || prog.paid || prog.doneBytes > 0.01);
      const stMeta = getStationMeta(n);
      const totalB = ctx.research.getTotalBytes(n), minHz = n.minHz || 1;

      const el = document.createElement('div');
      el.className = `rt-node ${unlocked ? 'rt-done' : inProg ? 'rt-active' : prereqsOk ? 'rt-avail' : 'rt-locked'}`;
      el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; el.style.width = `${p.w}px`; el.style.height = `${p.h}px`;
      el.innerHTML = `
        <div class="rt-node-ico">${getIcon(n.iconKey || 's_research_table')}</div>
        <div class="rt-node-info">
          <div class="rt-node-name">${n.name}</div>
          <div class="rt-node-meta">
            <span>${formatBytes(totalB)}</span>
            ${minHz > 1 ? `<span>≥${formatHz(minHz)}</span>` : ''}
            <span class="${stMeta.cls}">${stMeta.short}</span>
          </div>
        </div>
        ${unlocked ? '<span class="rt-badge-done">✓</span>' : inProg ? `<span class="rt-badge-prog">${pct}%</span>` : ''}
        ${inProg ? `<div class="rt-node-pbar"><div style="width:${pct}%"></div></div>` : ''}`;

      el.addEventListener('click', e => {
        e.stopPropagation();
        if (this._moved) return;
        this.selectedId = n.id;
        this.showPcConfig = false;
        bar.querySelector('#rt-pc-cfg')?.classList.remove('rt-btn-active');
        this.applyHighlight();
        this.renderSidebar(sidebarEl, st, ctx, sCtx);
      });
      nodesEl.appendChild(el);
      this._nodeEls.set(n.id, el);
    }

    // Панорамирование и зум колёсиком к курсору
    this._wrapEl.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      this._panning = true; this._moved = false; this._sx = e.clientX; this._sy = e.clientY;
      this._ox = this.panX; this._oy = this.panY;
    });
    this._wrapEl.addEventListener('wheel', e => {
      e.preventDefault();
      const r = this._wrapEl.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const next = Math.max(0.28, Math.min(1.85, this.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      this.panX = mx - (mx - this.panX) * (next / this.scale);
      this.panY = my - (my - this.panY) * (next / this.scale);
      this.scale = next;
      this.applyTransform();
    }, { passive: false });

    // Кнопки верхней панели
    bar.querySelector('#rt-z-in').onclick = () => { this.scale = Math.min(1.85, this.scale * 1.2); this.applyTransform(); };
    bar.querySelector('#rt-z-out').onclick = () => { this.scale = Math.max(0.28, this.scale / 1.2); this.applyTransform(); };
    bar.querySelector('#rt-fit-all').onclick = () => this.fitView(0, this._layout.maxCol);
    bar.querySelector('#rt-fit-cur').onclick = () => {
      const selPos = this.selectedId ? this._layout.pos.get(this.selectedId) : null;
      const c = selPos ? selPos.col : (sCtx.isAi ? Math.max(0, this._layout.maxCol - 3) : sCtx.isPc ? 3 : 0);
      this.fitView(Math.max(0, c - 1), Math.min(this._layout.maxCol, c + 2));
    };
    const pcCfgBtn = bar.querySelector('#rt-pc-cfg');
    if (pcCfgBtn) pcCfgBtn.onclick = () => {
      this.showPcConfig = !this.showPcConfig;
      pcCfgBtn.classList.toggle('rt-btn-active', this.showPcConfig);
      this.renderSidebar(sidebarEl, st, ctx, sCtx);
    };
    const aiCabBtn = bar.querySelector('#rt-ai-cab');
    if (aiCabBtn) aiCabBtn.onclick = () => { this.ui.closeStructure(); this.ui.h.onStartCableMode(st.id); };

    this.renderSidebar(sidebarEl, st, ctx, sCtx);
    this.applyHighlight();

    if (isFreshOpen) {
      requestAnimationFrame(() => {
        const selPos = this.selectedId ? this._layout.pos.get(this.selectedId) : null;
        const c = selPos ? selPos.col : 0;
        this.fitView(Math.max(0, c - 1), Math.min(this._layout.maxCol, c + 2));
      });
    } else {
      this.applyTransform();
    }
  }

  renderSidebar(box, st, ctx, sCtx) {
    box.innerHTML = '';

    // Режим настройки процессоров и охлаждения Компьютера
    if (this.showPcConfig && sCtx.isPc) {
      this.ui.renderComputeNodeControls(box, st, ctx);
      if (st.activeAutoResearchId) {
        const aNode = ctx.research.getNode(st.activeAutoResearchId);
        const c = document.createElement('div'); c.className = 'st-card';
        c.innerHTML = `<b>Автоисследование:</b> ${aNode?.name || ''} (${ctx.research.getProgressPct(st.activeAutoResearchId)}%)${st.autoPauseReason ? `<div class="req-miss">${st.autoPauseReason}</div>` : ''}<div class="st-btn-row"><button class="btn-danger" id="rt-stop-auto-cfg">Остановить авто</button></div>`;
        c.querySelector('#rt-stop-auto-cfg').onclick = () => this.ui.h.onSetAutoResearch?.(st.id, null);
        box.appendChild(c);
      }
      return;
    }

    const node = this.selectedId ? ctx.research.getNode(this.selectedId) : null;
    if (!node) { box.innerHTML = '<div class="subtext" style="padding:12px">Нажмите на любую технологию на дереве слева, чтобы увидеть её требования.</div>'; return; }

    const inv = ctx.player.inventory;
    const unlocked = ctx.research.isUnlocked(node.id);
    const prog = ctx.research.getProgress(node.id);
    const totalB = ctx.research.getTotalBytes(node), pct = ctx.research.getProgressPct(node.id);
    const minHz = node.minHz || 1, stMeta = getStationMeta(node);
    const prereqs = node.prereqs || [], children = this._layout.childrenMap.get(node.id) || [];
    const prereqsOk = prereqs.every(p => ctx.research.isUnlocked(p));

    const needsAi = Boolean(node.requiresAiCore || (node.tableLevel || 1) >= 4);
    const needsPc = !needsAi && (node.tableLevel || 1) >= 3;
    const needsTable = !needsAi && !needsPc;
    const stationMatch = !sCtx.isPreview && ((needsAi && sCtx.isAi) || (needsPc && sCtx.isPc) || (needsTable && (sCtx.isTable || sCtx.isPc)));
    const isDark = ctx.lightLevel < CONFIG.DARKNESS_THRESHOLD;
    const hzForCalc = stationMatch && sCtx.effectiveHz > 0 ? sCtx.effectiveHz : minHz;
    const remSec = ctx.research.getRemainingSeconds(node.id, hzForCalc);
    const hzOk = needsTable || sCtx.effectiveHz >= minHz;
    const nearName = node.requiredNearby ? STRUCTURE_DEFS[node.requiredNearby]?.name : null;
    const nearbyOk = !node.requiredNearby || sCtx.nearbyKinds.has(node.requiredNearby);
    const isActiveAuto = Boolean(st?.activeAutoResearchId === node.id);

    // 1. Заголовок и описание
    const head = document.createElement('div'); head.className = 'rt-insp-head';
    head.innerHTML = `
      <div class="craft-modal-ico">${getIcon(node.iconKey || 's_research_table')}</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:700;color:#f8fafc">${node.name}</div>
        <div class="subtext">Тир ${node.tier} • ${unlocked ? '<b class="req-ok">Изучено ✓</b>' : isActiveAuto ? '<b style="color:#facc15">Выполняется (авто)</b>' : prog.doneBytes > 0.01 ? `<b style="color:#facc15">В процессе (${pct}%)</b>` : prereqsOk ? '<b style="color:#38bdf8">Доступно</b>' : '<b class="req-miss">Закрыто</b>'}</div>
      </div>`;
    box.appendChild(head);

    const descEl = document.createElement('div'); descEl.className = 'subtext'; descEl.style.lineHeight = '1.4'; descEl.textContent = node.desc || '';
    box.appendChild(descEl);

    // 2. Станция, байты и производительность (Гц)
    const specCard = document.createElement('div'); specCard.className = 'st-card';
    specCard.innerHTML = `
      <div class="req-line"><span>Место исследования:</span><b class="${stationMatch ? 'req-ok' : ''}">${stMeta.full}</b></div>
      <div class="req-line"><span>Объём данных:</span><b>${unlocked ? `${formatBytes(totalB)} ✓` : `${formatBytes(prog.doneBytes)} / ${formatBytes(totalB)} (${pct}%)`}</b></div>
      <div class="req-line"><span>Мин. скорость данных:</span><b class="${!stationMatch || hzOk ? 'req-ok' : 'req-miss'}">${formatHz(minHz)}${stationMatch && !needsTable ? ` (кластер: ${formatHz(sCtx.effectiveHz)})` : ''}</b></div>
      ${!unlocked ? `<div class="req-line"><span>Оценка времени:</span><b>~${fmtDurSec(remSec)}</b> <span class="subtext">(при ${formatHz(hzForCalc)})</span></div>` : ''}
      ${nearName ? `<div class="req-line"><span>Рядом структура:</span><b class="${nearbyOk ? 'req-ok' : 'req-miss'}">${nearName}</b></div>` : ''}
      ${!unlocked ? `<div class="task-bar-bg"><div style="width:${pct}%;height:100%;background:${isActiveAuto ? '#facc15' : '#38bdf8'}"></div></div>` : ''}`;
    box.appendChild(specCard);

    // 3. Предыдущие и следующие исследования (кликабельные!)
    const relCard = document.createElement('div'); relCard.className = 'st-card';
    relCard.innerHTML = `<b>Предыдущие исследования (${prereqs.length}):</b><div class="rt-link-list" id="rt-pre-list"></div><b>Открывает технологии (${children.length}):</b><div class="rt-link-list" id="rt-ch-list"></div>`;
    const preList = relCard.querySelector('#rt-pre-list'), chList = relCard.querySelector('#rt-ch-list');
    if (!prereqs.length) preList.innerHTML = '<span class="subtext">Не требуются (стартовое исследование)</span>';
    else for (const pid of prereqs) {
      const pn = ctx.research.getNode(pid); if (!pn) continue;
      const ok = ctx.research.isUnlocked(pid), btn = document.createElement('button');
      btn.type = 'button'; btn.className = `rt-link-chip ${ok ? 'ok' : 'miss'}`;
      btn.textContent = `${ok ? '✓' : '✕'} ${pn.name}`;
      btn.onclick = () => { this.selectedId = pid; this.centerOnNode(pid); this.applyHighlight(); this.renderSidebar(box, st, ctx, sCtx); };
      preList.appendChild(btn);
    }
    if (!children.length) chList.innerHTML = '<span class="subtext">Финальное исследование ветки</span>';
    else for (const cid of children) {
      const cn = ctx.research.getNode(cid); if (!cn) continue;
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'rt-link-chip';
      btn.textContent = `→ ${cn.name}`;
      btn.onclick = () => { this.selectedId = cid; this.centerOnNode(cid); this.applyHighlight(); this.renderSidebar(box, st, ctx, sCtx); };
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

    // 5. Требуемые ресурсы
    const useCapsule = needsPc || needsAi;
    const remRatio = Math.max(0, (totalB - prog.doneBytes) / Math.max(1, totalB));
    const reqCard = document.createElement('div'); reqCard.className = 'st-card';
    reqCard.innerHTML = `<b>Ресурсы (${useCapsule ? 'в Исслед. капсуле базы' : 'в инвентаре'}):</b>`;
    const reqList = document.createElement('div'); reqList.className = 'craft-modal-reqs';
    let hasAllInv = true, hasAnyCap = sCtx.capsules.length > 0;
    for (const [id, fullAmt] of Object.entries(node.cost || {})) {
      const c = CATALOG[id]; if (!c) continue;
      const disc = c.unit === 'шт' || c.unit === 'м';
      const needAmt = useCapsule ? (disc ? Math.ceil(fullAmt * remRatio) : Number((fullAmt * remRatio).toFixed(2))) : fullAmt;
      const have = useCapsule ? (sCtx.capStock[id] || 0) : inv.getTotalAmount(id, true);
      const ok = (!useCapsule && prog.paid) || (have + 0.0001 >= needAmt);
      if (!ok) hasAllInv = false;
      if (useCapsule && fullAmt > 0 && have <= 0.0005) hasAnyCap = false;
      const row = document.createElement('div'); row.className = `req-line ${ok ? 'req-ok' : (useCapsule && have > 0.001 ? '' : 'req-miss')}`;
      row.innerHTML = `<span>${c.name}</span><span>${(!useCapsule && prog.paid) ? 'внесено ✓' : `${disc ? Math.floor(have) : fmtKg(have)} / ${disc ? needAmt : fmtKg(needAmt)} ${c.unit}`}</span>`;
      reqList.appendChild(row);
    }
    reqCard.appendChild(reqList);
    box.appendChild(reqCard);

    // 6. Действия запуска / авто / капсулы
    if (unlocked) return;
    const acts = document.createElement('div'); acts.style.cssText = 'display:flex;flex-direction:column;gap:6px';
    if (!stationMatch) {
      acts.innerHTML = `<div class="dark-warn-banner">${sCtx.isPreview ? `Для изучения откройте: ${stMeta.full}` : `Эта технология изучается через: ${stMeta.full}`}</div>`;
    } else if (!prereqsOk) {
      acts.innerHTML = `<div class="dark-warn-banner">Сначала изучите все предыдущие исследования!</div>`;
    } else {
      const btnRow = document.createElement('div'); btnRow.className = 'item-modal-actions';
      if (needsTable) {
        const canRun = (prog.paid || hasAllInv) && nearbyOk && !isDark;
        const b = document.createElement('button'); b.className = 'btn-confirm'; b.disabled = !canRun;
        b.textContent = isDark ? 'Темно (<25%)' : (prog.doneBytes > 0.01 ? 'Продолжить (1 Бит/сек)' : 'Изучить (1 Бит/сек)');
        b.onclick = () => this.ui.h.onStartResearch(st.id, node.id);
        btnRow.appendChild(b);
      } else if (needsPc) {
        const canMan = st.powered && !isDark && hzOk && sCtx.capsules.length > 0 && hasAnyCap;
        const bMan = document.createElement('button'); bMan.className = 'btn-confirm'; bMan.disabled = !canMan;
        bMan.textContent = !st.powered ? 'Нет EU' : !hzOk ? `Нужно ≥${formatHz(minHz)}` : isDark ? 'Темно' : (prog.doneBytes > 0.01 ? 'Продолжить' : 'Запустить');
        bMan.onclick = () => this.ui.h.onStartResearch(st.id, node.id);
        btnRow.appendChild(bMan);

        if (sCtx.autoEff > 0) {
          const bAuto = document.createElement('button'); bAuto.className = isActiveAuto ? 'btn-cancel' : 'btn-confirm';
          bAuto.disabled = !isActiveAuto && !(st.powered && hzOk && sCtx.capsules.length > 0);
          bAuto.textContent = isActiveAuto ? 'Стоп авто' : `Авто (${Math.round(sCtx.autoEff * 100)}%)`;
          bAuto.onclick = () => this.ui.h.onSetAutoResearch?.(st.id, isActiveAuto ? null : node.id);
          btnRow.appendChild(bAuto);
        }
      } else if (needsAi) {
        const bAi = document.createElement('button'); bAi.className = isActiveAuto ? 'btn-cancel' : 'btn-confirm';
        bAi.disabled = !isActiveAuto && !(st.powered && hzOk && sCtx.capsules.length > 0);
        bAi.textContent = isActiveAuto ? 'Остановить ИИ' : (!st.powered ? 'Нет 60 EU/с' : !hzOk ? `Нужно ≥${formatHz(minHz)}` : 'Назначить ИИ (авто)');
        bAi.onclick = () => this.ui.h.onSetAutoResearch?.(st.id, isActiveAuto ? null : node.id);
        btnRow.appendChild(bAi);
      }
      acts.appendChild(btnRow);

      if (useCapsule) {
        const bLoad = document.createElement('button'); bLoad.className = 'btn-eat'; bLoad.style.cssText = 'padding:7px;border:none;border-radius:4px;cursor:pointer;font-weight:700';
        bLoad.disabled = !sCtx.capsules.length;
        bLoad.textContent = sCtx.capsules.length ? 'Загрузить ресурсы из инв. → Капсулу' : 'Постройте Исслед. капсулу в базе!';
        bLoad.onclick = () => this.ui.h.onLoadCapsuleFromInv?.(st.id, node.id);
        acts.appendChild(bLoad);
      }
    }
    if (this.ui.creativeModeEnabled) {
      const bCr = document.createElement('button');
      bCr.type = 'button';
      bCr.style.cssText = 'padding:7px;border:1px solid #2dd4bf;background:#0f766e;color:#fff;border-radius:4px;cursor:pointer;font-weight:700';
      bCr.textContent = '⚡ Открыть бесплатно (Творч.)';
      bCr.onclick = () => this.ui.h.onCreativeUnlockResearch?.(node.id);
      acts.appendChild(bCr);
    }
    box.appendChild(acts);
  }
}