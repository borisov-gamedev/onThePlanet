import { REGISTRY } from '../registry.js';
import { CONFIG, CATALOG, RECIPES } from '../config.js';
import { STRUCTURE_DEFS, BARREL_FUNNEL_UPGRADE } from '../data/structures.js';
import { advanceItemSpoilage, mergeStackSpoil } from './inventory.js';
import { CPU_SPECS, COOLING_UPGRADES } from './research.js';

export { STRUCTURE_DEFS, BARREL_FUNNEL_UPGRADE };

let structSeq = 1;
let socketSeq = 1;
let tunnelSeq = 1;
let wallModSeq = 1;
const parseTailNum = (id) => { const m = /_(\d+)$/.exec(String(id || '')); return m ? Number(m[1]) : 0; };

export const DOME_RADIUS_PRESETS = [
  { r: 3.0, label: 'Малый (R = 3.0 м)', scale: 1.0 },
  { r: 5.0, label: 'Средний (R = 5.0 м)', scale: 2.78 },
  { r: 7.0, label: 'Большой (R = 7.0 м)', scale: 5.44 },
];

export function getWaterTankMaxLiters(st) {
  if (!st) return 25;
  const def = STRUCTURE_DEFS[st.kind];
  if (def?.maxWaterL) return def.maxWaterL;
  if (st.kind === 'dome') return CONFIG.WATER.DOME_TANK_MAX_L || 200;
  if (st.kind === 'wooden_barrel') return 25;
  if (st.kind === 'metal_cistern') return 250;
  return 100;
}

export function clampDomeRadius(r) {
  const D = CONFIG.DOME || { MIN_RADIUS_M: 3.0, MAX_RADIUS_M: 8.0, RADIUS_STEP_M: 0.2, DEFAULT_RADIUS_M: 4.0 };
  const clamped = Math.max(D.MIN_RADIUS_M, Math.min(D.MAX_RADIUS_M, Number.isFinite(Number(r)) ? Number(r) : D.DEFAULT_RADIUS_M));
  const snapped = Math.round((clamped - D.MIN_RADIUS_M) / D.RADIUS_STEP_M) * D.RADIUS_STEP_M + D.MIN_RADIUS_M;
  return Number(Math.max(D.MIN_RADIUS_M, Math.min(D.MAX_RADIUS_M, snapped)).toFixed(1));
}

export const isDomeKind = (kind) => kind === 'dome' || kind === 'composite_dome';

export function getDomeAreaStats(radius, kind = 'dome') {
  const r = clampDomeRadius(radius), baseR = CONFIG.DOME?.BASE_AREA_RADIUS_M || 3.0;
  const areaScale = (r * r) / (baseR * baseR), domeDef = REGISTRY.get('structures', isDomeKind(kind) ? kind : 'dome');
  const steps = (domeDef?.steps || []).map(s => {
    const def = CATALOG[s.id], disc = def && (def.unit === 'шт' || def.unit === 'м');
    return { id: s.id, amount: disc ? Math.max(1, Math.round(s.amount * areaScale)) : Number(Math.max(0.1, s.amount * areaScale).toFixed(1)) };
  });
  return { radius: r, area: Number((Math.PI * r * r).toFixed(1)), areaScale: Number(areaScale.toFixed(3)), steps, buildMinutes: Math.max(20, Math.round((domeDef?.buildMinutes || 65) * areaScale)) };
}

export const getDomeTerminalPos = (dome) => ({ x: dome.x, y: dome.y - Math.max(0.6, dome.radius - 0.55) });
export const getSocketWorldPos = (dome, socket) => ({ x: dome.x + Math.cos(socket.angle) * dome.radius, y: dome.y + Math.sin(socket.angle) * dome.radius });
export const getWallModuleWorldPos = (dome, mod) => ({ x: dome.x + Math.cos(mod.angle) * dome.radius, y: dome.y + Math.sin(mod.angle) * dome.radius });

export function getBarrelUpgradeDef(barrel, key = 'funnel') {
  if (key !== 'funnel') return null;
  return { key: 'funnel', name: 'Воронка', iconKey: 's_barrel_funnel', minutes: BARREL_FUNNEL_UPGRADE.minutes, available: !barrel.hasFunnel, removable: Boolean(barrel.hasFunnel), ingredients: BARREL_FUNNEL_UPGRADE.ingredients, desc: 'Автоматически собирает дождевую воду во время осадков (грязную — требует кипячения или очистки).' };
}

export function getDomeUpgradeDef(dome, upgradeKey) {
  const key = upgradeKey === 'wall_wiring' ? 'add_socket' : upgradeKey;
  const D = CONFIG.DOME || { MAX_ENTRANCES: 4, MAX_SOCKETS: 8, MAX_WALL_MODULES: 6 }, maxSolar = Math.max(2, Math.floor(dome.radius));
  const sc = dome.sockets?.length || 0, ec = dome.entrances?.length || 1, wm = dome.wallModules || [];
  const mc = wm.length, maxWm = D.MAX_WALL_MODULES || 6;
  const defs = {
    add_socket:      { key: 'add_socket',      name: 'Розетка в стену',    iconKey: 'dome_socket',      minutes: 12, available: sc < D.MAX_SOCKETS, removable: sc > 0, ingredients: { copper_ingot: 0.5, iron_ingot: 0.4, cable: 2 }, desc: `Проходная розетка (${sc}/${D.MAX_SOCKETS}).` },
    add_entrance:    { key: 'add_entrance',    name: 'Вход-шлюз',          iconKey: 's_dome',           minutes: 25, available: ec < D.MAX_ENTRANCES, removable: ec > 1, ingredients: { iron_ingot: 2.0, stone: 1.5 }, desc: `Доп. дверь в стене (${ec}/${D.MAX_ENTRANCES}).` },
    roof_solar:      { key: 'roof_solar',      name: 'Солн. панель крыши', iconKey: 's_solar',          minutes: 25, available: (dome.roofSolarCount || 0) < maxSolar, removable: (dome.roofSolarCount || 0) > 0, ingredients: { copper_ingot: 1.5, iron_ingot: 1.0, cable: 3 }, desc: `+${CONFIG.ENERGY.ROOF_SOLAR_MAX_EU} EU/с днём (${dome.roofSolarCount || 0}/${maxSolar}).` },
    roof_funnel:     { key: 'roof_funnel',     name: 'Воронка крыши',      iconKey: 's_barrel_funnel',  minutes: 30, available: !dome.hasRoofFunnel, removable: Boolean(dome.hasRoofFunnel), ingredients: { iron_ingot: 1.5, wood: 4.0, fiber_rope: 3 }, desc: 'Сбор дождевой воды в бак 200 л.' },
    ventilation:     { key: 'ventilation',     name: 'Вентиляция',         iconKey: 'air_filter',       minutes: 25, available: !dome.hasVentilation, removable: Boolean(dome.hasVentilation), ingredients: { iron_ingot: 2.0, copper_ingot: 0.8 }, desc: `Вентиляция (${CONFIG.ENERGY.DOME_VENT_EU} EU/с) под сменный фильтр.` },
    air_conditioner: { key: 'air_conditioner', name: 'Кондиционер',        iconKey: 's_air_conditioner',minutes: 25, blueprintId: 'bp_dome_hvac', available: mc < maxWm, removable: wm.some(m => m.kind === 'air_conditioner'), ingredients: { iron_ingot: 2.5, copper_ingot: 1.5, cable: 3 }, desc: 'Настенный модуль (охлаждение/обогрев). С хладагентом — околонулевое потребление EU (0.5 EU/с)! Без хладагента расход EU зависит от площади базы.' },
    wall_stove:      { key: 'wall_stove',      name: 'Буржуйка',           iconKey: 's_wall_stove',     minutes: 25, blueprintId: 'bp_dome_hvac', available: mc < maxWm, removable: wm.some(m => m.kind === 'wall_stove'), ingredients: { iron_ingot: 3.0, stone: 2.0, clay: 1.5 }, desc: 'Встраиваемая печка на стене (0 EU): греет помещение за счёт дров, щепок, угля или топлива.' },
    heat_generator:  { key: 'heat_generator',  name: 'Теплогенератор',     iconKey: 's_heat_generator', minutes: 30, blueprintId: 'bp_dome_hvac', available: mc < maxWm, removable: wm.some(m => m.kind === 'heat_generator'), ingredients: { iron_ingot: 4.0, copper_ingot: 1.8, cable: 2 }, desc: 'Мощный настенный обогреватель (0 EU): работает на топливе, биотопливе, угле и дровах (расход ×0.55 от буржуйки).' },
  };
  return defs[key] || null;
}

function angleDiff(a, b) { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; }

export class StructureManager {
  constructor() {
    this.structures = [];
    this.tunnels = [];
  }

  bumpIds() {
    let maxSt = structSeq, maxSk = socketSeq, maxTun = tunnelSeq;
    for (const s of this.structures) {
      maxSt = Math.max(maxSt, parseTailNum(s.id));
      for (const sk of (s.sockets || [])) maxSk = Math.max(maxSk, parseTailNum(sk.id));
      for (const wm of (s.wallModules || [])) wallModSeq = Math.max(wallModSeq, parseTailNum(wm.id) + 1);
    }
    for (const t of this.tunnels) maxTun = Math.max(maxTun, parseTailNum(t.id));
    structSeq = Math.max(structSeq, maxSt + 1);
    socketSeq = Math.max(socketSeq, maxSk + 1);
    tunnelSeq = Math.max(tunnelSeq, maxTun + 1);
  }

  getStepsFor(st) { return st.customSteps || STRUCTURE_DEFS[st.kind]?.steps || []; }
  getBuildMinutesFor(st) { return st.customBuildMinutes || STRUCTURE_DEFS[st.kind]?.buildMinutes || 10; }

  canLightFireAt(x, y, skyInfo, windInfo, world) {
    const rainLvl = skyInfo?.rainLevel || 0;
    if (rainLvl <= 0 || this.getDomeContaining(x, y)) return { ok: true };
    for (const s of this.structures) if (s.built && STRUCTURE_DEFS[s.kind]?.isCanopy && Math.hypot(x - s.x, y - s.y) <= (STRUCTURE_DEFS[s.kind].shelterRadius || s.radius + 0.2)) return { ok: true };
    if (world?.getTreeShelterAt?.(x, y).underBigTree) {
      return (rainLvl >= 3 || (windInfo?.level || 0) >= 4)
        ? { ok: false, reason: 'В ливень или бурю костёр нельзя разжечь даже под большим деревом!' }
        : { ok: true };
    }
    return { ok: false, reason: 'В дождь нельзя разжечь костёр без навеса или большого дерева!' };
  }

