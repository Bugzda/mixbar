import test from 'node:test';
import assert from 'node:assert/strict';
import { COCKTAILS, INGREDIENTS } from '../mixbar/data.js';
import { fluidVolume, quantityFactor, quantityOptions, scaledAmount, getRecipeStatus, ingredientAvailable, requirementsFor } from '../mixbar/recipe-logic.js';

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
  assert.equal(scaledAmount(withExtras, withExtras.ingredients[2], 'volume:240'), '2,67 cl');
  assert.equal(scaledAmount(withExtras, withExtras.ingredients[3], 'portions:2'), '10 cl');
  assert.equal(ingredient('sazerac','absinthe').component, 'rinse');
});

test('R3: recipe lists require the ingredients actually used by the instructions', () => {
  assert.equal(status('blue-lagoon',['vodka','triple-sec','lemon-juice','soda-water']).key, 'near');
  assert.deepEqual(status('blue-lagoon',['vodka','triple-sec','lemon-juice','soda-water']).missing.map(group => group.ids), [['blue-curacao']]);
  assert.equal(status('blue-lagoon',['vodka','blue-curacao','lemon-juice','soda-water']).key, 'ready');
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
    const required = requirementsFor(r);
    for (let mask = 0; mask < 2 ** required.length; mask++) {
      const selected = new Set(required.filter((_,n) => mask & (2 ** n)).map(group => group.ids[0]));
      const result = getRecipeStatus(r,selected,byId);
      assert.equal(result.available + result.missing.length, result.total);
      assert.equal(result.key === 'ready', required.every(group => group.ids.some(id => selected.has(id))));
    }
  }
});
