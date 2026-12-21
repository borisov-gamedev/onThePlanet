import { REGISTRY } from '../registry.js';

REGISTRY.defineCategory('crops', 'map', 'id');
REGISTRY.defineCategory('mushrooms', 'map', 'id');
REGISTRY.defineCategory('exoticPlants', 'map', 'id');
REGISTRY.defineCategory('crystals', 'map', 'id');
REGISTRY.defineCategory('animals', 'map', 'id');

REGISTRY.registerMany('bushSpecies', {
  blue_berry:  { id: 'blue_berry',  name: 'Куст синих ягод',   iconKey: 'blue_berry',  sproutItemId: 'sprout_blue_berry',  sproutDropRange: [2, 4], growHours: 168, fruitHours: 40, tempMin: 6, tempMax: 42, stopLow: 0, stopHigh: 58, deathLow: -10, surviveMin: -10, surviveMax: 58, minLight: 0.51, restsAtNight: true, weight: 30, harvestYieldRanges: { blue_berry: [0.10, 0.20] } },
  water_berry: { id: 'water_berry', name: 'Куст водяники',     iconKey: 'water_berry', sproutItemId: 'sprout_water_berry', sproutDropRange: [2, 4], growHours: 160, fruitHours: 36, tempMin: 6, tempMax: 42, stopLow: 0, stopHigh: 58, deathLow: -10, surviveMin: -10, surviveMax: 58, minLight: 0.51, restsAtNight: true, weight: 28, harvestYieldRanges: { water_berry: [0.10, 0.20] } },
  red_berry:   { id: 'red_berry',   name: 'Куст красных ягод', iconKey: 'red_berry',   sproutItemId: 'sprout_red_berry',   sproutDropRange: [2, 4], growHours: 176, fruitHours: 46, tempMin: 6, tempMax: 42, stopLow: 0, stopHigh: 58, deathLow: -10, surviveMin: -10, surviveMax: 58, minLight: 0.51, restsAtNight: true, weight: 24, harvestYieldRanges: { red_berry: [0.10, 0.20] } },
  flowers:     { id: 'flowers',     name: 'Цветущий куст',     iconKey: 'flowers',     sproutItemId: 'sprout_flowers',     sproutDropRange: [2, 4], growHours: 144, fruitHours: 36, tempMin: 6, tempMax: 42, stopLow: 0, stopHigh: 58, deathLow: -10, surviveMin: -10, surviveMax: 58, minLight: 0.51, restsAtNight: true, weight: 18, harvestYieldRanges: { flowers: [0.08, 0.18], leaves: [0.10, 0.22] } },
});

REGISTRY.registerMany('crops', {
  rice:     { id: 'rice',     name: 'Рис',             iconKey: 'rice',     sproutItemId: 'sprout_rice',     sproutDropRange: [2, 4], wildBiomes: ['swamp', 'jungle', 'meadow'],            wildWeight: 20, output: 'rice',         yieldKg: [0.35, 0.55], growHours: 72,  optTemp: [6, 42],  stopTemp: [0, 58], deathLow: -10, minLight: 0.51, restsAtNight: true },
  potato:   { id: 'potato',   name: 'Картофель',       iconKey: 'potato',   sproutItemId: 'sprout_potato',   sproutDropRange: [2, 4], wildBiomes: ['meadow', 'forest', 'tundra'],           wildWeight: 28, output: 'potato',       yieldKg: [0.65, 0.95], growHours: 132, optTemp: [6, 42],  stopTemp: [0, 58], deathLow: -10, minLight: 0.51, restsAtNight: true },
  corn:     { id: 'corn',     name: 'Кукуруза',        iconKey: 'corn',     sproutItemId: 'sprout_corn',     sproutDropRange: [2, 4], wildBiomes: ['meadow', 'jungle'],                     wildWeight: 16, output: 'corn',         yieldKg: [1.35, 1.90], growHours: 240, optTemp: [6, 42],  stopTemp: [0, 58], deathLow: -10, minLight: 0.51, restsAtNight: true },
  cotton:   { id: 'cotton',   name: 'Хлопок',          iconKey: 'cotton',   sproutItemId: 'sprout_cotton',   sproutDropRange: [2, 4], wildBiomes: ['meadow', 'forest', 'jungle'],           wildWeight: 20, output: 'cotton',       yieldKg: [0.45, 0.70], growHours: 120, optTemp: [6, 42],  stopTemp: [0, 58], deathLow: -10, minLight: 0.51, restsAtNight: true },
  healroot: { id: 'healroot', name: 'Целебный корень', iconKey: 'healroot', sproutItemId: 'sprout_healroot', sproutDropRange: [2, 4], wildBiomes: ['forest', 'swamp', 'jungle', 'meadow'],  wildWeight: 16, output: 'healroot',     yieldKg: [0.25, 0.45], growHours: 144, optTemp: [6, 42],  stopTemp: [0, 58], deathLow: -10, minLight: 0.51, restsAtNight: true },
  cactus:   { id: 'cactus',   name: 'Кактус',          iconKey: 'cactus',   sproutItemId: 'sprout_cactus',   sproutDropRange: [2, 4], wildBiomes: ['desert', 'scorched_wasteland'],         wildWeight: 35, output: 'cactus_flesh', yieldKg: [0.55, 0.85], growHours: 168, optTemp: [10, 62], stopTemp: [2, 75], deathLow: -6,  minLight: 0.51, restsAtNight: true },
});

