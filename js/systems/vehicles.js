import { CONFIG, CATALOG } from '../config.js';
import { STRUCTURE_DEFS } from './structures.js';

export class VehicleManager {
  constructor() {
    this.mountedId = null;
    this._ramCd = 0;
  }

  isMounted() { return this.mountedId !== null; }

  getMounted(structures) {
    if (!this.mountedId) return null;
    const st = structures.findById(this.mountedId);
    if (!st || !st.built) { this.mountedId = null; return null; }
    return st;
  }

  /**
   * Износ 0–100% снижает топливную эффективность (расход растёт от ×1.0 до ×2.5).
   * На 100% износа транспорт обездвиживается до ремонта.
   */
  getEfficiencyMult(st) {
    const wear = Math.max(0, Math.min(100, st.wearPct || 0));
    return Number((1 + (wear / 100) * 1.5).toFixed(2));
  }

  /* VEHICLES_ECONOMY_V3_START */
  getCargoWeightKg(st, player = null) {
    let cargoKg = 0;
    const inv = player?.inventory;
    if (st?.slots) {
      for (const [k, o] of Object.entries(st.slots)) {
        if (!o || !k.startsWith('s_')) continue;
        cargoKg += inv?.getItemWeight ? inv.getItemWeight(o) : (o.amount * (CATALOG[o.id]?.weight ?? 1) + (o.waterLiters || 0));
      }
    }
    const playerKg = inv?.getTotalWeight ? inv.getTotalWeight() : 0;
    return Number((cargoKg + playerKg).toFixed(2));
  }

  getWeightFuelMult(st, player = null) {
    if (!st) return 1.0;
    const loadKg = this.getCargoWeightKg(st, player);
    if (st.kind === 'rover') return Number((1 + (loadKg / 100) * 0.65).toFixed(2));
    if (st.kind === 'drone') return Number((1 + (loadKg / 80) * 0.55).toFixed(2));
    if (st.kind === 'rocket_pad') {
      return Number((1 + (loadKg / 40) * 0.50).toFixed(2));
    }
    return 1.0;
  }

  getDroneStats(st) {
    if (st?._slotsMigrated || (st?.slots && Object.keys(st.slots).some(k => k.startsWith('dmod_')))) {
      const fromSlots = [];
      for (let i = 0; i < 4; i++) {
        const o = st.slots[`dmod_${i}`], d = o && CATALOG[o.id];
        if (d?.droneModule) fromSlots.push(d.droneModule);
      }
      st.droneModules = fromSlots;
    }
    const mods = st.droneModules || [];
    const batCount = mods.filter(m => m === 'battery').length;
    const batHcCount = mods.filter(m => m === 'battery_hc').length;
    const solarCount = mods.filter(m => m === 'solar').length;
    const cargoCount = mods.filter(m => m === 'cargo').length;
    const hasCockpit = mods.includes('cockpit');
    return {
      mods, batCount, batHcCount, solarCount, cargoCount, hasCockpit,
      maxEnergyEu: 1500 + batCount * 2000 + batHcCount * 6000,
      solarEuPerSec: solarCount * 4,
      cargoSlots: cargoCount * 4,
      cargoMaxKg: cargoCount * 80,
    };
  }
  mount(st, player) {
    if (!st?.built) return { ok: false, error: 'Транспорт ещё не построен.' };
    if ((st.wearPct || 0) >= 100) return { ok: false, error: 'Износ 100% — транспорт обездвижен! Отремонтируйте Ремкомплектом.' };

    if (st.kind === 'rover') {
      if ((st.fuelKg || 0) <= 0.01) return { ok: false, error: 'Вездеход пуст — заправьте Топливо!' };
      if (typeof st.headingRad !== 'number') st.headingRad = ((st.rotationDeg || 0) * Math.PI) / 180;
      st.speedMps = st.speedMps || 0;
    } else if (st.kind === 'drone') {
      const ds = this.getDroneStats(st);
      if (!ds.hasCockpit) return { ok: false, error: 'Установите модуль «Капсула игрока», чтобы летать на Дроне!' };
      if ((st.energyEu || 0) <= 5) return { ok: false, error: 'Дрон разряжен — зарядите от сети или установите Солнечную панель!' };
      st.altitudeM = st.altitudeM || 0;
      st.currentEuDrain = 0;
    } else {
      return { ok: false, error: 'В этот объект нельзя сесть за руль.' };
    }

    this.mountedId = st.id;
    st.vx = st.vx || 0; st.vy = st.vy || 0;
    player.vx = 0; player.vy = 0;
    player.isHidingInTent = false;
    player.hidingTentId = null;
    player.hidingShelterKind = null;
    player.x = st.x;
    player.y = st.y;
    if (st.kind === 'rover') player.facingRad = st.headingRad;
    return { ok: true, st };
  }

