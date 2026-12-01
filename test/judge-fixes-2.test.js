/**
 * Judge-test fixes, part 2 (2026-12-01), items A to I. No network: the 404 test starts the app on a temporary data
 * folder and asks it for a page that isn't there.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';

import {
  isShortOwnerName, sameBusinessName, createNameGroups, isStreetAddress,
} from '../server/lib/answer-names.js';
import { analyzeAnswer } from '../server/lib/name-match.js';
import { isOwnerName } from '../server/lib/competitor-name.js';
import { namedCompetitors } from '../server/lib/named-competitors.js';
import { shareOfVoice } from '../server/lib/agency-report.js';
import { reportPage, printPage, reportCsvFor, noAnswerLine } from '../server/lib/grade-html.js';
import { freeQuestion, extraQuestions, servicePhrase } from '../server/lib/grader.js';
import { reviewTemplates, CARD_TIPS, CARD_HELP, CARD_PRINT_HELP } from '../server/lib/review-kit.js';
import { checkById } from '../server/lib/grade-checks.js';
import { createApp, NOT_FOUND_CHECK_TEXT, NOT_FOUND_CHECK_HREF } from '../server/app.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = rel => fs.readFile(path.join(ROOT, rel), 'utf8');
const START = Date.UTC(2026, 11, 1, 18, 0, 0);
const AT = new Date(START).toISOString();
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');
const NASHVILLE = { city: 'Nashville', state: 'TN' };

const cleanups = [];
after(async () => {
  let first = null;
  for (const fn of cleanups.reverse()) {
    try {
      await fn();
    } catch (err) {
      if (first === null) first = err;
    }
  }
  if (first !== null) throw first;
});

/** A stored answer, read the way the grader reads it (`analyzeAnswer`). */
function entry(input, prompt, text, extra = {}) {
  const business = { name: input.name, city: input.city, state: input.state, service: input.service, website: input.website };
  return {
    prompt, provider: 'anthropic', model: 'stub', webSearch: true, answer: text, at: AT,
    ...analyzeAnswer(text, business), ...extra,
  };
}

function grade(input, ai, extra = {}) {
  return {
    id: 'judgeTwoAAAAAAAAAAAAAA', status: 'done', input, createdAt: AT, finishedAt: AT, steps: [], facts: null,
    found: { phone: '', hours: [], address: '', website: input.website ?? '', reviewsLink: '' },
    results: [], ai, aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null, ...extra,
  };
}

// ---- A. the owner's own name, written shorter ------------------------------------------------------------------------

const OWNER_ROWS = [
  ['Hyde Brothers', 'Hyde Brothers Booksellers', { city: 'Fort Wayne', state: 'IN' }],
  ['Mr. Rooter Plumbing', 'Mr. Rooter Plumbing of South Nashville', NASHVILLE],
  ['Ace Hardware', 'Ace Hardware of Franklin', { city: 'Franklin', state: 'TN' }],
];
const NOT_OWNER_ROWS = [
  ['Green Hills', 'Green Hills Family Dentistry', NASHVILLE],
  ['Green Hills', 'Green Hills Dental', NASHVILLE],
  ['South Nashville', 'South Nashville Plumbing', NASHVILLE],
  ['12 South', '12 South Taproom', NASHVILLE],
  ['State Farm', 'State Farm Jane Doe Agency', NASHVILLE],
  ['Keller Williams', 'Keller Williams Realty Nashville', NASHVILLE],
  ['The Home Depot', 'Home Depot Pro', NASHVILLE],
  ['Smith Plumbing', 'Smith Plumbing Supply', NASHVILLE],
  ['Hyde', 'Hyde Brothers Booksellers', { city: 'Fort Wayne', state: 'IN' }],
];

