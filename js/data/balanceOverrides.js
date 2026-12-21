import { REGISTRY } from '../registry.js';

// Автосгенерировано в balance-visualizer.html (19.12.2026, 13:21:02)
const BALANCE_PACK = {
  "config": {
    "CAMPFIRE": {
      "BURN_KG_PER_HOUR": 0.5,
      "COAL_BURN_KG_PER_HOUR": 0.3
    }
  }
};

REGISTRY.applyModPack(BALANCE_PACK);
if (BALANCE_PACK.structureUpgrades?.barrel_funnel) {
  const bf = REGISTRY.get('structureUpgrades', 'barrel_funnel');
  if (bf) Object.assign(bf, BALANCE_PACK.structureUpgrades.barrel_funnel);
}