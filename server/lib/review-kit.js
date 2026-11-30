/**
 * review-kit.js: "Ask for reviews" (addon-review-kit). Ready words for the owner to ask customers for an honest review,
 * and the review link they point to. Pure: no I/O, nothing fetched, nothing followed, nothing sent.
 *
 * Google's review rules that the policy line relies on (task 1). They are taken from the review-kit spec
 * (requirement 5 and the coaching lines) and were not re-checked against Google's current policy page, because no web
 * pages were opened in this session. Check them against that page before this goes live:
 *   1. No rewards for reviews: a business may not offer money, discounts, gifts or anything else in return for a
 *      review ("incentivized" reviews).
 *   2. No asking only some customers: a business may not ask only the customers it expects to be happy, or steer
 *      unhappy customers away from reviewing ("review gating").
 * The policy line below says both, and nothing more. No template offers anything or asks only some customers.
 */

import { reviewsLinkHost } from './listing-fields.js';
import { foundOf } from './grader.js';

/** Shown in the messages when no review link is known. */
export const REVIEW_LINK_PLACEHOLDER = 'ADD YOUR REVIEW LINK';
/** The only other placeholder in the messages. */
export const CUSTOMER_PLACEHOLDER = '[CUSTOMER NAME]';

/** Requirement 5, in the house wording (contractions in plain sentences). */
export const POLICY_LINE = "Ask every customer, not only the happy ones. Don't offer anything in return for a review. Google's review rules don't allow either.";
/** Requirement 2: where to find the link when none is known. */
export const FIND_LINK_LINE = 'Open your Google Business Profile and look for the way to share your review link.';
/** Requirement 3: a pasted link that is not a Google review link. */
export const LINK_ERROR = "That doesn't look like a Google review link. Paste the one Google gives you.";
/** Requirement 6: no Google link, so no card. */
export const PASTE_FOR_CARD = 'Paste your Google review link above to get a printable card.';

/** Coaching tips (Moltbook Q11 and Q12 answers, 2026-11-27). The first goes with the messages and the card. */
export const TIP_WHAT_WENT_WRONG = 'When you ask, invite the customer to mention anything that went wrong and how you fixed it. Those reviews tell people the most.';
export const TIP_NAME_THE_JOB = 'Ask customers to name the job you did for them. Reviews that name the service help people and AI assistants know what you are good at.';
export const TIP_ANSWER_CALMLY = 'Answer every bad review in a specific, calm way. Keep your phone, address and hours the same everywhere they appear.';
/** The tips the printable card carries. */
export const CARD_TIPS = Object.freeze([TIP_WHAT_WENT_WRONG, TIP_NAME_THE_JOB, TIP_ANSWER_CALMLY]);

// One plain line: control characters, direction marks and line breaks removed (requirement 9).
const plainValue = v => String(v ?? '')
  .replace(/[\p{Cc}\u2028\u2029\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu, ' ')
  .replace(/\s+/gu, ' ')
  .trim();

/** Length in code points, as a phone counts a text message. */
export const smsLength = text => Array.from(String(text ?? '')).length;

/**
 * The review link to use (requirement 2), first of: the Google link the owner pasted, the Google link read from the
 * owner's own website, another review site's link from the website (messages only, never the card), none.
 * @returns {{ link: string, host: string, source: 'owner'|'site'|'none', google: boolean }}
 */
export function reviewLinkFor(grade) {
  const pasted = typeof grade?.reviewLink === 'string' ? grade.reviewLink.trim() : '';
  if (pasted && reviewsLinkHost(pasted) === 'google') return { link: pasted, host: 'google', source: 'owner', google: true };
  let site = '';
  try {
    site = String(foundOf(grade)?.reviewsLink ?? '').trim();
  } catch {
    site = '';
  }
  const host = site ? reviewsLinkHost(site) : '';
  if (host === 'google') return { link: site, host, source: 'site', google: true };
  if (host) return { link: site, host, source: 'site', google: false };
  return { link: '', host: '', source: 'none', google: false };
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
  const smsLong = `Hi ${CUSTOMER_PLACEHOLDER}, this is ${biz}. Thank you for your business. We read every review, and an honest review helps other people nearby decide. If you have a minute, you can leave one here: ${url} Thank you!`;
  const emailSubject = `How did we do? A quick request from ${biz}`;
  const emailBody = [
    `Hi ${CUSTOMER_PLACEHOLDER},`,
    '',
    `Thank you for choosing ${biz}. We'd like to hear how we did, in your own words.`,
    'If you have a minute, please leave an honest review here:',
    url,
    '',
    'Every review helps us do better and helps other people nearby decide.',
    '',
    'Thank you,',
    biz,
  ].join('\n');
  const thanks = `Thank you for taking the time to leave a review, ${CUSTOMER_PLACEHOLDER}. We read every one, and we're glad you told us how we did. - ${biz}`;
  return { sms, smsLong, emailSubject, emailBody, email: `Subject: ${emailSubject}\n\n${emailBody}`, thanks };
}
