import { COCKTAILS, INGREDIENTS, INGREDIENT_CATEGORIES } from './data.js?v=20261231';
import { SERVINGS, getRecipeStatus, hasRequirement, ingredientAvailable, quantityOptions, scaledAmount, volumeSummary } from './recipe-logic.js?v=20261231';
import { restoreIds } from './preferences.js?v=20261231';
import { DETAIL_NOTES } from './detail-notes.js?v=20261231';

const STORAGE_KEYS = {
  selected: 'cocktail-ingredients',
  favorites: 'mixbar-favorites',
  servings: 'mixbar-servings',
  mode: 'mixbar-mode',
};

const BAR_BASICS = [
  'gin', 'vodka', 'white-rum', 'dark-rum', 'tequila', 'bourbon',
  'triple-sec', 'campari', 'aperol', 'prosecco', 'sweet-vermouth',
  'dry-vermouth', 'lime-juice', 'lemon-juice', 'orange-juice',
  'cranberry-juice', 'pineapple-juice', 'cola', 'tonic-water',
  'soda-water', 'ginger-beer', 'sugar-syrup', 'grenadine', 'angostura',
];

// Well-known drinks lead the list of what can be mixed right now; the rest
// follows alphabetically.
const CLASSICS = [
  'spritz', 'negroni', 'gimlet', 'tequila-sunrise', 'moscow-mule', 'whiskey-sour',
  'cuba-libre', 'margarita', 'mojito', 'dark-n-stormy', 'old-fashioned', 'daiquiri',
  'dry-martini', 'garibaldi', 'caipirinha', 'white-lady', 'pina-colada', 'rum-punch',
  'espresso-martini', 'boulevardier', 'vodka-cranberry', 'john-collins', 'mimosa',
];

// Tall glasses whose garnish leaves room for the headline. One of the drinks
// that can be mixed opens the page, a different one each day.
const HERO_DRINKS = [
  'spritz', 'tequila-sunrise', 'cuba-libre', 'paloma', 'mojito', 'blue-lagoon',
  'garibaldi', 'gin-tonic', 'bahama-mama', 'el-diablo', 'vodka-cranberry',
  'sex-on-the-beach', 'pina-colada', 'tropical-punch', 'singapore-sling',
];

const PAGE_SIZE_DESKTOP = 24;
const PAGE_SIZE_MOBILE = 12;
const SEARCH_WAIT = 110;

const byId = new Map(COCKTAILS.map(recipe => [recipe.id, recipe]));
const ingredientById = new Map(INGREDIENTS.map(ingredient => [ingredient.id, ingredient]));
const BAR_INGREDIENTS = INGREDIENTS.filter(item => !item.alwaysAvailable);
const validIngredientIds = new Set(BAR_INGREDIENTS.map(item => item.id));
const validRecipeIds = new Set(byId.keys());
const decimalFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const collator = new Intl.Collator('de', { sensitivity: 'base' });
const mobileQuery = window.matchMedia('(max-width: 899px)');

const normalize = value => String(value ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function readValue(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeValue(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing and hardened browsers may reject storage writes.
  }
}

// Access localStorage only inside guarded reads: its getter can itself throw.
const savedStorage = { getItem: key => readValue(key, null) };
const selectedIngredients = restoreIds(savedStorage, STORAGE_KEYS.selected, validIngredientIds, true);
const favorites = restoreIds(savedStorage, STORAGE_KEYS.favorites, validRecipeIds);
const savedMode = readValue(STORAGE_KEYS.mode, null);
const savedServings = Number(readValue(STORAGE_KEYS.servings, '1'));

const state = {
  selected: selectedIngredients,
  favorites,
  search: '',
  ingredientSearch: '',
  mode: ['all', 'ready', 'near', 'favorites'].includes(savedMode) ? savedMode : 'all',
  collection: 'all',
  type: 'all',
  servings: SERVINGS.includes(savedServings) ? savedServings : 1,
  activeQuantity: 'portions:1',
  visible: mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP,
  view: 'drinks',
  activeRecipeId: null,
};

if (!state.selected.size && ['ready', 'near'].includes(state.mode)) state.mode = 'all';

const searchableCocktails = COCKTAILS.map(recipe => ({
  recipe,
  searchIndex: normalize([
    recipe.name,
    recipe.description,
    recipe.type,
    recipe.glass,
    recipe.collection,
    recipe.ibaCategory,
    ...recipe.ingredients.flatMap(item => [item.label, item.detail, ...(item.alternatives ?? []).map(id => ingredientById.get(id)?.name)]),
  ].join(' ')),
}));

const elements = {
  cocktailSearch: document.getElementById('cocktailSearch'),
  ingredientSearch: document.getElementById('ingredientSearch'),
  servingsSelect: document.getElementById('servingsSelect'),
  collectionFilter: document.getElementById('collectionFilter'),
  typeFilter: document.getElementById('typeFilter'),
  heroTitle: document.getElementById('heroTitle'),
  hero: document.getElementById('hero'),
  catalogTitle: document.getElementById('catalogTitle'),
  recipeGrid: document.getElementById('recipeGrid'),
  resultCount: document.getElementById('resultCount'),
  loadMoreWrap: document.getElementById('loadMoreWrap'),
  loadMoreButton: document.getElementById('loadMoreButton'),
  barTitle: document.getElementById('barTitle'),
  barCount: document.getElementById('barCount'),
  barSummary: document.getElementById('barSummary'),
  purchaseTip: document.getElementById('purchaseTip'),
  ingredientGroups: document.getElementById('ingredientGroups'),
  mobileResultsButton: document.getElementById('mobileResultsButton'),
  recipePanel: document.getElementById('recipePanel'),
  recipeDialog: document.getElementById('recipeDialog'),
  dialogContent: document.getElementById('dialogContent'),
  toast: document.getElementById('toast'),
};

let renderFrame = 0;
let toastTimer = 0;
let lastDialogFocusKey = null;

function debounce(callback, wait) {
  let timer = 0;
  const debounced = (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args), wait);
  };
  debounced.cancel = () => window.clearTimeout(timer);
  return debounced;
}

