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

function addMap(map, key, val) {
  if (!key || !Number.isFinite(val) || val <= 0) return;
  map[key] = Number(((map[key] || 0) + val).toFixed(3));
}

function itemLabel(id) {
  return CATALOG[id]?.name || id;
}

function itemUnit(id) {
  return CATALOG[id]?.unit || 'шт';
}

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
    const v = Number((timeHours[k] || 0).toFixed(2));
    const pct = total > 0.001 ? Math.round((v / total) * 100) : 0;
    out[k] = { hours: v, pct, label: TIME_LABELS[k] };
    if (v > topVal) { topVal = v; topKey = k; }
  }
  return { totalHours: Number(total.toFixed(2)), topKey, topLabel: TIME_LABELS[topKey], topPct: out[topKey].pct, items: out };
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
    const g = Number((bucket.gathered[id] || 0).toFixed(2));
    const s = Number((bucket.spent[id] || 0).toFixed(2));
    const sp = Number((bucket.spoiled[id] || 0).toFixed(2));
    const bh = Number((bucket.bottleneckHours[id] || 0).toFixed(2));
    const st = Number((stockMap[id] || 0).toFixed(2));
    if (g < 0.05 && s < 0.05 && sp < 0.05 && bh < 0.1) continue;

    let status = 'normal';
    const isDeficit = bh >= 1.2 || (s > 0 && st < Math.max(0.25, s * 0.25) && g <= s * 1.15);
    const isSurplus = !isDeficit && (
      (st >= 12 && st >= Math.max(1, s) * 2.5) ||
      (g >= 8 && s <= g * 0.25 && st >= 6)
    );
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
  if (bucket.deaths.length > 0) {
    notes.push(`Смертей: ${bucket.deaths.length} (${bucket.deaths[bucket.deaths.length - 1].reason}).`);
  }
  if (bucket.overloadEvents >= (isTier ? 6 : 2)) {
    notes.push(`Перегруз возникал ${bucket.overloadEvents} раз — вероятно, не хватает рюкзака/сундука.`);
  }
  if (bucket.powerShortageHours >= 0.5) {
    notes.push(`Нехватка энергии EU длилась ${fmtDurHours(bucket.powerShortageHours)}.`);
  }
  const spoiledTotal = Object.values(bucket.spoiled).reduce((a, b) => a + b, 0);
  if (spoiledTotal >= (isTier ? 1.5 : 0.4)) {
    notes.push(`Испортилось еды/био: ${spoiledTotal.toFixed(2)} ед. — нужен холодильник/консервы.`);
  }
  if (!notes.length) notes.push('Прогресс идёт ровно, явных перекосов не обнаружено.');
  return notes;
}

