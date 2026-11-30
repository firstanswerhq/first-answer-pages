/**
 * addon-review-kit tasks 6 to 9: the QR encoder in server/lib/qr.js. A test-only decoder below reads the matrix back
 * with its own code (its own GF(256), masks, function areas and zigzag): it reads the format word to find the mask,
 * undoes the mask, walks the zigzag, deinterleaves, checks every Reed-Solomon block has zero syndromes, and reads the
 * bit stream. The printed card must still be scanned with two phones before this goes live.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

import {
  CAPACITY_M, MAX_BYTES, FORMAT_MASK, BLOCKS_M, QR_LABEL, sizeOf, dataCodewords, chooseVersion, bitStream,
  makeBlocks, interleave, alignmentPositions, formatBits, versionBits, functionMatrix, dataPositions, totalCodewords,
  penalty, encode, qrSvg, textBytes, placeData, applyMask, finderLikeCount,
} from '../server/lib/qr.js';
import { readFileSync } from 'node:fs';

/** The reference matrix made with an independent library (python qrcode 8.2), test/fixtures/qr-reference-gpage.json. */
const REFERENCE = JSON.parse(readFileSync(new URL('./fixtures/qr-reference-gpage.json', import.meta.url), 'utf8'));

// ---- a test-only GF(256) and checker ------------------------------------------------------------------------------

const T_EXP = [];
const T_LOG = [];
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    T_EXP[i] = x;
    T_LOG[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11D : 0);
    x &= 0xFF;
  }
}
const tMul = (a, b) => (a === 0 || b === 0 ? 0 : T_EXP[(T_LOG[a] + T_LOG[b]) % 255]);

/** True when every syndrome of the codeword (data then error correction, highest power first) is zero. */
function zeroSyndromes(codeword, ecCount) {
  for (let k = 0; k < ecCount; k += 1) {
    let s = 0;
    const root = T_EXP[k % 255];
    for (const c of codeword) s = tMul(s, root) ^ c; // Horner's rule at a^k
    if (s !== 0) return false;
  }
  return true;
}

/** Polynomial remainder over GF(2) (for the BCH checks). */
function mod2(value, generator) {
  const gLen = generator.toString(2).length;
  let v = value;
  while (v.toString(2).length >= gLen) v ^= generator << (v.toString(2).length - gLen);
  return v;
}

// ---- a test-only decoder -------------------------------------------------------------------------------------------

const T_MASKS = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];
// The alignment centers, listed (ISO/IEC 18004 Annex E), to cross-check the encoder's computed ones.
const T_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

function tFunctionMap(version) {
  const size = 17 + 4 * version;
  const f = Array.from({ length: size }, () => new Array(size).fill(false));
  const box = (r0, c0, r1, c1) => {
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) f[r][c] = true;
  };
  box(0, 0, 8, 8); // finder, separator, format
  box(0, size - 8, 8, size - 1);
  box(size - 8, 0, size - 1, 8); // includes the dark module
  for (let k = 0; k < size; k += 1) { f[6][k] = true; f[k][6] = true; }
  const a = T_ALIGN[version];
  for (const r of a) {
    for (const c of a) {
      if ((r === 6 && c === 6) || (r === 6 && c === a.at(-1)) || (r === a.at(-1) && c === 6)) continue;
      box(r - 2, c - 2, r + 2, c + 2);
    }
  }
  if (version >= 7) {
    box(0, size - 11, 5, size - 9);
    box(size - 11, 0, size - 9, 5);
  }
  return f;
}

function readFormat(m) {
  const size = m.length;
  let first = 0;
  let second = 0;
  const at = (x, y) => (m[y][x] ? 1 : 0);
  for (let i = 0; i <= 5; i += 1) first |= at(8, i) << i;
  first |= at(8, 7) << 6;
  first |= at(8, 8) << 7;
  first |= at(7, 8) << 8;
  for (let i = 9; i < 15; i += 1) first |= at(14 - i, 8) << i;
  for (let i = 0; i < 8; i += 1) second |= at(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i += 1) second |= at(8, size - 15 + i) << i;
  return { first, second };
}

