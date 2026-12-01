// Name matching for the AI visibility grader: is the business named in an AI
// answer, where does it sit in the answer's list, and who else is listed.
// Pure functions. Nothing here logs or stores answer text.

import { normalizeForMatch as baseNormalize } from './seance.js';

/** The shared normalizer, with "&" read as the word "and" so "Window & Pressure" and "Window and Pressure" match. */
function normalizeForMatch(s) {
  return baseNormalize(String(s ?? '').replace(/&/g, ' and '));
}

const LEGAL = new Set([
  'llc', 'inc', 'incorporated', 'co', 'company', 'corp', 'corporation', 'ltd', 'pllc', 'pc', 'lp', 'llp',
]);

// Words that name a trade or service. A name made only of these is not distinctive.
const TRADE = new Set([
  'plumbing', 'plumber', 'plumbers', 'roofing', 'roofer', 'roofers', 'roof', 'roofs',
  'electric', 'electrical', 'electrician', 'electricians', 'hvac', 'heating', 'cooling', 'air',
  'conditioning', 'ac', 'drain', 'drains', 'sewer', 'repair', 'repairs', 'restoration', 'remodeling',
  'construction', 'contractor', 'contractors', 'landscaping', 'landscape', 'landscapers', 'lawn',
  'cleaning', 'cleaners', 'cleaner', 'pressure', 'washing', 'paving', 'concrete', 'pool', 'pools',
  'painting', 'painters', 'painter', 'auto', 'automotive', 'salon', 'salons', 'barber', 'lawyer',
  'lawyers', 'attorney', 'attorneys', 'restaurant', 'restaurants', 'accounting', 'accountants',
  'accountant', 'tax', 'taxes', 'handyman', 'carpentry', 'flooring', 'tile', 'masonry', 'fencing',
]);

// Plain filler words that do not make a name distinctive.
const GENERIC = new Set([
  'the', 'and', 'of', 'best', 'top', 'good', 'great', 'quality', 'affordable', 'local', 'pro',
  'pros', 'professional', 'professionals', 'service', 'services', 'company', 'solutions', 'group',
  'team', 'expert', 'experts', 'city', 'county', 'area', 'metro', 'inc', 'llc',
]);

// Small words allowed to stay lowercase inside a business name.
const CONNECTORS = new Set(['of', 'the', 'and', 'an', 'a', 'for', 'in', 'on', 'to', 'by', 'at', 'is', 'or', 'de', 'la', 'el', 'y', 'n']);

// Words that mark a heading or a tip, never a business.
const HEADING_WORDS = new Set([
  'caveat', 'caveats', 'tip', 'tips', 'note', 'notes', 'summary', 'conclusion', 'disclaimer',
  'disclaimers', 'overview', 'recommendation', 'recommendations', 'consideration', 'considerations',
  'mentions', 'takeaway', 'takeaways', 'thoughts', 'faq', 'faqs', 'verdict',
  'introduction', 'warning', 'warnings', 'reminder', 'reminders', 'checklist', 'questions',
  'resources', 'sources', 'references',
]);

// "Pros" and "Cons" are headings only when they stand alone; "Plumbing Pros of Nashville" is a business.
const HEADING_PHRASES = new Set([
  'pro', 'pros', 'con', 'cons', 'pros and cons', 'pros cons', 'pros vs cons',
  'bottom line', 'the bottom line', 'final thoughts', 'key takeaways', 'quick tips', 'in summary', 'final verdict',
  'things to consider', 'how to choose', 'how to hire', 'heads up', 'pro tip', 'pro tips', 'good to know',
]);

// One-word section words are never names ("Overview", "Important", "Recap").
const SINGLE_STOP = new Set([
  'overview', 'summary', 'conclusion', 'tips', 'tip', 'notes', 'note', 'important', 'disclaimer', 'bottom',
  'verdict', 'recap', 'introduction', 'contents', 'faq', 'faqs', 'update', 'warning', 'caution', 'reminder',
  'free', 'estimate', 'estimates', 'quote', 'quotes', 'offer', 'offers',
]);

// Narrow list of verbs that start a numbered or bold advice line ("Ask For Quotes", "Check Reviews").
const ADVICE_NAME_VERBS = new Set([
  'ask', 'check', 'get', 'call', 'compare', 'read', 'look', 'confirm', 'make', 'choose', 'find', 'avoid', 'book', 'verify',
]);

const startsWithAdviceVerb = text =>
  ADVICE_NAME_VERBS.has(String(text).trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, ''));

// Other business endings ("Ask Andy Plumbing Services", "Find Your Glow Spa") that let an advice-verb line stay a name.
const BUSINESS_ENDINGS = new Set([
  'services', 'service', 'solutions', 'group', 'spa', 'garage', 'auto', 'movers', 'moving', 'builders', 'pest',
  'control', 'locksmith', 'pros', 'studio',
]);

// Small words that mark a line as advice when it ends in one of the BUSINESS_ENDINGS ("Ask About Warranty Services").
const ADVICE_SMALL_WORDS = new Set(['for', 'about', 'from', 'on', 'with', 'to', 'the', 'a', 'an', 'in', 'at']);

/**
 * A line that starts with an advice verb is a name when its last word is a trade or legal word, or a business
 * ending with at least one word between the verb and the ending and none of the small advice words.
 */
function adviceNameOk(text) {
  const list = words(text);
  const last = list[list.length - 1];
  if (!last) return false;
  // Small advice words ("Get Quotes From Three Plumbers") make it advice, before the trade-word check.
  if (list.some(w => ADVICE_SMALL_WORDS.has(w))) return false;
  if (TRADE.has(last) || LEGAL.has(last)) return true;
  return BUSINESS_ENDINGS.has(last) && list.length >= 3;
}

// Verbs that follow a business name in a sentence ("Get It Done Window Washing has a 5.0 rating").
const SENTENCE_VERBS = new Set([
  'has', 'have', 'had', 'is', 'are', 'was', 'were', 'offers', 'provides', 'does', 'serves', 'specializes',
  'handles', 'says', 'gets', 'runs', 'works', 'appears', 'leads', 'lists', 'comes', 'also', 'shows', 'boasts',
  'charges', 'earns', 'holds', 'claims', 'operates', 'focuses', 'covers', 'includes', 'ranks', 'features',
  'sells', 'makes', 'cooks', 'delivers', 'carries',
]);

// A sentence that starts with one of these is never a name ("It is also worth calling two shops").
const PRONOUN_STARTS = new Set(['it', 'this', 'that', 'these', 'those', 'they', 'we', 'you', 'he', 'she', 'there', 'here', 'i']);

