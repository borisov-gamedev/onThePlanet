import { CONFIG, CATALOG } from '../config.js';
import { STRUCTURE_DEFS } from '../structures.js';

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

  getCargoWeightKg(st, player = null) {
    let cargoKg = 0;
    const inv = player?.inventory;
    if (st?.slots) {
      for (const o of Object.values(st.slots)) {
        if (!o) continue;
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
      const pKg = player?.inventory?.getTotalWeight ? player.inventory.getTotalWeight() : 0;
      return Number((1 + (pKg / 40) * 0.50).toFixed(2));
    }
    return 1.0;
  }

  getDroneStats(st) {
    const mods = st.droneModules || [];
    const batCount = mods.filter(m => m === 'battery').length;
    const solarCount = mods.filter(m => m === 'solar').length;
    const cargoCount = mods.filter(m => m === 'cargo').length;
    const hasCockpit = mods.includes('cockpit');
    return {
      mods, batCount, solarCount, cargoCount, hasCockpit,
      maxEnergyEu: 1500 + batCount * 2000,
      solarEuPerSec: solarCount * 12,
      cargoSlots: cargoCount * 4,
      cargoMaxKg: cargoCount * 80,
    };
  }

  mount(st, player) {
    if (!st?.built) return { ok: false, error: 'Транспорт ещё не построен.' };
    if ((st.wearPct || 0) >= 100) return { ok: false, error: 'Износ 100% — транспорт обездвижен! Отремонтируйте Ремкомплектом.' };

    if (st.kind === 'rover') {
      if ((st.fuelKg || 0) <= 0.01) return { ok: false, error: 'Вездеход пуст — заправьте Топливо!' };
    } else if (st.kind === 'drone') {
      const ds = this.getDroneStats(st);
      if (!ds.hasCockpit) return { ok: false, error: 'Установите модуль «Капсула игрока», чтобы летать на Дроне!' };
      if ((st.energyEu || 0) <= 5) return { ok: false, error: 'Дрон разряжен — зарядите от сети или установите Солнечную панель!' };
    } else {
      return { ok: false, error: 'В этот объект нельзя сесть за руль.' };
    }

    this.mountedId = st.id;
    st.vx = 0; st.vy = 0;
    player.vx = 0; player.vy = 0;
    player.isHidingInTent = false;
    player.hidingTentId = null;
    player.hidingShelterKind = null;
    player.x = st.x;
    player.y = st.y;
    return { ok: true, st };
  }

  dismount(player, structures) {
    const st = this.getMounted(structures);
    this.mountedId = null;
    if (st) {
      st.vx = 0; st.vy = 0;
      player.x = st.x;
      player.y = st.y + st.radius + 0.55;
    }
    player.vx = 0; player.vy = 0;
    return st;
  }

  refuel(st, inventory) {
    const def = STRUCTURE_DEFS[st.kind];
    const maxF = def?.maxFuelKg || 50;
    const free = Math.max(0, maxF - (st.fuelKg || 0));
    const have = inventory.getTotalAmount('fuel', true);
    const take = Number(Math.min(free, have, 10).toFixed(2));
    if (take < 0.1 || !inventory.consumeAmount('fuel', take, true)) {
      return { ok: false, error: 'Нет Топлива в инвентаре (или бак полон).' };
    }
    st.fuelKg = Number(((st.fuelKg || 0) + take).toFixed(2));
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
    st.droneModules = st.droneModules || [];
    if (st.droneModules.length >= 4) return { ok: false, error: 'Все 4 модульных слота дрона заняты!' };
    if (!inventory.consumeAmount(itemId, 1, true)) return { ok: false, error: `Нет «${def.name}» в инвентаре.` };
    st.droneModules.push(def.droneModule);
    return { ok: true, moduleName: def.name };
  }

  removeDroneModule(st, idx, inventory) {
    if (st.kind !== 'drone' || !st.droneModules?.[idx]) return { ok: false };
    const modType = st.droneModules[idx];
    const itemId = `drone_mod_${modType}`;
    if (!inventory.addItem(itemId, 1)) return { ok: false, error: 'Нет места в инвентаре!' };
    st.droneModules.splice(idx, 1);
    return { ok: true, itemId };
  }

  getRocketFlightPlan(padSt, beaconSt, player = null) {
    const distM = Math.round(Math.hypot(beaconSt.x - padSt.x, beaconSt.y - padSt.y));
    const effMult = this.getEfficiencyMult(padSt);
    const weightMult = this.getWeightFuelMult(padSt, player);
    const loadKg = player?.inventory?.getTotalWeight ? Number(player.inventory.getTotalWeight().toFixed(1)) : 0;
    const fuelCost = Number(Math.max(8, (distM / 100) * 8 * effMult * weightMult).toFixed(1));
    const blocked = [];
    if ((padSt.wearPct || 0) >= 100) blocked.push('Износ Ракеты 100% — запуск заблокирован до ремонта!');
    if ((padSt.fuelKg || 0) + 0.01 < fuelCost) blocked.push(`Не хватает Топлива (нужно ${fuelCost} кг, в баке ${(padSt.fuelKg || 0).toFixed(1)} кг).`);
    return { distM, fuelCost, effMult, weightMult, loadKg, canLaunch: blocked.length === 0, blocked };
  }

  update(realDt, gameDt, input, player, world, structures, entities, time, onFloatText, onLog, onKillLoot) {
    const sunAlt = time.getSunAltitude(), sky = time.getSkyInfo();
    const solarFactor = sunAlt > 0 ? Math.max(0, sunAlt * (sky.lightMult ?? 0.85)) : 0;
    const euStep = Math.max(realDt, gameDt * 0.25);

    for (const s of structures.structures) {
      if (!s.built || s.kind !== 'drone') continue;
      const ds = this.getDroneStats(s);
      if (ds.solarEuPerSec > 0 && solarFactor > 0) {
        s.energyEu = Math.min(ds.maxEnergyEu, Number(((s.energyEu || 0) + ds.solarEuPerSec * solarFactor * euStep).toFixed(1)));
      }
      if (s.powered) {
        s.energyEu = Math.min(ds.maxEnergyEu, Number(((s.energyEu || 0) + 45 * euStep).toFixed(1)));
      }
    }

    const st = this.getMounted(structures);
    if (!st || !player.alive) return;

    this._ramCd = Math.max(0, this._ramCd - realDt);
    let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const moving = dx !== 0 || dy !== 0;

    if ((st.wearPct || 0) >= 100) {
      this.dismount(player, structures);
      onLog(`${st.name} достиг 100% износа и остановился! Требуется ремонт.`, 'danger');
      return;
    }

    const def = STRUCTURE_DEFS[st.kind];
    const maxSpd = (def.speedKmh || 24) / 3.6;
    const MV = CONFIG.MOVEMENT || {};
    const tVx = moving ? (dx / Math.hypot(dx, dy)) * maxSpd : 0;
    const tVy = moving ? (dy / Math.hypot(dx, dy)) * maxSpd : 0;
    const curVx = st.vx || 0, curVy = st.vy || 0;
    const curSpd = Math.hypot(curVx, curVy), tgtSpd = Math.hypot(tVx, tVy);
    const rate = Math.max(maxSpd, curSpd, 0.25) / Math.max(0.02, tgtSpd > curSpd + 0.01 ? (MV.ACCEL_TIME_SEC ?? 0.15) : (MV.DECEL_TIME_SEC ?? 0.05));
    const dvx = tVx - curVx, dvy = tVy - curVy, dLen = Math.hypot(dvx, dvy);
    if (dLen <= rate * realDt || dLen < 1e-4) { st.vx = tVx; st.vy = tVy; }
    else { st.vx = curVx + (dvx / dLen) * rate * realDt; st.vy = curVy + (dvy / dLen) * rate * realDt; }
    const actSpd = Math.hypot(st.vx, st.vy);

    if (actSpd > 0.01 || moving) {
      const effMult = this.getEfficiencyMult(st);
      const weightMult = this.getWeightFuelMult(st, player);
      const moveFrac = Math.min(1, actSpd / Math.max(0.1, maxSpd));

      if (st.kind === 'rover') {
        const fuelUse = 0.055 * effMult * weightMult * moveFrac * realDt;
        if ((st.fuelKg || 0) < fuelUse && moving) {
          st.fuelKg = 0; st.vx = 0; st.vy = 0;
          onLog('В Вездеходе закончилось Топливо!', 'warn');
        } else {
          const nx = st.x + st.vx * realDt, ny = st.y + st.vy * realDt;
          const cDome = structures.constrainMovementByDomes(st.x, st.y, nx, ny);
          const cWater = world.constrainMovementByWater(st.x, st.y, cDome.x, cDome.y);
          const cMtn = world.constrainMovementByMountains ? world.constrainMovementByMountains(st.x, st.y, cWater.x, cWater.y) : cWater;
          st.x = cMtn.x; st.y = cMtn.y;
          st.fuelKg = Math.max(0, Number((st.fuelKg - fuelUse).toFixed(3)));
          st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 0.35 * moveFrac * realDt).toFixed(2)));

          if (this._ramCd <= 0) {
            let rammed = false;
            for (const m of entities.monsters) {
              if (Math.hypot(m.x - st.x, m.y - st.y) < 1.35) {
                this._ramCd = 0.45; rammed = true;
                entities.damageMonster(m, def.ramDamage || 32, onFloatText, onLog, onKillLoot, time.totalGameHours, 'physical', 3);
                st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 1.5).toFixed(2)));
                break;
              }
            }
            if (!rammed) {
              for (const a of (entities.animals || [])) {
                if (Math.hypot(a.x - st.x, a.y - st.y) < 1.3) {
                  this._ramCd = 0.45;
                  entities.damageAnimal(a, def.ramDamage || 32, onFloatText, onLog, onKillLoot);
                  st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 1.0).toFixed(2)));
                  break;
                }
              }
            }
          }
        }
      } else if (st.kind === 'drone') {
        const euUse = 18 * effMult * weightMult * moveFrac * realDt;
        if ((st.energyEu || 0) < euUse && moving) {
          st.energyEu = 0;
          this.dismount(player, structures);
          onLog('Заряд Дрона исчерпан — выполнена вынужденная посадка!', 'warn');
          return;
        }
        const dnx = st.x + st.vx * realDt, dny = st.y + st.vy * realDt;
        const cMtn = world.constrainMovementByMountains ? world.constrainMovementByMountains(st.x, st.y, dnx, dny) : { x: dnx, y: dny };
        st.x = cMtn.x; st.y = cMtn.y;
        st.energyEu = Math.max(0, Number((st.energyEu - euUse).toFixed(1)));
        st.wearPct = Math.min(100, Number(((st.wearPct || 0) + 0.40 * moveFrac * realDt).toFixed(2)));
      }
      if (moving) player.facingRad = Math.atan2(dy, dx);
    }

    player.x = st.x;
    player.y = st.y;
  }
}