import { CONFIG, CATALOG } from '../config.js';
import { STRUCTURE_DEFS, getWaterTankMaxLiters } from '../structures.js';

let lineSeq = 1, pktSeq = 1;
const parseTailNum = (id) => { const m = /_(\d+)$/.exec(String(id || '')); return m ? Number(m[1]) : 0; };

const CONVEYOR_SOURCES = new Set(['auto_drill', 'deep_drill', 'bio_extractor', 'water_purifier', 'oil_refinery', 'chest', 'large_chest', 'lead_chest', 'fridge', 'freezer', 'cryo_vault', 'env_vault', 'furnace', 'campfire', 'cargo_drone_pad']);
const CONVEYOR_SINKS = new Set(['chest', 'large_chest', 'lead_chest', 'fridge', 'freezer', 'cryo_vault', 'env_vault', 'furnace', 'campfire', 'coal_generator', 'oil_refinery', 'research_capsule', 'research_computer', 'server_rack', 'cargo_drone_pad']);
const PIPE_SOURCES = new Set(['offshore_pump', 'wooden_barrel', 'metal_cistern', 'dome', 'water_purifier', 'pumpjack', 'oil_refinery']);
const PIPE_SINKS = new Set(['wooden_barrel', 'metal_cistern', 'water_purifier', 'oil_refinery', 'decon_station', 'coal_generator', 'research_capsule', 'research_computer', 'server_rack']);

export const FLUID_COLORS = {
  clean: '#7dd3fc', dirty: '#0284c7', salty: '#38bdf8', toxic: '#c084fc',
  acid: '#a3e635', radioactive: '#f59e0b', crude_oil: '#1e293b', fuel: '#facc15',
};

export class LogisticsManager {
  constructor() { this.lines = []; }

  bumpIds() {
    let maxLine = lineSeq, maxPkt = pktSeq;
    for (const l of this.lines) {
      maxLine = Math.max(maxLine, parseTailNum(l.id));
      for (const p of (l.packets || [])) maxPkt = Math.max(maxPkt, parseTailNum(p.id));
    }
    lineSeq = maxLine + 1;
    pktSeq = maxPkt + 1;
  }

  canConnect(kind, fromSt, toSt) {
    if (!fromSt?.built || !toSt?.built || fromSt.id === toSt.id) return { ok: false, error: 'Выберите две разные построенные структуры (источник → приёмник).' };
    if (kind === 'conveyor') {
      if (!CONVEYOR_SOURCES.has(fromSt.kind)) return { ok: false, error: `«${fromSt.name}» не отдаёт предметы на конвейер.` };
      if (!CONVEYOR_SINKS.has(toSt.kind)) return { ok: false, error: `«${toSt.name}» не принимает предметы с конвейера.` };
    } else {
      if (!PIPE_SOURCES.has(fromSt.kind)) return { ok: false, error: `«${fromSt.name}» не отдаёт жидкость в трубу.` };
      if (!PIPE_SINKS.has(toSt.kind)) return { ok: false, error: `«${toSt.name}» не принимает жидкость из трубы.` };
    }
    if (this.lines.some(l => l.kind === kind && l.fromId === fromSt.id && l.toId === toSt.id)) return { ok: false, error: 'Такая линия уже проложена.' };
    return { ok: true };
  }

  placeProjection(kind, fromSt, toSt) {
    const chk = this.canConnect(kind, fromSt, toSt);
    if (!chk.ok) return chk;
    const lengthM = Math.max(1, Math.ceil(Math.hypot(toSt.x - fromSt.x, toSt.y - fromSt.y)));
    const line = {
      id: `log_${lineSeq++}`, kind, fromId: fromSt.id, toId: toSt.id,
      ax: fromSt.x, ay: fromSt.y, bx: toSt.x, by: toSt.y, lengthM,
      needIronKg: Number((lengthM * (kind === 'conveyor' ? 0.25 : 0.20)).toFixed(2)),
      deliveredIronKg: 0, built: false, jammed: false, emitAcc: 0, packets: [],
    };
    this.lines.push(line);
    return { ok: true, line };
  }

  findById(id) { return this.lines.find(l => l.id === id) || null; }

  deliverMaterials(line, inventory) {
    if (!line || line.built) return { finished: true, delivered: 0 };
    const take = Number(Math.min(Number((line.needIronKg - line.deliveredIronKg).toFixed(2)), inventory.getTotalAmount('iron_ingot', true)).toFixed(2));
    if (take < 0.05 || !inventory.consumeAmount('iron_ingot', take, true)) return { finished: false, delivered: 0 };
    line.deliveredIronKg = Number((line.deliveredIronKg + take).toFixed(2));
    if (line.deliveredIronKg + 0.01 >= line.needIronKg) line.built = true;
    return { finished: line.built, delivered: take };
  }

