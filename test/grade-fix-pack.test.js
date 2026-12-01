/**
 * addon-fix-pack: the fix pack, with the reader (wording) and code fixes of 2026-11-27. A Google Business Profile
 * description, FAQ text and the hidden FAQ code built only from what the owner typed and what the check found; the
 * "Your fix pack" section of the full report; and the plain-text download. Pure builders first, then the page, then
 * the route. Tests named "reader N" and "code N" follow the two fix lists item by item.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';

import {
  GBP_DESCRIPTION_MAX, GBP_ALLOWS_LINKS, GBP_ALLOWS_PHONE, FAQ_MIN_PAIRS, FAQ_ADD_FIRST, FAQ_MARKUP_LINE,
  GBP_ABOUT_LEFT_OUT, GBP_OWN_WORDS_NOTE, FAQ_QUESTIONS, PACK_HEADINGS, FAQ_JSON_TEXT_NOTE, FAQ_CODE_NO_WEBSITE,
  gbpDescription, gbpAboutLeftOut, gbpLeftOutNote, gbpOwnWordsWarning, ownWords, unsafeKinds,
  faqPairs, faqText, faqJsonData, faqJsonLd, faqCodeOffered, fixPackText,
} from '../server/lib/fix-kit.js';
import {
  reportPage, printPage, PACK_HELP, PACK_ALL_TITLE, PACK_BOTH_TITLE, PACK_INTRO, PACK_INTRO_NO_WEBSITE, PACK_DOWNLOAD_TEXT,
  PACK_HEADING, PACK_FAQ_NO_WEBSITE_TITLE, fixPackTextFor,
} from '../server/lib/grade-html.js';
import { createApp } from '../server/app.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const len = s => Array.from(s).length;

const FULL = {
  name: 'Acme Roofing', service: 'Roofers', city: 'Nashville', state: 'tn',
  phone: '(615) 555-0100', website: 'https://acme.example/', address: '12 Main Street, Nashville, TN 37203',
  hours: ['Monday to Friday, 7:00 am to 6:00 pm'],
};
const PLACE = ' Serving Nashville, TN.';
/** Polish: one sentence for every kind of service word, "{Name}: {service} in {City}, {ST}.", here and in the FAQ. */
const PLAIN_GBP = 'Acme Roofing: roofers in Nashville, TN.';
const PLAIN_WHAT = PLAIN_GBP;
const LEFT_OUT_END = 'We used the service you picked instead.';

const PROMISE = /will name|will rank|guarantee|\$|rank you|get you named/iu;
const BRITISH = /colour|neighbour|licence|centre|organis|favourite/iu;
const TOOL = /\btools?\b/iu;
const BANNED = ['licensed', 'insured', 'family owned', 'free estimate', '24/7', 'emergency', 'award', 'guarantee', 'best', '#1'];

/** The JSON inside a `<script type="application/ld+json">` block. */
function jsonOf(block) {
  assert.ok(block.startsWith('<script type="application/ld+json">\n'));
  assert.ok(block.endsWith('\n</script>'));
  const inner = block.slice('<script type="application/ld+json">\n'.length, -'\n</script>'.length);
  assert.equal(inner.includes('<'), false, 'no raw < inside the block');
  return JSON.parse(inner);
}

/** Every output of the pack for one set of facts, joined. */
const everything = f => [gbpDescription(f), faqText(faqPairs(f)), faqJsonLd(faqPairs(f)), fixPackText(f), fixPackText(f, { markup: 'script' })].join('\n');

// ---- the limits -------------------------------------------------------------------------------------------------

test('the Google Business Profile description limits (from the spec)', () => {
  assert.equal(GBP_DESCRIPTION_MAX, 750);
  assert.equal(GBP_ALLOWS_LINKS, false);
  assert.equal(GBP_ALLOWS_PHONE, false);
  assert.equal(FAQ_MIN_PAIRS, 2);
});

// ---- the Google description -------------------------------------------------------------------------------------

test('gbpDescription: the typed service and the place when there are no own words', () => {
  assert.equal(gbpDescription(FULL), PLAIN_GBP);
  assert.equal(gbpDescription({ ...FULL, service: 'HVAC repair' }), 'Acme Roofing: HVAC repair in Nashville, TN.');
  assert.equal(gbpDescription({ name: 'Acme Roofing', service: 'Roofers' }), 'Acme Roofing: roofers.');
  assert.equal(gbpDescription({ name: '', service: 'Roofers', city: 'Nashville' }), '', 'no name, no description');
  assert.equal(gbpDescription({ ...FULL, state: '' }), 'Acme Roofing: roofers in Nashville.');
  assert.equal(gbpDescription({ ...FULL, service: 'Pool cleaning' }), 'Acme Roofing: pool cleaning in Nashville, TN.');
});

test('final read 3: a service that names people never reads "{name} offers house cleaners."', () => {
  const marisol = { name: "Marisol's Home Cleaning", service: 'house cleaners', city: 'Tallahassee', state: 'FL' };
  assert.equal(gbpDescription(marisol), "Marisol's Home Cleaning: house cleaners in Tallahassee, FL.");
  assert.equal(faqPairs(marisol)[0].answer, "Marisol's Home Cleaning: house cleaners in Tallahassee, FL.");
  for (const service of ['Plumbers', 'Electricians', 'Lawyers', 'Landscapers', 'house cleaners']) {
    const f = { ...marisol, service };
    for (const text of [gbpDescription(f), faqText(faqPairs(f))]) assert.equal(/ offers /u.test(text), false, `${service}: ${text}`);
  }
  // Polish: a service that is not people reads the same way; nothing "offers" any more.
  assert.equal(faqPairs({ ...marisol, service: 'Window cleaning' })[0].answer, "Marisol's Home Cleaning: window cleaning in Tallahassee, FL.");
});

test('reader 10: never "and nearby areas"; the place sentence is the same with or without a storefront', () => {
  assert.equal(gbpDescription({ ...FULL, noStorefront: true }), gbpDescription(FULL));
  assert.ok(gbpDescription({ ...FULL, about: 'We fix roofs' }).endsWith(PLACE));
  assert.ok(gbpDescription({ ...FULL, about: 'We fix roofs', noStorefront: true }).endsWith(PLACE));
  assert.equal(faqPairs({ ...FULL, noStorefront: true })[1].answer, 'Acme Roofing serves Nashville, TN.');
  for (const noStorefront of [true, false]) assert.equal(everything({ ...FULL, noStorefront }).includes('nearby'), false);
});

