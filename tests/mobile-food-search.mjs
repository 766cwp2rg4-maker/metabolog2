import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeFoodQuery, matchesFoodQuery } from '../mobile-food-search.js';

test('folds fullwidth characters, case and voiced kana, and collapses whitespace', () => {
  assert.equal(normalizeFoodQuery(' \uFF21b\uFF23\u3000\uFF76\uFF9E\u30CA\t\r\n\uFF11\uFF12\uFF13 '), 'abc \u304c\u306a 123');
  assert.equal(normalizeFoodQuery('\u30fd\u30fe \u30f7'), '\u309d\u309e \u308f\u3099');
  assert.equal(normalizeFoodQuery('\u304B\u3099'), '\u304c');
});

test('finds Oikos Plain regardless of inserted spaces and kana variant', () => {
  const spaced = '\u30aa\u30a4\u30b3\u30b9 \u30d7\u30ec\u30fc\u30f3';
  const compactHiragana = '\u304a\u3044\u3053\u3059\u3077\u308c\u30fc\u3093';
  assert.equal(matchesFoodQuery(compactHiragana, spaced), true);
  assert.equal(matchesFoodQuery(spaced, compactHiragana), true);
  assert.equal(matchesFoodQuery('\u3077\u308c\u30fc\u3093 \u304a\u3044\u3053\u3059', spaced), true);
});

test('matches a dated curry without stripping digits or merging different food names', () => {
  const curry = '\u7121\u6c34\u30ab\u30ec\u30fc20261203';
  assert.equal(matchesFoodQuery('\u7121\u6c34 \u304b\u308c\u30fc \uFF12\uFF10\uFF12\uFF16\uFF11\uFF12\uFF10\uFF13', curry), true);
  assert.equal(matchesFoodQuery('20261204', curry), false);
  assert.equal(matchesFoodQuery('20261203 \u3068\u307e\u3068', curry), false);
  assert.equal(matchesFoodQuery('A-B', 'AB'), false);
});

test('can match keywords across fields but does not match arbitrary joined field text', () => {
  assert.equal(matchesFoodQuery('plain Oikos', 'Oikos', null, 'Plain yogurt'), true);
  assert.equal(matchesFoodQuery('oikosplain', 'Oikos', 'Plain yogurt'), false);
  assert.equal(matchesFoodQuery('apples plain', 'Oikos', 'Plain yogurt'), false);
});

test('blank queries match all and missing/non-string fields do not throw or falsely match', () => {
  assert.equal(matchesFoodQuery('\u3000 \t', null), true);
  assert.equal(matchesFoodQuery(undefined), true);
  assert.equal(matchesFoodQuery('undefined', undefined, null), false);
  assert.equal(matchesFoodQuery('object', {}), false);
});
