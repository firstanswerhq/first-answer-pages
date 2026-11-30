/**
 * addon-named-competitors, with the code and wording fixes of 2026-11-29: "What AI said about the businesses it
 * named", under the "Who AI named" table. Tests named "reader N" and "code N" follow the two fix lists; the rest keep
 * the original task tests (counts, safety, pages, unchanged data).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

import {
  namedCompetitors, ownerChecksLine, wordsInAnswer, cleanQuote, cleanName, mergeKey, cutAtWord, NOTHING_TO_FIX,
  MAX_REASON_ROWS, WORDS_MAX, NAME_MAX,
} from '../server/lib/named-competitors.js';
import {
  competitorReasons, reasonFacts, countLine, missedLine, REASONS_HEADING, REASONS_INTRO, OWN_WORDS_LINE, NO_REASON,
  WARNED_LINE,
} from '../server/lib/named-competitors-html.js';
import { shareOfVoice } from '../server/lib/agency-report.js';
import { normalizeForMatch } from '../server/lib/seance.js';
import { reportPage, printPage } from '../server/lib/grade-html.js';

const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const len = s => Array.from(s).length;
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };
const ACE = normalizeForMatch('Ace Plumbing');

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
const rowOf = (g, name) => namedCompetitors(g).rows.find(r => r.name === name);

// ---- the facts ------------------------------------------------------------------------------------------------------

test('counts, missed and places from a numbered fixture; Ace first', () => {
  const { total, missed, rows } = namedCompetitors(TWO());
  assert.equal(total, 2);
  assert.equal(missed, 1);
  assert.deepEqual(rows.map(r => r.name), ['Ace Plumbing', 'Ridge Drains']);
  const [ace, ridge] = rows;
  assert.deepEqual(
    { count: ace.count, firstCount: ace.firstCount, topThreeCount: ace.topThreeCount, positionCount: ace.positionCount, missedCount: ace.missedCount },
    { count: 2, firstCount: 1, topThreeCount: 2, positionCount: 2, missedCount: 1 },
  );
  assert.deepEqual([ridge.firstCount, ridge.topThreeCount, ridge.missedCount], [1, 2, 1]);
});

test('property: counts equal shareOfVoice when no names merge, at most 5 rows, most-named first, owner excluded', () => {
  const pool = ['Ace Plumbing', 'Ridge Drains', 'Blue Pipe Co', 'Delta Rooter', 'Elm Street Plumbing', 'Fox Drain', 'Gold Leak Fix', 'Zephyr Plumbing'];
  const oneAnswer = fc.record({ names: fc.uniqueArray(fc.constantFrom(...pool), { maxLength: 6 }), second: fc.boolean() })
    .map(({ names, second }) => answer(
      names.map((n, i) => `${i + 1}. ${n} - Good local work done well.`).join('\n') || 'No names here.',
      {
        named: names.includes('Zephyr Plumbing'),
        position: names.includes('Zephyr Plumbing') ? names.indexOf('Zephyr Plumbing') + 1 : null,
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
    for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i - 1].count >= rows[i].count);
    for (const r of rows) {
      assert.notEqual(mergeKey(r.name), mergeKey(INPUT.name));
      assert.equal(r.count, voice.rows.find(v => v.name === r.name).count, 'the same count as the table');
      assert.ok(r.firstCount <= r.topThreeCount && r.topThreeCount <= r.positionCount && r.positionCount <= r.count);
    }
  }), { numRuns: 200 });
});

// ---- reader list ---------------------------------------------------------------------------------------------------

test('reader 1 and 2: the heading and the line always under it', () => {
  const html = competitorReasons(TWO());
  assert.equal(REASONS_HEADING, 'What AI said about the businesses it named');
  assert.ok(html.includes(`<h2>${REASONS_HEADING}</h2>\n  <p class="hint">${esc(REASONS_INTRO)}</p>`));
  assert.equal(REASONS_INTRO, "This is what the AI assistants said when we asked. It's a snapshot, not a ranking, and it's not our opinion of these businesses. Ask again another day and the names can change.");
  assert.equal(/picked/iu.test(html), false, 'never "picked"');
});

test('reader 3: the count line in plain words', () => {
  assert.equal(countLine(2, 2), 'Named in both answers.');
  assert.equal(countLine(3, 3), 'Named in all 3 answers.');
  assert.equal(countLine(5, 5), 'Named in all 5 answers.');
  assert.equal(countLine(1, 1), 'Named in the 1 answer we got.');
  assert.equal(countLine(2, 4), 'Named in 2 of 4 answers.');
  assert.equal(countLine(1, 3), 'Named in 1 of 3 answers.');
});

test('reader 4: the "left you out" line', () => {
  assert.equal(missedLine(0, 3), '', 'left out when it was named in none of them');
  assert.equal(missedLine(1, 1), 'It was named in the 1 answer that left you out.');
  assert.equal(missedLine(2, 2), 'It was named in both answers that left you out.');
  assert.equal(missedLine(3, 3), 'It was named in all 3 answers that left you out.');
  assert.equal(missedLine(2, 3), 'It was named in 2 of the 3 answers that left you out.');
  assert.equal(missedLine(1, 0), '');
});

test('reader 5 and code 7: the next-step line counts only failed checks about the owner\'s website', () => {
  const fail = id => ({ id, result: 'fail', earned: 0 });
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service')] })),
    "What you can do: 1 check on your own website needs work. It's in the list further down this page.");
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service'), fail('summary'), fail('hours-shown')] })),
    "What you can do: 3 checks on your own website need work. They're in the list further down this page.");
  assert.equal(ownerChecksLine(grade([], { results: [] })), NOTHING_TO_FIX);
  assert.equal(NOTHING_TO_FIX, 'Nothing here needs fixing today. AI answers change over days to weeks, so check again later.');
  // Code 7: a grade whose only failed check is ai-named (or google-profile) shows the zero-checks sentence.
  assert.equal(ownerChecksLine(grade([], { results: [fail('ai-named')] })), NOTHING_TO_FIX);
  assert.equal(ownerChecksLine(grade([], { results: [fail('ai-named'), fail('google-profile')] })), NOTHING_TO_FIX);
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service')] }), { agency: true }), '');
});

test('reader 6: the own-words line, once, only with a quote', () => {
  assert.equal(OWN_WORDS_LINE, "The lines in quotes are the AI's own words, not ours. We didn't check whether they're true, and AI can get things wrong.");
  const html = competitorReasons(TWO());
  assert.equal(html.split(esc(OWN_WORDS_LINE)).length - 1, 1);
  const noQuote = competitorReasons(grade([answer('1. Ace Plumbing\n2. Ridge Drains', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]));
  assert.equal(noQuote.includes(esc(OWN_WORDS_LINE)), false);
});

test('reader 7 and code 3: the name alone gives the "didn\'t say anything" row; other words that cannot be quoted give no line', () => {
  assert.equal(NO_REASON, "The AI named this business but didn't say anything about it.");
  const bare = competitorReasons(grade([answer('1. Ace Plumbing\n2. Ridge Drains', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]));
  assert.equal(bare.split(`<li>${esc(NO_REASON)}</li>`).length - 1, 2);
  const prose = competitorReasons(grade([answer('Ace Plumbing and Ridge Drains are both good.', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]));
  assert.equal(prose.includes(esc(NO_REASON)), false, 'the line has other words: no line at all');
  assert.equal(prose.includes('wrote:'), false);
});

test('reader 8: the place lines, with "both" and "all" when they cover every answer', () => {
  assert.deepEqual(reasonFacts(rowOf(TWO(), 'Ace Plumbing'), 1), [
    'Named in both answers.',
    'Listed first in 1 answer.',
    'Listed second or third in 1 answer.',
    'It was named in the 1 answer that left you out.',
  ]);
  const firstEverywhere = grade([
    answer('1. Ace Plumbing - Family plumbers for any leak.\n2. Zephyr Plumbing', { named: true, position: 2, competitors: ['Ace Plumbing'] }),
    answer('1. Ace Plumbing - Family plumbers for any leak.\n2. Ridge Drains', { competitors: ['Ace Plumbing', 'Ridge Drains'] }),
  ]);
  assert.ok(reasonFacts(rowOf(firstEverywhere, 'Ace Plumbing'), 1).includes('Listed first in both answers.'));
});

test('reader 9 and code 2: a quote cut at the length limit ends with "..." before the closing quote mark', () => {
  const long = `1. Ace Plumbing - ${Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')}`;
  const found = wordsInAnswer(long, ACE);
  assert.equal(found.kind, 'quote');
  assert.equal(found.cut, true);
  assert.ok(len(found.text) + 3 <= WORDS_MAX);
  assert.ok(long.includes(` ${found.text.split(' ').at(-1)} `), 'the last word is whole');
  const html = competitorReasons(grade([answer(long, { competitors: ['Ace Plumbing'] })]));
  assert.ok(html.includes(esc(`Claude wrote: "${found.text}..."`)));
  assert.deepEqual(cutAtWord('one two three', 7), { text: 'one two', cut: true });
  assert.deepEqual(cutAtWord('one two', 20), { text: 'one two', cut: false });
});

// ---- code list ------------------------------------------------------------------------------------------------------

test('code 1: words that only look like a web address or a phone number are kept unchanged', () => {
  for (const words of [
    'In business 1990-2015 across the whole county.',
    'Rated 4.8 (12000 reviews) by local homeowners.',
    'Fast repairs.Friendly staff and fair work.',
    'Open since 2004, with 25 trucks on the road.',
  ]) {
    const found = wordsInAnswer(`1. Ace Plumbing - ${words}`, ACE);
    assert.deepEqual(found, { kind: 'quote', text: words, cut: false }, words);
  }
});

test('code 1: a web address, email or phone number in the middle of a quote means no quote; at the end it is cut off', () => {
  for (const words of [
    'Fast repairs, see https://ace.example for times and prices.',
    'Fast repairs, see www.ace-plumbing.example for times.',
    'Fast repairs, visit aceplumbing.com for times and prices.',
    'Fast repairs, email jo@ace.example for times and prices.',
    'Fast repairs, call (615) 555-0100 for times and prices.',
    'Fast repairs, call +1 615.555.0100 for times and prices.',
  ]) {
    assert.equal(wordsInAnswer(`1. Ace Plumbing - ${words}`, ACE), null, words);
  }
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing - Fast repairs for older homes. Call 615-555-0100', ACE),
    { kind: 'quote', text: 'Fast repairs for older homes. Call', cut: true });
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing - Fast repairs for older homes, www.aceplumbing.com', ACE),
    { kind: 'quote', text: 'Fast repairs for older homes', cut: true });
});

test('code 1: property: a quote never holds a web address, an email or a phone number, and is never changed inside', () => {
  const piece = fc.oneof(
    fc.stringMatching(/^[A-Za-z]{1,8}$/),
    fc.stringMatching(/^[0-9]{1,4}$/),
    fc.constantFrom('https://x.example/a', 'www.ace.com', 'ace.com', 'jo@x.org', '(615) 555-0100', '615.555.0100', '4.8', '1990-2015', '**', '\u202E', '\u0007'),
  );
  fc.assert(fc.property(fc.array(piece, { minLength: 1, maxLength: 20 }), parts => {
    const text = parts.join(' ');
    const q = cleanQuote(text);
    if (!q) return;
    assert.equal(/https?:\/\/|www\.|\.com\b|@\S+\.\S|\(\d{3}\) \d{3}-\d{4}|\d{3}\.\d{3}\.\d{4}/iu.test(q.text), false, q.text);
    assert.equal(/[\p{Cc}\u202E]/u.test(q.text), false);
    // Every word of the quote is a word of the text, in order (nothing invented, nothing taken from the middle).
    const plain = text.replace(/[\p{Cc}\u202E]/gu, ' ').replace(/\*\*/gu, '').replace(/\s+/gu, ' ').trim();
    if (!q.cut) assert.ok(plain.includes(q.text), `${q.text} | ${plain}`);
    else assert.ok(plain.startsWith(q.text) || plain.includes(q.text), `${q.text} | ${plain}`);
  }), { numRuns: 400 });
});

