/**
 * answer-names.js: the name rules of judge fixes part 2, items A to C, in one place, so the report, "Who AI named",
 * "The other businesses AI named", the printout and the CSV all decide the same way. Pure: nothing is fetched,
 * stored or logged.
 *
 *  - isShortOwnerName(name, owner, ctx): the owner's own name written shorter ("Hyde Brothers" for "Hyde Brothers
 *    Booksellers") is the owner (item A).
 *  - sameBusinessName(a, b, ctx): two spellings of one other business ("Perenn" and "Perenn Bakery") (item B).
 *  - createNameGroups(ctx): groups names by `sameBusinessName` against each group's FIRST name only (no chaining).
 *  - isStreetAddress(name): "900 Library Plaza, Fort Wayne" is an address, never a business (item C).
 */

/**
 * A name as words: lower case, apostrophes dropped ("Merridee's" is "merridees"), "&" read as "and", every other
 * punctuation mark a space, a leading "the" left out.
 */
export function nameWords(name) {
  const text = String(name ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['\u2018\u2019\u02BC`\u00B4]/gu, '')
    .replace(/&/gu, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const list = text === '' ? [] : text.split(' ');
  return list.length > 1 && list[0] === 'the' ? list.slice(1) : list;
}

/** Plain business words that say nothing about which business it is (item A rule 3, item B rule 2). */
const GENERIC_WORDS = new Set([
  'and', 'of', 'at', 'in', 'best', 'top', 'good', 'great', 'quality', 'affordable', 'local', 'family', 'pro', 'pros',
  'professional', 'professionals', 'service', 'services', 'company', 'co', 'inc', 'llc', 'ltd', 'corp', 'group',
  'team', 'solutions', 'expert', 'experts', 'shop', 'store', 'stores', 'center', 'place', 'house', 'studio',
  'agency', 'office', 'brothers', 'bros', 'sons', 'associates', 'partners', 'enterprises', 'and co',
]);

/** Trade words: what the business does. A name made only of these is not distinctive (item A rule 3). */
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

/** Direction and area words: a short name made only of these and the typed city and state is a place (item A rule 3). */
const PLACE_WORDS = new Set([
  'north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest', 'downtown', 'midtown',
  'uptown', 'central', 'city', 'county', 'metro', 'area', 'greater', 'old', 'new', 'upper', 'lower',
]);

/** The last word of a neighborhood or district name ("Green Hills", "Belle Meade Village") (item A rule 5). */
const PLACE_ENDINGS = new Set([
  'hills', 'heights', 'park', 'village', 'valley', 'square', 'station', 'district', 'creek', 'ridge', 'grove', 'point',
  'landing', 'crossing', 'commons', 'gardens',
]);

/** One added word that normally marks a different business: "Home Depot Pro", "Smith Plumbing Supply" (item A rule 4). */
const DIFFERENT_BUSINESS = new Set([
  'pro', 'supply', 'supplies', 'rental', 'rentals', 'parts', 'outlet', 'academy', 'school', 'institute', 'foundation',
  'museum', 'annex', 'express', 'wholesale', 'warehouse',
]);

/** Words that start an added place ("of South Nashville", "at Green Hills", "in Franklin") (item A rule 2). */
const PLACE_JOINS = new Set(['of', 'at', 'in']);

const placeSet = ctx => new Set([...nameWords(ctx?.city), ...nameWords(ctx?.state)]);
const DIRECTIONS = new Set(['north', 'south', 'east', 'west']);

/** True for a neighborhood or district name: its last word is a place ending, or it is "12 South" (item A rule 5). */
export function isPlaceName(words) {
  const list = Array.isArray(words) ? words : nameWords(words);
  if (list.length === 0) return false;
  const last = list[list.length - 1];
  if (PLACE_ENDINGS.has(last)) return true;
  return list.length === 2 && /^\d+$/u.test(list[0]) && DIRECTIONS.has(last);
}

/**
 * Judge fixes part 2 item A: true when an answer's name is the owner's own name written SHORTER. All of these hold:
 *  1. it is a whole-word prefix of the owner's name, at least 2 words long;
 *  2. what the owner's name adds is exactly one word, or words that begin with "of", "at" or "in";
 *  3. it has a word that is not a generic business word, a trade word, a direction word or the typed city or state;
 *  4. the one added word is not one that marks a different business (pro, supply, rentals, outlet ...);
 *  5. it is not a neighborhood or district name ("Green Hills", "12 South").
 * When the answer's name is the longer one (or the same length), this says false and the usual rule decides.
 */
export function isShortOwnerName(name, owner, ctx = {}) {
  const short = nameWords(name);
  const full = nameWords(owner);
  if (short.length < 2 || short.length >= full.length) return false;
  if (!short.every((w, i) => full[i] === w)) return false;
  const added = full.slice(short.length);
  if (!(added.length === 1 || PLACE_JOINS.has(added[0]))) return false;
  if (added.length === 1 && DIFFERENT_BUSINESS.has(added[0])) return false;
  const places = placeSet(ctx);
  const distinctive = short.some(w => !GENERIC_WORDS.has(w) && !TRADE_WORDS.has(w) && !PLACE_WORDS.has(w)
    && !places.has(w) && !/^\d+$/u.test(w));
  if (!distinctive) return false;
  if (isPlaceName(short)) return false;
  return true;
}

// ---- item B: two spellings of one other business ---------------------------------------------------------------------

/** Generic business words that may end a name: "Perenn Bakery" is "Perenn" plus one of these (item B rule 2). */
const TAIL_WORDS = new Set([
  'bakery', 'bakeshop', 'breadbasket', 'cafe', 'coffee', 'restaurant', 'grill', 'kitchen', 'deli', 'bar', 'pub',
  'tavern', 'pizza', 'pizzeria', 'diner', 'eatery', 'market', 'plumbing', 'roofing', 'electric', 'heating', 'company',
  'co', 'inc', 'llc', 'ltd', 'corp', 'shop', 'store', 'services', 'service', 'salon', 'studio', 'spa', 'clinic',
  'dental', 'dentistry', 'books', 'booksellers', 'bookstore', 'florist', 'flowers', 'boutique', 'gallery', 'gym',
  'fitness', 'pharmacy', 'brewery', 'taproom', 'realty', 'insurance', 'hardware', 'repair', 'auto', 'group',
]);

const digitsOf = words => words.join(' ').replace(/\D+/gu, ' ').trim();

/** Edit distance of at most 1 (one letter added, dropped or changed). */
function oneEdit(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  if (Math.abs(x.length - y.length) > 1) return false;
  if (x.length === y.length) {
    let diff = 0;
    for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i] && ++diff > 1) return false;
    return diff === 1;
  }
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  let i = 0;
  while (i < s.length && s[i] === l[i]) i += 1;
  for (let j = i; j < s.length; j += 1) if (s[j] !== l[j + 1]) return false;
  return true;
}

/** Two lists of words that are equal, or differ in exactly one word by one letter, that word 7 or more long in both. */
function sameWords(x, y) {
  if (x.length !== y.length) return false;
  if (digitsOf(x) !== digitsOf(y)) return false;
  const diffs = [];
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) diffs.push(i);
  if (diffs.length === 0) return true;
  if (diffs.length !== 1) return false;
  const [a, b] = [x[diffs[0]], y[diffs[0]]];
  return Array.from(a).length >= 7 && Array.from(b).length >= 7 && /\D/u.test(a) && /\D/u.test(b) && oneEdit(a, b);
}

