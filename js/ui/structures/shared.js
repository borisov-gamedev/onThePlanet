import { getIcon } from '../../icons/index.js';

export const $ = id => document.getElementById(id);
export const fmtKg = w => w >= 1 ? w.toFixed(1) : Number(w.toFixed(2)).toString();
export const fmtHours = h => {
  const mins = Math.round(h * 60), hh = Math.floor(mins / 60), mm = mins % 60;
  return hh === 0 ? `${mm} мин` : mm ? `${hh} ч ${mm} мин` : `${hh} ч`;
};

export const BUILD_CATEGORIES = [
  { id: 'all',        label: 'Все' },
  { id: 'survival',   label: 'Выживание' },
  { id: 'storage',    label: 'Хранение' },
  { id: 'stations',   label: 'Станции' },
  { id: 'energy',     label: 'Энергетика' },
  { id: 'base',       label: 'База и Био' },
  { id: 'automation', label: 'Автоматизация' },
  { id: 'transport',  label: 'Транспорт' },
];

export const STRUCT_CATEGORY_MAP = {
  campfire: 'survival', wood_canopy: 'survival', hut: 'survival', tent: 'survival', survival_pod: 'survival', cryo_pod: 'survival', compost_bin: 'survival', /* NO_WINDBREAK_CAT */
  chest: 'storage', wooden_barrel: 'storage', metal_cistern: 'storage', large_chest: 'storage', fridge: 'storage', freezer: 'storage', cryo_vault: 'storage', env_vault: 'storage', lead_chest: 'storage', decon_station: 'storage',
  research_table: 'stations', workbench: 'stations', furnace: 'stations', advanced_research_table: 'stations', research_computer: 'stations', research_capsule: 'stations', server_rack: 'stations', processor_station: 'stations', weapon_bench: 'stations', auto_doc: 'stations', quantum_beacon: 'stations',
  solar_panel: 'energy', coal_generator: 'energy', battery: 'energy', electric_lamp: 'energy', uv_lamp: 'energy', crystal_generator: 'energy',
  dome: 'base', composite_dome: 'base', oxygen_station: 'base', hydroponic_box: 'base', bio_container: 'base', crystal_chamber: 'base',
  auto_drill: 'automation', offshore_pump: 'automation', water_purifier: 'automation', pumpjack: 'automation', oil_refinery: 'automation', bio_extractor: 'automation',
  rover: 'transport', drone: 'transport', rocket_pad: 'transport', landing_beacon: 'transport',
};

export function makeSquareBtn({ iconKey, label, active = false, danger = false, disabled = false, title = '', onClick }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `sq-action-btn ${active ? 'active' : ''} ${danger ? 'danger' : ''}`;
  btn.disabled = Boolean(disabled);
  if (title) btn.title = title;
  btn.innerHTML = `<div class="sq-action-ico">${getIcon(iconKey)}</div><div class="sq-action-lbl">${label}</div>`;
  if (onClick) btn.onclick = onClick;
  return btn;
}