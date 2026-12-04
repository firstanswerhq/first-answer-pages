/**
 * competitor-name.js: the one test of whether a stored "name" from an AI answer is a business name we may list, the
 * one test of whether a name is the owner's own, and the caution words (named competitors review 3 item 3, final read
 * review 4 items 1 and 2, review 5 part A). Used by the "Who AI named" table (agency-report.js), "The other businesses
 * AI named" (named-competitors.js) and each answer's own list of names (grade-html.js), so all three list the same
 * names, cleaned the same way. Pure.
 */

import { plainName } from './text-clean.js';
import { nameTokens } from './health-compare.js';
import { isShortOwnerName, isShorterName, shortNameVeto } from './answer-names.js';
import { isOwnerEntry } from './name-match.js';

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
  return plainName(decodeEntities(text))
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
const CAUTION_PARTS = [
  // phrases
  'not recommend', "wouldn'?t recommend", 'would not recommend', "don'?t recommend", 'do not recommend',
  "can'?t recommend", 'cannot recommend', 'can not recommend', 'never recommend', "isn'?t recommended",
  "aren'?t recommended", 'not-recommended', 'no longer recommend', 'recommend against', 'to skip', 'skip these',
  'poor reviews?', 'bad reviews?', 'stay away', 'steer clear', 'be careful', 'do not hire', "don'?t hire",
  'lost (?:its|their|his|her) licen[cs]e', 'rip(?:-|\\s)?offs?\\b',
  // words, with their own endings only
  'avoid(?:s|ed|ing|ance)?\\b', 'worst\\b', 'warn(?:s|ed|ings?)?\\b', 'complain(?:s|ed|ing|ts?)?\\b', 'beware\\b',
  'scam(?:s|med|mers?)?\\b', 'unlicensed\\b', 'lawsuits?\\b', 'terribl[ey]\\b', 'caution(?:s|ed|ary)?\\b',
  'overpriced\\b',
];
const CAUTION = new RegExp(`\\b(?:${CAUTION_PARTS.join('|')})`, 'iu');

/** True when the text holds a caution word (after `cautionText`). The answer-level test; names use `isListableName`. */
export const hasCautionWord = text => CAUTION.test(cautionText(text));

// ---- names ------------------------------------------------------------------------------------------------------

/** Words that, in a NAME, also say it is not a business we may list (review 5 items A3 and A4). */
const NAME_BAD = new RegExp(`\\b(?:${[
  ...CAUTION_PARTS, 'not licensed', 'fraud(?:s|ulent)?\\b', 'skip(?:ped)?\\b', 'permanently closed', 'closed\\b',
].join('|')})`, 'giu');

/** One-word tails after a comma that say "this is a note, not a name" ("Ace Plumbing, Avoid"). */
const TAIL_WORDS = new Set(['note', 'tip', 'pros', 'cons', 'update', 'pricey', 'expensive', 'rude', 'slow', 'unreliable']);

/** Labels an answer uses as headings or notes, never a business (review 4 item 1, review 5 item A4). */
const LABELS = new Set([
  'top pick', 'top picks', 'best overall', 'best value', 'best budget', 'budget option', 'budget pick', 'runner up',
  'runner-up', 'runners-up', 'honorable mention', 'honorable mentions', "editor's choice", 'editors choice',
  'hidden fees', 'rude staff', 'poor service', 'high prices', 'key takeaways', 'key takeaway', 'pros', 'cons', 'note',
  'notes', 'tip', 'tips', 'summary', 'overview', 'pricing', 'reviews',
]);
/** A name is at most this many words. */
export const NAME_WORDS_MAX = 6;
/** A name is shown at most this many code points long. */
export const NAME_MAX = 80;

/** A name as the tests read it: entities decoded, `plainName`, every Unicode hyphen U+2010 to U+2015 made "-", curly apostrophes made '. */
function nameText(name) {
  return plainName(decodeEntities(name)).replace(/[\u2010-\u2015]/gu, '-').replace(/[\u2018\u2019\u02BC]/gu, "'");
}

/**
 * True when a stored name reads as a business name we may list (review 4 item 1, review 5 items A2 to A4):
 *  - it has a letter (not "1."), no unclosed bracket, and at most 6 words;
 *  - it is not a label ("Top Pick", "Runner-up", "Editor's Choice"), with or without a leading "Our" or "The";
 *  - a comma is fine ("Ace Plumbing, LLC", "Hiller Plumbing, Heating, Cooling & Electrical") unless the part after it
 *    is ONE word that is a caution or note word ("Ace Plumbing, Avoid");
 *  - a caution word rejects it only when it ends the name, is inside brackets, or follows a colon, a spaced dash or a
 *    comma ("Ace Plumbing Fraud", "Ace Plumbing (Not Licensed)", "Ace Plumbing: Skip"); at the start or in the middle
 *    of a name that ends in ordinary words it is kept ("Scam-Free Roofing", "Terrible Herbst").
 */