test('gbpDescription: the owner\'s words are the first sentence exactly as typed', () => {
  assert.equal(gbpDescription({ ...FULL, about: 'We fix leaking pipes' }), `We fix leaking pipes.${PLACE}`);
  assert.equal(gbpDescription({ ...FULL, about: 'We fix pipes!' }), `We fix pipes!${PLACE}`, 'no second end mark');
  assert.equal(gbpDescription({ ...FULL, about: 'we FIX pipes' }), `we FIX pipes.${PLACE}`, 'never recased');
  assert.equal(gbpAboutLeftOut({ ...FULL, about: 'We fix leaking pipes' }), false);
  assert.equal(gbpAboutLeftOut(FULL), false, 'no words typed, nothing left out');
});

test('code 1: own words with any web address, email or phone number never reach the Google description', () => {
  const plain = PLAIN_GBP;
  for (const about of [
    'See www.acme.example for more', 'Visit https://acme.example today', 'Email jo@acme.example',
    'Find us at acmeplumbing.com', 'acme-plumbing.co.uk has photos',
    'Call 615 555 0100 now', 'Call (615) 555-0100', 'Text 6155550100', 'Call 615.555.0100',
    'Call 615\u2013555\u20130100', 'Call 615\u2014555\u20140100', 'Call 615/555/0100',
    'Call \uFF16\uFF11\uFF15\uFF15\uFF15\uFF15\uFF10\uFF11\uFF10\uFF10', 'Mail \uFF4A\uFF4F\uFF20acme.example',
    'Fast roofs \u{1F680}',
  ]) {
    assert.equal(gbpDescription({ ...FULL, about }), plain, about);
    assert.equal(gbpAboutLeftOut({ ...FULL, about }), true, about);
  }
});

test('code 1: a name or service holding a web address, email or phone number is left out of the sentence', () => {
  assert.equal(gbpDescription({ ...FULL, name: 'Acme acmeroofing.com' }), 'Roofers in Nashville, TN.');
  assert.equal(gbpDescription({ ...FULL, name: 'Acme 615-555-0199' }), 'Roofers in Nashville, TN.');
  assert.equal(gbpDescription({ ...FULL, service: 'roofs, call 6155550199' }), `Acme Roofing.${PLACE}`);
  assert.equal(gbpDescription({ ...FULL, service: 'roofs jo@acme.example' }), `Acme Roofing.${PLACE}`);
  assert.equal(gbpDescription({ ...FULL, name: 'www.acme.example', service: '6155550199' }), PLACE.trim());
});

test('code 1: property: the Google description never holds a web address, email or phone number', () => {
  const piece = fc.oneof(
    fc.stringMatching(/^[A-Za-z]{1,8}$/),
    fc.stringMatching(/^[0-9]{1,4}$/),
    fc.constantFrom('acme.com', 'x@y.org', 'www.a', '615-555-0100', '(615)', '555.0100', '\u2013', '/', '.', '@', 'Sons\u2122', '\u{1F600}'),
  );
  const words = fc.array(piece, { minLength: 1, maxLength: 12 }).map(a => a.join(' '));
  fc.assert(fc.property(words, words, words, fc.option(words, { nil: undefined }), (name, service, city, about) => {
    const out = gbpDescription({ name, service, city, state: 'TN', about });
    assert.deepEqual(unsafeKinds(out), [], out);
    assert.ok(len(out) <= GBP_DESCRIPTION_MAX);
  }), { numRuns: 400 });
});

test('code 4: the trademark, copyright and registered signs are not emoji, so the words are kept', () => {
  for (const about of ['Smith & Sons\u2122 plumbing', 'Pipes\u00AE and drains', 'Roofing \u00A9 since long ago']) {
    assert.deepEqual(unsafeKinds(about), [], about);
    assert.equal(gbpDescription({ ...FULL, about }).startsWith(about), true, about);
  }
  assert.equal(gbpDescription({ ...FULL, about: 'Smith & Sons\u2122 plumbing' }), `Smith & Sons\u2122 plumbing.${PLACE}`);
});

test('code 4 and reader 9: the left-out note says what was found', () => {
  assert.equal(gbpLeftOutNote(FULL), '');
  assert.equal(gbpLeftOutNote({ ...FULL, about: 'We fix roofs' }), '');
  assert.equal(gbpLeftOutNote({ ...FULL, about: 'Call 6155550100' }),
    `We didn't use your own description here, because it has a phone number, which doesn't belong in this box. ${LEFT_OUT_END}`);
  assert.equal(gbpLeftOutNote({ ...FULL, about: 'Email jo@acme.example' }),
    `We didn't use your own description here, because it has an email, which doesn't belong in this box. ${LEFT_OUT_END}`);
  assert.equal(gbpLeftOutNote({ ...FULL, about: 'See acme.com or call 6155550100' }),
    `We didn't use your own description here, because it has a web address or phone number, which don't belong in this box. ${LEFT_OUT_END}`);
  // All four: the fixed sentence of the reader list.
  assert.equal(gbpLeftOutNote({ ...FULL, about: 'www.acme.com jo@acme.example 6155550100 \u{1F680}' }), GBP_ABOUT_LEFT_OUT);
  assert.equal(GBP_ABOUT_LEFT_OUT, `We didn't use your own description here, because it has a web address, email, phone number or emoji, which don't belong in this box. ${LEFT_OUT_END}`);
  assert.equal(/google'?s? rules/iu.test(GBP_ABOUT_LEFT_OUT), false, 'no claim about Google\'s rules');
});

