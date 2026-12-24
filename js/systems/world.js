// EMERGENT_TERRAIN_V2_NOPONDS_COLLIDERS
import { REGISTRY, weightedPick } from '../registry.js';
import { CONFIG, CATALOG, BUSH_SPECIES } from '../config.js';
import { STRUCTURE_DEFS } from '../data/structures.js';

export { BUSH_SPECIES };

export const CLIFF_THRESHOLDS = [0.56, 0.82, 1.08];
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
/* EMERGENT_BASINS_AND_ANOMALIES_V2 */
/* STARTER_200_AND_PEAKS_V9 */
const STARTER_SAFE_RADIUS_M = 200;
const BASIN_DEPTH_SCALE = 44.0;
/* ANOM_2X_SIZE_V6 */
const ANOM_CELL_M = 780; // заражённые и локальные биомы в 2 раза крупнее
const SEA_CELL_M = 840;  // частые крупные моря (~6-8 на полосу карты)
const LAKE_CELL_M = 285; // частые пресные озёра и магмовые озёра
const MTN_CELL_M = 760;  // одиночные горные вершины и редкие короткие хребты

/* STARTER_ORGANIC_HELPERS_V10 */
let cachedBasinSeed = -1;
let cachedStarterLake = null;
const anomCellCache = new Map();
const seaCellCache = new Map();
const lakeCellCache = new Map();
const mountainCellCache = new Map();

function ensureBasinCaches() {
  const seed = CONFIG.WORLD_SEED || 1337;
  if (cachedBasinSeed !== seed) {
    cachedBasinSeed = seed;
    cachedStarterLake = null;
    anomCellCache.clear();
    seaCellCache.clear();
    lakeCellCache.clear();
    mountainCellCache.clear();
  }
}

function getStarterMeadowFadeAt(x, y) {
  const d0 = Math.hypot(x, y);
  if (d0 >= 360) return 0;
  // Органический изрезанный контур поляны с лопастями и заливами (разный для каждого сида)
  const n1 = (perlin2D(x * 0.0085 + 3.7, y * 0.0085 - 5.1, 953) - 0.5) * 2;
  const n2 = (perlin2D(x * 0.019 - 7.3, y * 0.019 + 4.9, 967) - 0.5) * 2;
  const scale = 0.98 + clamp(n1 * 0.26 + n2 * 0.12, -0.20, 0.36);
  const effInner = STARTER_SAFE_RADIUS_M * scale; // ~156..268 м
  const effOuter = effInner + 76;
  if (d0 >= effOuter) return 0;
  if (d0 <= effInner) return 1;
  return smoothstep(effOuter, effInner, d0);
}

function getStarterLakeInfo() {
  ensureBasinCaches();
  if (cachedStarterLake) return cachedStarterLake;
  const rng = mulberry32(hashGrid2D(0, 0, 991));
  const ang = rng() * Math.PI * 2;
  const dist = 76 + rng() * 52; // случайное место на поляне, в стороне от центра (0,0)
  const cx = Math.cos(ang) * dist;
  const cy = Math.sin(ang) * dist;
  const radius = 16 + rng() * 10; // небольшое озеро (~32..52 м)
  const rot = rng() * Math.PI;
  const sx = 1.18 + rng() * 0.26;
  const sy = 0.72 + rng() * 0.18;
  const maxDepth = 0.17 + rng() * 0.06;
  const salt = Math.floor(rng() * 1024);
  cachedStarterLake = {
    uid: 'starter_lake_0', cx, cy, radius, rot,
    cosR: Math.cos(rot), sinR: Math.sin(rot), sx, sy, maxDepth, salt,
    maxCheck: radius * sx * 1.48 + 44,
  };
  return cachedStarterLake;
}

function evalStarterLakeAt(x, y) {
  const st = getStarterLakeInfo();
  const dx = x - st.cx, dy = y - st.cy;
  if (Math.abs(dx) > st.maxCheck || Math.abs(dy) > st.maxCheck) return null;
  const lx = (dx * st.cosR + dy * st.sinR) / st.sx;
  const ly = (-dx * st.sinR + dy * st.cosR) / st.sy;
  const dist = Math.hypot(lx, ly);
  if (dist > st.radius * 1.48 + 44) return null;
  const warp = (perlin2D(x * 0.036 + st.salt * 0.17, y * 0.036 - st.salt * 0.13, 977) - 0.5) * 0.56
             + (perlin2D(x * 0.082 - st.salt * 0.11, y * 0.082 + st.salt * 0.19, 983) - 0.5) * 0.24;
  const effR = st.radius * (1 + clamp(warp, -0.34, 0.36));
  if (dist > effR + 40) return null;
  const blend = smoothstep(effR + 14, effR - 6, dist);
  const plainBlend = smoothstep(effR + 40, effR + 14, dist);
  const targetH = -0.02 - smoothstep(effR, effR * 0.30, dist) * st.maxDepth;
  return {
    uid: st.uid, blend, plainBlend, targetH, dist, effR,
    isLava: false, isHuge: false, waterQuality: 'dirty',
  };
}

function getSwirledLatY(x, y) {
  return y
    + fbm2D(x * 0.00145, y * 0.00145, 2, 17) * 290
    + (perlin2D(x * 0.0048 + 7.3, y * 0.0048 - 4.1, 71) - 0.5) * 90;
}

function getContinuousLatTemp(latY) {
  if (latY >= 0) {
    if (latY <= 340) return (latY / 340) * 5;
    if (latY <= 860) return 5 + ((latY - 340) / 520) * 18;
    if (latY <= 1380) return 23 + ((latY - 860) / 520) * 39; // широкий плавный разогрев пустыня -> магма
    return Math.min(785, 62 + (latY - 1380) * 0.23);          // плавный рост до +800°C (база +15°C)
  }
  if (latY >= -340) return (latY / 340) * 5;
  if (latY >= -860) return -5 + ((latY + 340) / 520) * 18;
  if (latY >= -1380) return -23 + ((latY + 860) / 520) * 31;
  return Math.max(-165, -54 + (latY + 1380) * 0.068);          // на севере не ниже -150°C
}

function mixRgb(c1, c2, t) {
  const k = clamp(t, 0, 1);
  return [c1[0] + (c2[0] - c1[0]) * k, c1[1] + (c2[1] - c1[1]) * k, c1[2] + (c2[2] - c1[2]) * k];
}

/* PURE_SEA_EXCLUSION_V3 */
function isCircleNearAnySea(cx, cy, padM = 40) {
  const gx0 = Math.floor(cx / SEA_CELL_M), gy0 = Math.floor(cy / SEA_CELL_M);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const sc = getSeaBasinCell(gx0 + dx, gy0 + dy);
      if (!sc) continue;
      if (Math.hypot(cx - sc.cx, cy - sc.cy) < sc.radius * 1.24 + padM) return true;
    }
  }
  return false;
}

function getLocalAnomCell(gx, gy) {
  ensureBasinCaches();
  const key = ((gx + 32768) << 16) | ((gy + 32768) & 0xffff);
  if (anomCellCache.has(key)) return anomCellCache.get(key);

  const rng = mulberry32(hashGrid2D(gx, gy, 409));
  let res = null;
  if (rng() < 0.88) {
    const cx = (gx + 0.22 + rng() * 0.56) * ANOM_CELL_M;
    const cy = (gy + 0.22 + rng() * 0.56) * ANOM_CELL_M;
    const latY = getSwirledLatY(cx, cy);
    if (Math.hypot(cx, cy) > STARTER_SAFE_RADIUS_M + 320 && latY > -1280 && latY < 1180) {
      const baseT = getContinuousLatTemp(latY);
      const moist = perlin2D(cx * 0.0032 - 23.5, cy * 0.0032 + 31.2, 521);
      const pool = [];
      if (baseT < -10) pool.push({ kind: 'cryo_crystals', weight: 38 });
      if (baseT > 12) pool.push({ kind: 'magma_rifts', weight: 34 });
      if (baseT > 2 && moist < 0.48) pool.push({ kind: 'scorched_wasteland', weight: 28 });
      if (baseT > -10 && baseT < 28 && moist > 0.34) pool.push({ kind: 'toxic_forest', weight: 30 });
      if (baseT > -4 && moist > 0.38) pool.push({ kind: 'acid_swamp', weight: 28 });
      pool.push({ kind: 'red_meadow', weight: 24 });

      const picked = weightedPick(pool, rng);
      if (picked) {
        const radius = Number((158 + rng() * 86).toFixed(1)); // ×2 радиус (~316..488 м диаметр)
        // Не ставим центр заражённого биома внутри моря
        if (isCircleNearAnySea(cx, cy, 85)) {
          anomCellCache.set(key, null);
          return null;
        }
        const salt = ((gx * 73) ^ (gy * 199)) & 1023;
        const subPools = [];
        if (picked.kind === 'magma_rifts') {
          const ang0 = rng() * Math.PI * 2;
          const off0 = radius * (0.08 + rng() * 0.14);
          subPools.push({
            uid: `anomlava_${gx}_${gy}_0`,
            cx: cx + Math.cos(ang0) * off0,
            cy: cy + Math.sin(ang0) * off0,
            r: clamp(radius * (0.16 + rng() * 0.06), 24, 46),
            depth: 0.24 + rng() * 0.08,
            salt: (salt + 17) & 1023,
          });
          if (rng() < 0.85) {
            const ang1 = ang0 + Math.PI * (0.75 + rng() * 0.5);
            const off1 = radius * (0.20 + rng() * 0.12);
            subPools.push({
              uid: `anomlava_${gx}_${gy}_1`,
              cx: cx + Math.cos(ang1) * off1,
              cy: cy + Math.sin(ang1) * off1,
              r: clamp(radius * (0.14 + rng() * 0.06), 20, 38),
              depth: 0.22 + rng() * 0.07,
              salt: (salt + 53) & 1023,
            });
          }
        }
        res = {
          gx, gy, kind: picked.kind,
          cx: Number(cx.toFixed(1)), cy: Number(cy.toFixed(1)),
          radius, salt, subPools,
        };
      }
    }
  }
  anomCellCache.set(key, res);
  return res;
}

