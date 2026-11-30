/**
 * addon-named-competitors, with the fixes of 2026-11-29 and the reviews of 2026-11-30: "The other businesses AI named",
 * under the "Who AI named" table. Review 3 took out every quote: the section shows counts and places only, in fixed
 * sentences with numbers and business names filled in. Tests named "reader N", "review2 N" and "review3 N" follow the
 * fix lists.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';

import {
  namedCompetitors, ownerChecksLine, cleanName, mergeKey, isCautious, cautionText, isListableName, isOwnerName,
  NOTHING_TO_FIX, MAX_REASON_ROWS, NAME_MAX, ANSWER_STORE_MAX,
} from '../server/lib/named-competitors.js';
import * as nc from '../server/lib/named-competitors.js';
import * as ncHtml from '../server/lib/named-competitors-html.js';
import {
  competitorReasons, reasonFacts, countLine, missedLine, REASONS_HEADING, REASONS_INTRO,
} from '../server/lib/named-competitors-html.js';
import { shareOfVoice } from '../server/lib/agency-report.js';
import { reportPage, printPage } from '../server/lib/grade-html.js';
import { watchPage } from '../server/lib/watch-html.js';
import { newWatch } from '../server/lib/watch.js';

const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const len = s => Array.from(s).length;
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');
const unesc = s => s.replace(/&#39;/gu, "'").replace(/&quot;/gu, '"').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&');
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };
const GONE = [/didn['\u2019]?t recommend/iu, /didn['\u2019]?t say anything/iu, /did not recommend/iu, /gave no reason/iu, /wrote:/iu, /own words/iu];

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

// ---- the fixed sentences (review 3 item 7) --------------------------------------------------------------------------

const PHRASE = '(?:the 1 answer we got|both answers|all \\d+ answers|\\d+ answers?)';
const FACTS = [
  /^Named in (?:the 1 answer we got|both answers|all \d+ answers|\d+ of \d+ answers)\.$/u,
  new RegExp(`^Listed (?:first|second or third) in ${PHRASE}\\.$`, 'u'),
  /^It was named in (?:the 1 answer|both answers|all \d+ answers|\d+ of the \d+ answers) that left you out\.$/u,
];
const OWNER_LINES = [
  new RegExp(`^${NOTHING_TO_FIX.replace(/[.]/gu, '\\.')}$`, 'u'),
  /^What you can do: 1 check on your own website needs work\. It's in the list further down this page\.$/u,
  /^What you can do: \d+ checks on your own website need work\. They're in the list further down this page\.$/u,
];

/**
 * Every piece of text in the section is the heading, the intro, an owner line, a stored business name or a fixed
 * fact sentence. Nothing else (no answer text) is left once those are taken out.
 */
function assertOnlyTemplates(html, names) {
  if (html === '') return;
  let rest = html;
  assert.ok(rest.includes(`<h2>${esc(REASONS_HEADING)}</h2>`));
  rest = rest.replace(`<h2>${esc(REASONS_HEADING)}</h2>`, '');
  assert.ok(rest.includes(`<p class="hint">${esc(REASONS_INTRO)}</p>`));
  rest = rest.replace(`<p class="hint">${esc(REASONS_INTRO)}</p>`, '');
  rest = rest.replace(/<p>([^<]*)<\/p>/gu, (_, t) => {
    assert.ok(OWNER_LINES.some(re => re.test(unesc(t))), t);
    return '';
  });
  rest = rest.replace(/<strong>([^<]*)<\/strong>/gu, (_, t) => {
    assert.ok(names.has(unesc(t)), `a name that is not stored: ${t}`);
    return '';
  });
  rest = rest.replace(/<li>([^<]*)<\/li>/gu, (_, t) => {
    assert.ok(FACTS.some(re => re.test(unesc(t))), `not a fixed sentence: ${t}`);
    return '';
  });
  assert.equal(rest.replace(/<\/?(?:section|ul|li)\b[^>]*>/gu, '').trim(), '', 'no other text');
}

// ---- the facts ------------------------------------------------------------------------------------------------------

