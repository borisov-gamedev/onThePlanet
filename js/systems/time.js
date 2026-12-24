import { REGISTRY, weightedPick } from '../registry.js';
import { CONFIG, STORM_CONFIG } from '../config.js';

const SKY_ORDER = ['clear', 'partly', 'overcast', 'rain_light', 'rain_med', 'rain_heavy'];
const WIND_ORDER = ['calm', 'light', 'medium', 'strong', 'storm'];
const randRange = (min, max) => min + Math.random() * (max - min);

export class GameTime {
  constructor() {
    this.totalGameSeconds = 8 * 3600; // День 1, 08:00 — начало Поздней весны
    this.activeTask = null;
    this.creativeTimeMult = 1;

    this.skyIdx = 1;
    this.targetSkyIdx = 1;
    this.skyKey = SKY_ORDER[this.skyIdx];

    this.windLevel = 1;
    this.targetWindLevel = 1;
    this.windId = WIND_ORDER[this.windLevel];
    this.windSpeedMs = 3.2;
    this.windAngleRad = Math.PI * 0.25;

    this.nextWeatherStepSec = 10.5 * 3600;
    this.nextTargetRollSec = 13.5 * 3600;

    this.lastAnomalyDay = 1;
    this.dailyTempAnomaly = 0;
    this.targetDailyAnomaly = 0;

    this.storms = {
      normal: this.scheduleNextStorm(false, 8 * 3600),
      extreme: this.scheduleNextStorm(true, 8 * 3600),
    };
  }

  get totalGameHours() { return this.totalGameSeconds / 3600; }
  get day() { return Math.floor(this.totalGameHours / 24) + 1; }
  get hourOfDay() { return this.totalGameHours % 24; }
  get year() { return Math.floor((this.day - 1) / (CONFIG.DAYS_PER_YEAR || 120)) + 1; }
  get dayInSubseason() { return ((this.day - 1) % (CONFIG.DAYS_PER_SEASON || 10)) + 1; }

  getSeason() {
    const seasons = REGISTRY.list('seasons');
    if (seasons.length === 0) {
      return { id: 'late_spring', name: 'Поздняя весна', seasonGroup: 'spring', sunrise: 4.33, sunset: 20.58, baseTemp: 13.5, amp: 5.5, precipType: 'rain' };
    }
    const daysPerSub = Math.max(1, CONFIG.DAYS_PER_SEASON || 10);
    return seasons[Math.floor((this.day - 1) / daysPerSub) % seasons.length];
  }

  getNextSeason() {
    const seasons = REGISTRY.list('seasons');
    if (seasons.length === 0) return this.getSeason();
    const daysPerSub = Math.max(1, CONFIG.DAYS_PER_SEASON || 10);
    return seasons[(Math.floor((this.day - 1) / daysPerSub) + 1) % seasons.length];
  }

  getSkyInfo() {
    return REGISTRY.get('skyTypes', this.skyKey)
      || REGISTRY.list('skyTypes')[0]
      || { id: 'clear', label: 'Ясно', cloudCover: 0, rainLevel: 0, isRainCloud: false, lightMult: 1, humidity: 0.3, tempDelta: 0 };
  }

  getWindInfo() {
    return REGISTRY.get('windLevels', this.windId)
      || REGISTRY.list('windLevels')[this.windLevel]
      || { id: 'calm', level: 0, label: 'Штиль', glyph: '------|', minMs: 0, maxMs: 1, tempDelta: 0, envMult: 1, movePenalty: 0 };
  }

  getEffectiveWind(minWindMs = 0) {
    const baseMs = this.windSpeedMs || 0;
    const minMs = Math.max(0, Math.min(26.0, Number(minWindMs) || 0));
    const effMs = Number(Math.min(26.0, Math.max(baseMs, minMs)).toFixed(1));
    if (effMs <= baseMs + 0.05) return { speedMs: effMs, info: this.getWindInfo() };
    const lvl = effMs >= 17.5 ? 4 : effMs >= 10.5 ? 3 : effMs >= 5.0 ? 2 : effMs >= 2.0 ? 1 : 0;
    const id = WIND_ORDER[lvl] || 'storm';
    const info = REGISTRY.get('windLevels', id) || REGISTRY.list('windLevels')[lvl] || this.getWindInfo();
    return { speedMs: effMs, info };
  }

