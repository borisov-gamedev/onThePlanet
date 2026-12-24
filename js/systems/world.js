// EMERGENT_TERRAIN_V2_NOPONDS_COLLIDERS
import { REGISTRY, weightedPick } from '../registry.js';
import { CONFIG, CATALOG, BUSH_SPECIES } from '../config.js';
import { STRUCTURE_DEFS } from '../data/structures.js';

export { BUSH_SPECIES };

export const CLIFF_THRESHOLDS = [0.24, 0.56, 0.84, 1.12];
export const CLIFF_HALF_WIDTH_M = 1.65;
export const STORM_MAX_WIND_MS = 26.0;
export const ELEVATION_LEVEL_NAMES = {
  '-1': 'Вода',
  '0': 'Низина',
  '1': 'Равнина',
  '2': 'Плато',
  '3': 'Высокогорье',
  '4': 'Снежные пики',
};

let worldIdSeq = 1;
let markerIdSeq = 1;

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hashChunk = (cx, cy) => ((cx * 73856093) ^ (cy * 19349663) ^ ((CONFIG.WORLD_SEED || 1337) * 83492791)) >>> 0;
const hashGrid2D = (ix, iy, salt = 0) => {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul((CONFIG.WORLD_SEED || 1337) + salt, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0);
};
const randKg = (rng, min, max) => Number((min + rng() * (max - min)).toFixed(2));
const randInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));
const parseTailNum = (id) => { const m = /_(\d+)$/.exec(String(id || '')); return m ? Number(m[1]) : 0; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  if (Math.abs(e1 - e0) < 1e-6) return x >= e1 ? 1 : 0;
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// ===== 2D ГРАДИЕНТНЫЙ ШУМ ПЕРЛИНА =====
const GRAD2 = [[1,0],[-1,0],[0,1],[0,-1],[0.7071,0.7071],[-0.7071,0.7071],[0.7071,-0.7071],[-0.7071,-0.7071]];
const fade5 = (t) => t * t * t * (t * (t * 6 - 15) + 10);

export function perlin2D(x, y, salt = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const u = fade5(fx), v = fade5(fy);
  const g00 = GRAD2[hashGrid2D(x0, y0, salt) & 7], g10 = GRAD2[hashGrid2D(x0 + 1, y0, salt) & 7];
  const g01 = GRAD2[hashGrid2D(x0, y0 + 1, salt) & 7], g11 = GRAD2[hashGrid2D(x0 + 1, y0 + 1, salt) & 7];
  const nx0 = (g00[0] * fx + g00[1] * fy) + u * ((g10[0] * (fx - 1) + g10[1] * fy) - (g00[0] * fx + g00[1] * fy));
  const nx1 = (g01[0] * fx + g01[1] * (fy - 1)) + u * ((g11[0] * (fx - 1) + g11[1] * (fy - 1)) - (g01[0] * fx + g01[1] * (fy - 1)));
  return clamp((nx0 + v * (nx1 - nx0)) * 0.72 + 0.5, 0, 1);
}

export function fbm2D(x, y, octaves = 2, salt = 0) {
  let sum = 0, amp = 1, norm = 0, freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += (perlin2D(x * freq, y * freq, salt + i * 31) * 2 - 1) * amp;
    norm += amp; amp *= 0.5; freq *= 2.03;
  }
  return sum / Math.max(0.0001, norm);
}

// ===== НЕПРЕРЫВНЫЕ ПОЛЯ ВЫСОТЫ, КЛИМАТА И НЕПЕРЕСЕКАЮЩИХСЯ ЛОКАЛЬНЫХ ОЧАГОВ =====
const STARTER_SAFE_RADIUS_M = 110;
const BASIN_DEPTH_SCALE = 44.0;
const ANOM_CELL_M = 460; // строгий буфер >= 36 м между любыми двумя локальными биомами

function getSwirledLatY(x, y) {
  return y + fbm2D(x * 0.0016, y * 0.0016, 2, 17) * 260 + (perlin2D(x * 0.0055 + 7.3, y * 0.0055 - 4.1, 71) - 0.5) * 70;
}

export function rawElevationParts(x, y) {
  const cont = fbm2D(x * 0.0020, y * 0.0020, 2, 101);
  const hills = fbm2D(x * 0.0062 + 13.7, y * 0.0062 - 9.2, 2, 211);
  const rBase = 1 - Math.abs(fbm2D(x * 0.0034 - 5.1, y * 0.0034 + 7.3, 2, 317));
  const ridge = Math.pow(clamp(rBase, 0, 1), 2.15);
  // Локальные котловины дают природные озёра среднего размера при h < 0
  const lakeDip = smoothstep(0.68, 0.90, perlin2D(x * 0.0092 + 5.7, y * 0.0092 - 8.3, 389)) * 0.44;

  let h = 0.39 + cont * 0.62 + hills * 0.25 + ridge * 0.50 - lakeDip;

  // Стартовая долина у (0, 0) с встроенным в рельеф пресным озерцом в ~14 м к юго-востоку
  const d0 = Math.hypot(x, y);
  if (d0 < 126) {
    const t0 = smoothstep(126, 44, d0);
    h = h * (1 - t0) + 0.37 * t0;
  }
  const dPond = Math.hypot(x - 13.5, y - 9.5);
  if (dPond < 11.5) {
    const bowl = smoothstep(11.5, 2.2, dPond);
    h -= bowl * 0.455;
  }
  return { h, cont };
}

export function rawElevationAt(x, y) { return rawElevationParts(x, y).h; }

export function getElevationLevel(h) {
  if (h < 0.0) return -1;
  if (h < CLIFF_THRESHOLDS[0]) return 0;
  if (h < CLIFF_THRESHOLDS[1]) return 1;
  if (h < CLIFF_THRESHOLDS[2]) return 2;
  if (h < CLIFF_THRESHOLDS[3]) return 3;
  return 4;
}

function getContinuousLatTemp(latY) {
  if (latY >= 0) {
    if (latY <= 340) return (latY / 340) * 5;
    if (latY <= 860) return 5 + ((latY - 340) / 520) * 18;
    if (latY <= 1220) return 23 + ((latY - 860) / 360) * 32; // на входе в магматический биом ~+55°C
    return Math.min(785, 55 + (latY - 1220) * 0.24);          // плавно растёт до +800°C (с учётом базовых +15°C)!
  }
  if (latY >= -340) return (latY / 340) * 5;
  if (latY >= -860) return -5 + ((latY + 340) / 520) * 18;
  if (latY >= -1220) return -23 + ((latY + 860) / 360) * 29;
  return Math.max(-165, -52 + (latY + 1220) * 0.068);          // на севере не ниже -150°C итоговой температуры!
}

function mixRgb(c1, c2, t) {
  const k = clamp(t, 0, 1);
  return [c1[0] + (c2[0] - c1[0]) * k, c1[1] + (c2[1] - c1[1]) * k, c1[2] + (c2[2] - c1[2]) * k];
}

// ===== НЕПЕРЕСЕКАЮЩИЕСЯ ЛОКАЛЬНЫЕ БИОМЫ (1 очаг внутри [0.28..0.72] ячейки 460×460 м) =====
let cachedAnomSeed = -1;
const anomCellCache = new Map();

function getLocalAnomCell(gx, gy) {
  const seed = CONFIG.WORLD_SEED || 1337;
  if (cachedAnomSeed !== seed) { cachedAnomSeed = seed; anomCellCache.clear(); }
  const key = ((gx + 32768) << 16) | ((gy + 32768) & 0xffff);
  if (anomCellCache.has(key)) return anomCellCache.get(key);

  const rng = mulberry32(hashGrid2D(gx, gy, 409));
  let res = null;
  if (rng() < 0.68) {
    const cx = (gx + 0.28 + rng() * 0.44) * ANOM_CELL_M;
    const cy = (gy + 0.28 + rng() * 0.44) * ANOM_CELL_M;
    const latY = getSwirledLatY(cx, cy);
    // Внутри стартовой зоны и в бесконечных полюсах отдельные локальные пятна не спавнятся
    if (Math.hypot(cx, cy) > STARTER_SAFE_RADIUS_M + 125 && latY > -1180 && latY < 1180) {
      const baseT = getContinuousLatTemp(latY);
      const moist = perlin2D(cx * 0.0032 - 23.5, cy * 0.0032 + 31.2, 521);
      const pool = [];
      if (baseT < -14) pool.push({ kind: 'cryo_crystals', weight: 38 });
      if (baseT > 16) pool.push({ kind: 'magma_rifts', weight: 30 });
      if (baseT > 4 && moist < 0.45) pool.push({ kind: 'scorched_wasteland', weight: 28 });
      if (baseT > -8 && baseT < 26 && moist > 0.38) pool.push({ kind: 'toxic_forest', weight: 28 });
      if (baseT > -2 && moist > 0.42) pool.push({ kind: 'acid_swamp', weight: 26 });
      pool.push({ kind: 'red_meadow', weight: 22 });

      const picked = weightedPick(pool, rng);
      if (picked) {
        const radius = Number((54 + rng() * 38).toFixed(1)); // <= 92 м -> с шумом ±15% <= 106 м < 0.24*460 -> гарантия зазора >= 36 м!
        res = {
          kind: picked.kind, cx: Number(cx.toFixed(1)), cy: Number(cy.toFixed(1)),
          radius, salt: ((gx * 73) ^ (gy * 199)) & 1023,
        };
      }
    }
  }
  anomCellCache.set(key, res);
  return res;
}

function evalLocalAnomalyAt(x, y) {
  const gx = Math.floor(x / ANOM_CELL_M), gy = Math.floor(y / ANOM_CELL_M);
  const cell = getLocalAnomCell(gx, gy);
  if (!cell) return null;
  const dist = Math.hypot(x - cell.cx, y - cell.cy);
  if (dist > cell.radius * 1.18) return null;
  const warp = (perlin2D(x * 0.014 + cell.salt * 0.13, y * 0.014 - cell.salt * 0.11, 193) - 0.5) * 0.28;
  const effR = cell.radius * (1 + warp);
  const edgeDist = effR - dist;
  if (edgeDist <= 0) return null;
  const blendW = clamp(28 + cell.radius * 0.30, 28, 52);
  return {
    kind: cell.kind,
    weight: smoothstep(0, blendW, edgeDist),
    centerFrac: clamp(edgeDist / Math.max(1, effR), 0, 1),
    radius: cell.radius,
  };
}

