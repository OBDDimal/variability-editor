// A share (0 to 1) as percent in the page's language, with one decimal. Plain 0% and 100%
// mean none and all; what would only round to them says so: <0.1% and >99.9%.
export function formatPercent(ratio) {
  const percent = (value, digits) => value.toLocaleString(document.documentElement.lang,
    { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (ratio === 0 || ratio === 1) return percent(ratio, 0);
  if (ratio < 0.0005) return `<${percent(0.001, 1)}`;
  if (ratio >= 0.9995) return `>${percent(0.999, 1)}`;
  return percent(ratio, 1);
}

// A count (BigInt) as it is read: in full while short, else its first digits and the power
// of ten
export function formatCount(count) {
  const digits = String(count);
  if (digits.length <= 9) return count.toLocaleString(document.documentElement.lang);
  // Rounded to three digits, which can carry over to the next power
  let mantissa = Math.round(Number(digits.slice(0, 4)) / 10) / 100;
  let exponent = digits.length - 1;
  if (mantissa === 10) {
    mantissa = 1;
    exponent++;
  }
  const power = [...String(exponent)].map(digit => '⁰¹²³⁴⁵⁶⁷⁸⁹'[digit]).join('');
  return `≈ ${mantissa.toLocaleString(document.documentElement.lang, { minimumFractionDigits: 2 })} × 10${power}`;
}

// A file size in kilobytes or megabytes
export function formatSize(bytes) {
  const [unit, factor] = bytes < 1024 * 1024 ? ['kilobyte', 1024] : ['megabyte', 1024 * 1024];
  return new Intl.NumberFormat(document.documentElement.lang, { style: 'unit', unit, maximumFractionDigits: 1 }).format(bytes / factor);
}
