// BOT_TELEMETRY_V3
import { REGISTRY } from '../../registry.js';
import { CATALOG } from '../../config.js';

const TIME_KEYS = ['gather', 'move', 'craft', 'build', 'research', 'sleep', 'combat', 'idle'];
const TIME_LABELS = {
  gather: 'Добыча',
  move: 'Ходьба',
  craft: 'Крафт',
  build: 'Стройка',
  research: 'Исслед.',
  sleep: 'Сон/Еда',
  combat: 'Бой',
  idle: 'Простой',
};

const DEBUFF_LABELS = {
  overload: 'Перегруз',
  wet: 'Намокание',
  freezing: 'Замерзание',
  overheating: 'Перегрев',
  burn: 'Огонь',
  suffocation: 'Удушье',
  cryoBurn: 'Крио-ожог',
  acid: 'Кислота',
  toxicity: 'Токсичность',
  radiation: 'Радиация',
  anoxia: 'Без O₂',
  hoseBreak: 'Пробой шланга O₂',
  lidBurst: 'Лопнули консервы',
};

const r2 = (v) => Number((Number(v) || 0).toFixed(2));
const r3 = (v) => Number((Number(v) || 0).toFixed(3));

function createEmptyBucket(startHours = 8, startDay = 1) {
  return {
    startHours,
    startDay,
    timeHours: { gather: 0, move: 0, craft: 0, build: 0, research: 0, sleep: 0, combat: 0, idle: 0 },
    gathered: {},
    spent: {},
    spoiled: {},
    bottleneckHours: {},
    built: {},
    crafted: {},
    smelted: {},
    kills: {},
    deaths: [],
    debuffHours: {},
    events: {},
    overloadEvents: 0,
    powerShortageHours: 0,
    peakDemandEu: 0,
    peakGenEu: 0,
    peakHz: 0,
    actionCounts: {},
    actionLabels: {},
    repeatStreaks: {},
    stalls: {},
    lastGoalNote: '',
  };
}

// Накопление БЕЗ округления на каждом микро-тике (иначе шаги 0.05с обнуляются, а 0.20с раздуваются ×1.5!)
function addMap(map, key, val) {
  if (!key || !Number.isFinite(val) || val <= 0) return;
  map[key] = (map[key] || 0) + val;
}

function roundMap(map) {
  const out = {};
  for (const [k, v] of Object.entries(map || {})) if (v > 0.0005) out[k] = r2(v);
  return out;
}

function itemLabel(id) { return CATALOG[id]?.name || id; }
function itemUnit(id) { return CATALOG[id]?.unit || 'шт'; }

function fmtDurHours(h) {
  const hrs = Math.max(0, Number(h) || 0);
  if (hrs >= 48) return `${(hrs / 24).toFixed(1)} сут (${hrs.toFixed(1)} ч)`;
  if (hrs >= 1) return `${Math.floor(hrs)} ч ${Math.round((hrs % 1) * 60)} мин`;
  return `${Math.max(1, Math.round(hrs * 60))} мин`;
}

function collectStockMap(inventory, structures) {
  const stock = {};
  const scanObj = (obj) => {
    if (!obj || obj.amount <= 0) return;
    const def = CATALOG[obj.id];
    if (!def) return;
    if (def.isFreezeCapsule && obj.capsuleSlots) {
      for (const sub of Object.values(obj.capsuleSlots)) scanObj(sub);
      return;
    }
    addMap(stock, obj.id, obj.amount);
  };
  for (const obj of Object.values(inventory?.slots || {})) scanObj(obj);
  for (const st of (structures?.structures || [])) {
    if (!st?.built) continue;
    for (const obj of Object.values(st.slots || {})) scanObj(obj);
    if (st.hopper) {
      for (const [k, v] of Object.entries(st.hopper)) if (v > 0.01) addMap(stock, k, v);
    }
  }
  return stock;
}

function buildTimeBreakdown(timeHours) {
  const total = TIME_KEYS.reduce((a, k) => a + (timeHours[k] || 0), 0);
  const out = {};
  let topKey = 'idle', topVal = -1;
  for (const k of TIME_KEYS) {
    const raw = timeHours[k] || 0;
    const pct = total > 0.0001 ? Math.round((raw / total) * 100) : 0;
    out[k] = { hours: r2(raw), pct, label: TIME_LABELS[k] };
    if (raw > topVal) { topVal = raw; topKey = k; }
  }
  return { totalHours: r2(total), topKey, topLabel: TIME_LABELS[topKey], topPct: out[topKey].pct, items: out };
}

