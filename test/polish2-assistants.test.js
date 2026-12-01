/**
 * Polish 2 (the mock judge's findings of 2026-11-30), fix E: what the report says about each assistant never reads
 * against the answers shown on the same page.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { reportPage, answersFromLine } from '../server/lib/grade-html.js';
import { shareOfVoice } from '../server/lib/agency-report.js';
import { freeQuestion, extraQuestions } from '../server/lib/grader.js';

const AT = new Date(Date.UTC(2026, 10, 30, 18, 0, 0)).toISOString();
const INPUT = { name: 'Hyde Brothers Booksellers', city: 'Fort Wayne', state: 'IN', service: 'used bookstore', website: 'https://hydebros.example/' };
const FREE = freeQuestion(INPUT);
const EXTRA = extraQuestions(INPUT);
const unesc = s => s.replace(/&#39;/gu, "'").replace(/&quot;/gu, '"').replace(/&amp;/gu, '&');
const LIST = '1. Hyde Brothers Booksellers - Used books.\n2. Half Price Books - A chain.';

const answer = (provider, prompt = FREE, extra = {}) => ({
  prompt, provider, model: 'stub', answer: LIST, named: true, position: 1, total: 2, competitors: ['Half Price Books'], at: AT,
  ...(provider === 'anthropic' ? {} : { secondOpinion: true }), ...(prompt === FREE ? {} : { extra: true }), ...extra,
});

function grade(ai, extra = {}) {
  return {
    id: 'polish2EAAAAAAAAAAAAAA', status: 'done', input: INPUT, createdAt: AT, finishedAt: AT, steps: [], facts: null,
    found: { phone: '', hours: [], address: '', website: INPUT.website, reviewsLink: '' },
    results: [], ai, aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null, ...extra,
  };
}

const NOTE = /<p class="notice" role="status" data-grade-rechecking>([^<]*still answering[^<]*)<\/p>/u;
const note = html => unesc(NOTE.exec(html)?.[1] ?? '');

test('polish2 E1: an assistant whose first answer is on the page is "still answering the other questions"', () => {
  // The judge's first unlocked view: ChatGPT and Perplexity answered the first question, Grok did not yet.
  const g = grade([answer('anthropic'), answer('chatgpt'), answer('perplexity')]);
  const html = reportPage(g, { leadGate: false, secondPending: ['grok', 'chatgpt', 'perplexity'] });
  assert.equal(note(html), 'Grok is still answering. ChatGPT and Perplexity are still answering the other questions. This page updates by itself.');
  assert.equal((html.match(/data-grade-rechecking/gu) ?? []).length, 1);

  // All three already answered the first question.
  const all = grade([answer('anthropic'), answer('grok'), answer('chatgpt'), answer('perplexity')]);
  assert.equal(note(reportPage(all, { leadGate: false, secondPending: ['grok', 'chatgpt', 'perplexity'] })),
    'Grok, ChatGPT and Perplexity are still answering the other questions. This page updates by itself.');
  assert.equal(note(reportPage(all, { leadGate: false, secondPending: ['chatgpt'] })),
    'ChatGPT is still answering the other questions. This page updates by itself.');

  // None of them has answered the first question: the plain sentence, as before.
  assert.equal(note(reportPage(grade([answer('anthropic')]), { leadGate: false, secondPending: ['chatgpt', 'grok'] })),
    'ChatGPT and Grok are still answering. This page updates by itself.');
});

test('polish2 E1: the free view shows only the first question, so it never says an assistant shown there is still answering', () => {
  const g = grade([answer('anthropic'), answer('chatgpt')]);
  const locked = reportPage(g, { leadGate: true, unlocked: false, secondPending: ['chatgpt', 'grok'] });
  assert.equal(note(locked), 'Grok is still answering. This page updates by itself.');
  const onlyShown = reportPage(g, { leadGate: true, unlocked: false, secondPending: ['chatgpt'] });
  assert.equal(onlyShown.includes('still answering'), false);
});

test('polish2 E2: an assistant that answered other questions "didn\'t answer this question in time"', () => {
  // The judge's finished report: Grok ran out of time on the first question and answered the two others.
  const g = grade(
    [answer('anthropic'), answer('gemini'), answer('grok', EXTRA[0]), answer('grok', EXTRA[1]), answer('anthropic', EXTRA[0])],
    { secondMissed: [{ provider: 'grok', prompt: FREE }, { provider: 'chatgpt', prompt: FREE }] },
  );
  const html = unesc(reportPage(g, { leadGate: false }));
  assert.ok(html.includes("<p class=\"hint\">Grok didn't answer this question in time.</p>"));
  assert.equal(html.includes("Grok didn't answer in time."), false);
  // ChatGPT has no answer at all: the plain line, and it is in no count.
  assert.ok(html.includes("<p class=\"hint\">ChatGPT didn't answer in time.</p>"));
  assert.equal(answersFromLine(g), '2 Claude answers plus 1 from Gemini and 2 from Grok.');
  assert.ok(html.includes('2 Claude answers plus 1 from Gemini and 2 from Grok.'));
  assert.equal(shareOfVoice(g).total, 5);
});

test('polish2 E2: the count of answers and the table count only answers that exist', () => {
  // An answer with no text, and one that is not an answer at all, are in no count.
  const g = grade([answer('anthropic'), answer('grok', FREE, { answer: '' }), answer('grok', EXTRA[0], { answer: '   ' }), null, answer('gemini')]);
  assert.equal(answersFromLine(g), '1 Claude answer plus 1 from Gemini.');
  const voice = shareOfVoice(g);
  assert.equal(voice.total, 2);
  assert.deepEqual(voice.rows.map(r => [r.name, r.count]), [['Hyde Brothers Booksellers', 2], ['Half Price Books', 2]]);
  const html = unesc(reportPage(g, { leadGate: false }));
  assert.equal(/from Grok/u.test(html), false);
});
