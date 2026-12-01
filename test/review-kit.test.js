/**
 * addon-review-kit, with the wording and code fixes of 2026-11-29: the policy line, the review link (where it comes
 * from, the one check every pasted link passes), the four messages, the coaching tips, `setReviewLink`, the "Ask for
 * reviews" section and the card page. Tests named "reader N" and "code N" follow the two fix lists.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  reviewLinkFor, reviewTemplates, smsLength, smsLengthWithoutName, fitsQr, REVIEW_LINK_PLACEHOLDER, CUSTOMER_PLACEHOLDER,
  INTRO_LINE, POLICY_LINE, NO_LINK_LINE, foundLinkLine, otherSiteLine, SAVE_HELP, SAVED_LINE, LINK_ERROR, PASTE_FOR_CARD,
  placeholderLine, COPY_LINE, TIP_WHAT_WENT_WRONG, TIP_NAME_THE_JOB, TIP_ANSWER_CALMLY, CARD_TIPS, CARD_TIPS_HEADING,
  CARD_HOW, CARD_HELP, TOO_LONG_LINE, NO_CARD_YET, CARD_PRINT_HELP, REMOVED_LINE, REMOVE_HELP,
} from '../server/lib/review-kit.js';
import { reviewLinkHref, isReviewShaped, siteReviewLinkHref } from '../server/lib/review-link.js';
import {
  reportPage, reviewCardPage, REVIEW_KIT_HEADING, REVIEW_CARD_LINK_TEXT, REVIEW_CARD_ASK, REVIEW_HELP,
  REVIEW_CARD_LINE_TAIL, REVIEW_CARD_LINK_ONLY_TAIL, PRINT_CARD_TEXT, REVIEW_LINK_OTHER_LABEL,
} from '../server/lib/grade-html.js';
import { createApp } from '../server/app.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const GOOGLE = 'https://g.page/r/CbX1aBcDeFgHiJ/review';
const YELP = 'https://www.yelp.com/biz/acme-roofing-nashville';
const LONG = `https://g.page/r/${'a'.repeat(283)}`; // 300 characters: too long for a code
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

const preOf = (html, id) => new RegExp(`<pre id="${id}">([\\s\\S]*?)</pre>`, 'u').exec(html)?.[1];
const kitOf = html => {
  const at = html.indexOf('<section class="grade-kit grade-review-kit" id="review-kit">');
  return at === -1 ? '' : html.slice(at, html.indexOf('</section>', at));
};
const unescape = s => s.replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&');

// ---- the policy line and its source ---------------------------------------------------------------------------

test('reader 6: the policy line; the source and date are in the code comment', async () => {
  assert.equal(POLICY_LINE, "Ask every customer, not only the happy ones, and don't offer anything in return for a review. Google's rules don't allow picking who you ask or giving rewards.");
  const source = await fs.readFile(fileURLToPath(new URL('../server/lib/review-kit.js', import.meta.url)), 'utf8');
  assert.ok(source.includes('https://support.google.com/contributionpolicy/answer/7400114'));
  assert.ok(source.includes('2026-11-29'));
  assert.equal(/not re-checked|NOT\s+re-checked/u.test(source), false, 'the old "not checked" note is gone');
});

// ---- code 1 and 3: the link -----------------------------------------------------------------------------------

test('code 1: a link from the website is used only when it is review-shaped; /maps/dir/ is "no link found"', () => {
  for (const link of [GOOGLE, 'https://maps.app.goo.gl/AbC123', 'https://www.google.com/maps/place/Acme+Roofing/@36.1,-86.7,15z',
    'https://search.google.com/local/writereview?placeid=ChIJ123', 'https://search.google.com/local/reviews?placeid=ChIJ123',
    'https://www.google.com/search?q=acme#lrd=0x1,1']) {
    assert.ok(isReviewShaped(link), link);
    const got = reviewLinkFor(storedGrade({ found: { reviewsLink: link } }));
    assert.equal(got.source, 'site', link);
    assert.equal(got.card, true, link);
  }
  for (const link of ['https://www.google.com/maps/dir/?api=1&destination=Acme', 'https://www.google.com/maps/@36.1,-86.7,15z', 'https://maps.google.com/maps?q=acme']) {
    assert.equal(isReviewShaped(link), false, link);
    assert.deepEqual(reviewLinkFor(storedGrade({ found: { reviewsLink: link } })), { link: '', host: '', source: 'none', google: false, card: false }, link);
  }
});

test('code 1: link order, and the card only for a pasted or review-shaped Google link', () => {
  assert.deepEqual(reviewLinkFor(storedGrade({ reviewLink: GOOGLE, found: { reviewsLink: 'https://maps.app.goo.gl/other' } })),
    { link: GOOGLE, host: 'google', source: 'owner', google: true, card: true });
  const yelp = reviewLinkFor(storedGrade({ found: { reviewsLink: YELP } }));
  assert.deepEqual(yelp, { link: YELP, host: 'yelp', source: 'site', google: false, card: false });
  assert.equal(reviewLinkFor(storedGrade()).source, 'none');
  assert.equal(reviewLinkFor(storedGrade({ reviewLink: 'javascript:alert(1)' })).source, 'none');
});

test('code 3: refused pasted links: backslash, full-width letter, empty user part, non-ASCII, redirect paths', () => {
  for (const bad of [
    'https://g.page\\r\\abc/review', 'https://g.page/r/\uFF41bc/review', 'https://@g.page/r/abc/review', 'https://user@g.page/r/abc',
    'https://g.page/r/caf\u00E9/review', 'https://g.page/r/abc\u202E/review', 'https://g.page/r/abc review',
    'https://www.google.com/url?q=https://evil.example', 'https://www.google.com//url?q=https://evil.example',
    'https://www.google.com/%75rl?q=https://evil.example', 'https://www.google.com/URL?q=x', 'https://www.google.com/local_url?q=x',
    'https://www.google.com/maps/url?q=x', 'https://maps.google.com/url?q=x', 'https://www.google.com/search?q=acme&btnI=1#lrd=0x1',
    'https://www.google.com/search?q=acme&BTNI=1#lrd=0x1', 'http://g.page/r/abc/review', 'https://acme.example/reviews', YELP, '',
  ]) {
    assert.equal(reviewLinkHref(bad), '', bad);
  }
  assert.equal(reviewLinkHref(` ${GOOGLE} `), GOOGLE);
  assert.equal(reviewLinkHref('HTTPS://G.PAGE/r/Abc/review'), 'https://g.page/r/Abc/review', 'the parsed address');
});

test('code 3: the link in the messages, on the card and in the QR code is the same string', () => {
  const g = storedGrade({ reviewLink: 'https://G.page/r/Abc/review' });
  const { link } = reviewLinkFor(g);
  assert.equal(link, 'https://g.page/r/Abc/review');
  const t = reviewTemplates({ name: 'Acme Roofing', link });
  for (const key of ['sms', 'smsLong', 'email']) assert.ok(t[key].includes(link), key);
  const card = reviewCardPage(g);
  assert.ok(card.includes(`<p class="review-card-link">${esc(link)}</p>`));
});

// ---- the messages ----------------------------------------------------------------------------------------------

test('the four messages carry the name and the link, and [CUSTOMER NAME] as the only other placeholder', () => {
  const t = reviewTemplates({ name: 'Acme Roofing', link: GOOGLE });
  for (const key of ['sms', 'smsLong', 'email', 'thanks']) {
    assert.ok(t[key].includes('Acme Roofing'), key);
    assert.ok(t[key].includes(CUSTOMER_PLACEHOLDER), key);
  }
  for (const key of ['sms', 'smsLong', 'email']) assert.ok(t[key].includes(GOOGLE), key);
  assert.ok(t.email.startsWith(`Subject: ${t.emailSubject}\n\n`));
  assert.ok(smsLength(t.sms) <= 160);
  for (const key of ['sms', 'smsLong', 'email']) assert.match(t[key], /honest review/u, key);
});

test('reader 16, judge fixes part 2 item F: "helps other people nearby choose where to go or who to call"', () => {
  const t = reviewTemplates({ name: 'Acme Roofing', link: GOOGLE });
  assert.ok(t.smsLong.includes('helps other people nearby choose where to go or who to call'));
  assert.ok(t.email.includes('helps other people nearby choose where to go or who to call'));
  for (const key of ['sms', 'smsLong', 'email', 'thanks']) assert.equal(/who to hire|the job\b/u.test(t[key]), false, key);
  for (const key of ['sms', 'smsLong', 'email', 'thanks']) assert.equal(/nearby decide/u.test(t[key]), false, key);
});

test('banned words: no stars, no rating, no reward, never only some customers', () => {
  for (const link of [GOOGLE, '']) {
    const t = reviewTemplates({ name: 'Acme Roofing', link });
    for (const key of ['sms', 'smsLong', 'email', 'thanks']) {
      const text = t[key].toLowerCase();
      for (const word of BANNED) assert.equal(text.includes(word), false, `${key}: "${word}"`);
      assert.equal(PROMISE.test(text), false, key);
    }
  }
});

test('code 6 and reader 9: the text length is counted without the [CUSTOMER NAME] placeholder; no count without a link', () => {
  const t = reviewTemplates({ name: 'Acme Roofing', link: GOOGLE });
  assert.equal(smsLengthWithoutName(t.sms), smsLength(t.sms) - smsLength(CUSTOMER_PLACEHOLDER));
  assert.equal(REVIEW_HELP.sms(91), "Paste this into a new text to your customer. It's 91 characters before you add the customer's name. Keeping it under 160 lets it send as one text.");
  const kit = kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false }));
  assert.ok(kit.includes(esc(REVIEW_HELP.sms(smsLengthWithoutName(t.sms)))));
  const none = kitOf(reportPage(storedGrade(), { leadGate: false }));
  assert.ok(none.includes(esc(REVIEW_HELP.smsNoLink)));
  assert.equal(none.includes('characters before you add'), false, 'no count when the link is missing');
  assert.equal(REVIEW_HELP.smsLong, 'Paste this into a new text when you want to say a little more.');
});

test('reader 8 and 10: the email and thank-you help lines', () => {
  assert.equal(REVIEW_HELP.email, 'Send this as an email. Paste the first line, without the word "Subject:", into the subject box. Paste the rest into the message.');
  assert.equal(REVIEW_HELP.thanks, 'Use this to answer a review a customer already left. Paste it as your reply under that review in your Google Business Profile.');
  const kit = kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false }));
  assert.ok(kit.includes(esc(REVIEW_HELP.email)));
  assert.ok(kit.includes(esc(REVIEW_HELP.thanks)));
});

test('a hostile name and link are one plain line in the messages', () => {
  const t = reviewTemplates({ name: 'Acme\r\nBcc: x\u0000 <b>Roofing</b>', link: 'https://g.page/r/x\nEvil: y' });
  for (const key of ['sms', 'smsLong', 'thanks']) assert.equal(/[\r\n\u0000]/u.test(t[key]), false, key);
  assert.equal(t.emailSubject.includes('\n'), false);
});

// ---- the tips -------------------------------------------------------------------------------------------------

test('reader 7: the reworded tips, each shown once, under "Tips for you (these don\'t print)"', () => {
  assert.equal(TIP_WHAT_WENT_WRONG, "Let customers know it's fine to mention anything that went wrong and how you fixed it. What they write is up to them.");
  // Final read item 32: "What they write is up to them." once, not in two tips in a row.
  // Judge fixes part 2 item F: never "the job".
  assert.equal(TIP_NAME_THE_JOB, "It's fine to remind a customer what you did for them. Reviews that name the visit or the work help people and AI assistants understand what you do.");
  assert.equal(CARD_TIPS.join(' ').split('What they write is up to them.').length - 1, 1);
  assert.equal(TIP_ANSWER_CALMLY, 'Answer every bad review calmly, and say what you did about it.');
  assert.equal(CARD_TIPS_HEADING, "Tips for you (these don't print)");
  for (const tip of CARD_TIPS) {
    assert.equal(/phone, address and hours/u.test(tip), false);
    assert.equal(PROMISE.test(tip), false, tip);
  }
  const card = reviewCardPage(storedGrade({ reviewLink: GOOGLE }));
  assert.ok(card.includes(`<h2>${esc(CARD_TIPS_HEADING)}</h2>`));
  for (const tip of CARD_TIPS) assert.equal(card.split(esc(tip)).length - 1, 1, tip);
  const kit = kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false }));
  assert.equal(kit.split(esc(TIP_WHAT_WENT_WRONG)).length - 1, 1);
});

// ---- setReviewLink -------------------------------------------------------------------------------------------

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

test('setReviewLink: stores the parsed address; refuses bad links and arrays without deleting; empty removes', async () => {
  const ctx = await appWithGrade();
  const id = 'reviewAAAAAAAAAAAAAAAA';
  const before = structuredClone(await ctx.grader.get(id));

  assert.deepEqual(await ctx.grader.setReviewLink(id, '  HTTPS://G.page/r/Abc/review '), { ok: true, removed: false });
  assert.equal((await ctx.grader.get(id)).reviewLink, 'https://g.page/r/Abc/review');
  for (const bad of ['https://acme.example/reviews', 'javascript:alert(1)', 'https://@g.page/r/x', 'https://www.google.com/%75rl?q=x', [GOOGLE, ''], 42]) {
    assert.deepEqual(await ctx.grader.setReviewLink(id, bad), { ok: false, reason: 'invalid' }, String(bad));
  }
  assert.equal((await ctx.grader.get(id)).reviewLink, 'https://g.page/r/Abc/review', 'a refused value never deletes the link');
  assert.deepEqual(await ctx.grader.setReviewLink(id, ''), { ok: true, removed: true });
  assert.deepEqual(await ctx.grader.get(id), before, 'the score, results and answers are unchanged');
  assert.deepEqual(await ctx.grader.setReviewLink('nopeAAAAAAAAAAAAAAAAAA', GOOGLE), { ok: false, reason: 'not_found' });
});

// ---- the section ----------------------------------------------------------------------------------------------

test('reader 13, 14 and 15: the first line, the help under the box, the placeholder and copy lines', () => {
  const kit = kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false }));
  assert.ok(kit.includes(`<h2>${REVIEW_KIT_HEADING}</h2>\n  <p>${esc(INTRO_LINE)}</p>`));
  assert.equal(INTRO_LINE, "Here are ready-made messages to ask customers for an honest Google review, plus a card you can print. Copy a message, put in the customer's name, and send it from your own phone or email. We don't send anything for you.");
  // Final read item 26: under the box only how to remove it (the "paste it and tap Save the link" words are above it).
  assert.ok(kit.includes(esc(REMOVE_HELP)));
  assert.equal(REMOVE_HELP, 'To remove it, clear the box and tap Save the link.');
  assert.equal(kit.includes(esc(SAVE_HELP)), false);
  assert.equal(SAVE_HELP, "Tap Save the link and we'll put it in every message below. To remove it, clear the box and tap Save the link.");
  assert.ok(kit.includes(esc(COPY_LINE)));
  assert.equal(COPY_LINE, 'Tap Copy, or select the text and copy it.');
  // Fixes 2026-11-30 tests item 2 (house test V244): the report says "tap", never "press".
  for (const line of [NO_LINK_LINE, SAVE_HELP, COPY_LINE]) assert.equal(/\bpress\b/iu.test(line), false, line);
  assert.ok(NO_LINK_LINE.endsWith('paste it in the box below and tap Save the link. We\'ll fill it into every message.'));
  assert.equal(/\bpress\b/u.test(kit.replace(/<[^>]*>/gu, ' ')), false, 'no "press" in the section');
  assert.equal(placeholderLine(true), "Replace [CUSTOMER NAME] with the customer's first name before you send.");
  assert.equal(placeholderLine(false), "Replace [CUSTOMER NAME] with the customer's first name and ADD YOUR REVIEW LINK with your link before you send.");
  assert.ok(kit.includes(esc(placeholderLine(true))));
  assert.equal(kit.includes('Replace the CAPITAL WORDS'), false);
  assert.ok(kitOf(reportPage(storedGrade(), { leadGate: false })).includes(esc(placeholderLine(false))));
  assert.ok(kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false, reviewLinkSaved: true })).includes(esc(SAVED_LINE)));
  assert.equal(kit.includes(esc(SAVED_LINE)), false);
  assert.equal(SAVED_LINE, 'Saved. Your link is now in the messages below.');
});

test('reader 2 and code 1: the line says where the link came from', () => {
  const none = kitOf(reportPage(storedGrade(), { leadGate: false }));
  assert.ok(none.includes(esc(NO_LINK_LINE)));
  assert.ok(none.includes(REVIEW_LINK_PLACEHOLDER));
  assert.ok(none.indexOf(esc(NO_LINK_LINE)) < none.indexOf('<form'), 'above the form');
  const site = kitOf(reportPage(storedGrade({ found: { reviewsLink: GOOGLE } }), { leadGate: false }));
  assert.ok(site.includes(esc(foundLinkLine(GOOGLE))));
  assert.equal(foundLinkLine(GOOGLE), `We found this review link on your website and put it in the messages: ${GOOGLE}. If it's wrong, paste the right one below.`);
  const yelp = kitOf(reportPage(storedGrade({ found: { reviewsLink: YELP } }), { leadGate: false }));
  assert.ok(yelp.includes(esc(otherSiteLine('yelp'))));
  assert.equal(otherSiteLine('yelp'), 'We found your Yelp review link on your website and used it in the messages. The printable card needs a Google review link. Paste yours below to get one.');
  assert.equal(yelp.includes('/review-card'), false, 'never a card from another site');
  const dir = kitOf(reportPage(storedGrade({ found: { reviewsLink: 'https://www.google.com/maps/dir/?api=1&destination=Acme' } }), { leadGate: false }));
  assert.ok(dir.includes(esc(NO_LINK_LINE)), 'a directions link is "no link found"');
  assert.equal(dir.includes('/maps/dir/'), false);
  const pasted = kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false }));
  assert.equal(pasted.includes('We found'), false);
  assert.equal(pasted.includes(esc(NO_LINK_LINE)), false);
  for (const line of [NO_LINK_LINE, foundLinkLine(GOOGLE), otherSiteLine('facebook')]) {
    // "tap Save the link" names our own button on this page, not one of Google's.
    assert.equal(/\b(?:menu|button|tap|click) /iu.test(line.replace(/\btap Save the link\b/gu, '')), false, 'no Google menu items or buttons named');
  }
});

test('reader 3 and code 2: the card line, and no promise of a code for a link too long for one', () => {
  const kit = kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false }));
  assert.ok(kit.includes(`<a href="/grade/reviewAAAAAAAAAAAAAAAA/review-card">${REVIEW_CARD_LINK_TEXT}</a>. ${esc(REVIEW_CARD_LINE_TAIL)}`));
  assert.equal(REVIEW_CARD_LINE_TAIL, 'It has a QR code, a square pattern a customer points a phone camera at to open your Google review page.');
  assert.equal(fitsQr(LONG), false);
  assert.equal(reviewLinkHref(LONG), LONG);
  const long = kitOf(reportPage(storedGrade({ reviewLink: LONG }), { leadGate: false }));
  assert.ok(long.includes(esc(REVIEW_CARD_LINK_ONLY_TAIL)));
  assert.equal(long.includes('QR code, a square pattern'), false, 'no promise of a code');
  const none = kitOf(reportPage(storedGrade(), { leadGate: false }));
  assert.ok(none.includes(PASTE_FOR_CARD));
});

test('reader 11: the refused-link message', () => {
  assert.equal(LINK_ERROR, "That doesn't look like a Google review link, so we didn't save it. Copy the review link Google gives you in your Business Profile and paste it here.");
  const html = reportPage(storedGrade({ input: { name: 'Acme <script>alert(1)</script>' } }), {
    leadGate: false, reviewLinkError: LINK_ERROR, reviewLinkValue: '"><script>alert(2)</script>',
  });
  const kit = kitOf(html);
  assert.equal(kit.includes('<script>'), false);
  assert.ok(kit.includes(esc(LINK_ERROR)));
  assert.ok(kit.includes('aria-invalid="true"'));
});

test('present when unlocked, absent when locked; four hidden Copy buttons', () => {
  const html = reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false });
  const kit = kitOf(html);
  for (const id of ['review-sms', 'review-sms-long', 'review-email', 'review-thanks']) {
    assert.ok(preOf(html, id) !== undefined, id);
    assert.ok(kit.includes(`<button type="button" class="copy-btn button" data-copy="${id}" hidden>Copy</button>`), id);
  }
  // The headings themselves, not the "On this page" links at the top (final read item 21), which name both.
  const packAt = html.indexOf('<h2 id="words-to-paste">Words to paste: Google profile and FAQ</h2>');
  const kitAt = html.indexOf(`<h2>${REVIEW_KIT_HEADING}</h2>`);
  assert.ok(packAt !== -1 && kitAt !== -1);
  assert.ok(packAt < kitAt);
  // Final read item 23: "Want help?" after "Ask for reviews".
  assert.ok(kitAt < html.indexOf('<h2>Want help?</h2>'));
  assert.equal(reportPage(storedGrade({ reviewLink: GOOGLE })).includes(REVIEW_KIT_HEADING), false);
});

test('a stored Grade with no reviewsLink still renders (old Grades)', () => {
  const old = storedGrade();
  delete old.found.reviewsLink;
  assert.doesNotThrow(() => reportPage(old, { leadGate: false }));
});

// ---- the card page --------------------------------------------------------------------------------------------

test('reader 1 and 4: the card says how to scan it, and the page how to test and print it; no script', () => {
  const card = reviewCardPage(storedGrade({ reviewLink: GOOGLE }));
  assert.equal((card.match(/<svg/gu) ?? []).length, 1);
  assert.ok(card.includes(REVIEW_CARD_ASK));
  assert.ok(card.indexOf(REVIEW_CARD_ASK) < card.indexOf(esc(CARD_HOW)) && card.indexOf(esc(CARD_HOW)) < card.indexOf('<svg'));
  assert.equal(CARD_HOW, "Point your phone's camera at the square below and tap the link. It opens our Google review page, where you can leave an honest review.");
  assert.ok(card.includes(esc(CARD_HELP)));
  assert.ok(CARD_HELP.startsWith('Test it first:'));
  // Final read item 27: only the small optional script for the Print button; no inline script.
  assert.deepEqual([...card.matchAll(/<script\b[^>]*>/giu)].map(m => m[0]), ['<script type="module" src="/js/report-tools.js">']);
  assert.ok(card.includes(`<a href="#print" class="button" data-print hidden>${PRINT_CARD_TEXT}</a>`));
  assert.equal(PRINT_CARD_TEXT, 'Print this card');
  assert.ok(card.includes(esc(CARD_HELP)), 'the keyboard words stay as the fallback');
  assert.equal(reviewCardPage(storedGrade()).includes('data-print'), false, 'no button without a card');
});

test('final read 26: a link found on the website: the box is optional and has no save help', () => {
  const site = kitOf(reportPage(storedGrade({ found: { reviewsLink: GOOGLE } }), { leadGate: false }));
  assert.ok(site.includes(`<label for="review-link">${REVIEW_LINK_OTHER_LABEL}</label>`));
  assert.equal(REVIEW_LINK_OTHER_LABEL, 'Use a different link (optional)');
  assert.equal(site.includes(esc(SAVE_HELP)), false);
  assert.equal(site.includes(esc(REMOVE_HELP)), false);
  // No link: the "tap Save the link" sentence once (above the box), and under it only the remove line.
  const none = kitOf(reportPage(storedGrade(), { leadGate: false }));
  assert.equal(none.split('tap Save the link. We&#39;ll fill it').length - 1, 1);
  assert.ok(none.includes(esc(REMOVE_HELP)));
  assert.equal(none.includes(esc(SAVE_HELP)), false);
});

test('final read 35: the longer text message ends with the link', () => {
  const t = reviewTemplates({ name: 'Acme Roofing', link: GOOGLE });
  assert.ok(t.smsLong.endsWith(GOOGLE));
  assert.ok(reviewTemplates({ name: 'Acme Roofing' }).smsLong.endsWith(REVIEW_LINK_PLACEHOLDER));
});

test('reader 5 and code 2: a link too long for a code: the card says so and shows the link only', () => {
  const card = reviewCardPage(storedGrade({ reviewLink: LONG }));
  assert.equal(card.includes('<svg'), false);
  assert.ok(card.includes(esc(TOO_LONG_LINE)));
  assert.equal(TOO_LONG_LINE, 'Your link is too long to turn into a QR code, so this card shows the link only. The review link Google gives you is short. Paste that one on the report to get a code.');
  assert.ok(card.includes(LONG));
  assert.equal(card.includes(esc(CARD_HOW)), false, 'no "point your camera" line without a code');
});

test('reader 12: the card page with no card', () => {
  const card = reviewCardPage(storedGrade());
  assert.equal(card.includes('<svg'), false);
  assert.ok(card.includes(esc(NO_CARD_YET)));
  assert.equal(NO_CARD_YET, 'There\'s no card yet. Go back to the report and paste your Google review link under "Ask for reviews".');
});

test('code 7: a hostile business name in the card title and body is escaped', () => {
  const card = reviewCardPage(storedGrade({ reviewLink: GOOGLE, input: { name: '</title><script>alert(1)</script>' } }));
  assert.equal(card.includes('<script>alert'), false);
  assert.equal(card.includes('</title><script>'), false);
  const title = /<title>([\s\S]*?)<\/title>/u.exec(card)[1];
  assert.ok(unescape(title).includes('</title><script>alert(1)</script>'));
});

test('wording: no promise words, no dollar signs, no "tool", American spelling, contractions', () => {
  const fixed = [
    INTRO_LINE, POLICY_LINE, NO_LINK_LINE, foundLinkLine(GOOGLE), otherSiteLine('yelp'), SAVE_HELP, SAVED_LINE, LINK_ERROR,
    PASTE_FOR_CARD, placeholderLine(true), placeholderLine(false), COPY_LINE, ...CARD_TIPS, CARD_TIPS_HEADING, CARD_HOW, CARD_HELP,
    TOO_LONG_LINE, NO_CARD_YET, REVIEW_HELP.sms(90), REVIEW_HELP.smsNoLink, REVIEW_HELP.smsLong, REVIEW_HELP.email,
    REVIEW_HELP.thanks, REVIEW_CARD_LINE_TAIL, REVIEW_CARD_LINK_ONLY_TAIL,
  ].join('\n');
  assert.equal(PROMISE.test(fixed), false);
  assert.equal(/\btools?\b/iu.test(fixed), false);
  assert.equal(/colour|neighbour|licence|centre|organis|favourite/iu.test(fixed), false);
  assert.equal(/\b(?:did|could|do|does|will) not\b/iu.test(fixed), false);
});

// ---- review 2 (2026-11-30) -------------------------------------------------------------------------------------

test('review2 3: a "Get directions" link is never the review link, whatever else it holds', () => {
  for (const link of [
    'https://www.google.com/maps/dir//Acme?ref=writereview', 'https://www.google.com/maps/dir//Acme#lrd=1',
    'https://www.google.com/maps/dir//Acme?old=1&lrd=x', 'https://www.google.com/maps/dir//Acme?saddr=x&xlrd=1',
  ]) {
    assert.equal(isReviewShaped(link), false, link);
    assert.equal(reviewLinkHref(link), '', `pasted: ${link}`);
    assert.equal(reviewLinkFor(storedGrade({ found: { reviewsLink: link } })).source, 'none', link);
  }
  // writereview only in the path; lrd only as a real parameter name.
  assert.equal(isReviewShaped('https://www.google.com/maps/@36.1,-86.7,15z?ref=writereview'), false);
  assert.equal(isReviewShaped('https://www.google.com/search?q=acme&xlrd=1'), false);
  assert.equal(isReviewShaped('https://www.google.com/search?q=acme#xlrd=1'), false);
  assert.equal(isReviewShaped('https://www.google.com/search?q=acme&lrd=0x1'), true);
  assert.equal(isReviewShaped('https://www.google.com/search?q=acme#lrd=0x8864:0x1234,1,,,'), true);
  assert.equal(isReviewShaped('https://search.google.com/local/writereview?placeid=ChIJ123'), true);
});

test('review2 4: the raw text is checked before trimming, and must start with exactly https:// and a host', () => {
  for (const bad of [
    `\uFEFF${GOOGLE}`, `\u00A0${GOOGLE}`, `${GOOGLE}\u2028`, `${GOOGLE}\u00A0`,
    'https:@g.page/r/abc/review', 'https:/@g.page/r/abc/review', 'https:///@g.page/r/abc/review', 'https:g.page/r/abc/review',
    'https:/g.page/r/abc/review', 'https:///g.page/r/abc/review',
    'https://www.google.com/maps/url;x?q=https://evil.example', 'https://www.google.com/url.?q=https://evil.example',
    'https://www.google.com/maps%2Furl?q=https://evil.example', 'https://www.google.com/maps/url.?q=x', 'https://www.google.com/urlx?q=x',
    'https://search.google.com/localreviews?placeid=1', 'https://search.google.com/local', 'https://search.google.com/writereview',
  ]) {
    assert.equal(reviewLinkHref(bad), '', JSON.stringify(bad));
  }
  assert.equal(reviewLinkHref(`  ${GOOGLE}\t\n`), GOOGLE, 'ASCII spaces around it are trimmed');
  assert.equal(reviewLinkHref('https://search.google.com/local/writereview?placeid=ChIJ123'), 'https://search.google.com/local/writereview?placeid=ChIJ123');
});

test('review2 5: the thank-you reply\'s line never mentions ADD YOUR REVIEW LINK', () => {
  const html = reportPage(storedGrade(), { leadGate: false });
  const kit = kitOf(html);
  const thanks = /<h3>Thank-you reply<\/h3>\s*<p class="hint">([\s\S]*?)<\/p>/u.exec(kit)[1];
  assert.equal(thanks.includes(REVIEW_LINK_PLACEHOLDER), false);
  assert.ok(thanks.includes(esc(placeholderLine(true))));
  assert.equal(preOf(html, 'review-thanks').includes(REVIEW_LINK_PLACEHOLDER), false);
  // The other three still say it when there is no link.
  const sms = /<h3>Text message<\/h3>\s*<p class="hint">([\s\S]*?)<\/p>/u.exec(kit)[1];
  assert.ok(sms.includes(esc(placeholderLine(false))));
});

test('review2 6: a site link with a non-ASCII letter is used, percent-encoded; a pasted one is still refused', () => {
  const cafe = 'https://www.google.com/maps/place/Caf\u00E9+Acme/@36.1,-86.7,15z';
  const encoded = 'https://www.google.com/maps/place/Caf%C3%A9+Acme/@36.1,-86.7,15z';
  assert.equal(siteReviewLinkHref(cafe), encoded);
  assert.deepEqual(reviewLinkFor(storedGrade({ found: { reviewsLink: cafe } })), { link: encoded, host: 'google', source: 'site', google: true, card: true });
  assert.equal(reviewLinkHref(cafe), '', 'pasted links keep the ASCII-only rule');
  assert.equal(siteReviewLinkHref('https://www.google.com/maps/place/Acme\u202E/x'), '', 'no direction marks');
  assert.equal(siteReviewLinkHref('https://www.google.com/maps/dir//Caf\u00E9'), '');
  const kit = kitOf(reportPage(storedGrade({ found: { reviewsLink: cafe } }), { leadGate: false }));
  assert.ok(kit.includes(esc(foundLinkLine(encoded))));
});

test('review2 7 and 11: the too-long card still shows the print steps; the card page says "use Ctrl+P"', () => {
  // Judge fixes part 2 item F: "after the visit or the work", never "when the job is done".
  assert.equal(CARD_PRINT_HELP, 'To print: on a computer use Ctrl+P (Windows) or Command+P (Mac); on a phone tap Share, then Print. Hand the card over with the receipt or leave it with the customer after the visit or the work.');
  assert.equal(CARD_HELP, "Test it first: open your phone's camera, point it at the square, and tap the link that pops up. It should open your Google review page. Then print: on a computer use Ctrl+P (Windows) or Command+P (Mac); on a phone tap Share, then Print. Hand the card over with the receipt or leave it with the customer after the visit or the work.");
  const long = reviewCardPage(storedGrade({ reviewLink: LONG }));
  assert.ok(long.includes(esc(TOO_LONG_LINE)));
  assert.ok(long.includes(esc(CARD_PRINT_HELP)));
  assert.equal(long.includes('Test it first'), false, 'no "test the square" sentence without a square');
  const short = reviewCardPage(storedGrade({ reviewLink: GOOGLE }));
  assert.ok(short.includes(esc(CARD_HELP)));
  for (const page of [long, short]) assert.equal(/\bpress\b/iu.test(page.replace(/<[^>]*>/gu, ' ')), false);
});

test('review2 8: direction-changing and zero-width characters go from the name on the card, as in the messages', () => {
  const name = 'Acme\u202E Roof\u200Bing\u2066';
  const card = reviewCardPage(storedGrade({ reviewLink: GOOGLE, input: { name } }));
  assert.equal(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069]/u.test(card), false);
  const shown = /<p class="review-card-name">([^<]*)<\/p>/u.exec(card)[1];
  assert.equal(shown, reviewTemplates({ name, link: GOOGLE }).thanks.split(' - ').at(-1));
  assert.ok(card.includes(`<h1>Review card for ${shown}</h1>`));
});

test('review2 2: the section shows "Saved." only with the owner\'s link stored, and "Removed." only with none', () => {
  assert.equal(kitOf(reportPage(storedGrade(), { leadGate: false, reviewLinkSaved: true })).includes(esc(SAVED_LINE)), false);
  assert.ok(kitOf(reportPage(storedGrade(), { leadGate: false, reviewLinkRemoved: true })).includes(esc(REMOVED_LINE)));
  assert.equal(kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false, reviewLinkRemoved: true })).includes(esc(REMOVED_LINE)), false);
  assert.ok(kitOf(reportPage(storedGrade({ reviewLink: GOOGLE }), { leadGate: false, reviewLinkSaved: true })).includes(esc(SAVED_LINE)));
});

test('review2 wording: the new lines follow the house rules', () => {
  const text = [REMOVED_LINE, CARD_PRINT_HELP, CARD_HELP].join('\n');
  assert.equal(PROMISE.test(text), false);
  assert.equal(/\btools?\b|\bpress\b/iu.test(text), false);
});

// ---- review 4 (2026-11-30) -------------------------------------------------------------------------------------

test('review4 9: old-style directions, a bare /maps and /maps/search/ are refused; /local%2F is refused', () => {
  for (const bad of [
    'https://maps.google.com/maps?daddr=12+Main+St', 'https://www.google.com/maps?saddr=home&daddr=Acme',
    'https://www.google.com/maps/?SADDR=x', 'https://www.google.com/maps', 'https://www.google.com/maps/',
    'https://maps.google.com/maps', 'https://www.google.com/maps/search/Acme+Roofing', 'https://www.google.com/maps/search/',
    'https://search.google.com/local%2Fwritereview?placeid=1', 'https://search.google.com/%6Cocal/writereview?placeid=1',
  ]) {
    assert.equal(reviewLinkHref(bad), '', bad);
    assert.equal(isReviewShaped(bad), false, bad);
  }
  // Review links still pass.
  for (const good of [GOOGLE, 'https://www.google.com/maps/place/Acme+Roofing/@36.1,-86.7,15z', 'https://search.google.com/local/writereview?placeid=ChIJ123']) {
    assert.ok(reviewLinkHref(good), good);
  }
});

test('review4 10: U+061C, the soft hyphen and tag characters go from the name in the messages and on the card', () => {
  const name = 'Acme\u061C Roof\u00ADing\u{E0041}\u{E0042}';
  const t = reviewTemplates({ name, link: GOOGLE });
  for (const key of ['sms', 'smsLong', 'email', 'thanks']) {
    assert.ok(t[key].includes('Acme Roofing'), key);
    assert.equal(/[\u00AD\u061C]|[\u{E0000}-\u{E007F}]/u.test(t[key]), false, key);
  }
  const card = reviewCardPage(storedGrade({ reviewLink: GOOGLE, input: { name } }));
  assert.ok(card.includes('<p class="review-card-name">Acme Roofing</p>'));
  assert.equal(/[\u00AD\u061C]|[\u{E0000}-\u{E007F}]/u.test(card), false);
});

// ---- review 5 part B (2026-11-30) ------------------------------------------------------------------------------------

test('review5 B1: daddr/saddr on maps.google.com, the bare host, a map position, /maps/embed and an empty g.page are refused', () => {
  for (const bad of [
    'https://maps.google.com/?daddr=b', 'https://maps.google.com/?saddr=a', 'https://maps.google.com/?SADDR=a&q=x', 'https://maps.google.com/',
    'https://maps.google.com', 'https://maps.google.com/?cid=1', 'https://www.google.com/maps/@36.1,-86.7,15z', 'https://www.google.com/maps/embed?pb=1',
    'https://www.google.com/maps?cid=1', 'https://g.page/', 'https://g.page', 'https://maps.app.goo.gl/',
  ]) {
    assert.equal(reviewLinkHref(bad), '', bad);
    assert.equal(isReviewShaped(bad), false, bad);
  }
  // A maps link is a review page only at /maps/place/ or a writereview path.
  for (const good of [
    GOOGLE, 'https://www.google.com/maps/place/Acme+Roofing/@36.1,-86.7,15z', 'https://maps.google.com/maps/place/Acme+Roofing',
    'https://g.page/r/abc/review', 'https://maps.app.goo.gl/AbC123', 'https://search.google.com/local/writereview?placeid=ChIJ123',
  ]) {
    assert.ok(reviewLinkHref(good), good);
    assert.equal(isReviewShaped(good), true, good);
  }
});

// ---- ship list (2026-11-30) -----------------------------------------------------------------------------------------

test('ship 7: a /maps/place/ link needs a place name after it', () => {
  for (const bad of ['https://www.google.com/maps/place/', 'https://www.google.com/maps/place', 'https://www.google.com/maps/place/@36.1,-86.7,15z',
    'https://www.google.com/maps/place//', 'https://maps.google.com/maps/place/']) {
    assert.equal(reviewLinkHref(bad), '', bad);
    assert.equal(isReviewShaped(bad), false, bad);
  }
  for (const good of ['https://www.google.com/maps/place/Acme+Roofing', 'https://www.google.com/maps/place/Acme+Roofing/@36.1,-86.7,15z']) {
    assert.ok(reviewLinkHref(good), good);
    assert.equal(isReviewShaped(good), true, good);
  }
});
