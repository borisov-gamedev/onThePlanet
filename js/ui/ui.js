import { HudUI } from './hud.js';
import { InventoryUI } from './inventoryUI.js';
import { MapUI } from './mapUI.js';

const $ = id => document.getElementById(id);

export class UI {
  constructor(handlers) {
    this.h = handlers;
    this.hud = new HudUI(handlers);
    this.inv = new InventoryUI(handlers, {
      addLog: (t, type) => this.hud.addLog(t, type),
      hideTooltip: () => this.hud.hideInspectTooltip(),
      refreshHotbar: (p, force) => this.hud.renderHotbar(p, force),
    });
    this.map = new MapUI({
      addLog: (t, type) => this.hud.addLog(t, type),
      hideTooltip: () => this.hud.hideInspectTooltip(),
      onRequestTravel: (m) => handlers.onRequestTravel?.(m),
      onCreativeTeleport: (x, y) => handlers.onCreativeTeleport?.(x, y),
    });

    if ($('btn-open-inv')) $('btn-open-inv').onclick = () => this.toggleInventory();
    if ($('btn-close-inv')) $('btn-close-inv').onclick = () => this.toggleInventory(false);
    if ($('btn-open-map')) $('btn-open-map').onclick = () => this.toggleMap();
    if ($('btn-close-map')) $('btn-close-map').onclick = () => this.toggleMap(false);
  }

  get currentWorld() { return this.inv.currentWorld; }
  set currentWorld(w) { this.hud.currentWorld = w; this.inv.currentWorld = w; this.map.currentWorld = w; }
  get currentStructures() { return this.inv.currentStructures; }
  set currentStructures(s) { this.inv.currentStructures = s; this.map.currentStructures = s; }
  get currentPlayer() { return this.inv.currentPlayer; }
  set currentPlayer(p) { this.inv.currentPlayer = p; this.map.currentPlayer = p; }

  get isModalOpen() { return this.inv.isModalOpen; }
  get isCraftModalOpen() { return this.inv.isCraftModalOpen; }
  get isItemModalOpen() { return this.inv.isItemModalOpen; }
  get isMapOpen() { return this.map.isMapOpen; }
  get isDebuffAlertOpen() { return this.hud.isDebuffAlertOpen; }
  get isDebuffInfoOpen() { return this.hud.isDebuffInfoOpen; }
  get activeStation() { return this.inv.activeStation; }
  get activeConveyor() { return this.inv.activeConveyor; }
  get hasLivePanelOpen() { return Boolean(this.inv.activeStation || this.inv.activeConveyor || this.inv.activeChest); }
  get isDragging() { return this.inv.isDragging; }

  addLog(text, type = '') { this.hud.addLog(text, type); }
  showDeathModal(show, reason = '') { this.hud.showDeathModal(show, reason); }
  showInspectTooltip(x, y, target) { this.hud.showInspectTooltip(x, y, target); }
  hideInspectTooltip() { this.hud.hideInspectTooltip(); }
  showDebuffAlert(debuffKey) { this.hud.showDebuffAlert(debuffKey); }
  hideDebuffAlert() { this.hud.hideDebuffAlert(); }
  closeDebuffInfo() { this.hud.closeDebuffInfo(); }
  setMapPreviewRoute(waypoints) { this.map.previewRoute = waypoints; if (this.map.isMapOpen) this.map.renderMapCanvas(); }

  openInventoryWithMode(opts = {}) { this.toggleMap(false); this.hud.hideInspectTooltip(); this.inv.openWithMode(opts); }
  toggleInventory(force) { const n = force !== undefined ? force : !this.inv.isModalOpen; if (n) this.map.toggleMap(false); this.inv.toggleInventory(n); }
  toggleMap(force) { const n = force !== undefined ? force : !this.map.isMapOpen; if (n) this.inv.toggleInventory(false); this.map.toggleMap(n); }

  renderInventoryModal(player, research = null, lightLevel = this.inv.currentLightLevel) { this.currentPlayer = player; this.inv.renderInventoryModal(player, research, lightLevel); }
  closeCraftModal() { this.inv.closeCraftModal(); }
  closeItemModal() { this.inv.closeItemModal(); }

  updateHUD(player, time, lightLevel = 1.0, mountedVehicle = null) {
    this.currentPlayer = player;
    this.inv.currentTime = time;
    this.inv.currentLightLevel = lightLevel;
    this.hud.updateHUD(player, time, lightLevel, mountedVehicle);
  }
}