import { REGISTRY } from '../registry.js';
import { CONFIG } from '../config.js';
import { perlin2D } from '../systems/world.js';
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
    this._panRaf = 0;
    this._tileRaf = 0;
    this._mapTiles = new Map();
    this._mapTileSeed = -1;
    this._mapTileBlasts = 0;
    this._mapMaskCanvas = document.createElement('canvas');
    this._mapDomReady = false;
    this._lastLegendSig = '';
    this._lastBiomeHud = '';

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
      if (this.isMapPanning) {
        this.mapCamX = this._panOrigCamX - dx / this.mapZoom;
        this.mapCamY = this._panOrigCamY - dy / this.mapZoom;
        if (!this._panRaf) { this._panRaf = requestAnimationFrame(() => { this._panRaf = 0; if (this.isMapOpen) this.renderMapCanvas(); }); }
      }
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

  /* FAST_TILED_MAP_RENDER_V8 */
  ensureMapDom(wrap) {
    if (this._mapDomReady && wrap.querySelector('#map-render-canvas')) return;
    wrap.innerHTML = `<canvas id="map-render-canvas" style="width:100%;height:100%;display:block;pointer-events:none"></canvas><div id="map-pins-layer"></div><div class="map-biome-hud" id="map-biome-hud"></div><div class="map-biome-legend" id="map-legend-box"></div>`;
    this._mapDomReady = true;
    this._lastLegendSig = '';
    this._lastBiomeHud = '';
  }

  bakeMapTile(world, lodIdx, mpp, tx, ty) {
    const RES = 64, tileM = RES * mpp;
    const c = document.createElement('canvas'); c.width = RES; c.height = RES;
    const ctx = c.getContext('2d'), img = ctx.createImageData(RES, RES), d = img.data;
    const baseX = tx * tileM, baseY = ty * tileM;
    const includeCliffs = lodIdx <= 1;
    const seen = new Set();

    for (let ly = 0; ly < RES; ly++) {
      const wy = baseY + (ly + 0.5) * mpp;
      for (let lx = 0; lx < RES; lx++) {
        const wx = baseX + (lx + 0.5) * mpp;
        const bl = world.getMapTerrainSample ? world.getMapTerrainSample(wx, wy, includeCliffs) : world.getBiomeBlendAt(wx, wy, true);
        seen.add(bl.primaryId);
        let [r, g, b] = bl.rgb;
        if (bl.isLavaSea) {
          if (bl.basinDepthM < 0.75) { r = 54; g = 34; b = 30; }
          else {
            const v = perlin2D(wx * 0.055, wy * 0.055, 709) * 0.65 + perlin2D(wx * 0.13, wy * 0.13, 719) * 0.35;
            if (v > 0.66) { const t = Math.min(1, (v - 0.66) / 0.28); r = 255; g = Math.round(168 + t * 72); b = Math.round(38 + t * 64); }
            else if (v > 0.38) { const t = (v - 0.38) / 0.28; r = Math.round(206 + t * 49); g = Math.round(58 + t * 110); b = Math.round(14 + t * 24); }
            else { const t = v / 0.38; r = Math.round(118 + t * 88); g = Math.round(24 + t * 34); b = 14; }
          }
        } else if (bl.seaDepthM > 0) {
          const df = Math.min(1, bl.seaDepthM / 20);
          if (bl.waterQuality === 'toxic') { r = Math.round(126 * (1 - df) + 59 * df); g = Math.round(48 * (1 - df) + 12 * df); b = Math.round(188 * (1 - df) + 100 * df); }
          else if (bl.waterQuality === 'acid') { r = Math.round(115 * (1 - df) + 54 * df); g = Math.round(170 * (1 - df) + 83 * df); b = Math.round(32 * (1 - df) + 20 * df); }
          else if (bl.waterQuality === 'radioactive') { r = Math.round(212 * (1 - df) + 120 * df); g = Math.round(154 * (1 - df) + 53 * df); b = Math.round(24 * (1 - df) + 15 * df); }
          else if (bl.waterQuality === 'salty') { r = Math.round(22 * (1 - df) + 6 * df); g = Math.round(108 * (1 - df) + 42 * df); b = Math.round(166 * (1 - df) + 86 * df); }
          else { r = Math.round(52 * (1 - df) + 18 * df); g = Math.round(172 * (1 - df) + 102 * df); b = Math.round(222 * (1 - df) + 148 * df); }
        } else if (includeCliffs && bl.cliff) {
          const cl = bl.cliff;
          if (!cl.isBlasted && (cl.cliffStrength || 0) >= 0.34) {
            const mapCliffW = Math.max(cl.effHalfW || 0.9, mpp * 1.25);
            if (cl.distM <= mapCliffW) {
              const f = 1 - cl.distM / mapCliffW;
              const shade = 1 - f * Math.min(1, cl.cliffStrength) * 0.28;
              r = Math.round(r * shade); g = Math.round(g * shade); b = Math.round(b * shade);
            }
          } else if (cl.isBlasted && cl.distM <= Math.max(1.6, mpp * 1.1)) {
            r = Math.min(255, Math.round(r * 0.7 + 45)); g = Math.min(255, Math.round(g * 0.7 + 42)); b = Math.min(255, Math.round(b * 0.7 + 36));
          }
        }
        const idx = (ly * RES + lx) * 4;
        d[idx] = r; d[idx + 1] = g; d[idx + 2] = b; d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { canvas: c, biomes: seen };
  }

  renderMapCanvas() {
    const wrap = $('map-canvas-wrap');
    if (!wrap || !this.currentWorld || !this.currentPlayer) return;
    const W_PX = wrap.clientWidth || 540, H_PX = wrap.clientHeight || 460;
    const z = this.mapZoom, cx = this.mapCamX, cy = this.mapCamY, world = this.currentWorld;
    const toScreen = (wx, wy) => ({ x: W_PX / 2 + (wx - cx) * z, y: H_PX / 2 + (wy - cy) * z });
    const cellM = CONFIG.FOG_CELL_M || 8;

    this.ensureMapDom(wrap);
    const canvas = $('map-render-canvas'), ctx = canvas.getContext('2d');
    if (canvas.width !== W_PX || canvas.height !== H_PX) { canvas.width = W_PX; canvas.height = H_PX; }

    const seed = CONFIG.WORLD_SEED || 1337, blasts = world.blastedCliffs?.length || 0;
    if (this._mapTileSeed !== seed || this._mapTileBlasts !== blasts) {
      this._mapTiles.clear();
      this._mapTileSeed = seed;
      this._mapTileBlasts = blasts;
    }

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
    if (biomeBadge !== this._lastBiomeHud) {
      this._lastBiomeHud = biomeBadge;
      const bh = $('map-biome-hud'); if (bh) bh.textContent = biomeBadge;
    }

    // 1. Многоуровневый тайловый кэш (мгновенно на любом радиусе 3–20 км!)
    const LOD_MPP = [0.5, 2.0, 8.0, 24.0, 64.0];
    const targetMpp = 1 / Math.max(0.005, z);
    let lodIdx = LOD_MPP.length - 1;
    for (let i = 0; i < LOD_MPP.length; i++) if (LOD_MPP[i] >= targetMpp * 0.72) { lodIdx = i; break; }
    const mpp = LOD_MPP[lodIdx], tileM = 64 * mpp;
    const wLeft = cx - (W_PX / 2) / z, wTop = cy - (H_PX / 2) / z;
    const wRight = wLeft + W_PX / z, wBot = wTop + H_PX / z;
    const minTx = Math.floor(wLeft / tileM), maxTx = Math.floor(wRight / tileM);
    const minTy = Math.floor(wTop / tileM), maxTy = Math.floor(wBot / tileM);

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#0b1110';
    ctx.fillRect(0, 0, W_PX, H_PX);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const seenBiomes = new Set();
    const missing = [];
    const t0 = performance.now();
    const budgetMs = 14.0;
    const fallbackLod = Math.min(LOD_MPP.length - 1, lodIdx + 1);
    const fbTileM = 64 * LOD_MPP[fallbackLod];

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const key = `${lodIdx}:${tx}:${ty}`;
        let tile = this._mapTiles.get(key);
        if (!tile) {
          if (performance.now() - t0 < budgetMs) {
            tile = this.bakeMapTile(world, lodIdx, mpp, tx, ty);
            this._mapTiles.set(key, tile);
          } else {
            missing.push({ tx, ty, key });
            // Если есть более крупный кэшированный тайл — рисуем его временно (мыльно, без чёрных дыр)
            if (fallbackLod > lodIdx) {
              const ftx = Math.floor((tx * tileM) / fbTileM), fty = Math.floor((ty * tileM) / fbTileM);
              const fb = this._mapTiles.get(`${fallbackLod}:${ftx}:${fty}`);
              if (fb) {
                const fsx = (fbTileM * ftx - cx) * z + W_PX / 2, fsy = (fbTileM * fty - cy) * z + H_PX / 2;
                ctx.drawImage(fb.canvas, fsx, fsy, fbTileM * z + 0.6, fbTileM * z + 0.6);
              }
            }
            continue;
          }
        }
        for (const bId of tile.biomes) seenBiomes.add(bId);
        const sx = (tx * tileM - cx) * z + W_PX / 2, sy = (ty * tileM - cy) * z + H_PX / 2;
        ctx.drawImage(tile.canvas, sx, sy, tileM * z + 0.6, tileM * z + 0.6);
      }
    }

    if (this._mapTiles.size > 520) {
      let drop = this._mapTiles.size - 400;
      for (const k of this._mapTiles.keys()) { this._mapTiles.delete(k); if (--drop <= 0) break; }
    }

    if (missing.length && !this._tileRaf && this.isMapOpen) {
      this._tileRaf = requestAnimationFrame(() => { this._tileRaf = 0; if (this.isMapOpen) this.renderMapCanvas(); });
    }

    // 2. Озёра-узлы (если есть), нефть, разломы (пропускаем мелкие точки при сильном отдалении!) и купола
    const wColors = { dirty: ['#0284c7', '#bae6fd'], salty: ['#0369a1', '#7dd3fc'], toxic: ['#6b21a8', '#d8b4fe'], acid: ['#4d7c0f', '#bef264'], radioactive: ['#b45309', '#fde047'], lava: ['#ea580c', '#fde047'] };
    for (const p of world.ponds) {
      const sc = toScreen(p.x, p.y), rPx = p.radius * z;
      if (sc.x + rPx < 0 || sc.x - rPx > W_PX || sc.y + rPx < 0 || sc.y - rPx > H_PX) continue;
      const [wf, ws] = wColors[p.waterQuality] || wColors.dirty;
      ctx.beginPath(); ctx.arc(sc.x, sc.y, Math.max(1.5, rPx), 0, Math.PI * 2);
      ctx.fillStyle = wf; ctx.fill(); ctx.lineWidth = z > 2 ? 1.1 : 0.5; ctx.strokeStyle = ws; ctx.stroke();
    }
    if (z >= 0.45) {
      for (const ch of world.chunks.values()) {
        for (const n of ch.nodes) {
          if (n.kind === 'magma_rift') {
            if (n.x < wLeft - 6 || n.x > wRight + 6 || n.y < wTop - 6 || n.y > wBot + 6) continue;
            const p = toScreen(n.x, n.y);
            ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.2, 0.95 * z), 0, Math.PI * 2);
            ctx.fillStyle = '#f97316'; ctx.fill();
          } else if (n.kind === 'oil_pool') {
            if (n.x < wLeft - 6 || n.x > wRight + 6 || n.y < wTop - 6 || n.y > wBot + 6) continue;
            const p = toScreen(n.x, n.y);
            ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2, 1.3 * z), 0, Math.PI * 2);
            ctx.fillStyle = '#0f172a'; ctx.fill(); ctx.lineWidth = 0.9; ctx.strokeStyle = '#6366f1'; ctx.stroke();
          }
        }
      }
    }
    for (const s of (this.currentStructures?.structures || [])) {
      if (!s.built || (s.kind !== 'dome' && s.kind !== 'composite_dome')) continue;
      const p = toScreen(s.x, s.y);
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(2.2, s.radius * z), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56,189,248,0.24)'; ctx.fill(); ctx.lineWidth = z > 2 ? 1.4 : 0.8; ctx.strokeStyle = '#7dd3fc'; ctx.stroke();
    }

    // 3. Строгая переиспользуемая маска Тумана войны
    const mask = this._mapMaskCanvas;
    if (mask.width !== W_PX || mask.height !== H_PX) { mask.width = W_PX; mask.height = H_PX; }
    const mctx = mask.getContext('2d');
    mctx.clearRect(0, 0, W_PX, H_PX);
    mctx.fillStyle = '#ffffff';
    const minFx = Math.floor(wLeft / cellM) - 1, maxFx = Math.ceil(wRight / cellM) + 1;
    const minFy = Math.floor(wTop / cellM) - 1, maxFy = Math.ceil(wBot / cellM) + 1;
    const cellPx = cellM * z;
    for (const c of (world.fogRevealedCircles || [])) {
      const sc = toScreen(c.x, c.y);
      mctx.beginPath(); mctx.arc(sc.x, sc.y, Math.max(2, c.r * z), 0, Math.PI * 2); mctx.fill();
    }
    for (const r of (world.fogRevealedRects || [])) {
      const p0 = toScreen(r.minX, r.minY), p1 = toScreen(r.maxX, r.maxY);
      mctx.fillRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    }
    if (world.fogCells?.size && z >= 0.08) {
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

    // 4. Маршрут, точка метки и стрелка игрока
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

    const legSig = [...seenBiomes].sort().join('|');
    if (legSig !== this._lastLegendSig) {
      this._lastLegendSig = legSig;
      const legendEl = $('map-legend-box');
      if (legendEl) legendEl.innerHTML = [...seenBiomes].map(id => { const b = REGISTRY.get('biomes', id); return b ? `<span class="map-legend-chip"><i style="background:${b.mapColor}"></i>${b.name}</span>` : ''; }).join('');
    }
    const pinsLayer = $('map-pins-layer');
    if (pinsLayer) {
      pinsLayer.innerHTML = '';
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