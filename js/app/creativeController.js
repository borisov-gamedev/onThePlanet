import { REGISTRY } from '../registry.js';
import { CONFIG, CATALOG } from '../config.js';
import { STRUCTURE_DEFS, getWaterTankMaxLiters } from '../systems/structures.js';
import { CreativeUI } from '../ui/creativeUI.js';

export const CREATIVE_STORAGE_KEY = 'ps_creative_state_v1';
export const DEFAULT_CREATIVE_STATE = {
  enabled: false,
  godMode: false,
  instantBuild: false,
  showAllBuilds: false,
  instantCraft: false,
  freeResearch: false,
  noOverload: false,
  infinitePower: false,
  mapTeleport: true,
  speedMult: 1,
  timeSpeedMult: 1,
};

export function loadCreativeState() {
  const out = { ...DEFAULT_CREATIVE_STATE };
  try {
    const raw = localStorage.getItem(CREATIVE_STORAGE_KEY);
    if (!raw) return out;
    const p = JSON.parse(raw);
    if (!p || typeof p !== 'object') return out;
    /* FREE_RESEARCH_PERSIST_V1 */
    for (const k of ['enabled', 'godMode', 'instantBuild', 'showAllBuilds', 'instantCraft', 'freeResearch', 'noOverload', 'infinitePower', 'mapTeleport']) {
      if (typeof p[k] === 'boolean') out[k] = p[k];
    }
    if (Number.isFinite(Number(p.speedMult))) out.speedMult = Math.max(0.5, Math.min(10, Number(p.speedMult)));
    if (Number.isFinite(Number(p.timeSpeedMult))) out.timeSpeedMult = Math.max(0, Math.min(300, Number(p.timeSpeedMult)));
  } catch (_e) { /* ignore */ }
  return out;
}

export function saveCreativeState(state) {
  try {
    localStorage.setItem(CREATIVE_STORAGE_KEY, JSON.stringify({
      enabled: Boolean(state.enabled),
      godMode: Boolean(state.godMode),
      instantBuild: Boolean(state.instantBuild),
      showAllBuilds: Boolean(state.showAllBuilds),
      instantCraft: Boolean(state.instantCraft),
      freeResearch: Boolean(state.freeResearch),
      noOverload: Boolean(state.noOverload),
      infinitePower: Boolean(state.infinitePower),
      mapTeleport: Boolean(state.mapTeleport),
      speedMult: Number(state.speedMult) || 1,
      timeSpeedMult: state.timeSpeedMult ?? 1,
    }));
  } catch (_e) { /* ignore */ }
}

