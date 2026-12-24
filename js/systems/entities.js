import { REGISTRY, weightedPick } from '../registry.js';
import { CONFIG, CATALOG } from '../config.js';

let mobSeq = 1, animalSeq = 1, herdSeq = 1, corpseSeq = 1, hiveSeq = 1, projSeq = 1;
const randBetween = (min, max) => Number((min + Math.random() * (max - min)).toFixed(2));
const parseTailNum = (id) => {
  const m = /_(\d+)$/.exec(String(id || ''));
  return m ? Number(m[1]) : 0;
};
const angleDiff = (a, b) => {
  let d = Math.abs(a - b) % (Math.PI * 2);
  return d > Math.PI ? Math.PI * 2 - d : d;
};

function applyHitSlow(ent, dmg) {
  if (!ent || dmg <= 0) return;
  const C = CONFIG.COMBAT || {};
  const lostPct = dmg / Math.max(1, ent.maxHp || 20);
  const minPct = C.HIT_SLOW_MIN_PCT ?? 0.15;
  const maxPct = C.HIT_SLOW_MAX_PCT ?? 0.75;
  const slowPct = Math.max(minPct, Math.min(maxPct, minPct + lostPct * (C.HIT_SLOW_PCT_MULT ?? 1.4)));
  const minSec = C.HIT_SLOW_MIN_SEC ?? 0.35;
  const maxSec = C.HIT_SLOW_MAX_SEC ?? 2.2;
  const durSec = Math.max(minSec, Math.min(maxSec, minSec + lostPct * (C.HIT_SLOW_SEC_MULT ?? 3.5)));
  ent.hitSlowPct = (ent.hitSlowTimer || 0) > 0 ? Math.max(ent.hitSlowPct || 0, slowPct) : slowPct;
  ent.hitSlowTimer = Math.max(ent.hitSlowTimer || 0, durSec);
}

const BIOME_NATIVE_MIN_DEF = {
  magma_rifts:   { fire: 4.5, physical: 0, cold: 0, acid: 0, toxic: 0 },
  desert:        { fire: 2.5, physical: 1.5, cold: 0, acid: 0, toxic: 0 },
  cryo_crystals: { cold: 4.5, physical: 0, fire: 0, acid: 0, toxic: 0 },
  tundra:        { cold: 2.0, physical: 0, fire: 0, acid: 0, toxic: 0 },
  acid_swamp:    { acid: 4.5, physical: 0, fire: 0, cold: 0, toxic: 1.5 },
  toxic_forest:  { toxic: 4.5, physical: 0, fire: 0, cold: 0, acid: 1.0 },
  red_meadow:    { physical: 1.5, toxic: 2.0, acid: 1.5, fire: 1.0, cold: 1.0 },
};

const BIOME_BIO_TIER = {
  red_meadow: 'bio_exotic',
  magma_rifts: 'bio_rare', cryo_crystals: 'bio_rare', acid_swamp: 'bio_rare',
  toxic_forest: 'bio_rare', desert: 'bio_rare', scorched_wasteland: 'bio_rare',
};

export function calcMonsterSpeedBySize(sizeMult) {
  const sm = Math.max(0.72, Math.min(1.42, Number(sizeMult) || 1.0));
  if (sm <= 0.90) return Number((3.0 + ((sm - 0.72) / 0.18) * 4.0).toFixed(2));
  if (sm <= 1.12) return Number((7.0 + ((sm - 0.90) / 0.22) * 8.0).toFixed(2));
  if (sm <= 1.25) return Number((15.0 + ((sm - 1.12) / 0.13) * 7.0).toFixed(2));
  return Number((22.0 + ((sm - 1.25) / 0.17) * 8.0).toFixed(2));
}

function stepSmoothVelocity(ent, targetVx, targetVy, maxSpeed, dt) {
  const MV = CONFIG.MOVEMENT || {};
  const accelT = Math.max(0.05, MV.ACCEL_TIME_SEC ?? 0.15);
  const decelT = Math.max(0.02, MV.DECEL_TIME_SEC ?? 0.05);
  const curVx = ent.vx || 0, curVy = ent.vy || 0;
  const curSpd = Math.hypot(curVx, curVy);
  const tgtSpd = Math.hypot(targetVx, targetVy);
  const refSpd = Math.max(maxSpeed || 0, curSpd, 0.25);
  const rate = tgtSpd > curSpd + 0.01 ? (refSpd / accelT) : (refSpd / decelT);
  const dvx = targetVx - curVx, dvy = targetVy - curVy;
  const dLen = Math.hypot(dvx, dvy);
  const maxStep = rate * dt;
  if (dLen <= maxStep || dLen < 1e-4) {
    ent.vx = targetVx; ent.vy = targetVy;
  } else {
    ent.vx = curVx + (dvx / dLen) * maxStep;
    ent.vy = curVy + (dvy / dLen) * maxStep;
  }
}

const EVO_TYPES = ['physical', 'fire', 'cold', 'acid', 'toxic'];
const HIVE_EVO_BUDGET_CAP = 12.0;

function rollBalancedMultipliers(count = 4, minRaw = 0.35, maxRaw = 1.85, minOut = 0.45, maxOut = 1.75) {
  const raw = Array.from({ length: count }, () => minRaw + Math.random() * (maxRaw - minRaw));
  const avg = raw.reduce((a, b) => a + b, 0) / count;
  let norm = raw.map(v => Math.max(minOut, Math.min(maxOut, v / avg)));
  const avg2 = norm.reduce((a, b) => a + b, 0) / count;
  norm = norm.map(v => Number(Math.max(minOut, Math.min(maxOut, v / avg2)).toFixed(2)));
  return norm;
}

function rollRadMutation(isAnomalous = false) {
  const [hpMult, dmgMult, spdMult, atkRateMult] = rollBalancedMultipliers(4);
  const resBudget = isAnomalous ? randBetween(4.5, 11.0) : randBetween(3.0, 8.5);
  const resCap = isAnomalous ? 6.5 : 5.5;
  const weights = {};
  let wSum = 0;
  for (const k of EVO_TYPES) {
    const w = Math.random() < 0.45 ? 0 : (0.3 + Math.random() * 1.4);
    weights[k] = w; wSum += w;
  }
  if (wSum <= 0.01) {
    const pick = EVO_TYPES[Math.floor(Math.random() * EVO_TYPES.length)];
    weights[pick] = 1; wSum = 1;
  }
  const resists = {};
  for (const k of EVO_TYPES) {
    resists[k] = Number(Math.min(resCap, (weights[k] / wSum) * resBudget).toFixed(2));
  }
  return { hpMult, dmgMult, spdMult, atkRateMult, resists };
}
const CREATURE_MAX_WATER_DEPTH_M = 1.0;

const CALM_RETURN_MULT = 0.75;
const ENV_RETREAT_DURATION_SEC = 5.0;
const LOW_HP_FLEE_ESCAPE_DIST_M = 22.0;
const LOW_HP_FLEE_GROUP_DIST_M = 18.0;

export class EntityManager {
  constructor() {
    this.reset();
  }

  reset() {
    this.monsters = [];
    this.animals = [];
    this.corpses = [];
    this.hives = [];
    this.projectiles = [];
    this.puddles = [];
    this.simClockSec = 0;
    this.lonerEvolution = {};
    this.globalHiveEvo = {
      resists: { physical: 0, fire: 0, cold: 0, acid: 0, toxic: 0 },
      pendingKills: { physical: 0, fire: 0, cold: 0, acid: 0, toxic: 0 },
      retreatTimer: 0,
      knownTypes: { physical: false, fire: false, cold: false, acid: false, toxic: false },
    };
  }

  bumpIds() {
    let maxMob = mobSeq;
    let maxAnimal = animalSeq;
    let maxHerd = herdSeq;
    let maxCorpse = corpseSeq;
    let maxHive = hiveSeq;
    let maxProj = projSeq;

    for (const m of this.monsters) maxMob = Math.max(maxMob, parseTailNum(m.id));
    for (const a of this.animals) {
      maxAnimal = Math.max(maxAnimal, parseTailNum(a.id));
      if (a.herdId) maxHerd = Math.max(maxHerd, parseTailNum(a.herdId));
    }
    for (const c of this.corpses) maxCorpse = Math.max(maxCorpse, parseTailNum(c.id));
    for (const h of this.hives) maxHive = Math.max(maxHive, parseTailNum(h.id));
    for (const p of this.projectiles) maxProj = Math.max(maxProj, parseTailNum(p.id));
    for (const pd of this.puddles) maxProj = Math.max(maxProj, parseTailNum(pd.id));

    mobSeq = maxMob + 1;
    animalSeq = maxAnimal + 1;
    herdSeq = maxHerd + 1;
    corpseSeq = maxCorpse + 1;
    hiveSeq = maxHive + 1;
    projSeq = maxProj + 1;

    const dedupList = (list, prefix, nextSeqFn) => {
      const seen = new Set();
      for (const item of list) {
        if (!item.id || seen.has(item.id)) {
          item.id = `${prefix}_${nextSeqFn()}`;
        }
        seen.add(item.id);
      }
    };

    dedupList(this.animals, 'an', () => animalSeq++);
    dedupList(this.monsters, 'm', () => mobSeq++);
    dedupList(this.corpses, 'crp', () => corpseSeq++);
    dedupList(this.hives, 'hv', () => hiveSeq++);
    dedupList(this.projectiles, 'p', () => projSeq++);
    dedupList(this.puddles, 'pud', () => projSeq++);
  }

  /**
   * Индивидуальный плавающий радиус обнаружения (±10–15% от базового).
   */
  getEffectiveDetectRange(ent, baseRange) {
    if (!baseRange || baseRange <= 0) return 0;
    const baseMult = ent.senseMult || 1.0;
    const wave = Math.sin(this.simClockSec * (ent.senseFreq || 0.35) + (ent.sensePhase || 0)) * 0.08;
    return baseRange * Math.max(0.85, Math.min(1.15, baseMult + wave));
  }

