// A small lossless compressor for share links: context mixing, bit by bit, in the manner of
// lpaq. For the few kilobytes of text a model makes it is about 20% smaller than deflate,
// which the browser offers, and the better part of the way to xz or brotli.
//
// Format: the length (varint), then the arithmetic-coded bits. Everything is integer math,
// so every engine computes the same predictions: a link written in one browser decodes in
// any other. Changing anything here (tables, rates, contexts) breaks existing links; give
// such a change a new link version in shareLink.js.

const MAX_LENGTH = 1 << 22; // refuse more when decoding (damaged data must not allocate gigabytes)
const INPUTS = 7; // orders 0 to 4, a word context, and a bias
const CONTEXTS = INPUTS - 1;

// Probabilities are 12 bits (0 to 4095); "stretch" is their logit, "squash" its inverse
const SQUASH_POINTS = [1, 2, 3, 6, 10, 16, 27, 45, 73, 120, 194, 310, 488, 747, 1101, 1546, 2047, 2549, 2994, 3348,
  3607, 3785, 3901, 3975, 4022, 4050, 4068, 4079, 4085, 4089, 4092, 4093, 4094];

function squash(d) {
  if (d > 2047) return 4095;
  if (d < -2047) return 0;
  const weight = d & 127;
  const i = (d >> 7) + 16;
  return (SQUASH_POINTS[i] * (128 - weight) + SQUASH_POINTS[i + 1] * weight + 64) >> 7;
}

const STRETCH = new Int16Array(4096);
{
  let next = 0;
  for (let x = -2047; x <= 2047; x++) {
    for (const p = squash(x); next <= p; next++) STRETCH[next] = x;
  }
  STRETCH.fill(2047, next);
}

// How fast a slot learns: the first updates move it a lot, later ones less
const RATE = Int32Array.from({ length: 32 }, (_, n) => Math.round(65536 / (n + 1.6)));

const mix = (a, b) => (Math.imul(a, 0x2f0b4a27) ^ Math.imul(b + 0x9e3779b1, 0x7feb352d)) >>> 0;

class Predictor {
  constructor(size) {
    this.bits = Math.max(16, Math.min(22, 36 - Math.clz32(size * 16 + 1)));
    this.prob = Array.from({ length: CONTEXTS }, () => new Uint16Array(1 << this.bits).fill(32768));
    this.count = Array.from({ length: CONTEXTS }, () => new Uint8Array(1 << this.bits));
    this.weights = new Int32Array(256 * INPUTS).fill(Math.round(65536 * 0.3));
    this.apm = new Uint16Array(1024 * 33);
    for (let i = 0; i < 1024; i++) for (let j = 0; j < 33; j++) this.apm[i * 33 + j] = squash((j - 16) * 128) * 16;
    this.hash = new Uint32Array(CONTEXTS);
    this.slot = new Int32Array(CONTEXTS);
    this.stretched = new Int32Array(INPUTS);
    this.partial = 1; // the bits of the current byte so far, with a leading 1
    this.bitCount = 0;
    this.last4 = 0; // the last four bytes
    this.before4 = 0; // the four before those
    this.word = 0; // hash of the letters and digits since the last other character
    this.setContexts();
    this.p = this.predict();
  }

  setContexts() {
    const { last4, before4, hash } = this;
    hash[0] = 0;
    hash[1] = mix(last4 & 0xff, 1);
    hash[2] = mix(last4 & 0xffff, 2);
    hash[3] = mix(last4 & 0xffffff, 3);
    hash[4] = mix(last4, 4);
    hash[5] = mix(mix(last4, before4 & 0xffff), this.word + 5);
  }

  // Probability (1 to 4095) that the next bit is 1
  predict() {
    const { partial, weights, stretched } = this;
    const row = partial * INPUTS;
    let dot = 0;
    for (let i = 0; i < CONTEXTS; i++) {
      const slot = ((this.hash[i] + Math.imul(partial, 0x9e3779b1)) >>> 0) >>> (32 - this.bits);
      this.slot[i] = slot;
      stretched[i] = STRETCH[this.prob[i][slot] >> 4];
      dot += stretched[i] * weights[row + i];
    }
    stretched[CONTEXTS] = 256;
    dot += 256 * weights[row + CONTEXTS];
    this.mixed = Math.min(4095, Math.max(1, squash(Math.floor(dot / 65536))));

    // Refine with a table indexed by the previous byte and the position in this one
    const s = STRETCH[this.mixed] + 2048;
    const weight = s & 127;
    const at = ((((this.last4 & 0xff) << 2) | (this.bitCount >> 1)) & 1023) * 33 + (s >> 7);
    this.apmAt = at;
    const refined = (this.apm[at] * (128 - weight) + this.apm[at + 1] * weight) >> 11;
    return Math.min(4095, Math.max(1, (this.mixed + 3 * refined) >> 2));
  }

