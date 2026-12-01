/**
 * review-kit.js: "Ask for reviews" (addon-review-kit, with the wording and code fixes of 2026-11-29). Ready words for
 * the owner to ask customers for an honest review, and the review link they point to. Pure: no I/O, nothing fetched,
 * nothing followed, nothing sent.
 *
 * Google's review rules the policy line relies on, as checked on 2026-11-29 against Google's "Prohibited & restricted
 * content" page (https://support.google.com/contributionpolicy/answer/7400114):
 *   1. No rewards for reviews: a business may not offer anything in return for a review.
 *   2. No picking who you ask: a business may not discourage negative reviews or ask only happy customers.
 * The policy line below says both, and nothing more. No template offers anything or asks only some customers.
 */

import { reviewsLinkHost } from './listing-fields.js';
import { foundOf } from './grader.js';
import { reviewLinkHref, siteReviewLinkHref, isReviewShaped } from './review-link.js';
import { textBytes, MAX_BYTES } from './qr.js';
import { plainName as sharedPlainName } from './text-clean.js';

/** Shown in the messages when no review link is known. */
export const REVIEW_LINK_PLACEHOLDER = 'ADD YOUR REVIEW LINK';
/** The only other placeholder in the messages. */
export const CUSTOMER_PLACEHOLDER = '[CUSTOMER NAME]';

/** The section's first line (reader 13). */
export const INTRO_LINE = "Here are ready-made messages to ask customers for an honest Google review, plus a card you can print. Copy a message, put in the customer's name, and send it from your own phone or email. We don't send anything for you.";
/** Reader 6. */
export const POLICY_LINE = "Ask every customer, not only the happy ones, and don't offer anything in return for a review. Google's rules don't allow picking who you ask or giving rewards.";
/** Reader 2: no review link found on the website. */
export const NO_LINK_LINE = "We couldn't find your Google review link on your website, so the messages below say ADD YOUR REVIEW LINK where it goes. Copy the review link Google gives you in your Business Profile, paste it in the box below and tap Save the link. We'll fill it into every message.";
/** Review 5 item C5: no review link and no website to look on. */
export const NO_LINK_NO_SITE_LINE = "Paste your Google review link here and we'll make your card and messages.";
/** Reader 2: a Google review link found on the website. */
export const foundLinkLine = link => `We found this review link on your website and put it in the messages: ${link}. If it's wrong, paste the right one below.`;
/** Reader 2: only a Yelp, Facebook or Nextdoor link found. */
const SITE_LABELS = Object.freeze({ yelp: 'Yelp', facebook: 'Facebook', nextdoor: 'Nextdoor' });
export const otherSiteLine = host => `We found your ${SITE_LABELS[host] ?? 'review'} review link on your website and used it in the messages. The printable card needs a Google review link. Paste yours below to get one.`;
/** Reader 14. */
export const SAVE_HELP = "Tap Save the link and we'll put it in every message below. To remove it, clear the box and tap Save the link.";
/** Final read item 26: under the box, once the "paste it and tap Save the link" words were said above it. */
export const REMOVE_HELP = 'To remove it, clear the box and tap Save the link.';
export const SAVED_LINE = 'Saved. Your link is now in the messages below.';
/** Review 4 item 6: after a removal, when the messages now use the review link read from the website. */
export const REMOVED_TO_SITE_LINE = 'Removed your pasted link. The messages below now use the review link from your website.';
/** After a removal (review 2 item 2). */
export const REMOVED_LINE = 'Removed. The messages below no longer have a link.';
/** Reader 11. */
export const LINK_ERROR = "That doesn't look like a Google review link, so we didn't save it. Copy the review link Google gives you in your Business Profile and paste it here.";
/** The report's line when no link can go on a card. */
export const PASTE_FOR_CARD = 'Paste your Google review link above to get a printable card.';
/** Reader 15. */
export const placeholderLine = hasLink => (hasLink
  ? "Replace [CUSTOMER NAME] with the customer's first name before you send."
  : "Replace [CUSTOMER NAME] with the customer's first name and ADD YOUR REVIEW LINK with your link before you send.");
export const COPY_LINE = 'Tap Copy, or select the text and copy it.';

/** Coaching tips (Moltbook Q11 and Q12 answers, reworded in the 2026-11-29 reader pass). Each is shown once. */
export const TIP_WHAT_WENT_WRONG = "Let customers know it's fine to mention anything that went wrong and how you fixed it. What they write is up to them.";
// Final read item 32: "What they write is up to them." once, in the tip before this one.
// Polish 2 fix F: any local business, not only a trade ("which job you did" read wrong for a bookstore).
export const TIP_NAME_THE_JOB = "It's fine to remind a customer what you did for them or what they bought. Reviews that say what it was help people and AI assistants understand what you do.";
export const TIP_ANSWER_CALMLY = 'Answer every bad review calmly, and say what you did about it.';
/** The tips the printable card page carries (on screen only). */
export const CARD_TIPS = Object.freeze([TIP_WHAT_WENT_WRONG, TIP_NAME_THE_JOB, TIP_ANSWER_CALMLY]);
export const CARD_TIPS_HEADING = "Tips for you (these don't print)";

