/**
 * high-tech-look Step 1, through the whole check: the new signals are worked out once, saved with the Grade, read
 * again on a recheck without a second paid lookup, never change the score, and never stop the report. The network is
 * always fake: the safe fetcher serves a made-up site, and the Google and Bing lookups are fakes.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from '../server/app.js';
import { createAiBudget } from '../server/lib/ai-budget.js';
import { reportPage, HEALTH_ORB_SCRIPT, HEALTH_SCAN_SCRIPT } from '../server/lib/grade-html.js';
import { csvDate } from '../server/lib/agency-report.js';

const NOW = Date.UTC(2026, 10, 24, 18, 0, 0);
const REPO_DATA = fileURLToPath(new URL('../data/', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const INPUT = { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', service: 'plumbers', website: 'https://zephyr.example/' };

const HOME = `<!doctype html><html><head><title>Zephyr Plumbing | Plumbers in Nashville, TN</title></head><body>
<h1>Zephyr Plumbing</h1>
<p>We are plumbers serving Nashville. Call (615) 555-0142. ${'We fix pipes and drains. '.repeat(15)}</p>
<h2>How much does a drain cleaning cost?</h2><p>It depends.</p><h2>Do you work on weekends?</h2><p>Yes.</p>
<a href="/plumbing-repair">Plumbing repair</a> <a href="/water-heater-plumbing">Water heater plumbing</a>
<a href="https://www.facebook.com/ZephyrPlumbing">Facebook</a> <a href="tel:+16155550142">Call now</a>
</body></html>`;
const SITEMAP = '<?xml version="1.0"?><urlset><url><loc>https://zephyr.example/</loc><lastmod>2026-10-01</lastmod></url></urlset>';
const NOT_NAMED = '1. Other Co\n2. Another Co';

const cleanups = [];
after(async () => {
  for (const fn of cleanups.reverse()) await fn();
});

/** A made-up website: `routes` maps a path to { status, text }; anything else is a 404. Every request is recorded. */
function fakeSite(routes) {
  const fetcher = {
    calls: [],
    async fetchText(url) {
      fetcher.calls.push(url);
      const u = new URL(url);
      const route = routes[u.pathname];
      if (typeof route === 'function') return route(url);
      if (!route) return { status: 404, text: 'Not found', contentType: 'text/plain', finalUrl: url };
      return { status: route.status ?? 200, text: route.text ?? '', contentType: route.contentType ?? 'text/html', finalUrl: url };
    },
  };
  return fetcher;
}

const defaultRoutes = (extra = {}) => ({
  '/': { text: HOME },
  '/robots.txt': { text: 'User-agent: *\nAllow: /\nSitemap: https://zephyr.example/sitemap-main.xml', contentType: 'text/plain' },
  '/sitemap-main.xml': { text: SITEMAP, contentType: 'application/xml' },
  ...extra,
});

/** A fake Google or Bing client that records every call. */
function fakeLookup(name, reply) {
  const client = {
    name,
    calls: [],
    async lookup(query) {
      client.calls.push(query);
      return typeof reply === 'function' ? reply(query) : reply;
    },
  };
  return client;
}

const GOOGLE_FOUND = {
  status: 'found',
  place: {
    name: 'Zephyr Plumbing LLC', address: '12 Main St, Nashville, TN 37203, USA', phone: '(615) 555-0142',
    website: 'https://zephyr.example/', hasHours: true, hoursByDay: {}, businessStatus: 'OPERATIONAL',
    primaryType: 'plumber', rating: 4.6, ratingCount: 133, newestReviewAt: new Date(NOW - 20 * 86400000).toISOString(),
  },
};
const BING_FOUND = {
  status: 'found',
  place: { name: 'Zephyr Plumbing', phone: '+1 615-555-0142', address: '12 Main Street, Nashville, TN 37203', website: 'https://zephyr.example' },
};

async function startEnv({ site, places = null, bing = null, gradeLimit = 100000, published, dir: reuseDir, at = NOW } = {}) {
  // `dir` reuses another env's data folder: a restart of the same site (what was in memory is gone).
  const dir = reuseDir ?? await fs.mkdtemp(path.join(os.tmpdir(), 'fap-signals-'));
  if (!reuseDir) {
    for (const name of ['listings.json', 'categories.json']) {
      await fs.copyFile(path.join(REPO_DATA, name), path.join(dir, name));
    }
  }
  if (published) await fs.writeFile(path.join(dir, 'published.json'), JSON.stringify(published));
  const clock = { t: at, now() { return this.t; } };
  const aiBudget = createAiBudget({ clock, limit: 100000, gradeLimit });
  const claude = { name: 'anthropic', calls: 0, async ask() { claude.calls += 1; return { answer: NOT_NAMED, provider: 'anthropic', model: 'stub', webSearch: true }; } };
  let n = 0;
  const app = createApp({
    dataDir: dir,
    clock,
    aiBudget,
    assistantProvider: claude,
    extraAssistants: [],
    nameChecker: null,
    placesLookup: places,
    bingLookup: bing,
    safeFetcher: site,
    graderTiming: { sleep: async () => {} },
    newGradeId: () => `sg${String(++n).padStart(20, '0')}`,
    config: {
      baseUrl: 'http://example.test', graderLeadGate: false, graderSecret: 'test-secret', adminToken: 'signals-token',
      gradeAiCallsPerDay: 100000, gradeMainAsks: 1, demoMode: false,
    },
  });
  cleanups.push(async () => {
    await aiBudget.flush?.();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
  });
  return { ctx: app.locals.ctx, claude, aiBudget, clock, dir, app };
}

/** Recheck a Grade and wait until it is done. */
async function recheckDone(env, id) {
  const before = (await env.ctx.grader.get(id)).recheckedAt ?? null;
  assert.deepEqual(await env.ctx.grader.recheck(id), { started: true });
  return until(async () => {
    const x = await env.ctx.grader.get(id);
    return x.recheckedAt && x.recheckedAt !== before && !x.recheckRunning ? x : null;
  }, 'the recheck');
}

