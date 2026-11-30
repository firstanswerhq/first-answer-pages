# URGENT: the app does not start after the final-read pass (2026-11-30)

Found by running `node --check` on every file in the cloud. 109 test files fail because two server files do not parse.

1. server/lib/grade-checks.js line 72: `fix: 'Add a short page summary of 50 to 170 characters. It's the text Google shows under your title. ...'` has an apostrophe inside a single-quoted string. Use double quotes or a template string for every string that holds an apostrophe.
2. server/lib/grade-html.js line 1607: `askedLine` is declared twice ("Identifier 'askedLine' has already been declared"). Keep one definition and remove or rename the other.
3. Go through every string changed in the contraction pass (it's, that's, there's, didn't, won't, we'll, wasn't, couldn't, doesn't, aren't, don't) in server/ and public/js and make sure none sits inside single quotes.
4. Add one test (test/syntax.test.js) that runs `node --check` on every .js file under server/ and public/js and fails on any error, so this cannot ship again.