function analyzeResources(bucket, stockMap) {
  const ids = new Set([
    ...Object.keys(bucket.gathered),
    ...Object.keys(bucket.spent),
    ...Object.keys(bucket.spoiled),
    ...Object.keys(bucket.bottleneckHours),
  ]);
  const rows = [], deficits = [], surpluses = [];
  for (const id of ids) {
    const g = r2(bucket.gathered[id]);
    const s = r2(bucket.spent[id]);
    const sp = r2(bucket.spoiled[id]);
    const bh = r2(bucket.bottleneckHours[id]);
    const st = r2(stockMap[id]);
    if (g < 0.05 && s < 0.05 && sp < 0.05 && bh < 0.1) continue;

    let status = 'normal';
    const isDeficit = bh >= 1.2 || (s > 0 && st < Math.max(0.25, s * 0.25) && g <= s * 1.15);
    const isSurplus = !isDeficit && ((st >= 12 && st >= Math.max(1, s) * 2.5) || (g >= 8 && s <= g * 0.25 && st >= 6));
    if (isDeficit) status = 'deficit';
    else if (isSurplus) status = 'surplus';

    const row = { id, name: itemLabel(id), unit: itemUnit(id), gathered: g, spent: s, spoiled: sp, stock: st, bottleneckH: bh, status };
    rows.push(row);
    if (status === 'deficit') deficits.push(row);
    else if (status === 'surplus') surpluses.push(row);
  }
  rows.sort((a, b) => (b.spent + b.gathered) - (a.spent + a.gathered));
  deficits.sort((a, b) => b.bottleneckH - a.bottleneckH || b.spent - a.spent);
  surpluses.sort((a, b) => (b.stock - b.spent) - (a.stock - a.spent));
  return { rows, deficits, surpluses };
}

function buildConclusions(tb, resInfo, bucket, isTier = false) {
  const notes = [];
  if (tb.totalHours > 0.2 && tb.topPct >= 38) {
    notes.push(`Основная трата времени — ${tb.topLabel.toLowerCase()} (${tb.topPct}%, ${fmtDurHours(tb.items[tb.topKey].hours)}).`);
  }
  if (resInfo.deficits.length) {
    const topD = resInfo.deficits.slice(0, 2).map(r => `${r.name}${r.bottleneckH >= 0.5 ? ` (${r.bottleneckH} ч)` : ` (ост. ${r.stock} ${r.unit})`}`).join(', ');
    notes.push(`Дефицит: ${topD}.`);
  }
  if (resInfo.surpluses.length) {
    const topS = resInfo.surpluses.slice(0, 2).map(r => `${r.name} (ост. ${r.stock} ${r.unit})`).join(', ');
    notes.push(`Избыток: ${topS}.`);
  }
  if (bucket.deaths.length > 0) notes.push(`Смертей: ${bucket.deaths.length} (${bucket.deaths[bucket.deaths.length - 1].reason}).`);
  if (bucket.overloadEvents >= (isTier ? 6 : 2)) notes.push(`Перегруз возникал ${bucket.overloadEvents} раз — стоит раньше делать рюкзак/ящик.`);
  if (bucket.powerShortageHours >= 0.5) notes.push(`Нехватка энергии EU длилась ${fmtDurHours(bucket.powerShortageHours)}.`);
  const spoiledTotal = Object.values(bucket.spoiled).reduce((a, b) => a + b, 0);
  if (spoiledTotal >= (isTier ? 1.5 : 0.4)) notes.push(`Испортилось еды/био: ${spoiledTotal.toFixed(2)} ед.`);
  if (!notes.length) notes.push('Прогресс идёт ровно, явных перекосов не обнаружено.');
  return notes;
}