async function until(fn, what) {
  for (let i = 0; i < 600; i += 1) {
    const value = await fn();
    if (value) return value;
    await sleep(10);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function check(env, input = INPUT) {
  const id = await env.ctx.grader.start(input);
  return until(async () => {
    const g = await env.ctx.grader.get(id);
    return g && g.status !== 'running' ? g : null;
  }, 'the check');
}

test('the signals are saved with the Grade: one Google lookup, one Bing search, and the sitemap named in robots.txt', async () => {
  const site = fakeSite(defaultRoutes());
  const places = fakeLookup('places', GOOGLE_FOUND);
  const bing = fakeLookup('bing', BING_FOUND);
  const env = await startEnv({ site, places, bing });
  const g = await check(env);
  assert.equal(g.status, 'done');
  assert.equal(places.calls.length, 1, 'one Google lookup');
  assert.equal(bing.calls.length, 1, 'one Bing search');
  assert.deepEqual(places.calls[0], { name: 'Zephyr Plumbing', city: 'Nashville', state: 'TN', website: 'https://zephyr.example/' });
  // The sitemap: the address in robots.txt, asked for once, and /sitemap.xml not asked for.
  assert.equal(site.calls.filter(u => u.endsWith('/sitemap-main.xml')).length, 1);
  assert.equal(site.calls.some(u => u.endsWith('/sitemap.xml')), false);
  // What was saved: the signals and when the lookups were made, never the lookup results themselves (S5).
  assert.equal('profiles' in g, false);
  assert.equal(g.profilesAt, new Date(NOW).toISOString());
  assert.equal(g.signals.version, 1);
  assert.equal(g.signals.website.sitemap.label, 'Found');
  assert.equal(g.signals.website.answersQuestions.status, 'good');
  assert.equal(g.signals.google.found.label, 'Found on Google');
  assert.equal(g.signals.google.reviewCount.status, 'good');
  assert.equal(g.signals.google.phoneMatch.status, 'good');
  assert.equal(g.signals.bing.found.status, 'good');
  assert.equal(g.signals.links.facebook.status, 'good');
  assert.equal(g.signals.links.yelp.status, 'partly');
  assert.equal(g.signals.listing.listed.label, 'Not listed yet');
  // Each lookup is one paid call, counted with the AI question (1 here): 3 in all.
  assert.equal(env.aiBudget.usage({ kind: 'grade' }).used, 3);
  // Saved and read back the same.
  const again = await env.ctx.grader.get(g.id);
  assert.deepEqual(again.signals, g.signals);
});

test('with no Sitemap line in robots.txt, /sitemap.xml is asked for once', async () => {
  const site = fakeSite(defaultRoutes({
    '/robots.txt': { text: 'User-agent: *\nAllow: /', contentType: 'text/plain' },
    '/sitemap.xml': { text: SITEMAP, contentType: 'application/xml' },
  }));
  const g = await check(await startEnv({ site }));
  assert.equal(site.calls.filter(u => u.endsWith('/sitemap.xml')).length, 1);
  assert.equal(g.signals.website.sitemap.status, 'good');
  assert.equal(g.status, 'done');
});

test('a site with no sitemap says Not found; a site that blocks the request says Not checked; the report is still made', async () => {
  const none = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/robots.txt': { text: 'User-agent: *\nAllow: /', contentType: 'text/plain' } })) }));
  assert.equal(none.status, 'done');
  assert.equal(none.signals.website.sitemap.status, 'missing');
  assert.equal(none.signals.website.sitemap.label, 'Not found');
  const blocked = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/sitemap-main.xml': { status: 403, text: 'no' } })) }));
  assert.equal(blocked.status, 'done');
  assert.equal(blocked.signals.website.sitemap.status, 'not_checked');
  const down = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/sitemap-main.xml': () => { throw Object.assign(new Error('x'), { code: 'timeout' }); } })) }));
  assert.equal(down.signals.website.sitemap.status, 'not_checked');
  assert.equal(down.status, 'done');
});

test('the signals never change the score or the Checks: the same site with and without lookups and a sitemap', async () => {
  const withEverything = await check(await startEnv({ site: fakeSite(defaultRoutes()), places: fakeLookup('places', GOOGLE_FOUND), bing: fakeLookup('bing', BING_FOUND) }));
  const bare = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/robots.txt': { text: 'User-agent: *\nAllow: /', contentType: 'text/plain' }, '/sitemap-main.xml': { status: 404, text: '' } })) }));
  assert.deepEqual(withEverything.results, bare.results);
  assert.deepEqual(withEverything.score, bare.score);
  assert.equal(withEverything.results.length, bare.results.length);
  assert.notDeepEqual(withEverything.signals, bare.signals, 'the signals themselves differ');
});

test('without keys (no lookups) every Google and Bing signal is Not checked, and the check is the same otherwise', async () => {
  const g = await check(await startEnv({ site: fakeSite(defaultRoutes()) }));
  assert.equal('profiles' in g, false);
  for (const [id, s] of Object.entries(g.signals.google)) assert.equal(s.status, 'not_checked', id);
  for (const [id, s] of Object.entries(g.signals.bing)) assert.equal(s.status, 'not_checked', id);
  assert.equal(g.signals.google.found.reason, "We didn't check Google this time.");
});

test('a lookup that fails or throws never stops the report, and nothing about it is red', async () => {
  const places = fakeLookup('places', () => { throw new Error('boom: secret details'); });
  const bing = fakeLookup('bing', { status: 'error', reason: "We couldn't reach Bing this time." });
  const g = await check(await startEnv({ site: fakeSite(defaultRoutes()), places, bing }));
  assert.equal(g.status, 'done');
  assert.equal('profiles' in g, false);
  assert.equal(g.signals.google.found.reason, "We couldn't reach Google this time.", 'R13: says which lookup');
  assert.equal(JSON.stringify(g).includes('secret details'), false, 'no raw error text is saved');
  for (const [id, s] of Object.entries(g.signals.google)) assert.equal(s.status, 'not_checked', id);
  assert.equal(g.signals.bing.found.reason, "We couldn't reach Bing this time.");
  assert.ok(Number.isInteger(g.score.score), 'the score is still worked out');
});

test('the lookups never use the day\'s last calls: with 12 left they are skipped and the AI question is still asked', async () => {
  const places = fakeLookup('places', GOOGLE_FOUND);
  const bing = fakeLookup('bing', BING_FOUND);
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places, bing, gradeLimit: 12 });
  const g = await check(env);
  assert.equal(places.calls.length, 0);
  assert.equal(bing.calls.length, 0);
  assert.equal(g.signals.google.found.status, 'not_checked');
  // S14: only the reserve held them back, so the reason says that, not that the limit was reached.
  // R2: the reserve is kept for the AI questions, which is true during a new check.
  assert.equal(g.signals.google.found.reason, 'Many checks ran today, so we skipped this to leave room for the AI test. Try again tomorrow.');
  assert.equal(g.signals.bing.found.reason, 'Many checks ran today, so we skipped this to leave room for the AI test. Try again tomorrow.');
  assert.equal(env.claude.calls, 1, 'the AI question was asked');
  assert.equal(g.ai.length, 1);
});

test('a recheck reads the website again and reuses the saved lookups: no second Google or Bing call', async () => {
  const site = fakeSite(defaultRoutes());
  const places = fakeLookup('places', GOOGLE_FOUND);
  const bing = fakeLookup('bing', BING_FOUND);
  const env = await startEnv({ site, places, bing });
  const g = await check(env);
  const before = env.aiBudget.usage({ kind: 'grade' }).used;
  const sitemapAsks = site.calls.filter(u => u.endsWith('/sitemap-main.xml')).length;
  assert.deepEqual(await env.ctx.grader.recheck(g.id), { started: true });
  const after = await until(async () => {
    const x = await env.ctx.grader.get(g.id);
    return x.recheckedAt && !x.recheckRunning ? x : null;
  }, 'the recheck');
  assert.equal(places.calls.length, 1);
  assert.equal(bing.calls.length, 1);
  assert.equal(env.aiBudget.usage({ kind: 'grade' }).used, before, 'no new paid call');
  assert.equal(site.calls.filter(u => u.endsWith('/sitemap-main.xml')).length, sitemapAsks + 1, 'the website is read again');
  assert.equal(after.signals.google.found.status, 'good');
  assert.equal('profiles' in after, false, 'the lookup results are still not saved');
  assert.equal(after.profilesAt, g.profilesAt);
});

test('S5: the saved Grade holds no Google or Bing details; only the signals and the lookup time', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places: fakeLookup('places', GOOGLE_FOUND), bing: fakeLookup('bing', BING_FOUND) });
  const g = await check(env);
  const file = await fs.readFile(path.join(env.dir, 'grades.json'), 'utf8');
  // Google's own wording of the name and address, and its rating count, appear nowhere in the saved file.
  for (const raw of ['Zephyr Plumbing LLC', '12 Main St, Nashville, TN 37203, USA', '"ratingCount"', '"businessStatus"', '"primaryType"']) {
    assert.equal(file.includes(raw), false, raw);
  }
  assert.equal(g.signals.google.found.status, 'good');
});

test('S5: a recheck more than 30 days later makes no lookup and says to run a new check', async () => {
  const places = fakeLookup('places', GOOGLE_FOUND);
  const bing = fakeLookup('bing', BING_FOUND);
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places, bing });
  const g = await check(env);
  // Exactly 30 days later the kept lookups are still used.
  env.clock.t = NOW + 30 * 86400000;
  const within = await recheckDone(env, g.id);
  assert.equal(within.signals.google.found.status, 'good');
  // A day later they are too old.
  env.clock.t = NOW + 31 * 86400000;
  const late = await recheckDone(env, g.id);
  assert.equal(places.calls.length, 1, 'no new Google lookup');
  assert.equal(bing.calls.length, 1, 'no new Bing search');
  for (const [id, s] of Object.entries(late.signals.google)) {
    assert.equal(s.status, 'not_checked', id);
    assert.equal(s.reason, 'Run a new check to look on Google again.', id);
  }
  for (const [id, s] of Object.entries(late.signals.bing)) {
    assert.equal(s.status, 'not_checked', id);
    assert.equal(s.reason, 'Run a new check to look on Bing again.', id);
  }
  // The website signals are still read again.
  assert.equal(late.signals.website.sitemap.status, 'good');
});

test('S5: after a restart nothing of the lookups is left, so a recheck says to run a new check', async () => {
  const places = fakeLookup('places', GOOGLE_FOUND);
  const first = await startEnv({ site: fakeSite(defaultRoutes()), places });
  const g = await check(first);
  await first.aiBudget.flush?.();
  const restarted = await startEnv({ site: fakeSite(defaultRoutes()), places, dir: first.dir });
  const after = await recheckDone(restarted, g.id);
  assert.equal(places.calls.length, 1);
  assert.equal(after.signals.google.phoneMatch.reason, 'Run a new check to look on Google again.');
});

test('S5 and S14: a Grade from before the lookups existed, or one saved with raw lookups, is cleaned and read right', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()) });
  const g = await check(env);
  // Make two Grades by hand: one from before this step (no lookup time), one saved by the first build (raw lookups).
  const file = path.join(env.dir, 'grades.json');
  const list = JSON.parse(await fs.readFile(file, 'utf8'));
  const base = list.find(x => x.id === g.id);
  const old = { ...structuredClone(base), id: 'sgold00000000000000001' };
  delete old.profilesAt;
  delete old.signals;
  const raw = { ...structuredClone(base), id: 'sgraw00000000000000001', profiles: GOOGLE_FOUND };
  delete raw.profilesAt;
  await fs.writeFile(file, JSON.stringify([...list, old, raw]));
  // The restarted site has both lookups on (T6: with a lookup off, the reason says it is off instead).
  const restarted = await startEnv({
    site: fakeSite(defaultRoutes()), dir: env.dir, places: fakeLookup('places', GOOGLE_FOUND), bing: fakeLookup('bing', BING_FOUND),
  });
  const oldAfter = await recheckDone(restarted, old.id);
  assert.equal(oldAfter.signals.google.found.reason, 'This report was made before this check existed. Run a new check to see it.');
  assert.equal(oldAfter.signals.bing.found.reason, 'This report was made before this check existed. Run a new check to see it.');
  // The raw lookups saved by the first build are removed from every Grade, and their time is kept.
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  const rawAfter = saved.find(x => x.id === raw.id);
  assert.equal('profiles' in rawAfter, false);
  assert.equal(rawAfter.profilesAt, raw.finishedAt);
  assert.equal(JSON.stringify(saved).includes('Zephyr Plumbing LLC'), false);
  const rawRecheck = await recheckDone(restarted, raw.id);
  assert.equal(rawRecheck.signals.google.found.reason, 'Run a new check to look on Google again.');
});