function buildRealisticBalanceAdvice(tb, resInfo, bucket, isTier = false) {
  const tips = [];
  const reasons = (bucket.deaths || []).map(d => String(d.reason || '').toLowerCase()).join(' | ');
  const dCount = (bucket.deaths || []).length;
  const dh = bucket.debuffHours || {};

  if (/переохлажд|холод|крио/.test(reasons) || (dh.freezing || 0) >= (isTier ? 6 : 2)) {
    tips.push('Холод: вместо нереалистичного снижения мороза проверьте теплозащиту одежды (coldComfortBonus у куртки/парки/шапки), радиус тепла костра и coolSlowFactor шалаша/палатки.');
  }
  if (/теплов|перегрев|сгорели/.test(reasons) || (dh.overheating || 0) >= (isTier ? 6 : 2)) {
    tips.push('Жара: скорректируйте heatComfortBonus летней одежды, охлаждение костюма или влияние влажности/ветра на перегрев (оставляя температуры биомов правдоподобными).');
  }
  if (/задохн|кислород|удушь/.test(reasons) || (dh.anoxia || 0) >= 2 || (dh.hoseBreak || 0) >= 0.5) {
    tips.push('Дыхание/O₂: отрегулируйте запас баллона (OXYGEN.TANK_HOURS_BASE), множитель бега SPRINT_MULT или шанс пробоя шланга (HOSE_BREAK_CHANCE), не отключая опасность биома.');
  }
  if (/бою|погибли в бою/.test(reasons) || (dCount > 0 && tb.items.combat.pct >= 10)) {
    tips.push('Бой: если бот/игрок гибнет рано — снизьте aggroRange/урон мелких особей или увеличьте безопасный радиус спавна (100 м), сохраняя опасность крупных мобов.');
  }
  if (/токсич|кислот|лучев|радиац/.test(reasons) || (dh.toxicity || 0) >= 4 || (dh.acid || 0) >= 4 || (dh.radiation || 0) >= 4) {
    tips.push('Хим./рад. угрозы: настройте сопротивления фильтров/костюмов (toxResistBonus, acidResistBonus, radResistPct) и плавность градиента на границе опасного биома.');
  }
  if (/истощен|голод/.test(reasons) || (bucket.spoiled && Object.values(bucket.spoiled).reduce((a, b) => a + b, 0) >= (isTier ? 1.5 : 0.4))) {
    tips.push('Питание: НЕ завышайте нереалистично калорийность ягод/овощей (например 1000 ккал/100 г). Лучше уменьшите расход HUNGER_RATES_HR (ближе к 2500 ккал/сут), подкрутите урожайность кустов или срок хранения (spoilHours) ближе к реальному.');
  }
  if (/жажд|обезвож/.test(reasons)) {
    tips.push('Вода: вместо нереалистичной «водяной» еды скорректируйте THIRST_RATES_HR (ближе к реальным 2–3 л/сут) или шанс мелких пресных водоёмов.');
  }
  if (bucket.overloadEvents >= (isTier ? 6 : 2)) {
    tips.push('Перегруз: плавно увеличьте BASE_CARRY_KG (20 кг?) или снизьте массу громоздких стройматериалов/ускорьте доступ к простому мешку и ящику.');
  }
  if (bucket.powerShortageHours >= 0.5) {
    tips.push('Энергетика EU: сбалансируйте выработку солнечных панелей / расход бура и климата купола либо ёмкость АКБ, сохраняя смысл генераторов и хладагента.');
  }
  if (tb.totalHours > 1 && tb.items.gather.pct >= 45 && resInfo.deficits.length) {
    const names = resInfo.deficits.slice(0, 2).map(r => r.name).join(', ');
    tips.push(`Добыча (${names}): вместо обнуления цены крафта слегка повысьте BASE_KG_PER_HOUR или spawnRates жил/валунов.`);
  }
  if (!tips.length) {
    tips.push('Серьёзных перекосов баланса по смертям и расходу ресурсов не выявлено — параметры выглядят реалистично.');
  }
  return tips;
}

