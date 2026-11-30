/**
 * addon-review-kit routes, through createApp, with the code fixes of 2026-11-29: POST /grade/:id/review-link (store
 * the parsed address, refuse, remove, a repeated field, the rate limit counting refused links, a 413 body, a CRLF id,
 * the lead gate off) and GET /grade/:id/review-card (access, the card, the line without one, no script). Every reply
 * is noindex, never cached and sends no referrer.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from '../server/app.js';
import { setCookieHeader } from '../server/lib/grade-stamp.js';
import { LINK_ERROR, NO_CARD_YET, SAVED_LINE, REMOVED_LINE, REMOVED_TO_SITE_LINE } from '../server/lib/review-kit.js';
import { REVIEW_KIT_HEADING, REVIEW_CARD_LINK_TEXT, REVIEW_CARD_ASK } from '../server/lib/grade-html.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const ID = 'rkroutesAAAAAAAAAAAAAA';
const GOOGLE = 'https://g.page/r/CbX1aBcDeFgHiJ/review';
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');

const cleanups = [];
after(async () => {
  // Every cleanup runs even when one throws, so no server is left open; the first error is rethrown at the end.
  let firstError = null;
  for (const fn of cleanups.reverse()) {
    try {
      await fn();
    } catch (err) {
      if (firstError === null) firstError = err;
    }
  }
  if (firstError !== null) throw firstError;
});

const storedGrade = (extra = {}) => ({
  id: ID, status: 'done',
  input: { name: 'Acme Roofing', city: 'Nashville', state: 'TN', service: 'roofers', website: 'https://acme.example/' },
  createdAt: new Date(START).toISOString(), finishedAt: new Date(START).toISOString(), steps: [], facts: null,
  found: { phone: '(615) 555-0100', hours: [], address: '12 Main Street', website: 'https://acme.example/', reviewsLink: '' },
  results: [{ id: 'reviews-visible', result: 'fail', detail: 'No reviews found.' }], ai: [],
  aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null, ...extra,
});

async function startEnv({ leadGate = true, grade = storedGrade() } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-review-routes-'));
  for (const name of ['listings.json', 'categories.json']) await fs.copyFile(path.join(REPO_DATA, name), path.join(dir, name));
  const app = createApp({
    dataDir: dir,
    config: { baseUrl: 'http://example.test', graderSecret: 'test-secret', graderLeadGate: leadGate, demoMode: false },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  cleanups.push(async () => {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const ctx = app.locals.ctx;
  await ctx.store.collection('grades').append(grade);
  return { ctx, base: `http://127.0.0.1:${server.address().port}` };
}

const cookie = setCookieHeader('test-secret', 'unlock', ID).split(';')[0];
const post = (env, body, headers = { cookie }) => fetch(`${env.base}/grade/${ID}/review-link`, {
  method: 'POST', redirect: 'manual', headers, body: body instanceof URLSearchParams ? body : new URLSearchParams(body),
});

/** The one-time review-kit notice cookie a reply sets ("fap_rk=<id>.saved"), as a Cookie header piece, or ''. */
function noticeCookie(res) {
  const all = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie') ?? ''];
  const hit = all.find(c => c.startsWith('fap_rk='));
  return hit ? hit.split(';')[0] : '';
}
/** Opens the report with the unlock cookie, plus the notice cookie when given. */
const openReport = (env, notice = '', query = '') => fetch(`${env.base}/grade/${ID}${query}`, {
  headers: { cookie: notice ? `${cookie}; ${notice}` : cookie },
});

function assertPrivate(res) {
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
}

test('the section is absent from a locked report and present when unlocked', async () => {
  const env = await startEnv();
  assert.equal((await (await fetch(`${env.base}/grade/${ID}`)).text()).includes(REVIEW_KIT_HEADING), false);
  assert.ok((await (await fetch(`${env.base}/grade/${ID}`, { headers: { cookie } })).text()).includes(REVIEW_KIT_HEADING));
});

test('POST with a Google link stores the parsed address, says "Saved." and offers the card', async () => {
  const env = await startEnv();
  const res = await post(env, { reviewLink: ' HTTPS://G.page/r/Abc/review ' });
  assertPrivate(res);
  assert.equal(res.status, 303);
  // Review 4 item 7: no marker in the address; a one-time cookie instead.
  assert.equal(res.headers.get('location'), `/grade/${ID}#review-kit`);
  assert.equal((await env.ctx.grader.get(ID)).reviewLink, 'https://g.page/r/Abc/review');
  const notice = noticeCookie(res);
  // Review 5 item B2: the value carries an HMAC after the word.
  assert.ok(notice.startsWith(`fap_rk=${ID}.saved.`), notice);
  const first = await openReport(env, notice);
  const open = await first.text();
  assert.ok(open.includes(esc(SAVED_LINE)));
  assert.ok(open.includes(`href="/grade/${ID}/review-card">${REVIEW_CARD_LINK_TEXT}</a>`));
  assert.ok(open.includes('https://g.page/r/Abc/review'));
  // The report clears the cookie when it reads it.
  const cleared = (first.headers.getSetCookie?.() ?? []).find(c => c.startsWith('fap_rk='));
  assert.ok(cleared && /Max-Age=0/u.test(cleared));
  assert.equal((await (await openReport(env)).text()).includes(esc(SAVED_LINE)), false);
});