  dismount(player, structures, world = null) {
    const st = this.getMounted(structures);
    const wRef = world || this._lastWorld;
    if (st && st.kind === 'drone' && wRef) {
      const wi = wRef.getWaterInfoAt?.(st.x, st.y);
      const badSpot = Boolean(wi?.inWater || wi?.inLava || wi?.iceState === 'thin' || wRef.getElevationAt?.(st.x, st.y)?.isCliffWall || wRef.isMountainBarrierAt?.(st.x, st.y, 0.4));
      if (badSpot) {
        this._lastLog?.('Нельзя высадиться над водой, лавой или горами — долетите до суши!', 'warn');
        return null;
      }
    }
    this.mountedId = null;
    if (st) {
      if (st.kind === 'drone') st.currentEuDrain = 0;
      const exitY = st.y + st.radius + 0.55;
      const c1 = structures?.constrainMovementByDomes ? structures.constrainMovementByDomes(st.x, st.y, st.x, exitY) : { x: st.x, y: exitY };
      const c2 = wRef?.constrainMovementByWater ? wRef.constrainMovementByWater(st.x, st.y, c1.x, c1.y) : c1;
      player.x = c2.x;
      player.y = c2.y;
    }
    player.vx = 0; player.vy = 0;
    return st;
  }
  /* VEHICLES_ECONOMY_V3_ROCKET */
  refuel(st, inventory) {
    const def = STRUCTURE_DEFS[st.kind];
    const maxF = def?.maxFuelKg || (st.kind === 'rocket_pad' ? 1000 : 100);
    st.slots = st.slots || {};
    const curF = st.slots.fuel?.id === 'fuel' ? st.slots.fuel.amount : (st.fuelKg || 0);
    const free = Math.max(0, maxF - curF);
    const have = inventory.getTotalAmount('fuel', true);
    const stepTake = st.kind === 'rocket_pad' ? 100 : 20;
    const take = Number(Math.min(free, have, stepTake).toFixed(2));
    if (take < 0.1 || !inventory.consumeAmount('fuel', take, true)) {
      return { ok: false, error: 'Нет Топлива в инвентаре (или бак полон).' };
    }
    const nextAmt = Number(Math.min(maxF, curF + take).toFixed(3));
    st.slots.fuel = { id: 'fuel', amount: nextAmt };
    st.fuelKg = nextAmt;
    return { ok: true, added: take };
  }

  repair(st, inventory) {
    if ((st.wearPct || 0) <= 0.5) return { ok: false, error: 'Транспорт в идеальном состоянии (износ 0%).' };
    if (inventory.consumeAmount('repair_kit', 1, true)) {
      st.wearPct = Math.max(0, Number(((st.wearPct || 0) - 45).toFixed(1)));
      return { ok: true, used: 'Ремкомплект', wearPct: st.wearPct };
    }
    if (inventory.consumeAmount('iron_ingot', 1.0, true)) {
      st.wearPct = Math.max(0, Number(((st.wearPct || 0) - 20).toFixed(1)));
      return { ok: true, used: '1 кг Железного слитка', wearPct: st.wearPct };
    }
    return { ok: false, error: 'Нужен Ремкомплект (-45% износа) или 1 кг железных слитков (-20%).' };
  }

  installDroneModule(st, itemId, inventory) {
    if (st.kind !== 'drone') return { ok: false, error: 'Не дрон.' };
    const def = CATALOG[itemId];
    if (!def?.droneModule) return { ok: false, error: 'Это не модуль дрона.' };
    st.slots = st.slots || {};
    let freeKey = null;
    for (let i = 0; i < 4; i++) if (!st.slots[`dmod_${i}`]) { freeKey = `dmod_${i}`; break; }
    if (!freeKey) return { ok: false, error: 'Все 4 модульных слота дрона заняты!' };
    if (!inventory.consumeAmount(itemId, 1, true)) return { ok: false, error: `Нет «${def.name}» в инвентаре.` };
    st.slots[freeKey] = { id: itemId, amount: 1 };
    st._slotsMigrated = true;
    this.getDroneStats(st);
    return { ok: true, moduleName: def.name };
  }