function getFocusKey() {
  const active = document.activeElement;
  return active instanceof HTMLElement ? active.dataset.focusKey ?? null : null;
}

function restoreFocus(key) {
  if (!key) return;
  window.requestAnimationFrame(() => {
    if (key.startsWith('dialog-') && !state.activeRecipeId) return;
    const target = focusTarget(key);
    if (target) target.focus({ preventScroll: true });
    else if (!elements.recipeDialog.open) {
      if (/^(?:ingredient-|group-|select-|clear-|add-)/.test(key) && elements.ingredientSearch.getClientRects().length) {
        elements.ingredientSearch.focus({ preventScroll: true });
      } else focusCatalog();
    }
  });
}

function focusTarget(key) {
  return [...document.querySelectorAll('[data-focus-key]')]
    .find(element => element.dataset.focusKey === key && element.getClientRects().length);
}

function focusCatalog() {
  const nextRecipe = [...elements.recipeGrid.querySelectorAll('[data-action="open-recipe"]')]
    .find(element => element.getClientRects().length);
  (nextRecipe ?? elements.catalogTitle).focus({ preventScroll: true });
}

function scheduleRender({ bar = false, results = false, dialog = false, focusKey = null } = {}) {
  scheduleRender.pending ??= { bar: false, results: false, dialog: false, focusKey: null };
  scheduleRender.pending.bar ||= bar;
  scheduleRender.pending.results ||= results;
  scheduleRender.pending.dialog ||= dialog;
  scheduleRender.pending.focusKey ||= focusKey;
  if (renderFrame) return;
  renderFrame = window.requestAnimationFrame(() => {
    renderFrame = 0;
    const pending = scheduleRender.pending;
    scheduleRender.pending = { bar: false, results: false, dialog: false, focusKey: null };
    if (pending.bar) renderBar();
    if (pending.results) renderResults();
    if (pending.dialog && state.activeRecipeId) renderDialog(state.activeRecipeId);
    restoreFocus(pending.focusKey);
  });
}

function persistSelected() {
  writeValue(STORAGE_KEYS.selected, JSON.stringify([...state.selected]));
}

function persistFavorites() {
  writeValue(STORAGE_KEYS.favorites, JSON.stringify([...state.favorites]));
}

function recipeStatus(recipe) {
  return getRecipeStatus(recipe, state.selected, ingredientById);
}

// One bottle away: a single ingredient would cover everything that is missing.
function unlockingIds(status) {
  if (status.key !== 'near') return [];
  return status.missing[0].ids.filter(id => status.missing.every(group => hasRequirement(group, new Set([id]), ingredientById)));
}

function matchesMode(recipe, status, mode) {
  if (mode === 'ready') return status.key === 'ready';
  if (mode === 'near') return unlockingIds(status).length > 0;
  if (mode === 'favorites') return state.favorites.has(recipe.id);
  return true;
}

function countModes(entries) {
  const counts = { ready: 0, near: 0, all: entries.length, favorites: 0 };
  for (const { recipe, status } of entries) {
    for (const mode of ['ready', 'near', 'favorites']) if (matchesMode(recipe, status, mode)) counts[mode] += 1;
  }
  return counts;
}

function globalStats() {
  const counts = countModes(COCKTAILS.map(recipe => ({ recipe, status: recipeStatus(recipe) })));
  return { ready: counts.ready, near: counts.near, selected: state.selected.size, total: counts.all };
}

const hasFilters = () => Boolean(state.search || state.collection !== 'all' || state.type !== 'all');

// Everything that fits search, list and type, whatever the bar holds. The tabs
// count these, so a search also tells where else there are matches.
function searchedRecipes() {
  const query = normalize(state.search);
  return searchableCocktails
    .filter(({ recipe, searchIndex }) => (!query || searchIndex.includes(query))
      && (state.collection === 'all' || recipe.collection === state.collection)
      && (state.type === 'all' || recipe.type === state.type))
    .map(({ recipe }) => ({ recipe, status: recipeStatus(recipe) }));
}

