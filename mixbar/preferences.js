const legacyIngredientIds = new Map([
  ['kahlua', 'coffee-liqueur'],
  ['baileys', 'cream-liqueur'],
  ['peach-schnapps', 'peach-brandy'],
]);

export function readStringArray(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter(id => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function restoreIds(storage, key, validIds, migrateIngredients = false) {
  return new Set(readStringArray(storage, key)
    .map(id => migrateIngredients ? legacyIngredientIds.get(id) ?? id : id)
    .filter(id => validIds.has(id)));
}
