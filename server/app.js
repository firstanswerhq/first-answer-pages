/**
 * app.js — Express app factory.
 *
 * createApp(deps) resolves every dependency once into a `ctx` bag and hands it
 * to the route factories. Missing deps come from configFromEnv(). The default
 * export is createApp() so `import app from './app.js'` keeps working.
 */

import express from 'express';
import { randomUUID, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { createVerifyRouter } from './routes/verify.js';
import { createTrustProviders } from './lib/trust-providers.js';
import { createDataStore, getDefaultStore } from './data.js';
import { configFromEnv, DEFAULT_SITE_NAME } from './lib/config.js';
import { createRateLimiter } from './lib/rate-limiter.js';
import { createVisionProvider } from './lib/vision.js';
import { createAiBudget } from './lib/ai-budget.js';
import { createNotifier } from './lib/notifier.js';
import { createAssistantProvider, createExtraAssistants, createGeminiLive } from './lib/assistant.js';
import { createNameCheck } from './lib/name-check.js';
import { createIndexNow, indexNowOffReason } from './lib/indexnow.js';
import { createSafeFetcher } from './lib/safe-fetch.js';
import { createTurnstile } from './lib/turnstile.js';
import { createGradeGuard } from './lib/grade-guard.js';
import { createGrader } from './lib/grader.js';
import { createDraftStore } from './lib/drafts.js';
import { createHomeRouter }     from './routes/home.js';
import { createListingsRouter } from './routes/listings.js';
import { createApiRouter }      from './routes/api.js';
import { createLlmsRouter }     from './routes/llms.js';
import { createSitemapRouter }  from './routes/sitemap.js';
import { createRiseRouter }     from './routes/rise.js';
import { createMcpRouter }      from './routes/mcp.js';
import { createSeanceRouter }   from './routes/seance.js';
import { createAdminRouter }   from './routes/admin.js';
import { createGradeRouter }   from './routes/grade.js';
import { createWatchRouter }   from './routes/watch.js';
import { createWatchService, watchTick, shouldStartWatchTimer, startWatchTimer } from './lib/watch-service.js';
import { watchEmails, assistantLabel } from './lib/watch-html.js';
import { createPagesRouter }    from './routes/pages.js';
import { mountA2A }             from './routes/a2a.js';
import { layout, markDemo, applySiteName, applyTitleSuffix } from './lib/html.js';

let warnedGraderSecret = false;

/** The only place in server/ that reads the system time. */
const systemClock = Object.freeze({ now: () => Date.now() });

/**
 * @param {{
 *   dataDir?: string,
 *   seedDir?: string,
 *   visionProvider?: object,
 *   notifier?: object,
 *   assistantProvider?: object,
 *   clock?: { now(): number },
 *   rateLimiter?: object,
 *   gradeLimiter?: object,
 *   config?: object,
 *   newId?: () => string,
 *   safeFetcher?: { fetchText: Function },
 *   turnstile?: { siteKey: string, verify: Function } | null,
 *   gradeGuard?: object,
 *   newGradeId?: () => string,
 *   a2a?: object,
 * }} [deps]
 */
import { createPlacesLookup } from './lib/places.js';
import { createBingLookup } from './lib/azure-maps.js';

/** Judge fixes part 2 item H: the 404 page's second link, shown only while the AI Visibility Check is on. */
export const NOT_FOUND_CHECK_HREF = '/grade';
export const NOT_FOUND_CHECK_TEXT = 'Check if AI can find your business';

export function createApp(deps = {}) {
  const config = { ...configFromEnv(process.env), ...(deps.config ?? {}) };
  const clock = deps.clock ?? systemClock;

  // No dataDir (and no custom clock): share the default store with the legacy
  // data.js exports so there is exactly one store loaded from the default dir.
  // Tests that pass dataDir keep their seed files in that dir; the env-driven
  // app reads seeds from the repo data/ folder and writes to DATA_DIR.
  const seedDir = deps.seedDir ?? (deps.dataDir ? deps.dataDir : config.seedDir);
  // Sample listings are loaded only in demo mode. A config override that
  // disagrees with the environment also gets its own store.
  const envDemoMode = configFromEnv(process.env, { warn: () => {} }).demoMode;
  const store = deps.dataDir || deps.clock || deps.seedDir || config.demoMode !== envDemoMode
    ? createDataStore({
      dataDir: deps.dataDir ?? config.dataDir, seedDir, clock, includeSamples: Boolean(config.demoMode),
      founders: config.founders,
    })
    : getDefaultStore();

  if (store.getCategories().length === 0) {
    throw new Error('No categories found: refusing to start');
  }

  // Retention on startup: fire-and-forget, never blocks or crashes startup.
  if (typeof store.pruneExpired === 'function') {
    store.pruneExpired({ grades: true, leads: true }).catch(err => {
      process.stderr.write(`[retention] startup prune failed: ${err?.name ?? 'Error'}\n`);
    });
  }

  const ctx = {
    store,
    visionProvider: deps.visionProvider ?? createVisionProvider(config),
    notifier: deps.notifier ?? createNotifier(config),
    assistantProvider: deps.assistantProvider ?? createAssistantProvider(config),
    clock,
    rateLimiter: deps.rateLimiter ?? createRateLimiter({ clock }),
    // Only POST /grade uses this one (grade, grade-day, grade-network), so other routes cannot evict its keys.
    // A test that injects only deps.rateLimiter keeps its old behavior: the grade rules use that one too.
    gradeLimiter: deps.gradeLimiter ?? deps.rateLimiter ?? createRateLimiter({ clock }),
    config,
    // The day's counts are kept in DATA_DIR/ai-budget.json. It is written when a real provider call is
    // counted, when a Grade starts, and when a check is turned away (also in demo mode), through at most one
    // write running and one waiting.
    aiBudget: deps.aiBudget ?? createAiBudget({
      clock,
      limit: config.maxAiCallsPerDay ?? 200,
      gradeLimit: config.gradeAiCallsPerDay,
      file: path.join(deps.dataDir ?? config.dataDir, 'ai-budget.json'),
    }),
    newId: deps.newId ?? (() => randomUUID()),
    a2a: deps.a2a,
  };

  // AI Visibility Grader. Business websites are fetched only through the safe fetcher.
  const botName = `${String(config.siteName ?? DEFAULT_SITE_NAME).replace(/[^A-Za-z0-9]/g, '') || 'FirstAnswerPages'}Bot`;
  ctx.graderUserAgent = `${botName}/1.0 (+${config.baseUrl ?? ''}/grade/about)`;
  if (config.production && config.graderSecretGenerated && !warnedGraderSecret) {
    warnedGraderSecret = true;
    process.stderr.write('[grader] GRADER_SECRET is not set; using a random key. Opened reports lock again after a restart.\n');
  }
  // Paid Verified stamp: on only when every provider key is set (tests pass their own).
  ctx.trust = deps.trust ?? createTrustProviders(config, { clock });
  // One key without the other leaves the check off; say which one is missing (never a value).
  if (deps.turnstile === undefined) {
    const hasSite = Boolean(config.turnstileSiteKey);
    const hasSecret = Boolean(config.turnstileSecretKey);
    if (hasSite !== hasSecret) {
      process.stderr.write(`[grader] The human check is off: ${hasSite ? 'TURNSTILE_SECRET_KEY' : 'TURNSTILE_SITE_KEY'} is not set.\n`);
    }
  }
  // The human check on the check form: null (off) unless both Turnstile keys are set. Tests pass a fake.
  ctx.turnstile = deps.turnstile !== undefined
    ? deps.turnstile
    : createTurnstile({ siteKey: config.turnstileSiteKey, secretKey: config.turnstileSecretKey });
  ctx.safeFetcher = deps.safeFetcher ?? createSafeFetcher({ userAgent: ctx.graderUserAgent });
  // Grade ids are their own: 22 characters of URL-safe base64 from 16 random bytes.
  ctx.newGradeId = deps.newGradeId ?? (() => randomBytes(16).toString('base64url'));
  // "Google's live answer" panel: null when off.
  ctx.googleLive = deps.googleLive !== undefined ? deps.googleLive : createGeminiLive(config);
  // The day's bot-protection counts (kept in the AI budget) and the heads-up emails to the owner.
  ctx.gradeGuard = deps.gradeGuard ?? createGradeGuard({
    aiBudget: ctx.aiBudget,
    notifier: ctx.notifier,
    log: line => process.stderr.write(`[grader] ${line}\n`),
  });
  // The health map's one Google Places lookup and one Azure Maps (Bing) search per check. Off without their keys
  // and in test runs; a test passes a fake client, or null.
  const placesLookup = deps.placesLookup !== undefined ? deps.placesLookup : (config.testRun ? null : createPlacesLookup(config.places ?? {}));
  const bingLookup = deps.bingLookup !== undefined ? deps.bingLookup : (config.testRun ? null : createBingLookup(config.azureMaps ?? {}));
  // Only whether each lookup is on, for the admin page's daily count line (never the client or its key).
  ctx.lookupsOn = { places: Boolean(placesLookup), bing: Boolean(bingLookup) };
  ctx.grader = createGrader({
    guard: ctx.gradeGuard,
    store,
    assistantProvider: ctx.assistantProvider,
    extraAssistants: deps.extraAssistants ?? createExtraAssistants(config),
    nameChecker: deps.nameChecker !== undefined ? deps.nameChecker : createNameCheck(config),
    placesLookup,
    bingLookup,
    aiBudget: ctx.aiBudget,
    safeFetcher: ctx.safeFetcher,
    draftStore: createDraftStore({ store, clock, newId: ctx.newId }),
    notifier: ctx.notifier,
    clock,
    newId: ctx.newGradeId,
    config,
    // Tests only: a fake pause before the retry and a short limit for second opinions.
    ...(deps.graderTiming ?? {}),
  });
  // The monthly watch's reader (addon-monthly-watch): the same grader made with no extra assistants, used only for
  // `readFree`, so a monthly reading asks the main assistant once and no second opinion. The grader above, its second
  // opinions and its progress code are untouched.
  ctx.watchReader = createGrader({
    guard: ctx.gradeGuard,
    store,
    assistantProvider: ctx.assistantProvider,
    extraAssistants: [],
    // No Gemini name check: it is an extra call the daily allowance does not count (watch code fix 5).
    nameChecker: null,
    placesLookup: null,
    bingLookup: null,
    aiBudget: ctx.aiBudget,
    safeFetcher: ctx.safeFetcher,
    draftStore: createDraftStore({ store, clock, newId: ctx.newId }),
    notifier: ctx.notifier,
    clock,
    newId: ctx.newGradeId,
    config,
    ...(deps.graderTiming ?? {}),
  });
  // The monthly watch's service. Built always (it starts nothing by itself); its routes and timer are off unless
  // WATCH_ENABLED=on. Logs hold the watch id, step names and counts only.
  const watchLog = line => process.stderr.write(`[watch] ${line}\n`);
  ctx.watch = deps.watch ?? createWatchService({
    store,
    grader: ctx.watchReader,
    aiBudget: ctx.aiBudget,
    notifier: ctx.notifier,
    clock,
    config,
    log: watchLog,
    emails: watchEmails({
      contactEmail: config.contactEmail ?? '',
      postalAddress: config.notifyPostalAddress ?? '',
      // The main assistant's real label, so the emails never name an assistant the site does not use.
      assistantName: assistantLabel(ctx.assistantProvider?.name),
    }),
  });
  // One hourly tick: nothing runs while GRADE_MAX_RUNNING checks are running; a failure logs a step name only.
  ctx.watchTick = () => watchTick({ service: ctx.watch, grader: ctx.grader, log: watchLog });
  if (shouldStartWatchTimer(config)) startWatchTimer({ tick: ctx.watchTick });

  // IndexNow (Bing ping): real sites only; tests send only with their own fetch.
  if (deps.indexNow) {
    ctx.indexNow = deps.indexNow;
  } else {
    const reason = indexNowOffReason(config, { hasStubFetch: typeof deps.indexNowFetch === 'function' });
    ctx.indexNow = createIndexNow({
      baseUrl: config.baseUrl,
      dataDir: deps.dataDir ?? config.dataDir,
      enabled: reason === '',
      reason,
      fetch: deps.indexNowFetch ?? globalThis.fetch,
      clock,
    });
  }

  const app = express();

  // Don't advertise the framework; set baseline security headers on every
  // response. Routes may override (e.g. draft pages use Referrer-Policy: no-referrer).
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': "frame-ancestors 'none'",
    });
    next();
  });

  // Hop count only; never `true` (it would trust any client-supplied X-Forwarded-For).
  if (Number.isInteger(config.trustProxy) && config.trustProxy >= 0) {
    app.set('trust proxy', config.trustProxy);
    // One line at startup in production so the hop count can be checked in the logs.
    if (config.production) process.stdout.write(`trust proxy = ${config.trustProxy}\n`);
  }

  // SITE_NAME: swap the default site name in every HTML page. Installed
  // before the DEMO_MODE wrapper so markDemo runs first, then this one.
  // Only HTML string bodies are touched; JSON and plain text pass through.
  if (typeof config.siteName === 'string' && config.siteName !== '' && config.siteName !== DEFAULT_SITE_NAME) {
    app.use((req, res, next) => {
      const send = res.send.bind(res);
      res.send = body => {
        if (typeof body === 'string') {
          const type = String(res.get('Content-Type') ?? '');
          if (type.includes('html') || (!type && /^\s*<!doctype html/i.test(body))) {
            body = applySiteName(body, config.siteName);
          }
        }
        return send(body);
      };
      next();
    });
  }

  // DEMO_MODE: mark every HTML page (noindex meta + footer line) and send
  // X-Robots-Tag. Done here so no route needs to remember to pass a flag.
  if (config.demoMode) {
    app.use((req, res, next) => {
      res.set('X-Robots-Tag', 'noindex');
      const send = res.send.bind(res);
      res.send = body => {
        if (typeof body === 'string') {
          const type = String(res.get('Content-Type') ?? '');
          if (type.includes('html') || (!type && /^\s*<!doctype html/i.test(body))) {
            body = markDemo(body);
          }
        }
        return send(body);
      };
      next();
    });
  }

  // Tab titles in one style, "<page> | <site name>" (V143). Installed after the two wrappers above, so it runs
  // first and SITE_NAME is swapped in afterwards. Only HTML string bodies are touched.
  app.use((req, res, next) => {
    const send = res.send.bind(res);
    res.send = body => {
      if (typeof body === 'string') {
        const type = String(res.get('Content-Type') ?? '');
        if (type.includes('html') || (!type && /^\s*<!doctype html/i.test(body))) {
          body = applyTitleSuffix(body);
        }
      }
      return send(body);
    };
    next();
  });

  // Liveness probe: no data access, no rate limit.
  app.get('/healthz', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(200).json({ ok: true });
  });

  // /about, /privacy, /robots.txt, and the footer contact line on every HTML page.
  app.use(createPagesRouter(ctx));

  // IndexNow key file at the site root, so engines can check the key is ours.
  if (ctx.indexNow?.enabled && ctx.indexNow.key) {
    const key = ctx.indexNow.key;
    app.get(`/${key}.txt`, (req, res) => {
      res.type('text/plain; charset=utf-8').send(key);
    });
  }

  // Font files never change under the same name, so browsers may keep them for a year.
  app.use('/fonts', express.static(fileURLToPath(new URL('../public/fonts', import.meta.url)), { maxAge: '365d', immutable: true }));
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

  app.use(createHomeRouter(ctx));
  app.use(createListingsRouter(ctx));
  app.use(createApiRouter(ctx));
  app.use(createLlmsRouter(ctx));
  app.use(createSitemapRouter(ctx));
  app.use(createRiseRouter(ctx));
  app.use(createVerifyRouter(ctx));
  app.use(createMcpRouter(ctx));
  app.use(createSeanceRouter(ctx));
  app.use(createAdminRouter(ctx));
  // Monthly watch (add-on): every path falls through to the 404 below unless WATCH_ENABLED=on. Mounted BEFORE the Grader's
  // router, whose last route answers any other /grade/... path with "not found" (POST /grade/:id/watch lives here).
  app.use(createWatchRouter(ctx));
  app.use(createGradeRouter(ctx));

  if (ctx.a2a) mountA2A(app, ctx.a2a); // registers BOTH the card route and ctx.a2a.path together

  // Catch-all 404
  app.use((req, res) => {
    // Judge fixes part 2 item H: a second link, to the free AI Visibility Check, only while the check is switched on.
    const check = config.graderEnabled !== false ? `<p><a href="${NOT_FOUND_CHECK_HREF}">${NOT_FOUND_CHECK_TEXT}</a></p>` : '';
    res.status(404).type('html').send(layout({
      title: 'Page not found',
      body: `<section class="message"><h1>Page not found</h1><p>This page is still in the grave.</p><p><a href="/">Back to the directory</a></p>${check}</section>`,
    }));
  });

  // Generic error handler — honors 4xx/5xx err.status, never leaks message or stack
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    const raw = err?.status ?? err?.statusCode;
    const status = Number.isInteger(raw) && raw >= 400 && raw <= 599 ? raw : 500;

    // Status and error name only: message/stack may contain user data.
    process.stderr.write(`[error] ${status} ${typeof err?.name === 'string' ? err.name : 'Error'}\n`);

    let message;
    if (status >= 500) message = 'Something went wrong';
    else if (status === 400) message = 'Bad request';
    else if (status === 404) message = 'Page not found';
    else if (status === 413) message = 'Request too large';
    else message = 'Request could not be processed';

    if (req.path.startsWith('/api/') || req.path === '/mcp') {
      return res.status(status).json({ error: message });
    }

    res.status(status).type('html').send(layout({
      title: message,
      body: `<section class="message"><h1>${message}</h1><p><a href="/">Back to the directory</a></p></section>`,
    }));
  });

  // Exposed for later tasks and tests (not part of Express's own API)
  app.locals.ctx = ctx;

  return app;
}

export default createApp();