function filteredRecipes(entries = searchedRecipes()) {
  const classicRank = recipe => {
    const index = CLASSICS.indexOf(recipe.id);
    return index < 0 ? CLASSICS.length : index;
  };
  return entries
    .filter(({ recipe, status }) => matchesMode(recipe, status, state.mode))
    .sort((a, b) => {
      if (state.mode === 'ready') {
        const classicDiff = classicRank(a.recipe) - classicRank(b.recipe);
        if (classicDiff) return classicDiff;
      } else if (state.selected.size && state.mode === 'all') {
        const missingDiff = a.status.missing.length - b.status.missing.length;
        if (missingDiff) return missingDiff;
      }
      return collator.compare(a.recipe.name, b.recipe.name);
    });
}

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const shortLabel = label => label.replace(' / Cointreau', '').replace(' / Malibu', '').replace(' Bitters', '');

function shortList(names, limit = 4) {
  const unique = [...new Set(names.map(shortLabel))];
  return unique.length > limit
    ? `${unique.slice(0, limit - 1).join(', ')} und ${unique.length - limit + 1} weitere`
    : unique.join(', ');
}

const ingredientList = recipe => shortList(recipe.ingredients.filter(item => !item.optional).map(item => item.label));

function statusLine(recipe, status) {
  if (status.key === 'unknown' || state.mode === 'ready') return ingredientList(recipe);
  return status.key === 'ready' ? 'geht jetzt' : `fehlt: ${shortList(status.missing.map(item => item.label))}`;
}

function picture(recipe, sizes, alt = '', loading = 'loading="lazy"') {
  const file = `./drinks/${recipe.id}`;
  return `<picture><source type="image/avif" srcset="${file}-400.avif 400w, ${file}-800.avif 800w" sizes="${sizes}"><img src="${file}-400.jpg" width="800" height="1000" alt="${escapeHtml(alt)}" ${loading} decoding="async"></picture>`;
}

function tile(recipe, status, { sizes = '(max-width: 559px) 60vw, 240px', line = true } = {}) {
  const current = !mobileQuery.matches && recipe.id === state.activeRecipeId;
  return `<li><button class="tile" type="button" data-action="open-recipe" data-id="${escapeHtml(recipe.id)}" data-focus-key="open-${escapeHtml(recipe.id)}"${current ? ' aria-current="true"' : ''}>
    <span class="tile-picture">${picture(recipe, sizes)}</span>
    <span class="tile-name">${escapeHtml(recipe.name)}</span>${line ? `
    <span class="tile-line">${escapeHtml(statusLine(recipe, status))}</span>` : ''}
  </button></li>`;
}

// What to buy next: every ingredient that alone opens up at least one drink.
function purchaseGroups(entries) {
  const groups = new Map();
  for (const { recipe, status } of entries) {
    for (const id of unlockingIds(status)) {
      if (!groups.has(id)) groups.set(id, { id, name: shortLabel(ingredientById.get(id).name), entries: [] });
      groups.get(id).entries.push({ recipe, status });
    }
  }
  return [...groups.values()].sort((a, b) => b.entries.length - a.entries.length || collator.compare(a.name, b.name));
}

function purchaseGroup(group) {
  return `<section class="group">
    <div class="group-head">
      <h3>${escapeHtml(group.name)}</h3>
      <button class="link" type="button" data-action="toggle-ingredient" data-id="${escapeHtml(group.id)}" data-focus-key="add-${escapeHtml(group.id)}" aria-label="${escapeHtml(group.name)} habe ich">Habe ich</button>
    </div>
    <p>${plural(group.entries.length, 'Drink', 'Drinks')} mehr</p>
    <ul class="tiles tiles-small">${group.entries.map(({ recipe, status }) => tile(recipe, status, { sizes: '160px', line: false })).join('')}</ul>
  </section>`;
}

const basicsButton = '<button class="button" type="button" data-action="select-basics" data-focus-key="load-basics">Grundausstattung laden</button>';

function heroRecipe() {
  const fits = recipe => !state.selected.size || recipeStatus(recipe).key === 'ready';
  const today = new Date();
  const day = Math.floor((today.getTime() - today.getTimezoneOffset() * 60000) / 86400000);
  const tall = HERO_DRINKS.map((_, index) => byId.get(HERO_DRINKS[(day + index) % HERO_DRINKS.length])).find(fits);
  return tall ?? byId.get(CLASSICS.find(id => fits(byId.get(id)))) ?? COCKTAILS.find(fits) ?? byId.get('spritz');
}

