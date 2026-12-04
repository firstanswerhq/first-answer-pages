# Judge-test fixes, part 4b (2026-12-03)

Kiro writes this. Tests only. Do not change any file outside `test/`. Same rules as before (no terminal, no web fetches, no scratch files, never delete a test).

Cloud run on part 4: 2,501 tests, 2,489 pass. Twelve fail: the 10 known older ones, and the 2 below. All eight new part 4 tests pass, and a real-browser check at screen ratios 1, 2, 3 and 4 opens the right group for all seven circles. Part 4 is right. Two older tests still expect the old About page sentence.

## 1. Two older tests expect the old About sentence

- `test/grade-reader-notes.test.js`, the test "V212: the about page says plainly what is asked and who sees Google's live answer".
- `test/grade-report-asks.test.js`, the test "E3: the about page says the first question is asked up to 3 times".

Both call `aboutPage()` with nothing and look for "We ask Claude up to 3 questions. We ask the first question up to 3 times, because AI answers change." Since part 4 item 3, that sentence is printed only when the setting is 3 asks. With the default (1 ask) the page says "We ask Claude up to 3 questions, each one once."

Fix the tests, not the code. In each of the two tests:

- With 3 asks (`aboutPage({ mainAsks: 3 })`), the page has the "up to 3 times" sentence.
- With the default (`aboutPage()`), the page has "We ask Claude up to 3 questions, each one once." and does not have "up to 3 times".

Keep the test names as they are. Keep the other two assertions in V212 (they hold for any setting).

When done, add a "Part 4b" checked line to `.kiro/specs/judge-fixes/tasks.md` in place of the task line.
