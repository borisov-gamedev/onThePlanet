import { CONFIG, CATALOG, formatApproxWeight, quantizeWeightStep } from '../config.js';
import { STRUCTURE_DEFS } from '../systems/structures.js';
import { getIcon } from '../icons/index.js';

const $ = id => document.getElementById(id);
const mx = (a, b, t) => 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)) + ')';
const W = [255, 255, 255], Y = [235, 195, 65], R = [215, 50, 50], B = [125, 15, 28];
const cl = (p, y, r) => p >= y ? '#fff'
  : p >= r ? mx(W, Y, 0.2 + 0.8 * (y - p) / (y - r))
  : (p = (r - p) / r) < 0.5 ? mx(Y, R, p * 2) : mx(R, B, (p - 0.5) * 2);
const dCl = (v, s) => v <= s ? '#fff'
  : (v = Math.min(1, (v - s) / Math.max(1, 100 - s))) < 0.4 ? mx(W, Y, 0.2 + 0.8 * (v / 0.4))
  : mx(Y, R, (v - 0.4) / 0.6);
const vArr = r => r < 0 ? '◀'.repeat(-r) : r > 0 ? '▶'.repeat(r) : '';
const quant15 = pct => pct <= 0 ? 0 : Math.min(100, Math.ceil((pct / 100) * CONFIG.HUD_QUANT_STEPS) * (100 / CONFIG.HUD_QUANT_STEPS));
const isDiscreteUnit = u => u === 'шт' || u === 'м';
const RING_CIRC = 207.35;

const fmtTempDebuffPct = (val, hasThermo, hasBio) => hasBio ? `${val.toFixed(1)}%` : hasThermo ? `${Math.round(val)}%` : `${Math.min(100, Math.ceil(val / 5) * 5)}%`;
const fmtBadgeMass = (kg, hasScales) => hasScales ? (kg < 1 ? `${Math.round(kg * 1000)}г` : `${kg.toFixed(2)}кг`) : formatApproxWeight(kg).replace(' ', '');
const fmtOverloadMass = (kg, hasScales) => hasScales
  ? (kg < 1 ? `${Math.round(kg * 1000)}г` : `${kg.toFixed(1)}кг`)
  : formatApproxWeight(kg).replace(' ', '');
const fmtCarryLimit = (v) => Number.isInteger(v) ? String(v) : v.toFixed(1);

function tPos(t, cMin, cMax) {
  if (t < cMin) return 38 * (1 - Math.pow(Math.min(1, (cMin - t) / 280), 0.36));
  if (t > cMax) return 62 + 38 * Math.pow(Math.min(1, (t - cMax) / 800), 0.34);
  return 38 + ((t - cMin) / Math.max(1, cMax - cMin)) * 24;
}

const T_ICO = {
  n: '<svg viewBox="0 0 24 24"><path d="M15 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0zm-3-9a1 1 0 0 1 1 1v4h-2V5a1 1 0 0 1 1-1z"/></svg>',
  c: '<svg viewBox="0 0 24 24"><path d="M22 11h-4.17l3.24-3.24-1.41-1.42L15 11h-2V9l4.66-4.66-1.42-1.41L13 6.17V2h-2v4.17L7.76 2.93 6.34 4.34 11 9v2H9L4.34 6.34 2.93 7.76 6.17 11H2v2h4.17l-3.24 3.24 1.41 1.42L9 13h2v2l-4.66 4.66 1.42 1.41L11 17.83V22h2v-4.17l3.24 3.24 1.42-1.41L13 15v-2h2l4.66 4.66 1.41-1.42L17.83 13H22z"/></svg>',
  h: '<svg viewBox="0 0 24 24"><path d="M6.76 4.84l-1.8-1.79-1.41 1.41 1.79 1.79 1.42-1.41zM4 10.5H1v2h3v-2zm9-9.95h-2V3.5h2V.55zm7.45 3.91l-1.41-1.41-1.79 1.79 1.41 1.41 1.79-1.79zm-3.21 13.7l1.79 1.8 1.41-1.41-1.8-1.79-1.4 1.4zM20 10.5v2h3v-2h-3zm-8-5c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6-2.69-6-6-6zm-1 16.95h2V19.5h-2v2.95zm-7.45-3.91l1.41 1.41 1.79-1.8-1.41-1.41-1.79 1.8z"/></svg>',
};

const OVERLOAD_ICON_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 7a3 3 0 1 1 6 0h1.5a2 2 0 0 1 1.9 1.5l2 8A2.5 2.5 0 0 1 18 19.5H6a2.5 2.5 0 0 1-2.4-3l2-8A2 2 0 0 1 7.5 7H9zm2 0h2a1 1 0 1 0-2 0z"/></svg>';
const AREA_SELECT_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5" stroke-dasharray="3.5 2.5" stroke="#bae6fd"/><path d="M9 12h6M12 9v6" stroke="#38bdf8" stroke-width="2.2"/></svg>';
const SHOCK_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="#c084fc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5a7.5 7.5 0 0 0-7.5 7.5c0 2.6 1.3 4.8 3.3 6.2V20h8.4v-3.8c2-1.4 3.3-3.6 3.3-6.2A7.5 7.5 0 0 0 12 2.5z" fill="rgba(192,132,252,0.18)"/><path d="M12.6 6.8L9.2 12h3l-1 4.6 3.6-5.4h-2.9l.7-4.4z" fill="#e879f9" stroke="none"/></svg>';

const DEBUFF_ALERT_META = {
  freezing:       { title: 'Замерзание',             border: '#7dd3fc', svg: () => '<svg viewBox="0 0 24 24" fill="#7dd3fc"><path d="M22 11h-4.17l3.24-3.24-1.41-1.42L15 11h-2V9l4.66-4.66-1.42-1.41L13 6.17V2h-2v4.17L7.76 2.93 6.34 4.34 11 9v2H9L4.34 6.34 2.93 7.76 6.17 11H2v2h4.17l-3.24 3.24 1.41 1.42L9 13h2v2l-4.66 4.66 1.42 1.41L11 17.83V22h2v-4.17l3.24 3.24 1.42-1.41L13 15v-2h2l4.66 4.66 1.41-1.42L17.83 13H22z"/></svg>' },
  overheating:    { title: 'Перегрев',               border: '#fb923c', svg: () => '<svg viewBox="0 0 24 24" fill="#fb923c"><circle cx="12" cy="12" r="5"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M19.8 4.2l-2.1 2.1M6.3 17.7l-2.1 2.1" stroke="#fb923c" stroke-width="2" stroke-linecap="round"/></svg>' },
  suffocation:    { title: 'Удушье',                 border: '#cbd5e1', svg: () => getIcon('debuff_suffocation') },
  cryoBurn:       { title: 'Крио-ожог',              border: '#38bdf8', svg: () => getIcon('def_cold') },
  acid:           { title: 'Кислотный ожог',         border: '#a3e635', svg: () => '<svg viewBox="0 0 24 24" fill="#a3e635"><path d="M9 3v2h1v4.5L5.2 18c-.7 1.2.2 2.7 1.6 2.7h10.4c1.4 0 2.3-1.5 1.6-2.7L14 9.5V5h1V3H9z"/></svg>' },
  toxicity:       { title: 'Токсичность',            border: '#c084fc', svg: () => '<svg viewBox="0 0 24 24" fill="#c084fc"><path d="M12 2a9 9 0 0 0-9 9c0 3.1 1.6 5.8 4 7.4V21h10v-2.6c2.4-1.6 4-4.3 4-7.4a9 9 0 0 0-9-9zm-3 11a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>' },
  radiation:      { title: 'Радиация',               border: '#facc15', svg: () => '<svg viewBox="0 0 24 24" fill="#facc15"><path d="M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-2.8-1.6L5.7 2.3A10 10 0 0 0 2 11h7c0-.9.4-1.8 1.2-2.6zm5.6 0c.8.8 1.2 1.7 1.2 2.6h7a10 10 0 0 0-3.7-8.7l-3.5 6.1zM12 15c-.6 0-1.1-.2-1.5-.5L7 20.6a10 10 0 0 0 10 0l-3.5-6.1c-.4.3-.9.5-1.5.5z"/></svg>' },
  unknown_health: { title: 'Ухудшение самочувствия', border: '#facc15', svg: () => getIcon('mk_hazard') },
};