function renderHero(stats) {
  const recipe = heroRecipe();
  const empty = !stats.selected;
  elements.heroTitle.textContent = empty ? `${stats.total} Drinks. Was hast du da?`
    : stats.ready === 0 ? 'Noch geht kein Drink'
      : stats.ready === 1 ? '1 Drink geht jetzt' : `${stats.ready} Drinks gehen jetzt`;
  const text = empty || !stats.ready
    ? `<div class="hero-text hero-start"><button class="button" type="button" data-action="set-view" data-view="bar" data-focus-key="hero-bar">${empty ? 'Bar einrichten' : 'Bar ergänzen'}</button></div>`
    : `<p class="hero-text">${escapeHtml(recipe.name)}<span>${escapeHtml(ingredientList(recipe))}</span></p>`;
  elements.hero.innerHTML = `
    <button class="hero-drink${HERO_DRINKS.includes(recipe.id) ? '' : ' hero-low'}" type="button" data-action="open-recipe" data-id="${escapeHtml(recipe.id)}" data-focus-key="hero-drink" aria-label="${escapeHtml(recipe.name)} öffnen">${mobileQuery.matches ? picture(recipe, '480px', '', 'fetchpriority="high"') : ''}</button>
    ${text}`;
  return recipe;
}

function renderBar() {
  const stats = globalStats();
  elements.barCount.textContent = stats.selected;
  elements.barSummary.textContent = stats.selected
    ? `${plural(stats.selected, 'Zutat', 'Zutaten')}, ${stats.ready ? `daraus ${stats.ready === 1 ? 'geht 1 Drink' : `gehen ${stats.ready} Drinks`}` : 'daraus geht noch kein Drink'}`
    : 'Wähl aus, was bei dir steht. Mixbar merkt es sich auf diesem Gerät.';

  const best = stats.selected ? purchaseGroups(COCKTAILS.map(recipe => ({ recipe, status: recipeStatus(recipe) })))[0] : null;
  elements.purchaseTip.hidden = Boolean(stats.selected) && !best;
  if (best) {
    elements.purchaseTip.innerHTML = `
      <h3>${escapeHtml(best.name)} bringt dir ${best.entries.length === 1 ? 'einen Drink' : `${best.entries.length} Drinks`} mehr</h3>
      <p>${escapeHtml(best.entries.map(({ recipe }) => recipe.name).join(', '))}</p>
      <button class="button" type="button" data-action="toggle-ingredient" data-id="${escapeHtml(best.id)}" data-focus-key="tip-add">Habe ich</button>`;
  } else if (!stats.selected) {
    const basics = new Set(BAR_BASICS.filter(id => validIngredientIds.has(id)));
    const ready = COCKTAILS.filter(recipe => getRecipeStatus(recipe, basics, ingredientById).key === 'ready').length;
    elements.purchaseTip.innerHTML = `
      <h3>${basics.size} Zutaten reichen für ${ready} Drinks</h3>
      <p>Die Grundausstattung: ${escapeHtml([...basics].map(id => shortLabel(ingredientById.get(id).name)).join(', '))}. Was du nicht hast, nimmst du danach wieder raus.</p>
      ${basicsButton}`;
  }

  // Groups stay the way the user left them; new ones open if something is in them.
  const openGroups = new Map([...elements.ingredientGroups.querySelectorAll('details')].map(group => [group.dataset.category, group.open]));
  const search = normalize(state.ingredientSearch);
  const groupMarkup = [];
  for (const category of INGREDIENT_CATEGORIES) {
    const allItems = BAR_INGREDIENTS.filter(item => item.category === category);
    const visibleItems = allItems.filter(item => !search || normalize(item.name).includes(search));
    if (!visibleItems.length) continue;
    const selectedCount = allItems.filter(item => state.selected.has(item.id)).length;
    const open = search || (openGroups.get(category) ?? true);
    const name = escapeHtml(category);
    groupMarkup.push(`
      <details class="shelf" data-category="${name}"${open ? ' open' : ''}>
        <summary data-focus-key="group-${name}"><h3>${name}</h3><span>${selectedCount} von ${allItems.length}</span></summary>
        <div class="shelf-items">
          ${visibleItems.map(item => `<label class="check"><input type="checkbox" data-action="toggle-ingredient" data-id="${escapeHtml(item.id)}" data-focus-key="ingredient-${escapeHtml(item.id)}"${state.selected.has(item.id) ? ' checked' : ''}><span>${escapeHtml(item.name)}</span></label>`).join('')}
        </div>
        <div class="shelf-actions">
          <button class="link" type="button" data-action="select-category" data-category="${name}" data-focus-key="select-${name}">Alle ${search ? 'gefundenen ' : ''}auswählen</button>
          <button class="link" type="button" data-action="clear-category" data-category="${name}" data-focus-key="clear-${name}">Alle abwählen</button>
        </div>
      </details>`);
  }
  elements.ingredientGroups.innerHTML = groupMarkup.join('') || '<p class="empty">Diese Zutat kommt in keinem Rezept vor.</p>';
  elements.mobileResultsButton.textContent = stats.ready ? `${plural(stats.ready, 'Drink', 'Drinks')} zeigen` : 'Alle Drinks zeigen';
}

