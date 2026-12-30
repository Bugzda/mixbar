import test from 'node:test';
import assert from 'node:assert/strict';
import { COCKTAILS, INGREDIENTS } from '../mixbar/data.js';
import { fluidVolume, quantityFactor, quantityOptions, scaledAmount, getRecipeStatus, ingredientAvailable, requirementsFor, volumeSummary, MEASURE_STEP } from '../mixbar/recipe-logic.js';

const byId = new Map(INGREDIENTS.map(item => [item.id, item]));
const recipe = id => COCKTAILS.find(item => item.id === id);
const ingredient = (id, itemId) => recipe(id).ingredients.find(item => item.id === itemId);
const amount = (id, itemId, quantity = 'portions:2') => scaledAmount(recipe(id), ingredient(id, itemId), quantity);
const status = (id, ids) => getRecipeStatus(recipe(id), new Set(ids), byId);

test('R1: sparkling mixers are added after shaking; no phantom topping or float', () => {
  for (const [id, mixer] of [['french-75','champagne'],['gin-fizz','soda-water'],['russian-spring-punch','sparkling-wine'],['suffering-bastard','ginger-beer']]) {
    assert.equal(ingredient(id, mixer).component, 'top');
    assert(recipe(id).steps.length >= 2);
  }
  assert.doesNotMatch(recipe('french-75').steps[0], /Champagner/);
  assert.match(recipe('french-75').steps.at(-1), /Champagner/);
  assert.match(recipe('gin-fizz').steps.at(-1), /ohne Eis/);
  assert.match(recipe('tequila-sunrise').steps.at(-1), /Nicht umrühren/);
  assert.doesNotMatch(recipe('black-russian').steps.join(' '), /auffüllen|auflegen|Sahne/);
  assert.equal(recipe('black-russian').ingredients.length, 2);
  assert(!COCKTAILS.some(r => r.steps.some(step => step.includes('vorgesehenen Top-Zutat'))));
});

test('R2: portions scale liquids, sugar, herbs, espresso, ranges and sides together', () => {
  assert.equal(amount('mojito','white-rum'), '9 cl');
  assert.equal(amount('mojito','lime-juice'), '4 cl');
  assert.equal(amount('mojito','sugar'), '4 TL');
  assert.equal(amount('mojito','mint'), '12 Zweige');
  assert.equal(amount('mojito','soda-water'), 'auffüllen');
  assert.equal(amount('old-fashioned','bourbon'), '9 cl');
  assert.equal(amount('old-fashioned','sugar'), '2 Zuckerwürfel');
  assert.equal(amount('espresso-martini','espresso'), '2 Espressi');
  assert.equal(amount('penicillin','ginger'), '4–6 Scheiben');
  assert.equal(amount('porn-star-martini','vanilla-sugar'), '4 Barlöffel');
  assert.equal(amount('porn-star-martini','champagne'), '10 cl');
  assert.equal(amount('daiquiri','sugar','portions:1'), '2 Barlöffel');
  assert.equal(amount('mint-julep','water','portions:1'), '2 TL');
});

test('R2: fluid sum includes measured toppings; ambiguous recipes offer portions only', () => {
  for (const id of ['mojito','espresso-martini','old-fashioned','sazerac','porn-star-martini','gin-fizz','daiquiri']) {
    assert.equal(fluidVolume(recipe(id)), null, id);
    assert(quantityOptions(recipe(id)).every(option => option.value.startsWith('portions:')), id);
    assert.equal(quantityFactor(recipe(id),'volume:240'), 1, 'invalid quantities fall back to original');
  }
  assert.equal(fluidVolume(recipe('french-75')), 120);
  assert.equal(amount('french-75','champagne','volume:240'), '12 cl');
  assert.equal(amount('negroni','gin','volume:240'), '8 cl');
  const withExtras = { ingredients: [
    { amount: { value: 60, unit: 'ml' }, component: 'main' },
    { amount: { value: 30, unit: 'ml' }, component: 'top' },
    { amount: { value: 10, unit: 'ml' }, component: 'rinse' },
    { amount: { value: 50, unit: 'ml' }, component: 'side' },
  ] };
  assert.equal(fluidVolume(withExtras), 90);
  assert.equal(scaledAmount(withExtras, withExtras.ingredients[2], 'volume:240'), '2,75 cl', 'volume targets round to a measurable step');
  assert.equal(scaledAmount(withExtras, withExtras.ingredients[3], 'portions:2'), '10 cl');
  assert.equal(ingredient('sazerac','absinthe').component, 'rinse');
});

