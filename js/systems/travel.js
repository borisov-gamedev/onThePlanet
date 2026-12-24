import { CONFIG, CATALOG } from '../config.js';

const GRID_STEP_M = 3.0;
const MAX_ASTAR_NODES = 2400;

const keyOf = (gx, gy) => `${gx},${gy}`;

function isChunkExplored(world, wx, wy) {
  return world.isFogRevealed ? world.isFogRevealed(wx, wy) : world.chunks.has(`${Math.floor(wx / CONFIG.CHUNK_SIZE_M)},${Math.floor(wy / CONFIG.CHUNK_SIZE_M)}`);
}

/* TRAVEL_CLIFF_PASS_V1 */
function isPointDryOrThickIce(world, wx, wy) {
  if (world.isMountainBarrierAt?.(wx, wy)) return false;
  const el = world.getElevationAt?.(wx, wy);
  if (el?.isCliffWall) return false;
  const wInfo = world.getWaterInfoAt(wx, wy);
  if (wInfo.iceState === 'thin') return false;
  if (wInfo.inWater || wInfo.inLava) return false;
  return true;
}

function isSegmentDryOrThickIce(world, ax, ay, bx, by) {
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(2, Math.ceil(dist / 0.8));
  let prevEl = world.getElevationAt?.(ax, ay);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
    if (!isPointDryOrThickIce(world, px, py)) return false;
    const curEl = world.getElevationAt?.(px, py);
    if (prevEl && curEl && prevEl.level >= 0 && curEl.level >= 0 && prevEl.level !== curEl.level) {
      if (!prevEl.isPass && !prevEl.isBlasted && !curEl.isPass && !curEl.isBlasted) return false;
    }
    prevEl = curEl;
  }
  return true;
}

function collectKnownThreats(entities) {
  const threats = [];
  for (const m of (entities.monsters || [])) threats.push({ x: m.x, y: m.y, r: 9.5 });
  for (const a of (entities.animals || [])) {
    if (a.behavior === 'predator' || a.behavior === 'territorial') threats.push({ x: a.x, y: a.y, r: (a.aggroRange || 6) + 3.0 });
  }
  for (const h of (entities.hives || [])) threats.push({ x: h.x, y: h.y, r: 14.0 });
  return threats;
}

function isCellPassable(world, threats, fromX, fromY, wx, wy, endX, endY) {
  if (!isChunkExplored(world, wx, wy)) return false;
  if (!isPointDryOrThickIce(world, wx, wy)) return false;
  if (!isSegmentDryOrThickIce(world, fromX, fromY, wx, wy)) return false;

  if (Math.hypot(wx - endX, wy - endY) >= GRID_STEP_M * 0.9) {
    for (const t of threats) if (Math.hypot(wx - t.x, wy - t.y) < t.r) return false;
  }
  return true;
}

function findSafePath(world, entities, startX, startY, endX, endY) {
  if (!isPointDryOrThickIce(world, startX, startY) || !isPointDryOrThickIce(world, endX, endY)) return null;

  const threats = collectKnownThreats(entities);
  const directDist = Math.hypot(endX - startX, endY - startY);
  if (directDist <= GRID_STEP_M * 1.15 && isSegmentDryOrThickIce(world, startX, startY, endX, endY)) {
    return [{ x: startX, y: startY }, { x: endX, y: endY }];
  }

  const startKey = keyOf(0, 0);
  const open = [{ gx: 0, gy: 0, key: startKey, g: 0, f: directDist / GRID_STEP_M }];
  const gScore = new Map([[startKey, 0]]), cameFrom = new Map(), closed = new Set();
  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

  let expanded = 0, reachedKey = null;
  while (open.length > 0 && expanded < MAX_ASTAR_NODES) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bestIdx].f) bestIdx = i;
    const cur = open.splice(bestIdx, 1)[0];

    const curX = startX + cur.gx * GRID_STEP_M;
    const curY = startY + cur.gy * GRID_STEP_M;
    if (Math.hypot(curX - endX, curY - endY) <= GRID_STEP_M * 1.15 && isSegmentDryOrThickIce(world, curX, curY, endX, endY)) {
      reachedKey = cur.key;
      break;
    }

    if (closed.has(cur.key)) continue;
    closed.add(cur.key);
    expanded++;

    for (const [dx, dy, stepCost] of dirs) {
      const nx = cur.gx + dx, ny = cur.gy + dy, nKey = keyOf(nx, ny);
      if (closed.has(nKey)) continue;
      const wx = startX + nx * GRID_STEP_M;
      const wy = startY + ny * GRID_STEP_M;
      if (!isCellPassable(world, threats, curX, curY, wx, wy, endX, endY)) continue;
      const ng = cur.g + stepCost;
      if (ng < (gScore.get(nKey) ?? Infinity)) {
        gScore.set(nKey, ng);
        cameFrom.set(nKey, { gx: cur.gx, gy: cur.gy, key: cur.key });
        const h = Math.hypot(endX - wx, endY - wy) / GRID_STEP_M;
        open.push({ gx: nx, gy: ny, key: nKey, g: ng, f: ng + h });
      }
    }
  }
  if (!reachedKey) return null;

  const pts = [{ x: endX, y: endY }];
  let traceKey = reachedKey, guard = 0;
  while (traceKey && traceKey !== startKey && guard < 2500) {
    guard++;
    const [gx, gy] = traceKey.split(',').map(Number);
    pts.push({ x: startX + gx * GRID_STEP_M, y: startY + gy * GRID_STEP_M });
    traceKey = cameFrom.get(traceKey)?.key || null;
  }
  pts.push({ x: startX, y: startY });
  pts.reverse();
  return pts;
}

