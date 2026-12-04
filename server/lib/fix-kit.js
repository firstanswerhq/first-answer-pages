// Fix kit: copy-and-paste text built only from typed or found facts.
// All lengths count code points, not UTF-16 units.

import { stripAddressTail } from './schema.js';
import { usAddressStyle } from './address-style.js';
import { plainName } from './text-clean.js';

const TITLE_MAX = 60;
const SUMMARY_MAX = 160;
/** What the business label holds for the phone when none was found on the page (V137). */
export const PHONE_PLACEHOLDER = 'ADD YOUR PHONE NUMBER';

const cp = s => Array.from(s);
const len = s => cp(s).length;
const tidy = v => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Cut to at most `max` code points at a word boundary (hard cut for one long word). */
function cutAtWord(s, max) {
  const chars = cp(s);
  if (chars.length <= max) return s;
  const head = chars.slice(0, max).join('');
  if (chars[max] === ' ') return head.trim();
  const i = head.lastIndexOf(' ');
  return (i > 0 ? head.slice(0, i) : head).trim();
}

function clean(found = {}) {
  return {
    // Review 5 item A7: the business name as one plain line (no direction or tag characters) in every kit output,
    // the business label's JSON-LD included.
    name: plainName(found.name),
    service: tidy(found.service),
    city: tidy(found.city),
    state: tidy(found.state).toUpperCase(),
    phone: tidy(found.phone),
    website: tidy(found.website),
    address: tidy(found.address),
    hours: normalizeHours(found.hours),
  };
}

function normalizeHours(hours) {
  if (!hours) return [];
  if (typeof hours === 'string') return tidy(hours) ? [tidy(hours)] : [];
  if (Array.isArray(hours)) return hours.map(tidy).filter(Boolean);
  if (typeof hours === 'object') {
    return Object.entries(hours)
      .map(([day, v]) => (tidy(v) ? `${tidy(day)} ${tidy(v)}` : ''))
      .filter(Boolean);
  }
  return [];
}

function capitalizeFirst(s) {
  const chars = cp(s);
  if (!chars.length) return s;
  return chars[0].toUpperCase() + chars.slice(1).join('');
}

/** Lower-case a service for use in a sentence; words of 2+ letters in all caps stay as typed. */
function serviceInSentence(service) {
  return tidy(service)
    .split(' ')
    .map(w => (len(w) >= 2 && w === w.toUpperCase() && w !== w.toLowerCase() ? w : w.toLowerCase()))
    .join(' ');
}

/**
 * Judge fixes part 1b item 8: a city typed with its state after a comma ("Franklin, TN" with the state TN) is the city
 * alone, so the state is never said twice.
 */
function cityWithoutState(city, state) {
  const c = String(city ?? '');
  const st = String(state ?? '').trim().toUpperCase();
  if (!st) return c;
  // Part 2d item 8: "D.C." is DC too ("Washington, D.C." with the state DC is "Washington, DC").
  const m = /^(.*\S)\s*,\s*([A-Za-z.]{2,5})$/.exec(c);
  return m && m[2].replace(/\./g, '').toUpperCase() === st ? m[1] : c;
}

function place(city, state) {
  const c = cityWithoutState(city, state);
  if (c && state) return `${c}, ${state}`;
  return c || state;
}

/** Words for comparing: lower case, anything but letters and digits as one space. */
const plainWords = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Judge fixes part 1b item 8, part 2d item 8: the service and the place for one sentence or title. Trailing punctuation
 * is dropped from the service ("bakery." and "bakery!" are "bakery"); when the service already ends with the city,
 * with or without the state ("bakery in Franklin, TN"), the place isn't added again (`at` is '').
 */
/**
 * Judge fixes part 2e item 5: in a service that already names the place ("bakery in franklin, tn"), the words of the
 * typed city keep the city's capitals and the state code is in capitals ("bakery in Franklin, TN").
 */
