/**
 * Judge-test fixes, part 5 (2026-12-04): the health map tap on a phone, the panels of the health list, and two
 * Halloween lines. No network: the 404 test starts the app on a temporary data folder.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { scrollMode } from '../public/js/health-tap.js';
import { healthModel, healthMapHtml } from '../server/lib/health-map.js';
import { uploadPage, reviewPage } from '../server/lib/rise-html.js';
import { createApp } from '../server/app.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };

const cleanups = [];
after(async () => {
  for (const fn of cleanups.reverse()) await fn();
});

// ---- 1. a tapped circle's group ----------------------------------------------------------------------------------------

test('part 5 item 1: scrollMode says smooth, jump or none from the group top and the window', () => {
  assert.equal(scrollMode(1200, 1700, 800, false), 'smooth', 'below the window');
  assert.equal(scrollMode(-600, -100, 800, false), 'smooth', 'above the window');
  assert.equal(scrollMode(120, 500, 800, false), 'none', 'already visible');
  assert.equal(scrollMode(1200, 1700, 800, true), 'jump', 'reduced motion, below');
  assert.equal(scrollMode(-600, -100, 800, true), 'jump', 'reduced motion, above');
  assert.equal(scrollMode(700, 1200, 844, false), 'smooth', 'top in the lower part of the window still scrolls');
  assert.equal(scrollMode(300, 700, 844, false), 'none', 'top in the upper 60 percent does not scroll');
  assert.equal(scrollMode(700, 1200, 844, true), 'jump', 'reduced motion, top in the lower part');
  assert.equal(scrollMode(120, 500, 800, true), 'none', 'reduced motion, already visible');
});

test('part 5 item 1: activate clears every group before it marks the new one, then scrolls with scrollMode', async () => {
  const src = await fs.readFile(path.join(ROOT, 'public/js/health-interact.js'), 'utf8');
  const loop = src.slice(src.indexOf("for (const g of section.querySelectorAll('.health-group[data-main-id]')) {\n        g.classList.remove"));
  const removeAt = loop.indexOf("g.classList.remove('drill-expanded', 'drill-faded');");
  const attrAt = loop.indexOf("g.removeAttribute('aria-expanded');");
  const addAt = loop.indexOf("g.classList.add('drill-expanded');");
  assert.ok(removeAt >= 0 && removeAt < attrAt && attrAt < addAt, 'cleared first, then marked');
  assert.match(src, /scrollMode\(box\.top, box\.bottom, window\.innerHeight, FAST\)/);
  assert.match(src, /scrollIntoView\(/);
  assert.ok(src.includes('const clear = rNode * 1.06 + 3 * 8 * scale + rSub + 4 * scale;'));
  assert.ok(src.length < 16000, `size ${src.length}`);
});

test('part 5 item 1: a second tap leaves exactly one group open (the same steps as activate, on a small fake list)', async () => {
  // Run the loop body from the source against fake groups, so the claim is tested on the real lines.
  const src = await fs.readFile(path.join(ROOT, 'public/js/health-interact.js'), 'utf8');
  const start = src.indexOf("for (const g of section.querySelectorAll('.health-group[data-main-id]')) {\n        g.classList.remove");
  const end = src.indexOf('// On a phone the group can open below the screen');
  const body = src.slice(start, end).trim().replace(/^for \(const g of section\.querySelectorAll\([^)]*\)\) \{/, '').replace(/\}\s*$/, '');
  const fake = () => {
    const set = new Set();
    const attrs = new Set();
    return {
      set, attrs,
      classList: { add: (...c) => c.forEach(x => set.add(x)), remove: (...c) => c.forEach(x => set.delete(x)) },
      setAttribute: n => attrs.add(n), removeAttribute: n => attrs.delete(n),
    };
  };
  const groups = [fake(), fake(), fake()];
  const run = htmlGroup => { for (const g of groups) new Function('g', 'htmlGroup', body)(g, htmlGroup); };
  run(groups[0]);
  run(groups[2]);
  assert.deepEqual(groups.map(g => g.set.has('drill-expanded')), [false, false, true]);
  assert.deepEqual(groups.map(g => g.set.has('drill-faded')), [true, true, false]);
  assert.deepEqual(groups.map(g => g.attrs.has('aria-expanded')), [false, false, true]);
});

// ---- 2. the health list panels -------------------------------------------------------------------------------------------

test('part 5 item 2: with no website, no panel offers Check again or a recheck line', () => {
  const grade = { id: 'g1', input: { ...INPUT, website: '' }, results: [] };
  const model = healthModel(grade, { score: null, found: {} });
  const html = healthMapHtml(model, { full: true, runNew: t => `<a href="/grade">${t}</a>`, gradeId: 'g1', noRecheck: true });
  assert.ok(html.includes('class="health-drill-panel"'), 'panels are still there');
  assert.equal(html.includes('Check again'), false);
  assert.equal(html.includes('drill-recheck'), false);
  const withSite = healthMapHtml(healthModel({ ...grade, input: INPUT }, { score: null, found: {} }), { full: true, gradeId: 'g1' });
  assert.ok(withSite.includes('Check again'));
});

test('part 5 item 2: an old-report panel sentence is itself the link, never an unlinked "Run a new check"', () => {
  const model = healthModel({ id: 'g1', input: INPUT, results: [] }, { score: null, found: {} });
  const html = healthMapHtml(model, { full: true, runNew: t => `<a href="/grade?from=g1">${t}</a>` });
  assert.equal(/run a new check/i.test(html.replace(/<a [^>]*>[^<]*<\/a>/g, '')), false);
  assert.ok(html.includes('>Run a new check</a> to see them.'));
});

test('part 5 item 2: the first reduced-motion block after the health map stops dots and the orb and keeps the panel rule', async () => {
  const css = await fs.readFile(path.join(ROOT, 'public/css/style.css'), 'utf8');
  const block = css.slice(css.indexOf('/* ---- The health map on the report'));
  const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(block)?.[1] ?? '';
  assert.match(reduced, /\.interact-panel \{ animation: none; \}/);
  assert.match(reduced, /\.health-flow \{ animation: none; display: none; \}/);
  assert.match(reduced, /\.health-orb-host \{ display: none; \}/);
});

// ---- 3. Halloween words --------------------------------------------------------------------------------------------------

test('part 5 item 3: the 404 page has the heading, the grave line and the link', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fap-judge5-'));
  for (const name of ['listings.json', 'categories.json']) await fs.copyFile(path.join(ROOT, 'data', name), path.join(dir, name));
  const app = createApp({ dataDir: dir, config: { baseUrl: 'http://example.test', graderSecret: 'test-secret', demoMode: false } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  cleanups.push(async () => {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/no-such-page`);
  const html = await res.text();
  assert.equal(res.status, 404);
  assert.ok(html.includes('<h1>Page not found</h1><p>This page is still in the grave.</p>'));
  assert.ok(html.includes('<a href="/">Back to the directory</a>'));
});

test('part 5 item 3: the photo page has the phone book line; the draft page does not', () => {
  const line = 'Bring an old phone book ad back to life. Snap a photo and we&#39;ll fill in a draft.';
  assert.ok(uploadPage({ photoEnabled: true }).includes(line));
  const draft = { id: 'd1', fields: {}, missingFields: [] };
  assert.equal(reviewPage(draft, [{ slug: 'plumbers', label: 'Plumbers' }]).includes('Bring an old phone book ad'), false);
});
