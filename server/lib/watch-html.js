/**
 * watch-html.js: the monthly watch's pages and email text (addon-monthly-watch task 7, wording pass 2026-11-27).
 *
 *  - watchBlock(grade, opts): the small opt-in form in the full report ("Watch this every month"). Empty unless the
 *    route says the watch may be offered (`opts.watch`).
 *  - watchPage, confirmPage, confirmedPage, stopPage, stoppedPage, watchMessagePage: the /watch pages.
 *  - watchEmails({ contactEmail, postalAddress }): the plain-text email builders the watch service uses.
 *
 * Every inserted value is escaped with `escapeHtml` on a page, and made one plain line (control characters and line
 * breaks removed) in an email. Business names from AI answers are never linked. Nothing here says that a fix or a
 * listing makes AI name a business. The assistant is named with the same label the report uses (`providerLabel`);
 * the watch is "the monthly watch" and the report is "the AI Visibility Check" (final read items 11 and 12).
 */

import { layout, escapeHtml } from './html.js';
import { lastReading } from './watch.js';
import { providerLabel } from './grader.js';

const h = value => escapeHtml(value ?? '');
const ROBOTS_META = '<meta name="robots" content="noindex, nofollow">';

/**
 * The assistant's name when none is given. The app passes the main assistant's label (`assistantLabel`, the report's
 * own `providerLabel`), so a site whose main assistant is not Claude never says "Claude" (review 2 item 3, review 3
 * item 3).
 */
const DEFAULT_ASSISTANT = 'Claude';
/** The label at the start of a sentence ("The demo assistant named your business"). */
const nameOf = name => plainLine(name) || DEFAULT_ASSISTANT;
/** The label inside a sentence ("we ask the demo assistant the same question"): a leading "The" is lower-cased. */
const midName = name => nameOf(name).replace(/^The /u, 'the ');

/**
 * The one promise, worded the same on the offer, the confirm pages and the confirm email. Only with email alerts.
 * Final read item 14: the assistant's label, and "naming", not "recommending".
 */
export const watchPromise = name => `We'll tell you if ${midName(name)} starts or stops naming your business.`;
export const WATCH_PROMISE = watchPromise(DEFAULT_ASSISTANT);
/** The line every alert and the watch page carry (final read item 15: one caveat wording). */
export const snapshotLine = name => `${nameOf(name)} can answer differently each time you ask, so treat this as a snapshot, not a ranking.`;
export const SNAPSHOT_LINE = snapshotLine(DEFAULT_ASSISTANT);
/** Shown instead of the form when WATCH_MAX_ACTIVE watches are running. */
export const WATCH_FULL_TEXT = 'Monthly watch is full right now. Please try again in a few weeks.';
/** The line above the button, with email alerts. */
// True whether or not the owner types an email (named-competitors code fix 13): the page first, the email only if given.
export const offerText = name => `Free. Once a month we ask ${midName(name)} the same question again. If the answer changes, it shows on your watch page. Add an email and we'll send it there too. We use the address for nothing else. Stop any time.`;
export const WATCH_OFFER_TEXT = offerText(DEFAULT_ASSISTANT);
/** With a notifier that sends no email: no promise of an email (review 2 item 2). */
export const WATCH_PAGE_ONLY_TEXT = 'Alerts show on your watch page only.';
export const WATCH_PAGE_ONLY_CHANGE = 'If the answer changes, it will show on your watch page.';
export const pageOnlyOfferText = name => `Free. Once a month we ask ${midName(name)} the same question again. ${WATCH_PAGE_ONLY_CHANGE} Stop any time.`;
/** A monthly check that could not run on 3 days in a row. */
export const COULD_NOT_CHECK = "We couldn't check this month. We'll try again next month.";
/** The table's cells. */
export const namedText = name => `${nameOf(name)} named your business`;
export const notNamedText = name => `${nameOf(name)} didn't name your business`;
export const NAMED_TEXT = namedText(DEFAULT_ASSISTANT);
export const NOT_NAMED_TEXT = notNamedText(DEFAULT_ASSISTANT);
export const NO_OTHERS_TEXT = 'No other businesses named';
/** Under the table. */
export const BOOKMARK_TEXT = 'Bookmark this page. The link is in every email we send too.';
/** Final read item 30: a watch with no email, said once. */
export const NO_EMAIL_TEXT = "You didn't add an email, so changes show on this page only.";
/** Final read item 24: the watch page's way back to the report. */
export const REPORT_LINK_TEXT = 'See what to fix on your report.';
/**
 * The change email's first line, with the assistant's label inside the sentence: "Last time we asked, Claude named
 * your business. This time it didn't." (`change` is 'started' or 'stopped').
 */