// A one-word name before a verb ("Husk serves Southern food") must not be a section, detail or filler word.
const SENTENCE_NOT_NAMES = new Set([
  'parking', 'pricing', 'price', 'prices', 'cost', 'menu', 'reservations', 'delivery', 'availability', 'payment',
  'warranty', 'financing', 'location', 'ratings', 'rating', 'reviews', 'review', 'everything', 'nothing', 'most',
  'many', 'some', 'all', 'each', 'both', 'another', 'others', 'other', 'also', 'however', 'overall', 'finally',
  'first', 'second', 'third', 'next', 'today', 'tomorrow', 'yes', 'no', 'note', 'tip', 'tips', 'important',
]);

// Words that start a clause after a name and a comma ("Volunteer Roofing, a smaller crew", "Husk, which serves ...").
const CLAUSE_STARTS = new Set(['which', 'who', 'a', 'an', 'the']);

// Labels that point at a pick ("**Top pick:** Hiller Plumbing"): the name is the text after the colon.
const PICK_LABELS = new Set([
  'top pick', 'best overall', 'best value', 'budget pick', 'runner up', 'also great', 'honorable mention',
  'best budget', 'best choice', 'our pick', 'top choice', 'editors choice', 'great option',
]);

const isPickLabel = text => PICK_LABELS.has(normalizeForMatch(text));

/** The name in the text after a pick label ("Hiller Plumbing - big jobs" gives "Hiller Plumbing"), or ''. */
function nameAfterLabel(after) {
  const t = trimName(cutAtSeparator(stripMarkdown(String(after)).trim()));
  return validName(t, 1) ? t : '';
}

/** A name that starts with an acronym and has lowercase words ("ABC plumbing"); only read inside list items. */
function acronymName(text) {
  const tokens = String(text).split(/\s+/);
  if (tokens.length > 5 || text.length > 60) return false;
  return /^[A-Z]{2,4}$/.test(tokens[0]) && notAHeading(text) && !startsWithAdviceVerb(text);
}

// Lines that are only an offer, never a business name. Matched as a whole line (normalized), so a
// real name that merely contains these words ("Family Owned Roofing & Repair", "The Local") stays.
const OFFER_LINES = new Set([
  'free estimate', 'free estimates', 'free quote', 'free quotes', 'free consultation', 'free inspection',
  'same day service', 'same day service available', 'same day repair', 'same day repairs',
  '24 7 service', '24 7 emergency service', '24 7 emergency services', 'emergency service', 'emergency services',
  'licensed and insured', 'licensed insured and bonded', 'licensed bonded and insured', 'fully insured',
  'family owned', 'family owned and operated', 'locally owned', 'locally owned and operated',
  'satisfaction guaranteed', 'free estimates available',
]);

/** True when the whole line is a standard offer line. */
const offerOnly = text => OFFER_LINES.has(words(text).join(' '));

// Plural people and category words ("Plumbers", "Restaurants") name a group, not one business.
const GROUP_NOUNS = new Set([
  'plumber', 'plumbers', 'roofer', 'roofers', 'electrician', 'electricians', 'landscapers', 'cleaners',
  'cleaner', 'painters', 'painter', 'lawyer', 'lawyers', 'attorney', 'attorneys', 'restaurant', 'restaurants',
  'accountants', 'accountant', 'contractor', 'contractors', 'salons', 'pools', 'barber',
]);

/**
 * Does this heading read like ONE business? It has a legal word (LLC, Inc, Co), a possessive, or a
 * trade word that names work rather than people (Plumbing, Roofing, Heating). A group, a category or a
 * place ("Emergency Plumbers", "Budget Picks", "Fine Dining", "Germantown") does not.
 */
