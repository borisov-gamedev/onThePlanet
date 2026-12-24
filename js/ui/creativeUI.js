import { REGISTRY } from '../registry.js';
import { CATALOG } from '../config.js';
import { formatBytes } from '../systems/research.js';
import { getIcon } from '../icons/index.js';

const KITS = {
  start_t2: {
    label: 'Старт Т1–Т2',
    items: [
      ['simple_backpack', 1], ['iron_pickaxe', 1], ['iron_axe', 1], ['knife', 1], ['good_rod', 1],
      ['iron_pot', 1], ['wooden_flask', 1], ['scales', 1], ['thermometer', 1], ['watch', 1], ['anemometer', 1], ['binoculars', 1],
      ['warm_coat', 1], ['warm_hat', 1], ['cooked_meat', 3], ['blue_berry', 2],
    ],
  },
  expedition_t4: {
    label: 'Экспедиция Т3–Т4',
    items: [
      ['travel_pack', 1], ['headlamp', 1], ['gas_mask', 1], ['air_filter', 5], ['polar_parka', 1], ['cooling_suit', 1],
      ['chem_suit', 1], ['iron_armor', 1], ['env_scanner', 1], ['elec_scanner', 1], ['bio_monitor', 1], ['lead_container', 1],
      ['carbine', 1], ['ammo_ap', 60], ['flamethrower', 1], ['cryo_sprayer', 1], ['fuel', 5], ['coolant', 5], ['repair_kit', 4],
      ['freeze_capsule', 1], ['chem_medkit', 5], ['antidote', 5],
    ],
  },
  endgame_ai: {
    label: 'Эндгейм ИИ (Т6)',
    items: [
      ['mol_multitool', 1], ['mol_plasma_rifle', 1], ['ammo_ap', 120], ['cryo_thermal_suit', 1], ['ai_exoskeleton', 1],
      ['headlamp', 1], ['gas_mask', 1], ['air_filter', 10], ['env_scanner', 1], ['elec_scanner', 1], ['bio_monitor', 1],
      ['cpu_t5', 20], ['magma_crystal', 20], ['energy_crystal', 20], ['ai_chip', 4], ['processor', 20], ['hi_cap_battery', 10],
      ['coolant', 20], ['bio_exotic', 15], ['implant_ocular', 3], ['implant_metabolic', 3], ['implant_motor', 3], ['implant_immune', 3],
      ['bio_stim', 5], ['antirad_pills', 5],
    ],
  },
  materials: {
    label: 'Стройматериалы ×50',
    items: [
      ['wood', 50], ['stone', 50], ['clay', 40], ['coal', 50], ['iron_ingot', 60], ['copper_ingot', 50], ['lead_ingot', 30],
      ['lead_plate', 15], ['cable', 80], ['fiber_rope', 30], ['chitin', 20], ['spider_silk', 20], ['slime', 20], ['salt', 20],
      ['polymer_resin', 40], ['fuel', 30], ['coolant', 30], ['sulfur', 20], ['saltpeter', 20], ['compost', 20],
    ],
  },
};

export class CreativeUI {
  constructor(creativeState, handlers) {
    this.state = creativeState;
    this.h = handlers;
    this.isOpen = false;
    this.tab = 'player';
    this.itemQuery = '';
    this.itemQty = 1;
    this.resQuery = '';
    this.createDom();
  }

