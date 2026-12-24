export const TRACKED_DEBUFFS = [
  { key: 'freezing',    field: 'freezing',    threshold: 0.05, clearAt: 0.005, reason: 'накапливается замерзание!' },
  { key: 'overheating', field: 'overheating', threshold: 0.05, clearAt: 0.005, reason: 'накапливается перегрев!' },
  { key: 'suffocation', field: 'suffocation', threshold: 0.2,  clearAt: 0.02,  reason: 'накапливается удушье!' },
  { key: 'cryoBurn',    field: 'cryoBurn',    threshold: 0.2,  clearAt: 0.02,  reason: 'накапливается крио-ожог!' },
  { key: 'acid',        field: 'acid',        threshold: 0.01, clearAt: 0.001, reason: 'накапливается кислотный ожог!' },
  { key: 'toxicity',    field: 'toxicity',    threshold: 0.01, clearAt: 0.001, reason: 'накапливается токсичность!' },
  { key: 'radiation',   field: 'radiation',   threshold: 0.01, clearAt: 0.001, reason: 'накапливается радиация!' },
];

export function getActiveDebuffKeys(p) {
  const keys = [];
  for (const d of TRACKED_DEBUFFS) {
    if ((p[d.field] || 0) > d.threshold) keys.push(d.key);
  }
  return keys;
}

export function createDebuffAlertController(app) {
  let paused = false;
  let queue = [];
  let active = null;

  const clear = () => {
    queue = [];
    active = null;
    paused = false;
    if (app.ui) app.ui.hideDebuffAlert();
  };

  const showNext = () => {
    if (!queue.length || !app.time.activeTask) {
      clear();
      return;
    }
    active = queue.shift();
    paused = true;
    app.clearInput();
    app.ui.showDebuffAlert(active.displayKey);
  };

  const handleContinue = () => {
    if (active && app.time.activeTask) {
      if (!app.time.activeTask.seenDebuffs) app.time.activeTask.seenDebuffs = new Set();
      app.time.activeTask.seenDebuffs.add(active.key);
      app.time.activeTask.realSpeedMult = 0.5;
    }
    if (queue.length && app.time.activeTask) showNext();
    else clear();
  };

  const handlePause = () => {
    const reason = active?.reason || 'действие приостановлено.';
    clear();
    app.cancelActiveTaskAll(reason);
  };

  const checkNew = (player, prevDebuffs, hasGeiger, eps = 1e-5) => {
    const task = app.time.activeTask;
    if (!task) return;
    const seen = task.seenDebuffs || (task.seenDebuffs = new Set());
    let queuedAny = false;
    for (const d of TRACKED_DEBUFFS) {
      const curVal = player[d.field] || 0;
      const prevVal = prevDebuffs[d.field] || 0;
      if (curVal > d.threshold && !seen.has(d.key) && curVal > prevVal + eps) {
        const isHiddenRad = d.key === 'radiation' && !hasGeiger;
        if (!queue.some(q => q.key === d.key) && active?.key !== d.key) {
          queue.push({
            key: d.key,
            displayKey: isHiddenRad ? 'unknown_health' : d.key,
            reason: isHiddenRad ? 'резкое ухудшение самочувствия!' : d.reason,
          });
          queuedAny = true;
        }
      }
    }
    if (queuedAny && !paused) showNext();
  };

  return {
    get isPaused() { return paused; },
    clear,
    showNext,
    handleContinue,
    handlePause,
    checkNew,
  };
}