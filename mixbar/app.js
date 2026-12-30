import { COCKTAILS, INGREDIENTS, INGREDIENT_CATEGORIES } from './data.js?v=20261230';
import { SERVINGS, fluidVolume, getRecipeStatus, ingredientAvailable, quantityOptions, scaledAmount, volumeSummary } from './recipe-logic.js?v=20261230';
import { restoreIds } from './preferences.js?v=20261230';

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
const savedMode = readValue(STORAGE_KEYS.mode, 'all');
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
  mobileView: 'drinks',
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
  catalogTitle: document.getElementById('catalogTitle'),
  barSummary: document.getElementById('barSummary'),
  selectedChips: document.getElementById('selectedChips'),
  ingredientGroups: document.getElementById('ingredientGroups'),
  recipeGrid: document.getElementById('recipeGrid'),
  resultCount: document.getElementById('resultCount'),
  resultContext: document.getElementById('resultContext'),
  loadMoreWrap: document.getElementById('loadMoreWrap'),
  loadMoreButton: document.getElementById('loadMoreButton'),
  typeFilter: document.getElementById('typeFilter'),
  readyCountHero: document.getElementById('readyCountHero'),
  nearCountHero: document.getElementById('nearCountHero'),
  selectedCountHero: document.getElementById('selectedCountHero'),
  catalogCountHero: document.getElementById('catalogCountHero'),
  recipeDialog: document.getElementById('recipeDialog'),
  dialogContent: document.getElementById('dialogContent'),
  toast: document.getElementById('toast'),
  mobileResultsButton: document.getElementById('mobileResultsButton'),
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
    if (key.startsWith('dialog-') && !elements.recipeDialog.open) return;
    const target = focusTarget(key);
    if (target) target.focus({ preventScroll: true });
    else if (!elements.recipeDialog.open) {
      if (/^(?:selected-|ingredient-|group-|select-|clear-)/.test(key) && elements.ingredientSearch.getClientRects().length) {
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

function globalStats() {
  let ready = 0;
  let near = 0;
  if (state.selected.size) {
    for (const recipe of COCKTAILS) {
      const status = recipeStatus(recipe).key;
      if (status === 'ready') ready += 1;
      else if (status === 'near') near += 1;
    }
  }
  return { ready, near, selected: state.selected.size, total: COCKTAILS.length };
}

function filteredRecipes() {
  const query = normalize(state.search);
  const matches = [];
  for (const item of searchableCocktails) {
    const { recipe, searchIndex } = item;
    if (query && !searchIndex.includes(query)) continue;
    if (state.collection !== 'all' && recipe.collection !== state.collection) continue;
    if (state.type !== 'all' && recipe.type !== state.type) continue;
    const status = recipeStatus(recipe);
    if (state.mode === 'ready' && status.key !== 'ready') continue;
    if (state.mode === 'near' && status.key !== 'near') continue;
    if (state.mode === 'favorites' && !state.favorites.has(recipe.id)) continue;
    matches.push({ recipe, status });
  }
  matches.sort((a, b) => {
    if (state.selected.size && state.mode === 'all') {
      const rank = { ready: 0, near: 1, missing: 2, unknown: 3 };
      const statusDiff = rank[a.status.key] - rank[b.status.key];
      if (statusDiff) return statusDiff;
      const missingDiff = a.status.missing.length - b.status.missing.length;
      if (missingDiff) return missingDiff;
    }
    return collator.compare(a.recipe.name, b.recipe.name);
  });
  return matches;
}

function statusLabel(status) {
  if (status.key === 'ready') return { className: 'ready', text: 'Jetzt mixbar' };
  if (status.key === 'near') return { className: 'near', text: `${status.missing.length} ${status.missing.length === 1 ? 'Zutat fehlt' : 'Zutaten fehlen'}` };
  if (status.key === 'missing') return { className: 'missing', text: `${status.missing.length} fehlen` };
  return { className: 'unknown', text: 'Bar einrichten' };
}

function glassIcon(glass) {
  const value = normalize(glass);
  if (/highball|hurricane|tiki|irish/.test(value)) {
    return `<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M9 4h22l-3 41a4 4 0 0 1-4 3h-8a4 4 0 0 1-4-3L9 4Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M11 15h18M13 36h14" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".55"/></svg>`;
  }
  if (/tumbler|old fashioned|rocks/.test(value)) {
    return `<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M7 14h26l-3 29a5 5 0 0 1-5 5H15a5 5 0 0 1-5-5L7 14Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9 22h22M11 39h18" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".55"/></svg>`;
  }
  if (/shot/.test(value)) {
    return `<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M11 20h18l-2 25a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3l-2-25Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M13 30h14" stroke="currentColor" opacity=".55"/></svg>`;
  }
  return `<svg viewBox="0 0 40 52" aria-hidden="true"><path d="M5 5h30L20 25 5 5Z" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M20 25v18M12 47h16" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9 10h22" stroke="currentColor" opacity=".55"/></svg>`;
}

function renderBar() {
  const stats = globalStats();
  elements.barSummary.innerHTML = `
    <div class="bar-summary-item"><strong>${stats.selected}</strong><span>Zutaten</span></div>
    <div class="bar-summary-item is-ready"><strong>${stats.ready}</strong><span>Mixbar</span></div>
    <div class="bar-summary-item is-near"><strong>${stats.near}</strong><span>Fast</span></div>`;

  const selected = BAR_INGREDIENTS.filter(item => state.selected.has(item.id));
  elements.selectedChips.innerHTML = selected.length
    ? selected.map(item => `
      <button class="selected-chip" type="button" data-action="toggle-ingredient" data-id="${escapeHtml(item.id)}" data-focus-key="selected-${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} entfernen">
        <span aria-hidden="true">${escapeHtml(item.emoji)}</span><span>${escapeHtml(item.name)}</span><span aria-hidden="true">×</span>
      </button>`).join('')
    : `<p class="selected-empty">Noch nichts ausgewählt. Nutze die Suche oder lade deine Bar-Basics.</p>`;

  const search = normalize(state.ingredientSearch);
  const groupMarkup = [];
  for (const category of INGREDIENT_CATEGORIES) {
    const allItems = BAR_INGREDIENTS.filter(item => item.category === category);
    const visibleItems = allItems.filter(item => !search || normalize(item.name).includes(search));
    if (!visibleItems.length) continue;
    const selectedCount = allItems.filter(item => state.selected.has(item.id)).length;
    const open = Boolean(search || selectedCount);
    groupMarkup.push(`
      <details class="ingredient-group"${open ? ' open' : ''}>
        <summary data-focus-key="group-${escapeHtml(category)}">
          <span>${escapeHtml(category)}</span><span class="group-count">${selectedCount}/${allItems.length}</span>
        </summary>
        <div class="group-actions">
          <button class="group-action" type="button" data-action="select-category" data-category="${escapeHtml(category)}" data-focus-key="select-${escapeHtml(category)}">Sichtbare wählen</button>
          <button class="group-action" type="button" data-action="clear-category" data-category="${escapeHtml(category)}" data-focus-key="clear-${escapeHtml(category)}">Leeren</button>
        </div>
        <div class="ingredient-options">
          ${visibleItems.map(item => {
            const isSelected = state.selected.has(item.id);
            return `<button class="ingredient-button" type="button" data-action="toggle-ingredient" data-id="${escapeHtml(item.id)}" data-focus-key="ingredient-${escapeHtml(item.id)}" aria-pressed="${isSelected}">
              <span class="check" aria-hidden="true">${isSelected ? '✓' : ''}</span><span>${escapeHtml(item.emoji)} ${escapeHtml(item.name)}</span>
            </button>`;
          }).join('')}
        </div>
      </details>`);
  }
  elements.ingredientGroups.innerHTML = groupMarkup.join('') || `<p class="selected-empty">Keine passende Zutat gefunden.</p>`;
  elements.mobileResultsButton.textContent = stats.ready
    ? `${stats.ready} mixbare Drinks anzeigen`
    : 'Cocktail-Katalog anzeigen';
  updateSummary(stats);
}

function renderResults() {
  const matches = filteredRecipes();
  const visible = matches.slice(0, state.visible);
  const stats = globalStats();
  updateSummary(stats);
  updateControls(stats);

  elements.resultCount.textContent = `${matches.length} ${matches.length === 1 ? 'Cocktail' : 'Cocktails'}`;
  const contexts = [];
  if (state.search) contexts.push(`Suche „${state.search}“`);
  if (state.collection !== 'all') contexts.push(state.collection === 'IBA' ? 'Offizielle IBA-Liste' : 'Hausbar-Auswahl');
  if (state.type !== 'all') contexts.push(state.type);
  elements.resultContext.textContent = contexts.length ? contexts.join(' · ') : 'Nach Verfügbarkeit sortiert';

  if (!visible.length) {
    elements.recipeGrid.innerHTML = `
      <div class="empty-state">
        <div><h3>Hier ist gerade nichts im Shaker.</h3><p>Ändere die Suche oder Filter – gesuchte Cocktails bleiben im Modus „Alle“ immer sichtbar, auch wenn Zutaten fehlen.</p></div>
      </div>`;
  } else {
    elements.recipeGrid.innerHTML = visible.map(({ recipe, status }) => recipeCard(recipe, status)).join('');
  }

  const remaining = matches.length - visible.length;
  elements.loadMoreWrap.hidden = remaining <= 0;
  elements.loadMoreButton.textContent = remaining > 0 ? `Weitere anzeigen (${remaining})` : 'Alle angezeigt';
}

function recipeCard(recipe, status) {
  const statusInfo = statusLabel(status);
  const favorite = state.favorites.has(recipe.id);
  const ingredientNames = [...new Set(recipe.ingredients.map(item => item.label))];
  const preview = ingredientNames.slice(0, 4);
  return `
    <article class="recipe-card" data-status="${escapeHtml(status.key)}">
      <div class="card-head">
        <div class="glass-icon">${glassIcon(recipe.glass)}</div>
        <div class="card-title-wrap">
          <div class="card-kicker">
            ${recipe.collection === 'IBA' ? '<span class="mini-badge iba">IBA</span>' : '<span class="mini-badge">Hausbar</span>'}
            <span class="mini-badge">${escapeHtml(recipe.type)}</span>
          </div>
          <h3>${escapeHtml(recipe.name)}</h3>
        </div>
        <button class="icon-button favorite-button" type="button" data-action="toggle-favorite" data-id="${escapeHtml(recipe.id)}" data-focus-key="favorite-${escapeHtml(recipe.id)}" aria-pressed="${favorite}" aria-label="${favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}">
          <span aria-hidden="true">${favorite ? '★' : '☆'}</span>
        </button>
      </div>
      <div class="card-body">
        <p class="card-description">${escapeHtml(recipe.description)}</p>
        <div class="ingredient-preview" aria-label="Wichtigste Zutaten">
          ${preview.map(name => `<span class="ingredient-tag">${escapeHtml(name)}</span>`).join('')}
          ${ingredientNames.length > preview.length ? `<span class="ingredient-tag more">+${ingredientNames.length - preview.length} weitere</span>` : ''}
        </div>
      </div>
      <div class="card-footer">
        <span class="status-label ${statusInfo.className}">${escapeHtml(statusInfo.text)}</span>
        <button class="card-open" type="button" data-action="open-recipe" data-id="${escapeHtml(recipe.id)}" data-focus-key="open-${escapeHtml(recipe.id)}">Rezept ansehen →</button>
      </div>
    </article>`;
}

function updateSummary(stats) {
  elements.readyCountHero.textContent = stats.ready;
  elements.nearCountHero.textContent = stats.near;
  elements.selectedCountHero.textContent = stats.selected;
  elements.catalogCountHero.textContent = stats.total;
}

function updateControls(stats) {
  const counts = { all: stats.total, ready: stats.ready, near: stats.near, favorites: state.favorites.size };
  for (const button of document.querySelectorAll('[data-action="set-mode"]')) {
    const mode = button.dataset.mode;
    button.setAttribute('aria-pressed', String(mode === state.mode));
    const number = button.querySelector('.number');
    if (number) number.textContent = counts[mode] ?? 0;
  }
  for (const button of document.querySelectorAll('[data-action="set-collection"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.collection === state.collection));
  }
}

function renderDialog(recipeId) {
  const recipe = byId.get(recipeId);
  if (!recipe) return;
  state.activeRecipeId = recipe.id;
  const status = recipeStatus(recipe);
  const statusInfo = statusLabel(status);
  const favorite = state.favorites.has(recipe.id);
  const missingItems = status.missing;
  const options = quantityOptions(recipe);
  if (!options.some(option => option.value === state.activeQuantity)) state.activeQuantity = `portions:${state.servings}`;
  const volume = volumeSummary(recipe, state.activeQuantity);
  const quantityNote = volume
    ? `Entspricht etwa dem ${decimalFormat.format(Math.round(volume.portions * 10) / 10)}-Fachen einer Portion. Auf 2,5 ml gerundet, zusammen ${decimalFormat.format(volume.total / 10)} cl vor Eis und Schmelzwasser. Ausspülen und separat servierte Zutaten zählen nicht mit.`
    : `Die Zutatenmengen gelten zusammen für ${state.activeQuantity.split(':')[1]} ${state.activeQuantity === 'portions:1' ? 'Portion' : 'Portionen'}. Zubereitung und Garnitur gelten je Glas.${fluidVolume(recipe) === null ? ' Für dieses Rezept ist keine vollständige Flüssigmenge festgelegt.' : ''}`;

  elements.dialogContent.innerHTML = `
    <div class="dialog-scroll">
      <header class="dialog-heading">
        <div class="dialog-title-wrap">
          <span class="eyebrow">${recipe.collection === 'IBA' ? `IBA · ${escapeHtml(recipe.ibaCategory)}` : 'MIXBAR Hausbar'}</span>
          <h2 id="dialogTitle">${escapeHtml(recipe.name)}</h2>
          <div class="dialog-meta"><span class="mini-badge">${escapeHtml(recipe.type)}</span><span class="mini-badge">${escapeHtml(recipe.glass)}</span></div>
        </div>
        <div class="dialog-actions">
          <button class="icon-button favorite-button" type="button" data-action="toggle-favorite" data-id="${escapeHtml(recipe.id)}" data-focus-key="dialog-favorite" aria-pressed="${favorite}" aria-label="${favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}"><span aria-hidden="true">${favorite ? '★' : '☆'}</span></button>
          <form method="dialog"><button class="icon-button" type="submit" aria-label="Rezept schließen"><span aria-hidden="true">×</span></button></form>
        </div>
      </header>

      <p class="dialog-description">${escapeHtml(recipe.description)}</p>

      <section class="availability-card" aria-labelledby="availabilityTitle">
        <div class="availability-title"><strong id="availabilityTitle" class="status-label ${statusInfo.className}">${escapeHtml(statusInfo.text)}</strong><span>${status.available}/${status.total} Pflichtzutaten vorhanden</span></div>
        ${missingItems.length ? `<div class="missing-list">${missingItems.map(item => `<span class="missing-chip">${escapeHtml(item.label)}</span>`).join('')}</div>` : ''}
      </section>

      <div class="recipe-toolbar">
        <h3>Zutaten</h3>
        <div class="dialog-volume">
          <label for="dialogQuantity">Menge</label>
          <div class="select-wrap"><select id="dialogQuantity" data-action="set-quantity" data-focus-key="dialog-quantity" aria-label="Menge für dieses Rezept" aria-describedby="quantityNote">
            ${options.map(option => `<option value="${option.value}"${option.value === state.activeQuantity ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}
          </select></div>
        </div>
      </div>
      <p class="quantity-note" id="quantityNote">${escapeHtml(quantityNote)}</p>

      <section class="recipe-section ingredient-table" aria-label="Zutatenliste">
        ${recipe.ingredients.map(item => {
          const hasIt = ingredientAvailable(item, state.selected, ingredientById);
          const notes = [];
          if (item.detail && normalize(item.detail) !== normalize(item.label)) notes.push(item.detail);
          if (item.component === 'side') notes.push('separat servieren');
          if (item.component === 'top' && item.amount) notes.push('aufgießen');
          if (item.component === 'rinse') notes.push('Glas ausspülen, Überschuss ausgießen');
          if (item.component === 'float') notes.push('vorsichtig oben auflegen');
          if (!item.amount) notes.push('Angabe je Glas');
          if (item.optional) notes.push('optional');
          return `<div class="ingredient-line">
            <span class="ingredient-amount">${escapeHtml(scaledAmount(recipe, item, state.activeQuantity))}</span>
            <span class="ingredient-name">${escapeHtml(item.label)}${notes.length ? `<small>${escapeHtml(notes.join(' · '))}</small>` : ''}</span>
            <span class="ingredient-state ${hasIt ? 'have' : ''}">${hasIt ? 'vorhanden' : item.optional ? 'optional' : 'fehlt'}</span>
          </div>`;
        }).join('')}
      </section>

      <section class="recipe-section" aria-labelledby="stepsTitle">
        <h3 id="stepsTitle">Zubereitung</h3>
        <ol class="steps-list">${recipe.steps.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
      </section>

      <section class="recipe-section" aria-labelledby="garnishTitle">
        <h3 id="garnishTitle">Garnitur</h3>
        <div class="garnish-row"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21c4-4 6-8 6-12a6 6 0 0 0-12 0c0 4 2 8 6 12Z" stroke="currentColor" stroke-width="1.5"/><path d="M8 8c2 0 4-1 6-3" stroke="currentColor" stroke-width="1.5"/></svg><span>${escapeHtml(recipe.garnish)}</span></div>
        ${recipe.source ? `<a class="source-link" href="${escapeHtml(recipe.source)}" target="_blank" rel="noopener noreferrer">Offizielle IBA-Spezifikation <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14 5h5v5M12 12l7-7M19 14v5H5V5h5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg></a>` : ''}
      </section>
    </div>`;
}

function openRecipe(recipeId, opener) {
  if (!byId.has(recipeId)) return;
  lastDialogFocusKey = opener instanceof HTMLElement ? opener.dataset.focusKey : `open-${recipeId}`;
  state.activeQuantity = `portions:${state.servings}`;
  renderDialog(recipeId);
  if (!elements.recipeDialog.open) elements.recipeDialog.showModal();
}

function toggleIngredient(id) {
  if (!validIngredientIds.has(id)) return;
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  persistSelected();
  scheduleRender({ bar: true, results: true, dialog: elements.recipeDialog.open, focusKey: getFocusKey() });
}

function visibleIngredientsForCategory(category) {
  const search = normalize(state.ingredientSearch);
  return BAR_INGREDIENTS.filter(item => item.category === category && (!search || normalize(item.name).includes(search)));
}

function selectCategory(category) {
  visibleIngredientsForCategory(category).forEach(item => state.selected.add(item.id));
  persistSelected();
  scheduleRender({ bar: true, results: true, focusKey: getFocusKey() });
}

function clearCategory(category) {
  INGREDIENTS.filter(item => item.category === category).forEach(item => state.selected.delete(item.id));
  persistSelected();
  scheduleRender({ bar: true, results: true, focusKey: getFocusKey() });
}

function toggleFavorite(recipeId) {
  if (!validRecipeIds.has(recipeId)) return;
  if (state.favorites.has(recipeId)) state.favorites.delete(recipeId);
  else state.favorites.add(recipeId);
  persistFavorites();
  scheduleRender({ results: true, dialog: elements.recipeDialog.open, focusKey: getFocusKey() });
}

function setMobileView(view) {
  state.mobileView = view === 'bar' ? 'bar' : 'drinks';
  document.body.dataset.mobileView = state.mobileView;
  document.querySelectorAll('[data-action="set-mobile-view"]').forEach(button => {
    button.setAttribute('aria-current', button.dataset.view === state.mobileView ? 'page' : 'false');
  });
  window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function showMobileResults() {
  updateCocktailSearch.cancel();
  state.mode = globalStats().ready ? 'ready' : 'all';
  state.search = '';
  state.collection = 'all';
  state.type = 'all';
  state.visible = mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
  elements.cocktailSearch.value = '';
  elements.typeFilter.value = 'all';
  writeValue(STORAGE_KEYS.mode, state.mode);
  scheduleRender({ results: true });
  setMobileView('drinks');
  window.requestAnimationFrame(() => elements.catalogTitle.focus({ preventScroll: true }));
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
    scheduleRender({ bar: true, results: true, focusKey: getFocusKey() });
    showToast('Deine Bar wurde geleert.');
  } else if (action === 'select-basics') {
    BAR_BASICS.filter(id => validIngredientIds.has(id)).forEach(id => state.selected.add(id));
    persistSelected();
    scheduleRender({ bar: true, results: true, focusKey: getFocusKey() });
    showToast('Bar-Basics sind geladen.');
  } else if (action === 'set-mode') {
    state.mode = trigger.dataset.mode;
    state.visible = mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
    writeValue(STORAGE_KEYS.mode, state.mode);
    scheduleRender({ results: true });
  } else if (action === 'set-collection') {
    state.collection = trigger.dataset.collection;
    state.visible = mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
    scheduleRender({ results: true });
  } else if (action === 'toggle-favorite') toggleFavorite(trigger.dataset.id);
  else if (action === 'open-recipe') openRecipe(trigger.dataset.id, trigger);
  else if (action === 'load-more') {
    state.visible += mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
    scheduleRender({ results: true, focusKey: getFocusKey() });
  } else if (action === 'set-mobile-view') setMobileView(trigger.dataset.view);
  else if (action === 'show-results') showMobileResults();
});

document.addEventListener('change', event => {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) return;
  if (target.id === 'servingsSelect' && SERVINGS.includes(Number(target.value))) {
    state.servings = Number(target.value);
    state.activeQuantity = `portions:${state.servings}`;
    writeValue(STORAGE_KEYS.servings, String(state.servings));
    if (elements.recipeDialog.open) scheduleRender({ dialog: true, focusKey: getFocusKey() });
  } else if (target.dataset.action === 'set-quantity') {
    const recipe = byId.get(state.activeRecipeId);
    if (!recipe || !quantityOptions(recipe).some(option => option.value === target.value)) return;
    state.activeQuantity = target.value;
    if (elements.recipeDialog.open) scheduleRender({ dialog: true, focusKey: getFocusKey() });
  } else if (target.id === 'typeFilter') {
    state.type = target.value;
    state.visible = mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
    scheduleRender({ results: true });
  }
});

const updateCocktailSearch = debounce(value => {
  state.search = value.trim();
  state.visible = mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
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
  state.activeRecipeId = null;
  const openerKey = lastDialogFocusKey;
  lastDialogFocusKey = null;
  window.requestAnimationFrame(() => {
    if (elements.recipeDialog.open) return;
    const opener = focusTarget(openerKey);
    if (opener) opener.focus({ preventScroll: true });
    else focusCatalog();
  });
});

mobileQuery.addEventListener('change', () => {
  state.visible = mobileQuery.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP;
  scheduleRender({ results: true });
});

function initialize() {
  document.body.dataset.mobileView = state.mobileView;
  elements.servingsSelect.innerHTML = SERVINGS.map(value => `<option value="${value}"${value === state.servings ? ' selected' : ''}>${value} ${value === 1 ? 'Portion' : 'Portionen'}</option>`).join('');
  const types = [...new Set(COCKTAILS.map(recipe => recipe.type))].sort(collator.compare);
  elements.typeFilter.innerHTML = `<option value="all">Alle Stile</option>${types.map(type => `<option value="${escapeHtml(type)}">${escapeHtml(type)}</option>`).join('')}`;
  elements.catalogCountHero.textContent = COCKTAILS.length;
  renderBar();
  renderResults();
}

initialize();