/* FAST_ANOM_WIDE_GRAD_V7 */
function evalLocalAnomalyAt(x, y) {
  const gx0 = Math.floor(x / ANOM_CELL_M), gy0 = Math.floor(y / ANOM_CELL_M);
  const fx = x - gx0 * ANOM_CELL_M, fy = y - gy0 * ANOM_CELL_M;
  const reach = 312;
  const dx0 = fx < reach ? -1 : 0, dx1 = fx > ANOM_CELL_M - reach ? 1 : 0;
  const dy0 = fy < reach ? -1 : 0, dy1 = fy > ANOM_CELL_M - reach ? 1 : 0;

  let weights = null;
  let primaryKind = null, primaryWeight = 0, maxCenterFrac = 0, primaryRadius = 0;
  let bestSubPool = null;

  for (let dx = dx0; dx <= dx1; dx++) {
    const gx = gx0 + dx;
    for (let dy = dy0; dy <= dy1; dy++) {
      const cell = getLocalAnomCell(gx, gy0 + dy);
      if (!cell) continue;
      const dist = Math.hypot(x - cell.cx, y - cell.cy);
      if (dist <= cell.radius * 1.24) {
        const warp = clamp((perlin2D(x * 0.007 + cell.salt * 0.13, y * 0.007 - cell.salt * 0.11, 193) - 0.5) * 0.34, -0.20, 0.22);
        const effR = cell.radius * (1 + warp);
        const edgeDist = effR - dist;
        if (edgeDist > 0) {
          // БОЛЬШОЙ плавный градиент для токсичных, кислотных, радиационных и экстремальных биомов
          const blendW = clamp(cell.radius * 0.68, 115, 190);
          const w = smoothstep(0, blendW, edgeDist);
          const cFrac = clamp(edgeDist / Math.max(1, effR), 0, 1);
          if (!weights) weights = { toxic_forest: 0, acid_swamp: 0, scorched_wasteland: 0, red_meadow: 0, cryo_crystals: 0, magma_rifts: 0 };
          weights[cell.kind] = Math.max(weights[cell.kind], w);
          if (w > primaryWeight) { primaryWeight = w; primaryKind = cell.kind; primaryRadius = cell.radius; }
          if (cFrac > maxCenterFrac) maxCenterFrac = cFrac;
        }
      }
      if (cell.subPools.length) {
        for (let pi = 0; pi < cell.subPools.length; pi++) {
          const sp = cell.subPools[pi];
          const pd = Math.hypot(x - sp.cx, y - sp.cy);
          if (pd > sp.r * 1.25 + 24) continue;
          const pw = clamp((perlin2D(x * 0.032 + sp.salt * 0.19, y * 0.032 - sp.salt * 0.17, 733) - 0.5) * 0.38, -0.20, 0.22);
          const effR = sp.r * (1 + pw);
          const blend = smoothstep(effR + 22, effR - 8, pd);
          if (blend > 0.001) {
            const targetH = -0.02 - smoothstep(effR, effR * 0.32, pd) * sp.depth;
            if (!bestSubPool || targetH < bestSubPool.targetH) {
              bestSubPool = { uid: sp.uid, blend, targetH, dist: pd, effR, isLava: true, isHuge: false, waterQuality: 'lava' };
            }
          }
        }
      }
    }
  }
  if (!weights && !bestSubPool) return null;
  return { kind: primaryKind, weight: primaryWeight, weights, centerFrac: maxCenterFrac, radius: primaryRadius, subPool: bestSubPool };
}

function getSeaBasinCell(gx, gy) {
  ensureBasinCaches();
  const key = ((gx + 32768) << 16) | ((gy + 32768) & 0xffff);
  if (seaCellCache.has(key)) return seaCellCache.get(key);

  const rng = mulberry32(hashGrid2D(gx, gy, 809));
  let res = null;
  const cx = (gx + 0.24 + rng() * 0.52) * SEA_CELL_M;
  const cy = (gy + 0.24 + rng() * 0.52) * SEA_CELL_M;
  if (Math.hypot(cx, cy) >= 420) {
    const latY = getSwirledLatY(cx, cy);
    const isSouthMagma = latY >= 1200;
    const isPolar = latY <= -1180;
    const chance = isSouthMagma ? 0.86 : isPolar ? 0.42 : 0.72;
    if (rng() < chance) {
      const radius = isSouthMagma ? (120 + rng() * 88) : isPolar ? (95 + rng() * 65) : (105 + rng() * 78);
      res = {
        uid: isSouthMagma ? `magmasea_${gx}_${gy}` : `sea_${gx}_${gy}`,
        cx, cy, radius,
        maxDepth: isSouthMagma ? (0.34 + rng() * 0.12) : (0.32 + rng() * 0.14),
        isLava: isSouthMagma,
        isHuge: true,
        salt: ((gx * 97) ^ (gy * 251)) & 1023,
      };
    }
  }
  seaCellCache.set(key, res);
  return res;
}

function evalSeaBasinAt(x, y) {
  const gx0 = Math.floor(x / SEA_CELL_M), gy0 = Math.floor(y / SEA_CELL_M);
  const fx = x - gx0 * SEA_CELL_M, fy = y - gy0 * SEA_CELL_M;
  /* SEA_FLAT_PLAIN_COLLAR_V4 */
  const reach = 350;
  /* FAST_SEA_LOOP_V7 */
  const dx0 = fx < reach ? -1 : 0, dx1 = fx > SEA_CELL_M - reach ? 1 : 0;
  const dy0 = fy < reach ? -1 : 0, dy1 = fy > SEA_CELL_M - reach ? 1 : 0;

  let best = null;
  for (let dx = dx0; dx <= dx1; dx++) {
    const gx = gx0 + dx;
    for (let dy = dy0; dy <= dy1; dy++) {
      const cell = getSeaBasinCell(gx, gy0 + dy);
      if (!cell) continue;
      const dist = Math.hypot(x - cell.cx, y - cell.cy);
      if (dist > cell.radius * 1.24 + 90) continue;
      const warp = clamp(fbm2D(x * 0.0082 + cell.salt * 0.17, y * 0.0082 - cell.salt * 0.13, 2, 701) * 0.34, -0.22, 0.24);
      const effR = cell.radius * (1 + warp);
      const margin = dist - effR;
      if (margin > 84) continue;
      const blend = smoothstep(effR + 46, effR - 14, dist);
      const plainBlend = smoothstep(effR + 84, effR + 28, dist);
      const targetH = -0.02 - smoothstep(effR, effR * 0.32, dist) * cell.maxDepth;
      const score = blend > 0.001 ? targetH * blend : plainBlend * 0.01;
      if (!best || score < (best.blend > 0.001 ? best.targetH * best.blend : best.plainBlend * 0.01)) {
        best = { uid: cell.uid, blend, plainBlend, targetH, dist, effR, isLava: cell.isLava, isHuge: true };
      }
    }
  }
  return best;
}

