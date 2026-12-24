import { CATALOG } from '../config.js';
import {
  COMPOST_KG_PER_PLANT,
  planAreaGather, planAreaPlant, planAreaFertilize, planAreaHarvest, planAreaCut,
} from '../systems/areaActions.js';

export function createAreaController(app) {
  const toggleSelectMode = () => {
    if (!app.gameSessionActive || !app.player.alive || app.time.activeTask) return;
    if (app.player.isHidingInTent) { app.ui.addLog('Сначала выйдите из укрытия (WASD).', 'warn'); return; }
    const wasActive = app.areaSelectMode.active;
    app.ui.toggleInventory(false); app.ui.toggleMap(false);
    app.structureUI.toggleBuildMenu(false); app.structureUI.closeStructure(); app.structureUI.closeActionModal();
    app.clearActionModes();
    if (!wasActive) {
      app.areaSelectMode = { active: true, dragging: false, rect: null };
      app.ui.hud.setAreaSelectActive(true);
    }
  };

  const runAreaStepTask = ({ title, kind = 'gather', steps, totalMinutes, onStep, onSummary }) => {
    if (!steps?.length || !app.checkCanAccelerate()) return;
    if (!app.inventory.getOverloadInfo().canMove) {
      app.ui.addLog('Критический перегруз (>150%) — нельзя ходить по выделенной зоне!', 'danger');
      return;
    }

    let nextIdx = 0;
    let doneCount = 0;
    let stopped = false;

    const moveNearTarget = (tx, ty) => {
      app.player.facingRad = Math.atan2(ty - app.player.y, tx - app.player.x);
      const c1 = app.structures.constrainMovementByDomes(app.player.x, app.player.y, tx, ty);
      const c2 = app.world.constrainMovementByWater(app.player.x, app.player.y, c1.x, c1.y);
      app.player.x = c2.x;
      app.player.y = c2.y;
    };

    const executeNext = () => {
      const st = steps[nextIdx++];
      if (!st) return false;
      moveNearTarget(st.x, st.y);
      const res = onStep(st);
      if (res === 'done') doneCount++;
      else if (res === 'stop') { stopped = true; return false; }
      return true;
    };

    app.time.startTask({
      title: `${title} (${app.formatDurationMin(totalMinutes)})`,
      kind,
      gameSeconds: Math.max(30, Math.round(totalMinutes * 60)),
      onProgress: (pct) => {
        const elapsedMin = pct * totalMinutes;
        while (!stopped && nextIdx < steps.length && elapsedMin >= steps[nextIdx].endMin) {
          if (!executeNext()) break;
        }
      },
      onComplete: () => {
        while (!stopped && nextIdx < steps.length) {
          if (!executeNext()) break;
        }
        onSummary?.(doneCount, steps.length);
      },
      onInterrupt: (reason) => app.ui.addLog(`${title} прервано (${doneCount}/${steps.length}): ${reason}`, 'danger'),
    });
  };

  const startGather = (selectedKeys, analysis) => {
    const plan = planAreaGather(selectedKeys, analysis, app.player);
    if (!plan) { app.ui.addLog('В зоне нет доступных ресурсов для сбора.', 'warn'); return; }
    runAreaStepTask({
      title: 'Сбор ресурсов в зоне',
      kind: 'gather',
      steps: plan.steps,
      totalMinutes: plan.totalMinutes,
      onStep: (st) => {
        if (st.isLoot) {
          const drop = app.world.lootDrops.find(d => d.id === st.nodeId);
          if (!drop) return 'skip';
          const left = [];
          let gotAny = false;
          for (const e of (drop.entries || [])) {
            if (!e || e.amount <= 0) continue;
            const def = CATALOG[e.id];
            if (def?.requiresContainer && !app.inventory.creativeNoOverload) {
              const fit = app.inventory.getMaxAmountForWeight(e.id, e.amount, app.inventory.getLiquidBioCapacityKg(), app.inventory.getStoredLiquidBioWeightKg());
              if (fit <= 0.0005) { left.push(e); continue; }
              if (app.inventory.addItem(e.id, fit, e.durability ?? null, e)) {
                gotAny = true;
                const rem = Number((e.amount - fit).toFixed(4));
                if (rem > 0.0005) left.push({ ...e, amount: rem });
              } else left.push(e);
              continue;
            }
            if (app.inventory.addItem(e.id, e.amount, e.durability ?? null, e)) gotAny = true;
            else left.push(e);
          }
          if (!left.length) app.world.removeLootDrop(drop.id);
          else drop.entries = left;
          if (gotAny) app.renderer.spawnFloatText(drop.x, drop.y - 0.6, '+подобрано', '#fde047');
          if (!app.inventory.getOverloadInfo().canMove) { app.time.cancelTask('критический перегруз (>150%)!'); return 'stop'; }
          return gotAny ? 'done' : 'skip';
        }
        const node = app.world.findNodeById(st.nodeId)?.node;
        if (!node) return 'skip';
        if (!st.isTimed) {
          app.grantYields(node.yields, node.x, node.y, true, node.radLevel ? { radLevel: node.radLevel } : null);
          app.world.removeNode(node.id);
        } else {
          const cat = node.gatherCategory || 'stone';
          const tool = app.inventory.findBestToolFor(cat);
          const eff = tool ? tool.eff : (node.requiresTool ? 0 : 0.4);
          if (eff <= 0) { app.time.cancelTask('инструмент сломался!'); return 'stop'; }
          const res = app.world.extractFromNode(node, node.remainingKg || 9999);
          if (tool) {
            const wear = Math.max(1, Math.round(st.durationMin / 10));
            if (app.inventory.damageSlotTool(tool.slotId, wear)) app.ui.addLog(`${tool.def.name} сломался!`, 'danger');
          }
          if (res.totalTakenKg > 0) app.grantYields(res.takenMap, node.x, node.y, true, node.radLevel ? { radLevel: node.radLevel } : null);
        }
        if (!app.inventory.getOverloadInfo().canMove) { app.time.cancelTask('критический перегруз (>150%)!'); return 'stop'; }
        return 'done';
      },
      onSummary: (done) => app.ui.addLog(done > 0 ? `Сбор завершён: обработано объектов — ${done}.` : 'Ничего не собрано.', done ? '' : 'warn'),
    });
  };

  const startPlant = (rect, sproutEntry) => {
    const plan = planAreaPlant(rect, sproutEntry, {
      player: app.player, world: app.world, structures: app.structures, time: app.time, ambientTemp: app.getAmbientAtPlayer(),
    });
    if (!plan) { app.ui.addLog('Нет ростков или подходящих мест в выделенной зоне.', 'warn'); return; }
    runAreaStepTask({
      title: `Посадка: ${sproutEntry.name}`,
      kind: 'gather',
      steps: plan.steps,
      totalMinutes: plan.totalMinutes,
      onStep: (pt) => {
        if (app.inventory.getTotalAmount(sproutEntry.itemId, true) < 1) { app.time.cancelTask('ростки закончились!'); return 'stop'; }
        const smp = app.world.getBiomeSampleAt(pt.x, pt.y, app.time.hourOfDay);
        const bAmb = app.time.getAmbientTemp(smp.tempOffset, smp.isExtreme);
        const fx = app.structures.getEnvironmentEffectsAt(pt.x, pt.y, bAmb);
        const chk = app.world.canPlantAt(pt.x, pt.y, (fx.overrideTemp ?? bAmb) + fx.tempBonus, app.structures, sproutEntry.speciesKey);
        if (!chk.ok) return 'skip';
        if (!app.inventory.consumeAmount(sproutEntry.itemId, 1, true)) { app.time.cancelTask('ростки закончились!'); return 'stop'; }
        const pl = sproutEntry.isCrop
          ? app.world.plantCrop(pt.x, pt.y, sproutEntry.speciesKey)
          : app.world.plantSprout(pt.x, pt.y, sproutEntry.speciesKey);
        if (pl) app.renderer.spawnFloatText(pl.x, pl.y - 0.5, `+${sproutEntry.name}`, '#4ade80');
        return 'done';
      },
      onSummary: (done) => app.ui.addLog(`Посажено «${sproutEntry.name}»: ${done} шт.`),
    });
  };

  const startFertilize = (plants) => {
    const plan = planAreaFertilize(plants, app.player);
    if (!plan) { app.ui.addLog('Нет неудобренных ростков или не хватает Компоста!', 'warn'); return; }
    runAreaStepTask({
      title: 'Удобрение компостом',
      kind: 'gather',
      steps: plan.steps,
      totalMinutes: plan.totalMinutes,
      onStep: (st) => {
        const node = app.world.findNodeById(st.nodeId)?.node;
        if (!node || !node.isPlanted || node.fertilized) return 'skip';
        if (!app.inventory.consumeAmount('compost', COMPOST_KG_PER_PLANT, true)) { app.time.cancelTask('закончился Компост!'); return 'stop'; }
        app.world.fertilizePlant(node);
        app.renderer.spawnFloatText(node.x, node.y - 0.6, 'Удобрено ×1.6', '#4ade80');
        return 'done';
      },
      onSummary: (done) => app.ui.addLog(`Удобрено растений компостом: ${done} шт (ускорение роста ×1.6).`),
    });
  };

  const startHarvest = (plants) => {
    const plan = planAreaHarvest(plants, app.player);
    if (!plan) { app.ui.addLog('Нет созревшего урожая в выделенной зоне.', 'warn'); return; }
    runAreaStepTask({
      title: 'Сбор урожая в зоне',
      kind: 'gather',
      steps: plan.steps,
      totalMinutes: plan.totalMinutes,
      onStep: (st) => {
        const node = app.world.findNodeById(st.nodeId)?.node;
        if (!node || node.harvested || (node.isPlanted && node.stage === 'sprout')) return 'skip';
        const knife = app.inventory.findBestToolFor('harvest');
        if (knife && knife.eff >= 1.0 && app.inventory.damageSlotTool(knife.slotId, 1)) app.ui.addLog(`${knife.def.name} сломался!`, 'danger');
        node.harvested = true;
        if (node.isCrop) { app.grantYields(node.harvestYields, node.x, node.y, true); app.world.removeNode(node.id); }
        else { if (node.isPlanted) node.fruitTimerHours = 0; app.grantYields(node.harvestYields, node.x, node.y, true); }
        if (!app.inventory.getOverloadInfo().canMove) { app.time.cancelTask('критический перегруз (>150%)!'); return 'stop'; }
        return 'done';
      },
      onSummary: (done) => app.ui.addLog(`Собран урожай с ${done} растений.`),
    });
  };

  const startCut = (plants) => {
    const plan = planAreaCut(plants, app.player);
    if (!plan) { app.ui.addLog('Нет растений для срезки в выделенной зоне.', 'warn'); return; }
    runAreaStepTask({
      title: 'Срезка растений в зоне',
      kind: 'gather',
      steps: plan.steps,
      totalMinutes: plan.totalMinutes,
      onStep: (st) => {
        const node = app.world.findNodeById(st.nodeId)?.node;
        if (!node) return 'skip';
        const chopTool = app.inventory.findBestToolFor('bush') || app.inventory.findBestToolFor('wood');
        if (chopTool && app.inventory.damageSlotTool(chopTool.slotId, 1)) app.ui.addLog(`${chopTool.def.name} сломался!`, 'danger');
        const tot = (node.isPlanted && node.stage === 'sprout')
          ? { [node.sproutItemId || 'bush_sprout']: 1 }
          : { ...node.chopYields };
        if (!node.harvested && (!node.isPlanted || node.stage === 'adult')) {
          for (const [k, v] of Object.entries(node.harvestYields || {})) tot[k] = Number(((tot[k] || 0) + v).toFixed(2));
        }
        app.grantYields(tot, node.x, node.y, true);
        app.world.removeNode(node.id);
        if (!app.inventory.getOverloadInfo().canMove) { app.time.cancelTask('критический перегруз (>150%)!'); return 'stop'; }
        return 'done';
      },
      onSummary: (done) => app.ui.addLog(`Срезано растений: ${done} шт.`),
    });
  };

  return { toggleSelectMode, startGather, startPlant, startFertilize, startHarvest, startCut };
}