function sanitizeCreativeState(raw) {
  const out = { ...DEFAULT_CREATIVE_STATE };
  if (!raw || typeof raw !== 'object') return out;
  for (const k of ['enabled', 'godMode', 'instantBuild', 'showAllBuilds', 'instantCraft', 'freeResearch', 'noOverload', 'infinitePower', 'mapTeleport']) {
    if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  if (Number.isFinite(Number(raw.speedMult))) out.speedMult = Math.max(0.5, Math.min(10, Number(raw.speedMult)));
  if (Number.isFinite(Number(raw.timeSpeedMult))) out.timeSpeedMult = Math.max(0, Math.min(300, Number(raw.timeSpeedMult)));
  return out;
}

export function createCreativeController(app) {
  const state = { ...DEFAULT_CREATIVE_STATE };
  let crSpawnSeq = 1;

  const syncFlags = () => {
    const on = Boolean(state.enabled);
    app.player.creativeGodMode = on && Boolean(state.godMode);
    app.player.creativeSpeedMult = on ? (Number(state.speedMult) || 1) : 1;
    app.inventory.creativeNoOverload = on && Boolean(state.noOverload);
    app.inventory.creativeInfinitePower = on && Boolean(state.infinitePower);
    app.powerGrid.creativeInfinitePower = on && Boolean(state.infinitePower);
    app.research.creativeFreeResearch = on && Boolean(state.freeResearch || state.instantCraft);
    app.time.creativeTimeMult = on ? (state.timeSpeedMult ?? 1) : 1;
    if (app.ui) {
      app.ui.inv.creativeInstantCraft = on && Boolean(state.instantCraft);
      app.ui.map.creativeTeleport = on && Boolean(state.mapTeleport);
    }
    if (app.structureUI) {
      app.structureUI.creativeModeEnabled = on;
      app.structureUI.creativeShowAllBuilds = on && Boolean(state.showAllBuilds);
      app.structureUI.creativeInstantBuild = on && Boolean(state.instantBuild);
      app.structureUI.creativeInstantCraft = on && Boolean(state.instantCraft);
    }
  };

  const finishStructInstant = (st) => {
    if (!st) return;
    const steps = app.structures.getStepsFor(st);
    st.stepDeliveries = steps.map(s => s.amount);
    st.stepIndex = steps.length;
    st.stepDelivered = 0;
    st.built = true;
    if (st.kind === 'campfire') { st.slots.fuel = { id: 'wood', amount: 5.0 }; app.structures.syncFuelFields(st); }
    app.world.syncTentMarkers(app.structures);
  };

  const teleportPlayerTo = (x, y) => {
    const nx = Number(Number(x).toFixed(1)), ny = Number(Number(y).toFixed(1));
    app.player.isHidingInTent = false; app.player.hidingTentId = null; app.player.hidingShelterKind = null;
    app.player.x = nx; app.player.y = ny; app.player.vx = 0; app.player.vy = 0;
    app.renderer.camX = null; app.renderer.camY = null;
    const mv = app.vehicles.getMounted(app.structures);
    if (mv) { mv.x = nx; mv.y = ny; }
    app.ensureChunksAndSpawn(true);
    app.world.revealFogAround(nx, ny, CONFIG.FOG_REVEAL_RADIUS_M || 22, true);
    const b = app.world.getBiomeSampleAt(nx, ny, app.time.hourOfDay);
    app.ui.addLog(`[Творч.] Телепорт: X=${nx}, Y=${ny} (${b.biome?.name || 'мир'}, ${app.time.getAmbientTemp(b.tempOffset || 0, b.isExtreme).toFixed(0)}°C).`);
    if (app.ui.isMapOpen) { app.ui.map.mapCamX = nx; app.ui.map.mapCamY = ny; app.ui.map.renderMapModal(); }
  };

  /* CREATIVE_TP_EMERGENT_V1 */
  const findBiomeTeleportPos = (biomeId) => {
    const { world, time } = app;
    if (biomeId === 'meadow') return { x: 0, y: 0 };
    const bands = {
      polar_wasteland: [-2600, -1450], permafrost: [-1900, -850], tundra: [-1400, -350],
      forest: [-900, 350], jungle: [150, 950], desert: [450, 1450],
      magma_rifts: [850, 1750], magma_sea: [1450, 2250],
      highlands: [-1200, 1200], snow_peaks: [-1600, 900],
      cryo_crystals: [-2200, -450], red_meadow: [-1600, 1500],
      scorched_wasteland: [-600, 1450], toxic_forest: [-800, 900],
      acid_swamp: [-500, 1300], swamp: [-800, 900], rocky: [-1200, 1200], sea: [-1200, 1100],
    };
    const [yMin, yMax] = bands[biomeId] || [-1800, 1800];
    const wantShore = biomeId === 'sea' || biomeId === 'magma_sea';
    let best = null, bestScore = -1;
    const xSpan = 2000, stepY = 55, stepX = 65;

    for (let y = yMin; y <= yMax; y += stepY) {
      for (let x = -xSpan; x <= xSpan; x += stepX) {
        const el = world.getElevationAt(x, y);
        if (el.isCliffWall) continue;
        const s = world.getBiomeSampleAt(x, y, time.hourOfDay);
        if (wantShore) {
          if (s.biomeId === biomeId) {
            // Ищем ближайший сухой берег рядом с морем/магматическим морем
            for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1]]) {
              for (let d = 6; d <= 180; d += 8) {
                const tx = x + dx * d, ty = y + dy * d;
                const te = world.getElevationAt(tx, ty);
                if (te.level >= 0 && !te.isCliffWall) return { x: tx, y: ty };
              }
            }
            if (!best) best = { x, y };
          }
          continue;
        }
        if (el.level < 0 || s.biomeId !== biomeId) continue;
        const sc = (s.depth || 0) + (s.level || 0) * 0.15;
        if (sc > bestScore) { bestScore = sc; best = { x, y }; }
        if (biomeId !== 'magma_rifts' && biomeId !== 'cryo_crystals' && biomeId !== 'polar_wasteland') return best;
      }
    }
    return best;
  };
  const giveItem = (id, qty = 1) => {
    const def = CATALOG[id];
    if (!def) { app.ui.addLog(`Неизвестный предмет: ${id}`, 'danger'); return null; }
    let dropped = 0;
    if (app.inventory.isStackable(id)) {
      if (!app.inventory.addItem(id, qty, null, { bypassContainer: true })) {
        app.world.addOrMergeNearbyLooseItem(app.player.x, app.player.y, { id, amount: qty }, app.time.totalGameHours, true);
        dropped = qty;
      }
    } else {
      const cnt = Math.max(1, Math.floor(qty));
      for (let i = 0; i < cnt; i++) {
        if (!app.inventory.addItem(id, 1, null, { bypassContainer: true })) {
          app.world.addLootDrop({ x: app.player.x, y: app.player.y, kind: 'loose', entries: [{ id, amount: 1 }], createdHour: app.time.totalGameHours });
          dropped++;
        }
      }
    }
    return { name: def.name, unit: def.unit, dropped };
  };

  let ui = null;

  const getSnapshot = () => sanitizeCreativeState(state);

  const applyState = (raw = null) => {
    Object.assign(state, sanitizeCreativeState(raw));
    syncFlags();
    ui?.syncHudBadge?.();
  };

  const resetState = () => applyState(null);

  const refreshRelatedUI = () => {
    syncFlags();
    ui?.syncHudBadge?.();
    if (app.ui.isModalOpen) app.ui.renderInventoryModal(app.player, app.research, app.currentLightLevel);
    if (app.structureUI.isBuildOpen) app.structureUI.renderBuildMenu(app.research, app.inventory);
    if (app.structureUI.isAnyOpen) app.structureUI.refreshIfOpen(app.getStructCtx());
    if (app.ui.isMapOpen) app.ui.map.renderMapModal();
  };

  ui = new CreativeUI(state, {
    getContext: () => app.getStructCtx(),
    onStateChange: () => refreshRelatedUI(),
    onHealAll: () => {
      const P = CONFIG.PLAYER, p = app.player;
      p.alive = true; p.hp = P.MAX_HP; p.hunger = P.MAX_HUNGER; p.thirst = P.MAX_THIRST; p.wakefulness = P.MAX_WAKE;
      p.bodyTemp = 20; p.sensorTempReading = 20; p.freezing = 0; p.overheating = 0; p.wetness = 0;
      p.burningTimer = 0; p.suffocation = 0; p.cryoBurn = 0; p.acid = 0; p.toxicity = 0; p.radiation = 0;
      p.medTolerance = 0; p.respawnShockHours = 0; p.hitSlowTimer = 0; p.hitSlowPct = 0; p.wantsForcedSleep = false;
      app.ui.addLog('[Творч.] Все показатели восстановлены до 100%.');
    },
    onClearDebuffs: () => {
      const p = app.player;
      p.freezing = 0; p.overheating = 0; p.wetness = 0; p.burningTimer = 0;
      p.suffocation = 0; p.cryoBurn = 0; p.acid = 0; p.toxicity = 0; p.radiation = 0;
      p.medTolerance = 0; p.respawnShockHours = 0; p.hitSlowTimer = 0; p.hitSlowPct = 0;
      app.ui.addLog('[Творч.] Все дебаффы сброшены.');
    },
    onForceDeath: () => {
      state.godMode = false; app.player.creativeGodMode = false;
      app.player.hp = 0; app.player.alive = false; app.player.deathReason = 'Тест смерти (Творческий режим).';
    },
    onAddDebuff: (key, amt) => {
      const pctKeys = ['freezing', 'overheating', 'suffocation', 'cryoBurn', 'radiation', 'wetness'];
      app.player[key] = pctKeys.includes(key) ? Math.min(100, (app.player[key] || 0) + amt) : (app.player[key] || 0) + amt;
      if (state.enabled && state.godMode) app.ui.addLog('[Творч.] Выключите «Бессмертие», чтобы дебафф не сбрасывался.', 'warn');
      else app.ui.addLog(`[Творч.] ${key} +${amt}.`, 'warn');
    },
    onGiveKit: (items, label) => {
      for (const [id, qty] of items) giveItem(id, qty);
      if (app.ui.isModalOpen) app.ui.renderInventoryModal(app.player, app.research, app.currentLightLevel);
      app.ui.addLog(`[Творч.] Выдан набор: ${label}!`);
    },
    onClearInventory: () => {
      app.inventory.reset();
      if (app.ui.isModalOpen) app.ui.renderInventoryModal(app.player, app.research, app.currentLightLevel);
      app.ui.addLog('[Творч.] Инвентарь очищен.', 'warn');
    },
    onGiveItem: (id, qty) => {
      const r = giveItem(id, qty);
      if (!r) return;
      if (app.ui.isModalOpen) app.ui.renderInventoryModal(app.player, app.research, app.currentLightLevel);
      app.ui.addLog(`[Творч.] Выдано: ${r.name} ×${qty} ${r.unit}${r.dropped ? ' (часть упала рядом)' : ''}.`);
    },
    onUnlockAllResearch: () => {
      for (const n of REGISTRY.list('research')) app.research.unlock(n.id);
      refreshRelatedUI();
      app.ui.addLog('[Творч.] Все исследования открыты!');
    },
    onResetAllResearch: () => {
      app.research.reset();
      refreshRelatedUI();
      app.ui.addLog('[Творч.] Все исследования сброшены.', 'warn');
    },
    onUnlockResearchUpToTier: (tier) => {
      let cnt = 0;
      for (const n of REGISTRY.list('research')) if ((n.tier || 1) <= tier && !app.research.isUnlocked(n.id)) { app.research.unlock(n.id); cnt++; }
      refreshRelatedUI();
      app.ui.addLog(`[Творч.] Открыты технологии до Тира ${tier} (+${cnt}).`);
    },
    onToggleResearch: (bpId) => {
      if (app.research.isUnlocked(bpId)) app.research.unlocked.delete(bpId);
      else app.research.unlock(bpId);
      refreshRelatedUI();
    },
    onTeleport: (x, y) => teleportPlayerTo(x, y),
    onTeleportToBiome: (biomeId) => {
      const pos = findBiomeTeleportPos(biomeId);
      if (!pos) { app.ui.addLog(`[Творч.] Биом «${biomeId}» не найден в радиусе поиска.`, 'warn'); return; }
      teleportPlayerTo(pos.x, pos.y);
    },
    /* CREATIVE_FOG_20KM_V1 */
    onRevealFog: (radiusM) => {
      const r = Math.max(50, Math.min(20000, Math.round(Number(radiusM) || 500)));
      app.world.revealFogAround(app.player.x, app.player.y, r, true);
      if (app.ui.isMapOpen) {
        app.ui.map.mapCamX = app.player.x;
        app.ui.map.mapCamY = app.player.y;
        const fitZ = Math.max(CONFIG.MAP?.MIN_ZOOM ?? 0.012, Math.min(app.ui.map.mapZoom, 210 / Math.max(50, r)));
        app.ui.map.mapZoom = fitZ;
        app.ui.map.renderMapModal();
      }
      const lbl = r >= 1000 ? `${(r / 1000).toFixed(r % 1000 ? 2 : 0)} км` : `${r} м`;
      app.ui.addLog(`[Творч.] Открыт туман войны (радиус ${lbl}).`);
    },
    onResetFog: () => {
      app.world.fogCells.clear();
      app.world.fogRevealedRects = [];
      app.world.fogRevealedCircles = [];
      app.world.revealFogAround(app.player.x, app.player.y, CONFIG.FOG_REVEAL_RADIUS_M || 22, true);
      if (app.ui.isMapOpen) app.ui.map.renderMapCanvas();
      app.ui.addLog('[Творч.] Туман войны сброшен.', 'warn');
    },
    onAdvanceTime: (arg) => {
      const t = app.time, curH = t.hourOfDay;
      let deltaSec = 0;
      if (arg === 'morning') deltaSec = (curH < 8 ? (8 - curH) : (24 - curH + 8)) * 3600;
      else if (arg === 'night') deltaSec = (curH === 0 ? 24 : (24 - curH)) * 3600;
      else deltaSec = Math.max(0, Number(arg) || 0) * 3600;
      t.totalGameSeconds += deltaSec;
      app.world.updateLakesIce(Math.min(deltaSec, 12 * 3600), app.getAmbientAtPlayer(), t);
      app.world.updateTreesInLoadedChunks(app.getAmbientAtPlayer(), app.structures, t);
      app.ui.addLog(`[Творч.] Время: День ${t.day}, ${t.getFormattedClock()} (${t.getSeason().name}).`);
    },
    onSetWeather: (skyIdx, windArg) => {
      const t = app.time;
      const skyList = ['clear', 'partly', 'overcast', 'rain_light', 'rain_med', 'rain_heavy'];
      const windList = ['calm', 'light', 'medium', 'strong', 'storm'];
      if (typeof skyIdx === 'number') {
        t.skyIdx = skyIdx; t.targetSkyIdx = skyIdx; t.skyKey = skyList[skyIdx] || 'partly';
        t.nextWeatherStepSec = t.totalGameSeconds + 6 * 3600;
        t.nextTargetRollSec = t.totalGameSeconds + 8 * 3600;
      }
      if (windArg === 'storm_on') {
        for (const k of ['normal', 'extreme']) {
          t.storms[k] = { ...t.storms[k], startSec: t.totalGameSeconds - 4 * 3600, endSec: t.totalGameSeconds + 16 * 3600 };
        }
        t.skyIdx = 5; t.targetSkyIdx = 5; t.skyKey = 'rain_heavy';
        t.windLevel = 4; t.targetWindLevel = 4; t.windId = 'storm'; t.windSpeedMs = 22.0;
        app.ui.addLog('[Творч.] Вызвана БУРЯ!', 'danger');
      } else if (windArg === 'storm_off') {
        t.storms.normal = t.scheduleNextStorm(false, t.totalGameSeconds + 24 * 3600);
        t.storms.extreme = t.scheduleNextStorm(true, t.totalGameSeconds + 24 * 3600);
        t.windLevel = 1; t.targetWindLevel = 1; t.windId = 'light'; t.windSpeedMs = 3.2;
        app.ui.addLog('[Творч.] Буря остановлена.');
      } else if (typeof windArg === 'number') {
        t.windLevel = windArg; t.targetWindLevel = windArg; t.windId = windList[windArg] || 'light';
        const wi = t.getWindInfo();
        t.windSpeedMs = Number(((wi.minMs + wi.maxMs) / 2).toFixed(1));
      }
    },
    onRefillBase: () => {
      let cnt = 0;
      const { structures, player, inventory, vehicles } = app;
      for (const st of structures.structures) {
        if (!st.built || Math.hypot(st.x - player.x, st.y - player.y) > 65) continue;
        const def = STRUCTURE_DEFS[st.kind];
        if (st.kind === 'battery') st.energyEu = CONFIG.ENERGY.BATTERY_CAPACITY_EU;
        /* CREATIVE_REFILL_SLOTS_V1 */
        else if (st.kind === 'survival_pod') { st.podEnergyEu = 3000; st.slots.coolant = { id: 'coolant', amount: 10 }; st.filterIntegrity = 100; }
        else if (st.kind === 'cryo_pod') { st.slots.coolant = { id: 'coolant', amount: 15 }; st.slots.bio = { id: 'bio_exotic', amount: 12 }; }
        else if (st.kind === 'coal_generator') { st.slots.fuel = { id: 'fuel', amount: def.fuelMaxKg || 30 }; structures.syncFuelFields(st); }
        else if (st.kind === 'crystal_generator') st.crystalHoursLeft = Math.max(st.crystalHoursLeft || 0, 240);
        else if (st.kind === 'magma_generator') st.magmaHoursLeft = Math.max(st.magmaHoursLeft || 0, 240);
        else if (st.kind === 'campfire' || st.kind === 'furnace') { st.slots.fuel = { id: 'coal', amount: def.fuelMaxKg || 20 }; structures.syncFuelFields(st); }
        else if (st.kind === 'dome' || st.kind === 'composite_dome') { st.filterIntegrity = 100; if (st.hasRoofFunnel) { st.waterLiters = 200; st.waterType = 'clean'; } }
        else if (st.kind === 'wooden_barrel' || st.kind === 'metal_cistern') { st.waterLiters = getWaterTankMaxLiters(st); st.waterType = 'clean'; if (st.slots?.mod?.id === 'barrel_mod_filter') st.slots.mod.filterLitersLeft = 25; }
        else if (st.kind === 'water_purifier') { st.filterIntegrity = 100; st.waterLiters = 100; st.waterType = 'clean'; }
        else if (st.kind === 'decon_station') { st.waterLiters = 50; st.waterType = 'clean'; }
        else if (st.kind === 'decon_room') { st.waterLiters = 80; st.waterType = 'clean'; }
        else if (st.kind === 'nuclear_plant') { st.slots.ore_0 = { id: 'uranium_ore', amount: 60 }; st.slots.fuel_0 = { id: 'enriched_uranium', amount: 15 }; st.waterLiters = 150; st.waterType = 'clean'; }
        else if (st.kind === 'research_computer' || st.kind === 'server_rack') { st.waterLiters = 100; st.waterType = 'clean'; st.slots.coolant = { id: 'coolant', amount: 40 }; }
        else if (st.kind === 'rover') { st.slots.fuel = { id: 'fuel', amount: 100 }; st.fuelKg = 100; st.wearPct = 0; }
        else if (st.kind === 'drone') { st.energyEu = vehicles.getDroneStats(st).maxEnergyEu; st.wearPct = 0; }
        else if (st.kind === 'rocket_pad') { st.slots.fuel = { id: 'fuel', amount: 1000 }; st.fuelKg = 1000; st.wearPct = 0; }
        else if (st.kind === 'quantum_beacon') { st.beaconChargeEu = 50000; st.beaconReady = true; }
        if (def?.reagentId) st.reagentKg = def.maxReagentKg || 10;
        if (def?.bioStationType) st.slots.feed = { id: def.feedItemId, amount: def.maxFeedKg || 10 };
        structures.syncMachineSlots?.(st);
        cnt++;
      }
      for (const obj of Object.values(inventory.slots)) {
        const def = obj && CATALOG[obj.id];
        if (!def) continue;
        if (def.usesCharge) obj.chargeEu = def.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
        if (def.usesCoolant) obj.coolantCharge = 100;
        if (def.usesFilter) obj.filterCharge = 100;
      }
      refreshRelatedUI();
      app.ui.addLog(`[Творч.] Заряжено и заправлено структур рядом: ${cnt} (+ все гаджеты в инвентаре).`);
    },
    onFinishAllProjections: () => {
      let cnt = 0;
      const { structures, powerGrid, logistics, player } = app;
      const angDist = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
      for (const st of structures.structures) if (!st.built && Math.hypot(st.x - player.x, st.y - player.y) <= 80) { finishStructInstant(st); cnt++; }
      for (const c of powerGrid.cables) if (!c.built && Math.hypot(c.ax - player.x, c.ay - player.y) <= 95) { c.deliveredM = c.lengthM; c.built = true; cnt++; }
      for (const l of logistics.lines) if (!l.built && Math.hypot(l.ax - player.x, l.ay - player.y) <= 95) { l.deliveredIronKg = l.needIronKg; l.built = true; cnt++; }
      for (const t of structures.tunnels) {
        if (t.built || Math.hypot(t.ax - player.x, t.ay - player.y) > 95) continue;
        t.built = true;
        const dA = structures.findById(t.fromDomeId), dB = structures.findById(t.toDomeId);
        if (dA && !dA.entrances.some(a => angDist(a, t.angA) < 0.35)) dA.entrances.push(t.angA);
        if (dB && !dB.entrances.some(a => angDist(a, t.angB) < 0.35)) dB.entrances.push(t.angB);
        cnt++;
      }
      refreshRelatedUI();
      app.ui.addLog(`[Творч.] Достроено проекций вокруг: ${cnt}.`);
    },
    onClearNearbyHostiles: () => {
      const { entities, player } = app;
      const kM = entities.monsters.filter(m => Math.hypot(m.x - player.x, m.y - player.y) > 30);
      const kH = entities.hives.filter(h => Math.hypot(h.x - player.x, h.y - player.y) > 30);
      const kA = entities.animals.filter(a => !(a.behavior === 'predator' && Math.hypot(a.x - player.x, a.y - player.y) <= 30));
      const rem = (entities.monsters.length - kM.length) + (entities.hives.length - kH.length) + (entities.animals.length - kA.length);
      entities.monsters = kM; entities.hives = kH; entities.animals = kA;
      entities.projectiles = entities.projectiles.filter(p => !p.fromEnemy);
      entities.puddles = entities.puddles.filter(p => !p.fromEnemy);
      app.ui.addLog(`[Творч.] Удалено врагов/ульев/хищников в 30 м: ${rem}.`);
    },
    onSpawnEntity: (kind, id) => {
      const { player, world, time, entities } = app;
      const dist = kind === 'animal' ? 6.0 : 5.0;
      const ang = player.facingRad || 0;
      const sx = Number((player.x + Math.cos(ang) * dist).toFixed(2)), sy = Number((player.y + Math.sin(ang) * dist).toFixed(2));
      if (world.isMountainBarrierAt(sx, sy, 1.5)) { app.ui.addLog('[Творч.] Нельзя спавнить в горах!', 'warn'); return; }
      const bId = world.getBiomeSampleAt(sx, sy, time.hourOfDay).biomeId || 'meadow';
      if (kind === 'monster') {
        const m = entities.createMonsterInstance(id, sx, sy, bId, null);
        if (m) app.ui.addLog(`[Творч.] Заспавнен: ${m.name}.`);
      } else if (kind === 'hive') {
        const bioItemId = bId === 'red_meadow' ? 'bio_exotic' : ['magma_rifts', 'cryo_crystals', 'acid_swamp', 'toxic_forest', 'desert', 'scorched_wasteland'].includes(bId) ? 'bio_rare' : 'bio_common';
        const maxHp = bioItemId === 'bio_exotic' ? 240 : bioItemId === 'bio_rare' ? 175 : 120;
        const hive = { id: `hv_cr_${crSpawnSeq++}`, biomeId: bId, name: 'Улей (Творч.)', x: sx, y: sy, radius: 1.1, hp: maxHp, maxHp, armor: 0, bioItemId, bioStock: 10, maxBioStock: 10, spawnTimerSec: 20, maxMobs: 2 };
        entities.hives.push(hive);
        entities.spawnHiveDefender(hive, world);
        entities.bumpIds();
        app.ui.addLog('[Творч.] Заспавнен Улей с защитником.');
      } else if (kind === 'animal') {
        const def = REGISTRY.get('animals', id);
        if (!def) return;
        const sizeMult = Number((0.80 + Math.random() * 0.45).toFixed(2));
        const scale = Number(((def.baseScale || 1.0) * sizeMult).toFixed(2));
        const maxHp = Math.max(5, Math.round(((def.hpRange[0] + def.hpRange[1]) / 2) * sizeMult));
        entities.animals.push({
          id: `an_cr_${crSpawnSeq++}`, herdId: null, typeKey: def.id, name: def.name, icon: def.icon || def.id,
          sizeMult, scale,
          behavior: def.behavior || 'skittish', x: sx, y: sy, homeX: sx, homeY: sy, hp: maxHp, maxHp,
          speedKmh: Number(((def.speedKmhRange[0] + def.speedKmhRange[1]) / 2).toFixed(2)),
          damage: Math.max(1, Math.round(((def.damageRange[0] + def.damageRange[1]) / 2) * sizeMult)),
          aggroRange: def.aggroRange || 0, fleeRange: def.fleeRange || 0,
          fleeHpPct: 0.22, lowHpFleeing: false, senseMult: 1.0, sensePhase: 0, senseFreq: 0.35,
          attackCd: def.attackCd || 1.15, attackTimer: 0, provokedTimer: 0, fleeTimer: 0,
          fleeOffsetRad: 0, fleeDirTimer: 0, wasFleeing: false, postFleeCooldown: 0,
          hitSlowPct: 0, hitSlowTimer: 0, retreating: false, envRetreatTimer: 0,
          wallSlideSign: 1, wanderAngle: Math.random() * Math.PI * 2, wanderTimer: 2,
        });
        entities.bumpIds();
        app.ui.addLog(`[Творч.] Заспавнено животное: ${def.name}.`);
      }
    },
  });

  return { state, ui, syncFlags, resetState, applyState, getSnapshot, finishStructInstant, teleportPlayerTo, findBiomeTeleportPos, giveItem, refreshRelatedUI };
}