test('judge A: the owner\'s name written shorter counts as the owner (every row of the first table)', () => {
  for (const [said, owner, ctx] of OWNER_ROWS) {
    assert.equal(isShortOwnerName(said, owner, ctx), true, `${said} / ${owner}`);
    assert.equal(isOwnerName(said, owner, ctx), true, `isOwnerName: ${said}`);
    const r = analyzeAnswer(`1. ${said}\n2. Other Shop`, { name: owner, ...ctx, service: 'stores' });
    assert.equal(r.named, true, `named: ${said}`);
    assert.equal(r.position, 1, `place: ${said}`);
    assert.equal(r.competitors.includes(said), false, `not another business: ${said}`);
  }
});

test('judge A: never the owner (every row of the second table)', () => {
  for (const [said, owner, ctx] of NOT_OWNER_ROWS) {
    assert.equal(isShortOwnerName(said, owner, ctx), false, `${said} / ${owner}`);
  }
  // When the answer's name is the longer one, today's rule decides: nothing new matches.
  assert.equal(isShortOwnerName('Hyde Brothers Booksellers Annex', 'Hyde Brothers Booksellers', {}), false);
});

test('judge A (property): a one-word answer name never matches by the shorter-name rule', () => {
  const word = fc.stringMatching(/^[A-Za-z']{1,12}$/u);
  fc.assert(fc.property(word, fc.array(word, { minLength: 1, maxLength: 5 }), (one, rest) => {
    assert.equal(isShortOwnerName(one, [one, ...rest].join(' '), {}), false);
  }), { numRuns: 300 });
});

test('judge A: a report whose answer says "Hyde Brothers" shows the owner as named, at its place, with no "Hyde Brothers" row', () => {
  const input = { name: 'Hyde Brothers Booksellers', city: 'Fort Wayne', state: 'IN', service: 'used bookstore', website: '' };
  const text = '1. Mad Anthony Books - Rare books.\n2. Hyde Brothers - Used books since 1990.\n3. Half Price Books';
  const g = grade(input, [entry(input, freeQuestion(input), text)]);
  assert.equal(g.ai[0].named, true);
  assert.equal(g.ai[0].position, 2);
  const html = reportPage(g, { leadGate: false });
  assert.ok(html.includes('<li class="grade-you"><strong>Hyde Brothers</strong> (you)</li>'));
  assert.equal(html.includes('<li>Hyde Brothers</li>'), false);
  assert.ok(/and yours was 2nd/u.test(html));
  assert.equal(shareOfVoice(g).rows.some(r => !r.own && /Hyde/u.test(r.name)), false);
  assert.equal(shareOfVoice(g).rows.find(r => r.own).count, 1);
  assert.equal(namedCompetitors(g).rows.some(r => /Hyde/u.test(r.name)), false);
});

// ---- B. two spellings of one other business are one row --------------------------------------------------------------

const FRANKLIN = { city: 'Franklin', state: 'TN' };

test('judge B: the merges that must happen, in both orders', () => {
  for (const [a, b] of [['Perenn', 'Perenn Bakery'], ["Merridee's", "Meridee's Breadbasket"], ['Joe Bakery', 'The Joe Bakery'], ['Hollister Plumbing', 'Holister Plumbing']]) {
    assert.equal(sameBusinessName(a, b, FRANKLIN), true, `${a} / ${b}`);
    assert.equal(sameBusinessName(b, a, FRANKLIN), true, `${b} / ${a}`);
  }
});

test('judge B: never the same business, in both orders', () => {
  for (const [a, b] of [
    ['Franklin Bakery', 'Franklin Cafe'], ['Studio 1', 'Studio 11'], ['Miller Plumbing', 'Hiller Plumbing'],
    ['Franklin', 'Franklin Bakery'], ['Perenn Bakery', 'Perenn Bakery Supply Store'],
  ]) {
    assert.equal(sameBusinessName(a, b, FRANKLIN), false, `${a} / ${b}`);
    assert.equal(sameBusinessName(b, a, FRANKLIN), false, `${b} / ${a}`);
  }
});

test('judge B: no chaining: a name joins a group only if it matches the group\'s first name', () => {
  assert.equal(sameBusinessName('Perenn Bakery', 'Perenn Bakery Co', FRANKLIN), true);
  assert.equal(sameBusinessName('Perenn', 'Perenn Bakery Co', FRANKLIN), false);
  const groups = createNameGroups(FRANKLIN);
  const a = groups.add('Perenn');
  const b = groups.add('Perenn Bakery');
  const c = groups.add('Perenn Bakery Co');
  assert.equal(a, b);
  assert.notEqual(a, c);
});

const BAKERY = { name: 'A Little Loving Care', city: 'Franklin', state: 'TN', service: 'bakery', website: '' };
const plainAnswer = (names, extra = {}) => ({
  prompt: freeQuestion(BAKERY), provider: 'anthropic', model: 'stub', webSearch: true, at: AT,
  answer: names.join(', '), named: false, position: null, total: names.length, competitors: names, ...extra,
});

test('judge B: one answer with both spellings counts once, in both tables', () => {
  const g = grade(BAKERY, [plainAnswer(['Perenn', 'Perenn Bakery', 'Ridge Cafe']), plainAnswer(['Ridge Cafe'])]);
  const voice = shareOfVoice(g).rows.filter(r => /Perenn/u.test(r.name));
  assert.equal(voice.length, 1);
  assert.equal(voice[0].count, 1);
  const rows = namedCompetitors(g).rows.filter(r => /Perenn/u.test(r.name));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].count, 1);
});