function looksLikeOneBusiness(text) {
  if (/['\u2019]s\b/.test(text)) return true;
  const list = words(text);
  return list.some(w => LEGAL.has(w) || (TRADE.has(w) && !GROUP_NOUNS.has(w)));
}

// Labels that start a "Label: value" detail line. Anything else before a colon or a dash is a name.
const DETAIL_LABELS = new Set([
  'known for', 'best for', 'must try', 'price', 'price range', 'pricing', 'cost', 'phone', 'address', 'hours',
  'why', 'rating', 'ratings', 'specialty', 'specialties', 'notes', 'note', 'tip', 'tips', 'services', 'service',
  'location', 'locations', 'contact', 'website', 'email', 'review', 'reviews', 'details', 'highlights', 'features',
  'pros', 'cons', 'area', 'neighborhood', 'neighbourhood', 'cuisine', 'vibe', 'style', 'focus', 'best', 'known',
]);

/** Plural group words in a heading ("Emergency Plumbers", "Budget Picks"): a group, not one business. */
const PLURAL_GROUP_WORDS = new Set([
  'plumbers', 'roofers', 'electricians', 'landscapers', 'cleaners', 'painters', 'lawyers', 'attorneys',
  'restaurants', 'accountants', 'contractors', 'salons', 'picks', 'options', 'spots', 'places', 'choices',
  'companies', 'businesses', 'shops', 'favorites', 'recommendations',
]);

// First words of advice lines ("Check recent reviews", "Ask for a written estimate").
const ADVICE_VERBS = new Set([
  'check', 'ask', 'get', 'read', 'call', 'confirm', 'compare', 'look', 'verify', 'make', 'choose', 'find', 'see',
  'try', 'use', 'avoid', 'expect', 'request', 'hire', 'contact', 'review', 'consider', 'remember', 'keep', 'be',
  'do', 'beware', 'watch', 'schedule', 'book', 'research', 'search', 'visit',
]);

// Words that mark a tips or advice section ("Tips before you hire:", "Things to consider"): the lines under
// it are advice, never businesses.
const ADVICE_WORDS = new Set([
  'tips', 'tip', 'advice', 'consider', 'considerations', 'hire', 'hiring', 'choose', 'choosing', 'checklist',
  'questions', 'before', 'caveats', 'notes', 'warnings', 'reminders', 'things', 'how',
]);

const isAdviceHeading = text => words(text).some(w => ADVICE_WORDS.has(w));

const hasGroupWord = text => words(text).some(w => PLURAL_GROUP_WORDS.has(w));

const isDetailLabel = text => DETAIL_LABELS.has(words(text).join(' '));

/** Splits "Name: description", "Name - description" or "[Name](link): description" at the first separator. */
function splitLead(content) {
  const text = stripMarkdown(content).trim();
  const m = /\s[-\u2013\u2014]\s|[\u2013\u2014]|:|\s\|\s|\(/.exec(text);
  if (!m) return { lead: trimName(text), rest: '', sep: '' };
  const sep = m[0] === ':' ? 'colon' : /[-\u2013\u2014]/.test(m[0]) ? 'dash' : 'other';
  return { lead: trimName(text.slice(0, m.index)), rest: text.slice(m.index + m[0].length).trim(), sep };
}

/** True when the text starts with bold marks ("**Name**" or "__Name__"). */
const startsWithBold = text => /^\s*(\*\*|__)/.test(String(text));

/** The Title Case name a plain sentence starts with ("Music City Roofing, which handles storm repairs."), or ''. */
function sentenceLead(content) {
  const tokens = stripMarkdown(content).trim().split(/\s+/);
  // A sentence that starts with a verb is advice ("Confirm a Tennessee license"), not a business. The one
  // exception: a name that starts with a narrow advice verb and passes the advice-name rule, followed by a
  // verb ("Get It Done Window Washing has a 5.0 rating").
  const firstWord = (tokens[0] ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const adviceFirst = ADVICE_VERBS.has(firstWord);
  if (adviceFirst && !ADVICE_NAME_VERBS.has(firstWord)) return '';
  // "This is a great pick" and "We recommend calling ahead" are sentences; "This Is It BBQ" and "We Taco Bout It" are names.
  if (PRONOUN_STARTS.has(firstWord) && startsLower(tokens[1])) return '';
  const out = [];
  let lastCap = -1;
  let capped = 0;
  for (const raw of tokens) {
    const bare = raw.replace(/[,.;:!?)]+$/, '');
    const first = Array.from(bare.replace(/^[^\p{L}\p{N}&]+/u, ''))[0] ?? '';
    const upper = /\p{Lu}/u.test(first);
    const cap = upper || /\p{N}/u.test(first) || bare === '&';
    const joiner = CONNECTORS.has(bare.toLowerCase());
    if (!cap && !joiner) break;
    out.push(bare);
    if (cap) {
      lastCap = out.length - 1;
      if (upper) capped += 1;
    }
    if (/[,;:.!?]$/.test(raw) || raw.includes('(')) break; // punctuation ends the name
  }
  if (lastCap < 0) return '';
  const next = (tokens[lastCap + 1] ?? '').toLowerCase().replace(/[^a-z]/g, '');
  if (capped < 2) {
    // A one-word name before a verb or a comma clause ("Husk serves Southern food", "Parlour, a salon").
    if (adviceFirst || capped !== 1 || lastCap !== 0) return '';
    const word = out[0];
    const clause = /,$/.test(tokens[0]) && CLAUSE_STARTS.has(next);
    if (!SENTENCE_VERBS.has(next) && !clause) return '';
    if (!validName(word, 1) || isDetailLabel(word) || SENTENCE_NOT_NAMES.has(word.toLowerCase())) return '';
    return word;
  }
  const name = out.slice(0, lastCap + 1).join(' ');
  if (!validName(name, 2)) return '';
  if (adviceFirst && (!adviceNameOk(name) || !SENTENCE_VERBS.has(next))) return '';
  return name;
}

/** A one-word or short name that is the business itself, read from the text before a separator. */
function ownLead(text, own) {
  if (!own) return '';
  const lead = trimName(cutAtSeparator(stripMarkdown(String(text))));
  return lead && lead.split(/\s+/).length <= 5 && own(lead) ? lead : '';
}

/** A one-word name ("Husk") read before a separator, in places where a name is expected; '' when it is not one. */
function oneWordName(text) {
  const { lead } = splitLead(String(text));
  if (!lead || lead.split(/\s+/).length !== 1) return '';
  if (!validName(lead, 1) || isDetailLabel(lead) || startsWithAdviceVerb(lead)) return '';
  return lead;
}

/**
 * The names a bullet gives. "Label: value" lines (Known For, Best For, Phone, ...) are details and give
 * none. "Name: description", "Name - description" and "[Name](link): description" give the name before the
 * separator, even a single word. A plain sentence that starts with a business name gives that name.
 */
function namesFromBullet(content, own) {
  const c = String(content).trim();
  const { lead, rest, sep } = splitLead(c);
  if (rest && isPickLabel(lead)) {
    const n = nameAfterLabel(rest);
    return n ? [n] : [];
  }
  if (rest && isDetailLabel(lead)) return [];
  const names = fromListContent(c, false);
  if (names.length > 0) return names;
  if ((sep === 'colon' || sep === 'dash') && rest && lead && !isDetailLabel(lead) && validName(lead, 1)) return [lead];
  const sentence = startsWithBold(c) ? '' : sentenceLead(c);
  if (sentence) return [sentence];
  const mine = ownLead(c, own);
  return mine ? [mine] : [];
}

/** Does another bullet in the same list (same indent) give a name? Used to accept a bare one-word bullet ("- Husk"). */
function siblingHasNames(lines, i, own) {
  const indent = lines[i].match(LIST_RE)[1];
  const scan = step => {
    for (let k = i + step, n = 0; k >= 0 && k < lines.length && n < 40; k += step, n += 1) {
      const line = lines[k];
      if (line.trim() === '') continue;
      const li = line.match(LIST_RE);
      if (!li || !/^[-*\u2022]/.test(li[2])) return false;
      if (li[1] !== indent) continue;
      if (namesFromBullet(li[3], own).length > 0) return true;
    }
    return false;
  };
  return scan(-1) || scan(1);
}

/** The names on the bullet lines right after line `i` (a heading), through blank lines. */
function bulletNamesAfter(lines, i, own) {
  const names = [];
  for (let k = i + 1; k < lines.length && k <= i + 40; k += 1) {
    const line = lines[k];
    if (line.trim() === '') continue;
    const li = line.match(LIST_RE);
    if (!li || !/^[-*\u2022]/.test(li[2])) break;
    names.push(...namesFromBullet(li[3], own).filter(n => !offerOnly(n)));
  }
  return names;
}

/** The names a numbered heading ("### 2. Joes Plumbing" or "**2. Joes Plumbing**") gives, or null when the line is not one. */
function numberedHeadingNames(line, own) {
  const h = line.match(HEADING_RE);
  if (h) {
    const numbered = h[1].trim().match(/^\d+[.)]\s+(.*)$/);
    if (!numbered) return null;
    const names = fromListContent(numbered[1]);
    if (names.length > 0) return names;
    const mine = ownLead(numbered[1], own);
    if (mine) return [mine];
    const one = oneWordName(numbered[1]);
    return one ? [one] : [];
  }
  if (/^\s*\|/.test(line) || LIST_RE.test(line)) return null;
  const sb = line.match(STANDALONE_BOLD_RE);
  if (!sb || !/^\s*\d+[.)]/.test(sb[1])) return null;
  const names = fromStandaloneBold(sb[1]);
  if (names.length > 0) return names;
  const mine = ownLead(sb[1].replace(/^\s*\d+[.)]\s*/, ''), own);
  return mine ? [mine] : [];
}