  createDom() {
    const hud = document.getElementById('hud');
    const root = document.getElementById('game-root');

    this.hudBtn = document.createElement('button');
    this.hudBtn.id = 'btn-open-creative';
    this.hudBtn.type = 'button';
    this.hudBtn.className = 'hud-creative-btn';
    this.hudBtn.title = 'Творческий режим / Инструменты тестирования (F9)';
    this.hudBtn.textContent = '🧪 Творч. (F9)';
    this.hudBtn.onclick = () => this.toggle();
    if (hud) hud.appendChild(this.hudBtn);

    this.overlay = document.createElement('div');
    this.overlay.id = 'modal-creative';
    this.overlay.className = 'modal hidden';
    this.overlay.addEventListener('mousedown', e => { if (e.target === this.overlay) this.toggle(false); });
    this.overlay.innerHTML = `
      <div class="creative-window">
        <div class="struct-header" style="justify-content:space-between;padding:10px 14px;text-align:left">
          <div style="display:flex;align-items:center;gap:10px">
            <strong>🧪 Творческий режим (F9)</strong>
            <label class="creative-master-toggle" id="cr-master-lbl">
              <input type="checkbox" id="cr-master-chk" />
              <span id="cr-master-txt">ВЫКЛ</span>
            </label>
          </div>
          <button type="button" class="close-btn" id="btn-close-creative" style="position:static;transform:none">✕</button>
        </div>
        <div class="build-cat-tabs" id="cr-tabs">
          <button type="button" class="build-cat-tab active" data-ctab="player">🧑 Игрок и Читы</button>
          <button type="button" class="build-cat-tab" data-ctab="items">🎒 Предметы и Наборы</button>
          <button type="button" class="build-cat-tab" data-ctab="research">🔬 Исследования</button>
          <button type="button" class="build-cat-tab" data-ctab="world">🗺 Мир, ТП и Погода</button>
          <button type="button" class="build-cat-tab" data-ctab="entities">🐾 Сущности и База</button>
        </div>
        <div class="struct-body" id="cr-body" style="flex:1;min-height:0"></div>
      </div>`;
    root.appendChild(this.overlay);

    this.overlay.querySelector('#btn-close-creative').onclick = () => this.toggle(false);
    this.overlay.querySelector('#cr-master-chk').onchange = e => {
      this.state.enabled = e.target.checked;
      this.syncHudBadge();
      this.h.onStateChange?.();
      this.render();
    };
    this.overlay.querySelectorAll('#cr-tabs [data-ctab]').forEach(btn => {
      btn.onclick = () => {
        this.tab = btn.dataset.ctab;
        this.overlay.querySelectorAll('#cr-tabs [data-ctab]').forEach(b => b.classList.toggle('active', b === btn));
        this.render();
      };
    });
    this.syncHudBadge();
  }

  syncHudBadge() {
    if (!this.hudBtn) return;
    this.hudBtn.classList.toggle('active', Boolean(this.state.enabled));
    this.hudBtn.textContent = this.state.enabled ? '🧪 ТВОРЧ: ВКЛ (F9)' : '🧪 Творч. (F9)';
    const chk = this.overlay?.querySelector('#cr-master-chk');
    const txt = this.overlay?.querySelector('#cr-master-txt');
    const lbl = this.overlay?.querySelector('#cr-master-lbl');
    if (chk) chk.checked = Boolean(this.state.enabled);
    if (txt) txt.textContent = this.state.enabled ? 'ВКЛЮЧЁН' : 'ВЫКЛ';
    if (lbl) lbl.classList.toggle('on', Boolean(this.state.enabled));
  }

  toggle(force) {
    this.isOpen = force !== undefined ? force : !this.isOpen;
    this.overlay.classList.toggle('hidden', !this.isOpen);
    if (this.isOpen) {
      document.getElementById('inspect-tooltip')?.classList.add('hidden');
      this.syncHudBadge();
      this.render();
    }
  }

  render() {
    if (!this.isOpen) return;
    this.syncHudBadge();
    const body = this.overlay.querySelector('#cr-body');
    body.innerHTML = '';
    const ctx = this.h.getContext?.();
    if (!ctx) return;

    if (this.tab === 'player') this.renderPlayerTab(body, ctx);
    else if (this.tab === 'items') this.renderItemsTab(body);
    else if (this.tab === 'research') this.renderResearchTab(body, ctx);
    else if (this.tab === 'world') this.renderWorldTab(body, ctx);
    else if (this.tab === 'entities') this.renderEntitiesTab(body, ctx);
  }

