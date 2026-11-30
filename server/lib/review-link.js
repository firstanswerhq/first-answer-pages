/**
 * review-link.js: the one check every Google review link passes before the review kit stores, shows or encodes it
 * (addon-review-kit code fixes 2026-11-29 items 1 and 3, and review 2 of 2026-11-30 items 3, 4 and 6). Pure: nothing
 * is fetched or followed.
 *
 *  - reviewLinkHref(raw): the parsed address (`url.href`) of a pasted Google review link, or '' when it is refused.
 *    The same string is stored, shown in the four messages, printed on the card and put in the QR code.
 *  - siteReviewLinkHref(raw): the same check for a link read from the owner's website, which may hold non-ASCII
 *    letters ("Café"): it is checked and used in its percent-encoded form (`url.href`).
 *  - isReviewShaped(href): whether a Google link read from the owner's website is a review link (not, say, a
 *    "Get directions" link), so it may be used without the owner pasting it.
 */

import { reviewsLinkHost } from './listing-fields.js';

// A backslash, or anything that is not printable ASCII (spaces, control and direction-changing characters, full-width
// letters and every other non-ASCII character included).
const BAD_TEXT = /[^\x21-\x7E]|\\/u;
// Any character that is not ASCII, checked on the raw text before trimming (review 2 item 4): a leading BOM, a
// no-break space or U+2028 is refused, not trimmed away.
const NON_ASCII = /[^\x00-\x7F]/u;
// Exactly "https://" (in any letter case) and then a host character: "https:@g.page", "https:/@g.page",
// "https:///@g.page", "https:g.page" and "https:/g.page" are refused.
const STARTS_RIGHT = /^https:\/\/[a-z0-9]/iu;

/** The path with %xx decoded (letters and slashes), lower-cased, and runs of slashes made one. */
function plainPath(url) {
  let p = url.pathname;
  try {
    p = decodeURIComponent(p);
  } catch {
    // a broken %xx stays as it is; the checks below still run on the raw path
  }
  return p.toLowerCase().replace(/\/{2,}/gu, '/');
}

/**
 * A "Get directions" address, a bare Maps page or a Maps search: never a review page (review 2 item 3; final read
 * review 4 item 9: old-style directions with daddr= or saddr=, a bare /maps, and /maps/search/).
 */
function isDirections(url) {
  const p = plainPath(url);
  if (/^\/maps\/dir(?:\/|$)/u.test(p)) return true;
  if (/^\/maps\/?$/u.test(p)) return true;
  if (/^\/maps\/search(?:\/|$)/u.test(p)) return true;
  if (/^\/maps(?:\/|$)/u.test(p)) {
    for (const k of url.searchParams.keys()) if (['daddr', 'saddr'].includes(k.toLowerCase())) return true;
  }
  return false;
}

/**
 * A Google redirect address, on any host and in any letter case or encoding: never a review page. /url, /local_url
 * and /maps/url are refused with any suffix (";x", a trailing dot, an encoded slash before "url").
 */
function isRedirect(url) {
  const p = plainPath(url);
  if (p.startsWith('/url') || p.startsWith('/local_url') || p.startsWith('/maps/url')) return true;
  if (/^\/search(?:\/|$)/u.test(p) && [...url.searchParams.keys()].some(k => k.toLowerCase() === 'btni')) return true;
  return false;
}

/**
 * A Maps link or a short link that is not a review page (review 5 item B1): any maps.google.com link with daddr or
 * saddr, the bare maps.google.com host, and any Maps link whose path is not /maps/place/ or a writereview path (a map
 * position "/maps/@36.1,-86.7,15z", "/maps/embed", "?cid=1"); a g.page or maps.app.goo.gl link with no path.
 */
