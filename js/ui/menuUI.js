import { buildPlayerSpriteSvg } from '../icons/nature.js';

const SAVES_PER_PAGE = 4;

const MENU_I18N = {
  ru: {
    menuBtn: 'Меню',
    subtitle: 'Выживание • Исследование • Автоматизация',
    soundOn: 'Звук: ВКЛ',
    soundOff: 'Звук: ВЫКЛ',
    resume: 'Продолжить игру',
    saveNow: 'Сохранить сейчас',
    savedOk: 'Сохранено ✓',
    savesHeader: 'Ячейки сохранений',
    total: 'Всего',
    page: 'Стр.',
    newGameTitle: 'Начать новую игру',
    newGameSub: 'Создать новый мир и новую ячейку сохранения',
    survived: 'Пережито',
    dayShort: 'д',
    hourShort: 'ч',
    dayWord: 'День',
    savedAt: 'Сохранено',
    play: 'Играть',
    activeNow: 'Текущая',
    deleteTitle: 'Удалить сохранение',
    newDlgTitle: 'Новая игра',
    newDlgDesc: 'Введите название для новой ячейки сохранения:',
    newDlgPlaceholder: 'Колония',
    createBtn: 'Начать',
    cancelBtn: 'Отмена',
    delDlgTitle: 'Вы уверены?',
    delDlgDesc: (name) => `Сохранение «${name}» будет удалено без возможности восстановления.`,
    delConfirmBtn: 'Удалить',
    prev: '◀ Назад',
    next: 'Вперёд ▶',
  },
  en: {
    menuBtn: 'Menu',
    subtitle: 'Survival • Exploration • Automation',
    soundOn: 'Sound: ON',
    soundOff: 'Sound: OFF',
    resume: 'Resume Game',
    saveNow: 'Save Now',
    savedOk: 'Saved ✓',
    savesHeader: 'Save Slots',
    total: 'Total',
    page: 'Page',
    newGameTitle: 'Start New Game',
    newGameSub: 'Generate a new world and create a save slot',
    survived: 'Survived',
    dayShort: 'd',
    hourShort: 'h',
    dayWord: 'Day',
    savedAt: 'Saved',
    play: 'Play',
    activeNow: 'Active',
    deleteTitle: 'Delete save',
    newDlgTitle: 'New Game',
    newDlgDesc: 'Enter a name for the new save slot:',
    newDlgPlaceholder: 'Colony',
    createBtn: 'Start',
    cancelBtn: 'Cancel',
    delDlgTitle: 'Are you sure?',
    delDlgDesc: (name) => `Save "${name}" will be permanently deleted.`,
    delConfirmBtn: 'Delete',
    prev: '◀ Prev',
    next: 'Next ▶',
  },
  tr: {
    menuBtn: 'Menü',
    subtitle: 'Hayatta Kalma • Keşif • Otomasyon',
    soundOn: 'Ses: AÇIK',
    soundOff: 'Ses: KAPALI',
    resume: 'Oyuna Devam Et',
    saveNow: 'Şimdi Kaydet',
    savedOk: 'Kaydedildi ✓',
    savesHeader: 'Kayıt Yuvaları',
    total: 'Toplam',
    page: 'Sayfa',
    newGameTitle: 'Yeni Oyuna Başla',
    newGameSub: 'Yeni bir dünya ve kayıt yuvası oluştur',
    survived: 'Hayatta kalındı',
    dayShort: 'g',
    hourShort: 's',
    dayWord: 'Gün',
    savedAt: 'Kayıt',
    play: 'Oyna',
    activeNow: 'Aktif',
    deleteTitle: 'Kaydı sil',
    newDlgTitle: 'Yeni Oyun',
    newDlgDesc: 'Yeni kayıt yuvası için bir ad girin:',
    newDlgPlaceholder: 'Koloni',
    createBtn: 'Başla',
    cancelBtn: 'İptal',
    delDlgTitle: 'Emin misiniz?',
    delDlgDesc: (name) => `"${name}" kaydı kalıcı olarak silinecek.`,
    delConfirmBtn: 'Sil',
    prev: '◀ Geri',
    next: 'İleri ▶',
  },
};

const SVG_SOUND_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>';
const SVG_SOUND_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
const SVG_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSavedDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function calcSurvived(save) {
  const totalHours = Math.max(0, ((save.day || 1) - 1) * 24 + ((save.hour ?? 8) - 8));
  return { days: Math.floor(totalHours / 24), hours: totalHours % 24 };
}

