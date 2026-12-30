import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as catalog from '../mixbar/data.js';
import * as logic from '../mixbar/recipe-logic.js';
import * as preferences from '../mixbar/preferences.js';

const source = fs.readFileSync(new URL('../mixbar/app.js', import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
// Actual app code with deterministic event/frame/timer delivery. Layout and
// native dialog focus additionally require the documented real-browser checks.
function boot(saved = {}, denied = false) {
  const elements = new Map(), stored = new Map(Object.entries(saved));
  const frames = [], timers = new Map(); let timerId = 0;
  class Element {
    innerHTML = ''; textContent = ''; value = ''; open = false; hidden = false;
    dataset = {}; listeners = new Map(); classList = { add() {}, remove() {} };
    addEventListener(type, callback) { this.listeners.set(type,callback); }
    setAttribute() {} querySelector() { return null; } querySelectorAll() { return []; }
    focus() { document.activeElement = this; } showModal() { this.open = true; }
    getClientRects() { return [1]; }
  }
  const document = { body: { dataset: {} }, activeElement: null, listeners: new Map(),
    addEventListener(type,callback) { this.listeners.set(type,callback); },
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    querySelectorAll() { return []; }, querySelector() { return null; },
  };
  const context = vm.createContext({ ...catalog,...logic,...preferences, console, Intl, Set, Map, JSON, Number, String,
    HTMLElement: Element, HTMLSelectElement: Element, document,
    localStorage: {
      getItem(key) { if (denied) throw Error('denied'); return stored.get(key) ?? null; },
      setItem(key,value) { if (denied) throw Error('denied'); stored.set(key,value); },
    },
    window: { matchMedia: () => ({ matches: false, addEventListener() {} }),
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

test('R6: mobile results clears all conflicting filters and any queued search', () => {
  const app = boot();
  app.run('state.selected = new Set(BAR_BASICS); state.mode = "favorites"; state.collection = "Hausbar"; state.type = "Shot"; state.search = "mojito"; state.visible = 999; updateCocktailSearch("stale query"); showMobileResults();');
  app.flush();
  assert.equal(app.run('state.mode'), 'ready');
  assert.equal(app.run('state.collection'), 'all');
  assert.equal(app.run('state.type'), 'all');
  assert.equal(app.run('state.search'), '');
  assert.equal(app.run('state.mobileView'), 'drinks');
  assert.equal(app.run('filteredRecipes().length'), app.run('globalStats().ready'));
  assert.equal(app.stored.get('mixbar-mode'), 'ready');
  app.run('state.selected.clear(); showMobileResults();'); app.flush();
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
  const app = boot({},true); app.run('toggleIngredient("gin"); toggleFavorite("mojito");'); app.flush();
  assert.equal(app.run('state.selected.has("gin")'), true);
});

test('new servings persist separately from the obsolete volume preference', () => {
  const app = boot({ 'mixbar-volume':'240', 'mixbar-servings':'2' });
  app.run('openRecipe("mojito");');
  assert.equal(app.run('state.activeQuantity'), 'portions:2');
  const select = app.elements.get('servingsSelect'); select.id = 'servingsSelect'; select.value = '4';
  app.document.listeners.get('change')({ target: select }); app.flush();
  assert.equal(app.stored.get('mixbar-servings'), '4');
  assert.match(app.elements.get('dialogContent').innerHTML, /24 Zweige/);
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
