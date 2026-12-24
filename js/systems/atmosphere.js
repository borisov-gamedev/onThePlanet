import { CONFIG } from '../config.js';

const MAX_PARTICLES = 360;
const clamp01 = v => Math.max(0, Math.min(1, v));

export class AtmosphereFX {
  constructor() {
    this.viewport = document.getElementById('viewport');
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'weather-canvas';
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:23;';
    this.ctx = this.canvas.getContext('2d');

    this.envVig = document.createElement('div');
    this.envVig.id = 'fx-vignette-env';
    this.envVig.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:24;opacity:0;';

    this.dmgVig = document.createElement('div');
    this.dmgVig.id = 'fx-vignette-dmg';
    this.dmgVig.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:24;opacity:0;';

    if (this.viewport) {
      const aimEl = document.getElementById('aim-circle');
      if (aimEl) {
        this.viewport.insertBefore(this.canvas, aimEl);
        this.viewport.insertBefore(this.envVig, aimEl);
        this.viewport.insertBefore(this.dmgVig, aimEl);
      } else {
        this.viewport.appendChild(this.canvas);
        this.viewport.appendChild(this.envVig);
        this.viewport.appendChild(this.dmgVig);
      }
    }

    this.particles = [];
    this.clock = 0;
    this.prevPlayerX = null;
    this.prevPlayerY = null;
    this.prevHp = null;

    this.dmgLevel = 0;
    this.dmgTarget = 0;

    this.curR = 4; this.curG = 8; this.curB = 16;
    this.curEnvAlpha = 0; this.curEnvClear = 62;
    this._canvasDirty = false;
    this._lastEnvCss = '';
    this._lastDmgCss = '';
  }

