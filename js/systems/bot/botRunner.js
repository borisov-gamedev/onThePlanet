import { REGISTRY } from '../../registry.js';
import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../structures.js';
import { planCraft } from '../craftPlanner.js';
import { BotBrain } from './botBrain.js';
import { BotTelemetry } from './botTelemetry.js';

function getTierNodes(tier) {
  return REGISTRY.list('research').filter(n => !n.requiresAiCore && (n.tier || 1) === tier);
}

function isTierComplete(research, tier) {
  const nodes = getTierNodes(tier);
  return nodes.length > 0 && nodes.every(n => research.isUnlocked(n.id));
}

function isUpToTierComplete(research, maxTier) {
  for (let t = 1; t <= maxTier; t++) if (!isTierComplete(research, t)) return false;
  return true;
}

export class BotRunner {
  constructor() {
    this.brain = new BotBrain('optimal');
    this.telemetry = new BotTelemetry();
    this.running = false;
    this.turboMode = true;
    this.liveSpeedMult = 5;
    this.goal = 'tier_1';
    this.profile = 'optimal';
    this.maxTier = 3;
    this.currentAction = null;
    this.actionState = null;
    this.goalStartResearchCount = 0;
    this.goalTargetHours = 0;
    this.lastResearchProgressH = 8;
    this.statusLine = 'Ожидание запуска';
    this.lastStopReason = '';
    this.onCheckpoint = null;
    this._speedAccHours = 0;
    this._speedAccReal = 0;
    this.simHoursPerRealSec = 0;
  }

  isTurboActive() { return this.running && this.turboMode; }
  isLiveActive() { return this.running && !this.turboMode; }

  reset(sys) {
    this.running = false;
    this.currentAction = null;
    this.actionState = null;
    this.brain.reset();
    this.telemetry.reset(sys.time.totalGameHours, sys.time.day);
    this.telemetry.profile = this.profile;
    this.lastResearchProgressH = sys.time.totalGameHours;
    this.statusLine = 'Логи сброшены';
    this.lastStopReason = '';
  }

  start(sys, { goal = this.goal, turboMode = this.turboMode, profile = this.profile } = {}) {
    if (this.telemetry.stepLogs.length === 0 && this.telemetry.totalBucket.startHours !== sys.time.totalGameHours) {
      if (sys.research.unlocked.size === 0 && sys.time.day === 1) this.telemetry.reset(sys.time.totalGameHours, sys.time.day);
    }
    this.goal = goal;
    this.turboMode = Boolean(turboMode);
    this.profile = profile;
    this.brain.profile = profile;
    this.telemetry.profile = profile;
    const tm = /^tier_(\d)$/.exec(goal);
    this.maxTier = tm ? Number(tm[1]) : 6;
    this.goalStartResearchCount = sys.research.unlocked.size;
    if (goal.startsWith('days_')) {
      const d = Number(goal.replace('days_', '')) || 10;
      this.goalTargetHours = sys.time.totalGameHours + d * 24;
    } else {
      this.goalTargetHours = 0;
    }
    this.lastResearchProgressH = sys.time.totalGameHours;
    this.currentAction = null;
    this.actionState = null;
    this.lastStopReason = '';
    this.running = true;
    this.statusLine = 'Запуск...';
    sys.time.cancelTask();
  }

  pause(reason = 'Остановлен пользователем') {
    this.running = false;
    this.currentAction = null;
    this.actionState = null;
    this.lastStopReason = reason;
    this.statusLine = reason;
  }

  finishCheckpoint(sys, reason, kind = 'checkpoint') {
    this.running = false;
    this.currentAction = null;
    this.actionState = null;
    this.lastStopReason = reason;
    this.statusLine = reason;
    sys.player.vx = 0; sys.player.vy = 0;
    sys.world.syncTentMarkers(sys.structures);
    this.onCheckpoint?.({ kind, reason, sys });
  }

