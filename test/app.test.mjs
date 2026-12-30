import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as catalog from '../mixbar/data.js';
import * as logic from '../mixbar/recipe-logic.js';
import * as preferences from '../mixbar/preferences.js';
import * as notes from '../mixbar/detail-notes.js';

const source = fs.readFileSync(new URL('../mixbar/app.js', import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
// Actual app code with deterministic event/frame/timer delivery. Layout and
// native dialog focus additionally require the documented real-browser checks.
function boot(saved = {}, { denied = false, phone = true } = {}) {
  const elements = new Map(), stored = new Map(Object.entries(saved));
  const frames = [], timers = new Map(); let timerId = 0;
  class Element {
    innerHTML = ''; textContent = ''; value = ''; open = false; hidden = false;
    dataset = {}; listeners = new Map(); classList = { add() {}, remove() {} };
    addEventListener(type, callback) { this.listeners.set(type,callback); }
    setAttribute() {} removeAttribute() {} querySelector() { return null; } querySelectorAll() { return []; }
    focus() { document.activeElement = this; } showModal() { this.open = true; }
    append(child) { child.parentElement = this; }
    getClientRects() { return [1]; }
  }
  const document = { body: { dataset: {} }, activeElement: null, listeners: new Map(),
    addEventListener(type,callback) { this.listeners.set(type,callback); },
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    querySelectorAll() { return []; }, querySelector() { return null; },
  };
  const context = vm.createContext({ ...catalog,...logic,...preferences,...notes, console, Intl, Set, Map, JSON, Number, String,
    HTMLElement: Element, HTMLSelectElement: Element, document,
    localStorage: {
      getItem(key) { if (denied) throw Error('denied'); return stored.get(key) ?? null; },
      setItem(key,value) { if (denied) throw Error('denied'); stored.set(key,value); },
    },
    window: { matchMedia: () => ({ matches: phone, addEventListener() {} }), addEventListener() {},
      requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
      setTimeout(callback) { timers.set(++timerId,callback); return timerId; },
      clearTimeout(id) { timers.delete(id); }, scrollTo() {},
    },
  });
  vm.runInContext(source,context);
  return { elements, stored, document, Element, run: code => vm.runInContext(code,context),
    flush() { while(timers.size) { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(callback => callback()); } while(frames.length) frames.shift()(); },
  };
}

test('R6: showing results from the bar clears all conflicting filters and any queued search', () => {
  const app = boot();
  app.run('state.selected = new Set(BAR_BASICS); state.mode = "favorites"; state.collection = "Hausbar"; state.type = "Shot"; state.search = "mojito"; state.visible = 999; setView("bar"); updateCocktailSearch("stale query"); showResults();');
  app.flush();
  assert.equal(app.run('state.mode'), 'ready');
  assert.equal(app.run('state.collection'), 'all');
  assert.equal(app.run('state.type'), 'all');
  assert.equal(app.run('state.search'), '');
  assert.equal(app.run('state.view'), 'drinks');
  assert.equal(app.run('filteredRecipes().length'), app.run('globalStats().ready'));
  assert.equal(app.stored.get('mixbar-mode'), 'ready');
  app.run('state.selected.clear(); showResults();'); app.flush();
  assert.equal(app.run('state.mode'), 'all');
  assert.equal(app.run('filteredRecipes().length'), 131);
});

test('Escape cancels a pending search instead of bringing the old query back', () => {
  const app = boot(), search = app.elements.get('cocktailSearch');
  search.value = 'mojito'; search.listeners.get('input')({ target: search });
  search.listeners.get('keydown')({ key: 'Escape' }); app.flush();
  assert.equal(app.run('state.search'), '');
  assert.equal(app.run('filteredRecipes().length'), 131);
});

test('R7: removing the last favorite returns focus to the catalog after rerender', () => {
  const app = boot({ 'mixbar-favorites': '["mojito"]', 'mixbar-mode': 'favorites' });
  const opener = new app.Element(); opener.dataset.focusKey = 'open-mojito';
  app.document.activeElement = opener;
  app.run('openRecipe("mojito", document.activeElement); toggleFavorite("mojito");');
  const dialog = app.elements.get('recipeDialog');
  dialog.open = false; dialog.listeners.get('close')(); app.flush();
  assert.equal(app.run('state.activeRecipeId'), null);
  assert.equal(app.document.activeElement, app.elements.get('catalogTitle'));
  assert.equal(app.run('filteredRecipes().length'), 0);
});

test('R8: malformed or blocked persistence permits full app initialization', () => {
  for (const saved of [{ 'cocktail-ingredients':'[{"toString":null},"blue-curacao","kahlua"]' }, { 'mixbar-favorites':'[{},null,"mojito"]' }, { 'mixbar-servings':'999','mixbar-mode':'invalid' }]) {
    const app = boot(saved); assert.equal(app.elements.get('resultCount').textContent,'131 Cocktails');
  }
  const app = boot({}, { denied: true }); app.run('toggleIngredient("gin"); toggleFavorite("mojito");'); app.flush();
  assert.equal(app.run('state.selected.has("gin")'), true);
});

test('new servings persist separately from the obsolete volume preference', () => {
  const app = boot({ 'mixbar-volume':'240', 'mixbar-servings':'2' });
  app.run('openRecipe("mojito");');
  assert.equal(app.run('state.activeQuantity'), 'portions:2');
  const select = app.elements.get('servingsSelect'); select.id = 'servingsSelect'; select.value = '4';
  app.document.listeners.get('change')({ target: select }); app.flush();
  assert.equal(app.stored.get('mixbar-servings'), '4');
  assert.match(app.elements.get('dialogContent').innerHTML.replace(/<[^>]+>/g,''), /24 Zweige/);
  assert.equal(boot({ 'mixbar-volume':'240' }).run('state.servings'), 1);
});

test('every available recipe quantity renders without invalid data or missing variant details', () => {
  const app = boot();
  for (const recipe of catalog.COCKTAILS) {
    for (const option of logic.quantityOptions(recipe)) {
      app.run(`state.activeQuantity = ${JSON.stringify(option.value)}; renderDialog(${JSON.stringify(recipe.id)});`);
      const html = app.elements.get('dialogContent').innerHTML;
      assert(!/NaN|Infinity|undefined/.test(html), recipe.id);
      assert(html.includes('id="quantityNote"'));
    }
  }
  app.run('state.activeQuantity = "volume:240"; renderDialog("dry-martini");');
  assert.match(app.elements.get('dialogContent').innerHTML, /dem 3,4-Fachen einer Portion.*zusammen 24 cl/);
  assert.doesNotMatch(app.elements.get('ingredientGroups').innerHTML, /data-id="water"/);
  app.run('renderDialog("penicillin");');
  assert.match(app.elements.get('dialogContent').innerHTML, /Blended Scotch Whisky/);
  assert.match(app.elements.get('dialogContent').innerHTML, /Rauchiger Islay Scotch/);
  assert.match(app.elements.get('dialogContent').innerHTML, /Lagavulin 16y/);
});

test('phones open the recipe as a dialog, wide screens keep it in the panel', () => {
  const phone = boot();
  assert.equal(phone.run('state.activeRecipeId'), null);
  phone.run('openRecipe("negroni");');
  assert.equal(phone.elements.get('recipeDialog').open, true);
  assert.equal(phone.elements.get('dialogContent').parentElement, phone.elements.get('recipeDialog'));
  const wide = boot({ 'cocktail-ingredients': '["gin","campari","sweet-vermouth"]' }, { phone: false });
  assert.equal(wide.run('state.mode'), 'ready');
  assert.equal(wide.run('state.activeRecipeId'), 'negroni', 'the panel starts with a drink that can be mixed');
  wide.run('openRecipe("mojito");');
  assert.equal(wide.elements.get('recipeDialog').open, false);
  assert.equal(wide.elements.get('dialogContent').parentElement, wide.elements.get('recipePanel'));
  assert.match(wide.elements.get('dialogContent').innerHTML, /Weißer Rum <span class="missing">\(fehlt dir\)/);
});

test('"1 fehlt" lists exactly the drinks a single ingredient completes', () => {
  const app = boot();
  app.run('state.selected = new Set(BAR_BASICS); state.mode = "near";');
  const groups = app.run('purchaseGroups(filteredRecipes()).map(group => [group.id, group.entries.map(entry => entry.recipe.id)])');
  const byId = new Map(catalog.INGREDIENTS.map(item => [item.id, item]));
  const basics = [...app.run('[...BAR_BASICS]')];
  const ready = selected => catalog.COCKTAILS.filter(recipe => logic.getRecipeStatus(recipe, new Set(selected), byId).key === 'ready').map(recipe => recipe.id);
  const before = new Set(ready(basics));
  assert(groups.length > 10);
  for (const [id, recipes] of groups) {
    assert.deepEqual([...recipes].sort(), ready([...basics, id]).filter(recipe => !before.has(recipe)).sort(), id);
  }
  assert.equal(new Set(groups.flatMap(([, recipes]) => [...recipes])).size, app.run('globalStats().near'));
});

test('tab counts follow the search and lead to matches elsewhere', () => {
  const app = boot({ 'cocktail-ingredients': '["gin"]', 'mixbar-mode': 'ready' });
  app.run('state.search = "mojito"; renderResults();');
  assert.equal(app.run('JSON.stringify(countModes(searchedRecipes()))'), '{"ready":0,"near":0,"all":1,"favorites":0}');
  assert.match(app.elements.get('recipeGrid').innerHTML, /gibt es einen Treffer/);
});

test('every recipe has its pictures and every shown detail is German or a proper name', () => {
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const recipe of catalog.COCKTAILS) {
    for (const file of ['400.avif', '800.avif', '400.jpg']) assert(fs.existsSync(new URL(`../mixbar/drinks/${recipe.id}-${file}`, import.meta.url)), `${recipe.id}-${file}`);
    for (const item of recipe.ingredients) {
      const note = item.detail && notes.DETAIL_NOTES[normalize(item.detail)];
      if (note === undefined && item.detail) assert.doesNotMatch(item.detail, /\b(fresh|juice|syrup|white|sugar|cream|or)\b/i, `${recipe.id}: ${item.detail}`);
    }
  }
  assert.equal(fs.readdirSync(new URL('../mixbar/drinks/', import.meta.url)).filter(name => !name.startsWith('.')).length, catalog.COCKTAILS.length * 3);
});
