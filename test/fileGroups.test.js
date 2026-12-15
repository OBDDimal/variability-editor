import test from 'node:test';
import assert from 'node:assert';
import { fileGroups } from '../js/io/fileGroups.js';

test('files are grouped by kind, after the model in every format, and marked stale', () => {
  const files = [
    { path: 'notes.txt', kind: 'note', revision: 'now' },
    { path: 'b.json', kind: 'analysis', revision: 'old' },
    { path: 'a.json', kind: 'analysis', revision: 'now' },
    { path: 'model.dimacs', kind: 'format', revision: 'now' },
    { path: 'car-fact-label.json', kind: 'analysis', revision: 'now' } // the entry there is stands for it
  ];
  const groups = fileGroups({ name: 'car', files, revision: 'now' });
  assert.deepEqual(groups.map(g => [g.id, g.entries.map(e => e.name)]), [
    ['formats', ['car.xml', 'car.json', 'model.dimacs']],
    ['analyses', ['car-fact-label.json', 'a.json', 'b.json']],
    ['misc', ['notes.txt']]
  ]);
  assert.deepEqual(groups[1].entries.slice(1).map(e => e.stale), [false, true]);
  assert.equal(groups[0].entries[0].format, 'featureide');
});
