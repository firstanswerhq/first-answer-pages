# Tasks: named competitors

Read `.kiro/steering/rebuild.md` first: the terminal on this laptop returns no output. Do not run shell commands. Write the code and the tests for one task, then stop and say which task is done. Tests are run in the cloud and the result comes back in chat. Do one task at a time. Do not touch the second opinions, the progress bar, `public/js/grade.js`, or `public/js/health-interact.js`. Do not edit `shareOfVoice`, `analyzeAnswer` or `listedNames`; only call them.

- [x] 1. `server/lib/named-competitors.js`: `namedCompetitors(grade)` with counts, `missed`, `missedCount` and positions (no words yet). Tests in `test/grade-named-competitors.test.js`: counts equal `shareOfVoice`, owner excluded, at most 5 rows, order, positions from a numbered fixture.
- [x] 2. ~~The AI's words in the same module~~ Removed on 2026-11-30 (fixes-2026-11-30-review3.md): three review rounds each found a new way for a quote to be wrong about a real business, so the section shows no quotes, only counts and places. The quote code and its tests are deleted. Quotes may come back after the contest behind their own spec.
- [x] 3. `ownerChecksLine(grade)`. Tests: zero failed checks gives `''`, singular and plural, agency mode gives `''`.
- [x] 4. `server/lib/named-competitors-html.js`: `competitorReasons(grade, { agency })`. Escape every value; no links. Tests: escaping of a hostile name, empty when no rows. The quote, the "own words, not checked" line and the "no reason" row were removed on 2026-11-30 (fixes-2026-11-30-review2.md and review3.md), for the same reason as task 2: a quote could be wrong about a real business.
- [x] 5. Call it from `reportPage` after the `voiceSection` output (full report, print and prepared-by pages). Add CSS only if needed. Tests: shown in the full report, absent when locked, present on the print page, no owner sentence in agency mode.
- [x] 6. Safety and unchanged-data tests: a grade is deep-equal before and after drawing; wording test (no promise words, no dollar signs); README sentence.
- [ ] 7. Final step: run the full suite in the cloud, compare with the known older failures, and list in chat every older test line you changed.
