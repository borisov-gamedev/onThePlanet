import { REGISTRY, weightedPick } from '../registry.js';
import { CONFIG, CATALOG } from '../config.js';
import { isDomeKind, getDomeTerminalPos, getSocketWorldPos } from './structures.js';

let cableSeq = 1;
const parseTailNum = (id) => { const m = /_(\d+)$/.exec(String(id || '')); return m ? Number(m[1]) : 0; };

export class PowerGrid {
  constructor() { this.cables = []; this.creativeInfinitePower = false; }

  bumpIds() {
    let maxCab = cableSeq;
    for (const c of this.cables) maxCab = Math.max(maxCab, parseTailNum(c.id));
    cableSeq = Math.max(cableSeq, maxCab + 1);
  }

  isPowerNode(st) { return Boolean(st?.built && REGISTRY.get('structures', st.kind)?.isPowerNode); }

  resolveEndpoint(idOrObj, structures) {
    if (!idOrObj) return null;
    if (typeof idOrObj === 'object') {
      if (idOrObj.kind && idOrObj.id) {
        if (!this.isPowerNode(idOrObj)) return null;
        if (isDomeKind(idOrObj.kind)) {
          const p = getDomeTerminalPos(idOrObj);
          return { id: idOrObj.id, kind: 'dome_terminal', domeId: idOrObj.id, insideDomeId: idOrObj.id, x: p.x, y: p.y, name: `${idOrObj.name} (Терминал)`, ref: idOrObj };
        }
        const hostDome = structures ? structures.getDomeContaining(idOrObj.x, idOrObj.y) : null;
        return { id: idOrObj.id, kind: 'structure', domeId: null, insideDomeId: hostDome ? hostDome.id : null, x: idOrObj.x, y: idOrObj.y, name: idOrObj.name, ref: idOrObj };
      }
      if (idOrObj.domeId && idOrObj.id && structures) {
        const dome = structures.findById(idOrObj.domeId);
        if (!dome?.built) return null;
        const p = getSocketWorldPos(dome, idOrObj);
        return { id: idOrObj.id, kind: 'socket', domeId: dome.id, insideDomeId: null, x: p.x, y: p.y, name: `${dome.name}: ${idOrObj.label}`, ref: idOrObj, dome };
      }
      return null;
    }
    if (!structures) return null;
    const st = structures.findById(idOrObj);
    if (st) return this.resolveEndpoint(st, structures);
    const foundSock = structures.findSocketById(idOrObj);
    return foundSock ? this.resolveEndpoint(foundSock.socket, structures) : null;
  }

  getAnchorPoint(target, structures = null) {
    const ep = this.resolveEndpoint(target, structures);
    return ep ? { x: ep.x, y: ep.y } : (target && typeof target.x === 'number') ? { x: target.x, y: target.y } : { x: 0, y: 0 };
  }

  validateWallCrossing(epA, epB, structures) {
    if (!structures) return { ok: true };
    for (const s of structures.structures) {
      if (!s.built || !isDomeKind(s.kind)) continue;
      const aIn = epA.insideDomeId === s.id, bIn = epB.insideDomeId === s.id;
      const aSock = epA.kind === 'socket' && epA.domeId === s.id, bSock = epB.kind === 'socket' && epB.domeId === s.id;
      if (aIn !== bIn && !aSock && !bSock) return { ok: false, error: 'Кабель не может пройти сквозь стену купола! Установите розетку в стену.' };
    }
    return { ok: true };
  }

  placeCableProjection(nodeA, nodeB, structures = null) {
    const epA = this.resolveEndpoint(nodeA, structures), epB = this.resolveEndpoint(nodeB, structures);
    if (!epA || !epB || epA.id === epB.id) return { ok: false, error: 'Выберите два разных энергоузла или розетку.' };
    const wallCheck = this.validateWallCrossing(epA, epB, structures);
    if (!wallCheck.ok) return wallCheck;
    if (this.cables.some(c => (c.fromId === epA.id && c.toId === epB.id) || (c.fromId === epB.id && c.toId === epA.id))) {
      return { ok: false, error: 'Эти точки уже соединены кабелем.' };
    }
    const lengthM = Math.max(1, Math.ceil(Math.hypot(epB.x - epA.x, epB.y - epA.y)));
    const cable = { id: `cab_${cableSeq++}`, fromId: epA.id, toId: epB.id, ax: epA.x, ay: epA.y, bx: epB.x, by: epB.y, lengthM, deliveredM: 0, built: false, powered: false };
    this.cables.push(cable);
    return { ok: true, cable };
  }

