export const SERVINGS = [1, 2, 4, 6];
export const FLUID_VOLUMES = [120, 160, 200, 240];
export const MEASURE_STEP = 2.5;
export const UNITS = {
  ml: ['ml', 'ml'],
  tsp: ['TL', 'TL'],
  barspoon: ['Barlöffel', 'Barlöffel'],
  dash: ['Spritzer', 'Spritzer'],
  splash: ['Schuss', 'Schuss'],
  drop: ['Tropfen', 'Tropfen'],
  sprig: ['Zweig', 'Zweige'],
  leaf: ['Blatt', 'Blätter'],
  cube: ['Zuckerwürfel', 'Zuckerwürfel'],
  lime: ['Limette', 'Limetten'],
  espresso: ['Espresso', 'Espressi'],
  eggWhite: ['Eiweiß', 'Eiweiß'],
  piece: ['Stück', 'Stück'],
  slice: ['Scheibe', 'Scheiben'],
  pinch: ['Prise', 'Prisen'],
};
const numberFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

export function requirementsFor(recipe) {
  const groups = new Map();
  for (const item of recipe.ingredients.filter(item => !item.optional)) {
    const ids = [...new Set([item.id, ...(item.alternatives ?? [])])].sort();
    const key = ids.join('|');
    if (!groups.has(key)) groups.set(key, { ids, label: item.label });
  }
  return [...groups.values()];
}

// Tap water and similar basics are never a reason why a drink cannot be made.
const isAlwaysAvailable = (ids, ingredientById) => ids.some(id => ingredientById.get(id)?.alwaysAvailable);

export function hasRequirement(requirement, selected, ingredientById) {
  return isAlwaysAvailable(requirement.ids, ingredientById) || requirement.ids.some(id => selected.has(id) || [...selected].some(selectedId =>
    ingredientById.get(selectedId)?.satisfies?.includes(id)));
}

export function ingredientAvailable(item, selected, ingredientById) {
  return hasRequirement({ ids: [item.id, ...(item.alternatives ?? [])] }, selected, ingredientById);
}

export function getRecipeStatus(recipe, selected, ingredientById) {
  const required = requirementsFor(recipe).filter(group => !isAlwaysAvailable(group.ids, ingredientById));
  const missing = required.filter(group => !hasRequirement(group, selected, ingredientById));
  const available = required.length - missing.length;
  // "Near" needs a real starting point: at least one required ingredient on hand.
  const key = selected.size === 0 ? 'unknown' : missing.length === 0 ? 'ready' : available > 0 && missing.length <= 2 ? 'near' : 'missing';
  return { key, missing, available, total: required.length };
}

// Only offer an exact fluid sum when every consumed ingredient has a measured
// liquid amount. Ice/dilution, a glass rinse and separately served drinks are
// not part of that sum. Unknown toppings, solids and optional ingredients make
// a total ambiguous, so those recipes offer portions only.
export function fluidVolume(recipe) {
  const consumed = recipe.ingredients.filter(item => !['rinse', 'side'].includes(item.component));
  if (!consumed.length || consumed.some(item => item.optional || item.amount?.unit !== 'ml' || item.amount.max != null)) return null;
  const sum = consumed.reduce((total, item) => total + item.amount.value, 0);
  return Number.isFinite(sum) && sum > 0 ? sum : null;
}

export function quantityOptions(recipe) {
  const options = SERVINGS.map(value => ({ value: `portions:${value}`, label: `${value} ${value === 1 ? 'Portion · Original' : 'Portionen'}` }));
  if (fluidVolume(recipe) !== null) {
    options.push(...FLUID_VOLUMES.map(value => ({ value: `volume:${value}`, label: `${value / 10} cl Flüssigmenge` })));
  }
  return options;
}

export function quantityFactor(recipe, quantity) {
  if (!quantityOptions(recipe).some(option => option.value === quantity)) return 1;
  const [mode, value] = quantity.split(':');
  return mode === 'volume' ? Number(value) / fluidVolume(recipe) : Number(value);
}

// Volume targets produce arbitrary fractions. Round them to what a jigger can
// measure; portions stay exact multiples of the original recipe.
function scaledValue(recipe, amount, quantity) {
  const scaled = amount.value * quantityFactor(recipe, quantity);
  if (amount.unit !== 'ml' || !String(quantity).startsWith('volume:')) return scaled;
  return Math.max(MEASURE_STEP, Math.round(scaled / MEASURE_STEP) * MEASURE_STEP);
}

// Actual result of a volume target after rounding, and how many original
// portions it corresponds to. Null for portion-based quantities.
export function volumeSummary(recipe, quantity) {
  if (!String(quantity).startsWith('volume:') || fluidVolume(recipe) === null) return null;
  const total = recipe.ingredients
    .filter(item => !['rinse', 'side'].includes(item.component))
    .reduce((sum, item) => sum + scaledValue(recipe, item.amount, quantity), 0);
  return { total, portions: quantityFactor(recipe, quantity) };
}

export function scaledAmount(recipe, item, quantity) {
  if (!item.amount) return item.amountText;
  const { max, unit } = item.amount;
  const scaled = scaledValue(recipe, item.amount, quantity);
  const end = max == null ? null : max * quantityFactor(recipe, quantity);
  if (unit === 'ml' && end === null) {
    return scaled < 10 ? `${numberFormat.format(scaled)} ml` : `${numberFormat.format(scaled / 10)} cl`;
  }
  const label = UNITS[unit][scaled <= 1 && end === null ? 0 : 1];
  return `${numberFormat.format(scaled)}${end === null ? '' : `–${numberFormat.format(end)}`} ${label}`;
}
