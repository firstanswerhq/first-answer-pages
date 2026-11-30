/**
 * named-competitors.js: "The other businesses AI named" (addon-named-competitors, with the fixes of 2026-11-29 and
 * the reviews of 2026-11-30). The facts under the "Who AI named" table, from the stored answers only. Pure: no I/O,
 * no AI call, no fetch, nothing stored, nothing logged.
 *
 * The rule behind every choice here: this section makes no statement about what the AI thought of a business. Review 3
 * (2026-11-30) took out every quote. The section gives counts, and a place only when the AI numbered its list and our
 * stored list agrees. When unsure, it shows less.
 *
 *  - namedCompetitors(grade): up to 5 other businesses AI named (never the owner or a near-misspelling of the owner;
 *    LLC, L.L.C., PLLC, Inc, Co, a trailing 's and punctuation do not make a new row), with their counts and places.
 *  - ownerChecksLine(grade, { agency }): the one sentence about the owner's own website checks.
 */

import { answersOf } from './agency-report.js';
import { normalizeForMatch } from './seance.js';
import { listedNames } from './name-match.js';
import { nameTokens, compareNames } from './health-compare.js';
import { scoredResults } from './grader.js';

/** At most this many businesses are listed. */
export const MAX_REASON_ROWS = 5;
/** A name is shown at most this many code points long. */
export const NAME_MAX = 80;
/** Answers are stored cut at this many code points. An answer that long may have lost its end: it gives no places. */
export const ANSWER_STORE_MAX = 4000;
/** A line is searched only this far (speed). */
const LINE_MAX = 400;
/** Checks that are not about the owner's own website. */
const NOT_WEBSITE_CHECKS = new Set(['ai-named', 'google-profile']);

