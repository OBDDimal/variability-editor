import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeFeatureIDE } from '../js/io/featureIdeExport.js';
import { parseModel, detectFormat, FORMATS } from '../js/io/formats.js';
import { buildPdf } from '../js/export/pdf.js';
import { parseConstraint } from '../js/model/constraintFormat.js';
import { baseName } from '../js/io/fileAccess.js';
import { documentName } from '../js/model/meta.js';

const model = {
  features: {
    name: 'Root', type: 'mandatory', abstract: true,
    children: [
      { name: 'A & B', type: 'mandatory' },
      { name: 'G', type: 'optional', children: [{ name: 'G1', type: 'or' }, { name: 'G2', type: 'or' }] },
      { name: 'H', type: 'optional', children: [{ name: 'H1', type: 'xor' }, { name: 'H2', type: 'xor' }] }
    ]
  },
  constraints: ["'A & B' & 'G1' => !'H1' | 'H2'", 'not a constraint (']
};

test('FeatureIDE export writes groups, attributes and constraints and reports what it drops', () => {
  const { text, warnings } = serializeFeatureIDE(model);
  assert.match(text, /<and abstract="true" mandatory="true" name="Root">/);
  assert.match(text, /<feature mandatory="true" name="A &amp; B"\/>/);
  assert.match(text, /<or name="G">/);
  assert.match(text, /<alt name="H">/);
  assert.match(text, /<imp><conj><var>A &amp; B<\/var><var>G1<\/var><\/conj><disj><not><var>H1<\/var><\/not><var>H2<\/var><\/disj><\/imp>/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /1 constraint could not be converted/);
});

test('mixed group kinds are reported', () => {
  const mixed = { features: { name: 'R', type: 'mandatory', children: [{ name: 'X', type: 'or' }, { name: 'Y', type: 'optional' }] }, constraints: [] };
  const { warnings } = serializeFeatureIDE(mixed);
  assert.match(warnings[0], /mix group kinds/);
});

test('parseConstraint builds the syntax tree', () => {
  assert.deepEqual(parseConstraint("'A' => !'B'"), { op: '=>', operands: [{ name: 'A' }, { not: { name: 'B' } }] });
  assert.throws(() => parseConstraint("'A' &"));
});

test('JSON format: detection, auto parse and validation', () => {
  const json = JSON.stringify({ features: { name: 'R', children: [{ name: 'X', type: 'optional' }] } });
  assert.equal(detectFormat(json).id, 'json');
  assert.equal(detectFormat('<featureModel/>').id, 'featureide');
  const parsed = parseModel(json);
  assert.equal(parsed.features.type, 'mandatory');
  assert.equal(parsed.format, 'json');
  assert.throws(() => parseModel('{"nope": 1}'), /"features" tree/);
  assert.throws(() => parseModel('{', 'json'), /Not valid JSON/);
  assert.throws(() => parseModel('hello'), /not recognised/);
  const out = FORMATS.find(f => f.id === 'json').serialize(parsed);
  assert.deepEqual(JSON.parse(out.text).features.name, 'R');
});

test('buildPdf writes a structurally valid file', async () => {
  const rgb = new Uint8Array(4 * 2 * 3).fill(255);
  const pdf = await buildPdf({ width: 100, height: 50, pixelWidth: 4, pixelHeight: 2, rgb });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  const startxref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(startxref, startxref + 4), 'xref');
  const offsets = [...text.slice(startxref).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]));
  assert.equal(offsets.length, 5);
  offsets.forEach((offset, i) => assert.equal(text.slice(offset, offset + 7), `${i + 1} 0 obj`));
});

test('baseName strips directories and the extension', () => {
  assert.equal(baseName('C:\\models\\Berkeley DB.xml'), 'Berkeley DB');
  assert.equal(baseName('a/b/model.v2.json'), 'model.v2');
  assert.equal(baseName('.xml'), 'feature-model');
});

test('meta information round-trips through JSON and is limited by FeatureIDE', async () => {
  const { FeatureModel } = await import('../js/model/featureModel.js');
  const json = FORMATS.find(f => f.id === 'json');
  const withMeta = new FeatureModel({ ...model, meta: { name: ' Shop ', author: '', description: 'Line 1\nLine <2>', unknown: 'x' } });
  assert.deepEqual(withMeta.meta, { name: 'Shop', description: 'Line 1\nLine <2>' });
  const parsed = parseModel(json.serialize(withMeta.toJSON()).text);
  assert.deepEqual(parsed.meta, withMeta.meta);
  assert.equal(new FeatureModel(model).toJSON().meta, undefined);

  const { text, warnings } = serializeFeatureIDE(withMeta.toJSON());
  assert.match(text, /<comments>\s*<c>Line 1<\/c>\s*<c>Line &lt;2&gt;<\/c>\s*<\/comments>/);
  assert.ok(warnings.some(w => /name and author/.test(w)));

  withMeta.setMeta({});
  assert.deepEqual(withMeta.meta, {});
});

test('a project is named by its meta data, its file, or for model.xml its root feature', () => {
  const data = { features: { name: 'BerkeleyDb' } };
  assert.equal(documentName('car', data), 'car');
  assert.equal(documentName('Model', data), 'BerkeleyDb');
  assert.equal(documentName('car', { ...data, meta: { name: 'My car' } }), 'My car');
});
