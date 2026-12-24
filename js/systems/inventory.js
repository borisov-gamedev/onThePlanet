import { REGISTRY } from '../registry.js';
import { CONFIG, CATALOG, formatApproxWeight, quantizeWeightStep } from '../config.js';

export const EQUIP_SLOT_IDS = ['head', 'respirator', 'outerwear', 'armor', 'backpack'];

export const INV_CATEGORIES = [
  { id: 'res',   label: 'Ресурсы',    color: '#38bdf8' },
  { id: 'items', label: 'Предметы',   color: '#fb923c' },
  { id: 'equip', label: 'Экипировка', color: '#facc15' },
  { id: 'food',  label: 'Еда/Мед',    color: '#4ade80' },
  { id: 'seeds', label: 'Семена',     color: '#c084fc' },
];

export const WEIGHT_BAR_COLORS = {
  res: '#38bdf8',
  items: '#fb923c',
  equip: '#facc15',
  food: '#4ade80',
  seeds: '#c084fc',
  worn: '#2dd4bf',
};

export const MOD_GROUPS = [
  { key: 'headlamp',   title: 'Налобный фонарь (F)', slotType: 'mod-headlamp',   slots: ['mod-headlamp-1'] },
  { key: 'filter',     title: 'Запасной фильтр',     slotType: 'mod-filter',     slots: ['mod-filter-1'] },
  { key: 'o2',         title: 'Баллоны O₂',          slotType: 'mod-o2',         slots: ['mod-o2-1', 'mod-o2-2'] },
  { key: 'spare_mask', title: 'Запасная маска',      slotType: 'mod-spare-mask', slots: ['mod-spare-mask-1'] },
  { key: 'coolant',    title: 'Хладагент костюма',   slotType: 'mod-coolant',    slots: ['mod-coolant-1', 'mod-coolant-2'] },
  { key: 'rad',        title: 'Рад-контейнер (-95%)',slotType: 'mod-rad',        slots: ['mod-rad-1'] },
  { key: 'med',        title: 'Подсумок медицины',   slotType: 'mod-med',        slots: ['mod-med-1'] },
  { key: 'ammo',       title: 'Подсумок патронов',   slotType: 'mod-ammo',       slots: ['mod-ammo-1'] },
  { key: 'cap',        title: 'Капсулы жиж./био',    slotType: 'mod-cap',        slots: ['mod-cap-1', 'mod-cap-2'] },
  { key: 'freeze',     title: 'Заморозка еды/био',   slotType: 'mod-freeze',     slots: ['mod-freeze-1'] },
  { key: 'repair',     title: 'Ремкомплект',         slotType: 'mod-repair',     slots: ['mod-repair-1'] },
];

export function getVisibleModGroups(slots = {}) {
  const respId = slots['respirator']?.id || null;
  const outId = slots['outerwear']?.id || null;
  const armId = slots['armor']?.id || null;
  const bpId = slots['backpack']?.id || null;
  const outDef = outId ? CATALOG[outId] : null;
  const respDef = respId ? CATALOG[respId] : null;

  const capCount = (bpId === 'travel_pack' || armId === 'exoskeleton' || armId === 'ai_exoskeleton' || bpId === 'simple_backpack')
    ? 2
    : (bpId === 'simple_sack' ? 1 : 0);

  const rules = {
    headlamp:   { on: true, count: 1, title: 'Налобный фонарь (F)' },
    filter:     { on: Boolean(respDef?.usesFilter), count: 1, title: respId === 'gas_mask' ? 'Фильтр противогаза' : 'Фильтр респиратора' },
    o2:         { on: respId === 'gas_mask' || armId === 'ai_exoskeleton', count: 2, title: 'Баллоны O₂ (×2)' },
    spare_mask: { on: respId === 'cloth_mask' || respId === 'balaclava', count: 1, title: 'Запасная маска' },
    coolant:    { on: Boolean(outDef?.usesCoolant), count: 2, title: 'Хладагент костюма' },
    rad:        { on: ['chem_suit', 'rad_suit', 'cryo_thermal_suit'].includes(outId) || armId === 'ai_exoskeleton', count: 1, title: 'Рад-контейнер (-95%)' },
    med:        { on: ['chitin_vest', 'iron_armor', 'exoskeleton', 'ai_exoskeleton'].includes(armId) || ['simple_backpack', 'travel_pack'].includes(bpId), count: 1, title: 'Подсумок медицины' },
    ammo:       { on: ['iron_armor', 'exoskeleton', 'ai_exoskeleton'].includes(armId) || bpId === 'travel_pack', count: 1, title: 'Подсумок патронов' },
    cap:        { on: capCount > 0, count: capCount, title: capCount >= 2 ? 'Капсулы жиж./био (×2)' : 'Капсула жиж./био' },
    freeze:     { on: bpId === 'travel_pack' || armId === 'exoskeleton' || armId === 'ai_exoskeleton', count: 1, title: 'Заморозка еды/био' },
    repair:     { on: bpId === 'travel_pack' || armId === 'exoskeleton' || armId === 'ai_exoskeleton', count: 1, title: 'Ремкомплект' },
  };

  const result = [];
  for (const grp of MOD_GROUPS) {
    const r = rules[grp.key] || { on: false, count: 0, title: grp.title };
    const occupied = grp.slots.filter(sid => Boolean(slots[sid]));
    if (!r.on && occupied.length === 0) continue;
    const shownSlots = r.on ? grp.slots.slice(0, r.count) : [];
    for (const sid of occupied) if (!shownSlots.includes(sid)) shownSlots.push(sid);
    result.push({ ...grp, title: r.title, slots: shownSlots, active: r.on });
  }
  return result;
}

export const CRAFT_CATEGORIES = [
  { id: 'all',   label: 'Все' },
  { id: 'res',   label: 'Рес.' },
  { id: 'tools', label: 'Инстр.' },
  { id: 'equip', label: 'Экип.' },
  { id: 'food',  label: 'Еда' },
];

export function getItemCategory(itemId) {
  const def = CATALOG[itemId];
  if (!def) return 'res';
  if (def.plantable) return 'seeds';
  if (
    def.eat || def.isDish || def.isCanned || def.perishable ||
    def.healHp || def.cureTox || def.cureAcid || def.cureRad || def.wakeGain ||
    itemId === 'healroot' || itemId === 'spoiled_food'
  ) return 'food';
  if (['head', 'respirator', 'outerwear', 'armor', 'backpack', 'sensor'].includes(def.type)) return 'equip';
  if (
    def.isTool || def.isWeapon || def.isRanged || def.isFishingRod || def.isFlashlight ||
    def.isLiquidContainer || def.isCookingWare || def.isFreezeCapsule || def.isOxygenTank ||
    def.leadShieldPct || def.placeableStructure || def.droneModule || def.implantSlot ||
    itemId === 'repair_kit'
  ) return 'items';
  return 'res';
}

export function getCraftCategory(itemId) {
  const def = CATALOG[itemId];
  if (!def) return 'res';
  if (['head', 'respirator', 'outerwear', 'armor', 'backpack', 'sensor'].includes(def.type)) return 'equip';
  if (
    def.eat || def.isDish || def.isCanned ||
    def.healHp || def.cureTox || def.cureAcid || def.cureRad || def.wakeGain
  ) return 'food';
  if (
    def.isTool || def.isWeapon || def.isRanged || def.isFishingRod || def.isFlashlight ||
    def.isLiquidContainer || def.isCookingWare || def.isFreezeCapsule || def.isOxygenTank ||
    def.leadShieldPct || def.placeableStructure || def.droneModule || def.implantSlot ||
    itemId === 'repair_kit'
  ) return 'tools';
  return 'res';
}

const DISMANTLE_KEY_MATERIALS = new Set([
  'iron_ingot', 'copper_ingot', 'lead_ingot', 'lead_plate',
  'wood', 'stone', 'clay', 'coal',
  'fiber', 'spider_silk', 'cotton',
  'leather', 'wool', 'fur',
  'chitin', 'polymer_resin', 'cable',
]);

const NON_DISMANTLABLE_OUTPUTS = new Set([
  'fiber', 'gunpowder', 'fertilizer', 'refined_reagent', 'energy_crystal',
]);

const DEFAULT_ARMOR_REPAIR = {
  chitin_helmet: { chitin: 0.25, fiber_rope: 1 },
  chitin_vest:   { chitin: 0.35, leather: 0.2 },
  iron_armor:    { iron_ingot: 0.5, leather: 0.25 },
  exoskeleton:   { iron_ingot: 1.0, polymer_resin: 0.5 },
};

function ensureArmorRepairCosts() {
  for (const [id, cost] of Object.entries(DEFAULT_ARMOR_REPAIR)) {
    if (CATALOG[id] && !CATALOG[id].repair) CATALOG[id].repair = cost;
  }
}

