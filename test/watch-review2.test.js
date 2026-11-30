/**
 * Monthly watch, second review (fixes-2026-11-27-review2.md). Item 1's route test (a repeat start shows a plain message
 * and never the watch's id or stop token) is in watch-fixes.test.js; this file has items 1 (the service side), 2, 3
 * and 4. Fake clock, fake reader, mock notifier; no network.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from '../server/app.js';
import { createDataStore } from '../server/data.js';
import { createAiBudget } from '../server/lib/ai-budget.js';
import { createMockNotifier } from '../server/lib/notifier.js';
import { createWatchService, WATCH_RUNS_NOTE, PENDING_READING_DAYS } from '../server/lib/watch-service.js';
import {
  watchBlock, watchPage, watchEmails, assistantLabel, offerText, pageOnlyOfferText, snapshotLine, changeFirstLine,
  WATCH_PROMISE, WATCH_PAGE_ONLY_CHANGE, WATCH_PAGE_ONLY_TEXT, WATCH_OFFER_TEXT, SNAPSHOT_LINE, NAMED_TEXT, SAVE_ADDRESS_TEXT,
} from '../server/lib/watch-html.js';
import { newWatch, addReading } from '../server/lib/watch.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const START = Date.UTC(2026, 10, 18, 18, 0, 0);
const DAY = 86400000;
const EMAIL = 'owner@zephyr.example';
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: '' };

const dirs = [];
const servers = [];
after(async () => {
  for (const s of servers) {
    s.closeAllConnections?.();
    await new Promise(r => s.close(r));
  }
  for (const d of dirs) await fs.rm(d, { recursive: true, force: true }).catch(() => {});
});

const answer = (extra = {}) => ({
  prompt: 'Who are the best plumbers in Nashville, TN? Name your top 5.', provider: 'anthropic',
  named: true, position: 2, total: 5, competitors: ['Other Co'], at: new Date(START).toISOString(), ...extra,
});
const grade = (id, extra = {}) => ({
  id, status: 'done', input: INPUT, createdAt: new Date(START).toISOString(), ai: [answer()], draftId: 'd1', ...extra,
});
const named = () => ({ named: true, position: 1, total: 5, competitors: ['Other Co'], state: 'ok' });
const notNamed = () => ({ named: false, position: null, total: 4, competitors: ['Rival Pipes'], state: 'ok' });

async function makeEnv({ reads = [], config = {} } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-watch-review2-'));
  dirs.push(dir);
  await fs.writeFile(path.join(dir, 'listings.json'), '[]');
  await fs.writeFile(path.join(dir, 'categories.json'), '[]');
  const store = createDataStore({ dataDir: dir });
  for (const id of ['g1', 'g2', 'g3']) await store.collection('grades').append(grade(id));
  const clock = { t: START, now() { return this.t; } };
  const aiBudget = createAiBudget({ clock, limit: 1000, gradeLimit: 100 });
  const notifier = createMockNotifier();
  const reader = {
    calls: 0,
    queue: [...reads],
    async readFree() {
      this.calls += 1;
      return this.queue.length > 0 ? this.queue.shift() : named();
    },
    async get(id) { return (await store.collection('grades').read()).find(g => g.id === id); },
    async watchEligible(id) { const g = await this.get(id); return Boolean(g && g.status === 'done' && g.draftId); },
  };
  const logs = [];
  let n = 0;
  const service = createWatchService({
    store, grader: reader, aiBudget, notifier, clock,
    newId: () => `watch${String(++n).padStart(17, '0')}`,
    config: { baseUrl: 'https://pages.example.test', graderSecret: 'test-secret', gradeAiRepeatDays: 0, watchMaxPerDay: 10, watchMaxActive: 200, ...config },
    log: line => logs.push(line),
  });
  return { dir, store, clock, aiBudget, notifier, reader, logs, service };
}

// ---- item 1 (the service side) -----------------------------------------------------------------------------------

test('item 1: a repeat start sends nothing and makes nothing; only the route decides what the visitor sees', async () => {
  const env = await makeEnv();
  const first = await env.service.start({ gradeId: 'g1', email: EMAIL });
  const again = await env.service.start({ gradeId: 'g1', email: 'someone-else@example.test' });
  assert.equal(again.existing, true);
  assert.equal(again.watch.id, first.watch.id);
  assert.equal(env.notifier.owners.length, 1, 'no email to the second address');
  assert.equal((await env.service.get(first.watch.id)).email, EMAIL, 'the watch is not changed');
});

// ---- item 2: wording when email is off --------------------------------------------------------------------------------

test('item 2: with email alerts the offer has the promise and the email line; without, neither', () => {
  const g = { id: 'gradeid000000000000001' };
  const on = watchBlock(g, { watch: { stamp: 's', emailOn: true } });
  // The promise has an apostrophe since final read item 14 ("We'll tell you"), escaped on the page.
  assert.ok(on.includes(WATCH_PROMISE.replace(/'/gu, '&#39;')));
  assert.ok(on.includes(WATCH_OFFER_TEXT.replace(/'/gu, '&#39;')));
  assert.ok(on.includes("Add an email and we&#39;ll send it there too."));

  const off = watchBlock(g, { watch: { stamp: 's', emailOn: false } });
  assert.equal(off.includes('We will tell you'), false);
  assert.equal(off.includes(WATCH_PROMISE.replace(/'/gu, '&#39;')), false);
  assert.equal(off.includes('We email you only if'), false);
  assert.equal(off.includes('email you'), false);
  assert.ok(off.includes(WATCH_PAGE_ONLY_CHANGE));
  assert.equal(WATCH_PAGE_ONLY_CHANGE, 'If the answer changes, it will show on your watch page.');
  assert.ok(off.includes(pageOnlyOfferText('Claude')));
  assert.ok(off.includes(WATCH_PAGE_ONLY_TEXT));
});

test('item 2 (route): with a notifier that sends no email the report\'s offer promises no email', async () => {
  const env = await startApp({ config: { notifierName: 'none' } });
  const report = await (await fetch(`${env.base}/grade/${env.gradeId}`)).text();
  const block = report.slice(report.indexOf('<section class="grade-watch">'), report.indexOf('</section>', report.indexOf('<section class="grade-watch">')));
  assert.ok(block.includes(WATCH_PAGE_ONLY_CHANGE));
  assert.equal(block.includes('We will tell you'), false);
  assert.equal(block.includes(WATCH_PROMISE.replace(/'/gu, '&#39;')), false);
  assert.equal(block.includes('We email you only if'), false);
  const withEmail = await startApp({ config: { notifierName: 'resend' } });
  const report2 = await (await fetch(`${withEmail.base}/grade/${withEmail.gradeId}`)).text();
  assert.ok(report2.includes(WATCH_PROMISE.replace(/'/gu, '&#39;')));
});

// ---- item 3: the provider's real label ---------------------------------------------------------------------------

function sampleWatch() {
  let w = newWatch({
    id: 'watchid000000000000001', gradeId: 'g1', email: EMAIL, input: INPUT,
    confirmToken: 'c', stopToken: 's', now: START, first: { named: true, competitors: ['Other Co'] },
  });
  w = { ...w, status: 'active' };
  return addReading(w, { at: START + 30 * DAY, named: false, competitors: ['Rival Pipes'], source: 'ask' }, { now: START + 30 * DAY, changed: true });
}

test('item 3: pages and emails use the given assistant label, never a hard-coded "Claude"', () => {
  assert.equal(assistantLabel('openai'), 'ChatGPT');
  const page = watchPage(sampleWatch(), { question: 'Who are the best plumbers?', assistant: 'ChatGPT' });
  assert.equal(page.includes('Claude'), false);
  assert.ok(page.includes('<td>ChatGPT named your business</td>'));
  assert.ok(page.includes('<td>ChatGPT didn&#39;t name your business</td>'));
  assert.ok(page.includes('ChatGPT didn&#39;t name your business this time.'));
  assert.ok(page.includes('We ask ChatGPT: Who are the best plumbers?'));
  assert.ok(page.includes(snapshotLine('ChatGPT')));

  const block = watchBlock({ id: 'g' }, { watch: { stamp: 's', emailOn: true, assistant: 'ChatGPT' } });
  assert.ok(block.includes(offerText('ChatGPT').replace(/'/gu, '&#39;')));
  assert.equal(block.includes('Claude'), false);

  const mail = watchEmails({ assistantName: 'ChatGPT' }).change({
    watch: sampleWatch(), change: 'stopped', question: 'Q?', reading: { competitors: ['Rival Pipes'] },
    urls: { page: 'p', stop: 's', confirm: 'c' },
  });
  assert.equal(mail.subject, 'A change in what ChatGPT says about Zephyr Plumbing');
  // The code's own line (final read item 19: "didn't"), with the label in it.
  assert.ok(mail.text.startsWith(changeFirstLine('ChatGPT', 'stopped')));
  assert.ok(changeFirstLine('ChatGPT', 'stopped').startsWith('Last time we asked, ChatGPT named your business.'));
  assert.ok(mail.text.includes('Businesses ChatGPT named this time: Rival Pipes'));
  assert.equal(mail.text.includes('Claude'), false);
  // Without a label the default stays Claude (the constants other tests use).
  assert.equal(SNAPSHOT_LINE, snapshotLine('Claude'));
  assert.equal(NAMED_TEXT, 'Claude named your business');
});

test('item 3 (app): a site whose main assistant is ChatGPT says ChatGPT on the watch page and in the alert', async () => {
  const env = await startApp({ provider: 'openai' });
  const started = await env.ctx.watch.start({ gradeId: env.gradeId, email: EMAIL });
  assert.equal(started.ok, true);
  await env.ctx.watch.confirm(started.watch.id, started.watch.confirmToken);
  // The report's own answer did not name the business; a month later ChatGPT names it, twice.
  env.stub.answer = '1. Quillfeather Drain Works\n2. Other Co';
  env.clock.t += 30 * DAY;
  const out = await env.ctx.watchTick();
  assert.equal(out.changes, 1);
  const alert = env.notifier.owners.at(-1);
  assert.equal(alert.subject, 'A change in what ChatGPT says about Quillfeather Drain Works');
  assert.equal(alert.text.includes('Claude'), false);
  const page = await (await fetch(`${env.base}/watch/${started.watch.id}`)).text();
  assert.ok(page.includes('ChatGPT named your business'));
  assert.equal(page.includes('Claude'), false);
  const report = await (await fetch(`${env.base}/grade/${env.gradeId}`)).text();
  const block = report.slice(report.indexOf('<section class="grade-watch">'));
  assert.ok(block.includes('we ask ChatGPT the same question'));
});

// ---- item 4: a confirm ask postponed by the daily cap ------------------------------------------------------------

test('item 4: the first answer is kept when the confirm ask hits the cap, and the postponed ask is not counted', async () => {
  const env = await makeEnv({ config: { watchMaxPerDay: 3 }, reads: [notNamed(), notNamed(), notNamed(), notNamed()] });
  const a = (await env.service.start({ gradeId: 'g1' })).watch;
  env.clock.t += 60000;
  const b = (await env.service.start({ gradeId: 'g2' })).watch;
  const day1 = START + 31 * DAY;
  env.clock.t = day1;
  const out = await env.service.runDue();
  assert.equal(out.stopped, 'cap');
  assert.equal(env.reader.calls, 3, 'a: 2 asks; b: its first ask only');
  assert.equal(env.aiBudget.notes()[WATCH_RUNS_NOTE], 3, 'the postponed confirm ask is not counted');

  const waiting = await env.service.get(b.id);
  assert.equal(waiting.readings.length, 1, 'no reading saved yet');
  assert.equal(waiting.retries, 0, 'not a failure');
  assert.deepEqual(waiting.pendingReading, {
    at: new Date(day1).toISOString(), named: false, position: null, total: 4, competitors: ['Rival Pipes'], source: 'ask',
  }, 'marked "second opinion pending" with the first answer kept');
  assert.equal(waiting.nextDueAt, new Date(day1 + DAY).toISOString(), 'the confirm ask runs tomorrow');
  assert.ok(env.logs.includes(`watch-confirm-postponed id=${b.id}`));

  // The next day only the confirm ask runs; the kept first answer is the reading.
  env.clock.t = day1 + DAY;
  const next = await env.service.runDue();
  assert.equal(env.reader.calls, 4, 'one ask: the confirm ask');
  assert.equal(next.changes, 1);
  const done = await env.service.get(b.id);
  assert.equal(done.pendingReading, undefined);
  assert.equal(done.readings.length, 2);
  assert.deepEqual(
    { named: done.readings[1].named, total: done.readings[1].total, competitors: done.readings[1].competitors },
    { named: false, total: 4, competitors: ['Rival Pipes'] },
  );
  assert.equal(done.lastChangeAt, new Date(day1 + DAY).toISOString());
  assert.equal(env.aiBudget.notes()[WATCH_RUNS_NOTE], 1);
  assert.equal((await env.service.get(a.id)).readings.length, 2);
});

test('item 4: a kept first answer that the confirm ask disagrees with gives no change', async () => {
  const env = await makeEnv({ config: { watchMaxPerDay: 1 }, reads: [notNamed(), named()] });
  const w = (await env.service.start({ gradeId: 'g1' })).watch;
  env.clock.t = START + 30 * DAY;
  await env.service.runDue();
  assert.equal((await env.service.get(w.id)).pendingReading.named, false);
  env.clock.t += DAY;
  await env.service.runDue();
  const after = await env.service.get(w.id);
  assert.equal(after.pendingReading, undefined);
  assert.equal(after.lastChangeAt, null, 'the two answers did not agree');
  assert.equal(after.readings.at(-1).named, true);
});

test(`item 4: a kept first answer older than ${PENDING_READING_DAYS} days is dropped and the month is asked again`, async () => {
  const env = await makeEnv({ reads: [named()] });
  const w = (await env.service.start({ gradeId: 'g1' })).watch;
  await env.store.collection('watches').update(list => {
    const x = list.find(v => v.id === w.id);
    x.pendingReading = { at: new Date(START + 20 * DAY).toISOString(), named: false, position: null, total: 1, competitors: [], source: 'ask' };
  });
  env.clock.t = START + 30 * DAY;
  await env.service.runDue();
  const after = await env.service.get(w.id);
  assert.equal(env.reader.calls, 1, 'asked fresh, not from the stale answer');
  assert.equal(after.readings.at(-1).named, true);
  assert.equal(after.pendingReading, undefined);
});

// ---- an app with a real check, for the route and app tests ---------------------------------------------------------

let ipCounter = 40;
const freshIp = () => `203.0.113.${ipCounter++ % 250}`;

async function startApp({ config = {}, provider = 'anthropic' } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-watch-review2-app-'));
  dirs.push(dir);
  for (const name of ['listings.json', 'categories.json']) await fs.copyFile(path.join(REPO_DATA, name), path.join(dir, name));
  const clock = { t: START, now() { return this.t; } };
  const notifier = createMockNotifier();
  const stub = { answer: '1. Other Co\n2. Another Co' };
  let n = 0;
  const app = createApp({
    dataDir: dir, clock, notifier,
    assistantProvider: { name: provider, async ask() { return { answer: stub.answer, provider, model: 'stub', webSearch: true }; } },
    extraAssistants: [], nameChecker: null, placesLookup: null, bingLookup: null,
    safeFetcher: { async fetchText() { throw Object.assign(new Error('no network in tests'), { code: 'timeout' }); } },
    graderTiming: { sleep: async () => {} },
    newGradeId: () => `rv${String(++n).padStart(20, '0')}`,
    config: {
      baseUrl: 'https://pages.example.test', graderSecret: 'test-secret', graderLeadGate: false, gradeMainAsks: 1,
      gradeAiCallsPerDay: 150, demoMode: false, trustProxy: 1, watchEnabled: true, notifierName: 'resend', ...config,
    },
  });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise(r => server.once('listening', r));
  const env = { clock, notifier, stub, ctx: app.locals.ctx, base: `http://127.0.0.1:${server.address().port}` };
  const form = await (await fetch(`${env.base}/grade`, { headers: { 'x-forwarded-for': freshIp() } })).text();
  const t = /name="t" value="([^"]+)"/u.exec(form)[1];
  clock.t += 5000;
  const made = await fetch(`${env.base}/grade`, {
    method: 'POST', redirect: 'manual', headers: { 'x-forwarded-for': freshIp() },
    body: new URLSearchParams({ nickname: '', t, name: 'Quillfeather Drain Works', city: 'Nashville', state: 'TN', service: 'plumbers', website: '' }),
  });
  env.gradeId = /\/grade\/([^/?#]+)$/u.exec(made.headers.get('location'))[1];
  for (let i = 0; i < 500 && (await env.ctx.grader.get(env.gradeId))?.status !== 'done'; i += 1) await new Promise(r => setTimeout(r, 10));
  await env.ctx.store.collection('grades').update(list => { list.find(g => g.id === env.gradeId).draftId = 'draft-1'; });
  return env;
}

// ==== third review (fixes-2026-11-29-review3.md) ======================================================================

test('review 3 item 1: an expired kept answer, a fresh ask and a capped confirm: the new kept answer is dated today', async () => {
  const env = await makeEnv({ config: { watchMaxPerDay: 1 }, reads: [notNamed(), notNamed()] });
  const w = (await env.service.start({ gradeId: 'g1' })).watch;
  await env.store.collection('watches').update(list => {
    list.find(v => v.id === w.id).pendingReading = {
      at: new Date(START + 20 * DAY).toISOString(), named: false, position: null, total: 4, competitors: ['Rival Pipes'], source: 'ask',
    };
  });
  const day1 = START + 30 * DAY;
  env.clock.t = day1;
  const out = await env.service.runDue();
  assert.equal(env.reader.calls, 1, 'the stale answer was dropped and a fresh one asked');
  assert.equal((await env.service.get(w.id)).pendingReading.at, new Date(day1).toISOString(), 'dated today, not the old date');
  // Review 3 item 2: the first ask was made this run, so the summary counts it.
  assert.equal(out.asked, 1);
  assert.equal(out.stopped, 'cap');

  // The next day the kept answer is used: only the confirm ask runs, so no ask is wasted.
  env.clock.t = day1 + DAY;
  const next = await env.service.runDue();
  assert.equal(env.reader.calls, 2);
  assert.equal(next.changes, 1);
  assert.equal((await env.service.get(w.id)).pendingReading, undefined);
});

test('review 3 item 2: a postponed confirm on a kept answer (no first ask this run) is not counted as asked', async () => {
  const env = await makeEnv({ config: { watchMaxPerDay: 1 } });
  const w = (await env.service.start({ gradeId: 'g1' })).watch;
  const day = START + 30 * DAY;
  await env.store.collection('watches').update(list => {
    list.find(v => v.id === w.id).pendingReading = {
      at: new Date(day - DAY).toISOString(), named: false, position: null, total: 4, competitors: [], source: 'ask',
    };
  });
  env.clock.t = day;
  // The aiBudget's notes are full, so the confirm ask (the only ask left for a kept answer) is postponed.
  for (let i = 0; i < 50; i += 1) env.aiBudget.note(`other${i}`);
  const out = await env.service.runDue();
  assert.equal(out.stopped, 'cap');
  assert.equal(out.asked, 0, 'no first ask was made this run');
  assert.equal(env.reader.calls, 0);
  // The kept answer keeps its own date (it was the one used).
  assert.equal((await env.service.get(w.id)).pendingReading.at, new Date(day - DAY).toISOString());
});

test('review 3 item 3: the demo and unknown assistants use the report\'s own label, and sentences read right', async () => {
  const { providerLabel } = await import('../server/lib/grader.js');
  assert.equal(assistantLabel('mock'), providerLabel('mock'));
  assert.equal(assistantLabel('mock'), 'The demo assistant');
  assert.equal(assistantLabel('nope'), providerLabel('nope'));
  assert.equal(assistantLabel('anthropic'), 'Claude');
  const demo = 'The demo assistant';
  assert.ok(offerText(demo).includes('we ask the demo assistant the same question'));
  assert.ok(pageOnlyOfferText(demo).includes('we ask the demo assistant the same question'));
  assert.ok(snapshotLine(demo).startsWith('The demo assistant can answer'));
  const page = watchPage(sampleWatch(), { question: 'Q?', assistant: demo });
  assert.ok(page.includes('We ask the demo assistant: Q?'));
  assert.ok(page.includes('<td>The demo assistant named your business</td>'));
  const mail = watchEmails({ assistantName: demo }).change({
    watch: sampleWatch(), change: 'stopped', question: 'Q?', reading: { competitors: ['A'] }, urls: { page: 'p', stop: 's', confirm: 'c' },
  });
  assert.equal(mail.subject, 'A change in what the demo assistant says about Zephyr Plumbing');
  assert.ok(mail.text.startsWith('Last time we asked, the demo assistant named your business.'));
  assert.ok(mail.text.includes('Businesses the demo assistant named this time: A'));
  assert.ok(mail.text.includes('\nThe demo assistant can answer differently'));
});

test('review 3 item 4: no stale "Claude everywhere" comment; a watch with no email never mentions an email', async () => {
  const source = await fs.readFile(fileURLToPath(new URL('../server/lib/watch-html.js', import.meta.url)), 'utf8');
  assert.equal(source.includes('named "Claude" everywhere'), false);
  const noEmail = watchPage({ ...sampleWatch(), email: null });
  assert.equal(noEmail.includes('If you gave an email'), false);
  assert.equal(noEmail.includes('We email you'), false);
  // Final read item 30: one plain line for a watch with no email (it replaces the page-only lines here).
  assert.ok(noEmail.includes('You didn&#39;t add an email, so changes show on this page only.'));
  assert.equal(noEmail.includes('The link is in every email'), false);
  const withEmail = watchPage(sampleWatch(), { maskedEmail: 'o\u2026@z\u2026.example' });
  assert.ok(withEmail.includes('Bookmark this page. The link is in every email we send too.'));
});

test('review 3 item 5: the "save this page\'s address" line only on a watch with no email', async () => {
  const save = SAVE_ADDRESS_TEXT.replace(/'/gu, '&#39;');
  assert.equal(SAVE_ADDRESS_TEXT, "Save this page's address. It's the only way back to your monthly watch.");
  assert.ok(watchPage({ ...sampleWatch(), email: null }).includes(save));
  assert.equal(watchPage(sampleWatch(), { maskedEmail: 'o\u2026@z\u2026.example' }).includes(save), false);

  // Through the app: the page shown right after start.
  for (const [email, shown] of [[null, true], [EMAIL, false]]) {
    const env = await startApp();
    const report = await (await fetch(`${env.base}/grade/${env.gradeId}`)).text();
    const t = /action="\/grade\/[^"]+\/watch">\s*<input type="hidden" name="t" value="([^"]+)"/u.exec(report)[1];
    env.clock.t += 5000;
    const res = await fetch(`${env.base}/grade/${env.gradeId}/watch`, {
      method: 'POST', redirect: 'manual', headers: { 'x-forwarded-for': freshIp() },
      body: new URLSearchParams({ t, ...(email ? { email } : {}) }),
    });
    assert.equal(res.status, 303);
    const page = await (await fetch(`${env.base}${res.headers.get('location')}`)).text();
    assert.equal(page.includes(save), shown, String(email));
  }
});