test('R3: recipe lists require the ingredients actually used by the instructions', () => {
  assert.equal(status('blue-lagoon',['vodka','triple-sec','lemonade']).key, 'near');
  assert.deepEqual(status('blue-lagoon',['vodka','triple-sec','lemonade']).missing.map(group => group.ids), [['blue-curacao']]);
  assert.equal(status('blue-lagoon',['vodka','blue-curacao','lemonade']).key, 'ready');
  assert.equal(status('caipiroska',['vodka','lime-juice','sugar-syrup']).key, 'near');
  assert.equal(status('caipiroska',['vodka','lime-fruit','sugar']).key, 'ready');
  assert(ingredient('maracuja-caipirinha','lime-fruit'));
  assert(ingredient('maracuja-caipirinha','sugar'));
  assert(ingredient('porn-star-martini','vanilla-sugar'));
  assert(!ingredient('porn-star-martini','vanilla-syrup'));
  assert(ingredient('mai-tai','martinique-molasses-rum'));
  assert(!ingredient('mai-tai','rhum-agricole'));
});

test('R4: broad Scotch and rum selections do not satisfy distinct variants', () => {
  assert.deepEqual(status('penicillin',['scotch','lemon-juice','honey-syrup','ginger']).missing.map(group => group.ids), [['blended-scotch'], ['islay-scotch']]);
  assert.equal(status('penicillin',['blended-scotch','islay-scotch','lemon-juice','honey-syrup','ginger']).key, 'ready');
  assert.equal(ingredientAvailable({ id: 'scotch' },new Set(['islay-scotch']),byId), true);
  assert.equal(ingredientAvailable({ id: 'blended-scotch' },new Set(['islay-scotch']),byId), false);
  assert.equal(requirementsFor(recipe('iba-tiki')).length, 9);
  assert.equal(requirementsFor(recipe('zombie')).length, 9);
  for (const id of ['iba-tiki','zombie']) {
    const broad = new Set(recipe(id).ingredients.map(item => item.id));
    const distinct = id === 'iba-tiki' ? ['havana-profundo','havana-smoky'] : ['jamaican-dark-rum','gold-puerto-rican-rum','demerara-rum'];
    distinct.forEach(item => broad.delete(item)); broad.add('aged-rum'); broad.add('dark-rum');
    assert.equal(getRecipeStatus(recipe(id),broad,byId).missing.length, distinct.length);
  }
});

test('R5: recipe-specific alternatives agree across counts, missing groups and rows', () => {
  for (const id of ['boulevardier','old-fashioned','new-york-sour']) {
    const selected = new Set(recipe(id).ingredients.filter(item => !item.optional).map(item => item.id));
    selected.delete('bourbon'); selected.add('rye-whiskey');
    const result = getRecipeStatus(recipe(id),selected,byId);
    assert.equal(result.key, 'ready');
    assert.equal(result.available, result.total);
    assert.equal(ingredientAvailable(ingredient(id,'bourbon'),selected,byId), true);
  }
  assert.equal(ingredientAvailable(ingredient('mint-julep','bourbon'),new Set(['rye-whiskey']),byId), false);
  assert.equal(ingredientAvailable(ingredient('suffering-bastard','cognac'),new Set(['brandy']),byId), true);
  assert.equal(ingredientAvailable(ingredient('old-cuban','champagne'),new Set(['prosecco']),byId), true);
  assert.equal(ingredientAvailable(ingredient('french-75','champagne'),new Set(['prosecco']),byId), false);
});

test('all recipe quantities remain finite and every missing requirement affects availability', () => {
  for (const r of COCKTAILS) {
    for (const option of quantityOptions(r)) {
      for (const item of r.ingredients) {
        const result = scaledAmount(r,item,option.value);
        assert.equal(typeof result, 'string');
        assert(result.length && !/NaN|Infinity|undefined/.test(result), `${r.id}: ${result}`);
      }
    }
    const required = requirementsFor(r).filter(group => !group.ids.some(id => byId.get(id).alwaysAvailable));
    for (let mask = 0; mask < 2 ** required.length; mask++) {
      const selected = new Set(required.filter((_,n) => mask & (2 ** n)).map(group => group.ids[0]));
      const result = getRecipeStatus(r,selected,byId);
      assert.equal(result.available + result.missing.length, result.total);
      assert.equal(result.key === 'ready', required.every(group => group.ids.some(id => selected.has(id))));
    }
  }
});

