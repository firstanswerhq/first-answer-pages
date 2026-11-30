/**
 * named-competitors-html.js: the list under the "Who AI named" table (addon-named-competitors, wording pass
 * 2026-11-29). Every name and every quote is untrusted text: escaped, never a link, never followed. The only words of
 * ours are the counts and places; what the AI wrote is quoted unchanged and marked as its own words. We never say why
 * the AI named a business.
 */

import { escapeHtml } from './html.js';
import { namedCompetitors, ownerChecksLine } from './named-competitors.js';

const h = value => escapeHtml(value ?? '');

export const REASONS_HEADING = 'What AI said about the businesses it named';
/** Always shown, under the heading (reader 1). */
export const REASONS_INTRO = "This is what the AI assistants said when we asked. It's a snapshot, not a ranking, and it's not our opinion of these businesses. Ask again another day and the names can change.";
/** Once, under the list, when any quote is shown (reader 6). */
export const OWN_WORDS_LINE = "The lines in quotes are the AI's own words, not ours. We didn't check whether they're true, and AI can get things wrong.";
/** A business whose line is its name alone (reader 7). */
export const NO_REASON = "The AI named this business but didn't say anything about it.";
/** A business an answer warned against (code fix 4; contractions, house rule). */
export const WARNED_LINE = "The AI mentioned this business but didn't recommend it.";

/** "both answers", "all 3 answers", "the 1 answer we got", or "2 answers". */
function answersPhrase(n, total) {
  if (total === 1 && n === 1) return 'the 1 answer we got';
  if (n === total && total === 2) return 'both answers';
  if (n === total && total >= 3) return `all ${total} answers`;
  return `${n} ${n === 1 ? 'answer' : 'answers'}`;
}

/** The count line (reader 3). */
export function countLine(count, total) {
  if (total === 1) return 'Named in the 1 answer we got.';
  if (count === total) return `Named in ${answersPhrase(count, total)}.`;
  return `Named in ${count} of ${total} answers.`;
}

/** The line about the answers that left the owner out (reader 4), or '' when it was named in none of them. */
export function missedLine(missedCount, missed) {
  if (!(missedCount > 0) || !(missed > 0)) return '';
  if (missed === 1) return 'It was named in the 1 answer that left you out.';
  if (missedCount === missed && missed === 2) return 'It was named in both answers that left you out.';
  if (missedCount === missed) return `It was named in all ${missed} answers that left you out.`;
  return `It was named in ${missedCount} of the ${missed} answers that left you out.`;
}

/** The plain facts of one row, from the stored answers only. */
export function reasonFacts(row, missed) {
  const facts = [countLine(row.count, row.total)];
  if (!row.warned && row.positionCount > 0) {
    if (row.firstCount > 0) facts.push(`Listed first in ${answersPhrase(row.firstCount, row.total)}.`);
    const secondOrThird = row.topThreeCount - row.firstCount;
    if (secondOrThird > 0) facts.push(`Listed second or third in ${answersPhrase(secondOrThird, row.total)}.`);
  }
  const left = missedLine(row.missedCount, missed);
  if (left) facts.push(left);
  return facts;
}

/**
 * The list, or '' when no answer named another business. `agency` (an agency's report, or the print page) leaves out
 * the sentence about the owner's own checks.
 */
export function competitorReasons(grade, { agency = false } = {}) {
  const { missed, rows } = namedCompetitors(grade);
  if (rows.length === 0) return '';
  const anyQuote = rows.some(r => r.words);
  const items = rows.map(r => {
    const facts = reasonFacts(r, missed).map(f => `<li>${h(f)}</li>`);
    if (r.warned) facts.push(`<li>${h(WARNED_LINE)}</li>`);
    else if (r.words) {
      // A quote cut at the length limit ends with "..." before the closing quote mark (reader 9).
      facts.push(`<li class="grade-reasons-quote">${h(`${r.words.label} wrote: "${r.words.text}${r.words.cut ? '...' : ''}"`)}</li>`);
    } else if (r.bare) facts.push(`<li>${h(NO_REASON)}</li>`);
    return `<li><strong>${h(r.name)}</strong>
        <ul>
          ${facts.join('\n          ')}
        </ul>
      </li>`;
  }).join('\n      ');
  const owner = ownerChecksLine(grade, { agency });
  return `<section class="grade-reasons">
  <h2>${h(REASONS_HEADING)}</h2>
  <p class="hint">${h(REASONS_INTRO)}</p>
  <ul class="grade-reasons-list">
      ${items}
  </ul>${anyQuote ? `\n  <p class="hint">${h(OWN_WORDS_LINE)}</p>` : ''}${owner ? `\n  <p>${h(owner)}</p>` : ''}
</section>`;
}
