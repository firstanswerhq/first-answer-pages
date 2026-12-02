/**
 * grader.js — runs an AI Visibility Grade from start to finish.
 *
 * createGrader(deps) returns { start, run, get, peek, isStale, recheck, unlock,
 * claim, startExtraQuestions, remove }. A Grade is stored in the `grades`
 * collection and a Lead in `leads`. The website is read only through the safe
 * fetcher. AI answers are untrusted text: they are stored and read here, never
 * followed, and every page escapes them.
 *
 * Logging: only the Grade_Id, step or error codes, counts and timings. Never
 * typed input, answers, names or lead details.
 */

import { randomBytes } from 'node:crypto';
import { normalizeForMatch } from './seance.js';
import { readPageFacts, STREET_PATTERN } from './page-facts.js';
import { unsafeKinds } from './fix-kit.js';
import { runWebsiteChecks, CHECKS } from './grade-checks.js';
import { scoreGrade } from './grade-score.js';
import {
  analyzeAnswer, listedNames, looksLikeSameName, registeredDomain, sameSite, SHARED_DOMAINS, pageKey,
} from './name-match.js';
import { DROP_BELOW, NAMED_ABOVE } from './name-check.js';
import {
  normalizePhone, normalizeState, tidyCity, mapCategory, validateFields, US_STATE_CODES, STATE_ERROR,
  reviewsLinkHost, reviewsLinkOnPage, normalizeWebsite,
} from './listing-fields.js';
import { usAddressStyle } from './address-style.js';
import { parseHoursRange, parseTwentyFourHourRange } from './schema.js';
import { reviewLinkHref } from './review-link.js';
import {
  buildSignals, withoutGoogleValues,
  OLD_REPORT_REASON, STALE_GOOGLE_REASON, STALE_BING_REASON, LOOKUP_RESERVE_REASON, LOOKUP_LIMIT_REASON,
} from './health-signals.js';
import { compareNames } from './health-compare.js';
import { sitemapAddress } from './sitemap-read.js';
import { PLACES_ERROR_REASON } from './places.js';
import { cleanPreparedBy } from './agency-report.js';
import { BING_ERROR_REASON } from './azure-maps.js';
import { listedCount } from './answer-rows.js';
import { shortNameVeto, isShorterName, nameWords } from './answer-names.js';

// ---- constants -------------------------------------------------------------------

export const AI_LIMIT_REACHED = 'AI check limit reached for today';
export const AI_NOT_CONNECTED = "AI check isn't connected";
export const AI_FAILED = "AI didn't answer this time. You can run the check again later.";

const STALE_AFTER_MS = 4 * 60 * 1000;
const REUSE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const AI_TIMEOUT_MS = 45 * 1000;
const NOTIFY_TIMEOUT_MS = 5 * 1000;
// Judge fixes part 1 item 1: 45 seconds (ChatGPT and Grok need longer than 15 when they search the web). A second
// opinion runs in the background after the report is shown, so it never holds up the report. SECOND_OPINION_TIMEOUT_MS
// (config.js) sets it.
const SECOND_OPINION_TIMEOUT_MS = 45 * 1000;
export { SECOND_OPINION_TIMEOUT_MS };
const RETRY_DEFAULT_SECONDS = 5; // pause before the one retry after a 429 or 529 with no retry-after
const RETRY_MAX_SECONDS = 20;
const DEFAULT_MAX_RUNNING = 20;
const SECOND_RETRY_MAX_SECONDS = 5; // a second opinion's pause before its one retry is never longer than this
const MAX_ANSWER_CODE_POINTS = 4000;
const MAX_NAMES_TO_CHECK = 30;
const MAX_COMPETITORS = 5;
const MAX_SOURCES = 8;
const SECOND_OPINION_RESERVE = 12; // second opinions never use the day's last calls
const SECOND_OPINION_FAILS = 3;
const SECOND_OPINION_PAUSE_MS = 15 * 60 * 1000;
const MAX_TEXT_FOR_PATTERNS = 200000;
// Google and Bing lookup results are kept in memory only (never saved with the Grade), for at most this long, so a
// recheck can compare the website with them again. After that, or after a restart, a recheck says to run a new check.
export const LOOKUP_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const LOOKUP_KEEP_MAX = 2000; // the most Grades whose lookups are kept in memory at once

// The two "website could not be read" findings. The report reads the stored step findings to tell them apart (V134).
export const HOME_UNREADABLE = "We couldn't read your home page.";
export const WEBSITE_UNREACHED = "We couldn't reach your website.";
const TOO_SLOW = 'Your website took too long to answer.';
const WEBSITE_BUDGET_MS = 30 * 1000; // Requirement 2.8: the website steps share 30 seconds

const PROVIDER_LABELS = Object.freeze({
  anthropic: 'Claude',
  openai: 'ChatGPT',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  grok: 'Grok',
  perplexity: 'Perplexity',
  mock: 'The demo assistant',
});

/** Plain name of an assistant for sentences, from its provider id. */
export function providerLabel(provider) {
  return Object.hasOwn(PROVIDER_LABELS, provider) ? PROVIDER_LABELS[provider] : 'The assistant';
}

const log = line => process.stderr.write(`[grader] ${line}\n`);

// ---- reading what the visitor typed ----------------------------------------------

const BIDI = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const cleanText = v => String(v ?? '').replace(BIDI, '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
const codePoints = s => Array.from(s).length;

const MESSAGES = Object.freeze({
  name: 'Type your business name (up to 120 characters).',
  city: 'Type your city (up to 80 characters).',
  service: 'Say what you do, like roofers or plumbers (up to 60 characters).',
  about: 'Shorten this to 200 characters or fewer.',
  website: 'Type your website like example.com.',
});

function readWebsiteInput(text) {
  const t = cleanText(text);
  if (t === '') return { value: null };
  if (/\s/.test(t)) return { error: MESSAGES.website };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return { error: MESSAGES.website };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: MESSAGES.website };
  if (url.username || url.password || !url.hostname.includes('.')) return { error: MESSAGES.website };
  // On a shared host (a Facebook page) the page typed on the form says which business it is, so it is kept beside the
  // home page the check reads (high-tech-look 11.1, batch 3 X5). An own domain keeps only its home page, as before.
  // The check still reads the same home page as before.
  const path = url.pathname.replace(/\/+$/, '');
  const id = /\/profile\.php$/i.test(path) && url.searchParams.get('id') ? `?id=${encodeURIComponent(url.searchParams.get('id'))}` : '';
  const shared = SHARED_DOMAINS.has(registeredDomain(`${url.protocol}//${url.host}/`));
  // Judge fixes part 1 item 3: on an own domain the page the owner typed (a franchise location such as
  // mrrooter.com/nashville/) is kept too, and the page-level checks read it. Scheme, host and path only: the query and
  // the #part are dropped, and a path longer than 300 characters is ignored (the home page is read).
  const ownPage = !shared && url.pathname !== '/' && pathChars(url.pathname) <= TYPED_PATH_MAX
    ? `${url.protocol}//${url.host}${url.pathname}` : null;
  const page = shared ? (path !== '' ? `${url.protocol}//${url.host}${path}${id}` : null) : ownPage;
  return { value: `${url.protocol}//${url.host}/`, ...(page ? { page } : {}) };
}

/** Judge fixes part 1 item 3: a typed path longer than this is ignored and the home page is read. */
export const TYPED_PATH_MAX = 300;

/**
 * Judge fixes part 1b item 8: the length of a path in decoded characters (60 accented letters are 60, not the 360 of
 * their percent-encoded form). A path that can't be decoded counts as written.
 */
function pathChars(pathname) {
  try {
    return Array.from(decodeURIComponent(pathname)).length;
  } catch {
    return Array.from(String(pathname)).length;
  }
}

/**
 * Judge fixes part 1 item 3: the page the owner typed on their own domain, as stored in `input.websitePage`, or ''.
 * Never a page on a shared host (a Facebook page: the check reads that host's home page, as before), never a page on
 * another host than `input.website`, and never the home page itself.
 */
export function typedPage(input) {
  const page = typeof input?.websitePage === 'string' ? input.websitePage : '';
  const root = typeof input?.website === 'string' ? input.website : '';
  if (!page || !root) return '';
  try {
    const p = new URL(page);
    const r = new URL(root);
    if (p.host !== r.host || p.protocol !== r.protocol) return '';
    if (SHARED_DOMAINS.has(registeredDomain(root))) return '';
    if (p.pathname === '/' || pathChars(p.pathname) > TYPED_PATH_MAX) return '';
    return `${p.protocol}//${p.host}${p.pathname}`;
  } catch {
    return '';
  }
}

/** Judge fixes part 1 item 3: the website as the owner typed it (their page), for every place that prints it. */
export const typedWebsite = input => typedPage(input) || (typeof input?.website === 'string' ? input.website : '');

/**
 * Judge fixes part 1b item 4: the website a report, a business label, a claim and the CSV show: the address that was
 * read (the typed page when it loaded, else the root). Only the root or the typed page is ever shown; a Grade stored
 * before this rule shows the typed website, as before. '' when no website was given.
 */
export function websiteShown(grade) {
  const input = grade?.input ?? {};
  const root = typeof input.website === 'string' ? input.website : '';
  if (!root) return '';
  const read = grade?.found?.website;
  if (typeof read === 'string' && read !== '' && (read === root || read === typedPage(input))) return read;
  return typedWebsite(input);
}

/**
 * Judge fixes part 1b item 4: the CSV's website: the address that was read. A page on a shared host (a Facebook page)
 * is kept, since that page is the business; a posted page value that was ignored (an `http:` page beside an `https:`
 * website, a page on another host) never is.
 */
export function csvWebsite(grade) {
  const input = grade?.input ?? {};
  const root = typeof input.website === 'string' ? input.website : '';
  const page = typeof input.websitePage === 'string' ? input.websitePage : '';
  if (root && page && SHARED_DOMAINS.has(registeredDomain(root))) {
    try {
      const p = new URL(page);
      const r = new URL(root);
      if (p.protocol === r.protocol && p.host === r.host) return page;
    } catch {
      // an unreadable page value is never printed
    }
  }
  return websiteShown(grade);
}

/**
 * Clean and check the grade form. Direction-flipping marks and control
 * characters are removed from every field.
 * @param {object} raw the posted fields
 * @returns {{ ok: boolean, input?: object, values: object, errors: Record<string, string> }}
 */
export function normalizeGradeInput(raw) {
  const src = raw !== null && typeof raw === 'object' ? raw : {};
  const name = cleanText(src.name);
  const city = tidyCity(cleanText(src.city));
  const stateText = cleanText(src.state);
  const state = normalizeState(stateText);
  const service = cleanText(src.service);
  const websiteText = cleanText(src.website);
  // The owner's own words about what they do (optional, up to 200 characters). Kept only when not empty.
  const about = cleanText(src.about);
  const values = { name, city, state: stateText, service, website: websiteText };
  if (about !== '') values.about = about;
  // "We go to our customers (no storefront)": kept only when ticked, so a Grade made without it looks as before.
  // A browser sends "1" (or "on"); a stored input that is read again holds `true`. Anything else is not ticked.
  const noStorefront = src.noStorefront === '1' || src.noStorefront === 'on' || src.noStorefront === true;
  if (noStorefront) values.noStorefront = true;
  const errors = {};
  if (name === '' || codePoints(name) > 120) errors.name = MESSAGES.name;
  if (city === '' || codePoints(city) > 80) errors.city = MESSAGES.city;
  if (!US_STATE_CODES.has(state)) errors.state = STATE_ERROR;
  if (service === '' || codePoints(service) > 60) errors.service = MESSAGES.service;
  if (codePoints(about) > 200) errors.about = MESSAGES.about;
  const site = readWebsiteInput(websiteText);
  if (site.error) errors.website = site.error;
  if (Object.keys(errors).length > 0) return { ok: false, values, errors };
  const input = { name, city, state, service, website: site.value };
  if (about !== '') input.about = about;
  // An input that was already cleaned once (the route cleans the form, then start() cleans it again) only has the home
  // page in `website`, so its kept page is read again here, and kept only when it is on the same host.
  const kept = site.page ?? (typeof src.websitePage === 'string' ? readWebsiteInput(src.websitePage).page : undefined);
  if (kept && site.value && new URL(kept).host === new URL(site.value).host) input.websitePage = kept;
  if (noStorefront) input.noStorefront = true;
  return { ok: true, values, errors, input };
}

/**
 * Fair use (high-tech-look 11.1): is an earlier check about the same business as a new one? With a website, the
 * registered domain matches; on a shared host (a Facebook page, a wixsite.com site) the whole page must match.
 * With no website, the same name and city after normalizing.
 */
export function sameBusinessInput(earlier, next) {
  // A missing state on both sides is equal (null, undefined and '' are all "no state").
  const sameState = String(earlier?.state ?? '').trim().toUpperCase() === String(next?.state ?? '').trim().toUpperCase();
  const sameCity = normalizeForMatch(next?.city) !== '' && normalizeForMatch(earlier?.city) === normalizeForMatch(next?.city);
  const wanted = String(next?.website ?? '').trim();
  if (wanted) {
    const domain = registeredDomain(wanted);
    if (!domain || !earlier?.website) return false;
    // The page typed on the form (`websitePage`), since `website` is only the home page the check reads.
    const a = pageKey(next.websitePage || wanted);
    const b = pageKey(earlier.websitePage || earlier.website);
    if (SHARED_DOMAINS.has(domain)) {
      // A shared host: the page is the business. The host's own home page alone says nothing.
      if (a === '' || a === pageKey(`https://${domain}/`)) return false;
      return a === b;
    }
    if (registeredDomain(earlier.website) !== domain) return false;
    // Judge fixes part 2d item 4 (correcting part 1b item 2): two checks on one own-domain host are different
    // businesses only when the typed pages differ AND the business name or the city differs too (the franchise case:
    // /nashville/ in Nashville and /memphis/ in Memphis). The same name, city and state on one host is the same
    // business whatever page was typed, so /contact or /x1 never gets around the 7 day rule. The root counts as a page.
    const pageA = samePageKey(typedPage(next));
    const pageB = samePageKey(typedPage(earlier));
    const sameName = nameWords(next?.name).join(' ') === nameWords(earlier?.name).join(' ');
    if (hostKey(wanted) === hostKey(earlier.website) && pageA !== pageB && (!sameName || !sameCity || !sameState)) return false;
    // Batch 3 X5 (owner decision): the same website AND (the same host, or the same city and state). Franchise
    // locations on their own subdomains in other cities (nashville.x.com and memphis.x.com) are different businesses;
    // another page of the same host (zephyr.example/about) is the same one. The host ignores www. and m.
    return hostKey(wanted) === hostKey(earlier.website) || (sameCity && sameState);
  }
  // X7: with no website, the same name, city and state.
  const name = normalizeForMatch(next?.name);
  return name !== '' && sameCity && sameState && normalizeForMatch(earlier?.name) === name;
}

/**
 * Judge fixes part 2d item 4: a typed page for comparing ('' for the root): "/nashville/", "/nashville",
 * "/nashville/index.html" and "//nashville/" are the same page. Lower case; the host is compared elsewhere.
 */
