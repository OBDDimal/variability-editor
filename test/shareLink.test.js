import test from 'node:test';
import assert from 'node:assert';
import { compress, decompress } from '../js/io/cm.js';
import { modelToBytes, bytesToModel } from '../js/io/modelCodec.js';
import { encodeModel, decodeModel, isEncodedModel, shareLink } from '../js/io/shareLink.js';

// A reproducible pseudo-random generator, so a failure can be repeated
function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function bigModel(seed, size) {
  const rnd = random(seed);
  const words = ['Cache', 'Log', 'Net', 'Disk', 'Auth', 'Core', 'Query', 'Index', 'Lock', 'Äußerst', '日本'];
  const names = [];
  const make = depth => {
    const name = `${words[Math.floor(rnd() * words.length)]}_${names.length}`;
    names.push(name);
    const node = { name, type: ['mandatory', 'optional'][Math.floor(rnd() * 2)], abstract: rnd() < 0.2 };
    if (depth < 4 && names.length < size && rnd() < 0.6) {
      const kind = ['mandatory', 'optional', 'or', 'xor'][Math.floor(rnd() * 4)];
      node.children = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => make(depth + 1));
      if (kind === 'or' || kind === 'xor') node.children.forEach(child => { child.type = kind; });
    }
    return node;
  };
  const features = make(0);
  features.type = 'mandatory';
  const pick = () => `'${names[Math.floor(rnd() * names.length)]}'`;
  const constraints = Array.from({ length: names.length >> 2 }, () => `${pick()} & !${pick()} => (${pick()} | ${pick()})`);
  return { features, constraints, meta: { name: 'Zürich model', description: 'multi\nline' } };
}

test('the compressor is lossless', () => {
  const rnd = random(7);
  const inputs = [
    new Uint8Array(0),
    Uint8Array.from([0]),
    Uint8Array.from([255, 255, 255, 255]),
    new Uint8Array(5000),
    Uint8Array.from({ length: 3000 }, () => Math.floor(rnd() * 256)),
    new TextEncoder().encode('Feature Feature Feature Feature model '.repeat(200))
  ];
  for (const input of inputs) assert.deepEqual(decompress(compress(input)), input);
});

test('the compressor beats storing text', () => {
  const text = new TextEncoder().encode('FEATURE_MOUNT_LOOP\nFEATURE_MOUNT_LOOP_CREATE\nFEATURE_MOUNT_FSTAB\n'.repeat(20));
  assert.ok(compress(text).length < text.length / 10);
});

test('damaged data is rejected, not trusted', () => {
  assert.throws(() => decompress(Uint8Array.from([255, 255, 255, 255, 255, 255, 1])), /too long/);
  assert.throws(() => decompress(new Uint8Array(0)), /truncated/);
});

test('models of many sizes survive the layout and the compressor', () => {
  for (const [seed, size] of [[1, 1], [2, 10], [3, 80], [4, 600]]) {
    const data = bigModel(seed, size);
    assert.equal(modelToBytes(data)[0], 1, 'uses the compact layout');
    assert.deepEqual(bytesToModel(decompress(compress(modelToBytes(data)))), data);
    assert.deepEqual(decodeModel(encodeModel(data)), data);
  }
});

test('what the compact layout cannot hold is written plainly, still without loss', () => {
  const base = () => ({ features: { name: 'R', type: 'mandatory', abstract: false, children: [{ name: 'A', type: 'optional', abstract: false }] }, constraints: [] });
  const cases = [
    { ...base(), constraints: ["'A' =>  'A'", 'free text', "'Unknown' => 'A'"] }, // odd spacing, no names, unknown name
    (() => { const d = base(); d.features.children[0].attr = { colour: 'red' }; return d; })(), // extra field
    (() => { const d = base(); d.features.children[0].name = 'A\nB'; return d; })(), // line feed in a name
    (() => { const d = base(); delete d.features.children[0].abstract; return d; })() // missing field
  ];
  for (const data of cases) assert.deepEqual(decodeModel(encodeModel(data)), data);
  assert.equal(modelToBytes(cases[1])[0], 0);
  assert.equal(modelToBytes(cases[0])[0], 1, 'odd constraints are kept as text inside the compact layout');
});

test('the link is safe to paste and recognizable', () => {
  const link = shareLink(bigModel(5, 20), 'https://x.dev/app/');
  assert.ok(link.startsWith('https://x.dev/app/?model=v1:'));
  assert.match(link.split('v1:')[1], /^[A-Za-z0-9_-]+$/);
  assert.ok(isEncodedModel('v1:abc') && !isEncodedModel('https://x'));
});

test('damaged links give a readable error', () => {
  assert.throws(() => decodeModel('v1:!!!'), /damaged/);
  assert.throws(() => decodeModel('v1:AAAA'), /damaged/);
});

// Links already handed out must keep opening: this one was written by the first version
test('a link of version 1 still decodes', () => {
  assert.deepEqual(decodeModel('v1:Of-xXr9cTvwxJANlktHbQr0c0nhsB0Bb9sVclZBqcOt0aoW8fMtfuxXEkIhS'), {
    features: { name: 'Car', type: 'mandatory', abstract: false, children: [
      { name: 'Engine', type: 'mandatory', abstract: false },
      { name: 'Radio', type: 'optional', abstract: false, children: [
        { name: 'USB', type: 'or', abstract: false },
        { name: 'CD', type: 'or', abstract: false }
      ] }
    ] },
    constraints: ["'USB' => 'Engine'"],
    meta: { name: 'Demo' }
  });
});
