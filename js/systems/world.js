import { REGISTRY, weightedPick } from '../registry.js';
import { CONFIG, CATALOG, BUSH_SPECIES } from '../config.js';

export { BUSH_SPECIES };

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

// ===== ШИРОТНЫЕ СЛОИ (1000 м, ВОЛНИСТОСТЬ ±100 м, ПОДСЛОИ 500 м) =====
const LAT_BANDS = [
  { id: 'north_mountains', minY: -Infinity, maxY: -1750 },
  { id: 'permafrost',      minY: -1750,     maxY: -1250 },
  { id: 'tundra',          minY: -1250,     maxY: -750  },
  { id: 'forest',          minY: -750,      maxY: -250  },
  { id: 'meadow',          minY: -250,      maxY: 250   },
  { id: 'jungle',          minY: 250,       maxY: 750   },
  { id: 'desert',          minY: 750,       maxY: 1250  },
  { id: 'south_mountains', minY: 1250,      maxY: Infinity },
];
const LAT_BLEND_HALF_M = 12;
const NORTH_BARRIER_LAT_Y = -1750;
const SOUTH_BARRIER_LAT_Y = 1250;
const STARTER_SAFE_RADIUS_M = 95;
const LOCAL_CELL_M = 340;
const SEA_CELL_M = 1050;
const SEA_BEACH_WIDTH_M = 16;

const HEX_RGB_CACHE = new Map();
function hexToRgb(hex) {
  let c = HEX_RGB_CACHE.get(hex);
  if (c) return c;
  const h = (hex || '#4b6e3f').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16) || 0x4b6e3f;
  c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  HEX_RGB_CACHE.set(hex, c);
  return c;
}
function getBiomeRgb(biomeId, isMap = false) {
  const b = REGISTRY.get('biomes', biomeId);
  return hexToRgb(isMap ? (b?.mapColor || b?.groundColor || '#4b6e3f') : (b?.groundColor || '#4b6e3f'));
}

function getWarpedLatY(x, y) {
  return y + fbm2D(x * 0.0046, y * 0.0046, 3, 17) * 52 + fbm2D(x * 0.016 + 11.3, y * 0.016 - 7.1, 2, 71) * 10;
}

function getLatitudeTempOffset(latY) {
  if (latY >= 0) {
    if (latY <= 250) return (latY / 250) * 4;
    if (latY <= 750) return 4 + ((latY - 250) / 500) * 12;
    if (latY <= 1250) return 16 + ((latY - 750) / 500) * 20;
    return 36 + Math.min(20, (latY - 1250) * 0.08);
  }
  if (latY >= -250) return (latY / 250) * 3;
  if (latY >= -750) return -3 + ((latY + 250) / 500) * 10;
  if (latY >= -1250) return -13 + ((latY + 750) / 500) * 24;
  if (latY >= -1750) return -37 + ((latY + 1250) / 500) * 88;
  return -125;
}

function getBaseLatWeights(latY) {
  let idx = LAT_BANDS.length - 1;
  for (let i = 0; i < LAT_BANDS.length; i++) if (latY < LAT_BANDS[i].maxY) { idx = i; break; }
  const cur = LAT_BANDS[idx], weights = [];
  if (idx > 0 && latY - cur.minY < LAT_BLEND_HALF_M) {
    const t = smoothstep(cur.minY - LAT_BLEND_HALF_M, cur.minY + LAT_BLEND_HALF_M, latY);
    weights.push({ biomeId: LAT_BANDS[idx - 1].id, weight: 1 - t }, { biomeId: cur.id, weight: t });
  } else if (idx < LAT_BANDS.length - 1 && cur.maxY - latY < LAT_BLEND_HALF_M) {
    const t = smoothstep(cur.maxY - LAT_BLEND_HALF_M, cur.maxY + LAT_BLEND_HALF_M, latY);
    weights.push({ biomeId: cur.id, weight: 1 - t }, { biomeId: LAT_BANDS[idx + 1].id, weight: t });
  } else {
    weights.push({ biomeId: cur.id, weight: 1 });
  }
  const subFrac = (Number.isFinite(cur.minY) && Number.isFinite(cur.maxY))
    ? clamp((latY - cur.minY) / Math.max(1, cur.maxY - cur.minY), 0, 1) : 0.5;
  return { primaryLatId: cur.id, subFrac, weights };
}

const LOCAL_POOLS_BY_LAYER = {
  permafrost: [{ id: 'cryo_crystals', weight: 42, rMin: 60, rMax: 220 }, { id: 'red_meadow', weight: 28, rMin: 55, rMax: 190 }, { id: 'rocky', weight: 20, rMin: 45, rMax: 150 }],
  tundra:     [{ id: 'cryo_crystals', weight: 30, rMin: 60, rMax: 200 }, { id: 'rocky', weight: 26, rMin: 48, rMax: 165 }, { id: 'red_meadow', weight: 14, rMin: 50, rMax: 165 }],
  forest:     [{ id: 'swamp', weight: 26, rMin: 55, rMax: 165 }, { id: 'toxic_forest', weight: 20, rMin: 55, rMax: 185 }, { id: 'rocky', weight: 18, rMin: 45, rMax: 160 }, { id: 'scorched_wasteland', weight: 14, rMin: 55, rMax: 175, southHalfOnly: true }],
  meadow:     [{ id: 'rocky', weight: 18, rMin: 45, rMax: 130 }],
  jungle:     [{ id: 'swamp', weight: 24, rMin: 55, rMax: 170 }, { id: 'toxic_forest', weight: 24, rMin: 55, rMax: 190 }, { id: 'acid_swamp', weight: 24, rMin: 55, rMax: 190 }],
  desert:     [{ id: 'magma_rifts', weight: 30, rMin: 65, rMax: 240 }, { id: 'scorched_wasteland', weight: 26, rMin: 55, rMax: 200 }, { id: 'acid_swamp', weight: 16, rMin: 50, rMax: 165 }, { id: 'rocky', weight: 16, rMin: 48, rMax: 160 }, { id: 'red_meadow', weight: 14, rMin: 55, rMax: 180 }],
};

let cachedLocalSeed = -1;
const localCellCache = new Map();
const seaCellCache = new Map();

function getSeaBiomeInCell(sx, sy) {
  const seed = CONFIG.WORLD_SEED || 1337;
  if (cachedLocalSeed !== seed) { cachedLocalSeed = seed; localCellCache.clear(); seaCellCache.clear(); }
  const key = ((sx + 32768) << 16) | ((sy + 32768) & 0xffff);
  if (seaCellCache.has(key)) return seaCellCache.get(key);

  const rng = mulberry32(hashGrid2D(sx, sy, 887));
  let result = null;
  if (rng() < 0.72) {
    // Центр моря строго внутри [0.28..0.72] ячейки 1050×1050 м:
    // мин. дистанция между центрами = 588 м, макс. радиус с шумом = 208 м -> мин. 172 м суши между любыми морями!
    const cx = (sx + 0.28 + rng() * 0.44) * SEA_CELL_M;
    const cy = (sy + 0.28 + rng() * 0.44) * SEA_CELL_M;
    const latY = getWarpedLatY(cx, cy);
    if (latY >= -1220 && latY <= 720) {
      let radius = 95 + rng() * 70;
      const maxOrig = Math.hypot(cx, cy) - STARTER_SAFE_RADIUS_M - 30;
      radius = Math.min(radius, maxOrig, (latY - (-1240)) * 0.78, (740 - latY) * 0.78);
      if (radius >= 85) {
        result = {
          uid: `sea_${sx}_${sy}`, biomeId: 'sea',
          cx: Number(cx.toFixed(1)), cy: Number(cy.toFixed(1)),
          radius: Number(radius.toFixed(1)),
          sizePower: Number((0.45 + 0.55 * clamp((radius - 85) / 80, 0, 1)).toFixed(3)),
          salt: ((sx * 131) ^ (sy * 257)) & 1023,
        };
      }
    }
  }
  seaCellCache.set(key, result);
  return result;
}

