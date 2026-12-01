/**
 * The final read-through fixes of 2026-11-30 (.kiro/specs/final-read/fixes-2026-11-30-final-read.md). The report is
 * rendered for the reviewer's three owners (a website and a review link; no website; never named), with the watch
 * pages, the emails, the card page and the about page. Items that changed one module's words are tested next to that
 * module (fix pack, watch, review kit, named competitors, the reviews check); this file holds the rest.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import {
  reportPage, printPage, reviewCardPage, aboutPage, questionLine, onThisPage, scoreCountsLine, failedNote,
} from '../server/lib/grade-html.js';
import { watchPage, watchEmails, confirmPage, confirmedPage, stopPage, stoppedPage, watchNotFoundPage } from '../server/lib/watch-html.js';
import { newWatch, addReading } from '../server/lib/watch.js';
import { freeQuestion, extraQuestions, stepNames, usableAbout } from '../server/lib/grader.js';
import { STREET_PATTERN, readPageFacts } from '../server/lib/page-facts.js';
import { jsonLdBlock, faqPairs } from '../server/lib/fix-kit.js';
import { FIXES, saysWhatYouDoFix } from '../server/lib/health-signals.js';
import { checkById } from '../server/lib/grade-checks.js';

const START = Date.UTC(2026, 10, 24, 18, 0, 0);
const AT = new Date(START).toISOString();
const DAY = 86400000;
const GOOGLE = 'https://g.page/r/CbX1aBcDeFgHiJ/review';
const INPUT = { name: "Marisol's Home Cleaning", city: 'Tallahassee', state: 'FL', service: 'house cleaners', website: 'https://marisol.example/' };
const unesc = s => s.replace(/&#39;/gu, "'").replace(/&quot;/gu, '"').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&amp;/gu, '&');
const esc = s => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&#39;');

const answer = (input, named, extra = {}) => ({
  prompt: freeQuestion(input), provider: 'anthropic', model: 'stub', webSearch: true,
  answer: named ? `1. ${input.name}\n2. Sparkle Maids` : '1. Sparkle Maids\n2. Tidy Home Co',
  named, position: named ? 1 : null, total: 2, competitors: named ? ['Sparkle Maids'] : ['Sparkle Maids', 'Tidy Home Co'], at: AT, ...extra,
});

function grade({ input = INPUT, named = [true, false], found = {}, extra = {} } = {}) {
  return {
    id: 'finalReadAAAAAAAAAAAAA', status: 'done', input, createdAt: AT, finishedAt: AT, steps: [], facts: null,
    found: { phone: '(850) 555-0134', hours: [], address: '1420 Thomasville Road', website: input.website, reviewsLink: '', ...found },
    results: [
      { id: 'title-city-service', result: 'fail', detail: "Your title doesn't name both your city and your service." },
      { id: 'reviews-visible', result: 'fail', detail: 'No reviews found.' },
    ],
    ai: named.map(n => answer(input, n)), aiMain: { provider: 'anthropic', label: 'Claude', state: 'ok' }, score: null, ...extra,
  };
}

/** The three owners the reviewer read. */
const OWNERS = () => [
  ['a website and a review link', grade({ found: { reviewsLink: GOOGLE } })],
  ['no website', grade({ input: { ...INPUT, website: '' }, found: { website: '' } })],
  ['never named', grade({ named: [false, false] })],
];

