# Fix list: the last 2 failing tests (2026-11-30)

The suite is down to the 10 known older failures plus these two. Both are test fixes; the code is right. No scratch files, no web fetches.

1. test/grade-signals-flow.test.js, "Requirement 13: the full report has share of voice, evidence and downloads". The test still expects a time and zone letters:
   `/<p class="hint grade-evidence">Evidence: Claude stub, [^<]+ C[SD]T, live web search on\.<\/p>/`
   Final read item 35 made it the date only. The page now reads `Evidence: Claude stub, Nov 24, 2026, live web search on.` Change the test to expect a date with no time and no zone letters, for example
   `/<p class="hint grade-evidence">Evidence: Claude stub, [A-Z][a-z]{2} \d{1,2}, \d{4}, live web search on\.<\/p>/`
   and update the comment above it.

2. test/grade-no-storefront.test.js, "F4: the fix uses the Grade's own city...". With the fixture's state "TN", an 80-letter city gives a sentence of exactly 160 characters, which is allowed, so the example is kept and the test fails. The code is right. In the test, make the long city 90 letters (`'L'.repeat(90)`) so the sentence passes 160 and the short form is expected. In the loop below it (`for (let n = 1; n <= 80; ...)`) go up to 90 so both forms are covered.

Add one line to tasks.md for this list.
