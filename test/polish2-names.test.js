/**
 * Polish 2 (the mock judge's findings of 2026-11-30), fixes A to D: the owner's name with words left off is never
 * another business; two spellings of one business are one row; a street address is never a row; and every "It listed
 * N businesses" sentence counts the names shown under it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  isOwnerName, isListableName, isStreetAddress, listName, sameBusiness, groupNames, mergedNames,
} from '../server/lib/competitor-name.js';
import { analyzeAnswer, splitLists, ownerPrefixMatch, isPlaceWord } from '../server/lib/name-match.js';
import { shareOfVoice } from '../server/lib/agency-report.js';
import { namedCompetitors } from '../server/lib/named-competitors.js';
import { reportPage, printPage, reportCsvFor } from '../server/lib/grade-html.js';

const START = Date.UTC(2026, 10, 30, 18, 0, 0);
const INPUT = { name: 'Hyde Brothers Booksellers', city: 'Fort Wayne', state: 'IN', service: 'used bookstore', website: 'https://hydebros.example/' };
const Q = 'Who are the best used bookstores in Fort Wayne, IN? Name your top 5.';
const text = html => html.replace(/<[^>]+>/gu, ' ').replace(/&amp;/gu, '&').replace(/&#39;/gu, "'").replace(/\s+/gu, ' ');

const CHATGPT = [
  '1. Hyde Brothers - The best known used bookstore in town.',
  '2. Hyde Brothers Booksellers - Listed again under its full name.',
  '3. Half Price Books - A big chain store.',
  '4. Story Haven - A small shop.',
  '5. Books, Comics & Things - Comics and books.',
  '6. 900 Library Plaza, Fort Wayne - The library book sale.',
].join('\n');
const GEMINI = [
  '1. Hyde Brothers, Booksellers - A local favorite.',
  '2. The Bookmark - Used and rare books.',
  '3. Half Price Books - A big chain store.',
  '4. Wooden Nickel Records & Books - Records and books.',
  '5. 1428 Wells St - An address the answer listed by itself.',
].join('\n');
const PERPLEXITY = [
  '1. Half Price Books - A big chain store.',
  '2. Bookmark - Used and rare books.',
  '3. Books Comics and Things - Comics and books.',
].join('\n');

const answer = (body, provider, extra = {}) => ({
  prompt: Q, provider, model: 'stub', answer: body, at: new Date(START).toISOString(),
  ...analyzeAnswer(body, INPUT), ...extra,
});

function grade(ai, extra = {}) {
  return {
    id: 'polish2AAAAAAAAAAAAAAA', status: 'done', input: INPUT,
    createdAt: new Date(START).toISOString(), finishedAt: new Date(START).toISOString(), steps: [], facts: null,
    found: { phone: '', hours: [], address: '', website: '', reviewsLink: '' },
    results: [], ai, aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null, ...extra,
  };
}

const HYDE = () => grade([
  answer(CHATGPT, 'anthropic'),
  answer(GEMINI, 'gemini', { secondOpinion: true }),
  answer(PERPLEXITY, 'perplexity', { secondOpinion: true }),
]);
/** The same answers as they were stored before this fix: the short name kept as another business. */
const HYDE_STORED = () => grade([
  answer(CHATGPT, 'anthropic', {
    named: true, position: 2, total: 6,
    competitors: ['Hyde Brothers', 'Half Price Books', 'Story Haven', 'Books, Comics & Things', '900 Library Plaza, Fort Wayne'],
  }),
  answer(GEMINI, 'gemini', { secondOpinion: true }),
  answer(PERPLEXITY, 'perplexity', { secondOpinion: true }),
]);

// ---- fix A ------------------------------------------------------------------------------------------------------