export function mergeStackSpoil(targetObj, addedAmt, addedSpoilPct = 0) {
  if (!targetObj || addedAmt <= 0) return;
  const oldAmt = Math.max(0, targetObj.amount || 0);
  const oldSp = targetObj.spoilPct || 0;
  const newSp = addedSpoilPct || 0;
  const total = oldAmt + addedAmt;
  if (total > 0.0001 && (oldSp > 0 || newSp > 0)) {
    targetObj.spoilPct = Number(((oldSp * oldAmt + newSp * addedAmt) / total).toFixed(2));
  }
}

/**
 * Рассчитывает множитель скорости порчи для еды/биоматериалов с учётом температуры,
 * типа хранилища и опасных биомов.
 */
export function computeSpoilageMult(itemDef, localTemp = 20, envOpts = {}) {
  if (!itemDef || (!itemDef.perishable && !itemDef.degradesTo)) return 0;

  const {
    storageTier = 'none',
    isFreezeCapsule = false,
    inSealed = false,
    toxLevel = 0,
    acidLevel = 0,
    radLevel = 0,
  } = envOpts;

  if (isFreezeCapsule || storageTier === 'all') return 0;

  // Биоматериалы (распад в Слизь)
  if (itemDef.degradesTo) {
    if (storageTier === 'cryo') return itemDef.id === 'bio_exotic' ? 0.5 : 0;
    if (storageTier === 'freeze' || storageTier === 'cold') {
      if (itemDef.id === 'bio_common') return 0;
    }
    let mult = localTemp > 25 ? 1.45 : localTemp < 8 ? 0.65 : 1.0;
    if (!inSealed && (toxLevel > 0.1 || acidLevel > 0.1 || radLevel > 0.1)) mult *= 1.4;
    return mult;
  }

  // Скоропортящаяся еда
  if (storageTier === 'freeze' || storageTier === 'cryo') return 0;
  if (storageTier === 'cold') return itemDef.fridgeMult ?? 0.2;

  // При T <= 0°C еда заморожена и не портится
  if (localTemp <= 0) return 0;

  // Температурная кривая: 0°C..20°C -> 0.2..1.0; >20°C -> ускорение
  let mult = localTemp <= 20
    ? (0.2 + 0.8 * (localTemp / 20))
    : (1.0 + Math.min(2.5, (localTemp - 20) * 0.04));

  // Ускорение в токсичном / кислотном / радиоактивном биоме вне герметичной защиты (×1.6–2.0)
  if (!inSealed) {
    const hazScore = (toxLevel || 0) + (acidLevel || 0) + (radLevel || 0) * 0.25;
    if (hazScore > 0.1) {
      const hazMult = 1.6 + Math.min(0.4, (hazScore / 15) * 0.4);
      mult *= hazMult;
    }
  }
  return Number(mult.toFixed(3));
}

/**
 * Продвигает порчу одного предмета. При 100%:
 * - еда превращается в 0.8 кг spoiled_food на 1 кг еды;
 * - биоматериал превращается в Слизь.
 */
export function advanceItemSpoilage(obj, gameHours, localTemp = 20, envOpts = {}) {
  if (!obj || gameHours <= 0) return { spoiled: false };
  const def = CATALOG[obj.id];
  if (!def || (!def.perishable && !def.degradesTo)) return { spoiled: false };

  if (def.isCanned) {
    const frozen = Boolean(
      envOpts.isFreezeCapsule ||
      envOpts.storageTier === 'freeze' ||
      envOpts.storageTier === 'cryo' ||
      (envOpts.storageTier !== 'cold' && envOpts.storageTier !== 'all' && localTemp <= 0)
    );
    if (frozen) {
      if (!obj.lidBurst) {
        obj.lidBurst = true;
        return { spoiled: false, lidBurstNow: true, origName: obj.dishName || def.name };
      }
      return { spoiled: false };
    }
    if (obj.lidBurst) {
      const spoiledKg = Number(Math.max(0.05, (def.weight || 0.65) * 0.8).toFixed(3));
      return { spoiled: true, thawedBurst: true, origName: obj.dishName || def.name, replacement: { id: 'spoiled_food', amount: spoiledKg } };
    }
  }

  const mult = computeSpoilageMult(def, localTemp, envOpts);
  if (mult <= 0) return { spoiled: false };

  const baseHours = def.spoilHours || (def.id === 'bio_exotic' ? 18 : def.id === 'bio_rare' ? 24 : def.id === 'bio_common' ? 36 : 72);
  obj.spoilPct = Math.min(100, Number(((obj.spoilPct || 0) + (100 / baseHours) * mult * gameHours).toFixed(2)));

  if (obj.spoilPct >= 100) {
    if (def.degradesTo) {
      const slimeKg = Number(Math.max(0.1, obj.amount * 0.35).toFixed(2));
      return { spoiled: true, origName: def.name, replacement: { id: def.degradesTo, amount: slimeKg } };
    }
    const baseMass = def.isDish ? (def.weight || 0.75) : obj.amount;
    const spoiledKg = Number(Math.max(0.05, baseMass * 0.8).toFixed(3));
    return { spoiled: true, origName: def.name, replacement: { id: 'spoiled_food', amount: spoiledKg } };
  }
  return { spoiled: false };
}

export class Inventory {
  constructor() {
    ensureArmorRepairCosts();
    this.slots = {};
    this.implantCarryBonusKg = 0;
    this.carryLimitMult = 1.0;
    this.creativeNoOverload = false;
    this.creativeInfinitePower = false;
    this.reset();
  }

  reset() {
    this.slots = {};
    this.carryLimitMult = 1.0;
  }

  getBeltSlotCount() { return CONFIG.BASE_BELT_SLOTS || 7; }
  getSensorSlotCount() { return CONFIG.SENSOR_SLOTS || 5; }
  getBackpackDef() { const eq = this.slots['backpack']; return (eq && CATALOG[eq.id]) || null; }

  // Каждая категория имеет свою сетку 5×5 (25 ячеек); рюкзаки увеличивают только максимальный вес
  getGridSlotCount() { return CONFIG.BASE_INVENTORY_SLOTS || 25; }
  getBackpackSlotCount() { return this.getGridSlotCount(); }
  getCategorySlotIds(cat) {
    const n = this.getGridSlotCount(), out = [];
    for (let i = 0; i < n; i++) out.push(`grid-${cat}-${i}`);
    return out;
  }
  getAllGridSlotIds() {
    const out = [];
    for (const c of INV_CATEGORIES) out.push(...this.getCategorySlotIds(c.id));
    return out;
  }
  isWornSlot(slotId) {
    return Boolean(slotId && (EQUIP_SLOT_IDS.includes(slotId) || slotId.startsWith('sensor-') || slotId.startsWith('mod-')));
  }
  migrateLegacySlots() {
    const beltMax = this.getBeltSlotCount();
    const toMove = [];
    for (const sid of Object.keys(this.slots)) {
      const obj = this.slots[sid];
      if (!obj) continue;
      if (/^grid-\d+$/.test(sid)) {
        toMove.push({ sid, obj }); delete this.slots[sid];
      } else if (sid.startsWith('grid-')) {
        const parts = sid.split('-');
        const curCat = parts[1];
        if (CATALOG[obj.id] && curCat !== getItemCategory(obj.id)) {
          toMove.push({ sid, obj }); delete this.slots[sid];
        }
      } else if (sid.startsWith('belt-')) {
        const idx = Number(sid.slice(5));
        if (idx > beltMax) { toMove.push({ sid, obj }); delete this.slots[sid]; }
      }
    }
    for (const { sid, obj } of toMove) {
      if (!obj || !CATALOG[obj.id]) continue;
      if (this.placeExistingInCategory(obj)) continue;
      let placed = false;
      for (let i = 1; i <= beltMax; i++) {
        if (!this.slots[`belt-${i}`]) { this.slots[`belt-${i}`] = obj; placed = true; break; }
      }
      if (!placed && !this.slots[sid]) this.slots[sid] = obj;
    }
  }
  placeExistingInCategory(obj) {
    const cat = getItemCategory(obj.id), slots = this.getCategorySlotIds(cat);
    if (this.isStackable(obj.id)) {
      for (const sid of slots) {
        const cur = this.slots[sid];
        if (cur?.id === obj.id) {
          mergeStackSpoil(cur, obj.amount, obj.spoilPct || 0);
          cur.amount = Number((cur.amount + obj.amount).toFixed(4));
          return true;
        }
      }
    }
    for (const sid of slots) {
      if (!this.slots[sid]) { this.slots[sid] = obj; return true; }
    }
    return false;
  }

