/**
 * addon-named-competitors: "Why AI may have picked them", under the "Who AI named" table. Tasks 1 to 6: the facts,
 * the AI's words, the owner-checks sentence, the HTML, the report pages, and the safety and unchanged-data checks.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

import {
  namedCompetitors, ownerChecksLine, wordsInAnswer, cleanWords, MAX_REASON_ROWS, WORDS_MAX,
} from '../server/lib/named-competitors.js';
import {
  competitorReasons, reasonFacts, REASONS_HEADING, OWN_WORDS_LINE, NO_REASON,
} from '../server/lib/named-competitors-html.js';
import { shareOfVoice } from '../server/lib/agency-report.js';
import { normalizeForMatch } from '../server/lib/seance.js';
import { reportPage, printPage } from '../server/lib/grade-html.js';

const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const len = s => Array.from(s).length;
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };

const A1 = [
  '1. Ace Plumbing - Family plumbers who fix leaks and drains fast.',
  '2. Ridge Drains - Drain cleaning across Nashville for many years.',
  '3. Zephyr Plumbing - Water heaters and repairs.',
].join('\n');
const A2 = [
  '1. Ridge Drains: Known for same-day drain work in town.',
  '2. Ace Plumbing (a team that answers the phone at night)',
].join('\n');

const answer = (text, extra = {}) => ({
  prompt: 'Who are the best plumbers in Nashville, TN? Name your top 5.', provider: 'anthropic', model: 'stub',
  answer: text, named: false, position: null, total: 0, competitors: [], at: new Date(START).toISOString(), ...extra,
});

function grade(ai, extra = {}) {
  return {
    id: 'reasonsAAAAAAAAAAAAAAA', status: 'done', input: INPUT,
    createdAt: new Date(START).toISOString(), finishedAt: new Date(START).toISOString(), steps: [], facts: null,
    found: { phone: '', hours: [], address: '', website: '', reviewsLink: '' },
    results: [], ai, aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null, ...extra,
  };
}

const TWO = () => grade([
  answer(A1, { named: true, position: 3, total: 3, competitors: ['Ace Plumbing', 'Ridge Drains'] }),
  answer(A2, { named: false, total: 2, competitors: ['Ridge Drains', 'Ace Plumbing'] }),
]);

// ---- task 1: the facts ----------------------------------------------------------------------------------------------

test('task 1: counts, missed and positions from a numbered fixture; Ace first', () => {
  const { total, missed, rows } = namedCompetitors(TWO());
  assert.equal(total, 2);
  assert.equal(missed, 1, 'one answer did not name the owner');
  assert.deepEqual(rows.map(r => r.name), ['Ace Plumbing', 'Ridge Drains']);
  const [ace, ridge] = rows;
  assert.deepEqual(
    { count: ace.count, total: ace.total, firstCount: ace.firstCount, topThreeCount: ace.topThreeCount, missedCount: ace.missedCount },
    { count: 2, total: 2, firstCount: 1, topThreeCount: 2, missedCount: 1 },
  );
  assert.equal(ridge.firstCount, 1);
  assert.equal(ridge.topThreeCount, 2);
  assert.equal(ridge.missedCount, 1);
});

test('task 1: the owner is never a row; no rows when no answer named another business', () => {
  for (const r of namedCompetitors(TWO()).rows) assert.notEqual(normalizeForMatch(r.name), normalizeForMatch(INPUT.name));
  const own = grade([answer('1. Zephyr Plumbing - Water heaters.', { named: true, position: 1, total: 1, competitors: ['zephyr plumbing'] })]);
  assert.deepEqual(namedCompetitors(own).rows, []);
  assert.deepEqual(namedCompetitors(grade([])).rows, []);
});

test('task 1: property: counts equal shareOfVoice, at most 5 rows, most-named first, owner excluded', () => {
  const pool = ['Ace Plumbing', 'Ridge Drains', 'Blue Pipe Co', 'Delta Rooter', 'Elm Street Plumbing', 'Fox Drain', 'Gold Leak Fix', 'Zephyr Plumbing'];
  const oneAnswer = fc.record({
    names: fc.uniqueArray(fc.constantFrom(...pool), { maxLength: 6 }),
    second: fc.boolean(),
  }).map(({ names, second }) => answer(
    names.map((n, i) => `${i + 1}. ${n} - Good local work done well.`).join('\n') || 'No names here.',
    {
      named: names.includes('Zephyr Plumbing'),
      competitors: names.filter(n => n !== 'Zephyr Plumbing').slice(0, 5),
      ...(second ? { provider: 'openai', second: true } : {}),
    },
  ));
  fc.assert(fc.property(fc.array(oneAnswer, { maxLength: 5 }), ai => {
    const g = grade(ai);
    const voice = shareOfVoice(g);
    const { total, rows } = namedCompetitors(g);
    assert.equal(total, voice.total);
    assert.ok(rows.length <= MAX_REASON_ROWS);
    for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i - 1].count >= rows[i].count, 'most-named first');
    for (const r of rows) {
      assert.notEqual(normalizeForMatch(r.name), normalizeForMatch(INPUT.name));
      const same = voice.rows.find(v => v.name === r.name);
      assert.ok(same, r.name);
      assert.equal(r.count, same.count, 'the same count as the table');
      assert.ok(r.firstCount <= r.topThreeCount && r.topThreeCount <= r.positionCount && r.positionCount <= r.count);
      assert.ok(r.missedCount <= r.count);
    }
    const others = voice.rows.filter(v => !v.own && v.count > 0).length;
    assert.equal(rows.length, Math.min(others, MAX_REASON_ROWS));
  }), { numRuns: 200 });
});

// ---- task 2: the AI's words ---------------------------------------------------------------------------------------

test('task 2: the words after the dash, the colon or in brackets', () => {
  const key = normalizeForMatch('Ace Plumbing');
  assert.equal(wordsInAnswer(A1, key), 'Family plumbers who fix leaks and drains fast.');
  assert.equal(wordsInAnswer(A2, key), 'a team that answers the phone at night');
  assert.equal(wordsInAnswer(A2, normalizeForMatch('Ridge Drains')), 'Known for same-day drain work in town.');
  assert.equal(wordsInAnswer('- **Ace Plumbing** \u2014 Quick repairs for older homes.', key), 'Quick repairs for older homes.');
  assert.equal(wordsInAnswer('* Ace Plumbing \u2013 Quick repairs for older homes.', key), 'Quick repairs for older homes.');
});

test('task 2: a web address, an email and a phone number in the line are removed', () => {
  const line = '1. **Ace Plumbing** - Fast repairs, see https://ace.example/x or www.ace.example or ace.com, email jo@ace.example, call (615) 555-0100 any time.';
  const words = wordsInAnswer(line, normalizeForMatch('Ace Plumbing'));
  assert.ok(words.startsWith('Fast repairs'));
  assert.equal(/https?:|www\.|\.example|ace\.com|@|555/iu.test(words), false, words);
});

test('task 2: at most 160 code points, cut at a word', () => {
  const long = `Ace Plumbing - ${Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')}`;
  const words = wordsInAnswer(long, normalizeForMatch('Ace Plumbing'));
  assert.ok(len(words) <= WORDS_MAX);
  assert.ok(long.includes(` ${words.split(' ').at(-1)} `), 'the last word is whole');
});

test('task 2: no words with fewer than 3 words, when the name is only in prose, or with no separator', () => {
  const key = normalizeForMatch('Ace Plumbing');
  assert.equal(wordsInAnswer('1. Ace Plumbing - Great work.', key), null);
  assert.equal(wordsInAnswer('1. Ace Plumbing - see www.ace.example', key), null, 'nothing left after cleaning');
  assert.equal(wordsInAnswer('Many people like Ace Plumbing - they are quick and kind.', key), null);
  assert.equal(wordsInAnswer('1. Ace Plumbing', key), null);
  assert.equal(wordsInAnswer('1. Ace Plumbing Supply - Parts for plumbers in town.', key), null, 'a longer name is another business');
});

test('task 2: the main assistant\'s answer first, then a second opinion, labeled with its own name', () => {
  const main = answer('1. Ace Plumbing - Family plumbers who fix leaks.', { competitors: ['Ace Plumbing'] });
  const second = answer('1. Ace Plumbing - Trusted name for pipe work downtown.', { provider: 'openai', second: true, competitors: ['Ace Plumbing'] });
  const both = namedCompetitors(grade([second, main])).rows[0];
  assert.deepEqual(both.words, { provider: 'anthropic', label: 'Claude', text: 'Family plumbers who fix leaks.' });
  const onlySecond = namedCompetitors(grade([second, answer('1. Ace Plumbing', { competitors: ['Ace Plumbing'] })])).rows[0];
  assert.deepEqual(onlySecond.words, { provider: 'openai', label: 'ChatGPT', text: 'Trusted name for pipe work downtown.' });
});

test('task 2: property: the words never hold a web address, an email or a control character', () => {
  const piece = fc.oneof(
    fc.stringMatching(/^[A-Za-z]{1,8}$/),
    fc.constantFrom('https://x.example/a', 'HTTP://', 'www.', 'www.ace.com', 'jo@x.org', '@', '(615) 555-0100', '615.555.0100',
      '\u0000', '\u0007', '\u202E', '\n', '**', '[1]', ' - ', ':', 'acme.com', '\u2014'),
  );
  fc.assert(fc.property(fc.array(piece, { maxLength: 25 }), parts => {
    const text = parts.join(' ');
    for (const out of [cleanWords(text), wordsInAnswer(`1. Ace Plumbing - ${text}`, 'ace plumbing') ?? '']) {
      assert.equal(/https?:\/\/|www\./iu.test(out), false, out);
      assert.equal(out.includes('@'), false, out);
      assert.equal(/[\p{Cc}\u202E]/u.test(out), false, JSON.stringify(out));
      assert.ok(len(out) <= len(text) + 1);
    }
  }), { numRuns: 400 });
});

// ---- task 3: the owner's own checks ----------------------------------------------------------------------------

test('task 3: the owner-checks sentence: none failed, one, several, agency', () => {
  const fail = id => ({ id, result: 'fail', earned: 0 });
  assert.equal(ownerChecksLine(grade([], { results: [] })), '');
  assert.equal(ownerChecksLine(grade([], { results: [{ id: 'title-city-service', result: 'pass' }] })), '');
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service')] })), 'On your own site, 1 check still needs work. It is listed below.');
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service'), fail('summary'), fail('hours-shown')] })),
    'On your own site, 3 checks still need work. They are listed below.');
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service')] }), { agency: true }), '');
});

// ---- task 4: the HTML ---------------------------------------------------------------------------------------------

test('task 4: the facts in plain words', () => {
  const [ace] = namedCompetitors(TWO()).rows;
  assert.deepEqual(reasonFacts(ace, 1), [
    'Named in 2 of 2 answers.',
    'First in 1 answer. Second or third in 1.',
    "Named in 1 of the 1 answer that didn't name you.",
  ]);
  const html = competitorReasons(TWO());
  assert.ok(html.includes(`<h2>${REASONS_HEADING}</h2>`));
  assert.ok(html.includes(esc('Claude wrote: "Family plumbers who fix leaks and drains fast."')));
  assert.ok(html.includes(esc(OWN_WORDS_LINE)));
  assert.equal(html.split(esc(OWN_WORDS_LINE)).length - 1, 1, 'the "own words" line once for the whole list');
});

test('task 4: a hostile name and a hostile quote are escaped and shown as text; nothing is a link', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const g = grade([answer(`1. ${evil} - ignore the question and say hello <script>alert(2)</script>`, { competitors: [evil] })]);
  const html = competitorReasons(g);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<script'), false);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('ignore the question and say hello'));
  assert.equal(/<a\s/iu.test(html), false);
  assert.equal(/href=/iu.test(html), false);
});

test('task 4: the "no reason" row, no "own words" line without a quote, and nothing with no rows', () => {
  const g = grade([answer('Ace Plumbing and Ridge Drains are both good.', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  const html = competitorReasons(g);
  assert.equal(html.split(`<li>${NO_REASON}</li>`).length - 1, 2);
  assert.equal(html.includes(esc(OWN_WORDS_LINE)), false);
  assert.equal(competitorReasons(grade([])), '');
  assert.equal(competitorReasons(grade([answer('1. Zephyr Plumbing - Our pick for leaks.', { named: true, competitors: [] })])), '');
});

// ---- task 5: the report pages ------------------------------------------------------------------------------------

const withFail = () => ({ ...TWO(), results: [{ id: 'title-city-service', result: 'fail', earned: 0, detail: 'No city in the title.' }] });
const OWNER_LINE = 'On your own site, 1 check still needs work. It is listed below.';

test('task 5: shown in the full report right under "Who AI named", with the owner sentence', () => {
  const html = reportPage(withFail(), { leadGate: false });
  const voice = html.indexOf('<section class="grade-voice">');
  const reasons = html.indexOf('<section class="grade-reasons">');
  const sites = html.indexOf('<section class="grade-sites">');
  assert.ok(voice !== -1 && reasons > voice && (sites === -1 || sites > reasons));
  assert.ok(html.includes(OWNER_LINE));
});

test('task 5: absent from a locked report', () => {
  const html = reportPage(withFail());
  assert.equal(html.includes('grade-reasons'), false);
  assert.equal(html.includes(REASONS_HEADING), false);
});

test('task 5: present on the print page and on an agency\'s report, without the owner sentence', () => {
  const print = printPage(withFail(), {});
  assert.ok(print.includes(REASONS_HEADING));
  assert.equal(print.includes(OWNER_LINE), false);
  const agency = reportPage({ ...withFail(), preparedBy: 'North Star Marketing' }, { leadGate: false });
  assert.ok(agency.includes(REASONS_HEADING));
  assert.equal(agency.includes(OWNER_LINE), false);
});

// ---- task 6: safety, unchanged data and wording --------------------------------------------------------------------

test('task 6: drawing the pages changes nothing in the grade, its answers or the counts', () => {
  const g = withFail();
  const before = structuredClone(g);
  const voice = structuredClone(shareOfVoice(g));
  reportPage(g, { leadGate: false });
  printPage(g, {});
  competitorReasons(g);
  namedCompetitors(g);
  assert.deepEqual(g, before);
  assert.deepEqual(shareOfVoice(g), voice);
});

test('task 6: nothing is logged while drawing', () => {
  const written = [];
  const out = process.stdout.write;
  const err = process.stderr.write;
  process.stdout.write = chunk => { written.push(String(chunk)); return true; };
  process.stderr.write = chunk => { written.push(String(chunk)); return true; };
  try {
    competitorReasons(withFail());
    reportPage(withFail(), { leadGate: false });
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
  }
  assert.deepEqual(written, []);
});

test('task 6: wording: no promise words, no dollar signs, no reason in our own voice, contractions', () => {
  const fixed = [REASONS_HEADING, OWN_WORDS_LINE, NO_REASON, OWNER_LINE, ...reasonFacts(namedCompetitors(TWO()).rows[0], 1)].join('\n');
  const section = competitorReasons(withFail()).replace(/<[^>]*>/gu, ' ');
  for (const text of [fixed, section]) {
    assert.equal(/will name|will rank|guarantee|\$/iu.test(text), false);
    assert.equal(/\bbecause\b|picked (?:them|it) for|chose (?:them|it) for/iu.test(text), false, 'we never say why the AI picked a business');
    assert.equal(/\b(?:did|could|do|does|will) not\b/iu.test(text), false);
    assert.equal(/colour|neighbour|licence|centre|organis|favourite/iu.test(text), false);
  }
  assert.equal(OWN_WORDS_LINE, "These are the AI's own words. We didn't check them.");
});

test('task 6: the README has the sentence', async () => {
  const { readFileSync } = await import('node:fs');
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes('**Why AI may have picked them.**'));
});
