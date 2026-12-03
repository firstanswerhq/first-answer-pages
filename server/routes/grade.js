/**
 * grade.js — the AI Visibility Grader's public routes.
 *
 *   GET  /grade                    the form
 *   POST /grade                    check the form, start a Grade, 303 to the report
 *   GET  /grade/about              what the Grader reads and why
 *   GET  /grade/:id                scan screen, report, or "did not finish"
 *   GET  /grade/:id/status.json    { status, steps, done } for the optional script
 *   POST /grade/:id/unlock         lead form: store a Lead, open the full report
 *   POST /grade/:id/claim          create (or return) the free listing draft
 *   POST /grade/:id/recheck        read the website again, keep the AI answers
 *   POST /grade/:id/google-live    Google's live answer, shown once to the browser that ran the check
 *   GET  /grade/:id/fix-pack.txt   the fix pack as plain text (full report only, like data.csv)
 *   POST /grade/:id/review-link    save (or, empty, remove) the owner's Google review link (full report only)
 *   GET  /grade/:id/review-card    the printable review card with its QR code (full report only, like print)
 *
 * Every /grade response sends no referrer and is never cached. Every /grade page is noindex except the two open
 * pages, /grade (the plain form) and /grade/about. With GRADER_ENABLED=off every /grade path falls through to the
 * site's 404. Logs hold only the Grade_Id.
 */

import express, { Router } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { RULES } from '../lib/rate-limiter.js';
import { tokenMatches, isGradeAdmin, readCookie } from '../lib/admin-auth.js';
import { networkKey } from '../lib/network-key.js';
import { canonicalUrl } from '../lib/base-url.js';
import {
  signFormStamp, checkFormStamp, setCookieHeader, claimCookieHeader, readClaimedDraftId, hasValidCookie,
} from '../lib/grade-stamp.js';
import { normalizeGradeInput, freeQuestion, recheckIsRunning, typedWebsite } from '../lib/grader.js';
import { normalizeEmail, normalizePhone } from '../lib/listing-fields.js';
import {
  gradeFormPage, scanPage, reportPage, failedPage, aboutPage, googleLivePage, messagePage, notFoundPage, repeatCheckPage,
  printPage, reportCsvFor, fixPackTextFor, reviewCardPage,
} from '../lib/grade-html.js';
import { LINK_ERROR } from '../lib/review-kit.js';
import { reviewLinkHref } from '../lib/review-link.js';
import { watchOfferFor } from './watch.js';

const ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const SECOND_OPINION_RESERVE = 12; // the day's last AI calls stay for new checks
const LIVE_TIMEOUT_MS = 60 * 1000;
const LIVE_ANSWERS_MAX = 3;
// The only two /grade pages open to search engines (Requirement 22.2).
const OPEN_PATHS = new Set(['/grade', '/grade/about']);
const LIVE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; frame-ancestors 'none'";

const HUMAN_CHECK_FAILED = "Please try again: we couldn't confirm you're a person. If no box appears, turn off ad blockers or try another browser.";

