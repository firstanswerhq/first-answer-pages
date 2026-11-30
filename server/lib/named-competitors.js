/**
 * named-competitors.js: "What AI said about the businesses it named" (addon-named-competitors, with the fixes of
 * 2026-11-29 and the second review of 2026-11-30). The facts under the "Who AI named" table, from the stored answers
 * only. Pure: no I/O, no AI call, no fetch, nothing stored, nothing logged.
 *
 * The rule behind every choice here: this section makes no statement about what the AI thought of a business. It
 * gives counts, a place when the AI numbered its list and our stored list agrees, and a quote only when we are sure
 * the line is about that business. When unsure, it shows less.
 *
 *  - namedCompetitors(grade): up to 5 other businesses AI named (never the owner; LLC, L.L.C., PLLC, Inc, Co, a
 *    trailing 's and punctuation do not make a new row), with their counts, places and quotes.
 *  - ownerChecksLine(grade, { agency }): the one sentence about the owner's own website checks.
 */

import { answersOf } from './agency-report.js';
import { normalizeForMatch } from './seance.js';
import { listedNames } from './name-match.js';
import { nameTokens, compareNames } from './health-compare.js';
import { providerLabel, isSecondOpinion, isExtraAnswer, scoredResults } from './grader.js';

/** At most this many businesses are listed. */
export const MAX_REASON_ROWS = 5;
/** The AI's words are at most this many code points, "..." included. */
export const WORDS_MAX = 160;
/** Fewer words than this: no quote. */
export const WORDS_MIN = 3;
/** A name is shown at most this many code points long. */
export const NAME_MAX = 80;
/** Answers are stored cut at this many code points (a quote from the last line of such an answer ends with "..."). */
export const ANSWER_STORE_MAX = 4000;
/** A line is searched only this far (speed). */
const LINE_MAX = 400;
/** Checks that are not about the owner's own website. */
const NOT_WEBSITE_CHECKS = new Set(['ai-named', 'google-profile']);

const cp = s => Array.from(s);
const len = s => cp(s).length;
// Control characters become a space; invisible format characters (direction marks, zero-width, soft hyphen, the
// Arabic letter mark U+061C, tag characters) are removed (review 2 item 6).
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

/**
 * Cut to at most `max` code points at a word boundary (a hard cut only for one long word).
 * @returns {{ text: string, cut: boolean }}
 */
export function cutAtWord(s, max) {
  const chars = cp(s);
  if (chars.length <= max) return { text: s, cut: false };
  const head = chars.slice(0, max).join('');
  if (chars[max] === ' ') return { text: head.trim(), cut: true };
  const i = head.lastIndexOf(' ');
  return { text: (i > 0 ? head.slice(0, i) : head).trim(), cut: true };
}

// ---- the caution rule (review 2 item 2) ------------------------------------------------------------------------

/**
 * Words that may mean an answer is warning about a business, anywhere in the answer, as word stems. An answer with
 * any of them gives no place and no quote for any business (it still counts toward "Named in N answers"): we never
 * guess what the AI thought of a business.
 */
const CAUTION = /\b(?:avoid|not recommend|wouldn['\u2019]?t recommend|would not recommend|don['\u2019]?t recommend|do not recommend|warning|complaint|stay away|steer clear|be careful|beware|scam|unlicensed|lawsuit)/iu;
export const isCautious = answer => CAUTION.test(String(answer ?? ''));

// ---- the AI's words -----------------------------------------------------------------------------------------------

