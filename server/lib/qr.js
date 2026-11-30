/**
 * qr.js: a small QR code encoder (addon-review-kit requirement 7). Byte mode, error correction level M, versions 1 to
 * 10 (up to 213 bytes). Pure plain JavaScript: no dependency, no I/O, no outside service.
 *
 * Sources and how each value is obtained (no web page was opened in this session):
 *   - Byte capacities at level M (v1 14, v2 26, v3 42, v4 62, v5 84, v6 106, v7 122, v8 152, v9 180, v10 213) and the
 *     level-M format mask 101010000010010: the review-kit design (design.md, "The QR encoder"), which follows
 *     ISO/IEC 18004.
 *   - Data codewords per version: worked out from those capacities (mode 4 bits + count 8 or 16 bits + 8 bits a byte,
 *     rounded up to whole codewords), so they cannot drift from the spec's table.
 *   - Total codewords per version: counted from the matrix itself (the modules left after every function pattern).
 *   - Alignment pattern centers: the ISO/IEC 18004 spacing rule (first at 6, last at size - 7, the rest evenly
 *     spaced by an even step), computed, not listed.
 *   - Format information: BCH(15,5) with generator 0x537, XOR the mask above. Version information (v7 and up):
 *     BCH(18,6) with generator 0x1F25. Both computed.
 *   - Reed-Solomon: GF(256) with the primitive polynomial 0x11D; generator polynomials (x - a^0)...(x - a^(n-1))
 *     computed.
 *   - The block split of each version (how many blocks, and the error correction codewords per block) is the one
 *     table not written in the spec files. It is BLOCKS_M below, per ISO/IEC 18004 Table 9 (level M). It is checked by
 *     test/qr.test.js against the computed data and total codewords, and the printed card must be scanned with two
 *     phones before this goes live (the design's acceptance step).
 */

import { escapeHtml } from './html.js';

/** Byte-mode capacity at level M, by version (index 0 unused). From the design. */
export const CAPACITY_M = Object.freeze([0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213]);
export const MAX_VERSION = 10;
export const MAX_BYTES = CAPACITY_M[MAX_VERSION];
/** The format-information mask (level M, from the design). */
export const FORMAT_MASK = 0b101010000010010;
/** Level M's two error-correction bits in the format word. */
const LEVEL_M_BITS = 0b00;
/** The text alternative on the card. */
export const QR_LABEL = 'QR code that opens your Google review page';

/**
 * Level-M block split per version (ISO/IEC 18004 Table 9): error correction codewords per block, and groups of
 * [block count, data codewords per block]. Checked in the tests against the computed codeword counts.
 */
export const BLOCKS_M = Object.freeze({
  1: { ec: 10, groups: [[1, 16]] },
  2: { ec: 16, groups: [[1, 28]] },
  3: { ec: 26, groups: [[1, 44]] },
  4: { ec: 18, groups: [[2, 32]] },
  5: { ec: 24, groups: [[2, 43]] },
  6: { ec: 16, groups: [[4, 27]] },
  7: { ec: 18, groups: [[4, 31]] },
  8: { ec: 22, groups: [[2, 38], [2, 39]] },
  9: { ec: 22, groups: [[3, 36], [2, 37]] },
  10: { ec: 26, groups: [[4, 43], [1, 44]] },
});

export const sizeOf = version => 17 + 4 * version;
/** Bits in the character count field, byte mode. */
export const countBits = version => (version <= 9 ? 8 : 16);
/** Data codewords of a version at level M, from the byte capacity. */
export const dataCodewords = version => Math.ceil((4 + countBits(version) + 8 * CAPACITY_M[version]) / 8);

// ---- step A: version, bit stream, Reed-Solomon, interleaving (task 6) -------------------------------------------------

/** The text's bytes (UTF-8). */
export const textBytes = text => [...new TextEncoder().encode(String(text))];

/** The smallest version that holds `byteCount` bytes. Throws for none or more than 213 bytes. */
export function chooseVersion(byteCount) {
  if (!Number.isInteger(byteCount) || byteCount < 1) throw new Error('There is nothing to put in the QR code.');
  for (let v = 1; v <= MAX_VERSION; v += 1) if (CAPACITY_M[v] >= byteCount) return v;
  throw new Error(`The text is too long for a QR code here (at most ${MAX_BYTES} bytes).`);
}