  removeLine(lineId, inventory, world, currentGameHour, playerPos) {
    const idx = this.lines.findIndex(l => l.id === lineId);
    if (idx === -1) return null;
    const line = this.lines[idx], backIron = line.deliveredIronKg > 0 ? Number((line.deliveredIronKg * 0.8).toFixed(2)) : 0;
    if (backIron >= 0.05 && inventory && !inventory.addItem('iron_ingot', backIron)) {
      world?.addLootDrop({ x: playerPos.x, y: playerPos.y, kind: 'loose', entries: [{ id: 'iron_ingot', amount: backIron }], createdHour: currentGameHour });
    }
    let returnedCargoKg = 0;
    if (line.kind === 'conveyor' && line.packets.length && inventory) {
      const grouped = {};
      for (const p of line.packets) grouped[p.itemId] = Number(((grouped[p.itemId] || 0) + p.amount).toFixed(3));
      for (const [id, amt] of Object.entries(grouped)) {
        if (amt <= 0.001) continue;
        returnedCargoKg += amt;
        if (!inventory.addItem(id, amt)) world?.addLootDrop({ x: playerPos.x, y: playerPos.y, kind: 'loose', entries: [{ id, amount: amt }], createdHour: currentGameHour });
      }
    }
    this.lines.splice(idx, 1);
    return { line, backIron, returnedCargoKg: Number(returnedCargoKg.toFixed(2)) };
  }

  removeLinesForStructure(stId, inventory, world, currentGameHour, playerPos) {
    for (const l of this.lines.filter(x => x.fromId === stId || x.toId === stId)) this.removeLine(l.id, inventory, world, currentGameHour, playerPos || { x: l.ax, y: l.ay });
  }

  pullItemFromSource(st) {
    if (!st.exportToConveyor) return null;
    if (st.hopper) {
      for (const [id, amt] of Object.entries(st.hopper)) {
        if (amt <= 0.001) continue;
        const def = CATALOG[id], take = (def && (def.unit === 'шт' || def.unit === 'м')) ? (amt >= 1 ? 1 : 0) : Number(Math.min(0.1, amt).toFixed(3));
        if (take <= 0) continue;
        st.hopper[id] = Number(Math.max(0, amt - take).toFixed(3));
        if (st.hopper[id] <= 0.001) delete st.hopper[id];
        st.hopperKg = Number(Object.values(st.hopper).reduce((a, b) => a + b, 0).toFixed(2));
        return { itemId: id, amount: take };
      }
    }
    if (st.kind === 'furnace' || st.kind === 'campfire') {
      for (let i = 0; i < 3; i++) {
        const obj = st.slots[`out_${i}`];
        if (!obj || obj.amount <= 0.001) continue;
        const cat = CATALOG[obj.id];
        if (cat?.isDish) {
          const pkt = { itemId: obj.id, amount: 1, dishKcal: obj.dishKcal, dishMl: obj.dishMl, dishName: obj.dishName, spoilPct: obj.spoilPct || 0 };
          delete st.slots[`out_${i}`];
          return pkt;
        }
        const take = Number(Math.min(0.1, obj.amount).toFixed(3));
        obj.amount = Number(Math.max(0, obj.amount - take).toFixed(4));
        if (obj.amount <= 0.001) delete st.slots[`out_${i}`];
        return { itemId: obj.id, amount: take };
      }
    }
    const def = STRUCTURE_DEFS[st.kind];
    if (def?.storageSlots) {
      for (let i = 0; i < def.storageSlots; i++) {
        const k = `s_${i}`, obj = st.slots[k], cat = obj && CATALOG[obj.id];
        if (!obj || !cat || obj.amount <= 0.001) continue;
        if (cat.isDish) {
          const pkt = { itemId: obj.id, amount: 1, dishKcal: obj.dishKcal, dishMl: obj.dishMl, dishName: obj.dishName, spoilPct: obj.spoilPct || 0 };
          delete st.slots[k];
          return pkt;
        }
        const take = (cat.unit === 'шт' || cat.unit === 'м') ? 1 : Number(Math.min(0.1, obj.amount).toFixed(3));
        obj.amount = Number(Math.max(0, obj.amount - take).toFixed(4));
        if (obj.amount <= 0.001) delete st.slots[k];
        return { itemId: obj.id, amount: take };
      }
    }
    return null;
  }

