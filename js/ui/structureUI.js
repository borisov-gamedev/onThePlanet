import { CATALOG } from '../config.js';
import { STRUCTURE_DEFS } from '../systems/structures.js';
import { ResearchTreeUI } from './researchTreeUI.js';
import { WindowManager } from './windowManager.js';
import { $, fmtKg, makeSquareBtn } from './structures/shared.js';
import { buildMenuMethods } from './structures/buildMenu.js';
import { areaModalMethods } from './structures/areaModal.js';
import { survivalUiMethods } from './structures/survivalUI.js';
import { domeUiMethods } from './structures/domeUI.js';
import { computeUiMethods } from './structures/computeUI.js';
import { industryUiMethods } from './structures/industryUI.js';
import { vehiclesUiMethods } from './structures/vehiclesUI.js';
export class StructureUI {
  constructor(handlers) {
    this.h = handlers;
    this.isBuildOpen = false;
    this.isActionModalOpen = false;
    this._onActionModalClose = null;
    this.buildCategory = 'all';
    this.activeStructId = null;
    this.activePondId = null;
    this.activeCableId = null;
    this.activeLogisticsId = null;
    this.activeTunnelId = null;
    this.activeDomeModule = null;
    this.activeDomeDoor = null;
    this.activeOverviewRootId = null;
    this.pendingDismantleId = null;
    this.isResearchPreviewOpen = false;
    this.researchTree = new ResearchTreeUI(this);
    this.creativeModeEnabled = false;
    this.creativeShowAllBuilds = false;
    this.creativeInstantBuild = false;
    this.creativeInstantCraft = false;
    this.researchWinCtrl = new WindowManager({
      key: 'research_tree',
      modalEl: $('modal-structure'),
      windowEl: $('modal-structure')?.querySelector('.struct-window'),
      handleEl: $('modal-structure')?.querySelector('.struct-header'),
      defaultW: 1140, defaultH: 690, minW: 680, minH: 420,
    });

    this.ensureBuildHeaderDismantleBtn();
    $('btn-open-build').onclick = () => this.toggleBuildMenu();
    $('btn-close-build').onclick = () => this.toggleBuildMenu(false);
    $('btn-close-struct').onclick = () => this.closeStructure();
    if ($('amodal-close-x')) $('amodal-close-x').onclick = () => this.closeActionModal();
    $('action-modal-overlay')?.addEventListener('mousedown', e => { if (e.target.id === 'action-modal-overlay') this.closeActionModal(); });
    $('dismantle-confirm-yes').onclick = () => { const id = this.pendingDismantleId; this.closeDismantleConfirm(); if (id) { this.closeStructure(); this.h.onConfirmDismantle(id); } };
    $('dismantle-confirm-no').onclick = () => this.closeDismantleConfirm();
    $('dismantle-confirm-overlay').addEventListener('mousedown', e => { if (e.target.id === 'dismantle-confirm-overlay') this.closeDismantleConfirm(); });
  }

  get isAnyOpen() {
    return this.isBuildOpen || this.isActionModalOpen || this.isResearchPreviewOpen || this.activeStructId !== null || this.activePondId !== null ||
           this.activeCableId !== null || this.activeLogisticsId !== null || this.activeTunnelId !== null || this.activeDomeModule !== null ||
           this.activeDomeDoor !== null || this.activeOverviewRootId !== null || this.pendingDismantleId !== null;
  }

  toggleBuildMenu(force) {
    this.isBuildOpen = force !== undefined ? force : !this.isBuildOpen;
    $('modal-build').classList.toggle('hidden', !this.isBuildOpen);
    if (this.isBuildOpen) { $('inspect-tooltip')?.classList.add('hidden'); this.closeStructure(); this.closeActionModal(); this.h.onRefreshBuildMenu(); }
  }

  closeStructure() {
    this.activeStructId = null; this.activePondId = null; this.activeCableId = null;
    this.activeLogisticsId = null; this.activeTunnelId = null; this.activeDomeModule = null;
    this.activeDomeDoor = null; this.activeOverviewRootId = null; this.isResearchPreviewOpen = false;
    this.researchWinCtrl?.detach();
    $('modal-structure').querySelector('.struct-window')?.classList.remove('research-tree-mode', 'base-overview-mode');
    $('struct-modal-body').className = 'struct-body';
    $('modal-structure').classList.add('hidden');
  }

  openResearchTreePreview(ctx) {
    $('inspect-tooltip')?.classList.add('hidden');
    this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure();
    this.isResearchPreviewOpen = true;
    $('modal-structure').classList.remove('hidden');
    $('modal-structure').querySelector('.struct-window')?.classList.add('research-tree-mode');
    this.researchWinCtrl?.attach();
    $('struct-modal-title').textContent = 'Дерево исследований (просмотр — T)';
    this.researchTree.render($('struct-modal-body'), null, ctx);
  }

