/**
 * answer-names.js: the name rules of judge fixes part 2, items A to C, as corrected by part 2b, in one place, so the
 * report, "Who AI named", "The other businesses AI named", the printout and the CSV all decide the same way. Pure:
 * nothing is fetched, stored or logged.
 *
 *  - isShortOwnerName(name, owner, ctx): the owner's own name written shorter ("Hyde Brothers" for "Hyde Brothers
 *    Booksellers") is the owner (item A). When the answer's name is the shorter one, this is the whole test.
 *  - sameBusinessName(a, b, ctx): two spellings of one other business ("Perenn" and "Perenn Bakery") (item B).
 *  - neverSameBusiness(a, b, ctx): a pair that must never share a row ("Perenn Bakery" and "Perenn Cafe").
 *  - createNameGroups(ctx): groups names: a name joins a group only when it matches the group's FIRST name and is
 *    never-paired with no name already in it (no chaining).
 *  - isStreetAddress(name, ctx): "900 Library Plaza, Fort Wayne" is an address, never a business (item C).
 *
 * `ctx` holds the typed city and state.
 */

import { US_STATE_CODES } from './listing-fields.js';

/** Legal endings left out before names are compared (part 2b item 0). */
const LEGAL_TAIL = new Set(['llc', 'inc', 'co', 'corp', 'ltd', 'company']);

/**
 * Part 2b item 0, the one clean-up for names: lower case; "&" is "and"; a trailing 's is dropped ("Merridee's" is the
 * one word "merridee"); other punctuation is removed; a leading "the" and a trailing LLC, Inc, Co, Corp, Ltd or
 * Company are left out.
 */
