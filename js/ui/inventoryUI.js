import { REGISTRY } from '../registry.js';
import {
  CONFIG, CATALOG, WEIGHT_SPLIT_STOPS_KG, formatApproxWeight, quantizeWeightStep,
} from '../config.js';
import { STRUCTURE_DEFS } from '../structures.js';
import { mergeStackSpoil } from '../systems/inventory.js';
import { planCraft, getMaxCraftableCount, getRecipeMinutes } from '../systems/craftPlanner.js';
import { getIcon } from '../icons.js';

const $ = id => document.getElementById(id);
const isDiscreteUnit = u => u === 'шт' || u === 'м';
const fmtKgShort = w => w >= 1 ? w.toFixed(1) : Number(w.toFixed(2)).toString();
const fmtCarryLimit = v => Number.isInteger(v) ? String(v) : v.toFixed(1);

function fmtMass(kg, hasScales, compact = false) {
  if (!hasScales) return compact ? formatApproxWeight(kg).replace(' ', '') : formatApproxWeight(kg);
  if (kg < 1) return compact ? `${Math.round(kg * 1000)}г` : `${Math.round(kg * 1000)} г`;
  return compact ? `${kg.toFixed(2)}кг` : `${kg.toFixed(3)} кг`;
}

function buildApproxStops(maxAmt) {
  const stops = [0];
  for (const s of WEIGHT_SPLIT_STOPS_KG) if (s < maxAmt - 0.005) stops.push(s);
  stops.push(Number(maxAmt.toFixed(4)));
  return stops;
}

export class InventoryUI {
  constructor(handlers, deps) {
    this.h = handlers;
    this.addLog = deps.addLog;
    this.hideTooltip = deps.hideTooltip;
    this.refreshHotbar = deps.refreshHotbar;

    this.isModalOpen = false;
    this.isItemModalOpen = false;
    this.isCraftModalOpen = false;
    this.workbenchMode = false;
    this.activeChest = null;
    this.activeStation = null;
    this.activeCapsuleSlotId = null;
    this.rightTab = 'primary';
    this.nearbyEntriesCache = [];

    this.currentPlayer = null;
    this.currentTime = null;
    this.currentResearch = null;
    this.currentWorld = null;
    this.currentStructures = null;
    this.currentLightLevel = 1.0;

    this.userPrefUnit = 'кг';
    this.isDragging = false;
    this.dragGhost = null;
    this.dragStartX = 0; this.dragStartY = 0;
    this.currentDragSlot = null; this.dragBtn = 0;

    this.modalMode = ''; this.modalSourceSlot = ''; this.modalTargetSlot = '';
    this.modalApproxStops = null;
    this.activeCraftRecipe = null; this.activeCraftMax = 0; this.activeCraftVariants = null;
    this.creativeInstantCraft = false;

    this.bindEvents();
    this.setupDragSystem();
    this.setupItemModalEvents();
    this.setupCraftModalEvents();
  }

  bindEvents() {
    $('btn-sort-mass').onclick = () => this.h.onSortInventory('mass');
    $('btn-sort-type').onclick = () => this.h.onSortInventory('type_mass');
    if ($('tab-primary')) $('tab-primary').onclick = () => { this.rightTab = 'primary'; this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };
    if ($('tab-nearby')) $('tab-nearby').onclick = () => { this.rightTab = 'nearby'; this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };

    $('modal-inventory').addEventListener('contextmenu', e => e.preventDefault());
    $('item-modal-overlay').addEventListener('contextmenu', e => e.preventDefault());
    $('craft-modal-overlay').addEventListener('contextmenu', e => e.preventDefault());

    $('item-modal-overlay').addEventListener('mousedown', e => { if (e.target.id === 'item-modal-overlay') this.closeItemModal(); });
    $('imodal-close-x').onclick = () => this.closeItemModal();
    $('craft-modal-overlay').addEventListener('mousedown', e => { if (e.target.id === 'craft-modal-overlay') this.closeCraftModal(); });
    $('cmodal-close-x').onclick = () => this.closeCraftModal();
  }

  openWithMode({ workbench = false, chest = null, station = null, capsuleSlotId = null, tab = 'primary' } = {}) {
    this.workbenchMode = workbench;
    this.activeChest = chest;
    this.activeStation = station;
    this.activeCapsuleSlotId = capsuleSlotId;
    this.rightTab = tab;
    this.toggleInventory(true);
  }

  toggleInventory(force) {
    this.isModalOpen = force !== undefined ? force : !this.isModalOpen;
    this.hideTooltip();
    if (!this.isModalOpen) {
      this.workbenchMode = false; this.activeChest = null; this.activeStation = null; this.activeCapsuleSlotId = null; this.rightTab = 'primary';
      this.closeItemModal(); this.closeCraftModal();
    }
    $('modal-inventory').classList.toggle('hidden', !this.isModalOpen);
    $('hud-bottom').classList.toggle('hidden', this.isModalOpen);
    if (this.isModalOpen) this.h.onRefreshModal();
  }

  renderSlotItem(slotEl, itemObj, inv) {
    slotEl.querySelector('.item')?.remove();
    if (!itemObj || !CATALOG[itemObj.id]) return;

    const db = CATALOG[itemObj.id], hasScales = inv.hasSensor('scales');
    const el = document.createElement('div');
    el.className = 'item';
    if (db.cannotRefill) el.style.borderColor = '#b91c1c';
    if (db.isFreezeCapsule) el.style.borderColor = inv.isFreezeCapsuleActive(itemObj) ? '#38bdf8' : '#f59e0b';

    const totalWeight = inv.getItemWeight(itemObj);
    let titleStr = `${((db.isDish || db.isCanned) && itemObj.dishName) ? itemObj.dishName : db.name}\nВес: ${fmtMass(totalWeight, hasScales)}`;
    if (db.isCanned && itemObj.lidBurst) el.style.borderColor = '#ef4444';
    if (db.isOxygenTank && (itemObj.hoseDamaged || (itemObj.o2Pct ?? 100) <= 10)) el.style.borderColor = '#ef4444';
    if (db.isDish || db.isCanned) {
      const defK = db.isCanned ? 1150 : 1200, defM = db.isCanned ? 200 : 300;
      titleStr += `\nПитательность: +${itemObj.dishKcal ?? db.defaultKcal ?? defK} ккал • +${itemObj.dishMl ?? db.defaultMl ?? defM} мл воды`;
      if (db.isCanned) titleStr += itemObj.lidBurst ? '\n⚠ КРЫШКА ЛОПНУЛА ОТ МОРОЗА — при разморозке испортится!' : '\nСрок: 5 лет. НЕЛЬЗЯ ЗАМОРАЖИВАТЬ!';
      else titleStr += '\nСъедается целиком (излишки пропадают)';
    } else if (db.isOxygenTank) {
      titleStr += `\nКислород: ${Math.round(itemObj.o2Pct ?? 100)}%`;
      if (itemObj.hoseDamaged) titleStr += '\n⚠ ШЛАНГ ПОВРЕЖДЁН — БЫСТРАЯ УТЕЧКА O₂!';
    } else if (db.isLiquidBioContainer || db.isSlimeContainer) {
      const cap = inv.getLiquidBioCapacityKg(), used = inv.getStoredLiquidBioWeightKg();
      titleStr += `\nКонтейнер жидкостей/био: ${used.toFixed(2)} / ${cap.toFixed(1)} кг (свободно ${inv.getFreeLiquidBioCapacityKg().toFixed(2)} кг)`;
    } else if (db.isLiquidContainer) {
      const l = itemObj.waterLiters || 0;
      titleStr += l > 0.01 ? `\nВода: ${l.toFixed(2)}/${db.maxLiters} л (${itemObj.waterType === 'clean' ? 'чистая' : 'грязная'})` : '\nПустая';
      if (db.boilUsesMax) titleStr += `\nКипячений осталось: ${itemObj.boilUsesLeft ?? db.boilUsesMax}/${db.boilUsesMax}`;
      if (db.cannotRefill) titleStr += '\nСломана (воду набрать нельзя; разбирается на Уголь)';
    } else if (db.isFreezeCapsule) {
      const cW = inv.getCapsuleContentsWeight(itemObj);
      const active = inv.isFreezeCapsuleActive(itemObj);
      titleStr += `\nВнутри: ${cW.toFixed(2)} / ${db.capsuleMaxKg || 12} кг`;
      titleStr += `\nЗаморозка: ${active ? 'активна (0% порчи)' : 'ВЫКЛ / нет EU или Хладагента'}`;
    } else if (isDiscreteUnit(db.unit)) {
      titleStr += `\nКол-во: ${itemObj.amount} ${db.unit}`;
    }
    if (itemObj.maxDurability) titleStr += `\nПрочность: ${itemObj.durability}/${itemObj.maxDurability}`;
    if (db.usesFilter) titleStr += `\nФильтр: ${Math.round(itemObj.filterCharge ?? 0)}%`;
    if (db.usesCoolant) titleStr += `\nХладагент: ${Math.round(itemObj.coolantCharge ?? 100)}%`;
    if (db.usesCharge) titleStr += `\nЗаряд EU: ${Math.round(((itemObj.chargeEu ?? db.maxChargeEu) / db.maxChargeEu) * 100)}%`;
    if (db.requiresContainer) titleStr += `\nХранение: только в Капсуле для жидкостей${db.degradesTo ? ' / Замораж. капсуле' : ''}`;
    if (inv.hasSensor('geiger') && (itemObj.radLevel || 0) > 0) titleStr += `\n☢ Радиация: ${itemObj.radLevel}`;
    if (db.perishable) titleStr += `\nСвежесть: ${Math.max(0, Math.min(100, Math.round(100 - (itemObj.spoilPct || 0))))}%`;
    else if (db.degradesTo) titleStr += `\nСохранность: ${Math.max(0, Math.min(100, Math.round(100 - (itemObj.spoilPct || 0))))}%`;
    if (itemObj.accMod || itemObj.rofMod) titleStr += `\nМоды: Точн. ур.${itemObj.accMod || 0}, Скоростр. ур.${itemObj.rofMod || 0}`;
    el.title = titleStr;

    let badge = '';
    if (db.isLiquidContainer) {
      const l = itemObj.waterLiters || 0;
      if (db.cannotRefill) badge = l > 0.01 ? `${l.toFixed(1)}л ✕` : 'слом.';
      else badge = l > 0.01 ? `${l.toFixed(1)}л ${itemObj.waterType === 'clean' ? '✓' : '!'}` : 'пуст';
    } else if (db.isFreezeCapsule) {
      badge = `${inv.isFreezeCapsuleActive(itemObj) ? '❄' : '!'}${fmtMass(totalWeight, hasScales, true)}`;
    } else if (db.isOxygenTank) {
      badge = `${Math.round(itemObj.o2Pct ?? 100)}%${itemObj.hoseDamaged ? '!' : ''}`;
    } else if (db.isCanned && itemObj.lidBurst) {
      badge = 'ЛОПН.!';
    } else {
      const mTxt = fmtMass(totalWeight, hasScales, true);
      badge = isDiscreteUnit(db.unit) ? (inv.isStackable(db.id) ? `(${itemObj.amount}${db.unit === 'м' ? 'м' : ''}) ${mTxt}` : mTxt) : mTxt;
    }

    let topBadgeHtml = '';
    if (db.perishable || db.degradesTo) {
      const fresh = Math.max(0, Math.min(100, Math.round(100 - (itemObj.spoilPct || 0))));
      const spColor = fresh <= 30 ? '#f87171' : fresh <= 65 ? '#fde047' : '#86efac';
      topBadgeHtml = `<span style="position:absolute;top:2px;left:2px;font-size:8px;font-weight:700;padding:0 2px;border-radius:2px;background:rgba(0,0,0,0.74);color:${spColor};line-height:1.15">${fresh}%</span>`;
    }

    let durHtml = '';
    if (itemObj.maxDurability) {
      durHtml = `<div class="item-dur"><div class="item-dur-fill" style="width:${Math.round((itemObj.durability / itemObj.maxDurability) * 100)}%"></div></div>`;
    } else if (db.boilUsesMax) {
      const left = itemObj.boilUsesLeft ?? db.boilUsesMax;
      const pct = Math.round((left / db.boilUsesMax) * 100);
      durHtml = `<div class="item-dur"><div class="item-dur-fill" style="width:${pct}%;background:${left <= 1 ? '#ef4444' : '#f59e0b'}"></div></div>`;
    } else if (db.usesCharge) {
      const cap = db.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
      const pct = Math.round(((itemObj.chargeEu ?? cap) / cap) * 100);
      durHtml = `<div class="item-dur"><div class="item-dur-fill" style="width:${pct}%;background:${pct <= 15 ? '#ef4444' : '#38bdf8'}"></div></div>`;
    }
    el.innerHTML = `${durHtml}${topBadgeHtml}${getIcon(db.iconKey)}<span class="item-weight" ${db.cannotRefill ? 'style="color:#fca5a5"' : ''}>${badge}</span>`;
    slotEl.appendChild(el);
  }