test('counts, missed and places from a numbered fixture; Ace first; no quote field', () => {
  const { total, missed, rows } = namedCompetitors(TWO());
  assert.equal(total, 2);
  assert.equal(missed, 1);
  assert.deepEqual(rows.map(r => r.name), ['Ace Plumbing', 'Ridge Drains']);
  const [ace, ridge] = rows;
  assert.deepEqual(ace, { name: 'Ace Plumbing', count: 2, total: 2, firstCount: 1, topThreeCount: 2, positionCount: 2, missedCount: 1 });
  assert.deepEqual([ridge.firstCount, ridge.topThreeCount, ridge.missedCount], [1, 2, 1]);
  assert.equal(Object.hasOwn(ace, 'words'), false);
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

test('review3 2: the new heading and the line always under it', () => {
  assert.equal(REASONS_HEADING, 'The other businesses AI named');
  assert.equal(REASONS_INTRO, "These are the other businesses the AI assistants named when we asked. It's a snapshot, not a ranking, and it's not our opinion of these businesses. Ask again another day and the names can change.");
  const html = competitorReasons(TWO());
  assert.ok(html.includes(`<h2>${REASONS_HEADING}</h2>\n  <p class="hint">${esc(REASONS_INTRO)}</p>`));
  assert.equal(html.includes('What AI said about'), false);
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
  // Review 5 item C6: "nothing needs fixing" only when AI named the business in every answer.
  const namedAll = [answer(A1, { named: true, position: 3, total: 3 }), answer(A1, { named: true, position: 3, total: 3 })];
  assert.equal(ownerChecksLine(grade(namedAll, { results: [] })), NOTHING_TO_FIX);
  assert.equal(ownerChecksLine(grade(namedAll, { results: [fail('ai-named'), fail('google-profile')] })), NOTHING_TO_FIX);
  assert.equal(ownerChecksLine(grade([], { results: [] })), '', 'no answers');
  assert.equal(ownerChecksLine(grade([], { results: [fail('title-city-service')] }), { agency: true }), '');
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

// ---- review 3 (2026-11-30): no quotes --------------------------------------------------------------------------------

test('review3 1: the quote code is gone from both modules', () => {
  for (const name of ['wordsInAnswer', 'cleanQuote', 'cutAtWord', 'WORDS_MAX', 'WORDS_MIN']) {
    assert.equal(Object.hasOwn(nc, name), false, name);
  }
  assert.equal(Object.hasOwn(ncHtml, 'OWN_WORDS_LINE'), false);
});

test('review3 7: the section never contains "wrote:" or any answer text, only names and fixed sentences', () => {
  const g = grade([
    answer(A1, { named: true, position: 3, total: 3, competitors: ['Ace Plumbing', 'Ridge Drains'] }),
    answer(`${A2}\n3. Blue Pipe Co: "Best in town," says one neighbor.`, { competitors: ['Ridge Drains', 'Ace Plumbing', 'Blue Pipe Co'] }),
  ]);
  const html = competitorReasons(g);
  assert.equal(html.includes('wrote:'), false);
  assert.equal(html.includes('&quot;'), false);
  assert.equal(html.replace(/<[^>]*>/gu, '').includes('"'), false, 'no quote marks outside the tags');
  for (const words of ['Family plumbers', 'Drain cleaning', 'same-day', 'answers the phone', 'Best in town', 'neighbor']) {
    assert.equal(html.includes(words), false, words);
  }
  assertOnlyTemplates(html, new Set(['Ace Plumbing', 'Ridge Drains', 'Blue Pipe Co']));
});

test('review3 7: a six-item bullet list shows the stored names\' count lines and no other text', () => {
  const six = ['Ace Plumbing', 'Ridge Drains', 'Blue Pipe Co', 'Delta Rooter', 'Fox Drain', 'Gold Leak Fix'];
  const text = six.map(n => `- ${n} - Fast, friendly work on ${n.split(' ')[0]} jobs across the city.`).join('\n');
  // The grader stores at most 5 names per answer, so the sixth is in the text but not stored.
  const g = grade([answer(text, { competitors: six.slice(0, 5) })]);
  const html = competitorReasons(g);
  assert.deepEqual([...html.matchAll(/<strong>([^<]*)<\/strong>/gu)].map(m => m[1]), six.slice(0, 5));
  assert.equal(html.includes('Gold Leak Fix'), false, 'a name that was not stored is not shown');
  for (const name of six.slice(0, 5)) {
    const item = new RegExp(`<li><strong>${name}</strong>[\\s\\S]*?</ul>`, 'u').exec(html)[0];
    // Final read item 28: the owner was named in none of the answers, so no "left you out" line.
    assert.deepEqual([...item.matchAll(/<li>([^<]*)<\/li>/gu)].map(m => m[1]), ['Named in the 1 answer we got.'], name);
  }
  assert.equal(/Fast|friendly|jobs|city/u.test(html.replace(/<[^>]*>/gu, ' ')), false);
  assertOnlyTemplates(html, new Set(six.slice(0, 5)));
});

test('review3 7 (property): for random answers, every sentence is a fixed template with numbers and names only', () => {
  const pool = ['Ace Plumbing', 'Ridge Drains', 'Blue Pipe Co', 'B & B Plumbing', "Joe's Pipes", 'Delta Rooter', 'Zephyr Plumbing', 'Zephyr Plumbng'];
  const words = fc.constantFrom('Family', 'plumbers', 'fix', 'leaks', 'fast', '"great"', 'wrote:', 'Claude', '*', '~~', '_', '<b>', '&', '...', ':', '-', '(', ')', 'avoid', 'https://x.example', '4.8');
  const line = fc.record({
    mark: fc.constantFrom('1. ', '2. ', '3. ', '- ', '**', '', '### ', '   '),
    name: fc.constantFrom(...pool),
    sep: fc.constantFrom(' - ', ': ', ' (', '\u2014', '\n   - ', '', ' '),
    tail: fc.array(words, { maxLength: 8 }).map(a => a.join(' ')),
  }).map(({ mark, name, sep, tail }) => `${mark}${name}${sep}${tail}`);
  const oneAnswer = fc.record({
    lines: fc.array(line, { minLength: 1, maxLength: 7 }),
    stored: fc.uniqueArray(fc.constantFrom(...pool), { maxLength: 5 }),
    named: fc.boolean(),
    position: fc.integer({ min: 1, max: 6 }),
    second: fc.boolean(),
  }).map(({ lines, stored, named, position, second }) => answer(lines.join('\n'), {
    named, position: named ? position : null, competitors: stored, ...(second ? { provider: 'openai', second: true } : {}),
  }));
  fc.assert(fc.property(fc.array(oneAnswer, { minLength: 1, maxLength: 4 }), fc.boolean(), (ai, fail) => {
    const g = grade(ai, fail ? { results: [{ id: 'summary', result: 'fail', earned: 0 }] } : {});
    const names = new Set(ai.flatMap(a => a.competitors.map(cleanName)));
    const html = competitorReasons(g);
    assert.equal(html.includes('wrote:'), false);
    assertOnlyTemplates(html, names);
    assert.equal(/Zephyr/u.test(html), false, 'the owner and its near-misspelling are never rows');
  }), { numRuns: 300 });
});

test('review3 4: a near-misspelling of the owner\'s name is never a row', () => {
  const g = grade([answer('1. Zephyr Plumbng - Water heaters.\n2. Ace Plumbing - Leaks fixed.', { competitors: ['Zephyr Plumbng', 'Ace Plumbing'] })]);
  const { rows } = namedCompetitors(g);
  assert.deepEqual(rows.map(r => r.name), ['Ace Plumbing']);
  assert.equal(competitorReasons(g).includes('Zephyr'), false);
  // A different business is still a row.
  assert.ok(rowOf(grade([answer('1. Ace Plumbing', { competitors: ['Ace Plumbing'] })]), 'Ace Plumbing'));
});

// ---- the caution rule (review 2 item 2, review 3 item 3) --------------------------------------------------------------

test('review3 3: "**Not** recommended:" over a numbered list gives no place, and still counts', () => {
  const text = '**Not** recommended:\n1. Ace Plumbing - Slow and pricey work every time.\n2. Ridge Drains - Late to every job we booked.';
  assert.equal(isCautious(text), true);
  const g = grade([answer(text, { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  for (const name of ['Ace Plumbing', 'Ridge Drains']) {
    assert.deepEqual([rowOf(g, name).count, rowOf(g, name).positionCount], [1, 0], name);
  }
  assert.equal(competitorReasons(g).includes('Listed'), false);
  // The same list without that line keeps its places.
  const clean = grade([answer(text.split('\n').slice(1).join('\n').replace(/Slow and pricey|Late to every job we booked/gu, 'Good work'), { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.equal(rowOf(clean, 'Ace Plumbing').firstCount, 1);
});

test('review3 3: an answer cut at the storage limit gives no place', () => {
  const head = '1. Ace Plumbing - Family plumbers.\n2. Ridge Drains - Drain work.\n';
  const cut = head + 'x'.repeat(ANSWER_STORE_MAX - len(head));
  assert.equal(len(cut), ANSWER_STORE_MAX);
  assert.equal(isCautious(cut), true);
  const g = grade([answer(cut, { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.deepEqual([rowOf(g, 'Ace Plumbing').count, rowOf(g, 'Ace Plumbing').positionCount], [1, 0]);
  // One code point shorter: not at the limit, so the places stay.
  const whole = grade([answer(cut.slice(0, -1), { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  assert.equal(isCautious(whole.ai[0].answer), false);
  assert.equal(rowOf(whole, 'Ace Plumbing').firstCount, 1);
});

test('review3 3: the caution text drops marks, joins whitespace and fixes apostrophes; the new words count', () => {
  assert.equal(cautionText('**Not**\u00A0\n recommended'), 'Not recommended');
  assert.equal(cautionText('I don\u2019t recommend them'), "I don't recommend them");
  assert.equal(cautionText('I don`t recommend them'), "I don't recommend them");
  assert.equal(cautionText('~~stay~~ _away_'), 'stay away');
  for (const text of [
    "I can't recommend Ace Plumbing.", 'I cannot recommend Ace Plumbing.', 'I would never recommend Ace Plumbing.',
    "Ace Plumbing isn't recommended.", 'Ace Plumbing is not recommended.', 'You may want to skip Ace Plumbing.',
    'Ace Plumbing has a poor review history.', 'Ace Plumbing is the worst.', 'Neighbors warned about Ace Plumbing.',
    'I warn you about Ace Plumbing.', 'People complain about Ace Plumbing.', 'Ace Plumbing:\u00A0do\nnot   recommend.',
    'I don\u2019t recommend Ace Plumbing.', 'I wouldn`t recommend Ace Plumbing.', '**Avoid** Ace Plumbing.',
    'Steer\u00A0clear of Ace Plumbing.', 'Ace Plumbing: many complaints.',
  ]) {
    assert.equal(isCautious(text), true, text);
  }
  assert.equal(isCautious('1. Ace Plumbing - Family plumbers who fix leaks fast.'), false);
});

test('review2 2: a caution word anywhere in an answer: no place from it, but it still counts', () => {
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
    assert.deepEqual([ace.positionCount, ace.firstCount], [0, 0], text);
    assert.equal(competitorReasons(g).includes('Listed'), false, text);
  }
  // One cautious answer does not take places from another, clean one.
  const clean = '1. Ace Plumbing - Family plumbers who fix leaks fast.\n2. Ridge Drains - Drain work done right.';
  const mixed = grade([
    answer(clean, { competitors: ['Ace Plumbing', 'Ridge Drains'] }),
    answer(cases[0], { competitors: ['Ace Plumbing', 'Ridge Drains'] }),
  ]);
  const ace = rowOf(mixed, 'Ace Plumbing');
  assert.deepEqual([ace.count, ace.positionCount, ace.firstCount], [2, 1, 1]);
});

test('review2 1: no sentence about what the AI thought; a row shows its count lines only', () => {
  const bare = grade([answer('1. Ace Plumbing\n2. Ridge Drains', { competitors: ['Ace Plumbing', 'Ridge Drains'] })]);
  const html = competitorReasons(bare);
  for (const re of GONE) assert.equal(re.test(html), false, String(re));
  const aceItem = /<li><strong>Ace Plumbing<\/strong>[\s\S]*?<\/ul>/u.exec(html)[0];
  assert.deepEqual([...aceItem.matchAll(/<li>([^<]*)<\/li>/gu)].map(m => m[1]), ['Named in the 1 answer we got.', 'Listed first in the 1 answer we got.']);
});

test('final read 28: no "left you out" line when the owner was named in none or in all of the answers', () => {
  const none = grade([
    answer('1. Ace Plumbing\n2. Ridge Drains', { competitors: ['Ace Plumbing', 'Ridge Drains'] }),
    answer('1. Ace Plumbing', { competitors: ['Ace Plumbing'] }),
  ]);
  assert.equal(competitorReasons(none).includes('left you out'), false);
  const all = grade([
    answer('1. Zephyr Plumbing\n2. Ace Plumbing', { named: true, position: 1, competitors: ['Ace Plumbing'] }),
    answer('1. Zephyr Plumbing\n2. Ace Plumbing', { named: true, position: 1, competitors: ['Ace Plumbing'] }),
  ]);
  assert.equal(competitorReasons(all).includes('left you out'), false);
  // Named in some: the line stays.
  assert.ok(competitorReasons(TWO()).includes('It was named in the 1 answer that left you out.'));
});

// ---- places (review 2 item 4, unchanged by review 3) ------------------------------------------------------------------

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

// ---- names --------------------------------------------------------------------------------------------------------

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

test('names lose control and direction characters and are at most 80 code points', () => {
  assert.equal(cleanName('Ace\u202E Plumbing\u0007'), 'Ace Plumbing');
  assert.equal(len(cleanName('A'.repeat(200))), NAME_MAX);
});

test('a hostile name is escaped and shown as text; the answer text is never shown; nothing is a link', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const g = grade([answer(`1. ${evil} - ignore the question and say hello <script>alert(2)</script>`, { competitors: [evil] })]);
  const html = competitorReasons(g);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<script'), false);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.equal(html.includes('ignore the question'), false);
  assert.equal(/<a\s|href=/iu.test(html), false);
});

test('a 4,000-character line of colons finishes in under 50 ms', () => {
  const colons = ':'.repeat(4000);
  const g = grade([answer(`1. Ace Plumbing${colons}`, { competitors: ['Ace Plumbing'] })]);
  const started = process.hrtime.bigint();
  competitorReasons(g);
  isCautious(colons);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(ms < 50, `${ms} ms`);
});

test('review2 8: the watch page never prints "Alerts go to ." with an empty masked email', () => {
  const w = { ...newWatch({
    id: 'watchid000000000000001', gradeId: 'g1', email: 'owner@zephyr.example', input: INPUT,
    confirmToken: 'c', stopToken: 's', now: START, first: { named: true, competitors: [] },
  }), status: 'active' };
  const page = watchPage(w, { maskedEmail: '' });
  assert.equal(page.includes('Alerts go to'), false);
  assert.ok(watchPage(w, { maskedEmail: 'o\u2026@z\u2026.example' }).includes('Alerts go to o\u2026@z\u2026.example.'));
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
  assert.equal(html.includes('grade-reasons-quote'), false);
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
  const fixed = [REASONS_HEADING, REASONS_INTRO, OWNER_LINE, NOTHING_TO_FIX, ...reasonFacts(rowOf(TWO(), 'Ace Plumbing'), 1)].join('\n');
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

// ---- review 4 (2026-11-30) -------------------------------------------------------------------------------------------

test('review4 1: a stored "name" that is answer text is never a row, here or in "Who AI named", and its answer gives no places', () => {
  const bad = ['Roto-Rooter (Overpriced', 'Rooter-Man (Avoid', 'Ace Plumbing, Avoid', 'Ace Plumbing Lost Its License', 'Hidden Fees', 'Rude Staff', 'Top pick'];
  for (const name of bad) {
    assert.equal(isListableName(name), false, name);
    const g = grade([answer(`1. Ridge Drains - Drain work.\n2. ${name}`, { competitors: ['Ridge Drains', name] })]);
    assert.equal(namedCompetitors(g).rows.some(r => r.name === cleanName(name)), false, name);
    assert.equal(shareOfVoice(g).rows.some(r => r.name === name), false, `table: ${name}`);
    assert.equal(competitorReasons(g).includes(esc(name)), false, name);
    assert.equal(rowOf(g, 'Ridge Drains').positionCount, 0, `no places from that answer: ${name}`);
    assert.equal(rowOf(g, 'Ridge Drains').count, 1, 'the real name still counts');
  }
  for (const name of ['Benjamin Franklin Plumbing', 'Mr. Rooter of Nashville', "Joe's Pipes", 'B & B Plumbing', 'Warner Plumbing', 'Ace Plumbing (Downtown)']) {
    assert.equal(isListableName(name), true, name);
  }
  assert.equal(isListableName('One Two Three Four Five Six Seven'), false, 'more than 6 words');
  assert.equal(isListableName('top pick:'), false);
  assert.equal(isListableName('TOP PICK'), false);
  // A clean answer keeps its places.
  const good = grade([answer('1. Ridge Drains - Drain work.\n2. Benjamin Franklin Plumbing', { competitors: ['Ridge Drains', 'Benjamin Franklin Plumbing'] })]);
  assert.equal(rowOf(good, 'Ridge Drains').firstCount, 1);
  assert.ok(shareOfVoice(good).rows.some(r => r.name === 'Benjamin Franklin Plumbing'));
});

test('review4 2: the new caution words, with HTML entities decoded first', () => {
  for (const text of [
    'Ace Plumbing is terrible.', 'Ace Plumbing has a bad review history.', 'Ace Plumbing is a rip-off.', 'A total ripoff.',
    'Do not hire Ace Plumbing.', "Don't hire them.", 'Don&#39;t hire them.', 'Don&rsquo;t hire them.', 'Skip these two.',
    'I recommend against Ace Plumbing.', 'I no longer recommend them.', "They aren't recommended.", 'Not-recommended list:',
    'Use caution with Ace Plumbing.', 'Ace Plumbing is overpriced.', 'Ace Plumbing lost its license.', 'Ace &amp; Co: avoid.',
  ]) {
    assert.equal(isCautious(text), true, text);
  }
  assert.equal(cautionText('Don&#39;t hire &amp; avoid'), "Don't hire & avoid");
  // Real names are not caution words.
  for (const text of ['1. Warner Plumbing - Fast work.', '1. Scampi House - Good food.', '1. Ace Plumbing - Family plumbers.']) {
    assert.equal(isCautious(text), false, text);
  }
});

test('review4 3: a numbered list interrupted by a line that is not a list item ends there', () => {
  const broken = grade([answer('1. Ace Plumbing - Leaks fixed.\nSome other names people mention.\n2. Ridge Drains - Drain work.', {
    competitors: ['Ace Plumbing', 'Ridge Drains'],
  })]);
  assert.equal(rowOf(broken, 'Ridge Drains').positionCount, 0, 'the 2 after the break gives no place');
  assert.equal(rowOf(broken, 'Ace Plumbing').positionCount, 0, 'one disagreement: no place for anyone');
  // Blank lines, indented lines and bullets under an item keep the list going.
  const kept = grade([answer('1. Ace Plumbing\n   Leaks fixed fast.\n\n   - Open late\n2. Ridge Drains\n- Drain work', {
    competitors: ['Ace Plumbing', 'Ridge Drains'],
  })]);
  assert.equal(rowOf(kept, 'Ace Plumbing').firstCount, 1);
  assert.equal(rowOf(kept, 'Ridge Drains').topThreeCount, 1);
});

test('review4 4: only the owner\'s own name is the owner; a competitor one letter away is still a row', () => {
  const hiller = { ...INPUT, name: 'Hiller Plumbing' };
  const g = grade([answer('1. Miller Plumbing - Leaks.\n2. Ace Plumbing', { competitors: ['Miller Plumbing', 'Ace Plumbing'] })], { input: hiller });
  assert.ok(rowOf(g, 'Miller Plumbing'), 'Miller Plumbing is a row when the owner is Hiller Plumbing');
  assert.ok(shareOfVoice(g).rows.some(r => r.name === 'Miller Plumbing' && !r.own));
  assert.equal(isOwnerName('Miller Plumbing', 'Hiller Plumbing'), false);
  assert.equal(isOwnerName('Zephyr Plumbng', 'Zephyr Plumbing'), true);
  assert.equal(isOwnerName('Zephyr Plumbing LLC', 'Zephyr Plumbing'), true);
  assert.equal(isOwnerName('Acme Roofing', 'Acme Rofing'), true, 'a typo with the same first word');
  const z = grade([answer('1. Zephyr Plumbng\n2. Ace Plumbing', { competitors: ['Zephyr Plumbng', 'Ace Plumbing'] })]);
  assert.equal(namedCompetitors(z).rows.some(r => /Zephyr/u.test(r.name)), false);
});

// ---- review 5 part A (2026-11-30) ------------------------------------------------------------------------------------

import { listName } from '../server/lib/competitor-name.js';
import { plainName as cleanLine } from '../server/lib/text-clean.js';
import { healthModel } from '../server/lib/health-map.js';
import { jsonLdBlock } from '../server/lib/fix-kit.js';

const BIDI = '\u202E';
const TAG = '\u{E0041}';

test('review5 A1: an answer\'s "Other businesses it named:" list uses the same helper as the section and the table', () => {
  const names = ['Roto-Rooter (Overpriced', 'Ace Plumbing, Avoid', 'Hidden Fees', `Ridge${BIDI} Drains${TAG}`];
  // No numbered list, so the answer shows the plain "Other businesses it named:" list.
  const g = grade([answer('Ridge Drains and a few others came up.', { competitors: names })]);
  for (const html of [reportPage(g, { leadGate: false }), printPage(g, {})]) {
    for (const bad of ['Roto-Rooter (Overpriced', 'Ace Plumbing, Avoid', 'Hidden Fees']) {
      assert.equal(html.includes(`<li>${esc(bad)}</li>`), false, bad);
    }
    assert.ok(html.includes('<li>Ridge Drains</li>'), 'the real name, cleaned');
    assert.equal(html.includes(BIDI), false);
    assert.equal(html.includes(TAG), false);
  }
  assert.equal(listName(`Ridge${BIDI} Drains${TAG}`), 'Ridge Drains');
  // With no name left, the line is left out.
  const none = grade([answer('Some answer text.', { competitors: ['Hidden Fees', 'Top pick'] })]);
  assert.equal(reportPage(none, { leadGate: false }).includes('Other businesses it named:'), false);
  assert.equal(printPage(none, {}).includes('Other businesses it named:'), false);
});

test('review5 A2: a comma is fine unless the part after it is one caution or note word', () => {
  for (const name of ['Ace Plumbing, LLC', 'Ace Plumbing, Inc.', 'Smith, Jones & Associates', 'Hiller Plumbing, Heating, Cooling & Electrical']) {
    assert.equal(isListableName(name), true, name);
  }
  for (const name of ['Ace Plumbing, Avoid', 'Ace Plumbing, Skip', 'Ace Plumbing, Overpriced', 'Ace Plumbing, Closed', 'Ace Plumbing, Beware']) {
    assert.equal(isListableName(name), false, name);
  }
});

test('review5 A3: a caution word inside a real name is kept; at the end, in brackets or after a colon it is not', () => {
  for (const name of ['Scam-Free Roofing', 'Caution Tape Printing Co', 'Terrible Herbst', 'Steer Clear Driving School']) {
    assert.equal(isListableName(name), true, name);
  }
  for (const name of ['Ace Plumbing Fraud', 'Ace Plumbing (Not Licensed)', 'Ace Plumbing: Skip', 'Ace Plumbing - Avoid', 'Ace Plumbing \u2013 scam']) {
    assert.equal(isListableName(name), false, name);
  }
  // isCautious on answer text is unchanged: these words still mark the answer.
  assert.equal(isCautious('Terrible Herbst is terrible.'), true);
});

test('review5 A4: digits, label phrases and "closed" names are never listed', () => {
  for (const name of [
    '1.', '2)', '#3', 'Top Pick', 'Runner\u2011up', 'Runner\u2010up', 'Runner\u2014up', 'Best Value', 'Best Overall', 'Budget Option',
    'Budget Pick', 'Poor Service', 'High Prices', 'Key Takeaways', 'Honorable Mention', "Editor's Choice", 'Editor\u2019s Choice',
    'Our Top Pick', 'The Best Value', 'Ace Plumbing Permanently Closed', 'Ace Plumbing Closed', 'Ace Plumbing Fraud', 'Ace Plumbing Scam',
  ]) {
    assert.equal(isListableName(name), false, name);
    assert.equal(listName(name), '', name);
  }
  assert.equal(isListableName('Top Notch Plumbing'), true);
  assert.equal(isListableName('Best Value Movers LLC'), true);
});

test('review5 A5: isCautious catches "rip off" with a space and "cautioned"', () => {
  assert.equal(isCautious('Ace Plumbing is a rip off.'), true);
  assert.equal(isCautious('Several readers cautioned against Ace Plumbing.'), true);
});

test('review5 A6: the owner rule is one letter added, missing or swapped, in any trade; never a different letter', () => {
  assert.equal(isOwnerName('Hiler Plumbing', 'Hiller Plumbing'), true);
  assert.equal(isOwnerName('Zephyr Plumbng', 'Zephyr Plumbing'), true);
  assert.equal(isOwnerName('Zephyr Plubming', 'Zephyr Plumbing'), true, 'two neighbors swapped');
  assert.equal(isOwnerName('Hiller Plumbing, Inc.', 'Hiller Plumbing'), true);
  assert.equal(isOwnerName('Miller Plumbing', 'Hiller Plumbing'), false);
  assert.equal(isOwnerName("Moe's Diner", "Joe's Diner"), false);
  assert.equal(isOwnerName("Rob's Tacos", "Bob's Tacos"), false);
  assert.equal(isOwnerName('Ace Plumbing', 'Zephyr Plumbing'), false);
  // Zephyr Plumbng is no row in the section or the table.
  const z = grade([answer('1. Zephyr Plumbng\n2. Ace Plumbing', { competitors: ['Zephyr Plumbng', 'Ace Plumbing'] })]);
  assert.equal(namedCompetitors(z).rows.some(r => /Zephyr/u.test(r.name)), false);
  assert.equal(shareOfVoice(z).rows.some(r => !r.own && /Zephyr/u.test(r.name)), false);
  // Different businesses in other trades stay rows.
  const joe = { ...INPUT, name: "Joe's Diner", service: 'diners' };
  const d = grade([answer("1. Moe's Diner\n2. Rob's Tacos", { competitors: ["Moe's Diner", "Rob's Tacos"] })], { input: joe });
  assert.ok(rowOf(d, "Moe's Diner"));
  assert.ok(shareOfVoice(d).rows.some(r => r.name === "Moe's Diner" && !r.own));
  const bob = { ...INPUT, name: "Bob's Tacos", service: 'tacos' };
  const t = grade([answer("1. Rob's Tacos", { competitors: ["Rob's Tacos"] })], { input: bob });
  assert.ok(shareOfVoice(t).rows.some(r => r.name === "Rob's Tacos" && !r.own));
});

test('review5 A7: plainName strips the new marks, and the owner name is one plain line in the table, orb and JSON-LD', () => {
  assert.equal(cleanLine('Ze\u180Ephyr\u206A Plumb\u206Fing\uFFF9\uFFFA\uFFFB'), 'Zephyr Plumbing');
  const dirty = `Zephyr${BIDI} Plumbing${TAG}\u206B`;
  const two = [answer('1. Ace Plumbing', { competitors: ['Ace Plumbing'] }), answer('1. Ridge Drains', { competitors: ['Ridge Drains'] })];
  const g = grade(two, { input: { ...INPUT, name: dirty } });
  const own = shareOfVoice(g).rows.find(r => r.own);
  assert.equal(own.name, 'Zephyr Plumbing');
  assert.equal(healthModel(g).name, 'Zephyr Plumbing');
  const ld = jsonLdBlock({ name: dirty, city: 'Nashville', state: 'TN', service: 'plumbers' });
  assert.ok(ld.includes('"name": "Zephyr Plumbing"') || ld.includes('"name":"Zephyr Plumbing"'), ld);
  // The "Who AI named" table on the report holds the plain name only.
  const html = reportPage(g, { leadGate: false });
  const start = html.indexOf('<section class="grade-voice">');
  const voice = html.slice(start, html.indexOf('</section>', start));
  assert.ok(start !== -1 && voice.includes('Zephyr Plumbing'));
  assert.equal(voice.includes(BIDI), false);
  assert.equal(voice.includes(TAG), false);
});