/** The words a reader reads: no code boxes, no scripts, no pictures, no quoted AI answers, no tags. */
const prose = html => unesc(html
  .replace(/<pre\b[\s\S]*?<\/pre>/gu, ' ')
  .replace(/<code\b[\s\S]*?<\/code>/gu, ' ')
  .replace(/<script\b[\s\S]*?<\/script>/gu, ' ')
  .replace(/<svg\b[\s\S]*?<\/svg>/gu, ' ')
  .replace(/<blockquote class="grade-answer[\s\S]*?<\/blockquote>/gu, ' ')
  .replace(/<[^>]*>/gu, ' '));

function sampleWatch({ email = 'owner@marisol.example', status = 'active' } = {}) {
  let w = newWatch({
    id: 'watchid000000000000001', gradeId: 'finalReadAAAAAAAAAAAAA', email, input: INPUT,
    confirmToken: 'c', stopToken: 's', now: START, first: { named: true, position: 1, total: 2, competitors: ['Sparkle Maids'] },
  });
  w = { ...w, status };
  return addReading(w, { at: START + 30 * DAY, named: false, total: 2, competitors: ['Sparkle Maids'], source: 'ask' }, { now: START + 30 * DAY, changed: true });
}
const urls = { page: 'https://x.test/watch/w', confirm: 'https://x.test/watch/w/confirm?t=c', stop: 'https://x.test/watch/w/stop?t=s' };

// ---- Tier 1 ----------------------------------------------------------------------------------------------------------

test('item 1: the drill-down close button stays hidden until the script shows it, inside the health box', async () => {
  const css = await fs.readFile(fileURLToPath(new URL('../public/css/style.css', import.meta.url)), 'utf8');
  assert.ok(css.includes('.drill-close[hidden] { display: none; }'));
  assert.ok(css.includes('.health { position: relative; }'));
});

test('item 2: a phone number right before the street is never part of the address', () => {
  const text = 'Call (850) 555-0134 1420 Thomasville Road';
  assert.equal(STREET_PATTERN.exec(text)?.[0], '1420 Thomasville Road');
  const facts = readPageFacts('<html><body><p>Call (850) 555-0134</p><p>1420 Thomasville Road</p></body></html>');
  assert.equal(STREET_PATTERN.exec(facts.text)?.[0], '1420 Thomasville Road');
  // The phone's last four digits never become a house number.
  assert.equal(STREET_PATTERN.exec('Call 555-1420 Main St')?.[0], undefined);
  // Ordinary addresses still read.
  assert.equal(STREET_PATTERN.exec('Find us at 12 Main Street.')?.[0], '12 Main Street');
  assert.equal(STREET_PATTERN.exec('150 4th Ave N, Suite 800')?.[0], '150 4th Ave');
  assert.equal(STREET_PATTERN.exec('123 N Main St')?.[0], '123 N Main St');
  // In the FAQ, the business label and the report.
  const found = { name: INPUT.name, city: 'Tallahassee', state: 'FL', phone: '(850) 555-0134', address: STREET_PATTERN.exec(text)[0] };
  assert.ok(faqPairs(found).some(p => p.answer.includes('The address is 1420 Thomasville Road.')));
  assert.ok(jsonLdBlock(found).includes('"streetAddress": "1420 Thomasville Road"'));
  assert.equal(reportPage(grade(), { leadGate: false }).includes('0134 1420'), false);
});

test('item 9: the owner\'s phone, email or web address never goes into the question to the AI', () => {
  const withPhone = { ...INPUT, about: 'I clean houses. Call me at 850-555-0177' };
  const plain = { ...INPUT };
  assert.equal(usableAbout(withPhone), false);
  assert.equal(freeQuestion(withPhone), freeQuestion(plain));
  assert.ok(freeQuestion(withPhone).startsWith('Who are the best '));
  assert.deepEqual(extraQuestions(withPhone), extraQuestions(plain));
  assert.deepEqual(stepNames(withPhone), stepNames(plain));
  for (const about of ['See marisol.example for photos', 'Email me at m@marisol.example', 'Text 8505550177']) {
    assert.equal(freeQuestion({ ...INPUT, about }), freeQuestion(plain), about);
  }
  // Safe words are still used, in quotes.
  assert.ok(freeQuestion({ ...INPUT, about: 'I clean houses' }).includes('"I clean houses"'));
  // The report, the watch page and the emails never show the number.
  const g = grade({ input: withPhone });
  for (const html of [reportPage(g, { leadGate: false }), printPage(g, {})]) assert.equal(/0177/u.test(html), false);
  const w = { ...sampleWatch(), input: withPhone };
  assert.equal(watchPage(w, { question: freeQuestion(withPhone) }).includes('0177'), false);
  const mail = watchEmails().change({ watch: w, change: 'stopped', question: freeQuestion(withPhone), urls, reading: {} });
  assert.equal(mail.text.includes('0177'), false);
  assert.equal(watchEmails().confirm({ watch: w, urls }).text.includes('0177'), false);
});

// ---- Tier 2 and 3 ----------------------------------------------------------------------------------------------------

test('item 17: no "tool" in the sitemap and plain-text fixes', () => {
  assert.equal(FIXES.sitemap, 'Add a sitemap (a list of your pages for search engines) so search engines and AI assistants can find them all. Most website builders make one for you.');
  assert.equal(FIXES.wordsInPage, 'Put your business name and phone number in the plain text of your page, so search engines and AI assistants can read them. Your web designer can help.');
  for (const fix of [FIXES.sitemap, FIXES.wordsInPage]) assert.equal(/\btools?\b/iu.test(fix), false);
});

test('item 19: contractions on every owner-facing page and email (outside quoted AI answers and code boxes)', () => {
  const UNCONTRACTED = /\b(?:did|do|does|will|was|is|are|could|can) not\b/iu;
  const pages = [];
  for (const [name, g] of OWNERS()) {
    pages.push([`report: ${name}`, reportPage(g, { leadGate: false, watch: { stamp: 's', emailOn: true } })]);
    pages.push([`print: ${name}`, printPage(g, {})]);
  }
  pages.push(['card page', reviewCardPage(grade({ extra: { reviewLink: GOOGLE } }))]);
  pages.push(['card page, no card', reviewCardPage(grade())]);
  pages.push(['about page', aboutPage({ contactEmail: 'help@x.test', userAgent: 'FirstAnswerBot/1.0' })]);
  const w = sampleWatch();
  pages.push(['watch page', watchPage(w, { maskedEmail: 'o\u2026@m\u2026.example', question: freeQuestion(INPUT) })]);
  pages.push(['watch page, no email', watchPage(sampleWatch({ email: null }))]);
  pages.push(['watch page, pending', watchPage(sampleWatch({ status: 'pending' }), { maskedEmail: 'o\u2026@m\u2026.example' })]);
  pages.push(['watch page, paused', watchPage(sampleWatch({ status: 'paused' }), { maskedEmail: 'o\u2026@m\u2026.example' })]);
  for (const [name, p] of [['confirm', confirmPage('w', 't')], ['confirmed', confirmedPage('w')], ['stop', stopPage('w', 't')], ['stopped', stoppedPage()], ['not found', watchNotFoundPage()]]) {
    pages.push([`watch ${name}`, p]);
  }
  for (const [name, html] of pages) {
    const words = prose(html);
    const hit = UNCONTRACTED.exec(words);
    assert.equal(hit, null, `${name}: "...${hit ? words.slice(Math.max(0, hit.index - 60), hit.index + 30) : ''}..."`);
  }
  const emails = watchEmails({ contactEmail: 'help@x.test' });
  for (const mail of [
    emails.confirm({ watch: w, urls }),
    emails.change({ watch: w, change: 'stopped', question: freeQuestion(INPUT), urls, reading: { competitors: ['Sparkle Maids'] } }),
    emails.change({ watch: w, change: 'started', question: freeQuestion(INPUT), urls, reading: {} }),
  ]) {
    assert.equal(UNCONTRACTED.test(`${mail.subject}\n${mail.text}`), false, mail.text);
  }
});

test('item 12: "AI Visibility Check", never "AI Grader", on the report, the watch pages and emails', () => {
  const all = [
    ...OWNERS().map(([, g]) => reportPage(g, { leadGate: false, watch: { stamp: 's', emailOn: true } })),
    watchPage(sampleWatch()), stoppedPage(), watchNotFoundPage(),
    watchEmails().confirm({ watch: sampleWatch(), urls }).text,
  ];
  for (const text of all) assert.equal(text.includes('AI Grader'), false);
});

// ---- Tier 4 ----------------------------------------------------------------------------------------------------------

test('item 20: one sentence under the business name says what we asked and that we read the website', () => {
  const g = grade();
  const line = `We asked Claude "${freeQuestion(INPUT)}" and checked your website for what AI reads.`;
  assert.ok(questionLine(g).includes(esc(line)));
  const html = reportPage(g, { leadGate: false });
  assert.ok(html.indexOf(esc(line)) > html.indexOf(`<h1>${esc(INPUT.name)}</h1>`));
  assert.ok(html.indexOf(esc(line)) < html.indexOf('<section class="grade-voice">'), 'in the score box, at the top');
  const noSite = grade({ input: { ...INPUT, website: '' } });
  // Review 5 item C3: the question ends in ".", so no second period after the quote.
  assert.ok(questionLine(noSite).includes(esc(`We asked Claude "${freeQuestion(noSite.input)}"`)));
  assert.ok(questionLine(noSite).includes(`${esc('"')}</p>`));
  assert.equal(questionLine(noSite).includes(esc('.".')), false);
  const off = grade({ extra: { ai: [], aiMain: { provider: 'anthropic', label: 'Claude', state: 'not_connected' } } });
  assert.ok(questionLine(off).includes('We checked your website for what AI reads.'));
});

test('item 21: the "On this page" links, each only when its section is there; the health list\'s "Show all" button', async () => {
  const html = reportPage(grade(), { leadGate: false, watch: { stamp: 's', emailOn: true } });
  const nav = /<nav class="grade-jumps"[\s\S]*?<\/nav>/u.exec(html)?.[0] ?? '';
  for (const [href, text] of [['#who-ai-named', 'Who AI named'], ['#words-to-paste', 'Words to paste'], ['#review-kit', 'Ask for reviews'], ['#monthly-watch', 'Monthly watch']]) {
    assert.ok(nav.includes(`<a href="${href}">${text}</a>`), text);
    assert.ok(html.includes(`id="${href.slice(1)}"`), `the target of ${text} is on the page`);
  }
  assert.ok(html.indexOf('<nav class="grade-jumps"') > html.indexOf('<div class="grade-top">'));
  assert.ok(html.indexOf('<nav class="grade-jumps"') < html.indexOf('<section class="grade-voice">'));
  // No watch on the page: no watch link. Locked and printed: no strip.
  assert.equal(onThisPage({ voice: true }).includes('#monthly-watch'), false);
  assert.equal(reportPage(grade(), { leadGate: false }).includes('href="#monthly-watch"'), false);
  assert.equal(reportPage(grade()).includes('grade-jumps'), false);
  assert.equal(printPage(grade(), {}).includes('grade-jumps'), false);
  // On phones the list starts collapsed with the button (shown by the optional script).
  assert.match(html, /<button type="button" class="button-secondary health-show-all" data-health-show-all hidden>Show all \d+ checks<\/button>/u);
  assert.ok(html.includes('<script type="module" src="/js/report-tools.js"></script>'));
  const js = await fs.readFile(fileURLToPath(new URL('../public/js/report-tools.js', import.meta.url)), 'utf8');
  assert.ok(js.includes('data-health-show-all') && js.includes('window.print'));
  assert.ok(js.length < 4000, 'small');
});

test('items 22 and 23: the watch offer right after "The other businesses AI named"; "Want help?" after "Ask for reviews"', () => {
  const html = reportPage(grade(), { leadGate: false, watch: { stamp: 's', emailOn: true } });
  const voice = html.indexOf('<section class="grade-voice">');
  const reasons = html.indexOf('<section class="grade-reasons">');
  const watch = html.indexOf('<section class="grade-watch">');
  const sites = html.indexOf('<section class="grade-sites">');
  assert.ok(voice !== -1 && reasons > voice && watch > reasons && sites > watch, `${voice} ${reasons} ${watch} ${sites}`);
  const reviews = html.indexOf('<h2>Ask for reviews</h2>');
  const help = html.indexOf('<h2>Want help?</h2>');
  assert.ok(reviews !== -1 && help > reviews);
  assert.ok(html.lastIndexOf('</section>') > watch, 'the watch is not the last thing on the page');
});

test('item 25: the health fixes point at the new sections', () => {
  assert.ok(FIXES.answersQuestions.endsWith("There's one ready to paste further down this page."));
  assert.ok(FIXES.reviewCount.endsWith('Messages to ask for reviews are further down this page.'));
  for (const fix of Object.values(FIXES)) assert.ok(Array.from(fix).length <= 160, fix);
});

test('item 29: under the table, how the score counts the first question', () => {
  const g = grade({ named: [true, false] });
  assert.equal(scoreCountsLine(g), 'Your score counts only the first question, asked 2 times: 1 of 2.');
  assert.equal(scoreCountsLine(grade({ named: [true] })), 'Your score counts only the first question, asked once: Claude named you.');
  assert.equal(scoreCountsLine(grade({ named: [] })), '');
  const html = reportPage(g, { leadGate: false });
  const voice = /<section class="grade-voice">[\s\S]*?<\/section>/u.exec(html)[0];
  assert.ok(voice.indexOf('</table>') < voice.indexOf(scoreCountsLine(g)));
});

test('item 31: "Prepared by" says what it is for; the old "for clients" line is gone', () => {
  const html = reportPage(grade(), { leadGate: false });
  assert.ok(html.includes('Printing for a client? Add your company name here and it shows on the printout.'));
  assert.equal(html.includes('Use the print page for clients'), false);
});

test('item 35: the small wording fixes', () => {
  assert.ok(failedNote(13).includes('The health map below also shows'));
  const noSite = reportPage(grade({ input: { ...INPUT, website: '' }, found: { website: '' } }), { leadGate: false });
  assert.ok(noSite.includes('A free listing gives AI something to read about your business.'));
  // Fix examples in the owner's own service and city, never "plumber" or "Nashville".
  assert.equal(checkById('image-descriptions', INPUT).fix, 'Add a short description to each picture on your home page, such as "Our house cleaners at work in Tallahassee".');
  assert.equal(saysWhatYouDoFix(INPUT), 'Say plainly on your home page what you do, in the words customers use, like "house cleaners".');
  for (const text of [checkById('image-descriptions', INPUT).fix, saysWhatYouDoFix(INPUT), checkById('address-shown', { ...INPUT, noStorefront: true }).fix]) {
    assert.equal(/plumber|Nashville/u.test(text), false, text);
  }
  // Times on the report: the date only, no time zone letters.
  const html = reportPage(grade(), { leadGate: false });
  assert.ok(html.includes('Automated check, November 24, 2026.'));
  assert.equal(/\b(?:CST|CDT)\b/u.test(prose(html)), false);
});

// ---- Tier 5 ----------------------------------------------------------------------------------------------------------

test('items 36 and 37: the report inputs look like the /grade form; the watch table\'s dates never break', async () => {
  const css = await fs.readFile(fileURLToPath(new URL('../public/css/style.css', import.meta.url)), 'utf8');
  const rule = /\.grade-watch input\[type="email"\],\s*\.grade-review-link input\[type="url"\],\s*\.grade-prepared input \{([^}]*)\}/u.exec(css)?.[1] ?? '';
  assert.ok(rule.includes('width: 100%'));
  assert.ok(rule.includes('min-height: 2.75rem'), 'at least 44px tall');
  assert.ok(rule.includes('padding: 0.55rem 0.75rem'));
  assert.ok(rule.includes('border: 1.5px solid var(--color-divider)'));
  assert.ok(rule.includes('font: inherit'));
  assert.equal(/#[0-9a-f]{3,6}\b/iu.test(rule), false, 'no new colors');
  assert.ok(css.includes('.watch-readings td:first-child { white-space: nowrap; }'));
});

// ---- review 5 part C (2026-11-30): rendered pages ------------------------------------------------------------------

import { allOrCount, voiceSummary, fixPackTextFor, PACK_FAQ_NO_WEBSITE_TITLE } from '../server/lib/grade-html.js';
import { NO_LINK_LINE, NO_LINK_NO_SITE_LINE } from '../server/lib/review-kit.js';
import { NOTHING_TO_FIX } from '../server/lib/named-competitors.js';
import { suggestedSummary, PACK_HEADINGS } from '../server/lib/fix-kit.js';

const readText = rel => fs.readFile(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const NO_SITE = () => grade({ input: { ...INPUT, website: '' }, found: { website: '' } });

test('review5 C1: on a phone the health list collapses to its group headings, with a styled button at least 44px tall', async () => {
  const css = await readText('../public/css/style.css');
  // Ship item 1: a group opened by a circle tap (.drill-expanded) is exempt from the collapse.
  assert.ok(css.includes('.health-list.health-collapsed .health-group:not(.drill-expanded) > :not(h3) { display: none; }'));
  assert.equal(css.includes('.health-list.health-collapsed > :nth-child(n+3)'), false, 'the old rule hid groups, not rows');
  const rule = /\n\.health-show-all \{([^}]*)\}/u.exec(css)?.[1] ?? '';
  assert.ok(rule.includes('min-height: 2.75rem'), 'at least 44px tall');
  assert.ok(rule.includes('border: 2px solid var(--color-primary)'), 'styled like the other buttons');
  assert.ok(rule.includes('font: inherit'));
  // The script still starts it collapsed on a phone and opens it on a tap.
  const js = await readText('../public/js/report-tools.js');
  assert.ok(js.includes("classList.add('health-collapsed')") && js.includes("classList.remove('health-collapsed')"));
  // The groups the CSS keeps are real headings, on a report with no website too.
  const html = reportPage(NO_SITE(), { leadGate: false });
  assert.ok(/<div class="health-group[^"]*"[^>]*>\n  <h3>/u.test(html));
});

test('review5 C2: contractions on the form error and the locked report', async () => {
  const route = await readText('../server/routes/grade.js');
  assert.ok(route.includes("That didn't go through. Please check your details and send the form again."));
  assert.equal(route.includes('That did not go through'), false);
  const locked = reportPage(grade());
  assert.ok(locked.includes('Why the phone number? It&#39;s the fastest way'));
  assert.equal(locked.includes('It is the fastest way'), false);
  assert.equal(FIXES.recentlyUpdated.includes('it is'), false);
});

test('review5 C3: no period after a quoted question that ends in ".", "?" or "!"', () => {
  const asked = prompt => {
    const g = NO_SITE();
    return questionLine({ ...g, ai: g.ai.map(a => ({ ...a, prompt })) });
  };
  assert.ok(asked('Who are the best house cleaners in Tallahassee, FL? Name your top 5.').includes(`${esc('top 5."')}</p>`));
  assert.ok(asked('Who are the best house cleaners in Tallahassee, FL?').includes(`${esc('FL?"')}</p>`));
  assert.ok(asked('Name the best house cleaners!').includes(`${esc('cleaners!"')}</p>`));
  assert.ok(asked('Best house cleaners in Tallahassee').includes(`${esc('Tallahassee".')}</p>`), 'a period when the question has none');
  for (const p of ['Name your top 5.', 'Who is best?', 'Go!']) assert.equal(asked(p).includes(esc('".')), false, p);
});

test('review5 C4: no "tool" as a word on the report, print view, watch pages, emails or the fix pack text', () => {
  const TOOL = /\btools?\b/iu;
  const texts = [];
  for (const [name, g] of OWNERS()) {
    texts.push([`report: ${name}`, prose(reportPage(g, { leadGate: false, watch: { stamp: 's', emailOn: true } }))]);
    texts.push([`locked: ${name}`, prose(reportPage(g))]);
    texts.push([`print: ${name}`, prose(printPage(g, {}))]);
    texts.push([`fix pack: ${name}`, fixPackTextFor(g)]);
  }
  texts.push(['card page', prose(reviewCardPage(grade({ extra: { reviewLink: GOOGLE } })))]);
  const w = sampleWatch();
  texts.push(['watch page', prose(watchPage(w, { maskedEmail: 'o\u2026@m\u2026.example', question: freeQuestion(INPUT) }))]);
  for (const [name, p] of [['confirm', confirmPage('w', 't')], ['confirmed', confirmedPage('w')], ['stop', stopPage('w', 't')], ['stopped', stoppedPage()], ['not found', watchNotFoundPage()]]) {
    texts.push([`watch ${name}`, prose(p)]);
  }
  const emails = watchEmails({ contactEmail: 'help@x.test' });
  for (const mail of [
    emails.confirm({ watch: w, urls }),
    emails.change({ watch: w, change: 'stopped', question: freeQuestion(INPUT), urls, reading: { competitors: ['Sparkle Maids'] } }),
    emails.change({ watch: w, change: 'started', question: freeQuestion(INPUT), urls, reading: {} }),
  ]) {
    texts.push([`email: ${mail.subject}`, `${mail.subject}\n${mail.text}`]);
  }
  for (const [name, text] of texts) {
    const hit = TOOL.exec(text);
    assert.equal(hit, null, `${name}: "...${hit ? text.slice(Math.max(0, hit.index - 60), hit.index + 30) : ''}..."`);
  }
  assert.equal(FIXES.pagePerService, 'Give each main service its own page with a plain description, so people and AI assistants can find the exact thing you do.');
});

test('review5 C5: with no website and no review link, the kit asks for the link without "on your website"', () => {
  assert.equal(NO_LINK_NO_SITE_LINE, "Paste your Google review link here and we'll make your card and messages.");
  const none = reportPage(NO_SITE(), { leadGate: false });
  assert.ok(none.includes(esc(NO_LINK_NO_SITE_LINE)));
  assert.equal(none.includes(esc(NO_LINK_LINE)), false);
  // With a website the old line stays.
  assert.ok(reportPage(grade(), { leadGate: false }).includes(esc(NO_LINK_LINE)));
});

test('review5 C6: "Nothing here needs fixing" only when AI named the business in every answer and no check failed', () => {
  const clean = (g) => ({ ...g, results: [] });
  const never = clean(grade({ input: { ...INPUT, website: '' }, found: { website: '' }, named: [false, false] }));
  assert.equal(reportPage(never, { leadGate: false }).includes(esc(NOTHING_TO_FIX)), false, 'named in none');
  assert.equal(reportPage(clean(grade({ named: [true, false] })), { leadGate: false }).includes(esc(NOTHING_TO_FIX)), false, 'named in some');
  assert.ok(reportPage(clean(grade({ named: [true, true] })), { leadGate: false }).includes(esc(NOTHING_TO_FIX)), 'named in all');
});

test('review5 C7: "both" and "all N" in sentences; partial counts stay; table cells keep their numbers', () => {
  assert.equal(allOrCount(2, 2), 'both');
  assert.equal(allOrCount(4, 4), 'all 4');
  assert.equal(allOrCount(2, 4), '2 of 4');
  assert.equal(allOrCount(0, 3), '0 of 3');
  assert.equal(allOrCount(1, 1), '1 of 1');
  // (Sparkle Maids is in every answer here, so each line starts with "One other business was named in every answer.")
  assert.ok(voiceSummary(grade({ named: [true, true] })).endsWith(' You were named in both.'));
  assert.ok(voiceSummary(grade({ named: [true, true, true, true] })).endsWith(' You were named in all 4.'));
  assert.ok(voiceSummary(grade({ named: [true, false, true, false] })).endsWith(' You were named in 2 of 4.'));
  assert.equal(scoreCountsLine(grade({ named: [true, true] })), 'Your score counts only the first question, asked 2 times: both.');
  assert.equal(scoreCountsLine(grade({ named: [true, true, true] })), 'Your score counts only the first question, asked 3 times: all 3.');
  const html = reportPage(grade({ named: [true, true] }), { leadGate: false });
  assert.ok(html.includes('<td>2 of 2</td>'), 'the table keeps its numbers');
});

test('review5 C8: the search summary never repeats the city in a "Serving" line', () => {
  const found = { name: "Marisol's Home Cleaning", service: 'house cleaners', city: 'Tallahassee', state: 'FL', phone: '(850) 555-0134' };
  assert.equal(suggestedSummary(found), "Marisol's Home Cleaning: house cleaners in Tallahassee, FL. Call (850) 555-0134 today.");
  assert.equal(suggestedSummary({ ...found, serviceArea: 'Leon County' }), "Marisol's Home Cleaning: house cleaners in Tallahassee, FL. Call (850) 555-0134 today. Serving Leon County.");
  assert.equal(suggestedSummary({ ...found, serviceArea: 'tallahassee, fl' }).includes('Serving'), false, 'the same place in other letters');
});

test('review5 C9: print leaves out the combined box, the map picture, empty subheadings and the Copy line', async () => {
  const css = await readText('../public/css/style.css');
  const prints = [...css.matchAll(/@media print \{([\s\S]*?)\n\}/gu)].map(m => m[1]).join('\n');
  assert.ok(prints.includes('.grade-pack-all, .grade-copy-line { display: none !important; }'));
  assert.ok(prints.includes('.grade-report .health-map { display: none !important; }'));
  assert.ok(prints.includes('.health-cluster:has(+ .health-rows-good)'));
  assert.ok(prints.includes('.health-cluster + .health-why:has(+ .health-rows-good)'));
  // The Step 1B paper block is still the last print block.
  const lastPrint = css.lastIndexOf('@media print {');
  assert.ok(css.slice(lastPrint).includes('--health-panel: #FFFFFF;'));
  for (const [name, g] of OWNERS()) {
    const print = printPage(g, {});
    // A run of rows is marked "all green" only when every row in it is green, and never otherwise.
    for (const m of print.matchAll(/<ul class="health-rows( health-rows-good)?">([\s\S]*?)<\/ul>/gu)) {
      const rows = [...m[2].matchAll(/<li class="health-row health-(\w+)"/gu)].map(r => r[1]);
      assert.equal(Boolean(m[1]), rows.length > 0 && rows.every(s => s === 'good'), `${name}: ${rows.join(',')}`);
    }
    if (print.includes('Tap Copy')) assert.ok(print.includes('<p class="hint grade-copy-line">'), name);
  }
});

test('review5 C10: on a wide screen the map column is sticky', async () => {
  const css = await readText('../public/css/style.css');
  assert.ok(/@media \(min-width: 960px\) \{\n  \.health-layout > \.health-map \{ position: sticky; top: 16px; align-self: start; \}/u.test(css));
});

test('review5 C11: the no-website fix-pack.txt uses the page heading for the FAQ (one constant)', () => {
  const text = fixPackTextFor(NO_SITE());
  assert.ok(text.includes(`${PACK_FAQ_NO_WEBSITE_TITLE}\n`));
  assert.equal(text.includes(`${PACK_HEADINGS.faq}\n`), false);
  // When the page shows the FAQ box, it has the same heading.
  const page = reportPage(NO_SITE(), { leadGate: false });
  if (page.includes('id="pack-faq"')) assert.ok(page.includes(`<h3>${PACK_FAQ_NO_WEBSITE_TITLE}</h3>`));
  assert.ok(fixPackTextFor(grade()).includes(`${PACK_HEADINGS.faq}\n`), 'with a website the old heading');
});

// ---- ship list (2026-11-30): the last must-fix items ----------------------------------------------------------------

test('ship 1: a circle tap opens its group on a phone; collapsed by default; "Show all" opens everything', async () => {
  const css = await readText('../public/css/style.css');
  assert.ok(css.includes('.health-list.health-collapsed .health-group:not(.drill-expanded) > :not(h3) { display: none; }'));
  // No collapse rule hides the rows of an opened group.
  assert.equal(/\.health-collapsed \.health-group > :not\(h3\) \{ display: none/u.test(css), false);
  for (const file of ['../public/js/health-interact.js', '../public/js/health-drill.js']) {
    assert.ok((await readText(file)).includes("classList.add('drill-expanded')"), file);
  }
  const tools = await readText('../public/js/report-tools.js');
  assert.ok(tools.includes("classList.add('health-collapsed')") && tools.includes("classList.remove('health-collapsed')"));
});

test('ship 2: every radius passed to arc() in the drill-down is clamped at 0', async () => {
  const js = await readText('../public/js/health-interact.js');
  const calls = [...js.matchAll(/\.arc\(([^;]*)\);/gu)].map(m => m[1]);
  assert.ok(calls.length >= 6);
  for (const args of calls) assert.match(args, /^[^,]+, [^,]+, Math\.max\(0, /u, args);
  assert.equal(js.includes('sr - 1, 0'), false);
});

test('ship 3: an open circle shows its name and state once, with the small dots clear of its words', async () => {
  const js = await readText('../public/js/health-interact.js');
  // The canvas never writes a circle's name or state over the drawing's own words.
  assert.equal(/fillText\(node\.(?:name|label)/u.test(js), false);
  // It follows the drawing on screen: the wide one (1000 units, nodes at 280) or the phone one (700 from 150, at 253).
  assert.ok(js.includes("full: { view: 1000, off: 0, rMain: 280, rNode: 86, inward: false }"));
  assert.ok(js.includes("phone: { view: 700, off: 150, rMain: 253, rNode: 96, inward: true }"));
  assert.ok(js.includes(".health-svg-phone"));
  // The ring sits past the circle, its pulse and its glow rings, plus the dot.
  assert.ok(js.includes('const clear = rNode * 1.06 + 3 * 8 * scale + rSub + 4 * scale;'));
  // The same numbers as the server drawing.
  const map = await readText('../server/lib/health-map.js');
  assert.ok(map.includes('full: { view: 1000, minShownPx: 530, rMain: 280, rNode: 86,'));
  assert.ok(map.includes('phone: { view: 700, minShownPx: 323, rMain: 253, rNode: 96,'));
});

test('ship 4 and 5: the count above an answer\'s names is the listed names; a misspelled owner is never listed', () => {
  const g = grade({ named: [false, false] });
  const typo = "Marisol's Home Cleanin";
  const withJunk = { ...g, ai: g.ai.map(a => ({ ...a, competitors: ['Sparkle Maids', 'Hidden Fees', typo, 'Top pick', 'Tidy Home Co'] })) };
  const html = reportPage(withJunk, { leadGate: false });
  assert.ok(html.includes('It named these 2 businesses, not yours.'));
  assert.equal(html.includes('these 5 businesses'), false);
  assert.equal(html.includes(`<li>${esc(typo)}</li>`), false, 'not "another business"');
  assert.ok(html.includes('<li>Sparkle Maids</li>') && html.includes('<li>Tidy Home Co</li>'));
  const one = { ...g, ai: g.ai.map(a => ({ ...a, competitors: ['Sparkle Maids', 'Hidden Fees'] })) };
  assert.ok(reportPage(one, { leadGate: false }).includes('It named this business, not yours.'));
});

test('ship 6: "It\'s {score} now." after a new check', async () => {
  const src = await readText('../server/lib/grade-html.js');
  assert.ok(src.includes('Your score was ${grade.previousScore} before. It&#39;s ${s.score} now.'));
  assert.equal(src.includes('It is ${s.score} now.'), false);
});

test('polish: asked once, the score line names the assistant instead of "1 of 1" or "0 of 1"', () => {
  assert.equal(scoreCountsLine(grade({ named: [true] })), 'Your score counts only the first question, asked once: Claude named you.');
  assert.equal(scoreCountsLine(grade({ named: [false] })), "Your score counts only the first question, asked once: Claude didn't name you.");
  // An older Grade with no stored label takes the label from the answer's own assistant.
  const old = grade({ named: [false] });
  delete old.aiMain;
  assert.equal(scoreCountsLine(old), "Your score counts only the first question, asked once: Claude didn't name you.");
  for (const g of [grade({ named: [true] }), grade({ named: [false] })]) assert.doesNotMatch(scoreCountsLine(g), /\d of \d/u);
  // Asked more than once, the wording is unchanged.
  assert.equal(scoreCountsLine(grade({ named: [true, false] })), 'Your score counts only the first question, asked 2 times: 1 of 2.');
  assert.equal(scoreCountsLine(grade({ named: [false, false, false] })), 'Your score counts only the first question, asked 3 times: 0 of 3.');
});

// ---- polish: a second opinion is in exactly one state on the report ---------------------------------------------------

const MISSED = "didn't answer in time.";
const missedBy = (...providers) => ({ secondMissed: providers.map(provider => ({ provider, prompt: freeQuestion(INPUT) })) });

test('polish: second opinions still answering show only "still answering"', () => {
  const html = unesc(reportPage(grade({ named: [true] }), { leadGate: false, secondPending: ['chatgpt', 'grok'] }));
  assert.ok(html.includes('ChatGPT and Grok are still answering. This page updates by itself.'));
  assert.equal(html.includes(MISSED), false);
});

test('polish: second opinions that ran out of time show only "didn\'t answer in time"', () => {
  const html = unesc(reportPage(grade({ named: [true], extra: missedBy('chatgpt', 'grok') }), { leadGate: false }));
  assert.ok(html.includes(`ChatGPT ${MISSED}`));
  assert.ok(html.includes(`Grok ${MISSED}`));
  assert.equal(html.includes('still answering'), false);
});

test('polish: one still answering and one out of time each get their own line, never both', () => {
  const html = unesc(reportPage(grade({ named: [true], extra: missedBy('grok') }), { leadGate: false, secondPending: ['chatgpt'] }));
  assert.ok(html.includes('ChatGPT is still answering. This page updates by itself.'));
  assert.ok(html.includes(`Grok ${MISSED}`));
  assert.equal(html.includes(`ChatGPT ${MISSED}`), false);
  assert.equal(/Grok (?:is|are) still answering/u.test(html), false);
});

test('polish: an assistant that missed the first question and is answering a later one is only "still answering"', () => {
  // What the judge test saw: the stored "missed" list (per question) and the live "still answering" list (per assistant,
  // every question) both held ChatGPT and Grok, and the report printed both lines for each.
  const g = grade({ named: [true], extra: missedBy('chatgpt', 'grok') });
  const during = unesc(reportPage(g, { leadGate: false, secondPending: ['chatgpt', 'grok'] }));
  assert.ok(during.includes('ChatGPT and Grok are still answering. This page updates by itself.'));
  assert.equal(during.includes(MISSED), false);
  // Once nothing of theirs is pending, the first question's result shows, once each.
  const after = unesc(reportPage(g, { leadGate: false }));
  assert.equal(after.split(`ChatGPT ${MISSED}`).length - 1, 1);
  assert.equal(after.split(`Grok ${MISSED}`).length - 1, 1);
  assert.equal(after.includes('still answering'), false);
});
