import test from 'node:test';
import assert from 'node:assert';
import { searchFeatures, matchRanges, levenshtein } from '../js/model/search.js';

const features = [
  { name: 'RoutingTable', depth: 3 },
  { name: 'Router', depth: 2 },
  { name: 'Route', depth: 4, abstract: true },
  { name: 'Rout', depth: 1 },
  { name: 'Reuters', depth: 1 },
  { name: 'Other', depth: 0 }
];

test('levenshtein', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
});

test('best match first, then the shallower level', () => {
  assert.deepEqual(searchFeatures(features, 'ROUT'), ['Rout', 'Route', 'Router', 'RoutingTable']);
  const tie = [{ name: 'ab1', depth: 3 }, { name: 'ab2', depth: 1 }];
  assert.deepEqual(searchFeatures(tie, 'ab'), ['ab2', 'ab1']);
});

test('substring matches come before loose ones', () => {
  const list = [{ name: 'axbxc', depth: 0 }, { name: 'zzzabczzz', depth: 5 }];
  assert.deepEqual(searchFeatures(list, 'abc'), ['zzzabczzz', 'axbxc']);
});

test('abstract features can be left out', () => {
  assert.ok(!searchFeatures(features, 'rout', { includeAbstract: false }).includes('Route'));
});

test('matchRanges', () => {
  assert.deepEqual(matchRanges('RoutingTable', 'tab'), [[7, 10]]);
  assert.deepEqual(matchRanges('axbxc', 'abc'), [[0, 1], [2, 3], [4, 5]]);
  assert.deepEqual(matchRanges('abxc', 'abc'), [[0, 2], [3, 4]]);
});