/** Level M words for each mask, worked out here with BCH(15,5) and the design's mask. */
const T_FORMAT = Array.from({ length: 8 }, (_, mask) => {
  const data = mask; // level M's bits are 00
  return ((data << 10) | mod2(data << 10, 0x537)) ^ 0b101010000010010;
});

function decode(m) {
  const size = m.length;
  const version = (size - 17) / 4;
  assert.ok(Number.isInteger(version) && version >= 1 && version <= 10, `size ${size}`);
  const { first, second } = readFormat(m);
  assert.equal(first, second, 'both format copies agree');
  const mask = T_FORMAT.indexOf(first);
  assert.ok(mask !== -1, `format word ${first.toString(2)} is a level-M word`);
  assert.equal(m[size - 8][8], true, 'the dark module');
  if (version >= 7) {
    let bits = 0;
    for (let i = 0; i < 18; i += 1) bits |= (m[Math.floor(i / 3)][size - 11 + (i % 3)] ? 1 : 0) << i;
    assert.equal(bits >>> 12, version, 'version information');
    assert.equal(mod2(bits, 0x1F25), 0, 'version BCH');
  }
  const f = tFunctionMap(version);
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let v = 0; v < size; v += 1) {
      const row = upward ? size - 1 - v : v;
      for (const col of [right, right - 1]) {
        if (f[row][col]) continue;
        bits.push(m[row][col] !== T_MASKS[mask](row, col));
      }
    }
  }
  const { ec, groups } = BLOCKS_M[version];
  const sizes = groups.flatMap(([count, n]) => new Array(count).fill(n));
  const totalCw = sizes.reduce((a, b) => a + b, 0) + ec * sizes.length;
  const cw = [];
  for (let i = 0; i < totalCw; i += 1) {
    let b = 0;
    for (let k = 0; k < 8; k += 1) b = (b << 1) | (bits[i * 8 + k] ? 1 : 0);
    cw.push(b);
  }
  // Deinterleave.
  const blocks = sizes.map(() => ({ data: [], ec: [] }));
  let at = 0;
  for (let i = 0; i < Math.max(...sizes); i += 1) for (let b = 0; b < sizes.length; b += 1) if (i < sizes[b]) blocks[b].data.push(cw[at++]);
  for (let i = 0; i < ec; i += 1) for (let b = 0; b < sizes.length; b += 1) blocks[b].ec.push(cw[at++]);
  for (const b of blocks) assert.ok(zeroSyndromes([...b.data, ...b.ec], ec), 'every block has zero syndromes');
  // The bit stream.
  const data = blocks.flatMap(b => b.data);
  const stream = data.flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(k => (b >>> k) & 1));
  let p = 0;
  const take = n => { let v = 0; for (let k = 0; k < n; k += 1) v = (v << 1) | stream[p++]; return v; };
  assert.equal(take(4), 0b0100, 'byte mode');
  const count = take(version <= 9 ? 8 : 16);
  const bytes = [];
  for (let k = 0; k < count; k += 1) bytes.push(take(8));
  return { version, mask, text: new TextDecoder().decode(new Uint8Array(bytes)) };
}

const linkOf = n => {
  const base = 'https://g.page/r/';
  return base + 'Ab3dEfGh1JkLmN0pQrStUvWxYz'.repeat(20).slice(0, n - base.length);
};

// ---- task 6: capacity, version, bit stream, Reed-Solomon, interleaving --------------------------------------------

