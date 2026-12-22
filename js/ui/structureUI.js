import { REGISTRY } from '../registry.js';
import { CONFIG, CATALOG } from '../config.js';
import { STRUCTURE_DEFS, getDomeUpgradeDef, getDomeAreaStats, getBarrelUpgradeDef, getWaterTankMaxLiters } from '../structures.js';
import { CPU_SPECS, COOLING_UPGRADES, formatBytes, formatHz } from '../research.js';
import { ResearchTreeUI } from './researchTreeUI.js';
import { WindowManager } from './windowManager.js';
import { planCraft } from '../systems/craftPlanner.js';
import { COMPOST_KG_PER_PLANT } from '../systems/areaActions.js';
import { getIcon } from '../icons.js';

const $ = id => document.getElementById(id);
const fmtKg = w => w >= 1 ? w.toFixed(1) : Number(w.toFixed(2)).toString();
const fmtHours = h => {
  const mins = Math.round(h * 60), hh = Math.floor(mins / 60), mm = mins % 60;
  return hh === 0 ? `${mm} мин` : mm ? `${hh} ч ${mm} мин` : `${hh} ч`;
};

const BUILD_CATEGORIES = [
  { id: 'all',        label: 'Все' },
  { id: 'survival',   label: 'Выживание' },
  { id: 'storage',    label: 'Хранение' },
  { id: 'stations',   label: 'Станции' },
  { id: 'energy',     label: 'Энергетика' },
  { id: 'base',       label: 'База и Био' },
  { id: 'automation', label: 'Автоматизация' },
  { id: 'transport',  label: 'Транспорт' },
];

const STRUCT_CATEGORY_MAP = {
  campfire: 'survival', wood_canopy: 'survival', hut: 'survival', stone_windbreak: 'survival', tent: 'survival', survival_pod: 'survival', cryo_pod: 'survival', compost_bin: 'survival',
  chest: 'storage', wooden_barrel: 'storage', metal_cistern: 'storage', large_chest: 'storage', fridge: 'storage', freezer: 'storage', cryo_vault: 'storage', env_vault: 'storage', lead_chest: 'storage', decon_station: 'storage',
  research_table: 'stations', workbench: 'stations', furnace: 'stations', advanced_research_table: 'stations', research_computer: 'stations', research_capsule: 'stations', server_rack: 'stations', processor_station: 'stations', weapon_bench: 'stations', auto_doc: 'stations', quantum_beacon: 'stations',
  solar_panel: 'energy', coal_generator: 'energy', battery: 'energy', electric_lamp: 'energy', uv_lamp: 'energy', crystal_generator: 'energy',
  dome: 'base', composite_dome: 'base', oxygen_station: 'base', hydroponic_box: 'base', bio_container: 'base', crystal_chamber: 'base',
  auto_drill: 'automation', offshore_pump: 'automation', water_purifier: 'automation', pumpjack: 'automation', oil_refinery: 'automation', bio_extractor: 'automation',
  rover: 'transport', drone: 'transport', rocket_pad: 'transport', landing_beacon: 'transport',
};