const DEBUFF_INFO_DATA = {
  coverload: {
    title: 'Перегруз',
    border: '#facc15',
    what: 'Общий вес предметов в инвентаре и на поясе превышает максимальную грузоподъёмность (100%).',
    effect: 'Белая зона (100–125%): бег ослабляется, расход ккал/бодрости 150–200%. Жёлтая (125–150%): бег запрещён, ходьба замедляется, расход 200–250%. Красная (>150%): вы не можете двигаться.',
    protect: 'Сбросьте лишние вещи (вкладка «Поблизости»), нажмите G для аварийного сброса рюкзака, наденьте рюкзак получше / Экзоскелет или поставьте Моторный имплант.',
  },
  cwet: {
    title: 'Намокание',
    border: '#38bdf8',
    what: 'Одежда промокла от дождя, ливня или захода в воду.',
    effect: 'Ускоряет охлаждение/нагрев тела (до ×3.2 при 100%) и сдвигает комфортную температуру вверх — вы намного быстрее замерзаете на холоде и ветру.',
    protect: 'Укройтесь под навесом, большим деревом, в палатке или куполе; носите непромокаемый плащ/костюм; согрейтесь и быстро просушитесь рядом с костром или печью.',
  },
  cfr: {
    title: 'Замерзание',
    border: '#7dd3fc',
    what: 'Температура тела ниже нижней границы вашего комфортного диапазона.',
    effect: 'Усиливает расход калорий и бодрости, блокирует регенерацию HP. При 100% — смерть от переохлаждения.',
    protect: 'Наденьте тёплую одежду (накидка, куртка, шапка, балаклава, полярная парка, климат-костюм, сверхкостюм ИИ). Согрейтесь у костра, печи, в палатке или в куполе с буржуйкой/теплогенератором/кондиционером.',
  },
  coh: {
    title: 'Перегрев',
    border: '#fb923c',
    what: 'Температура тела выше верхней границы вашего комфортного диапазона.',
    effect: 'Сильно ускоряет потерю воды и бодрости, блокирует регенерацию HP. При 100% — смерть от теплового удара.',
    protect: 'Отойдите от лавы/разломов/костров, зайдите в купол с Кондиционером, наденьте шляпу от солнца, плащ от жары, Охлаждающий/Климат-костюм или Сверхкостюм ИИ (заправленный хладагентом и EU).',
  },
  cbr: {
    title: 'Термический ожог (Огонь)',
    border: '#ef4444',
    what: 'Вы стоите в огне, лаве, огненной луже или на экстремальной жаре без сверхкостюма.',
    effect: 'Отнимает около 20% HP в секунду! Блокирует ускорение времени и регенерацию.',
    protect: 'Немедленно сойдите с огня/лавы/лужи! В магматических разломах используйте Сверхкостюм ИИ (заправленный хладагентом и EU).',
  },
  csuf: {
    title: 'Удушье',
    border: '#cbd5e1',
    what: 'Слишком высокая пыльность воздуха (Выгоревшая пустошь) или атмосфера без пригодного кислорода.',
    effect: 'Быстро заполняет шкалу без потери HP. При 100% — мгновенная смерть от удушья.',
    protect: 'От пыли: Тканевая маска (≤2), Респиратор (≤5) или Противогаз (≤30) со сменным фильтром. В бескислородных биомах: заполненный Баллон с кислородом (с целым шлангом) или герметичный купол с вентиляцией.',
  },
  ccryo: {
    title: 'Крио-ожог',
    border: '#38bdf8',
    what: 'Экстремальный холод (< −35°C) при переохлаждении или переохлаждение кожи костюмом.',
    effect: 'Выше 5% начинает напрямую отнимать HP и блокирует регенерацию.',
    protect: 'Покиньте морозную зону, согрейтесь в куполе/капсуле выживания/у костра или используйте Полярную парку / Сверхкостюм ИИ.',
  },
  co2: {
    title: 'Кислород (O₂)',
    border: '#38bdf8',
    what: 'Индикатор запаса в Баллоне с кислородом и безопасности атмосферы.',
    effect: 'В бескислородных биомах (Магма, Крио, горы, глубокий токс./кисл./рад./пыль) O₂ тратится постоянно; при беге (×2.4) и регенерации HP (+0.8×) расход выше. При повреждении шланга происходит быстрая утечка (+55%/ч). Без O₂ начинается быстрое удушье.',
    protect: 'Держите в инвентаре заправленный Баллон с кислородом (заправляется на Кислородной станции за 0.5 л чистой воды и EU). Если шланг повреждён — срочно почините его в инвентаре (полимеры или верёвка).',
  },
  cac: {
    title: 'Кислотный ожог',
    border: '#a3e635',
    what: 'Воздействие кислотной атмосферы, кислотного дождя, ядовитых луж или плевков монстров.',
    effect: 'Если уровень выше порога защиты (щит) — отнимает HP и разъедает обычную верхнюю одежду!',
    protect: 'Носите Химзащитный костюм (или Климат/Рад-костюм/Сверхкостюм ИИ), Противогаз с фильтром, прячьтесь в куполе с вентиляцией. Для лечения используйте Антидот.',
  },
  ctx: {
    title: 'Токсичность',
    border: '#c084fc',
    what: 'Отравление токсичным воздухом, грязной водой, сырой пищей, красными ягодами или плевками плевуна.',
    effect: 'Если уровень выше порога защиты (щит) — постоянно отнимает HP и блокирует регенерацию.',
    protect: 'Носите Респиратор или Противогаз с фильтром, кипятите воду (или чистите в Очистителе), готовьте мясо/рыбу. Снимается Антидотом и со временем проходит на чистом воздухе.',
  },
  crd: {
    title: 'Радиация',
    border: '#facc15',
    what: 'Облучение от радиоактивного биома (Рыжая поляна) или фонящих предметов в инвентаре.',
    effect: 'Отнимает HP пропорционально дозе и блокирует регенерацию выше порога 5.',
    protect: 'Носите Счётчик Гейгера (виден уровень), Свинцовый контейнер в инвентаре (-95% фона предметов), Радиозащитный костюм или Сверхкостюм ИИ; отмывайте лут и себя на Станции дезактивации; принимайте Антирадин.',
  },
  cshock: {
    title: 'Шок возрождения',
    border: '#c084fc',
    what: 'Временное истощение организма после реанимации (длится 12 игровых часов).',
    effect: 'Снижает скорость добычи и крафта на 15%, а также уменьшает максимальный переносимый вес на 15%.',
    protect: 'Отдохните или дождитесь окончания таймера (12 ч); на время шока избегайте тяжёлого перегруза.',
  },
};

const BLOCKING_MODALS = ['modal-inventory', 'modal-structure', 'modal-build', 'modal-creative', 'action-modal-overlay', 'craft-modal-overlay', 'item-modal-overlay', 'dismantle-confirm-overlay', 'modal-death', 'modal-victory', 'debuff-alert-overlay', 'debuff-info-overlay', 'main-menu-overlay', 'menu-dialog-overlay'];

export class HudUI {
  constructor(handlers) {
    this.h = handlers;
    this.currentWorld = null;
    this.currentPlayer = null;
    this.lastHotbarSig = '';
    this.lastWindLevel = -1;
    this.lastPrecipMode = '';
    this._lastTipHtml = '';

    this.initStaticIcons();
    this.ensureDynamicHudDom();
    this.bindButtons();
  }

  initStaticIcons() {
    if ($('btn-ico-sack')) $('btn-ico-sack').innerHTML = getIcon('basic_sack');
    if ($('btn-ico-inv')) $('btn-ico-inv').innerHTML = getIcon('crate');
    if ($('btn-ico-build')) $('btn-ico-build').innerHTML = getIcon('build_hammer');
    if ($('btn-ico-map')) $('btn-ico-map').innerHTML = getIcon('map_icon');
    if ($('btn-ico-sleep')) $('btn-ico-sleep').innerHTML = getIcon('act_sleep');
  }

  ensureDynamicHudDom() {
    const dialWin = document.querySelector('.env-dial-window');
    if (dialWin && !$('env-moon-rotor')) {
      $('env-dial-rotor')?.querySelector('.tld-moon-dot')?.remove();
      const innerArc = document.createElement('div');
      innerArc.className = 'env-dial-inner-arc';
      dialWin.appendChild(innerArc);
      const moonRotor = document.createElement('div');
      moonRotor.id = 'env-moon-rotor';
      moonRotor.innerHTML = '<div class="tld-moon-dot" id="env-moon-dot"></div>';
      dialWin.appendChild(moonRotor);
    }

    const dialBox = document.querySelector('.env-dial-box');
    if (dialBox && !$('env-precip-layer')) {
      const layer = document.createElement('div');
      layer.id = 'env-precip-layer';
      dialBox.appendChild(layer);
    }

    const envPanel = document.querySelector('.env-panel');
    if (envPanel && !$('env-forecast-line')) {
      const fl = document.createElement('div');
      fl.id = 'env-forecast-line';
      fl.className = 'env-forecast hidden';
      envPanel.appendChild(fl);
    }

    const hud = $('hud');
    if (hud && !$('btn-area-select')) {
      const btn = document.createElement('button');
      btn.id = 'btn-area-select';
      btn.type = 'button';
      btn.className = 'sq-hud-btn';
      btn.style.cssText = 'right:278px;bottom:26px;border-color:#38bdf8;';
      btn.title = 'Выделить территорию (X): сбор ресурсов, массовая посадка ростков, компост, урожай, срезка';
      btn.innerHTML = `<span class="sq-key">X</span><span class="sq-ico">${AREA_SELECT_ICON_SVG}</span>`;
      hud.appendChild(btn);
    }

    const hintEl = $('controls-hint');
    if (hintEl && !hintEl.innerHTML.includes('<b>X</b>')) {
      hintEl.innerHTML += ' • <b>X</b> — выделить • <b>F</b> — фонарь • <b>T</b> — науки';
    }

    const hudBottom = $('hud-bottom'), hotbar = $('hotbar');
    if (hudBottom && hotbar && !$('hotbar-weight-wrap')) {
      const wrap = document.createElement('div');
      wrap.id = 'hotbar-weight-wrap';
      wrap.title = 'Общая загруженность персонажа (без датчика «Весы» — приблизительно)';
      wrap.innerHTML = `<div id="hotbar-weight-track"><div id="hotbar-weight-fill"></div></div><span id="hotbar-weight-lbl"></span>`;
      hudBottom.insertBefore(wrap, hotbar);
    }

    const debuffsBox = document.querySelector('.debuffs');
    if (debuffsBox && !$('coverload')) {
      const ov = document.createElement('div');
      ov.className = 'cell'; ov.id = 'coverload'; ov.style.display = 'none';
      ov.innerHTML = `<div class="c-arr" id="aoverload"></div><div class="c-ico" id="ioverload">${OVERLOAD_ICON_SVG}</div><div class="c-ft"><span id="voverload"></span></div>`;
      debuffsBox.prepend(ov);
    }
    if (debuffsBox && !$('cshock')) {
      const sh = document.createElement('div');
      sh.className = 'cell'; sh.id = 'cshock'; sh.style.display = 'none';
      sh.style.borderColor = '#c084fc'; sh.style.background = '#281838';
      sh.title = 'Шок возрождения: -15% к скорости добычи/крафта и -15% к макс. переносимому весу';
      sh.innerHTML = `<div class="c-arr" id="ashock"></div><div class="c-ico">${SHOCK_ICON_SVG}</div><div class="c-ft"><span id="vshock" style="color:#e9d5ff"></span></div>`;
      debuffsBox.appendChild(sh);
    }
    if (debuffsBox && !$('csuf')) {
      const suf = document.createElement('div');
      suf.className = 'cell'; suf.id = 'csuf'; suf.style.display = 'none';
      suf.title = 'Удушье от пыли (100% — смерть без урона HP! Нужен Респиратор или Противогаз)';
      suf.innerHTML = `<div class="c-arr" id="asuf"></div><div class="c-ico">${getIcon('debuff_suffocation')}</div><div class="c-ft"><span id="vsuf"></span></div>`;
      debuffsBox.appendChild(suf);
    }
    if (debuffsBox && !$('ccryo')) {
      const cryo = document.createElement('div');
      cryo.className = 'cell'; cryo.id = 'ccryo'; cryo.style.display = 'none'; cryo.style.borderColor = '#38bdf8';
      cryo.title = 'Крио-ожог (экстремальное переохлаждение кожи / злоупотребление хладагентом)';
      cryo.innerHTML = `<div class="c-arr" id="acryo"></div><div class="c-ico">${getIcon('def_cold')}</div><div class="c-ft"><span id="vcryo"></span></div>`;
      debuffsBox.appendChild(cryo);
    }
    if (debuffsBox && !$('co2')) {
      const o2 = document.createElement('div');
      o2.className = 'cell'; o2.id = 'co2'; o2.style.display = 'none'; o2.style.borderColor = '#38bdf8';
      o2.innerHTML = `<div class="c-ico">${getIcon('oxygen_tank')}</div><div class="c-ft"><span id="vo2"></span></div>`;
      debuffsBox.appendChild(o2);
    }

    const root = $('game-root') || document.body;
    if (!$('debuff-alert-overlay')) {
      const ov = document.createElement('div');
      ov.id = 'debuff-alert-overlay';
      ov.className = 'hidden';
      ov.innerHTML = `
        <div class="debuff-alert-modal" id="debuff-alert-card">
          <h3 class="debuff-alert-title" id="dalert-title"></h3>
          <div class="debuff-alert-icon" id="dalert-icon"></div>
          <div class="debuff-alert-actions">
            <button type="button" class="btn-confirm" id="dalert-continue">Продолжить действие</button>
            <button type="button" class="btn-cancel" id="dalert-pause">Приостановить действие</button>
          </div>
        </div>`;
      root.appendChild(ov);
    }
    if (!$('debuff-info-overlay')) {
      const infoOv = document.createElement('div');
      infoOv.id = 'debuff-info-overlay';
      infoOv.className = 'hidden';
      infoOv.innerHTML = `
        <div class="debuff-info-modal" id="debuff-info-card">
          <div class="modal-head-row" style="align-items:center">
            <div class="debuff-info-head">
              <div class="debuff-info-ico" id="dinfo-ico"></div>
              <div>
                <h3 class="debuff-info-title" id="dinfo-title"></h3>
                <div class="debuff-info-live" id="dinfo-live"></div>
              </div>
            </div>
            <button type="button" class="close-btn" id="dinfo-close-x">✕</button>
          </div>
          <div class="debuff-info-block"><b>Что это:</b> <span id="dinfo-what"></span></div>
          <div class="debuff-info-block"><b>На что влияет:</b> <span id="dinfo-effect"></span></div>
          <div class="debuff-info-block"><b>Как защититься / снять:</b> <span id="dinfo-protect"></span></div>
          <div class="item-modal-actions"><button type="button" class="btn-confirm" id="dinfo-ok">Понятно</button></div>
        </div>`;
      root.appendChild(infoOv);
    }
  }