test('code 2: sales words or capital-letter shouting are kept as typed, with one plain line to read it first', () => {
  const about = 'We guarantee the best price';
  assert.equal(gbpDescription({ ...FULL, about }), `${about}.${PLACE}`, 'kept as typed');
  assert.equal(gbpOwnWordsWarning({ ...FULL, about }), true);
  for (const a of ['#1 roofer in town', 'Open 24/7 for leaks', 'WE FIX ALL ROOFS FAST', 'THE ROOFING PEOPLE']) {
    assert.equal(gbpOwnWordsWarning({ ...FULL, about: a }), true, a);
  }
  for (const a of ['We fix roofs and gutters', 'HVAC repair and AC work', undefined]) {
    assert.equal(gbpOwnWordsWarning({ ...FULL, about: a }), false, String(a));
  }
  assert.equal(gbpOwnWordsWarning({ ...FULL, about: 'The best roofs, call 6155550100' }), false, 'words left out: no warning');
  assert.ok(GBP_OWN_WORDS_NOTE.startsWith('Read this once before you paste it. It uses your own words'));
});

test('code 5: very long own words are cut at a word, keep the place sentence, and end with a period', () => {
  const word = fc.stringMatching(/^[a-z]{1,10}$/);
  fc.assert(fc.property(fc.array(word, { minLength: 60, maxLength: 260 }), list => {
    const about = list.join(' ');
    const out = gbpDescription({ ...FULL, about });
    assert.ok(len(out) <= GBP_DESCRIPTION_MAX, String(len(out)));
    assert.ok(out.endsWith(PLACE), 'the place sentence is kept');
    const head = out.slice(0, -PLACE.length);
    assert.ok(head.endsWith('.'), 'the cut part ends with a period');
    const words = head.slice(0, -1);
    assert.ok(about === words || (about.startsWith(words) && about[words.length] === ' '), 'cut at a word, never mid-word');
  }), { numRuns: 200 });
});

// ---- the FAQ -------------------------------------------------------------------------------------------------------

test('faqPairs: the four pairs in order, each built from one fact (final read 33: no "Where can I find you online?")', () => {
  assert.deepEqual(faqPairs(FULL), [
    { question: FAQ_QUESTIONS.what, answer: PLAIN_WHAT },
    { question: 'What area do you serve?', answer: 'Acme Roofing serves Nashville, TN. The address is 12 Main Street, Nashville, TN 37203.' },
    { question: FAQ_QUESTIONS.reach, answer: 'Call Acme Roofing at (615) 555-0100.' },
    { question: FAQ_QUESTIONS.open, answer: 'Acme Roofing is open Monday to Friday, 7:00 am to 6:00 pm.' },
  ]);
  assert.equal(FAQ_QUESTIONS.where, 'What area do you serve?');
  assert.equal(Object.hasOwn(FAQ_QUESTIONS, 'website'), false);
  for (const text of [faqText(faqPairs(FULL)), faqJsonLd(faqPairs(FULL)), fixPackText(FULL), fixPackText(FULL, { markup: 'script' })]) {
    assert.equal(text.includes('Where can I find you online?'), false, 'not in the FAQ, nor in the hidden code');
    assert.equal(text.includes('Where do you work?'), false);
  }
  assert.equal(faqPairs({ ...FULL, about: 'We fix roofs and gutters' })[0].answer, 'We fix roofs and gutters.', 'own words as typed');
});

test('faqPairs: each pair appears only with its fact', () => {
  const questions = f => faqPairs(f).map(p => p.question);
  assert.equal(questions({ ...FULL, phone: '' }).includes(FAQ_QUESTIONS.reach), false);
  assert.equal(questions({ ...FULL, hours: [] }).includes(FAQ_QUESTIONS.open), false);
  assert.equal(questions({ ...FULL, hours: undefined }).includes(FAQ_QUESTIONS.open), false);
  assert.equal(questions({ ...FULL, website: '' }).length, questions(FULL).length, 'the website adds no pair');
  assert.equal(questions({ ...FULL, city: '', state: '' }).includes(FAQ_QUESTIONS.where), false);
  assert.equal(questions({ ...FULL, service: '' }).includes(FAQ_QUESTIONS.what), false);
  assert.equal(faqPairs({ ...FULL, address: '' })[1].answer, 'Acme Roofing serves Nashville, TN.');
  for (const p of faqPairs({ ...FULL, phone: '', hours: [], website: '' })) {
    assert.equal(/ADD YOUR|\bXXX\b/u.test(p.answer), false, 'never a placeholder');
  }
  assert.deepEqual(faqPairs({ ...FULL, name: '' }), []);
});

test('code 7: garbage hours (empty, "???", very long) are left out', () => {
  const open = f => faqPairs(f).find(p => p.question === FAQ_QUESTIONS.open);
  for (const hours of [[], [''], ['   '], ['???'], ['--- ???'], [`${'x'.repeat(150)} 9 am`], ['???', '']]) {
    assert.equal(open({ ...FULL, hours }), undefined, JSON.stringify(hours));
  }
  assert.equal(open({ ...FULL, hours: ['Monday to Friday, 7:00 am to 6:00 pm', '???'] }).answer,
    'Acme Roofing is open Monday to Friday, 7:00 am to 6:00 pm.');
});

test('code 3: the FAQ, the hidden code and the text file leave out own words holding a web address, email or phone', () => {
  const facts = { ...FULL, phone: '' };
  for (const [about, secret] of [
    ['Call us on 615-555-0199 any time', '0199'], ['See acmeplumbing.com for photos', 'acmeplumbing'], ['Email jo@roofmail.example', 'roofmail'],
  ]) {
    const f = { ...facts, about };
    assert.equal(everything(f).includes(secret), false, about);
    assert.equal(faqPairs(f)[0].answer, PLAIN_WHAT, 'the typed service instead');
    assert.deepEqual(ownWords(f), { about, use: false, leftOut: unsafeKinds(about) });
  }
  // The same words used everywhere when they are safe.
  const ok = { ...facts, about: 'We fix roofs and gutters' };
  assert.equal(ownWords(ok).use, true);
  for (const out of [gbpDescription(ok), faqText(faqPairs(ok)), faqJsonLd(faqPairs(ok)), fixPackText(ok)]) {
    assert.ok(out.includes('We fix roofs and gutters'), out);
  }
});