test('task 6: the capacity table (from the design) and the version choice', () => {
  assert.deepEqual(CAPACITY_M, [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
  assert.equal(MAX_BYTES, 213);
  assert.equal(chooseVersion(1), 1);
  assert.equal(chooseVersion(14), 1);
  assert.equal(chooseVersion(15), 2);
  assert.equal(chooseVersion(62), 4);
  assert.equal(chooseVersion(63), 5);
  assert.equal(chooseVersion(213), 10);
  assert.throws(() => chooseVersion(214));
  assert.throws(() => chooseVersion(0));
});

test('task 6: the block table adds up to the data codewords worked out from the capacities', () => {
  for (let v = 1; v <= 10; v += 1) {
    const { groups } = BLOCKS_M[v];
    assert.equal(groups.reduce((sum, [count, n]) => sum + count * n, 0), dataCodewords(v), `v${v}`);
    // Bytes at the capacity just fit; one more byte does not.
    const bits = 4 + (v <= 9 ? 8 : 16) + 8 * CAPACITY_M[v];
    assert.ok(bits <= dataCodewords(v) * 8 && bits + 8 > dataCodewords(v) * 8, `v${v}`);
  }
});

test('task 6: the bit stream for a short string', () => {
  // "A": 0100 | 00000001 | 01000001 | 0000, then pad bytes.
  assert.deepEqual(bitStream(textBytes('A'), 1), [0x40, 0x14, 0x10, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC, 0x11, 0xEC]);
  assert.equal(bitStream(textBytes('A'), 1).length, 16);
  // Version 10 has a 16-bit count.
  const ten = bitStream(textBytes('x'.repeat(200)), 10);
  assert.equal(ten.length, dataCodewords(10));
  assert.deepEqual(ten.slice(0, 3), [0x40, 0x0C, 0x87]); // 0100 0000000011001000 0111 1000 (x = 0x78)
});

test('task 6: every block has zero syndromes (test-only checker), and interleaving keeps every codeword', () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 10 }), fc.integer({ min: 0, max: 255 }), (v, seed) => {
    const data = Array.from({ length: dataCodewords(v) }, (_, i) => (i * 37 + seed) & 0xFF);
    const blocks = makeBlocks(data, v);
    for (const b of blocks) assert.ok(zeroSyndromes([...b.data, ...b.ec], BLOCKS_M[v].ec));
    const all = interleave(blocks);
    assert.equal(all.length, dataCodewords(v) + BLOCKS_M[v].ec * blocks.length);
  }), { numRuns: 100 });
});

// ---- task 7: the matrix --------------------------------------------------------------------------------------------

test('task 7: size, finder patterns, timing patterns and the dark module', () => {
  for (let v = 1; v <= 10; v += 1) {
    const { size, modules, isFunction } = functionMatrix(v);
    assert.equal(size, sizeOf(v));
    assert.equal(size, 17 + 4 * v);
    for (const [x0, y0] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      for (let dy = 0; dy < 7; dy += 1) {
        for (let dx = 0; dx < 7; dx += 1) {
          const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          assert.equal(modules[y0 + dy][x0 + dx], ring !== 2, `v${v} finder at ${x0},${y0}`);
        }
      }
    }
    for (let k = 8; k < size - 8; k += 1) {
      assert.equal(modules[6][k], k % 2 === 0, 'timing row');
      assert.equal(modules[k][6], k % 2 === 0, 'timing column');
    }
    assert.equal(modules[size - 8][8], true, 'dark module');
    assert.equal(isFunction[size - 8][8], true);
  }
});

test('task 7: the alignment centers equal the listed ones, and the function areas match the test map', () => {
  for (let v = 1; v <= 10; v += 1) {
    assert.deepEqual(alignmentPositions(v), T_ALIGN[v], `v${v}`);
    const { isFunction } = functionMatrix(v);
    assert.deepEqual(isFunction, tFunctionMap(v), `v${v}`);
  }
});

