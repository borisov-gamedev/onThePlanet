import { REGISTRY } from './registry.js';
import { CONFIG, CATALOG } from './config.js';
import { GameTime } from './systems/time.js';
import { Inventory, EQUIP_SLOT_IDS } from './systems/inventory.js';
import { World } from './systems/world.js';
import { Player } from './systems/player.js';
import { EntityManager } from './systems/entities.js';
import { ResearchManager, CPU_SPECS, formatBytes, formatHz } from './systems/research.js';
import { StructureManager, STRUCTURE_DEFS, isDomeKind, getDomeUpgradeDef, getBarrelUpgradeDef, getWaterTankMaxLiters, clampDomeRadius, getSocketWorldPos, getWallModuleWorldPos, AIRLOCK_UPGRADES, syncDomeDoors, getDomeDoorWorldPos } from './systems/structures.js';
import { PowerGrid } from './systems/powerGrid.js';
import { LogisticsManager } from './systems/logistics.js';
import { VehicleManager } from './systems/vehicles.js';
import { planFastTravel, samplePointOnPath } from './systems/travel.js';
import { planCraft } from './systems/craftPlanner.js';
import { analyzeSelectionArea } from './systems/areaActions.js';
import { SaveManager } from './systems/saveManager.js';
import { CssRenderer } from './renderer.js';
import { UI } from './ui/ui.js';
import { StructureUI } from './ui/structureUI.js';
import { AtmosphereFX } from './systems/atmosphere.js';
import { TRACKED_DEBUFFS, getActiveDebuffKeys, createDebuffAlertController } from './app/debuffAlerts.js';
import { createAreaController } from './app/areaController.js';
import { createCombatController } from './app/combatController.js';
import { createCreativeController } from './app/creativeController.js';
import { createSessionController } from './app/sessionController.js';

const AUTOSAVE_INTERVAL_SEC = 5 * 60; // Автосохранение каждые 5 минут

const time = new GameTime();
const inventory = new Inventory();
const world = new World();
world._timeRef = time;
const player = new Player(inventory);
const entities = new EntityManager();
const research = new ResearchManager();
const structures = new StructureManager();
const powerGrid = new PowerGrid();
const logistics = new LogisticsManager();
const vehicles = new VehicleManager();
const saveManager = new SaveManager();
const renderer = new CssRenderer();
const atmosphere = new AtmosphereFX();

const input = { up: false, down: false, left: false, right: false, sprint: false };
let mouseScreen = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let hoveredTarget = null;
let hoveredRef = null;
let pinnedMobRef = null;
let tooltipRefreshTimer = 0;
let hoverHideTimer = 0;
let pinHideTimer = 0;
let hoverAnchorX = 0;
let hoverAnchorY = 0;
let pinAnchorX = 0;
let pinAnchorY = 0;
let leftMouseDown = false;
let rightMouseDown = false;
let placingKind = null, placingOptions = {}, plantingSprout = null;
let cableMode = { active: false, fromId: null };
let logisticsMode = { active: false, kind: null, fromId: null };
let tunnelMode = { active: false, fromDomeId: null };
let areaSelectMode = { active: false, dragging: false, rect: null };
let dismantleMode = false, deathHandled = false, currentLightLevel = 1.0;
let burnTextCd = 0, tentHintCd = 0, stationUiRefreshTimer = 0;
let gameSessionActive = false, autoSaveTimer = 0;
const gameStats = { killsCount: 0, deathsCount: 0, craftedCount: 0, sandboxMode: false };
let ui, structureUI, debuffs, area, combat, session, creative;

const app = {
  time, player, inventory, research, world, structures,
  powerGrid, logistics, entities, vehicles, saveManager, renderer, atmosphere, gameStats,
  get ui() { return ui; },
  get structureUI() { return structureUI; },
  get debuffs() { return debuffs; },
  get creative() { return creative; },
  get gameSessionActive() { return gameSessionActive; },
  set gameSessionActive(v) { gameSessionActive = v; },
  get autoSaveTimer() { return autoSaveTimer; },
  set autoSaveTimer(v) { autoSaveTimer = v; },
  get areaSelectMode() { return areaSelectMode; },
  set areaSelectMode(v) { areaSelectMode = v; },
  get currentLightLevel() { return currentLightLevel; },
  set currentLightLevel(v) { currentLightLevel = v; },
  get deathHandled() { return deathHandled; },
  set deathHandled(v) { deathHandled = v; },
  get rightMouseDown() { return rightMouseDown; },
  set rightMouseDown(v) { rightMouseDown = v; },
  getAllSystems: () => getAllSystems(),
  clearInput: () => clearInput(),
  clearActionModes: () => clearActionModes(),
  cancelActiveTaskAll: (r) => cancelActiveTaskAll(r),
  checkCanAccelerate: () => checkCanAccelerate(),
  ensureChunksAndSpawn: (s) => ensureChunksAndSpawn(s),
  getAmbientAtPlayer: () => getAmbientAtPlayer(),
  getStructCtx: () => getStructCtx(),
  formatDurationMin: (m) => formatDurationMin(m),
  grantYields: (y, x, cy, silent, meta) => grantYields(y, x, cy, silent, meta),
  resetHoverAndPin: () => { hoveredRef = null; hoveredTarget = null; pinnedMobRef = null; },
  resetTransientFlags: () => {
    deathHandled = false;
    burnTextCd = 0; tentHintCd = 0; stationUiRefreshTimer = 0;
    hoveredTarget = null; hoveredRef = null; pinnedMobRef = null; tooltipRefreshTimer = 0;
    hoverHideTimer = 0; pinHideTimer = 0; leftMouseDown = false; rightMouseDown = false; currentLightLevel = 1.0;
  },
};

const getAllSystems = () => ({
  time, player, inventory, research, world, structures,
  powerGrid, logistics, entities, vehicles, gameStats,
  creativeState: creative?.getSnapshot ? creative.getSnapshot() : null,
});

function clearInput() {
  input.up = false; input.down = false; input.left = false; input.right = false; input.sprint = false;
  leftMouseDown = false; rightMouseDown = false;
}

function clearActionModes() {
  placingKind = null; placingOptions = {}; plantingSprout = null;
  cableMode = { active: false, fromId: null };
  logisticsMode = { active: false, kind: null, fromId: null };
  tunnelMode = { active: false, fromDomeId: null };
  areaSelectMode = { active: false, dragging: false, rect: null };
  dismantleMode = false;
  if (typeof ui !== 'undefined') ui.hud?.setAreaSelectActive(false);
}

function cancelActiveTaskAll(reason = null) {
  if (player.isInCryoPod && player.cryoPodId) {
    const pod = structures.findById(player.cryoPodId);
    if (pod) pod.cryoActive = false;
  }
  player.isInCryoPod = false; player.cryoPodId = null;
  player.isSleepingInTent = false;
  player.isSleepingOnGround = false;
  player.isLongWaiting = false;
  player.longWaitBaseRootId = null;
  player.isForcedSleeping = false;
  time.cancelTask(reason);
}

function ensureChunksAndSpawn(syncAll = false) {
  const half = renderer.getViewHalfMeters();
  const viewGuard = { x: player.x, y: player.y, halfW: half.w || 22, halfH: half.h || 13 };
  const created = syncAll
    ? world.ensureChunksAround(player.x, player.y, 3, viewGuard)
    : world.stepChunkQueue(player.x, player.y, 3, viewGuard, 1, 2.5);
  const spawnedNewPond = created.some(ch => ch.chunk.nodes.some(n => n.kind === 'pond'));

  const pCx = Math.floor(player.x / CONFIG.CHUNK_SIZE_M);
  const pCy = Math.floor(player.y / CONFIG.CHUNK_SIZE_M);
  let entSpawnedNow = 0;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const cx = pCx + dx, cy = pCy + dy;
      const ch = world.chunks.get(world.chunkKey(cx, cy));
      if (!ch || ch.entitiesSpawned) continue;
      ch.entitiesSpawned = true;
      entities.spawnLonersInChunk(cx, cy, ch.biomeId, world, time);
      entSpawnedNow++;
      if (!syncAll && entSpawnedNow >= 1) break;
    }
    if (!syncAll && entSpawnedNow >= 1) break;
  }
  if (spawnedNewPond) {
    entities.hives = entities.hives.filter(h => !world.isPointInAnyPond(h.x, h.y, 0.5));
    for (const list of [entities.animals, entities.monsters]) {
      for (const c of list) {
        if (world.isPointInAnyPond(c.x, c.y, 0.0)) {
          const pushed = world.constrainMovementByWater(c.x, c.y, c.x, c.y, 0.0);
          c.x = pushed.x; c.y = pushed.y;
        }
        if (world.isPointInAnyPond(c.homeX, c.homeY, 0.0)) {
          const pushedH = world.constrainMovementByWater(c.homeX, c.homeY, c.homeX, c.homeY, 0.0);
          c.homeX = pushedH.x; c.homeY = pushedH.y;
        }
      }
    }
  }
}

