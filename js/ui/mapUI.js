import { REGISTRY } from '../registry.js';
import { CONFIG } from '../config.js';
import { getIcon } from '../icons/index.js';
import { WindowManager } from './windowManager.js';

const $ = id => document.getElementById(id);

export class MapUI {
  constructor(deps) {
    this.addLog = deps.addLog;
    this.hideTooltip = deps.hideTooltip;
    this.onRequestTravel = deps.onRequestTravel;
    this.onCreativeTeleport = deps.onCreativeTeleport;
    this.creativeTeleport = false;

    this.isMapOpen = false;
    this.currentPlayer = null;
    this.currentWorld = null;
    this.currentStructures = null;
    this.previewRoute = null;

    this.mapZoom = CONFIG.MAP?.DEFAULT_ZOOM ?? 5.5;
    this.mapCamX = 0; this.mapCamY = 0;
    this.mapPickX = 0; this.mapPickY = 0;
    this.selectedMarkerIcon = 'mk_home';
    this.isMapPanning = false;
    this.mapPanStartX = 0; this.mapPanStartY = 0;
    this._mapMouseDown = false;
    this._resizeRaf = 0;

    this.setupMapEvents();
    this.winCtrl = new WindowManager({
      key: 'map',
      modalEl: $('modal-map'),
      windowEl: $('modal-map')?.querySelector('.map-window'),
      handleEl: $('modal-map')?.querySelector('.struct-header'),
      defaultW: 840, defaultH: 550, minW: 540, minH: 380,
      onResize: () => {
        if (!this.isMapOpen || this._resizeRaf) return;
        this._resizeRaf = requestAnimationFrame(() => {
          this._resizeRaf = 0;
          if (this.isMapOpen) this.renderMapCanvas();
        });
      },
    });
  }

  isExplored(wx, wy) {
    if (!this.currentWorld) return false;
    return this.currentWorld.isFogRevealed
      ? this.currentWorld.isFogRevealed(wx, wy)
      : this.currentWorld.chunks.has(`${Math.floor(wx / CONFIG.CHUNK_SIZE_M)},${Math.floor(wy / CONFIG.CHUNK_SIZE_M)}`);
  }

  toggleMap(force) {
    this.isMapOpen = force !== undefined ? force : !this.isMapOpen;
    this.hideTooltip();
    if (!this.isMapOpen) {
      this.previewRoute = null;
      this.winCtrl?.detach();
    }
    $('modal-map').classList.toggle('hidden', !this.isMapOpen);

    if (this.isMapOpen) {
      this.winCtrl?.attach();
      if (this.currentPlayer) {
        this.mapCamX = this.currentPlayer.x; this.mapCamY = this.currentPlayer.y;
        this.mapPickX = Number(this.currentPlayer.x.toFixed(1));
        this.mapPickY = Number(this.currentPlayer.y.toFixed(1));
      }
      this.renderMapModal();
    }
  }

