import { CONFIG, CATALOG } from '../../config.js';
import { STRUCTURE_DEFS } from '../../data/structures.js';
import { CPU_SPECS, COOLING_UPGRADES } from '../research.js';

export const computeMethods = {
  getLocalTempAtStructure(st, world = null, time = null) {
    const dome = this.getDomeContaining(st.x, st.y);
    if (dome && dome.powered && dome.climateOn) return dome.targetTemp ?? 21;
    const smp = world?.getBiomeSampleFast ? world.getBiomeSampleFast(st.x, st.y, time?.hourOfDay ?? 12, st) : (world?.getBiomeSampleAt ? world.getBiomeSampleAt(st.x, st.y, time?.hourOfDay ?? 12) : { tempOffset: 0, isExtreme: false });
    return time ? time.getAmbientTemp(smp.tempOffset || 0, smp.isExtreme) : (18 + (smp.tempOffset || 0));
  },

  /* COMPUTE_SLOTS_V2 */
  getComputeNodeMetrics(st, localTemp = 20) {
    if (st?.kind === 'server_rack' && this.syncMachineSlots) this.syncMachineSlots(st);
    let count = 0, rawHz = 0, heatW = 0, cpuEu = 0, firstSpec = null;

    if (st?.kind === 'server_rack') {
      for (let i = 0; i < 8; i++) {
        const obj = st.slots?.[`cpu_${i}`];
        const sp = obj && CPU_SPECS[obj.id];
        if (!sp) continue;
        count++;
        if (!firstSpec) firstSpec = sp;
        rawHz += sp.hz;
        heatW += sp.heatW;
        cpuEu += sp.euPerSec;
      }
      st.cpuCount = count;
      st.cpuType = firstSpec ? firstSpec.id : null;
    } else {
      const sp = st?.cpuType ? CPU_SPECS[st.cpuType] : null;
      count = Math.max(0, Math.floor(st?.cpuCount || 0));
      firstSpec = sp;
      if (sp) { rawHz = count * sp.hz; heatW = count * sp.heatW; cpuEu = count * sp.euPerSec; }
    }

    const airCapW = Math.max(12, Math.round(45 + Math.max(0, 24 - localTemp) * 4.8 - Math.max(0, localTemp - 28) * 1.4));
    const waterReady = Boolean(st.hasWaterCooling && (st.waterLiters || 0) > 0.02);
    const waterCapW = 450 + Math.round(Math.max(0, 24 - localTemp) * 3.5);
    const cryoReady = Boolean(st.hasCryoCooling && (st.coolantKg || 0) > 0.02);
    const cryoCapW = 2800 + Math.round(Math.max(0, 24 - localTemp) * 6.0);

    let activeCooling = 'air', coolingCapW = airCapW, extraCoolingEu = 0;
    if (cryoReady) { activeCooling = 'cryo'; coolingCapW = cryoCapW; extraCoolingEu = 25; }
    else if (waterReady) { activeCooling = 'water'; coolingCapW = waterCapW; }

    const baseEu = st.kind === 'research_computer' ? 5 : 2;
    const demandEu = count > 0 || st.kind === 'research_computer' ? (baseEu + cpuEu + extraCoolingEu) : 0;
    const throttleRatio = heatW <= 0 ? 1 : Math.min(1, coolingCapW / heatW);
    const effectiveHz = st.powered ? Math.floor(rawHz * throttleRatio) : 0;
    const overheated = heatW > coolingCapW + 0.1;

    const metrics = {
      localTemp: Number(localTemp.toFixed(1)), count, spec: firstSpec, rawHz, effectiveHz, heatW,
      activeCooling, coolingCapW, airCapW, waterCapW, cryoCapW,
      throttleRatio: Number(throttleRatio.toFixed(3)), throttlePct: Math.round(throttleRatio * 100),
      overheated, demandEu: Number(demandEu.toFixed(1)),
    };
    st.computeMetrics = metrics;
    return metrics;
  },

  updateComputeCooling(st, gameHours, world, time) {
    if (!st.powered) return;
    const localT = this.getLocalTempAtStructure(st, world, time);
    const m = this.getComputeNodeMetrics(st, localT);
    if (m.count <= 0) return;
    if (m.activeCooling === 'water' && m.heatW > 0) {
      const useL = (m.heatW / 100) * 0.45 * gameHours;
      st.waterLiters = Math.max(0, Number(((st.waterLiters || 0) - useL).toFixed(3)));
      if (st.waterLiters <= 0.01) { st.waterLiters = 0; st.waterType = 'none'; }
    } else if (m.activeCooling === 'cryo' && m.heatW > 0 && st.slots?.coolant?.id === 'coolant') {
      const useKg = (m.heatW / 400) * 0.18 * gameHours;
      st.slots.coolant.amount = Math.max(0, Number((st.slots.coolant.amount - useKg).toFixed(4)));
      if (st.slots.coolant.amount <= 0.001) delete st.slots.coolant;
      this.syncMachineSlots(st);
    }
  },

  /* COOL_UPG_SLOT_V1 */
  installCoolingUpgrade(st, mode, inventory) {
    const upg = COOLING_UPGRADES[mode];
    if (!upg || !STRUCTURE_DEFS[st?.kind]?.isComputeNode) return { ok: false, error: 'Недоступно.' };
    if ((mode === 'water' && st.hasWaterCooling) || (mode === 'cryo' && st.hasCryoCooling)) return { ok: false, error: 'Уже установлено.' };
    if (!inventory.consumeIngredients(upg.ingredients)) return { ok: false, error: 'Недостаточно материалов для модуля охлаждения!' };
    st.slots = st.slots || {};
    st.slots.cool_mod = { id: mode === 'cryo' ? 'srv_mod_cryo_cooling' : 'srv_mod_water_cooling', amount: 1 };
    st._slotsMigrated = true;
    this.syncMachineSlots?.(st);
    return { ok: true, name: upg.name };
  },

  /* WIRED_CAPSULES_COMPUTE_V2 */
  getBaseResearchCapsules(computerSt, powerGrid = null) {
    if (!computerSt?.built) return [];
    if (powerGrid?.getComputeClusterFor) {
      return powerGrid.getComputeClusterFor(computerSt, this).capsules || [];
    }
    return this.getBaseStructures(computerSt).filter(s => s.built && s.kind === 'research_capsule');
  },

  updateAutoResearchNodes(gameDt, research, powerGrid, world, time, onLog = null) {
    const gameMin = gameDt / 60;
    if (gameMin <= 0) return;
    const autoEff = research.getAutoResearchEfficiency();

    for (const st of this.structures) {
      if (!st.built || !st.activeAutoResearchId) continue;
      const isAi = st.kind === 'ai_core', isPc = st.kind === 'research_computer';
      if (!isAi && !isPc) continue;

      const bpId = st.activeAutoResearchId, node = research.getNode(bpId);
      if (!node || research.isUnlocked(bpId)) { st.activeAutoResearchId = null; st.autoPauseReason = ''; continue; }

      const effMult = isAi ? 1.0 : autoEff;
      if (effMult <= 0 || !st.powered) { st.autoPauseReason = !st.powered ? 'Нет EU' : 'Нет Автоисследования'; continue; }

      const cl = powerGrid.getComputeClusterFor(st, this, world, time);
      const minHz = node.minHz || 1;
      if (cl.effectiveHz < minHz) { st.autoPauseReason = `Нужно ≥ ${minHz} Бит/сек (есть ${cl.effectiveHz})`; continue; }

      const caps = cl.capsules || [];
      if (!caps.length && !research.creativeFreeResearch) { st.autoPauseReason = 'Подключите кабелем Исследовательскую капсулу'; continue; }

      st.autoByteAcc = (st.autoByteAcc || 0) + gameMin;
      const wholeMins = Math.floor(st.autoByteAcc);
      if (wholeMins < 1) continue;
      st.autoByteAcc -= wholeMins;

      const wantBytes = Math.max(1, Math.floor(cl.effectiveHz * effMult)) * wholeMins;
      const res = research.advanceComputerResearchStep(bpId, wantBytes, caps);
      if (res.finished) {
        st.activeAutoResearchId = null; st.autoPauseReason = ''; st.autoByteAcc = 0;
        onLog?.(`${isAi ? 'ИИ-Ядро' : 'Автоисследование'}: изучена технология «${node.name}»!`);
      } else if (res.paused) {
        const mName = CATALOG[res.missingId]?.name || res.missingId || 'ресурс';
        st.autoPauseReason = `Пауза: нет «${mName}» в капсуле`;
      } else {
        st.autoPauseReason = '';
      }
    }
  },
};