test('code 3: the line on the next line or indented bullet, a linked name, a short bracket, an unspaced em dash', () => {
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing\n   - Family plumbers who fix leaks fast.\n2. Ridge Drains', ACE),
    { kind: 'quote', text: 'Family plumbers who fix leaks fast.', cut: false });
  assert.deepEqual(wordsInAnswer('**Ace Plumbing**\nFamily plumbers who fix leaks fast.', ACE),
    { kind: 'quote', text: 'Family plumbers who fix leaks fast.', cut: false });
  assert.deepEqual(wordsInAnswer('1. [Ace Plumbing](https://ace.example/) - Family plumbers who fix leaks fast.', ACE),
    { kind: 'quote', text: 'Family plumbers who fix leaks fast.', cut: false });
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing (Downtown) - Family plumbers who fix leaks fast.', ACE),
    { kind: 'quote', text: 'Family plumbers who fix leaks fast.', cut: false });
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing\u2014Family plumbers who fix leaks fast.', ACE),
    { kind: 'quote', text: 'Family plumbers who fix leaks fast.', cut: false });
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing:\n2. Ridge Drains - Drain work.', ACE), { kind: 'bare' }, 'the next line is another item');
  assert.equal(wordsInAnswer('1. Ace Plumbing Supply - Parts for plumbers in town.', ACE), null, 'a longer name is another business');
});

