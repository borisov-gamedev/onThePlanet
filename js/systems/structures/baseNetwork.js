import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../../data/structures.js';
import { isDomeKind } from './dome.js';

export const baseNetworkMethods = {
  getBaseLinkDistance(a, b) {
    const centerDist = Math.hypot(a.x - b.x, a.y - b.y);
    const domePad = (isDomeKind(a.kind) ? (a.radius || 0) : 0) + (isDomeKind(b.kind) ? (b.radius || 0) : 0);
    return Math.max(0, centerDist - domePad);
  },

  getBaseStructures(rootStOrId, maxLinkDistM = CONFIG.BASE?.LINK_DISTANCE_M ?? 15) {
    const root = typeof rootStOrId === 'string' ? this.findById(rootStOrId) : rootStOrId;
    if (!root || !root.built) return [];

    const built = this.structures.filter(s => s.built);
    const visited = new Set([root.id]);
    const result = [root];
    const queue = [root];

    // Построенные герметичные тоннели связывают купола в единую базу
    const tunnelAdj = new Map();
    for (const t of (this.tunnels || [])) {
      if (!t.built) continue;
      if (!tunnelAdj.has(t.fromDomeId)) tunnelAdj.set(t.fromDomeId, []);
      if (!tunnelAdj.has(t.toDomeId)) tunnelAdj.set(t.toDomeId, []);
      tunnelAdj.get(t.fromDomeId).push(t.toDomeId);
      tunnelAdj.get(t.toDomeId).push(t.fromDomeId);
    }

    while (queue.length > 0) {
      const cur = queue.shift();
      for (const other of built) {
        if (visited.has(other.id)) continue;
        const linkedByTunnel = tunnelAdj.get(cur.id)?.includes(other.id);
        if (linkedByTunnel || this.getBaseLinkDistance(cur, other) <= maxLinkDistM) {
          visited.add(other.id);
          result.push(other);
          queue.push(other);
        }
      }
    }
    return result;
  },

  findBaseRootNear(x, y, maxDistM = CONFIG.BASE?.LINK_DISTANCE_M ?? 15) {
    const built = this.structures.filter(s => s.built);
    let bestShelter = null, bestShelterDist = Infinity;
    let bestAny = null, bestAnyDist = Infinity;
    for (const s of built) {
      const rawD = Math.hypot(s.x - x, s.y - y);
      const d = isDomeKind(s.kind) ? Math.max(0, rawD - (s.radius || 0)) : rawD;
      if (d > maxDistM) continue;
      const def = STRUCTURE_DEFS[s.kind];
      if (def?.isShelter || def?.isSpawnPoint) {
        if (d < bestShelterDist) { bestShelterDist = d; bestShelter = s; }
      }
      if (d < bestAnyDist) { bestAnyDist = d; bestAny = s; }
    }
    return bestShelter || bestAny;
  },

  isBaseFoodStorage(st) {
    if (!st?.built || !st.slots) return false;
    const def = STRUCTURE_DEFS[st.kind];
    return Boolean(def?.storageSlots && !def?.isVehicle);
  },

  isBaseWaterTank(st) {
    if (!st?.built) return false;
    if (st.kind === 'wooden_barrel' || st.kind === 'metal_cistern') return true;
    if (isDomeKind(st.kind) && st.hasRoofFunnel) return true;
    if (st.kind === 'water_purifier' && st.waterType === 'clean') return true;
    return false;
  },

  getBaseEdibleSummary(rootStOrId, inventory = null, maxLinkDistM = CONFIG.BASE?.LINK_DISTANCE_M ?? 15) {
    const baseStructures = this.getBaseStructures(rootStOrId, maxLinkDistM);
    const invSummary = inventory ? inventory.getEdibleSummary() : { safeKcal: 0, totalKcal: 0, safeMl: 0, totalMl: 0 };

    let baseSafeKcal = 0, baseTotalKcal = 0, baseSafeMl = 0, baseTotalMl = 0;
    let storageCount = 0, tankCount = 0;

    const scanSlotObj = (obj) => {
      if (!obj) return;
      const def = CATALOG[obj.id];
      if (!def) return;
      if (def.isFreezeCapsule && obj.capsuleSlots) {
        for (const sub of Object.values(obj.capsuleSlots)) scanSlotObj(sub);
        return;
      }
      if (def.isDish || def.isCanned) {
        if (def.isCanned && obj.lidBurst) return;
        const k = obj.dishKcal ?? def.defaultKcal ?? (def.isCanned ? 1150 : 1200);
        const ml = obj.dishMl ?? def.defaultMl ?? (def.isCanned ? 200 : 300);
        baseTotalKcal += k; baseSafeKcal += k;
        baseTotalMl += ml; baseSafeMl += ml;
        return;
      }
      if (def.eat?.kcalPerKg) {
        const k = obj.amount * def.eat.kcalPerKg;
        baseTotalKcal += k;
        if (!def.eat.toxPerKg) baseSafeKcal += k;
      }
      if (def.eat?.mlPerKg) {
        const ml = obj.amount * def.eat.mlPerKg;
        baseTotalMl += ml;
        if (!def.eat.toxPerKg) baseSafeMl += ml;
      }
      if (def.isLiquidContainer && !def.isSlimeContainer && (obj.waterLiters || 0) > 0.005) {
        if (obj.waterType === 'clean' || obj.waterType === 'dirty') {
          const ml = obj.waterLiters * 1000;
          baseTotalMl += ml;
          if (obj.waterType === 'clean') baseSafeMl += ml;
        }
      }
    };

    for (const st of baseStructures) {
      if (this.isBaseFoodStorage(st)) {
        storageCount++;
        for (const obj of Object.values(st.slots || {})) scanSlotObj(obj);
      }
      if (this.isBaseWaterTank(st)) {
        tankCount++;
        if ((st.waterLiters || 0) > 0.005 && (st.waterType === 'clean' || st.waterType === 'dirty')) {
          const ml = st.waterLiters * 1000;
          baseTotalMl += ml;
          if (st.waterType === 'clean') baseSafeMl += ml;
        }
      }
    }

    baseSafeKcal = Math.round(baseSafeKcal);
    baseTotalKcal = Math.round(baseTotalKcal);
    baseSafeMl = Math.round(baseSafeMl);
    baseTotalMl = Math.round(baseTotalMl);

    return {
      baseStructures,
      structureCount: baseStructures.length,
      storageCount,
      tankCount,
      invSafeKcal: invSummary.safeKcal,
      invTotalKcal: invSummary.totalKcal,
      invSafeMl: invSummary.safeMl,
      invTotalMl: invSummary.totalMl,
      baseSafeKcal,
      baseTotalKcal,
      baseSafeMl,
      baseTotalMl,
      safeKcal: invSummary.safeKcal + baseSafeKcal,
      totalKcal: invSummary.totalKcal + baseTotalKcal,
      safeMl: invSummary.safeMl + baseSafeMl,
      totalMl: invSummary.totalMl + baseTotalMl,
    };
  },

  autoConsumeBaseForWait(player, rootStOrId, maxLinkDistM = CONFIG.BASE?.LINK_DISTANCE_M ?? 15) {
    const P = CONFIG.PLAYER;
    const inv = player?.inventory;
    if (!player || !inv) return { eatenKcal: 0, drunkMl: 0 };

    const baseStructures = this.getBaseStructures(rootStOrId, maxLinkDistM);
    const slotRefs = [];
    const tanks = [];

    const pushSlotRef = (container, key, priority, isInv) => {
      const obj = container[key];
      if (!obj || obj.amount <= 0.0001) return;
      const def = CATALOG[obj.id];
      if (!def) return;
      if (def.isFreezeCapsule && obj.capsuleSlots) {
        const capActive = obj.active !== false && (obj.chargeEu ?? 0) > 0.01 && (obj.coolantCharge ?? 0) > 0.01;
        const capPrio = capActive ? (isInv ? 3 : 4) : (isInv ? 0 : 1);
        for (const ck of Object.keys(obj.capsuleSlots)) {
          if (obj.capsuleSlots[ck]) {
            slotRefs.push({ container: obj.capsuleSlots, key: ck, priority: capPrio, isInv });
          }
        }
        return;
      }
      slotRefs.push({ container, key, priority, isInv });
    };

    // 1. Инвентарь игрока (сетка, пояс и Замораживающие капсулы)
    for (const sid of Object.keys(inv.slots)) {
      if (sid.startsWith('grid-') || sid.startsWith('belt-') || sid.startsWith('mod-freeze-')) {
        pushSlotRef(inv.slots, sid, 0, true);
      }
    }

    // 2. Все хранилища и резервуары воды связной базы (BFS ≤ 15 м)
    for (const st of baseStructures) {
      if (this.isBaseFoodStorage(st)) {
        const tier = this.getActiveStorageTier(st);
        const prio = tier === 'none' ? 1 : tier === 'cold' ? 2 : 3;
        for (const sk of Object.keys(st.slots || {})) {
          pushSlotRef(st.slots, sk, prio, false);
        }
      }
      if (this.isBaseWaterTank(st)) {
        tanks.push(st);
      }
    }

    let eatenKcal = 0, drunkMl = 0;

    // --- Авто-питание (калории) ---
    let needKcal = P.MAX_HUNGER - player.hunger;
    if (needKcal > 15) {
      const foodRefs = slotRefs.filter(r => {
        const o = r.container[r.key];
        return o && o.amount > 0.0005 && CATALOG[o.id]?.eat?.kcalPerKg;
      });
      // Сначала безопасная еда (сначала незамороженная / ближе к порче), затем — токсичная с наименьшим toxPerKg
      foodRefs.sort((a, b) => {
        const oa = a.container[a.key], ob = b.container[b.key];
        const da = CATALOG[oa.id], db = CATALOG[ob.id];
        const toxA = da.eat.toxPerKg || 0, toxB = db.eat.toxPerKg || 0;
        if ((toxA > 0) !== (toxB > 0)) return toxA > 0 ? 1 : -1;
        if (toxA > 0 && toxB > 0 && toxA !== toxB) return toxA - toxB;
        if (a.priority !== b.priority) return a.priority - b.priority;
        return (ob.spoilPct || 0) - (oa.spoilPct || 0);
      });

      for (const ref of foodRefs) {
        if (needKcal <= 5) break;
        const obj = ref.container[ref.key], def = obj && CATALOG[obj.id];
        if (!obj || !def?.eat?.kcalPerKg) continue;
        if (def.isDish || def.isCanned) {
          if (def.isCanned && obj.lidBurst) continue;
          const k = obj.dishKcal ?? def.defaultKcal ?? (def.isCanned ? 1150 : 1200);
          const ml = obj.dishMl ?? def.defaultMl ?? (def.isCanned ? 200 : 300);
          player.hunger = Math.min(P.MAX_HUNGER, player.hunger + k);
          player.thirst = Math.min(P.MAX_THIRST, player.thirst + ml);
          eatenKcal += k; drunkMl += ml;
          needKcal = P.MAX_HUNGER - player.hunger;
          delete ref.container[ref.key];
          continue;
        }
        const takeKg = Number(Math.min(obj.amount, needKcal / def.eat.kcalPerKg).toFixed(4));
        if (takeKg <= 0.0005) continue;
        const gainKcal = takeKg * def.eat.kcalPerKg;
        player.hunger = Math.min(P.MAX_HUNGER, player.hunger + gainKcal);
        if (def.eat.mlPerKg) player.thirst = Math.min(P.MAX_THIRST, player.thirst + takeKg * def.eat.mlPerKg);
        if (def.eat.toxPerKg) player.toxicity += takeKg * def.eat.toxPerKg;
        eatenKcal += gainKcal;
        needKcal = P.MAX_HUNGER - player.hunger;
        if (Math.abs(takeKg - obj.amount) < 0.0005) delete ref.container[ref.key];
        else obj.amount = Number((obj.amount - takeKg).toFixed(4));
      }
    }

    // --- Авто-питьё (вода) ---
    let needMl = P.MAX_THIRST - player.thirst;
    if (needMl > 15) {
      const drinkFromTank = (st, expectedType) => {
        if (needMl <= 5 || st.waterType !== expectedType || (st.waterLiters || 0) <= 0.005) return;
        const takeL = Number(Math.min(st.waterLiters, needMl / 1000).toFixed(4));
        if (takeL <= 0.001) return;
        st.waterLiters = Number(Math.max(0, st.waterLiters - takeL).toFixed(3));
        if (st.waterLiters <= 0.005) { st.waterLiters = 0; st.waterType = 'none'; }
        const gainMl = takeL * 1000;
        player.thirst = Math.min(P.MAX_THIRST, player.thirst + gainMl);
        if (expectedType === 'dirty') player.toxicity += takeL * CONFIG.WATER.DIRTY_TOX_PER_L;
        drunkMl += gainMl;
        needMl = P.MAX_THIRST - player.thirst;
      };

      const drinkFromContainers = (expectedType, fromBaseFirst) => {
        const list = slotRefs.filter(r => {
          const o = r.container[r.key], d = o && CATALOG[o.id];
          return d?.isLiquidContainer && !d.isSlimeContainer && o.waterType === expectedType && (o.waterLiters || 0) > 0.005;
        });
        list.sort((a, b) => (fromBaseFirst ? (a.isInv ? 1 : 0) - (b.isInv ? 1 : 0) : (a.isInv ? 0 : 1) - (b.isInv ? 0 : 1)));
        for (const ref of list) {
          if (needMl <= 5) break;
          const obj = ref.container[ref.key];
          if (!obj || (obj.waterLiters || 0) <= 0.005) continue;
          const takeL = Number(Math.min(obj.waterLiters, needMl / 1000).toFixed(4));
          if (takeL <= 0.001) continue;
          obj.waterLiters = Number(Math.max(0, obj.waterLiters - takeL).toFixed(3));
          if (obj.waterLiters <= 0.005) { obj.waterLiters = 0; obj.waterType = 'none'; }
          const gainMl = takeL * 1000;
          player.thirst = Math.min(P.MAX_THIRST, player.thirst + gainMl);
          if (expectedType === 'dirty') player.toxicity += takeL * CONFIG.WATER.DIRTY_TOX_PER_L;
          drunkMl += gainMl;
          needMl = P.MAX_THIRST - player.thirst;
        }
      };

      // 1. Чистая вода из резервуаров базы (цистерны, бочки, баки куполов, очистители)
      for (const t of tanks) drinkFromTank(t, 'clean');
      // 2. Чистая вода из фляг/кастрюль (сначала в хранилищах базы, затем в инвентаре)
      if (needMl > 5) drinkFromContainers('clean', true);
      // 3. Сочные безопасные плоды (водяника, кактус) из инвентаря и хранилищ базы
      if (needMl > 5) {
        const berryRefs = slotRefs.filter(r => {
          const o = r.container[r.key], d = o && CATALOG[o.id];
          return o && o.amount > 0.0005 && d?.eat?.mlPerKg && !d.eat.toxPerKg && !d.isDish && !d.isCanned;
        });
        berryRefs.sort((a, b) => {
          if (a.priority !== b.priority) return a.priority - b.priority;
          return (b.container[b.key]?.spoilPct || 0) - (a.container[a.key]?.spoilPct || 0);
        });
        for (const ref of berryRefs) {
          if (needMl <= 5) break;
          const obj = ref.container[ref.key], def = obj && CATALOG[obj.id];
          if (!obj || !def?.eat?.mlPerKg) continue;
          const takeKg = Number(Math.min(obj.amount, needMl / def.eat.mlPerKg).toFixed(4));
          if (takeKg <= 0.0005) continue;
          const gainMl = takeKg * def.eat.mlPerKg;
          player.thirst = Math.min(P.MAX_THIRST, player.thirst + gainMl);
          if (def.eat.kcalPerKg) player.hunger = Math.min(P.MAX_HUNGER, player.hunger + takeKg * def.eat.kcalPerKg);
          drunkMl += gainMl;
          needMl = P.MAX_THIRST - player.thirst;
          if (Math.abs(takeKg - obj.amount) < 0.0005) delete ref.container[ref.key];
          else obj.amount = Number((obj.amount - takeKg).toFixed(4));
        }
      }
      // 4. Грязная вода (только если чистой воды и сочных плодов не осталось)
      if (needMl > 5) for (const t of tanks) drinkFromTank(t, 'dirty');
      if (needMl > 5) drinkFromContainers('dirty', true);
    }

    return { eatenKcal, drunkMl };
  },

  getRespawnPoints(world = null, time = null) {
    return this.structures.filter(s => s.built && STRUCTURE_DEFS[s.kind]?.isSpawnPoint).map(s => {
      const def = STRUCTURE_DEFS[s.kind];
      const smp = world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, time?.hourOfDay ?? 12) : { biome: { name: s.biomeName }, tempOffset: 0, isExtreme: false, dustLevel: 0, toxLevel: 0, acidLevel: 0, radLevel: 0 };
      const ambT = time ? time.getAmbientTemp(smp.tempOffset || 0, smp.isExtreme) : 20 + (smp.tempOffset || 0);
      const extT = ambT < -10 || ambT > 38, badAir = (smp.dustLevel || 0) >= 2 || (smp.toxLevel || 0) >= 2 || (smp.acidLevel || 0) >= 2, hiRad = (smp.radLevel || 0) >= 3;
      let canSpawn = true, status = '';

      if (s.kind === 'tent') {
        if (extT || badAir || hiRad) { canSpawn = false; status = `Опасная среда (${ambT.toFixed(0)}°C) — палатка не защищает!`; }
        else status = `Комфортная точка (${ambT.toFixed(0)}°C) • ${Math.round(s.x)} м, ${Math.round(s.y)} м`;
      } else if (isDomeKind(s.kind)) {
        const g = s.gridStats, batEu = g?.batStored || 0, dem = Math.max(1, g?.demand || 2);
        const euH = g?.gen >= dem ? '∞ (генерация)' : `~${Math.round(batEu / (dem * 90))} ч АКБ`;
        if ((extT || badAir) && !(s.powered || batEu > 50)) { canSpawn = false; status = 'Нет питания EU в опасном биоме!'; }
        else if (badAir && (!s.hasVentilation || (s.filterIntegrity || 0) <= 0)) { canSpawn = false; status = 'Нет вентиляции или фильтра!'; }
        else status = `Купол R=${s.radius.toFixed(1)} м • Автономность EU: ${euH}${s.hasVentilation ? ` • Фильтр: ${Math.round(s.filterIntegrity)}%` : ''}`;
      } else if (s.kind === 'survival_pod') {
        const eu = Math.round(s.podEnergyEu || 0), cool = Number((s.coolantKg || 0).toFixed(1)), flt = Math.round(s.filterIntegrity || 0);
        if ((extT || badAir || hiRad) && !s.powered && eu < 50) { canSpawn = false; status = 'Разряжена батарея Капсулы (<50 EU)!'; }
        else if (extT && cool < 0.2) { canSpawn = false; status = 'Закончился Хладагент Капсулы!'; }
        else if (badAir && flt <= 0) { canSpawn = false; status = 'Исчерпан фильтр Капсулы!'; }
        else status = `EU: ${eu}/3000 • Хладагент: ${cool}/10 кг • Фильтр: ${flt}%`;
      }
      return { id: s.id, name: def?.name || s.name, biome: smp.biome?.name || s.biomeName, status, x: s.x, y: (isDomeKind(s.kind) || s.kind === 'survival_pod') ? s.y : s.y + s.radius + 0.6, canSpawn };
    });
  },

  computeBaseOverview(rootStOrId, ctx = {}) {
    const baseStructs = this.getBaseStructures(rootStOrId);
    const { world = null, time = null, powerGrid = null, ambientTemp = 20 } = ctx;
    const E = CONFIG.ENERGY || {};
    const domes = [], domeIds = new Set();
    const euGen = {}, euCons = {};
    const resProd = {}, resCons = {};
    const addMap = (m, k, v) => { if (Math.abs(v) > 0.001) m[k] = Number(((m[k] || 0) + v).toFixed(2)); };

    let totalGen = 0, totalCons = 0, batStored = 0, batCap = 0, computeHz = 0;

    for (const s of baseStructs) {
      if (!s.built) continue;
      if (isDomeKind(s.kind)) {
        domeIds.add(s.id);
        const smp = world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, time?.hourOfDay ?? 12) : { tempOffset: 0, isExtreme: false };
        const outT = time ? time.getAmbientTemp(smp.tempOffset || 0, smp.isExtreme) : ambientTemp;
        const dDem = powerGrid?.getDomeDemandEu ? powerGrid.getDomeDemandEu(s, outT) : 0;
        addMap(euCons, s.kind === 'composite_dome' ? 'Композит. купола' : 'Купола (климат/свет/шлюзы)', dDem);
        totalCons += dDem;
        if ((s.roofSolarEu || 0) > 0) { addMap(euGen, 'Крыши куполов (солн.)', s.roofSolarEu); totalGen += s.roofSolarEu; }
        const doors = s.doors || (s.entrances || [Math.PI / 2]).map(a => ({ angle: a, open: false, airlockBuilt: false }));
        domes.push({
          id: s.id, name: s.name, kind: s.kind, x: s.x, y: s.y, radius: s.radius,
          interiorTemp: Number((s.interiorTemp ?? s.targetTemp ?? 21).toFixed(1)),
          targetTemp: s.targetTemp ?? 21, outsideTemp: Number(outT.toFixed(1)),
          powered: Boolean(s.powered), climateOn: Boolean(s.climateOn), lightOn: Boolean(s.lightOn),
          leakActive: Boolean(s.airLeakActive), openDoors: doors.filter(d => d.open || d.airlockOuterOpen).length,
          airlockCount: doors.filter(d => d.airlockBuilt).length,
          hasVent: Boolean(s.hasVentilation), filterPct: Math.round(s.filterIntegrity || 0),
          dust: s.interiorDust || 0, tox: s.interiorTox || 0, acid: s.interiorAcid || 0, rad: s.interiorRad || 0,
          demandEu: dDem, doors,
        });
        if (s.powered && s.hasVentilation && s.ventOn && (s.filterIntegrity || 0) > 0) addMap(resCons, 'Фильтр вентиляции (% / ч)', 0.45);
        continue;
      }

      if (s.kind === 'battery') { batStored += s.energyEu || 0; batCap += E.BATTERY_CAPACITY_EU || 10000; }
      else if (s.kind === 'solar_panel' || s.kind === 'super_solar') { const v = s.currentOutputEu || 0; addMap(euGen, 'Солнечные панели', v); totalGen += v; }
      else if (s.kind === 'wind_turbine') { const v = s.currentOutputEu || 0; addMap(euGen, 'Ветряки', v); totalGen += v; }
      else if (s.kind === 'coal_generator' && s.running) {
        const v = E.COAL_GEN_OUTPUT_EU || 45; addMap(euGen, 'Топлив. генераторы', v); totalGen += v;
        const fid = s.slots?.fuel?.id || 'coal';
        const rHr = fid === 'coal' ? (E.COAL_GEN_COAL_KG_HR || 1.2) : fid === 'fuel' ? (E.COAL_GEN_FUEL_KG_HR || 0.65) : (E.COAL_GEN_WOOD_KG_HR || 2.5);
        addMap(resCons, `${CATALOG[fid]?.name || fid} (кг/ч)`, rHr);
      } else if (s.kind === 'crystal_generator' && s.running) { addMap(euGen, 'Кристал. генераторы', 180); totalGen += 180; addMap(resCons, 'Энерго-кристалл (шт/ч)', 1 / 12); }
      else if (s.kind === 'magma_generator' && s.running) { addMap(euGen, 'Магмо-генераторы', 650); totalGen += 650; addMap(resCons, 'Магма-кристалл (шт/ч)', 1 / 24); }
      else if (s.kind === 'nuclear_plant') {
        if (s.enabled !== false && (s.uraniumOreKg || 0) > 0.01 && (s.enrichedUraniumKg || 0) < 29.99) {
          addMap(resCons, 'Урановая руда (кг/ч)', E.NUCLEAR_ORE_KG_HR || 2.0);
          addMap(resProd, 'Активный уран (кг/ч)', (E.NUCLEAR_ORE_KG_HR || 2.0) * (E.NUCLEAR_ENRICH_RATIO || 0.25));
        }
        if (s.running) {
          const v = E.NUCLEAR_OUTPUT_EU || 450; addMap(euGen, 'Атомные станции', v); totalGen += v;
          addMap(resCons, 'Активный уран (кг/ч)', E.NUCLEAR_URANIUM_KG_HR || 0.15);
          addMap(resCons, 'Чистая вода АЭС (л/ч)', E.NUCLEAR_WATER_L_HR || 1.5);
        }
      } else if (s.kind === 'auto_drill' || s.kind === 'deep_drill') {
        const isD = s.kind === 'deep_drill';
        if (s.working) { const v = isD ? 90 : (E.DRILL_CONSUME_EU || 25); addMap(euCons, isD ? 'Глубинные буры' : 'Авто-буры', v); totalCons += v; addMap(resProd, isD ? 'Руды/сырьё (глубин., кг/ч)' : 'Руды/камень (бур, кг/ч)', isD ? 12.0 : 3.0); }
      } else if (s.kind === 'offshore_pump' && s.enabled !== false) { const v = s.currentDemandEu || E.OFFSHORE_PUMP_EU || 8; addMap(euCons, 'Водонасосы', v); totalCons += v; if (s.powered) addMap(resProd, 'Вода сырая (л/ч)', 15.0); }
      else if (s.kind === 'water_purifier' && s.enabled !== false && (s.inputWaterLiters || 0) > 0.01) { const v = E.WATER_PURIFIER_EU || 15; addMap(euCons, 'Очистители воды', v); totalCons += v; if (s.powered) addMap(resProd, 'Чистая вода (л/ч)', 8.0); }
      else if (s.kind === 'pumpjack' && s.enabled !== false) { const v = E.PUMPJACK_EU || 20; addMap(euCons, 'Нефтенасосы', v); totalCons += v; if (s.powered) addMap(resProd, 'Нефть (л/ч)', 6.0); }
      else if (s.kind === 'oil_refinery' && s.enabled !== false && (s.oilLiters || 0) > 0.02) { const v = E.OIL_REFINERY_EU || 30; addMap(euCons, 'Нефтепереработка', v); totalCons += v; if (s.powered) { addMap(resCons, 'Нефть (л/ч)', 8.0); addMap(resCons, 'Чистая вода НПЗ (л/ч)', 4.0); addMap(resProd, 'Топливо (кг/ч)', 6.0); addMap(resProd, 'Полимеры (кг/ч)', 2.8); } }
      else if (s.kind === 'compost_bin' && s.slots?.spoiled?.amount > 0.01 && s.slots?.leaves?.amount > 0.01) { addMap(resCons, 'Испортилось еды (кг/ч)', 0.5); addMap(resCons, 'Листья (кг/ч)', 0.25); addMap(resProd, 'Компост (кг/ч)', 0.6); }
      else if (s.kind === 'bio_extractor' && s.working) { addMap(euCons, 'Био-экстракторы', 20); totalCons += 20; addMap(resProd, 'Биоматериал (шт/ч)', 0.45); }
      else if (s.kind === 'research_computer') {
        addMap(euCons, 'Исслед. монитор', 5); totalCons += 5;
      } else if (s.kind === 'server_rack') {
        const m = s.computeMetrics || this.getComputeNodeMetrics(s, ambientTemp);
        addMap(euCons, 'Серверные стойки', m.demandEu || 0); totalCons += m.demandEu || 0;
        if (s.powered) computeHz += m.effectiveHz || 0;
        if (m.activeCooling === 'water') addMap(resCons, 'Вода охл. серверов (л/ч)', Number(((m.heatW / 100) * 0.45).toFixed(2)));
        if (m.activeCooling === 'cryo') addMap(resCons, 'Хладагент серверов (кг/ч)', Number(((m.heatW / 400) * 0.18).toFixed(2)));
      } else {
        const fixed = { electric_lamp: s.lampOn ? (E.LAMP_CONSUME_EU || 2) : 0, uv_lamp: s.lampOn ? (E.UV_LAMP_CONSUME_EU || 10) : 0, fridge: s.enabled !== false ? (E.FRIDGE_CONSUME_EU || 6) : 0, freezer: s.enabled !== false ? 12 : 0, cryo_vault: s.enabled !== false ? 12 : 0, env_vault: s.enabled !== false ? 16 : 0, decon_station: 18, decon_room: E.DECON_ROOM_EU || 25, oxygen_station: s.enabled !== false ? 18 : 0, cryo_pod: s.cryoActive ? 20 : 2, processor_station: s.enabled !== false ? 25 : 0, super_processor: s.enabled !== false ? 60 : 0, molecular_assembler: s.enabled !== false ? 80 : 0, ai_core: 60, cargo_drone_pad: s.enabled !== false && s.targetPadId ? 25 : 0, storm_shield: s.enabled !== false ? 45 : 0, weapon_bench: 15, auto_doc: 35, quantum_beacon: s.enabled !== false && (s.beaconChargeEu || 0) < 50000 ? 150 : 0 }[s.kind] || 0;
        if (fixed > 0) { addMap(euCons, s.name, fixed); totalCons += fixed; }
      }
    }

    const tunnels = (this.tunnels || []).filter(t => t.built && domeIds.has(t.fromDomeId) && domeIds.has(t.toDomeId));
    const netEu = Number((totalGen - totalCons).toFixed(1));
    const autonomySec = netEu < -0.05 && batStored > 0 ? Math.round(batStored / (-netEu)) : null;

    return {
      structCount: baseStructs.length, domes, tunnels,
      euGen, euCons, resProd, resCons,
      totalGen: Number(totalGen.toFixed(1)), totalCons: Number(totalCons.toFixed(1)), netEu,
      batStored: Math.round(batStored), batCap: Math.round(batCap), autonomySec, computeHz,
    };
  },
};
