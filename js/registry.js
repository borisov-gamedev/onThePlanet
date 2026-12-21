function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(target, source) {
  if (!isPlainObject(target) || !isPlainObject(source)) return source;
  for (const [k, v] of Object.entries(source)) {
    if (isPlainObject(v) && isPlainObject(target[k])) {
      deepMerge(target[k], v);
    } else {
      target[k] = Array.isArray(v) ? v.map(item => (isPlainObject(item) ? deepMerge({}, item) : item)) : v;
    }
  }
  return target;
}

export function weightedPick(entries, rng = Math.random) {
  if (!entries || entries.length === 0) return null;
  let total = 0;
  for (const e of entries) total += Math.max(0, Number(e.weight ?? 1));
  if (total <= 0) return entries[0];
  let roll = rng() * total;
  for (const e of entries) {
    roll -= Math.max(0, Number(e.weight ?? 1));
    if (roll <= 0) return e;
  }
  return entries[entries.length - 1];
}

export class GameRegistry {
  constructor() {
    this.config = {};
    this.meta = new Map();
    this.stores = {};
    this.listeners = new Set();

    // Базовые категории сущностей проекта
    this.defineCategory('items', 'map', 'id');
    this.defineCategory('recipes', 'list', 'id');
    this.defineCategory('furnaceRecipes', 'list', 'id');
    this.defineCategory('structures', 'map', 'kind');
    this.defineCategory('structureUpgrades', 'map', 'id');
    this.defineCategory('research', 'list', 'id');
    this.defineCategory('monsters', 'map', 'id');
    this.defineCategory('bushSpecies', 'map', 'id');
    this.defineCategory('biomes', 'map', 'id');
    this.defineCategory('seasons', 'list', 'id');
    this.defineCategory('skyTypes', 'map', 'id');
    this.defineCategory('windLevels', 'list', 'id');
    this.defineCategory('mapMarkerIcons', 'list', 'key');
    this.defineCategory('icons', 'map', 'id');
  }

  defineCategory(name, type = 'map', idField = 'id') {
    if (!this.meta.has(name)) {
      this.meta.set(name, { type, idField });
      this.stores[name] = type === 'list' ? [] : {};
    }
    return this.stores[name];
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(category, action, id) {
    for (const fn of this.listeners) fn({ category, action, id });
  }

  setConfig(baseConfig) {
    deepMerge(this.config, baseConfig);
    this.emit('config', 'set', null);
    return this.config;
  }

  patchConfig(partial) {
    deepMerge(this.config, partial);
    this.emit('config', 'patch', null);
    return this.config;
  }

  register(category, idOrDef, maybeDef) {
    const info = this.meta.get(category);
    if (!info) throw new Error(`Unknown registry category: ${category}`);

    const store = this.stores[category];
    if (info.type === 'map') {
      const id = typeof idOrDef === 'string' ? idOrDef : idOrDef?.[info.idField];
      const def = typeof idOrDef === 'string' ? maybeDef : idOrDef;
      if (!id) throw new Error(`Missing "${info.idField}" when registering into "${category}"`);
      if (isPlainObject(def) && def[info.idField] === undefined) {
        def[info.idField] = id;
      }
      store[id] = def;
      this.emit(category, 'register', id);
      return def;
    }

    // list category
    const def = typeof idOrDef === 'string' ? { [info.idField]: idOrDef, ...maybeDef } : idOrDef;
    const id = def?.[info.idField];
    if (id === undefined) throw new Error(`Missing "${info.idField}" in list "${category}"`);
    const idx = store.findIndex(item => item[info.idField] === id);
    if (idx !== -1) store[idx] = def;
    else store.push(def);
    this.emit(category, 'register', id);
    return def;
  }

  registerMany(category, entries) {
    if (Array.isArray(entries)) {
      for (const item of entries) this.register(category, item);
    } else if (isPlainObject(entries)) {
      for (const [id, def] of Object.entries(entries)) this.register(category, id, def);
    }
    return this.stores[category];
  }

  patch(category, id, partial) {
    const existing = this.get(category, id);
    if (!existing) return null;
    if (isPlainObject(existing) && isPlainObject(partial)) {
      deepMerge(existing, partial);
    } else {
      this.register(category, id, partial);
    }
    this.emit(category, 'patch', id);
    return this.get(category, id);
  }

  remove(category, id) {
    const info = this.meta.get(category);
    if (!info) return false;
    const store = this.stores[category];

    if (info.type === 'map') {
      if (!(id in store)) return false;
      delete store[id];
      this.emit(category, 'remove', id);
      return true;
    }

    const idx = store.findIndex(item => item[info.idField] === id);
    if (idx === -1) return false;
    store.splice(idx, 1);
    this.emit(category, 'remove', id);
    return true;
  }

  get(category, id) {
    const info = this.meta.get(category);
    if (!info) return null;
    const store = this.stores[category];
    if (info.type === 'map') return store[id] ?? null;
    return store.find(item => item[info.idField] === id) ?? null;
  }

  has(category, id) {
    return this.get(category, id) !== null;
  }

  list(category) {
    const info = this.meta.get(category);
    if (!info) return [];
    const store = this.stores[category];
    return info.type === 'list' ? store : Object.values(store);
  }

  map(category) {
    const info = this.meta.get(category);
    if (!info) return {};
    const store = this.stores[category];
    if (info.type === 'map') return store;
    const out = {};
    for (const item of store) out[item[info.idField]] = item;
    return out;
  }

  /**
   * Позволяет одной декларативной структурой добавлять/менять/удалять
   * любые сущности и баланс без правки движковых скриптов.
   */
  applyModPack(pack = {}) {
    if (pack.config) this.patchConfig(pack.config);

    for (const category of this.meta.keys()) {
      if (pack[category]) this.registerMany(category, pack[category]);
    }

    if (isPlainObject(pack.patch)) {
      for (const [category, patches] of Object.entries(pack.patch)) {
        if (!this.meta.has(category) || !isPlainObject(patches)) continue;
        for (const [id, partial] of Object.entries(patches)) {
          this.patch(category, id, partial);
        }
      }
    }

    if (isPlainObject(pack.remove)) {
      for (const [category, ids] of Object.entries(pack.remove)) {
        if (!this.meta.has(category) || !Array.isArray(ids)) continue;
        for (const id of ids) this.remove(category, id);
      }
    }
  }
}

export const REGISTRY = new GameRegistry();

if (typeof window !== 'undefined') {
  window.GAME_REGISTRY = REGISTRY;
}