export function nameWords(name) {
  const text = String(name ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC`\u00B4]/gu, "'")
    .replace(/(?<=[\p{L}\p{N}])'s\b/gu, '')
    .replace(/'/gu, '')
    .replace(/&/gu, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  let list = text === '' ? [] : text.split(' ');
  if (list.length > 1 && list[0] === 'the') list = list.slice(1);
  while (list.length > 1 && LEGAL_TAIL.has(list[list.length - 1])) list = list.slice(0, -1);
  return list;
}

/** Plain business words that say nothing about which business it is (item A rule 3). */
const GENERIC_WORDS = new Set([
  'and', 'of', 'at', 'in', 'best', 'top', 'good', 'great', 'quality', 'affordable', 'local', 'family', 'pro', 'pros',
  'professional', 'professionals', 'service', 'services', 'group', 'team', 'solutions', 'expert', 'experts', 'shop',
  'store', 'stores', 'place', 'house', 'studio', 'agency', 'office', 'associates', 'partners', 'enterprises',
]);

/** Trade words: what a business does (item A rule 3). The typed service's words count too. */
const TRADE_WORDS = new Set([
  'plumbing', 'plumber', 'plumbers', 'roofing', 'roofer', 'roofers', 'electric', 'electrical', 'electrician',
  'electricians', 'hvac', 'heating', 'cooling', 'air', 'drain', 'drains', 'repair', 'repairs', 'construction',
  'contractor', 'contractors', 'landscaping', 'lawn', 'cleaning', 'cleaners', 'painting', 'painters', 'auto',
  'automotive', 'salon', 'barber', 'barbers', 'law', 'lawyer', 'lawyers', 'attorney', 'attorneys', 'restaurant',
  'restaurants', 'cafe', 'bakery', 'bakeries', 'bakers', 'market', 'grill', 'bar', 'pizza', 'deli', 'dental',
  'dentist', 'dentistry', 'clinic', 'realty', 'insurance', 'hardware', 'books', 'booksellers', 'bookstore',
  'florist', 'flowers', 'gym', 'fitness', 'spa', 'pharmacy', 'taproom', 'brewery', 'pub', 'tavern', 'boutique',
  'gallery', 'nursery', 'pest', 'moving', 'movers', 'tax', 'accounting', 'handyman', 'flooring', 'pool', 'pools',
]);

const DIRECTIONS = new Set(['north', 'south', 'east', 'west']);

/** The last word of a neighborhood or district name ("Green Hills", "Cool Springs") (item A rule 5, part 2b). */
const PLACE_ENDINGS = new Set([
  'hills', 'heights', 'park', 'village', 'valley', 'square', 'station', 'district', 'creek', 'ridge', 'grove', 'point',
  'landing', 'crossing', 'commons', 'gardens', 'hill', 'springs', 'points', 'corner', 'corners', 'row', 'end', 'town',
  'city', 'center', 'mills', 'bend', 'lake', 'river', 'hickory',
]);

/** One added word that normally marks a different business: "Home Depot Pro", "Smith Plumbing Supply" (item A rule 4). */
const DIFFERENT_BUSINESS = new Set([
  'pro', 'supply', 'supplies', 'rental', 'rentals', 'parts', 'outlet', 'academy', 'school', 'institute', 'foundation',
  'museum', 'annex', 'express', 'wholesale', 'warehouse',
]);

/** The FIRST word of an added place ("of South Nashville", "at Green Hills", "in Franklin") (item A rule 2). */
const PLACE_JOINS = new Set(['of', 'at', 'in']);

const cityStateWords = ctx => new Set([...nameWords(ctx?.city), ...nameWords(ctx?.state)]);

/** Part 2b item 0: a place word is a word of the typed city or state, a direction, or a neighborhood last word. */
export function isPlaceWord(word, ctx = {}) {
  return cityStateWords(ctx).has(word) || DIRECTIONS.has(word) || PLACE_ENDINGS.has(word);
}

/** True for a neighborhood or district name: its last word is a place ending, or it is "12 South" (item A rule 5). */
export function isPlaceName(words) {
  const list = Array.isArray(words) ? words : nameWords(words);
  if (list.length === 0) return false;
  const last = list[list.length - 1];
  if (PLACE_ENDINGS.has(last)) return true;
  return list.length === 2 && /^\d+$/u.test(list[0]) && DIRECTIONS.has(last);
}

/** True when the answer's name has fewer words than the owner's (after the clean-up). */
export function isShorterName(name, owner) {
  const a = nameWords(name);
  return a.length > 0 && a.length < nameWords(owner).length;
}

/**
 * Judge fixes part 2 item A (part 2b): true when an answer's name is the owner's own name written SHORTER. All hold:
 *  1. it is a whole-word prefix of the owner's name, at least 2 words long;
 *  2. what the owner's name adds is exactly one word, or a run of words whose FIRST word is exactly "of", "at" or "in";
 *  3. it has a word that is not a generic business word, a trade word (the typed service's words included) or a place
 *     word;
 *  4. the one added word is not one that marks a different business (pro, supply, rentals, outlet ...);
 *  5. it is not a neighborhood or district name ("Green Hills", "Music City", "12 South").
 * When the answer's name is the shorter one these rules are the whole test (the caller says so); when it is the longer
 * one this says false and the usual rule decides.
 */
export function isShortOwnerName(name, owner, ctx = {}) {
  const short = nameWords(name);
  const full = nameWords(owner);
  if (short.length < 2 || short.length >= full.length) return false;
  if (!short.every((w, i) => full[i] === w)) return false;
  const added = full.slice(short.length);
  if (!(added.length === 1 || PLACE_JOINS.has(added[0]))) return false;
  if (added.length === 1 && DIFFERENT_BUSINESS.has(added[0])) return false;
  const service = new Set(nameWords(ctx?.service));
  const distinctive = short.some(w => !GENERIC_WORDS.has(w) && !TRADE_WORDS.has(w) && !service.has(w)
    && !isPlaceWord(w, ctx) && !/^\d+$/u.test(w));
  if (!distinctive) return false;
  if (isPlaceName(short)) return false;
  return true;
}

// ---- item B: two spellings of one other business ---------------------------------------------------------------------

/** Part 2b item B rule 2: the closed list of generic words that may end a name. */
const TAIL_WORDS = new Set([
  'bakery', 'cafe', 'restaurant', 'plumbing', 'shop', 'store', 'services', 'service', 'market', 'grill', 'bar',
  'salon', 'studio', 'bookstore', 'books',
]);

const digitsOf = words => words.join(' ').replace(/\D+/gu, ' ').trim();

/** True when one word is the other with one letter of a doubled pair taken out ("merridee", "meridee"). */
export function doubledLetterPair(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  if (Math.abs(x.length - y.length) !== 1) return false;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  for (let i = 0; i < l.length; i += 1) {
    if (l[i] !== l[i - 1] && l[i] !== l[i + 1]) continue;
    if ([...l.slice(0, i), ...l.slice(i + 1)].join('') === s.join('')) return true;
  }
  return false;
}

/** Rule 3: the same words, but one word spelled with a doubled letter once, 7 or more characters long in both. */
function doubledSpelling(x, y) {
  if (x.length !== y.length || digitsOf(x) !== digitsOf(y)) return false;
  const diffs = [];
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) diffs.push(i);
  if (diffs.length !== 1) return false;
  const [a, b] = [x[diffs[0]], y[diffs[0]]];
  return Array.from(a).length >= 7 && Array.from(b).length >= 7 && doubledLetterPair(a, b);
}

/**
 * Judge fixes part 2 item B (part 2b): true when two names are two spellings of one business, after the clean-up:
 *  1. they are equal;
 *  2. one is the other plus exactly ONE trailing word from the closed list (bakery, cafe, restaurant, plumbing, shop,
 *     store, services, service, market, grill, bar, salon, studio, bookstore, books), and the shorter is not a single
 *     place word ("Franklin" is never "Franklin Bakery" in Franklin);
 *  3. the same number of words and the same digits, differing in exactly one word where one spelling has a doubled
 *     letter and the other has it once, that word 7 or more characters in both ("Hollister", "Holister");
 *  4. one is a single word of 7 or more letters that is not a place word, the other is exactly two words, and its first
 *     word is that word or differs from it only by a doubled letter ("Merridee's" and "Meridee's Breadbasket").
 */
export function sameBusinessName(a, b, ctx = {}) {
  const x = nameWords(a);
  const y = nameWords(b);
  if (x.length === 0 || y.length === 0) return false;
  if (x.join(' ') === y.join(' ')) return true;
  if (neverSameBusiness(a, b, ctx)) return false;
  if (doubledSpelling(x, y)) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  if (l.length - s.length === 1 && TAIL_WORDS.has(l[l.length - 1]) && s.join(' ') === l.slice(0, -1).join(' ')) {
    return !(s.length === 1 && isPlaceWord(s[0], ctx));
  }
  if (s.length === 1 && l.length === 2) {
    const word = s[0];
    if (Array.from(word).length >= 7 && /^\p{L}+$/u.test(word) && !isPlaceWord(word, ctx)
      && (l[0] === word || doubledLetterPair(l[0], word))) return true;
  }
  return false;
}

/**
 * Part 2b item B: a pair that is never one business: names that end in two different words of the closed list
 * ("Franklin Bakery", "Franklin Cafe"), names whose digits differ ("Studio 1", "Studio 11"), and names of the same
 * length that differ in one word by a letter that is not a doubled-letter spelling ("Johnson", "Johnston";
 * "Anderson", "Andersen"; "Miller", "Hiller").
 */
export function neverSameBusiness(a, b, ctx = {}) {
  void ctx;
  const x = nameWords(a);
  const y = nameWords(b);
  if (x.length === 0 || y.length === 0 || x.join(' ') === y.join(' ')) return false;
  const lastX = x[x.length - 1];
  const lastY = y[y.length - 1];
  if (lastX !== lastY && TAIL_WORDS.has(lastX) && TAIL_WORDS.has(lastY)) return true;
  if (digitsOf(x) !== digitsOf(y)) return true;
  if (x.length === y.length) {
    const diffs = [];
    for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) diffs.push(i);
    if (diffs.length === 1 && !doubledLetterPair(x[diffs[0]], y[diffs[0]])) return true;
  }
  return false;
}

/**
 * Groups names (part 2b item B): a name joins a group only when it matches the group's FIRST name (or shares its exact
 * merge key, `key`) and is never-paired with no name already in the group. Names are added in question order, then
 * list order. `add(name)` returns the group's id. `shown(id)` is the spelling used most (ties: the longer one).
 */
export function createNameGroups(ctx = {}) {
  const groups = [];
  return {
    add(name, key = '') {
      const fits = g => !g.names.some(n => neverSameBusiness(n, name, ctx));
      let id = key ? groups.findIndex(g => g.keys.has(key) && fits(g)) : -1;
      if (id === -1) id = groups.findIndex(g => sameBusinessName(g.first, name, ctx) && fits(g));
      if (id === -1) {
        id = groups.length;
        groups.push({ first: name, names: [], keys: new Set(), uses: new Map() });
      }
      const g = groups[id];
      if (key) g.keys.add(key);
      if (!g.names.includes(name)) g.names.push(name);
      g.uses.set(name, (g.uses.get(name) ?? 0) + 1);
      return id;
    },
    shown(id) {
      const g = groups[id];
      if (!g) return '';
      return [...g.uses.entries()]
        .sort((p, q) => q[1] - p[1] || Array.from(q[0]).length - Array.from(p[0]).length)[0][0];
    },
  };
}

// ---- item C: a street address is not a business ----------------------------------------------------------------------

const STREET_WORDS = 'street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|pike|highway|hwy|parkway|pkwy|court|ct|trail|way|place|pl|circle|plaza';
// A house number is a whole word made only of digits ("1st" and "5th" are not house numbers).
const ADDRESS = new RegExp(`^\\s*(\\d+)\\s+((?:[\\p{L}\\p{N}][\\p{L}\\p{N}.'\\u2019-]*\\s+){1,4}?)(${STREET_WORDS})\\b\\.?(.*)$`, 'iu');

/**
 * Judge fixes part 2 item C (part 2b): true when a name is a street address: a house number (digits only), one to four
 * words and a street word, and EITHER the street word is followed by a comma, OR the name ends with a two-letter state
 * code or a 5-digit ZIP code, OR the next word after the street word is the typed city, OR the house number is 3 or more
 * digits, the street word is not "plaza" or "drive", and nothing follows it. "615 Plumbing", "100 Oaks Plaza (Dental)",
 * "5 Star Drive (In)", "4500 Harding Pike Animal Hospital" and "1st Street Bakery" are names.
 */
export function isStreetAddress(name, ctx = {}) {
  const text = String(name ?? '').normalize('NFKC').trim();
  const m = ADDRESS.exec(text);
  if (!m) return false;
  const [, number, , street, rest] = m;
  const after = rest.trim();
  if (/^,/u.test(after)) return true;
  const lastWord = text.split(/\s+/u).at(-1) ?? '';
  if (after !== '' && (/^\d{5}(?:-\d{4})?$/u.test(lastWord) || (/^[A-Z]{2}$/u.test(lastWord) && US_STATE_CODES.has(lastWord)))) return true;
  const city = nameWords(ctx?.city);
  const next = nameWords(after);
  if (city.length > 0 && city.every((w, i) => next[i] === w)) return true;
  return after === '' && number.length >= 3 && !['plaza', 'drive'].includes(street.toLowerCase());
}
