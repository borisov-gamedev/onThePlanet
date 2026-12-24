import { REGISTRY } from '../../registry.js';
import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS, BARREL_FUNNEL_UPGRADE, BARREL_FILTER_UPGRADE } from '../../data/structures.js';
import { advanceItemSpoilage } from '../inventory.js';

export function getWaterTankMaxLiters(st) {
  if (!st) return 25;
  const def = STRUCTURE_DEFS[st.kind];
  if (def?.maxWaterL) return def.maxWaterL;
  if (st.kind === 'dome' || st.kind === 'composite_dome') return CONFIG.WATER.DOME_TANK_MAX_L || 200;
  if (st.kind === 'wooden_barrel') return 25;
  if (st.kind === 'metal_cistern') return 250;
  return 100;
}

export function getBarrelUpgradeDef(barrel, key = 'filter') {
  if (key !== 'filter' && key !== 'funnel') return null;
  return {
    key: 'filter', name: 'Фильтрующая бочка', iconKey: 's_barrel_funnel',
    minutes: BARREL_FILTER_UPGRADE.minutes,
    available: !barrel.hasBarrelFilter,
    removable: Boolean(barrel.hasBarrelFilter),
    ingredients: BARREL_FILTER_UPGRADE.ingredients,
    desc: 'Фильтрует дождевую воду в чистую (ресурс фильтра — 25 л). Когда фильтр заканчивается, открытая бочка перестаёт наполняться.',
  };
}