/** The data codewords: mode 0100, the count, the bytes, a terminator of up to 4 zeros, then pad bytes 0xEC 0x11. */
export function bitStream(bytes, version) {
  const total = dataCodewords(version);
  const bits = [];
  const push = (value, n) => { for (let i = n - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  for (const b of bytes) push(b, 8);
  const capacity = total * 8;
  if (bits.length > capacity) throw new Error('The text does not fit this version.');
  push(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((acc, b) => (acc << 1) | b, 0));
  for (let pad = 0xEC; out.length < total; pad = pad === 0xEC ? 0x11 : 0xEC) out.push(pad);
  return out;
}

// GF(256) with the primitive polynomial 0x11D.
const EXP = new Array(512);
const LOG = new Array(256).fill(0);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11D;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
})();
export const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
export const gfExp = i => EXP[((i % 255) + 255) % 255];

/** The generator polynomial of degree n, highest power first (its leading coefficient is 1). */
export function rsGenerator(n) {
  let poly = [1];
  for (let i = 0; i < n; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], gfExp(i));
    }
    poly = next;
  }
  return poly;
}

/** The n error-correction codewords of one block. */
export function rsRemainder(data, n) {
  const gen = rsGenerator(n);
  const rem = new Array(n).fill(0);
  for (const b of data) {
    const factor = b ^ rem.shift();
    rem.push(0);
    for (let i = 0; i < n; i += 1) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

/** The data codewords split into blocks, each with its error-correction codewords. */
export function makeBlocks(dataCw, version) {
  const { ec, groups } = BLOCKS_M[version];
  const blocks = [];
  let at = 0;
  for (const [count, size] of groups) {
    for (let k = 0; k < count; k += 1) {
      const data = dataCw.slice(at, at + size);
      at += size;
      blocks.push({ data, ec: rsRemainder(data, ec) });
    }
  }
  if (at !== dataCw.length) throw new Error('The block table does not match the data codewords.');
  return blocks;
}

/** The final codeword order: data codewords column by column across the blocks, then the error correction ones. */
export function interleave(blocks) {
  const out = [];
  const longest = Math.max(...blocks.map(b => b.data.length));
  for (let i = 0; i < longest; i += 1) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  const ecLen = blocks[0].ec.length;
  for (let i = 0; i < ecLen; i += 1) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

// ---- step B: the matrix (task 7) -----------------------------------------------------------------------------------

/** Alignment pattern centers of a version (the same list for rows and columns). */
export function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const out = [6];
  for (let pos = sizeOf(version) - 7; out.length < count; pos -= step) out.splice(1, 0, pos);
  return out;
}

/** The 15-bit format word for level M and a mask (BCH(15,5), then the format mask). */
export function formatBits(mask) {
  const data = (LEVEL_M_BITS << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ FORMAT_MASK;
}

/** The 18-bit version word (BCH(18,6)), for versions 7 and up. */
export function versionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
  return (version << 12) | rem;
}

const bit = (x, i) => ((x >>> i) & 1) !== 0;

/** A blank matrix with every function pattern drawn and the format and version areas reserved. */
export function functionMatrix(version) {
  const size = sizeOf(version);
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { modules[y][x] = dark; isFunction[y][x] = true; };

  // Timing patterns.
  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // Finder patterns with their separators.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || x >= size || y < 0 || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // Alignment patterns, except the three that would sit on a finder.
  const align = alignmentPositions(version);
  const last = align.length - 1;
  for (let i = 0; i < align.length; i += 1) {
    for (let j = 0; j < align.length; j += 1) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) set(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Format areas (reserved now, written with the chosen mask) and the dark module.
  drawFormat(modules, isFunction, 0);
  // Version information, versions 7 and up.
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, bit(bits, i));
      set(b, a, bit(bits, i));
    }
  }
  return { size, modules, isFunction };
}

/** Writes both copies of the format word for `mask`, and the dark module. */
function drawFormat(modules, isFunction, mask) {
  const size = modules.length;
  const bits = formatBits(mask);
  const set = (x, y, dark) => { modules[y][x] = dark; isFunction[y][x] = true; };
  for (let i = 0; i <= 5; i += 1) set(8, i, bit(bits, i));
  set(8, 7, bit(bits, 6));
  set(8, 8, bit(bits, 7));
  set(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(bits, i));
  set(8, size - 8, true);
}

/** The data module positions in placement order: two-column zigzag from the bottom right, skipping column 6. */
export function dataPositions(isFunction) {
  const size = isFunction.length;
  const out = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert += 1) {
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        if (!isFunction[y][x]) out.push([x, y]);
      }
    }
  }
  return out;
}

/** Total codewords of a version: the data modules, in whole bytes (remainder bits left over). */
export function totalCodewords(version) {
  return Math.floor(dataPositions(functionMatrix(version).isFunction).length / 8);
}

/** Puts the codeword bits in the data modules; remainder bits stay light. */
export function placeData(modules, isFunction, codewords) {
  const positions = dataPositions(isFunction);
  let i = 0;
  for (const [x, y] of positions) {
    modules[y][x] = i < codewords.length * 8 ? bit(codewords[i >>> 3], 7 - (i & 7)) : false;
    i += 1;
  }
}

