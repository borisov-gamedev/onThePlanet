import { CONFIG, CATALOG, STRUCTURE_DEFS } from '../config.js';

export class Player {
  constructor(inventory) {
    this.inventory = inventory;
    this.creativeGodMode = false;
    this.creativeSpeedMult = 1.0;
    this.resetState(0, 0);
  }

  resetState(x = 0, y = 0) {
    const P = CONFIG.PLAYER;
    this.x = x; this.y = y; this.facingRad = 0;
    this.alive = true; this.deathReason = '';

    this.hp = P.MAX_HP;
    this.hunger = P.MAX_HUNGER;
    this.thirst = P.MAX_THIRST;
    this.wakefulness = P.MAX_WAKE;

    this.bodyTemp = 20;
    this.sensorTempReading = 20;
    this.prevAmbientTemp = 20;
    this.effectiveComfortRange = { min: P.COMFORT_TEMP_MIN, max: P.COMFORT_TEMP_MAX };

    this.freezing = 0; this.overheating = 0; this.wetness = 0; this.burningTimer = 0;
    this.suffocation = 0; this.cryoBurn = 0; this.medTolerance = 0;
    this.acid = 0; this.toxicity = 0; this.radiation = 0; this.ambientRadLevel = 0;
    this.respawnShockHours = 0;
    this.implants = { ocular: 0, metabolic: 0, motor: 0, immune: 0 };
    this.inventory.implantCarryBonusKg = 0;
    this.inventory.carryLimitMult = 1.0;
    this.lastEnvNotices = [];
    this.lastEnvState = null;

    this.isSleepingInTent = false; this.isSleepingOnGround = false; this.isLongWaiting = false;
    this.longWaitBaseRootId = null;
    this.isHidingInTent = false; this.hidingTentId = null; this.hidingShelterKind = null;
    this.justExitedTent = false; this.isForcedSleeping = false; this.wantsForcedSleep = false;
    this.postAttackSleepDelayGameSec = 0;

    this.rates = { hp: 0, kc: -1, wt: -1, en: -1, tm: 0, fr: 0, oh: 0, wet: 0, suf: 0, cryo: 0, ac: 0, tx: 0, rd: 0 };
    this.activeHotbarIndex = -1;
    this.vx = 0; this.vy = 0;
    this.isInCryoPod = false; this.cryoPodId = null;
    this.inAnoxicZone = false; this.activeO2Pct = null; this.o2HoseDamaged = false;
    this.hitFlashTimer = 0; this.lungeX = 0; this.lungeY = 0; this.lungeTimer = 0;
    this.pendingNotices = [];
    this.attackCooldown = 0;
    this.inCombatTimer = 0;
    this.hitSlowPct = 0;
    this.hitSlowTimer = 0;
  }

  /**
   * Возрождение после смерти: HP 100%, сытость 60%, вода 60%, бодрость 70%
   * и дебафф «Шок возрождения» на 12 игровых часов (-15% скорости добычи/крафта и -15% макс. веса).
   */
  respawnAt(x = 0, y = 0) {
    const P = CONFIG.PLAYER;
    this.resetState(x, y);
    this.hp = P.MAX_HP;
    this.hunger = Math.round(P.MAX_HUNGER * 0.60);
    this.thirst = Math.round(P.MAX_THIRST * 0.60);
    this.wakefulness = Math.round(P.MAX_WAKE * 0.70);
    this.respawnShockHours = 12.0;
    this.inventory.carryLimitMult = 0.85;
  }

  hasRespawnShock() { return (this.respawnShockHours || 0) > 0.01; }
  getWorkSpeedMult() { return this.hasRespawnShock() ? 0.85 : 1.0; }
  getCraftSpeedMult() { return this.hasRespawnShock() ? 0.85 : 1.0; }

  getActiveBeltSlotInfo() {
    if (this.activeHotbarIndex < 0) return null;
    const slotIdx = this.activeHotbarIndex, slotId = `belt-${slotIdx + 1}`;
    const item = this.inventory.slots[slotId];
    return item ? { slotId, slotIdx, item, def: CATALOG[item.id] } : null;
  }

  getActiveWeapon() {
    const info = this.getActiveBeltSlotInfo();
    if (!info || !info.def?.isWeapon || (info.item.maxDurability && info.item.durability <= 0)) return null;
    return info;
  }

  getActiveTool() {
    const info = this.getActiveBeltSlotInfo();
    if (!info || !info.def?.isTool || (info.item.maxDurability && info.item.durability <= 0)) return null;
    return info;
  }

  getRangedAimConfig() {
    if (this.isHidingInTent || this.isSleepingInTent || this.isSleepingOnGround || this.isLongWaiting || this.isForcedSleeping) return null;
    const info = this.getActiveBeltSlotInfo();
    if (!info) return null;
    if (info.item.id === 'stone') return { kind: 'stone', maxM: CONFIG.PLAYER.STONE_THROW_MAX_M, spreadBase: CONFIG.COMBAT?.STONE_THROW_SPREAD_BASE ?? 0.42, spreadPerM: CONFIG.COMBAT?.STONE_THROW_SPREAD_PER_M ?? 0.22 };
    if (info.def?.isRanged && (!info.item.maxDurability || info.item.durability > 0)) {
      return { kind: 'ranged', maxM: info.def.range, spreadBase: info.def.spreadBase ?? 0.12, spreadPerM: info.def.spreadPerM ?? 0.06, info };
    }
    return null;
  }

  getImplantBonuses() {
    const im = this.implants || { ocular: 0, metabolic: 0, motor: 0, immune: 0 };
    const workMult = this.getWorkSpeedMult();
    return {
      spreadMult: [1.0, 0.85, 0.72, 0.60][im.ocular || 0],
      metabolicMult: [1.0, 0.85, 0.72, 0.60][im.metabolic || 0],
      speedMult: [1.0, 1.10, 1.20, 1.30][im.motor || 0],
      carryBonusKg: [0, 8, 16, 25][im.motor || 0],
      gatherMult: Number(([1.0, 1.15, 1.30, 1.45][im.motor || 0] * workMult).toFixed(3)),
      regenMult: [1.0, 1.5, 2.2, 3.0][im.immune || 0],
      toxAcidBonus: im.immune || 0,
      radBonusPct: (im.immune || 0) * 10,
      tolGainMult: [1.0, 0.85, 0.72, 0.60][im.immune || 0],
    };
  }

  getTotalResistances() {
    const res = this.inventory.getResistances();
    const imp = this.getImplantBonuses();
    res.toxicity += imp.toxAcidBonus;
    res.acid += imp.toxAcidBonus;
    res.radPct = Math.min(95, (res.radPct || 0) + imp.radBonusPct);
    return res;
  }