function buildRealisticBalanceAdvice(tb, resInfo, bucket, isTier = false) {
  const tips = [];
  const reasons = (bucket.deaths || []).map(d => String(d.reason || '').toLowerCase()).join(' | ');
  const dCount = (bucket.deaths || []).length;
  const dh = bucket.debuffHours || {};

  if (/переохлажд|холод|крио/.test(reasons) || (dh.freezing || 0) >= (isTier ? 6 : 2)) {
    tips.push('Холод/намокание: проверьте DRY_BASE_PCT_PER_HR, THERMAL_SPEED_MULT_AT_100, coldComfortBonus базовой одежды и coolSlowFactor палатки.');
  }
  if (/теплов|перегрев|сгорели/.test(reasons) || (dh.overheating || 0) >= (isTier ? 6 : 2)) {
    tips.push('Жара: скорректируйте heatComfortBonus летней одежды и охлаждение костюма.');
  }
  if (/задохн|кислород|удушь/.test(reasons) || (dh.anoxia || 0) >= 2 || (dh.hoseBreak || 0) >= 0.5) {
    tips.push('Дыхание/O₂: проверьте OXYGEN.TANK_HOURS_BASE, SPRINT_MULT и HOSE_BREAK_CHANCE.');
  }
  if (/бою|погибли в бою/.test(reasons) || (dCount > 0 && tb.items.combat.pct >= 12)) {
    tips.push('Бой: проверьте скорости/урон врагов в Лесу относительно игрока (12 км/ч бег) и безопасный радиус спавна.');
  }
  if (/токсич|кислот|лучев|радиац/.test(reasons) || (dh.toxicity || 0) >= 4 || (dh.acid || 0) >= 4 || (dh.radiation || 0) >= 4) {
    tips.push('Хим./рад. угрозы: настройте сопротивления фильтров/костюмов и градиент на границе биома.');
  }
  if (/истощен|голод/.test(reasons)) {
    tips.push('Питание: проверьте HUNGER_RATES_HR (особенно freezingExtra и walk) и доступность еды в стартовом биоме.');
  }
  if (/жажд|обезвож/.test(reasons)) {
    tips.push('Вода: проверьте THIRST_RATES_HR и распределение мелких пресных водоёмов.');
  }
  if (bucket.overloadEvents >= (isTier ? 6 : 2)) {
    tips.push('Перегруз: проверьте BASE_CARRY_KG и массу базовых стройматериалов.');
  }
  if (bucket.powerShortageHours >= 0.5) {
    tips.push('Энергетика EU: сбалансируйте выработку панелей/генераторов и ёмкость АКБ.');
  }
  if (!tips.length) tips.push('Серьёзных перекосов баланса по смертям и расходу ресурсов не выявлено.');
  return tips;
}

function buildGameAudit(bucket, unlockedSet, currentTier = 1, skippedOptional = []) {
  const counts = bucket.actionCounts || {};
  const labels = bucket.actionLabels || {};
  const streaks = bucket.repeatStreaks || {};
  const stalls = bucket.stalls || {};

  const topActions = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([key, count]) => ({ key, label: labels[key] || key, count, maxStreak: streaks[key] || 1 }));
  const grindFlags = topActions.filter(a => a.count >= 25 || a.maxStreak >= 8);
  const totalActions = Object.values(counts).reduce((a, b) => a + b, 0);

  const builtSet = new Set(Object.keys(bucket.built || {}));
  const craftedSet = new Set(Object.keys(bucket.crafted || {}));
  const unusedStructures = [];
  const unusedRecipes = [];
  if (unlockedSet) {
    for (const stDef of REGISTRY.list('structures')) {
      if (stDef.hiddenInBuildMenu) continue;
      if ((!stDef.blueprintId || unlockedSet.has(stDef.blueprintId)) && !builtSet.has(stDef.kind)) unusedStructures.push(stDef.name);
    }
    for (const r of REGISTRY.list('recipes')) {
      if (r.station === 'processor' || r.station === 'molecular') continue;
      if ((!r.blueprintId || unlockedSet.has(r.blueprintId)) && !craftedSet.has(r.output)) {
        const nm = CATALOG[r.output]?.name || r.output;
        if (!unusedRecipes.includes(nm)) unusedRecipes.push(nm);
      }
    }
  }

  const missingIdeas = [];
  if (Object.keys(stalls).length > 0) {
    missingIdeas.push(`Зафиксированы циклы/застревания (${Object.keys(stalls).length}): ${Object.entries(stalls).map(([k, v]) => `${k} ×${v}`).join(', ')}.`);
  }
  return {
    totalActions,
    topActions,
    grindFlags,
    unusedStructures: unusedStructures.slice(0, 20),
    unusedRecipes: unusedRecipes.slice(0, 24),
    skippedOptional: (skippedOptional || []).slice(0, 80),
    missingIdeas,
    stalls: { ...stalls },
    tier: currentTier,
  };
}

export class BotTelemetry {
  constructor() { this.reset(); }