test('judge B: the row shows the spelling used most (ties: the longer one)', () => {
  const most = grade(BAKERY, [plainAnswer(['Perenn']), plainAnswer(['Perenn']), plainAnswer(['Perenn Bakery'])]);
  assert.equal(shareOfVoice(most).rows.find(r => /Perenn/u.test(r.name)).name, 'Perenn');
  assert.equal(shareOfVoice(most).rows.find(r => /Perenn/u.test(r.name)).count, 3);
  assert.equal(namedCompetitors(most).rows.find(r => /Perenn/u.test(r.name)).name, 'Perenn');
  const tie = grade(BAKERY, [plainAnswer(['Perenn']), plainAnswer(['Perenn Bakery'])]);
  assert.equal(shareOfVoice(tie).rows.find(r => /Perenn/u.test(r.name)).name, 'Perenn Bakery');
  assert.equal(namedCompetitors(tie).rows.find(r => /Perenn/u.test(r.name)).name, 'Perenn Bakery');
  const merridee = grade(BAKERY, [plainAnswer(["Merridee's"]), plainAnswer(["Meridee's Breadbasket"]), plainAnswer(["Meridee's Breadbasket"])]);
  const row = shareOfVoice(merridee).rows.filter(r => /eridee/u.test(r.name));
  assert.equal(row.length, 1);
  assert.equal(row[0].name, "Meridee's Breadbasket");
  assert.equal(row[0].count, 3);
});

// ---- C. a street address is not a business ---------------------------------------------------------------------------

test('judge C: street addresses are dropped; names that look a little like them are kept', () => {
  for (const name of ['615 Plumbing', '100 Oaks Plaza', '5 Star Drive', '1st Street Bakery', 'Fifth Avenue Florist']) {
    assert.equal(isStreetAddress(name), false, name);
  }
  for (const name of ['4500 Harding Pike', '900 Library Plaza, Fort Wayne', '123 Main Street Nashville TN', '2021 Broadway Ave, Suite 4']) {
    assert.equal(isStreetAddress(name), true, name);
  }
  const g = grade(BAKERY, [plainAnswer(['Perenn Bakery', '900 Library Plaza, Fort Wayne', '4500 Harding Pike'])]);
  assert.equal(shareOfVoice(g).rows.some(r => /Plaza|Pike/u.test(r.name)), false);
  assert.equal(namedCompetitors(g).rows.some(r => /Plaza|Pike/u.test(r.name)), false);
});

// ---- D. "It listed N businesses" equals the rows shown -----------------------------------------------------------------

const ZEPHYR = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };

test('judge D: with an address and a double spelling, every count equals the rows printed, on all four places', () => {
  const text = [
    '1. Zephyr Plumbing - Water heaters.',
    '2. Perenn Plumbing - Leaks fixed.',
    '3. 4500 Harding Pike',
    '4. Perenn - Leaks again.',
    '5. Ridge Drains - Drain work.',
  ].join('\n');
  const g = grade(ZEPHYR, [entry(ZEPHYR, freeQuestion(ZEPHYR), text)]);
  assert.equal(g.ai[0].named, true);
  const rowsOf = html => {
    const ol = /<ol class="grade-competitors">([\s\S]*?)<\/ol>/u.exec(html)?.[1] ?? '';
    return [...ol.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gu)].map(m => m[1].replace(/<[^>]*>/gu, '').replace(/ \(you\)$/u, ''));
  };
  for (const [name, html] of [['report', reportPage(g, { leadGate: false })], ['print', printPage(g, {})]]) {
    const rows = rowsOf(html);
    assert.ok(rows.length > 0, name);
    assert.equal(rows.some(r => /Harding Pike/u.test(r)), false, `${name}: no address`);
    assert.equal(rows.filter(r => /Perenn/u.test(r)).length, 1, `${name}: one row for both spellings`);
    // Every "It listed N businesses" on the page (the free view and "Every answer") says the number of rows.
    const counts = [...html.matchAll(/It listed (\d+) business/gu)].map(m => Number(m[1]));
    assert.ok(counts.length >= 2, `${name}: the free view and "Every answer"`);
    for (const n of counts) assert.equal(n, rows.length, `${name}: ${n} vs ${rows.length}`);
    // The CSV lists the same names in the same order.
    assert.ok(reportCsvFor(g).includes(rows.map(r => r.replace(/&#39;/gu, "'").replace(/&amp;/gu, '&')).join('; ')), name);
  }
});

// ---- E. "still answering" and "didn't answer" never contradict the page ------------------------------------------------

const [Q2, Q3] = extraQuestions(ZEPHYR);
const Q1 = freeQuestion(ZEPHYR);
const plain = (prompt, extra = {}) => ({
  prompt, provider: 'anthropic', model: 'stub', webSearch: true, at: AT, answer: '1. Ace Plumbing\n2. Ridge Drains',
  named: false, position: null, total: 2, competitors: ['Ace Plumbing', 'Ridge Drains'], ...extra,
});
const withChatGptOnFirst = extra => grade(ZEPHYR, [
  plain(Q1), plain(Q2, { extra: true }), plain(Q3, { extra: true }), plain(Q1, { provider: 'chatgpt', second: true }),
], extra);
const page = (g, secondPending = []) => reportPage(g, { leadGate: false, secondPending });

test('judge E: an assistant with its first answer on the page and other questions pending is "still answering the other questions"', () => {
  const html = page(withChatGptOnFirst(), ['chatgpt']);
  assert.ok(html.includes(esc('ChatGPT is still answering the other questions. This page updates by itself.')));
  // The free view shows only the first question: it doesn't name ChatGPT as still answering at all.
  assert.equal(html.includes(esc('ChatGPT is still answering. This page updates by itself.')), false);
  assert.equal(html.includes(esc("ChatGPT didn't answer")), false);
});

test('judge E: under one question, one that answered others but not this one "didn\'t answer this question in time"', () => {
  const html = page(withChatGptOnFirst({ secondMissed: [{ provider: 'chatgpt', prompt: Q2 }] }));
  assert.ok(html.includes(esc("ChatGPT didn't answer this question in time.")));
  assert.equal(html.includes(esc("ChatGPT didn't answer in time.")), false);
  assert.equal(noAnswerLine('ChatGPT', true), "ChatGPT didn't answer this question in time.");
});

test('judge E: one that answered nothing keeps "didn\'t answer in time"', () => {
  const html = page(withChatGptOnFirst({ secondMissed: [{ provider: 'grok', prompt: Q1 }] }));
  assert.ok(html.includes(esc("Grok didn't answer in time.")));
  assert.equal(html.includes(esc("Grok didn't answer this question in time.")), false);
  assert.equal(noAnswerLine('Grok', false), "Grok didn't answer in time.");
});

test('judge E: two assistants in different states on one page, each in its one state', () => {
  const html = page(withChatGptOnFirst({ secondMissed: [{ provider: 'grok', prompt: Q1 }, { provider: 'grok', prompt: Q2 }] }), ['chatgpt']);
  assert.ok(html.includes(esc('ChatGPT is still answering the other questions. This page updates by itself.')));
  assert.ok(html.includes(esc("Grok didn't answer in time.")));
  assert.equal(html.includes(esc("ChatGPT didn't answer")), false);
  assert.equal(/Grok (?:is|and)[^<]*still answering/u.test(html), false);
});

// ---- F. wording that fits any local business --------------------------------------------------------------------------

test('judge F: one-word places make a plural; a used bookstore is "used bookstores"', () => {
  assert.equal(servicePhrase('used bookstore').named, 'used bookstores');
  for (const [word, plural] of [
    ['bookstore', 'bookstores'], ['bakery', 'bakeries'], ['market', 'markets'], ['gallery', 'galleries'], ['salon', 'salons'],
    ['studio', 'studios'], ['cafe', 'cafes'], ['restaurant', 'restaurants'], ['pharmacy', 'pharmacies'],
    ['nursery', 'nurseries'], ['boutique', 'boutiques'], ['gym', 'gyms'], ['brewery', 'breweries'], ['florist', 'florists'],
  ]) {
    assert.equal(servicePhrase(word).named, plural, word);
  }
  assert.equal(freeQuestion({ city: 'Fort Wayne', state: 'IN', service: 'used bookstore' }).includes('used bookstore businesses'), false);
});

test('judge F: no "who to hire" or "the job"; the call button example is "Call or visit us"', () => {
  const t = reviewTemplates({ name: 'Hyde Brothers Booksellers', link: 'https://g.page/r/abc/review' });
  const texts = [t.sms, t.smsLong, t.email, t.thanks, ...CARD_TIPS, CARD_HELP, CARD_PRINT_HELP, checkById('call-button').fix];
  const g = grade(BAKERY, [plainAnswer(['Perenn'])], { results: [{ id: 'call-button', result: 'fail', earned: 0, detail: '' }] });
  texts.push(reportPage(g, { leadGate: false }).replace(/<[^>]*>/gu, ' '));
  for (const text of texts) assert.equal(/who to hire|\bthe job\b/iu.test(text), false, text.slice(0, 80));
  assert.ok(t.smsLong.includes('choose where to go or who to call'));
  assert.ok(t.email.includes('choose where to go or who to call'));
  assert.ok(checkById('call-button').fix.includes('"Call or visit us"'));
  assert.ok(CARD_PRINT_HELP.includes('after the visit or the work'));
});

// ---- G. wording rules on the other pages ------------------------------------------------------------------------------

const UNCONTRACTED = /\b(?:do not|does not|did not|is not|are not|was not|cannot|will not|could not|we are|it is|there is|that is all)\b/iu;

test('judge G: the listing form names its button, and "tap" everywhere on the listing pages', async () => {
  const riseHtml = await read('server/lib/rise-html.js');
  assert.ok(riseHtml.includes('Fill in your business details, then tap Confirm and send for review. Nobody can see it until we review it.'));
  const riseRoute = await read('server/routes/rise.js');
  assert.ok(riseRoute.includes('Please fix the highlighted fields, then tap Confirm and send for review again.'));
  for (const src of [riseHtml, riseRoute]) assert.equal(/\bpress (?:Confirm|Check)/u.test(src), false);
});

test('judge G: contractions on /rise, /verified, the verify steps, listing messages, health fix lines and the AI check history', async () => {
  for (const file of ['server/routes/verify.js', 'server/lib/rise-html.js', 'server/routes/rise.js', 'server/routes/listings.js',
    'server/lib/seance-html.js', 'server/lib/health-signals.js', 'server/lib/health-map.js', 'server/routes/seance.js']) {
    const src = await read(file);
    // Code lines only (comments are not page text).
    for (const line of src.split('\n').filter(l => !/^\s*(?:\/\/|\/\*|\*)/u.test(l))) {
      // Left as they are (owner decisions): the Stripe product name, and the API error JSON.
      if (/does not renew by itself\)|Séance is not connected/u.test(line)) continue;
      assert.equal(UNCONTRACTED.test(line), false, `${file}: ${line.trim().slice(0, 100)}`);
    }
  }
});

test('judge G: "press" is "tap" on public pages; the health map pop-up has no dash; "That\'s all" (title kept)', async () => {
  const gradeHtml = await read('server/lib/grade-html.js');
  for (const line of gradeHtml.split('\n').filter(l => !/^\s*(?:\/\/|\/\*|\*)/u.test(l))) {
    assert.equal(/\bpress (?:Check|Run|Confirm|Save)/u.test(line), false, line.trim().slice(0, 80));
  }
  const map = await read('server/lib/health-map.js');
  assert.ok(map.includes('This one’s good. No changes needed.'));
  assert.equal(/drill-fix-good">[^<]*[\u2013\u2014]/u.test(map), false);
  const route = await read('server/routes/grade.js');
  assert.ok(route.includes(`{ heading: "That's all for today" }`));
  assert.ok(route.includes(`{ heading: "That's all for this report" }`));
  assert.ok(route.includes("messagePage('That is all for today'"), 'the page title stays (V142)');
  assert.ok(route.includes("We're keeping the rest of today's AI checks for new reports."));
});

// ---- H. home page on a phone, and the 404 page -------------------------------------------------------------------------

async function startApp(config) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-judge2-'));
  for (const name of ['listings.json', 'categories.json']) await fs.copyFile(path.join(ROOT, 'data', name), path.join(dir, name));
  const app = createApp({ dataDir: dir, config: { baseUrl: 'http://example.test', graderSecret: 'test-secret', demoMode: false, ...config } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  cleanups.push(async () => {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test('judge H: "Page not found" links to the free check only while the check is on', async () => {
  const on = await (await fetch(`${await startApp({ graderEnabled: true })}/no-such-page`)).text();
  assert.ok(on.includes(`<a href="${NOT_FOUND_CHECK_HREF}">${NOT_FOUND_CHECK_TEXT}</a>`));
  assert.ok(on.includes('Back to the directory'));
  const off = await (await fetch(`${await startApp({ graderEnabled: false })}/no-such-page`)).text();
  assert.equal(off.includes(NOT_FOUND_CHECK_TEXT), false);
  assert.ok(off.includes('Page not found'));
});

test('judge H: the "Category" label stays on one line, and a button link keeps dark text on hover', async () => {
  const css = await read('public/css/style.css');
  assert.ok(css.includes('.filters label { white-space: nowrap; overflow-wrap: normal; word-break: keep-all; }'));
  assert.ok(css.includes('.button:hover, .button:focus-visible, a.button:hover, a.button:focus-visible, button.button:hover { color: var(--color-button-text); }'));
});

// ---- I. true notes -----------------------------------------------------------------------------------------------------

test('judge I: the mcp comment is true, and the README never gives 3 as the GRADE_MAIN_ASKS default', async () => {
  const mcp = await read('mcp/index.js');
  assert.equal(/not wired/iu.test(mcp), false);
  assert.ok(mcp.includes('server/routes/mcp.js'));
  const readme = await read('README.md');
  const lines = readme.split('\n').filter(l => l.includes('GRADE_MAIN_ASKS'));
  assert.ok(lines.length >= 3);
  for (const line of lines) {
    assert.equal(/GRADE_MAIN_ASKS=3` \(the default\)|default `GRADE_MAIN_ASKS=3`|`GRADE_MAIN_ASKS` \| `3`/u.test(line), false, line.slice(0, 120));
  }
  assert.ok(lines.some(l => l.includes('`GRADE_MAIN_ASKS` | `1`')));
  assert.ok(lines.some(l => l.includes('`GRADE_MAIN_ASKS=1` (the default)')));
  assert.ok(lines.some(l => l.includes('the default `GRADE_MAIN_ASKS=1`')));
});
