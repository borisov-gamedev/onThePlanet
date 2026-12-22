import { REGISTRY } from '../../registry.js';
import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../structures.js';
import { planCraft } from '../craftPlanner.js';
import { CPU_SPECS } from '../research.js';

const BASE_LAYOUT = {
  campfire:          { x: 2.4,   y: -1.8 },
  hut:               { x: -2.8,  y: -2.8 },
  research_table:    { x: 2.8,   y: -2.6 },
  chest:             { x: -2.6,  y: 1.0 },
  workbench:         { x: 2.8,   y: 0.8 },
  furnace:           { x: 5.5,   y: -1.6 },
  wooden_barrel:     { x: -5.2,  y: -1.0 },
  tent:              { x: -5.6,  y: -4.2 },
  large_chest:       { x: -5.8,  y: 1.8 },
  coal_generator:    { x: 7.4,   y: 1.4 },
  solar_panel:       { x: 5.2,   y: 4.0 },
  battery:           { x: 3.0,   y: 3.6 },
  research_capsule:  { x: 0.6,   y: 3.8 },
  research_computer: { x: 2.6,   y: 6.4 },
  server_rack:       { x: 5.8,   y: 6.6 },
  dome:              { x: -11.0, y: 0.0, radius: 3.4 },
  fridge:            { x: -11.0, y: -1.1 },
  freezer:           { x: -11.0, y: 1.2 },
  metal_cistern:     { x: -7.5,  y: -2.2 },
  auto_drill:        { x: 10.4,  y: -0.6 },
  water_purifier:    { x: -7.6,  y: 3.8 },
  oil_refinery:      { x: 11.5,  y: 4.5 },
  processor_station: { x: 8.4,   y: 7.2 },
  oxygen_station:    { x: -8.2,  y: -5.4 },
  decon_station:     { x: -2.6,  y: 7.2 },
  crystal_chamber:   { x: 11.4,  y: 8.4 },
  crystal_generator: { x: 9.8,   y: 1.8 },
  ai_core:           { x: 4.2,   y: 9.8 },
  molecular_assembler:{ x: 8.0,  y: 10.8 },
};

const OPTIMAL_ORDER = [
  // Тир 1 — база, инструменты, печь
  'bp_workbench', 'bp_stone_pickaxe', 'bp_furnace', 'bp_item_stone_scraper',
  'bp_struct_tent', 'bp_struct_barrel', 'bp_struct_compost', 'bp_struct_windbreak',
  'bp_item_herb_salve', 'bp_item_sun_hat', 'bp_item_warm_hat', 'bp_item_cloth_mask',
  // Тир 2 — железо, энергия EU, компьютер + капсула
  'bp_item_iron_pot', 'bp_iron_pickaxe', 'bp_item_iron_axe', 'bp_item_knife',
  'bp_item_simple_backpack', 'bp_item_liquid_capsule', 'bp_energy_grid',
  'bp_struct_solar', 'bp_struct_coal_gen', 'bp_struct_battery',
  'bp_item_cpu_t1', 'bp_struct_research_capsule', 'bp_advanced_table', 'bp_computer_core',
  'bp_struct_large_chest', 'bp_item_scales', 'bp_item_thermometer', 'bp_item_anemometer',
  'bp_item_watch', 'bp_item_binoculars', 'bp_struct_lamp', 'bp_struct_uv_lamp',
  'bp_item_flashlight', 'bp_item_headlamp', 'bp_item_good_rod', 'bp_item_sleeping_bag',
  'bp_bow', 'bp_item_arrow', 'bp_item_gunpowder', 'bp_item_hand_cannon',
  'bp_item_warm_coat', 'bp_item_polar_parka', 'bp_item_cool_cloak',
  'bp_item_balaclava', 'bp_chitin_respirator', 'bp_item_chitin_helmet', 'bp_item_chitin_vest',
  // Тир 3 — купол, автоматизация, кластер
  'bp_dome_base', 'bp_auto_drill', 'bp_server_cooling', 'bp_item_cpu_t2',
  'bp_dome_hvac', 'bp_struct_fridge', 'bp_struct_freezer', 'bp_struct_cistern',
  'bp_struct_dome_tunnel', 'bp_struct_offshore_pump', 'bp_struct_water_purifier',
  'bp_bio_monitor', 'bp_item_travel_pack', 'bp_item_iron_armor', 'bp_item_gas_mask',
  'bp_item_air_filter', 'bp_item_chem_suit', 'bp_item_freeze_capsule', 'bp_oxygen_tank',
  'bp_item_geiger_counter', 'bp_item_tox_sensor', 'bp_item_acid_sensor',
  // Тир 4–6 (ключевая ветка)
  'bp_struct_pumpjack', 'bp_struct_oil_refinery', 'bp_oil_rover', 'bp_cryo_survival',
  'bp_cryo_pod', 'bp_struct_bio_extractor', 'bp_struct_cryo_vault', 'bp_struct_lead_chest',
  'bp_struct_decon_station', 'bp_computer_processor', 'bp_item_cpu_t3', 'bp_auto_research_1',
  'bp_auto_research_2', 'bp_struct_hydroponic', 'bp_struct_bio_container', 'bp_item_cpu_t4',
  'bp_crystal_power', 'bp_modular_drone', 'bp_rocket_logistics', 'bp_item_cpu_t5',
  'bp_item_ai_chip', 'bp_auto_research_3', 'bp_auto_research_4', 'bp_ai_core',
];