test('task 7: the data modules equal the codeword bits plus the remainder bits', () => {
  const remainder = [null, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
  for (let v = 1; v <= 10; v += 1) {
    const { ec, groups } = BLOCKS_M[v];
    const blocks = groups.reduce((n, [count]) => n + count, 0);
    const total = dataCodewords(v) + ec * blocks;
    assert.equal(totalCodewords(v), total, `v${v} total codewords`);
    assert.equal(dataPositions(functionMatrix(v).isFunction).length, total * 8 + remainder[v], `v${v}`);
  }
});

// ---- task 8: masks, penalty, format and version information -------------------------------------------------------

test('task 8: the level-M format words, with the design\'s check value for mask 0', () => {
  assert.equal(formatBits(0), FORMAT_MASK, 'mask 0 gives the design\'s value');
  assert.equal(FORMAT_MASK, 0b101010000010010);
  assert.deepEqual(Array.from({ length: 8 }, (_, m) => formatBits(m)), [
    0b101010000010010, 0b101000100100101, 0b101111001111100, 0b101101101001011,
    0b100010111111001, 0b100000011001110, 0b100111110010111, 0b100101010100000,
  ]);
});

test('task 8: BCH checksum property of the format and version words', () => {
  const words = [];
  for (let mask = 0; mask < 8; mask += 1) {
    const raw = formatBits(mask) ^ FORMAT_MASK;
    assert.equal(raw >>> 10, mask, 'level M (00) and the mask');
    assert.equal(mod2(raw, 0x537), 0, 'divisible by the generator');
    words.push(formatBits(mask));
  }
  for (let a = 0; a < 8; a += 1) {
    for (let b = a + 1; b < 8; b += 1) {
      const diff = (words[a] ^ words[b]).toString(2).replace(/0/gu, '').length;
      assert.ok(diff >= 3, `masks ${a} and ${b} differ in ${diff} bits`);
    }
  }
  for (let v = 7; v <= 10; v += 1) {
    assert.equal(versionBits(v) >>> 12, v);
    assert.equal(mod2(versionBits(v), 0x1F25), 0);
  }
});

test('task 8: the mask chosen has the lowest penalty', () => {
  for (const text of ['https://g.page/r/abc/review', linkOf(60), linkOf(150)]) {
    const { mask, penalties, modules } = encode(text);
    assert.equal(penalties.length, 8);
    assert.equal(penalties[mask], Math.min(...penalties));
    assert.equal(penalty(modules), penalties[mask]);
  }
});

// ---- task 9: encode, the SVG, and the round trip --------------------------------------------------------------------

test('task 9: links of 20, 60, 120 and 200 bytes round-trip through the test decoder', () => {
  for (const n of [20, 60, 120, 200]) {
    const link = linkOf(n);
    assert.equal(textBytes(link).length, n);
    const { modules, version, mask } = encode(link);
    const out = decode(modules);
    assert.equal(out.text, link, `${n} bytes`);
    assert.equal(out.version, version);
    assert.equal(out.mask, mask);
  }
});

test('task 9: property: printable ASCII up to 213 bytes round-trips', () => {
  const printable = fc.array(fc.integer({ min: 0x20, max: 0x7E }), { minLength: 1, maxLength: 213 })
    .map(codes => String.fromCharCode(...codes));
  fc.assert(fc.property(printable, text => {
    assert.equal(decode(encode(text).modules).text, text);
  }), { numRuns: 60 });
});

test('task 9: non-ASCII text round-trips as UTF-8; 214 bytes and empty text throw', () => {
  const text = 'Caf\u00E9 \u2615 Nashville \u00F1';
  assert.equal(decode(encode(text).modules).text, text);
  assert.throws(() => encode('x'.repeat(214)), /at most 213 bytes/u);
  assert.throws(() => encode(''), /nothing/u);
  assert.throws(() => qrSvg('x'.repeat(214)));
  // 213 bytes made of 2-byte characters: still byte counted.
  assert.throws(() => encode('\u00E9'.repeat(107)));
  assert.equal(decode(encode('\u00E9'.repeat(106)).modules).text, '\u00E9'.repeat(106));
});

test('task 9: the SVG: quiet zone, crisp edges, a text alternative, and only svg, title, rect and path', () => {
  const link = 'https://g.page/r/Ab3dEfGh1JkLmN0/review';
  const svg = qrSvg(link);
  const { size, modules } = encode(link);
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes(`viewBox="0 0 ${size + 8} ${size + 8}"`), '4-module quiet zone on each side');
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes(`<title>${QR_LABEL}</title>`));
  assert.ok(svg.includes(`aria-label="${QR_LABEL}"`));
  assert.ok(svg.includes('fill="#000"') && svg.includes('fill="#fff"'), 'black on white');
  const tags = [...svg.matchAll(/<\/?([a-zA-Z]+)/gu)].map(m => m[1]);
  assert.deepEqual([...new Set(tags)].sort(), ['path', 'rect', 'svg', 'title']);
  assert.equal(/script|href|on[a-z]+=/iu.test(svg), false);
  assert.equal(svg.includes(link), false, 'the link itself is not written into the SVG');
  // One "M x y" square per dark module.
  const dark = modules.flat().filter(Boolean).length;
  assert.equal((svg.match(/M\d+ \d+h1v1h-1z/gu) ?? []).length, dark);
  assert.equal(qrSvg(link, { label: '<b>"x"</b>' }).includes('<b>'), false, 'the label is escaped');
});

