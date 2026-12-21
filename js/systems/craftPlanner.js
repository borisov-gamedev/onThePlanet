import { REGISTRY } from '../registry.js';
import { CATALOG } from '../config.js';

const EPS = 0.0001;
const round5 = (n) => Number(n.toFixed(5));

export function getRecipeMinutes(recipe, workbenchMode = false) {
  if (!recipe) return 0;
  if (workbenchMode && typeof recipe.workbenchMinutes === 'number') {
    return recipe.workbenchMinutes;
  }
  return recipe.gameMinutes;
}

export function getAvailableCraftRecipes(research, workbenchMode = false, includeProcessor = false) {
  const all = REGISTRY.list('recipes');
  return all.filter(r => {
    if (!CATALOG[r.output]) return false;
    if (r.station === 'molecular' && includeProcessor !== 'molecular') return false;
    if (r.station === 'processor' && !includeProcessor) return false;
    if (r.station === 'workbench' && !workbenchMode) return false;
    if (research && !research.isUnlocked(r.blueprintId)) return false;
    return true;
  });
}

function buildStockMap(inventory) {
  const stock = {};
  for (const [sid, obj] of Object.entries(inventory.slots || {})) {
    if (!obj || !(sid.startsWith('grid-') || sid.startsWith('belt-'))) continue;
    stock[obj.id] = round5((stock[obj.id] || 0) + obj.amount);
  }
  return stock;
}

function buildOutputIndex(recipes, workbenchMode = false) {
  const map = new Map();
  for (const r of recipes) {
    if (!map.has(r.output)) map.set(r.output, []);
    map.get(r.output).push(r);
  }
  // Предпочитаем наиболее быстрые под-рецепты с учётом ускорения на верстаке
  for (const list of map.values()) {
    list.sort((a, b) => {
      const rateA = getRecipeMinutes(a, workbenchMode) / Math.max(0.01, a.amount);
      const rateB = getRecipeMinutes(b, workbenchMode) / Math.max(0.01, b.amount);
      return rateA - rateB;
    });
  }
  return map;
}

function mergeAdjacentSteps(rawSteps, workbenchMode = false) {
  const merged = [];
  for (const st of rawSteps) {
    const unitMin = getRecipeMinutes(st.recipe, workbenchMode);
    const last = merged[merged.length - 1];
    if (last && last.recipe.id === st.recipe.id) {
      last.count += st.count;
      last.totalMinutes = Number((unitMin * last.count).toFixed(2));
    } else {
      merged.push({
        recipe: st.recipe,
        count: st.count,
        unitMinutes: unitMin,
        totalMinutes: Number((unitMin * st.count).toFixed(2)),
      });
    }
  }
  return merged;
}

/**
 * Планирует крафт `count` партий `targetRecipe` с автоматическим крафтом недостающих
 * промежуточных предметов (механика Factorio).
 */
