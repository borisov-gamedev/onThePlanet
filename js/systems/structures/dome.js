import { REGISTRY } from '../../registry.js';
import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../../data/structures.js';
import { STRUCT_IDS, angleDiff } from './shared.js';

export const DOME_RADIUS_PRESETS = [
  { r: 3.0, label: 'Малый (R = 3.0 м)', scale: 1.0 },
  { r: 5.0, label: 'Средний (R = 5.0 м)', scale: 2.78 },
  { r: 7.0, label: 'Большой (R = 7.0 м)', scale: 5.44 },
];

export function clampDomeRadius(r) {
  const D = CONFIG.DOME || { MIN_RADIUS_M: 3.0, MAX_RADIUS_M: 8.0, RADIUS_STEP_M: 0.2, DEFAULT_RADIUS_M: 4.0 };
  const clamped = Math.max(D.MIN_RADIUS_M, Math.min(D.MAX_RADIUS_M, Number.isFinite(Number(r)) ? Number(r) : D.DEFAULT_RADIUS_M));
  const snapped = Math.round((clamped - D.MIN_RADIUS_M) / D.RADIUS_STEP_M) * D.RADIUS_STEP_M + D.MIN_RADIUS_M;
  return Number(Math.max(D.MIN_RADIUS_M, Math.min(D.MAX_RADIUS_M, snapped)).toFixed(1));
}

export const isDomeKind = (kind) => kind === 'dome' || kind === 'composite_dome';

export function getDomeAreaStats(radius, kind = 'dome') {
  const r = clampDomeRadius(radius), baseR = CONFIG.DOME?.BASE_AREA_RADIUS_M || 3.0;
  const areaScale = (r * r) / (baseR * baseR), domeDef = REGISTRY.get('structures', isDomeKind(kind) ? kind : 'dome');
  const steps = (domeDef?.steps || []).map(s => {
    const def = CATALOG[s.id], disc = def && (def.unit === 'шт' || def.unit === 'м');
    return { id: s.id, amount: disc ? Math.max(1, Math.round(s.amount * areaScale)) : Number(Math.max(0.1, s.amount * areaScale).toFixed(1)) };
  });
  return { radius: r, area: Number((Math.PI * r * r).toFixed(1)), areaScale: Number(areaScale.toFixed(3)), steps, buildMinutes: Math.max(20, Math.round((domeDef?.buildMinutes || 65) * areaScale)) };
}

export const getDomeTerminalPos = (dome) => ({ x: dome.x, y: dome.y - Math.max(0.6, dome.radius - 0.55) });
export const getSocketWorldPos = (dome, socket) => ({ x: dome.x + Math.cos(socket.angle) * dome.radius, y: dome.y + Math.sin(socket.angle) * dome.radius });
export const getWallModuleWorldPos = (dome, mod) => ({ x: dome.x + Math.cos(mod.angle) * dome.radius, y: dome.y + Math.sin(mod.angle) * dome.radius });

export const AIRLOCK_UPGRADES = {
  build:  { key: 'build',  name: 'Сенцы (шлюз-коридор)', ingredients: { iron_ingot: 2.5, chitin: 0.8, spider_silk: 0.4 }, minutes: 20, desc: 'Двойной короткий коридор (внешняя + внутренняя дверь). Автоматически не даёт открываться обеим дверям сразу — снижает утечку среды на 97%!' },
  filter: { key: 'filter', name: 'Фильтр шлюза',         ingredients: { airlock_mod_filter: 1 },                          minutes: 6,  desc: 'Очищает воздух в шлюзе от пыли, токсинов и кислоты (крафтится «Модуль шлюза: Фильтр»).' },
  ac:     { key: 'ac',     name: 'Кондиционер шлюза',    ingredients: { airlock_mod_ac: 1 },                              minutes: 8,  desc: 'Выравнивает температуру в шлюзе (3 EU/с; крафтится «Модуль шлюза: Кондиционер»).' },
  washer: { key: 'washer', name: 'Омыватель шлюза',      ingredients: { airlock_mod_washer: 1 },                          minutes: 8,  desc: 'Смывает радиационную пыль при проходе через шлюз (крафтится «Модуль шлюза: Омыватель»).' },
};

export function syncDomeDoors(dome) {
  if (!dome) return [];
  const ents = dome.entrances || [Math.PI / 2];
  if (!Array.isArray(dome.doors)) dome.doors = [];
  while (dome.doors.length < ents.length) {
    const i = dome.doors.length;
    dome.doors.push({
      id: `door_${dome.id}_${i}`, angle: ents[i], auto: true, open: false, manualOpen: false,
      openFrac: 0, openSec: 0, airlockBuilt: false, airlockOuterOpen: false, airlockManualOuterOpen: false,
      airlockHasFilter: false, airlockFilterIntegrity: 0, airlockHasAc: false, airlockAcOn: true,
      airlockHasWasher: false, airlockWashWaterL: 0, washCooldownSec: 0,
    });
  }
  if (dome.doors.length > ents.length) dome.doors.length = ents.length;
  for (let i = 0; i < ents.length; i++) dome.doors[i].angle = ents[i];
  return dome.doors;
}

