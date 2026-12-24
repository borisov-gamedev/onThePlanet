import { CONFIG, CATALOG, RECIPES } from '../config.js';
import { STRUCTURE_DEFS, BARREL_FUNNEL_UPGRADE, BARREL_FILTER_UPGRADE } from '../data/structures.js';
import { STRUCT_IDS, parseTailNum } from './structures/shared.js';
import {
  DOME_RADIUS_PRESETS, clampDomeRadius, isDomeKind, getDomeAreaStats,
  getDomeTerminalPos, getSocketWorldPos, getWallModuleWorldPos, getDomeUpgradeDef,
  AIRLOCK_UPGRADES, syncDomeDoors, getDomeDoorWorldPos, domeMethods,
} from './structures/dome.js';
import { cookingMethods } from './structures/cooking.js';
import { getWaterTankMaxLiters, getBarrelUpgradeDef, industryMethods } from './structures/industry.js';
import { computeMethods } from './structures/compute.js';
import { baseNetworkMethods } from './structures/baseNetwork.js';

export {
  STRUCTURE_DEFS, BARREL_FUNNEL_UPGRADE,
  DOME_RADIUS_PRESETS, clampDomeRadius, isDomeKind, getDomeAreaStats,
  getDomeTerminalPos, getSocketWorldPos, getWallModuleWorldPos, getDomeUpgradeDef,
  AIRLOCK_UPGRADES, syncDomeDoors, getDomeDoorWorldPos,
  getWaterTankMaxLiters, getBarrelUpgradeDef,
};
export class StructureManager {
  bumpIds() {
    let maxSt = STRUCT_IDS.struct, maxSk = STRUCT_IDS.socket, maxTun = STRUCT_IDS.tunnel;
    for (const s of this.structures) {
      maxSt = Math.max(maxSt, parseTailNum(s.id));
      for (const sk of (s.sockets || [])) maxSk = Math.max(maxSk, parseTailNum(sk.id));
      for (const wm of (s.wallModules || [])) STRUCT_IDS.wallMod = Math.max(STRUCT_IDS.wallMod, parseTailNum(wm.id) + 1);
    }
    for (const t of this.tunnels) maxTun = Math.max(maxTun, parseTailNum(t.id));
    STRUCT_IDS.struct = Math.max(STRUCT_IDS.struct, maxSt + 1);
    STRUCT_IDS.socket = Math.max(STRUCT_IDS.socket, maxSk + 1);
    STRUCT_IDS.tunnel = Math.max(STRUCT_IDS.tunnel, maxTun + 1);
  }

  constructor() {
    this.structures = [];
    this.tunnels = [];
  }

  getStepsFor(st) { return st.customSteps || STRUCTURE_DEFS[st.kind]?.steps || []; }

  getBuildMinutesFor(st) { return st.customBuildMinutes || STRUCTURE_DEFS[st.kind]?.buildMinutes || 10; }