  bindButtons() {
    if ($('btn-open-sleep')) $('btn-open-sleep').onclick = () => this.h.onOpenGroundSleep?.();
    if ($('btn-area-select')) $('btn-area-select').onclick = () => this.h.onToggleAreaSelect?.();
    if ($('btn-drop-sack')) $('btn-drop-sack').onclick = () => this.h.onDropSack();
    if ($('task-cancel-btn')) $('task-cancel-btn').onclick = () => this.h.onCancelTask();
    if ($('dalert-continue')) $('dalert-continue').onclick = () => this.h.onDebuffAlertContinue?.();
    if ($('dalert-pause')) $('dalert-pause').onclick = () => this.h.onDebuffAlertPause?.();
    const debuffsBox = document.querySelector('.debuffs');
    if (debuffsBox) {
      debuffsBox.addEventListener('mousedown', e => { if (e.target.closest('.cell')) e.stopPropagation(); });
      debuffsBox.addEventListener('click', e => {
        const cell = e.target.closest('.cell');
        if (!cell?.id) return;
        e.stopPropagation();
        this.showDebuffInfo(cell.id);
      });
    }
    if ($('debuff-info-overlay')) {
      $('debuff-info-overlay').addEventListener('mousedown', e => { if (e.target.id === 'debuff-info-overlay') this.closeDebuffInfo(); });
    }
    if ($('dinfo-close-x')) $('dinfo-close-x').onclick = () => this.closeDebuffInfo();
    if ($('dinfo-ok')) $('dinfo-ok').onclick = () => this.closeDebuffInfo();
  }

  get isDebuffAlertOpen() {
    const el = $('debuff-alert-overlay');
    return Boolean(el && !el.classList.contains('hidden'));
  }

  showDebuffAlert(debuffKey) {
    const meta = DEBUFF_ALERT_META[debuffKey] || DEBUFF_ALERT_META.unknown_health;
    this.hideInspectTooltip();
    if ($('dalert-title')) $('dalert-title').textContent = meta.title;
    if ($('dalert-icon')) {
      $('dalert-icon').innerHTML = meta.svg();
      $('dalert-icon').style.borderColor = meta.border;
    }
    if ($('debuff-alert-card')) $('debuff-alert-card').style.borderColor = meta.border;
    $('debuff-alert-overlay')?.classList.remove('hidden');
  }

  hideDebuffAlert() {
    $('debuff-alert-overlay')?.classList.add('hidden');
  }

  get isDebuffInfoOpen() {
    const el = $('debuff-info-overlay');
    return Boolean(el && !el.classList.contains('hidden'));
  }

  showDebuffInfo(cellId) {
    const meta = DEBUFF_INFO_DATA[cellId];
    if (!meta) return;
    const cell = $(cellId), p = this.currentPlayer;
    let liveTxt = '';
    if (p) {
      const inv = p.inventory, hasBio = Boolean(inv?.hasSensor('bio')), hasThermo = Boolean(inv?.hasSensor('temp')), hasScales = Boolean(inv?.hasSensor('scales'));
      if (cellId === 'coverload') {
        const ov = inv.getOverloadInfo();
        const zLbl = ov.zone === 'red' ? 'красная (>150%)' : ov.zone === 'yellow' ? 'жёлтая (125–150%)' : 'белая (100–125%)';
        liveTxt = `Сейчас: +${hasScales ? ov.overKg.toFixed(2) + ' кг' : formatApproxWeight(ov.overKg)} • ${Math.round(ov.loadPct)}% • зона: ${zLbl}`;
      } else if (cellId === 'cwet') liveTxt = `Сейчас: ${fmtTempDebuffPct(p.wetness || 0, hasThermo, hasBio)}`;
      else if (cellId === 'cfr') liveTxt = `Сейчас: ${fmtTempDebuffPct(p.freezing || 0, hasThermo, hasBio)} / 100%`;
      else if (cellId === 'coh') liveTxt = `Сейчас: ${fmtTempDebuffPct(p.overheating || 0, hasThermo, hasBio)} / 100%`;
      else if (cellId === 'cbr') liveTxt = 'Сейчас: активен (-20% HP/сек)';
      else if (cellId === 'csuf') liveTxt = `Сейчас: ${fmtTempDebuffPct(p.suffocation || 0, hasThermo, hasBio)} / 100%`;
      else if (cellId === 'ccryo') liveTxt = `Сейчас: ${fmtTempDebuffPct(p.cryoBurn || 0, hasThermo, hasBio)} / 100%`;
      else if (cellId === 'co2') liveTxt = p.activeO2Pct === null ? 'Баллон отсутствует или пуст!' : `Запас O₂: ${p.activeO2Pct}%${p.o2HoseDamaged ? ' • ШЛАНГ ПОВРЕЖДЁН!' : ''}`;
      else if (cellId === 'cac') liveTxt = `Уровень: ${(p.acid || 0).toFixed(1)} • Щит: ${p.getTotalResistances().acid}`;
      else if (cellId === 'ctx') liveTxt = `Уровень: ${(p.toxicity || 0).toFixed(1)} • Щит: ${p.getTotalResistances().toxicity}`;
      else if (cellId === 'crd') liveTxt = `Доза: ${(p.radiation || 0).toFixed(2)} • Защита: ${p.getTotalResistances().radPct}%`;
      else if (cellId === 'cshock') {
        const h = p.respawnShockHours || 0;
        liveTxt = h >= 1 ? `Осталось: ${h.toFixed(1)} ч` : `Осталось: ${Math.max(1, Math.round(h * 60))} мин`;
      }
    }
    this.hideInspectTooltip();
    $('dinfo-title').textContent = meta.title;
    $('dinfo-live').textContent = liveTxt;
    $('dinfo-what').textContent = meta.what;
    $('dinfo-effect').textContent = meta.effect;
    $('dinfo-protect').textContent = meta.protect;
    $('dinfo-ico').innerHTML = cell?.querySelector('.c-ico')?.innerHTML || '';
    $('dinfo-ico').style.borderColor = meta.border;
    $('debuff-info-card').style.borderColor = meta.border;
    $('debuff-info-overlay')?.classList.remove('hidden');
  }

  closeDebuffInfo() {
    $('debuff-info-overlay')?.classList.add('hidden');
  }

  setAreaSelectActive(active) {
    const btn = $('btn-area-select');
    if (!btn) return;
    btn.style.background = active ? '#1e3a5f' : '';
    btn.style.boxShadow = active ? '0 0 12px rgba(56, 189, 248, 0.75)' : '';
  }

  addLog(text, type = '') {
    const log = $('event-log');
    if (!log) return;
    const div = document.createElement('div');
    div.className = `log-item ${type}`;
    div.textContent = text;
    log.prepend(div);
    while (log.children.length > 5) log.lastChild.remove();
    setTimeout(() => div.remove(), 8000);
  }

  showDeathModal(show, reason = '') {
    if (show) this.hideInspectTooltip();
    if ($('death-reason') && reason) $('death-reason').textContent = reason;
    $('modal-death').classList.toggle('hidden', !show);
  }

  hideInspectTooltip() { this._lastTipHtml = ''; $('inspect-tooltip')?.classList.add('hidden'); }

  renderWindArrow(wind, angleRad) {
    const wrap = $('env-wind-svg');
    if (!wrap) return;
    const lvl = wind?.level ?? 0;
    if (this.lastWindLevel !== lvl) {
      this.lastWindLevel = lvl;
      const clr = ['#64748b', '#7dd3fc', '#38bdf8', '#facc15', '#fb923c'][Math.min(4, Math.max(0, lvl))];
      if (lvl === 0) {
        wrap.innerHTML = `<svg viewBox="0 0 48 32"><circle cx="24" cy="16" r="6" fill="none" stroke="${clr}" stroke-width="2" stroke-dasharray="2.5 2.5"/><circle cx="24" cy="16" r="2.2" fill="${clr}"/></svg>`;
      } else {
        const barbs = Array.from({ length: lvl }, (_, i) => {
          const bx = 7 + i * 5.2;
          return `<path d="M${bx} 10 L${bx + 4.2} 16 L${bx} 22" fill="none" stroke="${clr}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>`;
        }).join('');
        wrap.innerHTML = `<svg viewBox="0 0 48 32"><line x1="6" y1="16" x2="39" y2="16" stroke="${clr}" stroke-width="2.4" stroke-linecap="round"/><polygon points="44,16 34,10 36.5,16 34,22" fill="${clr}"/>${barbs}</svg>`;
      }
    }
    if (wrap.firstElementChild) wrap.firstElementChild.style.transform = lvl === 0 ? 'none' : `rotate(${angleRad.toFixed(3)}rad)`;
  }