  canSprint() {
    if ((this.wakefulness / CONFIG.PLAYER.MAX_WAKE) < 0.30) return false;
    return this.inventory.getOverloadInfo().canSprint;
  }

  getCurrentSpeedMps(wantsSprint = false, moveDir = null, windInfo = null, windAngleRad = 0, windScale = 1.0) {
    const P = CONFIG.PLAYER;
    const ov = this.inventory.getOverloadInfo();
    if (!ov.canMove) return 0;

    let kmh = P.BASE_SPEED_KMH * ov.walkMult;
    if (wantsSprint && this.canSprint() && ov.sprintBonusMult > 0) {
      kmh += (P.SPRINT_SPEED_KMH - P.BASE_SPEED_KMH) * ov.sprintBonusMult;
    }

    const wakePct = this.wakefulness / P.MAX_WAKE;
    if (wakePct < 0.30) kmh *= (0.5 + 0.5 * (wakePct / 0.30));

    if (windScale > 0 && moveDir && windInfo && windInfo.movePenalty > 0) {
      const dot = moveDir.x * Math.cos(windAngleRad) + moveDir.y * Math.sin(windAngleRad);
      if (dot < 0) kmh *= (1 + dot * windInfo.movePenalty * windScale);
    }

    const armObj = this.inventory.slots['armor'], armDef = armObj && CATALOG[armObj.id];
    if (armDef?.isExoskeleton && (armObj.chargeEu ?? 0) > 0.01) kmh *= (armDef.exoSpeedMult || 1.25);
    kmh *= this.getImplantBonuses().speedMult;

    if (this.hitSlowTimer > 0 && this.hitSlowPct > 0) {
      kmh *= Math.max(0.15, 1 - this.hitSlowPct);
    }
    if (this.creativeSpeedMult && this.creativeSpeedMult !== 1) kmh *= this.creativeSpeedMult;
    return Math.max(0, kmh / 3.6);
  }

  getEffectiveComfortRange() { return this.effectiveComfortRange || this.inventory.getComfortRange(); }
  isTemperatureComfortable() { const { min, max } = this.getEffectiveComfortRange(); return this.bodyTemp >= min && this.bodyTemp <= max; }

  isAtmosphereAnoxic(biomeSample = {}) {
    const id = biomeSample.biomeId;
    if (id === 'magma_rifts' || id === 'cryo_crystals' || id === 'north_mountains' || id === 'south_mountains') return true;
    if ((biomeSample.toxLevel || 0) >= 3.5) return true;
    if ((biomeSample.acidLevel || 0) >= 3.5) return true;
    if ((biomeSample.radLevel || 0) >= 8.0) return true;
    if ((biomeSample.dustLevel || 0) >= 6.0) return true;
    return false;
  }

  isEnvironmentUncomfortable() {
    const res = this.getTotalResistances();
    return !this.isTemperatureComfortable() || this.burningTimer > 0 || this.suffocation > 5 ||
           this.cryoBurn > 5 || this.toxicity > res.toxicity || this.acid > res.acid;
  }

  computeCarriedRadiation() {
    let leadShieldPct = 0, leadCapKg = 0;
    let wornDustRad = 0, fuelRadEntries = [], otherRad = 0;
    for (const [sid, obj] of Object.entries(this.inventory.slots)) {
      if (!obj) continue;
      const def = CATALOG[obj.id];
      if (def?.leadShieldPct) {
        leadShieldPct = Math.max(leadShieldPct, def.leadShieldPct);
        leadCapKg += (def.leadOreCapacityKg || 20) * (obj.amount || 1);
      }
      const r = Math.max(obj.radLevel || 0, def?.radLevel || 0);
      if (r <= 0) continue;
      if (this.inventory.isWornSlot?.(sid)) {
        wornDustRad += r;
      } else if (def?.isRadioactiveFuel) {
        fuelRadEntries.push({ kg: obj.amount * (def.weight ?? 1), rate: r });
      } else {
        otherRad += r * Math.min(5, Math.max(0.25, obj.amount));
      }
    }
    const shieldMul = 1 - leadShieldPct / 100;
    let remCap = leadCapKg, fuelRad = 0;
    for (const e of fuelRadEntries) {
      const shieldedKg = Math.min(remCap, e.kg);
      const exposedKg = Math.max(0, e.kg - shieldedKg);
      remCap -= shieldedKg;
      fuelRad += (shieldedKg * shieldMul + exposedKg) * (e.rate * 0.35);
    }
    return wornDustRad + fuelRad + otherRad * shieldMul;
  }

  applyMedicine(def) {
    if (!def) return null;
    const effMult = Math.max(0.20, 1 - (this.medTolerance / 100) * 0.80);
    const hpGain = def.healHp ? Number((def.healHp * effMult).toFixed(1)) : 0;
    const toxCure = def.cureTox ? Number((def.cureTox * effMult).toFixed(1)) : 0;
    const acidCure = def.cureAcid ? Number((def.cureAcid * effMult).toFixed(1)) : 0;
    const radCure = def.cureRad ? Number((def.cureRad * effMult).toFixed(1)) : 0;
    const wakeGain = def.wakeGain ? Number((def.wakeGain * effMult).toFixed(1)) : 0;

    if (hpGain > 0) this.hp = Math.min(CONFIG.PLAYER.MAX_HP, this.hp + hpGain);
    if (toxCure > 0) this.toxicity = Math.max(0, this.toxicity - toxCure);
    if (acidCure > 0) this.acid = Math.max(0, this.acid - acidCure);
    if (radCure > 0) this.radiation = Math.max(0, this.radiation - radCure);
    if (wakeGain > 0) this.wakefulness = Math.min(CONFIG.PLAYER.MAX_WAKE, this.wakefulness + wakeGain);

    const baseTol = def.toleranceGain ?? (def.medTier === 1 ? 18 : def.medTier === 2 ? 11 : 6);
    this.medTolerance = Math.min(100, Number((this.medTolerance + baseTol * this.getImplantBonuses().tolGainMult).toFixed(1)));
    return { hpGain, toxCure, acidCure, radCure, wakeGain, effPct: Math.round(effMult * 100), tolNow: Math.round(this.medTolerance) };
  }

  extractImplantsOnDeath() {
    const dropped = [];
    for (const [slot, lvl] of Object.entries(this.implants || {})) if (lvl > 0) dropped.push({ id: `implant_${slot}`, amount: lvl });
    this.implants = { ocular: 0, metabolic: 0, motor: 0, immune: 0 };
    this.inventory.implantCarryBonusKg = 0;
    return dropped;
  }

