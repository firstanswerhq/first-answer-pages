/**
 * agency-report.js: the agency-grade parts of the full report (high-tech-look Requirement 13), from data the check
 * already has. No new paid call; nothing here changes the score.
 *
 *  - shareOfVoice: every business named across the answers that came back, with how many answers named it (13.1).
 *  - sitesUsed: the sites the answers listed as their sources, and directories AI read that the website doesn't link
 *    to (13.2). Only sources in the stored data are ever shown.
 *  - evidence: the AI, model, time and live web search of one answer (13.3).
 *  - reportCsv: one row per health row and one per answer (13.4).
 *  - cleanPreparedBy: the optional "Prepared by" name, text only, 60 characters at most (13.5).
 *
 * Pure functions. Every value shown on a page goes through escapeHtml where it is written.
 */

import { normalizeForMatch } from './seance.js';
import { registeredDomain, sameSite, pageKey, SHARED_DOMAINS } from './name-match.js';
import { formatRunTime } from './seance-html.js';
import { listName, isOwnerName, mergeKey } from './competitor-name.js';
import { plainName } from './text-clean.js';
import { createNameGroups, isStreetAddress } from './answer-names.js';

/** The answers that came back with text: the same set for share of voice, sites, and the CSV (batch 4 Y4). */
export const answersOf = grade => (Array.isArray(grade?.ai) ? grade.ai : [])
  .filter(a => a && typeof a === 'object' && !Array.isArray(a) && typeof a.answer === 'string' && a.answer.trim() !== '');

/**
 * 13.1: every business named across the answers that came back. The checked business is always a row, even at 0.
 * Names come only from what each answer already listed (`competitors`, and `named` for the business itself).
 * @returns {{ total: number, rows: Array<{ name: string, count: number, own: boolean }> }}
 */
export function shareOfVoice(grade) {
  const { answers, groups, counts } = voiceGroups(grade);
  const rows = [...counts.values()]
    .map(r => (r.own ? r : { name: groups.shown(r.id), count: r.count, own: false }))
    .sort((x, y) => y.count - x.count || (x.own ? -1 : y.own ? 1 : x.name.localeCompare(y.name)));
  return { total: answers.length, rows };
}

/**
 * Judge fixes part 2d item 2: one business, one spelling on a report. The spelling "Who AI named" shows for a listed
 * name (the most used of its spellings; ties: the longer), so an answer's own list and its summary line show the same
 * one. A name that isn't another business comes back unchanged.
 * @returns {(name: string) => string}
 */
export function spellingFor(grade) {
  const { groups } = voiceGroups(grade);
  return name => {
    const id = groups.peek(name, mergeKey(name));
    return id === -1 ? name : (groups.shown(id) || name);
  };
}

/** The groups behind "Who AI named": every answer's listed names, in answer order. */
function voiceGroups(grade) {
  const answers = answersOf(grade);
  // Review 5 item A7: the owner's name as one plain line (no direction or tag characters).
  const rawOwn = String(grade?.input?.name ?? '');
  const ownName = plainName(rawOwn);
  const ownKey = normalizeForMatch(ownName);
  // Part 2d item 1: the same service, city, state and website as the answer reader.
  const ctx = { city: grade?.input?.city, state: grade?.input?.state, service: grade?.input?.service, website: grade?.input?.website };
  // Judge fixes part 2 item B: two spellings of one business ("Perenn", "Perenn Bakery") are one row, counted once per
  // answer and shown under the spelling used most (the same groups as "The other businesses AI named").
  const groups = createNameGroups(ctx);
  const counts = new Map();
  counts.set('\u0000own', { name: ownName, count: 0, own: true });
  for (const a of answers) {
    const seen = new Set();
    if (a.named === true) seen.add('\u0000own');
    for (const raw of Array.isArray(a.competitors) ? a.competitors : []) {
      if (typeof raw !== 'string' || raw.trim() === '') continue;
      const key = normalizeForMatch(raw);
      if (!key) continue;
      if (key === ownKey) {
        seen.add('\u0000own');
        continue;
      }
      // Review 5 item A6: a near-misspelling of the owner's own name ("Zephyr Plumbng") is not another business.
      // It is left out of the table rather than counted for the owner, so the "you" row stays the AI's own count.
      // Judge fixes part 2 item A: nor is the owner's name written shorter ("Hyde Brothers").
      if (isOwnerName(raw, rawOwn, ctx)) continue;
      // Judge fixes part 2 item C: a street address is never a business.
      if (isStreetAddress(raw, ctx)) continue;
      // Review 4 item 1, review 5 item A1: answer text that is not a business name ("Rooter-Man (Avoid", "Top pick")
      // is never a row, here, in "The other businesses AI named" or in an answer's own list (one helper).
      const name = listName(raw);
      if (!name) continue;
      const id = groups.add(name, mergeKey(name));
      seen.add(id);
      if (!counts.has(id)) counts.set(id, { id, name, count: 0, own: false });
    }
    for (const id of seen) counts.get(id).count += 1;
  }
  return { answers, groups, counts };
}