test('reader 8: faqText says what to add first with fewer than 2 pairs', () => {
  const text = faqText(faqPairs({ ...FULL, hours: [], website: '' }));
  assert.equal(text, [
    'What do you do?', PLAIN_WHAT, '',
    'What area do you serve?', 'Acme Roofing serves Nashville, TN. The address is 12 Main Street, Nashville, TN 37203.', '',
    'How can I reach you?', 'Call Acme Roofing at (615) 555-0100.',
  ].join('\n'));
  const one = faqPairs({ name: 'Acme Roofing', phone: '(615) 555-0100' });
  assert.equal(one.length, 1);
  assert.equal(faqText(one), FAQ_ADD_FIRST);
  assert.equal(faqText([]), FAQ_ADD_FIRST);
  assert.equal(FAQ_ADD_FIRST, "We couldn't build your questions and answers yet, because we didn't have enough facts. Add what you do and your phone number to your website, then run a new check.");
});

test('banned words: none appear unless the owner typed them in their own words', () => {
  const plain = [everything(FULL), everything({ ...FULL, noStorefront: true })].join('\n').toLowerCase();
  for (const w of BANNED) assert.equal(plain.includes(w), false, w);
  const typed = { ...FULL, about: 'Licensed and insured roofers, 24/7 emergency calls, best in town' };
  const out = fixPackText(typed).toLowerCase();
  for (const w of ['licensed', 'insured', '24/7', 'emergency', 'best']) assert.ok(out.includes(w), `${w} is kept because it was typed`);
  for (const w of ['award', 'free estimate', 'guarantee', 'family owned', '#1']) assert.equal(out.includes(w), false, w);
});

