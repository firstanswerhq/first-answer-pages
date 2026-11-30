/**
 * named-competitors.js: "Why AI may have picked them" (addon-named-competitors), the facts under the "Who AI named"
 * table, from the stored answers only. Pure: no I/O, no AI call, no fetch, nothing stored, nothing logged.
 *
 *  - namedCompetitors(grade): up to 5 businesses AI named that are not the owner, with how many answers named them
 *    (the same counts as `shareOfVoice`), their places in numbered lists, how many of the answers that did not name
 *    the owner named them, and the AI's own words about them when a line can be found.
 *  - ownerChecksLine(grade, { agency }): one fixed sentence about the owner's own failed checks, or ''.
 *
 * Answer text and names are untrusted: every value is plain text here and is escaped where it is written.
 */

import { answersOf, shareOfVoice } from './agency-report.js';
import { normalizeForMatch } from './seance.js';
import { listedNames } from './name-match.js';
import { providerLabel, isSecondOpinion, isExtraAnswer, scoredResults } from './grader.js';

/** At most this many businesses are listed. */
export const MAX_REASON_ROWS = 5;
/** The AI's words are cut at this many code points, at a word boundary. */
export const WORDS_MAX = 160;
/** Fewer words than this after cleaning: no quote. */
export const WORDS_MIN = 3;

const cp = s => Array.from(s);

/** Cut to at most `max` code points at a word boundary (a hard cut only for one long word). */
function cutAtWord(s, max) {
  const chars = cp(s);
  if (chars.length <= max) return s;
  const head = chars.slice(0, max).join('');
  if (chars[max] === ' ') return head.trim();
  const i = head.lastIndexOf(' ');
  return (i > 0 ? head.slice(0, i) : head).trim();
}

// ---- the AI's words (task 2) ----------------------------------------------------------------------------------------