  /**
   * Находит ближайшую цель (монстр / животное / улей) в секторе взгляда игрока (±45° от facingRad)
   * в пределах заданной дальности ближнего боя.
   */
  findMeleeTargetInSector(player, range, halfArcRad = CONFIG.COMBAT?.MELEE_HALF_ARC_RAD ?? Math.PI / 4) {
    let best = null;
    let bestDist = Infinity;
    const facing = player.facingRad || 0;

    const checkCandidate = (ent, kind, hitRadius = 0) => {
      const dx = ent.x - player.x;
      const dy = ent.y - player.y;
      const centerDist = Math.hypot(dx, dy);
      const effDist = Math.max(0, centerDist - hitRadius);
      if (effDist > range) return;
      if (centerDist > 0.35) {
        const ang = Math.atan2(dy, dx);
        if (angleDiff(ang, facing) > halfArcRad) return;
      }
      if (effDist < bestDist) {
        bestDist = effDist;
        best = { kind, entity: ent, dist: effDist };
      }
    };

    for (const m of this.monsters) checkCandidate(m, 'monster', 0);
    for (const a of this.animals) checkCandidate(a, 'animal', 0);
    for (const h of this.hives) checkCandidate(h, 'hive', h.radius || 0.9);
    return best;
  }

  isAnimalChasingPlayer(a, player) {
    if (!player?.alive || player.isHidingInTent || a.retreating || a.lowHpFleeing) return false;
    const dPl = Math.hypot(player.x - a.x, player.y - a.y);
    const dHm = Math.hypot(a.x - a.homeX, a.y - a.homeY);
    const effAggro = this.getEffectiveDetectRange(a, a.aggroRange);
    const aggro = ((a.behavior === 'predator' || a.behavior === 'territorial') && dPl <= effAggro)
      || (a.provokedTimer > 0 && a.behavior !== 'skittish' && a.behavior !== 'passive');
    return Boolean(aggro && (dHm <= 24 || a.provokedTimer > 0));
  }

  isMonsterChasingPlayer(m, player, playerInDome) {
    if (!player?.alive || player.isHidingInTent || playerInDome || m.retreating || m.lowHpFleeing) return false;
    const def = REGISTRY.get('monsters', m.typeKey);
    if (!def) return false;
    const dPl = Math.hypot(player.x - m.x, player.y - m.y);
    const dHm = Math.hypot(m.x - m.homeX, m.y - m.homeY);
    const effAggro = this.getEffectiveDetectRange(m, def.aggroRange);
    return Boolean((dPl <= effAggro || m.provokedTimer > 0) && (dHm <= def.leashRange || m.provokedTimer > 0));
  }

  hasActiveThreat(player, structures = null) {
    if (!player?.alive || player.isHidingInTent) return false;
    const playerInDome = Boolean(structures?.getDomeContaining(player.x, player.y) || structures?.getTunnelContaining(player.x, player.y));
    for (const a of this.animals) if (this.isAnimalChasingPlayer(a, player)) return true;
    if (!playerInDome) {
      for (const m of this.monsters) if (this.isMonsterChasingPlayer(m, player, false)) return true;
    }
    return false;
  }

  startScareFlee(ent, scareX = null, scareY = null) {
    if (!ent) return;
    ent.fleeOriginX = Number((scareX ?? ent.x).toFixed(2));
    ent.fleeOriginY = Number((scareY ?? ent.y).toFixed(2));
    ent.fleeTargetDistM = randBetween(10.0, 20.0);
    ent.fleeTimer = 8.0; // защитный тайм-аут, если существо упрётся в берег или горы
    ent.fleeOffsetRad = (Math.random() - 0.5) * 0.95;
    ent.fleeDirTimer = 2.2 + Math.random() * 1.2;
  }

  triggerEnvRetreat(ent, hazX = null, hazY = null, durSec = ENV_RETREAT_DURATION_SEC) {
    if (!ent) return;
    ent.retreating = true;
    ent.lowHpFleeing = false;
    ent.envRetreatTimer = Math.max(ent.envRetreatTimer || 0, durSec);
    ent.envHazardX = hazX;
    ent.envHazardY = hazY;
    ent.provokedTimer = 0;
  }

  getEvolution(typeKey) {
    if (!this.lonerEvolution[typeKey]) {
      this.lonerEvolution[typeKey] = {
        armor: 0, fireDef: 0, coldDef: 0, acidDef: 0, toxicDef: 0,
        pendingPhysicalKills: 0, retreatTimer: 0,
        knownTypes: { physical: false, fire: false, cold: false, acid: false, toxic: false },
      };
    }
    return this.lonerEvolution[typeKey];
  }

  getMonsterResists(monster) {
    if (monster.biomeId === 'red_meadow' && monster.mutResists) {
      return { ...monster.mutResists };
    }
    const def = REGISTRY.get('monsters', monster.typeKey);
    const nat = BIOME_NATIVE_MIN_DEF[monster.biomeId] || { physical: 0, fire: 0, cold: 0, acid: 0, toxic: 0 };
    if (monster.hiveId) {
      const g = this.globalHiveEvo.resists;
      return {
        physical: Math.max(nat.physical || 0, (def?.baseArmor || 0) + g.physical),
        fire: Math.max(nat.fire || 0, g.fire), cold: Math.max(nat.cold || 0, g.cold),
        acid: Math.max(nat.acid || 0, g.acid), toxic: Math.max(nat.toxic || 0, g.toxic),
      };
    }
    const evo = this.getEvolution(monster.typeKey);
    return { physical: (def?.baseArmor || 0) + evo.armor, fire: evo.fireDef || 0, cold: evo.coldDef || 0, acid: evo.acidDef || 0, toxic: evo.toxicDef || 0 };
  }