function getLocalBiomesInCell(gx, gy) {
  const seed = CONFIG.WORLD_SEED || 1337;
  if (cachedLocalSeed !== seed) { cachedLocalSeed = seed; localCellCache.clear(); seaCellCache.clear(); }
  const key = ((gx + 32768) << 16) | ((gy + 32768) & 0xffff);
  const hit = localCellCache.get(key);
  if (hit) return hit;

  const rng = mulberry32(hashGrid2D(gx, gy, 409)), list = [];
  const count = rng() < 0.72 ? 1 : (rng() < 0.48 ? 2 : 0);
  for (let i = 0; i < count; i++) {
    const cx = (gx + 0.16 + rng() * 0.68) * LOCAL_CELL_M, cy = (gy + 0.16 + rng() * 0.68) * LOCAL_CELL_M;
    const latY = getWarpedLatY(cx, cy);
    if (latY < NORTH_BARRIER_LAT_Y + 55 || latY > SOUTH_BARRIER_LAT_Y - 55) continue;
    const baseLat = getBaseLatWeights(latY), rawPool = LOCAL_POOLS_BY_LAYER[baseLat.primaryLatId];
    if (!rawPool?.length || (baseLat.primaryLatId === 'meadow' && rng() > 0.48)) continue;
    const pool = rawPool.filter(e => (!e.southHalfOnly || baseLat.subFrac >= 0.45) && REGISTRY.has('biomes', e.id));
    const picked = pool.length ? weightedPick(pool, rng) : null;
    if (!picked) continue;

    let radius = picked.rMin + (picked.rMax - picked.rMin) * Math.pow(rng(), 1.35);
    const maxOrig = Math.hypot(cx, cy) - STARTER_SAFE_RADIUS_M - 25;
    if (maxOrig < 40) continue;
    radius = Math.min(radius, maxOrig, (latY - (NORTH_BARRIER_LAT_Y + 20)) * 0.85, ((SOUTH_BARRIER_LAT_Y - 20) - latY) * 0.85);
    if (radius < 38) continue;

    const nearSea = getSeaBiomeInCell(Math.floor(cx / SEA_CELL_M), Math.floor(cy / SEA_CELL_M));
    if (nearSea && Math.hypot(cx - nearSea.cx, cy - nearSea.cy) < nearSea.radius * 1.28 + radius * 0.6) continue;

    list.push({
      uid: `lb_${gx}_${gy}_${i}`, biomeId: picked.id, cx: Number(cx.toFixed(1)), cy: Number(cy.toFixed(1)),
      radius: Number(radius.toFixed(1)), sizePower: Number((0.42 + 0.58 * clamp((radius - 38) / 205, 0, 1)).toFixed(3)),
      salt: (gx * 73 ^ gy * 199 ^ (i * 53)) & 1023,
    });
  }
  localCellCache.set(key, list);
  return list;
}

function evalLocalBiomeAt(lb, x, y) {
  const dist = Math.hypot(x - lb.cx, y - lb.cy);
  if (dist > lb.radius * 1.34) return null;
  const wFreq = clamp(2.1 / Math.max(80, lb.radius), 0.0045, 0.016);
  const effR = lb.radius * (1 + fbm2D(x * wFreq + lb.salt * 0.17, y * wFreq - lb.salt * 0.13, 2, 193) * 0.26);
  const edgeDistM = effR - dist;
  if (edgeDistM <= 0) return null;
  const blendW = clamp(12 + lb.radius * 0.045, 12, 28);
  return { lb, dist, effR, edgeDistM, blendW, weight: smoothstep(0, blendW, edgeDistM), centerFrac: clamp(edgeDistM / Math.max(1, effR), 0, 1) };
}

function sampleWorldField(x, y) {
  const latY = getWarpedLatY(x, y), baseLat = getBaseLatWeights(latY);
  const isBarrier = latY < NORTH_BARRIER_LAT_Y || latY > SOUTH_BARRIER_LAT_Y;
  let bestLocal = null;
  if (!isBarrier) {
    const seaLb = getSeaBiomeInCell(Math.floor(x / SEA_CELL_M), Math.floor(y / SEA_CELL_M));
    const seaHit = seaLb ? evalLocalBiomeAt(seaLb, x, y) : null;
    if (seaHit) {
      bestLocal = seaHit;
    } else {
      const gx0 = Math.floor(x / LOCAL_CELL_M), gy0 = Math.floor(y / LOCAL_CELL_M);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const lb of getLocalBiomesInCell(gx0 + dx, gy0 + dy)) {
          const hit = evalLocalBiomeAt(lb, x, y);
          if (hit && (!bestLocal || hit.weight > bestLocal.weight || (hit.weight === bestLocal.weight && hit.centerFrac > bestLocal.centerFrac))) bestLocal = hit;
        }
      }
    }
  }
  const weights = [], locW = bestLocal ? bestLocal.weight : 0, latScale = 1 - locW;
  for (const bw of baseLat.weights) if (bw.weight * latScale > 0.001) weights.push({ biomeId: bw.biomeId, weight: bw.weight * latScale });
  if (bestLocal && locW > 0.001) {
    const ex = weights.find(w => w.biomeId === bestLocal.lb.biomeId);
    if (ex) ex.weight += locW; else weights.push({ biomeId: bestLocal.lb.biomeId, weight: locW });
  }
  let primaryId = baseLat.primaryLatId, maxW = -1;
  for (const w of weights) if (w.weight > maxW) { maxW = w.weight; primaryId = w.biomeId; }
  const seaDepthM = (bestLocal?.lb.biomeId === 'sea') ? Math.max(0, bestLocal.edgeDistM - SEA_BEACH_WIDTH_M) : 0;
  const magmaCoreFrac = (bestLocal?.lb.biomeId === 'magma_rifts') ? clamp((bestLocal.centerFrac - 0.35) / 0.65, 0, 1) * bestLocal.lb.sizePower : 0;
  return { latY, isBarrier, primaryId, primaryLatId: baseLat.primaryLatId, subFrac: baseLat.subFrac, weights, bestLocal, seaDepthM, magmaCoreFrac };
}

function rollYieldRanges(ranges, rng = Math.random) {
  const out = {};
  if (!ranges) return out;
  for (const [id, r] of Object.entries(ranges)) out[id] = Array.isArray(r) ? randKg(rng, r[0], r[1]) : Number(r);
  return out;
}

// ===== ГЛАДКИЕ БЕРЕГА ОЗЁР (CATMULL-ROM) + RAY-CASTING =====
function generateSmoothPondPolygon(rng, avgRadius) {
  const ctrlCount = 9 + Math.floor(rng() * 5), aspect = 0.68 + rng() * 0.52, rot = rng() * Math.PI * 2;
  const cosR = Math.cos(rot), sinR = Math.sin(rot), ctrl = [];
  for (let i = 0; i < ctrlCount; i++) {
    const a = (i / ctrlCount) * Math.PI * 2 + (rng() - 0.5) * 0.22, rad = avgRadius * (0.72 + rng() * 0.46);
    const lx = Math.cos(a) * rad, ly = Math.sin(a) * rad * aspect;
    ctrl.push({ x: lx * cosR - ly * sinR, y: lx * sinR + ly * cosR });
  }
  const sub = 5, poly = []; let maxR = 1.8;
  for (let i = 0; i < ctrlCount; i++) {
    const p0 = ctrl[(i - 1 + ctrlCount) % ctrlCount], p1 = ctrl[i], p2 = ctrl[(i + 1) % ctrlCount], p3 = ctrl[(i + 2) % ctrlCount];
    for (let s = 0; s < sub; s++) {
      const t = s / sub, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      poly.push({ x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) });
      maxR = Math.max(maxR, Math.hypot(x, y));
    }
  }
  return { polygon: poly, radius: Number(maxR.toFixed(2)) };
}

