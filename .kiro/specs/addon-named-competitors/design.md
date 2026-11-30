# Design: named competitors

## What exists today (read before building)
- `server/lib/agency-report.js`: `answersOf(grade)`, `shareOfVoice(grade)` returning `{ total, rows: [{ name, count, own }] }`. Names come from each answer's stored `competitors` and `named`. Matching uses `normalizeForMatch` from `server/lib/seance.js`.
- `server/lib/grade-html.js`: `voiceSection(grade)` draws the table and is called by `reportPage` as part of `agencySections` (full report only).
- `server/lib/name-match.js`: `listedNames(answer, business)` returns the names in answer order with `own` flags.
- `server/lib/health-compare.js`: `compareNames(a, b)` returns 'match', 'close', 'differ' or 'unknown'; `nameTokens(name)`.
- Answers store: `answer` text (capped at 4,000 code points), `competitors` (at most 5), `named`, `position`, `total`, `provider`, `prompt`, `extra`, `second`, `sources`. Answer text is untrusted.
- `scoredResults(grade)` gives the checks; failed ones have `result: 'fail'`.

## Files that change
| File | Change |
|---|---|
| `server/lib/named-competitors.js` (new) | Pure: `namedCompetitors(grade)` returns `{ total, missed, rows: [{ name, count, total, firstCount, topThreeCount, positionCount, missedCount }] }`; also `ownerChecksLine(grade, { agency })`, `isCautious`, `cautionText`, `cleanName`, `mergeKey`. No I/O. No quote code (review 3). |
| `server/lib/named-competitors-html.js` (new) | `competitorReasons(grade, { agency })` returns the HTML list, escaping every value with `escapeHtml`; `''` when there are no rows. Also `countLine`, `missedLine`, `reasonFacts`, `REASONS_HEADING`, `REASONS_INTRO`. |
| `server/lib/grade-html.js` | One call: `voiceSection` output is followed by `competitorReasons(...)` inside `agencySections` in `reportPage`. No other edit. |
| `public/css/style.css` | A few rules for `.grade-reasons-list`. No quote styles. |
| `README.md` | One paragraph in the Grade section. |

## How the facts are worked out
- For each answer from `answersOf`: its stored `competitors`, cleaned (`cleanName`), one per `mergeKey`, leaving out the owner (`listedNames` `own` flag, or `compareNames` 'match' or 'close' to the owner's name, or the same merge key).
- `count` is the number of answers that list the business; `missed` is the number of answers with `named !== true`, and `missedCount` how many of those list the business.
- Places: only from an answer that is not cautious (`isCautious`) and whose first numbered list agrees with the stored list: every stored competitor's number in the text equals its stored place + 1, with the owner's stored position counted in. Otherwise the answer gives no place for anyone. First = place 0; top three = places 0 to 2.
- `isCautious(answer)`: true when the stored length is at least 4,000 code points, or when `cautionText(answer)` (markdown marks removed, whitespace runs one space, apostrophes normalized) holds a caution stem from requirement 4.
- `ownerChecksLine`: count of failed `scoredResults(grade)` other than `ai-named` and `google-profile`; `''` in agency mode.

## Test plan
- `test/grade-named-competitors.test.js` (node:test, fast-check):
  - Counts equal `shareOfVoice` for generated grades; the owner never appears as a competitor; at most 5 rows; sorted most-named first.
  - Places: a numbered fixture gives Ace first; a "Top pick" line, a dropped first line, prose, a bullet list or a second list gives no place.
  - Caution: each caution word, "**Not** recommended:" over a numbered list, and an answer cut at the storage limit give no place, but still count.
  - Owner: "Zephyr Plumbng" is not a row when the owner is "Zephyr Plumbing".
  - No quotes: the page never contains "wrote:" or answer text; a six-item bullet list with descriptions shows the stored names' count lines and no other text.
  - Property: for random answers, every line of the section is one of the fixed sentences with only numbers and business names filled in.
  - Safety: a competitor name `<img src=x onerror=alert(1)>` is escaped and shown as text; nothing becomes a link.
  - Owner-checks sentence: singular and plural wording, the "nothing to fix" line, not in agency mode.
  - Page: shown in the full report only; absent when locked; present on the print page and the prepared-by page without the owner sentence.
  - Wording: no promise words, no dollar signs, no sentence that says why AI named a business, contractions, no "tool".
  - `shareOfVoice`, answer objects and the score are unchanged (deep-equal a grade before and after the page is drawn); nothing is logged.

## Existing tests that may need changes
- Any test asserting the exact HTML of the section after "Who AI named" or the text order of the full report: `test/grade-flow.test.js`, `test/grade-reuse-property.test.js`, `test/grade-load.test.js`, `test/grade-reader-notes.test.js`, `test/grade-reader-notes2.test.js`, `test/grade-o1-notes.test.js`, `test/grade-o2-notes.test.js`, `test/final-read.test.js`.
- A test that searches the whole report for words such as "named" or "instead" may now match the new list; name each one changed.

## Risks
- A caution word used in a harmless sense ("avoid water damage") takes the places away from that whole answer. That is on purpose: when unsure, show less.
- A name that differs only by LLC, L.L.C., PLLC, Inc, Co, a trailing 's or punctuation is merged into one row; other spellings count as two rows, as in the table.
- A real competitor whose name is close to the owner's ("Zephyr Plumbing Supply" for "Zephyr Plumbing") is left out of this list. It still shows in the "Who AI named" table.
- Answers cut at 4,000 code points may lose a line, so they give counts only.