function emptyMessage(counts) {
  if (state.mode !== 'all' && counts.all && hasFilters()) {
    return `<div class="empty"><p>Hier passt nichts dazu. Unter „Alle“ ${counts.all === 1 ? 'gibt es einen Treffer' : `gibt es ${counts.all} Treffer`}.</p><button class="button" type="button" data-action="set-mode" data-mode="all">Alle zeigen</button></div>`;
  }
  if (hasFilters()) return '<div class="empty"><p>Dazu gibt es keinen Drink.</p><button class="button" type="button" data-action="reset-filters">Suche und Filter löschen</button></div>';
  if (state.mode === 'favorites') return '<div class="empty"><p>Noch nichts gemerkt. In jedem Rezept steht dafür „Merken“.</p></div>';
  if (!state.selected.size) return `<div class="empty"><p>Dafür muss Mixbar wissen, was du dahast.</p><button class="button" type="button" data-action="set-view" data-view="bar">Bar einrichten</button></div>`;
  return `<div class="empty"><p>${state.mode === 'ready' ? 'Dafür fehlt dir noch etwas. Unter „1 fehlt“ steht, was am meisten bringt.' : 'Mit einer einzelnen Zutat kommt hier gerade nichts dazu.'}</p></div>`;
}

function renderResults() {
  const stats = globalStats();
  const hero = renderHero(stats);
  const entries = searchedRecipes();
  const counts = countModes(entries);
  const matches = filteredRecipes(entries);
  updateControls(counts);

  elements.resultCount.textContent = `${matches.length} ${matches.length === 1 ? 'Cocktail' : 'Cocktails'}`;

  // On phones the opening picture already shows the first drink.
  const listed = mobileQuery.matches && state.mode === 'ready' && !hasFilters() && matches.length > 1
    ? matches.filter(({ recipe }) => recipe !== hero) : matches;
  const grouped = state.mode === 'near';
  const visible = grouped ? listed : listed.slice(0, state.visible);
  if (!visible.length) elements.recipeGrid.innerHTML = emptyMessage(counts);
  else if (grouped) elements.recipeGrid.innerHTML = `<div class="groups">${purchaseGroups(visible).map(purchaseGroup).join('')}</div>`;
  else elements.recipeGrid.innerHTML = `<ul class="tiles">${visible.map(({ recipe, status }) => tile(recipe, status)).join('')}</ul>`;

  const remaining = listed.length - visible.length;
  elements.loadMoreWrap.hidden = remaining <= 0;
  elements.loadMoreButton.textContent = `Weitere zeigen (${remaining})`;
}

function updateControls(counts) {
  for (const button of document.querySelectorAll('[data-action="set-mode"][aria-pressed]')) {
    const mode = button.dataset.mode;
    button.setAttribute('aria-pressed', String(state.view === 'drinks' && mode === state.mode));
    const number = button.querySelector('.number');
    if (number) number.textContent = counts[mode] ?? 0;
  }
  for (const button of document.querySelectorAll('[data-action="set-view"][aria-pressed]')) {
    button.setAttribute('aria-pressed', String(state.view === button.dataset.view));
  }
}

// Placement of the drink next to its name. Narrow glasses leave a column for
// the title, unless a word is too long for it or garnish hangs over the left rim.
const LEFT_GARNISH = new Set(['dark-n-stormy', 'screwdriver', 'gin-fizz', 'tom-collins', 'rum-punch', 'suffering-bastard', 'chartreuse-swizzle']);

function stage(recipe) {
  const longestWord = Math.max(...recipe.name.split(' ').map(word => word.length));
  const narrow = /Highball|Sektglas|Weinglas|Hurricaneglas/.test(recipe.glass);
  if (narrow && longestWord < 9 && !LEFT_GARNISH.has(recipe.id)) return { shape: 'beside', letters: longestWord };
  return { shape: narrow ? 'below-tall' : 'below', letters: recipe.name.length };
}

function ingredientNotes(item) {
  const notes = [];
  if (item.detail && normalize(item.detail) !== normalize(item.label)) {
    const note = DETAIL_NOTES[normalize(item.detail)] ?? item.detail;
    if (note && !item.label.includes(note)) notes.push(note);
  }
  if (item.component === 'side') notes.push('separat servieren');
  if (item.component === 'top' && item.amount) notes.push('aufgießen');
  if (item.component === 'rinse') notes.push('Glas ausspülen, Rest weggießen');
  if (item.component === 'float') notes.push('vorsichtig obenauf');
  if (!item.amount) notes.push('je Glas');
  if (item.optional) notes.push('nach Wunsch');
  return notes;
}

function amountMarkup(text) {
  if (/ (?:cl|ml)$/.test(text)) return `<span class="amount">${escapeHtml(text)}</span>`;
  const [, number = '', unit] = text.match(/^([\d.,–]+ )?(.*)$/);
  return `<span class="amount">${escapeHtml(number)}<span class="unit">${escapeHtml(unit)}</span></span>`;
}

