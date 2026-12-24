import { REGISTRY } from '../../registry.js';
import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../../data/structures.js';
import { mergeStackSpoil } from '../inventory.js';

export const cookingMethods = {
  canLightFireAt(x, y, skyInfo, windInfo, world) {
    const rainLvl = skyInfo?.rainLevel || 0;
    if (rainLvl <= 0 || this.getDomeContaining(x, y)) return { ok: true };
    for (const s of this.structures) if (s.built && STRUCTURE_DEFS[s.kind]?.isCanopy && Math.hypot(x - s.x, y - s.y) <= (STRUCTURE_DEFS[s.kind].shelterRadius || s.radius + 0.2)) return { ok: true };
    return { ok: false, reason: 'В дождь нельзя разжечь костёр без навеса или купола!' };
  },

  syncFuelFields(st) {
    const f = st.slots?.fuel;
    if (f && f.amount > 0.001) { st.fuelKg = Number(f.amount.toFixed(3)); st.fuelType = f.id; }
    else { if (st.slots?.fuel) delete st.slots.fuel; st.fuelKg = 0; }
  },

  putIntoStationOutput(st, itemId, amount, extraMeta = null) {
    const n = STRUCTURE_DEFS[st.kind]?.outSlots || 3;
    const def = CATALOG[itemId];
    if (def?.isDish) {
      for (let i = 0; i < n; i++) {
        if (!st.slots[`out_${i}`]) {
          const entry = {
            id: itemId, amount: 1,
            dishKcal: extraMeta?.dishKcal ?? def.defaultKcal ?? 1200,
            dishMl: extraMeta?.dishMl ?? def.defaultMl ?? 300,
          };
          if (extraMeta?.dishName) entry.dishName = extraMeta.dishName;
          st.slots[`out_${i}`] = entry;
          return true;
        }
      }
      return false;
    }
    for (let i = 0; i < n; i++) {
      const cur = st.slots[`out_${i}`];
      if (cur?.id === itemId) {
        mergeStackSpoil(cur, amount, extraMeta?.spoilPct || 0);
        cur.amount = Number((cur.amount + amount).toFixed(3));
        return true;
      }
    }
    for (let i = 0; i < n; i++) if (!st.slots[`out_${i}`]) { st.slots[`out_${i}`] = { id: itemId, amount: Number(amount.toFixed(3)) }; return true; }
    return false;
  },

  hasOutputSpaceFor(st, itemId) {
    const isDish = Boolean(CATALOG[itemId]?.isDish);
    for (let i = 0; i < (STRUCTURE_DEFS[st.kind]?.outSlots || 3); i++) {
      const cur = st.slots[`out_${i}`];
      if (!cur || (!isDish && cur.id === itemId)) return true;
    }
    return false;
  },

  findDishIngredients(st) {
    const rawCount = STRUCTURE_DEFS[st?.kind]?.rawSlots || 2;
    let baseKey = null, protKey = null;
    for (let i = 0; i < rawCount; i++) {
      const k = `raw_${i}`, it = st?.slots?.[k], def = it && CATALOG[it.id];
      if (!it || it.amount < 0.095 || !def) continue;
      if (!baseKey && def.isDishBase) baseKey = k;
      else if (!protKey && def.isDishProtein) protKey = k;
    }
    return { baseKey, protKey };
  },

  getFireCookingState(st) {
    const rawCount = STRUCTURE_DEFS[st?.kind]?.rawSlots || 2;
    const pot = st?.slots?.pot, potDef = pot && CATALOG[pot.id];
    const isIronPot = Boolean(pot && potDef?.isCookingWare);
    const potWaterL = isIronPot ? (pot.waterLiters || 0) : 0;
    const potClean = isIronPot && pot.waterType === 'clean';
    const potDirty = isIronPot && pot.waterType === 'dirty';
    const potUsable = potClean || potDirty;
    const { baseKey, protKey } = this.findDishIngredients(st);
    if (isIronPot && potUsable && baseKey && protKey && potWaterL >= 0.25) {
      if (potDirty) return { mode: 'dish_wait_water', baseKey, protKey };
      return { mode: this.hasOutputSpaceFor(st, 'cooked_dish') ? 'dish' : 'dish_no_space', baseKey, protKey };
    }
    for (let i = 0; i < rawCount; i++) {
      const k = `raw_${i}`, it = st?.slots?.[k], def = it && CATALOG[it.id];
      if (!it || it.amount <= 0.0005 || !def?.canBoilInPot) continue;
      if (isIronPot && potUsable && potWaterL >= 0.095) {
        return { mode: potDirty ? 'boil_wait_water' : 'boil', boilKey: k };
      }
      if (it.id === 'rice') return { mode: 'rice_needs_pot', boilKey: k };
      if (it.id === 'potato') return { mode: 'potato_char', boilKey: k };
    }
    return { mode: 'idle' };
  },

  pourIntoStationPot(st, inventory) {
    const pot = st?.slots?.pot;
    const potDef = pot && CATALOG[pot.id];
    if (!pot || (!potDef?.canBoilOnFire && !potDef?.isCookingWare)) {
      return { ok: false, error: 'Поставьте кастрюлю или деревянную флягу в слот посуды!' };
    }
    if (potDef.cannotRefill) {
      return { ok: false, error: 'Сломанная фляга не держит новую воду — можно только забрать оставшуюся.' };
    }
    const maxL = potDef.maxLiters || 2.0;
    let freeL = Math.max(0, maxL - (pot.waterLiters || 0));
    if (freeL < 0.02) return { ok: false, error: `Ёмкость полна (${maxL} л).` };

    const flasks = inventory.findFlaskSlots(true).filter(f => (f.item.waterLiters || 0) > 0.01);
    if (!flasks.length) return { ok: false, error: 'Нет фляги или кастрюли с водой.' };
    flasks.sort((a, b) => (a.item.waterType === 'dirty' ? -1 : 1) - (b.item.waterType === 'dirty' ? -1 : 1));
    let total = 0;
    for (const fl of flasks) {
      if (freeL < 0.02) break;
      const take = Number(Math.min(freeL, fl.item.waterLiters).toFixed(2));
      if (take < 0.02) continue;
      if ((pot.waterLiters || 0) <= 0.01) { pot.waterType = fl.item.waterType; pot.boilProgressMin = 0; }
      else if (fl.item.waterType === 'dirty') pot.waterType = 'dirty';
      pot.waterLiters = Number(((pot.waterLiters || 0) + take).toFixed(2));
      pot.boilTargetMin = Number((pot.waterLiters * (CONFIG.COOKING.WATER_BOIL_MIN_PER_L || 15)).toFixed(1));
      fl.item.waterLiters = Number(Math.max(0, fl.item.waterLiters - take).toFixed(2));
      if (fl.item.waterLiters <= 0.01) { fl.item.waterLiters = 0; fl.item.waterType = 'none'; }
      freeL -= take; total += take;
    }
    return { ok: total > 0, liters: Number(total.toFixed(2)) };
  },

  takeFromStationPot(st, inventory) {
    const pot = st?.slots?.pot;
    if (!pot || (pot.waterLiters || 0) <= 0.01) return { ok: false, error: 'В посуде нет воды.' };
    const flasks = inventory.findFlaskSlots(true).filter(f => !f.def.cannotRefill && (f.item.waterLiters || 0) < f.def.maxLiters - 0.01);
    if (!flasks.length) return { ok: false, error: 'Нет свободной фляги или кастрюли.' };
    let total = 0;
    for (const fl of flasks) {
      if ((pot.waterLiters || 0) <= 0.01) break;
      const take = Number(Math.min(Math.max(0, fl.def.maxLiters - (fl.item.waterLiters || 0)), pot.waterLiters).toFixed(2));
      if (take < 0.02) continue;
      if ((fl.item.waterLiters || 0) <= 0.01) fl.item.waterType = pot.waterType; else if (fl.item.waterType !== pot.waterType) fl.item.waterType = 'dirty';
      fl.item.waterLiters = Number(((fl.item.waterLiters || 0) + take).toFixed(2));
      const oldL = pot.waterLiters;
      pot.waterLiters = Number(Math.max(0, pot.waterLiters - take).toFixed(2));
      if (pot.waterLiters <= 0.01) { pot.waterLiters = 0; pot.waterType = 'none'; pot.boilProgressMin = 0; pot.boilTargetMin = 0; }
      else if (oldL > 0) { pot.boilProgressMin = Number(((pot.boilProgressMin || 0) * (pot.waterLiters / oldL)).toFixed(2)); pot.boilTargetMin = Number((pot.waterLiters * 15).toFixed(1)); }
      total += take;
    }
    return { ok: total > 0, liters: Number(total.toFixed(2)), waterType: pot.waterType };
  },

  updateFireStation(st, gameHours, gameMinutes, skyInfo, windInfo, world) {
    this.syncFuelFields(st);
    if (!st.lit) return;
    if (st.kind === 'campfire' && (skyInfo?.rainLevel || 0) >= 2 && !this.canLightFireAt(st.x, st.y, skyInfo, windInfo, world).ok) { st.lit = false; return; }
    const fuelObj = st.slots.fuel;
    if (!fuelObj || fuelObj.amount <= 0.001) { st.lit = false; this.syncFuelFields(st); return; }

    const burnRateHr = fuelObj.id === 'coal' ? (CONFIG.CAMPFIRE.COAL_BURN_KG_PER_HOUR || 0.45) : fuelObj.id === 'wood_chips' ? (CONFIG.CAMPFIRE.CHIPS_BURN_KG_PER_HOUR || 1.25) : fuelObj.id === 'fuel' ? 0.35 : (CONFIG.CAMPFIRE.BURN_KG_PER_HOUR || 1.0);
    fuelObj.amount = Math.max(0, Number((fuelObj.amount - burnRateHr * gameHours).toFixed(4)));
    this.syncFuelFields(st);
    if (st.fuelKg <= 0.001) { st.lit = false; return; }

    const C = CONFIG.COOKING, rawCount = STRUCTURE_DEFS[st.kind]?.rawSlots || 3;
    const pot = st.slots.pot;
    const potDef = pot && CATALOG[pot.id];
    if (pot && (potDef?.canBoilOnFire || potDef?.isCookingWare) && (pot.waterLiters || 0) > 0.01 && pot.waterType === 'dirty') {
      const targetMin = pot.waterLiters * (C.WATER_BOIL_MIN_PER_L || 15);
      pot.boilTargetMin = Number(targetMin.toFixed(1));
      pot.boilProgressMin = (pot.boilProgressMin || 0) + gameMinutes;
      if (pot.boilProgressMin >= targetMin) {
        pot.waterType = 'clean';
        pot.boilProgressMin = targetMin;
        if (potDef.boilUsesMax) {
          const left = (pot.boilUsesLeft !== undefined ? pot.boilUsesLeft : potDef.boilUsesMax) - 1;
          pot.boilUsesLeft = Math.max(0, left);
          if (pot.boilUsesLeft <= 0) {
            st.slots.pot = {
              id: 'broken_flask',
              amount: 1,
              waterLiters: pot.waterLiters,
              waterType: 'clean',
            };
          }
        }
      }
    }

    const curPot = st.slots.pot, curPotDef = curPot && CATALOG[curPot.id];
    const isIronPot = Boolean(curPot && curPotDef?.isCookingWare);
    const potWaterL = isIronPot ? (curPot.waterLiters || 0) : 0;
    const potClean = isIronPot && curPot.waterType === 'clean';
    const potDirty = isIronPot && curPot.waterType === 'dirty';
    const potUsable = potClean || potDirty;
    const boilMinPerL = C.WATER_BOIL_MIN_PER_L || 15;
    const drainPot = (usedL) => {
      curPot.waterLiters = Number(Math.max(0, curPot.waterLiters - usedL).toFixed(3));
      if (curPot.waterLiters <= 0.01) {
        curPot.waterLiters = 0; curPot.waterType = 'none'; curPot.boilProgressMin = 0; curPot.boilTargetMin = 0;
      } else {
        curPot.boilTargetMin = Number((curPot.waterLiters * boilMinPerL).toFixed(1));
        curPot.boilProgressMin = Math.min(curPot.boilProgressMin || 0, curPot.boilTargetMin);
      }
    };

    const { baseKey: dBaseInit, protKey: dProtInit } = this.findDishIngredients(st);
    const hasDishPair = Boolean(dBaseInit && dProtInit);
    const holdForDish = Boolean(isIronPot && potUsable && hasDishPair && potWaterL >= 0.25 && (potDirty || !this.hasOutputSpaceFor(st, 'cooked_dish')));

    let didDishOrBoil = false;
    if (isIronPot && hasDishPair && potWaterL >= 0.25 && potClean && this.hasOutputSpaceFor(st, 'cooked_dish')) {
      didDishOrBoil = true;
      st.dishProgressMin = (st.dishProgressMin || 0) + gameMinutes;
      st.cookProgressMin = 0;
      const DISH_MIN = 10;
      while (st.dishProgressMin + 0.0001 >= DISH_MIN && (curPot.waterLiters || 0) >= 0.25 && this.hasOutputSpaceFor(st, 'cooked_dish')) {
        const pair = this.findDishIngredients(st);
        if (!pair.baseKey || !pair.protKey) break;
        const baseObj = st.slots[pair.baseKey], protObj = st.slots[pair.protKey];
        const baseTake = Number(Math.min(0.30, baseObj.amount).toFixed(3));
        const protTake = Number(Math.min(0.25, protObj.amount).toFixed(3));
        const waterTake = Number(Math.min(0.35, curPot.waterLiters).toFixed(3));
        const isRice = baseObj.id === 'rice' || baseObj.id === 'boiled_rice';
        const isFish = protObj.id === 'raw_fish' || protObj.id === 'cooked_fish';
        const baseKcalRate = baseObj.id === 'boiled_potato' ? 2450 : baseObj.id === 'potato' ? 2350 : baseObj.id === 'boiled_rice' ? 2300 : 2200;
        const protKcalRate = protObj.id === 'cooked_meat' ? 2950 : protObj.id === 'raw_meat' ? 2800 : protObj.id === 'cooked_fish' ? 2550 : 2400;
        const dishKcal = Math.round((baseTake * baseKcalRate + protTake * protKcalRate) * 1.12);
        const dishMl = Math.round(waterTake * 800 + baseTake * (isRice ? 350 : 150) + protTake * (isFish ? 180 : 120));
        const dishName = isRice ? (isFish ? 'Рис с рыбой' : 'Плов (рис, мясо)') : (isFish ? 'Уха (картофель, рыба)' : 'Рагу (картофель, мясо)');
        st.dishProgressMin = Math.max(0, st.dishProgressMin - DISH_MIN);
        baseObj.amount = Number((baseObj.amount - baseTake).toFixed(4));
        if (baseObj.amount <= 0.0005) delete st.slots[pair.baseKey];
        protObj.amount = Number((protObj.amount - protTake).toFixed(4));
        if (protObj.amount <= 0.0005) delete st.slots[pair.protKey];
        drainPot(waterTake);
        this.putIntoStationOutput(st, 'cooked_dish', 1, { dishKcal, dishMl, dishName });
      }
      const remPair = this.findDishIngredients(st);
      if (!remPair.baseKey || !remPair.protKey || (curPot.waterLiters || 0) < 0.25) st.dishProgressMin = 0;
    } else {
      st.dishProgressMin = 0;
    }

    if (!didDishOrBoil && !holdForDish && isIronPot && potClean && potWaterL >= 0.095) {
      const findBoilKey = () => {
        for (let i = 0; i < rawCount; i++) {
          const k = `raw_${i}`, it = st.slots[k], d = it && CATALOG[it.id];
          if (!it || it.amount <= 0.0005 || !d?.canBoilInPot) continue;
          const outId = it.id === 'rice' ? 'boiled_rice' : 'boiled_potato';
          if (this.hasOutputSpaceFor(st, outId)) return k;
        }
        return null;
      };
      let boilKey = findBoilKey();
      if (boilKey) {
        didDishOrBoil = true;
        st.cookProgressMin = (st.cookProgressMin || 0) + gameMinutes;
        while (boilKey && (curPot.waterLiters || 0) >= 0.005) {
          const raw = st.slots[boilKey], outId = raw.id === 'rice' ? 'boiled_rice' : 'boiled_potato';
          if (!this.hasOutputSpaceFor(st, outId)) break;
          const batchKg = Math.min(C.PORTION_KG || 0.1, raw.amount, curPot.waterLiters);
          const needMin = (batchKg / (C.PORTION_KG || 0.1)) * 2.5;
          if (st.cookProgressMin + 0.0001 < needMin) break;
          st.cookProgressMin = Math.max(0, st.cookProgressMin - needMin);
          const yieldMult = raw.id === 'rice' ? 1.2 : 1.0;
          this.putIntoStationOutput(st, outId, Number((batchKg * yieldMult).toFixed(3)));
          drainPot(batchKg);
          raw.amount = Number((raw.amount - batchKg).toFixed(4));
          if (raw.amount <= 0.0005) { delete st.slots[boilKey]; boilKey = findBoilKey(); }
        }
        if (!boilKey || (curPot.waterLiters || 0) < 0.095) st.cookProgressMin = 0;
      }
    }

    if (!didDishOrBoil && !holdForDish) {
      const potBlocksPotato = Boolean(isIronPot && potUsable && (curPot.waterLiters || 0) >= 0.095);
      const findDryKey = () => {
        for (let i = 0; i < rawCount; i++) {
          const k = `raw_${i}`, it = st.slots[k], d = it && CATALOG[it.id];
          if (!it || !d?.cookTo) continue;
          if (it.id === 'potato' && potBlocksPotato) continue;
          if (this.hasOutputSpaceFor(st, d.cookTo)) return k;
        }
        return null;
      };
      let foodKey = findDryKey();
      if (foodKey) {
        st.cookProgressMin = (st.cookProgressMin || 0) + gameMinutes;
        while (foodKey) {
          const raw = st.slots[foodKey], def = raw && CATALOG[raw.id];
          if (!raw || raw.amount <= 0.0005) { delete st.slots[foodKey]; break; }
          if (!def?.cookTo || !this.hasOutputSpaceFor(st, def.cookTo) || (raw.id === 'potato' && potBlocksPotato)) break;
          const batchKg = Math.min(C.PORTION_KG || 0.1, raw.amount), needMin = (batchKg / (C.PORTION_KG || 0.1)) * (C.PORTION_MINUTES || 2);
          if (st.cookProgressMin + 0.0001 < needMin) break;
          st.cookProgressMin = Math.max(0, st.cookProgressMin - needMin);
          this.putIntoStationOutput(st, def.cookTo, Number((batchKg * (def.cookYieldRatio ?? 0.9)).toFixed(3)));
          raw.amount = Number((raw.amount - batchKg).toFixed(4));
          if (raw.amount <= 0.0005) { delete st.slots[foodKey]; foodKey = findDryKey(); }
        }
      } else st.cookProgressMin = 0;
    }

    if (STRUCTURE_DEFS[st.kind]?.canSmelt && st.slots.fuel?.id === 'coal') {
      const fRecs = REGISTRY.list('furnaceRecipes');
      let oreKey = null, rec = null;
      for (let i = 0; i < rawCount; i++) { const k = `raw_${i}`, it = st.slots[k], r = it && fRecs.find(x => x.input === it.id); if (r && this.hasOutputSpaceFor(st, r.output)) { oreKey = k; rec = r; break; } }
      if (oreKey && rec) {
        st.smeltProgressMin = (st.smeltProgressMin || 0) + gameMinutes;
        while (oreKey && rec && st.slots.fuel?.id === 'coal' && st.slots.fuel.amount > 0.001) {
          const ore = st.slots[oreKey];
          if (!ore || ore.amount <= 0.0005) { delete st.slots[oreKey]; break; }
          if (!this.hasOutputSpaceFor(st, rec.output)) break;
          const batchOut = Math.min(0.1, ore.amount / (rec.orePerIngot || 1.5), st.slots.fuel.amount / (rec.coalPerIngot || 0.5));
          if (batchOut <= 0.001) break;
          const needMin = (batchOut / (rec.amount || 1.0)) * (rec.gameMinutes || 25);
          if (st.smeltProgressMin + 0.0001 < needMin) break;
          st.smeltProgressMin = Math.max(0, st.smeltProgressMin - needMin);
          ore.amount = Number(Math.max(0, ore.amount - batchOut * (rec.orePerIngot || 1.5)).toFixed(4));
          st.slots.fuel.amount = Number(Math.max(0, st.slots.fuel.amount - batchOut * (rec.coalPerIngot || 0.5)).toFixed(4));
          this.putIntoStationOutput(st, rec.output, Number(batchOut.toFixed(3)));
          this.syncFuelFields(st);
          if (ore.amount <= 0.001) {
            delete st.slots[oreKey]; oreKey = null; rec = null;
            for (let i = 0; i < rawCount; i++) { const k = `raw_${i}`, it = st.slots[k], r = it && fRecs.find(x => x.input === it.id); if (r && this.hasOutputSpaceFor(st, r.output)) { oreKey = k; rec = r; break; } }
          }
        }
      } else st.smeltProgressMin = 0;
    }
  },
};
