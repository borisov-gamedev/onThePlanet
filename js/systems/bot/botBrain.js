// BOT_BRAIN_CRITICAL_V3
import { REGISTRY } from '../../registry.js';
import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../structures.js';
import { planCraft } from '../craftPlanner.js';
import { CPU_SPECS } from '../research.js';

const BASE_LAYOUT = {
  campfire:            { x: 2.4,   y: -1.8 },
  hut:                 { x: -2.8,  y: -2.8 },
  research_table:      { x: 2.8,   y: -2.6 },
  chest:               { x: -2.6,  y: 1.0 },
  workbench:           { x: 2.8,   y: 0.8 },
  furnace:             { x: 5.5,   y: -1.6 },
  wooden_barrel:       { x: -5.2,  y: -1.0 },
  tent:                { x: -5.6,  y: -4.2 },
  large_chest:         { x: -5.8,  y: 1.8 },
  coal_generator:      { x: 7.4,   y: 1.4 },
  solar_panel:         { x: 5.2,   y: 4.0 },
  battery:             { x: 3.0,   y: 3.6 },
  research_capsule:    { x: 0.6,   y: 3.8 },
  research_computer:   { x: 2.6,   y: 6.4 },
  server_rack:         { x: 5.8,   y: 6.6 },
  dome:                { x: -11.0, y: 0.0, radius: 3.4 },
  fridge:              { x: -11.0, y: -1.1 },
  freezer:             { x: -11.0, y: 1.2 },
  metal_cistern:       { x: -7.5,  y: -2.2 },
  auto_drill:          { x: 10.4,  y: -0.6 },
  water_purifier:      { x: -7.6,  y: 3.8 },
  oil_refinery:        { x: 11.5,  y: 4.5 },
  processor_station:   { x: 8.4,   y: 7.2 },
  oxygen_station:      { x: -8.2,  y: -5.4 },
  lead_chest:          { x: -5.8,  y: 4.5 },
  decon_station:       { x: -2.6,  y: 7.2 },
  crystal_chamber:     { x: 11.4,  y: 8.4 },
  crystal_generator:   { x: 9.8,   y: 1.8 },
  ai_core:             { x: 4.2,   y: 9.8 },
  molecular_assembler: { x: 8.0,   y: 10.8 },
};

// Минимальный набор обязательных технологий по тирам (крит. путь до ИИ-Ядра + базовый минимум выживания).
// Всё, что сюда не входит и не требуется по prereqs, бот пропускает, чтобы в отчёте было видно, что необязательно!
const TIER_ANCHORS = {
  1: ['bp_workbench', 'bp_furnace', 'bp_stone_pickaxe', 'bp_struct_tent'],
  2: [
    'bp_energy_grid', 'bp_struct_solar', 'bp_struct_coal_gen', 'bp_struct_battery',
    'bp_struct_research_capsule', 'bp_advanced_table', 'bp_computer_core', 'bp_item_cpu_t1',
    'bp_iron_pickaxe', 'bp_item_iron_axe', 'bp_item_knife', 'bp_item_liquid_capsule',
    'bp_item_simple_backpack', 'bp_struct_large_chest', 'bp_bow', 'bp_item_arrow',
    'bp_item_chitin_helmet', 'bp_item_chitin_vest',
  ],
  3: [
    'bp_dome_base', 'bp_auto_drill', 'bp_server_cooling', 'bp_item_cpu_t2',
    'bp_item_travel_pack', 'bp_item_iron_armor', 'bp_item_gas_mask',
    'bp_item_air_filter', 'bp_oxygen_tank', 'bp_item_geiger_counter', 'bp_item_chem_suit',
  ],
  4: [
    'bp_struct_pumpjack', 'bp_struct_oil_refinery', 'bp_cryo_survival',
    'bp_struct_lead_chest', 'bp_struct_decon_station', 'bp_computer_processor',
    'bp_item_lead_plate', 'bp_item_refined_reagent', 'bp_item_circuit_board',
    'bp_item_processor', 'bp_item_hi_cap_battery', 'bp_item_energy_crystal',
    'bp_item_cpu_t3', 'bp_auto_research_1', 'bp_auto_research_2', 'bp_item_cooling_suit',
  ],
  5: [
    'bp_struct_crystal_chamber', 'bp_crystal_power',
    'bp_item_climate_suit', 'bp_item_cpu_t4', 'bp_auto_research_3',
  ],
  6: ['bp_item_cpu_t5', 'bp_item_ai_chip', 'bp_auto_research_4', 'bp_ai_core'],
};

const NOVICE_EXTRAS = ['bp_item_sun_hat', 'bp_struct_barrel', 'bp_item_slingshot', 'bp_item_herb_salve', 'bp_item_scales'];

function addWithPrereqs(id, outSet) {
  if (!id || outSet.has(id)) return;
  const node = REGISTRY.get('research', id);
  if (!node) return;
  outSet.add(id);
  for (const p of (node.prereqs || [])) addWithPrereqs(p, outSet);
}

export function getRequiredResearchSet(maxTier = 6, includeAiFinale = false) {
  const out = new Set();
  if (includeAiFinale) {
    addWithPrereqs('bp_quantum_beacon', out);
    return out;
  }
  const lim = Math.max(1, Math.min(6, maxTier || 6));
  for (let t = 1; t <= lim; t++) {
    for (const id of (TIER_ANCHORS[t] || [])) addWithPrereqs(id, out);
  }
  return out;
}

export function getRequiredTierNodes(tier) {
  const reqSet = getRequiredResearchSet(6, false);
  return REGISTRY.list('research').filter(n => !n.requiresAiCore && (n.tier || 1) === tier && reqSet.has(n.id));
}

const SMELT_SOURCES = { iron_ingot: 'iron_ore', copper_ingot: 'copper_ore', lead_ingot: 'lead_ore' };
const BOULDER_EXTRAS = new Set(['sulfur', 'saltpeter']);
const ANIMAL_LOOT_SRC = {
  leather: ['rabbit', 'deer', 'boar'],
  raw_meat: ['rabbit', 'deer', 'boar'],
  wool: ['goat'],
  fur: ['wolf', 'bear', 'snow_beast'],
};
const MONSTER_LOOT_SRC = {
  chitin: ['beetle', 'desert_beetle'],
  spider_silk: ['spider'],
};
const DANGEROUS_ANIMALS = new Set(['wolf', 'bear', 'snow_beast', 'jungle_predator']);

const ESSENTIALS_KEEP = new Set([
  'cobblestone', 'stone_pickaxe', 'iron_pickaxe', 'iron_axe', 'knife', 'stone_scraper',
  'sharp_stick', 'slingshot', 'bow', 'hand_cannon', 'arrow', 'iron_pot', 'wooden_flask',
  'liquid_capsule', 'simple_rod', 'good_rod', 'oxygen_tank', 'simple_sack', 'simple_backpack', 'travel_pack',
  'herb_salve', 'chem_medkit', 'bio_stim', 'antidote', 'antirad_pills', 'air_filter',
]);

export class BotBrain {
  constructor(profile = 'optimal') {
    this.profile = profile;
    this.reset();
  }

  reset() {
    this.exploreStep = 0;
    this.lastMissingItem = null;
    this.badNodes = new Map();
    this.deferredTechs = new Map();
    this.exploreFailCounts = new Map();
    this.failedExploreItems = new Map();
  }

  isBad(id, nowH = 0) {
    const exp = this.badNodes.get(id);
    if (!exp) return false;
    if (nowH >= exp) { this.badNodes.delete(id); return false; }
    return true;
  }

  markBad(id, nowH = 0, hours = 8) {
    if (!id) return;
    this.badNodes.set(id, nowH + hours);
  }

  isTechDeferred(bpId, nowH = 0) {
    const exp = this.deferredTechs.get(bpId);
    if (!exp) return false;
    if (nowH >= exp) { this.deferredTechs.delete(bpId); return false; }
    return true;
  }