function renderDialog(recipeId) {
  const recipe = byId.get(recipeId);
  if (!recipe) return;
  state.activeRecipeId = recipe.id;
  const favorite = state.favorites.has(recipe.id);
  const options = quantityOptions(recipe);
  if (!options.some(option => option.value === state.activeQuantity)) state.activeQuantity = `portions:${state.servings}`;
  const [quantityMode, quantityValue] = state.activeQuantity.split(':');
  const volume = volumeSummary(recipe, state.activeQuantity);
  const volumeOptions = options.filter(option => option.value.startsWith('volume:'));
  const quantityNote = volume
    ? `Entspricht etwa dem ${decimalFormat.format(Math.round(volume.portions * 10) / 10)}-Fachen einer Portion. Auf 2,5 ml gerundet, zusammen ${decimalFormat.format(volume.total / 10)} cl vor Eis und Schmelzwasser. Ausspülen und separat servierte Zutaten zählen nicht mit.`
    : quantityValue === '1' ? 'Mengen für 1 Portion.' : `Mengen zusammen für ${quantityValue} Portionen. Zubereitung und Garnitur gelten je Glas.`;
  const { shape, letters } = stage(recipe);

  elements.dialogContent.innerHTML = `
    <div class="stage stage-${shape}" style="--letters:${letters}">
      <div class="stage-inner">
        <div class="stage-picture">${picture(recipe, '480px', `${recipe.name} im Glas: ${recipe.glass}`, 'fetchpriority="high"')}</div>
        <button class="link stage-back only-phone" type="button" data-action="close-recipe" data-focus-key="dialog-close">Zurück</button>
        <h2 id="dialogTitle" tabindex="-1">${escapeHtml(recipe.name)}</h2>
        <div class="stage-foot">
          <span>${escapeHtml(recipe.glass)}</span>
          <button class="link" type="button" data-action="toggle-favorite" data-id="${escapeHtml(recipe.id)}" data-focus-key="dialog-favorite" aria-pressed="${favorite}">${favorite ? 'Gemerkt' : 'Merken'}</button>
        </div>
      </div>
    </div>
    <div class="recipe">
      <div class="portions" role="group" aria-label="Portionen" aria-describedby="quantityNote">
        ${SERVINGS.map(value => {
          const pressed = quantityMode === 'portions' && quantityValue === String(value);
          return `<button type="button" data-action="set-portions" data-quantity="portions:${value}" data-focus-key="dialog-portions-${value}" aria-pressed="${pressed}" aria-label="${plural(value, 'Portion', 'Portionen')}">${value}×</button>`;
        }).join('')}
      </div>
      ${volumeOptions.length ? `<label class="volume" for="dialogQuantity">oder auf eine Flüssigmenge rechnen
        <select id="dialogQuantity" data-action="set-quantity" data-focus-key="dialog-quantity" aria-describedby="quantityNote">
          <option value="portions:${quantityMode === 'portions' ? quantityValue : state.servings}"${volume ? '' : ' selected'}>aus</option>
          ${volumeOptions.map(option => `<option value="${option.value}"${option.value === state.activeQuantity ? ' selected' : ''}>${Number(option.value.split(':')[1]) / 10} cl</option>`).join('')}
        </select></label>` : ''}
      <ul class="amounts" aria-label="Zutaten">
        ${recipe.ingredients.map(item => {
          const missing = state.selected.size && !item.optional && !ingredientAvailable(item, state.selected, ingredientById);
          const notes = ingredientNotes(item);
          return `<li>${amountMarkup(scaledAmount(recipe, item, state.activeQuantity))}<span class="what">${escapeHtml(item.label)}${missing ? ' <span class="missing">(fehlt dir)</span>' : ''}${notes.length ? `<small>${escapeHtml(notes.join(', '))}</small>` : ''}</span></li>`;
        }).join('')}
      </ul>
      <p class="quantity-note" id="quantityNote">${escapeHtml(quantityNote)}</p>
      <ol class="steps">${recipe.steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
      <p class="garnish"><b>Garnitur:</b> ${escapeHtml(recipe.garnish === 'Keine Garnitur' ? 'ohne' : recipe.garnish)}</p>
      <p class="origin">${recipe.source
        ? `${escapeHtml(recipe.type)} von der IBA-Liste (${escapeHtml(recipe.ibaCategory)}). <a href="${escapeHtml(recipe.source)}" target="_blank" rel="noopener noreferrer">Originalrezept</a>`
        : `${escapeHtml(recipe.type)}, eigene Hausbar-Variante.`}</p>
    </div>`;
}

// Phones open the recipe as a full-screen dialog, wider screens keep it in the
// panel beside the list. Both show the same content element.
function placeRecipe() {
  const host = mobileQuery.matches ? elements.recipeDialog : elements.recipePanel;
  if (elements.dialogContent.parentElement !== host) host.append(elements.dialogContent);
}