  reset(startHours = 8, startDay = 1) {
    this.profile = 'optimal';
    this.runStartHours = startHours;
    this.runStartDay = startDay;
    this.startedMidGame = false;
    this.stepBucket = createEmptyBucket(startHours, startDay);
    this.tierBucket = createEmptyBucket(startHours, startDay);
    this.totalBucket = createEmptyBucket(startHours, startDay);
    this.currentTier = 1;
    this.stepLogs = [];
    this.tierLogs = [];
    this.deathLogs = [];
    this.recordedTiers = new Set();
    this.deadlockNote = '';
    this._wasOverloaded = false;
    this._lastDeathHours = startHours;
    this._lastActKey = '';
    this._curActStreak = 0;
    this._lastUnlockedSet = null;
    this._lastSkippedOptional = [];
  }

  syncResearchSnapshot(research, maxTier = 6) {
    if (!research?.unlocked) return;
    this._lastUnlockedSet = new Set(research.unlocked);
    const lim = Math.max(1, Math.min(6, maxTier || 6));
    this._lastSkippedOptional = REGISTRY.list('research')
      .filter(n => !n.requiresAiCore && (n.tier || 1) <= lim && !research.isUnlocked(n.id))
      .map(n => ({ id: n.id, name: n.name, tier: n.tier || 1, branch: n.branch || '' }));
  }

  recordAction(act, rawKey = null) {
    if (!act) return;
    const key = rawKey || `${act.kind}:${act.itemId || act.structKind || act.recipeId || act.bpId || act.reason || ''}`;
    const label = act.reason || key;
    if (key === this._lastActKey) this._curActStreak++;
    else { this._lastActKey = key; this._curActStreak = 1; }
    for (const b of this.scopes()) {
      b.actionCounts[key] = (b.actionCounts[key] || 0) + 1;
      b.actionLabels[key] = label;
      b.repeatStreaks[key] = Math.max(b.repeatStreaks[key] || 0, this._curActStreak);
    }
  }

  recordStall(label) {
    for (const b of this.scopes()) b.stalls[label] = (b.stalls[label] || 0) + 1;
  }

  scopes() { return [this.stepBucket, this.tierBucket, this.totalBucket]; }

  recordTime(activity, gameHours) {
    if (!Number.isFinite(gameHours) || gameHours <= 0) return;
    const key = TIME_KEYS.includes(activity) ? activity : 'idle';
    for (const b of this.scopes()) addMap(b.timeHours, key, gameHours);
  }

  recordGathered(itemId, amount) { for (const b of this.scopes()) addMap(b.gathered, itemId, amount); }
  recordSpent(itemId, amount) { for (const b of this.scopes()) addMap(b.spent, itemId, amount); }
  recordSpoiled(itemId, amount) { for (const b of this.scopes()) addMap(b.spoiled, itemId, amount); }
  recordBottleneck(itemId, gameHours) { for (const b of this.scopes()) addMap(b.bottleneckHours, itemId, gameHours); }
  recordBuilt(structKind, count = 1) { for (const b of this.scopes()) addMap(b.built, structKind, count); }
  recordCrafted(itemId, amount = 1) { for (const b of this.scopes()) addMap(b.crafted, itemId, amount); }
  recordSmelted(itemId, amount) { for (const b of this.scopes()) addMap(b.smelted, itemId, amount); }
  recordKill(entityName) { for (const b of this.scopes()) addMap(b.kills, entityName, 1); }

  recordDeath({ day, clock, biome, x, y, reason }) {
    const entry = { day, clock, biome, x: Math.round(x), y: Math.round(y), reason: reason || 'неизвестно' };
    for (const b of this.scopes()) b.deaths.push(entry);
  }

  commitDeathLog({ time, world, structures, inventory, research, biome, x, y, reason, activity, vitals, respawnName, respawnX, respawnY }) {
    const nowH = time.totalGameHours;
    const survivedH = r2(Math.max(0, nowH - (this._lastDeathHours ?? this.runStartHours)));
    this._lastDeathHours = nowH;
    const entry = {
      num: this.deathLogs.length + 1,
      day: time.day,
      clock: time.getFormattedClock(),
      season: time.getSeason()?.name || '',
      tier: this.currentTier,
      biome: biome || 'Поляна',
      x: Math.round(x),
      y: Math.round(y),
      reason: reason || 'неизвестно',
      activity: activity || 'неизвестно',
      survivedHours: survivedH,
      vitals: vitals || {},
      respawnName: respawnName || 'Стартовая точка',
      respawnX: Math.round(respawnX ?? 0),
      respawnY: Math.round(respawnY ?? 0),
      unlockedCount: research?.unlocked?.size || 0,
    };
    this.deathLogs.push(entry);
    this.commitStepLog({
      kind: 'death',
      title: `СМЕРТЬ #${entry.num}: ${entry.reason}`,
      tier: this.currentTier,
      time, world, structures, inventory, research,
      note: `Биом: ${entry.biome} (${entry.x}, ${entry.y}) • Занятие: ${entry.activity} • Возрождение: ${entry.respawnName} (шок 12 ч).`,
    });
    return entry;
  }