/* DUAL_EXIT_TAPERED_CLIFFS_V1 */
function evaluateCliffRaw(x, y, h, blastedCliffs = null) {
  let bestThr = CLIFF_THRESHOLDS[0], bestIdx = 0, minAbs = Infinity;
  for (let i = 0; i < CLIFF_THRESHOLDS.length; i++) {
    const d = Math.abs(h - CLIFF_THRESHOLDS[i]);
    if (d < minAbs) { minAbs = d; bestThr = CLIFF_THRESHOLDS[i]; bestIdx = i; }
  }
  const level = getElevationLevel(h);
  if (minAbs > 0.115) {
    return {
      h, level, nearCliff: false, isCliffWall: false, isPass: false, isBlasted: false,
      distM: 99, halfW: CLIFF_HALF_WIDTH_M, effHalfW: 0, cliffStrength: 0, side: 0,
      threshold: bestThr, lowLevel: bestIdx, highLevel: bestIdx + 1, gx: 0, gy: 0, gMag: 0,
    };
  }
  const eps = 1.4;
  const gx = (rawElevationAt(x + eps, y) - rawElevationAt(x - eps, y)) / (2 * eps);
  const gy = (rawElevationAt(x, y + eps) - rawElevationAt(x, y - eps)) / (2 * eps);
  const gMag = Math.hypot(gx, gy);
  const distM = minAbs / Math.max(0.0014, gMag);

  // Неравномерная естественная толщина скал (2.1..4.2 м)
  const thickNoise = perlin2D(x * 0.032 + 9.4, y * 0.032 - 6.1, 919);
  const halfW = 1.15 + thickNoise * 1.10 + bestIdx * 0.14;

  // Плавный радиус подрыва скалы
  let isBlasted = false, blastFade = 1.0;
  if (blastedCliffs?.length) {
    for (let i = 0; i < blastedCliffs.length; i++) {
      const b = blastedCliffs[i];
      const bd = Math.hypot(x - b.x, y - b.y);
      if (bd <= b.r) { isBlasted = true; blastFade = 0; break; }
      if (bd < b.r + 1.4) blastFade = Math.min(blastFade, smoothstep(b.r, b.r + 1.4, bd));
    }
  }

  // Математическая гарантия минимум 2 противоположных выходов из ЛЮБОГО замкнутого кольца/холма:
  // угол градиента θ проходит все 360° вдоль любого кольца, поэтому cos(2*(θ - rot)) достигает +1
  // ровно в двух противоположных секторах каждого кольца (rot и rot + π), а медленный шум rot задаёт уникальную ориентацию!
  const gradAng = Math.atan2(gy, gx);
  const rotNoise = perlin2D(x * 0.0065 + 13.1 + bestIdx * 3.7, y * 0.0065 - 7.7 - bestIdx * 2.3, 619) * Math.PI;
  const dualAxis = Math.cos(2 * (gradAng - rotNoise)); // +1 на двух противоположных сторонах каждого кольца
  const dualExitFade = 1 - smoothstep(0.42, 0.74, dualAxis);

  // Дополнительные природные проходы на длинных хребтах + пологие склоны
  const passNoise = perlin2D(x * 0.022 + 41.3, y * 0.022 - 19.7, 613);
  const extraPassFade = 1 - smoothstep(0.56, 0.76, passNoise);
  const slopeFade = smoothstep(0.0034, 0.0064, gMag);

  const cliffStrength = clamp(slopeFade * dualExitFade * extraPassFade * blastFade, 0, 1);
  const effHalfW = halfW * cliffStrength;
  const isPass = !isBlasted && cliffStrength < 0.28;
  const side = h >= bestThr ? 1 : -1;
  const isCliffWall = !isPass && !isBlasted && distM <= effHalfW;

  return {
    h, level, nearCliff: distM <= halfW + 1.5, isCliffWall, isPass, isBlasted,
    distM, halfW, effHalfW, cliffStrength, side, threshold: bestThr, lowLevel: bestIdx, highLevel: bestIdx + 1,
    gx, gy, gMag,
  };
}
function sampleWorldField(x, y, blastedCliffs = null) {
  const latY = getSwirledLatY(x, y);
  const { h, cont } = rawElevationParts(x, y);
  const level = getElevationLevel(h);

  // Плавный высотный градиент температуры (без резкого ступенчатого скачка!)
  const elevTempDelta = h < 0.24 ? lerp(3.0, 0, smoothstep(0, 0.24, h)) : -smoothstep(0.36, 1.38, h) * 30.0;
  const climNoise = (perlin2D(x * 0.0024 + 19.1, y * 0.0024 - 11.4, 419) - 0.5) * 24;
  let baseTemp = getContinuousLatTemp(latY) + climNoise + elevTempDelta;

  const d0 = Math.hypot(x, y);
  if (d0 < 120) {
    const t0 = smoothstep(120, 48, d0);
    baseTemp = baseTemp * (1 - t0);
  }

  // Плавная влажность (0..1)
  let moisture = perlin2D(x * 0.0030 - 23.5, y * 0.0030 + 31.2, 521);
  moisture += smoothstep(0.28, 0.0, h) * 0.24;
  moisture -= smoothstep(0.75, 1.25, h) * 0.18;
  moisture -= smoothstep(24, 52, baseTemp) * 0.55;
  moisture -= smoothstep(-32, -85, baseTemp) * 0.45;
  moisture = clamp(moisture, 0, 1);

  // Бесконечные северная полярная пустошь и южный магматический биом + рост минимального ветра
  const northPoleFrac = smoothstep(-1180, -2550, latY);
  const southMagmaFrac = smoothstep(1180, 2650, latY);
  const highElevWind = smoothstep(0.68, 1.35, h);
  const minWindFrac = clamp(Math.max(northPoleFrac, southMagmaFrac, highElevWind * 0.58), 0, 1);
  const minWindMs = Number((minWindFrac * STORM_MAX_WIND_MS).toFixed(1));
  const polarStorm = Number(clamp(Math.max(northPoleFrac, highElevWind * smoothstep(-12, -36, baseTemp) * 0.72), 0, 1).toFixed(2));
  const southStorm = Number(southMagmaFrac.toFixed(2));

  // Непересекающиеся локальные образования (очаги с гарантированным зазором >= 36 м)
  const anom = evalLocalAnomalyAt(x, y);
  let toxLevel = 0, acidLevel = 0, acidRain = false, dustLevel = 0, radLevel = 0;
  let cryoIntensity = northPoleFrac * 0.55;
  let magmaIntensity = southMagmaFrac > 0.01 ? clamp(0.45 + southMagmaFrac * 0.55, 0, 1) * smoothstep(1120, 1260, latY) : 0;
  let anomCenterFrac = Math.max(northPoleFrac, southMagmaFrac);

  if (anom) {
    const w = anom.weight;
    anomCenterFrac = Math.max(anomCenterFrac, anom.centerFrac);
    if (anom.kind === 'toxic_forest') toxLevel = Number((w * (1.2 + anom.centerFrac * 6.8)).toFixed(2));
    else if (anom.kind === 'acid_swamp') { acidLevel = Number((w * (1.2 + anom.centerFrac * 6.8)).toFixed(2)); acidRain = w > 0.30; }
    else if (anom.kind === 'scorched_wasteland') dustLevel = Number((w * (1.2 + anom.centerFrac * 8.8)).toFixed(2));
    else if (anom.kind === 'red_meadow') radLevel = Number((w * (2.0 + anom.centerFrac * 23.0)).toFixed(2));
    else if (anom.kind === 'cryo_crystals') cryoIntensity = Math.max(cryoIntensity, w * (0.45 + anom.centerFrac * 0.55));
    else if (anom.kind === 'magma_rifts') magmaIntensity = Math.max(magmaIntensity, w * (0.45 + anom.centerFrac * 0.55));
  }

  // Температура с учётом аномалий и точных капов (-150°C на севере, +800°C на юге)
  let tempOffset = baseTemp;
  if (cryoIntensity > 0.05) tempOffset -= cryoIntensity * 65;
  if (magmaIntensity > 0.05 && latY < 1220) tempOffset += magmaIntensity * 48;
  tempOffset = clamp(tempOffset, -165, 785);

  // ВСЕ водоёмы только при h < 0! Огромные (континентальная впадина) = Море, компактные = Озеро; в магме = Лавовые лужи
  const basinDepthM = h < 0 ? Number((-h * BASIN_DEPTH_SCALE).toFixed(2)) : 0;
  const isLavaSea = h < 0 && (magmaIntensity >= 0.42 || latY >= 1220 || tempOffset >= 52);
  const seaDepthM = (h < 0 && !isLavaSea) ? basinDepthM : 0;
  const isHugeSea = seaDepthM > 0 && (cont < -0.26 || h < -0.22);
  const waterQuality = isLavaSea ? 'lava'
    : acidLevel >= 1.4 ? 'acid'
    : toxLevel >= 1.4 ? 'toxic'
    : radLevel >= 3.0 ? 'radioactive'
    : isHugeSea ? 'salty' : 'dirty';

  // Эмерджентный биом
  let primaryId = 'meadow';
  if (isLavaSea) primaryId = 'magma_rifts';
  else if (seaDepthM > 0) primaryId = isHugeSea ? 'sea' : 'meadow';
  else if (magmaIntensity >= 0.44 || latY >= 1240) primaryId = 'magma_rifts';
  else if (northPoleFrac >= 0.35 || tempOffset <= -56) primaryId = 'polar_wasteland';
  else if (cryoIntensity >= 0.44) primaryId = 'cryo_crystals';
  else if (radLevel >= 3.5) primaryId = 'red_meadow';
  else if (acidLevel >= 2.2) primaryId = 'acid_swamp';
  else if (toxLevel >= 2.2) primaryId = 'toxic_forest';
  else if (dustLevel >= 2.6) primaryId = 'scorched_wasteland';
  else if (level >= 4 && tempOffset <= -6) primaryId = 'snow_peaks';
  else if (tempOffset <= -28) primaryId = 'permafrost';
  else if (tempOffset <= -11) primaryId = 'tundra';
  else if (level >= 3) primaryId = 'highlands';
  else if (tempOffset >= 19 && moisture < 0.38) primaryId = 'desert';
  else if (tempOffset >= 11 && moisture >= 0.54) primaryId = 'jungle';
  else if (level === 0 && moisture >= 0.58 && tempOffset > -5) primaryId = 'swamp';
  else if (level === 2 && moisture < 0.44) primaryId = 'rocky';
  else if (moisture >= 0.48 && tempOffset < 14) primaryId = 'forest';
  else primaryId = 'meadow';

  // Плавный цвет грунта + разнообразие обычной земли (трава, песок, земля, камень)
  const coldT = smoothstep(-5, -36, tempOffset);
  const hotT = smoothstep(9, 34, tempOffset);
  const nGrassVar = perlin2D(x * 0.022 + 3.1, y * 0.022 - 4.7, 631);
  const nSoil = perlin2D(x * 0.026 - 14.2, y * 0.026 + 8.9, 653);
  const nSand = perlin2D(x * 0.021 + 27.4, y * 0.021 + 12.1, 677);
  const nStone = perlin2D(x * 0.028 - 9.3, y * 0.028 - 22.5, 691);

  const cLushGrass = mixRgb([88, 126, 58], [52, 92, 48], nGrassVar);
  const cDryGrass  = mixRgb([124, 134, 72], [102, 114, 62], nGrassVar);
  let rgb = mixRgb(cDryGrass, cLushGrass, smoothstep(0.24, 0.76, moisture));

  // Разнообразие обычной земли: проплешины земли, песчаные полянки и выходы камня
  const soilPatch = smoothstep(0.58, 0.80, nSoil) * (1 - coldT * 0.75) * (1 - hotT * 0.5);
  const sandPatch = smoothstep(0.62, 0.84, nSand) * smoothstep(0.75, 0.20, moisture) * (1 - coldT * 0.8);
  const stonePatch = smoothstep(0.64, 0.86, nStone) * (0.45 + smoothstep(0.35, 1.0, h) * 0.55);
  if (soilPatch > 0.01) rgb = mixRgb(rgb, [106, 86, 62], soilPatch * 0.65);
  if (sandPatch > 0.01) rgb = mixRgb(rgb, [186, 164, 114], sandPatch * 0.62);
  if (stonePatch > 0.01) rgb = mixRgb(rgb, [118, 122, 126], stonePatch * 0.58);

  if (h < 0.24 && moisture > 0.50) {
    rgb = mixRgb(rgb, [64, 82, 52], smoothstep(0.24, 0.04, h) * smoothstep(0.50, 0.84, moisture) * 0.68);
  }
  if (hotT > 0.01) {
    const warmCol = mixRgb([210, 174, 110], [42, 102, 56], smoothstep(0.24, 0.72, moisture));
    rgb = mixRgb(rgb, warmCol, hotT);
  }
  if (coldT > 0.01) {
    const iceCol = mixRgb([184, 210, 228], [218, 236, 248], smoothstep(-36, -85, tempOffset));
    rgb = mixRgb(rgb, iceCol, coldT);
  }

  // ПЛАВНАЯ высотная тонировка по непрерывному h (никаких резких цветовых ступенек на перевалах!)
  const rockElevK = smoothstep(0.50, 1.05, h);
  if (rockElevK > 0.01) rgb = mixRgb(rgb, [120, 128, 136], rockElevK * 0.48);
  const peakSnowK = smoothstep(0.98, 1.24, h);
  if (peakSnowK > 0.01) rgb = mixRgb(rgb, tempOffset < 6 ? [226, 238, 248] : [132, 120, 112], peakSnowK * 0.76);

  // Песчаная береговая кромка у обычных озёр и морей
  if (h >= 0 && h < 0.045 && !isLavaSea && tempOffset > -14 && magmaIntensity < 0.35) {
    rgb = mixRgb(rgb, [198, 178, 128], smoothstep(0.045, 0.0, h) * 0.72);
  }

  // Плавное наложение локальных аномалий
  if (toxLevel > 0.05) rgb = mixRgb(rgb, [76, 56, 94], clamp(toxLevel / 6.5, 0, 1) * 0.78);
  if (acidLevel > 0.05) rgb = mixRgb(rgb, [86, 108, 32], clamp(acidLevel / 6.5, 0, 1) * 0.80);
  if (dustLevel > 0.05) rgb = mixRgb(rgb, [84, 72, 64], clamp(dustLevel / 8.0, 0, 1) * 0.74);
  if (radLevel > 0.05) rgb = mixRgb(rgb, [148, 92, 38], clamp(radLevel / 18.0, 0, 1) * 0.80);
  if (cryoIntensity > 0.05) rgb = mixRgb(rgb, [94, 168, 212], clamp(cryoIntensity, 0, 1) * 0.78);
  if (magmaIntensity > 0.05) rgb = mixRgb(rgb, [72, 54, 56], clamp(magmaIntensity, 0, 1) * 0.86);

  const cliff = evaluateCliffRaw(x, y, h, blastedCliffs);
  const seaUid = seaDepthM > 0 ? `basin_${Math.floor(x / 180)}_${Math.floor(y / 180)}` : null;

  return {
    latY, h, cont, level, cliff, primaryId,
    rgb: [Math.round(clamp(rgb[0], 0, 255)), Math.round(clamp(rgb[1], 0, 255)), Math.round(clamp(rgb[2], 0, 255))],
    baseTemp: Number(baseTemp.toFixed(1)),
    tempOffset: Number(tempOffset.toFixed(1)),
    moisture: Number(moisture.toFixed(2)),
    toxLevel, acidLevel, acidRain, dustLevel, radLevel,
    cryoIntensity: Number(cryoIntensity.toFixed(2)),
    magmaIntensity: Number(magmaIntensity.toFixed(2)),
    polarStorm, southStorm, minWindMs,
    basinDepthM, seaDepthM, isHugeSea, isLavaSea, waterQuality, seaUid,
    magmaCoreFrac: magmaIntensity,
    depth: Number(anomCenterFrac.toFixed(2)),
    sizePower: Number(clamp(0.65 + anomCenterFrac * 0.75 + Math.max(0, level - 1) * 0.14, 0.65, 1.55).toFixed(2)),
  };
}