  renderPlayerTab(body, ctx) {
    const s = this.state, p = ctx.player;
    const card = document.createElement('div'); card.className = 'st-card';
    card.innerHTML = `
      <b>Переключатели Творческого режима</b>
      <div class="cr-check-grid">
        <label class="rule-check"><input type="checkbox" data-k="godMode" ${s.godMode ? 'checked' : ''}/> Бессмертие + без истощения</label>
        <label class="rule-check"><input type="checkbox" data-k="instantBuild" ${s.instantBuild ? 'checked' : ''}/> Мгновенная постройка без ресурсов</label>
        <label class="rule-check"><input type="checkbox" data-k="showAllBuilds" ${s.showAllBuilds ? 'checked' : ''}/> Все постройки в меню (B)</label>
        <label class="rule-check"><input type="checkbox" data-k="instantCraft" ${s.instantCraft ? 'checked' : ''}/> Бесплатный мгновенный крафт</label>
        <label class="rule-check"><input type="checkbox" data-k="freeResearch" ${s.freeResearch ? 'checked' : ''}/> Исследования без ресурсов (бесплатно)</label>
        <label class="rule-check"><input type="checkbox" data-k="noOverload" ${s.noOverload ? 'checked' : ''}/> Без перегруза (беск. вес)</label>
        <label class="rule-check"><input type="checkbox" data-k="infinitePower" ${s.infinitePower ? 'checked' : ''}/> Бесконечная энергия EU (сети + гаджеты)</label>
        <label class="rule-check"><input type="checkbox" data-k="mapTeleport" ${s.mapTeleport ? 'checked' : ''}/> Телепорт по карте M (Shift+ЛКМ / кнопка)</label>
      </div>
      <div style="margin-top:6px">
        <div class="craft-qty-head"><span>Скорость движения игрока:</span><b id="cr-spd-lbl">×${s.speedMult.toFixed(1)} (${(6 * s.speedMult).toFixed(0)} / бег ${(12 * s.speedMult).toFixed(0)} км/ч)</b></div>
        <input type="range" id="cr-spd-sl" min="0.5" max="10" step="0.5" value="${s.speedMult}" style="width:100%"/>
      </div>`;
    card.querySelectorAll('input[data-k]').forEach(chk => {
      chk.onchange = () => {
        s[chk.dataset.k] = chk.checked;
        if (chk.checked && !s.enabled) { s.enabled = true; this.syncHudBadge(); }
        this.h.onStateChange?.();
      };
    });
    card.querySelector('#cr-spd-sl').oninput = e => {
      s.speedMult = Number(e.target.value) || 1;
      if (!s.enabled && s.speedMult !== 1) { s.enabled = true; this.syncHudBadge(); }
      card.querySelector('#cr-spd-lbl').textContent = `×${s.speedMult.toFixed(1)} (${(6 * s.speedMult).toFixed(0)} / бег ${(12 * s.speedMult).toFixed(0)} км/ч)`;
      this.h.onStateChange?.();
    };
    body.appendChild(card);

    const vitCard = document.createElement('div'); vitCard.className = 'st-card';
    vitCard.innerHTML = `
      <b>Быстрые действия и тест дебаффов</b>
      <div class="subtext">Позиция: X=${p.x.toFixed(1)} м, Y=${p.y.toFixed(1)} м • HP: ${Math.round(p.hp)} • Темп.: ${p.bodyTemp.toFixed(1)}°C</div>
      <div class="st-btn-row">
        <button id="cr-heal-all">Восстановить всё 100%</button>
        <button id="cr-clr-deb">Сбросить дебаффы</button>
        <button id="cr-kill" class="btn-danger">Убить (тест смерти)</button>
      </div>
      <div class="st-btn-row" id="cr-deb-btns"></div>`;
    vitCard.querySelector('#cr-heal-all').onclick = () => { this.h.onHealAll?.(); this.render(); };
    vitCard.querySelector('#cr-clr-deb').onclick = () => { this.h.onClearDebuffs?.(); this.render(); };
    vitCard.querySelector('#cr-kill').onclick = () => { this.toggle(false); this.h.onForceDeath?.(); };
    const debBox = vitCard.querySelector('#cr-deb-btns');
    for (const [key, lbl, amt] of [
      ['freezing', '+30% Замерз.', 30], ['overheating', '+30% Перегр.', 30], ['suffocation', '+30% Удушье', 30],
      ['cryoBurn', '+30% Крио', 30], ['toxicity', '+10 Токс.', 10], ['acid', '+10 Кисл.', 10],
      ['radiation', '+25 Рад.', 25], ['wetness', '+50% Мокрый', 50],
    ]) {
      const b = document.createElement('button'); b.style.background = '#334155'; b.textContent = lbl;
      b.onclick = () => { this.h.onAddDebuff?.(key, amt); this.render(); };
      debBox.appendChild(b);
    }
    body.appendChild(vitCard);
  }