  pushItemToSink(st, itemId, amount, structures, extraMeta = null) {
    const def = STRUCTURE_DEFS[st.kind], cat = CATALOG[itemId];
    if (!def || !cat) return false;
    if (def.storageSlots) {
      let curW = 0;
      for (const o of Object.values(st.slots)) if (o) curW += o.amount * (CATALOG[o.id]?.weight ?? 1);
      if (curW + amount * (cat.weight ?? 1) > (def.maxWeightKg || 150) + 0.001) return false;
      if (cat.isDish) {
        for (let i = 0; i < def.storageSlots; i++) {
          if (!st.slots[`s_${i}`]) {
            const entry = { id: itemId, amount: 1, dishKcal: extraMeta?.dishKcal ?? cat.defaultKcal ?? 1200, dishMl: extraMeta?.dishMl ?? cat.defaultMl ?? 300 };
            if (extraMeta?.dishName) entry.dishName = extraMeta.dishName;
            if (extraMeta?.spoilPct) entry.spoilPct = extraMeta.spoilPct;
            st.slots[`s_${i}`] = entry;
            return true;
          }
        }
        return false;
      }
      for (let i = 0; i < def.storageSlots; i++) if (st.slots[`s_${i}`]?.id === itemId) { st.slots[`s_${i}`].amount = Number((st.slots[`s_${i}`].amount + amount).toFixed(4)); return true; }
      for (let i = 0; i < def.storageSlots; i++) if (!st.slots[`s_${i}`]) { st.slots[`s_${i}`] = { id: itemId, amount }; return true; }
      return false;
    }
    if (st.kind === 'coal_generator' || st.kind === 'furnace' || st.kind === 'campfire') {
      if (cat.isFuel) {
        const cur = st.slots.fuel;
        if ((cur && cur.id !== itemId) || (cur?.amount || 0) + amount > (def.fuelMaxKg || 20) + 0.001) return false;
        if (cur) cur.amount = Number((cur.amount + amount).toFixed(4)); else st.slots.fuel = { id: itemId, amount };
        structures.syncFuelFields(st);
        return true;
      }
      if ((st.kind === 'furnace' && (cat.smeltTo || cat.cookTo)) || (st.kind === 'campfire' && cat.cookTo)) {
        for (let i = 0; i < 3; i++) if (st.slots[`raw_${i}`]?.id === itemId) { st.slots[`raw_${i}`].amount = Number((st.slots[`raw_${i}`].amount + amount).toFixed(4)); return true; }
        for (let i = 0; i < 3; i++) if (!st.slots[`raw_${i}`]) { st.slots[`raw_${i}`] = { id: itemId, amount }; return true; }
      }
      return false;
    }
    if ((st.kind === 'research_computer' || st.kind === 'server_rack') && itemId === 'coolant') {
      if ((st.coolantKg || 0) + amount > 40.01) return false;
      st.coolantKg = Number(((st.coolantKg || 0) + amount).toFixed(3));
      return true;
    }
    if (st.kind === 'oil_refinery' && itemId === 'crude_oil') {
      if ((st.oilLiters || 0) + amount > 100.01) return false;
      st.oilLiters = Number(((st.oilLiters || 0) + amount).toFixed(3));
      return true;
    }
    return false;
  }

  pullFluidFromSource(st) {
    if (!st.exportToPipe) return null;
    if (st.kind === 'pumpjack') {
      if ((st.oilLiters || 0) <= 0.005) return null;
      const take = Number(Math.min(0.1, st.oilLiters).toFixed(3));
      st.oilLiters = Number(Math.max(0, st.oilLiters - take).toFixed(3));
      return { fluidType: 'crude_oil', amount: take };
    }
    if (st.kind === 'oil_refinery') {
      if ((st.fuelLiters || 0) <= 0.005) return null;
      const take = Number(Math.min(0.1, st.fuelLiters).toFixed(3));
      st.fuelLiters = Number(Math.max(0, st.fuelLiters - take).toFixed(3));
      return { fluidType: 'fuel', amount: take };
    }
    if ((st.waterLiters || 0) > 0.005 && st.waterType && st.waterType !== 'none') {
      const take = Number(Math.min(0.1, st.waterLiters).toFixed(3)), ft = st.waterType;
      st.waterLiters = Number(Math.max(0, st.waterLiters - take).toFixed(3));
      if (st.waterLiters <= 0.005) { st.waterLiters = 0; st.waterType = 'none'; }
      return { fluidType: ft, amount: take };
    }
    return null;
  }