function analyzePointInPond(px, py, pond) {
  const lx = px - pond.x, ly = py - pond.y, poly = pond.polygon;
  if (!poly || poly.length < 3) {
    const len = Math.hypot(lx, ly) || 1, sd = pond.radius - len;
    return { inside: sd > 0, signedDist: sd, depthM: Math.max(0, sd), outNx: lx / len, outNy: ly / len };
  }
  let inside = false, bestD2 = Infinity, nearX = 0, nearY = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if (((yi > ly) !== (yj > ly)) && (lx < ((xj - xi) * (ly - yi)) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
    const ex = xj - xi, ey = yj - yi, t = clamp(((lx - xi) * ex + (ly - yi) * ey) / (ex * ex + ey * ey || 1e-9), 0, 1);
    const cx = xi + ex * t, cy = yi + ey * t, d2 = (lx - cx) * (lx - cx) + (ly - cy) * (ly - cy);
    if (d2 < bestD2) { bestD2 = d2; nearX = cx; nearY = cy; }
  }
  const dist = Math.sqrt(bestD2);
  let outNx = 0, outNy = -1;
  if (dist > 1e-5) { outNx = (inside ? nearX - lx : lx - nearX) / dist; outNy = (inside ? nearY - ly : ly - nearY) / dist; }
  return { inside, signedDist: inside ? dist : -dist, depthM: inside ? dist : 0, outNx, outNy };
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

export class World {
  constructor() { this._timeRef = null; this.reset(); }

  reset() {
    this.chunks = new Map();
    this.ponds = [];
    this.seaPonds = new Map();
    this.lootDrops = [];
    this.plantedBushes = [];
    this.mapMarkers = [];
    this.fogCells = new Set();
    this.fogRevealedRects = [];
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

  revealFogAround(x, y, radiusM = CONFIG.FOG_REVEAL_RADIUS_M || 22, force = false) {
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

  getWorldBounds() {
    return { minY: NORTH_BARRIER_LAT_Y, maxY: SOUTH_BARRIER_LAT_Y, heightM: SOUTH_BARRIER_LAT_Y - NORTH_BARRIER_LAT_Y };
  }

  revealFogRect(minX, minY, maxX, maxY) {
    this.fogRevealedRects.push({
      minX: Math.min(minX, maxX), minY: Math.min(minY, maxY),
      maxX: Math.max(minX, maxX), maxY: Math.max(minY, maxY),
    });
  }

  isFogRevealed(wx, wy) {
    for (let i = 0; i < this.fogRevealedRects.length; i++) {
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

  isMountainBarrierAt(x, y, padM = 0) {
    const latY = getWarpedLatY(x, y);
    if (latY < NORTH_BARRIER_LAT_Y + padM || latY > SOUTH_BARRIER_LAT_Y - padM) return true;
    if (padM > 0) {
      for (const [dx, dy] of [[padM, 0], [-padM, 0], [0, padM], [0, -padM]]) {
        const ly = getWarpedLatY(x + dx, y + dy);
        if (ly < NORTH_BARRIER_LAT_Y || ly > SOUTH_BARRIER_LAT_Y) return true;
      }
    }
    return false;
  }

  constrainMovementByMountains(oldX, oldY, newX, newY) {
    let rx = newX, ry = newY, hitBarrier = false;
    for (let iter = 0; iter < 3; iter++) {
      const latY = getWarpedLatY(rx, ry);
      if (latY < NORTH_BARRIER_LAT_Y || latY > SOUTH_BARRIER_LAT_Y) {
        hitBarrier = true;
        const eps = 0.8;
        const gx = (getWarpedLatY(rx + eps, ry) - getWarpedLatY(rx - eps, ry)) / (2 * eps);
        const gy = (getWarpedLatY(rx, ry + eps) - getWarpedLatY(rx, ry - eps)) / (2 * eps);
        const target = latY < NORTH_BARRIER_LAT_Y ? NORTH_BARRIER_LAT_Y + 0.15 : SOUTH_BARRIER_LAT_Y - 0.15;
        const push = (target - latY) / (gx * gx + gy * gy || 1);
        rx += gx * push; ry += gy * push;
      } else break;
    }
    if (this.isMountainBarrierAt(rx, ry) && !this.isMountainBarrierAt(oldX, oldY)) return { x: oldX, y: oldY, hitBarrier: true };
    return { x: rx, y: ry, hitBarrier };
  }

  getBiomeBlendAt(x, y, forMap = false) {
    const f = sampleWorldField(x, y);
    let r = 0, g = 0, b = 0, wSum = 0;
    for (const e of f.weights) { const rgb = getBiomeRgb(e.biomeId, forMap); r += rgb[0] * e.weight; g += rgb[1] * e.weight; b += rgb[2] * e.weight; wSum += e.weight; }
    if (wSum > 0.001) { r /= wSum; g /= wSum; b /= wSum; } else { [r, g, b] = getBiomeRgb('meadow', forMap); }
    if (!f.bestLocal && !f.isBarrier) {
      if (f.primaryLatId === 'permafrost') { const s = (1 - f.subFrac) * 18; r = clamp(r + s, 0, 255); g = clamp(g + s, 0, 255); b = clamp(b + s + 4, 0, 255); }
      else if (f.primaryLatId === 'desert') { const s = f.subFrac * 16; r = clamp(r + s, 0, 255); g = clamp(g + s * 0.4, 0, 255); b = clamp(b - s * 0.6, 0, 255); }
    }
    const barrierDepth = f.isBarrier ? (f.latY < NORTH_BARRIER_LAT_Y ? NORTH_BARRIER_LAT_Y - f.latY : f.latY - SOUTH_BARRIER_LAT_Y) : 0;
    const barrierFrac = f.isBarrier ? smoothstep(0, 18, barrierDepth) : 0;
    return {
      primaryId: f.primaryId, weights: f.weights, rgb: [Math.round(r), Math.round(g), Math.round(b)],
      isBarrier: f.isBarrier, barrierFrac, latY: f.latY, seaDepthM: f.seaDepthM,
      seaEdgeDistM: (f.bestLocal?.lb.biomeId === 'sea') ? f.bestLocal.edgeDistM : 0,
      seaUid: f.bestLocal?.lb.biomeId === 'sea' ? f.bestLocal.lb.uid : null,
      magmaCoreFrac: f.magmaCoreFrac, depth: f.bestLocal ? f.bestLocal.centerFrac : 0.5,
      sizePower: f.bestLocal ? f.bestLocal.lb.sizePower : 0.5, subFrac: f.subFrac,
    };
  }

  getBiomeIdAt(cx, cy) { const s = CONFIG.CHUNK_SIZE_M; return sampleWorldField((cx + 0.5) * s, (cy + 0.5) * s).primaryId; }

  getBiomeSampleAt(x, y, hourOfDay = 12) {
    const f = sampleWorldField(x, y);
    const biome = REGISTRY.get('biomes', f.primaryId) || REGISTRY.list('biomes')[0] || { id: 'meadow', name: 'Поляна', tempOffset: 0 };
    let tempOffset = getLatitudeTempOffset(f.latY), dustLevel = 0, toxLevel = 0, acidLevel = 0, radLevel = 0, acidRain = false, depth = 0.5, sizePower = 0.5;
    if (f.bestLocal) {
      const lb = f.bestLocal.lb, locB = REGISTRY.get('biomes', lb.biomeId), hz = locB?.hazards || {}, w = f.bestLocal.weight;
      depth = f.bestLocal.centerFrac; sizePower = lb.sizePower;
      const effD = clamp(depth * sizePower, 0, 1);
      if (lb.biomeId === 'cryo_crystals') tempOffset -= (25 + Math.pow(depth, 1.35) * 195 * sizePower) * w;
      else if (lb.biomeId === 'magma_rifts') tempOffset += (26 + depth * 52 * sizePower) * w;
      else if (lb.biomeId === 'sea') tempOffset -= 2.5 * w;
      else if (locB?.tempOffset && !hz.magmaTempRange && !hz.cryoTempRange) tempOffset += (locB.tempOffset * 0.25) * w;
      const lerpH = (r) => (Array.isArray(r) ? Number(((r[0] + (r[1] - r[0]) * effD) * w).toFixed(2)) : 0);
      dustLevel = lerpH(hz.dustRange); toxLevel = lerpH(hz.toxRange); acidLevel = lerpH(hz.acidRange); radLevel = lerpH(hz.radRange);
      acidRain = Boolean(hz.acidRain && w > 0.35);
    }
    const baseTempOffset = tempOffset;
    if (biome.tempDayExtra) tempOffset += biome.tempDayExtra * Math.max(0, Math.sin(((hourOfDay - 6) / 24) * Math.PI * 2));
    if (biome.tempSwing) tempOffset += Math.sin(((hourOfDay - 9) / 24) * Math.PI * 2) * (biome.tempSwing * 0.5);
    return {
      biomeId: biome.id, biome, depth: Number(depth.toFixed(2)), sizePower, baseTempOffset, tempOffset: Number(tempOffset.toFixed(1)),
      humidity: biome.humidity ?? 0.5, windMult: biome.windMult ?? 1.0,
      isExtreme: Boolean(biome.isExtreme || f.isBarrier || tempOffset <= -35 || tempOffset >= 35),
      dustLevel, toxLevel, acidLevel, radLevel, acidRain, isBarrier: f.isBarrier, seaDepthM: f.seaDepthM, magmaCoreFrac: f.magmaCoreFrac,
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
    const f = sampleWorldField(x, y);
    const isSea = f.bestLocal?.lb.biomeId === 'sea';
    return { depthM: f.seaDepthM, seaUid: isSea ? f.bestLocal.lb.uid : null, edgeDistM: isSea ? f.bestLocal.edgeDistM : 0 };
  }

  computeInitialIceCm(x, y, waterQuality = 'dirty', time = null) {
    if (waterQuality === 'lava') return 0;
    const freezeT = CONFIG.WATER?.ICE_FREEZE_TEMP_C ?? 0;
    const thickT = CONFIG.WATER?.ICE_THICK_TEMP_C ?? -6;
    const effFreeze = waterQuality === 'salty' ? freezeT - 3 : freezeT;
    const sample = this.getBiomeSampleAt(x, y, time?.hourOfDay ?? 12);
    const localT = time
      ? time.getAmbientTemp(sample.tempOffset || 0, sample.isExtreme)
      : (13.5 + (sample.tempOffset || 0));
    if (localT >= effFreeze) return 0;
    if (localT <= thickT) {
      return Number(Math.min(35, Math.max(18, 18 + (thickT - localT) * 0.4)).toFixed(1));
    }
    return Number(Math.min(9.2, Math.max(3.0, (effFreeze - localT) * 1.4)).toFixed(1));
  }

  getOrCreateSeaPondProxy(seaUid, x, y) {
    let p = this.seaPonds.get(seaUid);
    if (!p) {
      const iceCm = this.computeInitialIceCm(x, y, 'salty', this._timeRef);
      p = { id: `sea_${seaUid}`, isSea: true, seaUid, kind: 'pond', name: 'Море (солёная вода)', iconKey: 'pond', x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), radius: 12, waterQuality: 'salty', iceThicknessCm: iceCm, iceHoles: [] };
      this.seaPonds.set(seaUid, p);
    } else { p.x = Number(x.toFixed(2)); p.y = Number(y.toFixed(2)); }
    return p;
  }

  getSeaPondProxyAt(x, y) { const s = this.getSeaDepthAt(x, y); return (s.seaUid && s.depthM > 0) ? this.getOrCreateSeaPondProxy(s.seaUid, x, y) : null; }

  computeSeaShoreAt(x, y) {
    const s = this.getSeaDepthAt(x, y);
    if (!s.seaUid || s.depthM > 0) return null;
    const dW = SEA_BEACH_WIDTH_M - s.edgeDistM;
    if (dW < 0 || dW > 2.2) return null;
    const eps = 0.8;
    const gx = this.getSeaDepthAt(x + eps, y).edgeDistM - this.getSeaDepthAt(x - eps, y).edgeDistM;
    const gy = this.getSeaDepthAt(x, y + eps).edgeDistM - this.getSeaDepthAt(x, y - eps).edgeDistM;
    return { pond: this.getOrCreateSeaPondProxy(s.seaUid, x, y), dist: Number(dW.toFixed(2)), rotationDeg: Math.round((Math.atan2(gy, gx) * 180) / Math.PI), waterQuality: 'salty' };
  }

  addCustomMarker({ title, desc = '', iconKey = 'mk_cross', x, y, tracked = false, isDeathMarker = false }) {
    const m = {
      id: `mk_${markerIdSeq++}`,
      title: (title || 'Метка').trim(),
      desc: (desc || '').trim(),
      iconKey,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      isAutoTent: false,
      tracked: Boolean(tracked),
      isDeathMarker: Boolean(isDeathMarker),
    };
    this.mapMarkers.push(m); return m;
  }
  removeMarker(id) { const idx = this.mapMarkers.findIndex(m => m.id === id); if (idx !== -1) this.mapMarkers.splice(idx, 1); }

  syncTentMarkers(structures) {
    const builtBases = structures.structures.filter(s => s.built && Boolean(REGISTRY.get('structures', s.kind)?.isSpawnPoint || s.kind === 'tent' || s.kind === 'dome'));
    const validIds = new Set(builtBases.map(t => t.id));
    this.mapMarkers = this.mapMarkers.filter(m => !m.isAutoTent || validIds.has(m.tentId));
    for (const t of builtBases) {
      const def = REGISTRY.get('structures', t.kind), cleanTitle = def?.name || t.name;
      const desc = t.kind === 'dome' ? `Купольная база R=${t.radius.toFixed(1)} м (${t.powered ? 'питание EU ✓' : 'автономно / 0 EU'}).` : 'Укрытие и точка возрождения.';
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
    for (let dx = -radiusChunks; dx <= radiusChunks; dx++) {
      for (let dy = -radiusChunks; dy <= radiusChunks; dy++) {
        const cx = cx0 + dx, cy = cy0 + dy, key = this.chunkKey(cx, cy);
        if (!this.chunks.has(key)) missing.push({ cx, cy, key, d2: dx * dx + dy * dy });
      }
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
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - t0 >= budgetMs) break;
    }
    return newlyCreated;
  }

  isPondTouchingSea(px, py, polygon, radius, marginM = 4.0) {
    if (this.getSeaDepthAt(px, py).edgeDistM > 0) return true;
    const pts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push([px + Math.cos(a) * (radius + marginM), py + Math.sin(a) * (radius + marginM)]);
      pts.push([px + Math.cos(a) * (radius * 0.55), py + Math.sin(a) * (radius * 0.55)]);
    }
    if (polygon?.length) {
      for (let i = 0; i < polygon.length; i += 4) {
        const vx = polygon[i].x, vy = polygon[i].y, len = Math.hypot(vx, vy) || 1;
        pts.push([px + vx + (vx / len) * marginM, py + vy + (vy / len) * marginM]);
      }
    }
    for (let i = 0; i < pts.length; i++) {
      if (this.getSeaDepthAt(pts[i][0], pts[i][1]).edgeDistM > 0) return true;
    }
    return false;
  }

  isPointInAnyPond(x, y, padM = 0) {
    const sea = this.getSeaDepthAt(x, y);
    if (sea.seaUid && sea.edgeDistM > SEA_BEACH_WIDTH_M - padM) return true;
    for (const p of this.ponds) {
      if (Math.hypot(x - p.x, y - p.y) > p.radius + padM + 1.0) continue;
      if (analyzePointInPond(x, y, p).signedDist > -padM) return true;
    }
    return false;
  }

  clearNodesInsidePond(pond, padM = 0.9) {
    const r = pond.radius + padM + 2.0, cs = CONFIG.CHUNK_SIZE_M;
    const minCx = Math.floor((pond.x - r) / cs), maxCx = Math.floor((pond.x + r) / cs);
    const minCy = Math.floor((pond.y - r) / cs), maxCy = Math.floor((pond.y + r) / cs);
    for (let cx = minCx; cx <= maxCx; cx++) for (let cy = minCy; cy <= maxCy; cy++) {
      const ch = this.chunks.get(this.chunkKey(cx, cy));
      if (!ch) continue;
      ch.nodes = ch.nodes.filter(n => n.kind === 'pond' || Math.hypot(n.x - pond.x, n.y - pond.y) > pond.radius + padM + 1.5 || analyzePointInPond(n.x, n.y, pond).signedDist <= -padM);
    }
  }

  generateChunk(cx, cy, biomeId = 'meadow', viewGuard = null) {
    const rng = mulberry32(hashChunk(cx, cy));
    const biome = REGISTRY.get('biomes', biomeId) || REGISTRY.list('biomes')[0];
    const size = CONFIG.CHUNK_SIZE_M, ox = cx * size, oy = cy * size, nodes = [];
    if (biome?.isBarrier) return { biomeId: biome.id, nodes };

    const isStarterChunk = cx === 0 && cy === 0;
    const pondChance = biome?.pondChance ?? 0.09;
    if (isStarterChunk || (!biome?.isSea && pondChance > 0 && rng() < pondChance)) {
      let targetR = Number(biome?.pondRadius ?? 12.0);
      if (isStarterChunk && biome?.starterPond) targetR = Number(biome.starterPond.radius ?? 4.8);
      else if (Array.isArray(biome?.pondDiameterRange) && biome.pondDiameterRange[1] >= 6) {
        const minD = Math.max(6, biome.pondDiameterRange[0]), maxD = Math.min(96, Math.max(minD, biome.pondDiameterRange[1]));
        targetR = (minD + (maxD - minD) * Math.pow(rng(), 1.35)) / 2;
      }
      const shape = generateSmoothPondPolygon(rng, targetR);
      const px = isStarterChunk && biome?.starterPond ? biome.starterPond.x : ox + 4 + rng() * (size - 8);
      const py = isStarterChunk && biome?.starterPond ? biome.starterPond.y : oy + 4 + rng() * (size - 8);
      const offScreenOk = isStarterChunk || !viewGuard || (
        Math.abs(px - viewGuard.x) > viewGuard.halfW + shape.radius + 6.0 ||
        Math.abs(py - viewGuard.y) > viewGuard.halfH + shape.radius + 6.0
      );
      if (offScreenOk && !this.isPondTouchingSea(px, py, shape.polygon, shape.radius, 4.0) && !this.isMountainBarrierAt(px, py, shape.radius + 2.0) && (isStarterChunk || Math.hypot(px, py) > shape.radius + 7.0) && !this.ponds.some(o => Math.hypot(px - o.x, py - o.y) < shape.radius + o.radius + 5.0)) {
        const wq = biome?.waterType || 'dirty';
        const initIceCm = this.computeInitialIceCm(px, py, wq, this._timeRef);
        const pondNode = { id: `n_${worldIdSeq++}`, kind: 'pond', name: wq === 'lava' ? 'Лавовое озеро' : 'Водоём', iconKey: 'pond', x: Number(px.toFixed(2)), y: Number(py.toFixed(2)), radius: shape.radius, diameterM: Number((shape.radius * 2).toFixed(1)), polygon: shape.polygon, waterQuality: wq, isLava: wq === 'lava', iceThicknessCm: initIceCm, iceHoles: [] };
        nodes.push(pondNode); this.ponds.push(pondNode); this.clearNodesInsidePond(pondNode, 0.9);
      }
    }

    const centerField = sampleWorldField(ox + size * 0.5, oy + size * 0.5);
    const spawn = (rateCfg, factory, clusterKind = null) => {
      if (!rateCfg || (rateCfg.chance !== undefined && rng() >= rateCfg.chance)) return;
      let count = randInt(rng, rateCfg.min ?? 1, rateCfg.max ?? 1);
      if (clusterKind === 'tree') {
        if (biome?.noTrees) return;
        const gC = perlin2D((ox + size * 0.5) * 0.028, (oy + size * 0.5) * 0.028, 911);
        if (gC > 0.58) count = Math.ceil(count * 1.45);
        if (biomeId === 'tundra' && centerField.subFrac < 0.45) count = Math.floor(count * 0.4);
      }
      for (let i = 0; i < count; i++) {
        const x = ox + 1.2 + rng() * (size - 2.4), y = oy + 1.2 + rng() * (size - 2.4);
        if (Math.hypot(x, y) < 1.8 || this.isMountainBarrierAt(x, y, 1.5) || this.isPointInAnyPond(x, y, 1.0)) continue;
        if (clusterKind === 'tree') {
          if (perlin2D(x * 0.028, y * 0.028, 911) < 0.41 && rng() < 0.84) continue;
        } else if (clusterKind === 'bush') {
          if (perlin2D(x * 0.042 + 17, y * 0.042 - 11, 977) < 0.36 && rng() < 0.78) continue;
        }
        const node = factory(x, y, rng);
        if (node) nodes.push(node);
      }
    };

    const rates = biome?.spawnRates || {};
    const stocks = CONFIG.GATHER?.STOCK_RANGES || { tree: [40, 60], thick_tree: [200, 250], clay: [20, 50], boulder: [50, 150], vein: [50, 120] };
    spawn(rates.stick, (x, y, r) => ({ id: `n_${worldIdSeq++}`, kind: 'stick', name: 'Палки на земле', x, y, radius: 0.45, baseMinutes: 0, yields: { wood: randKg(r, 0.15, 0.35) } }));
    spawn(rates.stone, (x, y, r) => ({ id: `n_${worldIdSeq++}`, kind: 'stone', name: 'Камень на земле', x, y, radius: 0.45, baseMinutes: 0, yields: { stone: randKg(r, 0.15, 0.35) } }));

    const speciesList = REGISTRY.list('bushSpecies');
    spawn(rates.bush, (x, y, r) => {
      const sp = weightedPick(speciesList, r); if (!sp) return null;
      const sproutId = sp.sproutItemId && REGISTRY.has('items', sp.sproutItemId) ? sp.sproutItemId : 'bush_sprout', dr = sp.sproutDropRange || [2, 4];
      return { id: `n_${worldIdSeq++}`, kind: 'bush', sub: sp.id, speciesKey: sp.id, sproutItemId: sproutId, name: sp.name, iconKey: sp.iconKey, x, y, radius: 0.65, harvested: false, harvestBaseMinutes: 5, chopBaseMinutes: 15, harvestYields: rollYieldRanges(sp.harvestYieldRanges, r), chopYields: { leaves: randKg(r, 0.55, 1.35), wood: randKg(r, 0.30, 0.75), [sproutId]: randInt(r, dr[0], dr[1]) } };
    }, 'bush');

    const wildCropPool = REGISTRY.list('crops').filter(c => c.id !== 'cactus' && Array.isArray(c.wildBiomes) && c.wildBiomes.includes(biome?.id || biomeId)).map(c => ({ crop: c, weight: c.wildWeight || 15 }));
    if (wildCropPool.length > 0) {
      spawn({ chance: 0.85, min: 1, max: 3 }, (x, y, r) => {
        const c = weightedPick(wildCropPool, r)?.crop; if (!c) return null;
        const sproutId = c.sproutItemId && REGISTRY.has('items', c.sproutItemId) ? c.sproutItemId : 'bush_sprout', dr = c.sproutDropRange || [2, 4];
        return { id: `n_${worldIdSeq++}`, kind: 'bush', isCrop: true, isWildCrop: true, sub: c.id, speciesKey: c.id, sproutItemId: sproutId, name: `Дикий ${c.name.toLowerCase()}`, iconKey: c.iconKey, x, y, radius: 0.58, harvested: false, harvestBaseMinutes: 4, chopBaseMinutes: 4, harvestYields: { [c.output]: randKg(r, c.yieldKg[0], c.yieldKg[1]), [sproutId]: randInt(r, dr[0], dr[1]) }, chopYields: { leaves: randKg(r, 0.15, 0.35), [sproutId]: randInt(r, 1, 2) } };
      }, 'bush');
    }

    spawn(rates.tree, (x, y, r) => {
      const yields = { wood: randKg(r, stocks.tree[0], stocks.tree[1]), leaves: randKg(r, 0.8, 1.8) }, total = sumYieldValues(yields);
      return { id: `n_${worldIdSeq++}`, kind: 'tree', name: 'Маленькое дерево', iconKey: 'tree', x, y, radius: 0.75, treeState: 'alive', leafless: false, savedLeaves: yields.leaves, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: 'wood', isTimedGather: true, maxStockKg: total, remainingKg: total, yields };
    }, 'tree');

    spawn(rates.thick_tree, (x, y, r) => {
      const yields = { wood: randKg(r, stocks.thick_tree[0], stocks.thick_tree[1]), leaves: randKg(r, 2.5, 5.0) }, total = sumYieldValues(yields);
      return { id: `n_${worldIdSeq++}`, kind: 'thick_tree', name: 'Большое дерево', iconKey: 'thick_tree', x, y, radius: 1.0, canopyRadius: 1.0, trunkRadius: 0.32, treeState: 'alive', leafless: false, savedLeaves: yields.leaves, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: 'wood', isTimedGather: true, maxStockKg: total, remainingKg: total, yields };
    }, 'tree');

    const boulderExtras = (biome?.boulderExtras || ['coal', 'copper_ore', 'iron_ore', 'sulfur', 'saltpeter']).filter(id => REGISTRY.has('items', id));
    spawn(rates.boulder, (x, y, r) => {
      const yields = { stone: randKg(r, stocks.boulder[0], stocks.boulder[1]) };
      if (boulderExtras.length > 0) {
        const p1 = boulderExtras[Math.floor(r() * boulderExtras.length)], p2 = boulderExtras[Math.floor(r() * boulderExtras.length)], extra = randKg(r, 1.5, 4.5);
        if (p1 === p2) yields[p1] = extra; else { const h = Number((extra * 0.55).toFixed(2)); yields[p1] = h; yields[p2] = Number((extra - h).toFixed(2)); }
      }
      const total = sumYieldValues(yields);
      return { id: `n_${worldIdSeq++}`, kind: 'boulder', name: 'Камень', x, y, radius: 0.85, requiresTool: 'stone', gatherCategory: 'stone', primaryResource: 'stone', isTimedGather: true, maxStockKg: total, remainingKg: total, yields };
    });

    spawn(rates.clay, (x, y, r) => {
      const clayKg = randKg(r, stocks.clay[0], stocks.clay[1]);
      return { id: `n_${worldIdSeq++}`, kind: 'clay', name: 'Глина', x, y, radius: 0.72, preferredTool: 'clay', gatherCategory: 'clay', primaryResource: 'clay', isTimedGather: true, maxStockKg: clayKg, remainingKg: clayKg, yields: { clay: clayKg } };
    });

    const veinTypes = biome?.veinTypes || [];
    const richMult = centerField.bestLocal ? (0.85 + centerField.bestLocal.lb.sizePower * 0.75) : 1.0;
    spawn(rates.vein, (x, y, r) => {
      const pick = weightedPick(veinTypes, r); if (!pick) return null;
      const oreKg = Number((randKg(r, stocks.vein[0], stocks.vein[1]) * richMult).toFixed(1)), yields = { [pick.ore]: oreKg, stone: Number((oreKg * 0.25).toFixed(2)) }, total = sumYieldValues(yields);
      return { id: `n_${worldIdSeq++}`, kind: 'vein', sub: pick.sub, name: pick.name, iconKey: pick.iconKey, x, y, radius: 0.95, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: pick.ore, isTimedGather: true, maxStockKg: total, remainingKg: total, yields };
    });

    if ((biome?.oilPoolChance || 0) > 0 && rng() < biome.oilPoolChance) {
      const x = ox + 3 + rng() * (size - 6), y = oy + 3 + rng() * (size - 6);
      if (Math.hypot(x, y) > 8 && !this.isMountainBarrierAt(x, y, 2.0) && !this.isPointInAnyPond(x, y, 1.5)) nodes.push({ id: `n_${worldIdSeq++}`, kind: 'oil_pool', name: 'Нефтяная лужа', iconKey: 'oil_pool', x, y, radius: 1.15, isOilPool: true, baseMinutes: 0, yields: {} });
    }
    if (biome?.id === 'scorched_wasteland') {
      spawn({ min: 2, max: 4 }, (x, y, r) => {
        const isCoal = r() < 0.55, amt = randKg(r, 15, 40);
        return { id: `n_${worldIdSeq++}`, kind: isCoal ? 'charcoal_log' : 'dead_tree', name: isCoal ? 'Угольное бревно' : 'Сухостой', iconKey: isCoal ? 'charcoal_log' : 'dead_tree', x, y, radius: 0.78, treeState: isCoal ? 'charred' : 'dead', leafless: true, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: isCoal ? 'coal' : 'wood_chips', isTimedGather: true, maxStockKg: amt, remainingKg: amt, yields: isCoal ? { coal: amt } : { wood_chips: amt } };
      });
    }
    if (biome?.id === 'desert' || biome?.id === 'scorched_wasteland') {
      spawn(biome.id === 'desert' ? { min: 2, max: 4 } : { chance: 0.45, min: 1, max: 2 }, (x, y, r) => ({
        id: `n_${worldIdSeq++}`, kind: 'cactus', name: 'Кактус', iconKey: 'cactus', x, y, radius: 0.62, baseMinutes: 0, yields: { cactus_flesh: randKg(r, 0.35, 0.85), sprout_cactus: randInt(r, 2, 4) },
      }));
    }
    if (biome?.id === 'cryo_crystals') {
      spawn({ min: 2, max: 3 }, (x, y, r) => {
        const amt = Number((randKg(r, 15, 38) * richMult).toFixed(1));
        return { id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'cryo', name: 'Залежи хладагента', iconKey: 'salt', x, y, radius: 0.9, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'coolant', isTimedGather: true, maxStockKg: amt, remainingKg: amt, yields: { coolant: amt } };
      });
    }
    if (biome?.id === 'magma_rifts') {
      spawn({ chance: 0.92, min: 2, max: 5 }, (x, y, r) => ({
        id: `n_${worldIdSeq++}`, kind: 'magma_rift', name: 'Магматический разлом', iconKey: 'magma_rift',
        x, y, radius: 1.05, rotationDeg: Math.round(r() * 360), scale: Number((0.8 + r() * 0.55).toFixed(2)),
        baseMinutes: 0, yields: {},
      }));
      spawn({ chance: 0.78, min: 1, max: centerField.magmaCoreFrac >= 0.55 ? 3 : 2 }, (x, y, r) => {
        const cr = randInt(r, 2, centerField.magmaCoreFrac >= 0.55 ? 6 : 4), st = randKg(r, 8, 16);
        const yields = { magma_crystal: cr, stone: st }, total = sumYieldValues(yields);
        return { id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'copper', name: 'Магматическая жила', iconKey: 'magma_crystal', x, y, radius: 0.95, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'magma_crystal', isTimedGather: true, maxStockKg: total, remainingKg: total, yields };
      });
    }
    if ((biome?.id === 'rocky' || biome?.id === 'red_meadow' || biome?.id === 'permafrost') && rng() < 0.55) {
      spawn({ min: 1, max: 1 }, (x, y, r) => {
        const amt = randKg(r, 40, 90), yields = { lead_ore: amt, stone: Number((amt * 0.2).toFixed(1)) }, total = sumYieldValues(yields);
        return { id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'iron', name: 'Свинцовый рудник', iconKey: 'iron_ore', x, y, radius: 0.95, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'lead_ore', isTimedGather: true, maxStockKg: total, remainingKg: total, yields };
      });
    }
    if (biome?.id === 'red_meadow') {
      const sample = this.getBiomeSampleAt(ox + size / 2, oy + size / 2);
      for (const n of nodes) if (n.kind !== 'pond') n.radLevel = Number((sample.radLevel * 0.35).toFixed(1));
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
    const allWater = [...this.ponds, ...this.seaPonds.values()];
    for (const p of allWater) {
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
    if (pond?.isSea) {
      const s = this.getSeaDepthAt(playerX, playerY);
      if (s.depthM > 0) return { x: Number(playerX.toFixed(2)), y: Number(playerY.toFixed(2)) };
      const sh = this.computeSeaShoreAt(playerX, playerY);
      if (sh) { const rad = (sh.rotationDeg * Math.PI) / 180; return { x: Number((playerX + Math.cos(rad) * (sh.dist + 0.7)).toFixed(2)), y: Number((playerY + Math.sin(rad) * (sh.dist + 0.7)).toFixed(2)) }; }
      return { x: Number(pond.x.toFixed(2)), y: Number(pond.y.toFixed(2)) };
    }
    if (analyzePointInPond(playerX, playerY, pond).inside) return { x: Number(playerX.toFixed(2)), y: Number(playerY.toFixed(2)) };
    const dx = pond.x - playerX, dy = pond.y - playerY, dist = Math.hypot(dx, dy) || 1;
    for (let step = 0.4; step <= Math.min(dist, 4.0); step += 0.3) {
      const tx = playerX + (dx / dist) * step, ty = playerY + (dy / dist) * step;
      if (analyzePointInPond(tx, ty, pond).inside) return { x: Number((tx + (dx / dist) * 0.35).toFixed(2)), y: Number((ty + (dy / dist) * 0.35).toFixed(2)) };
    }
    return { x: Number(pond.x.toFixed(2)), y: Number(pond.y.toFixed(2)) };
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
        const chunk = Math.min(amt, ratio >= 0.999 ? amt : Number((amt * ratio).toFixed(2)));
        if (chunk > 0.001) { takenMap[id] = chunk; node.yields[id] = Number(Math.max(0, amt - chunk).toFixed(3)); actualTaken += chunk; }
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
    const sea = this.getSeaDepthAt(x, y);
    if (sea.seaUid && sea.depthM > 0) {
      const proxy = this.getOrCreateSeaPondProxy(sea.seaUid, x, y);
      const iceState = this.getPondIceState(proxy);
      if (iceState === 'thick') return { inWater: false, onIce: true, isSea: true, iceState, depthM: Number(sea.depthM.toFixed(2)), depthFrac: 0, pond: proxy };
      return { inWater: iceState === 'open', onIce: false, isSea: true, iceState, depthM: Number(sea.depthM.toFixed(2)), depthFrac: clamp(sea.depthM / maxWade, 0, 1), pond: proxy };
    }
    for (const n of this.ponds) {
      if (Math.hypot(x - n.x, y - n.y) > n.radius + 0.5) continue;
      const res = analyzePointInPond(x, y, n);
      if (res.inside) {
        if (n.waterQuality === 'lava') {
          return { inWater: false, inLava: true, onIce: false, isSea: false, iceState: 'none', depthM: Number(res.depthM.toFixed(2)), depthFrac: clamp(res.depthM / maxWade, 0, 1), pond: n };
        }
        const iceState = this.getPondIceState(n);
        if (iceState === 'thick') return { inWater: false, inLava: false, onIce: true, isSea: false, iceState, depthM: Number(res.depthM.toFixed(2)), depthFrac: 0, pond: n };
        return { inWater: iceState === 'open', inLava: false, onIce: false, isSea: false, iceState, depthM: Number(res.depthM.toFixed(2)), depthFrac: clamp(res.depthM / maxWade, 0, 1), pond: n };
      }
    }
    return { inWater: false, inLava: false, onIce: false, isSea: false, iceState: 'none', depthM: 0, depthFrac: 0, pond: null };
  }

  getLavaThermalAt(x, y) {
    let temp = null;
    let inLava = false;
    let onRift = false;
    const maxWade = CONFIG.WATER?.MAX_WADE_DEPTH_M ?? 2.0;

    for (const n of this.ponds) {
      if (n.waterQuality !== 'lava') continue;
      if (Math.hypot(x - n.x, y - n.y) > n.radius + 14.0) continue;
      const res = analyzePointInPond(x, y, n);
      if (res.inside) {
        inLava = true;
        const depthT = 1100 + clamp(res.depthM / Math.max(0.5, maxWade), 0, 1) * 100;
        temp = temp === null ? depthT : Math.max(temp, depthT);
      } else {
        const outDist = -res.signedDist;
        if (outDist <= 1.0) {
          temp = temp === null ? 800 : Math.max(temp, 800);
        } else if (outDist <= 12.0) {
          const frac = 1 - (outDist - 1.0) / 11.0;
          const shoreT = 65 + (800 - 65) * frac * frac;
          temp = temp === null ? shoreT : Math.max(temp, shoreT);
        }
      }
    }

    for (const n of this.getVisibleNodes(x, y, 7, 7)) {
      if (n.kind !== 'magma_rift') continue;
      const d = Math.hypot(x - n.x, y - n.y);
      const effR = 0.85 * (n.scale || 1);
      if (d <= effR) {
        onRift = true;
        temp = temp === null ? 320 : Math.max(temp, 320);
      } else if (d <= 5.2) {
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

    const seaNew = this.getSeaDepthAt(rx, ry);
    if (seaNew.seaUid && seaNew.depthM > 0) {
      const proxy = this.getOrCreateSeaPondProxy(seaNew.seaUid, rx, ry);
      const iceState = this.getPondIceState(proxy);
      if (iceState !== 'thick') {
        const lim = iceState === 'thin' ? 0.0 : maxWade;
        const oldD = this.getSeaDepthAt(oldX, oldY).depthM;
        for (let iter = 0; iter < 3; iter++) {
          const cur = this.getSeaDepthAt(rx, ry);
          if (cur.depthM > lim) {
            hitLimit = true;
            if (oldD > lim && cur.depthM < oldD) break;
            const eps = 0.6;
            const gx = (this.getSeaDepthAt(rx + eps, ry).edgeDistM - this.getSeaDepthAt(rx - eps, ry).edgeDistM) / (2 * eps);
            const gy = (this.getSeaDepthAt(rx, ry + eps).edgeDistM - this.getSeaDepthAt(rx, ry - eps).edgeDistM) / (2 * eps);
            const gl = Math.hypot(gx, gy) || 1, push = cur.depthM - lim + 0.02;
            rx -= (gx / gl) * push; ry -= (gy / gl) * push;
          } else break;
        }
        if (this.getSeaDepthAt(rx, ry).depthM > lim + 0.08 && !(oldD > lim && this.getSeaDepthAt(rx, ry).depthM < oldD)) return { x: oldX, y: oldY, hitLimit: true };
      }
    }

    for (const n of this.ponds) {
      if (Math.hypot(rx - n.x, ry - n.y) > n.radius + 0.6) continue;
      const iceState = this.getPondIceState(n);
      if (iceState === 'thick') continue;
      const limitDepth = iceState === 'thin' ? 0.0 : maxWade;
      const oldRes = analyzePointInPond(oldX, oldY, n);
      for (let iter = 0; iter < 2; iter++) {
        const res = analyzePointInPond(rx, ry, n);
        if (res.inside && res.depthM > limitDepth) {
          hitLimit = true;
          if (oldRes.inside && oldRes.depthM > limitDepth && res.depthM < oldRes.depthM) break;
          const push = res.depthM - limitDepth + 0.002;
          rx += res.outNx * push; ry += res.outNy * push;
        } else break;
      }
      const finalRes = analyzePointInPond(rx, ry, n);
      if (finalRes.inside && finalRes.depthM > limitDepth + 0.05 && !(oldRes.inside && oldRes.depthM > limitDepth && finalRes.depthM < oldRes.depthM)) return { x: oldX, y: oldY, hitLimit: true };
    }
    return { x: rx, y: ry, hitLimit };
  }

  getTreeShelterAt(x, y) {
    for (const n of this.getVisibleNodes(x, y, 3, 3)) {
      if (n.kind === 'thick_tree' && n.treeState !== 'dead' && n.treeState !== 'charred' && Math.hypot(x - n.x, y - n.y) <= (n.canopyRadius || 1.0)) return { underBigTree: true, tree: n };
    }
    return { underBigTree: false, tree: null };
  }

  canPlantAt(x, y, localTemp, structures, speciesOrCropKey = null) {
    if (this.isMountainBarrierAt(x, y)) return { ok: false, reason: 'Нельзя сажать в горах.' };
    const sp = speciesOrCropKey ? (REGISTRY.get('bushSpecies', speciesOrCropKey) || REGISTRY.get('crops', speciesOrCropKey)) : null;
    const stopLow = sp?.stopTemp?.[0] ?? sp?.stopLow ?? CONFIG.PLANT.CROP_STOP_LOW ?? 0;
    const stopHigh = sp?.stopTemp?.[1] ?? sp?.stopHigh ?? CONFIG.PLANT.CROP_STOP_HIGH ?? 58;
    if (localTemp <= stopLow || localTemp >= stopHigh) return { ok: false, reason: `Посадка запрещена при ${localTemp.toFixed(0)}°C (нужно >${stopLow}°C и <${stopHigh}°C)!` };
    for (const s of structures.structures) {
      const d = Math.hypot(s.x - x, s.y - y);
      if (s.kind === 'dome') { if (Math.abs(d - s.radius) < 0.75) return { ok: false, reason: 'Нельзя сажать в стену купола.' }; }
      else if (d < s.radius + 0.8) return { ok: false, reason: 'Слишком близко к структуре.' };
    }
    for (const p of this.plantedBushes) if (Math.hypot(p.x - x, p.y - y) < 1.05) return { ok: false, reason: 'Здесь уже растёт растение.' };
    if (this.isPointInAnyPond(x, y, 0.25)) return { ok: false, reason: 'Нельзя сажать в воду или на лёд.' };
    for (const n of this.getVisibleNodes(x, y, 2.2, 2.2)) {
      if (n.isPlanted || n.kind === 'pond' || n.kind === 'stick' || n.kind === 'stone') continue;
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
      if ((time ? time.isStormActive(sample.isExtreme) : false) && !fx.inDome && !fx.protectedFromStorm) {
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
    for (const p of this.ponds) { const pad = (p.radius || 0) + 3; if (Math.abs(p.x - camX) <= viewHalfW_M + pad && Math.abs(p.y - camY) <= viewHalfH_M + pad) list.push(p); }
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
      if (r === 0) {
        scanChunk(cx0, cy0);
      } else {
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

  extractNearbyEntry(dropId, entryIndex, amount) {
    const drop = this.lootDrops.find(d => d.id === dropId);
    if (!drop?.entries?.[entryIndex]) return null;
    const src = drop.entries[entryIndex], take = Math.min(src.amount, Number(amount)); if (take <= 0) return null;
    const extracted = { ...src, amount: Number(take.toFixed(4)) };
    if (Math.abs(take - src.amount) < 0.0005) drop.entries.splice(entryIndex, 1); else src.amount = Number((src.amount - take).toFixed(4));
    if (!drop.entries.length) this.removeLootDrop(drop.id);
    return extracted;
  }

  addOrMergeNearbyLooseItem(x, y, itemObj, currentGameHour, stackable = false) {
    if (!itemObj) return null;
    const nearLoose = this.lootDrops.find(d => d.kind === 'loose' && Math.hypot(d.x - x, d.y - y) <= 1.2);
    if (nearLoose) {
      if (stackable) {
        const ex = nearLoose.entries.find(e => e.id === itemObj.id && !e.radLevel && !itemObj.radLevel);
        if (ex) { ex.amount = Number((ex.amount + itemObj.amount).toFixed(4)); nearLoose.createdHour = currentGameHour; return nearLoose; }
      }
      nearLoose.entries.push({ ...itemObj }); nearLoose.createdHour = currentGameHour; return nearLoose;
    }
    return this.addLootDrop({ x: x + 0.35, y: y + 0.35, kind: 'loose', entries: [{ ...itemObj }], createdHour: currentGameHour });
  }

  cleanupExpiredLoot(camX, camY, viewHalfW_M, viewHalfH_M, currentGameHour) {
    const despawnHrs = CONFIG.LOOT?.DESPAWN_HOURS ?? 24;
    this.lootDrops = this.lootDrops.filter(d => d.neverDespawns || (Math.abs(d.x - camX) <= viewHalfW_M + 1 && Math.abs(d.y - camY) <= viewHalfH_M + 1) || (currentGameHour - d.createdHour) < despawnHrs);
  }
}