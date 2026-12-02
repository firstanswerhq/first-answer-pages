/**
 * Judge-test fixes, part 1 (2026-12-01): the items that need no running app. Item 1's "the report doesn't wait" test
 * is in grade-load.test.js, items 3 and 7 are in grade-signals-flow.test.js, item 6 is in grade-fair-use.test.js and
 * item 9 is the size check in health-interact.test.js. No network.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  configFromEnv, parseSecondOpinionTimeout, DEFAULT_SECOND_OPINION_TIMEOUT_MS,
} from '../server/lib/config.js';
import { freeQuestion, SECOND_OPINION_TIMEOUT_MS } from '../server/lib/grader.js';
import {
  reportPage, scoreCountsLine, repeatCheckPage, repeatCheckLines, REPEAT_NOT_YOURS_LINE,
} from '../server/lib/grade-html.js';
import { gbpDescription, faqPairs, fixPackText, suggestedSummary, plainDescription } from '../server/lib/fix-kit.js';

const START = Date.UTC(2026, 11, 1, 18, 0, 0);
const AT = new Date(START).toISOString();
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');

const answer = (named, extra = {}) => ({
  prompt: freeQuestion(INPUT), provider: 'anthropic', model: 'stub', webSearch: true,
  answer: named ? '1. Zephyr Plumbing\n2. Ace Plumbing' : '1. Ace Plumbing\n2. Ridge Drains',
  named, position: named ? 1 : null, total: 2, competitors: named ? ['Ace Plumbing'] : ['Ace Plumbing', 'Ridge Drains'], at: AT, ...extra,
});

function grade({ named = [true], extra = {}, label = 'Claude' } = {}) {
  return {
    id: 'judgeOneAAAAAAAAAAAAAA', status: 'done', input: INPUT, createdAt: AT, finishedAt: AT, steps: [], facts: null,
    found: { phone: '(615) 555-0142', hours: [], address: '', website: INPUT.website, reviewsLink: '' },
    results: [{ id: 'title-city-service', result: 'fail', earned: 0, detail: 'No city in the title.' }],
    ai: named.map(n => answer(n)), aiMain: { provider: 'anthropic', label, state: 'ok' }, score: null, ...extra,
  };
}

// ---- 1. second opinions get 45 seconds --------------------------------------------------------------------------------

test('judge 1: a second opinion may take 45 seconds by default; SECOND_OPINION_TIMEOUT_MS is read and bounded', () => {
  assert.equal(DEFAULT_SECOND_OPINION_TIMEOUT_MS, 45000);
  assert.equal(SECOND_OPINION_TIMEOUT_MS, 45000, 'the grader default');
  assert.equal(parseSecondOpinionTimeout(undefined), 45000);
  assert.equal(parseSecondOpinionTimeout(''), 45000);
  for (const ok of ['1000', '45000', '60000', '120000']) assert.equal(parseSecondOpinionTimeout(ok, () => {}), Number(ok), ok);
  for (const bad of ['999', '120001', '0', '-5000', '45000.5', '45s', 'abc', ' 1e4', '0045000']) {
    const warned = [];
    assert.equal(parseSecondOpinionTimeout(bad, m => warned.push(m)), 45000, bad);
    assert.equal(warned.length, 1, bad);
  }
  const warned = [];
  parseSecondOpinionTimeout('soonish', m => warned.push(m));
  assert.equal(warned[0].includes('soonish'), false, 'the value is never echoed');
  assert.equal(configFromEnv({}, { warn: () => {} }).secondOpinionTimeoutMs, 45000);
  assert.equal(configFromEnv({ SECOND_OPINION_TIMEOUT_MS: '30000' }, { warn: () => {} }).secondOpinionTimeoutMs, 30000);
  assert.equal(configFromEnv({ SECOND_OPINION_TIMEOUT_MS: '500' }, { warn: () => {} }).secondOpinionTimeoutMs, 45000);
});

// ---- 2. an assistant is never shown in two states ---------------------------------------------------------------------

// Part 1b item 1, part 2c item 1: the sentences exactly as the page prints them: the assistant's name escaped and a
// plain apostrophe. A "not shown" check looks for BOTH spellings (and any ending), so it can never pass just because
// the page wrote the apostrophe another way.
const MISSED = name => `${name} didn't answer in time.`;
const STILL = text => esc(text);
const showsMissed = (html, name) => html.includes(`${name} didn't answer`) || html.includes(`${name} didn&#39;t answer`);
const missed = (...providers) => ({ secondMissed: providers.map(provider => ({ provider, prompt: freeQuestion(INPUT) })) });
const page = (g, secondPending = []) => reportPage(g, { leadGate: false, secondPending });

test('judge 2: pending only shows "still answering" and no "didn\'t answer in time"', () => {
  const html = page(grade(), ['chatgpt']);
  assert.ok(html.includes(STILL('ChatGPT is still answering. This page updates by itself.')));
  assert.equal(showsMissed(html, 'ChatGPT'), false);
});

test('judge 2: missed only shows "didn\'t answer in time" and no "still answering"', () => {
  const html = page(grade({ extra: missed('chatgpt') }));
  assert.ok(html.includes(MISSED('ChatGPT')));
  assert.equal(html.includes('still answering'), false);
});

test('judge 2: one of each: each assistant in its own one state', () => {
  const html = page(grade({ extra: missed('chatgpt') }), ['grok']);
  assert.ok(html.includes(MISSED('ChatGPT')));
  assert.ok(html.includes(STILL('Grok is still answering. This page updates by itself.')));
  assert.equal(showsMissed(html, 'Grok'), false);
  assert.equal(html.includes('ChatGPT and Grok are still answering'), false);
});

test('judge 2: an assistant that missed question 1 while its other questions are pending shows only as still answering', () => {
  const html = page(grade({ extra: missed('chatgpt', 'grok') }), ['chatgpt', 'grok']);
  assert.ok(html.includes(STILL('ChatGPT and Grok are still answering. This page updates by itself.')));
  assert.equal(showsMissed(html, 'ChatGPT'), false);
  assert.equal(showsMissed(html, 'Grok'), false);
  // Once nothing of theirs is pending, the missed line shows.
  assert.ok(page(grade({ extra: missed('chatgpt') }), ['grok']).includes(MISSED('ChatGPT')));
});

// ---- 4. the score line when the question was asked once ---------------------------------------------------------------

test('judge 4: asked once, the score line says what the scored assistant did', () => {
  assert.equal(scoreCountsLine(grade({ named: [true] })), 'Your score counts only the first question, asked once: Claude named you.');
  assert.equal(scoreCountsLine(grade({ named: [false] })), "Your score counts only the first question, asked once: Claude didn't name you.");
  assert.equal(scoreCountsLine(grade({ named: [true], label: 'ChatGPT' })), 'Your score counts only the first question, asked once: ChatGPT named you.');
  assert.equal(scoreCountsLine(grade({ named: [true] })).includes('1 of 1'), false);
  // Several asks keep their wording.
  assert.equal(scoreCountsLine(grade({ named: [true, false] })), 'Your score counts only the first question, asked 2 times: 1 of 2.');
  assert.equal(scoreCountsLine(grade({ named: [true, true] })), 'Your score counts only the first question, asked 2 times: both.');
});

// ---- 5. "checked recently" for someone who didn't run the check -------------------------------------------------------

test('judge 5: without the link the page says the report is private; with the link nothing changes', () => {
  const at = { gradeId: 'judgeOneAAAAAAAAAAAAAA', checkedAt: AT, againAt: new Date(START + 7 * 86400000).toISOString() };
  assert.equal(REPEAT_NOT_YOURS_LINE, 'Someone already ran this check, so the report is private to them. If that was you, open the link you saved, or use the same phone or computer.');
  assert.ok(REPEAT_NOT_YOURS_LINE.length <= 160);
  const other = repeatCheckPage({ ...at, showLink: false });
  assert.ok(other.includes(esc(REPEAT_NOT_YOURS_LINE)));
  assert.equal(other.includes('Open that report and use Check again'), false);
  assert.equal(other.includes('/grade/judgeOneAAAAAAAAAAAAAA'), false);
  const mine = repeatCheckPage({ ...at, showLink: true });
  assert.ok(mine.includes('Open that report and use Check again to see your website changes.'));
  assert.equal(mine.includes(esc(REPEAT_NOT_YOURS_LINE)), false);
  // The date lines are the same on both.
  const lines = repeatCheckLines(at);
  for (const line of [lines[0], lines[2]]) {
    assert.ok(other.includes(esc(line)), line);
    assert.ok(mine.includes(esc(line)), line);
  }
});

// ---- 8. one description sentence for every kind of business -----------------------------------------------------------

test('judge 8: "{Name}: {service} in {City}, {ST}." for every kind of business, with no "Serving" sentence', () => {
  const base = { name: 'A Little Loving Care', city: 'Franklin', state: 'TN' };
  for (const [service, inSentence] of [
    ['plumbers', 'plumbers'], ['bakery', 'bakery'], ['pressure washing', 'pressure washing'], ['house cleaners', 'house cleaners'],
    ['dentist', 'dentist'], ['hair salon', 'hair salon'], ['roofing', 'roofing'],
  ]) {
    const f = { ...base, service };
    const want = `A Little Loving Care: ${inSentence} in Franklin, TN.`;
    assert.equal(gbpDescription(f), want, service);
    assert.equal(faqPairs(f)[0].answer, want, `FAQ: ${service}`);
    assert.equal(plainDescription(f), want);
    assert.ok(fixPackText(f).includes(want), `text download: ${service}`);
    for (const text of [gbpDescription(f), faqPairs(f)[0].answer, fixPackText(f)]) {
      assert.equal(/ offers |Serving Franklin/u.test(text), false, `${service}: ${text}`);
    }
  }
  assert.equal(gbpDescription({ name: 'All Pipes, LLC', service: 'plumbers', city: 'Nashville', state: 'TN' }), 'All Pipes, LLC: plumbers in Nashville, TN.');
  assert.equal(gbpDescription({ ...base, service: 'bakery' }), 'A Little Loving Care: bakery in Franklin, TN.');
  // The search summary reads the same way.
  assert.ok(suggestedSummary({ ...base, service: 'bakery' }).startsWith('A Little Loving Care: bakery in Franklin, TN.'));
});

test('judge 8: a service-area sentence only for a typed area that is not the city; own words are unchanged', () => {
  const f = { name: 'A Little Loving Care', service: 'bakery', city: 'Franklin', state: 'TN' };
  assert.equal(gbpDescription({ ...f, serviceArea: 'Williamson County' }), 'A Little Loving Care: bakery in Franklin, TN. Serving Williamson County.');
  assert.equal(faqPairs({ ...f, serviceArea: 'Williamson County' })[0].answer, 'A Little Loving Care: bakery in Franklin, TN. Serving Williamson County.');
  assert.equal(gbpDescription({ ...f, serviceArea: 'Franklin' }), 'A Little Loving Care: bakery in Franklin, TN.');
  assert.equal(gbpDescription({ ...f, serviceArea: 'franklin, tn' }), 'A Little Loving Care: bakery in Franklin, TN.');
  // The owner's own description: as before.
  assert.equal(gbpDescription({ ...f, about: 'We bake cakes for every party' }), 'We bake cakes for every party. Serving Franklin, TN.');
  assert.equal(faqPairs({ ...f, about: 'We bake cakes for every party' })[0].answer, 'We bake cakes for every party.');
});

// ---- 9. health-interact.js stays under its size check, with the same behavior --------------------------------------------

test('judge 9: health-interact.js is under 16,000 characters and keeps its drawing code', async () => {
  const { readFile } = await import('node:fs/promises');
  const js = await readFile(new URL('../public/js/health-interact.js', import.meta.url), 'utf8');
  assert.ok(js.length < 16000, String(js.length));
  // Only comments were shortened: the code the ship list added is still there.
  assert.ok(js.includes('const clear = rNode * 1.06 + 3 * 8 * scale + rSub + 4 * scale;'));
  assert.ok(js.includes("full: { view: 1000, off: 0, rMain: 280, rNode: 86, inward: false }"));
  for (const args of [...js.matchAll(/\.arc\(([^;]*)\);/gu)].map(m => m[1])) assert.match(args, /^[^,]+, [^,]+, Math\.max\(0, /u);
});

// ---- part 1b, item 8: small ones --------------------------------------------------------------------------------------

import { normalizeGradeInput, typedPage, TYPED_PATH_MAX } from '../server/lib/grader.js';
import { internalPages } from '../server/lib/health-signals.js';

test('judge 1b-8: the description sentence: no period before "in", no second city, no state twice', () => {
  const base = { name: 'A Little Loving Care', city: 'Franklin', state: 'TN' };
  assert.equal(plainDescription({ ...base, service: 'bakery.' }), 'A Little Loving Care: bakery in Franklin, TN.');
  assert.equal(gbpDescription({ ...base, service: 'bakery.' }), 'A Little Loving Care: bakery in Franklin, TN.');
  // Part 2e item 5: the city keeps its capitals.
  assert.equal(plainDescription({ ...base, service: 'bakery in franklin' }), 'A Little Loving Care: bakery in Franklin.');
  assert.equal(plainDescription({ ...base, city: 'Franklin, TN', service: 'bakery' }), 'A Little Loving Care: bakery in Franklin, TN.');
  assert.equal(faqPairs({ ...base, city: 'Franklin, TN', service: 'bakery' })[0].answer, 'A Little Loving Care: bakery in Franklin, TN.');
  // Only the city at the end counts, and only the typed state is dropped from the city.
  assert.equal(plainDescription({ ...base, service: 'franklin bakery' }), 'A Little Loving Care: franklin bakery in Franklin, TN.');
  assert.equal(plainDescription({ ...base, city: 'Franklin, KY', service: 'bakery' }), 'A Little Loving Care: bakery in Franklin, KY, TN.');
});

test('judge 1b-8: the 300 character limit on a typed path counts decoded characters', () => {
  const fields = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers' };
  const accented = normalizeGradeInput({ ...fields, website: `https://zephyr.example/${'\u00e9'.repeat(60)}/` });
  assert.equal(accented.ok, true);
  assert.ok(accented.input.websitePage, '60 accented letters are kept as a typed page');
  assert.notEqual(typedPage(accented.input), '');
  const long = normalizeGradeInput({ ...fields, website: `https://zephyr.example/${'\u00e9'.repeat(TYPED_PATH_MAX)}/` });
  assert.equal(long.ok, true);
  assert.equal('websitePage' in long.input, false, 'over 300 decoded characters: the home page is read');
});

test('judge 1b-8: a relative link on a typed page is resolved against the page that was read', () => {
  const input = { website: 'https://zephyr.example/' };
  const facts = { links: [{ href: 'drain-cleaning', text: 'Drain cleaning' }, { href: '/water-heaters', text: 'Water heaters' }] };
  const paths = found => internalPages({ input, facts, sitemapInfo: null, found }).map(p => p.path);
  assert.deepEqual(paths({ pageRead: true, website: 'https://zephyr.example/nashville/' }), ['/nashville/drain-cleaning', '/water-heaters']);
  assert.deepEqual(paths({ website: 'https://zephyr.example/' }), ['/drain-cleaning', '/water-heaters'], 'the root read: as before');
  assert.deepEqual(paths({ pageRead: true, website: 'https://other.example/nashville/' }), ['/drain-cleaning', '/water-heaters'], 'never another host');
});

// ---- part 2d, item 8: the description sentence and the page title ------------------------------------------------------

import { suggestedTitle } from '../server/lib/fix-kit.js';

test('part 2d 8: the description: trailing punctuation, a service that names the place, a city with its state', () => {
  const base = { name: 'A Little Loving Care', city: 'Franklin', state: 'TN' };
  // Part 2e item 5: the city keeps its capitals.
  assert.equal(plainDescription({ ...base, service: 'bakery in Franklin, TN' }), 'A Little Loving Care: bakery in Franklin, TN.');
  assert.equal(plainDescription({ ...base, service: 'bakery!' }), 'A Little Loving Care: bakery in Franklin, TN.');
  assert.equal(plainDescription({ ...base, service: 'bakery?!' }), 'A Little Loving Care: bakery in Franklin, TN.');
  assert.equal(plainDescription({ name: 'Capital Cakes', city: 'Washington, D.C.', state: 'DC', service: 'bakery' }), 'Capital Cakes: bakery in Washington, DC.');
});

test('part 2d 8: the suggested page title follows the same three rules', () => {
  const base = { name: 'A Little Loving Care', city: 'Franklin', state: 'TN' };
  assert.equal(suggestedTitle({ ...base, service: 'bakery.' }), 'A Little Loving Care | Bakery in Franklin, TN');
  assert.equal(suggestedTitle({ ...base, service: 'bakery in Franklin, TN' }), 'A Little Loving Care | Bakery in Franklin, TN');
  assert.equal(suggestedTitle({ ...base, city: 'Franklin, TN', service: 'bakery' }), 'A Little Loving Care | Bakery in Franklin, TN');
  assert.equal(suggestedTitle({ name: 'Capital Cakes', city: 'Washington, D.C.', state: 'DC', service: 'bakery' }), 'Capital Cakes | Bakery in Washington, DC');
});

// ---- part 2e, item 5: the description keeps the city's capitals -------------------------------------------------------

test('part 2e 5: a service that names the city keeps the city and state capitals, in the sentence and the summary', () => {
  const base = { name: 'A Little Loving Care', city: 'Franklin', state: 'TN' };
  assert.equal(plainDescription({ ...base, service: 'bakery in franklin, tn' }), 'A Little Loving Care: bakery in Franklin, TN.');
  assert.equal(plainDescription({ ...base, city: 'St. Louis', state: 'MO', service: 'bakery in st. louis' }), 'A Little Loving Care: bakery in St. Louis.');
  assert.equal(plainDescription({ ...base, service: 'plumbers in nashville and franklin' }), 'A Little Loving Care: plumbers in nashville and Franklin.');
  assert.ok(suggestedSummary({ ...base, service: 'bakery in franklin, tn' }).startsWith('A Little Loving Care: bakery in Franklin, TN.'));
  // A state code that is also a word ("IN") is only capitalized as the last word.
  assert.equal(plainDescription({ name: 'Hyde Brothers', city: 'Fort Wayne', state: 'IN', service: 'books in fort wayne' }), 'Hyde Brothers: books in Fort Wayne.');
});
