import { REGISTRY } from '../../registry.js';
import { CATALOG } from '../../config.js';
import { CPU_SPECS, COOLING_UPGRADES, formatHz } from '../../systems/research.js';
import { planCraft } from '../../systems/craftPlanner.js';
import { getIcon } from '../../icons/index.js';
import { $, makeSquareBtn } from './shared.js';

export const computeUiMethods = {
  /* SERVER_ICON_UI_V2 */
  renderComputeNodeControls(body, st, ctx) {
    const inv = ctx.player.inventory;
    const localT = ctx.structures.getLocalTempAtStructure(st, ctx.world, ctx.time);
    const m = ctx.structures.getComputeNodeMetrics(st, localT);
    const heatPct = Math.min(100, Math.round((m.heatW / Math.max(1, m.coolingCapW)) * 100));

    // Верхняя телеметрия + кнопка Кабель
    const top = document.createElement('div'); top.className = 'st-card';
    top.innerHTML = `
      ${this.renderGridStatsHtml(st)}
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
        <span><b>Мощность:</b> <span class="${m.effectiveHz > 0 ? 'req-ok' : 'req-miss'}">${formatHz(m.effectiveHz)}</span>${m.overheated ? ` <span class="req-miss">(перегрев ${m.throttlePct}%)</span>` : ''}</span>
        <span><b>Питание:</b> ${m.demandEu} EU/с • <b>Среда:</b> ${m.localTemp}°C</span>
      </div>
      <div class="gather-stock-wrap">
        <div class="craft-qty-head"><span>Тепловыделение:</span><b class="${m.overheated ? 'req-miss' : 'req-ok'}">${m.heatW} / ${m.coolingCapW} Вт</b></div>
        <div class="task-bar-bg" style="height:8px"><div style="width:${heatPct}%;height:100%;background:${m.overheated ? '#ef4444' : heatPct > 75 ? '#facc15' : '#38bdf8'}"></div></div>
      </div>`;
    body.appendChild(top);

    const actRow = document.createElement('div'); actRow.className = 'sq-action-grid';
    actRow.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель (Сеть)', title: 'Соединить с Монитором, другими серверами, Капсулой или питанием EU', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(actRow);

    // 1. Блок процессоров (иконками!)
    const cpuCard = document.createElement('div'); cpuCard.className = 'st-card';
    const curSpec = st.cpuType ? CPU_SPECS[st.cpuType] : null;
    cpuCard.innerHTML = `<b>Процессоры (один тип на сервер)</b><div class="srv-icon-grid" id="srv-cpu-grid"></div>`;
    const cpuGrid = cpuCard.querySelector('#srv-cpu-grid');

    if (curSpec && st.cpuCount > 0) {
      const have = Math.floor(inv.getTotalAmount(st.cpuType, true));
      const tile = document.createElement('div'); tile.className = 'srv-card-tile active'; tile.style.gridColumn = 'span 2';
      tile.innerHTML = `
        <div class="srv-card-ico">${getIcon(curSpec.id)}</div>
        <div class="srv-card-name">${curSpec.label} × ${st.cpuCount}</div>
        <div class="srv-card-sub">${formatHz(m.rawHz)} • ${curSpec.euPerSec * st.cpuCount} EU/с • ${curSpec.heatW * st.cpuCount} Вт</div>`;
      cpuGrid.appendChild(tile);

      for (const [ico, lbl, sub, fn, dis, dng] of [
        [curSpec.id, '+1 шт', `в инв.: ${have}`, () => this.h.onComputeAddCpu?.(st.id, st.cpuType, 1), have < 1, false],
        [curSpec.id, '+5 шт', `в инв.: ${have}`, () => this.h.onComputeAddCpu?.(st.id, st.cpuType, 5), have < 1, false],
        ['dismantle_wrench', '−1 шт', 'снять', () => this.h.onComputeRemoveCpu?.(st.id, 1), st.cpuCount < 1, true],
        ['dismantle_wrench', 'Снять все', `${st.cpuCount} шт`, () => this.h.onComputeRemoveCpu?.(st.id, st.cpuCount), st.cpuCount < 1, true],
      ]) {
        const b = document.createElement('div'); b.className = `srv-card-tile ${dis ? 'disabled' : ''}`;
        if (dng && !dis) b.style.borderColor = '#ef4444';
        b.innerHTML = `<div class="srv-card-ico">${getIcon(ico)}</div><div class="srv-card-name">${lbl}</div><div class="srv-card-sub">${sub}</div>`;
        if (!dis) b.onclick = fn;
        cpuGrid.appendChild(b);
      }
    } else {
      for (const spec of Object.values(CPU_SPECS)) {
        const have = Math.floor(inv.getTotalAmount(spec.id, true));
        const bpMap = { cpu_t1: 'bp_item_cpu_t1', cpu_t2: 'bp_item_cpu_t2', cpu_t3: 'bp_item_cpu_t3', cpu_t4: 'bp_item_cpu_t4', cpu_t5: 'bp_item_cpu_t5' };
        if (have < 1 && !ctx.research.isUnlocked(bpMap[spec.id])) continue;
        const tile = document.createElement('div'); tile.className = `srv-card-tile ${have < 1 ? 'disabled' : ''}`;
        tile.title = `${CATALOG[spec.id]?.name || spec.label}: ${formatHz(spec.hz)}, ${spec.euPerSec} EU/с, ${spec.heatW} Вт`;
        tile.innerHTML = `
          <div class="srv-card-ico">${getIcon(spec.id)}</div>
          <div class="srv-card-name">${spec.label}</div>
          <div class="srv-card-sub">В инв.: ${have} • ${spec.heatW}Вт</div>`;
        if (have >= 1) tile.onclick = () => this.h.onComputeAddCpu?.(st.id, spec.id, 1);
        cpuGrid.appendChild(tile);
      }
      if (!cpuGrid.children.length) {
        cpuGrid.innerHTML = '<div class="subtext" style="grid-column:1/-1;text-align:center">Изучите и скрафтите Процессор Т1 (10 Бит/сек) на верстаке.</div>';
      }
    }
    body.appendChild(cpuCard);

    // 2. Блок охлаждения (3 визуальные иконочные карточки)
    const coolCard = document.createElement('div'); coolCard.className = 'st-card';
    coolCard.innerHTML = `<b>Система охлаждения</b><div class="srv-icon-grid" id="srv-cool-grid" style="grid-template-columns:repeat(3,1fr)"></div>`;
    const cGrid = coolCard.querySelector('#srv-cool-grid');

    // Воздушное
    const airTile = document.createElement('div');
    airTile.className = `srv-card-tile ${st.coolingLevel === 'air' ? 'active' : ''}`;
    airTile.innerHTML = `<div class="srv-card-ico">${getIcon('anemometer')}</div><div class="srv-card-name">Воздушное${st.coolingLevel === 'air' ? ' ✓' : ''}</div><div class="srv-card-sub">${m.airCapW} Вт • 0 EU</div>`;
    airTile.onclick = () => this.h.onComputeSetCooling?.(st.id, 'air');
    cGrid.appendChild(airTile);

    // Водяное
    const wUpg = COOLING_UPGRADES.water;
    const wCanInst = this.creativeInstantBuild || (ctx.research.isUnlocked(wUpg.blueprintId) && inv.hasIngredients(wUpg.ingredients));
    const wTile = document.createElement('div');
    wTile.className = `srv-card-tile ${st.hasWaterCooling && st.coolingLevel === 'water' ? 'active' : (!st.hasWaterCooling && !wCanInst ? 'disabled' : '')}`;
    wTile.title = st.hasWaterCooling ? 'Клик — включить Водяное охлаждение' : `Установить: ${Object.entries(wUpg.ingredients).map(([k, v]) => `${CATALOG[k]?.name}: ${v}`).join(', ')}`;
    wTile.innerHTML = `
      <div class="srv-card-ico">${getIcon('act_water_in')}</div>
      <div class="srv-card-name">Водяное${st.hasWaterCooling && st.coolingLevel === 'water' ? ' ✓' : ''}</div>
      <div class="srv-card-sub">${m.waterCapW} Вт • ${st.hasWaterCooling ? `${(st.waterLiters || 0).toFixed(1)}/100л` : (ctx.research.isUnlocked(wUpg.blueprintId) ? 'Установить' : 'Закрыто')}</div>`;
    if (st.hasWaterCooling) {
      wTile.onclick = () => this.h.onComputeSetCooling?.(st.id, 'water');
      const refillW = document.createElement('button'); refillW.type = 'button'; refillW.className = 'mod-mini-btn'; refillW.textContent = '+Вода';
      refillW.onclick = (e) => { e.stopPropagation(); this.h.onComputeRefillWater?.(st.id); };
      wTile.appendChild(refillW);
    } else if (wCanInst) {
      wTile.onclick = () => this.h.onComputeInstallCooling?.(st.id, 'water');
    }
    cGrid.appendChild(wTile);

    // Хладагентное
    const cUpg = COOLING_UPGRADES.cryo;
    const cCanInst = this.creativeInstantBuild || (ctx.research.isUnlocked(cUpg.blueprintId) && inv.hasIngredients(cUpg.ingredients));
    const cTile = document.createElement('div');
    cTile.className = `srv-card-tile ${st.hasCryoCooling && st.coolingLevel === 'cryo' ? 'active' : (!st.hasCryoCooling && !cCanInst ? 'disabled' : '')}`;
    cTile.title = st.hasCryoCooling ? 'Клик — включить Крио-охлаждение (25 EU/с)' : `Установить: ${Object.entries(cUpg.ingredients).map(([k, v]) => `${CATALOG[k]?.name}: ${v}`).join(', ')}`;
    cTile.innerHTML = `
      <div class="srv-card-ico">${getIcon('coolant')}</div>
      <div class="srv-card-name">Крио${st.hasCryoCooling && st.coolingLevel === 'cryo' ? ' ✓' : ''}</div>
      <div class="srv-card-sub">${m.cryoCapW} Вт • ${st.hasCryoCooling ? `${(st.coolantKg || 0).toFixed(1)}/40кг` : (ctx.research.isUnlocked(cUpg.blueprintId) ? 'Установить' : 'Закрыто')}</div>`;
    if (st.hasCryoCooling) {
      cTile.onclick = () => this.h.onComputeSetCooling?.(st.id, 'cryo');
      const refillC = document.createElement('button'); refillC.type = 'button'; refillC.className = 'mod-mini-btn'; refillC.textContent = '+Хладагент';
      refillC.onclick = (e) => { e.stopPropagation(); this.h.onComputeRefillCoolant?.(st.id); };
      cTile.appendChild(refillC);
    } else if (cCanInst) {
      cTile.onclick = () => this.h.onComputeInstallCooling?.(st.id, 'cryo');
    }
    cGrid.appendChild(cTile);

    body.appendChild(coolCard);
    return m;
  },

  renderServerRack(body, st, ctx) {
    this.renderComputeNodeControls(body, st, ctx);
    const note = document.createElement('div'); note.className = 'subtext'; note.style.textAlign = 'center';
    note.textContent = 'Соедините проводами: Монитор ↔ Серверные стойки ↔ Исследовательская капсула + электропитание EU к любому узлу сети.';
    body.appendChild(note);
  },

  renderResearchTable(body, st, ctx) {
    $('modal-structure').querySelector('.struct-window')?.classList.add('research-tree-mode');
    this.researchWinCtrl?.attach();
    this.researchTree.render(body, st, ctx);
  },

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
  },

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
  },
};