  removeDroneModule(st, idx, inventory) {
    if (st.kind !== 'drone') return { ok: false };
    st.slots = st.slots || {};
    const slotKey = `dmod_${idx}`;
    const obj = st.slots[slotKey];
    if (obj) {
      if (!inventory.addItem(obj.id, 1)) return { ok: false, error: 'Нет места в инвентаре!' };
      delete st.slots[slotKey];
      this.getDroneStats(st);
      return { ok: true, itemId: obj.id };
    }
    if (!st.droneModules?.[idx]) return { ok: false };
    const modType = st.droneModules[idx];
    const itemId = `drone_mod_${modType}`;
    if (!inventory.addItem(itemId, 1)) return { ok: false, error: 'Нет места в инвентаре!' };
    st.droneModules.splice(idx, 1);
    return { ok: true, itemId };
  }

  getRocketFlightPlan(padSt, beaconSt, player = null) {
    const distM = Math.round(Math.hypot(beaconSt.x - padSt.x, beaconSt.y - padSt.y));
    const distKm = distM / 1000;
    const effMult = this.getEfficiencyMult(padSt);
    const weightMult = this.getWeightFuelMult(padSt, player);
    const loadKg = this.getCargoWeightKg(padSt, player);
    const baseFuel = 100 + distKm * 25;
    const fuelCost = Number((baseFuel * effMult * weightMult).toFixed(1));
    const wearCost = Number(Math.min(100, 10 + distKm * 3).toFixed(1));
    const curFuel = padSt.slots?.fuel?.id === 'fuel' ? padSt.slots.fuel.amount : (padSt.fuelKg || 0);
    const sideNames = { n: 'сверху (С)', s: 'снизу (Ю)', w: 'слева (З)', e: 'справа (В)' };
    const side = beaconSt.landingSide || 's';
    const blocked = [];
    if ((padSt.wearPct || 0) >= 100) blocked.push('Износ Ракеты 100% — запуск заблокирован до ремонта!');
    if (curFuel + 0.01 < fuelCost) blocked.push(`Не хватает Топлива (нужно ${fuelCost} л, в баке ${curFuel.toFixed(1)} л).`);
    return {
      distM, distKm: Number(distKm.toFixed(2)),
      fuelCost, wearCost, effMult, weightMult, loadKg,
      curFuel, landingSide: side, landingSideLabel: sideNames[side] || sideNames.s,
      canLaunch: blocked.length === 0, blocked,
    };
  }

  computeRocketLandingPos(beaconSt, padSt, world = null, structures = null) {
    const pref = beaconSt.landingSide || 's';
    const dirs = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };
    const order = [pref, ...['s', 'n', 'e', 'w'].filter(k => k !== pref)];
    const off = (beaconSt.radius || 0.75) + (padSt.radius || 1.5) + 0.65;

    const isGoodSpot = (tx, ty) => {
      if (world) {
        const wi = world.getWaterInfoAt?.(tx, ty);
        if (wi?.inWater || wi?.inLava || wi?.iceState === 'thin') return false;
        const el = world.getElevationAt?.(tx, ty);
        if (el && (el.level < 0 || el.isCliffWall)) return false;
      }
      if (structures?.structures) {
        for (const s of structures.structures) {
          if (s.id === padSt.id || s.id === beaconSt.id) continue;
          if (s.kind === 'dome' || s.kind === 'composite_dome') continue;
          if (Math.hypot(s.x - tx, s.y - ty) < (s.radius || 0.8) + (padSt.radius || 1.5) * 0.75) return false;
        }
      }
      return true;
    };

