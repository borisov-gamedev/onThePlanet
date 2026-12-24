import { REGISTRY } from '../registry.js';

export const WEIGHT_APPROX_STEPS = [
  { max: 0.10, label: '<0.1 кг', quant: 0.1 },
  { max: 0.45, label: '<0.5 кг', quant: 0.35 },
  { max: 0.58, label: '~0.5 кг', quant: 0.5 },
  { max: 0.92, label: '<1 кг',   quant: 0.8 },
  { max: 1.12, label: '~1 кг',   quant: 1.0 },
  { max: 1.42, label: '<1.5 кг', quant: 1.3 },
  { max: 1.62, label: '~1.5 кг', quant: 1.5 },
  { max: 1.92, label: '<2 кг',   quant: 1.8 },
  { max: 2.12, label: '~2 кг',   quant: 2.0 },
  { max: 2.42, label: '<2.5 кг', quant: 2.3 },
  { max: 2.62, label: '~2.5 кг', quant: 2.5 },
  { max: 2.92, label: '<3 кг',   quant: 2.8 },
  { max: 3.18, label: '~3 кг',   quant: 3.0 },
  { max: 3.85, label: '<4 кг',   quant: 3.5 },
  { max: 4.20, label: '~4 кг',   quant: 4.0 },
  { max: 4.85, label: '<5 кг',   quant: 4.5 },
  { max: 5.20, label: '~5 кг',   quant: 5.0 },
];

export const WEIGHT_SPLIT_STOPS_KG = [
  0.1, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 35, 40, 50,
];

export function getApproxWeightInfo(rawKg) {
  const w = Math.max(0, Number(rawKg) || 0);
  if (w <= 0.0001) return { label: '0 кг', quant: 0 };
  for (const st of WEIGHT_APPROX_STEPS) if (w < st.max) return { label: st.label, quant: st.quant };

  if (w < 15.35) {
    const n = Math.ceil(w - 0.18);
    return w < n - 0.18 ? { label: `<${n} кг`, quant: n - 0.5 } : { label: `~${n} кг`, quant: n };
  }
  if (w < 30.8) {
    const step = 2.5, upper = Math.ceil((w - 0.4) / step) * step;
    return w < upper - 0.45 ? { label: `<${upper} кг`, quant: upper - 1.25 } : { label: `~${upper} кг`, quant: upper };
  }
  const step = 5, upper = Math.ceil((w - 0.8) / step) * step;
  return w < upper - 0.9 ? { label: `<${upper} кг`, quant: upper - 2.5 } : { label: `~${upper} кг`, quant: upper };
}

export const formatApproxWeight = (rawKg) => getApproxWeightInfo(rawKg).label;
export const quantizeWeightStep = (rawKg) => getApproxWeightInfo(rawKg).quant;

