# Fix list: 18 tests that fail after the final-read pass (2026-11-30)

The app parses again (thank you). The full suite in the cloud now shows 18 new failures on top of the 10 known older ones. Fix all 18. Kiro cannot run tests, so read each one with care.

Rule for each failure:
- If the final-read list (fixes-2026-11-30-final-read.md) asked for the new words or markup, the CODE is right: update the TEST to the new words. Do not weaken the test, only change the expected text or markup.
- If the final-read list did not ask for the change, the CODE is wrong: put the behavior back and leave the test.
- Never delete a test. No scratch files. No web fetches. House rules still hold: "tap" not "press" on the report, contractions ("didn't"), counts read "all 3" or "both".

Notes from the cloud on the ones I looked at:
- "Who AI named" tests (agency-report 13.1, fix B item 6, grade-signals-flow Requirement 13): the h2 now has id="who-ai-named" for the jump links. Code is right. Update the tests to match `<h2 id="who-ai-named">`.
- grade-fix-kit "examples": test still expects "Serving Nashville and nearby areas." Code is right (item 16). Update the test.
- grade-no-storefront F4: with a very long city the fix must drop the example and read exactly "Add a line to your home page that names the area you serve." once the whole sentence passes 160 characters. The code lost that. Fix the CODE in server/lib/grade-checks.js serviceAreaFix.
- grade-fix-pack "code 6 and final read 4": faqCodeOffered({ name, phone, website }) must be true (two pairs: reach and website). It returns false now. Check whether "Where can I find you online?" still counts as a pair; fix the CODE unless the final-read list removed that pair, in which case fix the test and say so in tasks.md.
- review-kit "present when unlocked": the heading 'Words to paste: Google profile and FAQ' must come before the review kit heading in the report. Either the heading text or the order changed. Fix whichever is wrong.
- site-look-1b "in print the health map is light": the test's regular expression looks at the LAST @media print block in public/css/style.css. A new print block (review card print button, health-collapsed) was added after it. Move the new print rules above the health print block so the health print block is last in the file again. Fix the CSS, not the test.
- watch-review2 items 2, 3 and watch-service runDue: the offer promise sentence and the alert email's first line changed wording ("did not" became "didn't", or the offer moved). If the new words follow the final-read list, update the tests to the constants the code exports (import the constant, do not retype the sentence).
- grade-reader-notes V214 and notes2 V225-7: the "We filled this in from your last check..." note. On the FORM page the word is "press" (V244 bans "press" only on the report). Check what the final-read list asked for and make code and tests agree.
- review-final-pages V140: "We couldn't ask AI this time. The AI check is not connected yet." If the new words use "isn't", update the test.

The exact failures:

## 13.1: who AI named across the answers that came back; the checked business is always a row
test/agency-report.test.js:63:1
```
The input did not match the regular expression /<h2>Who AI named, across 2 answers<\/h2>/. Input:
'<section class="grade-voice">\n' +
'  <h2 id="who-ai-named">Who AI named, across 2 answers</h2>\n' +
'  <p class="grade-voice-summary">You were named in 0 of 2.</p>\n' +
'  <table class="grade-voice-table">\n' +
'    <thead><tr><th scope="col">Business</th><th scope="col">Answers that named it</th></tr></thead>\n' +
```

## fix B item 6: with one answer there is no table, only a plain sentence
test/agency-report.test.js:683:1
```
The expression evaluated to a falsy value:
assert.ok(html.includes('<h2>Who AI named, across 1 answer</h2>'))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## examples: title shortening order, llms draft and robots lines
test/grade-fix-kit.test.js:64:1
```
Expected values to be strictly equal:
+ actual - expected
+ 'Acme Roofing: roofers in Nashville, TN. Call (615) 555-0100 today. Serving Nashville, TN.'
- 'Acme Roofing: roofers in Nashville, TN. Call (615) 555-0100 today. Serving Nashville and nearby areas.'
code: 'ERR_ASSERTION'
```

## code 6 and final read 4: with no website the hidden code is withheld everywhere; the "left out" line is not in the text
test/grade-fix-pack.test.js:362:1
```
pairs: reach and website
false !== true
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## F4: the fix uses the Grade's own city, "your city" when it is empty, and drops the example past 160 characters
test/grade-no-storefront.test.js:206:1
```
Expected values to be strictly equal:
+ actual - expected
+ 'Add a line to your home page that names the area you serve, like "Serving LLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLL, TN."'
- 'Add a line to your home page that names the area you serve.'
code: 'ERR_ASSERTION'
```