function markCurrentTile() {
  for (const button of document.querySelectorAll('.tile')) {
    if (!mobileQuery.matches && button.dataset.id === state.activeRecipeId) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}

// A history entry per full-screen layer, so the phone's back gesture closes the
// recipe or the bar instead of leaving the page.
const historyLayer = () => window.history?.state?.layer ?? null;
const pushLayer = layer => { if (mobileQuery.matches) window.history?.pushState({ layer }, ''); };
const popLayer = layer => { if (historyLayer() === layer) window.history.back(); };

function openRecipe(recipeId, opener, moveFocus = true) {
  if (!byId.has(recipeId)) return;
  lastDialogFocusKey = opener instanceof HTMLElement ? opener.dataset.focusKey : `open-${recipeId}`;
  state.activeQuantity = `portions:${state.servings}`;
  renderDialog(recipeId);
  if (mobileQuery.matches) {
    if (!elements.recipeDialog.open) {
      elements.recipeDialog.showModal();
      pushLayer('recipe');
    }
    elements.recipeDialog.scrollTop = 0;
    return;
  }
  elements.recipePanel.scrollTop = 0;
  markCurrentTile();
  if (moveFocus) document.getElementById('dialogTitle').focus({ preventScroll: true });
}

function toggleIngredient(id) {
  if (!validIngredientIds.has(id)) return;
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  persistSelected();
  scheduleRender({ bar: true, results: true, dialog: true, focusKey: getFocusKey() });
}

function visibleIngredientsForCategory(category) {
  const search = normalize(state.ingredientSearch);
  return BAR_INGREDIENTS.filter(item => item.category === category && (!search || normalize(item.name).includes(search)));
}

function selectCategory(category) {
  visibleIngredientsForCategory(category).forEach(item => state.selected.add(item.id));
  persistSelected();
  scheduleRender({ bar: true, results: true, dialog: true, focusKey: getFocusKey() });
}

function clearCategory(category) {
  INGREDIENTS.filter(item => item.category === category).forEach(item => state.selected.delete(item.id));
  persistSelected();
  scheduleRender({ bar: true, results: true, dialog: true, focusKey: getFocusKey() });
}

function toggleFavorite(recipeId) {
  if (!validRecipeIds.has(recipeId)) return;
  if (state.favorites.has(recipeId)) state.favorites.delete(recipeId);
  else state.favorites.add(recipeId);
  persistFavorites();
  scheduleRender({ results: true, dialog: true, focusKey: getFocusKey() });
}

// Going back restores the old scroll position; fresh results start at the top.
let startAtTop = false;

const pageSize = () => mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;

function setView(view, { fromHistory = false } = {}) {
  const next = view === 'bar' ? 'bar' : 'drinks';
  if (next === state.view) return;
  state.view = next;
  document.body.dataset.view = next;
  if (next === 'bar') pushLayer('bar');
  else if (!fromHistory) popLayer('bar');
  window.scrollTo({ top: 0 });
  scheduleRender({ results: true });
  (next === 'bar' ? elements.barTitle : elements.catalogTitle).focus({ preventScroll: true });
}

function resetFilters() {
  updateCocktailSearch.cancel();
  state.search = '';
  state.collection = 'all';
  state.type = 'all';
  state.visible = pageSize();
  elements.cocktailSearch.value = '';
  elements.collectionFilter.value = 'all';
  elements.typeFilter.value = 'all';
}

function showResults() {
  startAtTop = historyLayer() === 'bar';
  resetFilters();
  state.mode = globalStats().ready ? 'ready' : 'all';
  writeValue(STORAGE_KEYS.mode, state.mode);
  scheduleRender({ results: true });
  setView('drinks');
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add('is-visible');
  toastTimer = window.setTimeout(() => elements.toast.classList.remove('is-visible'), 2200);
}

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-action]');
  if (!(trigger instanceof HTMLElement)) return;
  const { action } = trigger.dataset;
  if (action === 'toggle-ingredient') toggleIngredient(trigger.dataset.id);
  else if (action === 'select-category') selectCategory(trigger.dataset.category);
  else if (action === 'clear-category') clearCategory(trigger.dataset.category);
  else if (action === 'clear-all') {
    state.selected.clear();
    persistSelected();
    scheduleRender({ bar: true, results: true, dialog: true, focusKey: getFocusKey() });
    showToast('Deine Bar ist leer.');
  } else if (action === 'select-basics') {
    BAR_BASICS.filter(id => validIngredientIds.has(id)).forEach(id => state.selected.add(id));
    persistSelected();
    scheduleRender({ bar: true, results: true, dialog: true, focusKey: getFocusKey() });
    showToast('Grundausstattung ist drin.');
  } else if (action === 'set-mode') {
    state.mode = trigger.dataset.mode;
    state.visible = pageSize();
    writeValue(STORAGE_KEYS.mode, state.mode);
    scheduleRender({ results: true });
    setView('drinks');
  } else if (action === 'reset-filters') {
    resetFilters();
    scheduleRender({ results: true });
    elements.cocktailSearch.focus({ preventScroll: true });
  } else if (action === 'toggle-favorite') toggleFavorite(trigger.dataset.id);
  // A keyboard click reports no detail: only then does focus follow into the panel.
  else if (action === 'open-recipe') openRecipe(trigger.dataset.id, trigger, event.detail === 0);
  else if (action === 'close-recipe') elements.recipeDialog.close();
  else if (action === 'set-portions') setQuantity(trigger.dataset.quantity);
  else if (action === 'load-more') {
    const firstNew = elements.recipeGrid.querySelectorAll('.tile').length;
    state.visible += pageSize();
    renderResults();
    elements.recipeGrid.querySelectorAll('.tile')[firstNew]?.focus({ preventScroll: true });
  } else if (action === 'set-view') setView(trigger.dataset.view);
  else if (action === 'show-results') showResults();
});

