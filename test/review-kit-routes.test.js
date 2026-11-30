/**
 * addon-review-kit tasks 5 and 10, through createApp: POST /grade/:id/review-link (store, refuse, remove, rate limit)
 * and GET /grade/:id/review-card (access, the card with a Google link, the line without one, no script). Every reply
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
import { LINK_ERROR, PASTE_FOR_CARD } from '../server/lib/review-kit.js';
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
const post = (env, fields, headers = { cookie }) => fetch(`${env.base}/grade/${ID}/review-link`, {
  method: 'POST', redirect: 'manual', headers, body: new URLSearchParams(fields),
});

function assertPrivate(res) {
  assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
}

test('the section is absent from a locked report and present when unlocked', async () => {
  const env = await startEnv();
  const locked = await (await fetch(`${env.base}/grade/${ID}`)).text();
  assert.equal(locked.includes(REVIEW_KIT_HEADING), false);
  const open = await (await fetch(`${env.base}/grade/${ID}`, { headers: { cookie } })).text();
  assert.ok(open.includes(REVIEW_KIT_HEADING));
});

test('POST with a Google link stores it and the report then offers the card', async () => {
  const env = await startEnv();
  const res = await post(env, { reviewLink: ` ${GOOGLE} ` });
  assertPrivate(res);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/grade/${ID}#review-kit`);
  assert.equal((await env.ctx.grader.get(ID)).reviewLink, GOOGLE);
  const open = await (await fetch(`${env.base}/grade/${ID}`, { headers: { cookie } })).text();
  assert.ok(open.includes(`href="/grade/${ID}/review-card">${REVIEW_CARD_LINK_TEXT}</a>`));
});

test('POST with a non-review link or javascript: shows the plain error and stores nothing', async () => {
  const env = await startEnv();
  for (const bad of ['https://acme.example/reviews', 'javascript:alert(1)', 'https://www.yelp.com/biz/acme-roofing']) {
    const res = await post(env, { reviewLink: bad });
    assertPrivate(res);
    assert.equal(res.status, 422, bad);
    const text = await res.text();
    assert.ok(text.includes(esc(LINK_ERROR)), bad);
    assert.equal(text.includes('<script>alert'), false);
    assert.equal(Object.hasOwn(await env.ctx.grader.get(ID), 'reviewLink'), false, bad);
  }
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

test('the unlock rate limit: 5 an hour per client; a refused link is not counted', async () => {
  const env = await startEnv();
  for (let i = 0; i < 3; i += 1) assert.equal((await post(env, { reviewLink: 'https://acme.example/x' })).status, 422);
  for (let i = 0; i < 5; i += 1) assert.equal((await post(env, { reviewLink: GOOGLE })).status, 303, `save ${i + 1}`);
  const sixth = await post(env, { reviewLink: GOOGLE });
  assert.equal(sixth.status, 429);
  assert.ok(sixth.headers.get('retry-after'));
});

test('GET review-card: 303 without access; the card with a Google link; the line without one; no script', async () => {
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
  assert.equal(/<script/iu.test(card), false, 'no script on the card');

  await env.ctx.grader.setReviewLink(ID, '');
  const none = await (await fetch(`${env.base}/grade/${ID}/review-card`, { headers: { cookie } })).text();
  assert.equal(none.includes('<svg'), false);
  assert.ok(none.includes(PASTE_FOR_CARD));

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
