import { REGISTRY } from '../registry.js';
import { CONFIG, CATALOG } from '../config.js';

export const PLANT_GRID_STEP_M = 1.15;
export const COMPOST_KG_PER_PLANT = 0.25;
export const MAX_AREA_PLANT_SPOTS = 120;

export function normalizeRect(raw) {
  const minX = Math.min(raw.x1, raw.x2);
  const maxX = Math.max(raw.x1, raw.x2);
  const minY = Math.min(raw.y1, raw.y2);
  const maxY = Math.max(raw.y1, raw.y2);
  return {
    minX, minY, maxX, maxY,
    widthM: Number((maxX - minX).toFixed(1)),
    heightM: Number((maxY - minY).toFixed(1)),
  };
}

export function orderTargetsNearest(targets, startX, startY) {
  const pool = [...targets];
  const ordered = [];
  let cx = startX, cy = startY;
  while (pool.length > 0) {
    let bestIdx = 0, bestD = Infinity;
    for (let i = 0; i < pool.length; i++) {
      const d = Math.hypot(pool[i].x - cx, pool[i].y - cy);
      if (d < bestD) { bestD = d; bestIdx = i; }
    }
    const [picked] = pool.splice(bestIdx, 1);
    ordered.push(picked);
    cx = picked.x;
    cy = picked.y;
  }
  return ordered;
}

export function estimateWalkMinutes(ax, ay, bx, by, player) {
  const dist = Math.hypot(bx - ax, by - ay);
  const speedMps = Math.max(0.4, player?.getCurrentSpeedMps ? player.getCurrentSpeedMps(false) : (CONFIG.PLAYER.BASE_SPEED_KMH / 3.6));
  const realSec = dist / speedMps;
  return (realSec * (CONFIG.GAME_TIME_SCALE || 12)) / 60;
}

function classifyResourceNode(node) {
  if (!node || node.kind === 'bush' || node.kind === 'pond' || node.kind === 'oil_pool') return null;
  if (node.kind === 'stick') return { key: 'stick', name: 'Палки на земле', iconKey: 'wood', isTimed: false };
  if (node.kind === 'stone') return { key: 'stone', name: 'Камни на земле', iconKey: 'stone', isTimed: false };
  if (node.kind === 'cactus') return { key: 'cactus', name: 'Кактусы', iconKey: 'cactus', isTimed: false };
  if (node.kind === 'grass') return { key: 'grass', name: 'Трава (листья)', iconKey: 'grass', isTimed: false, baseMinutes: node.baseMinutes || 5 };
  if (!node.isTimedGather || (node.remainingKg || 0) <= 0.01) return null;

  if (node.kind === 'vein') {
    const subKey = node.primaryResource || node.sub || 'ore';
    return { key: `vein:${subKey}`, name: node.name || 'Рудник', iconKey: node.iconKey || 'iron_ore', isTimed: true };
  }
  const map = {
    clay:         { key: 'clay',         name: 'Глина',            iconKey: 'clay' },
    tree:         { key: 'tree',         name: 'Малые деревья',    iconKey: 'tree' },
    thick_tree:   { key: 'thick_tree',   name: 'Большие деревья',  iconKey: 'thick_tree' },
    dead_tree:    { key: 'dead_tree',    name: 'Сухостой',         iconKey: 'dead_tree' },
    charcoal_log: { key: 'charcoal_log', name: 'Угольные брёвна',  iconKey: 'charcoal_log' },
    boulder:      { key: 'boulder',      name: 'Валуны (камень)',  iconKey: 'stone' },
  };
  const info = map[node.kind];
  return info ? { ...info, isTimed: true } : null;
}

