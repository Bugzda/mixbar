import test from 'node:test';
import assert from 'node:assert/strict';
import { readStringArray, restoreIds } from '../mixbar/preferences.js';

test('R8: malformed storage members never reach ID migration or break startup', () => {
  const value = '[{"toString":null},null,42,[],{},"__proto__","constructor","toString","blue-curacao","kahlua","baileys","unknown"]';
  const storage = { getItem: () => value };
  const valid = new Set(['blue-curacao','coffee-liqueur','cream-liqueur']);
  assert.deepEqual([...restoreIds(storage,'ingredients',valid,true)], ['blue-curacao','coffee-liqueur','cream-liqueur']);
  assert.deepEqual([...restoreIds(storage,'favorites',new Set(['blue-curacao']))], ['blue-curacao']);
});

test('invalid JSON, non-arrays and denied storage recover to empty selections', () => {
  for (const value of [null, '', 'invalid', '{}', 'null', '42', '"gin"']) assert.deepEqual(readStringArray({ getItem: () => value }, 'key'), []);
  assert.deepEqual(readStringArray({ getItem() { throw Error('denied'); } }, 'key'), []);
});