test('property: no invented fact (every word with a capital or a digit comes from the facts or the fixed text)', () => {
  const strip = t => t.replace(/^[.,;:?!'"()]+|[.,;:?!'"()]+$/gu, '').replace(/'s$/u, '');
  const tokens = s => String(s ?? '').split(/\s+/u).map(strip).filter(Boolean);
  const fixed = [
    ...Object.values(FAQ_QUESTIONS), ...Object.values(PACK_HEADINGS), FAQ_ADD_FIRST, FAQ_MARKUP_LINE, FAQ_JSON_TEXT_NOTE,
    FAQ_CODE_NO_WEBSITE, 'Serving', 'Call at', 'The address is', 'Visit', 'We offer', 'offers serves is open', 'is one of the serving',
    // The hidden code's own schema.org words.
    'FAQPage Question Answer acceptedAnswer mainEntity',
  ];
  const word = fc.stringMatching(/^[A-Za-z][a-z]{0,9}$/);
  const words = (min, max) => fc.array(word, { minLength: min, maxLength: max }).map(a => a.join(' '));
  const facts = fc.record({
    name: words(1, 5),
    service: words(1, 4),
    city: words(1, 2),
    state: fc.constantFrom('TN', 'tx', ''),
    about: fc.option(words(1, 12), { nil: undefined }),
    phone: fc.option(fc.constantFrom('(615) 555-0100', '615-555-0111'), { nil: undefined }),
    website: fc.option(fc.constant('https://example.com/'), { nil: undefined }),
    address: fc.option(fc.constant('12 Main Street, Nashville, TN 37203'), { nil: undefined }),
    hours: fc.option(fc.constant(['Monday to Friday, 7:00 am to 6:00 pm']), { nil: undefined }),
    noStorefront: fc.boolean(),
  });
  fc.assert(fc.property(facts, f => {
    const source = new Set([
      ...[f.name, f.service, f.city, f.state, String(f.state).toUpperCase(), f.about, f.phone, f.website, f.address, ...(f.hours ?? [])]
        .flatMap(tokens),
      ...fixed.flatMap(tokens),
    ]);
    const out = [gbpDescription(f), faqText(faqPairs(f)), fixPackText(f)].join('\n');
    for (const t of tokens(out)) {
      if (!/[A-Z0-9]/u.test(t)) continue;
      if (t.startsWith('"') || t.startsWith('{') || t.startsWith('@')) continue; // the JSON's own keys and marks
      assert.ok(source.has(t), `${t} is not from the facts`);
    }
    if (f.noStorefront) assert.equal(out.includes('12 Main Street'), false, 'no street address with no storefront');
  }), { numRuns: 300 });
});

// ---- the hidden FAQ code and the whole pack -------------------------------------------------------------------------

test('faqJsonLd: parses as FAQPage JSON, has no <, and equals the FAQ text one for one', () => {
  const pairs = faqPairs({ ...FULL, name: 'A </script><b>"x"</b>' });
  const data = jsonOf(faqJsonLd(pairs));
  assert.equal(data['@context'], 'https://schema.org');
  assert.equal(data['@type'], 'FAQPage');
  assert.equal(data.mainEntity.length, pairs.length);
  data.mainEntity.forEach((q, i) => {
    assert.equal(q['@type'], 'Question');
    assert.equal(q.name, pairs[i].question);
    assert.deepEqual(q.acceptedAnswer, { '@type': 'Answer', text: pairs[i].answer });
  });
  const text = faqText(pairs).split('\n\n').map(block => block.split('\n'));
  assert.deepEqual(text, data.mainEntity.map(q => [q.name, q.acceptedAnswer.text]));
  for (const key of ['aggregateRating', 'review', 'ratingValue']) assert.equal(faqJsonLd(pairs).includes(key), false, key);
  assert.equal(faqJsonData(pairs).includes('<'), false);
});

test('faqJsonLd: nothing with fewer than 2 pairs', () => {
  assert.equal(faqJsonLd([]), '');
  assert.equal(faqJsonLd(faqPairs({ name: 'Acme Roofing', phone: '(615) 555-0100' })), '');
  assert.equal(faqJsonData([{ question: 'Q?', answer: 'A.' }]), '');
});

test('fixPackText: three parts under plain headings; the hidden code with 2 or more pairs and a website', () => {
  const text = fixPackText(FULL);
  assert.ok(text.startsWith(`${PACK_HEADINGS.gbp}\n${gbpDescription(FULL)}\n\n${PACK_HEADINGS.faq}\n`));
  assert.ok(text.includes(`${PACK_HEADINGS.markup}\n${FAQ_JSON_TEXT_NOTE}\n${faqJsonData(faqPairs(FULL))}`));
  assert.equal(/<\/?[a-z][^>]*>/iu.test(text), false, 'the text version holds no HTML tags');
  assert.ok(text.endsWith('\n'));
  // Final read item 6: the combined box carries the download's note for the web person, never the owner's instructions.
  const script = fixPackText(FULL, { markup: 'script' });
  assert.ok(script.includes(`${PACK_HEADINGS.markup}\n${FAQ_JSON_TEXT_NOTE}\n${faqJsonLd(faqPairs(FULL))}`));
  assert.equal(script.includes(FAQ_MARKUP_LINE), false);
  assert.equal(script.includes('If you have a web person'), false);

  const few = fixPackText({ name: 'Acme Roofing', phone: '(615) 555-0100' });
  // Review 5 item C11: no website, so the page's own heading.
  assert.ok(few.includes(`${PACK_FAQ_NO_WEBSITE_TITLE}\n${FAQ_ADD_FIRST}`), 'the "add this first" sentence');
  assert.equal(few.includes(PACK_HEADINGS.markup), false);
  assert.equal(few.includes(FAQ_CODE_NO_WEBSITE), false, 'with too few pairs only the "add first" sentence');
  assert.ok(few.startsWith(`${PACK_HEADINGS.gbp}\nAcme Roofing.`));
});

test('code 6 and final read 4: with no website the hidden code is withheld everywhere; the "left out" line is not in the text', () => {
  const noSite = { ...FULL, website: '' };
  assert.equal(faqCodeOffered(noSite), false);
  assert.equal(faqCodeOffered(FULL), true);
  // Final read item 33 removed the "Where can I find you online?" pair, so a phone and a website alone give 1 pair.
  assert.equal(faqCodeOffered({ name: 'Acme Roofing', phone: '(615) 555-0100', website: 'https://acme.example/' }), false, 'one pair: reach');
  assert.equal(faqCodeOffered({ name: 'Acme Roofing', phone: '(615) 555-0100', hours: ['Monday to Friday, 7:00 am to 6:00 pm'], website: 'https://acme.example/' }), true, 'pairs: reach and open');
  assert.equal(faqCodeOffered({ name: 'Acme Roofing', website: 'https://acme.example/' }), false, 'one pair only');
  for (const markup of ['json', 'script']) {
    const text = fixPackText(noSite, { markup });
    assert.equal(text.includes(PACK_HEADINGS.markup), false, markup);
    assert.equal(text.includes('FAQPage'), false, markup);
    assert.equal(text.includes(FAQ_CODE_NO_WEBSITE), false, markup);
    assert.ok(text.trimEnd().endsWith(faqText(faqPairs(noSite))), markup);
  }
  assert.equal(FAQ_CODE_NO_WEBSITE.includes('\n'), false, 'one line');
});

test('fixPackText: control characters and line breaks are stripped from inserted values', () => {
  const text = fixPackText({ ...FULL, name: 'Acme\r\nBcc: x\u0000 Roofing', about: 'We fix\nroofs\u202E' });
  assert.equal(/[\u0000-\u0009\u000B-\u001F\u202E]/u.test(text), false);
  assert.ok(text.includes('Acme Bcc: x Roofing'));
  assert.ok(text.includes('We fix roofs.'));
  for (const line of text.split('\n')) assert.equal(line.startsWith('Bcc:'), false);
});

// ---- the fixed wording (reader list) ------------------------------------------------------------------------------

test('reader 1: the hidden code\'s heading, and no "markup" or "JSON-LD" anywhere an owner reads', () => {
  assert.equal(PACK_HEADINGS.markup, 'Hidden FAQ code for your website (for your web person)');
  const owner = [FAQ_MARKUP_LINE, FAQ_JSON_TEXT_NOTE, FAQ_CODE_NO_WEBSITE, FAQ_ADD_FIRST, GBP_ABOUT_LEFT_OUT, GBP_OWN_WORDS_NOTE,
    PACK_INTRO, PACK_ALL_TITLE, PACK_DOWNLOAD_TEXT, ...Object.values(PACK_HELP), ...Object.values(PACK_HEADINGS), ...Object.values(FAQ_QUESTIONS)];
  for (const line of owner) assert.equal(/markup|json-ld/iu.test(line), false, line);
});

test('reader 2 and 3: the lines above the hidden code (page) and in the text file', () => {
  assert.equal(FAQ_MARKUP_LINE, "This is a short block of code (called FAQ schema) that visitors never see. It tells Google and AI assistants what the questions and answers on your page are. If you have a web person, send them this box. Otherwise paste it at the very bottom of the same page where you pasted the FAQ, in the page's HTML or custom code area. Only use it on a page that also shows these questions and answers to visitors.");
  assert.equal(FAQ_JSON_TEXT_NOTE, "This is code for your website. Give it to whoever looks after your website, to add to the same page as the questions and answers above. Visitors won't see it. Only use it on a page that also shows those questions and answers.");
});

test('reader 4, 5, 6, 7 and 12: the box help, the combined box, the intro and the download link', () => {
  assert.equal(PACK_HELP.faq, 'Put these questions and answers on your website, on your home page or a page called FAQ. Paste them as plain text, one question with its answer under it. If someone built your site for you, send them this box. Read it once before you paste it, because it uses your own words.');
  assert.equal(PACK_HELP.gbp, 'Paste this into the Description box when you edit your Google Business Profile. Read it once first and fix any typo.');
  assert.equal(PACK_HELP.all, "The same three pieces as above, in one box, with a label over each. Use this to send everything to your web person in one email. Don't paste this whole box into Google. Paste each part where its box says.");
  assert.equal(PACK_ALL_TITLE, 'All three pieces together (to send to your web person)');
  assert.equal(PACK_INTRO, "Ready-made text to paste: a description for your Google Business Profile, and questions and answers for your website. We wrote it only from what you typed and what we found on your website. We didn't add anything else. Read each piece before you paste it. Changes can take days to weeks to show up.");
  assert.equal(PACK_DOWNLOAD_TEXT, 'Download these as a text file to email to your web person');
  assert.equal(PACK_HEADING, 'Words to paste: Google profile and FAQ');
  assert.equal(PACK_BOTH_TITLE, 'Both pieces together (to send to your web person)');
  assert.equal(PACK_FAQ_NO_WEBSITE_TITLE, 'FAQ for when you have a website');
  assert.equal(PACK_HELP.faqNoWebsite, 'Keep these for whoever builds your website.');
  assert.equal(PACK_HELP.faqPlain.includes('because it uses your own words'), false);
  assert.equal(PACK_INTRO_NO_WEBSITE.includes('We wrote it only from what you typed.'), true);
  assert.equal(PACK_INTRO_NO_WEBSITE.includes('found on your website'), false);
  assert.equal(PACK_HELP.gbpShort, "It's short on purpose. Google allows up to 750 characters, so add a sentence of your own if you like.");
});

test('wording: the fixed text has no promise words, no dollar signs, no "tool" and American spelling', () => {
  const fixed = [
    FAQ_ADD_FIRST, FAQ_MARKUP_LINE, GBP_ABOUT_LEFT_OUT, GBP_OWN_WORDS_NOTE, FAQ_JSON_TEXT_NOTE, FAQ_CODE_NO_WEBSITE,
    PACK_INTRO, PACK_ALL_TITLE, PACK_DOWNLOAD_TEXT, ...Object.values(FAQ_QUESTIONS), ...Object.values(PACK_HEADINGS), ...Object.values(PACK_HELP),
  ].join('\n');
  assert.equal(PROMISE.test(fixed), false);
  assert.equal(BRITISH.test(fixed), false);
  assert.equal(TOOL.test(fixed), false);
});

test('wording 2026-11-29: contractions in plain sentences, never "did not", "could not", "do not", "does not" or "will not"', () => {
  const UNCONTRACTED = /\b(?:did|could|do|does|will) not\b/iu;
  const fixed = [
    FAQ_ADD_FIRST, FAQ_MARKUP_LINE, GBP_ABOUT_LEFT_OUT, GBP_OWN_WORDS_NOTE, FAQ_JSON_TEXT_NOTE, FAQ_CODE_NO_WEBSITE,
    PACK_INTRO, PACK_ALL_TITLE, PACK_DOWNLOAD_TEXT, ...Object.values(FAQ_QUESTIONS), ...Object.values(PACK_HEADINGS), ...Object.values(PACK_HELP),
  ];
  for (const line of fixed) assert.equal(UNCONTRACTED.test(line), false, line);
  for (const about of ['Call 6155550100', 'See acme.com or call 6155550100', 'www.acme.com jo@acme.example 6155550100 \u{1F680}']) {
    const note = gbpLeftOutNote({ ...FULL, about });
    assert.equal(UNCONTRACTED.test(note), false, note);
    assert.match(note, /^We didn't use your own description here, because it has .+, which (?:doesn't|don't) belong in this box\. We used the service you picked instead\.$/u);
  }
  assert.ok(PACK_INTRO.includes("We didn't add anything else."));
  assert.ok(PACK_HELP.all.includes("Don't paste this whole box into Google."));
  // The pack section of the page, with and without a left-out note and with the hidden code withheld.
  const packSection = html => {
    const at = html.indexOf('<section class="grade-kit grade-pack">');
    return html.slice(at, html.indexOf('</section>', at));
  };
  for (const g of [storedGrade(), storedGrade({ about: 'See www.acme.example' }), storedGrade({ website: '' }, { website: '' })]) {
    const pack = packSection(reportPage(g, { leadGate: false })).replace(/&#39;/gu, "'");
    assert.ok(pack.length > 0);
    assert.equal(UNCONTRACTED.test(pack), false);
  }
  assert.equal(UNCONTRACTED.test(fixPackText({ ...FULL, website: '' })), false);
  assert.equal(UNCONTRACTED.test(fixPackText({ name: 'Acme Roofing', phone: '(615) 555-0100' })), false);
});

// ---- the report section ---------------------------------------------------------------------------------------

function storedGrade(input = {}, found = {}) {
  return {
    id: 'packAAAAAAAAAAAAAAAAAA', status: 'done',
    input: { name: 'Acme Roofing', city: 'Nashville', state: 'TN', service: 'roofers', website: 'https://acme.example/', ...input },
    createdAt: new Date(START).toISOString(), finishedAt: new Date(START).toISOString(), steps: [], facts: null,
    found: { phone: '(615) 555-0100', hours: [], address: '12 Main Street', website: 'https://acme.example/', reviewsLink: '', ...found },
    results: [], ai: [], aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null,
  };
}

/** Text as the page shows it (escapeHtml writes ' as &#39; and " as &quot;). */
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');
const preOf = (html, id) => new RegExp(`<pre id="${id}">([\\s\\S]*?)</pre>`, 'u').exec(html)?.[1];
const packOf = html => html.slice(html.indexOf('<section class="grade-kit grade-pack">'), html.indexOf('</section>', html.indexOf('<section class="grade-kit grade-pack">')));

test('page: the full report has the four pack boxes, after the fix kit, with hidden Copy buttons', () => {
  const html = reportPage(storedGrade(), { leadGate: false });
  assert.ok(html.includes(`<h2 id="words-to-paste">${PACK_HEADING}</h2>`));
  assert.equal(html.includes('Your fix pack'), false, 'final read 10: one name per section');
  assert.ok(html.indexOf('Your fix kit') < html.indexOf(PACK_HEADING));
  for (const id of ['pack-gbp', 'pack-faq', 'pack-faq-json', 'pack-all']) {
    assert.ok(preOf(html, id) !== undefined, id);
    assert.ok(html.includes(`<button type="button" class="copy-btn button" data-copy="${id}" hidden>Copy</button>`), id);
  }
  assert.equal(preOf(html, 'pack-gbp'), PLAIN_GBP);
  const pack = packOf(html);
  assert.ok(pack.includes(esc(PACK_INTRO)));
  assert.ok(pack.includes(PACK_HELP.gbp));
  // No own words typed: no "because it uses your own words" (final read 4); the short-on-purpose line (item 35).
  assert.ok(pack.includes(PACK_HELP.faqPlain));
  assert.ok(pack.includes(esc(PACK_HELP.gbpShort)));
  assert.ok(pack.includes(esc(PACK_HELP.all)));
  // Final read 6: the combined box starts closed on screen.
  assert.ok(pack.includes(`<details class="kit-item grade-pack-all">\n      <summary><h3>${PACK_ALL_TITLE}</h3></summary>`));
  assert.ok(pack.includes(`<h3>${PACK_HEADINGS.markup}</h3>`));
  assert.ok(pack.includes(FAQ_MARKUP_LINE.replace(/'/gu, '&#39;')));
  assert.ok(pack.includes(`href="/grade/packAAAAAAAAAAAAAAAAAA/fix-pack.txt">${PACK_DOWNLOAD_TEXT}</a>`));
  assert.ok(preOf(html, 'pack-faq-json').startsWith('&lt;script type=&quot;application/ld+json&quot;&gt;'));
  assert.equal(preOf(html, 'pack-faq').includes('Where can I find you online?'), false);
  assert.ok(preOf(html, 'pack-all').includes(PACK_HEADINGS.gbp));
  // On the print page the combined box is open.
  assert.ok(packOf(printPage(storedGrade(), {})).includes('<details class="kit-item grade-pack-all" open>'));
});

test('final read 4 (page): with no website, the intro, the FAQ box and the "left out" line outside the boxes', () => {
  const html = reportPage(storedGrade({ website: '' }, { website: '' }), { leadGate: false });
  const pack = packOf(html);
  assert.ok(pack.includes(esc(PACK_INTRO_NO_WEBSITE)));
  assert.equal(pack.includes(esc(PACK_INTRO)), false);
  assert.ok(pack.includes(`<h3>${PACK_FAQ_NO_WEBSITE_TITLE}</h3>`));
  assert.ok(pack.includes(PACK_HELP.faqNoWebsite));
  assert.ok(pack.includes(`<p class="hint grade-pack-no-code">${FAQ_CODE_NO_WEBSITE}</p>`));
  for (const id of ['pack-gbp', 'pack-faq', 'pack-all']) assert.equal(preOf(html, id).includes(FAQ_CODE_NO_WEBSITE), false, id);
  // Two pieces in the combined box.
  assert.ok(pack.includes(`<h3>${PACK_BOTH_TITLE}</h3>`));
  assert.ok(pack.includes(esc(PACK_HELP.allTwo)));
  // Own words left out: the FAQ help never says "because it uses your own words".
  const leftOut = packOf(reportPage(storedGrade({ about: 'Call 6155550100' }), { leadGate: false }));
  assert.equal(leftOut.includes('because it uses your own words'), false);
  // Own words used: it does.
  assert.ok(packOf(reportPage(storedGrade({ about: 'We fix roofs' }), { leadGate: false })).includes(PACK_HELP.faq));
});

test('reader 1 (page): no "markup" or "JSON-LD" in the words of the pack section', () => {
  const pack = packOf(reportPage(storedGrade(), { leadGate: false }));
  const words = pack.replace(/<pre id="pack-(?:faq-json|all)">[\s\S]*?<\/pre>/gu, '').replace(/<[^>]*>/gu, ' ');
  assert.equal(/markup|json-ld/iu.test(words), false);
  assert.equal(TOOL.test(words), false);
});

test('page: a locked report has no fix pack', () => {
  const html = reportPage(storedGrade());
  assert.equal(html.includes(PACK_HEADING), false);
  assert.equal(html.includes('pack-gbp'), false);
  assert.equal(html.includes('fix-pack.txt'), false);
});

test('code 6 (page): no website means no hidden-code box, and the line saying why is outside the boxes', () => {
  const noSite = reportPage(storedGrade({ website: '' }, { website: '' }), { leadGate: false });
  assert.ok(preOf(noSite, 'pack-faq') !== undefined);
  assert.equal(preOf(noSite, 'pack-faq-json'), undefined);
  assert.equal(preOf(noSite, 'pack-all').includes(FAQ_CODE_NO_WEBSITE), false);
  assert.ok(packOf(noSite).includes(FAQ_CODE_NO_WEBSITE));
});

test('page: no storefront means no street address in the pack', () => {
  const ns = reportPage(storedGrade({ noStorefront: true }), { leadGate: false });
  for (const id of ['pack-gbp', 'pack-faq', 'pack-faq-json', 'pack-all']) {
    assert.equal(preOf(ns, id).includes('12 Main Street'), false, id);
  }
  assert.equal(preOf(ns, 'pack-gbp'), PLAIN_GBP);
});

test('page: the name and the owner\'s words are escaped', () => {
  const html = reportPage(storedGrade({ name: 'Acme <script>alert(1)</script>', about: 'We fix <b>roofs</b>' }), { leadGate: false });
  const pack = html.slice(html.indexOf(PACK_HEADING));
  assert.equal(pack.includes('<script>alert(1)</script>'), false);
  assert.equal(pack.includes('<b>roofs</b>'), false);
  // Typed words that end in a mark other than a letter or digit get no "." added.
  assert.equal(preOf(html, 'pack-gbp'), `We fix &lt;b&gt;roofs&lt;/b&gt;${PLACE}`);
});

test('code 4 (page): own words that cannot go in say what was found, under the box', () => {
  const html = reportPage(storedGrade({ about: 'See www.acme.example' }), { leadGate: false });
  assert.ok(html.includes(esc(gbpLeftOutNote({ about: 'See www.acme.example' }))));
  assert.ok(html.includes(esc("because it has a web address, which doesn't belong in this box")));
  assert.equal(reportPage(storedGrade({ about: 'We fix roofs' }), { leadGate: false }).includes(esc("We didn't use your own description")), false);
});

test('code 2 (page): sales words get the read-first line above the Google box, and only then', () => {
  const html = reportPage(storedGrade({ about: 'We guarantee the best price' }), { leadGate: false });
  const note = GBP_OWN_WORDS_NOTE.replace(/"/gu, '&quot;'); // escaped on the page
  const box = html.slice(html.indexOf('<h3>Google Business Profile description</h3>'), html.indexOf('<pre id="pack-gbp">'));
  assert.ok(box.includes(note));
  assert.ok(box.indexOf(note) < box.indexOf(PACK_HELP.gbp), 'above the box help');
  assert.equal(preOf(html, 'pack-gbp'), `We guarantee the best price.${PLACE}`, 'kept as typed');
  assert.equal(reportPage(storedGrade({ about: 'We fix roofs' }), { leadGate: false }).includes(note), false);
});

test('fixPackTextFor reads the stored Grade (the found phone, the typed name)', () => {
  const text = fixPackTextFor(storedGrade());
  assert.ok(text.includes('Call Acme Roofing at (615) 555-0100.'));
  assert.equal(text.includes('Visit https://acme.example/.'), false, 'final read 33');
});

// ---- the download -------------------------------------------------------------------------------------------------

const cleanups = [];
after(async () => {
  for (const fn of cleanups.reverse()) await fn();
});

async function startEnv() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-fix-pack-'));
  for (const name of ['listings.json', 'categories.json']) await fs.copyFile(path.join(REPO_DATA, name), path.join(dir, name));
  const app = createApp({
    dataDir: dir,
    config: { baseUrl: 'http://example.test', graderSecret: 'test-secret', graderLeadGate: true, demoMode: false },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  cleanups.push(async () => {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const ctx = app.locals.ctx;
  await ctx.store.collection('grades').append(storedGrade());
  await ctx.store.collection('grades').append({ ...storedGrade({ website: '' }, { website: '' }), id: 'nositeAAAAAAAAAAAAAAAA' });
  return { ctx, base: `http://127.0.0.1:${server.address().port}` };
}

test('route: 303 to the report without access; text/plain with Content-Disposition with access; 404 for a bad id', async () => {
  const env = await startEnv();
  const url = `${env.base}/grade/packAAAAAAAAAAAAAAAAAA/fix-pack.txt`;

  const locked = await fetch(url, { redirect: 'manual' });
  assert.equal(locked.status, 303);
  assert.equal(locked.headers.get('location'), '/grade/packAAAAAAAAAAAAAAAAAA');

  env.ctx.config.graderLeadGate = false;
  const res = await fetch(url, { redirect: 'manual' });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="fix-pack-packAAAAAAAAAAAAAAAAAA.txt"');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  const body = await res.text();
  assert.equal(/<\/?[a-z][^>]*>/iu.test(body), false, 'no HTML tags');
  assert.ok(body.startsWith(PACK_HEADINGS.gbp));
  assert.ok(body.includes(PACK_HEADINGS.faq));
  assert.ok(body.includes(PACK_HEADINGS.markup));

  // Code 6 and final read 4: the download of a report with no website has no hidden code, and no owner's line about it.
  const noSite = await (await fetch(`${env.base}/grade/nositeAAAAAAAAAAAAAAAA/fix-pack.txt`, { redirect: 'manual' })).text();
  assert.equal(noSite.includes(PACK_HEADINGS.markup), false);
  assert.equal(noSite.includes(FAQ_CODE_NO_WEBSITE), false);

  assert.equal((await fetch(`${env.base}/grade/bad/fix-pack.txt`, { redirect: 'manual' })).status, 404);
  assert.equal((await fetch(`${env.base}/grade/nopeAAAAAAAAAAAAAAAAAA/fix-pack.txt`, { redirect: 'manual' })).status, 404);
});

// ---- polish after the live judge test: one sentence for every kind of service word ---------------------------------------

test('polish: the plain description and the FAQ answer read right for every kind of service word', () => {
  const cases = [
    ['A Little Loving Care', 'bakery', 'Franklin', 'TN', 'A Little Loving Care: bakery in Franklin, TN.'],
    ['All Pipes, LLC', 'plumbers', 'Nashville', 'TN', 'All Pipes, LLC: plumbers in Nashville, TN.'],
    ["Marisol's Home Cleaning", 'house cleaners', 'Tallahassee', 'FL', "Marisol's Home Cleaning: house cleaners in Tallahassee, FL."],
    ['Clean Slate', 'Pressure washing', 'Tampa', 'FL', 'Clean Slate: pressure washing in Tampa, FL.'],
    ['Acme Roofing', 'roofing', 'Nashville', 'TN', 'Acme Roofing: roofing in Nashville, TN.'],
    ['Bright Smiles', 'dentist', 'Franklin', 'TN', 'Bright Smiles: dentist in Franklin, TN.'],
    ['Shear Joy', 'hair salon', 'Memphis', 'TN', 'Shear Joy: hair salon in Memphis, TN.'],
  ];
  for (const [name, service, city, state, sentence] of cases) {
    const f = { name, service, city, state, phone: '(615) 555-0100' };
    assert.equal(gbpDescription(f), sentence);
    assert.equal(faqPairs(f)[0].answer, sentence);
    const all = everything(f);
    assert.equal(/ offers? /u.test(all), false, `${service}: nothing "offers"`);
    assert.equal(all.includes('is one of the'), false);
    assert.equal(all.includes(`Serving ${city}`), false, 'the city is already in the sentence');
    assert.ok(fixPackText(f).includes(sentence), 'the text download has the same sentence');
  }
});

test('polish: "Serving ..." follows the plain description only for a typed service area that is not the city (C8)', () => {
  const f = { name: 'A Little Loving Care', service: 'bakery', city: 'Franklin', state: 'TN' };
  assert.equal(gbpDescription({ ...f, serviceArea: 'Williamson County' }), 'A Little Loving Care: bakery in Franklin, TN. Serving Williamson County.');
  for (const serviceArea of ['Franklin', 'franklin, tn', '', undefined]) {
    assert.equal(gbpDescription({ ...f, serviceArea }), 'A Little Loving Care: bakery in Franklin, TN.');
  }
  assert.equal(gbpDescription({ ...f, serviceArea: 'call 615-555-0199' }), 'A Little Loving Care: bakery in Franklin, TN.', 'never a phone number');
  // No city: the sentence ends after the service. No service: the name, then the place sentence, as before.
  assert.equal(gbpDescription({ name: 'A Little Loving Care', service: 'bakery' }), 'A Little Loving Care: bakery.');
  assert.equal(gbpDescription({ ...f, service: '' }), 'A Little Loving Care. Serving Franklin, TN.');
  // The owner's own words are used exactly as before, with the place sentence after them.
  assert.equal(gbpDescription({ ...f, about: 'We bake bread and cakes every morning' }), 'We bake bread and cakes every morning. Serving Franklin, TN.');
});