  openActionModal(title, renderBodyFn, onClose = null) {
    $('inspect-tooltip')?.classList.add('hidden');
    this.isActionModalOpen = true;
    this._onActionModalClose = onClose;
    $('amodal-title').textContent = title;
    const body = $('amodal-body'); body.innerHTML = '';
    renderBodyFn(body);
    $('action-modal-overlay').classList.remove('hidden');
  }

  closeActionModal() {
    const cb = this._onActionModalClose;
    this._onActionModalClose = null;
    this.isActionModalOpen = false;
    $('action-modal-overlay')?.classList.add('hidden');
    if (cb) cb();
  }

  openDismantleConfirm(st, structures) {
    $('inspect-tooltip')?.classList.add('hidden');
    this.pendingDismantleId = st.id;
    const cleanName = STRUCTURE_DEFS[st.kind]?.name || st.name;
    const plan = structures.getOrCreateDismantlePlan(st);
    const mins = Math.max(1, Math.round((plan.totalSeconds * (1 - plan.progress)) / 60));
    const refundList = plan.items.filter(i => i.total - i.given > 0.01).map(i => `${CATALOG[i.id].name}: ${fmtKg(i.total - i.given)} ${CATALOG[i.id].unit}`).join(', ');
    $('dismantle-confirm-title').textContent = `Разобрать «${cleanName}»?`;
    $('dismantle-confirm-desc').innerHTML = `Процесс займёт <b>~${mins} мин</b>.<br>${refundList ? `Возврат сырья:<br><span class="req-ok">${refundList}</span>` : 'Конструкция будет убрана.'}`;
    $('dismantle-confirm-overlay').classList.remove('hidden');
  }

  closeDismantleConfirm() { this.pendingDismantleId = null; $('dismantle-confirm-overlay').classList.add('hidden'); }

  openStructure(st, ctx) {
    $('inspect-tooltip')?.classList.add('hidden');
    this.toggleBuildMenu(false); this.closeActionModal();
    this.activePondId = null; this.activeCableId = null; this.activeLogisticsId = null; this.activeTunnelId = null;
    const def = STRUCTURE_DEFS[st.kind];
    /* ALL_SLOT_MACHINES_INV_V1 */
    const SLOT_MACHINE_KINDS = new Set([
      'auto_drill', 'deep_drill', 'bio_extractor', 'server_rack',
      'crystal_generator', 'magma_generator', 'nuclear_plant',
      'water_purifier', 'oil_refinery', 'pumpjack',
      'hydroponic_box', 'bio_container', 'crystal_chamber',
      'cryo_pod', 'survival_pod', 'drone', 'rover', 'rocket_pad', 'wooden_barrel',
    ]);
    if (st.built && st.kind === 'workbench') { this.closeStructure(); this.h.onOpenWorkbenchInventory(st); return; }
    if (st.built && def?.storageSlots && !def?.isVehicle && st.kind !== 'cargo_drone_pad') { this.closeStructure(); this.h.onOpenChestInventory(st); return; }
    if (st.built && (def?.stationUiType === 'fire' || def?.stationUiType === 'generator' || def?.stationUiType === 'compost' || def?.hasChargerSlot || SLOT_MACHINE_KINDS.has(st.kind))) {
      this.closeStructure(); this.h.onOpenStationInventory?.(st); return;
    }
    this.activeStructId = st.id;
    $('modal-structure').classList.remove('hidden');
    this.renderStructureBody(st, ctx);
  }

  openPond(pondNode, ctx) { $('inspect-tooltip')?.classList.add('hidden'); this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activePondId = pondNode.id; $('modal-structure').classList.remove('hidden'); this.renderPondBody(pondNode, ctx); }

  openCable(cable, ctx) { $('inspect-tooltip')?.classList.add('hidden'); this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeCableId = cable.id; $('modal-structure').classList.remove('hidden'); this.renderCableBody(cable, ctx); }

  openLogisticsLine(line, ctx) {
    $('inspect-tooltip')?.classList.add('hidden');
    this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure();
    if (line?.built && line.kind === 'conveyor') {
      this.h.onOpenConveyorInventory?.(line);
      return;
    }
    this.activeLogisticsId = line.id;
    $('modal-structure').classList.remove('hidden');
    this.renderLogisticsBody(line, ctx);
  }

  openTunnel(tunnel, ctx) { $('inspect-tooltip')?.classList.add('hidden'); this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeTunnelId = tunnel.id; $('modal-structure').classList.remove('hidden'); this.renderTunnelBody(tunnel, ctx); }