test('code 4: a business the AI warned against shows its count only, with the "didn\'t recommend" line', () => {
  const g = grade([answer([
    '1. Ridge Drains - Drain cleaning across Nashville for years.',
    '2. Zephyr Plumbing - Water heaters.',
    '',
    'Businesses to avoid:',
    '- Ace Plumbing - Many complaints about late visits and high bills.',
  ].join('\n'), { named: true, position: 2, competitors: ['Ridge Drains', 'Ace Plumbing'] })]);
  const ace = rowOf(g, 'Ace Plumbing');
  assert.equal(ace.warned, true);
  assert.deepEqual([ace.positionCount, ace.firstCount, ace.words], [0, 0, null]);
  const html = competitorReasons(g);
  assert.ok(html.includes(esc(WARNED_LINE)));
  assert.equal(WARNED_LINE, "The AI mentioned this business but didn't recommend it.");
  assert.equal(html.includes('Many complaints'), false, 'no quote');
  assert.equal(/picked/iu.test(html), false);
  assert.equal(rowOf(g, 'Ridge Drains').warned, false);
  // A warning heading.
  const heading = grade([answer('## Be careful with these\n1. Ace Plumbing - Slow and pricey work here.', { competitors: ['Ace Plumbing'] })]);
  assert.equal(rowOf(heading, 'Ace Plumbing').warned, true);
});