REGISTRY.registerMany('mushrooms', {
  cave_mushroom:  { id: 'cave_mushroom',  name: 'Пещерный гриб',  iconKey: 'mushroom', output: 'mushroom', yieldKg: [0.4, 0.7], growHours: 96,  optTemp: [4, 30], minHumidity: 0.6, maxLight: 0.10, deathLight: 0.50, nutrient: 'slime', deathYield: 'slime', restsAtNight: false },
  toxic_mushroom: { id: 'toxic_mushroom', name: 'Токсичный гриб', iconKey: 'mushroom', output: 'slime',    yieldKg: [0.3, 0.6], growHours: 108, optTemp: [4, 30], minHumidity: 0.6, maxLight: 0.10, deathLight: 0.50, nutrient: 'slime', deathYield: 'slime', restsAtNight: false },
});

REGISTRY.registerMany('exoticPlants', {
  cryo_bloom: { id: 'cryo_bloom', name: 'Крио-цвет',     iconKey: 'flowers', growHours: 168, targetTemp: [-30, -10], minLight: 0.40, nutrient: 'slime', powerLossDeathHours: 4, deathYield: 'slime' },
  toxo_vine:  { id: 'toxo_vine',  name: 'Токсо-лоза',    iconKey: 'leaves',  growHours: 168, targetTemp: [10, 32],   minLight: 0.30, needsTox: true,  nutrient: 'slime', powerLossDeathHours: 4, deathYield: 'slime' },
  acid_fern:  { id: 'acid_fern',  name: 'Кислотник',     iconKey: 'leaves',  growHours: 192, targetTemp: [14, 36],   minLight: 0.35, needsAcid: true, nutrient: 'slime', powerLossDeathHours: 4, deathYield: 'slime' },
  rad_fern:   { id: 'rad_fern',   name: 'Рад-папоротник',iconKey: 'flowers', growHours: 216, targetTemp: [8, 34],    minLight: 0.70, needsRad: true,  nutrient: 'slime', powerLossDeathHours: 4, deathYield: 'slime' },
});

REGISTRY.registerMany('crystals', {
  cryo_crystal:   { id: 'cryo_crystal',   name: 'Хладагентный кристалл', iconKey: 'salt',   growHours: 144, targetTemp: [-35, -15], pressureEu: 25, feedItem: 'salt',   deathYield: 'stone' },
  thermo_crystal: { id: 'thermo_crystal', name: 'Термо-кристалл',        iconKey: 'sulfur', growHours: 168, targetTemp: [35, 60],   pressureEu: 30, feedItem: 'sulfur', deathYield: 'stone' },
  energy_crystal: { id: 'energy_crystal', name: 'Энерго-кристалл',       iconKey: 'salt',   growHours: 240, targetTemp: [15, 30],   pressureEu: 45, feedItem: 'salt',   deathYield: 'stone' },
});

