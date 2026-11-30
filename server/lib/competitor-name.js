/**
 * competitor-name.js: the one test of whether a stored "name" from an AI answer is a business name we may list, and
 * the caution words (named competitors review 3 item 3, final read review 4 items 1 and 2). Used by the "Who AI
 * named" table (agency-report.js) and "The other businesses AI named" (named-competitors.js), so both list the same
 * names. Pure.
 */

import { plainText } from './text-clean.js';

const NAMED_ENTITIES = Object.freeze({
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201C',
  rdquo: '\u201D', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
});

/** HTML entities decoded once (&#39; &#x27; &amp; &rsquo; ...); unknown ones stay as they are. */
export function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/giu, (whole, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isInteger(code) && code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/**
 * Text made ready for the caution test: HTML entities decoded; invisible characters gone; curly, modifier and
 * back-tick apostrophes between letters turned into '; markdown marks (* _ ~ ` # > |) gone; every run of whitespace
 * (no-break spaces and line breaks included) one space.
 */
export function cautionText(text) {
  return plainText(decodeEntities(text))
    .replace(/(?<=\p{L})[\u2018\u2019\u02BC\u0060\u00B4](?=\p{L})/gu, "'")
    .replace(/[*_~`#>|]+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Words that may mean an answer warns about a business. Phrases match as written (with any ending: "not recommend"
 * also catches "not recommended"); single words match only with their own endings, so "warn" catches "warned" and
 * "warnings" but never the name "Warner", and "scam" never "Scampi".
 */
const CAUTION = new RegExp(`\\b(?:${[
  // phrases
  'not recommend', "wouldn'?t recommend", 'would not recommend', "don'?t recommend", 'do not recommend',
  "can'?t recommend", 'cannot recommend', 'can not recommend', 'never recommend', "isn'?t recommended",
  "aren'?t recommended", 'not-recommended', 'no longer recommend', 'recommend against', 'to skip', 'skip these',
  'poor reviews?', 'bad reviews?', 'stay away', 'steer clear', 'be careful', 'do not hire', "don'?t hire",
  'lost (?:its|their|his|her) licen[cs]e', 'rip-?offs?\\b',
  // words, with their own endings only
  'avoid(?:s|ed|ing|ance)?\\b', 'worst\\b', 'warn(?:s|ed|ings?)?\\b', 'complain(?:s|ed|ing|ts?)?\\b', 'beware\\b',
  'scam(?:s|med|mers?)?\\b', 'unlicensed\\b', 'lawsuits?\\b', 'terribl[ey]\\b', 'caution(?:s|ary)?\\b',
  'overpriced\\b',
].join('|')})`, 'iu');

/** True when the text holds a caution word (after `cautionText`). */
export const hasCautionWord = text => CAUTION.test(cautionText(text));

/** Labels an answer uses as headings or notes, never a business (review 4 item 1). Compared case-insensitively. */
const LABELS = new Set([
  'top pick', 'top picks', 'best overall', 'runner up', 'runner-up', 'honorable mention', 'honorable mentions',
  'hidden fees', 'rude staff', 'pros', 'cons', 'note', 'notes', 'tip', 'tips', 'summary', 'overview', 'pricing',
  'reviews',
]);
/** A name is at most this many words. */
export const NAME_WORDS_MAX = 6;

/**
 * True when a stored name reads as a business name we may list: no unclosed bracket, no comma followed by a capital
 * word ("Ace Plumbing, Avoid"), no caution word, not a label ("Top pick", "Hidden Fees"), and at most 6 words.
 * "Benjamin Franklin Plumbing" and "Mr. Rooter of Nashville" pass; "Roto-Rooter (Overpriced" does not.
 */
export function isListableName(name) {
  const text = plainText(decodeEntities(name)).replace(/\s+/gu, ' ').trim();
  if (text === '') return false;
  const count = ch => text.split(ch).length - 1;
  if (count('(') > count(')') || count('[') > count(']')) return false;
  if (/,\s*\p{Lu}/u.test(text)) return false;
  if (hasCautionWord(text)) return false;
  const label = text.toLowerCase().replace(/^[\s*_\-\u2013\u2014]+|[\s.:;!?*_\-\u2013\u2014]+$/gu, '');
  if (LABELS.has(label)) return false;
  const words = text.split(' ').filter(w => /[\p{L}\p{N}]/u.test(w));
  return words.length >= 1 && words.length <= NAME_WORDS_MAX;
}