function setQuantity(value) {
  const recipe = byId.get(state.activeRecipeId);
  if (!recipe || !quantityOptions(recipe).some(option => option.value === value)) return;
  state.activeQuantity = value;
  scheduleRender({ dialog: true, focusKey: getFocusKey() });
}

document.addEventListener('change', event => {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) return;
  if (target.id === 'servingsSelect' && SERVINGS.includes(Number(target.value))) {
    state.servings = Number(target.value);
    state.activeQuantity = `portions:${state.servings}`;
    writeValue(STORAGE_KEYS.servings, String(state.servings));
    scheduleRender({ dialog: true, focusKey: getFocusKey() });
  } else if (target.dataset.action === 'set-quantity') setQuantity(target.value);
  else if (target.id === 'collectionFilter' || target.id === 'typeFilter') {
    state[target.id === 'typeFilter' ? 'type' : 'collection'] = target.value;
    state.visible = pageSize();
    scheduleRender({ results: true });
  }
});

const updateCocktailSearch = debounce(value => {
  state.search = value.trim();
  state.visible = pageSize();
  scheduleRender({ results: true });
}, SEARCH_WAIT);

const updateIngredientSearch = debounce(value => {
  state.ingredientSearch = value.trim();
  scheduleRender({ bar: true });
}, SEARCH_WAIT);

elements.cocktailSearch.addEventListener('input', event => updateCocktailSearch(event.target.value));
elements.ingredientSearch.addEventListener('input', event => updateIngredientSearch(event.target.value));

elements.cocktailSearch.addEventListener('keydown', event => {
  if (event.key === 'Escape' && elements.cocktailSearch.value) {
    updateCocktailSearch.cancel();
    elements.cocktailSearch.value = '';
    state.search = '';
    scheduleRender({ results: true });
  }
});

elements.recipeDialog.addEventListener('close', () => {
  popLayer('recipe');
  const openerKey = lastDialogFocusKey;
  lastDialogFocusKey = null;
  if (!mobileQuery.matches) return;
  state.activeRecipeId = null;
  window.requestAnimationFrame(() => {
    if (elements.recipeDialog.open) return;
    const opener = focusTarget(openerKey);
    if (opener) opener.focus({ preventScroll: true });
    else focusCatalog();
  });
});

elements.recipePanel.addEventListener('keydown', event => {
  if (event.key === 'Escape') focusTarget(`open-${state.activeRecipeId}`)?.focus();
});

window.addEventListener('popstate', () => {
  const layer = historyLayer();
  if (layer !== 'recipe' && elements.recipeDialog.open) elements.recipeDialog.close();
  else if (!layer) setView('drinks', { fromHistory: true });
  if (startAtTop) window.setTimeout(() => window.scrollTo({ top: 0 }), 50);
  startAtTop = false;
});

// The panel is never empty: it starts with the first drink of the list.
function fillPanel() {
  if (mobileQuery.matches || state.activeRecipeId) return;
  const first = filteredRecipes()[0]?.recipe ?? heroRecipe();
  state.activeQuantity = `portions:${state.servings}`;
  renderDialog(first.id);
}

mobileQuery.addEventListener('change', () => {
  if (elements.recipeDialog.open) elements.recipeDialog.close();
  if (mobileQuery.matches) state.activeRecipeId = null;
  placeRecipe();
  fillPanel();
  state.visible = pageSize();
  scheduleRender({ results: true });
});

function initialize() {
  // Without a remembered tab, start with what can be mixed, if there is anything.
  if (savedMode === null && globalStats().ready) state.mode = 'ready';
  document.body.dataset.view = state.view;
  if (historyLayer()) window.history.replaceState(null, '');
  elements.servingsSelect.innerHTML = SERVINGS.map(value => `<option value="${value}"${value === state.servings ? ' selected' : ''}>${plural(value, 'Portion', 'Portionen')}</option>`).join('');
  const types = [...new Set(COCKTAILS.map(recipe => recipe.type))].sort(collator.compare);
  elements.typeFilter.innerHTML = `<option value="all">Alle</option>${types.map(type => `<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`).join('')}`;
  placeRecipe();
  fillPanel();
  renderBar();
  renderResults();
}

initialize();