  recordEvent(key, count = 1) { for (const b of this.scopes()) addMap(b.events, key, count); }

  sampleEnvironment(player, inventory, powerGrid, gameHours, currentHz = 0) {
    if (!player || gameHours <= 0) return;
    const ov = inventory?.getOverloadInfo?.();
    const isOv = Boolean(ov && ov.zone !== 'normal');
    if (isOv && !this._wasOverloaded) for (const b of this.scopes()) b.overloadEvents++;
    this._wasOverloaded = isOv;

    const addDeb = (k, cond) => { if (cond) for (const b of this.scopes()) addMap(b.debuffHours, k, gameHours); };
    addDeb('overload', isOv);
    addDeb('wet', (player.wetness || 0) > 15);
    addDeb('freezing', (player.freezing || 0) > 5);
    addDeb('overheating', (player.overheating || 0) > 5);
    addDeb('burn', (player.burningTimer || 0) > 0);
    addDeb('suffocation', (player.suffocation || 0) > 5);
    addDeb('cryoBurn', (player.cryoBurn || 0) > 5);
    addDeb('acid', (player.acid || 0) > 1);
    addDeb('toxicity', (player.toxicity || 0) > 1);
    addDeb('radiation', (player.radiation || 0) > 2);
    addDeb('anoxia', Boolean(player.inAnoxicZone));
    addDeb('hoseBreak', Boolean(player.o2HoseDamaged));

    if (currentHz > 0) for (const b of this.scopes()) b.peakHz = Math.max(b.peakHz || 0, currentHz);
    if (player._lastGridSample) {
      const maxDem = player._lastGridSample.demand || 0;
      const maxGen = player._lastGridSample.gen || 0;
      const shortage = Boolean(player._lastGridSample.shortage);
      for (const b of this.scopes()) {
        b.peakDemandEu = Math.max(b.peakDemandEu || 0, maxDem);
        b.peakGenEu = Math.max(b.peakGenEu || 0, maxGen);
        if (shortage) b.powerShortageHours = (b.powerShortageHours || 0) + gameHours;
      }
    }
  }

  commitStepLog({ kind = 'research', title, researchId = null, tier = 1, time, world, structures, inventory, research, note = '' }) {
    const nowH = time.totalGameHours;
    const elapsedH = r2(Math.max(0, nowH - this.stepBucket.startHours));
    const stockMap = collectStockMap(inventory, structures);
    const tb = buildTimeBreakdown(this.stepBucket.timeHours);
    const resInfo = analyzeResources(this.stepBucket, stockMap);
    const conclusions = buildConclusions(tb, resInfo, this.stepBucket, false);
    if (note) conclusions.unshift(note);

    const entry = {
      idx: this.stepLogs.length + 1,
      kind,
      researchId,
      tier,
      title,
      day: time.day,
      clock: time.getFormattedClock(),
      season: time.getSeason()?.name || '',
      elapsedHours: elapsedH,
      totalHoursSinceStart: r2(nowH - this.runStartHours),
      unlockedCount: research?.unlocked?.size || 0,
      totalResearchCount: REGISTRY.list('research').length,
      chunksExplored: world?.chunks?.size || 0,
      timeBreakdown: tb,
      built: roundMap(this.stepBucket.built),
      crafted: roundMap(this.stepBucket.crafted),
      smelted: roundMap(this.stepBucket.smelted),
      kills: roundMap(this.stepBucket.kills),
      deaths: [...this.stepBucket.deaths],
      debuffHours: roundMap(this.stepBucket.debuffHours),
      resources: resInfo.rows.slice(0, 14),
      deficits: resInfo.deficits.slice(0, 6),
      surpluses: resInfo.surpluses.slice(0, 6),
      conclusions,
    };
    this.stepLogs.push(entry);
    this.stepBucket = createEmptyBucket(nowH, time.day);
    return entry;
  }

