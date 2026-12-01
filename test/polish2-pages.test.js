/**
 * Polish 2 (the mock judge's findings of 2026-11-30), fixes G to J: the phone health map, the house wording rules on
 * the other pages, the home page on a phone, and the "Page not found" page.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from '../server/app.js';
import { CLICK_HINT, TAP_HINT } from '../server/lib/health-map.js';
import { FIXES } from '../server/lib/health-signals.js';

const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const readText = rel => fs.readFile(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const unesc = s => s.replace(/&#39;/gu, "'").replace(/&quot;/gu, '"').replace(/&amp;/gu, '&');
const cleanups = [];
after(async () => { for (const c of cleanups) await c(); });

async function startEnv(config = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-polish2-'));
  for (const name of ['listings.json', 'categories.json']) await fs.copyFile(path.join(REPO_DATA, name), path.join(dir, name));
  const app = createApp({
    dataDir: dir, assistantProvider: null, extraAssistants: [], nameChecker: null,
    safeFetcher: { async fetchText() { return { status: 404, text: '', contentType: 'text/plain' }; } },
    config: { baseUrl: 'http://example.test', graderSecret: 'test-secret', ...config },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  cleanups.push(async () => {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
  });
  return { base: `http://127.0.0.1:${server.address().port}` };
}
const page = async (env, p) => unesc(await (await fetch(env.base + p, { redirect: 'manual' })).text());

// ---- fix G ------------------------------------------------------------------------------------------------------

test('polish2 G: after "Show all", no group of the health list stays dimmed', async () => {
  const css = await readText('../public/css/style.css');
  assert.ok(css.includes('.health-list.health-all-shown .drill-faded { opacity: 1; pointer-events: auto; }'));
  // The rule comes after the one that dims, so it wins.
  assert.ok(css.indexOf('.health-list.health-all-shown .drill-faded') > css.indexOf('.drill-faded { opacity: 0.2;'));
  const tools = await readText('../public/js/report-tools.js');
  assert.ok(tools.includes("list.classList.add('health-all-shown');"));
});

test('polish2 G: on the phone drawing the small dots fit between the open circle and the middle circle', async () => {
  const js = await readText('../public/js/health-interact.js');
  assert.ok(js.length < 16000);
  assert.ok(js.includes('const rSub = (g.inward ? 9 : 18) * scale;'));
  assert.ok(js.includes('if (inward) return rNode * 1.06 + rSub + 12 * scale;'));
  assert.ok(js.includes('Math.min(g.inward ? 90 : 150, 9 * m)'));
  // The same sums as the script, in the phone drawing's units (health-map.js: view 700, circles of 96 at 253 from the
  // middle, the middle circle 110).
  const map = await readText('../server/lib/health-map.js');
  assert.ok(map.includes('phone: { view: 700, minShownPx: 323, rMain: 253, rNode: 96,'));
  assert.ok(map.includes('const R_ORB = 110;'));
  const [rMain, rNode, rOrb, rSub, mains] = [253, 96, 110, 9, 7];
  const ring = rNode * 1.06 + rSub + 12;
  // Clear of the open circle and its pulse, and of the middle circle.
  assert.ok(ring - rSub > rNode * 1.06);
  assert.ok(rMain - ring - rSub > rOrb, 'the dots stop short of the middle circle');
  // Clear of the circles on both sides, at the ends of the 90 degree arc.
  const rad = d => (d * Math.PI) / 180;
  const neighbor = 2 * rMain * Math.sin(rad(180 / mains));
  const toNeighbor = 90 - 180 / mains;
  const gap = Math.sqrt(ring ** 2 + neighbor ** 2 - 2 * ring * neighbor * Math.cos(rad(toNeighbor - 45)));
  assert.ok(gap > rNode + rSub, `the end dots are ${Math.round(gap)} from the next circle's middle`);
  // Many dots get smaller instead of covering each other: 22 dots on the arc.
  const r22 = Math.min(rSub, (ring * 90 * Math.PI) / 360 / 21);
  assert.ok(2 * r22 <= 2 * ring * Math.sin(rad(90 / 21 / 2)) + 0.05);
  // The wide drawing is unchanged (ship item 3).
  assert.ok(js.includes('const clear = rNode * 1.06 + 3 * 8 * scale + rSub + 4 * scale;'));
});

test('polish2 G: the hint under the map says "Tap" on every screen', () => {
  assert.equal(CLICK_HINT, 'Tap a circle to see its checks.');
  assert.equal(TAP_HINT, CLICK_HINT);
});

// ---- fix H ------------------------------------------------------------------------------------------------------

test('polish2 H: the listing form, /rise and /verified use "tap" and contractions', async () => {
  const env = await startEnv();
  const rise = await page(env, '/rise');
  assert.ok(rise.includes("We'll read it into a draft listing."));
  assert.ok(rise.includes("The photo is read once and isn't saved."));
  assert.equal(/We will read it|is not saved/u.test(rise), false);
  const verified = await page(env, '/verified');
  if (verified.includes('license check')) {
    assert.ok(verified.includes("It's not a license check, a background check, or a promise about the quality of anyone's work."));
    assert.equal(/\bcannot\b|\bIt is not\b/u.test(verified.replace(/<head>[\s\S]*?<\/head>/u, '')), false);
  }
  const form = await readText('../server/lib/rise-html.js');
  assert.ok(form.includes('Fill in your business details, then tap Confirm and send for review. Nobody can see it until we review it.'));
  assert.ok(form.includes('Confirm and send for review</button>'), 'the button the sentence names');
  const routes = await readText('../server/routes/rise.js');
  assert.ok(routes.includes("'Please fix the highlighted fields, then tap Confirm and send for review again.'"));
});

test('polish2 H: the health fixes use contractions, and the pop-up has no dash', async () => {
  assert.equal(FIXES.googleOpen, "Your Google profile says you're closed. If that's wrong, fix the status in your Google Business Profile.");
  assert.equal(FIXES.newestReview, "Ask recent customers for a Google review, so people see that you're busy now.");
  const map = await readText('../server/lib/health-map.js');
  assert.ok(map.includes('This one’s good. No changes needed.'));
  assert.equal(map.includes('good —'), false);
});

test('polish2 H: no owner page says "press", "click", "cannot", "will not" or "did not"', async () => {
  // The words an owner reads: every quoted string of the pages owners use (comments and log lines are not strings
  // an owner reads; the privacy page, the admin pages and what AI agents read are left as they are).
  const files = [
    '../server/lib/rise-html.js', '../server/lib/seance-html.js', '../server/lib/health-signals.js',
    '../server/lib/health-map.js', '../server/lib/review-kit.js', '../server/lib/fix-kit.js',
    '../server/lib/grade-checks.js', '../server/lib/grade-html.js', '../server/lib/watch-html.js',
    '../server/routes/rise.js', '../server/routes/verify.js', '../public/js/rise.js', '../server/lib/html.js',
    '../server/routes/home.js', '../server/routes/grade.js', '../server/routes/listings.js', '../server/routes/watch.js',
    '../server/lib/named-competitors-html.js', '../server/lib/listing-fields.js', '../server/lib/notifier.js',
  ];
  const banned = /\b(?:will not|cannot|did not|do not|is not|are not|was not|were not|does not|could not|[Ii]t is|[Ww]e will|(?<!who |what |where |how )[Yy]ou are|[Ww]e are)\b|\b(?:[Pp]ress|[Cc]lick) (?!event|handler)/u;
  // Kept on purpose: a product name on the payment page, and words that are code, not prose.
  const allowed = [/does not renew by itself\)/u, /is not an? (?:allowed|valid)/u];
  for (const file of files) {
    const src = (await readText(file)).split('\n')
      .filter(line => !/^\s*(?:\/\/|\*|\/\*)/u.test(line))
      .map(line => line.replace(/\s\/\/ .*$/u, ''));
    for (const line of src) {
      for (const m of line.matchAll(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|>[^<>{}]{12,}</gu)) {
        const words = m[0];
        if (!/\s/u.test(words) || allowed.some(a => a.test(words))) continue;
        assert.equal(banned.test(words), false, `${file}: ${words.slice(0, 160)}`);
      }
    }
  }
});

// ---- fix I ------------------------------------------------------------------------------------------------------

test('polish2 I: on a phone "Category" never breaks mid-word, and a button link keeps readable text on hover', async () => {
  const css = await readText('../public/css/style.css');
  assert.ok(css.includes('.filters label { white-space: nowrap; overflow-wrap: normal; word-break: normal; }'));
  // The label rule comes after the general one it corrects, and the page's "break anywhere" rule is on main, not on it.
  assert.ok(css.includes('main { min-width: 0; overflow-wrap: anywhere; }'));
  const hover = 'a.button:hover, a.button:focus-visible, a.button:active { color: var(--color-button-text); }';
  assert.ok(css.includes(hover));
  // It comes after the link hover rule that outranked `.button:hover` and painted the text in the button's own color.
  const linkHover = css.lastIndexOf('a:hover:not(.google-search-suggestions *) { color: var(--color-primary-hover); }');
  assert.ok(linkHover !== -1 && css.indexOf(hover) > linkHover);
});

// ---- fix J ------------------------------------------------------------------------------------------------------

test('polish2 J: "Page not found" offers the directory and the free check', async () => {
  const env = await startEnv();
  const res = await fetch(`${env.base}/no-such-page-here`);
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.ok(html.includes('<a href="/">Back to the directory</a>'));
  assert.ok(html.includes('<a href="/grade">Run the free AI Visibility Check</a>'));
  // With the check switched off, the page never links to it.
  const off = await startEnv({ graderEnabled: false });
  const offHtml = await (await fetch(`${off.base}/no-such-page-here`)).text();
  assert.ok(offHtml.includes('<a href="/">Back to the directory</a>'));
  assert.equal(offHtml.includes('href="/grade"'), false);
});

test('review 5: the "all for today" and "all for this report" page titles use a contraction', async () => {
  const routes = await readText('../server/routes/grade.js');
  assert.ok(routes.includes('messagePage("That\'s all for today",'));
  assert.ok(routes.includes('"That\'s all for this report"'));
  assert.equal(/That is all for/u.test(routes), false);
});
