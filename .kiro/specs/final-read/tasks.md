# Final read: tasks

Read `.kiro/steering/rebuild.md` first: the terminal on this laptop returns no output. Write the code and the tests, then stop. Tests are run in the cloud.

- [x] fixes-2026-11-30-final-read.md: tiers 1 to 5 (37 items). New test file `test/final-read-fixes.test.js`.
- [x] fixes-2026-11-30-syntax.md: the apostrophe in `grade-checks.js` and the second `askedLine` in `grade-html.js` (now `questionLine`); `test/syntax.test.js` runs `node --check` on every .js file under `server/` and `public/js`.
- [x] fixes-2026-11-30-suite.md: the 18 failing tests. Tests updated to the final-read words where the list asked for them; code put back where it did not (the form page's "press Check my business"; the service-area fix's period outside the quote, so a long city drops the example; "the demo assistant" inside the new score-box sentence). Note: `test/grade-fix-pack.test.js` "code 6 and final read 4" now expects `faqCodeOffered({ name, phone, website })` to be false, because final-read item 33 removed the "Where can I find you online?" pair; a phone and hours give the two pairs instead.
- [x] fixes-2026-11-30-review4.md: items 1 to 10 (shared name test and caution words in `server/lib/competitor-name.js`, shared clean-up in `server/lib/text-clean.js`, the one-time review-kit notice cookie, the QR test for the mask `encode()` picks).
- [x] fixes-2026-11-30-suite2.md: the last 2 test fixes (the evidence line expects a date with no time or zone letters; the F4 long city is 90 letters and the loop goes to 90).
- [ ] Run the full suite in the cloud and compare with the 10 known older failures.
