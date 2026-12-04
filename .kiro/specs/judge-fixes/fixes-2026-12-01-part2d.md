# Judge-test fixes, part 2d (2026-12-01): after the run and review of parts 2b and 1b

Kiro writes this code and its tests. Do this after part 2c. It comes from the cloud test run and an independent review of commit `aaf19bf`. Where this file differs from parts 1b, 2, 2b or 2c, this file wins. Three of the items below correct rules that parts 2b and 1b got wrong; those were mistakes in the lists, not in your work. Same working rules. Add a "Part 2d" section to `tasks.md` with one checked line per item.

Cloud run on `aaf19bf`: 2,458 tests, 2,438 pass. Twenty fail: the 10 known older ones, 5 that part 2c already fixes, and the 5 named in items 1, 2 and 5 below.

## 1. The owner's shorter name: the older rule comes back, with a veto (replaces the "rules 1 to 5 are the whole test" sentence of part 2b)

Part 2b said that when the answer's name is shorter, rules 1 to 5 are the whole test. That un-named real owners. Each of these was named before `aaf19bf` and must be named again, at its place in the list, and never listed as another business:

| Answer says | Owner's name |
| --- | --- |
| Hiller | Hiller Plumbing, Heating, Cooling & Electrical |
| Hiller Plumbing | Hiller Plumbing, Heating, Cooling & Electrical |
| Mr. Rooter | Mr. Rooter Plumbing of South Nashville |
| Zephyr | Zephyr Plumbing |
| Zephyr Plumbing | Zephyr Plumbing & Drain |
| Zephyr Plumbing | Zephyr Plumbing - Nashville, TN |
| Perenn | Perenn Bakery |
| Joe's Pizza | Joe's Pizza & Pasta |
| A Little Loving Care | A Little Loving Care Bakery & Cafe |

The rule is now three parts.

a. A shorter name is the owner when the older rule (the core-name rule that was in the code before part 2) says so, OR when rule A of part 2 says so (rules 1 to 5 as corrected in part 2b: whole-word prefix of at least 2 words, and so on).

b. Rule A's rule 2 gets a third way to pass: every word the owner's name adds is a trade or service word, a generic business word, "and", or a word of the typed city or state.

c. The veto. Whatever a. says, a shorter name is NEVER the owner when:
   - it is made only of place words (words of the typed city or state, north, south, east, west, numbers), or its last word is on the A.5 last-word list (with the additions from parts 2b and 2c, street words included); or
   - the words the owner's name adds include a word from rule 4's list (pro, supply, supplies, rental, rentals, parts, outlet, academy, school, institute, foundation, museum, annex, express, wholesale, warehouse).

The veto also applies to the second look by another assistant (the "is this the same business" check in `server/lib/grader.js`): a name the veto rules out is never added back as the owner.

The "must NOT" tables of parts 2, 2b and 2c stay, with one row removed: "Keller Williams" for "Keller Williams Realty Nashville" (a parent brand can't be told from the owner's own short name; it is on the after-contest list). Every other row must still not be the owner, through the short-name helper, the answer reader's "named" result and the report's owner check.

Tests:
- `test/grade-name-match.test.js` line 307 ("Hiller Plumbing" at place 1) passes again without changing it. The pinned real-answer test near line 250 goes back to what it said before `aaf19bf` (named, and "Hiller" not among the competitors).
- `test/grade-name-match.test.js` line 299 expects "Music City" to name "Music City Plumbing". Under the veto it must not. Update that one assertion and say so in `tasks.md`.
- Every row of the table above, and every "must NOT" row, through all three checks, with and without the second look.

One decision in two places: the report's check of "is this row the owner" (`server/lib/named-competitors.js`) must be given the same service, city and state as the answer reader, so they never disagree. Case: owner "Taco Truck Nashville", service "taco truck", answer "2. Taco Truck". Whatever the reader decides, the report shows the same.

The owner's own website in a list is the owner at that place: owner "Zephyr Plumbing of Nashville", website `zephyrplumbing.com`, answer "2. ZephyrPlumbing.com" gives named, 2nd, and no "ZephyrPlumbing.com" row among the other businesses (as before `aaf19bf`).

## 2. Two spellings: narrower again (changes part 2b B and part 2c item 9)