  openDomeModule(dome, mod, ctx) { $('inspect-tooltip')?.classList.add('hidden'); this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeDomeModule = { domeId: dome.id, modId: mod.id }; $('modal-structure').classList.remove('hidden'); this.renderDomeModuleBody(dome, mod, ctx); }
  openDomeDoor(dome, doorIdx, ctx) { $('inspect-tooltip')?.classList.add('hidden'); this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeDomeDoor = { domeId: dome.id, doorIdx }; $('modal-structure').classList.remove('hidden'); this.renderDomeDoorBody(dome, doorIdx, ctx); }
  openBaseOverview(rootSt, ctx) { $('inspect-tooltip')?.classList.add('hidden'); this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeOverviewRootId = rootSt.id; $('modal-structure').querySelector('.struct-window')?.classList.add('base-overview-mode'); $('modal-structure').classList.remove('hidden'); this.renderBaseOverviewBody(rootSt, ctx); }

  refreshIfOpen(ctx) {
    if (this.activeDomeDoor) {
      const d = ctx.structures?.findById(this.activeDomeDoor.domeId);
      if (d) this.renderDomeDoorBody(d, this.activeDomeDoor.doorIdx, ctx); else this.closeStructure();
      return;
    }
    if (this.activeOverviewRootId) {
      const r = ctx.structures?.findById(this.activeOverviewRootId);
      if (r) this.renderBaseOverviewBody(r, ctx); else this.closeStructure();
      return;
    }
    if (this.activeDomeModule) {
      const f = ctx.structures?.findWallModuleById(this.activeDomeModule.modId);
      if (f) this.renderDomeModuleBody(f.dome, f.module, ctx); else this.closeStructure();
      return;
    }
    if (this.activeLogisticsId) { const l = ctx.logistics?.findById(this.activeLogisticsId); if (l) this.renderLogisticsBody(l, ctx); else this.closeStructure(); return; }
    if (this.activeTunnelId) { const t = ctx.structures?.findTunnelById(this.activeTunnelId); if (t) this.renderTunnelBody(t, ctx); else this.closeStructure(); return; }
    if (this.activePondId) { const f = ctx.world?.findNodeById(this.activePondId); if (f) this.renderPondBody(f.node, ctx); else this.closeStructure(); return; }
    if (this.activeCableId) { const c = ctx.powerGrid?.findCableById(this.activeCableId); if (c) this.renderCableBody(c, ctx); else this.closeStructure(); return; }
    if (this.isResearchPreviewOpen) { this.researchTree.render($('struct-modal-body'), null, ctx); return; }
    if (!this.activeStructId) return;
    const st = ctx.structures.findById(this.activeStructId);
    if (st) this.renderStructureBody(st, ctx); else this.closeStructure();
  }

  renderGridStatsHtml(st) {
    const g = st.gridStats;
    if (!g) return `<div class="grid-telemetry">Сеть EU: <span class="subtext">автономно (0 EU/с)</span></div>`;
    const stTxt = g.shortage ? '<span class="req-miss">НЕХВАТКА EU!</span>' : g.powered ? '<span class="req-ok">Питание в норме</span>' : '<span class="subtext">Ожидание</span>';
    return `<div class="grid-telemetry"><div><b>Энергосеть EU:</b> ${stTxt}</div><div class="subtext">Выработка: <b>${g.gen} EU/с</b> (солнце: ${g.solar}) • Нагрузка: <b>${g.demand} EU/с</b> • АКБ: <b>${g.batCap > 0 ? `${g.batPct}% (${g.batStored}/${g.batCap})` : 'нет'}</b></div></div>`;
  }