test('polish2 A: the owner prefix rule is whole words, at least 2, after "the" and company words are taken out', () => {
  assert.equal(isOwnerName('Hyde Brothers', 'Hyde Brothers Booksellers'), true);
  // Only the answer's name may be the shorter one: a longer name is the reader's own rule, as before this branch.
  assert.equal(isOwnerName('Hyde Brothers Booksellers', 'Hyde Brothers'), false);
  assert.equal(isOwnerName('The Hyde Brothers, LLC', 'Hyde Brothers Booksellers Inc.'), true);
  assert.equal(isOwnerName('The Bookmark', 'Bookmark'), true);
  // The owner's name may add one word, or words that start with "of", "at" or "in"; nothing else.
  assert.equal(isOwnerName('Miller Plumbing', 'Miller Plumbing and Heating of Dallas'), false);
  // One word is never enough, and a part of a word is not a word.
  assert.equal(isOwnerName('Hyde', 'Hyde Brothers Booksellers'), false);
  assert.equal(isOwnerName('Hyde Bro', 'Hyde Brothers Booksellers'), false);
  assert.equal(isOwnerName('Brothers Booksellers', 'Hyde Brothers Booksellers'), false);
  assert.equal(isOwnerName('Half Price Books', 'Hyde Brothers Booksellers'), false);
  // The city and the service alone never make the owner.
  const ctx = { city: 'Nashville', state: 'TN', service: 'plumbing' };
  assert.equal(isOwnerName('Nashville Plumbing', 'Nashville Plumbing Kings', ctx), false);
  assert.equal(ownerPrefixMatch('Zephyr Plumbing', 'Zephyr Plumbing Kings', ctx), true);
  // The rules of review 5 item A6 are unchanged.
  assert.equal(isOwnerName('Zephyr Plumbng', 'Zephyr Plumbing'), true);
  assert.equal(isOwnerName('Miller Plumbing', 'Hiller Plumbing'), false);
});

const NASHVILLE = { city: 'Nashville', state: 'TN' };
/** Review must-fix 1: [what the answer wrote, the owner's name]. A neighborhood or a parent brand is not the owner. */
const NOT_THE_OWNER = [
  ['Green Hills', 'Green Hills Family Dentistry'],
  ['South Nashville', 'South Nashville Dental'],
  ['12 South', '12 South Taproom'],
  ['State Farm', 'State Farm - Jim Bob Agency'],
  ['Keller Williams', 'Keller Williams Realty Green Hills'],
  ['The Home Depot', 'Home Depot Pro'],
  ['Smith Plumbing', 'Smith Plumbing Supply'],
  ['Green Hills', 'Green Hills Dental'],
];
const STILL_THE_OWNER = [
  ['Hyde Brothers', 'Hyde Brothers Booksellers'],
  ['Mr. Rooter Plumbing', 'Mr. Rooter Plumbing of South Nashville'],
  ['Ace Hardware', 'Ace Hardware of Franklin'],
];

for (const [written, owner] of NOT_THE_OWNER) {
  test(`review 1: "${written}" in an answer is not the owner "${owner}"`, () => {
    assert.equal(ownerPrefixMatch(written, owner, NASHVILLE), false);
    assert.equal(isOwnerName(written, owner, NASHVILLE), false);
    const business = { name: owner, ...NASHVILLE, service: 'local business' };
    const read = analyzeAnswer(`1. ${written} - A well known name in town.\n2. Other Place Co - Also good.`, business);
    assert.equal(read.named, false, 'the answer did not name the owner');
    assert.equal(read.position, null);
    assert.ok(read.competitors.includes(written.replace(/^The /u, '')) || read.competitors.includes(written));
  });
}

for (const [written, owner] of STILL_THE_OWNER) {
  test(`review 1: "${written}" in an answer is still the owner "${owner}"`, () => {
    assert.equal(ownerPrefixMatch(written, owner, NASHVILLE), true);
    assert.equal(isOwnerName(written, owner, NASHVILLE), true);
    const read = analyzeAnswer(`1. Other Place Co - Good.\n2. ${written} - A local favorite.`, { name: owner, ...NASHVILLE, service: 'local business' });
    assert.equal(read.named, true);
    assert.equal(read.position, 2);
  });
}