// A web address needs http(s)://, www. or a known ending; a phone number needs a real phone shape.
const URL_RE = /\bhttps?:\/\/\S*|\bwww\.\S+|\b[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|net|org|io|co|us|biz|info)\b(?:\/\S*)?/iu;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/u;
const PHONE_RE = /(?<!\d)(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/u;
const holdsContact = s => URL_RE.test(s) || EMAIL_RE.test(s) || PHONE_RE.test(s);
const isContactToken = t => {
  const bare = t.replace(/^[(["']+|[)\]"'.,;:!?]+$/gu, '');
  return bare !== '' && (URL_RE.test(bare) || EMAIL_RE.test(bare));
};

/**
 * The AI's words made ready to quote, unchanged: markdown marks, control and invisible characters and cited-source
 * marks go (they are not words); single *, _ and ~~ marks at the edges go; a web address, email or phone number at the
 * very end is cut off (and the quote marked as cut); one anywhere else means no quote at all, because a quote must
 * never have words taken out of its middle.
 * @returns {{ text: string, cut: boolean } | null}
 */
export function cleanQuote(text) {
  let t = plainText(text);
  if (/!\[[^\]]*\]\([^)]*\)/u.test(t)) return null;
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1').replace(/\*\*|__|`+/gu, '').replace(/\[\s*\d{1,3}\s*\]/gu, ' ');
  t = t.replace(/\s+/gu, ' ').trim();
  let cut = false;
  for (;;) {
    const phoneAtEnd = /(?:^|\s)(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}[.,;:!?)]*$/u.exec(t);
    if (phoneAtEnd) {
      t = t.slice(0, phoneAtEnd.index).trim();
      cut = true;
      continue;
    }
    const words = t.split(' ');
    if (words.length > 0 && isContactToken(words.at(-1))) {
      words.pop();
      t = words.join(' ').trim();
      cut = true;
      continue;
    }
    break;
  }
  if (cut) t = t.replace(/[\s,;:(\-\u2013\u2014]+$/u, '').trim();
  if (holdsContact(t)) return null;
  // Leading separators, and single emphasis marks at the edges (review 2 item 6).
  t = t.replace(/^[\s\-\u2013\u2014:;,]+/u, '');
  for (let k = 0; k < 4; k += 1) t = t.replace(/^(?:~~|[*_])+|(?:~~|[*_])+(?=[.,;:!?]*$)/gu, '').trim();
  if (t.split(/\s+/u).filter(w => /[\p{L}\p{N}]/u.test(w)).length < WORDS_MIN) return null;
  if (len(t) > WORDS_MAX - 3) {
    const short = cutAtWord(t, WORDS_MAX - 3);
    return { text: short.text.replace(/[\s,;:(\-\u2013\u2014]+$/u, ''), cut: true };
  }
  return { text: t, cut };
}

// A leading list mark ("1." "2)" "-" "*" "•"), heading marks, bold marks and a linked name ("[Ace](https://...)").
const LIST_MARK = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(?:\d{1,3}[.)]|[-*\u2022\u2023\u25E6])\s*/u;
const NUMBERED = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(\d{1,3})[.)]\s+/u;
const prepLine = line => plainText(String(line ?? '').slice(0, LINE_MAX))
  .replace(LIST_MARK, '').replace(/^\[([^\]]+)\]\([^)]*\)/u, '$1').replace(/\*\*|__/gu, '').trim();
const startsWithName = (text, key) => text === key || text.startsWith(`${key} `);

/** Separators that may follow the name: spaced dashes, an unspaced em or en dash, a colon, an opening bracket. */
const SEPARATORS = [' - ', ' \u2013 ', ' \u2014 ', '\u2014', '\u2013', ':', '('];
const sepAt = (s, i) => SEPARATORS.find(sep => s.startsWith(sep, i));
const restAfterSep = s => {
  const m = /^\s*(?:-|\u2013|\u2014|:)\s*/u.exec(s);
  return m ? s.slice(m[0].length) : null;
};
const wordCount = s => s.split(/\s+/u).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

/**
 * The line right under a name may describe it only when it is indented under the name or starts with a dash or a
 * bullet, and does not name another listed business. A blank line, a heading, a numbered line or a sentence at the left
 * margin ends the search (review 2 item 3).
 */