const getAmbientAtPlayer = () => {
  const s = world.getBiomeSampleAt(player.x, player.y, time.hourOfDay);
  return time.getAmbientTemp(s.tempOffset, s.isExtreme);
};
const getStructCtx = () => ({ player, structures, research, world, powerGrid, logistics, vehicles, time, lightLevel: currentLightLevel, ambientTemp: getAmbientAtPlayer() });
const formatDurationMin = (m) => { m = Math.round(m); return m >= 1440 ? `${(m / 1440).toFixed(1)} сут` : m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60 ? (m % 60) + ' мин' : ''}`.trim() : `${m} мин`; };

function drinkWaterLiters(availL, waterType, isMax = true) {
  const P = CONFIG.PLAYER, hasBio = inventory.hasSensor('bio');
  const missMl = Math.max(0, P.MAX_THIRST - player.thirst), targetMl = (!hasBio && isMax) ? Math.max(0, missMl - Math.random() * 35) : missMl;
  const drunkL = Number(Math.min(availL, targetMl / 1000).toFixed(3));
  if (drunkL <= 0.005) { ui.addLog('Вы уже полностью утолили жажду.'); return 0; }
  player.thirst = Math.min(P.MAX_THIRST, player.thirst + drunkL * 1000);
  if (waterType === 'dirty') { player.toxicity += Number((drunkL * CONFIG.WATER.DIRTY_TOX_PER_L).toFixed(2)); ui.addLog(`Грязная вода (${Math.round(drunkL * 1000)} мл)! Токсичность выросла!`, 'danger'); }
  else ui.addLog('Вы выпили чистой воды.');
  return drunkL;
}

function fillFlaskObject(flaskInfo, sourceType, availL) {
  if (flaskInfo.def.cannotRefill) return 0;
  const obj = flaskInfo.item, maxAdd = Number(Math.min(Math.max(0, flaskInfo.def.maxLiters - (obj.waterLiters || 0)), availL).toFixed(2));
  if (maxAdd < 0.02) return 0;
  if ((obj.waterLiters || 0) <= 0.01) obj.waterType = sourceType; else if (obj.waterType !== sourceType) obj.waterType = 'dirty';
  obj.waterLiters = Number(((obj.waterLiters || 0) + maxAdd).toFixed(2));
  return maxAdd;
}



function openGroundOrShelterSleep() {
  if (!gameSessionActive || !player.alive || isAnyModalOpen() || time.activeTask) return;
  if (player.isHidingInTent && player.hidingTentId) {
    structureUI.openSleepModal({ stId: player.hidingTentId, title: 'Спать', subtitle: `Сон в «${STRUCTURE_DEFS[player.hidingShelterKind]?.name || 'укрытии'}»` }, getStructCtx());
  } else {
    structureUI.openSleepModal({ stId: null, title: 'Спать', subtitle: 'Сон на земле (без защиты от ветра и дождя)' }, getStructCtx());
  }
}

ui = new UI({
  onSelectHotbar: (idx) => { player.activeHotbarIndex = player.activeHotbarIndex === idx ? -1 : idx; },
  onOpenGroundSleep: () => openGroundOrShelterSleep(),
  onToggleAreaSelect: () => area.toggleSelectMode(),
  onSortInventory: () => { inventory.sortInventory(); ui.renderInventoryModal(player, research, currentLightLevel); },
  onDropSack: () => {
    const entries = inventory.extractSackContents();
    if (!entries) { ui.addLog('У вас не надет рюкзак/мешок.'); return; }
    world.addLootDrop({ x: player.x, y: player.y, kind: 'sack', entries, createdHour: time.totalGameHours });
    ui.addLog('Рюкзак сброшен (отмечен маячком и на карте).', 'warn');
    ui.renderInventoryModal(player, research, currentLightLevel);
  },
  onCancelTask: () => {
    if (player.isForcedSleeping) { ui.addLog('Нельзя прервать принудительный сон.', 'warn'); return; }
    cancelActiveTaskAll('Действие отменено.');
  },
  onDebuffAlertContinue: () => debuffs.handleContinue(),
  onDebuffAlertPause: () => debuffs.handlePause(),
  onRefreshModal: () => ui.renderInventoryModal(player, research, currentLightLevel),
  onToggleFireStation: (stId) => {
    const st = structures.findById(stId);
    if (!st) return;
    structures.syncFuelFields(st);
    if (st.lit) { st.lit = false; ui.addLog(`${STRUCTURE_DEFS[st.kind].name} потушен.`); }
    else {
      if (st.fuelKg < 0.02) { ui.addLog('Сначала положите топливо в слот!', 'warn'); return; }
      if (st.kind === 'campfire') { const chk = structures.canLightFireAt(st.x, st.y, time.getSkyInfo(), time.getWindInfo(), world); if (!chk.ok) { ui.addLog(chk.reason, 'danger'); return; } }
      st.lit = true; ui.addLog(`${STRUCTURE_DEFS[st.kind].name} разожжён.`);
    }
    ui.renderInventoryModal(player, research, currentLightLevel);
  },
  onPotPourIn: (stId) => { const res = structures.pourIntoStationPot(structures.findById(stId), inventory); ui.addLog(res.ok ? `Налито ${res.liters} л.` : res.error, res.ok ? '' : 'warn'); ui.renderInventoryModal(player, research, currentLightLevel); },
  onPotTakeOut: (stId) => { const res = structures.takeFromStationPot(structures.findById(stId), inventory); ui.addLog(res.ok ? `Забрано ${res.liters} л.` : res.error, res.ok ? '' : 'warn'); ui.renderInventoryModal(player, research, currentLightLevel); },
  onStartCableFromStation: (stId) => { clearActionModes(); cableMode = { active: true, fromId: stId }; ui.addLog('Кликните ЛКМ по второй точке подключения кабеля.'); },
  onStationAction: (stId, act, arg = null) => {
    const st = structures.findById(stId); if (!st) return;
    if (act === 'server_water') {
      const fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
      if (!fl) { ui.addLog('Нужна фляга или кастрюля с Чистой водой!', 'warn'); return; }
      const add = Number(Math.min(100 - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2));
      if (add > 0.01) {
        st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + add).toFixed(2));
        fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2));
        if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
        ui.addLog(`Залито ${add} л Чистой воды в контур сервера.`);
      }
    } else if (act === 'take_all_out') {
      const n = structures.getMachineOutSlotCount(st.kind) || 6;
      for (let i = 0; i < n; i++) {
        const o = st.slots?.[`out_${i}`];
        if (!o || o.amount <= 0.001) continue;
        if (inventory.addItem(o.id, o.amount, o.durability ?? null, o)) delete st.slots[`out_${i}`];
      }
      structures.syncMachineSlots(st);
      ui.addLog('Ресурсы забраны из ячеек!');
    } else if (act === 'nuclear_water') {
      const fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
      if (!fl) { ui.addLog('Нужна Чистая вода!', 'warn'); return; }
      const add = Number(Math.min(150 - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2));
      if (add > 0.01) {
        st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + add).toFixed(2));
        fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2));
        if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
        ui.addLog(`Залито ${add} л Чистой воды в АЭС.`);
      }
    } else if (act === 'pour_raw_water') {
      const fl = inventory.findFlaskSlots(true).find(f => (f.item.waterLiters || 0) > 0.05); if (!fl) return;
      if (fl.item.waterType === 'radioactive') { ui.addLog('Радиоактивную воду чистит только Станция дезактивации!', 'danger'); return; }
      const add = Number(Math.min(100 - (st.inputWaterLiters || 0), fl.item.waterLiters).toFixed(2));
      if (add > 0.01) {
        st.inputWaterType = fl.item.waterType; st.inputWaterLiters = Number(((st.inputWaterLiters || 0) + add).toFixed(2));
        fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2));
        if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
      }
    } else if (act === 'load_clean_water') {
      const fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
      if (!fl) { ui.addLog('Нужна Чистая вода!', 'warn'); return; }
      const add = Number(Math.min(100 - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2));
      if (add > 0.01) {
        st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + add).toFixed(2));
        fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2));
        if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
      }
    } else if (act === 'take_fuel' && (st.fuelLiters || 0) >= 0.1) {
      const a = Number(st.fuelLiters.toFixed(2)); st.fuelLiters = 0; grantYields({ fuel: a }, st.x, st.y);
    } else if (act === 'barrel_to_flask') {
      const fl = inventory.findFlaskSlots(true).find(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
      if (!fl) { ui.addLog('Нет свободной фляги или кастрюли.', 'warn'); return; }
      const add = fillFlaskObject(fl, st.waterType, st.waterLiters);
      if (add > 0) { st.waterLiters = Number(Math.max(0, st.waterLiters - add).toFixed(2)); if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; } ui.addLog(`Набрано ${add.toFixed(2)} л.`); }
    } else if (act === 'flask_to_barrel') {
      const fl = inventory.findFlaskSlots(true).find(f => (f.item.waterLiters || 0) > 0.02); if (!fl) return;
      const maxL = getWaterTankMaxLiters(st), p = Number(Math.min(Math.max(0, maxL - st.waterLiters), fl.item.waterLiters).toFixed(2));
      if (p > 0.01) {
        if (st.waterLiters <= 0.01) st.waterType = fl.item.waterType; else if (st.waterType !== fl.item.waterType) st.waterType = 'dirty';
        st.waterLiters = Number((st.waterLiters + p).toFixed(2)); fl.item.waterLiters = Number((fl.item.waterLiters - p).toFixed(2));
        if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
      }
    } else if (act === 'barrel_drink') {
      const d = drinkWaterLiters(st.waterLiters, st.waterType, true);
      if (d > 0) { st.waterLiters = Number(Math.max(0, st.waterLiters - d).toFixed(2)); if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; } }
    } else if (act === 'barrel_empty') {
      st.waterLiters = 0; st.waterType = 'none';
    } else if (act === 'cryo_stasis') {
      structureUI.h.onStartCryoStasis?.(st.id, arg || 30); return;
    } else if (act === 'pod_hide') {
      structureUI.h.onToggleHideInTent?.(st.id); return;
    } else if (act === 'pod_sleep') {
      structureUI.openSleepModal({ stId: st.id, title: 'Спать', subtitle: 'Сон в Капсуле выживания' }, getStructCtx()); return;
    } else if (act === 'pod_wait') {
      structureUI.openLongWaitModal(st, getStructCtx()); return;
    /* MAIN_ROVER_ROCKET_ACTS_V1 */
    } else if (act === 'drone_mount' || act === 'rover_mount') {
      structureUI.h.onMountVehicle?.(st.id); return;
    } else if (act === 'drone_repair' || act === 'rover_repair' || act === 'rocket_repair') {
      structureUI.h.onVehicleAction?.(st.id, 'repair');
    } else if (act === 'rocket_launch') {
      structureUI.h.onLaunchRocket?.(st.id, arg); return;
    }
    ui.renderInventoryModal(player, research, currentLightLevel);
  },
  onRemoveConveyor: (id) => {
    const r = logistics.removeLine(id, inventory, world, time.totalGameHours, player);
    if (r) ui.addLog(`Конвейер разобран (+${r.backIron} кг железа${r.returnedCargoKg > 0 ? `, груз +${r.returnedCargoKg} кг в инвентарь` : ''}).`, 'warn');
  },
  onPlacePortableStart: (slotId, structKind) => { if (player.isHidingInTent) { ui.addLog('Сначала выйдите из укрытия (WASD).', 'warn'); return; } clearActionModes(); placingKind = structKind; placingOptions = { isPortable: true, portableSlotId: slotId }; ui.toggleInventory(false); },
  onToggleFlashlight: (slotId) => { const res = inventory.toggleFlashlight(slotId); ui.addLog(res.empty ? 'Фонарик разряжен (0% EU)! Зарядите в АКБ/генераторе.' : res.active ? 'Фонарик включён (свет 55%).' : 'Фонарик выключен.', res.empty ? 'warn' : ''); ui.renderInventoryModal(player, research, currentLightLevel); },
  onUseMedicine: (slotId) => {
    const obj = inventory.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def || !inventory.removeFromSlot(slotId, 1)) return;
    const res = player.applyMedicine(def);
    if (res) ui.addLog(`${def.name} (${res.effPct}% эфф.): ${[res.hpGain > 0 && `+${res.hpGain} HP`, res.radCure > 0 && `-${res.radCure} рад.`, res.toxCure > 0 && `-${res.toxCure} токс.`, res.wakeGain > 0 && `+${res.wakeGain}% бодр.`].filter(Boolean).join(', ')} • Толер.: ${res.tolNow}%.`);
    ui.renderInventoryModal(player, research, currentLightLevel);
  },
  onRefuelStorageReagent: (stId) => {
    const st = structures.findById(stId), def = st && STRUCTURE_DEFS[st.kind];
    if (!def?.reagentId) return;
    const take = Number(Math.min((def.maxReagentKg || 10) - (st.reagentKg || 0), inventory.getTotalAmount(def.reagentId, true), 2.0).toFixed(2));
    if (take >= 0.1 && inventory.consumeAmount(def.reagentId, take, true)) { st.reagentKg = Number(((st.reagentKg || 0) + take).toFixed(2)); ui.addLog(`Заправлено ${take} кг ${CATALOG[def.reagentId]?.name}.`); }
    ui.renderInventoryModal(player, research, currentLightLevel);
  },
  onEatFromSlot: (slotId, selectedKg, isEatMax = false) => {
    const obj = inventory.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def?.eat) return;
    const P = CONFIG.PLAYER, hasBio = inventory.hasSensor('bio');
    if (def.isDish || def.isCanned) {
      if (def.isCanned && obj.lidBurst) { ui.addLog('Крышка консервов лопнула от мороза — при разморозке они испортятся!', 'danger'); return; }
      if (player.hunger >= P.MAX_HUNGER - 0.5 && player.thirst >= P.MAX_THIRST - 0.5) {
        ui.addLog('Вы уже сыты и не хотите пить.');
        return;
      }
      const got = inventory.removeFromSlot(slotId, 1);
      if (!got || got.error) return;
      const kcal = got.dishKcal ?? def.defaultKcal ?? (def.isCanned ? 1150 : 1200);
      const ml = got.dishMl ?? def.defaultMl ?? (def.isCanned ? 200 : 300);
      const lostKcal = Math.max(0, Math.round(player.hunger + kcal - P.MAX_HUNGER));
      const lostMl = Math.max(0, Math.round(player.thirst + ml - P.MAX_THIRST));
      player.hunger = Math.min(P.MAX_HUNGER, player.hunger + kcal);
      player.thirst = Math.min(P.MAX_THIRST, player.thirst + ml);
      const dTitle = got.dishName || def.name;
      const extra = [lostKcal > 0 && `излишек ${lostKcal} ккал`, lostMl > 0 && `излишек ${lostMl} мл`].filter(Boolean).join(', ');
      ui.addLog(`Съедено «${dTitle}» (+${kcal} ккал, +${ml} мл${extra ? `; ${extra} пропал` : ''}).`);
      ui.renderInventoryModal(player, research, currentLightLevel);
      return;
    }
    let needKg = obj.amount;
    if (def.eat.kcalPerKg) needKg = ((!hasBio && isEatMax) ? Math.max(0, P.MAX_HUNGER - player.hunger - Math.random() * 40) : Math.max(0, P.MAX_HUNGER - player.hunger)) / def.eat.kcalPerKg;
    else if (def.eat.mlPerKg) needKg = ((!hasBio && isEatMax) ? Math.max(0, P.MAX_THIRST - player.thirst - Math.random() * 35) : Math.max(0, P.MAX_THIRST - player.thirst)) / def.eat.mlPerKg;
    const take = Number(Math.min(obj.amount, selectedKg, needKg).toFixed(4));
    if (take <= 0.001) { ui.addLog(def.eat.kcalPerKg ? 'Вы уже сыты.' : 'Вы уже утолили жажду.'); return; }
    const got = inventory.removeFromSlot(slotId, take);
    if (!got || got.error) return;
    if (def.eat.kcalPerKg) player.hunger = Math.min(P.MAX_HUNGER, player.hunger + def.eat.kcalPerKg * got.amount);
    if (def.eat.mlPerKg) player.thirst = Math.min(P.MAX_THIRST, player.thirst + def.eat.mlPerKg * got.amount);
    if (def.eat.toxPerKg) { player.toxicity += def.eat.toxPerKg * got.amount; ui.addLog('Токсичная пища!', 'danger'); }
    ui.renderInventoryModal(player, research, currentLightLevel);
  },
  onDrinkFlask: (slotId) => { const o = inventory.slots[slotId]; if (!o || (o.waterLiters || 0) <= 0.01) return; const d = drinkWaterLiters(o.waterLiters, o.waterType, true); if (d > 0) { o.waterLiters = Number(Math.max(0, o.waterLiters - d).toFixed(2)); if (o.waterLiters <= 0.01) { o.waterLiters = 0; o.waterType = 'none'; } ui.renderInventoryModal(player, research, currentLightLevel); } },
  onEmptyFlask: (slotId) => { const o = inventory.slots[slotId]; if (o) { o.waterLiters = 0; o.waterType = 'none'; ui.addLog('Вода вылита.'); ui.renderInventoryModal(player, research, currentLightLevel); } },
  onPlantSproutStart: (slotId, speciesKey, explicitId = null, isCropFlag = false) => {
    if (player.isHidingInTent) { ui.addLog('Сначала выйдите из укрытия (WASD).', 'warn'); return; }
    clearActionModes();
    const isCrop = Boolean(isCropFlag || (!REGISTRY.get('bushSpecies', speciesKey) && REGISTRY.get('crops', speciesKey)));
    const sp = isCrop ? REGISTRY.get('crops', speciesKey) : REGISTRY.get('bushSpecies', speciesKey);
    const itemId = explicitId || inventory.slots[slotId]?.id || sp?.sproutItemId || 'bush_sprout';
    plantingSprout = {
      slotId, isCrop, speciesKey: sp ? sp.id : speciesKey, itemId,
      iconKey: CATALOG[itemId]?.iconKey || sp?.iconKey || 'bush_sprout',
      label: sp ? sp.name : (CATALOG[itemId]?.name || speciesKey),
    };
    ui.toggleInventory(false); ui.addLog(`Посадка «${plantingSprout.label}»: ЛКМ — посадить, ПКМ/Esc — отмена.`);
  },
  onRepairSlot: (slotId) => { const o = inventory.slots[slotId]; if (o && inventory.repairSlotObj(o)) ui.addLog(`${CATALOG[o.id].name} починен.`); ui.renderInventoryModal(player, research, currentLightLevel); },
  onRepairO2Hose: (slotId) => { const r = inventory.repairOxygenHose(slotId); ui.addLog(r.ok ? `Шланг кислородного баллона починен (${r.used}).` : r.error, r.ok ? '' : 'warn'); ui.renderInventoryModal(player, research, currentLightLevel); },
  onCanDish: (slotId) => { if (!research.isUnlocked('bp_canning')) { ui.addLog('Сначала изучите технологию «Консервирование»!', 'warn'); return; } const r = inventory.canDishFromSlot(slotId); ui.addLog(r.ok ? `Законсервировано: «${r.dishName}» (5 лет, не замораживать!).` : r.error, r.ok ? '' : 'warn'); ui.renderInventoryModal(player, research, currentLightLevel); },
  onDismantleFromSlot: (slotId, amount) => {
    const srcObj = inventory.slots[slotId];
    const itemName = srcObj ? (CATALOG[srcObj.id]?.name || srcObj.id) : 'Предмет';
    const res = inventory.dismantleSlotItem(slotId, amount);
    if (!res.ok) { ui.addLog(res.error || 'Нельзя разобрать этот предмет.', 'warn'); return; }
    for (const ov of (res.overflow || [])) {
      world.addOrMergeNearbyLooseItem(player.x, player.y, ov, time.totalGameHours, inventory.isStackable(ov.id));
    }
    const txt = Object.entries(res.yields).map(([k, v]) => `+${v} ${CATALOG[k]?.unit || ''} ${CATALOG[k]?.name || k}`).join(', ');
    ui.addLog(`Разобрано «${itemName}»: ${txt}${res.overflow?.length ? ' (часть упала рядом)' : ''}.`);
    renderer.spawnFloatText(player.x, player.y - 0.7, txt, '#95d5b2');
    ui.renderInventoryModal(player, research, currentLightLevel);
  },
  onDropFromSlot: (slotId, amount) => { const chk = inventory.canRemoveLiquidBioContainer(slotId, amount); if (!chk.ok) { ui.addLog(chk.error, 'warn'); return; } const d = inventory.removeFromSlot(slotId, amount); if (!d) return; if (d.error) { ui.addLog(d.error, 'warn'); return; } world.addOrMergeNearbyLooseItem(player.x, player.y, d, time.totalGameHours, inventory.isStackable(d.id)); ui.renderInventoryModal(player, research, currentLightLevel); },
  onQuickEquipToggle: (slotId) => handleQuickEquipToggle(slotId),
  onCraft: (recipeId, count, workbenchMode) => startCrafting(recipeId, count, Boolean(workbenchMode), false),
  onRequestTravel: (marker) => openFastTravelModal(marker),
  onCreativeTeleport: (x, y) => creative.teleportPlayerTo(x, y),
  onRespawn: () => {},
});
ui.currentWorld = world; ui.currentStructures = structures; ui.currentPlayer = player;

structureUI = new StructureUI({
  onRefreshBuildMenu: () => structureUI.renderBuildMenu(research, inventory),
  onSelectBuild: (kind, opts = {}) => { if (player.isHidingInTent) { ui.addLog('Выйдите из укрытия (WASD).', 'warn'); return; } clearActionModes(); placingKind = kind; placingOptions = (kind === 'dome' || kind === 'composite_dome') ? { radius: clampDomeRadius(opts.radius ?? CONFIG.DOME.DEFAULT_RADIUS_M) } : { ...opts }; },
  onStartDismantleMode: () => { if (player.isHidingInTent) { ui.addLog('Выйдите из укрытия (WASD).', 'warn'); return; } clearActionModes(); dismantleMode = true; ui.addLog('Режим разборки: кликните ЛКМ по структуре/розетке/линии.', 'warn'); },
  onStartCableMode: (fromId = null) => { if (player.isHidingInTent) return; clearActionModes(); cableMode = { active: true, fromId }; },
  onBuildCable: (id) => runCableBuild(id),
  onRemoveCable: (id) => { const r = powerGrid.removeCable(id, inventory, world, time.totalGameHours, player); if (r) ui.addLog(`Кабель снят (+${r.backM} м).`, 'warn'); },
  onStartLogisticsMode: (kind) => { clearActionModes(); logisticsMode = { active: true, kind, fromId: null }; },
  /* CREATIVE_LOGISTICS_TUNNEL_V1 */
  onBuildLogisticsLine: (id) => {
    const l = logistics.findById(id); if (!l || l.built) return;
    if (creative.state.enabled && creative.state.instantBuild) {
      l.deliveredIronKg = l.needIronKg; l.built = true;
      structureUI.closeStructure();
      ui.addLog(`[Творч.] ${l.kind === 'conveyor' ? 'Конвейер' : 'Труба'} построен мгновенно!`);
      return;
    }
    if (!checkCanAccelerate()) return;
    const r = logistics.deliverMaterials(l, inventory); structureUI.refreshIfOpen(getStructCtx());
    if (r.finished) { structureUI.closeStructure(); ui.addLog(`${l.kind === 'conveyor' ? 'Конвейер' : 'Труба'} построен!`); } else ui.addLog(r.delivered > 0 ? `Внесено ${r.delivered} кг железа.` : 'Нет железных слитков!', 'warn');
  },
  onRemoveLogisticsLine: (id) => {
    const r = logistics.removeLine(id, inventory, world, time.totalGameHours, player);
    if (r) ui.addLog(`${r.line.kind === 'conveyor' ? 'Конвейер' : 'Труба'} разобран (+${r.backIron} кг железа${r.returnedCargoKg > 0 ? `, груз +${r.returnedCargoKg} кг в инвентарь` : ''}).`, 'warn');
  },
  onStartTunnelMode: (fromDomeId) => { clearActionModes(); tunnelMode = { active: true, fromDomeId }; },
  onBuildTunnel: (id) => {
    const t = structures.findTunnelById(id);
    if (t && !t.built && creative.state.enabled && creative.state.instantBuild) {
      t.built = true;
      const dA = structures.findById(t.fromDomeId), dB = structures.findById(t.toDomeId);
      const ad = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
      if (dA && !dA.entrances.some(a => ad(a, t.angA) < 0.35)) dA.entrances.push(t.angA);
      if (dB && !dB.entrances.some(a => ad(a, t.angB) < 0.35)) dB.entrances.push(t.angB);
      structureUI.closeStructure();
      ui.addLog('[Творч.] Герметичный тоннель построен мгновенно!');
      return;
    }
    const r = structures.buildTunnel(id, inventory); ui.addLog(r.ok ? 'Герметичный тоннель построен!' : r.error, r.ok ? '' : 'warn'); if (r.ok) structureUI.closeStructure();
  },
  onRemoveTunnel: (id) => { if (structures.removeTunnel(id, inventory, world, time.totalGameHours, player)) ui.addLog('Тоннель разобран.', 'warn'); },
  onBuildStep: (id) => runBuildSequence(id),
  onConfirmDismantle: (id) => startGradualDismantle(id),
  onUpgradeDome: (dId, k) => startDomeUpgrade(dId, k),
  onRemoveDomeUpgrade: (dId, k, skId = null) => startDomeUpgradeRemove(dId, k, skId),
  onInstallDomeFilter: (stId) => { const st = structures.findById(stId); if (st && inventory.consumeAmount('air_filter', 1, true)) { st.filterIntegrity = 100; ui.addLog('Фильтр установлен (100%).'); structureUI.refreshIfOpen(getStructCtx()); } },
  /* DRILL_COLLECT_SLOTS_V1 */
  onCollectDrillHopper: (id) => {
    const st = structures.findById(id); if (!st) return;
    const n = structures.getMachineOutSlotCount ? structures.getMachineOutSlotCount(st.kind) : 0;
    for (let i = 0; i < n; i++) {
      const o = st.slots?.[`out_${i}`];
      if (!o || o.amount <= 0.001) continue;
      if (inventory.addItem(o.id, o.amount, o.durability ?? null, o)) delete st.slots[`out_${i}`];
    }
    if (st.hopper) {
      for (const [k, a] of Object.entries(st.hopper)) { const c = Number(a.toFixed(2)); if (c > 0.01 && !inventory.addItem(k, c)) world.addLootDrop({ x: player.x, y: player.y, kind: 'loose', entries: [{ id: k, amount: c }], createdHour: time.totalGameHours }); }
      st.hopper = {};
    }
    structures.syncMachineSlots?.(st);
    ui.addLog('Ресурсы из бункера забраны!'); structureUI.refreshIfOpen(getStructCtx());
  },
  onToggleHideInTent: (stId) => {
    const st = structures.findById(stId); if (!st) return;
    if (player.isHidingInTent && player.hidingTentId === st.id) { player.isHidingInTent = false; player.hidingTentId = null; player.hidingShelterKind = null; ui.addLog('Вы вышли из укрытия.'); }
    else { clearActionModes(); player.x = st.x; player.y = st.y; player.isHidingInTent = true; player.hidingTentId = st.id; player.hidingShelterKind = st.kind; ui.addLog(`Вы в «${STRUCTURE_DEFS[st.kind].name}». Нажмите WASD, чтобы выйти.`); }
  },
  onPackUpSleepingBag: (stId) => {
    if (player.isHidingInTent && player.hidingTentId === stId) { player.isHidingInTent = false; player.hidingTentId = null; player.hidingShelterKind = null; }
    const r = structures.pickupPortableStructure(stId, inventory); ui.addLog(r.ok ? 'Спальный мешок свёрнут.' : r.error, r.ok ? '' : 'warn');
  },
  onSleep: (stId, h) => startSleep(stId, h),
  onLongWait: (stId, h) => startLongWait(stId, h),
  onStartTimedGather: (nId, m) => startTimedGather(nId, m),
  onInstallFunnel: (stId) => {
    const st = structures.findById(stId), u = st && getBarrelUpgradeDef(st, 'filter');
    if (!u?.available) return;
    if (creative.state.enabled && creative.state.instantBuild) { structures.applyBarrelUpgrade(st, 'filter'); ui.addLog('[Творч.] Фильтрующая бочка установлена (фильтр 25 л)!'); structureUI.refreshIfOpen(getStructCtx()); return; }
    if (!inventory.hasIngredients(u.ingredients) || !checkCanAccelerate()) return;
    time.startTask({ title: `Фильтрующая бочка (${u.minutes} мин)`, kind: 'build', gameSeconds: u.minutes * 60, onComplete: () => { if (inventory.consumeIngredients(u.ingredients)) { structures.applyBarrelUpgrade(st, 'filter'); ui.addLog('Фильтрующая бочка установлена (фильтр: 25 л)!'); structureUI.refreshIfOpen(getStructCtx()); } }, onInterrupt: (r) => ui.addLog(`Установка прервана: ${r}`, 'warn') });
  },
  onRemoveBarrelFunnel: (stId) => {
    const st = structures.findById(stId), u = st && getBarrelUpgradeDef(st, 'filter');
    if (!u?.removable || !checkCanAccelerate()) return;
    time.startTask({ title: 'Снятие фильтра бочки (10 мин)', kind: 'dismantle', gameSeconds: 600, onComplete: () => { structures.removeBarrelUpgrade(st, 'filter', { inventory, world, currentGameHour: time.totalGameHours }); ui.addLog('Фильтрующая система бочки снята.', 'warn'); structureUI.refreshIfOpen(getStructCtx()); }, onInterrupt: (r) => ui.addLog(`Снятие прервано: ${r}`, 'warn') });
  },
  onReplaceBarrelFilter: (stId) => {
    const st = structures.findById(stId);
    if (!st || !st.hasBarrelFilter) return;
    if (!inventory.consumeAmount('air_filter', 1, true)) { ui.addLog('Нужен 1 Воздушный фильтр!', 'warn'); return; }
    st.barrelFilterLitersLeft = 25;
    if (st.slots?.mod?.id === 'barrel_mod_filter') st.slots.mod.filterLitersLeft = 25;
    ui.addLog('Фильтр в бочке заменён (ресурс: 25 л чистой воды).');
    structureUI.refreshIfOpen(getStructCtx());
  },
  onBarrelToFlask: (stId) => {
    const st = structures.findById(stId); if (!st || st.waterLiters <= 0.02) return;
    const fl = inventory.findFlaskSlots(true).find(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
    if (!fl) { ui.addLog('Нет свободной фляги или кастрюли.', 'warn'); return; }
    const add = fillFlaskObject(fl, st.waterType, st.waterLiters);
    if (add > 0) { st.waterLiters = Number(Math.max(0, st.waterLiters - add).toFixed(2)); if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; } ui.addLog(`Набрано ${add.toFixed(2)} л (${fl.def.name}).`); structureUI.refreshIfOpen(getStructCtx()); }
  },
  onFlaskToBarrel: (stId) => {
    const st = structures.findById(stId), fl = inventory.findFlaskSlots(true).find(f => (f.item.waterLiters || 0) > 0.02);
    if (!st || !fl) return;
    const maxL = getWaterTankMaxLiters(st);
    const p = Number(Math.min(Math.max(0, maxL - st.waterLiters), fl.item.waterLiters).toFixed(2));
    if (p <= 0.01) return;
    if (st.waterLiters <= 0.01) st.waterType = fl.item.waterType; else if (st.waterType !== fl.item.waterType) st.waterType = 'dirty';
    st.waterLiters = Number((st.waterLiters + p).toFixed(2)); fl.item.waterLiters = Number((fl.item.waterLiters - p).toFixed(2));
    if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
    structureUI.refreshIfOpen(getStructCtx());
  },
  onDrinkFromBarrel: (stId) => { const st = structures.findById(stId); if (!st || st.waterLiters <= 0.02) return; const d = drinkWaterLiters(st.waterLiters, st.waterType, true); if (d > 0) { st.waterLiters = Number(Math.max(0, st.waterLiters - d).toFixed(2)); if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; } structureUI.refreshIfOpen(getStructCtx()); } },
  onEmptyBarrel: (stId) => { const st = structures.findById(stId); if (st) { st.waterLiters = 0; st.waterType = 'none'; structureUI.refreshIfOpen(getStructCtx()); } },
  onFillFlaskFromPond: (pondId) => {
    const wq = world.findNodeById(pondId)?.node?.waterQuality || 'dirty';
    if (wq === 'lava') { ui.addLog('Нельзя набирать расплавленную лаву!', 'danger'); return; }
    const fl = inventory.findFlaskSlots(true).find(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
    if (!fl) { ui.addLog('Нет свободной фляги или кастрюли.', 'warn'); return; }
    const a = fillFlaskObject(fl, wq, fl.def.maxLiters);
    const lbl = { salty: 'солёной', toxic: 'токсичной', acid: 'кислотной', radioactive: 'радиоактивной', dirty: 'грязной' }[wq] || 'грязной';
    if (a > 0) { ui.addLog(`Набрано ${a.toFixed(2)} л ${lbl} воды (${fl.def.name}).`, 'warn'); structureUI.refreshIfOpen(getStructCtx()); }
  },
  onDrinkFromPond: (pondId) => {
    const wq = world.findNodeById(pondId)?.node?.waterQuality || 'dirty';
    if (wq === 'lava') { ui.addLog('Нельзя пить расплавленную лаву!', 'danger'); return; }
    if (wq === 'salty') { ui.addLog('Солёную морскую воду нельзя пить — опресните в Очистителе воды!', 'danger'); return; }
    drinkWaterLiters(1.5, wq === 'clean' ? 'clean' : 'dirty', true);
    structureUI.refreshIfOpen(getStructCtx());
  },
  onStartFishing: (pId, m) => startFishing(pId, m),
  onDrillIceHole: (pId) => startDrillIceHole(pId),
  onStartResearch: (stId, bpId, durMin = null) => startResearch(stId, bpId, durMin),
  onInstallComputerModule: (k) => { const r = research.installComputerModule(k, inventory); ui.addLog(r.ok ? `Модуль установлен: ${r.label}!` : r.error, r.ok ? '' : 'warn'); structureUI.refreshIfOpen(getStructCtx()); },
  onComputeAddCpu: (stId, cpuId, qty) => {
    const st = structures.findById(stId); if (!st || !CPU_SPECS[cpuId]) return;
    if (st.cpuCount > 0 && st.cpuType !== cpuId) { ui.addLog('В узел можно ставить процессоры только одного типа! Сначала снимите текущие.', 'warn'); return; }
    const take = Math.min(qty, Math.floor(inventory.getTotalAmount(cpuId, true)));
    if (take < 1 || !inventory.consumeAmount(cpuId, take, true)) { ui.addLog('Нет таких процессоров в инвентаре!', 'warn'); return; }
    st.cpuType = cpuId; st.cpuCount = (st.cpuCount || 0) + take;
    ui.addLog(`Установлено: ${CPU_SPECS[cpuId].label} ×${take} (всего ${st.cpuCount} шт).`);
    structureUI.refreshIfOpen(getStructCtx());
  },
  onComputeRemoveCpu: (stId, qty) => {
    const st = structures.findById(stId); if (!st || !st.cpuType || (st.cpuCount || 0) < 1) return;
    const rem = Math.min(qty, st.cpuCount), id = st.cpuType;
    st.cpuCount -= rem; if (st.cpuCount <= 0) { st.cpuCount = 0; st.cpuType = null; }
    if (!inventory.addItem(id, rem)) world.addLootDrop({ x: player.x, y: player.y, kind: 'loose', entries: [{ id, amount: rem }], createdHour: time.totalGameHours });
    ui.addLog(`Снято процессоров: ${rem} шт.`); structureUI.refreshIfOpen(getStructCtx());
  },
  onComputeSetCooling: (stId, mode) => { const st = structures.findById(stId); if (st) { st.coolingLevel = mode; structureUI.refreshIfOpen(getStructCtx()); } },
  /* MAIN_COMPUTE_SLOTS_V1 */
  onComputeInstallCooling: (stId, mode) => {
    const st = structures.findById(stId);
    if (st && creative.state.enabled && creative.state.instantBuild) {
      st.slots = st.slots || {};
      st.slots.cool_mod = { id: mode === 'cryo' ? 'srv_mod_cryo_cooling' : 'srv_mod_water_cooling', amount: 1 };
      structures.syncMachineSlots?.(st);
      ui.addLog(`[Творч.] Установлено охлаждение: ${mode === 'cryo' ? 'Крио' : 'Водяное'}!`);
      structureUI.refreshIfOpen(getStructCtx());
      return;
    }
    const r = structures.installCoolingUpgrade(st, mode, inventory);
    ui.addLog(r.ok ? `Установлено: ${r.name}!` : r.error, r.ok ? '' : 'warn'); structureUI.refreshIfOpen(getStructCtx());
  },
  onComputeRefillWater: (stId) => {
    const st = structures.findById(stId), fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
    if (!st || !fl) { ui.addLog('Нужна фляга или кастрюля с Чистой водой!', 'warn'); return; }
    const add = Number(Math.min(100 - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2)); if (add <= 0.01) return;
    st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + add).toFixed(2));
    fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2));
    if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
    ui.addLog(`Залито ${add} л Чистой воды в контур охлаждения.`); structureUI.refreshIfOpen(getStructCtx());
  },
  onComputeRefillCoolant: (stId) => {
    const st = structures.findById(stId); if (!st) return;
    const take = Number(Math.min(40 - (st.coolantKg || 0), inventory.getTotalAmount('coolant', true), 4.0).toFixed(2));
    if (take >= 0.1 && inventory.consumeAmount('coolant', take, true)) {
      st.slots = st.slots || {};
      if (st.slots.coolant?.id === 'coolant') st.slots.coolant.amount = Number((st.slots.coolant.amount + take).toFixed(3));
      else st.slots.coolant = { id: 'coolant', amount: take };
      structures.syncMachineSlots?.(st);
      ui.addLog(`Загружено ${take} кг Хладагента.`);
    }
    structureUI.refreshIfOpen(getStructCtx());
  },
  /* LOAD_WIRED_CAPSULE_V2 */
  onLoadCapsuleFromInv: (stId, bpId) => {
    const st = structures.findById(stId), node = research.getNode(bpId), caps = structures.getBaseResearchCapsules(st, powerGrid);
    if (!node || !caps.length) { ui.addLog('Подключите кабелем Исследовательскую капсулу!', 'warn'); return; }
    const cap = caps[0], remCost = research.getRemainingCost(bpId);
    const stock = research.getCapsuleStockMap(caps); let moved = 0;
    for (const [id, remNeed] of Object.entries(remCost)) {
      const c = CATALOG[id]; if (!c) continue;
      const disc = c.unit === 'шт' || c.unit === 'м';
      const need = Math.max(0, Number((remNeed - (stock[id] || 0)).toFixed(4)));
      const take = disc ? Math.min(Math.ceil(need), Math.floor(inventory.getTotalAmount(id, true))) : Number(Math.min(need, inventory.getTotalAmount(id, true)).toFixed(4));
      if (take <= (disc ? 0.5 : 0.0005) || !inventory.consumeAmount(id, take, true)) continue;
      let placed = false;
      for (let i = 0; i < 25; i++) { const o = cap.slots[`s_${i}`]; if (o?.id === id && inventory.isStackable(id)) { o.amount = Number((o.amount + take).toFixed(4)); placed = true; break; } }
      if (!placed) for (let i = 0; i < 25; i++) if (!cap.slots[`s_${i}`]) { cap.slots[`s_${i}`] = { id, amount: take }; placed = true; break; }
      if (!placed) inventory.addItem(id, take); else moved++;
    }
    ui.addLog(moved > 0 ? `Загружено позиций в Исследовательскую капсулу: ${moved}.` : 'Недостающих ресурсов в инвентаре нет (или капсула полна).', moved ? '' : 'warn');
    structureUI.refreshIfOpen(getStructCtx());
  },
  onProcessorCraft: (recId, speedMult = 1) => startCrafting(recId, 1, true, true, speedMult),
  onMolecularCraft: (recId) => startCrafting(recId, 1, true, 'molecular', 1),
  onLoadCrystalFuel: (stId) => { const st = structures.findById(stId); if (st && inventory.consumeAmount('energy_crystal', 1, true)) { st.crystalHoursLeft = Number(((st.crystalHoursLeft || 0) + 12).toFixed(1)); ui.addLog('+12 ч работы Кристального генератора (180 EU/с)!'); structureUI.refreshIfOpen(getStructCtx()); } },
  onLoadMagmaFuel: (stId) => { const st = structures.findById(stId); if (st && inventory.consumeAmount('magma_crystal', 1, true)) { st.magmaHoursLeft = Number(((st.magmaHoursLeft || 0) + 24).toFixed(1)); ui.addLog('+24 ч работы Магмо-кристального генератора (650 EU/с)!'); structureUI.refreshIfOpen(getStructCtx()); } },
  onSetAutoResearch: (stId, bpId) => {
    const st = structures.findById(stId); if (!st) return;
    st.activeAutoResearchId = bpId || null; st.autoPauseReason = ''; st.autoByteAcc = 0;
    const nm = bpId ? (research.getNode(bpId)?.name || bpId) : null;
    ui.addLog(nm ? `${st.kind === 'ai_core' ? 'ИИ-Ядро' : 'Автоисследование ПК'}: запущен проект «${nm}»!` : 'Фоновое исследование остановлено.');
    structureUI.refreshIfOpen(getStructCtx());
  },
  onSetCargoTarget: (padId, targetId) => {
    const st = structures.findById(padId); if (!st) return;
    st.targetPadId = targetId || null;
    ui.addLog(targetId ? 'Маршрут автономного грузового дрона настроен!' : 'Площадка переведена в режим приёмника.');
    structureUI.refreshIfOpen(getStructCtx());
  },
  onBioAction: (stId, act, arg) => {
    const st = structures.findById(stId), def = st && STRUCTURE_DEFS[st.kind]; if (!st || !def) return;
    if (act === 'select') { st.bioTargetId = arg; st.bioProgressPct = 0; st.bioFailHours = 0; st.bioReadyLoot = null; }
    /* MAIN_BIO_FEED_SLOT_V1 */
    else if (act === 'feed') { const t = Number(Math.min(def.maxFeedKg - (st.bioFeedKg || 0), inventory.getTotalAmount(def.feedItemId, true), 2.0).toFixed(2)); if (t >= 0.1 && inventory.consumeAmount(def.feedItemId, t, true)) { st.slots = st.slots || {}; if (st.slots.feed?.id === def.feedItemId) st.slots.feed.amount = Number((st.slots.feed.amount + t).toFixed(3)); else st.slots.feed = { id: def.feedItemId, amount: t }; structures.syncMachineSlots?.(st); } }
    else if (act === 'harvest' && st.bioReadyLoot) { const l = st.bioReadyLoot; st.bioReadyLoot = null; st.bioProgressPct = 0; grantYields({ [l.id]: l.amount }, st.x, st.y); }
    structureUI.refreshIfOpen(getStructCtx());
  },
  onUpgradeWeapon: (stId, slotId, modType) => {
    const st = structures.findById(stId), obj = inventory.slots[slotId], f = modType === 'acc' ? 'accMod' : 'rofMod';
    if (!st?.powered || !obj || (obj[f] || 0) >= 3 || !inventory.consumeIngredients({ circuit_board: 1, iron_ingot: 1.0 })) return;
    obj[f] = (obj[f] || 0) + 1; ui.addLog(`${CATALOG[obj.id]?.name}: мод повышен до ур. ${obj[f]}!`); structureUI.refreshIfOpen(getStructCtx());
  },
  onInstallImplant: (stId, key) => {
    const st = structures.findById(stId), id = `implant_${key}`;
    if (!st?.powered || (player.implants[key] || 0) >= 3 || inventory.getTotalAmount(id, true) < 1 || !checkCanAccelerate()) return;
    time.startTask({ title: 'Операция в Автодоке (30 мин)', kind: 'generic', gameSeconds: 1800, onComplete: () => { if (inventory.consumeAmount(id, 1, true)) { player.implants[key] = (player.implants[key] || 0) + 1; ui.addLog(`Биоимплант вживлён (ур. ${player.implants[key]})!`); structureUI.refreshIfOpen(getStructCtx()); } }, onInterrupt: (r) => ui.addLog(`Операция прервана: ${r}`, 'danger') });
  },
  onPourDeconWater: (stId) => {
    const st = structures.findById(stId), fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
    if (!st || !fl) return;
    const t = Number(Math.min(50 - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2)); if (t <= 0.01) return;
    st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + t).toFixed(2)); fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - t).toFixed(2));
    if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
    structureUI.refreshIfOpen(getStructCtx());
  },
  onDeconItems: (stId) => { const r = structures.decontaminateInventory(structures.findById(stId), inventory); ui.addLog(r.ok ? `Отмыто пачек: ${r.cleaned}!` : r.error, r.ok ? '' : 'warn'); structureUI.refreshIfOpen(getStructCtx()); },
  onDeconPlayer: (stId) => {
    const st = structures.findById(stId); if (!st?.powered || (st.waterLiters || 0) < 1.5 || !checkCanAccelerate()) return;
    time.startTask({ title: 'Дезактивация (15 мин)', kind: 'generic', gameSeconds: 900, onComplete: () => { st.waterLiters = Number(Math.max(0, st.waterLiters - 1.5).toFixed(2)); player.radiation = Math.max(0, player.radiation - 35); ui.addLog('Радиация снижена.'); structureUI.refreshIfOpen(getStructCtx()); }, onInterrupt: (r) => ui.addLog(`Дезактивация прервана: ${r}`, 'warn') });
  },
  onWashDeconRoom: (stId) => {
    const st = structures.findById(stId), needL = CONFIG.ENERGY?.DECON_ROOM_WATER_L || 4.0;
    if (!st?.powered || st.waterType !== 'clean' || (st.waterLiters || 0) < needL || !checkCanAccelerate()) return;
    time.startTask({
      title: 'Полная дезактивация (10 мин)', kind: 'generic', gameSeconds: 600,
      onComplete: () => {
        st.waterLiters = Number(Math.max(0, (st.waterLiters || 0) - needL).toFixed(2));
        if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; }
        player.radiation = 0;
        let washed = 0;
        for (const obj of Object.values(inventory.slots)) {
          if (!obj) continue;
          if (obj.radLevel) { delete obj.radLevel; washed++; }
          if (obj.capsuleSlots) for (const sub of Object.values(obj.capsuleSlots)) if (sub?.radLevel) { delete sub.radLevel; washed++; }
        }
        ui.addLog(`Дезактивация завершена: радиация игрока 0, отмыто позиций — ${washed}!`);
        structureUI.refreshIfOpen(getStructCtx());
      },
      onInterrupt: (r) => ui.addLog(`Дезактивация прервана: ${r}`, 'warn'),
    });
  },
  /* MAIN_NUC_POD_SLOTS_V1 */
  onNuclearAction: (stId, act) => {
    const st = structures.findById(stId); if (!st) return;
    st.slots = st.slots || {};
    if (act === 'load_ore') {
      const t = Number(Math.min(100 - (st.uraniumOreKg || 0), inventory.getTotalAmount('uranium_ore', true), 10).toFixed(2));
      if (t >= 0.1 && inventory.consumeAmount('uranium_ore', t, true)) {
        if (st.slots.ore_0?.id === 'uranium_ore') st.slots.ore_0.amount = Number((st.slots.ore_0.amount + t).toFixed(3));
        else st.slots.ore_0 = { id: 'uranium_ore', amount: t };
        structures.syncMachineSlots?.(st);
        ui.addLog(`Загружено ${t} кг Урановой руды.`);
      }
    } else if (act === 'load_fuel') {
      const t = Number(Math.min(30 - (st.enrichedUraniumKg || 0), inventory.getTotalAmount('enriched_uranium', true), 5).toFixed(2));
      if (t >= 0.1 && inventory.consumeAmount('enriched_uranium', t, true)) {
        if (st.slots.fuel_0?.id === 'enriched_uranium') st.slots.fuel_0.amount = Number((st.slots.fuel_0.amount + t).toFixed(3));
        else st.slots.fuel_0 = { id: 'enriched_uranium', amount: t };
        structures.syncMachineSlots?.(st);
        ui.addLog(`Загружено ${t} кг Активного урана.`);
      }
    } else if (act === 'load_water' || act === 'load_decon_water') {
      const maxL = act === 'load_decon_water' ? 80 : 150;
      const fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
      if (!fl) { ui.addLog('Нужна фляга/кастрюля с Чистой водой!', 'warn'); return; }
      const add = Number(Math.min(maxL - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2));
      if (add <= 0.01) return;
      st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + add).toFixed(2));
      fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2));
      if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
      ui.addLog(`Залито ${add} л Чистой воды.`);
    }
    structureUI.refreshIfOpen(getStructCtx());
  },
  /* MAIN_POD_COOLANT_SLOT_V1 */
  onRefuelPodCoolant: (stId) => { const st = structures.findById(stId); if (!st) return; const t = Number(Math.min(10 - (st.coolantKg || 0), inventory.getTotalAmount('coolant', true), 2.0).toFixed(2)); if (t >= 0.1 && inventory.consumeAmount('coolant', t, true)) { st.slots = st.slots || {}; if (st.slots.coolant?.id === 'coolant') st.slots.coolant.amount = Number((st.slots.coolant.amount + t).toFixed(3)); else st.slots.coolant = { id: 'coolant', amount: t }; structures.syncMachineSlots?.(st); structureUI.refreshIfOpen(getStructCtx()); } },
  onRefillO2StationWater: (stId) => {
    const st = structures.findById(stId), fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
    if (!st || !fl) { ui.addLog('Нужна фляга/кастрюля с чистой водой!', 'warn'); return; }
    const add = Number(Math.min(40 - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2)); if (add <= 0.01) return;
    st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + add).toFixed(2));
    fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2)); if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
    ui.addLog(`Залито ${add} л чистой воды в Кислородную станцию.`); structureUI.refreshIfOpen(getStructCtx());
  },
  onRefillOxygenTank: (stId) => {
    const st = structures.findById(stId); if (!st?.powered) { ui.addLog('Нужно 18 EU/с!', 'warn'); return; }
    const tanks = inventory.findAllOxygenTanks().filter(t => (t.item.o2Pct ?? 0) < 99.5);
    if (!tanks.length) { ui.addLog('Нет баллонов, требующих заправки.', 'warn'); return; }
    let cnt = 0;
    for (const tk of tanks) {
      if ((st.waterLiters || 0) < 0.5) { ui.addLog('Не хватает чистой воды (0.5 л на баллон)!', 'warn'); break; }
      st.waterLiters = Number(Math.max(0, st.waterLiters - 0.5).toFixed(2));
      tk.item.o2Pct = 100; cnt++;
    }
    if (cnt > 0) ui.addLog(`Заправлено баллонов O₂: ${cnt} шт.`);
    structureUI.refreshIfOpen(getStructCtx());
  },
  /* MAIN_CRYO_OIL_SLOTS_V1 */
  onLoadCryoCoolant: (stId) => { const st = structures.findById(stId); if (!st) return; const t = Number(Math.min(15 - (st.coolantKg || 0), inventory.getTotalAmount('coolant', true), 2.0).toFixed(2)); if (t >= 0.1 && inventory.consumeAmount('coolant', t, true)) { st.slots = st.slots || {}; if (st.slots.coolant?.id === 'coolant') st.slots.coolant.amount = Number((st.slots.coolant.amount + t).toFixed(3)); else st.slots.coolant = { id: 'coolant', amount: t }; structures.syncMachineSlots?.(st); ui.addLog(`Загружено ${t} кг Хладагента в Криокапсулу.`); } structureUI.refreshIfOpen(getStructCtx()); },
  onLoadCryoBio: (stId) => { const st = structures.findById(stId); if (!st) return; const t = Math.min(12 - Math.floor(st.bioExoticStock || 0), Math.floor(inventory.getTotalAmount('bio_exotic', true)), 1); if (t >= 1 && inventory.consumeAmount('bio_exotic', t, true)) { st.slots = st.slots || {}; if (st.slots.bio?.id === 'bio_exotic') st.slots.bio.amount = Math.round(st.slots.bio.amount + t); else st.slots.bio = { id: 'bio_exotic', amount: t }; structures.syncMachineSlots?.(st); ui.addLog('Загружен экзотический биоматериал (+30 сут криостазиса).'); } structureUI.refreshIfOpen(getStructCtx()); },
  onStartCryoStasis: (stId, days) => {
    const st = structures.findById(stId); if (!st?.built || !checkCanAccelerate()) return;
    if (!st.powered || (st.coolantKg || 0) <= 0.01 || (st.bioExoticStock || 0) <= 0.01) { ui.addLog('Для криостазиса нужны питание EU, Хладагент и Экзотический биоматериал!', 'danger'); return; }
    clearActionModes(); player.x = st.x; player.y = st.y; player.vx = 0; player.vy = 0;
    player.isInCryoPod = true; player.cryoPodId = st.id; st.cryoActive = true; st.cryoStopReason = '';
    time.startTask({ title: `Криостазис (${days} сут)`, kind: 'sleep', gameSeconds: days * 86400, onComplete: () => { player.isInCryoPod = false; player.cryoPodId = null; st.cryoActive = false; ui.addLog(`Криостазис завершён (прошло ${days} сут).`); }, onInterrupt: (r) => { player.isInCryoPod = false; player.cryoPodId = null; st.cryoActive = false; ui.addLog(`Криостазис прерван: ${r}`, 'warn'); } });
  },
  onDomeModuleAction: (domeId, modId, act, val) => {
    const dome = structures.findById(domeId), mod = dome?.wallModules?.find(m => m.id === modId);
    if (!dome || !mod) return;
    if (act === 'toggle') { if (mod.kind === 'air_conditioner') mod.enabled = mod.enabled === false; else mod.lit = !mod.lit && (mod.fuelKg || 0) > 0.01; }
    else if (act === 'mode') mod.mode = val;
    else if (act === 'temp') mod.targetTemp = Number(val);
    else if (act === 'add_coolant') { const t = Number(Math.min(10 - (mod.coolantKg || 0), inventory.getTotalAmount('coolant', true), 1.0).toFixed(2)); if (t >= 0.1 && inventory.consumeAmount('coolant', t, true)) { mod.coolantKg = Number(((mod.coolantKg || 0) + t).toFixed(2)); ui.addLog(`Заправлено ${t} кг Хладагента в Кондиционер.`); } }
    else if (act === 'add_fuel') {
      const fList = mod.kind === 'heat_generator' ? ['biofuel', 'fuel', 'coal', 'wood', 'wood_chips'] : ['coal', 'fuel', 'wood', 'wood_chips'];
      const fId = fList.find(id => inventory.getTotalAmount(id, true) >= 0.1);
      if (!fId) { ui.addLog('Нет подходящего топлива в инвентаре!', 'warn'); return; }
      if ((mod.fuelKg || 0) > 0.01 && mod.fuelType && mod.fuelType !== fId) { ui.addLog(`Внутри уже загружено «${CATALOG[mod.fuelType]?.name}».`, 'warn'); return; }
      const maxF = mod.kind === 'heat_generator' ? 25 : 15;
      const t = Number(Math.min(maxF - (mod.fuelKg || 0), inventory.getTotalAmount(fId, true), 2.0).toFixed(2));
      if (t >= 0.1 && inventory.consumeAmount(fId, t, true)) { mod.fuelType = fId; mod.fuelKg = Number(((mod.fuelKg || 0) + t).toFixed(2)); ui.addLog(`Загружено ${t} кг ${CATALOG[fId]?.name}.`); }
    } else if (act === 'remove') {
      structureUI.closeStructure(); startDomeUpgradeRemove(domeId, mod.kind, mod.id); return;
    }
    structureUI.refreshIfOpen(getStructCtx());
  },
  onIndustryAction: (stId, act) => {
    const st = structures.findById(stId); if (!st) return;
    if (act === 'pour_raw_water') {
      const fl = inventory.findFlaskSlots(true).find(f => (f.item.waterLiters || 0) > 0.05); if (!fl) return;
      if (fl.item.waterType === 'radioactive') { ui.addLog('Радиоактивную воду чистит только Станция дезактивации!', 'danger'); return; }
      const add = Number(Math.min(100 - (st.inputWaterLiters || 0), fl.item.waterLiters).toFixed(2)); if (add <= 0.01) return;
      st.inputWaterType = fl.item.waterType; st.inputWaterLiters = Number(((st.inputWaterLiters || 0) + add).toFixed(2));
      fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2)); if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
    /* MAIN_TAKE_OIL_SLOT_V1 */
    } else if (act === 'take_oil' && (st.oilLiters || 0) >= 0.1) { const a = Number(st.oilLiters.toFixed(2)); if (st.slots?.out_0?.id === 'crude_oil') delete st.slots.out_0; if (st.slots?.out_1?.id === 'crude_oil') delete st.slots.out_1; structures.syncMachineSlots?.(st); grantYields({ crude_oil: a }, st.x, st.y); }
    else if (act === 'load_oil') { const t = Number(Math.min(100 - (st.oilLiters || 0), inventory.getTotalAmount('crude_oil', true), 10).toFixed(2)); if (t >= 0.1 && inventory.consumeAmount('crude_oil', t, true)) st.oilLiters = Number(((st.oilLiters || 0) + t).toFixed(2)); }
    else if (act === 'load_clean_water') {
      const fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05); if (!fl) { ui.addLog('Нужна Чистая вода!', 'warn'); return; }
      const add = Number(Math.min(100 - (st.waterLiters || 0), fl.item.waterLiters).toFixed(2)); if (add <= 0.01) return;
      st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + add).toFixed(2));
      fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2)); if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
    } else if (act === 'take_fuel' && (st.fuelLiters || 0) >= 0.1) { const a = Number(st.fuelLiters.toFixed(2)); st.fuelLiters = 0; grantYields({ fuel: a }, st.x, st.y); }
    structureUI.refreshIfOpen(getStructCtx());
  },
  onMountVehicle: (stId) => { const r = vehicles.mount(structures.findById(stId), player); ui.addLog(r.ok ? `Вы за управлением «${r.st.name}»! WASD — движение, E — выйти.` : r.error, r.ok ? '' : 'warn'); },
  onVehicleAction: (stId, act, arg) => {
    const st = structures.findById(stId); if (!st) return;
    let r = null;
    if (act === 'refuel') { r = vehicles.refuel(st, inventory); ui.addLog(r.ok ? `Заправлено ${r.added} кг Топлива.` : r.error, r.ok ? '' : 'warn'); }
    else if (act === 'repair') { r = vehicles.repair(st, inventory); ui.addLog(r.ok ? `Ремонт (${r.used}): износ ${r.wearPct}%.` : r.error, r.ok ? '' : 'warn'); }
    else if (act === 'add_mod') { r = vehicles.installDroneModule(st, arg, inventory); ui.addLog(r.ok ? `Установлен модуль «${r.moduleName}»!` : r.error, r.ok ? '' : 'warn'); }
    else if (act === 'rem_mod') { r = vehicles.removeDroneModule(st, arg, inventory); ui.addLog(r.ok ? 'Модуль снят.' : r.error, r.ok ? '' : 'warn'); }
    structureUI.refreshIfOpen(getStructCtx());
  },
  /* ROCKET_MOVE_TO_BEACON_V1 */
  onLaunchRocket: (padId, bcId) => {
    const pad = structures.findById(padId), bc = structures.findById(bcId);
    if (!pad || !bc || !checkCanAccelerate()) return;
    structures.syncMachineSlots?.(pad);
    const fp = vehicles.getRocketFlightPlan(pad, bc, player);
    if (!fp.canLaunch) { ui.addLog(fp.blocked[0], 'danger'); return; }
    vehicles.mountedId = null;
    player.vx = 0; player.vy = 0;
    pad.vx = 0; pad.vy = 0; pad.speedMps = 0;
    time.startTask({
      title: `Перелёт на Ракете → ${bc.biomeName} (${fp.distKm} км)`,
      kind: 'rocket',
      gameSeconds: 900,
      onComplete: () => {
        const curFuel = pad.slots?.fuel?.id === 'fuel' ? pad.slots.fuel.amount : (pad.fuelKg || 0);
        const leftFuel = Math.max(0, Number((curFuel - fp.fuelCost).toFixed(3)));
        pad.slots = pad.slots || {};
        if (leftFuel <= 0.0005) delete pad.slots.fuel;
        else pad.slots.fuel = { id: 'fuel', amount: leftFuel };
        pad.fuelKg = leftFuel;
        pad.wearPct = Math.min(100, Number(((pad.wearPct || 0) + fp.wearCost).toFixed(1)));
        const land = vehicles.computeRocketLandingPos(bc, pad, world, structures);
        pad.x = land.x; pad.y = land.y;
        pad.biomeName = world.getBiomeAtWorldPos(land.x, land.y).name || bc.biomeName;
        pad.vx = 0; pad.vy = 0; pad.speedMps = 0;
        player.x = Number((pad.x).toFixed(2));
        player.y = Number((pad.y + (pad.radius || 1.5) + 0.55).toFixed(2));
        player.vx = 0; player.vy = 0;
        renderer.camX = null; renderer.camY = null;
        world.revealFogAround(player.x, player.y, CONFIG.FOG_REVEAL_RADIUS_M || 22, true);
        ui.addLog(`Ракета села у маяка «${bc.biomeName}» (-${fp.fuelCost} л, +${fp.wearCost}% износа).`);
      },
      onInterrupt: (r) => ui.addLog(`Запуск отменён: ${r}`, 'warn'),
    });
  },
  onTriggerVictory: (mode) => {
    const biomes = new Set(); for (const ch of world.chunks.values()) biomes.add(ch.biomeId);
    const built = structures.structures.filter(s => s.built);
    structureUI.showVictoryModal(mode, {
      year: time.year, days: time.day, subseason: time.getSeason().name,
      biomesDiscovered: biomes.size, biomesTotal: REGISTRY.list('biomes').length, chunksExplored: world.chunks.size,
      researchDone: research.unlocked.size, researchTotal: REGISTRY.list('research').length,
      structuresBuilt: built.length, domesBuilt: built.filter(s => s.kind === 'dome').length,
      craftedCount: gameStats.craftedCount, killsCount: gameStats.killsCount, deathsCount: gameStats.deathsCount,
    }, () => { gameStats.sandboxMode = true; ui.addLog('Режим песочницы активен!'); });
  },
  onCreativeUnlockResearch: (bpId) => {
    if (!creative.state.enabled) return;
    research.unlock(bpId);
    ui.addLog(`[Творч.] Открыто исследование: «${research.getNode(bpId)?.name || bpId}»!`);
    structureUI.refreshIfOpen(getStructCtx());
    if (ui.isModalOpen) ui.renderInventoryModal(player, research, currentLightLevel);
    if (structureUI.isBuildOpen) structureUI.renderBuildMenu(research, inventory);
  },
  onOpenWorkbenchInventory: () => { ui.openInventoryWithMode({ workbench: true }); ui.renderInventoryModal(player, research, currentLightLevel); },
  onDomeDoorAction: (domeId, doorIdx, act) => {
    const dome = structures.findById(domeId); if (!dome) return;
    const doors = syncDomeDoors(dome), d = doors[doorIdx]; if (!d) return;
    if (act === 'toggle_inner') d.manualOpen = !d.manualOpen;
    else if (act === 'toggle_outer') d.airlockManualOuterOpen = !d.airlockManualOuterOpen;
    else if (act === 'toggle_auto') d.auto = !d.auto;
    else if (act === 'toggle_ac') d.airlockAcOn = d.airlockAcOn === false;
    else if (act === 'refill_filter' && inventory.consumeAmount('air_filter', 1, true)) { d.airlockFilterIntegrity = 100; ui.addLog('Фильтр шлюза заменён (100%).'); }
    else if (act === 'refill_washer') {
      const fl = inventory.findFlaskSlots(true).find(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
      if (fl) {
        const add = Number(Math.min(30 - (d.airlockWashWaterL || 0), fl.item.waterLiters).toFixed(2));
        if (add > 0.01) { d.airlockWashWaterL = Number(((d.airlockWashWaterL || 0) + add).toFixed(2)); fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - add).toFixed(2)); if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; } }
      } else ui.addLog('Нужна Чистая вода!', 'warn');
    } else if (act.startsWith('install_')) {
      const key = act.slice(8), u = AIRLOCK_UPGRADES[key]; if (!u) return;
      if (creative.state.enabled && creative.state.instantBuild) { structures.applyAirlockUpgrade(dome, doorIdx, key); ui.addLog(`[Творч.] Установлено: ${u.name}!`); }
      else if (inventory.hasIngredients(u.ingredients) && checkCanAccelerate()) {
        time.startTask({ title: `Шлюз: ${u.name}`, kind: 'dome_upgrade', gameSeconds: u.minutes * 60, onComplete: () => { if (inventory.consumeIngredients(u.ingredients)) { structures.applyAirlockUpgrade(dome, doorIdx, key); ui.addLog(`Установлено: ${u.name}!`); structureUI.refreshIfOpen(getStructCtx()); } }, onInterrupt: (r) => ui.addLog(`Прервано: ${r}`, 'warn') });
      }
    }
    structureUI.refreshIfOpen(getStructCtx());
  },
  onOpenChestInventory: (chestSt) => { ui.openInventoryWithMode({ chest: chestSt }); ui.renderInventoryModal(player, research, currentLightLevel); },
  onOpenStationInventory: (stationSt) => { ui.openInventoryWithMode({ station: stationSt }); ui.renderInventoryModal(player, research, currentLightLevel); },
  onOpenConveyorInventory: (line) => { ui.openInventoryWithMode({ conveyor: line }); ui.renderInventoryModal(player, research, currentLightLevel); },
});

debuffs = createDebuffAlertController(app);
area = createAreaController(app);
combat = createCombatController(app);
session = createSessionController(app);
creative = createCreativeController(app);
window.addEventListener('beforeunload', () => {
  if (gameSessionActive && saveManager.activeSaveId) saveManager.saveCurrentGame(getAllSystems());
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && gameSessionActive && saveManager.activeSaveId) saveManager.saveCurrentGame(getAllSystems());
});
window.addEventListener('blur', () => clearInput());

function checkCanAccelerate() {
  if (debuffs.isPaused && !ui.isDebuffAlertOpen) debuffs.clear();
  if (time.activeTask) { ui.addLog('Уже выполняется другое действие (нажмите Esc для отмены).', 'warn'); return false; }
  if (entities.hasActiveThreat(player, structures)) { ui.addLog('Нельзя ускорять время: за вами гонится враг!', 'danger'); return false; }
  if (player.burningTimer > 0) { ui.addLog('Сначала сойдите с огня!', 'danger'); return false; }
  return true;
}

function handleQuickEquipToggle(slotId) {
  const obj = inventory.slots[slotId];
  if (!obj) return;
  const def = CATALOG[obj.id];
  if (!def) return;

  const confirmRemoveProtected = (hazards, onConfirm, extraText = '') => {
    const hazTxt = hazards.join(', ');
    structureUI.openActionModal('Снять защитную одежду?', (body) => {
      body.innerHTML = `
        <div class="dark-warn-banner" style="line-height:1.45">Вы действительно хотите снять одежду, которая в данный момент вас защищает от <b>«${hazTxt}»</b>?${extraText}</div>
        <div class="item-modal-actions">
          <button type="button" class="btn-cancel" id="qeq-yes">Снять</button>
          <button type="button" class="btn-confirm" id="qeq-no">Отмена</button>
        </div>`;
      document.getElementById('qeq-no').onclick = () => structureUI.closeActionModal();
      document.getElementById('qeq-yes').onclick = () => {
        structureUI.closeActionModal();
        onConfirm();
        ui.renderInventoryModal(player, research, currentLightLevel);
      };
    });
  };

  // 1. Ctrl+ПКМ по одежде или датчику, надетым на игроке -> снять в инвентарь
  if (EQUIP_SLOT_IDS.includes(slotId) || slotId.startsWith('sensor-') || slotId.startsWith('mod-')) {
    const freeSlot = inventory.findFreeInventorySlot(obj.id);
    if (!freeSlot) { ui.addLog('Нет свободной ячейки в инвентаре, чтобы снять предмет!', 'warn'); return; }
    const doUnequip = () => {
      inventory.slots[freeSlot] = inventory.slots[slotId];
      delete inventory.slots[slotId];
      ui.addLog(`Снято: ${def.name}.`);
      ui.renderInventoryModal(player, research, currentLightLevel);
    };
    if (EQUIP_SLOT_IDS.includes(slotId)) {
      const hazards = player.getProtectedHazardsIfRemoved(slotId, null);
      if (hazards.length > 0) { confirmRemoveProtected(hazards, doUnequip); return; }
    }
    doUnequip();
    return;
  }

  // 2. Ctrl+ПКМ по одежде в инвентаре (сетка/пояс) -> снять старую и надеть выбранную
  if (slotId.startsWith('grid-') || slotId.startsWith('belt-')) {
    if (EQUIP_SLOT_IDS.includes(def.type)) {
      const targetEquip = def.type;
      const curEquipped = inventory.slots[targetEquip] || null;
      const doEquipSwap = () => {
        inventory.slots[targetEquip] = obj;
        if (curEquipped) inventory.slots[slotId] = curEquipped;
        else delete inventory.slots[slotId];
        ui.addLog(curEquipped ? `Надето: ${def.name} (снято: ${CATALOG[curEquipped.id]?.name || curEquipped.id}).` : `Надето: ${def.name}.`);
        ui.renderInventoryModal(player, research, currentLightLevel);
      };
      if (curEquipped) {
        const hazards = player.getProtectedHazardsIfRemoved(targetEquip, obj);
        if (hazards.length > 0) {
          confirmRemoveProtected(hazards, doEquipSwap, `<br><span class="subtext">Вместо неё будет надето: ${def.name}</span>`);
          return;
        }
      }
      doEquipSwap();
      return;
    }
    if (def.type === 'sensor') {
      for (let i = 1; i <= inventory.getSensorSlotCount(); i++) {
        const sid = `sensor-${i}`;
        if (!inventory.slots[sid]) {
          inventory.slots[sid] = obj;
          delete inventory.slots[slotId];
          ui.addLog(`Установлен датчик: ${def.name}.`);
          ui.renderInventoryModal(player, research, currentLightLevel);
          return;
        }
      }
      ui.addLog('Все слоты датчиков заняты!', 'warn');
    }
  }
}



function startTimedGather(nodeId, totalMinutes) {
  if (!checkCanAccelerate() || totalMinutes < 5) return;
  const node = world.findNodeById(nodeId)?.node; if (!node) return;
  const cat = node.gatherCategory || 'stone', baseRate = (CONFIG.GATHER?.BASE_KG_PER_HOUR?.[cat] || 10) * player.getImplantBonuses().gatherMult;
  const tickMin = CONFIG.GATHER?.TICK_MINUTES || 5, initTool = inventory.findBestToolFor(cat);
  if ((initTool ? initTool.eff : (node.requiresTool ? 0 : 0.4)) <= 0) { ui.addLog('Нет подходящего инструмента!', 'warn'); return; }
  let ticksDone = 0, totalMinedKg = 0; const maxTicks = Math.floor(totalMinutes / tickMin);
  const runTick = () => {
    if (!world.findNodeById(nodeId)) return 'depleted';
    const curTool = inventory.findBestToolFor(cat), eff = curTool ? curTool.eff : (node.requiresTool ? 0 : 0.4);
    if (eff <= 0) return 'no_tool';
    const res = world.extractFromNode(node, Number(((baseRate * eff) * (tickMin / 60)).toFixed(2)));
    totalMinedKg += res.totalTakenKg;
    if (curTool && (ticksDone % 2 === 1) && inventory.damageSlotTool(curTool.slotId, 1)) ui.addLog(`${curTool.def.name} сломался!`, 'danger');
    if (res.totalTakenKg > 0) grantYields(res.takenMap, node.x, node.y, true, node.radLevel ? { radLevel: node.radLevel } : null);
    if ((node.radLevel || 0) > 0 || node.primaryResource === 'uranium_ore' || (res.takenMap?.uranium_ore || 0) > 0) {
      const dustGain = node.primaryResource === 'uranium_ore' ? 0.45 : 0.12;
      for (const sid of ['head', 'respirator', 'outerwear', 'armor', 'backpack']) {
        const eq = inventory.slots[sid];
        if (eq) eq.radLevel = Number(Math.min(6.0, (eq.radLevel || 0) + dustGain).toFixed(2));
      }
      if (curTool?.item) curTool.item.radLevel = Number(Math.min(6.0, (curTool.item.radLevel || 0) + dustGain).toFixed(2));
    }
    return res.depleted ? 'depleted' : 'ok';
  };
  time.startTask({
    title: `Добыча: ${node.name}`, kind: 'gather', gameSeconds: totalMinutes * 60,
    onProgress: (pct) => { const st = Math.min(maxTicks, Math.floor((pct * totalMinutes) / tickMin)); while (ticksDone < st) { ticksDone++; const r = runTick(); if (r !== 'ok') { time.cancelTask(r === 'no_tool' ? 'инструмент сломался!' : null); if (r === 'depleted' && totalMinedKg > 0) ui.addLog(`Добыто ${totalMinedKg.toFixed(1)} кг (${node.name} исчерпан).`); return; } } },
    onComplete: () => { while (ticksDone < maxTicks) { ticksDone++; if (runTick() !== 'ok') break; } if (totalMinedKg > 0) ui.addLog(`Добыто ${totalMinedKg.toFixed(1)} кг (${node.name}).`); },
    onInterrupt: (r) => ui.addLog(`Добыча прервана: ${r}`, 'danger'),
  });
}

function startFishing(pondId, totalMinutes) {
  if (!checkCanAccelerate() || totalMinutes < 15) return;
  const initRod = inventory.findBestFishingRod(); if (!initRod) { ui.addLog('Нужна удочка!', 'warn'); return; }
  const rollGap = (avg) => Math.max(8, -Math.log(Math.max(0.08, Math.random())) * avg);
  let nextBite = rollGap(initRod.def.catchAvgMin), fishCount = 0, totalKg = 0;
  time.startTask({
    title: `Рыбалка (${formatDurationMin(totalMinutes)})`, kind: 'fishing', gameSeconds: totalMinutes * 60,
    onProgress: (pct) => {
      const el = pct * totalMinutes;
      while (el >= nextBite) {
        const rod = inventory.findBestFishingRod(); if (!rod) { time.cancelTask('удочка сломалась!'); return; }
        const kg = Number((rod.def.fishMinKg + Math.random() * (rod.def.fishMaxKg - rod.def.fishMinKg)).toFixed(2));
        fishCount++; totalKg = Number((totalKg + kg).toFixed(2));
        if (!inventory.addItem('raw_fish', kg)) world.addLootDrop({ x: player.x, y: player.y, kind: 'loose', entries: [{ id: 'raw_fish', amount: kg }], createdHour: time.totalGameHours });
        renderer.spawnFloatText(player.x, player.y - 0.8, `+${kg} кг Рыба!`, '#7dd3fc');
        ui.addLog(`Поймана рыба: ${kg.toFixed(2)} кг!`);
        if (inventory.damageSlotTool(rod.slotId, 1)) ui.addLog(`${rod.def.name} сломалась!`, 'danger');
        nextBite += rollGap(rod.def.catchAvgMin);
      }
    },
    onComplete: () => ui.addLog(fishCount > 0 ? `Улов: ${fishCount} шт (${totalKg.toFixed(2)} кг).` : 'Не клевало.', fishCount ? '' : 'warn'),
    onInterrupt: (r) => ui.addLog(`Рыбалка прервана: ${r}`, 'danger'),
  });
}

function startDrillIceHole(pondId) {
  if (!checkCanAccelerate()) return;
  const pond = world.findNodeById(pondId)?.node; if (!pond || pond.kind !== 'pond') return;
  const st = world.getPondIceState(pond); if (st === 'open') return;
  const needIron = st === 'thick', tool = structureUI.findIceTool(inventory, needIron);
  if (!tool) { ui.addLog(needIron ? 'Для толстого льда нужна железная кирка или топор!' : 'Нужен инструмент!', 'warn'); return; }
  time.startTask({
    title: `Пробивание лунки (${needIron ? 25 : 10} мин)`, kind: 'gather', gameSeconds: (needIron ? 25 : 10) * 60,
    onComplete: () => {
      const pos = world.computeIceHolePosition(pond, player.x, player.y);
      world.addIceHole(pond, pos.x, pos.y, time.totalGameHours);
      if (inventory.damageSlotTool(tool.slotId, needIron ? 2 : 1)) ui.addLog(`${tool.def.name} сломался!`, 'danger');
      renderer.spawnFloatText(pos.x, pos.y - 0.6, 'Лунка пробита!', '#7dd3fc');
      structureUI.refreshIfOpen(getStructCtx());
    },
    onInterrupt: (r) => ui.addLog(`Прервано: ${r}`, 'danger'),
  });
}

function startSleep(stId, hours) {
  if (!checkCanAccelerate()) return;
  const st = stId ? structures.findById(stId) : null;
  if (st && STRUCTURE_DEFS[st.kind]?.isShelter) { player.x = st.x; player.y = st.y; player.hidingShelterKind = st.kind; player.isSleepingInTent = true; }
  else player.isSleepingOnGround = true;
  time.startTask({ title: `Сон (${formatDurationMin(hours * 60)})`, kind: 'sleep', gameSeconds: hours * 3600, onComplete: () => { player.isSleepingInTent = false; player.isSleepingOnGround = false; ui.addLog(`Вы проспали ${formatDurationMin(hours * 60)}.`); }, onInterrupt: (r) => { player.isSleepingInTent = false; player.isSleepingOnGround = false; ui.addLog(`Сон прерван: ${r}`, 'danger'); } });
}

function startLongWait(stId, hours) {
  if (!checkCanAccelerate()) return;
  const st = stId ? structures.findById(stId) : null;
  if (st && STRUCTURE_DEFS[st.kind]?.isShelter) { player.x = st.x; player.y = st.y; player.hidingShelterKind = st.kind; player.isSleepingInTent = true; }
  player.longWaitBaseRootId = st ? st.id : null;
  player.isLongWaiting = true;
  time.startTask({
    title: `Ожидание (${(hours / 24).toFixed(1)} сут)`,
    kind: 'sleep',
    gameSeconds: hours * 3600,
    onComplete: () => { player.isLongWaiting = false; player.longWaitBaseRootId = null; player.isSleepingInTent = false; ui.addLog('Длительное ожидание завершено.'); },
    onInterrupt: (r) => { player.isLongWaiting = false; player.longWaitBaseRootId = null; player.isSleepingInTent = false; ui.addLog(`Ожидание прервано: ${r}`, 'danger'); },
  });
}

function openFastTravelModal(marker) {
  if (!marker || time.activeTask) return;
  const plan = planFastTravel({ player, world, entities, time, marker });
  if (plan.waypoints.length >= 2) ui.setMapPreviewRoute(plan.waypoints);
  structureUI.openActionModal(`Переход: ${marker.title}`, (body) => {
    body.innerHTML = `
      <div class="subtext" style="text-align:center">Дистанция (в обход угроз): <b>${plan.distanceM} м</b> • Время: <b>${formatDurationMin(plan.travelGameHours * 60)}</b><br>Биомы: <b>${plan.crossedBiomes.join(' → ')}</b> (${plan.minTemp}°C…${plan.maxTemp}°C)</div>
      <div class="craft-modal-reqs">
        <div class="req-line ${plan.availKcal >= plan.kcalCost ? 'req-ok' : 'req-miss'}"><span>Калории:</span><span>-${plan.kcalCost} ккал (доступно: ${plan.availKcal})</span></div>
        <div class="req-line ${plan.availMl >= plan.mlCost ? 'req-ok' : 'req-miss'}"><span>Вода:</span><span>-${plan.mlCost} мл (доступно: ${plan.availMl})</span></div>
        <div class="req-line ${plan.availWake >= plan.wakeCost ? 'req-ok' : 'req-miss'}"><span>Бодрость:</span><span>-${plan.wakeCost}% (сейчас: ${plan.availWake}%)</span></div>
        ${plan.euCost > 0 ? `<div class="req-line"><span>Энергия электроники:</span><span>-${plan.euCost} EU</span></div>` : ''}
        ${plan.coolantCostPct > 0 ? `<div class="req-line"><span>Хладагент:</span><span>-${plan.coolantCostPct}%</span></div>` : ''}
        ${plan.filterCostPct > 0 ? `<div class="req-line"><span>Фильтр дыхания:</span><span>-${plan.filterCostPct}%</span></div>` : ''}
      </div>
      ${plan.warnings.length ? `<div class="subtext" style="color:#facc15">${plan.warnings.join('<br>')}</div>` : ''}
      ${plan.blockReasons.length ? `<div class="dark-warn-banner">${plan.blockReasons.join('<br>')}</div>` : ''}
      <div class="item-modal-actions"><button class="btn-confirm" id="trv-go-btn" ${plan.canTravel ? '' : 'disabled'}>Отправиться</button><button class="btn-cancel" id="trv-cancel-btn">Отмена</button></div>`;
    document.getElementById('trv-cancel-btn').onclick = () => { ui.setMapPreviewRoute(null); structureUI.closeActionModal(); };
    document.getElementById('trv-go-btn').onclick = () => { structureUI.closeActionModal(); ui.toggleMap(false); startFastTravel(plan); };
  });
}

function startFastTravel(plan) {
  if (!plan?.canTravel || !checkCanAccelerate()) return;
  player.isHidingInTent = false; player.hidingTentId = null; player.hidingShelterKind = null;
  time.startTask({
    title: `Переход: ${plan.marker.title} (${plan.distanceM} м)`, kind: 'travel', gameSeconds: plan.travelGameHours * 3600,
    onProgress: (pct) => { const pt = samplePointOnPath(plan.waypoints, pct); player.x = pt.x; player.y = pt.y; player.facingRad = pt.angleRad; if (player.hunger < CONFIG.PLAYER.MAX_HUNGER * 0.45 || player.thirst < CONFIG.PLAYER.MAX_THIRST * 0.45) inventory.autoConsumeForWait(player); },
    onComplete: () => { player.x = plan.marker.x; player.y = plan.marker.y; ui.addLog(`Вы прибыли к метке «${plan.marker.title}».`); },
    onInterrupt: (r) => ui.addLog(`Переход прерван: ${r}`, 'danger'),
  });
}

/* CREATIVE_CABLE_DOME_V1 */
function runCableBuild(id) {
  const c = powerGrid.findCableById(id); if (!c || c.built) return;
  if (creative.state.enabled && creative.state.instantBuild) {
    c.deliveredM = c.lengthM; c.built = true;
    structureUI.closeStructure();
    ui.addLog(`[Творч.] Кабель проложен бесплатно (${c.lengthM} м)!`);
    return;
  }
  if (!checkCanAccelerate()) return;
  const take = Math.min(Math.floor(inventory.getTotalAmount('cable', true)), c.lengthM - c.deliveredM);
  if (take <= 0) { ui.addLog('Нет медного кабеля!', 'warn'); return; }
  time.startTask({ title: `Прокладка кабеля (${take} м)`, kind: 'cable', gameSeconds: Math.max(2, take * 2) * 60, onComplete: () => { const r = powerGrid.deliverCableMeters(c, inventory); structureUI.refreshIfOpen(getStructCtx()); if (r.finished) { structureUI.closeStructure(); ui.addLog('Кабель подключён!'); } }, onInterrupt: (r) => ui.addLog(`Прокладка прервана: ${r}`, 'warn') });
}

function startDomeUpgrade(domeId, key) {
  const dome = structures.findById(domeId), u = dome?.built && getDomeUpgradeDef(dome, key);
  if (!u?.available) return;
  if (creative.state.enabled && creative.state.instantBuild) {
    structures.applyDomeUpgrade(dome, key);
    ui.addLog(`[Творч.] Установлено бесплатно: ${u.name}!`);
    structureUI.refreshIfOpen(getStructCtx());
    return;
  }
  if (!inventory.hasIngredients(u.ingredients) || !checkCanAccelerate()) return;
  time.startTask({ title: `Купол: ${u.name}`, kind: 'dome_upgrade', gameSeconds: u.minutes * 60, onComplete: () => { if (inventory.consumeIngredients(u.ingredients)) { structures.applyDomeUpgrade(dome, key); ui.addLog(`Установлено: ${u.name}!`); structureUI.refreshIfOpen(getStructCtx()); } }, onInterrupt: (r) => ui.addLog(`Монтаж прерван: ${r}`, 'warn') });
}

function startDomeUpgradeRemove(domeId, key, skId = null) {
  const dome = structures.findById(domeId), u = dome?.built && getDomeUpgradeDef(dome, key);
  if (!u?.removable || !checkCanAccelerate()) return;
  time.startTask({ title: `Снятие: ${u.name}`, kind: 'dome_upgrade', gameSeconds: Math.max(3, Math.round(u.minutes * 0.5)) * 60, onComplete: () => { structures.removeDomeUpgrade(dome, key, { socketId: skId, inventory, world, currentGameHour: time.totalGameHours, powerGrid }); ui.addLog(`Модуль «${u.name}» снят.`, 'warn'); structureUI.refreshIfOpen(getStructCtx()); }, onInterrupt: (r) => ui.addLog(`Снятие прервано: ${r}`, 'warn') });
}

function startGradualDismantle(stId) {
  const st = structures.findById(stId); if (!st || !checkCanAccelerate()) return;
  const name = STRUCTURE_DEFS[st.kind]?.name || st.name, plan = structures.getOrCreateDismantlePlan(st), sp = plan.progress;
  time.startTask({
    title: `Разборка: ${name}`, kind: 'dismantle', gameSeconds: Math.max(30, Math.round(plan.totalSeconds * (1 - sp))),
    onProgress: (p) => { const g = structures.stepGradualDismantle(st, sp + (1 - sp) * p, inventory, world, time.totalGameHours); if (g.length) renderer.spawnFloatText(st.x, st.y - 0.7, g.map(x => `+${x.amount} ${CATALOG[x.id].name}`).join(', '), '#95d5b2'); },
    onComplete: () => { logistics.removeLinesForStructure(stId, inventory, world, time.totalGameHours, player); structures.finishDismantle(stId, inventory, world, time.totalGameHours, powerGrid); world.syncTentMarkers(structures); ui.addLog(`«${name}» разобрано.`); },
    onInterrupt: (r) => ui.addLog(`Разборка прервана: ${r}`, 'warn'),
  });
}

function runBuildSequence(stId) {
  const st = structures.findById(stId);
  if (!st || st.built) return;
  if (creative.state.enabled && creative.state.instantBuild) { creative.finishStructInstant(st); structureUI.closeStructure(); ui.addLog(`[Творч.] Построено: ${STRUCTURE_DEFS[st.kind]?.name || st.name}!`); return; }
  if (!checkCanAccelerate()) return;
  const plan = structures.getNextChunkPlan(st, inventory);
  if (!plan) { ui.addLog('Нет ресурсов для внесения в проекцию.', 'warn'); return; }

  const def = STRUCTURE_DEFS[st.kind];
  const matDef = CATALOG[plan.id];
  const amtTxt = (matDef?.unit === 'шт' || matDef?.unit === 'м')
    ? `${plan.take} ${matDef.unit}`
    : `${Number(plan.take.toFixed(2))} ${matDef?.unit || 'кг'}`;
  const minTxt = plan.gameMinutes >= 1
    ? `${Number(plan.gameMinutes.toFixed(1))} мин`
    : `${Math.round(plan.gameSeconds)} сек`;

  time.startTask({
    title: `Стройка: ${def.name} (${matDef?.name || plan.id} ${amtTxt} • ${minTxt})`,
    kind: 'build',
    gameSeconds: plan.gameSeconds,
    onComplete: () => {
      const r = structures.deliverNextChunk(st, inventory, plan.stepIndex, plan.take);
      structureUI.refreshIfOpen(getStructCtx());
      if (r.finished) {
        world.syncTentMarkers(structures);
        structureUI.closeStructure();
        ui.addLog(`Построено: ${def.name}!`);
      } else if (structures.getNextChunkPlan(st, inventory)) {
        runBuildSequence(stId);
      } else {
        ui.addLog(`Внесено: ${matDef?.name || plan.id} (${amtTxt}). Принесите оставшиеся ресурсы.`);
      }
    },
    onInterrupt: (r) => ui.addLog(`Стройка прервана: ${r}`, 'danger'),
  });
}

/* START_RESEARCH_DURATION_V2 */
function startResearch(stId, bpId, durationMin = null) {
  if (currentLightLevel < CONFIG.DARKNESS_THRESHOLD) { ui.addLog('Слишком темно для исследований!', 'danger'); return; }
  const st = structures.findById(stId), node = research.getNode(bpId);
  if (!st || !node || !checkCanAccelerate()) return;

  const isMonitor = st.kind === 'research_computer';
  const totalB = research.getTotalBytes(node);
  const freeRes = Boolean(research.creativeFreeResearch);

  // ===== РУЧНЫЕ СТОЛЫ (Исследовательский стол / Продвинутый стол, 1 Бит/сек) =====
  if (!isMonitor) {
    const prog = research.getProgress(bpId);
    if (!prog.paid) {
      if (!freeRes) {
        if (!inventory.hasIngredients(node.cost)) { ui.addLog('Недостаточно ресурсов для исследования!', 'warn'); return; }
        if (!inventory.consumeIngredients(node.cost)) return;
      }
      research.setDoneBytes(bpId, prog.doneBytes, true);
      structureUI.refreshIfOpen(getStructCtx());
      ui.renderInventoryModal(player, research, currentLightLevel);
    }
    const startB = research.getProgress(bpId).doneBytes;
    const remSec = Math.max(10, research.getRemainingSeconds(bpId, 1));
    const chosenSec = durationMin ? Math.max(10, Math.min(remSec, Math.round(durationMin * 60))) : remSec;
    const finishesThisRun = chosenSec >= remSec - 1;

    time.startTask({
      title: `Исследование (1 Бит/сек): ${node.name}`,
      kind: 'research',
      gameSeconds: chosenSec,
      onProgress: (pct) => {
        const gainedB = (pct * chosenSec) / 60;
        research.setDoneBytes(bpId, Math.min(totalB, startB + gainedB), true);
        if (currentLightLevel < CONFIG.DARKNESS_THRESHOLD) time.cancelTask('стало слишком темно (<25% света)!');
      },
      onComplete: () => {
        const nextB = Math.min(totalB, startB + chosenSec / 60);
        if (finishesThisRun || nextB >= totalB - 0.05) {
          research.unlock(node.id);
          ui.addLog(`Изучена технология: «${node.name}» (${formatBytes(totalB)})!`);
        } else {
          research.setDoneBytes(bpId, nextB, true);
          ui.addLog(`Сессия исследования завершена: «${node.name}» (${research.getProgressPct(bpId)}%).`);
        }
        structureUI.refreshIfOpen(getStructCtx());
        ui.renderInventoryModal(player, research, currentLightLevel);
      },
      onInterrupt: (r) => {
        ui.addLog(`Исследование «${node.name}» приостановлено (${research.getProgressPct(bpId)}%): ${r}`, 'warn');
        structureUI.refreshIfOpen(getStructCtx());
      },
    });
    return;
  }

  // ===== ИССЛЕДОВАТЕЛЬСКИЙ МОНИТОР + СЕРВЕРНЫЕ СТОЙКИ + КАПСУЛА ПО ПРОВОДАМ =====
  const initCluster = powerGrid.getComputeClusterFor(st, structures, world, time);
  const capsules = initCluster.capsules || [];
  const hasUnpaid = Object.keys(research.getRemainingCost(bpId)).length > 0;
  if (!freeRes && hasUnpaid && !capsules.length) {
    ui.addLog('Подключите кабелем Исследовательскую капсулу к сети Монитора/Сервера!', 'danger');
    return;
  }
  const minHz = node.minHz || 1;
  if (!st.powered || initCluster.effectiveHz <= 0) {
    ui.addLog('Нет питания EU или к Монитору не подключена Серверная стойка с процессорами!', 'danger');
    return;
  }
  if (initCluster.effectiveHz < minHz) {
    ui.addLog(`Недостаточная скорость кластера: ${formatHz(initCluster.effectiveHz)} (нужно ≥ ${formatHz(minHz)})!`, 'warn');
    return;
  }

  const remSec = Math.max(10, research.getRemainingSeconds(bpId, initCluster.effectiveHz));
  const chosenSec = durationMin ? Math.max(10, Math.min(remSec, Math.round(durationMin * 60))) : remSec;
  let lastElapsedSec = 0;

  const advanceDeltaSec = (deltaSec) => {
    if (deltaSec <= 0.001 || research.isUnlocked(bpId)) return true;
    const clNow = powerGrid.getComputeClusterFor(st, structures, world, time);
    if (!st.powered || clNow.effectiveHz <= 0) { time.cancelTask('пропало питание EU или перегрев серверов!'); return false; }
    if (clNow.effectiveHz < minHz) { time.cancelTask(`скорость данных упала ниже ${formatHz(minHz)} (троттлинг/питание)!`); return false; }
    const wantB = clNow.effectiveHz * (deltaSec / 60);
    const res = research.advanceComputerResearchStep(bpId, wantB, clNow.capsules || []);
    if (res.finished) {
      time.cancelTask();
      ui.addLog(`Изучена технология: «${node.name}» (${formatBytes(totalB)})!`);
      structureUI.refreshIfOpen(getStructCtx());
      ui.renderInventoryModal(player, research, currentLightLevel);
      return false;
    }
    if (res.paused) {
      const mName = res.missingId === '__no_capsule__' ? 'Исследовательская капсула' : (CATALOG[res.missingId]?.name || res.missingId || 'ресурс');
      time.cancelTask(`автопауза — в капсуле закончился «${mName}»! Прогресс сохранён.`);
      return false;
    }
    return true;
  };

  time.startTask({
    title: `Монитор (${formatHz(initCluster.effectiveHz)}): ${node.name}`,
    kind: 'research',
    gameSeconds: chosenSec,
    onProgress: (pct) => {
      if (currentLightLevel < CONFIG.DARKNESS_THRESHOLD) { time.cancelTask('стало слишком темно (<25% света)!'); return; }
      const curSec = pct * chosenSec;
      const dSec = curSec - lastElapsedSec;
      if (dSec >= 15) {
        lastElapsedSec = curSec;
        advanceDeltaSec(dSec);
      }
    },
    onComplete: () => {
      const tailSec = Math.max(0, chosenSec - lastElapsedSec);
      if (!research.isUnlocked(bpId)) {
        advanceDeltaSec(tailSec > 0 ? tailSec + 1 : 1);
      }
      if (!research.isUnlocked(bpId)) {
        const pNow = research.getProgress(bpId);
        ui.addLog(`Монитор: сессия завершена — «${node.name}» (${formatBytes(pNow.doneBytes)} / ${formatBytes(totalB)}, ${research.getProgressPct(bpId)}%).`);
      }
      structureUI.refreshIfOpen(getStructCtx());
      ui.renderInventoryModal(player, research, currentLightLevel);
    },
    onInterrupt: (r) => {
      const pNow = research.getProgress(bpId);
      ui.addLog(`Монитор: «${node.name}» на паузе (${formatBytes(pNow.doneBytes)} / ${formatBytes(totalB)}): ${r}`, 'warn');
      structureUI.refreshIfOpen(getStructCtx());
    },
  });
}

function startCrafting(recipeId, count = 1, workbenchMode = false, includeProcessor = false, speedMult = 1) {
  if (count < 1) return;
  const rec = REGISTRY.get('recipes', recipeId) || REGISTRY.list('recipes').find(r => r.output === recipeId);
  if (!rec) { ui.addLog(`Рецепт не найден (${recipeId}).`, 'danger'); return; }
  if (creative.state.enabled && creative.state.instantCraft) {
    const out = CATALOG[rec.output];
    gameStats.craftedCount += count;
    let autoEq = false;
    for (let i = 0; i < count; i++) {
      const added = inventory.addItem(rec.output, rec.amount, null, { autoEquip: true });
      if (added === 'equipped') autoEq = true;
      else if (!added) world.addLootDrop({ x: player.x, y: player.y, kind: 'loose', entries: [{ id: rec.output, amount: rec.amount }], createdHour: time.totalGameHours });
    }
    ui.addLog(`[Творч.] ${autoEq ? 'Создано и надето' : 'Создано'}: ${out?.name || rec.output}${count > 1 ? ` ×${count}` : ''}!`);
    ui.renderInventoryModal(player, research, currentLightLevel);
    return;
  }
  const hDef = player.isHidingInTent && player.hidingShelterKind ? STRUCTURE_DEFS[player.hidingShelterKind] : null;
  if (hDef && hDef.allowsCraftInside === false) { ui.addLog(`Внутри «${hDef.name}» нельзя крафтить!`, 'warn'); return; }
  if (!checkCanAccelerate()) return;

  const isProc = rec.station === 'molecular' ? 'molecular' : (includeProcessor || rec.station === 'processor');
  const useWorkbenchSpeed = Boolean(workbenchMode || isProc);
  const plan = planCraft(rec, count, inventory, research, useWorkbenchSpeed, isProc);
  if (!plan.ok || !plan.steps.length) {
    ui.addLog('Недостаточно ресурсов для крафта!', 'warn');
    return;
  }

  const totalSteps = plan.steps.length;
  const runStep = (idx) => {
    if (idx >= totalSteps) return;
    const step = plan.steps[idx];
    const stepRec = step.recipe;
    const stepCount = step.count;
    const scaled = {};
    for (const [k, v] of Object.entries(stepRec.ingredients)) scaled[k] = Number((v * stepCount).toFixed(4));
    if (!inventory.hasIngredients(scaled)) {
      ui.addLog('Крафт прерван: не хватает ингредиентов для следующего этапа.', 'warn');
      return;
    }

    const isDark = currentLightLevel < CONFIG.DARKNESS_THRESHOLD;
    const craftMult = player.getCraftSpeedMult ? player.getCraftSpeedMult() : 1.0;
    const shockTag = player.hasRespawnShock?.() ? ' [Шок -15%]' : '';
    const out = CATALOG[stepRec.output];
    const prefix = totalSteps > 1 ? `[${idx + 1}/${totalSteps}] ` : '';
    const unitMin = (useWorkbenchSpeed && typeof stepRec.workbenchMinutes === 'number')
      ? stepRec.workbenchMinutes
      : stepRec.gameMinutes;

    time.startTask({
      title: `Крафт ${prefix}${out.name}${stepCount > 1 ? ` ×${stepCount}` : ''}${isDark ? ' [Темно ×2]' : ''}${shockTag}`,
      kind: 'craft',
      gameSeconds: Math.max(15, Math.round((unitMin * 60 * stepCount * (isDark ? 2 : 1)) / Math.max(0.2, craftMult * Math.max(1, speedMult)))),
      onComplete: () => {
        if (!inventory.consumeIngredients(scaled)) {
          ui.addLog('Крафт прерван: не хватает материалов.', 'warn');
          return;
        }
        gameStats.craftedCount += stepCount;
        let autoEquippedAny = false;
        const isFinalOut = idx === totalSteps - 1;
        for (let i = 0; i < stepCount; i++) {
          const added = inventory.addItem(stepRec.output, stepRec.amount, null, isFinalOut ? { autoEquip: true } : null);
          if (added === 'equipped') autoEquippedAny = true;
          else if (!added) {
            world.addLootDrop({ x: player.x, y: player.y, kind: 'loose', entries: [{ id: stepRec.output, amount: stepRec.amount }], createdHour: time.totalGameHours });
          }
        }
        ui.addLog(autoEquippedAny ? `Создано и надето: ${out.name}!` : `Создано: ${out.name}${stepCount > 1 ? ` ×${stepCount}` : ''}!`);
        ui.renderInventoryModal(player, research, currentLightLevel);
        if (idx + 1 < totalSteps) {
          if (entities.hasActiveThreat(player, structures) || player.burningTimer > 0) {
            ui.addLog('Очередь крафта остановлена из-за опасности!', 'danger');
            return;
          }
          runStep(idx + 1);
        }
      },
      onInterrupt: (r) => ui.addLog(`Крафт прерван: ${r}`, 'danger'),
    });
  };

  runStep(0);
}

function extractSlimeFromCorpse(corpse) {
  if (!corpse || !checkCanAccelerate()) return;
  if (Math.hypot(corpse.x - player.x, corpse.y - player.y) > CONFIG.PLAYER.GATHER_RANGE_M) { renderer.spawnFloatText(corpse.x, corpse.y - 0.5, 'Подойдите ближе', '#ffd166'); return; }
  const tool = inventory.findBestToolFor('butcher');
  const hasCap = Object.values(inventory.slots).some(o => o && CATALOG[o.id]?.isSlimeContainer);
  if (!tool) { ui.addLog('Нужен Каменный скребок или Железный нож!', 'warn'); return; }
  if (!hasCap) { ui.addLog('Нужна Капсула для жидкостей!', 'warn'); return; }
  if (!inventory.creativeNoOverload && inventory.getFreeLiquidBioCapacityKg() < 0.05) { ui.addLog('Капсулы для жидкостей заполнены! Возьмите ещё одну.', 'warn'); return; }
  time.startTask({ title: `Сбор Слизи (${corpse.monsterName})`, kind: 'gather', gameSeconds: 300, onComplete: () => { if (!entities.findCorpseById(corpse.id)) return; if (inventory.damageSlotTool(tool.slotId, 1)) ui.addLog(`${tool.def.name} сломался!`, 'danger'); grantYields({ slime: corpse.slimeKg }, corpse.x, corpse.y); entities.removeCorpse(corpse.id); }, onInterrupt: (r) => ui.addLog(`Сбор прерван: ${r}`, 'warn') });
}

function interactWithNode(node, isRightClick) {
  if (time.activeTask) return;
  if (node.kind === 'oil_pool') { if (!isRightClick) ui.addLog('Нефтяная лужа: установите Нефтенасос (Т4).'); return; }
  if (node.kind === 'magma_rift') { if (!isRightClick) ui.addLog('Магматический разлом: жар до +320°C, обходите стороной!', 'warn'); return; }
  if (node.kind === 'pond') {
    if (isRightClick) return;
    if (Math.hypot(node.x - player.x, node.y - player.y) > node.radius + 2.6) { renderer.spawnFloatText(node.x, node.y - 0.8, 'Подойдите к берегу', '#7dd3fc'); return; }
    structureUI.openPond(node, getStructCtx()); return;
  }
  if (Math.hypot(node.x - player.x, node.y - player.y) > CONFIG.PLAYER.GATHER_RANGE_M) { renderer.spawnFloatText(node.x, node.y - 0.5, 'Слишком далеко', '#ffd166'); return; }

  // Мгновенный подбор предметов с земли (палки, камни, кактусы) доступен даже во время боя!
  if (node.kind !== 'bush' && !node.isTimedGather && !node.requiresTool && (!node.baseMinutes || node.baseMinutes <= 0)) {
    if (!isRightClick) {
      grantYields(node.yields, node.x, node.y, false, node.radLevel ? { radLevel: node.radLevel } : null);
      world.removeNode(node.id);
    }
    return;
  }

  if (!checkCanAccelerate()) return;

  if (node.kind === 'bush') {
    if (!isRightClick) {
      if (node.isPlanted && node.stage === 'sprout') { ui.addLog(`${node.name}: рост ${Math.round((node.growthHours / node.growTargetHours) * 100)}% (${node.lastGrowthStatus || ''}).`); return; }
      if (node.harvested) { ui.addLog('Уже собрано. ПКМ — срубить.'); return; }
      const knife = inventory.findBestToolFor('harvest'), fast = Boolean(knife && knife.eff >= 1.0);
      time.startTask({
        title: `Сбор: ${node.name}`, kind: 'gather', gameSeconds: (fast ? 2.5 : node.harvestBaseMinutes) * 60,
        onComplete: () => {
          node.harvested = true;
          if (fast && inventory.damageSlotTool(knife.slotId, 1)) ui.addLog(`${knife.def.name} сломался!`, 'danger');
          if (node.isCrop) { grantYields(node.harvestYields, node.x, node.y); world.removeNode(node.id); return; }
          if (node.isPlanted) node.fruitTimerHours = 0;
          grantYields(node.harvestYields, node.x, node.y);
        },
        onInterrupt: (r) => ui.addLog(`Сбор прерван: ${r}`, 'warn'),
      });
      return;
    }
    const chopTool = inventory.findBestToolFor('bush') || inventory.findBestToolFor('wood');
    time.startTask({
      title: 'Рубка растения', kind: 'gather', gameSeconds: (node.isPlanted && node.stage === 'sprout' ? 3 : node.chopBaseMinutes) * 60,
      onComplete: () => {
        if (chopTool && inventory.damageSlotTool(chopTool.slotId, 1)) ui.addLog(`${chopTool.def.name} сломался!`, 'danger');
        const tot = (node.isPlanted && node.stage === 'sprout') ? { [node.sproutItemId || 'bush_sprout']: 1 } : { ...node.chopYields };
        if (!node.harvested && (!node.isPlanted || node.stage === 'adult')) for (const [k, v] of Object.entries(node.harvestYields)) tot[k] = Number(((tot[k] || 0) + v).toFixed(2));
        grantYields(tot, node.x, node.y); world.removeNode(node.id);
      },
      onInterrupt: (r) => ui.addLog(`Рубка прервана: ${r}`, 'warn'),
    });
    return;
  }

  if (node.kind === 'grass' && !isRightClick) {
    time.startTask({
      title: 'Сбор травы', kind: 'gather', gameSeconds: (node.baseMinutes || 5) * 60,
      onComplete: () => {
        if (!world.findNodeById(node.id)) return;
        grantYields(node.yields, node.x, node.y, false, node.radLevel ? { radLevel: node.radLevel } : null);
        world.removeNode(node.id);
      },
      onInterrupt: (r) => ui.addLog(`Сбор травы прерван: ${r}`, 'warn'),
    });
    return;
  }

  if (node.isTimedGather && !isRightClick) structureUI.openGatherModal(node, getStructCtx());
}

function grantYields(yields, x, y, silentOverflow = false, extraMeta = null) {
  const summary = []; let droppedSome = false;
  for (const [id, qty] of Object.entries(yields)) {
    if (qty <= 0 || !CATALOG[id]) continue;
    const def = CATALOG[id];
    if (!inventory.addItem(id, qty, null, extraMeta)) { droppedSome = true; world.addOrMergeNearbyLooseItem(player.x, player.y, { id, amount: qty, ...(extraMeta || {}) }, time.totalGameHours, inventory.isStackable(id)); }
    summary.push(`+${qty} ${def.unit} ${def.name}`);
  }
  if (summary.length) renderer.spawnFloatText(x, y - 0.6, summary.slice(0, 2).join(', '), '#95d5b2');
  if (droppedSome && !silentOverflow) ui.addLog('Часть ресурсов упала рядом (вкладка «Поблизости»).', 'warn');
  if (ui.isModalOpen) ui.renderInventoryModal(player, research, currentLightLevel);
}

function pickupLootDrop(drop) {
  if (Math.hypot(drop.x - player.x, drop.y - player.y) > CONFIG.PLAYER.GATHER_RANGE_M) { renderer.spawnFloatText(drop.x, drop.y - 0.5, 'Подойдите ближе', '#ffd166'); return; }
  const left = []; let needCapMsg = '';
  for (const e of drop.entries || []) {
    const def = CATALOG[e.id];
    if (def?.requiresContainer && !inventory.creativeNoOverload) {
      const fit = inventory.getMaxAmountForWeight(e.id, e.amount, inventory.getLiquidBioCapacityKg(), inventory.getStoredLiquidBioWeightKg());
      if (fit <= 0.0005) { needCapMsg = inventory.canHoldAdditionalLiquidBio(e.id, e.amount).error; left.push(e); continue; }
      if (inventory.addItem(e.id, fit, e.durability ?? null, e)) {
        const rem = Number((e.amount - fit).toFixed(4));
        if (rem > 0.0005) { needCapMsg = inventory.canHoldAdditionalLiquidBio(e.id, rem).error; left.push({ ...e, amount: rem }); }
      } else left.push(e);
      continue;
    }
    if (!inventory.addItem(e.id, e.amount, e.durability ?? null, e)) left.push(e);
  }
  if (!left.length) { world.removeLootDrop(drop.id); ui.addLog('Вещи подобраны.'); }
  else { drop.entries = left; ui.addLog(needCapMsg || 'Не хватило слотов под часть вещей.', 'warn'); }
  if (ui.isModalOpen) ui.renderInventoryModal(player, research, currentLightLevel);
}



const isAnyModalOpen = () => {
  const vic = document.getElementById('modal-victory');
  return session.menuUI.isOpen || ui.isModalOpen || ui.isCraftModalOpen || ui.isItemModalOpen || ui.isMapOpen || ui.isDebuffAlertOpen || (typeof ui.isDebuffInfoOpen === 'boolean' && ui.isDebuffInfoOpen) || structureUI.isAnyOpen || creative.ui.isOpen || Boolean(vic && !vic.classList.contains('hidden'));
};

window.addEventListener('keydown', (e) => {
  const isEsc = e.code === 'Escape' || e.key === 'Escape';
  const activeEl = document.activeElement;
  const inTextField = activeEl && (
    activeEl.tagName === 'TEXTAREA' ||
    activeEl.tagName === 'SELECT' ||
    (activeEl.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes((activeEl.type || '').toLowerCase()))
  );
  if (isEsc) {
    e.preventDefault();
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT')) {
      activeEl.blur();
    }
  } else if (inTextField) {
    return;
  }

  if (session.menuUI.isOpen) {
    if (isEsc && e.target?.id !== 'mm-new-name-input') {
      if (session.menuUI.isDialogOpen) session.menuUI.closeDialog();
      else if (gameSessionActive) session.menuUI.close();
    }
    return;
  }
  if (!gameSessionActive) return;

  if (ui.isDebuffAlertOpen) {
    if (e.code === 'Escape') debuffs.handlePause();
    return;
  }

  if (e.code === 'KeyW') input.up = true;
  if (e.code === 'KeyS') input.down = true;
  if (e.code === 'KeyA') input.left = true;
  if (e.code === 'KeyD') input.right = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.sprint = true;

  if (e.code === 'KeyE' && vehicles.isMounted() && !isAnyModalOpen()) { const s = vehicles.dismount(player, structures); if (s) ui.addLog(`Вы вышли из «${s.name}».`); }
  if (e.code === 'KeyR' && placingKind && STRUCTURE_DEFS[placingKind]?.rotatable && !isAnyModalOpen()) {
    const step = STRUCTURE_DEFS[placingKind].rotateStepDeg || 45;
    placingOptions = { ...placingOptions, rotationDeg: ((placingOptions.rotationDeg || 0) + step) % 360 };
  }
  if (e.code === 'KeyI' || e.code === 'Tab') { e.preventDefault(); clearActionModes(); structureUI.closeActionModal(); structureUI.closeStructure(); structureUI.toggleBuildMenu(false); ui.toggleInventory(); }
  if (e.code === 'KeyB') { if (player.isHidingInTent) { ui.addLog('Выйдите из укрытия (WASD).', 'warn'); return; } clearActionModes(); ui.toggleInventory(false); ui.toggleMap(false); structureUI.toggleBuildMenu(); }
  if (e.code === 'KeyM') { clearActionModes(); structureUI.closeActionModal(); structureUI.closeStructure(); structureUI.toggleBuildMenu(false); ui.toggleMap(); }
  if (e.code === 'KeyZ' && !isAnyModalOpen()) openGroundOrShelterSleep();
  if (e.code === 'KeyX' && !isAnyModalOpen()) area.toggleSelectMode();
  if (e.code === 'KeyO' && !isAnyModalOpen() && !time.activeTask) {
    const rootD = structures.getDomeContaining(player.x, player.y) || structures.findBaseRootNear(player.x, player.y, 20);
    if (rootD) structureUI.openBaseOverview(rootD, getStructCtx());
    else ui.addLog('Подойдите к куполу или базе для просмотра сметы.', 'warn');
  }
  if (e.code === 'F9') { e.preventDefault(); clearActionModes(); creative.ui.toggle(); return; }
  if (e.code === 'KeyT') {
    if (structureUI.isResearchPreviewOpen) structureUI.closeStructure();
    else if (!isAnyModalOpen() && !time.activeTask) { clearActionModes(); structureUI.openResearchTreePreview(getStructCtx()); }
  }
  if (e.code === 'KeyF' && !isAnyModalOpen()) {
    const r = inventory.toggleQuickLight();
    if (r.none) ui.addLog('Нет налобного или обычного фонаря.', 'warn');
    else if (r.empty) ui.addLog(`${r.name} разряжен (0% EU)! Зарядите в АКБ/генераторе.`, 'warn');
    else ui.addLog(`${r.name} ${r.active ? 'включён' : 'выключен'}.`);
  }
  if (isEsc) {
    const vicEl = document.getElementById('modal-victory');
    if (time.activeTask) { if (!player.isForcedSleeping) { player.isSleepingInTent = false; player.isSleepingOnGround = false; player.isLongWaiting = false; player.longWaitBaseRootId = null; time.cancelTask('Отменено Esc.'); } }
    else if (placingKind || plantingSprout || cableMode.active || logisticsMode.active || tunnelMode.active || dismantleMode || areaSelectMode.active || areaSelectMode.rect) clearActionModes();
    else if (structureUI.pendingDismantleId) structureUI.closeDismantleConfirm();
    else if (structureUI.isActionModalOpen) structureUI.closeActionModal();
    else if (ui.isCraftModalOpen) ui.closeCraftModal();
    else if (ui.isItemModalOpen) ui.closeItemModal();
    else if (ui.isDebuffInfoOpen) ui.closeDebuffInfo();
    else if (creative.ui.isOpen) creative.ui.toggle(false);
    else if (ui.isMapOpen) ui.toggleMap(false);
    else if (structureUI.isAnyOpen) { structureUI.closeStructure(); structureUI.toggleBuildMenu(false); }
    else if (ui.isModalOpen) ui.toggleInventory(false);
    else if (pinnedMobRef) { pinnedMobRef = null; ui.hideInspectTooltip(); }
    else if (vicEl && !vicEl.classList.contains('hidden')) vicEl.classList.add('hidden');
    else session.openMainMenu();
  }
  if (e.code.startsWith('Digit')) { const n = parseInt(e.code.replace('Digit', ''), 10); if (n >= 1 && n <= inventory.getBeltSlotCount()) player.activeHotbarIndex = player.activeHotbarIndex === (n - 1) ? -1 : (n - 1); }
  if (e.code === 'KeyG' && !isAnyModalOpen()) { const e2 = inventory.extractSackContents(); if (e2) { world.addLootDrop({ x: player.x, y: player.y, kind: 'sack', entries: e2, createdHour: time.totalGameHours }); ui.addLog('Рюкзак сброшен!', 'warn'); } }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyW') input.up = false; if (e.code === 'KeyS') input.down = false;
  if (e.code === 'KeyA') input.left = false; if (e.code === 'KeyD') input.right = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.sprint = false;
});

const viewport = document.getElementById('viewport');
viewport.addEventListener('contextmenu', (e) => e.preventDefault());
viewport.addEventListener('wheel', (e) => {
  if (!gameSessionActive || isAnyModalOpen()) return;
  if (placingKind === 'dome' || placingKind === 'composite_dome') { e.preventDefault(); placingOptions = { ...placingOptions, radius: clampDomeRadius((placingOptions.radius ?? 4) + (e.deltaY < 0 ? 0.2 : -0.2)) }; }
  else if (placingKind && STRUCTURE_DEFS[placingKind]?.rotatable) { e.preventDefault(); const st = STRUCTURE_DEFS[placingKind].rotateStepDeg || 45; placingOptions = { ...placingOptions, rotationDeg: ((placingOptions.rotationDeg || 0) + (e.deltaY < 0 ? st : -st) + 360) % 360 }; }
}, { passive: false });

function getEntityVisibilityAt(wx, wy) {
  const sky = time.getSkyLightLevel();
  const localFx = structures.getEnvironmentEffectsAt(wx, wy, getAmbientAtPlayer(), time.windAngleRad);
  let localLight = Math.max(sky, localFx.lightBonus || 0);

  const dx = wx - player.x, dy = wy - player.y, dPl = Math.hypot(dx, dy);
  if (dPl <= 2.2) localLight = Math.max(localLight, 0.35);
  const rig = renderer.getPlayerLightRig(player);
  const angTo = Math.atan2(dy, dx);
  const angDiff = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
  if (rig.hasHeadlamp && dPl <= rig.headlampRangeM && angDiff(angTo, player.facingRad) <= rig.headlampConeRad * 0.56) {
    localLight = Math.max(localLight, CONFIG.LIGHT?.HEADLAMP_MAX_LIGHT || 0.60);
  } else if (rig.hasFlashlight && dPl <= (CONFIG.LIGHT?.FLASHLIGHT_RADIUS_M || 8.5) && angDiff(angTo, player.facingRad) <= 0.62) {
    localLight = Math.max(localLight, CONFIG.LIGHT?.FLASHLIGHT_MAX_LIGHT || 0.55);
  } else if (vehicles.isMounted() && dPl <= 11.5 && angDiff(angTo, player.facingRad) <= 0.68) {
    localLight = Math.max(localLight, 0.55);
  }

  const lavaT = world.getLavaThermalAt(wx, wy);
  if (lavaT.inLava || lavaT.onRift || (lavaT.temp !== null && lavaT.temp >= 200)) localLight = Math.max(localLight, 0.72);

  const vw = viewport.clientWidth || window.innerWidth, vh = viewport.clientHeight || window.innerHeight;
  const sx = (wx - player.x) * CONFIG.PIXELS_PER_METER;
  const sy = (wy - player.y) * CONFIG.PIXELS_PER_METER;
  const halfRad = Math.hypot(vw / 2, vh / 2) || 1;
  const normDist = Math.hypot(sx, sy) / halfRad;
  const effScreenLight = Math.max(sky, currentLightLevel * 0.62);
  const nightDark = Math.max(0, Math.min(1, 1 - effScreenLight));
  const vigClearFrac = Math.max(0.12, (62 - nightDark * 34) / 100);
  const inBlackVignette = nightDark > 0.42 && localLight < 0.25 && normDist > vigClearFrac + 0.16;

  return { localLight: Number(localLight.toFixed(2)), clickable: !inBlackVignette && localLight >= 0.16 };
}

function getEntityScreenCenter(target) {
  const vw = viewport.clientWidth || window.innerWidth, vh = viewport.clientHeight || window.innerHeight;
  if (!target?.data) return { x: mouseScreen.x, y: mouseScreen.y };
  const d = target.data;
  let wx = d.x, wy = d.y;
  if (target.type === 'cable' || target.type === 'logistics' || target.type === 'tunnel') {
    wx = (d.ax + d.bx) / 2; wy = (d.ay + d.by) / 2;
  } else if (target.type === 'socket') {
    const f = structures.findSocketById(d.id);
    if (f) { const sp = getSocketWorldPos(f.dome, f.socket); wx = sp.x; wy = sp.y; }
  } else if (target.type === 'dome_module') {
    const f = structures.findWallModuleById(d.id);
    if (f) { const mp = getWallModuleWorldPos(f.dome, f.module); wx = mp.x; wy = mp.y; }
  } else if (typeof wx !== 'number' || typeof wy !== 'number') {
    return { x: mouseScreen.x, y: mouseScreen.y };
  }
  const cx = renderer.camX !== null ? renderer.camX : player.x;
  const cy = renderer.camY !== null ? renderer.camY : player.y;
  return {
    x: Math.round(vw / 2 + (wx - cx) * CONFIG.PIXELS_PER_METER),
    y: Math.round(vh / 2 + (wy - cy) * CONFIG.PIXELS_PER_METER),
  };
}

function resolveInspectTarget(ref) {
  if (!ref) return null;
  const { type, id } = ref;
  if (type === 'sea') {
    const seaProxy = !player.isHidingInTent ? world.getSeaPondProxyAt(ref.x, ref.y) : null;
    return seaProxy ? { type: 'node', data: seaProxy, dismantleMode: ref.dismantleMode } : null;
  }
  let data = null, defInfo = null, resists = null;
  if (type === 'node') data = world.findNodeById(id)?.node;
  else if (type === 'monster') { data = entities.monsters.find(m => m.id === id); if (data) { defInfo = entities.getMonsterDefenseInspection(data); resists = entities.getMonsterResists(data); } }
  else if (type === 'animal') data = entities.animals.find(a => a.id === id);
  else if (type === 'hive') data = entities.findHiveById(id);
  else if (type === 'corpse') data = entities.findCorpseById(id);
  else if (type === 'loot') data = world.lootDrops.find(d => d.id === id);
  else if (type === 'structure') { const st = structures.findById(id); if (st) data = { ...st, progress: structures.getBuildProgress(st) }; }
  else if (type === 'socket') { const f = structures.findSocketById(id); if (f) data = { ...f.socket, domeName: f.dome.name, cableCount: powerGrid.cables.filter(c => c.fromId === id || c.toId === id).length }; }
  else if (type === 'dome_module') { const f = structures.findWallModuleById(id); if (f) data = { ...f.module, domeName: f.dome.name, domePowered: Boolean(f.dome.powered) }; }
  else if (type === 'dome_door') { const [did, dIdx] = String(id).split(':'); const dm = structures.findById(did); const dr = dm && syncDomeDoors(dm)[Number(dIdx)]; if (dm && dr) data = { ...dr, idx: Number(dIdx), domeName: dm.name }; }
  else if (type === 'cable') data = powerGrid.findCableById(id);
  else if (type === 'logistics') data = logistics.findById(id);
  else if (type === 'tunnel') data = structures.findTunnelById(id);
  if (!data) return null;
  const localLight = (typeof data.x === 'number' && typeof data.y === 'number')
    ? getEntityVisibilityAt(data.x, data.y).localLight
    : currentLightLevel;
  return { type, data, defInfo, resists, localLight, dismantleMode: ref.dismantleMode };
}

viewport.addEventListener('mousemove', (e) => {
  mouseScreen = { x: e.clientX, y: e.clientY };
  if (!gameSessionActive || session.menuUI.isOpen || debuffs.isPaused) { hoveredRef = null; hoveredTarget = null; ui.showInspectTooltip(0, 0, null); return; }

  const wp = renderer.screenToWorld(e.clientX, e.clientY, player);
  player.facingRad = Math.atan2(wp.y - player.y, wp.x - player.x);

  if (areaSelectMode.dragging && areaSelectMode.rect) {
    areaSelectMode.rect.x2 = wp.x;
    areaSelectMode.rect.y2 = wp.y;
    hoveredRef = null; hoveredTarget = null;
    ui.showInspectTooltip(0, 0, null);
    return;
  }

  const el = e.target.closest('[data-entity-type]');
  if (isAnyModalOpen() || placingKind || plantingSprout || areaSelectMode.active) {
    hoveredRef = null; hoveredTarget = null; pinnedMobRef = null; hoverHideTimer = 0; pinHideTimer = 0;
    ui.showInspectTooltip(0, 0, null);
    return;
  }
  if (!el) {
    const seaProxy = !player.isHidingInTent ? world.getSeaPondProxyAt(wp.x, wp.y) : null;
    if (seaProxy) {
      hoveredRef = { type: 'sea', x: wp.x, y: wp.y, dismantleMode };
      hoverHideTimer = 0;
      hoveredTarget = resolveInspectTarget(hoveredRef);
      const sc = getEntityScreenCenter(hoveredTarget);
      hoverAnchorX = sc.x; hoverAnchorY = sc.y;
      ui.showInspectTooltip(sc.x, sc.y, hoveredTarget);
      return;
    }
    if (hoveredRef) {
      hoveredRef = null; hoveredTarget = null; hoverHideTimer = 0;
      if (!pinnedMobRef) ui.hideInspectTooltip();
    }
    if (pinnedMobRef && Math.hypot(e.clientX - pinAnchorX, e.clientY - pinAnchorY) > 6) {
      pinnedMobRef = null; pinHideTimer = 0;
      ui.hideInspectTooltip();
    }
    return;
  }
  const type = el.dataset.entityType, id = el.dataset.entityId;
  if (player.isHidingInTent && !(type === 'structure' && id === player.hidingTentId)) {
    if (hoveredRef || pinnedMobRef) {
      hoveredRef = null; hoveredTarget = null; pinnedMobRef = null; hoverHideTimer = 0; pinHideTimer = 0;
      ui.hideInspectTooltip();
    }
    return;
  }

  if (type === 'monster' || type === 'animal' || type === 'hive') {
    if (hoveredRef) { hoveredRef = null; hoveredTarget = null; hoverHideTimer = 0; if (!pinnedMobRef) ui.hideInspectTooltip(); }
    if (pinnedMobRef) {
      if (pinnedMobRef.type === type && pinnedMobRef.id === id) pinHideTimer = 0;
      else if (Math.hypot(e.clientX - pinAnchorX, e.clientY - pinAnchorY) > 6) {
        pinnedMobRef = null; pinHideTimer = 0;
        ui.hideInspectTooltip();
      }
    }
    return;
  }
  pinnedMobRef = null; pinHideTimer = 0;
  hoveredRef = { type, id, dismantleMode };
  hoverHideTimer = 0;
  hoveredTarget = resolveInspectTarget(hoveredRef);
  if (!hoveredTarget) { hoveredRef = null; if (!pinnedMobRef) ui.hideInspectTooltip(); return; }
  const sc = getEntityScreenCenter(hoveredTarget);
  hoverAnchorX = sc.x; hoverAnchorY = sc.y;
  ui.showInspectTooltip(sc.x, sc.y, hoveredTarget);
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) leftMouseDown = false;
  if (e.button === 2) rightMouseDown = false;
  if (!areaSelectMode.dragging || e.button !== 0) return;
  areaSelectMode.dragging = false;
  if (!areaSelectMode.rect || !gameSessionActive || !player.alive) { clearActionModes(); return; }

  const wp = renderer.screenToWorld(e.clientX, e.clientY, player);
  areaSelectMode.rect.x2 = wp.x;
  areaSelectMode.rect.y2 = wp.y;

  // Минимальная область 2.4 × 2.4 м при быстром клике без протяжки
  if (Math.abs(areaSelectMode.rect.x2 - areaSelectMode.rect.x1) < 0.4 && Math.abs(areaSelectMode.rect.y2 - areaSelectMode.rect.y1) < 0.4) {
    const cx = areaSelectMode.rect.x1, cy = areaSelectMode.rect.y1;
    areaSelectMode.rect = { x1: cx - 1.2, y1: cy - 1.2, x2: cx + 1.2, y2: cy + 1.2 };
  }

  areaSelectMode.active = false;
  ui.hud.setAreaSelectActive(false);

  const analysis = analyzeSelectionArea(areaSelectMode.rect, {
    player, world, structures, time, ambientTemp: getAmbientAtPlayer(),
  });

  structureUI.openAreaActionsModal(analysis, {
    onGather: (keys) => area.startGather(keys, analysis),
    onPlant: (sp) => area.startPlant(analysis.rect, sp),
    onFertilize: () => area.startFertilize(analysis.fertilizablePlants),
    onHarvest: () => area.startHarvest(analysis.harvestablePlants),
    onCut: () => area.startCut(analysis.cuttablePlants),
    onClose: () => {
      areaSelectMode = { active: false, dragging: false, rect: null };
      ui.hud.setAreaSelectActive(false);
    },
  });
});

viewport.addEventListener('mousedown', (e) => {
  if (!gameSessionActive || !player.alive || isAnyModalOpen() || time.activeTask) return;
  const isRight = e.button === 2, wp = renderer.screenToWorld(e.clientX, e.clientY, player);
  player.facingRad = Math.atan2(wp.y - player.y, wp.x - player.x);

  if (player.isHidingInTent) {
    const el = e.target.closest('[data-entity-type]');
    if (!isRight && el?.dataset.entityType === 'structure' && el.dataset.entityId === player.hidingTentId) { const sh = structures.findById(player.hidingTentId); if (sh) structureUI.openStructure(sh, getStructCtx()); }
    else if (tentHintCd <= 0) { tentHintCd = 1.5; ui.addLog('Вы в укрытии — нажмите WASD, чтобы выйти.', 'warn'); }
    return;
  }

  if (areaSelectMode.active) {
    if (isRight) { clearActionModes(); return; }
    areaSelectMode.dragging = true;
    areaSelectMode.rect = { x1: wp.x, y1: wp.y, x2: wp.x, y2: wp.y };
    return;
  }

  if (dismantleMode) {
    if (isRight) { dismantleMode = false; return; }
    const el = e.target.closest('[data-entity-type]'); if (!el) return;
    const type = el.dataset.entityType, id = el.dataset.entityId;
    if (type === 'structure') {
      const st = structures.findById(id); if (!st) return;
      if (Math.hypot(st.x - player.x, st.y - player.y) > st.radius + 2.6) { renderer.spawnFloatText(st.x, st.y - 0.8, 'Подойдите ближе', '#ffd166'); return; }
      dismantleMode = false;
      if (STRUCTURE_DEFS[st.kind]?.isPortable) { const r = structures.pickupPortableStructure(st.id, inventory); ui.addLog(r.ok ? 'Свёрнуто в инвентарь.' : r.error, r.ok ? '' : 'warn'); }
      else structureUI.openDismantleConfirm(st, structures);
    } else if (type === 'socket') { const f = structures.findSocketById(id); if (f && Math.hypot(getSocketWorldPos(f.dome, f.socket).x - player.x, getSocketWorldPos(f.dome, f.socket).y - player.y) <= 2.8) { dismantleMode = false; startDomeUpgradeRemove(f.dome.id, 'add_socket', f.socket.id); } }
    else if (type === 'dome_module') { const f = structures.findWallModuleById(id); if (f && Math.hypot(getWallModuleWorldPos(f.dome, f.module).x - player.x, getWallModuleWorldPos(f.dome, f.module).y - player.y) <= 3.0) { dismantleMode = false; startDomeUpgradeRemove(f.dome.id, f.module.kind, f.module.id); } }
    else if (type === 'cable') { const r = powerGrid.removeCable(id, inventory, world, time.totalGameHours, player); if (r) ui.addLog(`Кабель снят (+${r.backM} м).`, 'warn'); }
    else if (type === 'logistics') { const r = logistics.removeLine(id, inventory, world, time.totalGameHours, player); if (r) ui.addLog(`Линия разобрана (+${r.backIron} кг железа${r.returnedCargoKg > 0 ? `, груз +${r.returnedCargoKg} кг` : ''}).`, 'warn'); }
    else if (type === 'tunnel') { if (structures.removeTunnel(id, inventory, world, time.totalGameHours, player)) ui.addLog('Тоннель разобран.', 'warn'); }
    return;
  }

  /* CREATIVE_INSTANT_WIRING_V1 */
  if (cableMode.active) {
    if (isRight) { cableMode = { active: false, fromId: null }; return; }
    const el = e.target.closest('[data-entity-type="structure"], [data-entity-type="socket"]');
    const ep = el && powerGrid.resolveEndpoint(el.dataset.entityId, structures);
    if (!ep) { ui.addLog('Кликните по энергоструктуре, монитору, серверу, капсуле или розетке!', 'warn'); return; }
    if (!cableMode.fromId) { cableMode.fromId = ep.id; ui.addLog(`Точка А: «${ep.name}». Кликните по точке Б.`); }
    else {
      const r = powerGrid.placeCableProjection(cableMode.fromId, ep.id, structures);
      if (!r.ok) { ui.addLog(r.error, 'warn'); return; }
      cableMode = { active: false, fromId: null };
      if (creative.state.enabled && creative.state.instantBuild) {
        r.cable.deliveredM = r.cable.lengthM; r.cable.built = true;
        ui.addLog(`[Творч.] Кабель проложен бесплатно (${r.cable.lengthM} м)!`);
      } else structureUI.openCable(r.cable, getStructCtx());
    }
    return;
  }

  if (logisticsMode.active) {
    if (isRight) { logisticsMode = { active: false, kind: null, fromId: null }; return; }
    const el = e.target.closest('[data-entity-type="structure"]'), st = el && structures.findById(el.dataset.entityId);
    if (!st?.built) { ui.addLog('Кликните ЛКМ по построенной структуре!', 'warn'); return; }
    if (!logisticsMode.fromId) { logisticsMode.fromId = st.id; ui.addLog(`Источник: «${st.name}». Кликните по приёмнику.`); }
    else {
      const r = logistics.placeProjection(logisticsMode.kind, structures.findById(logisticsMode.fromId), st);
      if (!r.ok) { ui.addLog(r.error, 'warn'); return; }
      logisticsMode = { active: false, kind: null, fromId: null };
      if (creative.state.enabled && creative.state.instantBuild) {
        r.line.deliveredIronKg = r.line.needIronKg; r.line.built = true;
        ui.addLog(`[Творч.] ${r.line.kind === 'conveyor' ? 'Конвейер' : 'Труба'} построен бесплатно!`);
        if (r.line.kind === 'conveyor') structureUI.openLogisticsLine(r.line, getStructCtx());
      } else structureUI.openLogisticsLine(r.line, getStructCtx());
    }
    return;
  }

  if (tunnelMode.active) {
    if (isRight) { tunnelMode = { active: false, fromDomeId: null }; return; }
    const el = e.target.closest('[data-entity-type="structure"]'), r = structures.placeTunnelProjection(structures.findById(tunnelMode.fromDomeId), el && structures.findById(el.dataset.entityId));
    if (!r.ok) { ui.addLog(r.error, 'warn'); return; }
    tunnelMode = { active: false, fromDomeId: null };
    if (creative.state.enabled && creative.state.instantBuild) {
      r.tunnel.built = true;
      const dA = structures.findById(r.tunnel.fromDomeId), dB = structures.findById(r.tunnel.toDomeId);
      const ad = (a, b) => { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
      if (dA && !dA.entrances.some(a => ad(a, r.tunnel.angA) < 0.35)) dA.entrances.push(r.tunnel.angA);
      if (dB && !dB.entrances.some(a => ad(a, r.tunnel.angB) < 0.35)) dB.entrances.push(r.tunnel.angB);
      ui.addLog('[Творч.] Герметичный тоннель построен бесплатно!');
    } else structureUI.openTunnel(r.tunnel, getStructCtx());
    return;
  }

  if (plantingSprout) {
    if (isRight) { plantingSprout = null; return; }
    const amb = getAmbientAtPlayer(), fx = structures.getEnvironmentEffectsAt(wp.x, wp.y, amb);
    const chk = world.canPlantAt(wp.x, wp.y, (fx.overrideTemp ?? amb) + fx.tempBonus, structures, plantingSprout.speciesKey);
    if (!chk.ok) { ui.addLog(chk.reason, 'warn'); return; }
    if (!plantingSprout.itemId || !inventory.consumeAmount(plantingSprout.itemId, 1, true)) {
      plantingSprout = null;
      ui.addLog('Ростки закончились!', 'warn');
      return;
    }
    const pl = plantingSprout.isCrop
      ? world.plantCrop(wp.x, wp.y, plantingSprout.speciesKey)
      : world.plantSprout(wp.x, wp.y, plantingSprout.speciesKey);
    if (pl) renderer.spawnFloatText(pl.x, pl.y - 0.6, `Посажен: ${plantingSprout.label}!`, '#4ade80');
    if (inventory.getTotalAmount(plantingSprout.itemId, true) < 1) plantingSprout = null;
    return;
  }

  if (placingKind) {
    if (isRight) { placingKind = null; placingOptions = {}; return; }
    if (placingOptions?.isPortable) {
      const pl = structures.placePortableStructure(placingKind, wp.x, wp.y, world);
      if (pl) { const id = STRUCTURE_DEFS[placingKind].portableItemId; if (placingOptions.portableSlotId && inventory.slots[placingOptions.portableSlotId]?.id === id) inventory.removeFromSlot(placingOptions.portableSlotId, 1); else inventory.consumeAmount(id, 1, true); placingKind = null; placingOptions = {}; }
      else ui.addLog('Здесь нельзя разложить!', 'warn');
      return;
    }
    const pl = structures.placeProjection(placingKind, wp.x, wp.y, world, placingOptions);
    if (pl) {
      if (creative.state.enabled && creative.state.instantBuild) {
        creative.finishStructInstant(pl);
        ui.addLog(`[Творч.] Построено мгновенно: ${STRUCTURE_DEFS[placingKind].name}!`);
      } else ui.addLog(`Проекция «${STRUCTURE_DEFS[placingKind].name}» поставлена.`);
      placingKind = null;
    } else ui.addLog('Здесь нельзя построить!', 'warn');
    return;
  }

  /* CLIFF_BLAST_ACTION_V1 */
  if (isRight) {
    const activeBelt = player.getActiveBeltSlotInfo();
    if (activeBelt?.def?.isCliffExplosive) {
      if (Math.hypot(wp.x - player.x, wp.y - player.y) > 4.6) {
        renderer.spawnFloatText(wp.x, wp.y - 0.5, 'Подойдите ближе (≤ 4.5 м)', '#ffd166');
        return;
      }
      const res = world.blastCliffAt(wp.x, wp.y, 4.6);
      if (!res.ok) { ui.addLog(res.error, 'warn'); return; }
      inventory.removeFromSlot(activeBelt.slotId, 1);
      const rockKg = Number((3.5 + Math.random() * 2.5).toFixed(1));
      world.addLootDrop({ x: wp.x, y: wp.y, kind: 'loose', entries: [{ id: 'stone', amount: rockKg }], createdHour: time.totalGameHours });
      renderer.invalidateTerrainCache?.();
      renderer.spawnMuzzleFlash(wp.x, wp.y, player.facingRad, '#f97316');
      renderer.spawnFloatText(wp.x, wp.y - 0.8, `Скала взорвана! (+${rockKg} кг камня)`, '#fde047');
      ui.addLog(`Буровой заряд открыл проход в скале (+${rockKg} кг камня).`);
      return;
    }
    const rCfg = player.getRangedAimConfig();
    if (rCfg) {
      rightMouseDown = true;
      combat.fireRangedFromBelt(wp);
      return;
    }
  }

  const el = e.target.closest('[data-entity-type]');
  if (el) {
    const type = el.dataset.entityType, id = el.dataset.entityId;
    if (type === 'socket' && !isRight) { const f = structures.findSocketById(id); if (f) { clearActionModes(); cableMode = { active: true, fromId: f.socket.id }; } return; }
    if (type === 'dome_door' && !isRight) { const [did, dIdx] = String(id).split(':'); const dm = structures.findById(did); if (dm) { const dr = syncDomeDoors(dm)[Number(dIdx)]; const dp = dr && getDomeDoorWorldPos(dm, dr.angle, dr.airlockBuilt ? 0.78 : 0); if (dp && Math.hypot(dp.x - player.x, dp.y - player.y) > 3.6) renderer.spawnFloatText(dp.x, dp.y - 0.5, 'Подойдите ближе', '#ffd166'); else structureUI.openDomeDoor(dm, Number(dIdx), getStructCtx()); } return; }
    if (type === 'dome_module' && !isRight) { const f = structures.findWallModuleById(id); if (f) { const mp = getWallModuleWorldPos(f.dome, f.module); if (Math.hypot(mp.x - player.x, mp.y - player.y) > 3.2) renderer.spawnFloatText(mp.x, mp.y - 0.5, 'Подойдите ближе', '#ffd166'); else structureUI.openDomeModule(f.dome, f.module, getStructCtx()); } return; }
    if (type === 'cable' && !isRight) { const c = powerGrid.findCableById(id); if (c) structureUI.openCable(c, getStructCtx()); return; }
    if (type === 'logistics' && !isRight) { const l = logistics.findById(id); if (l) structureUI.openLogisticsLine(l, getStructCtx()); return; }
    if (type === 'tunnel' && !isRight) { const t = structures.findTunnelById(id); if (t) structureUI.openTunnel(t, getStructCtx()); return; }
    if ((type === 'monster' || type === 'animal' || type === 'hive') && !isRight) {
      const targetEnt = type === 'monster' ? entities.monsters.find(x => x.id === id) : type === 'animal' ? entities.animals.find(x => x.id === id) : entities.findHiveById(id);
      if (!targetEnt) return;
      leftMouseDown = true;
      if (!getEntityVisibilityAt(targetEnt.x, targetEnt.y).clickable) {
        if (Math.hypot(targetEnt.x - player.x, targetEnt.y - player.y) <= combat.getCurrentMeleeRange() + (type === 'hive' ? (targetEnt.radius || 0.9) : 0)) {
          combat.attackMelee(targetEnt, type);
        }
        return;
      }
      hoveredRef = null; hoveredTarget = null; hoverHideTimer = 0;
      pinnedMobRef = { type, id, dismantleMode: false };
      pinHideTimer = 0;
      pinAnchorX = e.clientX; pinAnchorY = e.clientY;
      const liveMob = resolveInspectTarget(pinnedMobRef);
      if (liveMob) {
        ui.showInspectTooltip(pinAnchorX, pinAnchorY, liveMob);
        const pad = type === 'hive' ? (liveMob.data.radius || 0.9) : 0;
        if (Math.max(0, Math.hypot(liveMob.data.x - player.x, liveMob.data.y - player.y) - pad) <= combat.getCurrentMeleeRange()) {
          combat.attackMelee(liveMob.data, type);
        }
      }
      return;
    }
    if (!isRight && pinnedMobRef) { pinnedMobRef = null; pinHideTimer = 0; ui.hideInspectTooltip(); }

    if (type === 'structure' && !isRight) {
      const st = structures.findById(id);
      if (st) {
        if (Math.hypot(st.x - player.x, st.y - player.y) > st.radius + 2.4) {
          if (entities.findMeleeTargetInSector(player, combat.getCurrentMeleeRange())) { leftMouseDown = true; combat.attackMelee(); return; }
          renderer.spawnFloatText(st.x, st.y - 0.8, 'Подойдите ближе', '#ffd166');
        } else structureUI.openStructure(st, getStructCtx());
      }
      return;
    }
    if (type === 'corpse' && !isRight) {
      const c = entities.findCorpseById(id);
      if (c) {
        if (Math.hypot(c.x - player.x, c.y - player.y) > CONFIG.PLAYER.GATHER_RANGE_M && entities.findMeleeTargetInSector(player, combat.getCurrentMeleeRange())) {
          leftMouseDown = true; combat.attackMelee(); return;
        }
        extractSlimeFromCorpse(c);
      }
      return;
    }
    if (type === 'loot' && !isRight) {
      const d = world.lootDrops.find(x => x.id === id);
      if (d) {
        if (Math.hypot(d.x - player.x, d.y - player.y) > CONFIG.PLAYER.GATHER_RANGE_M && entities.findMeleeTargetInSector(player, combat.getCurrentMeleeRange())) {
          leftMouseDown = true; combat.attackMelee(); return;
        }
        pickupLootDrop(d);
      }
      return;
    }
    if (type === 'node') {
      const f = world.findNodeById(id);
      if (f) {
        const n = f.node;
        const reachM = CONFIG.PLAYER.GATHER_RANGE_M;
        const clickDist = Math.hypot(wp.x - player.x, wp.y - player.y);
        if (n.kind === 'pond') {
          if (!isRight && clickDist > reachM) { leftMouseDown = true; combat.attackMelee(); return; }
          if (!isRight && player.inCombatTimer > 0 && entities.findMeleeTargetInSector(player, combat.getCurrentMeleeRange())) {
            leftMouseDown = true; combat.attackMelee(); return;
          }
          interactWithNode(n, isRight);
          return;
        }
        const inReach = Math.hypot(n.x - player.x, n.y - player.y) <= reachM;
        if (!isRight && !inReach && entities.findMeleeTargetInSector(player, combat.getCurrentMeleeRange())) {
          leftMouseDown = true; combat.attackMelee(); return;
        }
        interactWithNode(n, isRight);
      }
      return;
    }
  }
  if (!isRight) {
    const clickDist = Math.hypot(wp.x - player.x, wp.y - player.y);
    const seaProxy = clickDist <= CONFIG.PLAYER.GATHER_RANGE_M ? world.getSeaPondProxyAt(wp.x, wp.y) : null;
    if (seaProxy && !(player.inCombatTimer > 0 && entities.findMeleeTargetInSector(player, combat.getCurrentMeleeRange()))) {
      structureUI.openPond(seaProxy, getStructCtx()); return;
    }
    leftMouseDown = true;
    combat.attackMelee();
  }
});

let lastTs = performance.now();

function loop(ts) {
  const realDt = Math.min(0.05, (ts - lastTs) / 1000); lastTs = ts;

  if (!gameSessionActive || session.menuUI.isOpen || debuffs.isPaused) {
    requestAnimationFrame(loop);
    return;
  }

  ensureChunksAndSpawn();

  const P = CONFIG.PLAYER;
  const taskBeforeUpdate = time.activeTask;
  const prevHp = player.hp;
  const prevInCombatTimer = player.inCombatTimer;
  const prevHpPct = (player.hp / P.MAX_HP) * 100;
  const prevHungerPct = (player.hunger / P.MAX_HUNGER) * 100;
  const prevThirstPct = (player.thirst / P.MAX_THIRST) * 100;
  const prevWakePct = (player.wakefulness / P.MAX_WAKE) * 100;
  const prevDebuffs = {
    freezing: player.freezing,
    overheating: player.overheating,
    suffocation: player.suffocation,
    cryoBurn: player.cryoBurn,
    acid: player.acid,
    toxicity: player.toxicity,
    radiation: player.radiation,
  };

  if (time.activeTask) {
    if (!time.activeTask.seenDebuffs) {
      time.activeTask.seenDebuffs = new Set(getActiveDebuffKeys(player));
    } else {
      for (const d of TRACKED_DEBUFFS) {
        if ((player[d.field] || 0) <= d.clearAt) time.activeTask.seenDebuffs.delete(d.key);
      }
    }
    time.activeTask.realSpeedMult = getActiveDebuffKeys(player).length > 0 ? 0.5 : 1.0;
  }

  const gameDt = time.update(realDt);
  const biomeSample = world.getBiomeSampleAt(player.x, player.y, time.hourOfDay);
  const ambientTemp = time.getAmbientTemp(biomeSample.tempOffset, biomeSample.isExtreme);
  const skyInfo = time.getSkyInfo(), effWind = time.getEffectiveWind ? time.getEffectiveWind(biomeSample.minWindMs || 0) : { info: time.getWindInfo(), speedMs: time.windSpeedMs }, windInfo = effWind.info, humidity = time.getHumidity(biomeSample.humidity);

  structures.updateStructures(gameDt, skyInfo, windInfo, world, time, player, realDt);
  const gridStatus = powerGrid.update(realDt, gameDt, structures, world, time, ambientTemp);
  structures.updateAutoResearchNodes(gameDt, research, powerGrid, world, time, (msg) => ui.addLog(msg));
  logistics.update(realDt, gameDt, structures);
  world.updatePlants(gameDt, ambientTemp, structures, time);
  world.updateLakesIce(gameDt, ambientTemp, time);

  const envFx = structures.getEnvironmentEffectsAt(player.x, player.y, ambientTemp, time.windAngleRad);
  const elec = inventory.updateElectronics(gameDt);
  for (const dName of elec.depletedNames) ui.addLog(`${dName} разрядился (0% EU)! Зарядите в АКБ/генераторе.`, 'warn');
  for (const msg of (elec.notices || [])) ui.addLog(msg);

  const spoilageEnv = {
    inSealed: Boolean(envFx.inDome),
    toxLevel: biomeSample.toxLevel || 0,
    acidLevel: biomeSample.acidLevel || 0,
    radLevel: biomeSample.radLevel || 0,
  };
  for (const spName of inventory.updateSpoilage(gameDt, envFx.overrideTemp ?? ambientTemp, spoilageEnv)) {
    ui.addLog(`Испортилось: ${spName}!`, 'warn');
  }

  const skyLightLevel = time.getSkyLightLevel();
  currentLightLevel = Math.max(skyLightLevel, envFx.lightBonus, elec.flashlightLight);
  const monsterThreat = entities.update(realDt, player, ambientTemp, renderer.spawnFloatText.bind(renderer), ui.addLog.bind(ui), combat.handleMonsterKillLoot, time.totalGameHours, { world, structures, gameDt, skyInfo });

  const activeInput = (isAnyModalOpen() || time.activeTask) ? {} : input;
  vehicles.update(realDt, gameDt, activeInput, player, world, structures, entities, time, renderer.spawnFloatText.bind(renderer), ui.addLog.bind(ui), combat.handleMonsterKillLoot);
  const footInput = vehicles.isMounted() ? {} : activeInput;

  const lavaThermal = world.getLavaThermalAt(player.x, player.y);
  const playerAmbientTemp = lavaThermal.temp !== null ? Math.max(ambientTemp, lavaThermal.temp) : ambientTemp;

  player.update(realDt, gameDt, footInput, {
    ambientTemp: playerAmbientTemp, overrideTemp: envFx.overrideTemp, inDome: envFx.inDome, domeHazards: envFx.domeHazards, airPurified: envFx.airPurified,
    campfireTempBonus: envFx.tempBonus, standingOnFire: envFx.standingOnFire, inLava: lavaThermal.inLava, underCanopy: envFx.underCanopy, windReduction: envFx.windReduction,
    underBigTree: world.getTreeShelterAt(player.x, player.y).underBigTree, waterInfo: world.getWaterInfoAt(player.x, player.y),
    skyInfo, windInfo, windAngleRad: time.windAngleRad, biomeSample, humidity, structures,
    isWorking: Boolean(time.activeTask && !player.isSleepingInTent && !player.isSleepingOnGround && !player.isLongWaiting && !player.isForcedSleeping),
    monsterThreat, constrainMove: structures.constrainMovementByDomes.bind(structures), constrainWater: world.constrainMovementByWater.bind(world),
    constrainMountains: world.constrainMovementByMountains.bind(world),
    constrainCliffs: world.constrainMovementByCliffs.bind(world),
    constrainObjects: (ox, oy, nx, ny) => world.constrainMovementByObjects(ox, oy, nx, ny, structures, 0.24, { allowShelters: Boolean(player.isHidingInTent || player.isSleepingInTent), ignoreStructId: player.hidingTentId }),
  });
  const fogRad = (CONFIG.FOG_REVEAL_RADIUS_M || 22) + (inventory.hasSensor('optics') || inventory.hasSensor('elec_scanner') ? 8 : 0) + (vehicles.getMounted(structures)?.kind === 'drone' ? 14 : 0);
  world.revealFogAround(player.x, player.y, fogRad);
  for (const n of (player.lastEnvNotices || [])) ui.addLog(n.text, n.type || 'warn');
  if (player.justExitedTent) { player.justExitedTent = false; ui.addLog('Вы вышли из укрытия.'); }

  if (ui.isModalOpen && ui.hasLivePanelOpen && !ui.isDragging && !ui.isItemModalOpen) {
    stationUiRefreshTimer += realDt;
    if (stationUiRefreshTimer >= 0.45) { stationUiRefreshTimer = 0; ui.renderInventoryModal(player, research, currentLightLevel); }
  } else stationUiRefreshTimer = 0;

  burnTextCd = Math.max(0, burnTextCd - realDt); tentHintCd = Math.max(0, tentHintCd - realDt);
  if (player.burningTimer > 0 && burnTextCd <= 0) { burnTextCd = 0.65; renderer.spawnFloatText(player.x, player.y - 0.7, 'ГОРЕНИЕ! -20 HP/с', '#ff4d4f'); }

  if (player.wantsForcedSleep && !time.activeTask && player.alive) {
    const mins = Math.round(30 + Math.random() * 150); player.isForcedSleeping = true;
    ui.addLog(`Вы уснули от истощения на ~${formatDurationMin(mins)}...`, 'warn');
    time.startTask({ title: `Непроизвольный сон (${formatDurationMin(mins)})`, kind: 'sleep', gameSeconds: mins * 60, onComplete: () => { player.isForcedSleeping = false; }, onInterrupt: (r) => { player.isForcedSleeping = false; ui.addLog(`Проснулись: ${r}`, 'danger'); } });
  }

  // Умная обработка ускорения времени:
  // жёсткая отмена при угрозе, огне, падении параметров ниже 10% или не-дебаффном уроне;
  // при появлении нового дебаффа — пауза и плашка выбора (при продолжении — 2× медленнее в реальном времени).
  if (time.activeTask) {
    const sameActiveTask = Boolean(taskBeforeUpdate && time.activeTask === taskBeforeUpdate);
    const DEBUFF_EPS = 1e-5;
    const curHpPct = (player.hp / P.MAX_HP) * 100;
    const curHungerPct = (player.hunger / P.MAX_HUNGER) * 100;
    const curThirstPct = (player.thirst / P.MAX_THIRST) * 100;
    const curWakePct = (player.wakefulness / P.MAX_WAKE) * 100;
    const pwrExempt = ['build', 'dismantle', 'dome_upgrade', 'cable'].includes(time.activeTask.kind);
    const res = player.getTotalResistances();
    const tookPhysicalHit = player.inCombatTimer > prevInCombatTimer + 1e-4;
    const nonDebuffHpDrain = player.hunger <= 0 || player.thirst <= 0 || player.burningTimer > 0 || (player.wakefulness <= 0 && player.isEnvironmentUncomfortable());
    const hasDrainingDebuff =
      player.cryoBurn > 5 ||
      player.toxicity > res.toxicity ||
      player.acid > res.acid ||
      player.radiation > 0;
    const unexpectedHpLoss = sameActiveTask && player.hp < prevHp - DEBUFF_EPS && (tookPhysicalHit || nonDebuffHpDrain || !hasDrainingDebuff);

    if (time.activeTask.kind === 'rocket') {
      // В полёте ракета изолирована от наземных мобов, урона и огня на площадке
    } else if (monsterThreat || entities.hasActiveThreat(player, structures)) cancelActiveTaskAll('вас заметил враг!');
    else if (player.burningTimer > 0) cancelActiveTaskAll('вы в огне!');
    else if (unexpectedHpLoss) cancelActiveTaskAll('получен урон!');
    else if (sameActiveTask && prevHpPct >= 10 && curHpPct < 10) cancelActiveTaskAll('здоровье упало ниже 10%!');
    else if (sameActiveTask && prevHungerPct >= 10 && curHungerPct < 10) cancelActiveTaskAll('голод упал ниже 10%!');
    else if (sameActiveTask && prevThirstPct >= 10 && curThirstPct < 10) cancelActiveTaskAll('жажда упала ниже 10%!');
    else if (sameActiveTask && !player.isForcedSleeping && prevWakePct >= 10 && curWakePct < 10) cancelActiveTaskAll('бодрость упала ниже 10%!');
    else if (player.isForcedSleeping && player.isEnvironmentUncomfortable()) cancelActiveTaskAll('дискомфортная среда!');
    else if (!pwrExempt && gridStatus.anyShortage && envFx.inDome?.gridStats?.shortage) cancelActiveTaskAll('нехватка EU в куполе!');
    else if (sameActiveTask && !player.isForcedSleeping) {
      debuffs.checkNew(player, prevDebuffs, inventory.hasSensor('geiger'), DEBUFF_EPS);
    }
  }

  if (!player.alive && !deathHandled) {
    deathHandled = true; gameStats.deathsCount += 1; vehicles.mountedId = null; clearActionModes(); debuffs.clear();
    player.isSleepingInTent = false; player.isSleepingOnGround = false; player.isLongWaiting = false; player.longWaitBaseRootId = null;
    player.isHidingInTent = false; player.hidingTentId = null; player.hidingShelterKind = null; player.isForcedSleeping = false;
    time.cancelTask(); ui.toggleInventory(false); ui.toggleMap(false); structureUI.closeActionModal(); structureUI.closeStructure(); structureUI.toggleBuildMenu(false);

    const entries = [...inventory.extractAllOnDeath(), ...player.extractImplantsOnDeath()];
    world.addLootDrop({ x: player.x, y: player.y, kind: 'death', entries, createdHour: time.totalGameHours });
    world.addCustomMarker({
      title: `Смерть (День ${time.day})`,
      desc: player.deathReason || 'Здесь остались ваши вещи.',
      iconKey: 'skull',
      x: player.x, y: player.y,
      tracked: true, isDeathMarker: true,
    });
    structureUI.renderRespawnList(structures, (pt) => session.handlePlayerRespawn(pt), world, time);
    ui.showDeathModal(true, `${player.deathReason} Выпавшие инструменты и броня потеряли 15% прочности.`);
  }

  // Автосохранение каждые 5 минут реального времени (вне ускоренной задачи)
  if (saveManager.activeSaveId && !time.activeTask) {
    autoSaveTimer += realDt;
    if (autoSaveTimer >= AUTOSAVE_INTERVAL_SEC) {
      autoSaveTimer = 0;
      const res = saveManager.saveCurrentGame(getAllSystems());
      if (res.ok) ui.addLog('Автосохранение выполнено.');
    }
  }

  const half = renderer.getViewHalfMeters();
  world.cleanupExpiredLoot(player.x, player.y, half.w, half.h, time.totalGameHours);
  const mounted = vehicles.getMounted(structures);

  const attackBlocked = isAnyModalOpen() || time.activeTask || placingKind || plantingSprout || cableMode.active || logisticsMode.active || tunnelMode.active || dismantleMode || areaSelectMode.active || !player.alive || player.isHidingInTent || vehicles.isMounted();
  if (leftMouseDown) {
    if (attackBlocked) {
      leftMouseDown = false;
    } else if (player.attackCooldown <= 0) {
      const wp = renderer.screenToWorld(mouseScreen.x, mouseScreen.y, player);
      player.facingRad = Math.atan2(wp.y - player.y, wp.x - player.x);
      const tMob = pinnedMobRef ? resolveInspectTarget(pinnedMobRef) : null;
      if (tMob && (tMob.type === 'monster' || tMob.type === 'animal' || tMob.type === 'hive')) {
        const pad = tMob.type === 'hive' ? (tMob.data.radius || 0.9) : 0;
        if (Math.max(0, Math.hypot(tMob.data.x - player.x, tMob.data.y - player.y) - pad) <= combat.getCurrentMeleeRange()) {
          combat.attackMelee(tMob.data, tMob.type);
        } else combat.attackMelee();
      } else combat.attackMelee();
    }
  }
  if (rightMouseDown) {
    if (attackBlocked) {
      rightMouseDown = false;
    } else {
      const aimCfg = player.getRangedAimConfig();
      if (aimCfg) {
        if (player.attackCooldown <= 0) {
          const wp = renderer.screenToWorld(mouseScreen.x, mouseScreen.y, player);
          player.facingRad = Math.atan2(wp.y - player.y, wp.x - player.x);
          combat.fireRangedFromBelt(wp);
        }
      } else rightMouseDown = false;
    }
  }

  if (player.isInCryoPod && player.cryoPodId) {
    const pod = structures.findById(player.cryoPodId);
    if (!pod || !pod.cryoActive) cancelActiveTaskAll(pod?.cryoStopReason || 'криокапсула отключилась!');
  }

  renderer.render({
    player, world, entities, structures, powerGrid, logistics, lightLevel: currentLightLevel, skyLightLevel, ambientTemp,
    isModalOpen: isAnyModalOpen(), placingKind, placingOptions, plantingSprout,
    cableMode, logisticsMode, tunnelMode, dismantleMode, areaSelectMode, mountedVehicle: mounted, selectedEntityRef: pinnedMobRef, mouseScreen, realDt,
  });

  atmosphere.update(realDt, {
    player, camX: renderer.camX, camY: renderer.camY, world, time, biomeSample, ambientTemp: playerAmbientTemp,
    skyInfo, windInfo, skyLightLevel, lightLevel: currentLightLevel,
    inDome: Boolean(envFx.inDome),
    inShelter: Boolean(player.isHidingInTent || player.isSleepingInTent),
    effWindMs: effWind.speedMs,
    stormActive: Boolean((time.isStormActive?.(biomeSample.isExtreme) || (biomeSample.polarStorm || 0) >= 0.35 || (biomeSample.southStorm || 0) >= 0.45) && !envFx.protectedFromStorm),
    hideAll: session.menuUI.isOpen || !gameSessionActive,
  });

  if (!isAnyModalOpen() && !placingKind && !plantingSprout && !areaSelectMode.active) {
    if (hoverHideTimer > 0) {
      hoverHideTimer -= realDt;
      if (hoverHideTimer <= 0) {
        hoverHideTimer = 0; hoveredRef = null; hoveredTarget = null;
        if (!pinnedMobRef) ui.hideInspectTooltip();
      }
    }
    if (pinHideTimer > 0) {
      pinHideTimer -= realDt;
      if (pinHideTimer <= 0) {
        pinHideTimer = 0; pinnedMobRef = null;
        if (!hoveredRef) ui.hideInspectTooltip();
      }
    }
    if (hoveredRef || pinnedMobRef) {
      tooltipRefreshTimer += realDt;
      if (tooltipRefreshTimer >= 0.10) {
        tooltipRefreshTimer = 0;
        if (hoveredRef) {
          hoveredRef.dismantleMode = dismantleMode;
          const liveTarget = resolveInspectTarget(hoveredRef);
          if (liveTarget) {
            const sc = getEntityScreenCenter(liveTarget);
            hoverAnchorX = sc.x; hoverAnchorY = sc.y;
            ui.showInspectTooltip(sc.x, sc.y, liveTarget);
          } else { hoveredRef = null; hoveredTarget = null; hoverHideTimer = 0; if (!pinnedMobRef) ui.hideInspectTooltip(); }
        } else if (pinnedMobRef) {
          const liveMob = resolveInspectTarget(pinnedMobRef);
          if (!liveMob || Math.hypot(liveMob.data.x - player.x, liveMob.data.y - player.y) > 36) {
            pinnedMobRef = null; pinHideTimer = 0; ui.hideInspectTooltip();
          } else {
            ui.showInspectTooltip(pinAnchorX, pinAnchorY, liveMob);
          }
        }
      }
    } else tooltipRefreshTimer = 0;
  } else {
    if (hoveredRef || hoveredTarget || pinnedMobRef) {
      hoveredRef = null; hoveredTarget = null; pinnedMobRef = null;
      ui.hideInspectTooltip();
    }
    tooltipRefreshTimer = 0; hoverHideTimer = 0; pinHideTimer = 0;
  }

  ui.updateHUD(player, time, currentLightLevel, mounted);
  requestAnimationFrame(loop);
}

creative.syncFlags();
requestAnimationFrame(loop);