  deferTech(bpId, nowH = 0, hours = 14) {
    if (!bpId) return;
    this.deferredTechs.set(bpId, nowH + hours);
  }

  isItemUnavailable(itemId, nowH = 0) {
    const exp = this.failedExploreItems.get(itemId);
    if (!exp) return false;
    if (nowH >= exp) { this.failedExploreItems.delete(itemId); return false; }
    return true;
  }

  noteItemFound(itemId) {
    if (!itemId) return;
    this.exploreFailCounts.delete(itemId);
    this.failedExploreItems.delete(itemId);
  }

  noteExploreDone(itemId, nowH = 0) {
    if (!itemId) return;
    const cnt = (this.exploreFailCounts.get(itemId) || 0) + 1;
    this.exploreFailCounts.set(itemId, cnt);
    if (cnt >= 4) {
      this.exploreFailCounts.set(itemId, 0);
      this.failedExploreItems.set(itemId, nowH + 8);
    }
  }

  findStruct(structures, kind, requireBuilt = true) {
    return structures.structures.find(s => s.kind === kind && (!requireBuilt || s.built)) || null;
  }

  findAllChests(structures) {
    return structures.structures.filter(s => s.built && STRUCTURE_DEFS[s.kind]?.storageSlots && !STRUCTURE_DEFS[s.kind]?.isVehicle && s.kind !== 'research_capsule');
  }

  getStockInChests(structures, itemId) {
    let sum = 0;
    for (const c of this.findAllChests(structures)) {
      for (const o of Object.values(c.slots || {})) if (o?.id === itemId) sum += o.amount;
    }
    return sum;
  }

  findChestWithItem(structures, itemId) {
    for (const c of this.findAllChests(structures)) {
      for (const o of Object.values(c.slots || {})) if (o?.id === itemId && o.amount > 0.01) return c;
    }
    return null;
  }

  getTotalAvailable(inv, structures, itemId) {
    return inv.getTotalAmount(itemId, true) + this.getStockInChests(structures, itemId);
  }

  hasMeleeWeapon(inv, minDmg = 9) {
    for (const sid of Object.keys(inv.slots || {})) {
      if (!(sid.startsWith('belt-') || sid.startsWith('grid-'))) continue;
      const o = inv.slots[sid], d = o && CATALOG[o.id];
      if (d?.isWeapon && !d.isRanged && (d.damage || 0) >= minDmg && (!o.maxDurability || o.durability > 2)) return true;
    }
    return false;
  }

  hasGoodRangedWeapon(inv) {
    for (const sid of Object.keys(inv.slots || {})) {
      if (!(sid.startsWith('belt-') || sid.startsWith('grid-'))) continue;
      const o = inv.slots[sid], d = o && CATALOG[o.id];
      if (d?.id === 'bow' && (!o.maxDurability || o.durability > 2) && inv.getTotalAmount('arrow', true) >= 1) return true;
    }
    return false;
  }