  findCableById(id) { return this.cables.find(c => c.id === id) || null; }

  deliverCableMeters(cable, inventory) {
    if (!cable || cable.built) return { finished: true, delivered: 0 };
    const take = Math.min(cable.lengthM - cable.deliveredM, Math.floor(inventory.getTotalAmount('cable', true)));
    if (take <= 0 || !inventory.consumeAmount('cable', take, true)) return { finished: false, delivered: 0 };
    cable.deliveredM += take;
    if (cable.deliveredM >= cable.lengthM) cable.built = true;
    return { finished: cable.built, delivered: take };
  }

  removeCable(cableId, inventory, world, currentGameHour, playerPos) {
    const idx = this.cables.findIndex(c => c.id === cableId);
    if (idx === -1) return null;
    const cab = this.cables[idx], backM = cab.deliveredM > 0 ? Math.max(1, Math.floor(cab.deliveredM * 0.8)) : 0;
    if (backM > 0 && inventory && !inventory.addItem('cable', backM)) {
      world?.addLootDrop({ x: playerPos.x, y: playerPos.y, kind: 'loose', entries: [{ id: 'cable', amount: backM }], createdHour: currentGameHour });
    }
    this.cables.splice(idx, 1);
    return { cab, backM };
  }

  removeCablesForEndpoint(endpointId, inventory, world, currentGameHour, fallbackPos = null) {
    for (const c of this.cables.filter(c => c.fromId === endpointId || c.toId === endpointId)) {
      this.removeCable(c.id, inventory, world, currentGameHour, fallbackPos || { x: c.ax, y: c.ay });
    }
  }

  removeCablesForStructure(stId, inventory, world, currentGameHour) { this.removeCablesForEndpoint(stId, inventory, world, currentGameHour); }

  getDomeDemandEu(dome, ambientTemp) {
    const E = CONFIG.ENERGY;
    let demand = E.DOME_BASE_EU || 0;
    if (dome.lightOn) demand += E.DOME_LAMP_EU;
    if (dome.hasVentilation && dome.ventOn) demand += E.DOME_VENT_EU;
    const mods = dome.wallModules || [];
    const baseR = CONFIG.DOME?.BASE_AREA_RADIUS_M || 3.0;
    const areaScale = (dome.radius * dome.radius) / (baseR * baseR);
    const insulMult = dome.kind === 'composite_dome' ? 0.25 : 1.0;
    let acHandlesClimate = false, heaterActive = false;
    for (const m of mods) {
      if (m.kind === 'air_conditioner' && m.enabled !== false) {
        const mode = m.mode || 'auto', tT = m.targetTemp ?? dome.targetTemp ?? 21, dT = tT - ambientTemp;
        const wantCool = (mode === 'auto' || mode === 'cool') && dT < -0.2;
        const wantHeat = (mode === 'auto' || mode === 'heat') && dT > 0.2;
        if (wantCool || wantHeat) {
          acHandlesClimate = true;
          demand += (m.coolantKg || 0) > 0.01 ? 0.5 : (0.65 * areaScale * Math.abs(dT) * 1.4 * insulMult);
        }
      } else if ((m.kind === 'wall_stove' || m.kind === 'heat_generator') && m.lit && (m.fuelKg || 0) > 0.01) {
        if (ambientTemp < (m.targetTemp ?? dome.targetTemp ?? 21) - 0.2) heaterActive = true;
      }
    }
    if (!acHandlesClimate && dome.climateOn) {
      const dT = (dome.targetTemp ?? 21) - ambientTemp;
      if (!(heaterActive && dT > 0) && Math.abs(dT) >= (E.DOME_CLIMATE_DEADBAND_C ?? 0.2)) {
        demand += E.DOME_CLIMATE_BASE_EU * areaScale * Math.abs(dT) * 3.5 * insulMult;
      }
    }
    for (const d of (dome.doors || [])) {
      if (d?.airlockBuilt && d.airlockHasAc && d.airlockAcOn !== false) demand += 3.0;
    }
    return Number(demand.toFixed(1));
  }