test('POST with a refused link shows the plain error and stores nothing', async () => {
  // Refused links count toward the 5-an-hour limit, so each one gets a fresh app (and a fresh limiter).
  for (const bad of ['https://acme.example/reviews', 'javascript:alert(1)', 'https://www.yelp.com/biz/acme', 'https://g.page\\r\\x',
    'https://@g.page/r/x', 'https://g.page/r/\uFF41bc', 'https://www.google.com/%75rl?q=https://evil.example']) {
    const env = await startEnv();
    const res = await post(env, { reviewLink: bad });
    assertPrivate(res);
    assert.equal(res.status, 422, bad);
    const text = await res.text();
    assert.ok(text.includes(esc(LINK_ERROR)), bad);
    assert.equal(text.includes('<script>alert'), false);
    assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false, bad);
  }
});

test('code 4: a repeated reviewLink field is refused with the 422 page and never deletes the stored link', async () => {
  const env = await startEnv({ grade: storedGrade({ reviewLink: GOOGLE }) });
  const body = new URLSearchParams();
  body.append('reviewLink', '');
  body.append('reviewLink', 'https://g.page/r/other/review');
  const res = await post(env, body);
  assert.equal(res.status, 422);
  assert.ok((await res.text()).includes(esc(LINK_ERROR)));
  assert.equal((await env.ctx.grader.get(ID)).reviewLink, GOOGLE);
});

test('an empty POST removes the link', async () => {
  const env = await startEnv({ grade: storedGrade({ reviewLink: GOOGLE }) });
  const res = await post(env, { reviewLink: '' });
  assert.equal(res.status, 303);
  assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false);
});