export class MenuUI {
  constructor(saveManager, handlers) {
    this.saveManager = saveManager;
    this.h = handlers;

    this.isOpen = true;
    this.isDialogOpen = false;
    this.hasActiveSession = false;
    this.currentPage = 1;
    this._saveFlashTimer = null;

    this.createDom();
    this.render();
  }

  t() {
    const lang = this.saveManager.settings?.lang || 'ru';
    return MENU_I18N[lang] || MENU_I18N.ru;
  }

  createDom() {
    const root = document.getElementById('game-root');
    const hud = document.getElementById('hud');

    this.hudBtn = document.createElement('button');
    this.hudBtn.id = 'btn-open-menu';
    this.hudBtn.type = 'button';
    this.hudBtn.className = 'hud-menu-btn hidden';
    this.hudBtn.onclick = () => this.h.onOpenMenu?.();
    if (hud) hud.appendChild(this.hudBtn);

    this.overlay = document.createElement('div');
    this.overlay.id = 'main-menu-overlay';
    this.overlay.className = 'main-menu-overlay';
    root.appendChild(this.overlay);

    this.dialogOverlay = document.createElement('div');
    this.dialogOverlay.id = 'menu-dialog-overlay';
    this.dialogOverlay.className = 'hidden';
    this.dialogOverlay.addEventListener('mousedown', (e) => {
      if (e.target === this.dialogOverlay) this.closeDialog();
    });
    root.appendChild(this.dialogOverlay);
  }

  open({ hasActiveSession = this.hasActiveSession } = {}) {
    this.hasActiveSession = Boolean(hasActiveSession);
    this.isOpen = true;
    this.closeDialog();
    this.overlay.classList.remove('hidden');
    this.hudBtn.classList.add('hidden');
    this.render();
  }

  close() {
    this.isOpen = false;
    this.closeDialog();
    this.overlay.classList.add('hidden');
    if (this.hasActiveSession) this.hudBtn.classList.remove('hidden');
  }

  closeDialog() {
    this.isDialogOpen = false;
    this.dialogOverlay.classList.add('hidden');
    this.dialogOverlay.innerHTML = '';
  }