export function samplePointOnPath(waypoints, t) {
  if (!waypoints?.length) return { x: 0, y: 0, angleRad: 0 };
  if (waypoints.length === 1) return { x: waypoints[0].x, y: waypoints[0].y, angleRad: 0 };
  let total = 0;
  const segLens = [];
  for (let i = 1; i < waypoints.length; i++) {
    const l = Math.hypot(waypoints[i].x - waypoints[i - 1].x, waypoints[i].y - waypoints[i - 1].y);
    segLens.push(l); total += l;
  }
  if (total <= 0.001) return { x: waypoints[waypoints.length - 1].x, y: waypoints[waypoints.length - 1].y, angleRad: 0 };
  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < segLens.length; i++) {
    if (target <= segLens[i] || i === segLens.length - 1) {
      const a = waypoints[i], b = waypoints[i + 1], frac = segLens[i] > 0.001 ? Math.max(0, Math.min(1, target / segLens[i])) : 1;
      return { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac, angleRad: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    target -= segLens[i];
  }
  const last = waypoints[waypoints.length - 1];
  return { x: last.x, y: last.y, angleRad: 0 };
}

export function planFastTravel({ player, world, entities, time, marker }) {
  const inv = player.inventory, P = CONFIG.PLAYER;
  const blockReasons = [], warnings = [];

  if (!player.alive) blockReasons.push('Персонаж мёртв.');
  if (player.inCombatTimer > 0) blockReasons.push('Нельзя начать переход во время боя!');
  if (player.burningTimer > 0) blockReasons.push('Сначала сойдите с огня!');

  const speedMps = player.getCurrentSpeedMps(false);
  if (speedMps <= 0.01) blockReasons.push('Критический перегруз — сбросьте лишний вес!');
  if (!isChunkExplored(world, marker.x, marker.y)) blockReasons.push('Точка назначения находится на неразведанной территории.');
  if (!isPointDryOrThickIce(world, player.x, player.y)) blockReasons.push('Сначала выйдите из воды на берег или толстый лёд!');
  if (!isPointDryOrThickIce(world, marker.x, marker.y)) blockReasons.push('Точка назначения находится в открытой воде или на тонком льду.');

  const waypoints = blockReasons.length === 0 ? findSafePath(world, entities, player.x, player.y, marker.x, marker.y) : null;
  if (blockReasons.length === 0 && !waypoints) {
    blockReasons.push('Не удалось проложить безопасный сухопутный маршрут в обход воды, монстров, ульев и неразведанных зон!');
  }

  let totalDistM = 0;
  if (waypoints) {
    for (let i = 1; i < waypoints.length; i++) totalDistM += Math.hypot(waypoints[i].x - waypoints[i - 1].x, waypoints[i].y - waypoints[i - 1].y);
  } else totalDistM = Math.hypot(marker.x - player.x, marker.y - player.y);

  const realSec = speedMps > 0.01 ? (totalDistM / speedMps) : 0;
  const travelGameHours = Math.max(0.05, Number(((realSec * (CONFIG.GAME_TIME_SCALE || 12)) / 3600).toFixed(2)));

  const res = player.getTotalResistances ? player.getTotalResistances() : inv.getResistances();
  const imp = player.getImplantBonuses ? player.getImplantBonuses() : { metabolicMult: 1.0 };
  const comfort = player.getEffectiveComfortRange();

  const outerObj = inv.slots['outerwear'], outerDef = outerObj && CATALOG[outerObj.id];
  const hasCoolingSuit = Boolean(outerDef?.isCoolingSuit && (!outerDef.usesCharge || (outerObj.chargeEu ?? 0) > 0.01));
  const curCoolantPct = hasCoolingSuit ? (outerObj.coolantCharge ?? 100) : 0;

  const respObj = inv.slots['respirator'], respDef = respObj && CATALOG[respObj.id];
  const hasFilterMask = Boolean(respDef?.usesFilter), curFilterPct = hasFilterMask ? (respObj.filterCharge ?? 0) : 0;

  const crossedBiomes = new Set();
  let maxDust = 0, maxTox = 0, maxAcid = 0, maxRad = 0, minTemp = Infinity, maxTemp = -Infinity;
  let filterCostPct = 0, coolantCostPct = 0, o2CostPct = 0, coldHours = 0, hotHours = 0;
  const o2Tank = inv.findActiveOxygenTank ? inv.findActiveOxygenTank() : null;
  const curO2Pct = o2Tank ? (o2Tank.item.o2Pct ?? 0) : 0;

  const pts = waypoints || [{ x: player.x, y: player.y }, { x: marker.x, y: marker.y }];
  const segH = travelGameHours / Math.max(1, pts.length - 1);

  for (let i = 0; i < pts.length; i++) {
    const sample = world.getBiomeSampleAt(pts[i].x, pts[i].y, time.hourOfDay);
    const tC = time.getAmbientTemp(sample.tempOffset || 0, sample.isExtreme);
    crossedBiomes.add(sample.biome.name);
    maxDust = Math.max(maxDust, sample.dustLevel || 0);
    maxTox = Math.max(maxTox, sample.toxLevel || 0);
    maxAcid = Math.max(maxAcid, sample.acidLevel || 0);
    maxRad = Math.max(maxRad, sample.radLevel || 0);
    minTemp = Math.min(minTemp, tC); maxTemp = Math.max(maxTemp, tC);
    if (i > 0) {
      if (tC < comfort.min) coldHours += segH;
      if (tC > comfort.max && !hasCoolingSuit) hotHours += segH;
      if (hasCoolingSuit && tC > 28) coolantCostPct += 4.5 * segH;
      if (hasFilterMask && (sample.dustLevel > 0 || sample.toxLevel > 0 || sample.acidLevel > 0)) {
        filterCostPct += (sample.dustLevel * 1.6 + sample.toxLevel * 1.3 + sample.acidLevel * 1.5) * segH;
      }
      if (player.isAtmosphereAnoxic && player.isAtmosphereAnoxic(sample, tC)) {
        const baseHr = o2Tank?.def?.o2HoursBase || CONFIG.OXYGEN?.TANK_HOURS_BASE || 6.0;
        o2CostPct += (100 / baseHr) * 1.15 * segH;
        if (o2Tank?.item?.hoseDamaged) o2CostPct += (CONFIG.OXYGEN?.LEAK_PCT_PER_HR || 55.0) * segH;
      }
    }
  }

  let euDrainPerHr = 0;
  for (let i = 1; i <= inv.getSensorSlotCount(); i++) {
    const o = inv.slots[`sensor-${i}`], d = o && CATALOG[o.id];
    if (d?.usesCharge && (o.chargeEu ?? 0) > 0) euDrainPerHr += (d.drainEuPerHr || 20);
  }
  for (const eq of ['head', 'mod-headlamp-1', 'armor', 'outerwear']) {
    const o = inv.slots[eq], d = o && CATALOG[o.id];
    if (d?.usesCharge && (o.chargeEu ?? 0) > 0 && (!d.isHeadlamp || o.active)) euDrainPerHr += (d.drainEuPerHr || 30);
  }
  for (const [sid, o] of Object.entries(inv.slots)) {
    if (!o || !(sid.startsWith('belt-') || sid.startsWith('grid-'))) continue;
    const d = CATALOG[o.id];
    if (d?.isFlashlight && o.active && (o.chargeEu ?? 0) > 0) euDrainPerHr += (d.drainEuPerHr || 60);
  }
  const euCost = Math.round(euDrainPerHr * travelGameHours);

  const overloaded = inv.getTotalWeight() > inv.getCarryLimits().soft;
  const HR = P.HUNGER_RATES_HR, TR = P.THIRST_RATES_HR, WR = P.WAKE_RATES_HR;
  const kcalCost = Math.round(((overloaded ? HR.overloadWalk : HR.walk) * travelGameHours + HR.freezingExtra * coldHours) * imp.metabolicMult);
  const mlCost = Math.round(((overloaded ? TR.overloadWalk : TR.walk) * travelGameHours + TR.overheatExtra * hotHours) * imp.metabolicMult);
  const wakeCost = Math.round((overloaded ? WR.overloadWalk : WR.walk) * travelGameHours + WR.tempStressExtra * (coldHours + hotHours));

  if (maxDust > (res.dustMax || 0)) blockReasons.push(`Пыльность (${maxDust.toFixed(1)}) превышает защиту (${res.dustMax || 0}) — нужен Респиратор или Противогаз!`);
  if (maxTox > (res.toxicity || 0) + 1.5) blockReasons.push('Токсичный воздух на маршруте — нужен Противогаз с фильтром!');
  if (maxAcid > (res.acid || 0) + 1.5 || (maxAcid > 0 && !res.hasAcidSuit)) blockReasons.push('Кислотный биом на маршруте — нужны Химзащитный костюм и Противогаз!');
  if (filterCostPct > 0.5 && filterCostPct > curFilterPct) blockReasons.push(`Не хватит заряда фильтра (нужно ${Math.ceil(filterCostPct)}%, есть ${Math.round(curFilterPct)}%)!`);
  if (o2CostPct > 0.5) {
    if (!o2Tank) blockReasons.push('На маршруте нет пригодного воздуха — нужен Баллон с кислородом!');
    else if (o2Tank.item.hoseDamaged) blockReasons.push('Шланг кислородного баллона повреждён — сначала почините его!');
    else if (o2CostPct > curO2Pct) blockReasons.push(`Не хватит кислорода (нужно ${Math.ceil(o2CostPct)}%, есть ${Math.round(curO2Pct)}%)!`);
  }
  if (maxTemp > comfort.max + 15 && (!hasCoolingSuit || coolantCostPct > curCoolantPct)) blockReasons.push(`Смертельная жара (+${maxTemp.toFixed(0)}°C) — нужен Охлаждающий/Климат-костюм с Хладагентом!`);
  if (minTemp < comfort.min - 22) blockReasons.push(`Смертельный холод (${minTemp.toFixed(0)}°C) — нужна более тёплая одежда!`);

  const edible = inv.getEdibleSummary();
  const availKcal = Math.round(player.hunger + edible.totalKcal), availMl = Math.round(player.thirst + edible.totalMl);
  if (kcalCost > availKcal) blockReasons.push(`Не хватит калорий (нужно ${kcalCost}, доступно ${availKcal}).`);
  if (mlCost > availMl) blockReasons.push(`Не хватит воды (нужно ${mlCost} мл, доступно ${availMl} мл).`);
  if (wakeCost > player.wakefulness + 2) blockReasons.push(`Не хватит бодрости (нужно ${wakeCost}%, сейчас ${Math.round(player.wakefulness)}%).`);
  if (maxRad > 0 && inv.hasSensor('geiger')) warnings.push(`☢ На маршруте зафиксирована радиация (до ${maxRad.toFixed(1)}).`);

  return {
    canTravel: blockReasons.length === 0 && Boolean(waypoints),
    marker, waypoints: waypoints || [], distanceM: Math.round(totalDistM), travelGameHours,
    crossedBiomes: [...crossedBiomes], kcalCost, availKcal, mlCost, availMl, wakeCost, availWake: Math.round(player.wakefulness),
    euCost, coolantCostPct: Math.round(coolantCostPct), filterCostPct: Math.round(filterCostPct),
    minTemp: Number(minTemp.toFixed(1)), maxTemp: Number(maxTemp.toFixed(1)), blockReasons, warnings,
  };
}