function keepPlaceCaps(text, city, state) {
  const forms = new Map();
  for (const w of String(cityWithoutState(city, state) ?? '').split(/\s+/u)) if (w) forms.set(w.toLowerCase(), w);
  const st = String(state ?? '').trim();
  const tokens = String(text).split(' ');
  return tokens.map((token, i) => {
    const core = token.replace(/[,;:!?)]+$/u, '');
    // The state code only as the last word, so "in" is never read as Indiana.
    const form = i === tokens.length - 1 && st && core.toLowerCase() === st.toLowerCase()
      ? st.toUpperCase() : forms.get(core.toLowerCase());
    return form ? `${form}${token.slice(core.length)}` : token;
  }).join(' ');
}

function serviceAndPlace(service, city, state) {
  const svc = String(service ?? '').replace(/[\s.!?,;:]+$/u, '');
  const where = place(city, state);
  const cityWords = plainWords(cityWithoutState(city, state));
  const words = ` ${plainWords(svc)}`;
  const stateWords = plainWords(state);
  const endsWithPlace = cityWords !== '' && (words.endsWith(` ${cityWords}`)
    || (stateWords !== '' && words.endsWith(` ${cityWords} ${stateWords}`)));
  return { svc, at: endsWithPlace ? '' : where };
}

export function suggestedTitle(found) {
  const f = clean(found);
  const tries = [];
  // The service is shown whole or not at all, and the state stays while the city is shown (V118): a shorter
  // try leaves the service out rather than cutting it mid-phrase ("… | Window cleaning and pressure in …").
  // Part 2d item 8: the same service and place rules as the description sentence.
  const sp = serviceAndPlace(f.service, f.city, f.state);
  if (sp.svc) {
    const svc = capitalizeFirst(sp.svc);
    tries.push(`${f.name} | ${svc}${f.city && sp.at ? ` in ${sp.at}` : ''}`);
  }
  if (f.city && f.state) tries.push(`${f.name} | ${place(f.city, f.state)}`);
  tries.push(f.city ? `${f.name} | ${f.city}` : f.name);
  for (const t of tries) if (len(t) <= TITLE_MAX) return t;
  return cutAtWord(f.name, TITLE_MAX);
}

export function suggestedSummary(found) {
  const f = clean(found);
  const where = place(f.city, f.state);
  const sp = serviceAndPlace(f.service, f.city, f.state);
  let s = f.name;
  if (sp.svc) s += `: ${sp.at ? serviceInSentence(sp.svc) : keepPlaceCaps(serviceInSentence(sp.svc), f.city, f.state)}`;
  const at = sp.svc ? sp.at : where;
  if (at) s += `${sp.svc ? ' in' : ':'} ${at}`;
  s += '.';
  if (f.phone) s += ` Call ${f.phone} today.`;
  // Final read item 16: only the place the owner typed, never "and nearby areas". Review 5 item C8: the summary
  // already names the city, so "Serving ..." is added only for a service area the owner typed that is not the city.
  const area = otherArea(found, f.city, where);
  if (area) {
    const extra = ` Serving ${area}.`;
    if (len(s + extra) <= SUMMARY_MAX) s += extra;
  }
  return cutAtWord(s, SUMMARY_MAX);
}

/**
 * The service area the owner typed, when it is not the city they typed (review 5 item C8, judge fixes part 1 item 8);
 * '' otherwise. Only then does a "Serving ..." sentence follow a sentence that already names the city.
 */
function otherArea(found, city, where) {
  const area = tidy(found?.serviceArea);
  const same = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return area && same(area) !== same(city) && same(area) !== same(where) ? area : '';
}

/** Placeholders the report's kit puts in for a street or ZIP it couldn't read (batch 5 K13). */
export const STREET_PLACEHOLDER = 'ADD YOUR STREET ADDRESS';
export const ZIP_PLACEHOLDER = 'ADD YOUR ZIP CODE';
/** The line shown above a block that holds a placeholder (K13). */
export const REPLACE_CAPITALS = 'Replace the CAPITAL WORDS before pasting.';

/** True when a built block still holds a placeholder the owner must replace. */
export const hasPlaceholder = text => [PHONE_PLACEHOLDER, STREET_PLACEHOLDER, ZIP_PLACEHOLDER].some(p => String(text).includes(p));