function samePageKey(page) {
  if (!page) return '';
  try {
    const path = new URL(page).pathname.toLowerCase()
      .replace(/\/{2,}/gu, '/')
      .replace(/\/index\.html?$/u, '/')
      .replace(/\/+$/u, '');
    return path;
  } catch {
    return '';
  }
}

/**
 * Judge fixes part 2d item 4: a stored check's input as it was really checked. A typed page that didn't load, where the
 * check read the root instead, counts as a check of the root.
 */
export function inputAsChecked(grade) {
  const input = grade?.input;
  if (!input || !typedPage(input)) return input;
  const found = grade?.found;
  // Only a check that really read the root instead (its stored website is the root) counts as a root check; one that
  // read nothing at all keeps its typed page (part 2d item 5).
  if (!found || found.pageRead === true || found.website !== input.website) return input;
  const { websitePage: _dropped, ...root } = input;
  void _dropped;
  return root;
}

/** A website's host, lower case, without a trailing dot and without www. or m. in front ('' when unreadable). */
function hostKey(website) {
  try {
    return new URL(String(website)).hostname.toLowerCase().replace(/\.$/, '').replace(/^(?:www|m)\./, '');
  } catch {
    return '';
  }
}

/** The key two Grades share when they are about the same business. */
function reuseKey(input) {
  const parts = [
    normalizeForMatch(input.name), normalizeForMatch(input.city), String(input.state).toLowerCase(),
    normalizeForMatch(input.service), registeredDomain(input.website) || '-',
  ];
  // Judge fixes part 1 item 3: two typed pages on one host (/a/ and /b/) are different websites. A check with no
  // typed page keeps the key it always had.
  const page = typedPage(input);
  if (page) parts.push(pageKey(page));
  return parts.join('|');
}

// ---- the questions and the steps -----------------------------------------------------

// ---- the cleaned service phrase (Feature F, Requirement 24) ------------------------------------------------

/**
 * Nationality and cuisine words, by their lower-case form, with the capital they always get, whatever was
 * typed (V122).
 */
const KEEP_CAPITAL = new Map([
  'Mexican', 'Italian', 'Chinese', 'Thai', 'Japanese', 'Indian', 'Greek', 'French', 'Korean', 'Vietnamese',
  'Cuban', 'Cajun', 'Caribbean', 'Mediterranean', 'American', 'Spanish', 'German', 'Irish', 'Asian', 'Hawaiian',
  'Brazilian', 'Ethiopian', 'Lebanese', 'Turkish', 'Peruvian', 'Tex-Mex',
].map(w => [w.toLowerCase(), w]));

/** Last words that are food and get " restaurants" (V123, V125). */
const FOOD_RESTAURANTS = new Set([
  'bbq', 'barbecue', 'sushi', 'seafood', 'taco', 'burger', 'wing', 'ramen', 'pho', 'steak',
  'breakfast', 'brunch', 'lunch', 'dinner', // V129
]);
/** Food words typed as plurals: they lose their final "s" before " restaurants" (V125). */
const FOOD_PLURALS = new Set(['tacos', 'burgers', 'wings']);
/** The word before "food" that makes the phrase a kind of restaurant (V128). Any other "… food" is a business. */
const FOOD_BEFORE = new Set(['fast', 'soul', 'comfort', 'street', 'vegan', 'vegetarian', 'southern']);
/** Shop words (V129): the plural ones lose their final "s" before " shops"; the others add " shops". */
const SHOP_PLURALS = new Set(['donuts', 'doughnuts', 'bagels', 'cupcakes', 'smoothies']);
const SHOP_WORDS = new Set(['donut', 'doughnut', 'bagel', 'cupcake', 'smoothie', 'coffee', 'tea', 'boba']);
const SHOP_PAIRS = new Set(['ice cream', 'frozen yogurt', 'italian ice']);

/** Last words that end in "s" but are not a plural of a business (V113). Any word ending in "ss" is treated the same. */
const NOT_PLURAL_S = new Set([
  'arts', 'gas', 'bus', 'lens', 'glass', 'fitness', 'wellness', 'logistics', 'analytics', 'electronics',
  'cosmetics', 'aesthetics', 'graphics', 'news', 'sales',
]);

/** Last words that take "es" (V114). */
const TAKES_ES = new Set(['church', 'wash', 'coach']);

/** Last words whose "y" becomes "ies" (V114). */
// "grocery" is not on it (V124): it gets "stores" by its own rule (V129), "grocery stores".
const TAKES_IES = new Set([
  'company', 'agency', 'bakery', 'brewery', 'winery', 'notary', 'pharmacy', 'nursery', 'laundry',
  'distillery', 'creamery',
  'gallery', // judge fixes part 2 item F
]);

/** Last words that take "s". A fixed list: there is no general "-er", "-or" or "-ian" rule (V114). */
const TAKES_S = new Set([
  'contractor', 'shop', 'service', 'crew', 'store', 'salon', 'studio', 'clinic', 'restaurant', 'cafe', 'firm',
  'lawyer', 'doctor', 'plumber', 'roofer', 'painter', 'cleaner', 'landscaper', 'mechanic', 'barber',
  'photographer', 'realtor', 'agent', 'groomer', 'inspector', 'attorney', 'locksmith', 'chiropractor', 'tutor',
  'tailor', 'jeweler', 'bookkeeper', 'vet', 'trainer', 'walker', 'builder', 'gym', 'spa', 'bar', 'hotel', 'motel',
  'daycare', 'preschool', 'boutique', 'barbershop', 'place', 'truck', 'home', 'school', 'park', 'diner', 'pub',
  'mover', 'caterer', 'office', 'center', 'garage', 'dealership', 'cpa', 'dj',
  'deli', 'steakhouse', // V129. "grill" and "house" are not here: V133 and V132 give them their own rules.
  // Judge fixes part 2 item F: one-word places, so a used bookstore is asked about as "used bookstores", never
  // "used bookstore businesses". (bakery, pharmacy, nursery, brewery and gallery take "ies"; florist ends in "ist".)
  'bookstore', 'market',
]);

/** "house" is made plural only after one of these words ("steak houses"); any other "… house" is a business (V132). */
const HOUSE_BEFORE = new Set(['steak', 'pancake', 'waffle', 'coffee', 'tea', 'chop', 'ale', 'oyster', 'crab', 'fish']);

/** Words ending in "ian" that take "s"; words ending in "ician" do too (V112). */
const IAN_TAKES_S = new Set(['veterinarian', 'pediatrician', 'dietitian', 'librarian', 'guardian']);

/**
 * Abbreviations that are raised (V115), looked up by their lower-case form with or without a final "s", whatever
 * was typed (V119: "CPAs", "cpas" and "Cpas" all give "CPAs"). "it" is handled on its own.
 */
const RAISE = new Map([
  ['a/c', 'A/C'], ['hvac', 'HVAC'], ['cpa', 'CPA'], ['dj', 'DJ'], ['bbq', 'BBQ'], ['rv', 'RV'], ['b&b', 'B&B'],
  // V130: short abbreviations are capitals however typed ("ac repair" gives "AC repair"). UPS is a brand: left out.
  ['ac', 'AC'], ['tv', 'TV'], ['cpr', 'CPR'], ['dui', 'DUI'], ['cdl', 'CDL'], ['atv', 'ATV'], ['seo', 'SEO'],
  ['pc', 'PC'], ['ev', 'EV'], ['hoa', 'HOA'], ['cbd', 'CBD'], ['mri', 'MRI'], ['er', 'ER'], ['av', 'AV'],
]);
const raised = lw => {
  if (RAISE.has(lw)) return RAISE.get(lw);
  if (lw.length > 1 && lw.endsWith('s') && RAISE.has(lw.slice(0, -1))) return `${RAISE.get(lw.slice(0, -1))}s`;
  return null;
};

/** Joining words that do not count when deciding whether a phrase is in Title Case. */
const JOINING = new Set(['and', 'or', 'of', 'the', 'for', 'in', 'on', 'at', 'by', 'to', 'with', 'a', 'an']);

const hasLower = w => /\p{Ll}/u.test(w);
const hasUpper = w => /\p{Lu}/u.test(w);
const hasLetter = w => /\p{L}/u.test(w);
const startsUpper = w => /^\p{Lu}/u.test(w);
const lowerFirst = w => {
  const chars = Array.from(w);
  return chars.length === 0 ? w : chars[0].toLowerCase() + chars.slice(1).join('');
};

/** One word's capitals (V115). `lower` says whether its first letter may be made lower case. */
function caseWord(w, lower) {
  if (hasUpper(w) && !hasLower(w)) {
    // All capitals: lowered only when it is 5 or more letters and letters only (PLUMBERS); HVAC, A/C, CPA, B&B stay.
    return /^\p{L}+$/u.test(w) && Array.from(w).length >= 5 ? w.toLowerCase() : w;
  }
  const lw = w.toLowerCase();
  if (/\p{Ll}\p{Lu}/u.test(w) || KEEP_CAPITAL.has(lw) || lw === 'dr.') return w; // iPhone, Mexican, Dr.
  return lower ? lowerFirst(w) : w;
}

/** The last word made plural by the fixed lists, and whether the phrase then names people or businesses. */
function pluralLast(word) {
  const lw = word.toLowerCase();
  if (lw === 'business') return { word: `${word}es`, names: true };
  if (NOT_PLURAL_S.has(lw) || lw.endsWith('ss')) return { word, names: false }; // martial arts, auto glass
  if (lw.endsWith('s')) return { word, names: true };
  if (KEEP_CAPITAL.has(lw)) return { word, names: false }; // never "Italians"
  if (TAKES_ES.has(lw)) return { word: `${word}es`, names: true };
  if (TAKES_IES.has(lw)) return { word: `${word.slice(0, -1)}ies`, names: true };
  if (lw === 'handyman') return { word: `${word.slice(0, -2)}en`, names: true };
  if (TAKES_S.has(lw) || lw.endsWith('ist') || lw.endsWith('ician') || IAN_TAKES_S.has(lw)) {
    return { word: `${word}s`, names: true }; // the ending is lower case, so capitals follow the word: CPAs, DJs
  }
  return { word, names: false };
}

/**
 * The service as it reads in the questions (Requirement 24): `named` is the cleaned phrase with its last word
 * made plural by the fixed lists, or with " businesses" added. Used in all three questions and the scan step.
 * The stored input keeps the service as typed. Never throws: odd input gives a best-effort phrase, and every page
 * escapes it.
 */
export function servicePhrase(service) {
  const text = typeof service === 'string'
    ? service.replace(/\s+/g, ' ').trim().replace(/[\s.,!?:;]+$/u, '').trim() // V116: "plumbers." reads "plumbers"
    : '';
  if (text === '') return { named: '' };
  try {
    const words = text.split(' ');
    let cased;
    if (words.length >= 2 && hasUpper(text) && !hasLower(text)) {
      // A phrase of two or more words typed all in capitals is lowered; the lists below then apply (V121).
      // A word that holds a digit keeps its capitals ("A1 TOWING" gives "A1 towing businesses") (V126).
      cased = words.map(w => (/\d/.test(w) ? w : w.toLowerCase()));
    } else {
      // Title Case: every word with letters starts with a capital, not counting joining words (V115).
      const counted = words.filter(w => hasLetter(w) && !JOINING.has(w.toLowerCase()));
      const title = counted.length > 0 && counted.every(startsUpper);
      cased = words.map((w, i) => caseWord(w, title || i === 0));
    }
    // By the lower-case form, whatever was typed: joining words in lower case (V120), keep-capital words with their
    // capital (V122), abbreviations raised with or without a final "s" (V119).
    const fixed = cased.map(w => {
      const lw = w.toLowerCase();
      if (JOINING.has(lw)) return lw;
      if (KEEP_CAPITAL.has(lw)) return KEEP_CAPITAL.get(lw);
      if (lw === 'food') return 'food'; // "FOOD" alone gives "food businesses" (V128)
      return raised(lw) ?? w;
    });
    if (fixed[0] === 'it' && /^(support|services)$/i.test(fixed[1] ?? '')) fixed[0] = 'IT';
    const food = foodPhrase(fixed);
    if (food) return { named: food.join(' ') };
    const last = pluralLast(fixed[fixed.length - 1]);
    fixed[fixed.length - 1] = last.word;
    const phrase = fixed.join(' ');
    return { named: last.names ? phrase : `${phrase} businesses` };
  } catch {
    return { named: text };
  }
}

/** The fixed food rules (V123), or null when none applies. Nothing general: anything else keeps the other rules. */
function foodPhrase(words) {
  const n = words.length;
  const lw = i => (words[i] ?? '').toLowerCase();
  // "bed and breakfast", "bed & breakfast": a place to stay, never " restaurants" (V131). Checked before the meals rule.
  if (n >= 3 && lw(n - 3) === 'bed' && (lw(n - 2) === '&' || lw(n - 2) === 'and') && lw(n - 1) === 'breakfast') {
    return [...words.slice(0, n - 2), 'and', `${words[n - 1]}s`];
  }
  // "Bar & Grill", "bar and grill".
  if (n >= 3 && lw(n - 3) === 'bar' && (lw(n - 2) === '&' || lw(n - 2) === 'and') && lw(n - 1) === 'grill') {
    return [...words.slice(0, n - 2), 'and', words[n - 1], 'restaurants'];
  }
  // A phrase ending in "grill" is not made plural: "grill restaurants" (V133).
  if (lw(n - 1) === 'grill') return [...words, 'restaurants'];
  // "steak house", "coffee house": plural only after these words; any other "… house" is a business (V132).
  if (n >= 2 && lw(n - 1) === 'house' && HOUSE_BEFORE.has(lw(n - 2))) return [...words.slice(0, n - 1), `${words[n - 1]}s`];
  // A cuisine word last ("Italian", "authentic Thai").
  if (KEEP_CAPITAL.has(lw(n - 1))) return [...words, 'restaurants'];
  if (lw(n - 1) === 'food') {
    // "Thai food", "Mexican food" read "Thai restaurants". After fast, soul, comfort, street, vegan, vegetarian or
    // southern, " restaurants" follows "food". Any other phrase ending in "food" ("pet food", "food") is not food
    // to eat out: it goes on to the normal rules and gets " businesses" (V128).
    if (n >= 2 && KEEP_CAPITAL.has(lw(n - 2))) return [...words.slice(0, n - 1), 'restaurants'];
    if (n >= 2 && FOOD_BEFORE.has(lw(n - 2))) return [...words, 'restaurants'];
    return null;
  }
  // "grocery" and a phrase ending in "grocery" ("Indian grocery") give "… grocery stores" (V129).
  if (lw(n - 1) === 'grocery') return [...words, 'stores'];
  // Shops (V129): "donuts" gives "donut shops", "ice cream" gives "ice cream shops".
  if (SHOP_PLURALS.has(lw(n - 1))) return [...words.slice(0, n - 1), words[n - 1].slice(0, -1), 'shops'];
  if (SHOP_WORDS.has(lw(n - 1)) || (n >= 2 && SHOP_PAIRS.has(`${lw(n - 2)} ${lw(n - 1)}`))) return [...words, 'shops'];
  // "tacos", "burgers", "wings" lose their final "s" ("taco restaurants"); the singular forms give the same (V125).
  if (FOOD_PLURALS.has(lw(n - 1))) return [...words.slice(0, n - 1), words[n - 1].slice(0, -1), 'restaurants'];
  if (FOOD_RESTAURANTS.has(lw(n - 1))) return [...words, 'restaurants'];
  if (lw(n - 1) === 'pizza') return [...words, 'places'];
  return null;
}

