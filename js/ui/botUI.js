import { REGISTRY } from '../registry.js';
import { TIME_KEYS, TIME_LABELS, DEBUFF_LABELS, fmtDurHours, itemLabel, buildCompareMarkdown } from '../systems/bot/botTelemetry.js';

const TIME_COLORS = {
  gather: '#4ade80',
  move: '#38bdf8',
  craft: '#fbbf24',
  build: '#f97316',
  research: '#a78bfa',
  sleep: '#64748b',
  combat: '#ef4444',
  idle: '#334155',
};

function fmtMap(map, fn = itemLabel) {
  const e = Object.entries(map || {});
  if (!e.length) return '<span class="subtext">нет</span>';
  return e.sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${fn(k)} ×${Number(v.toFixed(2))}`).join(', ');
}

function renderTimeBar(tb) {
  const segs = TIME_KEYS.map(k => {
    const pct = tb.items[k]?.pct || 0;
    if (pct <= 0) return '';
    return `<div style="width:${pct}%;background:${TIME_COLORS[k]}" title="${TIME_LABELS[k]}: ${pct}%"></div>`;
  }).join('');
  const leg = TIME_KEYS.filter(k => (tb.items[k]?.pct || 0) > 0)
    .map(k => `<span><i style="background:${TIME_COLORS[k]}"></i>${TIME_LABELS[k]} ${tb.items[k].pct}%</span>`).join('');
  return `<div class="bot-time-bar">${segs}</div><div class="bot-time-legend">${leg}</div>`;
}

export class BotUI {
  constructor(runner, handlers) {
    this.runner = runner;
    this.h = handlers;
    this.isOpen = false;
    this.tab = 'control';
    this.createDom();
  }

  createDom() {
    const hud = document.getElementById('hud');
    const root = document.getElementById('game-root');

    this.hudBtn = document.createElement('button');
    this.hudBtn.id = 'btn-open-bot';
    this.hudBtn.type = 'button';
    this.hudBtn.className = 'hud-bot-btn';
    this.hudBtn.title = 'Баланс-бот (F8): быстрое прохождение и логи баланса';
    this.hudBtn.textContent = '🤖 Бот (F8)';
    this.hudBtn.onclick = () => this.toggle();
    if (hud) hud.appendChild(this.hudBtn);

    this.turboBanner = document.createElement('div');
    this.turboBanner.id = 'bot-turbo-banner';
    this.turboBanner.className = 'hidden';
    this.turboBanner.innerHTML = `
      <div class="bot-turbo-card">
        <h3>🤖 Бот проходит игру (без графики)</h3>
        <div class="bot-turbo-meta" id="bt-meta">День 1 • 08:00 • 0/0</div>
        <div class="bot-turbo-stat" id="bt-stat">Запуск...</div>
        <div class="bot-turbo-meta" id="bt-spd" style="color:#a78bfa">Скорость: — ч/с</div>
        <div class="item-modal-actions"><button type="button" class="btn-cancel" id="bt-stop">⏹ Остановить и осмотреть мир</button></div>
      </div>`;
    root.appendChild(this.turboBanner);
    this.turboBanner.querySelector('#bt-stop').onclick = () => {
      this.runner.finishCheckpoint(this.h.getContext(), 'Остановлен пользователем — осмотр мира.', 'pause');
    };

    this.overlay = document.createElement('div');
    this.overlay.id = 'modal-bot';
    this.overlay.className = 'modal hidden';
    this.overlay.addEventListener('mousedown', e => { if (e.target === this.overlay) this.toggle(false); });
    this.overlay.innerHTML = `
      <div class="bot-window">
        <div class="struct-header" style="justify-content:space-between;padding:10px 14px;text-align:left">
          <strong style="color:#e9d5ff">🤖 Баланс-бот (F8) — Т0–Т6 • Профи / Новичок</strong>
          <button type="button" class="close-btn" id="btn-close-bot" style="position:static;transform:none">✕</button>
        </div>
        <div class="build-cat-tabs" id="bot-tabs">
          <button type="button" class="build-cat-tab active" data-btab="control">⚙ Управление</button>
          <button type="button" class="build-cat-tab" data-btab="steps">📝 Мини-логи</button>
          <button type="button" class="build-cat-tab" data-btab="tiers">📊 Тировые отчёты</button>
          <button type="button" class="build-cat-tab" data-btab="export">💾 Экспорт</button>
        </div>
        <div class="struct-body" id="bot-body" style="flex:1;min-height:0"></div>
      </div>`;
    root.appendChild(this.overlay);

    this.overlay.querySelector('#btn-close-bot').onclick = () => this.toggle(false);
    this.overlay.querySelectorAll('#bot-tabs [data-btab]').forEach(btn => {
      btn.onclick = () => {
        this.tab = btn.dataset.btab;
        this.render();
      };
    });
  }

  syncHudBadge() {
    if (!this.hudBtn) return;
    this.hudBtn.classList.toggle('running', Boolean(this.runner.running));
    this.hudBtn.textContent = this.runner.running ? '🤖 БОТ: ИДЁТ (F8)' : '🤖 Бот (F8)';
  }

  updateTurboBanner(sys, force = false) {
    if (!sys || !this.runner.isTurboActive()) {
      if (!this.turboBanner.classList.contains('hidden')) {
        this.turboBanner.classList.add('hidden');
        this.syncHudBadge();
      }
      return;
    }
    const now = performance.now();
    const wasHidden = this.turboBanner.classList.contains('hidden');
    if (!force && !wasHidden && this._lastBannerTs && (now - this._lastBannerTs) < 180) return;
    this._lastBannerTs = now;
    if (wasHidden) { this.turboBanner.classList.remove('hidden'); this.syncHudBadge(); }
    const pLbl = this.runner.profile === 'novice' ? '🐣 Новичок' : '⚡ Оптим.';
    const goalLbl = { next_research: '+1 исслед.', tier_1: 'Тир 1', tier_2: 'Тир 2', tier_3: 'Тир 3', tier_4: 'Тир 4', tier_5: 'Тир 5', tier_6: 'Тир 6', days_10: '+10 сут', days_30: '+30 сут' }[this.runner.goal] || this.runner.goal;
    this.turboBanner.querySelector('#bt-meta').textContent = `${pLbl} • День ${sys.time.day} • ${sys.time.getFormattedClock()} • Изучено: ${sys.research.unlocked.size}/${REGISTRY.list('research').length} • Чанков: ${sys.world.chunks.size} • Цель: ${goalLbl}`;
    this.turboBanner.querySelector('#bt-stat').textContent = this.runner.statusLine || '...';
    this.turboBanner.querySelector('#bt-spd').textContent = `Скорость: ${this.runner.simHoursPerRealSec} игровых ч/с • Смертей: ${this.runner.telemetry.totalBucket.deaths.length}`;
  }

  toggle(force) {
    this.isOpen = force !== undefined ? force : !this.isOpen;
    this.overlay.classList.toggle('hidden', !this.isOpen);
    if (this.isOpen) { this.syncHudBadge(); this.render(); }
  }

  render() {
    if (!this.isOpen) return;
    this.overlay.querySelectorAll('#bot-tabs [data-btab]').forEach(b => b.classList.toggle('active', b.dataset.btab === this.tab));
    const body = this.overlay.querySelector('#bot-body');
    body.innerHTML = '';
    const sys = this.h.getContext?.();
    if (!sys) return;

    if (this.tab === 'control') this.renderControl(body, sys);
    else if (this.tab === 'steps') this.renderSteps(body);
    else if (this.tab === 'tiers') this.renderTiers(body);
    else if (this.tab === 'export') this.renderExport(body);
  }

  renderControl(body, sys) {
    const r = this.runner, t = r.telemetry;
    const sum = t.getSnapshotSummary();
    const statusCard = document.createElement('div'); statusCard.className = 'st-card';
    statusCard.innerHTML = `
      <b>Текущее состояние</b>
      <div class="subtext">День <b>${sys.time.day}</b>, ${sys.time.getFormattedClock()} (${sys.time.getSeason()?.name || ''}) • Изучено: <b>${sys.research.unlocked.size} / ${REGISTRY.list('research').length}</b> • Чанков: <b>${sys.world.chunks.size}</b></div>
      <div class="subtext">Мини-логов: <b>${sum.stepCount}</b> • Тировых отчётов: <b>${sum.tierCount}</b> • Убито: <b>${sum.totalKills}</b> • Смертей: <b>${sum.totalDeaths}</b></div>
      <div style="color:${r.lastStopReason.includes('Тупик') ? '#fca5a5' : '#7dd3fc'};font-size:12px"><b>Статус:</b> ${r.statusLine}</div>`;
    body.appendChild(statusCard);

    const cfgCard = document.createElement('div'); cfgCard.className = 'st-card';
    cfgCard.innerHTML = `
      <b>Параметры прогона</b>
      <div class="cr-check-grid">
        <label class="rule-check"><input type="checkbox" id="bot-turbo-chk" ${r.turboMode ? 'checked' : ''}/> Без графики (макс. скорость)</label>
        <div class="subtext" style="display:flex;align-items:center;gap:6px">
          Профиль:
          <select id="bot-profile-sel" class="st-select" style="margin:0">
            <option value="optimal" ${r.profile === 'optimal' ? 'selected' : ''}>⚡ Оптимальный (Профи)</option>
            <option value="novice" ${r.profile === 'novice' ? 'selected' : ''}>🐣 Новичок</option>
          </select>
        </div>
      </div>
      <div class="subtext">Скорость в режиме «Вживую»:</div>
      <div class="st-btn-row" id="bot-live-spds"></div>
      <div class="subtext" style="margin-top:6px">Бот идёт по крит. пути (только нужные исследования). Запустить до чекпоинта:</div>
      <div class="st-btn-row" id="bot-goals"></div>
      <div class="st-btn-row" style="margin-top:8px">
        <button id="bot-stop-btn" class="btn-danger" ${r.running ? '' : 'disabled'}>⏹ Пауза / Стоп</button>
        <button id="bot-save-cmp" style="background:#0f766e">💾 Запомнить для сравнения</button>
        <button id="bot-reset-btn" style="background:#334155">↺ Сбросить логи</button>
      </div>`;
    body.appendChild(cfgCard);

    cfgCard.querySelector('#bot-turbo-chk').onchange = e => { r.turboMode = e.target.checked; };
    cfgCard.querySelector('#bot-profile-sel').onchange = e => { r.profile = e.target.value; r.brain.profile = e.target.value; r.telemetry.profile = e.target.value; };
    const spdRow = cfgCard.querySelector('#bot-live-spds');
    for (const s of [1, 5, 20]) {
      const b = document.createElement('button');
      b.textContent = `×${s}`;
      if (r.liveSpeedMult === s) b.style.background = '#7c3aed';
      b.onclick = () => { r.liveSpeedMult = s; this.render(); };
      spdRow.appendChild(b);
    }

    const goalRow = cfgCard.querySelector('#bot-goals');
    for (const [gId, lbl, clr] of [
      ['next_research', '▶ +1 исслед.', '#0284c7'],
      ['tier_1', '▶ Тир 1', '#2b8a3e'],
      ['tier_2', '▶ Тир 2', '#2b8a3e'],
      ['tier_3', '▶ Тир 3', '#7c3aed'],
      ['tier_4', '▶ Тир 4', '#7c3aed'],
      ['tier_5', '▶ Тир 5', '#9333ea'],
      ['tier_6', '▶ Тир 6', '#a21caf'],
      ['days_10', '▶ +10 сут', '#475569'],
      ['days_30', '▶ +30 сут', '#475569'],
    ]) {
      const b = document.createElement('button'); b.textContent = lbl; b.style.background = clr;
      b.onclick = () => { this.h.onBeforeStart?.(); r.start(this.h.getContext(), { goal: gId, turboMode: r.turboMode, profile: r.profile }); this.syncHudBadge(); };
      goalRow.appendChild(b);
    }
    cfgCard.querySelector('#bot-stop-btn').onclick = () => { r.pause('Остановлен вручную.'); this.syncHudBadge(); this.render(); };
    cfgCard.querySelector('#bot-save-cmp').onclick = () => {
      if (r.saveForCompare()) cfgCard.querySelector('#bot-save-cmp').textContent = '✓ Сохранено!';
    };
    cfgCard.querySelector('#bot-reset-btn').onclick = () => { r.reset(sys); this.render(); };
  }

  renderSteps(body) {
    const logs = this.runner.telemetry.stepLogs;
    if (!logs.length) {
      body.innerHTML = '<div class="st-card" style="text-align:center">Мини-логов пока нет. Запустите бота на вкладке «Управление».</div>';
      return;
    }
    for (const s of [...logs].reverse()) {
      const card = document.createElement('div');
      card.className = `bot-log-card ${s.kind === 'deadlock' ? 'deadlock' : ''}`;
      card.innerHTML = `
        <div class="bot-log-head">
          <b>#${s.idx} [Т${s.tier}] ${s.title}</b>
          <span class="subtext">День ${s.day}, ${s.clock} • +${fmtDurHours(s.elapsedHours)} • Изучено: ${s.unlockedCount}/${s.totalResearchCount}</span>
        </div>
        ${renderTimeBar(s.timeBreakdown)}
        <div><b>Построено:</b> ${fmtMap(s.built, k => REGISTRY.get('structures', k)?.name || k)} &nbsp;|&nbsp; <b>Скрафчено:</b> ${fmtMap(s.crafted)}</div>
        <div><b>Убито:</b> ${fmtMap(s.kills, k => k)} &nbsp;|&nbsp; <b>Смертей:</b> ${s.deaths.length} &nbsp;|&nbsp; <b>Чанков:</b> ${s.chunksExplored}</div>
        ${s.deficits.length ? `<div><b class="bot-tag-def">Дефицит:</b> ${s.deficits.map(r => `${r.name} (${r.stock} ${r.unit}${r.bottleneckH ? `, ${r.bottleneckH}ч` : ''})`).join(', ')}</div>` : ''}
        ${s.surpluses.length ? `<div><b class="bot-tag-sur">Избыток:</b> ${s.surpluses.map(r => `${r.name} (${r.stock} ${r.unit})`).join(', ')}</div>` : ''}
        <div class="subtext" style="color:#e2e8f0"><b>Вывод:</b> ${s.conclusions.join(' ')}</div>`;
      body.appendChild(card);
    }
  }

  renderTiers(body) {
    const cmp = this.runner.getCompareData?.() || {};
    if (cmp.optimal || cmp.novice) {
      const tiers = new Set([...(cmp.optimal?.tierLogs || []).map(x => x.tier), ...(cmp.novice?.tierLogs || []).map(x => x.tier)]);
      const cRows = [...tiers].sort((a, b) => a - b).map(ti => {
        const o = (cmp.optimal?.tierLogs || []).find(x => x.tier === ti);
        const n = (cmp.novice?.tierLogs || []).find(x => x.tier === ti);
        const fmt = x => x ? `${x.elapsedDays}д • ${x.deaths.length}† • ${x.overloadEvents} перегр.` : '—';
        return `<tr><td>Тир ${ti}</td><td>${fmt(o)}</td><td>${fmt(n)}</td></tr>`;
      }).join('');
      const cCard = document.createElement('div'); cCard.className = 'bot-log-card tier-card';
      cCard.innerHTML = `<div class="bot-log-head"><b>⚖ Сравнение: Оптимальный vs Новичок</b><button type="button" class="sort-btn" id="bot-clr-cmp">Очистить</button></div><table class="bot-res-table"><thead><tr><th>Тир</th><th>⚡ Оптимальный</th><th>🐣 Новичок</th></tr></thead><tbody>${cRows}</tbody></table>`;
      cCard.querySelector('#bot-clr-cmp').onclick = () => { this.runner.clearCompareData(); this.render(); };
      body.appendChild(cCard);
    }
    const logs = this.runner.telemetry.tierLogs;
    if (!logs.length) {
      const empty = document.createElement('div'); empty.className = 'st-card'; empty.style.textAlign = 'center';
      empty.textContent = 'Тировых отчётов в текущей сессии пока нет. Полностью закройте хотя бы Тир 1.';
      body.appendChild(empty);
      return;
    }
    for (const t of [...logs].reverse()) {
      const card = document.createElement('div'); card.className = 'bot-log-card tier-card';
      const rows = t.resources.slice(0, 20).map(r => {
        const cls = r.status === 'deficit' ? 'bot-tag-def' : r.status === 'surplus' ? 'bot-tag-sur' : 'bot-tag-ok';
        const lbl = r.status === 'deficit' ? 'ДЕФИЦИТ' : r.status === 'surplus' ? 'ИЗБЫТОК' : 'норма';
        return `<tr><td>${r.name} (${r.unit})</td><td>${r.gathered}</td><td>${r.spent}</td><td>${r.spoiled}</td><td>${r.stock}</td><td>${r.bottleneckH}</td><td class="${cls}">${lbl}</td></tr>`;
      }).join('');
      const debTxt = Object.entries(t.debuffHours || {}).map(([k, v]) => `${DEBUFF_LABELS[k] || k}: ${v.toFixed(1)}ч`).join(', ') || 'нет';
      card.innerHTML = `
        <div class="bot-log-head">
          <b>🏆 Тир ${t.tier} полностью исследован — День ${t.day}, ${t.clock} (${t.season})</b>
          <span class="subtext">Тир занял: ${t.elapsedDays} сут (всего: ${t.totalDaysSinceStart} сут)</span>
        </div>
        <div class="subtext">Чанков: <b>${t.chunksExplored}</b> • Биомов: <b>${t.biomesDiscovered}</b> • Структур: <b>${t.structuresNow}</b> • Кабелей: <b>${t.cablesBuilt}</b> • Пик EU: <b>+${t.powerPeakGenEu}/-${t.powerPeakDemandEu}</b> • Нехватка EU: <b>${fmtDurHours(t.powerShortageHours)}</b> • Пик Гц: <b>${t.peakHz}</b></div>
        ${t.skippedOptional?.length ? `<div class="subtext" style="color:#fcd34d"><b>Пропущено необязательных (Т${t.tier}):</b> ${t.skippedOptional.length} шт (${t.skippedOptional.slice(0, 10).map(x => x.name).join(', ')}${t.skippedOptional.length > 10 ? '…' : ''})</div>` : ''}
        ${renderTimeBar(t.timeBreakdown)}
        <div><b>Построено:</b> ${fmtMap(t.built, k => REGISTRY.get('structures', k)?.name || k)}</div>
        <div><b>Дебаффы:</b> ${debTxt} • <b>Перегрузов:</b> ${t.overloadEvents} • <b>Смертей:</b> ${t.deaths.length}</div>
        <table class="bot-res-table">
          <thead><tr><th>Ресурс</th><th>Добыто</th><th>Потрачено</th><th>Порча</th><th>Остаток</th><th>Ботлнек</th><th>Статус</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="subtext" style="color:#f1f5f9"><b>Выводы по балансу:</b><br>${t.conclusions.map(c => `• ${c}`).join('<br>')}</div>
        ${(() => { const audHtml = t.audit ? [t.audit.grindFlags?.length && `<b>Гринд:</b> ${t.audit.grindFlags.slice(0, 4).map(a => `${a.label} (×${a.count})`).join(', ')}`, t.audit.unusedStructures?.length && `<b>Не строилось:</b> ${t.audit.unusedStructures.slice(0, 8).join(', ')}`].filter(Boolean).join('<br>') : ''; return audHtml ? `<div class="subtext" style="color:#cbd5e1">${audHtml}</div>` : ''; })()}`;
      body.appendChild(card);
    }
  }

  renderExport(body) {
    this.runner.telemetry.syncResearchSnapshot?.(this.h.getContext?.()?.research, this.runner.maxTier);
    const cmpMd = buildCompareMarkdown(this.runner.getCompareData?.());
    const md = (cmpMd ? `${cmpMd}\n` : '') + this.runner.telemetry.exportMarkdown();
    const card = document.createElement('div'); card.className = 'st-card';
    card.innerHTML = `
      <b>Экспорт отчёта для балансировки</b>
      <div class="st-btn-row">
        <button id="bot-exp-copy">📋 Копировать Markdown</button>
        <button id="bot-exp-md" style="background:#2b8a3e">💾 Скачать .md</button>
        <button id="bot-exp-json" style="background:#334155">💾 Скачать .json</button>
      </div>
      <textarea class="bot-export-ta" readonly id="bot-exp-ta"></textarea>`;
    card.querySelector('#bot-exp-ta').value = md;
    const download = (name, text, mime) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: mime }));
      a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    };
    card.querySelector('#bot-exp-copy').onclick = () => {
      navigator.clipboard?.writeText(md).then(() => { card.querySelector('#bot-exp-copy').textContent = '✓ Скопировано!'; }).catch(() => { card.querySelector('#bot-exp-ta').select(); document.execCommand('copy'); });
    };
    card.querySelector('#bot-exp-md').onclick = () => download(`balance_bot_${Date.now()}.md`, md, 'text/markdown;charset=utf-8');
    card.querySelector('#bot-exp-json').onclick = () => download(`balance_bot_${Date.now()}.json`, this.runner.telemetry.exportJson(), 'application/json;charset=utf-8');
    body.appendChild(card);
  }
}