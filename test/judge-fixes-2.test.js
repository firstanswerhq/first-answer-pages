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
  isShortOwnerName, sameBusinessName, neverSameBusiness, createNameGroups, isStreetAddress, nameWords, shortNameVeto,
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

// Part 2b item A: every row is run with city Nashville, state TN and the service equal to the owner name's last word.
const ctxFor = owner => ({ ...NASHVILLE, service: owner.split(' ').at(-1) });
const OWNER_ROWS = [
  ['Hyde Brothers', 'Hyde Brothers Booksellers'],
  ['Mr. Rooter Plumbing', 'Mr. Rooter Plumbing of South Nashville'],
  ['Ace Hardware', 'Ace Hardware of Franklin'],
];
const NOT_OWNER_ROWS = [
  ['Green Hills', 'Green Hills Family Dentistry'],
  ['Green Hills', 'Green Hills Dental'],
  ['South Nashville', 'South Nashville Plumbing'],
  ['12 South', '12 South Taproom'],
  ['State Farm', 'State Farm Jane Doe Agency'],
  // (Part 2d item 1: "Keller Williams" for "Keller Williams Realty Nashville" was removed: a parent brand can't be told
  // from the owner's own short name; it is on the after-contest list.)
  ['The Home Depot', 'Home Depot Pro'],
  ['Smith Plumbing', 'Smith Plumbing Supply'],
  ['Hyde', 'Hyde Brothers Booksellers'],
  // Part 2b additions.
  ['Music City', 'Music City Roofing'],
  ['Five Points', 'Five Points Pizza'],
  ['Berry Hill', 'Berry Hill Dental'],
  ['Cool Springs', 'Cool Springs Plumbing'],
  ['Old Hickory', 'Old Hickory Hardware'],
  // Part 2c item 10: street names.
  ['Main Street', 'Main Street Bakery'],
  ['Nolensville Pike', 'Nolensville Pike Bakery'],
  ['Bell Road', 'Bell Road Dental'],
];

test('judge A: the owner\'s name written shorter counts as the owner (every row of the first table)', () => {
  for (const [said, owner] of OWNER_ROWS) {
    const ctx = ctxFor(owner);
    assert.equal(isShortOwnerName(said, owner, ctx), true, `${said} / ${owner}`);
    assert.equal(isOwnerName(said, owner, ctx), true, `isOwnerName: ${said}`);
    const r = analyzeAnswer(`1. ${said}\n2. Other Shop`, { name: owner, ...ctx });
    assert.equal(r.named, true, `named: ${said}`);
    assert.equal(r.position, 1, `place: ${said}`);
    assert.equal(r.competitors.includes(said), false, `not another business: ${said}`);
  }
});

test('judge A: never the owner (every row of the second table), in the list reading too', () => {
  for (const [said, owner] of NOT_OWNER_ROWS) {
    const ctx = ctxFor(owner);
    assert.equal(isShortOwnerName(said, owner, ctx), false, `${said} / ${owner}`);
    // Part 2b: for a SHORTER answer name, rules 1 to 5 are the whole test, so the list never counts it as the owner.
    const r = analyzeAnswer(`1. ${said}\n2. Ridge Drains`, { name: owner, ...ctx });
    assert.equal(r.position === 1, false, `not the owner's place: ${said}`);
    // Part 2c item 10: and no older rule names it either: not the answer reader, not the report's owner check.
    assert.equal(r.named, false, `not named: ${said}`);
    assert.equal(isOwnerName(said, owner, ctx), false, `isOwnerName: ${said}`);
  }
  // When the answer's name is the longer one, today's rule decides: nothing new matches.
  assert.equal(isShortOwnerName('Hyde Brothers Booksellers Annex', 'Hyde Brothers Booksellers', {}), false);
});

// Part 2d item 1: named before part 2b, and named again (the older core-name rule, or rule A, with the veto).
const OWNER_ROWS_2D = [
  ['Hiller', 'Hiller Plumbing, Heating, Cooling & Electrical', 'plumbers'],
  ['Hiller Plumbing', 'Hiller Plumbing, Heating, Cooling & Electrical', 'plumbers'],
  ['Mr. Rooter', 'Mr. Rooter Plumbing of South Nashville', 'plumbers'],
  ['Zephyr', 'Zephyr Plumbing', 'plumbers'],
  ['Zephyr Plumbing', 'Zephyr Plumbing & Drain', 'plumbers'],
  ['Zephyr Plumbing', 'Zephyr Plumbing - Nashville, TN', 'plumbers'],
  ['Perenn', 'Perenn Bakery', 'bakery'],
  ["Joe's Pizza", "Joe's Pizza & Pasta", 'pizza'],
  ['A Little Loving Care', 'A Little Loving Care Bakery & Cafe', 'bakery'],
];