  commitTierLog({ tier, time, world, structures, powerGrid, research, inventory, requiredIds = null }) {
    if (this.recordedTiers.has(tier)) return null;
    this.recordedTiers.add(tier);
    const nowH = time.totalGameHours;
    const elapsedH = r2(Math.max(0, nowH - this.tierBucket.startHours));
    const stockMap = collectStockMap(inventory, structures);
    const tb = buildTimeBreakdown(this.tierBucket.timeHours);
    const resInfo = analyzeResources(this.tierBucket, stockMap);
    const biomes = new Set();
    for (const ch of (world?.chunks?.values() || [])) biomes.add(ch.biomeId);

    const tierNodes = REGISTRY.list('research').filter(n => !n.requiresAiCore && (n.tier || 1) === tier);
    const reqSet = requiredIds ? new Set(requiredIds) : null;
    const requiredUnlocked = tierNodes
      .filter(n => research?.isUnlocked(n.id) && (!reqSet || reqSet.has(n.id)))
      .map(n => ({ id: n.id, name: n.name }));
    const skippedOptional = tierNodes
      .filter(n => !research?.isUnlocked(n.id))
      .map(n => ({ id: n.id, name: n.name, tier: n.tier || 1, branch: n.branch || '' }));

    const builtStructs = (structures?.structures || []).filter(s => s.built);
    const conclusions = buildConclusions(tb, resInfo, this.tierBucket, true);
    const balanceAdvice = buildRealisticBalanceAdvice(tb, resInfo, this.tierBucket, true);
    const audit = buildGameAudit(this.tierBucket, research?.unlocked, tier, skippedOptional);

    const tierEntry = {
      tier,
      day: time.day,
      clock: time.getFormattedClock(),
      season: time.getSeason()?.name || '',
      elapsedHours: elapsedH,
      elapsedDays: r2(elapsedH / 24),
      totalDaysSinceStart: r2((nowH - this.runStartHours) / 24),
      chunksExplored: world?.chunks?.size || 0,
      biomesDiscovered: biomes.size,
      biomesList: [...biomes],
      unlockedCount: research?.unlocked?.size || 0,
      totalResearchCount: REGISTRY.list('research').length,
      requiredUnlocked,
      skippedOptional,
      structuresNow: builtStructs.length,
      powerPeakGenEu: r2(this.tierBucket.peakGenEu),
      powerPeakDemandEu: r2(this.tierBucket.peakDemandEu),
      powerShortageHours: r2(this.tierBucket.powerShortageHours),
      peakHz: this.tierBucket.peakHz || 0,
      cablesBuilt: (powerGrid?.cables || []).filter(c => c.built).length,
      timeBreakdown: tb,
      built: roundMap(this.tierBucket.built),
      crafted: roundMap(this.tierBucket.crafted),
      smelted: roundMap(this.tierBucket.smelted),
      kills: roundMap(this.tierBucket.kills),
      deaths: [...this.tierBucket.deaths],
      debuffHours: roundMap(this.tierBucket.debuffHours),
      overloadEvents: this.tierBucket.overloadEvents,
      resources: resInfo.rows,
      deficits: resInfo.deficits,
      surpluses: resInfo.surpluses,
      conclusions,
      balanceAdvice,
      audit,
    };
    this.tierLogs.push(tierEntry);
    this.tierBucket = createEmptyBucket(nowH, time.day);
    this.currentTier = tier + 1;
    return tierEntry;
  }

  getSnapshotSummary() {
    return {
      profile: this.profile,
      currentTier: this.currentTier,
      stepCount: this.stepLogs.length,
      tierCount: this.tierLogs.length,
      totalDeaths: this.totalBucket.deaths.length,
      totalKills: Object.values(this.totalBucket.kills).reduce((a, b) => a + b, 0),
    };
  }

  formatMapLine(map, labelFn = itemLabel) {
    const e = Object.entries(map || {});
    if (!e.length) return 'нет';
    return e.sort((a, b) => b[1] - a[1]).map(([k, v]) => `${labelFn(k)} ×${r2(v)}`).join(', ');
  }