## V209, V240: one paragraph says what was asked, which answers count and what the others are for
test/grade-reader-notes.test.js:141:1
```
Expected values to be strictly equal:
true !== false
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: false
```

## V214: a form filled in from an earlier check says so, and the plain form does not
test/grade-reader-notes.test.js:189:1
```
The expression evaluated to a falsy value:
assert.ok(filled.includes(note))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## V253: in demo mode the assistant's name is lower case in the middle of a sentence and capital at its start
test/grade-reader-notes2.test.js:365:1
```
Expected values to be strictly equal:
true !== false
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: false
```

## V225-7: GET /grade?from= shows the "We filled this in" note, and the plain form does not
test/grade-reader-notes2.test.js:388:1
```
The expression evaluated to a falsy value:
assert.ok(filled.includes("We filled this in from your last check. Change anything that's wrong, then press Check my business."))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## Requirement 13: the full report has share of voice, evidence and downloads; "Prepared by" is saved and printed
test/grade-signals-flow.test.js:462:1
```
The input did not match the regular expression /<h2>Who AI named, across 1 answer<\/h2>/. Input:
'<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head>\n' +
'  <meta charset="utf-8">\n' +
'  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
```

## V135: one hint under "Score by area" says how the score relates to the points
test/review-final-pages.test.js:144:1
```
The expression evaluated to a falsy value:
assert.ok(html.includes(`<p class="hint">${hint}</p>`))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## V140: Claude did not answer: one sentence, not three that repeat each other
test/review-final-pages.test.js:235:1
```
The expression evaluated to a falsy value:
assert.ok(off.includes("We couldn't ask AI this time. The AI check is not connected yet."))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## present when unlocked, absent when locked; four hidden Copy buttons
test/review-kit.test.js:301:1
```
The expression evaluated to a falsy value:
assert.ok(html.indexOf('Words to paste: Google profile and FAQ') < html.indexOf(REVIEW_KIT_HEADING))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## 1A nit: in print the health map is light: white panel and node fills, dark words
test/site-look-1b.test.js:148:1
```
The input did not match the regular expression /\.health \{\s*--health-panel: #FFFFFF;\s*--health-node-fill: #FFFFFF;\s*--health-ink: #0F1B33;/. Input:
'@media print {\n' +
'  .review-card .review-card-print-button { display: none !important; }\n' +
'  .health-list.health-collapsed > :nth-child(n+3) { display: revert; }\n' +
'  .health-show-all { display: none !important; }\n' +
'}\n' +
```

## item 2: with email alerts the offer has the promise and the email line; without, neither
test/watch-review2.test.js:96:1
```
The expression evaluated to a falsy value:
assert.ok(on.includes(WATCH_PROMISE))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## item 2 (route): with a notifier that sends no email the report's offer promises no email
test/watch-review2.test.js:113:1
```
The expression evaluated to a falsy value:
assert.ok(report2.includes(WATCH_PROMISE))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## item 3: pages and emails use the given assistant label, never a hard-coded "Claude"
test/watch-review2.test.js:136:1
```
The expression evaluated to a falsy value:
assert.ok(mail.text.startsWith('Last time we asked, ChatGPT named your business. This time it did not.'))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

## runDue: a change confirmed by a second ask is kept and emailed
test/watch-service.test.js:308:1
```
The expression evaluated to a falsy value:
assert.ok(mail.text.includes('Last time we asked, Claude named your business. This time it did not.'))
code: 'ERR_ASSERTION'
name: 'AssertionError'
expected: true
```

When done: also carry on with fixes-2026-11-30-review4.md and add test/syntax.test.js from fixes-2026-11-30-syntax.md. Add a line to tasks.md for this list.
