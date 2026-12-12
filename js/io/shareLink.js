import { compress, decompress } from './cm.js';
import { modelToBytes, bytesToModel } from './modelCodec.js';
import { t } from '../i18n/i18n.js';

// A model carried in a link: `?model=v1:<data>`. The data is the model in a compact binary
// layout (modelCodec.js), compressed (cm.js) and written as base64url. Anyone opening the
// link gets the model without a file or a server. The prefix names the whole recipe: a
// change to the layout or the compressor needs a new prefix, and the old one stays readable.
const PREFIX = 'v1:';

export const isEncodedModel = value => value.startsWith(PREFIX);

// `data`: the model as plain JSON ({ features, constraints, meta? })
export function encodeModel(data) {
  let binary = '';
  compress(modelToBytes(data)).forEach(byte => { binary += String.fromCharCode(byte); });
  return PREFIX + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

// The model of an encoded value
export function decodeModel(value) {
  try {
    const binary = atob(value.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/'));
    return bytesToModel(decompress(Uint8Array.from(binary, ch => ch.charCodeAt(0))));
  } catch {
    throw new Error(t('share.damaged'));
  }
}

// The link that opens `data` in the editor served at `base` (a URL without query)
export function shareLink(data, base) {
  return `${base}?model=${encodeModel(data)}`;
}