/** The question in the free part of a report. */
/**
 * The owner's own words, as typed, minus any closing punctuation, in double quotes (owner-describes-business item 6),
 * so the AI reads them as the owner's description, not as part of the question. A double quote the owner typed
 * becomes a single one, so the quoted words stay whole.
 */
const aboutText = input => String(input.about ?? '').replace(/[\s.,!?:;]+$/u, '');
const quotedAbout = input => `"${aboutText(input).replace(/["\u201C\u201D]/gu, "'")}"`;

/**
 * Final read item 9: the owner's words go into the question only when they hold no phone number, email, web address
 * or emoji (the same test as the Google description, `unsafeKinds`). Otherwise the plain service question is asked,
 * so the owner's contact details never reach the AI (or the report, the watch page or an email that shows the question).
 */
export const usableAbout = input => typeof input?.about === 'string' && input.about.trim() !== ''
  && unsafeKinds(input.about).length === 0;

export function freeQuestion(input) {
  // The owner's own words, when given, are used as typed (never made plural or recased), in quotes.
  if (usableAbout(input)) return `Who are the best businesses in ${input.city}, ${input.state} that do this: ${quotedAbout(input)}? Name your top 5.`;
  return `Who are the best ${servicePhrase(input.service).named} in ${input.city}, ${input.state}? Name your top 5.`;
}

/** The two questions asked after the report is opened (V111: both use the named phrase). */
export function extraQuestions(input) {
  if (usableAbout(input)) {
    return [
      `I'm looking for a business in ${input.city}, ${input.state} that does this: ${quotedAbout(input)}. Which ones would you recommend?`,
      `Which businesses in ${input.city}, ${input.state} that do this do people recommend most: ${quotedAbout(input)}?`,
    ];
  }
  const { named } = servicePhrase(input.service);
  return [
    `I'm looking for ${named} in ${input.city}, ${input.state}. Which ones would you recommend?`,
    `Which ${named} in ${input.city}, ${input.state} do people recommend most?`,
  ];
}

/** The five Scan_Steps in order. */
export function stepNames(input) {
  return [
    'Finding your website',
    // Judge fixes part 2d item 3: "Reading your page" when the owner typed a page.
    typedPage(input) ? 'Reading your page' : 'Reading your home page',
    'Checking what AI is allowed to read',
    usableAbout(input)
      ? `Asking AI who does what you described in ${input.city}`
      : `Asking AI to name the best ${servicePhrase(input.service).named} in ${input.city}`,
    'Drafting your free directory listing',
  ];
}

// ---- hours -----------------------------------------------------------------------------

const DAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const CLOCK = String.raw`\d{1,2}(?::\d{2})?\s?(?:am|pm|a\.m\.|p\.m\.)?`;
const TIME_RANGE_ANYWHERE = new RegExp(String.raw`${CLOCK}\s*(?:-|\u2013|\u2014|to)\s*${CLOCK}`, 'gi');

function dayIndex(token) {
  const t = token.toLowerCase().replace(/\./g, '');
  return t.length < 2 ? -1 : DAY_NAMES.findIndex(d => d.startsWith(t));
}

/** The days named in a piece of text ("Mo-Fr", "Monday, Wednesday"), or null when unsure. */
function parseDays(text) {
  const days = text
    .replace(/\s*(?:-|\u2013|\u2014)\s*/g, '-')
    .replace(/\s+(?:to|through|thru)\s+/gi, '-')
    .replace(/[:;]+/g, ' ');
  const indexes = new Set();
  for (const token of days.split(/[\s,&]+/).filter(Boolean)) {
    if (/^and$/i.test(token)) continue;
    const parts = token.split('-').filter(Boolean);
    if (parts.length === 2) {
      const a = dayIndex(parts[0]);
      const b = dayIndex(parts[1]);
      if (a === -1 || b === -1) return null;
      for (let i = a; ; i = (i + 1) % 7) {
        indexes.add(i);
        if (i === b) break;
      }
    } else if (parts.length === 1) {
      const i = dayIndex(parts[0]);
      if (i === -1) return null;
      indexes.add(i);
    } else {
      return null;
    }
  }
  return indexes.size > 0 ? indexes : null;
}

/**
 * Turn opening-hours lines such as "Mo-Fr 08:00-17:00", "Mo-Fr 08:00-17:00, Sa
 * 09:00-12:00" or "Monday, Wednesday 9am-5pm" into { monday: '08:00-17:00', ... }.
 * Each time range takes the days written just before it. A line with a part it
 * cannot read for sure (a word that is not a day, days with no time) is left out
 * whole, so the hours stay blank rather than wrong.
 * @param {string[] | undefined} lines
 * @returns {Record<string, string>}
 */
export function hoursToObject(lines) {
  const out = {};
  for (const line of Array.isArray(lines) ? lines : []) {
    if (typeof line !== 'string') continue;
    const found = [];
    let from = 0;
    let sure = true;
    for (const m of line.matchAll(TIME_RANGE_ANYWHERE)) {
      const days = parseDays(line.slice(from, m.index));
      from = m.index + m[0].length;
      if (!days) {
        sure = false;
        break;
      }
      const value = m[0]
        .replace(/\s*(?:-|\u2013|\u2014|\bto\b)\s*/gi, '-')
        .replace(/\s+(?=(?:am|pm|a\.m\.|p\.m\.))/gi, '');
      found.push({ days, value });
    }
    if (!sure || found.length === 0) continue;
    for (const { days, value } of found) {
      for (const i of [...days].sort((x, y) => x - y)) {
        if (out[DAY_NAMES[i]] === undefined) out[DAY_NAMES[i]] = value;
      }
    }
  }
  return out;
}

function formStyleTime(hourText, minuteText) {
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour > 23 || minute > 59) return null;
  const suffix = hour >= 12 ? 'pm' : 'am';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return minute === 0 ? `${h12}${suffix}` : `${h12}:${String(minute).padStart(2, '0')}${suffix}`;
}

/**
 * "07:00-18:00" -> "7am-6pm", "08:30-17:00" -> "8:30am-5pm", the way the listing form shows hours.
 * Any other value (already "9am-5pm", "Closed", free text, "00:00-24:00", a time out of range, or
 * equal open and close times) is returned as found.
 * @param {unknown} value
 */
export function formStyleHours(value) {
  // Only a range that cannot mean anything but 24-hour time is changed (V177); "00:00-24:00" is open all day
  // and becomes "12am-11:59pm" (V178, V179). "8:00-5:00" could be 12-hour times, so it stays as found.
  const range = parseTwentyFourHourRange(value);
  if (!range) return value;
  const opens = formStyleTime(...range.opens.split(':'));
  const closes = formStyleTime(...range.closes.split(':'));
  return opens && closes ? `${opens}-${closes}` : value;
}

/** Applies formStyleHours to every day of a { monday: '07:00-18:00', ... } object. */
function formStyleHoursObject(hours) {
  const out = {};
  for (const [day, value] of Object.entries(hours ?? {})) out[day] = formStyleHours(value);
  return out;
}

/** True when one side of a range is clear on its own: it has am or pm, or its hour has a leading zero or is 0 or 13+. */
function sideIsSure(text) {
  const t = typeof text === 'string' ? text.trim() : '';
  if (/[ap]/i.test(t)) return true;
  const m = /^(\d{1,2}):\d{2}$/.exec(t);
  if (!m) return false;
  return (m[1].length === 2 && m[1][0] === '0') || Number(m[1]) === 0 || Number(m[1]) >= 13;
}

const SCHEMA_DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/** "9am" -> "09:00", "17:30" -> "17:30"; null when the time could mean more than one thing. */
function schemaTime(text) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(text.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] === undefined ? 0 : Number(m[2]);
  const meridiem = m[3]?.toLowerCase().replace(/\./g, '');
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === 'pm' ? 12 : 0);
  } else if (m[2] === undefined) {
    return null; // "9" alone: morning or evening?
  }
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/**
 * Opening hours in schema.org's own format ("Mo-Fr 08:00-17:00"), for the fix kit's business
 * label. Anything that cannot be read for sure is left out.
 * @param {string[] | undefined} lines
 * @returns {string[]}
 */
export function schemaHours(lines) {
  const byTime = new Map();
  for (const [day, value] of Object.entries(hoursToObject(lines))) {
    const [open, close, extra] = value.split('-');
    if (extra !== undefined) continue;
    // A whole 24-hour range that cannot mean anything else is read by the one shared reader (V177, V187: open all
    // day is 00:00-23:59, the same as the form and the JSON-LD). Otherwise each side is read on its own, and a
    // side with no am or pm is used only when its own hour cannot be a 12-hour time (V185).
    const whole = parseHoursRange(value); // the same whole-range reader as the JSON-LD (V190)
    const a = whole ? whole.opens : (sideIsSure(open) ? schemaTime(open ?? '') : null);
    const b = whole ? whole.closes : (sideIsSure(close) ? schemaTime(close ?? '') : null);
    if (!a || !b || a === b) continue;
    const key = `${a}-${b}`;
    byTime.set(key, [...(byTime.get(key) ?? []), DAY_NAMES.indexOf(day)]);
  }
  const out = [];
  for (const [time, days] of byTime) {
    const sorted = [...days].sort((x, y) => x - y);
    const parts = [];
    for (let i = 0; i < sorted.length;) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
      parts.push(j > i ? `${SCHEMA_DAYS[sorted[i]]}-${SCHEMA_DAYS[sorted[j]]}` : SCHEMA_DAYS[sorted[i]]);
      i = j + 1;
    }
    out.push(`${parts.join(',')} ${time}`);
  }
  return out;
}

const DAY_TITLES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "07:00" -> "7:00 am", "9am" -> "9:00 am"; null when the time could mean more than one thing. */
function readableTime(text) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(text.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ?? '00';
  const meridiem = m[3]?.toLowerCase().replace(/\./g, '');
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    return `${hour}:${minute} ${meridiem}`;
  }
  if (m[2] === undefined || hour > 23) return null;
  const ampm = hour >= 12 ? 'pm' : 'am';
  hour = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour}:${minute} ${ampm}`;
}

/**
 * Opening hours for people to read: "Monday to Friday, 7:00 am to 6:00 pm". Lines that cannot be
 * read for sure are shown as they were found.
 * @param {string[] | undefined} lines
 * @returns {string[]}
 */
export function readableHours(lines) {
  const found = (Array.isArray(lines) ? lines : []).filter(x => typeof x === 'string' && x.trim() !== '');
  const byDay = hoursToObject(found);
  const days = DAY_NAMES.filter(d => byDay[d] !== undefined);
  if (days.length === 0) return found;
  const out = [];
  for (let i = 0; i < days.length;) {
    let j = i;
    while (
      j + 1 < days.length
      && DAY_NAMES.indexOf(days[j + 1]) === DAY_NAMES.indexOf(days[j]) + 1
      && byDay[days[j + 1]] === byDay[days[i]]
    ) j += 1;
    const first = DAY_TITLES[DAY_NAMES.indexOf(days[i])];
    const last = DAY_TITLES[DAY_NAMES.indexOf(days[j])];
    const label = j === i ? first : j === i + 1 ? `${first} and ${last}` : `${first} to ${last}`;
    const [open, close, extra] = byDay[days[i]].split('-');
    // Same rule as the Fix Kit label (V188): the shared 24-hour reader first; a side with no am or pm that could be
    // a 12-hour time makes the line show as found.
    const whole = parseHoursRange(byDay[days[i]]); // the same whole-range reader as the JSON-LD (V190)
    const a = whole ? readableTime(whole.opens) : (sideIsSure(open) ? readableTime(open ?? '') : null);
    const b = whole ? readableTime(whole.closes) : (sideIsSure(close) ? readableTime(close ?? '') : null);
    out.push(`${label}, ${a && b && a !== b && extra === undefined ? `${a} to ${b}` : byDay[days[i]]}`);
    i = j + 1;
  }
  return out;
}

/** Providers that are always second opinions; a stored answer from one never counts toward the score. */
const SECOND_OPINION_PROVIDERS = new Set(['chatgpt', 'gemini', 'grok', 'perplexity']);

/** A stored answer is an object: null, text, numbers and lists are not (a hand-edited grades.json). */
const isEntry = a => a !== null && typeof a === 'object' && !Array.isArray(a);

/** True for a second-opinion answer, whether or not an older Grade marked it. */
export const isSecondOpinion = a => Boolean(a) && (a.second === true || SECOND_OPINION_PROVIDERS.has(a.provider));

/**
 * Phone, hours, address and the best reviews link found on the website. Grades made before `found` existed keep
 * the first three in `facts`; Grades made before review links were read give an empty `reviewsLink`.
 */
export function foundOf(grade) {
  const found = foundFromGrade(grade);
  // An address is one line in US style, with no comma before the ZIP, even in a Grade stored before that rule (V144).
  return typeof found.address === 'string' && found.address !== '' ? { ...found, address: usAddressStyle(found.address) } : found;
}

function foundFromGrade(grade) {
  if (grade?.found && typeof grade.found === 'object') {
    const found = grade.found;
    return typeof found.reviewsLink === 'string' ? found : { ...found, reviewsLink: '' };
  }
  const f = grade?.facts && typeof grade.facts === 'object' ? grade.facts : {};
  return {
    phone: typeof f.phone === 'string' ? f.phone : '',
    hours: Array.isArray(f.hours) ? f.hours.filter(x => typeof x === 'string') : [],
    address: typeof f.address === 'string' ? f.address : '',
    website: grade?.input?.website || '',
    reviewsLink: '',
  };
}

/**
 * The website a claim carries over, before `normalizeWebsite` checks it: the check accepts `http` sites and
 * ports, so an `http://` address becomes `https://` with the same host and path and no port (and no user name,
 * query string or `#` part). Nothing is fetched or looked up. '' when there is no usable address.
 * @param {unknown} value the Grade's typed website
 * @returns {string}
 */
export function claimWebsite(value) {
  if (typeof value !== 'string' || value.trim() === '') return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return `https://${url.hostname}${url.pathname || '/'}`;
  } catch {
    return '';
  }
}

const REVIEW_SITE_RANK = { google: 0, yelp: 1, facebook: 2, nextdoor: 2 };

/**
 * The best of the home page's review links: a Google link first, then Yelp, then Facebook or Nextdoor, in page
 * order within each kind; an empty string when none passes both review-link checks.
 * @param {unknown} links facts.reviewLinks
 * @returns {string}
 */
export function bestReviewsLink(links) {
  let best = '';
  let bestRank = Infinity;
  for (const link of Array.isArray(links) ? links : []) {
    if (typeof link !== 'string') continue;
    const site = reviewsLinkOnPage(link);
    if (site === '' || reviewsLinkHost(link) === '') continue;
    const rank = REVIEW_SITE_RANK[site];
    if (rank < bestRank) {
      best = link.trim();
      bestRank = rank;
    }
  }
  return best;
}

/**
 * True when the Grade has a number for a Score but the AI part was not checked (Claude did not answer, the
 * daily limit was reached, or the AI check is not connected): the number counts website points only.
 */