  pickDrySpawnPoint(cx, cy, minDistOrigin, world) {
    const size = CONFIG.CHUNK_SIZE_M;
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = cx * size + 2 + Math.random() * (size - 4);
      const y = cy * size + 2 + Math.random() * (size - 4);
      if (Math.hypot(x, y) < minDistOrigin) continue;
      if (world && world.isMountainBarrierAt?.(x, y, 2.5)) continue;
      if (world && world.isPointInAnyPond(x, y, 0.35)) continue;
      if (world && (world.getElevationAt?.(x, y)?.isCliffWall || world.getWaterInfoAt?.(x, y)?.inLava)) continue;
      return { x, y };
    }
    return null;
  }

  /* ANOXIC_SPAWN_FILTER_V7 */
  isAnoxicSpot(x, y, world, time = null) {
    if (!world?.getBiomeSampleAt) return false;
    const s = world.getBiomeSampleAt(x, y, time?.hourOfDay ?? 12);
    const t = time ? time.getAmbientTemp(s.tempOffset || 0, s.isExtreme) : (13.5 + (s.tempOffset || 0));
    return t > 130 || t < -100 || (s.level || 0) >= 4 || s.biomeId === 'snow_peaks';
  }

  spawnLonersInChunk(cx, cy, biomeId = 'meadow', world = null, time = null) {
    const biome = REGISTRY.get('biomes', biomeId) || REGISTRY.list('biomes')[0];
    if (biome?.isBarrier) return;
    const size = CONFIG.CHUNK_SIZE_M;
    const chunkAnoxic = this.isAnoxicSpot((cx + 0.5) * size, (cy + 0.5) * size, world, time);

    /* SAFE_SPAWN_200M_V9 */
    const nearOriginSafe = Math.hypot((cx + 0.5) * size, (cy + 0.5) * size) < 200;
    // В местах без кислорода животные не спавнятся; у спавна (<200 м) только мирные/пугливые
    const animalTable = chunkAnoxic
      ? []
      : (biome?.animalSpawns || []).filter(e => {
          const def = REGISTRY.get('animals', e.typeKey);
          if (!def) return false;
          if (nearOriginSafe && (def.behavior === 'predator' || def.behavior === 'territorial')) return false;
          return true;
        });
    if (animalTable.length > 0 && Math.random() < 0.72) {
      const herdCenter = this.pickDrySpawnPoint(cx, cy, 9, world);
      if (herdCenter) {
        const picked = weightedPick(animalTable), def = picked && REGISTRY.get('animals', picked.typeKey);
        if (def) {
          const [minH, maxH] = def.herdRange || [2, 5];
          const herdCount = minH + Math.floor(Math.random() * (maxH - minH + 1));
          const herdId = `hd_${herdSeq++}`;
          for (let i = 0; i < herdCount; i++) {
            let ax = herdCenter.x, ay = herdCenter.y;
            for (let k = 0; k < 6; k++) {
              const ang = (i / Math.max(1, herdCount)) * Math.PI * 2 + (Math.random() - 0.5) * 0.8;
              const dist = 0.9 + Math.random() * 2.6;
              const tx = Number((herdCenter.x + Math.cos(ang) * dist).toFixed(2));
              const ty = Number((herdCenter.y + Math.sin(ang) * dist).toFixed(2));
              if (!world || (!world.isPointInAnyPond(tx, ty, 0.25) && !world.isMountainBarrierAt?.(tx, ty, 1.5))) { ax = tx; ay = ty; break; }
            }
            const isRadAnimal = biomeId === 'red_meadow';
            const aggMut = !nearOriginSafe && isRadAnimal && def.behavior !== 'predator' && Math.random() < 0.18;
            const sizeMult = isRadAnimal && aggMut ? randBetween(0.95, 1.40) : randBetween(0.80, 1.25);
            const scale = Number(((def.baseScale || 1.0) * sizeMult).toFixed(2));
            const [aHpM, aDmgM, aSpdM, aCdM] = isRadAnimal ? rollBalancedMultipliers(4) : [1, 1, 1, 1];
            const maxHp = Math.max(5, Math.round(randBetween(def.hpRange[0], def.hpRange[1]) * sizeMult * aHpM));
            const baseAnSpd = randBetween(def.speedKmhRange[0], def.speedKmhRange[1]);
            const anSpdRaw = def.id === 'marsh_slug' ? baseAnSpd : baseAnSpd * (0.75 + (sizeMult - 0.80) * 0.85);
            const anSpd = Number(Math.min(30, Math.max(2.6, anSpdRaw * aSpdM)).toFixed(2));
            const anBehavior = aggMut ? 'predator' : (def.behavior || 'skittish');
            const anAggro = aggMut ? Math.max(def.aggroRange || 0, 8.5) : (def.aggroRange || 0);
            const anFlee = aggMut ? 0 : (def.fleeRange || 0);
            const anDmg = Math.max(aggMut ? 4 : 1, Math.round(randBetween(def.damageRange[0], def.damageRange[1]) * sizeMult * aDmgM));
            this.animals.push({
              id: `an_${animalSeq++}`, herdId, typeKey: def.id, name: aggMut ? `${def.name}-мутант` : def.name, icon: def.icon || def.id,
              sizeMult, scale, vx: 0, vy: 0, isRadMutant: isRadAnimal, isAggMutant: aggMut,
              radBlisters: isRadAnimal ? Array.from({ length: 2 + Math.floor(Math.random() * 4) }, () => ({
                x: Number(randBetween(9.5, 22.5).toFixed(1)),
                y: Number(randBetween(11.0, 19.0).toFixed(1)),
                r: Number(randBetween(0.95, 2.35).toFixed(2)),
                color: ['#facc15', '#a3e635', '#f97316', '#fde047', '#bef264'][Math.floor(Math.random() * 5)],
                rim: ['#7f1d1d', '#3f6212', '#7c2d12'][Math.floor(Math.random() * 3)],
              })) : null,
              behavior: anBehavior, x: ax, y: ay, homeX: herdCenter.x, homeY: herdCenter.y, hp: maxHp, maxHp,
              speedKmh: anSpd,
              damage: anDmg,
              aggroRange: anAggro, fleeRange: anFlee,
              fleeHpPct: randBetween(0.20, 0.25), lowHpFleeing: false,
              senseMult: randBetween(0.88, 1.12), sensePhase: randBetween(0, Math.PI * 2), senseFreq: randBetween(0.25, 0.55),
              attackCd: Number(Math.max(0.45, Math.min(2.6, (def.attackCd || 1.15) / aCdM)).toFixed(2)), attackTimer: 0, provokedTimer: 0, fleeTimer: 0,
              fleeOffsetRad: 0, fleeDirTimer: 0, wasFleeing: false, postFleeCooldown: 0,
              hitSlowPct: 0, hitSlowTimer: 0, retreating: false, envRetreatTimer: 0,
              wallSlideSign: Math.random() < 0.5 ? 1 : -1,
              wanderAngle: Math.random() * Math.PI * 2, wanderTimer: 1.5 + Math.random() * 4.5, wanderPaused: Math.random() < 0.45,
            });
          }
        }
      }
    }

    const hiveChance = biome?.hiveChance || 0;
    const centerX = (cx + 0.5) * size, centerY = (cy + 0.5) * size;
    if (hiveChance > 0 && Math.hypot(centerX, centerY) > 215 && (!world || !world.isMountainBarrierAt?.(centerX, centerY, 5.0)) && Math.random() < hiveChance) {
      const groupCount = 2 + Math.floor(Math.random() * 3);
      const bioItemId = BIOME_BIO_TIER[biomeId] || 'bio_common';
      const maxHp = bioItemId === 'bio_exotic' ? 240 : bioItemId === 'bio_rare' ? 175 : 120;
      const baseStock = bioItemId === 'bio_exotic' ? 14 : bioItemId === 'bio_rare' ? 11 : 8;
      let spawnedAnyHive = false;
      for (let i = 0; i < groupCount; i++) {
        const ang = (i / groupCount) * Math.PI * 2 + Math.random() * 0.7, dist = 2.0 + Math.random() * 3.8;
        const hx = Number((centerX + Math.cos(ang) * dist).toFixed(2)), hy = Number((centerY + Math.sin(ang) * dist).toFixed(2));
        if (world && (world.isPointInAnyPond(hx, hy, 0.9) || world.isMountainBarrierAt?.(hx, hy, 2.5))) continue;
        const hive = { id: `hv_${hiveSeq++}`, biomeId, name: `Улей (${biome.name})`, x: hx, y: hy, radius: 1.1, hp: maxHp, maxHp, armor: 0, bioItemId, bioStock: baseStock, maxBioStock: baseStock, spawnTimerSec: 8 + Math.random() * 14, maxMobs: 2 };
        this.hives.push(hive);
        this.spawnHiveDefender(hive, world);
        spawnedAnyHive = true;
      }
      if (spawnedAnyHive) return;
    }

    /* ANOXIC_BUGS_ONLY_V7 */
    const rawMobTable = (biome?.monsterSpawns || []).filter(e => REGISTRY.has('monsters', e.typeKey));
    const allowedBugs = new Set(['beetle', 'desert_beetle', 'spider']);
    const spawnTable = chunkAnoxic
      ? (rawMobTable.filter(e => allowedBugs.has(e.typeKey)).length ? rawMobTable.filter(e => allowedBugs.has(e.typeKey)) : [{ typeKey: biomeId === 'magma_rifts' ? 'desert_beetle' : 'beetle', weight: 65 }, { typeKey: 'spider', weight: 35 }])
      : rawMobTable;
    const skipChance = biomeId === 'red_meadow' ? 0.76 : (biome?.isExtreme ? 0.45 : 0.78);
    if (!spawnTable.length || Math.random() < skipChance) return;
    const countCfg = biome?.monsterChunkCount || { min: 1, max: 2, twoChance: 0.2 };
    if (Math.hypot(centerX, centerY) < 185) return;
    const count = Math.random() < (countCfg.twoChance ?? 0.2) ? (countCfg.max ?? 2) : (countCfg.min ?? 1);
    for (let i = 0; i < count; i++) {
      const pt = this.pickDrySpawnPoint(cx, cy, 200, world);
      if (!pt) continue;
      const picked = weightedPick(spawnTable);
      if (!picked) continue;
      const ptAnoxic = chunkAnoxic || this.isAnoxicSpot(pt.x, pt.y, world, time);
      const tKey = (ptAnoxic && !allowedBugs.has(picked.typeKey)) ? 'beetle' : picked.typeKey;
      this.createMonsterInstance(tKey, pt.x, pt.y, biomeId, null);
    }
  }

  getComfortRangeForBiome(biomeId, def) {
    if (biomeId === 'cryo_crystals' || biomeId === 'tundra') return [-60, 15];
    if (biomeId === 'magma_rifts' || biomeId === 'desert') return [15, 85];
    return def?.comfortTemp || [4, 42];
  }

  createMonsterInstance(typeKey, x, y, biomeId = 'meadow', hiveId = null) {
    const def = REGISTRY.get('monsters', typeKey);
    if (!def) return null;
    const distOrigin = Math.hypot(x, y);
    const isRad = biomeId === 'red_meadow';
    const isAnomalous = isRad && Math.random() < 0.28;
    const sizeMult = isAnomalous
      ? randBetween(1.85, 2.20)
      : (distOrigin <= 250 ? randBetween(0.72, 0.90) : (Math.random() < (isRad ? 0.35 : 0.24) ? randBetween(1.22, 1.42) : randBetween(0.74, 1.22)));
    const mut = isRad ? rollRadMutation(isAnomalous) : null;
    const scale = Number(((def.baseScale || 1.0) * sizeMult).toFixed(2));
    const indMaxHp = Math.max(5, Math.round(randBetween(def.hpRange[0], def.hpRange[1]) * sizeMult * (mut ? mut.hpMult : 1)));
    const isRangedRole = Boolean(def.rangedAttack || ((hiveId || (isRad && Math.random() < 0.22)) && Math.random() < 0.42));
    const rangedStyle = typeKey === 'spitter' ? 'spit' : 'spine';
    const baseName = isAnomalous ? `Аномальный ${def.name.toLowerCase()}` : (isRad ? `${def.name}-мутант` : def.name);
    const rawSpeed = isAnomalous ? 17.5 : calcMonsterSpeedBySize(sizeMult);
    const mobSpeed = Number(Math.max(3.0, Math.min(28.0, rawSpeed * (mut ? mut.spdMult : 1))).toFixed(2));
    const mobAtkCd = Number(Math.max(0.45, Math.min(2.6, (def.attackCd || 1.2) / (mut ? mut.atkRateMult : 1))).toFixed(2));
    const m = {
      id: `m_${mobSeq++}`, typeKey: def.id,
      name: isRangedRole && typeKey !== 'spitter' ? `${baseName}-шипострел` : baseName,
      icon: def.icon || def.id, sizeMult, scale, biomeId, hiveId, x, y, homeX: x, homeY: y, vx: 0, vy: 0,
      hp: indMaxHp, maxHp: indMaxHp,
      speedKmh: mobSpeed,
      damage: Math.max(1, Math.round(randBetween(def.damageRange[0], def.damageRange[1]) * sizeMult * (mut ? mut.dmgMult : 1))),
      attackCd: mobAtkCd, isMutant: isRad, isAnomalous, mutResists: mut ? mut.resists : null,
      fleeHpPct: randBetween(0.20, 0.25), lowHpFleeing: false,
      senseMult: randBetween(0.88, 1.12), sensePhase: randBetween(0, Math.PI * 2), senseFreq: randBetween(0.25, 0.55),
      rangedAttack: isRangedRole, rangedStyle, rangedRange: rangedStyle === 'spit' ? 9.5 : 11.0,
      comfortTemp: this.getComfortRangeForBiome(biomeId, def),
      armor: 0, attackTimer: 0, provokedTimer: 0, slowTimer: 0,
      hitSlowPct: 0, hitSlowTimer: 0,
      retreating: false, envRetreatTimer: 0, envHazardX: null, envHazardY: null, envDmgTickAcc: 0,
      wallSlideSign: Math.random() < 0.5 ? 1 : -1,
    };
    m.armor = this.getMonsterResists(m).physical;
    this.monsters.push(m);
    return m;
  }

  spawnHiveDefender(hive, world = null) {
    const biome = REGISTRY.get('biomes', hive.biomeId);
    const table = (biome?.monsterSpawns || []).filter(e => REGISTRY.has('monsters', e.typeKey));
    const picked = weightedPick(table) || { typeKey: 'beetle' };
    for (let k = 0; k < 8; k++) {
      const ang = Math.random() * Math.PI * 2, x = hive.x + Math.cos(ang) * 2.4, y = hive.y + Math.sin(ang) * 2.4;
      if (Math.hypot(x, y) >= 200 && (!world || (!world.isPointInAnyPond(x, y, 0.2) && !world.isMountainBarrierAt?.(x, y, 1.5)))) return this.createMonsterInstance(picked.typeKey, x, y, hive.biomeId, hive.id);
    }
    if (world?.isMountainBarrierAt?.(hive.x, hive.y, 1.0)) return null;
    return this.createMonsterInstance(picked.typeKey, hive.x, hive.y, hive.biomeId, hive.id);
  }

  getMonsterDefenseInspection(monster) {
    const resists = this.getMonsterResists(monster);
    const known = monster.biomeId === 'red_meadow'
      ? { physical: false, fire: false, cold: false, acid: false, toxic: false }
      : (monster.hiveId ? this.globalHiveEvo.knownTypes : this.getEvolution(monster.typeKey).knownTypes);
    const maxDef = Math.max(resists.physical, resists.fire, resists.cold, resists.acid, resists.toxic);
    if (maxDef <= 0.1) return { hasDefense: false, tierLabel: 'нет защиты', badges: [] };
    const tierLabel = maxDef > 3.5 ? 'есть тяжёлая защита' : maxDef > 1.5 ? 'есть средняя защита' : 'есть лёгкая защита';
    const badges = [];
    for (const [k, ico, lbl] of [['physical', 'def_physical', 'Физическая защита'], ['fire', 'def_heat', 'Защита от огня/жары'], ['cold', 'def_cold', 'Защита от холода/крио'], ['acid', 'def_acid', 'Защита от кислоты'], ['toxic', 'mk_hazard', 'Защита от токсинов']]) {
      if (resists[k] > 0.25) badges.push(known[k] ? { iconKey: ico, label: lbl } : { iconKey: 'def_unknown', label: 'Тип защиты неизвестен (убейте особь)' });
    }
    return { hasDefense: true, tierLabel, badges };
  }

  throwStone(player, targetX, targetY) {
    const dist = Math.hypot(targetX - player.x, targetY - player.y);
    const C = CONFIG.COMBAT || {};
    const cl = Math.min(dist, CONFIG.PLAYER.STONE_THROW_MAX_M), spread = (C.STONE_THROW_SPREAD_BASE ?? 0.42) + cl * (C.STONE_THROW_SPREAD_PER_M ?? 0.22);
    const ang = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
    const dirX = dist > 0.01 ? (targetX - player.x) / dist : 1, dirY = dist > 0.01 ? (targetY - player.y) / dist : 0;
    const fx = player.x + dirX * cl + Math.cos(ang) * r, fy = player.y + dirY * cl + Math.sin(ang) * r, td = Math.hypot(fx - player.x, fy - player.y) || 1;
    this.projectiles.push({ id: `p_${projSeq++}`, x: player.x, y: player.y, vx: ((fx - player.x) / td) * 13, vy: ((fy - player.y) / td) * 13, life: td / 13, damage: CONFIG.PLAYER.STONE_THROW_DAMAGE, damageType: 'physical', armorPen: 0 });
  }

  fireEnemyProjectile(monster, player) {
    const dx = player.x - monster.x, dy = player.y - monster.y, dist = Math.hypot(dx, dy) || 1;
    const isSpit = monster.rangedStyle === 'spit', speed = isSpit ? 10.5 : 15.0, ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.14;
    this.projectiles.push({ id: `ep_${projSeq++}`, fromEnemy: true, style: monster.rangedStyle, x: monster.x, y: monster.y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, life: Math.min(1.3, (dist + 1.5) / speed), damage: Math.max(3, Math.round((monster.damage || 5) * 0.85)), biomeId: monster.biomeId });
  }

  spawnPuddle({ kind, x, y, radius = 1.35, durationSec = 9.0, dps = 7.5, fromEnemy = false }) {
    if (this.puddles.length >= 28) this.puddles.shift();
    this.puddles.push({ id: `pud_${projSeq++}`, kind, x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), radius, lifeSec: durationSec, maxLifeSec: durationSec, dps, fromEnemy, tickAcc: 0 });
  }

  rollLootTable(lootCfg, bonusMult = 1.0) {
    if (!lootCfg) return [];
    const entries = [];
    for (const [id, spec] of Object.entries(lootCfg)) {
      const cat = CATALOG[id];
      if (!cat) continue;
      let amt = Array.isArray(spec) ? ((cat.unit === 'шт' || cat.unit === 'м') ? Math.round(spec[0] + Math.random() * (spec[1] - spec[0])) : randBetween(spec[0], spec[1])) : Number(spec);
      if (bonusMult !== 1.0 && cat.unit === 'кг') amt = Number((amt * bonusMult).toFixed(2));
      if (amt > 0) entries.push({ id, amount: amt });
    }
    return entries;
  }

  spawnCorpseForMonster(monster, currentGameHours = 0) {
    const def = REGISTRY.get('monsters', monster.typeKey);
    if (!def?.slimeYield) return null;
    const slimeKg = Number((randBetween(def.slimeYield[0], def.slimeYield[1]) * (monster.isAnomalous ? 1.8 : 1.0)).toFixed(2));
    if (slimeKg <= 0.01) return null;
    const corpse = { id: `crp_${corpseSeq++}`, monsterName: monster.name, icon: monster.icon || monster.typeKey, scale: monster.scale || 1.0, x: Number((monster.x + 0.22).toFixed(2)), y: Number((monster.y + 0.18).toFixed(2)), slimeKg, createdHour: currentGameHours };
    this.corpses.push(corpse);
    return corpse;
  }

  findCorpseById(id) { return this.corpses.find(c => c.id === id) || null; }
  removeCorpse(id) { const i = this.corpses.findIndex(c => c.id === id); if (i !== -1) this.corpses.splice(i, 1); }
  findHiveById(id) { return this.hives.find(h => h.id === id) || null; }

  damageHive(hive, rawDamage, onFloatText, onLog, onKillLoot = null) {
    if (!hive) return false;
    const dmg = Math.max(1, rawDamage);
    hive.hp -= dmg;
    hive.hitFlashTimer = 0.15;
    onFloatText(hive.x, hive.y - 0.8, `-${dmg.toFixed(1)}`, '#fb7185');
    for (const m of this.monsters) if (m.hiveId === hive.id && !m.retreating) m.provokedTimer = 14;
    if (hive.hp <= 0) {
      const idx = this.hives.indexOf(hive);
      if (idx !== -1) this.hives.splice(idx, 1);
      const bioAmt = Math.max(1, Math.floor(hive.bioStock * 0.45));
      const dropped = [{ id: hive.bioItemId, amount: bioAmt }, { id: 'slime', amount: Number((1.2 + Math.random() * 1.4).toFixed(2)) }];
      if (onKillLoot) onKillLoot(hive, dropped);
      onLog(`Уничтожен ${hive.name}! Получено: ${bioAmt} шт ${CATALOG[hive.bioItemId]?.name || hive.bioItemId} и Слизь.`);
      return true;
    }
    return false;
  }

  damageAnimal(animal, rawDamage, onFloatText, onLog, onKillLoot = null, butcherMult = 1.0, isDirectHit = true) {
    const dmg = Math.max(1, rawDamage);
    animal.hp -= dmg;
    animal.hitFlashTimer = 0.14;
    if (isDirectHit && animal.hp > 0) applyHitSlow(animal, dmg);
    if (animal.behavior === 'skittish') {
      this.startScareFlee(animal, animal.x, animal.y);
      if (animal.herdId) {
        for (const m of this.animals) {
          if (m !== animal && m.herdId === animal.herdId && Math.hypot(m.x - animal.x, m.y - animal.y) <= 9.0) {
            this.startScareFlee(m, m.x, m.y);
          }
        }
      }
    } else if (animal.behavior !== 'passive') {
      animal.provokedTimer = 12;
      if (animal.herdId && (animal.behavior === 'predator' || animal.behavior === 'territorial')) {
        for (const m of this.animals) {
          if (m !== animal && m.herdId === animal.herdId && Math.hypot(m.x - animal.x, m.y - animal.y) <= 9.0) {
            m.provokedTimer = Math.max(m.provokedTimer || 0, 10.0);
          }
        }
      }
    }
    onFloatText(animal.x, animal.y - 0.5, `-${dmg.toFixed(1)}`, '#ff922b');
    if (animal.hp <= 0) {
      const idx = this.animals.indexOf(animal);
      if (idx !== -1) this.animals.splice(idx, 1);
      const dropped = this.rollLootTable(REGISTRY.get('animals', animal.typeKey)?.loot, butcherMult);
      if (dropped.length && onKillLoot) onKillLoot(animal, dropped);
      onLog(`Добыто животное: ${animal.name}${dropped.length ? ` (${dropped.map(d => `${d.amount} ${CATALOG[d.id].unit} ${CATALOG[d.id].name}`).join(', ')})` : ''}.`);
      return { killed: true, loot: dropped };
    }
    return false;
  }

  damageMonster(monster, rawDamage, onFloatText, onLog, onKillLoot = null, currentGameHours = 0, damageType = 'physical', armorPen = 0, isDirectHit = true) {
    const resists = this.getMonsterResists(monster);
    const finalDmg = Math.max(0, rawDamage - Math.max(0, (resists[damageType] || 0) - armorPen));
    monster.hp -= finalDmg;
    if (finalDmg > 0) monster.hitFlashTimer = 0.14;
    if (isDirectHit && finalDmg > 0 && monster.hp > 0) applyHitSlow(monster, finalDmg);
    if (isDirectHit && !monster.retreating) monster.provokedTimer = 10;
    onFloatText(monster.x, monster.y - 0.5, finalDmg > 0 ? `-${finalDmg.toFixed(1)}` : 'Броня!', '#ff6b6b');
    if (monster.hp <= 0) {
      const idx = this.monsters.indexOf(monster);
      if (idx !== -1) this.monsters.splice(idx, 1);
      if (monster.biomeId !== 'red_meadow') {
        if (monster.hiveId) {
          for (const k of EVO_TYPES) if (resists[k] > 0.25) this.globalHiveEvo.knownTypes[k] = true;
          this.globalHiveEvo.pendingKills[damageType] = (this.globalHiveEvo.pendingKills[damageType] || 0) + 1;
          this.globalHiveEvo.retreatTimer = 25;
        } else {
          const evo = this.getEvolution(monster.typeKey);
          if (evo.armor > 0) evo.knownTypes.physical = true;
          evo.pendingPhysicalKills += 1; evo.retreatTimer = 45;
        }
      }
      const dropped = this.rollLootTable(REGISTRY.get('monsters', monster.typeKey)?.loot, monster.isAnomalous ? 1.8 : 1.0);
      if (dropped.length && onKillLoot) onKillLoot(monster, dropped);
      const corpse = this.spawnCorpseForMonster(monster, currentGameHours);
      onLog(`Убит ${monster.name}${dropped.length ? ` (${dropped.map(d => `${d.amount} ${CATALOG[d.id].unit} ${CATALOG[d.id].name}`).join(', ')})` : ''}${corpse ? ' — можно выкачать Слизь!' : ''}`);
      return { killed: true, loot: dropped, corpse };
    }
    return false;
  }

  applyGlobalHiveEvolution() {
    const g = this.globalHiveEvo;
    if (!EVO_TYPES.some(k => (g.pendingKills[k] || 0) > 0)) return;
    for (const k of EVO_TYPES) {
      const kills = g.pendingKills[k] || 0;
      if (kills <= 0) continue;
      if (g.resists[k] <= 0.1) g.knownTypes[k] = false;
      g.resists[k] = Number(Math.min(HIVE_EVO_BUDGET_CAP, g.resists[k] + kills * 0.65).toFixed(2));
      g.pendingKills[k] = 0;
    }
    const sum = EVO_TYPES.reduce((a, k) => a + g.resists[k], 0);
    if (sum > HIVE_EVO_BUDGET_CAP) {
      const scale = HIVE_EVO_BUDGET_CAP / sum;
      for (const k of EVO_TYPES) g.resists[k] = Number((g.resists[k] * scale).toFixed(2));
    }
    for (const m of this.monsters) if (m.hiveId) m.armor = this.getMonsterResists(m).physical;
  }

  moveCreatureConstrained(ent, nextX, nextY, world, structures, maxWaterDepth = CREATURE_MAX_WATER_DEPTH_M) {
    let rx = nextX, ry = nextY, hitWater = false;
    if (structures) { const c = structures.constrainMovementByDomes(ent.x, ent.y, rx, ry); rx = c.x; ry = c.y; }
    if (world) {
      const w = world.constrainMovementByWater(ent.x, ent.y, rx, ry, maxWaterDepth);
      rx = w.x; ry = w.y; hitWater = Boolean(w.hitLimit);
      if (world.constrainMovementByMountains) {
        const m = world.constrainMovementByMountains(ent.x, ent.y, rx, ry);
        rx = m.x; ry = m.y; if (m.hitBarrier) hitWater = true;
      }
      if (world.constrainMovementByCliffs) {
        const cl = world.constrainMovementByCliffs(ent.x, ent.y, rx, ry);
        rx = cl.x; ry = cl.y; if (cl.hitCliff) hitWater = true;
      }
      if (world.constrainMovementByObjects) {
        const ob = world.constrainMovementByObjects(ent.x, ent.y, rx, ry, structures, 0.24, { allowShelters: false });
        rx = ob.x; ry = ob.y; if (ob.hitObj) hitWater = true;
      }
    }
    ent.x = rx; ent.y = ry;
    return hitWater;
  }

  /**
   * Плавное движение с обходом границы глубокой воды по касательной,
   * чтобы существа не застревали и не дёргались на берегу/углу полигона.
   */
  steerCreatureToward(ent, dirAngle, stepDist, world, structures, maxWaterDepth = null) {
    if (stepDist <= 0.0001) return false;
    const oldX = ent.x, oldY = ent.y;
    const hitDirect = this.moveCreatureConstrained(
      ent,
      oldX + Math.cos(dirAngle) * stepDist,
      oldY + Math.sin(dirAngle) * stepDist,
      world,
      structures,
      maxWaterDepth,
    );
    if (!hitDirect) return false;

    // Если существо уже глубже лимита и успешно выходит к берегу — оставляем прямой шаг
    const movedDirect = Math.hypot(ent.x - oldX, ent.y - oldY);
    if (movedDirect >= stepDist * 0.65) return true;

    const slideSign = ent.wallSlideSign || 1;
    const bestDirectX = ent.x, bestDirectY = ent.y;
    const candidates = [
      { ang: dirAngle + slideSign * 1.15, sign: slideSign },
      { ang: dirAngle + slideSign * 1.50, sign: slideSign },
      { ang: dirAngle - slideSign * 1.15, sign: -slideSign },
      { ang: dirAngle - slideSign * 1.50, sign: -slideSign },
    ];

    for (const c of candidates) {
      ent.x = oldX;
      ent.y = oldY;
      const hit = this.moveCreatureConstrained(
        ent,
        oldX + Math.cos(c.ang) * stepDist,
        oldY + Math.sin(c.ang) * stepDist,
        world,
        structures,
        maxWaterDepth,
      );
      if (!hit && Math.hypot(ent.x - oldX, ent.y - oldY) >= stepDist * 0.5) {
        ent.wallSlideSign = c.sign;
        return true;
      }
    }

    ent.x = bestDirectX;
    ent.y = bestDirectY;
    return true;
  }

  moveCreatureSmooth(ent, targetVx, targetVy, maxSpeed, dt, world, structures, maxWaterDepth = null) {
    stepSmoothVelocity(ent, targetVx, targetVy, maxSpeed, dt);
    const curSpd = Math.hypot(ent.vx || 0, ent.vy || 0);
    if (curSpd < 0.005) return false;
    const oldX = ent.x, oldY = ent.y;
    const hit = this.steerCreatureToward(ent, Math.atan2(ent.vy, ent.vx), curSpd * dt, world, structures, maxWaterDepth);
    if (hit && Math.hypot(ent.x - oldX, ent.y - oldY) < curSpd * dt * 0.35) {
      ent.vx *= 0.25; ent.vy *= 0.25;
    }
    return hit;
  }

  updateExtractors(gameDt, structures, onLog) {
    if (!structures || gameDt <= 0) return;
    const gameHours = gameDt / 3600;
    for (const st of structures.structures) {
      if (!st.built || st.kind !== 'bio_extractor') continue;
      const hive = this.hives.find(h => Math.hypot(h.x - st.x, h.y - st.y) <= 4.5);
      st.working = Boolean(st.enabled !== false && st.powered && hive && hive.bioStock > 0.01);
      if (!st.working) continue;
      const amt = Number(Math.min(hive.bioStock, 0.45 * gameHours).toFixed(4));
      if (amt <= 0.0005) continue;
      hive.bioStock = Number(Math.max(0, hive.bioStock - amt).toFixed(3));
      const putAmt = structures.putIntoMachineOutput ? structures.putIntoMachineOutput(st, hive.bioItemId, amt, 100) : amt;
      if (putAmt <= 0.0001) { hive.bioStock = Number((hive.bioStock + amt).toFixed(3)); continue; }
      if (hive.bioStock <= 0.01) {
        const idx = this.hives.indexOf(hive);
        if (idx !== -1) this.hives.splice(idx, 1);
        onLog?.(`${hive.name} полностью истощён Экстрактором и погиб!`, 'warn');
      }
    }
  }

  updatePuddles(realDt, player, ambientTemp, onFloatText, onLog, onKillLoot, currentGameHours, ctx = {}) {
    if (!this.puddles.length) return;
    const { world = null, skyInfo = null } = ctx, rainLvl = skyInfo?.rainLevel || 0;
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const pd = this.puddles[i];
      const bS = world ? world.getBiomeSampleAt(pd.x, pd.y) : { tempOffset: 0, humidity: 0.5 };
      const pS = world ? world.getBiomeSampleAt(player.x, player.y) : { tempOffset: 0 };
      const localT = ambientTemp + ((bS.tempOffset || 0) - (pS.tempOffset || 0));

      let evap = 1.0;
      if (pd.kind === 'cryo') { if (localT > 28) evap = 2.6 + (localT - 28) * 0.08; else if (localT < 0) evap = 0.5; }
      else if (pd.kind === 'fire') { if (rainLvl >= 2) evap = 3.2; else if (localT < -10) evap = 2.4; else if (localT > 32 && (bS.humidity ?? 0.5) < 0.25) evap = 0.65; }
      else { if (localT > 35) evap = 1.85; else if ((bS.humidity ?? 0.5) > 0.8) evap = 0.72; }

      pd.lifeSec -= realDt * evap;
      if (pd.lifeSec <= 0) { this.puddles.splice(i, 1); continue; }
      pd.tickAcc += realDt;
      if (pd.tickAcc < 0.5) continue;
      const stepSec = pd.tickAcc; pd.tickAcc = 0;
      const dmgType = pd.kind === 'cryo' ? 'cold' : pd.kind, stepDmg = pd.dps * stepSec;

      if (!pd.fromEnemy) {
        for (let j = this.monsters.length - 1; j >= 0; j--) {
          const m = this.monsters[j];
          if (Math.hypot(m.x - pd.x, m.y - pd.y) <= pd.radius + 0.3) {
            if (pd.kind === 'cryo') m.slowTimer = 1.4;
            const prevHp = m.hp;
            const res = this.damageMonster(m, stepDmg, onFloatText, onLog, onKillLoot, currentGameHours, dmgType, 0, false);
            if (!(res && res.killed) && m.hp < prevHp) {
              this.triggerEnvRetreat(m, pd.x, pd.y, ENV_RETREAT_DURATION_SEC);
            }
          }
        }
        for (let j = this.hives.length - 1; j >= 0; j--) {
          const h = this.hives[j];
          if (Math.hypot(h.x - pd.x, h.y - pd.y) <= pd.radius + (h.radius || 1.0)) this.damageHive(h, stepDmg, onFloatText, onLog, onKillLoot);
        }
      }
      if (player.alive && !player.isHidingInTent && Math.hypot(player.x - pd.x, player.y - pd.y) <= pd.radius) {
        if (pd.kind === 'fire') player.burningTimer = Math.max(player.burningTimer, 1.3);
        else if (pd.kind === 'cryo') { player.cryoBurn = Math.min(100, player.cryoBurn + 16 * stepSec); onFloatText(player.x, player.y - 0.7, 'Крио-ожог!', '#7dd3fc'); }
        else if (pd.kind === 'acid') player.acid += 2.2 * stepSec;
        else if (pd.kind === 'toxic') player.toxicity += 2.2 * stepSec;
      }
    }
  }

  update(realDt, player, ambientTemp, onFloatText, onLog, onKillLoot = null, currentGameHours = 0, ctx = {}) {
    const { world = null, structures = null, gameDt = 0, activeRadiusM = 0 } = ctx;
    if (currentGameHours > 0 && this.corpses.length) this.corpses = this.corpses.filter(c => (currentGameHours - c.createdHour) < 4);

    const timeScale = CONFIG.GAME_TIME_SCALE || 12;
    const scaledDt = gameDt > 0 ? (gameDt / timeScale) : realDt;
    const isAccelerated = scaledDt > realDt * 1.15;
    const simDt = isAccelerated ? Math.min(scaledDt, 1.6) : realDt;
    this.simClockSec += simDt;
    const mobMeleeRange = CONFIG.COMBAT?.MOB_MELEE_RANGE_M ?? 1.0;
    const mobRegenPerSec = (CONFIG.PLAYER?.PASSIVE_REGEN_PER_SEC ?? 0.1) * 3;

    this.updateExtractors(gameDt, structures, onLog);
    this.updatePuddles(simDt, player, ambientTemp, onFloatText, onLog, onKillLoot, currentGameHours, ctx);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.vx * realDt; p.y += p.vy * realDt; p.life -= realDt;
      let hit = false;
      if (p.fromEnemy) {
        if (player.alive && !player.isHidingInTent && Math.hypot(player.x - p.x, player.y - p.y) < 0.65) {
          onFloatText(player.x, player.y - 0.6, `-${player.takePhysicalDamage(p.damage)} HP`, '#ff4d4f');
          if (p.style === 'spit') { if (p.biomeId === 'acid_swamp') player.acid += 2.2; else player.toxicity += 2.2; }
          hit = true;
        }
      } else {
        for (const m of this.monsters) if (Math.hypot(m.x - p.x, m.y - p.y) < 0.72) { this.damageMonster(m, p.damage, onFloatText, onLog, onKillLoot, currentGameHours, p.damageType || 'physical', p.armorPen || 0, true); hit = true; break; }
        if (!hit) for (const h of this.hives) if (Math.hypot(h.x - p.x, h.y - p.y) < (h.radius || 1.1)) { this.damageHive(h, p.damage, onFloatText, onLog, onKillLoot); hit = true; break; }
        if (!hit) for (const a of this.animals) if (Math.hypot(a.x - p.x, a.y - p.y) < 0.72) { this.damageAnimal(a, p.damage, onFloatText, onLog, onKillLoot, 1.0, true); hit = true; break; }
      }
      if (hit || p.life <= 0) {
        if (p.puddleKind) this.spawnPuddle({ kind: p.puddleKind, x: p.x, y: p.y, radius: 1.4, durationSec: 8.5, dps: 8.5, fromEnemy: false });
        else if (p.fromEnemy && p.style === 'spit') this.spawnPuddle({ kind: p.biomeId === 'acid_swamp' ? 'acid' : 'toxic', x: p.x, y: p.y, radius: 1.25, durationSec: 6.5, dps: 5.0, fromEnemy: true });
        this.projectiles.splice(i, 1);
      }
    }

    for (const h of this.hives) {
      if (Math.hypot(player.x - h.x, player.y - h.y) <= 22) continue;
      h.spawnTimerSec -= simDt;
      if (h.spawnTimerSec <= 0) {
        h.spawnTimerSec = 28 + Math.random() * 20;
        if (this.monsters.filter(m => m.hiveId === h.id).length < (h.maxMobs || 2)) this.spawnHiveDefender(h, world);
      }
    }

    const playerInDome = Boolean(structures?.getDomeContaining(player.x, player.y) || structures?.getTunnelContaining(player.x, player.y));

    // Снимок всех агрессивных мобов в текущем бою с игроком (для правила побега при < 20–25% HP)
    const engagedAnimalIds = new Set();
    const engagedMonsterIds = new Set();
    if (player.alive && !player.isHidingInTent) {
      for (const a of this.animals) {
        if (a.retreating) continue;
        const isAgg = a.behavior === 'predator' || a.behavior === 'territorial' || (a.behavior === 'neutral' && a.provokedTimer > 0);
        if (!isAgg) continue;
        const dPl = Math.hypot(player.x - a.x, player.y - a.y);
        const dHm = Math.hypot(a.x - a.homeX, a.y - a.homeY);
        const effAggro = this.getEffectiveDetectRange(a, a.aggroRange);
        const active = (
          (((a.behavior === 'predator' || a.behavior === 'territorial') && dPl <= effAggro) || a.provokedTimer > 0)
          && (dHm <= 24 || a.provokedTimer > 0)
        );
        if (active || (a.lowHpFleeing && dPl <= LOW_HP_FLEE_GROUP_DIST_M)) {
          engagedAnimalIds.add(a.id);
        }
      }
      if (!playerInDome) {
        for (const m of this.monsters) {
          if (m.retreating) continue;
          const def = REGISTRY.get('monsters', m.typeKey);
          if (!def) continue;
          const dPl = Math.hypot(player.x - m.x, player.y - m.y);
          const dHm = Math.hypot(m.x - m.homeX, m.y - m.homeY);
          const effAggro = this.getEffectiveDetectRange(m, def.aggroRange);
          const active = (dPl <= effAggro || m.provokedTimer > 0) && (dHm <= def.leashRange || m.provokedTimer > 0);
          if (active || (m.lowHpFleeing && dPl <= LOW_HP_FLEE_GROUP_DIST_M)) {
            engagedMonsterIds.add(m.id);
          }
        }
      }
    }
    const totalEngagedCount = engagedAnimalIds.size + engagedMonsterIds.size;

    // Центры стад животных для когезии и разделения
    const herdStats = new Map();
    for (const a of this.animals) {
      if (!a.herdId) continue;
      let st = herdStats.get(a.herdId);
      if (!st) { st = { sumX: 0, sumY: 0, members: [] }; herdStats.set(a.herdId, st); }
      st.sumX += a.x; st.sumY += a.y; st.members.push(a);
    }
    for (const st of herdStats.values()) {
      st.cx = st.sumX / st.members.length;
      st.cy = st.sumY / st.members.length;
    }

    let activePursuitThreat = false;
    const animSubSteps = isAccelerated ? Math.max(1, Math.ceil(simDt / 0.16)) : 1;
    const animStepDt = simDt / animSubSteps;

    for (const a of this.animals) {
      if (activeRadiusM > 0 && (Math.abs(a.x - player.x) > activeRadiusM || Math.abs(a.y - player.y) > activeRadiusM) && !a.provokedTimer && !a.lowHpFleeing) {
        if (a.hp < a.maxHp) a.hp = Math.min(a.maxHp, a.hp + mobRegenPerSec * scaledDt);
        continue;
      }
      const herd = a.herdId ? herdStats.get(a.herdId) : null;
      for (let s = 0; s < animSubSteps; s++) {
        a.attackTimer = Math.max(0, a.attackTimer - animStepDt);
        a.provokedTimer = Math.max(0, a.provokedTimer - animStepDt);
        a.fleeTimer = Math.max(0, a.fleeTimer - animStepDt);
        a.hitFlashTimer = Math.max(0, (a.hitFlashTimer || 0) - animStepDt);
        a.lungeTimer = Math.max(0, (a.lungeTimer || 0) - animStepDt);
        a.fleeDirTimer = Math.max(0, (a.fleeDirTimer || 0) - animStepDt);
        a.postFleeCooldown = Math.max(0, (a.postFleeCooldown || 0) - animStepDt);
        if ((a.hitSlowTimer || 0) > 0) {
          a.hitSlowTimer = Math.max(0, a.hitSlowTimer - animStepDt);
          if (a.hitSlowTimer <= 0) a.hitSlowPct = 0;
        }
        a.wanderTimer -= animStepDt;

        const dPl = Math.hypot(player.x - a.x, player.y - a.y), dHm = Math.hypot(a.x - a.homeX, a.y - a.homeY);
        const hitMult = (a.hitSlowTimer || 0) > 0 ? Math.max(0.15, 1 - (a.hitSlowPct || 0)) : 1.0;
        const spd = ((a.speedKmh || 4.0) / 3.6) * hitMult;

        if (a.lowHpFleeing) {
          const distFromScare = (a.fleeOriginX != null && a.fleeOriginY != null) ? Math.hypot(a.x - a.fleeOriginX, a.y - a.fleeOriginY) : 0;
          const doneDist = a.fleeOriginX != null && distFromScare >= (a.fleeTargetDistM || 15.0);
          const timedOut = a.fleeTimer <= 0;
          if (!player.alive || player.isHidingInTent || doneDist || timedOut || totalEngagedCount >= 2) {
            a.lowHpFleeing = false;
            a.fleeTimer = 0; a.fleeOriginX = null; a.fleeOriginY = null; a.fleeTargetDistM = 0;
            if (doneDist || timedOut) { a.provokedTimer = 0; a.postFleeCooldown = 4.5; }
          }
        } else if (engagedAnimalIds.has(a.id) && totalEngagedCount === 1 && (a.postFleeCooldown || 0) <= 0 && (a.hp / Math.max(1, a.maxHp)) < (a.fleeHpPct ?? 0.22)) {
          a.lowHpFleeing = true;
          this.startScareFlee(a, a.x, a.y);
        }

        const hostile = this.isAnimalChasingPlayer(a, player);
        if (hostile) {
          activePursuitThreat = true;
          if (isAccelerated) break;
        }

        const effFlee = this.getEffectiveDetectRange(a, a.fleeRange);
        // Испуг от приближения игрока: фиксируем точку испуга и бежим 10–20 м от неё
        if (player.alive && !player.isHidingInTent && !hostile && !a.lowHpFleeing && a.fleeTimer <= 0 && (a.postFleeCooldown || 0) <= 0 && effFlee > 0 && dPl <= effFlee) {
          this.startScareFlee(a, a.x, a.y);
          if (herd) {
            for (const mate of herd.members) {
              if (mate !== a && !mate.lowHpFleeing && mate.fleeTimer <= 0 && (mate.postFleeCooldown || 0) <= 0 && Math.hypot(mate.x - a.x, mate.y - a.y) <= 6.5) {
                this.startScareFlee(mate, mate.x, mate.y);
              }
            }
          }
        }
        // Завершаем побег, когда отбежали на 10–20 м от точки испуга
        if (a.fleeTimer > 0 && !a.lowHpFleeing && !hostile) {
          const distFromScare = (a.fleeOriginX != null && a.fleeOriginY != null) ? Math.hypot(a.x - a.fleeOriginX, a.y - a.fleeOriginY) : 0;
          if (!player.alive || player.isHidingInTent || (a.fleeOriginX != null && distFromScare >= (a.fleeTargetDistM || 15.0))) {
            a.fleeTimer = 0; a.fleeOriginX = null; a.fleeOriginY = null; a.fleeTargetDistM = 0;
          }
        }
        const flee = player.alive && !player.isHidingInTent && !hostile && (a.lowHpFleeing || a.fleeTimer > 0);
        if (hostile) {
          a.wasFleeing = false;
          if (dPl > mobMeleeRange) {
            const ang = Math.atan2(player.y - a.y, player.x - a.x);
            this.moveCreatureSmooth(a, Math.cos(ang) * spd, Math.sin(ang) * spd, spd, animStepDt, world, structures, null);
          } else {
            this.moveCreatureSmooth(a, 0, 0, spd, animStepDt, world, structures, null);
            if (a.attackTimer <= 0) {
              a.attackTimer = a.attackCd;
              const d = Math.max(0.01, dPl);
              a.lungeX = ((player.x - a.x) / d) * 0.20; a.lungeY = ((player.y - a.y) / d) * 0.20; a.lungeTimer = 0.20;
              onFloatText(player.x, player.y - 0.6, `-${player.takePhysicalDamage(a.damage || 4)} HP`, '#ff4d4f');
            }
          }
        } else if (flee) {
          const awayAng = dPl > 0.01 ? Math.atan2(a.y - player.y, a.x - player.x) : (a.wanderAngle || 0);
          if (a.lowHpFleeing) {
            a.wasFleeing = true;
            this.moveCreatureSmooth(a, Math.cos(awayAng) * spd, Math.sin(awayAng) * spd, spd, animStepDt, world, structures, null);
          } else {
            if (!a.wasFleeing || a.fleeDirTimer <= 0) {
              a.fleeOffsetRad = (Math.random() - 0.5) * 0.95;
              a.fleeDirTimer = 2.2 + Math.random() * 1.2;
            }
            a.wasFleeing = true;
            const runAng = awayAng + (a.fleeOffsetRad || 0);
            const hitW = this.moveCreatureSmooth(a, Math.cos(runAng) * spd * 1.05, Math.sin(runAng) * spd * 1.05, spd * 1.05, animStepDt, world, structures, CREATURE_MAX_WATER_DEPTH_M);
            if (hitW) {
              const sideSign = (a.fleeOffsetRad || 0) >= 0 ? 1 : -1;
              a.fleeOffsetRad = sideSign * (Math.PI * 0.35);
            }
          }
        } else {
          // Анти-зацикливание: сразу после завершения бегства выбираем новое направление в полусфере ОТ игрока
          const herdFar = Boolean(herd && herd.members.length >= 2 && Math.hypot(a.x - herd.cx, a.y - herd.cy) > 4.8 && (a.postFleeCooldown || 0) <= 0);
          if (a.wasFleeing) {
            a.wasFleeing = false;
            a.wanderPaused = false;
            const awayAng = Math.atan2(a.y - player.y, a.x - player.x);
            a.wanderAngle = awayAng + (Math.random() - 0.5) * Math.PI * 0.85;
            a.wanderTimer = 3.0 + Math.random() * 2.5;
            a.postFleeCooldown = 4.5;
          } else if (a.wanderTimer <= 0) {
            const needReturn = (dHm > 13 && (a.postFleeCooldown || 0) <= 0) || herdFar;
            if (!a.wanderPaused && !needReturn && Math.random() < 0.62) {
              a.wanderPaused = true;
              a.wanderTimer = 1.5 + Math.random() * 4.5;
            } else {
              a.wanderPaused = false;
              a.wanderTimer = 2.0 + Math.random() * 4.0;
              if (dHm > 13 && (a.postFleeCooldown || 0) <= 0) {
                a.wanderAngle = Math.atan2(a.homeY - a.y, a.homeX - a.x) + (Math.random() - 0.5) * 0.6;
              } else if (herdFar) {
                a.wanderAngle = Math.atan2(herd.cy - a.y, herd.cx - a.x) + (Math.random() - 0.5) * 0.7;
              } else if (a.behavior === 'skittish' && dPl < Math.max(effFlee + 5, 13)) {
                const awayAng = Math.atan2(a.y - player.y, a.x - player.x);
                a.wanderAngle = awayAng + (Math.random() - 0.5) * Math.PI * 0.85;
              } else {
                a.wanderAngle = Math.random() * Math.PI * 2;
              }
            }
          }

          let vx = 0, vy = 0;
          if (!a.wanderPaused) {
            vx = Math.cos(a.wanderAngle) * spd * 0.25;
            vy = Math.sin(a.wanderAngle) * spd * 0.25;
            // Мягкая когезия и разделение внутри стада
            if (herd && herd.members.length >= 2 && (a.postFleeCooldown || 0) <= 0) {
              const toCx = herd.cx - a.x, toCy = herd.cy - a.y, dC = Math.hypot(toCx, toCy);
              if (dC > 4.0) { vx += (toCx / dC) * 0.35; vy += (toCy / dC) * 0.35; }
              for (const mate of herd.members) {
                if (mate === a) continue;
                const sx = a.x - mate.x, sy = a.y - mate.y, sd = Math.hypot(sx, sy);
                if (sd > 0.01 && sd < 1.15) {
                  vx += (sx / sd) * 0.55;
                  vy += (sy / sd) * 0.55;
                }
              }
            }
          }

          const isAggAnimal = a.behavior === 'predator' || a.behavior === 'territorial';
          const hitW = this.moveCreatureSmooth(a, vx, vy, spd, animStepDt, world, structures, isAggAnimal ? null : CREATURE_MAX_WATER_DEPTH_M);
          if (hitW && !a.wanderPaused) a.wanderAngle = (a.wanderAngle + Math.PI * 0.85 + (Math.random() - 0.5) * 0.6) % (Math.PI * 2);
        }
      }

      if (!a.retreating && !a.lowHpFleeing && a.provokedTimer <= 0 && a.fleeTimer <= 0 && !this.isAnimalChasingPlayer(a, player) && a.hp < a.maxHp) {
        const dPlNow = Math.hypot(player.x - a.x, player.y - a.y);
        const fleeingByRange = player.alive && !player.isHidingInTent && a.fleeRange > 0 && dPlNow <= this.getEffectiveDetectRange(a, a.fleeRange);
        if (!fleeingByRange) a.hp = Math.min(a.maxHp, a.hp + mobRegenPerSec * scaledDt);
      }
    }

    const litCampfires = structures
      ? structures.structures.filter(s => s.built && s.kind === 'campfire' && s.lit && s.fuelKg > 0)
      : [];
    const burnRadius = (CONFIG.CAMPFIRE?.BURN_CONTACT_RADIUS_M ?? 0.65) + 0.25;
    const burnDps = CONFIG.CAMPFIRE?.BURN_DPS_HP ?? 20;
    const curHour = currentGameHours % 24;
    const playerSampleCache = world ? world.getBiomeSampleAt(player.x, player.y, curHour) : null;

    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      const def = REGISTRY.get('monsters', m.typeKey);
      if (!def) continue;
      if (activeRadiusM > 0 && (Math.abs(m.x - player.x) > activeRadiusM || Math.abs(m.y - player.y) > activeRadiusM) && !m.provokedTimer && !m.retreating && !m.lowHpFleeing) {
        if (m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + mobRegenPerSec * scaledDt);
        continue;
      }
      m.attackTimer = Math.max(0, m.attackTimer - simDt);
      m.provokedTimer = Math.max(0, m.provokedTimer - simDt);
      m.slowTimer = Math.max(0, (m.slowTimer || 0) - simDt);
      m.hitFlashTimer = Math.max(0, (m.hitFlashTimer || 0) - simDt);
      m.lungeTimer = Math.max(0, (m.lungeTimer || 0) - simDt);
      if ((m.hitSlowTimer || 0) > 0) {
        m.hitSlowTimer = Math.max(0, m.hitSlowTimer - simDt);
        if (m.hitSlowTimer <= 0) m.hitSlowPct = 0;
      }

      if ((m.envRetreatTimer || 0) > 0) {
        m.envRetreatTimer = Math.max(0, m.envRetreatTimer - simDt);
        if (m.envRetreatTimer <= 0) {
          m.retreating = false;
          m.envHazardX = null;
          m.envHazardY = null;
        }
      } else if (m.retreating) {
        // Сброс устаревшего флага retreating из старых сохранений
        m.retreating = false;
      }

      // Проверка реального урона от окружения (костёр или экстремальная температура чужого биома)
      m.envDmgTickAcc = (m.envDmgTickAcc || 0) + simDt;
      if (m.envDmgTickAcc >= 0.5) {
        const stepSec = m.envDmgTickAcc;
        m.envDmgTickAcc = 0;
        let envDmg = 0;
        let envType = 'fire';
        let hazX = null, hazY = null;

        for (const cf of litCampfires) {
          if (Math.hypot(m.x - cf.x, m.y - cf.y) <= burnRadius) {
            envDmg = burnDps * stepSec;
            envType = 'fire';
            hazX = cf.x;
            hazY = cf.y;
            break;
          }
        }

        if (envDmg <= 0 && world && playerSampleCache) {
          const mobSample = world.getBiomeSampleAt(m.x, m.y, curHour);
          if (mobSample.biomeId !== m.biomeId) {
            const mobTemp = ambientTemp + ((mobSample.tempOffset || 0) - (playerSampleCache.tempOffset || 0));
            const comfort = m.comfortTemp || def.comfortTemp || [-100, 100];
            if (mobTemp < comfort[0] - 5) {
              envDmg = Math.max(1.5, ((comfort[0] - 5) - mobTemp) * 0.35) * stepSec;
              envType = 'cold';
            } else if (mobTemp > comfort[1] + 5) {
              envDmg = Math.max(1.5, (mobTemp - (comfort[1] + 5)) * 0.35) * stepSec;
              envType = 'fire';
            }
          }
        }

        if (envDmg > 0) {
          const prevHp = m.hp;
          const res = this.damageMonster(m, envDmg, onFloatText, onLog, onKillLoot, currentGameHours, envType, 0, false);
          if (res && res.killed) continue;
          if (m.hp < prevHp) {
            this.triggerEnvRetreat(m, hazX, hazY, ENV_RETREAT_DURATION_SEC);
          }
        }
      }

      const dPl = Math.hypot(player.x - m.x, player.y - m.y), dHm = Math.hypot(m.x - m.homeX, m.y - m.homeY);

      if (m.lowHpFleeing) {
        if (!player.alive || player.isHidingInTent || playerInDome || dPl >= LOW_HP_FLEE_ESCAPE_DIST_M || totalEngagedCount >= 2) {
          m.lowHpFleeing = false;
          if (playerInDome || dPl >= LOW_HP_FLEE_ESCAPE_DIST_M) m.provokedTimer = 0;
        }
      } else if (!m.retreating && engagedMonsterIds.has(m.id) && totalEngagedCount === 1 && (m.hp / Math.max(1, m.maxHp)) < (m.fleeHpPct ?? 0.22)) {
        m.lowHpFleeing = true;
      }

      const chase = this.isMonsterChasingPlayer(m, player, playerInDome);
      if (chase) activePursuitThreat = true;
      const hitMult = (m.hitSlowTimer || 0) > 0 ? Math.max(0.15, 1 - (m.hitSlowPct || 0)) : 1.0;
      const spd = ((m.speedKmh || 2.5) / 3.6) * (m.slowTimer > 0 ? 0.55 : 1.0) * hitMult;

      if (chase) {
        if (m.rangedAttack && dPl <= (m.rangedRange || 10) && dPl >= 3.2) {
          this.moveCreatureSmooth(m, 0, 0, spd, realDt, world, structures, null);
          if (m.attackTimer <= 0) {
            m.attackTimer = (m.attackCd || def.attackCd || 1.2) * 1.45;
            const d = Math.max(0.01, dPl);
            m.lungeX = -((player.x - m.x) / d) * 0.08; m.lungeY = -((player.y - m.y) / d) * 0.08; m.lungeTimer = 0.14;
            this.fireEnemyProjectile(m, player);
          }
        } else if (dPl > mobMeleeRange) {
          const ang = Math.atan2(player.y - m.y, player.x - m.x);
          this.moveCreatureSmooth(m, Math.cos(ang) * spd, Math.sin(ang) * spd, spd, realDt, world, structures, null);
        } else {
          this.moveCreatureSmooth(m, 0, 0, spd, realDt, world, structures, null);
          if (m.attackTimer <= 0) {
            m.attackTimer = m.attackCd || def.attackCd;
            const d = Math.max(0.01, dPl);
            m.lungeX = ((player.x - m.x) / d) * 0.22; m.lungeY = ((player.y - m.y) / d) * 0.22; m.lungeTimer = 0.20;
            onFloatText(player.x, player.y - 0.6, `-${player.takePhysicalDamage(m.damage || 5)} HP`, '#ff4d4f');
          }
        }
      } else if (m.lowHpFleeing && player.alive) {
        const awayAng = dPl > 0.01 ? Math.atan2(m.y - player.y, m.x - player.x) : 0;
        const fleeSteps = isAccelerated ? Math.max(1, Math.ceil(simDt / 0.16)) : 1;
        const fleeDt = simDt / fleeSteps;
        for (let s = 0; s < fleeSteps; s++) {
          this.moveCreatureSmooth(m, Math.cos(awayAng) * spd, Math.sin(awayAng) * spd, spd, fleeDt, world, structures, null);
        }
      } else if (m.retreating) {
        const retSteps = isAccelerated ? Math.max(1, Math.ceil(simDt / 0.16)) : 1;
        const retDt = simDt / retSteps;
        for (let s = 0; s < retSteps; s++) {
          let dirAng = null;
          if (m.envHazardX !== null && m.envHazardY !== null) {
            const dHz = Math.hypot(m.x - m.envHazardX, m.y - m.envHazardY);
            if (dHz < 5.0) dirAng = dHz > 0.01 ? Math.atan2(m.y - m.envHazardY, m.x - m.envHazardX) : 0;
          }
          if (dirAng === null && Math.hypot(m.x - m.homeX, m.y - m.homeY) > 1.2) {
            dirAng = Math.atan2(m.homeY - m.y, m.homeX - m.x);
          }
          if (dirAng === null) { this.moveCreatureSmooth(m, 0, 0, spd, retDt, world, structures, null); break; }
          this.moveCreatureSmooth(m, Math.cos(dirAng) * spd, Math.sin(dirAng) * spd, spd, retDt, world, structures, null);
        }
      } else if (dHm > 1.2) {
        const retSteps = isAccelerated ? Math.max(1, Math.ceil(simDt / 0.16)) : 1;
        const retDt = simDt / retSteps;
        for (let s = 0; s < retSteps; s++) {
          const remD = Math.hypot(m.x - m.homeX, m.y - m.homeY);
          if (remD <= 1.2) { this.moveCreatureSmooth(m, 0, 0, spd, retDt, world, structures, null); break; }
          const ang = Math.atan2(m.homeY - m.y, m.homeX - m.x);
          this.moveCreatureSmooth(m, Math.cos(ang) * spd * CALM_RETURN_MULT, Math.sin(ang) * spd * CALM_RETURN_MULT, spd, retDt, world, structures, null);
        }
      } else {
        this.moveCreatureSmooth(m, 0, 0, spd, realDt, world, structures, null);
      }

      // Постепенная регенерация после отступления/выхода из боя (в 3 раза быстрее базовой у игрока)
      if (!chase && !m.lowHpFleeing && !m.retreating && m.provokedTimer <= 0 && m.hp < m.maxHp) {
        m.hp = Math.min(m.maxHp, m.hp + mobRegenPerSec * scaledDt);
      }
    }

    if (player.inCombatTimer <= 0) {
      if (this.globalHiveEvo.retreatTimer > 0) { this.globalHiveEvo.retreatTimer -= simDt; if (this.globalHiveEvo.retreatTimer <= 0) this.applyGlobalHiveEvolution(); }
      for (const [typeKey, evo] of Object.entries(this.lonerEvolution)) {
        const def = REGISTRY.get('monsters', typeKey);
        if (!def || evo.pendingPhysicalKills <= 0) continue;
        evo.retreatTimer -= simDt;
        if (evo.retreatTimer <= 0) {
          if (evo.armor <= 0.01) evo.knownTypes.physical = false;
          evo.armor = Number((evo.armor + evo.pendingPhysicalKills * 0.25).toFixed(2)); evo.pendingPhysicalKills = 0;
          for (const m of this.monsters) if (!m.hiveId && m.typeKey === typeKey) m.armor = (def.baseArmor || 0) + evo.armor;
        }
      }
    }
    return activePursuitThreat;
  }
}