test('Step 2: the report shows the health map under the score, with the report\'s own score and the same statuses', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places: fakeLookup('places', GOOGLE_FOUND), bing: fakeLookup('bing', BING_FOUND) });
  const g = await check(env);
  const html = reportPage(g, { leadGate: false });
  const score = /<span class="num">(\d+)<\/span>/.exec(html)?.[1];
  assert.ok(score, 'the report has a score');
  assert.equal(Number(score), g.score.score, 'the score is the stored one: the map changes nothing');
  // H1: the same number, in the score's own form.
  assert.ok(html.includes(`class="health-orb-score" data-score="${score}">Score ${score}/100</text>`), 'the orb shows the same number');
  // Order: the heading, then the health map, then "What AI says".
  assert.ok(html.indexOf('<h1>Zephyr Plumbing</h1>') < html.indexOf('<section class="health"'));
  assert.ok(html.indexOf('<section class="health"') < html.indexOf('<h2>What AI says</h2>'));
  // The AI answers node reads the report's own answers: the stub named other businesses only.
  assert.match(html, /<span class="health-group-name">AI answers:<\/span> <span class="health-status">Needs work<\/span>/);
  assert.match(html, /<strong class="health-row-name">Answer 1 \(Claude\):<\/strong> <span class="health-status">Didn(?:'|&#39;|&#x27;)t name you<\/span>/);
  assert.match(html, /<strong class="health-row-name">On Google:<\/strong> <span class="health-status">Yes<\/span>/);
  assert.match(html, /<strong class="health-row-name">Facebook:<\/strong> <span class="health-status">Linked<\/span>/);
  // J1, J2: the listing card and the rows use the same facts. The page shows the phone, so the card has it.
  assert.match(html, /<span class="phone">[^<]*555-0142<\/span>/);
  assert.equal(html.includes('Add your phone number'), false);
  assert.match(html, /<strong class="health-row-name">Tap-to-call phone number:<\/strong> <span class="health-status">Good<\/span>/);
  // The question that was asked is shown (J3).
  assert.match(html, /<p class="grade-question">The question we asked: Who are the best [^<]*Nashville, TN\?[^<]*<\/p>/);
  // Decoration only, after the content; the page keeps its noindex and title.
  assert.match(html, /<div class="health-map" id="health-map" aria-hidden="true">/);
  // A module script, so it runs only after the page is read (deferred).
  assert.ok(html.includes(`<script type="module" src="${HEALTH_ORB_SCRIPT}"></script>`));
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<title>AI Visibility Check for Zephyr Plumbing/);
  // The orb script file is there and is small.
  const js = await fs.readFile(fileURLToPath(new URL(`../public${HEALTH_ORB_SCRIPT}`, import.meta.url)), 'utf8');
  assert.ok(js.length > 0 && js.length < 12000);
});

test('J1, J2 (sparse page): the card says "Add your ..." only for what was really not found, and the rows agree', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()) });
  const g = await check(env);
  // A page whose tap-to-call link and address passed the Checks, but whose number and address could not be read.
  const sparse = structuredClone(g);
  sparse.found = { ...sparse.found, phone: '', address: '', hours: [] };
  sparse.results = sparse.results.map(r => (['tap-to-call', 'address-shown'].includes(r.id) ? { ...r, result: 'pass' } : r));
  const html = reportPage(sparse, { leadGate: false });
  assert.ok(html.includes("Add your phone number (we saw a tap-to-call link but couldn&#39;t read the number)")
    || html.includes("Add your phone number (we saw a tap-to-call link but couldn't read the number)"));
  assert.ok(/Add your street address \(we saw one on your website but couldn(?:'|&#39;|&#x27;)t copy it\)/.test(html));
  assert.match(html, /<strong class="health-row-name">Tap-to-call phone number:<\/strong> <span class="health-status">Found a link, but not the number<\/span>/);
  assert.match(html, /<strong class="health-row-name">Street address on the home page:<\/strong> <span class="health-status">Found, but not on one line<\/span>/);
  // Nothing found and nothing passed: plain "Add your ..." and red rows, never a contradiction.
  const none = structuredClone(sparse);
  none.results = none.results.map(r => (['tap-to-call', 'address-shown'].includes(r.id) ? { ...r, result: 'fail' } : r));
  const plain = reportPage(none, { leadGate: false });
  assert.ok(plain.includes('Add your phone number<') || plain.includes('Add your phone number</'));
  assert.equal(plain.includes('we saw a tap-to-call link'), false);
  assert.match(plain, /<strong class="health-row-name">Tap-to-call phone number:<\/strong> <span class="health-status">Needs work<\/span>/);
});

test('Step 2: the locked report shows the map and the statuses without the fixes; the full report adds the fixes', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places: fakeLookup('places', GOOGLE_FOUND), bing: fakeLookup('bing', { status: 'not_found' }) });
  const g = await check(env);
  const locked = reportPage(g, { leadGate: true, unlocked: false });
  const full = reportPage(g, { leadGate: true, unlocked: true });
  const section = html => /<section class="health"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
  assert.ok(section(locked).includes('Not on Bing Maps yet'));
  assert.equal(section(locked).includes('<strong>Fix:</strong>'), false);
  assert.ok(section(full).includes('<strong>Fix:</strong>'));
  // The same score either way.
  assert.equal(/<span class="num">(\d+)<\/span>/.exec(locked)?.[1], /<span class="num">(\d+)<\/span>/.exec(full)?.[1]);
});

test('Step 2: a report saved before the signals still shows the map, every new row Not checked, and the same score', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()) });
  const g = await check(env);
  const old = structuredClone(g);
  delete old.signals;
  delete old.profilesAt;
  const a = reportPage(g, { leadGate: false });
  const b = reportPage(old, { leadGate: false });
  assert.equal(/<span class="num">(\d+)<\/span>/.exec(a)?.[1], /<span class="num">(\d+)<\/span>/.exec(b)?.[1]);
  // V10: the rows say it short; one note says it with the report's own link (V244: every mention of it is a link).
  assert.match(b, /<strong class="health-row-name">Page list for search engines \(sitemap\):<\/strong> <span class="health-status">Not checked<\/span> <span class="health-why">Made before this check existed\.<\/span>/);
  assert.match(b, /<p class="health-note health-old">This report was made before these checks existed\. <a [^>]*>Run a new check<\/a> to see them\.<\/p>/);
  const healthSection = /<section class="health"[\s\S]*?<\/section>/.exec(b)?.[0] ?? '';
  assert.equal(/run a new check/i.test(healthSection.replace(/<a [^>]*>[^<]*<\/a>/g, '')), false);
  // Every section of the report is still there (nothing moved behind JavaScript).
  for (const heading of ['What AI says', 'Score by area', 'Health of your setup']) assert.ok(b.includes(heading), heading);
});

test('Requirement 12: the certificate date from the home page request is read, and the score does not change', async () => {
  const home = validTo => url => ({ status: 200, text: HOME, contentType: 'text/html', finalUrl: url, certValidTo: validTo });
  const soon = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/': home(new Date(NOW + 5 * 86400000).toISOString()) })) }));
  const fine = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/': home(new Date(NOW + 200 * 86400000).toISOString()) })) }));
  assert.equal(soon.signals.website.certificate.label, 'Expires in 5 days');
  assert.equal(soon.signals.website.certificate.status, 'partly');
  assert.equal(fine.signals.website.certificate.status, 'good');
  assert.equal(fine.signals.website.addressWorks.status, 'good');
  assert.deepEqual(soon.results, fine.results, 'the Checks are the same');
  assert.deepEqual(soon.score, fine.score, 'the score is the same');
  // A site that does not answer: Not checked, never red.
  const down = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/': () => { throw Object.assign(new Error('x'), { code: 'timeout' }); } })) }));
  assert.equal(down.signals.website.addressWorks.status, 'not_checked');
  // The rows are in the report, under "Website basics" (batch 5 K9).
  const html = reportPage(soon, { leadGate: false });
  assert.match(html, /<h4 class="health-cluster">Website basics<\/h4>/);
  assert.match(html, /<strong class="health-row-name">Security certificate:<\/strong> <span class="health-status">Expires in 5 days<\/span>/);
  assert.ok(html.includes(`<script type="module" src="${HEALTH_SCAN_SCRIPT}"></script>`), 'the scan script is loaded (2.10)');
});