test('part 2d 1: every row of the owner table is named, at its place, and never another business, in every check', () => {
  for (const [said, owner, service] of OWNER_ROWS_2D) {
    const input = { name: owner, ...NASHVILLE, service, website: '' };
    const r = analyzeAnswer(`1. Ridge Drains\n2. ${said}\n3. Ace Plumbing`, input);
    assert.equal(r.named, true, `named: ${said} / ${owner}`);
    assert.equal(r.position, 2, `place: ${said}`);
    assert.equal(r.competitors.includes(said), false, `not another business: ${said}`);
    assert.equal(isOwnerName(said, owner, { ...NASHVILLE, service }), true, `isOwnerName: ${said}`);
    const g = grade(input, [entry(input, freeQuestion(input), `1. Ridge Drains\n2. ${said}\n3. Ace Plumbing`)]);
    const html = page(g);
    assert.ok(html.includes('and yours was 2nd'), `report place: ${said}`);
    assert.equal(html.includes(`<li>${esc(said)}</li>`), false, `report row: ${said}`);
    assert.equal(namedCompetitors(g).rows.some(row => row.name === said), false, `other businesses: ${said}`);
    assert.equal(shareOfVoice(g).rows.some(row => !row.own && row.name === said), false, `who AI named: ${said}`);
  }
});

test('part 2d 1: the veto: place-only names, a place last word, or an added "different business" word', () => {
  assert.equal(shortNameVeto('South Nashville', 'South Nashville Plumbing', NASHVILLE), true);
  assert.equal(shortNameVeto('12 South', '12 South Taproom', NASHVILLE), true);
  assert.equal(shortNameVeto('Music City', 'Music City Plumbing', NASHVILLE), true);
  assert.equal(shortNameVeto('Main Street', 'Main Street Bakery', NASHVILLE), true);
  assert.equal(shortNameVeto('Smith Plumbing', 'Smith Plumbing Supply', NASHVILLE), true);
  assert.equal(shortNameVeto('Home Depot', 'Home Depot Pro', NASHVILLE), true);
  assert.equal(shortNameVeto('Hiller', 'Hiller Plumbing, Heating, Cooling & Electrical', NASHVILLE), false);
  assert.equal(shortNameVeto('Zephyr Plumbing', 'Zephyr Plumbing', NASHVILLE), false, 'not shorter: no veto');
});