/**
 * The business label (schema.org LocalBusiness markup). `options.placeholders` (the report's kit, K13) puts plain
 * placeholders in for a street and ZIP that couldn't be read, never an invented value. `found.sameAs` is a list of the
 * business's own profile addresses that the check found linked from its website.
 */
export function jsonLdBlock(found, options = {}) {
  const f = clean(found);
  const data = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: f.name };
  // No phone found: a plain placeholder the owner must replace (never an invented number) (V137).
  data.telephone = f.phone || PHONE_PLACEHOLDER;
  if (f.website) data.url = f.website;
  // A business that goes to its customers ("no storefront") names its area and no address at all.
  const noStorefront = found?.noStorefront === true;
  if (!noStorefront && (f.address || f.city || f.state || options.placeholders)) {
    const addr = { '@type': 'PostalAddress' };
    // Only the street goes in streetAddress; the city, state and ZIP each have their own field (V144).
    const whole = usAddressStyle(f.address);
    const street = stripAddressTail(whole, f.city, f.state);
    const zip = street !== whole ? /\b(\d{5}(?:-\d{4})?)\s*$/.exec(whole)?.[1] : undefined;
    if (street) addr.streetAddress = street;
    else if (options.placeholders) addr.streetAddress = STREET_PLACEHOLDER;
    if (f.city) addr.addressLocality = f.city;
    if (f.state) addr.addressRegion = f.state;
    if (zip) addr.postalCode = zip;
    else if (options.placeholders) addr.postalCode = ZIP_PLACEHOLDER;
    data.address = addr;
  }
  if (f.hours.length) data.openingHours = f.hours;
  if (noStorefront) {
    if (f.city) data.areaServed = place(f.city, f.state);
  } else if (f.city) {
    data.areaServed = f.city;
  }
  const sameAs = [...new Set((Array.isArray(found?.sameAs) ? found.sameAs : [])
    .map(u => String(u ?? '').trim()).filter(u => /^https:\/\/[^\s"<>]+$/i.test(u)))];
  if (sameAs.length > 0) data.sameAs = sameAs;
  // Built only from what the owner typed and the page showed: never a rating or a review.
  const json = JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">\n${json}\n</script>`;
}

export function llmsDraft(found) {
  const f = clean(found);
  const where = place(f.city, f.state);
  const lines = [`# ${f.name}`, ''];
  let summary = f.name;
  if (f.service) summary += `: ${serviceInSentence(f.service)}`;
  if (where) summary += `${f.service ? ' in' : ':'} ${where}`;
  lines.push(`> ${summary}.`, '');
  if (f.service) lines.push(`- Service: ${f.service}`);
  if (where) lines.push(`- Area: ${where}`);
  if (f.phone) lines.push(`- Phone: ${f.phone}`);
  if (f.website) lines.push(`- Website: ${f.website}`);
  if (f.hours.length) lines.push(`- Hours: ${f.hours.join('; ')}`);
  return lines.join('\n') + '\n';
}

export function robotsLines(blockedAgents) {
  const agents = [...new Set((blockedAgents || []).map(a => String(a)))]
    .filter(a => /^[A-Za-z0-9._-]+$/.test(a));
  return agents.map(a => `User-agent: ${a}\nAllow: /`).join('\n\n');
}

// ---- the fix pack (addon-fix-pack) ---------------------------------------------------------------------------------
// New code only: nothing above this line is changed, so the kit's text stays the same for the same input.

// Google Business Profile description limits: taken from the fix-pack spec, not re-checked against Google's help page.
export const GBP_DESCRIPTION_MAX = 750;
export const GBP_ALLOWS_LINKS = false;
export const GBP_ALLOWS_PHONE = false;

/** The fewest FAQ pairs worth pasting; with fewer the pack says what to add first (requirement 7). */
export const FAQ_MIN_PAIRS = 2;
/** Said instead of the FAQ and its hidden code when fewer than 2 pairs can be built. */
export const FAQ_ADD_FIRST = "We couldn't build your questions and answers yet, because we didn't have enough facts. Add what you do and your phone number to your website, then run a new check.";
/** The line above the hidden FAQ code (requirement 6). */
export const FAQ_MARKUP_LINE = "This is a short block of code (called FAQ schema) that visitors never see. It tells Google and AI assistants what the questions and answers on your page are. If you have a web person, send them this box. Otherwise paste it at the very bottom of the same page where you pasted the FAQ, in the page's HTML or custom code area. Only use it on a page that also shows these questions and answers to visitors.";
/** Under the Google description when the owner's own words could not be used, and all four kinds were found. */
export const GBP_ABOUT_LEFT_OUT = "We didn't use your own description here, because it has a web address, email, phone number or emoji, which don't belong in this box. We used the service you picked instead.";
/** Above the Google description when the owner's own words are used and hold sales words or capital-letter shouting. */
export const GBP_OWN_WORDS_NOTE = 'Read this once before you paste it. It uses your own words, and Google may not accept sales words like "best" or promises about results.';
/** The fixed questions, in order. Only the answers hold facts. */
export const FAQ_QUESTIONS = Object.freeze({
  what: 'What do you do?',
  where: 'What area do you serve?',
  reach: 'How can I reach you?',
  open: 'When are you open?',
});
/** Final read item 3: a service that names people ("house cleaners"), so "{name} offers {service}." would not read. */
const PEOPLE_CATEGORIES = new Set(['plumbers', 'electricians', 'lawyers', 'cleaners', 'landscapers', 'roofers']);
export const isPeopleService = service => {
  const s = tidy(service).toLowerCase();
  return s !== '' && (/ers$/u.test(s) || PEOPLE_CATEGORIES.has(s));
};
/** The plain headings of the pack's parts (the text download and the combined box). */
export const PACK_HEADINGS = Object.freeze({
  gbp: 'Google Business Profile description',
  faq: 'FAQ for your website',
  markup: 'Hidden FAQ code for your website (for your web person)',
});
/** Final read item 4, review 5 item C11: the FAQ heading with no website, on the page and in the text file alike. */
export const PACK_FAQ_NO_WEBSITE_TITLE = 'FAQ for when you have a website';
/** In the text download the code is bare JSON, so the file holds no HTML tags; this line says how to use it. */
export const FAQ_JSON_TEXT_NOTE = "This is code for your website. Give it to whoever looks after your website, to add to the same page as the questions and answers above. Visitors won't see it. Only use it on a page that also shows those questions and answers.";
/** In the text download (and the combined box) when the hidden FAQ code is left out for lack of a website. */
export const FAQ_CODE_NO_WEBSITE = 'We left out the hidden FAQ code, because the check has no website for your business. Add your website to the check form and run a new check to get it.';

/** An hours line longer than this, or with no digit and no day name, is not readable and is left out. */
const HOURS_LINE_MAX = 100;

// One plain line: control characters, direction marks and line breaks removed (requirement 10).
const plainValue = v => String(v ?? '')
  .replace(/[\p{Cc}\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

/** The owner's own words, as typed, on one plain line. Kept here so `clean()` is not changed. */
function cleanAbout(about) {
  return plainValue(about);
}

// What must never reach the Google description. Text is checked after NFKC, so fullwidth digits and signs count.
// - an email; a web address (http, www., or a bare domain like acmeplumbing.com), looked for after emails are removed;
// - a phone number: 7 or more digits in a row, with spaces, brackets, dots, dashes (en and em too) or slashes between;
// - an emoji (not the trademark, copyright or registered signs, which are kept).
const EMAIL_PART = /[^\s@]+@[^\s@]+\.[^\s@]+/gu;
const UNSAFE = Object.freeze({
  web: /https?:\/\/|www\.|\b[\p{L}\p{N}][\p{L}\p{N}-]*\.[a-z]{2,24}\b/iu,
  email: /[^\s@]+@[^\s@]+\.[^\s@]/u,
  phone: /(?:\d[\s().\-\u2010-\u2015/]{0,2}){6}\d/u,
  emoji: /(?![\u00A9\u00AE\u2122])\p{Extended_Pictographic}/u,
});
const KIND_ORDER = ['web', 'email', 'phone', 'emoji'];

/** The kinds of unsafe text found ('web', 'email', 'phone', 'emoji'), in that order. */
export function unsafeKinds(text) {
  const t = String(text ?? '').normalize('NFKC');
  const found = [];
  if (UNSAFE.web.test(t.replace(EMAIL_PART, ' '))) found.push('web');
  for (const kind of KIND_ORDER.slice(1)) if (UNSAFE[kind].test(t)) found.push(kind);
  return found;
}

/**
 * The one decision about the owner's own words, used by all four outputs (the Google description, the FAQ, the hidden
 * FAQ code and the text file): they are used only when they hold no web address, email, phone number or emoji.
 * @returns {{ about: string, use: boolean, leftOut: string[] }}
 */
export function ownWords(found) {
  const about = cleanAbout(found?.about);
  if (about === '') return { about: '', use: false, leftOut: [] };
  const leftOut = unsafeKinds(about);
  return { about, use: leftOut.length === 0, leftOut };
}

/** One terminal "." added only when the text ends in a letter or a digit; never recased or rewritten. */
const endSentence = s => (/[\p{L}\p{N}]$/u.test(s) ? `${s}.` : s);

/** A readable hours line: not too long, and with a digit or a day name. "???" and empty lines are left out. */
const readableHoursLine = s => len(s) <= HOURS_LINE_MAX
  && (/\d/u.test(s) || /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/iu.test(s));

/** The pack's facts: the kit's `clean()`, every value on one plain line, plus `about` and the no-storefront flag. */
function packFacts(found = {}) {
  const f = clean(found);
  return {
    name: plainValue(f.name),
    service: plainValue(f.service),
    city: plainValue(f.city),
    state: plainValue(f.state),
    phone: plainValue(f.phone),
    website: plainValue(f.website),
    address: plainValue(f.address),
    hours: f.hours.map(plainValue).filter(Boolean).filter(readableHoursLine),
    about: cleanAbout(found?.about),
    noStorefront: found?.noStorefront === true,
  };
}

/** True when the owner typed their own words but they could not go in the pack. */
export function gbpAboutLeftOut(found) {
  const own = ownWords(found);
  return own.about !== '' && !own.use;
}

const KIND_WORDS = Object.freeze({
  web: ['a web address', 'web address'],
  email: ['an email', 'email'],
  phone: ['a phone number', 'phone number'],
  emoji: ['an emoji', 'emoji'],
});

/**
 * The line under the Google description when the owner's words were left out, naming what was found in them: "…
 * because it has a phone number, which does not belong in this box. …". '' when nothing was left out.
 */
export function gbpLeftOutNote(found) {
  const { leftOut } = ownWords(found);
  if (leftOut.length === 0) return '';
  const words = leftOut.map((k, i) => KIND_WORDS[k][i === 0 ? 0 : 1]);
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;
  return `We didn't use your own description here, because it has ${list}, which ${words.length === 1 ? "doesn't" : "don't"} belong in this box. We used the service you picked instead.`;
}

// Sales and promise words, and capital-letter shouting, in the owner's own words (code fix 2). They are kept as typed;
// the box gets one plain line saying to read it first.
const SALES_WORDS = /\bguarant(?:ee|eed|ees|y)\b|\bbest\b|#\s?1\b|\bnumber one\b|\b24\s?\/\s?7\b|\bcheapest\b|\blowest price/iu;
function shouting(text) {
  const words = text.match(/\p{L}+/gu) ?? [];
  let run = 0;
  for (const w of words) {
    const caps = len(w) >= 3 && w === w.toUpperCase() && w !== w.toLowerCase();
    run = caps ? run + 1 : 0;
    if (run >= 3) return true;
  }
  const letters = text.replace(/[^\p{L}]/gu, '');
  return len(letters) >= 8 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/** True when the Google description uses the owner's words and they hold sales words or capital-letter shouting. */
export function gbpOwnWordsWarning(found) {
  const own = ownWords(found);
  return own.use && (SALES_WORDS.test(own.about) || shouting(own.about));
}

/**
 * The Google Business Profile description: the owner's words (or "{Name} offers {service}."), then "Serving {city},
 * {state}.", at most 750 code points. Long words are cut at a word before the place sentence, which is always kept, and
 * the cut part ends with a period. A name or service holding a web address, email or phone number is left out of the
 * sentence, and a final check on the whole text falls back to the plain sentence, so none ever reaches the text.
 * '' without a name.
 */
export function gbpDescription(found) {
  const p = packFacts(found);
  if (!p.name) return '';
  const own = ownWords(found);
  const safe = s => s !== '' && unsafeKinds(s).length === 0;
  const where = place(p.city, p.state);
  // With the owner's own words, "Serving {city}, {ST}." follows them, as before.
  const second = where && safe(where) ? `Serving ${where}.` : '';
  const assemble = (first, after) => {
    const room = GBP_DESCRIPTION_MAX - (after ? len(after) + 1 : 0);
    let head = first;
    if (len(head) > room) {
      head = cutAtWord(head, Math.max(0, room - 1)).replace(/[\s,;:\u2013\u2014-]+$/u, '');
      if (head && !/[.!?]$/u.test(head)) head += '.';
    }
    return [head, after].filter(Boolean).join(' ');
  };
  // Judge fixes part 1 item 8: without the owner's words, the one sentence that reads right for every kind of business,
  // "{Name}: {service} in {City}, {ST}.", with no separate "Serving" sentence (see `plainDescription`).
  const plainWhole = () => plainDescription(found);
  let text = own.use ? assemble(endSentence(own.about), second) : plainWhole();
  if (unsafeKinds(text).length > 0) text = plainWhole();
  if (unsafeKinds(text).length > 0) text = second;
  return text;
}

/**
 * Judge fixes part 1 item 8: what the business does, in one sentence that reads right for every kind of business:
 * "{Name}: {service} in {City}, {ST}." ("A Little Loving Care: bakery in Franklin, TN.", "All Pipes, LLC: plumbers in
 * Nashville, TN."). A "Serving {area}." sentence follows only when the owner typed a service area that is not the city.
 * Used by the Google description, the FAQ answer to "What do you do?" and the text download alike. A name, service or
 * place holding a web address, email or phone number is left out. '' without a name.
 */
export function plainDescription(found) {
  const p = packFacts(found);
  if (!p.name) return '';
  const safe = s => s !== '' && unsafeKinds(s).length === 0;
  const where = place(p.city, p.state);
  const at = where && safe(where) ? where : '';
  // Judge fixes part 1b item 8, part 2d item 8: trailing punctuation on the service is dropped ("bakery." and "bakery!"
  // read "bakery in ..."), and a service that already ends with the city, with or without the state ("bakery in
  // Franklin, TN"), gets no second place (`serviceAndPlace`, shared with the page title and summary).
  const sp = serviceAndPlace(p.service, p.city, p.state);
  const inSentence = sp.svc ? serviceInSentence(sp.svc) : '';
  const svc = safe(p.service) && sp.svc ? (sp.at ? inSentence : keepPlaceCaps(inSentence, p.city, p.state)) : '';
  const svcAt = sp.at ? at : '';
  const area = otherArea(found, p.city, where);
  const areaLine = area && safe(area) ? `Serving ${area}.` : '';
  let first;
  let after = areaLine;
  if (svc) {
    first = safe(p.name)
      ? (svcAt ? `${p.name}: ${svc} in ${svcAt}.` : `${p.name}: ${svc}.`)
      : (svcAt ? `We offer ${svc} in ${svcAt}.` : `We offer ${svc}.`);
  } else {
    // No usable service: the name, then the place sentence, as before.
    first = safe(p.name) ? endSentence(p.name) : '';
    after = at ? `Serving ${at}.` : '';
  }
  const text = [first, after].filter(Boolean).join(' ');
  return len(text) > GBP_DESCRIPTION_MAX ? cutAtWord(text, GBP_DESCRIPTION_MAX) : text;
}

/**
 * Up to 5 question-and-answer pairs, in a fixed order, each only when its fact is there (never a placeholder).
 * @returns {{ question: string, answer: string }[]}
 */
export function faqPairs(found) {
  const p = packFacts(found);
  if (!p.name) return [];
  const pairs = [];
  // The owner's words follow the same leave-out rule as the Google description (one decision, `ownWords`).
  const own = ownWords(found);
  const where = place(p.city, p.state);
  if (own.use) pairs.push({ question: FAQ_QUESTIONS.what, answer: endSentence(own.about) });
  else if (p.service) {
    // Judge fixes part 1 item 8: the same one sentence as the Google description ("{Name}: {service} in {City}, {ST}.").
    const answer = plainDescription(found);
    if (answer) pairs.push({ question: FAQ_QUESTIONS.what, answer });
  }
  if (where) {
    // Only the place the owner typed: never "and nearby areas".
    let answer = `${p.name} serves ${where}.`;
    // The street address only when the site showed one and the business has a storefront.
    if (!p.noStorefront && p.address) answer += ` The address is ${endSentence(usAddressStyle(p.address))}`;
    pairs.push({ question: FAQ_QUESTIONS.where, answer });
  }
  if (p.phone) pairs.push({ question: FAQ_QUESTIONS.reach, answer: `Call ${p.name} at ${p.phone}.` });
  if (p.hours.length) pairs.push({ question: FAQ_QUESTIONS.open, answer: endSentence(`${p.name} is open ${p.hours.join('; ')}`) });
  // Final read item 33: no "Where can I find you online?" (the FAQ sits on that website).
  return pairs;
}

/** The FAQ as plain text: each question on its own line with its answer under it. Fewer than 2 pairs: what to add. */
export function faqText(pairs) {
  const list = Array.isArray(pairs) ? pairs : [];
  if (list.length < FAQ_MIN_PAIRS) return FAQ_ADD_FIRST;
  return list.map(({ question, answer }) => `${question}\n${answer}`).join('\n\n');
}

/** The FAQPage JSON itself (with `<` written as \u003c), or '' with fewer than 2 pairs. */
export function faqJsonData(pairs) {
  const list = Array.isArray(pairs) ? pairs : [];
  if (list.length < FAQ_MIN_PAIRS) return '';
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: list.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
  // Never a rating, a review or a claim about search results: only the questions and answers above.
  return JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
}

/** The FAQ markup in its script block, built the way `jsonLdBlock` builds its block. '' with fewer than 2 pairs. */
export function faqJsonLd(pairs) {
  const json = faqJsonData(pairs);
  return json ? `<script type="application/ld+json">\n${json}\n</script>` : '';
}

/**
 * The hidden FAQ code is offered only with 2 or more FAQ pairs and a website (it belongs on a page of the website).
 * The report's boxes and the text download both ask this.
 */
export function faqCodeOffered(found) {
  return faqPairs(found).length >= FAQ_MIN_PAIRS && packFacts(found).website !== '';
}

/**
 * The whole pack under plain headings, parts separated by blank lines. The hidden FAQ code is there only when
 * `faqCodeOffered`; with 2 or more pairs and no website one plain line says it was left out and why. `markup: 'json'`
 * (the text download) gives the bare JSON with a line saying where it goes, so the file holds no HTML tags;
 * `markup: 'script'` gives the script block.
 */
export function fixPackText(found, { markup = 'json' } = {}) {
  const parts = [];
  const gbp = gbpDescription(found);
  if (gbp) parts.push(`${PACK_HEADINGS.gbp}\n${gbp}`);
  const pairs = faqPairs(found);
  // Review 5 item C11: with no website the heading is the page's own ("FAQ for when you have a website").
  const faqHeading = packFacts(found).website !== '' ? PACK_HEADINGS.faq : PACK_FAQ_NO_WEBSITE_TITLE;
  parts.push(`${faqHeading}\n${faqText(pairs)}`);
  // Final read item 4: the "We left out the hidden FAQ code" line is for the owner, so it is on the page, outside the
  // boxes, and never in this text. Item 6: the code's note is the one for the web person, in both forms.
  if (pairs.length >= FAQ_MIN_PAIRS && faqCodeOffered(found)) {
    parts.push(markup === 'script'
      ? `${PACK_HEADINGS.markup}\n${FAQ_JSON_TEXT_NOTE}\n${faqJsonLd(pairs)}`
      : `${PACK_HEADINGS.markup}\n${FAQ_JSON_TEXT_NOTE}\n${faqJsonData(pairs)}`);
  }
  return `${parts.join('\n\n')}\n`;
}