test('Requirement 13: the full report has share of voice, evidence and downloads; "Prepared by" is saved and printed', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()) });
  const g = await check(env);
  const server = env.app.listen(0, '127.0.0.1');
  cleanups.push(() => new Promise(r => server.close(r)));
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const report = await (await fetch(`${base}/grade/${g.id}`)).text();
  // Final read item 21: the heading carries the jump link's id.
  assert.match(report, /<h2 id="who-ai-named">Who AI named, across 1 answer<\/h2>/);
  // Batch 6 fix B item 6: with one answer a plain sentence, not a "0 of 1" table.
  assert.match(report, /<p class="grade-voice-summary">The one answer didn(?:'|&#39;)t name you[^<]*\.<\/p>/);
  assert.equal(/<section class="grade-voice">[\s\S]*?<table/.test(report.split('<section class="grade-sites">')[0]), false);
  // Batch 6 item 6: the reviewers' wording. Final read item 35: the date only, with no time and no time zone letters.
  assert.match(report, /<p class="hint grade-evidence">Evidence: Claude stub, [A-Z][a-z]{2} \d{1,2}, \d{4}, live web search on\.<\/p>/);
  assert.ok(report.includes(`href="/grade/${g.id}/print">Print or save as PDF</a>`), 'K18');
  assert.ok(report.includes(`href="/grade/${g.id}/data.csv">Download data (CSV)</a>`));
  assert.ok(report.includes("<p>These answers didn't list their sources.</p>"));
  // The locked report has none of these.
  const locked = reportPage(g, { leadGate: true, unlocked: false });
  assert.equal(locked.includes('Print or save as PDF'), false);
  assert.equal(locked.includes('Who AI named'), false);

  const saved = await fetch(`${base}/grade/${g.id}/prepared-by`, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ preparedBy: `<b>Acme</b> Agency ${'x'.repeat(80)}` }),
  });
  assert.equal(saved.status, 303);
  const stored = await env.ctx.grader.get(g.id);
  assert.equal(stored.preparedBy, `bAcme/b Agency ${'x'.repeat(80)}`.slice(0, 60));
  assert.ok(Array.from(stored.preparedBy).length <= 60);

  const print = await fetch(`${base}/grade/${g.id}/print`);
  assert.equal(print.status, 200);
  assert.match(print.headers.get('x-robots-tag') ?? '', /noindex/);
  const printText = await print.text();
  // Batch 6 item 2: "Prepared by" is the title box's kicker.
  assert.ok(printText.includes(`<span class="grade-eyebrow-sub grade-prepared-by">Prepared by ${stored.preparedBy}</span>`));
  assert.equal(printText.includes('<b>Acme'), false);

  const csv = await fetch(`${base}/grade/${g.id}/data.csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type') ?? '', /^text\/csv/);
  assert.match(csv.headers.get('content-disposition') ?? '', /attachment; filename="ai-visibility-check-/);
  const lines = (await csv.text()).split('\r\n');
  // Batch 5 K17: the header row comes first; "Prepared by" and the report's own facts are columns on every row.
  assert.ok(lines[0].startsWith('business,website,city,state,check_date,score,prepared_by,section,group,item,status,'));
  // Batch 6 item 7b: the check date in Central time, no seconds.
  assert.ok(lines[1].startsWith(`Zephyr Plumbing,https://zephyr.example/,Nashville,TN,${csvDate(g.finishedAt)},${g.score.score},${stored.preparedBy},`));
  assert.ok(lines.some(l => /,answer,,,,,,,Claude,stub,yes,"[^"]*",no,/.test(l)));
  assert.ok(lines.some(l => l.includes(',check,')), 'one row per scored check');
  assert.ok(lines.some(l => l.includes(',named,,Zephyr Plumbing,you,')), 'the checked business is a named row');
});

test('U4: lookups older than 30 days are dropped from memory when new ones are kept, even without a recheck', async () => {
  const places = fakeLookup('places', GOOGLE_FOUND);
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places });
  const a = await check(env);
  // 31 days later another check keeps its own lookups; the first Grade's are past 30 days and are dropped then.
  env.clock.t = NOW + 31 * 86400000;
  await check(env, { ...INPUT, name: 'Another Plumbing Co' });
  // Move the clock back inside the 30 days: had the old entry stayed in memory, this recheck would reuse it.
  env.clock.t = NOW + 86400000;
  const after = await recheckDone(env, a.id);
  assert.equal(after.signals.google.found.reason, 'Run a new check to look on Google again.', 'the old lookups were gone');
  assert.equal(places.calls.length, 2, 'no lookup on the recheck');
});

test('T3: no value read from Google or Bing reaches grades.json, also on mismatches and after a recheck', async () => {
  const google = {
    status: 'found',
    place: {
      ...GOOGLE_FOUND.place, phone: '(615) 555-0199', address: '14 Main St, Nashville, TN 37203, USA',
      name: 'Zephyr Plumbing and Heating Co', rating: 3.9, ratingCount: 7, newestReviewAt: '2026-01-02T03:04:05.000Z',
      hoursByDay: { monday: { opens: '09:00', closes: '17:00' } },
    },
  };
  const bingMismatch = { status: 'found', place: { name: 'Zephyr Plumbing', phone: '+1 615-555-0177', address: '77 Oak Ave, Nashville, TN 37203', website: '' } };
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places: fakeLookup('places', google), bing: fakeLookup('bing', bingMismatch) });
  const g = await check(env);
  assert.equal(g.signals.google.phoneMatch.status, 'missing', 'the mismatch is still shown');
  assert.equal(g.signals.google.rating.status, 'partly');
  const raws = ['555-0199', '14 Main St', 'Zephyr Plumbing and Heating', '2026-01-02T03:04:05', '555-0177', '77 Oak Ave'];
  const assertClean = async when => {
    const file = await fs.readFile(path.join(env.dir, 'grades.json'), 'utf8');
    for (const raw of raws) assert.equal(file.includes(raw), false, `${when}: ${raw}`);
    const saved = JSON.parse(file).find(x => x.id === g.id);
    for (const group of ['google', 'bing']) {
      for (const [id, entry] of Object.entries(saved.signals[group])) {
        for (const key of ['google', 'bing', 'rating', 'count', 'newest']) assert.equal(key in entry, false, `${when}: ${group}.${id}.${key}`);
      }
    }
  };
  await assertClean('after the check');
  await recheckDone(env, g.id);
  await assertClean('after a recheck');
});

test('T3: signals saved with Google values before this fix are cleaned the first time a check runs', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()) });
  const g = await check(env);
  const file = path.join(env.dir, 'grades.json');
  const list = JSON.parse(await fs.readFile(file, 'utf8'));
  // A copy saved by the earlier build, with Google values in its signals; it is not rechecked itself.
  const dirty = { ...structuredClone(list.find(x => x.id === g.id)), id: 'sgdirty000000000000001' };
  dirty.signals.google.phoneMatch = { id: 'phoneMatch', status: 'missing', label: "Doesn't match", fix: 'x', website: '(615) 555-0142', google: '(615) 555-0199' };
  dirty.signals.google.rating = { id: 'rating', status: 'good', label: '4.3 or higher', rating: 4.6 };
  await fs.writeFile(file, JSON.stringify([...list, dirty]));
  const restarted = await startEnv({ site: fakeSite(defaultRoutes()), dir: env.dir });
  // The first recheck after the start cleans every Grade.
  await recheckDone(restarted, g.id);
  const saved = JSON.parse(await fs.readFile(file, 'utf8')).find(x => x.id === dirty.id);
  assert.equal('google' in saved.signals.google.phoneMatch, false);
  assert.equal(saved.signals.google.phoneMatch.website, '(615) 555-0142');
  assert.equal('rating' in saved.signals.google.rating, false);
});

test('T6: after a restart, a lookup with no key says it is off, not "run a new check"', async () => {
  const first = await startEnv({ site: fakeSite(defaultRoutes()), places: fakeLookup('places', GOOGLE_FOUND), bing: fakeLookup('bing', BING_FOUND) });
  const g = await check(first);
  // Restarted with Google still on and Bing switched off.
  const restarted = await startEnv({ site: fakeSite(defaultRoutes()), dir: first.dir, places: fakeLookup('places', GOOGLE_FOUND) });
  const after = await recheckDone(restarted, g.id);
  assert.equal(after.signals.google.found.reason, 'Run a new check to look on Google again.');
  assert.equal(after.signals.bing.found.reason, "We didn't check Bing this time.");
  assert.equal(after.signals.bing.details.reason, "We didn't check Bing this time.");
});