// Review sites and directories that show up in bold but are not the businesses.
const BLOCK_WORDS = new Set([
  'google', 'yelp', 'bbb', 'bureau', 'review', 'reviews', 'angi', 'angie', 'homeadvisor',
  'thumbtack', 'facebook', 'nextdoor', 'reddit', 'bing', 'yahoo',
]);

/** Shared hosts: many businesses live on one of these domains, so the domain alone never says which one. */
export const SKIP_DOMAINS = new Set([
  'facebook.com', 'instagram.com', 'yelp.com', 'linkedin.com', 'google.com', 'twitter.com', 'x.com',
  'youtube.com', 'tiktok.com', 'nextdoor.com', 'angi.com', 'homeadvisor.com', 'thumbtack.com',
  'bbb.org', 'wixsite.com', 'weebly.com', 'squarespace.com', 'wordpress.com', 'godaddysites.com',
]);

/**
 * SKIP_DOMAINS plus more site builders and link pages, for the health map only (review T1). Kept apart from
 * SKIP_DOMAINS so the AI answer reading, and so the score, does not change. Registered domains: "my.canva.site" is
 * "canva.site" and "sites.google.com" is "google.com".
 */
export const SHARED_DOMAINS = new Set([
  ...SKIP_DOMAINS,
  'business.site', 'square.site', 'linktr.ee', 'carrd.co', 'canva.site', 'my.canva.site', 'sites.google.com',
  'fb.com', 'fb.me', 'wix.com', 'editorx.io', 'webflow.io', 'squareup.com', 'godaddy.com', 'site123.me',
  // Review U1.
  'myshopify.com', 'blogspot.com', 'netlify.app', 'vercel.app', 'github.io', 'mystrikingly.com', 'wixstudio.io',
  'g.page', 'jimdosite.com', 'yolasite.com', 'webnode.com',
]);

/**
 * The page an address points at, as one string: the host without "www." and "m.", the whole path in lower case without
 * a trailing "/", and for Facebook's profile.php its `id` ("facebook.com/joeplumbing", "joe.wixsite.com/site").
 * '' when it is not an address.
 */
export function pageKey(address) {
  if (typeof address !== 'string' || address.trim() === '') return '';
  let s = address.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  try {
    const url = new URL(s);
    const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^(?:www\.|m\.)/, '');
    const path = url.pathname.toLowerCase().replace(/\/+$/, '');
    const id = /\/profile\.php$/.test(path) ? `?id=${url.searchParams.get('id') ?? ''}` : '';
    return `${host}${path}${id}`;
  } catch {
    return '';
  }
}

/**
 * True when two website addresses are the same site: the same registered domain, and that domain is not a shared host
 * (a Facebook page, a wixsite.com site, a business.site page...). A shared host is never proof of a match.
 */
export function sameSite(a, b) {
  const da = registeredDomain(a);
  if (!da || SHARED_DOMAINS.has(da)) return false;
  return registeredDomain(b) === da;
}

const TWO_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.za', 'com.br',
  'co.jp', 'co.in', 'com.mx',
]);

const MAX_COMPETITORS = 5;

// Words in a lead-in line that start a separate later list ("Other names to check:", "Also worth a call:").
const ALSO_LEAD = /\b(also|other|others|additional|further|honorable|mention|mentions|runner|runners|extra|bonus|else|beyond|besides|worth)\b/;

// ---- small helpers --------------------------------------------------------------

function words(s) {
  const n = normalizeForMatch(s);
  return n === '' ? [] : n.split(' ');
}

function stripLegal(list) {
  const w = list.slice();
  while (w.length) {
    const n = w.length;
    if (n >= 3 && w[n - 3] === 'l' && w[n - 2] === 'l' && w[n - 1] === 'c') { w.length = n - 3; continue; }
    if (n >= 2 && w[n - 2] === 'p' && w[n - 1] === 'c') { w.length = n - 2; continue; }
    if (n >= 2 && w[n - 2] === 'l' && w[n - 1] === 'p') { w.length = n - 2; continue; }
    if (LEGAL.has(w[n - 1])) { w.pop(); continue; }
    break;
  }
  return w;
}

/** Normalized words with a leading "the" and trailing legal words removed. */
function baseWords(name) {
  let w = words(name);
  if (w.length > 1 && w[0] === 'the') w = w.slice(1);
  const stripped = stripLegal(w);
  return stripped.length ? stripped : w;
}

function singular(w) {
  return w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w;
}

/** Context words that are never distinctive: the business's service, city and state. */
function contextSets(ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const service = new Set();
  for (const w of words(c.service)) { service.add(w); service.add(singular(w)); }
  const place = new Set([...words(c.city), ...words(c.state)]);
  return { service, place };
}

function isTradeWord(w, sets) {
  return TRADE.has(w) || sets.service.has(w);
}

function allGeneric(list, sets) {
  return list.length > 0 && list.every(w => GENERIC.has(w) || isTradeWord(w, sets) || sets.place.has(w));
}

