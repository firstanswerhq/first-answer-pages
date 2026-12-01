/**
 * Polish after the live judge test: ChatGPT and Grok ran out of time on every real check with a 15-second limit.
 * Second opinions run beside the main answer and the report never waits for them, so the limit is 45 seconds, and
 * SECOND_OPINION_TIMEOUT_MS can change it.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { parseSecondOpinionTimeoutMs, DEFAULT_SECOND_OPINION_TIMEOUT_MS, configFromEnv } from '../server/lib/config.js';
import { createGrader } from '../server/lib/grader.js';

const BASE = { NODE_ENV: 'test', DATA_DIR: '/tmp/data', BASE_URL: 'http://example.test' };

test('SECOND_OPINION_TIMEOUT_MS: unset gives 45 seconds', () => {
  const warnings = [];
  const warn = m => warnings.push(m);
  assert.equal(DEFAULT_SECOND_OPINION_TIMEOUT_MS, 45000);
  for (const v of [undefined, '', '   ']) assert.equal(parseSecondOpinionTimeoutMs(v, warn), 45000);
  assert.deepEqual(warnings, []);
  assert.equal(configFromEnv(BASE, { warn }).secondOpinionTimeoutMs, 45000);
});

test('SECOND_OPINION_TIMEOUT_MS: a whole number from 1000 to 120000 is used', () => {
  const warnings = [];
  const warn = m => warnings.push(m);
  assert.equal(parseSecondOpinionTimeoutMs('1000', warn), 1000);
  assert.equal(parseSecondOpinionTimeoutMs(' 60000 ', warn), 60000);
  assert.equal(parseSecondOpinionTimeoutMs('120000', warn), 120000);
  assert.deepEqual(warnings, []);
  assert.equal(configFromEnv({ ...BASE, SECOND_OPINION_TIMEOUT_MS: '30000' }, { warn }).secondOpinionTimeoutMs, 30000);
});

test('SECOND_OPINION_TIMEOUT_MS: anything else warns without echoing the value and gives 45 seconds', () => {
  for (const bad of ['0', '999', '120001', '45s', '-5', '1e4', '15.5', 'secret-value']) {
    const warnings = [];
    assert.equal(parseSecondOpinionTimeoutMs(bad, m => warnings.push(m)), 45000, bad);
    assert.deepEqual(warnings, ['SECOND_OPINION_TIMEOUT_MS must be a whole number from 1000 to 120000; using 45000.']);
  }
});

test("the grader's own limit for a second opinion is 45 seconds, and the README lists the setting", async () => {
  const source = await fs.readFile(fileURLToPath(new URL('../server/lib/grader.js', import.meta.url)), 'utf8');
  assert.match(source, /^const SECOND_OPINION_TIMEOUT_MS = 45 \* 1000;$/mu);
  const readme = await fs.readFile(fileURLToPath(new URL('../README.md', import.meta.url)), 'utf8');
  assert.match(readme, /^\| `SECOND_OPINION_TIMEOUT_MS` \| `45000` \|/mu);
});

/** A grader whose one second opinion never answers on its own; `aborted` turns true when its time limit cuts it off. */
function graderWith(options) {
  const state = { aborted: false };
  const chatgpt = {
    name: 'chatgpt',
    ask: ({ signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => { state.aborted = true; reject(new Error('aborted')); });
    }),
  };
  const store = { collection: () => ({ read: async () => [], update: async () => {}, append: async () => {} }), getCategories: () => [] };
  const aiBudget = { consume: () => ({ allowed: true }), peek: () => ({ remaining: 1000 }), refund() {} };
  const grader = createGrader({
    store, assistantProvider: { name: 'anthropic', ask: async () => ({ answer: '1. Other Co\n2. Another Co', provider: 'anthropic' }) },
    extraAssistants: [chatgpt], aiBudget, safeFetcher: {}, draftStore: {}, clock: { now: () => Date.now() },
    newId: () => 'x', ...options,
  });
  return { grader, state };
}

test('the setting reaches the grader: a second opinion is cut off at the configured limit', async () => {
  // readFree waits for the second opinion, so it returns when the limit cuts it off: 60 ms here, never 45 seconds.
  const { grader, state } = graderWith({ config: { secondOpinionTimeoutMs: 60, gradeMainAsks: 1 } });
  const started = Date.now();
  const out = await grader.readFree({ name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: '' });
  const took = Date.now() - started;
  assert.equal(out.state, 'ok', 'the main answer is kept');
  assert.equal(state.aborted, true, 'the second opinion was cut off');
  assert.ok(took >= 40 && took < 5000, `cut off at the configured limit (took ${took} ms)`);
});

test('a time limit handed straight to the grader (tests) still wins over the setting', async () => {
  const { grader, state } = graderWith({ config: { secondOpinionTimeoutMs: 100000 }, secondOpinionTimeoutMs: 60 });
  const started = Date.now();
  await grader.readFree({ name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: '' });
  assert.equal(state.aborted, true);
  assert.ok(Date.now() - started < 5000);
});