  /**
   * Единый максимальный переносимый вес (100% нагрузки):
   * база 15 кг (или лимит рюкзака) + заряженный экзоскелет + моторный имплант,
   * с учётом множителя carryLimitMult (0.85 при Шоке возрождения).
   */
  getMaxCarryKg() {
    const bp = this.getBackpackDef();
    let maxKg = bp
      ? (bp.maxCarryKg || bp.weightSoftKg || 25)
      : (CONFIG.BASE_CARRY_KG || 15);
    const armObj = this.slots['armor'], armDef = armObj && CATALOG[armObj.id];
    if (armDef?.isExoskeleton && (armObj.chargeEu ?? 0) > 0.01) {
      maxKg += (armDef.exoCarryBonusKg ?? armDef.exoSoftKg ?? 50);
    }
    maxKg += (this.implantCarryBonusKg || 0);
    const mult = this.carryLimitMult > 0 ? this.carryLimitMult : 1.0;
    return Number(Math.max(1, maxKg * mult).toFixed(2));
  }

  getCarryLimits() {
    const maxKg = this.getMaxCarryKg();
    return { max: maxKg, soft: maxKg, hard: Number((maxKg * 1.5).toFixed(2)) };
  }

  getOverloadInfo() {
    const totalKg = this.getTotalWeight();
    const maxKg = this.getMaxCarryKg();
    if (this.creativeNoOverload) {
      return {
        totalKg, maxKg: Math.max(maxKg, 9999), loadPct: 0, overKg: 0, zone: 'normal',
        walkMult: 1.0, sprintBonusMult: 1.0, effortMult: 1.0, canSprint: true, canMove: true,
      };
    }
    const loadPct = (totalKg / Math.max(0.1, maxKg)) * 100;
    const overKg = Math.max(0, Number((totalKg - maxKg).toFixed(3)));
    const whiteMax = CONFIG.CARRY_ZONES?.WHITE_MAX_PCT ?? 125;
    const yellowMax = CONFIG.CARRY_ZONES?.YELLOW_MAX_PCT ?? 150;

    if (loadPct <= 100 + 1e-6) {
      const frac = Math.max(0, Math.min(1, loadPct / 100));
      return {
        totalKg, maxKg, loadPct, overKg: 0, zone: 'normal',
        walkMult: 1.0, sprintBonusMult: 1.0,
        effortMult: 1.0 + 0.5 * frac,
        canSprint: true, canMove: true,
      };
    }

    if (loadPct <= whiteMax + 1e-6) {
      const frac = Math.max(0, Math.min(1, (loadPct - 100) / Math.max(1, whiteMax - 100)));
      const sprintBonusMult = Math.max(0, 1 - frac);
      return {
        totalKg, maxKg, loadPct, overKg, zone: 'white',
        walkMult: 1.0, sprintBonusMult,
        effortMult: 1.5 + 0.5 * frac,
        canSprint: sprintBonusMult > 0.001, canMove: true,
      };
    }

    if (loadPct <= yellowMax + 1e-6) {
      const frac = Math.max(0, Math.min(1, (loadPct - whiteMax) / Math.max(1, yellowMax - whiteMax)));
      const walkMult = Math.max(0, 1 - frac);
      return {
        totalKg, maxKg, loadPct, overKg, zone: 'yellow',
        walkMult, sprintBonusMult: 0,
        effortMult: 2.0 + 0.5 * frac,
        canSprint: false, canMove: walkMult > 0.001,
      };
    }

    return {
      totalKg, maxKg, loadPct, overKg, zone: 'red',
      walkMult: 0, sprintBonusMult: 0,
      effortMult: 2.5,
      canSprint: false, canMove: false,
    };
  }

  getBackpackLimits() { return this.getCarryLimits(); }
  getBeltMaxWeight() { return this.getMaxCarryKg(); }

  isFreezeCapsuleActive(obj) {
    if (!obj || !CATALOG[obj.id]?.isFreezeCapsule) return false;
    return obj.active !== false && (obj.chargeEu ?? 0) > 0.01 && (obj.coolantCharge ?? 0) > 0.01;
  }

  getCapsuleContentsWeight(obj) {
    if (!obj?.capsuleSlots) return 0;
    let w = 0;
    for (const sub of Object.values(obj.capsuleSlots)) if (sub) w += this.getItemWeight(sub);
    return Number(w.toFixed(3));
  }

  getItemWeight(slotObj, slotId = null) {
    if (!slotObj) return 0;
    const def = CATALOG[slotObj.id];
    if (!def) return 0;
    let w = slotObj.amount * (def.weight !== undefined ? def.weight : 1) + (slotObj.waterLiters || 0);
    if (def.isFreezeCapsule && slotObj.capsuleSlots) {
      w += this.getCapsuleContentsWeight(slotObj);
    }
    if (this.isWornSlot(slotId)) {
      w *= (CONFIG.EQUIP_WEIGHT_MULT ?? 0.25);
    }
    return Number(w.toFixed(3));
  }