  computeShorePlacement(x, y, world) {
    if (!world?.ponds?.length || world.getWaterInfoAt(x, y).inWater) return null;
    let best = null, bestEdgeDist = Infinity;
    for (const p of world.ponds) {
      if (p.waterQuality === 'lava') continue;
      if (Math.hypot(x - p.x, y - p.y) > p.radius + 3.0) continue;
      if (p.polygon?.length >= 3) {
        for (let i = 0; i < p.polygon.length; i++) {
          const a = p.polygon[i], b = p.polygon[(i + 1) % p.polygon.length];
          const ax = p.x + a.x, ay = p.y + a.y, bx = p.x + b.x, by = p.y + b.y;
          const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
          const cx = ax + ex * t, cy = ay + ey * t, d = Math.hypot(x - cx, y - cy);
          if (d < bestEdgeDist) { bestEdgeDist = d; best = { pond: p, dist: d, rotationDeg: Math.round((Math.atan2(cy - y, cx - x) * 180) / Math.PI), waterQuality: p.waterQuality || 'dirty' }; }
        }
      } else {
        const d = Math.max(0, Math.hypot(x - p.x, y - p.y) - p.radius);
        if (d < bestEdgeDist) { bestEdgeDist = d; best = { pond: p, dist: d, rotationDeg: Math.round((Math.atan2(p.y - y, p.x - x) * 180) / Math.PI), waterQuality: p.waterQuality || 'dirty' }; }
      }
    }
    const seaShore = world.computeSeaShoreAt?.(x, y);
    if (seaShore && seaShore.dist < bestEdgeDist) { bestEdgeDist = seaShore.dist; best = seaShore; }
    return best && best.dist <= 2.2 ? best : null;
  }

  findOilPoolAt(x, y, world) {
    if (!world) return null;
    for (const n of world.getVisibleNodes(x, y, 4, 4)) if (n.kind === 'oil_pool' && Math.hypot(n.x - x, n.y - y) <= 1.8) return n;
    return null;
  }