test('review 1: place words are the check\'s city and state, directions, neighborhood words, states and town endings', () => {
  for (const w of ['South', 'hills', 'Downtown', 'Tennessee', 'Germantown', 'Nashville', 'Pittsburgh']) assert.equal(isPlaceWord(w), true, w);
  assert.equal(isPlaceWord('Franklin', { city: 'Franklin' }), true);
  for (const w of ['Franklin', 'Perenn', 'Hyde', 'Ace', 'Rooter', 'Brothers']) assert.equal(isPlaceWord(w), false, w);
});

test('polish2 A: an answer that wrote the short name named the owner, at the short name\'s place', () => {
  const short = analyzeAnswer('1. Half Price Books - A chain.\n2. Hyde Brothers - Used books.\n3. Story Haven - A shop.', INPUT);
  assert.equal(short.named, true);
  assert.equal(short.position, 2);
  assert.deepEqual(short.competitors, ['Half Price Books', 'Story Haven']);
  const both = analyzeAnswer(CHATGPT, INPUT);
  assert.equal(both.named, true);
  assert.equal(both.position, 1);
  assert.ok(!both.competitors.some(n => /hyde/iu.test(n)));
  assert.deepEqual(splitLists(CHATGPT, INPUT).main.filter(e => e.own).map(e => e.name), ['Hyde Brothers', 'Hyde Brothers Booksellers']);
  // Another business that only shares the first word is still another business.
  const other = analyzeAnswer('1. Hyde Park Books - Used books.\n2. Story Haven - A shop.', INPUT);
  assert.equal(other.named, false);
});

for (const [label, make] of [['a new check', HYDE], ['a report stored before the fix', HYDE_STORED]]) {
  test(`polish2 A: "Hyde Brothers" is never another business anywhere on the report (${label})`, () => {
    const g = make();
    const voice = shareOfVoice(g);
    assert.deepEqual(voice.rows.filter(r => /hyde/iu.test(r.name)).map(r => [r.name, r.own, r.count]), [['Hyde Brothers Booksellers', true, 2]]);
    assert.ok(!namedCompetitors(g).rows.some(r => /hyde/iu.test(r.name)));
    for (const html of [reportPage(g, { unlocked: true, leadGate: false, now: START }), printPage(g, { now: START })]) {
      const page = text(html);
      // The owner is one row, first; the address is gone; 4 names are shown, so the sentence says 4.
      assert.ok(page.includes('It listed 4 businesses, and yours was 1st.'), label);
      assert.ok(!page.includes('It listed 6 businesses'));
      assert.ok(!page.includes('yours was 2nd'));
      assert.equal((html.match(/<li class="grade-you">/gu) ?? []).length, 2, 'one "(you)" row in each of the 2 answers that named the owner');
      assert.ok(!/<li>Hyde Brothers<\/li>/u.test(html));
      assert.ok(!/<td[^>]*>Hyde Brothers<\/td>/u.test(html));
    }
    const csv = reportCsvFor(g);
    assert.ok(!/Hyde Brothers;/u.test(csv), 'the CSV does not list the short name as another business');
    // The answer's own text still holds the address; the list of businesses named (joined with "; ") does not.
    assert.ok(!csv.includes('; 900 Library Plaza'));
    assert.ok(csv.includes('Hyde Brothers Booksellers; Half Price Books; Story Haven'));
  });
}

// ---- fix B ------------------------------------------------------------------------------------------------------