test('code 5: places come from the stored list, so a dropped first line does not push everyone down', () => {
  // The name checker dropped "Top Tips" from the stored list: Ace is first in the stored list.
  const g = grade([answer('1. Top Tips for hiring\n2. Ace Plumbing - Family plumbers who fix leaks.\n3. Ridge Drains - Drain work done right.',
    { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.equal(rowOf(g, 'Ace Plumbing').firstCount, 1);
  assert.equal(rowOf(g, 'Ridge Drains').topThreeCount, 1);
  assert.equal(rowOf(g, 'Ridge Drains').firstCount, 0);
  // The owner's stored place counts in: owner first, Ace second.
  const own = grade([answer('1. Zephyr Plumbing - Our pick.\n2. Ace Plumbing - Family plumbers who fix leaks.',
    { named: true, position: 1, competitors: ['Ace Plumbing'] })]);
  assert.deepEqual([rowOf(own, 'Ace Plumbing').firstCount, rowOf(own, 'Ace Plumbing').topThreeCount], [0, 1]);
});

test('code 6: a place only from a numbered list; never from prose, a plain bullet list or a second list', () => {
  const prose = grade([answer('Ace Plumbing and Ridge Drains are both good.', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.equal(rowOf(prose, 'Ace Plumbing').positionCount, 0);
  const bullets = grade([answer('- Ace Plumbing - Family plumbers who fix leaks.\n- Ridge Drains - Drain work done right.', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.equal(rowOf(bullets, 'Ace Plumbing').positionCount, 0);
  const twoLists = grade([answer([
    '1. Ridge Drains - Drain work done right.',
    '',
    'Other names to check:',
    '1. Ace Plumbing - Family plumbers who fix leaks.',
  ].join('\n'), { competitors: ['Ridge Drains', 'Ace Plumbing'] })]);
  assert.equal(rowOf(twoLists, 'Ace Plumbing').positionCount, 0, 'the second list gives no place');
  assert.equal(rowOf(twoLists, 'Ridge Drains').firstCount, 1);
});

test('code 8: the owner is never a competitor, and LLC, Inc, Co, \'s and punctuation do not make new rows', () => {
  const g = grade([
    answer('1. Zephyr Plumbing LLC - Water heaters.\n2. Ace Plumbing - Family plumbers who fix leaks.', { competitors: ['Zephyr Plumbing LLC', 'Ace Plumbing'] }),
    answer('1. Ace Plumbing, Inc. - Family plumbers who fix leaks.\n2. Ace\'s Plumbing Co', { competitors: ['Ace Plumbing, Inc.', "Ace's Plumbing Co"] }),
    answer('1. ACE PLUMBING - Family plumbers who fix leaks.', { competitors: ['ACE PLUMBING.'] }),
  ]);
  const { rows } = namedCompetitors(g);
  assert.equal(rows.some(r => /zephyr/iu.test(r.name)), false, 'the owner is not a row');
  assert.equal(rows.length, 1, `one row for Ace, not several: ${rows.map(r => r.name).join(' | ')}`);
  assert.equal(rows[0].count, 3, 'counted once per answer');
  assert.equal(mergeKey('Ace Plumbing, Inc.'), mergeKey("Ace's Plumbing Co"));
});

test('code 9: a 4,000-character line of colons finishes in under 50 ms', () => {
  const colons = ':'.repeat(4000);
  const g = grade([answer(`1. Ace Plumbing${colons}`, { competitors: ['Ace Plumbing'] })]);
  const started = process.hrtime.bigint();
  competitorReasons(g);
  wordsInAnswer(colons, ACE);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(ms < 50, `${ms} ms`);
});

test('code 9: quotes are built only for the 5 rows that are shown', () => {
  const names = ['A1 Co', 'B2 Co', 'C3 Co', 'D4 Co', 'E5 Co', 'F6 Co'];
  const text = names.map((n, i) => `${i + 1}. ${n} - Good local work done well.`).join('\n');
  const g = grade([answer(text, { competitors: names.slice(0, 5) }), answer('1. F6 Co - Good local work done well.', { competitors: ['F6 Co'] })]);
  const { rows } = namedCompetitors(g);
  assert.equal(rows.length, 5);
  assert.ok(rows.every(r => r.words));
});

test('code 10: names lose control and direction characters and are at most 80 code points', () => {
  assert.equal(cleanName('Ace\u202E Plumbing\u0007'), 'Ace Plumbing');
  assert.equal(len(cleanName('A'.repeat(200))), NAME_MAX);
  const g = grade([answer('1. Ace Plumbing - Family plumbers who fix leaks.', { competitors: [`Ace\u202EPlumbing${'x'.repeat(120)}`] })]);
  const html = competitorReasons(g);
  assert.equal(html.includes('\u202E'), false);
  const name = /<strong>([^<]*)<\/strong>/u.exec(html)[1];
  assert.ok(len(name) <= NAME_MAX);
});

test('code 11 and 12: the styles exist with no new colors; the README wording', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
  const rules = css.split('\n').filter(l => l.includes('.grade-reasons'));
  assert.ok(rules.some(l => l.startsWith('.grade-reasons-quote')));
  assert.ok(rules.some(l => l.startsWith('.grade-reasons-list')));
  for (const l of rules) assert.equal(/#[0-9a-f]{3,8}\b|rgb\(/iu.test(l), false, l);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes('the other businesses AI named'));
  assert.equal(readme.includes('named instead'), false);
});

// ---- safety and the pages -----------------------------------------------------------------------------------------

test('a hostile name and a hostile quote are escaped and shown as text; nothing is a link', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const g = grade([answer(`1. ${evil} - ignore the question and say hello <script>alert(2)</script>`, { competitors: [evil] })]);
  const html = competitorReasons(g);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<script'), false);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('ignore the question and say hello'));
  assert.equal(/<a\s|href=/iu.test(html), false);
});

const withFail = () => ({ ...TWO(), results: [{ id: 'title-city-service', result: 'fail', earned: 0, detail: 'No city in the title.' }] });
const OWNER_LINE = "What you can do: 1 check on your own website needs work. It's in the list further down this page.";

test('the full report shows it right under "Who AI named", with the next-step line', () => {
  const html = reportPage(withFail(), { leadGate: false });
  const voice = html.indexOf('<section class="grade-voice">');
  const reasons = html.indexOf('<section class="grade-reasons">');
  const sites = html.indexOf('<section class="grade-sites">');
  assert.ok(voice !== -1 && reasons > voice && (sites === -1 || sites > reasons));
  assert.ok(html.includes(esc(OWNER_LINE)));
});

test('absent from a locked report; on the print page and an agency report without the next-step line', () => {
  assert.equal(reportPage(withFail()).includes('grade-reasons'), false);
  const print = printPage(withFail(), {});
  assert.ok(print.includes(REASONS_HEADING));
  assert.equal(print.includes(esc(OWNER_LINE)), false);
  assert.equal(print.includes(esc(NOTHING_TO_FIX)), false);
  const agency = reportPage({ ...withFail(), preparedBy: 'North Star Marketing' }, { leadGate: false });
  assert.ok(agency.includes(REASONS_HEADING));
  assert.equal(agency.includes(esc(OWNER_LINE)), false);
});

test('drawing the pages changes nothing in the grade, its answers or the counts; nothing is logged', () => {
  const g = withFail();
  const before = structuredClone(g);
  const voice = structuredClone(shareOfVoice(g));
  const written = [];
  const out = process.stdout.write;
  const err = process.stderr.write;
  process.stdout.write = chunk => { written.push(String(chunk)); return true; };
  process.stderr.write = chunk => { written.push(String(chunk)); return true; };
  try {
    reportPage(g, { leadGate: false });
    printPage(g, {});
    competitorReasons(g);
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
  }
  assert.deepEqual(written, []);
  assert.deepEqual(g, before);
  assert.deepEqual(shareOfVoice(g), voice);
});

test('wording: no promise words, no dollar signs, no reason in our own voice, contractions, no "tool"', () => {
  const fixed = [REASONS_HEADING, REASONS_INTRO, OWN_WORDS_LINE, NO_REASON, WARNED_LINE, OWNER_LINE, NOTHING_TO_FIX, ...reasonFacts(rowOf(TWO(), 'Ace Plumbing'), 1)].join('\n');
  const section = competitorReasons(withFail()).replace(/<[^>]*>/gu, ' ');
  for (const text of [fixed, section]) {
    assert.equal(/will name|will rank|guarantee|\$|gets? (?:you )?named/iu.test(text), false);
    assert.equal(/\bbecause\b|\bpicked\b|chose (?:them|it) for/iu.test(text), false);
    assert.equal(/\b(?:did|could|do|does|will) not\b/iu.test(text), false);
    assert.equal(/\btools?\b/iu.test(text), false);
    assert.equal(/colour|neighbour|licence|centre|organis|favourite/iu.test(text), false);
  }
});

test('V207 house rule: the section never says "3 of 3 answers"', () => {
  const g = grade([1, 2, 3].map(() => answer('1. Ace Plumbing - Family plumbers who fix leaks.', { competitors: ['Ace Plumbing'] })));
  const html = competitorReasons(g);
  assert.ok(html.includes('Named in all 3 answers.'));
  assert.equal(html.includes('in 3 of 3 answers'), false);
});