const cleanLine = v => String(v ?? '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();

/** @param {object} ctx resolved dependencies from createApp */
export function createGradeRouter(ctx) {
  const router = Router();
  const form = express.urlencoded({ extended: false, limit: '8kb' });
  const secret = () => ctx.config.graderSecret;
  const production = () => ctx.config.production === true;
  const leadGate = () => ctx.config.graderLeadGate !== false;
  const now = () => ctx.clock.now();
  const html = (res, status, body) => res.status(status).type('html').send(body);
  const tooMany = (res, retryAfterSeconds) => {
    res.set('Retry-After', String(retryAfterSeconds));
    return html(res, 429, messagePage('Please slow down', 'We have had a lot of checks from your internet connection. Please try again a little later.'));
  };
  // Many unrelated people can share one mobile network, so this refusal does not say "your address".
  const tooManyNetwork = (res, retryAfterSeconds) => {
    res.set('Retry-After', String(retryAfterSeconds));
    return html(res, 429, messagePage('Please slow down', 'A lot of checks have come from your internet provider today. Please try again tomorrow, or from another connection.'));
  };
  const hasCookie = (kind, id, req) => hasValidCookie(secret(), kind, id, req.headers.cookie);

  // Fair use (high-tech-look 11.2): the checks this browser ran, in one signed cookie sent to every /grade path, so the
  // "checked recently" page can link to the report only for the person who ran it. The per-report cookie goes only to
  // /grade/<id>, so it can't be read on POST /grade.
  const MINE_COOKIE = 'gr_mine';
  const MINE_MAX = 20;
  const sign = text => createHmac('sha256', String(secret())).update(`mine:${text}`).digest('base64url');
  const mineIds = req => {
    const value = readCookie(req.headers.cookie, MINE_COOKIE);
    if (typeof value !== 'string') return [];
    const [list, mac] = value.split('~');
    if (!list || !mac) return [];
    const want = Buffer.from(sign(list));
    const got = Buffer.from(mac);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return [];
    return list.split('.').filter(id => ID_PATTERN.test(id));
  };
  // The review kit's one-time "Saved." / "Removed." notice (review 4 item 7): a cookie for this report's path only,
  // two minutes long, HttpOnly, cleared when the report reads it. It holds only the report id, one word and (review 5
  // item B2) an HMAC of the two made with the grader secret, so only this server can say "Saved." or "Removed.".
  const REVIEW_NOTICE_COOKIE = 'fap_rk';
  const noticeMac = (id, what) => createHmac('sha256', String(secret())).update(`review-notice:${id}.${what}`).digest('base64url');
  const reviewNoticeCookie = (id, what, { clear = false } = {}) => `${REVIEW_NOTICE_COOKIE}=${clear ? '' : `${id}.${what}.${noticeMac(id, what)}`}; Path=/grade/${id}; HttpOnly; SameSite=Lax; Max-Age=${clear ? 0 : 120}${production() ? '; Secure' : ''}`;
  const reviewNoticeOf = (req, id) => {
    const value = readCookie(req.headers.cookie, REVIEW_NOTICE_COOKIE);
    if (typeof value !== 'string') return '';
    const [cookieId, what, mac, extra] = value.split('.');
    if (extra !== undefined || cookieId !== id || (what !== 'saved' && what !== 'removed') || typeof mac !== 'string') return '';
    const want = Buffer.from(noticeMac(id, what));
    const got = Buffer.from(mac);
    return want.length === got.length && timingSafeEqual(want, got) ? what : '';
  };
  const mineCookie = ids => {
    const list = ids.filter(id => ID_PATTERN.test(id)).slice(0, MINE_MAX).join('.');
    return `${MINE_COOKIE}=${list}~${sign(list)}; Path=/grade; HttpOnly; SameSite=Lax; Max-Age=${90 * 24 * 60 * 60}${production() ? '; Secure' : ''}`;
  };
  // The owner is never limited (11.3): the admin token, or the short /grade cookie a signed-in admin's browser gets.
  const isAdmin = req => Boolean(ctx.config.adminToken)
    && (tokenMatches(req.headers.authorization, ctx.config.adminToken) || isGradeAdmin(req, ctx.config.adminToken, now()));

  // Google's live answer: at most 3 per Grade in total (counted on the stored Grade as `liveAnswers`).
  const liveAnswersUsed = g => (Number.isInteger(g?.liveAnswers) && g.liveAnswers > 0 ? g.liveAnswers : 0);
  // The cap lasts for the life of the report, so "try again tomorrow" would not help: no Retry-After.
  const liveCapReached = (res, id) => html(res, 429, messagePage(
    'That is all for this report',
    "You've seen Google's live answer 3 times for this report. Run a new check to see it again.",
    { href: `/grade/${id}`, text: 'Back to the report' },
    // Judge fixes part 2 item G: the visible heading uses a contraction; the page title is unchanged.
    { heading: "That's all for this report" },
  ));

  /**
   * True only for a GET of exactly `/grade` or `/grade/about` with no query string at all, as it was sent
   * (`originalUrl`): a bare "?", a trailing "/", any other path and any other method (HEAD included) keep
   * `noindex, nofollow`.
   */
  const isOpenPage = req => req.method === 'GET' && OPEN_PATHS.has(req.originalUrl);

  /** The canonical address of an open page, from the configured base address only (never the request's Host). */
  const canonicalFor = p => canonicalUrl(ctx.config, p);

  // Off switch, then headers for every /grade response.
  router.use('/grade', (req, res, next) => {
    if (ctx.config.graderEnabled === false) {
      // Off: fall through to the site's 404, which must still keep /grade out of search and out of caches.
      res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
      return next('router');
    }
    // Every /grade response sends no referrer and is never cached. Only the two open pages (see isOpenPage) are
    // left without `noindex, nofollow`.
    res.set({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
    if (!isOpenPage(req)) res.set('X-Robots-Tag', 'noindex, nofollow');
    return next();
  });

  // ---- the form ---------------------------------------------------------------------------
  const formPage = (res, status, { values = {}, errors = {}, indexable = false, prefilled = false } = {}) => html(res, status, gradeFormPage({
    values, errors, prefilled, stamp: signFormStamp(secret(), now()), categories: ctx.store.getCategories(),
    // Empty (no widget) unless both Turnstile keys are set.
    turnstileSiteKey: ctx.turnstile?.siteKey ?? '',
    // Only the plain first render, and only when the headers above left out noindex.
    indexable, canonical: indexable ? canonicalFor('/grade') : '',
  }));

  /** A failure on one of the two open pages must not leave the error reply without noindex (V97). */
  const closeOnError = (res, next, err) => {
    if (!res.headersSent) res.set('X-Robots-Tag', 'noindex, nofollow');
    return next(err);
  };

  router.get('/grade', async (req, res, next) => {
    try {
      // "Run a new check" on a partial score (V157): `/grade?from=<Grade_Id>` shows the form with that business's
      // details filled in, the same fields the form takes. Nothing is asked or spent by opening it. It has a query
      // string, so it is never an open page (noindex), and the details are never put in the address itself.
      const from = typeof req.query.from === 'string' ? req.query.from : '';
      let values = {};
      if (ID_PATTERN.test(from)) {
        const earlier = await ctx.grader.get(from);
        const i = earlier?.input;
        // Only a finished check fills the form (done, or failed): a Grade still running gives the plain form (V168).
        if (i && typeof i === 'object' && (earlier.status === 'done' || earlier.status === 'failed')) {
          values = {
            // Judge fixes part 1 item 3: the page the owner typed, so a new check reads it again.
            name: i.name, city: i.city, state: i.state, service: i.service, website: typedWebsite(i), about: i.about ?? '',
            noStorefront: i.noStorefront === true,
          };
        }
      }
      // A form filled in from an earlier check says so (V214).
      return formPage(res, 200, { values, indexable: isOpenPage(req), prefilled: Object.keys(values).length > 0 });
    } catch (err) {
      return closeOnError(res, next, err);
    }
  });

  router.post('/grade', form, async (req, res, next) => {
    try {
      const body = req.body ?? {};
      const checked = normalizeGradeInput(body);
      const honeypot = typeof body.nickname === 'string' && body.nickname.trim() !== '';
      if (honeypot || !checkFormStamp(secret(), body.t, now()).ok) {
        return formPage(res, 422, {
          values: checked.values, errors: { form: "That didn't go through. Please check your details and send the form again." },
        });
      }
      if (!checked.ok) return formPage(res, 422, { values: checked.values, errors: checked.errors });

      // The human check: after the form checks, before any limit count, AI call or website fetch.
      if (ctx.turnstile) {
        let verdict;
        try {
          verdict = await ctx.turnstile.verify(body['cf-turnstile-response'], req.ip);
        } catch {
          verdict = 'unreachable';
        }
        if (verdict === 'failed') {
          ctx.gradeGuard?.turnedAway('human');
          return formPage(res, 422, { values: checked.values, errors: { humanCheck: HUMAN_CHECK_FAILED } });
        }
        // Only a real "ok" counts as a pass; a check let through below does not.
        if (verdict === 'ok') ctx.gradeGuard?.passed();
        // A problem on Cloudflare's side or with our key must not turn real owners away; the limits still apply.
        if (verdict === 'unreachable' || verdict === 'misconfigured') {
          process.stderr.write(`[grader] turnstile=${verdict}\n`);
          if (verdict === 'misconfigured') ctx.gradeGuard?.misconfigured();
        }
      }

      const admin = isAdmin(req);

      // Per address (5 an hour, 6 a day) and per network (20 a day by default). One refused rule counts none of them.
      const addressRules = [
        { key: `grade:${req.ip}`, ...RULES.grade },
        { key: `grade-day:${req.ip}`, ...RULES['grade-day'] },
      ];
      const networkRule = {
        key: `grade-network:${networkKey(req.ip)}`,
        ...RULES['grade-network'],
        limit: ctx.config.gradeNetworkPerDay ?? RULES['grade-network'].limit,
      };
      // These three rules use their own limiter, so busy routes such as /mcp cannot push their keys out.
      // Looking first (peek records nothing) tells whether the network is full.
      const networkFull = !ctx.gradeLimiter.peek(networkRule.key, networkRule).allowed;
      const limited = ctx.gradeLimiter.consumeAll([...addressRules, networkRule]);
      if (!limited.allowed) {
        ctx.gradeGuard?.turnedAway(networkFull ? 'network' : 'limit');
        return networkFull
          ? tooManyNetwork(res, limited.retryAfterSeconds)
          : tooMany(res, limited.retryAfterSeconds);
      }

      // Fair use (high-tech-look Requirement 11): one check with AI per business in GRADE_AI_REPEAT_DAYS days. Asked
      // after the human check and the per-address and per-network limits (batch 3 X15), so nobody can ask "was this
      // business checked" without limits. "Check again" (website only) is a different route.
      if (!admin) {
        const repeat = await ctx.grader.repeatCheck?.(checked.input);
        if (repeat) {
          const mine = mineIds(req).includes(repeat.gradeId);
          return html(res, 200, repeatCheckPage({ ...repeat, showLink: mine }));
        }
      }

      // X6: a check the admin ran is marked, so it never limits the business's real owner.
      const id = await ctx.grader.start(checked.input, { byAdmin: admin });
      ctx.gradeGuard?.started();
      // The browser that ran the check is the only one that may ask for Google's live answer.
      res.append('Set-Cookie', setCookieHeader(secret(), 'ran', id, { production: production() }));
      res.append('Set-Cookie', mineCookie([id, ...mineIds(req).filter(x => x !== id)]));
      return res.redirect(303, `/grade/${id}`);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/grade/about', (req, res, next) => {
    try {
      const indexable = isOpenPage(req);
      return html(res, 200, aboutPage({
        contactEmail: ctx.config.contactEmail ?? '', userAgent: ctx.graderUserAgent ?? '',
        mainAsks: ctx.config.gradeMainAsks,
        indexable, canonical: indexable ? canonicalFor('/grade/about') : '',
      }));
    } catch (err) {
      return closeOnError(res, next, err);
    }
  });

  // ---- one Grade ---------------------------------------------------------------------------
  const notFound = res => html(res, 404, notFoundPage());

  /** The stored Grade, or undefined (a malformed id never reaches the store). */
  const load = async id => (ID_PATTERN.test(id) ? ctx.grader.get(id) : undefined);

  const reportOptions = (req, grade, extra = {}) => ({
    unlocked: hasCookie('unlock', grade.id, req),
    leadGate: leadGate(),
    contactEmail: ctx.config.contactEmail ?? '',
    opened: req.query.opened === '1',
    // The button goes away once the report's 3 live answers are used.
    googleLive: Boolean(ctx.googleLive) && liveAnswersUsed(grade) < LIVE_ANSWERS_MAX,
    requester: hasCookie('ran', grade.id, req),
    rechecking: recheckIsRunning(grade, now()),
    // Second opinions still answering: the report says so and refreshes until they arrive.
    secondPending: ctx.grader.secondPending(grade.id),
    now: now(),
    ...extra,
  });

  router.get('/grade/:id/status.json', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!ID_PATTERN.test(id)) return res.status(404).json({ error: 'Not found' });
      const grade = ctx.grader.peek(id) ?? await ctx.grader.get(id);
      if (!grade) return res.status(404).json({ error: 'Not found' });
      const status = ctx.grader.isStale(grade, now()) ? 'failed' : grade.status;
      return res.json({
        status,
        steps: Array.isArray(grade.steps) ? grade.steps : [],
        done: status !== 'running',
        // Only present while the check waits in line behind GRADE_MAX_RUNNING others.
        ...(grade.queued === true && status === 'running' ? { queued: true } : {}),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/grade/:id', async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      if (grade.status === 'failed' || ctx.grader.isStale(grade, now())) {
        return html(res, 200, failedPage(grade, {
          stamp: signFormStamp(secret(), now()),
          turnstileSiteKey: ctx.turnstile?.siteKey ?? '',
        }));
      }
      // The in-memory copy knows whether this check is still waiting in line.
      if (grade.status === 'running') return html(res, 200, scanPage(ctx.grader.peek(grade.id) ?? grade));

      const opts = reportOptions(req, grade);
      const full = !opts.leadGate || opts.unlocked;
      // The review kit's "Saved." line right after a save (reader 14), and "Removed." after a removal, each only when
      // the stored link agrees (review 2 item 2), and once only (review 4 item 7): the one-time cookie is read and
      // cleared here; the address alone never shows either line.
      const notice = reviewNoticeOf(req, grade.id);
      if (notice) {
        res.append('Set-Cookie', reviewNoticeCookie(grade.id, '', { clear: true }));
        const hasLink = typeof grade.reviewLink === 'string' && grade.reviewLink !== '';
        if (notice === 'saved' && hasLink) opts.reviewLinkSaved = true;
        if (notice === 'removed' && !hasLink) opts.reviewLinkRemoved = true;
      }
      // With the gate off (or an unlocked visitor whose questions never started), the first view starts the extra AI questions.
      // Not after the daily limit: the extra questions are never asked then (V162), so there is nothing to start (V169).
      if (full && !grade.extraAiStartedAt && grade.aiMain?.state !== 'limit') {
        ctx.grader.startExtraQuestions(grade.id).catch(() => {
          process.stderr.write(`[grader] extra-ai-failed id=${grade.id}\n`);
        });
      }
      // The monthly watch's opt-in (add-on): only in the full report, only when on and the business claimed a listing.
      if (full) {
        const watch = await watchOfferFor(ctx, grade);
        if (watch) opts.watch = watch;
      }
      return html(res, 200, reportPage(grade, opts));
    } catch (err) {
      return next(err);
    }
  });

  // ---- unlock -----------------------------------------------------------------------------------
  router.post('/grade/:id/unlock', form, async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade || grade.status !== 'done') return notFound(res);
      const back = `/grade/${grade.id}?opened=1#full-report`;
      if (hasCookie('unlock', grade.id, req)) return res.redirect(303, back);

      const body = req.body ?? {};
      const name = cleanLine(body.name);
      const email = normalizeEmail(body.email);
      const phone = normalizePhone(body.phone);
      const okToContact = typeof body.okToContact === 'string' && body.okToContact !== '';
      const errors = {};
      if (name === '' || Array.from(name).length > 100) errors.name = 'Type your name.';
      if (email === '') errors.email = 'Type a real email address, like name@example.com.';
      if (phone === '') errors.phone = 'Type a 10-digit phone number, like (615) 555-0100.';
      if (Object.keys(errors).length > 0) {
        const values = { name, email: cleanLine(body.email), phone: cleanLine(body.phone), okToContact };
        return html(res, 422, reportPage(grade, reportOptions(req, grade, {
          unlocked: false, leadValues: values, leadErrors: errors,
        })));
      }

      // Only a form that would be accepted counts toward the limit; typos do not.
      const limited = ctx.rateLimiter.consume(`grade-unlock:${req.ip}`, RULES['grade-unlock']);
      if (!limited.allowed) return tooMany(res, limited.retryAfterSeconds);

      const stored = await ctx.grader.unlock(grade.id, { name, email, phone, okToContact });
      if (!stored) return notFound(res);
      res.append('Set-Cookie', setCookieHeader(secret(), 'unlock', grade.id, { production: production() }));
      return res.redirect(303, back);
    } catch (err) {
      return next(err);
    }
  });

  // ---- claim the free page ---------------------------------------------------------------------------
  router.post('/grade/:id/claim', async (req, res, next) => {
    try {
      const { id } = req.params;
      if (!ID_PATTERN.test(id)) return notFound(res);
      const limited = ctx.rateLimiter.consume(`rise:${req.ip}`, RULES.rise);
      if (!limited.allowed) return tooMany(res, limited.retryAfterSeconds);

      const claimedDraftId = readClaimedDraftId(secret(), id, req.headers.cookie);
      const result = await ctx.grader.claim(id, { claimedDraftId });
      if (result.status === 404) return notFound(res);
      if (result.created) {
        res.append('Set-Cookie', claimCookieHeader(secret(), id, result.draftId, { production: production() }));
      }
      return res.redirect(303, `/rise/drafts/${encodeURIComponent(result.draftId)}`);
    } catch (err) {
      return next(err);
    }
  });

  // ---- check again -------------------------------------------------------------------------------------------
  // ---- Requirement 13: download for clients, and "Prepared by" (full report only, same access rule) ----------------

  const fullAccess = (req, grade) => grade?.status === 'done' && (!leadGate() || hasCookie('unlock', grade.id, req));

  router.get('/grade/:id/print', async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      if (!fullAccess(req, grade)) return res.redirect(303, `/grade/${grade.id}`);
      return html(res, 200, printPage(grade, reportOptions(req, grade, { unlocked: true })));
    } catch (err) {
      return next(err);
    }
  });

  router.get('/grade/:id/data.csv', async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      if (!fullAccess(req, grade)) return res.redirect(303, `/grade/${grade.id}`);
      res.set('Content-Disposition', `attachment; filename="ai-visibility-check-${grade.id}.csv"`);
      return res.status(200).type('text/csv; charset=utf-8').send(reportCsvFor(grade));
    } catch (err) {
      return next(err);
    }
  });

  // ---- the review kit (addon-review-kit) ------------------------------------------------------------------------
  // The owner's Google review link: same access rule as the fix kit. Rate limits per client (review 2 item 9): a
  // refused link counts against its own allowance of 10 an hour (`grade-review-link-refused`); a save or a removal
  // counts against the unlock allowance of 5 an hour. So an owner who mistypes twice can still save. The link is
  // removed only when the field is present, is one string, and is empty after trimming ASCII spaces; a missing field,
  // an empty body, reviewLink[]=... or reviewLink[a]=... are refused and never delete the stored link (review 2 item 1).
  // The link is never fetched or followed.
  router.post('/grade/:id/review-link', form, async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      if (!fullAccess(req, grade)) return res.redirect(303, `/grade/${grade.id}`);
      const value = req.body?.reviewLink;
      const refuse = shownValue => {
        const limited = ctx.rateLimiter.consume(`grade-review-link-refused:${req.ip}`, RULES['grade-review-link-refused']);
        if (!limited.allowed) return tooMany(res, limited.retryAfterSeconds);
        return html(res, 422, reportPage(grade, reportOptions(req, grade, {
          unlocked: true, reviewLinkError: LINK_ERROR, reviewLinkValue: shownValue,
        })));
      };
      // Not one string (missing, repeated, or a bracketed name such as reviewLink[]): refused.
      if (typeof value !== 'string') return refuse('');
      const empty = /^[ \t\r\n]*$/u.test(value);
      // Review 4 item 6: an empty box with nothing stored changes nothing, shows no line and is not counted as a save.
      const hadLink = typeof grade.reviewLink === 'string' && grade.reviewLink !== '';
      if (empty && !hadLink) return res.redirect(303, `/grade/${grade.id}#review-kit`);
      // The raw text, before trimming, is checked (review 2 item 4).
      if (!empty && reviewLinkHref(value) === '') return refuse(cleanLine(value).slice(0, 1000));
      const limited = ctx.rateLimiter.consume(`grade-review-link:${req.ip}`, RULES['grade-unlock']);
      if (!limited.allowed) return tooMany(res, limited.retryAfterSeconds);
      const stored = await ctx.grader.setReviewLink(grade.id, empty ? '' : value);
      if (!stored.ok) return stored.reason === 'invalid' ? refuse(cleanLine(value).slice(0, 1000)) : notFound(res);
      // The "Saved." or "Removed." line shows once (review 4 item 7): a short-lived cookie that the report clears when
      // it reads it, never a marker in the address. It still shows only when the stored link agrees (review 2 item 2).
      res.append('Set-Cookie', reviewNoticeCookie(grade.id, stored.removed ? 'removed' : 'saved'));
      return res.redirect(303, `/grade/${grade.id}#review-kit`);
    } catch (err) {
      return next(err);
    }
  });

  // The printable review card: the same access rule as the print page.
  router.get('/grade/:id/review-card', async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      if (!fullAccess(req, grade)) return res.redirect(303, `/grade/${grade.id}`);
      return html(res, 200, reviewCardPage(grade));
    } catch (err) {
      return next(err);
    }
  });

  // The fix pack as plain text (addon-fix-pack requirement 8): the same access rule as data.csv.
  router.get('/grade/:id/fix-pack.txt', async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      if (!fullAccess(req, grade)) return res.redirect(303, `/grade/${grade.id}`);
      res.set('Content-Disposition', `attachment; filename="fix-pack-${grade.id}.txt"`);
      return res.status(200).type('text/plain; charset=utf-8').send(fixPackTextFor(grade));
    } catch (err) {
      return next(err);
    }
  });

  router.post('/grade/:id/prepared-by', form, async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      const back = `/grade/${grade.id}#full-report`;
      if (!fullAccess(req, grade)) return res.redirect(303, `/grade/${grade.id}`);
      const limited = ctx.rateLimiter.consume(`grade-prepared:${req.ip}`, RULES['grade-unlock']);
      if (!limited.allowed) return tooMany(res, limited.retryAfterSeconds);
      await ctx.grader.setPreparedBy(grade.id, req.body?.preparedBy);
      return res.redirect(303, back);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/grade/:id/recheck', async (req, res, next) => {
    try {
      const grade = await load(req.params.id);
      if (!grade) return notFound(res);
      const back = `/grade/${grade.id}`;
      const full = !leadGate() || hasCookie('unlock', grade.id, req);
      if (!full || grade.status !== 'done' || !grade.input.website) return res.redirect(303, back);

      const limited = ctx.rateLimiter.consumeAll([
        { key: `grade-recheck:${req.ip}`, ...RULES['grade-recheck'] },
        { key: `grade-recheck-grade:${grade.id}`, ...RULES['grade-recheck-grade'] },
      ]);
      if (!limited.allowed) {
        // Pressed again within the 2 minutes this report allows: say that, and go back to the report (V138).
        // The limits themselves are unchanged; only the page differs.
        const justChecked = ctx.rateLimiter.peek(`grade-recheck-grade:${grade.id}`, RULES['grade-recheck-grade']);
        if (!justChecked.allowed) {
          res.set('Retry-After', String(limited.retryAfterSeconds));
          return html(res, 429, messagePage('Please wait', 'You just checked again. Please wait two minutes.', { href: back, text: 'Back to the report' }));
        }
        return tooMany(res, limited.retryAfterSeconds);
      }

      await ctx.grader.recheck(grade.id);
      return res.redirect(303, back);
    } catch (err) {
      return next(err);
    }
  });

  // ---- Google's live answer ---------------------------------------------------------------------------------------
  // Shown once, only to the browser that ran the check. Never stored, logged, matched or scored.
  router.post('/grade/:id/google-live', async (req, res, next) => {
    try {
      if (!ctx.googleLive) return notFound(res);
      const grade = await load(req.params.id);
      if (!grade || grade.status !== 'done') return notFound(res);
      if (!hasCookie('ran', grade.id, req)) {
        return html(res, 403, messagePage('Not available', "Google's live answer is private to the person who ran the check.", { href: `/grade/${grade.id}`, text: 'Back to the report' }));
      }

      // A quick look first: a report that has used its 3 live answers makes no call and counts nothing.
      if (liveAnswersUsed(grade) >= LIVE_ANSWERS_MAX) return liveCapReached(res, grade.id);

      const limited = ctx.rateLimiter.consumeAll([
        { key: `grade-google:${req.ip}`, ...RULES['grade-google'] },
        { key: `grade-google-grade:${grade.id}`, ...RULES['grade-google-grade'] },
      ]);
      if (!limited.allowed) return tooMany(res, limited.retryAfterSeconds);

      const peek = ctx.aiBudget.peek({ kind: 'grade' });
      if (peek.remaining <= SECOND_OPINION_RESERVE || ctx.aiBudget.consume({ kind: 'grade' }).allowed !== true) {
        res.set('Retry-After', String(peek.retryAfterSeconds ?? 3600));
        // Judge fixes part 2 item G: the visible text uses contractions; the page title stays "That is all for today" (V142).
        return html(res, 429, messagePage('That is all for today', "We're keeping the rest of today's AI checks for new reports. Please try again tomorrow.", { href: `/grade/${grade.id}`, text: 'Back to the report' }, { heading: "That's all for today" }));
      }

      // The budget accepted the call. Only now is the Grade's own count checked and raised, in one stored
      // update, so two requests at the same moment cannot both see 2 and make 4. A call the budget refused
      // never used one of the owner's 3; a call that then fails at Google still counts (it was paid for).
      let outcome = 'missing';
      try {
        await ctx.store.collection('grades').update(list => {
          const stored = Array.isArray(list) ? list.find(x => x && x.id === grade.id) : undefined;
          if (!stored) return;
          const used = liveAnswersUsed(stored);
          if (used >= LIVE_ANSWERS_MAX) {
            outcome = 'full';
            return;
          }
          stored.liveAnswers = used + 1;
          outcome = 'counted';
        });
      } catch (err) {
        ctx.aiBudget.refund?.({ kind: 'grade' });
        throw err;
      }
      if (outcome !== 'counted') {
        // Not made: give the call back to the day's allowance.
        ctx.aiBudget.refund?.({ kind: 'grade' });
        return outcome === 'full' ? liveCapReached(res, grade.id) : notFound(res);
      }

      ctx.gradeGuard?.watch(); // the call above was counted
      res.set({ 'Cache-Control': 'no-store', 'Content-Security-Policy': LIVE_CSP });
      let answer;
      try {
        answer = await ctx.googleLive.ask({ prompt: freeQuestion(grade.input), signal: AbortSignal.timeout(LIVE_TIMEOUT_MS) });
      } catch {
        process.stderr.write(`[grader] google-live-failed id=${grade.id}\n`);
        return html(res, 502, messagePage("Google's AI didn't answer this time", 'Please try again in a little while.', { href: `/grade/${grade.id}`, text: 'Back to the report' }));
      }
      return html(res, 200, googleLivePage({
        grade, text: String(answer?.text ?? ''), sources: answer?.sources, suggestionsHtml: typeof answer?.suggestionsHtml === 'string' ? answer.suggestionsHtml : '',
      }));
    } catch (err) {
      return next(err);
    }
  });

  // Anything else under /grade is a plain 404 with the same headers.
  router.use('/grade', (req, res) => notFound(res));

  return router;
}