  getWeightBreakdown() {
    const out = { res: 0, items: 0, equip: 0, food: 0, seeds: 0, worn: 0, total: 0, max: this.getMaxCarryKg() };
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj) continue;
      const w = this.getItemWeight(obj, sid);
      if (this.isWornSlot(sid)) out.worn += w;
      else out[getItemCategory(obj.id)] += w;
      out.total += w;
    }
    for (const k of ['res', 'items', 'equip', 'food', 'seeds', 'worn', 'total']) out[k] = Number(out[k].toFixed(3));
    return out;
  }

  getBeltWeight() {
    let w = 0;
    for (let i = 1; i <= this.getBeltSlotCount(); i++) if (this.slots[`belt-${i}`]) w += this.getItemWeight(this.slots[`belt-${i}`], `belt-${i}`);
    return Math.round(w * 1000) / 1000;
  }

  getTotalWeight() {
    let w = 0;
    for (const [sid, obj] of Object.entries(this.slots)) if (obj) w += this.getItemWeight(obj, sid);
    return Math.round(w * 1000) / 1000;
  }

  getBackpackWeight() { return this.getTotalWeight(); }
  hasScales() { return this.hasSensor('scales'); }

  getDisplayWeightInfo(rawKg) {
    const hasScales = this.hasScales(), w = Math.max(0, Number(rawKg) || 0);
    return {
      exact: w,
      quant: hasScales ? w : quantizeWeightStep(w),
      label: hasScales ? (w < 1 ? `${Math.round(w * 1000)} г` : `${w.toFixed(3)} кг`) : formatApproxWeight(w),
      hasScales,
    };
  }

  getComfortRange() {
    let min = CONFIG.PLAYER.COMFORT_TEMP_MIN, max = CONFIG.PLAYER.COMFORT_TEMP_MAX;
    for (const sid of ['head', 'respirator', 'outerwear', 'armor']) {
      const def = this.slots[sid] && CATALOG[this.slots[sid].id];
      if (!def) continue;
      if (def.coldComfortBonus) min -= def.coldComfortBonus;
      if (def.heatComfortBonus) max += def.heatComfortBonus;
    }
    return { min, max };
  }

  getResistances() {
    const P = CONFIG.PLAYER;
    let armor = P.RESIST_ARMOR || 0, acid = P.RESIST_ACID || 0, toxicity = P.RESIST_TOXICITY || 0;
    let electric = P.RESIST_ELECTRIC || 0, radPct = P.RESIST_RAD_PCT || 0, rainMult = 1.0, dustMax = 0, hasAcidSuit = false;

    for (const sid of ['head', 'respirator', 'outerwear', 'armor']) {
      const obj = this.slots[sid], def = obj && CATALOG[obj.id];
      if (!def) continue;
      if (def.armorBonus) armor += def.armorBonus;
      if (def.acidSuit) hasAcidSuit = true;
      const filterOk = !def.usesFilter || (obj.filterCharge ?? 0) > 0;
      if (filterOk) {
        if (def.toxResistBonus) toxicity += def.toxResistBonus;
        if (def.acidResistBonus) acid += def.acidResistBonus;
        if (def.dustResistMax) dustMax = Math.max(dustMax, def.dustResistMax);
      }
      if (def.electricResistBonus) electric += def.electricResistBonus;
      if (def.radResistPct) radPct = Math.min(95, radPct + def.radResistPct);
      if (def.rainResistMult) rainMult *= def.rainResistMult;
    }
    return { armor, acid, toxicity, electric, radPct, rainMult, dustMax, hasAcidSuit };
  }

  consumeFromModSlots(itemId, amount) {
    let left = amount;
    const keys = Object.keys(this.slots).filter(k => k.startsWith('mod-'));
    let total = 0;
    for (const k of keys) if (this.slots[k]?.id === itemId) total += this.slots[k].amount;
    if (total + 0.0001 < amount) return false;
    for (const k of keys) {
      const o = this.slots[k];
      if (!o || o.id !== itemId) continue;
      if (o.amount <= left + 0.0001) { left -= o.amount; delete this.slots[k]; }
      else { o.amount = Number((o.amount - left).toFixed(4)); left = 0; }
      if (left <= 0.0001) break;
    }
    return true;
  }

  getModSlotTotal(itemId) {
    let total = 0;
    for (const [k, o] of Object.entries(this.slots)) {
      if (k.startsWith('mod-') && o?.id === itemId) total += o.amount;
    }
    return Number(total.toFixed(4));
  }

  consumeWithModSlots(itemId, amount) {
    const invHave = this.getTotalAmount(itemId, true);
    const modHave = this.getModSlotTotal(itemId);
    if (invHave + modHave + 0.0001 < amount) return false;
    const takeInv = Math.min(invHave, amount);
    if (takeInv > 0.0001) this.consumeAmount(itemId, takeInv, true);
    const rem = Number((amount - takeInv).toFixed(4));
    if (rem > 0.0001) this.consumeFromModSlots(itemId, rem);
    return true;
  }

  refillGasMask(slotId) {
    const obj = this.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def?.usesFilter) return false;
    if (!this.consumeFromModSlots('air_filter', 1) && !this.consumeAmount('air_filter', 1, true)) return false;
    obj.filterCharge = 100;
    return true;
  }

  refillSuitCoolant(slotId) {
    const obj = this.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def?.usesCoolant) return false;
    if (!this.consumeFromModSlots('coolant', 0.5) && !this.consumeAmount('coolant', 0.5, true)) return false;
    obj.coolantCharge = 100;
    return true;
  }

  isStackable(id) {
    const def = CATALOG[id];
    if (!def) return false;
    if (
      def.isTool || def.maxDurability || def.sensorType || def.usesCharge || def.isPortableElectronic ||
      def.isLiquidContainer || def.isCookingWare || def.isFreezeCapsule || def.isOxygenTank || def.isCanned || def.placeableStructure ||
      ['head', 'respirator', 'outerwear', 'armor', 'backpack', 'sensor'].includes(def.type)
    ) return false;
    return def.unit === 'кг' || Boolean(def.stackable);
  }

  getMaxAmountForWeight(itemId, desiredAmount, maxWeightKg, currentWeightKg = 0) {
    const def = CATALOG[itemId];
    if (!def || desiredAmount <= 0) return 0;
    const freeKg = Math.max(0, maxWeightKg - currentWeightKg), unitW = def.weight !== undefined ? def.weight : 1;
    if (unitW <= 0) return desiredAmount;
    const rawMax = freeKg / unitW;
    return (def.unit === 'шт' || def.unit === 'м')
      ? Math.min(Math.floor(desiredAmount), Math.floor(rawMax + 0.0001))
      : Number(Math.min(desiredAmount, rawMax).toFixed(4));
  }

  canUnequipSlot(_slotId) {
    return { ok: true };
  }

  findFlaskSlots(includePots = true) {
    const res = [];
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj || EQUIP_SLOT_IDS.includes(sid) || sid.startsWith('sensor-')) continue;
      const def = CATALOG[obj.id];
      if (!def?.isLiquidContainer || def.isSlimeContainer || (def.isCookingWare && !includePots)) continue;
      res.push({ slotId: sid, item: obj, def });
    }
    return res;
  }

  hasCookingWare() { return Object.values(this.slots).some(o => o && (CATALOG[o.id]?.canBoilOnFire || CATALOG[o.id]?.isCookingWare)); }

  findBestFishingRod() {
    let best = null;
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj || !(sid.startsWith('belt-') || sid.startsWith('grid-'))) continue;
      const def = CATALOG[obj.id];
      if (def?.isFishingRod && (!obj.maxDurability || obj.durability > 0) && (!best || def.fishMaxKg > best.def.fishMaxKg)) {
        best = { slotId: sid, item: obj, def };
      }
    }
    return best;
  }

  findBestToolFor(category) {
    let best = null;
    const sids = [];
    for (let i = 1; i <= this.getBeltSlotCount(); i++) sids.push(`belt-${i}`);
    sids.push(...this.getAllGridSlotIds());
    for (const sid of sids) {
      const obj = this.slots[sid], def = obj && CATALOG[obj.id];
      if (!def?.isTool || (obj.maxDurability && obj.durability <= 0)) continue;
      const eff = def.efficiency?.[category] || 0;
      if (eff > 0 && (!best || eff > best.eff)) best = { slotId: sid, item: obj, def, eff };
    }
    return best;
  }

  getItemDismantleYields(itemId, count = 1) {
    const qty = Number(count) || 0;
    if (!itemId || qty <= 0 || !CATALOG[itemId]) return null;

    if (itemId === 'broken_flask') {
      const flaskRec = REGISTRY.list('recipes').find(r => r.output === 'wooden_flask');
      const woodKg = flaskRec?.ingredients?.wood ?? 1.0;
      const coalKg = Number((woodKg * 0.3 * qty).toFixed(2));
      return coalKg >= 0.01 ? { coal: coalKg } : null;
    }

    if (NON_DISMANTLABLE_OUTPUTS.has(itemId)) return null;
    const rec = REGISTRY.list('recipes').find(r => r.output === itemId);
    if (!rec?.ingredients) return null;

    const batchScale = qty / Math.max(0.001, rec.amount || 1);
    const out = {};
    for (const [ingId, ingAmt] of Object.entries(rec.ingredients)) {
      if (!DISMANTLE_KEY_MATERIALS.has(ingId) || !CATALOG[ingId]) continue;
      const ingDef = CATALOG[ingId];
      const raw = ingAmt * batchScale * 0.3;
      const val = (ingDef.unit === 'шт' || ingDef.unit === 'м')
        ? Math.floor(raw + 0.0001)
        : Number(raw.toFixed(2));
      if (val >= ((ingDef.unit === 'шт' || ingDef.unit === 'м') ? 1 : 0.03)) {
        out[ingId] = Number(((out[ingId] || 0) + val).toFixed(2));
      }
    }
    return Object.keys(out).length ? out : null;
  }

  dismantleSlotItem(slotId, count = 1) {
    const src = this.slots[slotId];
    if (!src) return { ok: false, error: 'Слот пуст.' };
    if (CATALOG[src.id]?.isFreezeCapsule && Object.values(src.capsuleSlots || {}).some(Boolean)) {
      return { ok: false, error: 'Сначала освободите Замораживающую капсулу!' };
    }
    const take = Math.min(src.amount, Number(count) || 0);
    if (take <= 0) return { ok: false, error: 'Некорректное количество.' };
    const yields = this.getItemDismantleYields(src.id, take);
    if (!yields) return { ok: false, error: 'Этот предмет нельзя разобрать.' };

    const removed = this.removeFromSlot(slotId, take);
    if (!removed) return { ok: false, error: 'Не удалось изъять предмет.' };

    const overflow = [];
    for (const [id, amt] of Object.entries(yields)) {
      if (!this.addItem(id, amt)) overflow.push({ id, amount: amt });
    }
    return { ok: true, itemId: removed.id, count: removed.amount, yields, overflow };
  }

  addItem(id, amount = 1, durability = null, extraMeta = null) {
    const def = CATALOG[id];
    if (!def || amount <= 0) return false;
    if (def.requiresContainer && !extraMeta?.bypassContainer && !this.creativeNoOverload) {
      if (!this.canHoldAdditionalLiquidBio(id, amount).ok) return false;
    }

    const makeEntry = (amt) => {
      const entry = { id, amount: Number(amt.toFixed(4)) };
      const maxDur = extraMeta?.maxDurability || def.maxDurability || 0;
      if (maxDur > 0) {
        entry.durability = durability !== null ? durability : (extraMeta?.durability !== undefined ? extraMeta.durability : maxDur);
        entry.maxDurability = maxDur;
      }
      if (def.isLiquidContainer) { entry.waterLiters = extraMeta?.waterLiters || 0; entry.waterType = extraMeta?.waterType || 'none'; }
      if (def.boilUsesMax) { entry.boilUsesLeft = extraMeta?.boilUsesLeft !== undefined ? extraMeta.boilUsesLeft : def.boilUsesMax; }
      if (def.isFreezeCapsule) {
        entry.capsuleSlots = extraMeta?.capsuleSlots ? JSON.parse(JSON.stringify(extraMeta.capsuleSlots)) : {};
        entry.active = extraMeta?.active !== undefined ? Boolean(extraMeta.active) : true;
      }
      if (def.usesFilter) entry.filterCharge = extraMeta?.filterCharge !== undefined ? extraMeta.filterCharge : 100;
      if (def.usesCoolant) entry.coolantCharge = extraMeta?.coolantCharge !== undefined ? extraMeta.coolantCharge : 100;
      if (def.usesCharge) {
        const cap = def.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
        entry.chargeEu = extraMeta?.chargeEu !== undefined ? Math.min(cap, Math.max(0, extraMeta.chargeEu)) : cap;
        entry.maxChargeEu = cap;
        if (def.isFlashlight) entry.active = Boolean(extraMeta?.active);
      }
      if (extraMeta?.radLevel) entry.radLevel = extraMeta.radLevel;
      if (extraMeta?.acidWear) entry.acidWear = extraMeta.acidWear;
      if (extraMeta?.spoilPct) entry.spoilPct = extraMeta.spoilPct;
      if (extraMeta?.accMod) entry.accMod = extraMeta.accMod;
      if (extraMeta?.rofMod) entry.rofMod = extraMeta.rofMod;
      if (extraMeta?.ammoPref) entry.ammoPref = extraMeta.ammoPref;
      if (def.isDish || def.isCanned) {
        entry.dishKcal = extraMeta?.dishKcal ?? def.defaultKcal ?? (def.isCanned ? 1150 : 1200);
        entry.dishMl = extraMeta?.dishMl ?? def.defaultMl ?? (def.isCanned ? 200 : 300);
        if (extraMeta?.dishName) entry.dishName = extraMeta.dishName;
        if (extraMeta?.lidBurst) entry.lidBurst = Boolean(extraMeta.lidBurst);
      }
      if (def.isOxygenTank) {
        entry.o2Pct = extraMeta?.o2Pct !== undefined ? Math.max(0, Math.min(100, Number(extraMeta.o2Pct))) : 100;
        entry.hoseDamaged = Boolean(extraMeta?.hoseDamaged);
      }
      if (extraMeta?.filterLitersLeft !== undefined) entry.filterLitersLeft = extraMeta.filterLitersLeft;
      else if (def.barrelMod === 'filter') entry.filterLitersLeft = 25;
      return entry;
    };

    if (def.type === 'backpack' && !this.slots['backpack'] && amount === 1) { this.slots['backpack'] = makeEntry(1); return extraMeta?.autoEquip ? 'equipped' : true; }
    if (extraMeta?.autoEquip && ['head', 'respirator', 'outerwear', 'armor'].includes(def.type) && !this.slots[def.type] && amount === 1) {
      this.slots[def.type] = makeEntry(1);
      return 'equipped';
    }
    if (def.type === 'sensor' && amount === 1) {
      for (let i = 1; i <= this.getSensorSlotCount(); i++) if (!this.slots[`sensor-${i}`]) { this.slots[`sensor-${i}`] = makeEntry(1); return extraMeta?.autoEquip ? 'equipped' : true; }
    }

    const stackable = this.isStackable(id), beltSlots = this.getBeltSlotCount();
    const catSlots = this.getCategorySlotIds(getItemCategory(id));
    /* ATOMIC_NONSTACK_ADD_V1 */
    if (!stackable && amount > 1) {
      const cnt = Math.floor(amount);
      let freeSlots = 0;
      for (const sid of catSlots) if (!this.slots[sid]) freeSlots++;
      for (let i = 1; i <= beltSlots; i++) if (!this.slots[`belt-${i}`]) freeSlots++;
      if (freeSlots < cnt) return false;
      for (let k = 0; k < cnt; k++) this.addItem(id, 1, durability, extraMeta);
      return true;
    }

    let remaining = Number(amount.toFixed(4));
    if (stackable) {
      for (const sid of catSlots) {
        const cur = this.slots[sid];
        if (cur?.id === id) {
          mergeStackSpoil(cur, remaining, extraMeta?.spoilPct || 0);
          cur.amount = Number((cur.amount + remaining).toFixed(4));
          return true;
        }
      }
      for (let i = 1; i <= beltSlots && remaining > 0.0001; i++) {
        const cur = this.slots[`belt-${i}`];
        if (cur?.id === id) {
          mergeStackSpoil(cur, remaining, extraMeta?.spoilPct || 0);
          cur.amount = Number((cur.amount + remaining).toFixed(4));
          return true;
        }
      }
    }

    const preferBelt = Boolean(def.isTool || def.isWeapon || def.isFlashlight || (def.isLiquidContainer && !def.isCookingWare));
    const order = [];
    if (preferBelt) { for (let i = 1; i <= beltSlots; i++) order.push(`belt-${i}`); order.push(...catSlots); }
    else { order.push(...catSlots); for (let i = 1; i <= beltSlots; i++) order.push(`belt-${i}`); }

    for (const sid of order) {
      if (remaining <= 0.0001) break;
      if (!this.slots[sid]) {
        const placed = stackable ? remaining : 1;
        this.slots[sid] = makeEntry(placed);
        remaining = Number((remaining - placed).toFixed(4));
      }
    }
    return remaining <= 0.0001;
  }

  getLiquidBioCapacityKg() {
    let cap = 0;
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj || !(sid.startsWith('grid-') || sid.startsWith('belt-') || sid.startsWith('mod-'))) continue;
      const def = CATALOG[obj.id];
      if (def?.isLiquidBioContainer || def?.isSlimeContainer) cap += (def.containerCapacityKg || def.maxLiters || 2.0) * (obj.amount || 1);
    }
    return Number(cap.toFixed(3));
  }

  getStoredLiquidBioWeightKg() {
    let used = 0;
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
      const def = CATALOG[obj.id];
      if (def?.requiresContainer) used += obj.amount * (def.weight !== undefined ? def.weight : 1);
    }
    return Number(used.toFixed(3));
  }

  getFreeLiquidBioCapacityKg() {
    return Number(Math.max(0, this.getLiquidBioCapacityKg() - this.getStoredLiquidBioWeightKg()).toFixed(3));
  }

  canHoldAdditionalLiquidBio(itemId, amount) {
    const def = CATALOG[itemId];
    if (!def?.requiresContainer || this.creativeNoOverload) return { ok: true };
    const cap = this.getLiquidBioCapacityKg();
    const free = this.getFreeLiquidBioCapacityKg();
    const unitW = def.weight !== undefined ? def.weight : 1;
    const needKg = Number((amount * unitW).toFixed(3));
    if (cap <= 0.001) return { ok: false, free: 0, cap: 0, error: `Для переноски «${def.name}» нужна Капсула для жидкостей!` };
    if (needKg > free + 0.001) return { ok: false, free, cap, error: `Недостаточно места в капсулах для «${def.name}» (свободно ${free.toFixed(2)} / ${cap.toFixed(1)} кг)!` };
    return { ok: true, free, cap };
  }

  canRemoveLiquidBioContainer(slotId, amount = 1) {
    if (this.creativeNoOverload) return { ok: true };
    const obj = this.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def?.isLiquidBioContainer && !def?.isSlimeContainer) return { ok: true };
    const lostCap = (def.containerCapacityKg || def.maxLiters || 2.0) * Math.min(obj.amount, amount);
    const nextCap = Math.max(0, this.getLiquidBioCapacityKg() - lostCap);
    const used = this.getStoredLiquidBioWeightKg();
    if (used > nextCap + 0.001) {
      return { ok: false, error: `Сначала выложите жидкости/биоматериалы (${used.toFixed(2)} кг), иначе им негде храниться!` };
    }
    return { ok: true };
  }

  findFreeInventorySlot(itemId = null) {
    const gridList = itemId ? this.getCategorySlotIds(getItemCategory(itemId)) : this.getAllGridSlotIds();
    for (const sid of gridList) if (!this.slots[sid]) return sid;
    for (let i = 1; i <= this.getBeltSlotCount(); i++) if (!this.slots[`belt-${i}`]) return `belt-${i}`;
    return null;
  }

  getTotalAmount(id, includeBelt = true) {
    let total = 0;
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (obj?.id === id && (sid.startsWith('grid-') || (includeBelt && sid.startsWith('belt-')))) total += obj.amount;
    }
    return total;
  }

  consumeAmount(id, amount, includeBelt = true) {
    if (this.getTotalAmount(id, includeBelt) + 0.0001 < amount) return false;
    let left = amount;
    const keys = [...Object.keys(this.slots).filter(k => k.startsWith('grid-')), ...(includeBelt ? Object.keys(this.slots).filter(k => k.startsWith('belt-')) : [])];
    for (const sid of keys) {
      const obj = this.slots[sid];
      if (!obj || obj.id !== id) continue;
      if (obj.amount <= left + 0.0001) { left -= obj.amount; delete this.slots[sid]; }
      else { obj.amount = Number((obj.amount - left).toFixed(4)); left = 0; }
      if (left <= 0.0001) break;
    }
    return true;
  }

  hasIngredients(ingredients) { return Object.entries(ingredients).every(([id, req]) => this.getTotalAmount(id, true) + 0.0001 >= req); }
  consumeIngredients(ingredients) { if (!this.hasIngredients(ingredients)) return false; for (const [id, req] of Object.entries(ingredients)) this.consumeAmount(id, req, true); return true; }

  getEdibleSummary() {
    let safeKcal = 0, totalKcal = 0, safeMl = 0, totalMl = 0;
    const scanObj = (obj) => {
      if (!obj) return;
      const def = CATALOG[obj.id];
      if (!def) return;
      if (def.isFreezeCapsule && obj.capsuleSlots) {
        for (const sub of Object.values(obj.capsuleSlots)) scanObj(sub);
        return;
      }
      if (def.isDish || def.isCanned) {
        if (def.isCanned && obj.lidBurst) return;
        const k = obj.dishKcal ?? def.defaultKcal ?? (def.isCanned ? 1150 : 1200);
        const ml = obj.dishMl ?? def.defaultMl ?? (def.isCanned ? 200 : 300);
        totalKcal += k; safeKcal += k; totalMl += ml; safeMl += ml;
        return;
      }
      if (def.eat?.kcalPerKg) { const k = obj.amount * def.eat.kcalPerKg; totalKcal += k; if (!def.eat.toxPerKg) safeKcal += k; }
      if (def.eat?.mlPerKg) { const ml = obj.amount * def.eat.mlPerKg; totalMl += ml; if (!def.eat.toxPerKg) safeMl += ml; }
      if (def.isLiquidContainer && !def.isSlimeContainer && (obj.waterLiters || 0) > 0.005) { const ml = obj.waterLiters * 1000; totalMl += ml; if (obj.waterType === 'clean') safeMl += ml; }
    };
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (obj && (sid.startsWith('grid-') || sid.startsWith('belt-') || sid.startsWith('mod-freeze-'))) scanObj(obj);
    }
    return { safeKcal: Math.round(safeKcal), totalKcal: Math.round(totalKcal), safeMl: Math.round(safeMl), totalMl: Math.round(totalMl) };
  }

  autoConsumeForWait(player) {
    const P = CONFIG.PLAYER;
    let eatenKcal = 0, drunkMl = 0;

    // Собираем ссылки на все носимые слоты (сетка, пояс и содержимое Замораживающих капсул)
    const refs = [];
    for (const sid of [...Object.keys(this.slots).filter(k => k.startsWith('grid-')), ...Object.keys(this.slots).filter(k => k.startsWith('belt-')), ...Object.keys(this.slots).filter(k => k.startsWith('mod-freeze-'))]) {
      const obj = this.slots[sid];
      if (!obj) continue;
      if (CATALOG[obj.id]?.isFreezeCapsule && obj.capsuleSlots) {
        for (const ck of Object.keys(obj.capsuleSlots)) {
          if (obj.capsuleSlots[ck]) refs.push({ container: obj.capsuleSlots, key: ck });
        }
      } else {
        refs.push({ container: this.slots, key: sid });
      }
    }

    let need = P.MAX_HUNGER - player.hunger;
    if (need > 15) {
      for (const allowToxic of [false, true]) {
        for (const ref of refs) {
          if (need <= 5) break;
          const obj = ref.container[ref.key], def = obj && CATALOG[obj.id];
          if (!def?.eat?.kcalPerKg || (!allowToxic && def.eat.toxPerKg)) continue;
          if (def.isDish || def.isCanned) {
            if (def.isCanned && obj.lidBurst) continue;
            const k = obj.dishKcal ?? def.defaultKcal ?? (def.isCanned ? 1150 : 1200);
            const ml = obj.dishMl ?? def.defaultMl ?? (def.isCanned ? 200 : 300);
            player.hunger = Math.min(P.MAX_HUNGER, player.hunger + k);
            player.thirst = Math.min(P.MAX_THIRST, player.thirst + ml);
            eatenKcal += k; drunkMl += ml; need = P.MAX_HUNGER - player.hunger;
            delete ref.container[ref.key];
            continue;
          }
          const takeKg = Number(Math.min(obj.amount, need / def.eat.kcalPerKg).toFixed(4));
          if (takeKg <= 0.0005) continue;
          const gain = takeKg * def.eat.kcalPerKg;
          player.hunger = Math.min(P.MAX_HUNGER, player.hunger + gain);
          if (def.eat.mlPerKg) { const mlG = takeKg * def.eat.mlPerKg; player.thirst = Math.min(P.MAX_THIRST, player.thirst + mlG); drunkMl += mlG; }
          if (def.eat.toxPerKg) player.toxicity += takeKg * def.eat.toxPerKg;
          eatenKcal += gain; need -= gain;
          if (Math.abs(takeKg - obj.amount) < 0.0005) delete ref.container[ref.key]; else obj.amount = Number((obj.amount - takeKg).toFixed(4));
        }
      }
    }

    let needMl = P.MAX_THIRST - player.thirst;
    if (needMl > 15) {
      for (const waterMode of ['clean', 'berry', 'dirty']) {
        for (const ref of refs) {
          if (needMl <= 5) break;
          const obj = ref.container[ref.key], def = obj && CATALOG[obj.id];
          if (!def) continue;
          if (waterMode === 'berry') {
            if (!def.eat?.mlPerKg || def.eat.toxPerKg || def.isDish || def.isCanned) continue;
            const takeKg = Number(Math.min(obj.amount, needMl / def.eat.mlPerKg).toFixed(4));
            if (takeKg <= 0.0005) continue;
            const gainMl = takeKg * def.eat.mlPerKg;
            player.thirst = Math.min(P.MAX_THIRST, player.thirst + gainMl);
            drunkMl += gainMl; needMl -= gainMl;
            if (Math.abs(takeKg - obj.amount) < 0.0005) delete ref.container[ref.key]; else obj.amount = Number((obj.amount - takeKg).toFixed(4));
          } else {
            if (!def.isLiquidContainer || def.isSlimeContainer || obj.waterType !== waterMode || (obj.waterLiters || 0) <= 0.005) continue;
            const takeL = Number(Math.min(obj.waterLiters, needMl / 1000).toFixed(4));
            if (takeL <= 0.001) continue;
            obj.waterLiters = Number(Math.max(0, obj.waterLiters - takeL).toFixed(3));
            if (obj.waterLiters <= 0.005) { obj.waterLiters = 0; obj.waterType = 'none'; }
            const gainMl = takeL * 1000;
            player.thirst = Math.min(P.MAX_THIRST, player.thirst + gainMl);
            if (waterMode === 'dirty') player.toxicity += takeL * CONFIG.WATER.DIRTY_TOX_PER_L;
            drunkMl += gainMl; needMl -= gainMl;
          }
        }
      }
    }
    return { eatenKcal, drunkMl };
  }

  moveSlot(sourceId, targetId, moveAmount) {
    const src = this.slots[sourceId], tgt = this.slots[targetId];
    if (!src) return { ok: false };
    moveAmount = Number(moveAmount);
    if (moveAmount <= 0) return { ok: false };
    const movingAll = Math.abs(moveAmount - src.amount) < 0.0005, canStack = this.isStackable(src.id);
    if (movingAll) {
      if (!tgt) { this.slots[targetId] = src; delete this.slots[sourceId]; }
      else if (tgt.id === src.id && canStack) {
        mergeStackSpoil(tgt, src.amount, src.spoilPct || 0);
        tgt.amount = Number((tgt.amount + src.amount).toFixed(4));
        delete this.slots[sourceId];
      } else { this.slots[targetId] = src; this.slots[sourceId] = tgt; }
      return { ok: true };
    }
    if (!canStack) return { ok: false, error: 'Этот предмет нельзя разделить.' };
    if (!tgt) {
      src.amount = Number((src.amount - moveAmount).toFixed(4));
      const splitObj = { id: src.id, amount: Number(moveAmount.toFixed(4)) };
      if (src.spoilPct) splitObj.spoilPct = src.spoilPct;
      if (src.radLevel) splitObj.radLevel = src.radLevel;
      this.slots[targetId] = splitObj;
      return { ok: true };
    }
    if (tgt.id === src.id) {
      mergeStackSpoil(tgt, moveAmount, src.spoilPct || 0);
      src.amount = Number((src.amount - moveAmount).toFixed(4));
      tgt.amount = Number((tgt.amount + moveAmount).toFixed(4));
      return { ok: true };
    }
    return { ok: false, error: 'Нельзя разделить в занятый другим предметом слот!' };
  }

  sortInventory() {
    const sortList = (items) => {
      const merged = [];
      for (const it of items) {
        if (this.isStackable(it.id)) {
          const ex = merged.find(m => m.id === it.id && this.isStackable(m.id));
          if (ex) {
            mergeStackSpoil(ex, it.amount, it.spoilPct || 0);
            ex.amount = Number((ex.amount + it.amount).toFixed(4));
            continue;
          }
        }
        merged.push({ ...it });
      }
      merged.sort((a, b) => this.getItemWeight(b) - this.getItemWeight(a));
      return merged;
    };

    const byCat = { res: [], items: [], equip: [], food: [], seeds: [] };
    for (const sid of Object.keys(this.slots)) {
      if (!sid.startsWith('grid-')) continue;
      const obj = this.slots[sid]; delete this.slots[sid];
      if (obj) byCat[getItemCategory(obj.id)].push(obj);
    }
    for (const c of INV_CATEGORIES) {
      const sorted = sortList(byCat[c.id]);
      const targetIds = this.getCategorySlotIds(c.id);
      for (let i = 0; i < sorted.length && i < targetIds.length; i++) this.slots[targetIds[i]] = sorted[i];
    }

    const beltItems = [], beltN = this.getBeltSlotCount();
    for (let i = 1; i <= beltN; i++) {
      const sid = `belt-${i}`;
      if (this.slots[sid]) { beltItems.push(this.slots[sid]); delete this.slots[sid]; }
    }
    const sortedBelt = sortList(beltItems);
    for (let i = 0; i < sortedBelt.length && i < beltN; i++) this.slots[`belt-${i + 1}`] = sortedBelt[i];
  }

  removeFromSlot(slotId, amount) {
    const src = this.slots[slotId];
    if (!src) return null;
    amount = Math.min(src.amount, Number(amount));
    if (amount <= 0) return null;

    const extracted = { id: src.id, amount: Number(amount.toFixed(4)) };
    if (src.maxDurability) { extracted.durability = src.durability; extracted.maxDurability = src.maxDurability; }
    if (src.waterLiters !== undefined) { extracted.waterLiters = src.waterLiters; extracted.waterType = src.waterType; }
    if (src.boilUsesLeft !== undefined) extracted.boilUsesLeft = src.boilUsesLeft;
    if (src.capsuleSlots !== undefined) extracted.capsuleSlots = JSON.parse(JSON.stringify(src.capsuleSlots));
    if (src.filterCharge !== undefined) extracted.filterCharge = src.filterCharge;
    if (src.coolantCharge !== undefined) extracted.coolantCharge = src.coolantCharge;
    if (src.chargeEu !== undefined) { extracted.chargeEu = src.chargeEu; extracted.maxChargeEu = src.maxChargeEu; if (src.active !== undefined) extracted.active = src.active; }
    if (src.radLevel) extracted.radLevel = src.radLevel;
    if (src.acidWear) extracted.acidWear = src.acidWear;
    if (src.spoilPct) extracted.spoilPct = src.spoilPct;
    if (src.accMod) extracted.accMod = src.accMod;
    if (src.rofMod) extracted.rofMod = src.rofMod;
    if (src.ammoPref) extracted.ammoPref = src.ammoPref;
    if (src.dishKcal !== undefined) extracted.dishKcal = src.dishKcal;
    if (src.dishMl !== undefined) extracted.dishMl = src.dishMl;
    if (src.dishName) extracted.dishName = src.dishName;
    if (src.lidBurst) extracted.lidBurst = true;
    if (src.o2Pct !== undefined) extracted.o2Pct = src.o2Pct;
    if (src.hoseDamaged) extracted.hoseDamaged = true;
    if (src.filterLitersLeft !== undefined) extracted.filterLitersLeft = src.filterLitersLeft;

    if (Math.abs(amount - src.amount) < 0.0005) delete this.slots[slotId];
    else src.amount = Number((src.amount - amount).toFixed(4));
    return extracted;
  }

  damageSlotTool(slotId, dmg = 1) {
    const obj = this.slots[slotId];
    if (!obj || !obj.maxDurability) return false;
    obj.durability = Math.max(0, obj.durability - dmg);
    return obj.durability <= 0;
  }

  damageBeltTool(beltIdx, dmg = 1) { return this.damageSlotTool(`belt-${beltIdx + 1}`, dmg); }

  canRepair(slotObj) {
    if (!slotObj || !slotObj.maxDurability || slotObj.durability >= slotObj.maxDurability) return false;
    const cost = CATALOG[slotObj.id]?.repair;
    return cost ? this.hasIngredients(cost) : false;
  }

  repairSlotObj(slotObj) {
    if (!this.canRepair(slotObj)) return false;
    this.consumeIngredients(CATALOG[slotObj.id].repair);
    slotObj.durability = slotObj.maxDurability;
    return true;
  }

  findAllOxygenTanks() {
    const list = [];
    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj || !(sid.startsWith('grid-') || sid.startsWith('belt-') || sid.startsWith('mod-'))) continue;
      const def = CATALOG[obj.id];
      if (!def?.isOxygenTank) continue;
      if (obj.o2Pct === undefined) obj.o2Pct = 100;
      list.push({ slotId: sid, item: obj, def });
    }
    return list;
  }

  findActiveOxygenTank() {
    const avail = this.findAllOxygenTanks().filter(t => (t.item.o2Pct ?? 0) > 0.05);
    if (!avail.length) return null;
    avail.sort((a, b) => (a.item.hoseDamaged ? 1 : 0) - (b.item.hoseDamaged ? 1 : 0) || (b.item.o2Pct || 0) - (a.item.o2Pct || 0));
    return avail[0];
  }

  repairOxygenHose(slotId) {
    const obj = this.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def?.isOxygenTank || !obj.hoseDamaged) return { ok: false, error: 'Шланг не повреждён.' };
    if (this.consumeAmount('polymer_resin', 0.15, true)) { obj.hoseDamaged = false; return { ok: true, used: '0.15 кг Полимеров' }; }
    if (this.consumeAmount('fiber_rope', 1, true)) { obj.hoseDamaged = false; return { ok: true, used: '1 Верёвка' }; }
    return { ok: false, error: 'Нужно 0.15 кг Полимеров или 1 Верёвка для починки шланга!' };
  }

  canDishFromSlot(slotId) {
    const obj = this.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def?.isDish) return { ok: false, error: 'Можно консервировать только Блюдо.' };
    if (!this.hasIngredients({ iron_ingot: 0.2, salt: 0.05 })) return { ok: false, error: 'Нужно 0.2 кг Железного слитка и 0.05 кг Соли!' };
    const dishKcal = obj.dishKcal ?? def.defaultKcal ?? 1200;
    const dishMl = obj.dishMl ?? def.defaultMl ?? 300;
    const dishName = obj.dishName ? `Консервы: ${obj.dishName}` : 'Консервированное блюдо';
    this.consumeIngredients({ iron_ingot: 0.2, salt: 0.05 });
    this.slots[slotId] = { id: 'canned_food', amount: 1, dishKcal, dishMl, dishName, spoilPct: 0 };
    return { ok: true, dishName };
  }

  hasSensor(sensorType) {
    for (let i = 1; i <= this.getSensorSlotCount(); i++) {
      const obj = this.slots[`sensor-${i}`], def = obj && CATALOG[obj.id];
      if (!def) continue;
      const matches = def.sensorType === sensorType || (Array.isArray(def.sensorTypes) && def.sensorTypes.includes(sensorType));
      if (!matches) continue;
      if (def.usesCharge && (obj.chargeEu ?? 0) <= 0.01) continue;
      return true;
    }
    return false;
  }

  toggleFlashlight(slotId) {
    const obj = this.slots[slotId], def = obj && CATALOG[obj.id];
    if (!def?.isFlashlight) return { ok: false };
    if (!obj.active && (obj.chargeEu ?? 0) <= 0.01) return { ok: false, empty: true, name: def.name };
    obj.active = !obj.active;
    return { ok: true, active: obj.active, name: def.name };
  }

  toggleQuickLight() {
    if (this.slots['mod-headlamp-1'] && CATALOG[this.slots['mod-headlamp-1'].id]?.isHeadlamp) return this.toggleFlashlight('mod-headlamp-1');
    if (this.slots['head'] && CATALOG[this.slots['head'].id]?.isHeadlamp) return this.toggleFlashlight('head');
    for (let i = 1; i <= this.getBeltSlotCount(); i++) {
      const sid = `belt-${i}`;
      if (this.slots[sid] && CATALOG[this.slots[sid].id]?.isFlashlight) return this.toggleFlashlight(sid);
    }
    for (const sid of this.getAllGridSlotIds()) {
      if (this.slots[sid] && CATALOG[this.slots[sid].id]?.isFlashlight) return this.toggleFlashlight(sid);
    }
    return { ok: false, none: true };
  }

  updateElectronics(gameDt) {
    const infPwr = Boolean(this.creativeInfinitePower);
    if (infPwr) {
      for (const obj of Object.values(this.slots)) {
        if (!obj) continue;
        const def = CATALOG[obj.id];
        if (!def) continue;
        if (def.usesCharge) obj.chargeEu = def.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
        if (def.usesCoolant) obj.coolantCharge = 100;
        if (def.usesFilter) obj.filterCharge = 100;
      }
    }
    const gameHours = infPwr ? 0 : (gameDt / 3600), depletedNames = [];
    let flashlightOn = false, headlampOn = false;

    const headObj = this.slots['head'], headDef = headObj && CATALOG[headObj.id];
    if (headDef?.isHeadlamp && headObj.active) {
      if (headObj.chargeEu === undefined) headObj.chargeEu = headDef.maxChargeEu || 1600;
      if (headObj.chargeEu > 0) {
        headlampOn = true;
        if (gameHours > 0) {
          headObj.chargeEu = Math.max(0, Number((headObj.chargeEu - (headDef.drainEuPerHr || 55) * gameHours).toFixed(2)));
          if (headObj.chargeEu <= 0) { headObj.active = false; headlampOn = false; depletedNames.push(headDef.name); }
        }
      } else headObj.active = false;
    }

    for (let i = 1; i <= this.getSensorSlotCount(); i++) {
      const obj = this.slots[`sensor-${i}`], def = obj && CATALOG[obj.id];
      if (!def?.usesCharge) continue;
      if (obj.chargeEu === undefined) obj.chargeEu = def.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
      if (obj.chargeEu > 0 && gameHours > 0) {
        obj.chargeEu = Math.max(0, Number((obj.chargeEu - (def.drainEuPerHr || 20) * gameHours).toFixed(2)));
        if (obj.chargeEu <= 0) depletedNames.push(def.name);
      }
    }

    for (const eqSid of ['armor', 'outerwear']) {
      const obj = this.slots[eqSid], def = obj && CATALOG[obj.id];
      if (!def?.usesCharge) continue;
      if (obj.chargeEu === undefined) obj.chargeEu = def.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
      if (obj.chargeEu > 0 && gameHours > 0) {
        obj.chargeEu = Math.max(0, Number((obj.chargeEu - (def.drainEuPerHr || 30) * gameHours).toFixed(2)));
        if (obj.chargeEu <= 0) depletedNames.push(def.name);
      }
    }

    const notices = [];
    const respObj = this.slots['respirator'], respDef = respObj && CATALOG[respObj.id];
    if (respDef?.usesFilter && (respObj.filterCharge ?? 0) <= 0.1 && this.consumeFromModSlots('air_filter', 1)) {
      respObj.filterCharge = 100;
      notices.push(`Автозамена фильтра в «${respDef.name}» из модуля!`);
    }
    const outObj = this.slots['outerwear'], outDef = outObj && CATALOG[outObj.id];
    if (outDef?.usesCoolant && (outObj.coolantCharge ?? 100) <= 0.1 && this.consumeFromModSlots('coolant', 0.5)) {
      outObj.coolantCharge = 100;
      notices.push(`Автозаправка хладагентом «${outDef.name}» из модуля!`);
    }

    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj || !(sid.startsWith('belt-') || sid.startsWith('grid-') || sid.startsWith('mod-'))) continue;
      const def = CATALOG[obj.id];
      if (!def) continue;

      if (def.isFreezeCapsule) {
        if (obj.chargeEu === undefined) obj.chargeEu = def.maxChargeEu || 1800;
        if (obj.coolantCharge === undefined) obj.coolantCharge = 100;
        if (obj.coolantCharge <= 0.1 && this.consumeFromModSlots('coolant', 0.5)) {
          obj.coolantCharge = 100;
          notices.push(`Автозаправка хладагентом «${def.name}» из модуля!`);
        }
        const hasItems = Object.values(obj.capsuleSlots || {}).some(Boolean);
        if (hasItems && obj.active !== false && obj.chargeEu > 0 && obj.coolantCharge > 0 && gameHours > 0) {
          obj.chargeEu = Math.max(0, Number((obj.chargeEu - (def.drainEuPerHr || 22) * gameHours).toFixed(2)));
          obj.coolantCharge = Math.max(0, Number((obj.coolantCharge - (def.coolantDrainPctPerHr || 1.8) * gameHours).toFixed(2)));
          if (obj.chargeEu <= 0) depletedNames.push(`${def.name} (нет EU)`);
          else if (obj.coolantCharge <= 0) depletedNames.push(`${def.name} (нет Хладагента)`);
        }
        continue;
      }

      if (!def.isFlashlight || !obj.active) continue;
      if (obj.chargeEu === undefined) obj.chargeEu = def.maxChargeEu || CONFIG.DEVICE_CHARGE.DEFAULT_CAPACITY_EU;
      if (obj.chargeEu > 0) {
        if (def.isHeadlamp) headlampOn = true; else flashlightOn = true;
        if (gameHours > 0) {
          obj.chargeEu = Math.max(0, Number((obj.chargeEu - (def.drainEuPerHr || CONFIG.DEVICE_CHARGE.FLASHLIGHT_DRAIN_EU_HR) * gameHours).toFixed(2)));
          if (obj.chargeEu <= 0) { obj.active = false; if (def.isHeadlamp) headlampOn = false; else flashlightOn = false; depletedNames.push(def.name); }
        }
      } else obj.active = false;
    }

    const fLight = flashlightOn ? (CONFIG.LIGHT?.FLASHLIGHT_MAX_LIGHT || 0.55) : 0;
    const hLight = headlampOn ? (CONFIG.LIGHT?.HEADLAMP_MAX_LIGHT || 0.60) : 0;
    return { flashlightOn, headlampOn, flashlightLight: Math.max(fLight, hLight), depletedNames, notices };
  }

  updateSpoilage(gameDt, localTemp = 20, envOpts = {}) {
    const hrs = gameDt / 3600;
    if (hrs <= 0) return [];
    const spoiled = [];

    for (const [sid, obj] of Object.entries(this.slots)) {
      if (!obj || !(sid.startsWith('grid-') || sid.startsWith('belt-') || sid.startsWith('mod-freeze-'))) continue;
      const def = CATALOG[obj.id];
      if (!def) continue;

      if (def.isFreezeCapsule && obj.capsuleSlots) {
        const frozen = this.isFreezeCapsuleActive(obj);
        for (const [ck, sub] of Object.entries(obj.capsuleSlots)) {
          if (!sub) continue;
          const isCan = Boolean(CATALOG[sub.id]?.isCanned);
          if (frozen && !isCan) continue;
          const r = advanceItemSpoilage(sub, hrs, localTemp, { ...envOpts, isFreezeCapsule: frozen });
          if (r.lidBurstNow) spoiled.push(`крышка лопнула от мороза: ${r.origName} (в капсуле)`);
          if (r.spoiled) {
            spoiled.push(r.thawedBurst ? `${r.origName} (разморозились с лопнувшей крышкой)` : `${r.origName} (в капсуле)`);
            obj.capsuleSlots[ck] = r.replacement;
          }
        }
        continue;
      }

      const res = advanceItemSpoilage(obj, hrs, localTemp, envOpts);
      if (res.lidBurstNow) spoiled.push(`крышка лопнула от мороза: ${res.origName}`);
      if (res.spoiled) {
        spoiled.push(res.thawedBurst ? `${res.origName} (разморозились с лопнувшей крышкой)` : res.origName);
        this.slots[sid] = res.replacement;
      }
    }
    return spoiled;
  }

  extractSackContents() {
    if (!this.slots['backpack']) return null;
    const entries = [{ ...this.slots['backpack'] }];
    delete this.slots['backpack'];
    for (const sid of this.getAllGridSlotIds()) {
      if (this.slots[sid]) {
        entries.push({ ...this.slots[sid] });
        delete this.slots[sid];
      }
    }
    return entries;
  }

  /**
   * Выпадение всех вещей при смерти.
   * Инструменты, оружие и броня теряют 15% прочности (мин. 1, чтобы вещи не пропадали).
   */
  extractAllOnDeath() {
    const entries = Object.values(this.slots).filter(Boolean).map(o => {
      const copy = JSON.parse(JSON.stringify(o));
      const def = CATALOG[copy.id];
      if (!def) return copy;

      const isArmor = def.type === 'armor' || (def.armorBonus || 0) > 0;
      if (copy.maxDurability || def.maxDurability || isArmor) {
        const maxDur = copy.maxDurability || def.maxDurability || 100;
        const curDur = copy.durability !== undefined ? copy.durability : maxDur;
        copy.maxDurability = maxDur;
        if (curDur > 0) {
          const loss = Math.max(1, Math.round(maxDur * 0.15));
          copy.durability = Math.max(1, curDur - loss);
        } else {
          copy.durability = 0;
        }
      }
      return copy;
    });
    this.reset();
    return entries;
  }
}