  canPlaceAt(kind, x, y, world = null, radiusOverride = null) {
    const def = STRUCTURE_DEFS[kind];
    if (!def) return false;
    const rad = isDomeKind(kind) ? clampDomeRadius(radiusOverride ?? CONFIG.DOME?.DEFAULT_RADIUS_M ?? def.radius) : (radiusOverride || def.radius);
    for (const s of this.structures) {
      const sDef = STRUCTURE_DEFS[s.kind], d = Math.hypot(s.x - x, s.y - y);
      if (isDomeKind(kind) && isDomeKind(s.kind)) { if (d < s.radius + rad + 0.8) return false; }
      else if (!isDomeKind(kind) && isDomeKind(s.kind)) { if (!(s.built && d + rad + 0.35 <= s.radius) && d < s.radius + rad + 0.35) return false; }
      else if (isDomeKind(kind) && !isDomeKind(s.kind)) { if (Math.abs(d - rad) < s.radius + 0.4) return false; }
      else if ((sDef?.isCanopy && s.built && (kind === 'campfire' || kind === 'sleeping_bag')) || (def.isCanopy && s.built && (s.kind === 'campfire' || s.kind === 'sleeping_bag'))) continue;
      else if (d < s.radius + rad + 0.3) return false;
    }
    if (world) {
      if (world.isMountainBarrierAt?.(x, y, Math.max(0.5, rad))) return false;
      const wChk = world.getWaterInfoAt?.(x, y);
      if (wChk?.inWater || wChk?.inLava) return false;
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
      id: `st_${structSeq++}`, kind, name: def.name, x, y, radius: domeStats ? domeStats.radius : def.radius,
      rotationDeg: (def.rotatable || def.requiresShore) ? (Number(options.rotationDeg || 0) % 360) : 0,
      customSteps: domeStats ? domeStats.steps : null, customBuildMinutes: domeStats ? domeStats.buildMinutes : null,
      built: instantBuilt, stepIndex: 0, stepDelivered: 0,
      stepDeliveries: steps.map(s => (instantBuilt ? s.amount : 0)),
      invested: [], slots: {},
      fuelKg: 0, fuelType: 'wood', lit: false, enabled: true, running: false, cookProgressMin: 0, smeltProgressMin: 0,
      waterLiters: 0, waterType: 'none', hasFunnel: false, sourceWaterType: options.sourceWaterType || 'dirty',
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
      targetPadId: null, cargoFlightTimerSec: 0, cargoInFlight: null, autoPauseReason: '',
      bioTargetId: null, bioProgressPct: 0, bioFeedKg: 0, bioFailHours: 0, bioReadyLoot: null,
      cpuType: null, cpuCount: 0, coolingLevel: 'air', hasWaterCooling: false, hasCryoCooling: false,
      computeMetrics: null, activeAutoResearchId: null, autoByteAcc: 0,
      capsuleFluidLiters: 0, capsuleFluidType: 'none',
      beaconChargeEu: 0, beaconReady: false, dismantleState: null,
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

  findSocketById(socketId) {
    for (const s of this.structures) if (isDomeKind(s.kind) && s.built) { const sk = (s.sockets || []).find(x => x.id === socketId); if (sk) return { dome: s, socket: sk }; }
    return null;
  }

  findWallModuleById(modId) {
    for (const s of this.structures) if (isDomeKind(s.kind) && s.built) { const wm = (s.wallModules || []).find(x => x.id === modId); if (wm) return { dome: s, module: wm }; }
    return null;
  }

  getDomeModuleClimateInfo(dome, ambientTemp = 20) {
    const mods = dome?.wallModules || [];
    const baseR = CONFIG.DOME?.BASE_AREA_RADIUS_M || 3.0;
    const areaScale = (dome.radius * dome.radius) / (baseR * baseR);
    const insulMult = dome.kind === 'composite_dome' ? 0.25 : 1.0;
    let acDemandEu = 0, hasActiveCooler = false, hasActiveHeater = false, targetTemp = dome.targetTemp ?? 21;
    for (const m of mods) {
      m.activeNow = false; m.demandEu = 0;
      const tT = m.targetTemp ?? targetTemp;
      if (m.kind === 'air_conditioner' && m.enabled !== false) {
        const mode = m.mode || 'auto';
        const dT = tT - ambientTemp;
        const wantCool = (mode === 'auto' || mode === 'cool') && dT < -0.2;
        const wantHeat = (mode === 'auto' || mode === 'heat') && dT > 0.2;
        if (wantCool || wantHeat) {
          const hasCoolant = (m.coolantKg || 0) > 0.01;
          m.demandEu = hasCoolant ? 0.5 : Number((0.65 * areaScale * Math.abs(dT) * 1.4 * insulMult).toFixed(1));
          acDemandEu += m.demandEu;
          if (dome.powered) {
            m.activeNow = true;
            if (wantCool) hasActiveCooler = true;
            if (wantHeat) hasActiveHeater = true;
            targetTemp = tT;
          }
        }
      } else if (m.kind === 'wall_stove' && m.lit && (m.fuelKg || 0) > 0.01) {
        if (ambientTemp < tT - 0.2) { m.activeNow = true; hasActiveHeater = true; targetTemp = Math.max(ambientTemp, tT); }
      } else if (m.kind === 'heat_generator' && m.lit && (m.fuelKg || 0) > 0.01) {
        if (ambientTemp < tT - 0.2) { m.activeNow = true; hasActiveHeater = true; targetTemp = Math.max(ambientTemp, tT); }
      }
    }
    const overrideTemp = (hasActiveCooler || hasActiveHeater) ? targetTemp : null;
    return { overrideTemp, acDemandEu: Number(acDemandEu.toFixed(1)), hasActiveCooler, hasActiveHeater };
  }

  pickNextWallAngle(dome, candidates) {
    const occ = [...(dome.entrances || []), ...((dome.sockets || []).map(sk => sk.angle)), ...((dome.wallModules || []).map(m => m.angle))];
    for (const ang of candidates) if (!occ.some(o => angleDiff(ang, o) < 0.32)) return ang;
    let best = 0, bestD = -1;
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2 - Math.PI, md = occ.length ? Math.min(...occ.map(o => angleDiff(a, o))) : Math.PI; if (md > bestD) { bestD = md; best = a; } }
    return best;
  }

  syncFuelFields(st) {
    const f = st.slots?.fuel;
    if (f && f.amount > 0.001) { st.fuelKg = Number(f.amount.toFixed(3)); st.fuelType = f.id; }
    else { if (st.slots?.fuel) delete st.slots.fuel; st.fuelKg = 0; }
  }

  putIntoStationOutput(st, itemId, amount, extraMeta = null) {
    const n = STRUCTURE_DEFS[st.kind]?.outSlots || 3;
    const def = CATALOG[itemId];
    if (def?.isDish) {
      for (let i = 0; i < n; i++) {
        if (!st.slots[`out_${i}`]) {
          const entry = {
            id: itemId, amount: 1,
            dishKcal: extraMeta?.dishKcal ?? def.defaultKcal ?? 1200,
            dishMl: extraMeta?.dishMl ?? def.defaultMl ?? 300,
          };
          if (extraMeta?.dishName) entry.dishName = extraMeta.dishName;
          st.slots[`out_${i}`] = entry;
          return true;
        }
      }
      return false;
    }
    for (let i = 0; i < n; i++) {
      const cur = st.slots[`out_${i}`];
      if (cur?.id === itemId) {
        mergeStackSpoil(cur, amount, extraMeta?.spoilPct || 0);
        cur.amount = Number((cur.amount + amount).toFixed(3));
        return true;
      }
    }
    for (let i = 0; i < n; i++) if (!st.slots[`out_${i}`]) { st.slots[`out_${i}`] = { id: itemId, amount: Number(amount.toFixed(3)) }; return true; }
    return false;
  }

  hasOutputSpaceFor(st, itemId) {
    const isDish = Boolean(CATALOG[itemId]?.isDish);
    for (let i = 0; i < (STRUCTURE_DEFS[st.kind]?.outSlots || 3); i++) {
      const cur = st.slots[`out_${i}`];
      if (!cur || (!isDish && cur.id === itemId)) return true;
    }
    return false;
  }

  findDishIngredients(st) {
    const rawCount = STRUCTURE_DEFS[st?.kind]?.rawSlots || 2;
    let baseKey = null, protKey = null;
    for (let i = 0; i < rawCount; i++) {
      const k = `raw_${i}`, it = st?.slots?.[k], def = it && CATALOG[it.id];
      if (!it || it.amount < 0.095 || !def) continue;
      if (!baseKey && def.isDishBase) baseKey = k;
      else if (!protKey && def.isDishProtein) protKey = k;
    }
    return { baseKey, protKey };
  }

  getFireCookingState(st) {
    const rawCount = STRUCTURE_DEFS[st?.kind]?.rawSlots || 2;
    const pot = st?.slots?.pot, potDef = pot && CATALOG[pot.id];
    const isIronPot = Boolean(pot && potDef?.isCookingWare);
    const potWaterL = isIronPot ? (pot.waterLiters || 0) : 0;
    const potClean = isIronPot && pot.waterType === 'clean';
    const potDirty = isIronPot && pot.waterType === 'dirty';
    const potUsable = potClean || potDirty;
    const { baseKey, protKey } = this.findDishIngredients(st);
    if (isIronPot && potUsable && baseKey && protKey && potWaterL >= 0.25) {
      if (potDirty) return { mode: 'dish_wait_water', baseKey, protKey };
      return { mode: this.hasOutputSpaceFor(st, 'cooked_dish') ? 'dish' : 'dish_no_space', baseKey, protKey };
    }
    for (let i = 0; i < rawCount; i++) {
      const k = `raw_${i}`, it = st?.slots?.[k], def = it && CATALOG[it.id];
      if (!it || it.amount <= 0.0005 || !def?.canBoilInPot) continue;
      if (isIronPot && potUsable && potWaterL >= 0.095) {
        return { mode: potDirty ? 'boil_wait_water' : 'boil', boilKey: k };
      }
      if (it.id === 'rice') return { mode: 'rice_needs_pot', boilKey: k };
      if (it.id === 'potato') return { mode: 'potato_char', boilKey: k };
    }
    return { mode: 'idle' };
  }

  pourIntoStationPot(st, inventory) {
    const pot = st?.slots?.pot;
    const potDef = pot && CATALOG[pot.id];
    if (!pot || (!potDef?.canBoilOnFire && !potDef?.isCookingWare)) {
      return { ok: false, error: 'Поставьте кастрюлю или деревянную флягу в слот посуды!' };
    }
    if (potDef.cannotRefill) {
      return { ok: false, error: 'Сломанная фляга не держит новую воду — можно только забрать оставшуюся.' };
    }
    const maxL = potDef.maxLiters || 2.0;
    let freeL = Math.max(0, maxL - (pot.waterLiters || 0));
    if (freeL < 0.02) return { ok: false, error: `Ёмкость полна (${maxL} л).` };

    const flasks = inventory.findFlaskSlots(true).filter(f => (f.item.waterLiters || 0) > 0.01);
    if (!flasks.length) return { ok: false, error: 'Нет фляги или кастрюли с водой.' };
    flasks.sort((a, b) => (a.item.waterType === 'dirty' ? -1 : 1) - (b.item.waterType === 'dirty' ? -1 : 1));
    let total = 0;
    for (const fl of flasks) {
      if (freeL < 0.02) break;
      const take = Number(Math.min(freeL, fl.item.waterLiters).toFixed(2));
      if (take < 0.02) continue;
      if ((pot.waterLiters || 0) <= 0.01) { pot.waterType = fl.item.waterType; pot.boilProgressMin = 0; }
      else if (fl.item.waterType === 'dirty') pot.waterType = 'dirty';
      pot.waterLiters = Number(((pot.waterLiters || 0) + take).toFixed(2));
      pot.boilTargetMin = Number((pot.waterLiters * (CONFIG.COOKING.WATER_BOIL_MIN_PER_L || 15)).toFixed(1));
      fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - take).toFixed(2));
      if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
      freeL -= take; total += take;
    }
    return { ok: total > 0, liters: Number(total.toFixed(2)) };
  }

  takeFromStationPot(st, inventory) {
    const pot = st?.slots?.pot;
    if (!pot || (pot.waterLiters || 0) <= 0.01) return { ok: false, error: 'В посуде нет воды.' };
    const flasks = inventory.findFlaskSlots(true).filter(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
    if (!flasks.length) return { ok: false, error: 'Нет свободной фляги или кастрюли.' };
    let total = 0;
    for (const fl of flasks) {
      if ((pot.waterLiters || 0) <= 0.01) break;
      const take = Number(Math.min(Math.max(0, fl.def.maxLiters - (fl.item.waterLiters || 0)), pot.waterLiters).toFixed(2));
      if (take < 0.02) continue;
      if ((fl.item.waterLiters || 0) <= 0.01) fl.item.waterType = pot.waterType; else if (fl.item.waterType !== pot.waterType) fl.item.waterType = 'dirty';
      fl.item.waterLiters = Number(((fl.item.waterLiters || 0) + take).toFixed(2));
      const oldL = pot.waterLiters;
      pot.waterLiters = Number(Math.max(0, pot.waterLiters - take).toFixed(2));
      if (pot.waterLiters <= 0.01) { pot.waterLiters = 0; pot.waterType = 'none'; pot.boilProgressMin = 0; pot.boilTargetMin = 0; }
      else if (oldL > 0) { pot.boilProgressMin = Number(((pot.boilProgressMin || 0) * (pot.waterLiters / oldL)).toFixed(2)); pot.boilTargetMin = Number((pot.waterLiters * 15).toFixed(1)); }
      total += take;
    }
    return { ok: total > 0, liters: Number(total.toFixed(2)), waterType: pot.waterType };
  }

  updateCompostBin(st, gameHours) {
    const sp = st.slots?.spoiled, lv = st.slots?.leaves;
    if (!sp || sp.id !== 'spoiled_food' || sp.amount <= 0.001 || !lv || lv.id !== 'leaves' || lv.amount <= 0.001) return;
    const outObj = st.slots?.out;
    if (outObj && outObj.id !== 'compost') return;
    const freeOut = Math.max(0, 100 - (outObj?.amount || 0));
    if (freeOut <= 0.01) return;

    // 1 кг spoiled_food + 0.5 кг leaves -> 1.2 кг compost (0.5 кг spoiled / ч)
    const usedSpoiled = Math.min(0.5 * gameHours, sp.amount, lv.amount * 2.0, freeOut / 1.2);
    if (usedSpoiled <= 0.0005) return;

    const usedLeaves = usedSpoiled * 0.5;
    const madeCompost = usedSpoiled * 1.2;

    sp.amount = Number(Math.max(0, sp.amount - usedSpoiled).toFixed(4));
    if (sp.amount <= 0.0005) delete st.slots.spoiled;

    lv.amount = Number(Math.max(0, lv.amount - usedLeaves).toFixed(4));
    if (lv.amount <= 0.0005) delete st.slots.leaves;

    if (outObj) outObj.amount = Number((outObj.amount + madeCompost).toFixed(4));
    else st.slots.out = { id: 'compost', amount: Number(madeCompost.toFixed(4)) };
  }

  updateFireStation(st, gameHours, gameMinutes, skyInfo, windInfo, world) {
    this.syncFuelFields(st);
    if (!st.lit) return;
    if (st.kind === 'campfire' && (skyInfo?.rainLevel || 0) >= 2 && !this.canLightFireAt(st.x, st.y, skyInfo, windInfo, world).ok) { st.lit = false; return; }
    const fuelObj = st.slots.fuel;
    if (!fuelObj || fuelObj.amount <= 0.001) { st.lit = false; this.syncFuelFields(st); return; }

    const burnRateHr = fuelObj.id === 'coal' ? (CONFIG.CAMPFIRE.COAL_BURN_KG_PER_HOUR || 0.45) : fuelObj.id === 'wood_chips' ? (CONFIG.CAMPFIRE.CHIPS_BURN_KG_PER_HOUR || 1.25) : fuelObj.id === 'fuel' ? 0.35 : (CONFIG.CAMPFIRE.BURN_KG_PER_HOUR || 1.0);
    fuelObj.amount = Math.max(0, Number((fuelObj.amount - burnRateHr * gameHours).toFixed(4)));
    this.syncFuelFields(st);
    if (st.fuelKg <= 0.001) { st.lit = false; return; }

    const C = CONFIG.COOKING, rawCount = STRUCTURE_DEFS[st.kind]?.rawSlots || 3;
    const pot = st.slots.pot;
    const potDef = pot && CATALOG[pot.id];
    if (pot && (potDef?.canBoilOnFire || potDef?.isCookingWare) && (pot.waterLiters || 0) > 0.01 && pot.waterType === 'dirty') {
      const targetMin = pot.waterLiters * (C.WATER_BOIL_MIN_PER_L || 15);
      pot.boilTargetMin = Number(targetMin.toFixed(1));
      pot.boilProgressMin = (pot.boilProgressMin || 0) + gameMinutes;
      if (pot.boilProgressMin >= targetMin) {
        pot.waterType = 'clean';
        pot.boilProgressMin = targetMin;
        if (potDef.boilUsesMax) {
          const left = (pot.boilUsesLeft !== undefined ? pot.boilUsesLeft : potDef.boilUsesMax) - 1;
          pot.boilUsesLeft = Math.max(0, left);
          if (pot.boilUsesLeft <= 0) {
            st.slots.pot = {
              id: 'broken_flask',
              amount: 1,
              waterLiters: pot.waterLiters,
              waterType: 'clean',
            };
          }
        }
      }
    }

    const curPot = st.slots.pot, curPotDef = curPot && CATALOG[curPot.id];
    const isIronPot = Boolean(curPot && curPotDef?.isCookingWare);
    const potWaterL = isIronPot ? (curPot.waterLiters || 0) : 0;
    const potClean = isIronPot && curPot.waterType === 'clean';
    const potDirty = isIronPot && curPot.waterType === 'dirty';
    const potUsable = potClean || potDirty;
    const boilMinPerL = C.WATER_BOIL_MIN_PER_L || 15;
    const drainPot = (usedL) => {
      curPot.waterLiters = Number(Math.max(0, curPot.waterLiters - usedL).toFixed(3));
      if (curPot.waterLiters <= 0.01) {
        curPot.waterLiters = 0; curPot.waterType = 'none'; curPot.boilProgressMin = 0; curPot.boilTargetMin = 0;
      } else {
        curPot.boilTargetMin = Number((curPot.waterLiters * boilMinPerL).toFixed(1));
        curPot.boilProgressMin = Math.min(curPot.boilProgressMin || 0, curPot.boilTargetMin);
      }
    };

    const { baseKey: dBaseInit, protKey: dProtInit } = this.findDishIngredients(st);
    const hasDishPair = Boolean(dBaseInit && dProtInit);
    const holdForDish = Boolean(isIronPot && potUsable && hasDishPair && potWaterL >= 0.25 && (potDirty || !this.hasOutputSpaceFor(st, 'cooked_dish')));

    let didDishOrBoil = false;
    if (isIronPot && hasDishPair && potWaterL >= 0.25 && potClean && this.hasOutputSpaceFor(st, 'cooked_dish')) {
      didDishOrBoil = true;
      st.dishProgressMin = (st.dishProgressMin || 0) + gameMinutes;
      st.cookProgressMin = 0;
      const DISH_MIN = 10;
      while (st.dishProgressMin + 0.0001 >= DISH_MIN && (curPot.waterLiters || 0) >= 0.25 && this.hasOutputSpaceFor(st, 'cooked_dish')) {
        const pair = this.findDishIngredients(st);
        if (!pair.baseKey || !pair.protKey) break;
        const baseObj = st.slots[pair.baseKey], protObj = st.slots[pair.protKey];
        const baseTake = Number(Math.min(0.30, baseObj.amount).toFixed(3));
        const protTake = Number(Math.min(0.25, protObj.amount).toFixed(3));
        const waterTake = Number(Math.min(0.35, curPot.waterLiters).toFixed(3));
        const isRice = baseObj.id === 'rice' || baseObj.id === 'boiled_rice';
        const isFish = protObj.id === 'raw_fish' || protObj.id === 'cooked_fish';
        const baseKcalRate = baseObj.id === 'boiled_potato' ? 2450 : baseObj.id === 'potato' ? 2350 : baseObj.id === 'boiled_rice' ? 2300 : 2200;
        const protKcalRate = protObj.id === 'cooked_meat' ? 2950 : protObj.id === 'raw_meat' ? 2800 : protObj.id === 'cooked_fish' ? 2550 : 2400;
        const dishKcal = Math.round((baseTake * baseKcalRate + protTake * protKcalRate) * 1.12);
        const dishMl = Math.round(waterTake * 800 + baseTake * (isRice ? 350 : 150) + protTake * (isFish ? 180 : 120));
        const dishName = isRice ? (isFish ? 'Рис с рыбой' : 'Плов (рис, мясо)') : (isFish ? 'Уха (картофель, рыба)' : 'Рагу (картофель, мясо)');
        st.dishProgressMin = Math.max(0, st.dishProgressMin - DISH_MIN);
        baseObj.amount = Number((baseObj.amount - baseTake).toFixed(4));
        if (baseObj.amount <= 0.0005) delete st.slots[pair.baseKey];
        protObj.amount = Number((protObj.amount - protTake).toFixed(4));
        if (protObj.amount <= 0.0005) delete st.slots[pair.protKey];
        drainPot(waterTake);
        this.putIntoStationOutput(st, 'cooked_dish', 1, { dishKcal, dishMl, dishName });
      }
      const remPair = this.findDishIngredients(st);
      if (!remPair.baseKey || !remPair.protKey || (curPot.waterLiters || 0) < 0.25) st.dishProgressMin = 0;
    } else {
      st.dishProgressMin = 0;
    }

    if (!didDishOrBoil && !holdForDish && isIronPot && potClean && potWaterL >= 0.095) {
      const findBoilKey = () => {
        for (let i = 0; i < rawCount; i++) {
          const k = `raw_${i}`, it = st.slots[k], d = it && CATALOG[it.id];
          if (!it || it.amount <= 0.0005 || !d?.canBoilInPot) continue;
          const outId = it.id === 'rice' ? 'boiled_rice' : 'boiled_potato';
          if (this.hasOutputSpaceFor(st, outId)) return k;
        }
        return null;
      };
      let boilKey = findBoilKey();
      if (boilKey) {
        didDishOrBoil = true;
        st.cookProgressMin = (st.cookProgressMin || 0) + gameMinutes;
        while (boilKey && (curPot.waterLiters || 0) >= 0.005) {
          const raw = st.slots[boilKey], outId = raw.id === 'rice' ? 'boiled_rice' : 'boiled_potato';
          if (!this.hasOutputSpaceFor(st, outId)) break;
          const batchKg = Math.min(C.PORTION_KG || 0.1, raw.amount, curPot.waterLiters);
          const needMin = (batchKg / (C.PORTION_KG || 0.1)) * 2.5;
          if (st.cookProgressMin + 0.0001 < needMin) break;
          st.cookProgressMin = Math.max(0, st.cookProgressMin - needMin);
          const yieldMult = raw.id === 'rice' ? 1.2 : 1.0;
          this.putIntoStationOutput(st, outId, Number((batchKg * yieldMult).toFixed(3)));
          drainPot(batchKg);
          raw.amount = Number((raw.amount - batchKg).toFixed(4));
          if (raw.amount <= 0.0005) { delete st.slots[boilKey]; boilKey = findBoilKey(); }
        }
        if (!boilKey || (curPot.waterLiters || 0) < 0.095) st.cookProgressMin = 0;
      }
    }

    if (!didDishOrBoil && !holdForDish) {
      const potBlocksPotato = Boolean(isIronPot && potUsable && (curPot.waterLiters || 0) >= 0.095);
      const findDryKey = () => {
        for (let i = 0; i < rawCount; i++) {
          const k = `raw_${i}`, it = st.slots[k], d = it && CATALOG[it.id];
          if (!it || !d?.cookTo) continue;
          if (it.id === 'potato' && potBlocksPotato) continue;
          if (this.hasOutputSpaceFor(st, d.cookTo)) return k;
        }
        return null;
      };
      let foodKey = findDryKey();
      if (foodKey) {
        st.cookProgressMin = (st.cookProgressMin || 0) + gameMinutes;
        while (foodKey) {
          const raw = st.slots[foodKey], def = raw && CATALOG[raw.id];
          if (!raw || raw.amount <= 0.0005) { delete st.slots[foodKey]; break; }
          if (!def?.cookTo || !this.hasOutputSpaceFor(st, def.cookTo) || (raw.id === 'potato' && potBlocksPotato)) break;
          const batchKg = Math.min(C.PORTION_KG || 0.1, raw.amount), needMin = (batchKg / (C.PORTION_KG || 0.1)) * (C.PORTION_MINUTES || 2);
          if (st.cookProgressMin + 0.0001 < needMin) break;
          st.cookProgressMin = Math.max(0, st.cookProgressMin - needMin);
          this.putIntoStationOutput(st, def.cookTo, Number((batchKg * (def.cookYieldRatio ?? 0.9)).toFixed(3)));
          raw.amount = Number((raw.amount - batchKg).toFixed(4));
          if (raw.amount <= 0.0005) { delete st.slots[foodKey]; foodKey = findDryKey(); }
        }
      } else st.cookProgressMin = 0;
    }

    if (STRUCTURE_DEFS[st.kind]?.canSmelt && st.slots.fuel?.id === 'coal') {
      const fRecs = REGISTRY.list('furnaceRecipes');
      let oreKey = null, rec = null;
      for (let i = 0; i < rawCount; i++) { const k = `raw_${i}`, it = st.slots[k], r = it && fRecs.find(x => x.input === it.id); if (r && this.hasOutputSpaceFor(st, r.output)) { oreKey = k; rec = r; break; } }
      if (oreKey && rec) {
        st.smeltProgressMin = (st.smeltProgressMin || 0) + gameMinutes;
        while (oreKey && rec && st.slots.fuel?.id === 'coal' && st.slots.fuel.amount > 0.001) {
          const ore = st.slots[oreKey];
          if (!ore || ore.amount <= 0.0005) { delete st.slots[oreKey]; break; }
          if (!this.hasOutputSpaceFor(st, rec.output)) break;
          const batchOut = Math.min(0.1, ore.amount / (rec.orePerIngot || 1.5), st.slots.fuel.amount / (rec.coalPerIngot || 0.5));
          if (batchOut <= 0.001) break;
          const needMin = (batchOut / (rec.amount || 1.0)) * (rec.gameMinutes || 25);
          if (st.smeltProgressMin + 0.0001 < needMin) break;
          st.smeltProgressMin = Math.max(0, st.smeltProgressMin - needMin);
          ore.amount = Number(Math.max(0, ore.amount - batchOut * (rec.orePerIngot || 1.5)).toFixed(4));
          st.slots.fuel.amount = Number(Math.max(0, st.slots.fuel.amount - batchOut * (rec.coalPerIngot || 0.5)).toFixed(4));
          this.putIntoStationOutput(st, rec.output, Number(batchOut.toFixed(3)));
          this.syncFuelFields(st);
          if (ore.amount <= 0.001) {
            delete st.slots[oreKey]; oreKey = null; rec = null;
            for (let i = 0; i < rawCount; i++) { const k = `raw_${i}`, it = st.slots[k], r = it && fRecs.find(x => x.input === it.id); if (r && this.hasOutputSpaceFor(st, r.output)) { oreKey = k; rec = r; break; } }
          }
        }
      } else st.smeltProgressMin = 0;
    }
  }

  getBioCatalogFor(st) {
    const type = STRUCTURE_DEFS[st.kind]?.bioStationType;
    if (type === 'crop') {
      return REGISTRY.list('crops').map(c => ({ id: c.id, name: c.name, iconKey: c.iconKey, growHours: c.growHours, restsAtNight: true, outputId: c.output, outputAmt: Number(((c.yieldKg[0] + c.yieldKg[1]) * 0.75).toFixed(2)) }));
    }
    if (type === 'bio') {
      const mList = REGISTRY.list('mushrooms').map(m => ({ id: m.id, name: `${m.name} (0% света)`, iconKey: m.iconKey, growHours: m.growHours, restsAtNight: false, outputId: m.output, outputAmt: Number(((m.yieldKg[0] + m.yieldKg[1]) * 0.65).toFixed(2)) }));
      const eOut = { cryo_bloom: ['coolant', 1.5], toxo_vine: ['refined_reagent', 1], acid_fern: ['bio_rare', 1], rad_fern: ['bio_exotic', 1] };
      const eList = REGISTRY.list('exoticPlants').map(e => ({ id: e.id, name: `${e.name} (экзотика)`, iconKey: e.iconKey, growHours: e.growHours, restsAtNight: false, outputId: eOut[e.id]?.[0] || 'refined_reagent', outputAmt: eOut[e.id]?.[1] || 1 }));
      return [...mList, ...eList];
    }
    if (type === 'crystal') {
      const cOut = { cryo_crystal: ['coolant', 3.0], thermo_crystal: ['sulfur', 4.0], energy_crystal: ['energy_crystal', 1] };
      return REGISTRY.list('crystals').map(cr => ({ id: cr.id, name: cr.name, iconKey: cr.iconKey, growHours: cr.growHours, restsAtNight: false, outputId: cOut[cr.id]?.[0] || 'energy_crystal', outputAmt: cOut[cr.id]?.[1] || 1 }));
    }
    return [];
  }

  updateBioStation(st, gameHours, hourOfDay = 12) {
    const def = STRUCTURE_DEFS[st.kind];
    if (!def?.bioStationType || !st.bioTargetId || st.bioReadyLoot) return;
    const entry = this.getBioCatalogFor(st).find(x => x.id === st.bioTargetId);
    if (!entry) return;
    const powered = Boolean(st.powered && st.enabled !== false), hasFeed = (st.bioFeedKg || 0) > 0.01;
    if (!powered || (def.bioStationType !== 'crop' && !hasFeed)) {
      if (def.bioStationType === 'bio' || def.bioStationType === 'crystal') {
        st.bioFailHours = (st.bioFailHours || 0) + gameHours;
        if (st.bioFailHours >= (def.bioStationType === 'bio' ? 4 : 6)) {
          st.bioReadyLoot = def.bioStationType === 'bio' ? { id: 'slime', amount: 0.6, spoiled: true } : { id: 'stone', amount: 2.0, spoiled: true };
          st.bioProgressPct = 0; st.bioFailHours = 0;
        }
      }
      return;
    }
    st.bioFailHours = Math.max(0, (st.bioFailHours || 0) - gameHours);
    const L = CONFIG.LIGHT || { CROP_REST_START_HOUR: 19, CROP_REST_END_HOUR: 5 };
    if (entry.restsAtNight && (hourOfDay >= L.CROP_REST_START_HOUR || hourOfDay < L.CROP_REST_END_HOUR)) return;

    const speedMult = def.bioStationType === 'crop' ? (hasFeed ? 2.6 : 2.0) : 1.0;
    if (hasFeed) st.bioFeedKg = Math.max(0, Number((st.bioFeedKg - (def.bioStationType === 'crop' ? 0.06 : 0.05) * gameHours).toFixed(3)));
    st.bioProgressPct = Math.min(100, Number(((st.bioProgressPct || 0) + (100 / Math.max(1, entry.growHours)) * speedMult * gameHours).toFixed(2)));
    if (st.bioProgressPct >= 100) st.bioReadyLoot = { id: entry.outputId, amount: entry.outputAmt, spoiled: false };
  }

  getActiveStorageTier(st) {
    const stDef = STRUCTURE_DEFS[st.kind];
    if (!stDef?.preservesTier) return 'none';
    const ok = Boolean(st.powered && st.enabled !== false && (!stDef.reagentId || (st.reagentKg || 0) > 0.01));
    return ok ? stDef.preservesTier : 'none';
  }

  updateStorageSpoilage(st, gameHours, ambientTemp, envOpts = {}) {
    const stDef = STRUCTURE_DEFS[st.kind];
    if (!stDef?.storageSlots || !st.slots) return;
    if (stDef.reagentId && st.powered && st.enabled !== false && (st.reagentKg || 0) > 0) {
      st.reagentKg = Math.max(0, Number((st.reagentKg - (stDef.reagentKgPerHr || 0.04) * gameHours).toFixed(3)));
    }
    const storageTier = this.getActiveStorageTier(st);
    const opts = { ...envOpts, storageTier };
    for (const [k, obj] of Object.entries(st.slots)) {
      if (!obj) continue;
      const def = CATALOG[obj.id];
      if (!def) continue;
      if (def.isFreezeCapsule && obj.capsuleSlots) {
        const capActive = obj.active !== false && (obj.chargeEu ?? 0) > 0.01 && (obj.coolantCharge ?? 0) > 0.01;
        for (const [ck, sub] of Object.entries(obj.capsuleSlots)) {
          if (!sub) continue;
          if (capActive && !CATALOG[sub.id]?.isCanned) continue;
          const r = advanceItemSpoilage(sub, gameHours, ambientTemp, { ...opts, isFreezeCapsule: capActive });
          if (r.spoiled) obj.capsuleSlots[ck] = r.replacement;
        }
        continue;
      }
      const res = advanceItemSpoilage(obj, gameHours, ambientTemp, opts);
      if (res.spoiled) st.slots[k] = res.replacement;
    }
  }

  updateStructures(gameDt, skyInfo = null, windInfo = null, world = null, time = null) {
    const gameHours = gameDt / 3600, gameMinutes = gameDt / 60;
    if (gameHours <= 0) return;
    const rainRate = CONFIG.WATER.RAIN_FILL_L_PER_HR[skyInfo?.rainLevel || 0] || 0;
    const hourOfDay = time?.hourOfDay ?? 12;

    for (const s of this.structures) {
      if (!s.built) continue;
      if (s.kind === 'campfire' || s.kind === 'furnace') this.updateFireStation(s, gameHours, gameMinutes, skyInfo, windInfo, world);
      else if (s.kind === 'compost_bin') this.updateCompostBin(s, gameHours);
      else if (s.kind === 'coal_generator') this.syncFuelFields(s);
      else if (s.kind === 'wooden_barrel' && s.hasFunnel && rainRate > 0) {
        const maxL = getWaterTankMaxLiters(s);
        if (s.waterLiters < maxL) {
          s.waterType = 'dirty';
          s.waterLiters = Math.min(maxL, Number((s.waterLiters + rainRate * gameHours).toFixed(3)));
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
        if (s.wallModules?.length) {
          const smpM = world?.getBiomeSampleFast ? world.getBiomeSampleFast(s.x, s.y, hourOfDay, s) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, hourOfDay) : { tempOffset: 0, isExtreme: false });
          const ambM = time ? time.getAmbientTemp(smpM.tempOffset || 0, smpM.isExtreme) : (18 + (smpM.tempOffset || 0));
          const areaScale = (s.radius * s.radius) / Math.pow(CONFIG.DOME?.BASE_AREA_RADIUS_M || 3.0, 2);
          const insul = s.kind === 'composite_dome' ? 0.25 : 1.0;
          this.getDomeModuleClimateInfo(s, ambM);
          for (const m of s.wallModules) {
            if (!m.activeNow) continue;
            const dT = Math.abs((m.targetTemp ?? s.targetTemp ?? 21) - ambM);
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
      } else if (s.kind === 'cryo_pod' && s.cryoActive) {
        s.cryoStopReason = '';
        if (!s.powered) { s.cryoActive = false; s.cryoStopReason = 'Отключилось питание EU!'; }
        else if ((s.coolantKg || 0) <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился Хладагент!'; }
        else if ((s.bioExoticStock || 0) <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился экзотический биоматериал!'; }
        else {
          s.coolantKg = Math.max(0, Number(((s.coolantKg || 0) - (0.015 / 24) * gameHours).toFixed(5)));
          s.bioExoticStock = Math.max(0, Number(((s.bioExoticStock || 0) - (1 / 720) * gameHours).toFixed(5)));
          if (s.coolantKg <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился Хладагент!'; }
          else if (s.bioExoticStock <= 0.001) { s.cryoActive = false; s.cryoStopReason = 'Закончился экзотический биоматериал!'; }
        }
      } else if (s.kind === 'survival_pod') {
        const smp = world?.getBiomeSampleFast ? world.getBiomeSampleFast(s.x, s.y, hourOfDay, s) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(s.x, s.y, hourOfDay) : { tempOffset: 0, dustLevel: 0, toxLevel: 0, acidLevel: 0 });
        const ext = Math.abs(smp.tempOffset || 0) >= 15, dirty = (smp.dustLevel || 0) > 0 || (smp.toxLevel || 0) > 0 || (smp.acidLevel || 0) > 0;
        if (s.powered) s.podEnergyEu = Math.min(3000, (s.podEnergyEu || 0) + 180 * gameHours);
        else if (s.podEnergyEu > 0) s.podEnergyEu = Math.max(0, Number((s.podEnergyEu - (ext ? 90 : 35) * gameHours).toFixed(1)));
        if (ext && (s.coolantKg || 0) > 0) s.coolantKg = Math.max(0, Number((s.coolantKg - 0.18 * gameHours).toFixed(3)));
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
            if (cfg.by) { s.hopper = s.hopper || {}; s.hopper[cfg.by] = Number(((s.hopper[cfg.by] || 0) + proc * cfg.k).toFixed(3)); s.hopperKg = Number(Object.values(s.hopper).reduce((a, b) => a + b, 0).toFixed(2)); }
          }
        }
      } else if (s.kind === 'pumpjack' && s.enabled !== false && s.powered && (s.oilLiters || 0) < 100) {
        s.oilLiters = Math.min(100, Number(((s.oilLiters || 0) + 6 * gameHours).toFixed(3)));
      } else if (s.kind === 'oil_refinery' && s.enabled !== false && s.powered && s.waterType === 'clean' && (s.waterLiters || 0) >= 0.02 && (s.oilLiters || 0) >= 0.02 && (s.fuelLiters || 0) < 100) {
        const use = Math.min(s.oilLiters, s.waterLiters * 2, 8 * gameHours);
        if (use > 0.002) {
          s.oilLiters = Number(Math.max(0, s.oilLiters - use).toFixed(3));
          s.waterLiters = Number(Math.max(0, s.waterLiters - use * 0.5).toFixed(3));
          if (s.waterLiters <= 0.01) { s.waterLiters = 0; s.waterType = 'none'; }
          s.fuelLiters = Math.min(100, Number(((s.fuelLiters || 0) + use * 0.75).toFixed(3)));
          s.hopper = s.hopper || {}; s.hopper.polymer_resin = Number(((s.hopper.polymer_resin || 0) + use * 0.35).toFixed(3));
          s.hopperKg = Number(Object.values(s.hopper).reduce((a, b) => a + b, 0).toFixed(2));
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

  getLocalTempAtStructure(st, world = null, time = null) {
    const dome = this.getDomeContaining(st.x, st.y);
    if (dome && dome.powered && dome.climateOn) return dome.targetTemp ?? 21;
    const smp = world?.getBiomeSampleFast ? world.getBiomeSampleFast(st.x, st.y, time?.hourOfDay ?? 12, st) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(st.x, st.y, time?.hourOfDay ?? 12) : { tempOffset: 0, isExtreme: false });
    return time ? time.getAmbientTemp(smp.tempOffset || 0, smp.isExtreme) : (18 + (smp.tempOffset || 0));
  }

  getComputeNodeMetrics(st, localTemp = 20) {
    const spec = st?.cpuType ? CPU_SPECS[st.cpuType] : null;
    const count = Math.max(0, Math.floor(st?.cpuCount || 0));
    const rawHz = spec ? count * spec.hz : 0;
    const heatW = spec ? count * spec.heatW : 0;

    // 1. Воздушное охлаждение (в Вечной мерзлоте/Тундре намного мощнее!)
    const airCapW = Math.max(12, Math.round(45 + Math.max(0, 24 - localTemp) * 4.8 - Math.max(0, localTemp - 28) * 1.4));
    // 2. Водяное охлаждение (чистая вода)
    const waterReady = Boolean(st.hasWaterCooling && st.coolingLevel === 'water' && (st.waterLiters || 0) > 0.02);
    const waterCapW = 450 + Math.round(Math.max(0, 24 - localTemp) * 3.5);
    // 3. Хладагентное охлаждение (Хладагент + 25 EU/с)
    const cryoReady = Boolean(st.hasCryoCooling && st.coolingLevel === 'cryo' && (st.coolantKg || 0) > 0.02);
    const cryoCapW = 2800 + Math.round(Math.max(0, 24 - localTemp) * 6.0);

    let activeCooling = 'air', coolingCapW = airCapW, extraCoolingEu = 0;
    if (cryoReady) { activeCooling = 'cryo'; coolingCapW = cryoCapW; extraCoolingEu = 25; }
    else if (waterReady) { activeCooling = 'water'; coolingCapW = waterCapW; }

    const baseEu = st.kind === 'research_computer' ? 10 : 2;
    const demandEu = count > 0 || st.kind === 'research_computer' ? (baseEu + (spec ? count * spec.euPerSec : 0) + extraCoolingEu) : 0;
    const throttleRatio = heatW <= 0 ? 1 : Math.min(1, coolingCapW / heatW);
    const effectiveHz = st.powered ? Math.floor(rawHz * throttleRatio) : 0;
    const overheated = heatW > coolingCapW + 0.1;

    const metrics = {
      localTemp: Number(localTemp.toFixed(1)), count, spec, rawHz, effectiveHz, heatW,
      activeCooling, coolingCapW, airCapW, waterCapW, cryoCapW,
      throttleRatio: Number(throttleRatio.toFixed(3)), throttlePct: Math.round(throttleRatio * 100),
      overheated, demandEu: Number(demandEu.toFixed(1)),
    };
    st.computeMetrics = metrics;
    return metrics;
  }

  updateComputeCooling(st, gameHours, world, time) {
    if (!st.powered || (st.cpuCount || 0) <= 0) return;
    const localT = this.getLocalTempAtStructure(st, world, time);
    const m = this.getComputeNodeMetrics(st, localT);
    if (m.activeCooling === 'water' && m.heatW > 0) {
      const useL = (m.heatW / 100) * 0.45 * gameHours;
      st.waterLiters = Math.max(0, Number(((st.waterLiters || 0) - useL).toFixed(3)));
      if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; }
    } else if (m.activeCooling === 'cryo' && m.heatW > 0) {
      const useKg = (m.heatW / 400) * 0.18 * gameHours;
      st.coolantKg = Math.max(0, Number(((st.coolantKg || 0) - useKg).toFixed(3)));
    }
  }

  installCoolingUpgrade(st, mode, inventory) {
    const upg = COOLING_UPGRADES[mode];
    if (!upg || !STRUCTURE_DEFS[st?.kind]?.isComputeNode) return { ok: false, error: 'Недоступно.' };
    if ((mode === 'water' && st.hasWaterCooling) || (mode === 'cryo' && st.hasCryoCooling)) return { ok: false, error: 'Уже установлено.' };
    if (!inventory.consumeIngredients(upg.ingredients)) return { ok: false, error: 'Недостаточно материалов для модуля охлаждения!' };
    if (mode === 'water') st.hasWaterCooling = true;
    if (mode === 'cryo') st.hasCryoCooling = true;
    st.coolingLevel = mode;
    for (const [id, amount] of Object.entries(upg.ingredients)) st.invested.push({ id, amount, tag: `cool_${mode}` });
    return { ok: true, name: upg.name };
  }

  getBaseResearchCapsules(computerSt) {
    if (!computerSt?.built) return [];
    return this.getBaseStructures(computerSt).filter(s => s.built && s.kind === 'research_capsule');
  }

  updateCargoDronePad(pad, gameDt) {
    if (!pad.powered || !pad.targetPadId || pad.enabled === false) return;
    const target = this.findById(pad.targetPadId);
    if (!target?.built || target.kind !== 'cargo_drone_pad' || target.id === pad.id) return;

    if (pad.cargoInFlight) {
      pad.cargoFlightTimerSec = Math.max(0, (pad.cargoFlightTimerSec || 0) - gameDt);
      if (pad.cargoFlightTimerSec <= 0) {
        const cargo = pad.cargoInFlight;
        let delivered = false;
        for (let i = 0; i < 25; i++) {
          const o = target.slots[`s_${i}`];
          if (o && o.id === cargo.id && CATALOG[cargo.id]?.unit === 'кг') { o.amount = Number((o.amount + cargo.amount).toFixed(4)); delivered = true; break; }
        }
        if (!delivered) {
          for (let i = 0; i < 25; i++) if (!target.slots[`s_${i}`]) { target.slots[`s_${i}`] = { ...cargo }; delivered = true; break; }
        }
        if (delivered) pad.cargoInFlight = null;
      }
      return;
    }

    for (let i = 0; i < 25; i++) {
      const k = `s_${i}`, obj = pad.slots[k];
      if (!obj || obj.amount <= 0.001) continue;
      pad.cargoInFlight = { ...obj };
      delete pad.slots[k];
      const distM = Math.max(10, Math.hypot(target.x - pad.x, target.y - pad.y));
      pad.cargoFlightTimerSec = Math.max(60, Math.round((distM / (50 / 3.6)) * (CONFIG.GAME_TIME_SCALE || 12)));
      break;
    }
  }

  updateAutoResearchNodes(gameDt, research, powerGrid, world, time, onLog = null) {
    const gameMin = gameDt / 60;
    if (gameMin <= 0) return;
    const autoEff = research.getAutoResearchEfficiency();

    for (const st of this.structures) {
      if (!st.built || !st.activeAutoResearchId) continue;
      const isAi = st.kind === 'ai_core', isPc = st.kind === 'research_computer';
      if (!isAi && !isPc) continue;

      const bpId = st.activeAutoResearchId, node = research.getNode(bpId);
      if (!node || research.isUnlocked(bpId)) { st.activeAutoResearchId = null; st.autoPauseReason = ''; continue; }

      const effMult = isAi ? 1.0 : autoEff;
      if (effMult <= 0 || !st.powered) { st.autoPauseReason = !st.powered ? 'Нет EU' : 'Нет Автоисследования'; continue; }

      const cl = powerGrid.getComputeClusterFor(st, this, world, time);
      const minHz = node.minHz || 1;
      if (cl.effectiveHz < minHz) { st.autoPauseReason = `Нужно ≥ ${minHz} Бит/сек (есть ${cl.effectiveHz})`; continue; }

      const caps = this.getBaseResearchCapsules(st);
      if (!caps.length) { st.autoPauseReason = 'Нет Исслед. капсулы в базе'; continue; }

      st.autoByteAcc = (st.autoByteAcc || 0) + gameMin;
      const wholeMins = Math.floor(st.autoByteAcc);
      if (wholeMins < 1) continue;
      st.autoByteAcc -= wholeMins;

      const wantBytes = Math.max(1, Math.floor(cl.effectiveHz * effMult)) * wholeMins;
      const res = research.advanceComputerResearchStep(bpId, wantBytes, caps);
      if (res.finished) {
        st.activeAutoResearchId = null; st.autoPauseReason = ''; st.autoByteAcc = 0;
        onLog?.(`${isAi ? 'ИИ-Ядро' : 'Автоисследование'}: изучена технология «${node.name}»!`);
      } else if (res.paused) {
        const mName = CATALOG[res.missingId]?.name || res.missingId || 'ресурс';
        st.autoPauseReason = `Пауза: нет «${mName}» в капсуле`;
      } else {
        st.autoPauseReason = '';
      }
    }
  }

  decontaminateInventory(st, inventory) {
    if (!st?.built || st.kind !== 'decon_station') return { ok: false, error: 'Станция не построена.' };
    if (!st.powered) return { ok: false, error: 'Станции дезактивации нужно 18 EU/с!' };
    if (st.waterType !== 'clean' || (st.waterLiters || 0) < 0.5) return { ok: false, error: 'Залейте Чистую воду (≥0.5 л)!' };
    let cleaned = 0;
    for (const obj of Object.values(inventory.slots)) {
      if (!obj || !(obj.radLevel > 0) || st.waterLiters < 0.5) continue;
      delete obj.radLevel; st.waterLiters = Number(Math.max(0, st.waterLiters - 0.5).toFixed(2)); cleaned++;
    }
    if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; }
    return cleaned > 0 ? { ok: true, cleaned } : { ok: false, error: 'В инвентаре нет радиоактивных предметов.' };
  }

  placeTunnelProjection(domeA, domeB) {
    if (!domeA?.built || !domeB?.built || domeA.kind !== 'dome' || domeB.kind !== 'dome' || domeA.id === domeB.id) return { ok: false, error: 'Выберите два разных построенных купола!' };
    if (this.tunnels.some(t => (t.fromDomeId === domeA.id && t.toDomeId === domeB.id) || (t.fromDomeId === domeB.id && t.toDomeId === domeA.id))) return { ok: false, error: 'Эти купола уже соединены тоннелем.' };
    const gapM = Math.hypot(domeB.x - domeA.x, domeB.y - domeA.y) - domeA.radius - domeB.radius;
    if (gapM > 18) return { ok: false, error: `Слишком далеко между стенами (${gapM.toFixed(1)} м, макс. 18 м).` };
    const angA = Math.atan2(domeB.y - domeA.y, domeB.x - domeA.x), angB = angA + Math.PI;
    const ax = domeA.x + Math.cos(angA) * domeA.radius, ay = domeA.y + Math.sin(angA) * domeA.radius;
    const bx = domeB.x + Math.cos(angB) * domeB.radius, by = domeB.y + Math.sin(angB) * domeB.radius;
    const lengthM = Math.max(1.5, Number(Math.hypot(bx - ax, by - ay).toFixed(1)));
    const tunnel = { id: `tun_${tunnelSeq++}`, fromDomeId: domeA.id, toDomeId: domeB.id, angA, angB, ax, ay, bx, by, lengthM, widthM: 1.6, built: false, needIronKg: Number((lengthM * 0.8).toFixed(1)), needChitinKg: Number((lengthM * 0.3).toFixed(1)), climateOn: true, targetTemp: 21, lightOn: true };
    this.tunnels.push(tunnel);
    return { ok: true, tunnel };
  }

  findTunnelById(id) { return this.tunnels.find(t => t.id === id) || null; }

  buildTunnel(tunnelId, inventory) {
    const t = this.findTunnelById(tunnelId);
    if (!t || t.built) return { ok: false, error: 'Тоннель уже построен.' };
    if (!inventory.consumeIngredients({ iron_ingot: t.needIronKg, chitin: t.needChitinKg })) return { ok: false, error: `Нужно: ${t.needIronKg} кг железа и ${t.needChitinKg} кг хитина.` };
    t.built = true;
    const dA = this.findById(t.fromDomeId), dB = this.findById(t.toDomeId);
    if (dA && !dA.entrances.some(a => angleDiff(a, t.angA) < 0.35)) dA.entrances.push(t.angA);
    if (dB && !dB.entrances.some(a => angleDiff(a, t.angB) < 0.35)) dB.entrances.push(t.angB);
    return { ok: true, tunnel: t };
  }

  removeTunnel(tunnelId, inventory, world, currentGameHour, playerPos) {
    const idx = this.tunnels.findIndex(t => t.id === tunnelId);
    if (idx === -1) return null;
    const t = this.tunnels[idx];
    if (t.built && inventory) {
      for (const [id, amt] of [['iron_ingot', Number((t.needIronKg * 0.8).toFixed(1))], ['chitin', Number((t.needChitinKg * 0.8).toFixed(1))]]) {
        if (amt > 0.05 && !inventory.addItem(id, amt)) world?.addLootDrop({ x: playerPos.x, y: playerPos.y, kind: 'loose', entries: [{ id, amount: amt }], createdHour: currentGameHour });
      }
    }
    this.tunnels.splice(idx, 1);
    return t;
  }

  getTunnelContaining(x, y) {
    for (const t of this.tunnels) {
      if (!t.built) continue;
      const ex = t.bx - t.ax, ey = t.by - t.ay, proj = ((x - t.ax) * ex + (y - t.ay) * ey) / (ex * ex + ey * ey || 1);
      if (proj < -0.08 || proj > 1.08) continue;
      const cx = t.ax + ex * Math.max(0, Math.min(1, proj)), cy = t.ay + ey * Math.max(0, Math.min(1, proj));
      if (Math.hypot(x - cx, y - cy) <= t.widthM * 0.5 + 0.15) return t;
    }
    return null;
  }

  getDomeContaining(x, y) { for (const s of this.structures) if (s.built && isDomeKind(s.kind) && Math.hypot(x - s.x, y - s.y) <= s.radius - 0.15) return s; return null; }

  isInStormShield(x, y) {
    for (const s of this.structures) {
      if (s.built && s.kind === 'storm_shield' && s.powered && s.enabled !== false) {
        if (Math.hypot(x - s.x, y - s.y) <= (STRUCTURE_DEFS.storm_shield?.shieldRadiusM || 28)) return s;
      }
    }
    return null;
  }

  isProtectedFromWindAndStorm(x, y, windAngleRad = null) {
    if (this.getDomeContaining(x, y) || this.getTunnelContaining(x, y) || this.isInStormShield(x, y)) return { protected: true, windReduction: 1.0 };
    let bestRed = 0;
    for (const s of this.structures) {
      if (!s.built) continue;
      const def = STRUCTURE_DEFS[s.kind];
      if (!def?.windBlockRadius) continue;
      const r = def.windBlockRadius || 10.0, dx = x - s.x, dy = y - s.y, d = Math.hypot(dx, dy);
      if (d > r) continue;
      if (d <= 2.2 || windAngleRad === null) { bestRed = Math.max(bestRed, def.windReduction || 0.85); continue; }
      const wx = Math.cos(windAngleRad), wy = Math.sin(windAngleRad), wallRad = ((s.rotationDeg || 0) * Math.PI) / 180;
      const cross = Math.abs(-Math.sin(wallRad) * wx + Math.cos(wallRad) * wy);
      if (d <= 2.2 + (r - 2.2) * Math.max(0.15, cross) && ((dx / d) * wx + (dy / d) * wy) >= 0.15) {
        bestRed = Math.max(bestRed, Number(((def.windReduction || 0.85) * Math.max(0.45, cross)).toFixed(2)));
      }
    }
    return { protected: bestRed >= 0.35, windReduction: bestRed };
  }

  getEnvironmentEffectsAt(x, y, ambientTemp, windAngleRad = null) {
    const C = CONFIG.CAMPFIRE, L = CONFIG.LIGHT || { CAMPFIRE_MAX_LIGHT: 0.45, LAMP_MAX_LIGHT: 0.50, UV_LAMP_MAX_LIGHT: 1.00 };
    let tempBonus = 0, lightBonus = 0, standingOnFire = false, overrideTemp = null, inDome = null, airPurified = false, underCanopy = false;
    const windProt = this.isProtectedFromWindAndStorm(x, y, windAngleRad);

    for (const s of this.structures) {
      if (!s.built) continue;
      const def = STRUCTURE_DEFS[s.kind], dist = Math.hypot(x - s.x, y - s.y);
      if ((s.kind === 'campfire' || s.kind === 'furnace') && s.lit && s.fuelKg > 0) {
        if (s.kind === 'campfire' && dist < C.BURN_CONTACT_RADIUS_M) { standingOnFire = true; tempBonus += 26; lightBonus = Math.max(lightBonus, L.CAMPFIRE_MAX_LIGHT); }
        else {
          if (dist <= C.HEAT_RADIUS_M) { const t = 1 - dist / C.HEAT_RADIUS_M; tempBonus += 24 * t * t; }
          if (dist <= C.LIGHT_RADIUS_M) lightBonus = Math.max(lightBonus, Math.min(L.CAMPFIRE_MAX_LIGHT, (1 - dist / C.LIGHT_RADIUS_M) * 0.72));
        }
      } else if (def?.isCanopy) { if (dist <= (def.shelterRadius || s.radius + 0.2)) underCanopy = true; }
      else if (s.kind === 'electric_lamp' && s.lampOn && s.powered && dist <= CONFIG.ENERGY.LAMP_LIGHT_RADIUS_M) lightBonus = Math.max(lightBonus, Math.min(L.LAMP_MAX_LIGHT, (1 - dist / CONFIG.ENERGY.LAMP_LIGHT_RADIUS_M) * 0.85));
      else if (s.kind === 'uv_lamp' && s.lampOn && s.powered && dist <= (CONFIG.ENERGY.UV_LAMP_LIGHT_RADIUS_M || 5.5)) lightBonus = Math.max(lightBonus, Math.min(L.UV_LAMP_MAX_LIGHT, (1 - dist / 5.5) * 1.65));
      else if (s.kind === 'storm_shield' && s.powered && s.enabled !== false && dist <= (def?.shieldRadiusM || 28)) {
        underCanopy = true;
      } else if (isDomeKind(s.kind) && dist <= s.radius - 0.15) {
        inDome = s;
        if (s.powered && s.lightOn) lightBonus = Math.max(lightBonus, L.LAMP_MAX_LIGHT);
        const modClim = this.getDomeModuleClimateInfo(s, ambientTemp);
        overrideTemp = modClim.overrideTemp !== null ? modClim.overrideTemp : ((s.powered && s.climateOn) ? (s.targetTemp ?? 21) : Math.max(12, Math.min(34, ambientTemp)));
        if (s.powered && s.hasVentilation && s.ventOn && (s.filterIntegrity || 0) > 0) airPurified = true;
      } else if (s.kind === 'survival_pod' && dist <= s.radius && (s.powered || (s.podEnergyEu || 0) > 10)) {
        inDome = s; lightBonus = Math.max(lightBonus, L.LAMP_MAX_LIGHT); overrideTemp = 21;
        if ((s.filterIntegrity || 0) > 0) airPurified = true;
      }
    }

    if (!inDome) {
      const tun = this.getTunnelContaining(x, y);
      if (tun) {
        const dA = this.findById(tun.fromDomeId), dB = this.findById(tun.toDomeId), tp = Boolean(dA?.powered || dB?.powered);
        inDome = tun;
        if (tp && tun.lightOn) lightBonus = Math.max(lightBonus, L.LAMP_MAX_LIGHT);
        overrideTemp = (tp && tun.climateOn) ? (tun.targetTemp ?? 21) : Math.max(12, Math.min(34, ambientTemp));
        if (tp && (dA?.hasVentilation || dB?.hasVentilation)) airPurified = true;
      }
    }

    return { tempBonus: Math.min(75, tempBonus), lightBonus: Number(lightBonus.toFixed(3)), standingOnFire, overrideTemp, inDome, airPurified, underCanopy, windReduction: windProt.windReduction, protectedFromStorm: windProt.protected };
  }

  constrainMovementByDomes(oldX, oldY, newX, newY) {
    let rx = newX, ry = newY;
    const doorHalfArc = CONFIG.DOME?.DOOR_HALF_ARC ?? 0.34;
    for (const s of this.structures) {
      if (!s.built || !isDomeKind(s.kind)) continue;
      const oldD = Math.hypot(oldX - s.x, oldY - s.y), newD = Math.hypot(rx - s.x, ry - s.y), wallR = s.radius;
      if (!((oldD < wallR - 0.2 && newD >= wallR - 0.25) || (oldD > wallR + 0.2 && newD <= wallR + 0.25))) continue;
      const angle = Math.atan2(ry - s.y, rx - s.x);
      if (!(s.entrances || [Math.PI / 2]).some(da => angleDiff(angle, da) <= doorHalfArc)) {
        const clR = oldD < wallR ? wallR - 0.28 : wallR + 0.28;
        rx = s.x + Math.cos(angle) * clR; ry = s.y + Math.sin(angle) * clR;
      }
    }
    return { x: rx, y: ry };
  }

  applyBarrelUpgrade(barrel, key = 'funnel') { const u = getBarrelUpgradeDef(barrel, key); if (!u?.available) return null; barrel.hasFunnel = true; return { key: 'funnel' }; }

  removeBarrelUpgrade(barrel, key = 'funnel', { inventory, world, currentGameHour } = {}) {
    const u = getBarrelUpgradeDef(barrel, key);
    if (!u?.removable) return null;
    barrel.hasFunnel = false;
    const refunded = [];
    for (const [id, amt] of Object.entries(u.ingredients)) {
      const c = CATALOG[id], back = (c && (c.unit === 'шт' || c.unit === 'м')) ? Math.max(1, Math.floor(amt * 0.8)) : Number((amt * 0.8).toFixed(2));
      if (back > 0 && inventory) { if (!inventory.addItem(id, back)) world?.addLootDrop({ x: barrel.x, y: barrel.y, kind: 'loose', entries: [{ id, amount: back }], createdHour: currentGameHour }); refunded.push({ id, amount: back }); }
    }
    return { key: 'funnel', refunded };
  }

  applyDomeUpgrade(dome, upgradeKey, opts = {}) {
    const u = getDomeUpgradeDef(dome, upgradeKey);
    if (!u?.available) return null;
    let tag = u.key, createdSocket = null;
    if (u.key === 'add_socket') {
      dome.sockets = dome.sockets || [];
      const ang = Number.isFinite(opts.angle) ? opts.angle : this.pickNextWallAngle(dome, [-Math.PI / 2 + 0.42, -Math.PI / 2 - 0.42, 0, Math.PI, Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4]);
      createdSocket = { id: `sock_${socketSeq++}`, domeId: dome.id, angle: ang, label: `Розетка ${dome.sockets.length + 1}`, powered: false, gridStats: null };
      dome.sockets.push(createdSocket); tag = createdSocket.id;
    } else if (['air_conditioner', 'wall_stove', 'heat_generator'].includes(u.key)) {
      dome.wallModules = dome.wallModules || [];
      const ang = Number.isFinite(opts.angle) ? opts.angle : this.pickNextWallAngle(dome, [0, Math.PI, -Math.PI / 4, 3 * Math.PI / 4, Math.PI / 4, -3 * Math.PI / 4]);
      const mod = {
        id: `wm_${wallModSeq++}`, domeId: dome.id, kind: u.key, label: u.name, angle: ang,
        targetTemp: dome.targetTemp ?? 21, enabled: true, mode: 'auto', coolantKg: 0,
        lit: false, fuelKg: 0, fuelType: u.key === 'heat_generator' ? 'biofuel' : 'wood',
        activeNow: false, demandEu: 0,
      };
      dome.wallModules.push(mod); tag = mod.id;
    } else if (u.key === 'add_entrance') dome.entrances.push(this.pickNextWallAngle(dome, [Math.PI / 2, -Math.PI / 2, 0, Math.PI]));
    else if (u.key === 'roof_solar') dome.roofSolarCount = (dome.roofSolarCount || 0) + 1;
    else if (u.key === 'roof_funnel') dome.hasRoofFunnel = true;
    else if (u.key === 'ventilation') dome.hasVentilation = true;
    for (const [id, amount] of Object.entries(u.ingredients)) dome.invested.push({ id, amount, tag });
    return { key: u.key, socket: createdSocket };
  }

  removeDomeUpgrade(dome, upgradeKey, { socketId = null, inventory, world, currentGameHour, powerGrid } = {}) {
    const u = getDomeUpgradeDef(dome, upgradeKey);
    if (!u?.removable) return null;
    let tag = u.key;
    if (u.key === 'add_socket') {
      const idx = socketId ? (dome.sockets || []).findIndex(s => s.id === socketId) : (dome.sockets?.length || 0) - 1;
      if (idx < 0) return null;
      const [rem] = dome.sockets.splice(idx, 1); tag = rem.id;
      if (powerGrid) powerGrid.removeCablesForEndpoint(rem.id, inventory, world, currentGameHour, getSocketWorldPos(dome, rem));
    } else if (['air_conditioner', 'wall_stove', 'heat_generator'].includes(u.key)) {
      const arr = dome.wallModules || [];
      const idx = socketId ? arr.findIndex(m => m.id === socketId) : arr.findIndex(m => m.kind === u.key);
      if (idx < 0) return null;
      const [rem] = arr.splice(idx, 1); tag = rem.id;
      if (inventory && rem.coolantKg > 0.05) inventory.addItem('coolant', Number(rem.coolantKg.toFixed(2)));
      if (inventory && rem.fuelKg > 0.05 && rem.fuelType) inventory.addItem(rem.fuelType, Number(rem.fuelKg.toFixed(2)));
    } else if (u.key === 'add_entrance') { if ((dome.entrances?.length || 1) <= 1) return null; dome.entrances.pop(); }
    else if (u.key === 'roof_solar') { if ((dome.roofSolarCount || 0) <= 0) return null; dome.roofSolarCount -= 1; }
    else if (u.key === 'roof_funnel') { dome.hasRoofFunnel = false; dome.waterLiters = 0; dome.waterType = 'none'; }
    else if (u.key === 'ventilation') { dome.hasVentilation = false; dome.ventOn = false; dome.filterIntegrity = 0; }
    const refunded = [];
    for (const [id, amt] of Object.entries(u.ingredients)) {
      const i = dome.invested.findIndex(e => e.tag === tag && e.id === id);
      if (i !== -1) dome.invested.splice(i, 1);
      const c = CATALOG[id], back = (c && (c.unit === 'шт' || c.unit === 'м')) ? Math.max(1, Math.floor(amt * 0.8)) : Number((amt * 0.8).toFixed(2));
      if (back > 0 && inventory) { if (!inventory.addItem(id, back)) world?.addLootDrop({ x: dome.x, y: dome.y, kind: 'loose', entries: [{ id, amount: back }], createdHour: currentGameHour }); refunded.push({ id, amount: back }); }
    }
    return { key: u.key, refunded };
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
    if (st.hasFunnel) for (const [k, q] of Object.entries(BARREL_FUNNEL_UPGRADE.ingredients)) add(k, q);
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
    if (st.kind === 'dome') {
      for (const t of this.tunnels.filter(x => x.fromDomeId === stId || x.toDomeId === stId)) this.removeTunnel(t.id, inventory, world, currentGameHour, { x: st.x, y: st.y });
    }
    const stored = Object.values(st.slots || {}).filter(Boolean);
    if (st.cpuType && st.cpuCount > 0) stored.push({ id: st.cpuType, amount: st.cpuCount });
    if (st.hopper) for (const [k, a] of Object.entries(st.hopper)) if (a > 0.01) stored.push({ id: k, amount: Number(a.toFixed(2)) });
    const dropped = [];
    for (const item of stored) if (!inventory.addItem(item.id, item.amount, item.durability ?? null, item)) dropped.push(item);
    if (dropped.length) world.addLootDrop({ x: st.x, y: st.y, kind: 'loose', entries: dropped, createdHour: currentGameHour });
    this.structures.splice(idx, 1);
    return st;
  }

  // ===== СВЯЗНЫЙ ГРАФ «БАЗЫ» (BFS ≤ 15 м) И АВТО-ПИТАНИЕ ПРИ ДЛИТЕЛЬНОМ ОЖИДАНИИ =====

  getBaseLinkDistance(a, b) {
    const centerDist = Math.hypot(a.x - b.x, a.y - b.y);
    const domePad = (a.kind === 'dome' ? (a.radius || 0) : 0) + (b.kind === 'dome' ? (b.radius || 0) : 0);
    return Math.max(0, centerDist - domePad);
  }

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
  }

  findBaseRootNear(x, y, maxDistM = CONFIG.BASE?.LINK_DISTANCE_M ?? 15) {
    const built = this.structures.filter(s => s.built);
    let bestShelter = null, bestShelterDist = Infinity;
    let bestAny = null, bestAnyDist = Infinity;
    for (const s of built) {
      const rawD = Math.hypot(s.x - x, s.y - y);
      const d = s.kind === 'dome' ? Math.max(0, rawD - (s.radius || 0)) : rawD;
      if (d > maxDistM) continue;
      const def = STRUCTURE_DEFS[s.kind];
      if (def?.isShelter || def?.isSpawnPoint) {
        if (d < bestShelterDist) { bestShelterDist = d; bestShelter = s; }
      }
      if (d < bestAnyDist) { bestAnyDist = d; bestAny = s; }
    }
    return bestShelter || bestAny;
  }

  isBaseFoodStorage(st) {
    if (!st?.built || !st.slots) return false;
    const def = STRUCTURE_DEFS[st.kind];
    return Boolean(def?.storageSlots && !def?.isVehicle);
  }

  isBaseWaterTank(st) {
    if (!st?.built) return false;
    if (st.kind === 'wooden_barrel' || st.kind === 'metal_cistern') return true;
    if (st.kind === 'dome' && st.hasRoofFunnel) return true;
    if (st.kind === 'water_purifier' && st.waterType === 'clean') return true;
    return false;
  }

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
  }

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
      if (sid.startsWith('grid-') || sid.startsWith('belt-')) {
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
  }

  getNearbyBuiltKinds(x, y, maxDistM = 6.5) {
    const set = new Set();
    for (const s of this.structures) if (s.built && Math.hypot(s.x - x, s.y - y) <= maxDistM) set.add(s.kind);
    return set;
  }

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
      return { id: s.id, name: def?.name || s.name, biome: smp.biome?.name || s.biomeName, status, x: s.x, y: (s.kind === 'dome' || s.kind === 'survival_pod') ? s.y : s.y + s.radius + 0.6, canSpawn };
    });
  }

  calculateSleepEstimate(hours) {
    const P = CONFIG.PLAYER;
    return { hours, kcalCost: Math.round((P.HUNGER_RATES_HR?.sleep ?? (2500 / 36)) * hours), mlCost: Math.round((P.THIRST_RATES_HR?.sleep ?? (1500 / 15)) * hours), wakeGain: Math.min(100, Math.round(hours * (P.WAKE_RATES_HR?.sleepGain ?? 12.5))) };
  }
}