  pushFluidToSink(st, fluidType, amount, structures) {
    if (st.kind === 'wooden_barrel' || st.kind === 'metal_cistern') {
      const maxL = getWaterTankMaxLiters(st);
      if (fluidType === 'crude_oil' || fluidType === 'fuel' || (st.waterLiters || 0) + amount > maxL + 0.01) return false;
      if ((st.waterLiters || 0) <= 0.01) st.waterType = fluidType; else if (st.waterType !== fluidType) st.waterType = 'dirty';
      st.waterLiters = Number(Math.min(maxL, (st.waterLiters || 0) + amount).toFixed(3));
      return true;
    }
    if (st.kind === 'water_purifier') {
      if (['crude_oil', 'fuel', 'clean', 'radioactive'].includes(fluidType) || (st.inputWaterLiters || 0) + amount > 100.01) return false;
      st.inputWaterType = fluidType; st.inputWaterLiters = Number(((st.inputWaterLiters || 0) + amount).toFixed(3)); return true;
    }
    if (st.kind === 'decon_station') {
      if (fluidType !== 'clean' || (st.waterLiters || 0) + amount > 50.01) return false;
      st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + amount).toFixed(3)); return true;
    }
    if (st.kind === 'research_computer' || st.kind === 'server_rack') {
      if (fluidType !== 'clean' || (st.waterLiters || 0) + amount > 100.01) return false;
      st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + amount).toFixed(3)); return true;
    }
    if (st.kind === 'research_capsule') {
      if ((st.capsuleFluidLiters || 0) > 0.01 && st.capsuleFluidType !== fluidType) return false;
      if ((st.capsuleFluidLiters || 0) + amount > 150.01) return false;
      st.capsuleFluidType = fluidType; st.capsuleFluidLiters = Number(((st.capsuleFluidLiters || 0) + amount).toFixed(3)); return true;
    }
    if (st.kind === 'oil_refinery') {
      if (fluidType === 'crude_oil' && (st.oilLiters || 0) + amount <= 100.01) { st.oilLiters = Number(((st.oilLiters || 0) + amount).toFixed(3)); return true; }
      if (fluidType === 'clean' && (st.waterLiters || 0) + amount <= 100.01) { st.waterType = 'clean'; st.waterLiters = Number(((st.waterLiters || 0) + amount).toFixed(3)); return true; }
      return false;
    }
    if (st.kind === 'coal_generator' && fluidType === 'fuel') {
      const cur = st.slots.fuel;
      if ((cur && cur.id !== 'fuel') || (cur?.amount || 0) + amount > 30.01) return false;
      if (cur) cur.amount = Number((cur.amount + amount).toFixed(4)); else st.slots.fuel = { id: 'fuel', amount };
      structures.syncFuelFields(st); return true;
    }
    return false;
  }

  update(realDt, gameDt, structures) {
    const simSec = Math.max(realDt, gameDt / Math.max(1, CONFIG.GAME_TIME_SCALE || 12)), minSp = 0.65;
    for (const line of this.lines) {
      if (!line.built) continue;
      const fromSt = structures.findById(line.fromId), toSt = structures.findById(line.toId);
      if (!fromSt?.built || !toSt?.built) continue;
      line.jammed = false;
      line.packets.sort((a, b) => b.posM - a.posM);
      for (let i = 0; i < line.packets.length; i++) {
        const pkt = line.packets[i], lim = i === 0 ? line.lengthM : Math.max(0, line.packets[i - 1].posM - minSp);
        pkt.posM = Math.min(lim, pkt.posM + simSec); // 1.0 м/с
        if (i === 0 && pkt.posM >= line.lengthM - 0.001) {
          const ok = line.kind === 'conveyor' ? this.pushItemToSink(toSt, pkt.itemId, pkt.amount, structures, pkt) : this.pushFluidToSink(toSt, pkt.fluidType, pkt.amount, structures);
          if (ok) { line.packets.shift(); i--; } else { pkt.posM = line.lengthM; line.jammed = true; }
        }
      }
      line.emitAcc += simSec;
      if (line.emitAcc >= 1.0) {
        line.emitAcc -= 1.0;
        if (!line.packets.some(p => p.posM < minSp + 0.05)) {
          const pulled = line.kind === 'conveyor' ? this.pullItemFromSource(fromSt) : this.pullFluidFromSource(fromSt);
          if (pulled) line.packets.push({ id: `pk_${pktSeq++}`, ...pulled, posM: 0 });
        }
      }
    }
  }
}