- Rule 4 of part 2b merged almost anything ("Heritage" with "Heritage Bank", "Liberty" with "Liberty Mutual"). Rule 4 is now only this: both names were written with a possessive 's on their first word, one is that single word and the other is exactly two words, and the two first words are equal or differ only by one doubled letter ("Merridee's" and "Meridee's Breadbasket"). Nothing else merges a one-word name with a two-word name except rule 2 (one trailing word from the closed generic list, and the single word is not a place word).
- The "two different generic endings never merge" rule applies only to two names with the SAME number of words ("Franklin Bakery" and "Franklin Cafe"). A name plus one trailing generic word still merges by rule 2: "Perenn Bakery" and "Perenn Bakery Shop" are the same; so are "Jones Bar" and "Jones Bar Grill". This makes `test/judge-fixes-2.test.js` line 161 pass.
- "Brentwood Dental" and "Brentwood Dental Spa" stay apart simply because "spa" is not on the closed list. Remove any special case for it.
- Never the same business, add: "Heritage" and "Heritage Bank"; "Liberty" and "Liberty Mutual"; "Sunrise" and "Sunrise Roofing" stay MERGED only if rule 2 says so (roofing is not on the closed list, so they do not merge).
- One business, one spelling on a report: when two spellings are merged, the answer's own list, the summary line and "Who AI named" all show the same spelling (the most used; ties: the longer).

## 3. "your page" changes only our own sentences (corrects part 1b item 6)

The swap from "home page" to "your page" is applied to the whole finished report, print page, CSV and fix pack, so it rewrites text that isn't ours. With a typed page read: an AI answer "Check the home page of each" becomes "Check your page of each"; a business called "Your Home Page Designs" becomes "Your page Designs" in the list, in "Who AI named" and in the CSV; an owner's description "We built the home page ourselves." becomes "We built your page ourselves." in the Google description, the FAQ and the FAQ code.

Rule: choose the wording where each of our own sentences and labels is written. Never run a replace over finished output. AI answers, business names, the question asked, the owner's own words and anything inside a code box are never changed.

Also: with a typed page, the FAQ hint must not read "on your website, on your page or a page called FAQ". Write it "on your website, on this page or on a page called FAQ". The Checking page step says "Reading your page" (not "Reading your home page") when a page was typed. The About page sentence speaks about a website someone else may have checked, so it says "the page that was typed", and it names the sitemap too, since that is read on every check.

Tests: the three cases above; a test that fails if a replace is run over an AI answer again.

## 4. The 7-day rule and location pages (corrects part 1b item 2)

Part 1b said any two different typed pages on one website are different businesses. That lets anyone dodge the 7-day rule by typing `/contact`, `/about`, `/x1`. The rule is now:

- Two checks on the same own-domain host are DIFFERENT businesses only when the typed pages differ AND the city or the business name differs too. (The franchise case: "/nashville/" in Nashville and "/memphis/" in Memphis.)
- Same name and same city and state on the same host is the SAME business, whatever page was typed. So root then `/nashville/` with the same name and city is "checked recently".
- A check whose typed page did not load and fell back to the root counts as a check of the root.
- For comparing pages: `/nashville/`, `/nashville`, `/nashville/index.html` and `//nashville/` are the same page.

Tests: `test/grade-fair-use.test.js` line 277 (older test 11.1 X5) passes again without changing it. Put line 92 of that file back to `/contact` as it was. Your new tests change to the rule above: Nashville page then Memphis page with different cities: not blocked; same name and city on another page: blocked; root then `/nashville/` with the same name and city: blocked; `/x1` then `/x2` with the same name and city: blocked; a 404 page then the root: blocked.

## 5. Which address is shown as the website (adds to part 1b item 4)

- The typed page was read: show the typed page.
- The typed page did not load and the ROOT WAS READ: show the root.
- Nothing could be read at all (every request timed out or was refused, for example a bot block): show the typed page, as before part 1b. Nothing was read, so nothing shows the typed page is wrong.
- The typed page redirects inside the same host: if the final address is the root, treat the check as a root check (stored website is the root, wording says "home page"). If it is another page on the host, treat the typed page as "didn't load" and fall back to the root.

Tests: one for each line.

## 6. Address from another state: one more shape (adds to part 1b item 5)

A one-string address that ends with the country is not read: "100 Peachtree Street, Atlanta, GA 30303, USA" is offered to a Franklin, TN owner with its phone. Read the state before the ZIP code when ", USA", ", US" or ", United States" follows. A full state name before the ZIP code ("Georgia 30303") counts too. A lower-case "ga" does not.

## 7. Tests that can't fail

`test/judge-fixes-2.test.js` near lines 266 and 272 wrap their assertions in `if (...)`, so they pass when the place or the count is missing. Assert that the place and the count exist, then assert their values.

## 8. Small ones

- Description sentence and the suggested page title (part 1b item 8), still wrong for: service "bakery in Franklin, TN" ("bakery in franklin, TN in Franklin, TN."); service "bakery!" ("bakery! in Franklin, TN."); city "Washington, D.C." with state DC ("D.C., DC"); and the suggested page title has all three faults ("Bakery. in Franklin, TN"). Strip trailing punctuation from the service; if the service already ends with the city (with or without the state), don't add them again; don't print the state when the city already ends with it. Apply the same to the title.