function getLakeBasinCell(gx, gy) {
  ensureBasinCaches();
  const key = ((gx + 32768) << 16) | ((gy + 32768) & 0xffff);
  if (lakeCellCache.has(key)) return lakeCellCache.get(key);

  const rng = mulberry32(hashGrid2D(gx, gy, 887));
  let res = null;
  const cx = (gx + 0.24 + rng() * 0.52) * LAKE_CELL_M;
  const cy = (gy + 0.24 + rng() * 0.52) * LAKE_CELL_M;
  if (Math.hypot(cx, cy) >= 265) {
    const latY = getSwirledLatY(cx, cy);
    const baseT = getContinuousLatTemp(latY);
    const moist = perlin2D(cx * 0.0030 - 23.5, cy * 0.0030 + 31.2, 521);
    const anom = evalLocalAnomalyAt(cx, cy);
    /* FULL_LAKE_CONTAGION_V6 */
    let isMagma = latY >= 1180 || Boolean(anom?.weights?.magma_rifts > 0.05);
    const isDryDesert = !isMagma && baseT >= 18 && moist < 0.38;
    const isPolar = latY <= -1180;
    const chance = isMagma ? 0.70 : isDryDesert ? 0.14 : isPolar ? 0.28 : (moist > 0.56 ? 0.44 : 0.34);
    if (rng() < chance) {
      const radius = isMagma ? (30 + rng() * 34) : isDryDesert ? (20 + rng() * 18) : (24 + rng() * 28);
      if (isCircleNearAnySea(cx, cy, radius * 1.24 + 42)) {
        lakeCellCache.set(key, null);
        return null;
      }
      let lakeWq = isMagma ? 'lava' : 'dirty';
      if (!isMagma) {
        let hitLava = false, hitAcid = false, hitTox = false, hitRad = false;
        const probes = [[cx, cy]];
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          probes.push([cx + Math.cos(a) * radius * 1.24, cy + Math.sin(a) * radius * 1.24]);
        }
        for (let i = 0; i < 4; i++) {
          const a = ((i + 0.5) / 4) * Math.PI * 2;
          probes.push([cx + Math.cos(a) * radius * 0.65, cy + Math.sin(a) * radius * 0.65]);
        }
        for (let i = 0; i < probes.length; i++) {
          const pa = evalLocalAnomalyAt(probes[i][0], probes[i][1]);
          if (!pa?.weights) continue;
          if (pa.weights.magma_rifts > 0.02) hitLava = true;
          if (pa.weights.acid_swamp > 0.02) hitAcid = true;
          if (pa.weights.toxic_forest > 0.02) hitTox = true;
          if (pa.weights.red_meadow > 0.02) hitRad = true;
        }
        if (hitLava) { isMagma = true; lakeWq = 'lava'; }
        else if (hitAcid) lakeWq = 'acid';
        else if (hitTox) lakeWq = 'toxic';
        else if (hitRad) lakeWq = 'radioactive';
      }
      res = {
        uid: isMagma ? `magmalake_${gx}_${gy}` : `lake_${gx}_${gy}`,
        cx, cy, radius,
        maxDepth: isMagma ? (0.20 + rng() * 0.10) : (0.18 + rng() * 0.08),
        isLava: isMagma,
        isHuge: false,
        waterQuality: lakeWq,
        salt: ((gx * 131) ^ (gy * 293)) & 1023,
      };
    }
  }
  lakeCellCache.set(key, res);
  return res;
}

function evalLakeBasinAt(x, y) {
  const gx0 = Math.floor(x / LAKE_CELL_M), gy0 = Math.floor(y / LAKE_CELL_M);
  const fx = x - gx0 * LAKE_CELL_M, fy = y - gy0 * LAKE_CELL_M;
  /* LAKE_FLAT_PLAIN_COLLAR_V4 */
  const reach = 140;
  /* FAST_LAKE_LOOP_V7 */
  const dx0 = fx < reach ? -1 : 0, dx1 = fx > LAKE_CELL_M - reach ? 1 : 0;
  const dy0 = fy < reach ? -1 : 0, dy1 = fy > LAKE_CELL_M - reach ? 1 : 0;

  let best = null;
  for (let dx = dx0; dx <= dx1; dx++) {
    const gx = gx0 + dx;
    for (let dy = dy0; dy <= dy1; dy++) {
      const cell = getLakeBasinCell(gx, gy0 + dy);
      if (!cell) continue;
      const dist = Math.hypot(x - cell.cx, y - cell.cy);
      if (dist > cell.radius * 1.24 + 58) continue;
      const warp = clamp((perlin2D(x * 0.022 + cell.salt * 0.19, y * 0.022 - cell.salt * 0.13, 761) - 0.5) * 0.42, -0.22, 0.22);
      const effR = cell.radius * (1 + warp);
      if (dist - effR > 54) continue;
      const blend = smoothstep(effR + 24, effR - 8, dist);
      const plainBlend = smoothstep(effR + 54, effR + 18, dist);
      const targetH = -0.02 - smoothstep(effR, effR * 0.34, dist) * cell.maxDepth;
      const score = blend > 0.001 ? targetH * blend : plainBlend * 0.01;
      if (!best || score < (best.blend > 0.001 ? best.targetH * best.blend : best.plainBlend * 0.01)) {
        best = { uid: cell.uid, blend, plainBlend, targetH, dist, effR, isLava: cell.isLava, isHuge: false, waterQuality: cell.waterQuality || (cell.isLava ? 'lava' : 'dirty') };
      }
    }
  }
  return best;
}

export function rawElevationParts(x, y) {
  const cont = fbm2D(x * 0.0020, y * 0.0020, 2, 101);
  /* JAGGED_FREQUENT_CLIFFS_BASE_V7 */
  let h = rawCliffHeightFast(x, y, cont);

  // Врезка крупных морей, пресных озёр и магмовых озёр/морей
  const sea = evalSeaBasinAt(x, y);
  const lake = evalLakeBasinAt(x, y);
  const anom = evalLocalAnomalyAt(x, y);

  /* WATER_ON_FLAT_PLAIN_V4 */
  let seaInfo = sea, lakeInfo = lake;
  if (sea && sea.plainBlend > 0.001 && h > 0.32) {
    h = lerp(h, 0.32, sea.plainBlend);
  }
  if (lake && lake.plainBlend > 0.001 && h > 0.32) {
    h = lerp(h, 0.32, lake.plainBlend);
  }
  if (sea && sea.blend > 0.001) {
    h = lerp(h, sea.targetH, sea.blend);
  }
  const inSeaGuard = Boolean(sea && sea.blend > 0.02 && sea.dist <= sea.effR + 34);
  if (!inSeaGuard) {
    if (lake && lake.blend > 0.001) {
      const cand = lerp(h, lake.targetH, lake.blend);
      if (cand < h) h = cand;
    }
    if (anom?.subPool && anom.subPool.blend > 0.001) {
      const cand = lerp(h, anom.subPool.targetH, anom.subPool.blend);
      if (cand < h) { h = cand; lakeInfo = anom.subPool; }
    }
  }

  /* STARTER_ORGANIC_MEADOW_AND_LAKE_V10 */
  const stFade = getStarterMeadowFadeAt(x, y);
  if (stFade > 0) {
    h = h * (1 - stFade) + 0.34 * stFade;
    if (stFade > 0.35) { seaInfo = null; lakeInfo = null; }
  }
  const stLake = evalStarterLakeAt(x, y);
  if (stLake && stLake.blend > 0.001) {
    const cand = lerp(h, stLake.targetH, stLake.blend);
    if (cand < h) { h = cand; lakeInfo = stLake; }
  } else if (stLake && !lakeInfo) {
    lakeInfo = stLake;
  }
  return { h, cont, seaInfo, lakeInfo, anom };
}

export function rawElevationAt(x, y) { return rawElevationParts(x, y).h; }

/* FLAT_SEA_LEVEL_PLAIN_V4 */
export function getElevationLevel(h) {
  if (h < 0.0) return -1;
  if (h < CLIFF_THRESHOLDS[0]) return 1;
  if (h < CLIFF_THRESHOLDS[1]) return 2;
  if (h < CLIFF_THRESHOLDS[2]) return 3;
  return 4;
}
/* ISOLATED_PEAKS_AND_RARE_RIDGES_V9 */
function getMountainCell(gx, gy) {
  ensureBasinCaches();
  const key = ((gx + 32768) << 16) | ((gy + 32768) & 0xffff);
  if (mountainCellCache.has(key)) return mountainCellCache.get(key);

  const rng = mulberry32(hashGrid2D(gx, gy, 941));
  let res = null;
  if (rng() < 0.62) {
    const cx = (gx + 0.22 + rng() * 0.56) * MTN_CELL_M;
    const cy = (gy + 0.22 + rng() * 0.56) * MTN_CELL_M;
    const isRidge = rng() < 0.22; // 78% одиночные вершины, 22% редкие короткие хребты
    const radius = isRidge ? (52 + rng() * 32) : (58 + rng() * 54);
    const segHalf = isRidge ? (62 + rng() * 68) : 0;
    const ang = rng() * Math.PI * 2;
    const minOriginDist = STARTER_SAFE_RADIUS_M + 85 + radius + segHalf;
    if (Math.hypot(cx, cy) >= minOriginDist && !isCircleNearAnySea(cx, cy, radius * 0.65)) {
      const dx = Math.cos(ang) * segHalf, dy = Math.sin(ang) * segHalf;
      const ax = cx - dx, ay = cy - dy, bx = cx + dx, by = cy + dy;
      const ex = bx - ax, ey = by - ay;
      res = {
        cx, cy, isRidge, radius, halfW: radius,
        ax, ay, bx, by, ex, ey,
        segLenSq: Math.max(1, ex * ex + ey * ey),
        height: isRidge ? (0.58 + rng() * 0.30) : (0.62 + rng() * 0.36),
        salt: ((gx * 157) ^ (gy * 311)) & 1023,
      };
    }
  }
  mountainCellCache.set(key, res);
  return res;
}