test('without access the POST goes back to the report and stores nothing', async () => {
  const env = await startEnv();
  const res = await post(env, { reviewLink: GOOGLE }, {});
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/grade/${ID}`);
  assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false);
});

test('code 7: with the lead gate off a POST with no cookie stores the link (the report is open to everyone)', async () => {
  const env = await startEnv({ leadGate: false });
  const res = await post(env, { reviewLink: GOOGLE }, {});
  assert.equal(res.status, 303);
  assert.equal((await env.ctx.grader.get(ID)).reviewLink, GOOGLE);
});

test('review2 9: saves and removals: 5 an hour per client; the sixth gets 429', async () => {
  const env = await startEnv();
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await post(env, { reviewLink: i % 2 === 0 ? GOOGLE : '' })).status, 303, `save or removal ${i + 1}`);
  }
  const sixth = await post(env, { reviewLink: GOOGLE });
  assert.equal(sixth.status, 429);
  assert.ok(sixth.headers.get('retry-after'));
});

test('review2 9: refused links have their own 10 an hour; an owner who mistypes twice can still save', async () => {
  const env = await startEnv();
  for (let i = 0; i < 2; i += 1) assert.equal((await post(env, { reviewLink: 'https://acme.example/x' })).status, 422, `typo ${i + 1}`);
  for (let i = 0; i < 5; i += 1) assert.equal((await post(env, { reviewLink: GOOGLE })).status, 303, `save ${i + 1}`);
  // Eight more refused links make 10; the eleventh refused link gets 429.
  for (let i = 0; i < 8; i += 1) assert.equal((await post(env, { reviewLink: 'https://acme.example/x' })).status, 422, `refused ${i + 3}`);
  const eleventh = await post(env, { reviewLink: 'https://acme.example/x' });
  assert.equal(eleventh.status, 429);
  assert.ok(eleventh.headers.get('retry-after'));
  assert.equal((await env.ctx.grader.get(ID)).reviewLink, GOOGLE, 'the saved link stays');
});

test('review2 9: the route comment says what the code does', async () => {
  const source = await fs.readFile(fileURLToPath(new URL('../server/routes/grade.js', import.meta.url)), 'utf8');
  const at = source.indexOf("router.post('/grade/:id/review-link'");
  const comment = source.slice(Math.max(0, at - 900), at);
  assert.ok(comment.includes('10 an hour') && comment.includes('5 an hour'));
  assert.equal(comment.includes('counted only for a form'), false, 'the old, wrong comment is gone');
});

test('review2 1: a missing field, an empty body, reviewLink[]= and reviewLink[a]= get 422 and keep the stored link', async () => {
  const env = await startEnv({ grade: storedGrade({ reviewLink: GOOGLE }) });
  const bodies = [
    new URLSearchParams({ other: 'x' }),
    new URLSearchParams(),
    new URLSearchParams({ 'reviewLink[]': '' }),
    new URLSearchParams({ 'reviewLink[]': 'https://g.page/r/other/review' }),
    new URLSearchParams({ 'reviewLink[a]': '' }),
    new URLSearchParams({ reviewLink: '\u00A0' }),
  ];
  for (const body of bodies) {
    const res = await post(env, body);
    assert.equal(res.status, 422, String(body));
    assert.ok((await res.text()).includes(esc(LINK_ERROR)), String(body));
    assert.equal((await env.ctx.grader.get(ID)).reviewLink, GOOGLE, String(body));
  }
  // A single field that is empty after trimming spaces removes it.
  const removed = await post(env, { reviewLink: '   ' });
  assert.equal(removed.status, 303);
  assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false);
});

test('review2 2: "Saved." after a save, "Removed." after a removal, and neither from the address alone', async () => {
  const env = await startEnv();
  const open = async (notice = '', query = '') => (await (await openReport(env, notice, query)).text());
  // The address alone never shows a line (review 4 item 7).
  assert.equal((await open('', '?saved=1')).includes(esc(SAVED_LINE)), false);
  // No link stored: a notice cookie for "saved" shows nothing.
  assert.equal((await open(`fap_rk=${ID}.saved`)).includes(esc(SAVED_LINE)), false);
  const save = await post(env, { reviewLink: GOOGLE });
  assert.equal(save.headers.get('location'), `/grade/${ID}#review-kit`);
  assert.ok((await open(noticeCookie(save))).includes(esc(SAVED_LINE)));
  assert.equal((await open('', '?saved=1')).includes(esc(SAVED_LINE)), false, 'opening the address later shows nothing');
  // A link stored: a "removed" notice shows nothing.
  assert.equal((await open(`fap_rk=${ID}.removed`)).includes(esc(REMOVED_LINE)), false);
  const remove = await post(env, { reviewLink: '' });
  assert.equal(remove.headers.get('location'), `/grade/${ID}#review-kit`);
  assert.ok(noticeCookie(remove).startsWith(`fap_rk=${ID}.removed.`), noticeCookie(remove));
  const after = await open(noticeCookie(remove));
  assert.ok(after.includes(esc(REMOVED_LINE)));
  assert.equal(after.includes(esc(SAVED_LINE)), false);
  assert.equal((await open('', '?removed=1')).includes(esc(REMOVED_LINE)), false);
  assert.equal(REMOVED_LINE, 'Removed. The messages below no longer have a link.');
  // Another report's notice is ignored.
  assert.equal((await open('fap_rk=otherAAAAAAAAAAAAAAAAA.removed')).includes(esc(REMOVED_LINE)), false);
});

test('review4 6: removing a pasted link when the website has one says the messages now use the website\'s link', async () => {
  const site = 'https://www.google.com/maps/place/Acme+Roofing/@36.1,-86.7,15z';
  const env = await startEnv({ grade: storedGrade({ reviewLink: GOOGLE, found: { phone: '', hours: [], address: '', website: 'https://acme.example/', reviewsLink: site } }) });
  const remove = await post(env, { reviewLink: '' });
  assert.equal(remove.status, 303);
  const page = await (await openReport(env, noticeCookie(remove))).text();
  assert.ok(page.includes(esc(REMOVED_TO_SITE_LINE)));
  assert.equal(REMOVED_TO_SITE_LINE, 'Removed your pasted link. The messages below now use the review link from your website.');
  assert.equal(page.includes(esc(REMOVED_LINE)), false, 'never "no longer have a link" while a link is in them');
});

test('review4 6: saving an empty box with nothing stored changes nothing, shows no line and is not counted', async () => {
  const env = await startEnv();
  for (let i = 0; i < 7; i += 1) {
    const res = await post(env, { reviewLink: '  ' });
    assert.equal(res.status, 303, `empty ${i + 1}`);
    assert.equal(res.headers.get('location'), `/grade/${ID}#review-kit`);
    assert.equal(noticeCookie(res), '', 'no notice');
  }
  assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false);
  // None of those counted: five saves still go through.
  for (let i = 0; i < 5; i += 1) assert.equal((await post(env, { reviewLink: GOOGLE })).status, 303, `save ${i + 1}`);
  const page = await (await openReport(env)).text();
  assert.equal(page.includes(esc(REMOVED_LINE)), false);
  assert.equal(page.includes(esc(SAVED_LINE)), false);
});