  update(realDt, gameDt, input, env) {
    if (!this.alive) return;
    const P = CONFIG.PLAYER, WCFG = CONFIG.WETNESS;
    const SCFG = CONFIG.SUFFOCATION || { EDGE_HOURS: 3.0, CENTER_MINUTES: 20, DECAY_PCT_PER_HR: 60 };
    const gameHours = gameDt / 3600;
    const scaledDt = gameDt / Math.max(1, CONFIG.GAME_TIME_SCALE || 12);

    if ((this.respawnShockHours || 0) > 0) {
      this.respawnShockHours = Math.max(0, Number((this.respawnShockHours - gameHours).toFixed(3)));
    }
    this.inventory.carryLimitMult = this.hasRespawnShock() ? 0.85 : 1.0;

    const imp = this.getImplantBonuses();
    this.inventory.implantCarryBonusKg = imp.carryBonusKg;
    const res = this.getTotalResistances();
    const ov = this.inventory.getOverloadInfo();
    this.lastEnvNotices = (this.pendingNotices || []).splice(0);

    if (!this.isLongWaiting) this.longWaitBaseRootId = null;

    this.hitFlashTimer = Math.max(0, (this.hitFlashTimer || 0) - realDt);
    this.lungeTimer = Math.max(0, (this.lungeTimer || 0) - realDt);
    this.attackCooldown = Math.max(0, this.attackCooldown - realDt);
    this.inCombatTimer = Math.max(0, this.inCombatTimer - realDt);

    if (this.isInCryoPod) {
      this.vx = 0; this.vy = 0;
      this.rates = { hp: 0, kc: 0, wt: 0, en: 0, tm: 0, fr: 0, oh: 0, wet: 0, suf: 0, cryo: 0, ac: 0, tx: 0, rd: 0 };
      return;
    }
    if (this.hitSlowTimer > 0) {
      this.hitSlowTimer = Math.max(0, this.hitSlowTimer - realDt);
      if (this.hitSlowTimer <= 0) this.hitSlowPct = 0;
    }
    this.postAttackSleepDelayGameSec = Math.max(0, this.postAttackSleepDelayGameSec - gameDt);
    if (this.activeHotbarIndex >= this.inventory.getBeltSlotCount()) this.activeHotbarIndex = -1;

    const sleeping = this.isSleepingInTent || this.isSleepingOnGround || this.isLongWaiting || this.isForcedSleeping;
    const inPortableShelter = this.isHidingInTent || this.isSleepingInTent;
    const shelterDef = inPortableShelter && this.hidingShelterKind ? STRUCTURE_DEFS[this.hidingShelterKind] : null;
    const shelterWindBlock = shelterDef?.windBlockFactor ?? 1.0;

    let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const tryingToMove = !sleeping && (dx !== 0 || dy !== 0);
    if (this.isHidingInTent && tryingToMove) {
      this.isHidingInTent = false; this.hidingTentId = null; this.hidingShelterKind = null; this.justExitedTent = true;
    }

    const biomeSample = env.biomeSample || {};
    const polarStormWindExtra = (biomeSample.polarStorm || 0) * 0.85;
    const biomeWindMult = (biomeSample.windMult ?? 1.0) + polarStormWindExtra;

    let windScale = 1.0;
    if (env.inDome) windScale = 0;
    else if (inPortableShelter) windScale = Math.max(0, 1 - shelterWindBlock);
    else {
      if (env.underBigTree) windScale *= (1 / 3);
      if (env.windReduction) windScale *= Math.max(0.15, 1 - env.windReduction);
    }

    let moveDir = null;
    if (tryingToMove) { const len = Math.hypot(dx, dy); dx /= len; dy /= len; moveDir = { x: dx, y: dy }; }
    const wantsSprint = !input.sprint;
    const speed = tryingToMove ? this.getCurrentSpeedMps(wantsSprint, moveDir, env.windInfo, env.windAngleRad, windScale * biomeWindMult) : 0;
    const actuallyMoving = tryingToMove && speed > 0.001;
    const isActuallySprinting = actuallyMoving && wantsSprint && this.canSprint() && ov.sprintBonusMult > 0;
    const sprintFrac = isActuallySprinting ? ov.sprintBonusMult : 0;

    if (sleeping) {
      this.vx = 0; this.vy = 0;
    } else {
      const MV = CONFIG.MOVEMENT || {};
      const targetVx = actuallyMoving ? dx * speed : 0;
      const targetVy = actuallyMoving ? dy * speed : 0;
      const curVx = this.vx || 0, curVy = this.vy || 0;
      const curSpd = Math.hypot(curVx, curVy), tgtSpd = Math.hypot(targetVx, targetVy);
      const refSpd = Math.max(speed || 0, curSpd, 0.25);
      const rampSec = tgtSpd > curSpd + 0.01 ? (MV.ACCEL_TIME_SEC ?? 0.15) : (MV.DECEL_TIME_SEC ?? 0.05);
      const dvx = targetVx - curVx, dvy = targetVy - curVy, dLen = Math.hypot(dvx, dvy);
      const maxStep = (refSpd / Math.max(0.02, rampSec)) * realDt;
      if (dLen <= maxStep || dLen < 1e-4) { this.vx = targetVx; this.vy = targetVy; }
      else { this.vx = curVx + (dvx / dLen) * maxStep; this.vy = curVy + (dvy / dLen) * maxStep; }

      const actSpd = Math.hypot(this.vx, this.vy);
      if (actSpd > 0.005) {
        const oldX = this.x, oldY = this.y;
        let nextX = this.x + this.vx * realDt, nextY = this.y + this.vy * realDt;
        if (env.constrainMove) { const c = env.constrainMove(this.x, this.y, nextX, nextY); nextX = c.x; nextY = c.y; }
        if (env.constrainWater) { const w = env.constrainWater(this.x, this.y, nextX, nextY); nextX = w.x; nextY = w.y; }
        if (env.constrainMountains) { const m = env.constrainMountains(this.x, this.y, nextX, nextY); nextX = m.x; nextY = m.y; }
        if (env.constrainCliffs) { const cl = env.constrainCliffs(this.x, this.y, nextX, nextY); nextX = cl.x; nextY = cl.y; }
        if (env.constrainObjects) { const ob = env.constrainObjects(this.x, this.y, nextX, nextY); nextX = ob.x; nextY = ob.y; }
        if (Math.abs(nextX - (oldX + this.vx * realDt)) > 0.01) this.vx *= 0.2;
        if (Math.abs(nextY - (oldY + this.vy * realDt)) > 0.01) this.vy *= 0.2;
        this.x = nextX; this.y = nextY;
      }
    }

    const humidity = env.inDome ? 0.35 : (env.humidity ?? biomeSample.humidity ?? 0.5);
    const effWindMult = 1 + ((env.windInfo?.envMult || 1.0) * biomeWindMult - 1) * windScale;
    const humidityCoupling = env.inDome ? 1.0 : (1 + humidity * 0.45);
    const envCoupling = effWindMult * humidityCoupling;

    // Намокание
    const prevWet = this.wetness, rainLvl = env.skyInfo?.rainLevel || 0, windLvl = env.windInfo?.level || 0;
    if (env.waterInfo?.inWater) this.wetness = Math.max(this.wetness, Math.min(100, env.waterInfo.depthFrac * 100));

    let effRainMult = 1.0;
    if (env.inDome) effRainMult = 0;
    else if (inPortableShelter) effRainMult = (this.hidingShelterKind === 'hut' && rainLvl >= 3) ? 0.25 : 0;
    else if (env.underCanopy) effRainMult = (rainLvl >= 3 && windLvl >= 3) ? (WCFG.CANOPY_STORM_MULT || 0.18) : 0;
    else if (env.underBigTree) effRainMult = WCFG.BIG_TREE_RAIN_MULT || 0.45;
    effRainMult *= (res.rainMult ?? 1.0);

    const baseAirTemp = env.overrideTemp !== null && env.overrideTemp !== undefined ? env.overrideTemp : env.ambientTemp;
    const windChillUndo = -(env.windInfo?.tempDelta || 0) * (1 - windScale);
    let localAirTemp = baseAirTemp + windChillUndo + env.campfireTempBonus;

    // Охлаждающий / Климат-костюм (проверка и Хладагента, и заряда EU для Климат-костюма)
    const outerObj = this.inventory.slots['outerwear'], outerDef = outerObj && CATALOG[outerObj.id];
    let coolingActiveC = 0;
    if (outerDef?.isCoolingSuit && (outerObj.coolantCharge ?? 100) > 0 && (!outerDef.usesCharge || (outerObj.chargeEu ?? 0) > 0.01)) {
      if (outerObj.coolingOn !== false && (localAirTemp > 28 || outerObj.forceCool)) {
        coolingActiveC = outerDef.coolingPowerC || 28;
        outerObj.coolantCharge = Math.max(0, Number(((outerObj.coolantCharge ?? 100) - 4.5 * gameHours).toFixed(2)));
        localAirTemp -= coolingActiveC;
      }
    }

    const rainGainPerHr = (WCFG.RAIN_PCT_PER_HR?.[rainLvl] || 0) * effRainMult;
    if (rainGainPerHr > 0.01) this.wetness = Math.min(100, this.wetness + rainGainPerHr * gameHours);
    else if (!env.waterInfo?.inWater && this.wetness > 0) {
      const dryRateHr = (WCFG.DRY_BASE_PCT_PER_HR || 16) * Math.max(0.25, (localAirTemp - 4) / 20) * (1.2 - humidity * 0.4) + (env.campfireTempBonus > 1.5 ? (WCFG.DRY_FIRE_BONUS_PCT_PER_HR || 55) : 0);
      this.wetness = Math.max(0, this.wetness - dryRateHr * gameHours);
    }
    const wetDeltaHr = gameHours > 0 ? (this.wetness - prevWet) / gameHours : 0;
    this.rates.wet = wetDeltaHr > 40 ? 3 : wetDeltaHr > 15 ? 2 : wetDeltaHr > 0.5 ? 1 : wetDeltaHr < -40 ? -3 : wetDeltaHr < -15 ? -2 : wetDeltaHr < -0.5 ? -1 : 0;

    // Терморегуляция и крио-ожог
    const baseComfort = this.inventory.getComfortRange(), wFrac = this.wetness / 100;
    const cMin = Number((baseComfort.min + (Math.max(baseComfort.min, env.ambientTemp) - baseComfort.min) * wFrac).toFixed(1));
    const cMax = Number((baseComfort.max + (WCFG.MAX_HEAT_COMFORT_BONUS || 15) * wFrac).toFixed(1));
    this.effectiveComfortRange = { min: cMin, max: cMax };

    const sensorTarget = env.inLava ? localAirTemp : (env.standingOnFire ? 1000 : localAirTemp);
    const prevBody = this.bodyTemp, wetSpeedMult = 1 + wFrac * (WCFG.THERMAL_SPEED_MULT_AT_100 || 2.2);
    const clampedTarget = Math.min(1250, Math.max(-250, localAirTemp));
    const shelterCoolFactor = (inPortableShelter && clampedTarget < this.bodyTemp) ? (shelterDef?.coolSlowFactor ?? 0.38) : 1.0;

    this.bodyTemp += (clampedTarget - this.bodyTemp) * (1 - Math.exp(-(0.14 * envCoupling * wetSpeedMult * shelterCoolFactor) * scaledDt));
    const hotFast = Boolean(env.inLava || env.standingOnFire || localAirTemp >= 300);
    const sensorDt = hotFast ? Math.max(realDt, scaledDt) : scaledDt;
    this.sensorTempReading += (sensorTarget - this.sensorTempReading) * (1 - Math.exp(-(hotFast ? 3.5 : 0.4) * sensorDt));

    const bodyRatePerScaledSec = scaledDt > 0.0001 ? (this.bodyTemp - prevBody) / scaledDt : 0;
    const ambientTrend = gameHours > 0 ? (localAirTemp - this.prevAmbientTemp) / gameHours : 0;
    this.prevAmbientTemp = localAirTemp;

    const activityHeat = isActuallySprinting ? (1.5 + 3.5 * sprintFrac) : (env.isWorking ? 3.0 : (actuallyMoving ? 1.5 : 0));
    const coreTempForCold = this.bodyTemp + activityHeat;

    let hpDeltaPerScaledSec = 0, burnDamageReal = 0;
    if (env.standingOnFire || env.inLava) this.burningTimer = 1.6;
    if (this.burningTimer > 0) {
      this.burningTimer = Math.max(0, this.burningTimer - realDt);
      burnDamageReal = CONFIG.CAMPFIRE.BURN_DPS_HP * realDt;
      if (this.freezing > 0) this.freezing = Math.max(0, this.freezing - 1.5 * scaledDt);
    }

    const hasAntiExt = Boolean(outerDef?.antiExtremeBurn && (outerObj?.coolantCharge ?? 0) > 0.01 && (outerObj?.chargeEu ?? 0) > 0.01);
    const prevCryo = this.cryoBurn;
    if (!hasAntiExt && ((coolingActiveC > 0 && localAirTemp < -10) || (!env.inDome && localAirTemp < -35 && coreTempForCold < cMin - 15))) {
      const cryoRate = 28 + Math.max(0, (-35 - localAirTemp) * 0.55);
      this.cryoBurn = Math.min(100, this.cryoBurn + cryoRate * gameHours);
    } else if (this.cryoBurn > 0) this.cryoBurn = Math.max(0, this.cryoBurn - 22 * gameHours);
    if (!hasAntiExt && !env.inDome && localAirTemp > 90 && this.bodyTemp > cMax + 30) {
      burnDamageReal += Math.min(35, (localAirTemp - 90) * 0.055) * realDt;
      if (localAirTemp > 170) this.burningTimer = Math.max(this.burningTimer, 0.9);
    }
    const cryoDeltaHr = gameHours > 0 ? (this.cryoBurn - prevCryo) / gameHours : 0;
    this.rates.cryo = cryoDeltaHr > 10 ? 2 : cryoDeltaHr > 0.5 ? 1 : cryoDeltaHr < -10 ? -2 : cryoDeltaHr < -0.5 ? -1 : 0;
    if (this.cryoBurn > 5) hpDeltaPerScaledSec -= (this.cryoBurn / 100) * 0.7;

    let frDelta = 0, ohDelta = 0;
    if (coreTempForCold < cMin) {
      const diff = cMin - coreTempForCold;
      frDelta = diff * 1.9 * envCoupling * wetSpeedMult * shelterCoolFactor * gameHours;
      this.freezing = Math.min(100, this.freezing + frDelta);
      if (this.overheating > 0) { ohDelta = -Math.min(this.overheating, (diff + 6) * 2.2 * gameHours); this.overheating = Math.max(0, this.overheating + ohDelta); }
    } else if (this.bodyTemp > cMax) {
      const diff = this.bodyTemp - cMax;
      ohDelta = diff * 1.25 * envCoupling * gameHours;
      this.overheating = Math.min(100, this.overheating + ohDelta);
      if (this.freezing > 0) { frDelta = -Math.min(this.freezing, Math.min(35, (diff + 5) * 2.6) * gameHours); this.freezing = Math.max(0, this.freezing + frDelta); }
    } else {
      if (this.freezing > 0) { frDelta = -Math.min(this.freezing, Math.min(38, Math.max(1.5, coreTempForCold - cMin + 2.5) * 2.8 + (env.campfireTempBonus > 2 || env.inDome ? 12 : 0)) * gameHours); this.freezing = Math.max(0, this.freezing + frDelta); }
      if (this.overheating > 0) { ohDelta = -Math.min(this.overheating, Math.min(30, Math.max(1.5, cMax - this.bodyTemp + 2.5) * 2.2 + (env.inDome ? 10 : 0)) * gameHours); this.overheating = Math.max(0, this.overheating + ohDelta); }
    }
    if (this.creativeGodMode) { this.freezing = 0; this.overheating = 0; this.cryoBurn = 0; this.burningTimer = 0; this.wetness = 0; }
    if (this.freezing >= 100) { this.hp = 0; this.alive = false; this.deathReason = 'Вы погибли от критического переохлаждения (100%).'; return; }
    if (this.overheating >= 100) { this.hp = 0; this.alive = false; this.deathReason = 'Вы погибли от теплового удара (100% перегрев).'; return; }

    // Угрозы среды: пыль/удушье, токсины, кислота, радиация
    const dh = env.domeHazards || { dust: 0, tox: 0, acid: 0, rad: 0 };
    const inSealedAir = Boolean(env.inDome && (env.airPurified || env.inDome.powered));
    const effDust = inSealedAir ? (dh.dust || 0) : (biomeSample.dustLevel || 0);
    const effToxAir = inSealedAir ? (dh.tox || 0) : (biomeSample.toxLevel || 0);
    const effAcid = (env.inDome ? (dh.acid || 0) : (biomeSample.acidLevel || 0)) + ((!env.inDome && !inPortableShelter && !env.underCanopy && biomeSample.acidRain && rainLvl > 0) ? (rainLvl * 1.5) : 0);

    const respObj = this.inventory.slots['respirator'], respDef = respObj && CATALOG[respObj.id];
    if (respDef?.usesFilter && (respObj.filterCharge ?? 0) > 0 && (effDust > 0 || effToxAir > 0 || effAcid > 0)) {
      const prevF = respObj.filterCharge;
      respObj.filterCharge = Math.max(0, Number((respObj.filterCharge - (effDust * 1.6 + effToxAir * 1.3 + effAcid * 1.5) * effWindMult * gameHours).toFixed(2)));
      if (prevF > 0 && respObj.filterCharge <= 0) this.lastEnvNotices.push({ text: `Фильтр в «${respDef.name}» исчерпан (0%)!`, type: 'danger' });
    }

    const O2CFG = CONFIG.OXYGEN || { TANK_HOURS_BASE: 6.0, SPRINT_MULT: 2.4, REGEN_BONUS_MULT: 0.8, LEAK_PCT_PER_HR: 55.0 };
    const anoxic = !inSealedAir && this.isAtmosphereAnoxic(biomeSample);
    this.inAnoxicZone = anoxic;
    const isHealingPrelim = this.hp < P.MAX_HP && this.hunger > P.MAX_HUNGER * 0.25 && this.thirst > P.MAX_THIRST * 0.25 &&
      this.wakefulness > 15 && this.freezing < 5 && this.overheating < 5 && this.burningTimer <= 0 &&
      this.cryoBurn < 5 && this.suffocation < 10 && this.toxicity <= res.toxicity && this.acid <= res.acid && this.radiation < 5;

    const allTanks = this.inventory.findAllOxygenTanks ? this.inventory.findAllOxygenTanks() : [];
    const activeTank = this.inventory.findActiveOxygenTank ? this.inventory.findActiveOxygenTank() : null;
    if (this.creativeGodMode) {
      for (const tk of allTanks) { tk.item.o2Pct = 100; tk.item.hoseDamaged = false; }
    } else if (gameHours > 0) {
      for (const tk of allTanks) {
        if (tk.item.hoseDamaged && (tk.item.o2Pct ?? 0) > 0 && tk !== activeTank) {
          tk.item.o2Pct = Math.max(0, Number(((tk.item.o2Pct ?? 0) - (O2CFG.LEAK_PCT_PER_HR || 55.0) * 0.65 * gameHours).toFixed(2)));
        }
      }
      if (activeTank && anoxic) {
        const baseHr = activeTank.def.o2HoursBase || O2CFG.TANK_HOURS_BASE || 6.0;
        let drainPctHr = (100 / baseHr) * (isActuallySprinting ? (O2CFG.SPRINT_MULT || 2.4) : (actuallyMoving ? 1.15 : 1.0));
        if (isHealingPrelim) drainPctHr += (100 / baseHr) * (O2CFG.REGEN_BONUS_MULT || 0.8);
        if (activeTank.item.hoseDamaged) drainPctHr += (O2CFG.LEAK_PCT_PER_HR || 55.0);
        const prevO2 = activeTank.item.o2Pct ?? 100;
        activeTank.item.o2Pct = Math.max(0, Number((prevO2 - drainPctHr * gameHours).toFixed(2)));
        if (prevO2 > 0 && activeTank.item.o2Pct <= 0.01) {
          this.lastEnvNotices.push({ text: 'Кислород в баллоне закончился!', type: 'danger' });
        }
      } else if (activeTank && activeTank.item.hoseDamaged && (activeTank.item.o2Pct ?? 0) > 0) {
        activeTank.item.o2Pct = Math.max(0, Number(((activeTank.item.o2Pct ?? 0) - (O2CFG.LEAK_PCT_PER_HR || 55.0) * 0.55 * gameHours).toFixed(2)));
      }
    }
    const displayTank = activeTank || allTanks[0] || null;
    this.activeO2Pct = displayTank ? Math.round(displayTank.item.o2Pct ?? 0) : null;
    this.o2HoseDamaged = Boolean(displayTank?.item?.hoseDamaged);
    const hasBreathableO2 = Boolean(activeTank && (activeTank.item.o2Pct ?? 0) > 0.05);

    const prevSuf = this.suffocation, excessDust = Math.max(0, effDust - (res.dustMax || 0));
    if (anoxic && !hasBreathableO2) {
      const anoxRateHr = 100 / (isActuallySprinting ? 0.09 : 0.16);
      this.suffocation = Math.min(100, this.suffocation + anoxRateHr * gameHours);
    } else if (excessDust > 0.01) {
      const baseEdgeRate = 100 / (SCFG.EDGE_HOURS || 3.0), centerRate = 100 / ((SCFG.CENTER_MINUTES || 20) / 60);
      const rawRateHr = excessDust <= 1 ? baseEdgeRate * excessDust : baseEdgeRate + ((excessDust - 1) / 9) * (centerRate - baseEdgeRate);
      this.suffocation = Math.min(100, this.suffocation + rawRateHr * (1 + Math.max(0, effWindMult - 1) * 0.35) * gameHours);
    } else if (this.suffocation > 0) {
      this.suffocation = Math.max(0, this.suffocation - (env.airPurified || hasBreathableO2 ? 100 : (SCFG.DECAY_PCT_PER_HR || 60)) * gameHours);
    }
    const sufDeltaHr = gameHours > 0 ? (this.suffocation - prevSuf) / gameHours : 0;
    this.rates.suf = sufDeltaHr > 120 ? 3 : sufDeltaHr > 45 ? 2 : sufDeltaHr > 0.5 ? 1 : sufDeltaHr < -40 ? -2 : sufDeltaHr < -0.5 ? -1 : 0;
    if (this.creativeGodMode) this.suffocation = 0;
    if (this.suffocation >= 100) {
      this.hp = 0; this.alive = false;
      this.deathReason = anoxic
        ? 'Вы задохнулись в непригодной атмосфере! Нужен заполненный Баллон с кислородом (или гермокупол).'
        : 'Вы погибли от удушья (100% пыли в лёгких). Нужен Респиратор (≤5) или Противогаз (≤30).';
      return;
    }

    const prevTox = this.toxicity;
    if (effToxAir > 0.05) { const tT = effToxAir * envCoupling; if (this.toxicity < tT) this.toxicity = Math.min(tT, this.toxicity + effToxAir * 0.85 * envCoupling * gameHours); }

    const prevAcid = this.acid;
    if (effAcid > 0.05) {
      const tA = effAcid * envCoupling;
      if (this.acid < tA) this.acid = Math.min(tA, this.acid + effAcid * 0.9 * envCoupling * gameHours);
      if (!res.hasAcidSuit && outerObj && outerDef && !outerDef.acidSuit) {
        outerObj.acidWear = (outerObj.acidWear || 0) + effAcid * 3.8 * gameHours;
        if (outerObj.acidWear >= 100) { delete this.inventory.slots['outerwear']; this.lastEnvNotices.push({ text: `Кислота разъела «${outerDef.name}»! Нужен Химзащитный костюм.`, type: 'danger' }); }
      }
    }

    const prevRad = this.radiation;
    const ambientRad = (biomeSample.radLevel || 0) * (env.inDome ? (env.inDome.kind === 'composite_dome' ? 0.05 : 0.30) : 1.0) + (env.inDome ? (env.domeHazards?.rad || 0) * 0.65 : 0);
    const carriedRad = this.computeCarriedRadiation();
    this.ambientRadLevel = Number((ambientRad + carriedRad).toFixed(2));
    this.lastEnvState = {
      baseAirTemp: Number(baseAirTemp.toFixed(1)),
      localAirTemp: Number(localAirTemp.toFixed(1)),
      inDome: Boolean(env.inDome),
      effDust: Number(effDust.toFixed(2)),
      effToxAir: Number(effToxAir.toFixed(2)),
      effAcid: Number(effAcid.toFixed(2)),
      ambientRad: Number(ambientRad.toFixed(2)),
      carriedRad: Number(carriedRad.toFixed(2)),
    };
    const totalRadInput = ambientRad * 1.5 + carriedRad * 0.7;
    if (totalRadInput > 0.05) this.radiation = Math.min(100, this.radiation + totalRadInput * (1 - (res.radPct || 0) / 100) * gameHours);

    // Голод, жажда, бодрость (с линейным множителем нагрузки effortMult: 100%→150%→200%→250%)
    const canRegen = this.hp < P.MAX_HP && this.hunger > P.MAX_HUNGER * 0.25 && this.thirst > P.MAX_THIRST * 0.25 &&
      this.wakefulness > 15 && this.freezing < 5 && this.overheating < 5 && this.burningTimer <= 0 &&
      this.cryoBurn < 5 && this.suffocation < 10 && this.toxicity <= res.toxicity && this.acid <= res.acid && this.radiation < 5;
    const isFreezingStress = this.freezing > 0.5 || coreTempForCold < cMin;
    const isOverheatStress = this.overheating > 0.5 || this.bodyTemp > cMax;

    const TR = P.THIRST_RATES_HR, HR = P.HUNGER_RATES_HR, WR = P.WAKE_RATES_HR;
    let thirstRateHr = sleeping
      ? TR.sleep
      : actuallyMoving
        ? (TR.walk + (TR.sprint - TR.walk) * sprintFrac)
        : TR.idle;
    if (isOverheatStress) thirstRateHr += TR.overheatExtra * humidityCoupling;

    let hungerRateHr = sleeping
      ? HR.sleep
      : (actuallyMoving ? (HR.walk + (HR.sprint - HR.walk) * sprintFrac) : HR.idle) * ov.effortMult;
    if (isFreezingStress) hungerRateHr += HR.freezingExtra;
    if (canRegen) hungerRateHr += HR.healingExtra;

    let wakeDrainHr = sleeping
      ? 0
      : (actuallyMoving ? (WR.walk + (WR.sprint - WR.walk) * sprintFrac) : WR.idle) * ov.effortMult;
    if (!sleeping) {
      if (isFreezingStress || isOverheatStress) wakeDrainHr += WR.tempStressExtra;
      if (canRegen) wakeDrainHr += WR.healingExtra;
    }

    this.hunger = Math.max(0, this.hunger - hungerRateHr * imp.metabolicMult * gameHours);
    this.thirst = Math.max(0, this.thirst - thirstRateHr * imp.metabolicMult * gameHours);
    if (this.isLongWaiting) {
      if (env.structures) {
        const rootId = this.longWaitBaseRootId || this.hidingTentId || env.inDome?.id || null;
        const rootSt = (rootId && env.structures.findById(rootId)) || env.structures.findBaseRootNear(this.x, this.y);
        if (rootSt) env.structures.autoConsumeBaseForWait(this, rootSt);
        else this.inventory.autoConsumeForWait(this);
      } else {
        this.inventory.autoConsumeForWait(this);
      }
    }
    if (sleeping) this.wakefulness = Math.min(P.MAX_WAKE, this.wakefulness + (WR.sleepGain || 12.5) * gameHours);
    else this.wakefulness = Math.max(0, this.wakefulness - wakeDrainHr * gameHours);

    if (this.medTolerance > 0) this.medTolerance = Math.max(0, Number((this.medTolerance - (sleeping ? 14 : 8) * gameHours).toFixed(2)));

    this.wantsForcedSleep = false;
    if (this.wakefulness <= 0.001 && !sleeping) {
      if (this.isEnvironmentUncomfortable()) hpDeltaPerScaledSec -= 0.55;
      else if (this.postAttackSleepDelayGameSec <= 0 && this.inCombatTimer <= 0 && !env.monsterThreat) this.wantsForcedSleep = true;
    }

    if (canRegen) hpDeltaPerScaledSec += P.PASSIVE_REGEN_PER_SEC * imp.regenMult;
    if (this.toxicity > 0) {
      if (this.toxicity > res.toxicity) hpDeltaPerScaledSec -= (this.toxicity - res.toxicity) * 0.45;
      if (effToxAir <= 0.05) this.toxicity = Math.max(0, this.toxicity - P.TOXIC_DECAY_PER_SEC * (env.airPurified ? 2.5 : 1.0) * scaledDt);
    }
    if (this.acid > 0) {
      if (this.acid > res.acid) hpDeltaPerScaledSec -= (this.acid - res.acid) * 0.5;
      if (effAcid <= 0.05) this.acid = Math.max(0, this.acid - 0.025 * scaledDt);
    }
    if (this.radiation > 0) {
      hpDeltaPerScaledSec -= this.radiation * 0.014 * (1 - (res.radPct || 0) / 100);
      if (totalRadInput <= 0.05) this.radiation = Math.max(0, this.radiation - P.RAD_DECAY_PER_SEC * scaledDt);
    }
    if (this.hunger <= 0) hpDeltaPerScaledSec -= 0.25;
    if (this.thirst <= 0) hpDeltaPerScaledSec -= 0.35;

    this.hp = Math.max(0, Math.min(P.MAX_HP, this.hp + hpDeltaPerScaledSec * scaledDt - burnDamageReal));
    if (this.creativeGodMode) {
      this.hp = P.MAX_HP; this.hunger = P.MAX_HUNGER; this.thirst = P.MAX_THIRST; this.wakefulness = P.MAX_WAKE;
      this.acid = 0; this.toxicity = 0; this.radiation = 0; this.respawnShockHours = 0; this.medTolerance = 0; this.wantsForcedSleep = false;
    }
    if (this.hp <= 0) {
      this.alive = false;
      if (!this.deathReason) {
        if (this.burningTimer > 0) this.deathReason = 'Вы сгорели в огне.';
        else if (this.radiation > 15) this.deathReason = 'Вы погибли от острой лучевой болезни (радиация).';
        else if (this.acid > res.acid) this.deathReason = 'Вы погибли от тяжёлых кислотных ожогов.';
        else if (this.toxicity > res.toxicity) this.deathReason = 'Вы погибли от смертельного отравления токсинами.';
        else this.deathReason = 'Вы погибли от истощения и ран.';
      }
    }

    const totalHpVisualRate = hpDeltaPerScaledSec - (burnDamageReal > 0 ? CONFIG.CAMPFIRE.BURN_DPS_HP : 0);
    this.rates.hp = totalHpVisualRate > 0.03 ? (totalHpVisualRate > 0.4 ? 2 : 1) : totalHpVisualRate < -5 ? -3 : totalHpVisualRate < -0.25 ? -2 : totalHpVisualRate < -0.01 ? -1 : 0;
    this.rates.kc = hungerRateHr >= 240 ? -3 : hungerRateHr >= 135 ? -2 : -1;
    this.rates.wt = thirstRateHr >= 240 ? -3 : thirstRateHr >= 165 ? -2 : -1;
    this.rates.en = sleeping ? 2 : (wakeDrainHr >= 14 ? -3 : wakeDrainHr >= 7.5 ? -2 : -1);

    const frRateHr = gameHours > 0 ? frDelta / gameHours : 0, ohRateHr = gameHours > 0 ? ohDelta / gameHours : 0;
    this.rates.fr = frRateHr > 18 ? 3 : frRateHr > 8 ? 2 : frRateHr > 0.2 ? 1 : frRateHr < -18 ? -3 : frRateHr < -8 ? -2 : frRateHr < -0.2 ? -1 : 0;
    this.rates.oh = ohRateHr > 18 ? 3 : ohRateHr > 8 ? 2 : ohRateHr > 0.2 ? 1 : ohRateHr < -18 ? -3 : ohRateHr < -8 ? -2 : ohRateHr < -0.2 ? -1 : 0;
    const absBody = Math.abs(bodyRatePerScaledSec);
    this.rates.tm = absBody > 0.008 ? Math.sign(bodyRatePerScaledSec) * (absBody > 0.9 ? 3 : absBody > 0.25 ? 2 : 1) : Math.abs(ambientTrend) > 0.25 ? Math.sign(ambientTrend) : 0;

    const acDelta = gameHours > 0 ? (this.acid - prevAcid) / gameHours : 0;
    const txDelta = gameHours > 0 ? (this.toxicity - prevTox) / gameHours : 0;
    const rdDelta = gameHours > 0 ? (this.radiation - prevRad) / gameHours : 0;
    this.rates.ac = acDelta > 2 ? 2 : acDelta > 0.05 ? 1 : this.acid > 0 ? -1 : 0;
    this.rates.tx = txDelta > 2 ? 2 : txDelta > 0.05 ? 1 : this.toxicity > 0 ? -1 : 0;
    this.rates.rd = rdDelta > 4 ? 2 : rdDelta > 0.05 ? 1 : this.radiation > 0 ? -1 : 0;
  }