  getOffshorePumpDemandEu(ambientTemp) {
    const base = CONFIG.ENERGY.OFFSHORE_PUMP_EU || 8, freezeT = CONFIG.WATER.ICE_FREEZE_TEMP_C ?? 0;
    return ambientTemp < freezeT ? Number((base + (freezeT - ambientTemp) * (CONFIG.WATER.PUMP_FROST_EXTRA_EU_PER_C || 0.8)).toFixed(1)) : base;
  }

  getChargerItemNeed(st) {
    const item = st.slots?.charge, def = item && CATALOG[item.id];
    if (!def?.usesCharge) return null;
    const cap = def.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
    if (item.chargeEu === undefined) item.chargeEu = 0;
    const missing = Math.max(0, cap - item.chargeEu);
    return missing > 0.01 ? { item, def, cap, missing } : null;
  }

  /* WIRED_CLUSTER_V2 */
  getComputeClusterFor(computerSt, structures, world = null, time = null) {
    if (!computerSt?.built) return { rawHz: 0, effectiveHz: 0, demandEu: 0, serverCount: 0, capsuleCount: 0, capsules: [], nodes: [] };
    const adj = new Map();
    const link = (a, b) => {
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b); adj.get(b).add(a);
    };
    for (const c of this.cables) if (c.built) link(c.fromId, c.toId);
    for (const s of structures.structures) if (s.built && isDomeKind(s.kind)) for (const sk of (s.sockets || [])) link(s.id, sk.id);

