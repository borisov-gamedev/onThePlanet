import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS, getBarrelUpgradeDef, getWaterTankMaxLiters } from '../../systems/structures.js';
import { getIcon } from '../../icons/index.js';
import { $, fmtHours, makeSquareBtn } from './shared.js';

export const survivalUiMethods = {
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
  },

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
  },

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
  },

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
  },

  findIceTool(inv, requireIron = false) {
    for (const [sid, obj] of Object.entries(inv.slots)) {
      if (!obj || !(sid.startsWith('belt-') || sid.startsWith('grid-'))) continue;
      const def = CATALOG[obj.id];
      if (!def?.isTool || (obj.maxDurability && obj.durability <= 0)) continue;
      if (requireIron && !def.canBreakThickIce) continue;
      return { slotId: sid, item: obj, def };
    }
    return null;
  },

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
  },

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
  },

  renderBarrel(body, st, ctx) {
    const inv = ctx.player.inventory;
    const isCistern = st.kind === 'metal_cistern';
    const maxL = getWaterTankMaxLiters(st);
    const flasks = inv.findFlaskSlots(true);
    const canFillAny = flasks.some(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
    const canPourAny = flasks.some(f => (f.item.waterLiters || 0) > 0.02);

    const wt = st.waterLiters <= 0.01 ? 'Пусто' : (st.waterType === 'clean' ? '<span class="req-ok">Чистая</span>' : '<span class="req-miss">Грязная</span>');
    const fltLeft = Number((st.barrelFilterLitersLeft || 0).toFixed(1));
    const noteHtml = isCistern
      ? 'Большой резервуар базы (250 л). Подключается к трубам и участвует в авто-питье базы.'
      : (st.hasBarrelFilter
        ? `Крышка: <b>${st.barrelOpen ? 'Открыта' : 'Закрыта'}</b> • Фильтр: ${fltLeft > 0.01 ? `<b class="req-ok">${fltLeft} / 25 л</b>` : '<b class="req-miss">исчерпан — вода не наполняется!</b>'}`
        : `Крышка: <b>${st.barrelOpen ? 'Открыта (собирает грязную дождевую воду)' : 'Закрыта (осадки не попадают)'}</b>`);
    body.innerHTML = `<div class="st-card" style="text-align:center"><div>Вода: <b>${st.waterLiters.toFixed(1)} / ${maxL} л</b> (${wt})</div><div class="subtext">${noteHtml}</div></div>`;

    const grid = document.createElement('div'); grid.className = 'sq-action-grid';
    if (!isCistern) {
      grid.appendChild(makeSquareBtn({ iconKey: st.barrelOpen ? 's_barrel_funnel' : 's_barrel', label: st.barrelOpen ? 'Закрыть бочку' : 'Открыть бочку', active: Boolean(st.barrelOpen), onClick: () => { st.barrelOpen = !st.barrelOpen; this.refreshIfOpen(ctx); } }));
    }
    grid.appendChild(makeSquareBtn({ iconKey: 'act_water_out', label: 'В ёмкость', title: 'Набрать воду в флягу или кастрюлю', disabled: st.waterLiters <= 0.02 || !canFillAny, onClick: () => this.h.onBarrelToFlask(st.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'act_water_in', label: 'Из ёмкости', title: 'Перелить воду из фляги или кастрюли', disabled: st.waterLiters >= maxL - 0.05 || !canPourAny, onClick: () => this.h.onFlaskToBarrel(st.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'water_berry', label: 'Попить', disabled: st.waterLiters <= 0.05, onClick: () => this.h.onDrinkFromBarrel(st.id) }));
    grid.appendChild(makeSquareBtn({ iconKey: 'act_fire_off', label: 'Слить', danger: true, disabled: st.waterLiters <= 0.01, onClick: () => this.h.onEmptyBarrel(st.id) }));
    if (!isCistern && st.hasBarrelFilter) {
      const canRefill = inv.getTotalAmount('air_filter', true) >= 1 && fltLeft < 24.9;
      grid.appendChild(makeSquareBtn({ iconKey: 'air_filter', label: 'Заменить фильтр', title: 'Установить новый Воздушный фильтр (25 л чистой воды)', disabled: !canRefill, onClick: () => this.h.onReplaceBarrelFilter?.(st.id) }));
    }
    body.appendChild(grid);

    const pLbl = document.createElement('label'); pLbl.className = 'rule-check'; pLbl.style.justifyContent = 'center';
    pLbl.innerHTML = `<input type="checkbox" ${st.exportToPipe ? 'checked' : ''}/> Перемещать в трубу`;
    pLbl.querySelector('input').onchange = (e) => { st.exportToPipe = e.target.checked; };
    body.appendChild(pLbl);

    if (!isCistern) {
      const upg = getBarrelUpgradeDef(st, 'filter'), hasMat = upg.available && (this.creativeInstantBuild || inv.hasIngredients(upg.ingredients));
      const upgGrid = document.createElement('div'); upgGrid.className = 'tile-grid';
      const tile = document.createElement('div'); tile.className = `craft-tile ${upg.removable ? 'installed' : hasMat ? 'available' : 'unavailable'}`;
      tile.innerHTML = `<div class="craft-tile-title">${upg.name}${upg.removable ? ' ✓' : ''}</div><div class="craft-tile-ico">${getIcon(upg.iconKey)}</div>`;
      tile.onclick = () => this.openTileDetailModal({ iconKey: upg.iconKey, title: upg.name, desc: upg.desc, reqs: upg.available ? upg.ingredients : {}, timeText: upg.available ? `Время: ${upg.minutes} мин` : `Фильтр: ${fltLeft} / 25 л`, primaryLabel: upg.available ? 'Установить' : '', primaryDisabled: !hasMat, onPrimary: () => this.h.onInstallFunnel(st.id), secondaryLabel: upg.removable ? 'Разобрать (~80%)' : '', onSecondary: upg.removable ? () => this.h.onRemoveBarrelFunnel?.(st.id) : null }, inv);
      upgGrid.appendChild(tile); body.appendChild(upgGrid);
    }
  },
};