  getProtectedHazardsIfRemoved(equipSlotId, replacementObj = null) {
    const inv = this.inventory;
    const curObj = inv.slots[equipSlotId];
    if (!curObj || !CATALOG[curObj.id]) return [];

    const snapStats = () => {
      const res = this.getTotalResistances();
      const baseC = inv.getComfortRange();
      const wFrac = (this.wetness || 0) / 100;
      const amb = this.lastEnvState?.baseAirTemp ?? this.bodyTemp;
      const cMin = baseC.min + (Math.max(baseC.min, amb) - baseC.min) * wFrac;
      const cMax = baseC.max + (CONFIG.WETNESS.MAX_HEAT_COMFORT_BONUS || 15) * wFrac;
      const outObj = inv.slots['outerwear'], outDef = outObj && CATALOG[outObj.id];
      const hasCool = Boolean(outDef?.isCoolingSuit && (outObj.coolantCharge ?? 100) > 0 && (!outDef.usesCharge || (outObj.chargeEu ?? 0) > 0.01));
      const coolPow = hasCool ? (outDef.coolingPowerC || 28) : 0;
      const hasAntiExt = Boolean(outDef?.antiExtremeBurn && (outObj.coolantCharge ?? 0) > 0.01 && (outObj.chargeEu ?? 0) > 0.01);
      return { res, cMin, cMax, hasCool, coolPow, hasAntiExt };
    };

    const before = snapStats();
    if (replacementObj) inv.slots[equipSlotId] = replacementObj;
    else delete inv.slots[equipSlotId];
    const after = snapStats();
    inv.slots[equipSlotId] = curObj;

    const env = this.lastEnvState || { baseAirTemp: this.bodyTemp, localAirTemp: this.bodyTemp, effDust: 0, effToxAir: 0, effAcid: 0, ambientRad: 0, carriedRad: 0 };
    const hazards = [];
    const airT = env.baseAirTemp;

    if ((after.cMin > before.cMin + 0.1 || (before.hasAntiExt && !after.hasAntiExt)) && (airT < after.cMin || this.freezing > 0.5 || this.cryoBurn > 0.5)) {
      hazards.push('Замерзания');
    }
    if ((after.cMax < before.cMax - 0.1 || after.coolPow < before.coolPow - 0.1 || (before.hasAntiExt && !after.hasAntiExt)) && (airT - after.coolPow > after.cMax || this.overheating > 0.5)) {
      hazards.push('Перегрева');
    }
    if (env.effDust > 0.05 && after.res.dustMax < before.res.dustMax && env.effDust > after.res.dustMax) {
      hazards.push('Удушья');
    }
    if (env.effToxAir > 0.05 && after.res.toxicity < before.res.toxicity && env.effToxAir > after.res.toxicity) {
      hazards.push('Токсичности');
    }
    if (env.effAcid > 0.05 && (after.res.acid < before.res.acid || (before.res.hasAcidSuit && !after.res.hasAcidSuit))) {
      hazards.push('Кислоты');
    }
    if ((env.ambientRad > 0.05 || env.carriedRad > 0.05) && after.res.radPct < before.res.radPct) {
      hazards.push('Радиации');
    }
    return hazards;
  }