  // Learns the actual bit and returns the prediction for the next one
  update(bit) {
    const { weights, stretched, apm } = this;
    const row = this.partial * INPUTS;
    const error = ((bit << 12) - this.mixed) * 6;
    for (let i = 0; i < INPUTS; i++) weights[row + i] += (stretched[i] * error + 0x200) >> 10;
    const target = bit ? 65535 : 0;
    for (let i = 0; i < CONTEXTS; i++) {
      const slot = this.slot[i];
      const n = this.count[i][slot];
      this.prob[i][slot] += ((target - this.prob[i][slot]) * RATE[n]) >> 16;
      if (n < 30) this.count[i][slot] = n + 1;
    }
    apm[this.apmAt] += (target - apm[this.apmAt]) >> 6;
    apm[this.apmAt + 1] += (target - apm[this.apmAt + 1]) >> 6;

    this.partial = (this.partial << 1) | bit;
    this.bitCount++;
    if (this.partial >= 256) {
      const byte = this.partial & 255;
      this.before4 = ((this.before4 << 8) | (this.last4 >>> 24)) >>> 0;
      this.last4 = ((this.last4 << 8) | byte) >>> 0;
      const alphanumeric = (byte >= 97 && byte <= 122) || (byte >= 65 && byte <= 90) || (byte >= 48 && byte <= 57);
      this.word = alphanumeric ? (Math.imul(this.word, 0x2f0b4a27) + byte + 1) >>> 0 : 0;
      this.partial = 1;
      this.bitCount = 0;
      this.setContexts();
    }
    this.p = this.predict();
    return this.p;
  }
}

// The split of the coding interval [low, high] at the probability `p` (12 bits) of a 1
function split(low, high, p) {
  const range = high - low;
  const p16 = p * 16;
  return low + Math.floor(range / 65536) * p16 + Math.floor(((range % 65536) * p16) / 65536);
}

export function compress(bytes) {
  const out = [];
  for (let length = bytes.length; ; length = Math.floor(length / 128)) {
    out.push(length >= 128 ? (length % 128) | 128 : length);
    if (length < 128) break;
  }
  const predictor = new Predictor(bytes.length);
  let low = 0;
  let high = 0xffffffff;
  for (const byte of bytes) {
    for (let b = 7; b >= 0; b--) {
      const bit = (byte >> b) & 1;
      const middle = split(low, high, predictor.p);
      if (bit) high = middle;
      else low = middle + 1;
      while (((low ^ high) & 0xff000000) === 0) {
        out.push(high >>> 24);
        low = (low << 8) >>> 0;
        high = ((high << 8) | 255) >>> 0;
      }
      predictor.update(bit);
    }
  }
  out.push(low >>> 24); // enough: the decoder reads missing bytes as 255
  return Uint8Array.from(out);
}

export function decompress(data) {
  let position = 0;
  let length = 0;
  for (let scale = 1; ; scale *= 128) {
    if (position >= data.length) throw new Error('truncated');
    const byte = data[position++];
    length += (byte & 127) * scale;
    if (length > MAX_LENGTH) throw new Error('too long');
    if (byte < 128) break;
  }
  const next = () => data[position++] ?? 255;
  const predictor = new Predictor(length);
  let low = 0;
  let high = 0xffffffff;
  let x = 0;
  for (let i = 0; i < 4; i++) x = ((x << 8) | next()) >>> 0;
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      const middle = split(low, high, predictor.p);
      const bit = x <= middle ? 1 : 0;
      if (bit) high = middle;
      else low = middle + 1;
      while (((low ^ high) & 0xff000000) === 0) {
        low = (low << 8) >>> 0;
        high = ((high << 8) | 255) >>> 0;
        x = ((x << 8) | next()) >>> 0;
      }
      byte = (byte << 1) | bit;
      predictor.update(bit);
    }
    out[i] = byte;
  }
  return out;
}
