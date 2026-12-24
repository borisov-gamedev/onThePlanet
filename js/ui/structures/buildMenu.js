import { REGISTRY } from '../../registry.js';
import { CONFIG, CATALOG } from '../../config.js';
import { getDomeAreaStats } from '../../systems/structures.js';
import { getIcon } from '../../icons/index.js';
import { $, fmtKg, BUILD_CATEGORIES, STRUCT_CATEGORY_MAP } from './shared.js';

export const buildMenuMethods = {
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
  },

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
  },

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
  },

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
  },
};