  renderItemsTab(body) {
    const kitCard = document.createElement('div'); kitCard.className = 'st-card';
    kitCard.innerHTML = `<b>Готовые наборы снаряжения (1 клик)</b><div class="st-btn-row" id="cr-kit-row"></div>`;
    const kRow = kitCard.querySelector('#cr-kit-row');
    for (const [kId, kit] of Object.entries(KITS)) {
      const b = document.createElement('button'); b.textContent = kit.label;
      b.onclick = () => this.h.onGiveKit?.(kit.items, kit.label);
      kRow.appendChild(b);
    }
    const bClr = document.createElement('button'); bClr.className = 'btn-danger'; bClr.textContent = 'Очистить инв.';
    bClr.onclick = () => this.h.onClearInventory?.();
    kRow.appendChild(bClr);
    body.appendChild(kitCard);

    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    bar.innerHTML = `
      <input type="text" id="cr-it-search" placeholder="Поиск предмета (название или id)..." value="${this.itemQuery}" style="flex:1;min-width:180px;background:#101318;border:1px solid var(--border-color);color:#fff;padding:6px 8px;border-radius:4px;font-size:12px"/>
      <span class="subtext">Кол-во:</span>
      <div class="st-btn-row" style="margin:0" id="cr-qty-btns"></div>`;
    for (const q of [1, 5, 20, 100]) {
      const b = document.createElement('button'); b.textContent = String(q);
      if (this.itemQty === q) b.style.background = '#2b8a3e';
      b.onclick = () => { this.itemQty = q; this.render(); };
      bar.querySelector('#cr-qty-btns').appendChild(b);
    }
    body.appendChild(bar);

    const grid = document.createElement('div'); grid.className = 'tile-grid'; grid.style.maxHeight = '320px'; grid.style.overflowY = 'auto';
    const fillGrid = (qStr) => {
      grid.innerHTML = '';
      const ql = qStr.trim().toLowerCase();
      const items = Object.values(CATALOG).filter(it => !ql || it.name.toLowerCase().includes(ql) || it.id.toLowerCase().includes(ql));
      for (const it of items) {
        const tile = document.createElement('div'); tile.className = 'craft-tile available';
        tile.title = `${it.name} (${it.id}) — выдать ${this.itemQty} ${it.unit}`;
        tile.innerHTML = `<div class="craft-tile-title">${it.name}</div><div class="craft-tile-ico">${getIcon(it.iconKey)}</div>`;
        tile.onclick = () => this.h.onGiveItem?.(it.id, this.itemQty);
        grid.appendChild(tile);
      }
    };
    bar.querySelector('#cr-it-search').oninput = e => { this.itemQuery = e.target.value; fillGrid(this.itemQuery); };
    fillGrid(this.itemQuery);
    body.appendChild(grid);
  }