const cp = s => Array.from(s);
// Control characters become a space; invisible format characters (direction marks, zero-width, soft hyphen, the
// Arabic letter mark U+061C, tag characters) are removed.
const CONTROL = /\p{Cc}/gu;
const FORMAT = /[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;
const plainText = s => String(s ?? '').replace(FORMAT, '').replace(CONTROL, ' ');

/** A name as shown: control and invisible characters removed, spaces collapsed, at most 80 code points. */
export function cleanName(name) {
  const plain = plainText(name).replace(/\s+/gu, ' ').trim();
  return cp(plain).slice(0, NAME_MAX).join('').trim();
}

/**
 * The key that merges "Ace Plumbing", "Ace Plumbing LLC", "Ace Plumbing L.L.C.", "Ace Plumbing PLLC",
 * "Ace Plumbing, Inc." and "Ace's Plumbing" into one row.
 */
export function mergeKey(name) {
  const text = plainText(name)
    .replace(/['\u2019]s\b/giu, '')
    .replace(/\bP\.?\s?L\.?\s?L\.?\s?C\b\.?/giu, ' LLC ')
    .replace(/\bL\.\s?L\.\s?C\b\.?/giu, ' LLC ');
  return nameTokens(text).join(' ');
}

// ---- the caution rule (review 2 item 2, review 3 item 3) ---------------------------------------------------------

/**
 * An answer made ready for the caution test: invisible characters gone; curly, modifier and back-tick apostrophes
 * between letters turned into '; markdown marks (* _ ~ ` # > |) gone; every run of whitespace (no-break spaces and
 * line breaks included) one space.
 */
export function cautionText(answer) {
  return plainText(answer)
    .replace(/(?<=\p{L})[\u2018\u2019\u02BC\u0060\u00B4](?=\p{L})/gu, "'")
    .replace(/[*_~`#>|]+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Words that may mean an answer is warning about a business, anywhere in the answer, as word stems (so "warn" also
 * catches "warned" and "warning", "complain" also "complaints"). An answer with any of them gives no place for any
 * business (it still counts toward "Named in N answers"): we never guess what the AI thought of a business.
 */
const CAUTION = new RegExp(`\\b(?:${[
  'avoid', 'not recommend', "wouldn'?t recommend", 'would not recommend', "don'?t recommend", 'do not recommend',
  "can'?t recommend", 'cannot recommend', 'can not recommend', 'never recommend', "isn'?t recommended",
  'not recommended', 'to skip', 'poor review', 'worst', 'warn', 'complain', 'stay away', 'steer clear', 'be careful',
  'beware', 'scam', 'unlicensed', 'lawsuit',
].join('|')})`, 'iu');

/**
 * True when an answer gives counts only: it holds a caution word (after `cautionText`), or it was cut at the storage
 * limit (its stored length is at the limit), so its end may be missing.
 */
export function isCautious(answer) {
  const text = String(answer ?? '');
  if (cp(text).length >= ANSWER_STORE_MAX) return true;
  return CAUTION.test(cautionText(text));
}

// ---- numbered lists (review 2 item 4; unchanged by review 3) -----------------------------------------------------

// A leading list mark ("1." "2)" "-" "*" "•"), heading marks, bold marks and a linked name ("[Ace](https://...)").
const LIST_MARK = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(?:\d{1,3}[.)]|[-*\u2022\u2023\u25E6])\s*/u;
const NUMBERED = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(\d{1,3})[.)]\s+/u;
const prepLine = line => plainText(String(line ?? '').slice(0, LINE_MAX))
  .replace(LIST_MARK, '').replace(/^\[([^\]]+)\]\([^)]*\)/u, '$1').replace(/\*\*|__/gu, '').trim();
const startsWithName = (text, key) => text === key || text.startsWith(`${key} `);

const isHeading = raw => /^\s*#{1,6}\s/u.test(raw) || /^\s*\*\*[^*]+\*\*:?\s*$/u.test(raw);
const isLeadIn = raw => !NUMBERED.test(raw) && !/^\s*[-*\u2022]/u.test(raw) && /:\s*$/u.test(raw.trim());

/**
 * The numbered lines of an answer's first numbered list, as [number, normalized text]. A restart at a number that is
 * not the next one, a heading or a lead-in ends the list.
 */
function firstNumberedList(answer) {
  const out = [];
  let state = 'before';
  let last = 0;
  for (const raw0 of String(answer ?? '').split(/\r?\n/u)) {
    const raw = raw0.slice(0, LINE_MAX);
    const n = NUMBERED.exec(raw);
    if (!n && (isHeading(raw) || isLeadIn(raw))) {
      if (state === 'in') break;
      continue;
    }
    if (!n) continue;
    const num = Number(n[1]);
    if (state === 'before') {
      if (num !== 1) continue;
      state = 'in';
    } else if (num !== last + 1) break;
    last = num;
    out.push([num, normalizeForMatch(prepLine(raw))]);
  }
  return out;
}

/**
 * The place (0-based) of each stored competitor in one answer, or null when the answer gives no places: it is not a
 * numbered list, or one of its stored names sits at a different number in the text than in the stored list (with
 * the owner's stored place counted in).
 */
function placesFor(a, names, ownKey) {
  const list = firstNumberedList(a.answer);
  if (list.length === 0) return null;
  const numberOf = key => list.find(([, text]) => startsWithName(text, key))?.[0];
  const ownAt = a.named === true && Number.isInteger(a.position) && a.position >= 1 ? a.position - 1 : Infinity;
  const places = new Map();
  for (let idx = 0; idx < names.length; idx += 1) {
    const { key } = names[idx];
    const place = idx + (ownAt <= idx ? 1 : 0);
    const number = numberOf(key);
    if (number === undefined || number !== place + 1) return null;
    places.set(key, place);
  }
  if (Number.isFinite(ownAt) && ownKey) {
    const ownNumber = numberOf(ownKey);
    if (ownNumber !== undefined && ownNumber !== ownAt + 1) return null;
  }
  return places;
}

// ---- the facts --------------------------------------------------------------------------------------------------

/**
 * @returns {{ total: number, missed: number, rows: Array<{ name: string, count: number, total: number,
 *   firstCount: number, topThreeCount: number, positionCount: number, missedCount: number }> }}
 */
export function namedCompetitors(grade) {
  const answers = answersOf(grade);
  const total = answers.length;
  const missed = answers.filter(a => a.named !== true).length;
  const i = grade?.input ?? {};
  const owner = String(i.name ?? '');
  const ownKey = normalizeForMatch(cleanName(owner));
  const business = { name: i.name, city: i.city, state: i.state, service: i.service, website: i.website };

  const ownKeys = new Set();
  for (const a of answers) {
    try {
      for (const e of listedNames(a.answer, business)) if (e.own) ownKeys.add(mergeKey(e.name));
    } catch { /* an answer that cannot be read flags nothing */ }
  }
  // Review 3 item 4: a name the grader's own comparison calls a match OR close to the owner's is never a row
  // ("Zephyr Plumbng" for "Zephyr Plumbing").
  const isOwner = name => ['match', 'close'].includes(compareNames(name, owner))
    || mergeKey(name) === mergeKey(owner) || ownKeys.has(mergeKey(name));

  // Per answer: its stored names (cleaned, owner left out, one per merge key) and its places (none when cautious).
  const perAnswer = answers.map(a => {
    const names = [];
    const seen = new Set();
    for (const raw of Array.isArray(a.competitors) ? a.competitors : []) {
      if (typeof raw !== 'string') continue;
      const name = cleanName(raw);
      const mk = mergeKey(name);
      const key = normalizeForMatch(name);
      if (!mk || !key || isOwner(name) || seen.has(mk)) continue;
      seen.add(mk);
      names.push({ name, mk, key });
    }
    return { a, names, places: isCautious(a.answer) ? null : placesFor(a, names, ownKey) };
  });

  const rows = new Map();
  for (const p of perAnswer) {
    for (const { name, mk, key } of p.names) {
      let row = rows.get(mk);
      if (!row) {
        row = { name, count: 0, firstCount: 0, topThreeCount: 0, positionCount: 0, missedCount: 0, best: Infinity, order: rows.size };
        rows.set(mk, row);
      }
      row.count += 1;
      if (p.a.named !== true) row.missedCount += 1;
      const place = p.places?.get(key);
      if (place !== undefined) {
        row.positionCount += 1;
        if (place === 0) row.firstCount += 1;
        if (place <= 2) row.topThreeCount += 1;
        row.best = Math.min(row.best, place);
      }
    }
  }

  return {
    total,
    missed,
    rows: [...rows.values()]
      .sort((x, y) => y.count - x.count || x.best - y.best || x.order - y.order)
      .slice(0, MAX_REASON_ROWS)
      .map(r => ({
        name: r.name, count: r.count, total, firstCount: r.firstCount, topThreeCount: r.topThreeCount,
        positionCount: r.positionCount, missedCount: r.missedCount,
      })),
  };
}

// ---- the owner's own checks ------------------------------------------------------------------------------------

/** The next-step sentence with no failed website check. */
export const NOTHING_TO_FIX = 'Nothing here needs fixing today. AI answers change over days to weeks, so check again later.';

/**
 * The one sentence about the owner's own website: how many of its checks failed (never `ai-named` or
 * `google-profile`), or that nothing needs fixing. '' on an agency report and on a printout. It never says that a
 * check explains a name, or that fixing one gets a business named.
 */
export function ownerChecksLine(grade, { agency = false } = {}) {
  if (agency) return '';
  const failed = scoredResults(grade).filter(r => r && r.result === 'fail' && !NOT_WEBSITE_CHECKS.has(r.id)).length;
  if (failed === 0) return NOTHING_TO_FIX;
  return failed === 1
    ? "What you can do: 1 check on your own website needs work. It's in the list further down this page."
    : `What you can do: ${failed} checks on your own website need work. They're in the list further down this page.`;
}