// A leading list mark: "1." "2)" "-" "*" "•", after any spaces and heading marks.
const LIST_MARK = /^\s*(?:#{1,6}\s*)?(?:\d{1,3}[.)]|[-*\u2022\u2023\u25E6])\s*/u;
const URL_LIKE = /https?:\/\/\S*|\bwww\.\S*|\b[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[a-z]{2,24}\b(?:\/\S*)?/giu;
const EMAIL_LIKE = /\S*@\S*/gu;
// A phone number: 7 or more digits in a row, with spaces, brackets, dots, dashes or slashes between them.
const PHONE_LIKE = /\+?(?:\d[\s().\-\u2010-\u2015/]{0,2}){6,}\d/gu;
const CONTROL = /[\p{Cc}\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu;

/** The AI's words made plain: no markdown, no web address, email or phone number, no control characters. */
export function cleanWords(text) {
  let t = String(text ?? '').normalize('NFKC').replace(CONTROL, ' ');
  // Markdown links keep their words; images go.
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/gu, ' ').replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1');
  t = t.replace(/\*\*|__|`+/gu, '').replace(/(^|\s)[*_](\S)/gu, '$1$2').replace(/(\S)[*_](?=\s|$|[.,;:!?])/gu, '$1');
  t = t.replace(EMAIL_LIKE, ' ').replace(URL_LIKE, ' ').replace(PHONE_LIKE, ' ');
  // Cited-source marks like [1] and empty brackets left behind.
  t = t.replace(/\[\s*\d{1,3}\s*\]/gu, ' ').replace(/\(\s*\)|\[\s*\]/gu, ' ');
  // A bracket left standing alone by a removal ("call ( any time").
  t = t.replace(/(^|\s)[()[\]]+(?=\s|$)/gu, '$1');
  t = t.replace(/\s+/gu, ' ').trim();
  // Punctuation left hanging by the removals ("see , or ,") is pulled back to its word, and repeats are merged.
  t = t.replace(/\s+([,.;:!?])/gu, '$1').replace(/([,;:])(?:\s*[,;:])+/gu, '$1');
  // Leading and trailing separators left by the removals.
  t = t.replace(/^[\s\-\u2013\u2014:;,.)]+/u, '').replace(/[\s\-\u2013\u2014:;,(]+$/u, '');
  return t.trim();
}

/** Where the words start, after the name: " - ", " – ", " — ", ":" or "(" (then up to the closing ")"). */
const SEPARATORS = [' - ', ' \u2013 ', ' \u2014 ', ':', '('];

/**
 * The AI's own words about one business in one answer: the text after its name on the line that lists it, cleaned,
 * at most 160 code points, or null (no such line, only prose, or fewer than 3 words).
 * @param {string} answer
 * @param {string} key the business's normalized name (`normalizeForMatch`)
 */
export function wordsInAnswer(answer, key) {
  if (typeof answer !== 'string' || !key) return null;
  for (const line of answer.split(/\r?\n/u)) {
    const stripped = line.replace(CONTROL, ' ').replace(LIST_MARK, '').replace(/\*\*|__/gu, '').trim();
    const norm = normalizeForMatch(stripped);
    if (!(norm === key || norm.startsWith(`${key} `))) continue;
    // The first separator whose text before it is exactly the name.
    let best = null;
    for (const sep of SEPARATORS) {
      let from = 0;
      for (;;) {
        const at = stripped.indexOf(sep, from);
        if (at === -1) break;
        if (normalizeForMatch(stripped.slice(0, at)) === key) {
          if (!best || at < best.at) best = { at, sep };
          break;
        }
        from = at + 1;
      }
    }
    if (!best) continue;
    let rest = stripped.slice(best.at + best.sep.length);
    if (best.sep === '(') {
      const close = rest.indexOf(')');
      rest = close === -1 ? rest : rest.slice(0, close);
    }
    const words = cutAtWord(cleanWords(rest), WORDS_MAX).replace(/[\s\-\u2013\u2014:;,(]+$/u, '');
    if (words.split(/\s+/u).filter(w => /[\p{L}\p{N}]/u.test(w)).length < WORDS_MIN) continue;
    return words;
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

// ---- the facts (task 1) --------------------------------------------------------------------------------------------

/**
 * @returns {{ total: number, missed: number, rows: Array<{ name: string, count: number, total: number,
 *   firstCount: number, topThreeCount: number, positionCount: number, missedCount: number,
 *   words: { provider: string, label: string, text: string } | null }> }}
 */
export function namedCompetitors(grade) {
  const { total, rows } = shareOfVoice(grade);
  const answers = answersOf(grade);
  const missed = answers.filter(a => a.named !== true).length;
  const others = rows.filter(r => !r.own && r.count > 0);
  if (total === 0 || others.length === 0) return { total, missed, rows: [] };

  const i = grade?.input ?? {};
  const business = { name: i.name, city: i.city, state: i.state, service: i.service, website: i.website };
  const perAnswer = answers.map(a => {
    const keys = new Set((Array.isArray(a.competitors) ? a.competitors : [])
      .filter(n => typeof n === 'string').map(normalizeForMatch).filter(Boolean));
    const positions = new Map();
    try {
      listedNames(a.answer, business).forEach((e, at) => {
        const k = normalizeForMatch(e.name);
        if (k && !positions.has(k)) positions.set(k, at);
      });
    } catch { /* an answer that cannot be read gives no positions */ }
    return { a, keys, positions, missed: a.named !== true };
  });
  const ordered = quoteOrder(answers);

  const built = others.map(r => {
    const key = normalizeForMatch(r.name);
    let firstCount = 0;
    let topThreeCount = 0;
    let positionCount = 0;
    let best = Infinity;
    let missedCount = 0;
    for (const p of perAnswer) {
      if (!p.keys.has(key)) continue;
      if (p.missed) missedCount += 1;
      const at = p.positions.get(key);
      if (at === undefined) continue;
      positionCount += 1;
      if (at === 0) firstCount += 1;
      if (at <= 2) topThreeCount += 1;
      best = Math.min(best, at);
    }
    let words = null;
    for (const a of ordered) {
      const text = wordsInAnswer(a.answer, key);
      if (text) {
        words = { provider: String(a.provider ?? ''), label: providerLabel(a.provider), text };
        break;
      }
    }
    return { name: r.name, count: r.count, total, firstCount, topThreeCount, positionCount, missedCount, words, best };
  });
  built.sort((x, y) => y.count - x.count || x.best - y.best || x.name.localeCompare(y.name));
  return { total, missed, rows: built.slice(0, MAX_REASON_ROWS).map(({ best, ...row }) => row) };
}

// ---- the owner's own checks (task 3) --------------------------------------------------------------------------------

/**
 * One fixed sentence about the owner's own checks that really failed, or '' when none failed, on an agency report
 * and on a printout. It never says that a check explains a name.
 */
export function ownerChecksLine(grade, { agency = false } = {}) {
  if (agency) return '';
  const failed = scoredResults(grade).filter(r => r && r.result === 'fail').length;
  if (failed === 0) return '';
  return failed === 1
    ? 'On your own site, 1 check still needs work. It is listed below.'
    : `On your own site, ${failed} checks still need work. They are listed below.`;
}