/** The card (reader 1, 4, 5, 12). */
export const CARD_HOW = "Point your phone's camera at the square below and tap the link. It opens our Google review page, where you can leave an honest review.";
// Review 2 item 11: "use Ctrl+P", never "press". Item 7: the print steps also show on a card with no code.
const PRINT_STEPS = 'on a computer use Ctrl+P (Windows) or Command+P (Mac); on a phone tap Share, then Print. Hand the card over with the receipt or invoice, or leave it with the customer before they go.';
export const CARD_HELP = `Test it first: open your phone's camera, point it at the square, and tap the link that pops up. It should open your Google review page. Then print: ${PRINT_STEPS}`;
/** The print steps on a card with the link only (no "test the square" sentence). */
export const CARD_PRINT_HELP = `To print: ${PRINT_STEPS}`;
export const TOO_LONG_LINE = 'Your link is too long to turn into a QR code, so this card shows the link only. The review link Google gives you is short. Paste that one on the report to get a code.';
export const NO_CARD_YET = 'There\'s no card yet. Go back to the report and paste your Google review link under "Ask for reviews".';

// One plain line (requirement 9): the same clean-up as named competitors (text-clean.js, review 4 item 10), so the
// soft hyphen, U+061C, zero-width, direction and tag characters are removed; control characters and line breaks
// become a space.
const plainValue = v => sharedPlainName(v);
/** The business name as one plain line, the same on the card as in the messages (review 2 item 8). */
export const plainName = name => plainValue(name);

/** Length in code points, as a phone counts a text message. */
export const smsLength = text => Array.from(String(text ?? '')).length;
/** The text message's length before the customer's name goes in (code fix 6). */
export const smsLengthWithoutName = text => smsLength(String(text ?? '').split(CUSTOMER_PLACEHOLDER).join(''));
/** True when the link fits a QR code (at most 213 bytes). */
export const fitsQr = link => typeof link === 'string' && link !== '' && textBytes(link).length <= MAX_BYTES;

/**
 * The review link to use (requirement 2, code fix 1), first of: the Google link the owner pasted; a review-shaped
 * Google link read from the owner's own website; another review site's link from the website (messages only, never
 * the card); none. A "Get directions" or other Maps link from the website counts as none. Every link is in its parsed
 * form, so the messages, the card and the QR code hold the same string.
 * @returns {{ link: string, host: string, source: 'owner'|'site'|'none', google: boolean, card: boolean }}
 */
export function reviewLinkFor(grade) {
  const pasted = reviewLinkHref(typeof grade?.reviewLink === 'string' ? grade.reviewLink : '');
  if (pasted) return { link: pasted, host: 'google', source: 'owner', google: true, card: true };
  let site = '';
  try {
    site = String(foundOf(grade)?.reviewsLink ?? '').trim();
  } catch {
    site = '';
  }
  const host = site ? reviewsLinkHost(site) : '';
  if (host === 'google') {
    // In its percent-encoded form, so a "Café" in the path is used, not reported as not found (review 2 item 6).
    const href = siteReviewLinkHref(site);
    if (href && isReviewShaped(href)) return { link: href, host, source: 'site', google: true, card: true };
    return { link: '', host: '', source: 'none', google: false, card: false };
  }
  if (host) {
    let href = '';
    try {
      href = new URL(site).href;
    } catch {
      href = '';
    }
    if (href) return { link: href, host, source: 'site', google: false, card: false };
  }
  return { link: '', host: '', source: 'none', google: false, card: false };
}

/**
 * The four messages (requirement 4), with the business name and the link filled in and [CUSTOMER NAME] as the only
 * other placeholder. Each asks for an honest review, in the customer's own words, and nothing more: no stars, no
 * rating, nothing in return, never only some customers.
 * @param {{ name: string, link?: string }} opts
 * @returns {{ sms: string, smsLong: string, emailSubject: string, emailBody: string, email: string, thanks: string }}
 */
export function reviewTemplates({ name, link = '' } = {}) {
  const biz = plainValue(name);
  const url = plainValue(link) || REVIEW_LINK_PLACEHOLDER;
  const sms = `Hi ${CUSTOMER_PLACEHOLDER}, thanks for choosing ${biz}. Would you leave us an honest review? ${url}`;
  const smsLong = `Hi ${CUSTOMER_PLACEHOLDER}, this is ${biz}. Thank you for your business. We read every review, and an honest review helps other people nearby choose where to go or who to call. If you have a minute, you can leave one here: ${url}`;
  const emailSubject = `How did we do? A quick request from ${biz}`;
  const emailBody = [
    `Hi ${CUSTOMER_PLACEHOLDER},`,
    '',
    `Thank you for choosing ${biz}. We'd like to hear how we did, in your own words.`,
    'If you have a minute, please leave an honest review here:',
    url,
    '',
    'Every review helps us do better and helps other people nearby choose where to go or who to call.',
    '',
    'Thank you,',
    biz,
  ].join('\n');
  const thanks = `Thank you for taking the time to leave a review, ${CUSTOMER_PLACEHOLDER}. We read every one, and we're glad you told us how we did. - ${biz}`;
  return { sms, smsLong, emailSubject, emailBody, email: `Subject: ${emailSubject}\n\n${emailBody}`, thanks };
}