function descriptionLine(raw, otherKeys) {
  if (/^\s*$/u.test(raw) || /^\s*#/u.test(raw) || NUMBERED.test(raw)) return null;
  const indented = /^\s+\S/u.test(raw);
  const bulleted = /^\s*[-*\u2022]\s/u.test(raw);
  if (!indented && !bulleted) return null;
  const text = prepLine(raw);
  const norm = normalizeForMatch(text);
  if (otherKeys.some(k => startsWithName(norm, k))) return null;
  return text;
}

/**
 * The AI's own words about one business in one answer, or null. The words come from the name's own line after a
 * separator (a dash, a colon, or bracket text of 3 or more words), or from the line directly under it when that line
 * is indented or bulleted (see `descriptionLine`). Nothing else is ever quoted.
 * @param {string} answer
 * @param {string} key the business's normalized name (`normalizeForMatch`)
 * @param {{ otherKeys?: string[], truncated?: boolean }} [opts] the other listed names (their lines end the search),
 *   and whether the stored answer was cut at the storage limit (a quote from its last line is then marked as cut)
 * @returns {{ text: string, cut: boolean } | null}
 */
export function wordsInAnswer(answer, key, { otherKeys = [], truncated = false } = {}) {
  if (typeof answer !== 'string' || !key) return null;
  const lines = answer.split(/\r?\n/u);
  const others = otherKeys.filter(k => k && k !== key);
  for (let li = 0; li < lines.length; li += 1) {
    const line = prepLine(lines[li]);
    const head = normalizeForMatch(line.slice(0, key.length * 3 + 20));
    if (!startsWithName(head, key) && normalizeForMatch(line) !== key) continue;
    let text = null;
    let fromLine = li;
    let found = false;
    for (let i = 1; i < line.length && !found; i += 1) {
      const sep = sepAt(line, i);
      if (!sep) continue;
      const prefix = normalizeForMatch(line.slice(0, i));
      if (prefix.length > key.length) break;
      if (prefix !== key) continue;
      found = true;
      const after = line.slice(i + sep.length);
      if (sep === '(') {
        const close = after.indexOf(')');
        if (close === -1) break;
        const inside = after.slice(0, close);
        const next = restAfterSep(after.slice(close + 1));
        if (next !== null && next.trim() !== '') text = next;
        else if (after.slice(close + 1).trim() === '' && wordCount(inside) >= WORDS_MIN) text = inside;
      } else if (after.trim() !== '') {
        text = after;
      }
    }
    // The name alone on its line (or followed only by a separator): the directly following line, when it qualifies.
    if (text === null && normalizeForMatch(line.replace(/[:\-\u2013\u2014(]+\s*$/u, '')) === key && li + 1 < lines.length) {
      const next = descriptionLine(lines[li + 1], others);
      if (next) {
        text = next;
        fromLine = li + 1;
      }
    }
    if (text === null) continue;
    const quote = cleanQuote(text);
    if (!quote) continue;
    // A quote from the last line of an answer cut at the storage limit may itself be cut (review 2 item 5).
    const lastLine = lines.map((l, k) => (l.trim() === '' ? -1 : k)).filter(k => k !== -1).at(-1);
    if (truncated && fromLine === lastLine) return { text: quote.text, cut: true };
    return quote;
  }
  return null;
}

/** Answers in the order quotes are looked for: the main assistant's, then its extra questions, then second opinions. */
function quoteOrder(answers) {
  const main = answers.filter(a => !isSecondOpinion(a) && !isExtraAnswer(a));
  const extra = answers.filter(a => !isSecondOpinion(a) && isExtraAnswer(a));
  const second = answers.filter(a => isSecondOpinion(a));
  return [...main, ...extra, ...second];
}

// ---- numbered lists (review 2 item 4) ------------------------------------------------------------------------------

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
 *   firstCount: number, topThreeCount: number, positionCount: number, missedCount: number,
 *   words: { provider: string, label: string, text: string, cut: boolean } | null }> }}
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
  const isOwner = name => compareNames(name, owner) === 'match' || mergeKey(name) === mergeKey(owner) || ownKeys.has(mergeKey(name));

  // Per answer: its stored names (cleaned, owner left out, one per merge key), whether it is cautious, and its places.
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
    const cautious = isCautious(a.answer);
    return { a, names, cautious, places: cautious ? null : placesFor(a, names, ownKey) };
  });

  const rows = new Map();
  for (const p of perAnswer) {
    for (const { name, mk, key } of p.names) {
      let row = rows.get(mk);
      if (!row) {
        row = { name, keys: new Set(), count: 0, firstCount: 0, topThreeCount: 0, positionCount: 0, missedCount: 0, best: Infinity, order: rows.size };
        rows.set(mk, row);
      }
      row.keys.add(key);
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

  const shown = [...rows.values()]
    .sort((x, y) => y.count - x.count || x.best - y.best || x.order - y.order)
    .slice(0, MAX_REASON_ROWS);
  // Quotes only from answers that are not cautious, and only for the rows shown.
  const quotable = quoteOrder(answers).map(a => perAnswer.find(p => p.a === a)).filter(p => p && !p.cautious);
  return {
    total,
    missed,
    rows: shown.map(r => {
      let words = null;
      for (const p of quotable) {
        const otherKeys = [...p.names.map(n => n.key), ownKey];
        const truncated = len(p.a.answer) >= ANSWER_STORE_MAX;
        for (const key of r.keys) {
          if (!p.names.some(n => n.key === key)) continue;
          const found = wordsInAnswer(p.a.answer, key, { otherKeys, truncated });
          if (found) {
            words = { provider: String(p.a.provider ?? ''), label: providerLabel(p.a.provider), text: found.text, cut: found.cut };
            break;
          }
        }
        if (words) break;
      }
      return {
        name: r.name, count: r.count, total, firstCount: r.firstCount, topThreeCount: r.topThreeCount,
        positionCount: r.positionCount, missedCount: r.missedCount, words,
      };
    }),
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