  renderResearchTab(body, ctx) {
    const top = document.createElement('div'); top.className = 'st-card';
    top.innerHTML = `
      <b>Массовое открытие исследований (${ctx.research.unlocked.size} / ${REGISTRY.list('research').length})</b>
      <div class="st-btn-row">
        <button id="cr-res-all" style="background:#2b8a3e">Открыть ВСЕ</button>
        <button data-tier="1">До Т1</button><button data-tier="2">До Т2</button><button data-tier="3">До Т3</button>
        <button data-tier="4">До Т4</button><button data-tier="5">До Т5</button><button data-tier="6">До Т6</button>
        <button id="cr-res-rst" class="btn-danger">Сбросить все</button>
      </div>`;
    top.querySelector('#cr-res-all').onclick = () => { this.h.onUnlockAllResearch?.(); this.render(); };
    top.querySelector('#cr-res-rst').onclick = () => { this.h.onResetAllResearch?.(); this.render(); };
    top.querySelectorAll('[data-tier]').forEach(b => {
      b.onclick = () => { this.h.onUnlockResearchUpToTier?.(Number(b.dataset.tier)); this.render(); };
    });
    body.appendChild(top);

    const srch = document.createElement('input');
    srch.type = 'text'; srch.placeholder = 'Фильтр исследований...'; srch.value = this.resQuery;
    srch.style.cssText = 'width:100%;background:#101318;border:1px solid var(--border-color);color:#fff;padding:6px 8px;border-radius:4px;font-size:12px';
    body.appendChild(srch);

    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:5px;max-height:310px;overflow-y:auto';
    const fill = (qStr) => {
      list.innerHTML = '';
      const ql = qStr.trim().toLowerCase();
      for (const n of REGISTRY.list('research')) {
        if (ql && !n.name.toLowerCase().includes(ql) && !n.id.toLowerCase().includes(ql)) continue;
        const done = ctx.research.isUnlocked(n.id);
        const row = document.createElement('div'); row.className = 'socket-row';
        row.innerHTML = `<span><b>Т${n.tier}${n.requiresAiCore ? ' ИИ' : ''}</b> • ${n.name} <span class="subtext">(${formatBytes(ctx.research.getTotalBytes(n))})</span></span>
          <button type="button" class="${done ? 'btn-danger' : 'craft-btn'}" style="padding:3px 9px;font-size:11px">${done ? 'Сбросить' : 'Открыть'}</button>`;
        row.querySelector('button').onclick = () => { this.h.onToggleResearch?.(n.id); this.render(); };
        list.appendChild(row);
      }
    };
    srch.oninput = e => { this.resQuery = e.target.value; fill(this.resQuery); };
    fill(this.resQuery);
    body.appendChild(list);
  }

