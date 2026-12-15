import test from 'node:test';
import assert from 'node:assert';
import { parseBenchmark } from '../js/io/benchmark.js';
import { parseExamples } from '../js/io/featureIdeExamples.js';

test('the benchmark table: one entry per model, openable only as FeatureIDE XML', () => {
  const [xml, splot, uvl] = parseBenchmark([
    'Name;Origin;Version;Domain;Format;Year;Path;NumberOfFeatures;Number_Constraints',
    'automotive2;Knüppel2017;2_1;automotive;FeatureIDE;2017;feature_models/original/a/Knüppel2017-2_1.xml;14010.0;666.0',
    'ubuntu;Mendonca2009;;systems_software;SXFM;2009;feature_models/original/u/14.10.xml;;?',
    'CVE;VarelaVaca2020;;security;SXFM;2020;feature_models/original/s/x.afm;12.0;0.0',
    ''
  ].join('\r\n'));
  assert.deepEqual([xml.name, xml.version, xml.year, xml.features, xml.constraints, xml.openable], ['automotive2', '2_1', 2017, 14010, 666, true]);
  assert.ok(xml.url.endsWith('/feature_models/original/a/Kn%C3%BCppel2017-2_1.xml'), xml.url);
  assert.deepEqual([splot.features, splot.constraints, splot.openable], [-1, -1, false]);
  assert.equal(uvl.openable, false);
  assert.deepEqual([xml.format, splot.format], ['FeatureIDE', 'SXFM']);
});

test('the FeatureIDE examples: project models and history versions, not submodels', () => {
  const blob = (path, size = 1) => ({ path, type: 'blob', size });
  const found = parseExamples(JSON.stringify({ tree: [
    blob('FeatureModels/Car/model.xml', 7), blob('FeatureModels/Car/projectInformation.xml'),
    blob('FeatureModels/Car/.featureide/model.xml/model.xml.xml'), blob('FeatureModels/A/.x/model.xml'),
    blob('FeatureModels/F/history/2017-05-22.xml'), blob('Book/FOP/E v1/model.xml'),
    blob('Server-UVL/model.uvl'), blob('FeatureModels/U/submodels/part.uvl'), { path: 'Server-UVL', type: 'tree' }
  ] }));
  assert.deepEqual(found.map(m => [m.collection, m.name, m.version, m.openable]), [
    ['FeatureModels', 'Car', '', true], ['FeatureModels', 'F', '2017-05-22', true], ['Book', 'FOP/E v1', '', true],
    ['Projects', 'Server-UVL', '', false]
  ]);
  assert.equal(found[0].bytes, 7);
  assert.ok(found[2].url.endsWith('/Book/FOP/E%20v1/model.xml'), found[2].url);
});