export const getDomeDoorWorldPos = (dome, ang, offsetM = 0) => ({
  x: dome.x + Math.cos(ang) * (dome.radius + offsetM),
  y: dome.y + Math.sin(ang) * (dome.radius + offsetM),
});

export function getDomeUpgradeDef(dome, upgradeKey) {
  const key = upgradeKey === 'wall_wiring' ? 'add_socket' : upgradeKey;
  const D = CONFIG.DOME || { MAX_ENTRANCES: 4, MAX_SOCKETS: 8, MAX_WALL_MODULES: 6 }, maxSolar = Math.max(2, Math.floor(dome.radius));
  const sc = dome.sockets?.length || 0, ec = dome.entrances?.length || 1, wm = dome.wallModules || [];
  const mc = wm.length, maxWm = D.MAX_WALL_MODULES || 6;
  const defs = {
    add_socket:      { key: 'add_socket',      name: 'Розетка в стену',    iconKey: 'dome_mod_socket',  minutes: 8,  available: sc < D.MAX_SOCKETS, removable: sc > 0, ingredients: { dome_mod_socket: 1 }, desc: `Проходная розетка (${sc}/${D.MAX_SOCKETS}). Требует крафтовый модуль купола.` },
    add_entrance:    { key: 'add_entrance',    name: 'Вход-шлюз',          iconKey: 's_dome',           minutes: 25, available: ec < D.MAX_ENTRANCES, removable: ec > 1, ingredients: { iron_ingot: 2.0, stone: 1.5 }, desc: `Доп. дверь в стене (${ec}/${D.MAX_ENTRANCES}).` },
    roof_solar:      { key: 'roof_solar',      name: 'Солн. панель крыши', iconKey: 'dome_mod_solar',   minutes: 12, available: (dome.roofSolarCount || 0) < maxSolar, removable: (dome.roofSolarCount || 0) > 0, ingredients: { dome_mod_solar: 1 }, desc: `+${CONFIG.ENERGY.ROOF_SOLAR_MAX_EU} EU/с днём (${dome.roofSolarCount || 0}/${maxSolar}).` },
    roof_funnel:     { key: 'roof_funnel',     name: 'Воронка крыши',      iconKey: 'dome_mod_funnel',  minutes: 15, available: !dome.hasRoofFunnel, removable: Boolean(dome.hasRoofFunnel), ingredients: { dome_mod_funnel: 1 }, desc: 'Сбор дождевой воды в бак 200 л.' },
    ventilation:     { key: 'ventilation',     name: 'Вентиляция',         iconKey: 'dome_mod_vent',    minutes: 12, available: !dome.hasVentilation, removable: Boolean(dome.hasVentilation), ingredients: { dome_mod_vent: 1 }, desc: `Вентиляция (${CONFIG.ENERGY.DOME_VENT_EU} EU/с) под сменный фильтр.` },
    air_conditioner: { key: 'air_conditioner', name: 'Кондиционер',        iconKey: 'dome_mod_ac',      minutes: 12, blueprintId: 'bp_dome_hvac', available: mc < maxWm, removable: wm.some(m => m.kind === 'air_conditioner'), ingredients: { dome_mod_ac: 1 }, desc: 'Настенный модуль (охлаждение/обогрев). С хладагентом — 0.5 EU/с!' },
    wall_stove:      { key: 'wall_stove',      name: 'Буржуйка',           iconKey: 'dome_mod_stove',   minutes: 12, blueprintId: 'bp_dome_hvac', available: mc < maxWm, removable: wm.some(m => m.kind === 'wall_stove'), ingredients: { dome_mod_stove: 1 }, desc: 'Встраиваемая печка на стене (0 EU): дрова, щепки, уголь или топливо.' },
    heat_generator:  { key: 'heat_generator',  name: 'Теплогенератор',     iconKey: 'dome_mod_heater',  minutes: 15, blueprintId: 'bp_dome_hvac', available: mc < maxWm, removable: wm.some(m => m.kind === 'heat_generator'), ingredients: { dome_mod_heater: 1 }, desc: 'Мощный настенный обогреватель (0 EU, расход топлива ×0.55).' },
  };
  return defs[key] || null;
}