  renderWorldTab(body, ctx) {
    const p = ctx.player, t = ctx.time;
    const tpCard = document.createElement('div'); tpCard.className = 'st-card';
    tpCard.innerHTML = `
      <b>Телепортация по координатам и биомам (также работает Shift+ЛКМ на карте M!)</b>
      <div class="input-row">
        <span class="subtext">X:</span><input type="number" id="cr-tp-x" value="${Math.round(p.x)}"/>
        <span class="subtext">Y:</span><input type="number" id="cr-tp-y" value="${Math.round(p.y)}"/>
        <button class="craft-btn" id="cr-tp-go" style="padding:5px 12px">Телепорт</button>
      </div>
      <div class="subtext" style="margin-top:4px">Быстрый телепорт в глобальные и локальные биомы:</div>
      <div class="st-btn-row" id="cr-biome-tps"></div>
      <div class="input-row" style="margin-top:6px">
        <span class="subtext">Туман R (м, до 20000):</span>
        <input type="number" id="cr-fog-rad-in" min="50" max="20000" step="50" value="1500"/>
        <button class="craft-btn" id="cr-fog-go" style="padding:5px 10px">Открыть</button>
        <button id="cr-fog-rst" class="btn-danger" style="padding:5px 9px;border:none;border-radius:4px;cursor:pointer;font-size:11px;font-weight:700;color:#fff">Сброс</button>
      </div>
      <div class="st-btn-row" style="margin-top:4px">
        <button data-fr="300">300 м</button>
        <button data-fr="1000">1 км</button>
        <button data-fr="3000">3 км</button>
        <button data-fr="10000">10 км</button>
        <button data-fr="20000">20 км</button>
      </div>`;
    tpCard.querySelector('#cr-tp-go').onclick = () => {
      this.h.onTeleport?.(Number(tpCard.querySelector('#cr-tp-x').value) || 0, Number(tpCard.querySelector('#cr-tp-y').value) || 0);
      this.toggle(false);
    };
    const bBox = tpCard.querySelector('#cr-biome-tps');
    for (const [bId, lbl] of [
      ['meadow', 'Поляна (0,0)'], ['forest', 'Лес'], ['tundra', 'Тундра'], ['permafrost', 'Вечная мерзлота'],
      ['polar_wasteland', 'Ледяная пустошь (Сев.)'], ['highlands', 'Высокогорье'], ['snow_peaks', 'Снежные пики'],
      ['jungle', 'Тропики'], ['desert', 'Пустыня'], ['magma_sea', 'Магмат. море (Юг)'],
      ['sea', 'Море'], ['magma_rifts', 'Магма (+800°C)'], ['cryo_crystals', 'Крио (-250°C)'],
      ['red_meadow', 'Рыжая поляна'], ['scorched_wasteland', 'Пустошь'], ['toxic_forest', 'Токсичный лес'],
      ['acid_swamp', 'Кислот. болото'], ['swamp', 'Болото'], ['rocky', 'Скалистость'],
    ]) {
      const b = document.createElement('button'); b.style.background = '#2c3a47'; b.textContent = lbl;
      b.onclick = () => { this.h.onTeleportToBiome?.(bId); this.toggle(false); };
      bBox.appendChild(b);
    }
    /* CR_FOG_BIND_FIXED_V1 */
    const fogIn = tpCard.querySelector('#cr-fog-rad-in');
    const fogGo = tpCard.querySelector('#cr-fog-go');
    if (fogGo && fogIn) {
      fogGo.onclick = () => {
        const r = Math.max(50, Math.min(20000, Number(fogIn.value) || 1500));
        fogIn.value = String(r);
        this.h.onRevealFog?.(r);
      };
    }
    tpCard.querySelectorAll('[data-fr]').forEach(b => {
      b.onclick = () => { const r = Number(b.dataset.fr); if (fogIn) fogIn.value = String(r); this.h.onRevealFog?.(r); };
    });
    const fogRst = tpCard.querySelector('#cr-fog-rst');
    if (fogRst) fogRst.onclick = () => this.h.onResetFog?.();
    body.appendChild(tpCard);

    const wCard = document.createElement('div'); wCard.className = 'st-card';
    wCard.innerHTML = `
      <b>Время (Д${t.day} • ${t.getFormattedClock()} • ${t.getSeason().name}) и Погода</b>
      <div class="st-btn-row" id="cr-time-btns"></div>
      <div class="st-btn-row" id="cr-tspd-btns"></div>
      <div class="st-btn-row" id="cr-sky-btns"></div>
      <div class="st-btn-row" id="cr-wind-btns"></div>`;
    for (const [lbl, hrs] of [['+1 ч', 1], ['+6 ч', 6], ['+1 сут', 24], ['+10 сут (подсез.)', 240], ['+30 сут (сезон)', 720], ['Утро 08:00', 'morning'], ['Полночь 00:00', 'night']]) {
      const b = document.createElement('button'); b.textContent = lbl;
      b.onclick = () => { this.h.onAdvanceTime?.(hrs); this.render(); };
      wCard.querySelector('#cr-time-btns').appendChild(b);
    }
    for (const mul of [0, 1, 10, 60, 300]) {
      const b = document.createElement('button'); b.textContent = mul === 0 ? 'Пауза (×0)' : `Время ×${mul}`;
      if (this.state.timeSpeedMult === mul) b.style.background = '#2b8a3e';
      b.onclick = () => { this.state.timeSpeedMult = mul; if (!this.state.enabled && mul !== 1) this.state.enabled = true; this.h.onStateChange?.(); this.render(); };
      wCard.querySelector('#cr-tspd-btns').appendChild(b);
    }
    for (const [idx, lbl] of [[0, 'Ясно'], [1, 'Облачно'], [2, 'Пасмурно'], [4, 'Дождь'], [5, 'Ливень']]) {
      const b = document.createElement('button'); b.style.background = '#334155'; b.textContent = lbl;
      b.onclick = () => { this.h.onSetWeather?.(idx, null); this.render(); };
      wCard.querySelector('#cr-sky-btns').appendChild(b);
    }
    for (const [lvl, lbl] of [[0, 'Штиль'], [2, 'Средний ветер'], [4, 'Ураган'], ['storm_on', '⚡ Вызвать Бурю'], ['storm_off', 'Остановить бурю']]) {
      const b = document.createElement('button'); b.style.background = lvl === 'storm_on' ? '#b91c1c' : '#334155'; b.textContent = lbl;
      b.onclick = () => { this.h.onSetWeather?.(null, lvl); this.render(); };
      wCard.querySelector('#cr-wind-btns').appendChild(b);
    }
    body.appendChild(wCard);
  }