test('polish2 B: two spellings of one other business are the same business; the owner prefix rule is not used', () => {
  assert.equal(sameBusiness("Merridee's Breadbasket", 'Meridee’s Breadbasket'), true);
  assert.equal(sameBusiness('Bookmark', 'The Bookmark'), true);
  assert.equal(sameBusiness('Perenn', 'Perenn Bakery'), true);
  assert.equal(sameBusiness('Ace Drain Service', 'Ace Drain Services'), true);
  assert.equal(sameBusiness('Books, Comics & Things', 'Books Comics and Things'), true);
  assert.equal(sameBusiness('Ace Plumbing, LLC', 'ace plumbing'), true);
  // Not a substitution, not a prefix, not two generic words, not a word outside the list.
  assert.equal(sameBusiness("Rob's Tacos", "Bob's Tacos"), false);
  assert.equal(sameBusiness('Miller Plumbing', 'Miller Plumbing and Heating'), false);
  assert.equal(sameBusiness('Perenn', 'Perenn Bakery Cafe'), false);
  assert.equal(sameBusiness('Perenn', 'Perenn Roofing'), false);
  assert.equal(sameBusiness('Half Price Books', 'Half Price Records'), false);
});

test('review 2: a place is not the short form of a business, and two generic endings are two businesses', () => {
  assert.equal(sameBusiness('Germantown', 'Germantown Cafe'), false);
  assert.equal(sameBusiness('Nashville', 'Nashville Plumbing'), false);
  assert.equal(sameBusiness('Franklin', 'Franklin Bakery', { city: 'Franklin', state: 'TN' }), false);
  assert.equal(sameBusiness('Tennessee', 'Tennessee Salon'), false);
  assert.equal(sameBusiness('Franklin Bakery', 'Franklin Cafe'), false);
  assert.equal(sameBusiness("Joe's Cafe", "Joe's Restaurant"), false);
  assert.equal(sameBusiness('Perenn', 'Perenn Bakery'), true);
  assert.equal(sameBusiness('Hattie B', 'Hattie B Restaurant'), true);
  // Nothing merges through a third name, with or without knowing the city.
  assert.deepEqual(mergedNames(['Franklin', 'Franklin Bakery', 'Franklin Cafe']), ['Franklin', 'Franklin Bakery', 'Franklin Cafe']);
  assert.deepEqual(mergedNames(['Franklin Bakery', 'Franklin', 'Franklin Cafe'], { city: 'Franklin' }), ['Franklin Bakery', 'Franklin', 'Franklin Cafe']);
  assert.deepEqual(mergedNames(['Perenn', 'Perenn Bakery', 'Perenn Cafe']), ['Perenn', 'Perenn Bakery', 'Perenn Cafe']);
  assert.deepEqual(mergedNames(['Perenn', 'Half Price Books', 'Perenn Bakery']), ['Perenn Bakery', 'Half Price Books']);
  const g = grade([
    answer('x', 'anthropic', { named: false, position: null, total: 3, competitors: ['Franklin', 'Franklin Bakery', 'Franklin Cafe'] }),
    answer('y', 'gemini', { secondOpinion: true, named: false, position: null, total: 2, competitors: ['Franklin Cafe', 'Germantown'] }),
    answer('z', 'perplexity', { secondOpinion: true, named: false, position: null, total: 2, competitors: ['Germantown Cafe', 'Franklin Bakery'] }),
  ]);
  const rows = Object.fromEntries(shareOfVoice(g).rows.filter(r => !r.own).map(r => [r.name, r.count]));
  assert.deepEqual(rows, { Franklin: 1, 'Franklin Bakery': 2, 'Franklin Cafe': 2, Germantown: 1, 'Germantown Cafe': 1 });
  assert.deepEqual(Object.fromEntries(namedCompetitors(g).rows.map(r => [r.name, r.count])), rows);
});

test('review 2: the one-letter rule needs the same digits and one long word that differs', () => {
  for (const [a, b] of [
    ['Studio 1', 'Studio 11'], ['Route 66 Diner', 'Route 6 Diner'], ['Salon 21', 'Salon 12'],
    ['Dan Roofing', 'Dana Roofing'], ['Jon Smith', 'John Smith'], ['Angles', 'Angels Salon'], ['Angles Salon', 'Angels Salon'],
    ['Trial Lawyers', 'Trail Lawyers'], ['Stone', 'Stoner Plumbing'], ['Stone Plumbing', 'Stoner Plumbing'],
  ]) {
    assert.equal(sameBusiness(a, b), false, `${a} / ${b}`);
    assert.deepEqual(mergedNames([a, b]), [a, b]);
  }
  assert.equal(sameBusiness("Merridee's Breadbasket", "Meridee's Breadbasket"), true);
  assert.equal(sameBusiness('Ace Drain Service', 'Ace Drain Services'), true);
  assert.equal(sameBusiness('Breadbasket 21', 'Breadbaskett 21'), true);
});