const NOVICE_ORDER = [
  // Новичок сначала изучает быт, одежду и рогатку, откладывая верстак/печь/инструменты/энергию
  'bp_item_sun_hat', 'bp_item_warm_hat', 'bp_item_cloth_mask', 'bp_item_slingshot',
  'bp_struct_windbreak', 'bp_struct_compost', 'bp_item_herb_salve', 'bp_struct_barrel',
  'bp_item_stone_scraper', 'bp_struct_tent', 'bp_workbench', 'bp_stone_pickaxe', 'bp_furnace',
  'bp_bow', 'bp_item_arrow', 'bp_item_sleeping_bag', 'bp_item_good_rod',
  'bp_item_warm_coat', 'bp_item_cool_cloak', 'bp_item_balaclava', 'bp_item_chitin_helmet',
  'bp_item_chitin_vest', 'bp_struct_large_chest', 'bp_item_scales', 'bp_item_watch',
  'bp_item_thermometer', 'bp_item_anemometer', 'bp_item_binoculars', 'bp_chitin_respirator',
  'bp_item_iron_pot', 'bp_item_knife', 'bp_iron_pickaxe', 'bp_item_iron_axe',
  'bp_item_simple_backpack', 'bp_item_liquid_capsule', 'bp_energy_grid',
  'bp_struct_lamp', 'bp_struct_solar', 'bp_struct_battery', 'bp_struct_coal_gen',
  'bp_item_flashlight', 'bp_item_cpu_t1', 'bp_struct_research_capsule',
  'bp_advanced_table', 'bp_computer_core',
];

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

const ESSENTIALS_KEEP = new Set([
  'cobblestone', 'stone_pickaxe', 'iron_pickaxe', 'iron_axe', 'knife', 'stone_scraper',
  'sharp_stick', 'slingshot', 'bow', 'hand_cannon', 'arrow', 'iron_pot', 'wooden_flask',
  'liquid_capsule', 'simple_rod', 'good_rod', 'oxygen_tank', 'simple_sack', 'simple_backpack', 'travel_pack',
]);

export class BotBrain {
  constructor(profile = 'optimal') {
    this.profile = profile;
    this.exploreStep = 0;
    this.exploreDirHint = null;
    this.lastMissingItem = null;
  }