    for (const k of order) {
      const [dx, dy] = dirs[k];
      const tx = Number((beaconSt.x + dx * off).toFixed(2));
      const ty = Number((beaconSt.y + dy * off).toFixed(2));
      if (isGoodSpot(tx, ty)) return { x: tx, y: ty, side: k };
    }
    const [dx, dy] = dirs[pref] || [0, 1];
    return { x: Number((beaconSt.x + dx * off).toFixed(2)), y: Number((beaconSt.y + dy * off).toFixed(2)), side: pref };
  }
  /* VEHICLE_PHYSICS_V2_UPDATE */
  update(realDt, gameDt, input, player, world, structures, entities, time, onFloatText, onLog, onKillLoot) {
    this._lastWorld = world;
    this._lastLog = onLog;

    const sunAlt = time.getSunAltitude(), sky = time.getSkyInfo();
    const solarFactor = sunAlt > 0 ? Math.max(0, sunAlt * (sky.lightMult ?? 0.85)) : 0;
    const euStep = Math.max(realDt, gameDt * 0.25);

    for (const s of structures.structures) {
      if (!s.built) continue;
      if (s.kind === 'drone') {
        const ds = this.getDroneStats(s);
        /* DRONE_SOLAR_BAL_V3: 1 панель ≈ +1200 EU/игр.ч при полном солнце */
        if (ds.solarEuPerSec > 0 && solarFactor > 0) {
          const solarGameHrs = Math.max(0, gameDt / 3600);
          s.energyEu = Math.min(ds.maxEnergyEu, Number(((s.energyEu || 0) + ds.solarEuPerSec * 300 * solarFactor * solarGameHrs).toFixed(1)));
        }
        if (s.powered) {
          s.energyEu = Math.min(ds.maxEnergyEu, Number(((s.energyEu || 0) + 45 * euStep).toFixed(1)));
        }
        if (s.id !== this.mountedId) {
          s.currentEuDrain = 0;
          if ((s.altitudeM || 0) > 0) {
            s.altitudeM = Math.max(0, Number(((s.altitudeM || 0) - 1.55 * realDt).toFixed(3)));
          }
          const sp = Math.hypot(s.vx || 0, s.vy || 0);
          if (sp > 0.01) {
            const ns = Math.max(0, sp - 6.5 * realDt);
            s.vx = (s.vx / sp) * ns; s.vy = (s.vy / sp) * ns;
            const cMtn = world.constrainMovementByMountains ? world.constrainMovementByMountains(s.x, s.y, s.x + s.vx * realDt, s.y + s.vy * realDt) : { x: s.x + s.vx * realDt, y: s.y + s.vy * realDt };
            s.x = cMtn.x; s.y = cMtn.y;
          } else { s.vx = 0; s.vy = 0; }
        }
      } else if (s.kind === 'rover' && s.id !== this.mountedId) {
        let spd = s.speedMps || 0;
        if (Math.abs(spd) > 0.02) {
          spd = spd > 0 ? Math.max(0, spd - 7.5 * realDt) : Math.min(0, spd + 7.5 * realDt);
          const hRad = s.headingRad ?? ((s.rotationDeg || 0) * Math.PI) / 180;
          const nx = s.x + Math.cos(hRad) * spd * realDt, ny = s.y + Math.sin(hRad) * spd * realDt;
          const c1 = structures.constrainMovementByDomes(s.x, s.y, nx, ny);
          const c2 = world.constrainMovementByWater(s.x, s.y, c1.x, c1.y);
          const c3 = world.constrainMovementByMountains ? world.constrainMovementByMountains(s.x, s.y, c2.x, c2.y) : c2;
          const c4 = world.constrainMovementByCliffs ? world.constrainMovementByCliffs(s.x, s.y, c3.x, c3.y) : c3;
          const c5 = world.constrainMovementByObjects ? world.constrainMovementByObjects(s.x, s.y, c4.x, c4.y, structures, 0.55, { ignoreStructId: s.id }) : c4;
          s.x = c5.x; s.y = c5.y; s.speedMps = Number(spd.toFixed(3));
        } else { s.speedMps = 0; s.vx = 0; s.vy = 0; }
      }
    }

    const st = this.getMounted(structures);
    if (!st || !player.alive) return;

    this._ramCd = Math.max(0, this._ramCd - realDt);

    if ((st.wearPct || 0) >= 100) {
      this.mountedId = null;
      player.x = st.x; player.y = st.y + st.radius + 0.55;
      onLog(`${st.name} достиг 100% износа и остановился! Требуется ремонт.`, 'danger');
      return;
    }

    const def = STRUCTURE_DEFS[st.kind];
    const loadKg = this.getCargoWeightKg(st, player);
    const effMult = this.getEfficiencyMult(st);
    const weightMult = this.getWeightFuelMult(st, player);

    if (st.kind === 'rover') {
      const gas = (input.up ? 1 : 0) - (input.down ? 1 : 0);
      const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const maxFwd = (def.speedKmh || 28) / 3.6;
      const maxRev = maxFwd * 0.42;
      const massAccel = 1 / (1 + loadKg / 420);
      const hasFuel = (st.fuelKg || 0) > 0.005;

      let spd = st.speedMps || 0;
      if (gas > 0) {
        if (spd < -0.05) spd = Math.min(0, spd + 9.0 * realDt);
        else if (hasFuel) spd = Math.min(maxFwd, spd + 3.4 * massAccel * realDt);
        else {
          if (spd <= 0.05 && !st._warnedEmpty) { st._warnedEmpty = true; onLog('В Вездеходе закончилось Топливо!', 'warn'); }
          spd = Math.max(0, spd - 3.8 * realDt);
        }
      } else if (gas < 0) {
        if (spd > 0.05) spd = Math.max(0, spd - 9.0 * realDt);
        else if (hasFuel) spd = Math.max(-maxRev, spd - 2.3 * massAccel * realDt);
        else spd = Math.min(0, spd + 3.8 * realDt);
      } else {
        if (spd > 0) spd = Math.max(0, spd - 3.6 * realDt);
        else if (spd < 0) spd = Math.min(0, spd + 3.6 * realDt);
      }
      if (hasFuel) st._warnedEmpty = false;

      let hRad = typeof st.headingRad === 'number' ? st.headingRad : ((st.rotationDeg || 0) * Math.PI) / 180;
      if (steer !== 0 && Math.abs(spd) > 0.12) {
        const turnFactor = Math.min(1, Math.abs(spd) / 2.2);
        const turnSign = spd >= 0 ? 1 : -1;
        hRad = (hRad + steer * turnSign * 2.35 * turnFactor * realDt) % (Math.PI * 2);
      }
      st.headingRad = hRad;
      st.rotationDeg = Number(((hRad * 180) / Math.PI).toFixed(1));
      st.vx = Math.cos(hRad) * spd;
      st.vy = Math.sin(hRad) * spd;

      if (Math.abs(spd) > 0.01) {
        const oldX = st.x, oldY = st.y;
        const nx = oldX + st.vx * realDt, ny = oldY + st.vy * realDt;
        const cDome = structures.constrainMovementByDomes(oldX, oldY, nx, ny);
        const cWater = world.constrainMovementByWater(oldX, oldY, cDome.x, cDome.y);
        const cMtn = world.constrainMovementByMountains ? world.constrainMovementByMountains(oldX, oldY, cWater.x, cWater.y) : cWater;
        const cClf = world.constrainMovementByCliffs ? world.constrainMovementByCliffs(oldX, oldY, cMtn.x, cMtn.y) : cMtn;
        const cObj = world.constrainMovementByObjects ? world.constrainMovementByObjects(oldX, oldY, cClf.x, cClf.y, structures, 0.55, { ignoreStructId: st.id }) : cClf;
        const intended = Math.abs(spd) * realDt;
        const moved = Math.hypot(cObj.x - oldX, cObj.y - oldY);
        if (intended > 0.001 && moved < intended * 0.55) {
          spd *= Math.max(0.15, moved / intended);
        }
        st.x = cObj.x; st.y = cObj.y;

        /* ROVER_FUEL_WEAR_V3: 10 л/игр.ч и 2.5%/игр.ч строго при нажатии газа */
        const gameHours = Math.max(0, gameDt / 3600);
        if (gas !== 0 && hasFuel && gameHours > 0) {
          const fuelUse = 10.0 * effMult * weightMult * gameHours;
          const nextFuel = Math.max(0, Number(((st.slots?.fuel?.id === 'fuel' ? st.slots.fuel.amount : (st.fuelKg || 0)) - fuelUse).toFixed(4)));
          st.fuelKg = Number(nextFuel.toFixed(3));
          st.slots = st.slots || {};
          if (nextFuel <= 0.0005) delete st.slots.fuel;
          else st.slots.fuel = { id: 'fuel', amount: st.fuelKg };
          st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 2.5 * gameHours).toFixed(3)));
        }

        if (this._ramCd <= 0 && Math.abs(spd) >= 1.6) {
          const ramDmg = Math.max(6, Math.round((def.ramDamage || 32) * Math.min(1, Math.abs(spd) / (maxFwd * 0.75))));
          let rammed = false;
          for (const m of entities.monsters) {
            if (Math.hypot(m.x - st.x, m.y - st.y) < 1.35) {
              this._ramCd = 0.45; rammed = true;
              entities.damageMonster(m, ramDmg, onFloatText, onLog, onKillLoot, time.totalGameHours, 'physical', 3);
              st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 1.5).toFixed(2)));
              break;
            }
          }
          if (!rammed) {
            for (const a of (entities.animals || [])) {
              if (Math.hypot(a.x - st.x, a.y - st.y) < 1.3) {
                this._ramCd = 0.45;
                entities.damageAnimal(a, ramDmg, onFloatText, onLog, onKillLoot);
                st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 1.0).toFixed(2)));
                break;
              }
            }
          }
        }
      }
      st.speedMps = Number(spd.toFixed(3));
      player.facingRad = hRad;
    } else if (st.kind === 'drone') {
      const MAX_ALT = 1.65;
      const climbing = (st.altitudeM || 0) < MAX_ALT - 0.01;
      st.altitudeM = Math.min(MAX_ALT, Number(((st.altitudeM || 0) + 1.35 * realDt).toFixed(3)));

      const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
      const moving = dx !== 0 || dy !== 0;
      const maxSpd = (def.speedKmh || 38) / 3.6;
      const altReady = Math.min(1, Math.max(0, ((st.altitudeM || 0) - 0.15) / 0.55));
      const dLenIn = Math.hypot(dx, dy) || 1;
      const tVx = moving ? (dx / dLenIn) * maxSpd * altReady : 0;
      const tVy = moving ? (dy / dLenIn) * maxSpd * altReady : 0;

      const curVx = st.vx || 0, curVy = st.vy || 0;
      const curSpd = Math.hypot(curVx, curVy), tgtSpd = Math.hypot(tVx, tVy);
      const accelRate = tgtSpd > curSpd + 0.05 ? (4.6 / (1 + loadKg / 320)) : 4.2;
      const dvx = tVx - curVx, dvy = tVy - curVy, dvLen = Math.hypot(dvx, dvy);
      if (dvLen <= accelRate * realDt || dvLen < 1e-4) { st.vx = tVx; st.vy = tVy; }
      else { st.vx = curVx + (dvx / dvLen) * accelRate * realDt; st.vy = curVy + (dvy / dvLen) * accelRate * realDt; }

      /* DRONE_FUEL_WEAR_V3: 3500 EU/игр.ч на полном ходу налегке (ровно 1 ч на 1 АКБ) и износ 5%/игр.ч */
      const actSpd = Math.hypot(st.vx, st.vy);
      const speedFrac = Math.min(1.2, actSpd / Math.max(0.1, maxSpd));
      const gameHours = Math.max(0, gameDt / 3600);
      const hoverEuHr = 900;
      const moveEuHr = 2600 * (0.45 * speedFrac + 0.55 * speedFrac * speedFrac);
      const climbEuHr = climbing ? 500 : 0;
      const euPerGameHr = (hoverEuHr + moveEuHr + climbEuHr) * weightMult * effMult;
      const euPerRealSec = euPerGameHr * ((CONFIG.GAME_TIME_SCALE || 12) / 3600);
      st.currentEuDrain = Number(euPerRealSec.toFixed(1));
      st.currentEuDrainHr = Math.round(euPerGameHr);
      const euUse = euPerGameHr * gameHours;

      if ((st.energyEu || 0) < euUse) {
        st.energyEu = 0;
        st.currentEuDrain = 0;
        st.currentEuDrainHr = 0;
        this.mountedId = null;
        player.x = st.x; player.y = st.y + st.radius + 0.55;
        onLog('Заряд Дрона исчерпан — выполнена вынужденная посадка!', 'warn');
        return;
      }

      if (actSpd > 0.01) {
        const dnx = st.x + st.vx * realDt, dny = st.y + st.vy * realDt;
        const cMtn = world.constrainMovementByMountains ? world.constrainMovementByMountains(st.x, st.y, dnx, dny) : { x: dnx, y: dny };
        st.x = cMtn.x; st.y = cMtn.y;
      }
      st.energyEu = Math.max(0, Number(((st.energyEu || 0) - euUse).toFixed(1)));
      st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 5.0 * (0.25 + 0.75 * speedFrac) * gameHours).toFixed(3)));
      if (moving) player.facingRad = Math.atan2(dy, dx);
    }

    player.x = st.x;
    player.y = st.y;
  }
}