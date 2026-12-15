import { t } from '../i18n/i18n.js';

// Minimal ZIP writer and reader: UTF-8 names, stored or deflated, no encryption and no
// ZIP64 (below 4 GB).

//   entries: [{ path, data }]  data: a string, Uint8Array or Blob
export async function createZip(entries, date = new Date()) {
  const encoder = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts = [];
  const directory = [];
  let offset = 0;

  for (const { path, data } of entries) {
    const name = encoder.encode(path);
    const raw = new Uint8Array(await new Blob([data]).arrayBuffer());
    const packed = await deflate(raw);
    const method = packed.length < raw.length ? 8 : 0;
    const body = method ? packed : raw;
    // version, flags (UTF-8 names), method, time, date, crc, sizes, name length, extra length
    const common = [[2, 20], [2, 0x0800], [2, method], [2, time], [2, day], [4, crc32(raw)], [4, body.length], [4, raw.length], [2, name.length], [2, 0]];
    const local = record([[4, 0x04034b50], ...common]);
    directory.push(record([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), name);
    parts.push(local, name, body);
    offset += local.length + name.length + body.length;
  }

  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, size], [4, offset], [2, 0]]);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}

// The files of an archive as [{ path, data: Uint8Array }], found through the central
// directory, so archives packed again by other programs are read too
export async function readZip(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const invalid = () => new Error(t('error.zipInvalid'));

  // The end record is followed only by a comment of at most 65535 bytes
  let end = bytes.length - 22;
  while (end >= 0 && bytes.length - end <= 22 + 0xffff && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw invalid();

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error(t('error.zipUnsupported'));
  const decoder = new TextDecoder();
  const entries = [];
  try {
    for (let i = 0; i < count; i++) {
      if (view.getUint32(at, true) !== 0x02014b50) throw invalid();
      const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true);
      const crc = view.getUint32(at + 16, true), size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const local = view.getUint32(at + 42, true);
      const path = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (path.endsWith('/')) continue; // a folder
      if (flags & 1 || (method !== 0 && method !== 8)) throw new Error(t('error.zipUnsupported'));
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const body = bytes.subarray(start, start + size);
      const data = method === 8 ? await inflate(body) : body;
      if (crc32(data) !== crc) throw invalid();
      entries.push({ path, data });
    }
  } catch (error) {
    throw error instanceof RangeError || error instanceof TypeError ? invalid() : error; // cut off or garbled
  }
  return entries;
}

// Little-endian fields given as [bytes, value]
function record(fields) {
  const bytes = new Uint8Array(fields.reduce((sum, [length]) => sum + length, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const [length, value] of fields) {
    if (length === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += length;
  }
  return bytes;
}

const deflate = bytes => through(bytes, new CompressionStream('deflate-raw'));
const inflate = bytes => through(bytes, new DecompressionStream('deflate-raw'));

async function through(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
