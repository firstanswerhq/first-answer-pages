# Judge-test fixes: tasks

Read `.kiro/steering/rebuild.md` first: the terminal on this laptop returns no output. Write the code and the tests, then stop. Tests are run in the cloud.

## fixes-2026-12-01-part1.md

- [x] 1. Second opinions get 45 seconds. `SECOND_OPINION_TIMEOUT_MS` (1000 to 120000, default 45000) is in `server/lib/config.js` and the README table, and `createGrader` reads it from the config. Second opinions still run after the report is shown. Tests: `test/judge-fixes-1.test.js` "judge 1" and `test/grade-load.test.js` "judge 1".
- [x] 2. An assistant is never shown in two states. While it has anything pending it shows only as "still answering", and "didn't answer in time" shows only once nothing of its is pending (`aiFree` in `server/lib/grade-html.js`). Tests: "judge 2" (four cases).
- [x] 3. The page the owner typed on their own domain is kept as `input.websitePage` (scheme, host and path only; a path over 300 characters is ignored).
  - The page-level checks read it, and the host files (robots.txt, llms.txt, the sitemap) stay at the host root.
  - A page that doesn't load as HTML (404, not HTML, a redirect loop, a blocked redirect) falls back to the home page, exactly as before.
  - The preview, fix kit, fix pack, claim and "run a new check" form show the typed page.
  - The reuse key tells `/a/` and `/b/` apart. `safe-fetch.js` is unchanged.
  - Tests: "judge 3" in `test/grade-signals-flow.test.js`. Updated: `test/grade-fair-use.test.js` 11.1, where an own domain now keeps `websitePage`.
- [x] 4. Asked once, the score line reads "asked once: Claude named you." or "... didn't name you." Tests: "judge 4". Updated: final-read-fixes item 29.
- [x] 5. The "checked recently" page for someone with no link says the report is private to them (`REPEAT_NOT_YOURS_LINE`). Tests: "judge 5" in `test/judge-fixes-1.test.js` and `test/grade-fair-use.test.js`.
- [x] 6. Only a finished check with an AI answer, or one really running now, counts as "checked recently". A failed check or a stale one never blocks. Tests: "judge 6" in `test/grade-fair-use.test.js`.
- [x] 7. A business-label address from another state, or another city in the same state, is not used. Neither is that label's phone, even when it's written in the page text. A tel: link phone is still used, and scoring doesn't change (`labelIsElsewhere`, `foundFromFacts`). Tests: "judge 7" in `test/grade-signals-flow.test.js`.
- [x] 8. Without the owner's own words, one sentence, "{Name}: {service} in {City}, {ST}.", is used in the Google description, the FAQ "What do you do?" answer and the text download (`plainDescription` in `server/lib/fix-kit.js`). A "Serving ..." sentence follows only for a typed service area that isn't the city. Tests: "judge 8". Updated: `test/grade-fix-pack.test.js` (the plain sentence constants and their cases).
- [x] 9. `public/js/health-interact.js` is back under 16,000 characters. Only comments were shortened. Tests: the existing size check, plus "judge 9".
## fixes-2026-12-01-part2.md

- [x] A. The owner's name written shorter is the owner. `isShortOwnerName` in the new `server/lib/answer-names.js` is used by `analyzeAnswer` (named, place, competitors) and `isOwnerName` (both tables and each answer's list). Tests: `test/judge-fixes-2.test.js` "judge A" (both tables, a property test and the "Hyde Brothers" report).
- [x] B. Two spellings of one other business are one row (`sameBusinessName`, `createNameGroups`: no chaining, the spelling used most, ties to the longer). This applies in "Who AI named", "The other businesses AI named" and each answer's list, where the places after a second spelling move up. Tests: "judge B".
- [x] C. A street address is never listed (`isStreetAddress`). Tests: "judge C".
- [x] D. Every "It listed N businesses" and "It named these N businesses" counts the rows printed under it (`answerRows` in `grade-html.js`). This holds on the free view, in "Every answer" and on the printout, and the CSV lists the same names in the same order. Tests: "judge D".
- [x] E. With its first answer on the page and other questions pending, an assistant reads "is still answering the other questions" in "Every answer" and isn't named in the free view. Under a question, one that answered other questions but not this one reads "didn't answer this question in time"; one that answered nothing keeps "didn't answer in time". Part 1 item 2 is kept. Tests: "judge E".
- [x] F. Wording that fits any local business:
  - The review messages say "choose where to go or who to call".
  - The tips and print steps say "the visit or the work".
  - The call button example is "Call or visit us".
  - bookstore and market take "s", and gallery takes "ies" (`grader.js` and design.md).
  - Tests: "judge F". Updated: `test/review-kit.test.js` (reader 16, the tips and the print steps).
- [x] G. Wording on the other pages:
  - The listing form says "then tap Confirm and send for review".
  - "press" became "tap", including the /grade form note.
  - Contractions on /rise, /verified, the verify steps, the listing messages, the health fix lines and the AI check history.
  - The pop-up text has no dash.
  - The visible headings say "That's all", while the page titles stay as they were.
  - Tests: "judge G". Updated: `test/polish.test.js`, `test/grade-reader-notes.test.js`, `test/grade-reader-notes2.test.js`, `test/trust.test.js`, `test/admin-waive-fee.test.js`, `test/seance-history.test.js`, `test/health-drill.test.js`.
- [x] H. The home page "Category" label stays on one line, and a button link keeps dark text on hover. "Page not found" links to the free check only while it is on. Tests: "judge H".
- [x] I. The `mcp/index.js` comment is true, and the README gives 1 as the `GRADE_MAIN_ASKS` default in all three places. Tests: "judge I".
- [ ] Run the full suite in the cloud.