  exportMarkdown() {
    const lines = [];
    lines.push(`# Отчёт баланс-бота (${this.profile === 'optimal' ? 'Оптимальный • крит. путь' : 'Новичок'})`);
    lines.push('');
    lines.push(`- Всего мини-логов: **${this.stepLogs.length}**`);
    lines.push(`- Закрыто тиров: **${this.tierLogs.length}**`);
    lines.push(`- Всего смертей: **${this.totalBucket.deaths.length}**`);
    if (this.startedMidGame) lines.push('- *Примечание: прогон начат с уже открытыми технологиями / базой, поэтому счётчик unusedStructures учитывает только построенное в этом прогоне.*');
    lines.push('');

    if (this.tierLogs.length) {
      lines.push('## Большие логи по Тирам');
      lines.push('');
      for (const t of this.tierLogs) {
        lines.push(`### Тир ${t.tier} (крит. путь) завершён — День ${t.day}, ${t.clock} (${t.season})`);
        lines.push(`- Время тира: **${t.elapsedDays} сут** (всего: **${t.totalDaysSinceStart} сут**)`);
        lines.push(`- Разведка: **${t.chunksExplored}** чанков, **${t.biomesDiscovered}** биомов | Структур: **${t.structuresNow}** | Кабели: **${t.cablesBuilt}**`);
        lines.push(`- Энергия пик: **+${t.powerPeakGenEu} / -${t.powerPeakDemandEu} EU/с** | Дефицит EU: **${fmtDurHours(t.powerShortageHours)}** | Пик Гц: **${t.peakHz}**`);
        lines.push(`- Бюджет времени: ${TIME_KEYS.map(k => `${TIME_LABELS[k]} ${t.timeBreakdown.items[k].pct}%`).join(' • ')}`);
        lines.push(`- Построено: ${this.formatMapLine(t.built, k => REGISTRY.get('structures', k)?.name || k)}`);
        lines.push(`- Скрафчено: ${this.formatMapLine(t.crafted)}`);
        lines.push(`- Обязательных изучено (Т${t.tier}): **${t.requiredUnlocked?.length || 0}**${t.requiredUnlocked?.length ? ` (${t.requiredUnlocked.map(x => x.name).join(', ')})` : ''}`);
        lines.push(`- Пропущено необязательных (Т${t.tier}): **${t.skippedOptional?.length || 0}**${t.skippedOptional?.length ? ` (${t.skippedOptional.map(x => x.name).join(', ')})` : ''}`);
        lines.push(`- Убито: ${this.formatMapLine(t.kills, k => k)} | Смертей: **${t.deaths.length}** | Перегрузов: **${t.overloadEvents}**`);
        if (Object.keys(t.debuffHours).length) {
          lines.push(`- Дебаффы (ч): ${Object.entries(t.debuffHours).map(([k, v]) => `${DEBUFF_LABELS[k] || k}: ${r2(v)}`).join(', ')}`);
        }
        lines.push('');
        lines.push('| Ресурс | Добыто | Потрачено | Испортилось | Остаток | Ботлнек (ч) | Статус |');
        lines.push('|---|---:|---:|---:|---:|---:|---|');
        for (const r of t.resources) {
          const st = r.status === 'deficit' ? 'ДЕФИЦИТ' : r.status === 'surplus' ? 'ИЗБЫТОК' : 'норма';
          lines.push(`| ${r.name} (${r.unit}) | ${r.gathered} | ${r.spent} | ${r.spoiled} | ${r.stock} | ${r.bottleneckH} | ${st} |`);
        }
        lines.push('');
        lines.push('**Выводы:**');
        for (const c of t.conclusions) lines.push(`- ${c}`);
        lines.push('');
        if (t.balanceAdvice?.length) {
          lines.push('**Рекомендации по балансу:**');
          for (const a of t.balanceAdvice) lines.push(`- ${a}`);
          lines.push('');
        }
      }
    }

    const totalAudit = buildGameAudit(this.totalBucket, this._lastUnlockedSet, this.currentTier, this._lastSkippedOptional);
    lines.push('## Аудит: обязательное vs необязательное');
    lines.push('');
    lines.push(`- Всего выполнено действий: **${totalAudit.totalActions}**`);
    if (totalAudit.topActions.length) {
      lines.push(`- Частые действия: ${totalAudit.topActions.slice(0, 8).map(a => `${a.label} (×${a.count}, серия ${a.maxStreak})`).join(' • ')}`);
    }
    if (totalAudit.grindFlags.length) {
      lines.push(`- ⚠ Признаки гринда: ${totalAudit.grindFlags.map(a => `${a.label} (×${a.count}, серия ${a.maxStreak})`).join(', ')}`);
    }
    if (totalAudit.skippedOptional.length) {
      lines.push(`- **Не понадобились для прогрессии (можно пересмотреть/сделать обязательными или опциональными):** ${totalAudit.skippedOptional.map(x => `[Т${x.tier}] ${x.name}`).join(', ')}`);
    }
    if (totalAudit.unusedStructures.length) lines.push(`- Открытые, но не строились: ${totalAudit.unusedStructures.join(', ')}`);
    if (totalAudit.unusedRecipes.length) lines.push(`- Открытые, но не крафтились: ${totalAudit.unusedRecipes.join(', ')}`);
    if (totalAudit.missingIdeas.length) {
      for (const m of totalAudit.missingIdeas) lines.push(`- ${m}`);
    }
    lines.push('');

    if (this.deathLogs.length) {
      lines.push('## Логи смертей');
      lines.push('');
      for (const d of this.deathLogs) {
        const v = d.vitals || {};
        const vLine = [
          v.hunger !== undefined && `голод ${Math.round(v.hunger)} ккал`,
          v.thirst !== undefined && `вода ${Math.round(v.thirst)} мл`,
          v.wake !== undefined && `бодр. ${Math.round(v.wake)}%`,
          v.bodyTemp !== undefined && `тело ${v.bodyTemp}°C (улица ${v.ambTemp}°C)`,
          v.freezing > 1 && `замерз. ${Math.round(v.freezing)}%`,
          v.overheating > 1 && `перегр. ${Math.round(v.overheating)}%`,
          v.suffocation > 1 && `удушье ${Math.round(v.suffocation)}%`,
          v.o2Pct !== null && v.o2Pct !== undefined && `O₂ ${v.o2Pct}%${v.hoseDamaged ? ' (УТЕЧКА!)' : ''}`,
          v.loadPct > 100 && `перегруз ${Math.round(v.loadPct)}%`,
        ].filter(Boolean).join(' • ');
        lines.push(`### Смерть #${d.num} [Т${d.tier}] — День ${d.day}, ${d.clock} (${d.season}) — ${d.reason}`);
        lines.push(`- Прожито: **${fmtDurHours(d.survivedHours)}** | Биом: **${d.biome}** (${d.x}, ${d.y}) | Занятие: **${d.activity}**`);
        if (vLine) lines.push(`- Состояние: ${vLine}`);
        lines.push('');
      }
    }

    if (this.stepLogs.length) {
      lines.push('## Мини-логи');
      lines.push('');
      for (const s of this.stepLogs) {
        lines.push(`### #${s.idx} [Т${s.tier}] ${s.title} — День ${s.day}, ${s.clock} (+${fmtDurHours(s.elapsedHours)})`);
        lines.push(`- Время: ${TIME_KEYS.map(k => `${TIME_LABELS[k]} ${s.timeBreakdown.items[k].pct}%`).join(' • ')}`);
        lines.push(`- Построено: ${this.formatMapLine(s.built, k => REGISTRY.get('structures', k)?.name || k)} | Скрафчено: ${this.formatMapLine(s.crafted)}`);
        lines.push(`- Убито: ${this.formatMapLine(s.kills, k => k)} | Смертей: ${s.deaths.length}`);
        lines.push(`- Вывод: ${s.conclusions.join(' ')}`);
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  exportJson() {
    const totalAudit = buildGameAudit(this.totalBucket, this._lastUnlockedSet, this.currentTier, this._lastSkippedOptional);
    return JSON.stringify({
      generatedAt: new Date().toISOString(),
      profile: this.profile,
      startedMidGame: this.startedMidGame,
      summary: this.getSnapshotSummary(),
      tierLogs: this.tierLogs,
      deathLogs: this.deathLogs,
      audit: totalAudit,
      stepLogs: this.stepLogs,
    }, null, 2);
  }
}

export function buildCompareMarkdown(cmp) {
  if (!cmp || (!cmp.optimal && !cmp.novice)) return '';
  const tiers = [...new Set([...(cmp.optimal?.tierLogs || []).map(x => x.tier), ...(cmp.novice?.tierLogs || []).map(x => x.tier)])].sort((a, b) => a - b);
  if (!tiers.length) return '';
  const lines = ['## Сравнение: Оптимальный vs Новичок', '', '| Тир | Оптимальный (дни / смерти / перегр.) | Новичок (дни / смерти / перегр.) |', '|---|---|---|'];
  const f = x => x ? `${x.elapsedDays} дн. / ${x.deaths.length} / ${x.overloadEvents}` : '—';
  for (const t of tiers) {
    const o = (cmp.optimal?.tierLogs || []).find(x => x.tier === t);
    const n = (cmp.novice?.tierLogs || []).find(x => x.tier === t);
    lines.push(`| Тир ${t} | ${f(o)} | ${f(n)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

export { TIME_KEYS, TIME_LABELS, DEBUFF_LABELS, fmtDurHours, itemLabel };