function evalMountainHeightAt(x, y) {
  const gx0 = Math.floor(x / MTN_CELL_M), gy0 = Math.floor(y / MTN_CELL_M);
  const fx = x - gx0 * MTN_CELL_M, fy = y - gy0 * MTN_CELL_M;
  const reach = 250;
  const dx0 = fx < reach ? -1 : 0, dx1 = fx > MTN_CELL_M - reach ? 1 : 0;
  const dy0 = fy < reach ? -1 : 0, dy1 = fy > MTN_CELL_M - reach ? 1 : 0;

  let maxH = 0;
  for (let dx = dx0; dx <= dx1; dx++) {
    const gx = gx0 + dx;
    for (let dy = dy0; dy <= dy1; dy++) {
      const cell = getMountainCell(gx, gy0 + dy);
      if (!cell) continue;
      let d, baseR;
      if (cell.isRidge) {
        const proj = clamp(((x - cell.ax) * cell.ex + (y - cell.ay) * cell.ey) / cell.segLenSq, 0, 1);
        const px = cell.ax + cell.ex * proj, py = cell.ay + cell.ey * proj;
        d = Math.hypot(x - px, y - py);
        baseR = cell.halfW * (0.72 + 0.28 * Math.sin(proj * Math.PI));
      } else {
        d = Math.hypot(x - cell.cx, y - cell.cy);
        baseR = cell.radius;
      }
      if (d > baseR * 1.38) continue;
      const warp = (perlin2D(x * 0.015 + cell.salt * 0.17, y * 0.015 - cell.salt * 0.13, 281) - 0.5) * 0.44
                 + (perlin2D(x * 0.036 - cell.salt * 0.09, y * 0.036 + cell.salt * 0.21, 283) - 0.5) * 0.18;
      const effR = baseR * (1 + warp);
      if (d >= effR) continue;
      const t = 1 - d / effR;
      const hPeak = Math.pow(t, 1.35) * cell.height;
      if (hPeak > maxH) maxH = hPeak;
    }
  }
  return maxH;
}

