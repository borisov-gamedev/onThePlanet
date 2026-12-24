import { CONFIG, CATALOG } from '../config.js';

export const BULLET_ORDER = ['ammo_std', 'ammo_ap', 'ammo_hp'];

export function createCombatController(app) {
  const handleMonsterKillLoot = (entity, droppedEntries) => {
    app.gameStats.killsCount += 1;
    if (!droppedEntries?.length) return;
    app.world.addLootDrop({ x: entity.x, y: entity.y, kind: 'loose', entries: droppedEntries, createdHour: app.time.totalGameHours });
    app.renderer.spawnFloatText(
      entity.x, entity.y - 0.7,
      droppedEntries.map(e => `+${e.amount} ${CATALOG[e.id]?.unit || 'кг'} ${CATALOG[e.id]?.name || e.id}`).join(', '),
      '#facc15',
    );
  };

  const fireRangedFromBelt = (worldTarget) => {
    const { player, inventory, entities, vehicles, renderer, ui } = app;
    if (player.attackCooldown > 0 || player.isHidingInTent || vehicles.isMounted()) return;
    const cfg = player.getRangedAimConfig(); if (!cfg) return;
    if (cfg.kind === 'stone') {
      const info = player.getActiveBeltSlotInfo();
      if (info.item.amount + 0.0001 < 0.1) { app.rightMouseDown = false; ui.addLog('Меньше 0.1 кг камня!', 'warn'); return; }
      inventory.removeFromSlot(info.slotId, 0.1);
      player.attackCooldown = 0.5;
      entities.throwStone(player, worldTarget.x, worldTarget.y);
      return;
    }
    const def = cfg.info.def, itemObj = cfg.info.item;
    let dmgMult = 1.0, armorPen = 0, damageType = def.damageType || 'physical';
    if (def.usesBulletAmmo) {
      const pref = itemObj.ammoPref || 'ammo_std';
      const bId = [pref, ...BULLET_ORDER.filter(i => i !== pref)].find(i => (inventory.getTotalAmount(i, true) + (inventory.getModSlotTotal?.(i) || 0)) >= 1);
      if (!bId) { app.rightMouseDown = false; ui.addLog('Закончились патроны!', 'warn'); return; }
      if (inventory.consumeWithModSlots) inventory.consumeWithModSlots(bId, 1); else inventory.consumeAmount(bId, 1, true);
      dmgMult = CATALOG[bId].dmgMult ?? 1.0;
      armorPen = CATALOG[bId].armorPen ?? 0;
    } else {
      const aId = def.ammoId || 'arrow', aCost = def.ammoCost ?? 1;
      const aMod = aId === 'arrow' ? (inventory.getModSlotTotal?.(aId) || 0) : 0;
      if (inventory.getTotalAmount(aId, true) + aMod + 0.0001 < aCost) { app.rightMouseDown = false; ui.addLog(`Не хватает: ${CATALOG[aId]?.name}!`, 'warn'); return; }
      if (def.secondaryAmmoId && inventory.getTotalAmount(def.secondaryAmmoId, true) + 0.0001 < (def.secondaryAmmoCost || 0.03)) {
        app.rightMouseDown = false; ui.addLog(`Не хватает: ${CATALOG[def.secondaryAmmoId]?.name}!`, 'warn'); return;
      }
      if (aMod > 0 && inventory.consumeWithModSlots) inventory.consumeWithModSlots(aId, aCost); else inventory.consumeAmount(aId, aCost, true);
      if (def.secondaryAmmoId) inventory.consumeAmount(def.secondaryAmmoId, def.secondaryAmmoCost || 0.03, true);
    }
    if (inventory.damageSlotTool(cfg.info.slotId, 1)) ui.addLog(`${def.name} сломался!`, 'danger');
    player.attackCooldown = Number(((def.cooldownSec ?? (def.id === 'hand_cannon' ? 1.05 : 0.6)) * Math.max(0.45, 1 - (itemObj.rofMod || 0) * 0.15)).toFixed(2));

    const dist = Math.hypot(worldTarget.x - player.x, worldTarget.y - player.y), clD = Math.min(dist, cfg.maxM);
    const dx = dist > 0.01 ? (worldTarget.x - player.x) / dist : 1, dy = dist > 0.01 ? (worldTarget.y - player.y) / dist : 0;
    const speed = def.speed || (def.id === 'hand_cannon' ? 28 : 20);
    const spread = ((def.spreadBase ?? cfg.spreadBase) + clD * (def.spreadPerM ?? cfg.spreadPerM)) * Math.max(0.30, 1 - (itemObj.accMod || 0) * 0.22) * player.getImplantBonuses().spreadMult;
    player.lungeX = -dx * 0.09; player.lungeY = -dy * 0.09; player.lungeTimer = 0.14;
    renderer.spawnMuzzleFlash(player.x, player.y, Math.atan2(dy, dx), def.puddleKind === 'cryo' ? '#7dd3fc' : def.puddleKind === 'acid' ? '#a3e635' : def.puddleKind === 'toxic' ? '#c084fc' : '#fde047');

    for (let k = 0; k < (def.pellets || 1); k++) {
      const ang = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
      const fx = player.x + dx * clD + Math.cos(ang) * r, fy = player.y + dy * clD + Math.sin(ang) * r;
      const td = Math.hypot(fx - player.x, fy - player.y) || 1;
      entities.projectiles.push({
        id: `pr_${Date.now()}_${k}_${Math.random()}`, x: player.x, y: player.y,
        vx: ((fx - player.x) / td) * speed, vy: ((fy - player.y) / td) * speed, life: td / speed,
        damage: Number((def.damage * dmgMult).toFixed(1)), damageType, armorPen,
        puddleKind: def.puddleKind || null, projClass: def.puddleKind ? `proj-${def.puddleKind}` : (def.usesBulletAmmo ? 'proj-bullet' : ''),
      });
    }
  };

  const getCurrentMeleeRange = () => {
    const w = app.player.getActiveWeapon();
    return (w && !w.def.isRanged) ? w.def.range : CONFIG.PLAYER.FIST_RANGE_M;
  };

  const getCurrentMeleeHalfArc = () => {
    const w = app.player.getActiveWeapon();
    if (!w || w.def.isRanged) return CONFIG.COMBAT?.MELEE_HALF_ARC_RAD ?? (15 * Math.PI) / 180;
    if (w.def.meleeArcDeg) return (w.def.meleeArcDeg * Math.PI) / 360;
    return CONFIG.COMBAT?.DEFAULT_MELEE_HALF_ARC_RAD ?? (22.5 * Math.PI) / 180;
  };

  const attackMelee = (explicitTarget = null, explicitKind = null) => {
    const { player, inventory, entities, vehicles, renderer, ui, time } = app;
    if (player.attackCooldown > 0 || player.isHidingInTent || vehicles.isMounted()) return false;
    const w = player.getActiveWeapon(), melee = Boolean(w && !w.def.isRanged);
    const range = melee ? w.def.range : CONFIG.PLAYER.FIST_RANGE_M;
    const dmg = melee ? w.def.damage : CONFIG.PLAYER.FIST_DAMAGE;
    const halfArc = getCurrentMeleeHalfArc();
    player.lungeX = Math.cos(player.facingRad) * 0.21;
    player.lungeY = Math.sin(player.facingRad) * 0.21;
    player.lungeTimer = 0.20;

    let target = null, hitKind = null;
    if (explicitTarget && explicitKind) {
      const hitPad = explicitKind === 'hive' ? (explicitTarget.radius || 0.9) : 0;
      const effDist = Math.max(0, Math.hypot(explicitTarget.x - player.x, explicitTarget.y - player.y) - hitPad);
      if (effDist <= range) { target = explicitTarget; hitKind = explicitKind; }
    }
    if (!target) {
      const found = entities.findMeleeTargetInSector(player, range, halfArc);
      if (found) { target = found.entity; hitKind = found.kind; }
    }
    if (!target) {
      renderer.spawnMeleeArc(player.x, player.y, player.facingRad, range, false, halfArc);
      player.attackCooldown = 0.32;
      if (explicitTarget) renderer.spawnFloatText(explicitTarget.x, explicitTarget.y - 0.5, 'Далеко!', '#ffd166');
      return false;
    }

    renderer.spawnMeleeArc(player.x, player.y, player.facingRad, range, true, halfArc);
    player.attackCooldown = 0.45;
    player.inCombatTimer = 8;
    if (melee && inventory.damageSlotTool(w.slotId, 1)) ui.addLog(`${w.def.name} сломался!`, 'danger');

    if (hitKind === 'animal') {
      entities.damageAnimal(target, dmg, renderer.spawnFloatText.bind(renderer), ui.addLog.bind(ui), handleMonsterKillLoot, inventory.findBestToolFor('butcher') ? 1.25 : 1.0, true);
    } else if (hitKind === 'hive') {
      entities.damageHive(target, dmg, renderer.spawnFloatText.bind(renderer), ui.addLog.bind(ui), handleMonsterKillLoot);
    } else {
      entities.damageMonster(target, dmg, renderer.spawnFloatText.bind(renderer), ui.addLog.bind(ui), handleMonsterKillLoot, time.totalGameHours, 'physical', 0, true);
    }
    return true;
  };

  return { handleMonsterKillLoot, fireRangedFromBelt, getCurrentMeleeRange, getCurrentMeleeHalfArc, attackMelee };
}