/** Directories profile-links already recognizes, with the signal that says whether the website links to them. */
const DIRECTORIES = Object.freeze([
  { domain: 'yelp.com', name: 'Yelp', link: 'yelp', page: 'a Yelp page' },
  { domain: 'facebook.com', name: 'Facebook', link: 'facebook', page: 'a Facebook page' },
  { domain: 'instagram.com', name: 'Instagram', link: 'instagram', page: 'an Instagram page' },
  { domain: 'tiktok.com', name: 'TikTok', link: 'tiktok', page: 'a TikTok page' },
  // Batch 4 Y3: only a Google Business Profile or Maps page counts for this line, never any google.com page.
  { domain: 'google.com', name: 'Google', link: 'google', page: 'your Google profile', profileOnly: true },
]);

/** True for a Google Business Profile or Maps address (maps.google.com, business.google.com, google.com/maps, g.page, maps.app.goo.gl). */
export function isGoogleProfileUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol)) return false;
  const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (host === 'maps.google.com' || host === 'business.google.com' || host === 'g.page' || host === 'maps.app.goo.gl') return true;
  // Batch 5 Z2: only Google's own domains (google.com, google.de, google.co.uk, google.com.au), never google.evil.com.
  return GOOGLE_HOST.test(host) && /^\/maps(?:\/|$)/i.test(u.pathname);
}

const GOOGLE_HOST = /^google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/**
 * True when a source is the business's own website (batch 4 Y1). An own domain matches by `sameSite`. On a shared host
 * (a Facebook page as the website) only the business's own page matches, never every page on that host.
 */
function ownSource(input, url) {
  const website = input?.website ?? '';
  if (!website) return false;
  if (sameSite(website, url)) return true;
  if (!SHARED_DOMAINS.has(registeredDomain(website))) return false;
  const page = pageKey(String(input?.websitePage ?? ''));
  return page !== '' && page === pageKey(url);
}

/**
 * 13.2: the sites AI used, from the `sources` stored on each answer (never anything else).
 * @returns {{ hasSources: boolean, rows: Array<{ domain: string, url: string, count: number, own: boolean }>, gaps: string[] }}
 */