  openNewGameDialog() {
    const txt = this.t();
    const defaultName = `${txt.newDlgPlaceholder} #${this.saveManager.listSaves().length + 1}`;
    this.isDialogOpen = true;
    this.dialogOverlay.innerHTML = `
      <div class="item-modal">
        <div class="modal-head-row">
          <div>
            <h3 class="item-modal-title">${txt.newDlgTitle}</h3>
            <p class="item-modal-desc">${txt.newDlgDesc}</p>
          </div>
          <button type="button" class="close-btn" id="mm-dlg-x">✕</button>
        </div>
        <div class="input-row">
          <input type="text" id="mm-new-name-input" maxlength="28" value="${escapeHtml(defaultName)}" placeholder="${escapeHtml(defaultName)}" />
        </div>
        <div class="item-modal-actions">
          <button type="button" class="btn-confirm" id="mm-dlg-ok">${txt.createBtn}</button>
          <button type="button" class="btn-cancel" id="mm-dlg-cancel">${txt.cancelBtn}</button>
        </div>
      </div>`;
    this.dialogOverlay.classList.remove('hidden');

    const input = document.getElementById('mm-new-name-input');
    const submit = () => {
      const val = input.value.trim() || defaultName;
      this.closeDialog();
      this.currentPage = 1;
      this.h.onNewGame?.(val);
    };

    document.getElementById('mm-dlg-x').onclick = () => this.closeDialog();
    document.getElementById('mm-dlg-cancel').onclick = () => this.closeDialog();
    document.getElementById('mm-dlg-ok').onclick = submit;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
      else if (e.key === 'Escape') this.closeDialog();
    });
    setTimeout(() => { input.focus(); input.select(); }, 0);
  }

  openDeleteConfirmDialog(save) {
    const txt = this.t();
    this.isDialogOpen = true;
    this.dialogOverlay.innerHTML = `
      <div class="dismantle-modal">
        <div class="modal-head-row">
          <h3 class="item-modal-title">${txt.delDlgTitle}</h3>
          <button type="button" class="close-btn" id="mm-del-x">✕</button>
        </div>
        <p class="item-modal-desc">${escapeHtml(txt.delDlgDesc(save.name))}</p>
        <div class="item-modal-actions">
          <button type="button" class="btn-cancel" id="mm-del-yes">${txt.delConfirmBtn}</button>
          <button type="button" class="btn-confirm" id="mm-del-no">${txt.cancelBtn}</button>
        </div>
      </div>`;
    this.dialogOverlay.classList.remove('hidden');

    document.getElementById('mm-del-x').onclick = () => this.closeDialog();
    document.getElementById('mm-del-no').onclick = () => this.closeDialog();
    document.getElementById('mm-del-yes').onclick = () => {
      this.closeDialog();
      this.h.onDeleteSave?.(save.id);
    };
  }

  render() {
    const txt = this.t();
    const { soundOn, lang } = this.saveManager.settings;
    this.hudBtn.textContent = txt.menuBtn;

    const saves = this.saveManager.listSaves();
    const totalPages = Math.max(1, Math.ceil(saves.length / SAVES_PER_PAGE));
    this.currentPage = Math.max(1, Math.min(this.currentPage, totalPages));

    const startIdx = (this.currentPage - 1) * SAVES_PER_PAGE;
    const pageSaves = saves.slice(startIdx, startIdx + SAVES_PER_PAGE);

    this.overlay.innerHTML = `
      <div class="mm-top-bar">
        <div>
          <div class="mm-logo">PLANET SURVIVAL</div>
          <div class="mm-sub">${txt.subtitle}</div>
        </div>
        <div class="mm-top-controls">
          <button type="button" class="mm-ctrl-btn ${soundOn ? '' : 'off'}" id="mm-btn-sound">
            <span class="mm-ctrl-ico">${soundOn ? SVG_SOUND_ON : SVG_SOUND_OFF}</span>
            <span>${soundOn ? txt.soundOn : txt.soundOff}</span>
          </button>
          <div class="mm-lang-group" role="group" aria-label="Language">
            <button type="button" class="mm-lang-btn ${lang === 'ru' ? 'active' : ''}" data-lang="ru" title="Русский">RU</button>
            <button type="button" class="mm-lang-btn ${lang === 'en' ? 'active' : ''}" data-lang="en" title="English">EN</button>
            <button type="button" class="mm-lang-btn ${lang === 'tr' ? 'active' : ''}" data-lang="tr" title="Türkçe">TR</button>
          </div>
        </div>
      </div>

      <div class="mm-center-wrap">
        <div class="mm-session-bar ${this.hasActiveSession ? '' : 'hidden'}">
          <button type="button" class="craft-btn" style="padding:8px 18px;font-size:13px" id="mm-btn-resume">${txt.resume}</button>
          <button type="button" class="sort-btn" style="padding:8px 16px;font-size:13px" id="mm-btn-save-now">${txt.saveNow}</button>
        </div>

        <div class="mm-saves-panel">
          <div class="mm-saves-header">
            <span>${txt.savesHeader}</span>
            <span class="subtext">${txt.total}: <b>${saves.length}</b>${totalPages > 1 ? ` • ${txt.page} ${this.currentPage}/${totalPages}` : ''}</span>
          </div>
          <div class="mm-saves-list" id="mm-saves-list"></div>
          <div class="mm-pagination ${totalPages > 1 ? '' : 'hidden'}" id="mm-pagination"></div>
        </div>
      </div>`;

    document.getElementById('mm-btn-sound').onclick = () => {
      this.saveManager.saveSettings({ soundOn: !this.saveManager.settings.soundOn });
      this.h.onSettingsChange?.(this.saveManager.settings);
      this.render();
    };

    this.overlay.querySelectorAll('.mm-lang-btn').forEach(btn => {
      btn.onclick = () => {
        const nextLang = btn.dataset.lang;
        if (nextLang === this.saveManager.settings.lang) return;
        this.saveManager.saveSettings({ lang: nextLang });
        this.h.onSettingsChange?.(this.saveManager.settings);
        this.render();
      };
    });

    if (this.hasActiveSession) {
      document.getElementById('mm-btn-resume').onclick = () => this.h.onResume?.();
      const saveNowBtn = document.getElementById('mm-btn-save-now');
      saveNowBtn.onclick = () => {
        const res = this.h.onSaveNow?.();
        if (res?.ok) {
          this.render();
          const btnAfter = document.getElementById('mm-btn-save-now');
          if (btnAfter) {
            btnAfter.textContent = txt.savedOk;
            clearTimeout(this._saveFlashTimer);
            this._saveFlashTimer = setTimeout(() => {
              const b = document.getElementById('mm-btn-save-now');
              if (b) b.textContent = this.t().saveNow;
            }, 1400);
          }
        }
      };
    }

    const listEl = document.getElementById('mm-saves-list');

    // Верхняя плашка — всегда «Начать новую игру»
    const newCard = document.createElement('div');
    newCard.className = 'save-card save-card-new';
    newCard.innerHTML = `
      <div class="save-new-plus">+</div>
      <div class="save-info">
        <div class="save-name">${txt.newGameTitle}</div>
        <div class="save-meta-row">${txt.newGameSub}</div>
      </div>`;
    newCard.onclick = () => this.openNewGameDialog();
    listEl.appendChild(newCard);

    // Плашки сохранений текущей страницы
    for (const save of pageSaves) {
      const isCurrent = this.hasActiveSession && save.id === this.saveManager.activeSaveId;
      const surv = calcSurvived(save);
      const hpVal = Math.max(0, Math.min(100, Math.round(save.hp ?? 100)));
      const hpStyle = hpVal <= 30
        ? 'background:rgba(239,68,68,0.22);color:#fca5a5'
        : hpVal <= 60
          ? 'background:rgba(250,204,21,0.2);color:#fde047'
          : '';
      const avatarSvg = buildPlayerSpriteSvg(save.equipPreview || {}, save.activeHandId || null, false);

      const card = document.createElement('div');
      card.className = `save-card ${isCurrent ? 'save-card-active' : ''}`;
      card.innerHTML = `
        <div class="save-avatar">${avatarSvg}</div>
        <div class="save-info">
          <div class="save-top-row">
            <div class="save-name">${escapeHtml(save.name)}</div>
            <span class="save-badge-time">${txt.survived}: ${surv.days}${txt.dayShort} ${surv.hours}${txt.hourShort}</span>
          </div>
          <div class="save-meta-row">
            <span>${txt.dayWord} ${save.day || 1} • ${escapeHtml(save.subseason || '')} • ${escapeHtml(save.biomeName || '')}</span>
            <span class="save-hp-pill" style="${hpStyle}">HP ${hpVal}%</span>
          </div>
          <div class="save-date">${txt.savedAt}: ${formatSavedDate(save.updatedAt)}</div>
        </div>
        <div class="save-actions">
          <button type="button" class="craft-btn save-play-btn">${isCurrent ? txt.activeNow : txt.play}</button>
          <button type="button" class="save-del-btn" title="${txt.deleteTitle}">${SVG_TRASH}</button>
        </div>`;

      const openThisSave = () => {
        if (isCurrent) this.h.onResume?.();
        else this.h.onLoadSave?.(save.id);
      };
      card.onclick = (e) => {
        if (e.target.closest('.save-del-btn')) return;
        openThisSave();
      };
      card.querySelector('.save-play-btn').onclick = (e) => {
        e.stopPropagation();
        openThisSave();
      };
      card.querySelector('.save-del-btn').onclick = (e) => {
        e.stopPropagation();
        this.openDeleteConfirmDialog(save);
      };

      listEl.appendChild(card);
    }

    // Пагинация (появляется, если сохранений больше SAVES_PER_PAGE)
    if (totalPages > 1) {
      const pagEl = document.getElementById('mm-pagination');
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'sort-btn';
      prevBtn.textContent = txt.prev;
      prevBtn.disabled = this.currentPage <= 1;
      prevBtn.onclick = () => { this.currentPage = Math.max(1, this.currentPage - 1); this.render(); };
      pagEl.appendChild(prevBtn);

      const nums = document.createElement('div');
      nums.className = 'mm-page-nums';
      for (let p = 1; p <= totalPages; p++) {
        if (totalPages > 9 && p !== 1 && p !== totalPages && Math.abs(p - this.currentPage) > 2) {
          if (p === 2 || p === totalPages - 1) {
            const dots = document.createElement('span');
            dots.className = 'subtext';
            dots.style.padding = '0 3px';
            dots.textContent = '…';
            nums.appendChild(dots);
          }
          continue;
        }
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = `mm-page-dot ${p === this.currentPage ? 'active' : ''}`;
        dot.textContent = String(p);
        dot.onclick = () => { this.currentPage = p; this.render(); };
        nums.appendChild(dot);
      }
      pagEl.appendChild(nums);

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'sort-btn';
      nextBtn.textContent = txt.next;
      nextBtn.disabled = this.currentPage >= totalPages;
      nextBtn.onclick = () => { this.currentPage = Math.min(totalPages, this.currentPage + 1); this.render(); };
      pagEl.appendChild(nextBtn);
    }
  }
}