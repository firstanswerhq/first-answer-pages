/**
 * named-competitors-html.js: the "Why AI may have picked them" list under the "Who AI named" table
 * (addon-named-competitors). Every name and every quote is untrusted text: escaped, never a link, never followed.
 * The only words of ours are the counts and places; what the AI wrote is quoted and marked as its own words.
 */

import { escapeHtml } from './html.js';
import { namedCompetitors, ownerChecksLine } from './named-competitors.js';

const h = value => escapeHtml(value ?? '');

export const REASONS_HEADING = 'Why AI may have picked them';
/** Once, under the list, when any quote is shown (requirement 4; contractions, house rule V216). */
export const OWN_WORDS_LINE = "These are the AI's own words. We didn't check them.";
/** A row with no line about the business in any answer. */
export const NO_REASON = 'The answer gave no reason.';

const answersWord = n => (n === 1 ? 'answer' : 'answers');

/** The plain facts of one row, from the stored answers only. */
export function reasonFacts(row, missed) {
  const facts = [`Named in ${row.count} of ${row.total} ${answersWord(row.total)}.`];
  if (row.positionCount > 0) {
    const places = [];
    if (row.firstCount > 0) places.push(`First in ${row.firstCount} ${answersWord(row.firstCount)}`);
    const secondOrThird = row.topThreeCount - row.firstCount;
    if (secondOrThird > 0) places.push(`Second or third in ${secondOrThird}`);
    if (places.length > 0) facts.push(`${places.join('. ')}.`);
  }
  if (missed > 0) facts.push(`Named in ${row.missedCount} of the ${missed} ${answersWord(missed)} that didn't name you.`);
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
    facts.push(r.words
      ? `<li class="grade-reasons-quote">${h(`${r.words.label} wrote: "${r.words.text}"`)}</li>`
      : `<li>${h(NO_REASON)}</li>`);
    return `<li><strong>${h(r.name)}</strong>
        <ul>
          ${facts.join('\n          ')}
        </ul>
      </li>`;
  }).join('\n      ');
  const owner = ownerChecksLine(grade, { agency });
  return `<section class="grade-reasons">
  <h2>${h(REASONS_HEADING)}</h2>
  <ul class="grade-reasons-list">
      ${items}
  </ul>${anyQuote ? `\n  <p class="hint">${h(OWN_WORDS_LINE)}</p>` : ''}${owner ? `\n  <p>${h(owner)}</p>` : ''}
</section>`;
}
