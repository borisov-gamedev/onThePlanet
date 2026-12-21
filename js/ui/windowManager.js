const STORAGE_KEY = 'ps_window_prefs_v1';

function readAllPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch (_e) {
    return {};
  }
}

function writePref(key, rect) {
  try {
    const all = readAllPrefs();
    all[key] = rect;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (_e) { /* ignore */ }
}

const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

export class WindowManager {
  constructor({ key, modalEl, windowEl, handleEl, defaultW = 840, defaultH = 550, minW = 540, minH = 380, onResize = null }) {
    this.key = key;
    this.modalEl = modalEl;
    this.windowEl = windowEl;
    this.handleEl = handleEl;
    this.defaultW = defaultW;
    this.defaultH = defaultH;
    this.minW = minW;
    this.minH = minH;
    this.onResize = onResize;

    this.attached = false;
    this.state = this.loadState();
    this._mode = null;
    this._dir = '';
    this._sx = 0; this._sy = 0;
    this._orig = null;
    this._handleEls = [];

    this._onHeaderMouseDown = this.onHeaderMouseDown.bind(this);
    this._onHeaderDblClick = this.onHeaderDblClick.bind(this);
    this._onWindowMouseMove = this.onWindowMouseMove.bind(this);
    this._onWindowMouseUp = this.onWindowMouseUp.bind(this);
    this._onViewportResize = this.onViewportResize.bind(this);

    this.createResizeHandles();
    this.bindEvents();
  }

  loadState() {
    const saved = readAllPrefs()[this.key];
    if (saved && Number.isFinite(saved.w) && Number.isFinite(saved.h)) {
      return {
        x: Number.isFinite(saved.x) ? saved.x : null,
        y: Number.isFinite(saved.y) ? saved.y : null,
        w: saved.w,
        h: saved.h,
      };
    }
    return { x: null, y: null, w: this.defaultW, h: this.defaultH };
  }

  saveState() {
    if (!this.state) return;
    writePref(this.key, {
      x: Math.round(this.state.x ?? 0),
      y: Math.round(this.state.y ?? 0),
      w: Math.round(this.state.w),
      h: Math.round(this.state.h),
    });
  }

  clampRect(r) {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const pad = 8;
    const maxW = Math.max(300, vw - pad * 2);
    const maxH = Math.max(240, vh - pad * 2);
    const minW = Math.min(this.minW, maxW);
    const minH = Math.min(this.minH, maxH);

    const w = Math.max(minW, Math.min(maxW, Number.isFinite(r.w) ? r.w : this.defaultW));
    const h = Math.max(minH, Math.min(maxH, Number.isFinite(r.h) ? r.h : this.defaultH));
    let x = Number.isFinite(r.x) ? r.x : Math.round((vw - w) / 2);
    let y = Number.isFinite(r.y) ? r.y : Math.round((vh - h) / 2);

    x = Math.max(pad, Math.min(Math.max(pad, vw - w - pad), x));
    y = Math.max(pad, Math.min(Math.max(pad, vh - h - pad), y));
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }

  createResizeHandles() {
    if (!this.windowEl) return;
    for (const dir of HANDLES) {
      const h = document.createElement('div');
      h.className = `wm-resize-handle wm-resize-${dir} hidden`;
      h.dataset.dir = dir;
      h.addEventListener('mousedown', e => {
        if (!this.attached || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this._mode = 'resize';
        this._dir = dir;
        this._sx = e.clientX;
        this._sy = e.clientY;
        this._orig = { ...this.clampRect(this.state) };
        document.body.classList.add('wm-interacting');
      });
      this.windowEl.appendChild(h);
      this._handleEls.push(h);
    }
  }

  bindEvents() {
    if (this.handleEl) {
      this.handleEl.addEventListener('mousedown', this._onHeaderMouseDown);
      this.handleEl.addEventListener('dblclick', this._onHeaderDblClick);
    }
    window.addEventListener('mousemove', this._onWindowMouseMove);
    window.addEventListener('mouseup', this._onWindowMouseUp);
    window.addEventListener('resize', this._onViewportResize);
  }

  onHeaderMouseDown(e) {
    if (!this.attached || e.button !== 0) return;
    if (e.target.closest('button, input, select, textarea, a, label')) return;
    e.preventDefault();
    this._mode = 'drag';
    this._sx = e.clientX;
    this._sy = e.clientY;
    this._orig = { ...this.clampRect(this.state) };
    document.body.classList.add('wm-interacting');
  }

  onHeaderDblClick(e) {
    if (!this.attached) return;
    if (e.target.closest('button, input, select, textarea, a, label')) return;
    this.reset();
  }

  onWindowMouseMove(e) {
    if (!this._mode || !this.attached || !this._orig) return;
    const dx = e.clientX - this._sx;
    const dy = e.clientY - this._sy;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const pad = 8;

    if (this._mode === 'drag') {
      this.state = this.clampRect({ x: this._orig.x + dx, y: this._orig.y + dy, w: this._orig.w, h: this._orig.h });
      this.applyStyle();
      return;
    }

    const dir = this._dir;
    const maxW = Math.max(300, vw - pad * 2);
    const maxH = Math.max(240, vh - pad * 2);
    const minW = Math.min(this.minW, maxW);
    const minH = Math.min(this.minH, maxH);

    let { x, y, w, h } = this._orig;
    if (dir.includes('e')) w = Math.max(minW, Math.min(vw - pad - x, w + dx));
    if (dir.includes('s')) h = Math.max(minH, Math.min(vh - pad - y, h + dy));
    if (dir.includes('w')) {
      const right = x + w;
      const newX = Math.max(pad, Math.min(right - minW, x + dx));
      x = newX;
      w = right - newX;
    }
    if (dir.includes('n')) {
      const bottom = y + h;
      const newY = Math.max(pad, Math.min(bottom - minH, y + dy));
      y = newY;
      h = bottom - newY;
    }

    this.state = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
    this.applyStyle();
    this.onResize?.(this.state);
  }

  onWindowMouseUp() {
    if (!this._mode) return;
    this._mode = null;
    this._orig = null;
    document.body.classList.remove('wm-interacting');
    this.saveState();
    this.onResize?.(this.state);
  }

  onViewportResize() {
    if (!this.attached) return;
    this.state = this.clampRect(this.state);
    this.applyStyle();
    this.onResize?.(this.state);
  }

  applyStyle() {
    if (!this.windowEl) return;
    const r = this.clampRect(this.state);
    this.state = r;
    const s = this.windowEl.style;
    s.position = 'fixed';
    s.left = `${r.x}px`;
    s.top = `${r.y}px`;
    s.width = `${r.w}px`;
    s.height = `${r.h}px`;
    s.maxWidth = 'none';
    s.maxHeight = 'none';
    s.margin = '0';
  }

  attach() {
    if (!this.windowEl) return;
    this.attached = true;
    this.modalEl?.classList.add('wm-active-modal');
    this.windowEl.classList.add('wm-managed');
    if (this.handleEl) {
      this.handleEl.classList.add('wm-drag-handle');
      if (!this.handleEl.title) this.handleEl.title = 'Перетащите за заголовок • Двойной клик — сбросить размер и позицию';
    }
    for (const h of this._handleEls) h.classList.remove('hidden');
    this.applyStyle();
  }

  detach() {
    if (!this.attached) return;
    this.attached = false;
    this._mode = null;
    this._orig = null;
    document.body.classList.remove('wm-interacting');
    this.modalEl?.classList.remove('wm-active-modal');
    this.windowEl?.classList.remove('wm-managed');
    if (this.handleEl) {
      this.handleEl.classList.remove('wm-drag-handle');
      if (this.handleEl.title === 'Перетащите за заголовок • Двойной клик — сбросить размер и позицию') this.handleEl.removeAttribute('title');
    }
    for (const h of this._handleEls) h.classList.add('hidden');
    if (this.windowEl) {
      const s = this.windowEl.style;
      s.position = ''; s.left = ''; s.top = ''; s.width = ''; s.height = '';
      s.maxWidth = ''; s.maxHeight = ''; s.margin = '';
    }
  }

  reset() {
    this.state = this.clampRect({ x: null, y: null, w: this.defaultW, h: this.defaultH });
    this.applyStyle();
    this.saveState();
    this.onResize?.(this.state);
  }
}