/**
 * Judge fixes part 2 item B: true when two names are two spellings of one business, after the usual clean-up:
 *  1. they are equal;
 *  2. one is the other plus exactly ONE trailing generic business word, and the shorter is not a single place word
 *     (the typed city or state, or a direction word): "Perenn" and "Perenn Bakery", never "Franklin" and "Franklin
 *     Bakery" in Franklin;
 *  3. the same number of words and the same digits, differing in exactly one word by exactly one letter, that word 7 or
 *     more characters long in both ("Merridee's" and "Meridee's"; never "Miller" and "Hiller").
 * Names that end in two different generic words ("Franklin Bakery", "Franklin Cafe") are never the same.
 */
export function sameBusinessName(a, b, ctx = {}) {
  const x = nameWords(a);
  const y = nameWords(b);
  if (x.length === 0 || y.length === 0) return false;
  const lastX = x[x.length - 1];
  const lastY = y[y.length - 1];
  if (x.length === y.length && lastX !== lastY && TAIL_WORDS.has(lastX) && TAIL_WORDS.has(lastY)) return false;
  if (sameWords(x, y)) return true;
  const [s, l] = x.length < y.length ? [x, y] : [y, x];
  if (l.length - s.length !== 1 || !TAIL_WORDS.has(l[l.length - 1])) return false;
  if (s.length === 1 && (placeSet(ctx).has(s[0]) || PLACE_WORDS.has(s[0]) || TAIL_WORDS.has(s[0]))) return false;
  return sameWords(s, l.slice(0, -1));
}

/**
 * Groups names by `sameBusinessName`, each against the FIRST name of a group only, so A and C are never merged
 * through B. `add(name)` returns the group's id. `shown(id)` is the spelling used most (ties: the longer one).
 */
export function createNameGroups(ctx = {}) {
  const groups = [];
  return {
    /** `key` (optional) is an exact merge key ("Ace Plumbing L.L.C." and "Ace Plumbing" share one); it is tried first. */
    add(name, key = '') {
      let id = key ? groups.findIndex(g => g.keys.has(key)) : -1;
      if (id === -1) id = groups.findIndex(g => sameBusinessName(g.first, name, ctx));
      if (id === -1) {
        id = groups.length;
        groups.push({ first: name, keys: new Set(), uses: new Map() });
      }
      if (key) groups[id].keys.add(key);
      const uses = groups[id].uses;
      uses.set(name, (uses.get(name) ?? 0) + 1);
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
const ADDRESS = new RegExp(`^\\s*(\\d+)\\s+((?:[\\p{L}\\p{N}][\\p{L}\\p{N}.'\\u2019-]*\\s+){1,4}?)(${STREET_WORDS})\\b\\.?(.*)$`, 'iu');

/**
 * Judge fixes part 2 item C: true when a name is a street address: a house number, one to four words and a street
 * word, and either something after the street word (a comma, a city, a state, a ZIP code) or a house number of 3 or
 * more digits with a street word other than "plaza" or "drive". "615 Plumbing", "100 Oaks Plaza", "5 Star Drive" and
 * "1st Street Bakery" are names; "4500 Harding Pike" and "900 Library Plaza, Fort Wayne" are addresses.
 */
export function isStreetAddress(name) {
  const m = ADDRESS.exec(String(name ?? '').normalize('NFKC'));
  if (!m) return false;
  const [, number, , street, rest] = m;
  if (/[\p{L}\p{N},]/u.test(rest)) return true;
  return number.length >= 3 && !['plaza', 'drive'].includes(street.toLowerCase());
}