// ---- fixes 2026-11-30 (qr-fixture items 1 and 2): a fixed vector from an independent library ------------------------

/** Writes both copies of the 15-bit format word, in the same places the test decoder reads them from. */
function writeFormat(m, word) {
  const size = m.length;
  const b = i => ((word >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) m[i][8] = b(i);
  m[7][8] = b(6);
  m[8][8] = b(7);
  m[8][7] = b(8);
  for (let i = 9; i < 15; i += 1) m[8][14 - i] = b(i);
  for (let i = 0; i < 8; i += 1) m[8][size - 1 - i] = b(i);
  for (let i = 8; i < 15; i += 1) m[size - 15 + i][8] = b(i);
  m[size - 8][8] = true;
}

const asRows = modules => modules.map(row => row.map(v => (v ? '1' : '0')).join(''));

test('qr-fixture 1: the reference file is what the fix list says', () => {
  assert.equal(REFERENCE.text, 'https://g.page/r/abc/review');
  assert.equal(REFERENCE.level, 'M');
  assert.equal(REFERENCE.version, 3);
  assert.equal(REFERENCE.mask, 2);
  assert.equal(REFERENCE.rows.length, 29);
  for (const row of REFERENCE.rows) assert.match(row, /^[01]{29}$/u);
  // The independent matrix reads back with the test decoder as the same text, version and mask.
  const out = decode(REFERENCE.rows.map(r => [...r].map(c => c === '1')));
  assert.deepEqual(out, { version: 3, mask: 2, text: REFERENCE.text });
});

test('qr-fixture 1: mask 2 applied by hand gives exactly the reference rows', () => {
  const bytes = textBytes(REFERENCE.text);
  assert.equal(chooseVersion(bytes.length), 3);
  const codewords = interleave(makeBlocks(bitStream(bytes, 3), 3));
  const { modules, isFunction } = functionMatrix(3);
  placeData(modules, isFunction, codewords);
  applyMask(modules, isFunction, 2);
  writeFormat(modules, formatBits(2));
  assert.deepEqual(asRows(modules), REFERENCE.rows);
});

test('qr-fixture 1: encode gives version 3, and with mask 2 the reference rows exactly', () => {
  const got = encode(REFERENCE.text);
  assert.equal(got.version, 3);
  assert.equal(got.size, 29);
  if (got.mask === 2) assert.deepEqual(asRows(got.modules), REFERENCE.rows);
  // Review 4 item 8: encode() picks another mask for this link, so the half above may not run. Build the matrix by
  // hand for whichever mask encode() picked and require encode()'s modules to equal it. (Mask 2 against the
  // independent reference rows is the hand-built test above, which always runs.)
  const codewords = interleave(makeBlocks(bitStream(textBytes(REFERENCE.text), 3), 3));
  const { modules, isFunction } = functionMatrix(3);
  placeData(modules, isFunction, codewords);
  applyMask(modules, isFunction, got.mask);
  writeFormat(modules, formatBits(got.mask));
  assert.deepEqual(asRows(got.modules), asRows(modules), `mask ${got.mask}`);
  // Whatever mask is chosen, the code reads back as the same text.
  assert.equal(decode(got.modules).text, REFERENCE.text);
});

test('qr-fixture 2: penalty rule 3 treats the 4-module quiet zone as light', () => {
  const T = true;
  const F = false;
  // 1011101 at the left edge: the quiet zone gives the 4 light modules before it, and 4 light modules follow it.
  assert.equal(finderLikeCount([T, F, T, T, T, F, T, F, F, F, F, T]), 2);
  // At the right edge, 4 light modules before it and the quiet zone after it.
  assert.equal(finderLikeCount([T, F, F, F, F, T, F, T, T, T, F, T]), 2);
  // The pattern alone: both sides are quiet zone.
  assert.equal(finderLikeCount([T, F, T, T, T, F, T]), 2);
  // Not a pattern: only 3 light modules on each side inside the line, and dark beyond them.
  assert.equal(finderLikeCount([T, F, F, F, T, F, T, T, T, F, T, F, F, F, T]), 0);
  // A pattern fully inside the line counts as before.
  assert.equal(finderLikeCount([T, T, F, F, F, F, T, F, T, T, T, F, T, T, T]), 1);
});
