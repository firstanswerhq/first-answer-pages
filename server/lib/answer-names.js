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
const LEGAL_TAIL = new Set(['llc', 'pllc', 'inc', 'co', 'corp', 'ltd', 'company']);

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
  // Part 2e item 2: "Rob Hardin Law Firm", "Lee Company Home Services".
  'firm', 'company', 'home',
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
  'pasta',
]);

const DIRECTIONS = new Set(['north', 'south', 'east', 'west']);

/** The last word of a neighborhood or district name ("Green Hills", "Cool Springs") (item A rule 5, part 2b). */
const PLACE_ENDINGS = new Set([
  'hills', 'heights', 'park', 'village', 'valley', 'square', 'station', 'district', 'creek', 'ridge', 'grove', 'point',
  'landing', 'crossing', 'commons', 'gardens', 'hill', 'springs', 'points', 'corner', 'corners', 'row', 'end', 'town',
  'city', 'center', 'mills', 'bend', 'lake', 'river', 'hickory',
  // Part 2c item 10: the street words of item C, so "Main Street" and "Nolensville Pike" are places, never the owner.
  'street', 'st', 'avenue', 'ave', 'road', 'rd', 'boulevard', 'blvd', 'drive', 'dr', 'lane', 'ln', 'pike', 'highway',
  'hwy', 'parkway', 'pkwy', 'court', 'ct', 'trail', 'way', 'place', 'pl', 'circle', 'plaza',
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

/**
 * Judge fixes part 2d item 1c, the veto: a shorter answer name is NEVER the owner, whatever any other rule says, when
 *  - it is made only of place words (words of the typed city or state, north, south, east, west, numbers), or its last
 *    word is on the last-word list (neighborhood endings and street words: "Music City", "Green Hills", "Main Street");
 *  - or the words the owner's name adds include one that marks a different business (pro, supply, rentals, outlet ...).
 * Used by the answer reader, the report's owner check and the second look, so they never disagree.
 */
export function shortNameVeto(name, owner, ctx = {}) {
  const short = nameWords(name);
  const full = nameWords(owner);
  if (short.length === 0 || short.length >= full.length) return false;
  const place = cityStateWords(ctx);
  if (short.every(w => place.has(w) || DIRECTIONS.has(w) || /^\d+$/u.test(w))) return true;
  if (PLACE_ENDINGS.has(short[short.length - 1])) return true;
  const said = new Set(short);
  return full.some(w => !said.has(w) && DIFFERENT_BUSINESS.has(w));
}

/** Part 2e item 2: food words count like trade words when a second look decides ("Hattie B's Hot Chicken"). */
const FOOD_WORDS = new Set(['hot', 'chicken', 'bbq', 'barbecue', 'taco', 'tacos', 'burger', 'burgers', 'wings', 'sushi', 'donuts', 'bagels', 'biscuits']);

/**
 * Judge fixes part 2e item 2: true when a sure second look may add a name back as the owner. A name that isn't shorter
 * than the owner's always may. A shorter one may unless the veto rules it out, or the owner's name adds two or more
 * words that are not trade, food or generic business words, "and", "of", "at", "in", words of the typed city or
 * state, or a neighborhood at the end ("Cool Springs"). That keeps "Hyde" (adds "brothers", "booksellers") and
 * "State Farm" (adds "jane", "doe") out. "booksellers" names the people, so it isn't a trade word here.
 * Part 2f: every word the answer says must also be in the owner's name, and a non-plain added word is allowed
 * only when it is the single word added.
 */
export function secondLookMayAdd(name, owner, ctx = {}) {
  const short = nameWords(name);
  const full = nameWords(owner);
  if (short.length === 0 || short.length >= full.length) return true;
  if (shortNameVeto(name, owner, ctx)) return false;
  // Part 2f item 2: a missing or added apostrophe leaves one word ("merridees" is "merridee", "bs" is "b").
  const sameWord = (a, b) => a === b || a + 's' === b || b + 's' === a;
  // Part 2f item 1: every word the answer says must be a word of the owner's name ("Rob Smith Law" is not "Rob Hardin Law").
  if (!short.every(w => full.some(f => sameWord(w, f)))) return false;
  let added = full.filter(f => !short.some(w => sameWord(w, f)));
  if (isPlaceName(added)) added = [];
  const place = cityStateWords(ctx);
  // The typed service doesn't count here: "Hyde" with the service "booksellers" stays out.
  const plain = w => (TRADE_WORDS.has(w) && w !== 'booksellers') || FOOD_WORDS.has(w) || GENERIC_WORDS.has(w) || place.has(w);
  const other = added.filter(w => !plain(w));
  // Part 2f item 1: at most one added word that isn't plain, and only when it is the only word added
  // ("Merridee's" + "Breadbasket" passes; "State Farm" + "Smith Agency" and "Midas" + "Touch Cleaning" don't).
  if (other.length === 0) return true;
  // The single other word must come at the end, so "Smith Plumbing" is not "Smith Brothers Plumbing".
  return other.length === 1 && added.length === 1 && short.every((w, i) => sameWord(w, full[i]));
}

/** True when the answer's name has fewer words than the owner's (after the clean-up). */
export function isShorterName(name, owner) {
  const a = nameWords(name);
  return a.length > 0 && a.length < nameWords(owner).length;
}

/**
 * Judge fixes part 2 item A (part 2b): true when an answer's name is the owner's own name written SHORTER. All hold:
 *  1. it is a whole-word prefix of the owner's name, at least 2 words long;
 *  2. what the owner's name adds is exactly one word, or a run of words whose FIRST word is exactly "of", "at" or "in",
 *     or (part 2d) only trade, service and generic words, "and" and words of the typed city or state;
 *  3. it has a word that is not a generic business word, a trade word (the typed service's words included) or a place
 *     word;
 *  4. the one added word is not one that marks a different business (pro, supply, rentals, outlet ...);
 *  5. it is not a neighborhood or district name ("Green Hills", "Music City", "12 South").
 * Part 2d item 1: a shorter name is the owner when this says so OR the older core-name rule of the answer reader does,
 * unless `shortNameVeto` rules it out.
 */
export function isShortOwnerName(name, owner, ctx = {}) {
  const short = nameWords(name);
  const full = nameWords(owner);
  if (short.length < 2 || short.length >= full.length) return false;
  if (!short.every((w, i) => full[i] === w)) return false;
  if (shortNameVeto(name, owner, ctx)) return false;
  const added = full.slice(short.length);
  const service = new Set(nameWords(ctx?.service));
  // Part 2d item 1b: a third way through rule 2: every added word is a trade or service word, a generic business word,
  // "and", or a word of the typed city or state ("A Little Loving Care" for "A Little Loving Care Bakery & Cafe").
  const place = cityStateWords(ctx);
  const plainAdded = added.every(w => TRADE_WORDS.has(w) || service.has(w) || GENERIC_WORDS.has(w) || w === 'and' || place.has(w));
  if (!(added.length === 1 || PLACE_JOINS.has(added[0]) || plainAdded)) return false;
  if (added.length === 1 && DIFFERENT_BUSINESS.has(added[0])) return false;
  const distinctive = short.some(w => !GENERIC_WORDS.has(w) && !TRADE_WORDS.has(w) && !service.has(w)
    && !isPlaceWord(w, ctx) && !/^\d+$/u.test(w));
  if (!distinctive) return false;
  if (isPlaceName(short)) return false;
  return true;
}

// ---- item B: two spellings of one other business ---------------------------------------------------------------------

/** Part 2b item B rule 2: the closed list of generic words that may end a name ("coffee" added by part 2c item 9). */
const TAIL_WORDS = new Set([
  'bakery', 'cafe', 'coffee', 'restaurant', 'plumbing', 'shop', 'store', 'services', 'service', 'market', 'grill', 'bar',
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

/**
 * Judge fixes part 2 item B (part 2b, part 2c item 9): true when two names are two spellings of one business, after the
 * clean-up:
 *  1. they are equal (two names with the same number of words never merge otherwise);
 *  2. one is the other plus exactly ONE trailing word from the closed list (bakery, cafe, coffee, restaurant, plumbing,
 *     shop, store, services, service, market, grill, bar, salon, studio, bookstore, books), and the shorter is not a
 *     single place word ("Franklin" is never "Franklin Bakery" in Franklin);
 *  3. (part 2d) both were written with a possessive 's on their first word, one is that single word and the other is
 *     exactly two words, and the two first words are equal or one doubled letter apart ("Merridee's" and "Meridee's
 *     Breadbasket"). This is the only place a doubled letter is allowed.
 */
export function sameBusinessName(a, b, ctx = {}) {
  return sameWords(cleanedName(a), cleanedName(b), placeTest(ctx));
}

/** Part 2d item 2: true when the name's first word is written with a possessive 's ("Merridee's", "The Joe's Diner"). */
const POSSESSIVE_FIRST = /^\s*(?:the\s+)?[\p{L}\p{N}]+['\u2018\u2019\u02BC]s(?![\p{L}\p{N}])/iu;

/** The cleaned words of a name, marked `possessive` when its first word had a possessive 's. */
function cleanedName(name) {
  const w = nameWords(name);
  w.possessive = POSSESSIVE_FIRST.test(String(name ?? '').normalize('NFKC'));
  return w;
}

/** Part 2c item 11: the place-word test for one city and state, worked out once. */
function placeTest(ctx) {
  const own = cityStateWords(ctx);
  return w => own.has(w) || DIRECTIONS.has(w) || PLACE_ENDINGS.has(w);
}

/** `sameBusinessName` on cleaned words (part 2c item 11: each name is cleaned once). */
function sameWords(x, y, isPlace) {
  if (x.length === 0 || y.length === 0) return false;
  if (x.join(' ') === y.join(' ')) return true;
  if (neverWords(x, y)) return false;
  if (x.length === y.length) return false;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  if (l.length - s.length === 1 && TAIL_WORDS.has(l[l.length - 1]) && s.join(' ') === l.slice(0, -1).join(' ')) {
    return !(s.length === 1 && isPlace(s[0]));
  }
  // Part 2d item 2, the possessive rule: both written with a possessive 's on the first word, one that single word and
  // the other exactly two words, the first words equal or one doubled letter apart ("Merridee's", "Meridee's
  // Breadbasket"). Nothing else merges a one-word name with a two-word one except the closed-list rule above.
  if (s.length === 1 && l.length === 2 && s.possessive === true && l.possessive === true) {
    return l[0] === s[0] || doubledLetterPair(l[0], s[0]);
  }
  return false;
}

/**
 * Part 2b item B, part 2c item 9, part 2d item 2: a pair that is never one business: two names of the same length that
 * end in two different words of the closed list ("Franklin Bakery", "Franklin Cafe"); names whose digits differ
 * ("Studio 1", "Studio 11"); and two different names with the same number of words ("Johnson" and "Johnston",
 * "Hoffman" and "Hoffmann", "Williams" and "William", "Hermitage" and "Heritage"). "Brentwood Dental" and "Brentwood
 * Dental Spa" are not a never pair: they stay apart only because "spa" is not on the closed list.
 */
export function neverSameBusiness(a, b, ctx = {}) {
  void ctx;
  return neverWords(nameWords(a), nameWords(b));
}

/** `neverSameBusiness` on cleaned words. */
function neverWords(x, y) {
  if (x.length === 0 || y.length === 0 || x.join(' ') === y.join(' ')) return false;
  const lastX = x[x.length - 1];
  const lastY = y[y.length - 1];
  // Two closed-list endings on the same words ("Franklin Bakery", "Franklin Cafe"). "Perenn Bakery" and "Perenn Bakery
  // Shop" are not this case: the second only adds a word.
  if (x.length === y.length && lastX !== lastY && TAIL_WORDS.has(lastX) && TAIL_WORDS.has(lastY)) return true;
  if (digitsOf(x) !== digitsOf(y)) return true;
  if (x.length === y.length) return true;
  return false;
}

/**
 * Groups names (part 2b item B): a name joins a group only when it matches the group's FIRST name (or shares its exact
 * merge key, `key`) and is never-paired with no name already in the group. Names are added in question order, then
 * list order. `add(name)` returns the group's id. `shown(id)` is the spelling used most (ties: the longer one).
 */
export function createNameGroups(ctx = {}) {
  const groups = [];
  // Part 2c item 11: one pass. Each name is cleaned once, and a name is compared only with the groups that could take
  // it: those holding its merge key, and those whose first name starts with the same word once doubled letters are
  // read as one (every rule above needs that: equal names, an added last word, or rule 3's doubled letter).
  const isPlace = placeTest(ctx);
  const wordsOf = new Map();
  const words = name => {
    let w = wordsOf.get(name);
    if (!w) {
      w = cleanedName(name);
      wordsOf.set(name, w);
    }
    return w;
  };
  const byKey = new Map();
  const byStart = new Map();
  const startOf = w => (w.length > 0 ? w[0].replace(/(\p{L})\1+/gu, '$1') : '');
  return {
    add(name, key = '') {
      const w = words(name);
      const fits = g => !g.names.some(n => neverWords(words(n), w));
      let id = -1;
      if (key) id = (byKey.get(key) ?? []).find(gid => fits(groups[gid])) ?? -1;
      if (id === -1) id = (byStart.get(startOf(w)) ?? []).find(gid => sameWords(words(groups[gid].first), w, isPlace) && fits(groups[gid])) ?? -1;
      if (id === -1) {
        id = groups.length;
        groups.push({ first: name, names: [], keys: new Set(), uses: new Map() });
        const start = startOf(w);
        if (!byStart.has(start)) byStart.set(start, []);
        byStart.get(start).push(id);
      }
      const g = groups[id];
      if (key && !g.keys.has(key)) {
        g.keys.add(key);
        if (!byKey.has(key)) byKey.set(key, []);
        // Kept in group order, so the first group that fits wins, as before.
        byKey.get(key).push(id);
        byKey.get(key).sort((p, q) => p - q);
      }
      if (!g.names.includes(name)) g.names.push(name);
      g.uses.set(name, (g.uses.get(name) ?? 0) + 1);
      return id;
    },
    /** Part 2d item 2: the group `add` would put the name in, or -1 for a new one. Nothing is changed. */
    peek(name, key = '') {
      const w = words(name);
      const fits = g => !g.names.some(n => neverWords(words(n), w));
      let id = -1;
      if (key) id = (byKey.get(key) ?? []).find(gid => fits(groups[gid])) ?? -1;
      if (id === -1) id = (byStart.get(startOf(w)) ?? []).find(gid => sameWords(words(groups[gid].first), w, isPlace) && fits(groups[gid])) ?? -1;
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

// Part 2c item 8: what may follow the street word in an address: a direction (N, S, E, W, North, South, East, West),
// a unit (Suite, Ste, Unit, Apt or # and its number), or a direction and then a unit; then optionally a comma and more.
const DIRECTION_AFTER = '(?:north|south|east|west|n|s|e|w)\\.?';
const UNIT_AFTER = '(?:(?:suite|ste|unit|apt)\\.?\\s*#?\\s*|#\\s*)[\\p{L}\\p{N}-]+';
const AFTER_STREET = new RegExp(`^(?:${DIRECTION_AFTER}(?:\\s+${UNIT_AFTER})?|${UNIT_AFTER})(?:\\s*,.*)?$`, 'iu');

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
  // Part 2c item 8: a direction or a unit after the street word is still the address ("2100 8th Ave S",
  // "4500 Harding Pike Suite 200", "123 Main Street #4"), whatever the house number.
  if (after !== '' && AFTER_STREET.test(after)) return true;
  const lastWord = text.split(/\s+/u).at(-1) ?? '';
  if (after !== '' && (/^\d{5}(?:-\d{4})?$/u.test(lastWord) || (/^[A-Z]{2}$/u.test(lastWord) && US_STATE_CODES.has(lastWord)))) return true;
  const city = nameWords(ctx?.city);
  const next = nameWords(after);
  if (city.length > 0 && city.every((w, i) => next[i] === w)) return true;
  return after === '' && number.length >= 3 && !['plaza', 'drive'].includes(street.toLowerCase());
}
