import { CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../../systems/structures.js';
import { getIcon } from '../../icons/index.js';
import { $, makeSquareBtn } from './shared.js';

export const vehiclesUiMethods = {
  renderVehicle(body, st, ctx) {
    const inv = ctx.player.inventory, veh = ctx.vehicles, wear = Number((st.wearPct || 0).toFixed(1)), eff = veh.getEfficiencyMult(st);
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    /* BEACON_SIDE_UI_V1 */
    if (st.kind === 'rover') {
      const loadKg = veh.getCargoWeightKg ? veh.getCargoWeightKg(st, ctx.player) : 0, wMul = veh.getWeightFuelMult ? veh.getWeightFuelMult(st, ctx.player) : 1;
      body.innerHTML = `<div class="st-card" style="text-align:center"><div>Топливо: <b style="color:#facc15">${(st.fuelKg || 0).toFixed(1)}/100 л</b> • Износ: <b class="${wear >= 85 ? 'req-miss' : ''}">${wear}%</b> (×${eff})</div><div class="subtext">28 км/ч • Загрузка: <b>${loadKg} кг</b> (расход ×${wMul}) • Клавиша E — выйти</div></div>`;
      g.appendChild(makeSquareBtn({ iconKey: 's_rover', label: 'За руль', disabled: wear >= 100 || (st.fuelKg || 0) <= 0.01, onClick: () => { this.closeStructure(); this.h.onMountVehicle?.(st.id); } }));
      g.appendChild(makeSquareBtn({ iconKey: 's_chest', label: 'Багажник', onClick: () => { this.closeStructure(); this.h.onOpenChestInventory(st); } }));
      g.appendChild(makeSquareBtn({ iconKey: 'fuel', label: '+Топливо', disabled: inv.getTotalAmount('fuel', true) < 0.1 || (st.fuelKg || 0) >= 99.9, onClick: () => this.h.onVehicleAction?.(st.id, 'refuel') }));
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
  },

  renderLandingBeacon(body, st, ctx) {
    const cur = st.landingSide || 's';
    const labels = { n: 'Сверху (С)', s: 'Снизу (Ю)', w: 'Слева (З)', e: 'Справа (В)' };
    body.innerHTML = `
      <div class="st-card" style="text-align:center">
        <div><b>Точка посадки Ракеты</b> — ${st.biomeName || 'Биом'} (${Math.round(st.x)}, ${Math.round(st.y)})</div>
        <div class="subtext">После перелёта ракета останется рядом с маяком: <b>${labels[cur] || labels.s}</b></div>
      </div>`;
    const g = document.createElement('div'); g.className = 'sq-action-grid';
    for (const [key, lbl] of [['n', 'Сверху (С)'], ['s', 'Снизу (Ю)'], ['w', 'Слева (З)'], ['e', 'Справа (В)']]) {
      g.appendChild(makeSquareBtn({
        iconKey: 's_rocket', label: lbl, active: cur === key,
        onClick: () => { st.landingSide = key; this.refreshIfOpen(ctx); },
      }));
    }
    body.appendChild(g);
  },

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
  },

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
  },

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
  },

  showVictoryModal(mode, stats, onContinueSandbox) {
    $('inspect-tooltip')?.classList.add('hidden');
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
  },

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
  },
};
