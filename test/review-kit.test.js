/**
 * addon-review-kit tasks 1 to 4: the policy line, the review link order, the four messages, the coaching tips,
 * `setReviewLink`, and the "Ask for reviews" section of the full report.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  reviewLinkFor, reviewTemplates, smsLength, REVIEW_LINK_PLACEHOLDER, CUSTOMER_PLACEHOLDER, POLICY_LINE,
  FIND_LINK_LINE, LINK_ERROR, PASTE_FOR_CARD, TIP_WHAT_WENT_WRONG, TIP_NAME_THE_JOB, TIP_ANSWER_CALMLY, CARD_TIPS,
} from '../server/lib/review-kit.js';
import { REPLACE_CAPITALS } from '../server/lib/fix-kit.js';
import { reportPage, reviewCardPage, REVIEW_KIT_HEADING, REVIEW_CARD_LINK_TEXT, REVIEW_CARD_ASK } from '../server/lib/grade-html.js';
import { createApp } from '../server/app.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const GOOGLE = 'https://g.page/r/CbX1aBcDeFgHiJ/review';
const YELP = 'https://www.yelp.com/biz/acme-roofing-nashville';
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');
const BANNED = ['5 star', '5-star', 'five star', 'stars', 'rating', 'positive', 'discount', 'free', 'gift', 'in exchange', 'if you were happy', 'reward'];
const PROMISE = /will name|will rank|guarantee|\$/iu;

function storedGrade({ input = {}, found = {}, ...extra } = {}) {
  return {
    id: 'reviewAAAAAAAAAAAAAAAA', status: 'done',
    input: { name: 'Acme Roofing', city: 'Nashville', state: 'TN', service: 'roofers', website: 'https://acme.example/', ...input },
    createdAt: new Date(START).toISOString(), finishedAt: new Date(START).toISOString(), steps: [], facts: null,
    found: { phone: '(615) 555-0100', hours: [], address: '12 Main Street', website: 'https://acme.example/', reviewsLink: '', ...found },
    results: [{ id: 'reviews-visible', result: 'fail', detail: 'No reviews found.' }], ai: [],
    aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null, ...extra,
  };
}

// ---- task 1: the policy line --------------------------------------------------------------------------------------

test('task 1: the policy line says both of Google\'s rules, plainly', () => {
  assert.equal(POLICY_LINE, "Ask every customer, not only the happy ones. Don't offer anything in return for a review. Google's review rules don't allow either.");
  assert.ok(POLICY_LINE.includes('Ask every customer, not only the happy ones.'), 'no asking only some customers');
  assert.ok(POLICY_LINE.includes('offer anything in return for a review'), 'no rewards for reviews');
  assert.equal(PROMISE.test(POLICY_LINE), false);
});

// ---- task 2: the link, the messages, the tips ---------------------------------------------------------------------

test('task 2: link order: the pasted Google link, the Google link from the site, another site (messages only), none', () => {
  assert.deepEqual(reviewLinkFor(storedGrade({ reviewLink: GOOGLE, found: { reviewsLink: 'https://maps.app.goo.gl/other' } })),
    { link: GOOGLE, host: 'google', source: 'owner', google: true });
  assert.deepEqual(reviewLinkFor(storedGrade({ found: { reviewsLink: GOOGLE } })), { link: GOOGLE, host: 'google', source: 'site', google: true });
  assert.deepEqual(reviewLinkFor(storedGrade({ found: { reviewsLink: YELP } })), { link: YELP, host: 'yelp', source: 'site', google: false });
  assert.deepEqual(reviewLinkFor(storedGrade()), { link: '', host: '', source: 'none', google: false });
  // A stored link that is not a Google review link is never used.
  assert.equal(reviewLinkFor(storedGrade({ reviewLink: 'javascript:alert(1)' })).source, 'none');
  assert.equal(reviewLinkFor(storedGrade({ reviewLink: YELP })).source, 'none');
});

test('task 2: the four messages carry the name and the link, and [CUSTOMER NAME] as the only other placeholder', () => {
  const t = reviewTemplates({ name: 'Acme Roofing', link: GOOGLE });
  for (const key of ['sms', 'smsLong', 'email', 'thanks']) {
    assert.ok(t[key].includes('Acme Roofing'), key);
    assert.ok(t[key].includes(CUSTOMER_PLACEHOLDER), key);
    const placeholders = t[key].match(/\[[A-Z ]+\]|\b[A-Z]{3,}(?: [A-Z]{3,})+\b/gu) ?? [];
    assert.deepEqual([...new Set(placeholders)], [CUSTOMER_PLACEHOLDER], key);
  }
  for (const key of ['sms', 'smsLong', 'email']) assert.ok(t[key].includes(GOOGLE), key);
  assert.ok(t.email.startsWith(`Subject: ${t.emailSubject}\n\n`));
  assert.ok(smsLength(t.sms) <= 160, `the short text is ${smsLength(t.sms)} characters`);
  assert.equal(smsLength('\u{1F600}ab'), 3, 'code points, not UTF-16 units');
  for (const key of ['sms', 'smsLong', 'email']) assert.match(t[key], /honest review/u, key);
});

test('task 2: no stars, no rating, no reward, never only some customers, never says what to write', () => {
  const t = reviewTemplates({ name: 'Acme Roofing', link: GOOGLE });
  for (const key of ['sms', 'smsLong', 'email', 'thanks']) {
    const text = t[key].toLowerCase();
    for (const word of BANNED) assert.equal(text.includes(word), false, `${key}: "${word}"`);
    assert.equal(PROMISE.test(text), false, key);
    assert.equal(/\bplease (?:say|mention|write that)\b/u.test(text), false, `${key} tells the customer what to say`);
  }
});

test('task 2: with no link the messages show the placeholder', () => {
  const t = reviewTemplates({ name: 'Acme Roofing' });
  for (const key of ['sms', 'smsLong', 'email']) assert.ok(t[key].includes(REVIEW_LINK_PLACEHOLDER), key);
  assert.equal(REVIEW_LINK_PLACEHOLDER, 'ADD YOUR REVIEW LINK');
});

test('task 2: a hostile name and link are one plain line in the messages', () => {
  const t = reviewTemplates({ name: 'Acme\r\nBcc: x\u0000 <b>Roofing</b>', link: 'https://g.page/r/x\nEvil: y' });
  for (const key of ['sms', 'smsLong', 'thanks']) assert.equal(/[\r\n\u0000]/u.test(t[key]), false, key);
  assert.ok(t.sms.includes('Acme Bcc: x <b>Roofing</b>'));
  assert.equal(t.emailSubject.includes('\n'), false);
});

test('coaching tips (Q11 and Q12): present, plain, no promise, and the banned words never in a message', () => {
  assert.equal(TIP_WHAT_WENT_WRONG, 'When you ask, invite the customer to mention anything that went wrong and how you fixed it. Those reviews tell people the most.');
  assert.equal(TIP_NAME_THE_JOB, 'Ask customers to name the job you did for them. Reviews that name the service help people and AI assistants know what you are good at.');
  assert.equal(TIP_ANSWER_CALMLY, 'Answer every bad review in a specific, calm way. Keep your phone, address and hours the same everywhere they appear.');
  assert.deepEqual(CARD_TIPS, [TIP_WHAT_WENT_WRONG, TIP_NAME_THE_JOB, TIP_ANSWER_CALMLY]);
  for (const tip of CARD_TIPS) {
    assert.equal(PROMISE.test(tip), false, tip);
    assert.equal(/\bstars?\b|rating/iu.test(tip), false, tip);
  }
});

// ---- task 3: setReviewLink ----------------------------------------------------------------------------------------

const cleanups = [];
after(async () => {
  for (const fn of cleanups.reverse()) await fn();
});

async function appWithGrade(grade = storedGrade()) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-review-kit-'));
  for (const name of ['listings.json', 'categories.json']) await fs.copyFile(path.join(REPO_DATA, name), path.join(dir, name));
  cleanups.push(() => fs.rm(dir, { recursive: true, force: true }));
  const app = createApp({ dataDir: dir, config: { baseUrl: 'http://example.test', graderSecret: 'test-secret', demoMode: false } });
  const ctx = app.locals.ctx;
  await ctx.store.collection('grades').append(grade);
  return ctx;
}

test('task 3: a Google link is stored; a non-review link and javascript: are refused; empty removes; nothing else changes', async () => {
  const ctx = await appWithGrade();
  const id = 'reviewAAAAAAAAAAAAAAAA';
  const before = structuredClone(await ctx.grader.get(id));

  assert.deepEqual(await ctx.grader.setReviewLink(id, `  ${GOOGLE} `), { ok: true, removed: false });
  const stored = await ctx.grader.get(id);
  assert.equal(stored.reviewLink, GOOGLE);
  assert.deepEqual({ ...stored, reviewLink: undefined }, { ...before, reviewLink: undefined }, 'the score, results and answers are unchanged');

  for (const bad of ['https://acme.example/reviews', 'javascript:alert(1)', 'http://g.page/r/x/review', YELP, 'https://www.google.com/url?q=https://evil.example']) {
    assert.deepEqual(await ctx.grader.setReviewLink(id, bad), { ok: false, reason: 'invalid' }, bad);
  }
  assert.equal((await ctx.grader.get(id)).reviewLink, GOOGLE, 'a refused link changes nothing');

  assert.deepEqual(await ctx.grader.setReviewLink(id, ''), { ok: true, removed: true });
  assert.equal(Object.hasOwn(await ctx.grader.get(id), 'reviewLink'), false);
  assert.deepEqual(await ctx.grader.get(id), before);

  assert.deepEqual(await ctx.grader.setReviewLink('nopeAAAAAAAAAAAAAAAAAA', GOOGLE), { ok: false, reason: 'not_found' });
});

// ---- task 4: the section ------------------------------------------------------------------------------------------

const preOf = (html, id) => new RegExp(`<pre id="${id}">([\\s\\S]*?)</pre>`, 'u').exec(html)?.[1];
const kitOf = html => {
  const at = html.indexOf('<section class="grade-kit grade-review-kit" id="review-kit">');
  return at === -1 ? '' : html.slice(at, html.indexOf('</section>', at));
};

test('task 4: present when unlocked, after the fix kit and the fix pack, with four boxes and hidden Copy buttons', () => {
  const html = reportPage(storedGrade({ found: { reviewsLink: GOOGLE } }), { leadGate: false });
  const kit = kitOf(html);
  assert.ok(kit.includes(`<h2>${REVIEW_KIT_HEADING}</h2>`));
  assert.ok(html.indexOf('Your fix kit') < html.indexOf(REVIEW_KIT_HEADING));
  assert.ok(html.indexOf('Your fix pack') < html.indexOf(REVIEW_KIT_HEADING));
  for (const id of ['review-sms', 'review-sms-long', 'review-email', 'review-thanks']) {
    assert.ok(preOf(html, id) !== undefined, id);
    assert.ok(kit.includes(`<button type="button" class="copy-btn button" data-copy="${id}" hidden>Copy</button>`), id);
  }
  assert.ok(preOf(html, 'review-sms').includes(GOOGLE));
  assert.ok(kit.includes(esc(POLICY_LINE)));
  assert.equal(kit.split(esc(POLICY_LINE)).length - 1, 1, 'the policy line once');
  assert.ok(kit.includes(esc(TIP_WHAT_WENT_WRONG)));
  assert.ok(kit.includes(REPLACE_CAPITALS));
  assert.ok(kit.includes('action="/grade/reviewAAAAAAAAAAAAAAAA/review-link"'));
  assert.ok(kit.includes(`href="/grade/reviewAAAAAAAAAAAAAAAA/review-card">${REVIEW_CARD_LINK_TEXT}</a>`), 'the card with a Google link');
  assert.ok(kit.includes('characters long.'));
});

test('task 4: absent when locked', () => {
  const html = reportPage(storedGrade({ found: { reviewsLink: GOOGLE } }));
  assert.equal(html.includes('id="review-kit"'), false);
  assert.equal(html.includes(REVIEW_KIT_HEADING), false);
});

test('task 4: the placeholder and the "where to find it" line with no link; no card without a Google link', () => {
  const none = kitOf(reportPage(storedGrade(), { leadGate: false }));
  assert.ok(none.includes(REVIEW_LINK_PLACEHOLDER));
  assert.ok(none.includes(FIND_LINK_LINE));
  assert.ok(none.includes(PASTE_FOR_CARD));
  assert.equal(none.includes('/review-card'), false);
  const yelp = kitOf(reportPage(storedGrade({ found: { reviewsLink: YELP } }), { leadGate: false }));
  assert.ok(yelp.includes(YELP), 'another site is used for the messages');
  assert.equal(yelp.includes('/review-card'), false, 'but never for the card');
  assert.ok(yelp.includes(PASTE_FOR_CARD));
});

test('task 4: a hostile name and a hostile error value are escaped', () => {
  const html = reportPage(storedGrade({ input: { name: 'Acme <script>alert(1)</script>' } }), {
    leadGate: false, reviewLinkError: LINK_ERROR, reviewLinkValue: '"><script>alert(2)</script>',
  });
  const kit = kitOf(html);
  assert.equal(kit.includes('<script>'), false);
  assert.ok(kit.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(kit.includes(esc(LINK_ERROR)));
  assert.ok(kit.includes('aria-invalid="true"'));
});

test('task 4: a stored Grade with no reviewLink still renders (old Grades)', () => {
  const old = storedGrade();
  delete old.found.reviewsLink;
  assert.doesNotThrow(() => reportPage(old, { leadGate: false }));
});

test('task 10 (page): the card page with a Google link, and without one', () => {
  const card = reviewCardPage(storedGrade({ reviewLink: GOOGLE }));
  assert.equal((card.match(/<svg/gu) ?? []).length, 1);
  assert.ok(card.includes(GOOGLE));
  assert.ok(card.includes(REVIEW_CARD_ASK));
  for (const tip of CARD_TIPS) assert.ok(card.includes(esc(tip)), tip);
  assert.equal(/<script/iu.test(card), false);
  const none = reviewCardPage(storedGrade());
  assert.equal(none.includes('<svg'), false);
  assert.ok(none.includes(PASTE_FOR_CARD));
});