  updatePrecipitation(time, player, biomeSample, ambTemp) {
    const layer = $('env-precip-layer');
    if (!layer) return;
    const sky = time.getSkyInfo(), season = time.getSeason();
    let mode = 'none';
    if (biomeSample?.dustLevel > 0) mode = 'dust';
    else if (sky.rainLevel > 0) {
      if (biomeSample?.acidRain) mode = `acid_${sky.rainLevel}`;
      else if (ambTemp <= 0 || (season?.precipType === 'snow' && ambTemp <= 1.5)) mode = `snow_${sky.rainLevel}`;
      else mode = `rain_${sky.rainLevel}`;
    }
    if (mode === this.lastPrecipMode) return;
    this.lastPrecipMode = mode;
    layer.innerHTML = '';
    layer.classList.toggle('precip-dust-bg', mode === 'dust');
    if (mode === 'none') return;

    if (mode === 'dust') {
      for (let i = 0; i < 10; i++) {
        const p = document.createElement('div');
        p.className = 'precip-dust'; p.style.top = `${6 + ((i * 19) % 86)}%`;
        p.style.animationDuration = `${0.9 + (i % 4) * 0.25}s`; p.style.animationDelay = `-${(i * 0.17).toFixed(2)}s`;
        layer.appendChild(p);
      }
      return;
    }

    const [kind, lvlStr] = mode.split('_'), lvl = Number(lvlStr) || 1;
    const count = kind === 'snow' ? [0, 7, 13, 21][lvl] : [0, 5, 11, 20][lvl];
    const baseDur = kind === 'snow' ? (2.6 - lvl * 0.45) : (1.25 - lvl * 0.25);
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = kind === 'snow' ? 'precip-snow' : kind === 'acid' ? 'precip-acid' : `precip-drop ${lvl >= 3 ? 'heavy' : ''}`;
      p.style.left = `${(i * 37 + 11) % 108}%`;
      p.style.animationDuration = `${Math.max(0.35, baseDur + (i % 3) * 0.14).toFixed(2)}s`;
      p.style.animationDelay = `-${((i * 0.23) % 1.4).toFixed(2)}s`;
      layer.appendChild(p);
    }
  }

  updateHUD(player, time, lightLevel = 1.0, mountedVehicle = null) {
    this.currentPlayer = player;
    this.currentLightLevel = lightLevel;
    if (BLOCKING_MODALS.some(id => { const el = $(id); return el && !el.classList.contains('hidden'); })) {
      this.hideInspectTooltip();
    }

    const P = CONFIG.PLAYER, inv = player.inventory;
    const hasBio = inv.hasSensor('bio'), hasThermo = inv.hasSensor('temp'), hasWatch = inv.hasSensor('time');
    const hasWindSensor = inv.hasSensor('wind'), hasScales = inv.hasSensor('scales');
    const hasGeiger = inv.hasSensor('geiger'), hasToxSensor = inv.hasSensor('tox'), hasAcidSensor = inv.hasSensor('acid');
    const res = player.getTotalResistances ? player.getTotalResistances() : inv.getResistances();

    if ($('env-dial-rotor')) $('env-dial-rotor').style.transform = `rotate(${(((time.hourOfDay - 12) / 24) * 360).toFixed(1)}deg)`;
    if ($('env-moon-rotor')) {
      const phase = time.getMoonPhase(), moonHour = (time.hourOfDay - phase * 24 + 24) % 24;
      $('env-moon-rotor').style.transform = `rotate(${(((moonHour - 12) / 24) * 360).toFixed(1)}deg)`;
      const moonDot = $('env-moon-dot');
      if (moonDot) {
        const lum = time.getMoonIllumination(), side = (phase < 0.5 ? -1 : 1) * Math.round((1 - lum) * 11);
        moonDot.style.opacity = (0.35 + lum * 0.65).toFixed(2);
        moonDot.style.boxShadow = `inset ${side}px 0 0 #1e293b, 0 0 ${Math.round(3 + lum * 6)}px rgba(226, 232, 240, ${(0.25 + lum * 0.5).toFixed(2)})`;
      }
    }

    /* HUD_EFF_WIND_V1 */
    const season = time.getSeason(), sky = time.getSkyInfo();
    const bSample = this.currentWorld?.getBiomeSampleAt ? this.currentWorld.getBiomeSampleAt(player.x, player.y, time.hourOfDay) : { biome: { name: 'Поляна' }, tempOffset: 0, isExtreme: false, minWindMs: 0 };
    const effW = time.getEffectiveWind ? time.getEffectiveWind(bSample.minWindMs || 0) : { info: time.getWindInfo(), speedMs: time.windSpeedMs };
    const wind = effW.info;
    const ambTemp = time.getAmbientTemp(bSample.tempOffset || 0, Boolean(bSample.isExtreme));
    this.updatePrecipitation(time, player, bSample, ambTemp);

    const skyText = (bSample.polarStorm || 0) >= 0.35 ? 'Полярная буря' : (bSample.southStorm || 0) >= 0.45 ? 'Магм. буря' : (sky.rainLevel > 0 && ambTemp <= 0 ? (sky.rainLevel >= 3 ? 'Метель' : 'Снег') : sky.label);
    const elevTag = bSample.elevName && bSample.level >= 0 ? ` (${bSample.elevName})` : '';
    $('env-day-season').textContent = `Д${time.day} • ${season.name} • ${bSample.biome?.name || 'Поляна'}${elevTag} • ${skyText}`;

    const clockEl = $('env-clock');
    if (hasWatch) { clockEl.textContent = time.getFormattedClock(); clockEl.classList.remove('hidden'); }
    else clockEl.classList.add('hidden');

    this.renderWindArrow(wind, time.windAngleRad);
    const windMsEl = $('env-wind-ms');
    if (hasWindSensor) { windMsEl.textContent = `${effW.speedMs.toFixed(1)} м/с`; windMsEl.classList.remove('hidden'); }
    else windMsEl.classList.add('hidden');

    $('env-dark-badge').classList.toggle('hidden', lightLevel >= CONFIG.DARKNESS_THRESHOLD);

    const fcEl = $('env-forecast-line');
    if (fcEl) {
      const hasEnvScanner = inv.hasSensor('env_scanner');
      fcEl.classList.toggle('hidden', !hasEnvScanner);
      if (hasEnvScanner && time.getWeatherForecast) {
        const fc = time.getWeatherForecast(Boolean(bSample.isExtreme));
        if (fc.stormActive) { fcEl.className = 'env-forecast storm-now'; fcEl.textContent = `⚠ БУРЯ! Осталось ~${fc.stormHoursRemaining} ч`; }
        else if (fc.stormWarning) { fcEl.className = 'env-forecast storm-soon'; fcEl.textContent = `⚠ БУРЯ через ~${fc.hoursUntilStorm} ч!`; }
        else { fcEl.className = 'env-forecast'; fcEl.textContent = `Прогноз (~${fc.hoursToNextStep} ч): ${fc.nextSkyLabel}, ${fc.nextWindLabel}`; }
      }
    }

    const hideBanner = $('tent-hide-banner');
    if (hideBanner) {
      /* VEHICLE_BANNER_TELEMETRY_V1 */
      if (mountedVehicle) {
        hideBanner.classList.remove('hidden');
        const w = Math.round(mountedVehicle.wearPct || 0);
        if (mountedVehicle.kind === 'drone') {
          const alt = (mountedVehicle.altitudeM || 0).toFixed(1);
          const drain = (mountedVehicle.currentEuDrain || 0).toFixed(1);
          const spd = Math.round(Math.hypot(mountedVehicle.vx || 0, mountedVehicle.vy || 0) * 3.6);
          hideBanner.textContent = `В полёте на «${mountedVehicle.name}» — WASD полёт, E — посадка • ${spd} км/ч • Выс.: ${alt} м • -${drain} EU/с • Заряд: ${Math.round(mountedVehicle.energyEu || 0)} EU • Износ: ${w}%`;
        } else {
          const spd = Math.round(Math.abs(mountedVehicle.speedMps || 0) * 3.6);
          const gear = (mountedVehicle.speedMps || 0) < -0.15 ? ' (R)' : '';
          hideBanner.textContent = `За рулём «${mountedVehicle.name}» — W/S газ/тормоз, A/D поворот, E — выйти • ${spd} км/ч${gear} • Топливо: ${(mountedVehicle.fuelKg || 0).toFixed(1)} кг • Износ: ${w}%`;
        }
      } else {
        hideBanner.classList.toggle('hidden', !player.isHidingInTent);
        if (player.isHidingInTent) {
          const sName = STRUCTURE_DEFS[player.hidingShelterKind]?.name || 'укрытии';
          const noCraft = STRUCTURE_DEFS[player.hidingShelterKind]?.allowsCraftInside === false;
          hideBanner.textContent = `Вы в «${sName}»${noCraft ? ' (крафт недоступен)' : ''} — нажмите WASD, чтобы выйти`;
        }
      }
    }

    const bars = [
      ['hp', Math.round(player.hp), P.MAX_HP / 100, 100, 50, '%', player.rates.hp],
      ['kc', Math.round(player.hunger), P.MAX_HUNGER / 100, 60, 30, ' ккал', player.rates.kc],
      ['wt', Math.round(player.thirst), P.MAX_THIRST / 100, 60, 30, ' мл', player.rates.wt],
      ['en', Math.round((player.wakefulness / P.MAX_WAKE) * 100), 1, 60, 30, '%', player.rates.en],
    ];
    for (const [k, v, dv, ys, rs, u, rate] of bars) {
      const rawPct = Math.max(0, Math.min(100, v / dv)), c = cl(rawPct, ys, rs);
      $('v' + k).textContent = hasBio ? (v + u) : '';
      $('b' + k).style.width = `${hasBio ? rawPct : quant15(rawPct)}%`;
      $('b' + k).style.background = c; $('i' + k).style.color = c; $('a' + k).textContent = vArr(rate);
    }

    const renderArr = (el, r) => {
      if (!el) return;
      if (!r) { el.innerHTML = ''; return; }
      if (r < 0) { el.innerHTML = '<span>▼</span>'.repeat(-r); el.style.color = ['', '#bbf7d0', '#4ade80', '#16a34a'][-r]; }
      else { el.innerHTML = '<span>▲</span>'.repeat(r); el.style.color = ['', '#facc15', '#fb923c', '#ef4444'][r]; }
    };

    // Дебафф «Перегруз N кг» (белая / жёлтая / красная зона)
    const ov = inv.getOverloadInfo();
    const ovCell = $('coverload');
    if (ovCell) {
      if (ov.zone === 'normal') {
        ovCell.style.display = 'none';
      } else {
        ovCell.style.display = 'flex';
        const overShort = fmtOverloadMass(ov.overKg, hasScales);
        const overFull = hasScales ? `${ov.overKg.toFixed(2)} кг` : formatApproxWeight(ov.overKg);
        const effortPct = Math.round(ov.effortMult * 100);
        const zoneStyles = {
          white:  { border: '#e2e8f0', bg: '#1c2529', color: '#ffffff', arr: '▲',   desc: `Перегруз ${overFull} (${Math.round(ov.loadPct)}%) — белая зона (100–125%): ходьба без штрафа, бег замедлен, расход калорий/бодрости ${effortPct}%.` },
          yellow: { border: '#facc15', bg: '#2f2814', color: '#fde047', arr: '▲▲',  desc: `Перегруз ${overFull} (${Math.round(ov.loadPct)}%) — жёлтая зона (125–150%): бег запрещён, ходьба замедлена, расход калорий/бодрости ${effortPct}%.` },
          red:    { border: '#ef4444', bg: '#3b1214', color: '#fca5a5', arr: '▲▲▲', desc: `Перегруз ${overFull} (${Math.round(ov.loadPct)}%) — красная зона (>150%): вы не можете двигаться! Сбросьте вещи или рюкзак (G).` },
        };
        const st = zoneStyles[ov.zone] || zoneStyles.white;
        ovCell.style.borderColor = st.border;
        ovCell.style.background = st.bg;
        ovCell.title = st.desc;
        if ($('ioverload')) $('ioverload').style.color = st.color;
        if ($('voverload')) { $('voverload').textContent = `+${overShort}`; $('voverload').style.color = st.color; }
        if ($('aoverload')) { $('aoverload').innerHTML = st.arr.split('').map(c => `<span>${c}</span>`).join(''); $('aoverload').style.color = st.color; }
      }
    }

    // Дебафф «Шок возрождения» (12 ч: -15% скорость добычи/крафта и -15% макс. вес)
    const shockCell = $('cshock');
    if (shockCell) {
      const shHrs = player.respawnShockHours || 0;
      if (shHrs <= 0.01) {
        shockCell.style.display = 'none';
      } else {
        shockCell.style.display = 'flex';
        const lbl = shHrs >= 1 ? `${shHrs.toFixed(1)}ч` : `${Math.max(1, Math.round(shHrs * 60))}м`;
        if ($('vshock')) $('vshock').textContent = lbl;
        shockCell.title = `Шок возрождения (осталось ${lbl}): -15% к скорости добычи/крафта и -15% к макс. переносимому весу.`;
        renderArr($('ashock'), -1);
      }
    }

    const pctDebuffs = [
      ['cwet', 'vwet', 'awet', player.wetness, 0.5, '#7dd3fc', player.rates.wet],
      ['cfr',  'vfr',  'afr',  player.freezing, 0.05, dCl(player.freezing, 15), player.rates.fr],
      ['coh',  'voh',  'aoh',  player.overheating, 0.05, dCl(player.overheating, 15), player.rates.oh],
      ['csuf', 'vsuf', 'asuf', player.suffocation, 0.2, dCl(player.suffocation, 20), player.rates.suf],
      ['ccryo','vcryo','acryo',player.cryoBurn, 0.2, dCl(player.cryoBurn, 10), player.rates.cryo],
    ];
    for (const [cid, vid, aid, val, thr, clr, rate] of pctDebuffs) {
      if (!$(cid)) continue;
      $(cid).style.display = val <= thr ? 'none' : 'flex';
      if (val > thr) { $(vid).textContent = fmtTempDebuffPct(val, hasThermo, hasBio); $(vid).style.color = clr; renderArr($(aid), rate); }
    }
    $('cbr').style.display = player.burningTimer > 0 ? 'flex' : 'none';
    const o2Cell = $('co2');
    if (o2Cell) {
      const showO2 = Boolean(player.inAnoxicZone || player.o2HoseDamaged || player.activeO2Pct !== null);
      o2Cell.style.display = showO2 ? 'flex' : 'none';
      if (showO2) {
        const pct = player.activeO2Pct;
        const danger = Boolean(player.o2HoseDamaged || (player.inAnoxicZone && (pct === null || pct <= 15)));
        o2Cell.classList.toggle('cell-burn', danger);
        o2Cell.style.borderColor = danger ? '#ef4444' : '#38bdf8';
        $('vo2').style.color = danger ? '#fca5a5' : '#bae6fd';
        $('vo2').textContent = pct === null ? 'НЕТ O₂' : `${pct}%${player.o2HoseDamaged ? '!' : ''}`;
        o2Cell.title = player.o2HoseDamaged
          ? 'УТЕЧКА КИСЛОРОДА! Повреждён шланг баллона — срочно почините в инвентаре!'
          : (pct === null ? 'Непригодная для дыхания атмосфера! Нужен Баллон с кислородом.' : `Запас кислорода: ${pct}%${player.inAnoxicZone ? ' (активно расходуется)' : ''}`);
      }
    }

    const debuffs = [
      ['ac', player.acid, res.acid, 1, player.rates.ac, String(res.acid), hasBio || hasAcidSensor, player.acid > 0.01],
      ['tx', player.toxicity, res.toxicity, 1, player.rates.tx, String(res.toxicity), hasBio || hasToxSensor, player.toxicity > 0.01],
      ['rd', player.radiation, res.radPct, 2, player.rates.rd, `${res.radPct}%`, hasGeiger, hasGeiger && (player.radiation > 0.01 || (player.ambientRadLevel || 0) > 0.1)],
    ];
    for (const [k, v, s, dec, r, shdText, showNums, visible] of debuffs) {
      $('c' + k).style.display = visible ? 'flex' : 'none';
      $('shd-' + k).style.visibility = showNums ? 'visible' : 'hidden';
      $('s' + k).textContent = shdText; $('v' + k).textContent = showNums ? v.toFixed(dec) : '';
      $('v' + k).style.color = dCl(v, s); renderArr($('a' + k), r);
    }

    const { min: cMin, max: cMax } = player.getEffectiveComfortRange(), t = player.bodyTemp;
    const rawPin = Math.max(1.5, Math.min(98.5, tPos(t, cMin, cMax))), step15 = 100 / CONFIG.HUD_QUANT_STEPS;
    $('tlim-min').textContent = `${Math.round(cMin)}°`; $('tlim-max').textContent = `${Math.round(cMax)}°`;
    $('tlim-min').style.visibility = hasThermo ? 'visible' : 'hidden'; $('tlim-max').style.visibility = hasThermo ? 'visible' : 'hidden';
    $('vtm').textContent = hasThermo ? `${player.sensorTempReading.toFixed(1)}°` : '';
    $('pin').style.left = `${hasThermo ? rawPin : Math.max(4, Math.min(96, Math.round(rawPin / step15) * step15))}%`;
    $('atm').textContent = vArr(player.rates.tm);
    const ti = $('itm');
    if (t < cMin) { ti.innerHTML = T_ICO.c; ti.style.color = '#7dd3fc'; } else if (t > cMax) { ti.innerHTML = T_ICO.h; ti.style.color = '#f87171'; } else { ti.innerHTML = T_ICO.n; ti.style.color = '#fff'; }

    if (time.activeTask) {
      $('task-overlay').classList.remove('hidden');
      $('task-title').textContent = time.activeTask.title;
      const pct = Math.min(1, time.activeTask.elapsedGameSec / Math.max(1, time.activeTask.totalGameSec));
      if ($('task-ring-fill')) $('task-ring-fill').style.strokeDashoffset = (RING_CIRC * (1 - pct)).toFixed(2);
      const remMin = Math.max(0, Math.ceil((time.activeTask.totalGameSec - time.activeTask.elapsedGameSec) / 60));
      if ($('task-ring-text')) $('task-ring-text').textContent = remMin >= 1440 ? `${(remMin / 1440).toFixed(1)} сут` : remMin >= 60 ? `${Math.floor(remMin / 60)}ч ${remMin % 60}м` : `${remMin} мин`;
      $('task-cancel-btn').style.display = player.isForcedSleeping ? 'none' : 'inline-block';
    } else $('task-overlay').classList.add('hidden');

    if ($('hotbar-weight-track') && $('hotbar-weight-lbl')) {
      const wb = inv.getWeightBreakdown ? inv.getWeightBreakdown() : null;
      const maxStr = fmtCarryLimit(ov.maxKg);
      if (wb) {
        const denom = Math.max(0.1, ov.totalKg > ov.maxKg ? ov.totalKg : ov.maxKg);
        const segDefs = [['res','#38bdf8'],['items','#fb923c'],['equip','#facc15'],['food','#4ade80'],['seeds','#c084fc'],['worn','#2dd4bf']];
        $('hotbar-weight-track').innerHTML = segDefs
          .filter(([k]) => wb[k] > 0.0005)
          .map(([k, clr]) => `<span class="wbar-seg" style="width:${((wb[k] / denom) * 100).toFixed(2)}%;background:${clr}"></span>`)
          .join('');
      }
      $('hotbar-weight-lbl').style.color = ov.zone === 'red' ? '#fca5a5' : ov.zone === 'yellow' ? '#fde047' : '#e2e8f0';
      $('hotbar-weight-lbl').textContent = hasScales ? `${ov.totalKg.toFixed(3)} / ${maxStr} кг` : `${formatApproxWeight(ov.totalKg)} / ${maxStr} кг`;
    }

    $('btn-drop-sack').classList.toggle('hidden', !inv.getBackpackDef());
    this.renderHotbar(player);
  }

  renderHotbar(player, force = false) {
    const inv = player.inventory, beltCount = inv.getBeltSlotCount(), hasScales = inv.hasSensor('scales');
    const parts = [player.activeHotbarIndex, beltCount, hasScales ? 1 : 0];
    for (let i = 1; i <= beltCount; i++) {
      const b = inv.slots[`belt-${i}`];
      parts.push(`${b?.id}:${b?.amount}:${b?.durability}:${b?.chargeEu}:${b?.waterLiters}:${b?.waterType}:${b?.dishKcal}:${b?.dishMl}:${b?.dishName}`);
    }
    const sig = parts.join('|');
    if (!force && sig === this.lastHotbarSig) return;
    this.lastHotbarSig = sig;

    const box = $('hotbar');
    box.innerHTML = '';
    for (let i = 0; i < beltCount; i++) {
      const item = inv.slots[`belt-${i + 1}`], db = item ? CATALOG[item.id] : null;
      const div = document.createElement('div');
      div.className = `hotbar-slot ${player.activeHotbarIndex === i ? 'active' : ''}`;
      div.title = db ? (db.isDish ? `${item.dishName || db.name} (+${item.dishKcal ?? db.defaultKcal ?? 1200} ккал, +${item.dishMl ?? db.defaultMl ?? 300} мл)` : db.name) : `Пояс ${i + 1} (пусто — кулак)`;
      div.innerHTML = `<span class="hotbar-key">${i + 1}</span>${db ? getIcon(db.iconKey) : ''}`;
      if (item?.maxDurability) {
        div.innerHTML += `<div class="hotbar-dur"><div class="hotbar-dur-fill" style="width:${Math.round((item.durability / item.maxDurability) * 100)}%"></div></div>`;
      } else if (item && db?.usesCharge) {
        const pct = Math.round(((item.chargeEu ?? db.maxChargeEu) / db.maxChargeEu) * 100);
        div.innerHTML += `<div class="hotbar-dur"><div class="hotbar-dur-fill" style="width:${pct}%;background:${pct <= 15 ? '#ef4444' : '#38bdf8'}"></div></div>`;
      } else if (item && db) {
        if (db.isLiquidContainer) {
          const l = item.waterLiters || 0;
          div.innerHTML += `<span class="hotbar-badge" style="color:${l <= 0.01 ? '#94a3b8' : item.waterType === 'clean' ? '#7dd3fc' : '#d9f99d'}">${l > 0.01 ? l.toFixed(1) + 'л' : 'пуст'}</span>`;
        } else {
          const m = fmtBadgeMass(inv.getItemWeight(item), hasScales);
          div.innerHTML += `<span class="hotbar-badge">${isDiscreteUnit(db.unit) && inv.isStackable(db.id) ? `(${item.amount}) ${m}` : m}</span>`;
        }
      }
      div.onclick = () => this.h.onSelectHotbar(i);
      box.appendChild(div);
    }
  }

  showInspectTooltip(clientX, clientY, target) {
    const tip = $('inspect-tooltip');
    if (!tip) return;
    if (!target) { this._lastTipHtml = ''; tip.classList.add('hidden'); return; }

    const inv = this.currentPlayer?.inventory;
    const hasElec = Boolean(inv?.hasSensor('elec_scanner')), hasBino = Boolean(inv?.hasSensor('optics')), hasGeiger = Boolean(inv?.hasSensor('geiger'));
    const lightVal = Math.max(0, Math.min(1, target.localLight !== undefined ? target.localLight : (this.currentLightLevel ?? 1.0)));
    const darkErrMult = hasElec ? 1.0 : Number((1 + (1 - lightVal) * 1.5).toFixed(2));
    const baseErr = hasBino ? 0.10 : 0.30;
    const errPct = hasElec ? 0 : Math.min(0.85, Number((baseErr * darkErrMult).toFixed(3)));
    const errPctInt = Math.round(errPct * 100);
    const darkNote = (!hasElec && darkErrMult >= 1.15) ? `, темнота ×${darkErrMult.toFixed(1)}` : '';
    const approxLabel = hasBino ? `Бинокль (погрешность ±${errPctInt}%${darkNote})` : `На глаз (погрешность ±${errPctInt}%${darkNote})`;
    const fmtHp = (cur, max) => hasElec ? `<b>${cur.toFixed(1)} / ${max}</b>` : `около ${Math.max(1, Math.floor(cur * (1 - errPct)))}–${Math.ceil(cur * (1 + errPct))}`;
    const waterNames = { clean: 'чистая', dirty: 'грязная', salty: 'солёная', toxic: 'токсичная', acid: 'кислотная', radioactive: 'радиоактивная', lava: 'лава', none: 'пусто' };
    const bar = (label, cur, max, clr, rightTxt = '') => {
      const pct = Math.max(0, Math.min(100, (cur / Math.max(0.001, max)) * 100));
      return `<div class="tip-bar-wrap"><div class="tip-bar-lbl"><span>${label}</span><span>${rightTxt || `${pct.toFixed(0)}%`}</span></div><div class="tip-bar"><div class="tip-bar-fill" style="width:${pct.toFixed(1)}%;background:${clr}"></div></div></div>`;
    };
    const mkHead = (icoKey, title, extraRight = '', live = false, inlineBadge = '') =>
      `<div class="tip-head">${icoKey ? `<span class="tip-ico">${getIcon(icoKey)}</span>` : ''}<span class="tip-title"><span>${title}</span>${inlineBadge}</span>${live ? '<span class="tip-live-tag" title="Обновляется в реальном времени">●</span>' : ''}${extraRight}</div>`;

    let tone = '', html = '';
    if (target.type === 'monster') {
      tone = 'tip-danger';
      const m = target.data, defInfo = target.defInfo || { hasDefense: false, tierLabel: 'нет защиты', badges: [] };
      const shieldBadge = defInfo.hasDefense && defInfo.badges.length
        ? `<span class="tip-shield-inline" title="${defInfo.badges[0].label}">${getIcon(defInfo.badges[0].iconKey)}</span>`
        : '';
      const badgesHtml = defInfo.badges.length ? `<div class="def-badge-row">${defInfo.badges.map(b => `<span class="def-badge-pill"><span class="def-pill-ico">${getIcon(b.iconKey)}</span><span>${b.label}</span></span>`).join('')}</div>` : '';
      const hpBar = bar('Здоровье', m.hp, m.maxHp, m.hp / Math.max(1, m.maxHp) < 0.3 ? '#ef4444' : '#f87171', hasElec ? `${m.hp.toFixed(1)} / ${m.maxHp}` : `около ${Math.round((m.hp / Math.max(1, m.maxHp)) * 100)}%`);
      const sm = m.sizeMult || 1.0, szTag = sm >= 1.80 ? ' • Размер: <b style="color:#f472b6">аномальный</b>' : sm >= 1.18 ? ' • Размер: <b>гигантский</b>' : sm >= 1.08 ? ' • Размер: <b>крупный</b>' : sm < 0.90 ? ' • Размер: мелкий' : '';
      const mutTag = m.isMutant ? ' • <b style="color:#facc15">Мутация (без эволюции)</b>' : '';
      const body = hasElec && target.resists
        ? `<span>Электронный сканер: Урон <b>${m.damage}</b> • Скорость <b>${m.speedKmh}</b> км/ч${szTag}${mutTag}</span><span>Физическая защита: <b>${target.resists.physical}</b> • Огонь: <b>${target.resists.fire}</b> • Крио: <b>${target.resists.cold}</b></span><span>Кислота: <b>${target.resists.acid}</b> • Токсины: <b>${target.resists.toxic}</b></span>`
        : `<span>${approxLabel}: Здоровье ${fmtHp(m.hp, m.maxHp)}${szTag}${mutTag}</span><span>Защита: <b>${defInfo.tierLabel}</b></span>`;
      html = `${mkHead(m.icon || m.typeKey, m.name, '', true, shieldBadge)}${hpBar}<div class="tip-body">${body}</div>${badgesHtml}`;
    } else if (target.type === 'animal') {
      tone = 'tip-animal';
      const a = target.data, bm = { skittish: 'пугливое', neutral: 'нейтральное', passive: 'мирное', territorial: 'территориальное', predator: 'хищник' };
      const sm = a.sizeMult || 1.0, szTag = sm >= 1.18 ? ' • Размер: <b>гигантский</b>' : sm >= 1.08 ? ' • Размер: <b>крупный</b>' : sm < 0.90 ? ' • Размер: мелкий' : '';
      const behTxt = a.isAggMutant ? '<b style="color:#f87171">агрессивный мутант</b>' : (bm[a.behavior] || 'обычное');
      html = `${mkHead(a.icon || a.typeKey, a.name, '', true)}${bar('Здоровье', a.hp, a.maxHp, '#fbbf24', hasElec ? `${a.hp.toFixed(1)} / ${a.maxHp}` : `около ${Math.round((a.hp / Math.max(1, a.maxHp)) * 100)}%`)}<div class="tip-body"><span>Поведение: ${behTxt}${szTag}</span><span>${hasElec ? `Скорость: <b>${a.speedKmh}</b> километров в час • Урон: <b>${a.damage}</b>` : `${approxLabel}: Здоровье ${fmtHp(a.hp, a.maxHp)}`}</span><span>Левый клик — осмотр / атака вблизи</span></div>`;
    } else if (target.type === 'hive') {
      tone = 'tip-danger';
      const h = target.data;
      html = `${mkHead('mk_hazard', h.name, '', true)}${bar('Здоровье', h.hp, h.maxHp, '#c084fc', `${Math.round(h.hp)} / ${h.maxHp}`)}${bar(CATALOG[h.bioItemId]?.name || 'Биоматериал', h.bioStock, h.maxBioStock, '#38bdf8', `${h.bioStock.toFixed(1)} / ${h.maxBioStock}`)}<div class="tip-body"><span>Физическая защита: 0</span><span>Экстрактор биоматериала ставится не дальше 4.5 метров</span></div>`;
    } else if (target.type === 'corpse') {
      tone = 'tip-node';
      html = `${mkHead(target.data.icon || 'slime', `Труп: ${target.data.monsterName}`)}<div class="tip-body"><span>Левый клик — выкачать Слизь (около <b>${target.data.slimeKg.toFixed(2)} килограмма</b>). Нужен скребок или нож и капсула для жидкостей.</span></div>`;
    } else if (target.type === 'socket') {
      tone = 'tip-power';
      const s = target.data;
      html = `${mkHead('dome_socket', s.label, '', true)}<div class="tip-body"><span>${target.dismantleMode ? '<b class="req-miss">Левый клик — снять розетку</b>' : `Проходная розетка • ${s.powered ? '<b class="req-ok">Энергия есть</b>' : 'Нет энергии'} • Подключено кабелей: ${s.cableCount}`}</span></div>`;
    } else if (target.type === 'dome_door') {
      const d = target.data;
      tone = d.open && !d.airlockBuilt ? 'tip-danger' : 'tip-struct';
      html = `${mkHead('s_dome', `Дверь ${d.idx + 1} (${d.domeName})`, '', true)}<div class="tip-body"><span>Состояние: <b>${d.open ? 'Открыта' : 'Закрыта'}</b> • Режим: <b>${d.auto ? 'Авто' : 'Ручной'}</b></span><span>${d.airlockBuilt ? '<b class="req-ok">Шлюз «Сенцы» установлен</b>' : 'Нет шлюза — при открытии климат уходит наружу'}</span><span>Левый клик — настроить / Сенцы</span></div>`;
    } else if (target.type === 'dome_module') {
      const m = target.data;
      tone = m.kind === 'air_conditioner' ? 'tip-power' : 'tip-struct';
      let mBars = '', mLines = [];
      if (target.dismantleMode) mLines.push('<b class="req-miss">Левый клик — снять модуль (~80% возврат)</b>');
      else if (m.kind === 'air_conditioner') {
        mBars += bar('Хладагент', m.coolantKg || 0, 10, '#38bdf8', `${(m.coolantKg || 0).toFixed(2)} / 10 кг`);
        mLines.push(`Цель: <b>${m.targetTemp ?? 21}°C</b> • Режим: <b>${m.mode === 'cool' ? 'охлаждение' : m.mode === 'heat' ? 'обогрев' : 'авто'}</b>`);
        mLines.push(m.activeNow ? `<b class="req-ok">Активен (${m.demandEu || 0} EU/с)</b>` : (m.enabled === false ? 'Выключен' : 'Ожидание'));
      } else {
        const maxF = m.kind === 'heat_generator' ? 25 : 15;
        mBars += bar('Топливо', m.fuelKg || 0, maxF, m.lit ? '#f97316' : '#64748b', `${(m.fuelKg || 0).toFixed(2)} / ${maxF} кг`);
        mLines.push(`Цель обогрева: <b>${m.targetTemp ?? 21}°C</b> • Расход: <b>0 EU/с</b>`);
        mLines.push(m.lit ? '<b style="color:#fb923c">Работает</b>' : 'Потушен');
      }
      html = `${mkHead(`s_${m.kind}`, m.label || m.kind, '', true)}${mBars}<div class="tip-body">${mLines.map(l => `<span>${l}</span>`).join('')}</div>`;
    } else if (target.type === 'cable') {
      tone = 'tip-power';
      const c = target.data;
      html = `${mkHead('cable', c.built ? `Медный кабель (${c.lengthM} метров)` : 'Проекция кабеля', '', true)}${c.built ? '' : bar('Проложено', c.deliveredM, c.lengthM, '#38bdf8', `${c.deliveredM} / ${c.lengthM} метров`)}<div class="tip-body"><span>${target.dismantleMode ? '<b class="req-miss">Левый клик — снять (возврат около 80%)</b>' : (c.built ? (c.powered ? '<b class="req-ok">Под напряжением</b>' : 'Без напряжения') : 'Левый клик — проложить')}</span></div>`;
    } else if (target.type === 'logistics') {
      tone = 'tip-power';
      const l = target.data, nm = l.kind === 'conveyor' ? 'Конвейер' : 'Труба';
      const fltTxt = l.kind === 'conveyor' ? `<span>Фильтр: <b>${l.filterItemId ? (CATALOG[l.filterItemId]?.name || l.filterItemId) : 'не задан (клик — настроить)'}</b></span>` : '';
      html = `${mkHead(l.kind === 'conveyor' ? 's_conveyor' : 's_pipe', `${nm} (${l.lengthM} метров)`, '', true)}${l.built ? '' : bar('Железные слитки', l.deliveredIronKg, l.needIronKg, '#38bdf8', `${l.deliveredIronKg.toFixed(1)} / ${l.needIronKg} кг`)}<div class="tip-body">${l.built && !target.dismantleMode ? fltTxt : ''}<span>${target.dismantleMode ? '<b class="req-miss">Левый клик — разобрать</b>' : (l.built ? `Внутри порций: <b>${l.packets.length}</b>${l.jammed ? ' • <b style="color:#f59e0b">ПРОБКА</b>' : ''}` : 'Левый клик — построить')}</span></div>`;
    } else if (target.type === 'tunnel') {
      tone = 'tip-struct';
      const t = target.data;
      html = `${mkHead('s_dome_tunnel', 'Герметичный тоннель')}<div class="tip-body"><span>${target.dismantleMode ? '<b class="req-miss">Левый клик — разобрать</b>' : (t.built ? `Климат: <b>+${t.targetTemp}°C</b> • Левый клик — настроить` : `Проекция (${t.lengthM} метров) • Левый клик — построить`)}</span></div>`;
    } else if (target.type === 'node') {
      tone = 'tip-node';
      const n = target.data;
      let bars = '', hint = 'Левый клик — подобрать';
      if (n.kind === 'pond') {
        if (n.waterQuality === 'lava') { tone = 'tip-danger'; hint = 'У берега: <b>+800°C</b> • Внутри лавы: <b>+1100…+1200°C</b>'; }
        else {
          const cm = n.iceThicknessCm || 0;
          if (cm >= 1) bars += bar('Толщина льда', cm, 35, '#7dd3fc', `${cm.toFixed(1)} сантиметров`);
          hint = cm > (CONFIG.WATER?.ICE_THIN_MAX_CM ?? 10) ? 'Толстый лёд — можно ходить! Лунка пробивается железным инструментом' : cm >= 1 ? 'Тонкий лёд — ходить нельзя!' : 'Открытая вода — левый клик рядом (не дальше 2.4 метров)';
        }
      } else if (n.kind === 'magma_rift') { tone = 'tip-danger'; hint = 'Маленький разлом — жар до <b>+320°C</b> вплотную'; }
      else if (n.kind === 'tox_plant') { tone = 'tip-danger'; hint = `Экзотическое растение: выделяет токсичные споры (радиус 16 м, сила +${n.emitterPower || 1.3}). Левый клик — собрать/очистить зону!`; }
      else if (n.kind === 'acid_plant') { tone = 'tip-danger'; hint = `Экзотическое растение: выделяет кислотные испарения (радиус 16 м, сила +${n.emitterPower || 1.3}). Левый клик — собрать/очистить зону!`; }
      else if (n.kind === 'oil_pool') hint = 'Нефтяная лужа — добывается Нефтенасосом (Тир 4)';
      else if (n.kind === 'cactus') hint = 'Левый клик — мякоть кактуса и 2–4 семени';
      else if (n.kind === 'grass') hint = 'Левый клик — собрать листья (5 мин)';
      else if (n.kind === 'bush' && n.isPlanted && n.stage === 'sprout') {
        bars += bar('Рост', n.growthHours, n.growTargetHours, n.fertilized ? '#4ade80' : '#38bdf8', `${Math.round((n.growthHours / Math.max(0.1, n.growTargetHours)) * 100)}%`);
        hint = `${n.lastGrowthStatus || ''}${n.fertilized ? ' • Удобрено (ускорение ×1.6)' : ''} • Правый клик — выкопать`;
      } else if (n.kind === 'bush') {
        if (n.isPlanted && n.harvested && !n.isCrop && n.fruitTargetHours) bars += bar('Созревание плодов', n.fruitTimerHours, n.fruitTargetHours, '#facc15');
        hint = n.harvested ? 'Правый клик — срубить' : 'Левый клик — собрать • Правый клик — срубить';
      } else if (n.isTimedGather) {
        bars += bar('Запас ресурсов', n.remainingKg, n.maxStockKg || 1, '#94a3b8', hasElec ? `${n.remainingKg.toFixed(1)} / ${n.maxStockKg.toFixed(1)} кг` : `около ${Math.round((n.remainingKg / Math.max(0.1, n.maxStockKg)) * 100)}%`);
        hint = hasElec && n.yields ? Object.entries(n.yields).filter(([, v]) => v > 0.01).map(([k, v]) => `${CATALOG[k]?.name || k}: <b>${v.toFixed(1)} кг</b>`).join(', ') : `${approxLabel} • Левый клик — добыть`;
      }
      const radTag = (hasGeiger || hasElec) && (n.radLevel || 0) > 0 ? `<span style="color:#facc15">☢ Радиационный фон: <b>${n.radLevel}</b></span>` : '';
      html = `${mkHead(n.iconKey || n.kind, n.name, '', Boolean(n.isPlanted || n.isTimedGather))}${bars}<div class="tip-body"><span>${hint}</span>${radTag}</div>`;
    } else if (target.type === 'loot') {
      tone = 'tip-loot';
      const d = target.data;
      const preview = (d.entries || []).slice(0, 3).map(e => `${CATALOG[e.id]?.name || e.id}: ${e.amount}`).join(', ');
      html = `${mkHead(d.kind === 'death' ? 'skull' : d.kind === 'sack' ? 'basic_sack' : 'crate', d.kind === 'death' ? 'Ваши вещи (место смерти)' : d.kind === 'sack' ? 'Сброшенный рюкзак' : 'Предметы на земле')}<div class="tip-body"><span>${preview || 'Левый клик рядом — забрать всё'}</span></div>`;
    } else if (target.type === 'structure') {
      const s = target.data, def = STRUCTURE_DEFS[s.kind], nm = def?.name || s.name;
      tone = def?.isPowerNode ? 'tip-power' : 'tip-struct';
      let bars = '', lines = [];
      let isLive = Boolean(s.built);
      if (target.dismantleMode) { tone = 'tip-danger'; lines.push('<b class="req-miss">Левый клик — разобрать (возврат около 80% сырья)</b>'); isLive = false; }
      else if (!s.built) {
        bars += bar('Постройка', s.progress || 0, 1, '#38bdf8', `${Math.round((s.progress || 0) * 100)}%`);
        lines.push('Левый клик — строить');
      } else {
        if (s.kind === 'battery') {
          const cap = CONFIG.ENERGY.BATTERY_CAPACITY_EU, cur = s.energyEu || 0;
          bars += bar('Заряд энергии', cur, cap, cur / cap < 0.2 ? '#ef4444' : '#4ade80', `${Math.round(cur)} / ${cap} единиц`);
          if (s.gridStats) lines.push(`Энергосеть: выработка <b>+${s.gridStats.gen}</b> / нагрузка <b>-${s.gridStats.demand}</b> в секунду`);
          if (s.chargingActive) lines.push('<b class="req-ok">Идёт зарядка устройства...</b>');
        } else if (s.kind === 'campfire' || s.kind === 'furnace') {
          const maxF = def?.fuelMaxKg || 20;
          bars += bar('Топливо', s.fuelKg || 0, maxF, s.lit ? '#f97316' : '#64748b', `${(s.fuelKg || 0).toFixed(2)} / ${maxF} кг`);
          lines.push(s.lit ? '<b style="color:#fb923c">Горит</b>' : 'Потушен');
          if (s.slots?.pot) lines.push(`Посуда: <b>${(s.slots.pot.waterLiters || 0).toFixed(1)} литров</b> (${waterNames[s.slots.pot.waterType] || 'пусто'})`);
        } else if (s.kind === 'solar_panel' || s.kind === 'super_solar') {
          const maxEu = s.kind === 'super_solar' ? 90 : CONFIG.ENERGY.SOLAR_PANEL_MAX_EU;
          bars += bar('Выработка энергии', s.currentOutputEu || 0, maxEu, '#facc15', `+${s.currentOutputEu || 0} / ${maxEu} в секунду`);
        } else if (s.kind === 'coal_generator') {
          bars += bar('Топливо', s.fuelKg || 0, def?.fuelMaxKg || 30, s.running ? '#4ade80' : '#f59e0b', `${(s.fuelKg || 0).toFixed(2)} / ${def?.fuelMaxKg || 30} кг`);
          lines.push(s.running ? `<b class="req-ok">Работает (+${CONFIG.ENERGY.COAL_GEN_OUTPUT_EU} энергии в секунду)</b>` : (s.stopReason || 'Остановлен'));
        } else if (s.kind === 'crystal_generator' || s.kind === 'magma_generator') {
          const h = s.kind === 'magma_generator' ? (s.magmaHoursLeft || 0) : (s.crystalHoursLeft || 0);
          bars += bar('Запас работы', h, 240, '#38bdf8', `${h.toFixed(1)} часов`);
          lines.push(s.running ? `<b class="req-ok">Работает (+${s.kind === 'magma_generator' ? 650 : 180} энергии в секунду)</b>` : 'Остановлен');
        } else if (s.kind === 'wooden_barrel' || s.kind === 'metal_cistern') {
          const maxL = s.kind === 'metal_cistern' ? 250 : 25;
          bars += bar(`Вода (${waterNames[s.waterType] || 'пусто'})`, s.waterLiters || 0, maxL, s.waterType === 'clean' ? '#38bdf8' : '#84cc16', `${(s.waterLiters || 0).toFixed(1)} / ${maxL} литров`);
          if (s.kind === 'wooden_barrel') {
            if (s.hasBarrelFilter) bars += bar('Фильтр бочки', s.barrelFilterLitersLeft || 0, 25, (s.barrelFilterLitersLeft || 0) > 0.05 ? '#38bdf8' : '#ef4444', `${(s.barrelFilterLitersLeft || 0).toFixed(1)} / 25 л`);
            lines.push(s.barrelOpen ? 'Крышка: <b>открыта</b> (собирает дождь)' : 'Крышка: закрыта');
          } else lines.push('Левый клик — открыть');
        } else if (s.kind === 'auto_drill' || s.kind === 'deep_drill' || s.kind === 'bio_extractor') {
          const maxH = s.kind === 'deep_drill' ? 300 : 100;
          bars += bar('Бункер', s.hopperKg || 0, maxH, s.working ? '#f59e0b' : '#64748b', `${(s.hopperKg || 0).toFixed(1)} / ${maxH} кг`);
          lines.push(s.working ? '<b class="req-ok">Добывает ресурсы...</b>' : (s.stopReason || 'Остановлен'));
        } else if (s.kind === 'quantum_beacon') {
          bars += bar('Заряд энергии', s.beaconChargeEu || 0, 50000, s.beaconReady ? '#4ade80' : '#38bdf8', `${Math.round(s.beaconChargeEu || 0)} / 50000 единиц`);
          lines.push(s.beaconReady ? '<b class="req-ok">ГОТОВ К ЗАПУСКУ!</b>' : 'Требуется 150 единиц энергии в секунду');
        } else if (s.kind === 'research_computer') {
          lines.push(`${s.powered ? '<b class="req-ok">Питание EU есть (5 EU/с)</b>' : '<b class="req-miss">Нет питания EU</b>'} • Левый клик — открыть дерево`);
          if (s.activeAutoResearchId) lines.push(`Автоисследование активно${s.autoPauseReason ? ` (${s.autoPauseReason})` : ''}`);
        } else if (s.kind === 'server_rack') {
          const m = s.computeMetrics;
          if (m) {
            bars += bar('Нагрев', m.heatW, Math.max(1, m.coolingCapW), m.overheated ? '#ef4444' : '#38bdf8', `${m.heatW} / ${m.coolingCapW} Ватт`);
            lines.push(`Скорость: <b>${m.effectiveHz} Бит/сек</b> (процессоров: ${m.count}/8) • ${s.powered ? '<b class="req-ok">EU ✓</b>' : '<b class="req-miss">Нет EU</b>'}`);
          } else lines.push(`Процессоров: ${s.cpuCount || 0}/8 • Левый клик — открыть ячейки`);
        } else if (s.kind === 'dome' || s.kind === 'composite_dome') {
          lines.push(`Внутри: <b>${(s.interiorTemp ?? s.targetTemp ?? 21).toFixed(1)}°C</b> (R=${s.radius.toFixed(1)} м) • ${s.powered ? '<b class="req-ok">EU есть</b>' : 'Нет EU'}`);
          if (s.airLeakActive) lines.push('<b class="req-miss">⚠ Утечка климата через открытую дверь!</b>');
          if (s.hasVentilation) bars += bar('Воздушный фильтр', s.filterIntegrity || 0, 100, '#38bdf8');
          if (s.hasRoofFunnel) bars += bar('Бак крыши', s.waterLiters || 0, 200, '#7dd3fc', `${(s.waterLiters || 0).toFixed(1)} / 200 литров`);
        } else if (s.kind === 'offshore_pump') {
          bars += bar(`Вода (${waterNames[s.sourceWaterType] || 'грязная'})`, s.waterLiters || 0, 50, '#38bdf8', `${(s.waterLiters || 0).toFixed(1)} / 50 литров`);
        } else if (s.kind === 'water_purifier') {
          bars += bar('Входная вода', s.inputWaterLiters || 0, 100, '#84cc16', `${(s.inputWaterLiters || 0).toFixed(1)} литров`);
          bars += bar('Чистая вода', s.waterLiters || 0, 100, '#38bdf8', `${(s.waterLiters || 0).toFixed(1)} / 100 литров`);
          bars += bar('Фильтр', s.filterIntegrity || 0, 100, '#94a3b8');
        } else if (s.kind === 'pumpjack') {
          bars += bar('Сырая нефть', s.oilLiters || 0, 100, '#818cf8', `${(s.oilLiters || 0).toFixed(1)} / 100 литров`);
        } else if (s.kind === 'oil_refinery') {
          bars += bar('Сырая нефть', s.oilLiters || 0, 100, '#818cf8', `${(s.oilLiters || 0).toFixed(1)} литров`);
          bars += bar('Топливо', s.fuelLiters || 0, 100, '#facc15', `${(s.fuelLiters || 0).toFixed(1)} кг`);
        } else if (s.kind === 'decon_station') {
          bars += bar('Чистая вода', s.waterLiters || 0, 50, '#38bdf8', `${(s.waterLiters || 0).toFixed(1)} / 50 литров`);
        } else if (s.kind === 'decon_room') {
          bars += bar('Чистая вода', s.waterLiters || 0, 80, '#38bdf8', `${(s.waterLiters || 0).toFixed(1)} / 80 литров`);
          lines.push(s.powered ? 'Мойка 10 мин (полное очищение)' : '<b class="req-miss">Нужно 25 EU/с</b>');
        } else if (s.kind === 'wind_turbine') {
          bars += bar('Выработка энергии', s.currentOutputEu || 0, CONFIG.ENERGY?.WIND_TURBINE_MAX_EU || 32, '#38bdf8', `+${s.currentOutputEu || 0} / ${CONFIG.ENERGY?.WIND_TURBINE_MAX_EU || 32} EU/с`);
        } else if (s.kind === 'nuclear_plant') {
          bars += bar('Урановая руда', s.uraniumOreKg || 0, 100, '#84cc16', `${(s.uraniumOreKg || 0).toFixed(1)} / 100 кг`);
          bars += bar('Активный уран', s.enrichedUraniumKg || 0, 30, '#bef264', `${(s.enrichedUraniumKg || 0).toFixed(2)} / 30 кг`);
          bars += bar('Вода турбины', s.waterLiters || 0, 150, '#38bdf8', `${(s.waterLiters || 0).toFixed(1)} / 150 л`);
          lines.push(s.running ? `<b class="req-ok">Работает (+${CONFIG.ENERGY?.NUCLEAR_OUTPUT_EU || 450} EU/с, ${Math.round(s.reactorTempC || 25)}°C)</b>` : (s.stopReason || 'Остановлена'));
        } else if (s.kind === 'oxygen_station') {
          bars += bar('Чистая вода', s.waterLiters || 0, 40, '#38bdf8', `${(s.waterLiters || 0).toFixed(1)} / 40 литров`);
          lines.push(s.powered ? '<b class="req-ok">Готова к заправке O₂ (18 EU/с)</b>' : '<b class="req-miss">Нужно 18 EU/с</b>');
        } else if (s.kind === 'cryo_pod') {
          bars += bar('Хладагент', s.coolantKg || 0, 15, '#7dd3fc', `${(s.coolantKg || 0).toFixed(2)} / 15 кг`);
          bars += bar('Экзот. биоматериал', s.bioExoticStock || 0, 12, '#e879f9', `${(s.bioExoticStock || 0).toFixed(2)} / 12 шт`);
          lines.push(s.cryoActive ? '<b class="req-ok">Игрок в криостазисе</b>' : (s.powered ? 'Готова к стазису (20 EU/с)' : '<b class="req-miss">Нет питания EU</b>'));
        } else if (s.kind === 'survival_pod') {
          bars += bar('Заряд энергии', s.podEnergyEu || 0, 3000, '#4ade80', `${Math.round(s.podEnergyEu || 0)} / 3000 единиц`);
          bars += bar('Хладагент', s.coolantKg || 0, 10, '#7dd3fc', `${(s.coolantKg || 0).toFixed(1)} / 10 кг`);
        /* HUD_VEH_LIMITS_V3 */
        } else if (s.kind === 'rover') {
          bars += bar('Топливо', s.fuelKg || 0, 100, '#facc15', `${(s.fuelKg || 0).toFixed(1)} / 100 л`);
          bars += bar('Износ', s.wearPct || 0, 100, '#f87171', `${Math.round(s.wearPct || 0)}%`);
        } else if (s.kind === 'drone') {
          const mods = s.droneModules || [];
          const maxE = 1500 + mods.filter(m => m === 'battery').length * 2000 + mods.filter(m => m === 'battery_hc').length * 6000;
          bars += bar('Заряд энергии', s.energyEu || 0, maxE, '#38bdf8', `${Math.round(s.energyEu || 0)} / ${maxE} EU`);
          bars += bar('Износ', s.wearPct || 0, 100, '#f87171', `${Math.round(s.wearPct || 0)}%`);
        } else if (s.kind === 'rocket_pad') {
          bars += bar('Топливо', s.fuelKg || 0, 1000, '#facc15', `${(s.fuelKg || 0).toFixed(1)} / 1000 л`);
          bars += bar('Износ', s.wearPct || 0, 100, '#f87171', `${Math.round(s.wearPct || 0)}%`);
        } else if (s.kind === 'landing_beacon') {
          const sn = { n: 'сверху (С)', s: 'снизу (Ю)', w: 'слева (З)', e: 'справа (В)' }[s.landingSide || 's'] || 'снизу (Ю)';
          lines.push(`Посадка ракеты: <b>${sn}</b>`);
        } else if (def?.bioStationType) {
          bars += bar('Рост', s.bioProgressPct || 0, 100, '#4ade80', `${Math.round(s.bioProgressPct || 0)}%`);
          if (s.bioReadyLoot) lines.push('<b class="req-ok">Готово к сбору!</b>');
        } else if (s.kind === 'research_capsule') {
          const cnt = Object.values(s.slots || {}).filter(Boolean).length;
          bars += bar('Занятые слоты', cnt, 25, '#38bdf8', `${cnt} / 25`);
        } else if (s.kind === 'ai_core') {
          lines.push(s.activeAutoResearchId ? `Искусственный интеллект работает${s.autoPauseReason ? ` (${s.autoPauseReason})` : ''}` : (s.powered ? 'Ожидает проект исследования' : 'Требуется 60 единиц энергии в секунду'));
        } else {
          lines.push(s.powered ? 'Питание есть • Левый клик — открыть' : 'Левый клик — открыть');
        }
      }
      html = `${mkHead(def?.iconKey || 'crate', nm, '', isLive)}${bars}<div class="tip-body">${lines.map(l => `<span>${l}</span>`).join('')}</div>`;
    }

    tip.className = tone;
    if (html !== this._lastTipHtml) {
      this._lastTipHtml = html;
      tip.innerHTML = html;
    }
    tip.classList.remove('hidden');

    const tw = tip.offsetWidth || 220, th = tip.offsetHeight || 80;
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 720;
    let lx = clientX + 16, ly = clientY + 16;
    if (lx + tw > vw - 10) lx = Math.max(8, clientX - tw - 14);
    if (ly + th > vh - 10) ly = Math.max(8, clientY - th - 14);
    tip.style.left = `${lx}px`;
    tip.style.top = `${ly}px`;
  }
}