export function planCraft(targetRecipe, count, inventory, research = null, workbenchMode = false, includeProcessor = false) {
  if (!targetRecipe || count < 1 || !inventory) {
    return { ok: false, steps: [], hasIntermediates: false, totalMinutes: 0, craftedIntermediates: {} };
  }

  const useProc = targetRecipe.station === 'molecular' ? 'molecular' : Boolean(includeProcessor || targetRecipe.station === 'processor');
  const useWorkbenchSpeed = Boolean(workbenchMode || useProc);
  const availRecipes = getAvailableCraftRecipes(research, useWorkbenchSpeed, useProc);
  const byOutput = buildOutputIndex(availRecipes, useWorkbenchSpeed);
  const stock = buildStockMap(inventory);
  const rawSteps = [];
  const craftedIntermediates = {};

  function snapshotState() {
    return {
      stock: { ...stock },
      stepsLen: rawSteps.length,
      crafted: { ...craftedIntermediates },
    };
  }

  function restoreState(snap) {
    for (const k of Object.keys(stock)) delete stock[k];
    Object.assign(stock, snap.stock);
    rawSteps.length = snap.stepsLen;
    for (const k of Object.keys(craftedIntermediates)) delete craftedIntermediates[k];
    Object.assign(craftedIntermediates, snap.crafted);
  }

  function satisfyRecipeIngredients(recipe, batches, visiting) {
    const entries = Object.entries(recipe.ingredients || {});
    // Сначала резервируем сырьё без под-рецептов, чтобы промежуточный крафт не потратил его
    entries.sort(([idA], [idB]) => (byOutput.has(idA) ? 1 : 0) - (byOutput.has(idB) ? 1 : 0));
    for (const [ingId, perBatch] of entries) {
      const needTotal = round5(perBatch * batches);
      if (!resolveItem(ingId, needTotal, visiting)) return false;
    }
    return true;
  }

  function resolveItem(itemId, needAmt, visiting) {
    const have = stock[itemId] || 0;
    const take = Math.min(have, needAmt);
    if (take > 0) {
      stock[itemId] = round5(have - take);
      needAmt = round5(needAmt - take);
    }
    if (needAmt <= EPS) return true;

    if (visiting.has(itemId)) return false;
    const candidates = byOutput.get(itemId);
    if (!candidates || !candidates.length) return false;

    visiting.add(itemId);
    for (const subRec of candidates) {
      if (needAmt <= EPS) break;
      const maxBatchesForNeed = Math.ceil((needAmt - EPS) / Math.max(EPS, subRec.amount));
      let craftedBatches = 0;

      for (let b = 0; b < maxBatchesForNeed && needAmt > EPS; b++) {
        const snap = snapshotState();
        if (!satisfyRecipeIngredients(subRec, 1, visiting)) {
          restoreState(snap);
          break;
        }
        rawSteps.push({ recipe: subRec, count: 1 });
        craftedBatches++;
        craftedIntermediates[itemId] = round5((craftedIntermediates[itemId] || 0) + subRec.amount);

        const produced = round5((stock[itemId] || 0) + subRec.amount);
        const consumeNow = Math.min(produced, needAmt);
        stock[itemId] = round5(produced - consumeNow);
        needAmt = round5(needAmt - consumeNow);
      }

      if (craftedBatches > 0 && needAmt <= EPS) break;
    }
    visiting.delete(itemId);
    return needAmt <= EPS;
  }

  const visiting = new Set([targetRecipe.output]);
  const ok = satisfyRecipeIngredients(targetRecipe, count, visiting);
  if (!ok) {
    return { ok: false, steps: [], hasIntermediates: false, totalMinutes: 0, craftedIntermediates: {} };
  }

  rawSteps.push({ recipe: targetRecipe, count });
  const steps = mergeAdjacentSteps(rawSteps, useWorkbenchSpeed);
  const totalMinutes = Number(steps.reduce((acc, s) => acc + s.totalMinutes, 0).toFixed(2));

  return {
    ok: true,
    steps,
    hasIntermediates: steps.length > 1,
    totalMinutes,
    craftedIntermediates,
  };
}

/**
 * Вычисляет максимальное количество партий `targetRecipe`, которое можно скрафтить
 * с учётом промежуточных предметов (бинарный поиск, кап 500).
 */
export function getMaxCraftableCount(targetRecipe, inventory, research = null, workbenchMode = false, includeProcessor = false, cap = 500) {
  if (!planCraft(targetRecipe, 1, inventory, research, workbenchMode, includeProcessor).ok) return 0;

  let lo = 1;
  let hi = 2;
  while (hi < cap && planCraft(targetRecipe, hi, inventory, research, workbenchMode, includeProcessor).ok) {
    lo = hi;
    hi = Math.min(cap, hi * 2);
  }
  if (hi === cap && planCraft(targetRecipe, cap, inventory, research, workbenchMode, includeProcessor).ok) return cap;

  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (planCraft(targetRecipe, mid, inventory, research, workbenchMode, includeProcessor).ok) lo = mid;
    else hi = mid;
  }
  return lo;
}