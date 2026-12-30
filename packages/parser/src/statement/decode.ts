// A statement file's bytes as text: UTF-8, UTF-16 with a byte order mark,
// else Windows-1252. Written out so the same bytes read the same on every
// runtime.

export type StatementEncoding = 'utf-8' | 'utf-16' | 'windows-1252';

// 0x80 to 0x9F of Windows-1252; the other bytes are their own code point.
const high = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030,
  0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d,
  0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e,
  0x178,
];

// String.fromCharCode in pieces, as too many arguments overflow the stack.
function fromUnits(units: readonly number[]): string {
  let text = '';
  for (let i = 0; i < units.length; i += 8192) {
    text += String.fromCharCode(...units.slice(i, i + 8192));
  }
  return text;
}

/** Null when the bytes are not valid UTF-8. */
function utf8(bytes: Uint8Array, start: number): string | null {
  const units: number[] = [];
  for (let i = start; i < bytes.length; i += 1) {
    const first = bytes[i] ?? 0;
    if (first < 0x80) {
      units.push(first);
      continue;
    }
    const more =
      first >= 0xc2 && first <= 0xdf
        ? 1
        : first >= 0xe0 && first <= 0xef
          ? 2
          : first >= 0xf0 && first <= 0xf4
            ? 3
            : 0;
    if (more === 0) return null;
    let code = first & (0x3f >> more);
    for (let k = 0; k < more; k += 1) {
      i += 1;
      const next = bytes[i];
      if (next === undefined || (next & 0xc0) !== 0x80) return null;
      code = (code << 6) | (next & 0x3f);
    }
    if (
      (more === 2 && code < 0x800) ||
      (more === 3 && (code < 0x10000 || code > 0x10ffff)) ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      return null;
    }
    if (code < 0x10000) units.push(code);
    else {
      code -= 0x10000;
      units.push(0xd800 | (code >> 10), 0xdc00 | (code & 0x3ff));
    }
  }
  return fromUnits(units);
}

function utf16(bytes: Uint8Array, bigEndian: boolean): string {
  const units: number[] = [];
  for (let i = 2; i + 1 < bytes.length; i += 2) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    units.push(bigEndian ? (a << 8) | b : (b << 8) | a);
  }
  return fromUnits(units);
}

export function decodeStatement(
  bytes: Uint8Array,
): Readonly<{ text: string; encoding: StatementEncoding }> {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: utf16(bytes, false), encoding: 'utf-16' };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: utf16(bytes, true), encoding: 'utf-16' };
  }
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const text = utf8(bytes, bom ? 3 : 0);
  if (text !== null) return { text, encoding: 'utf-8' };
  return {
    text: fromUnits(
      Array.from(bytes, (b) =>
        b >= 0x80 && b <= 0x9f ? (high[b - 0x80] ?? b) : b,
      ),
    ),
    encoding: 'windows-1252',
  };
}