  canPlaceAt(kind, x, y, world = null, radiusOverride = null) {
    const def = STRUCTURE_DEFS[kind];
    if (!def) return false;
    const rad = isDomeKind(kind) ? clampDomeRadius(radiusOverride ?? CONFIG.DOME?.DEFAULT_RADIUS_M ?? def.radius) : (radiusOverride || def.radius);
    /* TIGHT_SPACING_V1 */
    for (const s of this.structures) {
      const sDef = STRUCTURE_DEFS[s.kind], d = Math.hypot(s.x - x, s.y - y);
      if (isDomeKind(kind) && isDomeKind(s.kind)) { if (d < s.radius + rad + 0.16) return false; }
      else if (!isDomeKind(kind) && isDomeKind(s.kind)) { if (!(s.built && d + rad * 0.86 <= s.radius - 0.06) && d < s.radius + rad * 0.86 + 0.05) return false; }
      else if (isDomeKind(kind) && !isDomeKind(s.kind)) { if (Math.abs(d - rad) < s.radius * 0.86 + 0.06) return false; }
      else if ((sDef?.isCanopy && s.built && (kind === 'campfire' || kind === 'sleeping_bag')) || (def.isCanopy && s.built && (s.kind === 'campfire' || s.kind === 'sleeping_bag'))) continue;
      else if (d < (s.radius + rad) * 0.82 + 0.02) return false;
    }
    if (world) {
      if (world.isMountainBarrierAt?.(x, y, Math.max(0.5, rad))) return false;
      /* STRUCT_CLIFF_CHECK_V1 */
      const wChk = world.getWaterInfoAt?.(x, y);
      if (wChk?.inWater || wChk?.inLava) return false;
      const cEl = world.getElevationAt?.(x, y);
      if (cEl && (cEl.level < 0 || cEl.isCliffWall)) return false;
      if (cEl && rad >= 0.65) {
        const edgeR = Math.min(rad * 0.85, 3.6);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const eEl = world.getElevationAt?.(x + Math.cos(a) * edgeR, y + Math.sin(a) * edgeR);
          if (!eEl) continue;
          if (eEl.isCliffWall || eEl.level < 0) return false;
          if (eEl.level !== cEl.level && !eEl.isPass && !eEl.isBlasted && !cEl.isPass && !cEl.isBlasted) return false;
        }
      }
      for (const n of world.getVisibleNodes(x, y, rad + 4, rad + 4)) {
        if (n.kind === 'thick_tree') {
          const d = Math.hypot(n.x - x, n.y - y);
          if (kind === 'campfire') { if (d < (n.trunkRadius || 0.32) + 0.25) return false; }
          else if (d < (n.canopyRadius || 1.0) + rad + 0.1) return false;
        }
      }
      if (def.requiresShore && !this.computeShorePlacement(x, y, world)) return false;
      if (def.requiresOil && !this.findOilPoolAt(x, y, world)) return false;
    }
    return true;
  }

  createBaseStructObject(kind, x, y, world, options = {}, instantBuilt = false) {
    const def = STRUCTURE_DEFS[kind], domeStats = isDomeKind(kind) ? getDomeAreaStats(options.radius ?? CONFIG.DOME?.DEFAULT_RADIUS_M, kind) : null;
    const E = CONFIG.ENERGY;
    const steps = domeStats ? domeStats.steps : (def.steps || []);
    return {
      id: `st_${STRUCT_IDS.struct++}`, kind, name: def.name, x, y, radius: domeStats ? domeStats.radius : def.radius,
      rotationDeg: (def.rotatable || def.requiresShore) ? (Number(options.rotationDeg || 0) % 360) : 0,
      customSteps: domeStats ? domeStats.steps : null, customBuildMinutes: domeStats ? domeStats.buildMinutes : null,
      built: instantBuilt, stepIndex: 0, stepDelivered: 0,
      stepDeliveries: steps.map(s => (instantBuilt ? s.amount : 0)),
      invested: [], slots: kind === 'survival_pod' ? { coolant: { id: 'coolant', amount: 2.0 } } : {},
      _slotsMigrated: true,
      fuelKg: 0, fuelType: 'wood', lit: false, enabled: true, running: false, cookProgressMin: 0, smeltProgressMin: 0,
      waterLiters: 0, waterType: 'none', hasFunnel: false, barrelOpen: false, hasBarrelFilter: false, barrelFilterLitersLeft: 0, sourceWaterType: options.sourceWaterType || 'dirty',
      inputWaterLiters: 0, inputWaterType: 'none', oilLiters: 0, fuelLiters: 0,
      exportToPipe: false, exportToConveyor: false, reagentKg: 0,
      coolantKg: kind === 'survival_pod' ? 2.0 : 0, podEnergyEu: kind === 'survival_pod' ? 1500 : 0,
      entrances: [Math.PI / 2], sockets: [], wallModules: [], roofSolarCount: 0, roofSolarEu: 0,
      bioExoticStock: 0, cryoActive: false, cryoStopReason: '',
      hasRoofFunnel: false, hasVentilation: false, filterIntegrity: kind === 'survival_pod' ? 100 : 0,
      climateOn: false, targetTemp: 21, lightOn: false, ventOn: false,
      energyEu: 0, powered: false, gridStats: null, lampOn: true, chargingActive: false,
      hopper: {}, hopperKg: 0, mineTimerMin: 0, nextMineIntervalMin: (E.DRILL_INTERVAL_MIN_MIN || 12) + Math.random() * 16,
      working: false, stopReason: '', ruleOnlySolar: false, ruleMinBatPct: 0, ruleStopAtKg: 0,
      ruleOffWhenSolarEnough: true, ruleSmartBattery: true,
      wearPct: 0, droneModules: [], crystalHoursLeft: 0, magmaHoursLeft: 0,
      uraniumOreKg: 0, enrichedUraniumKg: 0, reactorTempC: 25,
      targetPadId: null, cargoFlightTimerSec: 0, cargoInFlight: null, autoPauseReason: '',
      bioTargetId: null, bioProgressPct: 0, bioFeedKg: 0, bioFailHours: 0, bioReadyLoot: null,
      cpuType: null, cpuCount: 0, coolingLevel: 'air', hasWaterCooling: false, hasCryoCooling: false,
      computeMetrics: null, activeAutoResearchId: null, autoByteAcc: 0,
      capsuleFluidLiters: 0, capsuleFluidType: 'none',
      beaconChargeEu: 0, beaconReady: false, landingSide: 's', dismantleState: null,
      biomeName: world?.getBiomeAtWorldPos ? world.getBiomeAtWorldPos(x, y).name : 'Поляна',
    };
  }

  placeProjection(kind, x, y, world = null, options = {}) {
    const def = STRUCTURE_DEFS[kind];
    if (!def) return null;
    const rad = isDomeKind(kind) ? clampDomeRadius(options.radius ?? CONFIG.DOME?.DEFAULT_RADIUS_M) : def.radius;
    if (!this.canPlaceAt(kind, x, y, world, rad)) return null;
    const finalOpts = { ...options };
    if (def.requiresShore && world) {
      const shore = this.computeShorePlacement(x, y, world);
      if (shore) { finalOpts.rotationDeg = shore.rotationDeg; finalOpts.sourceWaterType = shore.waterQuality; }
    }
    const st = this.createBaseStructObject(kind, x, y, world, finalOpts, false);
    this.structures.push(st);
    return st;
  }

  placePortableStructure(kind, x, y, world = null) {
    const def = STRUCTURE_DEFS[kind];
    if (!def?.isPortable || !this.canPlaceAt(kind, x, y, world, def.radius)) return null;
    const st = this.createBaseStructObject(kind, x, y, world, {}, true);
    this.structures.push(st);
    return st;
  }

  pickupPortableStructure(stId, inventory) {
    const idx = this.structures.findIndex(s => s.id === stId);
    if (idx === -1) return { ok: false, error: 'Объект не найден.' };
    const st = this.structures[idx], def = STRUCTURE_DEFS[st.kind];
    if (!def?.isPortable || !def.portableItemId) return { ok: false, error: 'Нельзя свернуть.' };
    if (!inventory.addItem(def.portableItemId, 1)) return { ok: false, error: 'В инвентаре нет свободной ячейки!' };
    this.structures.splice(idx, 1);
    return { ok: true, st };
  }

  findById(id) { return this.structures.find(s => s.id === id) || null; }

  /* MACHINE_SLOTS_SYNC_V1 */
  getMachineOutSlotCount(kind) {
    if (kind === 'deep_drill') return 9;
    if (kind === 'auto_drill') return 6;
    if (kind === 'bio_extractor') return 4;
    if (['water_purifier', 'oil_refinery', 'pumpjack', 'hydroponic_box', 'bio_container', 'crystal_chamber'].includes(kind)) return 2;
    return 0;
  }

  putIntoMachineOutput(st, itemId, amount, maxKg = 9999) {
    if (!st || !itemId || amount <= 0.0001) return 0;
    st.slots = st.slots || {};
    const n = this.getMachineOutSlotCount(st.kind) || 6;
    const def = CATALOG[itemId];
    const unitW = def?.weight !== undefined ? def.weight : 1;
    let curKg = 0;
    for (let i = 0; i < n; i++) {
      const o = st.slots[`out_${i}`];
      if (o) curKg += o.amount * (CATALOG[o.id]?.weight ?? 1);
    }
    const freeKg = Math.max(0, maxKg - curKg);
    const disc = def && (def.unit === 'шт' || def.unit === 'м');
    const take = disc
      ? Math.min(Math.floor(amount), Math.floor(freeKg / Math.max(0.01, unitW) + 0.0001))
      : Number(Math.min(amount, freeKg / Math.max(0.01, unitW)).toFixed(3));
    if (take <= (disc ? 0 : 0.0005)) return 0;

    for (let i = 0; i < n; i++) {
      const cur = st.slots[`out_${i}`];
      if (cur && cur.id === itemId) {
        cur.amount = Number((cur.amount + take).toFixed(3));
        this.syncMachineSlots(st);
        return take;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!st.slots[`out_${i}`]) {
        st.slots[`out_${i}`] = { id: itemId, amount: Number(take.toFixed(3)) };
        this.syncMachineSlots(st);
        return take;
      }
    }
    return 0;
  }

  migrateAllMachineSlots() {
    for (const s of this.structures) this.syncMachineSlots(s);
  }

  /* MACHINE_SLOTS_NO_DUPE_V2 */
  syncMachineSlots(st) {
    if (!st) return;
    st.slots = st.slots || {};
    const doMigrate = !st._slotsMigrated;
    st._slotsMigrated = true;
    const k = st.kind;

    // Миграция старого hopper -> out_0..N (выполняется только если hopper не пуст)
    const outN = this.getMachineOutSlotCount(k);
    if (outN > 0 && st.hopper && Object.keys(st.hopper).length > 0) {
      const entries = Object.entries(st.hopper);
      st.hopper = {};
      for (const [id, amt] of entries) {
        if (amt > 0.001) this.putIntoMachineOutput(st, id, amt, k === 'deep_drill' ? 300 : 150);
      }
    }
    if (outN > 0) {
      let kg = 0;
      for (let i = 0; i < outN; i++) {
        const o = st.slots[`out_${i}`];
        if (o && o.amount > 0.0005) kg += o.amount * (CATALOG[o.id]?.weight ?? 1);
        else if (o) delete st.slots[`out_${i}`];
      }
      st.hopperKg = Number(kg.toFixed(2));
    }

    if (k === 'server_rack') {
      if (doMigrate) {
        if (st.cpuType && (st.cpuCount || 0) > 0 && !Object.keys(st.slots).some(x => x.startsWith('cpu_'))) {
          const cnt = Math.min(8, Math.floor(st.cpuCount));
          for (let i = 0; i < cnt; i++) st.slots[`cpu_${i}`] = { id: st.cpuType, amount: 1 };
        }
        if (!st.slots.cool_mod) {
          if (st.hasCryoCooling) st.slots.cool_mod = { id: 'srv_mod_cryo_cooling', amount: 1 };
          else if (st.hasWaterCooling) st.slots.cool_mod = { id: 'srv_mod_water_cooling', amount: 1 };
        }
        if (Array.isArray(st.invested) && st.slots.cool_mod) {
          st.invested = st.invested.filter(e => e.tag !== 'cool_water' && e.tag !== 'cool_cryo');
        }
        if ((st.coolantKg || 0) > 0.01 && !st.slots.coolant) {
          st.slots.coolant = { id: 'coolant', amount: Number(st.coolantKg.toFixed(3)) };
        }
      }
      let cnt = 0, firstType = null;
      for (let i = 0; i < 8; i++) {
        const c = st.slots[`cpu_${i}`];
        if (c && c.amount > 0) { c.amount = 1; cnt++; if (!firstType) firstType = c.id; }
        else if (c) delete st.slots[`cpu_${i}`];
      }
      st.cpuCount = cnt;
      st.cpuType = firstType;
      const cmId = st.slots.cool_mod?.id || null;
      st.hasWaterCooling = cmId === 'srv_mod_water_cooling';
      st.hasCryoCooling = cmId === 'srv_mod_cryo_cooling';
      st.coolingLevel = st.hasCryoCooling ? 'cryo' : st.hasWaterCooling ? 'water' : 'air';
      if (st.slots.coolant && st.slots.coolant.amount <= 0.0005) delete st.slots.coolant;
      st.coolantKg = st.slots.coolant?.id === 'coolant' ? Number((st.slots.coolant.amount || 0).toFixed(3)) : 0;
    } else if (k === 'wooden_barrel') {
      if (doMigrate && st.hasBarrelFilter && !st.slots.mod) {
        st.slots.mod = { id: 'barrel_mod_filter', amount: 1, filterLitersLeft: st.barrelFilterLitersLeft ?? 25 };
      }
      const modObj = st.slots.mod?.id === 'barrel_mod_filter' ? st.slots.mod : null;
      st.hasBarrelFilter = Boolean(modObj);
      st.hasFunnel = st.hasBarrelFilter;
      if (modObj) {
        if (modObj.filterLitersLeft === undefined) modObj.filterLitersLeft = 25;
        st.barrelFilterLitersLeft = Number(Math.max(0, Math.min(25, modObj.filterLitersLeft)).toFixed(3));
        if (st.barrelFilterLitersLeft <= 0.01 && st.slots.filter?.id === 'air_filter' && st.slots.filter.amount >= 1) {
          st.slots.filter.amount -= 1;
          if (st.slots.filter.amount < 1) delete st.slots.filter;
          modObj.filterLitersLeft = 25;
          st.barrelFilterLitersLeft = 25;
        }
      } else {
        st.barrelFilterLitersLeft = 0;
      }
    } else if (k === 'nuclear_plant') {
      if (doMigrate) {
        if ((st.uraniumOreKg || 0) > 0.01 && !st.slots.ore_0) st.slots.ore_0 = { id: 'uranium_ore', amount: Number(st.uraniumOreKg.toFixed(3)) };
        if ((st.enrichedUraniumKg || 0) > 0.01 && !st.slots.fuel_0) st.slots.fuel_0 = { id: 'enriched_uranium', amount: Number(st.enrichedUraniumKg.toFixed(3)) };
      }
      if (st.slots.ore_0 && st.slots.ore_0.amount <= 0.0005) delete st.slots.ore_0;
      if (st.slots.fuel_0 && st.slots.fuel_0.amount <= 0.0005) delete st.slots.fuel_0;
      st.uraniumOreKg = st.slots.ore_0?.id === 'uranium_ore' ? Number(st.slots.ore_0.amount.toFixed(3)) : 0;
      st.enrichedUraniumKg = st.slots.fuel_0?.id === 'enriched_uranium' ? Number(st.slots.fuel_0.amount.toFixed(3)) : 0;
    } else if (k === 'cryo_pod') {
      if (doMigrate) {
        if ((st.coolantKg || 0) > 0.01 && !st.slots.coolant) st.slots.coolant = { id: 'coolant', amount: Number(st.coolantKg.toFixed(3)) };
        if ((st.bioExoticStock || 0) >= 1 && !st.slots.bio) st.slots.bio = { id: 'bio_exotic', amount: Math.floor(st.bioExoticStock) };
      }
      if (st.slots.coolant && st.slots.coolant.amount <= 0.0005) delete st.slots.coolant;
      if (st.slots.bio && st.slots.bio.amount <= 0.0005) delete st.slots.bio;
      st.coolantKg = st.slots.coolant?.id === 'coolant' ? Number(st.slots.coolant.amount.toFixed(3)) : 0;
      st.bioExoticStock = st.slots.bio?.id === 'bio_exotic' ? Number(st.slots.bio.amount.toFixed(3)) : 0;
    } else if (k === 'survival_pod') {
      if (doMigrate && (st.coolantKg || 0) > 0.01 && !st.slots.coolant) {
        st.slots.coolant = { id: 'coolant', amount: Number(st.coolantKg.toFixed(3)) };
      }
      if (st.slots.coolant && st.slots.coolant.amount <= 0.0005) delete st.slots.coolant;
      st.coolantKg = st.slots.coolant?.id === 'coolant' ? Number(st.slots.coolant.amount.toFixed(3)) : 0;
      if ((st.filterIntegrity || 0) <= 0.1 && st.slots.filter?.id === 'air_filter' && st.slots.filter.amount >= 1) {
        st.slots.filter.amount -= 1;
        if (st.slots.filter.amount < 1) delete st.slots.filter;
        st.filterIntegrity = 100;
      }
    } else if (k === 'water_purifier') {
      if ((st.filterIntegrity || 0) <= 0.1 && st.slots.filter?.id === 'air_filter' && st.slots.filter.amount >= 1) {
        st.slots.filter.amount -= 1;
        if (st.slots.filter.amount < 1) delete st.slots.filter;
        st.filterIntegrity = 100;
      }
    } else if (k === 'oil_refinery') {
      if (st.slots.oil_in?.id === 'crude_oil' && st.slots.oil_in.amount > 0.01 && (st.oilLiters || 0) < 99.9) {
        const move = Number(Math.min(100 - (st.oilLiters || 0), st.slots.oil_in.amount).toFixed(3));
        if (move > 0.005) {
          st.oilLiters = Number(((st.oilLiters || 0) + move).toFixed(3));
          st.slots.oil_in.amount = Number((st.slots.oil_in.amount - move).toFixed(3));
          if (st.slots.oil_in.amount <= 0.001) delete st.slots.oil_in;
        }
      }
    } else if (k === 'pumpjack') {
      if (doMigrate) {
        const curOutOil = (st.slots.out_0?.id === 'crude_oil' ? st.slots.out_0.amount : 0) + (st.slots.out_1?.id === 'crude_oil' ? st.slots.out_1.amount : 0);
        if ((st.oilLiters || 0) > curOutOil + 0.05) {
          this.putIntoMachineOutput(st, 'crude_oil', st.oilLiters - curOutOil, 100);
        }
      }
      st.oilLiters = Number(((st.slots.out_0?.id === 'crude_oil' ? st.slots.out_0.amount : 0) + (st.slots.out_1?.id === 'crude_oil' ? st.slots.out_1.amount : 0)).toFixed(3));
    } else if (STRUCTURE_DEFS[k]?.bioStationType) {
      const fId = STRUCTURE_DEFS[k].feedItemId;
      if (doMigrate && (st.bioFeedKg || 0) > 0.01 && !st.slots.feed) {
        st.slots.feed = { id: fId, amount: Number(st.bioFeedKg.toFixed(3)) };
      }
      if (st.slots.feed && st.slots.feed.amount <= 0.0005) delete st.slots.feed;
      st.bioFeedKg = st.slots.feed?.id === fId ? Number(st.slots.feed.amount.toFixed(3)) : 0;
    } else if (k === 'drone') {
      if (doMigrate && (st.droneModules?.length || 0) > 0 && !Object.keys(st.slots).some(x => x.startsWith('dmod_'))) {
        st.droneModules.slice(0, 4).forEach((m, idx) => { st.slots[`dmod_${idx}`] = { id: `drone_mod_${m}`, amount: 1 }; });
      }
      const mods = [];
      for (let i = 0; i < 4; i++) {
        const o = st.slots[`dmod_${i}`], d = o && CATALOG[o.id];
        if (d?.droneModule && o.amount > 0) { o.amount = 1; mods.push(d.droneModule); }
        else if (o) delete st.slots[`dmod_${i}`];
      }
      st.droneModules = mods;
    /* VEH_FUEL_SLOT_SYNC_V1 */
    } else if (k === 'rover' || k === 'rocket_pad') {
      const maxF = k === 'rocket_pad' ? 1000 : 100;
      if (doMigrate && (st.fuelKg || 0) > 0.01 && !st.slots.fuel) {
        st.slots.fuel = { id: 'fuel', amount: Number(Math.min(maxF, st.fuelKg).toFixed(3)) };
      }
      if (st.slots.fuel && (st.slots.fuel.id !== 'fuel' || st.slots.fuel.amount <= 0.0005)) {
        delete st.slots.fuel;
      }
      if (st.slots.fuel && st.slots.fuel.amount > maxF) st.slots.fuel.amount = maxF;
      st.fuelKg = st.slots.fuel?.id === 'fuel' ? Number(st.slots.fuel.amount.toFixed(3)) : 0;
    }
  }
  updateStructures(gameDt, skyInfo = null, windInfo = null, world = null, time = null, player = null, realDt = 0.016) {
    const gameHours = gameDt / 3600, gameMinutes = gameDt / 60;
    if (gameHours <= 0) return;
    const rainRate = CONFIG.WATER.RAIN_FILL_L_PER_HR[skyInfo?.rainLevel || 0] || 0;
    const hourOfDay = time?.hourOfDay ?? 12;

    for (const s of this.structures) {
      if (!s.built) continue;
      this.syncMachineSlots(s);
      if (s.kind === 'campfire' || s.kind === 'furnace') this.updateFireStation(s, gameHours, gameMinutes, skyInfo, windInfo, world);
      else if (s.kind === 'compost_bin') this.updateCompostBin(s, gameHours);
      else if (s.kind === 'coal_generator') this.syncFuelFields(s);
      else if (s.kind === 'wooden_barrel' && s.barrelOpen && rainRate > 0) {
        const maxL = getWaterTankMaxLiters(s);
        if (s.waterLiters < maxL) {
          if (s.hasBarrelFilter) {
            const left = s.barrelFilterLitersLeft || 0;
            if (left > 0.005) {
              const addL = Math.min(maxL - s.waterLiters, rainRate * gameHours, left);
              if (addL > 0.0005) {
                if (s.waterLiters <= 0.01 || s.waterType === 'none') s.waterType = 'clean';
                s.waterLiters = Math.min(maxL, Number((s.waterLiters + addL).toFixed(3)));
                s.barrelFilterLitersLeft = Math.max(0, Number((left - addL).toFixed(3)));
                if (s.slots?.mod?.id === 'barrel_mod_filter') s.slots.mod.filterLitersLeft = s.barrelFilterLitersLeft;
              }
            }
          } else {
            s.waterType = 'dirty';
            s.waterLiters = Math.min(maxL, Number((s.waterLiters + rainRate * gameHours).toFixed(3)));
          }
        }
      } else if (s.kind === 'nuclear_plant') {
        /* SLOTS_PROC_SYNC_V1 */
        const ore = s.uraniumOreKg || 0, maxEn = 30, en = s.enrichedUraniumKg || 0;
        if (s.enabled !== false && ore > 0.001 && en < maxEn - 0.001) {
          const oreRate = CONFIG.ENERGY?.NUCLEAR_ORE_KG_HR || 2.0;
          const ratio = CONFIG.ENERGY?.NUCLEAR_ENRICH_RATIO || 0.25;
          const useOre = Math.min(ore, oreRate * gameHours, (maxEn - en) / ratio);
          if (useOre > 0.0005 && s.slots.ore_0?.id === 'uranium_ore') {
            s.slots.ore_0.amount = Math.max(0, Number((s.slots.ore_0.amount - useOre).toFixed(4)));
            if (s.slots.ore_0.amount <= 0.0005) delete s.slots.ore_0;
            const addEn = Number((useOre * ratio).toFixed(4));
            if (s.slots.fuel_0?.id === 'enriched_uranium') s.slots.fuel_0.amount = Math.min(maxEn, Number((s.slots.fuel_0.amount + addEn).toFixed(4)));
            else s.slots.fuel_0 = { id: 'enriched_uranium', amount: addEn };
            this.syncMachineSlots(s);
          }
        }
      } else if (s.kind === 'cargo_drone_pad') {
        this.updateCargoDronePad(s, gameDt);
      } else if (isDomeKind(s.kind)) {
        if (s.hasRoofFunnel && rainRate > 0 && s.waterLiters < CONFIG.WATER.DOME_TANK_MAX_L) {
          s.waterType = 'clean';
          s.waterLiters = Math.min(CONFIG.WATER.DOME_TANK_MAX_L, s.waterLiters + rainRate * ((s.radius * s.radius) / 9.0) * 1.2 * gameHours);
        }
        if (s.powered && s.hasVentilation && s.ventOn && (s.filterIntegrity || 0) > 0) {
          const smp = world?.getBiomeSampleFast ? world.getBiomeSampleFast(s.x, s.y, hourOfDay, s) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, hourOfDay) : { dustLevel: 0, toxLevel: 0, acidLevel: 0 });
          const hazardLoad = (smp.dustLevel || 0) * 0.45 + (smp.toxLevel || 0) * 0.40 + (smp.acidLevel || 0) * 0.50;
          const drainPerHr = hazardLoad > 0.05 ? Math.max(0.4, hazardLoad) : 0.08;
          s.filterIntegrity = Math.max(0, Number(((s.filterIntegrity || 0) - drainPerHr * gameHours).toFixed(2)));
        }
        const smpD = world?.getBiomeSampleFast ? world.getBiomeSampleFast(s.x, s.y, hourOfDay, s) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, hourOfDay) : { tempOffset: 0, isExtreme: false, dustLevel: 0, toxLevel: 0, acidLevel: 0, radLevel: 0 });
        const ambD = time ? time.getAmbientTemp(smpD.tempOffset || 0, smpD.isExtreme) : (18 + (smpD.tempOffset || 0));
        if (s.wallModules?.length) {
          const areaScale = (s.radius * s.radius) / Math.pow(CONFIG.DOME?.BASE_AREA_RADIUS_M || 3.0, 2);
          const insul = s.kind === 'composite_dome' ? 0.25 : 1.0;
          this.getDomeModuleClimateInfo(s, ambD);
          for (const m of s.wallModules) {
            if (!m.activeNow) continue;
            const dT = Math.abs((m.targetTemp ?? s.targetTemp ?? 21) - ambD);
            if (m.kind === 'air_conditioner' && (m.coolantKg || 0) > 0.01) {
              const useC = 0.008 * areaScale * Math.max(0.5, dT / 10) * insul * gameHours;
              m.coolantKg = Math.max(0, Number(((m.coolantKg || 0) - useC).toFixed(4)));
            } else if ((m.kind === 'wall_stove' || m.kind === 'heat_generator') && (m.fuelKg || 0) > 0.01) {
              const fRates = { coal: 0.28, fuel: 0.22, biofuel: 0.30, wood_chips: 0.72, wood: 0.55 };
              const effMult = m.kind === 'heat_generator' ? 0.55 : 1.0;
              const useF = (fRates[m.fuelType] || 0.55) * effMult * areaScale * (0.4 + dT / 30) * insul * gameHours;
              m.fuelKg = Math.max(0, Number(((m.fuelKg || 0) - useF).toFixed(4)));
              if (m.fuelKg <= 0.005) { m.fuelKg = 0; m.lit = false; }
            }
          }
        }
        this.updateDomeDoorsAndClimate(s, gameDt, realDt, player, world, time, ambD, smpD);
      } else if (s.kind === 'cryo_pod' && s.cryoActive) {
        s.cryoStopReason = '';
        if (!s.powered) { s.cryoActive = false; s.cryoStopReason = 'Отключилось питание EU!'; }
        else if ((s.coolantKg || 0) <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился Хладагент!'; }
        else if ((s.bioExoticStock || 0) <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился экзотический биоматериал!'; }
        else {
          /* CRYO_SURV_SLOTS_V1 */
          if (s.slots.coolant) { s.slots.coolant.amount = Math.max(0, Number((s.slots.coolant.amount - (0.015 / 24) * gameHours).toFixed(5))); if (s.slots.coolant.amount <= 0.0005) delete s.slots.coolant; }
          if (s.slots.bio) { s.slots.bio.amount = Math.max(0, Number((s.slots.bio.amount - (1 / 720) * gameHours).toFixed(5))); if (s.slots.bio.amount <= 0.0005) delete s.slots.bio; }
          this.syncMachineSlots(s);
          if (s.coolantKg <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился Хладагент!'; }
          else if (s.bioExoticStock <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился экзотический биоматериал!'; }
        }
      } else if (s.kind === 'survival_pod') {
        const smp = world?.getBiomeSampleFast ? world.getBiomeSampleFast(s.x, s.y, hourOfDay, s) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, hourOfDay) : { tempOffset: 0, dustLevel: 0, toxLevel: 0, acidLevel: 0 });
        const ext = Math.abs(smp.tempOffset || 0) >= 15, dirty = (smp.dustLevel || 0) > 0 || (smp.toxLevel || 0) > 0 || (smp.acidLevel || 0) > 0;
        if (s.powered) s.podEnergyEu = Math.min(3000, (s.podEnergyEu || 0) + 180 * gameHours);
        else if (s.podEnergyEu > 0) s.podEnergyEu = Math.max(0, Number((s.podEnergyEu - (ext ? 90 : 35) * gameHours).toFixed(1)));
        if (ext && s.slots.coolant) { s.slots.coolant.amount = Math.max(0, Number((s.slots.coolant.amount - 0.18 * gameHours).toFixed(4))); this.syncMachineSlots(s); }
        if (dirty && (s.filterIntegrity || 0) > 0) s.filterIntegrity = Math.max(0, Number((s.filterIntegrity - 1.2 * gameHours).toFixed(2)));
      } else if (s.kind === 'offshore_pump' && s.enabled !== false && s.powered && (s.waterLiters || 0) < 50) {
        s.waterType = s.sourceWaterType || 'dirty';
        s.waterLiters = Math.min(50, Number(((s.waterLiters || 0) + 15 * gameHours).toFixed(3)));
      } else if (s.kind === 'water_purifier' && s.enabled !== false && s.powered) {
        const inL = s.inputWaterLiters || 0, inT = s.inputWaterType || 'none';
        if (inL > 0.01 && inT !== 'radioactive' && (s.filterIntegrity || 0) > 0 && (s.waterLiters || 0) < 100) {
          const cfg = { dirty: { r: 12, f: 1.5, by: null, k: 0 }, toxic: { r: 8, f: 4.0, by: 'slime', k: 0.08 }, acid: { r: 8, f: 4.5, by: 'slime', k: 0.08 }, salty: { r: 5, f: 6.5, by: 'salt', k: 0.12 } }[inT] || { r: 12, f: 1.5, by: null, k: 0 };
          const proc = Math.min(inL, 100 - (s.waterLiters || 0), cfg.r * gameHours);
          if (proc > 0.001) {
            s.inputWaterLiters = Number(Math.max(0, inL - proc).toFixed(3));
            if (s.inputWaterLiters <= 0.01) { s.inputWaterLiters = 0; s.inputWaterType = 'none'; }
            s.waterType = 'clean'; s.waterLiters = Math.min(100, Number(((s.waterLiters || 0) + proc).toFixed(3)));
            s.filterIntegrity = Math.max(0, Number(((s.filterIntegrity || 0) - cfg.f * (proc / cfg.r)).toFixed(2)));
            /* IND_SLOTS_OUT_V1 */
            if (cfg.by) this.putIntoMachineOutput(s, cfg.by, proc * cfg.k, 100);
          }
        }
      } else if (s.kind === 'pumpjack' && s.enabled !== false && s.powered && (s.oilLiters || 0) < 100) {
        this.putIntoMachineOutput(s, 'crude_oil', 6 * gameHours, 100);
        this.syncMachineSlots(s);
      } else if (s.kind === 'oil_refinery' && s.enabled !== false && s.powered && s.waterType === 'clean' && (s.waterLiters || 0) >= 0.02 && (s.oilLiters || 0) >= 0.02 && (s.fuelLiters || 0) < 100) {
        const use = Math.min(s.oilLiters, s.waterLiters * 2, 8 * gameHours);
        if (use > 0.002) {
          s.oilLiters = Number(Math.max(0, s.oilLiters - use).toFixed(3));
          s.waterLiters = Number(Math.max(0, s.waterLiters - use * 0.5).toFixed(3));
          if (s.waterLiters <= 0.01) { s.waterLiters = 0; s.waterType = 'none'; }
          s.fuelLiters = Math.min(100, Number(((s.fuelLiters || 0) + use * 0.75).toFixed(3)));
          this.putIntoMachineOutput(s, 'polymer_resin', use * 0.35, 100);
        }
      }

      if (STRUCTURE_DEFS[s.kind]?.storageSlots) {
        const smp = world?.getBiomeSampleFast ? world.getBiomeSampleFast(s.x, s.y, hourOfDay, s) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, hourOfDay) : { tempOffset: 0, isExtreme: false, toxLevel: 0, acidLevel: 0, radLevel: 0 });
        const dome = this.getDomeContaining(s.x, s.y);
        const realTemp = dome && dome.powered && dome.climateOn
          ? (dome.targetTemp ?? 21)
          : (time ? time.getAmbientTemp(smp.tempOffset, smp.isExtreme) : (18 + (smp.tempOffset || 0)));
        this.updateStorageSpoilage(s, gameHours, realTemp, {
          inSealed: Boolean(dome),
          toxLevel: smp.toxLevel || 0,
          acidLevel: smp.acidLevel || 0,
          radLevel: smp.radLevel || 0,
        });
      }
      if (STRUCTURE_DEFS[s.kind]?.bioStationType) this.updateBioStation(s, gameHours, hourOfDay);
      if (STRUCTURE_DEFS[s.kind]?.isComputeNode) this.updateComputeCooling(s, gameHours, world, time);
    }
  }

  ensureStepDeliveries(st) {
    const steps = this.getStepsFor(st);
    if (!Array.isArray(st.stepDeliveries) || st.stepDeliveries.length !== steps.length) {
      st.stepDeliveries = steps.map((s, idx) => {
        if (st.built) return s.amount;
        if (idx < (st.stepIndex || 0)) return s.amount;
        if (idx === (st.stepIndex || 0)) return Math.min(s.amount, st.stepDelivered || 0);
        return 0;
      });
    }
    return st.stepDeliveries;
  }

  getStepDelivered(st, idx) {
    const steps = this.getStepsFor(st);
    if (!steps[idx]) return 0;
    if (st.built) return steps[idx].amount;
    const arr = this.ensureStepDeliveries(st);
    return Math.min(steps[idx].amount, arr[idx] || 0);
  }

  getBuildProgress(st) {
    if (st.built) return 1;
    const steps = this.getStepsFor(st);
    if (!steps.length) return 1;
    const arr = this.ensureStepDeliveries(st);
    let fracSum = 0;
    for (let i = 0; i < steps.length; i++) {
      fracSum += Math.min(1, (arr[i] || 0) / Math.max(0.0001, steps[i].amount));
    }
    return Math.min(1, fracSum / steps.length);
  }

  getNextChunkPlan(st, inventory) {
    if (!st || st.built) return null;
    const steps = this.getStepsFor(st);
    if (!steps.length) return null;
    const arr = this.ensureStepDeliveries(st);
    const totalMin = this.getBuildMinutesFor(st);
    const minPerStep = totalMin / steps.length;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const delivered = arr[i] || 0;
      const remaining = Number((step.amount - delivered).toFixed(4));
      if (remaining <= 0.0005) continue;

      const def = CATALOG[step.id];
      const have = inventory.getTotalAmount(step.id, true);
      const isDisc = def && (def.unit === 'шт' || def.unit === 'м');
      let take = Math.min(remaining, have);
      if (isDisc) take = Math.floor(take + 0.0001);
      else take = Number(take.toFixed(4));

      if (take < (isDisc ? 1 : 0.01)) continue;
      if (!isDisc && remaining - take < 0.001 && have + 0.0001 >= remaining) take = remaining;

      const stepFrac = Math.min(1, take / Math.max(0.0001, step.amount));
      const gameMinutes = Number((minPerStep * stepFrac).toFixed(3));
      return {
        stepIndex: i,
        id: step.id,
        take,
        stepAmount: step.amount,
        gameMinutes,
        gameSeconds: Math.max(5, Math.round(gameMinutes * 60)),
      };
    }
    return null;
  }

  canAdvanceCurrentStep(st, inventory) {
    return Boolean(this.getNextChunkPlan(st, inventory));
  }

  deliverNextChunk(st, inventory, preferredStepIndex = null, plannedTake = null) {
    if (st.built) return { finished: true, delivered: null };
    const steps = this.getStepsFor(st);
    const arr = this.ensureStepDeliveries(st);

    let idx = preferredStepIndex;
    if (idx === null || idx === undefined || !steps[idx] || (arr[idx] || 0) + 0.0005 >= steps[idx].amount) {
      const plan = this.getNextChunkPlan(st, inventory);
      if (!plan) return { finished: false, delivered: null };
      idx = plan.stepIndex;
      plannedTake = plan.take;
    }

    const step = steps[idx], def = CATALOG[step.id];
    const remaining = Number((step.amount - (arr[idx] || 0)).toFixed(4));
    const capTake = plannedTake !== null ? Math.min(remaining, plannedTake) : remaining;
    let take = Math.min(capTake, inventory.getTotalAmount(step.id, true));
    if (def.unit === 'шт' || def.unit === 'м') take = Math.floor(take + 0.0001);
    else take = Number(take.toFixed(4));

    if (take <= 0.0001 || !inventory.consumeAmount(step.id, take, true)) return { finished: false, delivered: null };

    arr[idx] = Math.min(step.amount, Number(((arr[idx] || 0) + take).toFixed(4)));
    st.invested.push({ id: step.id, amount: take });

    const firstIncomplete = steps.findIndex((s, i) => (arr[i] || 0) + 0.0005 < s.amount);
    if (firstIncomplete === -1) {
      st.stepIndex = steps.length;
      st.stepDelivered = 0;
      st.built = true;
      if (st.kind === 'campfire') { st.slots.fuel = { id: 'wood', amount: 1.0 }; this.syncFuelFields(st); st.lit = false; }
    } else {
      st.stepIndex = firstIncomplete;
      st.stepDelivered = arr[firstIncomplete] || 0;
    }
    return { finished: st.built, delivered: { id: step.id, amount: take } };
  }

  computeDismantleRefund(st) {
    if (st.kind === 'campfire' || STRUCTURE_DEFS[st.kind]?.isPortable) return [];
    const raw = {}, add = (id, a) => { raw[id] = (raw[id] || 0) + a; };
    for (const e of st.invested) {
      const cat = CATALOG[e.id], rec = RECIPES.find(r => r.output === e.id);
      if (cat?.isTool && rec) for (const [k, q] of Object.entries(rec.ingredients)) add(k, q * e.amount); else add(e.id, e.amount);
    }
    if (st.hasBarrelFilter && st.slots?.mod?.id !== 'barrel_mod_filter') for (const [k, q] of Object.entries(BARREL_FILTER_UPGRADE.ingredients)) add(k, q);
    else if (st.hasFunnel && !st.hasBarrelFilter) for (const [k, q] of Object.entries(BARREL_FUNNEL_UPGRADE.ingredients)) add(k, q);
    return Object.entries(raw).map(([id, a]) => {
      const d = CATALOG[id], b = (d?.unit === 'шт' || d?.unit === 'м') ? Math.max(1, Math.floor(a * 0.8)) : Number((a * 0.8).toFixed(2));
      return b > 0 ? { id, total: b, given: 0 } : null;
    }).filter(Boolean);
  }

  getOrCreateDismantlePlan(st) {
    if (!st.dismantleState) st.dismantleState = { totalSeconds: Math.round(Math.max(2, this.getBuildMinutesFor(st) * 0.5 * Math.max(0.2, this.getBuildProgress(st))) * 60), progress: 0, items: this.computeDismantleRefund(st) };
    return st.dismantleState;
  }

  stepGradualDismantle(st, pct, inventory, world, currentGameHour) {
    const plan = st.dismantleState;
    if (!plan) return [];
    plan.progress = Math.max(plan.progress, Math.min(1, pct));
    const granted = [];
    for (const it of plan.items) {
      const def = CATALOG[it.id], disc = def.unit === 'шт' || def.unit === 'м';
      const target = disc ? Math.floor(it.total * plan.progress + 0.0001) : Number((it.total * plan.progress).toFixed(2));
      const delta = Number((target - it.given).toFixed(2));
      if (delta >= (disc ? 1 : 0.1) || (plan.progress >= 0.999 && it.total - it.given > 0.001)) {
        const give = plan.progress >= 0.999 ? Number((it.total - it.given).toFixed(2)) : delta;
        if (give <= 0.0001) continue;
        it.given = Number((it.given + give).toFixed(2));
        if (!inventory.addItem(it.id, give)) world.addLootDrop({ x: st.x, y: st.y, kind: 'loose', entries: [{ id: it.id, amount: give }], createdHour: currentGameHour });
        granted.push({ id: it.id, amount: give });
      }
    }
    return granted;
  }

  finishDismantle(stId, inventory, world, currentGameHour, powerGrid = null) {
    const idx = this.structures.findIndex(s => s.id === stId);
    if (idx === -1) return null;
    const st = this.structures[idx];
    this.stepGradualDismantle(st, 1, inventory, world, currentGameHour);
    if (powerGrid) {
      powerGrid.removeCablesForStructure(stId, inventory, world, currentGameHour);
      for (const sk of (st.sockets || [])) powerGrid.removeCablesForEndpoint(sk.id, inventory, world, currentGameHour, getSocketWorldPos(st, sk));
    }
    if (isDomeKind(st.kind)) {
      for (const t of this.tunnels.filter(x => x.fromDomeId === stId || x.toDomeId === stId)) this.removeTunnel(t.id, inventory, world, currentGameHour, { x: st.x, y: st.y });
    }
    /* NO_DOUBLE_DROP_V1 */
    this.syncMachineSlots(st);
    const stored = Object.values(st.slots || {}).filter(Boolean);
    if (st.kind !== 'server_rack' && st.cpuType && st.cpuCount > 0) stored.push({ id: st.cpuType, amount: st.cpuCount });
    if (st.hopper) for (const [k, a] of Object.entries(st.hopper)) if (a > 0.01) stored.push({ id: k, amount: Number(a.toFixed(2)) });
    const dropped = [];
    for (const item of stored) if (!inventory.addItem(item.id, item.amount, item.durability ?? null, item)) dropped.push(item);
    if (dropped.length) world.addLootDrop({ x: st.x, y: st.y, kind: 'loose', entries: dropped, createdHour: currentGameHour });
    this.structures.splice(idx, 1);
    return st;
  }

  getNearbyBuiltKinds(x, y, maxDistM = 6.5) {
    const set = new Set();
    for (const s of this.structures) if (s.built && Math.hypot(s.x - x, s.y - y) <= maxDistM) set.add(s.kind);
    return set;
  }

  calculateSleepEstimate(hours) {
    const P = CONFIG.PLAYER;
    return { hours, kcalCost: Math.round((P.HUNGER_RATES_HR?.sleep ?? (2500 / 36)) * hours), mlCost: Math.round((P.THIRST_RATES_HR?.sleep ?? (1500 / 15)) * hours), wakeGain: Math.min(100, Math.round(hours * (P.WAKE_RATES_HR?.sleepGain ?? 12.5))) };
  }
}

Object.assign(StructureManager.prototype, domeMethods, cookingMethods, industryMethods, computeMethods, baseNetworkMethods);
