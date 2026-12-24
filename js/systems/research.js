import { REGISTRY } from '../registry.js';
import { CATALOG } from '../config.js';
import { RESEARCH_TREE } from '../data/research.js';

export { RESEARCH_TREE };

export const COMPUTER_MODULE_ORDER = [
  { key: 'circuit_board', label: 'Электросхема', prereq: null },
  { key: 'processor',     label: 'Процессор',    prereq: 'circuit_board' },
  { key: 'ai_chip',       label: 'ИИ-чип',       prereq: 'processor' },
];

export const CPU_SPECS = {
  cpu_t1: { id: 'cpu_t1', tier: 1, label: 'Т1 (10 Бит/сек)',    hz: 10,   euPerSec: 4,   heatW: 8   },
  cpu_t2: { id: 'cpu_t2', tier: 2, label: 'Т2 (30 Бит/сек)',    hz: 30,   euPerSec: 10,  heatW: 18  },
  cpu_t3: { id: 'cpu_t3', tier: 3, label: 'Т3 (70 Бит/сек)',    hz: 70,   euPerSec: 22,  heatW: 36  },
  cpu_t4: { id: 'cpu_t4', tier: 4, label: 'Т4 (250 Бит/сек)',   hz: 250,  euPerSec: 65,  heatW: 95  },
  cpu_t5: { id: 'cpu_t5', tier: 5, label: 'Т5 (1 Кбит/сек)',    hz: 1000, euPerSec: 220, heatW: 280 },
};

export const COOLING_UPGRADES = {
  water: {
    key: 'water', name: 'Водяное охлаждение', blueprintId: 'bp_server_cooling',
    ingredients: { iron_ingot: 2.5, copper_ingot: 2.0, cable: 3 },
    desc: 'Высокий теплоотвод (+450 Вт + бонус холода). Требует Чистую воду (вручную или по трубе).',
  },
  cryo: {
    key: 'cryo', name: 'Хладагентное охлаждение', blueprintId: 'bp_cryo_survival',
    ingredients: { iron_ingot: 4.0, copper_ingot: 3.0, cable: 5, coolant: 2.0 },
    desc: 'Максимальный теплоотвод (+2 800 Вт + бонус холода) для ферм Т4–Т5 и ИИ. Расходует Хладагент + 25 EU/с.',
  },
};

export function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1e9) return `${(b / 1e9).toFixed(2)} ГБ`;
  if (b >= 1e6) return `${(b / 1e6).toFixed(2)} МБ`;
  if (b >= 1e3) return `${(b / 1e3).toFixed(b >= 1e4 ? 1 : 2)} КБ`;
  return `${Math.round(b)} Б`;
}

export function formatHz(hz) {
  const v = Math.max(0, Number(hz) || 0);
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)} Мбит/сек`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} Кбит/сек`;
  return `${Math.round(v)} Бит/сек`;
}

export class ResearchManager {
  constructor() {
    this.creativeFreeResearch = false;
    this.reset();
  }

  reset() {
    this.unlocked = new Set();
    this.computerModules = new Set();
    this.progress = {}; // { [bpId]: { doneBytes, elapsedSec, paid, consumed: {} } }
  }

  isUnlocked(bpId) { return !bpId || !REGISTRY.has('research', bpId) || this.unlocked.has(bpId); }
  unlock(bpId) { this.unlocked.add(bpId); delete this.progress[bpId]; }
  getNode(bpId) { return REGISTRY.get('research', bpId); }
  hasComputerModule(modKey) { return this.computerModules.has(modKey); }

  getTotalBytes(bpIdOrNode) {
    const node = typeof bpIdOrNode === 'string' ? this.getNode(bpIdOrNode) : bpIdOrNode;
    if (!node) return 60;
    return node.bytes || Math.max(60, Math.round((node.gameHours || 1) * 60));
  }