  renderEntitiesTab(body) {
    const baseCard = document.createElement('div'); baseCard.className = 'st-card';
    baseCard.innerHTML = `
      <b>Управление базой и сущностями рядом</b>
      <div class="st-btn-row">
        <button id="cr-refill-base" style="background:#2b8a3e">Зарядить и заправить всю базу</button>
        <button id="cr-finish-projs">Достроить все проекции вокруг</button>
        <button id="cr-clear-mobs" class="btn-danger">Удалить врагов в 30 м</button>
      </div>`;
    baseCard.querySelector('#cr-refill-base').onclick = () => this.h.onRefillBase?.();
    baseCard.querySelector('#cr-finish-projs').onclick = () => this.h.onFinishAllProjections?.();
    baseCard.querySelector('#cr-clear-mobs').onclick = () => this.h.onClearNearbyHostiles?.();
    body.appendChild(baseCard);

    const mobCard = document.createElement('div'); mobCard.className = 'st-card';
    mobCard.innerHTML = `<b>Заспавнить монстра / улей рядом (5 м)</b><div class="st-btn-row" id="cr-mob-row"></div>`;
    for (const m of REGISTRY.list('monsters')) {
      const b = document.createElement('button'); b.textContent = m.name;
      b.onclick = () => this.h.onSpawnEntity?.('monster', m.id);
      mobCard.querySelector('#cr-mob-row').appendChild(b);
    }
    const bHive = document.createElement('button'); bHive.style.background = '#7e22ce'; bHive.textContent = 'Улей';
    bHive.onclick = () => this.h.onSpawnEntity?.('hive', 'hive');
    mobCard.querySelector('#cr-mob-row').appendChild(bHive);
    body.appendChild(mobCard);

    const anCard = document.createElement('div'); anCard.className = 'st-card';
    anCard.innerHTML = `<b>Заспавнить животное рядом (6 м)</b><div class="st-btn-row" id="cr-an-row"></div>`;
    for (const a of REGISTRY.list('animals')) {
      const b = document.createElement('button'); b.style.background = '#2b6a4e'; b.textContent = a.name;
      b.onclick = () => this.h.onSpawnEntity?.('animal', a.id);
      anCard.querySelector('#cr-an-row').appendChild(b);
    }
    body.appendChild(anCard);
  }
}