function makeSquareBtn({ iconKey, label, active = false, danger = false, disabled = false, title = '', onClick }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `sq-action-btn ${active ? 'active' : ''} ${danger ? 'danger' : ''}`;
  btn.disabled = Boolean(disabled);
  if (title) btn.title = title;
  btn.innerHTML = `<div class="sq-action-ico">${getIcon(iconKey)}</div><div class="sq-action-lbl">${label}</div>`;
  if (onClick) btn.onclick = onClick;
  return btn;
}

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

  ensureBuildHeaderDismantleBtn() {
    const closeBtn = $('btn-close-build'), header = closeBtn?.parentElement;
    if (!header || $('btn-build-dismantle')) return;
    const wrap = document.createElement('div'); wrap.className = 'header-right-actions';
    const dismBtn = document.createElement('button');
    dismBtn.id = 'btn-build-dismantle'; dismBtn.className = 'build-dismantle-btn';
    dismBtn.title = 'Режим разборки: кликните ЛКМ по структуре, розетке, тоннелю, кабелю, конвейеру или трубе';
    dismBtn.innerHTML = `${getIcon('dismantle_wrench')}<span>Разобрать</span>`;
    dismBtn.onclick = () => { this.toggleBuildMenu(false); this.h.onStartDismantleMode?.(); };
    header.replaceChild(wrap, closeBtn); wrap.appendChild(dismBtn); wrap.appendChild(closeBtn);
  }

  get isAnyOpen() {
    return this.isBuildOpen || this.isActionModalOpen || this.isResearchPreviewOpen || this.activeStructId !== null || this.activePondId !== null ||
           this.activeCableId !== null || this.activeLogisticsId !== null || this.activeTunnelId !== null || this.activeDomeModule !== null || this.pendingDismantleId !== null;
  }

  toggleBuildMenu(force) {
    this.isBuildOpen = force !== undefined ? force : !this.isBuildOpen;
    $('modal-build').classList.toggle('hidden', !this.isBuildOpen);
    if (this.isBuildOpen) { this.closeStructure(); this.closeActionModal(); this.h.onRefreshBuildMenu(); }
  }

  closeStructure() {
    this.activeStructId = null; this.activePondId = null; this.activeCableId = null;
    this.activeLogisticsId = null; this.activeTunnelId = null; this.activeDomeModule = null; this.isResearchPreviewOpen = false;
    this.researchWinCtrl?.detach();
    $('modal-structure').querySelector('.struct-window')?.classList.remove('research-tree-mode');
    $('struct-modal-body').className = 'struct-body';
    $('modal-structure').classList.add('hidden');
  }

  openResearchTreePreview(ctx) {
    this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure();
    this.isResearchPreviewOpen = true;
    $('modal-structure').classList.remove('hidden');
    $('modal-structure').querySelector('.struct-window')?.classList.add('research-tree-mode');
    this.researchWinCtrl?.attach();
    $('struct-modal-title').textContent = 'Дерево исследований (просмотр — T)';
    this.researchTree.render($('struct-modal-body'), null, ctx);
  }

  openActionModal(title, renderBodyFn, onClose = null) {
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

  openAreaActionsModal(analysis, callbacks) {
    const {
      rect, resourceGroups, sproutsInInv, fertilizablePlants,
      compostKgInInv, maxFertilizeCount, harvestablePlants, cuttablePlants,
    } = analysis;
    const totalResCount = resourceGroups.reduce((a, g) => a + g.count, 0);
    const anyPlantable = sproutsInInv.some(s => s.plantableCount > 0);

    this.openActionModal(`Выделенная зона (${rect.widthM} × ${rect.heightM} м)`, (body) => {
      const renderMain = () => {
        body.innerHTML = '';
        const grid = document.createElement('div');
        grid.className = 'sq-action-grid';
        const groundKeys = ['stick', 'stone', 'cactus', 'loot_ground'];
        const groundCount = resourceGroups.filter(g => groundKeys.includes(g.key)).reduce((a, g) => a + g.count, 0);

        grid.appendChild(makeSquareBtn({
          iconKey: 'crate',
          label: `С земли (${groundCount})`,
          active: groundCount > 0,
          disabled: groundCount === 0,
          title: 'В ускоренном режиме собрать по очереди все палки, камни, кактусы и выпавшие предметы',
          onClick: () => {
            const keys = resourceGroups.filter(g => groundKeys.includes(g.key)).map(g => g.key);
            this.closeActionModal();
            callbacks.onGather?.(keys);
          },
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'stone_pickaxe',
          label: `Ресурсы (${totalResCount})`,
          disabled: resourceGroups.length === 0,
          title: 'Выбрать типы найденных ресурсов в зоне и поочерёдно собрать их',
          onClick: () => renderGatherPicker(),
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'bush_sprout',
          label: `Посадить (${sproutsInInv.length})`,
          disabled: sproutsInInv.length === 0 || !anyPlantable,
          title: 'Посадить ростки из инвентаря максимально плотной сеткой в выделенной области',
          onClick: () => renderPlantPicker(),
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'clay',
          label: `Компост (${maxFertilizeCount})`,
          disabled: maxFertilizeCount === 0,
          title: `Удобрить ростки/посевы компостом (${COMPOST_KG_PER_PLANT} кг на растение, ускорение ×1.6)`,
          onClick: () => { this.closeActionModal(); callbacks.onFertilize?.(); },
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'blue_berry',
          label: `Урожай (${harvestablePlants.length})`,
          disabled: harvestablePlants.length === 0,
          title: 'Собрать все созревшие кусты и с/х культуры в выделенной зоне',
          onClick: () => { this.closeActionModal(); callbacks.onHarvest?.(); },
        }));
        grid.appendChild(makeSquareBtn({
          iconKey: 'knife',
          label: `Срезать (${cuttablePlants.length})`,
          danger: true,
          disabled: cuttablePlants.length === 0,
          title: 'Срубить/срезать все кусты и растения в выделенной зоне',
          onClick: () => { this.closeActionModal(); callbacks.onCut?.(); },
        }));
        body.appendChild(grid);

        const info = document.createElement('div');
        info.className = 'craft-modal-reqs';
        info.innerHTML = `
          <div class="req-line"><span>Ресурсов в зоне:</span><span><b>${totalResCount}</b> (${resourceGroups.length} типов)</span></div>
          <div class="req-line"><span>Ростков в инвентаре:</span><span><b>${sproutsInInv.reduce((a, s) => a + s.count, 0)} шт</b> (${sproutsInInv.length} видов)</span></div>
          <div class="req-line"><span>Неудобренных посадок:</span><span><b>${fertilizablePlants.length}</b> (Компост: ${compostKgInInv} кг → на ${maxFertilizeCount})</span></div>
          <div class="req-line"><span>Урожай / Растения:</span><span><b>${harvestablePlants.length}</b> / <b>${cuttablePlants.length}</b></span></div>`;
        body.appendChild(info);

        const acts = document.createElement('div');
        acts.className = 'item-modal-actions';
        const bClose = document.createElement('button');
        bClose.className = 'btn-cancel'; bClose.textContent = 'Отмена';
        bClose.onclick = () => this.closeActionModal();
        acts.appendChild(bClose);
        body.appendChild(acts);
      };

      const renderGatherPicker = () => {
        body.innerHTML = '';
        const selected = new Set(resourceGroups.filter(g => g.canGather).map(g => g.key));
        const head = document.createElement('div');
        head.className = 'subtext';
        head.style.textAlign = 'center';
        head.textContent = 'Отметьте типы ресурсов, которые нужно собрать в выделенной зоне:';
        body.appendChild(head);

        const list = document.createElement('div');
        list.style.cssText = 'display:flex;flex-direction:column;gap:5px;max-height:240px;overflow-y:auto;';
        const syncStartBtn = () => {
          const btn = body.querySelector('#area-gth-go');
          if (btn) btn.disabled = selected.size === 0;
        };

        for (const g of resourceGroups) {
          const row = document.createElement('label');
          row.className = 'socket-row';
          row.style.cursor = g.canGather ? 'pointer' : 'not-allowed';
          if (!g.canGather) row.style.opacity = '0.55';
          const estTxt = g.estMinutes >= 60 ? fmtHours(g.estMinutes / 60) : `${Math.max(1, Math.round(g.estMinutes))} мин`;
          row.innerHTML = `
            <span style="display:flex;align-items:center;gap:6px">
              <input type="checkbox" ${selected.has(g.key) ? 'checked' : ''} ${g.canGather ? '' : 'disabled'} />
              <span style="width:18px;height:18px;display:inline-flex">${getIcon(g.iconKey)}</span>
              <b>${g.name}</b>
            </span>
            <span class="subtext">${g.count} шт • ~${g.totalKg} кг • ${g.canGather ? estTxt : `<span class="req-miss">${g.missingTool}</span>`}</span>`;
          const cb = row.querySelector('input');
          cb.onchange = () => {
            if (cb.checked) selected.add(g.key); else selected.delete(g.key);
            syncStartBtn();
          };
          list.appendChild(row);
        }
        body.appendChild(list);

        const acts = document.createElement('div');
        acts.className = 'item-modal-actions';
        const bGo = document.createElement('button');
        bGo.id = 'area-gth-go'; bGo.className = 'btn-confirm'; bGo.textContent = 'Собрать выбранное';
        bGo.disabled = selected.size === 0;
        bGo.onclick = () => { const keys = [...selected]; this.closeActionModal(); callbacks.onGather?.(keys); };
        const bBack = document.createElement('button');
        bBack.className = 'sort-btn'; bBack.textContent = '← Назад';
        bBack.onclick = renderMain;
        acts.appendChild(bGo); acts.appendChild(bBack);
        body.appendChild(acts);
      };

      const renderPlantPicker = () => {
        body.innerHTML = '';
        const head = document.createElement('div');
        head.className = 'subtext';
        head.style.textAlign = 'center';
        head.textContent = 'Выберите росток из инвентаря для плотной посадки по сетке:';
        body.appendChild(head);

        const tGrid = document.createElement('div');
        tGrid.className = 'tile-grid';
        for (const sp of sproutsInInv) {
          const ok = sp.plantableCount > 0;
          const tile = document.createElement('div');
          tile.className = `craft-tile ${ok ? 'available' : 'unavailable'}`;
          tile.title = ok
            ? `${sp.itemName}: есть ${sp.count} шт, свободных мест в зоне: ${sp.freeSpots} (будет посажено ${sp.plantableCount})`
            : `${sp.itemName}: нет подходящих мест (${sp.rejectedTempCount > 0 ? 'неподходящая температура' : 'занято/вода'})`;
          tile.innerHTML = `
            <div class="craft-tile-title">${sp.name}</div>
            <div class="craft-tile-ico">${getIcon(sp.iconKey)}</div>
            <div class="subtext" style="font-size:9.5px">${sp.plantableCount} / ${sp.count} шт</div>`;
          if (ok) {
            tile.onclick = () => { this.closeActionModal(); callbacks.onPlant?.(sp); };
          }
          tGrid.appendChild(tile);
        }
        body.appendChild(tGrid);

        const acts = document.createElement('div');
        acts.className = 'item-modal-actions';
        const bBack = document.createElement('button');
        bBack.className = 'sort-btn'; bBack.textContent = '← Назад';
        bBack.onclick = renderMain;
        acts.appendChild(bBack);
        body.appendChild(acts);
      };

      renderMain();
    }, () => callbacks.onClose?.());
  }

  openDismantleConfirm(st, structures) {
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

  openTileDetailModal({ iconKey, title, desc, reqs = {}, timeText = '', extraHtml = '', primaryLabel, primaryDisabled = false, onPrimary, secondaryLabel = '', onSecondary = null }, inv) {
    this.openActionModal(title, (body) => {
      const top = document.createElement('div'); top.className = 'craft-modal-top';
      top.innerHTML = `<div class="craft-modal-ico">${getIcon(iconKey)}</div><div><p class="item-modal-desc" style="margin:0">${desc}</p>${timeText ? `<div class="item-modal-meta">${timeText}</div>` : ''}</div>`;
      body.appendChild(top);
      if (extraHtml) { const ex = document.createElement('div'); ex.className = 'subtext'; ex.innerHTML = extraHtml; body.appendChild(ex); }

      const entries = Object.entries(reqs);
      if (entries.length > 0 && inv) {
        const reqBox = document.createElement('div'); reqBox.className = 'craft-modal-reqs';
        for (const [id, need] of entries) {
          const c = CATALOG[id];
          if (!c) continue;
          const have = inv.getTotalAmount(id, true), disc = c.unit === 'шт' || c.unit === 'м';
          const row = document.createElement('div'); row.className = `req-line ${have + 0.0001 >= need ? 'req-ok' : 'req-miss'}`;
          row.innerHTML = `<span>${c.name}</span><span>${disc ? Math.floor(have) : fmtKg(have)} / ${disc ? need : fmtKg(need)} ${c.unit}</span>`;
          reqBox.appendChild(row);
        }
        body.appendChild(reqBox);
      }

      const acts = document.createElement('div'); acts.className = 'item-modal-actions';
      if (primaryLabel) {
        const b1 = document.createElement('button'); b1.className = 'btn-confirm'; b1.textContent = primaryLabel; b1.disabled = Boolean(primaryDisabled);
        b1.onclick = () => { this.closeActionModal(); onPrimary?.(); }; acts.appendChild(b1);
      }
      if (secondaryLabel && onSecondary) {
        const b2 = document.createElement('button'); b2.className = 'btn-cancel'; b2.textContent = secondaryLabel;
        b2.onclick = () => { this.closeActionModal(); onSecondary(); }; acts.appendChild(b2);
      }
      const bC = document.createElement('button'); bC.className = secondaryLabel ? 'sort-btn' : 'btn-cancel'; bC.textContent = 'Закрыть';
      bC.onclick = () => this.closeActionModal(); acts.appendChild(bC);
      body.appendChild(acts);
    });
  }

  collectUnlockedBuildItems(research, inv) {
    const items = [];

    if (this.creativeShowAllBuilds || research.isUnlocked('bp_energy_grid')) {
      const haveCable = !inv || inv.getTotalAmount('cable', true) >= 1;
      items.push({
        category: 'energy',
        title: 'Кабель (EU)',
        iconKey: 'cable',
        available: this.creativeInstantBuild || haveCable,
        onClick: () => this.openTileDetailModal({
          iconKey: 'cable', title: 'Медный кабель (EU)', desc: 'Соединяет энергоструктуры, терминал купола и розетки в стене.',
          reqs: { cable: 1 }, primaryLabel: 'Режим прокладки', primaryDisabled: false,
          onPrimary: () => { this.toggleBuildMenu(false); this.h.onStartCableMode(null); },
        }, inv),
      });
    }

    if (this.creativeShowAllBuilds || research.isUnlocked('bp_auto_drill')) {
      for (const [lKind, lTitle, lIcon, perM, lDesc] of [
        ['conveyor', 'Конвейер', 's_conveyor', 0.25, '0.1 кг/с, 1 м/с. Груз внутри ленты (при разборке вернётся в инвентарь).'],
        ['pipe',     'Труба',    's_pipe',     0.20, '0.1 л/с, 1 м/с. Вода/нефть/топливо (в трубах вода не замерзает; при разборке выливается).'],
      ]) {
        const haveIron = !inv || inv.getTotalAmount('iron_ingot', true) >= perM;
        items.push({
          category: 'automation',
          title: lTitle,
          iconKey: lIcon,
          available: this.creativeInstantBuild || haveIron,
          onClick: () => this.openTileDetailModal({
            iconKey: lIcon, title: lTitle, desc: lDesc, reqs: { iron_ingot: perM },
            extraHtml: `Расход: <b>${perM} кг</b> железа за 1 м.`,
            primaryLabel: 'Режим прокладки', primaryDisabled: false,
            onPrimary: () => { this.toggleBuildMenu(false); this.h.onStartLogisticsMode?.(lKind); },
          }, inv),
        });
      }
    }

    for (const def of REGISTRY.list('structures')) {
      if (def.hiddenInBuildMenu) continue;
      if (!this.creativeShowAllBuilds && !research.isUnlocked(def.blueprintId)) continue;

      const reqMap = {};
      const isD = def.variableRadius && (def.kind === 'dome' || def.kind === 'composite_dome');
      const steps = isD ? getDomeAreaStats(CONFIG.DOME.MIN_RADIUS_M, def.kind).steps : (def.steps || []);
      for (const s of steps) reqMap[s.id] = (reqMap[s.id] || 0) + s.amount;
      const hasRes = this.creativeInstantBuild || !inv || inv.hasIngredients(reqMap);
      const category = def.buildCategory || STRUCT_CATEGORY_MAP[def.kind] || 'stations';

      items.push({
        category,
        title: def.name,
        iconKey: def.iconKey,
        available: hasRes,
        onClick: () => this.openTileDetailModal({
          iconKey: def.iconKey, title: def.name, desc: def.desc || '', reqs: reqMap,
          timeText: def.buildMinutes ? `Время сборки: ~${def.buildMinutes} мин` : '',
          extraHtml: isD ? 'Размер задаётся <b>колёсиком мыши</b> (3.0–8.0 м, шаг 0.2 м).' : '',
          primaryLabel: 'Поставить проекцию', primaryDisabled: false,
          onPrimary: () => { this.toggleBuildMenu(false); this.h.onSelectBuild(def.kind, isD ? { radius: CONFIG.DOME.DEFAULT_RADIUS_M } : {}); },
        }, inv),
      });
    }

    return items;
  }

  renderBuildMenu(research, inv = null) {
    const items = this.collectUnlockedBuildItems(research, inv);
    const tabsBox = $('build-cat-tabs');
    const list = $('build-list');
    list.innerHTML = '';

    const counts = { all: items.length };
    for (const it of items) counts[it.category] = (counts[it.category] || 0) + 1;

    const visibleCats = BUILD_CATEGORIES.filter(c => c.id === 'all' || (counts[c.id] || 0) > 0);
    if (!visibleCats.some(c => c.id === this.buildCategory)) this.buildCategory = 'all';

    if (tabsBox) {
      tabsBox.innerHTML = '';
      for (const cat of visibleCats) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `build-cat-tab ${this.buildCategory === cat.id ? 'active' : ''}`;
        btn.textContent = `${cat.label} (${counts[cat.id] || 0})`;
        btn.onclick = () => {
          this.buildCategory = cat.id;
          this.renderBuildMenu(research, inv);
        };
        tabsBox.appendChild(btn);
      }
    }

    const filtered = this.buildCategory === 'all' ? items : items.filter(it => it.category === this.buildCategory);
    for (const it of filtered) {
      const tile = document.createElement('div');
      tile.className = `craft-tile ${it.available ? 'available' : 'unavailable'}`;
      tile.innerHTML = `<div class="craft-tile-title">${it.title}</div><div class="craft-tile-ico">${getIcon(it.iconKey)}</div>`;
      tile.onclick = it.onClick;
      list.appendChild(tile);
    }
  }

  openSleepModal({ stId = null, title = 'Спать', subtitle = '' }, ctx) {
    const p = ctx.player;
    this.openActionModal(title, (body) => {
      if (subtitle) { const sub = document.createElement('div'); sub.className = 'subtext'; sub.style.textAlign = 'center'; sub.textContent = subtitle; body.appendChild(sub); }
      const box = document.createElement('div'); box.className = 'craft-qty-box';
      box.innerHTML = `<div class="craft-qty-head"><span>Длительность сна:</span><b id="slp-dur-lbl">8 ч</b></div><input type="range" id="slp-dur-sl" min="30" max="720" step="30" value="480" /><div class="subtext" id="slp-est-box"></div>`;
      body.appendChild(box);
      const acts = document.createElement('div'); acts.className = 'item-modal-actions';
      acts.innerHTML = `<button class="btn-confirm" id="slp-go-btn">Лечь спать</button><button class="btn-cancel" id="slp-cancel-btn">Отмена</button>`;
      body.appendChild(acts);
      const sl = $('slp-dur-sl');
      const upd = () => {
        const hrs = Number(sl.value) / 60, est = ctx.structures.calculateSleepEstimate(hrs);
        $('slp-dur-lbl').textContent = fmtHours(hrs);
        $('slp-est-box').innerHTML = `Расход: <span class="${p.hunger >= est.kcalCost ? 'req-ok' : 'req-miss'}">-${est.kcalCost} ккал</span> • <span class="${p.thirst >= est.mlCost ? 'req-ok' : 'req-miss'}">-${est.mlCost} мл</span> • <span class="req-ok">+${est.wakeGain}% бодрости</span>`;
      };
      sl.oninput = upd; upd();
      $('slp-cancel-btn').onclick = () => this.closeActionModal();
      $('slp-go-btn').onclick = () => { const hrs = Number(sl.value) / 60; this.closeActionModal(); this.closeStructure(); this.h.onSleep(stId, hrs); };
    });
  }

  openLongWaitModal(st, ctx) {
    const p = ctx.player;
    const sum = ctx.structures.getBaseEdibleSummary(st, p.inventory);
    const impMult = p.getImplantBonuses ? p.getImplantBonuses().metabolicMult : 1.0;

    this.openActionModal('Длительное ожидание', (body) => {
      body.innerHTML = `
        <div class="subtext">Персонаж отдыхает и автоматически ест доступную пищу (инвентарь, Замораживающая капсула, Холодильник, Морозилка, сундуки базы) и пьёт воду (фляги, бочки, цистерны и баки куполов базы).</div>
        <div class="grid-telemetry" style="font-size:11.5px">
          <div><b>Связная база (цепочка ≤ 15 м):</b> <b>${sum.structureCount}</b> структ.</div>
          <div class="subtext">Хранилищ еды: <b>${sum.storageCount}</b> • Резервуаров воды: <b>${sum.tankCount}</b></div>
        </div>
        <div class="craft-qty-box">
          <div class="craft-qty-head"><span>Длительность:</span><b id="lw-days-lbl">1.0 сут (24 ч)</b></div>
          <input type="range" id="lw-days-sl" min="0.5" max="10" step="0.5" value="1" />
        </div>
        <div class="craft-modal-reqs" id="lw-req-box"></div>
        <div class="item-modal-actions">
          <button class="btn-confirm" id="lw-go-btn">Начать ожидание</button>
          <button class="btn-cancel" id="lw-cancel-btn">Отмена</button>
        </div>`;

      const sl = $('lw-days-sl');
      const upd = () => {
        const d = Number(sl.value), hrs = d * 24, rawEst = ctx.structures.calculateSleepEstimate(hrs);
        const needKcal = Math.round(rawEst.kcalCost * impMult);
        const needMl = Math.round(rawEst.mlCost * impMult);
        const availKcal = Math.round(p.hunger) + sum.totalKcal;
        const availMl = Math.round(p.thirst) + sum.totalMl;
        const okK = availKcal >= needKcal, okM = availMl >= needMl;

        $('lw-days-lbl').textContent = `${d.toFixed(1)} сут (${hrs} ч)`;
        $('lw-req-box').innerHTML = `
          <div class="req-line ${okK ? 'req-ok' : 'req-miss'}">
            <span>Калорий:</span>
            <span>${needKcal} ккал (доступно: ${availKcal})</span>
          </div>
          <div class="subtext" style="text-align:right;margin-top:-2px">Инвентарь: ${sum.invTotalKcal} • База: ${sum.baseTotalKcal} ккал</div>
          <div class="req-line ${okM ? 'req-ok' : 'req-miss'}">
            <span>Воды:</span>
            <span>${needMl} мл (доступно: ${availMl})</span>
          </div>
          <div class="subtext" style="text-align:right;margin-top:-2px">Инвентарь: ${sum.invTotalMl} • База: ${sum.baseTotalMl} мл</div>`;
      };
      sl.oninput = upd; upd();
      $('lw-cancel-btn').onclick = () => this.closeActionModal();
      $('lw-go-btn').onclick = () => { const hrs = Number(sl.value) * 24; this.closeActionModal(); this.closeStructure(); this.h.onLongWait?.(st.id, hrs); };
    });
  }

  openGatherModal(node, ctx) {
    const inv = ctx.player.inventory, cat = node.gatherCategory || 'stone';
    const baseRate = (CONFIG.GATHER?.BASE_KG_PER_HOUR?.[cat] || 10) * (ctx.player.getImplantBonuses ? ctx.player.getImplantBonuses().gatherMult : 1);
    const bestTool = inv.findBestToolFor(cat), eff = bestTool ? bestTool.eff : (node.requiresTool ? 0 : 0.4);
    const kgPerHr = Number((baseRate * eff).toFixed(2)), remKg = node.remainingKg || 0, maxKg = node.maxStockKg || remKg || 1;

    this.openActionModal(node.name, (body) => {
      const maxMin = Math.max(5, Math.min(CONFIG.MAX_GATHER_MINUTES || 240, eff > 0 ? Math.ceil(((remKg / kgPerHr) * 60) / 5) * 5 : 5)), defMin = Math.min(maxMin, 30);
      body.innerHTML = `
        <div class="gather-stock-wrap"><div class="craft-qty-head"><span>Запас ресурсов:</span><b>${remKg.toFixed(1)} / ${maxKg.toFixed(1)} кг</b></div><div class="gather-stock-track"><div class="gather-stock-fill" style="width:${Math.min(100, (remKg / maxKg) * 100).toFixed(1)}%"></div></div></div>
        <div class="craft-modal-reqs">${eff <= 0 ? '<div class="req-miss">Нужен инструмент для добычи!</div>' : `<div class="req-line"><span>Авто-инструмент:</span><span class="req-ok">${bestTool ? `${bestTool.def.name} (${Math.round(eff * 100)}%)` : 'Голые руки (40%)'}</span></div><div class="req-line"><span>Скорость:</span><span><b>${kgPerHr} кг/ч</b></span></div>`}</div>
        <div class="craft-qty-box"><div class="craft-qty-head"><span>Время добычи (шаг 5 мин):</span><b id="gth-dur-lbl">${fmtHours(defMin / 60)}</b></div><input type="range" id="gth-dur-sl" min="5" max="${maxMin}" step="5" value="${defMin}" ${eff <= 0 ? 'disabled' : ''}/><div class="subtext" id="gth-yield-lbl"></div></div>
        <div class="item-modal-actions"><button class="btn-confirm" id="gth-go-btn" ${eff <= 0 ? 'disabled' : ''}>Начать добычу</button><button class="btn-cancel" id="gth-cancel-btn">Отмена</button></div>`;
      const sl = $('gth-dur-sl');
      const upd = () => { const m = Number(sl.value); $('gth-dur-lbl').textContent = fmtHours(m / 60); $('gth-yield-lbl').textContent = eff > 0 ? `Будет добыто: ~${Math.min(remKg, (kgPerHr * m) / 60).toFixed(1)} кг` : ''; };
      sl.oninput = upd; upd();
      $('gth-cancel-btn').onclick = () => this.closeActionModal();
      $('gth-go-btn').onclick = () => { const m = Number(sl.value); this.closeActionModal(); this.h.onStartTimedGather?.(node.id, m); };
    });
  }

  openFishingModal(pond, ctx) {
    const rod = ctx.player.inventory.findBestFishingRod();
    this.openActionModal('Рыбалка', (body) => {
      body.innerHTML = `
        <div class="craft-modal-reqs">${rod ? `<div class="req-line"><span>Удочка:</span><span class="req-ok">${rod.def.name} (${rod.item.durability}/${rod.item.maxDurability})</span></div><div class="req-line"><span>Макс. вес рыбы:</span><span>до ${rod.def.fishMaxKg} кг</span></div>` : '<div class="req-miss">В инвентаре нет исправной удочки!</div>'}</div>
        <div class="craft-qty-box"><div class="craft-qty-head"><span>Время рыбалки:</span><b id="fsh-dur-lbl">2 ч</b></div><input type="range" id="fsh-dur-sl" min="30" max="480" step="30" value="120" ${rod ? '' : 'disabled'}/></div>
        <div class="item-modal-actions"><button class="btn-confirm" id="fsh-go-btn" ${rod ? '' : 'disabled'}>Закинуть удочку</button><button class="btn-cancel" id="fsh-cancel-btn">Отмена</button></div>`;
      $('fsh-dur-sl').oninput = () => { $('fsh-dur-lbl').textContent = fmtHours(Number($('fsh-dur-sl').value) / 60); };
      $('fsh-cancel-btn').onclick = () => this.closeActionModal();
      $('fsh-go-btn').onclick = () => { const m = Number($('fsh-dur-sl').value); this.closeActionModal(); this.closeStructure(); this.h.onStartFishing(pond.id, m); };
    });
  }

  openStructure(st, ctx) {
    this.toggleBuildMenu(false); this.closeActionModal();
    this.activePondId = null; this.activeCableId = null; this.activeLogisticsId = null; this.activeTunnelId = null;
    const def = STRUCTURE_DEFS[st.kind];
    if (st.built && st.kind === 'workbench') { this.closeStructure(); this.h.onOpenWorkbenchInventory(st); return; }
    if (st.built && def?.storageSlots && !def?.isVehicle && st.kind !== 'cargo_drone_pad') { this.closeStructure(); this.h.onOpenChestInventory(st); return; }
    if (st.built && (def?.stationUiType === 'fire' || def?.stationUiType === 'generator' || def?.stationUiType === 'compost' || def?.hasChargerSlot)) { this.closeStructure(); this.h.onOpenStationInventory?.(st); return; }
    this.activeStructId = st.id;
    $('modal-structure').classList.remove('hidden');
    this.renderStructureBody(st, ctx);
  }

  openPond(pondNode, ctx) { this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activePondId = pondNode.id; $('modal-structure').classList.remove('hidden'); this.renderPondBody(pondNode, ctx); }
  openCable(cable, ctx) { this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeCableId = cable.id; $('modal-structure').classList.remove('hidden'); this.renderCableBody(cable, ctx); }
  openLogisticsLine(line, ctx) { this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeLogisticsId = line.id; $('modal-structure').classList.remove('hidden'); this.renderLogisticsBody(line, ctx); }
  openTunnel(tunnel, ctx) { this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeTunnelId = tunnel.id; $('modal-structure').classList.remove('hidden'); this.renderTunnelBody(tunnel, ctx); }
  openDomeModule(dome, mod, ctx) { this.toggleBuildMenu(false); this.closeActionModal(); this.closeStructure(); this.activeDomeModule = { domeId: dome.id, modId: mod.id }; $('modal-structure').classList.remove('hidden'); this.renderDomeModuleBody(dome, mod, ctx); }

  refreshIfOpen(ctx) {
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

  renderCableBody(cable, ctx) {
    const body = $('struct-modal-body'), epA = ctx.powerGrid.resolveEndpoint(cable.fromId, ctx.structures), epB = ctx.powerGrid.resolveEndpoint(cable.toId, ctx.structures);
    const haveM = Math.floor(ctx.player.inventory.getTotalAmount('cable', true)), remM = cable.lengthM - cable.deliveredM;
    $('struct-modal-title').textContent = 'Медный кабель';
    body.innerHTML = `<div class="st-card" style="text-align:center"><div><b>${epA?.name || 'Узел A'} ⇄ ${epB?.name || 'Узел B'}</b></div><div>Проложено: <b>${cable.deliveredM} / ${cable.lengthM} м</b> (у вас: ${haveM} м)</div></div>`;
    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    if (!cable.built) grid.appendChild(makeSquareBtn({ iconKey: 'cable', label: this.creativeInstantBuild ? 'Проложить (Творч.)' : `Проложить (${Math.min(haveM, remM)} м)`, disabled: !this.creativeInstantBuild && !(haveM >= 1 && remM > 0), onClick: () => this.h.onBuildCable(cable.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: 'Снять кабель', danger: true, onClick: () => { this.closeStructure(); this.h.onRemoveCable(cable.id); } }));
    body.appendChild(grid);
  }

  renderLogisticsBody(line, ctx) {
    const body = $('struct-modal-body'), fromSt = ctx.structures.findById(line.fromId), toSt = ctx.structures.findById(line.toId);
    const isConv = line.kind === 'conveyor', haveIron = ctx.player.inventory.getTotalAmount('iron_ingot', true);
    $('struct-modal-title').textContent = isConv ? 'Конвейер' : 'Труба';
    body.innerHTML = `<div class="st-card" style="text-align:center"><div><b>${fromSt?.name || 'Источник'} → ${toSt?.name || 'Приёмник'}</b></div><div>Длина: <b>${line.lengthM} м</b> • Железо: <b>${line.deliveredIronKg.toFixed(1)} / ${line.needIronKg} кг</b> (есть: ${haveIron.toFixed(1)} кг)</div><div class="subtext">${line.built ? `Внутри: ${line.packets.length} порц.${line.jammed ? ' • <b style="color:#f59e0b">ПРОБКА</b>' : ''}` : 'Не достроено'}</div></div>`;
    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    if (!line.built) grid.appendChild(makeSquareBtn({ iconKey: isConv ? 's_conveyor' : 's_pipe', label: this.creativeInstantBuild ? 'Построить (Творч.)' : 'Построить', disabled: !this.creativeInstantBuild && haveIron < 0.05, onClick: () => this.h.onBuildLogisticsLine?.(line.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: isConv ? 'Разобрать (груз в инв.)' : 'Разобрать (слить)', danger: true, onClick: () => { this.closeStructure(); this.h.onRemoveLogisticsLine?.(line.id); } }));
    body.appendChild(grid);
  }

  renderTunnelBody(tunnel, ctx) {
    const body = $('struct-modal-body'), canBuild = !tunnel.built && (this.creativeInstantBuild || ctx.player.inventory.hasIngredients({ iron_ingot: tunnel.needIronKg, chitin: tunnel.needChitinKg }));
    $('struct-modal-title').textContent = 'Герметичный тоннель';
    body.innerHTML = `<div class="st-card" style="text-align:center"><div>Длина: <b>${tunnel.lengthM} м</b> • ${tunnel.built ? '<b class="req-ok">Герметичен (отдельный контур климата)</b>' : `Нужно: ${tunnel.needIronKg} кг железа, ${tunnel.needChitinKg} кг хитина`}</div>${tunnel.built ? `<label class="subtext">Температура в тоннеле: <b id="tun-t-lbl">${tunnel.targetTemp}°C</b><input type="range" id="tun-t-sl" min="16" max="28" value="${tunnel.targetTemp}" style="width:100%"/></label>` : ''}</div>`;
    if (tunnel.built) $('tun-t-sl').oninput = () => { tunnel.targetTemp = Number($('tun-t-sl').value); $('tun-t-lbl').textContent = `${tunnel.targetTemp}°C`; };
    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    if (!tunnel.built) grid.appendChild(makeSquareBtn({ iconKey: 's_dome_tunnel', label: 'Построить', disabled: !canBuild, onClick: () => this.h.onBuildTunnel?.(tunnel.id) }));
    else grid.appendChild(makeSquareBtn({ iconKey: 's_lamp', label: tunnel.lightOn ? 'Свет: ВКЛ' : 'Свет: ВЫКЛ', active: tunnel.lightOn, onClick: () => { tunnel.lightOn = !tunnel.lightOn; this.refreshIfOpen(ctx); } }));
    grid.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: 'Разобрать', danger: true, onClick: () => { this.closeStructure(); this.h.onRemoveTunnel?.(tunnel.id); } }));
    body.appendChild(grid);
  }

  findIceTool(inv, requireIron = false) {
    for (const [sid, obj] of Object.entries(inv.slots)) {
      if (!obj || !(sid.startsWith('belt-') || sid.startsWith('grid-'))) continue;
      const def = CATALOG[obj.id];
      if (!def?.isTool || (obj.maxDurability && obj.durability <= 0)) continue;
      if (requireIron && !def.canBreakThickIce) continue;
      return { slotId: sid, item: obj, def };
    }
    return null;
  }

  renderPondBody(pond, ctx) {
    const inv = ctx.player.inventory, body = $('struct-modal-body');
    const iceState = ctx.world.getPondIceState(pond), iceCm = pond.iceThicknessCm || 0;
    const hasHole = ctx.world.hasIceHoleNear(pond, ctx.player.x, ctx.player.y), canWater = iceState === 'open' || hasHole;
    const wq = pond.waterQuality || 'dirty';
    if (wq === 'lava') {
      $('struct-modal-title').textContent = pond.diameterM ? `Лавовое озеро (~${pond.diameterM} м)` : 'Лавовое озеро';
      body.innerHTML = `<div class="dark-warn-banner">Расплавленная магма! У берега температура <b>+800°C</b>, при заходе внутрь озера — <b>+1100…+1200°C</b>. Набрать воду, пить или рыбачить невозможно.</div>`;
      return;
    }
    const wqNote = {
      salty: 'Солёная морская вода — пить напрямую нельзя! Набирайте или качайте Водонасосом в Очиститель (Чистая вода + Соль).',
      toxic: 'Токсичная вода — очищается в Очистителе воды (Т3).',
      acid: 'Кислотная вода — очищается в Очистителе воды (Т3).',
      radioactive: 'Радиоактивная вода — опасна!',
      dirty: 'Пресная грязная вода (кипятите в кастрюле/фляге 15 мин/л или в Очистителе воды).',
    };
    $('struct-modal-title').textContent = pond.isSea ? pond.name : (pond.diameterM ? `Водоём (~${pond.diameterM} м)` : 'Водоём');
    let sHtml = wqNote[wq] || wqNote.dirty;
    if (iceState === 'thin') sHtml = `<b style="color:#7dd3fc">Тонкий лёд (${iceCm.toFixed(1)} см)</b> — ходить нельзя! ${hasHole ? '<span class="req-ok">Лунка открыта ✓</span>' : 'Пробейте лунку с берега любым инструментом.'}`;
    else if (iceState === 'thick') sHtml = `<b style="color:#e0f2fe">Толстый лёд (${iceCm.toFixed(1)} см)</b> — можно ходить по озеру! ${hasHole ? '<span class="req-ok">Лунка открыта ✓</span>' : 'Для лунки нужен железный инструмент.'}`;
    body.innerHTML = `<div class="subtext" style="text-align:center">${sHtml}</div>`;

    const flasks = inv.findFlaskSlots(true), rod = inv.findBestFishingRod();
    const canFillAny = flasks.some(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    if (iceState !== 'open') {
      const needIron = iceState === 'thick', tool = this.findIceTool(inv, needIron);
      grid.appendChild(makeSquareBtn({ iconKey: tool ? tool.def.iconKey : (needIron ? 'iron_pickaxe' : 'cobblestone'), label: needIron ? 'Лунка (железо)' : 'Пробить лунку', disabled: !tool, onClick: () => this.h.onDrillIceHole?.(pond.id) }));
    }
    grid.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: 'В ёмкость', title: 'Набрать воду в флягу или железную кастрюлю', disabled: !canWater || !canFillAny, onClick: () => this.h.onFillFlaskFromPond(pond.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'act_water_out', label: 'Попить (грязн.)', danger: true, disabled: !canWater, onClick: () => this.h.onDrinkFromPond(pond.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: rod ? rod.def.iconKey : 'fishing_rod', label: 'Рыбалка', disabled: !rod || !canWater, onClick: () => this.openFishingModal(pond, ctx) }));
    body.appendChild(grid);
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
      body.innerHTML = `<div style="text-align:center">Проекция • Прогресс: <b>${pct}%</b> ${st.kind === 'dome' ? `(R=${st.radius.toFixed(1)} м)` : ''}${nextPlan ? `<div class="subtext">Следующее внесение: ${CATALOG[nextPlan.id]?.name || nextPlan.id} (${nextMinStr})</div>` : ''}</div><div id="proj-steps" style="display:flex;flex-direction:column;gap:5px"></div>`;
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
    else if (st.kind === 'quantum_beacon') this.renderQuantumBeacon(body, st, ctx);
    else if (st.kind === 'dome' || st.kind === 'composite_dome') this.renderDome(body, st, ctx);
    else if (st.kind === 'solar_panel' || st.kind === 'super_solar') this.renderSolar(body, st);
    else if (st.kind === 'electric_lamp' || st.kind === 'uv_lamp') this.renderLamp(body, st, ctx);
    else body.innerHTML = `<div class="subtext" style="text-align:center">${def?.desc || ''}</div>`;
  }

  renderShelter(body, st, ctx) {
    const p = ctx.player, isBag = st.kind === 'sleeping_bag', isHut = st.kind === 'hut';
    const note = document.createElement('div'); note.className = 'subtext'; note.style.textAlign = 'center';
    note.textContent = isHut ? 'Шалаш (Т0): гасит 60% ветра, слабо держит тепло, в ливень протекает; нельзя крафтить внутри.'
      : isBag ? 'Спальный мешок (Т2): защита как у палатки, быстро сворачивается; без крафта внутри.'
      : 'Палатка (Т1): 100% защита от ветра и дождя, медленное остывание, можно крафтить внутри, точка возрождения.';
    body.appendChild(note);
    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    grid.appendChild(makeSquareBtn({ iconKey: 'act_hide_tent', label: p.isHidingInTent && p.hidingTentId === st.id ? 'Выйти' : 'Спрятаться', active: p.isHidingInTent && p.hidingTentId === st.id, onClick: () => { this.closeStructure(); this.h.onToggleHideInTent(st.id); } }));
    grid.appendChild(makeSquareBtn({ iconKey: 'act_sleep', label: 'Спать', onClick: () => this.openSleepModal({ stId: st.id, title: 'Спать', subtitle: `Сон в «${STRUCTURE_DEFS[st.kind]?.name}»` }, ctx) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'act_long_wait', label: 'Длит. ожидание', onClick: () => this.openLongWaitModal(st, ctx) }));
    if (isBag) grid.appendChild(makeSquareBtn({ iconKey: 'act_pack_up', label: 'Свернуть', onClick: () => { this.closeStructure(); this.h.onPackUpSleepingBag?.(st.id); } }));
    body.appendChild(grid);
  }

  renderBarrel(body, st, ctx) {
    const inv = ctx.player.inventory;
    const isCistern = st.kind === 'metal_cistern';
    const maxL = getWaterTankMaxLiters(st);
    const flasks = inv.findFlaskSlots(true);
    const canFillAny = flasks.some(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
    const canPourAny = flasks.some(f => (f.item.waterLiters || 0) > 0.02);

    const wt = st.waterLiters <= 0.01 ? 'Пусто' : (st.waterType === 'clean' ? '<span class="req-ok">Чистая</span>' : '<span class="req-miss">Грязная</span>');
    const noteHtml = isCistern
      ? 'Большой резервуар базы (250 л). Подключается к трубам и участвует в авто-питье базы.'
      : (st.hasFunnel ? '<span class="req-ok">✓ Воронка установлена</span> (собирает грязную дождевую воду)' : 'Установите Воронку для сбора дождевой воды.');
    body.innerHTML = `<div class="st-card" style="text-align:center"><div>Вода: <b>${st.waterLiters.toFixed(1)} / ${maxL} л</b> (${wt})</div><div class="subtext">${noteHtml}</div></div>`;

    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    grid.appendChild(makeSquareBtn({ iconKey: 'act_water_out', label: 'В ёмкость', title: 'Набрать воду в флягу или кастрюлю', disabled: st.waterLiters <= 0.02 || !canFillAny, onClick: () => this.h.onBarrelToFlask(st.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: 'Из ёмкости', title: 'Перелить воду из фляги или кастрюли', disabled: st.waterLiters >= maxL - 0.05 || !canPourAny, onClick: () => this.h.onFlaskToBarrel(st.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'water_berry', label: 'Попить', disabled: st.waterLiters <= 0.05, onClick: () => this.h.onDrinkFromBarrel(st.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'act_fire_off', label: 'Слить', danger: true, disabled: st.waterLiters <= 0.01, onClick: () => this.h.onEmptyBarrel(st.id) }));
    body.appendChild(grid);

    const pLbl = document.createElement('label'); pLbl.className = 'rule-check'; pLbl.style.justifyContent = 'center';
    pLbl.innerHTML = `<input type="checkbox" ${st.exportToPipe ? 'checked' : ''}/> Перемещать в трубу`;
    pLbl.querySelector('input').onchange = (e) => { st.exportToPipe = e.target.checked; };
    body.appendChild(pLbl);

    if (!isCistern) {
      const upg = getBarrelUpgradeDef(st, 'funnel'), hasMat = upg.available && (this.creativeInstantBuild || inv.hasIngredients(upg.ingredients));
      const upgGrid = document.createElement('div'); upgGrid.className = 'tile-grid';
      const tile = document.createElement('div'); tile.className = `craft-tile ${upg.removable ? 'installed' : hasMat ? 'available' : 'unavailable'}`;
      tile.innerHTML = `<div class="craft-tile-title">${upg.name}${upg.removable ? ' ✓' : ''}</div><div class="craft-tile-ico">${getIcon(upg.iconKey)}</div>`;
      tile.onclick = () => this.openTileDetailModal({ iconKey: upg.iconKey, title: upg.name, desc: upg.desc, reqs: upg.available ? upg.ingredients : {}, timeText: upg.available ? `Время: ${upg.minutes} мин` : 'Установлено', primaryLabel: upg.available ? 'Установить' : '', primaryDisabled: !hasMat, onPrimary: () => this.h.onInstallFunnel(st.id), secondaryLabel: upg.removable ? 'Разобрать (~80%)' : '', onSecondary: upg.removable ? () => this.h.onRemoveBarrelFunnel?.(st.id) : null }, inv);
      upgGrid.appendChild(tile); body.appendChild(upgGrid);
    }
  }

  renderComputeNodeControls(body, st, ctx) {
    const inv = ctx.player.inventory;
    const localT = ctx.structures.getLocalTempAtStructure(st, ctx.world, ctx.time);
    const m = ctx.structures.getComputeNodeMetrics(st, localT);
    const coolLabel = { air: 'Воздушное', water: 'Водяное', cryo: 'Хладагентное' }[m.activeCooling] || 'Воздушное';

    const card = document.createElement('div'); card.className = 'st-card';
    card.innerHTML = `
      ${this.renderGridStatsHtml(st)}
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
        <span><b>Мощность узла:</b> <span class="${m.effectiveHz > 0 ? 'req-ok' : 'req-miss'}">${formatHz(m.effectiveHz)}</span>${m.overheated ? ` <span class="req-miss">(троттлинг ${m.throttlePct}%!)</span>` : ''}</span>
        <span><b>Потребление:</b> ${m.demandEu} EU/с</span>
      </div>
      <div class="subtext">Среда: <b>${m.localTemp}°C</b> • Тепло: <b class="${m.overheated ? 'req-miss' : 'req-ok'}">${m.heatW} / ${m.coolingCapW} Вт</b> (${coolLabel})${st.hasWaterCooling ? ` • Чист. вода: <b>${(st.waterLiters || 0).toFixed(1)}/100 л</b>` : ''}${st.hasCryoCooling ? ` • Хладагент: <b>${(st.coolantKg || 0).toFixed(1)}/40 кг</b>` : ''}</div>
      <div id="cmp-cpu-box" style="display:flex;flex-direction:column;gap:5px;margin-top:4px"></div>
      <div id="cmp-cool-box" style="display:flex;flex-direction:column;gap:5px;margin-top:4px"></div>`;
    body.appendChild(card);

    // Процессоры одного типа (N шт.)
    const cpuBox = card.querySelector('#cmp-cpu-box');
    const curSpec = st.cpuType ? CPU_SPECS[st.cpuType] : null;
    cpuBox.innerHTML = `<div><b>Процессоры (один тип, без лимита шт.):</b> ${curSpec && st.cpuCount > 0 ? `<span class="req-ok">${curSpec.label} × ${st.cpuCount} шт</span> (${formatHz(m.rawHz)})` : '<span class="subtext">не установлены</span>'}</div><div class="st-btn-row" id="cmp-cpu-btns"></div>`;
    const cBtns = cpuBox.querySelector('#cmp-cpu-btns');

    if (curSpec && st.cpuCount > 0) {
      const have = Math.floor(inv.getTotalAmount(st.cpuType, true));
      for (const [lbl, fn, dis, cls] of [
        [`+1 (${have})`, () => this.h.onComputeAddCpu?.(st.id, st.cpuType, 1), have < 1, ''],
        [`+5`, () => this.h.onComputeAddCpu?.(st.id, st.cpuType, 5), have < 1, ''],
        [`−1`, () => this.h.onComputeRemoveCpu?.(st.id, 1), st.cpuCount < 1, 'btn-danger'],
        [`Снять все`, () => this.h.onComputeRemoveCpu?.(st.id, st.cpuCount), st.cpuCount < 1, 'btn-danger'],
      ]) {
        const b = document.createElement('button'); b.textContent = lbl; b.disabled = dis; if (cls) b.className = cls; b.onclick = fn; cBtns.appendChild(b);
      }
    } else {
      let anyBtn = false;
      for (const spec of Object.values(CPU_SPECS)) {
        const have = Math.floor(inv.getTotalAmount(spec.id, true));
        if (have < 1 && !ctx.research.isUnlocked(spec.id === 'cpu_t1' ? 'bp_computer_core' : spec.id === 'cpu_t2' ? 'bp_server_cooling' : spec.id === 'cpu_t3' ? 'bp_computer_processor' : spec.id === 'cpu_t4' ? 'bp_cpu_t4_cluster' : 'bp_cpu_t5_quantum')) continue;
        anyBtn = true;
        const b = document.createElement('button'); b.textContent = `+ ${spec.label} (${have})`; b.disabled = have < 1;
        b.onclick = () => this.h.onComputeAddCpu?.(st.id, spec.id, 1); cBtns.appendChild(b);
      }
      if (!anyBtn) cBtns.innerHTML = '<span class="subtext">Скрафтите Процессор Т1 (10 Гц) на верстаке.</span>';
    }

    // 3 уровня охлаждения
    const coolBox = card.querySelector('#cmp-cool-box');
    coolBox.innerHTML = `<div><b>Охлаждение:</b> Воздух (${m.airCapW} Вт) • Вода (${m.waterCapW} Вт) • Хладагент (${m.cryoCapW} Вт)</div><div class="st-btn-row" id="cmp-cool-btns"></div>`;
    const kBtns = coolBox.querySelector('#cmp-cool-btns');

    const bAir = document.createElement('button'); bAir.textContent = st.coolingLevel === 'air' ? 'Воздух ✓' : 'Воздух';
    bAir.onclick = () => this.h.onComputeSetCooling?.(st.id, 'air'); kBtns.appendChild(bAir);

    if (st.hasWaterCooling) {
      const bW = document.createElement('button'); bW.textContent = st.coolingLevel === 'water' ? 'Водяное ✓' : 'Водяное';
      bW.onclick = () => this.h.onComputeSetCooling?.(st.id, 'water'); kBtns.appendChild(bW);
      const bWf = document.createElement('button'); bWf.textContent = '+Чист. вода';
      bWf.onclick = () => this.h.onComputeRefillWater?.(st.id); kBtns.appendChild(bWf);
    } else if (this.creativeInstantBuild || ctx.research.isUnlocked(COOLING_UPGRADES.water.blueprintId)) {
      const u = COOLING_UPGRADES.water, bWi = document.createElement('button');
      bWi.textContent = 'Уст. Водяное'; bWi.disabled = !this.creativeInstantBuild && !inv.hasIngredients(u.ingredients);
      bWi.title = Object.entries(u.ingredients).map(([k, v]) => `${CATALOG[k]?.name}: ${v}`).join(', ');
      bWi.onclick = () => this.h.onComputeInstallCooling?.(st.id, 'water'); kBtns.appendChild(bWi);
    }

    if (st.hasCryoCooling) {
      const bC = document.createElement('button'); bC.textContent = st.coolingLevel === 'cryo' ? 'Хладагент ✓' : 'Хладагент';
      bC.onclick = () => this.h.onComputeSetCooling?.(st.id, 'cryo'); kBtns.appendChild(bC);
      const bCf = document.createElement('button'); bCf.textContent = '+Хладагент';
      bCf.disabled = inv.getTotalAmount('coolant', true) < 0.1 || (st.coolantKg || 0) >= 39.9;
      bCf.onclick = () => this.h.onComputeRefillCoolant?.(st.id); kBtns.appendChild(bCf);
    } else if (this.creativeInstantBuild || ctx.research.isUnlocked(COOLING_UPGRADES.cryo.blueprintId)) {
      const u = COOLING_UPGRADES.cryo, bCi = document.createElement('button');
      bCi.textContent = 'Уст. Крио'; bCi.disabled = !this.creativeInstantBuild && !inv.hasIngredients(u.ingredients);
      bCi.title = Object.entries(u.ingredients).map(([k, v]) => `${CATALOG[k]?.name}: ${v}`).join(', ');
      bCi.onclick = () => this.h.onComputeInstallCooling?.(st.id, 'cryo'); kBtns.appendChild(bCi);
    }

    const bCab = document.createElement('button'); bCab.textContent = 'Кабель (EU)';
    bCab.onclick = () => { this.closeStructure(); this.h.onStartCableMode(st.id); }; kBtns.appendChild(bCab);
    return m;
  }

  renderServerRack(body, st, ctx) {
    this.renderComputeNodeControls(body, st, ctx);
    const note = document.createElement('div'); note.className = 'subtext'; note.style.textAlign = 'center';
    note.textContent = 'Подключите Серверную стойку кабелем EU к Компьютеру, чтобы суммировать Бит/сек. В Тундре и Вечной мерзлоте воздушное охлаждение держит в разы больше процессоров!';
    body.appendChild(note);
  }

  renderResearchTable(body, st, ctx) {
    $('modal-structure').querySelector('.struct-window')?.classList.add('research-tree-mode');
    this.researchWinCtrl?.attach();
    this.researchTree.render(body, st, ctx);
    return;
    const tLevel = STRUCTURE_DEFS[st.kind]?.tableLevel || 1, inv = ctx.player.inventory;
    const isAiCore = tLevel >= 4, isComputer = tLevel >= 3;
    const autoEff = isAiCore ? 1.0 : ctx.research.getAutoResearchEfficiency();
    let effectiveHz = 1, capsules = [], cluster = null;

    if (isComputer) {
      if (!isAiCore) this.renderComputeNodeControls(body, st, ctx);
      else {
        const aiHead = document.createElement('div'); aiHead.className = 'st-card';
        aiHead.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">ИИ-Ядро (60 EU/с) работает <b>только автоматически</b>, используя всю сеть ПК + Серверных стоек по кабелям EU.</div><div class="st-btn-row" style="justify-content:center"><button id="ai-cab-btn">Кабель (EU)</button></div>`;
        aiHead.querySelector('#ai-cab-btn').onclick = () => { this.closeStructure(); this.h.onStartCableMode(st.id); };
        body.appendChild(aiHead);
      }
      cluster = ctx.powerGrid.getComputeClusterFor(st, ctx.structures, ctx.world, ctx.time);
      effectiveHz = cluster.effectiveHz;
      capsules = ctx.structures.getBaseResearchCapsules(st);

      const activeNode = st.activeAutoResearchId ? ctx.research.getNode(st.activeAutoResearchId) : null;
      let autoHtml = '';
      if (autoEff > 0) {
        if (activeNode) {
          const p = ctx.research.getProgress(activeNode.id), tb = ctx.research.getTotalBytes(activeNode), pct = ctx.research.getProgressPct(activeNode.id);
          const effAutoHz = Math.max(1, Math.floor(effectiveHz * autoEff));
          const remDays = ((tb - p.doneBytes) / (effAutoHz * 1440)).toFixed(1);
          autoHtml = `<div style="margin-top:4px;padding-top:4px;border-top:1px solid #334155"><b>${isAiCore ? 'ИИ-проект' : `Авто (${Math.round(autoEff * 100)}%)`}:</b> ${activeNode.name} — <b>${formatBytes(p.doneBytes)} / ${formatBytes(tb)}</b> (${pct}% • ~${remDays} дн.) ${st.autoPauseReason ? `<span class="req-miss">• ${st.autoPauseReason}</span>` : '<span class="req-ok">• Идёт</span>'} <button id="auto-stop-btn" class="btn-danger" style="margin-left:6px;padding:2px 7px;font-size:11px">Стоп</button></div>`;
        } else {
          autoHtml = `<div class="subtext" style="margin-top:3px">${isAiCore ? 'Выберите пост-индустриальный проект ниже для автономного ИИ-исследования.' : `Автоисследование открыто (${Math.round(autoEff * 100)}% эффективности без игрока) — выберите технологию ниже.`}</div>`;
        }
      }

      const clCard = document.createElement('div'); clCard.className = 'grid-telemetry';
      clCard.innerHTML = `
        <div><b>Вычислительный кластер (1 Гц = 1 Б/мин):</b> <span class="${effectiveHz > 0 ? 'req-ok' : 'req-miss'}">${formatHz(effectiveHz)}</span> (${formatBytes(effectiveHz)}/мин) • Серверных стоек: <b>${cluster.serverCount}</b></div>
        <div class="subtext">Исследовательских капсул в базе: <b class="${capsules.length ? 'req-ok' : 'req-miss'}">${capsules.length} шт</b>${capsules.length ? ' — ресурсы тратятся пропорционально байтам' : ' — постройте Исслед. капсулу!'}</div>${autoHtml}`;
      body.appendChild(clCard);
      const stopBtn = clCard.querySelector('#auto-stop-btn');
      if (stopBtn) stopBtn.onclick = () => this.h.onSetAutoResearch?.(st.id, null);
      if (!st.powered) { const pw = document.createElement('div'); pw.className = 'dark-warn-banner'; pw.textContent = isAiCore ? 'ИИ-Ядру требуется 60 EU/с!' : 'Нет питания EU у Компьютера!'; body.appendChild(pw); }
    } else {
      const mInfo = document.createElement('div'); mInfo.className = 'subtext'; mInfo.style.textAlign = 'center';
      mInfo.innerHTML = 'Ручной стол: скорость <b>1 Гц</b> (1 Б/мин = 60 Б/ч) • Ресурсы берутся из инвентаря.';
      body.appendChild(mInfo);
    }

    const isDark = ctx.lightLevel < CONFIG.DARKNESS_THRESHOLD;
    if (isDark) { const w = document.createElement('div'); w.className = 'dark-warn-banner'; w.textContent = 'Слишком темно для исследований (<25% света)!'; body.appendChild(w); }

    const data = ctx.research.getTableOfferings(tLevel, ctx.structures.getNearbyBuiltKinds(st.x, st.y));
    if (data.allCompleted) { const c = document.createElement('div'); c.className = 'st-card'; c.style.textAlign = 'center'; c.innerHTML = `<b>${data.nextStationHint}</b>`; body.appendChild(c); return; }

    const capStock = isComputer ? ctx.research.getCapsuleStockMap(capsules) : null;
    const grid = document.createElement('div'); grid.className = 'tile-grid';

    for (const { node, nearbyOk } of data.entries) {
      const prog = ctx.research.getProgress(node.id);
      const totalB = ctx.research.getTotalBytes(node);
      const pct = ctx.research.getProgressPct(node.id);
      const minHz = node.minHz || 1;
      const hzOk = !isComputer || effectiveHz >= minHz;
      const inProgress = prog.paid || prog.doneBytes > 0.01;
      const hasAnyCapRes = isComputer && capsules.length > 0 && Object.entries(node.cost || {}).every(([k, v]) => v <= 0 || (capStock[k] || 0) > 0.0005);
      const canStudy = isComputer
        ? (st.powered && !isDark && hzOk && capsules.length > 0 && hasAnyCapRes)
        : ((prog.paid || inv.hasIngredients(node.cost)) && nearbyOk && !isDark);

      const tile = document.createElement('div');
      tile.className = `craft-tile ${canStudy ? 'available' : 'unavailable'}${inProgress ? ' research-in-progress' : ''}`;
      tile.innerHTML = `
        ${inProgress ? `<span class="research-tile-badge">${pct}%</span>` : ''}
        <div class="craft-tile-title">${node.name}</div>
        <div class="craft-tile-ico">${getIcon(node.iconKey || 's_research_table')}</div>
        <div class="subtext" style="font-size:9px;text-align:center">${formatBytes(totalB)}${isComputer ? ` • <span class="${hzOk ? 'req-ok' : 'req-miss'}">≥${formatHz(minHz)}</span>` : ''}</div>
        ${inProgress ? `<div class="research-tile-bar"><div style="width:${pct}%"></div></div>` : ''}`;

      tile.onclick = () => {
        const remSec = ctx.research.getRemainingSeconds(node.id, Math.max(1, effectiveHz));
        const remTxt = `${formatBytes(prog.doneBytes)} / ${formatBytes(totalB)} (${pct}%) • ~${fmtHours(remSec / 3600)} при ${formatHz(Math.max(1, effectiveHz))}`;
        if (!isComputer) {
          const nearName = node.requiredNearby ? STRUCTURE_DEFS[node.requiredNearby]?.name : null;
          this.openTileDetailModal({
            iconKey: node.iconKey || 's_research_table', title: node.name, desc: node.desc,
            reqs: prog.paid ? {} : node.cost, timeText: remTxt,
            extraHtml: `${prog.paid ? '<span class="req-ok">Материалы внесены ✓</span><br>' : ''}${isDark ? '<span class="req-miss">Темно!</span> ' : ''}${nearName ? `<span class="${nearbyOk ? 'req-ok' : 'req-miss'}">Рядом нужна: «${nearName}»</span>` : ''}`,
            primaryLabel: isDark ? 'Темно' : (inProgress ? 'Продолжить' : 'Изучить'), primaryDisabled: !canStudy,
            onPrimary: () => this.h.onStartResearch(st.id, node.id),
          }, inv);
          return;
        }
        // Деталка компьютерного исследования (показывает запасы в Капсулах + быструю загрузку из инвентаря)
        this.openActionModal(node.name, (mBody) => {
          const remRatio = Math.max(0, (totalB - prog.doneBytes) / Math.max(1, totalB));
          const reqLines = Object.entries(node.cost || {}).map(([id, fullAmt]) => {
            const c = CATALOG[id]; if (!c) return '';
            const disc = c.unit === 'шт' || c.unit === 'м';
            const needLeft = disc ? Math.ceil(fullAmt * remRatio) : Number((fullAmt * remRatio).toFixed(2));
            const inCap = capStock[id] || 0;
            const ok = inCap + 0.0001 >= needLeft;
            return `<div class="req-line ${ok ? 'req-ok' : (inCap > 0.001 ? '' : 'req-miss')}"><span>${c.name} (в капсуле)</span><span>${disc ? Math.floor(inCap) : fmtKg(inCap)} / ${disc ? needLeft : fmtKg(needLeft)} ${c.unit}</span></div>`;
          }).join('');
          mBody.innerHTML = `
            <div class="craft-modal-top"><div class="craft-modal-ico">${getIcon(node.iconKey || 'bio_monitor')}</div><div><p class="item-modal-desc" style="margin:0">${node.desc}</p><div class="item-modal-meta">${remTxt}</div></div></div>
            <div class="subtext">Частота кластера: <b class="${hzOk ? 'req-ok' : 'req-miss'}">${formatHz(effectiveHz)} / нужно ≥ ${formatHz(minHz)}</b> • Капсул в базе: <b class="${capsules.length ? 'req-ok' : 'req-miss'}">${capsules.length}</b></div>
            <div class="craft-modal-reqs">${reqLines}</div>
            <div class="subtext">Ресурсы уничтожаются в Капсуле постепенно на каждый байт; при нехватке — автопауза без потери прогресса.</div>
            <div class="item-modal-actions">
              ${isAiCore ? '' : `<button class="btn-confirm" id="cmp-go-btn" ${canStudy ? '' : 'disabled'}>${inProgress ? 'Продолжить' : 'Запустить'}</button>`}
              ${autoEff > 0 ? `<button class="btn-confirm" id="cmp-auto-btn" ${st.powered && hzOk && capsules.length ? '' : 'disabled'}>${isAiCore ? 'Назначить ИИ (авто)' : `Авто (${Math.round(autoEff * 100)}%)`}</button>` : ''}
              <button class="btn-eat" id="cmp-load-btn" ${capsules.length ? '' : 'disabled'}>Из инв. → Капсулу</button>
              <button class="btn-cancel" id="cmp-cls-btn">Закрыть</button>
            </div>`;
          $('cmp-cls-btn').onclick = () => this.closeActionModal();
          $('cmp-load-btn').onclick = () => { this.closeActionModal(); this.h.onLoadCapsuleFromInv?.(st.id, node.id); };
          if ($('cmp-go-btn')) $('cmp-go-btn').onclick = () => { this.closeActionModal(); this.h.onStartResearch(st.id, node.id); };
          if ($('cmp-auto-btn')) $('cmp-auto-btn').onclick = () => { this.closeActionModal(); this.h.onSetAutoResearch?.(st.id, node.id); };
        });
      };
      grid.appendChild(tile);
    }
    body.appendChild(grid);
  }

  renderDome(body, st, ctx) {
    const inv = ctx.player.inventory, dem = ctx.powerGrid.getDomeDemandEu(st, ctx.ambientTemp ?? 20), sockets = st.sockets || [];
    const tel = document.createElement('div');
    tel.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center;margin-top:6px">R=${st.radius.toFixed(1)} м • Входов: ${st.entrances.length} • Розеток: ${sockets.length} • Нагрузка: <b>${dem} EU/с</b></div>`;
    body.appendChild(tel);

    const act = document.createElement('div'); act.className = 'sq-action-grid';
    act.appendChild(makeSquareBtn({ iconKey: 'thermometer', label: st.climateOn ? 'Климат: ВКЛ' : 'Климат: ВЫКЛ', active: st.climateOn, onClick: () => { st.climateOn = !st.climateOn; this.refreshIfOpen(ctx); } }));
    act.appendChild(makeSquareBtn({ iconKey: 's_lamp', label: st.lightOn ? 'Свет: ВКЛ' : 'Свет: ВЫКЛ', active: st.lightOn, onClick: () => { st.lightOn = !st.lightOn; this.refreshIfOpen(ctx); } }));
    if (st.hasVentilation) act.appendChild(makeSquareBtn({ iconKey: 'air_filter', label: st.ventOn ? `Вент: ${Math.round(st.filterIntegrity)}%` : 'Вент: ВЫКЛ', active: st.ventOn, onClick: () => { st.ventOn = !st.ventOn; this.refreshIfOpen(ctx); } }));
    act.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    act.appendChild(makeSquareBtn({ iconKey: 's_dome_tunnel', label: 'Тоннель', onClick: () => { this.closeStructure(); this.h.onStartTunnelMode?.(st.id); } }));
    act.appendChild(makeSquareBtn({ iconKey: 'act_sleep', label: 'Спать', onClick: () => this.openSleepModal({ stId: st.id, title: 'Спать', subtitle: 'Сон в куполе' }, ctx) }));
    act.appendChild(makeSquareBtn({ iconKey: 'act_long_wait', label: 'Ожидание', onClick: () => this.openLongWaitModal(st, ctx) }));
    body.appendChild(act);

    const ctrl = document.createElement('div'); ctrl.className = 'st-card';
    ctrl.innerHTML = `<label class="subtext">Температура: <b id="dome-t-lbl">${st.targetTemp}°C</b><input type="range" id="dome-t-sl" min="16" max="28" value="${st.targetTemp}" style="width:100%"/></label>${st.hasVentilation ? `<div class="st-btn-row"><button id="dome-flt" ${inv.getTotalAmount('air_filter', true) >= 1 ? '' : 'disabled'}>Заменить фильтр (${Math.floor(inv.getTotalAmount('air_filter', true))})</button></div>` : ''}${st.hasRoofFunnel ? `<div class="subtext">Бак крыши: <b class="req-ok">${st.waterLiters.toFixed(1)}/200 л</b> <button id="dm-fl" style="margin-left:6px">В ёмкость</button> <button id="dm-dr">Попить</button></div>` : ''}`;
    body.appendChild(ctrl);
    $('dome-t-sl').oninput = () => { st.targetTemp = Number($('dome-t-sl').value); $('dome-t-lbl').textContent = `${st.targetTemp}°C`; };
    if (st.hasVentilation) $('dome-flt').onclick = () => this.h.onInstallDomeFilter(st.id);
    if (st.hasRoofFunnel) {
      $('dm-fl').onclick = () => this.h.onBarrelToFlask(st.id); $('dm-dr').onclick = () => this.h.onDrinkFromBarrel(st.id);
      const pLbl = document.createElement('label'); pLbl.className = 'rule-check'; pLbl.style.justifyContent = 'center';
      pLbl.innerHTML = `<input type="checkbox" ${st.exportToPipe ? 'checked' : ''}/> Перемещать воду в трубу`;
      pLbl.querySelector('input').onchange = (e) => { st.exportToPipe = e.target.checked; }; body.appendChild(pLbl);
    }

    if (sockets.length) {
      const sc = document.createElement('div'); sc.className = 'st-card';
      sc.innerHTML = `<div class="st-card-head">${getIcon('dome_socket')}<span>Розетки (${sockets.length}/${CONFIG.DOME.MAX_SOCKETS})</span></div>`;
      for (const sk of sockets) {
        const r = document.createElement('div'); r.className = 'socket-row';
        r.innerHTML = `<span><b>${sk.label}</b> (${sk.powered ? 'EU ✓' : '0 EU'})</span><div class="st-btn-row" style="margin:0"><button data-a="c">Кабель</button><button data-a="r" class="btn-danger">Снять</button></div>`;
        r.querySelector('[data-a="c"]').onclick = () => { this.closeStructure(); this.h.onStartCableMode(sk.id); };
        r.querySelector('[data-a="r"]').onclick = () => this.h.onRemoveDomeUpgrade?.(st.id, 'add_socket', sk.id);
        sc.appendChild(r);
      }
      body.appendChild(sc);
    }

    const wMods = st.wallModules || [];
    if (wMods.length) {
      const mc = document.createElement('div'); mc.className = 'st-card';
      mc.innerHTML = `<b>Настенные климат-модули (${wMods.length}/${CONFIG.DOME?.MAX_WALL_MODULES || 6})</b>`;
      for (const m of wMods) {
        const r = document.createElement('div'); r.className = 'socket-row';
        const stLbl = m.kind === 'air_conditioner' ? `${(m.coolantKg || 0) > 0.01 ? 'Хладагент' : `${m.demandEu || 0} EU/с`}` : `${(m.fuelKg || 0).toFixed(1)} кг`;
        r.innerHTML = `<span><b>${m.label}</b> (${stLbl})</span><div class="st-btn-row" style="margin:0"><button data-a="o">Открыть</button><button data-a="r" class="btn-danger">Снять</button></div>`;
        r.querySelector('[data-a="o"]').onclick = () => this.openDomeModule(st, m, ctx);
        r.querySelector('[data-a="r"]').onclick = () => this.h.onRemoveDomeUpgrade?.(st.id, m.kind, m.id);
        mc.appendChild(r);
      }
      body.appendChild(mc);
    }

    const ug = document.createElement('div'); ug.className = 'tile-grid';
    for (const key of ['add_socket', 'add_entrance', 'roof_solar', 'roof_funnel', 'ventilation', 'air_conditioner', 'wall_stove', 'heat_generator']) {
      const u = getDomeUpgradeDef(st, key);
      if (u.blueprintId && !this.creativeShowAllBuilds && !ctx.research.isUnlocked(u.blueprintId)) continue;
      const isMultiMod = ['air_conditioner', 'wall_stove', 'heat_generator'].includes(key);
      const hasMat = u.available && (this.creativeInstantBuild || inv.hasIngredients(u.ingredients));
      const tile = document.createElement('div'); tile.className = `craft-tile ${!u.available ? 'installed' : hasMat ? 'available' : 'unavailable'}`;
      tile.innerHTML = `<div class="craft-tile-title">${u.name}${!u.available ? ' ✓' : ''}</div><div class="craft-tile-ico">${getIcon(u.iconKey)}</div>`;
      tile.onclick = () => this.openTileDetailModal({ iconKey: u.iconKey, title: u.name, desc: u.desc, reqs: u.available ? u.ingredients : {}, timeText: u.available ? `Монтаж: ${u.minutes} мин` : 'Максимум', primaryLabel: u.available ? 'Установить' : '', primaryDisabled: !hasMat, onPrimary: () => this.h.onUpgradeDome(st.id, key), secondaryLabel: u.removable && key !== 'add_socket' && !isMultiMod ? 'Разобрать (~80%)' : '', onSecondary: u.removable && key !== 'add_socket' && !isMultiMod ? () => this.h.onRemoveDomeUpgrade?.(st.id, key, null) : null }, inv);
      ug.appendChild(tile);
    }
    body.appendChild(ug);
  }

  renderSolar(body, st) {
    const maxEu = st.kind === 'super_solar' ? 90 : CONFIG.ENERGY.SOLAR_PANEL_MAX_EU;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">Выработка: <b class="req-ok">${st.currentOutputEu || 0} / ${maxEu} EU/с</b></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderLamp(body, st, ctx) {
    const isUv = st.kind === 'uv_lamp', eu = isUv ? CONFIG.ENERGY.UV_LAMP_CONSUME_EU : CONFIG.ENERGY.LAMP_CONSUME_EU;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">${isUv ? 'УФ-свет 100% (растит культуры днём)' : 'Обычный свет 50%'} • Потребление: ${eu} EU/с</div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.lampOn ? 'Выключить' : 'Включить', active: st.lampOn, onClick: () => { st.lampOn = !st.lampOn; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderDrill(body, st, ctx) {
    const isBio = st.kind === 'bio_extractor';
    const hopStr = Object.entries(st.hopper || {}).filter(([, v]) => v > 0.01).map(([k, v]) => `${CATALOG[k]?.name || k}: ${v.toFixed(1)}`).join(' • ') || 'Бункер пуст';
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Статус: ${st.working ? `<b class="req-ok">Работает (${isBio ? 20 : CONFIG.ENERGY.DRILL_CONSUME_EU} EU/с)</b>` : `<b style="color:#fbbf24">${st.stopReason || (isBio ? 'Нужен живой улей ≤4.5 м и 20 EU/с' : 'Остановлен')}</b>`}</div><div class="subtext">Бункер: <b>${hopStr}</b></div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выключить' : 'Включить', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'crate', label: 'Забрать', disabled: (st.hopperKg || 0) < 0.05, onClick: () => this.h.onCollectDrillHopper(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);

    const cLbl = document.createElement('label'); cLbl.className = 'rule-check'; cLbl.style.justifyContent = 'center';
    cLbl.innerHTML = `<input type="checkbox" ${st.exportToConveyor ? 'checked' : ''}/> Перемещать на конвейер`;
    cLbl.querySelector('input').onchange = (e) => { st.exportToConveyor = e.target.checked; }; body.appendChild(cLbl);

    if (!isBio) {
      const rules = document.createElement('div'); rules.className = 'st-card';
      rules.innerHTML = `<b>Логика авто-отключения</b><label class="rule-check"><input type="checkbox" id="dr-solar" ${st.ruleOnlySolar ? 'checked' : ''}/> Выкл. без солнца</label><label class="subtext">Выкл., если АКБ ниже: <select id="dr-bat" class="st-select"><option value="0" ${(st.ruleMinBatPct || 0) === 0 ? 'selected' : ''}>Нет</option><option value="25" ${st.ruleMinBatPct === 25 ? 'selected' : ''}>25%</option><option value="50" ${st.ruleMinBatPct === 50 ? 'selected' : ''}>50%</option><option value="75" ${st.ruleMinBatPct === 75 ? 'selected' : ''}>75%</option></select></label><label class="subtext">Стоп при: <select id="dr-kg" class="st-select"><option value="0" ${(st.ruleStopAtKg || 0) === 0 ? 'selected' : ''}>100 кг</option><option value="20" ${st.ruleStopAtKg === 20 ? 'selected' : ''}>20 кг</option><option value="50" ${st.ruleStopAtKg === 50 ? 'selected' : ''}>50 кг</option><option value="80" ${st.ruleStopAtKg === 80 ? 'selected' : ''}>80 кг</option></select></label>`;
      body.appendChild(rules);
      $('dr-solar').onchange = () => { st.ruleOnlySolar = $('dr-solar').checked; };
      $('dr-bat').onchange = () => { st.ruleMinBatPct = Number($('dr-bat').value); };
      $('dr-kg').onchange = () => { st.ruleStopAtKg = Number($('dr-kg').value); };
    }
  }

  renderDeconStation(body, st, ctx) {
    const inv = ctx.player.inventory, fl = inv.findFlaskSlots(true).filter(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
    const hasRad = Object.values(inv.slots).some(o => o && (o.radLevel || 0) > 0);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Чистая вода: <b class="req-ok">${(st.waterLiters || 0).toFixed(1)}/50 л</b> • ${st.powered ? '<b class="req-ok">18 EU ✓</b>' : '<b class="req-miss">Нет EU</b>'}</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: 'Залить воду', disabled: !fl.length || (st.waterLiters || 0) >= 49.9, onClick: () => this.h.onPourDeconWater?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'geiger_counter', label: 'Отмыть лут', disabled: !st.powered || (st.waterLiters || 0) < 0.5 || !hasRad, onClick: () => this.h.onDeconItems?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'herb_salve', label: 'Очистить игрока', disabled: !st.powered || (st.waterLiters || 0) < 1.5 || ctx.player.radiation < 0.5, onClick: () => this.h.onDeconPlayer?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderSurvivalPod(body, st, ctx) {
    const inv = ctx.player.inventory, p = ctx.player;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Батарея: <b>${Math.round(st.podEnergyEu || 0)}/3000 EU</b> • Хладагент: <b>${(st.coolantKg || 0).toFixed(1)}/10 кг</b> • Фильтр: <b>${Math.round(st.filterIntegrity || 0)}%</b></div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_hide_tent', label: p.isHidingInTent && p.hidingTentId === st.id ? 'Выйти' : 'Укрыться', active: p.isHidingInTent && p.hidingTentId === st.id, onClick: () => { this.closeStructure(); this.h.onToggleHideInTent(st.id); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'act_sleep', label: 'Спать', onClick: () => this.openSleepModal({ stId: st.id, title: 'Спать', subtitle: 'Сон в Капсуле' }, ctx) }));
    g.appendChild(makeSquareBtn({ iconKey: 'act_long_wait', label: 'Ожидание', onClick: () => this.openLongWaitModal(st, ctx) }));
    g.appendChild(makeSquareBtn({ iconKey: 'salt', label: '+Хладагент', disabled: inv.getTotalAmount('coolant', true) < 0.2 || (st.coolantKg || 0) >= 9.9, onClick: () => this.h.onRefuelPodCoolant?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'air_filter', label: 'Фильтр', disabled: inv.getTotalAmount('air_filter', true) < 1 || (st.filterIntegrity || 0) >= 99, onClick: () => this.h.onInstallDomeFilter(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderIndustryMachine(body, st, ctx) {
    const inv = ctx.player.inventory, gHtml = this.renderGridStatsHtml(st), g = document.createElement('div'); g.className = 'sq-action-grid';
    if (st.kind === 'offshore_pump') {
      const dem = ctx.powerGrid.getOffshorePumpDemandEu(ctx.ambientTemp ?? 15);
      body.innerHTML = `${gHtml}<div class="st-card" style="text-align:center"><div>Вода (${st.sourceWaterType}): <b>${(st.waterLiters || 0).toFixed(1)}/50 л</b></div><div class="subtext">Расход: <b>${dem} EU/с</b>${(ctx.ambientTemp ?? 15) < 0 ? ' (подогрев в мороз!)' : ''}</div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
      g.appendChild(makeSquareBtn({ iconKey: 'act_water_out', label: 'В ёмкость', disabled: (st.waterLiters || 0) < 0.05, onClick: () => this.h.onBarrelToFlask(st.id) }));
    } else if (st.kind === 'water_purifier') {
      const by = Object.entries(st.hopper || {}).filter(([, v]) => v > 0.01).map(([k, v]) => `${CATALOG[k]?.name}: ${v.toFixed(2)} кг`).join(', ') || 'пусто';
      body.innerHTML = `${gHtml}<div class="st-card" style="text-align:center"><div>Вход (${st.inputWaterType}): <b>${(st.inputWaterLiters || 0).toFixed(1)} л</b> → Чист.: <b class="req-ok">${(st.waterLiters || 0).toFixed(1)}/100 л</b></div><div class="subtext">Фильтр: <b>${Math.round(st.filterIntegrity || 0)}%</b> • Соль/Слизь: <b>${by}</b></div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
      g.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: '+Сырая', onClick: () => this.h.onIndustryAction?.(st.id, 'pour_raw_water') }));
      g.appendChild(makeSquareBtn({ iconKey: 'act_water_out', label: 'В ёмкость', disabled: (st.waterLiters || 0) < 0.05, onClick: () => this.h.onBarrelToFlask(st.id) }));
      g.appendChild(makeSquareBtn({ iconKey: 'air_filter', label: 'Фильтр', disabled: inv.getTotalAmount('air_filter', true) < 1 || (st.filterIntegrity || 0) >= 99, onClick: () => this.h.onInstallDomeFilter(st.id) }));
      g.appendChild(makeSquareBtn({ iconKey: 'salt', label: 'Забрать', disabled: (st.hopperKg || 0) < 0.05, onClick: () => this.h.onCollectDrillHopper(st.id) }));
    } else if (st.kind === 'pumpjack') {
      body.innerHTML = `${gHtml}<div class="st-card" style="text-align:center"><div>Сырая нефть: <b>${(st.oilLiters || 0).toFixed(1)} / 100 л</b> (${CONFIG.ENERGY.PUMPJACK_EU} EU/с)</div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
      g.appendChild(makeSquareBtn({ iconKey: 'crude_oil', label: 'Забрать', disabled: (st.oilLiters || 0) < 0.1, onClick: () => this.h.onIndustryAction?.(st.id, 'take_oil') }));
    } else if (st.kind === 'oil_refinery') {
      body.innerHTML = `${gHtml}<div class="st-card" style="text-align:center"><div>Нефть: <b>${(st.oilLiters || 0).toFixed(1)} л</b> • Чист. вода: <b class="req-ok">${(st.waterLiters || 0).toFixed(1)} л</b></div><div class="subtext">Топливо: <b style="color:#facc15">${(st.fuelLiters || 0).toFixed(1)} кг</b> • Полимеры: <b>${(st.hopper?.polymer_resin || 0).toFixed(2)} кг</b></div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
      g.appendChild(makeSquareBtn({ iconKey: 'crude_oil', label: '+Нефть', disabled: inv.getTotalAmount('crude_oil', true) < 0.1, onClick: () => this.h.onIndustryAction?.(st.id, 'load_oil') }));
      g.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: '+Чист. вода', onClick: () => this.h.onIndustryAction?.(st.id, 'load_clean_water') }));
      g.appendChild(makeSquareBtn({ iconKey: 'fuel', label: 'Топливо', disabled: (st.fuelLiters || 0) < 0.1, onClick: () => this.h.onIndustryAction?.(st.id, 'take_fuel') }));
      g.appendChild(makeSquareBtn({ iconKey: 'slime', label: 'Полимеры', disabled: (st.hopperKg || 0) < 0.05, onClick: () => this.h.onCollectDrillHopper(st.id) }));
    }
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);

    const pLbl = document.createElement('label'); pLbl.className = 'rule-check'; pLbl.style.justifyContent = 'center';
    pLbl.innerHTML = `<input type="checkbox" ${st.exportToPipe ? 'checked' : ''}/> Перемещать жидкость в трубу`;
    pLbl.querySelector('input').onchange = (e) => { st.exportToPipe = e.target.checked; }; body.appendChild(pLbl);

    if (st.kind === 'water_purifier' || st.kind === 'oil_refinery') {
      const cLbl = document.createElement('label'); cLbl.className = 'rule-check'; cLbl.style.justifyContent = 'center';
      cLbl.innerHTML = `<input type="checkbox" ${st.exportToConveyor ? 'checked' : ''}/> Перемещать твёрдый продукт на конвейер`;
      cLbl.querySelector('input').onchange = (e) => { st.exportToConveyor = e.target.checked; }; body.appendChild(cLbl);
    }
  }

  renderVehicle(body, st, ctx) {
    const inv = ctx.player.inventory, veh = ctx.vehicles, wear = Number((st.wearPct || 0).toFixed(1)), eff = veh.getEfficiencyMult(st);
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    if (st.kind === 'rover') {
      const loadKg = veh.getCargoWeightKg ? veh.getCargoWeightKg(st, ctx.player) : 0, wMul = veh.getWeightFuelMult ? veh.getWeightFuelMult(st, ctx.player) : 1;
      body.innerHTML = `<div class="st-card" style="text-align:center"><div>Топливо: <b style="color:#facc15">${(st.fuelKg || 0).toFixed(1)}/50 кг</b> • Износ: <b class="${wear >= 85 ? 'req-miss' : ''}">${wear}%</b> (×${eff})</div><div class="subtext">28 км/ч • Загрузка: <b>${loadKg} кг</b> (расход ×${wMul}) • Клавиша E — выйти</div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 's_rover', label: 'За руль', disabled: wear >= 100 || (st.fuelKg || 0) <= 0.01, onClick: () => { this.closeStructure(); this.h.onMountVehicle?.(st.id); } }));
      g.appendChild(makeSquareBtn({ iconKey: 's_chest', label: 'Багажник', onClick: () => { this.closeStructure(); this.h.onOpenChestInventory(st); } }));
      g.appendChild(makeSquareBtn({ iconKey: 'fuel', label: '+Топливо', disabled: inv.getTotalAmount('fuel', true) < 0.1 || (st.fuelKg || 0) >= 49.9, onClick: () => this.h.onVehicleAction?.(st.id, 'refuel') }));
      g.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: 'Ремонт', disabled: wear <= 0.5, onClick: () => this.h.onVehicleAction?.(st.id, 'repair') }));
      body.appendChild(g); return;
    }
    if (st.kind === 'drone') {
      const ds = veh.getDroneStats(st), loadKg = veh.getCargoWeightKg ? veh.getCargoWeightKg(st, ctx.player) : 0, wMul = veh.getWeightFuelMult ? veh.getWeightFuelMult(st, ctx.player) : 1;
      body.innerHTML = `<div class="st-card" style="text-align:center"><div>Заряд: <b class="req-ok">${Math.round(st.energyEu || 0)}/${ds.maxEnergyEu} EU</b> • Износ: <b class="${wear >= 85 ? 'req-miss' : ''}">${wear}%</b> (×${eff})</div><div class="subtext">Масса: <b>${loadKg} кг</b> (расход ×${wMul}) • Модули (${ds.mods.length}/4): АКБ×${ds.batCount} • Солн×${ds.solarCount} • Груз×${ds.cargoCount} • Капсула: ${ds.hasCockpit ? '✓' : 'нет'}</div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 's_drone', label: 'Взлететь', disabled: wear >= 100 || !ds.hasCockpit || (st.energyEu || 0) <= 5, onClick: () => { this.closeStructure(); this.h.onMountVehicle?.(st.id); } }));
      if (ds.cargoCount > 0) g.appendChild(makeSquareBtn({ iconKey: 'crate', label: `Груз (${ds.cargoMaxKg} кг)`, onClick: () => { st.dynamicStorageSlots = ds.cargoSlots; st.dynamicMaxWeightKg = ds.cargoMaxKg; this.closeStructure(); this.h.onOpenChestInventory(st); } }));
      g.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: 'Ремонт', disabled: wear <= 0.5, onClick: () => this.h.onVehicleAction?.(st.id, 'repair') }));
      g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
      body.appendChild(g);
      const mc = document.createElement('div'); mc.className = 'st-card';
      mc.innerHTML = `<b>Модули Дрона (${ds.mods.length}/4)</b><div class="st-btn-row" id="dm-add"></div><div id="dm-cur" style="display:flex;flex-direction:column;gap:4px"></div>`;
      body.appendChild(mc);
      for (const id of ['drone_mod_battery', 'drone_mod_solar', 'drone_mod_cargo', 'drone_mod_cockpit']) {
        const have = Math.floor(inv.getTotalAmount(id, true)), b = document.createElement('button');
        b.textContent = `+ ${CATALOG[id].name.replace('Модуль дрона: ', '')} (${have})`; b.disabled = have < 1 || ds.mods.length >= 4;
        b.onclick = () => this.h.onVehicleAction?.(st.id, 'add_mod', id); mc.querySelector('#dm-add').appendChild(b);
      }
      ds.mods.forEach((m, idx) => {
        const r = document.createElement('div'); r.className = 'socket-row';
        r.innerHTML = `<span>${idx + 1}. ${CATALOG[`drone_mod_${m}`]?.name || m}</span><button class="btn-danger" style="padding:3px 8px">Снять</button>`;
        r.querySelector('button').onclick = () => this.h.onVehicleAction?.(st.id, 'rem_mod', idx); mc.querySelector('#dm-cur').appendChild(r);
      });
      return;
    }
    if (st.kind === 'rocket_pad') {
      const beacons = ctx.structures.structures.filter(s => s.built && s.kind === 'landing_beacon');
      body.innerHTML = `<div class="st-card" style="text-align:center"><div>Топливо Ракеты: <b style="color:#facc15">${(st.fuelKg || 0).toFixed(1)}/100 кг</b> • Износ: <b class="${wear >= 85 ? 'req-miss' : ''}">${wear}%</b> (×${eff})</div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 'fuel', label: '+Топливо', disabled: inv.getTotalAmount('fuel', true) < 0.1 || (st.fuelKg || 0) >= 99.9, onClick: () => this.h.onVehicleAction?.(st.id, 'refuel') }));
      g.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: 'Ремонт', disabled: wear <= 0.5, onClick: () => this.h.onVehicleAction?.(st.id, 'repair') }));
      body.appendChild(g);
      const bList = document.createElement('div'); bList.style.cssText = 'display:flex;flex-direction:column;gap:6px';
      if (!beacons.length) bList.innerHTML = `<div class="subtext" style="text-align:center">Постройте Посадочный маяк в целевом биоме для перелёта.</div>`;
      for (const bc of beacons) {
        const fp = veh.getRocketFlightPlan(st, bc, ctx.player), row = document.createElement('div'); row.className = 'respawn-option';
        row.innerHTML = `<div><strong>Маяк — «${bc.biomeName}» (${Math.round(bc.x)}, ${Math.round(bc.y)})</strong><div class="subtext ${fp.canLaunch ? '' : 'req-miss'}">${fp.distM} м • Топливо: ${fp.fuelCost} кг (вес ${fp.loadKg || 0} кг, ×${fp.weightMult || 1})${fp.blocked.length ? ` • ${fp.blocked[0]}` : ''}</div></div><button class="craft-btn" style="padding:7px 12px" ${fp.canLaunch ? '' : 'disabled'}>Запуск 🚀</button>`;
        row.querySelector('button').onclick = () => { this.closeStructure(); this.h.onLaunchRocket?.(st.id, bc.id); }; bList.appendChild(row);
      }
      body.appendChild(bList);
    }
  }

  renderProcessorStation(body, st, ctx) {
    const inv = ctx.player.inventory, isSuper = st.kind === 'super_processor';
    const euNeed = isSuper ? 60 : 25, spdMult = isSuper ? 3 : 1;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">${isSuper ? 'Сверхпереработчик (×3 скорости, 60 EU/с)' : 'Высокотехнологичное производство (25 EU/с)'}. ${st.powered ? '<b class="req-ok">EU ✓</b>' : `<b class="req-miss">Нужно ${euNeed} EU/с!</b>`}</div>`;
    const act = document.createElement('div'); act.className = 'sq-action-grid';
    act.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(act);
    const recs = REGISTRY.list('recipes').filter(r => r.station === 'processor' && CATALOG[r.output] && (this.creativeInstantCraft || ctx.research.isUnlocked(r.blueprintId)));
    const grid = document.createElement('div'); grid.className = 'tile-grid';
    for (const r of recs) {
      const out = CATALOG[r.output];
      const plan = planCraft(r, 1, inv, ctx.research, true, true);
      const ok = this.creativeInstantCraft || (st.powered && plan.ok);
      const tile = document.createElement('div'); tile.className = `craft-tile ${ok ? 'available' : 'unavailable'}`;
      tile.innerHTML = `<div class="craft-tile-title">${out.name}</div><div class="craft-tile-ico">${getIcon(out.iconKey)}</div>`;
      tile.onclick = () => {
        const rawMin = plan.ok ? plan.totalMinutes : r.gameMinutes;
        const estMin = Number(Math.max(1, rawMin / spdMult).toFixed(1));
        const chainHtml = plan.ok && plan.hasIntermediates
          ? `<div class="craft-chain-note"><b>Очередь:</b> ${plan.steps.map((s, idx) => `${idx + 1}. ${CATALOG[s.recipe.output]?.name || s.recipe.output} ×${s.count}`).join(' → ')}</div>`
          : '';
        this.openTileDetailModal({
          iconKey: out.iconKey, title: out.name, desc: out.desc || '', reqs: r.ingredients,
          timeText: `Время: ${estMin} мин${isSuper ? ' (×3 ⚡)' : ''}`,
          extraHtml: `${st.powered ? '' : `<span class="req-miss">Нет ${euNeed} EU/с!</span>`}${chainHtml}`,
          primaryLabel: this.creativeInstantCraft ? 'Создать (Творч.)' : (st.powered ? 'Произвести' : 'Нет EU'), primaryDisabled: !ok,
          onPrimary: () => this.h.onProcessorCraft?.(r.id, spdMult),
        }, inv);
      };
      grid.appendChild(tile);
    }
    body.appendChild(grid);
  }

  renderMolecularAssembler(body, st, ctx) {
    const inv = ctx.player.inventory;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">Молекулярная 3D-печать ИИ (80 EU/с). ${st.powered ? '<b class="req-ok">EU ✓</b>' : '<b class="req-miss">Нужно 80 EU/с!</b>'}</div>`;
    const act = document.createElement('div'); act.className = 'sq-action-grid';
    act.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(act);
    const recs = REGISTRY.list('recipes').filter(r => r.station === 'molecular' && CATALOG[r.output] && (this.creativeInstantCraft || ctx.research.isUnlocked(r.blueprintId)));
    const grid = document.createElement('div'); grid.className = 'tile-grid';
    for (const r of recs) {
      const out = CATALOG[r.output];
      const plan = planCraft(r, 1, inv, ctx.research, true, 'molecular');
      const ok = this.creativeInstantCraft || (st.powered && plan.ok);
      const tile = document.createElement('div'); tile.className = `craft-tile ${ok ? 'available' : 'unavailable'}`;
      tile.innerHTML = `<div class="craft-tile-title">${out.name}</div><div class="craft-tile-ico">${getIcon(out.iconKey)}</div>`;
      tile.onclick = () => this.openTileDetailModal({
        iconKey: out.iconKey, title: out.name, desc: out.desc || '', reqs: r.ingredients,
        timeText: `Время печати: ${plan.ok ? plan.totalMinutes : r.gameMinutes} мин`,
        extraHtml: st.powered ? '' : '<span class="req-miss">Нет 80 EU/с!</span>',
        primaryLabel: this.creativeInstantCraft ? 'Напечатать (Творч.)' : (st.powered ? 'Напечатать' : 'Нет EU'), primaryDisabled: !ok,
        onPrimary: () => this.h.onMolecularCraft?.(r.id),
      }, inv);
      grid.appendChild(tile);
    }
    body.appendChild(grid);
  }

  renderOxygenStation(body, st, ctx) {
    const inv = ctx.player.inventory;
    const fl = inv.findFlaskSlots(true).filter(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
    const needRefill = inv.findAllOxygenTanks().filter(t => (t.item.o2Pct ?? 0) < 99.5);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Чистая вода: <b class="req-ok">${(st.waterLiters || 0).toFixed(1)} / 40 л</b> • ${st.powered ? '<b class="req-ok">18 EU ✓</b>' : '<b class="req-miss">Нет 18 EU/с</b>'}</div><div class="subtext">0.5 л чистой воды → заправка баллона O₂ до 100% (нужно заправить: ${needRefill.length} шт)</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: '+Чист. вода', disabled: !fl.length || (st.waterLiters || 0) >= 39.9, onClick: () => this.h.onRefillO2StationWater?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'oxygen_tank', label: 'Заправить O₂', disabled: !st.powered || (st.waterLiters || 0) < 0.5 || !needRefill.length, onClick: () => this.h.onRefillOxygenTank?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderCryoPod(body, st, ctx) {
    const inv = ctx.player.inventory;
    const ready = Boolean(st.powered && (st.coolantKg || 0) > 0.01 && (st.bioExoticStock || 0) > 0.01);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Хладагент: <b>${(st.coolantKg || 0).toFixed(2)} / 15 кг</b> • Экзот. биоматериал: <b>${(st.bioExoticStock || 0).toFixed(2)} / 12 шт</b></div><div class="subtext">20 EU/с • Расход: 0.015 кг хладагента/сут и 1 экзот. биоматериал/30 сут.</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'coolant', label: '+Хладагент', disabled: inv.getTotalAmount('coolant', true) < 0.1 || (st.coolantKg || 0) >= 14.9, onClick: () => this.h.onLoadCryoCoolant?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'bio_exotic', label: '+Экзот. био', disabled: inv.getTotalAmount('bio_exotic', true) < 1 || (st.bioExoticStock || 0) >= 12, onClick: () => this.h.onLoadCryoBio?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);

    const card = document.createElement('div'); card.className = 'st-card';
    card.innerHTML = `<div class="craft-qty-head"><span>Длительность криостазиса:</span><b id="cryo-d-lbl">30 сут</b></div><input type="range" id="cryo-d-sl" min="1" max="360" step="1" value="30"/><div class="st-btn-row" id="cryo-presets"></div><div class="item-modal-actions"><button class="btn-confirm" id="cryo-go-btn" ${ready ? '' : 'disabled'}>Погрузиться в криостазис</button></div>`;
    const sl = card.querySelector('#cryo-d-sl'), lbl = card.querySelector('#cryo-d-lbl');
    sl.oninput = () => { lbl.textContent = `${sl.value} сут`; };
    for (const d of [7, 30, 90, 180, 360]) {
      const b = document.createElement('button'); b.textContent = `${d} д`;
      b.onclick = () => { sl.value = String(d); lbl.textContent = `${d} сут`; };
      card.querySelector('#cryo-presets').appendChild(b);
    }
    card.querySelector('#cryo-go-btn').onclick = () => { const days = Math.max(1, Number(sl.value) || 30); this.closeStructure(); this.h.onStartCryoStasis?.(st.id, days); };
    body.appendChild(card);
  }

  renderMagmaGenerator(body, st, ctx) {
    const haveM = Math.floor(ctx.player.inventory.getTotalAmount('magma_crystal', true));
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>${st.running ? '<b class="req-ok">Работает (+650 EU/с)</b>' : '<b style="color:#fbbf24">Остановлен</b>'}</div><div class="subtext">Запас: <b>${(st.magmaHoursLeft || 0).toFixed(1)} ч</b> (1 магма-кристалл = 24 ч) • Есть: ${haveM} шт</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'magma_crystal', label: '+Кристалл', disabled: haveM < 1, onClick: () => this.h.onLoadMagmaFuel?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderCargoDronePad(body, st, ctx) {
    const others = ctx.structures.structures.filter(s => s.built && s.kind === 'cargo_drone_pad' && s.id !== st.id);
    const flightTxt = st.cargoInFlight ? `<b class="req-ok">Дрон в пути (~${Math.max(1, Math.round((st.cargoFlightTimerSec || 0) / 60))} мин)</b>` : (st.targetPadId ? 'Ожидает груз для отправки' : 'Режим приёмника');
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>${flightTxt}</div><div class="subtext">25 EU/с • 5×5 (400 кг) • Поддерживает конвейеры</div><label class="subtext">Целевая площадка: <select id="cdp-tgt" class="st-select"><option value="">— Приёмник —</option>${others.map(o => `<option value="${o.id}" ${st.targetPadId === o.id ? 'selected' : ''}>${o.biomeName} (${Math.round(o.x)}, ${Math.round(o.y)})</option>`).join('')}</select></label></div>`;
    body.querySelector('#cdp-tgt').onchange = (e) => this.h.onSetCargoTarget?.(st.id, e.target.value || null);
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 's_chest', label: 'Склад', onClick: () => { this.closeStructure(); this.h.onOpenChestInventory(st); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderStormShield(body, st, ctx) {
    const on = Boolean(st.powered && st.enabled !== false);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Статус: ${on ? '<b class="req-ok">Щит активен (R = 28 м, 45 EU/с)</b>' : '<b style="color:#fbbf24">Неактивен</b>'}</div><div class="subtext">100% защита базы и посевов от ветра, ливней, кислотных дождей и экстремальных бурь.</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderDomeModuleBody(dome, mod, ctx) {
    const body = $('struct-modal-body');
    $('struct-modal-title').textContent = `${mod.label || mod.kind} (${dome.name})`;
    body.innerHTML = '';
    const isAc = mod.kind === 'air_conditioner';
    const maxF = mod.kind === 'heat_generator' ? 25 : 15;
    const card = document.createElement('div'); card.className = 'st-card';
    card.innerHTML = isAc
      ? `<div>Режим: <b>${mod.mode === 'cool' ? 'Охлаждение' : mod.mode === 'heat' ? 'Обогрев' : 'Авто'}</b> • Хладагент: <b>${(mod.coolantKg || 0).toFixed(2)} / 10 кг</b></div><div class="subtext">${mod.activeNow ? `<span class="req-ok">Активен (${mod.demandEu || 0} EU/с)</span>` : (mod.enabled === false ? 'Выключен' : 'Ожидание')}</div><label class="subtext">Целевая температура: <b id="dm-t-lbl">${mod.targetTemp ?? 21}°C</b><input type="range" id="dm-t-sl" min="16" max="28" value="${mod.targetTemp ?? 21}" style="width:100%"/></label><div class="st-btn-row"><button data-m="auto">Авто</button><button data-m="cool">Охлажд.</button><button data-m="heat">Обогрев</button></div>`
      : `<div>Топливо (${CATALOG[mod.fuelType]?.name || 'дрова'}): <b>${(mod.fuelKg || 0).toFixed(2)} / ${maxF} кг</b> • Расход EU: <b>0 EU/с</b></div><div class="subtext">${mod.lit ? '<span style="color:#fb923c">Работает</span>' : 'Потушен'}</div><label class="subtext">Цель обогрева: <b id="dm-t-lbl">${mod.targetTemp ?? 21}°C</b><input type="range" id="dm-t-sl" min="16" max="28" value="${mod.targetTemp ?? 21}" style="width:100%"/></label>`;
    body.appendChild(card);
    card.querySelector('#dm-t-sl').oninput = (e) => { card.querySelector('#dm-t-lbl').textContent = `${e.target.value}°C`; this.h.onDomeModuleAction?.(dome.id, mod.id, 'temp', Number(e.target.value)); };
    if (isAc) card.querySelectorAll('[data-m]').forEach(b => { b.onclick = () => this.h.onDomeModuleAction?.(dome.id, mod.id, 'mode', b.dataset.m); });
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: isAc ? 'act_power_on' : (mod.lit ? 'act_fire_off' : 'act_fire_on'), label: isAc ? (mod.enabled === false ? 'Вкл' : 'Выкл') : (mod.lit ? 'Потушить' : 'Разжечь'), active: isAc ? mod.enabled !== false : Boolean(mod.lit), onClick: () => this.h.onDomeModuleAction?.(dome.id, mod.id, 'toggle') }));
    g.appendChild(makeSquareBtn({ iconKey: isAc ? 'coolant' : 'coal', label: isAc ? '+Хладагент' : '+Топливо', onClick: () => this.h.onDomeModuleAction?.(dome.id, mod.id, isAc ? 'add_coolant' : 'add_fuel') }));
    g.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: 'Снять (~80%)', danger: true, onClick: () => this.h.onDomeModuleAction?.(dome.id, mod.id, 'remove') }));
    body.appendChild(g);
  }

  renderCrystalGenerator(body, st, ctx) {
    const haveC = Math.floor(ctx.player.inventory.getTotalAmount('energy_crystal', true));
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>${st.running ? '<b class="req-ok">Работает (+180 EU/с)</b>' : '<b style="color:#fbbf24">Остановлен</b>'}</div><div class="subtext">Запас: <b>${(st.crystalHoursLeft || 0).toFixed(1)} ч</b> (1 кристалл = 12 ч) • Есть: ${haveC} шт</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'salt', label: '+Кристалл', disabled: haveC < 1, onClick: () => this.h.onLoadCrystalFuel?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  renderBioCultivation(body, st, ctx) {
    const def = STRUCTURE_DEFS[st.kind], inv = ctx.player.inventory, cat = ctx.structures.getBioCatalogFor(st);
    const cur = cat.find(x => x.id === st.bioTargetId), fDef = CATALOG[def.feedItemId], haveF = inv.getTotalAmount(def.feedItemId, true), pct = Math.round(st.bioProgressPct || 0);
    let stTxt = cur ? `Растёт: <b>${cur.name}</b> (${pct}%)` : 'Выберите образец ниже';
    if (st.bioReadyLoot) { const ld = CATALOG[st.bioReadyLoot.id]; stTxt = st.bioReadyLoot.spoiled ? `<b class="req-miss">Сбой среды → ${st.bioReadyLoot.amount} ${ld?.unit} ${ld?.name}</b>` : `<b class="req-ok">Готово: ${st.bioReadyLoot.amount} ${ld?.unit} ${ld?.name}!</b>`; }
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>${stTxt}</div><div class="task-bar-bg"><div style="width:${st.bioReadyLoot ? 100 : pct}%;height:100%;background:${st.bioReadyLoot?.spoiled ? '#ef4444' : '#4ade80'}"></div></div><div class="subtext">${fDef?.name}: <b>${(st.bioFeedKg || 0).toFixed(1)}/${def.maxFeedKg} кг</b> (есть: ${haveF.toFixed(1)} кг) • ${def.consumeEu} EU/с</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: fDef?.iconKey || 'slime', label: `+${fDef?.name}`, disabled: haveF < 0.1 || (st.bioFeedKg || 0) >= def.maxFeedKg - 0.05, onClick: () => this.h.onBioAction?.(st.id, 'feed') }));
    g.appendChild(makeSquareBtn({ iconKey: 'crate', label: 'Собрать', disabled: !st.bioReadyLoot, onClick: () => this.h.onBioAction?.(st.id, 'harvest') }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
    const tg = document.createElement('div'); tg.className = 'tile-grid';
    for (const it of cat) {
      const tile = document.createElement('div'); tile.className = `craft-tile ${st.bioTargetId === it.id ? 'installed' : 'available'}`;
      tile.innerHTML = `<div class="craft-tile-title">${it.name}</div><div class="craft-tile-ico">${getIcon(it.iconKey)}</div>`;
      tile.onclick = () => this.h.onBioAction?.(st.id, 'select', it.id); tg.appendChild(tile);
    }
    body.appendChild(tg);
  }

  renderWeaponBench(body, st, ctx) {
    const inv = ctx.player.inventory;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">Моды оружия (15 EU/с). 1 апгрейд: <b>1 Электросхема + 1 кг Железа</b>.</div>`;
    const act = document.createElement('div'); act.className = 'sq-action-grid';
    act.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } })); body.appendChild(act);
    const weapons = Object.entries(inv.slots).filter(([sid, o]) => o && (sid.startsWith('belt-') || sid.startsWith('grid-')) && (CATALOG[o.id]?.usesBulletAmmo || CATALOG[o.id]?.isSprayer));
    if (!weapons.length) { body.innerHTML += `<div class="st-card" style="text-align:center">Возьмите огнестрел/распылитель в инвентарь или на пояс.</div>`; return; }
    const canPay = st.powered && inv.hasIngredients({ circuit_board: 1, iron_ingot: 1.0 });
    for (const [sid, obj] of weapons) {
      const def = CATALOG[obj.id], acc = obj.accMod || 0, rof = obj.rofMod || 0, c = document.createElement('div'); c.className = 'st-card';
      c.innerHTML = `<div class="st-card-head">${getIcon(def.iconKey)}<span>${def.name}</span></div><div class="subtext">Точность ур.${acc}/3 (-${acc * 22}%) • Скоростр. ур.${rof}/3 (-${rof * 15}%)</div><div class="st-btn-row"><button data-m="acc" ${(!canPay || acc >= 3) ? 'disabled' : ''}>+Точность</button><button data-m="rof" ${(!canPay || rof >= 3) ? 'disabled' : ''}>+Скоростр.</button></div>`;
      c.querySelector('[data-m="acc"]').onclick = () => this.h.onUpgradeWeapon?.(st.id, sid, 'acc');
      c.querySelector('[data-m="rof"]').onclick = () => this.h.onUpgradeWeapon?.(st.id, sid, 'rof'); body.appendChild(c);
    }
  }

  renderAutoDoc(body, st, ctx) {
    const inv = ctx.player.inventory, im = ctx.player.implants || { ocular: 0, metabolic: 0, motor: 0, immune: 0 };
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">Автодок (35 EU/с): вживление биоимплантов ур. 1–3 (30 мин). При смерти выпадают в лут.</div>`;
    const act = document.createElement('div'); act.className = 'sq-action-grid';
    act.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } })); body.appendChild(act);
    for (const [key, title, desc] of [['ocular', 'Глазной', 'Разброс -15/-28/-40%'], ['metabolic', 'Метаболический', 'Еда/вода -15/-28/-40%'], ['motor', 'Моторный', 'Скорость +10/20/30%, вес +8/16/25 кг, добыча +15/30/45%'], ['immune', 'Иммунный', 'Реген ×1.5/2.2/3, +1/2/3 токс./кисл., +10/20/30% рад.']]) {
      const lvl = im[key] || 0, id = `implant_${key}`, have = Math.floor(inv.getTotalAmount(id, true)), c = document.createElement('div'); c.className = 'st-card';
      c.innerHTML = `<div class="st-card-head">${getIcon(CATALOG[id]?.iconKey)}<span>${title} — ур. ${lvl}/3</span></div><div class="subtext">${desc} • В инвентаре: ${have} шт</div><div class="st-btn-row"><button ${(lvl >= 3 || have < 1 || !st.powered) ? 'disabled' : ''}>${lvl >= 3 ? 'Максимум' : (!st.powered ? 'Нужно 35 EU/с' : `Вживить (ур.${lvl + 1})`)}</button></div>`;
      c.querySelector('button').onclick = () => this.h.onInstallImplant?.(st.id, key); body.appendChild(c);
    }
  }

  renderQuantumBeacon(body, st, ctx) {
    const cur = Math.round(st.beaconChargeEu || 0), pct = Math.min(100, Number(((cur / 50000) * 100).toFixed(1))), ready = Boolean(st.beaconReady || cur >= 50000);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Заряд Маяка: <b class="${ready ? 'req-ok' : ''}">${cur.toLocaleString('ru-RU')} / 50 000 EU (${pct}%)</b></div><div class="task-bar-bg" style="height:10px"><div style="width:${pct}%;height:100%;background:${ready ? '#4ade80' : '#38bdf8'}"></div></div><div class="subtext">${ready ? '<b class="req-ok">МАЯК ГОТОВ! Выберите финал колонии.</b>' : 'Требуется подача 150 EU/с (Кристальный генератор).'}</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    if (!ready) g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Пауза' : 'Заряжать', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    else {
      g.appendChild(makeSquareBtn({ iconKey: 's_rocket', label: 'Эвакуация 🚀', active: true, onClick: () => { this.closeStructure(); this.h.onTriggerVictory?.('evac'); } }));
      g.appendChild(makeSquareBtn({ iconKey: 's_dome', label: 'ИИ-автономия 🤖', active: true, onClick: () => { this.closeStructure(); this.h.onTriggerVictory?.('ai_autonomy'); } }));
    }
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  }

  showVictoryModal(mode, stats, onContinueSandbox) {
    let ov = $('modal-victory');
    if (!ov) { ov = document.createElement('div'); ov.id = 'modal-victory'; ov.className = 'modal'; $('game-root').appendChild(ov); }
    const isEvac = mode === 'evac';
    ov.innerHTML = `
      <div class="victory-window">
        <h2>${isEvac ? 'ПОБЕДА: Квантовая эвакуация!' : 'ПОБЕДА: ИИ-автономия колонии!'}</h2>
        <p>${isEvac ? 'Квантовый маяк передал сигнал бедствия. Спасательный корабль вышел на орбиту — экспедиция завершена!' : 'ИИ-ядро взяло под контроль энергосети, купола и гидропонику. Враждебная планета стала новым домом!'}</p>
        <div class="victory-stats-grid">
          <div class="vstat-row"><span>Прожито:</span><b>Год ${stats.year}, День ${stats.days} (${stats.subseason})</b></div>
          <div class="vstat-row"><span>Открыто биомов:</span><b>${stats.biomesDiscovered} / ${stats.biomesTotal}</b></div>
          <div class="vstat-row"><span>Разведано чанков:</span><b>${stats.chunksExplored}</b></div>
          <div class="vstat-row"><span>Изучено технологий:</span><b>${stats.researchDone} / ${stats.researchTotal}</b></div>
          <div class="vstat-row"><span>Построено структур:</span><b>${stats.structuresBuilt} (куполов: ${stats.domesBuilt})</b></div>
          <div class="vstat-row"><span>Создано предметов:</span><b>${stats.craftedCount}</b></div>
          <div class="vstat-row"><span>Добыто зверей/врагов:</span><b>${stats.killsCount}</b></div>
          <div class="vstat-row"><span>Смертей:</span><b>${stats.deathsCount}</b></div>
        </div>
        <div class="item-modal-actions"><button class="btn-confirm" id="vic-sandbox-btn">Продолжить в песочнице</button><button class="btn-eat" id="vic-newgame-btn">Новая игра</button></div>
      </div>`;
    ov.classList.remove('hidden');
    $('vic-sandbox-btn').onclick = () => { ov.classList.add('hidden'); onContinueSandbox?.(); };
    $('vic-newgame-btn').onclick = () => window.location.reload();
  }

  renderRespawnList(structures, onPick, world = null, time = null) {
    const box = $('respawn-list'); box.innerHTML = '';
    const pts = [...structures.getRespawnPoints(world, time), { id: 'origin', name: 'Стартовая точка', biome: 'Поляна', status: 'Комфортная среда (гарантированная точка)', x: 0, y: 0, canSpawn: true }];
    for (const pt of pts) {
      const div = document.createElement('div'); div.className = 'respawn-option';
      if (!pt.canSpawn) div.style.borderColor = '#ef4444';
      div.innerHTML = `<div><strong>${pt.name} — Биом «${pt.biome}»</strong><div class="subtext ${pt.canSpawn ? '' : 'req-miss'}">${pt.status}</div></div><button class="craft-btn" style="padding:8px 14px" ${pt.canSpawn ? '' : 'disabled'}>${pt.canSpawn ? 'Возродиться' : 'Опасно!'}</button>`;
      if (pt.canSpawn) div.querySelector('button').onclick = () => onPick(pt);
      box.appendChild(div);
    }
  }
}