// Minimal PDF writer: one page that shows one RGB image. No dependencies.

const encoder = new TextEncoder();

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// rgb: Uint8Array of pixelWidth * pixelHeight * 3 bytes. The page is
// `width` x `height` points. Resolves with the PDF file as a Uint8Array.
export async function buildPdf({ width, height, pixelWidth, pixelHeight, rgb }) {
  const image = await deflate(rgb);
  const content = `q ${width} 0 0 ${height} 0 0 cm /Im0 Do Q`;
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>`],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    [`<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${image.length} >>\nstream\n`, image, '\nendstream']
  ];

  const parts = [];
  let offset = 0;
  const push = part => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    parts.push(bytes);
    offset += bytes.length;
  };
  push('%PDF-1.4\n');
  const offsets = objects.map((pieces, i) => {
    const start = offset;
    push(`${i + 1} 0 obj\n`);
    pieces.forEach(push);
    push('\nendobj\n');
    return start;
  });
  const xref = offset;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach(start => push(`${String(start).padStart(10, '0')} 00000 n \n`));
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const file = new Uint8Array(offset);
  let at = 0;
  parts.forEach(part => { file.set(part, at); at += part.length; });
  return file;
}