export const domeMethods = {
  findSocketById(socketId) {
    for (const s of this.structures) if (isDomeKind(s.kind) && s.built) { const sk = (s.sockets || []).find(x => x.id === socketId); if (sk) return { dome: s, socket: sk }; }
    return null;
  },

  findWallModuleById(modId) {
    for (const s of this.structures) if (isDomeKind(s.kind) && s.built) { const wm = (s.wallModules || []).find(x => x.id === modId); if (wm) return { dome: s, module: wm }; }
    return null;
  },

  getDomeModuleClimateInfo(dome, ambientTemp = 20) {
    const mods = dome?.wallModules || [];
    const baseR = CONFIG.DOME?.BASE_AREA_RADIUS_M || 3.0;
    const areaScale = (dome.radius * dome.radius) / (baseR * baseR);
    const insulMult = dome.kind === 'composite_dome' ? 0.25 : 1.0;
    let acDemandEu = 0, hasActiveCooler = false, hasActiveHeater = false, targetTemp = dome.targetTemp ?? 21;
    for (const m of mods) {
      m.activeNow = false; m.demandEu = 0;
      const tT = m.targetTemp ?? targetTemp;
      if (m.kind === 'air_conditioner' && m.enabled !== false) {
        const mode = m.mode || 'auto';
        const dT = tT - ambientTemp;
        const wantCool = (mode === 'auto' || mode === 'cool') && dT < -0.2;
        const wantHeat = (mode === 'auto' || mode === 'heat') && dT > 0.2;
        if (wantCool || wantHeat) {
          const hasCoolant = (m.coolantKg || 0) > 0.01;
          m.demandEu = hasCoolant ? 0.5 : Number((0.65 * areaScale * Math.abs(dT) * 1.4 * insulMult).toFixed(1));
          acDemandEu += m.demandEu;
          if (dome.powered) {
            m.activeNow = true;
            if (wantCool) hasActiveCooler = true;
            if (wantHeat) hasActiveHeater = true;
            targetTemp = tT;
          }
        }
      } else if (m.kind === 'wall_stove' && m.lit && (m.fuelKg || 0) > 0.01) {
        if (ambientTemp < tT - 0.2) { m.activeNow = true; hasActiveHeater = true; targetTemp = Math.max(ambientTemp, tT); }
      } else if (m.kind === 'heat_generator' && m.lit && (m.fuelKg || 0) > 0.01) {
        if (ambientTemp < tT - 0.2) { m.activeNow = true; hasActiveHeater = true; targetTemp = Math.max(ambientTemp, tT); }
      }
    }
    const overrideTemp = (hasActiveCooler || hasActiveHeater) ? targetTemp : null;
    return { overrideTemp, acDemandEu: Number(acDemandEu.toFixed(1)), hasActiveCooler, hasActiveHeater };
  },

  pickNextWallAngle(dome, candidates) {
    const occ = [...(dome.entrances || []), ...((dome.sockets || []).map(sk => sk.angle)), ...((dome.wallModules || []).map(m => m.angle))];
    for (const ang of candidates) if (!occ.some(o => angleDiff(ang, o) < 0.32)) return ang;
    let best = 0, bestD = -1;
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2 - Math.PI, md = occ.length ? Math.min(...occ.map(o => angleDiff(a, o))) : Math.PI; if (md > bestD) { bestD = md; best = a; } }
    return best;
  },

  applyDomeUpgrade(dome, upgradeKey, opts = {}) {
    const u = getDomeUpgradeDef(dome, upgradeKey);
    if (!u?.available) return null;
    let tag = u.key, createdSocket = null;
    if (u.key === 'add_socket') {
      dome.sockets = dome.sockets || [];
      const ang = Number.isFinite(opts.angle) ? opts.angle : this.pickNextWallAngle(dome, [-Math.PI / 2 + 0.42, -Math.PI / 2 - 0.42, 0, Math.PI, Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4]);
      createdSocket = { id: `sock_${STRUCT_IDS.socket++}`, domeId: dome.id, angle: ang, label: `Розетка ${dome.sockets.length + 1}`, powered: false, gridStats: null };
      dome.sockets.push(createdSocket); tag = createdSocket.id;
    } else if (['air_conditioner', 'wall_stove', 'heat_generator'].includes(u.key)) {
      dome.wallModules = dome.wallModules || [];
      const ang = Number.isFinite(opts.angle) ? opts.angle : this.pickNextWallAngle(dome, [0, Math.PI, -Math.PI / 4, 3 * Math.PI / 4, Math.PI / 4, -3 * Math.PI / 4]);
      const mod = {
        id: `wm_${STRUCT_IDS.wallMod++}`, domeId: dome.id, kind: u.key, label: u.name, angle: ang,
        targetTemp: dome.targetTemp ?? 21, enabled: true, mode: 'auto', coolantKg: 0,
        lit: false, fuelKg: 0, fuelType: u.key === 'heat_generator' ? 'biofuel' : 'wood',
        activeNow: false, demandEu: 0,
      };
      dome.wallModules.push(mod); tag = mod.id;
    } else if (u.key === 'add_entrance') dome.entrances.push(this.pickNextWallAngle(dome, [Math.PI / 2, -Math.PI / 2, 0, Math.PI]));
    else if (u.key === 'roof_solar') dome.roofSolarCount = (dome.roofSolarCount || 0) + 1;
    else if (u.key === 'roof_funnel') dome.hasRoofFunnel = true;
    else if (u.key === 'ventilation') dome.hasVentilation = true;
    for (const [id, amount] of Object.entries(u.ingredients)) dome.invested.push({ id, amount, tag });
    return { key: u.key, socket: createdSocket };
  },

  removeDomeUpgrade(dome, upgradeKey, { socketId = null, inventory, world, currentGameHour, powerGrid } = {}) {
    const u = getDomeUpgradeDef(dome, upgradeKey);
    if (!u?.removable) return null;
    let tag = u.key;
    if (u.key === 'add_socket') {
      const idx = socketId ? (dome.sockets || []).findIndex(s => s.id === socketId) : (dome.sockets?.length || 0) - 1;
      if (idx < 0) return null;
      const [rem] = dome.sockets.splice(idx, 1); tag = rem.id;
      if (powerGrid) powerGrid.removeCablesForEndpoint(rem.id, inventory, world, currentGameHour, getSocketWorldPos(dome, rem));
    } else if (['air_conditioner', 'wall_stove', 'heat_generator'].includes(u.key)) {
      const arr = dome.wallModules || [];
      const idx = socketId ? arr.findIndex(m => m.id === socketId) : arr.findIndex(m => m.kind === u.key);
      if (idx < 0) return null;
      const [rem] = arr.splice(idx, 1); tag = rem.id;
      if (inventory && rem.coolantKg > 0.05) inventory.addItem('coolant', Number(rem.coolantKg.toFixed(2)));
      if (inventory && rem.fuelKg > 0.05 && rem.fuelType) inventory.addItem(rem.fuelType, Number(rem.fuelKg.toFixed(2)));
    } else if (u.key === 'add_entrance') { if ((dome.entrances?.length || 1) <= 1) return null; dome.entrances.pop(); }
    else if (u.key === 'roof_solar') { if ((dome.roofSolarCount || 0) <= 0) return null; dome.roofSolarCount -= 1; }
    else if (u.key === 'roof_funnel') { dome.hasRoofFunnel = false; dome.waterLiters = 0; dome.waterType = 'none'; }
    else if (u.key === 'ventilation') { dome.hasVentilation = false; dome.ventOn = false; dome.filterIntegrity = 0; }
    const refunded = [];
    for (const [id, amt] of Object.entries(u.ingredients)) {
      const i = dome.invested.findIndex(e => e.tag === tag && e.id === id);
      if (i !== -1) dome.invested.splice(i, 1);
      const c = CATALOG[id], back = (c && (c.unit === 'шт' || c.unit === 'м')) ? Math.max(1, Math.floor(amt * 0.8)) : Number((amt * 0.8).toFixed(2));
      if (back > 0 && inventory) { if (!inventory.addItem(id, back)) world?.addLootDrop({ x: dome.x, y: dome.y, kind: 'loose', entries: [{ id, amount: back }], createdHour: currentGameHour }); refunded.push({ id, amount: back }); }
    }
    return { key: u.key, refunded };
  },

  placeTunnelProjection(domeA, domeB) {
    if (!domeA?.built || !domeB?.built || !isDomeKind(domeA.kind) || !isDomeKind(domeB.kind) || domeA.id === domeB.id) return { ok: false, error: 'Выберите два разных построенных купола!' };
    if (this.tunnels.some(t => (t.fromDomeId === domeA.id && t.toDomeId === domeB.id) || (t.fromDomeId === domeB.id && t.toDomeId === domeA.id))) return { ok: false, error: 'Эти купола уже соединены тоннелем.' };
    const gapM = Math.hypot(domeB.x - domeA.x, domeB.y - domeA.y) - domeA.radius - domeB.radius;
    if (gapM > 18) return { ok: false, error: `Слишком далеко между стенами (${gapM.toFixed(1)} м, макс. 18 м).` };
    const angA = Math.atan2(domeB.y - domeA.y, domeB.x - domeA.x), angB = angA + Math.PI;
    const ax = domeA.x + Math.cos(angA) * domeA.radius, ay = domeA.y + Math.sin(angA) * domeA.radius;
    const bx = domeB.x + Math.cos(angB) * domeB.radius, by = domeB.y + Math.sin(angB) * domeB.radius;
    const lengthM = Math.max(1.5, Number(Math.hypot(bx - ax, by - ay).toFixed(1)));
    const tunnel = { id: `tun_${STRUCT_IDS.tunnel++}`, fromDomeId: domeA.id, toDomeId: domeB.id, angA, angB, ax, ay, bx, by, lengthM, widthM: 1.6, built: false, needIronKg: Number((lengthM * 0.8).toFixed(1)), needChitinKg: Number((lengthM * 0.3).toFixed(1)), climateOn: true, targetTemp: 21, lightOn: true };
    this.tunnels.push(tunnel);
    return { ok: true, tunnel };
  },

  findTunnelById(id) { return this.tunnels.find(t => t.id === id) || null; },

  buildTunnel(tunnelId, inventory) {
    const t = this.findTunnelById(tunnelId);
    if (!t || t.built) return { ok: false, error: 'Тоннель уже построен.' };
    if (!inventory.consumeIngredients({ iron_ingot: t.needIronKg, chitin: t.needChitinKg })) return { ok: false, error: `Нужно: ${t.needIronKg} кг железа и ${t.needChitinKg} кг хитина.` };
    t.built = true;
    const dA = this.findById(t.fromDomeId), dB = this.findById(t.toDomeId);
    if (dA && !dA.entrances.some(a => angleDiff(a, t.angA) < 0.35)) dA.entrances.push(t.angA);
    if (dB && !dB.entrances.some(a => angleDiff(a, t.angB) < 0.35)) dB.entrances.push(t.angB);
    return { ok: true, tunnel: t };
  },

  removeTunnel(tunnelId, inventory, world, currentGameHour, playerPos) {
    const idx = this.tunnels.findIndex(t => t.id === tunnelId);
    if (idx === -1) return null;
    const t = this.tunnels[idx];
    if (t.built && inventory) {
      for (const [id, amt] of [['iron_ingot', Number((t.needIronKg * 0.8).toFixed(1))], ['chitin', Number((t.needChitinKg * 0.8).toFixed(1))]]) {
        if (amt > 0.05 && !inventory.addItem(id, amt)) world?.addLootDrop({ x: playerPos.x, y: playerPos.y, kind: 'loose', entries: [{ id, amount: amt }], createdHour: currentGameHour });
      }
    }
    this.tunnels.splice(idx, 1);
    return t;
  },

  getTunnelContaining(x, y) {
    for (const t of this.tunnels) {
      if (!t.built) continue;
      const ex = t.bx - t.ax, ey = t.by - t.ay, proj = ((x - t.ax) * ex + (y - t.ay) * ey) / (ex * ex + ey * ey || 1);
      if (proj < -0.08 || proj > 1.08) continue;
      const cx = t.ax + ex * Math.max(0, Math.min(1, proj)), cy = t.ay + ey * Math.max(0, Math.min(1, proj));
      if (Math.hypot(x - cx, y - cy) <= t.widthM * 0.5 + 0.15) return t;
    }
    return null;
  },

  getDomeContaining(x, y) { for (const s of this.structures) if (s.built && isDomeKind(s.kind) && Math.hypot(x - s.x, y - s.y) <= s.radius - 0.15) return s; return null; },

  isDoorLinkedToTunnel(dome, ang) {
    for (const t of (this.tunnels || [])) {
      if (!t.built) continue;
      if (t.fromDomeId === dome.id && angleDiff(t.angA, ang) < 0.36) return t;
      if (t.toDomeId === dome.id && angleDiff(t.angB, ang) < 0.36) return t;
    }
    return null;
  },

  updateDomeDoorsAndClimate(dome, gameDt, realDt, player, world, time, ambientTemp, sample = {}) {
    const doors = syncDomeDoors(dome);
    const goalBaseT = dome.powered && (dome.climateOn || dome.wallModules?.some(m => m.activeNow))
      ? (this.getDomeModuleClimateInfo(dome, ambientTemp).overrideTemp ?? dome.targetTemp ?? 21)
      : Math.max(12, Math.min(34, ambientTemp));

    if (typeof dome.interiorTemp !== 'number' || !Number.isFinite(dome.interiorTemp)) dome.interiorTemp = goalBaseT;
    dome.interiorDust = dome.interiorDust || 0;
    dome.interiorTox = dome.interiorTox || 0;
    dome.interiorAcid = dome.interiorAcid || 0;
    dome.interiorRad = dome.interiorRad || 0;

    const dtEff = Math.min(2.5, Math.max(realDt, gameDt / Math.max(1, CONFIG.GAME_TIME_SCALE || 12)));
    const gameHours = gameDt / 3600;
    let totalLeak = 0, anyOpenOutside = false, maxOpenSec = 0;

    for (const d of doors) {
      d.washCooldownSec = Math.max(0, (d.washCooldownSec || 0) - dtEff);
      const tun = this.isDoorLinkedToTunnel(dome, d.angle);
      const inPos = getDomeDoorWorldPos(dome, d.angle, 0);
      const outPos = getDomeDoorWorldPos(dome, d.angle, 1.55);
      const midPos = getDomeDoorWorldPos(dome, d.angle, 0.78);

      const pValid = Boolean(player && player.alive && !player.isHidingInTent && !player.isInCryoPod);
      const dIn = pValid ? Math.hypot(player.x - inPos.x, player.y - inPos.y) : 99;
      const dOut = pValid ? Math.hypot(player.x - outPos.x, player.y - outPos.y) : 99;
      const dMid = pValid ? Math.hypot(player.x - midPos.x, player.y - midPos.y) : 99;
      const pDistC = pValid ? Math.hypot(player.x - dome.x, player.y - dome.y) : 99;

      if (d.airlockBuilt && !tun) {
        if (d.auto) {
          const wantIn = pDistC < dome.radius + 0.15 && dIn <= 1.25;
          const wantOut = pDistC > dome.radius + 1.3 && dOut <= 1.25;
          d.open = Boolean(d.manualOpen || wantIn);
          d.airlockOuterOpen = Boolean(d.airlockManualOuterOpen || (wantOut && !d.open));
        } else {
          d.open = Boolean(d.manualOpen);
          d.airlockOuterOpen = Boolean(d.airlockManualOuterOpen);
        }
        if (pValid && dMid <= 0.95 && d.airlockHasWasher && (d.airlockWashWaterL || 0) >= 0.8 && d.washCooldownSec <= 0) {
          const hasDust = Object.entries(player.inventory?.slots || {}).some(([sid, o]) => o && (o.radLevel || 0) > 0.05 && ['head','respirator','outerwear','armor','backpack'].includes(sid));
          if (player.radiation > 0.5 || hasDust) {
            d.airlockWashWaterL = Math.max(0, Number((d.airlockWashWaterL - 0.8).toFixed(2)));
            player.radiation = Math.max(0, Number((player.radiation - 18).toFixed(1)));
            for (const sid of ['head','respirator','outerwear','armor','backpack']) {
              const eq = player.inventory?.slots?.[sid];
              if (eq?.radLevel) { eq.radLevel = Number(Math.max(0, eq.radLevel - 1.2).toFixed(2)); if (eq.radLevel <= 0.05) delete eq.radLevel; }
            }
            d.washCooldownSec = 8.0;
          }
        }
        const bothOpen = d.open && d.airlockOuterOpen;
        if (d.open || d.airlockOuterOpen) {
          d.openSec = (d.openSec || 0) + dtEff;
          const durBoost = 1 + Math.min(3.0, d.openSec / 12);
          let leak = bothOpen ? 0.52 * durBoost : 0.03 * durBoost;
          if (d.airlockHasFilter && (d.airlockFilterIntegrity || 0) > 0.05) {
            const haz = (sample.dustLevel || 0) + (sample.toxLevel || 0) + (sample.acidLevel || 0);
            if (haz > 0.05 && gameHours > 0) d.airlockFilterIntegrity = Math.max(0, Number((d.airlockFilterIntegrity - Math.max(0.5, haz * 1.4) * gameHours).toFixed(2)));
          }
          totalLeak += leak;
          if (bothOpen) { anyOpenOutside = true; maxOpenSec = Math.max(maxOpenSec, d.openSec); }
        } else {
          d.openSec = 0;
        }
        d.openFrac = d.open || d.airlockOuterOpen ? Math.min(1, (d.openFrac || 0) + realDt * 4.5) : Math.max(0, (d.openFrac || 0) - realDt * 4.5);
      } else {
        d.open = d.auto ? Boolean(d.manualOpen || dIn <= 1.35) : Boolean(d.manualOpen);
        d.openFrac = d.open ? Math.min(1, (d.openFrac || 0) + realDt * 4.5) : Math.max(0, (d.openFrac || 0) - realDt * 4.5);
        if (d.open && !tun) {
          d.openSec = (d.openSec || 0) + dtEff;
          anyOpenOutside = true;
          maxOpenSec = Math.max(maxOpenSec, d.openSec);
          const durBoost = 1 + Math.min(4.0, d.openSec / 10);
          totalLeak += 1.0 * durBoost * Math.max(0.3, d.openFrac);
        } else if (d.open && tun) {
          d.openSec = (d.openSec || 0) + dtEff;
          const tGoal = tun.targetTemp ?? 21;
          dome.interiorTemp += (tGoal - dome.interiorTemp) * (1 - Math.exp(-0.04 * dtEff));
        } else {
          d.openSec = 0;
        }
      }
    }

    const acBlocked = doors.some(d => d.airlockBuilt && d.airlockHasAc && d.airlockAcOn !== false && dome.powered && !(d.open && d.airlockOuterOpen));
    const fltBlocked = doors.some(d => d.airlockBuilt && d.airlockHasFilter && (d.airlockFilterIntegrity || 0) > 0.05 && !(d.open && d.airlockOuterOpen));

    const tempLeakFactor = totalLeak * (acBlocked ? 0.15 : 1.0);
    const hazLeakFactor = totalLeak * (fltBlocked ? 0.05 : 1.0);

    // Смешивание температуры: чем дольше открыта дверь, тем сильнее внешний климат заходит внутрь
    if (tempLeakFactor > 0.001) {
      const kOut = 1 - Math.exp(-Math.min(0.85, 0.10 * tempLeakFactor) * dtEff);
      dome.interiorTemp += (ambientTemp - dome.interiorTemp) * kOut;
    }
    const recRate = dome.powered && (dome.climateOn || dome.wallModules?.some(m => m.activeNow)) ? 0.18 : 0.025;
    dome.interiorTemp += (goalBaseT - dome.interiorTemp) * (1 - Math.exp(-recRate * dtEff));
    dome.interiorTemp = Number(dome.interiorTemp.toFixed(2));

    // Проникновение и очистка опасностей среды
    const hasActiveVent = Boolean(dome.powered && dome.hasVentilation && dome.ventOn && (dome.filterIntegrity || 0) > 0.05);
    const cleanRate = hasActiveVent ? 0.25 : 0.04;
    for (const [fKey, sKey] of [['interiorDust','dustLevel'],['interiorTox','toxLevel'],['interiorAcid','acidLevel'],['interiorRad','radLevel']]) {
      const outVal = sample[sKey] || 0;
      if (hazLeakFactor > 0.001 && outVal > dome[fKey]) {
        const kH = 1 - Math.exp(-Math.min(0.75, 0.09 * hazLeakFactor) * dtEff);
        dome[fKey] += (outVal - dome[fKey]) * kH;
      } else if (dome[fKey] > 0) {
        dome[fKey] = Math.max(0, dome[fKey] * Math.exp(-cleanRate * dtEff));
      }
      if (dome[fKey] < 0.01) dome[fKey] = 0;
      dome[fKey] = Number(dome[fKey].toFixed(2));
    }

    dome.airLeakActive = anyOpenOutside;
    dome.airLeakSecs = Number(maxOpenSec.toFixed(1));
  },

  applyAirlockUpgrade(dome, doorIdx, key) {
    const doors = syncDomeDoors(dome), d = doors[doorIdx];
    if (!d) return false;
    if (key === 'build') d.airlockBuilt = true;
    else if (key === 'filter') { d.airlockHasFilter = true; d.airlockFilterIntegrity = 100; }
    else if (key === 'ac') { d.airlockHasAc = true; d.airlockAcOn = true; }
    else if (key === 'washer') { d.airlockHasWasher = true; if ((d.airlockWashWaterL || 0) < 0.1) d.airlockWashWaterL = 0; }
    return true;
  },

  isInStormShield(x, y) {
    for (const s of this.structures) {
      if (s.built && s.kind === 'storm_shield' && s.powered && s.enabled !== false) {
        if (Math.hypot(x - s.x, y - s.y) <= (STRUCTURE_DEFS.storm_shield?.shieldRadiusM || 28)) return s;
      }
    }
    return null;
  },

  isProtectedFromWindAndStorm(x, y, windAngleRad = null) {
    if (this.getDomeContaining(x, y) || this.getTunnelContaining(x, y) || this.isInStormShield(x, y)) return { protected: true, windReduction: 1.0 };
    let bestRed = 0;
    for (const s of this.structures) {
      if (!s.built) continue;
      const def = STRUCTURE_DEFS[s.kind];
      if (!def?.windBlockRadius) continue;
      const r = def.windBlockRadius || 10.0, dx = x - s.x, dy = y - s.y, d = Math.hypot(dx, dy);
      if (d > r) continue;
      if (d <= 2.2 || windAngleRad === null) { bestRed = Math.max(bestRed, def.windReduction || 0.85); continue; }
      const wx = Math.cos(windAngleRad), wy = Math.sin(windAngleRad), wallRad = ((s.rotationDeg || 0) * Math.PI) / 180;
      const cross = Math.abs(-Math.sin(wallRad) * wx + Math.cos(wallRad) * wy);
      if (d <= 2.2 + (r - 2.2) * Math.max(0.15, cross) && ((dx / d) * wx + (dy / d) * wy) >= 0.15) {
        bestRed = Math.max(bestRed, Number(((def.windReduction || 0.85) * Math.max(0.45, cross)).toFixed(2)));
      }
    }
    return { protected: bestRed >= 0.35, windReduction: bestRed };
  },

  getEnvironmentEffectsAt(x, y, ambientTemp, windAngleRad = null) {
    const C = CONFIG.CAMPFIRE, L = CONFIG.LIGHT || { CAMPFIRE_MAX_LIGHT: 0.45, LAMP_MAX_LIGHT: 0.50, UV_LAMP_MAX_LIGHT: 1.00 };
    let tempBonus = 0, lightBonus = 0, standingOnFire = false, overrideTemp = null, inDome = null, airPurified = false, underCanopy = false;
    const windProt = this.isProtectedFromWindAndStorm(x, y, windAngleRad);

    for (const s of this.structures) {
      if (!s.built) continue;
      const def = STRUCTURE_DEFS[s.kind], dist = Math.hypot(x - s.x, y - s.y);
      if ((s.kind === 'campfire' || s.kind === 'furnace') && s.lit && s.fuelKg > 0) {
        if (s.kind === 'campfire' && dist < C.BURN_CONTACT_RADIUS_M) { standingOnFire = true; tempBonus += 26; lightBonus = Math.max(lightBonus, L.CAMPFIRE_MAX_LIGHT); }
        else {
          if (dist <= C.HEAT_RADIUS_M) { const t = 1 - dist / C.HEAT_RADIUS_M; tempBonus += 24 * t * t; }
          if (dist <= C.LIGHT_RADIUS_M) lightBonus = Math.max(lightBonus, Math.min(L.CAMPFIRE_MAX_LIGHT, (1 - dist / C.LIGHT_RADIUS_M) * 0.72));
        }
      } else if (def?.isCanopy) { if (dist <= (def.shelterRadius || s.radius + 0.2)) underCanopy = true; }
      else if (s.kind === 'electric_lamp' && s.lampOn && s.powered && dist <= CONFIG.ENERGY.LAMP_LIGHT_RADIUS_M) lightBonus = Math.max(lightBonus, Math.min(L.LAMP_MAX_LIGHT, (1 - dist / CONFIG.ENERGY.LAMP_LIGHT_RADIUS_M) * 0.85));
      else if (s.kind === 'uv_lamp' && s.lampOn && s.powered && dist <= (CONFIG.ENERGY.UV_LAMP_LIGHT_RADIUS_M || 5.5)) lightBonus = Math.max(lightBonus, Math.min(L.UV_LAMP_MAX_LIGHT, (1 - dist / 5.5) * 1.65));
      else if (s.kind === 'storm_shield' && s.powered && s.enabled !== false && dist <= (def?.shieldRadiusM || 28)) {
        underCanopy = true;
      } else if (isDomeKind(s.kind) && dist <= s.radius - 0.15) {
        inDome = s;
        if (s.powered && s.lightOn) lightBonus = Math.max(lightBonus, L.LAMP_MAX_LIGHT);
        const modClim = this.getDomeModuleClimateInfo(s, ambientTemp);
        const baseT = modClim.overrideTemp !== null ? modClim.overrideTemp : ((s.powered && s.climateOn) ? (s.targetTemp ?? 21) : Math.max(12, Math.min(34, ambientTemp)));
        overrideTemp = typeof s.interiorTemp === 'number' && Number.isFinite(s.interiorTemp) ? s.interiorTemp : baseT;
        if (s.powered && s.hasVentilation && s.ventOn && (s.filterIntegrity || 0) > 0) airPurified = true;
      } else if (s.kind === 'survival_pod' && dist <= s.radius && (s.powered || (s.podEnergyEu || 0) > 10)) {
        inDome = s; lightBonus = Math.max(lightBonus, L.LAMP_MAX_LIGHT); overrideTemp = 21;
        if ((s.filterIntegrity || 0) > 0) airPurified = true;
      }
    }

    if (!inDome) {
      const tun = this.getTunnelContaining(x, y);
      if (tun) {
        const dA = this.findById(tun.fromDomeId), dB = this.findById(tun.toDomeId), tp = Boolean(dA?.powered || dB?.powered);
        inDome = tun;
        if (tp && tun.lightOn) lightBonus = Math.max(lightBonus, L.LAMP_MAX_LIGHT);
        overrideTemp = (tp && tun.climateOn) ? (tun.targetTemp ?? 21) : Math.max(12, Math.min(34, ambientTemp));
        if (tp && (dA?.hasVentilation || dB?.hasVentilation)) airPurified = true;
      }
    }

    const domeHazards = inDome && isDomeKind(inDome.kind)
      ? { dust: inDome.interiorDust || 0, tox: inDome.interiorTox || 0, acid: inDome.interiorAcid || 0, rad: inDome.interiorRad || 0, leakActive: Boolean(inDome.airLeakActive) }
      : { dust: 0, tox: 0, acid: 0, rad: 0, leakActive: false };
    return { tempBonus: Math.min(75, tempBonus), lightBonus: Number(lightBonus.toFixed(3)), standingOnFire, overrideTemp, inDome, domeHazards, airPurified, underCanopy, windReduction: windProt.windReduction, protectedFromStorm: windProt.protected };
  },

  constrainMovementByDomes(oldX, oldY, newX, newY) {
    let rx = newX, ry = newY;
    const doorHalfArc = CONFIG.DOME?.DOOR_HALF_ARC ?? 0.34;
    for (const s of this.structures) {
      if (!s.built || !isDomeKind(s.kind)) continue;
      const oldD = Math.hypot(oldX - s.x, oldY - s.y), newD = Math.hypot(rx - s.x, ry - s.y), wallR = s.radius;
      if (!((oldD < wallR - 0.2 && newD >= wallR - 0.25) || (oldD > wallR + 0.2 && newD <= wallR + 0.25))) continue;
      const angle = Math.atan2(ry - s.y, rx - s.x);
      const ents = s.entrances || [Math.PI / 2];
      const matchIdx = ents.findIndex(da => angleDiff(angle, da) <= doorHalfArc);
      const dObj = matchIdx >= 0 ? s.doors?.[matchIdx] : null;
      const canPass = matchIdx >= 0 && (!dObj || dObj.auto !== false || dObj.open || dObj.manualOpen);
      if (!canPass) {
        const clR = oldD < wallR ? wallR - 0.28 : wallR + 0.28;
        rx = s.x + Math.cos(angle) * clR; ry = s.y + Math.sin(angle) * clR;
      }
    }
    return { x: rx, y: ry };
  },
};
