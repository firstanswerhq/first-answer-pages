/**
 * review-link.js: the one check every Google review link passes before the review kit stores, shows or encodes it
 * (addon-review-kit code fixes 2026-11-29, items 1 and 3). Pure: nothing is fetched or followed.
 *
 *  - reviewLinkHref(raw): the parsed address (`url.href`) of a pasted Google review link, or '' when it is refused.
 *    The same string is stored, shown in the four messages, printed on the card and put in the QR code.
 *  - isReviewShaped(href): whether a Google link read from the owner's website is a review link (not, say, a
 *    "Get directions" link), so it may be used without the owner pasting it.
 */

import { reviewsLinkHost } from './listing-fields.js';

// A backslash, or anything that is not printable ASCII (spaces, control and direction-changing characters, full-width
// letters and every other non-ASCII character included).
const BAD_TEXT = /[^\x21-\x7E]|\\/u;

/** The path with %xx decoded (letters only matter here), lower-cased, and runs of slashes made one. */
function plainPath(url) {
  let p = url.pathname;
  try {
    p = decodeURIComponent(p);
  } catch {
    // a broken %xx stays as it is; the checks below still run on the raw path
  }
  return p.toLowerCase().replace(/\/{2,}/gu, '/');
}

/** A Google redirect address, on any host and in any letter case or encoding: never a review page. */
function isRedirect(url) {
  const p = plainPath(url);
  if (/^\/(?:url|local_url|maps\/url)(?:\/|$)/u.test(p)) return true;
  if (/^\/search(?:\/|$)/u.test(p) && [...url.searchParams.keys()].some(k => k.toLowerCase() === 'btni')) return true;
  return false;
}

/**
 * The stored form of a pasted Google review link, or '' when it is refused: https, a Google review host (as
 * `reviewsLinkHost` decides), plain printable ASCII with no backslash, no user part (not even an empty "@"), and no
 * Google redirect path.
 * @param {unknown} raw
 * @returns {string}
 */
export function reviewLinkHref(raw) {
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  if (text === '' || BAD_TEXT.test(text)) return '';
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
  if (isRedirect(url)) return '';
  const href = url.href;
  return reviewsLinkHost(href) === 'google' ? href : '';
}

/**
 * True when a Google link read from the owner's website is a review link: g.page, maps.app.goo.gl, a /maps/place/
 * link, a link with "writereview" or "lrd=" in it, or search.google.com/local/. A "Get directions" link (/maps/dir/)
 * or any other Maps link is not.
 */
export function isReviewShaped(href) {
  let url;
  try {
    url = new URL(String(href ?? ''));
  } catch {
    return false;
  }
  if (isRedirect(url)) return false;
  const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.)/u, '');
  const path = plainPath(url);
  const whole = String(href).toLowerCase();
  if (host === 'g.page' || host === 'maps.app.goo.gl') return true;
  if (whole.includes('writereview') || whole.includes('lrd=')) return true;
  if ((host === 'google.com' || host === 'maps.google.com') && path.startsWith('/maps/place/')) return true;
  if (host === 'search.google.com' && path.startsWith('/local/')) return true;
  return false;
}
