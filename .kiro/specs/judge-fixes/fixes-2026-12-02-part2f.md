# Judge-test fixes, part 2f (2026-12-02): one small rule

Kiro writes this code and its tests. It comes from an independent review of commit `778c078` (part 2e). Part 2e is right on every row it was given; the cloud suite shows only the ten older failures. This list is two small changes in one place. Change nothing else. No scratch files, no web fetches, no terminal commands. Add a "Part 2f" line to `tasks.md`.

## 1. A shorter name is the owner's only when every one of its words is in the owner's name

The gate that lets a sure second look add back a shorter name (`secondLookMayAdd` in `server/lib/answer-names.js`, used in `server/lib/grader.js`) counts only the words the owner's name ADDS. It never checks that the answer's own words are in the owner's name. So a different business with fewer words gets through whenever the second look says "same". These were refused before part 2e and are accepted now; each must be refused again:

| Answer says | Owner's name |
| --- | --- |
| Rob Smith Law | Rob Hardin Law Firm, PLLC |
| Johnson Controls | Johnson Family Plumbing |
| Elite Dental | Elite Home Services |
| Lee Air | Lee Company Home Services |
| Great Clips Brentwood | Great Clips Cool Springs |
| Midas | Midas Touch Cleaning |
| Smith Plumbing | Smith Brothers Plumbing |
| State Farm | State Farm Smith Agency |
| Green | Green Hills Dental |
| Main | Main Street Bakery |

Rule, added to the gate:
- Every word of the answer's name (after the usual clean-up) must be a word of the owner's name. If the answer has a word the owner's name lacks, this path refuses it.
- The owner's name may add at most ONE word that is not a trade word, a generic business word, a food word, "and", "of", "at", "in", or a word of the typed city or state, and only when the answer's name is two or more words. (This keeps "State Farm" out for "State Farm Smith Agency" and "Midas" out for "Midas Touch Cleaning"; "Smith Plumbing" for "Smith Brothers Plumbing" adds one such word to a two-word name, so it is allowed only if the second look says "same".)

If the second bullet can't be met together with every row of part 2e's item 2 table, the part 2e table wins except that every row of the table above must be refused; say what you chose in `tasks.md`.

All nine rows of part 2e's item 2 table must still be named, and every "must NOT" row of parts 2 to 2d must still be refused.

## 2. The short form without its apostrophe

"Merridees" for "Merridee's Breadbasket" is refused even by a sure second look, because "merridees" is compared with "merridee". Treat a missing or added apostrophe the same here as part 2e item 3 does in the answer reader. Test: "Merridees" and "Hattie Bs" are accepted with a sure second look; "Merridee" alone for "Merridee's Breadbasket" follows the same rule as "Merridee's".
