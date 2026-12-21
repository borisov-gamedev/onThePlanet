import { REGISTRY } from '../registry.js';
import { ITEM_ICONS } from './items.js';
import { GEAR_ICONS } from './gear.js';
import { STRUCTURE_ICONS } from './structures.js';
import { NATURE_ICONS } from './nature.js';
import { UI_ICONS } from './ui.js';
import { UNIQUE_ITEM_ICONS } from './uniqueItems.js';
import { UNIQUE_STRUCTURE_ICONS } from './uniqueStructures.js';

REGISTRY.registerMany('icons', {
  ...ITEM_ICONS,
  ...GEAR_ICONS,
  ...STRUCTURE_ICONS,
  ...NATURE_ICONS,
  ...UI_ICONS,
  ...UNIQUE_ITEM_ICONS,
  ...UNIQUE_STRUCTURE_ICONS,
});

export const ICONS = REGISTRY.stores.icons;

export function getIcon(key) {
  return REGISTRY.get('icons', key) || REGISTRY.get('icons', 'crate') || '';
}