export function sitesUsed(grade) {
  const all = answersOf(grade);
  // Batch 5 K3: only answers that really ran a live web search have cited sites. Sources stored on an answer that
  // answered from memory are never shown, so a site list never sits next to "without a live web search".
  const answers = all.filter(a => a.webSearch === true);
  const fromMemory = all.some(a => a.webSearch !== true && Array.isArray(a.sources) && a.sources.length > 0);
  const input = grade?.input ?? {};
  const sharedSite = SHARED_DOMAINS.has(registeredDomain(String(input.website ?? '')));
  const byKey = new Map();
  const domainAnswers = new Map(); // registered domain -> answers that cited any page there (for the gap lines)
  let googleProfileAnswers = 0;
  for (const a of answers) {
    const seen = new Set();
    const domains = new Set();
    let googleProfile = false;
    for (const s of Array.isArray(a.sources) ? a.sources : []) {
      if (!s || typeof s.url !== 'string' || !/^https?:\/\//i.test(s.url)) continue;
      const domain = registeredDomain(s.url);
      if (!domain) continue;
      if (isGoogleProfileUrl(s.url)) googleProfile = true;
      domains.add(domain);
      // Batch 5 Z1: on a shared host, the business's own page is its own row (keyed by the page); every other page on
      // that host stays in the plain domain row, never "(your website)".
      const ownPage = sharedSite && ownSource(input, s.url);
      const key = ownPage ? `page:${pageKey(s.url)}` : domain;
      if (!byKey.has(key)) byKey.set(key, { domain: ownPage ? pageKey(s.url) : domain, url: s.url, count: 0, own: ownPage });
      const row = byKey.get(key);
      // An own (not shared) domain: the row is the business's website (Y1).
      if (!ownPage && !sharedSite && !row.own && ownSource(input, s.url)) row.own = true;
      if (seen.has(key)) continue;
      seen.add(key);
      row.count += 1;
    }
    for (const d of domains) domainAnswers.set(d, (domainAnswers.get(d) ?? 0) + 1);
    if (googleProfile) googleProfileAnswers += 1;
  }
  const rows = [...byKey.values()].sort((x, y) => y.count - x.count || x.domain.localeCompare(y.domain));
  const links = grade?.signals?.links ?? {};
  const gaps = [];
  for (const d of DIRECTORIES) {
    // Only when we know the website doesn't link there (a checked "Not linked"), never a guess.
    if (links[d.link]?.status !== 'partly') continue;
    // Google: the answers that cited a profile or Maps page (g.page and maps.app.goo.gl have no google.com row).
    // The others: the answers that cited any page on that site, the own page included (Z1).
    const count = d.profileOnly ? googleProfileAnswers : (domainAnswers.get(d.domain) ?? 0);
    if (count === 0) continue;
    const forWhat = count === 1 ? 'for one answer' : `for ${count} answers`;
    gaps.push(`AI read ${d.name} ${forWhat}. Your website doesn't link to ${d.page}.`);
  }
  return { hasSources: rows.length > 0, rows, gaps, searchAnswers: answers.length, fromMemory };
}

const EVIDENCE_DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric' });

/**
 * A date as "Nov 24, 2026" (the Chicago day). Final read item 35: times on the report show the date only, with no
 * time zone letters (this replaces batch 6 item 6's "12:00 PM CST").
 */
export function evidenceTime(iso) {
  if (typeof iso !== 'string' || !Number.isFinite(Date.parse(iso))) return '';
  return EVIDENCE_DAY.format(new Date(iso));
}

/**
 * 13.3: one answer's evidence, in plain words: who answered, the model, when, and whether it searched the web live.
 * Batch 6 item 6: "Evidence: Claude claude-sonnet-4-5, Nov 25, 2026, 7:23 PM CST, live web search on."
 * The exact question is the heading right above it on the page, and a column of its own in the CSV.
 */
export function evidence(a, label) {
  const model = typeof a?.model === 'string' && a.model.trim() !== '' ? ` ${a.model.trim()}` : '';
  const when = evidenceTime(a?.at);
  return `Evidence: ${label}${model}${when ? `, ${when}` : ''}, live web search ${a?.webSearch === true ? 'on' : 'off'}.`;
}

const CSV_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Batch 6 item 7b: a CSV date in Central time, "2026-11-25 19:23", no seconds or milliseconds; '' when unreadable. */
export function csvDate(iso) {
  if (typeof iso !== 'string' || !Number.isFinite(Date.parse(iso))) return '';
  const p = {};
  for (const part of CSV_TIME.formatToParts(new Date(iso))) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 13.5: the "Prepared by" name: text only, one line, 60 characters at most; '' to clear it. */
export const PREPARED_BY_MAX = 60;
export function cleanPreparedBy(value) {
  const text = String(value ?? '').replace(/\p{Cc}/gu, ' ').replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, PREPARED_BY_MAX).join('').trim();
}

/** One CSV cell: quoted when needed, and never read as a formula by a spreadsheet. */
export function csvCell(value) {
  let s = String(value ?? '');
  // Batch 6 nit 15: leading spaces or line breaks are looked past, so " =cmd" is guarded too.
  if (/^\s*[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Batch 5 K17: one header row first (nothing above it), and every row carries the report's own columns (business,
 * website, city, state, check date, score, prepared by), so an agency can stack many clients in one sheet.
 */
export const CSV_COLUMNS = Object.freeze([
  'business', 'website', 'city', 'state', 'check_date', 'score', 'prepared_by',
  'section', 'group', 'item', 'status', 'points_earned', 'points_possible', 'detail',
  'engine', 'model', 'web_search', 'question', 'named', 'answer', 'businesses_named', 'sites_cited', 'date',
]);

/**
 * 13.4 and K17: the report's data as CSV, the same facts as the page. Sections:
 *  - "check": one per scored check, with its area, status and points;
 *  - "health": one per health map row;
 *  - "answer": one per answer, with its text, the businesses it named and the sites it cited;
 *  - "named": one per business named across the answers, with how many answers named it;
 *  - "site": one per site the answers cited (live web search only), with how many answers cited it.
 * @param {{ report?: { business?: string, website?: string, city?: string, state?: string, checkDate?: string,
 *   score?: number|null }, preparedBy?: string, checks?: object[], health?: object[], answers?: object[],
 *   named?: object[], sites?: object[] }} data
 */
export function reportCsv({ report = {}, preparedBy = '', checks = [], health = [], answers = [], named = [], sites = [] }) {
  const meta = [
    report.business ?? '', report.website ?? '', report.city ?? '', report.state ?? '', csvDate(report.checkDate),
    Number.isInteger(report.score) ? String(report.score) : '', cleanPreparedBy(preparedBy),
  ];
  const row = rest => [...meta, ...rest].map(csvCell).join(',');
  const blank = n => Array.from({ length: n }, () => '');
  const lines = [CSV_COLUMNS.join(',')];
  for (const c of checks) {
    lines.push(row(['check', c.group, c.item, c.status, String(c.earned ?? ''), String(c.points ?? ''), c.detail ?? '', ...blank(9)]));
  }
  for (const r of health) {
    lines.push(row(['health', r.group, r.item, r.status, '', '', r.detail ?? '', ...blank(9)]));
  }
  for (const a of answers) {
    lines.push(row([
      'answer', '', '', '', '', '', '', a.engine, a.model ?? '', a.webSearch === true ? 'yes' : 'no', a.question,
      a.named ? 'yes' : 'no', a.answer ?? '', (a.businesses ?? []).join('; '), (a.sites ?? []).join('; '), csvDate(a.date),
    ]));
  }
  for (const n of named) {
    lines.push(row(['named', '', n.name, n.own ? 'you' : '', '', '', `${n.count} of ${n.total}`, ...blank(9)]));
  }
  for (const s of sites) {
    lines.push(row(['site', '', s.domain, s.own ? 'your website' : '', '', '', `${s.count} ${s.count === 1 ? 'answer' : 'answers'}`, ...blank(4), '', '', '', s.url ?? '', '']));
  }
  return `${lines.join('\r\n')}\r\n`;
}
