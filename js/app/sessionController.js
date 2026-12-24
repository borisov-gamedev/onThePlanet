import { CONFIG } from '../config.js';
import { GameTime } from '../systems/time.js';
import { isDomeKind } from '../systems/structures.js';
import { MenuUI } from '../ui/menuUI.js';

export function createSessionController(app) {
  const consumeRespawnEnergy = (ptId) => {
    if (!ptId || ptId === 'origin') return 0;
    const st = app.structures.findById(ptId);
    if (!st?.built) return 0;
    const COST = 200;

    if (st.kind === 'survival_pod') {
      const avail = st.podEnergyEu || 0;
      const spent = Math.min(avail, COST);
      if (spent > 0) st.podEnergyEu = Number(Math.max(0, avail - spent).toFixed(1));
      return Math.round(spent);
    }

    if (isDomeKind(st.kind)) {
      const adj = new Map();
      const addEdge = (a, b) => {
        if (!adj.has(a)) adj.set(a, new Set());
        if (!adj.has(b)) adj.set(b, new Set());
        adj.get(a).add(b); adj.get(b).add(a);
      };
      for (const c of app.powerGrid.cables) if (c.built) addEdge(c.fromId, c.toId);
      for (const sk of (st.sockets || [])) addEdge(st.id, sk.id);

      const visited = new Set([st.id]), q = [st.id], batteries = [];
      while (q.length) {
        const cur = q.shift();
        const node = app.structures.findById(cur);
        if (node?.built && node.kind === 'battery' && (node.energyEu || 0) > 0.01) batteries.push(node);
        for (const nb of (adj.get(cur) || [])) if (!visited.has(nb)) { visited.add(nb); q.push(nb); }
      }
      let left = COST;
      for (const b of batteries) {
        if (left <= 0.01) break;
        const take = Math.min(b.energyEu || 0, left);
        b.energyEu = Number(Math.max(0, (b.energyEu || 0) - take).toFixed(1));
        left -= take;
      }
      return Math.round(COST - left);
    }
    return 0;
  };

  const handlePlayerRespawn = (pt) => {
    const spentEu = consumeRespawnEnergy(pt.id);
    app.player.respawnAt(pt.x, pt.y);
    app.deathHandled = false;
    app.ui.showDeathModal(false);
    const euNote = spentEu > 0 ? ` (-${spentEu} EU на реанимацию)` : '';
    app.ui.addLog(`Возрождение: ${pt.name}${euNote}. Шок возрождения: 12 ч (-15% скорость добычи/крафта и вес).`, 'warn');
  };

  const resetTransientUIState = () => {
    app.clearActionModes();
    app.debuffs.clear();
    app.clearInput();
    app.resetTransientFlags();
    app.ui.toggleInventory(false); app.ui.toggleMap(false); app.ui.showDeathModal(false); app.ui.hideInspectTooltip();
    app.structureUI.closeDismantleConfirm(); app.structureUI.closeActionModal(); app.structureUI.closeStructure(); app.structureUI.toggleBuildMenu(false);
    if (app.creative?.ui) app.creative.ui.toggle(false);
    document.getElementById('modal-victory')?.classList.add('hidden');
    const logEl = document.getElementById('event-log');
    if (logEl) logEl.innerHTML = '';
    app.renderer.clearWorld();
    if (app.atmosphere) app.atmosphere.reset();
  };

  const resetAllSystemsForNewGame = (seed) => {
    CONFIG.WORLD_SEED = seed;
    Object.assign(app.time, new GameTime());
    app.inventory.reset();
    app.inventory.implantCarryBonusKg = 0;
    app.player.resetState(0, 0);
    app.research.reset();
    app.world.reset();
    app.structures.structures = [];
    app.structures.tunnels = [];
    app.powerGrid.cables = [];
    app.logistics.lines = [];
    app.entities.reset();
    app.vehicles.mountedId = null;
    app.vehicles._ramCd = 0;
    app.gameStats.killsCount = 0; app.gameStats.deathsCount = 0; app.gameStats.craftedCount = 0; app.gameStats.sandboxMode = false;
  };

  let menuUI = null;

  const startNewGame = (saveName) => {
    const meta = app.saveManager.createSaveMeta(saveName);
    resetTransientUIState();
    resetAllSystemsForNewGame(meta.worldSeed);
    app.creative.resetState();
    app.ensureChunksAndSpawn(true);
    app.world.revealFogAround(app.player.x, app.player.y, CONFIG.FOG_REVEAL_RADIUS_M || 22, true);
    app.world.syncTentMarkers(app.structures);

    app.gameSessionActive = true;
    app.autoSaveTimer = 0;
    app.saveManager.saveCurrentGame(app.getAllSystems(), meta.id);

    menuUI.hasActiveSession = true;
    menuUI.close();
    app.ui.hud.lastHotbarSig = '';
    app.ui.addLog(`Новая колония «${meta.name}» создана! B — стройка • M — карта • I — инвентарь • Z — спать • X — выделить.`);
  };

  const loadExistingSave = (saveId) => {
    const snap = app.saveManager.loadSaveData(saveId);
    if (!snap) {
      app.ui.addLog('Не удалось загрузить сохранение (данные повреждены).', 'danger');
      return;
    }
    app.saveManager.activeSaveId = saveId;
    resetTransientUIState();
    app.saveManager.applySnapshot(snap, app.getAllSystems());
    app.creative.applyState(snap.creative || null);
    app.ensureChunksAndSpawn(true);
    app.world.revealFogAround(app.player.x, app.player.y, CONFIG.FOG_REVEAL_RADIUS_M || 22, true);
    app.world.syncTentMarkers(app.structures);

    app.gameSessionActive = true;
    app.autoSaveTimer = 0;
    menuUI.hasActiveSession = true;
    menuUI.close();
    app.ui.hud.lastHotbarSig = '';

    if (!app.player.alive) {
      app.deathHandled = true;
      app.structureUI.renderRespawnList(app.structures, (pt) => handlePlayerRespawn(pt), app.world, app.time);
      app.ui.showDeathModal(true, app.player.deathReason);
    }

    const meta = app.saveManager.listSaves().find(s => s.id === saveId);
    app.ui.addLog(`Загружено сохранение «${meta?.name || 'Колония'}» (День ${app.time.day}).`);
  };

  const openMainMenu = () => {
    app.clearInput();
    app.resetHoverAndPin();
    app.ui.hideInspectTooltip();
    if (app.gameSessionActive && app.saveManager.activeSaveId) {
      app.saveManager.saveCurrentGame(app.getAllSystems());
    }
    menuUI.open({ hasActiveSession: app.gameSessionActive });
  };

  menuUI = new MenuUI(app.saveManager, {
    onOpenMenu: () => openMainMenu(),
    onResume: () => { if (app.gameSessionActive) menuUI.close(); },
    onSaveNow: () => {
      if (!app.gameSessionActive || !app.saveManager.activeSaveId) return { ok: false };
      const res = app.saveManager.saveCurrentGame(app.getAllSystems());
      if (!res.ok && res.error) app.ui.addLog(res.error, 'danger');
      return res;
    },
    onNewGame: (name) => startNewGame(name),
    onLoadSave: (saveId) => loadExistingSave(saveId),
    onDeleteSave: (saveId) => {
      const deletingActive = saveId === app.saveManager.activeSaveId;
      app.saveManager.deleteSave(saveId);
      if (deletingActive) {
        app.gameSessionActive = false;
        menuUI.hasActiveSession = false;
      }
      menuUI.render();
    },
    onSettingsChange: (settings) => {
      document.documentElement.lang = settings.lang || 'ru';
    },
  });

  return { menuUI, consumeRespawnEnergy, handlePlayerRespawn, startNewGame, loadExistingSave, openMainMenu };
}