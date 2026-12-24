import { REGISTRY } from '../registry.js';

// RESEARCH_TREE_V2_STATION_CATS:
// tableLevel: 1 = Исследовательский стол, 2 = Продвинутый исследовательский стол,
//             3 = Исследовательский монитор (+ серверы + капсула), 4 = ИИ-Ядро (авто)
// category: 'structures' | 'tools' | 'weapons' | 'armor' | 'science' | 'resources'
/* RESEARCH_LONG_SCALE_V1: Т1 ×9 (9-30ч), Т2 ×12 (14-52ч, подготовка к зиме), Т3 ×4, Т4 ×3, Т5 ×2.5, Т6 ×2, ИИ ×1.25 */
const R = (id, category, branch, tier, bytes, minHz, iconKey, name, prereqs, cost, desc, opts = {}) => {
  const tableLevel = opts.tableLevel ?? (opts.requiresAiCore ? 4 : (tier === 1 ? 1 : tier === 2 ? 2 : 3));
  const scaleMult = tableLevel === 1 ? 9
    : tableLevel === 2 ? 12
    : tableLevel === 4 ? 1.25
    : tier <= 3 ? 4.0
    : tier === 4 ? 3.0
    : tier === 5 ? 2.5
    : 2.0;
  const scaledBytes = Math.round(bytes * scaleMult);
  return {
    id,
    category,
    branch,
    tableLevel,
    tier,
    bytes: scaledBytes,
    minHz,
    iconKey,
    name,
    prereqs,
    requiredNearby: opts.nearby ?? null,
    requiresAiCore: Boolean(opts.requiresAiCore),
    gameHours: Number((scaledBytes / Math.max(1, minHz * 60)).toFixed(2)),
    cost,
    desc,
  };
};