function rollYieldRanges(ranges, rng = Math.random) {
  const out = {};
  if (!ranges) return out;
  for (const [id, r] of Object.entries(ranges)) out[id] = Array.isArray(r) ? randKg(rng, r[0], r[1]) : Number(r);
  return out;
}

function sumYieldValues(yields) {
  let s = 0;
  for (const v of Object.values(yields || {})) s += Number(v) || 0;
  return Number(s.toFixed(2));
}

export function computeCropGrowthFactor(localTemp, localLight, hourOfDay, spec = {}) {
  const L = CONFIG.LIGHT || { CROP_MIN_LIGHT: 0.51, CROP_REST_START_HOUR: 19, CROP_REST_END_HOUR: 5 };
  const optMin = spec.optTemp?.[0] ?? spec.tempMin ?? 6, optMax = spec.optTemp?.[1] ?? spec.tempMax ?? 42;
  const stopLow = spec.stopTemp?.[0] ?? spec.stopLow ?? 0, stopHigh = spec.stopTemp?.[1] ?? spec.stopHigh ?? 58;
  const deathLow = spec.deathLow ?? -10, minLight = spec.minLight ?? L.CROP_MIN_LIGHT;
  if (localTemp < deathLow) return { rate: 0, freezingToDeath: true, reason: 'Вымерзание (<-10°C)' };
  if (spec.restsAtNight !== false && (hourOfDay >= L.CROP_REST_START_HOUR || hourOfDay < L.CROP_REST_END_HOUR)) return { rate: 0, freezingToDeath: false, reason: 'Ночной отдых (19:00–05:00)' };
  if (localLight < minLight) return { rate: 0, freezingToDeath: false, reason: `Мало света (<${Math.round(minLight * 100)}%)` };
  if (localTemp <= stopLow || localTemp >= stopHigh) return { rate: 0, freezingToDeath: false, reason: localTemp <= stopLow ? 'Слишком холодно' : 'Слишком жарко' };
  if (localTemp >= optMin && localTemp <= optMax) return { rate: 1.0, freezingToDeath: false, reason: 'Оптимум (100%)' };
  if (localTemp < optMin) return { rate: (localTemp - stopLow) / Math.max(1, optMin - stopLow), freezingToDeath: false, reason: 'Замедлен (прохладно)' };
  return { rate: (stopHigh - localTemp) / Math.max(1, stopHigh - optMax), freezingToDeath: false, reason: 'Замедлен (жарко)' };
}

const SOLID_NODE_KINDS = new Set(['tree', 'thick_tree', 'dead_tree', 'charcoal_log', 'boulder', 'vein', 'cactus']);
const PASSABLE_STRUCT_KINDS = new Set(['dome', 'composite_dome', 'wood_canopy', 'sleeping_bag', 'campfire']);

export class World {
  constructor() { this._timeRef = null; this.reset(); }

  reset() {
    this.chunks = new Map();
    this.ponds = [];
    this.seaPonds = new Map();
    this.blastedCliffs = [];
    this.lootDrops = [];
    this.plantedBushes = [];
    this.mapMarkers = [];
    this.fogCells = new Set();
    this.fogRevealedRects = [];
    this.fogRevealedCircles = [];
    this._lastFogX = 1e9; this._lastFogY = 1e9;
    this._treeCheckAccumMin = 0;
  }

  bumpIds() {
    let maxW = worldIdSeq, maxM = markerIdSeq;
    for (const ch of this.chunks.values()) for (const n of (ch.nodes || [])) maxW = Math.max(maxW, parseTailNum(n.id));
    for (const p of this.plantedBushes) maxW = Math.max(maxW, parseTailNum(p.id));
    for (const d of this.lootDrops) maxW = Math.max(maxW, parseTailNum(d.id));
    for (const m of this.mapMarkers) maxM = Math.max(maxM, parseTailNum(m.id));
    worldIdSeq = Math.max(worldIdSeq + 100, maxW + 1);
    markerIdSeq = Math.max(markerIdSeq + 100, maxM + 1);
  }

  chunkKey(cx, cy) { return `${cx},${cy}`; }
  fogCellKey(fx, fy) { return `${fx},${fy}`; }

