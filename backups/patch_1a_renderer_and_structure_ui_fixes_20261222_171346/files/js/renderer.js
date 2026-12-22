import { REGISTRY } from './registry.js';
import { CONFIG, CATALOG } from './config.js';
import { perlin2D } from './systems/world.js';
import { getIcon } from './icons.js';
import { buildPlayerSpriteSvg } from './icons/nature.js';
import { FLUID_COLORS } from './systems/logistics.js';
import { STRUCTURE_DEFS, getDomeAreaStats, getDomeTerminalPos } from './structures.js';

const fmtKg = w => w >= 1 ? w.toFixed(1) : Number(w.toFixed(2)).toString();

export class CssRenderer {
  constructor() {
    this.viewport = document.getElementById('viewport');
    this.worldLayer = document.getElementById('world-layer');
    this.nightOverlay = document.getElementById('night-overlay');
    this.beaconLayer = document.getElementById('beacon-layer');
    this.aimCircle = document.getElementById('aim-circle');

    this.domPool = new Map();
    this.entityFacingLeft = new Map();
    this.entityLastX = new Map();
    this.playerFacingLeft = false;
    this.lastPlayerSpriteSig = '';
    this.camX = null;
    this.camY = null;

    this.terrainCanvas = document.createElement('canvas');
    this.terrainCanvas.id = 'terrain-canvas';
    this.viewport.insertBefore(this.terrainCanvas, this.worldLayer);
    this.terrainCtx = this.terrainCanvas.getContext('2d');
    this.terrainBuf = document.createElement('canvas');
    this.terrainBufCtx = this.terrainBuf.getContext('2d');
    this.grainCanvas = this.createGrainCanvas();
    this.lavaCanvas = this.createLavaCanvas();
    this._lavaPattern = null;
    this._lastTerrX = 1e9; this._lastTerrY = 1e9; this._lastTerrW = 0; this._lastTerrH = 0; this._lastTerrIceSig = '';
    this.terrainShiftBuf = document.createElement('canvas');
    this.terrainShiftCtx = this.terrainShiftBuf.getContext('2d');
    this._terrOx = 0; this._terrOy = 0;
    this._terrOriginX = 1e9; this._terrOriginY = 1e9; this._terrBufW = 0; this._terrBufH = 0;
    this._terrCacheValid = false; this._lastTerrSeed = -1; this._grainPattern = null;

    this.lightCanvas = document.createElement('canvas');
    this.lightCanvas.id = 'light-canvas';
    this.viewport.insertBefore(this.lightCanvas, this.nightOverlay);
    this.lightCtx = this.lightCanvas.getContext('2d');

    this.flashlightEl = document.createElement('div');
    this.flashlightEl.className = 'player-flashlight-cone hidden';
    this.worldLayer.appendChild(this.flashlightEl);

    this.playerEl = document.createElement('div');
    this.playerEl.className = 'entity player-entity';
    this.playerEl.innerHTML = '<div class="player-sprite-wrap"></div>';
    this.worldLayer.appendChild(this.playerEl);

    this.placeGhostEl = document.createElement('div');
    this.placeGhostEl.className = 'place-ghost hidden';
    this.worldLayer.appendChild(this.placeGhostEl);

    this.cablePreviewEl = document.createElement('div');
    this.cablePreviewEl.className = 'cable-line cable-preview hidden';
    this.cablePreviewEl.innerHTML = '<span class="cable-len-tag"></span>';
    this.worldLayer.appendChild(this.cablePreviewEl);

    this.areaSelectEl = document.createElement('div');
    this.areaSelectEl.className = 'area-select-box hidden';
    this.areaSelectEl.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:35;border:2px dashed #38bdf8;background:rgba(56,189,248,0.16);border-radius:4px;box-shadow:0 0 12px rgba(56,189,248,0.3);';
    this.areaSelectEl.innerHTML = '<span style="position:absolute;top:-22px;left:0;background:rgba(15,23,42,0.92);color:#bae6fd;border:1px solid #38bdf8;border-radius:4px;padding:1px 6px;font-size:11px;font-weight:700;white-space:nowrap;font-family:monospace"></span>';
    this.worldLayer.appendChild(this.areaSelectEl);

    this.modeBannerEl = document.createElement('div');
    this.modeBannerEl.className = 'mode-banner hidden';
    this.viewport.appendChild(this.modeBannerEl);
    this.lastBannerSig = '';
  }

  /**
   * Полная очистка DOM-пула и кэшей мира при смене сохранения или старте новой игры.
   */
  clearWorld() {
    for (const el of this.domPool.values()) el.remove();
    this.domPool.clear();
    this.entityFacingLeft.clear();
    this.entityLastX.clear();

    const keep = new Set([this.flashlightEl, this.playerEl, this.placeGhostEl, this.cablePreviewEl, this.areaSelectEl]);
    for (const child of Array.from(this.worldLayer.children)) {
      if (!keep.has(child)) child.remove();
    }

    this.playerFacingLeft = false;
    this.lastPlayerSpriteSig = '';
    this.lastBannerSig = '';
    this.camX = null;
    this.camY = null;
    if (this.playerEl.firstElementChild) this.playerEl.firstElementChild.innerHTML = '';

    this.placeGhostEl.classList.add('hidden');
    delete this.placeGhostEl.dataset.kind;
    this.cablePreviewEl.classList.add('hidden');
    this.areaSelectEl.classList.add('hidden');
    this.modeBannerEl.classList.add('hidden');
    this.aimCircle.classList.add('hidden');
    this.flashlightEl.classList.add('hidden');
    this.beaconLayer.innerHTML = '';
    this.viewport.classList.remove('dismantle-mode');
    this.nightOverlay.style.opacity = '0';
  }

  screenToWorld(clientX, clientY, player) {
    const rect = this.viewport.getBoundingClientRect();
    const cx = this.camX !== null ? this.camX : player.x;
    const cy = this.camY !== null ? this.camY : player.y;
    return {
      x: cx + (clientX - rect.left - rect.width / 2) / CONFIG.PIXELS_PER_METER,
      y: cy + (clientY - rect.top - rect.height / 2) / CONFIG.PIXELS_PER_METER,
    };
  }

  getViewHalfMeters() {
    const rect = this.viewport.getBoundingClientRect();
    return { w: rect.width / 2 / CONFIG.PIXELS_PER_METER, h: rect.height / 2 / CONFIG.PIXELS_PER_METER };
  }

  spawnFloatText(wx, wy, text, color = '#e8efe8') {
    const el = document.createElement('div');
    el.className = 'float-text'; el.textContent = text; el.style.color = color;
    el.style.left = `${wx * CONFIG.PIXELS_PER_METER}px`;
    el.style.top = `${wy * CONFIG.PIXELS_PER_METER}px`;
    this.worldLayer.appendChild(el);
    setTimeout(() => el.remove(), 900);
  }