  setupMapEvents() {
    const picker = $('mk-icon-picker');
    picker.innerHTML = '';
    for (const ic of REGISTRY.list('mapMarkerIcons')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mk-ico-btn ${ic.key === this.selectedMarkerIcon ? 'active' : ''}`;
      btn.title = ic.label; btn.innerHTML = getIcon(ic.key);
      btn.onclick = () => {
        this.selectedMarkerIcon = ic.key;
        picker.querySelectorAll('.mk-ico-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      };
      picker.appendChild(btn);
    }

    const minZoom = () => CONFIG.MAP?.MIN_ZOOM ?? 0.35, maxZoom = () => CONFIG.MAP?.MAX_ZOOM ?? 24.0, step = () => CONFIG.MAP?.WHEEL_STEP ?? 1.18;
    $('map-zoom-in').onclick = () => { this.mapZoom = Math.min(maxZoom(), this.mapZoom * 1.3); this.renderMapCanvas(); };
    $('map-zoom-out').onclick = () => { this.mapZoom = Math.max(minZoom(), this.mapZoom / 1.3); this.renderMapCanvas(); };
    $('map-center-btn').onclick = () => { if (this.currentPlayer) { this.mapCamX = this.currentPlayer.x; this.mapCamY = this.currentPlayer.y; this.renderMapCanvas(); } };
    $('mk-use-player-pos').onclick = () => {
      if (!this.currentPlayer) return;
      this.mapPickX = Number(this.currentPlayer.x.toFixed(1)); this.mapPickY = Number(this.currentPlayer.y.toFixed(1));
      $('mk-coords-lbl').textContent = `X: ${this.mapPickX} м, Y: ${this.mapPickY} м`;
      this.renderMapCanvas();
    };

    const addBtn = $('mk-add-btn');
    if (addBtn && !$('mk-walk-here-btn')) {
      const walkBtn = document.createElement('button');
      walkBtn.id = 'mk-walk-here-btn'; walkBtn.type = 'button';
      walkBtn.className = 'craft-btn';
      walkBtn.style.cssText = 'padding:7px;background:#0284c7;border:1px solid #38bdf8';
      walkBtn.textContent = 'Идти сюда';
      walkBtn.title = 'Ускоренный пеший переход в выбранную точку';
      walkBtn.onclick = () => {
        if (!this.isExplored(this.mapPickX, this.mapPickY)) {
          this.addLog('Нельзя проложить пеший переход в неразведанную точку!', 'warn');
          return;
        }
        this.hideTooltip();
        this.onRequestTravel?.({ title: `Точка (${this.mapPickX}, ${this.mapPickY})`, x: this.mapPickX, y: this.mapPickY });
      };
      addBtn.parentElement.insertBefore(walkBtn, addBtn);
    }
    if (addBtn && !$('mk-creative-tp-btn')) {
      const tpBtn = document.createElement('button');
      tpBtn.id = 'mk-creative-tp-btn'; tpBtn.type = 'button';
      tpBtn.className = 'craft-btn hidden';
      tpBtn.style.cssText = 'padding:7px;background:#0f766e;border:1px solid #2dd4bf';
      tpBtn.textContent = '⚡ Телепорт в точку (Творч.)';
      tpBtn.onclick = () => {
        if (!this.creativeTeleport) return;
        this.onCreativeTeleport?.(this.mapPickX, this.mapPickY);
        this.toggleMap(false);
      };
      addBtn.parentElement.appendChild(tpBtn);
    }
    addBtn.onclick = () => {
      if (!this.currentWorld) return;
      if (!this.creativeTeleport && !this.isExplored(this.mapPickX, this.mapPickY)) { this.addLog('Нельзя ставить метку на неразведанной территории!', 'warn'); return; }
      this.currentWorld.addCustomMarker({ title: $('mk-title-in').value.trim() || 'Метка', desc: $('mk-desc-in').value.trim(), iconKey: this.selectedMarkerIcon, x: this.mapPickX, y: this.mapPickY });
      $('mk-title-in').value = ''; $('mk-desc-in').value = '';
      this.renderMapModal();
    };

    const wrap = $('map-canvas-wrap');
    wrap.addEventListener('wheel', e => {
      if (!this.isMapOpen) return;
      e.preventDefault();
      const rect = wrap.getBoundingClientRect(), mx = e.clientX - rect.left - rect.width / 2, my = e.clientY - rect.top - rect.height / 2;
      const wxB = this.mapCamX + mx / this.mapZoom, wyB = this.mapCamY + my / this.mapZoom;
      const nextZ = Math.max(minZoom(), Math.min(maxZoom(), this.mapZoom * (e.deltaY < 0 ? step() : 1 / step())));
      this.mapCamX = wxB - mx / nextZ; this.mapCamY = wyB - my / nextZ; this.mapZoom = nextZ;
      this.renderMapCanvas();
    }, { passive: false });

    wrap.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      this.isMapPanning = false; this.mapPanStartX = e.clientX; this.mapPanStartY = e.clientY;
      this._panOrigCamX = this.mapCamX; this._panOrigCamY = this.mapCamY; this._mapMouseDown = true;
    });
    window.addEventListener('mousemove', e => {
      if (!this._mapMouseDown || !this.isMapOpen) return;
      const dx = e.clientX - this.mapPanStartX, dy = e.clientY - this.mapPanStartY;
      if (Math.hypot(dx, dy) > 4) this.isMapPanning = true;
      if (this.isMapPanning) { this.mapCamX = this._panOrigCamX - dx / this.mapZoom; this.mapCamY = this._panOrigCamY - dy / this.mapZoom; this.renderMapCanvas(); }
    });
    window.addEventListener('mouseup', e => {
      if (!this._mapMouseDown) return;
      this._mapMouseDown = false;
      if (!this.isMapPanning && this.isMapOpen && e.target.closest('#map-canvas-wrap')) {
        const rect = wrap.getBoundingClientRect();
        const wx = this.mapCamX + (e.clientX - rect.left - rect.width / 2) / this.mapZoom;
        const wy = this.mapCamY + (e.clientY - rect.top - rect.height / 2) / this.mapZoom;
        if (this.creativeTeleport && e.shiftKey) {
          this.onCreativeTeleport?.(Number(wx.toFixed(1)), Number(wy.toFixed(1)));
          this.toggleMap(false);
          return;
        }
        if (!this.creativeTeleport && !this.isExplored(wx, wy)) { this.addLog('Нельзя выбрать точку на неразведанном участке карты!', 'warn'); return; }
        this.mapPickX = Number(wx.toFixed(1)); this.mapPickY = Number(wy.toFixed(1));
        $('mk-coords-lbl').textContent = `X: ${this.mapPickX} м, Y: ${this.mapPickY} м`;
        const wBtn = $('mk-walk-here-btn');
        if (wBtn) wBtn.disabled = !this.isExplored(this.mapPickX, this.mapPickY);
        this.renderMapCanvas();
      }
    });
  }

  showMarkerTooltip(e, marker) {
    const tip = $('inspect-tooltip');
    const dist = this.currentPlayer ? Math.round(Math.hypot(marker.x - this.currentPlayer.x, marker.y - this.currentPlayer.y)) : 0;
    tip.innerHTML = `<b>${marker.title}</b> <span class="subtext">(${dist} м)</span>${marker.desc ? `<div style="margin-top:3px;color:#e2e8f0">${marker.desc}</div>` : '<div class="subtext">Нет описания</div>'}`;
    tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 14}px`;
    tip.classList.remove('hidden');
  }

  renderMapModal() {
    if (!this.isMapOpen || !this.currentWorld) return;
    if (this.currentStructures) this.currentWorld.syncTentMarkers(this.currentStructures);
    $('mk-coords-lbl').textContent = `X: ${this.mapPickX} м, Y: ${this.mapPickY} м`;
    const walkEl = $('mk-walk-here-btn');
    if (walkEl) walkEl.disabled = !this.isExplored(this.mapPickX, this.mapPickY);
    $('mk-creative-tp-btn')?.classList.toggle('hidden', !this.creativeTeleport);
    this.renderMapCanvas();
    this.renderMapMarkerList();
  }

  renderMapCanvas() {
    const wrap = $('map-canvas-wrap');
    if (!wrap || !this.currentWorld || !this.currentPlayer) return;
    const W_PX = wrap.clientWidth || 540, H_PX = wrap.clientHeight || 460;
    const z = this.mapZoom, cx = this.mapCamX, cy = this.mapCamY, world = this.currentWorld;
    const toScreen = (wx, wy) => ({ x: W_PX / 2 + (wx - cx) * z, y: H_PX / 2 + (wy - cy) * z });
    const cellM = CONFIG.FOG_CELL_M || 8;

    const curS = world.getBiomeSampleAt(this.currentPlayer.x, this.currentPlayer.y);
    const hasGeiger = this.currentPlayer.inventory?.hasSensor('geiger');
    const haz = [];
    if (curS.dustLevel > 0) haz.push(`Пыль ${curS.dustLevel.toFixed(1)}`);
    if (curS.toxLevel > 0) haz.push('Токсины');
    if (curS.acidLevel > 0) haz.push('Кислота');
    if (curS.radLevel > 0 && hasGeiger) haz.push('Радиация');
    if (curS.polarStorm >= 0.35) haz.push('Полярная буря');
    const elevLbl = curS.elevName ? ` • ${curS.elevName}` : '';
    const biomeBadge = `${curS.biome.name}${elevLbl} (${curS.tempOffset >= 0 ? '+' : ''}${curS.tempOffset}°C${haz.length ? ' • ' + haz.join(', ') : ''})`;

    wrap.innerHTML = `<canvas id="map-render-canvas" width="${W_PX}" height="${H_PX}" style="width:100%;height:100%;display:block;pointer-events:none"></canvas><div id="map-pins-layer"></div><div class="map-biome-hud">${biomeBadge}</div><div class="map-biome-legend" id="map-legend-box"></div>`;
    const canvas = $('map-render-canvas'), ctx = canvas.getContext('2d');
    const seenBiomes = new Set();

    // 1. Фон плавных биомов и Моря (буфер шагом 6 px)
    const STEP = 6, bw = Math.ceil(W_PX / STEP) + 1, bh = Math.ceil(H_PX / STEP) + 1;
    const buf = document.createElement('canvas'); buf.width = bw; buf.height = bh;
    const bctx = buf.getContext('2d'), img = bctx.createImageData(bw, bh), d = img.data;
    const wLeft = cx - (W_PX / 2) / z, wTop = cy - (H_PX / 2) / z, stepM = STEP / z;

    for (let by = 0; by < bh; by++) {
      const wy = wTop + by * stepM;
      for (let bx = 0; bx < bw; bx++) {
        const wx = wLeft + bx * stepM;
        const idx = (by * bw + bx) * 4;
        if (world.isFogRevealed && !world.isFogRevealed(wx, wy)) { d[idx] = 11; d[idx + 1] = 17; d[idx + 2] = 16; d[idx + 3] = 255; continue; }
        /* MAP_CLIFFS_AND_LAVA_V1 */
        const bl = world.getBiomeBlendAt(wx, wy, true);
        seenBiomes.add(bl.primaryId);
        let [r, g, b] = bl.rgb;
        if (bl.isLavaSea) {
          const v = 0.5 + 0.5 * Math.sin(wx * 0.18 + Math.cos(wy * 0.16) * 1.5);
          r = Math.round(212 + v * 43); g = Math.round(62 + v * 120); b = Math.round(12 + v * 36);
        } else if (bl.seaDepthM > 0) {
          const df = Math.min(1, bl.seaDepthM / 20);
          if (bl.waterQuality === 'toxic') { r = Math.round(126 * (1 - df) + 59 * df); g = Math.round(48 * (1 - df) + 12 * df); b = Math.round(188 * (1 - df) + 100 * df); }
          else if (bl.waterQuality === 'acid') { r = Math.round(115 * (1 - df) + 54 * df); g = Math.round(170 * (1 - df) + 83 * df); b = Math.round(32 * (1 - df) + 20 * df); }
          else if (bl.waterQuality === 'radioactive') { r = Math.round(212 * (1 - df) + 120 * df); g = Math.round(154 * (1 - df) + 53 * df); b = Math.round(24 * (1 - df) + 15 * df); }
          else { r = Math.round(24 * (1 - df) + 7 * df); g = Math.round(122 * (1 - df) + 54 * df); b = Math.round(178 * (1 - df) + 98 * df); }
        } else {
          /* MAP_TAPERED_CLIFF_V1 */
          const cl = bl.cliff;
          if (cl && !cl.isBlasted && (cl.cliffStrength || 0) >= 0.28) {
            const mapCliffW = Math.max(cl.effHalfW || 0.9, stepM * 1.05);
            if (cl.distM <= mapCliffW) {
              const dark = 0.42 + (1 - Math.min(1, cl.cliffStrength)) * 0.28;
              r = Math.round(r * dark); g = Math.round(g * dark); b = Math.round(b * (dark + 0.02));
            }
          } else if (cl && cl.isBlasted && cl.distM <= Math.max(1.6, stepM * 1.1)) {
            r = Math.min(255, Math.round(r * 0.7 + 45)); g = Math.min(255, Math.round(g * 0.7 + 42)); b = Math.min(255, Math.round(b * 0.7 + 36));
          }
        }
        d[idx] = r; d[idx + 1] = g; d[idx + 2] = b; d[idx + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(buf, 0, 0, bw, bh, 0, 0, bw * STEP, bh * STEP);

    // 2. Озёра (гладкий полигон), нефть и купола
    const wColors = { dirty: ['#0284c7', '#bae6fd'], salty: ['#0369a1', '#7dd3fc'], toxic: ['#6b21a8', '#d8b4fe'], acid: ['#4d7c0f', '#bef264'], radioactive: ['#b45309', '#fde047'], lava: ['#ea580c', '#fde047'] };
    for (const p of world.ponds) {
      const sc = toScreen(p.x, p.y), rPx = p.radius * z;
      if (sc.x + rPx < 0 || sc.x - rPx > W_PX || sc.y + rPx < 0 || sc.y - rPx > H_PX) continue;
      const [wf, ws] = wColors[p.waterQuality] || wColors.dirty;
      ctx.beginPath();
      if (p.polygon?.length >= 3) {
        const p0 = toScreen(p.x + p.polygon[0].x, p.y + p.polygon[0].y); ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < p.polygon.length; i++) { const pt = toScreen(p.x + p.polygon[i].x, p.y + p.polygon[i].y); ctx.lineTo(pt.x, pt.y); }
        ctx.closePath();
      } else ctx.arc(sc.x, sc.y, Math.max(1.5, rPx), 0, Math.PI * 2);
      ctx.fillStyle = wf; ctx.fill(); ctx.lineWidth = z > 2 ? 1.1 : 0.5; ctx.strokeStyle = ws; ctx.stroke();
    }
    for (const ch of world.chunks.values()) for (const n of ch.nodes) {
      if (n.kind === 'magma_rift') {
        const p = toScreen(n.x, n.y);
        if (p.x < -6 || p.x > W_PX + 6 || p.y < -6 || p.y > H_PX + 6) continue;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.2, 0.95 * z), 0, Math.PI * 2);
        ctx.fillStyle = '#f97316'; ctx.fill();
        continue;
      }
      if (n.kind !== 'oil_pool') continue;
      const p = toScreen(n.x, n.y);
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2, 1.3 * z), 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.lineWidth = 0.9; ctx.strokeStyle = '#6366f1'; ctx.stroke();
    }
    for (const s of (this.currentStructures?.structures || [])) {
      if (!s.built || (s.kind !== 'dome' && s.kind !== 'composite_dome')) continue;
      const p = toScreen(s.x, s.y);
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2.2, s.radius * z), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56,189,248,0.24)'; ctx.fill(); ctx.lineWidth = z > 2 ? 1.4 : 0.8; ctx.strokeStyle = '#7dd3fc'; ctx.stroke();
    }

    // 3. Строгая маска Тумана войны 8×8 м (скрывает невидимые части озёр и Моря!)
    const mask = document.createElement('canvas'); mask.width = W_PX; mask.height = H_PX;
    const mctx = mask.getContext('2d');
    mctx.fillStyle = '#ffffff';
    const minFx = Math.floor(wLeft / cellM) - 1, maxFx = Math.ceil((wLeft + W_PX / z) / cellM) + 1;
    const minFy = Math.floor(wTop / cellM) - 1, maxFy = Math.ceil((wTop + H_PX / z) / cellM) + 1;
    const cellPx = cellM * z;
    for (const c of (world.fogRevealedCircles || [])) {
      const sc = toScreen(c.x, c.y);
      mctx.beginPath(); mctx.arc(sc.x, sc.y, Math.max(2, c.r * z), 0, Math.PI * 2); mctx.fill();
    }
    for (const r of (world.fogRevealedRects || [])) {
      const p0 = toScreen(r.minX, r.minY), p1 = toScreen(r.maxX, r.maxY);
      mctx.fillRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    }
    if (world.fogCells?.size) {
      for (const k of world.fogCells) {
        const sep = k.indexOf(','), fx = Number(k.slice(0, sep)), fy = Number(k.slice(sep + 1));
        if (fx < minFx || fx > maxFx || fy < minFy || fy > maxFy) continue;
        const tl = toScreen(fx * cellM, fy * cellM);
        mctx.fillRect(tl.x - 0.6, tl.y - 0.6, cellPx + 1.2, cellPx + 1.2);
      }
    }
    ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#0b1110'; ctx.fillRect(0, 0, W_PX, H_PX);
    ctx.globalCompositeOperation = 'source-over';

    // 4. Маршрут, точка метки и стрелка игрока поверх
    if (this.previewRoute?.length >= 2) {
      ctx.save(); ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2; ctx.setLineDash([5, 4]);
      ctx.beginPath();
      const r0 = toScreen(this.previewRoute[0].x, this.previewRoute[0].y); ctx.moveTo(r0.x, r0.y);
      for (let i = 1; i < this.previewRoute.length; i++) { const rp = toScreen(this.previewRoute[i].x, this.previewRoute[i].y); ctx.lineTo(rp.x, rp.y); }
      ctx.stroke(); ctx.restore();
    }
    const pickPt = toScreen(this.mapPickX, this.mapPickY);
    ctx.save(); ctx.strokeStyle = '#facc15'; ctx.lineWidth = 1.6; ctx.setLineDash([2, 2]);
    ctx.beginPath(); ctx.arc(pickPt.x, pickPt.y, 5, 0, Math.PI * 2); ctx.stroke(); ctx.restore();

    const plPt = toScreen(this.currentPlayer.x, this.currentPlayer.y);
    ctx.save(); ctx.translate(plPt.x, plPt.y); ctx.rotate(this.currentPlayer.facingRad);
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-6, -5); ctx.lineTo(-3, 0); ctx.lineTo(-6, 5); ctx.closePath();
    ctx.fillStyle = '#38bdf8'; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = '#ffffff'; ctx.stroke(); ctx.restore();

    const legendEl = $('map-legend-box');
    if (legendEl) legendEl.innerHTML = [...seenBiomes].map(id => { const b = REGISTRY.get('biomes', id); return b ? `<span class="map-legend-chip"><i style="background:${b.mapColor}"></i>${b.name}</span>` : ''; }).join('');
    const pinsLayer = $('map-pins-layer');

    const addPin = (x, y, iconKey, title, desc) => {
      const p = toScreen(x, y);
      if (p.x < -30 || p.x > W_PX + 30 || p.y < -30 || p.y > H_PX + 30) return;
      const pin = document.createElement('div');
      pin.className = 'map-pin'; pin.style.left = `${p.x.toFixed(1)}px`; pin.style.top = `${p.y.toFixed(1)}px`;
      pin.innerHTML = `<span class="map-pin-ico">${getIcon(iconKey)}</span><span class="map-pin-name">${title}</span>`;
      const nameEl = pin.querySelector('.map-pin-name'), mData = { title, desc, x, y };
      nameEl.onmouseenter = (e) => this.showMarkerTooltip(e, mData);
      nameEl.onmousemove = (e) => this.showMarkerTooltip(e, mData);
      nameEl.onmouseleave = () => this.hideTooltip();
      pinsLayer.appendChild(pin);
    };
    const deathMarkers = this.currentWorld.mapMarkers.filter(m => m.isDeathMarker);
    for (const d of this.currentWorld.lootDrops) {
      if (!d.neverDespawns) continue;
      if (d.kind === 'death' && deathMarkers.some(m => Math.hypot(m.x - d.x, m.y - d.y) < 3.0)) continue;
      addPin(d.x, d.y, d.kind === 'death' ? 'skull' : 'basic_sack', d.kind === 'death' ? 'Место гибели' : 'Сброшенный рюкзак', 'Ваши вещи (не исчезают).');
    }
    for (const m of this.currentWorld.mapMarkers) addPin(m.x, m.y, m.iconKey, m.title, m.desc);
  }

  renderMapMarkerList() {
    const box = $('map-marker-list');
    if (!box || !this.currentWorld) return;
    box.innerHTML = '';
    if (!this.currentWorld.mapMarkers.length) { box.innerHTML = `<div class="subtext">Меток пока нет. Кликните по открытой области карты и добавьте метку или постройте Палатку / Купол.</div>`; return; }

    for (const m of this.currentWorld.mapMarkers) {
      const row = document.createElement('div');
      row.className = 'map-list-row';
      const trackStyle = m.tracked ? 'background:#0c4a6e;border-color:#38bdf8;color:#bae6fd;' : 'opacity:0.65;';
      row.innerHTML = `<span class="map-list-ico">${getIcon(m.iconKey)}</span><span class="map-list-name">${m.title}</span><span class="subtext" style="margin-left:auto">${m.x}, ${m.y}</span><button class="sort-btn map-track-btn" style="padding:2px 5px;font-size:11px;${trackStyle}" title="${m.tracked ? 'Отключить отслеживание на экране' : 'Отслеживать на экране'}">◎</button>${this.creativeTeleport ? '<button class="sort-btn map-tp-btn" style="padding:2px 5px;font-size:11px;border-color:#2dd4bf;color:#5eead4" title="Мгновенный телепорт (Творческий режим)">⚡</button>' : ''}<button class="sort-btn map-go-btn" style="padding:2px 6px;font-size:11px" title="Идти сюда (пеший переход)">→</button>${!m.isAutoTent ? '<button class="map-del-btn" title="Удалить">✕</button>' : ''}`;
      const nameEl = row.querySelector('.map-list-name');
      nameEl.onmouseenter = (e) => this.showMarkerTooltip(e, m);
      nameEl.onmousemove = (e) => this.showMarkerTooltip(e, m);
      nameEl.onmouseleave = () => this.hideTooltip();
      nameEl.onclick = () => { this.mapCamX = m.x; this.mapCamY = m.y; this.renderMapCanvas(); };
      row.querySelector('.map-track-btn').onclick = () => {
        m.tracked = !m.tracked;
        this.addLog(m.tracked ? `Отслеживание включено: «${m.title}».` : `Отслеживание снято: «${m.title}».`);
        this.renderMapMarkerList();
      };
      row.querySelector('.map-go-btn').onclick = () => { this.hideTooltip(); this.onRequestTravel?.(m); };
      const tpMk = row.querySelector('.map-tp-btn');
      if (tpMk) tpMk.onclick = () => { this.hideTooltip(); this.onCreativeTeleport?.(m.x, m.y); this.toggleMap(false); };
      const del = row.querySelector('.map-del-btn');
      if (del) del.onclick = () => { this.hideTooltip(); this.currentWorld.removeMarker(m.id); this.renderMapModal(); };
      box.appendChild(row);
    }
  }
}