  /* EXACT_CONSUMED_V2 */
  getProgress(bpId) {
    const p = this.progress?.[bpId];
    const node = this.getNode(bpId);
    const totalB = this.getTotalBytes(node || bpId);
    if (!p) return { doneBytes: 0, elapsedSec: 0, paid: false, consumed: {} };
    let doneB = Number(p.doneBytes);
    if (!Number.isFinite(doneB)) {
      const oldTotalSec = Math.max(1, (node?.gameHours || 1) * 3600);
      doneB = ((Number(p.elapsedSec) || 0) / oldTotalSec) * totalB;
    }
    const clampedB = Math.max(0, Math.min(totalB, doneB));
    let consumed = p.consumed;
    if (!consumed && node?.cost) {
      consumed = {};
      const frac = clampedB / Math.max(1, totalB);
      for (const [id, fullAmt] of Object.entries(node.cost)) {
        const isDisc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
        consumed[id] = isDisc ? Math.min(fullAmt, Math.floor(fullAmt * frac + 1e-6)) : Number((fullAmt * frac).toFixed(5));
      }
    }
    return {
      doneBytes: clampedB,
      elapsedSec: Math.max(0, Number(p.elapsedSec) || 0),
      paid: Boolean(p.paid),
      consumed: { ...(consumed || {}) },
    };
  }

  getRemainingCost(bpId) {
    const node = this.getNode(bpId);
    if (!node || this.unlocked.has(bpId)) return {};
    const prog = this.getProgress(bpId);
    const out = {};
    for (const [id, fullAmt] of Object.entries(node.cost || {})) {
      const isDisc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
      const paid = prog.consumed[id] || 0;
      const rem = isDisc ? Math.max(0, Math.round(fullAmt - paid)) : Math.max(0, Number((fullAmt - paid).toFixed(4)));
      if (rem > (isDisc ? 0 : 0.0005)) out[id] = rem;
    }
    return out;
  }

  setProgress(bpId, elapsedSec, paid = true) {
    if (!bpId || this.unlocked.has(bpId)) return;
    const prev = this.getProgress(bpId);
    const totalB = this.getTotalBytes(bpId);
    const doneBytes = Math.min(totalB, Math.max(prev.doneBytes, elapsedSec / 60));
    this.progress[bpId] = { doneBytes: Number(doneBytes.toFixed(3)), elapsedSec: Math.max(0, Number(elapsedSec) || 0), paid: Boolean(paid), consumed: prev.consumed || {} };
  }

  setDoneBytes(bpId, doneBytes, paid = false, consumed = null) {
    if (!bpId || this.unlocked.has(bpId)) return;
    const prev = this.getProgress(bpId);
    const totalB = this.getTotalBytes(bpId);
    const clamped = Math.max(0, Math.min(totalB, Number(doneBytes) || 0));
    this.progress[bpId] = {
      doneBytes: Number(clamped.toFixed(3)),
      elapsedSec: Math.round(clamped * 60),
      paid: Boolean(paid),
      consumed: consumed ? { ...consumed } : (prev.consumed || {}),
    };
  }

  getProgressPct(bpId) {
    if (this.unlocked.has(bpId)) return 100;
    const totalB = this.getTotalBytes(bpId);
    return Math.min(99, Math.floor((this.getProgress(bpId).doneBytes / Math.max(1, totalB)) * 100));
  }

  getRemainingBytes(bpId) {
    if (this.unlocked.has(bpId)) return 0;
    return Math.max(0, Number((this.getTotalBytes(bpId) - this.getProgress(bpId).doneBytes).toFixed(3)));
  }

  getRemainingSeconds(bpId, effectiveHz = 1) {
    const remB = this.getRemainingBytes(bpId);
    if (remB <= 0.001) return 0;
    return Math.max(10, Math.round((remB / Math.max(0.1, effectiveHz)) * 60));
  }

  // Суммарные запасы ресурсов во всех Исследовательских капсулах базы
  getCapsuleStockMap(capsules = []) {
    const stock = {};
    for (const cap of capsules) {
      for (const obj of Object.values(cap.slots || {})) {
        if (!obj || obj.amount <= 0.0001) continue;
        stock[obj.id] = Number(((stock[obj.id] || 0) + obj.amount).toFixed(4));
      }
      if ((cap.capsuleFluidLiters || 0) > 0.001 && cap.capsuleFluidType && cap.capsuleFluidType !== 'none') {
        const fid = cap.capsuleFluidType === 'crude_oil' ? 'crude_oil' : cap.capsuleFluidType === 'fuel' ? 'fuel' : null;
        if (fid) stock[fid] = Number(((stock[fid] || 0) + cap.capsuleFluidLiters).toFixed(4));
      }
    }
    return stock;
  }

