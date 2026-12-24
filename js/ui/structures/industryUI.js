import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../../systems/structures.js';
import { getIcon } from '../../icons/index.js';
import { $, makeSquareBtn } from './shared.js';

export const industryUiMethods = {
  renderCableBody(cable, ctx) {
    const body = $('struct-modal-body'), epA = ctx.powerGrid.resolveEndpoint(cable.fromId, ctx.structures), epB = ctx.powerGrid.resolveEndpoint(cable.toId, ctx.structures);
    const haveM = Math.floor(ctx.player.inventory.getTotalAmount('cable', true)), remM = cable.lengthM - cable.deliveredM;
    $('struct-modal-title').textContent = 'Медный кабель';
    body.innerHTML = `<div class="st-card" style="text-align:center"><div><b>${epA?.name || 'Узел A'} ⇄ ${epB?.name || 'Узел B'}</b></div><div>Проложено: <b>${cable.deliveredM} / ${cable.lengthM} м</b> (у вас: ${haveM} м)</div></div>`;
    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    if (!cable.built) grid.appendChild(makeSquareBtn({ iconKey: 'cable', label: this.creativeInstantBuild ? 'Проложить (Творч.)' : `Проложить (${Math.min(haveM, remM)} м)`, disabled: !this.creativeInstantBuild && !(haveM >= 1 && remM > 0), onClick: () => this.h.onBuildCable(cable.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: 'Снять кабель', danger: true, onClick: () => { this.closeStructure(); this.h.onRemoveCable(cable.id); } }));
    body.appendChild(grid);
  },

  renderLogisticsBody(line, ctx) {
    const body = $('struct-modal-body'), fromSt = ctx.structures.findById(line.fromId), toSt = ctx.structures.findById(line.toId);
    const isConv = line.kind === 'conveyor', haveIron = ctx.player.inventory.getTotalAmount('iron_ingot', true);
    $('struct-modal-title').textContent = isConv ? 'Конвейер' : 'Труба';
    body.innerHTML = `<div class="st-card" style="text-align:center"><div><b>${fromSt?.name || 'Источник'} → ${toSt?.name || 'Приёмник'}</b></div><div>Длина: <b>${line.lengthM} м</b> • Железо: <b>${line.deliveredIronKg.toFixed(1)} / ${line.needIronKg} кг</b> (есть: ${haveIron.toFixed(1)} кг)</div><div class="subtext">${line.built ? `Внутри: ${line.packets.length} порц.${line.jammed ? ' • <b style="color:#f59e0b">ПРОБКА</b>' : ''}` : 'Не достроено'}</div></div>`;
    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    if (!line.built) grid.appendChild(makeSquareBtn({ iconKey: isConv ? 's_conveyor' : 's_pipe', label: this.creativeInstantBuild ? 'Построить (Творч.)' : 'Построить', disabled: !this.creativeInstantBuild && haveIron < 0.05, onClick: () => this.h.onBuildLogisticsLine?.(line.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'dismantle_wrench', label: isConv ? 'Разобрать (груз в инв.)' : 'Разобрать (слить)', danger: true, onClick: () => { this.closeStructure(); this.h.onRemoveLogisticsLine?.(line.id); } }));
    body.appendChild(grid);
  },

  renderSolar(body, st) {
    const maxEu = st.kind === 'super_solar' ? 90 : CONFIG.ENERGY.SOLAR_PANEL_MAX_EU;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">Выработка: <b class="req-ok">${st.currentOutputEu || 0} / ${maxEu} EU/с</b></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },

  renderLamp(body, st, ctx) {
    const isUv = st.kind === 'uv_lamp', eu = isUv ? CONFIG.ENERGY.UV_LAMP_CONSUME_EU : CONFIG.ENERGY.LAMP_CONSUME_EU;
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center">${isUv ? 'УФ-свет 100% (растит культуры днём)' : 'Обычный свет 50%'} • Потребление: ${eu} EU/с</div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.lampOn ? 'Выключить' : 'Включить', active: st.lampOn, onClick: () => { st.lampOn = !st.lampOn; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },

  renderDrill(body, st, ctx) {
    const isBio = st.kind === 'bio_extractor';
    const hopStr = Object.entries(st.hopper || {}).filter(([, v]) => v > 0.01).map(([k, v]) => `${CATALOG[k]?.name || k}: ${v.toFixed(1)}`).join(' • ') || 'Бункер пуст';
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Статус: ${st.working ? `<b class="req-ok">Работает (${isBio ? 20 : CONFIG.ENERGY.DRILL_CONSUME_EU} EU/с)</b>` : `<b style="color:#fbbf24">${st.stopReason || (isBio ? 'Нужен живой улей ≤4.5 м и 20 EU/с' : 'Остановлен')}</b>`}</div><div class="subtext">Бункер: <b>${hopStr}</b></div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выключить' : 'Включить', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'crate', label: 'Забрать', disabled: (st.hopperKg || 0) < 0.05, onClick: () => this.h.onCollectDrillHopper(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);

    /* NO_DRILL_CONV_CHK */
    if (!isBio) {
      const rules = document.createElement('div'); rules.className = 'st-card';
      rules.innerHTML = `<b>Логика авто-отключения</b><label class="rule-check"><input type="checkbox" id="dr-solar" ${st.ruleOnlySolar ? 'checked' : ''}/> Выкл. без солнца</label><label class="subtext">Выкл., если АКБ ниже: <select id="dr-bat" class="st-select"><option value="0" ${(st.ruleMinBatPct || 0) === 0 ? 'selected' : ''}>Нет</option><option value="25" ${st.ruleMinBatPct === 25 ? 'selected' : ''}>25%</option><option value="50" ${st.ruleMinBatPct === 50 ? 'selected' : ''}>50%</option><option value="75" ${st.ruleMinBatPct === 75 ? 'selected' : ''}>75%</option></select></label><label class="subtext">Стоп при: <select id="dr-kg" class="st-select"><option value="0" ${(st.ruleStopAtKg || 0) === 0 ? 'selected' : ''}>100 кг</option><option value="20" ${st.ruleStopAtKg === 20 ? 'selected' : ''}>20 кг</option><option value="50" ${st.ruleStopAtKg === 50 ? 'selected' : ''}>50 кг</option><option value="80" ${st.ruleStopAtKg === 80 ? 'selected' : ''}>80 кг</option></select></label>`;
      body.appendChild(rules);
      $('dr-solar').onchange = () => { st.ruleOnlySolar = $('dr-solar').checked; };
      $('dr-bat').onchange = () => { st.ruleMinBatPct = Number($('dr-bat').value); };
      $('dr-kg').onchange = () => { st.ruleStopAtKg = Number($('dr-kg').value); };
    }
  },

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
  },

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
  },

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

    /* NO_IND_CONV_CHK */
  },

  renderCrystalGenerator(body, st, ctx) {
    const haveC = Math.floor(ctx.player.inventory.getTotalAmount('energy_crystal', true));
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>${st.running ? '<b class="req-ok">Работает (+180 EU/с)</b>' : '<b style="color:#fbbf24">Остановлен</b>'}</div><div class="subtext">Запас: <b>${(st.crystalHoursLeft || 0).toFixed(1)} ч</b> (1 кристалл = 12 ч) • Есть: ${haveC} шт</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'salt', label: '+Кристалл', disabled: haveC < 1, onClick: () => this.h.onLoadCrystalFuel?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },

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
  },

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
  },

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
  },

  renderMagmaGenerator(body, st, ctx) {
    const haveM = Math.floor(ctx.player.inventory.getTotalAmount('magma_crystal', true));
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>${st.running ? '<b class="req-ok">Работает (+650 EU/с)</b>' : '<b style="color:#fbbf24">Остановлен</b>'}</div><div class="subtext">Запас: <b>${(st.magmaHoursLeft || 0).toFixed(1)} ч</b> (1 магма-кристалл = 24 ч) • Есть: ${haveM} шт</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'magma_crystal', label: '+Кристалл', disabled: haveM < 1, onClick: () => this.h.onLoadMagmaFuel?.(st.id) }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },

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
  },

  renderStormShield(body, st, ctx) {
    const on = Boolean(st.powered && st.enabled !== false);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Статус: ${on ? '<b class="req-ok">Щит активен (R = 28 м, 45 EU/с)</b>' : '<b style="color:#fbbf24">Неактивен</b>'}</div><div class="subtext">100% защита базы и посевов от ветра, ливней, кислотных дождей и экстремальных бурь.</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },

  renderWindTurbine(body, st, ctx) {
    const maxEu = CONFIG.ENERGY?.WIND_TURBINE_MAX_EU || 32;
    const smp = ctx.world?.getBiomeSampleAt ? ctx.world.getBiomeSampleAt(st.x, st.y, ctx.time?.hourOfDay ?? 12) : { windMult: 1.0 };
    const effMs = ((ctx.time?.windSpeedMs || 0) * (smp.windMult ?? 1.0)).toFixed(1);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Выработка: <b class="req-ok">${st.currentOutputEu || 0} / ${maxEu} EU/с</b></div><div class="subtext">Ветер на месте: <b>${effMs} м/с</b> (24/7, без топлива)</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },

  renderNuclearPlant(body, st, ctx) {
    const inv = ctx.player.inventory;
    const outEu = CONFIG.ENERGY?.NUCLEAR_OUTPUT_EU || 450;
    const oreKg = (st.uraniumOreKg || 0).toFixed(2), enKg = (st.enrichedUraniumKg || 0).toFixed(2);
    const wL = (st.waterLiters || 0).toFixed(1), tC = Math.round(st.reactorTempC || 25);
    const fl = inv.findFlaskSlots(true).filter(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center">
      <div>${st.running ? `<b class="req-ok">Работает (+${outEu} EU/с)</b>` : `<b style="color:#fbbf24">${st.stopReason || 'Остановлена'}</b>`} • Реактор: <b>${tC}°C</b></div>
      <div class="subtext">1. Урановая руда: <b>${oreKg} / 100 кг</b> → обогащение (4:1, 2 кг/ч)</div>
      <div class="subtext">2. Активный уран: <b style="color:#bef264">${enKg} / 30 кг</b> (расход 0.15 кг/ч)</div>
      <div class="subtext">3. Вода турбины: <b style="color:#7dd3fc">${wL} / 150 л</b> (1.5 л/ч чистой воды)</div>
    </div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: st.enabled !== false ? 'Выкл' : 'Вкл', active: st.enabled !== false, onClick: () => { st.enabled = st.enabled === false; this.refreshIfOpen(ctx); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'uranium_ore', label: '+Уран. руда', disabled: inv.getTotalAmount('uranium_ore', true) < 0.1 || (st.uraniumOreKg || 0) >= 99.9, onClick: () => this.h.onNuclearAction?.(st.id, 'load_ore') }));
    g.appendChild(makeSquareBtn({ iconKey: 'enriched_uranium', label: '+Акт. уран', disabled: inv.getTotalAmount('enriched_uranium', true) < 0.1 || (st.enrichedUraniumKg || 0) >= 29.9, onClick: () => this.h.onNuclearAction?.(st.id, 'load_fuel') }));
    g.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: '+Чист. вода', disabled: !fl.length || (st.waterLiters || 0) >= 149.9, onClick: () => this.h.onNuclearAction?.(st.id, 'load_water') }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },

  renderDeconRoom(body, st, ctx) {
    const inv = ctx.player.inventory;
    const fl = inv.findFlaskSlots(true).filter(f => f.item.waterType === 'clean' && (f.item.waterLiters || 0) > 0.05);
    const hasRadItems = Object.values(inv.slots).some(o => o && ((o.radLevel || 0) > 0 || Object.values(o.capsuleSlots || {}).some(s => (s?.radLevel || 0) > 0)));
    const needWash = ctx.player.radiation > 0.05 || hasRadItems;
    const canWash = Boolean(st.powered && (st.waterLiters || 0) >= (CONFIG.ENERGY?.DECON_ROOM_WATER_L || 4.0) && st.waterType === 'clean');
    body.innerHTML = `${this.renderGridStatsHtml(st)}<div class="st-card" style="text-align:center"><div>Чистая вода: <b class="req-ok">${(st.waterLiters || 0).toFixed(1)} / 80 л</b> • ${st.powered ? '<b class="req-ok">25 EU ✓</b>' : '<b class="req-miss">Нет 25 EU/с</b>'}</div><div class="subtext">Мойка (10 мин, 4 л): полностью очищает игрока, одежду и все предметы в инвентаре!${needWash ? ' <b style="color:#facc15">(Есть загрязнение)</b>' : ' <span class="req-ok">(Чисто)</span>'}</div></div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: '+Чист. вода', disabled: !fl.length || (st.waterLiters || 0) >= 79.9, onClick: () => this.h.onNuclearAction?.(st.id, 'load_decon_water') }));
    g.appendChild(makeSquareBtn({ iconKey: 's_decon_room', label: 'Помыться (10 мин)', active: canWash && needWash, disabled: !canWash, onClick: () => { this.closeStructure(); this.h.onWashDeconRoom?.(st.id); } }));
    g.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    body.appendChild(g);
  },
};