REGISTRY.setConfig({
  PIXELS_PER_METER: 44,
  CHUNK_SIZE_M: 24,
  WORLD_SEED: 1337,
  FOG_CELL_M: 8,
  FOG_REVEAL_RADIUS_M: 22,
  GAME_TIME_SCALE: 12,
  REAL_TASK_CAP_SEC: 10,
  MAX_GATHER_MINUTES: 240,
  HUD_QUANT_STEPS: 15,

  BASE_BELT_SLOTS: 7,
  BASE_BELT_MAX_KG: 15,
  BASE_INVENTORY_SLOTS: 25,
  INVENTORY_GRID_COLS: 5,
  INVENTORY_GRID_ROWS: 5,
  EQUIP_WEIGHT_MULT: 0.25,
  BASE_CARRY_KG: 15,
  BASE_WEIGHT_SOFT_KG: 15,
  BASE_WEIGHT_HARD_KG: 22.5,
  CARRY_ZONES: {
    WHITE_MAX_PCT: 125,
    YELLOW_MAX_PCT: 150,
  },
  SENSOR_SLOTS: 5,

  DAYS_PER_SEASON: 10,
  SUBSEASONS_PER_SEASON: 3,
  DAYS_PER_YEAR: 120,
  DARKNESS_THRESHOLD: 0.25,

  LIGHT: {
    DARKNESS_THRESHOLD: 0.25,
    CROP_MIN_LIGHT: 0.51,
    TREE_MIN_LIGHT: 0.30,
    MUSHROOM_MAX_LIGHT: 0.10,
    MUSHROOM_DEATH_LIGHT: 0.50,
    CAMPFIRE_MAX_LIGHT: 0.45,
    LAMP_MAX_LIGHT: 0.50,
    UV_LAMP_MAX_LIGHT: 1.00,
    FLASHLIGHT_MAX_LIGHT: 0.55,
    FLASHLIGHT_RADIUS_M: 8.5,
    HEADLAMP_MAX_LIGHT: 0.60,
    HEADLAMP_RANGE_M: 13.5,
    HEADLAMP_CONE_DEG: 110,
    MOON_FULL_MAX_LIGHT: 0.18,
    MOON_NEW_MIN_LIGHT: 0.02,
    CROP_REST_START_HOUR: 19,
    CROP_REST_END_HOUR: 5,
  },

  DEVICE_CHARGE: {
    CHARGE_RATE_EU_PER_SEC: 40,
    DEFAULT_CAPACITY_EU: 1200,
    BIO_MONITOR_DRAIN_EU_HR: 18,
    FLASHLIGHT_DRAIN_EU_HR: 60,
    GEIGER_DRAIN_EU_HR: 22,
    SENSOR_ENV_DRAIN_EU_HR: 20,
    SCANNER_DRAIN_EU_HR: 25,
  },

  LOOT: { NEARBY_RANGE_M: 2.6, DESPAWN_HOURS: 24 },
  MAP: { DEFAULT_ZOOM: 5.5, MIN_ZOOM: 0.012, MAX_ZOOM: 24.0, WHEEL_STEP: 1.18 },

  CAMPFIRE: {
    MAX_FUEL_KG: 20,
    BURN_KG_PER_HOUR: 0.5,
    COAL_BURN_KG_PER_HOUR: 0.3,
    CHIPS_BURN_KG_PER_HOUR: 1.25,
    HEAT_RADIUS_M: 6.5,
    LIGHT_RADIUS_M: 7.5,
    BURN_CONTACT_RADIUS_M: 0.65,
    BURN_DPS_HP: 20,
  },

  COOKING: { PORTION_KG: 0.1, PORTION_MINUTES: 2, WATER_BOIL_MIN_PER_L: 15, POT_MAX_L: 5.0, SMELT_MINUTES_PER_INGOT: 25 },

  WATER: {
    FLASK_MAX_L: 2.0, POT_MAX_L: 5.0, CAPSULE_MAX_L: 2.0, BARREL_MAX_L: 100.0, DOME_TANK_MAX_L: 200.0,
    DIRTY_TOX_PER_L: 1.8, RAIN_FILL_L_PER_HR: [0, 3.0, 7.5, 15.0], MAX_WADE_DEPTH_M: 2.0,
    ICE_FREEZE_TEMP_C: 0, ICE_THICK_TEMP_C: -6, ICE_THIN_MAX_CM: 10, PUMP_FROST_EXTRA_EU_PER_C: 0.8,
  },

  WETNESS: {
    RAIN_PCT_PER_HR: [0, 22, 52, 105], CANOPY_STORM_MULT: 0.18, BIG_TREE_RAIN_MULT: 0.45,
    DRY_BASE_PCT_PER_HR: 16, DRY_FIRE_BONUS_PCT_PER_HR: 55, MAX_HEAT_COMFORT_BONUS: 15, THERMAL_SPEED_MULT_AT_100: 2.2,
  },

  SUFFOCATION: {
    DUST_MAX: 10, EDGE_HOURS: 3.0, CENTER_MINUTES: 20, DECAY_PCT_PER_HR: 60,
    CLOTH_MASK_MAX_DUST: 2, RESPIRATOR_MAX_DUST: 5, GAS_MASK_MAX_DUST: 30,
  },

  WALL: { PROTECT_RADIUS_M: 10.0, ROTATE_STEP_DEG: 45 },

  GATHER: {
    TICK_MINUTES: 5,
    BASE_KG_PER_HOUR: { wood: 25, stone: 10, ore: 10, clay: 50 },
    STOCK_RANGES: { tree: [40, 60], thick_tree: [200, 250], clay: [20, 50], boulder: [50, 150], vein: [50, 120] },
  },

  DOME: { MIN_RADIUS_M: 3.0, MAX_RADIUS_M: 8.0, RADIUS_STEP_M: 0.2, DEFAULT_RADIUS_M: 4.0, BASE_AREA_RADIUS_M: 3.0, MAX_ENTRANCES: 4, MAX_SOCKETS: 8, MAX_WALL_MODULES: 6, DOOR_HALF_ARC: 0.34 },

  ENERGY: {
    SOLAR_PANEL_MAX_EU: 12, ROOF_SOLAR_MAX_EU: 10,
    WIND_TURBINE_MAX_EU: 32, WIND_FULL_SPEED_MS: 16.0,
    NUCLEAR_OUTPUT_EU: 450, NUCLEAR_ORE_KG_HR: 2.0, NUCLEAR_ENRICH_RATIO: 0.25, NUCLEAR_URANIUM_KG_HR: 0.15, NUCLEAR_WATER_L_HR: 1.5,
    DECON_ROOM_EU: 25, DECON_ROOM_WATER_L: 4.0,
    COAL_GEN_OUTPUT_EU: 45, COAL_GEN_COAL_KG_HR: 1.2, COAL_GEN_WOOD_KG_HR: 2.5, COAL_GEN_CHIPS_KG_HR: 3.1, COAL_GEN_FUEL_KG_HR: 0.65, COAL_GEN_MAX_FUEL_KG: 30,
    BATTERY_CAPACITY_EU: 10000, CHARGER_SLOT_MAX_EU_S: 40,
    LAMP_CONSUME_EU: 2, LAMP_LIGHT_RADIUS_M: 10.5,
    UV_LAMP_CONSUME_EU: 10, UV_LAMP_LIGHT_RADIUS_M: 5.5,
    FRIDGE_CONSUME_EU: 6, OFFSHORE_PUMP_EU: 8, WATER_PURIFIER_EU: 15, PUMPJACK_EU: 20, OIL_REFINERY_EU: 30,
    DRILL_CONSUME_EU: 25, DRILL_HOPPER_MAX_KG: 100, DRILL_INTERVAL_MIN_MIN: 12, DRILL_INTERVAL_MAX_MIN: 28, DRILL_YIELD_MIN_KG: 0.6, DRILL_YIELD_MAX_KG: 2.2,
    DRILL_LOOT_TABLE: [
      { id: 'stone', weight: 56 }, { id: 'clay', weight: 12 }, { id: 'coal', weight: 10 },
      { id: 'copper_ore', weight: 9 }, { id: 'iron_ore', weight: 9 }, { id: 'sulfur', weight: 2 }, { id: 'saltpeter', weight: 2 },
    ],
    DOME_BASE_EU: 0, DOME_LAMP_EU: 3, DOME_VENT_EU: 2, DOME_CLIMATE_BASE_EU: 0.35, DOME_CLIMATE_DEADBAND_C: 0.2,
  },

  PLANT: {
    SPROUT_GROW_HOURS: 168, FRUIT_MIN_HOURS: 36, FRUIT_MAX_HOURS: 48,
    SPROUT_TEMP_MIN: 6, SPROUT_TEMP_MAX: 42, CROP_STOP_LOW: 0, CROP_STOP_HIGH: 58, CROP_DEATH_LOW: -10, CACTUS_MAX_TEMP: 75,
    TREE_MIN_GROW: -2, TREE_DEATH_LOW: -70, TREE_DEATH_HIGH: 95, TREE_IGNITE_TEMP: 150,
    ADULT_SURVIVE_MIN: -30, ADULT_SURVIVE_MAX: 50, STRESS_DEATH_HOURS: 8,
  },

  COMBAT: {
    MOB_MELEE_RANGE_M: 1.0,
    MELEE_HALF_ARC_RAD: (15 * Math.PI) / 180,         // кулак: 30° всего (±15°)
    SPEAR_HALF_ARC_RAD: (7.5 * Math.PI) / 180,        // копьё: 15° всего (±7.5°)
    DEFAULT_MELEE_HALF_ARC_RAD: (22.5 * Math.PI) / 180,
    STONE_THROW_SPREAD_BASE: 0.42,
    STONE_THROW_SPREAD_PER_M: 0.22,
    HIT_SLOW_MIN_PCT: 0.15,
    HIT_SLOW_MAX_PCT: 0.75,
    HIT_SLOW_PCT_MULT: 1.4,
    HIT_SLOW_MIN_SEC: 0.35,
    HIT_SLOW_MAX_SEC: 2.2,
    HIT_SLOW_SEC_MULT: 3.5,
  },

  MOVEMENT: {
    ACCEL_TIME_SEC: 0.15,
    DECEL_TIME_SEC: 0.05,
    CAMERA_LAG_RATE: 6.2,
  },

  OXYGEN: {
    TANK_HOURS_BASE: 6.0,
    SPRINT_MULT: 2.4,
    REGEN_BONUS_MULT: 0.8,
    LEAK_PCT_PER_HR: 55.0,
    HOSE_BREAK_CHANCE: 0.14,
    HOSE_BREAK_HEAVY_CHANCE: 0.24,
  },

  PLAYER: {
    BASE_SPEED_KMH: 6.0, SPRINT_SPEED_KMH: 12.0, OVERLOAD_MIN_KMH: 0.0,
    MAX_HP: 100, PASSIVE_REGEN_PER_SEC: 0.1, MAX_HUNGER: 2500, MAX_THIRST: 1500, MAX_WAKE: 100,
    HUNGER_PER_GAME_HOUR: 2500 / 25, THIRST_PER_GAME_HOUR: 1500 / 12, WAKE_PER_GAME_HOUR: 100 / 24,
    THIRST_RATES_HR: { sleep: 1500 / 15, idle: 1500 / 12, walk: 1500 / 9, sprint: 1500 / 6, overloadWalk: 1500 / 8, overheatExtra: 1500 / 4 },
    HUNGER_RATES_HR: { sleep: 2500 / 36, idle: 2500 / 25, walk: 2500 / 20, sprint: 2500 / 12, overloadWalk: 2500 / 16, freezingExtra: 2500 / 10, healingExtra: 2500 / 20 },
    WAKE_RATES_HR: { idle: 100 / 24, walk: 100 / 18, sprint: 100 / 6, overloadWalk: 100 / 12, tempStressExtra: 100 / 12, healingExtra: 100 / 16, sleepGain: 100 / 8 },
    COMFORT_TEMP_MIN: 14, COMFORT_TEMP_MAX: 32,
    RESIST_ARMOR: 0, RESIST_ACID: 2, RESIST_TOXICITY: 1, RESIST_ELECTRIC: 0, RESIST_RAD_PCT: 0,
    TOXIC_DECAY_PER_SEC: 0.015, RAD_DECAY_PER_SEC: 0.02,
    FIST_DAMAGE: 5, FIST_RANGE_M: 1.0, GATHER_RANGE_M: 2.4,
    STONE_THROW_DAMAGE: 16, STONE_THROW_COST_KG: 0.1, STONE_THROW_MAX_M: 15,
    SLINGSHOT_DAMAGE: 20, SLINGSHOT_COST_KG: 0.05, SLINGSHOT_MAX_M: 22,
  },
});

export const CONFIG = REGISTRY.config;