export function isPartialScore(grade) {
  const list = Array.isArray(grade?.results) ? grade.results : [];
  return Number.isInteger(grade?.score?.score) && list.some(r => r && r.id === 'ai-named' && r.result === 'not_checked');
}

/** True while a "check again" is really running: it stops counting after 4 minutes, like a stale Grade. */
export function recheckIsRunning(grade, nowMs) {
  if (!grade?.recheckRunning) return false;
  const started = Date.parse(grade.recheckStartedAt);
  return Number.isFinite(started) && nowMs - started <= STALE_AFTER_MS;
}

const DAY_WORD = String.raw`\b(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b`;
const CLOCK_PM = String.raw`\d{1,2}(?::\d{2})?\s?(?:am|pm)(?![a-z])`;
const HOURS_IN_TEXT = new RegExp(
  `${DAY_WORD}(?:\\s?(?:-|\u2013|\u2014|to|through)\\s?${DAY_WORD})?[:,]?\\s{0,3}${CLOCK_PM}\\s?(?:-|\u2013|\u2014|to)\\s?${CLOCK_PM}`,
  'gi',
);
const PHONE_IN_TEXT = /\(?\d{3}\)?[\s.\-\u2013]+\d{3}[\s.\-\u2013]\d{4}/g;

// ---- what the scan found on the website ---------------------------------------------------

/** Phone, hours and address from the page: the business label first, then tap-to-call links, then the text. */
function foundFromFacts(facts, input, read, pageWasRead = false) {
  // Judge fixes part 1 item 3: the website is the page the owner typed. Part 1b item 4: when the check fell back to
  // the root (the typed page didn't load), it is the root that was read (`read`).
  const found = { phone: '', hours: [], address: '', website: typeof read === 'string' ? read : typedWebsite(input), reviewsLink: '' };
  // Part 1b item 6: marked only when a typed page (not the root) was read, so the report says "your page".
  // Part 2d item 5: only when the typed page itself was read (not when nothing could be read at all).
  if (pageWasRead === true && typeof read === 'string' && read !== '' && read === typedPage(input)) found.pageRead = true;
  if (!facts) return found;
  found.reviewsLink = bestReviewsLink(facts.reviewLinks);
  const text = String(facts.text ?? '').slice(0, MAX_TEXT_FOR_PATTERNS);
  // Judge fixes part 1 item 7: a business label for another place (a head office in Atlanta, GA on a Franklin, TN
  // bakery's page) is never offered as the owner's: its address counts as not found and its phone isn't used.
  // Part 1b item 5: with several labels (a bakery with three locations), the one whose city and state match what the
  // owner typed is used; only when none matches, the first label that isn't for another place. Nothing from a label
  // that was ruled out is offered: not its address, its phone or its hours.
  const labels = Array.isArray(facts.jsonLd?.businesses) && facts.jsonLd.businesses.length > 0
    ? facts.jsonLd.businesses
    : (facts.jsonLd?.business ? [facts.jsonLd.business] : []);
  const business = labels.find(b => labelIsHere(b?.address, input))
    ?? labels.find(b => !labelIsElsewhere(b?.address, input)) ?? null;
  const ruledOut = labels.filter(b => b !== business && labelIsElsewhere(b?.address, input));
  const elsewhere = business === null && ruledOut.length > 0;
  const otherPhones = new Set(ruledOut.map(b => normalizePhone(b?.telephone ?? '')).filter(Boolean));

  found.phone = business ? normalizePhone(business.telephone ?? '') : '';
  if (!found.phone) {
    for (const href of facts.telLinks ?? []) {
      found.phone = normalizePhone(String(href).replace(/^tel:/i, ''));
      if (found.phone) break;
    }
  }
  if (!found.phone) {
    for (const m of text.matchAll(PHONE_IN_TEXT)) {
      const phone = normalizePhone(m[0]);
      // The other place's number written out in the page text is still that place's number.
      if (phone && otherPhones.has(phone)) continue;
      found.phone = phone;
      if (found.phone) break;
    }
  }

  if (business?.hours?.length) {
    found.hours = business.hours.slice(0, 7);
  } else {
    const seen = new Set();
    for (const m of text.matchAll(HOURS_IN_TEXT)) {
      const h = m[0].replace(/\s+/g, ' ').trim();
      if (!seen.has(h.toLowerCase())) {
        seen.add(h.toLowerCase());
        found.hours.push(h);
      }
      if (found.hours.length >= 3) break;
    }
  }

  // With a label ruled out, a street in the page text may well be that other place's, so it is not offered either.
  found.address = business?.address?.text || (ruledOut.length > 0 ? '' : (STREET_PATTERN.exec(text)?.[0] ?? ''));
  // Marked only then, so the listing preview says plainly "Add your street address" (never "we saw one").
  if (elsewhere || (ruledOut.length > 0 && !found.address)) found.labelElsewhere = true;
  return found;
}

/** A two-letter US state as written (upper case), '' when it is not one. */
function stateCode(text) {
  const code = normalizeState(String(text ?? '').trim());
  return US_STATE_CODES.has(code) ? code : '';
}

/**
 * Part 1b item 5: a city for matching. "Saint" and "St." are the same word ("Saint Louis", "St. Louis"), and a city
 * written with its state after a comma ("Franklin, TN") is the city, with that state. Nothing further.
 */
function cityParts(text) {
  let city = String(text ?? '').trim();
  let state = '';
  const tail = /^(.+),\s*([^,]+)$/.exec(city);
  if (tail && stateCode(tail[2])) {
    city = tail[1].trim();
    state = stateCode(tail[2]);
  }
  return { city: normalizeForMatch(city).replace(/\bsaint\b/g, 'st'), state };
}

/**
 * Part 1b item 5: the city and state a business label's address names ('' for what it doesn't). An address written as
 * one string ("100 Peachtree Street, Atlanta, GA 30303") names its state with two capital letters before a ZIP code
 * or at the end; its city is not read from the string.
 */
function labelPlace(address) {
  const text = typeof address === 'string' ? address
    : address && typeof address === 'object' && typeof address.text === 'string' ? address.text : '';
  if (address && typeof address === 'object') {
    const regionText = typeof address.region === 'string' ? address.region.trim() : '';
    const cityText = typeof address.city === 'string' ? address.city.trim() : '';
    if (regionText || cityText) {
      const parts = cityParts(cityText);
      return { city: parts.city, state: stateCode(regionText) || parts.state };
    }
  }
  // Part 2d item 6: a country at the end (", USA", ", US", ", United States") is looked past, and a full state name
  // before the ZIP code ("Georgia 30303") counts too. A lower-case code ("ga 30303") does not.
  const bare = text.replace(/,\s*(?:USA|U\.S\.A\.|US|U\.S\.|United States(?: of America)?)\.?\s*$/iu, '').trim();
  const m = /\b([A-Z]{2})\.?\s+\d{5}(?:-\d{4})?\s*$/.exec(bare) ?? /,\s*([A-Z]{2})\.?\s*$/.exec(bare);
  if (m) return { city: '', state: stateCode(m[1]) };
  const named = /,\s*([A-Z][a-z]+(?:\s[A-Z][a-z]+){0,2})\s+\d{5}(?:-\d{4})?\s*$/u.exec(bare);
  return { city: '', state: named ? stateCode(named[1]) : '' };
}

/** The typed city and state, read the same way as a label's. */
function typedPlace(input) {
  const parts = cityParts(input?.city ?? '');
  return { city: parts.city, state: stateCode(input?.state ?? '') || parts.state };
}

/**
 * Judge fixes part 1 item 7: true when a business label's address is for another place than the one the owner typed:
 * its state (read as a US state) differs from the typed state, or its city differs from the typed city. An address
 * with no readable state or city is kept, as before. Part 1b item 5: an address written as one string is read for
 * its state too, "Saint" and "St." are the same, and "Franklin, TN" is the city Franklin.
 */
export function labelIsElsewhere(address, input) {
  if (!address || (typeof address !== 'object' && typeof address !== 'string')) return false;
  const label = labelPlace(address);
  const typed = typedPlace(input);
  if (label.state && typed.state && label.state !== typed.state) return true;
  if (label.city && typed.city && label.city !== typed.city) return true;
  return false;
}

/** Part 1b item 5: true when a business label's address names both the typed city and the typed state. */
export function labelIsHere(address, input) {
  if (!address || (typeof address !== 'object' && typeof address !== 'string')) return false;
  const label = labelPlace(address);
  const typed = typedPlace(input);
  return label.city !== '' && label.state !== '' && label.city === typed.city && label.state === typed.state;
}

/** The facts kept on a Grade: only what the business published on its own website. */
function storedFacts(facts, found) {
  if (!facts) return null;
  return {
    title: facts.title,
    metaDescription: facts.metaDescription,
    ogImage: Boolean(facts.ogImage),
    h1s: facts.h1s.slice(0, 12),
    imgCount: facts.imgCount,
    imgMissingAlt: facts.imgMissingAlt,
    telCount: facts.telLinks.length,
    phone: found.phone,
    hours: found.hours,
    address: found.address,
    jsonLdTypes: facts.jsonLd.types.slice(0, 20),
    jsonLdBlocks: facts.jsonLd.blockCount,
    jsonLdUnreadable: facts.jsonLd.unreadableCount,
    scriptBuilt: facts.scriptBuilt,
    hasViewport: facts.hasViewport,
  };
}

function failureFor(err) {
  switch (err?.code) {
    case 'blocked_address': return "We can't visit that address because it isn't a public website.";
    case 'timeout': return TOO_SLOW;
    case 'too_large': return 'Your home page is too large to check.';
    default: return undefined;
  }
}

const looksLikeHtml = res => /html/i.test(String(res.contentType ?? ''))
  || /^\s*(?:<!doctype\s+html|<html)/i.test(String(res.text ?? '').slice(0, 200));

// ---- AI answers -------------------------------------------------------------------------------

const codeOf = err => (
  err && ['timeout', 'provider_failed', 'unparseable'].includes(err.code) ? err.code : 'internal'
);

function coded(code) {
  return Object.assign(new Error(code), { code });
}

/** True when a provider answered 429 (rate limited) or 529 (overloaded). */
const isBusy = err => Boolean(err) && (err.status === 429 || err.status === 529);

/** Wait `ms`, ending early with a timeout error when `signal` aborts. */
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(coded('timeout'));
    }, { once: true });
  });
}

/** Run `fn(signal)` with a deadline; the signal aborts when time runs out. */
async function withDeadline(fn, ms) {
  const ctrl = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(coded('timeout'));
    }, ms);
  });
  try {
    return await Promise.race([(async () => fn(ctrl.signal))(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * One shared deadline. `timeout` rejects when it passes; `expired` turns true then.
 * `stop()` clears the timer, so a finished run leaves nothing waiting.
 */
function startBudget(ms) {
  let timer;
  let expired = false;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(coded('timeout'));
    }, ms);
  });
  timeout.catch(() => {}); // no unhandled rejection when nothing is racing it
  return { timeout, get expired() { return expired; }, stop: () => clearTimeout(timer) };
}

/** Race a promise against the shared deadline; the loser's later result or error is ignored. */
function within(budget, promise) {
  Promise.resolve(promise).catch(() => {});
  return Promise.race([promise, budget.timeout]);
}

const cut = (text, max) => {
  const chars = Array.from(text);
  return chars.length > max ? { text: chars.slice(0, max).join(''), cut: true } : { text, cut: false };
};