  renderInventoryModal(player, research = null, lightLevel = this.currentLightLevel) {
    if (!player) return;
    this.currentPlayer = player;
    if (research) this.currentResearch = research;
    this.currentLightLevel = lightLevel;
    if (!this.isModalOpen) return;

    this.hideTooltip();
    const inv = player.inventory, hasScales = inv.hasSensor('scales');
    const gridSlots = inv.getGridSlotCount();
    const ov = inv.getOverloadInfo();

    // Проверяем, существует ли ещё открытая Замораживающая капсула
    if (this.activeCapsuleSlotId) {
      const capObj = inv.slots[this.activeCapsuleSlotId];
      if (!capObj || !CATALOG[capObj.id]?.isFreezeCapsule) this.activeCapsuleSlotId = null;
    }

    if ($('backpack-title-hint')) $('backpack-title-hint').textContent = '';
    const g = $('inventory-grid'); g.innerHTML = '';
    for (let i = 0; i < gridSlots; i++) {
      const s = document.createElement('div');
      s.className = 'slot'; s.dataset.slotType = 'any'; s.dataset.slotId = `grid-${i}`;
      g.appendChild(s);
    }

    const bContainer = $('belt-slots'); bContainer.innerHTML = '';
    for (let i = 1; i <= inv.getBeltSlotCount(); i++) {
      const s = document.createElement('div');
      s.className = 'slot'; s.dataset.slotType = 'belt-quick'; s.dataset.slotId = `belt-${i}`; s.title = `Клавиша ${i}`;
      bContainer.appendChild(s);
    }

    document.querySelectorAll('#modal-inventory .slot[data-slot-id]').forEach(s => {
      const sid = s.dataset.slotId;
      if (sid.startsWith('chest-') || sid.startsWith('nearby-') || sid.startsWith('st-') || sid.startsWith('cap-')) return;
      this.renderSlotItem(s, inv.slots[sid], inv);
    });

    if ($('belt-weight-info')) $('belt-weight-info').textContent = '';

    const bar = $('weight-bar');
    const shownW = hasScales ? ov.totalKg : quantizeWeightStep(ov.totalKg);
    const maxStr = fmtCarryLimit(ov.maxKg);
    bar.style.width = `${Math.min(100, (shownW / Math.max(0.1, ov.maxKg)) * 100)}%`;
    bar.style.backgroundColor = ov.zone === 'red' ? '#fa5252' : ov.zone === 'yellow' ? '#facc15' : '#ffffff';

    const wText = $('weight-text');
    const overTag = ov.zone !== 'normal'
      ? ` (+${hasScales ? ov.overKg.toFixed(2) + ' кг' : formatApproxWeight(ov.overKg)})`
      : '';
    wText.style.color = ov.zone === 'red' ? '#fca5a5' : ov.zone === 'yellow' ? '#fde047' : '';
    wText.textContent = hasScales
      ? `${ov.totalKg.toFixed(3)} / ${maxStr} кг${overTag}`
      : `${formatApproxWeight(ov.totalKg)} / ${maxStr} кг${overTag}`;

    const walkKmh = player.getCurrentSpeedMps(false) * 3.6;
    const sprintKmh = player.getCurrentSpeedMps(true) * 3.6;
    const spdEl = $('weight-speed');
    if (!ov.canMove) {
      spdEl.innerHTML = `<span style="color:#fa5252">0.0 км/ч (перегруз &gt;150%)</span>`;
    } else if (!ov.canSprint) {
      spdEl.innerHTML = `<span style="color:#facc15">${walkKmh.toFixed(1)} км/ч (без бега)</span>`;
    } else if (ov.zone === 'white') {
      spdEl.innerHTML = `<span style="color:#e2e8f0">${walkKmh.toFixed(1)} / бег ${sprintKmh.toFixed(1)} км/ч</span>`;
    } else {
      spdEl.textContent = `${walkKmh.toFixed(1)} / бег ${sprintKmh.toFixed(1)} км/ч`;
    }

    const nearbyList = this.currentWorld ? this.currentWorld.getNearbyLootEntries(player.x, player.y) : [];
    this.nearbyEntriesCache = nearbyList;
    if ($('nearby-count-badge')) { $('nearby-count-badge').textContent = String(nearbyList.length); $('nearby-count-badge').classList.toggle('hidden', !nearbyList.length); }

    if ($('tab-primary') && $('tab-nearby')) {
      $('tab-primary').textContent = this.activeCapsuleSlotId
        ? 'Капсула ❄'
        : this.activeStation ? (STRUCTURE_DEFS[this.activeStation.kind]?.name || this.activeStation.name)
        : this.activeChest ? (STRUCTURE_DEFS[this.activeChest.kind]?.name || this.activeChest.name)
        : (this.workbenchMode ? 'Верстак' : 'Крафт');
      $('tab-primary').classList.toggle('active', this.rightTab === 'primary');
      $('tab-nearby').classList.toggle('active', this.rightTab === 'nearby');
    }

    const titleEl = $('right-panel-title');
    if (this.rightTab === 'nearby') { titleEl?.classList.add('hidden'); this.renderNearbyInRightPanel(inv, nearbyList); }
    else if (this.activeCapsuleSlotId) { titleEl?.classList.add('hidden'); this.renderFreezeCapsuleInRightPanel(inv); }
    else if (this.activeStation) { titleEl?.classList.add('hidden'); this.renderStationInRightPanel(this.activeStation, inv); }
    else if (this.activeChest) { titleEl?.classList.add('hidden'); this.renderChestInRightPanel(inv); }
    else {
      if (titleEl) { titleEl.textContent = 'ТЕМНО — время крафта ×2'; titleEl.classList.toggle('hidden', lightLevel >= CONFIG.DARKNESS_THRESHOLD); }
      this.renderCraftingTiles(inv, this.currentResearch, player);
    }

    this.refreshHotbar(player, true);
  }

  renderFreezeCapsuleInRightPanel(inv) {
    const capObj = inv.slots[this.activeCapsuleSlotId];
    if (!capObj) { this.activeCapsuleSlotId = null; this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); return; }
    const def = CATALOG[capObj.id], hasScales = inv.hasSensor('scales');
    if (!capObj.capsuleSlots) capObj.capsuleSlots = {};

    const list = $('recipe-list'); list.innerHTML = ''; list.className = 'chest-panel-wrap';
    const capW = inv.getCapsuleContentsWeight(capObj), maxKg = def.capsuleMaxKg || 12;
    const capEu = def.maxChargeEu || 1800, euPct = Math.round(((capObj.chargeEu ?? capEu) / capEu) * 100);
    const coolPct = Math.round(capObj.coolantCharge ?? 100);
    const active = inv.isFreezeCapsuleActive(capObj);

    const head = document.createElement('div'); head.className = 'subtext'; head.style.textAlign = 'center';
    head.innerHTML = `
      <div><b>Замораживающая капсула</b> (${fmtMass(capW, hasScales)} / ${maxKg} кг)</div>
      <div>${active ? '<span class="req-ok">❄ Заморозка активна (0% порчи)</span>' : '<span class="req-miss">⚠ Не морозит (выкл. / нет EU или Хладагента)</span>'}</div>
      <div>Заряд EU: <b>${euPct}%</b> • Хладагент: <b>${coolPct}%</b></div>`;
    list.appendChild(head);

    const btns = document.createElement('div'); btns.className = 'st-btn-row'; btns.style.justifyContent = 'center';
    const bBack = document.createElement('button'); bBack.textContent = '← Назад';
    bBack.onclick = () => { this.activeCapsuleSlotId = null; this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };
    btns.appendChild(bBack);

    const bTog = document.createElement('button'); bTog.textContent = capObj.active === false ? 'Вкл. заморозку' : 'Выкл. заморозку';
    bTog.onclick = () => { capObj.active = capObj.active === false; this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };
    btns.appendChild(bTog);