  revealFogCircle(x, y, radiusM) {
    const r = Math.max(10, Math.min(20000, Number(radiusM) || 100));
    this.fogRevealedCircles = (this.fogRevealedCircles || []).filter(c => Math.hypot(c.x - x, c.y - y) + c.r > r);
    this.fogRevealedCircles.push({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), r: Math.round(r) });
  }

  revealFogAround(x, y, radiusM = CONFIG.FOG_REVEAL_RADIUS_M || 22, force = false) {
    if (radiusM > 140) { this.revealFogCircle(x, y, radiusM); return true; }
    if (!force && Math.hypot(x - this._lastFogX, y - this._lastFogY) < 2.2) return false;
    this._lastFogX = x; this._lastFogY = y;
    const cellM = CONFIG.FOG_CELL_M || 8, rC = Math.ceil(radiusM / cellM);
    const fx0 = Math.floor(x / cellM), fy0 = Math.floor(y / cellM);
    let added = false;
    for (let dx = -rC; dx <= rC; dx++) for (let dy = -rC; dy <= rC; dy++) {
      if (Math.hypot((fx0 + dx + 0.5) * cellM - x, (fy0 + dy + 0.5) * cellM - y) <= radiusM + cellM * 0.55) {
        const k = this.fogCellKey(fx0 + dx, fy0 + dy);
        if (!this.fogCells.has(k)) { this.fogCells.add(k); added = true; }
      }
    }
    return added;
  }

  getWorldBounds() { return { minY: -2600, maxY: 2600, heightM: 5200 }; }

  revealFogRect(minX, minY, maxX, maxY) {
    this.fogRevealedRects.push({
      minX: Math.min(minX, maxX), minY: Math.min(minY, maxY),
      maxX: Math.max(minX, maxX), maxY: Math.max(minY, maxY),
    });
  }

  isFogRevealed(wx, wy) {
    for (let i = 0; i < (this.fogRevealedCircles || []).length; i++) {
      const c = this.fogRevealedCircles[i];
      const dx = wx - c.x, dy = wy - c.y;
      if (dx * dx + dy * dy <= c.r * c.r) return true;
    }
    for (let i = 0; i < (this.fogRevealedRects || []).length; i++) {
      const r = this.fogRevealedRects[i];
      if (wx >= r.minX && wx <= r.maxX && wy >= r.minY && wy <= r.maxY) return true;
    }
    const cellM = CONFIG.FOG_CELL_M || 8;
    return this.fogCells.has(this.fogCellKey(Math.floor(wx / cellM), Math.floor(wy / cellM)));
  }

  seedFogFromExploredChunks() {
    const sub = Math.max(1, Math.round((CONFIG.CHUNK_SIZE_M || 24) / (CONFIG.FOG_CELL_M || 8)));
    for (const key of this.chunks.keys()) {
      const [cx, cy] = key.split(',').map(Number);
      for (let dx = 0; dx < sub; dx++) for (let dy = 0; dy < sub; dy++) this.fogCells.add(this.fogCellKey(cx * sub + dx, cy * sub + dy));
    }
  }

  // ===== ВЫСОТЫ, СКАЛЫ, ПОДРЫВ И КОЛЛАЙДЕРЫ ОБЪЕКТОВ =====
  getElevationAt(x, y) {
    return evaluateCliffRaw(x, y, rawElevationAt(x, y), this.blastedCliffs);
  }

  isCliffBlasted(x, y) {
    for (let i = 0; i < (this.blastedCliffs || []).length; i++) {
      const b = this.blastedCliffs[i];
      if (Math.hypot(x - b.x, y - b.y) <= b.r) return true;
    }
    return false;
  }

  blastCliffAt(x, y, radiusM = 5.0) {
    const info = this.getElevationAt(x, y);
    if (!info.nearCliff && !info.isCliffWall) return { ok: false, error: 'Наведите на скалу (границу перепада высот)!' };
    if (info.isPass || info.isBlasted) return { ok: false, error: 'Здесь уже есть склон / проход!' };
    this.blastedCliffs = this.blastedCliffs || [];
    this.blastedCliffs.push({ x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), r: radiusM });
    return { ok: true, x, y, radiusM };
  }

  constrainMovementByCliffs(oldX, oldY, newX, newY) {
    const oldE = this.getElevationAt(oldX, oldY);
    const newE = this.getElevationAt(newX, newY);
    const midE = this.getElevationAt((oldX + newX) * 0.5, (oldY + newY) * 0.5);

    const oldDry = oldE.level >= 0, newDry = newE.level >= 0;
    const levelChanged = oldDry && newDry && oldE.level !== newE.level;
    const hitNewWall = newE.isCliffWall || (levelChanged && !newE.isPass && !newE.isBlasted && !midE.isPass && !midE.isBlasted);

    if (!hitNewWall) return { x: newX, y: newY, hitCliff: false };
    if (oldE.isCliffWall && newE.isCliffWall && newE.distM > oldE.distM) return { x: newX, y: newY, hitCliff: false };

    const ref = newE.gMag > 0.0005 ? newE : (oldE.gMag > 0.0005 ? oldE : midE);
    if (ref.gMag > 0.0005) {
      const nx = ref.gx / ref.gMag, ny = ref.gy / ref.gMag;
      const tx = -ny, ty = nx;
      const dx = newX - oldX, dy = newY - oldY;
      const proj = dx * tx + dy * ty;
      const sx = oldX + tx * proj, sy = oldY + ty * proj;
      const sE = this.getElevationAt(sx, sy);
      const sSameLvl = !(oldDry && sE.level >= 0 && sE.level !== oldE.level && !sE.isPass && !sE.isBlasted);
      if (!sE.isCliffWall && sSameLvl) return { x: sx, y: sy, hitCliff: true };
    }
    return { x: oldX, y: oldY, hitCliff: true };
  }

  getNodeColliderRadius(node) {
    if (!node || !SOLID_NODE_KINDS.has(node.kind)) return 0;
    if (typeof node.colRadius === 'number') return node.colRadius;
    if (node.kind === 'thick_tree') return node.trunkRadius || 0.34;
    return Number(((node.radius || 0.7) * 0.5).toFixed(2));
  }

  constrainMovementByObjects(oldX, oldY, newX, newY, structures = null, actorRadius = 0.24, opts = {}) {
    let rx = newX, ry = newY, hitObj = false;
    const ignoreStructId = opts.ignoreStructId || null;

    const pushFromCircle = (cx, cy, colR) => {
      if (colR <= 0.02) return;
      const minDist = colR + actorRadius;
      const dx = rx - cx, dy = ry - cy, dist = Math.hypot(dx, dy);
      if (dist >= minDist) return;
      // Если уже внутри коллайдера и движемся наружу — не запираем
      const oldDist = Math.hypot(oldX - cx, oldY - cy);
      if (oldDist < minDist - 0.04 && dist > oldDist) return;
      hitObj = true;
      if (dist > 0.0005) {
        rx = cx + (dx / dist) * minDist;
        ry = cy + (dy / dist) * minDist;
      } else {
        const odx = oldX - cx, ody = oldY - cy, od = Math.hypot(odx, ody) || 1;
        rx = cx + (odx / od) * minDist;
        ry = cy + (ody / od) * minDist;
      }
    };

    const nearNodes = this.getVisibleNodes(rx, ry, 4.5, 4.5);
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < nearNodes.length; i++) {
        const n = nearNodes[i];
        const cr = this.getNodeColliderRadius(n);
        if (cr > 0) pushFromCircle(n.x, n.y, cr);
      }
      if (structures?.structures) {
        for (let i = 0; i < structures.structures.length; i++) {
          const s = structures.structures[i];
          if (!s.built || s.id === ignoreStructId || PASSABLE_STRUCT_KINDS.has(s.kind)) continue;
          if (Math.abs(s.x - rx) > s.radius + 2.5 || Math.abs(s.y - ry) > s.radius + 2.5) continue;
          const def = STRUCTURE_DEFS[s.kind];
          if (def?.isShelter && opts.allowShelters) continue;
          pushFromCircle(s.x, s.y, Math.max(0.22, (s.radius || 0.7) * 0.5));
        }
      }
    }
    return { x: rx, y: ry, hitObj };
  }

  isMountainBarrierAt() { return false; }
  constrainMovementByMountains(_oldX, _oldY, newX, newY) { return { x: newX, y: newY, hitBarrier: false }; }

  // ===== БИОМЫ И ПОЛЯ СРЕДЫ =====
  getBiomeBlendAt(x, y, _forMap = false) {
    const f = sampleWorldField(x, y, this.blastedCliffs);
    return {
      primaryId: f.primaryId, rgb: f.rgb, isBarrier: false, barrierFrac: 0,
      latY: f.latY, h: f.h, level: f.level, cliff: f.cliff,
      seaDepthM: f.seaDepthM, isHugeSea: f.isHugeSea, isLavaSea: f.isLavaSea,
      basinDepthM: f.basinDepthM, waterQuality: f.waterQuality,
      seaEdgeDistM: f.seaDepthM > 0 ? 16 + f.seaDepthM : (f.h >= 0 && f.h < 0.05 ? 16 - f.h * BASIN_DEPTH_SCALE : 0),
      seaUid: f.seaUid, magmaCoreFrac: f.magmaCoreFrac, polarStorm: f.polarStorm,
      southStorm: f.southStorm, minWindMs: f.minWindMs, depth: f.depth, sizePower: f.sizePower,
    };
  }

  getBiomeIdAt(cx, cy) {
    const s = CONFIG.CHUNK_SIZE_M;
    return sampleWorldField((cx + 0.5) * s, (cy + 0.5) * s, this.blastedCliffs).primaryId;
  }

  getBiomeSampleAt(x, y, hourOfDay = 12) {
    const f = sampleWorldField(x, y, this.blastedCliffs);
    const biome = REGISTRY.get('biomes', f.primaryId) || REGISTRY.get('biomes', 'meadow') || { id: 'meadow', name: 'Поляна', tempOffset: 0 };
    let tempOffset = f.tempOffset;
    const baseTempOffset = tempOffset;
    if (biome.tempDayExtra) tempOffset += biome.tempDayExtra * Math.max(0, Math.sin(((hourOfDay - 6) / 24) * Math.PI * 2));
    if (biome.tempSwing) tempOffset += Math.sin(((hourOfDay - 9) / 24) * Math.PI * 2) * (biome.tempSwing * 0.5);

    const elevWindBonus = f.level <= 0 ? 0.90 : f.level === 1 ? 1.0 : f.level === 2 ? 1.22 : f.level === 3 ? 1.50 : 1.95;
    const windMult = Number(Math.min(3.2, (biome.windMult ?? 1.0) * elevWindBonus + Math.max(f.polarStorm, f.southStorm) * 0.9).toFixed(2));

    return {
      biomeId: biome.id, biome,
      h: Number(f.h.toFixed(3)), level: f.level,
      elevName: ELEVATION_LEVEL_NAMES[String(f.level)] || 'Равнина',
      depth: f.depth, sizePower: f.sizePower, baseTempOffset,
      tempOffset: Number(tempOffset.toFixed(1)),
      humidity: f.moisture, windMult,
      minWindMs: f.minWindMs,
      isExtreme: Boolean(biome.isExtreme || f.polarStorm >= 0.35 || f.southStorm >= 0.35 || f.magmaIntensity >= 0.40 || f.cryoIntensity >= 0.40 || tempOffset <= -32 || tempOffset >= 34),
      dustLevel: f.dustLevel, toxLevel: f.toxLevel, acidLevel: f.acidLevel, radLevel: f.radLevel, acidRain: f.acidRain,
      polarStorm: f.polarStorm, southStorm: f.southStorm,
      cryoIntensity: f.cryoIntensity, magmaIntensity: f.magmaIntensity,
      isBarrier: false, seaDepthM: f.seaDepthM, isHugeSea: f.isHugeSea, isLavaSea: f.isLavaSea, magmaCoreFrac: f.magmaCoreFrac,
    };
  }

  getBiomeSampleFast(x, y, hourOfDay = 12, cacheOwner = null) {
    if (!cacheOwner || typeof cacheOwner !== 'object') return this.getBiomeSampleAt(x, y, hourOfDay);
    if (!this._bioCacheMap) this._bioCacheMap = new WeakMap();
    const seed = CONFIG.WORLD_SEED || 1337;
    let c = this._bioCacheMap.get(cacheOwner);
    if (!c || c.seed !== seed || Math.abs(c.x - x) > 0.05 || Math.abs(c.y - y) > 0.05) {
      c = { seed, x, y, sample: this.getBiomeSampleAt(x, y, hourOfDay) };
      this._bioCacheMap.set(cacheOwner, c);
      return c.sample;
    }
    const base = c.sample, biome = base.biome;
    if (!biome?.tempDayExtra && !biome?.tempSwing) return base;
    let t = base.baseTempOffset ?? base.tempOffset;
    if (biome.tempDayExtra) t += biome.tempDayExtra * Math.max(0, Math.sin(((hourOfDay - 6) / 24) * Math.PI * 2));
    if (biome.tempSwing) t += Math.sin(((hourOfDay - 9) / 24) * Math.PI * 2) * (biome.tempSwing * 0.5);
    return { ...base, tempOffset: Number(t.toFixed(1)) };
  }

  getBiomeAtWorldPos(x, y) { return this.getBiomeSampleAt(x, y).biome; }

  getSeaDepthAt(x, y) {
    const f = sampleWorldField(x, y, this.blastedCliffs);
    if (f.isLavaSea) return { depthM: 0, lavaDepthM: f.basinDepthM, seaUid: null, edgeDistM: 0, waterQuality: 'lava', isHugeSea: false };
    return {
      depthM: f.seaDepthM, lavaDepthM: 0, seaUid: f.seaUid,
      edgeDistM: f.seaDepthM > 0 ? 16 + f.seaDepthM : 0,
      waterQuality: f.waterQuality, isHugeSea: f.isHugeSea,
    };
  }

  computeInitialIceCm(x, y, waterQuality = 'dirty', time = null) {
    if (waterQuality === 'lava') return 0;
    const freezeT = CONFIG.WATER?.ICE_FREEZE_TEMP_C ?? 0;
    const thickT = CONFIG.WATER?.ICE_THICK_TEMP_C ?? -6;
    const effFreeze = waterQuality === 'salty' ? freezeT - 3 : freezeT;
    const sample = this.getBiomeSampleAt(x, y, time?.hourOfDay ?? 12);
    const localT = time ? time.getAmbientTemp(sample.tempOffset || 0, sample.isExtreme) : (13.5 + (sample.tempOffset || 0));
    if (localT >= effFreeze) return 0;
    if (localT <= thickT) return Number(Math.min(35, Math.max(18, 18 + (thickT - localT) * 0.4)).toFixed(1));
    return Number(Math.min(9.2, Math.max(3.0, (effFreeze - localT) * 1.4)).toFixed(1));
  }

  getOrCreateSeaPondProxy(seaUid, x, y, wq = 'dirty', isHuge = false) {
    let p = this.seaPonds.get(seaUid);
    const wLabel = wq === 'lava' ? 'Лавовая лужа' : (isHuge || wq === 'salty') ? 'Море (солёная вода)' : wq === 'toxic' ? 'Токсичное озеро' : wq === 'acid' ? 'Кислотное озеро' : wq === 'radioactive' ? 'Радиоактивное озеро' : 'Озеро';
    if (!p) {
      const iceCm = this.computeInitialIceCm(x, y, wq, this._timeRef);
      p = { id: `sea_${seaUid}`, isSea: true, seaUid, kind: 'pond', name: wLabel, iconKey: 'pond', x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), radius: 12, waterQuality: wq, isLava: wq === 'lava', iceThicknessCm: iceCm, iceHoles: [] };
      this.seaPonds.set(seaUid, p);
    } else { p.x = Number(x.toFixed(2)); p.y = Number(y.toFixed(2)); p.name = wLabel; }
    return p;
  }

  getSeaPondProxyAt(x, y) {
    const f = sampleWorldField(x, y, this.blastedCliffs);
    if (f.isLavaSea) {
      return { id: `lava_${Math.floor(x / 60)}_${Math.floor(y / 60)}`, isSea: true, kind: 'pond', name: 'Лавовая лужа', iconKey: 'pond', x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), radius: 8, waterQuality: 'lava', isLava: true, iceThicknessCm: 0, iceHoles: [] };
    }
    return (f.seaUid && f.seaDepthM > 0) ? this.getOrCreateSeaPondProxy(f.seaUid, x, y, f.waterQuality, f.isHugeSea) : null;
  }

  computeSeaShoreAt(x, y) {
    const h = rawElevationAt(x, y);
    if (h < 0 || h > 0.08) return null;
    const eps = 1.0;
    const gx = (rawElevationAt(x + eps, y) - rawElevationAt(x - eps, y)) / (2 * eps);
    const gy = (rawElevationAt(x, y + eps) - rawElevationAt(x, y - eps)) / (2 * eps);
    const gMag = Math.hypot(gx, gy);
    if (gMag < 0.001) return null;
    const dW = h / gMag;
    if (dW > 2.2) return null;
    const wx = x - (gx / gMag) * (dW + 0.8), wy = y - (gy / gMag) * (dW + 0.8);
    const s = this.getSeaDepthAt(wx, wy);
    if (!s.seaUid || s.depthM <= 0 || s.waterQuality === 'lava') return null;
    return {
      pond: this.getOrCreateSeaPondProxy(s.seaUid, wx, wy, s.waterQuality, s.isHugeSea),
      dist: Number(dW.toFixed(2)),
      rotationDeg: Math.round((Math.atan2(-gy, -gx) * 180) / Math.PI),
      waterQuality: s.waterQuality || 'dirty',
    };
  }

  addCustomMarker({ title, desc = '', iconKey = 'mk_cross', x, y, tracked = false, isDeathMarker = false }) {
    const m = { id: `mk_${markerIdSeq++}`, title: (title || 'Метка').trim(), desc: (desc || '').trim(), iconKey, x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), isAutoTent: false, tracked: Boolean(tracked), isDeathMarker: Boolean(isDeathMarker) };
    this.mapMarkers.push(m); return m;
  }
  removeMarker(id) { const idx = this.mapMarkers.findIndex(m => m.id === id); if (idx !== -1) this.mapMarkers.splice(idx, 1); }

  syncTentMarkers(structures) {
    const builtBases = structures.structures.filter(s => s.built && Boolean(REGISTRY.get('structures', s.kind)?.isSpawnPoint || s.kind === 'tent' || s.kind === 'dome' || s.kind === 'composite_dome'));
    const validIds = new Set(builtBases.map(t => t.id));
    this.mapMarkers = this.mapMarkers.filter(m => !m.isAutoTent || validIds.has(m.tentId));
    for (const t of builtBases) {
      const def = REGISTRY.get('structures', t.kind), cleanTitle = def?.name || t.name;
      const desc = (t.kind === 'dome' || t.kind === 'composite_dome') ? `Купольная база R=${t.radius.toFixed(1)} м (${t.powered ? 'питание EU ✓' : 'автономно / 0 EU'}).` : 'Укрытие и точка возрождения.';
      const ex = this.mapMarkers.find(m => m.isAutoTent && m.tentId === t.id);
      if (!ex) this.mapMarkers.push({ id: `mk_base_${t.id}`, tentId: t.id, isAutoTent: true, title: cleanTitle, desc, iconKey: 'mk_home', x: Number(t.x.toFixed(1)), y: Number(t.y.toFixed(1)) });
      else { ex.title = cleanTitle; ex.desc = desc; }
    }
  }

  ensureChunksAround(x, y, radiusChunks = 1, viewGuard = null) {
    const cx0 = Math.floor(x / CONFIG.CHUNK_SIZE_M), cy0 = Math.floor(y / CONFIG.CHUNK_SIZE_M), newlyCreated = [];
    for (let dx = -radiusChunks; dx <= radiusChunks; dx++) for (let dy = -radiusChunks; dy <= radiusChunks; dy++) {
      const cx = cx0 + dx, cy = cy0 + dy, key = this.chunkKey(cx, cy);
      if (!this.chunks.has(key)) {
        const biomeId = this.getBiomeIdAt(cx, cy), chunk = this.generateChunk(cx, cy, biomeId, viewGuard);
        this.chunks.set(key, chunk); newlyCreated.push({ cx, cy, biomeId, chunk });
      }
    }
    return newlyCreated;
  }

  stepChunkQueue(x, y, radiusChunks = 3, viewGuard = null, maxPerFrame = 1, budgetMs = 2.5) {
    const cx0 = Math.floor(x / CONFIG.CHUNK_SIZE_M), cy0 = Math.floor(y / CONFIG.CHUNK_SIZE_M);
    const missing = [];
    for (let dx = -radiusChunks; dx <= radiusChunks; dx++) for (let dy = -radiusChunks; dy <= radiusChunks; dy++) {
      const cx = cx0 + dx, cy = cy0 + dy, key = this.chunkKey(cx, cy);
      if (!this.chunks.has(key)) missing.push({ cx, cy, key, d2: dx * dx + dy * dy });
    }
    if (!missing.length) return [];
    missing.sort((a, b) => a.d2 - b.d2);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const newlyCreated = [];
    for (let i = 0; i < missing.length && i < maxPerFrame; i++) {
      const it = missing[i];
      const biomeId = this.getBiomeIdAt(it.cx, it.cy);
      const chunk = this.generateChunk(it.cx, it.cy, biomeId, viewGuard);
      this.chunks.set(it.key, chunk);
      newlyCreated.push({ cx: it.cx, cy: it.cy, biomeId, chunk });
      if ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0 >= budgetMs) break;
    }
    return newlyCreated;
  }

  isPondTouchingSea(px, py, _poly, radius, marginM = 4.0) { return rawElevationAt(px, py) < 0.04; }

  isPointInAnyPond(x, y, padM = 0) {
    return rawElevationAt(x, y) < padM / BASIN_DEPTH_SCALE;
  }

  clearNodesInsidePond() {}

  // ===== ГЕНЕРАЦИЯ ЧАНКА: БЕЗ ОБЪЕКТОВ-ОЗЁР, КУЧНЫЕ ЛЕСА, СТРОГИЕ ОТСТУПЫ, БОГАТЫЙ ЦЕНТР ЭКСТРИМА =====
  generateChunk(cx, cy, biomeId = 'meadow') {
    const rng = mulberry32(hashChunk(cx, cy));
    const biome = REGISTRY.get('biomes', biomeId) || REGISTRY.get('biomes', 'meadow');
    const size = CONFIG.CHUNK_SIZE_M, ox = cx * size, oy = cy * size, nodes = [];
    const centerF = sampleWorldField(ox + size * 0.5, oy + size * 0.5, this.blastedCliffs);

    // Собираем уже существующие узлы соседних загруженных чанков для строгого отступа
    const neighborNodes = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue;
      const nb = this.chunks.get(this.chunkKey(cx + dx, cy + dy));
      if (nb?.nodes?.length) for (const n of nb.nodes) neighborNodes.push(n);
    }

    const canPlaceNode = (x, y, visR, colR, avoidNearCliff = false) => {
      if (Math.hypot(x, y) < 2.2) return false;
      if (rawElevationAt(x, y) < 0.035) return false;
      const el = this.getElevationAt(x, y);
      if (el.level < 0 || el.isCliffWall || (avoidNearCliff && el.nearCliff)) return false;

      const checkList = (arr) => {
        for (let i = 0; i < arr.length; i++) {
          const o = arr[i];
          const oVisR = (o.radius || 0.5) * (o.visualScale || 1.0);
          const oColR = this.getNodeColliderRadius(o);
          const minVis = visR + oVisR + 0.34;
          const minCol = (colR > 0 && oColR > 0) ? (colR + oColR + 0.86) : 0;
          if (Math.hypot(x - o.x, y - o.y) < Math.max(minVis, minCol)) return false;
        }
        return true;
      };
      return checkList(nodes) && checkList(neighborNodes);
    };

    const pickFreePos = (visR, colR, avoidNearCliff = false, anchor = null, spreadM = 0) => {
      for (let t = 0; t < 12; t++) {
        let x, y;
        if (anchor) {
          const a = rng() * Math.PI * 2, d = 1.4 + rng() * spreadM;
          x = clamp(anchor.x + Math.cos(a) * d, ox + 1.2, ox + size - 1.2);
          y = clamp(anchor.y + Math.sin(a) * d, oy + 1.2, oy + size - 1.2);
        } else {
          x = ox + 1.2 + rng() * (size - 2.4);
          y = oy + 1.2 + rng() * (size - 2.4);
        }
        if (canPlaceNode(x, y, visR, colR, avoidNearCliff)) return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
      }
      return null;
    };

    const rates = biome?.spawnRates || {};
    const stocks = CONFIG.GATHER?.STOCK_RANGES || { tree: [40, 60], thick_tree: [200, 250], clay: [20, 50], boulder: [50, 150], vein: [50, 120] };
    const isExtCenter = biome?.isExtreme || centerF.depth >= 0.25 || centerF.polarStorm >= 0.25 || centerF.southStorm >= 0.25;
    const extFrac = isExtCenter ? clamp(Math.max(centerF.depth, centerF.polarStorm, centerF.southStorm), 0, 1) : 0;
    const veinSizeScale = Number((0.92 + rng() * 0.22 + extFrac * 0.45).toFixed(2));
    const richMult = Number((0.92 + extFrac * 1.45 + Math.max(0, centerF.level - 1) * 0.25).toFixed(2));

    // 1. Логичный кучный спавн деревьев (рощами, где позволяют климат и высота!)
    const treesAllowed = !biome?.noTrees && centerF.level >= 0 && centerF.level <= 2 && centerF.tempOffset > -20 && centerF.tempOffset < 28 && centerF.moisture > 0.28;
    if (treesAllowed && (rates.tree || rates.thick_tree)) {
      const forestDensity = clamp((centerF.moisture - 0.25) * 1.55, 0.25, 1.45) * (biomeId === 'forest' || biomeId === 'jungle' || biomeId === 'toxic_forest' ? 1.45 : 0.85);
      const groveNoise = perlin2D((ox + size * 0.5) * 0.025, (oy + size * 0.5) * 0.025, 911);
      const groveCount = groveNoise > 0.38 ? Math.max(1, Math.round((1 + rng() * 2) * forestDensity)) : (rng() < 0.35 ? 1 : 0);

      for (let g = 0; g < groveCount; g++) {
        const gAnchor = { x: ox + 3 + rng() * (size - 6), y: oy + 3 + rng() * (size - 6) };
        const treesInGrove = Math.min(8, Math.max(2, Math.round((2 + rng() * 3.5) * forestDensity)));
        for (let t = 0; t < treesInGrove; t++) {
          const isThick = Boolean(rates.thick_tree) && rng() < (biomeId === 'forest' || biomeId === 'jungle' ? 0.38 : 0.24);
          const visR = isThick ? 1.05 : 0.72, colR = isThick ? 0.34 : 0.36;
          const pt = pickFreePos(visR, colR, true, gAnchor, 5.8);
          if (!pt) continue;
          if (isThick) {
            const yields = { wood: randKg(rng, stocks.thick_tree[0], stocks.thick_tree[1]), leaves: randKg(rng, 2.5, 5.0) }, total = sumYieldValues(yields);
            nodes.push({ id: `n_${worldIdSeq++}`, kind: 'thick_tree', name: 'Большое дерево', iconKey: 'thick_tree', x: pt.x, y: pt.y, radius: 1.05, canopyRadius: 1.05, trunkRadius: 0.34, colRadius: 0.34, treeState: 'alive', leafless: false, savedLeaves: yields.leaves, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: 'wood', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
          } else {
            const yields = { wood: randKg(rng, stocks.tree[0], stocks.tree[1]), leaves: randKg(rng, 0.8, 1.8) }, total = sumYieldValues(yields);
            nodes.push({ id: `n_${worldIdSeq++}`, kind: 'tree', name: 'Маленькое дерево', iconKey: 'tree', x: pt.x, y: pt.y, radius: 0.72, colRadius: 0.36, treeState: 'alive', leafless: false, savedLeaves: yields.leaves, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: 'wood', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
          }
        }
      }
    }

    // 2. Рандомные рудники и валуны (в центре экстремальных биомов крупнее, чаще и богаче!)
    const veinTypes = biome?.veinTypes || [];
    if (rates.vein && veinTypes.length) {
      const vChance = Math.min(0.98, (rates.vein.chance ?? 1) + extFrac * 0.35);
      if (rng() < vChance) {
        const vCount = randInt(rng, rates.vein.min ?? 1, Math.round((rates.vein.max ?? 1) + extFrac * 1.6));
        for (let i = 0; i < vCount; i++) {
          const pick = weightedPick(veinTypes, rng); if (!pick) continue;
          const sc = Number((0.90 + rng() * 0.25 + extFrac * 0.45).toFixed(2));
          const visR = Number((0.92 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
          const pt = pickFreePos(visR, colR, true);
          if (!pt) continue;
          const oreKg = Number((randKg(rng, stocks.vein[0], stocks.vein[1]) * richMult * sc).toFixed(1));
          const yields = { [pick.ore]: oreKg, stone: Number((oreKg * 0.25).toFixed(2)) }, total = sumYieldValues(yields);
          nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: pick.sub, name: pick.name, iconKey: pick.iconKey, shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: pick.ore, isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
        }
      }
    }

    const boulderTraceOres = ['iron_ore', 'copper_ore', 'sulfur', 'saltpeter'].filter(id => REGISTRY.has('items', id));
    if (rates.boulder && (rates.boulder.chance === undefined || rng() < rates.boulder.chance)) {
      const bCount = randInt(rng, rates.boulder.min ?? 1, rates.boulder.max ?? 2);
      for (let i = 0; i < bCount; i++) {
        const sc = Number((0.82 + rng() * 0.36).toFixed(2));
        const visR = Number((0.82 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        const pt = pickFreePos(visR, colR, false);
        if (!pt) continue;
        const stoneKg = Number((randKg(rng, stocks.boulder[0], stocks.boulder[1]) * sc).toFixed(1));
        const yields = { stone: stoneKg };
        for (const oreId of boulderTraceOres) {
          const oreAmt = Number((stoneKg * (0.005 + rng() * 0.035)).toFixed(3));
          if (oreAmt >= 0.005) yields[oreId] = oreAmt;
        }
        const total = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'boulder', name: 'Камень', shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'stone', gatherCategory: 'stone', primaryResource: 'stone', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
      }
    }

    // 3. Специальные рудники и объекты экстремальных биомов (крупнее и богаче к центру)
    if (biome?.id === 'cryo_crystals' || biome?.id === 'polar_wasteland' || centerF.cryoIntensity >= 0.36) {
      const cCount = randInt(rng, 1, Math.round(2 + extFrac * 2));
      for (let i = 0; i < cCount; i++) {
        const sc = Number((0.92 + rng() * 0.24 + extFrac * 0.45).toFixed(2));
        const visR = Number((0.88 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        const pt = pickFreePos(visR, colR, true); if (!pt) continue;
        const amt = Number((randKg(rng, 18, 42) * richMult * sc).toFixed(1));
        const yields = { coolant: amt, stone: Number((amt * 0.25).toFixed(2)) }, total = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'cryo', name: 'Залежи хладагента', iconKey: 'salt', shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'coolant', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
      }
    }
    if (biome?.id === 'magma_rifts' || centerF.magmaIntensity >= 0.40) {
      const rCount = randInt(rng, 2, Math.round(3 + extFrac * 2.5));
      for (let i = 0; i < rCount; i++) {
        const sc = Number((0.80 + rng() * 0.55).toFixed(2));
        const pt = pickFreePos(1.0 * sc, 0, true); if (!pt) continue;
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'magma_rift', name: 'Магматический разлом', iconKey: 'magma_rift', x: pt.x, y: pt.y, radius: 1.0 * sc, rotationDeg: Math.round(rng() * 360), scale: sc, baseMinutes: 0, yields: {} });
      }
      const mCount = randInt(rng, 1, Math.round(2 + extFrac * 2));
      for (let i = 0; i < mCount; i++) {
        const sc = Number((0.92 + rng() * 0.24 + extFrac * 0.45).toFixed(2));
        const visR = Number((0.92 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        const pt = pickFreePos(visR, colR, true); if (!pt) continue;
        const cr = randInt(rng, 2, Math.round(3 + extFrac * 5)), st = randKg(rng, 8, 16);
        const yields = { magma_crystal: cr, stone: st }, total = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'magma', name: 'Магматическая жила', iconKey: 'magma_crystal', shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'magma_crystal', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
      }
    }
    if ((['rocky', 'highlands', 'snow_peaks', 'red_meadow', 'permafrost', 'polar_wasteland'].includes(biome?.id) || centerF.level >= 2) && rng() < 0.58) {
      const sc = veinSizeScale, visR = Number((0.92 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
      const pt = pickFreePos(visR, colR, true);
      if (pt) {
        const amt = Number((randKg(rng, 40, 90) * richMult * sc).toFixed(1)), yields = { lead_ore: amt, stone: Number((amt * 0.2).toFixed(1)) }, total = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'lead', name: 'Свинцовый рудник', iconKey: 'lead_ore', shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'lead_ore', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
      }
    }
    if (biome?.id === 'red_meadow' || centerF.radLevel >= 3.0) {
      const uCount = randInt(rng, 1, Math.round(1.5 + extFrac * 1.8));
      for (let i = 0; i < uCount; i++) {
        const sc = Number((0.92 + rng() * 0.25 + extFrac * 0.45).toFixed(2));
        const visR = Number((0.92 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        const pt = pickFreePos(visR, colR, true); if (!pt) continue;
        const uKg = Number((randKg(rng, 28, 70) * richMult * sc).toFixed(1));
        const yields = { uranium_ore: uKg, stone: Number((uKg * 0.25).toFixed(2)) }, total = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'uranium', name: 'Урановый рудник', iconKey: 'uranium_ore', shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, radLevel: 8.0, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'uranium_ore', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
      }
    }
    if ((biome?.oilPoolChance || 0) > 0 && rng() < biome.oilPoolChance) {
      const pt = pickFreePos(1.15, 0, true);
      if (pt) nodes.push({ id: `n_${worldIdSeq++}`, kind: 'oil_pool', name: 'Нефтяная лужа', iconKey: 'oil_pool', x: pt.x, y: pt.y, radius: 1.15, isOilPool: true, baseMinutes: 0, yields: {} });
    }
    if (biome?.id === 'scorched_wasteland' || centerF.dustLevel >= 3.5) {
      const dCount = randInt(rng, 2, 4);
      for (let i = 0; i < dCount; i++) {
        const pt = pickFreePos(0.76, 0.38, true); if (!pt) continue;
        const isCoal = rng() < 0.55, amt = randKg(rng, 15, 40);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: isCoal ? 'charcoal_log' : 'dead_tree', name: isCoal ? 'Угольное бревно' : 'Сухостой', iconKey: isCoal ? 'charcoal_log' : 'dead_tree', x: pt.x, y: pt.y, radius: 0.76, colRadius: 0.38, treeState: isCoal ? 'charred' : 'dead', leafless: true, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: isCoal ? 'coal' : 'wood_chips', isTimedGather: true, maxStockKg: amt, remainingKg: amt, yields: isCoal ? { coal: amt } : { wood_chips: amt } });
      }
    }

    // 4. Глина, кусты, дикие посевы, трава, кактусы, палки и камни — строго с проверкой отступа
    if (rates.clay && (rates.clay.chance === undefined || rng() < rates.clay.chance)) {
      const nClay = randInt(rng, rates.clay.min ?? 1, rates.clay.max ?? 1);
      for (let i = 0; i < nClay; i++) {
        const pt = pickFreePos(0.72, 0, false); if (!pt) continue;
        const clayKg = randKg(rng, stocks.clay[0], stocks.clay[1]);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'clay', name: 'Глина', x: pt.x, y: pt.y, radius: 0.72, preferredTool: 'clay', gatherCategory: 'clay', primaryResource: 'clay', isTimedGather: true, maxStockKg: clayKg, remainingKg: clayKg, yields: { clay: clayKg } });
      }
    }

    const speciesList = REGISTRY.list('bushSpecies');
    if (rates.bush && (rates.bush.chance === undefined || rng() < rates.bush.chance)) {
      const bCount = randInt(rng, rates.bush.min ?? 1, rates.bush.max ?? 3);
      for (let i = 0; i < bCount; i++) {
        const sp = weightedPick(speciesList, rng); if (!sp) continue;
        const pt = pickFreePos(0.58, 0, false); if (!pt) continue;
        const sproutId = sp.sproutItemId && REGISTRY.has('items', sp.sproutItemId) ? sp.sproutItemId : 'bush_sprout', dr = sp.sproutDropRange || [2, 4];
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'bush', sub: sp.id, speciesKey: sp.id, sproutItemId: sproutId, name: sp.name, iconKey: sp.iconKey, x: pt.x, y: pt.y, radius: 0.58, harvested: false, harvestBaseMinutes: 5, chopBaseMinutes: 15, harvestYields: rollYieldRanges(sp.harvestYieldRanges, rng), chopYields: { leaves: randKg(rng, 0.55, 1.35), wood: randKg(rng, 0.30, 0.75), [sproutId]: randInt(rng, dr[0], dr[1]) } });
      }
    }

    const wildCropPool = REGISTRY.list('crops').filter(c => c.id !== 'cactus' && Array.isArray(c.wildBiomes) && c.wildBiomes.includes(biome?.id || biomeId)).map(c => ({ crop: c, weight: c.wildWeight || 15 }));
    if (wildCropPool.length > 0 && rng() < 0.85) {
      const wCount = randInt(rng, 1, 3);
      for (let i = 0; i < wCount; i++) {
        const c = weightedPick(wildCropPool, rng)?.crop; if (!c) continue;
        const pt = pickFreePos(0.55, 0, false); if (!pt) continue;
        const sproutId = c.sproutItemId && REGISTRY.has('items', c.sproutItemId) ? c.sproutItemId : 'bush_sprout', dr = c.sproutDropRange || [2, 4];
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'bush', isCrop: true, isWildCrop: true, sub: c.id, speciesKey: c.id, sproutItemId: sproutId, name: `Дикий ${c.name.toLowerCase()}`, iconKey: c.iconKey, x: pt.x, y: pt.y, radius: 0.55, harvested: false, harvestBaseMinutes: 4, chopBaseMinutes: 4, harvestYields: { [c.output]: randKg(rng, c.yieldKg[0], c.yieldKg[1]), [sproutId]: randInt(rng, dr[0], dr[1]) }, chopYields: { leaves: randKg(rng, 0.15, 0.35), [sproutId]: randInt(rng, 1, 2) } });
      }
    }

    if (biome?.id === 'desert' || biome?.id === 'scorched_wasteland') {
      const cCount = randInt(rng, biome.id === 'desert' ? 2 : 1, biome.id === 'desert' ? 4 : 2);
      for (let i = 0; i < cCount; i++) {
        const pt = pickFreePos(0.58, 0.28, false); if (!pt) continue;
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'cactus', name: 'Кактус', iconKey: 'cactus', x: pt.x, y: pt.y, radius: 0.58, colRadius: 0.28, baseMinutes: 0, yields: { cactus_flesh: randKg(rng, 0.35, 0.85), sprout_cactus: randInt(rng, 2, 4) } });
      }
    }

    const spawnSimple = (rateCfg, visR, factory) => {
      if (!rateCfg || (rateCfg.chance !== undefined && rng() >= rateCfg.chance)) return;
      const cnt = randInt(rng, rateCfg.min ?? 1, rateCfg.max ?? 1);
      for (let i = 0; i < cnt; i++) {
        const pt = pickFreePos(visR, 0, false); if (!pt) continue;
        nodes.push(factory(pt.x, pt.y, rng));
      }
    };
    spawnSimple(rates.grass, 0.44, (x, y, r) => ({ id: `n_${worldIdSeq++}`, kind: 'grass', name: 'Трава', iconKey: 'grass', x, y, radius: 0.44, baseMinutes: 5, yields: { leaves: randKg(r, 0.28, 0.68) } }));
    spawnSimple(rates.stick, 0.40, (x, y, r) => ({ id: `n_${worldIdSeq++}`, kind: 'stick', name: 'Палки на земле', x, y, radius: 0.40, baseMinutes: 0, yields: { wood: randKg(r, 0.15, 0.35) } }));
    spawnSimple(rates.stone, 0.38, (x, y, r) => ({ id: `n_${worldIdSeq++}`, kind: 'stone', name: 'Камень на земле', x, y, radius: 0.38, baseMinutes: 0, yields: { stone: randKg(r, 0.15, 0.35) } }));

    if (biome?.id === 'red_meadow' || centerF.radLevel >= 3.0) {
      for (const n of nodes) if (n.primaryResource !== 'uranium_ore') n.radLevel = Number((centerF.radLevel * 0.35).toFixed(1));
    }
    return { biomeId: biome?.id || biomeId, nodes };
  }

  getPondIceState(pond) {
    const cm = pond?.iceThicknessCm || 0;
    return cm > (CONFIG.WATER?.ICE_THIN_MAX_CM ?? 10) ? 'thick' : cm >= 1 ? 'thin' : 'open';
  }

  updateLakesIce(gameDt, baseAmbientTemp, time = null) {
    const hrs = gameDt / 3600;
    if (hrs <= 0) return;
    const freezeT = CONFIG.WATER?.ICE_FREEZE_TEMP_C ?? 0, thickT = CONFIG.WATER?.ICE_THICK_TEMP_C ?? -6;
    for (const p of this.seaPonds.values()) {
      if (p.waterQuality === 'lava') continue;
      const sample = this.getBiomeSampleFast(p.x, p.y, time?.hourOfDay ?? 12, p);
      const localT = time ? time.getAmbientTemp(sample.tempOffset, sample.isExtreme) : baseAmbientTemp;
      const effFreeze = p.waterQuality === 'salty' ? freezeT - 3 : freezeT;
      if (localT < effFreeze) {
        const below = effFreeze - localT;
        if (localT > thickT) { if (p.iceThicknessCm < 9.5) p.iceThicknessCm = Math.min(9.5, Number((p.iceThicknessCm + below * 0.28 * hrs).toFixed(2))); }
        else p.iceThicknessCm = Math.min(35, Number((p.iceThicknessCm + below * 0.24 * hrs).toFixed(2)));
        if (p.iceHoles?.length && time) p.iceHoles = p.iceHoles.filter(h => (time.totalGameHours - h.createdHour) < 30);
      } else if (p.iceThicknessCm > 0) {
        p.iceThicknessCm = Math.max(0, Number((p.iceThicknessCm - (localT - effFreeze + 1.5) * 0.45 * hrs).toFixed(2)));
        if (p.iceThicknessCm < 1) { p.iceThicknessCm = 0; p.iceHoles = []; }
      }
    }
  }

  computeIceHolePosition(pond, playerX, playerY) {
    const s = this.getSeaDepthAt(playerX, playerY);
    if (s.depthM > 0) return { x: Number(playerX.toFixed(2)), y: Number(playerY.toFixed(2)) };
    const sh = this.computeSeaShoreAt(playerX, playerY);
    if (sh) { const rad = (sh.rotationDeg * Math.PI) / 180; return { x: Number((playerX + Math.cos(rad) * (sh.dist + 0.7)).toFixed(2)), y: Number((playerY + Math.sin(rad) * (sh.dist + 0.7)).toFixed(2)) }; }
    return { x: Number((pond?.x ?? playerX).toFixed(2)), y: Number((pond?.y ?? playerY).toFixed(2)) };
  }

  addIceHole(pond, hx, hy, currentGameHour) {
    if (!pond) return null;
    pond.iceHoles = pond.iceHoles || [];
    const hole = { x: hx, y: hy, createdHour: currentGameHour };
    pond.iceHoles.push(hole); return hole;
  }
  hasIceHoleNear(pond, x, y, maxDistM = 3.2) { return Boolean(pond?.iceHoles?.some(h => Math.hypot(h.x - x, h.y - y) <= maxDistM)); }

  extractFromNode(node, wantKg) {
    if (!node || !node.yields || node.remainingKg <= 0.001) return { takenMap: {}, totalTakenKg: 0, depleted: true };
    const availTotal = sumYieldValues(node.yields);
    if (availTotal <= 0.001) { node.remainingKg = 0; this.removeNode(node.id); return { takenMap: {}, totalTakenKg: 0, depleted: true }; }
    const ratio = Math.min(availTotal, Math.max(0, wantKg)) / availTotal, takenMap = {};
    let actualTaken = 0;
    node._discAcc = node._discAcc || {};
    for (const [id, amt] of Object.entries(node.yields)) {
      if (amt <= 0.0001) continue;
      const isDisc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
      if (isDisc) {
        const raw = ratio >= 0.999 ? amt : (amt * ratio);
        node._discAcc[id] = (node._discAcc[id] || 0) + raw;
        const whole = Math.min(Math.floor(amt + 0.0001), Math.floor(node._discAcc[id] + 0.0001));
        if (whole >= 1) { takenMap[id] = whole; node._discAcc[id] = Math.max(0, node._discAcc[id] - whole); node.yields[id] = Math.max(0, Math.round(amt - whole)); actualTaken += whole; }
      } else {
        const chunk = Math.min(amt, ratio >= 0.999 ? amt : Number((amt * ratio).toFixed(3)));
        if (chunk > 0.0005) { takenMap[id] = chunk; node.yields[id] = Number(Math.max(0, amt - chunk).toFixed(3)); actualTaken += chunk; }
      }
    }
    node.remainingKg = sumYieldValues(node.yields);
    const depleted = node.remainingKg <= 0.05;
    if (depleted) {
      for (const [id, amt] of Object.entries(node.yields)) if (amt > 0.005) {
        const isDisc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
        const rem = isDisc ? Math.round(amt) : Number(amt.toFixed(2));
        if (rem > 0) { takenMap[id] = Number(((takenMap[id] || 0) + rem).toFixed(2)); actualTaken += rem; }
      }
      node.remainingKg = 0; this.removeNode(node.id);
    }
    return { takenMap, totalTakenKg: Number(actualTaken.toFixed(2)), depleted };
  }

  getWaterInfoAt(x, y) {
    const maxWade = CONFIG.WATER?.MAX_WADE_DEPTH_M ?? 2.0;
    const f = sampleWorldField(x, y, this.blastedCliffs);
    if (f.isLavaSea) {
      return { inWater: false, inLava: true, onIce: false, isSea: true, iceState: 'none', depthM: f.basinDepthM, depthFrac: clamp(f.basinDepthM / maxWade, 0, 1), pond: null };
    }
    if (f.seaUid && f.seaDepthM > 0) {
      const proxy = this.getOrCreateSeaPondProxy(f.seaUid, x, y, f.waterQuality, f.isHugeSea);
      const iceState = this.getPondIceState(proxy);
      if (iceState === 'thick') return { inWater: false, inLava: false, onIce: true, isSea: true, iceState, depthM: f.seaDepthM, depthFrac: 0, pond: proxy };
      return { inWater: iceState === 'open', inLava: false, onIce: false, isSea: true, iceState, depthM: f.seaDepthM, depthFrac: clamp(f.seaDepthM / maxWade, 0, 1), pond: proxy };
    }
    return { inWater: false, inLava: false, onIce: false, isSea: false, iceState: 'none', depthM: 0, depthFrac: 0, pond: null };
  }

  getLavaThermalAt(x, y) {
    let temp = null, inLava = false, onRift = false;
    const maxWade = CONFIG.WATER?.MAX_WADE_DEPTH_M ?? 2.0;
    const f = sampleWorldField(x, y, this.blastedCliffs);
    if (f.isLavaSea) {
      inLava = true;
      temp = 1100 + clamp(f.basinDepthM / Math.max(0.5, maxWade), 0, 1) * 100;
    } else if (f.h >= 0 && f.h < 0.11 && (f.magmaIntensity >= 0.42 || f.latY >= 1220 || f.tempOffset >= 52)) {
      const frac = 1 - f.h / 0.11;
      temp = 85 + (800 - 85) * frac * frac;
    }
    for (const n of this.getVisibleNodes(x, y, 7, 7)) {
      if (n.kind !== 'magma_rift') continue;
      const d = Math.hypot(x - n.x, y - n.y), effR = 0.85 * (n.scale || 1);
      if (d <= effR) { onRift = true; temp = temp === null ? 320 : Math.max(temp, 320); }
      else if (d <= 5.2) {
        const frac = 1 - (d - effR) / Math.max(0.5, 5.2 - effR);
        const riftT = 65 + (320 - 65) * frac * frac;
        temp = temp === null ? riftT : Math.max(temp, riftT);
      }
    }
    return { temp: temp !== null ? Number(temp.toFixed(1)) : null, inLava, onRift };
  }

  constrainMovementByWater(oldX, oldY, newX, newY, maxDepthM = null) {
    const maxWade = maxDepthM !== null ? maxDepthM : (CONFIG.WATER?.MAX_WADE_DEPTH_M ?? 2.0);
    let rx = newX, ry = newY, hitLimit = false;
    const hNew = rawElevationAt(rx, ry);
    if (hNew < 0) {
      const f = sampleWorldField(rx, ry, this.blastedCliffs);
      const proxy = (!f.isLavaSea && f.seaUid) ? this.getOrCreateSeaPondProxy(f.seaUid, rx, ry, f.waterQuality, f.isHugeSea) : null;
      const iceState = proxy ? this.getPondIceState(proxy) : 'open';
      if (iceState !== 'thick') {
        const lim = iceState === 'thin' ? 0.0 : maxWade;
        const oldH = rawElevationAt(oldX, oldY), oldD = oldH < 0 ? -oldH * BASIN_DEPTH_SCALE : 0;
        for (let iter = 0; iter < 3; iter++) {
          const curH = rawElevationAt(rx, ry), curD = curH < 0 ? -curH * BASIN_DEPTH_SCALE : 0;
          if (curD > lim) {
            hitLimit = true;
            if (oldD > lim && curD < oldD) break;
            const eps = 0.8;
            const gx = (rawElevationAt(rx + eps, ry) - rawElevationAt(rx - eps, ry)) / (2 * eps);
            const gy = (rawElevationAt(rx, ry + eps) - rawElevationAt(rx, ry - eps)) / (2 * eps);
            const gl = Math.hypot(gx, gy) || 1;
            const push = (curD - lim) / BASIN_DEPTH_SCALE / Math.max(0.004, gl) + 0.04;
            rx += (gx / gl) * Math.min(1.5, push);
            ry += (gy / gl) * Math.min(1.5, push);
          } else break;
        }
        const finH = rawElevationAt(rx, ry), finD = finH < 0 ? -finH * BASIN_DEPTH_SCALE : 0;
        if (finD > lim + 0.12 && !(oldD > lim && finD < oldD)) return { x: oldX, y: oldY, hitLimit: true };
      }
    }
    return { x: rx, y: ry, hitLimit };
  }

  // Под большим деревом прятаться больше нельзя (оно только становится прозрачным за кроной)
  getTreeShelterAt() { return { underBigTree: false, tree: null }; }

  canPlantAt(x, y, localTemp, structures, speciesOrCropKey = null) {
    const el = this.getElevationAt(x, y);
    if (el.level < 0 || el.isCliffWall) return { ok: false, reason: 'Нельзя сажать на скале или в воде.' };
    const sp = speciesOrCropKey ? (REGISTRY.get('bushSpecies', speciesOrCropKey) || REGISTRY.get('crops', speciesOrCropKey)) : null;
    const stopLow = sp?.stopTemp?.[0] ?? sp?.stopLow ?? CONFIG.PLANT.CROP_STOP_LOW ?? 0;
    const stopHigh = sp?.stopTemp?.[1] ?? sp?.stopHigh ?? CONFIG.PLANT.CROP_STOP_HIGH ?? 58;
    if (localTemp <= stopLow || localTemp >= stopHigh) return { ok: false, reason: `Посадка запрещена при ${localTemp.toFixed(0)}°C (нужно >${stopLow}°C и <${stopHigh}°C)!` };
    for (const s of structures.structures) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (s.kind === 'dome' || s.kind === 'composite_dome') { if (Math.abs(d - s.radius) < 0.75) return { ok: false, reason: 'Нельзя сажать в стену купола.' }; }
      else if (d < s.radius + 0.8) return { ok: false, reason: 'Слишком близко к структуре.' };
    }
    for (const p of this.plantedBushes) if (Math.hypot(p.x - x, p.y - y) < 1.05) return { ok: false, reason: 'Здесь уже растёт растение.' };
    if (this.isPointInAnyPond(x, y, 0.25)) return { ok: false, reason: 'Нельзя сажать в воду или на лёд.' };
    for (const n of this.getVisibleNodes(x, y, 2.2, 2.2)) {
      if (n.isPlanted || n.kind === 'pond' || n.kind === 'stick' || n.kind === 'stone' || n.kind === 'grass') continue;
      if (Math.hypot(n.x - x, n.y - y) < Math.max(0.85, (n.radius || 0.5) + 0.35)) return { ok: false, reason: 'Место занято объектом мира.' };
    }
    return { ok: true };
  }

  fertilizePlant(node) { if (!node || !node.isPlanted || node.fertilized) return false; node.fertilized = true; return true; }

  plantSprout(x, y, speciesKey) {
    if (!REGISTRY.get('bushSpecies', speciesKey) && REGISTRY.get('crops', speciesKey)) return this.plantCrop(x, y, speciesKey);
    const sp = REGISTRY.get('bushSpecies', speciesKey) || REGISTRY.list('bushSpecies')[0];
    const sproutId = sp.sproutItemId && REGISTRY.has('items', sp.sproutItemId) ? sp.sproutItemId : 'bush_sprout', dr = sp.sproutDropRange || [2, 4];
    const node = { id: `pl_${worldIdSeq++}`, kind: 'bush', isPlanted: true, sub: sp.id, speciesKey: sp.id, sproutItemId: sproutId, sproutIconKey: sproutId, stage: 'sprout', name: `Саженец (${sp.name.toLowerCase()})`, iconKey: sp.iconKey, x, y, radius: 0.55, harvested: true, fertilized: false, growthHours: 0, growTargetHours: sp.growHours, fruitTimerHours: 0, fruitTargetHours: sp.fruitHours, freezeHours: 0, stormHours: 0, species: sp, harvestBaseMinutes: 5, chopBaseMinutes: 15, harvestYields: rollYieldRanges(sp.harvestYieldRanges), chopYields: { leaves: Number((0.55 + Math.random() * 0.7).toFixed(2)), wood: Number((0.25 + Math.random() * 0.4).toFixed(2)), [sproutId]: dr[0] + Math.floor(Math.random() * (dr[1] - dr[0] + 1)) } };
    this.plantedBushes.push(node); return node;
  }

  plantCrop(x, y, cropId) {
    const crop = REGISTRY.get('crops', cropId); if (!crop) return null;
    const sproutId = crop.sproutItemId && REGISTRY.has('items', crop.sproutItemId) ? crop.sproutItemId : 'bush_sprout', dr = crop.sproutDropRange || [2, 4];
    const sproutOut = Math.max(2, dr[0] + Math.floor(Math.random() * Math.max(1, dr[1] - dr[0])));
    const node = { id: `pl_${worldIdSeq++}`, kind: 'bush', isPlanted: true, isCrop: true, sub: crop.id, speciesKey: crop.id, sproutItemId: sproutId, stage: 'sprout', name: `Посев: ${crop.name}`, iconKey: crop.iconKey, sproutIconKey: 'bush_sprout', x, y, radius: 0.5, harvested: true, fertilized: false, growthHours: 0, growTargetHours: crop.growHours, fruitTimerHours: 0, fruitTargetHours: crop.growHours, freezeHours: 0, stormHours: 0, species: crop, harvestBaseMinutes: 4, chopBaseMinutes: 4, harvestYields: { [crop.output]: randKg(Math.random, crop.yieldKg[0], crop.yieldKg[1]), [sproutId]: sproutOut }, chopYields: { leaves: 0.2, [sproutId]: 1 } };
    this.plantedBushes.push(node); return node;
  }

  updateTreesInLoadedChunks(ambientTemp, structures = null, time = null) {
    const P = CONFIG.PLANT, size = CONFIG.CHUNK_SIZE_M, hourOfDay = time?.hourOfDay ?? 12;
    for (const [key, ch] of this.chunks.entries()) {
      const [cx, cy] = key.split(',').map(Number), sample = this.getBiomeSampleAt((cx + 0.5) * size, (cy + 0.5) * size, hourOfDay);
      const bTemp = time ? time.getAmbientTemp(sample.tempOffset, sample.isExtreme) : ambientTemp;
      for (const n of ch.nodes) {
        if ((n.kind !== 'tree' && n.kind !== 'thick_tree') || n.treeState === 'charred') continue;
        let localTemp = bTemp;
        if (structures) { const fx = structures.getEnvironmentEffectsAt(n.x, n.y, bTemp); localTemp = (fx.overrideTemp ?? bTemp) + fx.tempBonus; }
        if (localTemp >= (P.TREE_IGNITE_TEMP || 150)) { n.treeState = 'charred'; n.leafless = true; n.name = 'Угольное бревно'; n.iconKey = 'charcoal_log'; const c = Number(Math.max(5, (n.remainingKg || 20) * 0.35).toFixed(1)); n.yields = { coal: c }; n.remainingKg = c; n.maxStockKg = Math.max(n.maxStockKg || c, c); }
        else if (n.treeState !== 'dead' && (localTemp < (P.TREE_DEATH_LOW || -70) || localTemp > (P.TREE_DEATH_HIGH || 95))) { n.treeState = 'dead'; n.leafless = true; n.name = 'Сухостой'; n.iconKey = 'dead_tree'; const ch2 = Number(Math.max(8, (n.yields?.wood || n.remainingKg || 20) * 0.9).toFixed(1)); n.yields = { wood_chips: ch2 }; n.remainingKg = ch2; n.maxStockKg = Math.max(n.maxStockKg || ch2, ch2); }
        else if (n.treeState === 'alive') {
          const drop = localTemp < (P.TREE_MIN_GROW ?? -2);
          if (drop && !n.leafless) { n.leafless = true; if (n.yields?.leaves) { n.savedLeaves = n.yields.leaves; delete n.yields.leaves; n.remainingKg = sumYieldValues(n.yields); } }
          else if (!drop && n.leafless) { n.leafless = false; if (n.savedLeaves && !n.yields.leaves) { n.yields.leaves = n.savedLeaves; n.remainingKg = sumYieldValues(n.yields); } }
        }
      }
    }
  }

  updatePlants(gameDt, ambientTemp, structures = null, time = null) {
    const hrs = gameDt / 3600; if (hrs <= 0) return;
    this._treeCheckAccumMin += gameDt / 60;
    if (this._treeCheckAccumMin >= 15) { this._treeCheckAccumMin = 0; this.updateTreesInLoadedChunks(ambientTemp, structures, time); }
    const skyLight = time ? time.getSkyLightLevel() : 0.85, hourOfDay = time ? time.hourOfDay : 12, windAngle = time ? time.windAngleRad : null;
    for (let i = this.plantedBushes.length - 1; i >= 0; i--) {
      const b = this.plantedBushes[i], sp = REGISTRY.get('bushSpecies', b.speciesKey) || REGISTRY.get('crops', b.speciesKey) || b.species;
      if (!sp) continue; b.species = sp;
      const sample = this.getBiomeSampleFast(b.x, b.y, hourOfDay, b), bAmb = time ? time.getAmbientTemp(sample.tempOffset, sample.isExtreme) : ambientTemp;
      const fx = structures ? structures.getEnvironmentEffectsAt(b.x, b.y, bAmb, windAngle) : { tempBonus: 0, lightBonus: 0, overrideTemp: null, protectedFromStorm: false };
      const localTemp = (fx.overrideTemp ?? bAmb) + fx.tempBonus, localLight = Math.max(skyLight, fx.lightBonus || 0);
      const stormNow = Boolean((time ? time.isStormActive(sample.isExtreme) : false) || (sample.polarStorm || 0) >= 0.45 || (sample.southStorm || 0) >= 0.55);
      if (stormNow && !fx.inDome && !fx.protectedFromStorm) {
        b.stormHours = (b.stormHours || 0) + hrs; if (b.stormHours >= 2.5) { this.plantedBushes.splice(i, 1); continue; }
      } else b.stormHours = Math.max(0, (b.stormHours || 0) - hrs);
      const gf = computeCropGrowthFactor(localTemp, localLight, hourOfDay, sp), fertMult = b.fertilized ? 1.6 : 1.0;
      b.lastGrowthStatus = b.fertilized ? `${gf.reason} • Удобрено (×1.6)` : gf.reason;
      if (gf.freezingToDeath) { b.freezeHours = (b.freezeHours || 0) + hrs; if (b.freezeHours >= 1.5) { this.plantedBushes.splice(i, 1); continue; } continue; }
      b.freezeHours = Math.max(0, (b.freezeHours || 0) - hrs);
      if (b.stage === 'sprout' && gf.rate > 0) {
        b.growthHours += hrs * gf.rate * fertMult;
        if (b.growthHours >= b.growTargetHours) { b.stage = 'adult'; b.name = b.isCrop ? `${sp.name} (созрел)` : `${sp.name} (посажен)`; b.iconKey = sp.iconKey; b.radius = b.isCrop ? 0.55 : 0.65; b.harvested = false; b.fruitTimerHours = 0; if (!b.isCrop) b.harvestYields = rollYieldRanges(sp.harvestYieldRanges); }
      } else if (!b.isCrop && b.harvested && gf.rate > 0) {
        b.fruitTimerHours += hrs * gf.rate * fertMult;
        if (b.fruitTimerHours >= b.fruitTargetHours) { b.harvested = false; b.fruitTimerHours = 0; b.iconKey = sp.iconKey; b.harvestYields = rollYieldRanges(sp.harvestYieldRanges); }
      }
    }
  }

  getVisibleNodes(camX, camY, viewHalfW_M, viewHalfH_M) {
    const m = 6, minCx = Math.floor((camX - viewHalfW_M - m) / CONFIG.CHUNK_SIZE_M), maxCx = Math.floor((camX + viewHalfW_M + m) / CONFIG.CHUNK_SIZE_M);
    const minCy = Math.floor((camY - viewHalfH_M - m) / CONFIG.CHUNK_SIZE_M), maxCy = Math.floor((camY + viewHalfH_M + m) / CONFIG.CHUNK_SIZE_M), list = [];
    for (let cx = minCx; cx <= maxCx; cx++) for (let cy = minCy; cy <= maxCy; cy++) {
      const ch = this.chunks.get(this.chunkKey(cx, cy)); if (!ch) continue;
      for (const n of ch.nodes) { if (n.kind === 'pond') continue; const pad = (n.radius || 0) + 3; if (Math.abs(n.x - camX) <= viewHalfW_M + pad && Math.abs(n.y - camY) <= viewHalfH_M + pad) list.push(n); }
    }
    for (const p of this.plantedBushes) if (Math.abs(p.x - camX) <= viewHalfW_M + 3 && Math.abs(p.y - camY) <= viewHalfH_M + 3) list.push(p);
    return list;
  }

  getNodesInRect(minX, minY, maxX, maxY) {
    const x0 = Math.min(minX, maxX), x1 = Math.max(minX, maxX), y0 = Math.min(minY, maxY), y1 = Math.max(minY, maxY);
    const minCx = Math.floor((x0 - 2) / CONFIG.CHUNK_SIZE_M), maxCx = Math.floor((x1 + 2) / CONFIG.CHUNK_SIZE_M);
    const minCy = Math.floor((y0 - 2) / CONFIG.CHUNK_SIZE_M), maxCy = Math.floor((y1 + 2) / CONFIG.CHUNK_SIZE_M), out = [];
    for (let cx = minCx; cx <= maxCx; cx++) for (let cy = minCy; cy <= maxCy; cy++) {
      const ch = this.chunks.get(this.chunkKey(cx, cy)); if (!ch) continue;
      for (const n of ch.nodes) if (n.kind !== 'pond' && n.kind !== 'oil_pool' && n.x >= x0 && n.x <= x1 && n.y >= y0 && n.y <= y1) out.push(n);
    }
    for (const p of this.plantedBushes) if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) out.push(p);
    return out;
  }

  findNearestNodeSpiral(x, y, pred, maxDist = 140) {
    const cs = CONFIG.CHUNK_SIZE_M || 24;
    const cx0 = Math.floor(x / cs), cy0 = Math.floor(y / cs);
    const maxR = Math.ceil(maxDist / cs);
    let best = null, bestD = maxDist;
    const scanChunk = (cx, cy) => {
      const ch = this.chunks.get(this.chunkKey(cx, cy));
      if (!ch || !ch.nodes?.length) return;
      for (let i = 0; i < ch.nodes.length; i++) {
        const n = ch.nodes[i];
        if (!pred(n)) continue;
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < bestD) { bestD = d; best = n; }
      }
    };
    for (let r = 0; r <= maxR; r++) {
      if (best && (r - 1) * cs > bestD) break;
      if (r === 0) scanChunk(cx0, cy0);
      else {
        for (let dx = -r; dx <= r; dx++) { scanChunk(cx0 + dx, cy0 - r); scanChunk(cx0 + dx, cy0 + r); }
        for (let dy = -r + 1; dy <= r - 1; dy++) { scanChunk(cx0 - r, cy0 + dy); scanChunk(cx0 + r, cy0 + dy); }
      }
    }
    return best;
  }

  findNodeById(nodeId) {
    if (String(nodeId || '').startsWith('sea_')) {
      for (const sp of this.seaPonds.values()) if (sp.id === nodeId) return { chunk: null, node: sp, idx: -1, isPlanted: false };
    }
    const pIdx = this.plantedBushes.findIndex(p => p.id === nodeId);
    if (pIdx !== -1) return { chunk: null, node: this.plantedBushes[pIdx], idx: pIdx, isPlanted: true };
    for (const ch of this.chunks.values()) { const idx = ch.nodes.findIndex(n => n.id === nodeId); if (idx !== -1) return { chunk: ch, node: ch.nodes[idx], idx, isPlanted: false }; }
    return null;
  }

  removeNode(nodeId) { const f = this.findNodeById(nodeId); if (!f || f.idx < 0) return; if (f.isPlanted) this.plantedBushes.splice(f.idx, 1); else f.chunk.nodes.splice(f.idx, 1); }

  addLootDrop({ x, y, kind, entries = [], createdHour }) {
    const drop = { id: `loot_${worldIdSeq++}`, x, y, kind, entries, createdHour, neverDespawns: kind === 'sack' || kind === 'death' };
    this.lootDrops.push(drop); return drop;
  }
  removeLootDrop(id) { const idx = this.lootDrops.findIndex(d => d.id === id); if (idx !== -1) this.lootDrops.splice(idx, 1); }

  getNearbyLootEntries(x, y, maxRangeM = CONFIG.LOOT?.NEARBY_RANGE_M ?? 2.6) {
    const result = [];
    for (const drop of this.lootDrops) {
      const dist = Math.hypot(drop.x - x, drop.y - y); if (dist > maxRangeM) continue;
      (drop.entries || []).forEach((item, entryIndex) => { if (item && item.amount > 0) result.push({ dropId: drop.id, entryIndex, drop, item, dist }); });
    }
    return result.sort((a, b) => a.dist - b.dist);
  }

  getMergedNearbyLootEntries(x, y, isStackableFn = null, maxRangeM = CONFIG.LOOT?.NEARBY_RANGE_M ?? 2.6) {
    const raw = this.getNearbyLootEntries(x, y, maxRangeM);
    const merged = [], byId = new Map();
    for (const r of raw) {
      const canStack = isStackableFn ? Boolean(isStackableFn(r.item.id)) : false;
      if (!canStack) {
        merged.push({ dropId: r.dropId, entryIndex: r.entryIndex, drop: r.drop, dist: r.dist, item: { ...r.item }, sources: [{ dropId: r.dropId, entryIndex: r.entryIndex, amount: r.item.amount }] });
        continue;
      }
      let ex = byId.get(r.item.id);
      if (!ex) {
        ex = { dropId: r.dropId, entryIndex: r.entryIndex, drop: r.drop, dist: r.dist, item: { ...r.item, amount: Number(r.item.amount.toFixed(4)) }, sources: [{ dropId: r.dropId, entryIndex: r.entryIndex, amount: r.item.amount }] };
        byId.set(r.item.id, ex); merged.push(ex);
      } else {
        const oldA = ex.item.amount, addA = r.item.amount, tot = oldA + addA;
        if (tot > 0.0001 && ((ex.item.spoilPct || 0) > 0 || (r.item.spoilPct || 0) > 0)) {
          ex.item.spoilPct = Number((((ex.item.spoilPct || 0) * oldA + (r.item.spoilPct || 0) * addA) / tot).toFixed(2));
        }
        if ((r.item.radLevel || 0) > (ex.item.radLevel || 0)) ex.item.radLevel = r.item.radLevel;
        ex.item.amount = Number(tot.toFixed(4));
        ex.dist = Math.min(ex.dist, r.dist);
        ex.sources.push({ dropId: r.dropId, entryIndex: r.entryIndex, amount: addA });
      }
    }
    return merged;
  }

  extractNearbyEntry(dropId, entryIndex, amount) {
    const drop = this.lootDrops.find(d => d.id === dropId);
    if (!drop?.entries?.[entryIndex]) return null;
    const src = drop.entries[entryIndex], take = Math.min(src.amount, Number(amount)); if (take <= 0) return null;
    const extracted = { ...src, amount: Number(take.toFixed(4)) };
    if (Math.abs(take - src.amount) < 0.0005) drop.entries.splice(entryIndex, 1); else src.amount = Number((src.amount - take).toFixed(4));
    if (!drop.entries.length) this.removeLootDrop(drop.id);
    return extracted;
  }

  extractMergedNearbyItem(mergedEntry, wantAmount) {
    if (!mergedEntry) return null;
    const sources = mergedEntry.sources || [{ dropId: mergedEntry.dropId, entryIndex: mergedEntry.entryIndex, amount: mergedEntry.item.amount }];
    let left = Math.min(mergedEntry.item.amount, Number(wantAmount));
    if (left <= 0.0001) return null;
    const plan = [];
    for (const s of sources) {
      if (left <= 0.0001) break;
      const take = Math.min(s.amount, left);
      if (take <= 0.0001) continue;
      plan.push({ dropId: s.dropId, entryIndex: s.entryIndex, take });
      left = Number((left - take).toFixed(4));
    }
    plan.sort((a, b) => (a.dropId === b.dropId ? b.entryIndex - a.entryIndex : String(a.dropId).localeCompare(String(b.dropId))));
    let combined = null;
    for (const step of plan) {
      const part = this.extractNearbyEntry(step.dropId, step.entryIndex, step.take);
      if (!part) continue;
      if (!combined) combined = { ...part };
      else {
        const oldA = combined.amount, tot = oldA + part.amount;
        if (tot > 0.0001 && ((combined.spoilPct || 0) > 0 || (part.spoilPct || 0) > 0)) {
          combined.spoilPct = Number((((combined.spoilPct || 0) * oldA + (part.spoilPct || 0) * part.amount) / tot).toFixed(2));
        }
        if ((part.radLevel || 0) > (combined.radLevel || 0)) combined.radLevel = part.radLevel;
        combined.amount = Number(tot.toFixed(4));
      }
    }
    return combined;
  }

  addOrMergeNearbyLooseItem(x, y, itemObj, currentGameHour, stackable = false) {
    if (!itemObj) return null;
    const maxRangeM = CONFIG.LOOT?.NEARBY_RANGE_M ?? 2.6;
    if (stackable) {
      for (const drop of this.lootDrops) {
        if (drop.kind !== 'loose' || Math.hypot(drop.x - x, drop.y - y) > maxRangeM) continue;
        const ex = (drop.entries || []).find(e => e && e.id === itemObj.id);
        if (ex) {
          const oldA = ex.amount, addA = itemObj.amount, tot = oldA + addA;
          if (tot > 0.0001 && ((ex.spoilPct || 0) > 0 || (itemObj.spoilPct || 0) > 0)) {
            ex.spoilPct = Number((((ex.spoilPct || 0) * oldA + (itemObj.spoilPct || 0) * addA) / tot).toFixed(2));
          }
          if ((itemObj.radLevel || 0) > (ex.radLevel || 0)) ex.radLevel = itemObj.radLevel;
          ex.amount = Number(tot.toFixed(4));
          drop.createdHour = currentGameHour;
          return drop;
        }
      }
    }
    const nearLoose = this.lootDrops.find(d => d.kind === 'loose' && Math.hypot(d.x - x, d.y - y) <= 1.2);
    if (nearLoose) { nearLoose.entries.push({ ...itemObj }); nearLoose.createdHour = currentGameHour; return nearLoose; }
    return this.addLootDrop({ x: x + 0.35, y: y + 0.35, kind: 'loose', entries: [{ ...itemObj }], createdHour: currentGameHour });
  }

  cleanupExpiredLoot(camX, camY, viewHalfW_M, viewHalfH_M, currentGameHour) {
    const despawnHrs = CONFIG.LOOT?.DESPAWN_HOURS ?? 24;
    this.lootDrops = this.lootDrops.filter(d => d.neverDespawns || (Math.abs(d.x - camX) <= viewHalfW_M + 1 && Math.abs(d.y - camY) <= viewHalfH_M + 1) || (currentGameHour - d.createdHour) < despawnHrs);
  }
}