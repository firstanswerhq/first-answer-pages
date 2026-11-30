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
import { LINK_ERROR, NO_CARD_YET, SAVED_LINE } from '../server/lib/review-kit.js';
import { REVIEW_KIT_HEADING, REVIEW_CARD_LINK_TEXT, REVIEW_CARD_ASK } from '../server/lib/grade-html.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const START = Date.UTC(2026, 10, 22, 18, 0, 0);
const ID = 'rkroutesAAAAAAAAAAAAAA';
const GOOGLE = 'https://g.page/r/CbX1aBcDeFgHiJ/review';
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');

const cleanups = [];
after(async () => {
  for (const fn of cleanups.reverse()) await fn();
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
    await fs.rm(dir, { recursive: true, force: true });
  });
  const ctx = app.locals.ctx;
  await ctx.store.collection('grades').append(grade);
  return { ctx, base: `http://127.0.0.1:${server.address().port}` };
}

const cookie = setCookieHeader('test-secret', 'unlock', ID).split(';')[0];
const post = (env, body, headers = { cookie }) => fetch(`${env.base}/grade/${ID}/review-link`, {
  method: 'POST', redirect: 'manual', headers, body: body instanceof URLSearchParams ? body : new URLSearchParams(body),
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
  assert.equal(res.headers.get('location'), `/grade/${ID}?saved=1#review-kit`);
  assert.equal((await env.ctx.grader.get(ID)).reviewLink, 'https://g.page/r/Abc/review');
  const open = await (await fetch(`${env.base}/grade/${ID}?saved=1`, { headers: { cookie } })).text();
  assert.ok(open.includes(esc(SAVED_LINE)));
  assert.ok(open.includes(`href="/grade/${ID}/review-card">${REVIEW_CARD_LINK_TEXT}</a>`));
  assert.ok(open.includes('https://g.page/r/Abc/review'));
  assert.equal((await (await fetch(`${env.base}/grade/${ID}`, { headers: { cookie } })).text()).includes(esc(SAVED_LINE)), false);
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

test('code 5: the unlock rate limit counts refused links too: 5 an hour per client', async () => {
  const env = await startEnv();
  for (let i = 0; i < 3; i += 1) assert.equal((await post(env, { reviewLink: 'https://acme.example/x' })).status, 422);
  for (let i = 0; i < 2; i += 1) assert.equal((await post(env, { reviewLink: GOOGLE })).status, 303, `save ${i + 1}`);
  const sixth = await post(env, { reviewLink: GOOGLE });
  assert.equal(sixth.status, 429);
  assert.ok(sixth.headers.get('retry-after'));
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
  assert.equal(/<script/iu.test(card), false);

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