  renderStructureBody(st, ctx) {
    const def = STRUCTURE_DEFS[st.kind], body = $('struct-modal-body');
    $('struct-modal-title').textContent = def?.name || st.name;
    body.innerHTML = '';

    if (!st.built) {
      const steps = ctx.structures.getStepsFor(st), pct = Math.round(ctx.structures.getBuildProgress(st) * 100);
      const nextPlan = ctx.structures.getNextChunkPlan(st, ctx.player.inventory);
      const nextMinStr = nextPlan
        ? (nextPlan.gameMinutes >= 1 ? `${Number(nextPlan.gameMinutes.toFixed(1))} мин` : `${Math.round(nextPlan.gameSeconds)} сек`)
        : '';
      body.innerHTML = `<div style="text-align:center">Проекция • Прогресс: <b>${pct}%</b> ${(st.kind === 'dome' || st.kind === 'composite_dome') ? `(R=${st.radius.toFixed(1)} м)` : ''}${nextPlan ? `<div class="subtext">Следующее внесение: ${CATALOG[nextPlan.id]?.name || nextPlan.id} (${nextMinStr})</div>` : ''}</div><div id="proj-steps" style="display:flex;flex-direction:column;gap:5px"></div>`;
      const list = $('proj-steps');
      steps.forEach((step, idx) => {
        const cat = CATALOG[step.id];
        const deliv = ctx.structures.getStepDelivered(st, idx);
        const done = deliv + 0.0005 >= step.amount;
        const curr = Boolean(nextPlan && nextPlan.stepIndex === idx);
        const have = ctx.player.inventory.getTotalAmount(step.id, true), disc = cat.unit === 'шт' || cat.unit === 'м';
        const row = document.createElement('div'); row.className = `step-row ${done ? 'done' : curr ? 'current' : ''}`;
        row.innerHTML = `<span>${idx + 1}. ${cat.name} ${curr ? '◀' : ''}</span><span>${fmtKg(deliv)} / ${step.amount} ${cat.unit} (есть: ${disc ? Math.floor(have) : fmtKg(have)})</span>`;
        list.appendChild(row);
      });
      const grid = document.createElement('div'); grid.className = 'sq-action-grid';
      const canBuildNow = Boolean(this.creativeInstantBuild || nextPlan);
      grid.appendChild(makeSquareBtn({ iconKey: 'build_hammer', label: this.creativeInstantBuild ? 'Достроить (Творч.)' : (nextPlan ? `Строить (${nextMinStr})` : 'Строить'), disabled: !canBuildNow, onClick: () => this.h.onBuildStep(st.id) }));
      body.appendChild(grid);
      return;
    }

    if (st.kind === 'decon_station') this.renderDeconStation(body, st, ctx);
    else if (st.kind === 'decon_room') this.renderDeconRoom(body, st, ctx);
    else if (st.kind === 'wind_turbine') this.renderWindTurbine(body, st, ctx);
    else if (st.kind === 'nuclear_plant') this.renderNuclearPlant(body, st, ctx);
    else if (st.kind === 'oxygen_station') this.renderOxygenStation(body, st, ctx);
    else if (st.kind === 'cryo_pod') this.renderCryoPod(body, st, ctx);
    else if (st.kind === 'survival_pod') this.renderSurvivalPod(body, st, ctx);
    else if (['offshore_pump', 'water_purifier', 'pumpjack', 'oil_refinery'].includes(st.kind)) this.renderIndustryMachine(body, st, ctx);
    else if (st.kind === 'auto_drill' || st.kind === 'deep_drill' || st.kind === 'bio_extractor') this.renderDrill(body, st, ctx);
    else if (def?.isVehicle) this.renderVehicle(body, st, ctx);
    else if (def?.isShelter) this.renderShelter(body, st, ctx);
    else if (st.kind === 'wooden_barrel' || st.kind === 'metal_cistern') this.renderBarrel(body, st, ctx);
    else if (def?.tableLevel) this.renderResearchTable(body, st, ctx);
    else if (st.kind === 'server_rack') this.renderServerRack(body, st, ctx);
    else if (st.kind === 'processor_station' || st.kind === 'super_processor') this.renderProcessorStation(body, st, ctx);
    else if (st.kind === 'molecular_assembler') this.renderMolecularAssembler(body, st, ctx);
    else if (st.kind === 'crystal_generator') this.renderCrystalGenerator(body, st, ctx);
    else if (st.kind === 'magma_generator') this.renderMagmaGenerator(body, st, ctx);
    else if (st.kind === 'cargo_drone_pad') this.renderCargoDronePad(body, st, ctx);
    else if (st.kind === 'storm_shield') this.renderStormShield(body, st, ctx);
    else if (def?.bioStationType) this.renderBioCultivation(body, st, ctx);
    else if (st.kind === 'weapon_bench') this.renderWeaponBench(body, st, ctx);
    else if (st.kind === 'auto_doc') this.renderAutoDoc(body, st, ctx);
    else if (st.kind === 'landing_beacon') this.renderLandingBeacon(body, st, ctx);
    else if (st.kind === 'quantum_beacon') this.renderQuantumBeacon(body, st, ctx);
    else if (st.kind === 'dome' || st.kind === 'composite_dome') this.renderDome(body, st, ctx);
    else if (st.kind === 'solar_panel' || st.kind === 'super_solar') this.renderSolar(body, st);
    else if (st.kind === 'electric_lamp' || st.kind === 'uv_lamp') this.renderLamp(body, st, ctx);
    else body.innerHTML = `<div class="subtext" style="text-align:center">${def?.desc || ''}</div>`;
  }
}

Object.assign(StructureUI.prototype, buildMenuMethods, areaModalMethods, survivalUiMethods, domeUiMethods, computeUiMethods, industryUiMethods, vehiclesUiMethods);