function buildGameAudit(bucket, unlockedSet, currentTier = 1) {
  const counts = bucket.actionCounts || {};
  const labels = bucket.actionLabels || {};
  const streaks = bucket.repeatStreaks || {};
  const stalls = bucket.stalls || {};

  const topActions = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([key, count]) => ({ key, label: labels[key] || key, count, maxStreak: streaks[key] || 1 }));

  const grindFlags = topActions.filter(a => a.count >= 18 || a.maxStreak >= 5);
  const totalActions = Object.values(counts).reduce((a, b) => a + b, 0);

  // Открытые, но не использованные структуры и рецепты
  const builtSet = new Set(Object.keys(bucket.built || {}));
  const craftedSet = new Set(Object.keys(bucket.crafted || {}));
  const unusedStructures = [];
  for (const stDef of REGISTRY.list('structures')) {
    if (stDef.hiddenInBuildMenu) continue;
    const isAvail = !stDef.blueprintId || (unlockedSet && unlockedSet.has(stDef.blueprintId));
    if (isAvail && !builtSet.has(stDef.kind)) unusedStructures.push(stDef.name);
  }
  const unusedRecipes = [];
  for (const r of REGISTRY.list('recipes')) {
    if (r.station === 'processor' || r.station === 'molecular') continue;
    const isAvail = !r.blueprintId || (unlockedSet && unlockedSet.has(r.blueprintId));
    if (isAvail && !craftedSet.has(r.output)) {
      const nm = CATALOG[r.output]?.name || r.output;
      if (!unusedRecipes.includes(nm)) unusedRecipes.push(nm);
    }
  }

  // Поиск логически недостающих простых вещей по реальным действиям бота
  const missingIdeas = [];
  const cnt = (re) => Object.entries(counts).reduce((s, [k, v]) => s + (re.test(k) ? v : 0), 0);
  if (cnt(/^gather:(wood|stone)/) >= 14 || (bucket.overloadEvents || 0) >= 3) {
    missingIdeas.push('Частая переноска/сбор дерева и камня → логично добавить тачку/тележку или связку дров (снизить рутину логистики).');
  }
  if (cnt(/^craft:(fiber|fiber_rope)$/) >= 10) {
    missingIdeas.push('Частый ручной крафт волокна/верёвок → не хватает ткацкого/канатного станка или пакетного крафта.');
  }
  if (cnt(/^fuel_fire/) >= 6 || cnt(/погреться у костра/) >= 4) {
    missingIdeas.push('Частая растопка/обогрев у костра → не хватает переносного факела/грелки, термоса с тёплым чаем или поленницы с авто-подбросом.');
  }
  if (cnt(/^gather:(blue_berry|water_berry)/) >= 8 || (bucket.spoiled && Object.values(bucket.spoiled).reduce((a, b) => a + b, 0) >= 0.8)) {
    missingIdeas.push('Постоянный сбор ягод/порча еды → до консервирования не хватает сушки/вяления мяса и ягод или силков/ловушек на зайцев.');
  }
  if ((bucket.debuffHours?.toxicity || 0) >= 2 && !(unlockedSet && unlockedSet.has('bp_struct_water_purifier'))) {
    missingIdeas.push('Отравления до очистки воды → не хватает простого угольного фильтра / сбора росы / глиняного котелка (Т0–Т1).');
  }
  if (cnt(/^explore:/) >= 8) {
    missingIdeas.push('Много разведки в поисках ресурсов → возможно, не хватает компаса/разведывательного маячка направления к рудам или биомам.');
  }
  if (Object.keys(stalls).length > 0) {
    missingIdeas.push(`Зафиксированы циклы/застревания (${Object.keys(stalls).length}): ${Object.entries(stalls).map(([k, v]) => `${k} ×${v}`).join(', ')}.`);
  }

  return { totalActions, topActions, grindFlags, unusedStructures: unusedStructures.slice(0, 18), unusedRecipes: unusedRecipes.slice(0, 22), missingIdeas, stalls: { ...stalls }, tier: currentTier };
}

export class BotTelemetry {
  constructor() {
    this.reset();
  }

  reset(startHours = 8, startDay = 1) {
    this.profile = 'optimal';
    this.runStartHours = startHours;
    this.runStartDay = startDay;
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
    for (const b of this.scopes()) {
      b.stalls[label] = (b.stalls[label] || 0) + 1;
    }
  }

  scopes() { return [this.stepBucket, this.tierBucket, this.totalBucket]; }

  recordTime(activity, gameHours) {
    if (!Number.isFinite(gameHours) || gameHours <= 0) return;
    const key = TIME_KEYS.includes(activity) ? activity : 'idle';
    for (const b of this.scopes()) addMap(b.timeHours, key, gameHours);
  }

  recordGathered(itemId, amount) {
    for (const b of this.scopes()) addMap(b.gathered, itemId, amount);
  }

  recordSpent(itemId, amount) {
    for (const b of this.scopes()) addMap(b.spent, itemId, amount);
  }

  recordSpoiled(itemId, amount) {
    for (const b of this.scopes()) addMap(b.spoiled, itemId, amount);
  }

  recordBottleneck(itemId, gameHours) {
    for (const b of this.scopes()) addMap(b.bottleneckHours, itemId, gameHours);
  }

  recordBuilt(structKind, count = 1) {
    for (const b of this.scopes()) addMap(b.built, structKind, count);
  }

  recordCrafted(itemId, amount = 1) {
    for (const b of this.scopes()) addMap(b.crafted, itemId, amount);
  }

  recordSmelted(itemId, amount) {
    for (const b of this.scopes()) addMap(b.smelted, itemId, amount);
  }

  recordKill(entityName) {
    for (const b of this.scopes()) addMap(b.kills, entityName, 1);
  }

  recordDeath({ day, clock, biome, x, y, reason }) {
    const entry = { day, clock, biome, x: Math.round(x), y: Math.round(y), reason: reason || 'неизвестно' };
    for (const b of this.scopes()) b.deaths.push(entry);
  }