  isSkyHiddenByClouds() { return this.getSkyInfo().cloudCover >= 0.99; }

  getFormattedClock() {
    const h = Math.floor(this.hourOfDay);
    const m = Math.floor((this.hourOfDay - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  getSunAltitude() {
    const s = this.getSeason(), h = this.hourOfDay;
    const noon = (s.sunrise + s.sunset) / 2;
    const halfDay = Math.max(0.5, (s.sunset - s.sunrise) / 2);
    const halfNight = Math.max(0.5, 12 - halfDay);
    const distFromNoon = Math.abs(h - noon);
    if (distFromNoon <= halfDay) return Math.cos((distFromNoon / halfDay) * (Math.PI / 2));
    return -Math.cos((Math.min(24 - distFromNoon, 12) / halfNight) * (Math.PI / 2));
  }

  getMoonPhase() { return ((this.totalGameHours / 24) % 28) / 28; }
  getMoonIllumination() { return 0.5 * (1 - Math.cos(this.getMoonPhase() * Math.PI * 2)); }
  getMoonHour() { return (this.hourOfDay - this.getMoonPhase() * 24 + 24) % 24; }
  getMoonAltitude() { return Math.sin(((this.getMoonHour() - 6) / 24) * Math.PI * 2); }

  getSkyLightLevel() {
    const sky = this.getSkyInfo();
    const sunAlt = this.getSunAltitude(), moonAlt = this.getMoonAltitude(), moonLum = this.getMoonIllumination();
    const lightMult = sky.lightMult ?? (1 - sky.cloudCover * 0.35 - sky.rainLevel * 0.05);
    const sunRaw = sunAlt > -0.10 ? Math.min(1, Math.pow(Math.max(0, (sunAlt + 0.10) / 1.10), 0.72)) : 0;
    const L = CONFIG.LIGHT || { MOON_FULL_MAX_LIGHT: 0.18, MOON_NEW_MIN_LIGHT: 0.02 };
    const moonMax = L.MOON_NEW_MIN_LIGHT + (L.MOON_FULL_MAX_LIGHT - L.MOON_NEW_MIN_LIGHT) * moonLum;
    const moonLight = moonAlt > 0 ? moonAlt * moonMax * lightMult : 0;
    return Number(Math.max(0, Math.min(1, sunRaw * lightMult + moonLight)).toFixed(3));
  }

  scheduleNextStorm(isExtreme, fromGameSec) {
    const cfg = isExtreme ? STORM_CONFIG.EXTREME_BIOME : STORM_CONFIG.NORMAL_BIOME;
    const seasonDays = (CONFIG.DAYS_PER_SEASON || 10) * (CONFIG.SUBSEASONS_PER_SEASON || 3);
    const avgGapDays = isExtreme ? randRange(7, 14) : randRange(22, 42);
    const startSec = fromGameSec + Math.min(seasonDays * 1.4, avgGapDays) * 24 * 3600;
    const durHours = randRange(cfg.durationHours[0], cfg.durationHours[1]);
    return {
      startSec, endSec: startSec + durHours * 3600, durHours: Math.round(durHours),
      coldDrop: isExtreme ? randRange(cfg.coldDropRangeC[0], cfg.coldDropRangeC[1]) : cfg.coldDropC,
      heatBoost: isExtreme ? randRange(cfg.heatBoostRangeC[0], cfg.heatBoostRangeC[1]) : cfg.heatBoostC,
    };
  }

  getStormState(isExtreme = false) {
    const st = this.storms[isExtreme ? 'extreme' : 'normal'];
    const now = this.totalGameSeconds, rampSec = 3 * 3600;
    if (now >= st.startSec && now <= st.endSec) {
      let intensity = 1, phase = 'peak';
      if (now < st.startSec + rampSec) { intensity = (now - st.startSec) / rampSec; phase = 'ramping'; }
      else if (now > st.endSec - rampSec) { intensity = Math.max(0, (st.endSec - now) / rampSec); phase = 'subsiding'; }
      return { active: true, phase, intensity: Number(intensity.toFixed(2)), hoursUntilStart: 0, hoursRemaining: Number(((st.endSec - now) / 3600).toFixed(1)), coldDrop: st.coldDrop * intensity, heatBoost: st.heatBoost * intensity };
    }
    const hrsUntil = Math.max(0, (st.startSec - now) / 3600);
    return { active: false, phase: hrsUntil <= STORM_CONFIG.FORECAST_LEAD_HOURS ? 'approaching' : 'none', intensity: 0, hoursUntilStart: Number(hrsUntil.toFixed(1)), hoursRemaining: 0, coldDrop: 0, heatBoost: 0 };
  }

  isStormActive(isExtreme = false) { return this.getStormState(isExtreme).active; }

  getWeatherForecast(isExtreme = false) {
    const storm = this.getStormState(isExtreme);
    return {
      stormActive: storm.active,
      stormWarning: !storm.active && storm.hoursUntilStart <= STORM_CONFIG.FORECAST_LEAD_HOURS,
      hoursUntilStorm: storm.hoursUntilStart,
      stormHoursRemaining: storm.hoursRemaining,
      nextSkyLabel: REGISTRY.get('skyTypes', SKY_ORDER[this.targetSkyIdx])?.label || this.getSkyInfo().label,
      nextWindLabel: REGISTRY.get('windLevels', WIND_ORDER[this.targetWindLevel])?.label || this.getWindInfo().label,
      hoursToNextStep: Math.max(0.5, Number(((this.nextWeatherStepSec - this.totalGameSeconds) / 3600).toFixed(1))),
    };
  }

  getHumidity(biomeHumidity = 0.5) {
    const skyHum = this.getSkyInfo().humidity ?? 0.45;
    return Number(Math.max(0, Math.min(1, biomeHumidity * 0.65 + skyHum * 0.35)).toFixed(2));
  }

  getAmbientTemp(biomeTempOffset = 0, isExtreme = false) {
    const s = this.getSeason(), nextS = this.getNextSeason();
    const daysPerSub = Math.max(1, CONFIG.DAYS_PER_SEASON || 10);
    const blend = Math.max(0, (this.dayInSubseason - (daysPerSub - 2)) / 3);
    const baseTemp = s.baseTemp + (nextS.baseTemp - s.baseTemp) * blend;
    const amp = s.amp + (nextS.amp - s.amp) * blend;

    const sky = this.getSkyInfo(), wind = this.getWindInfo();
    const rad = ((this.hourOfDay - 9) / 24) * Math.PI * 2;
    let temp = baseTemp + Math.sin(rad) * amp + this.dailyTempAnomaly + sky.tempDelta + wind.tempDelta + biomeTempOffset;

    const storm = this.getStormState(isExtreme);
    if (storm.active) temp += biomeTempOffset >= 15 ? storm.heatBoost : storm.coldDrop;
    return Math.max(-150, Math.min(800, temp));
  }

  startTask({ title, gameSeconds, kind = 'generic', onProgress, onComplete, onInterrupt }) {
    const targetRealSec = Math.min(CONFIG.REAL_TASK_CAP_SEC, Math.max(1.2, gameSeconds / 360));
    this.activeTask = {
      title,
      kind,
      totalGameSec: gameSeconds,
      elapsedGameSec: 0,
      gameSecPerRealSec: gameSeconds / targetRealSec,
      realSpeedMult: 1.0,
      seenDebuffs: null,
      onProgress: onProgress || null,
      onComplete: onComplete || null,
      onInterrupt: onInterrupt || null,
    };
  }

  cancelTask(reason = null) {
    if (!this.activeTask) return;
    const cb = this.activeTask.onInterrupt;
    this.activeTask = null;
    if (cb && reason) cb(reason);
  }

  pickNextWeatherTargets() {
    const pickedSky = weightedPick(REGISTRY.list('skyTypes'));
    if (pickedSky) { const idx = SKY_ORDER.indexOf(pickedSky.id); if (idx !== -1) this.targetSkyIdx = idx; }
    const pickedWind = weightedPick(REGISTRY.list('windLevels'));
    if (pickedWind) this.targetWindLevel = Math.min(3, pickedWind.level);
  }

  stepWeatherSmoothly() {
    const storm = this.getStormState(false);
    const goalSky = storm.active ? 5 : this.targetSkyIdx;
    const goalWind = storm.active ? 4 : this.targetWindLevel;
    if (this.skyIdx < goalSky) this.skyIdx += 1;
    else if (this.skyIdx > goalSky) this.skyIdx -= 1;
    if (this.windLevel < goalWind) this.windLevel += 1;
    else if (this.windLevel > goalWind) this.windLevel -= 1;

    this.skyKey = SKY_ORDER[this.skyIdx] || 'partly';
    this.windId = WIND_ORDER[this.windLevel] || 'light';
    const wInfo = this.getWindInfo();
    this.windSpeedMs = Number(randRange(wInfo.minMs, wInfo.maxMs).toFixed(1));
    this.windAngleRad = (this.windAngleRad + (Math.random() - 0.5) * 0.9 + Math.PI * 2) % (Math.PI * 2);
  }

  update(realDt) {
    let gameDt = realDt * CONFIG.GAME_TIME_SCALE * (this.creativeTimeMult ?? 1);
    if (this.activeTask) {
      const task = this.activeTask;
      const speedMult = task.realSpeedMult ?? 1.0;
      gameDt = realDt * task.gameSecPerRealSec * speedMult;
      task.elapsedGameSec += gameDt;
      const pct = Math.min(1, task.elapsedGameSec / Math.max(1, task.totalGameSec));
      if (task.onProgress) task.onProgress(pct);
      // Если onProgress отменил или заменил задачу — безопасно завершаем кадр без ошибки
      if (this.activeTask !== task) {
        this.totalGameSeconds += gameDt;
        return gameDt;
      }
      if (task.elapsedGameSec >= task.totalGameSec) {
        const excess = task.elapsedGameSec - task.totalGameSec;
        gameDt -= excess;
        const done = task.onComplete;
        this.activeTask = null;
        this.totalGameSeconds += gameDt;
        if (done) done();
        return gameDt;
      }
    }

    return this.advanceHeadless(gameDt);
  }

  advanceHeadless(gameDt) {
    this.totalGameSeconds += gameDt;
    if (this.day !== this.lastAnomalyDay) {
      this.lastAnomalyDay = this.day;
      const s = this.getSeason();
      const extraFrost = (s.frostMin && Math.random() < 0.25) ? -6.5 : 0;
      this.targetDailyAnomaly = Number((randRange(-3.2, 3.2) + extraFrost).toFixed(1));
    }
    this.dailyTempAnomaly += (this.targetDailyAnomaly - this.dailyTempAnomaly) * (1 - Math.exp(-(gameDt / (6 * 3600))));

    for (const key of ['normal', 'extreme']) {
      if (this.totalGameSeconds > this.storms[key].endSec + 3600) {
        this.storms[key] = this.scheduleNextStorm(key === 'extreme', this.totalGameSeconds);
      }
    }
    if (this.totalGameSeconds >= this.nextTargetRollSec) {
      this.nextTargetRollSec = this.totalGameSeconds + randRange(4, 7) * 3600;
      this.pickNextWeatherTargets();
    }
    if (this.totalGameSeconds >= this.nextWeatherStepSec) {
      this.nextWeatherStepSec = this.totalGameSeconds + randRange(1.5, 2.5) * 3600;
      this.stepWeatherSmoothly();
    }
    return gameDt;
  }
}