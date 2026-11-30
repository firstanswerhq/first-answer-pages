/**
 * named-competitors-html.js: the list under the "Who AI named" table (addon-named-competitors, wording pass
 * 2026-11-29, review 3 of 2026-11-30). Every name is untrusted text: escaped, never a link, never followed. The section
 * shows no quotes at all (review 3): only the counts and places, in fixed sentences of ours with numbers filled in.
 * We never say why the AI named a business, or what it thought of one.
 */

import { escapeHtml } from './html.js';
import { namedCompetitors, ownerChecksLine } from './named-competitors.js';

const h = value => escapeHtml(value ?? '');

export const REASONS_HEADING = 'The other businesses AI named';
/** Always shown, under the heading (reader 1, review 3 item 2). */
export const REASONS_INTRO = "These are the other businesses the AI assistants named when we asked. It's a snapshot, not a ranking, and it's not our opinion of these businesses. Ask again another day and the names can change.";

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
  if (row.positionCount > 0) {
    if (row.firstCount > 0) facts.push(`Listed first in ${answersPhrase(row.firstCount, row.total)}.`);
    const secondOrThird = row.topThreeCount - row.firstCount;
    if (secondOrThird > 0) facts.push(`Listed second or third in ${answersPhrase(secondOrThird, row.total)}.`);
  }
  // Final read item 28: when the owner was named in none (or all) of the answers, the "left you out" line would be the
  // same on every row, so it is left out.
  const left = missed < row.total ? missedLine(row.missedCount, missed) : '';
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
  const items = rows.map(r => {
    const facts = reasonFacts(r, missed).map(f => `<li>${h(f)}</li>`);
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
  </ul>${owner ? `\n  <p>${h(owner)}</p>` : ''}
</section>`;
}