export function getInventorySprouts(inventory) {
  if (!inventory?.slots) return [];
  const counts = new Map();
  for (const [sid, obj] of Object.entries(inventory.slots)) {
    if (!obj || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
    const def = CATALOG[obj.id];
    if (!def?.plantable) continue;
    counts.set(obj.id, (counts.get(obj.id) || 0) + obj.amount);
  }
  const list = [];
  for (const [itemId, rawCount] of counts.entries()) {
    const def = CATALOG[itemId];
    const count = Math.floor(rawCount + 0.0001);
    if (count < 1 || !def) continue;
    const isCrop = Boolean(def.plantCrop);
    const speciesKey = isCrop ? def.plantCrop : (def.plantSpecies || 'blue_berry');
    const sp = isCrop ? REGISTRY.get('crops', speciesKey) : REGISTRY.get('bushSpecies', speciesKey);
    list.push({
      itemId,
      name: sp ? sp.name : def.name,
      itemName: def.name,
      iconKey: def.iconKey || sp?.iconKey || 'bush_sprout',
      count,
      isCrop,
      speciesKey,
    });
  }
  return list.sort((a, b) => b.count - a.count);
}

export function computeDensePlantGrid(rect, speciesKey, { world, structures, time, ambientTemp }) {
  const r = rect.minX !== undefined ? rect : normalizeRect(rect);
  const step = PLANT_GRID_STEP_M;
  const w = Math.max(0, r.maxX - r.minX);
  const h = Math.max(0, r.maxY - r.minY);
  const cols = Math.max(1, Math.floor(w / step) + 1);
  const rows = Math.max(1, Math.floor(h / step) + 1);
  const padX = Math.max(0, (w - (cols - 1) * step) / 2);
  const padY = Math.max(0, (h - (rows - 1) * step) / 2);

  const spots = [];
  let rejectedTempCount = 0;
  const hourOfDay = time?.hourOfDay ?? 12;

  for (let row = 0; row < rows && spots.length < MAX_AREA_PLANT_SPOTS; row++) {
    for (let col = 0; col < cols && spots.length < MAX_AREA_PLANT_SPOTS; col++) {
      const x = Number((r.minX + padX + col * step).toFixed(2));
      const y = Number((r.minY + padY + row * step).toFixed(2));
      const smp = world.getBiomeSampleAt(x, y, hourOfDay);
      const bAmb = time ? time.getAmbientTemp(smp.tempOffset, smp.isExtreme) : ambientTemp;
      const fx = structures.getEnvironmentEffectsAt(x, y, bAmb);
      const localTemp = (fx.overrideTemp ?? bAmb) + fx.tempBonus;
      const chk = world.canPlantAt(x, y, localTemp, structures, speciesKey);
      if (chk.ok) {
        spots.push({ x, y });
      } else if (chk.reason?.includes('Посадка запрещена')) {
        rejectedTempCount++;
      }
    }
  }
  return { spots, rejectedTempCount };
}

export function analyzeSelectionArea(rawRect, { player, world, structures, time, ambientTemp }) {
  const rect = normalizeRect(rawRect);
  const inv = player.inventory;
  const nodes = world.getNodesInRect(rect.minX, rect.minY, rect.maxX, rect.maxY);
  const gatherMult = player.getImplantBonuses ? player.getImplantBonuses().gatherMult : 1.0;

  // 1. Группы ресурсов
  const groupMap = new Map();
  for (const n of nodes) {
    const meta = classifyResourceNode(n);
    if (!meta) continue;
    let grp = groupMap.get(meta.key);
    if (!grp) {
      let canGather = true;
      let missingTool = '';
      if (meta.isTimed) {
        const cat = n.gatherCategory || 'stone';
        const best = inv.findBestToolFor(cat);
        const eff = best ? best.eff : (n.requiresTool ? 0 : 0.4);
        if (eff <= 0) {
          canGather = false;
          missingTool = cat === 'wood' ? 'Нужен инструмент для рубки' : 'Нужен инструмент для добычи';
        }
      }
      grp = {
        key: meta.key, name: meta.name, iconKey: meta.iconKey, isTimed: meta.isTimed,
        nodes: [], count: 0, totalKg: 0, estMinutes: 0, canGather, missingTool,
      };
      groupMap.set(meta.key, grp);
    }
    grp.nodes.push(n);
    grp.count += 1;
    if (meta.isTimed) {
      const rem = n.remainingKg || 0;
      grp.totalKg = Number((grp.totalKg + rem).toFixed(1));
      const cat = n.gatherCategory || 'stone';
      const best = inv.findBestToolFor(cat);
      const eff = best ? best.eff : (n.requiresTool ? 0 : 0.4);
      if (eff > 0) {
        const kgPerHr = (CONFIG.GATHER?.BASE_KG_PER_HOUR?.[cat] || 10) * gatherMult * eff;
        grp.estMinutes += Math.max(5, Math.ceil(((rem / Math.max(0.1, kgPerHr)) * 60) / 5) * 5);
      }
    } else {
      let ySum = 0;
      for (const v of Object.values(n.yields || {})) ySum += Number(v) || 0;
      grp.totalKg = Number((grp.totalKg + ySum).toFixed(2));
      grp.estMinutes += (n.baseMinutes || 0.5);
    }
  }
  const lootDropsInRect = (world.lootDrops || []).filter(d =>
    d.entries?.some(e => e && e.amount > 0) &&
    d.x >= rect.minX && d.x <= rect.maxX && d.y >= rect.minY && d.y <= rect.maxY
  );
  if (lootDropsInRect.length > 0) {
    let totalKg = 0, itemCount = 0;
    for (const d of lootDropsInRect) {
      for (const e of (d.entries || [])) {
        if (!e || e.amount <= 0) continue;
        itemCount++;
        totalKg += e.amount * (CATALOG[e.id]?.weight ?? 1);
      }
    }
    groupMap.set('loot_ground', {
      key: 'loot_ground',
      name: `Выпавшие предметы (${itemCount})`,
      iconKey: 'crate',
      isTimed: false,
      isLoot: true,
      nodes: lootDropsInRect,
      count: lootDropsInRect.length,
      totalKg: Number(totalKg.toFixed(2)),
      estMinutes: Number((lootDropsInRect.length * 0.5).toFixed(1)),
      canGather: true,
      missingTool: '',
    });
  }
  const resourceGroups = [...groupMap.values()].sort((a, b) => (a.isTimed ? 1 : 0) - (b.isTimed ? 1 : 0) || b.count - a.count);

  // 2. Ростки из инвентаря + свободные места для посадки
  const sproutsInInv = getInventorySprouts(inv).map(sp => {
    const grid = computeDensePlantGrid(rect, sp.speciesKey, { world, structures, time, ambientTemp });
    return {
      ...sp,
      freeSpots: grid.spots.length,
      plantableCount: Math.min(sp.count, grid.spots.length),
      rejectedTempCount: grid.rejectedTempCount,
    };
  });

  // 3. Неудобренные посаженные ростки/посевы (для Компоста)
  const fertilizablePlants = nodes.filter(n => n.kind === 'bush' && n.isPlanted && !n.fertilized);
  const compostKgInInv = Number(inv.getTotalAmount('compost', true).toFixed(2));
  const maxFertilizeCount = Math.min(fertilizablePlants.length, Math.floor((compostKgInInv + 0.0001) / COMPOST_KG_PER_PLANT));

  // 4. Созревший урожай (кусты и культуры, готовые к сбору)
  const harvestablePlants = nodes.filter(n => n.kind === 'bush' && !n.harvested && (!n.isPlanted || n.stage === 'adult'));

  // 5. Все растения, которые можно срезать/выкопать
  const cuttablePlants = nodes.filter(n => n.kind === 'bush');

  return {
    rect,
    resourceGroups,
    sproutsInInv,
    fertilizablePlants,
    compostKgInInv,
    maxFertilizeCount,
    harvestablePlants,
    cuttablePlants,
  };
}

export function planAreaGather(selectedKeys, analysis, player) {
  const keySet = new Set(selectedKeys);
  const rawTargets = [];
  for (const g of analysis.resourceGroups) {
    if (!keySet.has(g.key) || !g.canGather) continue;
    for (const n of g.nodes) rawTargets.push({ nodeId: n.id, x: n.x, y: n.y, isTimed: g.isTimed, isLoot: Boolean(g.isLoot), node: n });
  }
  if (!rawTargets.length) return null;

  const inv = player.inventory;
  const gatherMult = player.getImplantBonuses ? player.getImplantBonuses().gatherMult : 1.0;
  const ordered = orderTargetsNearest(rawTargets, player.x, player.y);

  let cx = player.x, cy = player.y, totalMin = 0;
  const steps = ordered.map(t => {
    const walkMin = estimateWalkMinutes(cx, cy, t.x, t.y, player);
    let actMin = t.node?.baseMinutes || 0.5;
    if (t.isTimed) {
      const cat = t.node.gatherCategory || 'stone';
      const best = inv.findBestToolFor(cat);
      const eff = best ? best.eff : (t.node.requiresTool ? 0 : 0.4);
      const kgPerHr = (CONFIG.GATHER?.BASE_KG_PER_HOUR?.[cat] || 10) * gatherMult * Math.max(0.1, eff);
      actMin = Math.max(5, Math.ceil((((t.node.remainingKg || 1) / kgPerHr) * 60) / 5) * 5);
    }
    totalMin += walkMin + actMin;
    cx = t.x; cy = t.y;
    return { ...t, durationMin: Number((walkMin + actMin).toFixed(2)), endMin: Number(totalMin.toFixed(2)) };
  });

  return { steps, totalMinutes: Number(Math.max(1, totalMin).toFixed(1)) };
}

export function planAreaPlant(rect, sproutEntry, ctx) {
  const { player } = ctx;
  const grid = computeDensePlantGrid(rect, sproutEntry.speciesKey, ctx);
  const avail = Math.min(Math.floor(player.inventory.getTotalAmount(sproutEntry.itemId, true)), grid.spots.length);
  if (avail <= 0) return null;

  const ordered = orderTargetsNearest(grid.spots.slice(0, avail), player.x, player.y);
  let cx = player.x, cy = player.y, totalMin = 0;
  const steps = ordered.map(pt => {
    const walkMin = estimateWalkMinutes(cx, cy, pt.x, pt.y, player);
    const actMin = 1.0;
    totalMin += walkMin + actMin;
    cx = pt.x; cy = pt.y;
    return { x: pt.x, y: pt.y, durationMin: Number((walkMin + actMin).toFixed(2)), endMin: Number(totalMin.toFixed(2)) };
  });

  return { sproutEntry, steps, totalMinutes: Number(Math.max(1, totalMin).toFixed(1)) };
}

export function planAreaFertilize(plants, player) {
  const compostKg = player.inventory.getTotalAmount('compost', true);
  const maxCount = Math.min(plants.length, Math.floor((compostKg + 0.0001) / COMPOST_KG_PER_PLANT));
  if (maxCount <= 0) return null;

  const ordered = orderTargetsNearest(plants.map(n => ({ nodeId: n.id, x: n.x, y: n.y })), player.x, player.y).slice(0, maxCount);
  let cx = player.x, cy = player.y, totalMin = 0;
  const steps = ordered.map(t => {
    const walkMin = estimateWalkMinutes(cx, cy, t.x, t.y, player);
    const actMin = 0.8;
    totalMin += walkMin + actMin;
    cx = t.x; cy = t.y;
    return { ...t, durationMin: Number((walkMin + actMin).toFixed(2)), endMin: Number(totalMin.toFixed(2)) };
  });

  return { steps, compostNeededKg: Number((steps.length * COMPOST_KG_PER_PLANT).toFixed(2)), totalMinutes: Number(Math.max(1, totalMin).toFixed(1)) };
}

export function planAreaHarvest(plants, player) {
  if (!plants.length) return null;
  const knife = player.inventory.findBestToolFor('harvest');
  const fast = Boolean(knife && knife.eff >= 1.0);
  const ordered = orderTargetsNearest(plants.map(n => ({ nodeId: n.id, x: n.x, y: n.y, baseMin: n.harvestBaseMinutes || 5 })), player.x, player.y);

  let cx = player.x, cy = player.y, totalMin = 0;
  const steps = ordered.map(t => {
    const walkMin = estimateWalkMinutes(cx, cy, t.x, t.y, player);
    const actMin = fast ? 2.5 : t.baseMin;
    totalMin += walkMin + actMin;
    cx = t.x; cy = t.y;
    return { ...t, durationMin: Number((walkMin + actMin).toFixed(2)), endMin: Number(totalMin.toFixed(2)) };
  });

  return { steps, totalMinutes: Number(Math.max(1, totalMin).toFixed(1)) };
}

export function planAreaCut(plants, player) {
  if (!plants.length) return null;
  const ordered = orderTargetsNearest(
    plants.map(n => ({ nodeId: n.id, x: n.x, y: n.y, actMin: (n.isPlanted && n.stage === 'sprout') ? 3 : (n.chopBaseMinutes || 12) })),
    player.x, player.y,
  );

  let cx = player.x, cy = player.y, totalMin = 0;
  const steps = ordered.map(t => {
    const walkMin = estimateWalkMinutes(cx, cy, t.x, t.y, player);
    totalMin += walkMin + t.actMin;
    cx = t.x; cy = t.y;
    return { ...t, durationMin: Number((walkMin + t.actMin).toFixed(2)), endMin: Number(totalMin.toFixed(2)) };
  });

  return { steps, totalMinutes: Number(Math.max(1, totalMin).toFixed(1)) };
}