  findFreeBuildPos(kind, structures, world) {
    const def = STRUCTURE_DEFS[kind];
    if (def?.requiresOil) {
      const oil = this.findNearestNode(world, 0, 0, n => n.kind === 'oil_pool', 420);
      if (oil && structures.canPlaceAt(kind, oil.x, oil.y, world)) return { x: oil.x, y: oil.y };
      return null;
    }
    const slot = BASE_LAYOUT[kind] || { x: 0, y: 0 };
    const radius = slot.radius || (kind === 'dome' ? 3.4 : undefined);
    if (structures.canPlaceAt(kind, slot.x, slot.y, world, radius)) return { x: slot.x, y: slot.y, radius };
    for (let r = 1.6; r <= 20; r += 1.5) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const x = Number((slot.x + Math.cos(a) * r).toFixed(1));
        const y = Number((slot.y + Math.sin(a) * r).toFixed(1));
        if (structures.canPlaceAt(kind, x, y, world, radius)) return { x, y, radius };
      }
    }
    return null;
  }

  getNextResearchTarget(research, maxTier = 3, nowH = 0) {
    const reqSet = getRequiredResearchSet(maxTier, false);
    if (this.profile === 'novice') {
      for (const id of NOVICE_EXTRAS) {
        const n = research.getNode(id);
        if (n && (n.tier || 1) <= maxTier) reqSet.add(id);
      }
    }
    const isReady = (n) =>
      n && !research.isUnlocked(n.id) &&
      (n.tier || 1) <= maxTier &&
      !n.requiresAiCore &&
      reqSet.has(n.id) &&
      (n.prereqs || []).every(p => research.isUnlocked(p));

    const ready = REGISTRY.list('research')
      .filter(isReady)
      .sort((a, b) => (a.tier || 1) - (b.tier || 1) || (a.bytes || 0) - (b.bytes || 0));

    const nonDeferred = ready.find(n => !this.isTechDeferred(n.id, nowH));
    if (nonDeferred) return nonDeferred;
    return ready[0] || null;
  }

  findBestFoodSlot(inv, allowToxic = false) {
    let best = null, bestScore = -1;
    for (const [sid, o] of Object.entries(inv.slots || {})) {
      if (!o || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
      const d = CATALOG[o.id];
      if (!d?.eat?.kcalPerKg || (d.isCanned && o.lidBurst)) continue;
      if (!allowToxic && (d.eat.toxPerKg || 0) > 0) continue;
      if (allowToxic && (d.eat.toxPerKg || 0) > 10) continue;
      const score = ((d.eat.toxPerKg ? 0 : 10000) + (d.isDish || d.isCanned ? 4000 : 0) + (o.spoilPct || 0) * 15 + d.eat.kcalPerKg * 0.5);
      if (score > bestScore) { bestScore = score; best = { slotId: sid, item: o, def: d }; }
    }
    return best;
  }

  findDrinkableSlot(inv, allowDirty = false) {
    for (const mode of (allowDirty ? ['clean', 'berry', 'dirty'] : ['clean', 'berry'])) {
      for (const [sid, o] of Object.entries(inv.slots || {})) {
        if (!o || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
        const d = CATALOG[o.id];
        if (!d) continue;
        if (mode === 'berry' && d.eat?.mlPerKg && !(d.eat.toxPerKg > 0)) return { kind: 'eat', slotId: sid };
        if (mode !== 'berry' && d.isLiquidContainer && !d.isSlimeContainer && o.waterType === mode && (o.waterLiters || 0) > 0.08) {
          return { kind: 'flask', slotId: sid };
        }
      }
    }
    return null;
  }

  findBestMedSlot(inv) {
    for (const id of ['herb_salve', 'chem_medkit', 'bio_stim']) {
      for (const [sid, o] of Object.entries(inv.slots || {})) {
        if (o?.id === id && (sid.startsWith('grid-') || sid.startsWith('belt-'))) return { slotId: sid, item: o, def: CATALOG[id] };
      }
    }
    return null;
  }

  findNearestNode(world, x, y, pred, maxDist = 140, nowH = 0) {
    const wrapped = (n) => !this.isBad(n.id, nowH) && pred(n);
    if (world.findNearestNodeSpiral) return world.findNearestNodeSpiral(x, y, wrapped, maxDist);
    let best = null, bestD = maxDist;
    for (const ch of world.chunks.values()) {
      for (const n of (ch.nodes || [])) {
        if (!wrapped(n)) continue;
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < bestD) { bestD = d; best = n; }
      }
    }
    return best;
  }

  findNearestPond(world, x, y, maxDist = 140, nowH = 0) {
    let best = null, bestD = maxDist;
    for (const p of (world.ponds || [])) {
      if (this.isBad(p.id, nowH)) continue;
      if (p.waterQuality === 'lava' || p.waterQuality === 'salty' || p.waterQuality === 'toxic' || p.waterQuality === 'acid' || p.waterQuality === 'radioactive') continue;
      if (world.getPondIceState(p) === 'thin' && !world.hasIceHoleNear(p, x, y)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  findNearestEnemy(entities, x, y, pred, maxDist = 110, nowH = 0) {
    let best = null, bestD = maxDist;
    for (const m of (entities.monsters || [])) {
      if (this.isBad(m.id, nowH) || !pred('monster', m)) continue;
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < bestD) { bestD = d; best = { type: 'monster', ent: m, d }; }
    }
    for (const a of (entities.animals || [])) {
      if (this.isBad(a.id, nowH) || !pred('animal', a)) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestD) { bestD = d; best = { type: 'animal', ent: a, d }; }
    }
    return best;
  }

  pickExplorePoint(player, bias = 'ring') {
    this.exploreStep++;
    const step = this.exploreStep;
    let ang = (step * 1.17) % (Math.PI * 2);
    if (bias === 'north') ang = -Math.PI / 2 + ((step % 5) - 2) * 0.42;
    else if (bias === 'south') ang = Math.PI / 2 + ((step % 5) - 2) * 0.42;
    else if (bias === 'outer') ang = (step * 0.91) % (Math.PI * 2);
    const stepDist = bias === 'outer' ? 38 : 26;
    const tx = Math.round(player.x + Math.cos(ang) * stepDist);
    const ty = Math.round(player.y + Math.sin(ang) * stepDist);
    if (bias === 'ring' && Math.hypot(tx, ty) > 260) {
      return { x: Math.round(Math.cos(ang) * 140), y: Math.round(Math.sin(ang) * 140) };
    }
    return { x: tx, y: Math.max(-1500, Math.min(1000, ty)) };
  }

  getBasePos(structures) {
    const b = this.findStruct(structures, 'campfire', true) || this.findStruct(structures, 'tent', true) || this.findStruct(structures, 'research_table', true);
    return b ? { x: b.x, y: b.y } : { x: 0, y: 0 };
  }

  findUnEquippedUpgrade(inv) {
    const bpOrder = ['travel_pack', 'simple_backpack', 'simple_sack'];
    const curBp = inv.slots['backpack']?.id;
    const curBpRank = curBp ? bpOrder.indexOf(curBp) : 99;
    for (const [sid, o] of Object.entries(inv.slots)) {
      if (!o || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
      const d = CATALOG[o.id];
      if (!d) continue;
      if (d.type === 'backpack' && bpOrder.indexOf(o.id) !== -1 && bpOrder.indexOf(o.id) < curBpRank) return true;
      if (['head', 'respirator', 'outerwear', 'armor'].includes(d.type) && !inv.slots[d.type]) return true;
      if (d.type === 'sensor') {
        for (let i = 1; i <= inv.getSensorSlotCount(); i++) if (!inv.slots[`sensor-${i}`]) return true;
      }
    }
    return false;
  }

  decideSurvival(sys) {
    const { player, inventory, world, structures, entities, time } = sys;
    const P = CONFIG.PLAYER, nowH = time.totalGameHours;
    const bS = world.getBiomeSampleAt(player.x, player.y, time.hourOfDay);
    const ambT = time.getAmbientTemp(bS.tempOffset, bS.isExtreme);
    const cMin = player.getEffectiveComfortRange().min;
    const base = this.getBasePos(structures);

    // 1. Враг гонится за ботом
    const chasing = this.findNearestEnemy(entities, player.x, player.y, (t, e) => {
      if (t === 'monster') return entities.isMonsterChasingPlayer(e, player, false);
      return entities.isAnimalChasingPlayer(e, player);
    }, 15, nowH);
    if (chasing) {
      const strongMob = chasing.type === 'animal' && DANGEROUS_ANIMALS.has(chasing.ent.typeKey);
      const armed = this.hasMeleeWeapon(inventory, 9) || this.hasGoodRangedWeapon(inventory);
      const shouldFlee = player.hp < 35 || (strongMob && !this.hasGoodRangedWeapon(inventory) && player.hp < 85) || (!armed && player.hp < 60);
      if (shouldFlee) {
        const bx = base.x - player.x, by = base.y - player.y, bd = Math.hypot(bx, by);
        const ax = bd > 8 ? (bx / bd) : ((player.x - chasing.ent.x) / Math.max(0.1, Math.hypot(player.x - chasing.ent.x, player.y - chasing.ent.y)));
        const ay = bd > 8 ? (by / bd) : ((player.y - chasing.ent.y) / Math.max(0.1, Math.hypot(player.x - chasing.ent.x, player.y - chasing.ent.y)));
        return { kind: 'move', x: player.x + ax * 16, y: player.y + ay * 16, activity: 'combat', reason: `отступление от ${chasing.ent.name}` };
      }
      return { kind: 'hunt', entityType: chasing.type, entityId: chasing.ent.id, activity: 'combat', reason: `бой: ${chasing.ent.name}` };
    }

    // 2. Разгрузка при перегрузе
    const ov = inventory.getOverloadInfo();
    if (ov.loadPct >= 92) {
      const unbuilt = structures.structures.find(s => !s.built && structures.getNextChunkPlan(s, inventory));
      if (unbuilt) return { kind: 'build_step', structId: unbuilt.id, activity: 'build', reason: `разгрузка в проекцию: ${unbuilt.name}` };
      const chest = this.findAllChests(structures)[0];
      if (chest) {
        const neededIds = new Set();
        for (const s of structures.structures) {
          if (s.built) continue;
          const stp = structures.getStepsFor(s);
          for (let i = 0; i < stp.length; i++) if (structures.getStepDelivered(s, i) + 0.01 < stp[i].amount) neededIds.add(stp[i].id);
        }
        const dumpIds = Object.values(inventory.slots).filter(o => o && !ESSENTIALS_KEEP.has(o.id) && !neededIds.has(o.id) && !CATALOG[o.id]?.eat && CATALOG[o.id]?.type === 'any').map(o => o.id);
        if (dumpIds.length) return { kind: 'stash', chestId: chest.id, itemIds: [...new Set(dumpIds)], activity: 'move', reason: 'разгрузка в сундук' };
      }
    }

    // 3. Авто-экипировка лучшего снаряжения
    if (this.findUnEquippedUpgrade(inventory)) return { kind: 'equip_gear', activity: 'idle', reason: 'надеть снаряжение' };

    // 4. Лечение аптечкой или отдых при низком HP
    if (player.hp < 55) {
      const med = this.findBestMedSlot(inventory);
      if (med) return { kind: 'use_med', slotId: med.slotId, activity: 'sleep', reason: `лечение: ${med.def.name}` };
    }

    // 5. Холод или опасное намокание при прохладной погоде -> сушка и отогрев у костра
    const needWarm = player.freezing > 15 || player.bodyTemp < cMin - 3 || (player.wetness > 45 && ambT < 16);
    if (needWarm) {
      const fire = this.findStruct(structures, 'campfire', true) || this.findStruct(structures, 'furnace', true);
      if (fire) {
        if (!fire.lit || (fire.fuelKg || 0) < 1.0) {
          if (inventory.getTotalAmount('wood', true) >= 0.4) return { kind: 'fuel_fire', structId: fire.id, fuelId: 'wood', activity: 'build', reason: 'топливо в костёр (холод)' };
          const nearStick = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stick', 75, nowH);
          if (nearStick) return { kind: 'gather', nodeId: nearStick.id, minutes: 0, activity: 'gather', itemId: 'wood', reason: 'палки для костра' };
        } else {
          if (Math.hypot(player.x - fire.x, player.y - fire.y) > 2.2) return { kind: 'move', x: fire.x, y: fire.y + 1.35, stopDist: 0.65, activity: 'move', reason: 'погреться/просохнуть у костра' };
          return { kind: 'wait_short', hours: 0.4, goal: 'warm', activity: 'sleep', reason: 'отогрев/сушка у костра' };
        }
      }
    }

    // 6. Еда (порог выше — 44%, чтобы не умирать в походе)
    if (player.hunger < P.MAX_HUNGER * 0.44) {
      const food = this.findBestFoodSlot(inventory, false);
      if (food) return { kind: 'eat', slotId: food.slotId, activity: 'sleep', reason: `поесть ${food.def.name}` };
      const fire = this.findStruct(structures, 'campfire', true);
      if (fire && (inventory.getTotalAmount('raw_meat', true) >= 0.1 || inventory.getTotalAmount('raw_fish', true) >= 0.1)) {
        return { kind: 'cook_pot', structId: fire.id, activity: 'craft', reason: 'жарка еды на костре' };
      }
      const foodNode = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.harvested && (!n.isPlanted || n.stage === 'adult') && (n.sub === 'blue_berry' || n.sub === 'corn'), 110, nowH);
      if (foodNode) return { kind: 'gather', nodeId: foodNode.id, minutes: 5, activity: 'gather', itemId: foodNode.sub, reason: `сбор еды (${foodNode.name})` };
      if (this.hasMeleeWeapon(inventory, 9) || this.hasGoodRangedWeapon(inventory)) {
        const prey = this.findNearestEnemy(entities, player.x, player.y, (t, e) => t === 'animal' && e.typeKey === 'rabbit', 95, nowH);
        if (prey) return { kind: 'hunt', entityType: 'animal', entityId: prey.ent.id, activity: 'combat', reason: 'охота на зайца (еда)' };
      }
      const emergencyFood = this.findBestFoodSlot(inventory, player.hunger < P.MAX_HUNGER * 0.2);
      if (emergencyFood) return { kind: 'eat', slotId: emergencyFood.slotId, activity: 'sleep', reason: `аварийная еда: ${emergencyFood.def.name}` };
    }

    // 7. Вода
    if (player.thirst < P.MAX_THIRST * 0.44) {
      const dr = this.findDrinkableSlot(inventory, player.thirst < P.MAX_THIRST * 0.25);
      if (dr) return dr.kind === 'eat' ? { kind: 'eat', slotId: dr.slotId, activity: 'sleep', reason: 'съесть водянику' } : { kind: 'drink_flask', slotId: dr.slotId, activity: 'sleep', reason: 'попить из фляги' };
      const wb = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.harvested && (!n.isPlanted || n.stage === 'adult') && n.sub === 'water_berry', 110, nowH);
      if (wb) return { kind: 'gather', nodeId: wb.id, minutes: 5, activity: 'gather', itemId: 'water_berry', reason: 'сбор водяники (жажда)' };
      const pond = this.findNearestPond(world, player.x, player.y, 130, nowH);
      if (pond) return { kind: 'drink_pond', pondId: pond.id, activity: 'sleep', reason: 'попить из водоёма' };
    }

    // 8. Сон
    if (player.wakefulness < 26) {
      const shelter = this.findStruct(structures, 'dome', true) || this.findStruct(structures, 'tent', true) || this.findStruct(structures, 'hut', true);
      return { kind: 'sleep', structId: shelter?.id || null, hours: 7.5, activity: 'sleep', reason: shelter ? `сон в ${shelter.name}` : 'сон на земле' };
    }

    // 9. Восстановление HP у базы перед выходом в опасный бой
    if (player.hp < 60 && player.hunger > P.MAX_HUNGER * 0.35 && player.thirst > P.MAX_THIRST * 0.35) {
      const fire = this.findStruct(structures, 'campfire', true);
      if (fire && Math.hypot(player.x - fire.x, player.y - fire.y) > 2.5) {
        return { kind: 'move', x: fire.x, y: fire.y + 1.35, stopDist: 0.7, activity: 'move', reason: 'к костру для лечения' };
      }
      return { kind: 'wait_short', hours: 0.5, goal: 'heal', activity: 'sleep', reason: 'восстановление HP' };
    }

    // 10. Возврат за своим трупным мешком после смерти (не крафтим 50 мешков заново!)
    const deathDrop = (world.lootDrops || []).find(d => d.kind === 'death' && d.entries?.length && !this.isBad(d.id, nowH) && Math.hypot(d.x - player.x, d.y - player.y) < 320);
    if (deathDrop && player.hp >= 65 && player.hunger >= P.MAX_HUNGER * 0.45 && player.thirst >= P.MAX_THIRST * 0.45) {
      if (Math.hypot(deathDrop.x, deathDrop.y) > 105 && !this.hasMeleeWeapon(inventory, 9)) {
        const wAct = this.ensureCraft(sys, 'sharp_stick', 1);
        if (wAct) return wAct;
      }
      return { kind: 'recover_death', dropId: deathDrop.id, activity: 'move', reason: 'вернуть вещи с места смерти' };
    }
    return null;
  }

  ensureStructure(sys, kind, depth = 0, vis = new Set()) {
    const vk = `struct:${kind}`;
    if (depth > 8 || vis.has(vk)) return null;
    const { structures, world, inventory, research } = sys;
    const existing = this.findStruct(structures, kind, false);
    if (existing?.built) return null;
    const def = STRUCTURE_DEFS[kind];
    if (!def) return null;
    if (def.blueprintId && !research.isUnlocked(def.blueprintId)) return null;

    if (!existing) {
      const pos = this.findFreeBuildPos(kind, structures, world);
      if (!pos) {
        const bias = def.requiresOil ? 'ring' : 'ring';
        return { kind: 'explore', ...this.pickExplorePoint(sys.player, bias), activity: 'move', itemId: def.requiresOil ? 'oil_pool' : undefined, reason: `поиск места для ${def.name}` };
      }
      return { kind: 'build', structKind: kind, x: pos.x, y: pos.y, radius: pos.radius, activity: 'build', reason: `проекция: ${def.name}` };
    }
    vis.add(vk);
    try {
      if (structures.getNextChunkPlan(existing, inventory)) {
        return { kind: 'build_step', structId: existing.id, activity: 'build', reason: `стройка: ${def.name}` };
      }
      const steps = structures.getStepsFor(existing);
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i], deliv = structures.getStepDelivered(existing, i);
        const rem = Number((s.amount - deliv).toFixed(3));
        if (rem <= 0.005) continue;
        const have = inventory.getTotalAmount(s.id, true);
        if (have + 0.001 < rem) return this.ensureItem(sys, s.id, rem - have, `для ${def.name}`, depth + 1, vis);
      }
      return { kind: 'build_step', structId: existing.id, activity: 'build', reason: `стройка: ${def.name}` };
    } finally {
      vis.delete(vk);
    }
  }

  ensurePowerConnection(sys, targetSt) {
    const { structures, powerGrid } = sys;
    const src = this.findStruct(structures, 'battery', true) || this.findStruct(structures, 'coal_generator', true) || this.findStruct(structures, 'solar_panel', true);
    if (!src || !targetSt || src.id === targetSt.id) return null;
    const already = powerGrid.cables.find(c => (c.fromId === src.id && c.toId === targetSt.id) || (c.fromId === targetSt.id && c.toId === src.id));
    if (already?.built) return null;
    const needM = already ? (already.lengthM - already.deliveredM) : Math.max(1, Math.ceil(Math.hypot(targetSt.x - src.x, targetSt.y - src.y)));
    if (sys.inventory.getTotalAmount('cable', true) < needM) return this.ensureItem(sys, 'cable', needM - sys.inventory.getTotalAmount('cable', true), 'кабель для сети EU');
    return { kind: 'cable', fromId: src.id, toId: targetSt.id, activity: 'build', reason: `кабель к ${targetSt.name}` };
  }

  ensureTool(sys, category, depth = 0, vis = new Set()) {
    const vk = `tool:${category}`;
    if (depth > 8 || vis.has(vk)) return null;
    const { inventory, research, structures } = sys;
    const best = inventory.findBestToolFor(category);
    if (best && best.eff >= (category === 'wood' ? 0.6 : 0.75)) return null;
    vis.add(vk);
    try {
      if (category === 'butcher') {
        if (research.isUnlocked('bp_item_knife') && this.findStruct(structures, 'workbench', true)) return this.ensureCraft(sys, 'knife', 1, depth + 1, vis);
        if (research.isUnlocked('bp_item_stone_scraper')) return this.ensureCraft(sys, 'stone_scraper', 1, depth + 1, vis);
        return null;
      }
      if (research.isUnlocked('bp_iron_pickaxe') && category !== 'wood' && this.findStruct(structures, 'workbench', true) && this.getTotalAvailable(inventory, structures, 'iron_ingot') >= 1.5) {
        return this.ensureCraft(sys, 'iron_pickaxe', 1, depth + 1, vis);
      }
      if (research.isUnlocked('bp_item_iron_axe') && category === 'wood' && this.findStruct(structures, 'workbench', true) && this.getTotalAvailable(inventory, structures, 'iron_ingot') >= 1.5) {
        return this.ensureCraft(sys, 'iron_axe', 1, depth + 1, vis);
      }
      if (research.isUnlocked('bp_stone_pickaxe') && (!best || best.eff < 0.6)) return this.ensureCraft(sys, 'stone_pickaxe', 1, depth + 1, vis);
      if (!best) return this.ensureCraft(sys, 'cobblestone', 1, depth + 1, vis);
      return null;
    } finally {
      vis.delete(vk);
    }
  }

  ensureCraft(sys, itemId, qty = 1, depth = 0, vis = new Set()) {
    const vk = `craft:${itemId}`;
    if (depth > 8 || vis.has(vk)) return null;
    const { inventory, research, structures } = sys;
    const rec = REGISTRY.list('recipes').find(r => r.output === itemId && (!r.blueprintId || research.isUnlocked(r.blueprintId)));
    if (!rec) return null;
    const isProc = rec.station === 'processor', isMol = rec.station === 'molecular';
    if (isProc && !research.isUnlocked('bp_computer_processor')) return null;
    if (isMol && !research.isUnlocked('bp_ai_assembler')) return null;
    vis.add(vk);
    try {
      if (rec.station === 'workbench') {
        const wbAct = this.ensureStructure(sys, 'workbench', depth + 1, vis);
        if (wbAct) return wbAct;
      } else if (isProc) {
        const pSt = this.findStruct(structures, 'super_processor', true) || this.findStruct(structures, 'processor_station', true);
        if (!pSt) { const pAct = this.ensureStructure(sys, 'processor_station', depth + 1, vis); if (pAct) return pAct; return null; }
        const cAct = this.ensurePowerConnection(sys, pSt); if (cAct) return cAct;
      } else if (isMol) {
        const mSt = this.findStruct(structures, 'molecular_assembler', true);
        if (!mSt) { const mAct = this.ensureStructure(sys, 'molecular_assembler', depth + 1, vis); if (mAct) return mAct; return null; }
        const cAct = this.ensurePowerConnection(sys, mSt); if (cAct) return cAct;
      }
      const batches = Math.max(1, Math.ceil(qty / Math.max(0.01, rec.amount || 1)));
      const wbBuilt = Boolean(this.findStruct(structures, 'workbench', true));
      const procMode = isMol ? 'molecular' : isProc;
      const plan = planCraft(rec, batches, inventory, research, Boolean(wbBuilt || isProc || isMol), procMode);
      if (plan.ok) {
        const spd = (isProc && this.findStruct(structures, 'super_processor', true)) ? 3 : 1;
        return { kind: 'craft', recipeId: rec.id, count: batches, workbenchMode: Boolean(wbBuilt || isProc || isMol), station: rec.station, speedMult: spd, activity: 'craft', reason: `крафт: ${CATALOG[itemId]?.name || itemId}` };
      }
      for (const [ingId, perB] of Object.entries(rec.ingredients || {})) {
        const need = Number((perB * batches).toFixed(3));
        const have = inventory.getTotalAmount(ingId, true);
        if (have + 0.001 < need) return this.ensureItem(sys, ingId, need - have, `для ${CATALOG[itemId]?.name || itemId}`, depth + 1, vis);
      }
      return null;
    } finally {
      vis.delete(vk);
    }
  }

  ensureItem(sys, itemId, missAmt, why = '', depth = 0, vis = new Set()) {
    const vk = `item:${itemId}`;
    if (depth > 8 || vis.has(vk)) return null;
    const { inventory, structures, world, entities, player, research, time } = sys;
    const nowH = time.totalGameHours;
    this.lastMissingItem = itemId;

    const ch = inventory.getOverloadInfo().loadPct < 82 ? this.findChestWithItem(structures, itemId) : null;
    if (ch) return { kind: 'pull_chest', chestId: ch.id, itemId, amount: missAmt, activity: 'move', reason: `взять ${CATALOG[itemId]?.name || itemId} из сундука` };

    vis.add(vk);
    try {
      if (SMELT_SOURCES[itemId]) {
        const oreId = SMELT_SOURCES[itemId];
        const furnAct = this.ensureStructure(sys, 'furnace', depth + 1, vis);
        if (furnAct) return furnAct;
        const furn = this.findStruct(structures, 'furnace', true);
        for (let i = 0; i < 2; i++) {
          if (furn.slots[`out_${i}`]?.id === itemId && furn.slots[`out_${i}`].amount > 0.05) {
            return { kind: 'collect_station', structId: furn.id, activity: 'gather', reason: `забрать ${CATALOG[itemId]?.name}` };
          }
        }
        const needOre = Number((missAmt * 1.55).toFixed(2));
        const oreInFurn = [0, 1].reduce((s, i) => s + (furn.slots[`raw_${i}`]?.id === oreId ? furn.slots[`raw_${i}`].amount : 0), 0);
        if (oreInFurn + 0.01 < needOre && inventory.getTotalAmount(oreId, true) < needOre - oreInFurn) {
          const oAct = this.ensureItem(sys, oreId, needOre - oreInFurn - inventory.getTotalAmount(oreId, true), `для плавки ${CATALOG[itemId]?.name}`, depth + 1, vis);
          if (oAct) return oAct;
        }
        const coalInFurn = furn.slots?.fuel?.id === 'coal' ? furn.slots.fuel.amount : 0;
        const needCoal = Math.max(0.6, Number((missAmt * 0.7).toFixed(2)));
        if (coalInFurn + 0.01 < needCoal && inventory.getTotalAmount('coal', true) < needCoal - coalInFurn) {
          const cAct = this.ensureItem(sys, 'coal', needCoal - coalInFurn - inventory.getTotalAmount('coal', true), 'уголь для печи', depth + 1, vis);
          if (cAct) return cAct;
        }
        return { kind: 'smelt', structId: furn.id, oreId, missAmt, activity: 'craft', reason: `плавка ${CATALOG[itemId]?.name}` };
      }

      if (itemId === 'crude_oil' || itemId === 'fuel' || itemId === 'polymer_resin') {
        if (!Object.values(inventory.slots).some(o => o && CATALOG[o.id]?.isLiquidBioContainer)) {
          const capAct = this.ensureItem(sys, 'liquid_capsule', 1, 'капсула для нефти/топлива', depth + 1, vis);
          if (capAct) return capAct;
        }
        const pj = this.findStruct(structures, 'pumpjack', true);
        if (!pj && research.isUnlocked('bp_struct_pumpjack')) {
          const pjAct = this.ensureStructure(sys, 'pumpjack', depth + 1, vis);
          if (pjAct) return pjAct;
        }
        if (pj) {
          const cAct = this.ensurePowerConnection(sys, pj); if (cAct) return cAct;
          if (itemId === 'crude_oil' && (pj.oilLiters || 0) >= 0.5) return { kind: 'collect_oil', structId: pj.id, activity: 'gather', reason: 'забрать нефть' };
        }
        const ref = this.findStruct(structures, 'oil_refinery', true);
        if ((itemId === 'fuel' || itemId === 'polymer_resin') && !ref && research.isUnlocked('bp_struct_oil_refinery')) {
          const rAct = this.ensureStructure(sys, 'oil_refinery', depth + 1, vis);
          if (rAct) return rAct;
        }
        if (ref) {
          const cAct = this.ensurePowerConnection(sys, ref); if (cAct) return cAct;
        }
      }

      const hasRecipe = REGISTRY.list('recipes').some(r => r.output === itemId && (!r.blueprintId || research.isUnlocked(r.blueprintId)));
      if (hasRecipe) {
        const cAct = this.ensureCraft(sys, itemId, missAmt, depth + 1, vis);
        if (cAct) return cAct;
      }

      const drop = (world.lootDrops || []).find(d => !this.isBad(d.id, nowH) && Math.hypot(d.x - player.x, d.y - player.y) <= 55 && d.entries?.some(e => e.id === itemId && e.amount > 0.01));
      if (drop) return { kind: 'pickup', dropId: drop.id, activity: 'gather', itemId, reason: `подобрать ${CATALOG[itemId]?.name || itemId}` };

      if (itemId === 'wood') {
        const st = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stick', 26, nowH);
        if (st) return { kind: 'gather', nodeId: st.id, minutes: 0, activity: 'gather', itemId, reason: 'подбор палок' };
        const tAct = this.ensureTool(sys, 'wood', depth + 1, vis); if (tAct) return tAct;
        if (!inventory.findBestToolFor('wood')) {
          const farSt = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stick', 220, nowH);
          if (farSt) return { kind: 'gather', nodeId: farSt.id, minutes: 0, activity: 'gather', itemId, reason: 'поиск палок на земле' };
          return { kind: 'explore', ...this.pickExplorePoint(player, 'ring'), activity: 'move', itemId, reason: 'поиск палок' };
        }
        const tr = this.findNearestNode(world, player.x, player.y, n => n.kind === 'tree' || n.kind === 'thick_tree' || n.kind === 'dead_tree', 120, nowH);
        if (tr) return { kind: 'gather', nodeId: tr.id, minutes: Math.min(35, Math.max(10, Math.ceil(missAmt * 4))), activity: 'gather', itemId, reason: `рубка дерева ${why}` };
      }
      if (itemId === 'stone') {
        const sn = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stone', 28, nowH);
        if (sn) return { kind: 'gather', nodeId: sn.id, minutes: 0, activity: 'gather', itemId, reason: 'подбор камней' };
        const tAct = this.ensureTool(sys, 'stone', depth + 1, vis); if (tAct) return tAct;
        if (!inventory.findBestToolFor('stone')) {
          const farSn = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stone', 220, nowH);
          if (farSn) return { kind: 'gather', nodeId: farSn.id, minutes: 0, activity: 'gather', itemId, reason: 'поиск камней на земле' };
          return { kind: 'explore', ...this.pickExplorePoint(player, 'ring'), activity: 'move', itemId, reason: 'поиск камней' };
        }
        const bd = this.findNearestNode(world, player.x, player.y, n => n.kind === 'boulder', 120, nowH);
        if (bd) return { kind: 'gather', nodeId: bd.id, minutes: Math.min(40, Math.max(10, Math.ceil(missAmt * 8))), activity: 'gather', itemId, reason: `добыча камня ${why}` };
      }
      if (itemId === 'leaves' || itemId === 'flowers' || itemId === 'blue_berry' || itemId === 'water_berry' || itemId === 'red_berry') {
        const sp = itemId === 'leaves' ? null : itemId;
        const bs = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.isPlanted && (itemId === 'leaves' ? true : (!n.harvested && n.sub === sp)), 130, nowH);
        if (bs) return { kind: 'gather', nodeId: bs.id, minutes: itemId === 'leaves' ? 12 : 5, chop: itemId === 'leaves', activity: 'gather', itemId, reason: `сбор ${CATALOG[itemId]?.name}` };
        if (itemId === 'leaves') {
          const tAct = this.ensureTool(sys, 'wood', depth + 1, vis); if (tAct) return tAct;
          if (inventory.findBestToolFor('wood')) {
            const tr = this.findNearestNode(world, player.x, player.y, n => (n.kind === 'tree' || n.kind === 'thick_tree') && !n.leafless, 120, nowH);
            if (tr) return { kind: 'gather', nodeId: tr.id, minutes: 15, activity: 'gather', itemId, reason: 'сбор листьев с дерева' };
          }
        }
      }
      if (itemId === 'clay') {
        const tAct = this.ensureTool(sys, 'clay', depth + 1, vis); if (tAct) return tAct;
        const cl = this.findNearestNode(world, player.x, player.y, n => n.kind === 'clay', 160, nowH);
        if (cl) return { kind: 'gather', nodeId: cl.id, minutes: Math.min(45, Math.max(10, Math.ceil(missAmt * 3))), activity: 'gather', itemId, reason: `добыча глины ${why}` };
      }
      if (itemId === 'coal' || itemId === 'copper_ore' || itemId === 'iron_ore' || itemId === 'lead_ore' || itemId === 'coolant' || itemId === 'magma_crystal') {
        const tAct = this.ensureTool(sys, 'ore', depth + 1, vis); if (tAct) return tAct;
        if (!inventory.findBestToolFor('ore')) return { kind: 'explore', ...this.pickExplorePoint(player, 'ring'), activity: 'move', itemId, reason: 'поиск ресурсов для кирки' };
        const vn = this.findNearestNode(world, player.x, player.y, n => n.kind === 'vein' && (n.primaryResource === itemId || (n.yields?.[itemId] || 0) > 0.2), 260, nowH);
        if (vn) return { kind: 'gather', nodeId: vn.id, minutes: Math.min(45, Math.max(10, Math.ceil(missAmt * 10))), activity: 'gather', itemId, reason: `добыча ${CATALOG[itemId]?.name}` };
        if (itemId === 'coal' || itemId === 'copper_ore' || itemId === 'iron_ore') {
          const bd = this.findNearestNode(world, player.x, player.y, n => n.kind === 'boulder' && (n.yields?.[itemId] || 0) > 0.1, 140, nowH);
          if (bd) return { kind: 'gather', nodeId: bd.id, minutes: 20, activity: 'gather', itemId, reason: `добыча валуна (${CATALOG[itemId]?.name})` };
        }
        const bias = (itemId === 'lead_ore' || itemId === 'coolant') ? 'north' : itemId === 'magma_crystal' ? 'south' : 'ring';
        return { kind: 'explore', ...this.pickExplorePoint(player, bias), activity: 'move', itemId, reason: `поиск ${CATALOG[itemId]?.name}` };
      }
      if (BOULDER_EXTRAS.has(itemId)) {
        const tAct = this.ensureTool(sys, 'stone', depth + 1, vis); if (tAct) return tAct;
        if (inventory.findBestToolFor('stone')) {
          const bd = this.findNearestNode(world, player.x, player.y, n => n.kind === 'boulder' && (n.yields?.[itemId] || 0) > 0.1, 180, nowH);
          if (bd) return { kind: 'gather', nodeId: bd.id, minutes: 20, activity: 'gather', itemId, reason: `поиск ${CATALOG[itemId]?.name} в валунах` };
        }
      }
      if (['healroot', 'cotton', 'potato', 'rice', 'corn'].includes(itemId)) {
        const wc = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.harvested && n.sub === itemId, 180, nowH);
        if (wc) return { kind: 'gather', nodeId: wc.id, minutes: 4, activity: 'gather', itemId, reason: `сбор ${CATALOG[itemId]?.name}` };
      }
      if (itemId === 'cactus_flesh') {
        const cc = this.findNearestNode(world, player.x, player.y, n => n.kind === 'cactus', 220, nowH);
        if (cc) return { kind: 'gather', nodeId: cc.id, minutes: 0, activity: 'gather', itemId, reason: 'сбор кактуса' };
      }

      // Для охоты всегда сначала делаем хотя бы Острое копьё!
      if (MONSTER_LOOT_SRC[itemId]) {
        if (!this.hasMeleeWeapon(inventory, 9) && !this.hasGoodRangedWeapon(inventory)) {
          const wAct = this.ensureCraft(sys, 'sharp_stick', 1, depth + 1, vis);
          if (wAct) return wAct;
        }
        const targetTypes = MONSTER_LOOT_SRC[itemId];
        const prey = this.findNearestEnemy(entities, player.x, player.y, (t, e) => t === 'monster' && targetTypes.includes(e.typeKey), 190, nowH);
        if (prey) return { kind: 'hunt', entityType: 'monster', entityId: prey.ent.id, activity: 'combat', itemId, reason: `охота за ${CATALOG[itemId]?.name}` };
        return { kind: 'explore', ...this.pickExplorePoint(player, 'outer'), activity: 'move', itemId, reason: `поиск монстров (${CATALOG[itemId]?.name})` };
      }
      if (itemId === 'slime') {
        if (!Object.values(inventory.slots).some(o => o && CATALOG[o.id]?.isLiquidBioContainer)) {
          const capAct = this.ensureItem(sys, 'liquid_capsule', 1, 'капсула для слизи', depth + 1, vis);
          if (capAct) return capAct;
        }
        const corp = (entities.corpses || []).find(c => !this.isBad(c.id, nowH) && Math.hypot(c.x - player.x, c.y - player.y) < 120);
        if (corp) {
          const bt = this.ensureTool(sys, 'butcher', depth + 1, vis); if (bt) return bt;
          return { kind: 'extract_corpse', corpseId: corp.id, activity: 'gather', itemId, reason: 'сбор слизи' };
        }
        if (!this.hasMeleeWeapon(inventory, 9)) {
          const wAct = this.ensureCraft(sys, 'sharp_stick', 1, depth + 1, vis);
          if (wAct) return wAct;
        }
        const mob = this.findNearestEnemy(entities, player.x, player.y, (t, e) => (t === 'monster') || (t === 'animal' && e.typeKey === 'marsh_slug'), 180, nowH);
        if (mob) return { kind: 'hunt', entityType: mob.type, entityId: mob.ent.id, activity: 'combat', itemId, reason: 'охота за слизью' };
      }
      if (itemId === 'bio_common' || itemId === 'bio_rare' || itemId === 'bio_exotic') {
        if (!Object.values(inventory.slots).some(o => o && CATALOG[o.id]?.isLiquidBioContainer)) {
          const capAct = this.ensureItem(sys, 'liquid_capsule', 1, 'капсула для биоматериала', depth + 1, vis);
          if (capAct) return capAct;
        }
        const hv = (entities.hives || []).find(h => !this.isBad(h.id, nowH) && h.bioItemId === itemId && Math.hypot(h.x - player.x, h.y - player.y) < 240);
        if (hv) return { kind: 'hunt', entityType: 'hive', entityId: hv.id, activity: 'combat', itemId, reason: `добыча ${CATALOG[itemId]?.name} из улья` };
      }
      if (ANIMAL_LOOT_SRC[itemId]) {
        if (!this.hasMeleeWeapon(inventory, 9) && !this.hasGoodRangedWeapon(inventory)) {
          const wAct = this.ensureCraft(sys, 'sharp_stick', 1, depth + 1, vis);
          if (wAct) return wAct;
        }
        const targetTypes = ANIMAL_LOOT_SRC[itemId];
        const prey = this.findNearestEnemy(entities, player.x, player.y, (t, e) => t === 'animal' && targetTypes.includes(e.typeKey) && (!DANGEROUS_ANIMALS.has(e.typeKey) || this.hasGoodRangedWeapon(inventory)), 200, nowH);
        if (prey) return { kind: 'hunt', entityType: 'animal', entityId: prey.ent.id, activity: 'combat', itemId, reason: `охота за ${CATALOG[itemId]?.name}` };
        const bias = (itemId === 'wool' || itemId === 'fur') ? 'north' : 'ring';
        return { kind: 'explore', ...this.pickExplorePoint(player, bias), activity: 'move', itemId, reason: `разведка (${CATALOG[itemId]?.name})` };
      }

      return { kind: 'explore', ...this.pickExplorePoint(player, itemId === 'lead_ore' ? 'north' : 'ring'), activity: 'move', itemId, reason: `поиск ${CATALOG[itemId]?.name || itemId}` };
    } finally {
      vis.delete(vk);
    }
  }

  decideStep(sys, opts = {}) {
    const { research, structures, inventory, time } = sys;
    const maxTier = opts.maxTier || 3, nowH = time.totalGameHours;

    // 1. Выживание и возврат вещей после смерти
    const surv = this.decideSurvival(sys);
    if (surv) return surv;

    // 2. Минимальная стартовая база Т0 (костёр, ящик, стол, копьё)
    if (!this.findStruct(structures, 'campfire', true)) return this.ensureStructure(sys, 'campfire');
    if (!this.findStruct(structures, 'chest', true)) return this.ensureStructure(sys, 'chest');
    if (!this.findStruct(structures, 'research_table', true)) return this.ensureStructure(sys, 'research_table');
    if (!this.findStruct(structures, 'hut', true) && !this.findStruct(structures, 'tent', true)) return this.ensureStructure(sys, 'hut');

    // Перед дальними походами и охотой всегда держим копьё и (после базы) простой мешок
    if (!this.hasMeleeWeapon(inventory, 9) && !this.hasGoodRangedWeapon(inventory)) {
      const wAct = this.ensureCraft(sys, 'sharp_stick', 1);
      if (wAct) return wAct;
    }
    if (!inventory.slots['backpack'] && !inventory.getTotalAmount('simple_sack', true) && this.findStruct(structures, 'research_table', true)) {
      const sackAct = this.ensureCraft(sys, 'simple_sack', 1);
      if (sackAct) return sackAct;
    }

    // 3. Ключевые станции критического пути
    for (const [bp, kind] of [
      ['bp_workbench', 'workbench'],
      ['bp_furnace', 'furnace'],
      ['bp_struct_tent', 'tent'],
      ['bp_struct_large_chest', 'large_chest'],
      ['bp_struct_solar', 'solar_panel'],
      ['bp_struct_battery', 'battery'],
      ['bp_struct_coal_gen', 'coal_generator'],
      ['bp_struct_research_capsule', 'research_capsule'],
      ['bp_computer_core', 'research_computer'],
      ['bp_server_cooling', 'server_rack'],
      ['bp_dome_base', 'dome'],
      ['bp_computer_processor', 'processor_station'],
      ['bp_crystal_power', 'crystal_generator'],
    ]) {
      if (research.isUnlocked(bp) && !this.findStruct(structures, kind, true)) return this.ensureStructure(sys, kind);
    }

    // 4. Подключить энергосеть кабелями
    const solar = this.findStruct(structures, 'solar_panel', true);
    const bat = this.findStruct(structures, 'battery', true);
    const gen = this.findStruct(structures, 'coal_generator', true);
    const pc = this.findStruct(structures, 'research_computer', true);
    const srv = this.findStruct(structures, 'server_rack', true);
    const procSt = this.findStruct(structures, 'processor_station', true);
    const crysGen = this.findStruct(structures, 'crystal_generator', true);
    if (bat) {
      for (const nodeSt of [solar, gen, pc, srv, procSt, crysGen]) {
        if (nodeSt) { const c = this.ensurePowerConnection(sys, nodeSt); if (c) return c; }
      }
    }

    // 5. Апгрейд инструментов и лука (если открыты)
    const pickAct = this.ensureTool(sys, 'stone');
    if (pickAct && research.isUnlocked('bp_workbench') && this.getTotalAvailable(inventory, structures, 'iron_ingot') >= 1.5) return pickAct;
    if (research.isUnlocked('bp_bow') && !inventory.getTotalAmount('bow', true) && !inventory.slots['belt-1']?.id?.includes('bow')) {
      const hasBow = Object.values(inventory.slots).some(o => o?.id === 'bow');
      if (!hasBow) { const bAct = this.ensureCraft(sys, 'bow', 1); if (bAct) return bAct; }
    }
    if (Object.values(inventory.slots).some(o => o?.id === 'bow') && inventory.getTotalAmount('arrow', true) < 6) {
      const aAct = this.ensureCraft(sys, 'arrow', 6 - inventory.getTotalAmount('arrow', true));
      if (aAct) return aAct;
    }

    // 6. Выбор следующего ОБЯЗАТЕЛЬНОГО исследования (с пропуском временно недоступных)
    let target = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const cand = this.getNextResearchTarget(research, maxTier, nowH);
      if (!cand) break;
      const missingUnavail = Object.keys(cand.cost || {}).find(id => inventory.getTotalAmount(id, true) <= 0.005 && this.isItemUnavailable(id, nowH));
      if (missingUnavail && !this.isTechDeferred(cand.id, nowH)) {
        this.deferTech(cand.id, nowH, 14);
        continue;
      }
      target = cand;
      break;
    }
    if (!target) return { kind: 'done', activity: 'idle', reason: 'критический путь цели полностью исследован' };

    const isPcTech = (target.tableLevel || 1) >= 3;
    const tbl = isPcTech ? pc : this.findStruct(structures, 'research_table', true);
    if (!tbl) return this.ensureStructure(sys, isPcTech ? 'research_computer' : 'research_table');

    // Свет для исследований (у костра можно исследовать и ночью!)
    if (time.getSkyLightLevel() < CONFIG.DARKNESS_THRESHOLD) {
      const fire = this.findStruct(structures, 'campfire', true);
      if (fire && Math.hypot(fire.x - tbl.x, fire.y - tbl.y) <= (CONFIG.CAMPFIRE.LIGHT_RADIUS_M || 7.5) - 1.0) {
        if (!fire.lit || (fire.fuelKg || 0) < 0.4) {
          return inventory.getTotalAmount('wood', true) >= 0.4
            ? { kind: 'fuel_fire', structId: fire.id, fuelId: 'wood', activity: 'build', reason: 'свет костра для исследований' }
            : this.ensureItem(sys, 'wood', 1.5, 'дрова для света');
        }
      } else if (sys.player.wakefulness < 72) {
        return { kind: 'sleep', structId: this.findStruct(structures, 'tent', true)?.id || null, hours: 6.0, activity: 'sleep', reason: 'сон до рассвета' };
      } else {
        return { kind: 'wait_short', hours: 0.5, activity: 'idle', reason: 'ожидание рассвета' };
      }
    }

    if (isPcTech) {
      const caps = structures.getBaseResearchCapsules(pc);
      if (!caps.length) return this.ensureStructure(sys, 'research_capsule');
      const cl = sys.powerGrid.getComputeClusterFor(pc, structures, sys.world, time);
      const minHz = target.minHz || 1;
      if (!pc.cpuCount || cl.effectiveHz < minHz) {
        const hotNode = cl.nodes.find(n => n.metrics.overheated)?.st;
        if (hotNode) {
          if (hotNode.hasCryoCooling && hotNode.coolingLevel !== 'cryo' && (hotNode.coolantKg || 0) >= 0.5) {
            return { kind: 'set_cooling', structId: hotNode.id, mode: 'cryo', activity: 'build', reason: 'вкл. крио-охлаждение' };
          }
          if (hotNode.hasCryoCooling && (hotNode.coolantKg || 0) < 0.5) {
            return inventory.getTotalAmount('coolant', true) >= 0.5
              ? { kind: 'refill_cooling_coolant', structId: hotNode.id, activity: 'build', reason: 'дозаправка хладагента' }
              : this.ensureItem(sys, 'coolant', 2.0, 'хладагент для охлаждения');
          }
          if (hotNode.hasWaterCooling && hotNode.coolingLevel !== 'water' && (hotNode.waterLiters || 0) >= 1) {
            return { kind: 'set_cooling', structId: hotNode.id, mode: 'water', activity: 'build', reason: 'вкл. водяное охлаждение' };
          }
          if (!hotNode.hasWaterCooling && research.isUnlocked('bp_server_cooling')) {
            return { kind: 'install_cooling', structId: hotNode.id, mode: 'water', activity: 'build', reason: 'установка водяного охлаждения' };
          }
          if (!hotNode.hasCryoCooling && research.isUnlocked('bp_cryo_survival')) {
            return { kind: 'install_cooling', structId: hotNode.id, mode: 'cryo', activity: 'build', reason: 'установка крио-охлаждения' };
          }
        }
        const cpuTiers = ['cpu_t5', 'cpu_t4', 'cpu_t3', 'cpu_t2', 'cpu_t1'];
        const cpuBp = { cpu_t1: 'bp_item_cpu_t1', cpu_t2: 'bp_item_cpu_t2', cpu_t3: 'bp_item_cpu_t3', cpu_t4: 'bp_item_cpu_t4', cpu_t5: 'bp_item_cpu_t5' };
        const bestCpu = cpuTiers.find(id => research.isUnlocked(cpuBp[id]) && (id === 'cpu_t1' || id === 'cpu_t2' || Boolean(procSt))) || 'cpu_t1';
        const targetNode = (srv && (!srv.cpuType || srv.cpuType === bestCpu)) ? srv : (!pc.cpuType || pc.cpuType === bestCpu ? pc : (srv || pc));
        const wantCpu = targetNode.cpuCount > 0 && targetNode.cpuType ? targetNode.cpuType : bestCpu;
        if (inventory.getTotalAmount(wantCpu, true) >= 1) return { kind: 'install_cpu', structId: targetNode.id, cpuId: wantCpu, activity: 'build', reason: `установка ${CPU_SPECS[wantCpu]?.label}` };
        return this.ensureCraft(sys, wantCpu, 1) || this.ensureItem(sys, wantCpu, 1, 'для кластера ПК');
      }
      if (gen && (gen.fuelKg || 0) < 1.0 && inventory.getTotalAmount('coal', true) >= 0.5) {
        return { kind: 'fuel_fire', structId: gen.id, fuelId: 'coal', activity: 'build', reason: 'уголь в генератор' };
      }
      const stock = research.getCapsuleStockMap(caps);
      const prog = research.getProgress(target.id), totB = research.getTotalBytes(target);
      const remR = Math.max(0, (totB - prog.doneBytes) / Math.max(1, totB));
      for (const [id, fullAmt] of Object.entries(target.cost || {})) {
        const disc = CATALOG[id]?.unit === 'шт' || CATALOG[id]?.unit === 'м';
        const need = disc ? Math.ceil(fullAmt * remR) : Number((fullAmt * remR).toFixed(2));
        if ((stock[id] || 0) + 0.005 < need) {
          const miss = need - (stock[id] || 0);
          if (inventory.getTotalAmount(id, true) >= (disc ? 1 : Math.min(0.2, miss))) {
            return { kind: 'load_capsule', structId: pc.id, bpId: target.id, activity: 'research', reason: `загрузка в капсулу (${target.name})` };
          }
          return this.ensureItem(sys, id, miss, `для ${target.name}`);
        }
      }
      return { kind: 'research', structId: pc.id, bpId: target.id, activity: 'research', reason: `ПК: ${target.name}` };
    }

    // Ручной стол Т1–Т2
    if (target.requiredNearby && !this.findStruct(structures, target.requiredNearby, true)) {
      return this.ensureStructure(sys, target.requiredNearby);
    }
    const prog = research.getProgress(target.id);
    if (!prog.paid) {
      for (const [id, req] of Object.entries(target.cost || {})) {
        const have = inventory.getTotalAmount(id, true);
        if (have + 0.001 < req) return this.ensureItem(sys, id, req - have, `для ${target.name}`);
      }
    }
    return { kind: 'research', structId: tbl.id, bpId: target.id, activity: 'research', reason: `исслед.: ${target.name}` };
  }
}