export function isListableName(name) {
  const text = nameText(name);
  if (text === '' || !/\p{L}/u.test(text)) return false;
  const count = ch => text.split(ch).length - 1;
  if (count('(') > count(')') || count('[') > count(']')) return false;
  const words = text.split(' ').filter(w => /[\p{L}\p{N}]/u.test(w));
  if (words.length < 1 || words.length > NAME_WORDS_MAX) return false;

  const label = text.toLowerCase()
    .replace(/^[\s*_\-]+|[\s.:;!?*_\-]+$/gu, '')
    .replace(/^(?:our|the)\s+/u, '');
  if (LABELS.has(label)) return false;

  // A comma followed by one caution or note word.
  for (const piece of text.split(',').slice(1)) {
    const tail = piece.trim().replace(/[.!?:;]+$/u, '');
    if (tail !== '' && !/\s/u.test(tail)) {
      NAME_BAD.lastIndex = 0;
      if (NAME_BAD.test(tail) || TAIL_WORDS.has(tail.toLowerCase())) return false;
    }
  }

  // A caution word at the end, inside brackets, or after a colon, spaced dash or comma.
  for (const m of text.matchAll(NAME_BAD)) {
    const start = m.index;
    let end = start + m[0].length;
    while (end < text.length && /\p{L}/u.test(text[end])) end += 1;
    if (/^[\s.!?:;)\]]*$/u.test(text.slice(end))) return false;
    const before = text.slice(0, start);
    // Inside brackets: more "(" than ")" (or "[" than "]") before it.
    if (before.split('(').length > before.split(')').length) return false;
    if (before.split('[').length > before.split(']').length) return false;
    if (/(?:[:,]|\s-|[\u2013\u2014])\s*$/u.test(before)) return false;
  }
  return true;
}

/**
 * The one helper for every place that lists another business's name (review 5 item A1): '' when the stored name is
 * not a business name we may list, else the name as one plain line, at most 80 code points.
 */
export function listName(raw) {
  if (typeof raw !== 'string' || !isListableName(raw)) return '';
  return Array.from(plainName(raw)).slice(0, NAME_MAX).join('').trim();
}

// ---- the owner (review 5 item A6) -----------------------------------------------------------------------------------

/**
 * The key that merges "Ace Plumbing", "Ace Plumbing LLC", "Ace Plumbing L.L.C.", "Ace Plumbing PLLC",
 * "Ace Plumbing, Inc." and "Ace's Plumbing": lower case, no punctuation, without LLC, Inc, Co and a trailing 's.
 */
export function mergeKey(name) {
  const text = plainName(decodeEntities(name))
    .replace(/['\u2019]s\b/giu, '')
    .replace(/\bP\.?\s?L\.?\s?L\.?\s?C\b\.?/giu, ' LLC ')
    .replace(/\bL\.\s?L\.\s?C\b\.?/giu, ' LLC ');
  return nameTokens(text).join(' ');
}

/** True when one key is the other with one letter added or taken out, or two neighbors swapped (never a substitution). */
function oneLetterApart(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  if (x.length === y.length) {
    const diffs = [];
    for (let i = 0; i < x.length && diffs.length <= 2; i += 1) if (x[i] !== y[i]) diffs.push(i);
    return diffs.length === 2 && diffs[1] === diffs[0] + 1 && x[diffs[0]] === y[diffs[1]] && x[diffs[1]] === y[diffs[0]];
  }
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  if (l.length - s.length !== 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i += 1;
  for (let j = i; j < s.length; j += 1) if (s[j] !== l[j + 1]) return false;
  return true;
}

/**
 * True only for the owner's own business, in any trade (review 5 item A6): after lower case, punctuation and LLC,
 * Inc and Co are taken out, the two names are equal, or one is the other with a single letter missing or doubled, or
 * two neighbors swapped. "Zephyr Plumbng" and "Hiler Plumbing" are the owner's own; "Miller Plumbing" for "Hiller
 * Plumbing", "Moe's Diner" for "Joe's Diner" and "Rob's Tacos" for "Bob's Tacos" are other businesses.
 */
export function isOwnerName(name, owner, ctx = {}) {
  const a = mergeKey(name);
  const b = mergeKey(owner);
  if (a === '' || b === '') return false;
  // Judge fixes part 2 item A: the owner's name written shorter ("Hyde Brothers" for "Hyde Brothers Booksellers").
  // `ctx` holds the typed city and state, so "South Nashville" in Nashville is a place, never the owner.
  // Part 2d item 1: for an answer name with fewer words than the owner's, the answer reader's own rule decides (the
  // older core-name rule or the shorter-name rule, with the veto), given the same service, city, state and website,
  // so the report and the reader never disagree. The same name written without spaces still counts.
  if (isShorterName(name, owner)) {
    if (shortNameVeto(name, owner, ctx)) return false;
    return a === b || isOwnerEntry(name, {
      name: owner, city: ctx?.city, state: ctx?.state, service: ctx?.service, website: ctx?.website,
    });
  }
  return a === b || oneLetterApart(a, b) || isShortOwnerName(name, owner, ctx);
}