REGISTRY.registerMany('animals', {
  rabbit:          { id: 'rabbit',          name: 'Заяц',              icon: 'rabbit',          baseScale: 0.62, behavior: 'skittish',    hpRange: [20, 30],   speedKmhRange: [13.0, 16.0], damageRange: [2, 3],   aggroRange: 0,    fleeRange: 8.5,  herdRange: [3, 6], loot: { raw_meat: [0.45, 0.80], leather: [0.20, 0.35] } },
  deer:            { id: 'deer',            name: 'Олень',             icon: 'deer',            baseScale: 1.32, behavior: 'skittish',    hpRange: [65, 90],   speedKmhRange: [14.5, 17.5], damageRange: [5, 8],   aggroRange: 0,    fleeRange: 10.0, herdRange: [3, 7], loot: { raw_meat: [2.2, 3.8],   leather: [1.0, 1.8] } },
  goat:            { id: 'goat',            name: 'Горный козёл',      icon: 'goat',            baseScale: 1.00, behavior: 'neutral',     hpRange: [55, 78],   speedKmhRange: [11.5, 14.0], damageRange: [6, 9],   aggroRange: 0,    fleeRange: 6.5,  herdRange: [2, 6], loot: { raw_meat: [1.6, 2.8],   wool: [0.9, 1.6], leather: [0.6, 1.0] } },
  marsh_slug:      { id: 'marsh_slug',      name: 'Болотный слизень',  icon: 'marsh_slug',      baseScale: 0.78, behavior: 'passive',     hpRange: [45, 65],   speedKmhRange: [2.8, 4.0],   damageRange: [3, 5],   aggroRange: 0,    fleeRange: 0,    herdRange: [2, 5], loot: { slime: [0.8, 1.5] } },
  boar:            { id: 'boar',            name: 'Кабан',             icon: 'boar',            baseScale: 1.24, behavior: 'territorial', hpRange: [85, 115],  speedKmhRange: [11.0, 13.5], damageRange: [8, 12],  aggroRange: 6.0,  fleeRange: 0,    herdRange: [2, 5], loot: { raw_meat: [2.5, 4.2],   leather: [1.2, 2.0] } },
  wolf:            { id: 'wolf',            name: 'Волк',              icon: 'wolf',            baseScale: 1.18, behavior: 'predator',    hpRange: [70, 95],   speedKmhRange: [14.0, 16.0], damageRange: [9, 13],  aggroRange: 9.5,  fleeRange: 0,    herdRange: [2, 5], loot: { raw_meat: [1.5, 2.4],   fur: [0.8, 1.4] } },
  bear:            { id: 'bear',            name: 'Медведь',           icon: 'bear',            baseScale: 1.78, behavior: 'predator',    hpRange: [190, 260], speedKmhRange: [14.0, 18.0], damageRange: [15, 22], aggroRange: 10.0, fleeRange: 0,    herdRange: [1, 2], loot: { raw_meat: [4.5, 7.5],   fur: [2.2, 3.6], leather: [1.5, 2.4] } },
  snow_beast:      { id: 'snow_beast',      name: 'Снежный зверь',     icon: 'snow_beast',      baseScale: 1.55, behavior: 'predator',    hpRange: [140, 190], speedKmhRange: [12.5, 15.5], damageRange: [12, 17], aggroRange: 9.5,  fleeRange: 0,    herdRange: [2, 4], loot: { raw_meat: [3.0, 4.8],   fur: [1.8, 2.8] } },
  jungle_predator: { id: 'jungle_predator', name: 'Джунглевый хищник', icon: 'jungle_predator', baseScale: 1.35, behavior: 'predator',    hpRange: [110, 150], speedKmhRange: [14.5, 17.5], damageRange: [11, 16], aggroRange: 10.5, fleeRange: 0,    herdRange: [2, 4], loot: { raw_meat: [2.2, 3.6],   leather: [1.4, 2.2] } },
});

REGISTRY.registerMany('monsters', {
  beetle:        { id: 'beetle',        name: 'Жук-одиночка',    icon: 'beetle',        baseScale: 1.06, hpRange: [70, 95],   speedKmhRange: [9.0, 11.0],  damageRange: [7, 10],  attackCd: 1.20, aggroRange: 8.5,  leashRange: 20, comfortTemp: [10, 38], baseArmor: 0, loot: { chitin: [0.35, 0.85] }, slimeYield: [0.25, 0.55] },
  spider:        { id: 'spider',        name: 'Паук-одиночка',   icon: 'spider',        baseScale: 0.88, hpRange: [45, 65],   speedKmhRange: [11.0, 13.0], damageRange: [5, 8],   attackCd: 0.90, aggroRange: 10.0, leashRange: 22, comfortTemp: [12, 36], baseArmor: 0, loot: { spider_silk: [0.25, 0.65] }, slimeYield: [0.20, 0.45] },
  desert_beetle: { id: 'desert_beetle', name: 'Пустынный жук',   icon: 'desert_beetle', baseScale: 1.32, hpRange: [115, 155], speedKmhRange: [9.0, 11.0],  damageRange: [10, 14], attackCd: 1.15, aggroRange: 9.5,  leashRange: 22, comfortTemp: [15, 65], baseArmor: 2, loot: { chitin: [0.95, 1.80] }, slimeYield: [0.30, 0.65] },
  spitter:       { id: 'spitter',       name: 'Токсичный плевун',icon: 'spitter',       baseScale: 1.16, hpRange: [75, 105],  speedKmhRange: [10.5, 12.5], damageRange: [7, 11],  attackCd: 1.35, aggroRange: 11.0, leashRange: 24, rangedAttack: true, comfortTemp: [5, 45], baseArmor: 0, loot: { slime: [0.45, 0.90], chitin: [0.2, 0.4] }, slimeYield: [0.40, 0.85] },
});

export const BUSH_SPECIES = REGISTRY.stores.bushSpecies;
export const CROPS = REGISTRY.stores.crops;
export const MUSHROOMS = REGISTRY.stores.mushrooms;
export const EXOTIC_PLANTS = REGISTRY.stores.exoticPlants;
export const CRYSTALS = REGISTRY.stores.crystals;
export const ANIMALS = REGISTRY.stores.animals;
export const MONSTER_TYPES = REGISTRY.stores.monsters;