    const bCool = document.createElement('button'); bCool.textContent = '+Хладагент (0.5 кг)';
    bCool.disabled = inv.getTotalAmount('coolant', true) < 0.5 || coolPct >= 99;
    bCool.onclick = () => {
      if (inv.consumeAmount('coolant', 0.5, true)) { capObj.coolantCharge = 100; this.addLog('Замораживающая капсула заправлена Хладагентом (100%).'); }
      this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel);
    };
    btns.appendChild(bCool);
    list.appendChild(btns);

    const grid = document.createElement('div'); grid.className = 'chest-slot-grid';
    grid.style.gridTemplateColumns = 'repeat(4, 56px)';
    for (let i = 0; i < (def.capsuleSlots || 4); i++) {
      const s = document.createElement('div'); s.className = 'slot'; s.dataset.slotType = 'cap'; s.dataset.slotId = `cap-${i}`;
      s.title = 'Перетащите сюда скоропортящуюся еду или биоматериалы';
      this.renderSlotItem(s, capObj.capsuleSlots[`c_${i}`], inv);
      grid.appendChild(s);
    }
    list.appendChild(grid);

    const hint = document.createElement('div'); hint.className = 'subtext'; hint.style.textAlign = 'center';
    hint.textContent = 'Принимает еду и биоматериалы. Заряжается EU в слоте зарядки АКБ или Генератора.';
    list.appendChild(hint);
  }

  renderStationInRightPanel(st, inv) {
    const def = STRUCTURE_DEFS[st.kind], hasScales = inv.hasSensor('scales');
    const list = $('recipe-list'); list.innerHTML = ''; list.className = 'station-panel-wrap';

    if (def?.stationUiType === 'compost') {
      const sp = st.slots.spoiled, lv = st.slots.leaves, out = st.slots.out;
      const working = Boolean(sp?.amount > 0.001 && lv?.amount > 0.001 && (out?.amount || 0) < 99.9);
      const sec = document.createElement('div'); sec.className = 'station-slots-section';
      sec.innerHTML = `
        <div class="subtext" style="text-align:center">${working ? '<b class="req-ok">Переработка в Компост идёт (0.5 кг/ч)...</b>' : 'Положите Испорченную еду и Листья для переработки.'}</div>
        <div class="station-io-grid">
          <div class="station-io-col">
            <div class="station-slot-lbl">Сырьё (1 кг + 0.5 кг)</div>
            <div class="station-io-slots">
              <div class="slot" data-slot-type="st-comp-spoiled" data-slot-id="st-comp-spoiled" title="Испорченная еда"></div>
              <div class="slot" data-slot-type="st-comp-leaves" data-slot-id="st-comp-leaves" title="Листья"></div>
            </div>
          </div>
          <div class="station-io-arrow">→</div>
          <div class="station-io-col">
            <div class="station-slot-lbl">Компост (1.2 кг)</div>
            <div class="station-io-slots">
              <div class="slot" data-slot-type="st-out" data-slot-id="st-comp-out" title="Готовый Компост"></div>
            </div>
          </div>
        </div>
        <div class="subtext" style="text-align:center">1 кг Испорченной еды + 0.5 кг Листьев → 1.2 кг Компоста</div>`;
      list.appendChild(sec);
      this.renderSlotItem(sec.querySelector('[data-slot-id="st-comp-spoiled"]'), sp, inv);
      this.renderSlotItem(sec.querySelector('[data-slot-id="st-comp-leaves"]'), lv, inv);
      this.renderSlotItem(sec.querySelector('[data-slot-id="st-comp-out"]'), out, inv);
      return;
    }

    const chItem = st.slots.charge, chDef = chItem && CATALOG[chItem.id];
    const chPct = chDef?.usesCharge ? Math.round(((chItem.chargeEu ?? 0) / (chDef.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU)) * 100) : 0;

    if (st.kind === 'battery') {
      const cap = CONFIG.ENERGY.BATTERY_CAPACITY_EU, pct = Math.round(((st.energyEu || 0) / cap) * 100), g = st.gridStats;
      list.innerHTML = `
        <div class="grid-telemetry"><div><b>Заряд АКБ:</b> ${Math.round(st.energyEu || 0)} / ${cap} EU (${pct}%)</div><div class="task-bar-bg"><div style="width:${pct}%;height:100%;background:#4ade80"></div></div>${g ? `<div class="subtext">Сеть: ${g.gen} / ${g.demand} EU/с</div>` : ''}</div>
        <div class="sq-action-grid"><button type="button" class="sq-action-btn station-compact-btn" id="st-bat-cab"><div class="sq-action-ico">${getIcon('cable')}</div><div class="sq-action-lbl">Кабель</div></button></div>
        <div class="station-slots-section">
          <div class="station-slot-row" style="justify-content:center"><div class="station-slot-group"><div class="station-slot-lbl">Зарядка устройств ${chItem ? `(${chPct}%)` : ''}</div><div class="slot" data-slot-type="st-charge" data-slot-id="st-charge" title="Положите Биодатчик, Фонарик, Замораживающую капсулу, Экзоскелет или сканер EU"></div></div></div>
          <div class="subtext" style="text-align:center">${chItem ? (chPct >= 100 ? '<span class="req-ok">Заряжено (100%)</span>' : (st.chargingActive ? 'Заряжается...' : 'Недостаточно EU в АКБ')) : 'Перетащите сюда переносное электронное устройство для зарядки.'}</div>
        </div>`;
      this.renderSlotItem(list.querySelector('[data-slot-id="st-charge"]'), chItem, inv);
      list.querySelector('#st-bat-cab').onclick = () => { this.toggleInventory(false); this.h.onStartCableFromStation?.(st.id); };
      return;
    }

    if (def?.stationUiType === 'generator') {
      const maxF = def.fuelMaxKg || 30, g = st.gridStats;
      const tele = document.createElement('div'); tele.className = 'grid-telemetry';
      tele.innerHTML = `<div><b>${st.running ? `<span class="req-ok">Работает (+${CONFIG.ENERGY.COAL_GEN_OUTPUT_EU} EU/с)</span>` : `<span style="color:#fbbf24">${st.stopReason || 'Остановлен'}</span>`}</b></div>${g ? `<div class="subtext">Сеть: ${g.gen} / ${g.demand} EU/с • АКБ: ${g.batCap > 0 ? g.batPct + '%' : 'нет'}</div>` : ''}`;
      list.appendChild(tele);

      const sq = document.createElement('div'); sq.className = 'sq-action-grid';
      const bTog = document.createElement('button'); bTog.className = `sq-action-btn station-compact-btn ${st.enabled ? 'active' : ''}`;
      bTog.innerHTML = `<div class="sq-action-ico">${getIcon('act_power_on')}</div><div class="sq-action-lbl">${st.enabled ? 'Выключить' : 'Включить'}</div>`;
      bTog.onclick = () => { st.enabled = !st.enabled; this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };
      sq.appendChild(bTog);
      const bCab = document.createElement('button'); bCab.className = 'sq-action-btn station-compact-btn';
      bCab.innerHTML = `<div class="sq-action-ico">${getIcon('cable')}</div><div class="sq-action-lbl">Кабель</div>`;
      bCab.onclick = () => { this.toggleInventory(false); this.h.onStartCableFromStation?.(st.id); };
      sq.appendChild(bCab);
      list.appendChild(sq);

      const sec = document.createElement('div'); sec.className = 'station-slots-section';
      sec.innerHTML = `
        <div class="station-slot-row" style="justify-content:space-around">
          <div class="station-slot-group"><div class="station-slot-lbl">Топливо (${fmtMass(st.fuelKg || 0, hasScales)} / ${maxF} кг)</div><div class="slot" data-slot-type="st-fuel" data-slot-id="st-fuel"></div></div>
          <div class="station-slot-group"><div class="station-slot-lbl">Зарядка ${chItem ? `(${chPct}%)` : ''}</div><div class="slot" data-slot-type="st-charge" data-slot-id="st-charge"></div></div>
        </div>
        <div class="subtext" style="text-align:center">Уголь, дрова, щепки или Топливо (до ${maxF} кг) • Слот зарядки EU.</div>
        <label class="rule-check"><input type="checkbox" id="st-gen-solar" ${st.ruleOffWhenSolarEnough ? 'checked' : ''}/> Стоп, если хватает солнца/кристаллов</label>
        <label class="rule-check"><input type="checkbox" id="st-gen-bat" ${st.ruleSmartBattery ? 'checked' : ''}/> Умный заряд АКБ (95% / 50%)</label>`;
      list.appendChild(sec);
      this.renderSlotItem(sec.querySelector('[data-slot-id="st-fuel"]'), st.slots.fuel, inv);
      this.renderSlotItem(sec.querySelector('[data-slot-id="st-charge"]'), chItem, inv);
      sec.querySelector('#st-gen-solar').onchange = (e) => { st.ruleOffWhenSolarEnough = e.target.checked; };
      sec.querySelector('#st-gen-bat').onchange = (e) => { st.ruleSmartBattery = e.target.checked; };
      return;
    }

    // Костёр / Печь (посуда: Железная кастрюля или Деревянная фляга)
    const maxF = def.fuelMaxKg || 20, isFurnace = Boolean(def.canSmelt);
    const pot = st.slots.pot, potDef = pot && CATALOG[pot.id], potL = pot?.waterLiters || 0, potMaxL = potDef?.maxLiters || 5;
    const potStr = potL <= 0.01 ? 'пусто' : pot.waterType === 'clean' ? '<span class="req-ok">чистая ✓</span>' : `<span style="color:#facc15">кипятится ${Math.min(99, Math.round(((pot.boilProgressMin || 0) / Math.max(1, pot.boilTargetMin || 15)) * 100))}%</span>`;
    const potExtra = potDef?.cannotRefill
      ? ' • <span class="req-miss">сломана!</span>'
      : potDef?.boilUsesMax
        ? ` • кип. ${pot.boilUsesLeft ?? potDef.boilUsesMax}/${potDef.boilUsesMax}`
        : '';
    const cs = this.currentStructures?.getFireCookingState?.(st) || { mode: 'idle' };
    const cookStatusMap = {
      dish: st.lit ? `<span class="req-ok">Готовится Блюдо: ${Math.min(99, Math.round(((st.dishProgressMin || 0) / 10) * 100))}%</span>` : '<span style="color:#7dd3fc">Блюдо готово к варке — разожгите огонь</span>',
      dish_wait_water: '<span style="color:#facc15">Блюдо ждёт кипячения воды в кастрюле...</span>',
      dish_no_space: '<span class="req-miss">Освободите слот «Готово» для Блюда!</span>',
      boil: st.lit ? '<span class="req-ok">Варится в кастрюле (вода испаряется)...</span>' : '<span style="color:#7dd3fc">Ингредиент для варки готов — разожгите огонь</span>',
      boil_wait_water: '<span style="color:#facc15">Варка ждёт кипячения воды в кастрюле...</span>',
      rice_needs_pot: '<span class="req-miss">Для варки риса нужна кастрюля с водой!</span>',
      potato_char: '<span style="color:#fb923c">Без кастрюли с водой картофель обуглится!</span>',
    };
    const cookStatusHtml = cookStatusMap[cs.mode] ? `<div class="subtext" style="text-align:center">${cookStatusMap[cs.mode]}</div>` : '';

    const sq = document.createElement('div'); sq.className = 'sq-action-grid';
    const bFire = document.createElement('button'); bFire.className = `sq-action-btn station-compact-btn ${st.lit ? 'active' : ''}`;
    bFire.innerHTML = `<div class="sq-action-ico">${getIcon(st.lit ? 'act_fire_off' : 'act_fire_on')}</div><div class="sq-action-lbl">${st.lit ? 'Потушить' : 'Разжечь'}</div>`;
    bFire.onclick = () => this.h.onToggleFireStation?.(st.id);
    sq.appendChild(bFire); list.appendChild(sq);

    const sec = document.createElement('div'); sec.className = 'station-slots-section';
    sec.innerHTML = `
      <div class="station-slot-row" style="justify-content:space-around">
        <div class="station-slot-group"><div class="station-slot-lbl">Топливо (${fmtMass(st.fuelKg || 0, hasScales)} / ${maxF} кг)</div><div class="slot" data-slot-type="st-fuel" data-slot-id="st-fuel"></div></div>
        <div class="station-slot-group"><div class="station-slot-lbl">Посуда (кастрюля / фляга)</div><div class="slot" data-slot-type="st-pot" data-slot-id="st-pot" title="Железная кастрюля (5 л) или Деревянная фляга (2 л, до 5 кипячений)"></div><div class="subtext">${pot ? `${potL.toFixed(1)}/${potMaxL} л (${potStr})${potExtra}` : 'нет посуды'}</div>${pot ? `<div class="st-btn-row" style="margin:2px 0 0"><button type="button" id="st-pot-pour" style="padding:3px 7px;font-size:11px" ${potDef?.cannotRefill ? 'disabled' : ''}>Налить</button><button type="button" id="st-pot-take" style="padding:3px 7px;font-size:11px" ${potL > 0.01 ? '' : 'disabled'}>Забрать воду</button></div>` : ''}</div>
      </div>
      <div class="station-io-grid">
        <div class="station-io-col"><div class="station-slot-lbl">${isFurnace ? 'Сырьё / Руда / Блюдо' : 'Сырьё / Блюдо'}</div><div class="station-io-slots" id="st-raw-slots"></div></div>
        <div class="station-io-arrow">→</div>
        <div class="station-io-col"><div class="station-slot-lbl">Готово</div><div class="station-io-slots" id="st-out-slots"></div></div>
      </div>
      ${cookStatusHtml}
      <div class="subtext" style="text-align:center">Жарка: 0.1 кг / 2 мин • Варка: рис/картофель + кастрюля с водой • Блюдо: основа + мясо/рыба + чист. вода (10 мин)${isFurnace ? ' • Плавка: руда + уголь' : ''}</div>`;
    list.appendChild(sec);
    this.renderSlotItem(sec.querySelector('[data-slot-id="st-fuel"]'), st.slots.fuel, inv);
    this.renderSlotItem(sec.querySelector('[data-slot-id="st-pot"]'), st.slots.pot, inv);
    if (pot) { sec.querySelector('#st-pot-pour').onclick = () => this.h.onPotPourIn?.(st.id); sec.querySelector('#st-pot-take').onclick = () => this.h.onPotTakeOut?.(st.id); }

    const rawBox = sec.querySelector('#st-raw-slots');
    for (let i = 0; i < (def.rawSlots || 2); i++) { const s = document.createElement('div'); s.className = 'slot'; s.dataset.slotType = 'st-raw'; s.dataset.slotId = `st-raw-${i}`; this.renderSlotItem(s, st.slots[`raw_${i}`], inv); rawBox.appendChild(s); }
    const outBox = sec.querySelector('#st-out-slots');
    for (let i = 0; i < (def.outSlots || 2); i++) { const s = document.createElement('div'); s.className = 'slot'; s.dataset.slotType = 'st-out'; s.dataset.slotId = `st-out-${i}`; this.renderSlotItem(s, st.slots[`out_${i}`], inv); outBox.appendChild(s); }

    const expFire = document.createElement('label'); expFire.className = 'rule-check'; expFire.style.justifyContent = 'center';
    expFire.innerHTML = `<input type="checkbox" ${st.exportToConveyor ? 'checked' : ''}/> Перемещать готовое на конвейер`;
    expFire.querySelector('input').onchange = (e) => { st.exportToConveyor = e.target.checked; };
    list.appendChild(expFire);
  }

  renderNearbyInRightPanel(inv, entries) {
    const list = $('recipe-list'); list.innerHTML = ''; list.className = 'nearby-panel-wrap';
    const head = document.createElement('div'); head.className = 'nearby-head-row';
    head.innerHTML = `<span class="subtext">Рядом (до ${(CONFIG.LOOT?.NEARBY_RANGE_M ?? 2.6).toFixed(1)} м): <b>${entries.length}</b></span><button type="button" class="craft-btn" id="btn-pickup-all-nearby" ${entries.length ? '' : 'disabled'}>Забрать всё</button>`;
    list.appendChild(head);
    head.querySelector('#btn-pickup-all-nearby').onclick = () => this.pickupAllNearby();
    if (!entries.length) {
      const h = document.createElement('div'); h.className = 'nearby-empty-box';
      h.textContent = 'Рядом нет предметов. Перетащите предмет в слот ниже, чтобы выбросить его.';
      list.appendChild(h);
    }
    const grid = document.createElement('div'); grid.className = 'nearby-slot-grid';
    const minSlots = entries.length ? 25 : 20;
    const totalSlots = Math.max(minSlots, Math.ceil((entries.length + 5) / 5) * 5);
    for (let i = 0; i < totalSlots; i++) {
      const s = document.createElement('div'); s.className = 'slot'; s.dataset.slotType = 'nearby'; s.dataset.slotId = `nearby-${i}`;
      if (entries[i]) this.renderSlotItem(s, entries[i].item, inv);
      grid.appendChild(s);
    }
    list.appendChild(grid);
  }

  pickupFromNearbySlot(nearbySlotId, wantAmount) {
    const player = this.currentPlayer, inv = player?.inventory, world = this.currentWorld;
    const entry = this.nearbyEntriesCache[Number(nearbySlotId.split('-')[1])];
    if (!inv || !world || !entry?.item) return;
    const src = entry.item, amt = Math.min(src.amount, Number(wantAmount));
    if (amt <= 0) return;
    if (!inv.isStackable(src.id)) {
      if (inv.addItem(src.id, 1, src.durability ?? null, src)) world.extractNearbyEntry(entry.dropId, entry.entryIndex, 1);
      else this.addLog('Нет свободных слотов!', 'warn');
    } else {
      const before = inv.getTotalAmount(src.id, true);
      inv.addItem(src.id, amt, null, src);
      const added = Number((inv.getTotalAmount(src.id, true) - before).toFixed(4));
      if (added > 0.0001) world.extractNearbyEntry(entry.dropId, entry.entryIndex, added);
      else this.addLog('Нет свободных слотов!', 'warn');
    }
    this.renderInventoryModal(player, this.currentResearch, this.currentLightLevel);
  }

  pickupAllNearby() {
    const player = this.currentPlayer, inv = player?.inventory, world = this.currentWorld;
    if (!inv || !world) return;
    const entries = world.getNearbyLootEntries(player.x, player.y);
    if (!entries.length) return;
    let pickedAny = false, missedAny = false;
    for (const entry of [...entries].sort((a, b) => (a.dropId === b.dropId ? b.entryIndex - a.entryIndex : 0))) {
      const src = entry.item;
      if (!src || src.amount <= 0) continue;
      if (!inv.isStackable(src.id)) {
        if (inv.addItem(src.id, 1, src.durability ?? null, src)) { world.extractNearbyEntry(entry.dropId, entry.entryIndex, 1); pickedAny = true; } else missedAny = true;
      } else {
        const before = inv.getTotalAmount(src.id, true);
        inv.addItem(src.id, src.amount, null, src);
        const added = Number((inv.getTotalAmount(src.id, true) - before).toFixed(4));
        if (added > 0.0001) { world.extractNearbyEntry(entry.dropId, entry.entryIndex, added); pickedAny = true; }
        if (added + 0.0005 < src.amount) missedAny = true;
      }
    }
    if (pickedAny && !missedAny) this.addLog('Все предметы поблизости подобраны.');
    else if (missedAny) this.addLog('Часть предметов осталась на земле — не хватило слотов.', 'warn');
    this.renderInventoryModal(player, this.currentResearch, this.currentLightLevel);
  }

  renderChestInRightPanel(inv) {
    const st = this.activeChest, def = STRUCTURE_DEFS[st.kind], hasScales = inv.hasSensor('scales');
    const maxWeightKg = st.dynamicMaxWeightKg || def.maxWeightKg || 150;
    const storageSlots = st.dynamicStorageSlots || def.storageSlots || 25;
    const cols = def.storageCols || 5, rows = Math.ceil(storageSlots / cols);
    const list = $('recipe-list'); list.innerHTML = ''; list.className = 'chest-panel-wrap';

    let chestW = 0;
    for (const obj of Object.values(st.slots)) if (obj) chestW += inv.getItemWeight(obj);

    const head = document.createElement('div'); head.className = 'subtext'; head.style.textAlign = 'center';
    let extraHtml = '';
    if (def.preservesTier) {
      const okPwr = Boolean(st.powered && st.enabled !== false), hasR = !def.reagentId || (st.reagentKg || 0) > 0.01;
      const tierLabels = {
        cold: 'Охлаждение (+2…+4°C): порча еды ×0.2 ✓',
        freeze: '❄ Заморозка (<0°C): 0% порчи еды ✓',
        cryo: '❄ Крио-камера: 0% порчи еды и редких биоматериалов ✓',
        all: 'Средовая стабилизация: 0% порчи всего ✓',
      };
      extraHtml = `<br>${(okPwr && hasR) ? `<span class="req-ok">${tierLabels[def.preservesTier] || 'Активно ✓'}</span>` : '<span class="req-miss">Нет EU/реагента — еда и биоматериалы портятся!</span>'}`;
      if (def.reagentId) extraHtml += ` • ${CATALOG[def.reagentId]?.name}: <b>${(st.reagentKg || 0).toFixed(1)}/${def.maxReagentKg} кг</b>`;
    }
    head.innerHTML = `Вместимость: <b>${fmtMass(chestW, hasScales)} / ${maxWeightKg} кг</b> (${cols}×${rows})${extraHtml}`;
    list.appendChild(head);

    if (def.preservesTier) {
      const row = document.createElement('div'); row.className = 'st-btn-row'; row.style.justifyContent = 'center';
      if (def.reagentId) {
        const bR = document.createElement('button'); bR.textContent = `+2 кг ${CATALOG[def.reagentId]?.name}`;
        bR.disabled = inv.getTotalAmount(def.reagentId, true) < 0.1 || (st.reagentKg || 0) >= (def.maxReagentKg || 10) - 0.05;
        bR.onclick = () => this.h.onRefuelStorageReagent?.(st.id);
        row.appendChild(bR);
      }
      const bC = document.createElement('button'); bC.textContent = 'Кабель (EU)';
      bC.onclick = () => { this.toggleInventory(false); this.h.onStartCableFromStation?.(st.id); };
      row.appendChild(bC);
      list.appendChild(row);
    }

    if (st.kind === 'research_capsule') {
      const capInfo = document.createElement('div'); capInfo.className = 'subtext'; capInfo.style.textAlign = 'center';
      const flStr = (st.capsuleFluidLiters || 0) > 0.02 ? ` • Бак трубы: <b>${st.capsuleFluidLiters.toFixed(1)} л (${st.capsuleFluidType})</b>` : '';
      capInfo.innerHTML = `Исследовательская капсула (обязательна для ПК/ИИ). Ресурсы уничтожаются пропорционально байтам.${flStr}`;
      list.appendChild(capInfo);
    }

    if (!def.isVehicle) {
      const expLbl = document.createElement('label'); expLbl.className = 'rule-check'; expLbl.style.justifyContent = 'center';
      expLbl.innerHTML = `<input type="checkbox" ${st.exportToConveyor ? 'checked' : ''}/> Перемещать на конвейер`;
      expLbl.querySelector('input').onchange = (e) => { st.exportToConveyor = e.target.checked; };
      list.appendChild(expLbl);
    }

    const grid = document.createElement('div'); grid.className = 'chest-slot-grid';
    grid.style.gridTemplateColumns = `repeat(${cols}, 56px)`;
    for (let i = 0; i < storageSlots; i++) {
      const s = document.createElement('div'); s.className = 'slot'; s.dataset.slotType = 'chest'; s.dataset.slotId = `chest-${i}`;
      this.renderSlotItem(s, st.slots[`s_${i}`], inv);
      grid.appendChild(s);
    }
    list.appendChild(grid);
  }

  renderCraftingTiles(inv, research, player = null) {
    const list = $('recipe-list'); list.innerHTML = '';
    const hidingDef = player?.isHidingInTent && player.hidingShelterKind ? STRUCTURE_DEFS[player.hidingShelterKind] : null;
    if (hidingDef && hidingDef.allowsCraftInside === false) {
      list.className = 'nearby-panel-wrap';
      list.innerHTML = `<div class="nearby-empty-box">Внутри «${hidingDef.name}» нельзя заниматься крафтом.<br>Выйдите (WASD) или используйте Палатку.</div>`;
      return;
    }

    list.className = 'recipe-grid';
    const allRecipes = REGISTRY.list('recipes');
    const unlocked = [], mystery = [];
    for (const r of allRecipes) {
      if (!this.creativeInstantCraft && (r.station === 'processor' || r.station === 'molecular')) continue;
      if (!this.creativeInstantCraft && r.station === 'workbench' && !this.workbenchMode) continue;
      if (!CATALOG[r.output]) continue;
      if (this.creativeInstantCraft || !research || research.isUnlocked(r.blueprintId)) unlocked.push(r);
      else if (this.workbenchMode) mystery.push(r);
    }

    const seenOutputs = new Set();
    for (const r of unlocked) {
      if (r.output === 'fiber') {
        if (seenOutputs.has('fiber')) continue;
        seenOutputs.add('fiber');
        const variants = unlocked.filter(x => x.output === 'fiber');
        const anyOk = this.creativeInstantCraft || variants.some(v => planCraft(v, 1, inv, research, this.workbenchMode, false).ok);
        const out = CATALOG['fiber'];
        const tile = document.createElement('div');
        tile.className = `craft-tile ${anyOk ? 'available' : 'unavailable'}`;
        tile.title = `${out.name} (из листьев или из хлопка)`;
        tile.innerHTML = `<div class="craft-tile-title">${out.name}</div><div class="craft-tile-ico">${getIcon(out.iconKey)}</div>`;
        tile.onclick = () => this.openCraftModal(variants[0], variants);
        list.appendChild(tile);
        continue;
      }
      const out = CATALOG[r.output];
      const plan = planCraft(r, 1, inv, research, this.workbenchMode, false);
      const mins = getRecipeMinutes(r, this.workbenchMode);
      const isBoosted = Boolean(this.workbenchMode && typeof r.workbenchMinutes === 'number' && r.workbenchMinutes < r.gameMinutes);
      const tile = document.createElement('div');
      tile.className = `craft-tile ${(this.creativeInstantCraft || plan.ok) ? 'available' : 'unavailable'}`;
      const subNote = plan.ok && plan.hasIntermediates ? ` • с промежуточным крафтом: ${plan.totalMinutes} мин` : '';
      tile.title = `${out.name} (${mins} мин)${isBoosted ? ' — ускорено на верстаке' : ''}${subNote}`;
      tile.innerHTML = `<div class="craft-tile-title">${out.name}${isBoosted ? ' ⚡' : ''}</div><div class="craft-tile-ico">${getIcon(out.iconKey)}</div>`;
      tile.onclick = () => this.openCraftModal(r);
      list.appendChild(tile);
    }
    for (const _r of mystery) {
      const unk = document.createElement('div'); unk.className = 'wb-mystery';
      unk.title = 'Неизученный чертёж (изучите на Исследовательском столе)'; unk.textContent = '???';
      list.appendChild(unk);
    }
  }

  setupCraftModalEvents() {
    const slider = $('cmodal-slider'), qtyIn = $('cmodal-qty');
    const applyQty = (val) => {
      const clean = Math.max(1, Math.min(Math.max(1, this.activeCraftMax), Math.floor(Number(val) || 1)));
      slider.value = clean; qtyIn.value = clean; this.refreshCraftModalReqs(clean);
    };
    slider.oninput = () => applyQty(slider.value); qtyIn.onchange = () => applyQty(qtyIn.value);
    $('cmodal-dec').onclick = () => applyQty(Number(qtyIn.value) - 1);
    $('cmodal-inc').onclick = () => applyQty(Number(qtyIn.value) + 1);
    $('cmodal-max').onclick = () => applyQty(Math.max(1, this.activeCraftMax));
    $('cmodal-cancel').onclick = () => this.closeCraftModal();
    $('cmodal-confirm').onclick = (e) => {
      e?.stopPropagation?.();
      if (!this.activeCraftRecipe) { this.addLog('Рецепт не выбран.', 'warn'); return; }
      if (this.activeCraftMax < 1) { this.addLog('Недостаточно ресурсов для крафта!', 'warn'); return; }
      const rawQty = parseInt($('cmodal-qty')?.value, 10) || parseInt($('cmodal-slider')?.value, 10) || 1;
      const count = Math.max(1, Math.min(this.activeCraftMax, rawQty));
      const recId = this.activeCraftRecipe.id;
      const wbMode = Boolean(this.workbenchMode);
      this.closeCraftModal();
      try {
        this.h.onCraft(recId, count, wbMode);
      } catch (err) {
        console.error('[CraftClickError]', err);
        this.addLog(`Ошибка запуска крафта: ${err?.message || err}`, 'danger');
      }
    };
  }

  ensureCraftVariantBox() {
    let vBox = $('cmodal-variant-btns');
    if (!vBox) {
      const actions = $('cmodal-confirm')?.parentElement;
      if (!actions) return null;
      vBox = document.createElement('div');
      vBox.id = 'cmodal-variant-btns';
      vBox.className = 'item-modal-actions hidden';
      vBox.style.cssText = 'gap:8px;margin-bottom:-4px;';
      actions.parentElement.insertBefore(vBox, actions);
    }
    return vBox;
  }

  openCraftModal(recipe, variants = null) {
    const inv = this.currentPlayer?.inventory;
    if (!inv) return;
    this.hideTooltip(); this.activeCraftRecipe = recipe; this.isCraftModalOpen = true;
    this.activeCraftVariants = (Array.isArray(variants) && variants.length > 1) ? variants : null;
    if (this.activeCraftVariants) {
      const maxes = this.activeCraftVariants.map(v => this.creativeInstantCraft ? 100 : getMaxCraftableCount(v, inv, this.currentResearch, this.workbenchMode, false));
      this.activeCraftMax = Math.max(0, ...maxes);
    } else {
      this.activeCraftMax = this.creativeInstantCraft ? 100 : getMaxCraftableCount(recipe, inv, this.currentResearch, this.workbenchMode, false);
    }

    const out = CATALOG[recipe.output];
    $('cmodal-ico').innerHTML = getIcon(out.iconKey);
    $('cmodal-title').textContent = (!this.activeCraftVariants && recipe.amount > 1) ? `${out.name} (×${recipe.amount} ${out.unit})` : out.name;
    $('cmodal-desc').textContent = out.desc || '';
    const maxS = Math.max(1, this.activeCraftMax);
    $('cmodal-slider').min = 1; $('cmodal-slider').max = maxS; $('cmodal-slider').value = 1;
    $('cmodal-qty').min = 1; $('cmodal-qty').max = maxS; $('cmodal-qty').value = 1;
    $('cmodal-confirm').classList.toggle('hidden', Boolean(this.activeCraftVariants));
    $('cmodal-confirm').disabled = this.activeCraftMax < 1;
    const vBox = this.ensureCraftVariantBox();
    if (vBox) vBox.classList.toggle('hidden', !this.activeCraftVariants);
    this.refreshCraftModalReqs(1);
    $('craft-modal-overlay').classList.remove('hidden');
  }

  refreshCraftModalReqs(qty) {
    const inv = this.currentPlayer?.inventory, r = this.activeCraftRecipe;
    if (!inv || !r) return;
    const hasScales = inv.hasSensor('scales'), box = $('cmodal-reqs'); box.innerHTML = '';

    if (this.activeCraftVariants) {
      const vBox = this.ensureCraftVariantBox();
      if (vBox) { vBox.innerHTML = ''; vBox.classList.remove('hidden'); }
      const isDark = this.currentLightLevel < CONFIG.DARKNESS_THRESHOLD;
      const vLabels = { fiber_from_leaf: 'Создать из листьев', fiber_from_cotton: 'Создать из хлопка' };
      for (const vr of this.activeCraftVariants) {
        const vMax = this.creativeInstantCraft ? 100 : getMaxCraftableCount(vr, inv, this.currentResearch, this.workbenchMode, false);
        const effQty = Math.max(1, Math.min(qty, Math.max(1, vMax)));
        const secHead = document.createElement('div');
        secHead.className = 'subtext';
        secHead.style.cssText = 'font-weight:700;color:#cbd5e1;margin-top:4px;border-top:1px solid rgba(148,163,184,0.16);padding-top:4px;';
        secHead.textContent = `${vLabels[vr.id] || vr.id} → ${Number((vr.amount * effQty).toFixed(2))} ${CATALOG[vr.output]?.unit || 'кг'}`;
        box.appendChild(secHead);
        for (const [ik, rq] of Object.entries(vr.ingredients)) {
          const dbIng = CATALOG[ik], have = inv.getTotalAmount(ik), need = Number((rq * effQty).toFixed(3));
          const row = document.createElement('div');
          row.className = `req-line ${(this.creativeInstantCraft || have + 0.0001 >= need) ? 'req-ok' : 'req-miss'}`;
          row.innerHTML = `<span>${dbIng.name}</span><span>${isDiscreteUnit(dbIng.unit) ? Math.floor(have) : fmtMass(have, hasScales)} / ${isDiscreteUnit(dbIng.unit) ? need : `${fmtKgShort(need)} ${dbIng.unit}`}</span>`;
          box.appendChild(row);
        }
        if (vBox) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn-confirm';
          btn.disabled = vMax < 1;
          btn.textContent = vLabels[vr.id] || `Создать (${vr.id})`;
          btn.onclick = (e) => {
            e?.stopPropagation?.();
            if (vMax < 1) return;
            const count = Math.max(1, Math.min(vMax, parseInt($('cmodal-qty')?.value, 10) || 1));
            const wbMode = Boolean(this.workbenchMode);
            this.closeCraftModal();
            try { this.h.onCraft(vr.id, count, wbMode); }
            catch (err) { console.error('[CraftClickError]', err); this.addLog(`Ошибка запуска крафта: ${err?.message || err}`, 'danger'); }
          };
          vBox.appendChild(btn);
        }
      }
      $('cmodal-time').innerHTML = this.creativeInstantCraft
        ? '<span style="color:#5eead4">Мгновенно (Творч. ⚡)</span>'
        : isDark ? '<span style="color:#facc15">Время зависит от сырья (темно ×2)</span>' : 'Время зависит от выбранного сырья';
      return;
    }

    const vBoxHide = $('cmodal-variant-btns');
    if (vBoxHide) vBoxHide.classList.add('hidden');
    $('cmodal-confirm')?.classList.remove('hidden');
    const plan = planCraft(r, qty, inv, this.currentResearch, this.workbenchMode, false);

    for (const [ik, rq] of Object.entries(r.ingredients)) {
      const dbIng = CATALOG[ik], have = inv.getTotalAmount(ik), need = Number((rq * qty).toFixed(3));
      const directOk = have + 0.0001 >= need;
      const viaInter = !directOk && plan.ok && (plan.craftedIntermediates[ik] || 0) > 0;
      const row = document.createElement('div');
      row.className = `req-line ${(directOk || viaInter) ? 'req-ok' : 'req-miss'}`;
      const haveTxt = isDiscreteUnit(dbIng.unit) ? `${Math.floor(have)} ${dbIng.unit}` : fmtMass(have, hasScales);
      const needTxt = isDiscreteUnit(dbIng.unit) ? `${need} ${dbIng.unit}` : `${fmtKgShort(need)} кг`;
      row.innerHTML = `<span>${dbIng.name}</span><span>${haveTxt} / ${needTxt}${viaInter ? ' (из сырья ✓)' : ''}</span>`;
      box.appendChild(row);
    }

    if (plan.ok && plan.hasIntermediates) {
      const chain = document.createElement('div');
      chain.className = 'craft-chain-note';
      const stepStr = plan.steps.map((s, idx) => `${idx + 1}. ${CATALOG[s.recipe.output]?.name || s.recipe.output} ×${s.count}`).join(' → ');
      chain.innerHTML = `<b>Очередь крафта:</b> ${stepStr}`;
      box.appendChild(chain);
    }

    const isDark = this.currentLightLevel < CONFIG.DARKNESS_THRESHOLD;
    const unitMin = getRecipeMinutes(r, this.workbenchMode);
    const isBoosted = Boolean(this.workbenchMode && typeof r.workbenchMinutes === 'number' && r.workbenchMinutes < r.gameMinutes);
    const baseMin = plan.ok ? plan.totalMinutes : Number((unitMin * qty).toFixed(2));
    const totalMin = Number((baseMin * (isDark ? 2 : 1)).toFixed(1));
    const roundedMin = totalMin >= 60 ? Math.round(totalMin) : totalMin;
    const hh = Math.floor(roundedMin / 60), mm = Math.round(roundedMin % 60);
    const tStr = hh > 0 ? (mm > 0 ? `${hh} ч ${mm} мин` : `${hh} ч`) : `${totalMin} мин`;
    const boostNote = isBoosted ? ' (верстак ⚡)' : '';
    $('cmodal-time').innerHTML = this.creativeInstantCraft
      ? '<span style="color:#5eead4">Мгновенно (Творч. ⚡)</span>'
      : isDark ? `<span style="color:#facc15">${tStr}${boostNote} (темно ×2)</span>` : `${tStr}${boostNote}`;
  }

  closeCraftModal() { this.isCraftModalOpen = false; this.activeCraftRecipe = null; $('craft-modal-overlay').classList.add('hidden'); }

  getStationSlotKey(slotId) {
    if (slotId === 'st-fuel') return 'fuel';
    if (slotId === 'st-pot') return 'pot';
    if (slotId === 'st-charge') return 'charge';
    if (slotId === 'st-comp-spoiled') return 'spoiled';
    if (slotId === 'st-comp-leaves') return 'leaves';
    if (slotId === 'st-comp-out') return 'out';
    if (slotId.startsWith('st-raw-')) return `raw_${slotId.split('-')[2]}`;
    if (slotId.startsWith('st-out-')) return `out_${slotId.split('-')[2]}`;
    return null;
  }

  getSlotObject(slotId) {
    const inv = this.currentPlayer?.inventory;
    if (!inv) return null;
    if (slotId.startsWith('chest-')) return this.activeChest?.slots[`s_${slotId.split('-')[1]}`] || null;
    if (slotId.startsWith('cap-')) {
      const capObj = this.activeCapsuleSlotId ? inv.slots[this.activeCapsuleSlotId] : null;
      return capObj?.capsuleSlots?.[`c_${slotId.split('-')[1]}`] || null;
    }
    if (slotId.startsWith('st-')) { const k = this.getStationSlotKey(slotId); return (k && this.activeStation?.slots[k]) || null; }
    if (slotId.startsWith('nearby-')) return this.nearbyEntriesCache[Number(slotId.split('-')[1])]?.item || null;
    return inv.slots[slotId] || null;
  }

  setSlotObject(slotId, val) {
    const inv = this.currentPlayer?.inventory;
    if (!inv) return;
    if (slotId.startsWith('chest-')) { const k = `s_${slotId.split('-')[1]}`; if (val) this.activeChest.slots[k] = val; else delete this.activeChest.slots[k]; }
    else if (slotId.startsWith('cap-')) {
      const capObj = this.activeCapsuleSlotId ? inv.slots[this.activeCapsuleSlotId] : null;
      if (!capObj) return;
      if (!capObj.capsuleSlots) capObj.capsuleSlots = {};
      const k = `c_${slotId.split('-')[1]}`;
      if (val) capObj.capsuleSlots[k] = val; else delete capObj.capsuleSlots[k];
    }
    else if (slotId.startsWith('st-')) { const k = this.getStationSlotKey(slotId); if (k && this.activeStation) { if (val) this.activeStation.slots[k] = val; else delete this.activeStation.slots[k]; this.currentStructures?.syncFuelFields?.(this.activeStation); } }
    else { if (val) inv.slots[slotId] = val; else delete inv.slots[slotId]; }
  }

  isItemAllowedInSlotType(itemId, slotType) {
    const db = CATALOG[itemId];
    if (!db) return false;
    if (['any', 'belt-quick', 'chest', 'nearby'].includes(slotType)) return true;
    if (slotType === 'cap') return Boolean(db.perishable || db.degradesTo);
    if (slotType === 'st-fuel') return Boolean(db.isFuel);
    if (slotType === 'st-pot') return Boolean((db.canBoilOnFire || db.isCookingWare) && !db.cannotRefill);
    if (slotType === 'st-charge') return Boolean(db.usesCharge || db.isPortableElectronic);
    if (slotType === 'st-comp-spoiled') return itemId === 'spoiled_food';
    if (slotType === 'st-comp-leaves') return itemId === 'leaves';
    if (slotType === 'st-raw') return Boolean(db.cookTo || db.canBoilInPot || db.isDishBase || db.isDishProtein || (Boolean(this.activeStation && STRUCTURE_DEFS[this.activeStation.kind]?.canSmelt) && db.smeltTo));
    if (slotType === 'st-out') return false;
    return db.type === slotType;
  }

  setupDragSystem() {
    document.addEventListener('mousedown', e => {
      if (!this.isModalOpen || this.isItemModalOpen || this.isCraftModalOpen) return;
      if (e.target.closest('#item-modal-overlay') || e.target.closest('#craft-modal-overlay') || e.target.closest('#action-modal-overlay')) return;
      const item = e.target.closest('#modal-inventory .item');
      if (!item || (e.button !== 0 && e.button !== 2)) return;
      const slotId = item.closest('.slot')?.dataset.slotId;
      if (e.button === 2 && e.ctrlKey && slotId && !(slotId.startsWith('chest-') || slotId.startsWith('st-') || slotId.startsWith('cap-') || slotId.startsWith('nearby-'))) {
        e.preventDefault();
        e.stopPropagation();
        this.h.onQuickEquipToggle?.(slotId);
        return;
      }
      this.dragBtn = e.button; this.dragStartX = e.clientX; this.dragStartY = e.clientY;
      this.currentDragSlot = slotId;
    });

    document.addEventListener('mousemove', e => {
      if (!this.currentDragSlot) return;
      if (!this.isDragging && (Math.abs(e.clientX - this.dragStartX) > 3 || Math.abs(e.clientY - this.dragStartY) > 3)) {
        this.isDragging = true;
        const orig = document.querySelector(`#modal-inventory [data-slot-id="${this.currentDragSlot}"] .item`);
        if (orig) { this.dragGhost = orig.cloneNode(true); this.dragGhost.classList.add('ghost'); document.body.appendChild(this.dragGhost); this.positionGhost(e); }
      }
      if (this.isDragging && this.dragGhost) {
        this.positionGhost(e);
        document.querySelectorAll('#modal-inventory .slot').forEach(s => s.classList.remove('drag-over'));
        const su = document.elementFromPoint(e.clientX, e.clientY)?.closest('#modal-inventory .slot');
        if (su && su.dataset.slotId !== this.currentDragSlot) su.classList.add('drag-over');
      }
    });

    document.addEventListener('mouseup', e => {
      if (!this.currentDragSlot) return;
      const inv = this.currentPlayer?.inventory;
      if (!this.isDragging) {
        if (this.dragBtn === 0) {
          if (this.currentDragSlot.startsWith('nearby-')) this.openItemModal('pickup', this.currentDragSlot);
          else if (!this.currentDragSlot.startsWith('chest-') && !this.currentDragSlot.startsWith('st-') && !this.currentDragSlot.startsWith('cap-')) this.openItemModal('drop', this.currentDragSlot);
        }
      } else {
        this.dragGhost?.remove(); this.dragGhost = null;
        const su = document.elementFromPoint(e.clientX, e.clientY)?.closest('#modal-inventory .slot');
        document.querySelectorAll('#modal-inventory .slot').forEach(s => s.classList.remove('drag-over'));
        if (su && inv && su.dataset.slotId !== this.currentDragSlot) {
          const targetId = su.dataset.slotId, srcObj = this.getSlotObject(this.currentDragSlot);
          if (srcObj) {
            const dbItem = CATALOG[srcObj.id], tType = su.dataset.slotType;
            let allowed = this.isItemAllowedInSlotType(srcObj.id, tType);
            const tgtObj = this.getSlotObject(targetId);
            if (allowed && tgtObj) {
              const sType = document.querySelector(`#modal-inventory [data-slot-id="${this.currentDragSlot}"]`)?.dataset.slotType;
              if (sType && !this.isItemAllowedInSlotType(tgtObj.id, sType) && !(tgtObj.id === srcObj.id && inv.isStackable(srcObj.id))) allowed = false;
            }
            if (allowed) {
              if (this.dragBtn === 0 || !inv.isStackable(srcObj.id) || (isDiscreteUnit(dbItem.unit) && srcObj.amount <= 1)) this.executeTransfer(this.currentDragSlot, targetId, srcObj.amount);
              else if (this.dragBtn === 2) this.openItemModal('move', this.currentDragSlot, targetId);
            }
          }
        }
      }
      this.isDragging = false; this.currentDragSlot = null;
    });
  }

  executeTransfer(sourceId, targetId, moveAmount) {
    const inv = this.currentPlayer?.inventory, player = this.currentPlayer, world = this.currentWorld;
    if (!inv || !player) return;
    const sCh = sourceId.startsWith('chest-'), tCh = targetId.startsWith('chest-');
    const sSt = sourceId.startsWith('st-'), tSt = targetId.startsWith('st-');
    const sNb = sourceId.startsWith('nearby-'), tNb = targetId.startsWith('nearby-');
    const sCap = sourceId.startsWith('cap-'), tCap = targetId.startsWith('cap-');
    if (sNb && tNb) return;

    if (!sCh && !tCh && !sSt && !tSt && !sNb && !tNb && !sCap && !tCap) {
      const res = inv.moveSlot(sourceId, targetId, moveAmount);
      if (!res.ok && res.error) this.addLog(res.error, 'warn');
      else if (this.activeCapsuleSlotId === sourceId) this.activeCapsuleSlotId = targetId;
      else if (this.activeCapsuleSlotId === targetId) this.activeCapsuleSlotId = sourceId;
      this.renderInventoryModal(player, this.currentResearch, this.currentLightLevel);
      return;
    }

    const srcObj = this.getSlotObject(sourceId), tgtObj = this.getSlotObject(targetId);
    if (!srcObj) return;
    moveAmount = Math.min(srcObj.amount, Number(moveAmount));
    if (moveAmount <= 0) return;
    const canStack = inv.isStackable(srcObj.id);
    const sPlayer = !(sCh || sSt || sNb || sCap), tPlayer = !(tCh || tSt || tNb || tCap);
    if (sPlayer && !tPlayer) {
      const remChk = inv.canRemoveLiquidBioContainer(sourceId, moveAmount);
      if (!remChk.ok) { this.addLog(remChk.error, 'warn'); return; }
    }
    if (!sPlayer && tPlayer && CATALOG[srcObj.id]?.requiresContainer && !inv.creativeNoOverload) {
      const maxFit = inv.getMaxAmountForWeight(srcObj.id, moveAmount, inv.getLiquidBioCapacityKg(), inv.getStoredLiquidBioWeightKg());
      if (maxFit <= 0.0005) { this.addLog(inv.canHoldAdditionalLiquidBio(srcObj.id, moveAmount).error, 'warn'); return; }
      moveAmount = maxFit;
    }

    if (tNb && !sNb) {
      if (!world) return;
      const movingAll = Math.abs(moveAmount - srcObj.amount) < 0.0005, ext = { ...srcObj, amount: Number(moveAmount.toFixed(4)) };
      if (movingAll) {
        this.setSlotObject(sourceId, null);
        if (this.activeCapsuleSlotId === sourceId) this.activeCapsuleSlotId = null;
      } else {
        srcObj.amount = Number((srcObj.amount - moveAmount).toFixed(4));
        if (sSt) this.currentStructures?.syncFuelFields?.(this.activeStation);
      }
      world.addOrMergeNearbyLooseItem(player.x, player.y, ext, this.currentTime?.totalGameHours ?? 0, canStack);
      this.renderInventoryModal(player, this.currentResearch, this.currentLightLevel);
      return;
    }

    let effAmt = moveAmount;
    if (tCh && !sCh) {
      const st = this.activeChest, stDef = st && STRUCTURE_DEFS[st.kind];
      if (!stDef) return;
      const maxCapKg = st.dynamicMaxWeightKg || stDef.maxWeightKg || 150;
      let chestW = 0; for (const o of Object.values(st.slots)) if (o) chestW += inv.getItemWeight(o);
      const swapOutW = (tgtObj && !(tgtObj.id === srcObj.id && canStack)) ? inv.getItemWeight(tgtObj) : 0;
      if (canStack && (!tgtObj || tgtObj.id === srcObj.id)) {
        effAmt = inv.getMaxAmountForWeight(srcObj.id, moveAmount, maxCapKg, chestW);
        if (effAmt <= 0.0005) { this.addLog(`Хранилище переполнено (макс. ${maxCapKg} кг)!`, 'warn'); return; }
      } else if (chestW + inv.getItemWeight(srcObj) - swapOutW > maxCapKg + 0.0005) {
        this.addLog(`Предмет не помещается (макс. ${maxCapKg} кг)!`, 'warn'); return;
      }
    }
    if (tCap && !sCap) {
      const capObj = this.activeCapsuleSlotId ? inv.slots[this.activeCapsuleSlotId] : null;
      const capDef = capObj && CATALOG[capObj.id];
      if (!capObj || !capDef) return;
      const maxCapKg = capDef.capsuleMaxKg || 12;
      const capW = inv.getCapsuleContentsWeight(capObj);
      const swapOutW = (tgtObj && !(tgtObj.id === srcObj.id && canStack)) ? inv.getItemWeight(tgtObj) : 0;
      if (canStack && (!tgtObj || tgtObj.id === srcObj.id)) {
        effAmt = inv.getMaxAmountForWeight(srcObj.id, moveAmount, maxCapKg, capW);
        if (effAmt <= 0.0005) { this.addLog(`Замораживающая капсула полна (макс. ${maxCapKg} кг)!`, 'warn'); return; }
      } else if (capW + inv.getItemWeight(srcObj) - swapOutW > maxCapKg + 0.0005) {
        this.addLog(`Не помещается в капсулу (макс. ${maxCapKg} кг)!`, 'warn'); return;
      }
    }
    if (targetId === 'st-fuel' && this.activeStation) {
      const maxF = STRUCTURE_DEFS[this.activeStation.kind]?.fuelMaxKg || 20;
      effAmt = inv.getMaxAmountForWeight(srcObj.id, moveAmount, maxF, (!tgtObj || tgtObj.id === srcObj.id) ? (tgtObj?.amount || 0) : 0);
      if (effAmt <= 0.0005) { this.addLog(`Слот топлива полон (макс. ${maxF} кг)!`, 'warn'); return; }
    }

    const movingAll = Math.abs(effAmt - srcObj.amount) < 0.0005;
    if (sNb && !tNb) {
      if (!world) return;
      const entry = this.nearbyEntriesCache[Number(sourceId.split('-')[1])];
      if (!entry || (!movingAll && tgtObj && !(tgtObj.id === srcObj.id && canStack))) return;
      const ext = world.extractNearbyEntry(entry.dropId, entry.entryIndex, effAmt);
      if (!ext) return;
      if (!tgtObj) this.setSlotObject(targetId, ext);
      else if (tgtObj.id === ext.id && canStack) {
        mergeStackSpoil(tgtObj, ext.amount, ext.spoilPct || 0);
        tgtObj.amount = Number((tgtObj.amount + ext.amount).toFixed(4));
        if (tSt) this.currentStructures?.syncFuelFields?.(this.activeStation);
      }
      else if (movingAll) { const prev = { ...tgtObj }; this.setSlotObject(targetId, ext); world.addOrMergeNearbyLooseItem(player.x, player.y, prev, this.currentTime?.totalGameHours ?? 0, inv.isStackable(prev.id)); }
      this.renderInventoryModal(player, this.currentResearch, this.currentLightLevel);
      return;
    }

    if (movingAll) {
      if (!tgtObj) {
        this.setSlotObject(targetId, srcObj);
        this.setSlotObject(sourceId, null);
        if (this.activeCapsuleSlotId === sourceId) this.activeCapsuleSlotId = null;
      } else if (tgtObj.id === srcObj.id && canStack) {
        mergeStackSpoil(tgtObj, srcObj.amount, srcObj.spoilPct || 0);
        tgtObj.amount = Number((tgtObj.amount + srcObj.amount).toFixed(4));
        this.setSlotObject(sourceId, null);
      } else {
        this.setSlotObject(targetId, srcObj);
        this.setSlotObject(sourceId, tgtObj);
        if (this.activeCapsuleSlotId === sourceId) this.activeCapsuleSlotId = null;
      }
    } else if (canStack) {
      if (!tgtObj) {
        srcObj.amount = Number((srcObj.amount - effAmt).toFixed(4));
        const split = { id: srcObj.id, amount: Number(effAmt.toFixed(4)) };
        if (srcObj.spoilPct) split.spoilPct = srcObj.spoilPct;
        if (srcObj.radLevel) split.radLevel = srcObj.radLevel;
        this.setSlotObject(targetId, split);
      } else if (tgtObj.id === srcObj.id) {
        mergeStackSpoil(tgtObj, effAmt, srcObj.spoilPct || 0);
        srcObj.amount = Number((srcObj.amount - effAmt).toFixed(4));
        tgtObj.amount = Number((tgtObj.amount + effAmt).toFixed(4));
      } else this.addLog('Нельзя разделить в занятый слот!', 'warn');
    }
    if (sSt || tSt) this.currentStructures?.syncFuelFields?.(this.activeStation);
    this.renderInventoryModal(player, this.currentResearch, this.currentLightLevel);
  }

  positionGhost(e) { if (this.dragGhost) { this.dragGhost.style.left = `${e.clientX - 24}px`; this.dragGhost.style.top = `${e.clientY - 24}px`; } }

  getModalSelectedAmount() {
    const sl = $('imodal-slider');
    return this.modalApproxStops ? this.modalApproxStops[Math.max(0, Math.min(this.modalApproxStops.length - 1, Math.round(Number(sl.value))))] : (parseFloat(sl.value) || 0);
  }

  setupItemModalEvents() {
    const slider = $('imodal-slider'), input = $('imodal-input');
    slider.oninput = () => this.syncInputWithSlider(); input.onchange = () => this.syncSliderWithInput();
    $('imodal-unit-toggle').onclick = () => { if (this.modalApproxStops) return; this.userPrefUnit = this.userPrefUnit === 'кг' ? 'г' : 'кг'; $('imodal-unit-toggle').textContent = this.userPrefUnit; this.syncInputWithSlider(); };

    document.querySelectorAll('#item-modal-overlay [data-frac]').forEach(btn => {
      btn.onclick = () => {
        const obj = this.getSlotObject(this.modalSourceSlot);
        if (!obj) return;
        const frac = Number(btn.dataset.frac);
        if (this.modalApproxStops) {
          if (frac >= 0.999) slider.value = this.modalApproxStops.length - 1;
          else {
            const target = obj.amount * frac; let bestI = 0, bestD = Infinity;
            this.modalApproxStops.forEach((v, i) => { const d = Math.abs(v - target); if (d < bestD) { bestD = d; bestI = i; } });
            slider.value = bestI;
          }
        } else {
          let val = obj.amount * frac;
          if (isDiscreteUnit(CATALOG[obj.id].unit)) val = Math.max(1, Math.floor(val));
          slider.value = val;
        }
        this.syncInputWithSlider();
      };
    });

    $('imodal-cancel').onclick = () => this.closeItemModal();
    $('imodal-confirm').onclick = () => {
      const val = this.getModalSelectedAmount();
      if (val > 0) {
        if (this.modalMode === 'drop') this.h.onDropFromSlot(this.modalSourceSlot, val);
        else if (this.modalMode === 'move') this.executeTransfer(this.modalSourceSlot, this.modalTargetSlot, val);
        else if (this.modalMode === 'pickup') this.pickupFromNearbySlot(this.modalSourceSlot, val);
      }
      this.closeItemModal();
    };
    $('imodal-eat-selected').onclick = () => { const val = this.getModalSelectedAmount(); if (val > 0) { this.h.onEatFromSlot(this.modalSourceSlot, val, false); this.closeItemModal(); } };
  }

  refreshDismantleButtonLabel() {
    const btn = $('imodal-dismantle-btn');
    const inv = this.currentPlayer?.inventory;
    const obj = this.getSlotObject(this.modalSourceSlot);
    if (!btn || !inv || !obj) return;
    const db = CATALOG[obj.id];
    const amt = isDiscreteUnit(db.unit) ? Math.max(1, Math.floor(this.getModalSelectedAmount())) : this.getModalSelectedAmount();
    const yields = amt > 0 ? inv.getItemDismantleYields(obj.id, amt) : null;
    if (!yields) {
      btn.disabled = true;
      btn.textContent = 'Разобрать (мало кол-ва)';
      return;
    }
    btn.disabled = false;
    const str = Object.entries(yields)
      .map(([k, v]) => `${v} ${CATALOG[k]?.unit || ''} ${CATALOG[k]?.name?.toLowerCase() || k}`)
      .join(', ');
    btn.textContent = `Разобрать (→ ${str})`;
  }

  openItemModal(mode, sourceId, targetId = null) {
    const inv = this.currentPlayer?.inventory, obj = this.getSlotObject(sourceId);
    if (!obj || !inv) return;
    this.hideTooltip(); this.modalMode = mode; this.modalSourceSlot = sourceId; this.modalTargetSlot = targetId; this.isItemModalOpen = true;

    const db = CATALOG[obj.id], hasScales = inv.hasSensor('scales');
    $('imodal-title').textContent = ((db.isDish || db.isCanned) && obj.dishName) ? obj.dishName : db.name;
    $('imodal-desc').textContent = mode === 'drop' ? (db.desc || '') : mode === 'pickup' ? `${db.desc || ''} Выберите сколько подобрать:` : 'Выберите сколько переместить:';

    const meta = $('imodal-meta');
    if (obj.maxDurability) { meta.textContent = `Прочность: ${obj.durability} / ${obj.maxDurability}`; meta.classList.remove('hidden'); }
    else if (db.isFreezeCapsule) {
      const capW = inv.getCapsuleContentsWeight(obj);
      const euPct = Math.round(((obj.chargeEu ?? db.maxChargeEu) / db.maxChargeEu) * 100);
      meta.textContent = `Внутри: ${capW.toFixed(1)}/${db.capsuleMaxKg} кг • EU: ${euPct}% • Хладагент: ${Math.round(obj.coolantCharge ?? 100)}%`;
      meta.classList.remove('hidden');
    }
    else if (db.usesFilter) { meta.textContent = `Заряд фильтра: ${Math.round(obj.filterCharge ?? 0)}%`; meta.classList.remove('hidden'); }
    else if (db.usesCharge) { meta.textContent = `Заряд EU: ${Math.round(((obj.chargeEu ?? db.maxChargeEu) / db.maxChargeEu) * 100)}%`; meta.classList.remove('hidden'); }
    else if (inv.hasSensor('geiger') && (obj.radLevel || 0) > 0) { meta.textContent = `☢ Радиация: ${obj.radLevel} (нужна Станция дезактивации)`; meta.classList.remove('hidden'); }
    else if (db.isDish) {
      const fresh = Math.max(0, Math.min(100, Math.round(100 - (obj.spoilPct || 0))));
      meta.textContent = `+${obj.dishKcal ?? db.defaultKcal ?? 1200} ккал • +${obj.dishMl ?? db.defaultMl ?? 300} мл воды • Свежесть: ${fresh}% (4 сут / 14 сут в холодильнике)`;
      meta.classList.remove('hidden');
    }
    else if (db.perishable || db.degradesTo) {
      const fresh = Math.max(0, Math.min(100, Math.round(100 - (obj.spoilPct || 0))));
      meta.textContent = `${db.perishable ? 'Свежесть' : 'Сохранность'}: ${fresh}% (баз. срок: ${db.spoilHours || 72} ч при +20°C)`;
      meta.classList.remove('hidden');
    }
    else if (db.isLiquidContainer) {
      const l = obj.waterLiters || 0;
      const wTxt = l > 0.01 ? `Внутри: ${l.toFixed(2)} / ${db.maxLiters} л (${obj.waterType === 'clean' ? 'Чистая вода' : 'ГРЯЗНАЯ — кипятить!'})` : `Пустая (${db.maxLiters} л)`;
      const extraTxt = db.cannotRefill
        ? ' • Сломана (набор воды невозможен)'
        : db.boilUsesMax
          ? ` • Кипячений: ${obj.boilUsesLeft ?? db.boilUsesMax}/${db.boilUsesMax}`
          : '';
      meta.textContent = wTxt + extraTxt;
      meta.classList.remove('hidden');
    } else meta.classList.add('hidden');

    const extra = $('imodal-extra-actions'); extra.innerHTML = '';
    $('imodal-eat-selected').classList.add('hidden');

    if (mode === 'drop') {
      if (db.isFreezeCapsule) {
        const bOpen = document.createElement('button'); bOpen.textContent = 'Открыть капсулу ❄';
        bOpen.onclick = () => {
          this.activeCapsuleSlotId = sourceId;
          this.rightTab = 'primary';
          this.closeItemModal();
          this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel);
        };
        extra.appendChild(bOpen);
        const bTog = document.createElement('button'); bTog.textContent = obj.active === false ? 'Вкл. заморозку' : 'Выкл. заморозку';
        bTog.onclick = () => {
          obj.active = obj.active === false;
          this.closeItemModal();
          this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel);
        };
        extra.appendChild(bTog);
      }
      if (db.isOxygenTank && obj.hoseDamaged) {
        const bFix = document.createElement('button'); bFix.className = 'warn-btn';
        bFix.textContent = 'Починить шланг (полимеры / верёвка)';
        bFix.onclick = () => { this.h.onRepairO2Hose?.(sourceId); this.closeItemModal(); };
        extra.appendChild(bFix);
      }
      if (db.eat) {
        if (db.isDish || db.isCanned) {
          const b = document.createElement('button');
          if (db.isCanned && obj.lidBurst) { b.disabled = true; b.textContent = 'Крышка лопнула!'; }
          else { b.textContent = 'Съесть целиком'; b.onclick = () => { this.h.onEatFromSlot(sourceId, 1, false); this.closeItemModal(); }; }
          extra.appendChild(b);
          if (db.isDish && this.currentResearch?.isUnlocked('bp_canning')) {
            const bCan = document.createElement('button');
            bCan.textContent = 'Законсервировать (0.2 железо, 0.05 соль)';
            bCan.disabled = !inv.hasIngredients({ iron_ingot: 0.2, salt: 0.05 });
            bCan.onclick = () => { this.h.onCanDish?.(sourceId); this.closeItemModal(); };
            extra.appendChild(bCan);
          }
        } else {
          const drinkOnly = Boolean(!db.eat.kcalPerKg && db.eat.mlPerKg);
          const b = document.createElement('button'); b.className = db.eat.toxPerKg ? 'warn-btn' : '';
          b.textContent = drinkOnly ? 'Выпить максимум' : (db.eat.toxPerKg ? 'Съесть максимум (ЯД!)' : 'Съесть максимум');
          b.onclick = () => { this.h.onEatFromSlot(sourceId, obj.amount, true); this.closeItemModal(); };
          extra.appendChild(b);
          $('imodal-eat-selected').textContent = drinkOnly ? 'Выпить' : 'Съесть';
          $('imodal-eat-selected').classList.remove('hidden');
        }
      }
      if (db.isLiquidContainer && (obj.waterLiters || 0) > 0.01) {
        const bD = document.createElement('button'); bD.className = obj.waterType === 'dirty' ? 'warn-btn' : '';
        bD.textContent = obj.waterType === 'dirty' ? 'Выпить (ГРЯЗНАЯ!)' : 'Выпить максимум';
        bD.onclick = () => { this.h.onDrinkFlask(sourceId); this.closeItemModal(); }; extra.appendChild(bD);
        const bP = document.createElement('button'); bP.className = 'warn-btn'; bP.textContent = 'Вылить воду';
        bP.onclick = () => { this.h.onEmptyFlask(sourceId); this.closeItemModal(); }; extra.appendChild(bP);
      }
      if (db.placeableStructure) {
        const bPl = document.createElement('button'); bPl.textContent = 'Разложить на земле';
        bPl.onclick = () => { this.closeItemModal(); this.h.onPlacePortableStart?.(sourceId, db.placeableStructure); }; extra.appendChild(bPl);
      }
      if (db.isFlashlight) {
        const bFl = document.createElement('button'); bFl.textContent = obj.active ? 'Выключить фонарик' : 'Включить фонарик';
        bFl.onclick = () => { this.h.onToggleFlashlight?.(sourceId); this.closeItemModal(); }; extra.appendChild(bFl);
      }
      if (db.usesBulletAmmo) {
        const order = ['ammo_std', 'ammo_ap', 'ammo_hp'], cur = obj.ammoPref || 'ammo_std';
        const bAm = document.createElement('button'); bAm.textContent = `Патроны: ${CATALOG[cur]?.name || cur}`;
        bAm.onclick = () => { obj.ammoPref = order[(order.indexOf(cur) + 1) % order.length]; this.addLog(`${db.name}: выбраны «${CATALOG[obj.ammoPref].name}».`); this.closeItemModal(); this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };
        extra.appendChild(bAm);
      }
      if (db.healHp || db.cureTox || db.cureAcid || db.cureRad) {
        const bM = document.createElement('button'); bM.textContent = `Применить (${db.cureRad ? `-${db.cureRad} рад.` : db.healHp ? `+${db.healHp} HP` : 'лечение'})`;
        bM.onclick = () => { this.h.onUseMedicine?.(sourceId); this.closeItemModal(); }; extra.appendChild(bM);
      }
      if (db.usesFilter) {
        const bF = document.createElement('button'); bF.textContent = `Заменить фильтр (${Math.floor(inv.getTotalAmount('air_filter', true))} шт)`;
        bF.disabled = inv.getTotalAmount('air_filter', true) < 1 || (obj.filterCharge ?? 0) >= 99;
        bF.onclick = () => { if (inv.refillGasMask(sourceId)) this.addLog('Фильтр заменён (100%).'); this.closeItemModal(); this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };
        extra.appendChild(bF);
      }
      if (db.usesCoolant) {
        const bC = document.createElement('button'); bC.textContent = `Заправить хладагентом (${Math.round(obj.coolantCharge ?? 100)}%)`;
        bC.disabled = inv.getTotalAmount('coolant', true) < 0.5 || (obj.coolantCharge ?? 100) >= 99;
        bC.onclick = () => { if (inv.consumeAmount('coolant', 0.5, true)) { obj.coolantCharge = 100; this.addLog(`${db.name} заправлен Хладагентом (100%).`); } this.closeItemModal(); this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel); };
        extra.appendChild(bC);
      }
      if (db.plantable) {
        if (db.plantCrop) {
          const crop = REGISTRY.get('crops', db.plantCrop);
          if (crop) {
            const bp = document.createElement('button'); bp.textContent = `Посадить: ${crop.name}`;
            bp.onclick = () => { this.closeItemModal(); this.h.onPlantSproutStart(sourceId, crop.id, obj.id, true); };
            extra.appendChild(bp);
          }
        } else {
          for (const sp of (db.plantSpecies ? [REGISTRY.get('bushSpecies', db.plantSpecies)].filter(Boolean) : REGISTRY.list('bushSpecies'))) {
            const bp = document.createElement('button'); bp.textContent = `Посадить: ${sp.name}`;
            bp.onclick = () => { this.closeItemModal(); this.h.onPlantSproutStart(sourceId, sp.id, obj.id, false); }; extra.appendChild(bp);
          }
        }
      }
      if (obj.maxDurability && obj.durability < obj.maxDurability) {
        const br = document.createElement('button');
        br.textContent = `Починить (${Object.entries(db.repair || {}).map(([k, q]) => `${q} ${CATALOG[k].unit} ${CATALOG[k].name.toLowerCase()}`).join(', ')})`;
        br.disabled = !inv.canRepair(obj);
        br.onclick = () => { this.h.onRepairSlot(sourceId); this.closeItemModal(); }; extra.appendChild(br);
      }
      if (inv.getItemDismantleYields(obj.id, obj.amount)) {
        const bDis = document.createElement('button');
        bDis.className = 'warn-btn';
        bDis.id = 'imodal-dismantle-btn';
        bDis.onclick = () => {
          const amt = isDiscreteUnit(db.unit) ? Math.max(1, Math.floor(this.getModalSelectedAmount())) : this.getModalSelectedAmount();
          if (amt <= 0) return;
          if (this.h.onDismantleFromSlot) {
            this.h.onDismantleFromSlot(sourceId, amt);
          } else {
            const res = inv.dismantleSlotItem(sourceId, amt);
            if (res?.ok) {
              const txt = Object.entries(res.yields).map(([k, v]) => `+${v} ${CATALOG[k]?.unit || ''} ${CATALOG[k]?.name || k}`).join(', ');
              this.addLog(`Разобрано (${db.name}): ${txt}.`);
              this.renderInventoryModal(this.currentPlayer, this.currentResearch, this.currentLightLevel);
            }
          }
          this.closeItemModal();
        };
        extra.appendChild(bDis);
      }
    }
    extra.classList.toggle('hidden', !extra.children.length);

    const slider = $('imodal-slider'), input = $('imodal-input'), toggleBtn = $('imodal-unit-toggle'), unitLabel = $('imodal-unit-label');
    if (db.unit === 'кг' && !hasScales) {
      this.modalApproxStops = buildApproxStops(obj.amount);
      slider.min = 0; slider.max = this.modalApproxStops.length - 1; slider.step = 1; slider.value = this.modalApproxStops.length - 1;
      input.type = 'text'; input.readOnly = true; toggleBtn.style.display = 'none'; unitLabel.style.display = 'block'; unitLabel.textContent = '≈';
    } else {
      this.modalApproxStops = null;
      slider.min = 0; slider.max = obj.amount; slider.step = db.unit === 'кг' ? 0.001 : 1; slider.value = obj.amount;
      input.type = 'number'; input.readOnly = false;
      if (isDiscreteUnit(db.unit)) { toggleBtn.style.display = 'none'; unitLabel.style.display = 'block'; unitLabel.textContent = db.unit; }
      else { toggleBtn.style.display = 'block'; unitLabel.style.display = 'none'; toggleBtn.textContent = this.userPrefUnit; }
    }
    $('imodal-confirm').textContent = mode === 'drop' ? 'Выбросить' : mode === 'pickup' ? 'Подобрать' : 'Переместить';
    this.syncInputWithSlider();
    $('item-modal-overlay').classList.remove('hidden');
  }

  closeItemModal() { this.isItemModalOpen = false; this.modalApproxStops = null; $('item-modal-overlay').classList.add('hidden'); }

  syncInputWithSlider() {
    const obj = this.getSlotObject(this.modalSourceSlot);
    if (!obj) return;
    const input = $('imodal-input');
    if (this.modalApproxStops) {
      const idx = Math.round(Number($('imodal-slider').value)), val = this.modalApproxStops[idx] ?? 0;
      input.value = (idx === this.modalApproxStops.length - 1 && val > 0) ? `Всё (${formatApproxWeight(val)})` : formatApproxWeight(val);
      this.refreshDismantleButtonLabel();
      return;
    }
    const val = parseFloat($('imodal-slider').value) || 0, db = CATALOG[obj.id];
    input.value = isDiscreteUnit(db.unit) ? Math.round(val) : (this.userPrefUnit === 'г' ? Math.round(val * 1000) : val.toFixed(3));
    this.refreshDismantleButtonLabel();
  }

  syncSliderWithInput() {
    if (this.modalApproxStops) return;
    const obj = this.getSlotObject(this.modalSourceSlot);
    if (!obj) return;
    let val = parseFloat($('imodal-input').value);
    if (isNaN(val)) val = 0;
    if (CATALOG[obj.id].unit === 'кг' && this.userPrefUnit === 'г') val /= 1000;
    $('imodal-slider').value = Math.max(0, Math.min(obj.amount, val));
    this.syncInputWithSlider();
  }
}