function safeSources(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(s => s && typeof s.url === 'string' && /^https?:\/\//i.test(s.url) && typeof s.title === 'string')
    .slice(0, MAX_SOURCES)
    .map(s => ({ url: s.url, title: s.title }));
}

// ---- which answers are the free question's (owner decision D1, Requirement 26) ---------------------------------

/** How the two extra questions start, in every wording they have had. The free question always starts "Who are the best ". */
const EXTRA_QUESTION_STARTS = Object.freeze(['I need ', "I'm looking for ", 'Which ']);

/**
 * True for an answer to one of the two extra questions asked after unlocking: flagged `extra: true` when it was
 * stored, or (in a Grade stored before the flag) recognized by how its question starts.
 */
export function isExtraAnswer(a) {
  if (!a || typeof a !== 'object') return false;
  if (a.extra === true) return true;
  const prompt = typeof a.prompt === 'string' ? a.prompt : '';
  return EXTRA_QUESTION_STARTS.some(start => prompt.startsWith(start));
}

/**
 * The main assistant's answers to the free question: its answers that are not extra-question answers, to the
 * question of the first of them. The extra questions and every second opinion are never in it. Nothing here
 * compares with today's wording of the question, so a Grade asked with older wording still has its answers.
 */
export function freeAnswersOf(ai) {
  const main = (Array.isArray(ai) ? ai : []).filter(a => a && typeof a === 'object' && !Array.isArray(a) && !isSecondOpinion(a) && !isExtraAnswer(a));
  return main.length === 0 ? [] : main.filter(a => a.prompt === main[0].prompt);
}

/** The ai-named Check from the main assistant's answers to the free question (the extra questions never count). */
function aiNamedResult(ai, aiMain) {
  const main = freeAnswersOf(ai);
  if (main.length === 0) {
    const detail = aiMain?.state === 'limit' ? AI_LIMIT_REACHED
      : aiMain?.state === 'not_connected' ? AI_NOT_CONNECTED
        : AI_FAILED;
    return { id: 'ai-named', result: 'not_checked', detail };
  }
  const label = providerLabel(main[0].provider);
  const ran = main.length;
  const named = main.filter(a => a.named).length;
  const earned = Math.round((30 * named) / ran);
  let detail;
  if (ran === 1) {
    detail = named ? `Yes. ${label} named your business.` : `No. ${label} didn't name your business.`;
  } else {
    detail = named
      ? `Yes. ${label} named your business in ${named === ran ? (ran === 2 ? 'both answers' : `all ${ran} answers`) : `${named} of ${ran} answers`}.`
      : `No. ${label} didn't name your business in any of its ${ran} answers.`; // V142, V207: plain counts everywhere
  }
  return { id: 'ai-named', result: named > 0 ? 'pass' : 'fail', detail, earned };
}

/** Website results plus the ai-named result, in the order of the CHECKS table. */
function assemble(websiteResults, ai, aiMain) {
  const all = [...websiteResults.filter(r => r.id !== 'ai-named'), aiNamedResult(ai, aiMain)];
  const order = new Map(CHECKS.map((c, i) => [c.id, i]));
  return all.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
}

/**
 * A Grade's stored results with the `ai-named` result worked out again from its stored answers by the one rule of
 * Requirement 26 (the free question's answers only), so a Grade stored while the extra questions counted shows the
 * same number as a new one. Used for every number a page shows: the report, the admin list, the lead's score and a
 * Recheck's "before" number. Nothing is written. A Grade with no stored `ai-named` result, or with no main answer at
 * all, keeps its results as they are.
 */
export function scoredResults(grade) {
  const results = Array.isArray(grade?.results) ? grade.results : [];
  const ai = Array.isArray(grade?.ai) ? grade.ai.filter(a => a && typeof a === 'object' && !Array.isArray(a)) : [];
  const hasStored = results.some(r => r && r.id === 'ai-named');
  if (!hasStored || !ai.some(a => !isSecondOpinion(a))) return results;
  return results.map(r => (r && r.id === 'ai-named' ? aiNamedResult(ai, grade.aiMain) : r));
}

/** The Score number a report shows for a Grade (the same rule as `reportPage`), or null. */
export function shownScore(grade) {
  const results = scoredResults(grade)
    .filter(r => r && typeof r === 'object' && typeof r.id === 'string');
  const stored = Number.isInteger(grade?.score?.score) ? grade.score.score : null;
  if (results.length === 0) return stored;
  try {
    const { score } = scoreGrade(results);
    return Number.isInteger(score) ? score : null;
  } catch {
    return stored;
  }
}

function scoreOf(results) {
  const { score, earned, available, failed, counted, byGroup } = scoreGrade(results);
  return { score, earned, available, failed, counted, byGroup };
}

// ---- the grader --------------------------------------------------------------------------------

/**
 * @param {{
 *   store: object, assistantProvider: object, extraAssistants?: object[], nameChecker?: object|null,
 *   aiBudget: object, safeFetcher: object, draftStore: object, notifier?: object,
 *   clock: { now(): number }, newId: () => string, config: object,
 * }} deps
 */
export function createGrader({
  store, assistantProvider, extraAssistants = [], nameChecker = null, aiBudget, safeFetcher,
  draftStore, notifier, clock, newId, config = {}, websiteBudgetMs = WEBSITE_BUDGET_MS, guard = null,
  // Injectable so tests need no real waiting: the pause before a retry and a second opinion's time limit.
  sleep = pause,
  secondOpinionTimeoutMs = Number.isInteger(config?.secondOpinionTimeoutMs) && config.secondOpinionTimeoutMs > 0
    ? config.secondOpinionTimeoutMs : SECOND_OPINION_TIMEOUT_MS,
  // The main assistant's time limit (120 seconds); injectable so a test can cut it short.
  aiTimeoutMs = AI_TIMEOUT_MS,
  // The one Google Places lookup and the one Azure Maps (Bing) search of a check; null without their keys.
  placesLookup = null, bingLookup = null,
}) {
  const grades = () => store.collection('grades');
  const leads = () => store.collection('leads');
  const nowIso = () => new Date(clock.now()).toISOString();
  const extras = Array.isArray(extraAssistants) ? extraAssistants : [];
  const live = new Map(); // Grade_Id -> running Grade, so status.json need not read the file
  const active = new Map(); // Grade_Id -> promise of the run, so one id runs once
  const secondOpinion = new Map(); // assistant name -> { fails, until }
  // At most GRADE_MAX_RUNNING checks run at once; the rest wait here, first in first out.
  const maxRunning = Number.isInteger(config.gradeMaxRunning) && config.gradeMaxRunning > 0
    ? config.gradeMaxRunning
    : DEFAULT_MAX_RUNNING;
  const waiting = []; // Grade_Ids in line
  // Grade_Ids started by this process whose run has not ended yet (from start() to the end of the run). Such a check is
  // really running, however long the clock says it took, so fair use always counts it (batch 3 X4 follow-up).
  const ours = new Set();

  // GRADE_MAIN_ASKS: 1 to 3; a missing or odd value counts as 3 (config.js has already checked a set value).
  const mainAsks = () => (Number.isInteger(config.gradeMainAsks) && config.gradeMainAsks >= 1 && config.gradeMainAsks <= 3
    ? config.gradeMainAsks
    : 3);

  const watchGuard = () => {
    try {
      guard?.watch?.();
    } catch {
      // watching the day's use must never stop a check
    }
  };

  const background = (id, label, fn) => {
    Promise.resolve().then(fn).catch(() => log(`${label}-failed id=${id}`));
  };

  async function get(id) {
    const list = await grades().read();
    return Array.isArray(list) ? list.find(g => g && g.id === id) : undefined;
  }

  // A check counts from when it started running (`startedAt`), not from when it was created, so one
  // that waited in line is not failed for the time it waited. A check still in this process's line is
  // never stale; one left over from before a restart has no place in the line and goes stale as before.
  const isStale = (grade, now) => Boolean(grade)
    && grade.status === 'running'
    && !waiting.includes(grade.id)
    && now - Date.parse(grade.startedAt || grade.createdAt) > STALE_AFTER_MS;

  // ---- reading one answer ----------------------------------------------------------------

  /** Our own reading of an answer, then Gemini's second look when a checker is on. */
  async function readAnswer(answer, input, provider) {
    const business = { name: input.name, city: input.city, state: input.state, service: input.service, website: input.website };
    const base = analyzeAnswer(answer, business);
    const plain = { named: base.named, position: base.position, total: base.total, competitors: base.competitors };
    if (!nameChecker || provider === 'mock') return plain;

    const list = listedNames(answer, business);
    const names = list.filter(e => !e.own).map(e => e.name).slice(0, MAX_NAMES_TO_CHECK);
    if (names.length === 0) return plain;

    let verdict = null;
    try {
      verdict = await nameChecker.check({
        answer, business: { name: input.name, city: input.city, state: input.state }, names,
      });
    } catch {
      verdict = null;
    }
    // Asked once: a failed or unreadable reply is not asked for again every time the answer is carried over.
    if (!verdict || !verdict.isBusiness || !verdict.sameAs) return { ...plain, tried: true };

    const dropped = new Set();
    for (const name of names) {
      const p = verdict.isBusiness.get(name);
      if (typeof p === 'number' && p < DROP_BELOW) dropped.add(name);
    }
    let added = null;
    if (!base.named) {
      for (const name of names) {
        if (dropped.has(name)) continue;
        const s = verdict.sameAs.get(name);
        // Judge fixes part 2d item 1: a name the veto rules out ("Green Hills" for "Green Hills Dental") is never added
        // back as the owner by the second look.
        // A name shorter than the owner's was already decided by our own rules (the reader said no), so it isn't
        // added either: the second look is for a name spelled a little differently, not for a shorter one.
        if (typeof s === 'number' && s >= NAMED_ABOVE && looksLikeSameName(name, business)
          && !shortNameVeto(name, business.name, business) && !isShorterName(name, business.name)) {
          added = name;
          break;
        }
      }
    }
    const kept = list.filter(e => !dropped.has(e.name));
    const at = kept.findIndex(e => e.own || e.name === added);
    return {
      named: base.named || added !== null,
      position: at === -1 ? null : at + 1,
      total: kept.length,
      competitors: kept.filter(e => !e.own && e.name !== added).map(e => e.name).slice(0, MAX_COMPETITORS),
      nameCheck: { by: nameChecker.name || 'gemini-decisions', dropped: dropped.size, addedNamed: added !== null },
      tried: true,
    };
  }

  async function buildEntry({ assistant, second, prompt, input, result, ms }) {
    const full = result.answer.trim();
    const { text, cut: wasCut } = cut(full, MAX_ANSWER_CODE_POINTS);
    const provider = typeof result.provider === 'string' && result.provider !== '' ? result.provider : assistant.name;
    const read = await readAnswer(full, input, provider);
    const entry = {
      prompt,
      provider,
      model: typeof result.model === 'string' ? result.model : '',
      webSearch: result.webSearch === true,
      answer: text,
      named: read.named,
      position: read.position,
      total: read.total,
      competitors: read.competitors,
      ms,
      at: nowIso(),
    };
    if (wasCut) entry.answerCut = true;
    if (second) entry.second = true;
    if (read.nameCheck) entry.nameCheck = read.nameCheck;
    if (read.tried) entry.nameCheckTried = true;
    const sources = safeSources(result.sources);
    if (sources.length > 0) entry.sources = sources;
    return entry;
  }

  // ---- second opinions that keep failing ---------------------------------------------------

  const isPaused = name => (secondOpinion.get(name)?.until ?? 0) > clock.now();

  function noteSecond(name, ok) {
    if (ok) {
      secondOpinion.set(name, { fails: 0, until: 0 });
      return;
    }
    const state = secondOpinion.get(name) ?? { fails: 0, until: 0 };
    state.fails += 1;
    if (state.fails >= SECOND_OPINION_FAILS) {
      state.fails = 0;
      state.until = clock.now() + SECOND_OPINION_PAUSE_MS;
    }
    secondOpinion.set(name, state);
  }

  /**
   * Ask one question of the main assistant and of each second opinion that may be asked.
   * `existing` holds answers already on the Grade (carried over or asked earlier).
   * @returns {Promise<{ entries: object[], mainState: 'ok'|'limit'|'failed'|'not_connected'|'off' }>}
   */
  async function askQuestion({ input, prompt, existing = [], onSecond, gradeId, asks = 1 }) {
    const main = assistantProvider;
    const mainName = main?.name ?? 'unknown';
    const isMock = mainName === 'mock';
    const category = mapCategory(input.service, store.getCategories()) || '';
    // An entry that is not an object (a hand-edited grades.json) is skipped, so it can never stop a check (V165).
    const have = name => (Array.isArray(existing) ? existing : []).some(a => isEntry(a) && a.prompt === prompt && a.provider === name);
    // Every counted call is followed by a look at the day's use (the heads-up emails); it never waits or throws.
    const consume = () => {
      const counted = aiBudget.consume({ kind: 'grade' }).allowed === true;
      if (counted) watchGuard();
      return counted;
    };
    // More than 12 of the Grader's calls left: the reserve that keeps the day's last calls for other owners.
    const aboveReserve = () => aiBudget.peek({ kind: 'grade' }).remaining > SECOND_OPINION_RESERVE;

    // How many times the main assistant is asked this question (Feature E). The demo assistant gives the same
    // answer to the same prompt, so it is asked once.
    const wanted = Number.isInteger(asks) && asks >= 1 ? Math.min(asks, 3) : 1;
    const planned = isMock ? 1 : wanted;

    let mainState = 'ok';
    const plans = [];
    if (!main) mainState = 'off';
    else if (have(mainName)) mainState = 'ok';
    else if (isMock && config.production === true) mainState = 'not_connected';
    else if (!isMock && !consume()) mainState = 'limit';
    else {
      // Ask 1 as today; asks 2 and up only while more than 12 calls remain, each charged when it is planned.
      plans.push({ assistant: main, second: false, ask: 1 });
      for (let k = 2; k <= planned; k += 1) {
        if (!aboveReserve() || !consume()) break;
        plans.push({ assistant: main, second: false, ask: k });
      }
    }
    const asked = plans.length;

    // Second opinions: never behind the demo assistant, never on the day's last calls,
    // and not at all for a while after three failures in a row.
    if (main && !isMock) {
      for (const extra of extras) {
        if (have(extra.name) || isPaused(extra.name)) continue;
        if (aiBudget.peek({ kind: 'grade' }).remaining <= SECOND_OPINION_RESERVE) continue;
        if (!consume()) continue;
        plans.push({ assistant: extra, second: true });
      }
    }

    // One retry after a 429 (rate limited) or 529 (overloaded): wait what the provider asks (at most 20
    // seconds, 5 when it says nothing), inside the same deadline. The retry is not charged again.
    const askWithRetry = async (plan, signal) => {
      const { assistant, second } = plan;
      // A resend inside an ask (the reply paused mid-search) is one more paid call. Ask 1 keeps today's rule;
      // asks 2 and up resend only while more than 12 calls remain, and when the resend is refused the ask is
      // marked so its paused preamble is dropped rather than scored as "not named".
      const consumeExtra = (plan.ask ?? 1) <= 1
        ? consume
        : () => {
          if (aboveReserve() && consume()) return true;
          plan.resendRefused = true;
          return false;
        };
      const ask = () => assistant.ask({
        prompt,
        signal,
        category,
        businessName: input.name,
        ...(second ? {} : { consumeExtra }),
      });
      try {
        return await ask();
      } catch (err) {
        if (!isBusy(err)) throw err;
        const seconds = Number.isFinite(err.retryAfterSeconds) ? err.retryAfterSeconds : RETRY_DEFAULT_SECONDS;
        log(`ai-retry provider=${assistant.name} status=${err.status}`);
        // Claude may be asked to wait up to 20 seconds; a second opinion never waits more than 5.
        const top = second ? SECOND_RETRY_MAX_SECONDS : RETRY_MAX_SECONDS;
        await sleep(Math.min(Math.max(seconds, 0), top) * 1000, signal);
        return ask();
      }
    };

    const run = async plan => {
      const { assistant, second } = plan;
      const started = clock.now();
      try {
        const raw = await withDeadline(
          signal => askWithRetry(plan, signal),
          second ? secondOpinionTimeoutMs : aiTimeoutMs,
        );
        // An ask (2 and up) whose resend was refused counts as not run: nothing is kept from it.
        if (!second && plan.resendRefused) {
          log('ai-ask-dropped reason=resend-refused');
          return { entry: null, second, name: assistant.name, dropped: true };
        }
        const result = typeof raw === 'string' ? { answer: raw } : raw;
        if (!result || typeof result.answer !== 'string' || result.answer.trim() === '') throw coded('unparseable');
        const entry = await buildEntry({
          assistant, second, prompt, input, result, ms: Math.max(0, clock.now() - started),
        });
        // Which ask this was, only when more than one was planned (one ask stays exactly as before).
        if (!second && planned > 1) entry.ask = plan.ask;
        if (second) noteSecond(assistant.name, true);
        return { entry, second, name: assistant.name };
      } catch (err) {
        // A call that ended in 429 or 529 was never served: give it back to the daily allowance.
        const busy = isBusy(err);
        if (busy && typeof aiBudget.refund === 'function') aiBudget.refund({ kind: 'grade' });
        log(second
          ? `second-ai-failed provider=${assistant.name} code=${codeOf(err)}${busy ? ' busy' : ''}`
          : `ai-failed code=${codeOf(err)}${busy ? ' busy' : ''}`);
        if (second) noteSecond(assistant.name, false);
        return { entry: null, second, name: assistant.name, timedOut: err?.code === 'timeout' };
      }
    };

    // Second opinions run at the same time as the main answer, but nothing waits for them: each one is
    // handed to `onSecond` when it ends (or when its 45 seconds are up). Without `onSecond` they are awaited.
    const mainPlans = plans.filter(p => !p.second);
    // Remember which second opinions are still answering, so an open report can say so and refresh.
    for (const plan of plans) if (plan.second && gradeId) trackSecond(gradeId, plan.assistant.name, true);
    const secondRuns = plans.filter(p => p.second).map(async plan => {
      const outcome = await run(plan);
      if (typeof onSecond === 'function') {
        try {
          await onSecond({ entry: outcome.entry, name: outcome.name, timedOut: outcome.timedOut === true, prompt });
        } catch {
          log(`second-save-failed provider=${plan.assistant.name}`);
        }
      }
      if (gradeId) trackSecond(gradeId, plan.assistant.name, false); // after it is saved
      return outcome;
    });
    secondRuns.forEach(p => p.catch(() => {}));

    // All planned asks start together, each with its own deadline and its own retry.
    const mainOutcomes = await Promise.all(mainPlans.map(plan => run(plan)));
    const entries = mainOutcomes.filter(o => o.entry).map(o => o.entry);
    if (mainPlans.length > 0 && entries.length === 0) mainState = 'failed';
    if (typeof onSecond !== 'function') {
      for (const o of await Promise.all(secondRuns)) if (o.entry) entries.push(o.entry);
    }
    return { entries, mainState, planned, asked };
  }

  // Grade_Id -> (assistant name -> how many of its answers are still coming). Counted per answer, so a
  // provider stays listed until every one of its pending answers has arrived or run out of time.
  const pendingSeconds = new Map();

  function trackSecond(id, name, on) {
    const counts = pendingSeconds.get(id) ?? new Map();
    const next = (counts.get(name) ?? 0) + (on ? 1 : -1);
    if (next > 0) counts.set(name, next);
    else counts.delete(name);
    if (counts.size > 0) pendingSeconds.set(id, counts);
    else pendingSeconds.delete(id);
  }

  /** Assistant names (such as 'chatgpt') of second opinions for this Grade that have not all answered yet. */
  const secondPending = id => [...(pendingSeconds.get(id)?.keys() ?? [])];

  /** Add a second opinion that arrived after the report was written (or note that it ran out of time). */
  async function saveLateSecond(id, { entry, name, timedOut, prompt }) {
    if (!entry && !timedOut) return;
    await grades().update(list => {
      const g = list.find(x => x && x.id === id);
      if (!g) return;
      if (entry) {
        const stored = Array.isArray(g.ai) ? g.ai : [];
        if (!stored.some(a => isEntry(a) && a.prompt === entry.prompt && a.provider === entry.provider)) g.ai = [...stored, entry];
      } else {
        const missed = Array.isArray(g.secondMissed) ? g.secondMissed : [];
        if (!missed.some(m => m.prompt === prompt && m.provider === name)) g.secondMissed = [...missed, { provider: name, prompt }];
      }
    });
  }

  // ---- the website steps ----------------------------------------------------------------------------

  /**
   * Fetch and read the home page, robots.txt and llms.txt, then run the website Checks.
   * `step(index, state, finding, ms)` is told about each step as it ends.
   */
  async function readWebsite(input, step) {
    const budget = startBudget(websiteBudgetMs);
    try {
      return await readWebsiteWithin(input, step, budget);
    } finally {
      budget.stop();
    }
  }

  /**
   * The website steps share one deadline (30 seconds). A fetch still running at the limit is
   * given up on and its step is recorded as failed; later steps are skipped. Nothing here
   * writes a step after the limit except the flow itself, in order, so a late fetch that
   * finishes on its own is ignored.
   */
  async function readWebsiteWithin(input, step, budget) {
    const nothing = { facts: null, found: foundFromFacts(null, input, typedWebsite(input)), results: null, homeOk: false };
    if (!input.website) {
      await step(0, 'skipped', 'No website given', 0);
      await step(1, 'skipped', 'No website given', 0);
      await step(2, 'skipped', 'No website given', 0);
      return { ...nothing, results: runWebsiteChecks({ facts: null, robots: null, llms: null, input }) };
    }

    let home = null;
    let failure;
    let t = clock.now();
    // "Website is reachable" (high-tech-look 12.1), from this same request: no extra call.
    let alive = { reached: false, https: /^https:/i.test(String(input.website ?? '')) };
    // Judge fixes part 1 item 3: the page the owner typed (mrrooter.com/nashville/) is read for the page-level checks.
    // It is always on the typed host, goes through the same safe fetcher with the same redirect rules as the home page,
    // and when it doesn't load as an HTML page (404, a redirect loop, a blocked redirect, not HTML) the home page is
    // read instead, exactly as before. The host files (robots.txt, llms.txt, the sitemap) stay at the host root.
    const page = typedPage(input);
    let pageRes = null;
    // Judge fixes part 2d item 5: a typed page that redirects to the root is a root check (this answer is the root's).
    let rootRes = null;
    if (page) {
      try {
        const res = await within(budget, safeFetcher.fetchText(page, { strictSize: true }));
        // Judge fixes part 1b item 3: a typed page whose final address is on another host (www. and the bare name are
        // the same host) counts as "didn't load", so the host-level checks never move to that other host.
        const sameHost = hostKey(res?.finalUrl || page) === hostKey(input.website);
        if (res && sameHost && res.status >= 200 && res.status < 300 && looksLikeHtml(res)) {
          // Part 2d item 5: inside the host, the typed page itself was read; the root means a root check; any other
          // page counts as "didn't load", and the root is read below.
          const finalKey = samePageKey(res.finalUrl || page);
          if (finalKey === samePageKey(page)) pageRes = res;
          else if (finalKey === '') rootRes = res;
        }
      } catch {
        pageRes = null; // the home page is read below
      }
    }
    try {
      const res = pageRes ?? rootRes ?? await within(budget, safeFetcher.fetchText(input.website, { strictSize: true }));
      alive = {
        reached: true,
        https: /^https:/i.test(String(res.finalUrl ?? input.website ?? '')),
        certValidTo: typeof res.certValidTo === 'string' ? res.certValidTo : null,
      };
      if (res.status < 200 || res.status >= 300 || !looksLikeHtml(res)) failure = HOME_UNREADABLE;
      else home = res;
    } catch (err) {
      failure = failureFor(err);
      if (err?.dns === 'not_found') alive.dnsNotFound = true;
      if (err?.dns === 'www_only') alive.wwwOnly = true;
      if (err?.tls === 'expired') alive.certExpired = true;
    }
    await step(0, home ? 'done' : 'failed', home ? 'Reached your website' : (failure ?? WEBSITE_UNREACHED), clock.now() - t);

    let facts = null;
    t = clock.now();
    if (home) {
      try {
        facts = readPageFacts(home.text);
        const n = facts.h1s.length;
        await step(1, 'done', `Found ${n} main headline${n === 1 ? '' : 's'}`, clock.now() - t);
      } catch {
        failure = HOME_UNREADABLE;
        await step(1, 'failed', HOME_UNREADABLE, clock.now() - t);
      }
    } else {
      await step(1, 'skipped', 'Nothing to read', 0);
    }

    // robots.txt and llms.txt are read even when the home page could not be (a bot challenge on
    // the home page says nothing about whether AI assistants are let in).
    let robots = null;
    let llms = null;
    let sitemap = null;
    let tooSlow = false;
    t = clock.now();
    if (budget.expired) {
      tooSlow = true;
    } else {
      // Judge fixes part 1b item 3: when the typed page was read, the host files start from the typed host's root.
      const base = pageRes || rootRes ? input.website : (home?.finalUrl || input.website);
      const fetchOne = async path => {
        const res = await safeFetcher.fetchText(new URL(path, base).href);
        return { status: res.status, text: res.text, contentType: res.contentType };
      };
      try {
        [robots, llms] = await within(budget, Promise.all([
          fetchOne('/robots.txt').catch(() => ({ status: 0 })),
          fetchOne('/llms.txt').catch(() => null),
        ]));
      } catch {
        tooSlow = true; // the shared deadline passed; both files count as not checked
        robots = null;
        llms = null;
      }
      // The sitemap (Requirement 3.9): the first Sitemap: line of the robots.txt just read, else /sitemap.xml, asked for
      // once, through the same safe fetcher with the same size limit, timeout and shared deadline as llms.txt. The
      // answer is only saved for the health map; it does not change the Checks or the score.
      if (!tooSlow) {
        const target = sitemapAddress(robots?.text, base);
        if (target) {
          try {
            const res = await within(budget, safeFetcher.fetchText(target));
            sitemap = { status: res.status, text: res.text, contentType: res.contentType, url: target };
          } catch {
            sitemap = { error: true, url: target };
          }
        }
      }
    }
    if (tooSlow && failure === undefined) failure = TOO_SLOW;
    const results = runWebsiteChecks({ facts, robots, llms, input, failure });
    const bots = results.find(r => r.id === 'ai-bots-allowed');
    if (tooSlow) {
      await step(2, 'failed', TOO_SLOW, clock.now() - t);
    } else if (bots && bots.result !== 'not_checked') {
      const blocked = bots.blocked ?? [];
      await step(2, 'done', blocked.length
        ? `${blocked.length} AI assistant${blocked.length === 1 ? ' is' : 's are'} turned away`
        : 'No AI assistants are turned away', clock.now() - t);
    } else {
      await step(2, 'failed', bots?.detail ?? "We couldn't read your robots.txt file.", clock.now() - t);
    }

    // Part 1b item 4, part 2d item 5: the stored website is the address that was read: the typed page when it loaded,
    // the root when the root was read instead, and the typed page when nothing could be read at all.
    const readAddress = pageRes ? page : (home ? input.website : typedWebsite(input));
    return { facts, found: foundFromFacts(facts, input, readAddress, Boolean(pageRes)), results, robots, sitemap, alive, homeOk: Boolean(home && facts), pageRead: Boolean(pageRes) };
  }

  // ---- the health map's signals (high-tech-look Requirements 3 and 7) -------------------------------------------------

  /**
   * The one Google lookup and the one Bing search of a check. Each counts as one paid call toward the daily limit, and
   * is skipped without its key. A lookup that fails or times out gives a result that says so; it never stops the check.
   */
  async function lookupProfiles(input) {
    const query = { name: input.name, city: input.city, state: input.state, website: input.website || undefined };
    const one = async (client, counter) => {
      if (!client) return { status: 'off' };
      // Like a second opinion, a lookup never uses the day's last calls: they stay for the AI question of a new check.
      if (aiBudget.peek({ kind: 'grade' }).remaining <= SECOND_OPINION_RESERVE) return { status: 'limit', reason: LOOKUP_RESERVE_REASON };
      if (aiBudget.consume({ kind: 'grade' }).allowed !== true) return { status: 'limit', reason: LOOKUP_LIMIT_REASON };
      watchGuard();
      let result;
      try {
        result = await client.lookup(query);
      } catch {
        // Reader review R13: say which one, with the lookups' own sentences.
        result = { status: 'error', reason: counter === 'places' ? PLACES_ERROR_REASON : BING_ERROR_REASON };
      }
      // A daily ok / error count per lookup for the admin page (no key, no body, no typed input), so a day when
      // every lookup fails shows up instead of every check quietly reading "Not checked".
      noteLookup(counter, result);
      return result;
    };
    const [places, bing] = await Promise.all([one(placesLookup, 'places'), one(bingLookup, 'bing')]);
    return { places, bing };
  }

  /** Count one lookup's outcome: an answer (found, not found or unsure) is ok; a failure or timeout is an error. */
  function noteLookup(counter, result) {
    try {
      const status = result?.status;
      if (['found', 'not_found', 'unsure'].includes(status)) aiBudget.note?.(`${counter}Ok`);
      else if (status === 'error' || !status) aiBudget.note?.(`${counter}Error`);
    } catch { /* a count that fails never stops the check */ }
  }

  // ---- lookup results kept in memory only (review S5) ----------------------------------------------------------------

  const recentLookups = new Map(); // Grade id -> { looked, at (ms) }

  function keepLookups(id, looked) {
    recentLookups.delete(id);
    // Drop the ones older than 30 days (review U4). The map is in time order (each entry is deleted and set again),
    // so the scan stops at the first one that is still fresh.
    for (const [key, v] of recentLookups) {
      if (clock.now() - v.at > LOOKUP_KEEP_MS) recentLookups.delete(key);
      else break;
    }
    recentLookups.set(id, { looked, at: clock.now() });
    while (recentLookups.size > LOOKUP_KEEP_MAX) recentLookups.delete(recentLookups.keys().next().value);
  }

  /**
   * The lookups a recheck may compare with: the ones kept in memory when they are no older than LOOKUP_KEEP_MS.
   * Otherwise no new lookup is made; the Google and Bing signals say why they were not checked.
   */
  function lookupsForRecheck(g) {
    const kept = recentLookups.get(g.id);
    if (kept && clock.now() - kept.at <= LOOKUP_KEEP_MS) return kept.looked;
    if (kept) recentLookups.delete(g.id);
    // A lookup that is off here (no key) would not look on a new check either, so it says it is off (review T6).
    // Otherwise: a Grade from before these lookups existed has no lookup time; one made since then has one.
    const old = !g.profilesAt && !g.profiles;
    const offOr = (client, reason) => (client ? { status: 'off', reason } : { status: 'off' });
    return {
      places: offOr(placesLookup, old ? OLD_REPORT_REASON : STALE_GOOGLE_REASON),
      bing: offOr(bingLookup, old ? OLD_REPORT_REASON : STALE_BING_REASON),
    };
  }

  /**
   * Grades saved by the first build of the health map kept the raw lookup results (`profiles`). They are removed,
   * once per process, the first time a check starts or a recheck runs. Only the derived signals stay.
   */
  let profilesPurged = null;
  function purgeStoredProfiles() {
    if (!profilesPurged) {
      profilesPurged = (async () => {
        // Also the Google and Bing values that signals saved before review T3 still hold.
        const hasGoogleValues = s => Boolean(s) && JSON.stringify(withoutGoogleValues(s)) !== JSON.stringify(s);
        const stale = g => g && typeof g === 'object' && ('profiles' in g || hasGoogleValues(g.signals));
        const list = await grades().read();
        if (!Array.isArray(list) || !list.some(stale)) return;
        await grades().update(all => {
          for (const g of all) {
            if (!stale(g)) continue;
            if ('profiles' in g) {
              if (!g.profilesAt) g.profilesAt = g.finishedAt ?? null;
              delete g.profiles;
            }
            if (g.signals) g.signals = withoutGoogleValues(g.signals);
          }
        });
      })().catch(() => { log('profiles-purge-failed'); profilesPurged = null; });
    }
    return profilesPurged;
  }

  /** The published listing for this business, if one clearly is it (same name and city, same state when both have one). */
  function listingInfoFor(input) {
    const info = { state: 'none', listing: null, verified: false, founder: null, foundersOpen: false };
    try {
      if (typeof store.getFoundersStatus === 'function') info.foundersOpen = store.getFoundersStatus()?.open === true;
      const all = typeof store.searchListings === 'function' ? store.searchListings({ city: input.city }) : [];
      const state = String(input.state ?? '').toUpperCase();
      let matches = (Array.isArray(all) ? all : []).filter(l => l && typeof l === 'object'
        && (!state || !l.state || String(l.state).toUpperCase() === state)
        && ['match', 'close'].includes(compareNames(l.name, input.name)));
      if (matches.length > 1) {
        // A shared host (a Facebook page, a wixsite.com site) never picks the listing (review T1).
        const byDomain = matches.filter(l => sameSite(input.website, l.website));
        if (byDomain.length === 1) matches = byDomain;
        else {
          const exact = matches.filter(l => compareNames(l.name, input.name) === 'match');
          matches = exact.length === 1 ? exact : matches;
        }
      }
      if (matches.length > 1) return { ...info, state: 'unsure' };
      if (matches.length === 1) {
        const l = matches[0];
        const trust = typeof store.getTrustStatus === 'function' ? store.getTrustStatus(l) : undefined;
        const founder = typeof store.getFounder === 'function' ? store.getFounder(l.id) : undefined;
        return {
          ...info,
          state: 'listed',
          listing: { id: l.id, name: l.name, phone: l.phone ?? '', address: l.address ?? '', website: l.website ?? '' },
          verified: trust?.verified === true,
          founder: founder ? { number: founder.number } : null,
        };
      }
    } catch { /* a listing that cannot be read is "not listed" here, never a crash */ }
    return info;
  }

  /**
   * The health map's saved signals for one Grade, or null if they could not be worked out. Never throws. No value read
   * from Google or Bing is in them (review T3); those stay only in the lookups kept in memory for at most 30 days.
   */
  function signalsFor(input, web, looked) {
    try {
      return withoutGoogleValues(buildSignals({
        input,
        facts: web?.facts ?? null,
        found: web?.found ?? {},
        robots: web?.robots ?? null,
        sitemap: web?.sitemap ?? null,
        alive: web?.alive ?? null,
        places: looked?.places ?? null,
        bing: looked?.bing ?? null,
        listingInfo: listingInfoFor(input),
        websiteHours: hoursToObject(web?.found?.hours),
        now: clock.now(),
      }));
    } catch {
      return null;
    }
  }

  // ---- steps on the stored Grade ------------------------------------------------------------------------

  async function recordStep(id, input, index, state, finding, ms) {
    const name = stepNames(input)[index];
    const step = { name, state, ms: Math.max(0, Math.round(ms)), finding };
    const order = new Map(stepNames(input).map((n, i) => [n, i]));
    const merge = steps => [...steps.filter(s => s.name !== name), step]
      .sort((a, b) => (order.get(a.name) ?? 9) - (order.get(b.name) ?? 9));
    const snapshot = live.get(id);
    if (snapshot) snapshot.steps = merge(snapshot.steps);
    await grades().update(list => {
      const g = list.find(x => x && x.id === id);
      if (g) g.steps = merge(Array.isArray(g.steps) ? g.steps : []);
    });
  }

  // ---- running a Grade --------------------------------------------------------------------------------------

  async function run(id) {
    const grade = await get(id);
    if (!grade || grade.status !== 'running') return;
    const { input } = grade;
    await purgeStoredProfiles();
    // The stale clock starts here, when the check really begins (it may have waited in line before this).
    const startedAt = nowIso();
    live.set(id, { ...structuredClone(grade), startedAt });
    await grades().update(list => {
      const g = list.find(x => x && x.id === id);
      if (g) g.startedAt = startedAt;
    });
    const step = (index, state, finding, ms) => recordStep(id, input, index, state, finding, ms);

    const website = readWebsite(input, step).catch(() => {
      log(`website-failed id=${id}`);
      // Part 2d item 5: nothing was read, so the stored website is the typed page, as before part 1b.
      return { facts: null, found: foundFromFacts(null, input, typedWebsite(input)), results: runWebsiteChecks({ facts: null, robots: null, llms: null, input, failure: undefined }), homeOk: false };
    });

    // Carried answers are read again by Gemini here, in the background and all at once, so
    // POST /grade never waits on it.
    // The one Google lookup and the one Bing search, in parallel with the rest, each cut off after 5 seconds.
    const profiles = lookupProfiles(input).catch(() => ({
      places: { status: 'error', reason: "We couldn't reach Google this time." },
      bing: { status: 'error', reason: "We couldn't reach Bing this time." },
    }));
    const carried = rereadCarried(grade.ai, input).catch(() => grade.ai);

    // Second opinions never hold the report up: the ones that end before the report is written go in
    // with it; the rest are added to the stored Grade when they arrive (or noted as out of time).
    const late = { done: false, entries: [], missed: [] };
    const onSecond = async ({ entry, name, timedOut, prompt }) => {
      if (late.done) {
        await saveLateSecond(id, { entry, name, timedOut, prompt });
      } else if (entry) {
        late.entries.push(entry);
      } else if (timedOut) {
        late.missed.push({ provider: name, prompt });
      }
    };

    const aiBranch = (async () => {
      const t = clock.now();
      const prompt = freeQuestion(input);
      let outcome;
      try {
        // The free question is asked GRADE_MAIN_ASKS times (1 to 3; a missing value counts as 3).
        outcome = await askQuestion({ input, prompt, existing: grade.ai, onSecond, gradeId: id, asks: mainAsks() });
      } catch {
        log(`ai-step-failed id=${id}`);
        outcome = { entries: [], mainState: 'failed', planned: 1, asked: 0 };
      }
      const ai = [...(await carried), ...outcome.entries].filter(isEntry);
      const main = ai.filter(a => !isSecondOpinion(a) && a.prompt === prompt);
      const reused = outcome.entries.length === 0 && main.length > 0;
      let state = 'done';
      let finding;
      let cut = null;
      if (outcome.mainState === 'limit' || outcome.mainState === 'not_connected' || outcome.mainState === 'off') {
        state = 'skipped';
        finding = outcome.mainState === 'limit' ? AI_LIMIT_REACHED : AI_NOT_CONNECTED;
      } else if (outcome.mainState === 'failed') {
        state = 'failed';
        finding = "AI didn't answer this time";
      } else if (reused) {
        // One carried answer keeps today's sentence; more than one says so (V103).
        finding = main.length > 1
          ? `Used ${providerLabel(main[0].provider)}'s answers from earlier this week.`
          : 'Used an answer from earlier this week';
      } else if (outcome.planned > 1) {
        // More than one ask planned: say how many were asked and how many answered, and when the allowance cut it short.
        const label = providerLabel(assistantProvider?.name);
        const answered = outcome.entries.filter(e => !isSecondOpinion(e)).length;
        const times = n => `${n} ${n === 1 ? 'time' : 'times'}`;
        const answers = n => `${n} ${n === 1 ? 'answer' : 'answers'}`;
        finding = outcome.asked < outcome.planned
          ? `Asked ${label} ${times(outcome.asked)}, not ${outcome.planned}, because we reached today's limit. Got ${answers(answered)}.`
          : `Asked ${label} ${times(outcome.asked)} and got ${answers(answered)}.`;
        // The report's hint says how many were planned and how many the limit allowed (V107).
        if (outcome.asked < outcome.planned) cut = { planned: outcome.planned, asked: outcome.asked };
      } else {
        const first = main[0];
        // Part 2c item 5: the same number the report prints under the answer (`listedCount`), not the raw list.
        const n = first && first.total > 0 ? listedCount(first, input) : 0;
        finding = n > 0
          ? `${providerLabel(first.provider)} listed ${n} business${n === 1 ? '' : 'es'}`
          : 'Read the AI answer';
      }
      await step(3, state, finding, clock.now() - t);
      return { ai, mainState: outcome.mainState, cut };
    })();

    const [web, aiOut, looked] = await Promise.all([website, aiBranch, profiles]);
    const lookedAt = nowIso();
    keepLookups(id, looked);
    const signals = signalsFor(input, web, looked);

    const t = clock.now();
    await step(4, 'done', 'Your free listing is ready to claim', clock.now() - t);

    const aiMain = {
      provider: assistantProvider?.name ?? 'unknown',
      label: providerLabel(assistantProvider?.name),
      state: aiOut.mainState,
      // Only when today's limit cut the asks short; every other Grade is stored as before.
      ...(aiOut.cut ? { asks: aiOut.cut } : {}),
    };
    const results = assemble(web.results, aiOut.ai, aiMain);
    const score = scoreOf(results);
    await grades().update(list => {
      // From here on a second opinion that arrives is saved on its own (see onSecond).
      late.done = true;
      const g = list.find(x => x && x.id === id);
      if (!g) return;
      g.status = 'done';
      g.finishedAt = nowIso();
      g.facts = storedFacts(web.facts, web.found);
      g.found = web.found;
      // Only the health map's signals worked out from the Google and Bing lookups are saved, with the time of the
      // lookups. The lookup results themselves are never saved (review S5); they stay in memory for at most 30 days so
      // a recheck can compare again. Neither changes the score.
      delete g.profiles;
      g.profilesAt = lookedAt;
      g.signals = signals;
      const has = new Set(aiOut.ai.map(a => `${a.prompt}|${a.provider}`));
      g.ai = [...aiOut.ai, ...late.entries.filter(a => !has.has(`${a.prompt}|${a.provider}`))];
      if (late.missed.length > 0) g.secondMissed = late.missed;
      g.aiMain = aiMain;
      g.results = results;
      g.score = score;
    });
    live.delete(id);
  }

  function startRun(id) {
    if (active.has(id)) return;
    const p = run(id)
      .catch(async () => {
        log(`run-failed id=${id}`);
        live.delete(id);
        await grades().update(list => {
          const g = list.find(x => x && x.id === id);
          if (g && g.status === 'running') g.status = 'failed';
        }).catch(() => {});
      })
      .finally(() => {
        active.delete(id);
        ours.delete(id);
        startWaiting(); // a place is free: the next check in line starts
      });
    active.set(id, p);
  }

  /** Start checks from the line, first in first out, while fewer than `maxRunning` are running. */
  function startWaiting() {
    while (waiting.length > 0 && active.size < maxRunning) startRun(waiting.shift());
  }

  /**
   * A new Grade starts now, or waits in line when `maxRunning` checks are already running. A waiting
   * Grade is shown as "in line" from memory only (like a running one), so a restart clears the line
   * the same way it clears running checks.
   */
  function enqueue(id, grade) {
    if (active.has(id) || waiting.includes(id)) return;
    if (active.size < maxRunning && waiting.length === 0) {
      startRun(id);
      return;
    }
    waiting.push(id);
    startWaiting();
    if (grade && waiting.includes(id)) live.set(id, { ...structuredClone(grade), queued: true });
  }

  // ---- starting a Grade -----------------------------------------------------------------------------------------

  /** Answers from a Grade of the same business in the last 7 days, for assistants that are still switched on. */
  async function reusableAnswers(key, input) {
    const list = await grades().read();
    if (!Array.isArray(list)) return [];
    const names = new Set([assistantProvider?.name, ...extras.map(e => e.name)]);
    // Only answers to this Grade's own questions, word for word: an answer to a differently worded question
    // would be counted beside the new asks and stop Claude being asked again.
    const prompts = input ? new Set([freeQuestion(input), ...extraQuestions(input)]) : null;
    const cutoff = clock.now() - REUSE_WINDOW_MS;
    const earlier = list
      .filter(g => g && g.status === 'done' && g.key === key && Array.isArray(g.ai) && g.ai.length > 0
        && Date.parse(g.createdAt) >= cutoff)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (!earlier) return [];
    const copies = [];
    for (const a of earlier.ai) {
      if (!isEntry(a)) continue;
      if (!names.has(a.provider)) continue;
      if (prompts && !prompts.has(a.prompt)) continue;
      copies.push({ ...structuredClone(a), reusedFrom: a.reusedFrom || a.at });
    }
    return copies;
  }

  /**
   * Carried answers are read again, all at once, when Gemini's name check is on now and has not
   * been asked about them before. An answer that was cut short is never read again (a late
   * mention could be lost), and one that was already asked about is not asked about again, even
   * when that check failed.
   */
  function rereadCarried(rawEntries, input) {
    // Only real entries are read again; anything else in a stored list is left out (V165).
    const entries = (Array.isArray(rawEntries) ? rawEntries : []).filter(isEntry);
    if (!nameChecker) return Promise.resolve(entries);
    return Promise.all(entries.map(async a => {
      // An answer stored at the 4,000-character cap was cut even if an older Grade did not say so.
      const cutShort = a.answerCut || Array.from(String(a.answer ?? '')).length >= MAX_ANSWER_CODE_POINTS;
      if (cutShort || a.nameCheck || a.nameCheckTried || a.provider === 'mock') return a;
      const read = await readAnswer(a.answer, input, a.provider);
      const next = { ...a };
      // A re-read may add a mention, never take one away: if the earlier read found the business and this
      // one did not, keep the earlier result.
      if (!(a.named && !read.named)) {
        Object.assign(next, {
          named: read.named, position: read.position, total: read.total, competitors: read.competitors,
        });
      }
      if (read.nameCheck) next.nameCheck = read.nameCheck;
      if (read.tried) next.nameCheckTried = true;
      return next;
    }));
  }

  /**
   * Start a Grade. `rawInput` is the posted form; it is cleaned again here.
   * @returns {Promise<string>} the Grade_Id
   */
  /**
   * Fair use (high-tech-look Requirement 11): the newest check with AI of the same business in the last
   * GRADE_AI_REPEAT_DAYS days (default 7; 0 turns the rule off), or null when a new one may run. A check still
   * running counts. A Verified listing's own business is never limited (11.4). The admin is let through by the route.
   * @returns {Promise<{ gradeId: string, checkedAt: string, againAt: string } | null>}
   */
  async function repeatCheck(rawInput) {
    const days = Number.isInteger(config.gradeAiRepeatDays) ? config.gradeAiRepeatDays : 7;
    if (days <= 0) return null;
    const checked = normalizeGradeInput(rawInput);
    if (!checked.ok) return null;
    const { input } = checked;
    // 11.4, batch 3 X3: only the Verified listing's own business: the same name exactly, and the same website (a shared
    // host never counts), or no website on either.
    const info = listingInfoFor(input);
    if (info.state === 'listed' && info.verified === true && compareNames(info.listing.name, input.name) === 'match') {
      const own = info.listing.website ? sameSite(input.website, info.listing.website) : !input.website;
      if (own) return null;
    }
    const list = await grades().read();
    if (!Array.isArray(list)) return null;
    const windowMs = days * 24 * 60 * 60 * 1000;
    const cutoff = clock.now() - windowMs;
    // X4: a check cut off by a restart (stale) asked nothing. One this process is still running always counts, so a
    // slow check is never mistaken for a stopped one. X6: the admin's own checks never limit anyone.
    // Judge fixes part 1 item 6: only a check that finished ("done") with an AI answer to the scored question counts
    // as checked recently, or one really running now. A failed check, or a "running" one cut off by a restart (stale),
    // never blocks a new one, even when it got an answer before it stopped.
    const askedAi = g => (g.status === 'running'
      ? (ours.has(g.id) || active.has(g.id) || !isStale(g, clock.now()))
      : g.status === 'done' && freeAnswersOf(Array.isArray(g.ai) ? g.ai : []).some(a => !a.reusedFrom));
    const earlier = list
      .filter(g => g && typeof g === 'object' && ['running', 'done'].includes(g.status) && g.byAdmin !== true
        && Date.parse(g.createdAt) >= cutoff && sameBusinessInput(inputAsChecked(g), input) && (g.input?.about ?? '') === (input.about ?? '') && askedAi(g))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (!earlier) return null;
    const at = Date.parse(earlier.createdAt);
    return { gradeId: earlier.id, checkedAt: new Date(at).toISOString(), againAt: new Date(at + windowMs).toISOString() };
  }

  async function start(rawInput, { byAdmin = false } = {}) {
    const checked = normalizeGradeInput(rawInput);
    if (!checked.ok) throw new TypeError('Invalid grade input');
    const { input } = checked;
    const key = reuseKey(input);
    const copies = await reusableAnswers(key, input);
    const id = newId();
    const created = {
      id,
      status: 'running',
      input,
      key,
      createdAt: nowIso(),
      finishedAt: null,
      steps: [],
      facts: null,
      found: null,
      results: [],
      ai: copies,
      aiMain: null,
      score: null,
      previousScore: null,
      draftId: null,
      draftIds: [],
      recheckedAt: null,
      recheckRunning: false,
      recheckFailedAt: null,
      extraAiStartedAt: null,
      // X6: a check the admin ran is marked, so it never limits the real owner (fair use, Requirement 11).
      ...(byAdmin === true ? { byAdmin: true } : {}),
    };
    ours.add(id);
    await grades().append(created);
    if (typeof store.pruneExpired === 'function') {
      await store.pruneExpired({ quotes: false, drafts: false, grades: true, leads: true })
        .catch(() => log(`prune-failed id=${id}`));
    }
    queueMicrotask(() => enqueue(id, created));
    return id;
  }

  // ---- the extra AI questions ------------------------------------------------------------------------------------------

  async function runExtraQuestions(id) {
    try {
      for (const prompt of extraQuestions((await get(id)).input)) {
        const grade = await get(id);
        if (!grade) return;
        // Second opinions are saved as they arrive; only the main answer is waited for.
        const { entries, mainState } = await askQuestion({
          input: grade.input, prompt, existing: grade.ai, onSecond: details => saveLateSecond(id, details), gradeId: id,
        });
        if (entries.length > 0) {
          await grades().update(list => {
            const g = list.find(x => x && x.id === id);
            if (!g) return;
            // Flagged, so nothing ever mistakes an extra-question answer for the free question's (Requirement 26).
            // They are shown in the full report and never counted, so the score is the same before and after.
            g.ai = [...(Array.isArray(g.ai) ? g.ai : []), ...entries.map(e => ({ ...e, extra: true }))];
            g.results = assemble(g.results, g.ai, g.aiMain);
            g.score = scoreOf(g.results);
          });
        }
        // The main assistant failed: do not spend more paid calls on the next question.
        if (mainState === 'failed') break;
      }
    } finally {
      // The run is over, whether it asked everything or stopped early: the report stops saying "still being
      // answered" and, if fewer questions were answered than asked, says so (V243).
      await grades().update(list => {
        const g = list.find(x => x && x.id === id);
        if (g) g.extraAiDoneAt = nowIso();
      });
    }
  }

  /**
   * Start the two extra questions once for a Grade. Reading first means a repeat call
   * writes nothing.
   * @returns {Promise<boolean>} true when this call started them
   */
  async function startExtraQuestions(id) {
    const grade = await get(id);
    // The extra questions run even when the free question failed. They are not asked when the free question hit the
    // daily limit (they can no longer count toward the score, so they would only spend paid calls; V162), nor when
    // the assistant is not connected. A repeat call writes nothing, so a report viewed again asks nothing either.
    const state = grade?.aiMain?.state;
    if (!grade || grade.status !== 'done' || grade.extraAiStartedAt || state === 'not_connected' || state === 'off' || state === 'limit') return false;
    let started = false;
    await grades().update(list => {
      const g = list.find(x => x && x.id === id);
      if (g && !g.extraAiStartedAt) {
        g.extraAiStartedAt = nowIso();
        started = true;
      }
    });
    if (started) background(id, 'extra-ai', () => runExtraQuestions(id));
    return started;
  }

  // ---- leads ---------------------------------------------------------------------------------------------------------------

  /**
   * Store a Lead, tell the site owner, and start the two extra AI questions.
   * @param {string} id the Grade_Id
   * @param {{ name: string, email: string, phone: string, okToContact: boolean }} lead already checked
   * @returns {Promise<object|null>} the stored Lead, or null when the Grade does not exist
   */
  async function unlock(id, lead) {
    const grade = await get(id);
    if (!grade) return null;
    const stored = {
      id: randomBytes(12).toString('base64url'),
      gradeId: id,
      business: grade.input.name,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      okToContact: lead.okToContact === true,
      // The score the report shows: worked out from the stored results with the current points, so an old
      // Grade's lead (and the lead email) agree with its report. With no results, the stored number stays.
      score: shownScore(grade),
      createdAt: nowIso(),
    };
    await leads().append(stored);

    // The owner is answered at once; the email goes out in the background, under the same time limit.
    // Nothing about the lead is logged.
    if (typeof notifier?.notifyLead === 'function') {
      const notice = {
        business: grade.input.name,
        score: stored.score,
        reportUrl: `${config.baseUrl ?? ''}/grade/${id}`,
        lead: { name: stored.name, email: stored.email, phone: stored.phone, okToContact: stored.okToContact },
      };
      background(id, 'lead-notice', async () => {
        let timer;
        try {
          await Promise.race([
            notifier.notifyLead(notice),
            new Promise((_, reject) => { timer = setTimeout(() => reject(coded('timeout')), NOTIFY_TIMEOUT_MS); }),
          ]);
        } catch {
          log(`lead-notice-failed id=${id}`);
        } finally {
          clearTimeout(timer);
        }
      });
    }
    await startExtraQuestions(id).catch(() => log(`extra-ai-failed id=${id}`));
    return stored;
  }

  // ---- claim the free page -----------------------------------------------------------------------------------------------------

  /**
   * Create a Draft from what the scan found, or return the one this browser already claimed.
   * Nothing is published. `claimedDraftId` is the Draft id from a correctly signed claim cookie.
   * @returns {Promise<{ status: number, draftId?: string, created?: boolean }>}
   */
  function claim(id, { claimedDraftId } = {}) {
    return store.withLock(`grade-claim:${id}`, async () => {
      const grade = await get(id);
      if (!grade) return { status: 404 };
      // The browser that claimed gets its own Draft back, whatever has happened to it since (even
      // after it was sent for review). Grades made before `draftIds` existed have only `draftId`.
      const mine = new Set([...(Array.isArray(grade.draftIds) ? grade.draftIds : []), grade.draftId].filter(Boolean));
      if (claimedDraftId && mine.has(claimedDraftId)) {
        const existing = await draftStore.get(claimedDraftId);
        if (existing.status === 200) return { status: 303, draftId: claimedDraftId, created: false };
      }
      const { input } = grade;
      const found = foundOf(grade);
      const categories = store.getCategories();
      const checked = validateFields({
        name: input.name,
        category: mapCategory(input.service, categories) || 'other',
        phone: found.phone,
        hours: formStyleHoursObject(hoursToObject(found.hours)),
        // Left blank on purpose: the owner lists the services, and confirm waits until they do.
        services: [],
        // A business that goes to its customers lists its area and no street address, even when the page shows one.
        // Final read item 16: never "and nearby areas"; the place the owner typed.
        serviceArea: input.noStorefront === true ? `${input.city}, ${input.state}` : input.city,
        city: input.city,
        state: input.state,
        address: input.noStorefront === true ? '' : found.address,
        // The best review link read from the home page (never from an AI answer); validateFields checks it again
        // and leaves it out when it is not a valid reviews link.
        reviewsLink: typeof found.reviewsLink === 'string' ? found.reviewsLink : '',
        // The website the owner typed on the check, as a clean https address (validateFields checks it once more);
        // empty when none was given or it cannot be a listing website. Nothing is fetched.
        // Judge fixes part 1 item 3: the page the owner typed (their location page), when they typed one. Part 1b item
        // 4: when that page didn't load, the root that was read.
        website: normalizeWebsite(claimWebsite(websiteShown(grade))),
      }, categories);
      const created = await draftStore.create({
        fields: checked.fields, missingFields: checked.missingFields, provider: 'grader',
      });
      const draftId = created.draft.id;
      await grades().update(list => {
        const g = list.find(x => x && x.id === id);
        if (!g) return;
        if (!g.draftId) g.draftId = draftId;
        g.draftIds = [...(Array.isArray(g.draftIds) ? g.draftIds : []), draftId];
      });
      return { status: 303, draftId, created: true };
    });
  }

  // ---- check again ----------------------------------------------------------------------------------------------------------------------

  /**
   * Re-run the website Checks only. The AI answers are kept. A recheck never sets the
   * Grade back to running. If the site cannot be read, the earlier results stay.
   * @returns {Promise<{ started: boolean }>}
   */
  async function recheck(id) {
    const grade = await get(id);
    if (!grade || grade.status !== 'done' || !grade.input.website) return { started: false };
    let started = false;
    await grades().update(list => {
      const g = list.find(x => x && x.id === id);
      // A recheck cut off by a restart stops counting after 4 minutes, so a new one can start.
      if (g && !recheckIsRunning(g, clock.now())) {
        g.recheckRunning = true;
        g.recheckStartedAt = nowIso();
        started = true;
      }
    });
    if (!started) return { started: false };

    background(id, 'recheck', async () => {
      try {
        await purgeStoredProfiles();
        const web = await readWebsite(grade.input, async () => {});
        await grades().update(list => {
          const g = list.find(x => x && x.id === id);
          if (!g) return;
          g.recheckRunning = false;
          g.recheckStartedAt = null;
          if (!web.homeOk) {
            g.recheckFailedAt = nowIso();
            return;
          }
          // A partial score (no AI answer) is never put beside a full one, and neither is a score from before
          // the reviews-visible Check existed: the points changed then, so the two would not compare.
          const hadReviewsCheck = Array.isArray(g.results) && g.results.some(r => r && r.id === 'reviews-visible');
          // The "before" number is the one the report showed, worked out by the same rule (Requirement 26).
          g.previousScore = isPartialScore({ ...g, results: scoredResults(g) }) || !hadReviewsCheck ? null : shownScore(g);
          g.facts = storedFacts(web.facts, web.found);
          g.found = web.found;
          // The website signals are read again. A recheck makes no new paid lookup: the Google and Bing results kept in
          // memory are reused when they are 30 days old or less; otherwise those signals say to run a new check.
          g.signals = signalsFor(g.input, web, lookupsForRecheck(g)) ?? g.signals ?? null;
          delete g.profiles;
          g.results = assemble(web.results, g.ai, g.aiMain);
          g.score = scoreOf(g.results);
          g.recheckedAt = nowIso();
          g.recheckFailedAt = null;
        });
      } catch (err) {
        await grades().update(list => {
          const g = list.find(x => x && x.id === id);
          if (g) {
            g.recheckRunning = false;
            g.recheckStartedAt = null;
            g.recheckFailedAt = nowIso();
          }
        }).catch(() => {});
        throw err;
      }
    });
    return { started: true };
  }

  // ---- removing a Grade ----------------------------------------------------------------------------------------------------------------------

  /** Delete a Grade and its Leads. @returns {Promise<boolean>} false when there was no such Grade */
  async function remove(id) {
    let found = false;
    await grades().update(list => {
      const i = list.findIndex(g => g && g.id === id);
      if (i === -1) return;
      list.splice(i, 1);
      found = true;
    });
    if (found) await leads().update(list => list.filter(l => l && l.gradeId !== id));
    const inLine = waiting.indexOf(id);
    if (inLine !== -1) waiting.splice(inLine, 1);
    live.delete(id);
    return found;
  }

  /**
   * 13.5: the optional "Prepared by" name, stored with the report only (text, 60 characters at most; '' clears it).
   * @returns {Promise<boolean>} false when there is no such finished Grade
   */
  async function setPreparedBy(id, value) {
    const text = cleanPreparedBy(value);
    let found = false;
    await grades().update(list => {
      const g = list.find(x => x && x.id === id && x.status === 'done');
      if (!g) return;
      found = true;
      if (text) g.preparedBy = text;
      else delete g.preparedBy;
    });
    return found;
  }

  /**
   * The review kit's pasted link (addon-review-kit requirement 3): stored on a finished Grade as `reviewLink`, in its
   * parsed form, only when `reviewLinkHref` accepts it; an empty value removes it, anything else (an array, a refused
   * link) changes nothing. Never fetched or followed, never logged. Nothing else on the Grade changes.
   * @returns {Promise<{ ok: true, removed: boolean } | { ok: false, reason: 'invalid' | 'not_found' }>}
   */
  async function setReviewLink(id, value) {
    if (value !== undefined && value !== null && typeof value !== 'string') return { ok: false, reason: 'invalid' };
    const raw = typeof value === 'string' ? value : '';
    // Empty means only ASCII spaces, tabs and line breaks; a no-break space or a BOM is not empty (review 2 item 4).
    const empty = /^[ \t\r\n]*$/u.test(raw);
    // The parsed address (`url.href`) is what is stored, shown and encoded, never the raw text (code fix 3). The raw
    // text, before any trimming, is what `reviewLinkHref` checks.
    const text = empty ? '' : reviewLinkHref(raw);
    if (!empty && text === '') return { ok: false, reason: 'invalid' };
    let found = false;
    await grades().update(list => {
      const g = list.find(x => x && x.id === id && x.status === 'done');
      if (!g) return;
      found = true;
      if (text) g.reviewLink = text;
      else delete g.reviewLink;
    });
    return found ? { ok: true, removed: text === '' } : { ok: false, reason: 'not_found' };
  }

  // ---- the monthly watch (addon-monthly-watch task 5) -----------------------------------------------------------------

  /**
   * One monthly reading: the free question (`freeQuestion(input)`, so the owner's own words are used) asked of the
   * main assistant once, through the existing `askQuestion`, with no Grade, no extra questions, no lookups and no
   * website read. The watch builds this on a grader made with no extra assistants, so no second opinion is asked
   * (askQuestion itself is unchanged). Nothing is stored here and nothing is logged about the answer.
   * @returns {Promise<{ named: boolean, position: number|null, total: number, competitors: string[],
   *   state: 'ok'|'limit'|'failed'|'not_connected'|'off' }>}
   */
  async function readFree(rawInput) {
    const none = state => ({ named: false, position: null, total: 0, competitors: [], state });
    const checked = normalizeGradeInput(rawInput);
    if (!checked.ok) return none('failed');
    const { input } = checked;
    let outcome;
    try {
      outcome = await askQuestion({ input, prompt: freeQuestion(input), existing: [], asks: 1 });
    } catch {
      log('watch-read-failed');
      return none('failed');
    }
    const entry = (outcome.entries ?? []).find(e => isEntry(e) && !isSecondOpinion(e));
    if (outcome.mainState !== 'ok' || !entry) return none(outcome.mainState === 'ok' ? 'failed' : outcome.mainState);
    return {
      named: entry.named === true,
      position: Number.isInteger(entry.position) ? entry.position : null,
      total: Number.isInteger(entry.total) ? entry.total : 0,
      competitors: Array.isArray(entry.competitors) ? entry.competitors.filter(n => typeof n === 'string') : [],
      state: 'ok',
    };
  }

  /**
   * Who may start a watch (requirement 2): a finished Grade whose business has claimed a listing, either a Draft made
   * from this Grade, or a published listing for the same business (`listingInfoFor`).
   * @returns {Promise<boolean>}
   */
  async function watchEligible(id) {
    const grade = await get(id);
    if (!grade || grade.status !== 'done' || !grade.input || typeof grade.input !== 'object') return false;
    const drafts = [...(Array.isArray(grade.draftIds) ? grade.draftIds : []), grade.draftId].filter(Boolean);
    if (drafts.length > 0) return true;
    return listingInfoFor(grade.input).state === 'listed';
  }

  return {
    start,
    repeatCheck,
    setPreparedBy,
    setReviewLink,
    readFree,
    watchEligible,
    // The monthly watch's timer runs nothing while GRADE_MAX_RUNNING checks are running (addon-monthly-watch 15).
    busy: () => active.size >= maxRunning || waiting.length > 0,
    run: id => { startRun(id); return active.get(id) ?? Promise.resolve(); },
    get,
    peek: id => (live.has(id) ? structuredClone(live.get(id)) : undefined),
    secondPending,
    isStale,
    recheck,
    unlock,
    claim,
    startExtraQuestions,
    remove,
  };
}