export const industryMethods = {
  computeShorePlacement(x, y, world) {
    if (!world || world.getWaterInfoAt(x, y).inWater) return null;
    let best = null, bestEdgeDist = Infinity;
    for (const p of (world.ponds || [])) {
      if (p.waterQuality === 'lava') continue;
      if (Math.hypot(x - p.x, y - p.y) > p.radius + 3.0) continue;
      if (p.polygon?.length >= 3) {
        for (let i = 0; i < p.polygon.length; i++) {
          const a = p.polygon[i], b = p.polygon[(i + 1) % p.polygon.length];
          const ax = p.x + a.x, ay = p.y + a.y, bx = p.x + b.x, by = p.y + b.y;
          const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
          const cx = ax + ex * t, cy = ay + ey * t, d = Math.hypot(x - cx, y - cy);
          if (d < bestEdgeDist) { bestEdgeDist = d; best = { pond: p, dist: d, rotationDeg: Math.round((Math.atan2(cy - y, cx - x) * 180) / Math.PI), waterQuality: p.waterQuality || 'dirty' }; }
        }
      } else {
        const d = Math.max(0, Math.hypot(x - p.x, y - p.y) - p.radius);
        if (d < bestEdgeDist) { bestEdgeDist = d; best = { pond: p, dist: d, rotationDeg: Math.round((Math.atan2(p.y - y, p.x - x) * 180) / Math.PI), waterQuality: p.waterQuality || 'dirty' }; }
      }
    }
    const seaShore = world.computeSeaShoreAt?.(x, y);
    if (seaShore && seaShore.dist < bestEdgeDist) { bestEdgeDist = seaShore.dist; best = seaShore; }
    return best && best.dist <= 2.2 ? best : null;
  },

  findOilPoolAt(x, y, world) {
    if (!world) return null;
    for (const n of world.getVisibleNodes(x, y, 4, 4)) if (n.kind === 'oil_pool' && Math.hypot(n.x - x, n.y - y) <= 1.8) return n;
    return null;
  },

  updateCompostBin(st, gameHours) {
    const sp = st.slots?.spoiled, lv = st.slots?.leaves;
    if (!sp || sp.id !== 'spoiled_food' || sp.amount <= 0.001 || !lv || lv.id !== 'leaves' || lv.amount <= 0.001) return;
    const outObj = st.slots?.out;
    if (outObj && outObj.id !== 'compost') return;
    const freeOut = Math.max(0, 100 - (outObj?.amount || 0));
    if (freeOut <= 0.01) return;

    // 1 кг spoiled_food + 0.5 кг leaves -> 1.2 кг compost (0.5 кг spoiled / ч)
    const usedSpoiled = Math.min(0.5 * gameHours, sp.amount, lv.amount * 2.0, freeOut / 1.2);
    if (usedSpoiled <= 0.0005) return;

    const usedLeaves = usedSpoiled * 0.5;
    const madeCompost = usedSpoiled * 1.2;

    sp.amount = Number(Math.max(0, sp.amount - usedSpoiled).toFixed(4));
    if (sp.amount <= 0.0005) delete st.slots.spoiled;

    lv.amount = Number(Math.max(0, lv.amount - usedLeaves).toFixed(4));
    if (lv.amount <= 0.0005) delete st.slots.leaves;

    if (outObj) outObj.amount = Number((outObj.amount + madeCompost).toFixed(4));
    else st.slots.out = { id: 'compost', amount: Number(madeCompost.toFixed(4)) };
  },

  getBioCatalogFor(st) {
    const type = STRUCTURE_DEFS[st.kind]?.bioStationType;
    if (type === 'crop') {
      return REGISTRY.list('crops').map(c => ({ id: c.id, name: c.name, iconKey: c.iconKey, growHours: c.growHours, restsAtNight: true, outputId: c.output, outputAmt: Number(((c.yieldKg[0] + c.yieldKg[1]) * 0.75).toFixed(2)) }));
    }
    if (type === 'bio') {
      const mList = REGISTRY.list('mushrooms').map(m => ({ id: m.id, name: `${m.name} (0% света)`, iconKey: m.iconKey, growHours: m.growHours, restsAtNight: false, outputId: m.output, outputAmt: Number(((m.yieldKg[0] + m.yieldKg[1]) * 0.65).toFixed(2)) }));
      const eOut = { cryo_bloom: ['coolant', 1.5], toxo_vine: ['refined_reagent', 1], acid_fern: ['bio_rare', 1], rad_fern: ['bio_exotic', 1] };
      const eList = REGISTRY.list('exoticPlants').map(e => ({ id: e.id, name: `${e.name} (экзотика)`, iconKey: e.iconKey, growHours: e.growHours, restsAtNight: false, outputId: eOut[e.id]?.[0] || 'refined_reagent', outputAmt: eOut[e.id]?.[1] || 1 }));
      return [...mList, ...eList];
    }
    if (type === 'crystal') {
      const cOut = { cryo_crystal: ['coolant', 3.0], thermo_crystal: ['sulfur', 4.0], energy_crystal: ['energy_crystal', 1] };
      return REGISTRY.list('crystals').map(cr => ({ id: cr.id, name: cr.name, iconKey: cr.iconKey, growHours: cr.growHours, restsAtNight: false, outputId: cOut[cr.id]?.[0] || 'energy_crystal', outputAmt: cOut[cr.id]?.[1] || 1 }));
    }
    return [];
  },

  /* BIO_SLOTS_V1 */
  updateBioStation(st, gameHours, hourOfDay = 12) {
    const def = STRUCTURE_DEFS[st.kind];
    if (!def?.bioStationType || !st.bioTargetId) return;
    if (st.bioReadyLoot) {
      if (this.putIntoMachineOutput(st, st.bioReadyLoot.id, st.bioReadyLoot.amount, 80) > 0) {
        st.bioReadyLoot = null;
        st.bioProgressPct = 0;
      } else return;
    }
    const entry = this.getBioCatalogFor(st).find(x => x.id === st.bioTargetId);
    if (!entry) return;
    const powered = Boolean(st.powered && st.enabled !== false), hasFeed = (st.bioFeedKg || 0) > 0.01;
    if (!powered || (def.bioStationType !== 'crop' && !hasFeed)) {
      if (def.bioStationType === 'bio' || def.bioStationType === 'crystal') {
        st.bioFailHours = (st.bioFailHours || 0) + gameHours;
        if (st.bioFailHours >= (def.bioStationType === 'bio' ? 4 : 6)) {
          const failId = def.bioStationType === 'bio' ? 'slime' : 'stone';
          const failAmt = def.bioStationType === 'bio' ? 0.6 : 2.0;
          this.putIntoMachineOutput(st, failId, failAmt, 80);
          st.bioProgressPct = 0; st.bioFailHours = 0;
        }
      }
      return;
    }
    st.bioFailHours = Math.max(0, (st.bioFailHours || 0) - gameHours);
    const L = CONFIG.LIGHT || { CROP_REST_START_HOUR: 19, CROP_REST_END_HOUR: 5 };
    if (entry.restsAtNight && (hourOfDay >= L.CROP_REST_START_HOUR || hourOfDay < L.CROP_REST_END_HOUR)) return;

    const speedMult = def.bioStationType === 'crop' ? (hasFeed ? 2.6 : 2.0) : 1.0;
    if (hasFeed && st.slots?.feed) {
      st.slots.feed.amount = Math.max(0, Number((st.slots.feed.amount - (def.bioStationType === 'crop' ? 0.06 : 0.05) * gameHours).toFixed(4)));
      if (st.slots.feed.amount <= 0.0005) delete st.slots.feed;
      this.syncMachineSlots(st);
    }
    st.bioProgressPct = Math.min(100, Number(((st.bioProgressPct || 0) + (100 / Math.max(1, entry.growHours)) * speedMult * gameHours).toFixed(2)));
    if (st.bioProgressPct >= 100) {
      if (this.putIntoMachineOutput(st, entry.outputId, entry.outputAmt, 80) > 0) {
        st.bioProgressPct = 0;
      } else {
        st.bioReadyLoot = { id: entry.outputId, amount: entry.outputAmt, spoiled: false };
      }
    }
  },

  getActiveStorageTier(st) {
    const stDef = STRUCTURE_DEFS[st.kind];
    if (!stDef?.preservesTier) return 'none';
    const ok = Boolean(st.powered && st.enabled !== false && (!stDef.reagentId || (st.reagentKg || 0) > 0.01));
    return ok ? stDef.preservesTier : 'none';
  },

  updateStorageSpoilage(st, gameHours, ambientTemp, envOpts = {}) {
    const stDef = STRUCTURE_DEFS[st.kind];
    if (!stDef?.storageSlots || !st.slots) return;
    if (stDef.reagentId && st.powered && st.enabled !== false && (st.reagentKg || 0) > 0) {
      st.reagentKg = Math.max(0, Number((st.reagentKg - (stDef.reagentKgPerHr || 0.04) * gameHours).toFixed(3)));
    }
    const storageTier = this.getActiveStorageTier(st);
    const opts = { ...envOpts, storageTier };
    for (const [k, obj] of Object.entries(st.slots)) {
      if (!obj) continue;
      const def = CATALOG[obj.id];
      if (!def) continue;
      if (def.isFreezeCapsule && obj.capsuleSlots) {
        const capActive = obj.active !== false && (obj.chargeEu ?? 0) > 0.01 && (obj.coolantCharge ?? 0) > 0.01;
        for (const [ck, sub] of Object.entries(obj.capsuleSlots)) {
          if (!sub) continue;
          if (capActive && !CATALOG[sub.id]?.isCanned) continue;
          const r = advanceItemSpoilage(sub, gameHours, ambientTemp, { ...opts, isFreezeCapsule: capActive });
          if (r.spoiled) obj.capsuleSlots[ck] = r.replacement;
        }
        continue;
      }
      const res = advanceItemSpoilage(obj, gameHours, ambientTemp, opts);
      if (res.spoiled) st.slots[k] = res.replacement;
    }
  },

  updateCargoDronePad(pad, gameDt) {
    if (!pad.powered || !pad.targetPadId || pad.enabled === false) return;
    const target = this.findById(pad.targetPadId);
    if (!target?.built || target.kind !== 'cargo_drone_pad' || target.id === pad.id) return;

    if (pad.cargoInFlight) {
      pad.cargoFlightTimerSec = Math.max(0, (pad.cargoFlightTimerSec || 0) - gameDt);
      if (pad.cargoFlightTimerSec <= 0) {
        const cargo = pad.cargoInFlight;
        let delivered = false;
        for (let i = 0; i < 25; i++) {
          const o = target.slots[`s_${i}`];
          if (o && o.id === cargo.id && CATALOG[cargo.id]?.unit === 'кг') { o.amount = Number((o.amount + cargo.amount).toFixed(4)); delivered = true; break; }
        }
        if (!delivered) {
          for (let i = 0; i < 25; i++) if (!target.slots[`s_${i}`]) { target.slots[`s_${i}`] = { ...cargo }; delivered = true; break; }
        }
        if (delivered) pad.cargoInFlight = null;
      }
      return;
    }

    for (let i = 0; i < 25; i++) {
      const k = `s_${i}`, obj = pad.slots[k];
      if (!obj || obj.amount <= 0.001) continue;
      pad.cargoInFlight = { ...obj };
      delete pad.slots[k];
      const distM = Math.max(10, Math.hypot(target.x - pad.x, target.y - pad.y));
      pad.cargoFlightTimerSec = Math.max(60, Math.round((distM / (50 / 3.6)) * (CONFIG.GAME_TIME_SCALE || 12)));
      break;
    }
  },

  decontaminateInventory(st, inventory) {
    if (!st?.built || st.kind !== 'decon_station') return { ok: false, error: 'Станция не построена.' };
    if (!st.powered) return { ok: false, error: 'Станции дезактивации нужно 18 EU/с!' };
    if (st.waterType !== 'clean' || (st.waterLiters || 0) < 0.5) return { ok: false, error: 'Залейте Чистую воду (≥0.5 л)!' };
    let cleaned = 0;
    for (const obj of Object.values(inventory.slots)) {
      if (!obj || !(obj.radLevel > 0) || st.waterLiters < 0.5) continue;
      delete obj.radLevel; st.waterLiters = Number(Math.max(0, st.waterLiters - 0.5).toFixed(2)); cleaned++;
    }
    if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; }
    return cleaned > 0 ? { ok: true, cleaned } : { ok: false, error: 'В инвентаре нет радиоактивных предметов.' };
  },

  /* BARREL_MOD_SLOT_SYNC_V1 */
  applyBarrelUpgrade(barrel, key = 'filter') {
    const u = getBarrelUpgradeDef(barrel, key);
    if (!u?.available) return null;
    barrel.slots = barrel.slots || {};
    barrel.slots.mod = { id: 'barrel_mod_filter', amount: 1, filterLitersLeft: BARREL_FILTER_UPGRADE.maxLiters || 25 };
    barrel._slotsMigrated = true;
    barrel.hasBarrelFilter = true;
    barrel.barrelFilterLitersLeft = BARREL_FILTER_UPGRADE.maxLiters || 25;
    barrel.hasFunnel = true;
    return { key: 'filter' };
  },

  removeBarrelUpgrade(barrel, key = 'filter', { inventory, world, currentGameHour } = {}) {
    const u = getBarrelUpgradeDef(barrel, key);
    if (!u?.removable) return null;
    if (barrel.slots?.mod?.id === 'barrel_mod_filter') delete barrel.slots.mod;
    barrel.hasBarrelFilter = false;
    barrel.barrelFilterLitersLeft = 0;
    barrel.hasFunnel = false;
    const refunded = [];
    for (const [id, amt] of Object.entries(u.ingredients)) {
      const c = CATALOG[id], back = (c && (c.unit === 'шт' || c.unit === 'м')) ? Math.max(1, Math.floor(amt * 0.8)) : Number((amt * 0.8).toFixed(2));
      if (back > 0 && inventory) { if (!inventory.addItem(id, back)) world?.addLootDrop({ x: barrel.x, y: barrel.y, kind: 'loose', entries: [{ id, amount: back }], createdHour: currentGameHour }); refunded.push({ id, amount: back }); }
    }
    return { key: 'filter', refunded };
  },
};