test('S6: each lookup\'s outcome is counted for the day (ok or error), with no key or body', async () => {
  const env = await startEnv({
    site: fakeSite(defaultRoutes()),
    places: fakeLookup('places', GOOGLE_FOUND),
    bing: fakeLookup('bing', { status: 'error', reason: "We couldn't reach Bing this time." }),
  });
  await check(env);
  await check(env, { ...INPUT, name: 'Zephyr Plumbing Two' });
  const notes = env.aiBudget.notes();
  assert.equal(notes.placesOk, 2);
  assert.equal(notes.placesError ?? 0, 0);
  assert.equal(notes.bingOk ?? 0, 0);
  assert.equal(notes.bingError, 2);
  const summary = env.ctx.gradeGuard.summary();
  assert.deepEqual(summary.lookups, { placesOk: 2, placesError: 0, bingOk: 0, bingError: 2 });
  // Not found and unsure are answers, so they count as ok; a lookup that is off or held back is not counted.
  const env2 = await startEnv({
    site: fakeSite(defaultRoutes()),
    places: fakeLookup('places', { status: 'not_found', reason: 'x' }),
    bing: fakeLookup('bing', { status: 'unsure', reason: 'x' }),
  });
  await check(env2);
  assert.deepEqual(env2.ctx.gradeGuard.summary().lookups, { placesOk: 1, placesError: 0, bingOk: 1, bingError: 0 });
  const off = await startEnv({ site: fakeSite(defaultRoutes()) });
  await check(off);
  assert.deepEqual(off.ctx.gradeGuard.summary().lookups, { placesOk: 0, placesError: 0, bingOk: 0, bingError: 0 });
});

test('S6: the admin page shows the lookup count line when a lookup is on, and not when none is', async () => {
  const env = await startEnv({ site: fakeSite(defaultRoutes()), places: fakeLookup('places', GOOGLE_FOUND), bing: fakeLookup('bing', BING_FOUND) });
  await check(env);
  const server = env.app.listen(0, '127.0.0.1');
  cleanups.push(() => new Promise(r => server.close(r)));
  await new Promise(r => server.once('listening', r));
  const page = await fetch(`http://127.0.0.1:${server.address().port}/admin/grades`, { headers: { authorization: 'Bearer signals-token', accept: 'text/html' } });
  assert.equal(page.status, 200);
  const text = await page.text();
  assert.ok(text.includes('Lookups today: Google 1 ok, 0 errors; Bing 1 ok, 0 errors.'), 'the line is shown');
  assert.equal(/AIza|subscription-key/i.test(text), false, 'no key');

  const none = await startEnv({ site: fakeSite(defaultRoutes()) });
  const server2 = none.app.listen(0, '127.0.0.1');
  cleanups.push(() => new Promise(r => server2.close(r)));
  await new Promise(r => server2.once('listening', r));
  const page2 = await fetch(`http://127.0.0.1:${server2.address().port}/admin/grades`, { headers: { authorization: 'Bearer signals-token', accept: 'text/html' } });
  assert.equal((await page2.text()).includes('Lookups today'), false);
});

test('a site that times out or blocks us gives gray website signals, and the lookups still work', async () => {
  const timeout = Object.assign(new Error('timed out'), { code: 'timeout' });
  const down = fakeSite({ '/': () => { throw timeout; }, '/robots.txt': () => { throw timeout; }, '/sitemap.xml': () => { throw timeout; } });
  const places = fakeLookup('places', GOOGLE_FOUND);
  const g = await check(await startEnv({ site: down, places }));
  assert.equal(g.status, 'done');
  for (const id of ['wordsInPage', 'saysWhatYouDo', 'saysWhereYouWork', 'answersQuestions', 'pagePerService']) {
    assert.equal(g.signals.website[id].status, 'not_checked', id);
  }
  assert.equal(g.signals.website.sitemap.status, 'not_checked');
  assert.equal(g.signals.google.found.status, 'good');
  assert.equal(g.signals.links.facebook.status, 'not_checked');
  const blocked = await check(await startEnv({ site: fakeSite({
    '/': { status: 403, text: 'Forbidden' }, '/robots.txt': { status: 403, text: '' }, '/sitemap.xml': { status: 403, text: '' },
  }) }));
  assert.equal(blocked.status, 'done');
  assert.equal(blocked.signals.website.saysWhatYouDo.status, 'not_checked');
  assert.equal(blocked.signals.website.sitemap.status, 'not_checked');
});

test('a business with no website still gets its Google signals; the website ones are Not checked', async () => {
  const places = fakeLookup('places', GOOGLE_FOUND);
  const g = await check(await startEnv({ site: fakeSite({}), places }), { ...INPUT, website: '' });
  assert.equal(g.status, 'done');
  assert.equal(places.calls.length, 1);
  assert.equal(places.calls[0].website, undefined);
  assert.equal(g.signals.google.found.status, 'good');
  assert.equal(g.signals.google.linksToWebsite.status, 'not_checked');
  assert.equal(g.signals.website.sitemap.reason, 'No website given.');
  assert.equal(g.signals.links.facebook.reason, 'No website given.');
});

test('a published listing of the business is found, with its Verified and Founding Member state', async () => {
  const listing = {
    id: 'zephyr-plumbing-nashville', name: 'Zephyr Plumbing', category: 'plumbers', phone: '(615) 555-0142',
    description: 'We fix pipes and drains.', city: 'Nashville', state: 'TN', services: ['Drain cleaning'],
    serviceArea: 'Nashville', hours: { monday: '8am-5pm' }, address: '12 Main Street, Nashville, TN 37203',
    website: 'https://zephyr.example/',
  };
  const g = await check(await startEnv({ site: fakeSite(defaultRoutes()), published: [listing] }));
  assert.equal(g.signals.listing.listed.status, 'good');
  assert.equal(g.signals.listing.listed.listingId, 'zephyr-plumbing-nashville');
  assert.equal(g.signals.listing.matchesWebsite.status, 'good');
  assert.equal(g.signals.listing.linksToWebsite.label, 'Linked');
  assert.equal(g.signals.listing.verified.label, 'Not verified yet');
  // Another business in the same city is not this one.
  const other = await check(await startEnv({ site: fakeSite(defaultRoutes()), published: [{ ...listing, name: 'Ridgeline Roofing' }] }));
  assert.equal(other.signals.listing.listed.label, 'Not listed yet');
});

// ---- judge fixes part 1, item 3: read the page the owner typed --------------------------------------------------------

import { printPage, reportCsvFor, fixPackTextFor } from '../server/lib/grade-html.js';

const NATIONAL = `<!doctype html><html><head><title>Mr Rooter | National plumbing brand</title></head><body>
<h1>Plumbers across America</h1><p>Call (404) 555-0199 to find a location. ${'We serve the whole country. '.repeat(15)}</p>
</body></html>`;
const LOCAL = `<!doctype html><html><head><title>Zephyr Plumbing | Plumbers in Nashville, TN</title></head><body>
<h1>Zephyr Plumbing of Nashville</h1><p>Zephyr Plumbing serves Nashville. Call (615) 555-0142. ${'We fix pipes and drains. '.repeat(15)}</p>
<a href="tel:+16155550142">Call now</a></body></html>`;
const ROOT = 'https://zephyr.example/';
const atLocal = website => ({ ...INPUT, website });

test('judge 3: a franchise location page is read for the page checks; the host files stay at the root', async () => {
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': { text: LOCAL } }));
  const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(g.status, 'done');
  assert.equal(site.calls[0], 'https://zephyr.example/nashville/', 'the typed page first');
  assert.equal(site.calls.includes(ROOT), false, 'the national home page is not read');
  assert.ok(site.calls.includes('https://zephyr.example/robots.txt'));
  assert.ok(site.calls.includes('https://zephyr.example/llms.txt'));
  assert.equal(g.found.phone, '(615) 555-0142', 'the local phone, never the national one');
  assert.equal(g.facts.title, 'Zephyr Plumbing | Plumbers in Nashville, TN');
  assert.equal(g.input.website, ROOT);
  assert.equal(g.input.websitePage, 'https://zephyr.example/nashville/');
  assert.equal(g.found.website, 'https://zephyr.example/nashville/', 'the stored website is the typed page');
});

test('judge 3: a typed page that is 404, not HTML, a redirect loop or a blocked redirect falls back to the home page', async () => {
  const cases = {
    '404': { status: 404, text: 'Not found', contentType: 'text/plain' },
    'not HTML': { text: '%PDF-1.4', contentType: 'application/pdf' },
    'redirect loop': () => { throw Object.assign(new Error('loop'), { code: 'too_many_redirects' }); },
    'private redirect': () => { throw Object.assign(new Error('private'), { code: 'blocked_address' }); },
  };
  for (const [name, route] of Object.entries(cases)) {
    const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': route }));
    const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
    assert.equal(g.status, 'done', name);
    assert.deepEqual(site.calls.slice(0, 2), ['https://zephyr.example/nashville/', ROOT], name);
    assert.equal(g.found.phone, '(404) 555-0199', `${name}: read exactly as before`);
  }
});

test('judge 3: the query and #part are dropped; a path over 300 characters reads the home page', async () => {
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': { text: LOCAL } }));
  const env = await startEnv({ site });
  const g = await check(env, atLocal('https://zephyr.example/nashville/?utm_source=x&id=7#hours'));
  assert.equal(site.calls[0], 'https://zephyr.example/nashville/');
  assert.equal(g.input.websitePage, 'https://zephyr.example/nashville/');
  const long = fakeSite(defaultRoutes({ '/': { text: NATIONAL } }));
  const g2 = await check(await startEnv({ site: long }), atLocal(`https://zephyr.example/${'a'.repeat(301)}/`));
  assert.equal(long.calls[0], ROOT);
  assert.equal('websitePage' in g2.input, false);
});