// ---- step C: masks, penalty and format (task 8) --------------------------------------------------------------------

/** The eight mask conditions, by mask number (x is the column, y the row). */
export const MASKS = Object.freeze([
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]);

/** Flips every data module where the mask condition holds. */
export function applyMask(modules, isFunction, mask) {
  const cond = MASKS[mask];
  for (let y = 0; y < modules.length; y += 1) {
    for (let x = 0; x < modules.length; x += 1) {
      if (!isFunction[y][x] && cond(x, y)) modules[y][x] = !modules[y][x];
    }
  }
}

const FINDER_LIKE = [true, false, true, true, true, false, true, false, false, false, false];
const FINDER_LIKE_REV = [...FINDER_LIKE].reverse();
/** The light quiet zone around the code, in modules. */
const QUIET = 4;

/**
 * How many 1:1:3:1:1 finder-like patterns with 4 light modules on one side a row or column holds, counting the
 * 4-module quiet zone on both ends as light (review-kit code item 9): a pattern at the edge of the code counts too.
 */
export function finderLikeCount(line) {
  const padded = [...new Array(QUIET).fill(false), ...line, ...new Array(QUIET).fill(false)];
  let count = 0;
  for (let i = 0; i + 11 <= padded.length; i += 1) {
    let a = true;
    let b = true;
    for (let k = 0; k < 11; k += 1) {
      if (padded[i + k] !== FINDER_LIKE[k]) a = false;
      if (padded[i + k] !== FINDER_LIKE_REV[k]) b = false;
    }
    if (a) count += 1;
    if (b) count += 1;
  }
  return count;
}

/** The four penalty rules: runs of 5 or more, 2x2 blocks, finder-like patterns, and the dark share. */
export function penalty(modules) {
  const size = modules.length;
  let score = 0;
  const lines = [];
  for (let y = 0; y < size; y += 1) lines.push(modules[y]);
  for (let x = 0; x < size; x += 1) lines.push(modules.map(row => row[x]));
  for (const line of lines) {
    // Rule 1: 3 for a run of 5, plus 1 for each module more.
    let run = 1;
    for (let i = 1; i <= size; i += 1) {
      if (i < size && line[i] === line[i - 1]) run += 1;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    // Rule 3: 40 for each 1:1:3:1:1 finder-like pattern with 4 light modules on one side (quiet zone counted light).
    score += 40 * finderLikeCount(line);
  }
  // Rule 2: 3 for each 2x2 block of one color.
  for (let y = 0; y + 1 < size; y += 1) {
    for (let x = 0; x + 1 < size; x += 1) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
    }
  }
  // Rule 4: 10 for each full 5% the dark share is away from 50%.
  let dark = 0;
  for (const row of modules) for (const m of row) if (m) dark += 1;
  const percent = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

// ---- step D: encode and draw (task 9) ------------------------------------------------------------------------------

/**
 * The QR code of `text` (UTF-8 bytes): the version, the mask chosen (the lowest penalty), and the module matrix
 * (`true` is dark). Throws for empty text or more than 213 bytes.
 */
export function encode(text) {
  const bytes = textBytes(text);
  const version = chooseVersion(bytes.length);
  const codewords = interleave(makeBlocks(bitStream(bytes, version), version));
  const base = functionMatrix(version);
  placeData(base.modules, base.isFunction, codewords);
  let best = null;
  const penalties = [];
  for (let mask = 0; mask < 8; mask += 1) {
    const modules = base.modules.map(row => [...row]);
    const isFunction = base.isFunction.map(row => [...row]);
    applyMask(modules, isFunction, mask);
    drawFormat(modules, isFunction, mask);
    const p = penalty(modules);
    penalties.push(p);
    if (!best || p < best.penalty) best = { mask, penalty: p, modules };
  }
  return { version, size: base.size, mask: best.mask, penalties, modules: best.modules, isFunction: base.isFunction };
}

/**
 * The QR code as inline SVG: a 4-module quiet zone, black on white, crisp edges, and a text alternative. Only `svg`,
 * `title`, `rect` and `path` elements; no script, no link. Throws as `encode` does.
 */
export function qrSvg(text, { label = QR_LABEL } = {}) {
  const { size, modules } = encode(text);
  const n = size + 8;
  const parts = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (modules[y][x]) parts.push(`M${x + 4} ${y + 4}h1v1h-1z`);
  }
  const alt = escapeHtml(label);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * 6}" height="${n * 6}" role="img" aria-label="${alt}" shape-rendering="crispEdges"><title>${alt}</title><rect width="${n}" height="${n}" fill="#fff"/><path d="${parts.join('')}" fill="#000"/></svg>`;
}
