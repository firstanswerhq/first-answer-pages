/**
 * Polish 2 (the mock judge's findings of 2026-11-30), fixes F, H and J: wording that fits any local business (a used
 * bookstore read "choose who to hire" and "Get a free estimate"), and the house wording rules on every page.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { servicePhrase, freeQuestion, extraQuestions } from '../server/lib/grader.js';
import { reviewTemplates, CARD_TIPS, CARD_HELP, CARD_PRINT_HELP, TIP_NAME_THE_JOB } from '../server/lib/review-kit.js';
import { CHECKS } from '../server/lib/grade-checks.js';

// ---- fix F ------------------------------------------------------------------------------------------------------

const TRADE_ONLY = /\b(?:hire|hiring|estimates?|jobs?|crews?|service calls?)\b/iu;

test('polish2 F: the review messages, the card tips and the check fixes fit a shop as well as a trade', () => {
  const t = reviewTemplates({ name: 'Hyde Brothers Booksellers', link: 'https://g.page/r/abc/review' });
  for (const [label, words] of [
    ['sms', t.sms], ['smsLong', t.smsLong], ['email', t.email], ['thanks', t.thanks],
    ['tips', CARD_TIPS.join(' ')], ['card help', CARD_HELP], ['print help', CARD_PRINT_HELP],
    ['check fixes', CHECKS.map(c => `${c.label ?? ''} ${c.fix ?? ''}`).join(' ')],
  ]) assert.equal(TRADE_ONLY.test(words), false, `${label}: ${TRADE_ONLY.exec(words)?.[0]}`);
  assert.ok(t.smsLong.includes('helps other people nearby choose where to go or who to call.'));
  assert.ok(t.emailBody.includes('helps other people nearby choose where to go or who to call.'));
  assert.ok(CARD_TIPS.includes(TIP_NAME_THE_JOB));
  const cta = CHECKS.find(c => /"Call now"/u.test(c.fix ?? ''));
  assert.equal(cta.fix, 'Add a clear button such as "Call now" or "Call or visit us" near the top of your home page.');
});

const PLACES = [
  ['used bookstore', 'used bookstores'],
  ['bookstore', 'bookstores'],
  ['Bookshop', 'bookshops'],
  ['rare bookseller', 'rare booksellers'],
  ['farmers market', 'farmers markets'],
  ['pizzeria', 'pizzerias'],
  ['wine bistro', 'wine bistros'],
  ['art gallery', 'art galleries'],
  ['laundromat', 'laundromats'],
  ['used car dealer', 'used car dealers'],
  ['bakery', 'bakeries'],
  ['dentist', 'dentists'],
  ['florist', 'florists'],
  ['salon', 'salons'],
  ['cafe', 'cafes'],
  ['gym', 'gyms'],
  // Trades keep the wording of the owner's decision.
  ['pressure washing', 'pressure washing businesses'],
  ['plumbers', 'plumbers'],
  ['HVAC repair', 'HVAC repair businesses'],
  ['water heater', 'water heater businesses'],
];

for (const [typed, phrase] of PLACES) {
  test(`polish2 F: "${typed}" reads "${phrase}" in the question`, () => {
    assert.deepEqual(servicePhrase(typed), { named: phrase });
  });
}

test('polish2 F: a used bookstore is asked about "used bookstores", never "used bookstore businesses"', () => {
  const input = { name: 'Hyde Brothers Booksellers', city: 'Fort Wayne', state: 'IN', service: 'used bookstore' };
  assert.equal(freeQuestion(input), 'Who are the best used bookstores in Fort Wayne, IN? Name your top 5.');
  for (const q of extraQuestions(input)) {
    assert.ok(q.includes('used bookstores in Fort Wayne, IN'), q);
    assert.equal(q.includes('bookstore businesses'), false, q);
  }
});