  spawnMuzzleFlash(wx, wy, facingRad, color = '#fde047') {
    const PPM = CONFIG.PIXELS_PER_METER;
    const fx = wx + Math.cos(facingRad) * 0.52, fy = wy + Math.sin(facingRad) * 0.52;
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;left:${fx * PPM}px;top:${fy * PPM}px;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;pointer-events:none;z-index:26;background:radial-gradient(circle,#fff 0%,${color} 45%,transparent 75%);box-shadow:0 0 14px ${color};transform:scale(1.1);transition:opacity 0.09s ease-out,transform 0.09s ease-out;opacity:1;`;
    this.worldLayer.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = '0'; el.style.transform = 'scale(0.3)'; }));
    setTimeout(() => el.remove(), 130);
  }

  spawnMeleeArc(wx, wy, facingRad, rangeM, didHit = false, halfArcRad = null) {
    const PPM = CONFIG.PIXELS_PER_METER;
    const rPx = Math.max(20, Math.round(rangeM * PPM));
    const halfArc = halfArcRad !== null ? halfArcRad : (CONFIG.COMBAT?.MELEE_HALF_ARC_RAD ?? (15 * Math.PI) / 180);
    const x1 = rPx + Math.cos(-halfArc) * (rPx - 3);
    const y1 = rPx + Math.sin(-halfArc) * (rPx - 3);
    const x2 = rPx + Math.cos(halfArc) * (rPx - 3);
    const y2 = rPx + Math.sin(halfArc) * (rPx - 3);
    const stroke = didHit ? '#fde047' : 'rgba(226, 232, 240, 0.65)';
    const fill = didHit ? 'rgba(253, 224, 71, 0.20)' : 'rgba(226, 232, 240, 0.08)';

    const el = document.createElement('div');
    el.style.cssText = `position:absolute;left:${wx * PPM}px;top:${wy * PPM}px;width:${rPx * 2}px;height:${rPx * 2}px;margin-left:${-rPx}px;margin-top:${-rPx}px;pointer-events:none;z-index:24;transform:rotate(${facingRad}rad);transition:opacity 0.16s ease-out;opacity:0.9;`;
    el.innerHTML = `<svg viewBox="0 0 ${rPx * 2} ${rPx * 2}" style="width:100%;height:100%"><path d="M${rPx},${rPx} L${x1.toFixed(1)},${y1.toFixed(1)} A${rPx - 3},${rPx - 3} 0 0,1 ${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linecap="round"/></svg>`;
    this.worldLayer.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = '0'; }));
    setTimeout(() => el.remove(), 210);
  }

  positionLineEl(el, ax, ay, bx, by) {
    const PPM = CONFIG.PIXELS_PER_METER, dx = (bx - ax) * PPM, dy = (by - ay) * PPM;
    el.style.width = `${Math.max(4, Math.hypot(dx, dy))}px`;
    el.style.transform = `translate3d(${ax * PPM}px, ${ay * PPM}px, 0) rotate(${Math.atan2(dy, dx)}rad)`;
  }

  createGrainCanvas() {
    const c = document.createElement('canvas'); c.width = 132; c.height = 132;
    const ctx = c.getContext('2d');
    const dots = [[14,18,2],[46,24,1.8],[88,16,2.2],[118,44,1.6],[28,62,2.4],[74,56,1.8],[108,82,2.1],[18,104,1.9],[58,96,2.3],[94,116,1.7],[124,118,2]];
    for (const [x, y, r] of dots) { ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    for (const [x, y, r] of [[32,38,1.5],[68,14,1.4],[98,54,1.6],[42,114,1.5],[82,84,1.4]]) { ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    return c;
  }

  createLavaCanvas() {
    const c = document.createElement('canvas'); c.width = 160; c.height = 160;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(160, 160), d = img.data;
    const S = 160;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        // Периодический паттерн горячих ячеек лавы (бесшовный тайл)
        const a = Math.sin((x / S) * Math.PI * 2 * 3 + Math.cos((y / S) * Math.PI * 2 * 2) * 1.4);
        const b = Math.cos((y / S) * Math.PI * 2 * 3 - Math.sin((x / S) * Math.PI * 2 * 2) * 1.2);
        const c2 = Math.sin(((x + y) / S) * Math.PI * 2 * 5) * 0.35;
        const v = Math.max(0, Math.min(1, 0.52 + (a * b) * 0.42 + c2 * 0.25));
        let r, g, bCol;
        if (v > 0.78) {
          const t = (v - 0.78) / 0.22;
          r = 255; g = Math.round(205 + t * 48); bCol = Math.round(65 + t * 115);
        } else if (v > 0.45) {
          const t = (v - 0.45) / 0.33;
          r = Math.round(230 + t * 25); g = Math.round(92 + t * 113); bCol = Math.round(12 + t * 53);
        } else if (v > 0.20) {
          const t = (v - 0.20) / 0.25;
          r = Math.round(160 + t * 70); g = Math.round(28 + t * 64); bCol = Math.round(6 + t * 6);
        } else {
          r = 128; g = 22; bCol = 8;
        }
        const i = (y * S + x) * 4;
        d[i] = r; d[i + 1] = g; d[i + 2] = bCol; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  getPlayerLightRig(player) {
    const slots = player.inventory?.slots || {};
    const hObj = slots['head'], hDef = hObj && CATALOG[hObj.id];
    const hasHeadlamp = Boolean(hDef?.isHeadlamp && hObj.active && (hObj.chargeEu ?? 0) > 0.01);
    let hasFlashlight = false;
    for (const [sid, obj] of Object.entries(slots)) {
      if (obj && (sid.startsWith('belt-') || sid.startsWith('grid-')) && CATALOG[obj.id]?.isFlashlight && obj.active && (obj.chargeEu ?? 0) > 0.01) { hasFlashlight = true; break; }
    }
    return {
      hasHeadlamp, hasFlashlight,
      headlampRangeM: hDef?.rangeM || CONFIG.LIGHT?.HEADLAMP_RANGE_M || 13.5,
      headlampConeRad: ((hDef?.coneDeg || CONFIG.LIGHT?.HEADLAMP_CONE_DEG || 110) * Math.PI) / 180,
    };
  }

  hasActiveFlashlight(player) { const r = this.getPlayerLightRig(player); return r.hasFlashlight || r.hasHeadlamp; }

  buildPondSvg(n) {
    const R = n.radius + 0.3, pts = (n.polygon || []).map(v => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).join(' ');
    const shape = pts
      ? `<polygon points="${pts}" fill="rgba(0,0,0,0.001)" style="pointer-events:auto;cursor:pointer"/>`
      : `<ellipse cx="0" cy="0" rx="${n.radius}" ry="${n.radius * 0.85}" fill="rgba(0,0,0,0.001)" style="pointer-events:auto;cursor:pointer"/>`;
    return `<svg viewBox="${-R} ${-R} ${R * 2} ${R * 2}" style="width:100%;height:100%;overflow:visible">${shape}</svg>`;
  }

  renderTerrainCanvas(player, world, camX = null, camY = null) {
    const viewX = camX !== null ? camX : player.x;
    const viewY = camY !== null ? camY : player.y;
    const vw = this.viewport.clientWidth || window.innerWidth, vh = this.viewport.clientHeight || window.innerHeight;
    if (this.terrainCanvas.width !== vw || this.terrainCanvas.height !== vh) {
      this.terrainCanvas.width = vw; this.terrainCanvas.height = vh;
      this._grainPattern = null; this._terrCacheValid = false;
    }

    const PPM = CONFIG.PIXELS_PER_METER, halfW = vw / 2 / PPM, halfH = vh / 2 / PPM;
    const visPonds = world.ponds.filter(p => Math.abs(p.x - viewX) <= halfW + p.radius + 3 && Math.abs(p.y - viewY) <= halfH + p.radius + 3);
    const iceSig = visPonds.map(p => `${p.id}:${Math.round(p.iceThicknessCm || 0)}:${(p.iceHoles || []).length}`).join('|')
      + '#' + [...(world.seaPonds?.values() || [])].map(s => `${Math.round(s.iceThicknessCm || 0)}:${(s.iceHoles || []).length}`).join('|');

    const STEP = 12, MARGIN = 14, stepM = STEP / PPM;
    const worldLeft = viewX - halfW, worldTop = viewY - halfH;
    const sw = vw / STEP, sh = vh / STEP;
    const bw = Math.ceil(sw) + MARGIN * 2 + 2;
    const bh = Math.ceil(sh) + MARGIN * 2 + 2;
    const seed = CONFIG.WORLD_SEED || 1337;
    const targetOx = Math.floor(worldLeft / stepM) - MARGIN;
    const targetOy = Math.floor(worldTop / stepM) - MARGIN;

    const fullReset = !this._terrCacheValid
      || this._terrBufW !== bw || this._terrBufH !== bh
      || this._lastTerrW !== vw || this._lastTerrH !== vh
      || this._lastTerrIceSig !== iceSig
      || this._lastTerrSeed !== seed;

    const dx = targetOx - this._terrOx;
    const dy = targetOy - this._terrOy;
    const needShift = !fullReset && (Math.abs(dx) >= 2 || Math.abs(dy) >= 2);

    if (!fullReset && !needShift && Math.abs(viewX - this._lastTerrX) < 0.01 && Math.abs(viewY - this._lastTerrY) < 0.01) return;
    this._lastTerrX = viewX; this._lastTerrY = viewY;
    this._lastTerrW = vw; this._lastTerrH = vh;
    this._lastTerrIceSig = iceSig; this._lastTerrSeed = seed;
    const thinMax = CONFIG.WATER?.ICE_THIN_MAX_CM ?? 10;
    const seaPonds = world.seaPonds;

    if (fullReset || (needShift && (Math.abs(dx) >= bw || Math.abs(dy) >= bh))) {
      if (this.terrainBuf.width !== bw || this.terrainBuf.height !== bh) {
        this.terrainBuf.width = bw; this.terrainBuf.height = bh;
        this.terrainShiftBuf.width = bw; this.terrainShiftBuf.height = bh;
      }
      this._terrOx = targetOx; this._terrOy = targetOy;
      this._terrOriginX = targetOx * stepM; this._terrOriginY = targetOy * stepM;
      this._terrBufW = bw; this._terrBufH = bh;
      this.bakeTerrainRect(0, 0, bw, bh, world, seaPonds, thinMax, stepM);
      this._terrCacheValid = true;
    } else if (needShift) {
      // Мгновенный 1:1 сдвиг кэша и отрисовка только узких новых полос (в ~45-110× быстрее!)
      this.terrainShiftCtx.imageSmoothingEnabled = false;
      this.terrainBufCtx.imageSmoothingEnabled = false;
      this.terrainShiftCtx.drawImage(this.terrainBuf, 0, 0);
      this.terrainBufCtx.drawImage(this.terrainShiftBuf, -dx, -dy);
      this._terrOx = targetOx; this._terrOy = targetOy;
      this._terrOriginX = targetOx * stepM; this._terrOriginY = targetOy * stepM;

      if (dx > 0) this.bakeTerrainRect(bw - dx, 0, dx, bh, world, seaPonds, thinMax, stepM);
      else if (dx < 0) this.bakeTerrainRect(0, 0, -dx, bh, world, seaPonds, thinMax, stepM);
      const xStart = dx < 0 ? -dx : 0;
      const xSpan = bw - Math.abs(dx);
      if (xSpan > 0) {
        if (dy > 0) this.bakeTerrainRect(xStart, bh - dy, xSpan, dy, world, seaPonds, thinMax, stepM);
        else if (dy < 0) this.bakeTerrainRect(xStart, 0, xSpan, -dy, world, seaPonds, thinMax, stepM);
      }
    }

    const drawSx = (worldLeft - this._terrOriginX) / stepM;
    const drawSy = (worldTop - this._terrOriginY) / stepM;
    const ctx = this.terrainCtx;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrainBuf, drawSx, drawSy, sw, sh, 0, 0, vw, vh);

    // Мягкий тайлируемый рельеф травы/грунта (кэшированный паттерн)
    if (!this._grainPattern) this._grainPattern = ctx.createPattern(this.grainCanvas, 'repeat');
    const pat = this._grainPattern;
    if (pat) {
      const ox = ((-viewX * PPM) % 132 + 132) % 132, oy = ((-viewY * PPM) % 132 + 132) % 132;
      ctx.save(); ctx.translate(ox - 132, oy - 132); ctx.fillStyle = pat; ctx.fillRect(0, 0, vw + 264, vh + 264); ctx.restore();
    }

    // Гладкие озёра (Catmull-Rom) и лунки во льду
    ctx.translate(vw / 2 - viewX * PPM, vh / 2 - viewY * PPM);
    const wColors = {
      dirty: ['#0c4a6e', '#0369a1', '#38bdf8', '#968362'],
      salty: ['#082f49', '#0369a1', '#7dd3fc', '#c4b181'],
      toxic: ['#3b0764', '#6b21a8', '#c084fc', '#5c4e6b'],
      acid:  ['#365314', '#4d7c0f', '#a3e635', '#687344'],
      radioactive: ['#78350f', '#b45309', '#facc15', '#8f5926'],
    };

    for (const p of visPonds) {
      const poly = p.polygon; if (!poly || poly.length < 3) continue;
      const iceCm = p.iceThicknessCm || 0, isThick = iceCm > thinMax, isThin = iceCm >= 1 && !isThick;
      const [c0, c1, c2, bank] = isThick ? ['#e0f2fe', '#bae6fd', '#f0f9ff', '#cbd5e1'] : isThin ? ['#7dd3fc', '#38bdf8', '#bae6fd', '#93c5fd'] : (wColors[p.waterQuality] || wColors.dirty);

      ctx.beginPath();
      ctx.moveTo((p.x + poly[0].x) * PPM, (p.y + poly[0].y) * PPM);
      for (let i = 1; i < poly.length; i++) ctx.lineTo((p.x + poly[i].x) * PPM, (p.y + poly[i].y) * PPM);
      ctx.closePath();

      if (p.waterQuality === 'lava') {
        ctx.lineJoin = 'round';
        ctx.lineWidth = 16; ctx.strokeStyle = '#241b1a'; ctx.stroke();
        ctx.lineWidth = 9;  ctx.strokeStyle = '#624d43'; ctx.stroke();
        ctx.lineWidth = 3.5; ctx.strokeStyle = '#c2410c'; ctx.stroke();
        if (!this._lavaPattern) this._lavaPattern = ctx.createPattern(this.lavaCanvas, 'repeat');
        ctx.save();
        ctx.clip();
        if (this._lavaPattern) { ctx.fillStyle = this._lavaPattern; ctx.fillRect((p.x - p.radius - 2) * PPM, (p.y - p.radius - 2) * PPM, (p.radius + 2) * 2 * PPM, (p.radius + 2) * 2 * PPM); }
        const lg = ctx.createRadialGradient(p.x * PPM, p.y * PPM, p.radius * PPM * 0.15, p.x * PPM, p.y * PPM, p.radius * PPM);
        lg.addColorStop(0, 'rgba(254, 240, 138, 0.28)'); lg.addColorStop(0.75, 'rgba(249, 115, 22, 0.08)'); lg.addColorStop(1, 'rgba(127, 29, 29, 0.55)');
        ctx.fillStyle = lg; ctx.fill();
        ctx.restore();
      } else {
        ctx.lineWidth = 10; ctx.strokeStyle = bank; ctx.lineJoin = 'round'; ctx.stroke();
        const grad = ctx.createRadialGradient(p.x * PPM, p.y * PPM, p.radius * PPM * 0.12, p.x * PPM, p.y * PPM, p.radius * PPM);
        grad.addColorStop(0, c0); grad.addColorStop(0.65, c1); grad.addColorStop(1, c2);
        ctx.fillStyle = grad; ctx.fill();
      }

      for (const h of (p.iceHoles || [])) {
        ctx.beginPath(); ctx.arc(h.x * PPM, h.y * PPM, 0.34 * PPM, 0, Math.PI * 2);
        ctx.fillStyle = '#0c4a6e'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#e0f2fe'; ctx.stroke();
      }
    }

    for (const sp of (world.seaPonds?.values() || [])) {
      for (const h of (sp.iceHoles || [])) {
        ctx.beginPath(); ctx.arc(h.x * PPM, h.y * PPM, 0.36 * PPM, 0, Math.PI * 2);
        ctx.fillStyle = '#0c4a6e'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#e0f2fe'; ctx.stroke();
      }
    }
    this.drawMountainRanges(ctx, { x: viewX, y: viewY }, halfW, halfH, world, PPM);
    ctx.restore();
  }

  bakeTerrainRect(x0, y0, w, h, world, seaPonds, thinMax, stepM) {
    if (w <= 0 || h <= 0) return;
    const img = this.terrainBufCtx.createImageData(w, h), d = img.data;
    const ss = (e0, e1, v) => { const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

    for (let ly = 0; ly < h; ly++) {
      const wy = this._terrOriginY + (y0 + ly + 0.5) * stepM;
      for (let lx = 0; lx < w; lx++) {
        const wx = this._terrOriginX + (x0 + lx + 0.5) * stepM;
        const bl = world.getBiomeBlendAt(wx, wy, false);
        let [r, g, b] = bl.rgb;

        const seaEd = bl.seaEdgeDistM || 0;
        if (!bl.isBarrier && seaEd > 13.6) {
          const seaProxy = bl.seaUid ? seaPonds?.get(bl.seaUid) : null;
          const iceCm = seaProxy?.iceThicknessCm || 0;
          const evalSeaPx = (ed) => {
            const sd = ed - 16.0;
            const wet = ss(-2.4, 0.0, sd);
            const sr = r * (1 - wet * 0.22), sg = g * (1 - wet * 0.22), sb = b * (1 - wet * 0.22);
            const wt = ss(-0.42, 0.52, sd);
            if (wt <= 0.001) return [sr, sg, sb];
            let wr, wg, wb;
            if (iceCm > thinMax) { wr = 212; wg = 236; wb = 248; }
            else if (iceCm >= 1) { wr = 98; wg = 188; wb = 232; }
            else {
              const df = Math.min(1, Math.max(0, sd) / 18);
              wr = 46 * (1 - df) + 10 * df; wg = 166 * (1 - df) + 64 * df; wb = 216 * (1 - df) + 114 * df;
              const fm = Math.exp(-Math.pow((sd - 0.35) / 0.72, 2)) * 0.62;
              wr += (232 - wr) * fm; wg += (248 - wg) * fm; wb += (255 - wb) * fm;
            }
            return [sr + (wr - sr) * wt, sg + (wg - sg) * wt, sb + (wb - sb) * wt];
          };
          if (Math.abs(seaEd - 16.0) < 2.4) {
            const q = stepM * 0.25;
            const c1 = evalSeaPx(world.getSeaDepthAt(wx - q, wy - q).edgeDistM);
            const c2 = evalSeaPx(world.getSeaDepthAt(wx + q, wy - q).edgeDistM);
            const c3 = evalSeaPx(world.getSeaDepthAt(wx - q, wy + q).edgeDistM);
            const c4 = evalSeaPx(world.getSeaDepthAt(wx + q, wy + q).edgeDistM);
            r = Math.round((c1[0] + c2[0] + c3[0] + c4[0]) * 0.25);
            g = Math.round((c1[1] + c2[1] + c3[1] + c4[1]) * 0.25);
            b = Math.round((c1[2] + c2[2] + c3[2] + c4[2]) * 0.25);
          } else {
            const c = evalSeaPx(seaEd);
            r = Math.round(c[0]); g = Math.round(c[1]); b = Math.round(c[2]);
          }
        } else if (bl.isBarrier) {
          const h0 = 1 - Math.abs(perlin2D(wx * 0.14, wy * 0.14, 307) * 2 - 1);
          const h1 = (1 - Math.abs(perlin2D(wx * 0.34, wy * 0.34, 419) * 2 - 1)) * 0.5;
          const hC = h0 + h1;
          const hL = (1 - Math.abs(perlin2D((wx - 0.45) * 0.14, (wy - 0.45) * 0.14, 307) * 2 - 1))
                   + (1 - Math.abs(perlin2D((wx - 0.45) * 0.34, (wy - 0.45) * 0.34, 419) * 2 - 1)) * 0.5;
          const slope = Math.max(-1, Math.min(1, (hC - hL) * 4.5));
          const bf = bl.barrierFrac !== undefined ? bl.barrierFrac : 1;
          if (bl.latY < 0) {
            const snow = Math.max(0, Math.min(1, (hC - 0.88) * 3.2)) * bf;
            const tr = (54 + slope * 38 + hC * 16) * (1 - snow) + 236 * snow;
            const tg = (66 + slope * 42 + hC * 18) * (1 - snow) + 244 * snow;
            const tb = (82 + slope * 46 + hC * 22) * (1 - snow) + 252 * snow;
            r = Math.round(r * (1 - bf) + tr * bf); g = Math.round(g * (1 - bf) + tg * bf); b = Math.round(b * (1 - bf) + tb * bf);
          } else {
            const dust = Math.max(0, Math.min(1, (hC - 0.92) * 2.8)) * bf;
            const tr = (96 + slope * 50 + hC * 24) * (1 - dust) + 196 * dust;
            const tg = (62 + slope * 34 + hC * 16) * (1 - dust) + 138 * dust;
            const tb = (50 + slope * 26 + hC * 12) * (1 - dust) + 98 * dust;
            r = Math.round(r * (1 - bf) + tr * bf); g = Math.round(g * (1 - bf) + tg * bf); b = Math.round(b * (1 - bf) + tb * bf);
          }
        } else {
          const n = (perlin2D(wx * 0.14, wy * 0.14, 521) - 0.5) * 16;
          r = Math.max(0, Math.min(255, r + n)); g = Math.max(0, Math.min(255, g + n)); b = Math.max(0, Math.min(255, b + n));
        }

        const idx = (ly * w + lx) * 4;
        d[idx] = r; d[idx + 1] = g; d[idx + 2] = b; d[idx + 3] = 255;
      }
    }
    this.terrainBufCtx.putImageData(img, x0, y0);
  }

  drawMountainRanges(ctx, player, halfW, halfH, world, PPM) {
    const wTop = player.y - halfH - 5, wBot = player.y + halfH + 5;
    if (wTop > -1640 && wBot < 1140) return;

    const hash = (ix, iy, salt) => {
      let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(salt, 1274126177)) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };

    const CELL = 2.6;
    const minGx = Math.floor((player.x - halfW - 5) / CELL) - 1;
    const maxGx = Math.ceil((player.x + halfW + 5) / CELL) + 1;
    const minGy = Math.floor(wTop / CELL) - 1;
    const maxGy = Math.ceil(wBot / CELL) + 1;

    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const px = (gx + 0.15 + hash(gx, gy, 11) * 0.70) * CELL;
        const py = (gy + 0.15 + hash(gx, gy, 23) * 0.70) * CELL;
        const inCore = world.isMountainBarrierAt(px, py, 0.2);
        const nearEdge = !inCore && world.isMountainBarrierAt(px, py, -1.6);
        if (!inCore && !nearEdge) continue;

        const r1 = hash(gx, gy, 37), r2 = hash(gx, gy, 53), r3 = hash(gx, gy, 71);
        const isNorth = py < 0;
        const cx = px * PPM, cy = py * PPM;

        if (nearEdge) {
          // Предгорные валуны и осыпь вдоль границы
          const br = (0.35 + r1 * 0.42) * PPM;
          ctx.fillStyle = isNorth ? '#475569' : '#6f4839';
          ctx.strokeStyle = isNorth ? '#1e293b' : '#3a221a';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(cx, cy, br * 1.25, br * 0.85, (r2 - 0.5) * 0.8, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
          ctx.fillStyle = isNorth ? 'rgba(226,232,240,0.45)' : 'rgba(216,157,114,0.35)';
          ctx.beginPath();
          ctx.ellipse(cx - br * 0.25, cy - br * 0.2, br * 0.55, br * 0.32, (r2 - 0.5) * 0.8, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        // Полноразмерный горный пик с двумя освещёнными гранями и снежной шапкой / каньоном
        const bw = (1.65 + r1 * 0.95) * PPM;
        const ph = (1.95 + r2 * 1.55) * PPM;
        const tipX = cx + (r3 - 0.5) * 0.42 * bw;
        const tipY = cy - ph * 0.72;
        const baseY = cy + ph * 0.28;
        const lx = cx - bw, rx = cx + bw;
        const midX = cx + (r3 - 0.5) * 0.18 * bw;

        // Контактная тень под горой
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.ellipse(cx + bw * 0.12, baseY + 3, bw * 1.02, ph * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();

        // Левый освещённый склон
        ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(lx, baseY); ctx.lineTo(midX, baseY + ph * 0.08); ctx.closePath();
        ctx.fillStyle = isNorth ? '#64748b' : '#b06f4f'; ctx.fill();

        // Правый затенённый склон
        ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(midX, baseY + ph * 0.08); ctx.lineTo(rx, baseY); ctx.closePath();
        ctx.fillStyle = isNorth ? '#1e293b' : '#3d2219'; ctx.fill();

        // Снежная шапка (север) / светлая терракотовая вершина (юг)
        const capF = 0.42 + r1 * 0.12;
        const cLx = tipX + (lx - tipX) * capF, cLy = tipY + (baseY - tipY) * capF;
        const cRx = tipX + (rx - tipX) * capF, cRy = tipY + (baseY - tipY) * capF;
        const cMx = tipX + (midX - tipX) * (capF + 0.06), cMy = tipY + (baseY + ph * 0.08 - tipY) * (capF + 0.06);
        ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(cLx, cLy); ctx.lineTo(cMx, cMy); ctx.closePath();
        ctx.fillStyle = isNorth ? '#f1f5f9' : '#d89b70'; ctx.fill();
        ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(cMx, cMy); ctx.lineTo(cRx, cRy); ctx.closePath();
        ctx.fillStyle = isNorth ? '#cbd5e1' : '#7c4936'; ctx.fill();

        // Чёткий силуэтный контур
        ctx.beginPath(); ctx.moveTo(lx, baseY); ctx.lineTo(tipX, tipY); ctx.lineTo(rx, baseY);
        ctx.strokeStyle = isNorth ? 'rgba(15, 23, 42, 0.55)' : 'rgba(35, 16, 10, 0.58)';
        ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.stroke();
      }
    }
  }

  renderLightCanvas({ player, camX = null, camY = null, world = null, structures, skyLightLevel, lightLevel, mountedVehicle }) {
    const viewX = camX !== null ? camX : player.x, viewY = camY !== null ? camY : player.y;
    const vw = this.viewport.clientWidth || window.innerWidth, vh = this.viewport.clientHeight || window.innerHeight;
    if (this.lightCanvas.width !== vw || this.lightCanvas.height !== vh) { this.lightCanvas.width = vw; this.lightCanvas.height = vh; }

    const ctx = this.lightCtx;
    const sky = typeof skyLightLevel === 'number' ? skyLightLevel : lightLevel;
    const darkAlpha = Math.max(0, Math.min(0.86, (1 - sky) * 0.88));
    ctx.clearRect(0, 0, vw, vh);
    if (darkAlpha < 0.015) return;

    const PPM = CONFIG.PIXELS_PER_METER, cx0 = vw / 2, cy0 = vh / 2;
    const toSx = (wx) => cx0 + (wx - viewX) * PPM, toSy = (wy) => cy0 + (wy - viewY) * PPM;
    const tints = [];

    ctx.fillStyle = `rgba(4, 9, 24, ${darkAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, vw, vh);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';

    const cutCircle = (wx, wy, radM, strength = 0.9, tint = null) => {
      const sx = toSx(wx), sy = toSy(wy), r = radM * PPM;
      if (sx + r < 0 || sx - r > vw || sy + r < 0 || sy - r > vh) return;
      const g = ctx.createRadialGradient(sx, sy, r * 0.08, sx, sy, r);
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(0.55, `rgba(0,0,0,${(strength * 0.62).toFixed(2)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      if (tint) tints.push({ type: 'circle', sx, sy, r, tint });
    };

    const cutCone = (wx, wy, ang, rangeM, coneRad, strength = 0.92, tint = null) => {
      const sx = toSx(wx), sy = toSy(wy), r = rangeM * PPM, half = coneRad / 2;
      for (const [aMul, sMul] of [[1.14, 0.42], [1.0, 1.0]]) {
        const g = ctx.createRadialGradient(sx, sy, 6, sx, sy, r);
        g.addColorStop(0, `rgba(0,0,0,${(strength * sMul).toFixed(2)})`);
        g.addColorStop(0.7, `rgba(0,0,0,${(strength * sMul * 0.65).toFixed(2)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, r, ang - half * aMul, ang + half * aMul); ctx.closePath(); ctx.fill();
      }
      if (tint) tints.push({ type: 'cone', sx, sy, r, ang, half, tint });
    };

    const flicker = 1 + Math.sin(performance.now() * 0.011) * 0.03;
    if (world) {
      const hvW = vw / 2 / PPM + 8, hvH = vh / 2 / PPM + 8;
      for (const p of world.ponds) {
        if (p.waterQuality === 'lava' && Math.abs(p.x - player.x) <= hvW + p.radius && Math.abs(p.y - player.y) <= hvH + p.radius) {
          cutCircle(p.x, p.y, (p.radius + 7.5) * flicker, 0.90, 'rgba(255, 110, 25, 0.20)');
        }
      }
      for (const n of world.getVisibleNodes(player.x, player.y, hvW, hvH)) {
        if (n.kind === 'magma_rift') cutCircle(n.x, n.y, 4.2 * (n.scale || 1) * flicker, 0.78, 'rgba(255, 115, 30, 0.16)');
      }
    }
    for (const s of structures.structures) {
      if (!s.built) continue;
      if ((s.kind === 'campfire' || s.kind === 'furnace') && s.lit && s.fuelKg > 0) {
        const rad = (s.kind === 'campfire' ? CONFIG.CAMPFIRE.LIGHT_RADIUS_M : 6.5) * flicker;
        cutCircle(s.x, s.y, rad, 0.88, 'rgba(255, 165, 65, 0.14)');
      } else if (s.kind === 'electric_lamp' && s.lampOn && s.powered) {
        cutCircle(s.x, s.y, CONFIG.ENERGY.LAMP_LIGHT_RADIUS_M || 10.5, 0.94, 'rgba(254, 243, 180, 0.11)');
      } else if (s.kind === 'uv_lamp' && s.lampOn && s.powered) {
        cutCircle(s.x, s.y, (CONFIG.ENERGY.UV_LAMP_LIGHT_RADIUS_M || 5.5) + 1.2, 0.96, 'rgba(192, 132, 252, 0.16)');
      } else if ((s.kind === 'dome' || s.kind === 'composite_dome') && s.powered && s.lightOn) {
        cutCircle(s.x, s.y, s.radius + 1.4, 0.94, 'rgba(224, 242, 254, 0.09)');
      } else if (s.kind === 'survival_pod' && (s.powered || (s.podEnergyEu || 0) > 10)) {
        cutCircle(s.x, s.y, 2.8, 0.86, 'rgba(186, 230, 253, 0.10)');
      }
    }

    for (const t of (structures.tunnels || [])) {
      if (!t.built || !t.lightOn) continue;
      const dA = structures.findById(t.fromDomeId), dB = structures.findById(t.toDomeId);
      if (!(dA?.powered || dB?.powered)) continue;
      ctx.strokeStyle = 'rgba(0,0,0,0.88)'; ctx.lineWidth = (t.widthM + 1.4) * PPM; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(toSx(t.ax), toSy(t.ay)); ctx.lineTo(toSx(t.bx), toSy(t.by)); ctx.stroke();
    }

    if (!player.isHidingInTent) {
      cutCircle(player.x, player.y, 1.8, 0.30);
      const rig = this.getPlayerLightRig(player);
      if (rig.hasHeadlamp) {
        cutCone(player.x, player.y, player.facingRad, rig.headlampRangeM, rig.headlampConeRad, 0.95, 'rgba(254, 249, 195, 0.12)');
        cutCircle(player.x, player.y, 2.5, 0.72);
      } else if (rig.hasFlashlight) {
        cutCone(player.x, player.y, player.facingRad, CONFIG.LIGHT?.FLASHLIGHT_RADIUS_M || 8.5, (68 * Math.PI) / 180, 0.88, 'rgba(254, 249, 195, 0.10)');
        cutCircle(player.x, player.y, 2.0, 0.65);
      }
      if (mountedVehicle) cutCone(player.x, player.y, player.facingRad, 11.5, (75 * Math.PI) / 180, 0.86, 'rgba(254, 249, 195, 0.10)');
    }
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    for (const t of tints) {
      const g = ctx.createRadialGradient(t.sx, t.sy, 4, t.sx, t.sy, t.r);
      g.addColorStop(0, t.tint); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      if (t.type === 'cone') { ctx.moveTo(t.sx, t.sy); ctx.arc(t.sx, t.sy, t.r, t.ang - t.half, t.ang + t.half); ctx.closePath(); }
      else ctx.arc(t.sx, t.sy, t.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  updateModeBanner({ player, structures, powerGrid, isModalOpen, placingKind, placingOptions, plantingSprout, cableMode, logisticsMode, tunnelMode, dismantleMode, areaSelectMode }) {
    if (isModalOpen) { this.modeBannerEl.classList.add('hidden'); return; }
    let sig = '', html = '', tone = '';

    if (areaSelectMode?.active) {
      sig = 'area_select'; tone = 'banner-build';
      html = `<div class="mode-banner-title">Выделение территории (X)</div><div class="mode-banner-hint">Зажмите ЛКМ и растяните прямоугольную область • ПКМ / Esc — отмена</div>`;
    } else if (placingKind === 'dome' || placingKind === 'composite_dome') {
      const stats = getDomeAreaStats(placingOptions?.radius ?? CONFIG.DOME.DEFAULT_RADIUS_M, placingKind), inv = player.inventory;
      const reqParts = stats.steps.map(s => { const c = CATALOG[s.id], h = inv.getTotalAmount(s.id, true), d = c.unit === 'шт' || c.unit === 'м'; return `<span class="${h + 0.0001 >= s.amount ? 'req-ok' : 'req-miss'}">${c.name}: ${d ? Math.floor(h) : fmtKg(h)}/${s.amount} ${c.unit}</span>`; });
      sig = `dome|${stats.radius}|${reqParts.join(',')}`; tone = 'banner-build';
      html = `<div class="mode-banner-title">Купольная база — R = <b>${stats.radius.toFixed(1)} м</b> (${stats.area} м² • ~${stats.buildMinutes} мин)</div><div class="mode-banner-reqs">${reqParts.join(' • ')}</div><div class="mode-banner-hint">Колёсико — размер (3.0–8.0 м) • ЛКМ — поставить • ПКМ/Esc — отмена</div>`;
    } else if (placingKind) {
      const def = STRUCTURE_DEFS[placingKind], rot = placingOptions?.rotationDeg || 0;
      sig = `place|${placingKind}|${rot}`; tone = 'banner-build';
      html = `<div class="mode-banner-title">${def.isPortable ? 'Разложить' : 'Строительство'}: ${def.name}</div><div class="mode-banner-hint">${def.rotatable ? `Колёсико / R — поворот 45° (${rot}°) • ` : ''}ЛКМ — разместить • ПКМ/Esc — отмена</div>`;
    } else if (dismantleMode) {
      sig = 'dismantle'; tone = 'banner-dismantle';
      html = `<div class="mode-banner-title">Режим разборки</div><div class="mode-banner-hint">ЛКМ по структуре, розетке, тоннелю, кабелю, конвейеру или трубе (~80% возврат) • ПКМ/Esc — выход</div>`;
    } else if (cableMode?.active) {
      const ep = cableMode.fromId ? powerGrid.resolveEndpoint(cableMode.fromId, structures) : null;
      sig = `cable|${cableMode.fromId || 'none'}`; tone = 'banner-cable';
      html = `<div class="mode-banner-title">${ep ? `Кабель от «${ep.name}»` : 'Прокладка кабеля (EU)'}</div><div class="mode-banner-hint">${ep ? 'ЛКМ по второй точке подключения' : 'ЛКМ по энергоструктуре, терминалу или розетке'} • ПКМ/Esc — отмена</div>`;
    } else if (logisticsMode?.active) {
      const st = logisticsMode.fromId ? structures.findById(logisticsMode.fromId) : null, lbl = logisticsMode.kind === 'conveyor' ? 'Конвейера' : 'Трубы';
      sig = `log|${logisticsMode.kind}|${logisticsMode.fromId || 'none'}`; tone = 'banner-cable';
      html = `<div class="mode-banner-title">${st ? `Прокладка ${lbl} от «${st.name}»` : `Прокладка ${lbl}`}</div><div class="mode-banner-hint">${st ? 'ЛКМ по структуре-приёмнику' : 'ЛКМ по структуре-источнику'} • ПКМ/Esc — отмена</div>`;
    } else if (tunnelMode?.active) {
      const dA = tunnelMode.fromDomeId ? structures.findById(tunnelMode.fromDomeId) : null;
      sig = `tun|${tunnelMode.fromDomeId || 'none'}`; tone = 'banner-build';
      html = `<div class="mode-banner-title">Герметичный тоннель от «${dA?.name || 'Купола'}»</div><div class="mode-banner-hint">ЛКМ по второму куполу (≤ 18 м) • ПКМ/Esc — отмена</div>`;
    } else if (plantingSprout) {
      sig = `plant|${plantingSprout.speciesKey}`; tone = 'banner-plant';
      html = `<div class="mode-banner-title">Посадка: ${plantingSprout.label}</div><div class="mode-banner-hint">ЛКМ по свободной земле — посадить • ПКМ/Esc — отмена</div>`;
    }

    if (!html) { this.modeBannerEl.classList.add('hidden'); this.lastBannerSig = ''; return; }
    this.modeBannerEl.className = `mode-banner ${tone}`;
    if (sig !== this.lastBannerSig) { this.lastBannerSig = sig; this.modeBannerEl.innerHTML = html; }
  }

  updatePlayerVisual(player, plPxX, plPxY, mountedVehicle) {
    const cosFace = Math.cos(player.facingRad);
    if (cosFace < -0.06) this.playerFacingLeft = true; else if (cosFace > 0.06) this.playerFacingLeft = false;
    const PPM = CONFIG.PIXELS_PER_METER;
    const lt = player.lungeTimer || 0;
    const lEase = lt > 0 ? Math.sin(Math.min(1, lt / 0.20) * Math.PI) : 0;
    const drawX = plPxX + (player.lungeX || 0) * lEase * PPM;
    const drawY = plPxY + (player.lungeY || 0) * lEase * PPM;

    this.playerEl.style.transform = `translate3d(${drawX}px, ${drawY}px, 0) translate(-50%, -62%)`;
    this.playerEl.style.opacity = mountedVehicle ? '0' : '';
    this.playerEl.classList.toggle('player-burning', player.burningTimer > 0);
    this.playerEl.classList.toggle('player-in-tent', player.isHidingInTent || player.isSleepingInTent);
    this.playerEl.classList.toggle('entity-hit-flash', (player.hitFlashTimer || 0) > 0);

    const wrap = this.playerEl.firstElementChild;
    wrap.style.transform = this.playerFacingLeft ? 'scaleX(-1)' : 'scaleX(1)';

    const slots = player.inventory?.slots || {}, handId = player.getActiveBeltSlotInfo()?.item?.id || null, flOn = this.hasActiveFlashlight(player);
    const sig = `${slots['backpack']?.id || ''}|${slots['outerwear']?.id || ''}|${slots['armor']?.id || ''}|${slots['respirator']?.id || ''}|${slots['head']?.id || ''}|${handId || ''}|${flOn ? 1 : 0}`;
    if (sig !== this.lastPlayerSpriteSig) { this.lastPlayerSpriteSig = sig; wrap.innerHTML = buildPlayerSpriteSvg(slots, handId, flOn); }

    if (flOn && !player.isHidingInTent) {
      this.flashlightEl.classList.remove('hidden');
      this.flashlightEl.style.transform = `translate3d(${camPxX}px, ${camPxY}px, 0) rotate(${player.facingRad}rad)`;
    } else this.flashlightEl.classList.add('hidden');
  }

  getMirrorFlip(poolKey, curX) {
    const prevX = this.entityLastX.get(poolKey);
    if (prevX === undefined) {
      this.entityLastX.set(poolKey, curX);
    } else if (curX - prevX < -0.04) {
      this.entityFacingLeft.set(poolKey, true);
      this.entityLastX.set(poolKey, curX);
    } else if (curX - prevX > 0.04) {
      this.entityFacingLeft.set(poolKey, false);
      this.entityLastX.set(poolKey, curX);
    }
    return this.entityFacingLeft.get(poolKey) ? -1 : 1;
  }

  render({
    player, world, entities, structures, powerGrid, logistics = null, lightLevel, skyLightLevel = null, ambientTemp,
    isModalOpen, placingKind, placingOptions, plantingSprout, cableMode, logisticsMode = null, tunnelMode = null,
    dismantleMode = false, areaSelectMode = null, mountedVehicle = null, selectedEntityRef = null, mouseScreen, realDt = 0.016,
  }) {
    const PPM = CONFIG.PIXELS_PER_METER;
    if (this.camX === null || this.camY === null || Math.hypot(player.x - this.camX, player.y - this.camY) > 12) {
      this.camX = player.x; this.camY = player.y;
    } else {
      const lagK = 1 - Math.exp(-(CONFIG.MOVEMENT?.CAMERA_LAG_RATE ?? 6.2) * Math.min(0.05, Math.max(0.001, realDt)));
      this.camX += (player.x - this.camX) * lagK;
      this.camY += (player.y - this.camY) * lagK;
    }
    const camX = this.camX, camY = this.camY;
    const camPxX = camX * PPM, camPxY = camY * PPM;
    this.worldLayer.style.transform = `translate3d(${-camPxX}px, ${-camPxY}px, 0)`;
    this.viewport.classList.toggle('dismantle-mode', Boolean(dismantleMode && !isModalOpen));

    this.renderTerrainCanvas(player, world, camX, camY);
    this.renderLightCanvas({ player, camX, camY, world, structures, skyLightLevel, lightLevel, mountedVehicle });

    this.updatePlayerVisual(player, player.x * PPM, player.y * PPM, mountedVehicle);
    this.updateModeBanner({ player, structures, powerGrid, isModalOpen, placingKind, placingOptions, plantingSprout, cableMode, logisticsMode, tunnelMode, dismantleMode, areaSelectMode });

    if (areaSelectMode?.rect) {
      const r = areaSelectMode.rect;
      const x0 = Math.min(r.x1, r.x2), y0 = Math.min(r.y1, r.y2);
      const wM = Math.abs(r.x2 - r.x1), hM = Math.abs(r.y2 - r.y1);
      this.areaSelectEl.classList.remove('hidden');
      this.areaSelectEl.style.transform = `translate3d(${x0 * PPM}px, ${y0 * PPM}px, 0)`;
      this.areaSelectEl.style.width = `${Math.max(4, wM * PPM)}px`;
      this.areaSelectEl.style.height = `${Math.max(4, hM * PPM)}px`;
      this.areaSelectEl.firstElementChild.textContent = `${wM.toFixed(1)} × ${hM.toFixed(1)} м`;
    } else {
      this.areaSelectEl.classList.add('hidden');
    }

    if ((placingKind || plantingSprout) && !isModalOpen && mouseScreen) {
      const pos = this.screenToWorld(mouseScreen.x, mouseScreen.y, player);
      if (placingKind) {
        const def = STRUCTURE_DEFS[placingKind];
        const isPlDome = placingKind === 'dome' || placingKind === 'composite_dome';
        const rad = isPlDome ? getDomeAreaStats(placingOptions?.radius ?? CONFIG.DOME.DEFAULT_RADIUS_M, placingKind).radius : def.radius;
        const valid = structures.canPlaceAt(placingKind, pos.x, pos.y, world, rad), sizePx = rad * 2 * PPM;
        const autoShore = def.requiresShore ? structures.computeShorePlacement(pos.x, pos.y, world) : null;
        const rotDeg = autoShore ? autoShore.rotationDeg : (def.rotatable ? (placingOptions?.rotationDeg || 0) : 0);
        this.placeGhostEl.classList.remove('hidden'); this.placeGhostEl.classList.toggle('invalid', !valid);
        this.placeGhostEl.style.borderRadius = (isPlDome || placingKind === 'wood_canopy') ? '50%' : '10px';
        this.placeGhostEl.style.width = `${sizePx}px`; this.placeGhostEl.style.height = `${sizePx}px`;
        this.placeGhostEl.style.transform = `translate3d(${pos.x * PPM}px, ${pos.y * PPM}px, 0) translate(-50%, -50%) rotate(${rotDeg}deg)`;
        if (this.placeGhostEl.dataset.kind !== placingKind) { this.placeGhostEl.dataset.kind = placingKind; this.placeGhostEl.innerHTML = getIcon(def.iconKey); }
      } else {
        const fx = structures.getEnvironmentEffectsAt(pos.x, pos.y, ambientTemp), locT = (fx.overrideTemp ?? ambientTemp) + fx.tempBonus;
        const chk = world.canPlantAt(pos.x, pos.y, locT, structures, plantingSprout.speciesKey), sz = 1.1 * PPM;
        this.placeGhostEl.classList.remove('hidden'); this.placeGhostEl.classList.toggle('invalid', !chk.ok);
        this.placeGhostEl.style.borderRadius = '50%'; this.placeGhostEl.style.width = `${sz}px`; this.placeGhostEl.style.height = `${sz}px`;
        this.placeGhostEl.style.transform = `translate3d(${pos.x * PPM}px, ${pos.y * PPM}px, 0) translate(-50%, -50%)`;
        const gk = `sprout:${plantingSprout.iconKey || 'bush_sprout'}`;
        if (this.placeGhostEl.dataset.kind !== gk) { this.placeGhostEl.dataset.kind = gk; this.placeGhostEl.innerHTML = getIcon(plantingSprout.iconKey || 'bush_sprout'); }
      }
    } else this.placeGhostEl.classList.add('hidden');

    const prevFrom = (cableMode?.active && cableMode.fromId) ? powerGrid.resolveEndpoint(cableMode.fromId, structures)
      : (logisticsMode?.active && logisticsMode.fromId) ? structures.findById(logisticsMode.fromId)
      : (tunnelMode?.active && tunnelMode.fromDomeId) ? structures.findById(tunnelMode.fromDomeId) : null;
    if (prevFrom && !isModalOpen && mouseScreen) {
      const pos = this.screenToWorld(mouseScreen.x, mouseScreen.y, player);
      this.cablePreviewEl.classList.remove('hidden');
      this.positionLineEl(this.cablePreviewEl, prevFrom.x, prevFrom.y, pos.x, pos.y);
      this.cablePreviewEl.firstChild.textContent = `${Math.max(1, Math.ceil(Math.hypot(pos.x - prevFrom.x, pos.y - prevFrom.y)))} м`;
    } else this.cablePreviewEl.classList.add('hidden');

    const aimCfg = !isModalOpen && !placingKind && !plantingSprout && !cableMode?.active && !logisticsMode?.active && !tunnelMode?.active && !dismantleMode && !areaSelectMode?.active && !mountedVehicle ? player.getRangedAimConfig() : null;
    if (aimCfg && mouseScreen) {
      const target = this.screenToWorld(mouseScreen.x, mouseScreen.y, player), dx = target.x - player.x, dy = target.y - player.y;
      const rawD = Math.hypot(dx, dy), clD = Math.min(rawD, aimCfg.maxM), ratio = rawD > 0.001 ? clD / rawD : 0;
      const rect = this.viewport.getBoundingClientRect(), spPx = (aimCfg.spreadBase + clD * aimCfg.spreadPerM) * PPM * 2;
      this.aimCircle.classList.remove('hidden');
      this.aimCircle.style.left = `${rect.left + rect.width / 2 + (player.x + dx * ratio - camX) * PPM}px`;
      this.aimCircle.style.top = `${rect.top + rect.height / 2 + (player.y + dy * ratio - camY) * PPM}px`;
      this.aimCircle.style.width = `${spPx}px`; this.aimCircle.style.height = `${spPx}px`;
    } else this.aimCircle.classList.add('hidden');

    const half = this.getViewHalfMeters(), seenKeys = new Set();
    const syncEl = (poolKey, x, y, createFn, updateFn, customTransform = false) => {
      seenKeys.add(poolKey);
      let el = this.domPool.get(poolKey);
      if (!el) { el = createFn(); this.domPool.set(poolKey, el); this.worldLayer.appendChild(el); }
      if (!customTransform) el.style.transform = `translate3d(${x * PPM}px, ${y * PPM}px, 0) translate(-50%, -50%)`;
      if (updateFn) updateFn(el);
    };

    // Ресурсные узлы
    for (const n of world.getVisibleNodes(player.x, player.y, half.w, half.h)) {
      const key = `node:${n.id}`;
      if (n.kind === 'magma_rift') {
        syncEl(key, n.x, n.y, () => {
          const el = document.createElement('div'); el.dataset.entityType = 'node'; el.dataset.entityId = n.id;
          el.className = 'entity node-entity node-magma_rift';
          const sz = Math.round(78 * (n.scale || 1));
          el.style.width = `${sz}px`; el.style.height = `${sz}px`;
          el.innerHTML = `<div style="width:100%;height:100%;transform:rotate(${n.rotationDeg || 0}deg)">${getIcon('magma_rift')}</div>`;
          return el;
        });
        continue;
      }
      if (n.kind === 'pond') {
        const cm = n.iceThicknessCm || 0, tier = cm > (CONFIG.WATER?.ICE_THIN_MAX_CM ?? 10) ? 'thick' : cm >= 1 ? 'thin' : 'open';
        const pSig = `${tier}:${(n.iceHoles || []).length}`;
        syncEl(key, n.x, n.y, () => {
          const el = document.createElement('div'); el.dataset.entityType = 'node'; el.dataset.entityId = n.id; el.className = 'entity node-entity node-pond';
          const px = (n.radius + 0.25) * 2 * PPM; el.style.width = `${px}px`; el.style.height = `${px}px`; return el;
        }, (el) => { if (el.dataset.pondSig !== pSig) { el.dataset.pondSig = pSig; el.innerHTML = this.buildPondSvg(n); } });
        continue;
      }
      if (n.kind === 'thick_tree') {
        syncEl(key, n.x, n.y, () => {
          const el = document.createElement('div'); el.className = 'entity node-thick_tree';
          const px = (n.canopyRadius || 1.0) * 2 * PPM; el.style.width = `${px}px`; el.style.height = `${px}px`;
          el.innerHTML = `<div class="tree-trunk" data-entity-type="node" data-entity-id="${n.id}" title="Большое дерево"></div><div class="tree-canopy">${getIcon(n.iconKey || 'thick_tree')}</div>`; return el;
        }, (el) => {
          el.classList.toggle('under-player', Math.hypot(player.x - n.x, player.y - n.y) <= (n.canopyRadius || 1.0));
          const ts = n.treeState || 'alive';
          if (el.dataset.treeState !== ts) { el.dataset.treeState = ts; el.querySelector('.tree-canopy').innerHTML = getIcon(n.iconKey || 'thick_tree'); }
        });
        continue;
      }
      syncEl(key, n.x, n.y, () => {
        const el = document.createElement('div'); el.dataset.entityType = 'node'; el.dataset.entityId = n.id;
        el.className = `entity node-entity node-${n.kind}${n.kind === 'vein' ? ` vein-${n.sub}` : ''}`;
        if (n.iconKey) el.innerHTML = getIcon(n.iconKey); return el;
      }, (el) => {
        if (n.kind === 'bush') {
          const isSp = n.isPlanted && n.stage === 'sprout';
          el.classList.toggle('node-sprout', Boolean(isSp)); el.classList.toggle('empty', !isSp && n.harvested);
          el.style.boxShadow = n.fertilized ? '0 0 8px rgba(74, 222, 128, 0.85)' : '';
          const ico = isSp ? (n.sproutIconKey || n.sproutItemId || 'bush_sprout') : (!n.harvested ? n.iconKey : '');
          if (el.dataset.icoState !== ico) { el.dataset.icoState = ico; el.innerHTML = ico ? getIcon(ico) : ''; }
        } else if (n.kind === 'tree') {
          const ts = `${n.treeState || 'alive'}:${n.leafless ? 1 : 0}`;
          if (el.dataset.treeState !== ts) { el.dataset.treeState = ts; el.innerHTML = getIcon(n.iconKey || 'tree'); el.style.opacity = n.leafless && n.treeState === 'alive' ? '0.7' : '1'; }
        }
      });
    }

    // Кабели EU
    for (const cab of powerGrid.cables) {
      if (Math.max(cab.ax, cab.bx) < player.x - half.w - 4 || Math.min(cab.ax, cab.bx) > player.x + half.w + 4 || Math.max(cab.ay, cab.by) < player.y - half.h - 4 || Math.min(cab.ay, cab.by) > player.y + half.h + 4) continue;
      syncEl(`cable:${cab.id}`, cab.ax, cab.ay, () => { const el = document.createElement('div'); el.dataset.entityType = 'cable'; el.dataset.entityId = cab.id; el.className = 'cable-line'; el.innerHTML = '<span class="cable-len-tag"></span>'; return el; },
        (el) => { this.positionLineEl(el, cab.ax, cab.ay, cab.bx, cab.by); el.classList.toggle('cable-proj', !cab.built); el.classList.toggle('cable-built', cab.built); el.classList.toggle('cable-powered', cab.built && Boolean(cab.powered)); el.firstChild.textContent = cab.built ? '' : `${cab.deliveredM}/${cab.lengthM}м`; }, true);
    }

    // Конвейеры и Трубы
    for (const line of (logistics?.lines || [])) {
      if (Math.max(line.ax, line.bx) < player.x - half.w - 4 || Math.min(line.ax, line.bx) > player.x + half.w + 4 || Math.max(line.ay, line.by) < player.y - half.h - 4 || Math.min(line.ay, line.by) > player.y + half.h + 4) continue;
      syncEl(`log:${line.id}`, line.ax, line.ay, () => { const el = document.createElement('div'); el.dataset.entityType = 'logistics'; el.dataset.entityId = line.id; el.className = `logistics-line log-${line.kind}`; el.innerHTML = '<span class="cable-len-tag"></span><div class="log-packets"></div>'; return el; },
        (el) => {
          this.positionLineEl(el, line.ax, line.ay, line.bx, line.by);
          el.classList.toggle('log-proj', !line.built); el.classList.toggle('log-jammed', Boolean(line.jammed));
          el.firstChild.textContent = line.built ? '' : `${line.deliveredIronKg.toFixed(1)}/${line.needIronKg}кг`;
          const box = el.children[1];
          if (!line.built) { box.innerHTML = ''; return; }
          box.innerHTML = line.packets.map(p => {
            const lp = Math.min(98, Math.max(2, (p.posM / Math.max(0.1, line.lengthM)) * 100)).toFixed(1);
            if (line.kind === 'conveyor') return `<div class="log-pkt-item" style="left:${lp}%">${getIcon(CATALOG[p.itemId]?.iconKey || 'crate')}</div>`;
            const c = FLUID_COLORS[p.fluidType] || '#38bdf8';
            return `<div class="log-pkt-drop" style="left:${lp}%;background:${c};box-shadow:0 0 6px ${c}"></div>`;
          }).join('');
        }, true);
    }

    // Герметичные тоннели между куполами
    for (const t of (structures.tunnels || [])) {
      syncEl(`tun:${t.id}`, t.ax, t.ay, () => { const el = document.createElement('div'); el.dataset.entityType = 'tunnel'; el.dataset.entityId = t.id; el.className = 'dome-tunnel-el'; el.innerHTML = '<span class="cable-len-tag"></span>'; return el; },
        (el) => { this.positionLineEl(el, t.ax, t.ay, t.bx, t.by); el.classList.toggle('tun-proj', !t.built); el.firstChild.textContent = t.built ? '' : `Тоннель ${t.lengthM}м`; }, true);
    }

    // Структуры
    for (const st of structures.structures) {
      if (Math.abs(st.x - player.x) > half.w + st.radius + 4 || Math.abs(st.y - player.y) > half.h + st.radius + 4) continue;
      const def = STRUCTURE_DEFS[st.kind], sizePx = st.radius * 2 * PPM, key = `struct:${st.id}`;
      if (st.kind === 'dome' || st.kind === 'composite_dome') {
        syncEl(key, st.x, st.y, () => {
          const el = document.createElement('div'); el.className = `entity dome-entity ${st.kind === 'composite_dome' ? 'dome-composite' : ''}`; el.style.width = `${sizePx}px`; el.style.height = `${sizePx}px`;
          const topPx = (getDomeTerminalPos(st).y - (st.y - st.radius)) * PPM;
          el.innerHTML = `<div class="dome-ring" data-entity-type="structure" data-entity-id="${st.id}"></div><div class="dome-doors"></div><div class="dome-sockets"></div><div class="dome-modules"></div><div class="dome-terminal" style="top:${topPx.toFixed(1)}px" data-entity-type="structure" data-entity-id="${st.id}">${getIcon(st.kind === 'composite_dome' ? 's_composite_dome' : 's_dome')}</div><div class="struct-prog"><div class="struct-prog-fill"></div></div>`;
          return el;
        }, (el) => {
          el.classList.toggle('projection', !st.built); el.classList.toggle('dome-lit', Boolean(st.built && st.powered && st.lightOn));
          const bar = el.querySelector('.struct-prog'), dp = st.dismantleState ? st.dismantleState.progress : 0;
          if (!st.built) { bar.style.display = 'block'; bar.firstChild.style.width = `${Math.round(structures.getBuildProgress(st) * 100)}%`; bar.firstChild.style.background = '#4dabf7'; }
          else if (dp > 0) { bar.style.display = 'block'; bar.firstChild.style.width = `${Math.round((1 - dp) * 100)}%`; bar.firstChild.style.background = '#ff6b6b'; }
          else bar.style.display = 'none';
          const rPx = sizePx / 2, dSig = `${(st.entrances || []).join(',')}`;
          if (el.dataset.doorSig !== dSig) {
            el.dataset.doorSig = dSig; const dBox = el.querySelector('.dome-doors'); dBox.innerHTML = '';
            for (const ang of (st.entrances || [Math.PI / 2])) { const d = document.createElement('div'); d.className = 'dome-door'; d.style.left = `${rPx + Math.cos(ang) * (rPx - 2)}px`; d.style.top = `${rPx + Math.sin(ang) * (rPx - 2)}px`; d.style.transform = `translate(-50%, -50%) rotate(${ang + Math.PI / 2}rad)`; dBox.appendChild(d); }
          }
          const sList = st.sockets || [], sSig = sList.map(sk => `${sk.id}:${sk.angle.toFixed(2)}:${sk.powered ? 1 : 0}`).join('|');
          if (el.dataset.sockSig !== sSig) {
            el.dataset.sockSig = sSig; const sBox = el.querySelector('.dome-sockets'); sBox.innerHTML = '';
            for (const sk of sList) { const e = document.createElement('div'); e.className = `dome-socket ${sk.powered ? 'socket-powered' : ''}`; e.dataset.entityType = 'socket'; e.dataset.entityId = sk.id; e.style.left = `${rPx + Math.cos(sk.angle) * rPx}px`; e.style.top = `${rPx + Math.sin(sk.angle) * rPx}px`; e.innerHTML = getIcon('dome_socket'); sBox.appendChild(e); }
          }
          const mList = st.wallModules || [], mSig = mList.map(m => `${m.id}:${m.angle.toFixed(2)}:${m.activeNow ? 1 : 0}`).join('|');
          if (el.dataset.modSig !== mSig) {
            el.dataset.modSig = mSig; const mBox = el.querySelector('.dome-modules'); mBox.innerHTML = '';
            for (const mod of mList) {
              const e = document.createElement('div');
              const cls = mod.activeNow ? (mod.kind === 'air_conditioner' ? 'mod-active-ac' : 'mod-active-heat') : '';
              e.className = `dome-module ${cls}`;
              e.dataset.entityType = 'dome_module'; e.dataset.entityId = mod.id;
              e.style.left = `${rPx + Math.cos(mod.angle) * rPx}px`; e.style.top = `${rPx + Math.sin(mod.angle) * rPx}px`;
              e.innerHTML = getIcon(`s_${mod.kind}`);
              mBox.appendChild(e);
            }
          }
        });
        continue;
      }

      syncEl(key, st.x, st.y, () => {
        const el = document.createElement('div'); el.dataset.entityType = 'structure'; el.dataset.entityId = st.id;
        el.className = `entity struct-entity struct-${st.kind}`; el.style.width = `${sizePx}px`; el.style.height = `${sizePx}px`;
        el.innerHTML = `<div class="struct-ico-wrap">${getIcon(def.iconKey)}</div><div class="struct-prog"><div class="struct-prog-fill"></div></div>`;
        return el;
      }, (el) => {
        el.classList.toggle('projection', !st.built);
        const ico = el.querySelector('.struct-ico-wrap');
        if (st.rotationDeg) ico.style.transform = `rotate(${st.rotationDeg}deg)`;
        const bar = el.querySelector('.struct-prog'), dp = st.dismantleState ? st.dismantleState.progress : 0;
        if (!st.built) { bar.style.display = 'block'; bar.firstChild.style.width = `${Math.round(structures.getBuildProgress(st) * 100)}%`; bar.firstChild.style.background = '#4dabf7'; }
        else if (dp > 0) { bar.style.display = 'block'; bar.firstChild.style.width = `${Math.round((1 - dp) * 100)}%`; bar.firstChild.style.background = '#ff6b6b'; }
        else bar.style.display = 'none';

        if ((st.kind === 'campfire' || st.kind === 'furnace') && st.built) {
          const lit = Boolean(st.lit && st.fuelKg > 0);
          el.classList.toggle(st.kind === 'campfire' ? 'campfire-lit' : 'furnace-lit', lit);
          if (el.dataset.litState !== (lit ? '1' : '0')) { el.dataset.litState = lit ? '1' : '0'; ico.innerHTML = getIcon(st.kind === 'campfire' ? (lit ? 's_campfire' : 's_campfire_out') : (lit ? 's_furnace' : 's_furnace_out')); }
        } else if (st.kind === 'wooden_barrel' && st.built && el.dataset.fState !== (st.hasFunnel ? '1' : '0')) { el.dataset.fState = st.hasFunnel ? '1' : '0'; ico.innerHTML = getIcon(st.hasFunnel ? 's_barrel_funnel' : 's_barrel'); }
        else if (st.kind === 'electric_lamp' && st.built) el.classList.toggle('lamp-lit', Boolean(st.lampOn && st.powered));
        else if (st.kind === 'uv_lamp' && st.built) el.classList.toggle('lamp-uv-lit', Boolean(st.lampOn && st.powered));
        else if ((st.kind === 'auto_drill' || st.kind === 'deep_drill') && st.built) el.classList.toggle('drill-working', Boolean(st.working));
        else if ((st.kind === 'coal_generator' || st.kind === 'crystal_generator' || st.kind === 'magma_generator') && st.built) el.classList.toggle('gen-running', Boolean(st.running));
        else if (st.kind === 'storm_shield' && st.built) el.classList.toggle('shield-on', Boolean(st.powered && st.enabled !== false));
        else if (st.kind === 'battery' && st.built) el.classList.toggle('bat-charging', Boolean(st.chargingActive));
        else if (st.kind === 'quantum_beacon' && st.built) { el.classList.toggle('beacon-charging', Boolean(st.powered && !st.beaconReady)); el.classList.toggle('beacon-ready', Boolean(st.beaconReady)); }
        else if (st.kind === 'wood_canopy' && st.built) el.classList.toggle('under-player', Math.hypot(player.x - st.x, player.y - st.y) <= (def.shelterRadius || st.radius + 0.2));
      });
    }

    // Лужи, ульи, трупы, лут, мобы, животные, снаряды
    for (const pd of (entities.puddles || [])) {
      if (Math.abs(pd.x - player.x) <= half.w + 3 && Math.abs(pd.y - player.y) <= half.h + 3) {
        syncEl(`puddle:${pd.id}`, pd.x, pd.y, () => { const el = document.createElement('div'); el.className = `entity puddle-entity puddle-${pd.kind}`; const px = pd.radius * 2 * PPM; el.style.width = `${px}px`; el.style.height = `${px * 0.78}px`; return el; },
          (el) => { el.style.opacity = Math.max(0.2, Math.min(0.9, pd.lifeSec / Math.max(0.5, pd.maxLifeSec))).toFixed(2); });
      }
    }
    for (const h of (entities.hives || [])) {
      if (Math.abs(h.x - player.x) <= half.w + 3 && Math.abs(h.y - player.y) <= half.h + 3) {
        syncEl(`hive:${h.id}`, h.x, h.y, () => { const el = document.createElement('div'); el.dataset.entityType = 'hive'; el.dataset.entityId = h.id; el.className = 'entity hive-entity'; el.innerHTML = `<div class="hive-core">${getIcon('mk_hazard')}</div>`; return el; },
          (el) => { if (el.dataset.entityId !== h.id) el.dataset.entityId = h.id; el.classList.toggle('entity-hit-flash', (h.hitFlashTimer || 0) > 0); el.classList.toggle('entity-selected', Boolean(selectedEntityRef && selectedEntityRef.type === 'hive' && selectedEntityRef.id === h.id)); });
      }
    }
    for (const c of (entities.corpses || [])) {
      if (Math.abs(c.x - player.x) <= half.w + 3 && Math.abs(c.y - player.y) <= half.h + 3) {
        syncEl(`corpse:${c.id}`, c.x, c.y, () => { const el = document.createElement('div'); el.dataset.entityType = 'corpse'; el.dataset.entityId = c.id; el.className = 'entity corpse-entity'; el.innerHTML = `<div class="mob-sprite-wrap" style="transform:scaleY(-1);opacity:0.72;filter:drop-shadow(0 0 5px rgba(132,204,22,0.8))">${getIcon(c.icon)}</div>`; return el; },
          (el) => { if (el.dataset.entityId !== c.id) el.dataset.entityId = c.id; const cs = c.scale || 1.0; el.style.width = `${Math.round(38 * cs)}px`; el.style.height = `${Math.round(32 * cs)}px`; });
      }
    }
    for (const d of world.lootDrops) {
      if (Math.abs(d.x - player.x) <= half.w + 2 && Math.abs(d.y - player.y) <= half.h + 2) {
        syncEl(`loot:${d.id}`, d.x, d.y, () => { const el = document.createElement('div'); el.dataset.entityType = 'loot'; el.dataset.entityId = d.id; el.className = `entity loot-entity ${d.kind === 'sack' ? 'loot-sack' : d.kind === 'death' ? 'loot-death' : ''}`; el.innerHTML = getIcon(d.kind === 'death' ? 'skull' : d.kind === 'sack' ? 'basic_sack' : 'crate'); return el; },
          (el) => { if (el.dataset.entityId !== d.id) el.dataset.entityId = d.id; });
      }
    }
    for (const m of entities.monsters) {
      if (Math.abs(m.x - player.x) <= half.w + 3 && Math.abs(m.y - player.y) <= half.h + 3) {
        const key = `monster:${m.id}`;
        const spriteKey = `${m.typeKey}:${m.icon || m.typeKey}`;
        const mScale = m.scale || REGISTRY.get('monsters', m.typeKey)?.baseScale || 1.0;
        const mEase = (m.lungeTimer || 0) > 0 ? Math.sin(Math.min(1, m.lungeTimer / 0.20) * Math.PI) : 0;
        syncEl(key, m.x + (m.lungeX || 0) * mEase, m.y + (m.lungeY || 0) * mEase, () => {
          const el = document.createElement('div');
          el.dataset.entityType = 'monster';
          el.dataset.entityId = m.id;
          el.dataset.spriteKey = spriteKey;
          el.className = `entity monster-entity monster-${m.typeKey}`;
          el.innerHTML = `<div class="mob-sprite-wrap">${getIcon(m.icon || m.typeKey)}</div>`;
          return el;
        }, (el) => {
          if (el.dataset.entityId !== m.id) el.dataset.entityId = m.id;
          if (el.dataset.entityType !== 'monster') el.dataset.entityType = 'monster';
          if (el.dataset.spriteKey !== spriteKey) {
            el.dataset.spriteKey = spriteKey;
            el.className = `entity monster-entity monster-${m.typeKey}`;
            el.firstElementChild.innerHTML = getIcon(m.icon || m.typeKey);
          }
          el.style.width = `${Math.round(42 * mScale)}px`;
          el.style.height = `${Math.round(36 * mScale)}px`;
          el.firstElementChild.style.transform = `scaleX(${this.getMirrorFlip(key, m.x)})`;
          el.classList.toggle('entity-hit-flash', (m.hitFlashTimer || 0) > 0);
          el.classList.toggle('entity-selected', Boolean(selectedEntityRef && selectedEntityRef.type === 'monster' && selectedEntityRef.id === m.id));
        });
      }
    }
    for (const a of (entities.animals || [])) {
      if (Math.abs(a.x - player.x) <= half.w + 3 && Math.abs(a.y - player.y) <= half.h + 3) {
        const key = `animal:${a.id}`;
        const spriteKey = `${a.typeKey}:${a.icon || a.typeKey}`;
        const aScale = a.scale || REGISTRY.get('animals', a.typeKey)?.baseScale || 1.0;
        const aEase = (a.lungeTimer || 0) > 0 ? Math.sin(Math.min(1, a.lungeTimer / 0.20) * Math.PI) : 0;
        syncEl(key, a.x + (a.lungeX || 0) * aEase, a.y + (a.lungeY || 0) * aEase, () => {
          const el = document.createElement('div');
          el.dataset.entityType = 'animal';
          el.dataset.entityId = a.id;
          el.dataset.spriteKey = spriteKey;
          el.className = `entity animal-entity animal-${a.typeKey}`;
          el.innerHTML = `<div class="mob-sprite-wrap">${getIcon(a.icon || a.typeKey)}</div>`;
          return el;
        }, (el) => {
          if (el.dataset.entityId !== a.id) el.dataset.entityId = a.id;
          if (el.dataset.entityType !== 'animal') el.dataset.entityType = 'animal';
          if (el.dataset.spriteKey !== spriteKey) {
            el.dataset.spriteKey = spriteKey;
            el.className = `entity animal-entity animal-${a.typeKey}`;
            el.firstElementChild.innerHTML = getIcon(a.icon || a.typeKey);
          }
          el.style.width = `${Math.round(42 * aScale)}px`;
          el.style.height = `${Math.round(36 * aScale)}px`;
          el.firstElementChild.style.transform = `scaleX(${this.getMirrorFlip(key, a.x)})`;
          el.classList.toggle('entity-hit-flash', (a.hitFlashTimer || 0) > 0);
          el.classList.toggle('entity-selected', Boolean(selectedEntityRef && selectedEntityRef.type === 'animal' && selectedEntityRef.id === a.id));
        });
      }
    }
    for (const p of entities.projectiles) {
      syncEl(`proj:${p.id}`, p.x, p.y, () => { const el = document.createElement('div'); el.className = `entity projectile ${p.projClass || (p.fromEnemy ? (p.style === 'spit' ? 'proj-spit' : 'proj-spine') : '')}`; return el; });
    }

    for (const [key, el] of this.domPool.entries()) {
      if (!seenKeys.has(key)) { el.remove(); this.domPool.delete(key); this.entityFacingLeft.delete(key); this.entityLastX.delete(key); }
    }
    this.renderBeacons(player, world, half);
  }

  renderBeacons(player, world, half) {
    this.beaconLayer.innerHTML = '';
    const rect = this.viewport.getBoundingClientRect();
    const pushBeacon = (x, y, label, cls = '') => {
      const dx = x - player.x, dy = y - player.y;
      if (Math.abs(dx) <= half.w - 0.5 && Math.abs(dy) <= half.h - 0.5) return;
      const ang = Math.atan2(dy, dx), pad = 48, el = document.createElement('div');
      el.className = `edge-beacon ${cls}`;
      el.textContent = `${label} ${Math.round(Math.hypot(dx, dy))} м`;
      el.style.left = `${rect.width / 2 + Math.cos(ang) * (rect.width / 2 - pad)}px`;
      el.style.top = `${rect.height / 2 + Math.sin(ang) * (rect.height / 2 - pad)}px`;
      this.beaconLayer.appendChild(el);
    };
    const deathMarkers = (world.mapMarkers || []).filter(m => m.isDeathMarker);
    for (const d of world.lootDrops) {
      if (!d.neverDespawns) continue;
      if (d.kind === 'death' && deathMarkers.some(m => Math.hypot(m.x - d.x, m.y - d.y) < 3.0)) continue;
      pushBeacon(d.x, d.y, d.kind === 'death' ? 'Вещи' : 'Рюкзак', d.kind === 'death' ? 'death' : '');
    }
    for (const m of (world.mapMarkers || [])) {
      if (!m.tracked) continue;
      pushBeacon(m.x, m.y, m.title, m.isDeathMarker ? 'death' : 'tracked');
    }
  }
}