  reset() {
    this.exploreStep = 0;
    this.exploreDirHint = null;
    this.lastMissingItem = null;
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

  findFreeBuildPos(kind, structures, world) {
    const slot = BASE_LAYOUT[kind] || { x: 0, y: 0 };
    const radius = slot.radius || (kind === 'dome' ? 3.4 : undefined);
    if (structures.canPlaceAt(kind, slot.x, slot.y, world, radius)) return { x: slot.x, y: slot.y, radius };
    for (let r = 1.6; r <= 18; r += 1.5) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const x = Number((slot.x + Math.cos(a) * r).toFixed(1));
        const y = Number((slot.y + Math.sin(a) * r).toFixed(1));
        if (structures.canPlaceAt(kind, x, y, world, radius)) return { x, y, radius };
      }
    }
    return null;
  }

  getNextResearchTarget(research, maxTier = 3) {
    const isReady = (n) => n && !research.isUnlocked(n.id) && (n.tier || 1) <= maxTier && !n.requiresAiCore && (n.prereqs || []).every(p => research.isUnlocked(p));
    const list = this.profile === 'novice' ? NOVICE_ORDER : OPTIMAL_ORDER;
    for (const id of list) {
      const n = research.getNode(id);
      if (isReady(n)) return n;
    }
    const rest = REGISTRY.list('research')
      .filter(isReady)
      .sort((a, b) => (a.tier || 1) - (b.tier || 1) || (a.bytes || 0) - (b.bytes || 0));
    return rest[0] || null;
  }

  findBestFoodSlot(inv) {
    let best = null, bestScore = -1;
    for (const [sid, o] of Object.entries(inv.slots || {})) {
      if (!o || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
      const d = CATALOG[o.id];
      if (!d?.eat?.kcalPerKg || d.eat.toxPerKg > 5 || (d.isCanned && o.lidBurst)) continue;
      const score = this.profile === 'novice'
        ? (d.eat.kcalPerKg * 0.6 + (d.eat.toxPerKg ? -500 : 200))
        : ((d.eat.toxPerKg ? 0 : 10000) + (d.isDish || d.isCanned ? 4000 : 0) + (o.spoilPct || 0) * 15 + d.eat.kcalPerKg * 0.5);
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
        if (mode === 'berry' && !d.eat?.kcalPerKg && d.eat?.mlPerKg && !d.eat?.toxPerKg) return { kind: 'eat', slotId: sid };
        if (mode !== 'berry' && d.isLiquidContainer && !d.isSlimeContainer && o.waterType === mode && (o.waterLiters || 0) > 0.08) {
          return { kind: 'flask', slotId: sid };
        }
      }
    }
    return null;
  }

  findNearestNode(world, x, y, pred, maxDist = 140) {
    if (world.findNearestNodeSpiral) return world.findNearestNodeSpiral(x, y, pred, maxDist);
    let best = null, bestD = maxDist;
    for (const ch of world.chunks.values()) {
      for (const n of (ch.nodes || [])) {
        if (!pred(n)) continue;
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < bestD) { bestD = d; best = n; }
      }
    }
    return best;
  }

  findNearestEnemy(entities, x, y, pred, maxDist = 110) {
    let best = null, bestD = maxDist;
    for (const m of (entities.monsters || [])) {
      if (!pred('monster', m)) continue;
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < bestD) { bestD = d; best = { type: 'monster', ent: m, d }; }
    }
    for (const a of (entities.animals || [])) {
      if (!pred('animal', a)) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bestD) { bestD = d; best = { type: 'animal', ent: a, d }; }
    }
    return best;
  }

  pickExplorePoint(player, bias = 'ring') {
    this.exploreStep++;
    const step = this.exploreStep;
    const dist = Math.min(480, 26 + Math.floor(step / 4) * 32);
    let ang = (step * 1.17) % (Math.PI * 2);
    const effBias = (this.profile === 'novice' && step % 2 === 0) ? 'ring' : bias;
    if (effBias === 'north') ang = -Math.PI / 2 + ((step % 5) - 2) * 0.38;
    else if (effBias === 'south') ang = Math.PI / 2 + ((step % 5) - 2) * 0.38;
    const tx = Math.round(player.x + Math.cos(ang) * 28);
    const ty = Math.round(player.y + Math.sin(ang) * 28);
    if (Math.hypot(tx, ty) > 650 && bias === 'ring') {
      return { x: Math.round(Math.cos(ang) * dist * 0.4), y: Math.round(Math.sin(ang) * dist * 0.4) };
    }
    return { x: tx, y: Math.max(-1500, Math.min(1000, ty)) };
  }

  decideSurvival(sys) {
    const { player, inventory, world, structures, entities } = sys;
    const P = CONFIG.PLAYER;

    // 1. Угроза рядом (нападающий враг)
    const chasing = this.findNearestEnemy(entities, player.x, player.y, (t, e) => {
      if (t === 'monster') return entities.isMonsterChasingPlayer(e, player, false);
      return entities.isAnimalChasingPlayer(e, player);
    }, 14);
    const isNov = this.profile === 'novice';
    if (chasing) {
      if (player.hp < (isNov ? 18 : 30)) {
        const ax = player.x - chasing.ent.x, ay = player.y - chasing.ent.y, al = Math.hypot(ax, ay) || 1;
        return { kind: 'move', x: player.x + (ax / al) * 14, y: player.y + (ay / al) * 14, activity: 'combat', reason: 'отступление (мало HP)' };
      }
      return { kind: 'hunt', entityType: chasing.type, entityId: chasing.ent.id, activity: 'combat', reason: `бой: ${chasing.ent.name}` };
    }

    // 2. Если есть недостроенная проекция и ресурсы уже на руках — сначала сдать их в неё!
    const ov = inventory.getOverloadInfo();
    if (ov.loadPct >= (isNov ? 112 : 90)) {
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

    // 3. Авто-экипировка лучшей одежды/рюкзака/датчиков
    const hasBetterEq = this.findUnEquippedUpgrade(inventory);
    if (hasBetterEq) return { kind: 'equip_gear', activity: 'idle', reason: 'надеть снаряжение' };

    // 4. Экстремальный холод -> к костру/палатке
    if (player.freezing > (isNov ? 40 : 22) || player.bodyTemp < player.getEffectiveComfortRange().min - (isNov ? 9 : 5)) {
      const fire = this.findStruct(structures, 'campfire', true) || this.findStruct(structures, 'furnace', true);
      if (fire) {
        if (!fire.lit || fire.fuelKg < 0.5) {
          if (inventory.getTotalAmount('wood', true) >= 0.5) return { kind: 'fuel_fire', structId: fire.id, fuelId: 'wood', activity: 'build', reason: 'растопить костёр (холод)' };
          return this.ensureItem(sys, 'wood', 2.0, 'дрова для костра');
        }
        if (Math.hypot(player.x - fire.x, player.y - fire.y) > 2.2) return { kind: 'move', x: fire.x, y: fire.y + 1.35, stopDist: 0.45, activity: 'move', reason: 'погреться у костра' };
        return { kind: 'wait_short', hours: 0.5, activity: 'sleep', reason: 'отогрев у костра' };
      }
    }

    // 5. Еда
    if (player.hunger < P.MAX_HUNGER * (isNov ? 0.25 : 0.36)) {
      const food = this.findBestFoodSlot(inventory);
      if (food) return { kind: 'eat', slotId: food.slotId, activity: 'sleep', reason: `поесть ${food.def.name}` };
      const rawMeat = inventory.getTotalAmount('raw_meat', true) >= 0.1 || inventory.getTotalAmount('raw_fish', true) >= 0.1;
      const fire = this.findStruct(structures, 'campfire', true);
      if (!isNov && rawMeat && fire) return { kind: 'cook_pot', structId: fire.id, activity: 'craft', reason: 'приготовить еду на костре' };
      const berry = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.harvested && n.sub === 'blue_berry', 90);
      if (berry) return { kind: 'gather', nodeId: berry.id, minutes: 5, activity: 'gather', itemId: 'blue_berry', reason: 'сбор синих ягод (голод)' };
      const prey = this.findNearestEnemy(entities, player.x, player.y, (t, e) => t === 'animal' && ['rabbit', 'deer', 'boar'].includes(e.typeKey), 90);
      if (prey) return { kind: 'hunt', entityType: 'animal', entityId: prey.ent.id, activity: 'combat', reason: 'охота за едой' };
    }

    // 6. Вода
    if (player.thirst < P.MAX_THIRST * (isNov ? 0.25 : 0.36)) {
      const dr = this.findDrinkableSlot(inventory, isNov);
      if (dr) return dr.kind === 'eat' ? { kind: 'eat', slotId: dr.slotId, activity: 'sleep', reason: 'съесть водянику' } : { kind: 'drink_flask', slotId: dr.slotId, activity: 'sleep', reason: 'попить из фляги' };
      const wb = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.harvested && n.sub === 'water_berry', 90);
      if (wb) return { kind: 'gather', nodeId: wb.id, minutes: 5, activity: 'gather', itemId: 'water_berry', reason: 'сбор водяники (жажда)' };
      const pond = world.ponds.find(p => p.waterQuality !== 'lava' && p.waterQuality !== 'salty' && Math.hypot(p.x - player.x, p.y - player.y) < 120);
      if (pond) return { kind: 'drink_pond', pondId: pond.id, activity: 'sleep', reason: 'попить из водоёма' };
    }

    // 7. Сон
    if (player.wakefulness < (isNov ? 15 : 24)) {
      const shelter = this.findStruct(structures, 'dome', true) || this.findStruct(structures, 'tent', true) || this.findStruct(structures, 'hut', true);
      return { kind: 'sleep', structId: shelter?.id || null, hours: 7.5, activity: 'sleep', reason: shelter ? `сон в ${shelter.name}` : 'сон на земле' };
    }
    return null;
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
      if (!pos) return { kind: 'explore', ...this.pickExplorePoint(sys.player), activity: 'move', reason: `поиск места для ${def.name}` };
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
    if (this.profile === 'novice' && best && best.eff >= 0.4) return null;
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
    const { inventory, structures, world, entities, player, research } = sys;
    this.lastMissingItem = itemId;

    // 1. Забрать из сундука, если уже лежит на базе и есть запас веса (<82%)
    const ch = inventory.getOverloadInfo().loadPct < 82 ? this.findChestWithItem(structures, itemId) : null;
    if (ch) return { kind: 'pull_chest', chestId: ch.id, itemId, amount: missAmt, activity: 'move', reason: `взять ${CATALOG[itemId]?.name || itemId} из сундука` };

    vis.add(vk);
    try {
      // 2. Слитки — плавить в печи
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

      // 3. Крафтовые предметы (верстак, переработчик, сборщик)
      const hasRecipe = REGISTRY.list('recipes').some(r => r.output === itemId && (!r.blueprintId || research.isUnlocked(r.blueprintId)));
      if (hasRecipe) {
        const cAct = this.ensureCraft(sys, itemId, missAmt, depth + 1, vis);
        if (cAct) return cAct;
      }

      if (itemId === 'coolant' || itemId === 'magma_crystal') {
        const tAct = this.ensureTool(sys, 'ore', depth + 1, vis); if (tAct) return tAct;
        const vn = this.findNearestNode(world, player.x, player.y, n => n.kind === 'vein' && (n.primaryResource === itemId || (n.yields?.[itemId] || 0) > 0.2), 260);
        if (vn) return { kind: 'gather', nodeId: vn.id, minutes: 25, activity: 'gather', itemId, reason: `добыча ${CATALOG[itemId]?.name}` };
        return { kind: 'explore', ...this.pickExplorePoint(player, itemId === 'coolant' ? 'north' : 'south'), activity: 'move', itemId, reason: `поиск ${CATALOG[itemId]?.name}` };
      }
      if (['healroot', 'cotton', 'potato', 'rice', 'corn'].includes(itemId)) {
        const wc = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.harvested && n.sub === itemId, 180);
        if (wc) return { kind: 'gather', nodeId: wc.id, minutes: 4, activity: 'gather', itemId, reason: `сбор ${CATALOG[itemId]?.name}` };
      }
      if (itemId === 'cactus_flesh') {
        const cc = this.findNearestNode(world, player.x, player.y, n => n.kind === 'cactus', 220);
        if (cc) return { kind: 'gather', nodeId: cc.id, minutes: 0, activity: 'gather', itemId, reason: 'сбор кактуса' };
        return { kind: 'explore', ...this.pickExplorePoint(player, 'south'), activity: 'move', itemId, reason: 'поиск кактусов' };
      }
      if (itemId === 'bio_common' || itemId === 'bio_rare' || itemId === 'bio_exotic') {
        if (!Object.values(inventory.slots).some(o => o && CATALOG[o.id]?.isLiquidBioContainer)) {
          const capAct = this.ensureItem(sys, 'liquid_capsule', 1, 'капсула для биоматериала', depth + 1, vis);
          if (capAct) return capAct;
        }
        const hv = (entities.hives || []).find(h => h.bioItemId === itemId && Math.hypot(h.x - player.x, h.y - player.y) < 220);
        if (hv) return { kind: 'hunt', entityType: 'hive', entityId: hv.id, activity: 'combat', itemId, reason: `добыча ${CATALOG[itemId]?.name} из улья` };
      }

      // 4. Добыча с земли / кустов / деревьев / жил / валунов
      const drop = (world.lootDrops || []).find(d => Math.hypot(d.x - player.x, d.y - player.y) <= 45 && d.entries?.some(e => e.id === itemId && e.amount > 0.01));
      if (drop) return { kind: 'pickup', dropId: drop.id, activity: 'gather', itemId, reason: `подобрать ${CATALOG[itemId]?.name || itemId}` };

      if (itemId === 'wood') {
        const st = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stick', 26);
        if (st) return { kind: 'gather', nodeId: st.id, minutes: 0, activity: 'gather', itemId, reason: 'подбор палок' };
        const tAct = this.ensureTool(sys, 'wood', depth + 1, vis); if (tAct) return tAct;
        if (!inventory.findBestToolFor('wood')) {
          const farSt = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stick', 220);
          if (farSt) return { kind: 'gather', nodeId: farSt.id, minutes: 0, activity: 'gather', itemId, reason: 'поиск палок на земле' };
          return { kind: 'explore', ...this.pickExplorePoint(player, 'ring'), activity: 'move', itemId, reason: 'поиск палок' };
        }
        const tr = this.findNearestNode(world, player.x, player.y, n => n.kind === 'tree' || n.kind === 'thick_tree' || n.kind === 'dead_tree', 120);
        if (tr) return { kind: 'gather', nodeId: tr.id, minutes: Math.min(35, Math.max(10, Math.ceil(missAmt * 4))), activity: 'gather', itemId, reason: `рубка дерева ${why}` };
      }
      if (itemId === 'stone') {
        const sn = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stone', 28);
        if (sn) return { kind: 'gather', nodeId: sn.id, minutes: 0, activity: 'gather', itemId, reason: 'подбор камней' };
        const tAct = this.ensureTool(sys, 'stone', depth + 1, vis); if (tAct) return tAct;
        if (!inventory.findBestToolFor('stone')) {
          const farSn = this.findNearestNode(world, player.x, player.y, n => n.kind === 'stone', 220);
          if (farSn) return { kind: 'gather', nodeId: farSn.id, minutes: 0, activity: 'gather', itemId, reason: 'поиск камней на земле' };
          return { kind: 'explore', ...this.pickExplorePoint(player, 'ring'), activity: 'move', itemId, reason: 'поиск камней' };
        }
        const bd = this.findNearestNode(world, player.x, player.y, n => n.kind === 'boulder', 120);
        if (bd) return { kind: 'gather', nodeId: bd.id, minutes: Math.min(40, Math.max(10, Math.ceil(missAmt * 8))), activity: 'gather', itemId, reason: `добыча камня ${why}` };
      }
      if (itemId === 'leaves' || itemId === 'flowers' || itemId === 'blue_berry' || itemId === 'water_berry' || itemId === 'red_berry') {
        const sp = itemId === 'leaves' ? null : itemId;
        const bs = this.findNearestNode(world, player.x, player.y, n => n.kind === 'bush' && !n.isPlanted && (itemId === 'leaves' ? true : (!n.harvested && n.sub === sp)), 130);
        if (bs) return { kind: 'gather', nodeId: bs.id, minutes: itemId === 'leaves' ? 12 : 5, chop: itemId === 'leaves', activity: 'gather', itemId, reason: `сбор ${CATALOG[itemId]?.name}` };
        if (itemId === 'leaves') {
          const tAct = this.ensureTool(sys, 'wood', depth + 1, vis); if (tAct) return tAct;
          if (inventory.findBestToolFor('wood')) {
            const tr = this.findNearestNode(world, player.x, player.y, n => (n.kind === 'tree' || n.kind === 'thick_tree') && !n.leafless, 120);
            if (tr) return { kind: 'gather', nodeId: tr.id, minutes: 15, activity: 'gather', itemId, reason: 'сбор листьев с дерева' };
          }
        }
      }
      if (itemId === 'clay') {
        const tAct = this.ensureTool(sys, 'clay', depth + 1, vis); if (tAct) return tAct;
        const cl = this.findNearestNode(world, player.x, player.y, n => n.kind === 'clay', 160);
        if (cl) return { kind: 'gather', nodeId: cl.id, minutes: Math.min(45, Math.max(10, Math.ceil(missAmt * 3))), activity: 'gather', itemId, reason: `добыча глины ${why}` };
      }
      if (itemId === 'coal' || itemId === 'copper_ore' || itemId === 'iron_ore' || itemId === 'lead_ore') {
        const tAct = this.ensureTool(sys, 'ore', depth + 1, vis); if (tAct) return tAct;
        if (!inventory.findBestToolFor('ore')) return { kind: 'explore', ...this.pickExplorePoint(player, 'ring'), activity: 'move', itemId, reason: 'поиск ресурсов для кирки' };
        const vn = this.findNearestNode(world, player.x, player.y, n => n.kind === 'vein' && (n.primaryResource === itemId || (n.yields?.[itemId] || 0) > 0.2), 200);
        if (vn) return { kind: 'gather', nodeId: vn.id, minutes: Math.min(45, Math.max(10, Math.ceil(missAmt * 10))), activity: 'gather', itemId, reason: `добыча ${CATALOG[itemId]?.name}` };
        if (itemId !== 'lead_ore') {
          const bd = this.findNearestNode(world, player.x, player.y, n => n.kind === 'boulder' && (n.yields?.[itemId] || 0) > 0.1, 140);
          if (bd) return { kind: 'gather', nodeId: bd.id, minutes: 20, activity: 'gather', itemId, reason: `добыча валуна (${CATALOG[itemId]?.name})` };
        }
      }
      if (BOULDER_EXTRAS.has(itemId)) {
        const tAct = this.ensureTool(sys, 'stone', depth + 1, vis); if (tAct) return tAct;
        if (inventory.findBestToolFor('stone')) {
          const bd = this.findNearestNode(world, player.x, player.y, n => n.kind === 'boulder' && (n.yields?.[itemId] || 0) > 0.1, 180);
          if (bd) return { kind: 'gather', nodeId: bd.id, minutes: 20, activity: 'gather', itemId, reason: `поиск ${CATALOG[itemId]?.name} в валунах` };
        }
      }

      // 5. Добыча с животных и монстров (сперва сделать хотя бы Острое копьё)
      if (MONSTER_LOOT_SRC[itemId]) {
        const hasWeapon = Object.values(inventory.slots || {}).some(o => o && CATALOG[o.id]?.isWeapon && !CATALOG[o.id]?.isRanged && (CATALOG[o.id].damage || 0) >= 10 && (!o.maxDurability || o.durability > 2));
        if (!hasWeapon) {
          const wAct = this.ensureCraft(sys, 'sharp_stick', 1, depth + 1, vis);
          if (wAct) return wAct;
        }
        const targetTypes = MONSTER_LOOT_SRC[itemId];
        const prey = this.findNearestEnemy(entities, player.x, player.y, (t, e) => t === 'monster' && targetTypes.includes(e.typeKey), 180);
        if (prey) return { kind: 'hunt', entityType: 'monster', entityId: prey.ent.id, activity: 'combat', itemId, reason: `охота за ${CATALOG[itemId]?.name}` };
        return { kind: 'explore', ...this.pickExplorePoint(player, 'ring'), activity: 'move', itemId, reason: `поиск монстров (${CATALOG[itemId]?.name})` };
      }
      if (itemId === 'slime') {
        const corp = (entities.corpses || []).find(c => Math.hypot(c.x - player.x, c.y - player.y) < 120);
        if (corp) {
          if (!Object.values(inventory.slots).some(o => o && CATALOG[o.id]?.isSlimeContainer)) {
            const capAct = this.ensureItem(sys, 'liquid_capsule', 1, 'капсула для слизи', depth + 1, vis);
            if (capAct) return capAct;
          }
          const bt = this.ensureTool(sys, 'butcher', depth + 1, vis); if (bt) return bt;
          return { kind: 'extract_corpse', corpseId: corp.id, activity: 'gather', itemId, reason: 'сбор слизи' };
        }
        const mob = this.findNearestEnemy(entities, player.x, player.y, (t, e) => (t === 'monster') || (t === 'animal' && e.typeKey === 'marsh_slug'), 180);
        if (mob) return { kind: 'hunt', entityType: mob.type, entityId: mob.ent.id, activity: 'combat', itemId, reason: 'охота за слизью' };
      }
      if (ANIMAL_LOOT_SRC[itemId]) {
        const targetTypes = ANIMAL_LOOT_SRC[itemId];
        const prey = this.findNearestEnemy(entities, player.x, player.y, (t, e) => t === 'animal' && targetTypes.includes(e.typeKey), 200);
        if (prey) return { kind: 'hunt', entityType: 'animal', entityId: prey.ent.id, activity: 'combat', itemId, reason: `охота за ${CATALOG[itemId]?.name}` };
        const bias = (itemId === 'wool' || itemId === 'fur') ? 'north' : 'ring';
        return { kind: 'explore', ...this.pickExplorePoint(player, bias), activity: 'move', itemId, reason: `разведка (${CATALOG[itemId]?.name})` };
      }

      // Если ресурс не найден в загруженных чанках — исследуем мир
      return { kind: 'explore', ...this.pickExplorePoint(player, itemId === 'lead_ore' ? 'north' : 'ring'), activity: 'move', itemId, reason: `поиск ${CATALOG[itemId]?.name || itemId}` };
    } finally {
      vis.delete(vk);
    }
  }

  decideStep(sys, opts = {}) {
    const { research, structures, inventory, time } = sys;
    const maxTier = opts.maxTier || 3;

    // 1. Выживание
    const surv = this.decideSurvival(sys);
    if (surv) return surv;

    // 2. Базовые стартовые постройки Т0 (костёр, ящик, стол исследований)
    if (!this.findStruct(structures, 'campfire', true)) return this.ensureStructure(sys, 'campfire');
    if (!this.findStruct(structures, 'chest', true)) return this.ensureStructure(sys, 'chest');
    if (!this.findStruct(structures, 'hut', true) && !this.findStruct(structures, 'tent', true)) return this.ensureStructure(sys, 'hut');
    if (!this.findStruct(structures, 'research_table', true)) return this.ensureStructure(sys, 'research_table');
    if (!inventory.slots['backpack'] && !inventory.getTotalAmount('simple_sack', true)) {
      const sackAct = this.ensureCraft(sys, 'simple_sack', 1);
      if (sackAct) return sackAct;
    }

    // 3. Строить уже открытые ключевые станции
    if (research.isUnlocked('bp_workbench') && !this.findStruct(structures, 'workbench', true)) return this.ensureStructure(sys, 'workbench');
    if (research.isUnlocked('bp_furnace') && !this.findStruct(structures, 'furnace', true)) return this.ensureStructure(sys, 'furnace');
    if (research.isUnlocked('bp_struct_tent') && !this.findStruct(structures, 'tent', true)) return this.ensureStructure(sys, 'tent');
    if (research.isUnlocked('bp_struct_barrel') && !this.findStruct(structures, 'wooden_barrel', true)) return this.ensureStructure(sys, 'wooden_barrel');
    if (research.isUnlocked('bp_struct_large_chest') && !this.findStruct(structures, 'large_chest', true)) return this.ensureStructure(sys, 'large_chest');

    // 4. Энергетика, ПК-кластер и станции Т3-Т6 при открытых чертежах
    if (research.isUnlocked('bp_struct_solar') && !this.findStruct(structures, 'solar_panel', true)) return this.ensureStructure(sys, 'solar_panel');
    if (research.isUnlocked('bp_struct_battery') && !this.findStruct(structures, 'battery', true)) return this.ensureStructure(sys, 'battery');
    if (research.isUnlocked('bp_struct_coal_gen') && !this.findStruct(structures, 'coal_generator', true)) return this.ensureStructure(sys, 'coal_generator');
    if (research.isUnlocked('bp_struct_research_capsule') && !this.findStruct(structures, 'research_capsule', true)) return this.ensureStructure(sys, 'research_capsule');
    if (research.isUnlocked('bp_computer_core') && !this.findStruct(structures, 'research_computer', true)) return this.ensureStructure(sys, 'research_computer');
    if (research.isUnlocked('bp_server_cooling') && !this.findStruct(structures, 'server_rack', true)) return this.ensureStructure(sys, 'server_rack');
    if (research.isUnlocked('bp_dome_base') && !this.findStruct(structures, 'dome', true)) return this.ensureStructure(sys, 'dome');
    if (research.isUnlocked('bp_computer_processor') && !this.findStruct(structures, 'processor_station', true)) return this.ensureStructure(sys, 'processor_station');
    if (research.isUnlocked('bp_crystal_power') && !this.findStruct(structures, 'crystal_generator', true)) return this.ensureStructure(sys, 'crystal_generator');

    // 5. Подключить ключевые энергоструктуры кабелями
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

    // 6. Апгрейд инструментов / рюкзака
    const pickAct = this.ensureTool(sys, 'stone');
    if (pickAct && research.isUnlocked('bp_workbench') && this.getTotalAvailable(inventory, structures, 'iron_ingot') >= 1.5) return pickAct;

    // 7. Выбор следующего исследования
    const target = this.getNextResearchTarget(research, maxTier);
    if (!target) return { kind: 'done', activity: 'idle', reason: 'все доступные исследования цели выполнены' };

    const isPcTech = (target.tableLevel || 1) >= 3;
    const tbl = isPcTech ? pc : this.findStruct(structures, 'research_table', true);
    if (!tbl) return this.ensureStructure(sys, isPcTech ? 'research_computer' : 'research_table');

    // Свет нужен для ручного стола и ПК
    if (time.getSkyLightLevel() < CONFIG.DARKNESS_THRESHOLD) {
      const fire = this.findStruct(structures, 'campfire', true);
      if (fire) {
        if (!fire.lit) return inventory.getTotalAmount('wood', true) >= 0.4 ? { kind: 'fuel_fire', structId: fire.id, fuelId: 'wood', activity: 'build', reason: 'свет для исследований' } : this.ensureItem(sys, 'wood', 1.5, 'дрова для света');
      }
      if (sys.player.wakefulness < 65) return { kind: 'sleep', structId: this.findStruct(structures, 'tent', true)?.id || null, hours: 6.5, activity: 'sleep', reason: 'сон до рассвета' };
    }

    if (isPcTech) {
      const caps = structures.getBaseResearchCapsules(pc);
      if (!caps.length) return this.ensureStructure(sys, 'research_capsule');
      const cl = sys.powerGrid.getComputeClusterFor(pc, structures, sys.world, time);
      const minHz = target.minHz || 1;
      if (!pc.cpuCount || cl.effectiveHz < minHz) {
        const hotNode = cl.nodes.find(n => n.metrics.overheated)?.st;
        if (hotNode) {
          if (!hotNode.hasWaterCooling && research.isUnlocked('bp_server_cooling')) {
            return { kind: 'install_cooling', structId: hotNode.id, mode: 'water', activity: 'build', reason: 'водяное охлаждение кластера' };
          }
          if (!hotNode.hasCryoCooling && research.isUnlocked('bp_cryo_survival')) {
            return { kind: 'install_cooling', structId: hotNode.id, mode: 'cryo', activity: 'build', reason: 'крио-охлаждение кластера' };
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
      if (gen && gen.fuelKg < 1.0 && inventory.getTotalAmount('coal', true) >= 0.5) {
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