  commitDeathLog({ time, world, structures, inventory, research, biome, x, y, reason, activity, vitals, respawnName, respawnX, respawnY }) {
    const nowH = time.totalGameHours;
    const survivedH = Number(Math.max(0, nowH - (this._lastDeathHours ?? this.runStartHours)).toFixed(2));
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

  recordEvent(key, count = 1) {
    for (const b of this.scopes()) addMap(b.events, key, count);
  }

  sampleEnvironment(player, inventory, powerGrid, gameHours, currentHz = 0) {
    if (!player || gameHours <= 0) return;
    const ov = inventory?.getOverloadInfo?.();
    const isOv = Boolean(ov && ov.zone !== 'normal');
    if (isOv && !this._wasOverloaded) {
      for (const b of this.scopes()) b.overloadEvents++;
    }
    this._wasOverloaded = isOv;

    const addDeb = (k, cond) => {
      if (!cond) return;
      for (const b of this.scopes()) addMap(b.debuffHours, k, gameHours);
    };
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

    let maxDem = 0, maxGen = 0, shortage = false;
    if (powerGrid?.cables) {
      for (const c of powerGrid.cables) {
        if (!c.built) continue;
      }
    }
    if (currentHz > 0) {
      for (const b of this.scopes()) b.peakHz = Math.max(b.peakHz || 0, currentHz);
    }
    if (player._lastGridSample) {
      maxDem = player._lastGridSample.demand || 0;
      maxGen = player._lastGridSample.gen || 0;
      shortage = Boolean(player._lastGridSample.shortage);
      for (const b of this.scopes()) {
        b.peakDemandEu = Math.max(b.peakDemandEu || 0, maxDem);
        b.peakGenEu = Math.max(b.peakGenEu || 0, maxGen);
        if (shortage) b.powerShortageHours = Number(((b.powerShortageHours || 0) + gameHours).toFixed(3));
      }
    }
  }

  commitStepLog({ kind = 'research', title, researchId = null, tier = 1, time, world, structures, inventory, research, note = '' }) {
    const nowH = time.totalGameHours;
    const elapsedH = Number(Math.max(0, nowH - this.stepBucket.startHours).toFixed(2));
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
      totalHoursSinceStart: Number((nowH - this.runStartHours).toFixed(2)),
      unlockedCount: research?.unlocked?.size || 0,
      totalResearchCount: REGISTRY.list('research').length,
      chunksExplored: world?.chunks?.size || 0,
      timeBreakdown: tb,
      built: { ...this.stepBucket.built },
      crafted: { ...this.stepBucket.crafted },
      smelted: { ...this.stepBucket.smelted },
      kills: { ...this.stepBucket.kills },
      deaths: [...this.stepBucket.deaths],
      debuffHours: { ...this.stepBucket.debuffHours },
      resources: resInfo.rows.slice(0, 14),
      deficits: resInfo.deficits.slice(0, 6),
      surpluses: resInfo.surpluses.slice(0, 6),
      conclusions,
    };
    this.stepLogs.push(entry);
    this.stepBucket = createEmptyBucket(nowH, time.day);
    return entry;
  }