test('judge 3: hostile paths never change the host that is fetched', async () => {
  for (const typed of [
    'https://zephyr.example/a/../nashville/', 'https://zephyr.example//evil.example/', 'https://zephyr.example/\\evil.example/x',
    'https://zephyr.example/%2F%2Fevil.example', 'https://zephyr.example/..%2F..%2Fevil.example/', 'https://zephyr.example/@evil.example/',
  ]) {
    const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL } }));
    const g = await check(await startEnv({ site }), atLocal(typed));
    assert.equal(g.status, 'done', typed);
    for (const url of site.calls) assert.equal(new URL(url).host, 'zephyr.example', `${typed}: ${url}`);
  }
});

test('judge 3: two typed pages on one host are different websites for reusing answers', async () => {
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/a/': { text: LOCAL }, '/b/': { text: LOCAL } }));
  const env = await startEnv({ site });
  const a = await check(env, atLocal('https://zephyr.example/a/'));
  const b = await check(env, atLocal('https://zephyr.example/b/'));
  assert.notEqual(a.key, b.key);
  assert.equal(b.ai.some(x => x.reusedFrom), false, 'nothing carried over from /a/');
  const again = await check(env, atLocal('https://zephyr.example/a/'));
  assert.equal(again.key, a.key);
});

test('judge 3: the typed address is escaped wherever it is printed', async () => {
  const typed = "https://zephyr.example/o'neil&co/";
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, "/o'neil&co/": { text: LOCAL } }));
  const g = await check(await startEnv({ site }), atLocal(typed));
  assert.equal(site.calls[0], typed);
  // Judge fixes part 1b item 7: the escaped form IS printed (in the preview, in the business label, on the print page)
  // and the raw form never is, so a page that dropped the address could not pass.
  const escaped = 'https://zephyr.example/o&#39;neil&amp;co/';
  const report = reportPage(g, { leadGate: false });
  const print = printPage(g, {});
  for (const [name, html] of [['report', report], ['print', print]]) {
    assert.equal(html.includes("o'neil&co"), false, `${name}: never raw`);
    assert.ok(html.includes(`<p>Website: ${escaped}</p>`), `${name}: the preview shows the typed page, escaped`);
    assert.ok(html.includes(`&quot;url&quot;: &quot;${escaped}&quot;`), `${name}: the business label has it, escaped`);
  }
  // The fix pack is plain text: no HTML escaping in it (its facts hold the typed page as typed).
  const pack = fixPackTextFor(g);
  assert.equal(fixPackFacts(g).website, typed);
  assert.equal(pack.includes('&#39;'), false);
  assert.equal(pack.includes('&amp;'), false);
  // The CSV: the address as typed, in one cell; with a comma in it, the cell is quoted.
  assert.ok(reportCsvFor(g).includes(`,${typed},`), 'the CSV has the typed page in its own cell');
  const comma = "https://zephyr.example/o'neil&co,nashville/";
  const site2 = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, "/o'neil&co,nashville/": { text: LOCAL } }));
  const g2 = await check(await startEnv({ site: site2 }), atLocal(comma));
  assert.equal(g2.found.website, comma);
  const csv2 = reportCsvFor(g2);
  assert.ok(csv2.includes(`,"${comma}",`), 'the cell with a comma is quoted');
  assert.equal(csv2.includes(`,${comma},`), false, 'never left unquoted');
});

// ---- judge fixes part 1, item 7: an address from another city or state is never offered as the owner's -----------------

import { labelIsElsewhere } from '../server/lib/grader.js';
import { fixPackFacts } from '../server/lib/grade-html.js';

const FRANKLIN = { name: 'A Little Loving Care', city: 'Franklin', state: 'TN', service: 'bakery', website: 'https://bakery.example/' };
/** A bakery page whose business label is for `city`, `state`; `tel` adds a tap-to-call link. */
const bakeryPage = ({ city, state, tel = '' }) => `<!doctype html><html><head><title>A Little Loving Care | Bakery in Franklin, TN</title>
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org', '@type': 'Bakery', name: 'A Little Loving Care', telephone: '(404) 555-0123',
  address: { '@type': 'PostalAddress', streetAddress: '100 Peachtree Street', addressLocality: city, addressRegion: state, postalCode: '30303' },
})}</script></head><body><h1>A Little Loving Care</h1>
<p>Cakes and cookies baked fresh in Franklin. Head office: (404) 555-0123. ${'We bake every morning. '.repeat(15)}</p>
${tel ? `<a href="tel:${tel}">Call the bakery</a>` : ''}</body></html>`;
const bakery = async page => check(await startEnv({ site: fakeSite(defaultRoutes({ '/': { text: page } })) }), FRANKLIN);

test('judge 7: labelIsElsewhere compares the state and the city with what the owner typed', () => {
  const input = { city: 'Franklin', state: 'TN' };
  assert.equal(labelIsElsewhere({ city: 'Atlanta', region: 'GA' }, input), true, 'another state');
  assert.equal(labelIsElsewhere({ city: 'Nashville', region: 'TN' }, input), true, 'the same state, another city');
  assert.equal(labelIsElsewhere({ city: 'franklin', region: 'tn' }, input), false, 'the same place');
  assert.equal(labelIsElsewhere({ region: 'TN' }, input), false, 'no city read: the state decides');
  assert.equal(labelIsElsewhere({ street: '1 Main St' }, input), false, 'no state or city read: kept as today');
  assert.equal(labelIsElsewhere(null, input), false);
});

test('judge 7: an other-state label is ignored: no address and not its phone, in the preview, claim, fix kit and pack', async () => {
  const g = await bakery(bakeryPage({ city: 'Atlanta', state: 'GA' }));
  assert.equal(g.status, 'done');
  assert.equal(g.found.address, '');
  assert.equal(g.found.phone, '', 'the head office number is never the bakery number, from the label or the page text');
  const facts = fixPackFacts(g);
  assert.equal(facts.address, '');
  assert.equal(facts.phone, '');
  const html = reportPage(g, { leadGate: false });
  assert.equal(html.includes('100 Peachtree Street'), false);
  assert.equal(html.includes('(404) 555-0123'), false);
  assert.ok(html.includes('Add your street address'));
  assert.equal(html.includes('we saw one on your website but couldn&#39;t copy it'), false);
});

test('judge 7: a same-state label in another city is ignored; the typed city is used', async () => {
  const other = await bakery(bakeryPage({ city: 'Nashville', state: 'TN' }));
  assert.equal(other.found.address, '');
  assert.equal(other.found.phone, '');
  const same = await bakery(bakeryPage({ city: 'Franklin', state: 'TN' }));
  assert.equal(same.found.address, '100 Peachtree Street, Franklin, TN 30303');
  assert.equal(same.found.phone, '(404) 555-0123');
});

test('judge 7: a tel: link phone on the page is still used', async () => {
  const g = await bakery(bakeryPage({ city: 'Atlanta', state: 'GA', tel: '+16155550177' }));
  assert.equal(g.found.address, '');
  assert.equal(g.found.phone, '(615) 555-0177');
});

test('judge 7: the score is the same whatever city the label names (scoring does not change)', async () => {
  const elsewhere = await bakery(bakeryPage({ city: 'Atlanta', state: 'GA' }));
  const here = await bakery(bakeryPage({ city: 'Franklin', state: 'TN' }));
  assert.deepEqual(elsewhere.score, here.score);
  assert.deepEqual(elsewhere.results.map(r => [r.id, r.result, r.earned]), here.results.map(r => [r.id, r.result, r.earned]));
});

// ---- judge fixes part 1b, items 3 and 4: the host files stay on the typed host; the address shown is the one read ------

test('judge 1b-3: a typed page that redirects to another host counts as not loaded; the typed host root is read', async () => {
  const moved = () => ({ status: 200, text: LOCAL, contentType: 'text/html', finalUrl: 'https://other-host.example/nashville/' });
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': moved }));
  const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(g.status, 'done');
  assert.deepEqual(site.calls.slice(0, 2), ['https://zephyr.example/nashville/', ROOT], 'the typed host root is read');
  assert.equal(site.calls.includes('https://other-host.example/robots.txt'), false);
  assert.equal(site.calls.includes('https://other-host.example/llms.txt'), false);
  for (const url of site.calls) assert.equal(new URL(url).host, 'zephyr.example', url);
  assert.ok(site.calls.includes('https://zephyr.example/robots.txt'));
  assert.ok(site.calls.includes('https://zephyr.example/llms.txt'));
  assert.equal(g.found.phone, '(404) 555-0199', 'read exactly as the root');
  assert.equal(g.found.website, ROOT);
});

test('judge 1b-3: a redirect between www. and the bare name of the same site still counts as the typed page', async () => {
  const www = () => ({ status: 200, text: LOCAL, contentType: 'text/html', finalUrl: 'https://www.zephyr.example/nashville/' });
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': www }));
  const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(g.found.phone, '(615) 555-0142');
  assert.equal(site.calls.includes(ROOT), false);
  assert.ok(site.calls.includes('https://zephyr.example/robots.txt'), 'the host files from the typed host root');
});

