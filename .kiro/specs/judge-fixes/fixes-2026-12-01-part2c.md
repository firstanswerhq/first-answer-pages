# Judge-test fixes, part 2c (2026-12-01): test failures and review findings on part 2

Kiro writes this code and its tests. This list comes from the cloud test run and an independent review of commit `a6f7df5` (part 2). Do it after part 2b and part 1b. Same working rules. Add a "Part 2c" section to `tasks.md` with one checked line per item.

Cloud run on part 2: 2,430 tests, 2,415 pass. Fifteen fail: the 10 known older ones and the 5 in items 1 to 4.

## 1. One printed form for the "didn't answer" sentences, and tests that match it (must fix)

Failing: `test/grade-load.test.js` "V46: a second opinion that takes too long shows "didn't answer in time"" and "V46: when a second opinion runs out of time the "still answering" note is replaced by "didn't answer in time"" (this one times out waiting for the note).

```
assert.ok(html.includes("ChatGPT didn't answer in time."))   -> false
error: 'timed out waiting for the time limit to replace the note'
```

Cause: part 2 now escapes the whole sentence, so the page prints `didn&#39;t`; before, only the name was escaped and the apostrophe was plain. Both are valid HTML, but tests in three files now disagree about which one to look for.

Rule: the page prints these sentences with a plain apostrophe, as it did before part 2 (escape the assistant's name, not the fixed words). This is also what part 1b item 1 assumes. Then `test/grade-load.test.js` passes unchanged, and `test/judge-fixes-1.test.js` and the item E tests in `test/judge-fixes-2.test.js` look for that same plain form. Check every "the page does NOT include ..." assertion in those two files: each must be able to fail if the sentence came back.

## 2. V53 expects the old sentence (must fix)

Failing: `test/grade-load.test.js` "V53: a provider stays on the "still answering" list until all of its pending answers have arrived", line 565:

```
assert.ok(waiting.includes('ChatGPT is still answering. This page updates by itself.'))   -> false
```

The page is right: ChatGPT's first answer is on the page and its other answers are pending, so it says "ChatGPT is still answering the other questions. This page updates by itself." Update the test to the new sentence. Do not change the page.

## 3. The tamper check test expects the old sentence (must fix)

Failing: `test/stamp-display.test.js` "tamper check note says it is not proof of ownership", line 170. The page now says "This isn't proof of ownership." Update the test to the new sentence, written as the page prints it.

## 4. V213 expects the old sentence (must fix)

Failing: `test/grade-reader-notes.test.js` "V213: the draft form help reads plainly...", lines 179 and 180. The constant is now "We picked Other. Choose a better fit if there's one." Line 180 still expects "there is one". Line 179 looks for the raw constant, but the page escapes the apostrophe, and for the same reason the "not shown" checks at lines 187 and 189 can no longer fail. Fix: the test compares against the sentence as the page prints it, in all four places.

## 5. "It listed N businesses" when the list can't be read from the answer text

A stored answer with `named: true, position: 2, total: 5`, competitors "Perenn Plumbing", "4500 Harding Pike", "Perenn", "Ridge Drains", and answer text that doesn't contain the owner's name. The page says "It listed 5 businesses, and yours was 2nd." above 3 rows (free view, "Every answer", printout). The CSV for the same answer puts the owner first; the page puts the owner second.

Rule: in this fallback too, the number is the rows printed, the owner's place is its place among those rows, and the CSV order matches the page.

Also: the step line on the Checking page ("Claude listed 6 businesses") counts the raw list. It must give the same number as the report.

## 6. "The other businesses AI named" lost its places

Before part 2 these answers gave places; now they give none (owner Zephyr Plumbing, Nashville):

- "1. Ace Drains / 2. 4500 Harding Pike / 3. Ridge Rooter": Ace Drains must still be "first". The address takes no place and Ridge Rooter is second.
- "1. Perenn / 2. Perenn Plumbing / 3. Zephyr Plumbing / 4. Ridge Rooter": the two Perenn spellings are one entry at place 1, the owner is 2nd, Ridge Rooter is 3rd.

Tests: both answers.

## 7. Say "didn't answer" once

An assistant that answered nothing and missed all three questions is told about four times on the open report (once in the top AI section, once under each question in "Every answer"). Rule: when an assistant answered nothing, say "{name} didn't answer in time." once, in the top AI section. Under a question in "Every answer", only the "didn't answer this question in time" case is printed, and not a second time for question 1 when the top section already says it.

## 8. Street addresses: three more cases (adds to part 2b C)

- A two-letter state code counts only when written in capitals. "5 Star Drive In" is a name (keep). "123 Main Street Nashville TN" is an address (drop).
- A direction (N, S, E, W, North, South, East, West) or a unit (Suite, Ste, Unit, Apt, #) after the street word is still part of an address. Drop: "2100 8th Ave S", "1801 21st Avenue South", "1 Music Circle South", "4500 Harding Pike Suite 200", "123 Main Street #4", "4322 Harding Pike Ste 417". ("8th" and "21st" here are street names, not house numbers; the house number is the first word.)
- Keep as names: "1201 Main Street Cafe", "555 Church Street Dental", "7 Mile Road Bakery".

## 9. Two spellings: no merging of two full names by a doubled letter (changes part 2b B rule 3)

Rule 3 of part 2b is removed as a rule of its own. Two names with the same number of words never merge unless they are equal after clean-up. The doubled-letter allowance stays only inside rule 4 (one single word against a two-word name), which is what merges "Merridee's" with "Meridee's Breadbasket".

Never the same business, add: "Hoffman Roofing" and "Hoffmann Roofing"; "Phillips Plumbing" and "Philips Plumbing"; "Whitaker Dental" and "Whittaker Dental"; "Hermitage Plumbing" and "Heritage Plumbing"; "McDonald Plumbing" and "MacDonald Plumbing"; "Williams Plumbing" and "William Plumbing"; "Brentwood Dental" and "Brentwood Dental Spa"; "Frothy Monkey" and "Frothy Monkey Coffee" stay MERGED only if "coffee" is added to the closed list of generic words in part 2b B rule 2 (add it).

## 10. The owner's shorter name: street names

The street words from item C (street, st, avenue, ave, road, rd, boulevard, blvd, drive, dr, lane, ln, pike, highway, hwy, parkway, pkwy, court, ct, trail, way, place, pl, circle, plaza) join the last-word list in A.5. Add to the "must NOT" table: "Main Street" (Main Street Bakery), "Nolensville Pike" (Nolensville Pike Bakery), "Bell Road" (Bell Road Dental).

The "never the owner" test in `test/judge-fixes-2.test.js` checks only the short-name helper, so it passes while a row is still named through the older rule. It must also check the answer reader's "named" result and the owner-name check used by the report, for every row.

## 11. Small ones

- `server/lib/review-kit.js`: the print step changed "invoice" to "receipt". Nobody asked for that; put "invoice" back.
- A locked report (gate on, not opened) with an assistant still pending reloads every few seconds with no line saying why. Show the plain "still answering" notice there too, without naming which questions.
- The name grouping does more work than it needs to on very long answers (500 names take about ten times longer than before). Group in one pass per answer.
