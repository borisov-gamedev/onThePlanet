import { CONFIG, CATALOG } from '../../config.js';
import { getDomeUpgradeDef, AIRLOCK_UPGRADES, syncDomeDoors } from '../../systems/structures.js';
import { getIcon } from '../../icons/index.js';
import { $, makeSquareBtn } from './shared.js';

export const domeUiMethods = {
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
  },

  renderDome(body, st, ctx) {
    const inv = ctx.player.inventory, dem = ctx.powerGrid.getDomeDemandEu(st, ctx.ambientTemp ?? 20), sockets = st.sockets || [];
    const doors = syncDomeDoors(st);
    const inTemp = Number((st.interiorTemp ?? st.targetTemp ?? 21).toFixed(1));
    const tel = document.createElement('div');
    tel.innerHTML = `${this.renderGridStatsHtml(st)}<div class="subtext" style="text-align:center;margin-top:6px">R=${st.radius.toFixed(1)} м • Внутри: <b>${inTemp}°C</b> (цель ${st.targetTemp}°C)${st.airLeakActive ? ' • <b style="color:#f87171">УТЕЧКА ЧЕРЕЗ ДВЕРЬ!</b>' : ''} • Нагрузка: <b>${dem} EU/с</b></div>`;
    body.appendChild(tel);

    const act = document.createElement('div'); act.className = 'sq-action-grid';
    act.appendChild(makeSquareBtn({ iconKey: 'thermometer', label: st.climateOn ? 'Климат: ВКЛ' : 'Климат: ВЫКЛ', active: st.climateOn, onClick: () => { st.climateOn = !st.climateOn; this.refreshIfOpen(ctx); } }));
    act.appendChild(makeSquareBtn({ iconKey: 's_lamp', label: st.lightOn ? 'Свет: ВКЛ' : 'Свет: ВЫКЛ', active: st.lightOn, onClick: () => { st.lightOn = !st.lightOn; this.refreshIfOpen(ctx); } }));
    if (st.hasVentilation) act.appendChild(makeSquareBtn({ iconKey: 'air_filter', label: st.ventOn ? `Вент: ${Math.round(st.filterIntegrity)}%` : 'Вент: ВЫКЛ', active: st.ventOn, onClick: () => { st.ventOn = !st.ventOn; this.refreshIfOpen(ctx); } }));
    act.appendChild(makeSquareBtn({ iconKey: 'map_icon', label: 'Смета базы (O)', active: true, onClick: () => this.openBaseOverview(st, ctx) }));
    act.appendChild(makeSquareBtn({ iconKey: 'cable', label: 'Кабель', onClick: () => { this.closeStructure(); this.h.onStartCableMode(st.id); } }));
    act.appendChild(makeSquareBtn({ iconKey: 's_dome_tunnel', label: 'Тоннель', onClick: () => { this.closeStructure(); this.h.onStartTunnelMode?.(st.id); } }));
    act.appendChild(makeSquareBtn({ iconKey: 'act_sleep', label: 'Спать', onClick: () => this.openSleepModal({ stId: st.id, title: 'Спать', subtitle: 'Сон в куполе' }, ctx) }));
    act.appendChild(makeSquareBtn({ iconKey: 'act_long_wait', label: 'Ожидание', onClick: () => this.openLongWaitModal(st, ctx) }));
    body.appendChild(act);

    const dc = document.createElement('div'); dc.className = 'st-card';
    dc.innerHTML = `<b>Двери и «Сенцы» (${doors.length})</b>`;
    doors.forEach((d, idx) => {
      const r = document.createElement('div'); r.className = 'socket-row';
      const stTxt = `${d.auto ? 'Авто' : 'Ручн.'} • ${d.open ? '<b style="color:#fb923c">Открыта</b>' : 'Закрыта'}${d.airlockBuilt ? ' • <span class="req-ok">Сенцы ✓</span>' : ''}`;
      r.innerHTML = `<span><b>Дверь ${idx + 1}</b> (${stTxt})</span><button type="button">Настроить</button>`;
      r.querySelector('button').onclick = () => this.openDomeDoor(st, idx, ctx);
      dc.appendChild(r);
    });
    body.appendChild(dc);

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
  },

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
  },

  renderDomeDoorBody(dome, doorIdx, ctx) {
    const doors = syncDomeDoors(dome), d = doors[doorIdx];
    const body = $('struct-modal-body'), inv = ctx.player.inventory;
    if (!d) { this.closeStructure(); return; }
    $('struct-modal-title').textContent = `Дверь ${doorIdx + 1} (${dome.name})`;
    body.innerHTML = `<div class="st-card" style="text-align:center">
      <div>Внутр. дверь: <b>${d.open ? '<span style="color:#fb923c">ОТКРЫТА</span>' : '<span class="req-ok">Закрыта</span>'}</b> • Режим: <b>${d.auto ? 'Авто' : 'Ручной'}</b>${d.airlockBuilt ? ` • Внешн. дверь: <b>${d.airlockOuterOpen ? '<span style="color:#fb923c">ОТКРЫТА</span>' : '<span class="req-ok">Закрыта</span>'}</b>` : ''}</div>
      <div class="subtext">Открыта сейчас: <b>${Math.round(d.openSec || 0)} сек</b> • ${d.airlockBuilt ? '<span class="req-ok">✓ Установлены «Сенцы» (двойной шлюз)</span>' : 'Без шлюза: пока дверь открыта, климат снаружи заходит внутрь!'}</div>
    </div>`;

    const g = document.createElement('div'); g.className = 'sq-action-grid';
    g.appendChild(makeSquareBtn({ iconKey: 's_dome', label: d.manualOpen ? 'Закрыть внутр.' : 'Открыть внутр.', active: d.open, onClick: () => this.h.onDomeDoorAction?.(dome.id, doorIdx, 'toggle_inner') }));
    g.appendChild(makeSquareBtn({ iconKey: 'act_power_on', label: d.auto ? 'Авто: ВКЛ' : 'Авто: ВЫКЛ', active: d.auto, onClick: () => this.h.onDomeDoorAction?.(dome.id, doorIdx, 'toggle_auto') }));
    if (d.airlockBuilt) {
      g.appendChild(makeSquareBtn({ iconKey: 's_dome_tunnel', label: d.airlockManualOuterOpen ? 'Закрыть внешн.' : 'Открыть внешн.', active: d.airlockOuterOpen, onClick: () => this.h.onDomeDoorAction?.(dome.id, doorIdx, 'toggle_outer') }));
      if (d.airlockHasFilter) g.appendChild(makeSquareBtn({ iconKey: 'air_filter', label: `Фильтр ${Math.round(d.airlockFilterIntegrity || 0)}%`, disabled: inv.getTotalAmount('air_filter', true) < 1 || (d.airlockFilterIntegrity || 0) >= 99, onClick: () => this.h.onDomeDoorAction?.(dome.id, doorIdx, 'refill_filter') }));
      if (d.airlockHasAc) g.appendChild(makeSquareBtn({ iconKey: 's_air_conditioner', label: d.airlockAcOn !== false ? 'АС: ВКЛ (3 EU)' : 'АС: ВЫКЛ', active: d.airlockAcOn !== false, onClick: () => this.h.onDomeDoorAction?.(dome.id, doorIdx, 'toggle_ac') }));
      if (d.airlockHasWasher) g.appendChild(makeSquareBtn({ iconKey: 's_decon_room', label: `Омыватель ${(d.airlockWashWaterL || 0).toFixed(1)}л`, onClick: () => this.h.onDomeDoorAction?.(dome.id, doorIdx, 'refill_washer') }));
    }
    body.appendChild(g);

    const ug = document.createElement('div'); ug.className = 'tile-grid';
    const upgKeys = d.airlockBuilt ? ['filter', 'ac', 'washer'] : ['build'];
    for (const k of upgKeys) {
      const u = AIRLOCK_UPGRADES[k];
      const installed = (k === 'filter' && d.airlockHasFilter) || (k === 'ac' && d.airlockHasAc) || (k === 'washer' && d.airlockHasWasher);
      const canPay = !installed && (this.creativeInstantBuild || inv.hasIngredients(u.ingredients));
      const ico = k === 'build' ? 's_dome_tunnel' : k === 'filter' ? 'air_filter' : k === 'ac' ? 's_air_conditioner' : 's_decon_room';
      const tile = document.createElement('div'); tile.className = `craft-tile ${installed ? 'installed' : canPay ? 'available' : 'unavailable'}`;
      tile.innerHTML = `<div class="craft-tile-title">${u.name}${installed ? ' ✓' : ''}</div><div class="craft-tile-ico">${getIcon(ico)}</div>`;
      tile.onclick = () => this.openTileDetailModal({ iconKey: ico, title: u.name, desc: u.desc, reqs: installed ? {} : u.ingredients, timeText: installed ? 'Установлено' : `Монтаж: ${u.minutes} мин`, primaryLabel: installed ? '' : 'Установить', primaryDisabled: !canPay, onPrimary: () => this.h.onDomeDoorAction?.(dome.id, doorIdx, `install_${k}`) }, inv);
      ug.appendChild(tile);
    }
    body.appendChild(ug);
  },

  renderBaseOverviewBody(rootSt, ctx) {
    const body = $('struct-modal-body');
    const ov = ctx.structures.computeBaseOverview(rootSt, ctx);
    $('struct-modal-title').textContent = `Смета базы (${ov.domes.length} купол. • ${ov.structCount} структ.)`;
    body.innerHTML = '';

    const fmtMap = (m, unit = '') => {
      const es = Object.entries(m || {});
      return es.length ? es.map(([k, v]) => `<div class="req-line"><span>${k}</span><b>${v}${unit}</b></div>`).join('') : '<div class="subtext">—</div>';
    };
    const autoTxt = ov.autonomySec !== null ? `${(ov.autonomySec / 60).toFixed(1)} реал. мин` : (ov.netEu >= 0 ? '∞ (плюс)' : 'нет АКБ');
    const tempClr = (t) => t < 12 ? '#38bdf8' : t > 30 ? '#f97316' : '#4ade80';

    const top = document.createElement('div'); top.className = 'ov-kpi-row';
    top.innerHTML = `
      <div class="ov-kpi"><span>Выработка EU</span><b class="req-ok">+${ov.totalGen} EU/с</b></div>
      <div class="ov-kpi"><span>Потребление EU</span><b style="color:#fb923c">-${ov.totalCons} EU/с</b></div>
      <div class="ov-kpi"><span>Баланс EU</span><b class="${ov.netEu >= 0 ? 'req-ok' : 'req-miss'}">${ov.netEu >= 0 ? '+' : ''}${ov.netEu} EU/с</b></div>
      <div class="ov-kpi"><span>АКБ (${ov.batCap > 0 ? Math.round((ov.batStored / ov.batCap) * 100) : 0}%)</span><b>${autoTxt}</b></div>
      <div class="ov-kpi"><span>Кластер ПК</span><b style="color:#7dd3fc">${ov.computeHz} Гц</b></div>`;
    body.appendChild(top);

    // Мини-карта куполов и коридоров
    const mapWrap = document.createElement('div'); mapWrap.className = 'ov-map-wrap';
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const d of ov.domes) { minX = Math.min(minX, d.x - d.radius - 2.5); maxX = Math.max(maxX, d.x + d.radius + 2.5); minY = Math.min(minY, d.y - d.radius - 2.5); maxY = Math.max(maxY, d.y + d.radius + 2.5); }
    if (!Number.isFinite(minX)) { minX = -5; maxX = 5; minY = -5; maxY = 5; }
    const W = 520, H = 220, pad = 16;
    const sc = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY));
    const tx = x => pad + (W - pad * 2 - (maxX - minX) * sc) / 2 + (x - minX) * sc;
    const ty = y => pad + (H - pad * 2 - (maxY - minY) * sc) / 2 + (y - minY) * sc;

    let svgParts = [];
    for (const t of ov.tunnels) {
      svgParts.push(`<line x1="${tx(t.ax).toFixed(1)}" y1="${ty(t.ay).toFixed(1)}" x2="${tx(t.bx).toFixed(1)}" y2="${ty(t.by).toFixed(1)}" stroke="#38bdf8" stroke-width="${Math.max(6, 1.6 * sc).toFixed(1)}" stroke-linecap="round" opacity="0.65"/>`);
      svgParts.push(`<text x="${tx((t.ax + t.bx) / 2).toFixed(1)}" y="${ty((t.ay + t.by) / 2).toFixed(1)}" fill="#fff" font-size="10" text-anchor="middle" dominant-baseline="central" font-weight="700" class="ov-tun-lbl" data-tid="${t.id}" style="cursor:pointer">+${t.targetTemp}°</text>`);
    }
    for (const d of ov.domes) {
      const cx = tx(d.x), cy = ty(d.y), r = Math.max(18, d.radius * sc);
      const col = tempClr(d.interiorTemp);
      svgParts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${col}" fill-opacity="0.24" stroke="${d.leakActive ? '#ef4444' : col}" stroke-width="${d.leakActive ? '3' : '2'}" ${d.leakActive ? 'stroke-dasharray="5 3"' : ''} class="ov-dome-hit" data-did="${d.id}" style="cursor:pointer"/>`);
      for (const dr of d.doors) {
        const dx = cx + Math.cos(dr.angle) * r, dy = cy + Math.sin(dr.angle) * r;
        svgParts.push(`<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="${dr.airlockBuilt ? 5 : 3.5}" fill="${dr.open || dr.airlockOuterOpen ? '#fb923c' : dr.airlockBuilt ? '#4ade80' : '#38bdf8'}" stroke="#0f172a" stroke-width="1"/>`);
      }
      svgParts.push(`<text x="${cx.toFixed(1)}" y="${(cy - 4).toFixed(1)}" fill="#f8fafc" font-size="10.5" font-weight="700" text-anchor="middle" pointer-events="none">${d.interiorTemp}°C</text>`);
      svgParts.push(`<text x="${cx.toFixed(1)}" y="${(cy + 9).toFixed(1)}" fill="#cbd5e1" font-size="9" text-anchor="middle" pointer-events="none">R${d.radius.toFixed(1)}м</text>`);
    }
    mapWrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="ov-map-svg">${svgParts.join('')}</svg><div class="ov-detail-box" id="ov-detail">Кликните по куполу или коридору на схеме для подробностей.</div>`;
    body.appendChild(mapWrap);

    const detEl = mapWrap.querySelector('#ov-detail');
    const showDomeDet = (d) => {
      const hz = [d.dust > 0 && `Пыль ${d.dust}`, d.tox > 0 && `Токс ${d.tox}`, d.acid > 0 && `Кисл ${d.acid}`, d.rad > 0 && `Рад ${d.rad}`].filter(Boolean).join(', ') || 'чисто';
      detEl.innerHTML = `<b>${d.name} (R=${d.radius.toFixed(1)} м)</b> — Внутри: <b style="color:${tempClr(d.interiorTemp)}">${d.interiorTemp}°C</b> (улица: ${d.outsideTemp}°C, цель: ${d.targetTemp}°C)<br>Двери откр.: <b>${d.openDoors}</b> • Шлюзы («Сенцы»): <b>${d.airlockCount}</b> • Вент.: <b>${d.hasVent ? `${d.filterPct}%` : 'нет'}</b> • Воздух: <b>${hz}</b> • EU: <b>-${d.demandEu}/с</b>`;
    };
    if (ov.domes[0]) showDomeDet(ov.domes[0]);
    mapWrap.querySelectorAll('.ov-dome-hit').forEach(el => {
      el.onclick = () => { const d = ov.domes.find(x => x.id === el.dataset.did); if (d) showDomeDet(d); };
    });
    mapWrap.querySelectorAll('.ov-tun-lbl').forEach(el => {
      el.onclick = () => { const t = ov.tunnels.find(x => x.id === el.dataset.tid); if (t) detEl.innerHTML = `<b>Герметичный коридор (${t.lengthM} м)</b> — Климат: <b>+${t.targetTemp}°C</b> • Свет: <b>${t.lightOn ? 'ВКЛ' : 'ВЫКЛ'}</b>`; };
    });

    const cols = document.createElement('div'); cols.className = 'ov-grid';
    cols.innerHTML = `
      <div class="st-card"><b>Выработка энергии</b>${fmtMap(ov.euGen, ' EU/с')}</div>
      <div class="st-card"><b>Потребление энергии</b>${fmtMap(ov.euCons, ' EU/с')}</div>
      <div class="st-card"><b>Выработка ресурсов</b>${fmtMap(ov.resProd)}</div>
      <div class="st-card"><b>Потребление ресурсов</b>${fmtMap(ov.resCons)}</div>`;
    body.appendChild(cols);
  },
};