export const changeFirstLine = (name, change) => (change === 'started'
  ? `Last time we asked, ${midName(name)} didn't name your business. This time it did.`
  : `Last time we asked, ${midName(name)} named your business. This time it didn't.`);
/** Final read item 24: in the change email, after what changed. */
export const CHANGE_CAN_HAPPEN = 'That can happen with no change on your side. Your watch page shows every month so far.';
/** The stop page. */
export const STOP_TEXT = 'This ends the monthly watch and deletes any email address we hold. You can start a new one from your report whenever you like.';
/** Every email's footer. */
export const SENT_BY = 'Sent by the AI Visibility Check from First Answer Pages.';
/** The change alert's last line. */
export const CHANGE_END = 'You get an email only when this changes. We check once a month.';
/** Next steps on the short message pages. */
export const RATE_LIMIT_TEXT = 'Too many requests came from your network. Please wait an hour and try again.';
export const BAD_CONFIRM_TEXT = 'Open the newest email from the AI Visibility Check and tap Confirm again.';
/** A repeat start on a report that has a watch: a plain message, never that watch's page (review 2 item 1). */
export const ALREADY_WATCHING_TEXT = 'A monthly watch is already on for this report.';
export const BACK_LINK = Object.freeze({ href: '/grade', text: 'Back to the AI Visibility Check' });
/** Final read item 11: the report's heading and button for the watch. */
export const WATCH_HEADING = 'Monthly watch';
export const WATCH_BUTTON = 'Start the monthly watch';

/** Final read item 37: short dates for the watch table ("Dec 31, 2026"), so they never break mid-word on a phone. */
export function watchShortDay(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms)
    ? new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' })
    : '';
}

/**
 * The same date text the report uses ("November 24, 2026", the Chicago day). Kept here rather than imported from
 * grade-html.js, which imports this file.
 */
export function watchDay(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms)
    ? new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' })
    : '';
}