    const visited = new Set([computerSt.id]), queue = [computerSt.id], nodes = [], capsules = [];
    while (queue.length) {
      const cur = queue.shift(), st = structures.findById(cur);
      if (st?.built) {
        if (st.kind === 'server_rack' || (st.kind === 'research_computer' && (st.cpuCount || 0) > 0)) {
          const localT = structures.getLocalTempAtStructure(st, world, time);
          const m = structures.getComputeNodeMetrics(st, localT);
          nodes.push({ st, metrics: m });
        } else if (st.kind === 'research_capsule') {
          capsules.push(st);
        }
      }
      for (const nb of (adj.get(cur) || [])) if (!visited.has(nb)) { visited.add(nb); queue.push(nb); }
    }
    let rawHz = 0, effectiveHz = 0, demandEu = 0, serverCount = 0;
    for (const n of nodes) {
      rawHz += n.metrics.rawHz; effectiveHz += n.metrics.effectiveHz; demandEu += n.metrics.demandEu;
      if (n.st.kind === 'server_rack') serverCount++;
    }
    return { rawHz, effectiveHz, demandEu: Number(demandEu.toFixed(1)), serverCount, capsuleCount: capsules.length, capsules, nodes };
  }

  update(realDt, gameDt, structures, world, time, ambientTemp) {
    // Авто-отцепление кабеля, если Дрон улетел от точки подключения
    for (let i = this.cables.length - 1; i >= 0; i--) {
      const c = this.cables[i];
      const stA = structures.findById(c.fromId), stB = structures.findById(c.toId);
      const movedA = stA?.kind === 'drone' && Math.hypot(stA.x - c.ax, stA.y - c.ay) > 0.6;
      const movedB = stB?.kind === 'drone' && Math.hypot(stB.x - c.bx, stB.y - c.by) > 0.6;
      if (movedA || movedB) {
        const dropPos = movedA ? { x: c.ax, y: c.ay } : { x: c.bx, y: c.by };
        const backM = c.deliveredM > 0 ? Math.max(1, Math.floor(c.deliveredM * 0.8)) : 0;
        if (backM > 0 && world) {
          world.addLootDrop({ x: dropPos.x, y: dropPos.y, kind: 'loose', entries: [{ id: 'cable', amount: backM }], createdHour: time?.totalGameHours || 0 });
        }
        this.cables.splice(i, 1);
      }
    }

    const E = CONFIG.ENERGY, gameHours = gameDt / 3600, gameMinutes = gameDt / 60;
    const sunAlt = time.getSunAltitude(), sky = time.getSkyInfo();
    const solarFactor = sunAlt > 0 ? Math.max(0, sunAlt * (sky.lightMult ?? (1 - sky.cloudCover * 0.45))) : 0;

    const structNodes = structures.structures.filter(s => this.isPowerNode(s));
    const graphNodes = new Map(), adj = new Map();
    for (const s of structNodes) {
      graphNodes.set(s.id, { type: 'struct', ref: s }); adj.set(s.id, new Set());
      if (isDomeKind(s.kind)) for (const sock of (s.sockets || [])) { graphNodes.set(sock.id, { type: 'socket', ref: sock, dome: s }); adj.set(sock.id, new Set()); }
    }
    for (const c of this.cables) {
      if (!c.built) { c.powered = false; continue; }
      if (adj.has(c.fromId) && adj.has(c.toId)) { adj.get(c.fromId).add(c.toId); adj.get(c.toId).add(c.fromId); }
    }

    const visited = new Set();
    let anyShortage = false;
    const euStepScale = Math.max(realDt, gameDt * 0.25);

    for (const startId of graphNodes.keys()) {
      if (visited.has(startId)) continue;
      const compEntries = [], queue = [startId];
      visited.add(startId);
      while (queue.length) {
        const cur = queue.shift(); compEntries.push(graphNodes.get(cur));
        for (const nb of adj.get(cur)) if (!visited.has(nb)) { visited.add(nb); queue.push(nb); }
      }

      const compStructs = compEntries.filter(e => e.type === 'struct').map(e => e.ref);
      let solarGen = 0, crystalGen = 0, batStored = 0, batCap = 0;
      const batteries = [], generators = [], drills = [], chargers = [];

      for (const s of compStructs) {
        s.chargingActive = false;
        if (s.kind === 'solar_panel') { s.currentOutputEu = Number((E.SOLAR_PANEL_MAX_EU * solarFactor).toFixed(1)); solarGen += s.currentOutputEu; }
        else if (s.kind === 'super_solar') { s.currentOutputEu = Number((90 * solarFactor).toFixed(1)); solarGen += s.currentOutputEu; }
        else if (s.kind === 'wind_turbine') {
          const smp = world?.getBiomeSampleFast ? world.getBiomeSampleFast(s.x, s.y, time.hourOfDay, s) : { windMult: 1.0, minWindMs: 0 };
          const effWind = Math.min(26.0, Math.max(time.windSpeedMs || 0, smp.minWindMs || 0) * (smp.windMult ?? 1.0));
          const wf = Math.max(0, Math.min(1, effWind / (E.WIND_FULL_SPEED_MS || 16.0)));
          s.currentOutputEu = Number(((E.WIND_TURBINE_MAX_EU || 32) * wf).toFixed(1));
          solarGen += s.currentOutputEu;
        }
        else if (isDomeKind(s.kind)) { s.roofSolarEu = (s.roofSolarCount || 0) > 0 ? Number((s.roofSolarCount * E.ROOF_SOLAR_MAX_EU * solarFactor).toFixed(1)) : 0; solarGen += s.roofSolarEu; }
        else if (s.kind === 'nuclear_plant') {
          /* GEN_SLOTS_FEED_V1 */
          structures.syncMachineSlots?.(s);
          const hasU = (s.enrichedUraniumKg || 0) > 0.001;
          const hasW = s.waterType === 'clean' && (s.waterLiters || 0) > 0.01;
          const canRun = Boolean(s.enabled !== false && (this.creativeInfinitePower || (hasU && hasW)));
          s.running = canRun;
          s.stopReason = s.enabled === false ? 'Выключена' : !hasU ? 'Нет активного урана' : !hasW ? 'Нет чистой воды (турбина)' : '';
          if (canRun) {
            crystalGen += (E.NUCLEAR_OUTPUT_EU || 450);
            s.reactorTempC = Math.min(320, Number(((s.reactorTempC || 25) + 45 * Math.max(realDt, gameHours)).toFixed(1)));
            if (!this.creativeInfinitePower) {
              if (s.slots?.fuel_0?.id === 'enriched_uranium') {
                s.slots.fuel_0.amount = Math.max(0, Number((s.slots.fuel_0.amount - (E.NUCLEAR_URANIUM_KG_HR || 0.15) * gameHours).toFixed(4)));
                if (s.slots.fuel_0.amount <= 0.0005) delete s.slots.fuel_0;
              }
              structures.syncMachineSlots?.(s);
              s.waterLiters = Math.max(0, Number(((s.waterLiters || 0) - (E.NUCLEAR_WATER_L_HR || 1.5) * gameHours).toFixed(3)));
              if (s.waterLiters <= 0.01) { s.waterLiters = 0; s.waterType = 'none'; }
            }
          } else {
            s.reactorTempC = Math.max(25, Number(((s.reactorTempC || 25) - 25 * Math.max(realDt, gameHours)).toFixed(1)));
          }
        }
        else if (s.kind === 'crystal_generator') {
          if (s.enabled !== false && (s.crystalHoursLeft || 0) <= 0.01) {
            for (const fk of ['fuel_0', 'fuel_1']) {
              const fo = s.slots?.[fk];
              if (fo?.id === 'energy_crystal' && fo.amount >= 1) {
                fo.amount -= 1; if (fo.amount < 1) delete s.slots[fk];
                s.crystalHoursLeft = Number(((s.crystalHoursLeft || 0) + 12).toFixed(2));
                break;
              }
            }
          }
          const canRun = Boolean(s.enabled !== false && (s.crystalHoursLeft || 0) > 0.001);
          s.running = canRun;
          if (canRun) { crystalGen += 180; s.crystalHoursLeft = Math.max(0, Number((s.crystalHoursLeft - gameHours).toFixed(3))); if (s.crystalHoursLeft <= 0.001) s.running = false; }
        } else if (s.kind === 'magma_generator') {
          if (s.enabled !== false && (s.magmaHoursLeft || 0) <= 0.01) {
            for (const fk of ['fuel_0', 'fuel_1']) {
              const fo = s.slots?.[fk];
              if (fo?.id === 'magma_crystal' && fo.amount >= 1) {
                fo.amount -= 1; if (fo.amount < 1) delete s.slots[fk];
                s.magmaHoursLeft = Number(((s.magmaHoursLeft || 0) + 24).toFixed(2));
                break;
              }
            }
          }
          const canRun = Boolean(s.enabled !== false && (s.magmaHoursLeft || 0) > 0.001);
          s.running = canRun;
          if (canRun) { crystalGen += 650; s.magmaHoursLeft = Math.max(0, Number((s.magmaHoursLeft - gameHours).toFixed(3))); if (s.magmaHoursLeft <= 0.001) s.running = false; }
        } else if (s.kind === 'battery') { batteries.push(s); batStored += (s.energyEu || 0); batCap += E.BATTERY_CAPACITY_EU; }
        else if (s.kind === 'coal_generator') generators.push(s);
        else if (s.kind === 'auto_drill' || s.kind === 'deep_drill') drills.push(s);

        const chNeed = this.getChargerItemNeed(s);
        if (chNeed) chargers.push({ st: s, ...chNeed });
      }

      const batPct = batCap > 0 ? (batStored / batCap) * 100 : 0;
      let demand = 0;

      for (const s of compStructs) {
        if (s.kind === 'electric_lamp' && s.lampOn) demand += E.LAMP_CONSUME_EU;
        else if (s.kind === 'uv_lamp' && s.lampOn) demand += E.UV_LAMP_CONSUME_EU;
        else if (s.kind === 'fridge' && s.enabled !== false) demand += E.FRIDGE_CONSUME_EU;
        else if (s.kind === 'freezer' && s.enabled !== false) demand += (E.FREEZER_CONSUME_EU || 12);
        else if (s.kind === 'cryo_vault' && s.enabled !== false) demand += 12;
        else if (s.kind === 'env_vault' && s.enabled !== false) demand += 16;
        else if (s.kind === 'offshore_pump' && s.enabled !== false) { s.currentDemandEu = this.getOffshorePumpDemandEu(ambientTemp); demand += s.currentDemandEu; }
        else if (s.kind === 'water_purifier' && s.enabled !== false && (s.inputWaterLiters || 0) > 0.01 && (s.filterIntegrity || 0) > 0) demand += E.WATER_PURIFIER_EU || 15;
        else if (s.kind === 'pumpjack' && s.enabled !== false && (s.oilLiters || 0) < 99.9) demand += E.PUMPJACK_EU || 20;
        else if (s.kind === 'oil_refinery' && s.enabled !== false && s.waterType === 'clean' && (s.oilLiters || 0) > 0.02 && (s.waterLiters || 0) > 0.02) demand += E.OIL_REFINERY_EU || 30;
        else if (s.kind === 'decon_station') demand += 18;
        else if (s.kind === 'decon_room') demand += (E.DECON_ROOM_EU || 25);
        else if (s.kind === 'oxygen_station' && s.enabled !== false) demand += 18;
        else if (s.kind === 'cryo_pod') demand += s.cryoActive ? 20 : 2;
        else if (s.kind === 'survival_pod' && (s.podEnergyEu || 0) < 2995) demand += 15;
        else if (s.kind === 'drone') {
          const batCount = (s.droneModules || []).filter(m => m === 'battery').length;
          const maxEu = 1500 + batCount * 2000;
          if ((s.energyEu || 0) < maxEu - 1) demand += 45;
        }
        else if (s.kind === 'bio_extractor' && s.enabled !== false) demand += 20;
        else if (s.kind === 'processor_station' && s.enabled !== false) demand += 25;
        else if (s.kind === 'research_computer') {
          /* MONITOR_DEMAND_V2 */
          demand += 5;
          if ((s.cpuCount || 0) > 0 && structures.getComputeNodeMetrics) {
            const localT = structures.getLocalTempAtStructure ? structures.getLocalTempAtStructure(s, world, time) : ambientTemp;
            demand += structures.getComputeNodeMetrics(s, localT).demandEu;
          }
        }
        else if (s.kind === 'server_rack') {
          const localT = structures.getLocalTempAtStructure ? structures.getLocalTempAtStructure(s, world, time) : ambientTemp;
          const m = structures.getComputeNodeMetrics ? structures.getComputeNodeMetrics(s, localT) : { demandEu: 2 };
          demand += m.demandEu;
        }
        else if (s.kind === 'hydroponic_box' && s.enabled !== false && s.bioTargetId) demand += 14;
        else if (s.kind === 'bio_container' && s.enabled !== false && s.bioTargetId) demand += 16;
        else if (s.kind === 'crystal_chamber' && s.enabled !== false && s.bioTargetId) demand += 30;
        else if (s.kind === 'weapon_bench') demand += 15;
        else if (s.kind === 'auto_doc') demand += 35;
        else if (s.kind === 'quantum_beacon' && s.enabled !== false && (s.beaconChargeEu || 0) < 50000) demand += 150;
        else if (s.kind === 'ai_core') demand += 60;
        else if (s.kind === 'molecular_assembler') demand += 80;
        else if (s.kind === 'super_processor') demand += 60;
        else if (s.kind === 'cargo_drone_pad' && s.enabled !== false && (s.targetPadId || s.cargoInFlight)) demand += 25;
        else if (s.kind === 'storm_shield' && s.enabled !== false) demand += 45;
        else if (isDomeKind(s.kind)) demand += this.getDomeDemandEu(s, ambientTemp);
      }

      const chargeRate = E.CHARGER_SLOT_MAX_EU_S || 40;
      for (const ch of chargers) demand += Math.min(chargeRate, ch.missing / Math.max(0.05, euStepScale));

      for (const d of drills) {
        const isDeep = d.kind === 'deep_drill', maxH = isDeep ? 300 : E.DRILL_HOPPER_MAX_KG;
        const hopperKg = d.hopperKg || 0, ruleStopKg = d.ruleStopAtKg || 0;
        let activeByLogic = Boolean(d.enabled && hopperKg < maxH - 0.01);
        d.stopReason = '';
        if (!d.enabled) d.stopReason = 'Выключен вручную';
        else if (hopperKg >= maxH - 0.01) { activeByLogic = false; d.stopReason = 'Бункер полон'; }
        else if (ruleStopKg > 0 && hopperKg >= ruleStopKg - 0.01) { activeByLogic = false; d.stopReason = `Правило: добыто ${ruleStopKg} кг`; }
        else if (d.ruleOnlySolar && solarGen < 1.0) { activeByLogic = false; d.stopReason = 'Правило: нет солнца'; }
        else if ((d.ruleMinBatPct || 0) > 0 && batCap > 0 && batPct < d.ruleMinBatPct) { activeByLogic = false; d.stopReason = `Правило: АКБ < ${d.ruleMinBatPct}%`; }
        d._wantsWork = activeByLogic;
        if (activeByLogic) demand += isDeep ? 90 : E.DRILL_CONSUME_EU;
      }

      let genFuelOutput = 0;
      for (const g of generators) {
        structures.syncFuelFields(g);
        const fuelSlot = g.slots?.fuel, hasFuel = Boolean(fuelSlot && fuelSlot.amount > 0.005);
        let runGen = Boolean(g.enabled && hasFuel);
        g.stopReason = '';
        if (!g.enabled) g.stopReason = 'Выключен вручную';
        else if (!hasFuel) { runGen = false; g.stopReason = 'Нет топлива в слоте'; }
        else if (g.ruleOffWhenSolarEnough && (solarGen + crystalGen) >= demand + 0.1) { runGen = false; g.stopReason = 'Правило: хватает солнца/кристаллов'; }
        else if (g.ruleSmartBattery && batCap > 0) {
          if (g._smartLatchedOff) { if (batPct < 50) g._smartLatchedOff = false; else { runGen = false; g.stopReason = 'Правило: заряд АКБ ≥ 50%'; } }
          else if (batPct >= 95 && chargers.length === 0) { g._smartLatchedOff = true; runGen = false; g.stopReason = 'Правило: АКБ заряжены'; }
        }
        g.running = runGen;
        if (runGen && fuelSlot) {
          genFuelOutput += E.COAL_GEN_OUTPUT_EU;
          const burnRate = fuelSlot.id === 'coal' ? E.COAL_GEN_COAL_KG_HR : fuelSlot.id === 'fuel' ? (E.COAL_GEN_FUEL_KG_HR || 0.65) : fuelSlot.id === 'wood_chips' ? (E.COAL_GEN_CHIPS_KG_HR || 3.1) : E.COAL_GEN_WOOD_KG_HR;
          fuelSlot.amount = Math.max(0, Number((fuelSlot.amount - burnRate * gameHours).toFixed(4)));
          structures.syncFuelFields(g);
          if (g.fuelKg <= 0.001) g.running = false;
        }
      }

      const totalGen = solarGen + crystalGen + genFuelOutput;
      const netEuPerSec = totalGen - demand, euStep = netEuPerSec * euStepScale;
      let shortage = false;

      if (this.creativeInfinitePower) {
        shortage = false;
        for (const b of batteries) b.energyEu = E.BATTERY_CAPACITY_EU;
        batStored = batCap;
        for (const ch of chargers) { ch.item.chargeEu = ch.cap; ch.st.chargingActive = false; }
        for (const s of compStructs) {
          if (s.kind === 'survival_pod') { s.podEnergyEu = 3000; s.coolantKg = 10; s.filterIntegrity = 100; }
          else if (s.kind === 'drone') { const bc = (s.droneModules || []).filter(m => m === 'battery').length; s.energyEu = 1500 + bc * 2000; }
        }
      } else if (netEuPerSec >= 0) {
        if (batteries.length > 0 && euStep > 0) {
          const share = euStep / batteries.length;
          for (const b of batteries) b.energyEu = Math.min(E.BATTERY_CAPACITY_EU, (b.energyEu || 0) + share);
        }
      } else {
        const deficit = -euStep;
        if (batStored >= deficit) {
          let left = deficit;
          for (const b of batteries) { const take = Math.min(b.energyEu || 0, left); b.energyEu = (b.energyEu || 0) - take; left -= take; }
        } else { for (const b of batteries) b.energyEu = 0; shortage = demand > 0.05; if (shortage) anyShortage = true; }
      }

      if (!shortage && (this.creativeInfinitePower || totalGen > 0.01 || batStored > 0.01)) {
        if (chargers.length > 0) {
          const addEu = chargeRate * euStepScale;
          for (const ch of chargers) {
            ch.item.chargeEu = Math.min(ch.cap, Number(((ch.item.chargeEu || 0) + addEu).toFixed(2)));
            ch.st.chargingActive = ch.item.chargeEu < ch.cap - 0.01;
          }
        }
        for (const s of compStructs) {
          if (s.kind === 'quantum_beacon' && s.enabled !== false && (s.beaconChargeEu || 0) < 50000) {
            s.beaconChargeEu = Math.min(50000, Number(((s.beaconChargeEu || 0) + 150 * euStepScale).toFixed(1)));
            if (s.beaconChargeEu >= 50000) s.beaconReady = true;
          }
        }
      }

      let newBatStored = 0;
      for (const b of batteries) newBatStored += (b.energyEu || 0);
      const networkPowered = this.creativeInfinitePower ? true : (!shortage && (totalGen > 0.01 || newBatStored > 0.01));
      const stats = {
        gen: this.creativeInfinitePower ? Math.max(9999, Number(totalGen.toFixed(1))) : Number(totalGen.toFixed(1)),
        solar: Number(solarGen.toFixed(1)), demand: Number(demand.toFixed(1)),
        batPct: batCap > 0 ? Math.round((newBatStored / batCap) * 100) : (this.creativeInfinitePower ? 100 : 0),
        batStored: Math.round(newBatStored), batCap,
        powered: networkPowered, shortage: this.creativeInfinitePower ? false : shortage, idle: !shortage && demand <= 0.01,
      };

      const lootTable = E.DRILL_LOOT_TABLE || [{ id: 'stone', weight: 1 }];
      const minInt = E.DRILL_INTERVAL_MIN_MIN || 12, maxInt = E.DRILL_INTERVAL_MAX_MIN || 28;
      const minYield = E.DRILL_YIELD_MIN_KG || 0.6, maxYield = E.DRILL_YIELD_MAX_KG || 2.2;

      for (const entry of compEntries) {
        entry.ref.powered = networkPowered;
        entry.ref.gridStats = stats;
        if (entry.type === 'struct' && (entry.ref.kind === 'auto_drill' || entry.ref.kind === 'deep_drill')) {
          const s = entry.ref, isDeep = s.kind === 'deep_drill';
          const deepLoot = [{ id: 'iron_ore', weight: 27 }, { id: 'copper_ore', weight: 23 }, { id: 'lead_ore', weight: 16 }, { id: 'coal', weight: 14 }, { id: 'sulfur', weight: 7 }, { id: 'saltpeter', weight: 6 }, { id: 'coolant', weight: 5 }, { id: 'uranium_ore', weight: 2 }];
          s.working = Boolean(networkPowered && s._wantsWork);
          if (s.working && gameMinutes > 0) {
            s.mineTimerMin = (s.mineTimerMin || 0) + gameMinutes * (isDeep ? 4.0 : 1.0);
            if (!s.nextMineIntervalMin) s.nextMineIntervalMin = minInt + Math.random() * (maxInt - minInt);
            const baseCap = isDeep ? 300 : E.DRILL_HOPPER_MAX_KG;
            const maxCap = s.ruleStopAtKg > 0 ? Math.min(baseCap, s.ruleStopAtKg) : baseCap;
            let safety = 0;
            while (s.mineTimerMin >= s.nextMineIntervalMin && (s.hopperKg || 0) < maxCap - 0.01 && safety < 200) {
              safety++; s.mineTimerMin -= s.nextMineIntervalMin;
              s.nextMineIntervalMin = minInt + Math.random() * (maxInt - minInt);
              const picked = weightedPick(isDeep ? deepLoot : lootTable);
              if (!picked) break;
              const amt = Number(Math.min(maxCap - (s.hopperKg || 0), minYield + Math.random() * (maxYield - minYield)).toFixed(2));
              if (amt > 0.01) {
                const put = structures.putIntoMachineOutput(s, picked.id, amt, maxCap);
                if (put <= 0.0005) break;
              }
            }
          }
        }
      }
    }

    for (const c of this.cables) {
      if (!c.built) { c.powered = false; continue; }
      const nA = graphNodes.get(c.fromId), nB = graphNodes.get(c.toId);
      c.powered = Boolean(nA?.ref?.powered || nB?.ref?.powered);
    }
    return { anyShortage: this.creativeInfinitePower ? false : anyShortage };
  }
}