/** Where the claim form, the preview, the business label and the CSV say the website is. */
async function shownWebsites(env, g) {
  const out = await env.ctx.grader.claim(g.id);
  assert.equal(out.status, 303);
  const drafts = await env.ctx.store.collection('drafts').read();
  const draft = drafts.find(d => d.id === out.draftId);
  return { report: reportPage(g, { leadGate: false }), claim: draft.fields.website, csv: reportCsvFor(g), pack: fixPackFacts(g).website };
}

test('judge 1b-4: a typed page that is 404 shows the root in the report, the business label, the claim and the CSV', async () => {
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL } }));
  const env = await startEnv({ site });
  const g = await check(env, atLocal('https://zephyr.example/nashvile-typo/'));
  assert.equal(g.status, 'done');
  assert.equal(g.input.websitePage, 'https://zephyr.example/nashvile-typo/', 'what was typed is kept');
  assert.equal(g.found.website, ROOT, 'the stored website is the root that was read');
  const shown = await shownWebsites(env, g);
  assert.ok(shown.report.includes(`<p>Website: ${ROOT}</p>`), 'the preview');
  assert.ok(shown.report.includes(`&quot;url&quot;: &quot;${ROOT}&quot;`), 'the business label');
  assert.equal(shown.report.includes('nashvile-typo'), false);
  assert.equal(new URL(shown.claim).pathname, '/', 'the claim prefill');
  assert.equal(new URL(shown.claim).hostname, 'zephyr.example');
  assert.ok(shown.csv.includes(ROOT), 'the CSV');
  assert.equal(shown.csv.includes('nashvile-typo'), false);
  assert.equal(shown.pack, ROOT, 'the fix pack');
});

test('judge 1b-4: a typed page that loaded is shown everywhere', async () => {
  const page = 'https://zephyr.example/nashville/';
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': { text: LOCAL } }));
  const env = await startEnv({ site });
  const g = await check(env, atLocal(page));
  const shown = await shownWebsites(env, g);
  assert.ok(shown.report.includes(`<p>Website: ${page}</p>`));
  assert.ok(shown.report.includes(`&quot;url&quot;: &quot;${page}&quot;`));
  assert.equal(new URL(shown.claim).pathname.replace(/\/$/, ''), '/nashville');
  assert.ok(shown.csv.includes(page));
  assert.equal(shown.pack, page);
});

test('judge 1b-4: the CSV never prints a posted page value that was ignored', async () => {
  const { csvWebsite, websiteShown } = await import('../server/lib/grader.js');
  // An http: page beside an https: website: the check never read it.
  const ignored = { input: { ...INPUT, website: ROOT, websitePage: 'http://zephyr.example/nashville/' }, found: { website: ROOT } };
  assert.equal(csvWebsite(ignored), ROOT);
  assert.equal(websiteShown(ignored), ROOT);
  // A page on another host: never.
  const elsewhere = { input: { ...INPUT, website: ROOT, websitePage: 'https://evil.example/x/' }, found: { website: ROOT } };
  assert.equal(csvWebsite(elsewhere), ROOT);
  // A page on a shared host is the business, as before.
  const fb = { input: { ...INPUT, website: 'https://www.facebook.com/', websitePage: 'https://www.facebook.com/ZephyrPlumbing' } };
  assert.equal(csvWebsite(fb), 'https://www.facebook.com/ZephyrPlumbing');
  // A stored website that is neither the root nor the typed page is never shown.
  const odd = { input: { ...INPUT, website: ROOT }, found: { website: 'https://evil.example/' } };
  assert.equal(websiteShown(odd), ROOT);
  assert.equal(websiteShown({ input: { ...INPUT, website: '' } }), '');
});

// ---- judge fixes part 1b, item 5: an address from another city or state, three gaps ------------------------------------

import { labelIsHere } from '../server/lib/grader.js';

/** A bakery page with one business label (one script block) per entry of `labels`; no hours or street in the text. */
const labelsPage = labels => `<!doctype html><html><head><title>A Little Loving Care | Bakery in Franklin, TN</title>
${labels.map(l => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Bakery', name: 'A Little Loving Care', ...l })}</script>`).join('\n')}
</head><body><h1>A Little Loving Care</h1><p>Cakes and cookies baked fresh. ${'We bake every morning. '.repeat(15)}</p></body></html>`;
const at = (street, city, state, zip) => ({ '@type': 'PostalAddress', streetAddress: street, addressLocality: city, addressRegion: state, postalCode: zip });
const ATLANTA = { telephone: '(404) 555-0123', address: at('100 Peachtree Street', 'Atlanta', 'GA', '30303'), openingHours: 'Mo-Fr 06:00-14:00' };
const FRANKLIN_LABEL = { telephone: '(615) 555-0111', address: at('400 Church Street', 'Franklin', 'TN', '37064') };
const NASHVILLE_LABEL = { telephone: '(615) 555-0222', address: at('9 Broadway', 'Nashville', 'TN', '37203') };

test('judge 1b-5: an address written as one string that names another state is treated like the object form', async () => {
  const input = { city: 'Franklin', state: 'TN' };
  assert.equal(labelIsElsewhere('100 Peachtree Street, Atlanta, GA 30303', input), true, 'the state before a ZIP code');
  assert.equal(labelIsElsewhere('100 Peachtree Street, Atlanta, GA', input), true, 'the state at the end');
  assert.equal(labelIsElsewhere('400 Church Street, Franklin, TN 37064', input), false);
  assert.equal(labelIsElsewhere('400 Church Street', input), false, 'no state named: kept as before');
  const g = await bakery(labelsPage([{ telephone: '(404) 555-0123', address: '100 Peachtree Street, Atlanta, GA 30303' }]));
  assert.equal(g.status, 'done');
  assert.equal(g.found.address, '');
  assert.equal(g.found.phone, '', 'not its phone');
  assert.equal(reportPage(g, { leadGate: false }).includes('Peachtree'), false);
});

test('judge 1b-5: with three location labels, the one for the typed city and state is used', async () => {
  const g = await bakery(labelsPage([ATLANTA, FRANKLIN_LABEL, NASHVILLE_LABEL]));
  assert.equal(g.status, 'done');
  assert.equal(g.found.address, '400 Church Street, Franklin, TN 37064');
  assert.equal(g.found.phone, '(615) 555-0111');
  assert.equal(fixPackFacts(g).phone, '(615) 555-0111');
  assert.deepEqual(g.found.hours, [], 'never the Atlanta hours');
  // The scores don't change: the same as a page with the same first label and no Franklin label at all.
  const alone = await bakery(labelsPage([ATLANTA, NASHVILLE_LABEL, NASHVILLE_LABEL]));
  assert.equal(alone.found.phone, '', 'that page offers no phone');
  assert.deepEqual(g.score, alone.score);
  assert.deepEqual(g.results.map(r => [r.id, r.result, r.earned]), alone.results.map(r => [r.id, r.result, r.earned]));
});

test('judge 1b-5: with no label for the typed place, the first one that is not elsewhere is used', async () => {
  const g = await bakery(labelsPage([ATLANTA, { telephone: '(615) 555-0333', address: at('5 Main Street', '', 'TN', '37064') }]));
  assert.equal(g.found.phone, '(615) 555-0333');
  assert.equal(g.found.address, '5 Main Street, TN 37064');
});

test('judge 1b-5: nothing from a ruled-out label is offered: not its address, phone or hours', async () => {
  const g = await bakery(labelsPage([ATLANTA]));
  assert.equal(g.found.address, '');
  assert.equal(g.found.phone, '');
  assert.deepEqual(g.found.hours, []);
  const facts = fixPackFacts(g);
  assert.deepEqual(facts.hours, []);
  assert.equal(reportPage(g, { leadGate: false }).includes('06:00'), false);
});

test('judge 1b-5: Saint and St. are the same city, and "Franklin, TN" is the city Franklin; nothing further', () => {
  const stl = { city: 'St. Louis', state: 'MO' };
  assert.equal(labelIsElsewhere({ city: 'Saint Louis', region: 'MO' }, stl), false);
  assert.equal(labelIsHere({ city: 'Saint Louis', region: 'MO' }, stl), true);
  assert.equal(labelIsElsewhere({ city: 'St. Louis', region: 'MO' }, { city: 'Saint Louis', state: 'MO' }), false);
  const franklin = { city: 'Franklin', state: 'TN' };
  assert.equal(labelIsElsewhere({ city: 'Franklin, TN' }, franklin), false);
  assert.equal(labelIsHere({ city: 'Franklin, TN' }, franklin), true);
  assert.equal(labelIsElsewhere({ city: 'Franklin, GA' }, franklin), true, 'the state after the comma still counts');
  assert.equal(labelIsElsewhere({ city: 'Franklinton', region: 'TN' }, franklin), true);
  assert.equal(labelIsElsewhere({ city: 'Saint Louis Park', region: 'MO' }, stl), true);
});

// ---- judge fixes part 1b, item 6: "your page" when the check read the page the owner typed ---------------------------

import { aboutPage } from '../server/lib/grade-html.js';

const HOME_PAGE = /home page/i;

test('judge 1b-6: with a typed page read, the report, print page, fix pack and CSV never say "home page"', async () => {
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': { text: LOCAL } }));
  const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(g.found.pageRead, true);
  const report = reportPage(g, { leadGate: false });
  for (const [name, text] of [['report', report], ['print', printPage(g, {})], ['fix pack', fixPackTextFor(g)], ['CSV', reportCsvFor(g)]]) {
    assert.equal(HOME_PAGE.test(text), false, `${name}: ${(HOME_PAGE.exec(text) ?? [''])[0]}`);
  }
  assert.ok(report.includes('Use this as your page title.'));
  assert.ok(report.includes('into your page so AI can read'));
  assert.ok(/on your page/.test(report), 'the labels say "on your page"');
});

test('judge 1b-6: with the root read, or a typed page that fell back to the root, the wording is unchanged', async () => {
  const root = await check(await startEnv({ site: fakeSite(defaultRoutes()) }));
  const fellBack = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/': { text: NATIONAL } })) }),
    atLocal('https://zephyr.example/nashvile-typo/'));
  for (const g of [root, fellBack]) {
    assert.equal(g.found.pageRead, undefined);
    const report = reportPage(g, { leadGate: false });
    assert.ok(report.includes('Use this as your home page title.'));
    assert.ok(report.includes('into your home page so AI can read'));
    assert.ok(HOME_PAGE.test(printPage(g, {})));
  }
});

test('judge 1b-6: the About page says which page is read, for both cases', () => {
  const html = aboutPage();
  // Part 2d item 3: about a website someone else may have checked ("the page that was typed"), and the sitemap too.
  assert.ok(html.includes("It reads the page that was typed (the home page if none was), plus /robots.txt, /llms.txt and the sitemap. If the page that was typed doesn't load, it reads the home page instead. Each is read at most once per check."));
  assert.equal(html.includes('It reads the home page, /robots.txt and /llms.txt.'), false);
});

// ---- judge fixes part 2d, item 3: "your page" changes only our own sentences -----------------------------------------

import { PACK_HELP } from '../server/lib/grade-html.js';
import { stepNames } from '../server/lib/grader.js';

test(`part 2d 3: with a typed page read, AI answers, business names and the owner's own words keep "home page"`, async () => {
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': { text: LOCAL } }));
  const g0 = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(g0.found.pageRead, true);
  const answer = '1. Your Home Page Designs\n2. Ridge Drains\n\nCheck the home page of each before you call.';
  const g = {
    ...g0,
    input: { ...g0.input, about: 'We built the home page ourselves.' },
    ai: [{ ...g0.ai[0], answer, named: false, position: null, total: 2, competitors: ['Your Home Page Designs', 'Ridge Drains'] }],
  };
  const report = reportPage(g, { leadGate: false });
  // An AI answer is never reworded (this fails if a replace is ever run over finished output again).
  assert.ok(report.includes('Check the home page of each before you call.'));
  assert.equal(report.includes('Check your page of each'), false);
  // A business name, in the answer's list, in "Who AI named" and in the CSV.
  assert.ok(report.includes('<li>Your Home Page Designs</li>'));
  assert.equal(report.includes('Your page Designs'), false);
  const csv = reportCsvFor(g);
  assert.ok(csv.includes('Your Home Page Designs'));
  assert.equal(csv.includes('Your page Designs'), false);
  assert.ok(csv.includes('Check the home page of each'), 'the answer text in the CSV is as the AI wrote it');
  // The owner's own words: the Google description, the FAQ and the FAQ code.
  const pack = fixPackTextFor(g);
  assert.ok(pack.includes('We built the home page ourselves.'));
  assert.equal(pack.includes('We built your page ourselves'), false);
  assert.ok(report.includes('We built the home page ourselves.'));
  assert.equal(report.includes('We built your page ourselves'), false);
  // Our own sentences do change.
  assert.ok(report.includes('Use this as your page title.'));
  assert.ok(report.includes(PACK_HELP.faqOnPage), 'the FAQ hint says "on this page or on a page called FAQ"');
  assert.equal(report.includes('on your page or a page called FAQ'), false);
});

