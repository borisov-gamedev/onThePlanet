import { REGISTRY } from '../registry.js';

REGISTRY.registerMany('seasons', [
  { id: 'late_spring',  name: 'Поздняя весна',  seasonGroup: 'spring', monthAnalog: 'Май',      sunrise: 4.33, sunset: 20.58, baseTemp: 13.5, amp: 5.5, dayRange: [14, 23],  nightRange: [3, 10],   precipType: 'rain'  },
  { id: 'early_summer', name: 'Раннее лето',    seasonGroup: 'summer', monthAnalog: 'Июнь',     sunrise: 3.75, sunset: 21.25, baseTemp: 17.0, amp: 5.0, dayRange: [18, 27],  nightRange: [9, 15],   precipType: 'rain'  },
  { id: 'mid_summer',   name: 'Середина лета',  seasonGroup: 'summer', monthAnalog: 'Июль',     sunrise: 4.08, sunset: 21.08, baseTemp: 20.0, amp: 5.0, dayRange: [21, 31],  nightRange: [12, 18],  precipType: 'rain'  },
  { id: 'late_summer',  name: 'Позднее лето',   seasonGroup: 'summer', monthAnalog: 'Август',   sunrise: 5.00, sunset: 20.08, baseTemp: 18.0, amp: 5.0, dayRange: [18, 27],  nightRange: [10, 16],  precipType: 'rain'  },
  { id: 'early_autumn', name: 'Ранняя осень',   seasonGroup: 'autumn', monthAnalog: 'Сентябрь', sunrise: 6.00, sunset: 18.83, baseTemp: 12.0, amp: 4.0, dayRange: [12, 21],  nightRange: [5, 11],   precipType: 'rain'  },
  { id: 'mid_autumn',   name: 'Середина осени', seasonGroup: 'autumn', monthAnalog: 'Октябрь',  sunrise: 7.00, sunset: 17.50, baseTemp: 6.0,  amp: 3.0, dayRange: [5, 13],   nightRange: [0, 6],    precipType: 'rain'  },
  { id: 'late_autumn',  name: 'Поздняя осень',  seasonGroup: 'autumn', monthAnalog: 'Ноябрь',   sunrise: 8.08, sunset: 16.42, baseTemp: 0.0,  amp: 2.0, dayRange: [-2, 5],   nightRange: [-6, 1],   precipType: 'sleet' },
  { id: 'early_winter', name: 'Ранняя зима',    seasonGroup: 'winter', monthAnalog: 'Декабрь',  sunrise: 8.83, sunset: 15.92, baseTemp: -4.5, amp: 2.5, dayRange: [-6, 1],   nightRange: [-12, -3], precipType: 'snow'  },
  { id: 'mid_winter',   name: 'Середина зимы',  seasonGroup: 'winter', monthAnalog: 'Январь',   sunrise: 8.83, sunset: 16.50, baseTemp: -6.5, amp: 2.5, dayRange: [-10, -1], nightRange: [-18, -5], precipType: 'snow', frostMin: -22 },
  { id: 'late_winter',  name: 'Поздняя зима',   seasonGroup: 'winter', monthAnalog: 'Февраль',  sunrise: 7.92, sunset: 17.58, baseTemp: -6.0, amp: 3.0, dayRange: [-9, 0],   nightRange: [-17, -5], precipType: 'snow', frostMin: -21 },
  { id: 'early_spring', name: 'Ранняя весна',   seasonGroup: 'spring', monthAnalog: 'Март',     sunrise: 6.75, sunset: 18.50, baseTemp: -0.5, amp: 3.5, dayRange: [0, 6],    nightRange: [-7, -1],  precipType: 'sleet' },
  { id: 'mid_spring',   name: 'Середина весны', seasonGroup: 'spring', monthAnalog: 'Апрель',   sunrise: 5.42, sunset: 19.58, baseTemp: 7.0,  amp: 5.0, dayRange: [8, 16],   nightRange: [-1, 5],   precipType: 'rain'  },
]);

REGISTRY.registerMany('skyTypes', {
  clear:      { label: 'Ясно',        stepIndex: 0, cloudCover: 0.0,  rainLevel: 0, isRainCloud: false, lightMult: 1.00, humidity: 0.30, tempDelta:  1.5, weight: 28 },
  partly:     { label: 'Облачно',     stepIndex: 1, cloudCover: 0.45, rainLevel: 0, isRainCloud: false, lightMult: 0.85, humidity: 0.45, tempDelta:  0.0, weight: 26 },
  overcast:   { label: 'Пасмурно',    stepIndex: 2, cloudCover: 1.0,  rainLevel: 0, isRainCloud: false, lightMult: 0.65, humidity: 0.62, tempDelta: -1.8, weight: 18 },
  rain_light: { label: 'Слаб. дождь', stepIndex: 3, cloudCover: 1.0,  rainLevel: 1, isRainCloud: true,  lightMult: 0.60, humidity: 0.78, tempDelta: -3.0, weight: 13 },
  rain_med:   { label: 'Дождь',       stepIndex: 4, cloudCover: 1.0,  rainLevel: 2, isRainCloud: true,  lightMult: 0.56, humidity: 0.90, tempDelta: -4.5, weight: 9  },
  rain_heavy: { label: 'Ливень',      stepIndex: 5, cloudCover: 1.0,  rainLevel: 3, isRainCloud: true,  lightMult: 0.52, humidity: 1.00, tempDelta: -6.0, weight: 6  },
});

REGISTRY.registerMany('windLevels', [
  { id: 'calm',   level: 0, label: 'Штиль',   glyph: '------|', minMs: 0.0,  maxMs: 1.0,  tempDelta:  0.0, envMult: 1.00, movePenalty: 0.00, weight: 18 },
  { id: 'light',  level: 1, label: 'Слабый',  glyph: '<-----|', minMs: 2.0,  maxMs: 4.5,  tempDelta: -0.8, envMult: 1.15, movePenalty: 0.06, weight: 32 },
  { id: 'medium', level: 2, label: 'Средний', glyph: '◂-----|', minMs: 5.0,  maxMs: 9.5,  tempDelta: -2.0, envMult: 1.35, movePenalty: 0.14, weight: 28 },
  { id: 'strong', level: 3, label: 'Сильный', glyph: '◂◂----|', minMs: 10.5, maxMs: 16.0, tempDelta: -3.5, envMult: 1.65, movePenalty: 0.22, weight: 15 },
  { id: 'storm',  level: 4, label: 'Буря',    glyph: '◂◂◂---|', minMs: 17.5, maxMs: 26.0, tempDelta: -5.2, envMult: 2.05, movePenalty: 0.32, weight: 7  },
]);

export const STORM_CONFIG = {
  FORECAST_LEAD_HOURS: 24,
  NORMAL_WEATHER_FORECAST_MIN_H: 3,
  NORMAL_WEATHER_FORECAST_MAX_H: 6,
  NORMAL_BIOME: { perSeasonRange: [0, 1], durationHours: [12, 24], coldDropC: -6, heatBoostC: 4 },
  EXTREME_BIOME: { perSeasonRange: [2, 4], durationHours: [16, 32], coldDropRangeC: [-25, -15], heatBoostRangeC: [10, 18] },
};

export const SEASONS = REGISTRY.stores.seasons;
export const SKY_TYPES = REGISTRY.stores.skyTypes;
export const WIND_LEVELS = REGISTRY.stores.windLevels;