function rawCliffHeightFast(x, y, contOpt = null) {
  const cont = contOpt !== null ? contOpt : fbm2D(x * 0.0020, y * 0.0020, 2, 101);
  const hills = (perlin2D(x * 0.0044 + 13.7, y * 0.0044 - 9.2, 211) - 0.5) * 2;
  const mtnH = evalMountainHeightAt(x, y);
  const crag = mtnH > 0.02 ? (perlin2D(x * 0.026 + 17.3, y * 0.026 - 11.9, 277) - 0.5) * 0.052 * Math.min(1, mtnH * 2) : 0;
  return Math.max(0.08, 0.28 + cont * 0.16 + hills * 0.10 + mtnH + crag);
}
function evaluateCliffRaw(x, y, h, blastedCliffs = null, parts = null) {
  const level = getElevationLevel(h);
  const flatCliff = {
    h, level, nearCliff: false, isCliffWall: false, isPass: true, isBlasted: false,
    distM: 99, halfW: CLIFF_HALF_WIDTH_M, effHalfW: 0, cliffStrength: 0, side: 0,
    threshold: CLIFF_THRESHOLDS[0], lowLevel: 1, highLevel: 2, gx: 0, gy: 0, gMag: 0,
  };
  if (h < 0.0 || h < CLIFF_THRESHOLDS[0] - 0.12) return flatCliff;

  let waterFade = 1.0;
  if (parts?.seaInfo && parts.seaInfo.dist <= parts.seaInfo.effR + 82) {
    waterFade = Math.min(waterFade, smoothstep(parts.seaInfo.effR + 54, parts.seaInfo.effR + 82, parts.seaInfo.dist));
  }
  if (parts?.lakeInfo && parts.lakeInfo.dist <= parts.lakeInfo.effR + 54) {
    waterFade = Math.min(waterFade, smoothstep(parts.lakeInfo.effR + 30, parts.lakeInfo.effR + 54, parts.lakeInfo.dist));
  }
  if (parts?.anom?.subPool && parts.anom.subPool.dist <= parts.anom.subPool.effR + 40) {
    waterFade = Math.min(waterFade, smoothstep(parts.anom.subPool.effR + 22, parts.anom.subPool.effR + 40, parts.anom.subPool.dist));
  }
  if (waterFade < 0.05) return flatCliff;

  let bestThr = CLIFF_THRESHOLDS[0], bestIdx = 0, minAbs = Infinity;
  for (let i = 0; i < CLIFF_THRESHOLDS.length; i++) {
    const d = Math.abs(h - CLIFF_THRESHOLDS[i]);
    if (d < minAbs) { minAbs = d; bestThr = CLIFF_THRESHOLDS[i]; bestIdx = i; }
  }
  if (minAbs > 0.12) {
    return { ...flatCliff, threshold: bestThr, lowLevel: bestIdx + 1, highLevel: bestIdx + 2 };
  }

  const eps = 1.8;
  const gx = (rawCliffHeightFast(x + eps, y) - rawCliffHeightFast(x - eps, y)) / (2 * eps);
  const gy = (rawCliffHeightFast(x, y + eps) - rawCliffHeightFast(x, y - eps)) / (2 * eps);
  const gMag = Math.hypot(gx, gy);
  const distM = minAbs / Math.max(0.0014, gMag);

  const thickNoise = perlin2D(x * 0.042 + 9.4, y * 0.042 - 6.1, 919);
  const halfW = 1.05 + thickNoise * 1.45 + bestIdx * 0.18;

  let isBlasted = false, blastFade = 1.0;
  if (blastedCliffs?.length) {
    for (let i = 0; i < blastedCliffs.length; i++) {
      const b = blastedCliffs[i];
      const bd = Math.hypot(x - b.x, y - b.y);
      if (bd <= b.r) { isBlasted = true; blastFade = 0; break; }
      if (bd < b.r + 1.4) blastFade = Math.min(blastFade, smoothstep(b.r, b.r + 1.4, bd));
    }
  }

  const gradAng = Math.atan2(gy, gx);
  const rotNoise = perlin2D(x * 0.0065 + 13.1 + bestIdx * 3.7, y * 0.0065 - 7.7 - bestIdx * 2.3, 619) * Math.PI;
  const dualAxis = Math.cos(2 * (gradAng - rotNoise));
  const dualExitFade = 1 - smoothstep(0.50, 0.78, dualAxis);

  const passNoise = perlin2D(x * 0.022 + 41.3, y * 0.022 - 19.7, 613);
  const extraPassFade = 1 - smoothstep(0.68, 0.86, passNoise);
  const slopeFade = smoothstep(0.0032, 0.0064, gMag);

  const cliffStrength = clamp(slopeFade * dualExitFade * extraPassFade * blastFade * waterFade, 0, 1);
  const effHalfW = halfW * cliffStrength;
  const isPass = !isBlasted && cliffStrength < 0.28;
  const side = h >= bestThr ? 1 : -1;
  const isCliffWall = !isPass && !isBlasted && distM <= effHalfW;

  return {
    h, level, nearCliff: distM <= halfW + 1.8, isCliffWall, isPass, isBlasted,
    distM, halfW, effHalfW, cliffStrength, side, threshold: bestThr, lowLevel: bestIdx + 1, highLevel: bestIdx + 2,
    gx, gy, gMag,
  };
}/* SOFT_GRADIENTS_FAST_V8 */
function sampleWorldField(x, y, blastedCliffs = null, skipCliffs = false) {
  const latY = getSwirledLatY(x, y);
  const { h, cont, seaInfo, lakeInfo, anom } = rawElevationParts(x, y);
  const level = getElevationLevel(h);

  const elevTempDelta = h < 0.24 ? lerp(3.0, 0, smoothstep(0, 0.24, h)) : -smoothstep(0.36, 1.38, h) * 30.0;
  const climNoise = (perlin2D(x * 0.0024 + 19.1, y * 0.0024 - 11.4, 419) - 0.5) * 24;
  let baseTemp = getContinuousLatTemp(latY) + climNoise + elevTempDelta;

  /* STARTER_ORGANIC_FADE_V10 */
  const starterFade = getStarterMeadowFadeAt(x, y);
  const keepWorld = 1 - starterFade;
  if (starterFade > 0) baseTemp *= keepWorld;

  let moisture = perlin2D(x * 0.0030 - 23.5, y * 0.0030 + 31.2, 521);
  moisture += smoothstep(0.28, 0.0, h) * 0.22;
  moisture -= smoothstep(0.75, 1.25, h) * 0.18;
  moisture -= smoothstep(22, 52, baseTemp) * 0.55;
  moisture -= smoothstep(-32, -85, baseTemp) * 0.45;
  moisture = clamp(moisture, 0, 1);

  const northPoleFrac = smoothstep(-740, -2500, latY);
  const southMagmaEnter = smoothstep(720, 1780, latY);
  const southStorm = smoothstep(1180, 2650, latY);
  const highElevWind = smoothstep(0.68, 1.35, h);
  const minWindFrac = clamp(Math.max(northPoleFrac, southStorm, highElevWind * 0.58), 0, 1);
  const minWindMs = minWindFrac * STORM_MAX_WIND_MS;
  const polarStorm = clamp(Math.max(northPoleFrac, highElevWind * smoothstep(-12, -36, baseTemp) * 0.72), 0, 1);

  let toxLevel = 0, acidLevel = 0, acidRain = false, dustLevel = 0, radLevel = 0;
  let cryoIntensity = northPoleFrac * 0.55;
  let magmaIntensity = southMagmaEnter;
  let anomCenterFrac = Math.max(northPoleFrac, southStorm);

  if (anom?.weights) {
    const aw = anom.weights;
    anomCenterFrac = Math.max(anomCenterFrac, anom.centerFrac);
    if (aw.toxic_forest > 0.001) toxLevel = aw.toxic_forest * (1.2 + anom.centerFrac * 6.8);
    if (aw.acid_swamp > 0.001) { acidLevel = aw.acid_swamp * (1.2 + anom.centerFrac * 6.8); acidRain = aw.acid_swamp > 0.30; }
    if (aw.scorched_wasteland > 0.001) dustLevel = aw.scorched_wasteland * (1.2 + anom.centerFrac * 8.8);
    if (aw.red_meadow > 0.001) radLevel = aw.red_meadow * (2.0 + anom.centerFrac * 23.0);
    if (aw.cryo_crystals > 0.001) cryoIntensity = Math.max(cryoIntensity, aw.cryo_crystals * (0.45 + anom.centerFrac * 0.55));
    if (aw.magma_rifts > 0.001) magmaIntensity = Math.max(magmaIntensity, aw.magma_rifts * (0.45 + anom.centerFrac * 0.55));
  }

  let tempOffset = baseTemp;
  if (cryoIntensity > 0.002) tempOffset -= cryoIntensity * 65;
  if (magmaIntensity > 0.002) tempOffset += magmaIntensity * 48 * smoothstep(1650, 1080, latY);
  tempOffset = clamp(tempOffset, -165, 785);

  const basinDepthM = h < 0 ? -h * BASIN_DEPTH_SCALE : 0;
  let isHugeSea = false, basinIsLava = false, seaUid = null, lakeWq = null;
  if (h < 0) {
    if (seaInfo && seaInfo.blend >= 0.04 && seaInfo.dist <= seaInfo.effR + 30) {
      isHugeSea = true;
      basinIsLava = Boolean(seaInfo.isLava);
      seaUid = seaInfo.uid;
    } else if (lakeInfo && lakeInfo.blend >= 0.04) {
      isHugeSea = false;
      basinIsLava = Boolean(lakeInfo.isLava);
      seaUid = lakeInfo.uid;
      lakeWq = lakeInfo.waterQuality || (basinIsLava ? 'lava' : 'dirty');
    } else {
      isHugeSea = false;
      basinIsLava = magmaIntensity >= 0.44;
      seaUid = `basin_${Math.floor(x / 180)}_${Math.floor(y / 180)}`;
      lakeWq = basinIsLava ? 'lava' : 'dirty';
    }
  }
  if (isHugeSea) {
    toxLevel = 0; acidLevel = 0; acidRain = false; radLevel = 0;
    if (!basinIsLava) dustLevel = 0;
  }
  const isLavaSea = h < 0 && basinIsLava;
  const seaDepthM = (h < 0 && !isLavaSea) ? basinDepthM : 0;
  const waterQuality = isLavaSea ? 'lava' : isHugeSea ? 'salty' : (lakeWq || 'dirty');

  const warpX = (perlin2D(x * 0.0042 + 3.7, y * 0.0042 - 2.1, 607) - 0.5) * 68;
  const warpY = (perlin2D(x * 0.0042 - 5.3, y * 0.0042 + 4.9, 617) - 0.5) * 68;
  const wxG = x + warpX, wyG = y + warpY;

  const coldT = smoothstep(0, -40, tempOffset);
  const hotT = smoothstep(6, 38, tempOffset);

  // Мягкие средние плавные градиенты между обычными биомами
  const forestNoise = perlin2D(wxG * 0.0034 + 11.4, wyG * 0.0034 - 8.7, 331);
  const forestClimate = smoothstep(-20, -4, tempOffset) * smoothstep(22, 7, tempOffset) * smoothstep(0.20, 0.54, moisture);
  const forestMix = clamp(smoothstep(0.40, 0.64, forestNoise + (moisture - 0.5) * 0.16) * forestClimate, 0, 1);

  const swampNoise = perlin2D(wxG * 0.0034 - 22.1, wyG * 0.0034 + 17.5, 347);
  const centerLatMask = smoothstep(-480, -140, latY) * smoothstep(500, 160, latY);
  const swampMix = clamp(
    Math.max(
      smoothstep(0.26, 0.08, h) * smoothstep(0.48, 0.78, moisture),
      smoothstep(0.52, 0.76, swampNoise) * centerLatMask * smoothstep(0.36, 0.66, moisture)
    ) * (1 - coldT * 0.9) * (1 - hotT * 0.65),
    0, 1
  );

  const jungleNoise = perlin2D(wxG * 0.0030 + 31.2, wyG * 0.0030 + 9.4, 359);
  const southMask = smoothstep(100, 540, latY) * smoothstep(1420, 920, latY);
  const jungleMix = clamp(
    Math.max(
      hotT * smoothstep(0.38, 0.72, moisture),
      southMask * smoothstep(0.38, 0.66, jungleNoise) * smoothstep(0.24, 0.56, moisture)
    ) * (1 - coldT),
    0, 1
  );

  const tundraNoise = perlin2D(wxG * 0.0030 - 15.8, wyG * 0.0030 - 27.3, 367);
  const northMixMask = smoothstep(-100, -540, latY) * smoothstep(-1480, -920, latY);
  const tundraMix = clamp(
    Math.max(
      smoothstep(2, -18, tempOffset) * smoothstep(-48, -18, tempOffset),
      northMixMask * smoothstep(0.38, 0.66, tundraNoise)
    ),
    0, 1
  );

  // Скалистость: отдельные компактные каменные зоны + самые высокие пики (не заливает холмы!)
  const rockyNoise = perlin2D(wxG * 0.0044 + 44.3, wyG * 0.0044 - 33.1, 379);
  const rockyMix = clamp(
    Math.max(
      smoothstep(0.68, 0.84, h) * 0.86,
      smoothstep(0.60, 0.72, rockyNoise) * 0.92
    ),
    0, 1
  );

  const desertMix = clamp(hotT * smoothstep(0.56, 0.24, moisture) * (1 - coldT) * (1 - jungleMix * 0.65), 0, 1);
  /* APPLY_STARTER_PURE_MEADOW_V9 */
  const fForestMix = forestMix * keepWorld;
  const fSwampMix = swampMix * keepWorld;
  const fJungleMix = jungleMix * keepWorld;
  const fTundraMix = tundraMix * keepWorld;
  const fRockyMix = rockyMix * keepWorld;
  const fDesertMix = desertMix * keepWorld;
  if (starterFade > 0) {
    toxLevel *= keepWorld; acidLevel *= keepWorld; radLevel *= keepWorld; dustLevel *= keepWorld;
    cryoIntensity *= keepWorld; magmaIntensity *= keepWorld;
    tempOffset *= keepWorld;
    if (starterFade > 0.5) acidRain = false;
  }

  let primaryId = 'meadow';
  if (isLavaSea) primaryId = 'magma_rifts';
  else if (seaDepthM > 0 && isHugeSea) primaryId = 'sea';
  else if (magmaIntensity >= 0.46) primaryId = 'magma_rifts';
  else if (northPoleFrac >= 0.35 || tempOffset <= -56) primaryId = 'polar_wasteland';
  else if (cryoIntensity >= 0.44) primaryId = 'cryo_crystals';
  else if (radLevel >= 3.5) primaryId = 'red_meadow';
  else if (acidLevel >= 2.2) primaryId = 'acid_swamp';
  else if (toxLevel >= 2.2) primaryId = 'toxic_forest';
  else if (dustLevel >= 2.6) primaryId = 'scorched_wasteland';
  else if (level >= 4 && tempOffset <= -6) primaryId = 'snow_peaks';
  else if (tempOffset <= -28) primaryId = 'permafrost';
  else if (fTundraMix >= 0.52) primaryId = 'tundra';
  else if (level >= 3) primaryId = 'highlands';
  else if (fRockyMix >= 0.50) primaryId = 'rocky';
  else if (fDesertMix >= 0.50) primaryId = 'desert';
  else if (fJungleMix >= 0.50) primaryId = 'jungle';
  else if (fSwampMix >= 0.52) primaryId = 'swamp';
  else if (fForestMix >= 0.50) primaryId = 'forest';
  else primaryId = 'meadow';

  // Чистые приглушённые цельные цвета с очень мягкими переходами
  const nMacro = perlin2D(wxG * 0.0072 + 1.9, wyG * 0.0072 - 3.3, 631);
  let rgb = mixRgb([122, 138, 84], [98, 126, 68], smoothstep(0.18, 0.82, lerp(moisture, 0.48, starterFade)));
  const macroShift = (nMacro - 0.5) * 10;
  rgb = [rgb[0] + macroShift, rgb[1] + macroShift * 0.9, rgb[2] + macroShift * 0.7];

  if (fForestMix > 0.005) rgb = mixRgb(rgb, [104, 108, 88], fForestMix * 0.90);
  if (fSwampMix > 0.005) rgb = mixRgb(rgb, [102, 84, 56], fSwampMix * 0.86);
  if (fJungleMix > 0.005) rgb = mixRgb(rgb, [120, 122, 86], fJungleMix * 0.86);
  if (fDesertMix > 0.005) rgb = mixRgb(rgb, [192, 162, 114], fDesertMix * 0.92);
  if (fTundraMix > 0.005) rgb = mixRgb(rgb, [126, 134, 124], fTundraMix * 0.88);
  if (coldT * keepWorld > 0.005) {
    const iceCol = mixRgb([196, 212, 224], [226, 236, 244], smoothstep(-32, -88, tempOffset));
    rgb = mixRgb(rgb, iceCol, smoothstep(0.14, 1.0, coldT * keepWorld));
  }
  if (fRockyMix > 0.005) {
    const rockTint = hotT > 0.25 ? [124, 116, 108] : coldT > 0.25 ? [118, 126, 134] : [110, 112, 112];
    rgb = mixRgb(rgb, rockTint, fRockyMix * 0.86);
  }
  const peakSnowK = smoothstep(0.92, 1.24, h);
  if (peakSnowK > 0.002) rgb = mixRgb(rgb, tempOffset < 8 ? [222, 234, 244] : [132, 120, 112], peakSnowK * 0.72);

  // БОЛЬШОЙ плавный градиент экстремальных биомов
  const toxW = smoothstep(0, 1, clamp(toxLevel / 6.5, 0, 1));
  const acidW = smoothstep(0, 1, clamp(acidLevel / 6.5, 0, 1));
  const dustW = smoothstep(0, 1, clamp(dustLevel / 8.0, 0, 1));
  const radW = smoothstep(0, 1, clamp(radLevel / 18.0, 0, 1));
  const cryoW = smoothstep(0, 1, clamp(cryoIntensity, 0, 1));
  const magmaW = smoothstep(0, 1, clamp(magmaIntensity, 0, 1));

  if (toxW > 0.002) rgb = mixRgb(rgb, [78, 66, 92], toxW * 0.84);
  if (acidW > 0.002) rgb = mixRgb(rgb, [94, 108, 50], acidW * 0.84);
  if (dustW > 0.002) rgb = mixRgb(rgb, [84, 74, 68], dustW * 0.80);
  if (radW > 0.002) rgb = mixRgb(rgb, [144, 92, 52], radW * 0.84);
  if (cryoW > 0.002) rgb = mixRgb(rgb, [100, 156, 194], cryoW * 0.82);
  if (magmaW > 0.002) rgb = mixRgb(rgb, [68, 54, 50], magmaW * 0.88);

  if (h >= 0 && h < 0.082 && !isLavaSea && tempOffset > -14 && magmaIntensity < 0.35) {
    rgb = mixRgb(rgb, [206, 190, 148], smoothstep(0.082, 0.0, h) * 0.66);
  }

  const cliff = skipCliffs ? null : evaluateCliffRaw(x, y, h, blastedCliffs, { seaInfo, lakeInfo, anom });
  let edgeWaterQuality = waterQuality;
  if (h >= 0 && h < 0.03) {
    if (seaInfo && seaInfo.dist <= seaInfo.effR + 30) edgeWaterQuality = seaInfo.isLava ? 'lava' : 'salty';
    else if (lakeInfo && lakeInfo.dist <= lakeInfo.effR + 24) edgeWaterQuality = lakeInfo.waterQuality || (lakeInfo.isLava ? 'lava' : 'dirty');
  }

  return {
    latY, h, cont, level, cliff, primaryId, rockyMix: fRockyMix,
    rgb: [Math.round(clamp(rgb[0], 0, 255)), Math.round(clamp(rgb[1], 0, 255)), Math.round(clamp(rgb[2], 0, 255))],
    baseTemp, tempOffset, moisture,
    toxLevel, acidLevel, acidRain, dustLevel, radLevel,
    cryoIntensity, magmaIntensity, polarStorm, southStorm, minWindMs,
    basinDepthM, seaDepthM, isHugeSea, isLavaSea, waterQuality, edgeWaterQuality, seaUid,
    magmaCoreFrac: magmaIntensity,
    depth: anomCenterFrac,
    sizePower: clamp(0.65 + anomCenterFrac * 0.75 + Math.max(0, level - 1) * 0.14, 0.65, 1.55),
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

const SOLID_NODE_KINDS = new Set(['tree', 'thick_tree', 'dead_tree', 'charcoal_log', 'boulder', 'vein', 'cactus', 'tox_plant', 'acid_plant']);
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
    const ep = rawElevationParts(x, y);
    return evaluateCliffRaw(x, y, ep.h, this.blastedCliffs, ep);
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
  /* MAP_FAST_SAMPLER_V8 */
  getMapTerrainSample(x, y, includeCliffs = false) {
    return sampleWorldField(x, y, this.blastedCliffs, !includeCliffs);
  }

  getBiomeBlendAt(x, y, forMap = false) {
    const f = sampleWorldField(x, y, this.blastedCliffs, forMap && !this._forceMapCliffs);
    return {
      primaryId: f.primaryId, rgb: f.rgb, isBarrier: false, barrierFrac: 0,
      latY: f.latY, h: f.h, level: f.level, cliff: f.cliff, rockyMix: f.rockyMix,
      seaDepthM: f.seaDepthM, isHugeSea: f.isHugeSea, isLavaSea: f.isLavaSea,
      basinDepthM: f.basinDepthM, waterQuality: f.waterQuality, edgeWaterQuality: f.edgeWaterQuality,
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
      dustLevel: f.dustLevel,
      toxLevel: f.toxLevel > 0.05 ? Number((f.toxLevel * 0.65 + this.getExoticEmitterPowerAt(x, y, 'tox_plant')).toFixed(2)) : 0,
      acidLevel: f.acidLevel > 0.05 ? Number((f.acidLevel * 0.65 + this.getExoticEmitterPowerAt(x, y, 'acid_plant')).toFixed(2)) : 0,
      radLevel: f.radLevel, acidRain: f.acidRain,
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

  getExoticEmitterPowerAt(x, y, plantKind) {
    let sum = 0;
    const cs = CONFIG.CHUNK_SIZE_M || 24;
    const cx0 = Math.floor(x / cs), cy0 = Math.floor(y / cs);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const ch = this.chunks.get(this.chunkKey(cx0 + dx, cy0 + dy));
        if (!ch?.nodes?.length) continue;
        for (let i = 0; i < ch.nodes.length; i++) {
          const n = ch.nodes[i];
          if (n.kind !== plantKind) continue;
          const d = Math.hypot(x - n.x, y - n.y);
          if (d <= 16) sum += (1 - d / 16) * (n.emitterPower || 1.35);
        }
      }
    }
    return Math.min(5.0, sum);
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
    const wLabel = wq === 'lava' ? (isHuge ? 'Лавовое море' : 'Лавовое озеро') : (isHuge || wq === 'salty') ? 'Море (солёная вода)' : wq === 'toxic' ? 'Токсичное озеро' : wq === 'acid' ? 'Кислотное озеро' : wq === 'radioactive' ? 'Радиоактивное озеро' : 'Пресное озеро';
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
      return { id: `lava_${Math.floor(x / 60)}_${Math.floor(y / 60)}`, isSea: true, kind: 'pond', name: f.isHugeSea ? 'Лавовое море' : 'Лавовое озеро', iconKey: 'pond', x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), radius: 8, waterQuality: 'lava', isLava: true, iceThicknessCm: 0, iceHoles: [] };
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
          if (!o) continue;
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
    const isRockyPoint = (px, py) => centerIsRocky || (sampleWorldField(px, py, this.blastedCliffs).rockyMix || 0) >= 0.48;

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
    /* ROCKY_NO_PLANTS_V7 */
    const centerIsRocky = biome?.id === 'rocky' || (centerF.rockyMix || 0) >= 0.45;
    const treesAllowed = !centerIsRocky && !biome?.noTrees && centerF.level >= 0 && centerF.level <= 2 && centerF.tempOffset > -20 && centerF.tempOffset < 28 && centerF.moisture > 0.28;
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
          /* BIOME_TREE_VARIANTS_V6 */
          const tBId = biome?.id || biomeId;
          let tIcon = 'tree_pine', thickIcon = 'thick_tree_pine', tName = 'Хвойное дерево', thickName = 'Высокая сосна';
          if (tBId === 'jungle') { tIcon = 'tree_palm'; thickIcon = 'thick_tree_tropical'; tName = 'Пальма'; thickName = 'Тропическое дерево'; }
          else if (tBId === 'swamp' || tBId === 'acid_swamp') { tIcon = rng() < 0.3 ? 'tree_dead_swamp' : 'tree_willow'; thickIcon = 'thick_tree_willow'; tName = tIcon === 'tree_dead_swamp' ? 'Болотная коряга' : 'Плакучая ива'; thickName = 'Раскидистая ива'; }
          else if (tBId === 'toxic_forest') { tIcon = rng() < 0.45 ? 'tree_dead_swamp' : 'tree_toxic'; thickIcon = 'tree_toxic'; tName = 'Токсичное дерево'; thickName = 'Старое токсичное дерево'; }
          else if (rng() < 0.24) { tIcon = 'tree_birch'; tName = 'Берёза'; }

          if (isThick) {
            const yields = { wood: randKg(rng, stocks.thick_tree[0], stocks.thick_tree[1]), leaves: randKg(rng, 2.5, 5.0) }, total = sumYieldValues(yields);
            nodes.push({ id: `n_${worldIdSeq++}`, kind: 'thick_tree', name: thickName, iconKey: thickIcon, x: pt.x, y: pt.y, radius: 1.05, canopyRadius: 1.05, trunkRadius: 0.34, colRadius: 0.34, treeState: 'alive', leafless: false, savedLeaves: yields.leaves, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: 'wood', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
          } else {
            const yields = { wood: randKg(rng, stocks.tree[0], stocks.tree[1]), leaves: randKg(rng, 0.8, 1.8) }, total = sumYieldValues(yields);
            nodes.push({ id: `n_${worldIdSeq++}`, kind: 'tree', name: tName, iconKey: tIcon, x: pt.x, y: pt.y, radius: 0.72, colRadius: 0.36, treeState: 'alive', leafless: false, savedLeaves: yields.leaves, requiresTool: 'wood', gatherCategory: 'wood', primaryResource: 'wood', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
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
    /* MAGMA_RIFT_SHORE_BONUS_V2 */
    if (biome?.id === 'magma_rifts' || centerF.magmaIntensity >= 0.36) {
      const magmaRifts = [];
      for (let i = 0; i < neighborNodes.length; i++) if (neighborNodes[i].kind === 'magma_rift') magmaRifts.push(neighborNodes[i]);

      const rCount = randInt(rng, 2, Math.round(3 + extFrac * 2.5));
      for (let i = 0; i < rCount; i++) {
        const sc = Number((0.80 + rng() * 0.55).toFixed(2));
        const pt = pickFreePos(1.0 * sc, 0, true);
        if (!pt || rawElevationAt(pt.x, pt.y) < 0.05) continue;
        const riftNode = { id: `n_${worldIdSeq++}`, kind: 'magma_rift', name: 'Магматический разлом', iconKey: 'magma_rift', x: pt.x, y: pt.y, radius: 1.0 * sc, rotationDeg: Math.round(rng() * 360), scale: sc, baseMinutes: 0, yields: {} };
        nodes.push(riftNode);
        magmaRifts.push(riftNode);
      }

      const tooCloseToRift = (px, py) => {
        for (let ri = 0; ri < magmaRifts.length; ri++) {
          if (Math.hypot(px - magmaRifts[ri].x, py - magmaRifts[ri].y) < 2.2) return true;
        }
        return false;
      };
      const getShoreBonusAt = (px, py) => {
        const pf = sampleWorldField(px, py, this.blastedCliffs);
        if (pf.magmaIntensity < 0.36 || pf.h < 0.052 || pf.h > 0.21) return 0;
        return clamp(1 - Math.abs(pf.h - 0.115) / 0.10, 0.3, 1.0);
      };

      const MAGMA_RICH_POOL = [
        { sub: 'magma',  name: 'Богатая магматическая жила', ore: 'magma_crystal', iconKey: 'magma_crystal', weight: 40, isCrystal: true },
        { sub: 'iron',   name: 'Богатый железный рудник',    ore: 'iron_ore',      iconKey: 'iron_ore',      weight: 22 },
        { sub: 'copper', name: 'Богатый медный рудник',      ore: 'copper_ore',    iconKey: 'copper_ore',    weight: 18 },
        { sub: 'lead',   name: 'Богатый свинцовый рудник',   ore: 'lead_ore',      iconKey: 'lead_ore',      weight: 12 },
        { sub: 'coal',   name: 'Богатый угольный рудник',    ore: 'coal',          iconKey: 'coal',          weight: 8 },
      ];
      const spawnBonusMagmaVein = (px, py, bonusK = 1.0) => {
        const pick = weightedPick(MAGMA_RICH_POOL, rng); if (!pick) return false;
        const sc = Number((1.18 + rng() * 0.36 + extFrac * 0.30 + bonusK * 0.22).toFixed(2));
        const visR = Number((0.92 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        if (rawElevationAt(px, py) < 0.052 || tooCloseToRift(px, py) || !canPlaceNode(px, py, visR, colR, false)) return false;
        let yields;
        if (pick.isCrystal) {
          yields = { magma_crystal: randInt(rng, 4, Math.round(6 + extFrac * 5 + bonusK * 2)), stone: randKg(rng, 10, 18) };
        } else {
          const oreKg = Number((randKg(rng, 88, 165) * richMult * (0.9 + bonusK * 0.45)).toFixed(1));
          yields = { [pick.ore]: oreKg, stone: Number((oreKg * 0.22).toFixed(1)) };
        }
        const total = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: pick.sub, name: pick.name, iconKey: pick.iconKey, shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: Number(px.toFixed(2)), y: Number(py.toFixed(2)), radius: visR, colRadius: colR, magmaBoosted: true, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: pick.ore, isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
        return true;
      };

      // Обычные магматические жилы в биоме
      const mCount = randInt(rng, 1, Math.round(2 + extFrac * 2));
      for (let i = 0; i < mCount; i++) {
        const sc = Number((0.96 + rng() * 0.24 + extFrac * 0.45).toFixed(2));
        const visR = Number((0.92 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        const pt = pickFreePos(visR, colR, true);
        if (!pt || rawElevationAt(pt.x, pt.y) < 0.05 || tooCloseToRift(pt.x, pt.y)) continue;
        const cr = randInt(rng, 2, Math.round(4 + extFrac * 5)), st = randKg(rng, 8, 16);
        const yields = { magma_crystal: cr, stone: st }, total = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: 'magma', name: 'Магматическая жила', iconKey: 'magma_crystal', shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: 'magma_crystal', isTimedGather: true, maxStockKg: total, remainingKg: total, yields });
      }

      // Бонусные крупные ценные жилы рядом с магмовыми разломами (2.6..8.8 м, не впритык)
      for (let ri = 0; ri < magmaRifts.length; ri++) {
        const rf = magmaRifts[ri];
        if (rf.x < ox || rf.x > ox + size || rf.y < oy || rf.y > oy + size) continue;
        const targetBonus = randInt(rng, 1, 2);
        let placed = 0;
        for (let at = 0; at < 10 && placed < targetBonus; at++) {
          const ang = rng() * Math.PI * 2, d = 2.8 + rng() * 6.0;
          const bx = clamp(rf.x + Math.cos(ang) * d, ox + 1.4, ox + size - 1.4);
          const by = clamp(rf.y + Math.sin(ang) * d, oy + 1.4, oy + size - 1.4);
          if (spawnBonusMagmaVein(bx, by, 1.0)) placed++;
        }
      }

      // Бонусные крупные ценные жилы вдоль берегов магмовых озёр/морей (h 0.052..0.21, не впритык к лаве)
      let shorePlaced = 0;
      const shoreGoal = randInt(rng, 2, 4);
      for (let at = 0; at < 22 && shorePlaced < shoreGoal; at++) {
        const sx = ox + 1.4 + rng() * (size - 2.8);
        const sy = oy + 1.4 + rng() * (size - 2.8);
        const sb = getShoreBonusAt(sx, sy);
        if (sb > 0 && spawnBonusMagmaVein(sx, sy, sb)) shorePlaced++;
      }

      // Усиливаем и обычные рудные жилы, оказавшиеся рядом с разломом или берегом магмы
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.kind !== 'vein' || n.magmaBoosted) continue;
        let bK = getShoreBonusAt(n.x, n.y);
        for (let ri = 0; ri < magmaRifts.length; ri++) {
          const d = Math.hypot(n.x - magmaRifts[ri].x, n.y - magmaRifts[ri].y);
          if (d >= 2.2 && d <= 9.5) bK = Math.max(bK, 1 - (d - 2.2) / 7.3);
        }
        if (bK <= 0.05) continue;
        const mul = 1 + bK * 0.72;
        for (const k of Object.keys(n.yields)) {
          n.yields[k] = k === 'magma_crystal' ? Math.max(1, Math.round(n.yields[k] * mul)) : Number((n.yields[k] * mul).toFixed(1));
        }
        n.visualScale = Number(Math.min(2.15, (n.visualScale || 1) + bK * 0.28).toFixed(2));
        n.radius = Number((0.92 * n.visualScale).toFixed(2));
        n.colRadius = Number((n.radius * 0.5).toFixed(2));
        const tot = sumYieldValues(n.yields);
        n.maxStockKg = tot; n.remainingKg = tot; n.magmaBoosted = true;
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
      if (pt && Math.hypot(pt.x, pt.y) >= 200) nodes.push({ id: `n_${worldIdSeq++}`, kind: 'oil_pool', name: 'Нефтяная лужа', iconKey: 'oil_pool', x: pt.x, y: pt.y, radius: 1.15, isOilPool: true, baseMinutes: 0, yields: {} });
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

    /* ROCKY_SPAWN_GUARD_V7 */
    if (centerIsRocky) {
      const extraRocks = randInt(rng, 2, 4);
      for (let i = 0; i < extraRocks; i++) {
        const sc = Number((0.88 + rng() * 0.42).toFixed(2));
        const visR = Number((0.84 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        const pt = pickFreePos(visR, colR, false); if (!pt) continue;
        const stKg = Number((randKg(rng, stocks.boulder[0], stocks.boulder[1]) * 1.25 * sc).toFixed(1));
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'boulder', name: 'Камень', shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'stone', gatherCategory: 'stone', primaryResource: 'stone', isTimedGather: true, maxStockKg: stKg, remainingKg: stKg, yields: { stone: stKg } });
      }
      const extraVeins = randInt(rng, 1, 2);
      const rVeinPool = (veinTypes.length ? veinTypes : [{ sub: 'iron', name: 'Железный рудник', ore: 'iron_ore', iconKey: 'iron_ore', weight: 1 }]);
      for (let i = 0; i < extraVeins; i++) {
        const pick = weightedPick(rVeinPool, rng); if (!pick) continue;
        const sc = Number((0.96 + rng() * 0.30).toFixed(2));
        const visR = Number((0.92 * sc).toFixed(2)), colR = Number((visR * 0.5).toFixed(2));
        const pt = pickFreePos(visR, colR, true); if (!pt) continue;
        const oKg = Number((randKg(rng, stocks.vein[0], stocks.vein[1]) * 1.35 * sc).toFixed(1));
        const yields = { [pick.ore]: oKg, stone: Number((oKg * 0.3).toFixed(1)) }, tot = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'vein', sub: pick.sub, name: pick.name, iconKey: pick.iconKey, shapeIdx: Math.floor(rng() * 6), visualScale: sc, x: pt.x, y: pt.y, radius: visR, colRadius: colR, requiresTool: 'ore', gatherCategory: 'ore', primaryResource: pick.ore, isTimedGather: true, maxStockKg: tot, remainingKg: tot, yields });
      }
    }

    const speciesList = REGISTRY.list('bushSpecies');
    if (!centerIsRocky && rates.bush && (rates.bush.chance === undefined || rng() < rates.bush.chance)) {
      const bCount = randInt(rng, rates.bush.min ?? 1, rates.bush.max ?? 3);
      for (let i = 0; i < bCount; i++) {
        const sp = weightedPick(speciesList, rng); if (!sp) continue;
        const pt = pickFreePos(0.58, 0, false); if (!pt || isRockyPoint(pt.x, pt.y)) continue;
        const sproutId = sp.sproutItemId && REGISTRY.has('items', sp.sproutItemId) ? sp.sproutItemId : 'bush_sprout', dr = sp.sproutDropRange || [2, 4];
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'bush', sub: sp.id, speciesKey: sp.id, sproutItemId: sproutId, name: sp.name, iconKey: sp.iconKey, x: pt.x, y: pt.y, radius: 0.58, harvested: false, harvestBaseMinutes: 5, chopBaseMinutes: 15, harvestYields: rollYieldRanges(sp.harvestYieldRanges, rng), chopYields: { leaves: randKg(rng, 0.55, 1.35), wood: randKg(rng, 0.30, 0.75), [sproutId]: randInt(rng, dr[0], dr[1]) } });
      }
    }

    const wildCropPool = REGISTRY.list('crops').filter(c => c.id !== 'cactus' && Array.isArray(c.wildBiomes) && c.wildBiomes.includes(biome?.id || biomeId)).map(c => ({ crop: c, weight: c.wildWeight || 15 }));
    if (!centerIsRocky && wildCropPool.length > 0 && rng() < 0.85) {
      const wCount = randInt(rng, 1, 3);
      for (let i = 0; i < wCount; i++) {
        const c = weightedPick(wildCropPool, rng)?.crop; if (!c) continue;
        const pt = pickFreePos(0.55, 0, false); if (!pt || isRockyPoint(pt.x, pt.y)) continue;
        const sproutId = c.sproutItemId && REGISTRY.has('items', c.sproutItemId) ? c.sproutItemId : 'bush_sprout', dr = c.sproutDropRange || [2, 4];
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'bush', isCrop: true, isWildCrop: true, sub: c.id, speciesKey: c.id, sproutItemId: sproutId, name: `Дикий ${c.name.toLowerCase()}`, iconKey: c.iconKey, x: pt.x, y: pt.y, radius: 0.55, harvested: false, harvestBaseMinutes: 4, chopBaseMinutes: 4, harvestYields: { [c.output]: randKg(rng, c.yieldKg[0], c.yieldKg[1]), [sproutId]: randInt(rng, dr[0], dr[1]) }, chopYields: { leaves: randKg(rng, 0.15, 0.35), [sproutId]: randInt(rng, 1, 2) } });
      }
    }

    if (!centerIsRocky && (biome?.id === 'desert' || biome?.id === 'scorched_wasteland')) {
      const cCount = randInt(rng, biome.id === 'desert' ? 2 : 1, biome.id === 'desert' ? 4 : 2);
      for (let i = 0; i < cCount; i++) {
        const pt = pickFreePos(0.58, 0.28, false); if (!pt || isRockyPoint(pt.x, pt.y)) continue;
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'cactus', name: 'Кактус', iconKey: 'cactus', x: pt.x, y: pt.y, radius: 0.58, colRadius: 0.28, baseMinutes: 0, yields: { cactus_flesh: randKg(rng, 0.35, 0.85), sprout_cactus: randInt(rng, 2, 4) } });
      }
    }

    /* FIX_SPAWNSIMPLE_NULL_V7C */
    const spawnSimple = (rateCfg, visR, factory) => {
      if (!rateCfg || (rateCfg.chance !== undefined && rng() >= rateCfg.chance)) return;
      const cnt = randInt(rng, rateCfg.min ?? 1, rateCfg.max ?? 1);
      for (let i = 0; i < cnt; i++) {
        const pt = pickFreePos(visR, 0, false); if (!pt) continue;
        const created = factory(pt.x, pt.y, rng);
        if (created) nodes.push(created);
      }
    };
    if (!centerIsRocky) {
      spawnSimple(rates.grass, 0.44, (x, y, r) => isRockyPoint(x, y) ? null : ({ id: `n_${worldIdSeq++}`, kind: 'grass', name: 'Трава', iconKey: 'grass', x, y, radius: 0.44, baseMinutes: 5, yields: { leaves: randKg(r, 0.28, 0.68) } }));
    }
    spawnSimple(rates.stick, 0.40, (x, y, r) => isRockyPoint(x, y) ? null : ({ id: `n_${worldIdSeq++}`, kind: 'stick', name: 'Палки на земле', x, y, radius: 0.40, baseMinutes: 0, yields: { wood: randKg(r, 0.15, 0.35) } }));
    spawnSimple(rates.stone, 0.38, (x, y, r) => ({ id: `n_${worldIdSeq++}`, kind: 'stone', name: 'Камень на земле', x, y, radius: 0.38, baseMinutes: 0, yields: { stone: randKg(r, 0.15, 0.35) } }));

    /* EXOTIC_TOX_ACID_PLANTS_V6 */
    if (biome?.id === 'toxic_forest' || centerF.toxLevel >= 1.2) {
      const txCount = randInt(rng, 2, Math.min(6, Math.round(3 + extFrac * 3)));
      for (let i = 0; i < txCount; i++) {
        const pt = pickFreePos(0.75, 0.34, false); if (!pt) continue;
        const sc = Number((0.90 + rng() * 0.38).toFixed(2));
        const yields = { slime: randKg(rng, 0.6, 1.5), leaves: randKg(rng, 0.4, 0.9) };
        if (rng() < 0.38) yields.bio_rare = 1;
        const tot = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'tox_plant', name: 'Токсо-споровик', iconKey: 'tox_plant', visualScale: sc, emitterPower: Number((1.15 + rng() * 0.7).toFixed(2)), x: pt.x, y: pt.y, radius: 0.68 * sc, colRadius: 0.32, requiresTool: 'harvest', gatherCategory: 'wood', primaryResource: 'slime', isTimedGather: true, maxStockKg: tot, remainingKg: tot, yields });
      }
    }
    if (biome?.id === 'acid_swamp' || centerF.acidLevel >= 1.2) {
      const acCount = randInt(rng, 2, Math.min(6, Math.round(3 + extFrac * 3)));
      for (let i = 0; i < acCount; i++) {
        const pt = pickFreePos(0.75, 0.34, false); if (!pt) continue;
        const sc = Number((0.90 + rng() * 0.38).toFixed(2));
        const yields = { slime: randKg(rng, 0.6, 1.6), sulfur: randKg(rng, 0.3, 0.8) };
        if (rng() < 0.38) yields.bio_rare = 1;
        const tot = sumYieldValues(yields);
        nodes.push({ id: `n_${worldIdSeq++}`, kind: 'acid_plant', name: 'Кислотоцвет', iconKey: 'acid_plant', visualScale: sc, emitterPower: Number((1.15 + rng() * 0.7).toFixed(2)), x: pt.x, y: pt.y, radius: 0.68 * sc, colRadius: 0.32, requiresTool: 'harvest', gatherCategory: 'wood', primaryResource: 'slime', isTimedGather: true, maxStockKg: tot, remainingKg: tot, yields });
      }
    }

    /* RED_FOREST_AUTUMN_FLORA_V7 */
    if (biome?.id === 'red_meadow' || centerF.radLevel >= 2.2) {
      for (const n of nodes) {
        if (n.primaryResource !== 'uranium_ore') n.radLevel = Number((centerF.radLevel * 0.35).toFixed(1));
        if (n.kind === 'tree' || n.kind === 'thick_tree' || n.kind === 'bush' || n.kind === 'grass' || n.kind === 'dead_tree') {
          n.isRadFlora = true;
        }
      }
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
    } else if (f.h >= 0 && f.h < 0.11 && (f.magmaIntensity >= 0.44 || f.tempOffset >= 52)) {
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