/**
 * addon-named-competitors, with the fixes of 2026-11-29 and the second review of 2026-11-30: "What AI said about the
 * businesses it named", under the "Who AI named" table. The section makes no statement about what the AI thought of a
 * business: counts, a place when the AI numbered its list and the stored list agrees, and a quote only when we are sure
 * the line is about that business. Tests named "reader N", "code N" and "review2 N" follow the fix lists.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

import {
  namedCompetitors, ownerChecksLine, wordsInAnswer, cleanQuote, cleanName, mergeKey, cutAtWord, isCautious,
  NOTHING_TO_FIX, MAX_REASON_ROWS, WORDS_MAX, NAME_MAX, ANSWER_STORE_MAX,
} from '../server/lib/named-competitors.js';
import {
  competitorReasons, reasonFacts, countLine, missedLine, REASONS_HEADING, REASONS_INTRO, OWN_WORDS_LINE,
} from '../server/lib/named-competitors-html.js';
import { shareOfVoice } from '../server/lib/agency-report.js';
import { normalizeForMatch } from '../server/lib/seance.js';
import { reportPage, printPage } from '../server/lib/grade-html.js';
import { watchPage } from '../server/lib/watch-html.js';
import { newWatch } from '../server/lib/watch.js';

const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const len = s => Array.from(s).length;
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };
const ACE = normalizeForMatch('Ace Plumbing');
const GONE = [/didn['\u2019]?t recommend/iu, /didn['\u2019]?t say anything/iu, /did not recommend/iu, /gave no reason/iu];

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
const quote = text => ({ text, cut: false });

/** True when every character of `q` appears in `answer` in the same order (any whitespace matches any whitespace). */
function inOrder(q, answer) {
  const a = Array.from(answer.replace(/\s/gu, ' '));
  let at = 0;
  for (const ch of Array.from(q.replace(/\s/gu, ' '))) {
    while (at < a.length && a[at] !== ch) at += 1;
    if (at === a.length) return false;
    at += 1;
  }
  return true;
}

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
  assert.deepEqual(ace.words, { provider: 'anthropic', label: 'Claude', text: 'Family plumbers who fix leaks and drains fast.', cut: false });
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

test('property: no quote holds a character the stored answer does not have, in that order', () => {
  const word = fc.oneof(
    fc.stringMatching(/^[A-Za-z]{1,8}$/),
    fc.constantFrom('**', '*', '_', '~~', '-', ':', '(', ')', '\u2014', '\u00AD', '\u061C', '\u202E', '\u0007', '[1]', '4.8', 'ace.com', '\n', '\n   - ', '\n\n'),
  );
  const tail = fc.array(word, { minLength: 1, maxLength: 25 }).map(a => a.join(' '));
  fc.assert(fc.property(tail, fc.constantFrom('1. ', '- ', '**', ''), (rest, mark) => {
    const text = `${mark}Ace Plumbing ${rest}`;
    const found = wordsInAnswer(text, ACE, { otherKeys: [normalizeForMatch('Ridge Drains')] });
    if (found) assert.ok(inOrder(found.text, text), `${JSON.stringify(found.text)} | ${JSON.stringify(text)}`);
    const q = cleanQuote(rest);
    if (q) assert.ok(inOrder(q.text, rest), `${JSON.stringify(q.text)} | ${JSON.stringify(rest)}`);
  }), { numRuns: 500 });
});

// ---- reader list ---------------------------------------------------------------------------------------------------

test('reader 1 and 2: the heading and the line always under it', () => {
  const html = competitorReasons(TWO());
  assert.equal(REASONS_HEADING, 'What AI said about the businesses it named');
  assert.ok(html.includes(`<h2>${REASONS_HEADING}</h2>\n  <p class="hint">${esc(REASONS_INTRO)}</p>`));
  assert.equal(/picked/iu.test(html), false);
});

test('reader 3 and 4: the count and "left you out" lines', () => {
  assert.equal(countLine(2, 2), 'Named in both answers.');
  assert.equal(countLine(3, 3), 'Named in all 3 answers.');
  assert.equal(countLine(1, 1), 'Named in the 1 answer we got.');
  assert.equal(countLine(2, 4), 'Named in 2 of 4 answers.');
  assert.equal(missedLine(0, 3), '');
  assert.equal(missedLine(1, 1), 'It was named in the 1 answer that left you out.');
  assert.equal(missedLine(2, 2), 'It was named in both answers that left you out.');
  assert.equal(missedLine(3, 3), 'It was named in all 3 answers that left you out.');
  assert.equal(missedLine(2, 3), 'It was named in 2 of the 3 answers that left you out.');
});