  takePhysicalDamage(rawDmg) {
    if (this.creativeGodMode) return 0;
    const dmg = Math.max(0, rawDmg - this.inventory.getResistances().armor);
    this.hp = Math.max(0, this.hp - dmg);
    this.inCombatTimer = 8;
    this.isHidingInTent = false; this.hidingTentId = null; this.hidingShelterKind = null;
    this.postAttackSleepDelayGameSec = 10 * 60;

    if (dmg > 0 && this.hp > 0) {
      const C = CONFIG.COMBAT || {};
      const lostPct = dmg / Math.max(1, CONFIG.PLAYER.MAX_HP);
      const minPct = C.HIT_SLOW_MIN_PCT ?? 0.15;
      const maxPct = C.HIT_SLOW_MAX_PCT ?? 0.75;
      const slowPct = Math.max(minPct, Math.min(maxPct, minPct + lostPct * (C.HIT_SLOW_PCT_MULT ?? 1.4)));
      const minSec = C.HIT_SLOW_MIN_SEC ?? 0.35;
      const maxSec = C.HIT_SLOW_MAX_SEC ?? 2.2;
      const durSec = Math.max(minSec, Math.min(maxSec, minSec + lostPct * (C.HIT_SLOW_SEC_MULT ?? 3.5)));
      this.hitSlowPct = this.hitSlowTimer > 0 ? Math.max(this.hitSlowPct || 0, slowPct) : slowPct;
      this.hitSlowTimer = Math.max(this.hitSlowTimer || 0, durSec);
      this.hitFlashTimer = 0.14;
      const t = this.inventory.findActiveOxygenTank ? this.inventory.findActiveOxygenTank() : null;
      if (t && !t.item.hoseDamaged) {
        const ch = dmg >= 12 ? (CONFIG.OXYGEN?.HOSE_BREAK_HEAVY_CHANCE ?? 0.24) : (CONFIG.OXYGEN?.HOSE_BREAK_CHANCE ?? 0.14);
        if (Math.random() < ch) {
          t.item.hoseDamaged = true;
          this.pendingNotices = this.pendingNotices || [];
          this.pendingNotices.push({ text: 'Повреждён шланг кислородного баллона! Утечка O₂ — почините в инвентаре!', type: 'danger' });
        }
      }
    }

    if (this.hp <= 0) { this.alive = false; this.deathReason = 'Вы погибли в бою.'; }
    return dmg;
  }
}