import { REGISTRY } from './registry.js';
import { CONFIG, CATALOG } from './config.js';
import { perlin2D } from './systems/world.js';
import { getIcon } from './icons/index.js';
import { buildPlayerSpriteSvg } from './icons/nature.js';
import { FLUID_COLORS } from './systems/logistics.js';
import { STRUCTURE_DEFS, getDomeAreaStats, getDomeTerminalPos } from './systems/structures.js';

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
    this._terrainTiles = new Map(); this._tileFrameSeq = 0; this._lastTerrBlasts = 0; this._lastTerrPrevX = null; this._lastTerrPrevY = null;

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
  invalidateTerrainCache() {
    this._terrCacheValid = false;
    this._terrainTiles?.clear();
  }

  clearWorld() {
    this._terrCacheValid = false;
    this._terrainTiles?.clear();
    this._lastTerrPrevX = null;
    this._lastTerrPrevY = null;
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

  /* STYLIZED_VECTOR_MOTIF_V4 */
  createGrainCanvas() {
    const S = 320;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d');
    let seed = 415926;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

    /* DESAT_STYLIZED_TEXTURE_V7 */
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Лёгкие бесшовные живописные штрихи (имитация матовой стилизованной бумаги/земли без пикселей)
    for (let i = 0; i < 85; i++) {
      const x = rnd() * S, y = rnd() * S, len = 10 + rnd() * 20;
      const ang = (rnd() - 0.5) * 0.7;
      const cx = x + Math.cos(ang) * len * 0.5, cy = y + Math.sin(ang) * len * 0.5 - 2.5 + rnd() * 5;
      const ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len;
      const stroke = rnd() < 0.5 ? 'rgba(245,242,235,0.042)' : 'rgba(20,24,20,0.042)';
      const lw = 1.1 + rnd() * 1.1;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        if (x + ox < -24 || x + ox > S + 24 || y + oy < -24 || y + oy > S + 24) continue;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(x + ox, y + oy); ctx.quadraticCurveTo(cx + ox, cy + oy, ex + ox, ey + oy); ctx.stroke();
      }
    }
    // Деликатные плавные V-штрихи травы/микрорельефа и крошечные гладкие камешки
    for (let i = 0; i < 36; i++) {
      const x = 10 + rnd() * (S - 20), y = 12 + rnd() * (S - 20), h = 4 + rnd() * 4;
      ctx.strokeStyle = rnd() < 0.55 ? 'rgba(245,245,240,0.048)' : 'rgba(18,22,18,0.048)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - 2.4, y - h * 0.65); ctx.quadraticCurveTo(x - 0.9, y - h * 0.15, x, y);
      ctx.moveTo(x + 2.4, y - h * 0.55); ctx.quadraticCurveTo(x + 0.9, y - h * 0.12, x, y);
      ctx.stroke();
    }
    for (let i = 0; i < 28; i++) {
      const x = 8 + rnd() * (S - 16), y = 8 + rnd() * (S - 16), rx = 1.5 + rnd() * 2.0, ry = rx * 0.60;
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(20,22,20,0.045)' : 'rgba(245,244,238,0.038)';
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rnd() * 0.8 - 0.4, 0, Math.PI * 2); ctx.fill();
    }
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
    const mhObj = slots['mod-headlamp-1'], mhDef = mhObj && CATALOG[mhObj.id];
    const hObj = slots['head'], hDef = hObj && CATALOG[hObj.id];
    const activeHlDef = (mhDef?.isHeadlamp && mhObj.active && (mhObj.chargeEu ?? 0) > 0.01)
      ? mhDef
      : (hDef?.isHeadlamp && hObj.active && (hObj.chargeEu ?? 0) > 0.01) ? hDef : null;
    const hasHeadlamp = Boolean(activeHlDef);
    let hasFlashlight = false;
    for (const [sid, obj] of Object.entries(slots)) {
      if (obj && (sid.startsWith('belt-') || sid.startsWith('grid-')) && CATALOG[obj.id]?.isFlashlight && obj.active && (obj.chargeEu ?? 0) > 0.01) { hasFlashlight = true; break; }
    }
    return {
      hasHeadlamp, hasFlashlight,
      headlampRangeM: activeHlDef?.rangeM || CONFIG.LIGHT?.HEADLAMP_RANGE_M || 13.5,
      headlampConeRad: ((activeHlDef?.coneDeg || CONFIG.LIGHT?.HEADLAMP_CONE_DEG || 110) * Math.PI) / 180,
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

  /* PROGRESSIVE_LOD_TERRAIN_V8 */
  bakeTerrainTileCanvas(tx, ty, tileM, res, world, seaPonds, thinMax) {
    const pad = 1, sz = res + pad * 2;
    const canvas = document.createElement('canvas');
    canvas.width = sz; canvas.height = sz;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(sz, sz), d = img.data;
    const stepM = tileM / res;
    const baseX = tx * tileM, baseY = ty * tileM;
    const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
    const sstep = (e0, e1, v) => {
      if (Math.abs(e1 - e0) < 1e-6) return v >= e1 ? 1 : 0;
      const raw = (v - e0) / (e1 - e0);
      const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
      return t * t * (3 - 2 * t);
    };
    const waterPal = {
      dirty:       [[62, 174, 218], [26, 118, 168]],
      salty:       [[38, 134, 188], [14, 72, 124]],
      toxic:       [[160, 92, 222], [78, 32, 128]],
      acid:        [[154, 212, 64], [82, 128, 28]],
      radioactive: [[238, 192, 52], [152, 96, 20]],
    };
    const isLow = res <= 20;

    for (let ly = 0; ly < sz; ly++) {
      const wy = baseY + (ly - 0.5) * stepM;
      for (let lx = 0; lx < sz; lx++) {
        const wx = baseX + (lx - 0.5) * stepM;
        const bl = world.getMapTerrainSample ? world.getMapTerrainSample(wx, wy, !isLow) : world.getBiomeBlendAt(wx, wy, false);
        let [r, g, b] = bl.rgb;
        const elevShade = Math.max(-5, Math.min(12, (bl.h - 0.32) * 11));
        r += elevShade; g += elevShade; b += elevShade;

        if (!isLow) {
          const cl = bl.cliff;
          if (bl.h >= 0 && cl && cl.nearCliff) {
            const cStr = cl.cliffStrength ?? 0;
            const hw = cl.effHalfW || 0;
            if (cStr > 0.08 && hw > 0.14 && !cl.isBlasted) {
              const sunDot = (-cl.gx * 0.62 - cl.gy * 0.78) / Math.max(0.001, cl.gMag);
              const isCold = bl.primaryId === 'snow_peaks' || bl.primaryId === 'polar_wasteland' || bl.primaryId === 'permafrost' || bl.primaryId === 'cryo_crystals';
              const isHot = bl.primaryId === 'magma_rifts';
              const baseRock = isCold ? [112, 136, 158] : isHot ? [78, 58, 54] : [102, 96, 88];
              const rimRock  = isCold ? [220, 234, 246] : isHot ? [132, 94, 78] : [156, 148, 134];
              const taper = Math.min(1, cStr / 0.36);

              if (cl.side < 0) {
                if (cl.distM <= hw + 0.25) {
                  const f = cl.distM / Math.max(0.15, hw);
                  const k = sstep(hw + 0.22, Math.max(0, hw - 0.32), cl.distM) * taper;
                  const band = f < 0.20 ? 0.72 : f < 0.65 ? 0.96 : 1.06;
                  const shade = (0.86 + sunDot * 0.16) * band;
                  r = r * (1 - k) + baseRock[0] * shade * k;
                  g = g * (1 - k) + baseRock[1] * shade * k;
                  b = b * (1 - k) + baseRock[2] * shade * k;
                } else if (cl.distM <= hw + 1.35 * taper) {
                  const sh = sstep(hw + 1.35 * taper, hw + 0.1, cl.distM) * 0.22 * taper;
                  r *= (1 - sh); g *= (1 - sh); b *= (1 - sh);
                }
              } else {
                const topW = Math.min(1.05, hw * 0.65);
                if (cl.distM <= topW + 0.22) {
                  const k = sstep(topW + 0.22, 0.0, cl.distM) * 0.72 * taper;
                  const hi = 0.98 + sunDot * 0.12;
                  r = r * (1 - k) + rimRock[0] * hi * k;
                  g = g * (1 - k) + rimRock[1] * hi * k;
                  b = b * (1 - k) + rimRock[2] * hi * k;
                }
              }
            } else if (cl.isBlasted && cl.distM <= (cl.halfW || 1.5) + 0.5) {
              const k = sstep((cl.halfW || 1.5) + 0.5, 0.0, cl.distM) * 0.48;
              r = r * (1 - k) + 124 * k; g = g * (1 - k) + 118 * k; b = b * (1 - k) + 110 * k;
            }
          }
        }

        const waterAlpha = sstep(0.014, -0.008, bl.h);
        if (waterAlpha > 0.001) {
          const wq = bl.edgeWaterQuality || bl.waterQuality || 'dirty';
          let wr, wg, wb;
          if (bl.isLavaSea || wq === 'lava') {
            const depthL = Math.max(0, bl.basinDepthM);
            const rimT = sstep(0.0, 0.85, depthL);
            const v = perlin2D(wx * 0.16, wy * 0.16, 709) * 0.65 + (isLow ? 0.18 : perlin2D(wx * 0.34, wy * 0.34, 719) * 0.35);
            let lr, lg, lb;
            if (v > 0.66) { const t = sstep(0.66, 0.86, v); lr = 252; lg = 188 + t * 52; lb = 58 + t * 72; }
            else if (v > 0.38) { const t = sstep(0.38, 0.66, v); lr = 224 + t * 28; lg = 86 + t * 102; lb = 18 + t * 40; }
            else { const t = sstep(0.16, 0.38, v); lr = 162 + t * 62; lg = 42 + t * 44; lb = 18; }
            wr = 62 + (lr - 62) * rimT; wg = 42 + (lg - 42) * rimT; wb = 36 + (lb - 36) * rimT;
          } else {
            const seaProxy = bl.seaUid ? seaPonds?.get(bl.seaUid) : null;
            const iceCm = seaProxy?.iceThicknessCm || 0;
            if (iceCm > thinMax) { wr = 216; wg = 236; wb = 248; }
            else if (iceCm >= 1) { wr = 114; wg = 196; wb = 234; }
            else {
              const [shCol, dpCol] = waterPal[wq] || waterPal.dirty;
              const depthM = Math.max(0, bl.seaDepthM);
              const df = sstep(0.7, 4.8, depthM);
              wr = shCol[0] * (1 - df) + dpCol[0] * df;
              wg = shCol[1] * (1 - df) + dpCol[1] * df;
              wb = shCol[2] * (1 - df) + dpCol[2] * df;
              const foam = Math.exp(-Math.pow((depthM - 0.32) / 0.34, 2)) * 0.44;
              wr += (238 - wr) * foam; wg += (248 - wg) * foam; wb += (255 - wb) * foam;
            }
          }
          r = r * (1 - waterAlpha) + wr * waterAlpha;
          g = g * (1 - waterAlpha) + wg * waterAlpha;
          b = b * (1 - waterAlpha) + wb * waterAlpha;
        }
        const idx = (ly * sz + lx) * 4;
        d[idx] = clamp255(r); d[idx + 1] = clamp255(g); d[idx + 2] = clamp255(b); d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }

  renderTerrainCanvas(player, world, camX = null, camY = null, realDt = 0.016) {
    const viewX = camX !== null ? camX : player.x;
    const viewY = camY !== null ? camY : player.y;
    const vw = this.viewport.clientWidth || window.innerWidth, vh = this.viewport.clientHeight || window.innerHeight;
    if (this.terrainCanvas.width !== vw || this.terrainCanvas.height !== vh) {
      this.terrainCanvas.width = vw; this.terrainCanvas.height = vh;
      this._grainPattern = null;
    }

    const seed = CONFIG.WORLD_SEED || 1337;
    const blastsLen = world.blastedCliffs?.length || 0;
    if (this._lastTerrSeed !== seed || this._lastTerrBlasts !== blastsLen) {
      this._terrainTiles.clear();
      this._lastTerrSeed = seed;
      this._lastTerrBlasts = blastsLen;
    }

    const PPM = CONFIG.PIXELS_PER_METER, halfW = vw / 2 / PPM, halfH = vh / 2 / PPM;
    const TILE_M = 8, LOW_RES = 16, HIGH_RES = 64;
    const thinMax = CONFIG.WATER?.ICE_THIN_MAX_CM ?? 10;
    const seaPonds = world.seaPonds;
    const minTx = Math.floor((viewX - halfW) / TILE_M) - 1;
    const maxTx = Math.floor((viewX + halfW) / TILE_M) + 1;
    const minTy = Math.floor((viewY - halfH) / TILE_M) - 1;
    const maxTy = Math.floor((viewY + halfH) / TILE_M) + 1;

    // Оценка скорости камеры (при сверхбыстром движении отдаём приоритет плавному LOW без фризов)
    const dtSafe = Math.max(0.008, Math.min(0.05, realDt || 0.016));
    const camSpeedMps = this._lastTerrPrevX !== null
      ? Math.hypot(viewX - this._lastTerrPrevX, viewY - this._lastTerrPrevY) / dtSafe
      : 0;
    this._lastTerrPrevX = viewX; this._lastTerrPrevY = viewY;

    this._tileFrameSeq++;
    const highQueue = [];
    const lowBudgetMs = 4.5, highBudgetMs = camSpeedMps > 22 ? 1.8 : 3.6;
    const tStart = performance.now();

    const ctx = this.terrainCtx;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const key = `${tx},${ty}`;
        let tile = this._terrainTiles.get(key);
        if (!tile) {
          tile = { tx, ty, lowCanvas: null, highCanvas: null, highAlpha: 0, iceKey: '', lastUsed: this._tileFrameSeq };
          this._terrainTiles.set(key, tile);
        }
        tile.lastUsed = this._tileFrameSeq;

        // Быстрая проверка, не замёрз ли водоём в этом тайле
        if (seaPonds?.size) {
          const cxT = (tx + 0.5) * TILE_M, cyT = (ty + 0.5) * TILE_M;
          const sp = world.getBiomeSampleAt ? null : null;
          const iceNow = world.seaPonds.get(world.getMapTerrainSample?.(cxT, cyT, false)?.seaUid)?.iceThicknessCm || 0;
          const nextIceKey = iceNow > thinMax ? 'T' : iceNow >= 1 ? 't' : '';
          if (tile.iceKey !== nextIceKey && (tile.iceKey || nextIceKey)) {
            tile.iceKey = nextIceKey;
            tile.lowCanvas = null; tile.highCanvas = null; tile.highAlpha = 0;
          }
          void sp;
        }

        if (!tile.lowCanvas && (performance.now() - tStart < lowBudgetMs || !tile.highCanvas)) {
          tile.lowCanvas = this.bakeTerrainTileCanvas(tx, ty, TILE_M, LOW_RES, world, seaPonds, thinMax);
        }
        if (!tile.highCanvas) {
          const d2 = Math.pow((tx + 0.5) * TILE_M - viewX, 2) + Math.pow((ty + 0.5) * TILE_M - viewY, 2);
          highQueue.push({ tile, d2 });
        }
      }
    }

    // Догружаем HIGH-тайлы от ближайших к игроку в рамках жёсткого бюджета времени
    if (highQueue.length) {
      highQueue.sort((a, b) => a.d2 - b.d2);
      const tHighStart = performance.now();
      for (let i = 0; i < highQueue.length; i++) {
        if (i > 0 && performance.now() - tHighStart >= highBudgetMs) break;
        const { tile } = highQueue[i];
        tile.highCanvas = this.bakeTerrainTileCanvas(tile.tx, tile.ty, TILE_M, HIGH_RES, world, seaPonds, thinMax);
        tile.highAlpha = 0.02;
        if (performance.now() - tHighStart >= highBudgetMs) break;
      }
    }

    // Рисуем тайлы с незаметным плавным переходом из мягкого LOW в чёткий HIGH
    const wPx = TILE_M * PPM;
    for (let ty = minTy; ty <= maxTy; ty++) {
      const sy = vh / 2 + (ty * TILE_M - viewY) * PPM;
      for (let tx = minTx; tx <= maxTx; tx++) {
        const sx = vw / 2 + (tx * TILE_M - viewX) * PPM;
        const tile = this._terrainTiles.get(`${tx},${ty}`);
        if (!tile) continue;
        if (tile.highCanvas && tile.highAlpha >= 0.999) {
          ctx.drawImage(tile.highCanvas, 1, 1, HIGH_RES, HIGH_RES, sx, sy, wPx + 0.75, wPx + 0.75);
        } else {
          if (tile.lowCanvas) ctx.drawImage(tile.lowCanvas, 1, 1, LOW_RES, LOW_RES, sx, sy, wPx + 0.75, wPx + 0.75);
          if (tile.highCanvas) {
            tile.highAlpha = Math.min(1, tile.highAlpha + dtSafe * 3.4);
            ctx.globalAlpha = tile.highAlpha;
            ctx.drawImage(tile.highCanvas, 1, 1, HIGH_RES, HIGH_RES, sx, sy, wPx + 0.75, wPx + 0.75);
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    // Ограничение памяти кэша (LRU до 360 тайлов)
    if (this._terrainTiles.size > 380) {
      const arr = [...this._terrainTiles.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
      const dropN = arr.length - 300;
      for (let i = 0; i < dropN; i++) this._terrainTiles.delete(arr[i][0]);
    }

    // Ненасыщенная стилизованная текстура поверх ВСЕХ поверхностей (без пикселей)
    if (!this._grainPattern) this._grainPattern = ctx.createPattern(this.grainCanvas, 'repeat');
    const pat = this._grainPattern;
    if (pat) {
      const ox = ((-viewX * PPM) % 320 + 320) % 320, oy = ((-viewY * PPM) % 320 + 320) % 320;
      ctx.save(); ctx.translate(ox - 320, oy - 320); ctx.fillStyle = pat; ctx.fillRect(0, 0, vw + 640, vh + 640); ctx.restore();
    }

    // Лунки во льду и старые озёра (если есть)
    ctx.translate(vw / 2 - viewX * PPM, vh / 2 - viewY * PPM);
    for (const sp of (world.seaPonds?.values() || [])) {
      if (!sp.iceHoles?.length) continue;
      for (const h of sp.iceHoles) {
        ctx.beginPath(); ctx.arc(h.x * PPM, h.y * PPM, 0.36 * PPM, 0, Math.PI * 2);
        ctx.fillStyle = '#0c4a6e'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#e0f2fe'; ctx.stroke();
      }
    }
    ctx.restore();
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
      /* LAVA_SEA_NIGHT_GLOW_V2 */
      const pBlGlow = world.getBiomeBlendAt(player.x, player.y, false);
      if (player.y > 700 || (pBlGlow.magmaCoreFrac || 0) > 0.08) {
        const gStep = 8.5;
        for (let gy = Math.floor((viewY - hvH) / gStep) * gStep; gy <= viewY + hvH; gy += gStep) {
          for (let gx = Math.floor((viewX - hvW) / gStep) * gStep; gx <= viewX + hvW; gx += gStep) {
            if (world.getBiomeBlendAt(gx, gy, false).isLavaSea) {
              cutCircle(gx, gy, 7.2 * flicker, 0.86, 'rgba(255, 108, 22, 0.22)');
            }
          }
        }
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
    const sig = `${slots['backpack']?.id || ''}|${slots['outerwear']?.id || ''}|${slots['armor']?.id || ''}|${slots['respirator']?.id || ''}|${slots['head']?.id || ''}|${slots['mod-headlamp-1']?.id || ''}|${handId || ''}|${flOn ? 1 : 0}`;
    if (sig !== this.lastPlayerSpriteSig) { this.lastPlayerSpriteSig = sig; wrap.innerHTML = buildPlayerSpriteSvg(slots, handId, flOn); }

    if (flOn && !player.isHidingInTent) {
      this.flashlightEl.classList.remove('hidden');
      this.flashlightEl.style.transform = `translate3d(${plPxX}px, ${plPxY}px, 0) rotate(${player.facingRad}rad)`;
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

    this.renderTerrainCanvas(player, world, camX, camY, realDt);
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

    /* RENDER_NODES_OCCLUDE_V2 */
    const visNodes = world.getVisibleNodes(player.x, player.y, half.w, half.h);
    const groundItemsForTree = [];
    for (let i = 0; i < visNodes.length; i++) {
      const gn = visNodes[i];
      if (gn.kind === 'stick' || gn.kind === 'stone' || gn.kind === 'grass' || gn.kind === 'bush' || gn.kind === 'cactus') groundItemsForTree.push(gn);
    }
    const isTreeOccluding = (tx, ty, canR) => {
      const checkPt = (px, py, pad = 0.25) => {
        const dx = px - tx, dy = py - ty;
        return Math.abs(dx) <= canR + pad && dy <= canR * 0.55 + pad && dy >= -(canR * 1.15 + pad);
      };
      if (checkPt(player.x, player.y, 0.30)) return true;
      for (const m of entities.monsters) if (checkPt(m.x, m.y, 0.28)) return true;
      for (const a of (entities.animals || [])) if (checkPt(a.x, a.y, 0.28)) return true;
      for (const c of (entities.corpses || [])) if (checkPt(c.x, c.y, 0.25)) return true;
      for (const d of world.lootDrops) if (checkPt(d.x, d.y, 0.22)) return true;
      for (const g of groundItemsForTree) if (checkPt(g.x, g.y, 0.18)) return true;
      return false;
    };

    const getBushVisualKey = (n) => {
      if (n.isPlanted && n.stage === 'sprout') return 'bush_sprout_world';
      if (n.isCrop) return n.iconKey || 'bush_empty';
      if (n.harvested) return 'bush_empty';
      const bySub = { blue_berry: 'bush_blue_berry', water_berry: 'bush_water_berry', red_berry: 'bush_red_berry', flowers: 'bush_flowers' };
      return bySub[n.sub || n.speciesKey] || 'bush_empty';
    };

    const getRockIconKey = (n) => {
      const idx = (n.shapeIdx ?? (Math.abs(Math.round(n.x * 7 + n.y * 13)) % 6)) % 6;
      if (n.kind === 'boulder') return `boulder_${idx}`;
      const subMap = { iron: 'iron', copper: 'copper', coal: 'coal', cryo: 'cryo', uranium: 'uranium', lead: 'lead', magma: 'magma' };
      const pSub = n.primaryResource === 'lead_ore' ? 'lead' : n.primaryResource === 'magma_crystal' ? 'magma' : (subMap[n.sub] || 'iron');
      return `vein_${pSub}_${idx}`;
    };

    for (const n of visNodes) {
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
      if (n.kind === 'pond') continue;
      /* RENDER_CRYOFALL_TREES_AND_EXOTIC_V6 */
      if (n.kind === 'thick_tree') {
        syncEl(key, n.x, n.y, () => {
          const el = document.createElement('div'); el.className = 'entity node-thick_tree';
          const wPx = (n.canopyRadius || 1.05) * 2.15 * PPM, hPx = (n.canopyRadius || 1.05) * 2.55 * PPM;
          el.style.width = `${Math.round(wPx)}px`; el.style.height = `${Math.round(hPx)}px`;
          el.innerHTML = `<div class="tree-trunk" data-entity-type="node" data-entity-id="${n.id}" title="${n.name || 'Большое дерево'}"></div><div class="tree-canopy" style="width:100%;height:100%;transform:translateY(-22%)">${getIcon(n.iconKey || 'thick_tree')}</div>`; return el;
        }, (el) => {
          el.classList.toggle('tree-occluding', isTreeOccluding(n.x, n.y, n.canopyRadius || 1.05));
          const isRad = Boolean(n.isRadFlora || (n.radLevel || 0) >= 0.6);
          const radHue = isRad ? (-8 - (Math.abs(Math.round(n.x * 5 + n.y * 9)) % 14)) : 0;
          el.querySelector('.tree-canopy').style.filter = isRad ? `sepia(0.95) hue-rotate(${radHue}deg) saturate(2.15) brightness(0.90)` : '';
          const ts = `${n.treeState || 'alive'}:${n.iconKey || 'thick_tree'}`;
          if (el.dataset.treeState !== ts) { el.dataset.treeState = ts; el.querySelector('.tree-canopy').innerHTML = getIcon(n.iconKey || 'thick_tree'); }
        });
        continue;
      }
      if (n.kind === 'tox_plant' || n.kind === 'acid_plant') {
        syncEl(key, n.x, n.y, () => {
          const el = document.createElement('div'); el.dataset.entityType = 'node'; el.dataset.entityId = n.id;
          el.className = `entity node-entity node-${n.kind}`;
          const sz = Math.round(52 * (n.visualScale || 1));
          const glow = n.kind === 'tox_plant' ? 'rgba(168,85,247,0.55)' : 'rgba(163,230,53,0.55)';
          el.style.width = `${sz}px`; el.style.height = `${Math.round(sz * 1.1)}px`;
          el.style.filter = `drop-shadow(0 0 8px ${glow})`;
          el.innerHTML = getIcon(n.iconKey || n.kind);
          return el;
        });
        continue;
      }
      if (n.kind === 'boulder' || n.kind === 'vein') {
        syncEl(key, n.x, n.y, () => {
          const el = document.createElement('div'); el.dataset.entityType = 'node'; el.dataset.entityId = n.id;
          const vSub = n.primaryResource === 'magma_crystal' ? 'magma' : (n.sub || '');
          el.className = `entity node-entity node-${n.kind}${n.kind === 'vein' ? ` vein-${vSub}` : ''}`;
          const sc = n.visualScale || 1.0;
          el.style.width = `${Math.round(52 * sc)}px`; el.style.height = `${Math.round(44 * sc)}px`;
          el.innerHTML = getIcon(getRockIconKey(n));
          return el;
        });
        continue;
      }
      syncEl(key, n.x, n.y, () => {
        const el = document.createElement('div'); el.dataset.entityType = 'node'; el.dataset.entityId = n.id;
        el.className = `entity node-entity node-${n.kind}`;
        if (n.kind === 'bush') el.innerHTML = getIcon(getBushVisualKey(n));
        else if (n.iconKey) el.innerHTML = getIcon(n.iconKey);
        return el;
      }, (el) => {
        /* RAD_AUTUMN_FLORA_FILTER_V7 */
        const isRadFlora = Boolean(n.isRadFlora || (n.radLevel || 0) >= 0.6);
        const radF = isRadFlora ? `sepia(0.95) hue-rotate(${-8 - (Math.abs(Math.round(n.x * 7 + n.y * 11)) % 14)}deg) saturate(2.15) brightness(0.90)` : '';
        if (n.kind === 'bush') {
          const isSp = n.isPlanted && n.stage === 'sprout';
          el.classList.toggle('node-sprout', Boolean(isSp)); el.classList.toggle('empty', !isSp && n.harvested);
          el.style.filter = [radF, n.fertilized ? 'drop-shadow(0 0 6px rgba(74, 222, 128, 0.85))' : ''].filter(Boolean).join(' ');
          const ico = getBushVisualKey(n);
          if (el.dataset.icoState !== ico) { el.dataset.icoState = ico; el.innerHTML = getIcon(ico); }
        } else if (n.kind === 'tree') {
          el.classList.toggle('tree-occluding', isTreeOccluding(n.x, n.y, 0.72));
          el.style.width = '64px'; el.style.height = '76px';
          el.style.filter = radF;
          const ts = `${n.treeState || 'alive'}:${n.leafless ? 1 : 0}:${n.iconKey || 'tree'}`;
          if (el.dataset.treeState !== ts) { el.dataset.treeState = ts; el.innerHTML = `<div style="width:100%;height:100%;transform:translateY(-20%)">${getIcon(n.iconKey || 'tree')}</div>`; el.style.opacity = n.leafless && n.treeState === 'alive' ? '0.72' : ''; }
        } else if (n.kind === 'grass' || n.kind === 'dead_tree') {
          el.style.filter = radF;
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
          const rPx = sizePx / 2, drs = st.doors || [];
          const dSig = (st.entrances || [Math.PI / 2]).map((a, i) => `${a.toFixed(2)}:${drs[i]?.open ? 1 : 0}:${drs[i]?.auto === false ? 0 : 1}:${drs[i]?.airlockBuilt ? 1 : 0}:${drs[i]?.airlockOuterOpen ? 1 : 0}`).join('|');
          if (el.dataset.doorSig !== dSig) {
            el.dataset.doorSig = dSig; const dBox = el.querySelector('.dome-doors'); dBox.innerHTML = '';
            (st.entrances || [Math.PI / 2]).forEach((ang, i) => {
              const dr = drs[i];
              if (dr?.airlockBuilt) {
                const corr = document.createElement('div'); corr.className = `dome-airlock ${dr.airlockOuterOpen ? 'airlock-outer-open' : ''}`;
                corr.dataset.entityType = 'dome_door'; corr.dataset.entityId = `${st.id}:${i}`;
                const off = 0.78 * PPM;
                corr.style.left = `${rPx + Math.cos(ang) * (rPx + off)}px`; corr.style.top = `${rPx + Math.sin(ang) * (rPx + off)}px`;
                corr.style.transform = `translate(-50%, -50%) rotate(${ang + Math.PI / 2}rad)`;
                dBox.appendChild(corr);
              }
              const d = document.createElement('div'); d.className = `dome-door ${dr?.open ? 'door-open' : ''} ${dr?.auto === false ? 'door-manual' : ''}`;
              d.dataset.entityType = 'dome_door'; d.dataset.entityId = `${st.id}:${i}`;
              d.style.left = `${rPx + Math.cos(ang) * (rPx - 2)}px`; d.style.top = `${rPx + Math.sin(ang) * (rPx - 2)}px`;
              d.style.transform = `translate(-50%, -50%) rotate(${ang + Math.PI / 2}rad)`;
              dBox.appendChild(d);
            });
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

      /* DRONE_SHADOW_LIFT_V1 */
      syncEl(key, st.x, st.y, () => {
        const el = document.createElement('div'); el.dataset.entityType = 'structure'; el.dataset.entityId = st.id;
        el.className = `entity struct-entity struct-${st.kind}`; el.style.width = `${sizePx}px`; el.style.height = `${sizePx}px`;
        const shadowHtml = st.kind === 'drone' ? '<div class="drone-shadow"></div>' : '';
        el.innerHTML = `${shadowHtml}<div class="struct-ico-wrap">${getIcon(def.iconKey)}</div><div class="struct-prog"><div class="struct-prog-fill"></div></div>`;
        return el;
      }, (el) => {
        el.classList.toggle('projection', !st.built);
        const ico = el.querySelector('.struct-ico-wrap');
        if (st.kind === 'drone') {
          const alt = Math.max(0, st.altitudeM || 0);
          const altFrac = Math.min(1, alt / 1.65);
          const bob = alt > 0.08 ? Math.sin(performance.now() * 0.0055) * 2.4 * altFrac : 0;
          const liftPx = alt * 26 + bob;
          const sc = 1 + altFrac * 0.16;
          ico.style.transform = `translate3d(0, ${(-liftPx).toFixed(1)}px, 0) scale(${sc.toFixed(3)})`;
          el.classList.toggle('drone-airborne', alt > 0.05);
          const sh = el.querySelector('.drone-shadow');
          if (sh) {
            const shScale = 1 - altFrac * 0.28;
            sh.style.opacity = (alt > 0.02 ? (0.54 - altFrac * 0.18) : 0.36).toFixed(2);
            sh.style.transform = `translate(-50%, -50%) scale(${shScale.toFixed(3)})`;
          }
        } else if (st.rotationDeg || st.kind === 'rover') {
          ico.style.transform = `rotate(${st.rotationDeg || 0}deg)`;
        }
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
        else if ((st.kind === 'coal_generator' || st.kind === 'crystal_generator' || st.kind === 'magma_generator' || st.kind === 'nuclear_plant') && st.built) el.classList.toggle('gen-running', Boolean(st.running));
        else if (st.kind === 'wind_turbine' && st.built) el.classList.toggle('wind-spinning', (st.currentOutputEu || 0) > 1.0);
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
    /* FACTORIO_HIVE_RENDER_V6 */
    for (const h of (entities.hives || [])) {
      if (Math.abs(h.x - player.x) <= half.w + 3 && Math.abs(h.y - player.y) <= half.h + 3) {
        const hiveIcon = h.bioItemId === 'bio_exotic' ? 'hive_spawner_exotic' : h.bioItemId === 'bio_rare' ? 'hive_spawner_rare' : 'hive_spawner';
        syncEl(`hive:${h.id}`, h.x, h.y, () => {
          const el = document.createElement('div'); el.dataset.entityType = 'hive'; el.dataset.entityId = h.id;
          el.className = 'entity hive-entity';
          el.style.cssText = 'width:94px;height:78px;background:none;border:none;box-shadow:none;overflow:visible;';
          el.innerHTML = `<div class="hive-core" style="width:100%;height:100%;background:none;border:none;box-shadow:none;display:flex;align-items:center;justify-content:center">${getIcon(hiveIcon)}</div>`;
          return el;
        }, (el) => {
          if (el.dataset.entityId !== h.id) el.dataset.entityId = h.id;
          if (el.dataset.hiveIcon !== hiveIcon) { el.dataset.hiveIcon = hiveIcon; el.firstElementChild.innerHTML = getIcon(hiveIcon); }
          el.classList.toggle('entity-hit-flash', (h.hitFlashTimer || 0) > 0);
          el.classList.toggle('entity-selected', Boolean(selectedEntityRef && selectedEntityRef.type === 'hive' && selectedEntityRef.id === h.id));
        });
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
          el.classList.toggle('monster-anomalous', Boolean(m.isAnomalous));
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
          /* RAD_ANIMAL_BLISTERS_RENDER_V7 */
          if (el.dataset.spriteKey !== spriteKey) {
            el.dataset.spriteKey = spriteKey;
            el.className = `entity animal-entity animal-${a.typeKey}`;
            let blistersSvg = '';
            if (a.isRadMutant || a.radBlisters?.length) {
              let list = a.radBlisters;
              if (!list?.length) {
                let s = 2166136261;
                const str = String(a.id || a.typeKey || 'r');
                for (let ci = 0; ci < str.length; ci++) s = Math.imul(s ^ str.charCodeAt(ci), 16777619) >>> 0;
                const rr = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
                list = Array.from({ length: 2 + Math.floor(rr() * 4) }, () => ({
                  x: (9.5 + rr() * 13).toFixed(1),
                  y: (11 + rr() * 8).toFixed(1),
                  r: (0.95 + rr() * 1.4).toFixed(2),
                  color: ['#facc15', '#a3e635', '#f97316', '#fde047', '#bef264'][Math.floor(rr() * 5)],
                  rim: ['#7f1d1d', '#3f6212', '#7c2d12'][Math.floor(rr() * 3)],
                }));
              }
              blistersSvg = `<svg viewBox="0 0 32 28" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none">${list.map(bl => `<circle cx="${bl.x}" cy="${bl.y}" r="${bl.r}" fill="${bl.color}" fill-opacity="0.88" stroke="${bl.rim}" stroke-width="0.65"/><circle cx="${(Number(bl.x) - Number(bl.r) * 0.28).toFixed(1)}" cy="${(Number(bl.y) - Number(bl.r) * 0.28).toFixed(1)}" r="${(Number(bl.r) * 0.35).toFixed(2)}" fill="#fff" fill-opacity="0.7"/>`).join('')}</svg>`;
            }
            el.firstElementChild.style.position = 'relative';
            el.firstElementChild.innerHTML = getIcon(a.icon || a.typeKey) + blistersSvg;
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