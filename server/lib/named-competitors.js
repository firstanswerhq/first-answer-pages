/**
 * named-competitors.js: "What AI said about the businesses it named" (addon-named-competitors, with the code and wording
 * fixes of 2026-11-29). The facts under the "Who AI named" table, from the stored answers only. Pure: no I/O, no AI
 * call, no fetch, nothing stored, nothing logged.
 *
 * The rule behind every choice here: never show, in quotation marks, words the AI did not write, and never say anything
 * about another business that the stored answer does not support. When unsure, show no quote and no place.
 *
 *  - namedCompetitors(grade): up to 5 other businesses AI named (never the owner; LLC, Inc, Co, a trailing 's and
 *    punctuation do not make a new row), with how many answers named them, their places in numbered lists (from the
 *    stored list), how many of the answers that left the owner out named them, whether an answer warned against them,
 *    and the AI's own line about them when one can be quoted unchanged.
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
/** A line is searched only this far (speed, code fix 9). */
const LINE_MAX = 400;
/** Checks that are not about the owner's own website (code fix 7). */
const NOT_WEBSITE_CHECKS = new Set(['ai-named', 'google-profile']);

const cp = s => Array.from(s);
const len = s => cp(s).length;
const CONTROL = /[\p{Cc}\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu;

/** A name as shown: control and direction characters removed, spaces collapsed, at most 80 code points. */
export function cleanName(name) {
  const plain = String(name ?? '').replace(CONTROL, ' ').replace(/\s+/gu, ' ').trim();
  return cp(plain).slice(0, NAME_MAX).join('').trim();
}

/** The key that merges "Ace Plumbing", "Ace Plumbing LLC", "Ace Plumbing, Inc." and "Ace's Plumbing" into one row. */
export function mergeKey(name) {
  return nameTokens(String(name ?? '').replace(/['\u2019]s\b/giu, '')).join(' ');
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

// ---- the AI's words ----------------------------------------------------------------------------------------------

// A web address needs http(s)://, www. or a known ending; a phone number needs a real phone shape (code fix 1).
const URL_RE = /\bhttps?:\/\/\S*|\bwww\.\S+|\b[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|net|org|io|co|us|biz|info)\b(?:\/\S*)?/iu;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/u;
const PHONE_RE = /(?<!\d)(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/u;
const holdsContact = s => URL_RE.test(s) || EMAIL_RE.test(s) || PHONE_RE.test(s);
const isContactToken = t => {
  const bare = t.replace(/^[(["']+|[)\]"'.,;:!?]+$/gu, '');
  return bare !== '' && (URL_RE.test(bare) || EMAIL_RE.test(bare));
};

/**
 * The AI's words made ready to quote, unchanged: markdown marks, control characters and cited-source marks go (they
 * are not words); a web address, email or phone number at the very end is cut off (and the quote marked as cut); one
 * anywhere else means no quote at all, because a quote must never have words taken out of its middle (code fix 1).
 * @returns {{ text: string, cut: boolean } | null}
 */
export function cleanQuote(text) {
  let t = String(text ?? '').replace(CONTROL, ' ');
  // Markdown: links keep their words, bold and code marks go, cited-source marks like [1] go.
  if (/!\[[^\]]*\]\([^)]*\)/u.test(t)) return null;
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1').replace(/\*\*|__|`+/gu, '').replace(/\[\s*\d{1,3}\s*\]/gu, ' ');
  t = t.replace(/\s+/gu, ' ').trim();
  let cut = false;
  // A trailing contact detail: the last words, one at a time.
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
  t = t.replace(/^[\s\-\u2013\u2014:;,]+/u, '').trim();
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
const prepLine = line => String(line ?? '').slice(0, LINE_MAX).replace(CONTROL, ' ')
  .replace(LIST_MARK, '').replace(/^\[([^\]]+)\]\([^)]*\)/u, '$1').replace(/\*\*|__/gu, '').trim();

/** Separators that may follow the name: spaced dashes, an unspaced em or en dash, a colon, an opening bracket. */
const SEPARATORS = [' - ', ' \u2013 ', ' \u2014 ', '\u2014', '\u2013', ':', '('];
const sepAt = (s, i) => SEPARATORS.find(sep => s.startsWith(sep, i));
const restAfterSep = s => {
  const m = /^\s*(?:-|\u2013|\u2014|:)\s*/u.exec(s);
  return m ? s.slice(m[0].length) : null;
};

/** A line that holds a description of the name above it: indented, or plain text that does not start a new item. */
function descriptionLine(raw) {
  if (/^\s*$/u.test(raw) || /^\s*#/u.test(raw) || NUMBERED.test(raw)) return null;
  if (/^\S/u.test(raw) && /^[-*\u2022]/u.test(raw)) return null; // a new bullet at the left edge is a new item
  return prepLine(raw);
}

/**
 * The AI's own words about one business in one answer: `{ kind: 'quote', text, cut }` when a line about it can be
 * quoted unchanged; `{ kind: 'bare' }` when its line is the name alone and nothing describes it; null otherwise (only
 * prose, or words that cannot be quoted safely: then no line is shown at all).
 * @param {string} answer
 * @param {string} key the business's normalized name (`normalizeForMatch`)
 */
export function wordsInAnswer(answer, key) {
  if (typeof answer !== 'string' || !key) return null;
  const lines = answer.split(/\r?\n/u);
  let bare = false;
  for (let li = 0; li < lines.length; li += 1) {
    const line = prepLine(lines[li]);
    const norm = normalizeForMatch(line.slice(0, key.length * 3 + 20));
    if (!(norm === key || norm.startsWith(`${key} `) || normalizeForMatch(line) === key)) continue;
    let text = null;
    let ended = false;
    // Find the separator right after the name. Stop as soon as the text before it is longer than the name.
    for (let i = 1; i < line.length && !ended; i += 1) {
      const sep = sepAt(line, i);
      if (!sep) continue;
      const prefix = normalizeForMatch(line.slice(0, i));
      if (prefix.length > key.length) break;
      if (prefix !== key) continue;
      ended = true;
      const after = line.slice(i + sep.length);
      if (sep === '(') {
        const close = after.indexOf(')');
        if (close === -1) break;
        const inside = after.slice(0, close);
        const next = restAfterSep(after.slice(close + 1));
        // "Ace Plumbing (Downtown) - text": a short bracket, then the words after the next separator.
        if (next !== null && next.trim() !== '') text = next;
        else if (after.slice(close + 1).trim() === '') text = inside;
      } else {
        text = after;
      }
    }
    if (text === null && normalizeForMatch(line) === key) {
      // The name alone on its line: a description on the next line, or the next indented bullet.
      const next = li + 1 < lines.length ? descriptionLine(lines[li + 1]) : null;
      if (next) text = next;
      else {
        bare = true;
        continue;
      }
    }
    if (text === null || text.trim() === '') {
      if (text !== null && normalizeForMatch(line.replace(/[:\-\u2013\u2014(]+\s*$/u, '')) === key) {
        const next = li + 1 < lines.length ? descriptionLine(lines[li + 1]) : null;
        if (next) text = next;
        else {
          bare = true;
          continue;
        }
      } else continue;
    }
    const quote = cleanQuote(text);
    if (quote) return { kind: 'quote', ...quote };
  }
  return bare ? { kind: 'bare' } : null;
}

/** Answers in the order quotes are looked for: the main assistant's, then its extra questions, then second opinions. */
function quoteOrder(answers) {
  const main = answers.filter(a => !isSecondOpinion(a) && !isExtraAnswer(a));
  const extra = answers.filter(a => !isSecondOpinion(a) && isExtraAnswer(a));
  const second = answers.filter(a => isSecondOpinion(a));
  return [...main, ...extra, ...second];
}

// ---- warnings and numbered lists ---------------------------------------------------------------------------------

const WARN_WORDS = /\b(?:avoid|not recommend|don['\u2019]?t recommend|stay away|complaints?|be careful|warning|caution|beware)\b/iu;
const isHeading = raw => /^\s*#{1,6}\s/u.test(raw) || /^\s*\*\*[^*]+\*\*:?\s*$/u.test(raw);
const isLeadIn = raw => !NUMBERED.test(raw) && !/^\s*[-*\u2022]/u.test(raw) && /:\s*$/u.test(raw.trim());

/**
 * One pass over an answer's lines: the normalized names on the lines of its first numbered list (a restart at 1, a
 * heading or a lead-in ends it), and the normalized text of every line that sits under a warning heading or lead-in, or
 * that warns itself.
 */
function readAnswer(answer) {
  const lines = String(answer ?? '').split(/\r?\n/u).map(l => l.slice(0, LINE_MAX));
  const firstList = [];
  const warned = [];
  let listState = 'before'; // 'before' | 'in' | 'done'
  let last = 0;
  let warn = false;
  for (const raw of lines) {
    if (isHeading(raw) || isLeadIn(raw)) {
      warn = WARN_WORDS.test(raw);
      if (listState === 'in') listState = 'done';
      continue;
    }
    const n = NUMBERED.exec(raw);
    const text = normalizeForMatch(prepLine(raw));
    if (n && listState !== 'done') {
      const num = Number(n[1]);
      if (listState === 'before' && num === 1) { listState = 'in'; last = 1; firstList.push(text); }
      else if (listState === 'in' && num === last + 1) { last = num; firstList.push(text); }
      else if (listState === 'in') listState = 'done';
    }
    if (text && (warn || WARN_WORDS.test(raw))) warned.push(text);
  }
  return { firstList, warned };
}
const startsWithName = (text, key) => text === key || text.startsWith(`${key} `);

// ---- the facts --------------------------------------------------------------------------------------------------

/**
 * @returns {{ total: number, missed: number, rows: Array<{ name: string, count: number, total: number,
 *   firstCount: number, topThreeCount: number, positionCount: number, missedCount: number, warned: boolean,
 *   bare: boolean, words: { provider: string, label: string, text: string, cut: boolean } | null }> }}
 */
export function namedCompetitors(grade) {
  const answers = answersOf(grade);
  const total = answers.length;
  const missed = answers.filter(a => a.named !== true).length;
  const i = grade?.input ?? {};
  const owner = String(i.name ?? '');
  const business = { name: i.name, city: i.city, state: i.state, service: i.service, website: i.website };

  // The owner, as the grader's name matching sees it: the `own` flag of listedNames, and the same name comparison.
  const ownKeys = new Set();
  for (const a of answers) {
    try {
      for (const e of listedNames(a.answer, business)) if (e.own) ownKeys.add(mergeKey(e.name));
    } catch { /* an answer that cannot be read flags nothing */ }
  }
  const isOwner = name => compareNames(name, owner) === 'match' || mergeKey(name) === mergeKey(owner) || ownKeys.has(mergeKey(name));

  const rows = new Map();
  for (const a of answers) {
    const read = readAnswer(a.answer);
    const numbered = read.firstList.length > 0;
    const ownAt = a.named === true && Number.isInteger(a.position) && a.position >= 1 ? a.position - 1 : Infinity;
    const seen = new Set();
    (Array.isArray(a.competitors) ? a.competitors : []).forEach((raw, idx) => {
      if (typeof raw !== 'string') return;
      const name = cleanName(raw);
      const mk = mergeKey(name);
      const key = normalizeForMatch(name);
      if (!mk || !key || isOwner(name) || seen.has(mk)) return;
      seen.add(mk);
      let row = rows.get(mk);
      if (!row) {
        row = { name, keys: new Set(), count: 0, firstCount: 0, topThreeCount: 0, positionCount: 0, missedCount: 0, warned: false, best: Infinity, order: rows.size };
        rows.set(mk, row);
      }
      row.keys.add(key);
      row.count += 1;
      if (a.named !== true) row.missedCount += 1;
      if (read.warned.some(t => startsWithName(t, key))) row.warned = true;
      // A place only from a numbered first list, and from the stored list (after the name checker's drops), with the
      // owner's own stored place counted in (code fixes 5 and 6).
      if (numbered && read.firstList.some(t => startsWithName(t, key))) {
        const place = idx + (ownAt <= idx ? 1 : 0);
        row.positionCount += 1;
        if (place === 0) row.firstCount += 1;
        if (place <= 2) row.topThreeCount += 1;
        row.best = Math.min(row.best, place);
      }
    });
  }

  const shown = [...rows.values()]
    .sort((x, y) => y.count - x.count || x.best - y.best || x.order - y.order)
    .slice(0, MAX_REASON_ROWS);
  const ordered = quoteOrder(answers);
  return {
    total,
    missed,
    rows: shown.map(r => {
      // A business an answer warned against: the count only, no place, no quote (code fix 4).
      if (r.warned) {
        return { name: r.name, count: r.count, total, firstCount: 0, topThreeCount: 0, positionCount: 0, missedCount: r.missedCount, warned: true, bare: false, words: null };
      }
      // Quotes only for the rows shown (code fix 9).
      let words = null;
      let bare = false;
      for (const a of ordered) {
        for (const key of r.keys) {
          const found = wordsInAnswer(a.answer, key);
          if (found?.kind === 'quote') {
            words = { provider: String(a.provider ?? ''), label: providerLabel(a.provider), text: found.text, cut: found.cut };
            break;
          }
          if (found?.kind === 'bare') bare = true;
        }
        if (words) break;
      }
      return {
        name: r.name, count: r.count, total, firstCount: r.firstCount, topThreeCount: r.topThreeCount,
        positionCount: r.positionCount, missedCount: r.missedCount, warned: false, bare: !words && bare, words,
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