  ensureChunks(sys) {
    const { world, player, entities } = sys;
    world.ensureChunksAround(player.x, player.y, 2);
    const pCx = Math.floor(player.x / CONFIG.CHUNK_SIZE_M);
    const pCy = Math.floor(player.y / CONFIG.CHUNK_SIZE_M);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cx = pCx + dx, cy = pCy + dy;
        const ch = world.chunks.get(world.chunkKey(cx, cy));
        if (!ch || ch.entitiesSpawned) continue;
        ch.entitiesSpawned = true;
        entities.spawnLonersInChunk(cx, cy, ch.biomeId, world);
      }
    }
  }

  grantYieldsBot(sys, yields) {
    const { inventory, world, player, time } = sys;
    for (const [id, qty] of Object.entries(yields || {})) {
      if (qty <= 0 || !CATALOG[id]) continue;
      this.telemetry.recordGathered(id, qty);
      if (!inventory.addItem(id, qty)) {
        world.addOrMergeNearbyLooseItem(player.x, player.y, { id, amount: qty }, time.totalGameHours, inventory.isStackable(id));
      }
    }
  }

  tickWorld(sys, realDt, gameDt, moveInput = {}) {
    const { time, player, inventory, research, world, structures, powerGrid, logistics, entities } = sys;
    const prevSec = time.totalGameSeconds;
    time.totalGameSeconds += gameDt;
    if (time.day !== time.lastAnomalyDay) {
      time.lastAnomalyDay = time.day;
      const s = time.getSeason();
      time.targetDailyAnomaly = Number((((Math.random() - 0.5) * 6.4) + (s.frostMin && Math.random() < 0.25 ? -6.5 : 0)).toFixed(1));
    }
    time.dailyTempAnomaly += (time.targetDailyAnomaly - time.dailyTempAnomaly) * (1 - Math.exp(-(gameDt / (6 * 3600))));
    if (time.totalGameSeconds >= time.nextTargetRollSec) { time.nextTargetRollSec = time.totalGameSeconds + 5.5 * 3600; time.pickNextWeatherTargets(); }
    if (time.totalGameSeconds >= time.nextWeatherStepSec) { time.nextWeatherStepSec = time.totalGameSeconds + 2.0 * 3600; time.stepWeatherSmoothly(); }

    const bS = world.getBiomeSampleAt(player.x, player.y, time.hourOfDay);
    const ambT = time.getAmbientTemp(bS.tempOffset, bS.isExtreme);
    const sky = time.getSkyInfo(), wind = time.getWindInfo(), hum = time.getHumidity(bS.humidity);

    structures.updateStructures(gameDt, sky, wind, world, time);
    powerGrid.update(realDt, gameDt, structures, world, time, ambT);
    structures.updateAutoResearchNodes(gameDt, research, powerGrid, world, time);
    logistics.update(realDt, gameDt, structures);
    world.updatePlants(gameDt, ambT, structures, time);
    world.updateLakesIce(gameDt, ambT, time);

    const envFx = structures.getEnvironmentEffectsAt(player.x, player.y, ambT, time.windAngleRad);
    inventory.updateElectronics(gameDt);
    const spList = inventory.updateSpoilage(gameDt, envFx.overrideTemp ?? ambT, {
      inSealed: Boolean(envFx.inDome), toxLevel: bS.toxLevel || 0, acidLevel: bS.acidLevel || 0, radLevel: bS.radLevel || 0,
    });
    for (const sp of spList) {
      if (String(sp).includes('лопнула')) this.telemetry.recordEvent('lidBurst', 1);
      else this.telemetry.recordSpoiled(sp, 1);
    }

    const onKill = (ent, dropped) => {
      sys.gameStats.killsCount += 1;
      this.telemetry.recordKill(ent.name || ent.typeKey || 'Враг');
      if (dropped?.length) world.addLootDrop({ x: ent.x, y: ent.y, kind: 'loose', entries: dropped, createdHour: time.totalGameHours });
    };
    const threat = entities.update(realDt, player, ambT, () => {}, () => {}, onKill, time.totalGameHours, { world, structures, gameDt, skyInfo: sky });

    const lavaT = world.getLavaThermalAt(player.x, player.y);
    const pAmb = lavaT.temp !== null ? Math.max(ambT, lavaT.temp) : ambT;
    player.update(realDt, gameDt, moveInput, {
      ambientTemp: pAmb, overrideTemp: envFx.overrideTemp, inDome: envFx.inDome, airPurified: envFx.airPurified,
      campfireTempBonus: envFx.tempBonus, standingOnFire: envFx.standingOnFire, inLava: lavaT.inLava, underCanopy: envFx.underCanopy, windReduction: envFx.windReduction,
      underBigTree: world.getTreeShelterAt(player.x, player.y).underBigTree, waterInfo: world.getWaterInfoAt(player.x, player.y),
      skyInfo: sky, windInfo: wind, windAngleRad: time.windAngleRad, biomeSample: bS, humidity: hum, structures,
      isWorking: Boolean(this.currentAction && !['move', 'sleep', 'idle'].includes(this.currentAction.activity)),
      monsterThreat: threat, constrainMove: structures.constrainMovementByDomes.bind(structures),
      constrainWater: world.constrainMovementByWater.bind(world), constrainMountains: world.constrainMovementByMountains.bind(world),
    });

    world.revealFogAround(player.x, player.y, CONFIG.FOG_REVEAL_RADIUS_M || 22);
    if (!player.alive) {
      sys.gameStats.deathsCount += 1;
      const dX = player.x, dY = player.y;
      const dReason = player.deathReason || 'Погиб от истощения и ран.';
      const dBiome = bS.biome?.name || 'Поляна';
      const ovNow = inventory.getOverloadInfo();
      const vitalsSnap = {
        hunger: player.hunger, thirst: player.thirst, wake: player.wakefulness,
        bodyTemp: Number((player.bodyTemp ?? 20).toFixed(1)), ambTemp: Number((pAmb ?? 20).toFixed(1)),
        freezing: player.freezing || 0, overheating: player.overheating || 0, suffocation: player.suffocation || 0,
        tox: player.toxicity || 0, acid: player.acid || 0, rad: player.radiation || 0,
        o2Pct: player.activeO2Pct, hoseDamaged: Boolean(player.o2HoseDamaged), loadPct: ovNow?.loadPct || 0,
      };
      const actReason = this.currentAction?.reason || this.statusLine || 'выживание';
      this.telemetry.recordDeath({ day: time.day, clock: time.getFormattedClock(), biome: dBiome, x: dX, y: dY, reason: dReason });
      const entries = [...inventory.extractAllOnDeath(), ...player.extractImplantsOnDeath()];
      world.addLootDrop({ x: dX, y: dY, kind: 'death', entries, createdHour: time.totalGameHours });
      world.addCustomMarker?.({ title: `Смерть (День ${time.day})`, desc: dReason, iconKey: 'skull', x: dX, y: dY, tracked: true, isDeathMarker: true });
      const pts = structures.getRespawnPoints(world, time).filter(p => p.canSpawn);
      const rp = pts[0] || { id: 'origin', name: 'Стартовая точка', x: 0, y: 0 };
      if (player.isInCryoPod && player.cryoPodId) {
        const pod = structures.findById(player.cryoPodId);
        if (pod) pod.cryoActive = false;
      }
      sys.time.cancelTask();
      player.respawnAt(rp.x, rp.y);
      this.telemetry.commitDeathLog({
        time, world, structures, inventory, research,
        biome: dBiome, x: dX, y: dY, reason: dReason, activity: actReason,
        vitals: vitalsSnap, respawnName: rp.name || 'Стартовая точка', respawnX: rp.x, respawnY: rp.y,
      });
      this.currentAction = null; this.actionState = null; this._justRespawned = true;
      this.statusLine = `Возрождение (${rp.name || 'Старт'}) • Шок 12 ч`;
    }

    const pc = this.brain.findStruct(structures, 'research_computer', true);
    const hz = pc ? powerGrid.getComputeClusterFor(pc, structures, world, time).effectiveHz : 0;
    const bat = this.brain.findStruct(structures, 'battery', true);
    player._lastGridSample = bat?.gridStats || pc?.gridStats || null;
    const gHrs = Math.max(0, (time.totalGameSeconds - prevSec) / 3600);
    this.telemetry.sampleEnvironment(player, inventory, powerGrid, gHrs, hz);
    this._speedAccHours += gHrs;
  }

  walkTowardStep(sys, tx, ty, realDt, stopDist = 1.6) {
    const { player, structures } = sys;
    let dx = tx - player.x, dy = ty - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= stopDist) return true;
    for (const s of (structures?.structures || [])) {
      if (!s.built || s.kind !== 'campfire' || !s.lit || s.fuelKg <= 0) continue;
      const fx = player.x - s.x, fy = player.y - s.y, fd = Math.hypot(fx, fy);
      if (fd < 1.55 && Math.hypot(tx - s.x, ty - s.y) > 1.2) {
        const len = Math.max(0.01, fd);
        const side = (fx * dy - fy * dx) >= 0 ? 1 : -1;
        dx = (fx / len) * 1.4 - (fy / len) * side * 1.2;
        dy = (fy / len) * 1.4 + (fx / len) * side * 1.2;
        break;
      }
    }
    player.facingRad = Math.atan2(dy, dx);
    const input = {
      left: dx < -0.25, right: dx > 0.25,
      up: dy < -0.25, down: dy > 0.25,
      sprint: !(this.profile === 'novice' && this.currentAction?.activity !== 'combat' && dist > 6 && dist < 45),
    };
    const gameDt = realDt * (CONFIG.GAME_TIME_SCALE || 12);
    this.tickWorld(sys, realDt, gameDt, input);
    this.telemetry.recordTime(this.currentAction?.activity || 'move', gameDt / 3600);
    return Math.hypot(tx - player.x, ty - player.y) <= stopDist;
  }

  autoEquipGear(sys) {
    const inv = sys.inventory;
    const bpOrder = ['travel_pack', 'simple_backpack', 'simple_sack'];
    for (const sid of Object.keys(inv.slots)) {
      const o = inv.slots[sid];
      if (!o || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
      const d = CATALOG[o.id];
      if (!d) continue;
      if (d.type === 'backpack' && bpOrder.includes(o.id)) {
        const cur = inv.slots['backpack'];
        if (!cur || bpOrder.indexOf(o.id) < bpOrder.indexOf(cur.id)) {
          inv.slots['backpack'] = o; if (cur) inv.slots[sid] = cur; else delete inv.slots[sid];
        }
      } else if (['head', 'respirator', 'outerwear', 'armor'].includes(d.type) && !inv.slots[d.type]) {
        inv.slots[d.type] = o; delete inv.slots[sid];
      } else if (d.type === 'sensor') {
        for (let i = 1; i <= inv.getSensorSlotCount(); i++) {
          if (!inv.slots[`sensor-${i}`]) { inv.slots[`sensor-${i}`] = o; delete inv.slots[sid]; break; }
        }
      }
    }
  }

  checkResearchAndTierMilestones(sys) {
    const { research, time, world, structures, powerGrid, inventory } = sys;
    for (let t = 1; t <= 6; t++) {
      if (isTierComplete(research, t) && !this.telemetry.recordedTiers.has(t)) {
        this.telemetry.commitTierLog({ tier: t, time, world, structures, powerGrid, research, inventory });
      }
    }
    if (this.goal === 'next_research' && research.unlocked.size > this.goalStartResearchCount) {
      this.finishCheckpoint(sys, 'Изучена следующая технология!', 'research');
      return true;
    }
    const gTier = /^tier_(\d)$/.exec(this.goal);
    if (gTier) {
      const wantT = Number(gTier[1]);
      if (isUpToTierComplete(research, wantT)) {
        this.finishCheckpoint(sys, `Тир ${wantT} полностью исследован! Можно осмотреть мир.`, 'tier');
        return true;
      }
    }
    if (this.goal.startsWith('days_') && time.totalGameHours >= this.goalTargetHours) {
      this.telemetry.commitStepLog({ kind: 'day_limit', title: `Срез времени (День ${time.day})`, tier: this.telemetry.currentTier, time, world, structures, inventory, research });
      this.finishCheckpoint(sys, `Пройдено заданное время (День ${time.day}).`, 'days');
      return true;
    }
    if ((time.totalGameHours - this.lastResearchProgressH) >= 140) {
      const mName = this.brain.lastMissingItem ? (CATALOG[this.brain.lastMissingItem]?.name || this.brain.lastMissingItem) : 'неизвестно';
      this.telemetry.commitStepLog({ kind: 'deadlock', title: `ТУПИК / БАЛАНС-СТОП (${mName})`, tier: this.telemetry.currentTier, time, world, structures, inventory, research, note: `Бот не получил новое исследование 140 ч (≈5.8 сут). Последнее препятствие: ${this.currentAction?.reason || mName}.` });
      this.finishCheckpoint(sys, `Тупик: не удалось продвинуться (нехватка: ${mName})`, 'deadlock');
      return true;
    }
    return false;
  }

  executeOneStep(sys) {
    this.ensureChunks(sys);
    const { player, inventory, research, world, structures, powerGrid, entities, time } = sys;

    if (!this.currentAction) {
      this.currentAction = this.brain.decideStep(sys, { maxTier: this.maxTier });
      this.actionState = { elapsedSec: 0, targetSec: 0, ticks: 0, moved: false };
      this.statusLine = this.currentAction?.reason || 'Думает...';
      if (this.currentAction && this.currentAction.kind !== 'done') {
        const nowSec = time.totalGameSeconds;
        const aKey = `${this.currentAction.kind}:${this.currentAction.itemId || this.currentAction.structKind || this.currentAction.recipeId || this.currentAction.bpId || this.currentAction.reason || ''}`;
        if (nowSec === this._lastActionStartSec) {
          this._zeroHist = this._zeroHist || [];
          this._zeroHist.push(aKey);
          if (this._zeroHist.length > 10) this._zeroHist.shift();
          const repeats = this._zeroHist.filter(k => k === aKey).length;
          if (repeats >= 3 && this._zeroHist.length >= 6) {
            this.telemetry.recordStall?.(`цикл: ${this.currentAction.reason || aKey}`);
            this._zeroHist = [];
            this.currentAction = { kind: 'wait_short', hours: 0.25, activity: 'idle', reason: `анти-цикл: ${this.currentAction.reason || aKey}` };
          }
        } else {
          this._zeroHist = [aKey];
          this._lastActionStartSec = nowSec;
        }
        this.telemetry.recordAction?.(this.currentAction, aKey);
      }
    }
    const act = this.currentAction;
    if (!act || act.kind === 'done') {
      this.finishCheckpoint(sys, 'Все доступные исследования цели выполнены!', 'done');
      return;
    }

    const doneAction = () => { this.currentAction = null; this.actionState = null; };
    const dtFast = 0.05;

    if (act.kind === 'equip_gear') {
      this.autoEquipGear(sys);
      doneAction(); return;
    }

    if (act.kind === 'move' || act.kind === 'explore') {
      this.actionState.ticks++;
      const arrived = this.walkTowardStep(sys, act.x, act.y, dtFast, act.stopDist ?? 1.2);
      if (!this.actionState) return;
      if (arrived || this.actionState.ticks > 160) {
        if (act.itemId) this.telemetry.recordBottleneck(act.itemId, (this.actionState.ticks * dtFast * (CONFIG.GAME_TIME_SCALE || 12)) / 3600);
        doneAction();
      }
      return;
    }

    if (act.kind === 'wait_short') {
      const rem = Math.max(0, act.hours * 3600 - this.actionState.elapsedSec);
      const step = Math.min(rem, 120);
      this.tickWorld(sys, 0.05, step, {});
      this.telemetry.recordTime(act.activity || 'idle', step / 3600);
      if (!this.actionState) return;
      this.actionState.elapsedSec += step;
      if (this.actionState.elapsedSec >= act.hours * 3600) doneAction();
      return;
    }

    if (act.kind === 'sleep') {
      const st = act.structId ? structures.findById(act.structId) : null;
      if (st && Math.hypot(player.x - st.x, player.y - st.y) > 2.2) {
        this.actionState.ticks++;
        if (this.actionState.ticks <= 120) {
          const arrived = this.walkTowardStep(sys, st.x, st.y, dtFast, 2.0);
          if (!this.actionState || !arrived) return;
        }
      }
      if (!this.actionState.started) {
        this.actionState.started = true;
        this.actionState.targetSec = act.hours * 3600;
        if (st && STRUCTURE_DEFS[st.kind]?.isShelter) { player.isSleepingInTent = true; player.hidingShelterKind = st.kind; }
        else player.isSleepingOnGround = true;
      }
      const rem = this.actionState.targetSec - this.actionState.elapsedSec;
      const step = Math.min(rem, 180);
      this.tickWorld(sys, 0.05, step, {});
      this.telemetry.recordTime('sleep', step / 3600);
      if (!this.actionState) return;
      this.actionState.elapsedSec += step;
      if (this.actionState.elapsedSec >= this.actionState.targetSec || player.wakefulness >= 99) {
        player.isSleepingInTent = false; player.isSleepingOnGround = false; doneAction();
      }
      return;
    }

    if (act.kind === 'eat') {
      const o = inventory.slots[act.slotId], d = o && CATALOG[o.id];
      if (o && d?.eat) {
        if (d.isDish || d.isCanned) {
          player.hunger = Math.min(CONFIG.PLAYER.MAX_HUNGER, player.hunger + (o.dishKcal ?? d.defaultKcal ?? 1150));
          player.thirst = Math.min(CONFIG.PLAYER.MAX_THIRST, player.thirst + (o.dishMl ?? d.defaultMl ?? 200));
          this.telemetry.recordSpent(o.id, 1); delete inventory.slots[act.slotId];
        } else {
          const needKg = d.eat.kcalPerKg ? (CONFIG.PLAYER.MAX_HUNGER - player.hunger) / d.eat.kcalPerKg : (CONFIG.PLAYER.MAX_THIRST - player.thirst) / d.eat.mlPerKg;
          const take = Math.min(o.amount, Math.max(0.05, Number(needKg.toFixed(3))));
          const got = inventory.removeFromSlot(act.slotId, take);
          if (got) {
            if (d.eat.kcalPerKg) player.hunger = Math.min(CONFIG.PLAYER.MAX_HUNGER, player.hunger + d.eat.kcalPerKg * got.amount);
            if (d.eat.mlPerKg) player.thirst = Math.min(CONFIG.PLAYER.MAX_THIRST, player.thirst + d.eat.mlPerKg * got.amount);
            if (d.eat.toxPerKg) player.toxicity += d.eat.toxPerKg * got.amount;
            this.telemetry.recordSpent(got.id, got.amount);
          }
        }
      }
      doneAction(); return;
    }

    if (act.kind === 'drink_flask') {
      const o = inventory.slots[act.slotId];
      if (o && (o.waterLiters || 0) > 0.02) {
        const missL = Math.max(0, (CONFIG.PLAYER.MAX_THIRST - player.thirst) / 1000);
        const takeL = Math.min(o.waterLiters, missL);
        player.thirst = Math.min(CONFIG.PLAYER.MAX_THIRST, player.thirst + takeL * 1000);
        if (o.waterType === 'dirty') player.toxicity += takeL * CONFIG.WATER.DIRTY_TOX_PER_L;
        o.waterLiters = Number(Math.max(0, o.waterLiters - takeL).toFixed(2));
        if (o.waterLiters <= 0.01) { o.waterLiters = 0; o.waterType = 'none'; }
      }
      doneAction(); return;
    }

    if (act.kind === 'drink_pond') {
      const pond = world.findNodeById(act.pondId)?.node;
      if (!pond) { doneAction(); return; }
      if (!this.walkTowardStep(sys, pond.x, pond.y, dtFast, pond.radius + 1.8)) return;
      const missL = Math.max(0, (CONFIG.PLAYER.MAX_THIRST - player.thirst) / 1000);
      const takeL = Math.min(1.2, missL);
      player.thirst = Math.min(CONFIG.PLAYER.MAX_THIRST, player.thirst + takeL * 1000);
      if (pond.waterQuality !== 'clean') player.toxicity += takeL * CONFIG.WATER.DIRTY_TOX_PER_L;
      const fl = inventory.findFlaskSlots(true).find(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.1);
      if (fl) { fl.item.waterLiters = fl.def.maxLiters; fl.item.waterType = pond.waterQuality || 'dirty'; }
      doneAction(); return;
    }

    if (act.kind === 'stash') {
      const ch = structures.findById(act.chestId);
      if (!ch) { doneAction(); return; }
      if (!this.walkTowardStep(sys, ch.x, ch.y, dtFast, 1.8)) return;
      this.tickWorld(sys, 0.05, 20, {});
      this.telemetry.recordTime('move', 20 / 3600);
      if (!this.actionState) return;
      for (const id of act.itemIds) {
        const amt = inventory.getTotalAmount(id, true);
        if (amt <= 0.01) continue;
        for (let i = 0; i < 25; i++) {
          const k = `s_${i}`;
          if (!ch.slots[k]) {
            ch.slots[k] = { id, amount: Number(amt.toFixed(3)) };
            inventory.consumeAmount(id, amt, true);
            break;
          } else if (ch.slots[k].id === id && inventory.isStackable(id)) {
            ch.slots[k].amount = Number((ch.slots[k].amount + amt).toFixed(3));
            inventory.consumeAmount(id, amt, true);
            break;
          }
        }
      }
      doneAction(); return;
    }

    if (act.kind === 'pull_chest') {
      const ch = structures.findById(act.chestId);
      if (!ch) { doneAction(); return; }
      if (!this.walkTowardStep(sys, ch.x, ch.y, dtFast, 1.8)) return;
      this.tickWorld(sys, 0.05, 20, {});
      this.telemetry.recordTime('move', 20 / 3600);
      if (!this.actionState) return;
      const ovP = inventory.getOverloadInfo();
      const freeKg = Math.max(0, ovP.maxKg * 0.82 - ovP.totalKg);
      const unitW = CATALOG[act.itemId]?.weight ?? 1;
      let need = Math.min(act.amount, unitW > 0 ? (freeKg / unitW) : act.amount);
      if (CATALOG[act.itemId]?.unit === 'шт' || CATALOG[act.itemId]?.unit === 'м') need = Math.floor(need);
      for (const [k, o] of Object.entries(ch.slots || {})) {
        if (!o || o.id !== act.itemId || need <= 0.005) continue;
        const take = Number(Math.min(o.amount, need).toFixed(4));
        if (take <= 0.005) break;
        if (inventory.addItem(o.id, take, o.durability ?? null, o)) {
          o.amount = Number((o.amount - take).toFixed(4));
          if (o.amount <= 0.005) delete ch.slots[k];
          need -= take;
        } else break;
      }
      doneAction(); return;
    }

    if (act.kind === 'pickup') {
      const drop = world.lootDrops.find(d => d.id === act.dropId);
      if (!drop) { doneAction(); return; }
      if (!this.walkTowardStep(sys, drop.x, drop.y, dtFast, 1.8)) return;
      for (const e of (drop.entries || [])) {
        if (inventory.addItem(e.id, e.amount, e.durability ?? null, e)) this.telemetry.recordGathered(e.id, e.amount);
      }
      world.removeLootDrop(drop.id);
      doneAction(); return;
    }

    if (act.kind === 'extract_corpse') {
      const c = entities.findCorpseById(act.corpseId);
      if (!c) { doneAction(); return; }
      if (!this.walkTowardStep(sys, c.x, c.y, dtFast, 1.9)) return;
      this.tickWorld(sys, 0.05, 300, {});
      this.telemetry.recordTime('gather', 300 / 3600);
      if (!this.actionState) return;
      this.grantYieldsBot(sys, { slime: c.slimeKg });
      entities.removeCorpse(c.id);
      doneAction(); return;
    }

    if (act.kind === 'gather') {
      const node = world.findNodeById(act.nodeId)?.node;
      if (!node) { doneAction(); return; }
      this.actionState.ticks++;
      const arrived = this.walkTowardStep(sys, node.x, node.y, dtFast, 2.0);
      if (!this.actionState) return;
      if (!arrived) {
        if (this.actionState.ticks > 180) doneAction();
        return;
      }
      if (node.kind === 'stick' || node.kind === 'stone' || node.kind === 'cactus') {
        this.grantYieldsBot(sys, node.yields);
        world.removeNode(node.id);
        doneAction(); return;
      }
      if (node.kind === 'bush') {
        const mins = act.chop ? (node.chopBaseMinutes || 15) : 5;
        this.tickWorld(sys, 0.05, mins * 60, {});
        this.telemetry.recordTime('gather', mins / 60);
        if (!this.actionState) return;
        if (act.chop) {
          this.grantYieldsBot(sys, { ...node.chopYields, ...(node.harvested ? {} : node.harvestYields) });
          world.removeNode(node.id);
        } else {
          node.harvested = true;
          this.grantYieldsBot(sys, node.harvestYields);
        }
        doneAction(); return;
      }
      if (!this.actionState.started) {
        this.actionState.started = true;
        this.actionState.targetSec = Math.max(300, (act.minutes || 15) * 60);
      }
      const cat = node.gatherCategory || 'stone';
      const tool = inventory.findBestToolFor(cat);
      const eff = tool ? tool.eff : (node.requiresTool ? 0 : 0.4);
      if (eff <= 0) { doneAction(); return; }
      const stepSec = Math.min(300, this.actionState.targetSec - this.actionState.elapsedSec);
      this.tickWorld(sys, 0.05, stepSec, {});
      this.telemetry.recordTime('gather', stepSec / 3600);
      if (!this.actionState) return;
      const kg = Number(((CONFIG.GATHER?.BASE_KG_PER_HOUR?.[cat] || 10) * eff * (stepSec / 3600)).toFixed(2));
      const res = world.extractFromNode(node, kg);
      if (tool) inventory.damageSlotTool(tool.slotId, 1);
      if (res.totalTakenKg > 0) this.grantYieldsBot(sys, res.takenMap);
      this.actionState.elapsedSec += stepSec;
      if (res.depleted || this.actionState.elapsedSec >= this.actionState.targetSec) doneAction();
      return;
    }

    if (act.kind === 'hunt') {
      const ent = act.entityType === 'monster' ? entities.monsters.find(x => x.id === act.entityId) : entities.animals.find(x => x.id === act.entityId);
      if (!ent) { doneAction(); return; }
      this.actionState.ticks++;
      if (this.actionState.ticks > 280) { doneAction(); return; }
      // Выбрать лучшее оружие ближнего боя на поясе
      let bestW = null;
      for (let i = 1; i <= inventory.getBeltSlotCount(); i++) {
        const o = inventory.slots[`belt-${i}`], d = o && CATALOG[o.id];
        if (d?.isWeapon && !d.isRanged && (!o.maxDurability || o.durability > 0) && (!bestW || d.damage > bestW.d.damage)) bestW = { idx: i - 1, d };
      }
      if (bestW) player.activeHotbarIndex = bestW.idx;
      const range = bestW ? bestW.d.range : CONFIG.PLAYER.FIST_RANGE_M;
      const dPl = Math.hypot(ent.x - player.x, ent.y - player.y);
      if (dPl > range - 0.15) {
        this.walkTowardStep(sys, ent.x, ent.y, dtFast, range - 0.15);
        return;
      }
      player.facingRad = Math.atan2(ent.y - player.y, ent.x - player.x);
      this.tickWorld(sys, dtFast, dtFast * (CONFIG.GAME_TIME_SCALE || 12), {});
      this.telemetry.recordTime('combat', (dtFast * (CONFIG.GAME_TIME_SCALE || 12)) / 3600);
      if (!this.actionState) return;
      if (player.attackCooldown <= 0) {
        player.attackCooldown = 0.45;
        const dmg = bestW ? bestW.d.damage : CONFIG.PLAYER.FIST_DAMAGE;
        if (bestW) inventory.damageSlotTool(`belt-${bestW.idx + 1}`, 1);
        const onKill = (kEnt, dropped) => {
          sys.gameStats.killsCount += 1;
          this.telemetry.recordKill(kEnt.name || kEnt.typeKey);
          if (dropped?.length) world.addLootDrop({ x: kEnt.x, y: kEnt.y, kind: 'loose', entries: dropped, createdHour: time.totalGameHours });
        };
        if (act.entityType === 'monster') entities.damageMonster(ent, dmg, () => {}, () => {}, onKill, time.totalGameHours, 'physical', 0, true);
        else entities.damageAnimal(ent, dmg, () => {}, () => {}, onKill, inventory.findBestToolFor('butcher') ? 1.25 : 1.0, true);
      }
      return;
    }

    if (act.kind === 'craft') {
      const rec = REGISTRY.get('recipes', act.recipeId);
      if (!rec) { doneAction(); return; }
      if (!this.actionState.started) {
        this.actionState.started = true;
        const plan = planCraft(rec, act.count, inventory, research, act.workbenchMode, false);
        if (!plan.ok) { doneAction(); return; }
        this.actionState.plan = plan;
        this.actionState.targetSec = Math.max(20, plan.totalMinutes * 60);
      }
      const rem = this.actionState.targetSec - this.actionState.elapsedSec;
      const step = Math.min(rem, 120);
      this.tickWorld(sys, 0.05, step, {});
      this.telemetry.recordTime('craft', step / 3600);
      if (!this.actionState) return;
      this.actionState.elapsedSec += step;
      if (this.actionState.elapsedSec >= this.actionState.targetSec) {
        for (const s of this.actionState.plan.steps) {
          const scaled = {};
          for (const [k, v] of Object.entries(s.recipe.ingredients)) scaled[k] = Number((v * s.count).toFixed(4));
          if (!inventory.consumeIngredients(scaled)) break;
          for (const [k, v] of Object.entries(scaled)) this.telemetry.recordSpent(k, v);
          sys.gameStats.craftedCount += s.count;
          this.telemetry.recordCrafted(s.recipe.output, s.recipe.amount * s.count);
          inventory.addItem(s.recipe.output, s.recipe.amount * s.count, null, { autoEquip: true });
        }
        doneAction();
      }
      return;
    }

    if (act.kind === 'build') {
      if (!structures.placeProjection(act.structKind, act.x, act.y, world, act.radius ? { radius: act.radius } : {})) {
        doneAction(); return;
      }
      doneAction(); return;
    }

    if (act.kind === 'build_step') {
      const st = structures.findById(act.structId);
      if (!st || st.built) { doneAction(); return; }
      if (!this.walkTowardStep(sys, st.x, st.y, dtFast, st.radius + 1.8)) return;
      const plan = structures.getNextChunkPlan(st, inventory);
      if (!plan) { doneAction(); return; }
      this.tickWorld(sys, 0.05, plan.gameSeconds, {});
      this.telemetry.recordTime('build', plan.gameSeconds / 3600);
      if (!this.actionState) return;
      const r = structures.deliverNextChunk(st, inventory, plan.stepIndex, plan.take);
      if (r.delivered) this.telemetry.recordSpent(r.delivered.id, r.delivered.amount);
      if (r.finished) { this.telemetry.recordBuilt(st.kind, 1); world.syncTentMarkers(structures); }
      doneAction(); return;
    }

    if (act.kind === 'cable') {
      const stA = structures.findById(act.fromId), stB = structures.findById(act.toId);
      if (!stA || !stB) { doneAction(); return; }
      let cab = powerGrid.cables.find(c => (c.fromId === stA.id && c.toId === stB.id) || (c.fromId === stB.id && c.toId === stA.id));
      if (!cab) { const r = powerGrid.placeCableProjection(stA, stB, structures); if (!r.ok) { doneAction(); return; } cab = r.cable; }
      const d = powerGrid.deliverCableMeters(cab, inventory);
      if (d.delivered > 0) {
        this.telemetry.recordSpent('cable', d.delivered);
        this.tickWorld(sys, 0.05, d.delivered * 120, {});
        this.telemetry.recordTime('build', (d.delivered * 120) / 3600);
      }
      doneAction(); return;
    }

    if (act.kind === 'fuel_fire') {
      const st = structures.findById(act.structId);
      if (!st) { doneAction(); return; }
      if (!this.walkTowardStep(sys, st.x, st.y, dtFast, 1.8)) return;
      const take = Math.min(3.0, inventory.getTotalAmount(act.fuelId, true));
      if (take > 0.1 && inventory.consumeAmount(act.fuelId, take, true)) {
        this.telemetry.recordSpent(act.fuelId, take);
        if (st.slots.fuel?.id === act.fuelId) st.slots.fuel.amount += take;
        else st.slots.fuel = { id: act.fuelId, amount: take };
        structures.syncFuelFields(st);
        if (st.kind === 'campfire' || st.kind === 'furnace') st.lit = true;
        else st.enabled = true;
      }
      doneAction(); return;
    }

    if (act.kind === 'smelt') {
      const furn = structures.findById(act.structId);
      if (!furn) { doneAction(); return; }
      if (!this.walkTowardStep(sys, furn.x, furn.y, dtFast, 1.8)) return;
      const coalTake = Math.min(3.0, inventory.getTotalAmount('coal', true));
      if (coalTake > 0.1 && inventory.consumeAmount('coal', coalTake, true)) {
        furn.slots.fuel = furn.slots.fuel?.id === 'coal' ? { id: 'coal', amount: furn.slots.fuel.amount + coalTake } : { id: 'coal', amount: coalTake };
        this.telemetry.recordSpent('coal', coalTake);
      }
      const oreTake = Math.min(6.0, inventory.getTotalAmount(act.oreId, true));
      if (oreTake > 0.1 && inventory.consumeAmount(act.oreId, oreTake, true)) {
        furn.slots.raw_0 = furn.slots.raw_0?.id === act.oreId ? { id: act.oreId, amount: furn.slots.raw_0.amount + oreTake } : { id: act.oreId, amount: oreTake };
        this.telemetry.recordSpent(act.oreId, oreTake);
      }
      structures.syncFuelFields(furn);
      furn.lit = true;
      const stepSec = Math.min(1800, Math.max(300, Math.round((act.missAmt || 1) * 1500)));
      this.tickWorld(sys, 0.05, stepSec, {});
      this.telemetry.recordTime('craft', stepSec / 3600);
      if (!this.actionState) return;
      for (let i = 0; i < 2; i++) {
        const o = furn.slots[`out_${i}`];
        if (o && o.amount > 0.01) {
          this.telemetry.recordSmelted(o.id, o.amount);
          this.telemetry.recordGathered(o.id, o.amount);
          inventory.addItem(o.id, o.amount); delete furn.slots[`out_${i}`];
        }
      }
      doneAction(); return;
    }

    if (act.kind === 'collect_station') {
      const st = structures.findById(act.structId);
      if (st) {
        for (let i = 0; i < 2; i++) {
          const o = st.slots[`out_${i}`];
          if (o && o.amount > 0.01) { this.telemetry.recordGathered(o.id, o.amount); inventory.addItem(o.id, o.amount); delete st.slots[`out_${i}`]; }
        }
      }
      doneAction(); return;
    }

    if (act.kind === 'cook_pot') {
      const fire = structures.findById(act.structId);
      if (!fire) { doneAction(); return; }
      const rawId = inventory.getTotalAmount('raw_meat', true) >= 0.1 ? 'raw_meat' : 'raw_fish';
      const take = Math.min(1.0, inventory.getTotalAmount(rawId, true));
      if (take >= 0.1 && inventory.consumeAmount(rawId, take, true)) {
        fire.slots.raw_0 = { id: rawId, amount: take };
        fire.lit = true;
        this.tickWorld(sys, 0.05, 900, {});
        this.telemetry.recordTime('craft', 0.25);
        if (!this.actionState) return;
        for (let i = 0; i < 2; i++) {
          const o = fire.slots[`out_${i}`];
          if (o && o.amount > 0.01) { inventory.addItem(o.id, o.amount); delete fire.slots[`out_${i}`]; }
        }
      }
      doneAction(); return;
    }

    if (act.kind === 'install_cpu') {
      const pc = structures.findById(act.structId);
      if (pc && inventory.consumeAmount(act.cpuId, 1, true)) {
        pc.cpuType = act.cpuId; pc.cpuCount = (pc.cpuCount || 0) + 1;
        this.telemetry.recordSpent(act.cpuId, 1);
      }
      doneAction(); return;
    }

    if (act.kind === 'load_capsule') {
      const pc = structures.findById(act.structId), node = research.getNode(act.bpId);
      const caps = pc ? structures.getBaseResearchCapsules(pc) : [];
      if (node && caps.length) {
        const cap = caps[0], prog = research.getProgress(act.bpId), totB = research.getTotalBytes(node);
        const remR = Math.max(0, (totB - prog.doneBytes) / Math.max(1, totB));
        const stock = research.getCapsuleStockMap(caps);
        for (const [id, fullAmt] of Object.entries(node.cost || {})) {
          const disc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
          const need = Math.max(0, (disc ? Math.ceil(fullAmt * remR) : Number((fullAmt * remR).toFixed(3))) - (stock[id] || 0));
          const take = disc ? Math.min(need, Math.floor(inventory.getTotalAmount(id, true))) : Number(Math.min(need, inventory.getTotalAmount(id, true)).toFixed(3));
          if (take <= (disc ? 0.5 : 0.005) || !inventory.consumeAmount(id, take, true)) continue;
          this.telemetry.recordSpent(id, take);
          let ok = false;
          for (let i = 0; i < 25; i++) { const o = cap.slots[`s_${i}`]; if (o?.id === id && inventory.isStackable(id)) { o.amount = Number((o.amount + take).toFixed(4)); ok = true; break; } }
          if (!ok) for (let i = 0; i < 25; i++) if (!cap.slots[`s_${i}`]) { cap.slots[`s_${i}`] = { id, amount: take }; break; }
        }
      }
      doneAction(); return;
    }

    if (act.kind === 'research') {
      const st = structures.findById(act.structId), node = research.getNode(act.bpId);
      if (!st || !node || research.isUnlocked(node.id)) { doneAction(); return; }
      if (!this.walkTowardStep(sys, st.x, st.y, dtFast, 2.0)) return;
      const isPc = st.kind === 'research_computer';
      if (!isPc) {
        const prog = research.getProgress(node.id);
        if (!prog.paid) {
          if (!inventory.consumeIngredients(node.cost)) { doneAction(); return; }
          for (const [k, v] of Object.entries(node.cost || {})) this.telemetry.recordSpent(k, v);
          research.setDoneBytes(node.id, prog.doneBytes, true);
        }
        this.tickWorld(sys, 0.05, 180, {});
        this.telemetry.recordTime('research', 180 / 3600);
        if (!this.actionState) return;
        const pNow = research.getProgress(node.id);
        const nextB = pNow.doneBytes + 3;
        if (nextB >= research.getTotalBytes(node)) {
          research.unlock(node.id);
          this.lastResearchProgressH = time.totalGameHours;
          this.telemetry.commitStepLog({ researchId: node.id, tier: node.tier || 1, title: node.name, time, world, structures, inventory, research });
          doneAction();
        } else research.setDoneBytes(node.id, nextB, true);
      } else {
        const cl = powerGrid.getComputeClusterFor(st, structures, world, time);
        if (!st.powered || cl.effectiveHz < (node.minHz || 1)) { doneAction(); return; }
        const caps = structures.getBaseResearchCapsules(st);
        this.tickWorld(sys, 0.05, 180, {});
        this.telemetry.recordTime('research', 180 / 3600);
        if (!this.actionState) return;
        const r = research.advanceComputerResearchStep(node.id, cl.effectiveHz * 3, caps);
        if (r.finished) {
          this.lastResearchProgressH = time.totalGameHours;
          this.telemetry.commitStepLog({ researchId: node.id, tier: node.tier || 1, title: node.name, time, world, structures, inventory, research });
          doneAction();
        } else if (r.paused) {
          this.telemetry.recordBottleneck(r.missingId || 'unknown', 0.25);
          doneAction();
        }
      }
      return;
    }

    doneAction();
  }

  saveForCompare() {
    try {
      const raw = localStorage.getItem('ps_bot_compare_v1');
      const all = raw ? JSON.parse(raw) : {};
      all[this.profile] = {
        savedAt: new Date().toISOString(),
        profile: this.profile,
        summary: this.telemetry.getSnapshotSummary(),
        tierLogs: this.telemetry.tierLogs,
      };
      localStorage.setItem('ps_bot_compare_v1', JSON.stringify(all));
      return true;
    } catch (_e) { return false; }
  }

  getCompareData() {
    try {
      const raw = localStorage.getItem('ps_bot_compare_v1');
      return raw ? JSON.parse(raw) : {};
    } catch (_e) { return {}; }
  }

  clearCompareData() {
    try { localStorage.removeItem('ps_bot_compare_v1'); } catch (_e) { /* ignore */ }
  }

  runFrame(sys, realDt) {
    if (!this.running) return;
    const t0 = performance.now();
    this._speedAccReal += Math.max(0.001, realDt);

    if (this.turboMode) {
      let guard = 0;
      while (this.running && (performance.now() - t0) < 22 && guard < 420) {
        guard++;
        this.executeOneStep(sys);
        if (this.checkResearchAndTierMilestones(sys)) break;
      }
    } else {
      const steps = Math.max(1, Math.min(20, this.liveSpeedMult || 1));
      for (let i = 0; i < steps && this.running; i++) {
        this.executeOneStep(sys);
        if (this.checkResearchAndTierMilestones(sys)) break;
      }
    }

    if (this._speedAccReal >= 0.4) {
      this.simHoursPerRealSec = Number((this._speedAccHours / this._speedAccReal).toFixed(1));
      this._speedAccHours = 0;
      this._speedAccReal = 0;
    }
  }
}