test('reader 5: the next-step line counts only failed checks about the owner\'s website', () => {
  const fail = id => ({ id, result: 'fail', earned: 0 });
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service')] })),
    "What you can do: 1 check on your own website needs work. It's in the list further down this page.");
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service'), fail('summary'), fail('hours-shown')] })),
    "What you can do: 3 checks on your own website need work. They're in the list further down this page.");
  assert.equal(ownerChecksLine(grade([], { results: [] })), NOTHING_TO_FIX);
  assert.equal(ownerChecksLine(grade([], { results: [fail('ai-named'), fail('google-profile')] })), NOTHING_TO_FIX);
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service')] }), { agency: true }), '');
});

test('reader 6: the own-words line, once, only with a quote', () => {
  assert.equal(OWN_WORDS_LINE, "The lines in quotes are the AI's own words, not ours. We didn't check whether they're true, and AI can get things wrong.");
  assert.equal(competitorReasons(TWO()).split(esc(OWN_WORDS_LINE)).length - 1, 1);
  const noQuote = competitorReasons(grade([answer('1. Ace Plumbing\n2. Ridge Drains', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]));
  assert.equal(noQuote.includes(esc(OWN_WORDS_LINE)), false);
});

test('reader 8: the place lines, with "both" when they cover every answer', () => {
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

test('reader 9: a quote cut at the length limit ends with "..." before the closing quote mark', () => {
  const long = `1. Ace Plumbing - ${Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')}`;
  const found = wordsInAnswer(long, ACE);
  assert.equal(found.cut, true);
  assert.ok(len(found.text) + 3 <= WORDS_MAX);
  const html = competitorReasons(grade([answer(long, { competitors: ['Ace Plumbing'] })]));
  assert.ok(html.includes(esc(`Claude wrote: "${found.text}..."`)));
  assert.deepEqual(cutAtWord('one two three', 7), { text: 'one two', cut: true });
});

// ---- review 2 (2026-11-30) ------------------------------------------------------------------------------------------

test('review2 1: no sentence about what the AI thought; a row with no quote shows its count lines only', () => {
  const bare = grade([answer('1. Ace Plumbing\n2. Ridge Drains', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  const html = competitorReasons(bare);
  for (const re of GONE) assert.equal(re.test(html), false, String(re));
  const aceItem = /<li><strong>Ace Plumbing<\/strong>[\s\S]*?<\/ul>/u.exec(html)[0];
  assert.deepEqual([...aceItem.matchAll(/<li>([^<]*)<\/li>/gu)].map(m => m[1]), ['Named in the 1 answer we got.', 'Listed first in the 1 answer we got.', 'It was named in the 1 answer that left you out.']);
  const praised = grade([answer('Businesses to avoid if you want slow work: none. Ace Plumbing is great.\n1. Ace Plumbing - Loved by locals for honest work.', { competitors: ['Ace Plumbing'] })]);
  for (const re of GONE) assert.equal(re.test(competitorReasons(praised)), false, String(re));
});

test('review2 2: a caution word anywhere in an answer: no place and no quote from it, but it still counts', () => {
  const cases = [
    'Not recommended:\n1. Ace Plumbing - Slow and pricey work every time.\n2. Ridge Drains - Late to every job we booked.',
    '### Businesses to avoid\n### 1. Ace Plumbing\n- Slow and pricey work every time.',
    '- Businesses to avoid:\n1. Ace Plumbing - Slow and pricey work every time.',
    '1. Ace Plumbing (not recommended by neighbors) - Slow and pricey work every time.',
    '1. Ace Plumbing - Many complaints about slow and pricey work.',
    '1. Ace Plumbing - Steer clear of this one for big jobs.',
  ];
  for (const text of cases) {
    assert.equal(isCautious(text), true, text);
    const g = grade([answer(text, { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
    const ace = rowOf(g, 'Ace Plumbing');
    assert.equal(ace.count, 1, text);
    assert.deepEqual([ace.positionCount, ace.firstCount, ace.words], [0, 0, null], text);
    const html = competitorReasons(g);
    assert.equal(html.includes('wrote:'), false, text);
    assert.equal(html.includes('Listed'), false, text);
  }
  // An answer with none of these words keeps its places and quotes.
  const clean = grade([answer('1. Ace Plumbing - Family plumbers who fix leaks fast.\n2. Ridge Drains - Drain work done right.', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.equal(isCautious(clean.ai[0].answer), false);
  assert.equal(rowOf(clean, 'Ace Plumbing').firstCount, 1);
  assert.equal(rowOf(clean, 'Ace Plumbing').words.text, 'Family plumbers who fix leaks fast.');
  // One cautious answer does not take places or quotes from another, clean one.
  const mixed = grade([
    answer(clean.ai[0].answer, { competitors: ['Ace Plumbing', 'Ridge Drains'] }),
    answer(cases[0], { competitors: ['Ace Plumbing', 'Ridge Drains'] }),
  ]);
  const ace = rowOf(mixed, 'Ace Plumbing');
  assert.deepEqual([ace.count, ace.positionCount, ace.firstCount], [2, 1, 1]);
  assert.equal(ace.words.text, 'Family plumbers who fix leaks fast.');
});

test('review2 3: a quote only from the name\'s own line or the indented or bulleted line right under it', () => {
  assert.equal(wordsInAnswer('2. Ace Plumbing\nAll of these are licensed, but I cannot verify current reviews.', ACE), null);
  assert.equal(wordsInAnswer('**Ace Plumbing**\nFamily plumbers who fix leaks fast.', ACE), null, 'a sentence at the left margin');
  assert.equal(wordsInAnswer('1. Ace Plumbing\n\n   - Family plumbers who fix leaks fast.', ACE), null, 'a blank line ends it');
  assert.equal(wordsInAnswer('1. Ace Plumbing\n## Family plumbers who fix leaks fast', ACE), null, 'a heading ends it');
  assert.equal(wordsInAnswer('1. Ace Plumbing\n- Ridge Drains - Drain work done right.', ACE, { otherKeys: [normalizeForMatch('Ridge Drains')] }), null,
    'a line naming another listed business');
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing\n   - Family plumbers who fix leaks fast.', ACE), quote('Family plumbers who fix leaks fast.'));
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing:\n- Family plumbers who fix leaks fast.', ACE), quote('Family plumbers who fix leaks fast.'));
  assert.deepEqual(wordsInAnswer('1. [Ace Plumbing](https://ace.example/) - Family plumbers who fix leaks fast.', ACE), quote('Family plumbers who fix leaks fast.'));
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing (Downtown) - Family plumbers who fix leaks fast.', ACE), quote('Family plumbers who fix leaks fast.'));
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing\u2014Family plumbers who fix leaks fast.', ACE), quote('Family plumbers who fix leaks fast.'));
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing (family plumbers since forever)', ACE), quote('family plumbers since forever'));
  assert.equal(wordsInAnswer('1. Ace Plumbing (Downtown)', ACE), null, 'bracket text under 3 words');
  assert.equal(wordsInAnswer('1. Ace Plumbing Supply - Parts for plumbers in town.', ACE), null, 'a longer name is another business');
});

test('review2 4: a place only when the text\'s number equals the stored place; a "Top pick" before the list gives none', () => {
  const topPick = grade([answer([
    'Top pick: Ace Plumbing - Family plumbers who fix leaks fast.',
    '1. Ridge Drains - Drain work done right.',
    '2. Blue Pipe Co - Pipes fixed the same day.',
  ].join('\n'), { competitors: ['Ace Plumbing', 'Ridge Drains', 'Blue Pipe Co'] })]);
  for (const name of ['Ace Plumbing', 'Ridge Drains', 'Blue Pipe Co']) assert.equal(rowOf(topPick, name).positionCount, 0, name);
  // A dropped first line: the stored list and the text disagree, so no places from that answer.
  const dropped = grade([answer('1. Top Tips for hiring\n2. Ace Plumbing - Family plumbers who fix leaks.\n3. Ridge Drains - Drain work done right.',
    { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.equal(rowOf(dropped, 'Ace Plumbing').positionCount, 0);
  assert.equal(rowOf(dropped, 'Ridge Drains').positionCount, 0);
  // The owner's stored place counted in: owner first, Ace second.
  const own = grade([answer('1. Zephyr Plumbing - Water heaters.\n2. Ace Plumbing - Family plumbers who fix leaks.', { named: true, position: 1, competitors: ['Ace Plumbing'] })]);
  assert.deepEqual([rowOf(own, 'Ace Plumbing').firstCount, rowOf(own, 'Ace Plumbing').topThreeCount], [0, 1]);
  // Prose, a plain bullet list, and a name only in a second list give no place.
  assert.equal(rowOf(grade([answer('Ace Plumbing and Ridge Drains are both good.', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]), 'Ace Plumbing').positionCount, 0);
  assert.equal(rowOf(grade([answer('- Ace Plumbing - Family plumbers.\n- Ridge Drains - Drain work.', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]), 'Ace Plumbing').positionCount, 0);
  const twoLists = grade([answer('1. Ridge Drains - Drain work done right.\n\nOther names to check:\n1. Ace Plumbing - Family plumbers who fix leaks.', { competitors: ['Ridge Drains', 'Ace Plumbing'] })]);
  assert.equal(rowOf(twoLists, 'Ace Plumbing').positionCount, 0);
  assert.equal(rowOf(twoLists, 'Ridge Drains').positionCount, 0, 'one disagreement: no place for anyone from that answer');
});

test('review2 5: a quote from the last line of an answer cut at the storage limit ends with "..."', () => {
  const filler = `Intro ${'x'.repeat(ANSWER_STORE_MAX - 60)}`;
  const text = `${filler}\n1. Ace Plumbing - Family plumbers who fix leaks and dra`;
  const stored = Array.from(text).slice(0, ANSWER_STORE_MAX).join('');
  assert.ok(len(stored) >= ANSWER_STORE_MAX);
  const g = grade([answer(stored, { competitors: ['Ace Plumbing'] })]);
  const ace = rowOf(g, 'Ace Plumbing');
  assert.equal(ace.words.cut, true);
  assert.ok(competitorReasons(g).includes('..."'));
  // The same line in an answer that was not cut has no "...".
  const whole = grade([answer('1. Ace Plumbing - Family plumbers who fix leaks and drains.', { competitors: ['Ace Plumbing'] })]);
  assert.equal(rowOf(whole, 'Ace Plumbing').words.cut, false);
});

test('review2 6: single *, _ and ~~ marks go from the edges of quotes', () => {
  assert.equal(cleanQuote('*Family plumbers who fix leaks.*').text, 'Family plumbers who fix leaks.');
  assert.equal(cleanQuote('_Family plumbers who fix leaks_.').text, 'Family plumbers who fix leaks.');
  assert.equal(cleanQuote('~~Family plumbers who fix leaks~~').text, 'Family plumbers who fix leaks');
  assert.equal(cleanQuote('Family plumbers who fix snake_case leaks').text, 'Family plumbers who fix snake_case leaks', 'not inside a word');
});

test('review2 6: L.L.C. and PLLC merge; U+061C, soft hyphen and tag characters go from names', () => {
  for (const n of ['Ace Plumbing L.L.C.', 'Ace Plumbing PLLC', 'Ace Plumbing, P.L.L.C.', 'Ace Plumbing LLC', 'Ace Plumbing']) {
    assert.equal(mergeKey(n), 'ace plumbing', n);
  }
  assert.equal(cleanName('Ace\u00AD Plumbing\u061C'), 'Ace Plumbing');
  assert.equal(cleanName('Ace Plumb\u00ADing'), 'Ace Plumbing', 'a soft hyphen is removed, not made a space');
  assert.equal(cleanName('Ace Plumbing\u{E0041}\u{E0042}'), 'Ace Plumbing');
  const g = grade([
    answer('1. Ace Plumbing L.L.C. - Family plumbers who fix leaks.', { competitors: ['Ace Plumbing L.L.C.'] }),
    answer('1. Ace Plumbing PLLC - Family plumbers who fix leaks.', { competitors: ['Ace Plumbing PLLC'] }),
  ]);
  assert.equal(namedCompetitors(g).rows.length, 1);
  assert.equal(namedCompetitors(g).rows[0].count, 2);
});

test('review2 8: the watch page never prints "Alerts go to ." with an empty masked email', () => {
  const w = { ...newWatch({
    id: 'watchid000000000000001', gradeId: 'g1', email: 'owner@zephyr.example', input: INPUT,
    confirmToken: 'c', stopToken: 's', now: START, first: { named: true, competitors: [] },
  }), status: 'active' };
  const page = watchPage(w, { maskedEmail: '' });
  assert.equal(page.includes('Alerts go to .'), false);
  assert.equal(page.includes('Alerts go to'), false);
  assert.ok(page.includes('Alerts go to o\u2026@z\u2026.example.') === false);
  assert.ok(watchPage(w, { maskedEmail: 'o\u2026@z\u2026.example' }).includes('Alerts go to o\u2026@z\u2026.example.'));
});

// ---- the earlier code fixes, kept ---------------------------------------------------------------------------------

test('words that only look like a web address or a phone number are kept unchanged', () => {
  for (const words of ['In business 1990-2015 across the whole county.', 'Rated 4.8 (12000 reviews) by local homeowners.', 'Fast repairs.Friendly staff and fair work.']) {
    assert.deepEqual(wordsInAnswer(`1. Ace Plumbing - ${words}`, ACE), quote(words), words);
  }
});

test('a web address, email or phone number in the middle of a quote means no quote; at the end it is cut off', () => {
  for (const words of ['Fast repairs, see https://ace.example for times and prices.', 'Fast repairs, visit aceplumbing.com for times and prices.',
    'Fast repairs, email jo@ace.example for times and prices.', 'Fast repairs, call (615) 555-0100 for times and prices.']) {
    assert.equal(wordsInAnswer(`1. Ace Plumbing - ${words}`, ACE), null, words);
  }
  assert.deepEqual(wordsInAnswer('1. Ace Plumbing - Fast repairs for older homes. Call 615-555-0100', ACE), { text: 'Fast repairs for older homes. Call', cut: true });
});

test('the owner is never a competitor, and LLC, Inc, Co, \'s and punctuation do not make new rows', () => {
  const g = grade([
    answer('1. Zephyr Plumbing LLC - Water heaters.\n2. Ace Plumbing - Family plumbers who fix leaks.', { competitors: ['Zephyr Plumbing LLC', 'Ace Plumbing'] }),
    answer('1. Ace Plumbing, Inc. - Family plumbers who fix leaks.\n2. Ace\'s Plumbing Co', { competitors: ['Ace Plumbing, Inc.', "Ace's Plumbing Co"] }),
    answer('1. ACE PLUMBING - Family plumbers who fix leaks.', { competitors: ['ACE PLUMBING.'] }),
  ]);
  const { rows } = namedCompetitors(g);
  assert.equal(rows.some(r => /zephyr/iu.test(r.name)), false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].count, 3);
});

test('a 4,000-character line of colons finishes in under 50 ms', () => {
  const colons = ':'.repeat(4000);
  const g = grade([answer(`1. Ace Plumbing${colons}`, { competitors: ['Ace Plumbing'] })]);
  const started = process.hrtime.bigint();
  competitorReasons(g);
  wordsInAnswer(colons, ACE);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(ms < 50, `${ms} ms`);
});

test('names lose control and direction characters and are at most 80 code points', () => {
  assert.equal(cleanName('Ace\u202E Plumbing\u0007'), 'Ace Plumbing');
  assert.equal(len(cleanName('A'.repeat(200))), NAME_MAX);
});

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

// ---- the pages ----------------------------------------------------------------------------------------------------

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
  const fixed = [REASONS_HEADING, REASONS_INTRO, OWN_WORDS_LINE, OWNER_LINE, NOTHING_TO_FIX, ...reasonFacts(rowOf(TWO(), 'Ace Plumbing'), 1)].join('\n');
  const section = competitorReasons(withFail()).replace(/<[^>]*>/gu, ' ');
  for (const text of [fixed, section]) {
    assert.equal(/will name|will rank|guarantee|\$|gets? (?:you )?named/iu.test(text), false);
    assert.equal(/\bbecause\b|\bpicked\b|chose (?:them|it) for/iu.test(text), false);
    assert.equal(/\b(?:did|could|do|does|will) not\b/iu.test(text), false);
    assert.equal(/\btools?\b/iu.test(text), false);
    for (const re of GONE) assert.equal(re.test(text), false, String(re));
  }
});

test('V207 house rule: the section never says "3 of 3 answers"', () => {
  const g = grade([1, 2, 3].map(() => answer('1. Ace Plumbing - Family plumbers who fix leaks.', { competitors: ['Ace Plumbing'] })));
  const html = competitorReasons(g);
  assert.ok(html.includes('Named in all 3 answers.'));
  assert.equal(html.includes('in 3 of 3 answers'), false);
});
