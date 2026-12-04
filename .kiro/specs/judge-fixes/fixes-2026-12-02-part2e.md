# Judge-test fixes, part 2e (2026-12-02): the last short list

Kiro writes this code and its tests. It comes from the cloud run and an independent review of commits `fc3a665` and `1afa041` (parts 2c and 2d). Everything else in those two parts was checked and is right. Keep this small: change only what the five items need. Same working rules (no scratch files, no web fetches, no terminal commands). Add a "Part 2e" section to `tasks.md` with one checked line per item.

Cloud run on `1afa041`: 2,486 tests, 2,474 pass. Twelve fail: the 10 known older ones, the test in item 1, and one timing test that passes when run alone (leave it).

## 1. A test reads the CSV heading row (must fix; test only)

`test/judge-fixes-2.test.js`, "part 2c 5: the fallback list counts the rows printed, with the owner at its place among them, in every view", near line 680. It takes the first CSV line that contains `,answer,`. The heading row (`...question,named,answer,businesses_named...`) matches first, so the assertion fails with the heading row as its message.

The code is right: the answer's data row reads "Perenn Plumbing; Zephyr Plumbing; Ridge Drains" with no address. Fix the test so it looks at the answer's data row, never the heading. No code change.

## 2. The second look must still be able to say "that shorter name is the owner" (must fix)

Part 2d asked only that the veto apply to the second look by another assistant. The code in `server/lib/grader.js` (the "is this the same business" check) now also refuses EVERY name shorter than the owner's. Before part 2 a sure second look added these back; now each is "AI didn't name you" and is listed as another business:

| Answer says | Owner's name |
| --- | --- |
| Merridee's | Merridee's Breadbasket |
| Parnassus | Parnassus Books |
| Dozen | Dozen Bakery |
| Hattie B's | Hattie B's Hot Chicken |
| Midas | Midas of Memphis |
| Great Clips | Great Clips Cool Springs |
| Rob Hardin Law | Rob Hardin Law Firm, PLLC |
| Lee Company | Lee Company Home Services |
| Perenn | Perenn Bakery (when the service typed is "cafe") |

Rule: a sure second look may add back a shorter name as the owner, UNLESS
- the veto of part 2d item 1c rules it out, or
- the owner's name adds two or more words that are not trade words, generic business words, "and", "of", "at", "in", or words of the typed city or state.

The second bullet is what keeps "Hyde" (Hyde Brothers Booksellers: adds "brothers", "booksellers") and "State Farm" (State Farm Jane Doe Agency: adds "jane", "doe") out. "Hattie B's Hot Chicken" adds "hot", "chicken": treat food words the same as trade words here, or count "hot chicken" as the service when it matches the service typed. If that row can't be made to pass without letting "Hyde" or "State Farm" in, leave that one row out and say so in `tasks.md`.

Every "must NOT" row of parts 2, 2b, 2c and 2d must still not be the owner with the second look on. `test/grade-lead.test.js` lines 880 to 901 must keep passing; add "Merridee's" and "Parnassus" there as named rows.

## 3. An apostrophe left out or added is still the owner's name

The answer reader says "Joes Pizza" is not "Joe's Pizza" (and the reverse; also "Muddys Bake Shop", "Merridees Breadbasket", "Hattie Bs Hot Chicken"), while the report's owner check says it is. So the report says "didn't name you" and the name appears in no list.

Rule: the answer reader treats a name that differs from the owner's only by an apostrophe (straight or curly, present or missing) as the owner, the same as the report's check does. Tests: the four names, both directions.

## 4. "your page" must not reword the website's own title

With a typed page read and a page title "Welcome to the home page of Zephyr Plumbing", the check detail reads `Your title is "Welcome to your page of Zephyr Plumbing".` on the report, the printout and the CSV. Text quoted from the owner's own site inside a detail is never reworded; only our own words around it. Test: that title, in all three places.

## 5. The description sentence keeps the city's capitals

When the service typed already names the city, the sentence lower-cases it: "A Little Loving Care: bakery in franklin, TN.", "...: bakery in st. louis.", "...: plumbers in nashville and franklin." The city (and state) keep their capitals in the sentence and in the summary. `test/judge-fixes-1.test.js` near line 223 pins the lower-case form; update it to expect "bakery in Franklin, TN.".