function levenshtein(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

// ---- exported name helpers ------------------------------------------------------

/**
 * The name without "the" and legal words, normalized. Null when it is too short
 * (under 2 words and under 6 characters) or every word is a service, city,
 * state or generic word.
 */
export function shortName(name, ctx = {}) {
  const w = baseWords(name);
  if (!w.length) return null;
  if (allGeneric(w, contextSets(ctx))) return null;
  const s = w.join(' ');
  return w.length >= 2 || s.length >= 6 ? s : null;
}

/**
 * The distinctive words before the first trade word ("hiller" for "Hiller
 * Plumbing, Heating ..."). Empty when there are none, when all are generic, or
 * when they are too short to trust.
 */
export function coreName(name, ctx = {}) {
  const sets = contextSets(ctx);
  const core = [];
  for (const w of baseWords(name)) {
    if (isTradeWord(w, sets)) break;
    core.push(w);
  }
  if (!core.length || allGeneric(core, sets)) return '';
  const s = core.join(' ');
  return core.length >= 2 || s.length >= 6 ? s : '';
}

/** Direction and neighborhood words: with the city and state, the words that name a place, not a business. */
const PLACE_WORDS = new Set([
  'north', 'south', 'east', 'west', 'downtown', 'midtown', 'uptown', 'hills', 'heights', 'village', 'park', 'square',
  'center', 'valley', 'lake', 'river', 'county',
]);
/** As the LAST word of a short name these make it a neighborhood ("Green Hills", "Oak Park"), whatever comes first. */
const PLACE_ENDINGS = new Set(['hills', 'heights', 'village', 'park', 'square', 'center', 'valley', 'lake', 'river', 'county']);
/** One-word US states. */
const STATE_WORDS = new Set((
  'alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois '
  + 'indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri '
  + 'montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington '
  + 'wisconsin wyoming').split(' '));
/** Endings that make one word read as a town ("Germantown", "Nashville", "Pittsburgh"). */
const TOWN_ENDING = /(?:town|ville|burg|burgh|boro|borough|field|wood|land|port|ford|dale|view|side|haven|shire)$/u;
/** One more word of these after the owner's name is another business ("Smith Plumbing Supply", "Home Depot Pro"). */
const OTHER_BUSINESS_TAIL = new Set([
  'pro', 'pros', 'supply', 'supplies', 'rental', 'rentals', 'parts', 'outlet', 'warehouse', 'academy', 'school',
  'institute', 'foundation', 'express', 'plus',
]);

/**
 * True when one normalized word names a place: a direction or neighborhood word, a US state, a word of the check's
 * own city or state, or a word with a town ending ("Germantown", "Nashville").
 */
export function isPlaceWord(word, ctx = {}) {
  const w = normalizeForMatch(word);
  if (w === '' || w.includes(' ')) return false;
  return PLACE_WORDS.has(w) || STATE_WORDS.has(w) || contextSets(ctx).place.has(w) || (w.length >= 7 && TOWN_ENDING.test(w));
}

/**
 * The whole-word prefix rule for the OWNER's own name only (polish 2 fix A, tightened by its review): `name` (from an
 * answer) is the owner's name with its last words left off. After `baseWords` (lower case, no punctuation, no leading
 * "the", no trailing LLC, Inc, Co, Company, Corp, Ltd), all of this holds:
 *  - the name has at least 2 words and they are the first words of the owner's;
 *  - what the owner's name adds is ONE word, or starts with "of", "at" or "in" ("Hyde Brothers" for "Hyde Brothers
 *    Booksellers", "Ace Hardware" for "Ace Hardware of Franklin"); never a word that makes another business
 *    ("Smith Plumbing" is not "Smith Plumbing Supply", "The Home Depot" is not "Home Depot Pro");
 *  - the name is not a place or a parent brand: it has a word that is not generic, a trade or service word, a place
 *    word or a number, and it does not end in a neighborhood word ("Green Hills", "South Nashville", "12 South").
 * A name LONGER than the owner's is never matched here: that direction is the reader's own rule, unchanged.
 */
export function ownerPrefixMatch(name, owner, ctx = {}) {
  const short = baseWords(name);
  const long = baseWords(owner);
  if (short.length < 2 || short.length > long.length || !short.every((w, i) => long[i] === w)) return false;
  const rest = long.slice(short.length);
  if (rest.length === 0) return true;
  if (!(rest.length === 1 || ['of', 'at', 'in'].includes(rest[0]))) return false;
  if (rest.length === 1 && OTHER_BUSINESS_TAIL.has(rest[0])) return false;
  if (PLACE_ENDINGS.has(short[short.length - 1])) return false;
  const sets = contextSets(ctx);
  return short.some(w => !(GENERIC.has(w) || isTradeWord(w, sets) || isPlaceWord(w, ctx) || /^\d+$/u.test(w)));
}

/** The registered domain of a website ("example.co.uk"), or null. */
export function registeredDomain(website) {
  if (typeof website !== 'string') return null;
  let s = website.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let host;
  try {
    host = new URL(s).hostname.toLowerCase();
  } catch {
    return null;
  }
  host = host.replace(/\.$/, '').replace(/^www\./, '');
  if (/^\d+(\.\d+){3}$/.test(host)) return null;
  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return null;
  const last2 = labels.slice(-2).join('.');
  if (labels.length >= 3 && TWO_PART_SUFFIXES.has(last2)) return labels.slice(-3).join('.');
  return last2;
}

// ---- reading a list out of an answer --------------------------------------------

const LIST_RE = /^(\s*)(\d+[.)]|[-*•])\s+(.*)$/;
const HEADING_RE = /^\s*#{1,6}\s+(.*)$/;
const STANDALONE_BOLD_RE = /^\s*\*\*([^*]+)\*\*\s*:?\s*$/;

