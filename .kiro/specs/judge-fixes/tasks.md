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
- [ ] Run the full suite in the cloud.