/** One line of plain text for an email: control characters, direction marks and line breaks removed. */
export function plainLine(value) {
  return String(value ?? '')
    .replace(/[\p{Cc}\u2028\u2029\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * The assistant's name for people, from the provider name: the report's own `providerLabel`, so the two never drift
 * ("Claude", "ChatGPT", "The demo assistant", "The assistant" for an unknown one).
 */
export function assistantLabel(providerName) {
  return providerLabel(String(providerName ?? '').toLowerCase());
}

/** The line on the page of a watch with no email address (review 3 item 5). */
export const SAVE_ADDRESS_TEXT = "Save this page's address. It's the only way back to your monthly watch.";

function watchShell(title, body) {
  return layout({ title, body, head: ROBOTS_META });
}

// ---- the opt-in block in the full report ------------------------------------------------------------------------

/**
 * The opt-in form, placed after "Made some changes?" in the full report. `opts.watch` comes from the route:
 * `{ full?: boolean, emailOn?: boolean, stamp: string }`. Without it (watch off, not eligible, a printout) it is ''.
 * Works without JavaScript.
 */
export function watchBlock(grade, opts = {}) {
  const w = opts?.watch;
  if (!w || typeof w !== 'object' || opts.print === true || !grade || typeof grade.id !== 'string') return '';
  if (w.full === true) {
    return `<section class="grade-watch">
  <h2 id="monthly-watch">${h(WATCH_HEADING)}</h2>
  <p class="hint">${h(WATCH_FULL_TEXT)}</p>
</section>`;
  }
  const emailField = w.emailOn === true
    ? `<p><label for="watch-email">Email for alerts (optional)</label>
    <input id="watch-email" name="email" type="email" autocomplete="email" maxlength="254" value="${h(w.email ?? '')}"></p>
    ${w.error ? `<p class="form-error" role="alert">${h(w.error)}</p>` : ''}`
    : `<p class="hint">${h(WATCH_PAGE_ONLY_TEXT)}</p>`;
  // With email alerts: the promise and the email offer. Without: no word about an email (review 2 item 2).
  const offer = w.emailOn === true
    ? `<p>${h(watchPromise(w.assistant))}</p>
    <p>${h(offerText(w.assistant))}</p>`
    : `<p>${h(pageOnlyOfferText(w.assistant))}</p>`;
  // Final read item 22: the two sentences first, then the email box, then the button.
  return `<section class="grade-watch">
  <h2 id="monthly-watch">${h(WATCH_HEADING)}</h2>
  <form method="POST" action="/grade/${h(grade.id)}/watch">
    <input type="hidden" name="t" value="${h(w.stamp ?? '')}">
    ${offer}
    ${emailField}
    <button type="submit" class="button">${h(WATCH_BUTTON)}</button>
  </form>
</section>`;
}

// ---- the watch page ---------------------------------------------------------------------------------------------

function readingRow(r, assistant) {
  const what = r.source === 'none' ? COULD_NOT_CHECK : (r.named ? namedText(assistant) : notNamedText(assistant));
  const others = r.source === 'none'
    ? '&nbsp;'
    : (!Array.isArray(r.competitors) || r.competitors.length === 0 ? h(NO_OTHERS_TEXT) : r.competitors.map(n => h(n)).join(', '));
  return `<tr><td>${h(watchShortDay(r.at))}</td><td>${h(what)}</td><td>${others}</td></tr>`;
}

/** The latest change, on top. */
function latestChange(watch, assistant) {
  if (!watch.lastChangeAt) return '';
  const last = lastReading(watch);
  if (!last) return '';
  const text = `${last.named ? namedText(assistant) : notNamedText(assistant)} this time.`;
  return `<p class="notice" role="status">${h(`${watchDay(watch.lastChangeAt)}: ${text}`)}</p>`;
}

/**
 * "We sent an email to a…@e….com. …" (the masked address, or "your address" when there is none). Final read item 7: it
 * says where alerts will go once confirmed, so the pending page never contradicts itself.
 */
export function pendingText(maskedEmail) {
  const tail = maskedEmail ? ` Alerts will go to ${maskedEmail} once you confirm.` : '';
  return `We sent an email to ${maskedEmail || 'your address'}. Tap Confirm in it to start the email alerts. Until you do, we won't email you.${tail}`;
}

export function pausedText(maskedEmail) {
  return `We paused the monthly watch because 3 emails to ${maskedEmail || 'your address'} bounced. Start a new watch from a new report with a working address.`;
}

/** The next reading (final read item 8: the table already has a row, so it is "next", never "first"). */
export const firstCheckText = dueAt => `Your next check will show here by ${watchDay(dueAt)}.`;

/**
 * The owner's own watch page: the last 12 readings (newest first), the latest change on top, which address gets
 * alerts (masked), and a "Stop watching" button. `maskedEmail` comes from `maskEmail`; `assistant` is the main
 * assistant's label ("Claude"). Only the owner reaches this page: a repeat start never links here (review 2 item 1).
 */
export function watchPage(watch, { maskedEmail = '', question = '', assistant = DEFAULT_ASSISTANT } = {}) {
  const name = watch?.input?.name ?? '';
  const all = Array.isArray(watch?.readings) ? watch.readings : [];
  const readings = all.slice(-12).reverse();
  const status = watch.status === 'pending'
    ? `<p class="notice" role="status">${h(pendingText(maskedEmail))}</p>`
    : watch.status === 'paused'
      ? `<p class="notice" role="alert">${h(pausedText(maskedEmail))}</p>`
      : '';
  // A watch with no email (page-only mode, or the email box left empty) never mentions an email (review 3 items 4, 5).
  // Only a masked address that is really there, so the page never prints "Alerts go to ." (code fix 14).
  const hasEmail = typeof maskedEmail === 'string' && maskedEmail !== '';
  // Final read item 7: a pending watch says where alerts will go in its own notice, not again here. Item 30: with no
  // email, one line says so; with one, the bookmark line.
  const emailLine = !hasEmail ? `<p>${h(NO_EMAIL_TEXT)}</p>`
    : watch.status === 'pending' ? '' : `<p>Alerts go to ${h(maskedEmail)}.</p>`;
  const keepLine = hasEmail ? BOOKMARK_TEXT : SAVE_ADDRESS_TEXT;
  const next = watch.status === 'active' && watch.nextDueAt ? `<p>${h(firstCheckText(watch.nextDueAt))}</p>` : '';
  // Final read item 24: one line back to the report.
  const reportLink = typeof watch?.gradeId === 'string' && watch.gradeId !== ''
    ? `\n  <p><a href="/grade/${h(encodeURIComponent(watch.gradeId))}">${h(REPORT_LINK_TEXT)}</a></p>`
    : '';
  const asked = question ? `<p>We ask ${h(midName(assistant))}: ${h(question)}</p>` : '';
  const body = `<section class="message watch-page">
  <h1>Monthly watch for ${h(name)}</h1>
  ${latestChange(watch, assistant)}
  ${status}
  ${asked}
  ${emailLine}
  ${next}
  <table class="watch-readings">
    <thead><tr><th scope="col">Date</th><th scope="col">Result</th><th scope="col">Who else was named</th></tr></thead>
    <tbody>
    ${readings.map(r => readingRow(r, assistant)).join('\n    ')}
    </tbody>
  </table>
  <p class="hint">${h(snapshotLine(assistant))}</p>
  <p class="hint">${h(keepLine)}</p>${reportLink}
  <form method="POST" action="/watch/${h(watch.id)}/stop">
    <input type="hidden" name="t" value="${h(watch.stopToken)}">
    <button type="submit" class="button">Stop watching</button>
  </form>
</section>`;
  return watchShell(`Monthly watch for ${name}`, body);
}

/** The confirm page: a button, so a mail scanner that opens the link confirms nothing. */
export function confirmPage(watchId, token, assistant = DEFAULT_ASSISTANT) {
  const body = `<section class="message">
  <h1>Confirm your monthly watch</h1>
  <p>${h(watchPromise(assistant))}</p>
  <p>Tap Confirm to start the email alerts.</p>
  <form method="POST" action="/watch/${h(watchId)}/confirm">
    <input type="hidden" name="t" value="${h(token)}">
    <button type="submit" class="button">Confirm</button>
  </form>
</section>`;
  return watchShell('Confirm your monthly watch', body);
}

export function confirmedPage(watchId, assistant = DEFAULT_ASSISTANT) {
  const body = `<section class="message">
  <h1>Your monthly watch is on</h1>
  <p>${h(watchPromise(assistant))}</p>
  <p><a href="/watch/${h(watchId)}">Open your watch page</a></p>
</section>`;
  return watchShell('Your monthly watch is on', body);
}

/** The stop page: a button (GET changes nothing). */
export function stopPage(watchId, token) {
  const body = `<section class="message">
  <h1>Stop watching</h1>
  <p>${h(STOP_TEXT)}</p>
  <form method="POST" action="/watch/${h(watchId)}/stop">
    <input type="hidden" name="t" value="${h(token)}">
    <button type="submit" class="button">Stop watching</button>
  </form>
</section>`;
  return watchShell('Stop watching', body);
}

export function stoppedPage() {
  const body = `<section class="message">
  <h1>The watch is stopped</h1>
  <p>We ended the monthly watch and deleted any email address we held. We won't email you about it again.</p>
  <p><a href="${h(BACK_LINK.href)}">${h(BACK_LINK.text)}</a></p>
</section>`;
  return watchShell('The watch is stopped', body);
}

/** A short page with a heading, one line and a link. */
export function watchMessagePage(title, message, link = BACK_LINK) {
  const body = `<section class="message">
  <h1>${h(title)}</h1>
  <p>${h(message)}</p>
  <p><a href="${h(link.href)}">${h(link.text)}</a></p>
</section>`;
  return watchShell(title, body);
}

export const watchNotFoundPage = () => watchMessagePage(
  'Watch not found',
  "We couldn't find that watch. It may have been stopped.",
);

// ---- email text -------------------------------------------------------------------------------------------------

/**
 * The plain-text email builders the watch service calls (`emails` option of `createWatchService`).
 * `contactEmail` is CONTACT_EMAIL (the "Questions" line); `postalAddress` is NOTIFY_POSTAL_ADDRESS (a line only when set);
 * `assistantName` is the main assistant's label (`assistantLabel`), "Claude" when not given.
 */
export function watchEmails({ contactEmail = '', postalAddress = '', assistantName = DEFAULT_ASSISTANT } = {}) {
  // Every use below is inside a sentence; the snapshot line starts one and takes the label itself.
  const who = midName(assistantName);
  const contact = plainLine(contactEmail);
  const postal = plainLine(postalAddress);
  const footer = urls => [
    '',
    `Your watch page: ${urls.page}`,
    `Stop watching: ${urls.stop}`,
    SENT_BY,
    ...(postal ? [postal] : []),
    ...(contact ? [`Questions: ${contact}`] : []),
  ];
  return {
    confirm({ watch, urls }) {
      const name = plainLine(watch?.input?.name);
      return {
        subject: `Confirm the monthly watch for ${name}`,
        text: [
          `Someone entered this address on the AI Visibility Check report for ${name} and asked for a free monthly watch.`,
          watchPromise(assistantName),
          `To start the emails, open this page and tap Confirm: ${urls.confirm}`,
          "If this wasn't you, do nothing. We'll delete the request in 7 days.",
          ...footer(urls),
        ].join('\n'),
      };
    },
    change({ watch, change, reading, question, urls }) {
      const name = plainLine(watch?.input?.name);
      const started = change === 'started';
      const names = (Array.isArray(reading?.competitors) ? reading.competitors : []).map(plainLine).filter(Boolean).slice(0, 5);
      const lines = [
        changeFirstLine(assistantName, change),
        `We asked: ${plainLine(question)}`,
      ];
      if (names.length > 0) lines.push(`Businesses ${who} named this time: ${names.join(', ')}`);
      // Final read item 24.
      lines.push(CHANGE_CAN_HAPPEN, snapshotLine(assistantName), CHANGE_END, ...footer(urls));
      return { subject: `A change in what ${who} says about ${name}`, text: lines.join('\n') };
    },
  };
}