function stripMarkdown(s) {
  return String(s).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`/g, '').replace(/\*+/g, '');
}

function cutAtSeparator(s) {
  const at = s.search(/\s[-–—]\s|[–—]|\s\|\s|:|\(/);
  return (at === -1 ? s : s.slice(0, at)).trim();
}

function trimName(s) {
  return String(s).trim().replace(/[\s.,;:!?]+$/, '').trim();
}

/** No heading word, review-site word, or lone "Pros" / "Cons". */
function notAHeading(text) {
  const list = words(text);
  const joined = list.join(' ');
  if (HEADING_PHRASES.has(joined)) return false;
  // Section headings such as "Things To Consider", "How To Choose", "Bottom Line".
  if (/^(how to|things to|what to|questions to|tips for|tips on|ways to|steps to|why choose|when to) /.test(joined)) return false;
  return !list.some(w => HEADING_WORDS.has(w) || BLOCK_WORDS.has(w));
}

/** Does this text read like a business name? Title case, no heading or review-site words. */
function validName(text, minWords) {
  if (text.length < 2 || text.length > 60) return false;
  if (!/^[\p{L}\p{N}]/u.test(text)) return false;
  const tokens = text.split(/\s+/);
  const count = tokens.filter(t => /[\p{L}\p{N}]/u.test(t)).length;
  if (count < minWords) return false;
  if (tokens.length === 1 && SINGLE_STOP.has(text.toLowerCase().replace(/[^\p{L}]/gu, ''))) return false;
  for (const tok of tokens) {
    const bare = tok.replace(/^[^\p{L}\p{N}]+/u, '');
    if (!bare) continue;
    const first = Array.from(bare)[0];
    if (/\p{N}/u.test(first) || /\p{Lu}/u.test(first)) continue;
    if (CONNECTORS.has(bare.toLowerCase().replace(/[^\p{L}]/gu, ''))) continue;
    return false;
  }
  return notAHeading(text);
}

// Business words that count as a cue in bold text that is not title case ("the Hair Bar", "Fox and Jane salon").
const BOLD_BUSINESS_WORDS = new Set([
  ...BUSINESS_ENDINGS, 'salon', 'salons', 'bar', 'shop', 'barbershop',
  // restaurants and food shops
  'kitchen', 'grill', 'pizza', 'cafe', 'caf\u00e9', 'diner', 'bbq', 'bistro', 'tacos', 'bakery', 'deli', 'eatery', 'tavern',
]);

// True when a word starts with a lowercase letter ("is", "top"); a missing word counts as lowercase.
const startsLower = token => token === undefined || /^[^\p{L}\p{N}]*\p{Ll}/u.test(token);

// Bold text starting with one of these reads as a sentence or a heading, never a name ("Our top picks for you").
// Only when the second word is lowercase: "Our Town Diner" and "Your Pie pizza" can be names.
const BOLD_NOT_FIRST = new Set(['a', 'an', 'our', 'your', 'my', 'we', 'you', 'it', 'this', 'that', 'these', 'those', 'there', 'here']);

/**
 * Bold text that is not plain title case is a whole name in two cases (2 to 6 words, never a heading, a
 * detail label, a group word, advice or sentence-like text): it starts and ends with a capital ("Mike's
 * mobile Plumbing", "Sparkle drain Pros"), or it has a cue: brand styling ("iFix Hair"), a legal word, or a
 * trade or business word with a possessive or two capitalized words ("Mike's plumbing", "the Hair Bar").
 * "Water heater specialists" and "If you need it done today" have neither, so they stay group labels.
 * With `cueOnly`, the start-and-end-with-a-capital arm is not used (standalone bold lines).
 */
function looseBoldName(text, { cueOnly = false } = {}) {
  if (text.length < 4 || text.length > 60 || !/^[\p{L}\p{N}]/u.test(text)) return false;
  const tokens = text.split(/\s+/);
  if (tokens.length < 2 || tokens.length > 6) return false;
  const lower = tokens.map(t => t.toLowerCase().replace(/[^\p{L}]/gu, ''));
  // Text that starts like a sentence, and advice, heading, group and label text, is never a name.
  if (BOLD_NOT_FIRST.has(lower[0]) && startsLower(tokens[1])) return false;
  if (!notAHeading(text) || isDetailLabel(text) || isAdviceHeading(text) || hasGroupWord(text)) return false;
  if (startsWithAdviceVerb(text) && !adviceNameOk(text)) return false;

  const startsUpper = t => /^[^\p{L}\p{N}]*[\p{Lu}\p{N}]/u.test(t);
  // Starts and ends with a capital ("Mike's mobile Plumbing"): the whole bold text is the name.
  if (!cueOnly && startsUpper(tokens[0]) && startsUpper(tokens[tokens.length - 1])) return true;

  // Otherwise the name needs a cue: brand styling ("iFix Hair"), a legal word, or a trade or business word
  // together with a possessive or two capitalized words ("Mike's plumbing", "the Hair Bar", "Fox and Jane salon").
  if (/^[a-z][A-Z]/.test(tokens[0])) return true;
  const proper = tokens.filter(startsUpper).length;
  if (lower.some(w => LEGAL.has(w))) return proper >= 1;
  const cue = lower.some(w => TRADE.has(w) || BOLD_BUSINESS_WORDS.has(w));
  const possessive = tokens.some(t => /['\u2019]s$/i.test(t));
  return cue && (possessive || proper >= 2);
}

/** Bold spans inside a line of running text. */
function boldSpans(line) {
  const out = [];
  for (const m of line.matchAll(/\*\*([^*]+?)\*\*/g)) {
    const after = line.slice(m.index + m[0].length);
    let t = trimName(stripMarkdown(m[1]));
    // "**1. Husk** - cooking": the number is not part of the name, and a one-word name is fine.
    const numbered = /^\d+[.)]\s+/.test(t);
    if (numbered) t = t.replace(/^\d+[.)]\s+/, '');
    // "**Name:** text" is a name unless it is a detail label; even a one-word name counts here.
    // "**Top pick:** Hiller Plumbing" points at a name: the name is the text after the colon.
    if (/:\s*$/.test(m[1]) && /^\s*\S/.test(after)) {
      if (isPickLabel(t)) {
        const picked = nameAfterLabel(after);
        if (picked) out.push(picked);
      } else if (!isDetailLabel(t) && validName(t, 1)) {
        out.push(t);
      }
      continue;
    }
    if (validName(t, numbered ? 1 : 2)) out.push(t);
  }
  return out;
}

/**
 * A plain line of a top-level numbered list that does not read as title case,
 * such as "Before booking". The AI chose to list it, so it is read as a name; a
 * second look (Gemini) may still drop it. Never used for bullets or nested lines.
 */
function looseName(text) {
  if (text.length < 4 || text.length > 40) return false;
  if (!/^[\p{L}\p{N}]/u.test(text)) return false;
  const tokens = text.split(/\s+/);
  if (tokens.length < 2 || tokens.length > 4) return false;
  if (!/[\p{Lu}\p{N}]/u.test(Array.from(tokens[0])[0])) return false;
  return notAHeading(text);
}

/** Names from the text after a list marker. `loose` is true for an unindented numbered line. */
function fromListContent(content, loose = false) {
  const c = content.trim();
  // "**Name:** description": the bold text before the colon is the name, unless it is a detail label
  // ("**Best for:** emergencies", "**Price:** $$").
  const labeled = /^\*\*([^*]*?):\*\*\s*\S/.exec(c);
  if (labeled) {
    const t = trimName(stripMarkdown(labeled[1]));
    if (isPickLabel(t)) {
      const picked = nameAfterLabel(c.slice(labeled[0].length - 1));
      return picked ? [picked] : [];
    }
    return !isDetailLabel(t) && validName(t, 1) ? [t] : [];
  }
  const b = c.match(/^\*\*([^*]+)\*\*/);
  if (b) {
    const bold = trimName(stripMarkdown(b[1]));
    const whole = trimName(cutAtSeparator(stripMarkdown(c)));
    if (whole.length > bold.length && whole.startsWith(bold) && validName(whole, 1)) return [whole];
    if (validName(bold, 1) || acronymName(bold)) return [bold];
    // Text in bold at the start of a list item is the whole name, even with a lowercase word inside it
    // ("**Mike's mobile Plumbing**"); it is never cut at a lowercase word.
    if (looseBoldName(bold)) return [bold];
    return boldSpans(c);
  }
  const plain = trimName(cutAtSeparator(stripMarkdown(c)));
  if (validName(plain, 2) || acronymName(plain)) return [plain];
  if (loose && looseName(plain)) return [plain];
  return boldSpans(c);
}

function fromStandaloneBold(inner) {
  const t = trimName(stripMarkdown(inner).replace(/^\s*\d+[.)]\s*/, ''));
  // A standalone bold line is a name when it reads like one, or when it has a business cue ("**Mike's plumbing**").
  return validName(t, 1) || looseBoldName(t, { cueOnly: true }) ? [t] : [];
}

function isTableSeparator(line) {
  return typeof line === 'string' && /^[\s|:-]+$/.test(line) && line.includes('-');
}

function fromTableRow(line, next, oneWordOk = false) {
  if (isTableSeparator(line) || isTableSeparator(next)) return [];
  const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  const cell = cells.find(c => /\p{L}/u.test(c));
  if (!cell) return [];
  const t = trimName(cutAtSeparator(stripMarkdown(cell)));
  return validName(t, oneWordOk ? 1 : 2) ? [t] : [];
}

// Table columns that hold business names ("| Restaurant | Why go |"): a one-word cell there is a name.
const NAME_COLUMNS = new Set([
  'company', 'companies', 'business', 'businesses', 'name', 'restaurant', 'restaurants', 'salon', 'salons',
  'shop', 'shops', 'plumber', 'plumbers', 'roofer', 'roofers', 'contractor', 'contractors', 'provider',
  'providers', 'firm', 'spot', 'place', 'listing',
]);

/** True when the table that row `i` belongs to has a name column (read from its header row). */
function tableNamesMayBeOneWord(lines, i) {
  let k = i;
  while (k > 0 && /^\s*\|/.test(lines[k - 1])) k -= 1;
  // `k` is the header row when the next row is the separator.
  if (!isTableSeparator(lines[k + 1])) return false;
  const cells = lines[k].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  const first = cells.find(c => /\p{L}/u.test(c));
  return Boolean(first) && NAME_COLUMNS.has(words(stripMarkdown(first)).join(' '));
}

/**
 * Every name listed in an answer, in answer order. `prep` (the business being looked for) makes sure the
 * business itself is never dropped by a filter.
 */
function extractEntries(answer, prep, groupsOut) {
  const lines = String(answer ?? '').split(/\r?\n/);
  const entries = [];
  const seen = new Set();
  const own = text => Boolean(prep) && entryMatches(text, prep);
  // A lead-in line such as "Other names to check:" or "Honorable mentions:" after some names starts a
  // separate, later list. `groupsOut` (when given) gets the list number of every entry, in entry order.
  let groupNo = 0;
  const noteBoundary = label => {
    if (entries.length > 0 && ALSO_LEAD.test(words(label).join(' '))) groupNo += 1;
  };
  const push = list => {
    for (const text of list) {
      // A line that is only a standard offer ("Free Estimates", "24/7 Emergency Service") is not a business name.
      if (offerOnly(text) && !own(text)) continue;
      // A line that starts with an advice verb ("Ask For Quotes") is advice unless it is the business itself.
      if (startsWithAdviceVerb(text) && !own(text) && !adviceNameOk(text)) continue;
      const key = normalizeForMatch(text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      entries.push(text);
      if (groupsOut) groupsOut.push(groupNo);
    }
  };

  // Numbered headings ("### 2. Joes Plumbing", "**2. Joes Plumbing**") are read once for the whole answer.
  const heads = [];
  lines.forEach((line, i) => {
    const names = numberedHeadingNames(line, own);
    if (names) heads.push({ i, names, bullets: bulletNamesAfter(lines, i, own) });
  });
  // If the business is one of the headings, the headings are businesses and their bullets are details.
  // If it is one of the bullets, the headings are groups (categories, places, price bands) and the
  // bullets are the businesses. If it is not in the answer, each heading is judged by what it says.
  let mode = 'auto';
  if (prep) {
    if (heads.some(hd => hd.names.some(own))) mode = 'heading';
    else if (heads.some(hd => hd.bullets.some(own))) mode = 'bullet';
  }
  const headAt = new Map(heads.map(hd => [hd.i, hd]));

  let underBusiness = false; // bullets right after a business heading are its details
  let nestedDetails = false; // indented bullets right after a numbered name are its details
  let adviceSection = false; // bullets under a tips or advice heading are advice, never names

  const heading = hd => {
    underBusiness = false;
    nestedDetails = false;
    adviceSection = false;
    if (hd.names.length === 0) return;
    let group;
    if (mode === 'heading') group = false;
    else if (mode === 'bullet') group = true;
    else group = hd.bullets.length > 0 && (hd.names.some(hasGroupWord) || hd.names.every(n => !looksLikeOneBusiness(n)));
    if (group) return; // a group heading is not a name; its bullets are
    push(hd.names);
    underBusiness = true;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|/.test(line)) {
      underBusiness = false;
      nestedDetails = false;
      adviceSection = false;
      push(fromTableRow(line, lines[i + 1], tableNamesMayBeOneWord(lines, i)));
      continue;
    }
    const hd = headAt.get(i);
    if (hd) {
      heading(hd);
      continue;
    }
    const h = line.match(HEADING_RE);
    if (h) {
      // An unnumbered heading ("## Best Overall", "### Tips") is never a name; a bold one ("### **Bob Plumbing:**") can be.
      underBusiness = false;
      nestedDetails = false;
      noteBoundary(h[1]);
      adviceSection = isAdviceHeading(h[1]);
      const bold = h[1].trim().match(STANDALONE_BOLD_RE);
      if (bold) push(fromStandaloneBold(bold[1]));
      continue;
    }
    const li = line.match(LIST_RE);
    if (li) {
      const bullet = /^[-*\u2022]/.test(li[2]);
      const indented = li[1] !== '';
      if (bullet) {
        const names = namesFromBullet(li[3], own);
        // A bare one-word bullet ("- Husk") is a name when the other bullets in its list give names.
        if (names.length === 0 && !underBusiness && !adviceSection && !(nestedDetails && indented)) {
          const one = oneWordName(li[3]);
          if (one && siblingHasNames(lines, i, own)) names.push(one);
        }
        if (underBusiness || adviceSection || (nestedDetails && indented)) {
          push(names.filter(own)); // a detail of the name above; only the business itself can still count
          continue;
        }
        if (!indented) nestedDetails = false;
        push(names);
        continue;
      }
      underBusiness = false;
      // A numbered line written as a sentence ("Hiller Plumbing is the biggest shop in town.") gives the Title Case
      // name before the verb, never the whole sentence.
      // The sentence rule never applies inside bold text: a bold name is the whole name.
      const sentence = startsWithBold(li[3]) ? '' : sentenceLead(li[3]);
      let names = fromListContent(li[3], !indented && !sentence);
      if (names.length === 0 && sentence) names = [sentence];
      if (names.length === 0) {
        const mine = ownLead(li[3], own);
        if (mine) names = [mine];
      }
      if (names.length === 0 && !adviceSection) {
        const one = oneWordName(li[3]);
        if (one) names = [one];
      }
      // Items under a "Tips" line or heading are advice, never names (only the business itself can still count).
      if (adviceSection) {
        nestedDetails = false;
        push(names.filter(own));
        continue;
      }
      // Indented bullets are details only under a numbered NAME. A numbered group label ("1. Best overall:",
      // "2. Best value", "3. **Emergency Plumbers**") is not a name, so the bullets under it are the names.
      const strictNames = fromListContent(li[3], false);
      const groupLabel = /:\s*$/.test(li[3].trim()) || (strictNames.length === 0 && !sentence) || strictNames.some(hasGroupWord);
      if (!indented) nestedDetails = names.length > 0 && !groupLabel;
      push(names);
      continue;
    }
    const sb = line.match(STANDALONE_BOLD_RE);
    if (sb) {
      underBusiness = false;
      nestedDetails = false;
      noteBoundary(sb[1]);
      adviceSection = isAdviceHeading(sb[1]);
      push(fromStandaloneBold(sb[1]));
      continue;
    }
    // A plain label line ("Tips:", "How to choose:") starts or ends an advice section.
    const label = line.match(/^\s*([^:*#|]{1,60}):\s*$/);
    if (label) {
      noteBoundary(label[1]);
      adviceSection = isAdviceHeading(label[1]);
      continue;
    }
    if (line.includes('**')) push(boldSpans(line));
  }
  return entries;
}

// ---- matching the business ------------------------------------------------------

function prepBusiness(business) {
  const b = business && typeof business === 'object' ? business : {};
  const name = typeof b.name === 'string' ? b.name : '';
  const ctx = { city: b.city, state: b.state, service: b.service };
  const sets = contextSets(ctx);
  const base = baseWords(name);
  const fullNorm = normalizeForMatch(name);
  const generic = base.length === 0 || allGeneric(base, sets);

  const candidates = [];
  if (fullNorm && !generic) candidates.push(fullNorm);
  const sn = shortName(name, ctx);
  if (sn) candidates.push(sn);
  const dom = registeredDomain(b.website);
  if (dom && !SKIP_DOMAINS.has(dom)) candidates.push(normalizeForMatch(dom));

  const own = new Set([...words(name), ...sets.service]);
  return { ctx, name, generic, hasName: base.length > 0, baseKey: base.join(' '), candidates, own, core: coreName(name, ctx) };
}

function textMatches(answer, prep) {
  const padded = ` ${normalizeForMatch(answer)} `;
  return prep.candidates.some(c => c && padded.includes(` ${c} `));
}

function entryMatches(entry, prep) {
  const key = normalizeForMatch(entry);
  if (!key) return false;
  if (textMatches(entry, prep)) return true;
  if (prep.generic && prep.hasName && baseWords(entry).join(' ') === prep.baseKey) return true;
  if (prep.core) {
    const coreWords = prep.core.split(' ');
    let ew = words(entry);
    if (ew.length > 1 && ew[0] === 'the') ew = ew.slice(1);
    if (
      ew.length >= coreWords.length
      && coreWords.every((w, i) => ew[i] === w)
      && ew.slice(coreWords.length).every(w => prep.own.has(w) || LEGAL.has(w))
    ) return true;
  }
  // Polish 2 fix A: the owner's name with its last words left off, or with more words after it ("Hyde Brothers").
  if (!prep.generic && ownerPrefixMatch(entry, prep.name, prep.ctx)) return true;
  return false;
}

/**
 * Read an AI answer for one business.
 * @returns {{ named: boolean, position: number|null, total: number, competitors: string[] }}
 *   position is the business's 1-based place in the list read from the answer,
 *   or null. total counts every name in that list.
 */
export function analyzeAnswer(answer, business) {
  const prep = prepBusiness(business);
  const entries = extractEntries(answer, prep);
  let position = null;
  const competitors = [];
  entries.forEach((entry, i) => {
    if (entryMatches(entry, prep)) {
      if (position === null) position = i + 1;
    } else {
      competitors.push(entry);
    }
  });
  const named = position !== null || textMatches(answer, prep);
  return { named, position, total: entries.length, competitors: competitors.slice(0, MAX_COMPETITORS) };
}

/** True when the answer names the business (by name, short name or website). */
export function isNamed(answer, business) {
  return analyzeAnswer(answer, business).named;
}

/** The other businesses an answer lists, in answer order, at most 5. */
export function extractCompetitors(answer, business) {
  return analyzeAnswer(answer, business).competitors;
}

/**
 * Every name listed in an answer, in answer order, each marked with whether the
 * Name_Matcher matches it to the business. Used to ask Gemini about the names we
 * did not match, and to work out the business's place in the list afterwards.
 * @returns {{ name: string, own: boolean }[]}
 */
export function listedNames(answer, business) {
  const prep = prepBusiness(business);
  return extractEntries(answer, prep).map(name => ({ name, own: entryMatches(name, prep) }));
}

/**
 * The main ranked list of an answer and the names from separate later lists, for display. The main list
 * is the one that holds the business (or, when it is not named, the first list); names after a lead-in line
 * such as "Other names to check:" belong to a later list. Nothing here changes `analyzeAnswer`.
 * @returns {{ main: { name: string, own: boolean }[], also: string[] }} `also` has at most 5 names
 */
export function splitLists(answer, business) {
  const prep = prepBusiness(business);
  const groups = [];
  const entries = extractEntries(answer, prep, groups);
  const mine = entries.findIndex(e => entryMatches(e, prep));
  const mainGroup = mine === -1 ? (groups[0] ?? 0) : groups[mine];
  const main = [];
  const also = [];
  entries.forEach((name, i) => {
    const own = entryMatches(name, prep);
    if (groups[i] === mainGroup) main.push({ name, own });
    else if (!own) also.push(name);
  });
  return { main, also: also.slice(0, MAX_COMPETITORS) };
}

function firstIdentifyingWord(name, ctx) {
  const sets = contextSets(ctx);
  for (const w of baseWords(name)) {
    if (GENERIC.has(w) || isTradeWord(w, sets) || sets.place.has(w)) continue;
    return w.length >= 3 ? w : '';
  }
  return '';
}

/**
 * True when a name starts with the same identifying word as the business,
 * give or take a typo. Used to spot a business named under a close spelling.
 */
export function looksLikeSameName(text, business) {
  const b = business && typeof business === 'object' ? business : {};
  const ctx = { city: b.city, state: b.state, service: b.service };
  const a = firstIdentifyingWord(b.name, ctx);
  const t = firstIdentifyingWord(text, ctx);
  if (!a || !t) return false;
  if (Array.from(a)[0] !== Array.from(t)[0]) return false;
  const limit = Math.min(a.length, t.length) >= 8 ? 2 : 1;
  return levenshtein(a, t) <= limit;
}