REGISTRY.registerMany('research', [
  // ===== 1. ИССЛЕДОВАТЕЛЬСКИЙ СТОЛ (tableLevel: 1) =====
  R('bp_workbench',          'structures', 'stations', 1, 120, 1, 's_workbench',          'Простой верстак',                     [],               { wood: 2.5, stone: 1.5, fiber: 0.4 },        'Открывает постройку Простого верстака (ускоряет базовые рецепты и открывает сложный крафт).'),
  R('bp_furnace',            'structures', 'stations', 1, 150, 1, 's_furnace',            'Глиняная печь',                       ['bp_workbench'], { clay: 3.0, stone: 2.0, coal: 0.5 },         'Открывает постройку Глиняной печи для плавки руды в слитки.'),
  R('bp_advanced_table',     'structures', 'stations', 1, 200, 1, 's_adv_research_table', 'Продвинутый исследовательский стол',  ['bp_furnace'],   { iron_ingot: 2.0, copper_ingot: 1.5, wood: 4.0 }, 'Открывает Продвинутый исследовательский стол (уровень 2).', { tableLevel: 1, nearby: 'workbench' }),
  R('bp_struct_barrel',      'structures', 'storage',  1, 90,  1, 's_barrel',             'Деревянная бочка',                    [],               { wood: 2.0, clay: 1.5 },                     'Открывает постройку бочки на 25 л воды (с улучшением «Фильтрующая бочка»).'),
  R('bp_struct_compost',     'structures', 'farming',  1, 75,  1, 's_compost_bin',        'Компостный ящик',                     [],               { wood: 2.0, leaves: 1.0 },                   'Открывает постройку Компостного ящика и крафт Биотоплива.'),
  R('bp_struct_tent',        'structures', 'shelters', 1, 100, 1, 's_tent',               'Палатка',                             [],               { wood: 1.5, spider_silk: 0.3, chitin: 0.3 }, 'Открывает постройку Палатки (100% защита и точка возрождения).'),
  R('bp_stone_pickaxe',      'tools',      'tools',    1, 80,  1, 'stone_pickaxe',        'Каменный инструмент',                 [],               { stone: 1.5, wood: 0.8, fiber: 0.2 },        'Открывает крафт Каменного инструмента.'),
  R('bp_item_stone_scraper', 'tools',      'tools',    1, 65,  1, 'stone_scraper',        'Каменный скребок',                    [],               { stone: 1.0, wood: 0.5 },                    'Открывает крафт Каменного скребка (разделка и сбор слизи).'),
  R('bp_item_slingshot',     'weapons',    'weapons',  1, 70,  1, 'slingshot',            'Рогатка',                             [],               { wood: 1.0, fiber_rope: 1 },                 'Открывает крафт Рогатки (стреляет камнем).'),
  R('bp_item_sun_hat',       'armor',      'armor',    1, 60,  1, 'sun_hat',              'Шляпа от солнца',                     [],               { fiber: 0.4, leaves: 0.8 },                  'Открывает крафт Шляпы от солнца (+5°C к порогу жары).'),
  R('bp_item_warm_hat',      'armor',      'armor',    1, 65,  1, 'warm_hat',             'Тёплая шапка',                        [],               { wool: 0.3, fiber: 0.3 },                    'Открывает крафт Тёплой шапки (+5°C к порогу холода).'),
  R('bp_item_cloth_mask',    'armor',      'armor',    1, 60,  1, 'cloth_mask',           'Тканевая маска',                      [],               { fiber: 0.4, spider_silk: 0.1 },             'Открывает крафт Тканевой маски (защита от пыли до 2).'),
  R('bp_item_herb_salve',    'resources',  'farming',  1, 70,  1, 'herb_salve',           'Травяная мазь (Т1)',                  [],               { flowers: 0.3, leaves: 0.5 },                'Открывает крафт Травяной мази (+22 здоровья).'),

  // ===== 2. ПРОДВИНУТЫЙ ИССЛЕДОВАТЕЛЬСКИЙ СТОЛ (tableLevel: 2) =====
  R('bp_energy_grid',             'structures', 'energy',   2, 180, 1, 'cable',               'Медный кабель и энергосеть', ['bp_advanced_table'],            { copper_ingot: 1.0, fiber: 0.5 },               'Открывает крафт Медного кабеля и прокладку энергосетей (EU).', { nearby: 'workbench' }),
  R('bp_struct_solar',            'structures', 'energy',   2, 140, 1, 's_solar',             'Солнечная панель',           ['bp_energy_grid'],               { copper_ingot: 1.2, iron_ingot: 0.8 },          'Открывает постройку Солнечной панели (до 12 EU/с).'),
  R('bp_struct_wind_turbine',     'structures', 'energy',   2, 160, 1, 's_wind_turbine',      'Ветряк',                     ['bp_energy_grid'],               { iron_ingot: 2.0, copper_ingot: 1.5, cable: 3 },'Открывает постройку Ветряка (до 32 EU/с днём и ночью).'),
  R('bp_struct_coal_gen',         'structures', 'energy',   2, 150, 1, 's_generator',         'Топливный генератор',        ['bp_energy_grid'],               { iron_ingot: 1.5, coal: 1.0 },                  'Открывает постройку Топливного генератора (45 EU/с).'),
  R('bp_struct_battery',          'structures', 'energy',   2, 140, 1, 's_battery',           'Аккумулятор',                ['bp_energy_grid'],               { copper_ingot: 1.0, sulfur: 0.5 },              'Открывает постройку Аккумулятора (10 000 EU).'),
  R('bp_struct_lamp',             'structures', 'energy',   2, 95,  1, 's_lamp',              'Электролампа',               ['bp_energy_grid'],               { iron_ingot: 0.5, copper_ingot: 0.4 },          'Открывает постройку Электролампы (50% света).'),
  R('bp_struct_uv_lamp',          'structures', 'energy',   2, 120, 1, 's_uv_lamp',           'УФ-лампа (фитолампа)',       ['bp_struct_lamp'],               { copper_ingot: 0.8, cable: 2 },                 'Открывает постройку УФ-лампы (100% света для растений).'),
  R('bp_struct_large_chest',      'structures', 'storage',  2, 140, 1, 's_large_chest',       'Большой ящик',               ['bp_advanced_table'],            { wood: 4.0, fiber_rope: 2 },                    'Открывает постройку Большого ящика (300 кг).', { nearby: 'workbench' }),
  R('bp_struct_server_rack',      'structures', 'compute',  2, 240, 1, 's_server_rack',       'Серверная стойка',           ['bp_energy_grid'],               { iron_ingot: 3.5, copper_ingot: 2.5, cable: 6 },'Открывает постройку Серверной стойки для процессоров и охлаждения.'),
  R('bp_computer_core',           'structures', 'stations', 2, 260, 1, 's_research_computer', 'Исследовательский монитор',  ['bp_struct_server_rack'],        { iron_ingot: 3.0, copper_ingot: 2.5, cable: 5 }, 'Открывает постройку Исследовательского монитора — терминала для серверных исследований!'),
  R('bp_struct_research_capsule', 'structures', 'stations', 2, 180, 1, 's_research_capsule',  'Исследовательская капсула',  ['bp_energy_grid'],               { iron_ingot: 2.0, copper_ingot: 1.5, cable: 3 },'Открывает постройку Исследовательской капсулы (подключается кабелем к серверу/монитору).'),

  R('bp_item_knife',           'tools', 'tools',    2, 100, 1, 'knife',           'Железный нож',         ['bp_advanced_table'],                { iron_ingot: 0.5, wood: 0.3 },        'Открывает крафт Железного ножа.'),
  R('bp_iron_pickaxe',         'tools', 'tools',    2, 130, 1, 'iron_pickaxe',    'Железная кирка',       ['bp_stone_pickaxe', 'bp_advanced_table'], { iron_ingot: 1.0, wood: 0.5 },   'Открывает крафт Железной кирки (100% + толстый лёд).', { nearby: 'furnace' }),
  R('bp_item_iron_axe',        'tools', 'tools',    2, 130, 1, 'iron_axe',        'Железный топор',       ['bp_advanced_table'],                { iron_ingot: 1.0, wood: 0.5 },        'Открывает крафт Железного топора (100% рубки).', { nearby: 'furnace' }),
  R('bp_item_good_rod',        'tools', 'hunting',  2, 115, 1, 'good_rod',        'Крепкая удочка',       ['bp_advanced_table'],                { iron_ingot: 0.5, fiber_rope: 2 },    'Открывает крафт Крепкой удочки.'),
  R('bp_item_iron_pot',        'tools', 'storage',  2, 110, 1, 'iron_pot',        'Железная кастрюля',    ['bp_advanced_table'],                { iron_ingot: 1.0 },                   'Открывает крафт Железной кастрюли (5 л).'),
  R('bp_item_liquid_capsule',  'tools', 'storage',  2, 110, 1, 'liquid_capsule',  'Капсула для жидкостей',['bp_advanced_table'],                { iron_ingot: 0.5, stone: 0.5 },       'Открывает крафт Капсулы для переноски жидкостей и биоматериалов (2 кг).'),
  R('bp_item_sleeping_bag',    'tools', 'shelters', 2, 115, 1, 'sleeping_bag',    'Спальный мешок',       ['bp_struct_tent', 'bp_advanced_table'], { wool: 0.6, spider_silk: 0.4 },    'Открывает крафт мобильного Спального мешка.'),
  R('bp_item_flashlight',      'tools', 'energy',   2, 110, 1, 'flashlight',      'Фонарик',              ['bp_energy_grid'],                   { iron_ingot: 0.5, cable: 1 },         'Открывает крафт Фонарика.'),
  R('bp_item_headlamp',        'tools', 'energy',   2, 130, 1, 'headlamp',        'Налобный фонарь',      ['bp_item_flashlight'],               { flashlight: 1, cable: 1 },           'Открывает крафт Налобного фонаря (конус 110°).'),

  R('bp_bow',                  'weapons', 'weapons', 2, 110, 1, 'bow',             'Лук',                  ['bp_advanced_table'],                { wood: 1.0, fiber_rope: 2 },          'Открывает крафт Лука.'),
  R('bp_item_arrow',           'weapons', 'weapons', 2, 70,  1, 'arrow',           'Стрелы',               ['bp_bow'],                           { wood: 0.4, stone: 0.3 },             'Открывает крафт Стрел для лука.'),
  R('bp_item_gunpowder',       'weapons', 'weapons', 2, 120, 1, 'gunpowder',       'Порох',                ['bp_advanced_table'],                { sulfur: 0.4, saltpeter: 0.4, coal: 0.3 }, 'Открывает крафт Пороха.'),
  R('bp_item_hand_cannon',     'weapons', 'weapons', 2, 140, 1, 'hand_cannon',     'Пороховая пушка',      ['bp_item_gunpowder'],                { iron_ingot: 1.2, gunpowder: 0.3 },   'Открывает крафт Пороховой пушки.'),

  R('bp_item_simple_backpack', 'armor', 'storage',  2, 120, 1, 'basic_sack',      'Простой рюкзак',       ['bp_advanced_table'],                { leather: 0.6, spider_silk: 0.3 },    'Открывает крафт Простого рюкзака (35 кг).'),
  R('bp_item_warm_coat',       'armor', 'armor',    2, 120, 1, 'warm_coat',       'Тёплая куртка',        ['bp_item_warm_hat', 'bp_advanced_table'], { wool: 0.6, fur: 0.4 },          'Открывает крафт Тёплой куртки (+15°C холод).'),
  R('bp_item_polar_parka',     'armor', 'armor',    2, 150, 1, 'polar_parka',     'Полярная парка',       ['bp_item_warm_coat'],                { fur: 1.2, wool: 0.8, leather: 0.6 }, 'Открывает крафт Полярной меховой парки (+36°C холод).'),
  R('bp_item_cool_cloak',      'armor', 'armor',    2, 105, 1, 'cool_cloak',      'Плащ от жары',         ['bp_item_sun_hat', 'bp_advanced_table'], { spider_silk: 0.4, leaves: 0.8 }, 'Открывает крафт Плаща от жары (+8°C жара).'),
  R('bp_item_balaclava',       'armor', 'armor',    2, 95,  1, 'balaclava',       'Балаклава',            ['bp_item_cloth_mask', 'bp_advanced_table'], { wool: 0.3, spider_silk: 0.2 },'Открывает крафт Балаклавы.'),
  R('bp_chitin_respirator',    'armor', 'armor',    2, 120, 1, 'respirator',      'Респиратор',           ['bp_item_cloth_mask', 'bp_advanced_table'], { chitin: 0.4, coal: 0.5 },     'Открывает крафт Респиратора (пыль до 5).'),
  R('bp_item_chitin_helmet',   'armor', 'armor',    2, 110, 1, 'chitin_helmet',   'Хитиновый шлем',       ['bp_advanced_table'],                { chitin: 0.8, spider_silk: 0.3 },     'Открывает крафт Хитинового шлема.'),
  R('bp_item_chitin_vest',     'armor', 'armor',    2, 125, 1, 'chitin_vest',     'Защитный жилет',       ['bp_item_chitin_helmet'],            { chitin: 1.0, leather: 0.5 },         'Открывает крафт Защитного жилета.'),

  R('bp_item_scales',          'science', 'sensors', 2, 100, 1, 'scales',          'Весы',                 ['bp_advanced_table'],                { copper_ingot: 0.4, iron_ingot: 0.4 },'Открывает крафт датчика «Весы» (до 1 грамма).'),
  R('bp_item_thermometer',     'science', 'sensors', 2, 105, 1, 'thermometer',     'Термометр',            ['bp_advanced_table'],                { copper_ingot: 0.5, clay: 0.5 },      'Открывает крафт Термометра.'),
  R('bp_item_anemometer',      'science', 'sensors', 2, 95,  1, 'anemometer',      'Датчик ветра',         ['bp_advanced_table'],                { copper_ingot: 0.4, wood: 0.4 },      'Открывает крафт Датчика ветра.'),
  R('bp_item_watch',           'science', 'sensors', 2, 110, 1, 'watch',           'Часы',                 ['bp_advanced_table'],                { copper_ingot: 0.5, iron_ingot: 0.5 },'Открывает крафт Часов.'),
  R('bp_item_binoculars',      'science', 'sensors', 2, 110, 1, 'binoculars',      'Бинокль',              ['bp_advanced_table'],                { copper_ingot: 0.5, stone: 0.5 },     'Открывает крафт Бинокля (точность ±10%).'),
  R('bp_item_cpu_t1',          'science', 'compute', 2, 180, 1, 'cpu_t1',          'Процессор Т1 (10 Бит/сек)', ['bp_struct_server_rack'],       { copper_ingot: 0.8, cable: 3, coal: 0.4 }, 'Открывает крафт Процессора Т1 для Серверной стойки.'),

  R('bp_canning',              'resources', 'storage', 2, 160, 1, 'canned_food',   'Консервирование',      ['bp_item_iron_pot'],                 { iron_ingot: 1.2, salt: 0.2 },        'Открывает закатку консервов (срок 5 лет, но лопаются при заморозке!).', { nearby: 'workbench' }),

  // ===== 3. ИССЛЕДОВАТЕЛЬСКИЙ МОНИТОР / СЕРВЕРНЫЙ КЛАСТЕР (tableLevel: 3) =====
  // Базовые компьютерные Т3–Т4 увеличены в ~3.5–5×, процессоры и наука в ~10–18×, поздние Т5–Т6 в ~1.5–2×
  R('bp_dome_base',            'structures', 'dome',       3, 9600,   10, 's_dome',            'Купольная база',            ['bp_computer_core'],                        { iron_ingot: 3.0, chitin: 1.5, spider_silk: 1.0 }, 'Открывает постройку Купольной базы (радиус 3–8 м).'),
  R('bp_struct_dome_tunnel',   'structures', 'dome',       3, 5600,   10, 's_dome_tunnel',     'Герметичный тоннель',       ['bp_dome_base'],                            { iron_ingot: 2.0, chitin: 0.8 },                   'Открывает постройку герметичных тоннелей между куполами.'),
  R('bp_dome_hvac',            'structures', 'dome',       3, 7600,   10, 's_air_conditioner', 'Климат-модули купола',      ['bp_dome_base'],                            { iron_ingot: 2.5, copper_ingot: 1.5, cable: 4 },   'Открывает настенные модули купола: Кондиционер, Буржуйку и Теплогенератор.'),
  R('bp_struct_fridge',        'structures', 'storage',    3, 7200,   10, 's_fridge',          'Холодильник',               ['bp_computer_core'],                        { iron_ingot: 2.0, copper_ingot: 1.0 },             'Открывает постройку Холодильника (порча ×0.2).'),
  R('bp_struct_freezer',       'structures', 'storage',    3, 8000,   10, 's_freezer',         'Морозилка',                 ['bp_struct_fridge'],                        { iron_ingot: 2.5, copper_ingot: 1.5 },             'Открывает постройку Морозилки (порча 0%).'),
  R('bp_struct_cistern',       'structures', 'storage',    3, 6400,   10, 's_metal_cistern',   'Металлическая цистерна',    ['bp_struct_barrel', 'bp_computer_core'],    { iron_ingot: 3.5, copper_ingot: 0.8 },             'Открывает постройку Цистерны на 250 л воды.'),
  R('bp_auto_drill',           'structures', 'automation', 3, 8800,   10, 's_drill',           'Авто-бур и логистика',      ['bp_computer_core'],                        { iron_ingot: 3.0, copper_ingot: 1.5, coal: 1.0 },  'Открывает Авто-бур, Конвейеры и Трубы.'),
  R('bp_struct_offshore_pump', 'structures', 'automation', 3, 6000,   10, 's_offshore_pump',   'Водонасос',                 ['bp_auto_drill'],                           { iron_ingot: 2.0, copper_ingot: 1.0 },             'Открывает постройку берегового Водонасоса.'),
  R('bp_struct_water_purifier','structures', 'automation', 3, 7200,   10, 's_water_purifier',  'Очиститель воды',           ['bp_struct_offshore_pump'],                 { iron_ingot: 2.5, air_filter: 1 },                 'Открывает постройку Очистителя воды.'),
  R('bp_struct_pumpjack',      'structures', 'industry',   4, 18000,  30, 's_pumpjack',        'Нефтенасос',                ['bp_auto_drill', 'bp_server_cooling'],      { iron_ingot: 4.0, copper_ingot: 2.0 },             'Открывает постройку Нефтенасоса.'),
  R('bp_struct_oil_refinery',  'structures', 'industry',   4, 21000,  30, 's_oil_refinery',    'Нефтепереработчик',         ['bp_struct_pumpjack'],                      { iron_ingot: 5.0, stone: 3.0 },                    'Открывает постройку Нефтепереработчика.'),
  R('bp_oil_rover',            'structures', 'industry',   4, 24000,  30, 's_rover',           'Вездеход',                  ['bp_struct_oil_refinery'],                  { iron_ingot: 5.5, polymer_resin: 2.5 },            'Открывает постройку Вездехода.'),
  R('bp_cryo_survival',        'structures', 'shelters',   4, 24000,  30, 's_survival_pod',    'Капсула выживания и Крио',  ['bp_dome_base', 'bp_server_cooling'],       { iron_ingot: 4.0, coolant: 2.0, cable: 6 },        'Открывает Капсулу выживания и Хладагентное охлаждение серверов.'),
  R('bp_cryo_pod',             'structures', 'shelters',   4, 26000,  40, 's_cryo_pod',        'Криокапсула стазиса',       ['bp_cryo_survival'],                        { iron_ingot: 5.0, coolant: 3.0, bio_exotic: 1 },   'Открывает постройку Криокапсулы: длительная заморозка игрока.'),
  R('bp_struct_bio_extractor', 'structures', 'farming',    4, 16000,  30, 's_bio_extractor',   'Экстрактор биоматериала',   ['bp_dome_base'],                            { iron_ingot: 3.0, slime: 1.5 },                    'Открывает постройку Экстрактора биоматериала из ульев.'),
  R('bp_struct_cryo_vault',    'structures', 'storage',    4, 18000,  30, 's_cryo_vault',      'Крио-камера',               ['bp_cryo_survival'],                        { iron_ingot: 3.5, coolant: 1.5 },                  'Открывает постройку Крио-камеры.'),
  R('bp_struct_env_vault',     'structures', 'storage',    4, 21000,  30, 's_env_vault',       'Средовое хранилище',        ['bp_struct_cryo_vault'],                    { iron_ingot: 4.0, lead_ingot: 2.0, slime: 2.0 },   'Открывает постройку Средового хранилища.'),
  R('bp_struct_lead_chest',    'structures', 'storage',    4, 17000,  40, 's_lead_chest',      'Свинцовый ящик',            ['bp_item_lead_container'],                  { lead_ingot: 3.5, iron_ingot: 2.0 },               'Открывает постройку Свинцового ящика.'),
  R('bp_struct_decon_station', 'structures', 'storage',    4, 22000,  45, 's_decon_station',   'Станция дезактивации',      ['bp_struct_lead_chest'],                    { iron_ingot: 4.0, lead_ingot: 2.5, cable: 4 },     'Открывает постройку Станции и Комнаты дезактивации.'),
  R('bp_nuclear_power',        'structures', 'energy',     4, 72000,  150,'s_nuclear_plant',   'Атомная энергетика',        ['bp_struct_decon_station', 'bp_struct_water_purifier'], { lead_ingot: 6.0, iron_ingot: 8.0, copper_ingot: 5.0, coolant: 2.0 }, 'Открывает Атомную станцию 3 в 1 (450 EU/с).'),
  R('bp_struct_hydroponic',    'structures', 'farming',    5, 32000,  120,'s_hydroponic_box',  'Фермерский бокс',           ['bp_struct_uv_lamp', 'bp_computer_processor'], { iron_ingot: 4.0, polymer_resin: 2.0 },         'Открывает постройку Фермерского бокса.'),
  R('bp_struct_bio_container', 'structures', 'farming',    5, 36000,  120,'s_bio_container',   'Био-контейнер',             ['bp_struct_bio_extractor', 'bp_computer_processor'], { iron_ingot: 4.0, slime: 2.5 },           'Открывает постройку Био-контейнера для грибов и экзотики.'),
  R('bp_struct_crystal_chamber','structures','farming',    5, 46000,  130,'s_crystal_chamber', 'Камера кристаллов',         ['bp_item_energy_crystal'],                  { iron_ingot: 5.0, salt: 2.5 },                     'Открывает постройку Камеры роста кристаллов.'),
  R('bp_struct_weapon_bench',  'structures', 'weapons',    5, 38000,  140,'s_weapon_bench',    'Оружейная станция',         ['bp_item_circuit_board', 'bp_item_assault_rifle'], { iron_ingot: 5.0, circuit_board: 1 },       'Открывает постройку Оружейной станции.'),
  R('bp_modular_drone',        'structures', 'industry',   5, 56000,  150,'s_drone',           'Модульный Дрон',            ['bp_oil_rover', 'bp_item_processor'],       { iron_ingot: 6.0, polymer_resin: 3.5 },            'Открывает постройку летающего Модульного Дрона.'),
  R('bp_crystal_power',        'structures', 'energy',     5, 160000, 320,'s_crystal_generator','Кристальный генератор',     ['bp_struct_crystal_chamber', 'bp_item_hi_cap_battery'], { iron_ingot: 9.0, energy_crystal: 1 },   'Открывает постройку Кристального генератора (180 EU/с).'),
  R('bp_struct_auto_doc',      'structures', 'sensors',    5, 110000, 220,'s_auto_doc',        'Автооперационный стол',     ['bp_item_processor', 'bp_item_bio_stim'],   { iron_ingot: 6.0, polymer_resin: 3.0 },            'Открывает постройку Автодока для вживления имплантов.'),
  R('bp_rocket_logistics',     'structures', 'industry',   5, 270000, 450,'s_rocket',          'Ракета (старт. площадка)',  ['bp_modular_drone', 'bp_item_cpu_t4'],      { iron_ingot: 12.0, fuel: 8.0 },                    'Открывает постройку Ракеты для перелётов.'),
  R('bp_struct_landing_beacon','structures', 'industry',   5, 72000,  300,'s_beacon',          'Посадочный маяк',           ['bp_rocket_logistics'],                     { iron_ingot: 3.0, cable: 4 },                      'Открывает постройку Посадочного маяка.'),

  // Инструменты и модули на Мониторе
  R('bp_item_freeze_capsule',  'tools', 'storage',  3, 6800,  10,  'freeze_capsule',    'Замораживающая капсула',    ['bp_struct_freezer'],  { iron_ingot: 1.5, cable: 2 },             'Открывает крафт переносной Замораживающей капсулы.'),
  R('bp_item_lead_container',  'tools', 'armor',    4, 14000, 30,  'lead_container',    'Свинцовый контейнер',       ['bp_item_geiger_counter'], { lead_ingot: 2.0, iron_ingot: 1.0 },  'Открывает крафт переносного Свинцового контейнера.'),
  R('bp_item_repair_kit',      'tools', 'industry', 4, 13000, 30,  'repair_kit',        'Ремкомплект',               ['bp_oil_rover'],       { iron_ingot: 1.5, polymer_resin: 1.0 },   'Открывает крафт Ремкомплекта для техники.'),
  R('bp_item_drone_battery',   'tools', 'industry', 5, 30000, 150, 'drone_mod_battery', 'Модуль дрона: Аккумулятор', ['bp_modular_drone'],   { copper_ingot: 2.0, sulfur: 1.0 },        'Открывает крафт модуля аккумулятора для Дрона.'),
  R('bp_item_drone_solar',     'tools', 'industry', 5, 30000, 150, 'drone_mod_solar',   'Модуль дрона: Солн. панель',['bp_modular_drone'],   { copper_ingot: 2.0, cable: 4 },           'Открывает крафт солнечной панели для Дрона.'),
  R('bp_item_drone_cargo',     'tools', 'industry', 5, 30000, 150, 'drone_mod_cargo',   'Модуль дрона: Груз. ячейка',['bp_modular_drone'],   { iron_ingot: 2.5, polymer_resin: 1.0 },   'Открывает крафт грузового отсека для Дрона.'),
  R('bp_item_drone_cockpit',   'tools', 'industry', 5, 38000, 150, 'drone_mod_cockpit', 'Модуль дрона: Капсула',     ['bp_modular_drone'],   { iron_ingot: 3.0, chitin: 1.0 },          'Открывает крафт кабины пилота для Дрона.'),

  // Оружие на Мониторе
  R('bp_item_ammo_std',        'weapons', 'weapons', 4, 12000, 30, 'ammo_std',      'Обычные патроны',       ['bp_item_hand_cannon', 'bp_computer_core'], { copper_ingot: 1.0, gunpowder: 1.0 }, 'Открывает крафт Обычных патронов.'),
  R('bp_item_ammo_ap',         'weapons', 'weapons', 4, 14500, 30, 'ammo_ap',       'Бронебойные патроны',   ['bp_item_ammo_std'],                        { iron_ingot: 1.5, gunpowder: 1.0 },   'Открывает крафт Бронебойных патронов.'),
  R('bp_item_ammo_hp',         'weapons', 'weapons', 4, 13500, 30, 'ammo_hp',       'Экспансивные патроны',  ['bp_item_ammo_std'],                        { lead_ingot: 1.5, gunpowder: 1.0 },   'Открывает крафт Экспансивных патронов.'),
  R('bp_item_carbine',         'weapons', 'weapons', 4, 16000, 30, 'carbine',       'Карабин',               ['bp_item_ammo_std'],                        { iron_ingot: 2.5, copper_ingot: 1.0 },'Открывает крафт Карабина.'),
  R('bp_item_shotgun',         'weapons', 'weapons', 4, 16000, 30, 'shotgun',       'Дробовик',              ['bp_item_ammo_std'],                        { iron_ingot: 2.5, wood: 1.5 },        'Открывает крафт Дробовика.'),
  R('bp_item_assault_rifle',   'weapons', 'weapons', 4, 21000, 40, 'assault_rifle', 'Автомат',               ['bp_item_carbine'],                         { iron_ingot: 3.5, copper_ingot: 1.5 },'Открывает крафт Автомата (автоогонь).'),
  R('bp_item_flamethrower',    'weapons', 'weapons', 4, 23000, 50, 'flamethrower',  'Огнемёт',               ['bp_struct_oil_refinery', 'bp_item_shotgun'], { iron_ingot: 3.5, fuel: 1.5 },      'Открывает крафт Огнемёта.'),
  R('bp_item_cryo_sprayer',    'weapons', 'weapons', 4, 23000, 50, 'cryo_sprayer',  'Крио-распылитель',      ['bp_cryo_survival', 'bp_item_shotgun'],     { iron_ingot: 3.5, coolant: 1.5 },     'Открывает крафт Крио-распылителя.'),
  R('bp_item_acid_sprayer',    'weapons', 'weapons', 4, 23000, 50, 'acid_sprayer',  'Кислотный распылитель', ['bp_item_chem_suit', 'bp_item_shotgun'],    { iron_ingot: 3.0, sulfur: 1.5, slime: 1.0 }, 'Открывает крафт Кислотного распылителя.'),
  R('bp_item_toxic_sprayer',   'weapons', 'weapons', 4, 23000, 50, 'toxic_sprayer', 'Токсичный распылитель', ['bp_item_tox_sensor', 'bp_item_shotgun'],   { iron_ingot: 3.0, slime: 2.0 },       'Открывает крафт Токсичного распылителя.'),

  // Одежда, броня и рюкзаки на Мониторе
  R('bp_item_travel_pack',     'armor', 'storage', 3, 6400,   10,  'travel_pack',  'Походный рюкзак',      ['bp_item_simple_backpack', 'bp_computer_core'], { leather: 1.0, chitin: 0.6 },          'Открывает крафт Походного рюкзака (50 кг).'),
  R('bp_item_iron_armor',      'armor', 'armor',   3, 7200,   10,  'iron_armor',   'Бронежилет',           ['bp_item_chitin_vest', 'bp_computer_core'],     { iron_ingot: 2.0, leather: 0.8 },      'Открывает крафт Бронежилета (+6 броня).'),
  R('bp_item_gas_mask',        'armor', 'armor',   3, 6800,   10,  'gas_mask',     'Противогаз',           ['bp_chitin_respirator', 'bp_computer_core'],    { chitin: 0.6, coal: 0.6 },             'Открывает крафт Противогаза (пыль ≤30).'),
  R('bp_item_air_filter',      'armor', 'armor',   3, 4400,   10,  'air_filter',   'Воздушный фильтр',     ['bp_item_gas_mask'],                            { coal: 0.6, fiber: 0.5 },              'Открывает крафт сменного Воздушного фильтра.'),
  R('bp_oxygen_tank',          'armor', 'armor',   3, 8400,   10,  'oxygen_tank',  'Кислородная система',  ['bp_item_gas_mask'],                            { iron_ingot: 2.5, copper_ingot: 1.2 }, 'Открывает Баллон с кислородом и Кислородную станцию.'),
  R('bp_item_chem_suit',       'armor', 'armor',   3, 6800,   10,  'chem_suit',    'Химзащитный костюм',   ['bp_computer_core'],                            { spider_silk: 1.0, chitin: 0.8 },      'Открывает крафт Химзащитного костюма.'),
  R('bp_item_cooling_suit',    'armor', 'armor',   4, 16000,  30,  'cooling_suit', 'Охлаждающий костюм',   ['bp_cryo_survival'],                            { spider_silk: 1.2, coolant: 1.5 },     'Открывает крафт Охлаждающего костюма (-28°C).'),
  R('bp_item_climate_suit',    'armor', 'armor',   5, 145000, 280, 'climate_suit', 'Климат-костюм',        ['bp_item_cooling_suit', 'bp_item_processor'],   { polymer_resin: 3.0, coolant: 3.0 },   'Открывает крафт Климат-костюма.'),
  R('bp_item_rad_suit',        'armor', 'armor',   5, 145000, 280, 'rad_suit',     'Радиозащитный костюм', ['bp_item_lead_plate', 'bp_item_chem_suit'],     { lead_plate: 2, chitin: 2.0 },         'Открывает крафт Радиозащитного костюма.'),
  R('bp_item_exoskeleton',     'armor', 'armor',   5, 165000, 320, 'exoskeleton',  'Экзоскелет (+50 кг)',  ['bp_item_iron_armor', 'bp_item_hi_cap_battery', 'bp_item_processor'], { iron_ingot: 6.0, processor: 1 }, 'Открывает крафт Экзоскелета.'),

  // Датчики, процессоры и наука на Мониторе (процессоры/наука увеличены в ×10–18!)
  R('bp_bio_monitor',          'science', 'sensors', 3, 6000,    10,   'bio_monitor',         'Биодатчик',                       ['bp_computer_core'],                        { copper_ingot: 0.8, cable: 2 },                     'Открывает крафт Биодатчика.'),
  R('bp_item_geiger_counter',  'science', 'sensors', 3, 6000,    10,   'geiger_counter',      'Счётчик Гейгера',                 ['bp_computer_core'],                        { copper_ingot: 0.8, sulfur: 0.3 },                  'Открывает крафт Счётчика Гейгера.'),
  R('bp_item_tox_sensor',      'science', 'sensors', 3, 5200,    10,   'tox_sensor',          'Датчик токсичности',              ['bp_computer_core'],                        { copper_ingot: 0.6, coal: 0.3 },                    'Открывает крафт Датчика токсичности.'),
  R('bp_item_acid_sensor',     'science', 'sensors', 3, 5200,    10,   'acid_sensor',         'Датчик кислоты',                  ['bp_computer_core'],                        { copper_ingot: 0.6, sulfur: 0.3 },                  'Открывает крафт Датчика кислоты.'),
  R('bp_item_elec_scanner',    'science', 'sensors', 4, 20000,   40,   'elec_scanner',        'Электронный сканер',              ['bp_item_binoculars', 'bp_bio_monitor'],    { copper_ingot: 2.0, cable: 4 },                     'Открывает крафт Электронного сканера.'),
  R('bp_item_env_scanner',     'science', 'sensors', 4, 22000,   40,   'env_scanner',         'Сканер внешней среды',            ['bp_item_thermometer', 'bp_item_anemometer', 'bp_bio_monitor'], { copper_ingot: 2.5, cable: 5 }, 'Открывает крафт Сканера среды (прогноз бурь за 24 ч).'),
  R('bp_server_cooling',       'science', 'compute', 3, 42000,   20,   's_server_rack',       'Водяное охлаждение серверов',     ['bp_computer_core', 'bp_auto_drill'],       { iron_ingot: 4.5, copper_ingot: 3.0, cable: 8 },    'Открывает установку Водяного охлаждения в Серверных стойках.'),
  R('bp_item_cpu_t2',          'science', 'compute', 3, 36000,   20,   'cpu_t2',              'Процессор Т2 (30 Бит/сек)',       ['bp_item_cpu_t1', 'bp_server_cooling'],     { copper_ingot: 2.0, sulfur: 0.6, cable: 4 },        'Открывает крафт Процессора Т2 (30 Бит/сек).'),
  R('bp_computer_processor',   'science', 'compute', 4, 160000,  70,   's_processor_station', 'Переработчик',                    ['bp_struct_oil_refinery', 'bp_struct_decon_station'], { iron_ingot: 6.0, copper_ingot: 4.5, polymer_resin: 3.0 }, 'Открывает постройку Переработчика для схем и процессоров.'),
  R('bp_item_circuit_board',   'science', 'compute', 4, 68000,   60,   'circuit_board',       'Электросхема',                    ['bp_computer_processor'],                   { copper_ingot: 3.0, cable: 6 },                     'Открывает производство Электросхем.'),
  R('bp_item_processor',       'science', 'compute', 4, 96000,   70,   'processor',           'Процессор (компонент)',           ['bp_item_circuit_board', 'bp_item_refined_reagent'], { circuit_board: 2, bio_rare: 1 },          'Открывает производство высокотехнологичных Процессоров.'),
  R('bp_item_cpu_t3',          'science', 'compute', 4, 125000,  70,   'cpu_t3',              'Процессор Т3 (70 Бит/сек)',       ['bp_item_cpu_t2', 'bp_item_circuit_board'], { circuit_board: 1, polymer_resin: 2.0 },            'Открывает крафт Процессора Т3 (70 Бит/сек).'),
  R('bp_auto_research_1',      'science', 'auto_ai', 4, 120000,  40,   'bio_monitor',         'Автоисследование ур. 1 (20%)',    ['bp_server_cooling'],                       { copper_ingot: 5.0, iron_ingot: 4.0, cable: 8 },    'Фоновая работа Монитора без игрока (20%).'),
  R('bp_auto_research_2',      'science', 'auto_ai', 4, 320000,  70,   'bio_monitor',         'Автоисследование ур. 2 (45%)',    ['bp_auto_research_1', 'bp_computer_processor'], { circuit_board: 2, polymer_resin: 3.0 },        'Повышает автоисследование Монитора до 45%.'),
  R('bp_item_cpu_t4',          'science', 'compute', 5, 950000,  210,  'cpu_t4',              'Процессор Т4 (250 Бит/сек)',      ['bp_item_cpu_t3', 'bp_item_processor'],     { coolant: 4.0, bio_rare: 2 },                       'Открывает крафт Процессора Т4 (250 Бит/сек).'),
  R('bp_auto_research_3',      'science', 'auto_ai', 5, 1600000, 350,  's_ai_core',           'Автоисследование ур. 3 (70%)',    ['bp_auto_research_2', 'bp_item_cpu_t4'],    { processor: 2, bio_rare: 2 },                       'Повышает автоисследование Монитора до 70%.'),
  R('bp_item_cpu_t5',          'science', 'compute', 6, 5500000, 900,  'cpu_t5',              'Процессор Т5 (1 Кбит/сек)',       ['bp_item_cpu_t4', 'bp_crystal_power'],      { copper_ingot: 12.0, energy_crystal: 2, bio_exotic: 2 }, 'Открывает крафт Процессора Т5 (1 Кбит/сек).'),
  R('bp_item_ai_chip',         'science', 'compute', 6, 4800000, 900,  'ai_chip',             'ИИ-чип',                          ['bp_item_processor', 'bp_item_energy_crystal'], { processor: 3, energy_crystal: 2, bio_exotic: 2 }, 'Открывает синтез ИИ-чипа.'),
  R('bp_auto_research_4',      'science', 'auto_ai', 6, 5800000, 950,  's_ai_core',           'Автоисследование ур. 4 (90%)',    ['bp_auto_research_3', 'bp_item_cpu_t5'],    { processor: 4, energy_crystal: 2, bio_exotic: 2 },  'Максимальное автоисследование Монитора (90%).'),
  R('bp_ai_core',              'science', 'auto_ai', 6, 9500000, 1400, 's_ai_core',           'ИИ-Ядро (Пост-индустрия)',        ['bp_auto_research_4', 'bp_item_ai_chip'],   { ai_chip: 1, processor: 4, coolant: 8.0, bio_exotic: 2 }, 'Открывает постройку ИИ-Ядра!'),

  // Еда, медицина, био и ресурсы на Мониторе
  R('bp_item_chem_medkit',     'resources', 'farming', 4, 13000,  30,  'chem_medkit',       'Хим-аптечка (Т2)',            ['bp_item_herb_salve', 'bp_computer_core'],    { flowers: 0.4, slime: 0.5 },         'Открывает крафт Хим-аптечки (+48 здоровья).'),
  R('bp_item_antidote',        'resources', 'farming', 4, 14500,  30,  'antidote',          'Антидот',                     ['bp_item_chem_medkit'],                       { slime: 0.5, coal: 0.5, salt: 0.3 }, 'Открывает крафт Антидота.'),
  R('bp_item_lead_plate',      'resources', 'compute', 4, 15000,  50,  'lead_plate',        'Свинцовая пластина',          ['bp_computer_processor'],                     { lead_ingot: 3.0 },                  'Открывает производство Свинцовых пластин.'),
  R('bp_item_refined_reagent', 'resources', 'compute', 4, 16500,  50,  'refined_reagent',   'Очищенный реагент',           ['bp_computer_processor'],                     { slime: 1.5, polymer_resin: 1.0 },   'Открывает производство Очищенного реагента.'),
  R('bp_item_hi_cap_battery',  'resources', 'compute', 4, 22000,  60,  'hi_cap_battery',    'Высокоёмкая АКБ',             ['bp_computer_processor'],                     { copper_ingot: 2.5, sulfur: 1.5 },   'Открывает производство Высокоёмких АКБ.'),
  R('bp_item_energy_crystal',  'resources', 'compute', 4, 30000,  70,  'energy_crystal',    'Энерго-кристалл',             ['bp_item_refined_reagent'],                   { salt: 2.0, coolant: 1.5 },          'Открывает синтез Энерго-кристаллов.'),
  R('bp_item_fertilizer',      'resources', 'farming', 5, 24000,  120, 'fertilizer',        'Био-удобрение',               ['bp_struct_hydroponic'],                      { saltpeter: 1.5, slime: 1.5 },       'Открывает крафт Био-удобрения.'),
  R('bp_item_bio_stim',        'resources', 'farming', 5, 34000,  140, 'bio_stim',          'Био-стимулятор (Т3)',         ['bp_item_antidote', 'bp_item_refined_reagent'], { healroot: 0.5, bio_common: 1 },   'Открывает крафт Био-стимулятора (+80 здоровья).'),
  R('bp_item_antirad_pills',   'resources', 'farming', 5, 38000,  140, 'antirad_pills',     'Антирадин',                   ['bp_item_refined_reagent', 'bp_struct_decon_station'], { salt: 1.0, bio_rare: 1 },  'Открывает крафт Антирадина (-55 радиации).'),
  R('bp_item_implant_ocular',  'resources', 'sensors', 5, 110000, 260, 'implant_ocular',    'Биоимплант: Глазной',         ['bp_struct_auto_doc'],                        { processor: 1, bio_rare: 1 },        'Открывает производство Глазного биоимпланта.'),
  R('bp_item_implant_metabolic','resources','sensors', 5, 110000, 260, 'implant_metabolic', 'Биоимплант: Метаболический',  ['bp_struct_auto_doc'],                        { processor: 1, bio_common: 2 },      'Открывает производство Метаболического биоимпланта.'),
  R('bp_item_implant_motor',   'resources', 'sensors', 5, 120000, 260, 'implant_motor',     'Биоимплант: Моторный',        ['bp_struct_auto_doc'],                        { processor: 1, bio_rare: 1 },        'Открывает производство Моторного биоимпланта.'),
  R('bp_item_implant_immune',  'resources', 'sensors', 5, 130000, 280, 'implant_immune',    'Биоимплант: Иммунный',        ['bp_struct_auto_doc'],                        { processor: 1, bio_exotic: 1 },      'Открывает производство Иммунного биоимпланта.'),

  // ===== 4. ИИ-ЯДРО • АВТО (tableLevel: 4, requiresAiCore: true, ×1.5–1.7) =====
  R('bp_ai_assembler',      'structures', 'ai_tech',  6, 180000000,  3000,  's_molecular',       'Молекулярный сборщик (3D)',   ['bp_ai_core'],                              { iron_ingot: 40, polymer_resin: 25, energy_crystal: 4 }, 'Открывает постройку 3D-принтера ИИ.', { requiresAiCore: true }),
  R('bp_ai_super_solar',    'structures', 'ai_ind',   6, 290000000,  5000,  's_super_solar',     'Квантовая солн. панель',      ['bp_ai_core'],                              { copper_ingot: 35, energy_crystal: 4 },                  'Открывает Квантовую солнечную панель (90 EU/с).', { requiresAiCore: true }),
  R('bp_ai_magma_gen',      'structures', 'ai_ind',   6, 450000000,  6500,  's_magma_generator', 'Магмо-кристальный генератор', ['bp_ai_extreme_suit'],                      { iron_ingot: 70, magma_crystal: 6 },                     'Открывает Магмо-генератор (650 EU/с).', { requiresAiCore: true }),
  R('bp_ai_deep_drill',     'structures', 'ai_ind',   6, 390000000,  7000,  's_deep_drill',      'Глубинный бур ИИ',            ['bp_ai_magma_gen'],                         { iron_ingot: 60, magma_crystal: 4 },                     'Открывает Глубинный бур (×4 скорости).', { requiresAiCore: true }),
  R('bp_ai_super_proc',     'structures', 'ai_ind',   6, 420000000,  7500,  's_super_processor', 'Сверхпереработчик (×3)',      ['bp_ai_magma_gen'],                         { iron_ingot: 65, processor: 4, magma_crystal: 4 },       'Открывает Сверхпереработчик (×3 скорости).', { requiresAiCore: true }),
  R('bp_ai_cargo_pad',      'structures', 'ai_log',   6, 350000000,  5000,  's_cargo_pad',       'Площадка груз. дронов',       ['bp_ai_core', 'bp_modular_drone'],          { iron_ingot: 55, processor: 4 },                         'Открывает межбазовых грузовых дронов.', { requiresAiCore: true }),
  R('bp_ai_storm_shield',   'structures', 'ai_log',   6, 370000000,  5000,  's_storm_shield',    'Щит от бурь (28 м)',          ['bp_ai_core'],                              { copper_ingot: 40, energy_crystal: 5 },                  'Открывает Щит от бурь (радиус 28 м).', { requiresAiCore: true }),
  R('bp_ai_composite_dome', 'structures', 'ai_dome',  6, 1200000000, 10000, 's_composite_dome',  'Композитный купол ИИ',        ['bp_ai_super_proc', 'bp_ai_storm_shield'],  { polymer_resin: 80, magma_crystal: 10, lead_plate: 12 }, 'Открывает Композитный купол ИИ.', { requiresAiCore: true }),
  R('bp_quantum_beacon',    'structures', 'finale',   6, 3500000000, 15000, 's_quantum_beacon',  'Квантовый маяк (финал)',      ['bp_ai_composite_dome'],                    { magma_crystal: 16, energy_crystal: 16, bio_exotic: 10 },'Финал: 50 000 EU → Эвакуация или ИИ-автономия!', { requiresAiCore: true }),
  R('bp_ai_multitool',      'tools',      'ai_tech',  6, 145000000,  3500,  'mol_multitool',     'Молекулярный мультитул',      ['bp_ai_assembler'],                         { iron_ingot: 20, energy_crystal: 2 },                    'Открывает 3D-печать мультитула (150%).', { requiresAiCore: true }),
  R('bp_ai_plasma_rifle',   'weapons',    'ai_tech',  6, 180000000,  3500,  'mol_plasma_rifle',  'Плазменный карабин',          ['bp_ai_assembler'],                         { copper_ingot: 25, energy_crystal: 3 },                  'Открывает 3D-печать Плазменного карабина.', { requiresAiCore: true }),
  R('bp_ai_extreme_suit',   'armor',      'ai_suits', 6, 260000000,  4000,  'cryo_thermal_suit', 'Сверхкостюм ИИ (-250..+800°C)',['bp_ai_assembler', 'bp_item_climate_suit'],{ coolant: 25, lead_plate: 8, energy_crystal: 4 },        'Открывает 3D-печать Сверхкостюма ИИ.', { requiresAiCore: true }),
  R('bp_ai_exoskeleton',    'armor',      'ai_suits', 6, 280000000,  4200,  'ai_exoskeleton',    'Экзоскелет ИИ (+100 кг)',     ['bp_ai_assembler', 'bp_item_exoskeleton'],  { polymer_resin: 30, hi_cap_battery: 4, bio_exotic: 3 },  'Открывает 3D-печать Экзоскелета ИИ.', { requiresAiCore: true }),
]);

export const RESEARCH_TREE = REGISTRY.stores.research;