  consumeFromCapsules(capsules, itemId, amount) {
    let left = Number(amount.toFixed(5));
    if (left <= 0.00001) return 0;
    let taken = 0;
    for (const cap of capsules) {
      if (left <= 0.00001) break;
      for (const [k, obj] of Object.entries(cap.slots || {})) {
        if (left <= 0.00001) break;
        if (!obj || obj.id !== itemId || obj.amount <= 0.00001) continue;
        const take = Math.min(obj.amount, left);
        obj.amount = Number((obj.amount - take).toFixed(5));
        if (obj.amount <= 0.0001) delete cap.slots[k];
        taken += take; left -= take;
      }
      if (left > 0.00001 && (itemId === 'crude_oil' || itemId === 'fuel') && cap.capsuleFluidType === itemId && (cap.capsuleFluidLiters || 0) > 0.001) {
        const take = Math.min(cap.capsuleFluidLiters, left);
        cap.capsuleFluidLiters = Number(Math.max(0, cap.capsuleFluidLiters - take).toFixed(4));
        if (cap.capsuleFluidLiters <= 0.001) { cap.capsuleFluidLiters = 0; cap.capsuleFluidType = 'none'; }
        taken += take; left -= take;
      }
    }
    return Number(taken.toFixed(5));
  }

  /**
   * Постепенно и пропорционально уничтожает ресурсы в Исследовательской капсуле
   * за `wantBytes` байт. При нехватке любого ресурса возвращает { paused: true, missingId } без потери прогресса.
   */
  /* ADVANCE_STEP_V2 */
  advanceComputerResearchStep(bpId, wantBytes, capsules = []) {
    const node = this.getNode(bpId);
    if (!node || this.unlocked.has(bpId)) return { advancedBytes: 0, finished: true, paused: false, missingId: null };

    const totalB = this.getTotalBytes(node);
    const prog = this.getProgress(bpId);
    const remB = Math.max(0, totalB - prog.doneBytes);
    const stepB = Math.min(remB, Math.max(0, wantBytes));

    if (this.creativeFreeResearch) {
      const nextDone = Math.min(totalB, prog.doneBytes + stepB);
      if (nextDone >= totalB - 0.05) { this.unlock(bpId); return { advancedBytes: stepB, finished: true, paused: false, missingId: null }; }
      this.setDoneBytes(bpId, nextDone, true, prog.consumed);
      return { advancedBytes: stepB, finished: false, paused: false, missingId: null };
    }

    const cost = node.cost || {};
    const consumed = { ...(prog.consumed || {}) };
    const remCost = this.getRemainingCost(bpId);
    const hasUnpaid = Object.keys(remCost).length > 0;

    if (!capsules.length && hasUnpaid) {
      return { advancedBytes: 0, finished: false, paused: true, missingId: '__no_capsule__' };
    }

    if (remB <= 0.05 && !hasUnpaid) {
      this.unlock(bpId);
      return { advancedBytes: remB, finished: true, paused: false, missingId: null };
    }

    const stock = this.getCapsuleStockMap(capsules);
    let maxAllowedB = stepB;
    let missingId = null;

    for (const [id, totalNeed] of Object.entries(cost)) {
      if (totalNeed <= 0) continue;
      const isDisc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
      const paid = Math.min(totalNeed, consumed[id] || 0);
      const unpaid = Math.max(0, totalNeed - paid);
      if (unpaid <= (isDisc ? 0 : 0.0001)) continue;

      const avail = stock[id] || 0;
      const targetNextB = prog.doneBytes + stepB;
      const wantAtEnd = targetNextB >= totalB - 0.05;
      const targetPaid = isDisc
        ? (wantAtEnd ? totalNeed : Math.min(totalNeed, Math.floor((totalNeed * targetNextB) / totalB + 1e-6)))
        : (wantAtEnd ? totalNeed : Math.min(totalNeed, (totalNeed * targetNextB) / totalB));
      const needNow = Math.max(0, targetPaid - paid);

      if (isDisc) {
        if (needNow > avail + 1e-6) {
          const maxPaid = Math.min(totalNeed, paid + Math.floor(avail + 1e-6));
          // Можно дойти вплоть до следующего целого порога (но не завершить, если maxPaid < totalNeed)
          const maxBytePos = maxPaid >= totalNeed ? totalB : Math.max(prog.doneBytes, ((maxPaid + 0.999) / totalNeed) * totalB);
          const allowB = Math.max(0, Math.min(stepB, maxBytePos - prog.doneBytes - (maxPaid < totalNeed ? 0.05 : 0)));
          if (allowB < maxAllowedB) { maxAllowedB = allowB; missingId = id; }
        }
      } else if (avail + 0.0001 < needNow) {
        const allowPaid = paid + avail;
        const maxBytePos = (allowPaid / totalNeed) * totalB;
        const allowB = Math.max(0, Math.min(stepB, maxBytePos - prog.doneBytes));
        if (allowB < maxAllowedB) { maxAllowedB = allowB; missingId = id; }
      }
    }

    const actualB = Number(Math.max(0, maxAllowedB).toFixed(4));
    const finishing = (prog.doneBytes + actualB >= totalB - 0.05) && !missingId;
    if (actualB <= 0.0001 && !finishing) {
      return { advancedBytes: 0, finished: false, paused: true, missingId };
    }

    const nextDone = finishing ? totalB : Math.min(totalB, prog.doneBytes + actualB);
    for (const [id, totalNeed] of Object.entries(cost)) {
      if (totalNeed <= 0) continue;
      const isDisc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
      const paid = Math.min(totalNeed, consumed[id] || 0);
      const targetPaid = isDisc
        ? (finishing ? totalNeed : Math.min(totalNeed, Math.floor((totalNeed * nextDone) / totalB + 1e-6)))
        : (finishing ? totalNeed : Math.min(totalNeed, (totalNeed * nextDone) / totalB));
      const toSpend = Math.max(0, targetPaid - paid);
      if (toSpend > (isDisc ? 0 : 0.0001)) {
        const spent = this.consumeFromCapsules(capsules, id, isDisc ? Math.round(toSpend) : toSpend);
        consumed[id] = Number(Math.min(totalNeed, paid + spent).toFixed(5));
      }
    }

    if (finishing) {
      this.unlock(bpId);
      return { advancedBytes: Math.max(actualB, remB), finished: true, paused: false, missingId: null };
    }

    this.setDoneBytes(bpId, nextDone, false, consumed);
    const wasPaused = Boolean(missingId) && actualB < stepB - 0.01;
    return { advancedBytes: actualB, finished: false, paused: wasPaused, missingId: wasPaused ? missingId : null };
  }