  commitTierLog({ tier, time, world, structures, powerGrid, research, inventory }) {
    if (this.recordedTiers.has(tier)) return null;
    this.recordedTiers.add(tier);
    const nowH = time.totalGameHours;
    const elapsedH = Number(Math.max(0, nowH - this.tierBucket.startHours).toFixed(2));
    const stockMap = collectStockMap(inventory, structures);
    const tb = buildTimeBreakdown(this.tierBucket.timeHours);
    const resInfo = analyzeResources(this.tierBucket, stockMap);
    const biomes = new Set();
    for (const ch of (world?.chunks?.values() || [])) biomes.add(ch.biomeId);

    const builtStructs = (structures?.structures || []).filter(s => s.built);
    const conclusions = buildConclusions(tb, resInfo, this.tierBucket, true);
    const balanceAdvice = buildRealisticBalanceAdvice(tb, resInfo, this.tierBucket, true);
    const audit = buildGameAudit(this.tierBucket, research?.unlocked, tier);

    const tierEntry = {
      tier,
      day: time.day,
      clock: time.getFormattedClock(),
      season: time.getSeason()?.name || '',
      elapsedHours: elapsedH,
      elapsedDays: Number((elapsedH / 24).toFixed(2)),
      totalDaysSinceStart: Number(((nowH - this.runStartHours) / 24).toFixed(2)),
      chunksExplored: world?.chunks?.size || 0,
      biomesDiscovered: biomes.size,
      biomesList: [...biomes],
      unlockedCount: research?.unlocked?.size || 0,
      totalResearchCount: REGISTRY.list('research').length,
      structuresNow: builtStructs.length,
      powerPeakGenEu: Number((this.tierBucket.peakGenEu || 0).toFixed(1)),
      powerPeakDemandEu: Number((this.tierBucket.peakDemandEu || 0).toFixed(1)),
      powerShortageHours: Number((this.tierBucket.powerShortageHours || 0).toFixed(2)),
      peakHz: this.tierBucket.peakHz || 0,
      cablesBuilt: (powerGrid?.cables || []).filter(c => c.built).length,
      timeBreakdown: tb,
      built: { ...this.tierBucket.built },
      crafted: { ...this.tierBucket.crafted },
      smelted: { ...this.tierBucket.smelted },
      kills: { ...this.tierBucket.kills },
      deaths: [...this.tierBucket.deaths],
      debuffHours: { ...this.tierBucket.debuffHours },
      overloadEvents: this.tierBucket.overloadEvents,
      resources: resInfo.rows,
      deficits: resInfo.deficits,
      surpluses: resInfo.surpluses,
      conclusions,
      balanceAdvice,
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
    return e.sort((a, b) => b[1] - a[1]).map(([k, v]) => `${labelFn(k)} ×${Number(v.toFixed(2))}`).join(', ');
  }

  exportMarkdown() {
    const lines = [];
    lines.push(`# Отчёт баланс-бота (${this.profile === 'optimal' ? 'Оптимальный' : 'Новичок'})`);
    lines.push('');
    lines.push(`- Всего мини-логов: **${this.stepLogs.length}**`);
    lines.push(`- Закрыто тиров: **${this.tierLogs.length}**`);
    lines.push(`- Всего смертей: **${this.totalBucket.deaths.length}**`);
    lines.push('');

    if (this.tierLogs.length) {
      lines.push('## Большие логи по Тирам');
      lines.push('');
      for (const t of this.tierLogs) {
        lines.push(`### Тир ${t.tier} завершён — День ${t.day}, ${t.clock} (${t.season})`);
        lines.push(`- Время тира: **${t.elapsedDays} сут** (всего с начала: **${t.totalDaysSinceStart} сут**)`);
        lines.push(`- Разведка: **${t.chunksExplored}** чанков, **${t.biomesDiscovered}** биомов | Построено структур: **${t.structuresNow}** | Кабели: **${t.cablesBuilt}**`);
        lines.push(`- Энергия пик: **+${t.powerPeakGenEu} / -${t.powerPeakDemandEu} EU/с** | Дефицит EU: **${fmtDurHours(t.powerShortageHours)}** | Пик кластера: **${t.peakHz} Бит/сек**`);
        lines.push(`- Бюджет времени: ${TIME_KEYS.map(k => `${TIME_LABELS[k]} ${t.timeBreakdown.items[k].pct}%`).join(' • ')}`);
        lines.push(`- Построено: ${this.formatMapLine(t.built, k => REGISTRY.get('structures', k)?.name || k)}`);
        lines.push(`- Скрафчено: ${this.formatMapLine(t.crafted)}`);
        lines.push(`- Убито: ${this.formatMapLine(t.kills, k => k)} | Смертей: **${t.deaths.length}** | Перегрузов: **${t.overloadEvents}**`);
        if (Object.keys(t.debuffHours).length) {
          lines.push(`- Дебаффы (ч): ${Object.entries(t.debuffHours).map(([k, v]) => `${DEBUFF_LABELS[k] || k}: ${v.toFixed(1)}`).join(', ')}`);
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
          lines.push('**Что можно улучшить в балансе (с учётом реализма):**');
          for (const a of t.balanceAdvice) lines.push(`- ${a}`);
          lines.push('');
        }
      }
    } else {
      const curTb = buildTimeBreakdown(this.totalBucket.timeHours);
      const curRes = analyzeResources(this.totalBucket, {});
      lines.push('## Предварительные советы по балансу (с учётом реализма)');
      lines.push('');
      for (const a of buildRealisticBalanceAdvice(curTb, curRes, this.totalBucket, true)) lines.push(`- ${a}`);
      lines.push('');
    }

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
          v.tox > 0.5 && `токс. ${v.tox.toFixed(1)}`,
          v.acid > 0.5 && `кисл. ${v.acid.toFixed(1)}`,
          v.rad > 0.5 && `рад. ${v.rad.toFixed(1)}`,
          v.o2Pct !== null && v.o2Pct !== undefined && `O₂ ${v.o2Pct}%${v.hoseDamaged ? ' (УТЕЧКА!)' : ''}`,
          v.loadPct > 100 && `перегруз ${Math.round(v.loadPct)}%`,
        ].filter(Boolean).join(' • ');
        lines.push(`### Смерть #${d.num} [Т${d.tier}] — День ${d.day}, ${d.clock} (${d.season}) — ${d.reason}`);
        lines.push(`- Прожито до смерти: **${fmtDurHours(d.survivedHours)}** | Биом: **${d.biome}** (${d.x}, ${d.y}) | Занятие: **${d.activity}**`);
        if (vLine) lines.push(`- Состояние: ${vLine}`);
        lines.push(`- Возрождение: **${d.respawnName}** (${d.respawnX}, ${d.respawnY}) • Шок возрождения: 12 ч`);
        lines.push('');
      }
    }

    const totalAudit = buildGameAudit(this.totalBucket, null, this.currentTier);
    const tierAud = this.tierLogs.length ? this.tierLogs[this.tierLogs.length - 1].audit : null;
    lines.push('## Аудит гринда, полезности и пробелов в игре');
    lines.push('');
    lines.push(`- Всего выполнено действий: **${totalAudit.totalActions}**`);
    if (totalAudit.topActions.length) {
      lines.push(`- Самые частые действия: ${totalAudit.topActions.slice(0, 8).map(a => `${a.label} (×${a.count}, серия до ${a.maxStreak})`).join(' • ')}`);
    }
    if (totalAudit.grindFlags.length) {
      lines.push(`- ⚠ Признаки гринда/рутины: ${totalAudit.grindFlags.map(a => `${a.label} (×${a.count}, серия ${a.maxStreak})`).join(', ')}`);
    } else {
      lines.push('- Признаки чрезмерного однотипного гринда: не выявлены.');
    }
    if (tierAud?.unusedStructures?.length) {
      lines.push(`- Открытые, но не пригодившиеся структуры: ${tierAud.unusedStructures.join(', ')}`);
    }
    if (tierAud?.unusedRecipes?.length) {
      lines.push(`- Открытые, но не использованные рецепты: ${tierAud.unusedRecipes.join(', ')}`);
    }
    if (totalAudit.missingIdeas.length) {
      lines.push('- **Чего может не хватать в игре (логические пробелы):**');
      for (const m of totalAudit.missingIdeas) lines.push(`  - ${m}`);
    }
    lines.push('');

    if (this.stepLogs.length) {
      lines.push('## Мини-логи по исследованиям');
      lines.push('');
      for (const s of this.stepLogs) {
        lines.push(`### #${s.idx} [Т${s.tier}] ${s.title} — День ${s.day}, ${s.clock} (+${fmtDurHours(s.elapsedHours)})`);
        lines.push(`- Время: ${TIME_KEYS.map(k => `${TIME_LABELS[k]} ${s.timeBreakdown.items[k].pct}%`).filter(Boolean).join(' • ')}`);
        lines.push(`- Построено: ${this.formatMapLine(s.built, k => REGISTRY.get('structures', k)?.name || k)}`);
        lines.push(`- Скрафчено: ${this.formatMapLine(s.crafted)}`);
        lines.push(`- Убито: ${this.formatMapLine(s.kills, k => k)} | Смертей: ${s.deaths.length}`);
        if (s.deficits.length) lines.push(`- Дефицит: ${s.deficits.map(r => `${r.name} (${r.stock} ${r.unit}${r.bottleneckH ? `, ${r.bottleneckH} ч` : ''})`).join(', ')}`);
        if (s.surpluses.length) lines.push(`- Избыток: ${s.surpluses.map(r => `${r.name} (${r.stock} ${r.unit})`).join(', ')}`);
        lines.push(`- Вывод: ${s.conclusions.join(' ')}`);
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  exportJson() {
    return JSON.stringify({
      generatedAt: new Date().toISOString(),
      profile: this.profile,
      summary: this.getSnapshotSummary(),
      tierLogs: this.tierLogs,
      deathLogs: this.deathLogs,
      audit: buildGameAudit(this.totalBucket, null, this.currentTier),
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