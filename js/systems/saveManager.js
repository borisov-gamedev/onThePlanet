import { CONFIG } from '../config.js';

const SETTINGS_KEY = 'ps_settings_v2';
const INDEX_KEY = 'ps_saves_index_v2';
const DATA_PREFIX = 'ps_save_data_';

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export class SaveManager {
  constructor() {
    this.activeSaveId = null;
    this.settings = this.loadSettings();
  }

  loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          soundOn: parsed.soundOn !== false,
          lang: ['ru', 'en', 'tr'].includes(parsed.lang) ? parsed.lang : 'ru',
        };
      }
    } catch (_e) { /* ignore */ }
    return { soundOn: true, lang: 'ru' };
  }

  saveSettings(patch = {}) {
    this.settings = { ...this.settings, ...patch };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch (_e) { /* ignore */ }
    return this.settings;
  }

  listSaves() {
    try {
      const raw = localStorage.getItem(INDEX_KEY);
      const list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return [];
      return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } catch (_e) {
      return [];
    }
  }

  writeIndex(list) {
    try { localStorage.setItem(INDEX_KEY, JSON.stringify(list)); return true; }
    catch (_e) { return false; }
  }

  createSaveMeta(name) {
    const id = `sv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();
    const cleanName = (name || '').trim() || `Колония #${this.listSaves().length + 1}`;
    const meta = {
      id,
      name: cleanName,
      createdAt: now,
      updatedAt: now,
      worldSeed: Math.floor(1000 + Math.random() * 899999),
      day: 1,
      hour: 8,
      subseason: 'Поздняя весна',
      biomeName: 'Поляна',
      hp: 100,
      equipPreview: {},
      activeHandId: null,
    };
    const list = this.listSaves();
    list.unshift(meta);
    this.writeIndex(list);
    this.activeSaveId = id;
    return meta;
  }

  deleteSave(saveId) {
    const list = this.listSaves().filter(s => s.id !== saveId);
    this.writeIndex(list);
    try { localStorage.removeItem(DATA_PREFIX + saveId); } catch (_e) { /* ignore */ }
    if (this.activeSaveId === saveId) this.activeSaveId = null;
  }

  loadSaveData(saveId) {
    try {
      const raw = localStorage.getItem(DATA_PREFIX + saveId);
      return raw ? JSON.parse(raw) : null;
    } catch (_e) {
      return null;
    }
  }

  saveCurrentGame(systems, explicitSaveId = null) {
    const saveId = explicitSaveId || this.activeSaveId;
    if (!saveId) return { ok: false, error: 'Нет активного слота сохранения.' };

    const { time, player, inventory, research, world, structures, powerGrid, logistics, entities, vehicles, gameStats } = systems;
    const biome = world.getBiomeAtWorldPos(player.x, player.y);

    const equipPreview = {};
    for (const sid of ['head', 'respirator', 'outerwear', 'armor', 'backpack']) {
      if (inventory.slots[sid]?.id) equipPreview[sid] = { id: inventory.slots[sid].id };
    }
    const activeHandId = player.getActiveBeltSlotInfo()?.item?.id || null;

    const snapshot = {
      version: 2,
      worldSeed: CONFIG.WORLD_SEED,
      time: {
        totalGameSeconds: time.totalGameSeconds,
        skyIdx: time.skyIdx, targetSkyIdx: time.targetSkyIdx, skyKey: time.skyKey,
        windLevel: time.windLevel, targetWindLevel: time.targetWindLevel, windId: time.windId,
        windSpeedMs: time.windSpeedMs, windAngleRad: time.windAngleRad,
        nextWeatherStepSec: time.nextWeatherStepSec, nextTargetRollSec: time.nextTargetRollSec,
        lastAnomalyDay: time.lastAnomalyDay, dailyTempAnomaly: time.dailyTempAnomaly, targetDailyAnomaly: time.targetDailyAnomaly,
        storms: deepClone(time.storms),
      },
      player: {
        x: player.x, y: player.y, facingRad: player.facingRad, alive: player.alive, deathReason: player.deathReason,
        hp: player.hp, hunger: player.hunger, thirst: player.thirst, wakefulness: player.wakefulness,
        bodyTemp: player.bodyTemp, sensorTempReading: player.sensorTempReading, prevAmbientTemp: player.prevAmbientTemp,
        freezing: player.freezing, overheating: player.overheating, wetness: player.wetness,
        suffocation: player.suffocation, cryoBurn: player.cryoBurn, medTolerance: player.medTolerance,
        acid: player.acid, toxicity: player.toxicity, radiation: player.radiation,
        respawnShockHours: player.respawnShockHours || 0,
        implants: deepClone(player.implants),
        activeHotbarIndex: player.activeHotbarIndex,
        isHidingInTent: player.isHidingInTent, hidingTentId: player.hidingTentId, hidingShelterKind: player.hidingShelterKind,
      },
      inventory: {
        slots: deepClone(inventory.slots),
        implantCarryBonusKg: inventory.implantCarryBonusKg || 0,
      },
      research: {
        unlocked: [...research.unlocked],
        computerModules: [...research.computerModules],
        progress: deepClone(research.progress || {}),
      },
      world: {
        chunks: [...world.chunks.entries()],
        plantedBushes: deepClone(world.plantedBushes),
        lootDrops: deepClone(world.lootDrops),
        mapMarkers: deepClone(world.mapMarkers),
        fogCells: world.fogCells ? [...world.fogCells] : [],
        fogRevealedRects: deepClone(world.fogRevealedRects || []),
        fogRevealedCircles: deepClone(world.fogRevealedCircles || []),
        seaPonds: deepClone(world.seaPonds ? [...world.seaPonds.entries()] : []),
        blastedCliffs: deepClone(world.blastedCliffs || []),
      },
      structures: {
        structures: deepClone(structures.structures),
        tunnels: deepClone(structures.tunnels),
      },
      powerGrid: { cables: deepClone(powerGrid.cables) },
      logistics: { lines: deepClone(logistics.lines) },
      entities: {
        monsters: deepClone(entities.monsters),
        animals: deepClone(entities.animals),
        corpses: deepClone(entities.corpses),
        hives: deepClone(entities.hives),
        lonerEvolution: deepClone(entities.lonerEvolution),
        globalHiveEvo: deepClone(entities.globalHiveEvo),
      },
      vehicles: { mountedId: vehicles.mountedId },
      gameStats: deepClone(gameStats),
      creative: systems.creativeState ? deepClone(systems.creativeState) : null,
    };

    try {
      localStorage.setItem(DATA_PREFIX + saveId, JSON.stringify(snapshot));
    } catch (_e) {
      return { ok: false, error: 'Не хватило места в localStorage браузера! Удалите старые сохранения.' };
    }

    const list = this.listSaves();
    const idx = list.findIndex(s => s.id === saveId);
    const metaUpdate = {
      updatedAt: Date.now(),
      worldSeed: CONFIG.WORLD_SEED,
      day: time.day,
      hour: Math.floor(time.hourOfDay),
      subseason: time.getSeason().name,
      biomeName: biome?.name || 'Поляна',
      hp: Math.round(player.hp),
      equipPreview,
      activeHandId,
    };
    if (idx !== -1) list[idx] = { ...list[idx], ...metaUpdate };
    else list.unshift({ id: saveId, name: `Колония #${list.length + 1}`, createdAt: Date.now(), ...metaUpdate });

    this.writeIndex(list);
    return { ok: true };
  }

  applySnapshot(snap, systems) {
    const { time, player, inventory, research, world, structures, powerGrid, logistics, entities, vehicles, gameStats } = systems;

    CONFIG.WORLD_SEED = snap.worldSeed || 1337;

    // Время и погода
    Object.assign(time, snap.time);
    time.activeTask = null;

    // Инвентарь и игрок
    inventory.slots = deepClone(snap.inventory?.slots || {});
    inventory.migrateLegacySlots?.();
    player.resetState(snap.player?.x || 0, snap.player?.y || 0);
    Object.assign(player, deepClone(snap.player || {}));
    inventory.implantCarryBonusKg = snap.inventory?.implantCarryBonusKg || player.getImplantBonuses().carryBonusKg || 0;
    inventory.carryLimitMult = player.hasRespawnShock?.() ? 0.85 : 1.0;

    // Исследования (включая приостановленный прогресс)
    research.unlocked = new Set(snap.research?.unlocked || []);
    research.computerModules = new Set(snap.research?.computerModules || []);
    research.progress = deepClone(snap.research?.progress || {});

    // Мир
    world.chunks = new Map(snap.world?.chunks || []);
    world.ponds = [];
    for (const ch of world.chunks.values()) {
      if (ch.entitiesSpawned === undefined) ch.entitiesSpawned = true;
      for (const n of (ch.nodes || [])) if (n.kind === 'pond') world.ponds.push(n);
    }
    world.plantedBushes = deepClone(snap.world?.plantedBushes || []);
    world.lootDrops = deepClone(snap.world?.lootDrops || []);
    world.mapMarkers = deepClone(snap.world?.mapMarkers || []);
    world.fogCells = new Set(snap.world?.fogCells || []);
    world.fogRevealedRects = deepClone(snap.world?.fogRevealedRects || []);
    world.fogRevealedCircles = deepClone(snap.world?.fogRevealedCircles || []);
    if (!world.fogCells.size && !world.fogRevealedRects.length && !world.fogRevealedCircles.length && world.chunks.size) world.seedFogFromExploredChunks?.();
    world.seaPonds = new Map(deepClone(snap.world?.seaPonds || []));
    world.blastedCliffs = deepClone(snap.world?.blastedCliffs || []);
    world.bumpIds?.();

    // Структуры, тоннели, кабели, логистика
    structures.structures = deepClone(snap.structures?.structures || []).filter(s => s && s.kind !== 'stone_windbreak');
    structures.tunnels = deepClone(snap.structures?.tunnels || []);
    structures.bumpIds?.();
    structures.migrateAllMachineSlots?.();

    powerGrid.cables = deepClone(snap.powerGrid?.cables || []);
    powerGrid.bumpIds?.();

    logistics.lines = deepClone(snap.logistics?.lines || []);
    logistics.bumpIds?.();

    // Сущности и транспорт
    entities.monsters = deepClone(snap.entities?.monsters || []);
    entities.animals = deepClone(snap.entities?.animals || []);
    entities.corpses = deepClone(snap.entities?.corpses || []);
    entities.hives = deepClone(snap.entities?.hives || []);
    entities.puddles = [];
    entities.projectiles = [];
    entities.lonerEvolution = deepClone(snap.entities?.lonerEvolution || {});
    if (snap.entities?.globalHiveEvo) entities.globalHiveEvo = deepClone(snap.entities.globalHiveEvo);
    entities.bumpIds?.();

    vehicles.mountedId = snap.vehicles?.mountedId || null;
    if (snap.gameStats) Object.assign(gameStats, snap.gameStats);
  }
}