test('review 4: an answer\'s own numbered list shows two spellings of one business as one row', () => {
  const body = [
    '1. The Bookmark - Used and rare books.',
    '2. Hyde Brothers Booksellers - A local favorite.',
    '3. Bookmark - Listed a second time.',
    '4. Half Price Books - A big chain store.',
  ].join('\n');
  const html = reportPage(grade([answer(body, 'anthropic')]), { unlocked: true, leadGate: false, now: START });
  const list = /<ol class="grade-competitors">(.*?)<\/ol>/su.exec(html)[1];
  assert.equal(list.match(/<li/gu).length, 3);
  assert.equal((list.match(/Bookmark/gu) ?? []).length, 1);
  assert.ok(text(html).includes('It listed 3 businesses, and yours was 2nd.'));
});

test('polish2 B: the most used spelling is shown; a tie shows the longer one; one answer counts once', () => {
  const groups = groupNames([['Perenn', 'Half Price Books'], ['Perenn'], ['Perenn Bakery', 'Perenn']]);
  assert.equal(groups.idOf('Perenn'), groups.idOf('Perenn Bakery'));
  assert.notEqual(groups.idOf('Perenn'), groups.idOf('Half Price Books'));
  assert.equal(groups.label(groups.idOf('Perenn Bakery')), 'Perenn');
  assert.deepEqual(mergedNames(['Bookmark', 'Half Price Books', 'The Bookmark']), ['The Bookmark', 'Half Price Books']);
});

test('polish2 B: "Who AI named" and "The other businesses AI named" merge the rows and never count an answer twice', () => {
  const g = grade([
    answer('x', 'anthropic', { named: false, position: null, total: 3, competitors: ['Bookmark', 'The Bookmark', 'Perenn'] }),
    answer('y', 'gemini', { secondOpinion: true, named: false, position: null, total: 3, competitors: ['Bookmark', 'Perenn Bakery', "Merridee's Breadbasket"] }),
    answer('z', 'perplexity', { secondOpinion: true, named: false, position: null, total: 3, competitors: ['Books, Comics & Things', 'Meridee’s Breadbasket', 'Books Comics and Things'] }),
  ]);
  const rows = Object.fromEntries(shareOfVoice(g).rows.map(r => [r.name, r.count]));
  assert.deepEqual(rows, {
    'Hyde Brothers Booksellers': 0, Bookmark: 2, 'Perenn Bakery': 2, "Merridee's Breadbasket": 2, 'Books Comics and Things': 1,
  });
  const reasons = Object.fromEntries(namedCompetitors(g).rows.map(r => [r.name, r.count]));
  assert.deepEqual(reasons, { Bookmark: 2, 'Perenn Bakery': 2, "Merridee's Breadbasket": 2, 'Books Comics and Things': 1 });
  // The judge's report: "Bookmark" and "The Bookmark", "Books Comics and Things" and "Books, Comics & Things".
  const names = shareOfVoice(HYDE()).rows.map(r => r.name);
  assert.equal(names.filter(n => /bookmark/iu.test(n)).length, 1);
  assert.equal(names.filter(n => /comics/iu.test(n)).length, 1);
  const html = reportPage(g, { unlocked: true, leadGate: false, now: START });
  assert.ok(text(html).includes('It named these 2 businesses, not yours.'), 'one answer with both spellings lists the business once');
});

// ---- fix C ------------------------------------------------------------------------------------------------------