function isNotReviewPage(url) {
  const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.)/u, '');
  const p = plainPath(url);
  const bare = p === '' || p === '/';
  if (host === 'g.page' || host === 'maps.app.goo.gl') return bare;
  const maps = host === 'maps.google.com' || (/^google\.[a-z.]+$/u.test(host) && /^\/maps(?:\/|$)/u.test(p));
  if (!maps) return false;
  if (host === 'maps.google.com') {
    for (const k of url.searchParams.keys()) if (['daddr', 'saddr'].includes(k.toLowerCase())) return true;
    if (bare) return true;
  }
  // Ship item 7: /maps/place/ needs a place name after it ("/maps/place/" or "/maps/place/@36.1,..." alone is refused).
  return !(/^\/maps\/place\/[^/@\s]/u.test(p) || p.includes('writereview'));
}

/** The parameter names of the query and of the #fragment, lower-cased. */
function paramNames(url) {
  const names = new Set();
  for (const k of url.searchParams.keys()) names.add(k.toLowerCase());
  const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  for (const k of new URLSearchParams(hash).keys()) names.add(k.toLowerCase());
  return names;
}

/** The checks shared by pasted and site links, on text that is already plain printable ASCII. */
function checkedHref(text) {
  if (!STARTS_RIGHT.test(text)) return '';
  // An "@" before the path is a user part ("https://@g.page/..."), refused even when it is empty.
  const authority = /^https:\/\/([^/?#]*)/iu.exec(text)?.[1] ?? '';
  if (authority.includes('@')) return '';
  let url;
  try {
    url = new URL(text);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') return '';
  if (isDirections(url) || isRedirect(url) || isNotReviewPage(url)) return '';
  const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.)/u, '');
  // On the path as it was written (still encoded), so "/local%2F..." is refused (review 4 item 9).
  if (host === 'search.google.com' && !url.pathname.toLowerCase().startsWith('/local/')) return '';
  const href = url.href;
  return reviewsLinkHost(href) === 'google' ? href : '';
}

/**
 * The stored form of a pasted Google review link, or '' when it is refused: only ASCII in the raw text (checked
 * before trimming), exactly "https://" and a host, a Google review host (as `reviewsLinkHost` decides), plain
 * printable ASCII with no backslash, no user part (not even an empty "@"), no directions address and no Google
 * redirect path.
 * @param {unknown} raw
 * @returns {string}
 */
export function reviewLinkHref(raw) {
  if (typeof raw !== 'string' || NON_ASCII.test(raw)) return '';
  const text = raw.trim();
  if (text === '' || BAD_TEXT.test(text)) return '';
  return checkedHref(text);
}

/**
 * A Google link read from the owner's website, in its percent-encoded form (review 2 item 6), or ''. Non-ASCII
 * letters in the path are allowed here (the browser encodes them too); spaces, control and direction characters
 * are not.
 * @param {unknown} raw
 * @returns {string}
 */
export function siteReviewLinkHref(raw) {
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  if (text === '' || /[\s\p{Cc}\p{Cf}\\]/u.test(text)) return '';
  let href;
  try {
    href = new URL(text).href;
  } catch {
    return '';
  }
  return reviewLinkHref(href);
}

/**
 * True when a Google link read from the owner's website is a review link: g.page, maps.app.goo.gl, a /maps/place/
 * link, "writereview" in the path, "lrd" as a real parameter name in the query or the #fragment, or
 * search.google.com/local/. A "Get directions" link (/maps/dir/) is refused first, whatever else it holds; any other
 * Maps link is not a review link either.
 */
export function isReviewShaped(href) {
  let url;
  try {
    url = new URL(String(href ?? ''));
  } catch {
    return false;
  }
  if (isDirections(url)) return false;
  if (isRedirect(url)) return false;
  if (isNotReviewPage(url)) return false;
  const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.)/u, '');
  const path = plainPath(url);
  // search.google.com needs "/local/" as written, never an encoded "/local%2F" (review 4 item 9).
  if (host === 'search.google.com' && !url.pathname.toLowerCase().startsWith('/local/')) return false;
  if (host === 'g.page' || host === 'maps.app.goo.gl') return true;
  if (path.includes('writereview') || paramNames(url).has('lrd')) return true;
  if ((host === 'google.com' || host === 'maps.google.com') && path.startsWith('/maps/place/')) return true;
  if (host === 'search.google.com' && path.startsWith('/local/')) return true;
  return false;
}