  installComputerModule(modKey, inventory) {
    const meta = COMPUTER_MODULE_ORDER.find(m => m.key === modKey);
    if (!meta) return { ok: false, error: 'Неизвестный модуль.' };
    if (this.computerModules.has(modKey)) return { ok: false, error: 'Модуль уже установлен.' };
    if (meta.prereq && !this.computerModules.has(meta.prereq)) return { ok: false, error: 'Сначала установите предыдущую ступень!' };
    if (!inventory.consumeAmount(modKey, 1, true)) return { ok: false, error: 'Нужен 1 шт в инвентаре.' };
    this.computerModules.add(modKey);
    return { ok: true, label: meta.label };
  }

  getAutoResearchEfficiency() {
    if (this.unlocked.has('bp_auto_research_4')) return 0.90;
    if (this.unlocked.has('bp_auto_research_3')) return 0.70;
    if (this.unlocked.has('bp_auto_research_2')) return 0.45;
    if (this.unlocked.has('bp_auto_research_1')) return 0.20;
    return 0;
  }

  getTableOfferings(tableLevel, nearbyKindsSet) {
    const isAiCore = tableLevel >= 4;
    const isComputer = tableLevel === 3;
    const tierNodes = REGISTRY.list('research').filter(n => {
      if (isAiCore) return Boolean(n.requiresAiCore);
      if (isComputer) return (n.tableLevel || 1) >= 2 && !n.requiresAiCore;
      return (n.tableLevel || 1) <= tableLevel && !n.requiresAiCore;
    });
    const rem = tierNodes.filter(n => !this.unlocked.has(n.id));
    if (!rem.length) {
      const hint = isAiCore
        ? 'Все пост-индустриальные ИИ-технологии изучены!'
        : isComputer
          ? 'Все компьютерные технологии изучены! Постройте ИИ-Ядро для пост-индустриальной эпохи.'
          : 'Все ручные чертежи изучены! Постройте Исслед. компьютер + Исслед. капсулу (1 Бит/сек → 10+ Бит/сек).';
      return { allCompleted: true, nextStationHint: hint, entries: [] };
    }
    const seen = new Set(), entries = [];
    for (const node of rem) {
      const br = node.branch || node.id;
      if (seen.has(br)) continue;
      if (!(node.prereqs || []).every(p => !REGISTRY.has('research', p) || this.unlocked.has(p))) continue;
      seen.add(br);
      entries.push({ node, nearbyOk: !node.requiredNearby || nearbyKindsSet.has(node.requiredNearby) });
    }
    return { allCompleted: false, nextStationHint: '', entries };
  }
}