test('code 7: a body over the 8 KB limit gets a 413 and stores nothing', async () => {
  const env = await startEnv();
  const res = await post(env, { reviewLink: `${GOOGLE}?x=${'a'.repeat(9000)}` });
  assert.equal(res.status, 413);
  assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false);
});

test('code 7: an id with CR and LF in it is a 404 on both routes', async () => {
  const env = await startEnv();
  const bad = `${ID}%0D%0ASet-Cookie:%20x=1`;
  const card = await fetch(`${env.base}/grade/${bad}/review-card`, { redirect: 'manual', headers: { cookie } });
  assert.equal(card.status, 404);
  assert.equal(card.headers.get('set-cookie'), null);
  const save = await fetch(`${env.base}/grade/${bad}/review-link`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams({ reviewLink: GOOGLE }) });
  assert.equal(save.status, 404);
  assert.equal(save.headers.get('set-cookie'), null);
});

test('GET review-card: 303 without access; the card with a Google link; the "no card yet" line without one; no script', async () => {
  const env = await startEnv({ grade: storedGrade({ reviewLink: GOOGLE }) });
  const locked = await fetch(`${env.base}/grade/${ID}/review-card`, { redirect: 'manual' });
  assert.equal(locked.status, 303);
  assert.equal(locked.headers.get('location'), `/grade/${ID}`);

  const res = await fetch(`${env.base}/grade/${ID}/review-card`, { redirect: 'manual', headers: { cookie } });
  assertPrivate(res);
  assert.equal(res.status, 200);
  const card = await res.text();
  assert.equal((card.match(/<svg/gu) ?? []).length, 1);
  assert.ok(card.includes(GOOGLE));
  assert.ok(card.includes(REVIEW_CARD_ASK));
  // Final read item 27: only the small optional script for the Print button.
  assert.deepEqual([...card.matchAll(/<script\b[^>]*>/giu)].map(m => m[0]), ['<script type="module" src="/js/report-tools.js">']);

  await env.ctx.grader.setReviewLink(ID, '');
  const none = await (await fetch(`${env.base}/grade/${ID}/review-card`, { headers: { cookie } })).text();
  assert.equal(none.includes('<svg'), false);
  assert.ok(none.includes(esc(NO_CARD_YET)));
  assert.equal((await fetch(`${env.base}/grade/bad/review-card`, { redirect: 'manual' })).status, 404);
});

test('the reviews check result and the score are the same before and after a link is stored', async () => {
  const env = await startEnv();
  const before = await env.ctx.grader.get(ID);
  await post(env, { reviewLink: GOOGLE });
  const after = await env.ctx.grader.get(ID);
  assert.deepEqual(after.results, before.results);
  assert.deepEqual(after.score, before.score);
});

// ---- review 5 part B (2026-11-30) ------------------------------------------------------------------------------------

test('review5 B1: Maps links that are not a review page get the usual refused-link message', async () => {
  for (const bad of ['https://maps.google.com/?daddr=b', 'https://maps.google.com/', 'https://www.google.com/maps/@36.1,-86.7,15z',
    'https://www.google.com/maps/embed?pb=1', 'https://g.page/']) {
    const env = await startEnv();
    const res = await post(env, { reviewLink: bad });
    assert.equal(res.status, 422, bad);
    assert.ok((await res.text()).includes(esc(LINK_ERROR)), bad);
    assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false, bad);
  }
});

test('review5 B2: a notice cookie that this server did not sign shows nothing', async () => {
  const env = await startEnv();
  const open = async notice => (await (await openReport(env, notice)).text());
  const save = await post(env, { reviewLink: GOOGLE });
  const signed = noticeCookie(save);
  assert.ok(signed.startsWith(`fap_rk=${ID}.saved.`));
  // A link is stored, so "saved" would agree; only the signed cookie shows the line.
  for (const forged of [`fap_rk=${ID}.saved`, `fap_rk=${ID}.saved.AAAA`, `${signed}x`, `${signed}.extra`, signed.replace('.saved.', '.removed.')]) {
    const page = await open(forged);
    assert.equal(page.includes(esc(SAVED_LINE)), false, forged);
    assert.equal(page.includes(esc(REMOVED_LINE)), false, forged);
  }
  assert.ok((await open(signed)).includes(esc(SAVED_LINE)));
  // A "removed" cookie made by hand never shows "Removed." while the link is still stored.
  const mac = signed.split('.').pop();
  assert.equal((await open(`fap_rk=${ID}.removed.${mac}`)).includes(esc(REMOVED_LINE)), false);
});

test('ship 7: pasting https://www.google.com/maps/place/ with no place gets the usual refused-link message', async () => {
  const env = await startEnv();
  const res = await post(env, { reviewLink: 'https://www.google.com/maps/place/' });
  assert.equal(res.status, 422);
  assert.ok((await res.text()).includes(esc(LINK_ERROR)));
  assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false);
});