test('polish2 C: a street address is never a business name; names that start with a number stay', () => {
  for (const address of [
    '900 Library Plaza, Fort Wayne', '1428 Wells St', '1428 Wells St.', '123 N Main Street',
    '3420 N. Anthony Blvd', '4500 Harding Pike Suite 200', '77 Sunset Dr, Dallas', '12 Old Mill Rd #4', '2100 West End Ave, Nashville, TN',
    // Review item 3.
    '4500 Harding Pike', '123 Main Street Nashville TN', '77 Sunset Dr', '210 Elm Ct', '18 Harbor Trail, Mystic', '5 Star Drive, Suite 4',
  ]) {
    assert.equal(isStreetAddress(address), true, address);
    assert.equal(isListableName(address), false, address);
    assert.equal(listName(address), '', address);
  }
  for (const name of [
    '615 Plumbing', '100 Percent Plumbing', '5 Brothers Exterior Cleaning', '1st Choice Roofing', '24 Hour Plumbing',
    '2nd Street Books', '5 Way Plumbing', 'Main Street Books', 'Half Price Books', '8th Avenue Antiques', '3 Rivers Co-op',
    // Review item 3: a number, a word that is not a street name, and a street word that can be part of a name.
    '100 Oaks Plaza', '4 Star Auto Plaza', '3 Rivers Plaza', '5 Star Drive', '4 Paws Place', '100 Main Street Deli',
  ]) {
    assert.equal(isStreetAddress(name), false, name);
    assert.equal(isListableName(name), true, name);
  }
  assert.ok(!shareOfVoice(HYDE_STORED()).rows.some(r => /library plaza|wells st/iu.test(r.name)));
});

// ---- fix D ------------------------------------------------------------------------------------------------------

test('polish2 D: every "It listed N businesses" sentence counts the rows shown under it', () => {
  const g = HYDE();
  const html = reportPage(g, { unlocked: true, leadGate: false, now: START });
  // Free view: each sentence is followed by its own numbered list.
  const blocks = [...html.matchAll(/It listed (\d+) businesses?, and yours was (\d+)(?:st|nd|rd|th)\.<\/p>\s*(?:<p class="hint">[^<]*<\/p>\s*)?<ol class="grade-competitors">(.*?)<\/ol>/gsu)];
  assert.equal(blocks.length, 2);
  for (const [, n, place, list] of blocks) {
    const items = list.match(/<li/gu).length;
    assert.equal(Number(n), items);
    assert.ok(list.split('<li').slice(1)[Number(place) - 1].includes('(you)'));
  }
  // Gemini listed 5 lines, one of them an address: 4 are shown and the sentence says 4, in every view.
  assert.ok(text(html).includes('Gemini, asked the same question: It listed 4 businesses, and yours was 1st.'));
  assert.ok(text(html).includes('Gemini (for comparison only): It listed 4 businesses, and yours was 1st.'));
  assert.ok(text(printPage(g, { now: START })).includes('It listed 4 businesses, and yours was 1st.'));
  assert.ok(!/It listed 5 businesses/u.test(html));
});

test('polish2 D: a place stored by the second look counts the names shown, not the stored total', () => {
  // The second look matched a spelling the reader didn't: no list can be read from the text, so the stored names are
  // shown with the owner at the stored place. 7 were stored as listed; 5 others are kept, so 6 are shown.
  const a = answer('Hide Bros. is the one to visit, then six more.', 'anthropic', {
    named: true, position: 2, total: 7, nameCheck: { addedNamed: true },
    competitors: ['Half Price Books', 'Story Haven', 'Bookmark', 'The Bookmark', 'Sunbound Books'],
  });
  const html = reportPage(grade([a]), { unlocked: true, leadGate: false, now: START });
  const list = /<ol class="grade-competitors">(.*?)<\/ol>/su.exec(html)[1];
  assert.equal(list.match(/<li/gu).length, 5);
  assert.ok(text(html).includes('It listed 5 businesses, and yours was 2nd'));
  assert.ok(!text(html).includes('It listed 7 businesses'));
});