test('part 2d 1: the report and the reader decide the same (same service, city and state); the website in a list is the owner', () => {
  const taco = { name: 'Taco Truck Nashville', ...NASHVILLE, service: 'taco truck', website: '' };
  const text = '1. Ridge Tacos\n2. Taco Truck\n3. Ace Tacos';
  const g = grade(taco, [entry(taco, freeQuestion(taco), text)]);
  const readerSaysOwner = g.ai[0].named === true && g.ai[0].position === 2;
  const html = page(g);
  assert.equal(html.includes('<li>Taco Truck</li>'), !readerSaysOwner, 'the list agrees with the reader');
  assert.equal(namedCompetitors(g).rows.some(r => r.name === 'Taco Truck'), !readerSaysOwner, 'the other businesses agree');
  assert.equal(shareOfVoice(g).rows.some(r => !r.own && r.name === 'Taco Truck'), !readerSaysOwner, 'who AI named agrees');

  const site = { name: 'Zephyr Plumbing of Nashville', ...NASHVILLE, service: 'plumbers', website: 'https://zephyrplumbing.com/' };
  const s = grade(site, [entry(site, freeQuestion(site), '1. Ridge Drains\n2. ZephyrPlumbing.com\n3. Ace Plumbing')]);
  assert.equal(s.ai[0].named, true);
  assert.equal(s.ai[0].position, 2);
  assert.equal(s.ai[0].competitors.includes('ZephyrPlumbing.com'), false);
  assert.equal(page(s).includes('<li>ZephyrPlumbing.com</li>'), false);
  assert.equal(namedCompetitors(s).rows.some(r => /zephyrplumbing/iu.test(r.name)), false);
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
  // Part 2c item 9: "Hollister Plumbing" and "Holister Plumbing" no longer merge (two full names never merge by a
  // doubled letter); "Frothy Monkey" and "Frothy Monkey Coffee" do ("coffee" is on the closed list).
  for (const [a, b] of [['Perenn', 'Perenn Bakery'], ["Merridee's", "Meridee's Breadbasket"], ['Joe Bakery', 'The Joe Bakery'], ['Frothy Monkey', 'Frothy Monkey Coffee']]) {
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
  // (Part 2b item 0: a trailing "Co" is dropped in the clean-up, so "Perenn Bakery Co" IS "Perenn Bakery".)
  assert.equal(sameBusinessName('Perenn Bakery', 'Perenn Bakery Co', FRANKLIN), true);
  assert.equal(sameBusinessName('Perenn Bakery', 'Perenn Bakery Shop', FRANKLIN), true);
  assert.equal(sameBusinessName('Perenn', 'Perenn Bakery Shop', FRANKLIN), false);
  const groups = createNameGroups(FRANKLIN);
  const a = groups.add('Perenn');
  const b = groups.add('Perenn Bakery');
  const c = groups.add('Perenn Bakery Shop');
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('part 2b B: "Perenn", "Perenn Bakery", "Perenn Cafe": the Bakery joins Perenn, the Cafe stays its own row', () => {
  assert.equal(sameBusinessName('Perenn', 'Perenn Cafe', FRANKLIN), true, 'Cafe alone would match the first name');
  assert.equal(neverSameBusiness('Perenn Bakery', 'Perenn Cafe', FRANKLIN), true);
  const groups = createNameGroups(FRANKLIN);
  const perenn = groups.add('Perenn');
  assert.equal(groups.add('Perenn Bakery'), perenn);
  assert.notEqual(groups.add('Perenn Cafe'), perenn);
  const g = grade(BAKERY, [plainAnswer(['Perenn', 'Perenn Bakery', 'Perenn Cafe'])]);
  assert.equal(shareOfVoice(g).rows.filter(r => /Perenn/u.test(r.name)).length, 2);
  assert.equal(namedCompetitors(g).rows.filter(r => /Perenn/u.test(r.name)).length, 2);
});

test('part 2c 9: two full names never merge by a doubled letter; the new "never" pairs, in both orders', () => {
  for (const [a, b] of [
    ['Hollister Plumbing', 'Holister Plumbing'], ['Hoffman Roofing', 'Hoffmann Roofing'], ['Phillips Plumbing', 'Philips Plumbing'],
    ['Whitaker Dental', 'Whittaker Dental'], ['Hermitage Plumbing', 'Heritage Plumbing'], ['McDonald Plumbing', 'MacDonald Plumbing'],
    ['Williams Plumbing', 'William Plumbing'],
  ]) {
    assert.equal(sameBusinessName(a, b, NASHVILLE), false, `${a} / ${b}`);
    assert.equal(sameBusinessName(b, a, NASHVILLE), false, `${b} / ${a}`);
    assert.equal(neverSameBusiness(a, b, NASHVILLE), true, `never: ${a} / ${b}`);
    const groups = createNameGroups(NASHVILLE);
    assert.notEqual(groups.add(a), groups.add(b), `two rows: ${a} / ${b}`);
  }
  // Part 2d item 2: "Brentwood Dental Spa" stays apart only because "spa" is not on the closed list (no special case).
  assert.equal(sameBusinessName('Brentwood Dental', 'Brentwood Dental Spa', NASHVILLE), false);
  assert.equal(neverSameBusiness('Brentwood Dental', 'Brentwood Dental Spa', NASHVILLE), false);
  // The doubled letter stays only inside rule 4 (one word against a two-word name).
  assert.equal(sameBusinessName("Merridee's", "Meridee's Breadbasket", FRANKLIN), true);
  assert.equal(sameBusinessName('Frothy Monkey', 'Frothy Monkey Coffee', NASHVILLE), true);
  assert.equal(neverSameBusiness('Frothy Monkey', 'Frothy Monkey Coffee', NASHVILLE), false);
});

test('part 2b B: the closed generic list, doubled letters only, rule 4, and the new "never" pairs', () => {
  const town = { city: 'Germantown', state: 'TN' };
  for (const [a, b, ctx] of [
    ['Johnson Plumbing', 'Johnston Plumbing', FRANKLIN], ['Anderson Roofing', 'Andersen Roofing', FRANKLIN],
    ['Germantown', 'Germantown Cafe', town], ['Perenn', 'Perenn Kitchen', FRANKLIN], ['Perenn', 'Perenn Eatery', FRANKLIN],
    ['Hollister Plumbing', 'Hallister Plumbing', FRANKLIN], ['Merridee', 'Merridee Bakery Shop', FRANKLIN],
  ]) {
    assert.equal(sameBusinessName(a, b, ctx), false, `${a} / ${b}`);
    assert.equal(sameBusinessName(b, a, ctx), false, `${b} / ${a}`);
  }
  // Rule 4: a single word of 7 or more letters and two words starting with it (or its doubled-letter spelling).
  assert.equal(sameBusinessName("Merridee's", "Meridee's Breadbasket", FRANKLIN), true);
  // Part 2d item 2: the one-word rule now needs a possessive 's on both first words, so "Bastion" and "Bastion
  // Nashville" are two rows.
  assert.equal(sameBusinessName('Bastion', 'Bastion Nashville', FRANKLIN), false);
  assert.equal(sameBusinessName('Husk', 'Husk Nashville', FRANKLIN), false, 'too short for rule 4');
  for (const w of ['bakery', 'cafe', 'coffee', 'restaurant', 'plumbing', 'shop', 'store', 'services', 'service', 'market', 'grill', 'bar', 'salon', 'studio', 'bookstore', 'books']) {
    assert.equal(sameBusinessName('Perenn', `Perenn ${w}`, FRANKLIN), true, w);
  }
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

test('part 2b C: house numbers are digits only; the new EITHER rule; more names that are kept', () => {
  for (const name of ['100 Oaks Plaza Dental', '5 Star Drive In', '4500 Harding Pike Animal Hospital', '5th Avenue Bakery', '12th Street Grill']) {
    assert.equal(isStreetAddress(name, NASHVILLE), false, name);
  }
  // A comma after the street word; a state code or ZIP at the end; the typed city next.
  assert.equal(isStreetAddress('12 Main Street, Suite 2'), true);
  assert.equal(isStreetAddress('12 Main Street Franklin TN'), true);
  assert.equal(isStreetAddress('12 Main Street 37064'), true);
  assert.equal(isStreetAddress('12 Main Street Nashville', NASHVILLE), true);
  assert.equal(isStreetAddress('12 Main Street Nashville', { city: 'Memphis', state: 'TN' }), false, 'not the typed city');
  assert.equal(isStreetAddress('12 Main Street'), false, 'a short house number with nothing after');
});

test('part 2b C: an address takes no place in a list: the entries after it move up, the owner\'s place included', () => {
  const text = '1. 4500 Harding Pike\n2. Ridge Drains - Drain work.\n3. Zephyr Plumbing - Water heaters.\n4. Ace Plumbing - Leaks.';
  const g = grade(ZEPHYR, [entry(ZEPHYR, freeQuestion(ZEPHYR), text)]);
  const html = reportPage(g, { leadGate: false });
  const ol = /<ol class="grade-competitors">([\s\S]*?)<\/ol>/u.exec(html)?.[1] ?? '';
  assert.equal(ol.includes('Harding Pike'), false);
  // Part 2d item 7: no "if": the place and the count must exist, then have these values. The owner moves up from
  // 3rd to 2nd once the address takes no place.
  assert.ok(html.includes('and yours was 2nd'));
  assert.ok(/<li>Ridge Drains<\/li><li class="grade-you">/u.test(ol));
  const ridge = namedCompetitors(g).rows.find(r => r.name === 'Ridge Drains');
  assert.ok(ridge, 'Ridge Drains is a row');
  assert.equal(ridge.positionCount, 1, 'it has a place');
  assert.equal(ridge.firstCount, 1, 'Ridge Drains is first once the address is left out');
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
// Part 2c item 1: the "didn't answer" sentences as the page prints them (the name escaped, a plain apostrophe). A "not
// shown" check looks for both spellings, so it fails if the sentence comes back either way.
const shows = (html, text) => html.includes(text) || html.includes(esc(text));
const count = (html, text) => html.split(text).length - 1 + (esc(text) === text ? 0 : html.split(esc(text)).length - 1);

test('judge E: an assistant with its first answer on the page and other questions pending is "still answering the other questions"', () => {
  const html = page(withChatGptOnFirst(), ['chatgpt']);
  assert.ok(html.includes(esc('ChatGPT is still answering the other questions. This page updates by itself.')));
  // The free view shows only the first question: it doesn't name ChatGPT as still answering at all.
  assert.equal(html.includes(esc('ChatGPT is still answering. This page updates by itself.')), false);
  assert.equal(shows(html, "ChatGPT didn't answer"), false);
});

test('judge E: under one question, one that answered others but not this one "didn\'t answer this question in time"', () => {
  const html = page(withChatGptOnFirst({ secondMissed: [{ provider: 'chatgpt', prompt: Q2 }] }));
  assert.ok(html.includes("ChatGPT didn't answer this question in time."));
  assert.equal(count(html, "ChatGPT didn't answer this question in time."), 1);
  assert.equal(shows(html, "ChatGPT didn't answer in time."), false);
  assert.equal(noAnswerLine('ChatGPT', true), "ChatGPT didn't answer this question in time.");
});

test('judge E: one that answered nothing keeps "didn\'t answer in time"', () => {
  const html = page(withChatGptOnFirst({ secondMissed: [{ provider: 'grok', prompt: Q1 }] }));
  assert.ok(html.includes("Grok didn't answer in time."));
  assert.equal(shows(html, "Grok didn't answer this question in time."), false);
  assert.equal(noAnswerLine('Grok', false), "Grok didn't answer in time.");
});

test('judge E: two assistants in different states on one page, each in its one state', () => {
  const html = page(withChatGptOnFirst({ secondMissed: [{ provider: 'grok', prompt: Q1 }, { provider: 'grok', prompt: Q2 }] }), ['chatgpt']);
  assert.ok(html.includes(esc('ChatGPT is still answering the other questions. This page updates by itself.')));
  assert.ok(html.includes("Grok didn't answer in time."));
  assert.equal(shows(html, "ChatGPT didn't answer"), false);
  assert.equal(/Grok (?:is|and)[^<]*still answering/u.test(html), false);
});

test('part 2c 7: an assistant that answered nothing is told once, in the top AI section', () => {
  const all = [Q1, Q2, Q3].map(prompt => ({ provider: 'grok', prompt }));
  const html = page(withChatGptOnFirst({ secondMissed: all }));
  assert.equal(count(html, "Grok didn't answer in time."), 1, 'once');
  assert.equal(shows(html, "Grok didn't answer this question in time."), false);
  const top = html.indexOf("Grok didn't answer in time.");
  const every = html.indexOf('<h2>Every answer</h2>');
  assert.ok(every > -1 && top > -1 && top < every, 'in the top section, not under a question');
  // One that answered the first question but missed the other two: one line under each question it missed.
  const one = page(withChatGptOnFirst({ secondMissed: [{ provider: 'chatgpt', prompt: Q2 }, { provider: 'chatgpt', prompt: Q3 }] }));
  assert.equal(count(one, "ChatGPT didn't answer this question in time."), 2, 'once under each question it missed');
});

test('part 2c 7: one that answered other questions but missed the first is told about it once, not again under question 1', () => {
  const g = grade(ZEPHYR, [plain(Q1), plain(Q2, { extra: true }), plain(Q3, { extra: true }), plain(Q2, { provider: 'chatgpt', second: true })],
    { secondMissed: [{ provider: 'chatgpt', prompt: Q1 }, { provider: 'chatgpt', prompt: Q3 }] });
  const html = page(g);
  // Question 1 in the top section, question 3 under its question: two lines, never two for question 1.
  assert.equal(count(html, "ChatGPT didn't answer this question in time."), 2);
  assert.equal(shows(html, "ChatGPT didn't answer in time."), false);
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
  // Part 2b item F: the print step ends "at the end of the visit".
  assert.ok(CARD_PRINT_HELP.endsWith('or leave it with the customer at the end of the visit.'));
});

// ---- G. wording rules on the other pages ------------------------------------------------------------------------------

// Part 2b item G: the list of final-read item 19 (did, do, does, will, was, is, are, could and can + not), plus cannot,
// we are, it is and we will.
const UNCONTRACTED = /\b(?:(?:did|do|does|will|was|is|are|could|can) not|cannot|we are|it is|we will|there is|that is all)\b/iu;

test('part 2b G: the whole word "press" is on no public page (code lines of server/ and public/js)', async () => {
  const files = [
    'server/lib/grade-html.js', 'server/lib/rise-html.js', 'server/lib/html.js', 'server/lib/health-map.js',
    'server/lib/review-kit.js', 'server/lib/watch-html.js', 'server/lib/seance-html.js', 'server/routes/rise.js',
    'server/routes/verify.js', 'server/routes/home.js', 'server/routes/listings.js', 'server/routes/grade.js',
    'public/js/grade.js', 'public/js/report-tools.js', 'public/js/rise.js',
  ];
  for (const file of files) {
    const src = await read(file);
    for (const line of src.split('\n').filter(l => !/^\s*(?:\/\/|\/\*|\*)/u.test(l))) {
      // The whole word only: never "express" or "WordPress".
      assert.equal(/\bpress\b/u.test(line), false, `${file}: ${line.trim().slice(0, 100)}`);
    }
  }
});

test('judge G: the listing form names its button, and "tap" everywhere on the listing pages', async () => {
  const riseHtml = await read('server/lib/rise-html.js');
  assert.ok(riseHtml.includes('Fill in your business details, then tap Confirm and send for review. Nobody can see it until we review it.'));
  const riseRoute = await read('server/routes/rise.js');
  assert.ok(riseRoute.includes('Please fix the highlighted fields, then tap Confirm again.'));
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
  assert.ok(map.includes("This one's good. No changes needed."));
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
  assert.equal(NOT_FOUND_CHECK_TEXT, 'Check if AI can find your business');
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

// ---- part 2b (2026-12-01): corrections to part 2 ----------------------------------------------------------------------

test('part 2b 0: one clean-up for names', () => {
  assert.deepEqual(nameWords("Merridee's"), ['merridee']);
  assert.deepEqual(nameWords('The Smith & Sons Plumbing, LLC'), ['smith', 'and', 'sons', 'plumbing']);
  assert.deepEqual(nameWords('Ace Plumbing Inc.'), ['ace', 'plumbing']);
  assert.deepEqual(nameWords('Ace Plumbing Company'), ['ace', 'plumbing']);
  assert.deepEqual(nameWords('Joe\u2019s Pizza Co'), ['joe', 'pizza']);
});

test('part 2b A (as changed by part 2d item 1): the older core-name rule counts again; the veto still rules out places', () => {
  const hiller = { name: 'Hiller Plumbing, Heating, Cooling & Electrical', city: 'Nashville', state: 'TN', service: 'plumbers' };
  const r = analyzeAnswer('1. **Doctor Drips Plumbing**\n2. **Hiller** - big jobs', hiller);
  // Part 2d item 1: "Hiller" is the owner again (through the core-name rule), at its place.
  assert.equal(r.position, 2, '"Hiller" is the owner, 2nd');
  const green = analyzeAnswer('1. **Green Hills**\n2. **Ridge Drains**', { name: 'Green Hills Dental', ...NASHVILLE, service: 'dentists' });
  assert.equal(green.position, null);
  // The longer name: nothing changes.
  const longer = analyzeAnswer('1. **Hyde Brothers Booksellers of Fort Wayne**', { name: 'Hyde Brothers Booksellers', city: 'Fort Wayne', state: 'IN', service: 'bookstores' });
  assert.equal(longer.named, true);
});

test('part 2b A: a stored report keeps its score and "named"; only its list of other businesses drops the shorter name', () => {
  const input = { name: 'Hyde Brothers Booksellers', city: 'Fort Wayne', state: 'IN', service: 'used bookstore', website: '' };
  // Stored before rule A: not named, and "Hyde Brothers" kept as a competitor.
  const stored = {
    prompt: freeQuestion(input), provider: 'anthropic', model: 'stub', webSearch: true, at: AT,
    answer: '1. Mad Anthony Books\n2. Hyde Brothers', named: false, position: null, total: 2, competitors: ['Mad Anthony Books', 'Hyde Brothers'],
  };
  const g = grade(input, [stored], { score: { score: 41 } });
  assert.equal(g.ai[0].named, false, 'the stored value is kept');
  const html = reportPage(g, { leadGate: false });
  assert.equal(html.includes('<li>Hyde Brothers</li>'), false);
  assert.ok(html.includes('It named this business, not yours.'));
  assert.equal(shareOfVoice(g).rows.some(r => !r.own && /Hyde/u.test(r.name)), false);
  assert.equal(shareOfVoice(g).rows.find(r => r.own).count, 0, 'the stored "named" is not changed');
});

test('part 2b E: the two "still answering" sentences, each for its own assistants', () => {
  const g = grade(ZEPHYR, [
    plain(Q1), plain(Q2, { extra: true }), plain(Q1, { provider: 'chatgpt', second: true }), plain(Q1, { provider: 'gemini', second: true }),
  ]);
  const two = page(g, ['chatgpt', 'gemini']);
  assert.ok(two.includes(esc('ChatGPT and Gemini are still answering the other questions. This page updates by itself.')));
  const withNew = page(g, ['chatgpt', 'grok']);
  assert.ok(withNew.includes(esc('ChatGPT is still answering the other questions. This page updates by itself.')));
  assert.ok(withNew.includes(esc('Grok is still answering. This page updates by itself.')));
  // Never "didn't answer" while anything is pending.
  const missedButPending = page({ ...g, secondMissed: [{ provider: 'grok', prompt: Q1 }] }, ['grok']);
  assert.equal(missedButPending.includes("Grok didn't answer"), false);
  assert.equal(missedButPending.includes(esc("Grok didn't answer")), false);
});

// ---- part 2c (2026-12-01): test failures and review findings on part 2 ------------------------------------------------

import { listedCount } from '../server/lib/answer-rows.js';
import * as reviewKit from '../server/lib/review-kit.js';

/** Part 2c item 5: a named answer whose list can't be read from its text (the owner's name isn't in it). */
const unreadableNamed = () => ({
  prompt: Q1, provider: 'anthropic', model: 'stub', webSearch: true, at: AT,
  answer: 'Some plumbers to try: Perenn Plumbing, 4500 Harding Pike, Perenn and Ridge Drains.',
  named: true, position: 2, total: 5, competitors: ['Perenn Plumbing', '4500 Harding Pike', 'Perenn', 'Ridge Drains'],
});

test('part 2c 5: the fallback list counts the rows printed, with the owner at its place among them, in every view', () => {
  const g = grade(ZEPHYR, [unreadableNamed()]);
  const want = 'It listed 3 businesses, and yours was 2nd.';
  const rows = '<li>Perenn Plumbing</li><li class="grade-you"><strong>Zephyr Plumbing</strong> (you)</li><li>Ridge Drains</li>';
  for (const [name, html] of [['free view', reportPage(g, { leadGate: true })], ['full report', page(g)], ['printout', printPage(g, {})]]) {
    assert.ok(html.includes(want), `${name}: the sentence`);
    assert.equal(html.includes('It listed 5 businesses'), false, `${name}: never the stored total`);
    assert.ok(html.includes(rows), `${name}: the 3 rows, the owner 2nd`);
  }
  // The CSV puts the names in the same order as the page.
  // Part 2e item 1: the answer's data row, never the heading row (which also holds ",answer,").
  const line = reportCsvFor(g).split('\r\n').slice(1).find(l => l.includes(',answer,'));
  assert.ok(line.includes('Perenn Plumbing; Zephyr Plumbing; Ridge Drains'), line);
  assert.equal(line.includes('Plumbing; 4500 Harding Pike'), false, 'no address in the businesses cell');
  // The Checking page's step line uses the same count.
  assert.equal(listedCount(g.ai[0], ZEPHYR), 3);
});

test('part 2c 6: "The other businesses AI named" keeps its places past an address and a second spelling', () => {
  const withAddress = grade(ZEPHYR, [entry(ZEPHYR, Q1, '1. Ace Drains\n2. 4500 Harding Pike\n3. Ridge Rooter')]);
  const rows = namedCompetitors(withAddress).rows;
  const ace = rows.find(r => r.name === 'Ace Drains');
  const ridge = rows.find(r => r.name === 'Ridge Rooter');
  assert.equal(ace.positionCount, 1, 'Ace Drains has a place');
  assert.equal(ace.firstCount, 1, 'Ace Drains is first');
  assert.equal(ridge.positionCount, 1, 'Ridge Rooter has a place');
  assert.equal(ridge.firstCount, 0);
  assert.equal(ridge.topThreeCount, 1, 'second, once the address takes no place');
  assert.equal(rows.some(r => /Harding/u.test(r.name)), false);

  const spellings = grade(ZEPHYR, [entry(ZEPHYR, Q1, '1. Perenn\n2. Perenn Plumbing\n3. Zephyr Plumbing\n4. Ridge Rooter')]);
  assert.equal(spellings.ai[0].named, true);
  const rows2 = namedCompetitors(spellings).rows;
  const perenn = rows2.filter(r => /Perenn/u.test(r.name));
  assert.equal(perenn.length, 1, 'the two Perenn spellings are one entry');
  assert.equal(perenn[0].positionCount, 1);
  assert.equal(perenn[0].firstCount, 1, 'at place 1');
  const ridge2 = rows2.find(r => r.name === 'Ridge Rooter');
  assert.equal(ridge2.positionCount, 1, 'Ridge Rooter has a place (3rd, after the owner)');
  assert.equal(ridge2.firstCount, 0);
  assert.equal(ridge2.topThreeCount, 1);
});

test('part 2c 8: street addresses: capitals for a state, a direction or a unit after the street word', () => {
  assert.equal(isStreetAddress('5 Star Drive In', NASHVILLE), false, '"In" is not a state written in capitals');
  assert.equal(isStreetAddress('123 Main Street Nashville TN', NASHVILLE), true);
  assert.equal(isStreetAddress('123 Main Street Franklin TN', NASHVILLE), true, 'the state code alone');
  assert.equal(isStreetAddress('123 Main Street Franklin tn', NASHVILLE), false, 'a lower-case state code is not one');
  for (const name of [
    '2100 8th Ave S', '1801 21st Avenue South', '1 Music Circle South', '4500 Harding Pike Suite 200', '123 Main Street #4',
    '4322 Harding Pike Ste 417',
  ]) assert.equal(isStreetAddress(name, NASHVILLE), true, name);
  for (const name of ['1201 Main Street Cafe', '555 Church Street Dental', '7 Mile Road Bakery']) {
    assert.equal(isStreetAddress(name, NASHVILLE), false, name);
  }
});

test('part 2c 11: the print step says "invoice", never "receipt"', () => {
  assert.ok(CARD_PRINT_HELP.includes('Hand the card over with the invoice'));
  for (const [name, value] of Object.entries(reviewKit)) {
    if (typeof value === 'string') assert.equal(/receipt/iu.test(value), false, name);
  }
  assert.equal(CARD_TIPS.some(t => /receipt/iu.test(String(t))), false);
});

test('part 2c 11: a locked report with an assistant still answering says so, without naming the questions', () => {
  const html = reportPage(withChatGptOnFirst(), { leadGate: true, unlocked: false, secondPending: ['chatgpt'] });
  assert.ok(html.includes(esc('ChatGPT is still answering. This page updates by itself.')));
  assert.equal(html.includes('still answering the other questions'), false);
  assert.ok(html.includes('<noscript><meta http-equiv="refresh"'), 'it still reloads');
  // The open report is unchanged: the "other questions" sentence in "Every answer" only.
  const open = page(withChatGptOnFirst(), ['chatgpt']);
  assert.equal(open.includes(esc('ChatGPT is still answering. This page updates by itself.')), false);
});

test('part 2c 11: grouping 500 names is one pass (each name compared with the groups that could take it)', () => {
  const names = Array.from({ length: 500 }, (_, i) => `Shop${String.fromCharCode(97 + (i % 26))}${i} Plumbing`);
  const groups = createNameGroups(NASHVILLE);
  const started = Date.now();
  const ids = names.map(n => groups.add(n));
  for (const n of names) groups.add(`${n} Services`);
  assert.equal(new Set(ids).size, 500, 'every name its own row');
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  // The same answers as before: the first group that fits wins.
  const g2 = createNameGroups(FRANKLIN);
  const perenn = g2.add('Perenn');
  assert.equal(g2.add('Perenn Bakery'), perenn);
  assert.notEqual(g2.add('Perenn Cafe'), perenn);
  assert.equal(g2.add("Merridee's"), g2.add("Meridee's Breadbasket"));
});

// ---- part 2d item 2: two spellings, narrower again ---------------------------------------------------------------------

test('part 2d 2: a one-word name merges with a two-word one only by the possessive rule or the closed list', () => {
  for (const [a, b] of [['Heritage', 'Heritage Bank'], ['Liberty', 'Liberty Mutual'], ['Sunrise', 'Sunrise Roofing'], ['Merridee', 'Meridee Breadbasket']]) {
    assert.equal(sameBusinessName(a, b, NASHVILLE), false, `${a} / ${b}`);
    assert.equal(sameBusinessName(b, a, NASHVILLE), false, `${b} / ${a}`);
    const groups = createNameGroups(NASHVILLE);
    assert.notEqual(groups.add(a), groups.add(b), `two rows: ${a} / ${b}`);
  }
  // Both written with a possessive 's: one row.
  assert.equal(sameBusinessName("Merridee's", "Meridee's Breadbasket", NASHVILLE), true);
  assert.equal(sameBusinessName("Merridee's", "Merridee's Breadbasket", NASHVILLE), true);
  assert.equal(sameBusinessName("Merridee's", 'Merridee Breadbasket', NASHVILLE), false, 'only one possessive');
  // The closed list still merges, and "two different endings" is only for names of the same length.
  assert.equal(sameBusinessName('Perenn Bakery', 'Perenn Bakery Shop', NASHVILLE), true);
  assert.equal(sameBusinessName('Jones Bar', 'Jones Bar Grill', NASHVILLE), true);
  assert.equal(sameBusinessName('Franklin Bakery', 'Franklin Cafe', NASHVILLE), false);
});

test('part 2d 2: one business, one spelling on a report: its list, its summary line and "Who AI named" agree', () => {
  const q = freeQuestion(BAKERY);
  const listed = names => ({
    prompt: q, provider: 'anthropic', model: 'stub', webSearch: true, at: AT,
    answer: names.join(', '), named: false, position: null, total: names.length, competitors: names,
  });
  // "Perenn" twice and "Perenn Bakery" once: "Perenn" is the spelling used most, everywhere.
  const g = grade(BAKERY, [listed(['Perenn Bakery', 'Ridge Cafe']), listed(['Perenn', 'Ridge Cafe']), listed(['Perenn'])]);
  const voice = shareOfVoice(g).rows.find(r => /Perenn/u.test(r.name));
  assert.equal(voice.name, 'Perenn');
  const html = page(g);
  assert.equal(html.includes('<li>Perenn Bakery</li>'), false, 'the first answer lists it as "Perenn" too');
  assert.ok(html.includes('<li>Perenn</li>'));
  const csv = reportCsvFor(g);
  assert.equal(/Perenn Bakery; Ridge Cafe/u.test(csv), false);
  assert.ok(csv.includes('Perenn; Ridge Cafe'));
});

// ---- part 2e (2026-12-02) ----------------------------------------------------------------------------------------------

import { secondLookMayAdd } from '../server/lib/answer-names.js';

test('part 2e 2: a sure second look may add these shorter names back; never a "must NOT" row', () => {
  for (const [said, owner, ctx] of [
    ["Merridee's", "Merridee's Breadbasket", { ...NASHVILLE, service: 'bakery' }],
    ['Parnassus', 'Parnassus Books', { ...NASHVILLE, service: 'bookstore' }],
    ['Dozen', 'Dozen Bakery', { ...NASHVILLE, service: 'bakery' }],
    ["Hattie B's", "Hattie B's Hot Chicken", { ...NASHVILLE, service: 'restaurant' }],
    ['Midas', 'Midas of Memphis', { city: 'Memphis', state: 'TN', service: 'auto repair' }],
    ['Great Clips', 'Great Clips Cool Springs', { city: 'Franklin', state: 'TN', service: 'hair salon' }],
    ['Rob Hardin Law', 'Rob Hardin Law Firm, PLLC', { ...NASHVILLE, service: 'lawyer' }],
    ['Lee Company', 'Lee Company Home Services', { ...NASHVILLE, service: 'hvac' }],
    ['Perenn', 'Perenn Bakery', { ...NASHVILLE, service: 'cafe' }],
  ]) assert.equal(secondLookMayAdd(said, owner, ctx), true, `${said} / ${owner}`);
  for (const [said, owner] of NOT_OWNER_ROWS) {
    assert.equal(secondLookMayAdd(said, owner, ctxFor(owner)), false, `must NOT: ${said} / ${owner}`);
  }
  assert.equal(secondLookMayAdd('Zephyr Plumbng', 'Zephyr Plumbing', NASHVILLE), true, 'not shorter: as before');
});

test('part 2f 1: a sure second look never adds a different business with fewer words', () => {
  for (const [said, owner, ctx] of [
    ['Rob Smith Law', 'Rob Hardin Law Firm, PLLC', { ...NASHVILLE, service: 'lawyer' }],
    ['Johnson Controls', 'Johnson Family Plumbing', { ...NASHVILLE, service: 'plumber' }],
    ['Elite Dental', 'Elite Home Services', { ...NASHVILLE, service: 'cleaning' }],
    ['Lee Air', 'Lee Company Home Services', { ...NASHVILLE, service: 'hvac' }],
    ['Great Clips Brentwood', 'Great Clips Cool Springs', { city: 'Franklin', state: 'TN', service: 'hair salon' }],
    ['Smith Plumbing', 'Smith Brothers Plumbing', { ...NASHVILLE, service: 'plumber' }],
    ['Midas', 'Midas Touch Cleaning', { ...NASHVILLE, service: 'cleaning' }],
    ['State Farm', 'State Farm Smith Agency', { ...NASHVILLE, service: 'insurance' }],
    ['Green', 'Green Hills Dental', { ...NASHVILLE, service: 'dentist' }],
    ['Main', 'Main Street Bakery', { ...NASHVILLE, service: 'bakery' }],
  ]) assert.equal(secondLookMayAdd(said, owner, ctx), false, `must NOT: ${said} / ${owner}`);
});

test('part 2f 2: the short form without its apostrophe is accepted by a sure second look', () => {
  const bakery = { ...NASHVILLE, service: 'bakery' };
  assert.equal(secondLookMayAdd('Merridees', "Merridee's Breadbasket", bakery), true);
  assert.equal(secondLookMayAdd('Merridee', "Merridee's Breadbasket", bakery), secondLookMayAdd("Merridee's", "Merridee's Breadbasket", bakery));
  assert.equal(secondLookMayAdd('Hattie Bs', "Hattie B's Hot Chicken", { ...NASHVILLE, service: 'restaurant' }), true);
});

test('part 2e 3: an apostrophe left out or added is still the owner, for the reader and the report alike', () => {
  for (const [a, b, service] of [
    ["Joe's Pizza", 'Joes Pizza', 'pizza'], ["Muddy's Bake Shop", 'Muddys Bake Shop', 'bakery'],
    ["Merridee's Breadbasket", 'Merridees Breadbasket', 'bakery'], ["Hattie B's Hot Chicken", 'Hattie Bs Hot Chicken', 'restaurant'],
  ]) {
    for (const [owner, said] of [[a, b], [b, a]]) {
      const input = { name: owner, ...NASHVILLE, service, website: '' };
      const text = `1. Ridge Drains\n2. ${said}\n3. Ace Plumbing`;
      const r = analyzeAnswer(text, input);
      assert.equal(r.named, true, `named: ${said} for ${owner}`);
      assert.equal(r.position, 2, `place: ${said}`);
      assert.equal(isOwnerName(said, owner, { ...NASHVILLE, service }), true, `report check: ${said}`);
      const html = page(grade(input, [entry(input, freeQuestion(input), text)]));
      assert.ok(html.includes('and yours was 2nd'), `report: ${said}`);
    }
  }
});