  reset() {
    this.particles.length = 0;
    this.prevPlayerX = null;
    this.prevPlayerY = null;
    this.prevHp = null;
    this.dmgLevel = 0;
    this.dmgTarget = 0;
    this.curEnvAlpha = 0;
    this.curEnvClear = 62;
    this.envVig.style.opacity = '0';
    this.dmgVig.style.opacity = '0';
    this._lastEnvCss = '';
    this._lastDmgCss = '';
    if (this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this._canvasDirty = false;
  }

  spawnParticle(kind, vw, vh) {
    const p = {
      kind,
      x: Math.random() * vw,
      y: Math.random() * vh,
      size: 1.5 + Math.random() * 2.2,
      speedMul: 0.78 + Math.random() * 0.48,
      alpha: 0.35 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
    };
    return p;
  }

  updateVignettes(dt, state) {
    const { player, biomeSample, ambientTemp, skyLightLevel, lightLevel, inDome, inShelter, stormActive, rainLevel } = state;
    const maxHp = CONFIG.PLAYER?.MAX_HP || 100;
    const curHp = player.hp;

    // 1. Урон: резкая (но плавная) красная вспышка + медленное затухание + пульс при низком HP
    if (this.prevHp !== null && curHp < this.prevHp - 0.05) {
      const dmg = this.prevHp - curHp;
      const hitFrac = clamp01(dmg / (maxHp * 0.24));
      const lowFrac = Math.pow(clamp01(1 - curHp / maxHp), 1.35);
      const spike = Math.min(1, 0.26 + hitFrac * 0.72 + lowFrac * 0.36);
      this.dmgTarget = Math.min(1, Math.max(this.dmgTarget, spike));
    }
    this.prevHp = curHp;

    const lowHpZone = Math.pow(clamp01(1 - curHp / (maxHp * 0.55)), 1.5);
    const pulse = lowHpZone > 0.05 ? (1 + Math.sin(this.clock * (3.2 + lowHpZone * 3.8)) * 0.16) : 1;
    const dmgFloor = Math.min(0.76, lowHpZone * 0.62 * pulse);

    this.dmgTarget = Math.max(dmgFloor, this.dmgTarget - 0.50 * dt);
    const dRate = this.dmgTarget > this.dmgLevel ? 14.0 : 3.8;
    this.dmgLevel += (this.dmgTarget - this.dmgLevel) * (1 - Math.exp(-dRate * dt));

    if (this.dmgLevel > 0.012) {
      const dClear = Math.max(10, 62 - this.dmgLevel * 44).toFixed(1);
      const aMid = Math.min(0.58, this.dmgLevel * 0.50).toFixed(3);
      const aOut = Math.min(0.90, this.dmgLevel * 0.86).toFixed(3);
      const bg = `radial-gradient(circle at 50% 50%, rgba(180,18,22,0) ${dClear}%, rgba(185,20,24,${aMid}) ${Math.min(92, Number(dClear) + 26).toFixed(1)}%, rgba(125,8,12,${aOut}) 100%)`;
      if (bg !== this._lastDmgCss) {
        this._lastDmgCss = bg;
        this.dmgVig.style.background = bg;
      }
      this.dmgVig.style.opacity = '1';
    } else {
      this.dmgVig.style.opacity = '0';
    }

    // 2. Виньетка среды: ночь + густота опасных зон и накопленных дебаффов
    const indoor = (inDome || inShelter) ? 0.15 : 1.0;
    const dustH = clamp01(Math.max((biomeSample?.dustLevel || 0) / 8.0, (player.suffocation || 0) / 70)) * indoor;
    const toxH  = clamp01(Math.max((biomeSample?.toxLevel || 0) / 6.5, (player.toxicity || 0) / 10)) * (inDome ? 0.1 : 1.0);
    const acidH = clamp01(Math.max((biomeSample?.acidLevel || 0) / 6.5, (biomeSample?.acidRain && rainLevel > 0 ? rainLevel * 0.28 : 0), (player.acid || 0) / 10)) * (inDome ? 0.1 : 1.0);
    const radH  = clamp01(Math.max((biomeSample?.radLevel || 0) / 20.0, (player.radiation || 0) / 45)) * (inDome ? 0.2 : 1.0);
    /* ATMO_POLAR_MAGMA_V1 */
    const polarSt = biomeSample?.polarStorm || 0;
    const magmaSt = biomeSample?.isLavaSea ? 0.75 : (biomeSample?.magmaIntensity || 0) * 0.65;
    const coldH = clamp01(Math.max((player.freezing || 0) / 65, (player.cryoBurn || 0) / 55, polarSt * 0.65, ambientTemp < -22 ? (-22 - ambientTemp) / 160 : 0)) * indoor;
    const heatH = clamp01(Math.max((player.overheating || 0) / 65, player.burningTimer > 0 ? 0.48 : 0, magmaSt, ambientTemp > 44 ? (ambientTemp - 44) / 260 : 0)) * indoor;
    const stormH = Math.max(stormActive ? 0.42 : 0, polarSt * 0.58) * indoor;

    // Доминирующий цвет дебаффа/опасной зоны (смешиваем пропорционально силе)
    const hazList = [
      [dustH,  158, 120, 74],
      [toxH,   122, 46, 178],
      [acidH,  104, 172, 28],
      [radH,   204, 154, 22],
      [coldH,  112, 198, 248],
      [heatH,  232, 92, 28],
      [stormH, 42, 54, 68],
    ];
    let wSum = 0, hr = 0, hg = 0, hb = 0, hazMax = 0;
    for (const [w, cr, cg, cb] of hazList) {
      if (w <= 0.01) continue;
      const pw = w * w;
      wSum += pw; hr += cr * pw; hg += cg * pw; hb += cb * pw;
      if (w > hazMax) hazMax = w;
    }
    if (wSum > 0.001) { hr /= wSum; hg /= wSum; hb /= wSum; } else { hr = 4; hg = 8; hb = 16; }

    // Ночное сужение видимости (освещение фонаря/лампы/костра расширяет радиус)
    const effLight = Math.max(skyLightLevel ?? 1, (lightLevel ?? 1) * 0.62);
    const nightDark = clamp01(1 - effLight);

    const mixK = clamp01(hazMax / (hazMax + nightDark * 0.85 + 0.001));
    const tR = 4 * (1 - mixK) + hr * mixK;
    const tG = 8 * (1 - mixK) + hg * mixK;
    const tB = 16 * (1 - mixK) + hb * mixK;
    const tAlpha = Math.min(0.90, Math.max(nightDark * 0.72, hazMax * 0.78));
    const tClear = Math.max(12, 62 - Math.max(nightDark * 34, hazMax * 42));

    const kLerp = 1 - Math.exp(-3.2 * dt);
    this.curR += (tR - this.curR) * kLerp;
    this.curG += (tG - this.curG) * kLerp;
    this.curB += (tB - this.curB) * kLerp;
    this.curEnvAlpha += (tAlpha - this.curEnvAlpha) * kLerp;
    this.curEnvClear += (tClear - this.curEnvClear) * kLerp;

    if (this.curEnvAlpha > 0.012) {
      const cStr = this.curEnvClear.toFixed(1);
      const midR = Math.min(96, this.curEnvClear + 28).toFixed(1);
      const rr = Math.round(this.curR), gg = Math.round(this.curG), bb = Math.round(this.curB);
      const a1 = (this.curEnvAlpha * 0.45).toFixed(3);
      const a2 = this.curEnvAlpha.toFixed(3);
      const bg = `radial-gradient(circle at 50% 50%, rgba(${rr},${gg},${bb},0) ${cStr}%, rgba(${rr},${gg},${bb},${a1}) ${midR}%, rgba(${rr},${gg},${bb},${a2}) 100%)`;
      if (bg !== this._lastEnvCss) {
        this._lastEnvCss = bg;
        this.envVig.style.background = bg;
      }
      this.envVig.style.opacity = '1';
    } else {
      this.envVig.style.opacity = '0';
    }
  }

  update(realDt, state) {
    if (!this.viewport || !this.ctx) return;
    if (state.hideAll) {
      this.envVig.style.opacity = '0';
      this.dmgVig.style.opacity = '0';
      if (this._canvasDirty) {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this._canvasDirty = false;
      }
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, realDt));
    this.clock += dt;

    const vw = this.viewport.clientWidth || window.innerWidth;
    const vh = this.viewport.clientHeight || window.innerHeight;
    if (this.canvas.width !== vw || this.canvas.height !== vh) {
      this.canvas.width = vw;
      this.canvas.height = vh;
    }

    const { player, time, biomeSample, ambientTemp, skyInfo, windInfo, inDome, inShelter, stormActive } = state;
    const rainLevel = skyInfo?.rainLevel || 0;
    const windMs = state.effWindMs ?? time?.windSpeedMs ?? 0;
    const windLvl = windInfo?.level ?? 0;
    const windAng = time?.windAngleRad ?? 0;
    const wx = windLvl === 0 ? 0 : Math.cos(windAng);
    const wy = windLvl === 0 ? 0 : Math.sin(windAng);

    this.updateVignettes(dt, { ...state, rainLevel });

    // Смещение камеры (строго по плавной камере рендера, чтобы частицы не уезжали при остановке)
    const PPM = CONFIG.PIXELS_PER_METER || 44;
    const viewX = state.camX != null ? state.camX : player.x;
    const viewY = state.camY != null ? state.camY : player.y;
    let camDx = 0, camDy = 0;
    if (this.prevPlayerX !== null) {
      const dxPx = (viewX - this.prevPlayerX) * PPM;
      const dyPx = (viewY - this.prevPlayerY) * PPM;
      if (Math.abs(dxPx) < vw && Math.abs(dyPx) < vh) { camDx = dxPx; camDy = dyPx; }
    }
    this.prevPlayerX = viewX;
    this.prevPlayerY = viewY;

    // Определение активных типов частиц и их количества (больше дождь/ветер/опасность -> гуще!)
    const indoorAlpha = (inDome || inShelter) ? 0.16 : 1.0;
    const dustLvl = biomeSample?.dustLevel || 0;
    const toxLvl = biomeSample?.toxLevel || 0;
    const acidLvl = biomeSample?.acidLevel || 0;
    const radLvl = biomeSample?.radLevel || 0;
    const bId = biomeSample?.biomeId || 'meadow';
    const isSnow = rainLevel > 0 && ambientTemp <= 0.5;
    const isAcidRain = rainLevel > 0 && Boolean(biomeSample?.acidRain);

    const quotas = [];
    if (rainLevel > 0) {
      const baseCnt = [0, 42, 95, 175][Math.min(3, rainLevel)] + (stormActive ? 75 : 0) + windLvl * 10;
      quotas.push([isSnow ? 'snow' : isAcidRain ? 'acid_rain' : 'rain', Math.round(baseCnt * (inDome ? 0.15 : 1))]);
    }
    if (dustLvl > 0 || (stormActive && (bId === 'desert' || bId === 'scorched_wasteland'))) {
      const dc = Math.round(28 + dustLvl * 16 + windLvl * 14 + (stormActive ? 50 : 0));
      quotas.push(['dust', dc]);
    }
    if (toxLvl > 0) {
      quotas.push(['toxic', Math.round(18 + toxLvl * 10)]);
    }
    if (acidLvl > 0 && !isAcidRain) {
      quotas.push(['acid_mist', Math.round(16 + acidLvl * 8)]);
    }
    if (radLvl > 1) {
      quotas.push(['rad', Math.round(10 + Math.min(40, radLvl * 1.6))]);
    }
    /* ATMO_POLAR_PARTICLES_V1 */
    const polarSt = biomeSample?.polarStorm || 0;
    if (polarSt > 0.08) {
      quotas.push(['snow', Math.round((45 + polarSt * 135) * (inDome ? 0.15 : 1))]);
      quotas.push(['wind_streak', Math.round((20 + polarSt * 45) * (inDome ? 0.15 : 1))]);
    }
    if (bId === 'magma_rifts' || bId === 'magma_sea' || (biomeSample?.magmaIntensity || 0) >= 0.42) {
      quotas.push(['ember', 48 + windLvl * 6]);
    } else if (polarSt <= 0.08 && (bId === 'cryo_crystals' || bId === 'snow_peaks' || ((bId === 'permafrost' || bId === 'polar_wasteland') && rainLevel === 0))) {
      quotas.push(['snow', 28 + windLvl * 14]);
    } else if (bId === 'desert' && dustLvl <= 0 && windLvl >= 2) {
      quotas.push(['dust', 16 + windLvl * 14]);
    } else if (rainLevel === 0 && windLvl >= 3 && polarSt <= 0.08) {
      quotas.push(['wind_streak', 24 + windLvl * 12]);
    }

    // Собираем целевой список видов частиц (до MAX_PARTICLES)
    const wantKinds = [];
    for (const [k, cnt] of quotas) {
      for (let i = 0; i < cnt && wantKinds.length < MAX_PARTICLES; i++) wantKinds.push(k);
    }

    // Синхронизируем пул (без создания лишнего мусора)
    while (this.particles.length < wantKinds.length) {
      this.particles.push(this.spawnParticle(wantKinds[this.particles.length], vw, vh));
    }
    if (this.particles.length > wantKinds.length) {
      this.particles.length = wantKinds.length;
    }
    for (let i = 0; i < this.particles.length; i++) {
      if (this.particles[i].kind !== wantKinds[i]) {
        this.particles[i].kind = wantKinds[i];
      }
    }

    const ctx = this.ctx;
    if (this.particles.length === 0) {
      if (this._canvasDirty) {
        ctx.clearRect(0, 0, vw, vh);
        this._canvasDirty = false;
      }
      return;
    }

    ctx.clearRect(0, 0, vw, vh);
    this._canvasDirty = true;

    const wrap = (p) => {
      if (p.x < -30) p.x += vw + 60;
      else if (p.x > vw + 30) p.x -= vw + 60;
      if (p.y < -30) p.y += vh + 60;
      else if (p.y > vh + 30) p.y -= vh + 60;
    };

    const gRain = 360 + rainLevel * 110;
    ctx.lineCap = 'round';

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const sp = p.speedMul;
      let vx = 0, vy = 0;

      if (p.kind === 'rain' || p.kind === 'acid_rain') {
        vx = wx * (windMs * 24) * sp;
        vy = Math.max(180, (gRain + wy * windMs * 14) * sp);
        p.x += vx * dt - camDx; p.y += vy * dt - camDy;
        wrap(p);
        const len = (0.022 + rainLevel * 0.008) * (0.85 + p.size * 0.1);
        ctx.strokeStyle = p.kind === 'acid_rain'
          ? `rgba(163, 230, 53, ${(p.alpha * 0.65 * indoorAlpha).toFixed(2)})`
          : `rgba(186, 230, 253, ${(p.alpha * 0.48 * indoorAlpha).toFixed(2)})`;
        ctx.lineWidth = p.kind === 'acid_rain' ? 1.8 : (rainLevel >= 3 ? 1.5 : 1.15);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - vx * len, p.y - vy * len);
        ctx.stroke();
      } else if (p.kind === 'snow') {
        const sway = Math.sin(this.clock * 1.9 + p.phase) * 20;
        vx = (wx * (18 + windMs * 14) + sway) * sp;
        vy = (42 + windMs * 4 + wy * windMs * 6) * sp;
        p.x += vx * dt - camDx; p.y += vy * dt - camDy;
        wrap(p);
        ctx.fillStyle = `rgba(241, 248, 255, ${(p.alpha * 0.78 * indoorAlpha).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.9, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'dust' || p.kind === 'wind_streak') {
        const wMag = Math.max(65, 48 + windMs * 28);
        const perp = Math.sin(this.clock * 1.4 + p.phase) * 18;
        vx = (wx * wMag - wy * perp) * sp;
        vy = (wy * wMag + wx * perp) * sp;
        p.x += vx * dt - camDx; p.y += vy * dt - camDy;
        wrap(p);
        const streakLen = p.kind === 'wind_streak' ? 0.055 : 0.032;
        ctx.strokeStyle = p.kind === 'wind_streak'
          ? `rgba(226, 232, 240, ${(p.alpha * 0.24 * indoorAlpha).toFixed(2)})`
          : `rgba(214, 174, 118, ${(p.alpha * (0.28 + Math.min(0.45, dustLvl * 0.05)) * indoorAlpha).toFixed(2)})`;
        ctx.lineWidth = p.kind === 'wind_streak' ? 1.2 : Math.min(3.0, p.size * 0.8);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - vx * streakLen, p.y - vy * streakLen);
        ctx.stroke();
      } else if (p.kind === 'ember') {
        const sway = Math.sin(this.clock * 3.1 + p.phase) * 28;
        vx = (wx * (14 + windMs * 11) + sway) * sp;
        vy = (-48 - p.size * 12 + wy * windMs * 6) * sp;
        p.x += vx * dt - camDx; p.y += vy * dt - camDy;
        wrap(p);
        ctx.fillStyle = `rgba(255, ${Math.round(145 + (i % 85))}, 40, ${(p.alpha * 0.85 * indoorAlpha).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.2, p.size * 0.68), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'toxic' || p.kind === 'acid_mist') {
        const swirl = Math.sin(this.clock * 1.1 + p.phase) * 16;
        vx = (wx * (10 + windMs * 9) + swirl) * sp;
        vy = (wy * (10 + windMs * 9) + Math.cos(this.clock * 0.9 + p.phase) * 10) * sp;
        p.x += vx * dt - camDx; p.y += vy * dt - camDy;
        wrap(p);
        ctx.fillStyle = p.kind === 'toxic'
          ? `rgba(192, 132, 252, ${(p.alpha * 0.36 * indoorAlpha).toFixed(2)})`
          : `rgba(163, 230, 53, ${(p.alpha * 0.32 * indoorAlpha).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 1.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'rad') {
        vx = (wx * (10 + windMs * 8) + Math.sin(this.clock * 2.4 + p.phase) * 12) * sp;
        vy = (wy * (10 + windMs * 8) - 8) * sp;
        p.x += vx * dt - camDx; p.y += vy * dt - camDy;
        wrap(p);
        ctx.fillStyle = `rgba(250, 204, 21, ${(p.alpha * 0.58 * indoorAlpha).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.0, p.size * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}