test('part 2d 3: the Checking page step says "Reading your page" when a page was typed', () => {
  assert.equal(stepNames(INPUT)[1], 'Reading your home page');
  assert.equal(stepNames({ ...INPUT, websitePage: 'https://zephyr.example/nashville/' })[1], 'Reading your page');
});

// ---- judge fixes part 2d, item 5: which address is shown as the website ------------------------------------------------

import { websiteShown } from '../server/lib/grader.js';

test('part 2d 5: nothing could be read at all: the typed page is shown, as before part 1b', async () => {
  const site = { calls: [], async fetchText(url) { site.calls.push(url); throw Object.assign(new Error('no answer'), { code: 'timeout' }); } };
  const typed = 'https://zephyr.example/nashville/';
  const g = await check(await startEnv({ site }), atLocal(typed));
  assert.equal(g.status, 'done');
  assert.equal(g.found.website, typed);
  assert.equal(g.found.pageRead, undefined, 'nothing was read, so no "your page" wording');
  assert.equal(websiteShown(g), typed);
});

test('part 2d 5: a typed page that redirects to the root is a root check', async () => {
  const toRoot = () => ({ status: 200, text: NATIONAL, contentType: 'text/html', finalUrl: ROOT });
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': toRoot }));
  const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(g.found.website, ROOT, 'the stored website is the root');
  assert.equal(g.found.pageRead, undefined);
  assert.equal(site.calls.filter(u => u === ROOT).length, 0, 'the redirect already gave the root page');
  assert.ok(reportPage(g, { leadGate: false }).includes('Use this as your home page title.'), 'the wording says "home page"');
});

test(`part 2d 5: a typed page that redirects to another page on the host counts as "didn't load"`, async () => {
  const elsewhere = () => ({ status: 200, text: LOCAL, contentType: 'text/html', finalUrl: 'https://zephyr.example/locations/' });
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': elsewhere }));
  const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.deepEqual(site.calls.slice(0, 2), ['https://zephyr.example/nashville/', ROOT], 'the root is read instead');
  assert.equal(g.found.website, ROOT);
  assert.equal(g.found.phone, '(404) 555-0199', 'read as the root');
});

test('part 2d 5: the typed page read is shown; the root read instead is shown', async () => {
  const read = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': { text: LOCAL } })) }),
    atLocal('https://zephyr.example/nashville/'));
  assert.equal(websiteShown(read), 'https://zephyr.example/nashville/');
  const fell = await check(await startEnv({ site: fakeSite(defaultRoutes({ '/': { text: NATIONAL } })) }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(websiteShown(fell), ROOT);
});

// ---- judge fixes part 2d, item 6: a one-string address that ends with the country -------------------------------------

test('part 2d 6: ", USA" at the end and a full state name before the ZIP code are read; a lower-case code is not', async () => {
  const input = { city: 'Franklin', state: 'TN' };
  for (const text of [
    '100 Peachtree Street, Atlanta, GA 30303, USA', '100 Peachtree Street, Atlanta, GA 30303, US',
    '100 Peachtree Street, Atlanta, GA 30303, United States', '100 Peachtree Street, Atlanta, Georgia 30303',
  ]) assert.equal(labelIsElsewhere(text, input), true, text);
  assert.equal(labelIsElsewhere('100 Peachtree Street, atlanta, ga 30303', input), false, 'lower case is not read');
  assert.equal(labelIsElsewhere('400 Church Street, Franklin, TN 37064, USA', input), false);
  const g = await bakery(labelsPage([{ telephone: '(404) 555-0123', address: '100 Peachtree Street, Atlanta, GA 30303, USA' }]));
  assert.equal(g.found.address, '');
  assert.equal(g.found.phone, '', 'not its phone');
});

// ---- judge fixes part 2e, item 4: "your page" never rewords the website's own title -----------------------------------

test('part 2e 4: a page title quoted in a detail keeps "home page" on the report, the printout and the CSV', async () => {
  const titled = LOCAL.replace('<title>Zephyr Plumbing | Plumbers in Nashville, TN</title>', '<title>Welcome to the home page of Zephyr Plumbing</title>');
  const site = fakeSite(defaultRoutes({ '/': { text: NATIONAL }, '/nashville/': { text: titled } }));
  const g = await check(await startEnv({ site }), atLocal('https://zephyr.example/nashville/'));
  assert.equal(g.found.pageRead, true);
  const quoted = 'Your title is &quot;Welcome to the home page of Zephyr Plumbing&quot;.';
  for (const [name, text] of [['report', reportPage(g, { leadGate: false })], ['print', printPage(g, {})]]) {
    assert.ok(text.includes(quoted), name);
    assert.equal(text.includes('Welcome to your page'), false, name);
  }
  const csv = reportCsvFor(g);
  assert.ok(csv.includes('Welcome to the home page of Zephyr Plumbing'));
  assert.equal(csv.includes('Welcome to your page'), false);
});