test('near requires at least one matching ingredient; water never counts as missing', () => {
  for (const id of ['salt','gin','cola']) {
    for (const r of COCKTAILS) {
      const result = getRecipeStatus(r,new Set([id]),byId);
      if (result.key === 'near') assert(result.available > 0, `${r.id} with only ${id}`);
    }
  }
  assert.equal(status('black-russian',['salt']).key, 'missing');
  assert.equal(status('black-russian',['vodka']).key, 'near');
  assert.equal(status('mint-julep',['bourbon','mint','sugar']).key, 'ready');
  assert.equal(ingredientAvailable(ingredient('mint-julep','water'),new Set(['bourbon']),byId), true);
});

test('fresh citrus provides its juice, but juice does not replace the fruit', () => {
  assert.equal(status('margarita',['tequila','triple-sec','lime-fruit']).key, 'ready');
  assert.equal(status('white-lady',['gin','triple-sec','lemon-fruit']).key, 'ready');
  assert.equal(status('screwdriver',['vodka','orange-fruit']).key, 'ready');
  assert.equal(status('caipirinha',['cachaca','sugar','lime-juice']).key, 'near');
});

test('volume targets are measurable, stay close to the target and report their portions', () => {
  for (const r of COCKTAILS) {
    for (const { value } of quantityOptions(r).filter(option => option.value.startsWith('volume:'))) {
      const { total, portions } = volumeSummary(r,value);
      assert(Math.abs(total - Number(value.split(':')[1])) <= MEASURE_STEP, `${r.id} ${value}: ${total}`);
      assert.equal(total % MEASURE_STEP, 0, r.id);
      assert(portions > 0);
    }
  }
  assert.equal(amount('dry-martini','gin','volume:240'), '20,5 cl');
  assert.equal(volumeSummary(recipe('negroni'),'portions:2'), null);
  assert.equal(amount('dry-martini','gin','portions:1'), '6 cl', 'portions are never rounded');
  assert.equal(ingredient('remember-the-maine','absinthe').component, 'rinse');
  assert.equal(fluidVolume(recipe('remember-the-maine')), 97.5);
});

test('sparkling ingredients are never shaken or stirred hard', () => {
  const sparkling = new Set(['soda-water','prosecco','champagne','sparkling-wine','cola','ginger-ale','ginger-beer','tonic-water','grapefruit-soda','lemonade']);
  for (const r of COCKTAILS.filter(r => r.ingredients.some(item => sparkling.has(item.id)))) {
    const text = r.steps.join(' ');
    assert.doesNotMatch(text, /gründlich/, r.id);
    assert.doesNotMatch(text, /(?:Die|Alle) Zutaten (?:kräftig )?mit Eis (?:kräftig )?shaken/, r.id);
  }
});

test('IBA serving details match the checked source pages', () => {
  for (const [id, glass] of [['americano','Tumbler'],['bloody-mary','Tumbler'],['boulevardier','Cocktailglas'],['chartreuse-swizzle','Highball'],['grand-margarita','Tumbler'],['ve-n-to','Tumbler']]) assert.equal(recipe(id).glass, glass, id);
  for (const id of ['casino','grand-margarita','jungle-bird','tommy-s-margarita','ve-n-to','whiskey-sour']) assert.match(recipe(id).steps.join(' '), /mit Eis (?:gefüllten|füllen)/, id);
  for (const id of ['south-side','spicy-fifty','porn-star-martini']) assert.match(recipe(id).steps.at(-1), /^Doppelt/, id);
  for (const id of ['americano','gin-fizz','spritz']) assert.equal(amount(id,'soda-water','portions:1'), '1 Schuss', id);
  assert.match(recipe('grand-margarita').garnish, /Salzrand/);
  assert.equal(amount('spicy-fifty','chili','portions:1'), '2 Scheiben');
  assert.equal(amount('iba-tiki','ginger','portions:1'), '1 Scheibe');
  assert.equal(amount('sherry-cobbler','orange-fruit','portions:1'), '0,5 Scheibe');
});

test('descriptions name the spirit in the recipe and import fragments are gone', () => {
  assert.match(recipe('cuba-libre').description, /^Weißer Rum/);
  assert.match(recipe('john-collins').description, /Gin/);
  assert.match(recipe('manhattan').description, /Rye/);
  assert.doesNotMatch(recipe('lemon-drop-martini').description, /Zuckerrand/);
  for (const r of COCKTAILS) {
    assert.doesNotMatch(r.garnish, /^a /, r.id);
    for (const item of r.ingredients) assert.doesNotMatch(item.detail ?? '', /^(?:dash|to|few|thin|top up) |\*/i, `${r.id}: ${item.detail}`);
  }
});
